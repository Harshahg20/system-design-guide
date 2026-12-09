# What Is System Design?

> **Roadmap node(s):** What is System Design? · Introduction · **Level:** Beginner · **Read time:** ~20 min
> **Prerequisites:** None — this is the starting point. Next: [How to Approach System Design](02-how-to-approach-system-design.md)

## 1. TL;DR
- **System design** is the practice of deciding *what components* a software system needs, *how they talk*, *where data lives*, and *what trade-offs* you accept so it meets its functional and non-functional requirements.
- It has two flavours: **HLD** (high-level design: services, databases, queues, caches, networks) and **LLD** (low-level design: classes, interfaces, patterns, concurrency inside one service).
- There is **no single right answer** — only designs that are justified against stated requirements, scale and constraints.
- The core vocabulary you will use in every design: **scalability, reliability, availability, consistency, latency, throughput, durability, maintainability, cost**.
- Good design = *start simple, quantify, find the bottleneck, evolve*. Over-engineering for scale you do not have is as wrong as under-engineering for scale you do.
- In interviews, the signal is **structured thinking + trade-off reasoning**, not recalling the architecture of a specific company.

## 2. Why this matters in interviews
System design rounds (usually 45–60 min) appear from roughly L4/SDE-2 upward at most large companies, and are the dominant signal for senior/staff levels. Frequently reported at: Google, Meta, Amazon, Microsoft, Uber, Netflix and most startups hiring seniors.

What interviewers want to hear in the *first five minutes*:
- You **clarify** instead of assuming ("how many users? read-heavy or write-heavy? is stale data OK?").
- You can separate **functional** requirements (what it does) from **non-functional** ones (how well it does it).
- You can name the **building blocks** (LB, cache, DB, queue, CDN) and say *why* each is — or is not — needed.
- You are comfortable saying "it depends — here is what it depends on".

The rest of this guidebook is the toolbox; this file is the map. See the end-to-end process in [02 – How to approach](02-how-to-approach-system-design.md), and the full catalogue of worked problems in [HLD case studies](../13-case-studies/README.md).

## 3. Core concepts (from first principles)

### 3.1 What a "system" is
A **system** is a set of components that cooperate to deliver a capability to users. A tiny blog is a system: a browser, a web server, a database. Instagram is a system: thousands of servers, many databases, object storage, CDNs, ML ranking, queues — all hidden behind "upload a photo".

> **Analogy — building a city, not a house.** A house (one program) needs a floor plan. A city (a distributed system) needs roads (network), water mains (data pipelines), zoning (service boundaries), traffic lights (load balancers), emergency services (failover) and a plan for growth. System design is *city planning for software*.

### 3.2 HLD vs LLD

| Aspect | High-Level Design (HLD) | Low-Level Design (LLD) |
|---|---|---|
| Question answered | "What boxes exist and how do they interact at scale?" | "How is *one box* structured in code?" |
| Granularity | Services, databases, queues, caches, CDNs, regions | Classes, interfaces, methods, design patterns |
| Typical artefacts | Architecture diagram, capacity estimates, data model, API list | Class diagram, sequence diagram, runnable code |
| Concerns | Scale, availability, consistency, latency, cost | SOLID, extensibility, concurrency, testability |
| Interview examples | Design Twitter, URL shortener, YouTube | Design Parking Lot, LRU Cache, Elevator |
| Where in this repo | `HLD/` | [`LLD/`](../../LLD/01-foundations/README.md) |

They meet at the seams: an HLD "rate limiter service" becomes an LLD problem of token-bucket classes ([bridge](../../LLD/07-topic-mapping/02-hld-to-lld-bridge.md)).

### 3.3 Functional vs non-functional requirements
- **Functional (FR):** user-visible behaviours — "post a tweet", "follow a user", "see a timeline".
- **Non-functional (NFR):** qualities — "p99 timeline load < 300 ms", "99.99% available", "never lose a payment", "support 500M DAU".

Architecture is driven far more by NFRs than FRs. Two systems with identical features (a chat app for 1,000 users vs. WhatsApp) have completely different designs because of scale and availability targets.

### 3.4 The vocabulary you must own

| Term | One-line definition | Typical metric |
|---|---|---|
| **Scalability** | Ability to handle growing load by adding resources | Max QPS before SLO breach |
| **Performance** | How fast the system is for a single request under no/low load | Latency (ms) |
| **Latency** | Time for one operation, end-to-end | p50 / p95 / p99 ms |
| **Throughput** | Operations completed per unit time | QPS, MB/s |
| **Availability** | Fraction of time the system serves correct responses | 99.9%, 99.99% |
| **Reliability** | Probability it works correctly over time (fewer failures, graceful degradation) | MTBF, error rate |
| **Consistency** | Do all readers see the same data? | Strong / eventual |
| **Durability** | Committed data is not lost | 11 nines (S3) |
| **Fault tolerance** | Continues working despite component failures | Failures survived |
| **Maintainability** | Ease of change, debug, operate | Lead time, MTTR |
| **Cost** | $ per request / per GB | $/month |

Reliability, availability and durability are *related but different*: a system can be **available but unreliable** (answers fast with wrong data), or **durable but unavailable** (data safe on disk, service down).

### 3.5 Scale ladder — what changes as you grow
Design is a function of scale. Roughly:

| Stage | Users | Shape of the system |
|---|---|---|
| Prototype | 1–1K | One VM, app + DB together |
| Startup | 1K–100K | App server + managed DB, backups, CDN for static |
| Growth | 100K–5M | Load balancer, multiple stateless app servers, read replicas, cache, queue for async work |
| Scale | 5M–100M | Sharded/partitioned data, multi-AZ, microservices where team-structure demands, observability, autoscaling |
| Hyperscale | 100M+ | Multi-region active-active, custom storage, cell-based architecture, dedicated SRE |

💡 *A senior engineer is distinguished by knowing which stage they are in and not building the next one prematurely.*

## 4. How it works

### 4.1 The building blocks (the "Lego set")

```mermaid
flowchart LR
    U["Users / Clients"] --> DNS["DNS"]
    U --> CDN["CDN (static + edge cache)"]
    DNS --> LB["Load Balancer"]
    LB --> A1["App Server 1"]
    LB --> A2["App Server 2"]
    LB --> A3["App Server N"]
    A1 --> C[("Cache (Redis)")]
    A2 --> C
    A3 --> C
    A1 --> DBP[("DB Primary")]
    DBP --> DBR1[("Read Replica 1")]
    DBP --> DBR2[("Read Replica 2")]
    A1 --> Q["Message Queue"]
    Q --> W["Workers (async jobs)"]
    W --> OBJ[("Object Storage")]
    W --> DBP
```

Each box is a topic in this guidebook:

| Block | Solves | Read |
|---|---|---|
| DNS, CDN | Name resolution, geographic latency | [Networking, DNS, CDN](../03-networking-dns-cdn/README.md) |
| Load balancer | Spreading load, hiding failures | [Load balancing](../04-load-balancing-and-app-layer/README.md) |
| Replicas, shards | Read scale, write scale, durability | [Databases](../05-databases/README.md) |
| Cache | Latency, DB offload | [Caching](../06-caching/README.md) |
| Queue, workers | Decoupling, smoothing spikes | [Asynchronism](../07-asynchronism/README.md) |
| Monitors, circuit breakers | Seeing and surviving failure | [Monitoring](../09-monitoring/README.md), [Resiliency](../11-reliability-resiliency-security/02-resiliency-patterns.md) |

### 4.2 The design loop
Every design — in an interview or at work — is the same loop:

```mermaid
flowchart TD
    R["1. Requirements (FR + NFR)"] --> E["2. Estimate scale (QPS, storage, bandwidth)"]
    E --> H["3. Draft simplest working design"]
    H --> B["4. Find bottleneck / SPOF / risk"]
    B --> F["5. Apply a building block or pattern"]
    F --> T["6. Record the trade-off"]
    T --> B
```

Steps 4→6 repeat until the design meets the NFRs. The skill is **choosing the right bottleneck to attack first** — the one that violates a stated requirement.

### 4.3 The fundamental tensions
Almost every decision trades one quality against another:

| Tension | Example decision |
|---|---|
| Consistency vs Availability | Reject writes during a partition, or accept divergence? ([CAP](../02-cap-consistency-availability/01-cap-theorem.md)) |
| Latency vs Throughput | Batching raises throughput but adds waiting time ([latency vs throughput](04-latency-vs-throughput.md)) |
| Read speed vs Write cost | Denormalise / precompute feeds: fast reads, expensive writes |
| Simplicity vs Flexibility | Monolith vs microservices |
| Cost vs Redundancy | Active-active multi-region doubles bill but survives a region loss |
| Freshness vs Cost | Short cache TTL = fresher, more DB load |

## 5. Real-world examples

- **Twitter's timeline evolution.** Early Twitter ran a monolithic Rails app on a single MySQL database and famously struggled with the "fail whale". They moved toward service-oriented architecture, introduced timeline caches (fan-out on write into Redis), and later hybrid fan-out for celebrity accounts. The lesson: the *same product* needed a different architecture at different scale. See [News Feed case study](../13-case-studies/10-news-feed-twitter.md).
- **Instagram's early stack.** Instagram was reported to have served ~30 million users with a very small engineering team on a straightforward Django + PostgreSQL + Redis + memcached stack on AWS — before and after the Facebook acquisition. Simple, well-understood parts beat exotic ones. See [Instagram case study](../13-case-studies/12-instagram-photo-sharing.md).
- **Netflix** shifted from a datacenter monolith (after a 2008 database corruption outage) to cloud-based microservices, building tools like Hystrix (circuit breaker) and Chaos Monkey to *design for failure*. See [Resiliency patterns](../11-reliability-resiliency-security/02-resiliency-patterns.md).
- **Amazon S3** publicly advertises 99.999999999% (11 nines) *durability* and a separate, lower *availability* SLA — a clean illustration that these are different NFRs ([availability in numbers](../02-cap-consistency-availability/05-availability-in-numbers.md)).

## 6. Hands-on example

A "mini design" for a **personal bookmarking app**, to show the design loop at tiny scale.

**Requirements.** FR: save URL + tags, list, search by tag. NFR: 10K users, 100 saves/user/yr, p95 read < 200 ms, 99.9% available, no data loss.

**Estimates.**
- Writes: 10K users × 100 / yr = 1M saves/yr ≈ 1M / 31.5M s ≈ **0.03 writes/s** (trivial).
- Reads: say 20× writes → under **1 read/s** average.
- Storage: 1M rows × ~500 B ≈ **500 MB/yr**.

**Design.** One managed PostgreSQL instance (multi-AZ standby for 99.9%+, daily snapshot for durability), one small app tier behind a managed LB. No cache, no queue, no sharding.

**Why this is the *correct* answer.** The numbers say a single node handles 1000× the load. Adding Kafka and Cassandra would be a red flag — complexity with zero requirement driving it. Contrast with WhatsApp-scale where the same loop forces sharding, queues and multi-region ([estimation](05-back-of-envelope-estimation.md)).

```python
# The whole "architecture" in one runnable sketch (stdlib only)
import sqlite3
db = sqlite3.connect(":memory:")
db.execute("CREATE TABLE bookmark(id INTEGER PRIMARY KEY, url TEXT, tag TEXT)")
db.execute("CREATE INDEX idx_tag ON bookmark(tag)")      # supports "search by tag"
db.execute("INSERT INTO bookmark(url, tag) VALUES (?, ?)", ("https://roadmap.sh", "learning"))
print(db.execute("SELECT url FROM bookmark WHERE tag=?", ("learning",)).fetchall())
```

## 7. Trade-offs & decision guide

| Situation | Lean toward | Because |
|---|---|---|
| < 100 QPS, small team | Monolith + single relational DB | Operational simplicity |
| Read-heavy (100:1) | Cache + read replicas + CDN | Cheapest way to multiply read capacity |
| Write-heavy / unbounded growth | Partition/shard, append-only logs, queues | A single writer is the ceiling |
| Spiky, non-user-facing work | Queue + workers | Absorb bursts, retry safely |
| Money, inventory, bookings | Strong consistency, transactions | Wrong answers cost more than latency |
| Feeds, likes, view counts | Eventual consistency | Staleness is harmless; availability matters |
| Many independent teams | Microservices | Org scaling, independent deploys |

## 8. Common pitfalls & anti-patterns
- ❌ **Jumping to the architecture** (Kafka! Cassandra! microservices!) before requirements and numbers.
- ❌ **Resume-driven design:** picking tech because it is trendy rather than because the requirement demands it.
- ❌ **Ignoring non-functional requirements** — designing only the happy-path features.
- ❌ **No single-point-of-failure analysis.** Every box in the diagram: "what if this dies?"
- ❌ **Treating scale as free.** Each distributed component adds failure modes, latency, cost and cognitive load.
- ❌ **Silent trade-offs.** Choosing eventual consistency without saying what the user will observe.
- ❌ **Confusing HLD and LLD** — spending 30 minutes on class diagrams in an "HLD" question (or the reverse).

## 9. Interview question bank

| # | Question | Level | Where it shows up | What a strong answer covers |
|---|---|---|---|---|
| 1 | What is system design? How does HLD differ from LLD? | Beginner | Intro rounds, phone screens | Components/scale vs classes/patterns; examples; where they overlap |
| 2 | Difference between functional and non-functional requirements? Give examples. | Beginner | Every design round | FR = behaviour, NFR = quality; NFRs drive architecture |
| 3 | Define scalability, availability, reliability, durability. How do they differ? | Beginner | Fundamentals | Distinct definitions + example of each failing independently |
| 4 | Why is there "no right answer" in system design? | Beginner | Behavioural + design | Trade-offs, context-dependence, justification matters |
| 5 | Walk me through how a simple web app grows from 1 user to 10 million. | Intermediate | Scaling discussions | Scale ladder: LB, stateless, replicas, cache, queue, shard |
| 6 | What is a single point of failure? How do you find and remove them? | Beginner | HA discussions | Redundancy at every tier, including LB, DNS, DB |
| 7 | Reliability vs availability — can a system be one without the other? | Intermediate | SRE-flavoured | Examples both ways; MTBF/MTTR link |
| 8 | A product manager says "make it fast". What do you ask? | Intermediate | Requirements | Which operation, which percentile, which target, what budget |
| 9 | When would you pick a monolith over microservices? | Intermediate | Architecture style | Team size, deploy coupling, ops cost, premature distribution |
| 10 | What are the main trade-offs you face designing any system? | Intermediate | Senior screens | CAP, latency/throughput, read/write cost, cost/redundancy |
| 11 | How do you decide when a system needs a cache? A queue? A shard? | Intermediate | Follow-ups | Evidence-driven: measured bottleneck + numbers |
| 12 | Your design handles today's load. How do you know when to redesign? | Advanced | Staff-level | Headroom metrics, capacity planning, leading indicators, SLO burn |
| 13 | Explain "design for failure". Give concrete mechanisms. | Advanced | Resiliency | Timeouts, retries w/ backoff, circuit breakers, bulkheads, redundancy, chaos testing |
| 14 | Compare vertical vs horizontal scaling. When is vertical right? | Intermediate | Scaling | Simplicity vs ceiling/SPOF; see [03](03-performance-vs-scalability.md) |
| 15 | Is a system with 99.99% availability always better than 99.9%? | Advanced | Cost/benefit | Cost grows ~10× per nine; business need; dependencies cap you |
| 16 | How do you handle ambiguity when the interviewer gives a 1-line prompt? | Intermediate | Every round | Clarifying questions, scoped assumptions, stated explicitly |
| 17 | What does "over-engineering" look like in a design? | Intermediate | Senior screens | Tech without requirement; examples; cost |

## 10. Worked answers

### Q: Walk me through how a simple web app evolves from 1 user to 10 million users.

**Model answer.** I would narrate it as a sequence of *bottlenecks*, each solved with the smallest building block that removes it:

1. **Day 0 (1–1K users):** one VM running the app and the database. Simple, cheap. Risk: everything is a SPOF; fine for now.
2. **First pain: DB and app compete for CPU/RAM.** Split the DB onto its own host (or managed DB). Add automated backups.
3. **Next pain: one app server is a SPOF and CPU-bound.** Make the app **stateless** (sessions in Redis or signed tokens), put ≥2 servers behind a **load balancer** across availability zones.
4. **Next pain: DB reads dominate (typical 10:1–100:1).** Add **read replicas** and a **cache** (cache-aside) for hot reads; **CDN** for static assets/media.
5. **Next pain: slow synchronous work** (emails, image resizing). Add a **message queue + workers**; return fast to user.
6. **Next pain: write volume or data size exceeds one primary.** **Partition/shard** by a high-cardinality key (e.g. user_id), possibly split services by domain.
7. **At 10M users:** multi-AZ everywhere, autoscaling, observability (metrics, logs, traces), rate limiting, possibly multi-region for latency and DR.

At each step I would *measure* first — e.g., "DB CPU at 80% with 90% reads" justifies replicas; "p99 spikes from 3rd-party API calls" justifies a queue.

**Follow-ups.**
- *Why not shard first?* Sharding is irreversible-ish, complicates joins/transactions; exhaust cheaper steps (index, cache, replicas, vertical scale) first.
- *What breaks first?* Usually the primary DB writes or an unindexed query; second is a hot key in the cache.
- *Where does consistency bite?* Reads from async replicas can be stale; address with read-your-writes routing ([consistency patterns](../02-cap-consistency-availability/03-consistency-patterns.md)).

### Q: Reliability vs availability — can you have one without the other?

**Model answer.**
- **Availability** = fraction of time the service responds (is up and serving). Formula: `MTBF / (MTBF + MTTR)`.
- **Reliability** = probability it performs its function *correctly* for a given period; includes producing correct results, not just any result.

*Available but unreliable:* a service that always returns HTTP 200 but sometimes serves corrupted or stale data, or loses 0.1% of writes silently. Uptime is perfect; trust is not.
*Reliable but not highly available:* a bank batch system that is always correct but down for a planned 4-hour maintenance window nightly (availability ≈ 83%).

In practice they are linked via MTTR: you can improve availability either by failing less often (reliability) or by recovering faster (fast failover, automation). Modern practice favours **fast recovery** because failures are inevitable at scale.

**Follow-ups.**
- *Which does the business care about for payments?* Both, but *correctness* (reliability/durability) outranks availability — better to fail a payment than to double-charge.
- *How do you measure each?* Availability: successful-request ratio via SLI; reliability: error budget, data integrity checks, MTBF.

### Q: When would you choose a monolith over microservices?

**Model answer.** Default to a **modular monolith** when: team < ~20–30 engineers; domain boundaries are still moving; QPS is modest; operational maturity (CI/CD, tracing, service discovery) is low. Benefits: one deploy, in-process calls (nanoseconds vs ms network + failure handling), simple transactions, easy debugging.

Move to microservices when: independent teams are blocked by shared deploys; components have very different scaling profiles (video transcoding vs login); you need fault isolation or polyglot tech; or regulatory isolation. Cost: network latency, partial failure, distributed transactions ([saga](../12-distributed-systems-advanced/02-distributed-transactions-saga-2pc.md)), versioning, observability burden. See [microservices](../04-load-balancing-and-app-layer/04-microservices-and-service-discovery.md).

**Follow-ups.**
- *How do you migrate?* Strangler-fig: peel off one bounded context at a time behind a gateway ([patterns](../10-cloud-design-patterns/01-design-and-implementation-patterns.md)).
- *Distributed monolith?* The worst outcome: services that must deploy together and share a DB — all costs, no benefits.

### Q: A PM says "make the app fast." What do you ask?

**Model answer.** "Fast" is not a requirement. I would ask: *Which user action?* (page load, search, checkout). *What percentile and target?* (p95 < 300 ms vs average). *From where?* (global vs one region — physics matters: ~150 ms RTT across oceans). *Under what load?* (peak QPS). *What is it now?* (baseline measurement). *What is it worth?* (revenue impact — Amazon's oft-cited finding is that ~100 ms extra latency costs measurable sales; treat precise figures with care). Then I convert the answer into an **SLO** (e.g., 95% of search requests < 250 ms) and a latency budget across tiers (edge 20 ms, app 50 ms, cache 5 ms, DB 30 ms...). See [latency vs throughput](04-latency-vs-throughput.md).

**Follow-ups.**
- *Where would you look first?* Profiling/tracing to find the dominant segment; usually DB queries, N+1 calls, or cross-region hops.
- *Can you trade accuracy for speed?* Yes — approximate counts, stale caches — if the product accepts it.

## 11. Interviewer's perspective
- **What they probe:** structured thinking, communication, trade-off awareness, depth in at least one area, ability to estimate.
- 🟢 **Green flags:** clarifies requirements; states assumptions; draws a simple design first; quantifies; identifies bottlenecks *unprompted*; names alternatives and why rejected; talks failure modes; adapts when requirements change.
- 🔴 **Red flags:** buzzword soup; no numbers; one-size-fits-all (always Kafka + Cassandra); cannot explain *why*; ignores the interviewer's hints; defensiveness; designing for Google scale when asked for 10K users.
- **Typical follow-up chain:** "How does this scale 10×?" → "What is the SPOF?" → "What if this region fails?" → "How do you keep data consistent here?" → "How would you monitor it?" → "What would you cut for an MVP?"

## 12. Cheat sheet
- System design = requirements → estimates → simplest design → bottleneck → pattern → trade-off, repeated.
- HLD = boxes and arrows at scale; LLD = classes and patterns inside a box.
- NFRs (scale, latency, availability, consistency, durability) drive architecture more than features.
- Availability ≠ reliability ≠ durability.
- Every added component adds failure modes — add only what a number justifies.
- Remove SPOFs at *every* tier, including the LB, DNS and the database.
- "It depends" is only acceptable if followed by *on what*.
- Prefer boring technology you can operate.

## 13. Further reading
- [System Design Primer (donnemartin)](https://github.com/donnemartin/system-design-primer) — the classic open-source study guide.
- [roadmap.sh System Design roadmap](https://roadmap.sh/system-design)
- [ByteByteGo system-design-101](https://github.com/ByteByteGoHq/system-design-101)
- [Karan Pratap Singh – System Design](https://github.com/karanpratapsingh/system-design)
- *Designing Data-Intensive Applications* — Martin Kleppmann (chapters 1–2 for reliability, scalability, maintainability).
- [Google SRE Book](https://sre.google/sre-book/table-of-contents/) — reliability fundamentals.
- Next: [How to approach System Design →](02-how-to-approach-system-design.md)
