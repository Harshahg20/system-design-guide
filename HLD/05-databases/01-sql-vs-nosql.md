# SQL vs NoSQL

> **Roadmap node(s):** SQL vs NoSQL · **Level:** Beginner → Intermediate · **Read time:** ~20 min
> **Prerequisites:** [CAP Theorem](../02-cap-consistency-availability/01-cap-theorem.md), [Consistency patterns](../02-cap-consistency-availability/03-consistency-patterns.md)

## 1. TL;DR
- **SQL (relational)** databases store data in tables with a fixed schema, join across tables, and give you **ACID transactions**. They are the safe default.
- **NoSQL** is an umbrella for stores that relax one or more relational guarantees (schema, joins, strong consistency) in exchange for **horizontal scale, flexible schema, or a data model that fits the access pattern** (key-value, document, wide-column, graph).
- The honest decision driver is **access patterns + scale + consistency needs**, not "SQL is old / NoSQL is web-scale".
- **ACID** = Atomicity, Consistency, Isolation, Durability. **BASE** = Basically Available, Soft state, Eventually consistent — a *marketing* contrast, not a formal spec.
- Modern reality is blurry: Postgres has JSONB, MongoDB has multi-document transactions, Spanner/CockroachDB are distributed SQL ("NewSQL").
- In an interview: **start with SQL unless you can name the specific property of the workload that breaks it**, then justify the NoSQL choice with numbers (QPS, data size, access pattern).

## 2. Why this matters in interviews
Every single case study asks "what database do you use?". Interviewers are not testing whether you know brand names; they test whether you can **derive the storage choice from requirements**:
- URL shortener → key-value lookup, huge read ratio → KV / sharded SQL ([case study](../13-case-studies/01-url-shortener.md)).
- Payments / wallets → ACID, SQL ([payment system](../13-case-studies/20-payment-system.md)).
- Chat / feeds → write-heavy append, time-ordered → wide-column / log-structured ([chat](../13-case-studies/11-chat-system-whatsapp.md)).

Strong candidates say *"I'd pick X because the dominant query is Y, volume is Z, and we can/can't tolerate stale reads"*. Weak candidates say *"NoSQL because it scales"*.

## 3. Core concepts (from first principles)

### 3.1 The relational model
Data lives in **relations (tables)** of rows and typed columns. Entities reference each other by **foreign keys**; you reassemble them with **JOINs**. The schema is declared up front (**schema-on-write**), and the database enforces constraints (NOT NULL, UNIQUE, FK, CHECK).

*Analogy:* a well-organised filing cabinet where each fact is written down exactly once (normalisation) and cross-referenced by number.

Why it won for 40 years: **declarative queries** (you say *what*, the optimizer picks *how*), **ad-hoc queries** (new questions without redesign), and **transactions**.

### 3.2 ACID, precisely
| Letter | Meaning | Mechanism (typical) |
|---|---|---|
| **A**tomicity | All statements in a transaction apply, or none | Write-ahead log (WAL), undo log |
| **C**onsistency | Transaction takes DB from one *valid* state to another (constraints hold) | Constraints, triggers, **plus application logic** |
| **I**solation | Concurrent transactions don't see each other's partial work (to a configured degree) | Locks, MVCC — see [transactions](07-transactions-and-isolation.md) |
| **D**urability | Once committed, survives a crash | WAL `fsync`, replication |

⚠️ The "C" in ACID is **not** the "C" in CAP. ACID-C is about invariants; CAP-C is about linearizability across replicas. Say this out loud in an interview — it signals depth.

### 3.3 BASE
- **Basically Available** – the system answers even under partial failure (maybe stale/partial data).
- **Soft state** – state may change over time without input (replicas converging).
- **Eventually consistent** – absent new writes, replicas converge.

BASE is the philosophy of AP systems (Dynamo-style). It is a *spectrum*, and many NoSQL stores let you choose per-request (Cassandra `QUORUM`, DynamoDB strongly consistent reads, MongoDB `readConcern: majority`).

### 3.4 What "NoSQL" actually trades away
| Relational feature | What NoSQL stores often drop | Consequence for you |
|---|---|---|
| Fixed schema | Flexible / schema-on-read | Faster iteration; but validation moves into app code |
| Joins | Not supported or discouraged | You **denormalize** ([federation & denormalization](05-federation-and-denormalization.md)) and duplicate data |
| Multi-row ACID | Single-key/partition atomicity only (historically) | Design aggregates so one write touches one key; use sagas otherwise |
| Strong consistency | Tunable / eventual | Handle stale reads, conflicts |
| Ad-hoc queries | Query-by-key or limited indexes | **Query-first modelling**: design tables per access pattern |

What you **gain**: partition-aware design that scales writes horizontally, high availability across regions, data models that match the shape of the problem ([types of NoSQL](02-nosql-types.md)).

## 4. How it works

### 4.1 Scaling story: why SQL is "hard to scale" (and where that's a myth)
```mermaid
flowchart LR
  A["Single primary<br/>(vertical scale)"] --> B["+ Read replicas<br/>(scale reads)"]
  B --> C["+ Caching<br/>(offload reads)"]
  C --> D["+ Sharding / federation<br/>(scale writes)"]
  D --> E["Application-level<br/>cross-shard logic"]
```
- A single well-tuned Postgres/MySQL box on modern hardware can do **tens of thousands of simple QPS** and hold **multiple TB**. Many "we need NoSQL" claims are for workloads that fit comfortably.
- Reads scale easily with replicas ([replication](03-replication.md)). **Writes** are the wall: a single primary has one WAL. Beyond it you shard ([sharding](04-sharding-and-partitioning.md)) and lose cross-shard joins/transactions — the same loss NoSQL imposes, just self-inflicted.
- NoSQL stores like Cassandra/DynamoDB are **born sharded**: the partition key is mandatory in the data model, so they scale writes linearly by design.

### 4.2 Same data, two models
Order with items, SQL:
```sql
CREATE TABLE orders (
  id BIGINT PRIMARY KEY, user_id BIGINT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL, total_cents BIGINT NOT NULL
);
CREATE TABLE order_items (
  order_id BIGINT REFERENCES orders(id),
  sku TEXT NOT NULL, qty INT NOT NULL, price_cents BIGINT NOT NULL,
  PRIMARY KEY (order_id, sku)
);
-- read an order:
SELECT o.*, i.* FROM orders o JOIN order_items i ON i.order_id = o.id WHERE o.id = 42;
```
Document model (MongoDB / DynamoDB item):
```json
{ "_id": 42, "user_id": 7, "created_at": "2026-11-29T10:00:00Z", "total_cents": 4998,
  "items": [ {"sku": "A1", "qty": 2, "price_cents": 1499}, {"sku": "B9", "qty": 1, "price_cents": 2000} ] }
```
One read, no join, one atomic write — **great** when "fetch order by id" is the dominant query. **Painful** for "total revenue per SKU last month" (scan all documents) — relational/analytic stores shine there.

### 4.3 Selection flow
```mermaid
flowchart TD
  S["New workload"] --> Q1{"Need multi-row ACID<br/>(money, inventory)?"}
  Q1 -- yes --> SQL["Relational / NewSQL"]
  Q1 -- no --> Q2{"Dominant access pattern?"}
  Q2 -- "get/put by key" --> KV["Key-value (Redis, DynamoDB)"]
  Q2 -- "fetch an aggregate/document" --> DOC["Document (MongoDB)"]
  Q2 -- "huge write volume, time-ordered, known queries" --> WC["Wide-column (Cassandra, Bigtable)"]
  Q2 -- "traverse relationships" --> G["Graph (Neo4j)"]
  Q2 -- "ad-hoc analytics, joins" --> SQL
  Q2 -- "full-text relevance" --> SE["Search (Elasticsearch)"]
```

## 5. Real-world examples
- **Instagram** ran on PostgreSQL and sharded it logically, with Cassandra for some feeds/activity data — SQL was not abandoned at huge scale ([Instagram engineering: Sharding & IDs](https://instagram-engineering.com/sharding-ids-at-instagram-1cf5a71e5a5c)).
- **Amazon** built Dynamo (internal) for the shopping cart: availability over consistency, always-writable ([Dynamo paper, SOSP '07](https://www.allthingsdistributed.com/files/amazon-dynamo-sosp2007.pdf)).
- **Discord** moved message storage from MongoDB → Cassandra → ScyllaDB as message volume grew (public engineering posts on discord.com/blog).
- **Google Spanner** shows SQL + horizontal scale + strong consistency are compatible, at the cost of specialised infra (TrueTime) — see [time & clocks](../12-distributed-systems-advanced/03-time-clocks-and-ordering.md).
- **Stripe, Shopify, GitHub** run huge MySQL/Postgres fleets with sharding layers (Vitess in Shopify/Slack/GitHub-adjacent setups).

## 6. Hands-on example
Choosing a store from a requirements table — practise doing this out loud:

| Workload | Reads / writes | Key property | Choice | Why |
|---|---|---|---|---|
| Bank ledger | 5k TPS, 70/30 | Atomic multi-row, audit | PostgreSQL (or Spanner at global scale) | ACID, constraints |
| Session store | 200k QPS, 90/10 | Key lookup, TTL | Redis / DynamoDB | Sub-ms KV, TTL built in |
| Product catalog | 20k QPS reads, rare writes | Flexible attributes per category | MongoDB or Postgres JSONB | Schema flex, one-doc read |
| IoT telemetry | 1M writes/s, append | Time-ordered, retention | Cassandra / TimescaleDB / InfluxDB | LSM write path, TTL/compaction |
| Social graph "friends of friends" | 50k QPS | Multi-hop traversal | Graph DB or adjacency lists + cache | Join-explosion in SQL |
| Analytics | Ad-hoc scans | Columnar scans | BigQuery/Redshift/ClickHouse | Columnar, vectorised |

Quick back-of-envelope: 10 TB of order data, 5k writes/s, 50k reads/s.
- One Postgres primary: 5k simple writes/s is fine; 10 TB fits on NVMe with partitioning; 50k reads/s → 3–4 replicas + cache. **SQL still works.**
- At 200k writes/s or 200 TB, you shard anyway → at that point evaluate natively distributed stores.

### 6.1 Worked polyglot example: e-commerce
| Data | Store | Reason | Derived from |
|---|---|---|---|
| Orders, payments, inventory counts | PostgreSQL (primary + replicas) | Multi-row ACID, constraints, reporting | System of record |
| Product catalogue (attributes vary by category) | Postgres JSONB or MongoDB | Flexible attributes, one-document read | Admin writes |
| Sessions, carts | Redis (TTL) | Sub-ms KV, expiry | — |
| Product search / facets | Elasticsearch/OpenSearch | Inverted index, relevance | CDC from catalogue |
| Images, invoices | Object storage (S3) | Cheap blobs; DB stores URL | Uploads |
| "Customers also bought" | Graph DB or precomputed lists in KV | Relationship traversal | Order events |

Rule: exactly **one** system of record per fact; everything else is rebuildable from it.

## 7. Trade-offs & decision guide

| Dimension | SQL (RDBMS) | NoSQL |
|---|---|---|
| Schema | Rigid, enforced | Flexible, app-enforced |
| Query power | Ad-hoc, joins, aggregations | Limited to designed access patterns |
| Transactions | Multi-row, multi-table ACID | Often single-item/partition (improving) |
| Scale-out writes | Hard (sharding by hand) | Native (partitioned by design) |
| Consistency default | Strong | Often eventual / tunable |
| Data duplication | Minimal (normalised) | Common (denormalised) |
| Operational maturity | Decades of tooling | Varies per store |
| Best for | Relational data, OLTP, reporting | Massive scale, simple access, flexible shape |

**Choose SQL when:** data is relational, correctness matters (money, inventory, bookings), queries evolve, scale fits one cluster + replicas.
**Choose NoSQL when:** access patterns are known and key-oriented, scale/availability across regions is key, schema varies, or the model naturally fits (graph, time-series).
**Polyglot persistence:** use several — e.g. Postgres (source of truth) + Redis (cache) + Elasticsearch (search) + S3 (blobs). Keep **one system of record** and derive the others (CDC, see [gossip, quorum, CRDT & CDC](../12-distributed-systems-advanced/06-gossip-quorum-crdt-and-cdc.md)).

## 8. Common pitfalls & anti-patterns
- ❌ "NoSQL because it's faster" — speed comes from the access pattern fit, not the label.
- ❌ Modelling NoSQL like SQL (normalised tables + app-level joins) → N round trips and none of the benefits.
- ❌ Choosing a document store, then discovering you need multi-document transactions and reporting everywhere.
- ❌ Multiple systems of record with no reconciliation → silent divergence.
- ❌ Ignoring operational cost: a niche DB with no team expertise is a liability.
- ❌ Treating "eventual consistency" as free — you must design UX and idempotency for stale/duplicate reads ([idempotent operations](../07-asynchronism/04-idempotent-operations.md)).
- ⚠️ Premature sharding — exhaust indexing, caching ([caching](../06-caching/01-caching-fundamentals-and-layers.md)), and replicas first.

## 9. Interview question bank
| # | Question | Level | Where it shows up | What a strong answer covers |
|---|---|---|---|---|
| 1 | SQL vs NoSQL — how do you choose? | Beginner | Every case study | Access patterns, scale, consistency, schema; not hype |
| 2 | Explain ACID | Beginner | Payments, booking | Four properties + mechanism (WAL, locks/MVCC) |
| 3 | ACID "C" vs CAP "C"? | Intermediate | CAP discussions | Invariants vs linearizability |
| 4 | What is BASE? Is it a real standard? | Beginner | NoSQL talk | Philosophy, tunable, not a spec |
| 5 | Can SQL scale horizontally? | Intermediate | Scale-up follow-ups | Replicas for reads, sharding for writes, costs |
| 6 | Why do NoSQL stores deny joins? | Intermediate | Data modelling | Joins across partitions are expensive; denormalise |
| 7 | Design schema for X in both models | Intermediate | URL shortener, chat | Query-first modelling, key choice |
| 8 | When would you use polyglot persistence? | Intermediate | E-commerce | One source of truth, derived stores, CDC |
| 9 | Is MongoDB ACID? | Intermediate | Doc-store debates | Single-doc atomic always; multi-doc txns since 4.0, with costs |
| 10 | What is NewSQL / Spanner? | Advanced | Global systems | Distributed SQL, consensus per range, TrueTime |
| 11 | You chose NoSQL and now need a join/report — what do you do? | Advanced | Evolving requirements | CDC to warehouse, materialised views, search index |
| 12 | Money transfer between two accounts on different shards | Advanced | Wallet, payments | 2PC vs saga, idempotency, co-locate by user |
| 13 | Schema migration on a 5 TB table with zero downtime | Advanced | Ops follow-up | Expand/contract, online DDL (gh-ost/pt-osc), backfill |
| 14 | How does schema-on-read bite you? | Intermediate | Document stores | Versioning docs, validation, migrations in code |
| 15 | Which DB for a leaderboard / session store / chat history? | Beginner | Case studies | Map each to key/sorted-set/wide-column |
| 16 | Strong vs eventual reads in DynamoDB/Cassandra | Intermediate | Consistency follow-ups | Quorum math R+W>N, latency cost |

## 10. Worked answers

### Q1: How do you choose between SQL and NoSQL?
**Model answer.** I walk four axes:
1. **Data shape & queries.** Relational with many cross-entity queries / reporting → SQL. A single aggregate fetched by key (profile, cart, session) → KV/document. Time-ordered append with known queries → wide-column. Multi-hop traversals → graph.
2. **Consistency/transactions.** If an invariant spans rows (balance ≥ 0, no double booking) I want ACID. If stale reads are tolerable (like counts, feed) eventual is fine.
3. **Scale.** Estimate QPS and size. If one primary + replicas + cache handles it (typically < ~10–20k write TPS and a few TB), SQL's flexibility wins. Beyond that, sharding is needed in either world.
4. **Team/ops.** Mature tooling, backups, expertise.

For example, URL shortener: 100M new URLs/month ≈ 40 writes/s, reads 100:1 ≈ 4k/s — tiny. A Postgres with an index on `short_code` plus a cache handles it; NoSQL is justified only for ease of global replication.

**Follow-ups**
- *"Why not NoSQL for everything?"* → loses ad-hoc queries, constraints, and transactions; you rebuild them in app code.
- *"Why not SQL for everything?"* → hits a write-scale and geo-distribution wall; sharding by hand is operationally heavy.

### Q2: Explain ACID, and what does "Consistency" mean there?
**Model answer.**
- **Atomicity:** implemented through a write-ahead log: changes are first appended to the WAL; on crash, committed txns are redone and uncommitted undone. Transfer $100: debit and credit both happen or neither.
- **Consistency:** constraint-level: after commit, all declared invariants (FK, UNIQUE, CHECK) hold. The DB can only enforce what you declare; business invariants beyond that are your responsibility. It's a property of the *application + DB together*.
- **Isolation:** concurrent txns behave as if serial, to the extent of the level chosen. Implemented with 2PL or MVCC. Levels trade anomalies for throughput ([isolation levels](07-transactions-and-isolation.md)).
- **Durability:** commit returns after WAL is `fsync`'d (and, for stronger durability, replicated to a standby synchronously). Disk write caches lying about `fsync` is a classic hazard.

CAP's "C" is *linearizability*: all clients see operations in a single real-time order. A single-node ACID DB is trivially linearizable, but a read-replica setup is ACID per node and **not** linearizable across replicas.

**Follow-ups**
- *"Does ACID mean serializable?"* → No; default levels (Read Committed in Postgres, Repeatable Read in MySQL InnoDB) permit anomalies like write skew.
- *"How does durability interact with replication?"* → sync replication means a commit survives primary loss, at latency cost ([replication](03-replication.md)).

### Q3: Transfer money between two accounts that live on different shards. What now?
**Model answer.**
1. **Avoid it:** pick the shard key so a transfer's accounts are often co-located (not possible in general for peer-to-peer).
2. **2PC:** coordinator asks both shards to PREPARE, then COMMIT. Gives atomicity but blocks if the coordinator dies after PREPARE, holds locks across the network, and reduces availability ([2PC and saga](../12-distributed-systems-advanced/02-distributed-transactions-saga-2pc.md)).
3. **Saga:** debit A (local txn) → emit event → credit B (local txn). On failure, **compensate** (refund A). Each step is idempotent, identified by a transfer id. State machine: `PENDING → DEBITED → COMPLETED / REFUNDED`.
4. **Ledger approach:** write immutable double-entry rows (`debit A`, `credit B`) with a unique transfer id; balances are derived. Idempotency key makes retries safe.

I'd choose saga + idempotency keys + a transfer-state table, accept brief "money in flight" visibility, and reconcile nightly.

**Follow-ups**
- *"What if the credit step keeps failing?"* → retry with backoff, after N attempts compensate; DLQ + alert.
- *"How do you avoid double debit?"* → unique constraint on `(transfer_id, leg)`.

### Q4: You picked a document DB; now product wants "revenue by category per week". What do you do?
**Model answer.** Don't run analytics on the OLTP store. Stream changes via **CDC** (Debezium/change streams) into a **warehouse** (BigQuery/Snowflake/ClickHouse) or maintain a **pre-aggregated materialized view** updated by a stream job. For small scale, a nightly export to Postgres is enough. The trade-off: freshness (seconds–minutes) vs isolation from OLTP latency. This is the standard **polyglot persistence with one source of truth** answer.

**Follow-ups**
- *"What about Mongo aggregation pipeline?"* → works on modest data, but competes with serving traffic and doesn't beat columnar scans.

## 11. Interviewer's perspective
- **Probing:** can you derive, not recall? Do you understand what you give up?
- 🟢 **Green flags:** asks about access patterns first; quantifies load; mentions consistency requirements per feature; knows ACID-C ≠ CAP-C; proposes polyglot with a system of record; knows MongoDB/Postgres blur lines.
- 🔴 **Red flags:** "NoSQL scales better" with no numbers; picks Cassandra for a bank; normalises everything in DynamoDB; claims "SQL can't scale".
- **Typical follow-up chain:** "Why this DB?" → "What if write QPS is 100×?" → "How do you shard it?" ([sharding](04-sharding-and-partitioning.md)) → "What about cross-shard queries?" → "What consistency do reads get?" ([replication](03-replication.md)).

## 12. Cheat sheet
- Default to SQL; leave only with a **named reason** (scale, shape, availability).
- ACID-C = invariants; CAP-C = linearizability. Don't mix.
- NoSQL scales writes because the **partition key is baked into the model**.
- Model NoSQL **query-first**; relational **entity-first**.
- Cross-shard transactions: **avoid → saga → 2PC** (in that order of preference).
- Keep **one system of record**; derive caches/search/analytics via CDC.
- BASE is a philosophy; consistency is usually **tunable per request**.
- Single primary write wall ≈ one WAL; shard when you can't tune past it.

## 13. Further reading
- [System Design Primer — SQL vs NoSQL](https://github.com/donnemartin/system-design-primer#sql-or-nosql)
- [Dynamo paper (Amazon)](https://www.allthingsdistributed.com/files/amazon-dynamo-sosp2007.pdf)
- [Spanner paper (Google, OSDI '12)](https://static.googleusercontent.com/media/research.google.com/en//archive/spanner-osdi2012.pdf)
- Martin Kleppmann, *Designing Data-Intensive Applications*, ch. 2, 7
- [PostgreSQL docs — JSON types](https://www.postgresql.org/docs/current/datatype-json.html)
- Next: [NoSQL types](02-nosql-types.md) · Module index: [README](README.md)
