# Cloud Design Patterns — Data Management

> **Roadmap node(s):** Cloud Design Patterns (Cache-Aside, CQRS, Event Sourcing, Index Table, Materialized View, Sharding, Static Content Hosting, Valet Key) · **Level:** Intermediate–Advanced · **Read time:** ~45 min
> **Prerequisites:** [Caching strategies](../06-caching/02-caching-strategies.md), [Replication](../05-databases/03-replication.md), [Sharding & partitioning](../05-databases/04-sharding-and-partitioning.md), [SQL tuning & indexing](../05-databases/06-sql-tuning-and-indexing.md)

## 1. TL;DR

- In distributed systems **data is the hard part**: it must be fast to read, safe to write, and shaped differently for different consumers. These eight patterns are the standard moves.
- **Cache-Aside** — the app loads data into a cache on demand; the default read-scaling tool.
- **CQRS** — separate the *write model* from the *read model* when their needs (consistency vs. query shape/scale) diverge.
- **Event Sourcing** — store the *sequence of state changes* as the source of truth; derive current state by replay; great audit trail, great pairing with CQRS.
- **Index Table** — maintain your own secondary index for NoSQL stores that only support lookups by key.
- **Materialized View** — precompute query results into a read-optimised store (cheap reads, eventual consistency).
- **Sharding** — split data across nodes by a partition key to scale writes and storage.
- **Static Content Hosting** — serve static bytes from object storage + CDN, not from your app servers.
- **Valet Key** — give clients a short-lived, scoped token (pre-signed URL) to talk directly to storage so your servers are out of the data path.

## 2. Why this matters in interviews

- **Cache-aside, sharding, CQRS** appear in nearly every case study ([URL shortener](../13-case-studies/01-url-shortener.md), [news feed](../13-case-studies/10-news-feed-twitter.md), [e-commerce](../13-case-studies/22-ecommerce-amazon.md)); Valet Key in [Dropbox](../13-case-studies/17-dropbox-google-drive.md), [Instagram](../13-case-studies/12-instagram-photo-sharing.md) and [YouTube](../13-case-studies/13-video-streaming-youtube-netflix.md) uploads; Event Sourcing in [payments](../13-case-studies/20-payment-system.md) and [wallets](../13-case-studies/21-digital-wallet-upi.md).
- Interviewers want you to **name the consistency consequence** of each choice (stale cache, eventual read model, rebuilding projections) and the **operational cost** (cache invalidation, replays, resharding).
- Frequently reported at: Amazon, Meta, Uber, Stripe, Google. *Implied by: any scale-out design.*

## 3. Core concepts (from first principles)

A single database table serves one access pattern well. Real products have **many**: point lookups by ID, search by email, dashboards that join 5 tables, audit queries, bulk uploads of 5 GB videos. Each pattern here breaks a bottleneck:

| Bottleneck | Pattern |
|---|---|
| Read latency / DB read load | Cache-Aside, Materialized View, Static Content Hosting |
| Read and write models conflict | CQRS |
| Need history/audit/time travel | Event Sourcing |
| Missing secondary index on key-value store | Index Table |
| Write throughput / storage > one node | Sharding |
| Large blobs hog app servers | Valet Key, Static Content Hosting |

```mermaid
flowchart LR
    W["Write path"] --> ES[("Event store / write DB")]
    ES -->|events| P["Projector"]
    P --> MV[("Materialized view / read DB")]
    P --> IX[("Index table")]
    R["Read path"] --> C{"Cache-aside"}
    C -->|miss| MV
    Blob["Large objects"] -->|"valet key"| OS[("Object storage + CDN")]
```

---

## Pattern 1: Cache-Aside

**Problem.** Reads hit the database repeatedly for the same hot data → high latency and DB load. A cache in front would help, but the application can't assume the cache is always warm or authoritative.

**Solution.** The **application** manages the cache: on read, check the cache; on **miss** load from the datastore, **populate the cache** (with a TTL), and return. On write, update the datastore, then **invalidate (delete) the cache entry**. (Also called *lazy loading*.) See [caching strategies](../06-caching/02-caching-strategies.md) for the full comparison with read-through/write-through.

**How it works.**

```mermaid
sequenceDiagram
    participant App
    participant Cache as Cache (Redis)
    participant DB
    App->>Cache: GET user:42
    alt hit
      Cache-->>App: value
    else miss
      Cache-->>App: nil
      App->>DB: SELECT user 42
      DB-->>App: row
      App->>Cache: SET user:42 value EX 300
    end
    Note over App,DB: On write: UPDATE DB, then DEL user:42
```

**When to use.** Read-heavy workloads; data that tolerates small staleness; unpredictable access patterns (only hot items get cached).
**When NOT to use.** Data requiring strict read-your-writes across clients without careful invalidation; write-heavy data (churn); working set ≫ cache with uniform access (low hit ratio); data where a miss storm would kill the DB (add request coalescing — see [stampede](../06-caching/03-eviction-and-invalidation.md)).

**Real-world example.** Memcached at Facebook ("Scaling Memcache at Facebook" — look-aside cache with leases to avoid stampedes); Redis in front of PostgreSQL/MySQL; AWS ElastiCache; Azure Cache for Redis; Caffeine/Guava in-process.

**Code sketch** (runnable; includes delete-on-write and single-flight to prevent stampede):

```python
import threading, time

class CacheAside:
    def __init__(self, db, ttl=60, clock=time.monotonic):
        self.db, self.ttl, self.clock = db, ttl, clock
        self._cache, self._locks, self._guard = {}, {}, threading.Lock()
        self.db_reads = 0

    def get(self, key):
        v = self._cache.get(key)
        if v and v[1] > self.clock(): return v[0]                  # hit
        with self._guard: lock = self._locks.setdefault(key, threading.Lock())
        with lock:                                                  # single-flight per key
            v = self._cache.get(key)
            if v and v[1] > self.clock(): return v[0]               # filled by another thread
            self.db_reads += 1
            val = self.db[key]                                      # miss -> load
            self._cache[key] = (val, self.clock() + self.ttl)
            return val

    def put(self, key, val):
        self.db[key] = val                                          # 1) write source of truth
        self._cache.pop(key, None)                                  # 2) invalidate (don't update)

if __name__ == "__main__":
    c = CacheAside({"u1": "alice"})
    ts = [threading.Thread(target=c.get, args=("u1",)) for _ in range(20)]
    [t.start() for t in ts]; [t.join() for t in ts]
    print("value:", c.get("u1"), "| DB reads for 21 gets:", c.db_reads)   # 1
    c.put("u1", "alicia"); print("after write:", c.get("u1"), "| DB reads:", c.db_reads)  # 2
```

**Interview questions.**
- *Why invalidate rather than update the cache on write?* Update-in-place races: two writers can leave the older value in cache. Delete is idempotent and the next read repopulates the latest value (still has a small race — TTL bounds it).
- *Cache-aside vs read-through?* In read-through the cache library loads from DB itself; in cache-aside the app does. Cache-aside tolerates cache outages (fall back to DB) and keeps the cache dumb.
- *What happens if the cache is down?* Requests fall through to the DB — protect it with rate limiting/load shedding and circuit breakers; otherwise the cache is a hidden hard dependency.

---

## Pattern 2: CQRS (Command Query Responsibility Segregation)

**Problem.** One model serves both writes (validation, invariants, normalised tables) and reads (denormalised, joined, aggregated, high-QPS). The compromise is bad at both: complex queries slow writers, schema changes break readers, and read and write loads scale differently (often 100:1).

**Solution.** **Split the model**: **commands** (mutate state; validated by the domain model; write store) and **queries** (read only; return DTOs from one or more **read stores** optimised for the query). The read model is updated from the write side, usually **asynchronously via events**, hence **eventual consistency**.

**How it works.**

```mermaid
flowchart LR
    UI["Client"] -->|"Command: PlaceOrder"| CH["Command handler (domain logic)"]
    CH --> WDB[("Write store (normalised / event store)")]
    WDB -->|"OrderPlaced event (outbox / CDC)"| BUS[["Event bus"]]
    BUS --> PRJ["Projector"]
    PRJ --> RDB[("Read store: denormalised / search / cache")]
    UI -->|"Query: GetOrderSummary"| QH["Query handler (no domain logic)"] --> RDB
```

Levels of CQRS: (1) same DB, separate command/query code paths and models; (2) separate read replica/tables; (3) separate stores and technologies (Postgres write, Elasticsearch/Redis read) fed by events.

**When to use.** Asymmetric read/write load; complex domain with rich queries; multiple read shapes (search, reporting, mobile); collaborative domains where you want task-based commands; combined with Event Sourcing.
**When NOT to use.** Simple CRUD (CQRS is *significant* complexity); teams that cannot handle eventual consistency in UX; small scale. Most systems should *not* start with CQRS. **Don't apply it to the whole system** — only to bounded contexts that need it.

**Real-world example.** Amazon-style product catalogue (write model in DynamoDB/SQL, read model in Elasticsearch + cache); Twitter timelines (write tweets; read from precomputed timelines in Redis); banking apps; Axon Framework (Java), EventStoreDB, MediatR (.NET), AWS: DynamoDB Streams → Lambda → OpenSearch.

**Code sketch** (command and query side with async projection; runnable):

```python
from collections import defaultdict, deque

class Bus:                                        # in-process stand-in for Kafka/SNS
    def __init__(self): self.q, self.subs = deque(), []
    def publish(self, e): self.q.append(e)
    def pump(self):                               # deliver async (simulate lag)
        while self.q:
            e = self.q.popleft(); [s(e) for s in self.subs]

class OrderCommands:                              # write side: validates invariants
    def __init__(self, bus): self.orders, self.bus = {}, bus
    def place(self, oid, user, amount):
        if amount <= 0: raise ValueError("amount must be positive")
        if oid in self.orders: return             # idempotent
        self.orders[oid] = {"user": user, "amount": amount}
        self.bus.publish({"type": "OrderPlaced", "id": oid, "user": user, "amount": amount})

class SpendByUserView:                            # read side: denormalised for one query
    def __init__(self, bus): self.total, self.count = defaultdict(int), defaultdict(int); bus.subs.append(self.on)
    def on(self, e):
        if e["type"] == "OrderPlaced": self.total[e["user"]] += e["amount"]; self.count[e["user"]] += 1
    def query(self, user): return {"user": user, "orders": self.count[user], "spent": self.total[user]}

if __name__ == "__main__":
    bus = Bus(); cmd, view = OrderCommands(bus), SpendByUserView(bus)
    cmd.place("o1", "alice", 50); cmd.place("o2", "alice", 30); cmd.place("o2", "alice", 30)
    print("before projection:", view.query("alice"))   # stale -> eventual consistency
    bus.pump()
    print("after projection: ", view.query("alice"))
```

**Interview questions.**
- *How do you handle read-your-writes in CQRS?* Return the new state from the command response, route the user's next reads to the write store briefly, version-stamp (client waits until read model ≥ version), or optimistic UI.
- *How do you guarantee the event is published iff the write committed?* **Transactional outbox** (write event in the same DB transaction; a relay publishes) or CDC ([CDC & outbox](../12-distributed-systems-advanced/06-gossip-quorum-crdt-and-cdc.md)).
- *CQRS vs read replicas?* Replicas share the schema and lag mechanically; CQRS lets the read model have a different **shape and technology**.

---

## Pattern 3: Event Sourcing

**Problem.** CRUD stores only the **current state**; history is lost, audit requires bolt-on tables, concurrent updates conflict, and you cannot answer "what did the account look like last Tuesday?" or "why is the balance this?".

**Solution.** Persist **every state change as an immutable event** in an append-only **event store**. Current state = fold(events) (optionally accelerated by **snapshots**). Other views (projections) are built by replaying/subscribing. Corrections are new compensating events, never updates.

**How it works.**

```mermaid
flowchart LR
    Cmd["Command: Withdraw 30"] --> Agg["Aggregate (load events, validate)"]
    ES[("Event store: append-only per aggregate id")] -->|"load stream (+ snapshot)"| Agg
    Agg -->|"append AccountWithdrawn v7 (optimistic concurrency)"| ES
    ES -->|"subscribe"| Proj["Projections: balance view, audit, search, analytics"]
```

Key mechanics: **per-aggregate stream** with version numbers; **optimistic concurrency** (`expected_version`); **snapshots** every N events; **upcasting** to evolve event schemas; **idempotent projections**.

**When to use.** Audit/regulatory requirements (finance, healthcare); domains naturally expressed as events (orders, ledgers); need temporal queries/debugging/replay; multiple derived views (with CQRS).
**When NOT to use.** Simple CRUD; teams unfamiliar with it; domains needing easy deletion of data (GDPR "right to erasure" is hard with immutable logs → crypto-shredding); when ad-hoc queries on current state dominate without projections; heavy schema evolution without discipline.

**Real-world example.** Bank ledgers and double-entry accounting (a ledger *is* event sourcing); Git (commits as events); Kafka as the log of record; EventStoreDB, Axon Server, Marten; Stripe/PayPal-style ledgers; Datomic; Redux (in UI).

**Code sketch** (runnable event-sourced account with snapshot-free replay and optimistic concurrency):

```python
class ConcurrencyError(Exception): pass

class EventStore:
    def __init__(self): self.streams = {}
    def load(self, sid): return list(self.streams.get(sid, []))
    def append(self, sid, events, expected_version):
        s = self.streams.setdefault(sid, [])
        if len(s) != expected_version: raise ConcurrencyError(f"expected {expected_version}, got {len(s)}")
        s.extend(events)

class Account:
    def __init__(self, events=()):
        self.balance, self.version = 0, 0
        for e in events: self._apply(e)
    def _apply(self, e):
        self.balance += e["amount"] if e["type"] == "Deposited" else -e["amount"]
        self.version += 1
    def withdraw(self, amount):
        if amount > self.balance: raise ValueError("insufficient funds")   # invariant checked on current state
        return [{"type": "Withdrawn", "amount": amount}]

if __name__ == "__main__":
    store = EventStore()
    store.append("acc1", [{"type": "Deposited", "amount": 100}], 0)
    acc = Account(store.load("acc1")); new = acc.withdraw(30)
    store.append("acc1", new, acc.version)                       # ok
    print("balance:", Account(store.load("acc1")).balance, "| history:", store.load("acc1"))
    try: store.append("acc1", new, acc.version)                  # stale writer
    except ConcurrencyError as e: print("conflict ->", e)
```

**Interview questions.**
- *How do you query efficiently?* Projections/read models (CQRS); snapshots for fast aggregate load (e.g. every 100 events).
- *How to handle GDPR deletion?* Encrypt PII per subject with a key stored separately and delete the key (**crypto-shredding**); or keep PII out of events (store a reference).
- *Event sourcing vs CDC/audit log?* In ES events are the **source of truth** and domain-meaningful (`OrderShipped`), not row-level diffs; replay rebuilds state. Audit tables are a side effect.

---

## Pattern 4: Index Table

**Problem.** Your data store supports efficient lookup only by primary/partition key (typical of DynamoDB, Cassandra, Azure Table Storage, key-value stores), but queries need other attributes (e.g. find customers by email or city). Full scans are far too slow and expensive.

**Solution.** Create **additional tables that act as indexes** keyed by the query attribute, pointing to the primary key (or duplicating the needed fields). Three strategies: (1) **index only** — maps `email → customerId`; (2) **denormalised copy** of the fields needed (covering index); (3) **hierarchical/composite keys** (`city#lastName`). Keep consistent with the base table (same transaction if supported; otherwise events/streams/eventual).

**How it works.**

```mermaid
flowchart LR
    Q["Query: customers in Pune"] --> IX[("Index table: PK = city, SK = customerId")]
    IX -->|"customerIds"| BT[("Base table: PK = customerId")]
    W["Write customer"] --> BT
    W -->|"update index (same txn or stream)"| IX
```

**When to use.** Secondary access patterns on a NoSQL store with no (or inadequate) native secondary indexes; you control the denormalised shape; read-heavy queries.
**When NOT to use.** The database has good native secondary indexes (use [SQL indexes](../05-databases/06-sql-tuning-and-indexing.md)); highly volatile attributes (index churn); you cannot tolerate eventual consistency between base and index; low-cardinality attributes (hot partition: `country = IN`).

**Real-world example.** DynamoDB Global/Local Secondary Indexes (managed index tables), Cassandra materialised views/manual query tables ("one table per query"), Azure Table Storage manual index tables, Elasticsearch as the index for another primary store.

**Code sketch** (DynamoDB-style query table; runnable):

```python
class Store:
    def __init__(self): self.base, self.by_city = {}, {}       # by_city is the index table
    def put(self, cid, name, city):
        old = self.base.get(cid)
        if old: self.by_city[old["city"]].discard(cid)         # remove stale index entry
        self.base[cid] = {"name": name, "city": city}
        self.by_city.setdefault(city, set()).add(cid)           # in real stores: txn or stream-driven
    def in_city(self, city): return [self.base[c]["name"] for c in sorted(self.by_city.get(city, []))]

if __name__ == "__main__":
    s = Store(); s.put("1", "Asha", "Pune"); s.put("2", "Ravi", "Pune"); s.put("3", "Mei", "Oslo")
    s.put("2", "Ravi", "Oslo")                                  # move: index must be updated too
    print(s.in_city("Pune"), s.in_city("Oslo"))
```

**Interview questions.**
- *How keep index and base table consistent?* Transactions (DynamoDB `TransactWriteItems`) or change stream → async updater; accept eventual consistency or repair via reconciliation job.
- *Local vs global secondary index?* Local = same partition key, different sort key (strongly consistent option, 10 GB limit per partition in DynamoDB); global = different partition key, eventually consistent, separately provisioned.
- *Hot partition risk?* Index on low-cardinality keys concentrates writes; use composite/hashed keys (write sharding).

---

## Pattern 5: Materialized View

**Problem.** Queries over the normalised store require expensive joins/aggregations (dashboards, "top products per category"), or the data is spread across stores and services. Running it per request is slow and loads the primary.

**Solution.** **Pre-compute and store** the result in a **read-optimised view** that is refreshed on a schedule or by events/CDC. Queries hit the view only. The view is disposable: it can always be rebuilt from the source of truth.

**How it works.**

```mermaid
flowchart LR
    SRC1[("Orders DB")] --> ETL["Refresh: schedule / CDC / streaming job"]
    SRC2[("Catalog DB")] --> ETL
    ETL --> MV[("Materialized view: sales_by_category_day")]
    Dash["Dashboard / API"] -->|"cheap read"| MV
```

**When to use.** Expensive aggregations; cross-service joins (API composition replaced by precomputed view); search/feeds; dashboards that tolerate staleness (seconds to hours).
**When NOT to use.** Source data changes quickly and queries need fully fresh results; source is already simple/fast to query; storage cost of many views; when the refresh pipeline is too complex to operate.

**Real-world example.** PostgreSQL `MATERIALIZED VIEW ... REFRESH CONCURRENTLY`; Snowflake/BigQuery materialised views; Twitter home timelines (precomputed per-user feed in Redis — fan-out-on-write, see [news feed](../13-case-studies/10-news-feed-twitter.md)); ksqlDB / Flink tables; Azure Cosmos DB change feed → view; ClickHouse materialized views.

**Config sketch** (PostgreSQL + incremental refresh job):

```sql
CREATE MATERIALIZED VIEW sales_by_category_day AS
SELECT p.category, date_trunc('day', o.created_at) AS day, sum(oi.qty * oi.price) AS revenue
FROM orders o JOIN order_items oi ON oi.order_id = o.id JOIN products p ON p.id = oi.product_id
GROUP BY 1, 2;
CREATE UNIQUE INDEX ON sales_by_category_day (category, day);      -- required for CONCURRENTLY
-- cron every 5 min (readers are not blocked):
REFRESH MATERIALIZED VIEW CONCURRENTLY sales_by_category_day;
```

**Interview questions.**
- *Refresh strategies?* Full recompute (simple), incremental via CDC/streams (fresh, complex), lazy on-read with TTL. Choose by freshness SLA vs cost.
- *Materialized view vs cache?* A cache holds opaque entries keyed by request with TTL eviction; a view is a **structured, queryable** derived dataset, fully populated, rebuilt from source.
- *How do you handle a view that falls behind?* Monitor lag, expose "as of" timestamp, alert on staleness SLO, rebuild from the event log.

---

## Pattern 6: Sharding

**Problem.** A single node can't hold the data, handle write QPS, or serve the working set in memory. Vertical scaling hits limits (cost, max instance, blast radius).

**Solution.** **Horizontally partition** data into **shards** distributed across nodes, selected by a **shard key** through a **lookup (directory)**, **range**, or **hash** strategy. (Deep dive in [Sharding & partitioning](../05-databases/04-sharding-and-partitioning.md); this is the cloud-pattern view.)

**How it works.**

```mermaid
flowchart LR
    App --> R{"Shard router: hash(user_id) mod N / consistent hash / directory"}
    R --> S0[("Shard 0")]
    R --> S1[("Shard 1")]
    R --> S2[("Shard 2")]
```

| Strategy | Pros | Cons |
|---|---|---|
| **Range** (`A–F`, date ranges) | Range scans cheap | Hot spots (latest date), uneven |
| **Hash** (`hash(key) mod N`) | Even distribution | Range queries scatter; resharding moves most keys (use consistent hashing) |
| **Directory/lookup** | Flexible, rebalance by editing map | Directory = extra hop / SPOF; cache it |

**When to use.** Data/write volume exceeds one node; per-tenant isolation; geo-locality (EU data in EU).
**When NOT to use.** Data fits on one node + replicas (sharding adds cross-shard joins, transactions, operational overhead); queries mostly cross-shard; lacking a good shard key. **Postpone it** — try indexing, caching, read replicas, vertical scaling and archiving first.

**Real-world example.** Instagram's PostgreSQL logical shards, Pinterest MySQL sharding, Vitess (YouTube), MongoDB hashed/ranged sharding, Cassandra/DynamoDB partitions via consistent hashing, Citus, Slack's Vitess migration, Discord's Cassandra→ScyllaDB.

**Code sketch** (runnable consistent-hash ring with virtual nodes; shows minimal key movement):

```python
import bisect, hashlib

class Ring:
    def __init__(self, nodes, vnodes=100):
        self.vnodes, self.ring, self.keys = vnodes, {}, []
        for n in nodes: self.add(n)
    def _h(self, s): return int(hashlib.md5(s.encode()).hexdigest(), 16)
    def add(self, node):
        for i in range(self.vnodes):
            h = self._h(f"{node}#{i}"); self.ring[h] = node; bisect.insort(self.keys, h)
    def node_for(self, key):
        i = bisect.bisect(self.keys, self._h(key)) % len(self.keys)
        return self.ring[self.keys[i]]

if __name__ == "__main__":
    ring = Ring(["s0", "s1", "s2"]); ids = [f"user{i}" for i in range(10000)]
    before = {k: ring.node_for(k) for k in ids}
    ring.add("s3")
    moved = sum(before[k] != ring.node_for(k) for k in ids)
    print(f"keys moved after adding 4th shard: {moved/len(ids):.0%} (mod-N would move ~75%)")
```

**Interview questions.**
- *How do you choose a shard key?* High cardinality, even distribution, matches the dominant query (so queries hit one shard), stable (immutable). E.g. `user_id` for user data; avoid `created_at` (hot tail) or `country`.
- *How do you reshard with no downtime?* Consistent hashing/virtual shards (many logical shards mapped to few physical, move logical shards), dual-write/CDC to the new layout, then cut over.
- *Cross-shard transactions/joins?* Avoid by design (co-locate by key); otherwise scatter-gather, sagas, or 2PC ([distributed transactions](../12-distributed-systems-advanced/02-distributed-transactions-saga-2pc.md)).

---

## Pattern 7: Static Content Hosting

**Problem.** Web servers spend CPU, bandwidth and connections serving images, JS, CSS, videos, downloads — all of which are static. It increases cost, hurts latency for far-away users, and complicates scaling the dynamic app.

**Solution.** Put static content in a **cloud object store (S3/Blob/GCS)** as origin, front it with a **CDN**, and let the application emit only URLs. Use content-hashed filenames (`app.3f9a1c.js`) with long-lived `Cache-Control: immutable`, and short TTLs/invalidation for mutable assets. See [CDN](../03-networking-dns-cdn/02-content-delivery-networks.md).

**How it works.**

```mermaid
flowchart LR
    B["Browser"] -->|"GET /app.3f9a1c.js"| CDN["CDN edge cache"]
    CDN -->|"miss"| OS[("Object store origin (S3 + OAC)")]
    B -->|"API calls only"| API["App servers (dynamic)"]
    Build["CI build: hash + upload"] --> OS
```

**When to use.** Websites/SPAs, media, downloads, public docs; global audience; cost-sensitive.
**When NOT to use.** Content that must be **access-controlled per request** with fine-grained logic (use signed URLs/cookies — [valet key](#pattern-8-valet-key)); content that is generated per user; very small apps with single region where a CDN adds nothing.

**Real-world example.** S3 + CloudFront static site; Azure Blob static website + Front Door; Netlify/Vercel/Cloudflare Pages; GCS + Cloud CDN; Netflix Open Connect for video.

**Config sketch** (S3 upload with cache headers; CloudFront serving from private bucket via Origin Access Control):

```bash
# content-hashed assets: cache a year; index.html: always revalidate
aws s3 sync dist/assets s3://my-site/assets --cache-control "public, max-age=31536000, immutable"
aws s3 cp   dist/index.html s3://my-site/index.html --cache-control "no-cache"
aws cloudfront create-invalidation --distribution-id E123 --paths "/index.html"
```

**Interview questions.**
- *Cache busting?* Content-hash in filename ⇒ never invalidate; only `index.html` changes. Invalidation is slow/costly and unnecessary.
- *Keep the bucket private?* Yes; CDN is the only reader (OAC/OAI), prevents hotlinking/bandwidth theft; use signed URLs for premium content.
- *Where do dynamic pages go?* App servers/edge functions; static shell + API (SPA) or SSR with CDN caching of HTML at short TTL.

---

## Pattern 8: Valet Key

**Problem.** Clients upload/download large files (video, backups). Proxying the bytes through your app servers wastes bandwidth/CPU/memory and limits scalability; but giving clients your storage credentials is insecure.

**Solution.** The app **authenticates and authorises** the request, then issues a **valet key**: a **short-lived, narrowly scoped token** (e.g. S3 pre-signed URL, Azure SAS) that lets the client talk **directly to storage** for exactly one object/operation until it expires. Named after the car valet key that opens the door but not the glovebox. *(Security deep-dive, S3 example with signing details and pitfalls: [Security patterns — Valet Key](../11-reliability-resiliency-security/03-security-patterns.md#pattern-3-valet-key).)*

**How it works.**

```mermaid
sequenceDiagram
    participant C as Client
    participant A as App server
    participant S as Object store (S3)
    C->>A: POST /uploads {name, size, type} (+ user auth)
    A->>A: authz check, quota, choose key uploads/u42/uuid
    A-->>C: pre-signed PUT URL (expires 5 min)
    C->>S: PUT bytes directly (URL signature verified by S3)
    S-->>A: ObjectCreated event (SNS/SQS/Lambda)
    A->>A: mark upload complete, scan, thumbnail
```

**When to use.** Large/binary payloads; direct-to-storage upload/download; offloading bandwidth; temporary sharing links.
**When NOT to use.** Small payloads where the extra round-trip dominates; you must inspect/transform bytes inline (virus scan, validation → do async post-upload); you cannot restrict scope/expiry; links that must be revocable instantly (valet keys are hard to revoke before expiry).

**Real-world example.** AWS S3 pre-signed URLs & POST policies; Azure Blob SAS tokens; GCS signed URLs; Dropbox/Google Drive chunked direct uploads; Slack/Instagram media uploads; tus resumable-upload protocol.

**Code sketch** (runnable HMAC-signed URL – simplified model of how S3/CloudFront signed URLs work):

```python
import hashlib, hmac, time
SECRET = b"server-side-secret"                      # never leaves the server

def sign(path, method, expires_at, max_bytes=None):
    msg = f"{method}\n{path}\n{expires_at}\n{max_bytes}".encode()
    return hmac.new(SECRET, msg, hashlib.sha256).hexdigest()

def make_url(path, method="PUT", ttl=300, max_bytes=10_000_000, now=time.time):
    exp = int(now()) + ttl
    return f"{path}?method={method}&exp={exp}&max={max_bytes}&sig={sign(path, method, exp, max_bytes)}"

def verify(path, method, exp, max_bytes, sig, now=time.time):
    return int(exp) >= now() and hmac.compare_digest(sig, sign(path, method, int(exp), max_bytes))

if __name__ == "__main__":
    url = make_url("/uploads/u42/abc.png"); print(url)
    q = dict(p.split("=") for p in url.split("?")[1].split("&"))
    print("valid:", verify("/uploads/u42/abc.png", "PUT", q["exp"], q["max"], q["sig"]))
    print("other object:", verify("/uploads/u42/OTHER.png", "PUT", q["exp"], q["max"], q["sig"]))
    print("expired:", verify("/uploads/u42/abc.png", "PUT", q["exp"], q["max"], q["sig"], now=lambda: time.time() + 301))
```

**Interview questions.**
- *Why not proxy uploads through the API?* Bandwidth/connection exhaustion, memory, timeouts; direct upload scales with the object store; API handles only metadata.
- *How do you limit abuse?* Short expiry, single object key, content-type and `content-length-range` conditions, per-user quotas, post-upload scan, bucket policies deny public access.
- *Can you revoke?* Not the URL itself — keep TTL small, rotate signing credentials in emergencies, or front with CDN signed cookies + deny-lists.

---

## 7. Trade-offs & decision guide

| Situation | Choose | Watch out for |
|---|---|---|
| Read-heavy, tolerates staleness | Cache-Aside | Stampede, invalidation races, cold start |
| Many read shapes, huge read:write ratio | CQRS (+ read store) | Eventual consistency UX, two models to maintain |
| Audit/temporal needs | Event Sourcing | Replay cost, schema evolution, GDPR |
| Query on non-key attribute in KV store | Index Table | Consistency between base and index, hot keys |
| Expensive aggregate queries | Materialized View | Staleness, refresh cost |
| Data/write > one node | Sharding | Hot shards, cross-shard queries, resharding |
| Static assets | Static hosting + CDN | Cache busting, access control |
| Large uploads/downloads | Valet Key | Revocation, scope, validation after the fact |

**Order of operations when scaling reads/writes:** index & tune → cache → read replicas → materialised views/CQRS → shard. Don't jump to sharding or ES before cheaper steps are exhausted.

## 8. Common pitfalls & anti-patterns

- ❌ **Write-through-and-update cache races** instead of delete-on-write; no TTL "safety net".
- ❌ **Cache stampede** on hot key expiry — use single-flight, jittered TTLs, stale-while-revalidate.
- ❌ **CQRS everywhere** — turning a CRUD app into 6 services and 3 databases.
- ❌ **Dual write** (DB + queue) without outbox → silent divergence.
- ❌ **Event schema changes without versioning/upcasters**; putting PII in immutable events.
- ❌ **Sharding on a monotonically increasing key** (`created_at`, auto-increment with range sharding) → hot shard.
- ❌ **Valet keys that are too broad** (whole bucket, 7-day expiry, public-write) — effectively handing out credentials.
- ❌ **Materialised view with no staleness metric** — users silently see wrong dashboards.

## 9. Interview question bank

| # | Question | Level | Where it shows up | What a strong answer covers |
|---|---|---|---|---|
| 1 | Explain cache-aside step by step | Beginner | Caching | Read/miss/populate; delete on write; TTL |
| 2 | Cache-aside vs read-through vs write-through? | Intermediate | Caching | Who loads, consistency, failure behaviour |
| 3 | How do you prevent a cache stampede? | Intermediate | Hot keys | Single-flight, jitter, stale-while-revalidate, pre-warm |
| 4 | What is CQRS? When would you not use it? | Intermediate | Architecture | Models split, eventual consistency, complexity warning |
| 5 | How do you keep read model in sync reliably? | Advanced | CQRS/ES | Outbox, CDC, idempotent projections, replay |
| 6 | What is Event Sourcing and how do you query state? | Advanced | Payments/ledgers | Events as truth, projections, snapshots, concurrency |
| 7 | Event sourcing and GDPR deletion? | Advanced | Compliance | Crypto-shredding, PII off-stream |
| 8 | Query by email on DynamoDB — how? | Intermediate | NoSQL design | GSI / index table, consistency, hot keys |
| 9 | Materialized view vs cache vs read replica? | Intermediate | Reporting | Shape, rebuildability, refresh policy |
| 10 | How do you choose a shard key? | Intermediate | Case studies | Cardinality, query alignment, hot spots, immutability |
| 11 | Hash vs range vs directory sharding? | Intermediate | Databases | Table of trade-offs; consistent hashing |
| 12 | How do you reshard a live system? | Advanced | Scale | Virtual shards, dual write/CDC, cut-over, rollback |
| 13 | Design file upload for 5 GB videos | Intermediate | YouTube/Dropbox | Valet key, multipart, resumable, events, scan |
| 14 | Pre-signed URL security risks? | Advanced | Security | Scope, TTL, replay, revocation, logging |
| 15 | How do you serve a global SPA cheaply? | Beginner | CDN | S3+CDN, hashed assets, immutable cache headers |
| 16 | Which pattern to show "top sellers per category" fast? | Intermediate | E-commerce | Materialised view, streaming aggregation, freshness SLA |

## 10. Worked answers

### Q: Design the read path for a product page that handles 50k QPS reads and 200 writes/s.

**Model answer.**
1. **Estimate**: read:write = 250:1; 50k QPS is too much for one RDBMS (~5–10k simple QPS/node) → scale reads.
2. **Layer caches**: CDN for static assets/images; **cache-aside Redis** for product JSON (95–99 % hit → ~500–2,500 DB QPS); local in-process cache (Caffeine) for ultra-hot items with 5–10 s TTL.
3. **Writes**: update DB (source of truth) → **delete** cache key → publish `ProductUpdated` via outbox so search index/recs update (CQRS read model).
4. **Stampede protection**: single-flight per key, TTL jitter ±10 %, probabilistic early refresh for the top-N hot keys, negative caching for 404s.
5. **Consistency**: price changes must be correct at checkout → checkout re-reads price from the source of truth, the page can be slightly stale (≤60 s) — state this explicitly.
6. **Failure**: Redis down → circuit-breaker + rate limit to DB, serve stale from local cache; multi-AZ Redis cluster, consistent hashing across shards.
7. **Scale-out**: shard Redis by `product_id`; DB read replicas; shard DB only if write volume demands (200/s doesn't).

**Follow-ups.** *Hot key (one viral product)?* Replicate hot key across N cache nodes with suffixes (`key#1..N`) and local cache. *Cache warm-up after deploy?* Pre-load top-K, gradual traffic shift.

### Q: Design the data layer for a wallet/ledger using Event Sourcing + CQRS. What can go wrong?

**Model answer.**
- **Write side**: per-account event stream (`Deposited`, `Withdrawn`, `TransferInitiated`...) in an append-only store (EventStoreDB/Kafka+DB/DynamoDB with conditional write on `(account_id, version)`). Command handler loads events (+ snapshot every 100), validates (no overdraft), appends with `expected_version` → optimistic concurrency avoids lost updates.
- **Read side**: projections for `balance`, statements, fraud features, search. Idempotent consumers tracking `last_applied_version`.
- **Transfers across accounts** (two streams): use a **saga** with compensations (debit → credit; if credit fails → refund event) — see [saga](../12-distributed-systems-advanced/02-distributed-transactions-saga-2pc.md) and [compensating transaction](../11-reliability-resiliency-security/02-resiliency-patterns.md#pattern-3-compensating-transaction).
- **What goes wrong**: (a) projection lag shows stale balance → serve balance for *decisions* from the write side; (b) schema evolution → versioned events + upcasters; (c) replay time → snapshots + parallel rebuilds; (d) PII/GDPR → crypto-shredding; (e) hot account (merchant receiving 5k tx/s on one stream) → shard the account into sub-ledgers/buckets and aggregate; (f) duplicate commands → idempotency key stored with events.

**Follow-ups.** *Why not just a balance column with `SELECT FOR UPDATE`?* Works at moderate scale; ES gains full audit and replay, costs complexity. Many real ledgers use double-entry rows (append-only) in SQL — a pragmatic middle path.

### Q: Pick a shard key and resharding plan for a multi-tenant chat/message store with 2 TB growing 10 %/month.

**Model answer.**
- Access pattern: "fetch last N messages in a channel", writes append to a channel. → **shard key `channel_id`** (co-locates a channel's messages; high cardinality). Add `bucket = message_time / 10 days` to the partition key so giant channels don't become one huge partition (Discord's pattern).
- **Hash-based with virtual shards**: 1,024 logical shards mapped to physical nodes via a directory; start with 8 nodes (~250 GB each).
- **Growth math**: 2 TB × 1.1^12 ≈ 6.3 TB in a year → plan to 24–32 nodes at ≤200–300 GB each.
- **Resharding**: move *logical* shards between physical nodes (copy → CDC catch-up → atomic directory flip → delete); never rehash keys.
- **Hot channel**: cache heavy channels, rate-limit writers, split the partition by bucket.
- **Cross-channel queries** (search, "all my unread"): separate index/search store fed via events (CQRS), not scatter-gather on hot path.

**Follow-ups.** *Why not user_id?* A channel's messages would scatter; fetching history becomes a scatter-gather. *Why not range on time?* Latest range = hot shard.

## 11. Interviewer's perspective

- **What they are probing:** Do you pick patterns because the access pattern demands them? Can you reason about **consistency windows** (stale cache, projection lag) and **failure** (cache down, projector crash, hot shard)?
- 🟢 **Green flags:** delete-on-write + TTL; outbox/CDC for reliable events; idempotent projections; names the shard key from query patterns; valet key with scope + expiry; knows ES ≠ audit table; mentions staleness SLO.
- 🔴 **Red flags:** "just add Redis" with no invalidation story; CQRS/ES for a todo app; dual writes; shard by auto-increment id ranges; pre-signed URL with no expiry; ignoring GDPR with event stores.
- **Typical follow-up chain:** "Add a cache" → "What if it's stale?" → "Hot key expires?" → "Cache down?" → "Now shard the DB" → "Which key?" → "How do you add a node?" → "Cross-shard query?"

## 12. Cheat sheet

- **Cache-aside**: read → miss → load → set (TTL); write → DB then **delete** key.
- **CQRS**: commands mutate, queries read denormalised models; async = eventual consistency; use **outbox** for events.
- **Event sourcing**: events are truth; state = fold; **snapshots**, **expected_version**, **upcasters**, crypto-shredding.
- **Index table**: manual secondary index; keep consistent via txn/stream; beware hot low-cardinality keys.
- **Materialized view**: precomputed read store; know the refresh strategy and staleness SLO.
- **Sharding**: key = high-cardinality + matches queries; consistent hashing + virtual shards; avoid cross-shard txns.
- **Static hosting**: object store + CDN; hash filenames; `immutable` caching.
- **Valet key**: short-lived, scoped, single-object signed URL; bytes bypass your servers.

## 13. Further reading

- Azure Architecture Center — [Cache-Aside](https://learn.microsoft.com/azure/architecture/patterns/cache-aside), [CQRS](https://learn.microsoft.com/azure/architecture/patterns/cqrs), [Event Sourcing](https://learn.microsoft.com/azure/architecture/patterns/event-sourcing), [Index Table](https://learn.microsoft.com/azure/architecture/patterns/index-table), [Materialized View](https://learn.microsoft.com/azure/architecture/patterns/materialized-view), [Sharding](https://learn.microsoft.com/azure/architecture/patterns/sharding), [Valet Key](https://learn.microsoft.com/azure/architecture/patterns/valet-key)
- Martin Fowler — [CQRS](https://martinfowler.com/bliki/CQRS.html), [Event Sourcing](https://martinfowler.com/eaaDev/EventSourcing.html)
- Facebook — [Scaling Memcache at Facebook (NSDI '13)](https://www.usenix.org/conference/nsdi13/technical-sessions/presentation/nishtala)
- AWS — [Presigned URLs for S3](https://docs.aws.amazon.com/AmazonS3/latest/userguide/using-presigned-url.html)
- Related: [Design and implementation patterns](01-design-and-implementation-patterns.md) · [Messaging patterns](03-messaging-patterns.md) · [Module index](README.md)
