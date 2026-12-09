# Back Pressure

> **Roadmap node(s):** Back Pressure · **Level:** Intermediate · **Read time:** ~22 min
> **Prerequisites:** [Message Queues](01-message-queues.md), [Latency vs Throughput](../01-foundations/04-latency-vs-throughput.md)

## 1. TL;DR

- **Back pressure** is a mechanism by which an overloaded consumer **pushes resistance upstream** so producers slow down, stop, or are rejected — instead of work piling up until something falls over.
- Without it, a fast producer + slow consumer = **unbounded queue → memory exhaustion, ever-growing latency, retry storms, cascading failure**.
- Tools: **bounded queues/buffers**, **blocking or rejecting producers**, **load shedding** (drop/`503`/`429`), **rate limiting**, **concurrency limits** (semaphores, bulkheads), **credit/demand-based flow control** (Reactive Streams `request(n)`, TCP window, HTTP/2 flow control), **pull-based consumption** (Kafka), **adaptive throttling**.
- Core decision: when full, **block** (lossless, propagates delay), **drop** (lossy, keeps latency bounded), or **reject with a signal** (client decides). Pick per use-case.
- A queue is **not a capacity increase**; it only converts throughput mismatch into latency. Sustained arrival > service rate always ends badly: **Little's law** says queue length grows linearly forever.
- Design for **graceful degradation**: reject early and cheaply, protect critical traffic, and make overload visible (queue age, saturation).

## 2. Why this matters in interviews

Appears as a follow-up to *every* async design ("what if consumers can't keep up?", "what happens at 10× traffic?", "how do you prevent cascading failure?"). Strong candidates talk about **bounded queues, shedding, 429/503 with `Retry-After`, client-side backoff, circuit breakers, autoscaling lag, and priority**. Related case studies: [Rate limiter](../13-case-studies/03-rate-limiter.md), [Distributed message queue](../13-case-studies/23-distributed-message-queue-kafka.md), [Notification system](../13-case-studies/09-notification-system.md), [Metrics/logging system](../13-case-studies/26-metrics-logging-monitoring-system.md).

## 3. Core concepts (from first principles)

### 3.1 The overload equation

Let λ = arrival rate, μ = service rate (capacity). If **λ ≤ μ** queues stay short. If **λ > μ** for long enough, the queue grows at (λ − μ) items/s without bound.

- Latency seen by the n-th queued item ≈ n / μ. A 1 M backlog at μ = 1,000/s means **~17 minutes** of delay — often worse than an error, because the work may be stale when finally processed.
- Near saturation, queueing delay explodes non-linearly (for M/M/1, mean wait ∝ ρ / (1 − ρ); at 95% utilisation waits are ~19× service time). Hence keep utilisation of shared resources below ~70–80%.
- **Little's law:** L = λ · W (items in system = arrival rate × time in system). If you cap L (bounded queue / concurrency limit), then W is bounded too — that's the whole point of shedding.

### 3.2 Analogy

A **motorway on-ramp traffic light** (ramp metering): when the motorway is full, the light holds cars on the ramp. Everyone waits a bit, but the motorway keeps moving rather than gridlocking for all.

### 3.3 Where the "signal" can come from

| Mechanism | Signal | Example |
|---|---|---|
| **Blocking** bounded queue | `put()` blocks when full | Java `ArrayBlockingQueue`, Python `queue.Queue(maxsize=N)`, Go buffered channel |
| **Explicit reject** | `503`/`429` + `Retry-After`; `queue.Full` exception | HTTP servers, API gateways |
| **Credit / demand** | Consumer says "send me n more" | Reactive Streams `Subscription.request(n)`, RSocket, gRPC streaming flow control, TCP receive window |
| **Pull model** | Consumer asks only when ready | Kafka `poll()`, SQS long polling, Go workers on channels |
| **Rate limiting** | Token bucket denies | API quotas, per-tenant limits |
| **Concurrency limiting** | Max in-flight requests | Semaphore, bulkhead, Envoy `max_requests`, Netflix `concurrency-limits` |
| **Pause/resume** | Consumer pauses partitions | Kafka consumer `pause()` when downstream is slow |
| **Prefetch limit** | Broker won't push more than N unacked | RabbitMQ `basic_qos(prefetch_count)` |

### 3.4 Block vs drop vs reject

| Strategy | What happens at saturation | Pros | Cons | Use for |
|---|---|---|---|---|
| **Block / slow producer** | Producer waits | Lossless; delay propagates naturally | Can deadlock chains, ties up threads/connections, pushes latency to users | Internal pipelines, batch ETL, TCP |
| **Drop newest (tail drop)** | New items discarded | Cheap, simple | Loses fresh data | Metrics samples, UI events |
| **Drop oldest (head drop)** | Stale items discarded | Keeps freshest data | Loses old data silently | Sensor/telemetry "latest value", video frames |
| **Reject with error** | `429/503` returned immediately | Client can retry elsewhere/later; fast failure | Clients must handle it | Public APIs |
| **Sample / degrade** | Serve reduced result (no recs, stale cache) | User still gets something | Complexity | Read paths, feeds |
| **Spill to disk / bigger buffer** | Buffer grows (bounded by disk) | Handles bursts | Latency; still unbounded in the limit | Log shippers (Kafka as shock absorber) |

### 3.5 Load shedding

**Load shedding** = deliberately dropping some work to keep serving the rest well. Principles:

1. **Shed early** (at the edge/gateway, before expensive work) — a rejected request should cost microseconds.
2. **Shed by priority/criticality** — drop analytics before checkout, free tier before paid, retries before first attempts.
3. **Shed on a good signal** — queue age/sojourn time (CoDel-style), in-flight count, CPU or event-loop lag, not just CPU%.
4. **Fail fast and tell the client** — `503 Service Unavailable` / `429 Too Many Requests` with `Retry-After`; gRPC `RESOURCE_EXHAUSTED`.
5. **Don't amplify** — clients must use exponential backoff + jitter and **retry budgets** ([Retry Storm](../08-performance-antipatterns/02-compute-and-resource-antipatterns.md)).

Google SRE book ("Handling Overload", "Addressing Cascading Failures") describes per-client quotas, criticality labels and adaptive throttling (client rejects locally once recent rejection ratio is high).

## 4. How it works

### 4.1 Without vs with back pressure

```mermaid
flowchart LR
    subgraph NO["No back pressure"]
        P1["Producer 10k/s"] --> Q1["Unbounded queue (grows)"] --> C1["Consumer 1k/s"]
        Q1 -. "OOM / hours of lag" .-> X1["Crash, retries, cascade"]
    end
    subgraph YES["With back pressure"]
        P2["Producer"] --> Q2["Bounded queue (N=1000)"] --> C2["Consumer 1k/s"]
        Q2 -- "full: block / 429 / drop" --> P2
    end
```

### 4.2 Propagation through a chain

Back pressure must travel **all the way to the source** or the problem just moves:

```mermaid
sequenceDiagram
    participant U as User / Client
    participant G as API Gateway
    participant S as Service
    participant Q as Bounded Queue
    participant W as Worker
    participant D as Slow DB
    D-->>W: slow responses
    W-->>Q: fewer acks, queue fills
    Q-->>S: enqueue rejected (full)
    S-->>G: 503 + Retry-After
    G-->>U: 429 / "try later" (shed at the edge)
    Note over U: client backs off with jitter
```

### 4.3 Reactive Streams: demand-driven flow

Reactive Streams (Java 9 `Flow`, Project Reactor, RxJava, Akka Streams) standardise **non-blocking back pressure**:

```text
Subscriber.onSubscribe(subscription)
Subscriber:  subscription.request(10)      <-- "I can take 10 more"
Publisher:   onNext x10   (never more than requested)
Subscriber:  subscription.request(10)      <-- when ready again
```
The publisher may buffer, drop, or error if it can't slow its source (`onBackpressureBuffer/Drop/Latest`). The same idea: **TCP** uses a receive window, **HTTP/2** has per-stream `WINDOW_UPDATE`, **gRPC streaming** inherits that.

### 4.4 Pull vs push

- **Push** (broker sends to consumer): needs prefetch limits and acks to avoid flooding (RabbitMQ). 
- **Pull** (consumer polls): back pressure is inherent — a slow consumer just polls less. This is a big reason Kafka scales so well: the broker doesn't track per-message delivery state; lag grows harmlessly in the log (up to retention) while the consumer catches up. See [Kafka](05-kafka-and-event-streaming.md).

### 4.5 Adaptive concurrency limits

Static limits go stale. **AIMD** (additive increase, multiplicative decrease — as in TCP) or gradient-based algorithms (Netflix's `concurrency-limits`, Envoy adaptive concurrency filter) raise the in-flight limit while latency is flat and cut it when latency rises. This finds the system's real capacity automatically and sheds the remainder.

### 4.6 Autoscaling is not back pressure

Autoscaling reacts in minutes; overload hits in seconds. Use both: shed/limit now, scale out later; and cap scale-out by downstream capacity (the database can't autoscale as fast as stateless workers).

## 5. Real-world examples

- **TCP** is the original back-pressure system: receiver window + congestion control throttle senders.
- **Kafka** consumers are pull-based; producers get back pressure via `buffer.memory`, `max.block.ms` and broker quotas (`producer_byte_rate`).
- **Netflix** open-sourced adaptive concurrency limits and uses **prioritised load shedding** at its API gateway (Zuul/Edge), dropping non-critical traffic first during incidents (Netflix Tech Blog: "Keeping Netflix Reliable Using Prioritized Load Shedding").
- **Google** services attach criticality (`CRITICAL_PLUS`, `CRITICAL`, `SHEDDABLE_PLUS`, `SHEDDABLE`) to RPCs so overloaded backends shed lower classes first (Google SRE book).
- **Stripe** published their layered rate limiters/load shedders (request rate limiter, concurrent requests limiter, fleet-usage load shedder, worker-utilisation load shedder) — "Scaling your API with rate limiters".
- **Reactive stacks:** Spring WebFlux/Reactor, Akka Streams, Node.js `stream.pipe()` honouring `highWaterMark`/`drain` events.

## 6. Hands-on example

### 6.1 Runnable: bounded queue — block vs drop vs reject

Run with `python3 backpressure_demo.py` (standard library only). A fast producer (200 items/s) feeds a slow consumer (50 items/s) for 2 seconds.

```python
import queue
import threading
import time


def run(policy, maxsize=10, produce_rate=200, consume_rate=50, duration=2.0):
    q = queue.Queue(maxsize=maxsize)            # BOUNDED
    stats = {"produced": 0, "dropped": 0, "rejected": 0, "consumed": 0, "max_depth": 0}
    stop = threading.Event()
    lock = threading.Lock()

    def consumer():
        while not stop.is_set() or not q.empty():
            try:
                q.get(timeout=0.05)
            except queue.Empty:
                continue
            time.sleep(1.0 / consume_rate)       # slow work
            with lock:
                stats["consumed"] += 1

    def producer():
        end = time.monotonic() + duration
        i = 0
        while time.monotonic() < end:
            i += 1
            if policy == "block":
                q.put(i)                          # waits when full -> producer slows to consumer pace
                with lock:
                    stats["produced"] += 1
            elif policy == "drop_newest":
                try:
                    q.put_nowait(i)
                    with lock:
                        stats["produced"] += 1
                except queue.Full:
                    with lock:
                        stats["dropped"] += 1
            elif policy == "reject":
                try:
                    q.put(i, timeout=0.002)       # short wait, then signal failure (like HTTP 429)
                    with lock:
                        stats["produced"] += 1
                except queue.Full:
                    with lock:
                        stats["rejected"] += 1
            with lock:
                stats["max_depth"] = max(stats["max_depth"], q.qsize())
            time.sleep(1.0 / produce_rate)

    c = threading.Thread(target=consumer)
    p = threading.Thread(target=producer)
    c.start()
    p.start()
    p.join()
    stop.set()
    c.join()
    return stats


if __name__ == "__main__":
    for policy in ("block", "drop_newest", "reject"):
        s = run(policy)
        print(f"{policy:12s} -> {s}")
    # Unbounded for contrast: depth would reach ~ (200-50)*2 = 300 and keep growing.
```

What to observe: `max_depth` never exceeds 10 in any policy. `block` accepts only ~consumer-rate items (producer slowed); `drop_newest`/`reject` keep the producer at full speed but shed roughly two thirds of items (exact numbers vary with timer granularity; a sample run gave `produced=95` for block, `dropped=232` for drop_newest), which the caller can see and handle.

### 6.2 Runnable: concurrency limiter (semaphore) with fast rejection

```python
import threading
import time


class ConcurrencyLimiter:
    """Allow at most `limit` in-flight calls; reject extras immediately (load shedding)."""

    def __init__(self, limit):
        self._sem = threading.BoundedSemaphore(limit)
        self.rejected = 0
        self._lock = threading.Lock()

    def call(self, fn, *args):
        if not self._sem.acquire(blocking=False):
            with self._lock:
                self.rejected += 1
            raise RuntimeError("503: overloaded, retry later")
        try:
            return fn(*args)
        finally:
            self._sem.release()


def slow_handler(i):
    time.sleep(0.05)
    return i


if __name__ == "__main__":
    limiter = ConcurrencyLimiter(limit=5)
    ok = []

    def client(i):
        try:
            ok.append(limiter.call(slow_handler, i))
        except RuntimeError:
            pass

    threads = [threading.Thread(target=client, args=(i,)) for i in range(40)]
    for t in threads:
        t.start()
    for t in threads:
        t.join()
    print(f"served={len(ok)} rejected={limiter.rejected} (limit=5 in flight)")
```

### 6.3 Config snippets

```text
# Kafka consumer: bound in-flight work and pause when downstream is slow
max.poll.records=200            # smaller batches
max.poll.interval.ms=300000     # avoid rebalance while we're slow
# In code: consumer.pause(partitions) while downstream queue > high watermark; resume() under low watermark

# RabbitMQ: prefetch bounds unacked messages per consumer
channel.basic_qos(prefetch_count=20)

# Nginx: shed at the edge
limit_req_zone $binary_remote_addr zone=api:10m rate=50r/s;
location /api/ { limit_req zone=api burst=100 nodelay; limit_req_status 429; }
```

### 6.4 Sizing a bounded queue

- Want worst-case wait ≤ 2 s at μ = 500 items/s → queue limit ≈ 1,000 items (Little). Beyond that, shed — a result older than the client's timeout is wasted work anyway.
- Use **two watermarks**: pause/shed at 80% (high), resume at 50% (low), to avoid flapping.

## 7. Trade-offs & decision guide

| Situation | Preferred approach |
|---|---|
| Internal batch pipeline, no data loss allowed | **Block** + durable buffer (Kafka) + autoscale consumers |
| Public API under attack or flash crowd | **Rate limit + shed** at gateway; `429` + `Retry-After` |
| Telemetry / metrics / logs | **Drop** (sample) or buffer on disk; losing some is acceptable |
| User-facing read path | **Degrade** (serve cache/stale, drop recommendations) |
| Payment / order writes | **Reject early with clear error**; never silently drop; queue with bounded wait + durable |
| Mixed-criticality traffic | **Priority-aware shedding**, separate pools ([bulkheads](../11-reliability-resiliency-security/02-resiliency-patterns.md)) |
| Spiky but finite load | **Queue-based load leveling** (bounded, sized to burst) |
| Streaming between services | **Demand-driven** (Reactive Streams / gRPC streaming) |

Throttling pattern & queue-based load leveling are covered in [High availability patterns](../11-reliability-resiliency-security/01-high-availability-patterns.md) and [messaging patterns](../10-cloud-design-patterns/03-messaging-patterns.md).

## 8. Common pitfalls & anti-patterns

- ❌ **Unbounded queues** ("it's just a list") — they hide overload until OOM.
- ❌ **Queue as a fix for under-capacity.** It only delays the failure.
- ❌ **Blocking forever** on a full queue in a request thread → thread-pool exhaustion → whole service stalls.
- ❌ **Clients retrying immediately** on 503 → retry storm doubles load at the worst moment.
- ❌ **Shedding late** (after deserialising, authenticating, hitting the DB) — the shedding itself overloads you.
- ❌ **Shedding indiscriminately** — dropping health checks, payments, or the control plane first.
- ❌ **Autoscaling on CPU only** with a downstream that can't scale → scales into a bigger outage.
- ❌ **Back pressure that stops at an internal hop** (ingest tier blocks, but edge keeps accepting) → hidden buffers elsewhere (LB queues, kernel socket buffers).
- ❌ **Using timeouts longer than queue-wait budgets** → work executed after the client gave up ("zombie work"). Propagate deadlines.
- ❌ Watching depth only; also watch **age, utilisation, rejection rate**.

## 9. Interview question bank

| # | Question | Level | Where it shows up | What a strong answer covers |
|---|---|---|---|---|
| 1 | What is back pressure? | Beginner | Any async design | Slow consumer signals producer; bounded buffers; TCP analogy |
| 2 | What happens if a producer is faster than a consumer? | Beginner | Queue design | Unbounded growth, latency, OOM; options block/drop/reject/scale |
| 3 | Back pressure vs rate limiting vs load shedding? | Intermediate | Gateway design | Reactive (consumer-driven) vs proactive (policy) vs drop on overload; combine |
| 4 | How would you implement back pressure with Kafka? | Intermediate | Streaming | Pull model, lag, pause/resume, `max.poll.records`, producer `buffer.memory`, quotas, scale consumers up to partition count |
| 5 | Why is a bounded queue better than unbounded? | Beginner | Concept | Fail fast, bounded latency/memory, visible overload |
| 6 | How do you choose queue size? | Intermediate | Capacity | Little's law, latency budget, burst size, watermarks |
| 7 | Describe prioritised load shedding | Advanced | Netflix/Google style | Criticality labels, shed early, protect critical paths, signals used |
| 8 | Should the client retry on 503? | Intermediate | Reliability | `Retry-After`, backoff+jitter, retry budget, idempotency; don't amplify |
| 9 | How does autoscaling interact with back pressure? | Intermediate | Cloud ops | Lag in scaling, protect downstream, scale on queue age, limits |
| 10 | Explain Reactive Streams back pressure | Intermediate | JVM/Node interviews | `request(n)`, publisher never exceeds demand, strategies |
| 11 | System A calls B calls C; C slows down. What happens and what do you do? | Advanced | Cascading failure | Thread/connection exhaustion, timeouts, circuit breakers, bulkheads, shed at A, deadlines |
| 12 | How would you protect a DB from a worker fleet? | Advanced | Worker design | Concurrency cap/semaphore, connection pool limits, rate limiter, adaptive concurrency |
| 13 | Drop oldest vs drop newest? | Intermediate | Telemetry | Freshness vs fairness; use-case driven |
| 14 | What signals tell you overload is starting? | Intermediate | Monitoring | Queue age, utilisation/saturation, p99 vs p50 divergence, rejection %, event-loop lag |
| 15 | How do you do back pressure over HTTP? | Intermediate | API design | 429/503 + Retry-After, quotas, HTTP/2 flow control, idempotent retries |
| 16 | What is adaptive concurrency limiting? | Advanced | Senior | AIMD/gradient, latency as signal, finds capacity automatically |

## 10. Worked answers

### Q: A burst of events hits your ingestion service at 10× normal. Walk through how the system behaves and how you'd design it to survive.

**Model answer.**
1. **Quantify:** normal 5k events/s, burst 50k events/s for ~10 min; consumers/DB can sustain 8k/s. Excess = 42k/s × 600 s ≈ **25 M events** to absorb.
2. **Decide what loss is acceptable.** Billing events: no loss. Click analytics: sampling OK. This determines block vs drop.
3. **Edge:** gateway with per-tenant rate limits (token bucket), connection limits and **early 429s**. Priority classes: critical ingest is exempt; best-effort sheddable.
4. **Buffer:** write to **Kafka** (durable shock absorber) rather than directly to the DB. 25 M events × 1 KB = 25 GB — trivially buffered on disk with 24–72 h retention; producers use `acks=all` and bounded `buffer.memory` so *they* get back pressure if brokers fall behind.
5. **Consumers:** pull-based, bounded `max.poll.records`, bounded concurrency to the DB (pool + semaphore); autoscale on **consumer lag/age** up to partition count; never exceed what the DB can write (otherwise you move the bottleneck).
6. **Catch-up:** at 8k/s capacity and 5k/s normal input, spare 3k/s drains 25 M in ~2.3 hours — state this, and either accept it, or raise capacity (more partitions/consumers, batch writes) to hit the freshness SLO.
7. **Degrade:** if lag > SLO (say 15 min), shed sheddable topics (drop/sample), and surface "data delayed" on dashboards.
8. **Observability:** lag/age, rejection rate by class, consumer saturation, DB latency; alert on age burn rate.

**Follow-ups.** *"Why not just scale the DB?"* — Writes don't scale elastically; buffering decouples. *"What if Kafka itself is overloaded?"* — Broker quotas per client, producer back pressure, add brokers/partitions, drop sheddable producers. *"How do clients know to slow down?"* — 429 + `Retry-After`, SDK-level adaptive throttling.

### Q: Service A → B → C. C becomes slow (latency 50 ms → 5 s). Describe the cascade and the fixes.

**Model answer.**
- **Cascade:** B's threads/connections are held 5 s each; B's pool saturates; B's queue grows; B's latency to A rises; A's threads fill; clients time out and **retry**, multiplying load — an entire system down from one slow dependency.
- **Fixes, layered:**
  1. **Timeouts + deadline propagation** (client budget 1 s → B gives C ≤ 700 ms) so no zombie work.
  2. **Bulkheads:** separate pools per dependency so slow C doesn't starve B's other calls.
  3. **Circuit breaker** on B→C: after error/latency threshold, fail fast or serve fallback (cache, default) and probe periodically.
  4. **Bounded queues + concurrency limits** at B; **shed** excess with 503 immediately.
  5. **Retry discipline:** one layer retries, backoff+jitter, retry budget ≤10%.
  6. **Back pressure to the edge:** A returns 429/degraded page instead of waiting.
  7. **Async decoupling** where semantics allow (queue calls to C), turning latency spike into lag.
- **Measure:** per-dependency latency/saturation, thread pool utilisation, rejection and breaker state.

**Follow-ups.** *"Fail-fast vs fallback?"* — Fallback only if semantic correctness holds (recommendations yes; balance no). *"Breaker thresholds?"* — E.g. >50% failures over 20+ calls in 10 s, open 30 s, half-open with a few probes. See [resiliency patterns](../11-reliability-resiliency-security/02-resiliency-patterns.md).

### Q: How do you size a bounded queue and choose between blocking and rejecting?

**Model answer.** Start from the **latency budget** and service rate: max queue ≈ μ × (budget − service time). With μ = 400/s and a 500 ms budget with 100 ms service time, limit ≈ 400 × 0.4 = 160. Larger just stores work that will time out. Block if the producer is internal, lossless and can wait without holding scarce resources (e.g. a batch loader). Reject if the producer is a user/external client or holds a thread/connection — you return a fast error (429/503 with `Retry-After`) and let the client decide. Add watermarks (shed at 80%, resume at 50%) and prefer **queue-age-based** shedding (drop items older than the timeout when dequeued) — it self-tunes. Count and alert on rejections: a non-zero steady rate means capacity or limit is wrong.

**Follow-ups.** *"Where do rejected requests go?"* — Back to the client, or to a lower-priority durable queue if the work is deferrable. *"Why age instead of length?"* — Length doesn't consider service-rate changes; age directly measures user-visible delay.

## 11. Interviewer's perspective

- **Probing:** do you think about the *dynamics* of overload (queues, retries, cascades), not just steady-state capacity?
- 🟢 **Green flags:** bounded queues; explicit policy (block/drop/reject) per path; shedding at the edge; priorities; client backoff with jitter + retry budgets; pull-based consumers; autoscaling on lag with downstream caps; deadlines; metrics on age/saturation.
- 🔴 **Red flags:** "add more servers"; unbounded queue "to be safe"; infinite retries; no mention of the client side; shedding only after expensive processing; treating queue depth as a capacity solution.
- **Follow-up chain:** *Producer faster than consumer?* → *Bounded or not?* → *What do you do when full?* → *Who is told?* → *What do clients do next?* → *Autoscaling?* → *How do you know it's working?*

## 12. Cheat sheet

- **λ > μ ⇒ queue grows forever** — queues buy time, not capacity.
- **Bound everything:** queues, in-flight requests, retries, connection pools.
- When full: **block** (internal/lossless), **reject** (external, fast 429/503), **drop** (telemetry).
- **Shed early, shed by priority, shed on queue age/in-flight**, not just CPU.
- Back pressure must **propagate to the source** (edge/clients).
- **Pull-based** consumers (Kafka) get back pressure for free; push needs **prefetch + acks**.
- Clients: **backoff + jitter + retry budget**; honour `Retry-After`.
- Prefer **adaptive concurrency limits** over static magic numbers; autoscale **and** protect downstream.

## 13. Further reading

- [Google SRE Book — Handling Overload](https://sre.google/sre-book/handling-overload/) and [Addressing Cascading Failures](https://sre.google/sre-book/addressing-cascading-failures/)
- [Reactive Streams specification](https://www.reactive-streams.org/)
- [Stripe — Scaling your API with rate limiters](https://stripe.com/blog/rate-limiters)
- [Netflix Tech Blog — Performance Under Load (adaptive concurrency limits)](https://netflixtechblog.medium.com/performance-under-load-3e6fa9a60581)
- [AWS Builders' Library — Using load shedding to avoid overload](https://aws.amazon.com/builders-library/using-load-shedding-to-avoid-overload/)
- Related: [Message Queues](01-message-queues.md) · [Kafka](05-kafka-and-event-streaming.md) · [Retry Storm](../08-performance-antipatterns/02-compute-and-resource-antipatterns.md) · [Rate limiter case study](../13-case-studies/03-rate-limiter.md)
