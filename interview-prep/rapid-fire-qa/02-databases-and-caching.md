# Rapid-Fire Q&A 02 — Databases & Caching

> **Roadmap nodes:** RDBMS · SQL vs NoSQL · Key-Value / Document / Wide-Column / Graph · Replication (master-slave, master-master) · Sharding · Federation · Denormalization · SQL Tuning · Caching (client, CDN, web server, database, application) · Cache-Aside · Write-Through · Write-Behind · Refresh-Ahead
> **How to use:** cover the answer, say it out loud, then check. 🟢 basic · 🟡 intermediate · 🔴 advanced. Back to [index](./README.md).

---

## 1. SQL vs NoSQL & ACID/BASE

**Q1. 🟢 SQL vs NoSQL — how do you choose?**
SQL: structured/relational data, joins, ad-hoc queries, strong transactions, mature tooling. NoSQL: flexible schema, horizontal scale-out, very high write throughput, specific access patterns (key lookup, documents, graph, time-series). Default to a relational DB unless scale/access-pattern evidence says otherwise.
Deep-dive: [../../HLD/05-databases/01-sql-vs-nosql.md](../../HLD/05-databases/01-sql-vs-nosql.md)

**Q2. 🟢 Expand ACID.**
Atomicity (all-or-nothing), Consistency (invariants preserved), Isolation (concurrent txns don't interfere), Durability (committed data survives crashes — WAL/fsync).
Deep-dive: [../../HLD/05-databases/07-transactions-and-isolation.md](../../HLD/05-databases/07-transactions-and-isolation.md)

**Q3. 🟢 What is BASE?**
Basically Available, Soft state, Eventually consistent — the NoSQL-style alternative trading immediate consistency for availability and scale.

**Q4. 🟡 "NoSQL doesn't support transactions" — true?**
Outdated. MongoDB has multi-document ACID transactions; DynamoDB has TransactWriteItems; Spanner/CockroachDB are distributed SQL. But cross-shard transactions cost latency, so NoSQL schemas are designed to keep a transaction within one partition/document.

**Q5. 🟡 Why can't you just shard Postgres and call it a day?**
You'd lose cross-shard joins, foreign keys, and transactions (need 2PC/sagas), complicate schema migrations, rebalancing, and global unique IDs. Use Citus/Vitess/Cockroach or push sharding into a layer only after replicas/caching/partitioning are exhausted.

**Q6. 🟡 When would you pick a relational DB for a social network?**
Users/profile/relationships/billing with transactions and integrity → relational. Feed/timeline, activity logs → wide-column/KV. Friend-of-friend traversals → graph or precomputed adjacency lists. Polyglot persistence is normal.

**Q7. 🔴 You're asked "SQL or NoSQL for an e-commerce platform?" Give the answer shape.**
Split by data: orders/payments/inventory → relational (ACID); product catalog (variable attributes, read-heavy) → document DB + search index; cart/session → KV store (Redis/Dynamo); recommendations → graph/vector/offline store; analytics → columnar warehouse. Explain sync paths via CDC.

## 2. NoSQL types

**Q8. 🟢 Name the four main NoSQL families with an example each.**
Key-Value (Redis, DynamoDB), Document (MongoDB, Couchbase), Wide-Column (Cassandra, HBase, Bigtable), Graph (Neo4j, Neptune). Plus time-series, search, vector.
Deep-dive: [../../HLD/05-databases/02-nosql-types.md](../../HLD/05-databases/02-nosql-types.md)

**Q9. 🟡 When is a key-value store the right choice?**
Simple get/put by key at huge scale and low latency: sessions, carts, feature flags, caches, rate-limit counters. Can't query by value without secondary indexes (or you design them yourself).

**Q10. 🟡 Document store pros/cons?**
Pros: schema flexibility, data locality (one read fetches the aggregate), natural JSON mapping. Cons: duplicated data, weaker joins, updates on large docs are costly, easy to create unbounded arrays.

**Q11. 🟡 How does a wide-column store (Cassandra) organise data?**
Partition key decides the node; clustering columns sort rows within a partition; reads are efficient only when you supply the partition key. Model tables per query ("query-first" design) and denormalise.

**Q12. 🔴 Why are Cassandra writes so fast?**
Append-only: write to commit log (sequential) + in-memory memtable, flush to immutable SSTables, compaction later. No read-before-write, no random disk I/O on write. The price: read amplification (check multiple SSTables; bloom filters reduce it) and compaction I/O.

**Q13. 🟡 When do you need a graph database?**
When relationships are first-class and queries traverse many hops (friends-of-friends, fraud rings, recommendations, knowledge graphs). In SQL, N-hop self-joins explode; graph DBs use index-free adjacency.

**Q14. 🟡 What are time-series, search, and vector databases for?**
Time-series (InfluxDB, Timescale, Prometheus TSDB): append-heavy timestamped metrics with downsampling/retention. Search (Elasticsearch/OpenSearch): inverted index, relevance, full-text. Vector (pgvector, Pinecone, FAISS): ANN similarity over embeddings.

**Q15. 🟡 DynamoDB partition design: what makes a good partition key?**
High cardinality, uniform access distribution, matches the main query. Avoid hot keys (e.g. `date` or `status`). Use write sharding (suffix 0–N), composite keys, and GSIs for alternate access patterns (eventually consistent).

**Q16. 🔴 Your DynamoDB table throttles even though provisioned capacity is under-used. Why?**
Hot partition: capacity is per-partition (e.g. ~1000 WCU / 3000 RCU limit), so skewed keys throttle while the table-wide total looks fine. Fix: better key design, write sharding, caching (DAX), adaptive capacity/on-demand.

## 3. Replication

**Q17. 🟢 Why replicate a database?**
Availability (failover), read scalability, lower read latency via geo-replicas, backups without load on primary.
Deep-dive: [../../HLD/05-databases/03-replication.md](../../HLD/05-databases/03-replication.md)

**Q18. 🟢 Master-slave (leader-follower) vs master-master?**
Leader-follower: writes to leader, reads from followers; simple, writes don't scale. Multi-leader: writes accepted at multiple nodes (multi-region); needs conflict resolution, risks inconsistency, and is operationally harder.

**Q19. 🟡 Sync vs async vs semi-sync replication?**
Sync: leader waits for follower ack — no data loss but higher latency and availability dependence on follower. Async: fast, but loss window on failover. Semi-sync: wait for at least one follower (best compromise).

**Q20. 🟡 What is replication lag and what problems does it cause?**
Delay between a write on leader and visibility on follower. Causes read-your-writes violations, non-monotonic reads, stale reads after delete. Mitigate: read from leader after write, monitor lag, causal tokens.

**Q21. 🟡 How does leaderless replication (Dynamo-style) work?**
Client/coordinator writes to W of N replicas and reads from R; read repair, hinted handoff, and anti-entropy (Merkle trees) fix divergence. No failover step, tolerates node failures well.
Deep-dive: [../../HLD/12-distributed-systems-advanced/06-gossip-quorum-crdt-and-cdc.md](../../HLD/12-distributed-systems-advanced/06-gossip-quorum-crdt-and-cdc.md)

**Q22. 🟡 Walk through leader failover and its pitfalls.**
Detect failure (heartbeat timeout) → elect/promote the most up-to-date follower → reconfigure clients/other followers → old leader must step down. Pitfalls: lost un-replicated writes, split brain, timeout too short (flapping) or too long (long outage), auto-increment ID reuse.

**Q23. 🟡 Statement-based vs row-based vs WAL shipping replication?**
Statement: ships SQL (non-deterministic functions break). Row-based (logical): ships changed rows — safer and enables CDC. WAL/physical: ships byte-level log, exact replica but version-coupled.

**Q24. 🔴 Replica lag spikes to 10 minutes during nightly batch. What do you do?**
A big single-threaded apply on followers (or long transaction/DDL) is the usual cause. Chunk the batch into smaller transactions, throttle, use parallel apply (multi-threaded replication), and add lag-aware routing so replicas past a threshold are removed from the read pool.

**Q25. 🟡 What's the downside of multi-master across regions?**
Conflict handling (LWW losing data, CRDT/app-merge), higher write latency if sync, auto-increment ID collisions (use UUID/Snowflake or partitioned ranges), and invariants like uniqueness that can't be enforced locally.

## 4. Sharding & partitioning

**Q26. 🟢 What is sharding and why do it?**
Horizontal partitioning of data across multiple DB nodes by a shard key so each holds a subset — scales storage and write throughput beyond a single machine.
Deep-dive: [../../HLD/05-databases/04-sharding-and-partitioning.md](../../HLD/05-databases/04-sharding-and-partitioning.md)

**Q27. 🟡 Range vs hash vs directory-based sharding?**
Range: supports range scans, but hotspots (monotonic keys). Hash: even spread, bad range queries, resharding pain (fixed by consistent hashing). Directory/lookup: maximum flexibility (move any key) but the lookup service is a SPOF/bottleneck.

**Q28. 🟡 How do you choose a shard key?**
High cardinality, even distribution, aligned with the dominant query (so queries hit one shard), stable (doesn't change), and avoids monotonic-increasing patterns. E.g. `user_id` for user-centric apps; `tenant_id` for SaaS.

**Q29. 🟡 What is a hot shard and how do you fix it?**
One shard receiving disproportionate traffic (celebrity user, viral item, time-based key). Fixes: key salting/sub-sharding hot keys, caching, split the shard, isolate heavy tenants, hash instead of range.

**Q30. 🟡 Explain consistent hashing and virtual nodes.**
Hash nodes and keys onto a ring; a key belongs to the next node clockwise. Adding/removing a node remaps only ~1/N of keys. Virtual nodes (many tokens per physical node) balance load and allow weighted capacity.

**Q31. 🟡 How do you reshard live with no downtime?**
Pre-split into many logical shards (e.g. 1024) mapped to few physical nodes, so resharding = moving logical shards. Use dual writes or CDC to copy, verify checksums, flip routing atomically, then clean up. (Vitess, Citus, Cassandra do this.)

**Q32. 🟡 How do cross-shard queries and joins work?**
Scatter-gather (fan out to all shards then merge; latency = slowest shard), global secondary index, denormalised copies, or a search/analytics store fed by CDC. Design to avoid them in OLTP.

**Q33. 🔴 Auto-increment IDs on sharded DB — what goes wrong and what are alternatives?**
Collisions and hot-spotting. Use Snowflake-style IDs (timestamp + machine + sequence), ULIDs/UUIDv7 (time-sortable), or ticket-server ranges.
Deep-dive: [../../HLD/12-distributed-systems-advanced/05-distributed-locking-and-id-generation.md](../../HLD/12-distributed-systems-advanced/05-distributed-locking-and-id-generation.md)

**Q34. 🟡 Partitioning vs sharding?**
Partitioning is splitting a table into parts (often within one DB instance, e.g. by month for pruning/retention). Sharding places partitions on *different* servers. Vertical partitioning splits columns/tables; horizontal splits rows.

**Q35. 🟡 Disadvantages of sharding?**
Complexity, lost joins/transactions, rebalancing, operational overhead (backups per shard), uneven load, application-level routing, harder analytics.

**Q36. 🟡 How is sharding different from replication?**
Replication copies the *same* data to multiple nodes (availability, read scale). Sharding splits *different* data across nodes (capacity, write scale). Real systems do both: each shard is a replica set.

## 5. Federation & denormalization

**Q37. 🟢 What is federation (functional partitioning)?**
Split databases by function — users DB, products DB, orders DB — instead of one monolith. Smaller DBs, better cache locality, parallel writes; cross-DB joins need application logic.
Deep-dive: [../../HLD/05-databases/05-federation-and-denormalization.md](../../HLD/05-databases/05-federation-and-denormalization.md)

**Q38. 🟢 What is denormalization and when is it used?**
Duplicating data to avoid joins and speed up reads. Use in read-heavy systems where joins are the bottleneck. Cost: more storage, write amplification, risk of inconsistency (must update copies).

**Q39. 🟡 Normalisation levels — what are 1NF, 2NF, 3NF in one line each?**
1NF: atomic values, no repeating groups. 2NF: no partial dependency on part of a composite key. 3NF: no transitive dependency — non-key attributes depend only on the key ("the key, the whole key, nothing but the key").

**Q40. 🟡 How do you keep denormalised data consistent?**
Update in the same transaction, use triggers/materialized views, event-driven updates (CDC/outbox), or periodically rebuild; accept bounded staleness where fine.

**Q41. 🟡 Materialized view vs plain view?**
View = stored query re-executed on each use. Materialized view = precomputed stored result, refreshed on schedule/trigger — fast reads, stale until refresh.
Deep-dive: [../../HLD/10-cloud-design-patterns/02-data-management-patterns.md](../../HLD/10-cloud-design-patterns/02-data-management-patterns.md)

## 6. SQL tuning & indexing

**Q42. 🟢 What is an index and what does it cost?**
A sorted auxiliary structure (usually B+ tree) giving O(log n) lookups instead of full scans. Costs: storage, slower writes (every index updated), planner choices.
Deep-dive: [../../HLD/05-databases/06-sql-tuning-and-indexing.md](../../HLD/05-databases/06-sql-tuning-and-indexing.md)

**Q43. 🟡 B-tree vs LSM-tree storage engines?**
B-tree (Postgres, MySQL InnoDB): in-place updates, read-optimised, predictable reads, write amplification via page rewrites. LSM (Cassandra, RocksDB): append + compaction, write-optimised, higher read/space amplification.

**Q44. 🟡 Clustered vs non-clustered index?**
Clustered: table rows are physically ordered by key (InnoDB primary key); one per table. Non-clustered: separate structure with pointers (PK or row id) to rows — an extra lookup unless "covering".

**Q45. 🟡 Composite index column order — how do you choose?**
Leftmost-prefix rule: index on (a,b,c) serves filters on a, a+b, a+b+c, not b alone. Put equality columns first, then range columns, ideally by selectivity and query patterns.

**Q46. 🟡 What is a covering index?**
An index containing all columns the query needs, so it is answered from the index alone (index-only scan) without touching the table.

**Q47. 🟡 Why isn't my index used?**
Function on the column (`WHERE LOWER(email)=...`), implicit type cast, leading wildcard `LIKE '%x'`, low selectivity (planner prefers seq scan), stale statistics, OR conditions, composite order mismatch. Use `EXPLAIN (ANALYZE)`.

**Q48. 🟢 What is the N+1 query problem?**
Fetching a list (1 query) then querying per item (N queries). Fix with JOINs, `IN (...)` batch loading, eager loading/DataLoader.

**Q49. 🟡 A query suddenly became 100× slower after data growth. Steps?**
Run EXPLAIN ANALYZE; look for seq scans, bad row estimates (ANALYZE stats), missing/ineffective index, large sorts spilling to disk, lock waits; check plan change, bloat/vacuum, parameter sniffing. Fix with index, rewrite, partition, or cache.

**Q50. 🟡 OFFSET pagination vs keyset (cursor) pagination?**
OFFSET N scans and discards N rows → O(N), unstable under inserts. Keyset (`WHERE id < last ORDER BY id LIMIT 20`) uses the index, O(log n) and stable. Downside: no random page jump.

**Q51. 🟢 Why use connection pooling?**
Opening connections is expensive (TCP, TLS, auth, process per connection in Postgres). Pools reuse a bounded set, protecting the DB from connection storms (PgBouncer, HikariCP).

**Q52. 🟡 What is the optimal pool size?**
Smaller than most expect: roughly `cores × 2 + effective spindles` per DB, shared across all app instances. Too big → context switching and lock contention; total = instances × pool size ≤ DB max connections.

**Q53. 🟡 Write-heavy table is slow. What are your options?**
Drop unused indexes, batch inserts, async writes via queue, partition by time, use LSM/append-friendly store, tune WAL/fsync (understanding durability trade-offs), shard.

**Q54. 🟡 Why avoid `SELECT *`?**
Extra I/O/network, defeats covering indexes, breaks on schema change. Select only needed columns.

**Q55. 🟡 How do you do online schema migrations safely?**
Expand/contract: add nullable column → dual write → backfill in batches → switch reads → drop old. Use tools (gh-ost, pt-online-schema-change, Postgres concurrent index builds). Avoid long table locks.

## 7. Transactions & isolation

**Q56. 🟢 List isolation levels and the anomalies each prevents.**
Read Uncommitted (dirty reads possible) → Read Committed (prevents dirty reads) → Repeatable Read (prevents non-repeatable reads; phantoms in the standard) → Serializable (prevents all). Snapshot isolation prevents most but allows write skew.
Deep-dive: [../../HLD/05-databases/07-transactions-and-isolation.md](../../HLD/05-databases/07-transactions-and-isolation.md)

**Q57. 🟡 What is MVCC?**
Multi-Version Concurrency Control: writers create new row versions; readers see a consistent snapshot without blocking writers. Needs garbage collection (VACUUM in Postgres, purge in InnoDB).

**Q58. 🔴 Explain write skew with an example.**
Two on-call doctors each check "at least 2 on call" then both go off call → zero on call. Each txn reads the same snapshot and writes different rows; snapshot isolation allows it. Fix: SERIALIZABLE, `SELECT ... FOR UPDATE` on the guarding rows, or constraints.

**Q59. 🟡 Optimistic vs pessimistic locking?**
Pessimistic: lock rows first (`SELECT FOR UPDATE`) — safe under high contention, risks deadlock/blocking. Optimistic: read a version, update `WHERE version=?`, retry on conflict — great for low contention, wasteful for hot rows.

**Q60. 🟡 What causes deadlocks and how are they avoided?**
Cycles of transactions waiting on each other's locks. Avoid: consistent lock ordering, short transactions, lower isolation where acceptable, retry on deadlock-victim errors, indexed access to reduce lock range.

**Q61. 🟡 How do you prevent overselling the last item in inventory?**
Atomic conditional update: `UPDATE stock SET qty=qty-1 WHERE id=? AND qty>0` (check affected rows), or `SELECT FOR UPDATE`, or a reservation with TTL; on distributed stores use conditional writes/CAS.

**Q62. 🟡 What is two-phase commit and its drawback?**
Coordinator asks all participants to prepare (vote), then commit/abort. Blocking: if the coordinator dies after prepare, participants hold locks indefinitely; latency and availability suffer. Prefer sagas for cross-service flows.
Deep-dive: [../../HLD/12-distributed-systems-advanced/02-distributed-transactions-saga-2pc.md](../../HLD/12-distributed-systems-advanced/02-distributed-transactions-saga-2pc.md)

**Q63. 🟡 What is WAL (write-ahead log) and why?**
Changes are appended to a sequential log and fsynced before data pages are modified; on crash the DB replays the log. Provides durability + atomicity, and powers replication/CDC.

## 8. Caching fundamentals & layers

**Q64. 🟢 Why cache?**
Reduce latency, offload databases/origins, absorb spikes, cut cost. Works because of locality of reference and skewed (Zipf-like) access.
Deep-dive: [../../HLD/06-caching/01-caching-fundamentals-and-layers.md](../../HLD/06-caching/01-caching-fundamentals-and-layers.md)

**Q65. 🟢 Name the caching layers from client to database.**
Client (browser/app) → CDN → web server/reverse proxy (Nginx, Varnish) → application cache (Redis/Memcached, in-process) → database cache (buffer pool, query cache).

**Q66. 🟡 HTTP caching headers you should know?**
`Cache-Control` (max-age, no-store, private/public, s-maxage, stale-while-revalidate), `ETag`/`If-None-Match` and `Last-Modified` for conditional requests (304), `Vary` for keyed variants.

**Q67. 🟡 In-process cache vs distributed cache?**
In-process (Caffeine, Guava): nanosecond access, no network, but per-instance duplication and inconsistent across nodes. Distributed (Redis): shared, consistent view, bigger, but network hop. Often combine as L1 + L2.

**Q68. 🟡 Redis vs Memcached?**
Memcached: simple KV, multi-threaded, pure cache, LRU. Redis: rich data types (hash, list, set, zset, streams), persistence, replication, Lua, pub/sub, single-threaded core command execution (I/O threads since 6.0), clustering.
Deep-dive: [../../HLD/06-caching/04-redis-and-distributed-caching.md](../../HLD/06-caching/04-redis-and-distributed-caching.md)

**Q69. 🟡 What do you cache — and what do you not?**
Cache read-heavy, expensive, slow-changing, tolerant-of-staleness data (profiles, catalog, rendered fragments, computed aggregates). Don't cache highly volatile, tiny-to-compute, or consistency-critical data (balances) without careful invalidation.

**Q70. 🟡 What is cache hit ratio and why does 95%→99% matter?**
hits/(hits+misses). Backend load = (1−hit) × traffic: at 95% DB sees 5%; at 99% it sees 1% → 5× less DB load. Small ratio gains matter a lot at high hit rates.

## 9. Caching strategies

**Q71. 🟢 Explain cache-aside.**
App checks cache; on miss reads DB, populates cache, returns. Writes go to DB and invalidate (delete) the cache key. Resilient to cache failure, only caches requested data; downsides: miss penalty (3 trips), stale data possibility, race conditions.
Deep-dive: [../../HLD/06-caching/02-caching-strategies.md](../../HLD/06-caching/02-caching-strategies.md)

**Q72. 🟢 Write-through?**
Writes go to the cache, which synchronously writes to the DB. Cache always fresh, reads fast; writes slower (two writes), cache fills with never-read data. Pair with TTL.

**Q73. 🟢 Write-behind (write-back)?**
Write to cache, acknowledge, flush to DB asynchronously/batched. Very fast writes, coalesces updates; risk of data loss if the cache dies before flush, and more complex consistency.

**Q74. 🟢 Refresh-ahead?**
Cache proactively refreshes entries about to expire (based on predicted access). Reduces miss latency for hot items; wasted work if predictions are wrong.

**Q75. 🟡 Read-through vs cache-aside?**
In read-through the cache library/provider loads from the DB itself on a miss (the app talks only to the cache); in cache-aside the app does it. Read-through centralises loading logic; cache-aside is more flexible and failure-tolerant.

**Q76. 🟡 Write-around?**
Writes bypass the cache straight to DB; cache populated on read. Avoids polluting the cache with write-once data, but the first read after a write misses.

**Q77. 🟡 Why delete rather than update the cache on a DB write (cache-aside)?**
Updates risk a race: two writers update DB in order A,B but cache in order B,A, leaving stale data forever. Delete is idempotent and next read repopulates. Still a small race with concurrent reader — mitigate with TTL, delayed double-delete, or versioning.

**Q78. 🔴 Describe the stale-cache race in cache-aside and a fix.**
Reader misses, reads old value from DB; writer updates DB and deletes key; reader then writes old value into cache → stale until TTL. Fixes: short TTL, delayed double-delete, versioned/CAS set (`SET` only if version newer), leases (Facebook memcache), or CDC-driven invalidation.

**Q79. 🟡 Which strategy for a read-heavy product catalogue? A write-heavy event counter?**
Catalogue: cache-aside + TTL (+ refresh-ahead for top items). Counter: write-behind / buffer increments in Redis and flush periodically (accept small loss, or use durable AOF).

**Q80. 🟡 What consistency guarantees does caching give?**
Typically eventual with bounded staleness (TTL). To get stronger: write-through, event-based invalidation, or bypass the cache for critical reads.

## 10. Eviction, invalidation & failure modes

**Q81. 🟢 Common eviction policies?**
LRU (least recently used), LFU (least frequently used), FIFO, random, TTL-based. Redis offers `allkeys-lru`, `volatile-lru`, `allkeys-lfu`, `noeviction`, etc.
Deep-dive: [../../HLD/06-caching/03-eviction-and-invalidation.md](../../HLD/06-caching/03-eviction-and-invalidation.md)

**Q82. 🟡 LRU vs LFU — pitfalls?**
LRU is hurt by scans (one big scan flushes hot data); LFU keeps historically popular items too long unless aged. Modern: TinyLFU/W-TinyLFU (Caffeine), 2Q, ARC.

**Q83. 🟢 Cache stampede (thundering herd)?**
A hot key expires and many concurrent requests all miss and hammer the DB. Mitigate: request coalescing/single-flight, mutex/lock on rebuild, serve stale while revalidating, jittered TTLs, refresh-ahead.

**Q84. 🟢 Cache penetration vs cache avalanche vs hot key?**
Penetration: requests for non-existent keys always miss → DB (fix: cache nulls with short TTL, Bloom filter). Avalanche: many keys expire together or cache dies → DB overload (fix: TTL jitter, replicas, rate-limit, circuit breaker). Hot key: one key overloads a single cache node (fix: local L1 copy, key replication/suffixing).

**Q85. 🟡 Your cache hit ratio dropped from 95% to 60% overnight — why?**
Candidates: deploy changed cache key format/namespace (cold cache), TTL reduced, a flush/restart or node loss (consistent-hash reshuffle), eviction due to memory pressure (new large objects or data growth), new traffic pattern (scan/long-tail, crawler), bug writing wrong keys, serialization version mismatch. Check evictions, key count, memory, miss keys sample, deploy timeline.

**Q86. 🟡 Cache is down — what should happen?**
App falls back to DB with protection: rate-limiting, circuit breaker, request coalescing, and load-shedding so the DB isn't flattened. Use replicas/Sentinel/Cluster for HA; warm caches before routing traffic.

**Q87. 🟡 How to warm a cache?**
Preload hot keys from logs/top-N queries before cutover, replay shadow traffic, rolling restarts rather than all at once, persistent snapshots (Redis RDB).

**Q88. 🟡 TTL choice?**
Based on tolerance to staleness and change frequency: seconds for volatile data, minutes–hours for catalogues, days for static. Add jitter (±10–20%) to avoid synchronised expiry.

**Q89. 🟡 How do you invalidate caches for derived/aggregated data?**
Tag/dependency-based keys, version numbers in keys (`user:42:v17`), event-driven invalidation via CDC/pub-sub, or short TTLs. Cache invalidation being hard is why you often prefer expiry + versioned keys.

**Q90. 🟡 Negative caching — what and risk?**
Caching "not found" results to prevent repeated DB lookups. Risk: newly created items appear missing until TTL — keep TTL short or invalidate on create.

## 11. Redis & distributed caching

**Q91. 🟡 How does Redis persist data?**
RDB snapshots (periodic fork, compact, may lose minutes) and AOF (append every write; `everysec` loses ≤1 s). Use both for durability; for pure cache you can disable.

**Q92. 🟡 Redis Sentinel vs Cluster?**
Sentinel: monitors and fails over a single leader-replicas set (HA, no sharding). Cluster: shards keys across 16,384 hash slots over many masters with replicas (HA + horizontal scale); multi-key ops limited to the same slot (hash tags).

**Q93. 🟡 Why is Redis fast even though single-threaded?**
In-memory, efficient data structures, I/O multiplexing (epoll), no context switching/locking for command execution. Caveat: one slow command (`KEYS *`, big `SMEMBERS`) blocks everyone — use `SCAN`.

**Q94. 🟡 Implement a rate limiter with Redis.**
Fixed window: `INCR key` + `EXPIRE`. Sliding window log: sorted set of timestamps. Token bucket via Lua script for atomicity. Use per-user/IP keys.
Deep-dive: [../../HLD/13-case-studies/03-rate-limiter.md](../../HLD/13-case-studies/03-rate-limiter.md)

**Q95. 🟡 Leaderboard with Redis?**
Sorted set: `ZADD` score member, `ZREVRANGE` for top-N, `ZREVRANK` for rank — O(log n).
Deep-dive: [../../HLD/13-case-studies/28-leaderboard.md](../../HLD/13-case-studies/28-leaderboard.md)

**Q96. 🔴 Redis memory is at 100% and latency spikes. Investigate.**
Check `INFO memory`, eviction policy (`noeviction` → write errors), big keys (`--bigkeys`), fragmentation ratio, fork copy-on-write during RDB/AOF rewrite, swap, slowlog. Fix with TTLs, eviction policy, key compression, sharding.

**Q97. 🔴 One Redis shard is hot because of a celebrity key. Options?**
Local in-process L1 cache with short TTL, replicate hot key across N suffixed keys (`key#0..N`) and read random, read from replicas, split the value, or precompute at the CDN/edge.

**Q98. 🟡 How is distributed caching partitioned?**
Client-side or proxy-based consistent hashing (twemproxy, Envoy) or server-side slots (Redis Cluster). Consistent hashing prevents mass invalidation on node changes.

**Q99. 🟡 Cache coherence across app servers using in-process caches?**
Use short TTL, pub/sub invalidation (Redis channels), or version checks against L2. Accept bounded staleness.

**Q100. 🟡 Distributed lock with Redis — any gotchas?**
`SET key token NX PX ttl`, release with Lua compare-and-delete. Gotchas: lock expires mid-work (GC pause), clock/failover issues → use fencing tokens for correctness; for strict safety use a consensus store (ZooKeeper/etcd).
Deep-dive: [../../HLD/12-distributed-systems-advanced/05-distributed-locking-and-id-generation.md](../../HLD/12-distributed-systems-advanced/05-distributed-locking-and-id-generation.md)
