# Task Queues & Background Jobs

> **Roadmap node(s):** Task Queues · Background Jobs (Schedule Driven Jobs, Event-Driven Jobs, Returning Results) · **Level:** Intermediate · **Read time:** ~25 min
> **Prerequisites:** [Message Queues](01-message-queues.md), [Horizontal Scaling](../04-load-balancing-and-app-layer/03-horizontal-scaling.md)

## 1. TL;DR

- A **task queue** is a message queue specialised for *units of work*: producers enqueue "call function `f` with args `a`", worker processes pull and execute them (Celery, Sidekiq, Resque, BullMQ, RQ, Temporal workers, AWS SQS + Lambda).
- A **background job** is work done **outside the request/response path**: sending email, resizing images, generating reports, syncing data, billing runs.
- Three trigger styles: **schedule-driven** (cron-like), **event-driven** (a message/webhook/DB change triggers it), and **on-demand with a returned result** (user asked for something slow; they get a job id and fetch the result later).
- **Returning results**: HTTP `202 Accepted` + job ID → client **polls** `GET /jobs/{id}`, receives a **webhook/callback**, or gets a **push** (WebSocket/SSE). Store state: `PENDING → RUNNING → SUCCEEDED/FAILED`.
- Jobs must be **idempotent, retryable with backoff + jitter, time-limited, and observable**; long jobs need checkpoints, heartbeats and a **dead-letter** path.
- Schedulers in a multi-node fleet need **leader election or locks** so a cron job runs once, not N times.

## 2. Why this matters in interviews

"Don't do it in the request path" is a standard interview refrain: image upload → thumbnails, signup → welcome email, checkout → invoice PDF, video → transcoding, "export my data", nightly reconciliation, ad-click aggregation, web crawler frontier. The interviewer wants to see you can (a) pick the trigger style, (b) design the **status/result API**, (c) handle retries and duplicates, and (d) avoid the classic scheduler bug of running a job on every instance. It is the bridge to [Distributed job scheduler](../13-case-studies/24-distributed-job-scheduler.md) and [Notification system](../13-case-studies/09-notification-system.md).

## 3. Core concepts (from first principles)

### 3.1 Synchronous vs background work

A web request has a **latency budget** (~100–500 ms for good UX; proxies time out at 30–60 s). Anything that is slow (seconds–hours), unreliable (third-party API), CPU-heavy, or non-essential to the immediate response belongs in the background. The request path does the *minimum*: validate, persist intent, enqueue, return.

```text
Sync:   Client ──► API ── resize image (3s) ── send email (1s) ──► 200 OK (4s+)
Async:  Client ──► API ── save + enqueue ──► 202 Accepted (30ms)
                              └─► Worker: resize ─► email ─► mark done
```

### 3.2 Task queue anatomy

| Component | Role | Examples |
|---|---|---|
| **Producer** | Creates tasks (`send_email.delay(user_id)`) | Web app, other worker |
| **Broker** | Stores pending tasks durably | Redis, RabbitMQ, SQS |
| **Worker** | Executes tasks; scaled horizontally | Celery worker, Sidekiq process |
| **Result backend** | Stores state/return values (optional) | Redis, DB, S3 |
| **Scheduler** | Enqueues tasks at times/intervals | Celery beat, Sidekiq-cron, Kubernetes CronJob, Airflow, Quartz |
| **Dead-letter / failed set** | Parks exhausted tasks | Sidekiq "Dead", DLQ |

Task queue vs message queue: the *transport* is the same; the task queue adds **function registry, serialisation of call + args, retries/backoff, scheduling, rate limits, result tracking and worker lifecycle management**.

### 3.3 The three trigger styles (roadmap: Background Jobs)

#### a) Schedule-driven jobs
Time is the trigger: nightly billing, hourly cache warm-up, daily report, token cleanup, TTL sweeps, reconciliation.
- Expressed as cron (`0 2 * * *`), fixed rate, or "run X after Y".
- **Problems:** (1) every app instance has the same cron → duplicate runs; (2) missed runs when scheduler is down (catch-up policy); (3) overlap if a run takes longer than the interval; (4) thundering herd when everyone schedules at `:00`; (5) timezones and DST.
- **Solutions:** a single scheduler (leader-elected) that only *enqueues* jobs for a worker pool; a **distributed lock / lease** per job-run key (`job:billing:2026-11-29`); `concurrencyPolicy: Forbid` (K8s CronJob); **jitter** on start times; store `last_run` and define misfire policy (skip / run once / run all).

#### b) Event-driven jobs
An event is the trigger: `UserSignedUp`, `ImageUploaded` (S3 event), `PaymentSucceeded`, DB change (CDC), webhook arrival.
- Natural fit for queues/pub-sub: the producer emits an event, any number of jobs react independently ([Pub/Sub](06-publish-subscribe.md)).
- Benefits: low latency, no polling, loose coupling. Risks: event storms, duplicate events (use [idempotency](04-idempotent-operations.md)), ordering, lost events if emit isn't atomic with the state change (use outbox).

#### c) Jobs that return results
The user triggers a long task and wants the outcome: "generate my report", "export CSV", "run ML inference", "transcode video".
- API pattern (this is the **Asynchronous Request-Reply** pattern, see [messaging patterns](../10-cloud-design-patterns/03-messaging-patterns.md)):
  1. `POST /reports` → `202 Accepted`, `Location: /jobs/42`, body `{ "job_id": "42", "status": "PENDING" }`.
  2. Client **polls** `GET /jobs/42` → `{ "status": "RUNNING", "progress": 0.4 }` … finally `{ "status": "SUCCEEDED", "result_url": "https://…/report.csv" }` (or `303 See Other` redirect).
  3. Alternatives to polling: **webhook/callback** to a client-provided URL (sign it, retry it), **WebSocket / SSE** push, or email/notification when done.
- Store the **job record** (id, owner, type, params hash, status, attempts, timestamps, result pointer, error). Return big results via object storage + pre-signed URL (valet key), not in the queue/status response.
- Include `Retry-After` header on polling, use exponential polling intervals, expire results (TTL) and authorise by owner.

## 4. How it works

### 4.1 End-to-end flow with result tracking

```mermaid
sequenceDiagram
    participant U as Client
    participant A as API server
    participant DB as Job store (DB)
    participant Q as Task queue
    participant W as Worker pool
    participant S as Object storage
    U->>A: POST /reports
    A->>DB: INSERT job(id=42, PENDING)
    A->>Q: enqueue(job 42)
    A-->>U: 202 Accepted, Location /jobs/42
    W->>Q: pull job 42
    W->>DB: status = RUNNING
    W->>S: upload report.csv
    W->>DB: status = SUCCEEDED, result_url
    U->>A: GET /jobs/42 (poll, backoff)
    A->>DB: read
    A-->>U: 200 SUCCEEDED + result_url
```

### 4.2 Job state machine

```mermaid
stateDiagram-v2
    [*] --> PENDING
    PENDING --> RUNNING: worker picks up
    RUNNING --> SUCCEEDED: done
    RUNNING --> RETRYING: transient error
    RETRYING --> RUNNING: after backoff + jitter
    RETRYING --> DEAD: attempts exhausted
    RUNNING --> DEAD: non-retryable error
    PENDING --> CANCELLED: user cancels
    SUCCEEDED --> [*]
    DEAD --> [*]
```

Make transitions **conditional updates** (`UPDATE jobs SET status='RUNNING' WHERE id=? AND status IN ('PENDING','RETRYING')`) so two workers cannot both claim the same job.

### 4.3 Scheduled jobs in a fleet

```mermaid
flowchart LR
    CRON["Scheduler (leader-elected or single K8s CronJob)"] -->|"enqueue nightly-billing:2026-11-29"| Q["Task queue"]
    Q --> W1["Worker 1"]
    Q --> W2["Worker 2"]
    W1 -->|"acquire lease job:run-key"| LOCK[("Lock / unique constraint")]
    W2 -->|"lease taken, skip"| LOCK
```

Two layers of defence: one scheduler instance (election/lease) *and* a unique **run key** so a duplicate enqueue is harmless. See [Leader election](../10-cloud-design-patterns/01-design-and-implementation-patterns.md) and [distributed locking](../12-distributed-systems-advanced/05-distributed-locking-and-id-generation.md).

### 4.4 Retries, backoff and jitter

Transient failures (timeouts, 503, deadlocks) deserve retries; permanent failures (validation errors, 4xx) do not. Use **capped exponential backoff with jitter**:

```
delay = random(0, min(cap, base * 2^attempt))      # "full jitter"
```

Jitter desynchronises clients so retries do not arrive in waves — see [Retry Storm](../08-performance-antipatterns/02-compute-and-resource-antipatterns.md) and the [AWS Architecture Blog on backoff & jitter](https://aws.amazon.com/builders-library/timeouts-retries-and-backoff-with-jitter/). Set a **max attempts** and a **total deadline**; classify errors as retryable vs fatal; DLQ the rest.

### 4.5 Long-running jobs

- **Timeouts:** hard (kill) and soft (raise exception for cleanup). Celery: `soft_time_limit`, `time_limit`.
- **Heartbeats / lease renewal:** worker periodically extends visibility timeout or updates `heartbeat_at`; a reaper requeues jobs whose heartbeat is stale.
- **Checkpointing:** process in chunks (`WHERE id > last_id LIMIT 1000`), store cursor, resume after crash.
- **Fan-out / fan-in:** split a big job into many small tasks (map), track completion count (reduce). Celery "chord", Temporal child workflows, AWS Step Functions Map state.
- For multi-step, durable flows with timers and compensation, use a **workflow engine** (Temporal, Cadence, Step Functions, Airflow for batch DAGs) rather than hand-rolled chains.

### 4.6 Queue topology and fairness

- **Separate queues per priority/latency class** (`critical`, `default`, `bulk`) with dedicated worker pools — otherwise a 1M-email campaign starves password-reset emails ([Noisy Neighbor](../08-performance-antipatterns/02-compute-and-resource-antipatterns.md)).
- **Per-tenant fairness:** sharded queues or token buckets so a single tenant cannot hog workers.
- **Rate limit** outbound calls to third parties (Celery `rate_limit`, Sidekiq Enterprise limiters).
- **Autoscale** on queue age/backlog-per-worker, not CPU.

## 5. Real-world examples

- **Instagram / Pinterest / Disqus** historically used **Celery** (Python) with RabbitMQ/Redis for async tasks; **Shopify, GitHub, Basecamp** are well-known Rails shops running **Sidekiq/Resque** on Redis.
- **Uber** built **Cadence** (now open-source Temporal) for durable long-running workflows; **Netflix** built **Conductor** for orchestration.
- **YouTube / Netflix** break video transcoding into per-chunk tasks processed by a worker fleet, then assembled — fan-out/fan-in.
- **Stripe** delivers webhooks asynchronously with retries over days — an "event-driven job that returns results by callback".
- **AWS:** S3 event → SQS → Lambda is the canonical event-driven background job chain.

## 6. Hands-on example

### 6.1 Runnable: worker pool with retries (exponential backoff + full jitter), result store and DLQ

Run with `python3 task_queue_demo.py` (standard library only).

```python
import queue
import random
import threading
import time
import uuid

# ---- "Job store": status + result, keyed by job id -------------------------
JOBS = {}
JOBS_LOCK = threading.Lock()
DEAD = []                       # dead-letter list


def backoff_delay(attempt, base=0.05, cap=0.5):
    """Full jitter: random between 0 and min(cap, base * 2**attempt)."""
    return random.uniform(0, min(cap, base * (2 ** attempt)))


class TransientError(Exception):
    pass


def flaky_task(n, fail_times):
    """Fails `fail_times` times with a transient error, then returns n*n."""
    state = flaky_task.__dict__.setdefault("seen", {})
    state[n] = state.get(n, 0) + 1
    if state[n] <= fail_times:
        raise TransientError(f"dependency timeout (call {state[n]})")
    return n * n


def submit(q, fn, *args, max_attempts=4):
    job_id = uuid.uuid4().hex[:6]
    with JOBS_LOCK:
        JOBS[job_id] = {"status": "PENDING", "attempts": 0, "result": None, "error": None}
    q.put((job_id, fn, args, max_attempts))
    return job_id


def worker(q, stop):
    while not stop.is_set():
        try:
            job_id, fn, args, max_attempts = q.get(timeout=0.1)
        except queue.Empty:
            continue
        with JOBS_LOCK:
            job = JOBS[job_id]
            job["status"] = "RUNNING"
            job["attempts"] += 1
            attempt = job["attempts"]
        try:
            result = fn(*args)
            with JOBS_LOCK:
                job.update(status="SUCCEEDED", result=result)
        except TransientError as exc:
            if attempt >= max_attempts:
                with JOBS_LOCK:
                    job.update(status="DEAD", error=str(exc))
                DEAD.append(job_id)
            else:
                delay = backoff_delay(attempt)
                with JOBS_LOCK:
                    job.update(status="RETRYING", error=str(exc))
                # re-enqueue after the delay (a real broker uses delayed delivery)
                threading.Timer(delay, q.put, [(job_id, fn, args, max_attempts)]).start()
        except Exception as exc:                # non-retryable
            with JOBS_LOCK:
                job.update(status="DEAD", error=repr(exc))
            DEAD.append(job_id)
        finally:
            q.task_done()


def poll(job_id, interval=0.05, timeout=5.0):
    """What a client does after receiving 202 + job id."""
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        with JOBS_LOCK:
            job = dict(JOBS[job_id])
        if job["status"] in ("SUCCEEDED", "DEAD"):
            return job
        time.sleep(interval)
    return {"status": "TIMEOUT"}


if __name__ == "__main__":
    random.seed(7)
    q = queue.Queue()
    stop = threading.Event()
    workers = [threading.Thread(target=worker, args=(q, stop), daemon=True) for _ in range(3)]
    for w in workers:
        w.start()

    ok = submit(q, flaky_task, 3, 0)                       # succeeds first time
    flaky = submit(q, flaky_task, 4, 2)                    # 2 transient failures then success
    doomed = submit(q, flaky_task, 5, 99, max_attempts=3)  # never succeeds -> DEAD
    bad = submit(q, lambda: 1 / 0)                         # non-retryable bug -> DEAD

    for name, jid in [("ok", ok), ("flaky", flaky), ("doomed", doomed), ("bad", bad)]:
        print(name, jid, poll(jid))
    print("dead-letter list:", DEAD)
    stop.set()
```

### 6.2 Celery-style config (reference)

```python
# tasks.py
from celery import Celery
from celery.schedules import crontab

app = Celery("shop", broker="redis://localhost:6379/0", backend="redis://localhost:6379/1")

app.conf.task_routes = {"tasks.send_email": {"queue": "critical"}, "tasks.export_csv": {"queue": "bulk"}}
app.conf.task_acks_late = True                 # ack after run => at-least-once
app.conf.worker_prefetch_multiplier = 1        # fair dispatch for long tasks
app.conf.beat_schedule = {                     # schedule-driven
    "nightly-billing": {"task": "tasks.bill", "schedule": crontab(hour=2, minute=0)},
}

@app.task(bind=True, autoretry_for=(ConnectionError,), retry_backoff=True,
          retry_backoff_max=300, retry_jitter=True, max_retries=5, soft_time_limit=120)
def send_email(self, user_id): ...
```

### 6.3 Job table (SQL) with safe claiming

```sql
CREATE TABLE jobs (
  id          BIGSERIAL PRIMARY KEY,
  type        TEXT NOT NULL,
  payload     JSONB NOT NULL,
  status      TEXT NOT NULL DEFAULT 'PENDING',   -- PENDING|RUNNING|RETRYING|SUCCEEDED|DEAD
  attempts    INT  NOT NULL DEFAULT 0,
  run_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  locked_by   TEXT, heartbeat_at TIMESTAMPTZ,
  result_url  TEXT, last_error TEXT
);
CREATE INDEX ON jobs (status, run_at);

-- Claim one job without blocking other workers (Postgres):
UPDATE jobs SET status='RUNNING', locked_by=$1, heartbeat_at=now(), attempts=attempts+1
WHERE id = (SELECT id FROM jobs
            WHERE status IN ('PENDING','RETRYING') AND run_at <= now()
            ORDER BY run_at FOR UPDATE SKIP LOCKED LIMIT 1)
RETURNING *;
```

`FOR UPDATE SKIP LOCKED` makes a DB usable as a modest job queue (good up to thousands of jobs/s); beyond that use a real broker.

### 6.4 Capacity maths

- 50 uploads/s, each needs 2 s of CPU → 100 busy worker-slots; at 4 slots per instance and 60% target utilisation ⇒ 100 / (4 × 0.6) ≈ 42 instances. Autoscale between 10 and 80.
- Nightly job that must process 200M rows in a 2-hour window ⇒ 28k rows/s ⇒ with 1k rows/s per worker, 28+ workers, chunked by id-range.

## 7. Trade-offs & decision guide

| Need | Pick |
|---|---|
| Simple recurring job on one cluster | Kubernetes CronJob / cron + queue |
| Complex DAG batch pipelines with dependencies | Airflow / Dagster / Argo Workflows |
| Durable multi-step business process with timers & compensation | Temporal / Cadence / Step Functions |
| High-volume independent tasks | Celery / Sidekiq / SQS+workers / BullMQ |
| Low ops, spiky, short tasks (<15 min) | Serverless (Lambda) behind SQS |
| Need replay of events by many consumers | Log ([Kafka](05-kafka-and-event-streaming.md)) + consumers |
| Client needs result | `202` + polling; webhook for server-to-server; SSE/WebSocket for UI |

Polling vs webhook vs push: polling is simplest and robust (but wasteful, use backoff); webhooks are efficient but need retries, signing and a reachable endpoint; push needs persistent connections ([real-time communication](../03-networking-dns-cdn/05-realtime-communication.md)).

## 8. Common pitfalls & anti-patterns

- ❌ **Cron on every instance** → job runs N times. Use a single scheduler/lock.
- ❌ **Non-idempotent tasks** with retries → duplicates (double emails, double charges).
- ❌ **Putting large objects in task args** (serialise ids, not entities; stale data and broker bloat).
- ❌ **Enqueue before DB commit** → worker runs before the row exists (use `on_commit` hook or outbox).
- ❌ **One queue for everything** → head-of-line blocking and noisy neighbours.
- ❌ **No timeouts** → stuck worker slots; **no heartbeat** → lost long jobs.
- ❌ **Unbounded retries** → retry storm; **immediate retries** without jitter.
- ❌ **Results kept forever** or without authorisation (`GET /jobs/42` guessable IDs → IDOR).
- ❌ **Silently swallowing failures** — no alert on DEAD jobs.
- ❌ Assuming scheduled jobs are exactly-on-time; they are "at or after" under load.

## 9. Interview question bank

| # | Question | Level | Where it shows up | What a strong answer covers |
|---|---|---|---|---|
| 1 | What is a background job and why use one? | Beginner | Any design with slow work | Move work off request path; latency budget; reliability |
| 2 | Task queue vs message queue? | Beginner | Concept check | Task queue = queue + function registry, retries, scheduling, results |
| 3 | How do you run a nightly job in a multi-instance deployment exactly once? | Intermediate | Scheduler design | Leader election/lease, K8s CronJob, unique run key, idempotent job |
| 4 | Design the API for a long-running export | Intermediate | Reports/exports | 202 + Location, job states, polling/Retry-After, webhook, pre-signed URL, TTL, authz |
| 5 | Poll vs webhook vs WebSocket for job results? | Intermediate | Async API | Trade-offs, reliability, client reachability, cost |
| 6 | How to retry safely? | Intermediate | Reliability | Retryable vs fatal errors, exp backoff + jitter, cap, DLQ, idempotency |
| 7 | A task takes 2 hours. What changes? | Advanced | Batch/ETL | Heartbeat, checkpoint, chunking, resumability, separate worker pool, soft/hard limits |
| 8 | How do you prioritise tasks and avoid starvation? | Intermediate | Notifications | Separate queues, weighted workers, per-tenant fairness |
| 9 | Event-driven vs schedule-driven — when each? | Beginner | Design choice | Trigger semantics, latency, polling cost, missed events/reconciliation job |
| 10 | Two workers grab the same job. How to prevent? | Intermediate | Job table design | Conditional update, `SKIP LOCKED`, visibility timeout, lease with fencing |
| 11 | Enqueue happens before transaction commit — bug? | Advanced | Common bug | Race; enqueue after commit or outbox |
| 12 | How would you build a delayed/"run at T" job system? | Advanced | Reminders, scheduling | Time-bucketed storage, sorted set (Redis ZSET), polling by shards, timing wheel, DB index on `run_at` |
| 13 | Cancel a running job? | Intermediate | UX | Cooperative cancellation flag, checks between chunks, best-effort semantics |
| 14 | How do you autoscale workers? | Intermediate | Ops | Backlog per worker / age metric, cooldown, max concurrency vs downstream limit |
| 15 | How to guarantee a job is not lost if the broker restarts? | Intermediate | Durability | Durable queues + persistence, publisher confirms, DB job record + reaper that re-enqueues |
| 16 | Orchestration vs choreography for multi-step jobs? | Advanced | Sagas | Central workflow engine vs events; visibility vs coupling |

## 10. Worked answers

### Q: Design the "Export my data as CSV" feature (could take minutes, millions of rows).

**Model answer.**
1. **Requirements:** up to 10M rows, p99 job time 10 min, user may close the tab, results available for 24 h, only the owner can download.
2. **API:** `POST /exports` with params → create `jobs` row (`PENDING`), enqueue, return `202 Accepted` + `Location: /exports/{id}`. Idempotency key header lets the client retry the POST safely (see [idempotency](04-idempotent-operations.md)). `GET /exports/{id}` returns status/progress and, when done, a **pre-signed URL** to the file in object storage (valet key).
3. **Execution:** worker claims job with conditional update; reads in **keyset-paginated chunks** (1k–10k rows) from a **read replica** (don't hammer primary), streams to a multipart upload in S3, writes `progress` + checkpoint cursor periodically, heartbeats.
4. **Failure handling:** transient errors → retry with backoff + jitter; on worker death the reaper notices stale heartbeat and re-enqueues; the next worker resumes from the checkpoint or restarts (idempotent: same output key). After N attempts → `FAILED` with error code and user message; alert on failure rate.
5. **Notification:** email/in-app push when done (separate event-driven job — [notification system](../13-case-studies/09-notification-system.md)); also support polling with `Retry-After`.
6. **Protection:** per-user concurrency limit (1–2 exports), per-tenant queue fairness, `bulk` queue so exports never delay `critical` jobs, TTL cleanup job (schedule-driven) for expired files.
7. **Observability:** queue age, job duration histogram, failure rate, DLQ depth, rows/s.

**Follow-ups.** *"Result is 5 GB?"* — Multipart upload + compressed output; never through the API servers. *"Data changes during export?"* — Snapshot via a consistent read (`REPEATABLE READ`/snapshot timestamp) or accept "as of start time" and document it. *"User clicks twice?"* — Idempotency key or dedupe on `(user, params-hash)` for active jobs.

### Q: Your nightly billing cron ran twice and customers were double-charged. Fix it.

**Model answer.**
- **Root cause candidates:** every app replica ran its in-process scheduler; or a leader failover started a second run while the first was still going; or an operator retried.
- **Defence in depth:**
  1. *Single trigger:* one scheduler (K8s `CronJob` with `concurrencyPolicy: Forbid`) or leader-elected scheduler using a lease; the scheduler only **enqueues** work.
  2. *Run key:* `billing:2026-11-29` with a `UNIQUE` constraint in a `job_runs` table; second enqueue is rejected.
  3. *Per-unit idempotency:* split into per-customer tasks; each charge uses an idempotency key `(customer, billing_period)` both in the DB (`UNIQUE(customer_id, period)` on invoices) and at the payment gateway.
  4. *Leases with fencing tokens* if using a lock, so a paused ex-leader can't write after losing the lease ([distributed locking](../12-distributed-systems-advanced/05-distributed-locking-and-id-generation.md)).
  5. *Detect:* reconciliation job comparing invoices to payments; alert on duplicates; kill switch.
- **Don't** rely on "we only deploy one instance" — autoscaling or rolling deploys break it.

**Follow-ups.** *"What if the scheduler is down at 02:00?"* — Misfire policy: run once on recovery (billing) or skip (cache warm). Persist `last_run`. *"Can't Redis `SETNX` solve it?"* — As a mutual-exclusion hint yes; correctness still needs unique constraints because lock expiry/GC pauses can overlap holders.

### Q: How do you design retries so a downstream outage doesn't become a bigger outage?

**Model answer.**
- Classify errors: **retryable** (timeouts, 429, 5xx, deadlocks) vs **fatal** (4xx validation) — don't retry fatal.
- **Capped exponential backoff + full jitter** per task; **max attempts** and an **overall deadline**; honour `Retry-After`.
- **Retry budget:** retries ≤ ~10% of base traffic (client-side token bucket) so retries can't triple load.
- **Circuit breaker** around the dependency: when failing, workers stop calling it and tasks are delayed rather than hammered ([resiliency patterns](../11-reliability-resiliency-security/02-resiliency-patterns.md)).
- Retry at **one layer only** (layered retries multiply: 3×3×3 = 27 calls).
- **Concurrency limits** on workers per dependency (bulkhead), and [back pressure](03-back-pressure.md) to producers when backlog age exceeds SLO.
- After max attempts → DLQ with alert; redrive when dependency recovers.

**Follow-ups.** *"Why jitter?"* — Without it clients that failed together retry together, producing synchronised spikes. *"Retry in the queue or in-process?"* — In-process for sub-second blips; queue-level delayed retry for longer outages so the worker slot is freed.

## 11. Interviewer's perspective

- **Probing:** do you move slow work off the request path *and* handle the consequences (status, retries, duplicates, scheduling correctness)?
- 🟢 **Green flags:** 202 + job resource; idempotent tasks; run-key/lease for cron; backoff with jitter; separate queues per priority; heartbeats/checkpoints; DLQ + alerting; autoscaling on age.
- 🔴 **Red flags:** "just use cron on the server"; synchronous 60-s HTTP calls; no failure story; infinite immediate retries; results returned through the queue; no auth on job ids.
- **Follow-up chain:** *Where does the result go?* → *What if worker dies mid-job?* → *Two workers pick it up?* → *Retry policy?* → *Cron on 10 servers?* → *Priorities / fairness?*

## 12. Cheat sheet

- Background job = anything not needed to build the immediate response.
- Triggers: **schedule** (cron), **event** (message/webhook/CDC), **on-demand with result** (202 + job id).
- Result delivery: **poll** (with `Retry-After`), **webhook**, **push**; big outputs via **pre-signed URL**.
- Cron in a fleet ⇒ **single scheduler + unique run key + idempotent job**.
- Retry = **backoff + jitter + cap + DLQ**, only for transient errors, only at one layer.
- Claim jobs with **conditional update / `SKIP LOCKED` / visibility timeout**.
- Separate queues by **priority and tenant**; autoscale on **queue age**.
- Long jobs: **heartbeat + checkpoint + chunking**; orchestration → Temporal/Step Functions.

## 13. Further reading

- [Celery docs — Task best practices & routing](https://docs.celeryq.dev/en/stable/userguide/tasks.html)
- [Sidekiq wiki — Best practices](https://github.com/sidekiq/sidekiq/wiki/Best-Practices)
- [AWS Builders' Library — Timeouts, retries and backoff with jitter](https://aws.amazon.com/builders-library/timeouts-retries-and-backoff-with-jitter/)
- [Azure — Asynchronous Request-Reply pattern](https://learn.microsoft.com/en-us/azure/architecture/patterns/async-request-reply)
- [Temporal documentation](https://docs.temporal.io/)
- Related: [Message Queues](01-message-queues.md) · [Back Pressure](03-back-pressure.md) · [Idempotent Operations](04-idempotent-operations.md) · [Job scheduler case study](../13-case-studies/24-distributed-job-scheduler.md) · [LLD: Job scheduler](../../LLD/06-lld-problems/36-job-scheduler.md)
