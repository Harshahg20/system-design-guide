# Sharding & Partitioning

> **Roadmap node(s):** Sharding · **Level:** Intermediate → Advanced · **Read time:** ~30 min
> **Prerequisites:** [Replication](03-replication.md), [SQL vs NoSQL](01-sql-vs-nosql.md), [Horizontal scaling](../04-load-balancing-and-app-layer/03-horizontal-scaling.md)

## 1. TL;DR
- **Partitioning** = splitting a dataset into pieces. **Sharding** = horizontal partitioning *across machines* so each node holds a subset of rows and handles a subset of traffic. It is how you **scale writes and storage** (replication can't).
- Strategies: **range**, **hash**, **directory/lookup**, **geo**, **composite**. Hash gives even load but kills range scans; range gives scans but invites hot spots.
- **The shard key is the most important decision.** A good key has **high cardinality, even access distribution, and appears in the dominant queries**; it is hard to change later.
- **Consistent hashing** (with virtual nodes) limits data movement to ~1/N when nodes are added/removed, versus ~(N−1)/N for `hash mod N`.
- Costs you accept: **no cross-shard joins/transactions**, scatter-gather queries, operational complexity, **hot shards**, **resharding pain**.
- Interview order of operations: **index → cache → replicas → vertical scale → partition tables → shard** ([federation](05-federation-and-denormalization.md) first if workload splits by domain).

## 2. Why this matters in interviews
Any design at "billions of rows" or "100k writes/s" requires you to say **how data is partitioned**: [URL shortener](../13-case-studies/01-url-shortener.md), [chat](../13-case-studies/11-chat-system-whatsapp.md), [news feed](../13-case-studies/10-news-feed-twitter.md), [distributed KV store](../13-case-studies/04-distributed-key-value-store.md), [ride sharing](../13-case-studies/14-ride-sharing-uber.md), [proximity service](../13-case-studies/15-proximity-service-yelp.md), [ticket booking](../13-case-studies/19-ticket-booking-bookmyshow.md). Interviewers grade: (1) key choice with reasoning, (2) what queries become expensive, (3) hot-shard mitigation, (4) resharding without downtime.

## 3. Core concepts (from first principles)

### 3.1 Vertical vs horizontal partitioning
| | Vertical partitioning | Horizontal partitioning (sharding) |
|---|---|---|
| Split by | **Columns** (move rarely-used/large columns to another table/DB) | **Rows** (subsets of rows to different tables/nodes) |
| Example | `users` ↔ `user_profile_blobs` | users 0–1M on shard 1, 1M–2M on shard 2 |
| Goal | Narrower rows, hot/cold separation | Scale writes, storage, throughput |
| Related | **Federation** (split by function/domain) | — |

Also: **partitioning inside one DB** (Postgres declarative partitions by month) helps pruning/retention/maintenance but doesn't add machines. Sharding = partitioning + placement on different nodes.

### 3.2 Sharding strategies
```mermaid
flowchart LR
  K["Shard key value"] --> R["Range:<br/>A–F → S1, G–M → S2"]
  K --> H["Hash:<br/>hash(k) mod N / ring"]
  K --> D["Directory:<br/>lookup table k → shard"]
  K --> G["Geo:<br/>region(k) → local cluster"]
```
| Strategy | Pros | Cons | Typical use |
|---|---|---|---|
| **Range** | Efficient range scans; easy to split a hot range | **Hot spots** on monotonic keys (time, auto-increment); uneven | Time-series (with care), Bigtable/HBase/Spanner (auto-split ranges) |
| **Hash** (mod N) | Even distribution | Range queries scatter; resharding moves ~all keys | Simple KV sharding |
| **Consistent hash** | Minimal movement on resize; even with vnodes | Range scans scatter; ring metadata | Cassandra, DynamoDB, memcached clients, CDN routing |
| **Directory (lookup)** | Full flexibility — move any tenant/user anytime | Lookup service is a SPOF/bottleneck; must be cached + HA | Multi-tenant SaaS, Vitess-like routing |
| **Geo** | Data residency (GDPR), latency | Uneven regional load; cross-region users | Region-sharded user data |
| **Composite** (e.g. hash(user) + range(time)) | Combines even spread + local ordering | Complex | Wide-column partition+clustering keys |

### 3.3 Choosing the shard key — a checklist
1. **Cardinality:** enough distinct values to spread across the max number of shards you'll ever want (`country` has ~200 → max 200 shards, no).
2. **Distribution/frequency:** values accessed roughly uniformly (no celebrity key).
3. **Query alignment:** the dominant queries include the key → single-shard ("targeted") instead of scatter-gather.
4. **Monotonicity:** avoid keys that increase with time (all new writes hit the last shard).
5. **Immutability:** the key shouldn't change (moving a row = delete+insert across shards).
6. **Transaction/join locality:** things updated together share the key (e.g. `user_id` for user + their orders).

### 3.4 Worked comparison: `user_id` vs `geo` vs `time`
Scenario: social app with 500M users, 50k writes/s, queries are "user's profile", "user's posts", "user's feed".

| Candidate key | Distribution | Query fit | Hot spots | Verdict |
|---|---|---|---|---|
| **`user_id` (hashed)** | Excellent (uniform) | Profile/posts/orders = single shard | Celebrity users (read-hot) → cache/replicate | ✅ Default choice |
| **Geo (country/region)** | Skewed (India/US ≫ Iceland); diurnal peaks | Good for locality & residency | Big countries become giant shards | ⚠️ Use for **residency/latency tier**, then hash *within* region |
| **Time (created_at)** | Terrible for writes: all writes to "current" shard | Great for "latest N / by date range" scans & TTL deletes | **The newest shard takes 100% of writes** | ❌ for OLTP writes; ✅ as *secondary* partitioning (partition tables by month for retention) |
| **user_id, range** | Skewed if IDs are sequential and new users are the active ones | Fine | Newest range hot | ⚠️ Prefer hash |
| **post_id (hashed)** | Uniform | "User's posts" becomes scatter-gather! | None | ❌ unless you keep secondary index |

**Resolution used in practice:** shard by `user_id`; for feeds, store `(user_id, post_time)` so a user's timeline is a range scan within a shard. For "global trending" (a scatter query) maintain a separate pre-aggregated store.

For a **multi-tenant SaaS** (`tenant_id` key): good isolation, but one huge tenant = hot shard → give big tenants dedicated shards via a **directory**.

Another example — **orders**: key by `customer_id` so "my orders" is single-shard, but "all orders of merchant M" is scatter-gather → maintain a second copy keyed by `merchant_id` (denormalise via CDC) — see [file 05](05-federation-and-denormalization.md).

## 4. How it works

### 4.1 Request routing: who knows where data lives?
```mermaid
flowchart TB
  C["Client"] --> P["Routing tier<br/>(proxy / mongos / Vitess vtgate)"]
  P -->|"shard map (cached)"| M[("Metadata / config store<br/>etcd, ZooKeeper, config servers")]
  P --> S1[("Shard 1<br/>primary + replicas")]
  P --> S2[("Shard 2")]
  P --> S3[("Shard 3")]
```
Three common patterns: (a) **client-side** (client library knows the map — memcached, Cassandra drivers), (b) **proxy tier** (Vitess, ProxySQL, Mongo `mongos`, Twemproxy), (c) **any node routes** (Dynamo/Cassandra coordinator forwards).

### 4.2 `hash mod N` is a trap
With N = 4 → 5, a key stays on its shard only if `h mod 4 == h mod 5` ≈ 1/5 chance... so ~80% of keys move. Real run (100k keys, MD5):
```
mod-N  4->5 nodes: 80.2% of keys move
```
Moving 80% of data = a massive migration plus cold caches (a cache **avalanche**, see [eviction & invalidation](../06-caching/03-eviction-and-invalidation.md)).

### 4.3 Consistent hashing
Place nodes (and keys) on a **hash ring** (0..2³²−1). A key belongs to the **first node clockwise**. Adding a node steals only the arc between it and its predecessor → ~1/N of keys move; removing a node hands its arc to its successor.

```mermaid
flowchart LR
  subgraph Ring["Hash ring (clockwise)"]
    direction LR
    A1["A#1"] --> B1["B#1"] --> C1["C#1"] --> A2["A#2"] --> B2["B#2"] --> C2["C#2"] --> A1
  end
  K["key k → hash → next vnode clockwise"] --> B2
```
- **Virtual nodes (vnodes):** each physical node owns many (e.g., 100–256) points → smooths imbalance, lets heterogenous machines own proportional shares (more vnodes = more capacity), and spreads a failed node's load across *all* survivors instead of overloading one neighbour.
- **Replication on the ring:** store a key on the next R distinct physical nodes clockwise (Dynamo preference list).
- Variants: **rendezvous (HRW) hashing**, **jump consistent hash** (Google; no ring memory, only supports append of nodes), **bounded-load consistent hashing**.
- Used by: Dynamo/Cassandra/Riak, memcached clients (ketama), CDNs, [load balancers](../04-load-balancing-and-app-layer/02-load-balancing-algorithms.md).

### 4.4 Fixed number of logical partitions (alternative to a ring)
Create many more partitions than nodes (e.g., 1024 logical shards on 8 nodes). `partition = hash(key) mod 1024` **never changes**; adding a node = **move whole partitions** to it. Used by Elasticsearch, Couchbase, Redis Cluster (16384 hash slots — [Redis](../06-caching/04-redis-and-distributed-caching.md)), Kafka partitions. Simple and predictable; partition count is the ceiling on parallelism, so over-provision (but too many hurts: metadata, file handles).

### 4.5 Resharding strategies
| Strategy | How | Pros | Cons |
|---|---|---|---|
| **Over-provision logical shards upfront** (e.g., 4096 logical on 16 physical) | Move whole logical shards to new hosts | No key remapping; easy | Must guess early; per-shard overhead |
| **Dynamic range splitting** | Shard exceeds size/QPS threshold → split at median key, move half | Automatic, adaptive (Bigtable, Spanner, HBase, CockroachDB, MongoDB chunks) | Splits cause transient load; monotonic keys still hot until split |
| **Consistent hashing + new node** | New node takes arcs from neighbours | Minimal movement | Neighbours stream data (load) |
| **Double-write / dual-read migration** | See below | Zero downtime for arbitrary scheme change | Dev effort |
| **Directory re-pointing** | Update lookup entry per tenant | Surgical | Needs lookup layer |

**Zero-downtime resharding (the classic runbook):**
```mermaid
sequenceDiagram
  participant App
  participant Old as Old shard(s)
  participant New as New shard(s)
  Note over App,New: 1. Provision new cluster, create schema
  App->>Old: reads + writes
  Note over Old,New: 2. Backfill: snapshot + copy, then stream changes (CDC/binlog)
  Old-->>New: continuous replication
  Note over App,New: 3. Verify: row counts / checksums / shadow reads
  App->>Old: 4. Dual-write (old authoritative) — optional
  Note over App,New: 5. Cutover: pause writes briefly (seconds) or use fence, lag = 0
  App->>New: 6. Reads + writes switch via shard map flip
  Note over Old: 7. Keep old read-only for rollback window, then delete
```
Real-world tooling: **Vitess `MoveTables`/`Reshard`** (VReplication), MongoDB balancer (chunk migrations), Citus `rebalance_table_shards`, Instagram/Pinterest-style logical shards (thousands of Postgres schemas mapped onto fewer hosts).

### 4.6 Hot shards & hot keys
| Cause | Fix |
|---|---|
| Monotonic key | Hash prefix; or use `(hash(id)%B, time)` composite |
| Celebrity / viral key | **Cache** in front, **replicate** hot item to many nodes (read), **split key** with salt `key#0..N-1` (write) and aggregate on read |
| Big tenant | Dedicated shard via directory |
| Skewed range | Split range at hot point (auto-split) |
| Burst of "now" | Queue/buffer writes ([queue-based load leveling](../10-cloud-design-patterns/03-messaging-patterns.md)) |

### 4.7 Cross-shard operations
- **Queries without shard key** → scatter-gather: latency = slowest shard. Tail amplification: if each shard is slow (> its p99) 1% of the time and a query fans out to 100 shards, the chance at least one is slow is `1 − 0.99^100 ≈ 63%` — so the *fan-out* request's typical latency looks like a single shard's p99. Mitigate with hedged requests and by limiting fan-out.
- **Joins:** avoid; co-locate (same key), broadcast small tables to all shards (reference/dimension tables), or denormalise.
- **Transactions:** keep within a shard; otherwise [saga/2PC](../12-distributed-systems-advanced/02-distributed-transactions-saga-2pc.md).
- **Global secondary indexes:** (a) *local* index per shard (writes cheap, reads scatter) vs (b) *global* index partitioned by indexed term (reads cheap, writes touch multiple shards, async-updated).
- **Auto-increment IDs:** collide across shards → use [Snowflake/ULID/UUID](../12-distributed-systems-advanced/05-distributed-locking-and-id-generation.md) or per-shard ID ranges.
- **Aggregates/ORDER BY LIMIT:** merge per-shard top-K.

## 5. Real-world examples
- **Instagram:** thousands of *logical* Postgres shards mapped to fewer physical servers; IDs embed shard ID (41-bit time, 13-bit shard, 10-bit sequence) — [post](https://instagram-engineering.com/sharding-ids-at-instagram-1cf5a71e5a5c).
- **Pinterest:** shards MySQL by object ID with the shard ID embedded in the 64-bit ID; never joins across shards; 2013 engineering post "Sharding Pinterest".
- **Slack, GitHub, YouTube, Shopify:** Vitess (born at YouTube) for MySQL sharding.
- **MongoDB:** range or hashed shard keys; chunk splitting + balancer.
- **Cassandra / DynamoDB:** consistent hashing with partition keys; DynamoDB splits partitions automatically.
- **Google Spanner / Bigtable / CockroachDB:** range-sharded, automatic splitting & rebalancing.
- **Redis Cluster:** 16384 hash slots, `CRC16(key) mod 16384`.

## 6. Hands-on example

### 6.1 Consistent hashing with virtual nodes (runnable Python)
```python
import bisect, hashlib
from collections import Counter

def h(s: str) -> int:
    return int(hashlib.md5(s.encode()).hexdigest(), 16) % (2**32)

class ConsistentHashRing:
    def __init__(self, nodes=(), vnodes=100):
        self.vnodes, self.ring, self.owner = vnodes, [], {}
        for n in nodes: self.add(n)
    def add(self, node):
        for i in range(self.vnodes):
            p = h(f"{node}#{i}")
            self.owner[p] = node
            bisect.insort(self.ring, p)
    def remove(self, node):
        self.ring = [p for p in self.ring if self.owner[p] != node]
        self.owner = {p: n for p, n in self.owner.items() if n != node}
    def get(self, key):
        i = bisect.bisect(self.ring, h(key)) % len(self.ring)   # first vnode clockwise
        return self.owner[self.ring[i]]

if __name__ == "__main__":
    keys = [f"user:{i}" for i in range(100_000)]
    before = {k: h(k) % 4 for k in keys}
    after  = {k: h(k) % 5 for k in keys}
    moved = sum(before[k] != after[k] for k in keys) / len(keys)
    print(f"mod-N  4->5 nodes: {moved:.1%} of keys move")
    ring = ConsistentHashRing(["A", "B", "C", "D"])
    b = {k: ring.get(k) for k in keys}
    print("load per node (4 nodes):", dict(sorted(Counter(b.values()).items())))
    ring.add("E")
    a = {k: ring.get(k) for k in keys}
    moved = sum(b[k] != a[k] for k in keys) / len(keys)
    print(f"ring   4->5 nodes: {moved:.1%} of keys move (ideal 20.0%)")
    print("only to new node:", all(a[k] == "E" for k in keys if a[k] != b[k]))
```
Actual output:
```
mod-N  4->5 nodes: 80.2% of keys move
load per node (4 nodes): {'A': 24698, 'B': 24466, 'C': 23851, 'D': 26985}
ring   4->5 nodes: 14.8% of keys move (ideal 20.0%)
only to new node: True
```
Key takeaways: ring moves roughly 1/N (variance from 100 vnodes; raise vnodes to tighten), and **keys only move to the new node** — never between existing nodes.

### 6.2 Sizing arithmetic
Requirement: 100k writes/s, 20 TB, each shard (primary) handles ≤ 5k writes/s and ≤ 2 TB comfortably.
- By writes: 100k / 5k = 20 shards. By storage: 20 TB / 2 TB = 10 shards. → **≥ 20 shards**; with 2× headroom for 2 years of growth and skew → **~48 → round to 64 logical shards**, started on e.g. 16 hosts (4 logical each) so you can scale to 64 hosts later with no re-hashing.
- Each shard has 2 replicas → 16 × 3 = 48 DB nodes initially.

### 6.3 Postgres hash partition by user (single node illustration)
```sql
CREATE TABLE orders (
  id BIGINT, user_id BIGINT NOT NULL, created_at TIMESTAMPTZ NOT NULL, total BIGINT,
  PRIMARY KEY (user_id, id)
) PARTITION BY HASH (user_id);
CREATE TABLE orders_p0 PARTITION OF orders FOR VALUES WITH (MODULUS 8, REMAINDER 0);
-- ... p1..p7; each partition can later be moved to a different server (Citus / postgres_fdw)
EXPLAIN SELECT * FROM orders WHERE user_id = 42;   -- "partition pruning": only one partition scanned
```

## 7. Trade-offs & decision guide
| Situation | Recommendation |
|---|---|
| Point lookups by id, evenly spread | Hash / consistent hash on id |
| Range scans on key (time ranges, alphabetical) | Range sharding with auto-split; composite key to avoid hot tail |
| Multi-tenant SaaS with whales | Tenant ID + directory |
| Data residency | Geo tier first, hash within |
| Don't know final scale | Many logical shards over few hosts |
| Need joins/transactions across entities | Co-locate by common key, or use distributed SQL (Spanner/Cockroach/Vitess) |
| Unsure whether to shard | Don't yet — indexes, cache, replicas, partitioned tables first |

## 8. Common pitfalls & anti-patterns
- ❌ **Sharding too early** (or too late: resharding at 90% capacity under load is brutal).
- ❌ Shard key = timestamp / auto-increment (write hotspot).
- ❌ Low-cardinality key (country, status, boolean).
- ❌ Key that doesn't match dominant query → everything is scatter-gather.
- ❌ `hash mod N` with N expected to change.
- ❌ Cross-shard transactions in the hot path.
- ❌ Unique constraints enforced per shard only (global uniqueness silently lost) — use the key in the unique index or an ID service.
- ❌ Forgetting rebalancing causes cache avalanche.
- ❌ Not planning for the shard map as a dependency: it needs HA and caching.
- ⚠️ Cross-shard "SELECT COUNT(*)"/analytics belongs in a warehouse, fed via CDC.

## 9. Interview question bank
| # | Question | Level | Where it shows up | What a strong answer covers |
|---|---|---|---|---|
| 1 | What is sharding and why do we need it? | Beginner | Scale discussion | Horizontal partitioning; scales writes/storage; cost |
| 2 | Sharding vs partitioning vs replication | Beginner | Warm-up | Placement vs split vs copy |
| 3 | Name sharding strategies and trade-offs | Intermediate | Design | Range, hash, directory, geo |
| 4 | How would you choose a shard key for X? | Intermediate | All case studies | Cardinality, distribution, query alignment, immutability |
| 5 | Shard by user_id vs geo vs time — compare | Intermediate | Social/feeds | Table above; hot tail for time; skew for geo |
| 6 | Why is `hash mod N` bad? Explain consistent hashing | Intermediate | KV store, cache | 80% movement vs 1/N; ring + vnodes |
| 7 | Why virtual nodes? | Intermediate | Follow-up | Balance, heterogeneity, failure spread |
| 8 | How do you reshard without downtime? | Advanced | Operations | Backfill + CDC + verify + cutover + rollback |
| 9 | Handle a celebrity/hot key | Advanced | Feeds, e-commerce flash sale | Cache, replicate, salting, local aggregation |
| 10 | How do you do joins across shards? | Intermediate | Follow-up | Avoid, co-locate, broadcast, denormalise, app-side |
| 11 | Secondary index on a sharded table | Advanced | Search by email | Local vs global index; lookup table |
| 12 | Unique IDs across shards | Intermediate | Any | Snowflake/ULID, shard bits, ticket server |
| 13 | Transaction across shards | Advanced | Payments | Co-locate, saga, 2PC trade-offs |
| 14 | Range vs hash sharding in Bigtable-like systems | Advanced | Storage design | Auto-split, hot tail, prefix salting |
| 15 | How many shards do you need? | Intermediate | Capacity | Max of write/storage constraints, headroom |
| 16 | What does scatter-gather do to tail latency? | Advanced | Performance | 1 − 0.99^N; hedged requests, limit fan-out |
| 17 | How does Redis Cluster shard? | Intermediate | Cache | 16384 slots, CRC16, resharding by slot migration |
| 18 | Where is the shard map stored? | Intermediate | Routing | Config store (etcd/ZK), cached in routers |

## 10. Worked answers

### Q5: Shard key for a 500M-user social app: `user_id` vs geo vs time?
**Model answer.**
- **Workload:** 50k writes/s, reads dominated by "my feed/profile/posts". 
- **Time:** every new write has `now` as its key → one shard receives 100% of writes while old shards idle. Great for archival/TTL (drop a month partition) but a write-scalability dead end. Use as *intra-shard* partition for retention.
- **Geo:** gives locality and residency, but population is wildly uneven (a single country may be 30% of users) and has strong diurnal peaks; one shard per country can't be split further. Reasonable as a **first-level routing tier** (EU users live in EU clusters), but *inside* a region you still need a spread key.
- **`user_id` hashed:** uniform spread across 64+ logical shards, single-shard for profile/posts/orders, transactions per user are local. Weak spots: celebrities (read hot → cache + replicate) and queries not keyed on user (global search/trending → separate index/pipeline).
- **Decision:** `shard = hash(user_id) mod 4096` logical shards, mapped via directory to physical hosts; geo as a residency tier; time as a secondary partition + clustering order `(user_id, created_at DESC)` for timelines.

**Follow-ups**
- *"What about friends' posts (feed)?"* → fan-out-on-write into per-user feed tables keyed by follower id, hybrid for celebrities ([news feed](../13-case-studies/10-news-feed-twitter.md)).
- *"User moves country?"* → directory entry lets you move the user's logical shard assignment; or keep home region fixed.

### Q6: Why is consistent hashing better than `hash mod N`? Explain with vnodes.
**Model answer.**
- Mod-N: node count appears in the formula; changing N remaps ≈ (N−1)/N keys. Going 4→5 moves ~80% (measured 80.2%); caches go cold, DBs stream terabytes.
- Ring: nodes and keys map to the same circular space; key → first node clockwise. Adding node X inserts points on the ring; only keys between X and its predecessor move, ≈ 1/(N+1) of keys (measured 14.8%, ideal 20%), **only onto X**.
- Without vnodes, N random points make arcs of very different size (standard deviation comparable to the mean) → uneven load, and a dead node dumps all load on its single successor (cascading failure). With 100–256 vnodes per node, load deviates by a few %, and a failed node's keys spread over all survivors. Heterogeneous hardware gets proportionally more vnodes.
- Replication: take the next R *distinct physical* nodes (skip vnodes of the same host).
- Cost: ring metadata (N×vnodes entries, fine), scans across keys are scattered, and rebalancing still streams data.
- Alternatives: fixed slots (Redis: 16384), rendezvous hashing (compute score per node; no ring state; O(N) lookup), jump hash.

**Follow-ups**
- *"Hot key on the ring?"* → vnodes don't help a single hot key; replicate/cache/salt it.
- *"How do clients learn about the ring?"* → gossip (Dynamo/Cassandra) or config store; stale maps → redirects (`MOVED` in Redis).

### Q8: Reshard a 20 TB, 50k-write/s sharded database from 8 to 32 shards with no downtime.
**Model answer.**
1. **Prepare:** provision 24+ new nodes (or 32 new), same schema; ensure all tables have PKs; choose the new mapping (if using logical shards, it's just moving logical shards — skip to step 3 with a copy of whole logical shards).
2. **Backfill:** consistent snapshot per source shard → bulk load to targets (parallel, throttled so p99 latency stays within SLO). Capture the replication position at snapshot time.
3. **Catch up:** stream changes since the snapshot via binlog/WAL (Vitess VReplication, Debezium, Citus logical replication). Lag converges to < 1 s.
4. **Verify:** per-table row counts and chunked checksums; **shadow reads** comparing old/new for a sampled % of production traffic.
5. **Cutover:** flip the shard map (version-numbered) — brief write fence (seconds) so lag reaches 0; routers reload. Writes go to the new topology; reverse replication new→old keeps a rollback path for days.
6. **Cleanup:** after the rollback window, drop old data; re-run balancer checks.
Risks: IO contention (throttle), hot shards during copy, schema changes mid-migration (freeze DDL), long transactions blocking snapshot, ID collisions (use global IDs). Time estimate: 20 TB at 100 MB/s per stream × 16 parallel streams ≈ 20,000,000 MB / 1,600 MB/s ≈ 3.5 h of raw copy; plan days with throttling.

**Follow-ups**
- *"How do you make this trivial next time?"* → logical shards (4096+) from day one.
- *"What if you need to change the shard key itself?"* → same procedure but dual-write with a *new* keyed copy; much harder — a reason to pick the key carefully.

### Q9: One celebrity key is receiving 50k writes/s (likes counter) and the shard is melting.
**Model answer.** Per-partition write limit is ~1k–5k/s, so one logical counter can't live on one shard. Fixes:
- **Write sharding the counter:** `likes:{post}:{rand 0..63}`; each increment hits a random sub-counter (64 × ~800/s); read = sum of 64 (cache the sum for 1–5 s).
- **Local aggregation/batching:** app servers or a stream processor (Kafka + Flink) aggregate per-second deltas and write one update/s/post.
- **Approximate/eventual** is fine for likes; for money-like counters use ledger rows.
- **Reads:** cache; replicate hot object to multiple nodes with random choice.
- Detect hot keys (count-min sketch / top-K per shard) and auto-apply salting only to those — avoids paying scatter-read for all keys. See [probabilistic data structures](../12-distributed-systems-advanced/04-probabilistic-data-structures.md).

**Follow-ups**
- *"Exact like counts?"* → unique `(user,post)` rows give correctness; counter is a cache of count(*).

## 11. Interviewer's perspective
- **Probing:** can you pick a key from queries, quantify shard count, and explain the pain (cross-shard, resharding, hot keys)?
- 🟢 **Green flags:** defers sharding until needed; explains key criteria; uses logical shards/consistent hashing; plans resharding; handles hot keys; mentions global IDs and secondary indexes; calls out scatter-gather tail latency.
- 🔴 **Red flags:** "shard by timestamp"; `mod N` with no resize plan; ignores cross-shard queries; no answer to celebrity key; "sharding is just adding servers".
- **Chain:** "Which key?" → "What queries break?" → "Add a shard — what moves?" → "Hot shard?" → "Transaction across two users?" → "How do you enforce unique email?"

## 12. Cheat sheet
- Shard key = **high cardinality + uniform + in dominant queries + immutable**.
- Hash = even/no scans; range = scans/hot tail; directory = flexible; geo = residency.
- **mod N moves ~(N−1)/N; consistent hashing moves ~1/N.**
- Use **many logical shards on few hosts**; scale by moving logical shards.
- Redis Cluster = **16384 slots**; Cassandra = ring + vnodes; Spanner/Bigtable = range auto-split.
- Cross-shard: avoid joins/txns; co-locate; saga; denormalise.
- Hot key: **cache, replicate, salt, aggregate**.
- Reshard = **backfill → CDC catch-up → verify → cutover → rollback window**.
- Scatter-gather tail: `1 − 0.99^N`.
- Sharding is last resort after index/cache/replicas/partitions.

## 13. Further reading
- Kleppmann, *DDIA*, ch. 6 (Partitioning)
- [Consistent hashing — Karger et al. (1997)](https://dl.acm.org/doi/10.1145/258533.258660) · [Dynamo paper](https://www.allthingsdistributed.com/files/amazon-dynamo-sosp2007.pdf)
- [Vitess docs: Resharding](https://vitess.io/docs/reference/vreplication/reshard/)
- [Instagram: Sharding & IDs](https://instagram-engineering.com/sharding-ids-at-instagram-1cf5a71e5a5c)
- [MongoDB sharding docs](https://www.mongodb.com/docs/manual/sharding/)
- [Redis Cluster spec](https://redis.io/docs/latest/operate/oss_and_stack/reference/cluster-spec/)
- [System Design Primer — Sharding](https://github.com/donnemartin/system-design-primer#sharding)
- Next: [Federation & denormalization](05-federation-and-denormalization.md) · Index: [README](README.md)
