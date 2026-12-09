# 06 — Caching

Caching is the highest-leverage performance tool in system design: put a **faster copy of data closer to the consumer** and you cut latency, shield the database and multiply throughput. It is also a rich source of subtle bugs — stale data, races between readers and writers, stampedes, hot keys, cold starts. This module covers *where* to cache (client, CDN, web server, application, database), *how* reads and writes interact with the cache (cache-aside, read-/write-through, write-behind, write-around, refresh-ahead), *what to evict and when to invalidate* (LRU/LFU, TTLs, CDC, plus stampede/penetration/avalanche/hot-key defences), and *how Redis/Memcached scale* (hash slots, consistent hashing, persistence, leaderboards, rate limiting, lock caveats). Each file ends with an interview question bank, worked answers, and a cheat sheet; runnable Python demos (strategies, LRU/LFU, single-flight + Bloom filter, hash-slot/sorted-set/limiter) are included.

## Learning path

| Order | File | Roadmap node(s) | Time | Why it matters |
|---|---|---|---|---|
| 1 | [Caching fundamentals & layers](01-caching-fundamentals-and-layers.md) | Caching; Client, CDN, Web Server, Database, Application caching | ~25 min | Hit-ratio maths, what to cache, HTTP headers, L1 vs L2, sizing — the "where and how big" answer |
| 2 | [Caching strategies](02-caching-strategies.md) | Cache-Aside, Write-Through, Write-Behind, Refresh-Ahead (+ read-through, write-around) | ~30 min | The read/write protocol between app, cache and DB — and its race conditions and failure behaviour |
| 3 | [Eviction & invalidation](03-eviction-and-invalidation.md) | Eviction policies, invalidation, stampede/penetration/avalanche/hot key | ~35 min | LRU/LFU internals, TTL + CDC invalidation, and four classic failure modes with concrete fixes |
| 4 | [Redis & distributed caching](04-redis-and-distributed-caching.md) | Application caching (Redis/Memcached) | ~40 min | Data structures, Cluster slots, persistence, leaderboard / rate limiter / lock patterns and their limits |

**Total:** ~2.2 hours of focused reading.

### Prerequisites
- [Latency vs throughput](../01-foundations/04-latency-vs-throughput.md) and [back-of-envelope estimation](../01-foundations/05-back-of-envelope-estimation.md) (hit-ratio and sizing maths).
- [Databases module](../05-databases/README.md) — especially [replication](../05-databases/03-replication.md) (stale reads fill caches) and [sharding & consistent hashing](../05-databases/04-sharding-and-partitioning.md).
- [CDNs](../03-networking-dns-cdn/02-content-delivery-networks.md) for the edge layer.

## Interview hot-spots
- **"Where would you cache, and how big?"** — layer by data class (static → CDN, shared hot objects → Redis, tiny hot config → in-process); hot-set sizing with Zipf; hit-ratio → origin QPS.
- **"Walk me through reads and writes with the cache"** — cache-aside, *delete* (not update) on write, TTL as backstop; the slow-reader race and leases/versions/double-delete.
- **"When is write-behind OK?"** — counters/telemetry with a durable buffer; never money or inventory.
- **"Popular key expired and the DB melted"** — stampede: single-flight, locks with TTL + token, stale-while-revalidate, XFetch, background refresh, jitter.
- **"Attackers request random IDs"** — penetration: Bloom filter + negative caching + validation + rate limiting.
- **"Cache restarted empty"** — avalanche/cold start: jitter, warm-up, multi-layer, load shedding, DB capacity for the miss storm.
- **"One key gets 30% of traffic"** — hot key: L1 cache, key replication `key#i`, replica reads, split counters.
- **"Implement an LRU cache"** — hashmap + doubly linked list, O(1), thread safety, scan weakness → LFU/TinyLFU.
- **"Leaderboard / rate limiter / lock with Redis"** — ZSET ops and memory; token bucket in Lua; why Redis locks need fencing tokens for correctness.
- **"How does Redis Cluster shard?"** — 16384 slots, CRC16, MOVED/ASK, hash tags, resharding.

## Practice problems
- [Distributed cache](../13-case-studies/05-distributed-cache.md) — partitioning, replication, eviction, hot keys
- [URL shortener](../13-case-studies/01-url-shortener.md) — read-heavy cache-aside, Bloom filter for penetration
- [Rate limiter](../13-case-studies/03-rate-limiter.md) — Redis token bucket / sliding window
- [Leaderboard](../13-case-studies/28-leaderboard.md) — sorted sets and sharded top-K
- [News feed](../13-case-studies/10-news-feed-twitter.md) — cached timelines, celebrity hot keys
- [Content delivery network](../13-case-studies/32-content-delivery-network.md) — edge caching, invalidation, origin shield
- [Top-K / trending](../13-case-studies/30-top-k-trending.md) — counters, hot keys, approximate structures
- LLD: [LRU cache](../../LLD/06-lld-problems/13-lru-cache.md), [Rate limiter](../../LLD/06-lld-problems/18-rate-limiter.md)

## Related modules
- Previous: [05 — Databases](../05-databases/README.md) · Next: [07 — Asynchronism](../07-asynchronism/README.md)
- Failure modes and patterns: [performance antipatterns (No Caching, Retry Storm)](../08-performance-antipatterns/02-compute-and-resource-antipatterns.md), [resiliency patterns](../11-reliability-resiliency-security/02-resiliency-patterns.md), [cache-aside as a cloud pattern](../10-cloud-design-patterns/02-data-management-patterns.md)
- Depth: [probabilistic data structures (Bloom filter, HLL, Count-Min)](../12-distributed-systems-advanced/04-probabilistic-data-structures.md), [distributed locking & ID generation](../12-distributed-systems-advanced/05-distributed-locking-and-id-generation.md)
