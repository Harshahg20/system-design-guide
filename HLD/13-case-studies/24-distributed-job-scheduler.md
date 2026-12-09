# Design a Distributed Job Scheduler (Cron at Scale / Airflow / Quartz-style)

> **Difficulty:** Hard · **Frequently reported at:** Amazon, Google, Uber, Atlassian, Microsoft, Stripe (a standard "design a distributed cron / task scheduler" prompt; appears in Hello Interview-style lists) · **Time budget:** 45 min
> **Roadmap topics exercised:** [Task queues & background jobs](../07-asynchronism/02-task-queues-and-background-jobs.md), [Idempotency](../07-asynchronism/04-idempotent-operations.md), [Leader election](../10-cloud-design-patterns/01-design-and-implementation-patterns.md), [Distributed locking](../12-distributed-systems-advanced/05-distributed-locking-and-id-generation.md), [Message queues](../07-asynchronism/01-message-queues.md), [Scheduler-Agent-Supervisor](../10-cloud-design-patterns/03-messaging-patterns.md)
> **LLD sibling:** [Job scheduler (LLD)](../../LLD/06-lld-problems/36-job-scheduler.md)

## 1. Problem statement & clarifying questions

Design a service where clients **schedule jobs** (one-off at time T, recurring by cron expression, or "run after delay") and the platform **executes them reliably at (or very near) the scheduled time**, at scale, across many worker machines, surviving failures.

**Ask:**
- *Job kinds:* one-off delayed, recurring cron, DAG/workflow with dependencies (Airflow-style)? (assume one-off + cron first; DAG as extension)
- *What is a "job"?* A callback/HTTP call/container/function — we schedule and dispatch; the *execution* happens on workers or customer endpoints.
- *Scale:* number of scheduled jobs (100M?), executions/s, hot minute (everyone schedules at `:00`)?
- *Precision:* ±1 s? ±1 min? (assume ~1 s p99 trigger delay)
- *Delivery semantics:* at-most-once, at-least-once, exactly-once? (at-least-once + idempotent jobs; discuss "exactly-once effect")
- *Duration:* seconds to hours; need heartbeats/timeouts, retries, cancellation?
- *Priorities, rate limits per tenant, multi-tenancy?* yes mention.
- *Missed runs:* if the scheduler was down at fire time, run late/skip/catch-up? (configurable misfire policy)

## 2. Requirements

**Functional**
1. Create/update/pause/delete schedules: `once(at)`, `delay`, `cron(expr, tz)`, with payload and target (queue topic / HTTP endpoint / worker handler).
2. Trigger executions at the scheduled time; dispatch to workers.
3. Execution lifecycle: queued → running → success/failed/timeout; **retries** with backoff; max attempts; DLQ.
4. Query job/execution status & history; cancel running job; manual trigger.
5. Misfire policy, concurrency policy for recurring jobs (allow overlap / skip if running / queue).

**Non-functional**
| Property | Target |
|---|---|
| Timeliness | Trigger within ~1 s of schedule (p99), even with 100M scheduled jobs |
| Reliability | **No job is lost**; executed **at-least-once**; no unintended duplicates beyond that |
| Availability | Scheduler is highly available: no single point of failure; failover < 30 s |
| Scalability | 10k–100k triggers/s peak; horizontally scalable |
| Durability | Schedules and execution records persisted & replicated |
| Fairness/isolation | One tenant's spike must not starve others |
| Observability | Lag (now − scheduled_time), failure rate, queue depth |

## 3. Capacity estimation

```
Scheduled jobs (definitions)     = 100M (mostly recurring, mostly daily/hourly)
Executions / day                 = 500M (avg 5 per job per day incl. high-frequency ones) → avg 5,800/s
Peak                             = round-timestamp spikes: many users pick "0 * * * *" or "0 0 * * *"
```
If 5% of 100M (5M jobs) are scheduled on the top of the hour they can't all *execute* in 1 s — execution is bounded by worker capacity — so the **trigger** (mark due + enqueue) must absorb the burst and the queue drains it. Assume a peak trigger rate of **100k/s** and a backlog drained within ~1 min:
```
Hot-minute burst                 = 3M jobs due in one minute → 50k/s average over that minute; peak second ~100k/s
Dispatch queue throughput        = 100k msgs/s × 1 KB = 100 MB/s  (Kafka/SQS-class fine)
Workers needed                   = executions/s × avg duration = e.g. 50k/s × 2 s = 100k concurrent slots → ~2,000 workers × 50 slots
Job definition storage           = 100M × 1 KB = 100 GB (+ indexes ×2 = 300 GB)  → sharded SQL/NoSQL
Execution history                = 500M/day × 300 B = 150 GB/day → 55 TB/yr → retain 30 days hot (4.5 TB), rest cold/aggregated
"Next-run" index                 = 100M entries × (8 B time + 8 B id) = 1.6 GB (raw) — fits in memory across shards
DB writes                        = per execution ~3 writes (claim, start, finish) → 150k writes/s at peak → sharded, batched
Scheduler "poll" ops             = 1 per shard per 100–500 ms
```
Take-away: definitions are a **small, indexable dataset keyed by next fire time**; the pain is the **thundering herd at round timestamps** and **exactly-who-fires-it** coordination among many scheduler nodes.

## 4. API design

```http
POST /v1/jobs
Idempotency-Key: <uuid>
{ "name": "daily-report", "tenantId": "t_42",
  "schedule": { "type": "cron", "expr": "0 2 * * *", "timezone": "Asia/Kolkata" },     # or {"type":"once","at":"2026-12-01T10:00:00Z"} / {"type":"delay","seconds":300}
  "target":   { "type": "http", "url": "https://svc/report", "method": "POST", "auth": "..." },   # or queue topic / lambda / container
  "payload":  { "reportId": 7 },
  "retry":    { "maxAttempts": 5, "backoff": "exponential", "initialMs": 1000, "maxMs": 300000 },
  "timeoutSec": 600, "misfirePolicy": "FIRE_ONCE_NOW|SKIP|FIRE_ALL", "concurrency": "FORBID|ALLOW|REPLACE",
  "priority": 5 }
→ 201 { "jobId": "j_9a3", "nextRunAt": "2026-11-30T20:30:00Z" }

GET    /v1/jobs/{id}                      PATCH /v1/jobs/{id} (pause/resume/update)       DELETE /v1/jobs/{id}
GET    /v1/jobs/{id}/executions?cursor=   → [{executionId, scheduledFor, startedAt, finishedAt, status, attempt, error}]
POST   /v1/jobs/{id}/trigger              → manual run now
POST   /v1/executions/{id}/cancel

# Worker protocol (pull or push)
POST   /internal/executions/lease         { workerId, capacity, queues:["default","high"] } → [ {executionId, jobId, payload, leaseUntil, fencingToken} ]
POST   /internal/executions/{id}/heartbeat   { leaseExtendSec }
POST   /internal/executions/{id}/complete    { status:"SUCCESS|FAILED", result, error }       # idempotent; carries fencingToken
```
Key semantics: each fire creates an **execution** with a unique `executionId = (jobId, scheduledTime)` → natural idempotency key for dispatch & for the job itself (jobs should dedupe on it).

## 5. Data model

| Data | Store | Why |
|---|---|---|
| Job definitions + `next_run_at` | Sharded SQL (Postgres/MySQL) or Cassandra/DynamoDB; **shard by job_id**; index `(shard, next_run_at)` | Need "give me due jobs" range scan |
| Executions (history + state) | Same DB (hot) → archive; or wide-column keyed `(job_id, scheduled_time)` | Unique `(job_id, scheduled_time)` = dedupe |
| Dispatch queue | Kafka/SQS/Redis streams, partitioned by priority/tenant | Decouple triggering from execution |
| Short-delay timers (<1–5 min) | In-memory **timing wheel** on scheduler nodes (rebuilt from DB) | O(1) insert/fire |
| Leader/lease state | etcd/ZooKeeper/DB lease rows | Coordination |

```sql
job(
  job_id BIGINT PK, tenant_id, name, schedule_type ENUM('ONCE','CRON','DELAY'), cron_expr, timezone,
  payload BLOB, target JSON, retry_policy JSON, timeout_sec INT, misfire_policy, concurrency_policy, priority INT,
  status ENUM('ACTIVE','PAUSED','DELETED'),
  next_run_at TIMESTAMP,                 -- next fire time (UTC)
  version BIGINT,                        -- optimistic concurrency
  shard_id INT                           -- hash(job_id) % N  (scheduler partition ownership)
);
CREATE INDEX idx_due ON job(shard_id, next_run_at) WHERE status='ACTIVE';     -- the polling index

execution(
  job_id BIGINT, scheduled_for TIMESTAMP, execution_id VARCHAR UNIQUE,
  status ENUM('PENDING','QUEUED','RUNNING','SUCCEEDED','FAILED','TIMED_OUT','CANCELLED','DEAD'),
  attempt INT, worker_id, lease_until TIMESTAMP, fencing_token BIGINT,
  started_at, finished_at, error TEXT,
  PRIMARY KEY (job_id, scheduled_for)     -- uniqueness = at most one execution record per fire
);
CREATE INDEX idx_running_lease ON execution(lease_until) WHERE status='RUNNING';       -- reaper scan
```
Why `(job_id, scheduled_for)` PK: if two scheduler nodes both try to fire the same occurrence, the second `INSERT` hits the PK/unique constraint → **dedupe at the database**, the ultimate arbiter regardless of leader-election glitches.

## 6. High-level architecture

```mermaid
flowchart LR
  CL[Clients / API] --> API[Job API Service]
  API --> JDB[(Job DB - sharded, index next_run_at)]
  subgraph Schedulers["Scheduler tier (sharded, N nodes)"]
    S1[Scheduler shard owner 1]
    S2[Scheduler shard owner 2]
    S3[Scheduler shard owner 3]
  end
  COORD[(etcd / ZooKeeper: shard leases, membership)] --- S1
  COORD --- S2
  COORD --- S3
  S1 -->|poll due jobs: SELECT ... FOR UPDATE SKIP LOCKED| JDB
  S2 --> JDB
  S3 --> JDB
  S1 -->|insert execution + enqueue| Q[[Dispatch queues: priority / tenant]]
  S2 --> Q
  S3 --> Q
  Q --> W1[Worker pool A]
  Q --> W2[Worker pool B]
  W1 -->|lease, heartbeat, complete| EXEC[(Execution store)]
  W2 --> EXEC
  REAP[Reaper / Supervisor: expired leases, retries, missed runs] --> EXEC
  REAP --> Q
  W1 --> TGT[Targets: HTTP / queue / function]
  EXEC --> MON[Metrics: schedule lag, queue depth, failures]
  W1 -->|exhausted retries| DLQ[[Dead-letter queue]]
```

**Flow**
1. API validates schedule, computes `next_run_at`, inserts job (idempotent).
2. Each **scheduler shard owner** continuously polls its shard for jobs with `next_run_at <= now() + lookahead` (e.g. 1–5 s), in batches.
3. For each due job: in one transaction → insert `execution(job_id, scheduled_for)` (unique), compute and **update `next_run_at`** to the next cron occurrence, commit; then enqueue to the dispatch queue (via outbox or after commit with retry).
4. Workers **lease** executions from queue/DB, run the target, heartbeat, then mark complete; failures → retry with backoff (new attempt, delayed enqueue) → DLQ after max attempts.
5. A **reaper/supervisor** finds `RUNNING` executions whose lease expired (worker crashed) → re-queue (at-least-once) — the *Scheduler-Agent-Supervisor* pattern.

## 7. Deep dives

### 7.1 How to find and fire due jobs efficiently: DB polling vs delay queues vs timing wheel vs sorted sets

| Approach | Mechanism | Precision | Scale | Notes |
|---|---|---|---|---|
| **DB polling** | `SELECT ... WHERE next_run_at <= now() ORDER BY next_run_at LIMIT n FOR UPDATE SKIP LOCKED` every 100 ms–1 s | ≈ poll interval | Very good with index + sharding | Durable by construction; simplest; Quartz/Sidekiq-Pro/pg-boss style |
| **Redis ZSET** | `ZADD jobs <ts> id`; poller `ZRANGEBYSCORE -inf now LIMIT`; claim with `ZREM`/Lua | ms | Fast (100k+/s) | Redis durability weak — treat as index, DB as truth |
| **Broker delay** | SQS `DelaySeconds` (≤15 min), RabbitMQ delayed-exchange/TTL+DLX, Kafka delay topics | coarse | Easy | Limited max delay; poor visibility/cancellation |
| **Hierarchical timing wheel** | Circular array of buckets, tick = 1 s; far-future timers cascade between wheel levels | tick | O(1) insert/cancel/expire; millions of timers in memory | In-memory only → must rebuild from DB after crash; used in Kafka purgatory, Netty, Linux timers |
| **Min-heap / priority queue** | In-memory heap by fire time | exact | O(log n) | Memory-bound per node |

**Recommended layered design ("two-tier time horizon"):**
- **Long horizon (minutes–years):** durable DB index on `next_run_at`.
- **Near horizon (next ~5 min):** a periodic *loader* pulls jobs due within the horizon into an in-memory **timing wheel / delay queue** on the shard owner for precise sub-second firing; DB poll interval can then be coarse (e.g. every 30–60 s) → massively fewer DB reads.
- On fire: write execution row + advance `next_run_at` in a transaction, then dispatch.

**Timing wheel (Varghese & Lauck 1987):** array of `W` slots, current pointer advances each tick; a timer with delay `d` goes to slot `(cur + d/tick) % W` with `rounds = d/(tick·W)`; on tick, process slot, decrement rounds. **Hierarchical:** seconds → minutes → hours wheels; when a coarse wheel slot expires its timers are re-inserted into the finer wheel. Insert/delete O(1) vs heap O(log n).

```python
# simplified single-level timing wheel
class TimingWheel:
    def __init__(self, tick_ms=1000, slots=3600):          # 1 hour span at 1 s resolution
        self.tick, self.n, self.cur = tick_ms, slots, 0
        self.wheel = [[] for _ in range(slots)]
    def add(self, job, delay_ms):
        ticks = max(1, delay_ms // self.tick)
        slot, rounds = (self.cur + ticks) % self.n, (ticks - 1) // self.n
        self.wheel[slot].append([rounds, job])
    def tick_once(self):                                   # called every tick_ms
        self.cur = (self.cur + 1) % self.n
        due, keep = [], []
        for item in self.wheel[self.cur]:
            (due if item[0] == 0 else keep).append(item)
            if item[0] > 0: item[0] -= 1
        self.wheel[self.cur] = keep
        return [j for _, j in due]
```

**Thundering herd at round times:** 5M jobs at `00:00`. Mitigations: (1) **jitter** — spread user-requested "every hour" jobs deterministically by hash within an allowed slack (e.g., ±30 s) unless exact required; (2) pre-load horizon so firing = in-memory dequeue; (3) **rate-limited, priority-aware dispatch** into queues with tenant fairness (token buckets per tenant); (4) autoscale workers ahead of known peaks; (5) shard polling so each node handles a slice.

### 7.2 Who fires the job? Preventing duplicate triggers: SKIP LOCKED, leader election, sharded ownership, fencing

Problem: N scheduler nodes for HA; ensure each due occurrence is triggered **once** (or, if twice, deduped).

**Option A — single active leader (leader election):** one scheduler (via etcd/ZooKeeper lease, see [consensus](../12-distributed-systems-advanced/01-consensus-paxos-raft.md)) polls & fires, standbys wait. Simple; leader's throughput is the ceiling; failover = lease TTL (5–30 s) delay in triggers; **split-brain risk** if old leader pauses (GC) and resumes believing it's still leader → guard with **fencing tokens** (monotonic epoch stored with writes; DB rejects stale epoch) — see [distributed locking](../12-distributed-systems-advanced/05-distributed-locking-and-id-generation.md).

**Option B — all nodes poll with `SKIP LOCKED` (competing consumers on the DB):**
```sql
WITH due AS (
  SELECT job_id FROM job
   WHERE status='ACTIVE' AND next_run_at <= now() + interval '1 second'
   ORDER BY next_run_at
   LIMIT 500
   FOR UPDATE SKIP LOCKED                    -- each node locks a disjoint subset; others skip locked rows
)
UPDATE job j SET next_run_at = compute_next(j.cron_expr, j.next_run_at), version = version+1
  FROM due WHERE j.job_id = due.job_id
RETURNING j.job_id, <previous next_run_at as scheduled_for>;
-- then (same txn): INSERT INTO execution(job_id, scheduled_for, ...) ON CONFLICT DO NOTHING;
```
Pros: no leader, linear scale-out, crash-safe (txn rollback releases locks), idempotent via unique `(job_id, scheduled_for)`. Cons: DB load (mitigate via sharding & batching), clock skew between nodes (use DB's `now()` as the single time source).

**Option C — sharded ownership with leases (Kafka-consumer-group-like):** partition jobs into `P` shards (hash(job_id) % P, e.g., 1024 logical shards); membership/lease service assigns shards to scheduler nodes; each node polls only its shards (tiny index scans, in-memory wheels per shard). Rebalance on node join/leave. Failure → shard lease expires → another node adopts. Combine with the unique-execution constraint for safety. This is what large systems do.

**Safety net in all options:** `PRIMARY KEY (job_id, scheduled_for)` on `execution` + `ON CONFLICT DO NOTHING` → even if two nodes fire, only one execution row/dispatch; dispatch message carries `executionId`, and workers claim via conditional update (`status='QUEUED' → 'RUNNING'` with new lease & fencing token).

**Worker side — exactly who runs it:** queue gives at-least-once; worker does `UPDATE execution SET status='RUNNING', worker_id=?, lease_until=now()+L, fencing_token=fencing_token+1 WHERE execution_id=? AND status IN ('QUEUED','RETRY')` → affected rows=1 means claim success. Heartbeats extend `lease_until`. Completion update includes `fencing_token` so a stale (zombie) worker can't overwrite a newer attempt's result.

### 7.3 Delivery guarantees, retries, idempotency and failures

- **At-least-once** is the practical contract: crash after running job but before acking ⇒ rerun. **At-most-once** (ack before run) loses jobs on crash — rarely acceptable. **Exactly-once effect** = at-least-once + idempotent job body keyed by `executionId` (job passes `Idempotency-Key: executionId` to downstream APIs; or dedupes using a unique insert) — see [idempotent operations](../07-asynchronism/04-idempotent-operations.md).
- **Retries:** exponential backoff with jitter: `delay = min(max, base·2^attempt) × rand(0.5,1.5)`; classify errors (retryable: timeouts/5xx; non-retryable: 4xx validation); max attempts → **DLQ** with alerting + manual replay UI. Retry attempts are re-enqueued with delay (delay queue/ timing wheel), *not* sleeping in workers.
- **Timeouts & heartbeats:** each execution has `timeoutSec` and a lease; no heartbeat → reaper marks `TIMED_OUT` → retry; long jobs must heartbeat (or be chunked).
- **Poison jobs:** crash workers repeatedly → attempt counter + circuit breaker; quarantine job; per-job concurrency cap.
- **Overlap policy for recurring jobs:** `FORBID` (skip fire if previous still running — check `RUNNING` execution for job_id), `ALLOW`, `REPLACE` (cancel old), `QUEUE` (serialize).
- **Cancellation:** flag in DB + cooperative cancel via heartbeat response.
- **Ordering:** no global ordering; per-job overlap policy and optional **per-key serial queues** (partition by `ordering_key`).

### 7.4 Missed runs (misfires), clocks and time zones

- **Misfire** = scheduler (or all nodes) was down/overloaded and `next_run_at` is in the past by more than a threshold (e.g. > 1 min).
  - `FIRE_ONCE_NOW`: run once immediately, then resume normal schedule (default for most: reports, cleanups).
  - `SKIP`: drop missed occurrences, compute next future time (for time-sensitive: "send reminder at 9:00").
  - `FIRE_ALL` / catch-up: replay every missed occurrence (billing runs, data windows) — bounded by max catch-up count; execution carries `scheduled_for` so jobs process the right window.
  Because `next_run_at` lives in durable DB and is advanced in the same transaction that creates the execution, recovery is trivial: on restart, due rows are still there; the misfire policy decides what to do.
- **Cron semantics:** evaluate in the job's **time zone**; DST — spring-forward skips 02:30 (fire at 03:00 or skip? define), fall-back repeats 01:30 (fire once or twice? default once). Store UTC `next_run_at`; recompute from the cron+tz after each fire, never by adding 24 h.
- **Clock skew:** use the DB (or one consensus-backed time source) for "now" in claim queries; nodes' local clocks only drive tick pacing. Fire times in UTC. See [time & ordering](../12-distributed-systems-advanced/03-time-clocks-and-ordering.md).
- **Leap seconds / NTP steps:** monotonic clocks for intervals; wall-clock only for absolute targets.

### 7.5 DAG workflows (extension, brief)
Airflow/Temporal-style: a workflow definition = DAG with dependencies; scheduler creates a *run* (per logical date), marks tasks `READY` when upstream tasks succeed; executor dispatches ready tasks; state persisted in metadata DB; backfills = create runs for past dates; sensors/triggers wait on external events. Deterministic replay (Temporal) or task-level retries (Airflow). Same primitives: durable state, idempotent tasks, leases, timers.

## 8. Scaling, bottlenecks & failure modes

| Failure / risk | Effect | Mitigation |
|---|---|---|
| Scheduler node crash | Its shard unattended | Shard lease expiry → adopt by others; DB state intact; missed-run policy catches up |
| Two nodes fire same job (split-brain / lease overlap) | Duplicate | Unique `(job_id, scheduled_for)`; fencing tokens; SKIP LOCKED txn |
| Worker crash mid-job | Job stuck RUNNING | Lease/heartbeat expiry → reaper re-queues; idempotent jobs |
| Zombie worker finishes late | Overwrites newer attempt | Fencing token compare on completion |
| Burst at :00 | Queue depth, lag | Jitter, lookahead loader, priority queues, per-tenant rate limits, autoscale |
| DB hot index / shard | Poll contention | Shard by job_id, partial index on ACTIVE, batch size tuning, SKIP LOCKED |
| Queue outage | Can't dispatch | Outbox retry, DB-polling workers as fallback path; schedule execution rows remain PENDING |
| Noisy tenant floods | Starvation | Per-tenant quotas & weighted fair queuing, separate pools |
| Clock skew | Early/late firing | DB time as source of truth; NTP monitoring |
| Retry storm (downstream down) | Amplified load | Backoff + jitter, circuit breaker, retry budgets, DLQ |
| History table growth | Slow queries | Partition by day/TTL, archive to object store, aggregate metrics |
| Cron expression explosion (every second jobs) | Resource drain | Minimum interval limits, quotas per tenant |
| Time zone/DST bugs | Wrong fire time | Library tests (e.g. croniter/Quartz), explicit semantics, property tests |

**10×:** raise shard count (logical shards pre-provisioned, e.g., 1,024), move to in-memory wheels per shard, batch DB writes, separate hot (due soon) and cold (far future) stores, keep execution history in an append-optimised store.

## 9. Trade-offs & alternatives

| Decision | A | B | Pick |
|---|---|---|---|
| Trigger mechanism | DB poll only | In-memory wheel + DB horizon loader | Two-tier (DB truth, wheel for precision) |
| Coordination | Single leader | SKIP LOCKED / sharded leases | Sharded leases + DB unique constraint |
| Delivery | At-most-once | At-least-once + idempotency | At-least-once |
| Store | Redis only | SQL/NoSQL durable (+Redis cache) | Durable DB as truth |
| Dispatch | Direct RPC to workers | Queue between scheduler and workers | Queue (decoupling, burst absorption) |
| Worker model | Push to workers | Pull/lease | Pull/lease (back pressure, easy failure detection) |
| Misfire | Skip | Fire once / catch-up | Per-job policy; default fire-once |
| Retries | Immediate | Backoff+jitter+DLQ | Latter |
| Existing tools | Build | Quartz, Airflow, Temporal, Celery beat, K8s CronJob, AWS EventBridge Scheduler | Buy for internal; build for platform scale |

## 10. Follow-up questions (with answers)

1. **How do you avoid two schedulers running the same job?** Unique `(job_id, scheduled_for)` execution key, `SELECT … FOR UPDATE SKIP LOCKED` claim in a transaction that also advances `next_run_at`, plus shard ownership/leader election and fencing tokens as defense in depth.
2. **How do you handle 10M jobs at midnight?** Jitter allowed slack, pre-load horizon into memory, rate-limited tenant-fair dispatch, autoscaled workers, priority queues; accept bounded delay (SLA in seconds) rather than instant.
3. **What if the scheduler is down for an hour?** `next_run_at` persisted; on recovery due rows are processed with misfire policy (fire once, skip, or catch-up); standby/shard adoption limits downtime to lease TTL.
4. **How do you guarantee a job isn't lost?** Durable schedule+execution rows written before dispatch (outbox), at-least-once dispatch, leases/heartbeats with reaper, DLQ after retries, alerts on schedule lag.
5. **Exactly-once execution?** Impossible in general (crash after side effect before ack). Provide at-least-once with `executionId` idempotency key so effects happen once.
6. **How does a timing wheel beat a priority queue?** O(1) insert/cancel/tick vs O(log n); great for millions of short timers; precision limited to tick; memory-resident so needs rebuild from durable store.
7. **How do you handle long-running jobs?** Lease + heartbeat extension; progress checkpoints; split into chunks; timeouts; worker graceful shutdown re-queues.
8. **How do you implement cron in a time zone with DST?** Store cron+tz; compute next fire via library in local time then convert to UTC; define behaviour for skipped/repeated hours; store UTC.
9. **How do you scale the scheduler tier?** Hash job_id into many logical shards; each scheduler owns a subset via lease/membership; poll only own shards; add nodes → rebalance shards; DB sharded identically.
10. **Why a queue between scheduler and workers?** Decouple trigger from execution, absorb bursts, allow heterogeneous worker pools, priorities, back pressure and retries; scheduler only does lightweight time logic.
11. **How do you provide fairness across tenants?** Per-tenant token buckets at dispatch, weighted fair queues, per-tenant concurrency caps, separate queues for premium/priority.
12. **How do you cancel or update a scheduled job?** Update `next_run_at`/status with optimistic `version`; scheduler re-reads at fire time (and in-memory wheel entries are invalidated by version check); running executions cancelled via flag + heartbeat.

## 11. Level calibration

| Level | Signals |
|---|---|
| **Mid** | Jobs table with next_run_at, poller picks due jobs, workers via queue, retry on failure. |
| **Senior** | Two-tier time-horizon design, SKIP LOCKED / sharded ownership, unique execution key, leases + heartbeat + reaper, idempotency, backoff/DLQ, misfire policies, thundering herd mitigations, sizing math. |
| **Staff** | Timing wheel (hierarchical) vs heap vs DB tradeoffs, leader election + fencing & split-brain reasoning, fair multi-tenancy and quotas, DST/time-zone correctness, DAG workflows and replay semantics (Temporal), observability (schedule-lag SLO), operational runbooks (backfills, mass reschedule), build-vs-buy. |

## 12. Pitfalls / red flags

- ❌ Single scheduler process with in-memory `Timer`/`sleep` — loses jobs on restart.
- ❌ Using `cron` on one box ("what if it dies?") or polling the whole table with `ORDER BY next_run_at` without an index.
- ❌ Claiming exactly-once execution.
- ❌ Workers sleeping/blocking for retry delays; unbounded retries.
- ❌ Leader election without fencing (split-brain double-fire).
- ❌ Computing next run as `last + 24h` (DST bugs) or trusting node clocks.
- ❌ No story for missed runs, overlapping runs, or poison jobs.
- ⚠️ Ignoring burst at top-of-hour.

## 13. Roadmap concepts used (cross-links) & sources

**In this repo:** [Task queues & background jobs](../07-asynchronism/02-task-queues-and-background-jobs.md) · [Message queues](../07-asynchronism/01-message-queues.md) · [Idempotent operations](../07-asynchronism/04-idempotent-operations.md) · [Back pressure](../07-asynchronism/03-back-pressure.md) · [Leader election](../10-cloud-design-patterns/01-design-and-implementation-patterns.md) · [Scheduler-Agent-Supervisor, Competing consumers](../10-cloud-design-patterns/03-messaging-patterns.md) · [Distributed locks & fencing](../12-distributed-systems-advanced/05-distributed-locking-and-id-generation.md) · [Consensus](../12-distributed-systems-advanced/01-consensus-paxos-raft.md) · [Time & ordering](../12-distributed-systems-advanced/03-time-clocks-and-ordering.md) · [Resiliency patterns](../11-reliability-resiliency-security/02-resiliency-patterns.md) · [Distributed lock service](./25-distributed-lock-service.md) · [Kafka](./23-distributed-message-queue-kafka.md) · LLD: [Job scheduler](../../LLD/06-lld-problems/36-job-scheduler.md)

**External sources**
- Varghese & Lauck, "Hashed and Hierarchical Timing Wheels" (SOSP 1987)
- [Confluent: Apache Kafka purgatory and hierarchical timing wheels](https://www.confluent.io/blog/apache-kafka-purgatory-hierarchical-timing-wheels/)
- [Quartz Scheduler](https://www.quartz-scheduler.org/) · [Apache Airflow docs](https://airflow.apache.org/docs/) · [Temporal](https://temporal.io/)
- [PostgreSQL: `SELECT ... FOR UPDATE SKIP LOCKED`](https://www.postgresql.org/docs/current/sql-select.html#SQL-FOR-UPDATE-SHARE)
- [Microsoft Azure Architecture Center: Scheduler Agent Supervisor pattern](https://learn.microsoft.com/en-us/azure/architecture/patterns/scheduler-agent-supervisor)
- [Kubernetes CronJob](https://kubernetes.io/docs/concepts/workloads/controllers/cron-jobs/)
- [ByteByteGo system-design-101](https://github.com/ByteByteGoHq/system-design-101) · [system-design-primer](https://github.com/donnemartin/system-design-primer)
