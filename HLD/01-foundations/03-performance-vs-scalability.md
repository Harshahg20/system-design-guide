# Performance vs Scalability

> **Roadmap node(s):** Performance vs Scalability · **Level:** Beginner → Intermediate · **Read time:** ~25 min
> **Prerequisites:** [What is System Design?](01-what-is-system-design.md) · Next: [Latency vs Throughput](04-latency-vs-throughput.md)

## 1. TL;DR
- **Performance problem:** the system is slow *for a single user* (even with no load).
- **Scalability problem:** the system is fast for one user but slow *under heavy load*.
- Scalability = the ability to **keep performance (and cost-per-request) acceptable as load grows by adding resources**. A system that needs 10× servers for 10× load is *linearly scalable*; one that needs 100× is poorly scalable.
- **Vertical scaling** (bigger machine) is simple but has a ceiling and is a SPOF; **horizontal scaling** (more machines) is near-unbounded but needs **stateless** services, partitioned data and coordination.
- The **Scale Cube** (AKF) gives three axes: **X** = clone behind a load balancer, **Y** = split by function/service, **Z** = split data by key (sharding).
- Scaling limits come from the **serial fraction** (Amdahl's Law), **coordination/contention** (Universal Scalability Law) and **shared state** (DB, locks, hot keys).

## 2. Why this matters in interviews
"How would you scale this?" is the most common follow-up in every HLD interview. Interviewers want you to diagnose *which kind* of problem you have (slow vs. doesn't scale), then pick the cheapest effective lever, and be able to explain why statelessness is the gateway to horizontal scale. It underpins [load balancing](../04-load-balancing-and-app-layer/01-load-balancers.md), [horizontal scaling](../04-load-balancing-and-app-layer/03-horizontal-scaling.md), [sharding](../05-databases/04-sharding-and-partitioning.md) and [caching](../06-caching/01-caching-fundamentals-and-layers.md). Implied by nearly every case study, e.g. [News Feed](../13-case-studies/10-news-feed-twitter.md), [Chat](../13-case-studies/11-chat-system-whatsapp.md).

## 3. Core concepts (from first principles)

### 3.1 Performance vs scalability — the crisp distinction
A framing popularised by the System Design Primer (paraphrased):

| Symptom | Diagnosis | Typical fixes |
|---|---|---|
| Slow for **one** user, idle system | **Performance** problem | Better algorithm/index, remove N+1, cache, faster storage, fewer network hops, CDN |
| Fast for one user, slow with **many** users | **Scalability** problem | Add instances behind LB, partition data, queue work, remove shared bottleneck |

> **Analogy — a restaurant.** A slow chef makes every dish take 40 minutes even with one customer (*performance*). A great chef whose kitchen has one stove collapses on Saturday night (*scalability*). Fixing the first means a better recipe or technique; fixing the second means more stoves, more cooks, and splitting stations — and if there's one shared cash register, it becomes the new bottleneck.

### 3.2 Scalability dimensions
Load can grow along several axes; name which one you mean:
- **Load scalability:** more requests/sec.
- **Data scalability:** more bytes stored/scanned.
- **Geographic scalability:** users in more regions (latency!).
- **Organisational/administrative scalability:** more teams deploying independently.

### 3.3 Vertical vs horizontal scaling

| | **Vertical (scale up)** | **Horizontal (scale out)** |
|---|---|---|
| What | Bigger CPU/RAM/disk on one node | More nodes |
| Complexity | Very low (no code change) | Higher (LB, stateless design, partitioning, consensus) |
| Ceiling | Hardware limit (e.g. few TB RAM, ~hundreds of cores), cost grows super-linearly | Practically very high |
| Failure | One node = SPOF; reboot = downtime | Survives node loss if redundant |
| Latency | In-process/local — fastest | Network hops add latency |
| Cost curve | Convex (top-end machines are disproportionately expensive) | Roughly linear on commodity hardware |
| Typical use | Relational primary DB, early-stage systems | Web/app tier, caches, NoSQL, queues |

💡 **Real engineers do both:** scale a database vertically *until it hurts*, then add replicas/shards. Stack Overflow famously served huge traffic with a handful of beefy SQL Server machines — vertical scaling is not shameful.

### 3.4 Stateless vs stateful services
- A **stateless** service keeps no per-client data between requests; any instance can serve any request. State lives in clients (JWT, cookies), caches (Redis) or databases.
- A **stateful** service holds data/sessions in memory or local disk; requests must reach the right node or the state must be replicated.

Why it matters: **stateless = trivially horizontally scalable and replaceable** (kill any instance, autoscale freely). Stateful components (databases, caches, WebSocket gateways) need *partitioning, replication, and rebalancing*.

```mermaid
flowchart LR
    subgraph Stateless
      C1["Client"] --> LB1["LB (any instance)"]
      LB1 --> S1["App 1"]
      LB1 --> S2["App 2"]
      S1 --> RS[("Redis sessions")]
      S2 --> RS
    end
    subgraph Stateful_sticky
      C2["Client"] --> LB2["LB (sticky by session)"]
      LB2 --> T1["App 1 + in-memory session"]
      LB2 --> T2["App 2 + in-memory session"]
    end
```

Sticky sessions work but make scale-in/failure lossy and load uneven.

### 3.5 The Scale Cube (AKF)
Popularised by Abbott & Fisher in *The Art of Scalability*:

| Axis | Technique | Example | Limits |
|---|---|---|---|
| **X** | Horizontal duplication — N identical clones behind an LB | 20 identical API servers | DB/shared state becomes bottleneck; doesn't help data size |
| **Y** | Functional decomposition — split by service/domain | Separate Search, Checkout, Catalog services | Org/ops overhead, distributed transactions |
| **Z** | Data partitioning — each node owns a slice (by user/key/region) | Shard users by `hash(user_id) % N` | Cross-shard queries, resharding, hot shards |

```mermaid
flowchart TB
    subgraph X["X-axis: clones"]
      X1["Svc A"]
      X2["Svc A"]
      X3["Svc A"]
    end
    subgraph Y["Y-axis: functions"]
      Y1["Catalog"]
      Y2["Cart"]
      Y3["Payments"]
    end
    subgraph Z["Z-axis: data shards"]
      Z1["Users A-H"]
      Z2["Users I-P"]
      Z3["Users Q-Z"]
    end
```

Typical evolution order: **X first** (cheap), then **Z** for data/write scale, **Y** when teams/domains demand it.

### 3.6 Why scaling is not free — laws of diminishing returns
- **Amdahl's Law:** if fraction *p* of the work is parallelisable, max speed-up with *N* workers is `S(N) = 1 / ((1 − p) + p/N)`. With p = 0.95 the ceiling is 20× no matter how many nodes you add.
- **Universal Scalability Law (Gunther):** adds a **coherence/crosstalk** penalty: `C(N) = N / (1 + α(N−1) + βN(N−1))`. Throughput can *decrease* beyond some N because nodes spend time coordinating (locks, cache coherency, consensus).
- **Shared-nothing** designs (each node owns its data, no shared locks) avoid both penalties — this is why sharding and partitioned logs (Kafka) scale so well.

## 4. How it works

### 4.1 Diagnosing: "is it performance or scalability?"

```mermaid
flowchart TD
    A["Users report slowness"] --> B{"Slow with a single request on an idle system?"}
    B -- "Yes" --> P["Performance problem: profile, fix algorithm, query, I/O, hops"]
    B -- "No, only under load" --> C{"Which resource saturates first?"}
    C -- "App CPU" --> X["Scale X: add app instances"]
    C -- "DB reads" --> R["Cache, read replicas, indexes"]
    C -- "DB writes / data size" --> Z["Partition / shard, batch, async queue"]
    C -- "Lock / hot key" --> H["Remove contention: shard the key, local caches, CRDTs/counters"]
```

### 4.2 Typical scaling ladder for the data tier (cheapest first)
1. **Query/index tuning** ([SQL tuning](../05-databases/06-sql-tuning-and-indexing.md)) — often 10–1000× for free.
2. **Connection pooling, caching** ([caching](../06-caching/01-caching-fundamentals-and-layers.md)).
3. **Vertical scale** the primary.
4. **Read replicas** ([replication](../05-databases/03-replication.md)).
5. **Async writes via queue** ([message queues](../07-asynchronism/01-message-queues.md)).
6. **Partition/shard** ([sharding](../05-databases/04-sharding-and-partitioning.md)).
7. **Re-architect storage** (different DB per workload, [federation](../05-databases/05-federation-and-denormalization.md)).

### 4.3 Making a service stateless — checklist
| State | Move it to |
|---|---|
| Login session | Signed token (JWT) or Redis |
| User uploads | Object storage (S3/GCS), not local disk |
| In-memory cache that must be consistent | Distributed cache (Redis) |
| Background jobs | Queue + workers |
| Config | External config store ([patterns](../10-cloud-design-patterns/01-design-and-implementation-patterns.md)) |
| Scheduled cron on one box | Leader election / distributed scheduler |

### 4.4 Autoscaling mechanics (brief)
Metric (CPU %, RPS/instance, queue depth) → policy (target tracking, step) → add/remove instances with warm-up + cool-down. Prefer **queue depth** or **RPS-per-instance** for IO-bound services since CPU can lag. Details in [horizontal scaling](../04-load-balancing-and-app-layer/03-horizontal-scaling.md).

## 5. Real-world examples
- **Stack Overflow:** has publicly described running one of the world's busiest sites on a small number of well-provisioned servers (SQL Server primary, Redis, web tier) — a case for scaling *up* and caching heavily before scaling out. ([Stack Overflow architecture write-ups by Nick Craver](https://nickcraver.com/blog/2016/02/17/stack-overflow-the-architecture-2016-edition/)).
- **Twitter:** moved from a monolith to services (Y axis) and partitioned data stores (Z axis); timeline caches in Redis scaled reads. See [news feed](../13-case-studies/10-news-feed-twitter.md).
- **Netflix:** horizontally scaled stateless microservices on AWS with autoscaling; stateful stores (Cassandra) partitioned by key — a textbook X+Y+Z combination.
- **WhatsApp:** famously handled millions of concurrent connections per server on Erlang with a tiny engineering team — an example of *per-node efficiency* (performance) multiplying with horizontal scale. See [chat case study](../13-case-studies/11-chat-system-whatsapp.md).
- **Amazon:** the oft-quoted insight that 100 ms extra latency measurably reduces sales (cited from Greg Linden's talk; treat precise numbers as approximate) shows why *performance* is a business metric, not just an engineering one.

## 6. Hands-on example — numbers

### 6.1 How many servers do I need? (X-axis sizing)
Requirement: 50,000 requests/sec peak. One app instance handles ~1,000 RPS at p95 < 100 ms (measured).
- Naïve: 50,000 / 1,000 = **50 instances**.
- Headroom: run at ≤ 60–70% utilisation → 50 / 0.65 ≈ **77 instances**.
- N+1/AZ failure: spread across 3 AZs and survive one AZ loss → remaining 2 AZs must carry 100% → each AZ sized for 50% of load at 65% utilisation → total = 77 × 3/2 ≈ **116 instances**.
This is how "just add servers" becomes a real budget conversation.

### 6.2 Amdahl's Law, computed
```python
def amdahl(p: float, n: int) -> float:
    """Max speed-up with parallel fraction p on n workers."""
    return 1.0 / ((1 - p) + p / n)

for p in (0.5, 0.9, 0.95, 0.99):
    print(f"p={p:.2f}", [round(amdahl(p, n), 1) for n in (2, 8, 64, 1024)], "limit:", round(1/(1-p), 1))
# p=0.50 [1.3, 1.8, 2.0, 2.0]   limit: 2.0
# p=0.90 [1.8, 4.7, 8.8, 9.9]   limit: 10.0
# p=0.95 [1.9, 5.9, 15.4, 19.6] limit: 20.0
# p=0.99 [2.0, 7.5, 39.3, 91.2] limit: 100.0
```
Takeaway: shaving the *serial* part (a global lock, a single DB writer, a single leader) matters more than adding the 1,000th node.

### 6.3 USL intuition
```python
def usl(n, alpha=0.05, beta=0.001):   # alpha=contention, beta=coherency
    return n / (1 + alpha*(n-1) + beta*n*(n-1))
print([round(usl(n),1) for n in (1, 8, 16, 32, 64, 128)])
# throughput rises, peaks around n≈31, then *declines*
```

### 6.4 Vertical vs horizontal cost sketch
| Option | Capacity | Illustrative monthly cost* |
|---|---|---|
| 1 × 64 vCPU / 512 GB DB | 1× | $$$ (one node, SPOF) |
| 1 × 192 vCPU / 1.5 TB | ~3× | $$$$$$ (≫3× price) |
| 4 × 16 vCPU shards/replicas | ~3–4× | $$$$ (linear, redundant) but app complexity |
*Illustrative only — cloud pricing varies; check current price lists.*

## 7. Trade-offs & decision guide

| Situation | Choose | Why |
|---|---|---|
| Early stage, unknown load | Vertical + managed DB | Fastest to ship, cheap enough |
| Stateless web tier | Horizontal (X) + autoscale | Trivial, elastic |
| DB reads ≫ writes | Cache + read replicas | Multiplies read capacity cheaply |
| DB writes / data size beyond one node | Shard (Z) | Only way to scale writes linearly |
| Many teams, different scaling profiles | Split services (Y) | Independent scale & deploy |
| Global users | Multi-region + CDN + geo routing | Latency is bounded by physics |
| Shared mutable counter/lock is bottleneck | Redesign (shard counter, batching, eventual aggregation) | Amdahl: serial part dominates |

**Performance first or scalability first?** Fix performance first: a 10× faster query reduces the number of nodes you need by 10×. Then scale.

## 8. Common pitfalls & anti-patterns
- ❌ **Scaling out a performance problem** — adding servers to hide an N+1 query or a missing index just multiplies the cost.
- ❌ **Stateful app servers** (local sessions, local file uploads) blocking autoscaling.
- ❌ **Scaling the app tier but forgetting the shared DB** — you moved the bottleneck, not removed it.
- ❌ **Ignoring the serial fraction** (global lock, single leader, synchronous cross-service chain).
- ❌ **Bad shard key** → hot shards; **premature sharding** → joins and transactions get hard.
- ❌ **Scaling on CPU only** for IO-bound workloads.
- ❌ **Linear-extrapolating from a small test** — contention is non-linear (USL).
- ❌ **No headroom/N+1 planning** — losing one AZ then cascades into overload.
- ⚠️ **Thundering herd after scale-out**: new instances with cold caches hammer the DB ([cache stampede](../06-caching/03-eviction-and-invalidation.md)).

## 9. Interview question bank

| # | Question | Level | Where it shows up | What a strong answer covers |
|---|---|---|---|---|
| 1 | What is the difference between performance and scalability? | Beginner | Fundamentals | Single-user slowness vs slowness under load; examples; different fixes |
| 2 | Vertical vs horizontal scaling — pros/cons? | Beginner | Every scaling follow-up | Ceiling, SPOF, complexity, cost curve; use both |
| 3 | What does it mean for a service to be stateless? Why does it matter? | Beginner | LB / app-tier design | Any instance serves any request; state externalised; autoscaling |
| 4 | How would you scale a web app from 1K to 10M users? | Intermediate | Open scaling question | Ladder: index → cache → LB → replicas → queue → shard |
| 5 | Explain the Scale Cube. | Intermediate | Senior screens | X/Y/Z axes with examples and limits |
| 6 | Your API is slow at 10 RPS. Do you add servers? | Beginner | Diagnosis | No: performance bug; profile first |
| 7 | Why can adding more servers fail to improve throughput? | Advanced | Deep scalability | Amdahl, shared DB, locks, USL coherence, network |
| 8 | How do you scale sessions/login across servers? | Intermediate | App-tier | JWT vs Redis session store; sticky sessions trade-offs |
| 9 | When is vertical scaling the right answer? | Intermediate | Pragmatism check | Early stage, relational primary, latency-critical locality, ops simplicity |
| 10 | How do you scale a relational database? | Intermediate | DB follow-ups | Indexes, pooling, cache, replicas, sharding, CQRS/federation |
| 11 | What is linear scalability and how do you test for it? | Advanced | SRE/perf | Throughput ∝ N; load tests at 1/2/4/8 nodes; efficiency = T(N)/(N·T(1)) |
| 12 | A single counter (e.g., likes) is a hot spot. How do you scale it? | Advanced | Hot-key scenarios | Sharded counters, batching, async aggregation, approximate counts |
| 13 | How do you size a fleet for 50K RPS with AZ failure tolerance? | Intermediate | Capacity | Per-instance RPS, utilisation target, N+1/AZ math |
| 14 | How does autoscaling work and what can go wrong? | Intermediate | Cloud ops | Metrics, warm-up, flapping, cold caches, scale-in draining |
| 15 | Is a microservices architecture more scalable than a monolith? | Advanced | Architecture debate | Independent scale on Y axis vs added network overhead; modular monolith can scale via X |
| 16 | How would you scale for global users? | Advanced | Geo scaling | CDN, regional deployments, data residency, replication/consistency trade-offs |
| 17 | Give an example where horizontal scaling made things worse. | Advanced | Experience probes | Cross-node coordination, distributed transactions, cache coherence, chatty services |
| 18 | How do you decide the shard key? | Advanced | Z axis | High cardinality, even distribution, query locality, hot-key risk |

## 10. Worked answers

### Q: Why might adding more servers *not* improve throughput?

**Model answer.** Because the system's throughput is capped by its **slowest shared or serial resource**, not by the number of identical workers.
1. **Shared bottleneck downstream:** 100 app servers all hitting one database primary. App CPU drops, DB CPU pegs at 100% — throughput flat.
2. **Serial fraction (Amdahl):** if 10% of each request is serial (global lock, single-threaded leader, ordered log append), the max speed-up is 10× regardless of N. With 5% serial → 20×.
3. **Coordination cost (USL):** more nodes → more lock contention, cache invalidation traffic, consensus messages; beyond a point throughput *falls*.
4. **Skew/hot keys:** load isn't uniform — one shard/partition/cache key takes most traffic; adding nodes doesn't help the hot one.
5. **Network/limits:** NIC saturation, connection limits, rate-limited third-party dependency.

Remedy: find the saturated resource via metrics (USE method: Utilisation, Saturation, Errors), then (a) remove the serial section (shard the lock/counter, batch, make async), (b) cache or replicate the shared dependency, (c) split hot keys, (d) re-balance partitions.

**Follow-ups.**
- *How would you prove it?* Load test at N = 1, 2, 4, 8…; plot throughput and compute scaling efficiency `T(N) / (N × T(1))`; see which resource saturates.
- *What would you do for a global lock?* Replace with optimistic concurrency (versioned writes), partition the lock domain per entity, or serialise via a per-key queue/actor.

### Q: How do you scale a hot counter (e.g., likes on a viral post)?

**Model answer.** A single row/key `likes[post]` serialises all increments → serial fraction ~100% for that key. Options:
1. **Sharded counters:** `likes[post][shard_i]`, random shard on increment; reads sum k shards (k = 10–100). Write throughput × k; read cost × k (cache the sum for 1–5 s).
2. **Write coalescing/batching:** buffer increments in memory or Redis `INCR`, flush every second as `+delta` (reduces DB writes 100–1000×; risk: lose ≤ 1 s of increments on crash — fine for likes).
3. **Event log + async aggregation:** emit `like` events to Kafka partitioned by `post_id`, a consumer aggregates in micro-batches; eventually consistent counts.
4. **Approximate counters** (HyperLogLog for unique viewers, Count-Min Sketch for top-K) when exactness is not needed ([probabilistic structures](../12-distributed-systems-advanced/04-probabilistic-data-structures.md)).
5. **CRDT G-counter** for multi-region active-active ([CRDTs](../12-distributed-systems-advanced/06-gossip-quorum-crdt-and-cdc.md)).

Pick by requirement: exact & transactional (e.g. inventory) → single owner + queue; social counters → (1)+(2).

**Follow-ups.**
- *How do you prevent double-likes?* Unique constraint `(user_id, post_id)` / Redis set / Bloom filter pre-check; the *count* is derived, the *relation* is the source of truth ([idempotency](../07-asynchronism/04-idempotent-operations.md)).
- *What do users see?* Counts may lag by seconds — state this trade-off explicitly.

### Q: How would you size a fleet for 50K RPS and tolerate one AZ failure?

**Model answer.**
1. Measure per-instance capacity at target latency (say 1,000 RPS at p95 < 100 ms).
2. Add headroom: target 65% utilisation → effective 650 RPS/instance.
3. Base count: 50,000 / 650 ≈ **77**.
4. AZ failure: with 3 AZs and 1 lost, 2 AZs must carry all load. Total instances T satisfies `(2/3)·T ≥ 77` → **T ≈ 116** (≈ 39/AZ).
5. Use autoscaling for diurnal variation (scale to ~30–40% at night), but keep a **floor** matching AZ-loss requirements during peak windows, and pre-warm before known events.
6. Cost check: 116 vs 50 instances = 2.3× — decide whether the SLO justifies N+1 AZ cover; some teams accept degraded mode (shed low-priority traffic via [load shedding](../07-asynchronism/03-back-pressure.md)) instead of full over-provisioning.

**Follow-ups.**
- *What about the DB?* App sizing is meaningless if the DB cannot take 50K RPS — evaluate cache hit ratio (at 95% hit, DB sees 2.5K RPS) and replica count.
- *What if scale-up is slow?* Cold start + warm-up time means the autoscaler must act on leading indicators (queue depth, RPS) and have buffer capacity.

### Q: Is a microservices architecture more scalable than a monolith?

**Model answer.** Not inherently. A **stateless monolith scales horizontally (X axis)** perfectly well — Stack Overflow, Shopify (modular monolith) are public examples. Microservices (Y axis) help when *components have different scaling profiles or team ownership* — e.g. video transcoding needs GPUs, login needs low-latency CPU. Microservices also add network hops (latency), partial failures, and operational burden, which can *reduce* effective scalability and developer velocity. Decision: begin modular-monolith; extract a service when there is a concrete scaling, isolation or ownership reason. See [microservices](../04-load-balancing-and-app-layer/04-microservices-and-service-discovery.md).

**Follow-ups.**
- *How do you avoid the "distributed monolith"?* Own your data per service, async events for cross-service updates, versioned contracts.
- *When does the DB limit both styles?* Both are limited by the shared datastore — scale it via replicas/shards or move to per-service data.

## 11. Interviewer's perspective
- **What they probe:** can you diagnose before prescribing, and do you know that *state* is what makes scaling hard?
- 🟢 **Green flags:** distinguishes performance vs scalability; "stateless app tier, externalise state"; quantifies capacity with headroom/AZ failure; names the next bottleneck after each fix; mentions hot keys and skew; knows when *not* to shard.
- 🔴 **Red flags:** "just add more servers" for everything; ignores the database; proposes sharding at 100 QPS; sticky sessions as the only plan; no mention of measurement.
- **Typical follow-up chain:** "Where's the first bottleneck?" → "How do you scale that?" → "Now the DB is the bottleneck." → "How do you shard it — what key?" → "What about cross-shard queries?" → "What happens when a shard is hot?"

## 12. Cheat sheet
- Slow for one user = **performance**; slow under load = **scalability**.
- Scale up = simple/ceiling/SPOF; scale out = complex/unbounded/resilient.
- **Stateless app tier + externalised state** unlocks horizontal scale.
- Scale Cube: **X** clone, **Y** split by function, **Z** split by data.
- Amdahl: speed-up ≤ 1/(1−p). USL: too much coordination reduces throughput.
- Fix performance (queries, indexes, caching) *before* adding hardware.
- Size fleets with **headroom (~65%)** and **AZ-loss** math.
- The bottleneck moves: app → DB reads → DB writes → network → hot key.

## 13. Further reading
- [System Design Primer – Performance vs scalability](https://github.com/donnemartin/system-design-primer#performance-vs-scalability)
- [Karan Pratap Singh – Scalability](https://github.com/karanpratapsingh/system-design) (see "Scalability" section)
- Abbott & Fisher, *The Art of Scalability* (Scale Cube).
- Neil Gunther, [Universal Scalability Law](http://www.perfdynamics.com/Manifesto/USLscalability.html)
- Martin Kleppmann, *Designing Data-Intensive Applications*, ch. 1 ("Describing Load / Performance").
- [Stack Overflow: The Architecture (2016)](https://nickcraver.com/blog/2016/02/17/stack-overflow-the-architecture-2016-edition/)
- Next: [Latency vs Throughput →](04-latency-vs-throughput.md)
