# Latency vs Throughput

> **Roadmap node(s):** Latency vs Throughput · **Level:** Beginner → Intermediate · **Read time:** ~25 min
> **Prerequisites:** [Performance vs Scalability](03-performance-vs-scalability.md) · Next: [Back-of-envelope estimation](05-back-of-envelope-estimation.md)

## 1. TL;DR
- **Latency** = time for *one* operation (ms). **Throughput** = operations completed per unit time (req/s, MB/s). **Bandwidth** = the maximum data rate of a link (capacity), which bounds throughput.
- They are related but **not inverses**: pipelining/parallelism can raise throughput without lowering latency; batching raises throughput *and* latency.
- Aim for **maximal throughput with acceptable latency** — and measure latency with **percentiles (p50/p95/p99/p99.9)**, never just averages.
- **Little's Law:** `L = λ × W` (concurrency = arrival rate × latency). It sizes thread pools, connection pools and queues.
- **Tail latency amplifies with fan-out:** if a request calls 100 backends, the user's p50 is dominated by the backends' p99 (≈ 63% of requests see at least one 1%-slow call).
- Past ~70–80% utilisation, queueing makes latency explode non-linearly — leave headroom.

## 2. Why this matters in interviews
Every design has a latency budget ("page load < 300 ms") and a throughput target ("100K QPS"). Interviewers probe whether you can: separate the two, talk in percentiles, spot where batching/caching/async trade one for the other, and use Little's Law or queueing intuition to size pools. Appears in: [news feed](../13-case-studies/10-news-feed-twitter.md) (p99 timeline), [Kafka](../07-asynchronism/05-kafka-and-event-streaming.md) (batching for throughput), [CDN/caching](../06-caching/01-caching-fundamentals-and-layers.md) (cut latency), [load balancers](../04-load-balancing-and-app-layer/01-load-balancers.md), [metrics systems](../13-case-studies/26-metrics-logging-monitoring-system.md).

## 3. Core concepts (from first principles)

### 3.1 Definitions

| Term | Meaning | Unit | Question it answers |
|---|---|---|---|
| **Latency** | Time from request start to response (or to first byte) | ms | "How long does one user wait?" |
| **Response time** | Latency as the *client* sees it: queueing + service + network | ms | Same, end-to-end |
| **Service time** | Time actually spent processing (excluding wait) | ms | "How fast is the worker?" |
| **Throughput** | Completed operations per second | req/s, TPS, MB/s | "How much work gets done?" |
| **Bandwidth** | Theoretical max transfer rate of a channel | Mbps / Gbps | "How fat is the pipe?" |
| **Goodput** | Useful throughput (excluding retries/overhead) | req/s | "How much *useful* work?" |
| **Concurrency** | Number of in-flight requests | count | "How many at once?" |

> **Analogy — a highway.** *Latency* is how long one car takes from A to B (distance ÷ speed). *Bandwidth* is the number of lanes × speed limit. *Throughput* is cars/hour that actually arrive. Adding lanes raises throughput but doesn't make any single car faster; a faster speed limit improves both; a traffic jam (queueing) hurts both.

Also: **latency is bounded below by physics.** Light in fibre travels ~200,000 km/s (≈ 2/3 c) → ~5 µs/km one-way. NY↔London (~5,600 km) has a *minimum* ≈ 28 ms one-way, ~56 ms RTT; real-world RTT is ~70–80 ms. No amount of code removes this — only moving data closer ([CDN](../03-networking-dns-cdn/02-content-delivery-networks.md), regions).

### 3.2 Latency ≠ 1/throughput
For a *single sequential* worker: throughput = 1 / latency (100 ms per request → 10 req/s). But with **parallelism** or **pipelining**:
- 20 workers, 100 ms each → throughput 200 req/s, latency still 100 ms.
- A 5-stage pipeline where each stage takes 20 ms: latency = 100 ms but throughput = 1 request per 20 ms = 50 req/s (not 10).

### 3.3 Percentiles, not averages
The **average (mean)** hides the pain: 99 requests at 10 ms and 1 at 5,000 ms → mean ≈ 60 ms (looks OK) but 1% of users wait 5 s.

| Metric | Meaning |
|---|---|
| **p50 (median)** | Half of requests are faster than this — "typical" |
| **p95** | 1 in 20 slower than this |
| **p99** | 1 in 100 slower — a common SLO target |
| **p99.9 / p99.99** | "Tail"; matters for high fan-out and high-value users |
| **max** | Outliers — noisy, but useful for debugging |

Important rules:
- **Never average percentiles** across hosts or time windows — aggregate the underlying histograms (HdrHistogram, DDSketch, t-digest, Prometheus histogram buckets).
- **Heavy users tend to see the tail** — those with the most data/requests (often your best customers) hit slow paths more often.
- **Coordinated omission:** load-testing tools that wait for a response before sending the next request under-report tail latency during stalls; use open-loop generators (wrk2, k6 arrival-rate executors).

### 3.4 Bandwidth–delay product (BDP)
Data "in flight" needed to fill a pipe = **bandwidth × RTT**. A 1 Gbps link with 100 ms RTT → 125 MB/s × 0.1 s = **12.5 MB** must be in flight; TCP windows smaller than that cap throughput regardless of bandwidth. This is why long-distance transfers are slow with default settings and why [HTTP/3 / QUIC](../03-networking-dns-cdn/03-http-tcp-udp.md) and tuned windows help.

### 3.5 Little's Law

```
L = λ × W
L = average number in system (concurrency / in-flight requests)
λ = average arrival rate (= throughput in steady state)
W = average time in system (latency)
```
Holds for *any* stable system regardless of distribution — remarkably general (proved by John Little, 1961).

Use it to:
- **Size thread/connection pools:** 2,000 req/s × 0.05 s = **100** concurrent requests → you need ≥100 threads (or async slots).
- **Size queues:** if 5,000 msg/s and consumers take 20 ms each → L = 100 messages in processing.
- **Derive latency from observables:** 400 requests in flight and 8,000 req/s → W = 50 ms.
- **Explain "latency increase → resource exhaustion":** if W rises from 50 ms to 500 ms at constant λ = 2,000/s, concurrency jumps from 100 to **1,000** — thread pools and DB connection pools run out, which increases latency further → a **death spiral**.

### 3.6 Queueing and utilisation — why headroom
For a simple M/M/1 queue (random arrivals, one server), mean time in system is `W = S / (1 − ρ)` where S = service time and ρ = utilisation.

| Utilisation ρ | Latency multiplier 1/(1−ρ) |
|---|---|
| 50% | 2× |
| 70% | 3.3× |
| 80% | 5× |
| 90% | 10× |
| 95% | 20× |
| 99% | 100× |

So "the CPU is only 90% busy" can already mean 10× service time at the mean — and worse at p99. Typical target: **keep sustained utilisation at 50–70%** for latency-sensitive tiers.

### 3.7 Tail latency at scale (fan-out)
If one request fans out to *N* backends in parallel and waits for all, the probability that **all** respond faster than their p99 is 0.99^N:

| Fan-out N | P(at least one backend is in its slowest 1%) |
|---|---|
| 1 | 1% |
| 10 | 9.6% |
| 100 | 63.4% |
| 1000 | 99.996% |

So the *user-visible* median approaches the backend p99. Mitigations (from Dean & Barroso, "The Tail at Scale"): **hedged requests** (send a duplicate after p95 timeout), **tied requests**, **micro-partitioning**, **selective replication**, **good-enough responses** (return partial results), **timeouts + load shedding**.

## 4. How it works

### 4.1 Where latency comes from (one web request)

```mermaid
sequenceDiagram
    participant U as User
    participant D as DNS
    participant E as CDN/Edge
    participant L as Load Balancer
    participant A as App Server
    participant C as Cache
    participant B as Database
    U->>D: Resolve name (~20-100 ms cold, cached ~0)
    U->>E: TCP + TLS handshake (1-2 RTT)
    E->>L: Cache miss -> origin (RTT)
    L->>A: Forward (~0.5 ms in same AZ)
    A->>C: GET (~0.5 ms)
    C-->>A: miss
    A->>B: Query (1-10 ms)
    B-->>A: rows
    A-->>U: Response (serialisation + network)
```

Latency budget (example, target p95 = 300 ms): DNS+TLS 60 ms · edge/network 80 ms · LB+app 20 ms · cache 2 ms · DB 30 ms · serialisation/render 50 ms · slack 58 ms. Budget each hop; whichever hop blows its budget is the first thing to fix.

### 4.2 The trade-off knobs

| Technique | Latency effect | Throughput effect | Notes |
|---|---|---|---|
| **Caching** | ⬇ big | ⬆ (less backend load) | Wins both; costs staleness |
| **CDN / edge** | ⬇ | ⬆ origin offload | Physics-bound win |
| **Parallelism / more workers** | — (same) | ⬆ | Until shared bottleneck |
| **Batching** (Kafka linger, DB bulk insert) | ⬆ (waits to fill batch) | ⬆⬆ | Tune `linger.ms`, batch size |
| **Async / queue** | ⬆ end-to-end, ⬇ perceived | ⬆ smoothing | User gets "accepted" fast |
| **Compression** | ⬆ CPU time, ⬇ transfer time | ⬆ per-link | Good when network-bound |
| **Connection reuse / HTTP/2 multiplexing** | ⬇ | ⬆ | Avoid handshake per request |
| **Replication (reads)** | ⬇ (nearer replica) | ⬆ | Staleness |
| **Sync replication / strong consistency** | ⬆ | ⬇ | Safety costs time |
| **Retries** | ⬆ tail | ⬇ goodput under overload | Retry storms ([antipatterns](../08-performance-antipatterns/02-compute-and-resource-antipatterns.md)) |

### 4.3 Latency vs throughput curve ("the knee")

```
latency
  |                                   /
  |                                  /
  |                                 /
  |                              _.-'
  |__________________________..-'          <- the knee: past here latency explodes
  +------------------------------------> offered load (throughput)
                              ^ saturation
```
Under open-loop overload, throughput plateaus at capacity while latency (queue wait) grows unbounded — unless you **shed load** or apply **back-pressure** ([back pressure](../07-asynchronism/03-back-pressure.md)).

### 4.4 Batching mechanics (why throughput wins)
Fixed overhead per call (network round trip, fsync, header) is amortised: if each DB insert costs 1 ms overhead + 0.01 ms data, 1,000 single inserts = ~1,010 ms; one bulk insert of 1,000 rows ≈ 1 + 10 = ~11 ms → ~90× throughput. The latency for the *first* row in the batch increases by the batching delay, so cap by size **or** time (`linger.ms`).

## 5. Real-world examples
- **Kafka producers** trade latency for throughput with `linger.ms` and `batch.size` (batching + compression) — default settings favour low latency; throughput tuning adds a few ms. See [Kafka](../07-asynchronism/05-kafka-and-event-streaming.md).
- **Google/Amazon latency studies:** Google reported that adding ~400 ms to search latency reduced searches/user (cited in Google's talks); Amazon cited ~100 ms ≈ 1% sales (Greg Linden, 2006). Treat as widely quoted directional evidence, not exact constants.
- **Jeff Dean's "The Tail at Scale"** ([CACM 2013](https://research.google/pubs/the-tail-at-scale/)) — hedged requests and tied requests in Google's search/BigTable.
- **Netflix** uses edge caches (Open Connect) inside ISPs to cut latency and offload throughput from the origin; adaptive bitrate chooses quality by *throughput* while keeping startup *latency* low. See [video streaming](../13-case-studies/13-video-streaming-youtube-netflix.md).
- **High-frequency trading** is the extreme latency-first domain (microseconds, kernel bypass); **big-data batch (Hadoop/Spark)** is throughput-first (minutes-to-hours latency is fine).
- **Cloudflare/Fastly CDNs:** anycast + caching reduces RTT by serving near the user.

## 6. Hands-on example

### 6.1 Percentiles vs mean (runnable)
```python
import random, statistics

random.seed(7)
# 98% fast requests ~N(20ms), 2% slow (GC pause / cold cache) ~ 1500 ms
lat = [max(1, random.gauss(20, 5)) for _ in range(9800)] + [random.gauss(1500, 200) for _ in range(200)]
lat.sort()
q = lambda p: lat[int(p/100 * len(lat)) - 1]
print(f"mean={statistics.mean(lat):.0f}ms p50={q(50):.0f} p95={q(95):.0f} p99={q(99):.0f} p99.9={q(99.9):.0f}")
# mean ~ 50ms looks fine; p99 ~ 1.4s shows that 2% of users have a terrible time
```

### 6.2 Little's Law pool sizing
```python
def pool_size(rps: float, latency_s: float, headroom: float = 1.5) -> int:
    return int(rps * latency_s * headroom + 0.999)

print(pool_size(2000, 0.050))   # normal: 2000 rps * 50ms * 1.5 = 150 slots
print(pool_size(2000, 0.500))   # DB slows 10x -> 1500 slots needed => pool exhausted, queueing, death spiral
```

### 6.3 Bandwidth / transfer-time arithmetic
- 1 GB over 1 Gbps (= 125 MB/s, ignoring overhead): 8 s. Over 100 Mbps: 80 s.
- 4 MB image served 1,000 times/s needs 4 GB/s = **32 Gbps** egress — that's why images go through a CDN and are resized/compressed (WebP/AVIF).
- 1080p video at ~5 Mbps × 1M concurrent viewers = **5 Tbps** — only possible via distributed edge caches.

### 6.4 Fan-out tail math
```python
for n in (1, 10, 100, 1000):
    print(n, f"{1 - 0.99**n:.3%}")   # chance a request touches at least one slow (p99) backend
```

## 7. Trade-offs & decision guide

| Workload | Optimise for | Tactics |
|---|---|---|
| Interactive UI/API (search, feed, checkout) | **Latency (p95/p99)** | Cache, CDN, indexes, small payloads, parallel fan-out w/ timeouts, hedging |
| Bulk ingestion, ETL, log pipelines, analytics | **Throughput** | Batching, compression, columnar formats, partitioned parallelism |
| Stream processing | **Both with bounds** | Micro-batches (ms–s), partition parallelism, back-pressure |
| Payments | Correctness > latency > throughput | Sync replication, idempotency, accept higher latency |
| Video delivery | Startup latency + sustained throughput | CDN, adaptive bitrate, prefetch |
| Real-time games / trading | Ultra-low latency | Edge/colocation, UDP, in-memory, avoid GC |

**Decision rule:** set the **latency SLO first** (p99 target), then maximise throughput subject to it — not the other way round.

## 8. Common pitfalls & anti-patterns
- ❌ **Reporting averages** (or averaging p99s across servers).
- ❌ **Optimising throughput at the expense of an unstated latency SLO** (e.g., huge batches).
- ❌ **Ignoring queueing:** running at 90%+ CPU "to save money" then wondering about p99.
- ❌ **Unbounded queues** that convert overload into infinite latency instead of fast failure.
- ❌ **Retry without backoff/jitter** → retries multiply load → goodput collapses.
- ❌ **Sync calls to many backends serially** (latency adds) when parallel + timeout would do.
- ❌ **Testing with closed-loop load generators** → coordinated omission hides tails.
- ❌ **Confusing bandwidth with throughput** — a 10 Gbps NIC doesn't guarantee 10 Gbps application throughput (RTT, TCP window, CPU, disk).
- ⚠️ **Timeout > upstream's timeout:** inner timeouts must be shorter than outer ones, otherwise work continues for already-abandoned requests.

## 9. Interview question bank

| # | Question | Level | Where it shows up | What a strong answer covers |
|---|---|---|---|---|
| 1 | Define latency and throughput. Are they inverses? | Beginner | Fundamentals | Definitions; parallelism/pipelining break the inverse relation |
| 2 | Difference between bandwidth and throughput? | Beginner | Networking | Capacity vs achieved; overhead, RTT, window, goodput |
| 3 | Why use p99 instead of average latency? | Beginner | Metrics/SLOs | Skew, tail, user experience; never average percentiles |
| 4 | Explain Little's Law and give a use. | Intermediate | Capacity planning | L = λW; pool sizing; death-spiral explanation |
| 5 | Name techniques to reduce latency. | Beginner | Any design | Cache, CDN, indexes, locality, fewer hops, async, compression |
| 6 | Name techniques to increase throughput. | Beginner | Any design | Horizontal scale, batching, parallelism, queues, partitioning |
| 7 | When does batching hurt? | Intermediate | Kafka/DB design | Added wait, tail latency; cap by size and time |
| 8 | Why does latency spike when utilisation approaches 100%? | Intermediate | Queueing | 1/(1−ρ), M/M/1 intuition; headroom 60–70% |
| 9 | A request fans out to 50 services. How do you control tail latency? | Advanced | Microservices/search | Timeouts, hedged requests, partial results, load shedding, caching |
| 10 | How would you measure latency in production? | Intermediate | Observability | Histograms, per-endpoint percentiles, tracing, RED metrics |
| 11 | Your p50 is fine but p99 is 10× worse. Where do you look? | Advanced | Debugging | GC, cold caches, lock contention, noisy neighbour, retries, slow replicas, hot keys |
| 12 | Throughput is capped at 5K RPS but CPU is idle. Why? | Advanced | Perf debugging | Blocking I/O, pool exhaustion, lock, downstream limit, single-thread, network |
| 13 | How does a CDN affect latency vs throughput? | Intermediate | CDN topic | Shorter RTT + origin offload |
| 14 | How do you size a connection pool? | Intermediate | Backend tuning | Little's Law + DB max connections; too-large pool hurts DB |
| 15 | Trade-off between sync vs async processing for an upload? | Intermediate | Media/ETL | Fast ack vs end-to-end latency; queue + status polling/webhook |
| 16 | What's the minimum latency NY↔London and why can't we beat it? | Intermediate | Geo design | Speed of light in fibre; RTT; regions/CDN as the fix |
| 17 | What is coordinated omission? | Advanced | Load testing | Closed-loop generator hides stalls; use open-loop arrival rate |
| 18 | How do back-pressure and load shedding relate to latency? | Advanced | Overload handling | Bounded queues, reject early, protect p99 for admitted work |

## 10. Worked answers

### Q: Your service's p50 is 40 ms but p99 is 900 ms. How do you investigate and fix it?

**Model answer.** A big gap means a *minority* of requests take a different (slow) path. Investigate systematically:
1. **Slice the data:** p99 by endpoint, by host/AZ, by customer/tenant, by payload size, by time. A single bad host or shard? A specific query?
2. **Correlate with events:** GC pauses (JVM/Go), cache misses/stampede, DB lock waits, autoscaling cold starts, deploys, cron jobs, replication lag, compaction.
3. **Trace slow requests** (distributed tracing, exemplars) to see the dominant span.
4. **Check queueing/saturation:** is a pool at its limit at the same moments? ([USE method](../09-monitoring/03-instrumentation-visualization-alerts.md)).
5. **Check fan-out:** with 20 parallel backend calls, p99 of backends becomes p50-ish of you.
Fixes by cause: tune/replace GC, pre-warm caches + request coalescing; add indexes/read replicas; per-call timeouts + **hedged requests**; remove slow node via health checks/outlier detection; move cron/compaction off peak; bulkheads so a slow dependency can't consume all threads ([resiliency](../11-reliability-resiliency-security/02-resiliency-patterns.md)).

**Follow-ups.**
- *Would adding servers help?* Only if saturation is the cause; for GC/lock/slow-dependency causes it won't.
- *What SLO would you set?* e.g., 99% < 250 ms with an error budget; alert on burn rate, not on a single threshold.

### Q: Throughput is stuck at 5,000 RPS but CPU is only 30%. Why, and how do you diagnose?

**Model answer.** Idle CPU with capped throughput means we are **waiting**, not computing. Candidates:
- **Thread/connection-pool exhaustion:** by Little's Law, if each request holds a DB connection for 40 ms and the pool has 200 connections → max 200 / 0.04 = **5,000 RPS** exactly. That matches! Either raise the pool (check DB max_connections), shorten hold time (indexes, avoid holding connections during external calls), or move to async I/O.
- **Downstream rate limit** or a slow dependency (third-party API with 100-concurrency cap).
- **Lock contention** / single-threaded section (global mutex, Node event-loop blocked, Python GIL).
- **Network:** NIC/bandwidth, conntrack table, ephemeral port exhaustion, TCP window limits.
- **Disk/IO wait:** synchronous logging, fsync-per-write.
Diagnose: look at pool metrics (in-use vs max, wait time), thread dumps/flame graphs (off-CPU profiling), `iostat`, `ss -s`, downstream latency metrics. Confirm with a controlled load test while varying the suspected limit (e.g. pool 200→400 and see if the cap moves to 10K).

**Follow-ups.**
- *Is a bigger pool always good?* No — too many connections overwhelms the DB (context switching, memory); use a pooler (PgBouncer) and size to DB cores (rule of thumb: connections ≈ 2–4 × cores for OLTP; benchmark).
- *How do you protect the DB?* Bounded queues, timeouts, circuit breakers, load shedding.

### Q: A request fans out to 50 services in parallel. How do you control tail latency?

**Model answer.**
- **Quantify the problem:** if each service has p99 = 100 ms and p50 = 10 ms, then `P(at least one slow among 50) = 1 − 0.99⁵⁰ ≈ 39.5%` — nearly 4 in 10 user requests include a ≥100 ms call.
- **Mitigations:**
  1. **Strict per-call timeouts + overall deadline propagation** (e.g. 150 ms budget).
  2. **Hedged requests:** if no reply by the p95 (~30 ms), send to a replica; take the first reply; cancel the other. Adds ~5% extra load for big p99 gains.
  3. **Partial/"good-enough" responses:** return what you have; degrade non-critical sections (recommendations) gracefully.
  4. **Reduce fan-out:** aggregate/denormalise (materialised views, [gateway aggregation](../10-cloud-design-patterns/01-design-and-implementation-patterns.md)), cache.
  5. **Bulkheads + circuit breakers** to isolate slow dependencies.
  6. **Improve backend tails:** eliminate GC pauses, avoid background compaction at peak, replicate hot data.
- **Observability:** per-dependency percentile histograms, tracing, and hedge/timeout rates.

**Follow-ups.**
- *What are the risks of hedging?* Extra load (can worsen overload) → limit hedge rate (≤ ~5%) and make calls idempotent.
- *What's a "deadline propagation"?* Pass the remaining time budget to downstream calls so they abandon work the caller has already given up on (gRPC deadlines).

### Q: Use Little's Law to explain why a slow database can take down a healthy application tier.

**Model answer.** Suppose the app serves λ = 2,000 req/s, each request makes one DB call; normal DB latency 5 ms, app total 50 ms → concurrency L = 2,000 × 0.05 = **100 in-flight requests**; the thread/connection pool is sized to 200. Now the DB degrades to 500 ms (lock contention): total W ≈ 545 ms → L = 2,000 × 0.545 ≈ **1,090** needed concurrent requests, but the pool has 200. Requests queue; queue wait adds to W, which increases L further; clients time out and retry, **raising λ**. Threads fill, health checks fail, LB removes instances, remaining instances take more load → cascading failure.
Prevention: timeouts shorter than the caller's, **bulkhead** per dependency, **circuit breaker** (fail fast when DB is sick), **bounded queues + load shedding**, retry budgets with jitter, cache fallbacks ([resiliency patterns](../11-reliability-resiliency-security/02-resiliency-patterns.md)).

**Follow-ups.**
- *How would you spot this early?* Alert on pool wait time/saturation and on dependency p99, not just CPU.
- *What about async frameworks?* Same law — in-flight requests still consume memory/sockets; async only raises the concurrency ceiling.

## 11. Interviewer's perspective
- **What they probe:** do you think in distributions (percentiles) and queues, and can you connect metrics to design decisions?
- 🟢 **Green flags:** states SLOs as percentiles; budgets latency per hop; uses Little's Law/utilisation headroom; knows batching trades latency for throughput; mentions hedging/timeouts/load shedding for tails; knows to look at histograms not means.
- 🔴 **Red flags:** "we'll make it fast" with no numbers; averages only; thinks more servers fixes tail latency; unbounded queues/retries; confuses bandwidth with throughput; can't reason about why latency explodes under load.
- **Typical follow-up chain:** "What's your p99 target?" → "Where does the time go?" → "What happens at 2× load?" → "How do you protect latency during overload?" → "How would you test that?"

## 12. Cheat sheet
- Latency = time per op; throughput = ops per time; bandwidth = capacity.
- Parallelism ↑ throughput only; caching/CDN ↓ latency *and* ↑ throughput; batching ↑ throughput, ↑ latency.
- Use **p50/p95/p99** from histograms; never average percentiles.
- **Little:** L = λW. Pool size ≈ RPS × latency (+ headroom).
- Latency ≈ S/(1−ρ): keep utilisation ≤ ~70%.
- Fan-out N: P(hit tail) = 1 − 0.99ᴺ.
- BDP = bandwidth × RTT; light in fibre ≈ 5 µs/km.
- Overload → bound queues, shed load, fail fast.

## 13. Further reading
- [System Design Primer – Latency vs throughput](https://github.com/donnemartin/system-design-primer#latency-vs-throughput)
- Dean & Barroso, [The Tail at Scale](https://research.google/pubs/the-tail-at-scale/) (CACM 2013)
- [Latency Numbers Every Programmer Should Know](https://gist.github.com/jboner/2841832) — also see [estimation](05-back-of-envelope-estimation.md)
- Gil Tene, "How NOT to Measure Latency" (talk on coordinated omission/HdrHistogram).
- Brendan Gregg, [The USE Method](https://www.brendangregg.com/usemethod.html)
- Kleppmann, *Designing Data-Intensive Applications*, ch. 1 "Describing Performance".
- Related: [Back pressure](../07-asynchronism/03-back-pressure.md) · [Caching](../06-caching/01-caching-fundamentals-and-layers.md) · [Monitoring & alerts](../09-monitoring/03-instrumentation-visualization-alerts.md)
