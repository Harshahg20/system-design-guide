# Performance Anti-patterns I: Data & I/O

> **Roadmap node(s):** Busy Database · Chatty I/O · Extraneous Fetching · Monolithic Persistence · Synchronous I/O · **Level:** Intermediate · **Read time:** ~30 min
> **Prerequisites:** [Latency vs Throughput](../01-foundations/04-latency-vs-throughput.md), [SQL Tuning & Indexing](../05-databases/06-sql-tuning-and-indexing.md), [Caching fundamentals](../06-caching/01-caching-fundamentals-and-layers.md)

## 1. TL;DR

- A **performance anti-pattern** is a common design/coding practice that *looks reasonable at low load* but wrecks throughput or latency at scale. The catalogue comes from Microsoft's Azure Architecture Center ("Performance antipatterns for cloud applications"); this file covers the **data & I/O group**.
- **Busy Database** — pushing too much *processing* (business logic, formatting, heavy computation) into the database, making the DB the bottleneck that cannot scale horizontally.
- **Chatty I/O** — many small network/disk calls (N+1 queries, per-row inserts, per-field RPCs) where latency per round-trip dominates; fix by **batching, joining, caching, coarse-grained APIs**.
- **Extraneous Fetching** — retrieving more data than needed (`SELECT *`, huge payloads, fetching all rows then filtering in the app); fix with **projection, predicates in the DB, pagination, covering indexes**.
- **Monolithic Persistence** — one data store (and often one schema/engine) for all data with very different access patterns; fix via **polyglot persistence / separation by access pattern**, while weighing consistency and ops cost.
- **Synchronous I/O** — blocking a thread while waiting for I/O; threads sit idle, pools exhaust; fix with **async / non-blocking I/O, concurrency, queues**.
- **Common theme:** *measure first* (profiling, APM, slow query logs), fix the **dominant bottleneck**, and re-measure. Each fix has a cost (complexity, consistency, staleness).

## 2. Why this matters in interviews

Interviewers love "your service p99 is 3 s — find the problem" and "design this at 10× load — what breaks first?" Typical answers lean on these five: N+1 queries, `SELECT *`, DB doing everything, one giant Postgres for logs + OLTP + search, and blocking calls to third-party APIs. Showing you can name the anti-pattern, **recognise its symptom in metrics**, show the fix **in code**, and explain the **trade-off** is a strong senior-level signal. These ideas feed directly into [SQL tuning](../05-databases/06-sql-tuning-and-indexing.md), [caching](../06-caching/02-caching-strategies.md), [NoSQL selection](../05-databases/02-nosql-types.md), [sharding](../05-databases/04-sharding-and-partitioning.md) and [async processing](../07-asynchronism/README.md). The companion file is [compute & resource anti-patterns](02-compute-and-resource-antipatterns.md).

## 3. Core concepts (from first principles)

### 3.1 The cost model that explains most of this file

| Operation | Rough cost (see [numbers cheat sheet](../01-foundations/05-back-of-envelope-estimation.md)) |
|---|---|
| In-process function call | ~nanoseconds |
| Main memory reference | ~100 ns |
| SSD random read | ~100 µs |
| Round trip within a data centre | ~0.5 ms |
| Cross-AZ / cross-region round trip | 1–2 ms / 50–150 ms |
| Typical DB query (indexed) | 1–10 ms including network |

Two consequences:
1. **Round trips are expensive**: 1,000 sequential queries × 1 ms RTT = **1 s** of pure waiting even if each query is trivial → Chatty I/O.
2. **Bytes cost twice**: DB reads + network transfer + (de)serialisation + memory → Extraneous Fetching.

And one more from concurrency: a thread blocked on I/O does nothing but still consumes memory (~1 MB stack) and a scheduler slot. By **Little's law**, concurrency needed = throughput × latency. At 1,000 req/s with 200 ms downstream latency you need ~200 concurrent in-flight calls: trivial for async I/O, but a thread pool of 50 caps you at 250 req/s → Synchronous I/O.

### 3.2 Quick comparison

| Anti-pattern | Resource saturated | Typical symptom | One-line fix |
|---|---|---|---|
| Busy Database | DB CPU / locks | DB CPU 90%, app servers idle, adding app nodes doesn't help | Move logic to app tier, simplify queries, add read replicas/caching |
| Chatty I/O | Network/latency, connection pool | High latency, low CPU on both sides, thousands of tiny queries per request | Batch, join, prefetch, coarse API, cache |
| Extraneous Fetching | Network, memory, DB I/O | Large result sets, high bandwidth, memory/GC pressure | Select needed columns/rows, paginate, push filters down |
| Monolithic Persistence | One store's I/O/locks/capacity | Reporting query slows checkout; one store scaling limit | Separate stores by access pattern (CQRS, polyglot) |
| Synchronous I/O | Threads / connections | Thread pool exhausted while CPU idle; latency cliff | Non-blocking I/O, concurrency, offload to queue |

## 4. How it works — the five anti-patterns

Each section: **Symptom → Cause → Bad code → Fixed code → Detection → Interview angle.**

---

### 4.1 Busy Database

**Symptom.** The database CPU (or lock wait time) is saturated while application servers are lightly loaded. Query latency climbs under concurrency; horizontal scaling of the app tier doesn't help. Typical dashboards: DB CPU 95%, app CPU 20%, many long-running statements, lock contention, `pg_stat_activity` full of "active" queries running stored procedures or complex expressions.

**Cause.** The database is used as the *application server*: stored procedures with business rules, string formatting/JSON building, complex XML manipulation, aggregation/reporting on the OLTP primary, per-row triggers, `ORDER BY` + `LIMIT` without indexes. Databases are the hardest tier to scale (writes can't be sharded casually), so wasting their CPU on work an app server could do cheaply is a fundamental mistake. Another form: a transactional DB used for analytics scans and for queue polling (`SELECT … FOR UPDATE` every 50 ms).

**Bad code.**

```sql
-- Business logic + presentation inside the database
CREATE FUNCTION customer_dashboard(cid INT) RETURNS TEXT AS $$
DECLARE html TEXT := '<ul>'; r RECORD;
BEGIN
  FOR r IN SELECT o.id, o.total, c.name,
                  (SELECT SUM(total) FROM orders o2 WHERE o2.customer_id = o.customer_id) AS lifetime,
                  upper(substr(c.name,1,1)) || lower(substr(c.name,2)) AS pretty
           FROM orders o JOIN customers c ON c.id = o.customer_id
           WHERE o.customer_id = cid ORDER BY o.created_at DESC
  LOOP
    html := html || '<li>' || r.pretty || ': ' || to_char(r.total, 'FM999,999.00') || '</li>';  -- string building in SQL
  END LOOP;
  RETURN html || '</ul>';
END $$ LANGUAGE plpgsql;
```
Every page view runs this on the primary, correlated subquery per row, no caching.

**Fixed code.**

```python
# DB returns data (set-based, indexed); app formats and caches
ROWS = """
SELECT id, total, created_at FROM orders
WHERE customer_id = %s ORDER BY created_at DESC LIMIT 50   -- index on (customer_id, created_at DESC)
"""
def dashboard(customer_id):
    cached = redis.get(f"dash:{customer_id}")
    if cached:
        return cached
    rows = replica.query(ROWS, customer_id)                  # read replica, not primary
    lifetime = replica.scalar("SELECT lifetime_total FROM customer_stats WHERE customer_id=%s", customer_id)  # pre-aggregated
    html = render_template("dashboard.html", rows=rows, lifetime=lifetime)   # formatting in the app tier (scales horizontally)
    redis.setex(f"dash:{customer_id}", 60, html)
    return html
```
Other remedies: add the right **indexes**, push analytics to a **warehouse/replica** ([CQRS](../10-cloud-design-patterns/02-data-management-patterns.md)), use **materialized views** / pre-aggregation, move queues to a real broker ([message queues](../07-asynchronism/01-message-queues.md)), cache hot reads ([caching strategies](../06-caching/02-caching-strategies.md)).

**Detection.** DB CPU/IO saturation with idle app tier; slow query log / `pg_stat_statements` (top total time), `EXPLAIN (ANALYZE, BUFFERS)`; lock waits; load tests showing app-tier scaling doesn't increase throughput; APM traces where a single DB span dominates.

**Interview angle.** *"Your DB CPU is at 95%; what do you do?"* Walk: identify top queries by total time → index/rewrite → cache/read replicas → move non-relational work (formatting, aggregation, queues, full-text search) out → scale vertically as stopgap → partition/shard last. Mention that **stored procedures aren't forbidden**: data-local set operations can be great; *formatting and business orchestration* belong elsewhere.

---

### 4.2 Chatty I/O

**Symptom.** A single user request triggers **hundreds or thousands** of tiny calls (DB queries, HTTP/RPC calls, cache GETs, file reads). Latency is proportional to the number of calls; CPU on both client and server is low; connection pools exhaust; traces show a "comb" of short spans. Throughput collapses when latency to the dependency grows slightly (e.g., cross-AZ).

**Cause.** The classic **N+1 query problem** (ORM lazy loading), loops that call a service/DB per item, fine-grained APIs (`getFirstName()`, `getLastName()`…), row-by-row inserts/updates, per-message commits, a microservice split that's too fine-grained (distributed monolith), reading files one record at a time without buffering.

**Bad code.**

```python
# N+1: 1 query for orders, then 1 per order for the customer, 1 per order for items
orders = db.query("SELECT * FROM orders WHERE status = 'OPEN' LIMIT 200")
for o in orders:
    customer = db.query("SELECT * FROM customers WHERE id = %s", o.customer_id)       # +200 queries
    items = db.query("SELECT * FROM order_items WHERE order_id = %s", o.id)           # +200 queries
    out.append(render(o, customer, items))

# Row-by-row insert: 10,000 round trips + 10,000 commits
for row in rows:
    db.execute("INSERT INTO events(id, payload) VALUES (%s, %s)", row.id, row.payload)
    db.commit()

# Per-item downstream call
for sku in cart.skus:
    prices[sku] = pricing_service.get_price(sku)       # 50 HTTP calls
```

**Fixed code.**

```python
# 1) Fetch related data in a bounded number of queries (join or IN-batching)
orders = db.query("SELECT * FROM orders WHERE status = 'OPEN' LIMIT 200")
ids = [o.id for o in orders]
cust = {c.id: c for c in db.query("SELECT * FROM customers WHERE id = ANY(%s)", [o.customer_id for o in orders])}
items_by_order = group_by(db.query("SELECT * FROM order_items WHERE order_id = ANY(%s)", ids), "order_id")
out = [render(o, cust[o.customer_id], items_by_order.get(o.id, [])) for o in orders]   # 3 queries total
# ORM equivalents: Django select_related()/prefetch_related(); SQLAlchemy selectinload/joinedload; JPA JOIN FETCH / @BatchSize; Rails includes(); GraphQL DataLoader

# 2) Batch writes: one round trip, one transaction
db.executemany("INSERT INTO events(id, payload) VALUES (%s, %s)", [(r.id, r.payload) for r in rows])   # or COPY / multi-row VALUES
db.commit()

# 3) Coarse-grained API / bulk endpoint
prices = pricing_service.get_prices(cart.skus)     # POST /prices:batch  { "skus": [...] }
```
Other remedies: **local caching** of hot reference data, **request coalescing**, **pipelining** (Redis `MGET`/pipeline), **GraphQL DataLoader**, designing **coarse-grained** APIs/BFF ([API gateway aggregation](../04-load-balancing-and-app-layer/05-api-gateway.md)), moving chatty logic closer to the data (but see Busy Database). Trade-off: batches that are too large cause memory/locking issues; pick sensible sizes (100–10,000 rows) and handle partial failure.

**Detection.** Traces/APM showing hundreds of spans of the same query per request; ORM query logs with identical statements differing only by parameter (`django-debug-toolbar`, `nplusone`, Hibernate statistics); DB `pg_stat_statements` with huge `calls` and tiny `mean_time`; latency scaling linearly with data size; low CPU everywhere.

**Interview angle.** *"A page that lists 100 orders takes 4 s. Why?"* → N+1; show the arithmetic (1 + 2×100 queries × 10–20 ms = 2–4 s); fix with joins/prefetch; mention batching writes and bulk APIs; mention **coarse-grained API design** (chatty microservices are a cousin). Follow-up: *"What's the downside of a giant JOIN?"* — row multiplication (cartesian blow-up with multiple one-to-many), so prefer separate batched queries (`IN`) for multiple collections.

---

### 4.3 Extraneous Fetching

**Symptom.** Queries return far more data than the caller uses: wide rows, big blobs, thousands of rows filtered after retrieval. Symptoms include high network bandwidth between DB and app, memory pressure/GC pauses, slow serialisation, large response payloads to clients, and index-only scans impossible because every column is requested.

**Cause.** `SELECT *`, ORMs loading entire entities/relationships, fetching an unpaginated list "to be safe", applying filters/aggregations in application code instead of SQL, returning the whole object graph from an API, no field selection (REST over-fetching, one of GraphQL's motivations), loading big `TEXT/BLOB` columns for list views, scanning a full table because the predicate isn't indexed.

**Bad code.**

```python
# Fetch every column of every order, filter and aggregate in Python
rows = db.query("SELECT * FROM orders")                               # 5M rows, includes 20 KB 'receipt_pdf' blob
big = [r for r in rows if r.total > 1000 and r.region == "EU"]          # filtering in app
total = sum(r.total for r in big)                                      # aggregation in app

# API returns whole entity
@app.get("/users")
def users():
    return [u.to_dict() for u in User.objects.all()]                   # all users, all fields, no pagination
```

**Fixed code.**

```python
# Push predicates, projection and aggregation down to the DB; let an index serve it
total = db.scalar("""
    SELECT COALESCE(SUM(total), 0) FROM orders
    WHERE region = 'EU' AND total > 1000                               -- index (region, total)
""")

# Projection + keyset pagination + covering index
rows = db.query("""
    SELECT id, name, email FROM users
    WHERE id > %s ORDER BY id LIMIT 50                                  -- keyset pagination: O(log n), unlike OFFSET
""", last_seen_id)

# ORM: only(...)/defer(...), values_list(), SQLAlchemy load_only(), JPA projections/DTOs
User.objects.only("id", "name", "email").filter(id__gt=last_seen_id).order_by("id")[:50]

# API: field selection & pagination
GET /users?fields=id,name,email&limit=50&cursor=eyJpZCI6IDEyMzR9
# Large objects: store in object storage; return a URL (valet key), not bytes in the DB result
```
Other remedies: **covering indexes** (index-only scans), **compression**, **ETag/conditional GETs**, **denormalised read models** for list views ([denormalization](../05-databases/05-federation-and-denormalization.md)), streaming/cursors for exports, a hard **max page size**. Trade-off: too-narrow queries can cause multiple lookups later (→ chatty); balance by designing endpoints around **use cases**.

**Detection.** Bytes returned per query and rows-examined vs rows-returned (`EXPLAIN ANALYZE`: "Rows Removed by Filter" huge), network egress of DB hosts, JVM/Python memory profiles with large lists, response size distribution at the gateway, slow-log with `SELECT *`, APM showing time in deserialisation.

**Interview angle.** *"Why is OFFSET pagination bad?"* (scans and discards offset rows, inconsistent under inserts → use keyset/cursor). *"REST vs GraphQL over-fetching?"* Also: be able to compute payload costs: 1 M rows × 2 KB = 2 GB transferred vs 1 M × 50 B = 50 MB.

---

### 4.4 Monolithic Persistence

**Symptom.** A **single data store** (one RDBMS instance, one schema, sometimes one table) serves all workloads: OLTP writes, analytic scans, full-text search, session storage, queues, time-series metrics, blobs. One workload's spike (month-end report) slows checkout; scaling means buying a bigger primary; schema changes risk everything; backup/restore and failover affect all data; the store's strengths (e.g. ACID relational) are misused for unsuitable data (storing images in `bytea`, logs in transactional tables), and its weaknesses (limited write scale) become the system's ceiling.

**Cause.** Simplicity at the start ("just use Postgres for everything" — which is often *right* early), organisational inertia, fear of consistency complexity across stores, shared database across many services (integration database), lack of data-lifecycle thinking (hot vs cold data). Becomes an *anti-pattern* when workloads diverge enough that the shared store is the bottleneck or blast-radius.

**Bad design.**

```text
                 ┌────────────────────────────────────────┐
 Web/Mobile ───► │      ONE PostgreSQL primary (2 TB)     │ ◄── BI dashboards (full scans)
 Search box ───► │ orders · users · sessions · job queue  │ ◄── Log writer (50k rows/s)
 Workers   ────► │ audit_logs · product images (bytea)    │ ◄── LIKE '%term%' search
                 └────────────────────────────────────────┘
          one lock manager, one WAL, one buffer cache, one failure domain
```

**Fixed design (separation by access pattern, introduced when justified).**

```mermaid
flowchart LR
    APP["Application"] --> OLTP[("OLTP: PostgreSQL primary + replicas")]
    APP --> CACHE[("Redis: sessions, hot reads")]
    APP --> BLOB[("Object storage: images, files")]
    OLTP -- "CDC / events" --> BUS["Kafka"]
    BUS --> SEARCH[("Search: OpenSearch / Elasticsearch")]
    BUS --> DWH[("Warehouse / lakehouse: analytics")]
    BUS --> TS[("Time-series / log store")]
    APP -- "queue" --> MQ["Message queue (not a DB table)"]
```
```python
# Write path stays simple; derived stores are fed by events (eventually consistent)
def place_order(order):
    with db.transaction():
        db.insert("orders", order)
        db.insert("outbox", {"topic": "orders", "payload": order})     # transactional outbox -> Kafka -> search/DWH
# Reads go to the best store per use-case
def search_products(q): return search.query(q)                      # not LIKE '%q%' on OLTP
def revenue_report(range): return warehouse.query(...)              # not on the primary
```
**Trade-offs of fixing it:** **polyglot persistence** gives right-tool performance and isolation but adds operational burden, **eventual consistency** between stores, more failure modes, data-sync pipelines, and skills. Do it when a workload *demonstrably* needs it. Cheaper first steps: **read replicas**, separate schemas/instances for logs, partitioning (hot/cold), archiving, object storage for blobs, then CQRS and specialised stores. Reference: [SQL vs NoSQL](../05-databases/01-sql-vs-nosql.md), [NoSQL types](../05-databases/02-nosql-types.md), [Federation](../05-databases/05-federation-and-denormalization.md), [CQRS & materialized views](../10-cloud-design-patterns/02-data-management-patterns.md).

**Detection.** Resource contention correlated across unrelated features (reports → checkout latency); one instance maxed on IOPS/connections; table bloat of non-relational data (JSON blobs, logs, queues); long vacuum/backup windows; schema migration fear; "bigger instance" as the only scaling lever; a *shared integration database* where many services read each other's tables.

**Interview angle.** *"Would you use one database for the whole system?"* — Say: start simple (one relational DB is fine), but identify workloads by **access pattern, consistency need, scale and lifecycle**; separate when they conflict. Give a concrete mapping (OLTP→RDBMS, search→inverted index, cache/session→KV, blobs→object store, analytics→columnar warehouse, metrics→TSDB, graph→graph DB). Mention the cost: data synchronisation and consistency.

---

### 4.5 Synchronous I/O

**Symptom.** Request threads/workers are *blocked waiting* on network/disk calls (DB, HTTP, file, third-party API). CPU is low, but latency grows and throughput plateaus at (thread pool size ÷ latency). Under a slow dependency, thread pools exhaust, queues build, the service becomes unresponsive and **cascades** to callers. In UI apps: frozen UI thread.

**Cause.** Blocking calls in a thread-per-request server; sequential calls to independent services (A then B then C = sum of latencies); calling a slow API inline within the request; synchronous file/network access on the UI/event-loop thread; performing long operations in the request path that could be queued; using sync drivers inside async frameworks (blocking the event loop).

**Bad code.**

```python
# Three independent downstream calls made sequentially: latency = 200 + 300 + 150 = 650 ms
def get_profile(uid):
    user    = http.get(f"{USERS}/{uid}").json()        # blocks 200 ms
    orders  = http.get(f"{ORDERS}?user={uid}").json()  # blocks 300 ms
    recs    = http.get(f"{RECS}/{uid}").json()         # blocks 150 ms
    return {"user": user, "orders": orders, "recs": recs}

# Blocking call inside an async handler — freezes the entire event loop for every client
@app.get("/report")
async def report():
    data = requests.get(SLOW_API).json()      # BAD: blocking call in async function
    time.sleep(2)                             # BAD
    return data

# Slow inline work in the request path
def signup(req):
    user = create_user(req)
    send_welcome_email(user)                   # 1–3 s SMTP call; user waits
    resize_avatar(user)                        # CPU heavy
    return 201
```

**Fixed code.**

```python
import asyncio, httpx

# Independent calls in parallel: latency = max(200, 300, 150) = 300 ms; timeouts + partial results
async def get_profile(uid):
    async with httpx.AsyncClient(timeout=0.8) as c:
        user, orders, recs = await asyncio.gather(
            c.get(f"{USERS}/{uid}"), c.get(f"{ORDERS}?user={uid}"), c.get(f"{RECS}/{uid}"),
            return_exceptions=True)                       # degrade gracefully if recs fails
    return build_response(user, orders, recs)

# Non-blocking I/O in async handlers; CPU/blocking work offloaded
@app.get("/report")
async def report():
    async with httpx.AsyncClient(timeout=3) as c:
        return (await c.get(SLOW_API)).json()
    # for unavoidable blocking calls: await asyncio.to_thread(blocking_fn) / run_in_executor

# Move non-essential slow work off the request path
def signup(req):
    user = create_user(req)
    queue.publish("user.signed_up", {"user_id": user.id})   # workers send email, resize avatar (see Task Queues)
    return 201
```
Other remedies: bounded pools + **timeouts**, **bulkheads**, **circuit breakers** ([resiliency patterns](../11-reliability-resiliency-security/02-resiliency-patterns.md)), **async request-reply**/202 for long operations ([task queues](../07-asynchronism/02-task-queues-and-background-jobs.md)), event-loop frameworks (Node.js, asyncio, Netty, Vert.x, Go goroutines — blocking *looks* synchronous but the runtime multiplexes), virtual threads (Java 21) as an alternative to reactive code.

**Detection.** Thread pool saturation (active threads = max) with low CPU; high "wait" time in APM; event-loop lag metrics (Node `monitorEventLoopDelay`, asyncio slow-callback warnings); thread dumps full of `socketRead`; latency = sum of dependency latencies in traces; throughput ≈ pool_size / latency.

**Interview angle.** *"How many requests/s can 100 threads handle if each request blocks 200 ms?"* → 100 / 0.2 = **500 req/s**; async can multiplex thousands with few threads because waiting is free. *"When is sync fine?"* — low concurrency, CPU-bound work, simple internal tools; async adds complexity (colored functions, debugging). *"Parallel calls fail partially?"* → timeouts, fallbacks, partial results.

---

## 5. Real-world examples

- **Instagram/Django-era N+1 fixes:** Many Django/Rails shops report big latency wins by `select_related`/`prefetch_related` or `includes` — it's among the most common ORM performance findings (see the Django docs on database optimisation).
- **Facebook DataLoader:** invented to batch/dedupe GraphQL field resolvers to avoid N+1 (open source `graphql/dataloader`).
- **GitHub, Shopify, Basecamp:** engineering posts discuss moving heavy reporting off the primary to replicas/warehouses and splitting the monolithic MySQL into functional partitions ("vertical sharding") to relieve a monolithic database.
- **Amazon:** Werner Vogels' "use the right tool for the job" philosophy led to DynamoDB (shopping cart, sessions) separate from relational stores — an explicit rejection of monolithic persistence; also **Amazon S3** for blobs.
- **Node.js/Netty/Nginx** popularised event-driven non-blocking I/O to handle the "C10K problem" (10,000 concurrent connections) which thread-per-connection servers couldn't.
- **Microsoft Azure Architecture Center** documents each of these under "Performance antipatterns" with sample code and detection guidance (links below).

## 6. Hands-on example

### 6.1 Runnable: measure chatty I/O, extraneous fetching, row-by-row writes and synchronous I/O

Standard library only. A tiny `RemoteDB` adds a simulated 2 ms **network round trip** to each call so the cost of chattiness is visible. Run `python3 io_antipatterns.py`.

```python
import asyncio
import sqlite3
import time


class RemoteDB:
    """SQLite plus a simulated network RTT per call (2 ms ~ same-DC round trip)."""

    def __init__(self, rtt=0.002):
        self.conn = sqlite3.connect(":memory:")
        self.rtt = rtt
        self.round_trips = 0

    def execute(self, sql, params=()):
        time.sleep(self.rtt)
        self.round_trips += 1
        return self.conn.execute(sql, params)

    def executemany(self, sql, rows):
        time.sleep(self.rtt)
        self.round_trips += 1
        return self.conn.executemany(sql, rows)


def setup(db, users=200, orders_per_user=5):
    db.conn.executescript("""
        CREATE TABLE users(id INTEGER PRIMARY KEY, name TEXT);
        CREATE TABLE orders(id INTEGER PRIMARY KEY, user_id INT, total REAL, receipt TEXT);
        CREATE INDEX idx_orders_user ON orders(user_id);
    """)
    db.conn.executemany("INSERT INTO users VALUES (?, ?)", [(i, f"user{i}") for i in range(users)])
    db.conn.executemany(
        "INSERT INTO orders(user_id, total, receipt) VALUES (?, ?, ?)",
        [(u, 10.0 * (j + 1), "R" * 2000) for u in range(users) for j in range(orders_per_user)],
    )
    db.round_trips = 0


def timed(label, fn, db=None):
    start = time.perf_counter()
    result = fn()
    ms = (time.perf_counter() - start) * 1000
    trips = f" round_trips={db.round_trips}" if db else ""
    print(f"{label:<44s} {ms:8.1f} ms{trips}")
    return result


def chatty_vs_batched():
    db = RemoteDB()
    setup(db)

    def n_plus_one():
        db.round_trips = 0
        users = db.execute("SELECT id, name FROM users").fetchall()
        return {u[1]: db.execute("SELECT SUM(total) FROM orders WHERE user_id=?", (u[0],)).fetchone()[0]
                for u in users}                                # 1 + N queries

    def one_query():
        db.round_trips = 0
        rows = db.execute("""SELECT u.name, SUM(o.total) FROM users u
                             JOIN orders o ON o.user_id = u.id GROUP BY u.id""").fetchall()
        return dict(rows)                                      # 1 query

    a = timed("N+1 (1 + 200 queries)", n_plus_one, db)
    b = timed("single JOIN + GROUP BY", one_query, db)
    assert a == b

    def single_inserts():
        db.round_trips = 0
        for i in range(300):
            db.execute("INSERT INTO users VALUES (?, ?)", (10_000 + i, "x"))

    def batched_insert():
        db.round_trips = 0
        db.executemany("INSERT INTO users VALUES (?, ?)", [(20_000 + i, "x") for i in range(300)])

    timed("300 single-row INSERTs", single_inserts, db)
    timed("1 batched INSERT (executemany)", batched_insert, db)


def extraneous_fetching():
    db = RemoteDB(rtt=0)
    setup(db)

    def size(rows):
        return sum(len(str(r)) for r in rows)

    wide = db.execute("SELECT * FROM orders").fetchall()
    narrow = db.execute("SELECT id, total FROM orders WHERE total > 40").fetchall()
    print(f"SELECT * (all cols, all rows):   {len(wide):5d} rows, ~{size(wide) / 1e6:6.2f} MB")
    print(f"SELECT id,total WHERE total>40:  {len(narrow):5d} rows, ~{size(narrow) / 1e6:6.2f} MB")


async def fake_call(name, seconds):
    await asyncio.sleep(seconds)                               # non-blocking wait
    return name


def blocking_call(name, seconds):
    time.sleep(seconds)                                        # blocks the thread
    return name


async def sync_vs_async():
    calls = [("users", 0.2), ("orders", 0.3), ("recs", 0.15)]
    start = time.perf_counter()
    for n, s in calls:                                         # sequential blocking: sum of latencies
        blocking_call(n, s)
    seq = (time.perf_counter() - start) * 1000
    start = time.perf_counter()
    await asyncio.gather(*(fake_call(n, s) for n, s in calls)) # concurrent: max of latencies
    par = (time.perf_counter() - start) * 1000
    print(f"3 sequential blocking calls: {seq:6.0f} ms | 3 concurrent async calls: {par:6.0f} ms")


if __name__ == "__main__":
    print("--- Chatty I/O ---")
    chatty_vs_batched()
    print("--- Extraneous Fetching ---")
    extraneous_fetching()
    print("--- Synchronous I/O ---")
    asyncio.run(sync_vs_async())
```

Sample output from a real run (numbers vary by machine): N+1 = 201 round trips, ~503 ms vs a single JOIN ≈ 3 ms; 300 single-row INSERTs ≈ 754 ms vs one batched insert ≈ 3 ms; `SELECT *` returns ~2 MB vs a few KB for the projected, filtered query (hundreds of times fewer bytes); three sequential blocking calls ≈ 664 ms vs ≈ 301 ms concurrent.

### 6.2 Fixing N+1 with the ORM (reference)

```python
# Django
Order.objects.select_related("customer").prefetch_related("items")          # JOIN for FK, extra IN query for reverse
# SQLAlchemy 2.x
select(Order).options(joinedload(Order.customer), selectinload(Order.items))
# Spring Data JPA
@EntityGraph(attributePaths = {"customer", "items"}) List<Order> findByStatus(Status s);
# GraphQL (Node): DataLoader batches all load(id) calls within one tick into a single query
const userLoader = new DataLoader(ids => db.query('SELECT * FROM users WHERE id = ANY($1)', [ids]).then(reorder(ids)));
```

### 6.3 Finding the culprits (PostgreSQL)

```sql
-- Top statements by total time: Busy DB / Chatty I/O show up as huge "calls" or "total_exec_time"
SELECT calls, round(total_exec_time::numeric,1) AS total_ms, round(mean_exec_time::numeric,2) AS mean_ms,
       rows, left(query, 80) AS query
FROM pg_stat_statements ORDER BY total_exec_time DESC LIMIT 10;

-- Extraneous fetching: rows scanned vs returned
EXPLAIN (ANALYZE, BUFFERS) SELECT * FROM orders WHERE region = 'EU' AND total > 1000;
-- look for "Rows Removed by Filter" >> "rows", Seq Scan on big tables, high "Buffers: shared read"
```

## 7. Trade-offs & decision guide

| Fix | Gains | Costs / risks | Use when |
|---|---|---|---|
| Batching / prefetch | Fewer round trips, higher throughput | Memory per batch, partial-failure handling, larger transactions/locks | Loops over items, imports, ORM relations |
| JOIN vs IN-batching | JOIN: 1 query; IN: avoids row multiplication | JOIN blow-up with multiple collections | 1 collection → JOIN; several → batched `IN` |
| Caching ([strategies](../06-caching/02-caching-strategies.md)) | Removes load entirely | Staleness, invalidation, stampedes | Read-heavy, tolerant to staleness |
| Move logic out of DB | Scales horizontally, easier testing | More data movement; transactions/atomicity harder | Formatting, orchestration, heavy compute |
| Keep logic in DB | Data-local set ops are fast; fewer round trips | Hard to scale/test/version; DB CPU is precious | Set-based aggregation, constraints |
| Polyglot persistence | Right engine per workload, isolation | Sync pipelines, eventual consistency, ops/skills cost | Workloads diverge and hit limits |
| Single DB (for now) | Simplicity, ACID joins | Shared bottleneck/blast radius | Early stage; modest scale |
| Async I/O | Many concurrent waits on few threads | Complexity, harder debugging, blocking calls hurt | High fan-out I/O-bound services |
| Thread pool tuning | Easy | Doesn't fix slow dependencies; memory | Moderate concurrency, CPU-bound |
| Queue offload | Smaller request latency, resilience | Eventual completion, new failure modes | Non-essential/slow work |

**Rule:** profile → fix dominant bottleneck → measure again. Premature optimisation of the wrong layer is the real anti-pattern.

## 8. Common pitfalls & anti-patterns

- ❌ **Over-correcting Chatty I/O** into one giant query/endpoint ("God API") that returns everything — becomes Extraneous Fetching.
- ❌ **Fixing Extraneous Fetching by splitting into many lookups** — becomes Chatty I/O. Design for the use case.
- ❌ **Large unbounded `IN (…)` lists / mega-batches** — query plan degradation, timeouts, lock escalation; chunk to 500–5,000.
- ❌ **Moving everything out of the DB** and reimplementing joins/aggregates in app code (the Extraneous Fetching trap).
- ❌ **Caching to hide a bad query** rather than fixing it (cold cache = outage).
- ❌ **Polyglot persistence by fashion** — five datastores for 1k users, no sync strategy, no owner.
- ❌ **Wrapping sync calls in `async def`** without `await`/executor — still blocks the event loop.
- ❌ **Unlimited concurrency** from `asyncio.gather` on 10,000 items → overload downstream; use semaphores/back pressure ([back pressure](../07-asynchronism/03-back-pressure.md)).
- ❌ **No timeouts** on I/O — a slow dependency eats all threads.
- ❌ **OFFSET pagination at depth** and `COUNT(*)` on every list view.
- ❌ Optimising without measurements or without realistic data volumes (N+1 invisible with 5 rows in dev).

## 9. Interview question bank

| # | Question | Level | Where it shows up | What a strong answer covers |
|---|---|---|---|---|
| 1 | What is the N+1 query problem and how do you fix it? | Beginner | ORM/API design | 1+N queries; join/prefetch/IN batching/DataLoader; trade-offs |
| 2 | What is a Busy Database anti-pattern? | Intermediate | DB scaling | Logic/formatting/aggregation in DB; DB hard to scale; move to app, replicas, caching |
| 3 | Why is `SELECT *` bad? | Beginner | SQL tuning | Bandwidth, memory, no covering index, schema coupling |
| 4 | OFFSET vs keyset pagination? | Intermediate | Feeds, lists | O(offset) cost, consistency, cursor design |
| 5 | Give an example of Chatty I/O beyond databases | Intermediate | Microservices | Per-item RPC, fine-grained APIs, per-record file reads; bulk endpoints, BFF |
| 6 | One DB for everything — good or bad? | Intermediate | Architecture | Start simple; workloads by access pattern; polyglot costs; staged separation |
| 7 | How many req/s can 200 blocking threads serve at 100 ms latency? | Beginner | Concurrency maths | 200/0.1 = 2,000 req/s; Little's law; async scaling |
| 8 | Sync vs async I/O — explain and when to use each | Intermediate | Backend interviews | Event loop, threads, C10K, blocking pitfalls, CPU vs I/O bound |
| 9 | API p99 jumped to 3 s. How do you investigate? | Advanced | Debugging scenario | Traces, per-dependency latency, slow query log, N+1/serial calls, pool saturation, recent deploy |
| 10 | DB CPU is 95% but app CPU is 20%. Next steps? | Intermediate | Incident scenario | pg_stat_statements, EXPLAIN, indexes, caching, replicas, move work out |
| 11 | How would you import 10M rows efficiently? | Intermediate | ETL/data | Batching, `COPY`, drop/disable indexes, chunked transactions, idempotent restart |
| 12 | JOIN vs multiple queries — when? | Advanced | ORM tuning | Row multiplication, plan size, latency/round-trip trade-off |
| 13 | How do you stop sync calls to a slow 3rd-party API from taking your service down? | Advanced | Reliability | Timeouts, bulkhead, circuit breaker, async/queue, caching, fallback |
| 14 | Is it wrong to use stored procedures? | Advanced | Debate | Data-local set-based good; business logic/formatting bad; testability, scaling, vendor lock-in |
| 15 | When would you split a monolithic database? | Advanced | Architecture | Signals (contention, blast radius, diverging needs); CQRS, replicas, functional partitioning, CDC |
| 16 | GraphQL: how does it relate to over/under-fetching and N+1? | Intermediate | API design | Field selection, resolvers N+1, DataLoader, query cost limits |
| 17 | How do you detect these anti-patterns before production? | Intermediate | Quality | Load tests with realistic data, query count assertions in tests, APM, slow query logs |

## 10. Worked answers

### Q: "The order history page takes 4 s for a power user (100 orders). Diagnose and fix."

**Model answer.**
1. **Reproduce and measure:** trace one request (OpenTelemetry/APM). Typical finding: ~**301 DB spans** (1 list query + 100 × customer + 100 × items + 100 × shipments), each 10–15 ms ⇒ 3–4.5 s — **Chatty I/O (N+1)**, with latency linear in order count. App and DB CPU both low (waiting on round trips).
2. **Fix 1 (batch the reads):** `SELECT … FROM orders WHERE user_id=? ORDER BY created_at DESC LIMIT 50`, then **one batched query per child collection** (`WHERE order_id = ANY(?)`) → 1 + 3 = **4 queries (~50 ms)**. Avoid a single mega-JOIN of three one-to-many relations (row multiplication ×items×shipments).
3. **Fix 2 (Extraneous Fetching):** select only displayed columns (not `receipt_pdf`), **paginate** (50, keyset), return counts lazily instead of `COUNT(*)`.
4. **Fix 3 (caching):** cache rendered page fragments or the query result per user for 30–60 s; invalidate on new order event.
5. **Prevent:** add a test that asserts the **query count** is constant w.r.t. N (`assertNumQueries`), enable N+1 detectors, load-test with production-sized data.
6. **Result maths:** 4 queries × ~12 ms ≈ 50 ms (≈80× faster); with cache hit ≈ 2 ms.

**Follow-ups.** *"What if the child data lives in another microservice?"* — Provide a bulk endpoint (`POST /shipments:batchGet`), or have the BFF/gateway aggregate; consider a denormalised read model fed by events. *"What if 100 orders need 1,000 items?"* — Chunk the `IN` list; for big sets, join in a temp table or use keyset pagination to cap.

### Q: "Your primary Postgres hits 95% CPU during business hours; app servers are at 25%. What do you do — step by step?"

**Model answer.**
- **Triage (minutes):** `pg_stat_activity` + `pg_stat_statements` sorted by **total time**; identify top 3 statements. Check for lock waits, missing indexes (seq scans on large tables), runaway reports, connection storms (pooling via PgBouncer), cron/analytics running on primary.
- **Quick wins (hours):** add/repair indexes (verify with `EXPLAIN (ANALYZE, BUFFERS)`), kill/limit long-running reports, set `statement_timeout`, add connection pooling, route read-only/reporting queries to a **read replica** (accept replication lag), enable result caching for hot endpoints.
- **Structural (days):** move **formatting/business logic/aggregation** out of stored procs; pre-aggregate with materialized views/summary tables; push analytics to a warehouse via CDC; replace polling-on-table queues with a broker; split **blobs/logs** to object store/log store — fixing **Busy Database** and beginning separation from **Monolithic Persistence**.
- **Scale (weeks):** vertical scale as a stopgap; partition large tables; functional sharding (by domain); finally horizontal sharding where write throughput demands it ([sharding](../05-databases/04-sharding-and-partitioning.md)).
- **Guardrails:** SLOs for query latency, dashboards of top queries, load tests, review of every new query's plan.

**Follow-ups.** *"Why not just upgrade the instance?"* — Buys time (2–4×) at rising cost, doesn't fix inefficiency, still a single failure/write bottleneck. *"Replica lag breaks read-your-writes."* — Route a user's reads to primary for a short window after writes or use session-consistent reads ([consistency patterns](../02-cap-consistency-availability/03-consistency-patterns.md)).

### Q: "Explain why synchronous I/O limits throughput and how you'd redesign an endpoint that calls three services plus sends an email."

**Model answer.**
- **Maths:** thread-per-request server, pool = 200 threads. Endpoint latency = 200 + 300 + 150 (calls) + 1,500 (email) ≈ 2.15 s → max throughput = 200 / 2.15 ≈ **93 req/s**, though CPU is idle. A slow dependency (×5 latency) cuts that to ~20 req/s and queues explode → cascade.
- **Redesign:**
  1. **Parallelise independent calls** (`gather`/futures): latency = max = 300 ms; each with **timeout (e.g. 500 ms)** and **fallback** (recs optional).
  2. **Remove the email** from the request path: publish `user.signed_up` to a queue; worker sends it with retries ([task queues](../07-asynchronism/02-task-queues-and-background-jobs.md)). Response latency ≈ 300 ms → 200 / 0.3 ≈ **660 req/s** with threads, thousands with async.
  3. **Protect:** bulkhead pools per dependency, circuit breaker, bounded queue/concurrency limit and shedding ([back pressure](../07-asynchronism/03-back-pressure.md)).
  4. **Choose runtime model:** async/event-loop or virtual threads for high fan-out I/O; keep CPU-heavy parts on a separate pool.
- **Pitfalls to name:** unbounded `gather` hammering a downstream; blocking calls inside async handlers; losing errors with `return_exceptions=True` without handling; partial responses semantics.

**Follow-ups.** *"Why not just bigger thread pool?"* — Memory (≈1 MB/thread), context switching, still bounded, and moves overload downstream. *"How do you test it?"* — Chaos/latency injection, load test with slow dependency, check pool metrics.

### Q: "Is it an anti-pattern to run everything on one Postgres?"

**Model answer.** Not by default — for most products under ~a few TB and a few thousand QPS, one well-indexed Postgres with replicas is the *right* answer (ACID, joins, one thing to operate). It's **Monolithic Persistence** only when **workloads conflict**: analytics scans starving OLTP, 50k log rows/s bloating WAL, full-text search with `LIKE '%…%'`, large blobs in tables, queue-polling `SELECT … FOR UPDATE` loops, many teams sharing one schema. I'd split incrementally: (1) read replica for reports; (2) object storage for blobs; (3) a real queue; (4) CDC into search/warehouse; (5) a cache for hot reads; (6) functional/horizontal sharding last. Accept the cost: pipelines, eventual consistency, extra on-call burden — justify each store with a measured need.

**Follow-ups.** *"How do you keep stores consistent?"* — Single source of truth + outbox/CDC to derived stores, idempotent consumers, reconciliation jobs. *"What about microservice-owned DBs?"* — Avoid the shared integration DB; each service owns its data and exposes APIs/events.

## 11. Interviewer's perspective

- **Probing:** can you **connect symptoms to causes** using numbers (round trips, bytes, thread maths), rather than listing buzzwords? Do you fix the *measured* bottleneck and understand each fix's cost?
- 🟢 **Green flags:** quantifies (301 queries × 12 ms); asks for traces/slow-query evidence first; distinguishes JOIN vs batched IN; mentions keyset pagination, covering indexes, read replicas, outbox/CDC, timeouts/bulkheads; knows when single DB is fine; warns about over-correction.
- 🔴 **Red flags:** "just add caching/more servers" with no diagnosis; moves all logic into stored procs (or all out of DB) dogmatically; no awareness of ORM lazy loading; async everywhere without understanding blocking; polyglot persistence by default; no consistency story across stores.
- **Follow-up chain:** *Where's the time going?* → *How many queries per request?* → *What would you change in the query/endpoint?* → *What does the fix cost?* → *How do you prevent regression?* → *At 10× load, what breaks next?*

## 12. Cheat sheet

- **Busy Database:** DB is doing app work → move formatting/logic out, index, cache, replicas, pre-aggregate.
- **Chatty I/O:** too many small calls → **batch, join/prefetch, bulk APIs, cache**; look for 1+N.
- **Extraneous Fetching:** too much data → **project columns, filter in DB, paginate (keyset), covering index**.
- **Monolithic Persistence:** one store for all workloads → **separate by access pattern** (replica → blobs → queue → search/DW), pay the consistency cost knowingly.
- **Synchronous I/O:** blocked threads → **async/parallel calls, timeouts, offload to queue**; throughput ≈ threads ÷ latency.
- Over-fixing creates the *opposite* anti-pattern (chatty ↔ extraneous).
- **Measure first** (traces, `pg_stat_statements`, thread/pool metrics); **assert query counts in tests**.
- Detect in prod: DB CPU vs app CPU, calls-per-request, bytes-per-query, pool saturation, event-loop lag.

## 13. Further reading

- [Azure Architecture Center — Performance antipatterns catalog](https://learn.microsoft.com/en-us/azure/architecture/antipatterns/) — [Busy Database](https://learn.microsoft.com/en-us/azure/architecture/antipatterns/busy-database/), [Chatty I/O](https://learn.microsoft.com/en-us/azure/architecture/antipatterns/chatty-io/), [Extraneous Fetching](https://learn.microsoft.com/en-us/azure/architecture/antipatterns/extraneous-fetching/), [Monolithic Persistence](https://learn.microsoft.com/en-us/azure/architecture/antipatterns/monolithic-persistence/), [Synchronous I/O](https://learn.microsoft.com/en-us/azure/architecture/antipatterns/synchronous-io/)
- [Use The Index, Luke — pagination & indexing](https://use-the-index-luke.com/)
- [Django — Database access optimization](https://docs.djangoproject.com/en/stable/topics/db/optimization/)
- [GraphQL DataLoader](https://github.com/graphql/dataloader)
- [PostgreSQL — pg_stat_statements](https://www.postgresql.org/docs/current/pgstatstatements.html)
- Dan Kegel — [The C10K problem](http://www.kegel.com/c10k.html)
- Related: [SQL tuning & indexing](../05-databases/06-sql-tuning-and-indexing.md) · [Caching strategies](../06-caching/02-caching-strategies.md) · [Task queues](../07-asynchronism/02-task-queues-and-background-jobs.md) · [Compute & resource anti-patterns](02-compute-and-resource-antipatterns.md) · [Module README](README.md)
