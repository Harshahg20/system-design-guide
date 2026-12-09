# Design a Job Scheduler (LLD)

> **Difficulty:** Hard · **Frequently reported at:** Amazon, Uber, Airbnb (Airflow-style), Atlassian, Google (cron/Borg-style questions), Databricks · **Time budget:** 45–60 min
> **Patterns used:** [Strategy](../04-behavioral-patterns/03-strategy.md) (schedule, retry) · producer–consumer / [thread pool](../05-concurrency/02-concurrency-patterns.md) · [State](../04-behavioral-patterns/05-state.md) (job status) · [Observer](../04-behavioral-patterns/02-observer.md) (hooks, optional) · [Template Method](../04-behavioral-patterns/06-template-method.md)-style job run
> **Roadmap topic mapped:** [Roadmap → LLD map](../07-topic-mapping/01-roadmap-to-lld-map.md) · **HLD companion:** [Distributed job scheduler](../../HLD/13-case-studies/24-distributed-job-scheduler.md), [Task queues & background jobs](../../HLD/07-asynchronism/02-task-queues-and-background-jobs.md)

## 1. Problem statement & clarifying questions

Design an in-process **job scheduler**: users submit tasks to run once at a time, at a fixed interval, or on a **cron** schedule; tasks have **priorities**; a **worker pool** executes them; failures are **retried with backoff**; permanently failing jobs land in a **dead-letter** list.

| Question | Why | Assumption |
|---|---|---|
| Schedule types? | Strategy | One-time, fixed interval, 5-field cron |
| Priority semantics? | Queue design | Among *due* jobs, higher priority first, FIFO on ties; never starves because only *due* work competes (see extensibility for aging) |
| Retry policy? | Reliability | N retries with fixed or exponential backoff (+ optional jitter) |
| Delivery guarantee? | Correctness | **At-least-once** (a job may re-run after retry); single process → each attempt runs on exactly one worker |
| Overlapping runs of a recurring job? | Concurrency | No overlap: next occurrence is computed after the current run finishes |
| Missed runs (system was busy)? | Misfire policy | Skip missed occurrences (don't burst); alternatives noted |
| Persistence / distributed? | Scope | In-memory, one process; distributed discussion in §7/§8 |

## 2. Requirements

**Functional:** submit/cancel jobs; one-time, interval, cron schedules; priorities; N workers; retries with backoff; dead-letter list; graceful shutdown; observability (status, attempts, errors, log).
**Non-functional:** dispatcher sleeps **exactly** until the next due job (no busy-wait, no fixed polling); submission `O(log n)`; thread-safe; a failing job never kills a worker; algorithms swappable; deterministic cron math (pure function of time).
**Out of scope:** durable storage, leader election, sharding, DAG dependencies, timezones/DST, resource limits/isolation (all discussed in follow-ups).

## 3. Actors & use cases

**Actors:** Client (submits/cancels), Dispatcher (system thread), Workers, Operator (inspects dead letters).
**Use cases:** schedule · cancel · execute · retry · recur · inspect failures · shutdown.

```mermaid
flowchart LR
    S["submit(job)"] --> D["Delay queue<br/>(min-heap by due time)"]
    D -->|"dispatcher: sleeps until earliest due"| R["Ready queue<br/>(priority heap: -priority, seq)"]
    R --> W1["Worker 1"]
    R --> W2["Worker 2"]
    R --> W3["Worker N"]
    W1 -->|"success + recurring"| D
    W1 -->|"failure + retries left<br/>(backoff delay)"| D
    W1 -->|"retries exhausted"| DL["Dead letters"]
```

## 4. Core entities & relationships

```mermaid
classDiagram
    class JobScheduler {
        -delayed heap
        -ready PriorityQueue
        -Condition cv
        +submit() Job
        +cancel(job)
        +start() shutdown() wait_idle()
    }
    class Job {
        +id name fn
        +priority
        +status JobStatus
        +attempts runs max_retries max_runs
        +scheduled_for
    }
    class Schedule {
        <<interface>>
        +first_run(now)*
        +next_run(after)*
    }
    class RetryPolicy {
        <<interface>>
        +delay(attempt)*
    }
    JobScheduler o-- Job
    Job --> Schedule
    Job --> RetryPolicy
    Schedule <|.. OneTime
    Schedule <|.. FixedInterval
    Schedule <|.. CronSchedule
    RetryPolicy <|.. FixedDelay
    RetryPolicy <|.. ExponentialBackoff
```

```mermaid
stateDiagram-v2
    [*] --> SCHEDULED
    SCHEDULED --> QUEUED : due (dispatcher)
    QUEUED --> RUNNING : worker picks
    RUNNING --> SUCCEEDED : ok, not recurring
    RUNNING --> SCHEDULED : ok, recurring
    RUNNING --> RETRYING : exception, retries left
    RETRYING --> QUEUED : backoff elapsed
    RUNNING --> FAILED : retries exhausted (dead letter)
    SCHEDULED --> CANCELLED
```

**SRP:** `Schedule` answers *when*; `RetryPolicy` answers *how long to wait after failure*; the scheduler owns queues/threads; `Job` is data + status.

## 5. Design decisions & patterns

1. **Two queues, not one.** A single heap keyed `(run_at, -priority)` can't express "among everything due *now*, highest priority first". So: a **delay queue** (min-heap by due time) feeds a **ready queue** (priority heap by `(-priority, seq)`). The dispatcher moves jobs from delay → ready when due; workers consume only the ready queue. Priority matters exactly when there's a backlog, which is when it should.
2. **Dispatcher sleeps on a `Condition` with timeout = time to the earliest due job.** New submissions `notify()` it (the new job may be earlier). No polling loop, no wasted CPU, millisecond-accurate wakeups. This is the standard `DelayQueue`/timer-wheel-less design; a timer wheel is the alternative for millions of timers.
3. **Worker pool consuming a blocking queue** (producer–consumer, [concurrency patterns](../05-concurrency/02-concurrency-patterns.md)). Fixed `N` bounds concurrency; the dispatcher never runs user code (so a slow job can't delay scheduling).
4. **Strategy for schedules** ([Strategy](../04-behavioral-patterns/03-strategy.md)): `first_run(now)` and `next_run(after)` are pure functions. Cron is therefore unit-testable without clocks or threads. Recurring jobs compute the next occurrence from the **scheduled** time, not the finish time → no cumulative drift.
5. **Cron implementation.** Parse each field into a `set[int]` (`*`, `a-b`, `a,b`, `*/n`, `a-b/n`). `next_run` starts at the next minute and **skips whole months/days/hours** that can't match instead of ticking per minute (worst case a few hundred steps). POSIX quirk implemented: if both day-of-month and day-of-week are restricted, either may match (OR).
6. **Strategy for retries.** `ExponentialBackoff(base, factor, cap, jitter)`: `min(cap, base·factor^(n-1))` ± jitter. **Jitter** desynchronises thousands of failing jobs so they don't retry in lock-step (retry storm — see [resiliency patterns](../../HLD/11-reliability-resiliency-security/02-resiliency-patterns.md)).
7. **Ownership hand-off instead of locks on jobs.** A `Job` is in exactly one place at a time (delay heap → ready queue → one worker → back), so its fields need no lock; only the queues are synchronised. Simpler and faster than locking every job.
8. **Lazy cancellation:** flag the job; whoever pops it next drops it. `O(1)` cancel, no heap surgery.
9. **Misfire policy = skip.** If a recurring job fell behind (long run), compute the next occurrence from *now*; alternatives are *fire once now* or *catch up all* — a product decision to ask about.
10. **Failure isolation:** `except Exception` around `fn()` keeps workers alive; errors are recorded and dead-lettered.

## 6. Implementation (Python)

```python
"""Job scheduler LLD: delay-heap + priority ready-queue + worker pool, cron, retries with backoff, Strategy."""
from __future__ import annotations

import heapq
import itertools
import queue
import random
import threading
import time
from abc import ABC, abstractmethod
from dataclasses import dataclass, field
from datetime import datetime, timedelta
from enum import Enum
from typing import Callable, Optional


class JobStatus(Enum):
    SCHEDULED = "scheduled"
    QUEUED = "queued"
    RUNNING = "running"
    RETRYING = "retrying"
    SUCCEEDED = "succeeded"
    FAILED = "failed"
    CANCELLED = "cancelled"


# ------------------------------------------------------------ Strategy: schedules
class Schedule(ABC):
    @abstractmethod
    def first_run(self, now: datetime) -> Optional[datetime]: ...
    @abstractmethod
    def next_run(self, after: datetime) -> Optional[datetime]: ...


class OneTime(Schedule):
    def __init__(self, at: datetime) -> None:
        self.at = at

    def first_run(self, now):
        return self.at

    def next_run(self, after):
        return None


class FixedInterval(Schedule):
    def __init__(self, every: timedelta) -> None:
        self.every = every

    def first_run(self, now):
        return now + self.every

    def next_run(self, after):
        return after + self.every


class CronSchedule(Schedule):
    """5-field cron: minute hour day-of-month month day-of-week; supports * , - / (e.g. */15, 9-17, 1,15, 0-30/10)."""

    def __init__(self, expr: str) -> None:
        f = expr.split()
        if len(f) != 5:
            raise ValueError("cron needs 5 fields")
        self.minutes, self.hours = self._parse(f[0], 0, 59), self._parse(f[1], 0, 23)
        self.doms, self.months, self.dows = self._parse(f[2], 1, 31), self._parse(f[3], 1, 12), self._parse(f[4], 0, 6)
        self.dom_star, self.dow_star = f[2] == "*", f[4] == "*"

    @staticmethod
    def _parse(field_: str, lo: int, hi: int) -> set[int]:
        out: set[int] = set()
        for part in field_.split(","):
            step = 1
            if "/" in part:
                part, s = part.split("/")
                step = int(s)
            if part == "*":
                a, b = lo, hi
            elif "-" in part:
                a, b = map(int, part.split("-"))
            else:
                a = int(part)
                b = hi if step > 1 else a
            if a < lo or b > hi or a > b or step < 1:
                raise ValueError(f"bad cron field {field_!r}")
            out.update(range(a, b + 1, step))
        return out

    def _day_ok(self, t: datetime) -> bool:
        dom, dow = t.day in self.doms, (t.weekday() + 1) % 7 in self.dows  # cron: Sunday = 0
        return (dom and dow) if (self.dom_star or self.dow_star) else (dom or dow)  # POSIX: OR if both restricted

    def first_run(self, now):
        return self.next_run(now)

    def next_run(self, after):
        t = after.replace(second=0, microsecond=0) + timedelta(minutes=1)
        limit = t + timedelta(days=366 * 5)
        while t < limit:  # skip whole months/days/hours at a time instead of ticking minute by minute
            if t.month not in self.months:
                t = (t.replace(day=1, hour=0, minute=0) + timedelta(days=32)).replace(day=1)
            elif not self._day_ok(t):
                t = (t + timedelta(days=1)).replace(hour=0, minute=0)
            elif t.hour not in self.hours:
                t = (t + timedelta(hours=1)).replace(minute=0)
            elif t.minute not in self.minutes:
                t += timedelta(minutes=1)
            else:
                return t
        return None


# ------------------------------------------------------------ Strategy: retry/backoff
class RetryPolicy(ABC):
    @abstractmethod
    def delay(self, attempt: int) -> float: ...  # seconds before retry number `attempt` (1-based)


class FixedDelay(RetryPolicy):
    def __init__(self, seconds: float) -> None:
        self.seconds = seconds

    def delay(self, attempt):
        return self.seconds


class ExponentialBackoff(RetryPolicy):
    def __init__(self, base: float, factor: float = 2.0, cap: float = 60.0, jitter: float = 0.0, seed: int | None = None) -> None:
        self.base, self.factor, self.cap, self.jitter, self._rng = base, factor, cap, jitter, random.Random(seed)

    def delay(self, attempt):
        d = min(self.cap, self.base * self.factor ** (attempt - 1))
        return d * (1 + self._rng.uniform(-self.jitter, self.jitter))  # jitter de-synchronises retry storms


@dataclass
class Job:
    id: int
    name: str
    fn: Callable[[], object]
    priority: int
    schedule: Schedule
    max_retries: int
    retry: RetryPolicy
    max_runs: Optional[int] = None
    status: JobStatus = JobStatus.SCHEDULED
    attempts: int = 0
    runs: int = 0
    scheduled_for: Optional[datetime] = None
    last_error: str = ""
    cancelled: bool = False


class JobScheduler:
    def __init__(self, workers: int = 2) -> None:
        self._delayed: list[tuple[datetime, int, Job]] = []  # min-heap by due time
        self._ready: queue.PriorityQueue = queue.PriorityQueue()  # by (-priority, seq): highest priority first, FIFO ties
        self._cv = threading.Condition()
        self._seq, self._ids = itertools.count(), itertools.count(1)
        self._running, self._pending = False, 0
        self._n_workers = workers
        self._threads: list[threading.Thread] = []
        self.dead_letters: list[Job] = []
        self.log: list[str] = []

    # --- public API
    def submit(self, name: str, fn: Callable[[], object], schedule: Schedule, priority: int = 0, max_retries: int = 0,
               retry: RetryPolicy | None = None, max_runs: int | None = None) -> Job:
        job = Job(next(self._ids), name, fn, priority, schedule, max_retries, retry or FixedDelay(1.0), max_runs)
        due = schedule.first_run(datetime.now())
        if due is None:
            raise ValueError("schedule never fires")
        job.scheduled_for = due
        self._enqueue_delayed(job, due, new=True)
        return job

    def cancel(self, job: Job) -> None:
        job.cancelled = True  # lazy: dispatcher/worker drops it when it surfaces
        job.status = JobStatus.CANCELLED

    def start(self) -> None:
        self._running = True
        self._threads = [threading.Thread(target=self._dispatcher, daemon=True)] + [
            threading.Thread(target=self._worker, daemon=True) for _ in range(self._n_workers)]
        for t in self._threads:
            t.start()

    def shutdown(self) -> None:  # graceful: finish queued work, drop jobs that are not yet due
        with self._cv:
            self._running = False
            self._cv.notify_all()
        for _ in range(self._n_workers):
            self._ready.put((float("inf"), next(self._seq), None))  # sentinels sort after all real jobs
        for t in self._threads:
            t.join()

    def wait_idle(self, timeout: float = 5.0) -> bool:
        end = time.monotonic() + timeout
        while time.monotonic() < end:
            with self._cv:
                if self._pending == 0:
                    return True
            time.sleep(0.01)
        return False

    # --- internals
    def _enqueue_delayed(self, job: Job, due: datetime, new: bool = False) -> None:
        with self._cv:
            self._pending += new  # a job counts once for as long as it is alive (retries/recurrence re-enter the heap)
            heapq.heappush(self._delayed, (due, next(self._seq), job))
            self._cv.notify()  # wake the dispatcher: this may be the new earliest deadline

    def _finish(self, job: Job) -> None:
        with self._cv:
            self._pending -= 1

    def _dispatcher(self) -> None:
        with self._cv:
            while self._running:
                if not self._delayed:
                    self._cv.wait()
                    continue
                due = self._delayed[0][0]
                wait = (due - datetime.now()).total_seconds()
                if wait > 0:
                    self._cv.wait(timeout=wait)  # sleeps exactly until the earliest job (or until woken by a new one)
                    continue
                _, _, job = heapq.heappop(self._delayed)
                if job.cancelled:
                    self._pending -= 1
                    continue
                job.status = JobStatus.QUEUED
                self._ready.put((-job.priority, next(self._seq), job))

    def _worker(self) -> None:
        while True:
            _, _, job = self._ready.get()
            if job is None:
                return
            if job.cancelled:
                self._finish(job)
                continue
            self._run(job)

    def _run(self, job: Job) -> None:
        job.status, job.attempts = JobStatus.RUNNING, job.attempts + 1
        try:
            job.fn()
        except Exception as exc:  # a failing job must never kill the worker thread
            job.last_error = repr(exc)
            if job.attempts <= job.max_retries:
                delay = job.retry.delay(job.attempts)
                job.status = JobStatus.RETRYING
                self.log.append(f"{job.name}: attempt {job.attempts} failed, retry in {delay:.2f}s")
                self._enqueue_delayed(job, datetime.now() + timedelta(seconds=delay))
                return
            job.status = JobStatus.FAILED
            self.dead_letters.append(job)
            self.log.append(f"{job.name}: gave up after {job.attempts} attempts -> dead letter")
        else:
            job.status = JobStatus.SUCCEEDED
        job.runs += 1
        job.attempts = 0
        nxt = None if job.cancelled or (job.max_runs and job.runs >= job.max_runs) else job.schedule.next_run(job.scheduled_for)
        if nxt is not None:
            if nxt < datetime.now():  # misfire policy: skip the runs we missed instead of bursting
                nxt = job.schedule.next_run(datetime.now())
            job.scheduled_for, job.status = nxt, JobStatus.SCHEDULED
            self._enqueue_delayed(job, nxt)
        else:
            self._finish(job)


if __name__ == "__main__":
    # --- cron (pure function of time, fully deterministic)
    cron = CronSchedule("*/15 9-17 * * 1-5")  # every 15 min, 09:00-17:45, Mon-Fri
    t = datetime(2026, 12, 4, 17, 20)  # a Friday
    runs = []
    for _ in range(5):
        t = cron.next_run(t)
        runs.append(t.strftime("%a %H:%M"))
    print("cron '*/15 9-17 * * 1-5' after Fri 17:20 ->", runs)
    print("cron '0 0 29 2 *' after 2026-01-01 ->", CronSchedule("0 0 29 2 *").next_run(datetime(2026, 1, 1)).date(), "(next leap day)")
    print("cron '0 12 13 * 5' (13th OR Friday) ->", CronSchedule("0 12 13 * 5").next_run(datetime(2026, 12, 1)).strftime("%a %Y-%m-%d"))

    sched = JobScheduler(workers=1)  # one worker, so ordering is entirely decided by priority
    sched.start()
    order: list[str] = []
    soon = lambda ms: datetime.now() + timedelta(milliseconds=ms)

    sched.submit("gate", lambda: time.sleep(0.3), OneTime(soon(50)), priority=100)  # keeps the worker busy
    for name, prio in [("low", 1), ("urgent-1", 9), ("mid", 5), ("urgent-2", 9)]:
        sched.submit(name, lambda n=name: order.append(n), OneTime(soon(120)), priority=prio)
    sched.wait_idle()
    print("run order with 1 worker (priority, FIFO on ties):", order)

    attempts: list[float] = []

    def flaky() -> None:
        attempts.append(time.monotonic())
        if len(attempts) < 3:
            raise RuntimeError("boom")

    j = sched.submit("flaky", flaky, OneTime(soon(10)), max_retries=3, retry=ExponentialBackoff(0.1))
    sched.wait_idle()
    gaps = [round(b - a, 1) for a, b in zip(attempts, attempts[1:])]
    print(f"flaky -> {j.status.value} after {len(attempts)} attempts; retry gaps ~{gaps}s (0.1s, then 0.2s)")

    doomed = sched.submit("doomed", lambda: 1 / 0, OneTime(soon(10)), max_retries=1, retry=FixedDelay(0.05))
    sched.wait_idle()
    print("doomed ->", doomed.status.value, "| dead letters:", [d.name for d in sched.dead_letters], "|", doomed.last_error)
    print("log:", sched.log)

    ticks: list[int] = []
    sched.submit("tick", lambda: ticks.append(1), FixedInterval(timedelta(milliseconds=100)), max_runs=3)
    victim = sched.submit("victim", lambda: ticks.append(99), OneTime(soon(500)))
    sched.cancel(victim)
    sched.wait_idle()
    print("interval job ran", len(ticks), "times; cancelled job ran:", 99 in ticks, "->", victim.status.value)
    sched.shutdown()

    pool, lock, hits = JobScheduler(workers=4), threading.Lock(), []
    pool.start()
    for i in range(200):
        pool.submit(f"j{i}", lambda i=i: (lock.acquire(), hits.append(i), lock.release()), OneTime(soon(20)))
    pool.wait_idle()
    pool.shutdown()
    print("200 jobs on 4 workers -> executed once each:", sorted(hits) == list(range(200)))
```

**Demo output (real run — deterministic on repeated runs):**

```text
cron '*/15 9-17 * * 1-5' after Fri 17:20 -> ['Fri 17:30', 'Fri 17:45', 'Mon 09:00', 'Mon 09:15', 'Mon 09:30']
cron '0 0 29 2 *' after 2026-01-01 -> 2028-02-29 (next leap day)
cron '0 12 13 * 5' (13th OR Friday) -> Fri 2026-12-04
run order with 1 worker (priority, FIFO on ties): ['urgent-1', 'urgent-2', 'mid', 'low']
flaky -> succeeded after 3 attempts; retry gaps ~[0.1, 0.2]s (0.1s, then 0.2s)
doomed -> failed | dead letters: ['doomed'] | ZeroDivisionError('division by zero')
log: ['flaky: attempt 1 failed, retry in 0.10s', 'flaky: attempt 2 failed, retry in 0.20s', 'doomed: attempt 1 failed, retry in 0.05s', 'doomed: gave up after 2 attempts -> dead letter']
interval job ran 3 times; cancelled job ran: False -> cancelled
200 jobs on 4 workers -> executed once each: True
```

Reading it: cron math handles weekends and the Friday→Monday rollover, leap day, and the OR rule; with one worker blocked by the high-priority `gate` job, the backlog is served **priority first, FIFO on ties**; `flaky` waits 0.1 s then 0.2 s between attempts (exponential); `doomed` exhausts its retry and lands in dead letters; the interval job stops after 3 runs and the cancelled job never runs; 200 jobs on 4 workers each run exactly once.

## 7. Concurrency & consistency considerations

- **Shared structures:** the delay heap is guarded by the `Condition`'s lock; the ready queue is a thread-safe `PriorityQueue`. `wait()` releases the lock while sleeping, so submitters are never blocked by a sleeping dispatcher.
- **Lost wake-ups:** `notify()` is called *under the lock* after the heap push; the dispatcher re-evaluates the earliest deadline in a loop (guards against spurious wake-ups).
- **Visibility/ordering of status:** fields are written by the owning thread then handed over through a synchronised queue — queue hand-off gives the happens-before edge.
- **Graceful shutdown:** stop flag + sentinel items with `+∞` priority → workers finish everything already queued, then exit; jobs not yet due are dropped (document it, or persist them).
- **At-least-once & idempotency:** retries mean a job may execute more than once (e.g. crashed after side effects) → jobs should be **idempotent** (idempotency keys; [idempotent operations](../../HLD/07-asynchronism/04-idempotent-operations.md)).
- **Deadlocks:** none by construction — workers never take the scheduler lock while running user code, except in short `_enqueue_delayed` calls.
- **Distributed version:** persist jobs in a DB (`due_at`, `status`, `lease_until`); workers claim with `SELECT … FOR UPDATE SKIP LOCKED` or an atomic `UPDATE … WHERE status='scheduled' AND due_at<=now()` + lease, so two nodes never run the same occurrence; leader election or sharding by `job_id` for the dispatcher. See [HLD: distributed job scheduler](../../HLD/13-case-studies/24-distributed-job-scheduler.md) and [distributed locking](../../HLD/12-distributed-systems-advanced/05-distributed-locking-and-id-generation.md).

## 8. Extensibility — "what if the interviewer adds…"

| Follow-up | How the design absorbs it |
|---|---|
| **Starvation of low-priority jobs** | Priority **aging**: effective priority = `priority + age/Δ`; implement by re-keying in the ready queue periodically or using multi-level queues with weighted round-robin. |
| **Job dependencies (DAG)** | `depends_on` list + counter; a job enters the delay heap when its counter hits 0 (completion events decrement children). |
| **Timeouts / hung jobs** | Run `fn` in a worker with a deadline; Python can't kill threads → use subprocess/`concurrent.futures` with processes, or cooperative cancellation tokens. |
| **Persistence / crash recovery** | A `JobStore` interface (in-memory, SQL); on start, reload `SCHEDULED/RETRYING/RUNNING` jobs (RUNNING → treat as retry). |
| **Metrics & hooks** | Observer `JobListener.on_start/on_success/on_failure`; export counters/histograms. |
| **Distributed workers** | Replace the in-process ready queue with a broker/queue ([message queues](../../HLD/07-asynchronism/01-message-queues.md)); keep the delay-queue + dispatcher on a leader. |

## 9. Testing approach

| Test | Intent |
|---|---|
| Cron `next_run` for rollovers (Fri → Mon), steps, ranges | Pure, deterministic schedule logic |
| Backoff sequence `[1,2,4,5,5]` with cap | Retry policy |
| Single worker + gate job → priority/FIFO order | Ready-queue semantics |
| Flaky job succeeds on attempt 3; always-failing job → dead letter | Retries / DLQ |
| 300 jobs × 8 workers → each executed exactly once | Thread safety |

```python
import threading
import time
import unittest
from datetime import datetime, timedelta

from job_scheduler import CronSchedule, ExponentialBackoff, FixedDelay, JobScheduler, JobStatus, OneTime


def soon(ms):
    return datetime.now() + timedelta(milliseconds=ms)


class CronTests(unittest.TestCase):
    def test_step_range_and_weekday(self):
        c = CronSchedule("*/15 9-17 * * 1-5")
        self.assertEqual(c.next_run(datetime(2026, 12, 4, 17, 50)), datetime(2026, 12, 7, 9, 0))  # Fri 17:50 -> Mon 09:00

    def test_dom_or_dow_when_both_restricted(self):
        c = CronSchedule("0 12 13 * 5")  # 13th OR Friday
        self.assertEqual(c.next_run(datetime(2026, 12, 1)), datetime(2026, 12, 4, 12, 0))


class RetryTests(unittest.TestCase):
    def test_backoff_grows_and_caps(self):
        b = ExponentialBackoff(1, factor=2, cap=5)
        self.assertEqual([b.delay(i) for i in range(1, 6)], [1, 2, 4, 5, 5])


class SchedulerTests(unittest.TestCase):
    def test_priority_order_when_backlogged(self):
        s, order = JobScheduler(workers=1), []
        s.start()
        s.submit("gate", lambda: time.sleep(0.2), OneTime(soon(10)), priority=100)
        for n, p in [("a", 1), ("b", 5), ("c", 5)]:
            s.submit(n, lambda n=n: order.append(n), OneTime(soon(60)), priority=p)
        self.assertTrue(s.wait_idle()); s.shutdown()
        self.assertEqual(order, ["b", "c", "a"])

    def test_retry_then_success_and_dead_letter(self):
        s, calls = JobScheduler(workers=2), []
        s.start()

        def flaky():
            calls.append(1)
            if len(calls) < 3:
                raise RuntimeError
        ok = s.submit("ok", flaky, OneTime(soon(5)), max_retries=3, retry=FixedDelay(0.02))
        bad = s.submit("bad", lambda: 1 / 0, OneTime(soon(5)), max_retries=1, retry=FixedDelay(0.02))
        self.assertTrue(s.wait_idle()); s.shutdown()
        self.assertEqual((ok.status, len(calls)), (JobStatus.SUCCEEDED, 3))
        self.assertEqual((bad.status, bad.runs), (JobStatus.FAILED, 1))
        self.assertEqual(s.dead_letters, [bad])

    def test_exactly_once_execution_across_workers(self):
        s, hits, lock = JobScheduler(workers=8), [], threading.Lock()
        s.start()
        for i in range(300):
            s.submit(f"j{i}", lambda i=i: (lock.acquire(), hits.append(i), lock.release()), OneTime(soon(10)))
        self.assertTrue(s.wait_idle()); s.shutdown()
        self.assertEqual(sorted(hits), list(range(300)))


if __name__ == "__main__":
    unittest.main()
```

```text
Ran 6 tests in 0.358s
OK
```

Avoid sleep-based assertions on exact timing; assert **orderings** and **lower bounds** (e.g. gap ≥ 0.1 s). For fully deterministic tests inject a `Clock` and a manually advanced fake time (the pure schedule classes already make most logic clock-free).

## 10. Interview Q&A

**Q1. Why a heap, and what are the complexities?** A min-heap keyed by due time gives `O(1)` peek-next-due and `O(log n)` insert/pop. A sorted list is `O(n)` insert; a timer wheel is `O(1)` insert/expire for huge numbers of coarse timers; a heap is the right default.

**Q2. How does the dispatcher avoid busy-waiting?** `Condition.wait(timeout = earliest_due − now)`; woken early by `notify()` when a sooner job is submitted. CPU use is ~0 while idle.

**Q3. How do you implement priority among due jobs?** Move due jobs into a priority queue keyed `(-priority, seq)`; workers pop from it. `seq` makes ties FIFO and keeps tuples comparable (never compare `Job` objects).

**Q4. Exponential backoff — why jitter?** Without it, jobs that failed together retry together (thundering herd) and hammer the recovering dependency. Jitter spreads retries; cap prevents unbounded waits. "Full jitter" (`uniform(0, delay)`) is the AWS-recommended variant.

**Q5. How does cron `next_run` work and its complexity?** Start at the next minute; if month/day/hour don't match, jump to the next month/day/hour boundary, else step minutes. Worst case ~`12 + 31 + 24 + 60` jumps per year of search → effectively constant. A naive minute-by-minute scan is `O(525k)` for a yearly job.

**Q6. At-least-once vs exactly-once?** Retries and crashes make exactly-once impossible without cooperation; we guarantee at-least-once and require idempotent jobs (idempotency key / dedupe table). In a distributed deployment use leases to avoid concurrent duplicates.

**Q7. How do you stop a recurring job from overlapping itself?** Compute and enqueue the next occurrence only after the current run finishes (done here), or hold a per-job `running` flag/lock and apply a policy (skip/queue/kill) at fire time.

**Q8. How would you shut down safely?** Stop the dispatcher, enqueue sentinels sorted *after* real work, join workers; persist not-yet-run jobs if durability matters. Timeouts on join to avoid hanging deploys.

**Q9. What if a job runs longer than its interval?** Misfire policy decides: skip missed runs (done), run once immediately, or catch up. Expose per-job policy; alert if lag grows.

**Q10. How would you scale this across machines?** Persist jobs; many stateless workers claim due jobs atomically with a lease; shard the due-time index by `job_id` hash or let a leader dispatch into a queue; heartbeats extend leases; expired leases are re-claimed (this is why jobs must be idempotent). See the [HLD case study](../../HLD/13-case-studies/24-distributed-job-scheduler.md).

## 11. Common mistakes / red flags

- ❌ `while True: sleep(1); scan all jobs` (O(n) polling, 1 s granularity).
- ❌ One heap by `(time, priority)` and calling it "priority scheduling".
- ❌ Running user code on the dispatcher thread (one slow job stalls everything).
- ❌ Retrying immediately in a tight loop (no backoff/jitter), or retrying forever.
- ❌ Cron parsed with ad-hoc string checks; ignoring DOM/DOW OR-rule and month lengths.

## 12. Level calibration

| Level | Expected |
|---|---|
| **Mid** | Job class, priority queue, worker threads, simple delay via sleep, basic retry count. |
| **Senior** | Delay heap + ready queue, condition-variable dispatcher, Strategy for schedule/retry, correct cron parsing, backoff + jitter, dead letters, graceful shutdown, tests focusing on ordering. |
| **Staff** | Distributed design (leases, `SKIP LOCKED`, leader/sharding), idempotency & exactly-once-effect, misfire/timezone policy, timer wheels at scale, isolation (process/containers), backpressure and fairness (aging, per-tenant quotas), observability/SLOs for lag. |

---

**Sources / further reading (paraphrased):** [ashishps1/awesome-low-level-design](https://github.com/ashishps1/awesome-low-level-design) (job scheduler problem), [donnemartin/system-design-primer](https://github.com/donnemartin/system-design-primer) (asynchronism / task queues); [AWS Architecture Blog — Exponential Backoff and Jitter](https://aws.amazon.com/blogs/architecture/exponential-backoff-and-jitter/); POSIX [crontab specification](https://pubs.opengroup.org/onlinepubs/9699919799/utilities/crontab.html).
