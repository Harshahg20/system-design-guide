# Caching Strategies: Cache-Aside, Write-Through, Write-Behind, Refresh-Ahead

> **Roadmap node(s):** Cache-Aside · Write-Through · Write-Behind (Write-Back) · Refresh-Ahead (+ Read-Through, Write-Around) · **Level:** Intermediate · **Read time:** ~30 min
> **Prerequisites:** [Caching fundamentals & layers](01-caching-fundamentals-and-layers.md), [Replication](../05-databases/03-replication.md)

## 1. TL;DR
- A **caching strategy** defines *who* reads/writes the cache and the database, and *in what order*. It decides your **consistency, latency and failure behaviour**.
- **Cache-aside (lazy loading):** app checks cache → on miss reads DB → populates cache. On write: update DB, then **invalidate (delete)** the cache key. The default; resilient to cache failure.
- **Read-through:** like cache-aside, but the *cache layer* loads from the DB on a miss (app only talks to the cache).
- **Write-through:** every write goes to cache **and** DB synchronously. Reads are fresh; writes are slower; caches data that may never be read.
- **Write-behind (write-back):** write to cache, ack immediately, **flush to DB asynchronously** in batches. Fastest writes, but **risk of data loss** and complexity.
- **Write-around:** write directly to DB, bypass cache (avoids polluting cache with write-once data); next read misses.
- **Refresh-ahead:** proactively refresh hot entries **before** TTL expiry to avoid miss latency/stampede.
- Choose by **read/write ratio, staleness tolerance, durability needs, and failure model**; most systems use **cache-aside + TTL + delete-on-write**.

## 2. Why this matters in interviews
"You said Redis — how do reads and writes work with the DB?" is a nearly guaranteed follow-up. Interviewers want a named strategy plus its failure modes (race conditions, stale data, lost writes). Shows up in [URL shortener](../13-case-studies/01-url-shortener.md), [news feed](../13-case-studies/10-news-feed-twitter.md), [distributed cache](../13-case-studies/05-distributed-cache.md), [leaderboard](../13-case-studies/28-leaderboard.md), [e-commerce](../13-case-studies/22-ecommerce-amazon.md), [metrics systems](../13-case-studies/26-metrics-logging-monitoring-system.md) (write-behind/batching). The Azure [Cache-Aside pattern](../10-cloud-design-patterns/02-data-management-patterns.md) is a roadmap node.

## 3. Core concepts (from first principles)

### 3.1 The two questions every strategy answers
1. **Read path:** on a cache miss, **who** fetches from the DB — the app (cache-aside) or the cache (read-through)? Is data loaded **lazily** (on demand) or **eagerly** (refresh-ahead/preload)?
2. **Write path:** where does a write land first (DB vs cache), is the second write **synchronous or asynchronous**, and does the cache get **updated, invalidated, or bypassed**?

### 3.2 Summary matrix
| Strategy | Read path | Write path | Consistency | Write latency | Durability risk | Complexity |
|---|---|---|---|---|---|---|
| **Cache-aside** | App: cache → DB → fill | App: DB write, **delete** cache key | Eventual (small stale window) | DB latency | None (DB first) | Low |
| **Read-through** | Cache loads from DB | (combine with a write policy) | Same as aside | — | — | Medium (needs loader support) |
| **Write-through** | Cache (always fresh) | Cache + DB, synchronous | Strong-ish (if both succeed) | Slower (2 writes) | None | Medium |
| **Write-behind** | Cache | Cache now, DB later (async, batched) | Cache ahead of DB | **Fastest** | ⚠️ Loss if cache dies before flush | High |
| **Write-around** | Aside/read-through | DB only | Stale until next miss/TTL | DB latency | None | Low |
| **Refresh-ahead** | Cache (pre-refreshed) | Any | Bounded by refresh interval | — | None | Medium–High |

## 4. How it works

### 4.1 Cache-aside (lazy loading)
```mermaid
sequenceDiagram
  participant App
  participant Cache
  participant DB
  Note over App,DB: READ
  App->>Cache: GET user:42
  alt hit
    Cache-->>App: value
  else miss
    Cache-->>App: nil
    App->>DB: SELECT ... WHERE id=42
    DB-->>App: row
    App->>Cache: SET user:42 (TTL)
  end
  Note over App,DB: WRITE
  App->>DB: UPDATE user 42
  App->>Cache: DEL user:42
```
**Why delete instead of set on write?** (a) Next read repopulates with fresh DB truth; (b) avoids racing writers leaving an older value in the cache; (c) avoids caching values that are never read; (d) a computed/aggregated value is easier to recompute than to patch.

**Known race (stale cache from interleaving)** — even with delete-on-write:
```
T1 (reader): cache miss → reads DB: v1
T2 (writer):                      UPDATE DB → v2 ; DEL cache
T1 (reader):                                          SET cache = v1   ← stale v1 cached until TTL!
```
Probability is low (needs read to be slower than a write+delete) but real at scale. Mitigations: **short TTLs** (bound the damage), **delayed double delete** (delete again ~500 ms–1 s later), **leases/versioned set** (Facebook: miss returns a lease token; a write invalidates the token so a stale `SET` is rejected), CDC-driven invalidation from the DB log (ordered, reliable), or `SET … NX`/version compare using `version` column (store `{version, value}` and only overwrite with higher version).

**Pros:** resilient (cache down → app still works via DB), caches only what's read, simple, works with any cache. **Cons:** first request after miss pays full latency (cold start), stale window, app code does the plumbing, **stampede** on popular key expiry ([file 03](03-eviction-and-invalidation.md)).

### 4.2 Read-through
App calls `cache.get(key)`; on miss the **cache provider** (via a configured loader) fetches from DB, stores and returns. Same semantics as cache-aside but the logic lives in the cache layer/library — e.g. Guava/Caffeine `LoadingCache`, AWS DAX for DynamoDB, NCache/Hazelcast/Coherence loaders, Spring `@Cacheable`. Benefit: centralised loading logic and **built-in request coalescing** (one loader call per key). Redis/Memcached themselves don't load from your DB; you implement it in a client library or service.

### 4.3 Write-through
```mermaid
sequenceDiagram
  participant App
  participant Cache as Cache layer
  participant DB
  App->>Cache: PUT user:42 = v2
  Cache->>DB: write v2 (synchronous)
  DB-->>Cache: ack
  Cache->>Cache: store v2
  Cache-->>App: ack
```
- Cache and DB stay in sync; reads of recently written data always hit. Typically paired with **read-through** ("read-through + write-through" = cache is the data access layer).
- ❌ Higher write latency (cache + DB), ❌ wasteful if written data isn't read (mitigate with TTL / write-around for cold data), ❌ if the DB write succeeds but cache update fails (or vice-versa) you still need a policy — usually **DB first, then cache; on cache failure, delete the key or let TTL fix it**.
- Examples: DynamoDB DAX (write-through), many ORMs' second-level caches, CPU L1/L2 write-through caches.

### 4.4 Write-behind (write-back)
```mermaid
sequenceDiagram
  participant App
  participant Cache
  participant Q as Dirty queue / buffer
  participant DB
  App->>Cache: PUT counter:7 = 101
  Cache->>Q: mark dirty (coalesce)
  Cache-->>App: ack (immediate)
  loop every N ms or M items
    Q->>DB: batched write (1 round trip for many rows)
  end
```
- **Wins:** very low write latency; **coalescing** (1000 updates to the same key become 1 DB write); batching reduces DB IOPS; absorbs write spikes; can shield a slow DB.
- **Risks:** data loss if the cache node dies before flush (mitigate: persistent queue such as Redis AOF/replicated stream/Kafka, replication of dirty data, flush on shutdown); **read-your-writes at the DB** is violated (other services reading the DB see stale data); ordering between keys; failure handling (retry/poison writes); harder debugging.
- Good for: counters (views, likes), analytics events, telemetry, session "last seen", game state — anywhere loss of a few seconds of updates is acceptable or the buffer is durable.
- Bad for: money, inventory, anything that must be durable at ack time.

### 4.5 Write-around
Writes go straight to the DB; the cache isn't touched (stale entries may linger until TTL/invalidated). Avoids filling the cache with write-once/read-rarely data (logs, bulk imports). First read after a write misses. Often combined with cache-aside (which *is* write-around + invalidate).

### 4.6 Refresh-ahead
```mermaid
sequenceDiagram
  participant C as Client
  participant Cache
  participant DB
  C->>Cache: GET hot-key (age = 72% of TTL)
  Cache-->>C: value (fast)
  Cache->>DB: async refresh (background)
  DB-->>Cache: fresh value, TTL reset
```
- Cache predicts which keys will be needed and refreshes them **before expiry** (e.g., when age > 70–80% of TTL and the key was accessed recently).
- **Pros:** hot keys never see miss latency; prevents expiry stampedes; smooths DB load. **Cons:** wasted refreshes for keys that won't be used again; needs access tracking; accuracy depends on prediction; more moving parts.
- Variants: **stale-while-revalidate** (serve stale, refresh in background — also in HTTP and CDNs), **scheduled preloading** (warm known-hot keys at deploy/cron), probabilistic early expiration (XFetch, [file 03](03-eviction-and-invalidation.md)).

### 4.7 Choosing a combination
```mermaid
flowchart TD
  A["Need very fast writes and can tolerate small loss?"] -- yes --> WB["Write-behind (with durable buffer)"]
  A -- no --> B["Need reads right after writes to be fresh?"]
  B -- "yes, very read-heavy" --> WT["Read-through + Write-through"]
  B -- "yes, simple/default" --> CA["Cache-aside + delete on write (+ short TTL)"]
  B -- no --> C["Mostly-static hot data?"]
  C -- yes --> RA["Cache-aside + refresh-ahead / stale-while-revalidate"]
  C -- no --> WA["Write-around + TTL"]
```

## 5. Real-world examples
- **Facebook (memcache):** cache-aside with **leases** to prevent stale sets and herd; invalidation via a replication stream from MySQL (mcsqueal) — [NSDI '13 paper](https://www.usenix.org/conference/nsdi13/technical-sessions/presentation/nishtala).
- **Netflix EVCache:** cache-aside, with cross-region replication of invalidations ([Netflix tech blog](https://netflixtechblog.com/)).
- **AWS DynamoDB DAX:** read-through + write-through item cache and query cache, drop-in for DynamoDB API.
- **Social counters (likes/views):** write-behind — increments buffered in Redis and flushed to the DB periodically; reconciled later ([federation & denormalization](../05-databases/05-federation-and-denormalization.md)).
- **Hardware:** CPU caches are write-back (write-behind) with dirty bits; storage controllers use battery-backed write-back caches — same trade-off at a different scale.
- **MySQL InnoDB buffer pool:** write-back caching of pages with WAL for durability — an example of **write-behind made safe by a log**.
- **CDNs:** pull CDN is cache-aside at the edge; `stale-while-revalidate` is refresh-ahead-lite.

## 6. Hands-on example

### 6.1 Runnable Python: all four strategies side by side
Counts DB round trips so you can *see* the differences. Save as `strategies.py` and run.
```python
import threading, time

class SlowDB:
    def __init__(self): self.data, self.reads, self.writes = {"a": 1, "b": 2}, 0, 0
    def read(self, k): self.reads += 1; return self.data.get(k)
    def write(self, k, v): self.writes += 1; self.data[k] = v
    def write_batch(self, items):                       # one round trip for many rows
        self.writes += 1; self.data.update(items)

class CacheAside:                                       # app owns the logic
    def __init__(self, db): self.db, self.c = db, {}
    def get(self, k):
        if k in self.c: return self.c[k]
        v = self.db.read(k)
        if v is not None: self.c[k] = v
        return v
    def put(self, k, v): self.db.write(k, v); self.c.pop(k, None)    # invalidate, don't update

class WriteThrough:                                     # cache layer writes synchronously to DB
    def __init__(self, db): self.db, self.c = db, {}
    def get(self, k):
        if k not in self.c: self.c[k] = self.db.read(k)               # read-through on miss
        return self.c[k]
    def put(self, k, v): self.db.write(k, v); self.c[k] = v           # DB first, then cache

class WriteBehind:                                      # ack after cache write; flush async in batches
    def __init__(self, db, flush_every=0.05):
        self.db, self.c, self.dirty, self.lock = db, {}, {}, threading.Lock()
        self.stop = threading.Event()
        self.t = threading.Thread(target=self._flusher, args=(flush_every,), daemon=True); self.t.start()
    def get(self, k): return self.c[k] if k in self.c else self.db.read(k)
    def put(self, k, v):
        with self.lock: self.c[k] = v; self.dirty[k] = v              # coalesces repeated writes to same key
    def _flusher(self, every):
        while not self.stop.wait(every): self.flush()
    def flush(self):
        with self.lock: items, self.dirty = self.dirty, {}
        if items: self.db.write_batch(items)
    def close(self): self.stop.set(); self.t.join(); self.flush()

class RefreshAhead:                                     # refresh hot keys before they expire
    def __init__(self, db, ttl=1.0, refresh_at=0.7):
        self.db, self.ttl, self.ra, self.c, self.pending = db, ttl, refresh_at, {}, set()
    def get(self, k):
        now = time.monotonic(); e = self.c.get(k)
        if e is None or e[1] <= now:                                  # cold/expired: load synchronously
            v = self.db.read(k); self.c[k] = (v, now + self.ttl); return v
        age = self.ttl - (e[1] - now)
        if age >= self.ttl * self.ra and k not in self.pending:       # hot & aging: refresh in background
            self.pending.add(k)
            def bg():
                self.c[k] = (self.db.read(k), time.monotonic() + self.ttl); self.pending.discard(k)
            threading.Thread(target=bg, daemon=True).start()
        return e[0]

if __name__ == "__main__":
    db = SlowDB(); ca = CacheAside(db)
    ca.get("a"); ca.get("a"); ca.get("a")
    print("cache-aside: 3 reads -> DB reads =", db.reads)
    ca.put("a", 10); print("  after write, next get ->", ca.get("a"), "| DB reads =", db.reads)

    db = SlowDB(); wt = WriteThrough(db)
    for i in range(5): wt.put("k", i)
    print("write-through: 5 writes -> DB writes =", db.writes, "| cache value =", wt.get("k"))

    db = SlowDB(); wb = WriteBehind(db)
    for i in range(1000): wb.put(f"k{i % 10}", i)             # 1000 writes to 10 hot keys
    wb.close()
    print("write-behind: 1000 writes -> DB write round trips =", db.writes, "| final k9 =", db.data["k9"])

    db = SlowDB(); ra = RefreshAhead(db, ttl=0.5)
    ra.get("a"); time.sleep(0.4); ra.get("a")                   # past 70% of TTL -> triggers background refresh
    time.sleep(0.1); ra.get("a")
    print("refresh-ahead: DB reads =", db.reads, "(1 initial + 1 background refresh; callers never waited)")
```
Actual output:
```
cache-aside: 3 reads -> DB reads = 1
  after write, next get -> 10 | DB reads = 2
write-through: 5 writes -> DB writes = 5 | cache value = 4
write-behind: 1000 writes -> DB write round trips = 1 | final k9 = 999
refresh-ahead: DB reads = 2 (1 initial + 1 background refresh; callers never waited)
```
(The write-behind count depends on flush timing — typically 1–3 round trips; the point is ≈ 1000 → a handful, and `k9` finishing at 999 shows **coalescing**: only the last write per key hits the DB.)

### 6.2 Cache-aside with Redis (production-shaped sketch)
```python
import json, random, redis
r = redis.Redis(decode_responses=True)

def get_user(uid: int):
    key = f"user:{uid}:v1"                              # version in key → easy mass invalidation
    if (raw := r.get(key)) is not None:
        return None if raw == "__null__" else json.loads(raw)
    row = db.fetch_user(uid)                            # authoritative read
    ttl = 300 + random.randint(0, 60)                   # jitter avoids synchronized expiry
    r.set(key, json.dumps(row) if row else "__null__", ex=ttl if row else 30)   # negative cache short
    return row

def update_user(uid: int, fields: dict):
    db.update_user(uid, fields)                         # 1) DB is the source of truth
    r.delete(f"user:{uid}:v1")                          # 2) invalidate; next read refills
    # optional: schedule a delayed second delete to cover the read/write race
```

### 6.3 Write-behind with Redis Streams (durable buffer)
```python
# producer: ack the user after XADD (durable in Redis AOF/replicas), not after DB commit
r.xadd("wb:counters", {"key": "views:post:9", "delta": 1}, maxlen=1_000_000, approximate=True)

# consumer group worker: batch + aggregate + XACK after the DB commit (at-least-once → idempotent upsert)
msgs = r.xreadgroup("flushers", "w1", {"wb:counters": ">"}, count=500, block=1000)
agg = {}
for _, entries in msgs:
    for _id, f in entries: agg[f["key"]] = agg.get(f["key"], 0) + int(f["delta"])
db.batch_upsert_counters(agg)                           # one round trip
r.xack("wb:counters", "flushers", *[i for _, es in msgs for i, _ in es])
```
Caveat: at-least-once means a crash between DB commit and `XACK` can double-apply deltas → use a dedupe key (batch id) in the same DB transaction ([idempotent operations](../07-asynchronism/04-idempotent-operations.md)).

### 6.4 Numbers: why write-behind pays off
Likes: 20,000 likes/s on trending posts, DB can do ~5,000 row-updates/s. Direct writes → DB melts. Write-behind with 1 s coalescing: if likes concentrate on 2,000 hot posts, DB sees ≤ 2,000 updates/s (10× reduction), plus batching 500 rows/statement → ~4 round trips/s. Cost: ≤ 1 s of lag and a possible loss window = whatever isn't yet in the durable stream.

## 7. Trade-offs & decision guide
| Situation | Recommended strategy |
|---|---|
| General read-heavy app, simplicity | **Cache-aside** + TTL + delete-on-write |
| Many services, want centralised loading + coalescing | **Read-through** (library/DAX/Caffeine) |
| Reads must reflect writes immediately & write rate moderate | **Read-through + write-through** |
| Extreme write rate, counters/telemetry, loss tolerable or durable buffer | **Write-behind** |
| Bulk imports / write-once data | **Write-around** |
| Hot keys with expensive loads, can't afford miss spikes | **Refresh-ahead / stale-while-revalidate** |
| Money, inventory, bookings | DB is truth; cache-aside with **short TTL**, re-check in DB at write; never write-behind |

| | Cache-aside | Write-through | Write-behind |
|---|---|---|---|
| Staleness | Small window after write | ~None | Cache fresher than DB |
| Write latency | DB | Cache + DB | Cache only |
| Cache-failure impact | Degrades to DB | Writes may fail/slow | **Data loss risk** |
| Code complexity | App | Library/cache layer | Highest |

## 8. Common pitfalls & anti-patterns
- ❌ **Update cache on write** under concurrency (two writers can interleave DB and cache writes in different orders → permanently stale value). Prefer **delete**.
- ❌ Writing to cache **before** DB (if the DB write then fails, cache holds phantom data).
- ❌ Write-behind for data that must be durable at ack.
- ❌ No TTL as the safety net against missed invalidations.
- ❌ Forgetting **negative caching** (repeated misses for nonexistent keys hammer DB) — see [penetration](03-eviction-and-invalidation.md).
- ❌ Thundering herd on expiry of hot keys in cache-aside ([stampede fixes](03-eviction-and-invalidation.md)).
- ❌ Dual write (DB + cache + search + queue) inconsistency: use outbox/CDC for the derived stores ([denormalization](../05-databases/05-federation-and-denormalization.md)).
- ❌ Caching DB read **from a lagging replica** then treating it as fresh ([replication lag](../05-databases/03-replication.md)).
- ❌ Assuming write-through gives atomicity across cache and DB — it doesn't (no distributed transaction).
- ⚠️ Serialization-format changes across deploys → unreadable cached values; version your keys/values.

## 9. Interview question bank
| # | Question | Level | Where it shows up | What a strong answer covers |
|---|---|---|---|---|
| 1 | Explain cache-aside. Read and write paths? | Beginner | All | Lazy load, delete-on-write, TTL |
| 2 | Cache-aside vs read-through | Beginner | Roadmap | Who loads; coalescing; library support |
| 3 | Write-through vs write-behind vs write-around | Beginner | Roadmap | Latency, durability, consistency, pollution |
| 4 | Why delete the cache key on write instead of updating it? | Intermediate | Consistency follow-up | Race between writers; recompute from truth |
| 5 | Show a race that leaves stale data in cache-aside | Advanced | Depth | Slow reader sets old value after writer's delete; mitigations |
| 6 | What is refresh-ahead? When is it worth it? | Intermediate | Hot keys | Predictive refresh, SWR, cost of wasted refreshes |
| 7 | Cache goes down — what happens in each strategy? | Intermediate | Resilience | Aside degrades; write-through blocks; write-behind loses |
| 8 | How do you make write-behind durable? | Advanced | Counters | Persistent log/stream, replication, idempotent flush |
| 9 | Design like-counters for 100M users | Advanced | Social | Redis INCR + write-behind + reconcile |
| 10 | How do you keep cache consistent with DB when multiple services write? | Advanced | Microservices | CDC/outbox-driven invalidation, versioning |
| 11 | What is the double-delete technique? | Advanced | Consistency | Delete, write, delete after delay |
| 12 | Facebook leases — what problem do they solve? | Advanced | Depth | Stale set + thundering herd |
| 13 | Read-after-write consistency with caches and replicas | Advanced | Feed/profile | Cache-aside with primary read on miss after write; user-pinning |
| 14 | When would you choose write-around? | Intermediate | Bulk data | Avoid pollution |
| 15 | Which strategy for a leaderboard? | Intermediate | Case study | Sorted set as primary-for-reads, DB async/write-behind |
| 16 | How does a CPU cache relate to these strategies? | Intermediate | Analogy | Write-through vs write-back; dirty bit |
| 17 | How do you pick TTLs? | Intermediate | Practicality | Staleness budget, change frequency, load of misses |

## 10. Worked answers

### Q5: Show how cache-aside can still serve stale data, and fix it.
**Model answer.** Even "DB write, then delete cache" has a window:
```
t0 Reader R: GET cache → miss
t1 Reader R: SELECT → value A   (old)
t2 Writer W: UPDATE → value B ; DEL cache key
t3 Reader R: SET cache = A      ← overwrites the cleared slot with stale A
```
Result: cache says A, DB says B until TTL expires. It requires R's DB read to be slower than W's write+delete — rare per request but it happens with millions of requests, slow replicas, GC pauses or network stalls.
Fixes (use one or combine):
1. **TTL as bound:** choose TTL = max tolerable staleness (e.g., 60 s).
2. **Delayed double delete:** W deletes, waits ~1 s (> typical read latency), deletes again. Cheap, probabilistic.
3. **Leases (Facebook):** a miss returns a lease token; W's delete invalidates outstanding leases; R's `SET` with an invalid token is rejected. Deterministic; needs cache support (memcached extension; Redis can emulate with Lua/`WATCH` or versioned values).
4. **Versioned values:** store `{version, data}`; `SET` only if `version > existing` (Lua script / compare-and-set) → stale write can't overwrite newer.
5. **CDC invalidation:** consume the DB binlog and delete keys from there, **in commit order** (one writer of invalidations), solves multi-writer races (Facebook mcsqueal; Debezium).
6. **Read-from-primary on miss for recently written keys**, or avoid replica lag by reading DB primary when filling the cache.
For critical data (price at checkout) skip the cache for the authoritative read.

**Follow-ups**
- *"What if the DEL itself fails?"* → retry via outbox/queue; TTL is the safety net.
- *"Why not write-through to avoid it?"* → write-through has an analogous writer-writer race unless writes to a key are serialised (e.g., per-key lock or single writer).

### Q9: Design a like counter for a post with 20k likes/s peak using caching strategies.
**Model answer.**
- **Requirement:** display approximate counts fast, never lose a like permanently, dedupe likes per user, DB can't take 20k hot-row updates/s.
- **Write path (write-behind with durable buffer):** `POST /like` → (1) `SADD likes:{post}:users {uid}` or check `likes` table PK for dedupe (Redis set for hot posts; DB unique `(post_id,user_id)` as final authority), (2) if newly added, `INCR post:{id}:likes` in Redis and `XADD` a `like-event` to a Redis Stream/Kafka. Ack the user.
- **Flush:** a consumer batches events per second, upserts the `likes` rows (idempotent via PK) and applies `UPDATE posts SET like_count = like_count + :delta` once per post per batch (coalescing 20k/s → ~#hot-posts updates/s).
- **Read path (cache-aside/read-through):** counters served from Redis; on miss, load from `posts.like_count` (+ pending delta if known).
- **Failure/loss:** Redis persistence (AOF everysec) + replica → loss window ≤ ~1 s; reconcile from the `likes` table nightly or for posts whose counters diverge; stream consumer is at-least-once with idempotent writes.
- **Hot key:** counter on one Redis slot; at 20k ops/s a single Redis shard handles it (100k+ ops/s), if >100k/s use sharded counters `post:{id}:likes:{0..15}` and sum on read ([hot key fixes](03-eviction-and-invalidation.md)).

**Follow-ups**
- *"Exact count needed (e.g., 'first 1000 users get a prize')?"* → atomic conditional DB update or Redis Lua `INCR` with limit; not eventually-consistent counter.
- *"Unlike?"* → symmetrical event (`-1`) with the same dedupe.

### Q7: What happens in each strategy if the cache cluster dies?
**Model answer.**
- **Cache-aside:** reads fall through to the DB; latency ↑ and DB load ↑ by `1/(1−h)` (e.g., 95% hit → 20× load) → risk of cascading failure; mitigate with load shedding, circuit breakers, request coalescing, replicas, rate limiting, gradual warm-up, and a standby/replica cache cluster. Writes still succeed (DB first). Caveat: a cache that was *unreachable but still holding data* misses the invalidations sent during the outage, so it can serve stale entries when it returns — flush it on recovery or keep TTLs short.
- **Read-through/write-through:** if the cache layer is the only data path, writes/reads **fail or must bypass** the cache → needs a bypass/fallback path.
- **Write-behind:** un-flushed dirty data is **lost** unless the buffer is durable; on recovery you may need to reconcile; DB lags behind.
- **Refresh-ahead:** background loader dies silently → entries expire → synchronous misses → same as aside.
Operationally: define explicit degradation modes (serve stale from a local L1, return partial results, disable expensive features), test them with chaos drills ([resiliency patterns](../11-reliability-resiliency-security/02-resiliency-patterns.md)).

**Follow-ups**
- *"Warm-up after restart?"* → replay top-N keys from access logs, snapshot (RDB) restore, ramp traffic, or lazy fill with coalescing.

### Q13: Read-after-write consistency with a cache and replicas — a user updates their profile and refreshes.
**Model answer.** Two staleness sources: the cache and the replica. (1) On update: write to **primary**, then **delete** the cache key. (2) A subsequent read misses and would read a **replica** that may be behind and re-cache the **old** value — worse, it poisons the cache for everyone for the TTL. Fix: after a write, for that user (or key) for a short window (≥ p99 lag, e.g. 5–10 s) route cache-fill reads to the **primary**, or only fill the cache from a replica whose applied LSN ≥ the write's LSN ([replication](../05-databases/03-replication.md)); alternatively write the new value into the cache with a version from the primary. Also `Cache-Control: private, max-age=0` for the profile API so the browser/CDN doesn't serve the old copy. Mark "recently written" in a small Redis key with TTL.

**Follow-ups**
- *"Cost?"* → slight primary load for writers only.

## 11. Interviewer's perspective
- **Probing:** do you understand the race conditions and failure modes behind "just use a cache"?
- 🟢 **Green flags:** names the strategy for reads *and* writes; says "delete, don't update"; states TTL as safety net; knows write-behind durability risk; mentions request coalescing; mentions replicas+cache interplay; chooses per data class.
- 🔴 **Red flags:** updating cache before DB; "write-behind" for payments; no TTL; ignores concurrent writers; treats Redis as the source of truth without persistence discussion.
- **Chain:** "Which strategy?" → "Write path?" → "Race between reader and writer?" → "Cache dies?" → "Hot key expires?" → "Multiple services write the same data?"

## 12. Cheat sheet
- **Cache-aside** = app: `get → miss → DB → set`; write: **DB then DEL**. Default choice.
- **Read-through** = cache loads on miss (coalesced). **Write-through** = sync to DB + cache.
- **Write-behind** = ack from cache, async batched flush; coalesces; **loss risk** → durable buffer.
- **Write-around** = DB only; avoids cache pollution.
- **Refresh-ahead** = refresh hot keys at ~70–80% TTL; ≈ stale-while-revalidate.
- Delete > update on write; **TTL is always the backstop**.
- Race: slow reader can re-cache stale value → leases / versions / double-delete / CDC.
- Never write-behind money/inventory; always re-validate in the DB for correctness-critical writes.
- Cache-aside degrades gracefully when cache dies; write-through/behind don't.

## 13. Further reading
- [Scaling Memcache at Facebook](https://www.usenix.org/conference/nsdi13/technical-sessions/presentation/nishtala) (leases, invalidation)
- [Azure Architecture Center — Cache-Aside pattern](https://learn.microsoft.com/en-us/azure/architecture/patterns/cache-aside)
- [AWS — Database caching strategies using Redis](https://docs.aws.amazon.com/whitepapers/latest/database-caching-strategies-using-redis/caching-patterns.html)
- [System Design Primer — Caching strategies](https://github.com/donnemartin/system-design-primer#cache)
- [Vattani et al., Optimal Probabilistic Cache Stampede Prevention (XFetch)](https://cseweb.ucsd.edu/~avattani/papers/cache_stampede.pdf)
- Next: [Eviction & invalidation](03-eviction-and-invalidation.md) · Index: [README](README.md)
