# Resiliency Patterns — Bulkhead, Circuit Breaker, Retry, Saga & Friends

> **Roadmap node(s):** Reliability Patterns → Resiliency (Bulkhead, Circuit Breaker, Compensating Transaction, Health Endpoint Monitoring, Leader Election, Queue-Based Load Leveling, Retry, Scheduler Agent Supervisor) · **Level:** Intermediate–Advanced · **Read time:** ~55 min
> **Prerequisites:** [Availability in numbers](../02-cap-consistency-availability/05-availability-in-numbers.md), [Message queues](../07-asynchronism/01-message-queues.md), [Back pressure](../07-asynchronism/03-back-pressure.md), [Idempotent operations](../07-asynchronism/04-idempotent-operations.md)

## 1. TL;DR

- **Resilient ≠ never fails.** Resilient systems **expect** dependencies to be slow or down and **degrade gracefully** instead of cascading the failure.
- **Timeout → Retry (backoff + jitter) → Circuit Breaker → Bulkhead → Fallback** is the standard client-side stack. Order matters, and each layer has a failure mode if misconfigured (retry storms!).
- **Circuit Breaker** fails fast when a dependency is unhealthy (closed → open → half-open); **Bulkhead** caps how much of *your* capacity one dependency can eat; **Retry** hides transient faults but must be bounded, jittered, and idempotent.
- **Compensating Transaction / Saga** undoes already-completed steps when a multi-service operation fails halfway (no distributed ACID).
- **Scheduler-Agent-Supervisor** makes long workflows recoverable via durable state; **Health Endpoint Monitoring** lets infrastructure route around sick instances; **QBLL** absorbs bursts; **Leader Election** gives singleton coordination.
- This file includes **runnable Python implementations** of circuit breaker, retry+jitter, bulkhead, token-bucket throttling, saga, and scheduler-agent-supervisor.

## 2. Why this matters in interviews

- "What happens when service X is down?" is the **most common follow-up** in HLD interviews. A staff-level answer names timeouts, circuit breakers, bulkheads, retries with budgets, fallbacks, and load shedding, and explains how they compose.
- Appears in: [payment system](../13-case-studies/20-payment-system.md), [notification system](../13-case-studies/09-notification-system.md), [ride-sharing](../13-case-studies/14-ride-sharing-uber.md), [e-commerce](../13-case-studies/22-ecommerce-amazon.md), [distributed job scheduler](../13-case-studies/24-distributed-job-scheduler.md).
- Real incidents (AWS S3 2017, Facebook 2021, countless "retry storm" outages) are all about missing resiliency patterns. Interviewers like candidates who cite them correctly.
- Frequently reported at: Amazon, Netflix, Uber, Google SRE-style rounds. *Implied by: any microservices design.*

## 3. Core concepts (from first principles)

**Failure types:** *transient* (packet loss, brief overload — retry helps), *persistent* (service down, bad deploy — retry hurts), *slow* (the worst: ties up threads and connections, causing **cascading failure**).

**Why slow is worse than down:** with 200 threads and a dependency whose latency goes 50 ms → 30 s, Little's Law says in-flight requests = rate × latency; at 500 req/s you need 15,000 concurrent calls, the thread pool is exhausted in 0.4 s, and *unrelated* endpoints die too.

```mermaid
flowchart LR
    C["Client request"] --> T["Timeout (bound the wait)"]
    T --> R["Retry w/ backoff + jitter + budget"]
    R --> CB["Circuit breaker (fail fast)"]
    CB --> BH["Bulkhead (isolate capacity)"]
    BH --> D["Dependency"]
    CB -. "open" .-> FB["Fallback: cache / default / degrade"]
    BH -. "full" .-> FB
```

> **Composition order** (outermost → innermost, Resilience4j-style): `Retry( CircuitBreaker( RateLimiter( TimeLimiter( Bulkhead( call ) ) ) ) )` — with the *time limit around the call*, the circuit breaker counting timeouts as failures, and retry on the outside so each attempt passes through the breaker (an open breaker stops further retries immediately). Polly's `ResiliencePipeline` and Hystrix commands define a similar order.

| Pattern | Protects against | Mechanism | Danger if misused |
|---|---|---|---|
| Timeout | Hanging calls | Bounded wait | Too long = thread exhaustion; too short = false failures |
| Retry | Transient faults | Re-attempt with backoff+jitter | Retry storm, duplicate side-effects |
| Circuit breaker | Persistent faults | Fail fast, probe to recover | Flapping, too-sensitive thresholds |
| Bulkhead | Resource exhaustion/noisy neighbour | Partition capacity per dependency | Underutilisation, many pools |
| Throttling / rate limit | Overload | Reject/delay excess | Unfair limits, client retries |
| Fallback | Dependency loss | Cached/default/degraded result | Serving wrong/stale data silently |
| Saga / compensation | Partial multi-step failure | Undo completed steps | Non-idempotent or impossible compensation |
| Supervisor | Lost/hung workflow steps | Durable state + monitor | State store becomes SPOF |

---

## Pattern 1: Bulkhead

**Problem.** One slow or failing dependency consumes a **shared resource** (thread pool, connection pool, memory) and takes down **unrelated** functionality. Example: the recommendations service hangs, all 200 request threads block on it, and checkout (which doesn't even use recs) stops responding.

**Solution.** **Partition resources into isolated pools** (like watertight compartments in a ship's hull) so a failure in one compartment cannot sink the whole. Types: **semaphore isolation** (limit concurrent calls; cheap; same thread) and **thread-pool isolation** (dedicated pool + bounded queue; supports timeouts/abandonment; more overhead). At infrastructure level: separate **processes, pods, node pools, AZs, accounts, or cells** (see [deployment stamps](01-high-availability-patterns.md#pattern-1-deployment-stamps)). Reject immediately when a compartment is full (fail fast) rather than queueing unboundedly.

**How it works.**

```mermaid
flowchart LR
    R["Incoming requests (200 threads)"] --> A["Bulkhead A: payments, max 20 concurrent"]
    R --> B["Bulkhead B: recs, max 10 concurrent"]
    R --> C["Bulkhead C: inventory, max 30 concurrent"]
    A --> PS["Payments"]
    B --> RS["Recs (slow!)"]
    C --> IS["Inventory"]
    B -. "full: reject fast, fallback" .-> FB["Default recs"]
```

Sizing hint (Little's Law): `pool ≈ peak_rps × p99_latency_seconds × safety(1.2–2)`. E.g. 100 rps × 0.2 s × 1.5 = 30 concurrent.

**When to use.** Multiple downstream dependencies with different criticality; multi-tenant services (noisy neighbour — [anti-pattern](../08-performance-antipatterns/02-compute-and-resource-antipatterns.md)); shared connection pools; critical vs best-effort traffic.
**When NOT to use.** Single dependency calls where there is nothing to isolate; very small services where partitioning wastes capacity; as a substitute for fixing slow dependencies (bulkheads *contain*, not *cure*). Over-partitioning leads to idle capacity — size from measurements.

**Real-world example.** Netflix Hystrix thread-pool isolation per dependency; **Resilience4j** `Bulkhead`/`ThreadPoolBulkhead`; Polly `Bulkhead`/`ConcurrencyLimiter`; Envoy circuit-breaker `max_connections`/`max_pending_requests` per cluster; Kubernetes resource quotas/node pools; AWS **cell-based architecture** & per-customer shuffle sharding (Route 53); SQS queues per tenant tier.

**Code (runnable)** — semaphore and thread-pool bulkheads:

```python
import threading, time
from concurrent.futures import ThreadPoolExecutor, Future

class BulkheadFullError(Exception): pass

class SemaphoreBulkhead:
    """Limit concurrent calls to a dependency; reject (don't queue) when full."""
    def __init__(self, name, max_concurrent, max_wait=0.0):
        self.name, self.max_wait = name, max_wait
        self._sem = threading.BoundedSemaphore(max_concurrent)
    def call(self, fn, *a, **kw):
        if not self._sem.acquire(timeout=self.max_wait):          # max_wait=0 -> fail fast
            raise BulkheadFullError(f"{self.name}: bulkhead full")
        try: return fn(*a, **kw)
        finally: self._sem.release()

class ThreadPoolBulkhead:
    """Dedicated workers + bounded queue. Callers never block on a stuck dependency."""
    def __init__(self, name, workers, queue_size):
        self.name = name
        self._pool = ThreadPoolExecutor(max_workers=workers, thread_name_prefix=name)
        self._slots = threading.BoundedSemaphore(workers + queue_size)   # running + queued
    def submit(self, fn, *a, **kw) -> Future:
        if not self._slots.acquire(blocking=False): raise BulkheadFullError(f"{self.name}: pool+queue full")
        fut = self._pool.submit(fn, *a, **kw); fut.add_done_callback(lambda _: self._slots.release()); return fut
    def shutdown(self): self._pool.shutdown(wait=True)

if __name__ == "__main__":
    def slow_recs(): time.sleep(0.5); return "recs"
    def fast_payment(): return "paid"

    recs_bh, pay_bh = SemaphoreBulkhead("recs", max_concurrent=2), SemaphoreBulkhead("payments", max_concurrent=5)
    results, lock = [], threading.Lock()
    def hit(bh, fn):
        try: r = bh.call(fn)
        except BulkheadFullError as e: r = f"REJECTED ({e})"
        with lock: results.append((bh.name, r))
    ts = [threading.Thread(target=hit, args=(recs_bh, slow_recs)) for _ in range(5)]      # 5 callers, 2 slots
    [t.start() for t in ts]; time.sleep(0.05)
    hit(pay_bh, fast_payment)                                    # payments unaffected while recs saturated
    [t.join() for t in ts]
    for name, r in sorted(results): print(name, "->", r)

    tp = ThreadPoolBulkhead("inventory", workers=1, queue_size=1)
    f1, f2 = tp.submit(slow_recs), tp.submit(slow_recs)           # running + queued
    try: tp.submit(slow_recs)
    except BulkheadFullError as e: print("thread-pool bulkhead:", e)
    print([f1.result(), f2.result()]); tp.shutdown()
```

**Interview questions.**
- *Semaphore vs thread-pool bulkhead?* Semaphore: low overhead, runs on caller thread, can't interrupt a hung call (needs separate timeout). Thread pool: strong isolation + caller can time out and walk away; costs context switches and memory (Hystrix found ≈ few ms overhead at p99 acceptable for network calls).
- *How do you size it?* Little's Law with p99 latency and peak RPS, then validate with load tests and watch rejection metrics; set per-dependency, not global.
- *Bulkhead vs circuit breaker?* Bulkhead limits **how much** capacity a dependency can use; breaker decides **whether to call at all** based on recent health. Use both.

---

## Pattern 2: Circuit Breaker

**Problem.** When a dependency is failing or slow, callers keep sending requests, each waiting for a timeout. This wastes resources, adds latency, hammers the struggling service (preventing its recovery), and spreads failure upstream (**cascading failure**).

**Solution.** Wrap calls in a **state machine** that monitors failures and **short-circuits** calls when the dependency looks unhealthy:

- **CLOSED** — normal; calls pass; failures counted (consecutive or rate in a sliding window).
- **OPEN** — failure threshold exceeded; calls **fail immediately** (or return fallback) for a `recovery_timeout`.
- **HALF-OPEN** — after the timeout, allow a **limited number of trial calls**; if they succeed → CLOSED; if any fails → back to OPEN.

**How it works.**

```mermaid
stateDiagram-v2
    [*] --> Closed
    Closed --> Open: failures >= threshold (or error rate > X% over N calls)
    Open --> HalfOpen: recovery timeout elapsed
    HalfOpen --> Closed: trial calls succeed
    HalfOpen --> Open: any trial call fails
    Closed --> Closed: success (reset failure count)
```

Typical settings (Resilience4j defaults are a good reference): sliding window of 100 calls, failure-rate threshold 50 %, slow-call threshold (e.g. > 2 s counts as failure), wait in open 60 s, 10 permitted half-open calls, minimum-calls before evaluation to avoid tripping on tiny samples.

**When to use.** Calls to remote services/DBs/third-party APIs that can fail or hang; preventing retry amplification; giving a failing service **breathing room** to recover; combined with fallbacks.
**When NOT to use.** In-memory/local operations; operations where failing fast is worse than waiting (rare); with non-idempotent calls where state is unknown (it's still OK — breaker doesn't retry); wrapping **every** tiny call without tuning (flapping); as the only protection (still need timeouts and bulkheads). Don't count **business errors** (HTTP 4xx, validation) as breaker failures — only infrastructure faults/timeouts/5xx.

**Real-world example.** **Netflix Hystrix** (now maintenance mode) popularised it; successors: **Resilience4j** (Java), **Polly** (.NET), **gobreaker** (Go), **opossum** (Node), **pybreaker** (Python); **Envoy/Istio** outlier detection (passive circuit breaking: eject hosts after consecutive 5xx); AWS SDKs' client-side adaptive retry mode; Spring Cloud Circuit Breaker.

**Code (runnable)** — thread-safe state machine with injectable clock (so tests and the demo are deterministic):

```python
import threading, time
from enum import Enum

class State(Enum):
    CLOSED = "closed"; OPEN = "open"; HALF_OPEN = "half-open"

class CircuitOpenError(Exception): pass

class CircuitBreaker:
    def __init__(self, failure_threshold=3, recovery_timeout=5.0, half_open_max_calls=1,
                 success_threshold=1, clock=time.monotonic, expected=(Exception,)):
        self.failure_threshold, self.recovery_timeout = failure_threshold, recovery_timeout
        self.half_open_max_calls, self.success_threshold = half_open_max_calls, success_threshold
        self.clock, self.expected = clock, expected                  # only 'expected' exceptions count as failures
        self._state, self._failures, self._opened_at = State.CLOSED, 0, 0.0
        self._ho_inflight = self._ho_successes = 0
        self._lock = threading.Lock()

    @property
    def state(self):
        with self._lock:
            self._maybe_half_open(); return self._state

    def _maybe_half_open(self):                                      # call with lock held
        if self._state is State.OPEN and self.clock() - self._opened_at >= self.recovery_timeout:
            self._state, self._ho_inflight, self._ho_successes = State.HALF_OPEN, 0, 0

    def _trip(self):                                                 # call with lock held
        self._state, self._opened_at, self._failures = State.OPEN, self.clock(), 0

    def call(self, fn, *args, **kwargs):
        with self._lock:
            self._maybe_half_open()
            if self._state is State.OPEN:
                raise CircuitOpenError("circuit open: failing fast")
            probing = self._state is State.HALF_OPEN
            if probing:
                if self._ho_inflight >= self.half_open_max_calls:
                    raise CircuitOpenError("half-open: probe quota used")
                self._ho_inflight += 1
        try:
            result = fn(*args, **kwargs)
        except self.expected:
            with self._lock:
                if probing: self._ho_inflight -= 1; self._trip()      # failed probe -> open again
                elif self._state is State.CLOSED:
                    self._failures += 1
                    if self._failures >= self.failure_threshold: self._trip()
            raise
        with self._lock:
            if probing:
                self._ho_inflight -= 1; self._ho_successes += 1
                if self._ho_successes >= self.success_threshold:
                    self._state, self._failures = State.CLOSED, 0     # recovered
            elif self._state is State.CLOSED:
                self._failures = 0                                    # consecutive-failure counter
        return result

if __name__ == "__main__":
    now = [0.0]; cb = CircuitBreaker(failure_threshold=3, recovery_timeout=5, clock=lambda: now[0])
    healthy = [False]
    def dependency():
        if not healthy[0]: raise ConnectionError("downstream 503")
        return "ok"
    def attempt(label):
        try: print(f"t={now[0]:>4}  {label:<28} -> {cb.call(dependency)}  [{cb.state.value}]")
        except CircuitOpenError as e: print(f"t={now[0]:>4}  {label:<28} -> FAST-FAIL {e}  [{cb.state.value}]")
        except ConnectionError as e:  print(f"t={now[0]:>4}  {label:<28} -> error {e}  [{cb.state.value}]")
    for i in range(3): attempt(f"failure #{i+1}")                    # trips on 3rd
    attempt("call while open")
    now[0] = 5; attempt("probe (still broken)")                      # half-open -> fails -> open
    now[0] = 10; healthy[0] = True; attempt("probe (recovered)")     # half-open -> success -> closed
    attempt("normal call")
```

**Interview questions.**
- *Describe the three states and transitions.* (As above.) Add how you count failures (consecutive vs sliding-window rate), `minimumNumberOfCalls`, and slow-call counting.
- *Why half-open instead of just closing after the timer?* A full flood of traffic to a still-recovering service can re-kill it. Half-open uses a few probes (or a ramp) to verify health.
- *Where do you put the breaker — client or server side, per-host or per-service?* Client side, per dependency (and often per endpoint/instance via mesh outlier detection) so one bad shard/instance doesn't trip the whole service. Server-side load shedding is complementary.
- *What do you return when open?* Fallback: cached value, default/degraded response, queued-for-later, or fast error with `Retry-After`. Never silently return wrong data.

---

## Pattern 3: Compensating Transaction

**Problem.** A business operation spans several services/datastores that each commit **independently** (book flight, book hotel, charge card). With no global ACID transaction (2PC is blocking, often unsupported across services — [2PC vs saga](../12-distributed-systems-advanced/02-distributed-transactions-saga-2pc.md)), a failure at step 3 leaves steps 1–2 committed → **inconsistent state**.

**Solution.** For every step that can be undone, define a **compensating action** that semantically reverses it (cancel booking, refund, release inventory). When a step fails, execute compensations for the already-completed steps **in reverse order**. The sequence of local transactions + compensations is a **saga** — **orchestrated** (central coordinator, e.g. Temporal/Step Functions) or **choreographed** (events; see [Choreography](../10-cloud-design-patterns/03-messaging-patterns.md#pattern-3-choreography)). Compensations must be **idempotent**, **retryable** (they must eventually succeed), and may not be a perfect undo (an email already sent can't be unsent — send an apology/correction; refund ≠ never charged).

**How it works.**

```mermaid
sequenceDiagram
    participant O as Saga orchestrator
    participant F as Flight
    participant H as Hotel
    participant P as Payment
    O->>F: reserve seat
    F-->>O: ok
    O->>H: book room
    H-->>O: ok
    O->>P: charge card
    P--xO: DECLINED
    Note over O: failure -> compensate in reverse
    O->>H: cancel room (idempotent, retried)
    H-->>O: ok
    O->>F: release seat
    F-->>O: ok
    O-->>O: saga state = COMPENSATED
```

Design rules: (1) order steps so the **hardest-to-undo / most likely to fail** is early or last ("pivot" step); (2) use **semantic locks / "pending" states** (isolation is lost — other transactions can see intermediate state: dirty reads, lost updates); (3) persist saga state before each step (crash recovery); (4) use unique saga/step IDs as idempotency keys.

**When to use.** Multi-service business transactions (orders, bookings, money movement); long-running processes where holding locks is infeasible; eventual consistency acceptable.
**When NOT to use.** Operations needing strict isolation/atomicity (use a single DB transaction; redesign service boundaries so one service owns the invariant); steps with **non-compensable** side effects (physical shipping, external irreversible calls) unless they're the last "pivot"; when compensation logic is more complex than the business value (consider manual reconciliation).

**Real-world example.** **Temporal / Cadence** sagas (Uber, Stripe-like flows), **AWS Step Functions** (`Catch` → compensation states), **Netflix Conductor**, Camunda/Zeebe, Axon Saga, MassTransit state machines; Booking/airline reservations (hold → confirm/expire); payments (authorise → capture / void); "reversal" entries in ledgers (never delete, post a reversing entry — see [event sourcing](../10-cloud-design-patterns/02-data-management-patterns.md#pattern-3-event-sourcing)).

**Code (runnable)** — orchestrated saga with durable log, reverse-order compensation and retried idempotent compensations:

```python
import time

class SagaFailed(Exception): pass

class Step:
    def __init__(self, name, action, compensate):
        self.name, self.action, self.compensate = name, action, compensate

class Saga:
    def __init__(self, steps, comp_retries=3, sleep=time.sleep):
        self.steps, self.comp_retries, self.sleep = steps, comp_retries, sleep
        self.log = []                                              # in prod: durable store (DB/Temporal history)

    def run(self, ctx):
        done = []
        for s in self.steps:
            try:
                self.log.append(("START", s.name)); s.action(ctx); done.append(s); self.log.append(("DONE", s.name))
            except Exception as e:
                self.log.append(("FAILED", s.name, str(e)))
                self._compensate(done, ctx)
                raise SagaFailed(f"step '{s.name}' failed: {e}") from e
        return ctx

    def _compensate(self, done, ctx):
        for s in reversed(done):                                   # reverse order
            for attempt in range(1, self.comp_retries + 1):
                try:
                    s.compensate(ctx); self.log.append(("COMPENSATED", s.name)); break
                except Exception as e:                             # compensation must eventually succeed
                    self.log.append(("COMP_RETRY", s.name, attempt, str(e))); self.sleep(0)
            else:
                self.log.append(("COMP_STUCK", s.name))            # page a human / dead-letter

if __name__ == "__main__":
    state = {"seat": False, "room": False, "charged": False}
    flaky = {"cancel_room_calls": 0}
    def reserve_seat(c): state["seat"] = True
    def release_seat(c): state["seat"] = False                      # idempotent
    def book_room(c): state["room"] = True
    def cancel_room(c):
        flaky["cancel_room_calls"] += 1
        if flaky["cancel_room_calls"] < 2: raise TimeoutError("hotel API timeout")   # first compensation attempt flakes
        state["room"] = False
    def charge_card(c): raise RuntimeError("card declined")

    saga = Saga([Step("flight", reserve_seat, release_seat), Step("hotel", book_room, cancel_room),
                 Step("payment", charge_card, lambda c: None)])
    try: saga.run({"trip": 17})
    except SagaFailed as e: print("saga failed:", e)
    for entry in saga.log: print("  ", entry)
    print("final state:", state)                                    # everything rolled back
```

**Interview questions.**
- *Saga vs 2PC?* 2PC gives atomic commit but blocks on coordinator failure, holds locks, and needs XA support; sagas are non-blocking, eventually consistent, require compensations and accept visible intermediate states.
- *What if a compensation fails?* Retry with backoff (idempotent), then DLQ + alert + manual resolution; design compensations to be *always possible* (cancel/void rather than "re-create").
- *How do you handle isolation anomalies?* Semantic locks (status = `PENDING`), commutative updates, versioning, "reread value" checks before final step, pivot transaction.

---

## Pattern 4: Health Endpoint Monitoring

**Problem.** You need to know whether application instances and their critical dependencies are actually **able to serve traffic** — and route around sick ones automatically — before users notice. A TCP port being open says little about whether the DB connection pool is exhausted.

**Solution.** Expose **health endpoints** (`/health/live`, `/health/ready`, optionally `/health/startup`) that perform **meaningful checks** and return status codes; a **monitoring agent** (load balancer, orchestrator, service mesh, uptime monitor) polls them and acts: remove from rotation, restart, page. Distinguish:
- **Liveness** — "is the process wedged?" (fail → restart). Keep it *shallow*, never check dependencies.
- **Readiness** — "can I take traffic *now*?" (fail → remove from LB, don't restart). May check critical dependencies and warm-up state.
- **Startup** — slow-start gating.
(Availability angle, deep checks and multi-region: [HA patterns](01-high-availability-patterns.md#pattern-3-health-endpoint-monitoring); observability angle: [health monitoring](../09-monitoring/01-health-availability-performance-monitoring.md).)

**How it works.**

```mermaid
flowchart LR
    LB["Load balancer / K8s kubelet / mesh"] -->|"GET /health/ready every 5s"| A["Instance A: 200"]
    LB -->|"GET /health/ready"| B["Instance B: 503 (DB pool exhausted)"]
    LB -->|"traffic only to healthy"| A
    LB -. "ejected; liveness still OK so not restarted" .-> B
```

**When to use.** Always, for any LB- or orchestrator-managed service; multi-region failover decisions; synthetic monitoring of user journeys.
**When NOT to use / caveats.** Don't make liveness depend on downstream services (one DB blip → every pod restarts → outage amplification); don't make health checks expensive or unauthenticated-exposing internals; avoid *cascading readiness* where all instances go unready simultaneously because a shared optional dependency is down (then the LB has nowhere to send traffic — consider "fail open" when all are unhealthy).

**Real-world example.** Kubernetes liveness/readiness/startup probes; AWS ALB/NLB target health checks & Route 53 health checks; Envoy active health checking + outlier detection; Spring Boot Actuator; ASP.NET `HealthChecks`; Consul checks; Azure Application Gateway probes.

**Config sketch** (Kubernetes probes with sensible separation):

```yaml
livenessProbe:  {httpGet: {path: /health/live,  port: 8080}, periodSeconds: 10, failureThreshold: 3}
readinessProbe: {httpGet: {path: /health/ready, port: 8080}, periodSeconds: 5,  failureThreshold: 2, successThreshold: 2}
startupProbe:   {httpGet: {path: /health/live,  port: 8080}, periodSeconds: 5,  failureThreshold: 30}   # allow 150 s boot
```

**Interview questions.**
- *Liveness vs readiness?* Liveness → restart; readiness → traffic gating. Mixing them causes restart storms.
- *What should the deep check include?* Cheap checks of critical dependencies (DB `SELECT 1` with short timeout, cache ping, disk space), cached for a few seconds, with per-dependency timeouts; return JSON detail only on authenticated/internal calls.
- *All instances unready because a shared dependency is down — what then?* Fail-open/serve degraded, circuit-breaker the dependency, avoid ejecting 100 % (Envoy `panic_threshold` default 50 %).

---

## Pattern 5: Leader Election

**Problem.** Distributed instances need a single coordinator (cron owner, shard owner, primary writer). Static assignment is a single point of failure; no coordination causes duplicates and conflicts. **Solution.** Elect a leader dynamically via a lease in a consensus-backed store (etcd, ZooKeeper, Consul, DynamoDB), renew by heartbeat, re-elect on expiry, and fence stale leaders with monotonically increasing tokens. Resiliency angle: the **election itself must tolerate failures** — leases with TTL, followers watching, step-down on lost lease.

The full pattern (sequence diagram, runnable lease + fencing-token code, interview Q&A) lives in [Design & implementation patterns → Leader Election](../10-cloud-design-patterns/01-design-and-implementation-patterns.md#pattern-9-leader-election). Consensus internals (Raft terms, quorum, why 2f+1 nodes) are in [Consensus: Paxos & Raft](../12-distributed-systems-advanced/01-consensus-paxos-raft.md). Deep dive on fencing and Redlock in [distributed locking](../12-distributed-systems-advanced/05-distributed-locking-and-id-generation.md). HA-flavoured treatment (failover time budgets): [HA patterns](01-high-availability-patterns.md#pattern-5-leader-election).

**How it works (resiliency view).**

```mermaid
sequenceDiagram
    participant L as Leader
    participant E as etcd (Raft quorum)
    participant F as Follower
    L->>E: renew lease every 5s (TTL 15s)
    Note over L: crash / partition
    E-->>F: watch event: lease expired
    F->>E: txn: create key if absent, with lease
    E-->>F: you are leader (revision N+1 = fencing token)
    Note over L: if L returns, its writes carry old token -> rejected
```

**When to use / NOT.** Use for single-writer/singleton jobs when idempotent parallelism isn't possible. Don't use if you can make work idempotent and partitioned (competing consumers) or if a managed scheduler (K8s CronJob, EventBridge Scheduler, Temporal schedules) exists.

**Real-world example.** Kubernetes controllers (`coordination.k8s.io/v1 Lease`), Kafka KRaft controller quorum, Elasticsearch master, HDFS NameNode with ZooKeeper failover controller, Consul/Nomad servers.

**Config sketch** (etcd election via `etcdctl`):

```bash
# terminal per candidate; the one that obtains the lock holds leadership until it exits / lease expires
etcdctl elect scheduler-leader "pod-a"     # blocks until elected, prints key/revision (use revision as fencing token)
etcdctl --endpoints=... endpoint health
```

**Interview questions.**
- *How quickly can failover happen and what limits it?* Lease TTL + election round; lower TTL = faster failover but more false positives from GC/network jitter.
- *Why fencing tokens?* A paused ex-leader may still write; storage must reject lower tokens.
- *Does leader election give exactly-once execution?* No — still at-least-once around failover; make work idempotent.

---

## Pattern 6: Queue-Based Load Leveling (QBLL)

**Problem.** Bursts overload a service that handles average load fine; synchronous calls turn a spike into timeouts, retries and a cascading outage. **Solution.** Put a **durable queue between producer and consumer**; the consumer drains at a sustainable rate; producers get fast acknowledgement. Resiliency angle: the queue turns a **hard dependency** into a **soft dependency** — if the downstream is down for 10 minutes, work accumulates instead of failing, and replays when it recovers. Full treatment with sizing math, metrics and a runnable simulation: [Messaging patterns → QBLL](../10-cloud-design-patterns/03-messaging-patterns.md#pattern-7-queue-based-load-leveling-qbll); HA angle: [HA patterns](01-high-availability-patterns.md#pattern-4-queue-based-load-leveling).

**How it works (resiliency view).**

```mermaid
flowchart LR
    API["API: accept + enqueue (fast, 202)"] --> Q[["Durable queue"]]
    Q --> W["Workers: retry w/ backoff, circuit breaker"]
    W -->|"success"| DB[("Backend")]
    W -->|"failed after N tries"| DLQ[["DLQ + alarm + redrive"]]
    DB -. "down 10 min: backlog grows, nothing lost" .-> Q
```

**When to use / NOT.** Use when the caller doesn't need an immediate result; backend is fragile/slow; spikes are transient. Don't use when synchronous answers are needed or overload is sustained (queue grows without bound — shed load, add capacity).

**Real-world example.** SQS between web tier and DB writers; Kafka ingestion; Azure Service Bus; Stripe-style webhook queues with exponential retries; Shopify job queues.

**Code sketch** (bounded queue + worker with retry and DLQ — shows resilient consumption; runnable):

```python
import queue, threading, time

work, dlq = queue.Queue(maxsize=100), []       # bounded: producers get back pressure instead of OOM
attempts_log = []

def flaky_backend(item, fail_first={3: 2}):    # item 3 fails twice, item 5 always fails
    attempts_log.append(item)
    if item == 5: raise RuntimeError("poison")
    if fail_first.get(item, 0) > attempts_log.count(item) - 1: raise ConnectionError("transient")
    return f"ok-{item}"

def worker():
    while True:
        item = work.get()
        if item is None: return
        for attempt in range(1, 4):
            try: flaky_backend(item); break
            except Exception: time.sleep(0.01 * 2 ** attempt)           # backoff
        else: dlq.append(item)                                          # exhausted -> DLQ
        work.task_done()

if __name__ == "__main__":
    t = threading.Thread(target=worker); t.start()
    for i in range(1, 8): work.put(i, timeout=1)                         # raises queue.Full if saturated
    work.put(None); t.join()
    print("DLQ:", dlq, "| item 3 attempts:", attempts_log.count(3))
```

**Interview questions.**
- *Queue full — what then?* Reject with 429/503 + `Retry-After` (back pressure), shed low-priority, scale consumers.
- *How do you replay the DLQ safely?* After fixing the bug, redrive with rate limiting and idempotent handlers.
- *Which metric alarms first?* Age of oldest message / consumer lag (user-visible delay).

---

## Pattern 7: Retry

**Problem.** Many failures are **transient** — packet loss, a brief 503, a leader failover, throttling (429). Failing the user's request on the first blip hurts availability. But **naive retries** are dangerous: synchronized retries produce **retry storms** that turn a 10-second blip into a 10-minute outage (every layer retrying 3× in a 4-layer stack = 81× load on the bottom service).

**Solution.** Retry **only retriable errors** (timeouts, connection resets, 429/503/5xx idempotent operations — not 400/401/404), with:
1. **Bounded attempts** (typically 3) and an overall **deadline**;
2. **Exponential backoff**: `delay = min(cap, base × 2^attempt)`;
3. **Jitter** to desynchronise clients — *full jitter* `uniform(0, delay)` is the AWS-recommended default; *decorrelated jitter* `min(cap, uniform(base, prev×3))` is also popular;
4. **Retry budgets** (retries ≤ ~10 % of requests) and retry at **one layer only**;
5. **Idempotency** (idempotency keys) for non-idempotent operations;
6. Honour `Retry-After` headers; combine with the circuit breaker so retries stop when it opens.

**How it works.**

```mermaid
sequenceDiagram
    participant C as Client
    participant S as Service
    C->>S: attempt 1
    S--xC: 503
    Note over C: sleep uniform(0, min(cap, base*2^0))
    C->>S: attempt 2
    S--xC: 503
    Note over C: sleep uniform(0, min(cap, base*2^1))
    C->>S: attempt 3
    S-->>C: 200 OK
```

Why jitter matters: without it, 1,000 clients that failed at t=0 all retry at t=1, 3, 7 s → synchronised spikes ("thundering herd"). With full jitter the retry load is spread uniformly across the window; AWS's analysis showed it drastically cuts total work and completion time versus un-jittered exponential backoff.

**When to use.** Idempotent reads/writes against remote services, transient network faults, optimistic-concurrency conflicts, throttled API calls (with `Retry-After`), message processing.
**When NOT to use.** Non-transient errors (4xx, validation); non-idempotent operations without idempotency keys (double charges!); already-overloaded dependency (retries add load — breaker/budget instead); user-interactive calls with tight latency SLO (retry in the background or fail fast); when multiple layers already retry.

**Real-world example.** AWS SDK retry modes (legacy/standard/**adaptive** with client-side token bucket), gRPC retry policy & hedging, **Resilience4j** `Retry`, **Polly** `WaitAndRetry` with `DecorrelatedJitterBackoffV2`, **tenacity** (Python), Google Cloud client libraries (exponential backoff with jitter), Envoy `retry_policy` with retry budgets, Stripe SDK with idempotency keys.

**Code (runnable)** — backoff with full / decorrelated / no jitter, retryable-exception filter, deadline and retry budget:

```python
import random, time
from functools import wraps

class RetryBudget:
    """Allow retries only up to `ratio` of recent requests (+ min per second-ish floor)."""
    def __init__(self, ratio=0.1, min_retries=3): self.ratio, self.requests, self.retries, self.min = ratio, 0, 0, min_retries
    def on_request(self): self.requests += 1
    def can_retry(self):
        if self.retries < self.min or self.retries < self.ratio * self.requests: self.retries += 1; return True
        return False

def backoff_delay(attempt, base=0.1, cap=5.0, jitter="full", prev=None, rng=random):
    exp = min(cap, base * (2 ** attempt))
    if jitter == "none": return exp
    if jitter == "full": return rng.uniform(0, exp)
    if jitter == "equal": return exp / 2 + rng.uniform(0, exp / 2)
    if jitter == "decorrelated": return min(cap, rng.uniform(base, (prev or base) * 3))
    raise ValueError(jitter)

def retry(max_attempts=4, base=0.1, cap=5.0, jitter="full", retry_on=(ConnectionError, TimeoutError),
          deadline=None, budget=None, sleep=time.sleep, clock=time.monotonic, rng=random):
    def deco(fn):
        @wraps(fn)
        def wrapper(*a, **kw):
            start, prev = clock(), None
            if budget: budget.on_request()
            for attempt in range(max_attempts):
                try: return fn(*a, **kw)
                except retry_on as e:                                  # only retriable errors
                    last = attempt == max_attempts - 1
                    if last or (budget and not budget.can_retry()): raise
                    d = backoff_delay(attempt, base, cap, jitter, prev, rng); prev = d
                    if deadline is not None and clock() - start + d > deadline: raise   # would blow the deadline
                    sleep(d)
        return wrapper
    return deco

if __name__ == "__main__":
    rng = random.Random(42); slept = []
    calls = {"n": 0}
    @retry(max_attempts=5, base=0.1, cap=2.0, jitter="full", sleep=slept.append, rng=rng)
    def flaky():
        calls["n"] += 1
        if calls["n"] < 4: raise ConnectionError("transient")
        return f"ok after {calls['n']} calls"
    print(flaky(), "| sleeps:", [round(s, 3) for s in slept])

    @retry(max_attempts=5, sleep=slept.append)
    def bad_request(): calls["n"] += 1; raise ValueError("HTTP 400 - never retry")
    n0 = calls["n"]
    try: bad_request()
    except ValueError: print("non-retriable error attempts:", calls["n"] - n0)           # 1

    for mode in ("none", "full", "equal", "decorrelated"):                                # schedules for one client
        prev, r = None, random.Random(1); sched = []
        for a in range(6): prev = backoff_delay(a, 0.1, 5.0, mode, prev, r); sched.append(round(prev, 2))
        print(f"{mode:>12}:", sched)
    # herd test: 1000 clients retry once; with no jitter all hit at same instant, with full jitter spread out
    r = random.Random(7)
    for mode in ("none", "full"):
        buckets = {}
        for _ in range(1000): b = int(backoff_delay(3, 0.1, 5.0, mode, None, r) * 10); buckets[b] = buckets.get(b, 0) + 1
        print(f"{mode:>5}: peak load in any 100ms slot = {max(buckets.values())} of 1000 clients")
```

**Interview questions.**
- *Why jitter?* To de-correlate clients so retries don't arrive in synchronised waves; full jitter minimises server load and total completion time versus plain exponential.
- *What's a retry storm and how do you prevent it?* Amplification across layers (3 retries × 4 tiers = 81×) when the bottom service is slow; prevent with retrying at one layer, budgets (≤10 % extra), circuit breakers, deadlines propagated downstream, server-side load shedding ([retry storm](../08-performance-antipatterns/02-compute-and-resource-antipatterns.md)).
- *How do you retry safely a POST /payments?* Idempotency key stored with the result; server returns the original response on repeats ([idempotent operations](../07-asynchronism/04-idempotent-operations.md)).
- *Retry vs hedged requests?* Retry waits for failure; hedging sends a second request after a p95 delay to cut tail latency (only for idempotent, cheap reads).

---

## Pattern 8: Scheduler Agent Supervisor

**Problem.** A workflow of distributed steps (call services A → B → C) must **complete or be recovered** even if steps hang, agents crash, or the coordinator itself dies mid-flight. In-memory orchestration loses state on restart; naive retries can't detect "nobody is working on this step anymore".

**Solution.** Three cooperating components around a **durable state store**:
- **Scheduler** — arranges the steps, records `status/attempt/deadline` before dispatching each one, and advances on completion;
- **Agent(s)** — encapsulate the call to a remote service/resource (idempotent), report results, and send heartbeats/status;
- **Supervisor** — periodically scans the state store for steps that **timed out or failed**, and tells the scheduler to retry them, compensate, or escalate. The supervisor itself is **stateless** (the store is the truth), so it can run on any node, even several.

**How it works.**

```mermaid
flowchart TB
    CLI["Client request: start workflow"] --> SCH["Scheduler"]
    SCH -->|"1 write PENDING + deadline"| ST[("Durable state store")]
    SCH -->|"2 dispatch"| AG["Agent: remote call (idempotent)"]
    AG --> SVC["Remote service"]
    AG -->|"3 write DONE/FAILED"| ST
    SUP["Supervisor (stateless, periodic)"] -->|"4 scan RUNNING past deadline"| ST
    SUP -->|"5 re-dispatch / compensate / alert"| SCH
```

**When to use.** Multi-step distributed operations needing recoverability without a full workflow engine; heterogeneous services with unreliable calls; long-running ops (minutes+).
**When NOT to use.** Use **Temporal / Step Functions / Conductor** if available — they productise this pattern (durable history + timers). Overkill for 2-step flows (retry + outbox). Not suitable when agents aren't idempotent (supervisor retries cause duplicates).

**Real-world example.** Temporal/Cadence (event-sourced durable state + timers), AWS Step Functions, Azure Durable Functions, Airflow (scheduler + workers + zombie-task detection), Kubernetes controllers (reconcile loop = supervisor), Sidekiq/Celery visibility timeouts + reapers.

**Code (runnable)** — scheduler, crashing agent, and supervisor over a durable-store stand-in (injectable clock):

```python
class Store:                                                    # stand-in for DynamoDB/Postgres
    def __init__(self): self.rows = {}
    def put(self, key, **fields): self.rows.setdefault(key, {}).update(fields)
    def where(self, pred): return [(k, v) for k, v in self.rows.items() if pred(v)]

class Scheduler:
    def __init__(self, store, agent, clock, step_timeout=10): self.store, self.agent, self.clock, self.timeout = store, agent, clock, step_timeout
    def start(self, wf, steps):
        for i, name in enumerate(steps): self.store.put((wf, name), wf=wf, step=name, order=i, status="PENDING", attempts=0, deadline=None)
    def tick(self):                                            # dispatch next runnable step per workflow
        wfs = {v["wf"] for v in self.store.rows.values()}
        for wf in wfs:
            steps = sorted((v for v in self.store.rows.values() if v["wf"] == wf), key=lambda v: v["order"])
            if any(s["status"] in ("RUNNING", "FAILED") for s in steps): continue
            nxt = next((s for s in steps if s["status"] == "PENDING"), None)
            if nxt:
                self.store.put((wf, nxt["step"]), status="RUNNING", attempts=nxt["attempts"] + 1, deadline=self.clock() + self.timeout)
                self.agent(self.store, (wf, nxt["step"]))      # agent may crash and never write DONE

class Supervisor:
    def __init__(self, store, clock, max_attempts=3): self.store, self.clock, self.max = store, clock, max_attempts
    def tick(self):
        for key, row in self.store.where(lambda r: r["status"] == "RUNNING" and r["deadline"] < self.clock()):
            if row["attempts"] >= self.max: self.store.put(key, status="FAILED"); print("   supervisor: FAILED", key, "-> compensate/alert")
            else: self.store.put(key, status="PENDING"); print("   supervisor: re-queue stuck step", key)

if __name__ == "__main__":
    now, crashes = [0], {"n": 0}
    def agent(store, key):
        if key[1] == "book_hotel" and crashes["n"] < 1: crashes["n"] += 1; print("  agent crashed on", key); return   # lost work
        store.put(key, status="DONE"); print("  agent done", key)
    store = Store(); sch = Scheduler(store, agent, clock=lambda: now[0]); sup = Supervisor(store, clock=lambda: now[0])
    sch.start("trip-1", ["book_flight", "book_hotel", "charge_card"])
    for t in range(0, 40, 5):
        now[0] = t; print(f"t={t}"); sch.tick(); sup.tick()
    print({k[1]: v["status"] for k, v in store.rows.items()})
```

**Interview questions.**
- *Why not just retry from the scheduler?* The scheduler may crash with in-memory timers; durable state + deadlines allow *any* supervisor instance to resume — recovery doesn't depend on a specific process surviving.
- *How do you avoid double execution?* Agents idempotent via `workflow_id:step` keys; the target dedupes; use leases/attempt counters.
- *Relation to saga?* SAS is the operational skeleton of an orchestrated saga: state machine + recovery; compensations are the "failure" branch.

---

## Pattern 9: Throttling and Token Bucket

**Problem.** Overload (a bad client, a viral spike, a retry storm) degrades **everyone**. Capacity is finite; accepting unlimited work leads to queueing collapse (latency → ∞, goodput → 0). **Solution.** **Throttle**: admit requests up to a defined rate and **reject or delay** the excess (HTTP 429/503 with `Retry-After`), per-client, per-tenant, per-API, and globally; prioritise critical traffic ("load shedding"). The **token bucket** allows controlled bursts: tokens refill at rate `r` up to capacity `b`; each request consumes a token. (Architecture-level coverage — priorities, per-tenant quotas, graceful degradation, autoscaling interplay — is in [HA patterns → Throttling](01-high-availability-patterns.md#pattern-6-throttling), and design of a full limiter in [rate limiter case study](../13-case-studies/03-rate-limiter.md).)

**How it works.**

```mermaid
flowchart LR
    R["Requests"] --> TB{"Token bucket: tokens > 0?"}
    TB -->|"yes: consume 1"| S["Service"]
    TB -->|"no"| REJ["429 Too Many Requests + Retry-After"]
    REFILL["Refill r tokens/sec (cap b)"] --> TB
```

| Algorithm | Burst behaviour | Memory | Note |
|---|---|---|---|
| Token bucket | Allows bursts up to `b` | O(1)/key | Most common (AWS API GW, Stripe) |
| Leaky bucket | Smooths to constant rate | O(1) | Queue-like; shaping |
| Fixed window counter | Boundary 2× burst problem | O(1) | Simple but spiky |
| Sliding window log | Exact | O(n) | Costly |
| Sliding window counter | Approximate, cheap | O(1) | Good compromise |

**When to use.** Public APIs, multi-tenant systems, protecting fragile dependencies, enforcing fair use/billing tiers, defending against retry storms.
**When NOT to use.** As the *only* defence against DDoS (need network-level mitigation); limits so tight they throttle legitimate bursts; without telling clients how to back off (they retry harder).

**Real-world example.** AWS API Gateway usage plans & token buckets, Stripe's rate limiters (token bucket + load shedders), NGINX `limit_req`, Envoy local/global rate limit service, Redis-based limiters (`INCR`+`EXPIRE`, Lua), Kong rate-limiting plugin, Cloudflare.

**Code (runnable)** — thread-safe token bucket with lazy refill and `retry_after`:

```python
import threading, time

class TokenBucket:
    def __init__(self, rate, capacity, clock=time.monotonic):
        self.rate, self.capacity, self.clock = rate, capacity, clock
        self._tokens, self._last, self._lock = float(capacity), clock(), threading.Lock()
    def _refill(self):
        now = self.clock(); self._tokens = min(self.capacity, self._tokens + (now - self._last) * self.rate); self._last = now
    def allow(self, cost=1):
        with self._lock:
            self._refill()
            if self._tokens >= cost: self._tokens -= cost; return True
            return False
    def retry_after(self, cost=1):                                  # seconds until `cost` tokens available
        with self._lock:
            self._refill(); return max(0.0, (cost - self._tokens) / self.rate)

if __name__ == "__main__":
    t = [0.0]; tb = TokenBucket(rate=2, capacity=5, clock=lambda: t[0])        # 2 req/s sustained, burst 5
    print("burst of 7 :", [tb.allow() for _ in range(7)])                      # 5 True, 2 False
    print("retry_after:", round(tb.retry_after(), 2), "s")                      # 0.5
    t[0] = 1.0; print("after 1s   :", [tb.allow() for _ in range(3)])           # 2 tokens refilled -> T,T,F
    t[0] = 100.0; print("after idle :", [tb.allow() for _ in range(6)])         # capped at 5 -> 5 True, 1 False
```

**Interview questions.**
- *Token bucket vs leaky bucket?* Token bucket permits bursts and enforces an *average* rate; leaky bucket enforces a constant *output* rate (shaping).
- *How to make it distributed?* Central Redis (Lua script for atomic refill+take), or local buckets with periodic quota sync (approximate; cheaper); consistent hashing of keys to limiter shards.
- *What should the client do on 429?* Respect `Retry-After`, back off with jitter; server should differentiate throttling (client's fault) from overload shedding (503).

---

## 7. Trade-offs & decision guide

| Symptom | Reach for | Configure with care |
|---|---|---|
| Dependency intermittently fails | Retry (backoff+jitter, budget) | Max attempts, deadline, idempotency |
| Dependency is down/slow for minutes | Circuit breaker + fallback | Window size, thresholds, half-open probes |
| One dependency hogs threads/connections | Bulkhead | Pool sizes via Little's Law |
| Traffic spike overwhelms backend | QBLL + throttling | Queue bounds, 429 semantics |
| Multi-service txn partially fails | Saga / compensation | Idempotent, retryable compensations |
| Workflow steps get lost | Scheduler-Agent-Supervisor / Temporal | Deadlines, attempt counters |
| Unhealthy instance still receiving traffic | Health endpoint monitoring | Liveness vs readiness |
| Singleton task | Leader election (lease+fencing) | TTL vs GC pauses |

**Timeouts first.** No timeout = no resilience. Set timeouts from latency percentiles (e.g. ≈ p99.9 of the dependency) and propagate a **deadline** end-to-end (gRPC deadlines) so downstream stops work the caller abandoned.

## 8. Common pitfalls & anti-patterns

- ❌ **Retries at every layer** → multiplicative amplification; ❌ **retries without jitter**; ❌ **retrying non-idempotent calls** without idempotency keys.
- ❌ **No timeouts**, or timeouts longer than the caller's own timeout (zombie work).
- ❌ **Circuit breaker counting 4xx as failures** or tripping on tiny samples; **no fallback** defined so "open" = hard error anyway.
- ❌ **Liveness probes that check the database** → mass restarts during DB blip.
- ❌ **Global thread pool** (no bulkheads) shared by critical and best-effort traffic.
- ❌ **Unbounded queues**/unbounded retries masking overload.
- ❌ **Compensation = "hope"**: non-idempotent or failure-prone undo with no DLQ/alert.
- ❌ **Fallback that silently returns wrong data** (stale prices) without flagging.
- ❌ **Never testing failure**: use chaos engineering (Chaos Monkey, Gremlin, AWS FIS) and game days.

## 9. Interview question bank

| # | Question | Level | Where it shows up | What a strong answer covers |
|---|---|---|---|---|
| 1 | Explain circuit breaker states | Beginner | Microservices | Closed/open/half-open, thresholds, probes |
| 2 | Why do we need exponential backoff with jitter? | Beginner | Retry/API clients | Thundering herd, formula, full vs decorrelated |
| 3 | What is a bulkhead? Example? | Beginner | Isolation | Pools per dependency, ship analogy, sizing |
| 4 | Circuit breaker vs retry vs bulkhead — how do they combine? | Intermediate | Resilience stack | Ordering, timeouts first, budgets |
| 5 | What is a retry storm? | Intermediate | Outage postmortems | Amplification maths, budgets, one layer |
| 6 | Design retries for POST /payments | Intermediate | Payments | Idempotency key, dedupe store, safe replays |
| 7 | How do you handle a slow (not down) dependency? | Intermediate | Cascading failure | Timeouts, Little's law, bulkhead, breaker slow-call, shed load |
| 8 | Saga vs 2PC | Intermediate | Distributed txns | Blocking, isolation anomalies, compensations |
| 9 | What if a compensation fails? | Advanced | Sagas | Idempotent retries, DLQ, human intervention |
| 10 | Orchestration vs choreography | Advanced | Workflows | Visibility vs coupling, Temporal |
| 11 | Liveness vs readiness probes | Beginner | Kubernetes | Restart vs traffic gating |
| 12 | All pods unready due to shared dependency — what happens? | Advanced | Ops | Fail-open, panic threshold, degrade |
| 13 | Design a token-bucket limiter; make it distributed | Intermediate | Rate limiter | Lazy refill, Redis Lua, per-key sharding |
| 14 | How do you test resilience? | Intermediate | SRE | Chaos, fault injection, game days, SLO checks |
| 15 | How would you design a workflow that survives coordinator crash? | Advanced | Workflows | Durable state, supervisor, idempotent agents |
| 16 | Hedged requests — when and why? | Advanced | Tail latency | p95 trigger, idempotent reads, budget |
| 17 | How do you size a thread pool/bulkhead? | Intermediate | Capacity | Little's Law, p99, headroom |
| 18 | Load shedding vs throttling vs back pressure | Advanced | Overload | Who is rejected, where, priorities |

## 10. Worked answers

### Q: Service A calls B; B's latency jumps from 50 ms to 20 s. What happens and how do you protect A?

**Model answer.**
1. **What happens** (Little's Law): A at 400 req/s has ~20 concurrent calls to B normally (400 × 0.05). At 20 s latency, demand is 400 × 20 = **8,000 concurrent calls**. A's 200-thread pool saturates in ~0.5 s; all A endpoints (even those that don't use B) hang; A's callers time out and **retry**, multiplying load; A looks dead → cascade.
2. **Defences, layered:**
   - **Timeout** on B calls at ≈ B's p99.9 (e.g. 500 ms), plus propagated **deadlines**.
   - **Bulkhead** for B (e.g. 40 concurrent via semaphore; sized 400 rps × 0.1 s × 1.0–1.5) so at most 40 threads can be stuck.
   - **Circuit breaker** with slow-call threshold: trips when >50 % of ≥20 calls fail *or exceed 1 s*; stays open 30 s; half-open with 5 probes.
   - **Fallback**: cached data/default/“degraded” UI; or enqueue for later (QBLL).
   - **Retry** limited to 1–2 attempts with jitter, budget ≤10 %, never when breaker open.
   - **Load shedding** at A: reject low-priority requests at high queue depth.
3. **Operations**: dashboards for breaker state, bulkhead rejections, p99 per dependency; alerts on open-breaker duration; runbook; chaos test (inject 20 s latency in staging).
4. **Result**: A's blast radius is ≤ 40 threads; B gets breathing room to recover; users see degraded but working pages.

**Follow-ups.** *Why not just increase the thread pool?* More threads → more memory/context switching and pushes the failure to the next resource (DB connections); also keeps hammering B. *Async/non-blocking I/O?* Removes thread exhaustion but not connection/memory exhaustion — still need limits and breakers.

### Q: Implement a circuit breaker. What are the edge cases?

**Model answer.** State machine as in the code above: closed counts consecutive failures (or windowed failure rate); on threshold → open and record `opened_at`; open fails fast until `recovery_timeout`; half-open allows N probes — one failure re-opens, `success_threshold` successes close. Edge cases I'd handle:
- **Concurrency**: state transitions under a lock; limit concurrent half-open probes (otherwise a stampede at the instant it half-opens).
- **What counts as failure**: timeouts, connection errors, 5xx — **not** 4xx/business exceptions; slow calls can count.
- **Low traffic**: use `minimum_calls` so 1 failure out of 2 calls doesn't trip.
- **Time source**: monotonic clock; injectable for tests.
- **Per-instance vs per-service**: breaker per downstream host/shard to avoid blacklisting healthy ones.
- **Observability**: state-change events, metrics (open count, short-circuited calls).
- **Fleet behaviour**: each client instance has its own breaker → they open at slightly different times; jitter the recovery timeout so probes aren't synchronised.
- **Fallback semantics** decided by caller.

**Follow-ups.** *Failure-count vs failure-rate?* Rate over sliding window is robust to traffic volume changes; consecutive-count is simple but flaky on noisy dependencies. *Why not the mesh only?* Mesh gives passive outlier detection but can't supply business fallbacks; use both.

### Q: Design a travel-booking flow (flight + hotel + payment) that never leaves the customer charged without a booking.

**Model answer.**
- Use an **orchestrated saga** (Temporal/Step Functions): `reserve flight (hold)` → `reserve hotel (hold)` → `authorize payment` → `confirm flight` → `confirm hotel` → `capture payment`. Holds expire automatically (TTL) which is a built-in compensation for crashes.
- **Pivot** = payment *authorisation* (reversible via void) before irreversible *capture*. Capture happens last, only after both confirmations succeeded; if capture fails, the saga cancels both bookings.
- **Compensations**: release hold/cancel booking/void auth — each idempotent with key `saga_id:step`, retried with backoff, DLQ + human queue if stuck.
- **State** persisted in the workflow engine; **supervisor/timers** detect hung steps (deadline per step).
- **Isolation**: bookings show status `PENDING` so other users don't see phantom availability; semantic locks via holds.
- **Idempotency** at API: client `Idempotency-Key` for the whole booking.
- **Observability**: saga state dashboard, alerts on `COMP_STUCK`.
- **User experience**: async request-reply — 202 + status; email on completion.

**Follow-ups.** *Customer double-clicks?* Idempotency key returns the same saga. *Payment gateway timed out with unknown outcome?* Query by idempotency key/reconciliation job before retrying or voiding.

## 11. Interviewer's perspective

- **What they are probing:** Do you think in **failure modes** and **blast radius**? Can you reason quantitatively (Little's Law, retry amplification)? Do you know each pattern's *cost* and how patterns interact?
- 🟢 **Green flags:** timeouts mentioned first; retry budgets and jitter; separates liveness/readiness; per-dependency bulkheads; idempotent compensations with DLQ; chaos testing; calls out 4xx vs 5xx handling in breakers; fallback semantics.
- 🔴 **Red flags:** "just retry 3 times" at every layer; breaker without fallback or half-open; liveness checks calling the DB; saga without idempotency; "exactly-once" claims; unbounded queues; ignoring the cost of timeouts.
- **Typical follow-up chain:** "B is down" → timeouts → retries (storm?) → breaker (how tune?) → fallback (what data?) → bulkhead (size?) → "how do you test this?" → "how do you know it's working in prod?" ([SLO alerts](../09-monitoring/03-instrumentation-visualization-alerts.md)).

## 12. Cheat sheet

- **Timeout, then retry, then breaker, then bulkhead, then fallback.** No timeout = no resilience.
- **Retry**: only transient + idempotent; `min(cap, base·2^n)` with **full jitter**; budget ≤10 %; one layer only.
- **Circuit breaker**: CLOSED → (threshold) → OPEN → (timeout) → HALF-OPEN → (probe ok) → CLOSED; count infra errors/slow calls, not 4xx.
- **Bulkhead**: per-dependency pool; size = rps × p99 × 1.5; reject fast.
- **Saga**: local txns + idempotent compensations in reverse; pivot step; durable state.
- **Supervisor**: durable state + deadlines + stateless monitor (Temporal does this for you).
- **Health**: liveness = restart, readiness = route traffic; never check dependencies in liveness.
- **Token bucket**: rate r, burst b, lazy refill; return 429 + `Retry-After`.
- **Slow is worse than down** (Little's Law).

## 13. Further reading

- Azure Architecture Center — [Bulkhead](https://learn.microsoft.com/azure/architecture/patterns/bulkhead), [Circuit Breaker](https://learn.microsoft.com/azure/architecture/patterns/circuit-breaker), [Compensating Transaction](https://learn.microsoft.com/azure/architecture/patterns/compensating-transaction), [Health Endpoint Monitoring](https://learn.microsoft.com/azure/architecture/patterns/health-endpoint-monitoring), [Retry](https://learn.microsoft.com/azure/architecture/patterns/retry), [Scheduler Agent Supervisor](https://learn.microsoft.com/azure/architecture/patterns/scheduler-agent-supervisor)
- AWS Architecture Blog — [Exponential Backoff And Jitter](https://aws.amazon.com/blogs/architecture/exponential-backoff-and-jitter/); Amazon Builders' Library — [Timeouts, retries and backoff with jitter](https://aws.amazon.com/builders-library/timeouts-retries-and-backoff-with-jitter/)
- Martin Fowler — [CircuitBreaker](https://martinfowler.com/bliki/CircuitBreaker.html)
- Resilience4j — [Documentation](https://resilience4j.readme.io/) · Polly — [Docs](https://www.pollydocs.org/) · Netflix — [Hystrix wiki](https://github.com/Netflix/Hystrix/wiki)
- Chris Richardson — [Saga pattern](https://microservices.io/patterns/data/saga.html)
- Google SRE Book — [Handling Overload](https://sre.google/sre-book/handling-overload/) and [Addressing Cascading Failures](https://sre.google/sre-book/addressing-cascading-failures/)
- Related: [High availability patterns](01-high-availability-patterns.md) · [Security patterns](03-security-patterns.md) · [Module index](README.md)
