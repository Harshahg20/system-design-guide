# Federation & Denormalization

> **Roadmap node(s):** Federation · Denormalization · **Level:** Intermediate · **Read time:** ~20 min
> **Prerequisites:** [Replication](03-replication.md), [Sharding & partitioning](04-sharding-and-partitioning.md), [SQL vs NoSQL](01-sql-vs-nosql.md)

## 1. TL;DR
- **Federation (functional partitioning):** split one big database into several **by function/domain** — `users` DB, `products` DB, `orders` DB — each with its own primary and replicas. Less read/write traffic and smaller working sets per DB, more cache hits, parallel writes.
- Cost of federation: **cross-database joins are gone** (join in the application or via a service), cross-DB transactions need sagas, and the app must route queries.
- **Denormalization:** deliberately **duplicate or pre-compute data** so reads avoid joins/aggregations. It trades **write cost + consistency risk + storage** for **read speed**.
- Techniques: duplicated columns, counter columns, summary/rollup tables, **materialized views**, embedding documents, precomputed feeds, search/KV projections kept in sync by **CDC / events / outbox**.
- Federation ≠ sharding: federation splits by **table/domain**; sharding splits **rows of the same table**. Large systems do both.
- Rule: **normalise for writes and correctness, denormalise for reads and scale — and always keep a source of truth you can rebuild from.**

## 2. Why this matters in interviews
"Reads are slow because of expensive joins" and "the DB is the bottleneck" are standard follow-ups. Expected answer ladder: index → cache → replicas → **denormalise / materialise** → **federate** → shard. Shows up in [news feed](../13-case-studies/10-news-feed-twitter.md) (fan-out-on-write is denormalization), [e-commerce](../13-case-studies/22-ecommerce-amazon.md), [leaderboard](../13-case-studies/28-leaderboard.md), [Instagram](../13-case-studies/12-instagram-photo-sharing.md), and microservice database-per-service discussions ([microservices](../04-load-balancing-and-app-layer/04-microservices-and-service-discovery.md)).

## 3. Core concepts (from first principles)

### 3.1 Normalization in 60 seconds
Normal forms remove redundancy so **each fact is stored once**:
- **1NF:** atomic columns, no repeating groups.
- **2NF:** no partial dependence on part of a composite key.
- **3NF:** non-key columns depend on *the key, the whole key and nothing but the key*.

Benefit: updates touch one place → no anomalies. Cost: reads need joins. Joins are cheap at small scale and with indexes; they get expensive as data spreads across partitions/servers or when joining many large tables.

### 3.2 Federation (functional partitioning)
```mermaid
flowchart TB
  subgraph Before["Monolithic DB"]
    M[("users + products + orders + payments")]
  end
  subgraph After["Federated"]
    U[("Users DB")]
    P[("Products DB")]
    O[("Orders DB")]
    Pay[("Payments DB")]
  end
  App["App / services"] --> U
  App --> P
  App --> O
  App --> Pay
```
**Why it helps**
- Each DB has less data → more of it fits in RAM, shorter indexes, faster backups/restores/migrations.
- Write load is spread across independent primaries (no single write bottleneck, no shared lock contention).
- Independent scaling/tuning: orders DB may be write-heavy on fast SSD; catalog read-heavy with many replicas.
- Fault isolation: payments outage doesn't take down browsing.
- Ownership: aligns with team/service boundaries (database-per-service).

**What it costs**
- **No cross-DB joins** → application-side joins (N+1 risk), API composition, or replicated read models.
- **No cross-DB ACID transactions** → sagas, outbox, idempotency ([2PC & saga](../12-distributed-systems-advanced/02-distributed-transactions-saga-2pc.md)).
- **Referential integrity** across DBs becomes eventual and app-enforced.
- More infrastructure; per-DB HA, backup, monitoring.
- **It has a ceiling:** a single domain DB (e.g., `orders`) can still outgrow one node → then you shard it.

**Federation vs sharding**
| | Federation | Sharding |
|---|---|---|
| Split axis | By function/table | By row range/hash of same table |
| Query impact | Joins across domains break | Queries without shard key scatter |
| When | Natural domain boundaries, early-mid scale | A single table/domain outgrows a node |
| Reversibility | Easier | Hard |

### 3.3 Denormalization
Duplicate or pre-compute so a read is **one lookup**. Common forms:

| Form | Example | Keeps in sync via |
|---|---|---|
| **Redundant column** | `orders.customer_name` copied from `customers` | App write, trigger, CDC |
| **Counter/aggregate column** | `posts.comment_count`, `users.follower_count` | `UPDATE … SET n = n + 1` in same txn; or async |
| **Summary/rollup table** | `daily_sales(day, sku, qty, revenue)` | Batch job / stream aggregation |
| **Materialized view** | `CREATE MATERIALIZED VIEW top_sellers …` | `REFRESH` (periodic/incremental) |
| **Embedded documents** | Order embeds line items & address snapshot | Written together |
| **Read-model / projection** | Search index, Redis hash, feed tables | CDC / events (CQRS) |
| **Precomputed fan-out** | Per-follower timeline lists | Fan-out-on-write workers |

**Benefits:** fewer joins, predictable low latency, cheaper reads (often the dominant load, e.g. 100:1), enables NoSQL access patterns.
**Costs:** extra write work and write amplification; **consistency drift** (stale copies, partial updates); more storage; more code paths that must all update every copy; harder schema evolution.

💡 *Snapshot vs reference:* an order's `shipping_address` and `unit_price` should be **copied as a snapshot** on purpose (history must not change when the customer moves or price changes). That's "good denormalization" — semantically required.

### 3.4 Keeping denormalized data correct
```mermaid
flowchart LR
  W["Write to source of truth<br/>(normalised OLTP)"] --> L["WAL / binlog / outbox table"]
  L --> CDC["CDC (Debezium) / event bus"]
  CDC --> A["Counters & rollups"]
  CDC --> B["Search index"]
  CDC --> C["Cache / Redis projections"]
  CDC --> D["Feed / timeline tables"]
  R["Repair job"] -.->|"periodic reconcile from source"| A
```
Patterns:
1. **Same-transaction update** (counter in same DB): consistent, but hot rows (celebrity follower count) → lock contention.
2. **Transactional outbox:** write business row + event row in one transaction; a relay publishes the event. Avoids dual-write inconsistency (DB commit succeeded, message publish failed).
3. **CDC from the log:** no app changes, ordered per key, at-least-once → consumers must be **idempotent** ([idempotent ops](../07-asynchronism/04-idempotent-operations.md)).
4. **Periodic reconciliation:** recompute from truth (nightly) to bound drift.
5. **Versioning:** store `version`/`updated_at` so late/duplicate events are ignored.

## 4. How it works

### 4.1 Join cost motivation
`SELECT … FROM feed_items f JOIN users u … JOIN posts p … JOIN likes l …` for each of 20 feed items per page. At 50k feed loads/s that's 1M row-joins/s plus aggregation of likes → DB melts. Denormalised read model: one wide row per `(user, post)` or Redis list of post IDs + cached post objects.

### 4.2 Application-side join after federation (and the N+1 trap)
```mermaid
sequenceDiagram
  participant App
  participant O as Orders DB
  participant U as Users DB
  App->>O: SELECT * FROM orders WHERE id IN (...) -- 20 orders
  O-->>App: rows with user_id
  Note over App: collect DISTINCT user_ids (≤ 20)
  App->>U: SELECT id,name FROM users WHERE id IN (u1..u20)  -- ONE batched call
  U-->>App: users
  Note over App: join in memory (hash map)
```
Never loop `getUser(id)` 20 times (N+1 across the network is worse than inside one DB — see [SQL tuning](06-sql-tuning-and-indexing.md)). Batch, cache, or keep a denormalised `user_name` snapshot.

### 4.3 Counter denormalization: contention & the fix
`UPDATE posts SET like_count = like_count + 1 WHERE id = :p` takes a row lock; 5k likes/s on one viral post serialises. Fixes: sharded counters (N rows, sum on read), buffered increments in Redis flushed every second, or compute from an append-only `likes` table asynchronously ([sharding §4.6](04-sharding-and-partitioning.md)).

## 5. Real-world examples
- **Twitter / Instagram feeds:** fan-out-on-write precomputes each follower's timeline (a denormalised list in Redis); celebrities handled by fan-out-on-read hybrid ([news feed](../13-case-studies/10-news-feed-twitter.md)).
- **Amazon:** moved from one monolithic Oracle DB to service-owned databases (federation by service) — well documented in AWS re:Invent talks and Werner Vogels' writing.
- **Facebook TAO:** caches/denormalises social graph edges (assoc lists) in front of sharded MySQL ([TAO paper](https://www.usenix.org/conference/atc13/technical-sessions/presentation/bronson)).
- **Stack Overflow:** famously ran on a small number of SQL Server instances with heavy denormalisation (e.g., counters/precomputed fields) and caching rather than sharding (Nick Craver's architecture posts).
- **Event sourcing/CQRS:** write model normalised/event log; read models denormalised per use case ([data management patterns](../10-cloud-design-patterns/02-data-management-patterns.md)).
- **Data warehouses:** star schemas are intentional denormalisation (facts + wide dimensions) for scan speed.

## 6. Hands-on example (SQL, runs on PostgreSQL/SQLite)

### 6.1 Normalised schema and the expensive read
```sql
CREATE TABLE users  (id INT PRIMARY KEY, name TEXT);
CREATE TABLE posts  (id INT PRIMARY KEY, user_id INT, body TEXT, created_at TEXT);
CREATE TABLE likes  (post_id INT, user_id INT, PRIMARY KEY (post_id, user_id));
CREATE TABLE comments(id INT PRIMARY KEY, post_id INT, user_id INT, body TEXT);
CREATE TABLE follows (follower INT, followee INT, PRIMARY KEY (follower, followee));

-- Timeline page: author name + like count + comment count for 20 posts
SELECT p.id, u.name,
       (SELECT COUNT(*) FROM likes l    WHERE l.post_id = p.id) AS like_count,
       (SELECT COUNT(*) FROM comments c WHERE c.post_id = p.id) AS comment_count
FROM posts p JOIN users u ON u.id = p.user_id
WHERE p.user_id IN (SELECT followee FROM follows WHERE follower = :me)
ORDER BY p.created_at DESC LIMIT 20;
```
Each row runs two `COUNT(*)` subqueries → cost scales with *likes per post*; a viral post with 5M likes makes every page slow.

### 6.2 Denormalised version
```sql
ALTER TABLE posts ADD COLUMN author_name   TEXT;           -- snapshot-ish; refresh on rename
ALTER TABLE posts ADD COLUMN like_count    INT NOT NULL DEFAULT 0;
ALTER TABLE posts ADD COLUMN comment_count INT NOT NULL DEFAULT 0;

-- Liking, atomically keep truth + counter consistent (idempotent via PK):
BEGIN;
INSERT INTO likes(post_id, user_id) VALUES (:p, :u) ON CONFLICT DO NOTHING;
-- only bump the counter if the insert actually inserted (check rowcount in app / use CTE)
UPDATE posts SET like_count = like_count + 1 WHERE id = :p;
COMMIT;

-- Page read is now one indexed range scan, no aggregates:
SELECT id, author_name, body, like_count, comment_count
FROM posts WHERE user_id IN (...) ORDER BY created_at DESC LIMIT 20;
```
Repair job (run nightly / on drift alert):
```sql
UPDATE posts p SET like_count = (SELECT COUNT(*) FROM likes l WHERE l.post_id = p.id)
WHERE p.id IN (SELECT id FROM posts WHERE updated_at > now() - interval '1 day');
```

### 6.3 Materialized view (PostgreSQL)
```sql
CREATE MATERIALIZED VIEW daily_sales AS
SELECT date_trunc('day', created_at) AS day, sku, SUM(qty) AS qty, SUM(price_cents*qty) AS revenue
FROM order_items GROUP BY 1, 2;
CREATE UNIQUE INDEX ON daily_sales(day, sku);          -- required for CONCURRENTLY
REFRESH MATERIALIZED VIEW CONCURRENTLY daily_sales;     -- no read blocking; scheduled
```
Postgres refreshes are **full recomputes** (no native incremental) — for fresher data use a stream aggregator or extensions (e.g., TimescaleDB continuous aggregates).

### 6.4 Numbers
- Timeline page: 20 posts × 2 counts. Normalised: 40 aggregate subqueries; with avg 1k likes/post ≈ 20k index entries read ≈ ~10–50 ms warm. Viral posts (5M likes) → seconds. Denormalised: 1 index range read of 20 rows ≈ ~1 ms.
- Write cost: +1 counter update per like (≈ 2 writes instead of 1 → 2× write amp) — acceptable at 100:1 read:write.

## 7. Trade-offs & decision guide
| Question | Lean |
|---|---|
| Read:write ≥ 10:1 and reads need joins/aggregates | Denormalise |
| Strict correctness required for the value (balance, stock) | Keep normalised/source-of-truth; denormalise only a *derived read copy* |
| Domains cleanly separate, teams independent | Federate / DB-per-service |
| One domain DB is itself too big | Shard that domain |
| Counter is hot | Sharded or buffered counter |
| Analytics queries on OLTP | Warehouse/materialised view, not denormalising OLTP |
| Staleness tolerance | Seconds → async CDC; zero → same-transaction update or synchronous join |

| | Normalised | Denormalised |
|---|---|---|
| Read latency | Joins, slower | Fast |
| Write cost | Low | Higher (multi-copy) |
| Consistency | Easy | Needs discipline/repair |
| Storage | Minimal | More |
| Schema change | Easy | Touches many copies |

## 8. Common pitfalls & anti-patterns
- ❌ Denormalising **before** measuring — add indexes and look at the plan first ([SQL tuning](06-sql-tuning-and-indexing.md)).
- ❌ Dual-writes (DB + cache/search/queue) without outbox/CDC → silent divergence.
- ❌ No reconciliation job → drift accumulates forever.
- ❌ Federation without a plan for reporting ("join users and orders") → ad-hoc cross-DB queries bring back coupling; feed a warehouse.
- ❌ Distributed monolith: federated DBs but synchronous cross-service transactions everywhere.
- ❌ Denormalised mutable copies of data that must be *the same everywhere* (e.g., permissions).
- ❌ Hot counter on one row.
- ⚠️ Denormalising a *snapshot* when you need *live reference*, and vice versa. Decide per field.

## 9. Interview question bank
| # | Question | Level | Where it shows up | What a strong answer covers |
|---|---|---|---|---|
| 1 | What is federation? | Beginner | Roadmap node | Split by function, per-domain DBs, pros/cons |
| 2 | Federation vs sharding | Intermediate | Scale follow-up | Axis of split, joins, when each |
| 3 | What is denormalization and why do it? | Beginner | Roadmap node | Read perf vs write/consistency cost |
| 4 | Name denormalization techniques | Intermediate | Design | Redundant cols, counters, MV, embed, projections |
| 5 | How do you keep denormalized data in sync? | Intermediate | Feed/e-comm | Same txn, outbox, CDC, reconciliation |
| 6 | Reads are slow because of joins — what do you do? | Intermediate | Troubleshooting | Index/plan → cache → denormalise → read replica |
| 7 | How do you join across federated DBs? | Intermediate | Microservices | Batch IN lookups, API composition, replicated read model |
| 8 | Dual-write problem | Advanced | Messaging/CQRS | Failure interleavings; outbox |
| 9 | Design `like_count` for a viral post | Advanced | Social | Sharded/buffered counter, truth table, reconciliation |
| 10 | Order stores price/address — copy or reference? | Intermediate | E-commerce | Snapshot for history |
| 11 | When is normalization better? | Beginner | Trade-offs | Write-heavy, correctness, evolving schema |
| 12 | Star schema vs 3NF | Intermediate | Analytics | Denormalised facts/dimensions for scans |
| 13 | What is a materialized view? How to refresh? | Intermediate | Reporting | Precomputed result; full vs incremental; staleness |
| 14 | Federated DB, need a transaction across two | Advanced | Payments | Saga, outbox, idempotency, avoid |
| 15 | Fan-out-on-write vs read | Advanced | News feed | Denormalised timelines; celebrity hybrid |
| 16 | Risks of database-per-service | Advanced | Microservices | Reporting, joins, consistency, ops cost |

## 10. Worked answers

### Q1/2: What is federation and how is it different from sharding?
**Model answer.** Federation is **functional partitioning**: separate DB clusters for separate domains — users, products, orders. Each has its own primary + replicas. It reduces the write and read load per DB, increases cache hit rate (smaller hot set), allows independent scaling/tuning/failure domains, and fits microservice ownership. Costs: no cross-domain joins/transactions (we join in the app with batched lookups or via replicated read models; use sagas for consistency), and a more complex application.
Sharding splits the **rows of one logical table** across nodes by a shard key; federation splits **tables by domain**. Typically you federate first (simple, natural boundaries, low regret) and shard only the domain that outgrows a node — e.g. `orders` sharded by `customer_id` while `users` stays on a single primary + replicas.
Example numbers: monolith at 40k write TPS saturating one primary; carving out `orders` (50%) and `analytics events` (30%) leaves the core DB at 8k TPS and buys ~2 years.

**Follow-ups**
- *"How do you produce a report with users + orders?"* → ship both via CDC to a warehouse (BigQuery/ClickHouse) and join there.
- *"What about foreign keys?"* → dropped across DBs; enforce at write time via service call + periodic orphan detection.

### Q9: `like_count` on a post that gets 5k likes/s. Design it.
**Model answer.**
1. **Source of truth:** `likes(post_id, user_id)` with PK to dedupe (idempotent likes), partitioned by `post_id`.
2. **Display counter:** denormalised, not exact-to-the-ms. Naive `UPDATE posts SET like_count = like_count+1` serialises on one row lock (~1–2k updates/s).
3. **Scaling the counter:**
   - *Buffered:* `INCR` a Redis key per like, flush deltas to DB every 1–5 s (one UPDATE per post per interval).
   - *Sharded counters:* N sub-rows `(post_id, slot)`; increment random slot, read = `SUM`. Cache the sum.
   - *Stream aggregation:* like events → Kafka (partition by `post_id`) → aggregator → batched write.
4. **Correctness:** counter can drift from lost increments (Redis failover); nightly (or on-demand for hot posts) reconcile from `likes`. Show counts as "1.2M" so ±1 error is invisible.
5. **Idempotency:** only increment if the `likes` insert actually inserted (unique key) so double-taps/retries don't over-count.

**Follow-ups**
- *"Unlike?"* → delete row, decrement; same path; counters may be briefly negative—clamp at 0 on display.
- *"Exactly-once?"* → not needed; at-least-once events + unique `(post,user)` dedupe gives effectively-once effect.

### Q5: How do you keep a denormalized search index and cache consistent with the source DB?
**Model answer.** Avoid **dual writes** from the app: if the DB commit succeeds and the index update fails (or reverse), they diverge permanently. Use **transactional outbox** (insert business row + `outbox` event in one txn; relay publishes to Kafka) or **log-based CDC** (Debezium reads WAL). Consumers upsert into Elasticsearch/Redis using **idempotent** operations keyed by `(entity_id, version)`; ignore older versions. Handle ordering per key by partitioning on entity id. Add a **reconciliation** job comparing `updated_at` ranges or checksums, and a **full rebuild** path (replay from log/snapshot) for disasters. For the cache, prefer **invalidate on change event** (delete key) over writing values, to dodge races ([invalidation](../06-caching/03-eviction-and-invalidation.md)). Accept staleness SLO (e.g., p99 < 5 s) and monitor consumer lag.

**Follow-ups**
- *"Why not 2PC across DB and ES?"* → ES isn't a transactional participant; availability and latency cost.
- *"Out-of-order events?"* → version compare-and-set.

### Q: Order history — copy price and address into the order or reference product/customer?
**Model answer.** Copy (snapshot) `unit_price`, `product_title`, `shipping_address`, tax, because an order is a historical record: later price changes or address edits must not rewrite it (accounting/legal). Keep `product_id` as a reference for navigation and returns. Non-snapshotted live data (current stock) is referenced. This is deliberate, *semantic* denormalisation; no sync needed because it should never change.

**Follow-up:** *"What about customer name in an email-notification table?"* → reference live, unless legally a record at the time.

## 11. Interviewer's perspective
- **Probing:** whether you reach for denormalization **with discipline** (source of truth, sync mechanism, drift handling) and understand what you lose with federation.
- 🟢 **Green flags:** quantifies read:write ratio; names outbox/CDC; separates snapshot vs derived copies; mentions hot-counter fix; federation → then shard; has a rebuild/reconcile story.
- 🔴 **Red flags:** "just denormalise everything"; dual writes; no mention of consistency; treating federation as a scalability silver bullet; cross-DB joins in app loops.
- **Chain:** "Joins are slow" → "Index first?" → "Denormalise what?" → "How do copies stay correct?" → "Hot counter?" → "Cross-DB transaction?"

## 12. Cheat sheet
- Federation = **split by function**; sharding = **split rows of a table**.
- Federation kills **cross-DB joins/txns** → app-side batched joins, sagas, warehouse for reports.
- Denormalise when **reads ≫ writes** and joins/aggregates dominate latency.
- Forms: redundant col, counter, rollup, MV, embed, projection, fan-out.
- Sync: **same txn → outbox → CDC → reconcile**; avoid dual-writes.
- Snapshot-by-design fields (price, address) ≠ drift-prone copies.
- Hot counter → **buffer or shard** it.
- Always keep a **rebuildable source of truth**.

## 13. Further reading
- [System Design Primer — Federation & Denormalization](https://github.com/donnemartin/system-design-primer#federation)
- Kleppmann, *DDIA*, ch. 3 & 11 (data models, derived data)
- [Debezium docs — outbox pattern](https://debezium.io/documentation/reference/stable/transformations/outbox-event-router.html)
- [PostgreSQL materialized views](https://www.postgresql.org/docs/current/sql-creatematerializedview.html)
- [Chris Richardson — Transactional outbox](https://microservices.io/patterns/data/transactional-outbox.html)
- Next: [SQL tuning & indexing](06-sql-tuning-and-indexing.md) · Index: [README](README.md)
