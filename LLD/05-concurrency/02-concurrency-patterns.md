# Concurrency Patterns

> **Level:** Intermediate → Advanced · **Read time:** ~35 min · **Language:** Python 3.10+
> **Prerequisites:** [Concurrency fundamentals](01-concurrency-fundamentals.md), [Command](../04-behavioral-patterns/04-command.md), [Observer](../04-behavioral-patterns/02-observer.md)
> **Next:** [Concurrency problems](03-concurrency-problems.md)

## 1. TL;DR

- Concurrency patterns are **reusable structures** that keep shared state safe by *design*: hand work through queues, bound resources with pools, separate readers from writers, confine state to a single owner (actors).
- **Producer-consumer** (bounded queue) is the backbone: decouples rates and gives back-pressure.
- **Thread pool** bounds the number of threads and reuses them; **futures** carry results/exceptions back.
- **Reader-writer** lock = many readers or one writer; **signalling** = events/conditions/latches/barriers.
- **Actor model** = each actor owns its state and processes one message at a time from a mailbox: no locks inside.
- **Fork-join** = divide and conquer on a pool (map/reduce on cores).

## 2. Why this matters in interviews

These are the building blocks behind LLD problems such as the [Job Scheduler](../06-lld-problems/36-job-scheduler.md), [Pub/Sub](../06-lld-problems/17-pub-sub-system.md), [Rate Limiter](../06-lld-problems/18-rate-limiter.md), [Logging Framework](../06-lld-problems/05-logging-framework.md) (async appenders), [Notification System](../06-lld-problems/24-notification-system.md) and [LRU Cache](../06-lld-problems/13-lru-cache.md). Interviewers ask: "make it async", "what if 10k requests arrive at once", "how do you bound memory", "how do you shut down cleanly".

## 3. Pattern catalogue

| Pattern | Problem | Core tool | Seen in |
|---|---|---|---|
| Producer-consumer | Rate mismatch, decoupling | Bounded blocking queue | Logging, job queues, pub/sub |
| Thread pool / executor | Thread-per-task is costly/unbounded | Fixed workers + task queue | Servers, schedulers |
| Reader-writer | Read-mostly shared data | RW lock / snapshots | Caches, config |
| Signalling | One thread waits for an event/state | Event, Condition, latch, barrier | Startup, phases |
| Actor model | Shared mutable state | Mailbox per owner | Chat, game rooms, accounts |
| Futures/promises | Get async results/errors | `Future`, `CompletableFuture` | Parallel calls, fan-out |
| Fork-join | Divide & conquer in parallel | Pool + recursive split/merge | Sorting, aggregation |

### 3.1 Producer-consumer

```mermaid
flowchart LR
    P1[Producer 1] --> Q[["Bounded queue (capacity N)"]]
    P2[Producer 2] --> Q
    Q --> C1[Consumer 1]
    Q --> C2[Consumer 2]
```

A **bounded** queue gives **back-pressure**: when full, producers block (or the system sheds load). Unbounded queues hide overload until memory dies ([back pressure](../../HLD/07-asynchronism/03-back-pressure.md)). Use a **sentinel** ("poison pill") per consumer to shut down cleanly.

```python
import queue, threading

SENTINEL = object()

def producer(q: queue.Queue, name: str, n: int):
    for i in range(n):
        q.put(f"{name}-{i}")               # blocks when full => back-pressure
    # one sentinel per consumer is sent by the coordinator, below

def consumer(q: queue.Queue, results: list, lock: threading.Lock):
    while True:
        item = q.get()
        try:
            if item is SENTINEL:
                return
            with lock:
                results.append(item.upper())
        finally:
            q.task_done()

if __name__ == "__main__":
    q, results, lock = queue.Queue(maxsize=5), [], threading.Lock()
    consumers = [threading.Thread(target=consumer, args=(q, results, lock)) for _ in range(3)]
    producers = [threading.Thread(target=producer, args=(q, f"p{k}", 10)) for k in range(2)]
    for t in consumers + producers: t.start()
    for t in producers: t.join()
    for _ in consumers: q.put(SENTINEL)        # shut down after all work is queued
    for t in consumers: t.join()
    print(len(results), "items processed;", sorted(results)[:3], "...")
    assert len(results) == 20
```

Variants: priority queue ([`queue.PriorityQueue`](https://docs.python.org/3/library/queue.html)), multiple queues per priority, drop-oldest/drop-newest policies, batching consumers, acks and retries (message-queue semantics: [message queues](../../HLD/07-asynchronism/01-message-queues.md)).

### 3.2 Thread pool (executor)

Creating a thread per task costs memory/CPU and has no upper bound. A **pool** keeps N workers pulling tasks from a queue. Size it: CPU-bound ≈ #cores; I/O-bound ≈ cores × (1 + wait/compute). Always define a **rejection policy** for a full queue (block, caller-runs, drop, raise). Below: a minimal pool to show the internals, then the stdlib one.

```python
import queue, threading
from concurrent.futures import ThreadPoolExecutor, Future

class MiniPool:
    def __init__(self, workers: int, capacity: int = 100):
        self._tasks: queue.Queue = queue.Queue(maxsize=capacity)
        self._closed = False
        self._threads = [threading.Thread(target=self._run, daemon=True) for _ in range(workers)]
        for t in self._threads: t.start()

    def submit(self, fn, *args) -> Future:
        if self._closed: raise RuntimeError("pool is shut down")
        f: Future = Future()
        self._tasks.put((f, fn, args))          # blocks when saturated (caller-blocks policy)
        return f

    def _run(self):
        while True:
            item = self._tasks.get()
            if item is None: return             # poison pill
            f, fn, args = item
            if not f.set_running_or_notify_cancel(): continue
            try:
                f.set_result(fn(*args))
            except BaseException as e:           # propagate failures to the caller
                f.set_exception(e)

    def shutdown(self):
        self._closed = True
        for _ in self._threads: self._tasks.put(None)
        for t in self._threads: t.join()

if __name__ == "__main__":
    pool = MiniPool(workers=3)
    futs = [pool.submit(pow, i, 2) for i in range(6)] + [pool.submit(lambda: 1 / 0)]
    for f in futs:
        try: print(f.result(), end=" ")
        except ZeroDivisionError as e: print(f"[error: {e}]")
    pool.shutdown()

    with ThreadPoolExecutor(max_workers=3) as ex:          # the stdlib way
        print(list(ex.map(lambda x: x * x, range(6))))
```

### 3.3 Reader-writer

Many readers **or** one writer. Python has no stdlib RW lock; here is a **writer-preferring** one (prevents writer starvation) built on a condition variable.

```python
import threading, time
from contextlib import contextmanager

class ReadWriteLock:
    def __init__(self):
        self._cond = threading.Condition()
        self._readers = 0
        self._writer = False
        self._writers_waiting = 0

    @contextmanager
    def read(self):
        with self._cond:
            while self._writer or self._writers_waiting:    # writer preference
                self._cond.wait()
            self._readers += 1
        try: yield
        finally:
            with self._cond:
                self._readers -= 1
                if self._readers == 0: self._cond.notify_all()

    @contextmanager
    def write(self):
        with self._cond:
            self._writers_waiting += 1
            while self._writer or self._readers:
                self._cond.wait()
            self._writers_waiting -= 1
            self._writer = True
        try: yield
        finally:
            with self._cond:
                self._writer = False
                self._cond.notify_all()

class Config:
    def __init__(self): self._d, self._rw = {"v": 0}, ReadWriteLock()
    def get(self, k):
        with self._rw.read(): return self._d[k]
    def set(self, k, v):
        with self._rw.write(): self._d[k] = v

if __name__ == "__main__":
    cfg, seen = Config(), []
    def reader():
        for _ in range(200): seen.append(cfg.get("v"))
    def writer():
        for i in range(1, 51): cfg.set("v", i)
    ts = [threading.Thread(target=reader) for _ in range(4)] + [threading.Thread(target=writer)]
    [t.start() for t in ts]; [t.join() for t in ts]
    print("final:", cfg.get("v"), "| reads:", len(seen))
    assert cfg.get("v") == 50
```

Cheaper alternatives for read-mostly data: **copy-on-write** (writers build a new immutable snapshot and swap a reference atomically), used by Java's `CopyOnWriteArrayList` and many config systems.

### 3.4 Signalling

Pick the lightest tool: `Event` (one-shot or toggle flag), `Condition` (predicate on shared state), `Semaphore` (hand-off permits), `CountDownLatch`-style (wait for N completions), `Barrier` (N threads meet at a point, then proceed together).

```python
import threading

class CountDownLatch:                         # Java's CountDownLatch
    def __init__(self, n): self._n, self._c = n, threading.Condition()
    def count_down(self):
        with self._c:
            self._n -= 1
            if self._n <= 0: self._c.notify_all()
    def wait(self, timeout=None):
        with self._c:
            return self._c.wait_for(lambda: self._n <= 0, timeout)

if __name__ == "__main__":
    start = threading.Event()                 # starting gun: all workers released together
    done = CountDownLatch(3)
    barrier = threading.Barrier(3)            # all must finish phase 1 before phase 2
    log, lock = [], threading.Lock()

    def worker(i):
        start.wait()
        with lock: log.append(f"w{i}:phase1")
        barrier.wait()
        with lock: log.append(f"w{i}:phase2")
        done.count_down()

    ts = [threading.Thread(target=worker, args=(i,)) for i in range(3)]
    [t.start() for t in ts]
    start.set()
    assert done.wait(2)
    [t.join() for t in ts]
    phase1_last = max(i for i, s in enumerate(log) if "phase1" in s)
    phase2_first = min(i for i, s in enumerate(log) if "phase2" in s)
    print(log); assert phase1_last < phase2_first
```

### 3.5 Actor model

An **actor** has private state, a **mailbox**, and processes **one message at a time**; the only way to interact is by sending messages. No shared state ⇒ no locks inside the actor; concurrency is *between* actors. Used by Erlang/Elixir, Akka, Orleans; in LLD it is a way to make a **single-writer** component (account, game room, rate-limit bucket per key, order book).

```python
import queue, threading
from concurrent.futures import Future

class Actor:
    def __init__(self):
        self._mailbox: queue.Queue = queue.Queue()
        self._t = threading.Thread(target=self._loop, daemon=True); self._t.start()
    def tell(self, msg, *args):                         # fire and forget
        self._mailbox.put((msg, args, None))
    def ask(self, msg, *args) -> Future:                # request-reply
        f = Future(); self._mailbox.put((msg, args, f)); return f
    def stop(self):
        self._mailbox.put(("__stop__", (), None)); self._t.join()
    def _loop(self):
        while True:
            msg, args, fut = self._mailbox.get()
            if msg == "__stop__": return
            try:
                res = getattr(self, f"on_{msg}")(*args)  # single-threaded: no locks needed
                if fut: fut.set_result(res)
            except Exception as e:
                if fut: fut.set_exception(e)

class BankAccount(Actor):
    def __init__(self, bal=0): self.bal = bal; super().__init__()
    def on_deposit(self, n): self.bal += n
    def on_withdraw(self, n):
        if n > self.bal: raise ValueError("insufficient funds")
        self.bal -= n
    def on_balance(self): return self.bal

if __name__ == "__main__":
    acct = BankAccount(100)
    ts = [threading.Thread(target=lambda: [acct.tell("deposit", 1) for _ in range(1000)]) for _ in range(4)]
    [t.start() for t in ts]; [t.join() for t in ts]
    print("balance:", acct.ask("balance").result())
    try: acct.ask("withdraw", 10**6).result()
    except ValueError as e: print("rejected:", e)
    acct.stop()
```

Trade-offs: no lock bugs and easy distribution, but message ordering/failure handling/back-pressure (bounded mailboxes) are on you, and request-reply across actors can deadlock if two actors `ask` each other synchronously.

### 3.6 Futures and promises

A **future** is a read-only handle to a result that will exist later (or an exception); a **promise** is the writable side that completes it. Python: `concurrent.futures.Future`, `asyncio.Future`; Java: `Future`, `CompletableFuture` (composition: `thenApply`, `thenCompose`, `allOf`); JS: `Promise`. Key operations: `result(timeout)`, callbacks (`add_done_callback`), **compose**, **fan-out/fan-in**, cancellation, timeouts.

```python
from concurrent.futures import ThreadPoolExecutor, as_completed, wait, FIRST_COMPLETED
import time

def fetch(name, delay, fail=False):
    time.sleep(delay)
    if fail: raise RuntimeError(f"{name} failed")
    return f"{name}:ok"

if __name__ == "__main__":
    with ThreadPoolExecutor(4) as ex:
        futs = {ex.submit(fetch, "a", 0.03): "a",
                ex.submit(fetch, "b", 0.01): "b",
                ex.submit(fetch, "c", 0.02, True): "c"}
        for f in as_completed(futs):                      # fan-in as they finish
            try: print(f.result())
            except RuntimeError as e: print("error:", e)

        f1 = ex.submit(fetch, "primary", 0.05); f2 = ex.submit(fetch, "replica", 0.01)
        done, pending = wait([f1, f2], return_when=FIRST_COMPLETED)   # hedged request
        print("fastest:", next(iter(done)).result())

        ex.submit(fetch, "user", 0.01).add_done_callback(lambda f: print("callback:", f.result()))
        time.sleep(0.05)
```

Pitfall: **blocking a pool thread on another future from the same pool** can deadlock (pool starvation). Always set timeouts on `result()`.

### 3.7 Fork-join

Recursively **split** a task until small, run subtasks in parallel, **join** results. Java's `ForkJoinPool` adds **work stealing**: idle workers steal from busy workers' deques. In CPython use processes for CPU-bound fork-join (GIL), threads for I/O.

```python
from concurrent.futures import ProcessPoolExecutor, ThreadPoolExecutor

def seq_sum(xs): return sum(xs)

def parallel_sum(xs, ex, threshold=10_000):
    # split into chunks (a flat fork-join), then join by combining partial results
    chunks = [xs[i:i + threshold] for i in range(0, len(xs), threshold)]
    return sum(ex.map(seq_sum, chunks))

def merge_sort(xs, depth=0):
    if len(xs) <= 1: return xs
    mid = len(xs) // 2
    left, right = merge_sort(xs[:mid], depth + 1), merge_sort(xs[mid:], depth + 1)   # fork (sequential here)
    out, i, j = [], 0, 0
    while i < len(left) and j < len(right):
        if left[i] <= right[j]: out.append(left[i]); i += 1
        else: out.append(right[j]); j += 1
    return out + left[i:] + right[j:]

if __name__ == "__main__":
    data = list(range(100_000))
    with ThreadPoolExecutor(4) as ex:
        print("parallel sum:", parallel_sum(data, ex), "== sequential:", sum(data))
    print("merge sort ok:", merge_sort([5, 2, 9, 1, 5, 6]) == [1, 2, 5, 5, 6, 9])
```

Rules: pick a **threshold** (too fine ⇒ overhead dominates); subtasks must be independent (no shared mutation); avoid blocking I/O inside CPU fork-join pools.

## 4. Decision guide

| Situation | Pattern |
|---|---|
| Producers faster than consumers | Bounded producer-consumer + back-pressure |
| Many short tasks | Thread pool + futures |
| Config/cache read 100:1 vs write | RW lock or copy-on-write |
| Phases/start gates | Event / barrier / latch |
| Entity with lots of state transitions & concurrent callers | Actor / per-key serial executor |
| Parallel CPU-bound aggregation | Fork-join / process pool |
| Call N services, combine | Futures fan-out + timeouts |

## 5. Real-world examples

- **Java**: `ExecutorService`, `ForkJoinPool` (parallel streams), `CompletableFuture`, `ReentrantReadWriteLock`, `LinkedBlockingQueue`.
- **Python**: `concurrent.futures`, `asyncio.Queue`, Celery workers ([task queues](../../HLD/07-asynchronism/02-task-queues-and-background-jobs.md)).
- **Akka / Erlang / Orleans** (actors); **Kafka consumers** (producer-consumer at scale: [Kafka](../../HLD/07-asynchronism/05-kafka-and-event-streaming.md)); **Nginx** worker model; **Node.js** event loop.

## 6. Pitfalls

- Unbounded queues/thread pools, no shutdown, daemon threads that lose work on exit.
- Forgetting to propagate worker exceptions (use futures).
- Pool starvation (tasks waiting on other tasks in the same pool).
- RW lock reader-preference starving writers; RW lock overhead exceeding gains on short sections.
- `ask` cycles between actors.
- Fork-join with tiny thresholds or shared mutable state.

## 7. Interview Q&A

1. **Design a producer-consumer. How do you handle full/empty and shutdown?** — Bounded blocking queue (two conditions or `queue.Queue`); producers block on full (back-pressure); poison pills (one per consumer) or a closed flag for shutdown; `task_done/join` to await completion.
2. **Why a thread pool rather than thread-per-request?** — Bounded resource use, reuse of threads, queueing smooths bursts; avoids thrashing. Needs sizing and a rejection policy.
3. **How do you size a pool?** — CPU-bound: ~cores (+1); I/O-bound: cores × (1 + wait/compute); measure; separate pools per workload (bulkhead: [resiliency patterns](../../HLD/11-reliability-resiliency-security/02-resiliency-patterns.md)).
4. **Implement a read-write lock; what about starvation?** — Counter of readers + writer flag + waiting-writers count under a condition variable; writer preference prevents starvation but may delay readers; fair queue is another option.
5. **Event vs Condition vs Semaphore?** — Event: boolean flag broadcast; Condition: wait on arbitrary predicate under a lock; Semaphore: counted permits.
6. **What is the actor model and what problem does it solve?** — Encapsulated state + mailbox + sequential processing; removes shared-state locking, scales across cores/machines; costs: async complexity, ordering, mailbox back-pressure.
7. **Future vs Promise?** — Future = consumer-side handle, Promise = producer-side setter (Python's `Future` has both `set_result` and `result`).
8. **How do you add timeouts and cancellation to async work?** — `future.result(timeout)`, cooperative cancellation flag/Event checked by the task, `cancel()` only prevents tasks not yet started; always release resources in `finally`.
9. **What is work stealing?** — Each worker has a deque; idle workers steal from the tail of others' deques, balancing load with low contention (Java `ForkJoinPool`).
10. **How do you shut down a pool gracefully?** — Stop accepting tasks, drain queue (or cancel pending), send poison pills/`shutdown(wait=True)`, join with timeout, then force-interrupt if needed.
11. **How would you implement per-key ordering with parallelism?** — Hash keys to N single-thread executors/actors (like Kafka partitions); same key → same thread → ordered; different keys run in parallel.
12. **Pool deadlock example?** — A task in a 1-thread pool submits a subtask to the same pool and waits on it; the only worker is blocked → deadlock. Use separate pools or non-blocking composition.

**Interviewer's lens:** 🟢 bounds everything (queues, threads), plans shutdown and error propagation, picks message-passing over locking when state ownership is clear. 🔴 unbounded queues, silent worker death, no discussion of sizing.

## 8. Cheat sheet

- **Bounded queue** = decoupling + back-pressure; sentinel for shutdown.
- **Pool**: bound threads, queue tasks, define rejection, propagate exceptions via futures.
- **RW lock**: many readers / one writer; mind starvation; or copy-on-write.
- **Signalling**: Event (flag), Condition (predicate), Latch (N completions), Barrier (rendezvous).
- **Actor**: private state + mailbox + one message at a time.
- **Futures**: results/exceptions as values; compose, time out, hedge.
- **Fork-join**: split → parallel → merge; threshold matters.

## 9. Further reading

- Python docs: [`concurrent.futures`](https://docs.python.org/3/library/concurrent.futures.html), [`queue`](https://docs.python.org/3/library/queue.html), [`threading`](https://docs.python.org/3/library/threading.html)
- Java: [`ForkJoinPool`](https://docs.oracle.com/en/java/javase/21/docs/api/java.base/java/util/concurrent/ForkJoinPool.html), [`CompletableFuture`](https://docs.oracle.com/en/java/javase/21/docs/api/java.base/java/util/concurrent/CompletableFuture.html)
- Carl Hewitt's Actor model; [Akka docs](https://doc.akka.io/)
- Related: [concurrency fundamentals](01-concurrency-fundamentals.md), [concurrency problems](03-concurrency-problems.md), [message queues](../../HLD/07-asynchronism/01-message-queues.md)
