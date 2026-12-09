# SQL Tuning & Indexing

> **Roadmap node(s):** SQL Tuning (indexes, query plans, normalization, connection pooling) · **Level:** Intermediate · **Read time:** ~30 min
> **Prerequisites:** [SQL vs NoSQL](01-sql-vs-nosql.md), [Federation & denormalization](05-federation-and-denormalization.md)

## 1. TL;DR
- **Measure first:** find the slow queries (slow-query log, `pg_stat_statements`, APM), read the plan with **`EXPLAIN (ANALYZE)`**, then change one thing at a time.
- **Indexes** turn full scans (O(n)) into tree lookups (O(log n)). Most relational engines use **B+trees**; write-optimised engines (Cassandra, RocksDB, LevelDB, HBase) use **LSM trees**.
- A **composite index** follows the **leftmost-prefix rule**: put equality columns first, then range/sort columns. A **covering index** answers the query from the index alone.
- Classic killers: **missing index, function on an indexed column, leading-wildcard `LIKE`, implicit type casts, `SELECT *`, N+1 queries, `OFFSET` pagination, giant transactions, no connection pooling**.
- Every index **speeds reads and taxes writes** (extra B-tree to update, more disk/RAM). Index what you query, drop what you don't.
- Beyond queries: **connection pooling**, **partition large tables**, **normalise the OLTP schema (3NF) and denormalise deliberately**, use the smallest sufficient data types, and keep statistics fresh (`ANALYZE`).

## 2. Why this matters in interviews
"The query is slow — what do you do?" is a universal follow-up. It tests whether you can reason about **how the database executes** (plans, indexes, I/O), not just name "add an index". It underlies every schema/index choice in case studies: [URL shortener](../13-case-studies/01-url-shortener.md) (unique index on code), [e-commerce](../13-case-studies/22-ecommerce-amazon.md) (composite on `(user_id, created_at)`), [ticket booking](../13-case-studies/19-ticket-booking-bookmyshow.md), [leaderboard](../13-case-studies/28-leaderboard.md). Also the first rung of the **performance antipatterns**: [Busy Database, Chatty I/O, Extraneous Fetching](../08-performance-antipatterns/01-data-and-io-antipatterns.md).

## 3. Core concepts (from first principles)

### 3.1 Why scans are slow
Disk/SSD are accessed in **pages** (typically 8 KB in Postgres, 16 KB in InnoDB). A table of 200M rows × 100 B = 20 GB = ~2.5M pages. A full scan reads all of them (sequential I/O at, say, 1 GB/s ≈ 20 s). An index lookup reads ~3–4 pages. That is the whole game: **reduce pages touched**.

### 3.2 B+tree indexes
- A balanced tree where internal nodes hold **separator keys** and leaves hold **(key → row pointer or the row itself)**, leaves **linked** for range scans.
- **Fan-out** is large (hundreds of keys per 8–16 KB page), so depth is tiny: with fan-out 500, 3 levels index 500³ = 125M keys; 4 levels → 62.5B. Top levels sit in RAM → a lookup is typically 1–2 disk reads.
- Supports: equality, ranges (`BETWEEN`, `<`, `>`), `ORDER BY` on the key, prefix `LIKE 'abc%'`, min/max.
- **Clustered index** (InnoDB primary key, SQL Server clustered): the table *is* the B+tree ordered by PK; secondary indexes store the **PK** and need a second lookup ("bookmark lookup"). Postgres is **heap-based**: all indexes point to a heap tuple ID (ctid).
  - Implication: in InnoDB, a **random UUID PK** causes page splits and scattered inserts; sequential/time-ordered IDs (Snowflake, UUIDv7, ULID — [ID generation](../12-distributed-systems-advanced/05-distributed-locking-and-id-generation.md)) insert at the right edge.

```mermaid
flowchart TB
  R["Root: [100 | 200]"] --> A["[10 | 40 | 70]"]
  R --> B["[120 | 150 | 180]"]
  R --> C["[220 | 260 | 300]"]
  A --> L1["leaf: 10..39 →"]
  A --> L2["leaf: 40..69 →"]
  A --> L3["leaf: 70..99 →"]
  L1 -.next.-> L2 -.next.-> L3
```

### 3.3 Index types you should know
| Type | What for | Notes |
|---|---|---|
| **B-tree** (default) | =, range, sort, prefix | Workhorse |
| **Hash** | exact equality only | No range; Postgres hash indexes are WAL-logged since v10 |
| **Composite (multi-column)** | multi-predicate queries | Leftmost-prefix rule |
| **Covering / INCLUDE** | index-only scan | `CREATE INDEX … INCLUDE (col)` in Postgres/SQL Server |
| **Partial / filtered** | index a subset (`WHERE status='NEW'`) | Small + fast |
| **Expression / functional** | `lower(email)` | Match the query expression |
| **Unique** | constraint + lookup | Enforces uniqueness |
| **GIN / inverted** | arrays, JSONB, full-text | Many keys per row |
| **GiST / R-tree / SP-GiST** | geospatial, ranges | [Proximity](../13-case-studies/15-proximity-service-yelp.md) |
| **Bitmap / columnar** | low-cardinality analytics | OLAP engines |
| **BRIN** | huge append-only, correlated (time) tables | Tiny; coarse block ranges |

### 3.4 B-tree vs LSM tree
| Aspect | **B+tree** (Postgres, MySQL/InnoDB, SQL Server, Oracle) | **LSM tree** (Cassandra, RocksDB, LevelDB, HBase, ScyllaDB) |
|---|---|---|
| Write path | **In-place update** of pages (+WAL); random I/O | **Append** to WAL + in-memory memtable; flush sorted immutable files (**SSTables**); sequential I/O |
| Read path | 1 tree traversal, predictable | Check memtable + possibly many SSTables (use **Bloom filters**, block indexes) |
| Write amplification | Moderate (page rewrite + WAL) | Compaction rewrites data multiple times (often higher overall, but sequential) |
| Read amplification | Low | Higher (multiple levels) |
| Space amplification | Page fragmentation (~70% fill) | Stale versions until compaction |
| Range scans | Excellent (linked leaves) | Good, merging iterators |
| Deletes | In place | **Tombstones** until compaction |
| Best for | Read-heavy / mixed OLTP, strong transactional semantics | **Write-heavy / ingest**, time-series, logs |
| Pain | Random write IOPS on spinning disk; page splits | Compaction stalls, read latency spikes, tombstone storms |

```mermaid
flowchart LR
  W["write"] --> WAL["WAL (append)"]
  W --> MT["Memtable (sorted, RAM)"]
  MT -->|"flush when full"| L0["L0 SSTables"]
  L0 -->|compaction| L1["L1 (bigger, sorted, non-overlapping)"]
  L1 -->|compaction| L2["L2 …"]
  RD["read"] --> MT
  RD --> BF{"Bloom filter<br/>might contain key?"}
  BF -->|yes| L0
  BF -->|yes| L1
```
Tiny runnable toy in §6.4 shows memtable → sorted runs → tombstones → compaction.

### 3.5 Reading `EXPLAIN`
Key vocabulary (Postgres names; MySQL/others analogous):
- **Seq Scan / Table scan:** reads everything. Fine for tiny tables or when returning a big fraction of rows.
- **Index Scan:** walks the index, fetches rows from heap. **Index Only Scan:** all needed columns are in the index (and visibility map says rows are visible).
- **Bitmap Heap Scan:** collects matching row IDs from index(es), fetches heap pages in order — good for medium selectivity and combining indexes.
- **Join algorithms:** **Nested Loop** (great when outer is small and inner is indexed), **Hash Join** (build hash on smaller input; good for large unsorted equi-joins), **Merge Join** (both inputs sorted).
- **cost=startup..total, rows=estimate, actual time, loops, Buffers (shared hit/read)**. Large **estimate vs actual row mismatch** = stale statistics or correlated columns → plan is wrong.
- **Sort / Using filesort / Temp B-tree:** extra work an index could remove.
- **Selectivity:** fraction of rows a predicate matches. Index helps when selective (< ~5–10%); the planner may rightly ignore an index on a low-selectivity column (`status` with 3 values).

### 3.6 Query-writing rules of thumb
1. Select only needed columns (enables covering index; less I/O/network).
2. Keep predicates **sargable** (Search ARGument ABLE): don't wrap the indexed column — `WHERE created_at >= '2026-01-01'` ✅ vs `WHERE YEAR(created_at) = 2026` ❌; `WHERE email = lower(:x)` with stored lowercase ✅ vs `WHERE lower(email) = :x` ❌ (unless functional index).
3. Avoid implicit casts (`WHERE varchar_col = 123` can disable the index).
4. `LIKE 'abc%'` can use a B-tree; `LIKE '%abc'` can't (use trigram/GIN, reverse index, or search engine).
5. Use **keyset pagination** instead of `OFFSET`.
6. Prefer `EXISTS` to `COUNT(*) > 0`; `UNION ALL` to `UNION` when duplicates are impossible.
7. Batch writes (multi-row `INSERT`, `COPY`), keep transactions short.
8. Avoid `OR` across different columns (use `UNION` or separate indexes + bitmap OR).
9. `ORDER BY … LIMIT` benefits from an index matching the order.
10. Keep stats fresh: `ANALYZE`; watch autovacuum bloat (Postgres).

## 4. How it works

### 4.1 Life of a query
```mermaid
flowchart LR
  SQL["SQL text"] --> P["Parser"] --> RW["Rewriter"] --> OPT["Optimizer<br/>(cost model + statistics)"]
  OPT --> PL["Plan tree"] --> EX["Executor"] --> BP["Buffer pool (RAM cache)"] --> DK[("Disk pages")]
```
Cost-based optimizer enumerates access paths and join orders, estimates rows via **histograms / MCVs / n_distinct**, picks the lowest estimated cost. Bad stats → bad plan.

### 4.2 Composite index and the leftmost-prefix rule
Index `(user_id, status, created_at)` is a tree sorted by `user_id`, then `status` within user, then `created_at` within status.

| Query predicate | Uses index? | Why |
|---|---|---|
| `user_id = 7` | ✅ | prefix |
| `user_id = 7 AND status = 'PAID'` | ✅ | prefix of 2 |
| `user_id = 7 AND status='PAID' ORDER BY created_at DESC LIMIT 10` | ✅✅ | equality, equality, sorted → no sort node |
| `user_id = 7 AND created_at > X` | ⚠️ partial | uses `user_id` only; `created_at` can't seek past skipped `status` |
| `status = 'PAID'` | ❌ (skip-scan only in some DBs) | no leading column |
| `user_id = 7 AND status > 'N' AND created_at > X` | ⚠️ | range on `status` stops further narrowing |

**Rule:** columns with **equality** first, then **one range/sort** column last. Order among equality columns: most selective first is a heuristic but matters less than query coverage.

### 4.3 Covering index
`SELECT user_id, created_at, total FROM orders WHERE user_id = 7` with index `(user_id, created_at) INCLUDE (total)` → **index-only scan**, zero heap access.

### 4.4 Index cost model (why not index everything)
- Each `INSERT` updates *every* index (k indexes → k+1 writes); `UPDATE` of an indexed column too. Postgres HOT updates avoid index writes if no indexed column changes.
- Disk/RAM: indexes compete with data for the buffer pool.
- Rule: keep indexes to what the **top queries** need; periodically find unused ones (`pg_stat_user_indexes.idx_scan = 0`).

### 4.5 The N+1 query problem
App does 1 query to get N parents, then N queries (one per parent) for children (typical with ORMs' lazy loading):
```
1: SELECT id, user_id FROM orders WHERE created_at > ... LIMIT 100;     -- 1 query
N: SELECT name FROM users WHERE id = ?;  × 100                            -- 100 queries (N)
```
Cost = 101 round trips × (RTT 0.5 ms + parse/plan/exec) ≈ 50–100 ms, in a loop of pages → thousands of queries; connection pool exhausted.
Fixes: **JOIN**, **batched `IN (…)`** (ORM "eager/`prefetch_related`/`JOIN FETCH`/DataLoader"), caching, or denormalised snapshot.

### 4.6 Connection pooling
Opening a DB connection costs TCP+TLS+auth (+ a backend process in Postgres, ~MBs of RAM). A pool (HikariCP, pgbouncer, RDS Proxy) **reuses** connections and **caps concurrency**.
- Size: roughly `connections ≈ (cores × 2) + effective_spindles` as a starting heuristic for a DB server; more connections ≠ more throughput (context switching, lock contention). App-side: sum over all app instances must stay under DB `max_connections`.
- Little's law: concurrent queries = QPS × avg query time → 2,000 QPS × 5 ms = 10 in flight; a pool of 20–30 suffices ([latency vs throughput](../01-foundations/04-latency-vs-throughput.md)).
- pgbouncer modes: *session*, *transaction* (most common; breaks session state/prepared statements in some configs), *statement*.

### 4.7 Pagination
```sql
-- OFFSET: reads and discards 100,000 rows each time → O(offset)
SELECT * FROM orders ORDER BY id DESC LIMIT 20 OFFSET 100000;
-- Keyset (seek): uses the index → O(log n) regardless of page depth
SELECT * FROM orders WHERE id < :last_seen_id ORDER BY id DESC LIMIT 20;
```
For non-unique sort keys use a tuple cursor `(created_at, id) < (:ts, :id)`. Also stable under inserts (no skipped/duplicate rows).

### 4.8 Normalization, partitioning, and other levers
- **Normalise to 3NF** for OLTP writes; **denormalise deliberately** for read paths ([file 05](05-federation-and-denormalization.md)).
- **Data types:** `INT` vs `BIGINT`, `TIMESTAMPTZ`, `NUMERIC` for money (or integer cents), avoid `TEXT` for enums; smaller rows → more rows per page → fewer I/Os. Avoid `SELECT *` with large `TEXT/BLOB` columns (move to a side table / object store).
- **Table partitioning** (by time/hash): partition pruning, cheap retention (`DROP PARTITION` vs `DELETE`), smaller indexes per partition.
- **Archival** of cold data. **Replicas** for read offload ([replication](03-replication.md)). **Caching** ([caching layers](../06-caching/01-caching-fundamentals-and-layers.md)).
- **Batching & bulk load:** `COPY`, `INSERT … VALUES (…),(…)`; drop/disable indexes during huge loads then rebuild.
- **Vacuum/bloat (Postgres) & fragmentation (InnoDB):** update-heavy tables bloat; tune autovacuum.

## 5. Real-world examples
- **Stack Overflow / Shopify / GitHub:** scale mostly through disciplined indexing, query review, and caching before sharding (publicly discussed in their engineering write-ups).
- **Uber** migrated Postgres → MySQL in 2016 partly due to Postgres write amplification (every index points to physical tuple IDs → index updates on row updates) and replication design — a famous B-tree/heap storage trade-off post ([Uber Engineering](https://www.uber.com/blog/postgres-to-mysql-migration/)); Postgres has since added improvements, and the post is debated — good for illustrating the *mechanism*.
- **Discord / Netflix / Apple:** LSM-based Cassandra/ScyllaDB for ingest-heavy workloads.
- **Facebook RocksDB** (LSM) as storage engine under MyRocks (MySQL) to reduce space amplification.
- **PgBouncer** in front of Postgres is near-universal at scale because Postgres has a process-per-connection model.

## 6. Hands-on example

### 6.1 Indexes & EXPLAIN reasoning (actually run, SQLite)
Dataset: 20,000 users, 200,000 orders. Script:
```python
import sqlite3, random, time
c = sqlite3.connect(":memory:")
c.executescript("""
CREATE TABLE users  (id INTEGER PRIMARY KEY, name TEXT, email TEXT, country TEXT);
CREATE TABLE orders (id INTEGER PRIMARY KEY, user_id INT, status TEXT, total INT, created_at INT);
""")
random.seed(1)
c.executemany("INSERT INTO users VALUES (?,?,?,?)",
    [(i, f"u{i}", f"u{i}@x.com", random.choice(["IN","US","DE","FR"])) for i in range(1, 20_001)])
c.executemany("INSERT INTO orders VALUES (?,?,?,?,?)",
    [(i, random.randint(1, 20_000), random.choice(["NEW","PAID","SHIPPED"]),
      random.randint(100, 9999), i) for i in range(1, 200_001)])

def plan(q):
    print("\n" + q)
    for r in c.execute("EXPLAIN QUERY PLAN " + q): print("    ->", r[3])
def ms(fn, n=5):
    t = time.perf_counter()
    for _ in range(n): fn()
    return (time.perf_counter() - t) / n * 1000

q = "SELECT * FROM orders WHERE user_id = 777 ORDER BY created_at DESC LIMIT 10"
plan(q);  print(f"    {ms(lambda: c.execute(q).fetchall()):.3f} ms  (no index)")
c.execute("CREATE INDEX idx_user ON orders(user_id)")
plan(q);  print(f"    {ms(lambda: c.execute(q).fetchall()):.3f} ms  (index on user_id)")
c.execute("CREATE INDEX idx_user_created ON orders(user_id, created_at)")
plan(q);  print(f"    {ms(lambda: c.execute(q).fetchall()):.3f} ms  (composite index: no sort needed)")

plan("SELECT * FROM users WHERE lower(email) = 'u5@x.com'")      # function defeats index
c.execute("CREATE INDEX idx_email ON users(email)")
plan("SELECT * FROM users WHERE email = 'u5@x.com'")
```
Real output (plans are deterministic; millisecond timings vary by machine):
```
SELECT * FROM orders WHERE user_id = 777 ORDER BY created_at DESC LIMIT 10
    -> SCAN orders
    -> USE TEMP B-TREE FOR ORDER BY
    2.722 ms  (no index)           <- full scan of 200k rows + sort

    -> SEARCH orders USING INDEX idx_user (user_id=?)
    -> USE TEMP B-TREE FOR ORDER BY
    0.012 ms  (index on user_id)   <- ~200x faster; still sorts ~10 rows

    -> SEARCH orders USING INDEX idx_user_created (user_id=?)
    0.010 ms  (composite index: no sort needed)   <- the sort node disappeared

SELECT * FROM users WHERE lower(email) = 'u5@x.com'
    -> SCAN users                  <- function on column: index unusable
SELECT * FROM users WHERE email = 'u5@x.com'
    -> SEARCH users USING INDEX idx_email (email=?)
```
**Reasoning:** (1) No index → `SCAN` (O(n)), then sort the ~10 matches. (2) Index on `user_id` turns it into a seek. (3) Composite `(user_id, created_at)` stores each user's orders already ordered by `created_at`, so the "TEMP B-TREE FOR ORDER BY" step vanishes — and `LIMIT 10` can stop after 10 index entries. (4) `lower(email)` hides the column from the index (create `CREATE INDEX ON users (lower(email))` in Postgres if you need case-insensitive lookup).

### 6.2 PostgreSQL EXPLAIN ANALYZE — how to read it (illustrative output)
```sql
EXPLAIN (ANALYZE, BUFFERS)
SELECT * FROM orders WHERE user_id = 777 AND status = 'PAID' ORDER BY created_at DESC LIMIT 10;
```
```
Limit  (cost=0.43..38.2 rows=10 width=48) (actual time=0.03..0.09 rows=10 loops=1)
  Buffers: shared hit=14
  ->  Index Scan Backward using idx_orders_user_status_created on orders
        (cost=0.43..92.7 rows=24 width=48) (actual time=0.03..0.08 rows=10 loops=1)
        Index Cond: ((user_id = 777) AND (status = 'PAID'))
Planning Time: 0.15 ms   Execution Time: 0.12 ms
```
Checklist: *Scan type* (Index vs Seq)? *Estimated vs actual rows* (10× mismatch → `ANALYZE`, extended statistics)? *Sort/Hash nodes spilling to disk* (`Sort Method: external merge`)? *Buffers `read` vs `hit`* (cache misses)? *Loops* in nested loops (multiplies the inner cost)?

### 6.3 N+1 demonstration (ORM-style) and fix
```python
# N+1 (bad)
orders = db.query("SELECT id, user_id FROM orders ORDER BY id DESC LIMIT 100")
for o in orders:
    o.user = db.query_one("SELECT name FROM users WHERE id = %s", o.user_id)   # 100 round trips

# Batched (good): 2 queries
orders = db.query("SELECT id, user_id FROM orders ORDER BY id DESC LIMIT 100")
users  = {u.id: u for u in db.query("SELECT id, name FROM users WHERE id = ANY(%s)", [o.user_id for o in orders])}
for o in orders: o.user = users[o.user_id]

# Or one JOIN
db.query("SELECT o.id, u.name FROM orders o JOIN users u ON u.id = o.user_id ORDER BY o.id DESC LIMIT 100")
```
Note: in-process SQLite makes N+1 look cheap (microseconds per query) because there's **no network**, so a local benchmark hides the problem. Over a real network the cost is `N × RTT`: 2,000 × 0.5 ms = **1 s** versus ~10 ms for one query. The N+1 problem is about round trips and pool occupancy.

### 6.4 Tiny LSM tree (runnable Python)
```python
import bisect

class TinyLSM:
    TOMB = object()
    def __init__(self, memtable_limit=4):
        self.mem, self.runs, self.limit = {}, [], memtable_limit   # runs: newest first
        self.disk_reads = 0
    def put(self, k, v):
        self.mem[k] = v                                  # (a real LSM appends to a WAL first)
        if len(self.mem) >= self.limit: self._flush()
    def delete(self, k): self.put(k, self.TOMB)
    def _flush(self):
        self.runs.insert(0, sorted(self.mem.items()))    # sequential write of a sorted run
        self.mem = {}
    def get(self, k):
        if k in self.mem: return None if self.mem[k] is self.TOMB else self.mem[k]
        for run in self.runs:                            # newest -> oldest (read amplification)
            self.disk_reads += 1
            i = bisect.bisect_left(run, (k,))
            if i < len(run) and run[i][0] == k:
                return None if run[i][1] is self.TOMB else run[i][1]
        return None
    def compact(self):
        merged = {}
        for run in reversed(self.runs): merged.update(run)
        self.runs = [sorted((k, v) for k, v in merged.items() if v is not self.TOMB)]

if __name__ == "__main__":
    db = TinyLSM()
    for i in range(12): db.put(f"k{i:02d}", i)
    db.delete("k03"); db.put("k05", "new")
    print("sorted runs on disk:", len(db.runs))
    db.disk_reads = 0; print("get k00 ->", db.get("k00"), "| runs touched:", db.disk_reads)
    print("get k03 (deleted) ->", db.get("k03"))
    db.compact()
    db.disk_reads = 0; print("after compaction: runs =", len(db.runs), "| get k00 ->", db.get("k00"), "| runs touched:", db.disk_reads)
    print("k05 ->", db.get("k05"))
```
Output:
```
sorted runs on disk: 3
get k00 -> 0 | runs touched: 3
get k03 (deleted) -> None
after compaction: runs = 1 | get k00 -> 0 | runs touched: 1
k05 -> new
```
Observe: writes are only appends/flushes (fast); reads must probe several runs (**read amplification**) until compaction merges them and drops tombstones.

### 6.5 Back-of-envelope: do we need that index?
Table 100M rows, 120 B/row ≈ 12 GB. Query `WHERE user_id = ?` returns ~50 rows. Without index: scan 12 GB ≈ 12 s at 1 GB/s. With B-tree on BIGINT (8 B key + ~8 B pointer ≈ ~20 B/entry): ≈ 2 GB index, depth 3–4, ~4 page reads (top levels cached) + 50 random heap reads ≈ ~1–5 ms on SSD. Cost: +2 GB RAM/disk and maybe 10–30% extra per-insert time.

## 7. Trade-offs & decision guide
| Decision | Option A | Option B | Choose A when | Choose B when |
|---|---|---|---|---|
| Add index vs not | Index | Scan | Selective predicate, frequent query | Small table, low selectivity, write-heavy table |
| Composite vs several single-col | Composite | Separate + bitmap AND | Queries use same combos | Many ad-hoc combinations |
| Covering index | Wider index | Heap fetch | Hot read query returns few columns | Write-heavy; index would be huge |
| B-tree vs LSM engine | B-tree | LSM | Mixed OLTP, read-heavy, transactions | Ingest-heavy, append, TTL data |
| Pagination | Keyset | OFFSET | Deep/infinite scroll | Small, random page jump needed |
| Normalise vs denormalise | 3NF | Duplicate | Write correctness | Read dominates, joins costly |
| Pooling mode (pgbouncer) | Transaction | Session | Many short txns | Need session state / advisory locks |

## 8. Common pitfalls & anti-patterns
- ❌ **Index everything** — slows writes, bloats memory.
- ❌ Low-cardinality single-column index (`is_deleted`) — use a **partial index** instead.
- ❌ `SELECT *`, esp. with wide columns.
- ❌ Functions/casts on indexed columns; leading wildcard `LIKE '%x'`.
- ❌ `OFFSET` pagination at depth.
- ❌ **N+1** from ORM lazy-loading.
- ❌ Long transactions holding locks/vacuum back (see [transactions](07-transactions-and-isolation.md)).
- ❌ Unbounded `IN` lists / giant `UPDATE` in one go (chunk 1–10k rows).
- ❌ Ignoring stale stats or plan regressions after data growth.
- ❌ More app connections than DB can handle; no pooling.
- ❌ Random UUID PK on InnoDB with huge tables.
- ❌ Running analytics on the primary OLTP.
- ⚠️ Adding an index on a hot production table without `CONCURRENTLY` (Postgres) / online DDL → lock.

## 9. Interview question bank
| # | Question | Level | Where it shows up | What a strong answer covers |
|---|---|---|---|---|
| 1 | A query is slow. What's your process? | Beginner | Universal | Measure → EXPLAIN → index/rewrite → verify; not guess |
| 2 | How does a B-tree index work? Why O(log n)? | Beginner | Fundamentals | Fan-out, depth, leaf links, pages |
| 3 | B-tree vs LSM tree | Intermediate | Storage engines, NoSQL | Write path, read/write/space amp, compaction |
| 4 | What is the leftmost-prefix rule? | Intermediate | Index design | Equality first, range last, examples |
| 5 | Design indexes for `WHERE user_id=? AND status=? ORDER BY created_at DESC LIMIT 20` | Intermediate | E-commerce | `(user_id, status, created_at DESC)` |
| 6 | What is a covering index? | Intermediate | Perf | Index-only scan, INCLUDE |
| 7 | Why might the optimizer ignore my index? | Intermediate | Troubleshooting | Selectivity, stats, function/cast, small table, type mismatch |
| 8 | What's the N+1 problem and how do you fix it? | Beginner | ORM discussions | Round trips; join/batch/cache |
| 9 | Why is OFFSET pagination slow? Alternative? | Intermediate | API pagination | O(offset), keyset cursor |
| 10 | Clustered vs non-clustered index | Intermediate | MySQL/SQL Server | Table-as-tree, secondary index → PK lookup |
| 11 | Downsides of too many indexes? | Beginner | Trade-offs | Write amp, space, planner |
| 12 | How does connection pooling help? Pool size? | Intermediate | Backend scale | Cost of connections, Little's law, pgbouncer |
| 13 | Hash join vs nested loop vs merge join | Advanced | Query internals | When each wins |
| 14 | `EXPLAIN` estimates 10 rows but actual is 1M. Why/fix? | Advanced | Debugging | Stale/missing stats, correlation, ANALYZE, extended stats |
| 15 | Add an index to a 2 TB live table safely | Advanced | Ops | `CONCURRENTLY`, online DDL, replica first, monitor |
| 16 | Normalise or denormalise? | Intermediate | Schema design | OLTP 3NF, read-path denormalisation |
| 17 | Why does a random UUID PK hurt InnoDB? | Advanced | Schema | Clustered index page splits; use sequential IDs |
| 18 | How would you find unused / duplicate indexes? | Advanced | Ops | `pg_stat_user_indexes`, `sys.schema_unused_indexes` |

## 10. Worked answers

### Q5: Design indexes for the orders page: `WHERE user_id = ? AND status = ? ORDER BY created_at DESC LIMIT 20`
**Model answer.**
1. Predicates: two equalities and a sort. Index `(user_id, status, created_at DESC)` (or `created_at` ASC and read backward).
2. Plan: seek to `(user_id, status)`, read the first 20 entries in order, **no sort**, stop after 20 → ~1–3 ms regardless of table size.
3. If the UI also lists *all statuses* (no `status` filter): the above can't serve it efficiently (status sits between); add `(user_id, created_at DESC)`. Two indexes cost write overhead — decide using query frequency; or drop `status` from the index and filter (statuses are few, filter cost is small).
4. Make it covering for a list view: `INCLUDE (total, id)`.
5. Verify with `EXPLAIN (ANALYZE, BUFFERS)`: expect `Index Scan` with no `Sort`.
6. Cost: ≈ +40 B/row index entry; for 500M rows ≈ 20 GB index; update to `status` (NEW→PAID→SHIPPED) moves entries (index churn, no HOT update) — acceptable at ~3 updates per order.

**Follow-ups**
- *"What if `status` has 90% 'DELIVERED' rows?"* → partial index `WHERE status <> 'DELIVERED'` for active-order queries.
- *"What about the planner choosing a seq scan?"* → check statistics/selectivity; maybe for that user the result set is a large fraction.

### Q3: B-tree vs LSM tree — explain, then say when you'd pick each.
**Model answer.** B+tree: pages updated in place via WAL; reads traverse 3–4 levels (cacheable top), so reads are predictable and range scans are fast; writes are random I/O and cause page splits; space overhead from half-full pages. LSM: all writes go to WAL + sorted memtable; full memtable flushes to an immutable sorted SSTable; background compaction merges tables across levels (leveled/size-tiered). Writes are sequential → very high ingest rate; reads may check multiple levels, mitigated by Bloom filters and block caches; deletes are tombstones; compaction creates **write amplification** (10–30× in leveled configurations is commonly cited) and can cause latency spikes. Pick **B-tree** for mixed OLTP with transactional, read-heavy patterns and low read tail-latency needs (Postgres/MySQL); pick **LSM** for write-heavy/append/time-series/log or when SSD endurance and sequential write throughput matter (Cassandra, RocksDB-based stores). Mention tuning knobs: compaction strategy (STCS vs LCS vs TWCS for time series), Bloom filter FP rate, memtable size.

**Follow-ups**
- *"Which has higher write amplification?"* → depends: LSM compaction typically more bytes rewritten overall; B-tree rewrites whole pages for small changes; both measured per workload.
- *"Can B-tree DBs be write-heavy?"* → yes with batching, partitioning, sequential keys; engines like InnoDB use change buffering.

### Q14: EXPLAIN shows the planner expected 10 rows but actual is 1,000,000. What happened?
**Model answer.** Cardinality misestimation. Causes: (1) **stale statistics** after bulk load/growth → `ANALYZE`; (2) **correlated columns** (`city='Paris' AND country='FR'`) — planner multiplies independent selectivities → use **extended statistics** (`CREATE STATISTICS … (dependencies)`); (3) skewed values not in the MCV list → raise `default_statistics_target` for that column; (4) predicates on expressions/functions with no stats → expression index/statistics; (5) parameter sniffing/generic plans in prepared statements. Consequence: planner picks nested loop (great for 10 rows, catastrophic for 1M) instead of hash join. Fix the estimate rather than forcing a plan; as emergency measures use hints/`SET enable_nestloop=off` for a session, or rewrite the query (CTE materialization, join order). Add monitoring of auto_explain for plan regressions.

**Follow-ups**
- *"How do you prevent regressions after upgrades?"* → baseline plans (pg_stat_statements, plan management extensions), canary queries.

### Q12: How many DB connections should an app pool have? What breaks if it's too big?
**Model answer.** Start from Little's law: in-flight queries `L = λ × W`. For 3,000 QPS and 4 ms avg → 12 concurrent queries; with p99 spikes and txn duration (a request that holds a connection across an external API call is the killer) provision maybe 30–50 total for the DB, not thousands. A DB with 16 cores serves best with ~20–40 active connections; beyond that, context switching and lock contention reduce throughput while latency rises (queueing). With 100 app instances × pool 50 = 5,000 connections → exhausts Postgres memory (~10 MB/connection incl. work_mem potential). Solution: small per-instance pools + pgbouncer/RDS Proxy in transaction mode multiplexing thousands of clients over ~50 server connections; never hold a connection while doing non-DB work; set statement/idle-in-transaction timeouts; queue with timeouts and shed load ([back pressure](../07-asynchronism/03-back-pressure.md)).

**Follow-ups**
- *"What breaks in transaction pooling mode?"* → session state: `SET`, advisory locks, `LISTEN/NOTIFY`, some prepared statements.

## 11. Interviewer's perspective
- **Probing:** do you think in terms of *plans, selectivity, I/O pages*, not folklore? Do you know the costs of indexes?
- 🟢 **Green flags:** begins with measurement; reads `EXPLAIN`; designs composite indexes from the query; mentions covering/partial indexes; identifies N+1 and OFFSET; knows B-tree vs LSM trade-offs; mentions pooling and online DDL.
- 🔴 **Red flags:** "just add an index on every column"; ignores write cost; "NoSQL because the query is slow"; no verification step; doesn't know leftmost-prefix.
- **Chain:** "Query is slow" → "How do you know why?" → "Which index exactly?" → "Why not index status too?" → "Index didn't help — why?" → "Now 100× data?" → partition/shard.

## 12. Cheat sheet
- **Measure → EXPLAIN → fix → re-measure.**
- B+tree: O(log_fanout n), depth 3–4; great for =, range, sort.
- Composite index: **equality columns first, range/sort last** (leftmost prefix).
- **Sargable** predicates: never wrap the indexed column.
- Covering index = **index-only scan**.
- Each index = **extra write + RAM**; delete unused ones.
- N+1 = round trips; fix with join/batch/cache. Keyset > OFFSET.
- LSM: fast sequential writes, read/space amp, compaction, tombstones; B-tree: in-place, balanced reads.
- Estimated vs actual rows mismatch → stats problem.
- Pool small; use pgbouncer; never hold a connection across slow I/O.

## 13. Further reading
- [Use The Index, Luke!](https://use-the-index-luke.com/) — the best free SQL indexing resource
- [PostgreSQL docs — Using EXPLAIN](https://www.postgresql.org/docs/current/using-explain.html) · [Indexes](https://www.postgresql.org/docs/current/indexes.html)
- [MySQL — Optimization and Indexes](https://dev.mysql.com/doc/refman/8.0/en/optimization-indexes.html)
- Kleppmann, *DDIA*, ch. 3 (B-trees vs LSM-trees)
- [O'Neil et al., The Log-Structured Merge-Tree (1996)](https://www.cs.umb.edu/~poneil/lsmtree.pdf)
- [Uber: Why we migrated from Postgres to MySQL](https://www.uber.com/blog/postgres-to-mysql-migration/)
- [PgBouncer docs](https://www.pgbouncer.org/config.html)
- Next: [Transactions & isolation](07-transactions-and-isolation.md) · Index: [README](README.md)
