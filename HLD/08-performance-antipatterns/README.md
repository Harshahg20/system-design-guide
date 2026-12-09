# 08 — Performance Anti-patterns

A **performance anti-pattern** is a common practice that looks harmless (or even sensible) in development but causes poor throughput, high latency, or outright outages as load, data volume, tenancy or failure rates grow. The catalogue follows the **Azure Architecture Center's "Performance antipatterns for cloud applications"**, which is also the list used on the roadmap.sh System Design roadmap: *Busy Database, Busy Frontend, Chatty I/O, Extraneous Fetching, Improper Instantiation, Monolithic Persistence, No Caching, Noisy Neighbor, Retry Storm, Synchronous I/O.*

Each anti-pattern is covered the same way: **symptom → cause → bad code → fixed code → how to detect it → interview angle**, followed by a runnable demo, trade-offs of the fix (every fix has a cost, and over-correcting produces the opposite anti-pattern), 15+ interview questions, worked answers, and an interviewer's-perspective section.

## Learning path

| Order | File | Roadmap node(s) | Time | Why it matters |
|---|---|---|---|---|
| 1 | [Data & I/O Anti-patterns](01-data-and-io-antipatterns.md) | Busy Database, Chatty I/O, Extraneous Fetching, Monolithic Persistence, Synchronous I/O | ~30 min | N+1 queries, `SELECT *`, DB doing app work, one-store-for-everything, blocking threads — the most common causes of slow APIs; includes a runnable round-trip/bytes/async benchmark |
| 2 | [Compute & Resource Anti-patterns](02-compute-and-resource-antipatterns.md) | Busy Frontend, Improper Instantiation, Noisy Neighbor, Retry Storm, No Caching | ~30 min | Failures that appear *only under load or failure*: retry storms/metastability, tenant isolation, connection pooling, offloading heavy work, caching layers; includes a retry-storm simulation |

Read order: file 1 first (it builds the "round trips, bytes, threads" mental model), then file 2 (which builds the "shared resources, feedback loops" model). Both link back to the data, caching, asynchronism and resiliency modules where the fixes live.

## Anti-pattern → fix cheat map

| Anti-pattern | Typical fix | Deep dive |
|---|---|---|
| Busy Database | Move logic/formatting out of DB; indexes; replicas; cache; pre-aggregate | [file 1 §4.1](01-data-and-io-antipatterns.md) |
| Chatty I/O | Batch, join/prefetch, bulk APIs, caching | [file 1 §4.2](01-data-and-io-antipatterns.md) |
| Extraneous Fetching | Projection, pushdown filters, keyset pagination, covering indexes | [file 1 §4.3](01-data-and-io-antipatterns.md) |
| Monolithic Persistence | Separate stores by access pattern (replicas → blobs → queue → search/DW) | [file 1 §4.4](01-data-and-io-antipatterns.md) |
| Synchronous I/O | Async/parallel calls, timeouts, offload to queues | [file 1 §4.5](01-data-and-io-antipatterns.md) |
| Busy Frontend | Offload CPU/slow work to workers; 202 + status | [file 2 §4.1](02-compute-and-resource-antipatterns.md) |
| Improper Instantiation | Reuse clients/connections (singletons, pools, keep-alive) | [file 2 §4.2](02-compute-and-resource-antipatterns.md) |
| Noisy Neighbor | Quotas, bulkheads, fair queueing, cells/shuffle sharding | [file 2 §4.3](02-compute-and-resource-antipatterns.md) |
| Retry Storm | Backoff + jitter, retry budgets, breakers, single-layer retries, shedding | [file 2 §4.4](02-compute-and-resource-antipatterns.md) |
| No Caching | Layered caches, TTL/invalidation, stampede protection | [file 2 §4.5](02-compute-and-resource-antipatterns.md) |

## Interview hot-spots

- **"p99 is 3 s — find the problem."** Trace → count queries/spans → N+1? serial calls? pool saturation? slow query? (files 1 & 2)
- **N+1, `SELECT *`, OFFSET pagination**, covering indexes, keyset pagination.
- **DB CPU 95% but app idle** → top queries, indexes, replicas, caching, move work out.
- **Throughput maths for blocking I/O:** `threads ÷ latency`; Little's law.
- **Retry storms & metastable failures:** layered retry multiplication (3×3×3 = 27), jitter, budgets, circuit breakers, deadlines, idempotency.
- **Noisy neighbor / multi-tenancy:** quotas, fair queueing, cells, shuffle sharding, per-tenant observability.
- **Connection pooling:** pool sizing, `TIME_WAIT` and ephemeral port exhaustion, PgBouncer.
- **Where to cache and what can go wrong:** hit-ratio maths, stampede, penetration, avalanche, staleness.
- **"Would you use one database for everything?"** — the nuanced answer (start simple, split by access pattern when measured pain appears).

## Practice problems

- [Rate limiter](../13-case-studies/03-rate-limiter.md) — noisy-neighbor and retry-storm defences
- [Distributed cache](../13-case-studies/05-distributed-cache.md) and [URL shortener](../13-case-studies/01-url-shortener.md) — caching layers, hot keys, stampede
- [News feed](../13-case-studies/10-news-feed-twitter.md) — N+1/fan-out, caching, extraneous fetching
- [Notification system](../13-case-studies/09-notification-system.md) — retries, back pressure, offloading work
- [E-commerce (Amazon)](../13-case-studies/22-ecommerce-amazon.md) and [Ticket booking](../13-case-studies/19-ticket-booking-bookmyshow.md) — hot DB paths, flash-sale overload
- [Metrics/logging/monitoring system](../13-case-studies/26-metrics-logging-monitoring-system.md) — how you would *detect* all of the above

## Related modules

- Previous: [07 Asynchronism](../07-asynchronism/README.md) · Next: [09 Monitoring](../09-monitoring/README.md) (how to detect these anti-patterns in production)
- Fixes live in: [SQL tuning & indexing](../05-databases/06-sql-tuning-and-indexing.md), [Caching strategies](../06-caching/02-caching-strategies.md), [Back pressure](../07-asynchronism/03-back-pressure.md), [Resiliency patterns](../11-reliability-resiliency-security/02-resiliency-patterns.md)
