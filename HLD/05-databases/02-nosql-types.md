# NoSQL Types: Key-Value, Document, Wide-Column, Graph (and friends)

> **Roadmap node(s):** Key-Value Store · Document Store · Wide Column Store · Graph Databases · **Level:** Intermediate · **Read time:** ~25 min
> **Prerequisites:** [SQL vs NoSQL](01-sql-vs-nosql.md), [CAP Theorem](../02-cap-consistency-availability/01-cap-theorem.md)

## 1. TL;DR
- **Key-value:** `get(key)` / `put(key, blob)`. Fastest and simplest; scales by hashing the key. Redis, DynamoDB, Riak, etcd.
- **Document:** a key plus a *self-describing, nested* JSON/BSON document you can index and query by fields. MongoDB, Couchbase, Firestore, DynamoDB (items).
- **Wide-column:** a sparse, two-dimensional map: `(partition key, clustering key) → columns`. Built on LSM trees, optimised for **huge write volume** with query-per-table modelling. Cassandra, ScyllaDB, HBase, Bigtable.
- **Graph:** nodes + edges + properties; **traversals are O(edges touched)** not O(table size) as with recursive joins. Neo4j, Neptune, JanusGraph.
- Also: **time-series**, **search**, **vector** stores — specialised engines for specific workloads.
- Pick by **access pattern**: point lookup → KV; aggregate fetch → document; write-heavy time-ordered → wide-column; relationship traversal → graph.

## 2. Why this matters in interviews
Interviewers want you to name a store **and** the data model, key and queries. "Cassandra" alone isn't an answer; "partition key `chat_id`, clustering key `message_id DESC`, so the latest N messages are one sequential read" is. Appears in: [chat](../13-case-studies/11-chat-system-whatsapp.md), [news feed](../13-case-studies/10-news-feed-twitter.md), [distributed KV store](../13-case-studies/04-distributed-key-value-store.md), [URL shortener](../13-case-studies/01-url-shortener.md), [metrics systems](../13-case-studies/26-metrics-logging-monitoring-system.md), [search](../13-case-studies/27-search-engine.md).

## 3. Core concepts (from first principles)

### 3.1 The spectrum of "structure the DB understands"
```
opaque blob  ───►  nested fields  ───►  rows/columns by family  ───►  entities + relationships
 Key-Value          Document             Wide-column                    Graph
 (least query power, max scale)                              (most relationship power)
```
The more structure the DB understands, the more it can index/query for you — and the harder it is to partition.

### 3.2 Key-value stores
- API: `GET`, `PUT`, `DELETE` (+ TTL, atomic increments, CAS).
- Value is opaque (Redis offers typed values: lists, sets, hashes, sorted sets — see [Redis](../06-caching/04-redis-and-distributed-caching.md)).
- Partitioning is trivial: `hash(key) mod N` or consistent hashing ([sharding](04-sharding-and-partitioning.md)).
- **In-memory** (Redis, Memcached) = cache/session/leaderboard; **durable** (DynamoDB, RocksDB-based, etcd) = system of record.
- Limits: no secondary queries unless the store adds indexes (DynamoDB GSI).

### 3.3 Document stores
- A **document** = nested JSON (arrays, sub-objects) addressed by `_id`. Schema optional.
- Secondary indexes on any field, including nested/array fields; rich queries (`$gt`, `$in`), aggregation pipelines.
- **Modelling rule:** *embed* data that is read together and has bounded size; *reference* data that is large, shared or unbounded.
  - Embed: order → line items (bounded).
  - Reference: blog post → comments (unbounded) – otherwise you hit the 16 MB MongoDB document cap and write amplification (rewriting a huge doc).
- Atomicity: single-document writes are atomic; multi-document transactions exist but cost throughput.

### 3.4 Wide-column stores
Often mis-explained as "columnar". It is **not** a column-oriented analytical store (that's ClickHouse/Parquet). It is a **sorted, distributed, multi-dimensional map**:

```
(partition_key) → sorted by (clustering_key) → { column_name: value, ... }  (sparse; rows may have different columns)
```
- The **partition key** decides *which node(s)* hold the data (hash-partitioned).
- The **clustering key** decides the **on-disk sort order inside the partition**, so range scans within a partition are sequential reads.
- Writes go to a **commit log + memtable**, flushed to immutable **SSTables**, merged by **compaction** (LSM tree — see [indexing](06-sql-tuning-and-indexing.md)). That makes writes append-only and extremely fast.
- **Query-first modelling:** you create one table *per query*, duplicating data. No joins, no ad-hoc `WHERE` on non-key columns (without `ALLOW FILTERING` scans or secondary indexes).

### 3.5 Graph databases
- **Property graph:** nodes (with labels/properties) and directed, typed edges (with properties).
- **Index-free adjacency** (native graph engines): each node stores direct pointers to neighbours, so hopping an edge is O(1), independent of total graph size.
- Query languages: Cypher, Gremlin, SPARQL.
- Shines at: friend-of-friend, recommendations, fraud rings, access-control paths, knowledge graphs. Struggles at: sharding (graphs resist clean cuts), bulk analytics.

### 3.6 Specialised stores (briefly)
| Type | Examples | Use for |
|---|---|---|
| Time-series | InfluxDB, TimescaleDB, Prometheus TSDB, M3 | Metrics, IoT; downsampling, retention, delta encoding |
| Search | Elasticsearch, OpenSearch, Solr | Full-text relevance, faceting (inverted index) |
| Vector | pgvector, Pinecone, Milvus, FAISS | Embedding similarity (ANN: HNSW, IVF) |
| Columnar OLAP | ClickHouse, BigQuery, Redshift | Analytics scans |
| Object store | S3, GCS | Blobs ([object storage](../13-case-studies/33-object-storage-s3.md)) |

## 4. How it works

### 4.1 Cassandra-style write path and ring
```mermaid
flowchart LR
  C["Client"] --> Co["Coordinator node<br/>(any node)"]
  Co -->|"hash(partition key) → token"| R1["Replica 1"]
  Co --> R2["Replica 2"]
  Co --> R3["Replica 3"]
  subgraph Node["Inside a replica"]
    CL["Commit log (append)"] --> MT["Memtable (RAM, sorted)"]
    MT -->|flush| SS["SSTable (immutable)"]
    SS --> CP["Compaction merges SSTables"]
  end
  R1 -.-> Node
```
- Consistency per request: `ONE`, `QUORUM`, `ALL`. With RF=3, `QUORUM` writes + `QUORUM` reads give R+W > N (2+2 > 3) → you read your latest quorum write ([quorum](../12-distributed-systems-advanced/06-gossip-quorum-crdt-and-cdc.md)).
- Reads may touch multiple SSTables (use **Bloom filters** to skip those without the key — [probabilistic data structures](../12-distributed-systems-advanced/04-probabilistic-data-structures.md)).
- Deletes write **tombstones**; they're purged at compaction after `gc_grace_seconds`. Heavy deletes → tombstone read storms (a classic Cassandra anti-pattern: using it as a queue).

### 4.2 Document read/write
```mermaid
sequenceDiagram
  participant App
  participant Router as mongos (router)
  participant S1 as Shard A (replica set)
  App->>Router: find({user_id: 7})
  Router->>Router: lookup shard key ranges (config servers)
  Router->>S1: targeted query
  S1-->>Router: docs
  Router-->>App: result
```
Queries without the shard key become **scatter-gather** (all shards) → latency = slowest shard.

### 4.3 Graph traversal vs SQL recursion
"Friends of friends of user 1":
```sql
-- SQL: self-joins per hop, cost grows with fan-out^hops against a big edge table
SELECT DISTINCT f2.friend_id
FROM friends f1 JOIN friends f2 ON f1.friend_id = f2.user_id
WHERE f1.user_id = 1;
```
```cypher
// Cypher: starts at one node, walks local pointers
MATCH (u:User {id:1})-[:FRIEND*2]->(fof) RETURN DISTINCT fof;
```
With an index on `(user_id)` SQL 2-hop is fine; 4–6 hops over billions of edges is where native graph engines pull ahead.

## 5. Real-world examples
- **DynamoDB** (key-value/wide-ish): partition key + optional sort key; used by Amazon for the cart, and widely for serverless backends. Based on lessons from [Dynamo](https://www.allthingsdistributed.com/files/amazon-dynamo-sosp2007.pdf) (the 2007 paper; the managed service differs).
- **Bigtable** ([paper](https://research.google/pubs/bigtable-a-distributed-storage-system-for-structured-data/)) → inspired HBase and Cassandra's data model; underlies many Google products.
- **Discord** stores trillions of messages with partition = `(channel_id, bucket)`, clustering = `message_id` — moved Cassandra → ScyllaDB (discord.com/blog).
- **MongoDB** used by many catalog/CMS-style apps (e.g., content and product data) for flexible shapes.
- **LinkedIn, Facebook TAO** model social graphs; TAO is a graph-shaped *API* over sharded MySQL with caching ([TAO paper](https://www.usenix.org/conference/atc13/technical-sessions/presentation/bronson)) — a good example that "graph" is an access pattern, not necessarily a graph engine.
- **Neo4j** common for fraud detection and recommendation engines.

## 6. Hands-on example

### 6.1 Modelling chat messages in Cassandra (CQL)
Query: *"latest 50 messages in a chat, then paginate backwards."*
```sql
CREATE TABLE messages_by_chat (
  chat_id     bigint,
  bucket      int,            -- e.g. yyyymm, bounds partition size
  message_id  timeuuid,       -- time-sortable
  sender_id   bigint,
  body        text,
  PRIMARY KEY ((chat_id, bucket), message_id)
) WITH CLUSTERING ORDER BY (message_id DESC);

SELECT * FROM messages_by_chat WHERE chat_id = 42 AND bucket = 202611 LIMIT 50;
```
- Partition key `(chat_id, bucket)` keeps partitions bounded (Cassandra's guideline: keep partitions in the low hundreds of MB / < ~100k rows) — without `bucket`, a busy group chat becomes a **hot, ever-growing partition**.
- A *second* query ("all messages by sender") needs a **second table** `messages_by_sender`; you write both (app or batch). That is denormalisation — see [file 05](05-federation-and-denormalization.md).

### 6.2 DynamoDB single-table sketch
| PK | SK | attrs |
|---|---|---|
| `USER#7` | `PROFILE` | name, email |
| `USER#7` | `ORDER#2026-11-29#42` | total |
| `ORDER#42` | `ITEM#A1` | qty, price |

`Query PK=USER#7 AND begins_with(SK,'ORDER#')` → all of a user's orders, newest first with `ScanIndexForward=false`. Access patterns decide the design; adding a new one later may need a GSI or a new table.

### 6.3 MongoDB embed-vs-reference
```js
// embed (bounded, read together)
{ _id: 42, user: 7, items: [ {sku:"A1", qty:2}, {sku:"B9", qty:1} ] }
// reference (unbounded)
{ _id: 9001, post_id: 5, author: 7, text: "…" }   // comments collection, index on post_id
db.comments.createIndex({ post_id: 1, _id: -1 })
```

## 7. Trade-offs & decision guide
| Type | Strengths | Weaknesses | Pick when |
|---|---|---|---|
| Key-value | Simplest, lowest latency, trivially shardable | No queries beyond key (+TTL) | Cache, sessions, feature flags, counters, idempotency keys |
| Document | Flexible schema, aggregate in one read, rich indexes | Joins weak; big/unbounded docs hurt; transaction cost | Catalogs, user profiles, CMS |
| Wide-column | Massive write throughput, linear scale, multi-DC | Rigid query-first modelling, no joins, tombstones, eventual consistency | Messaging history, time-series-ish events, activity logs |
| Graph | Natural relationship queries, deep traversals | Hard to shard, smaller ecosystem | Recommendations, fraud, social, permissions graph |
| Time-series | Compression, downsampling, retention | Narrow use | Metrics |
| Search | Relevance ranking, fuzzy, facets | Not a source of truth; eventual | Search boxes, log search |

Rule of thumb: **if you can't write the top 3 queries as "by this key, in this order", don't choose wide-column**.

## 8. Common pitfalls & anti-patterns
- ❌ **Hot partition:** monotonically increasing key (timestamp) or celebrity key concentrates load ([sharding](04-sharding-and-partitioning.md)).
- ❌ **Unbounded partition/document** (all messages of a chat in one partition; all comments in one doc).
- ❌ **Cassandra as a queue** — tombstones; use [Kafka/SQS](../07-asynchronism/01-message-queues.md).
- ❌ **Secondary indexes on high-cardinality / low-cardinality columns in Cassandra** → scatter-gather.
- ❌ Using `Scan` / `ALLOW FILTERING` in production paths.
- ❌ Using a graph DB where a 2-hop indexed join suffices.
- ❌ Treating Redis as durable primary store without understanding persistence ([Redis](../06-caching/04-redis-and-distributed-caching.md)).
- ❌ Using the search index as the system of record.
- ⚠️ Big values in KV stores (multi-MB) → store in object storage, keep a pointer.

## 9. Interview question bank
| # | Question | Level | Where it shows up | What a strong answer covers |
|---|---|---|---|---|
| 1 | Name the four main NoSQL types and a use case each | Beginner | Warm-up | KV cache, doc catalog, wide-col chat, graph social |
| 2 | Is wide-column the same as columnar? | Intermediate | Gotcha | No: row-partitioned sorted map vs column-oriented analytics storage |
| 3 | What are partition key vs clustering key? | Intermediate | Cassandra/Dynamo design | Distribution vs sort order within partition |
| 4 | Model chat history in Cassandra | Intermediate | Chat case study | `(chat_id,bucket)` + `message_id DESC`, bounded partitions |
| 5 | Embed or reference in a document DB? | Intermediate | Schema design | Bounded/read-together vs unbounded/shared |
| 6 | Why are writes fast in LSM-based stores? | Intermediate | Storage engines | Commit log + memtable, sequential I/O, compaction cost |
| 7 | What is a tombstone? Why is it a problem? | Advanced | Cassandra ops | Delete markers, gc_grace, read amplification |
| 8 | When is a graph DB better than SQL? | Intermediate | Social/recs | Multi-hop traversal, index-free adjacency |
| 9 | How would you implement "followers of followers" without a graph DB? | Advanced | News feed | Adjacency lists in KV/SQL + cache + precompute |
| 10 | Design DynamoDB tables for an e-commerce app | Advanced | E-commerce | Access patterns first, single-table, GSIs |
| 11 | How do you do secondary lookups in a KV store? | Intermediate | URL shortener | GSI, inverted index table, search service |
| 12 | What's a hot partition and how to mitigate? | Advanced | Any NoSQL | Key salting, bucketing, cache, adaptive capacity |
| 13 | Consistency choices in Cassandra with RF=3 | Intermediate | CAP follow-ups | ONE/QUORUM/ALL, R+W>N, latency vs staleness |
| 14 | Why not store everything in Redis? | Intermediate | Cache vs DB | RAM cost, persistence, durability trade-offs |
| 15 | Time-series DB vs Cassandra for metrics? | Advanced | Monitoring design | Compression, downsampling, query language, cardinality |
| 16 | Where does a vector DB fit? | Intermediate | Modern/AI add-ons | ANN indexes, hybrid with filters, not a source of truth |

## 10. Worked answers

### Q4: Model chat history in a wide-column store
**Model answer.**
- **Queries:** (1) latest N messages of a chat, paginated backwards; (2) messages after message X (sync); (3) maybe unread count per user (separate counter table).
- **Key design:** partition `(chat_id, bucket)`; clustering `message_id` (Snowflake/timeuuid) DESC. Bucket = month for busy chats (or a fixed message-count window) so a partition's size is bounded (e.g., 50 msg/s chat × 86,400 × 30 ≈ 130M rows/month—too big! so bucket by day/hour for such chats, or by `message_id / 10^6`). Show you do this arithmetic.
- **Write path:** `INSERT` is an append (commit log + memtable); ~tens of thousands of writes/s per node.
- **Read path:** `SELECT … LIMIT 50` reads the head of one partition → sequential, sub-10 ms; cache the latest page in Redis.
- **Replication:** RF=3 across AZs, `LOCAL_QUORUM` for reads and writes.
- **Edge:** edits/deletes are new rows/tombstones; keep them rare or soft-delete with a flag.

**Follow-ups**
- *"How to find messages by keyword?"* → ship to Elasticsearch asynchronously; Cassandra isn't a search engine.
- *"How do you paginate?"* → `WHERE message_id < :cursor LIMIT 50`; never offset.

### Q: Embed vs reference in MongoDB — design a blog with comments
**Model answer.** A post has a bounded set of attributes read together (title, body, tags, author snapshot) → embed. Comments are unbounded, written independently and concurrently, and queried by post with pagination → separate `comments` collection with index `{post_id:1, created_at:-1}`. Embedding comments would (a) hit the 16 MB limit on viral posts, (b) rewrite the entire document on every comment (write amplification), (c) make pagination awkward. Use a **bucket pattern** if you want locality (100 comments per bucket doc). Keep denormalised counters (`comment_count`) updated via `$inc`, accepting minor drift fixed by periodic reconciliation.

**Follow-ups**
- *"What if author renames themselves?"* → author name snapshot stales; either accept (historical) or fan-out update via async job.
- *"Shard key?"* → `post_id` hashed — comments for a post are co-located and distributed evenly.

### Q: Friends-of-friends recommendations at 500M users — graph DB?
**Model answer.** Native graph DBs struggle to shard 500M-node graphs with skewed degree (celebrities with 50M edges). Pragmatic approach:
1. Store adjacency lists in a sharded KV/wide-column (`user_id → [friend_ids]`, bucketed for big lists).
2. Online: for user u, fetch friends (≤ ~hundreds), fetch each friend's list in parallel (batch/multiget), count mutual friends with a hashmap, cap fan-out (sample top-K active friends), rank.
3. Offline: precompute recommendations nightly via a batch graph job (Spark/GraphX), store top-100 per user in KV.
4. Cache hot users. A graph DB is fine for ≤ low-billions of edges or specialised analyses (fraud).
Numbers: 300 friends × 300 = 90k candidate IDs per user — fine in memory; a 2-hop for a celebrity isn't, hence sampling/precompute.

**Follow-ups**
- *"How to keep it fresh?"* → incremental updates from the friendship-change stream; recompute only affected users.

### Q: What is a hot partition and how would you fix it?
**Model answer.** A single partition receiving disproportionate traffic (celebrity user, "today's" time bucket, popular product), exceeding per-partition throughput (e.g., DynamoDB ~3,000 RCU / 1,000 WCU per partition — a published figure; verify per current docs). Fixes: (1) **choose a higher-cardinality key** (compound `user_id#shard`); (2) **write sharding/salting** — append random suffix 0..N−1 and scatter-gather reads; (3) **caching** reads in front; (4) **split bucket by time + entity** instead of time alone; (5) **adaptive capacity/auto-splitting** where available; (6) for counters, **batch/aggregate** in memory before flushing. Trade-off: reads become N queries; choose N from traffic maths (hot key 50k writes/s ÷ 1k per-partition = ≥ 50 shards, round up for headroom).

**Follow-ups**
- *"Time-ordered keys?"* → prefix with a hash bucket to spread the 'now' write hotspot, reconstruct order with merge on read.

## 11. Interviewer's perspective
- **Probing:** do you derive keys from queries, and understand the physical model (LSM, partition, tombstone)?
- 🟢 **Green flags:** states access patterns before schema; bounds partition size with numbers; knows consistency knobs; knows when *not* to use NoSQL; distinguishes columnar vs wide-column; mentions CDC to search/analytics.
- 🔴 **Red flags:** "Cassandra supports joins via…"; one table with `ALLOW FILTERING`; unbounded partitions; using graph DB blindly; claiming MongoDB can't do transactions (outdated) or that it's always fine to embed.
- **Follow-up chain:** "Why that partition key?" → "What if one chat gets 1M msgs/hour?" → "How do you query by sender?" → "What happens on node loss?" → "How do you paginate?"

## 12. Cheat sheet
- KV = hash(key) → value; doc = key → nested JSON + indexes; wide-col = partition → sorted rows; graph = edges first-class.
- **Partition key = distribution; clustering key = ordering.**
- Wide-column is **write-optimised LSM**, **query-first**, **denormalised**.
- Embed bounded + co-read; reference unbounded + shared.
- Hot partition fixes: higher-cardinality key, salting, bucketing, cache.
- Tombstones + queue pattern = Cassandra pain.
- Graph engines win for deep traversals; adjacency lists + cache win at huge scale.
- Search/vector/time-series stores are **derived** stores, not systems of record.

## 13. Further reading
- [Bigtable paper](https://research.google/pubs/bigtable-a-distributed-storage-system-for-structured-data/) · [Dynamo paper](https://www.allthingsdistributed.com/files/amazon-dynamo-sosp2007.pdf)
- [Apache Cassandra data modeling docs](https://cassandra.apache.org/doc/latest/cassandra/developing/data-modeling/intro.html)
- [MongoDB data modeling](https://www.mongodb.com/docs/manual/data-modeling/)
- [AWS DynamoDB best practices](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/best-practices.html)
- [Neo4j graph database concepts](https://neo4j.com/docs/getting-started/get-started-with-neo4j/graph-database/)
- Next: [Replication](03-replication.md) · Index: [README](README.md)
