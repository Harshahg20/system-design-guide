# Trade-offs Cheatsheet — The 40 Decisions You'll Make in Every Design

> **Level:** All levels · **Read time:** ~30 min (reference) · **Use it for:** last-week revision and live decision-making in design rounds
> **Prerequisites:** [Interview framework](01-interview-framework.md) · **Deep dives:** [HLD modules](../HLD/01-foundations/README.md)

## 1. TL;DR

- Design interviews are decided by **how you choose**, not what you choose. Every decision here is a **trade-off between two (or three) legitimate options**.
- Use the template: **"I'd pick A over B because [requirement/number]. The cost is [downside], which I'd mitigate with [X]. If [condition changes], I'd switch to B."**
- Each entry below has: **choose A when… / choose B when… / default answer in interviews / the sentence to say**, with a link to the deep-dive chapter.
- **Defaults are starting points** — an interviewer's follow-up ("what if writes 10×?") should change your answer.

## 2. Why this matters in interviews

Interviewers explicitly score **trade-off reasoning** as one of 4–5 signals (see [Interviewer's perspective](07-interviewer-perspective.md)). Candidates who name *one* solution and never mention alternatives get "no signal"; candidates who compare options against stated requirements get "strong". Memorising defaults gives you speed; understanding the *conditions* gives you correctness.

## 3. The universal template

```
OPTION A vs OPTION B
Driver      : which requirement decides it? (latency / consistency / scale / cost / complexity / team)
Evidence    : which number? (QPS, data size, read:write, fan-out, SLA)
Decision    : "I choose A."
Cost        : "What we give up is …"
Mitigation  : "…which we reduce by …"
Revisit when: "If X changes (scale/requirement), I'd move to B."
```

**Heuristics that apply everywhere:** start with the **simplest** option that meets the stated requirement; optimise the **common case** (usually reads); **isolate** the hard/rare case (celebrities, hot keys); prefer **reversible** decisions; add **complexity only when a number forces it**.

## 4. The 40 trade-offs

### 1. SQL (relational) vs NoSQL

| Choose **SQL** when… | Choose **NoSQL** when… |
|---|---|
| You need **joins, multi-row transactions, strong constraints** (money, inventory, bookings) | Access is by **key/partition** with huge scale and simple queries |
| Schema is stable; ad-hoc queries/reporting matter | You need **horizontal write scaling** or flexible/evolving schema |
| Data fits one primary + replicas (up to low TBs) | Multi-region active-active or extreme write throughput (wide-column/Dynamo-style) |

**Default:** *Start with Postgres/MySQL; move specific high-scale access patterns to NoSQL (KV/wide-column/search) with a clear reason.* **Say:** "The dominant query is point lookup by key at 100 K QPS with no joins — a KV/wide-column fits; money stays in SQL." → [SQL vs NoSQL](../HLD/05-databases/01-sql-vs-nosql.md), [NoSQL types](../HLD/05-databases/02-nosql-types.md)

### 2. Push vs Pull (data delivery)

| Choose **push** when… | Choose **pull** when… |
|---|---|
| Fan-out is small/moderate and **read latency** is critical | Fan-out is huge or most recipients are inactive (waste) |
| Clients need **real-time** updates (chat, live scores) | Clients can tolerate delay; server shouldn't track every client |
| You can hold connections/state (WebSocket, push gateways) | Clients are intermittently connected or behind NATs; simple & stateless is better |

**Default:** *Hybrid — push for the common case, pull for the extreme case (celebrities, offline devices).* **Say:** "Push shifts work to write time; pull to read time. I'll pick based on the fan-out ratio." → [Pub/Sub](../HLD/07-asynchronism/06-publish-subscribe.md), [real-time communication](../HLD/03-networking-dns-cdn/05-realtime-communication.md)

### 3. Fan-out on write vs fan-out on read

| Choose **on write** (precompute timelines) when… | Choose **on read** (merge at query time) when… |
|---|---|
| Reads ≫ writes; low-latency timelines matter | Users have **millions of followers** (write amplification) |
| Average follower count is modest (~100s) | Many followers are inactive; storage per-follower inbox is wasteful |
| Timeline rarely personalised at read time | Ranking/personalisation computed at read time anyway |

**Default:** *Hybrid: fan-out-on-write for normal users; skip celebrities and merge their posts at read time (threshold e.g. 10⁵ followers).* → [News feed case study](../HLD/13-case-studies/10-news-feed-twitter.md)

### 4. Synchronous vs asynchronous processing

| Choose **sync** when… | Choose **async (queue/event)** when… |
|---|---|
| The caller **needs the result now** (auth, price quote) | Work is slow/bursty and user needn't wait (email, transcode, analytics) |
| Simple flow, low volume, strong consistency of the response | You need **decoupling, buffering, retries**, load levelling |
| Easier debugging/tracing matters | Downstream may be unavailable; you want resilience to partial outages |

**Default:** *Sync on the critical path (return fast), async for everything that can be deferred; return `202 Accepted` + status endpoint for long operations.* **Cost of async:** eventual consistency, duplicates (need idempotency), harder debugging. → [Message queues](../HLD/07-asynchronism/01-message-queues.md), [Task queues](../HLD/07-asynchronism/02-task-queues-and-background-jobs.md)

### 5. REST vs gRPC

| Choose **REST/JSON** when… | Choose **gRPC/protobuf** when… |
|---|---|
| Public/third-party APIs, browsers, easy debugging (curl) | **Internal service-to-service**, low latency, high throughput |
| Cacheable GETs via HTTP/CDN matter | You want strong contracts, codegen, streaming (bi-di), deadlines |
| Human-readable, loosely coupled clients | Polyglot microservices with schema evolution via protobuf |

**Default:** *REST for external, gRPC for internal hot paths.* **Watch:** gRPC needs HTTP/2-aware LB (L7 or client-side LB), browser support via gRPC-Web. → [RPC, gRPC, REST, GraphQL](../HLD/03-networking-dns-cdn/04-rpc-grpc-rest-graphql.md)

### 6. REST vs GraphQL

| Choose **REST** when… | Choose **GraphQL** when… |
|---|---|
| Simple resource model, caching by URL, small team | Many client types needing different shapes (mobile/web), **over/under-fetching** pain |
| Strong CDN/HTTP caching and rate-limiting by endpoint | Aggregating many backends behind one schema (BFF-like) |
| You want minimal tooling complexity | You can invest in query cost limiting, N+1 batching (dataloader), schema governance |

**Default:** *REST unless clients genuinely suffer from fetching problems.* **Risks of GraphQL:** expensive/malicious queries, N+1, harder HTTP caching. → [API styles](../HLD/03-networking-dns-cdn/04-rpc-grpc-rest-graphql.md), [BFF/API gateway](../HLD/04-load-balancing-and-app-layer/05-api-gateway.md)

### 7. Polling vs long polling vs SSE vs WebSocket

| Option | Choose when… |
|---|---|
| **Short polling** | Updates are infrequent, simplicity matters, tiny scale or cacheable |
| **Long polling** | Need near-real-time over plain HTTP/legacy proxies; moderate scale |
| **SSE (server-sent events)** | **One-way** server→client stream (feeds, scores, notifications); auto-reconnect; HTTP-friendly |
| **WebSocket** | **Bi-directional**, low-latency, frequent messages (chat, games, collaboration) |

**Default:** *WebSocket for chat/collab; SSE for one-way live updates; polling for low-frequency data.* **Cost of WS/SSE:** stateful connection tier, reconnect storms, LB stickiness, memory per connection. → [Real-time communication](../HLD/03-networking-dns-cdn/05-realtime-communication.md)

### 8. Cache-aside vs write-through (vs read-through)

| Choose **cache-aside** when… | Choose **write-through** when… |
|---|---|
| Read-heavy; app controls caching; tolerate a miss penalty | You need cache always **consistent with DB** on writes; read-after-write matters |
| Cache failures must not break writes (DB is source of truth) | Write rate is moderate (each write pays cache + DB latency) |
| Data is tolerant of short staleness (TTL) | Hot data gets read soon after being written |

**Default:** *Cache-aside with TTL + explicit invalidation on write.* **Say:** "On update I write the DB then **delete** the cache key; TTL is the safety net; stampede protection for hot keys." → [Caching strategies](../HLD/06-caching/02-caching-strategies.md)

### 9. Write-through vs write-behind (write-back)

| Choose **write-through** when… | Choose **write-behind** when… |
|---|---|
| **Durability** matters; no data loss on cache crash | **Write throughput/latency** is critical and bounded loss is acceptable |
| Simpler failure model | You can batch/coalesce writes (counters, analytics, view counts) |
| Money/orders | Ephemeral or recomputable data |

**Default:** *Write-through (or write-around) for important data; write-behind only for counters/telemetry with a durable buffer (e.g., log/queue).* **Risk:** data loss window, ordering problems. → [Caching strategies](../HLD/06-caching/02-caching-strategies.md)

### 10. Strong vs eventual consistency

| Choose **strong** when… | Choose **eventual** when… |
|---|---|
| **Money, inventory, bookings, uniqueness constraints, auth/permission changes** | Social counts, feeds, recommendations, analytics, search indexes |
| Users must never see stale/contradictory data | Availability and latency matter more; multi-region writes |
| Single region/partition is acceptable | Cross-region replication; high write scale |

**Default:** *Strong where correctness is a business rule; eventual elsewhere; offer **read-your-writes/monotonic reads** as the middle ground.* **Say:** "Per-entity: the ledger is linearizable; like counts are eventual." → [Consistency patterns](../HLD/02-cap-consistency-availability/03-consistency-patterns.md), [Availability vs consistency](../HLD/02-cap-consistency-availability/02-availability-vs-consistency.md)

### 11. CP vs AP (under partition)

| Choose **CP** (refuse/err during partition) when… | Choose **AP** (serve possibly stale) when… |
|---|---|
| Wrong answer is worse than no answer (payments, locks, leader election, config) | Downtime is worse than staleness (shopping cart, feeds, DNS, session data) |
| You can retry/fail fast gracefully | Conflicts can be reconciled (LWW, CRDT, merge) |
| Coordination services, ledgers | Dynamo/Cassandra-style stores with tunable consistency |

**Default:** *"CAP only matters during a partition; otherwise think PACELC (latency vs consistency). Choose per feature."* → [CAP & PACELC](../HLD/02-cap-consistency-availability/01-cap-theorem.md)

### 12. Monolith vs microservices

| Choose **monolith (modular)** when… | Choose **microservices** when… |
|---|---|
| Small team, early product, unclear boundaries | Many teams need **independent deploy/scale/ownership** |
| Simpler ops, transactions, debugging, low latency in-process | Different scaling profiles/tech needs per component; strong isolation requirements |
| You can't yet afford platform investment (CI/CD, tracing, service mesh) | You already have mature DevOps, observability and clear domain boundaries |

**Default:** *Modular monolith first; extract services at proven seams (scaling hotspot, team boundary, different SLO) — strangler-fig approach.* **Costs of microservices:** network failures, distributed transactions, versioning, observability. → [Microservices](../HLD/04-load-balancing-and-app-layer/04-microservices-and-service-discovery.md), [Strangler fig](../HLD/10-cloud-design-patterns/01-design-and-implementation-patterns.md)

### 13. Kafka vs RabbitMQ vs SQS

| Choose… | when… |
|---|---|
| **Kafka** (log/stream) | High-throughput **event streaming**, replay, multiple independent consumers, ordering per key, stream processing, retention |
| **RabbitMQ** (broker/queue) | Complex **routing**, per-message ack, priorities, **task queues** with moderate throughput, low latency, flexible patterns (AMQP) |
| **SQS** (managed queue) | **Simple, fully managed** work queue on AWS; scale without ops; at-least-once; DLQ; FIFO variants for ordering (with limits) |

**Default:** *Task/work queue → SQS/RabbitMQ; event backbone, analytics, CDC, replayability → Kafka.* **Say:** "Do consumers need to *replay* or fan out the same events? Then a log (Kafka). Otherwise a queue is simpler." → [Message queues](../HLD/07-asynchronism/01-message-queues.md), [Kafka](../HLD/07-asynchronism/05-kafka-and-event-streaming.md)

### 14. Two-phase commit (2PC) vs Saga

| Choose **2PC** when… | Choose **Saga** when… |
|---|---|
| Few participants, same trust/org, **strict atomicity**, short transactions, XA-capable DBs | **Long-running** business flows across services; availability > atomicity |
| Latency/lock-holding is acceptable | Participants are heterogeneous (APIs, third parties) |
| Rare in microservices; common inside a distributed SQL DB | You can define **compensating actions** and tolerate intermediate states |

**Default:** *Avoid distributed transactions: keep a transaction within one service/DB; use saga (orchestrated for complex flows, choreographed for simple) + idempotency + outbox.* **Costs of saga:** visible intermediate states, compensation complexity. → [Saga & 2PC](../HLD/12-distributed-systems-advanced/02-distributed-transactions-saga-2pc.md)

### 15. B-tree vs LSM-tree storage engines

| Choose **B-tree** (Postgres/MySQL InnoDB) when… | Choose **LSM** (Cassandra/RocksDB/LevelDB) when… |
|---|---|
| **Read-heavy**, range scans, predictable low latency | **Write-heavy**, ingestion, time-series/logs |
| Transactions, in-place updates, mature tooling | Sequential writes needed; SSD wear/throughput; compression matters |
| Update-heavy random access | Can accept read amplification (mitigated by Bloom filters) and compaction I/O |

**Default:** *B-tree for OLTP relational workloads; LSM when write throughput dominates.* **Costs:** B-tree write amplification & random I/O; LSM compaction stalls & read amplification. → [SQL tuning & indexing](../HLD/05-databases/06-sql-tuning-and-indexing.md)

### 16. Synchronous vs asynchronous replication

| Choose **sync** when… | Choose **async** when… |
|---|---|
| **Zero data loss (RPO≈0)** is required (financial ledgers) | Latency/availability matter more; cross-region replicas |
| Replicas are close (low RTT) | You accept replication lag and potential loss on failover |
| You can tolerate write latency & reduced availability if replica is down | Read scaling via replicas is the main goal |

**Default:** *Semi-sync: sync to one nearby replica (durability) + async to others/regions.* **Say:** "Async gives stale reads on followers, so I'd route read-your-writes to the leader or use session tokens." → [Replication](../HLD/05-databases/03-replication.md)

### 17. Vertical vs horizontal scaling

| Choose **vertical** (scale up) when… | Choose **horizontal** (scale out) when… |
|---|---|
| Early stage; simplest fix; stateful DB primary | Need **capacity beyond one machine**, fault tolerance, elasticity |
| Workload doesn't partition easily | Workload is **stateless** or partitionable by key |
| Ops simplicity > cost | Commodity hardware/cloud autoscaling economics |

**Default:** *Scale up the database as long as it's cheap/simple; scale out stateless tiers immediately; shard only when single-node limits are proven.* → [Performance vs scalability](../HLD/01-foundations/03-performance-vs-scalability.md), [Horizontal scaling](../HLD/04-load-balancing-and-app-layer/03-horizontal-scaling.md)

### 18. Single-leader vs multi-leader vs leaderless replication

| Choose… | when… |
|---|---|
| **Single-leader** | Default; strong-ish consistency, simple conflict-free writes; read replicas for scale |
| **Multi-leader** | **Multi-region writes**/offline clients (collaboration, calendars); can resolve conflicts (LWW/CRDT/merge) |
| **Leaderless (Dynamo-style quorum)** | Very high availability, tunable consistency (`R+W>N`), tolerate node failures without failover |

**Default:** *Single-leader per shard; mention multi-leader/leaderless only if requirements say multi-region active-active or extreme availability.* **Costs:** conflict handling, read repair/hinted handoff complexity. → [Replication](../HLD/05-databases/03-replication.md), [Quorum/CRDT](../HLD/12-distributed-systems-advanced/06-gossip-quorum-crdt-and-cdc.md)

### 19. Range vs hash partitioning

| Choose **range** when… | Choose **hash** when… |
|---|---|
| **Range scans** matter (time-series, alphabetic, geographic) | **Even distribution**/point lookups matter |
| Data has natural ordering; you can manage hot ranges (split dynamically) | Avoiding hotspots from sequential keys |
| Sorted iteration (Bigtable/HBase/Spanner) | Dynamo/Cassandra-style (with consistent hashing) |

**Default:** *Hash for point-lookup workloads; range (possibly hash-prefixed/bucketed) for time-ordered scans.* **Pitfall:** monotonically increasing keys (timestamps, auto-increment IDs) in range partitioning create a hot last shard. → [Sharding](../HLD/05-databases/04-sharding-and-partitioning.md)

### 20. `hash(key) mod N` vs consistent hashing

| Choose **mod N** when… | Choose **consistent hashing** when… |
|---|---|
| Fixed cluster size; resharding is a planned offline migration | Nodes join/leave dynamically (caches, KV stores) |
| Simplicity | You want to move only ~1/N keys on membership change; add **virtual nodes** for balance |

**Default:** *Consistent hashing (with vnodes) or a directory of many logical shards for anything that must rebalance.* → [Consistent hashing in LB algorithms](../HLD/04-load-balancing-and-app-layer/02-load-balancing-algorithms.md), [Sharding](../HLD/05-databases/04-sharding-and-partitioning.md)

### 21. Normalisation vs denormalisation

| Choose **normalised** when… | Choose **denormalised** when… |
|---|---|
| **Write-heavy / integrity-critical**; avoid update anomalies | **Read-heavy**; joins are too slow/impossible across shards |
| Storage must be minimal; flexible ad-hoc queries | You can tolerate duplication and maintain it (CDC, events, materialised views) |
| Source-of-truth tables | Read models, feed/timeline caches, search indexes |

**Default:** *Normalised source of truth + denormalised read models derived asynchronously (CQRS-lite).* → [Federation & denormalisation](../HLD/05-databases/05-federation-and-denormalization.md), [CQRS/materialised view](../HLD/10-cloud-design-patterns/02-data-management-patterns.md)

### 22. Stateless vs stateful services

| Choose **stateless** when… | Choose **stateful** when… |
|---|---|
| You want trivial horizontal scaling, rolling deploys, easy failover | Latency demands local state (in-memory game rooms, WebSocket sessions, caches, matching engines) |
| State can live in a DB/cache/queue | Single-writer-per-entity simplifies correctness (actors, partitioned consumers) |

**Default:** *Stateless app tier; push state to dedicated stores; use **stateful-but-partitioned** designs (consistent hashing/sticky routing) only where latency/consistency needs it.* → [Horizontal scaling](../HLD/04-load-balancing-and-app-layer/03-horizontal-scaling.md)

### 23. L4 vs L7 load balancing

| Choose **L4** (TCP/UDP) when… | Choose **L7** (HTTP) when… |
|---|---|
| **Max throughput/low latency**; protocol-agnostic; TLS passthrough | **Content-based routing** (path/header), TLS termination, auth, retries, observability |
| Simple fan-in to many instances; DB/TCP services | Microservices, canary/weighted routing, gRPC/HTTP-2 aware balancing |

**Default:** *L4 at the edge/for raw throughput, L7 behind it for routing; many systems use both.* → [Load balancers](../HLD/04-load-balancing-and-app-layer/01-load-balancers.md)

### 24. CDN push vs pull

| Choose **pull** (origin pull) when… | Choose **push** when… |
|---|---|
| Large, long-tail catalogue; unpredictable access; low ops | **Small, predictable** hot set; big launches you want pre-warmed (software releases, live event assets) |
| First request can pay a miss | You need control over exactly what's on the edge; origin can't take miss storms |

**Default:** *Pull CDN with long TTLs + versioned URLs (cache-busting); pre-warm (push) for launches.* **Pitfall:** purge/invalidate cost; origin shield to prevent thundering herd. → [CDN](../HLD/03-networking-dns-cdn/02-content-delivery-networks.md)

### 25. Batch vs stream processing

| Choose **batch** when… | Choose **stream** when… |
|---|---|
| Latency of hours is fine; **complex, full-data** computations; simpler correctness/re-runs | You need **seconds-level freshness** (fraud, alerts, dashboards, recommendations) |
| Cost efficiency on large data, backfills | Continuous events; stateful windows; event-time handling |

**Default:** *Stream for freshness-critical paths, batch for completeness/backfill/reporting; reconcile the two.* → [Kafka & event streaming](../HLD/07-asynchronism/05-kafka-and-event-streaming.md), [Ad click aggregation](../HLD/13-case-studies/36-ad-click-aggregation.md)

### 26. Lambda vs Kappa architecture

| Choose **Lambda** (batch + speed layers) when… | Choose **Kappa** (stream-only, replay) when… |
|---|---|
| Batch gives authoritative accuracy; speed layer approximates; legacy batch stack exists | One codebase; replayable log (Kafka) with long retention; stream engine supports exactly-once |
| Two code paths acceptable | You want to avoid duplicated logic and reconcile complexity |

**Default:** *Prefer Kappa-style (single streaming pipeline + replay) if tooling allows; mention Lambda's dual-logic cost and reconciliation (see ad click aggregation).*

### 27. At-most-once vs at-least-once vs exactly-once

| Option | Choose when… |
|---|---|
| **At-most-once** | Loss is OK, duplicates are not (fire-and-forget metrics, notifications of low value) |
| **At-least-once + idempotent consumers** | **The practical default** — no loss, dedupe by key/version |
| **"Exactly-once"** | Only as *effectively once*: transactional writes (Kafka transactions, idempotent sinks, dedupe table); end-to-end claims need scrutiny |

**Default:** *At-least-once delivery + idempotent processing = effectively-once effects.* **Say:** "Exactly-once delivery doesn't exist across failure boundaries; exactly-once *effects* do." → [Idempotent operations](../HLD/07-asynchronism/04-idempotent-operations.md)

### 28. Optimistic vs pessimistic locking

| Choose **optimistic** (version/CAS) when… | Choose **pessimistic** (row/distributed locks) when… |
|---|---|
| Conflicts are **rare**; read-mostly; want high concurrency | Conflicts are **frequent** (hot rows: last ticket, flash sale); retries would thrash |
| Short transactions; retry is cheap | Operations are long or have side effects that are costly to redo |

**Default:** *Optimistic by default (`UPDATE … WHERE version = ?`); pessimistic/queue-serialised for known hot spots (single-writer partition per item).* → [Transactions & isolation](../HLD/05-databases/07-transactions-and-isolation.md), [Distributed locking](../HLD/12-distributed-systems-advanced/05-distributed-locking-and-id-generation.md)

### 29. TTL vs event-driven cache invalidation

| Choose **TTL** when… | Choose **explicit invalidation** when… |
|---|---|
| Staleness of seconds–minutes is acceptable; simplicity | Freshness matters (price, permissions); you can hook writes/CDC |
| Many keys, hard to track dependencies | Few keys, clear dependency (key → entity) |

**Default:** *Both: explicit invalidation on writes + TTL (with jitter) as a safety net.* **Pitfalls:** synchronised expiry → stampede; invalidation races (use delete-after-write, versioned keys). → [Eviction & invalidation](../HLD/06-caching/03-eviction-and-invalidation.md)

### 30. LRU vs LFU (vs FIFO/TTL)

| Choose **LRU** when… | Choose **LFU** when… |
|---|---|
| Access has **temporal locality**; simple, widely supported | **Stable popularity** distribution (hot items stay hot); scan-resistance needed |
| Workload shifts over time | You can afford counters (use TinyLFU/aging to avoid stale-hot items) |

**Default:** *LRU (or approximate LRU/CLOCK); consider TinyLFU/windowed LFU for caches suffering scans or heavy-tail popularity.* → [Eviction](../HLD/06-caching/03-eviction-and-invalidation.md)

### 31. Token bucket vs sliding window (rate limiting)

| Choose **token bucket** when… | Choose **sliding window (log/counter)** when… |
|---|---|
| Allow **bursts** up to capacity with steady refill; memory O(1)/key | Need **precise** "N per rolling window" semantics |
| API platforms (burst tolerant) | Strict fairness; accept more memory (log) or approximation (sliding counter) |

**Alternatives:** fixed window (simple, boundary burst problem), leaky bucket (smooths output). **Default:** *Token bucket per key in Redis (atomic Lua).* → [Rate limiter](../HLD/13-case-studies/03-rate-limiter.md)

### 32. Auto-increment vs UUID vs Snowflake-style IDs

| Choose… | when… |
|---|---|
| **Auto-increment** | Single DB, simple, compact, ordered; reveals volume/enumerable |
| **UUIDv4** | Decentralised generation, unguessable; but 128-bit and **random → poor B-tree locality** |
| **Snowflake / UUIDv7 / ULID** | **Distributed, roughly time-ordered, compact (64-bit for Snowflake)**, index-friendly |

**Default:** *Snowflake-style or UUIDv7 for distributed systems; auto-increment inside a single DB.* **Pitfall:** clock skew/regression for time-based IDs; worker-id assignment. → [ID generation](../HLD/12-distributed-systems-advanced/05-distributed-locking-and-id-generation.md), [Unique ID generator](../HLD/13-case-studies/06-unique-id-generator.md)

### 33. JWT (stateless tokens) vs server-side sessions

| Choose **JWT** when… | Choose **server sessions** when… |
|---|---|
| **Stateless verification** across many services; mobile/API clients | **Immediate revocation**, simple logout, small number of services |
| Short-lived access tokens + refresh tokens | Sensitive apps needing server-controlled state |

**Default:** *Short-lived JWT access tokens (minutes) + rotating refresh tokens stored server-side (revocable); sessions for first-party web apps.* **Risks:** JWT revocation, token theft; never put secrets in JWT. → [Security patterns](../HLD/11-reliability-resiliency-security/03-security-patterns.md)

### 34. Object vs block vs file storage

| Choose… | when… |
|---|---|
| **Object (S3)** | Images/video/backups, massive scale, cheap, HTTP access, immutable-ish blobs, CDN origin |
| **Block (EBS)** | Databases/VM disks needing **low-latency random I/O** |
| **File (NFS/EFS)** | Shared POSIX filesystem semantics across servers |

**Default:** *User media and large blobs → object storage; metadata → DB; DB volumes → block.* → [Object storage case study](../HLD/13-case-studies/33-object-storage-s3.md)

### 35. Redis vs Memcached

| Choose **Redis** when… | Choose **Memcached** when… |
|---|---|
| Rich data structures (sorted sets, lists, streams, pub/sub), persistence, replication, Lua, locks/rate limits | Pure, **simple, multi-threaded key-value cache** at very high throughput |
| You'll reuse it for leaderboards, queues, counters | Large uniform values, minimal feature needs |

**Default:** *Redis.* **Say:** "Redis gives me data structures and replication; I'll use cluster mode for sharding." → [Redis & distributed caching](../HLD/06-caching/04-redis-and-distributed-caching.md)

### 36. Relational DB vs search engine (Elasticsearch/OpenSearch) for search

| Choose **DB (full-text in Postgres)** when… | Choose **search engine** when… |
|---|---|
| Small–medium scale, modest relevance needs; avoid another system | Relevance ranking, facets, fuzzy/typo tolerance, autocomplete, large corpora |
| Strong consistency with source data is simple | You can tolerate **eventual** indexing (via CDC) and operate another cluster |

**Default:** *Start with DB search if scope is small; otherwise a search index fed by CDC — the DB stays source of truth, the index is derived.* → [Search engine case study](../HLD/13-case-studies/27-search-engine.md)

### 37. Precompute / materialise vs compute on demand

| Choose **precompute** when… | Choose **on-demand** when… |
|---|---|
| Reads ≫ writes; expensive computation; strict latency | Data changes fast; personalised; few reads per item; storage costly |
| Predictable access patterns (leaderboards, timelines, top-K) | Long-tail queries; ad-hoc analytics |

**Default:** *Precompute the head (popular), compute the tail on demand, cache results.* **Cost:** staleness & storage; recomputation pipeline. → [Materialized view](../HLD/10-cloud-design-patterns/02-data-management-patterns.md)

### 38. Active-passive vs active-active

| Choose **active-passive** when… | Choose **active-active** when… |
|---|---|
| Simpler, strong consistency, acceptable failover time (minutes) | **Near-zero RTO**, global low latency, capacity in all regions |
| Cost-sensitive (standby can be smaller) | You can handle **conflicts**, data partitioning/home regions, and complexity |

**Default:** *Active-passive within a region/AZ pair for stateful tiers; active-active for stateless tiers; global active-active only with clear need and partitioned data ownership.* → [Availability patterns](../HLD/02-cap-consistency-availability/04-availability-patterns.md), [High availability](../HLD/11-reliability-resiliency-security/01-high-availability-patterns.md)

### 39. Single-region vs multi-region

| Choose **single-region (multi-AZ)** when… | Choose **multi-region** when… |
|---|---|
| Most users in one geography; cost/complexity matter; AZ-level failures suffice | Global users needing low latency; regulatory data residency; survive a region outage |
| RPO/RTO targets met with multi-AZ | Business-critical SLA (e.g., 99.99%+) justifies the cost |

**Default:** *Multi-AZ first; add a DR region (warm standby) next; full multi-region active-active last.* **Hidden costs:** cross-region data consistency, egress costs, operational complexity. → [High availability](../HLD/11-reliability-resiliency-security/01-high-availability-patterns.md)

### 40. Managed service vs self-hosted (build vs buy)

| Choose **managed/buy** when… | Choose **self-host/build** when… |
|---|---|
| Not a core differentiator; small team; need speed to market | Unique requirements, scale economics, vendor lock-in/regulatory limits |
| Operational burden (patching, backups, HA) is high | You have the expertise & on-call capacity; cost at scale favours owning |

**Default:** *Managed unless a concrete constraint (cost at scale, features, compliance) says otherwise — and say what you'd be signing up to operate.*

---

### Bonus: 10 quick-fire trade-offs

| Decision | One-line default |
|---|---|
| **Orchestration vs choreography** (sagas) | Orchestrate complex flows needing visibility/timeouts; choreograph simple event reactions. |
| **Event sourcing vs CRUD** | CRUD by default; event-source where audit/replay/temporal queries are core (ledgers). |
| **Geohash vs quadtree vs S2/H3** | Geohash/H3 for simple cell-based indexing; quadtree for adaptive density; S2 for global spherical accuracy. |
| **Exact vs approximate counting** | Approximate (HLL/CMS) for analytics at scale; exact for billing/inventory. |
| **HTTP/1.1 vs HTTP/2 vs HTTP/3** | HTTP/2 default; HTTP/3 (QUIC) for lossy mobile networks. |
| **TCP vs UDP** | TCP default; UDP for real-time media/games with app-level loss handling. |
| **Retry vs fail fast** | Retry idempotent ops with capped exponential backoff + jitter + budgets; fail fast otherwise. |
| **Circuit breaker vs just timeouts** | Both: timeouts bound waiting; breakers stop hammering a failing dependency. |
| **Cell-based vs shared architecture** | Cells limit blast radius at hyperscale; shared pool is cheaper until blast radius hurts. |
| **Embedding retrieval vs keyword search** | Hybrid (BM25 + vector) beats either alone for RAG/search. |

## 5. How to apply this in the room

1. **Name the decision** ("this is a push-vs-pull problem").
2. **State the deciding requirement** with a number ("fan-out of 10⁷ for celebrities").
3. **Pick** and **state the cost**.
4. **Offer the switch condition** ("if write volume 10×, I'd move to LSM-based storage").
5. Keep it to **~30–45 seconds** per trade-off — then move on.

## 6. Common pitfalls

- Naming a technology without naming the **alternative you rejected**.
- Treating trade-offs as binary rather than **hybrid** (push+pull, SQL+NoSQL, sync+async).
- **Over-engineering:** adopting multi-region/microservices/Kafka without a requirement.
- Quoting a "best practice" without conditions ("always use microservices").
- Ignoring **operational cost** (who runs it? how does it fail? how do we debug it?).
- Forgetting that decisions **interact** (async → eventual consistency → idempotency → dedupe tables).

## 7. Interview question bank

| # | Question | Level | Where it shows up | What a strong answer covers |
|---|---|---|---|---|
| 1 | "SQL or NoSQL for this?" | All | Data model | Access patterns, scale, consistency, hybrid approach |
| 2 | "Why a queue here instead of a direct call?" | Mid | HLD | Decoupling, buffering, retries — and costs (eventual, duplicates) |
| 3 | "Would you use microservices?" | Mid–Senior | Architecture | Team/scale/ops constraints, modular monolith, strangler |
| 4 | "Strong or eventual consistency for X?" | Mid | Consistency | Per-entity reasoning, user-visible effects, mitigations (RYW) |
| 5 | "Kafka or RabbitMQ?" | Senior | Messaging | Log vs queue, replay, throughput, routing, ops burden |
| 6 | "How do you do a multi-service transaction?" | Senior | Payments/orders | Avoid 2PC; saga, outbox, idempotency, compensation |
| 7 | "Active-active or active-passive?" | Senior–Staff | Reliability | RTO/RPO, conflict handling, cost, data ownership |
| 8 | "When would this design stop working?" | Senior | Wrap-up | Name the bottleneck and the switch point |
| 9 | "What would you simplify if the team were 3 people?" | Staff | Pragmatism | Managed services, monolith, fewer moving parts |

## 8. Worked answers

### Q: "Design the data layer for a ticket-booking site's seat inventory. Optimistic or pessimistic locking?"

**Model answer:** "Most seats see low contention, but a hot show on sale day creates extreme contention on the same rows. I'd default to **optimistic** concurrency (`UPDATE seats SET status='HELD', hold_id=?, expires_at=? WHERE seat_id=? AND status='AVAILABLE'` and check the affected row count) because it's lock-free and scales for the cold majority. For the hot-event window, retries would thrash, so I'd serialise by partitioning seat-state ownership per event (single-writer queue or a Redis `SETNX`-style hold with TTL), with an expiry sweeper releasing abandoned holds. Cost: more moving parts for hot events, so I'd gate that path behind a waiting room." **Follow-ups:** *"Where do payments fit?"* → hold seat (TTL), take payment via saga, confirm or release; *"What if Redis loses the hold?"* → DB remains the source of truth; confirm step re-validates with a conditional update.

### Q: "Your feed has 200 M DAU; some users have 50 M followers. Push or pull?"

**Model answer:** Neither alone: **hybrid**. For ordinary users (≤ ~10⁵ followers), fan-out-on-write into per-user timeline caches so reads are O(1). For celebrities, skip fan-out and merge their recent posts into the timeline at read time from a hot per-celebrity cache. Quantify: a 50 M-follower post under push = 50 M writes — at 100 K writes/s that's ~8 minutes of delay and a spike on Redis/DB; under pull, one write and read-time merge of a few celebrity lists (cached, bounded). Cost: slightly higher read-path p99 and extra code; threshold tunable. See [News feed](../HLD/13-case-studies/10-news-feed-twitter.md).

### Q: "Why not just use Kafka for everything?"

**Model answer:** Kafka excels as a durable, replayable, partitioned log for high-throughput streams, but for simple task queues it adds ops overhead and lacks per-message ack/retry/priority semantics (consumers track offsets; a slow message blocks its partition — need retry topics/DLQs). For request/response flows it's the wrong tool. I'd use SQS/RabbitMQ for task queues, Kafka as the event backbone/CDC/analytics log, and keep sync calls on the user-facing critical path.

## 9. Interviewer's perspective

- **Probing:** do you understand *why* options exist and the conditions that flip the choice?
- 🟢 **Green flags:** states drivers/numbers; names the rejected alternative and its cost; proposes hybrids; mentions operational burden; knows when defaults fail.
- 🔴 **Red flags:** dogmatic ("always microservices", "NoSQL scales"); no alternative mentioned; can't explain the downside of their own choice.
- **Typical follow-up chain:** *"Why not B?" → "When would B win?" → "What breaks first with your choice?" → "How would you migrate?"*

## 10. Cheat sheet

1. **Default stack:** stateless services + Postgres + Redis cache + queue + CDN + object storage.
2. **Sync on the critical path, async for the rest** (idempotent consumers).
3. **Strong consistency for money/inventory, eventual for social/analytics.**
4. **Hybrid beats pure:** push+pull, SQL+NoSQL, batch+stream.
5. **Avoid 2PC across services — use sagas + outbox + idempotency.**
6. **Hash for point lookups, range for scans; consistent hashing when nodes change.**
7. **Kafka for logs/replay, SQS/RabbitMQ for work queues.**
8. **Optimistic by default; pessimistic/serialise for hot rows.**
9. **Modular monolith first; microservices at proven seams.**
10. **Always state the cost and the switch condition.**

## 11. Further reading

- [Designing Data-Intensive Applications](https://dataintensive.net/) — Kleppmann (replication, partitioning, transactions, consistency, stream processing).
- [AlgoMaster: System Design Top 15 Trade-offs](https://blog.algomaster.io/p/system-design-top-15-trade-offs) and the ByteByteGo [system-design-101](https://github.com/ByteByteGoHq/system-design-101) visual explainers.
- [System Design Primer](https://github.com/donnemartin/system-design-primer) — SQL vs NoSQL, caching strategies, sync vs async, CAP.
- [karanpratapsingh/system-design](https://github.com/karanpratapsingh/system-design) — comparisons for REST/GraphQL/gRPC, SQL vs NoSQL, L4 vs L7, etc.
- Companion files: [Numbers cheatsheet](05-numbers-and-formulas-cheatsheet.md) · [HLD bank](02-hld-question-bank.md) · [Interviewer's perspective](07-interviewer-perspective.md).
