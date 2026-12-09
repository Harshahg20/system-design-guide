# Cache Eviction, Invalidation & Failure Modes (Stampede, Penetration, Avalanche, Hot Key)

> **Roadmap node(s):** Caching (eviction policies, cache invalidation, thundering herd) · **Level:** Intermediate → Advanced · **Read time:** ~35 min
> **Prerequisites:** [Caching fundamentals & layers](01-caching-fundamentals-and-layers.md), [Caching strategies](02-caching-strategies.md)

## 1. TL;DR
- **Eviction** decides *what to throw out when the cache is full* (LRU, LFU, FIFO, random, TTL-based, W-TinyLFU). **Invalidation** decides *when cached data is no longer valid* (TTL, explicit delete, event/CDC-driven, versioned keys). Different problems, both required.
- **LRU** (evict least recently used) is the default; **LFU** (least frequently used) wins on stable skewed workloads and resists scans; modern caches (Caffeine) use **W-TinyLFU**; Redis uses **approximated** LRU/LFU by sampling.
- "There are only two hard things in computer science: cache invalidation and naming things." Practical answer: **TTL as backstop + delete-on-write + event-driven invalidation for critical keys + versioned keys for bulk invalidation**.
- Four classic **cache failure modes**:
  - **Stampede / thundering herd / dog-pile:** hot key expires → thousands of concurrent misses hit the DB. Fix: **request coalescing (single-flight), mutex/lock, stale-while-revalidate, probabilistic early refresh**.
  - **Penetration:** requests for keys that **don't exist** always miss and hit the DB (attack or bug). Fix: **negative caching, Bloom filter, input validation, rate limiting**.
  - **Avalanche:** **many keys expire together** (or cache dies) → DB overwhelmed. Fix: **TTL jitter**, staggered warm-up, multi-layer caches, replicas, circuit breakers, load shedding.
  - **Hot key:** one key gets disproportionate traffic and melts a single cache node. Fix: **local L1 cache, key replication (`key#0..N`), read from replicas, request coalescing, split counters**.
- Each fix has a cost; know them and quantify.

## 2. Why this matters in interviews
After "we'll add a cache", the next three questions are: *"What if the cache is full?"*, *"How do you keep it fresh?"*, *"What if a popular key expires?"*. These test depth: LRU implementation (a favourite [LLD problem](../../LLD/06-lld-problems/13-lru-cache.md)), invalidation correctness, and failure-mode thinking. They also drive [distributed cache](../13-case-studies/05-distributed-cache.md), [URL shortener](../13-case-studies/01-url-shortener.md), [news feed](../13-case-studies/10-news-feed-twitter.md), [top-K/trending](../13-case-studies/30-top-k-trending.md), and [ticket-booking flash sale](../13-case-studies/19-ticket-booking-bookmyshow.md) discussions.

## 3. Core concepts (from first principles)

### 3.1 Why eviction exists
RAM is finite and the dataset is larger. When full, the cache must remove an entry to admit a new one. A good policy evicts the item **least likely to be used again soon**. The optimal offline policy (**Bélády's MIN**: evict the item whose next use is farthest in the future) needs the future; real policies approximate it using **recency** (LRU) or **frequency** (LFU).

### 3.2 Eviction policies
| Policy | Evicts | Strength | Weakness | Used by |
|---|---|---|---|---|
| **FIFO** | Oldest inserted | Trivial, O(1) | Ignores usage — evicts hot old items | Simple buffers |
| **LRU** | Least recently used | Great for temporal locality, O(1) with hashmap + doubly linked list | **Scan pollution** (one big sequential read flushes the hot set) | Memcached (segmented LRU), Redis `allkeys-lru`, OS page cache variants |
| **LFU** | Least frequently used | Keeps stable hot items, scan-resistant | Old once-hot items linger (needs **aging/decay**); slower to adapt | Redis `allkeys-lfu` (decaying counter) |
| **Random** | Random item | No metadata; surprisingly OK for uniform | Can evict hot items | Redis `allkeys-random` |
| **TTL / expiry-based** | Closest to / past expiry | Time-bounded staleness | Not capacity-aware alone | Redis `volatile-ttl` |
| **MRU** | Most recently used | Good for cyclic scans | Poor otherwise | Special workloads |
| **2Q / ARC / SLRU** | Mix of recency+frequency with ghost lists | Adaptive, scan-resistant | More memory/complexity | ARC (ZFS, IBM), memcached segmented LRU |
| **W-TinyLFU** | Admission filter (frequency sketch) + windowed LRU | Near-optimal hit ratio, small overhead | Complex | Caffeine (Java), Ristretto (Go) |
| **Size-aware (GDSF, cost-aware)** | Large/cheap-to-refetch items | Better byte-hit ratio | Complex | CDNs |

**Redis `maxmemory-policy`:** `noeviction`, `allkeys-lru`, `volatile-lru`, `allkeys-lfu`, `volatile-lfu`, `allkeys-random`, `volatile-random`, `volatile-ttl`. Redis LRU is **approximate**: it samples `maxmemory-samples` (default 5) random keys and evicts the best candidate — a good trade-off vs maintaining a global list ([Redis docs: eviction](https://redis.io/docs/latest/develop/reference/eviction/)). Redis also *expires* keys by TTL via **lazy** expiry (on access) plus **active** expiry (periodic sampling).

### 3.3 Invalidation
Cached data becomes wrong when the source changes. Options (combine them):
| Approach | How | Staleness | Cost / risk |
|---|---|---|---|
| **TTL (time-based)** | Entry expires after N seconds | ≤ TTL | Trivial; always use as backstop. Short TTL → more misses; long → stale |
| **Delete/update on write (explicit)** | Writer deletes key after DB commit | Small window (race, see [file 02](02-caching-strategies.md)) | Requires every writer to know all keys (and derived/aggregate keys) |
| **Event-driven / CDC** | Binlog/WAL → stream → invalidator deletes keys | Seconds, ordered, reliable | Extra infra; consumers must be idempotent ([CDC](../12-distributed-systems-advanced/06-gossip-quorum-crdt-and-cdc.md)) |
| **Versioned keys (namespacing)** | Key includes a version `user:42:v17`; bump version to invalidate | Instant for readers | Old versions linger until TTL/evict; need version store |
| **Tag/surrogate-key purge** | Tag entries (`product:7`); purge by tag (CDNs: Fastly surrogate keys) | Seconds | Needs tag index |
| **Pub/Sub broadcast** | Writer publishes invalidation to all L1 caches | ms | Lost messages → stale until TTL |
| **Write-through / update** | Update cache with new value | None-ish | Writer races; see [file 02](02-caching-strategies.md) |
| **Never invalidate (immutable)** | Content-addressed/fingerprinted keys | None | Only for immutable data |

**Dependency problem:** one DB row may feed many cached values (user page, friends list, search index, aggregates). Track dependencies, or make derived caches **short-TTL**, or recompute from events. This is why most teams accept TTL-bounded staleness for derived data and only precisely invalidate "entity by id" caches.

### 3.4 The four failure modes at a glance
```mermaid
flowchart TD
  subgraph S["Stampede (one hot key expires)"]
    s1["1 hot key expires"] --> s2["10k concurrent misses"] --> s3["10k identical DB queries"]
  end
  subgraph P["Penetration (nonexistent keys)"]
    p1["key never exists"] --> p2["always miss"] --> p3["every request hits DB"]
  end
  subgraph A["Avalanche (mass expiry / cache down)"]
    a1["many keys same TTL<br/>or cache cluster dies"] --> a2["miss storm"] --> a3["DB overload → cascade"]
  end
  subgraph H["Hot key"]
    h1["1 key = 30% of traffic"] --> h2["1 cache node saturated"] --> h3["latency ↑ + timeouts"]
  end
```
| | Trigger | Scope | Core fix |
|---|---|---|---|
| Stampede | A **single hot key** expires/evicted | One key, many requests | Coalesce / lock / early refresh / serve stale |
| Penetration | **Nonexistent** keys | Many distinct keys | Negative cache / Bloom filter / validation |
| Avalanche | **Many keys** expire together or cache outage | Many keys | Jitter / layering / HA / shed load |
| Hot key | Skewed access to one key | One key, one node | L1 / replicate key / split |

## 4. How it works

### 4.1 LRU: hash map + doubly linked list
```mermaid
flowchart LR
  subgraph Map["HashMap: key → node"]
    k1["A"] -.-> n1
    k2["B"] -.-> n2
    k3["C"] -.-> n3
  end
  HEAD["MRU (head)"] --> n3["C"] <--> n2["B"] <--> n1["A"] --> TAIL["LRU (tail) → evict"]
```
- `get`: lookup node in map O(1); unlink and move to head O(1).
- `put`: insert at head O(1); if over capacity remove tail O(1) and delete from map.
- Thread-safety: a single lock (simple), striped locks/segments, or approximate/batched recency updates (Caffeine records accesses in ring buffers and applies them asynchronously to avoid lock contention).

### 4.2 LFU in O(1)
Keep `key → (value, freq)` and `freq → ordered set of keys` plus `minFreq`. On access, move the key from bucket `f` to `f+1`; if bucket `minFreq` becomes empty, `minFreq++`. On eviction, remove the oldest key from bucket `minFreq`. Add **aging** (halve counters periodically or decay by time — Redis uses a logarithmic 8-bit counter with decay) so old-hot keys can be evicted.

### 4.3 Cache stampede mechanics and fixes
```mermaid
sequenceDiagram
  participant R1 as Req 1..N
  participant C as Cache
  participant DB
  Note over C: hot key TTL expires at t0
  R1->>C: GET hot (N concurrent)
  C-->>R1: miss ×N
  R1->>DB: N identical expensive queries ✗
```
**Fix 1 — Request coalescing / single-flight:** within one process, only the first request for a missing key loads; others wait on the same in-flight future (Go `singleflight`, Guava `LoadingCache`, Caffeine `AsyncLoadingCache`, nginx `proxy_cache_lock`). Across processes it reduces N×servers to 1×servers.

**Fix 2 — Distributed lock / mutex per key:** `SET lock:key token NX PX 5000`; winner loads and fills; losers **wait briefly and re-check the cache** (or serve stale). Always set a lock TTL, release only if you still own it (compare token), and have a fallback if the lock holder dies ([Redis locks](04-redis-and-distributed-caching.md#43-distributed-lock-caveats)).

**Fix 3 — Stale-while-revalidate / logical expiry:** store `(value, soft_expiry)` with a much longer physical TTL; after soft expiry, serve the stale value and let **one** worker refresh in the background.

**Fix 4 — Probabilistic early refresh (XFetch):** each reader, as TTL nears, refreshes with probability that rises as expiry approaches: refresh if `now − δ·β·ln(rand()) ≥ expiry`, where δ = recompute time. No locks, no coordination, spreads refreshes ([paper](https://cseweb.ucsd.edu/~avattani/papers/cache_stampede.pdf)).

**Fix 5 — Refresh-ahead / pre-warming** of known-hot keys ([strategies](02-caching-strategies.md)); **never let hot keys expire** (background job refreshes them).

**Fix 6 — Backpressure at the DB:** limit concurrent loads per key/table, queue, fail fast with stale or default value, [circuit breaker](../11-reliability-resiliency-security/02-resiliency-patterns.md).

### 4.4 Cache penetration (nonexistent keys) fixes
1. **Negative caching:** cache "not found" (`__NULL__`) with a *short* TTL (30–60 s). Cheap, handles repeated misses for the same key; does not stop attackers cycling random IDs.
2. **Bloom filter** in front: contains all valid keys; if `might_contain(key)` is false → **definitely doesn't exist**, reject without touching cache/DB. False positives only cost an extra DB lookup. Must be updated when keys are created (add-only; use counting/cuckoo filters or periodic rebuild for deletes) — see [probabilistic data structures](../12-distributed-systems-advanced/04-probabilistic-data-structures.md). Sizing: ~9.6 bits/element for 1% FP, ~14.4 bits/element for 0.1% (optimal k = 7 and 10); 100M keys ≈ 120 MB at 1% FP.
3. **Validate inputs** (ID format/range, auth) before cache/DB.
4. **Rate limit / WAF** abusive clients ([rate limiter](../13-case-studies/03-rate-limiter.md)).
5. For ID-based keys: monotonic IDs allow `id <= max_id` range check.

### 4.5 Cache avalanche fixes
1. **TTL jitter:** `ttl = base × (1 + rand(−10%, +10%))` so keys loaded at the same moment don't die at the same moment.
2. **Never bulk-load with identical TTL**; stagger pre-warming.
3. **Multi-level cache:** L1 in-process (30 s) shields Redis; CDN shields origin.
4. **High availability for the cache:** replicas + automatic failover (Redis Sentinel/Cluster), multi-AZ; consistent hashing so one node loss only remaps ~1/N keys ([sharding](../05-databases/04-sharding-and-partitioning.md)).
5. **Degradation:** circuit breaker, **load shedding**, return stale/default data, queue DB reads, per-tenant concurrency limits ([back pressure](../07-asynchronism/03-back-pressure.md)).
6. **Warm-up** before shifting traffic to a new cache cluster; gradual ramp.
7. DB capacity plan for **miss storm** = `QPS × (1 − h_cold)`; if infeasible, rely on stale-serving + coalescing.

### 4.6 Hot key fixes
1. **L1 local cache** (Caffeine) with 1–5 s TTL on every app server: a hot key then costs ≈ (#servers / TTL) requests/s to Redis, not 100k/s.
2. **Replicate the key:** store `hot:key#0 … hot:key#N-1`, read a random replica (`#rand(N)`), invalidate all N on write. Spreads load over N nodes/slots.
3. **Read from replicas** of the shard (Redis replica reads) with eventual consistency.
4. **Detect hot keys automatically:** Redis `--hotkeys` (with LFU policy), `MONITOR` sampling (not in prod), proxy-level counters (Twemproxy/Envoy), client-side counters + top-K sketches (Count-Min Sketch, [probabilistic DS](../12-distributed-systems-advanced/04-probabilistic-data-structures.md)).
5. **Hot counters / writes:** split into sub-counters ([sharding §4.6](../05-databases/04-sharding-and-partitioning.md)), batch increments locally.
6. **Request coalescing + SWR** so that a hot key's miss costs 1 load.
7. **CDN/edge** for read-hot public content (video, thumbnails).

## 5. Real-world examples
- **Facebook:** *leases* in memcached to stop thundering herds and stale sets; regional pools for hot keys; replication of very hot keys across servers ([NSDI '13](https://www.usenix.org/conference/nsdi13/technical-sessions/presentation/nishtala)).
- **Caffeine (Java)** adopted W-TinyLFU — in the authors' benchmarks it matches or beats LRU/ARC across traces ([TinyLFU paper](https://arxiv.org/abs/1512.00727)).
- **Redis** LRU approximation & LFU with Morris counter ([docs](https://redis.io/docs/latest/develop/reference/eviction/)).
- **Cloudflare / Nginx / Varnish** request collapsing (cache lock) to protect origin on viral content; **stale-while-revalidate/stale-if-error** in HTTP.
- **Twitter/Instagram:** hot celebrity keys handled via multi-replica caching and local caches; public engineering talks discuss "hot key" mitigation (search for "Twitter hot keys cache" talks).
- **Cloud incident post-mortems:** many outages begin with a cache failure/empty cache → DB overload → cascading failure (the "cold cache" incident class); search AWS/GitHub post-mortems.

## 6. Hands-on example

### 6.1 Runnable Python: LRU and LFU, with hit-ratio comparison under a scan
```python
from collections import OrderedDict, defaultdict

class LRUCache:
    """O(1) get/put using OrderedDict (hash map + doubly linked list)."""
    def __init__(self, capacity):
        self.cap, self.d = capacity, OrderedDict()
        self.hits = self.misses = 0
    def get(self, k):
        if k not in self.d: self.misses += 1; return None
        self.d.move_to_end(k); self.hits += 1          # mark most-recently-used
        return self.d[k]
    def put(self, k, v):
        self.d[k] = v; self.d.move_to_end(k)
        if len(self.d) > self.cap: self.d.popitem(last=False)   # evict least-recently-used

class LFUCache:
    """O(1) LFU: key->(value,freq), freq->OrderedDict of keys (LRU order among equal freq)."""
    def __init__(self, capacity):
        self.cap, self.kv, self.freqs, self.minf = capacity, {}, defaultdict(OrderedDict), 0
        self.hits = self.misses = 0
    def _touch(self, k):
        v, f = self.kv[k]
        del self.freqs[f][k]
        if not self.freqs[f] and self.minf == f: self.minf += 1
        self.kv[k] = (v, f + 1); self.freqs[f + 1][k] = None
    def get(self, k):
        if k not in self.kv: self.misses += 1; return None
        self._touch(k); self.hits += 1
        return self.kv[k][0]
    def put(self, k, v):
        if self.cap == 0: return
        if k in self.kv:
            self.kv[k] = (v, self.kv[k][1]); self._touch(k); return
        if len(self.kv) >= self.cap:
            old, _ = self.freqs[self.minf].popitem(last=False)   # least freq, then least recent
            del self.kv[old]
        self.kv[k] = (v, 1); self.freqs[1][k] = None; self.minf = 1

if __name__ == "__main__":
    import random
    random.seed(7)
    keys = list(range(1000))
    weights = [1 / (i + 1) for i in keys]                 # Zipf-like popularity
    trace = random.choices(keys, weights, k=20000)
    trace[10000:10000] = range(2000, 2500)                # one-time sequential scan (cache pollution)
    for name, c in (("LRU", LRUCache(100)), ("LFU", LFUCache(100))):
        for k in trace:
            if c.get(k) is None: c.put(k, k)
        total = c.hits + c.misses
        print(f"{name}: hit ratio {c.hits/total:.1%}  (capacity 100, {total} requests)")
```
Actual output:
```
LRU: hit ratio 56.2%  (capacity 100, 20500 requests)
LFU: hit ratio 63.3%  (capacity 100, 20500 requests)
```
**Reading it:** with stable Zipf popularity plus a 500-key scan, LRU lets the scan flush its hot set (then re-learn), while LFU keeps frequently used keys → ~7 points higher. On *shifting* popularity the result flips (LFU clings to stale favourites unless aged). Real caches use hybrids (W-TinyLFU/ARC). (In an interview, code just the LRU — it's the standard LLD question: [LRU cache LLD](../../LLD/06-lld-problems/13-lru-cache.md); add a lock for thread safety.)

### 6.2 Runnable Python: stampede, penetration and avalanche protections
Implements TTL jitter, single-flight request coalescing, negative caching and a Bloom filter around a slow "DB".
```python
import threading, time, random, hashlib

class Bloom:
    def __init__(self, m=1 << 16, k=4):
        self.m, self.k, self.bits = m, k, bytearray(m // 8)
    def _idx(self, item):
        d = hashlib.sha256(item.encode()).digest()
        return [int.from_bytes(d[i*4:(i+1)*4], "big") % self.m for i in range(self.k)]
    def add(self, item):
        for i in self._idx(item): self.bits[i >> 3] |= 1 << (i & 7)
    def might_contain(self, item):
        return all(self.bits[i >> 3] & (1 << (i & 7)) for i in self._idx(item))

class Database:
    def __init__(self, rows, latency=0.05):
        self.rows, self.latency, self.queries = rows, latency, 0
        self._lock = threading.Lock()
    def get(self, key):
        with self._lock: self.queries += 1
        time.sleep(self.latency)                       # simulate slow query
        return self.rows.get(key)

class TTLCache:
    def __init__(self): self.d, self.lock = {}, threading.Lock()
    def get(self, k):
        with self.lock:
            v = self.d.get(k)
            if v and v[1] > time.monotonic(): return v[0], True
            return None, False
    def set(self, k, v, ttl):
        with self.lock: self.d[k] = (v, time.monotonic() + ttl)

NEG = "__NULL__"                                        # negative-cache sentinel

class CacheAside:
    def __init__(self, db, cache, ttl=60, jitter=0.1, bloom=None, neg_ttl=5):
        self.db, self.cache, self.ttl, self.jitter, self.bloom, self.neg_ttl = db, cache, ttl, jitter, bloom, neg_ttl
        self.inflight, self.inflight_lock = {}, threading.Lock()
    def _ttl(self): return self.ttl * (1 + random.uniform(-self.jitter, self.jitter))   # avalanche guard
    def get(self, key):
        if self.bloom and not self.bloom.might_contain(key): return None          # penetration guard
        v, hit = self.cache.get(key)
        if hit: return None if v == NEG else v
        return self._load_single_flight(key)
    def _load_single_flight(self, key):                 # stampede guard
        with self.inflight_lock:
            ev = self.inflight.get(key)
            leader = ev is None
            if leader: ev = self.inflight[key] = threading.Event()
        if not leader:                                  # followers wait for the leader's result
            ev.wait()
            v, hit = self.cache.get(key)
            return None if (not hit or v == NEG) else v
        try:
            val = self.db.get(key)
            if val is None: self.cache.set(key, NEG, self.neg_ttl)                 # negative caching
            else:           self.cache.set(key, val, self._ttl())
            return val
        finally:
            with self.inflight_lock: del self.inflight[key]
            ev.set()
    def update(self, key, value):                       # write path: DB first, then invalidate (delete)
        self.db.rows[key] = value
        self.cache.d.pop(key, None)

def stampede(coalesce):
    db = Database({"hot": "v"}); cache = TTLCache()
    app = CacheAside(db, cache)
    if not coalesce:
        app._load_single_flight = lambda k: (lambda v: (cache.set(k, v, 60), v)[1])(db.get(k))
    ts = [threading.Thread(target=app.get, args=("hot",)) for _ in range(200)]
    [t.start() for t in ts]; [t.join() for t in ts]
    return db.queries

if __name__ == "__main__":
    print("200 concurrent requests for one cold hot-key:")
    print("  without coalescing -> DB queries:", stampede(False))
    print("  with single-flight -> DB queries:", stampede(True))

    valid = {f"user:{i}": i for i in range(1000)}
    bf = Bloom(); [bf.add(k) for k in valid]
    db1 = Database(valid, latency=0); a1 = CacheAside(db1, TTLCache(), neg_ttl=0)       # no protection
    db2 = Database(valid, latency=0); a2 = CacheAside(db2, TTLCache(), bloom=bf)        # bloom filter
    for i in range(10000):
        k = f"user:{10_000 + i}"                         # keys that do not exist
        a1.get(k); a2.get(k)
    print("penetration (10k nonexistent keys): DB queries no-protection =", db1.queries, "| bloom =", db2.queries)
    fp = sum(bf.might_contain(f"user:{10_000+i}") for i in range(10000))
    print(f"  bloom false positives: {fp}/10000")

    ttls = [60 * (1 + random.uniform(-0.1, 0.1)) for _ in range(1000)]
    print(f"TTL with ±10% jitter spreads expiry over ~{max(ttls)-min(ttls):.0f}s instead of 0s")
```
Actual output (jitter spread varies run to run):
```
200 concurrent requests for one cold hot-key:
  without coalescing -> DB queries: 200
  with single-flight -> DB queries: 1
penetration (10k nonexistent keys): DB queries no-protection = 10000 | bloom = 0
  bloom false positives: 0/10000
TTL with ±10% jitter spreads expiry over ~12s instead of 0s
```
Notes: (1) 200 → 1 DB query is the whole point of coalescing; (2) the no-protection case with `neg_ttl=0` models an attacker who keeps changing IDs; with default negative caching the *same* missing key would be cached, but *distinct* random keys still reach the DB — hence the Bloom filter; (3) the filter here is 8 KiB with 4 hashes for 1,000 keys → FP rate ≈ 0 in this run (theory: (1 − e^(−kn/m))^k ≈ (1−e^(−0.061))^4 ≈ 1.3e-5). Real systems size it for the expected key count.

### 6.3 Stampede protection with Redis (lock + stale value)
```python
import json, time, random, redis
r = redis.Redis(decode_responses=True)

def get_with_stale(key, loader, soft_ttl=60, hard_ttl=600):
    raw = r.get(key)
    if raw:
        obj = json.loads(raw)
        if obj["soft_exp"] > time.time():
            return obj["v"]                                       # fresh
        # stale: one caller refreshes, everyone else serves stale
        if r.set(f"lock:{key}", "1", nx=True, px=10_000):
            try:
                _store(key, loader(), soft_ttl, hard_ttl)
            finally:
                r.delete(f"lock:{key}")                           # (simplified: use token compare in prod)
        return obj["v"]
    # cold miss: take lock or wait briefly for the winner
    if r.set(f"lock:{key}", "1", nx=True, px=10_000):
        try:
            v = loader(); _store(key, v, soft_ttl, hard_ttl); return v
        finally:
            r.delete(f"lock:{key}")
    for _ in range(20):                                           # wait ≤ 1s polling
        time.sleep(0.05)
        if (raw := r.get(key)): return json.loads(raw)["v"]
    return loader()                                               # fall back (bounded by DB concurrency limit)

def _store(key, v, soft, hard):
    jitter = random.uniform(0.9, 1.1)
    r.set(key, json.dumps({"v": v, "soft_exp": time.time() + soft * jitter}), ex=hard)
```

### 6.4 Hot-key replication sketch
```python
N = 8
def read_hot(key):   return r.get(f"{key}#{random.randrange(N)}") or reload_all(key)
def write_hot(key, v):
    pipe = r.pipeline()
    for i in range(N): pipe.set(f"{key}#{i}", v, ex=30)           # N copies on N slots/nodes
    pipe.execute()
def invalidate_hot(key): r.delete(*[f"{key}#{i}" for i in range(N)])
```
Math: hot key at 200k reads/s with one Redis node handling ~100k ops/s → N ≥ 2; use N = 8 for headroom (≈ 25k/s each). With L1 caches of 2 s TTL across 200 app servers, Redis sees at most 200/2 = **100 req/s** for that key.

### 6.5 Numbers: miss storm sizing
50,000 req/s, 98% hit ratio → DB sees 1,000 req/s. If the cache restarts empty: 50,000 req/s hit a DB sized for ~2,000 → 25× overload. Mitigations in numbers: coalescing cuts duplicate loads (say top-1% of keys cause 50% of traffic → huge reduction); admission control capping DB concurrency at 2,000 means ~96% of cold-start requests wait/fail fast → serve stale/L1/degraded content; warm-up replays the top 100k keys (~minutes) before taking traffic.

## 7. Trade-offs & decision guide
| Concern | Option | Pros | Cons |
|---|---|---|---|
| Eviction | LRU | Simple, good default | Scan pollution |
| | LFU | Stable skew, scan-resistant | Needs aging, slow adaptation |
| | W-TinyLFU/ARC | Best hit ratio | Complexity (use a library) |
| Invalidation | TTL only | Trivial | Stale up to TTL |
| | Delete-on-write + TTL | Fresh, simple | Race windows; needs key knowledge |
| | CDC-driven | Reliable, decoupled | Infra |
| Stampede | Single-flight | Cheap, local | Per-process only |
| | Distributed lock | Global dedupe | Lock failures, latency, complexity |
| | SWR / logical expiry | Zero-latency refresh | Serves stale |
| | XFetch | No coordination | Probabilistic, extra recompute |
| Penetration | Negative cache | Easy | Doesn't stop random keys, memory |
| | Bloom filter | Blocks random keys | Needs maintenance, FP |
| Avalanche | Jitter | Trivial | Doesn't help cache-down case |
| | Multi-layer/HA | Robust | Cost, consistency |
| Hot key | L1 cache | Huge reduction | Staleness across servers |
| | Key replication | Spreads load | Invalidate N copies |

## 8. Common pitfalls & anti-patterns
- ❌ Fixed TTL for all keys populated in a bulk job (avalanche).
- ❌ Lock without TTL, or releasing someone else's lock (no token compare).
- ❌ All waiters retrying immediately in a tight loop (retry storm — add jitter/backoff, see [performance antipatterns](../08-performance-antipatterns/02-compute-and-resource-antipatterns.md)).
- ❌ Caching negatives with long TTL (new record created but cache says "not found").
- ❌ Bloom filter never updated for new keys → valid new records rejected (false negatives = correctness bug).
- ❌ Relying on LRU for scan-heavy workloads.
- ❌ Evicting while a fill is in progress → thrash; undersized cache with constant eviction ("cache thrashing") — watch `evicted_keys` and hit ratio together.
- ❌ Invalidate-by-pattern (`KEYS user:*`/`SCAN` + delete) on a big keyspace in production → blocks Redis.
- ❌ Assuming one hot-key mitigation covers writes (replication helps reads; writes need split counters/batching).
- ⚠️ Treating `maxmemory-policy noeviction` as safe: writes start failing with OOM errors when full.
- ⚠️ Using `volatile-*` policies when most keys have no TTL → nothing evictable.

## 9. Interview question bank
| # | Question | Level | Where it shows up | What a strong answer covers |
|---|---|---|---|---|
| 1 | Implement an LRU cache | Beginner | Coding/LLD | HashMap + DLL; O(1); thread safety |
| 2 | LRU vs LFU — when each? | Intermediate | Cache design | Recency vs frequency, scans, aging |
| 3 | What eviction policies does Redis have? | Intermediate | Redis | allkeys/volatile × lru/lfu/random/ttl, approximation |
| 4 | How do you invalidate a cache? | Beginner | All caches | TTL, delete-on-write, CDC, versioning |
| 5 | Why is cache invalidation hard? | Intermediate | Depth | Races, derived data, multi-writers, distributed copies |
| 6 | What is a cache stampede? Fixes? | Intermediate | Hot keys | Coalescing, lock, SWR, XFetch, jitter |
| 7 | What is cache penetration? Fixes? | Intermediate | Security/abuse | Negative cache, Bloom filter, validation |
| 8 | What is cache avalanche? Fixes? | Intermediate | Reliability | Jitter, HA, layering, degradation |
| 9 | Hot key in Redis at 200k QPS — what do you do? | Advanced | Scale | L1, replicate key, split, detect |
| 10 | How does a Bloom filter prevent penetration? Costs? | Intermediate | Depth | Membership, FP rate, sizing, maintenance |
| 11 | Design a distributed lock for cache refresh — pitfalls? | Advanced | Depth | TTL, token, clock, fencing, fallback |
| 12 | Cold start after deploy/failover | Advanced | Ops | Warm-up, ramp, coalescing, admission control |
| 13 | Cache returns stale data after a write — debug | Advanced | Debugging | Race, replica lag, multi-layer TTLs, missing invalidation path |
| 14 | How would you evict by size/cost, not count? | Advanced | CDN | Weighted LRU/GDSF, byte-hit ratio |
| 15 | Why does Redis use approximate LRU? | Advanced | Redis depth | Memory/CPU cost of exact list; sampling |
| 16 | TTL jitter — how much and why? | Beginner | Avalanche | ±10–20%; desynchronise |
| 17 | How do you invalidate derived/aggregate caches? | Advanced | Feed/e-commerce | Dependency tracking, short TTL, event-driven recompute |
| 18 | LRU is scan-vulnerable — how do you fix it? | Advanced | Depth | SLRU/2Q/ARC/TinyLFU admission |

## 10. Worked answers

### Q6: Explain cache stampede and design the fix for a home-page query that takes 800 ms and is hit 5,000×/s.
**Model answer.**
- **Problem:** when the key's TTL elapses, during the 800 ms rebuild ≈ 5,000 × 0.8 = **4,000 requests** each miss and launch the 800 ms query → DB load spike (4,000 concurrent heavy queries), latency balloons, possibly a cascade.
- **Layered solution:**
  1. **Never serve the cold path to users:** logical (soft) TTL of 60 s with hard TTL 10 min; after soft expiry **serve stale** and refresh once.
  2. **Single-flight per process** + **Redis lock `SET NX PX`** across processes so exactly one rebuild runs cluster-wide (others serve stale or wait ≤ 1 s).
  3. **Background refresher** (cron/worker) proactively refreshes this known-hot key every 45 s, so users practically never trigger it (refresh-ahead).
  4. **Jitter** TTLs and **bound DB concurrency** (semaphore/bulkhead).
  5. If the rebuild fails, **keep serving stale** and alert (stale-if-error).
- **Result:** DB sees 1 query per refresh interval (e.g., 1 per 45 s) instead of thousands; p99 unchanged during expiry.
- **Trade-offs:** staleness up to ~60 s (+ refresh); lock complexity; extra background job — acceptable for a home page.

**Follow-ups**
- *"What if the lock holder crashes?"* → lock TTL 10 s releases; others take over; token compare on release.
- *"No locks allowed?"* → XFetch probabilistic early recompute; or per-process single-flight plus SWR (still ≤ #servers loads).

### Q9: One key gets 200k reads/s (a viral post). Redis node saturates at ~100k ops/s. Fix.
**Model answer.**
1. **L1 in-process cache** with 1–2 s TTL (plus 20% jitter) in every app server: with 200 servers, Redis sees ≤ 100–200 req/s for that key. Biggest win; staleness ≤ 2 s acceptable for post content/counters.
2. If L1 isn't enough (very many servers or large value): **key replication** `post:9#0..7`, random read, delete all on write → ~25k/s per replica key, which land on different slots/nodes (Redis Cluster hashes `post:9#0` and `post:9#1` to different slots).
3. **Read replicas** for the shard (`READONLY` in Cluster) for eventual consistency.
4. **Coalesce misses** so replication/refresh doesn't create a stampede.
5. **Detect automatically:** top-K via a Count-Min sketch / Redis `--hotkeys` under LFU; promote keys to "hot" mode dynamically (don't pay replication cost for everything).
6. **CDN** if the data is public (`/post/9` JSON with `s-maxage=5`) — moves load off the app entirely.
7. If the hot thing is a **write** (likes), split the counter and batch ([caching strategies](02-caching-strategies.md#10-worked-answers)).
Validate: load test the single key; monitor per-node ops/s and CPU; alert on node imbalance.

**Follow-ups**
- *"Consistency after update?"* → publish invalidation on a pub/sub channel; L1 drops entries; TTL bounds loss.
- *"Is consistent hashing helping here?"* → no — it distributes keys, not the load of one key.

### Q10/7: Attackers request random non-existent IDs at 50k/s; the cache is useless and the DB is dying. Fix.
**Model answer.** This is **cache penetration**. Layers of defence, cheapest first:
1. **Edge protections:** WAF/rate limit per IP/token, bot detection; reject malformed IDs (format/length/checksum — e.g., IDs signed with an HMAC suffix make forged IDs rejectable without any lookup).
2. **Bloom filter** (or cuckoo filter) of all valid IDs loaded at startup and updated by the create path/CDC: 100M IDs at 1% FP = ~120 MB. A "definitely not present" answer short-circuits before cache and DB. FP (1%) lets ~500 req/s through → negative cache absorbs repeats.
3. **Negative caching** with short TTL (30–60 s) so repeated lookups of the same false-positive ID don't reach the DB.
4. **DB protection:** per-table concurrency limit, timeouts, circuit breaker; serve 404 fast.
5. **Observability:** alert on miss ratio spikes and 404 rate; log sample of offending IDs.
Caveats: Bloom filter must never produce false negatives — add new IDs *before* making them visible; deletions leave stale positives (harmless). Rebuild periodically (nightly) or use counting/cuckoo filters.

**Follow-ups**
- *"Why not cache 404s only?"* → attacker uses unique IDs; cache grows with junk and still misses each time.
- *"Where does the Bloom filter live?"* → in-process per app server (fast; memory per server) or RedisBloom module (shared; extra hop).

### Q5: Why is cache invalidation hard? Give a design that's "correct enough" for an e-commerce product page.
**Model answer.** Hard because: (a) the DB write and cache delete are two non-atomic steps (failure/race between them); (b) readers can re-populate stale values (see [file 02](02-caching-strategies.md) race); (c) one change affects many derived caches (product page, category listing, search index, recommendations); (d) many copies (CDN, L1 per server, browser) can't all be reached atomically; (e) multiple writers/services.
Design:
- **Source of truth** = DB. Product update → same transaction writes an **outbox** event → Kafka `product-updated(id, version)`.
- **Invalidators** consume events and (1) `DEL product:{id}` in Redis, (2) publish L1 invalidation, (3) CDN **surrogate-key purge** `product-{id}`, (4) update the search index. Idempotent, retried, ordered per product id.
- **Safety nets:** TTLs (Redis 5 min, L1 5 s, CDN 60 s with SWR), versioned values to reject stale sets, periodic reconciliation.
- **Staleness SLO:** p99 ≤ 5 s for price/stock display; the **checkout path always reads the DB**.
- **Derived caches** (category lists): short TTL (30–60 s) instead of dependency tracking.

**Follow-ups**
- *"What if the event is lost?"* → TTL bounds; reconciliation job compares `updated_at` windows.
- *"Ordering?"* → partition by product id; consumer compares event version to cached version.

## 11. Interviewer's perspective
- **Probing:** failure-mode thinking, concreteness of mitigations, awareness of costs and races.
- 🟢 **Green flags:** distinguishes stampede/penetration/avalanche/hot key precisely; gives **two or more** fixes each with trade-offs; uses numbers (concurrent misses = QPS × rebuild time); mentions TTL jitter, single-flight, SWR, Bloom filter, L1; says "TTL is the backstop"; knows LRU code and its weakness (scans).
- 🔴 **Red flags:** conflates stampede with penetration; "just use a bigger cache"; locks with no expiry; infinite TTL; invalidation by wildcard delete in prod; no plan for cold start.
- **Chain:** "Cache full?" → "LRU or LFU?" → "Popular key expires?" → "Attackers hit missing IDs?" → "Redis node dies?" → "One key is 30% of traffic?" → "How do you warm a new cluster?"

## 12. Cheat sheet
- **LRU** = hashmap + DLL, O(1); weak to scans. **LFU** = freq buckets, O(1); needs aging. Production = W-TinyLFU/ARC.
- Redis eviction = **sampled** LRU/LFU; `noeviction` makes writes fail when full.
- Invalidation = **TTL backstop + delete-on-write + CDC/event + versioned keys**.
- **Stampede**: single-flight, lock, SWR/logical expiry, XFetch, background refresh.
- **Penetration**: negative cache, **Bloom filter**, validation, rate limit.
- **Avalanche**: **TTL jitter**, multi-layer, HA, load shedding, warm-up.
- **Hot key**: **L1**, replicate `key#i`, replica reads, split counters, detect with top-K.
- Concurrent misses ≈ `QPS × rebuild_time`.
- Bloom: ~10 bits/key for 1% FP; **no false negatives allowed** in your design.

## 13. Further reading
- [Redis — Key eviction](https://redis.io/docs/latest/develop/reference/eviction/)
- [TinyLFU: A Highly Efficient Cache Admission Policy](https://arxiv.org/abs/1512.00727) · [Caffeine design wiki](https://github.com/ben-manes/caffeine/wiki/Design)
- [Optimal Probabilistic Cache Stampede Prevention (XFetch)](https://cseweb.ucsd.edu/~avattani/papers/cache_stampede.pdf)
- [Scaling Memcache at Facebook](https://www.usenix.org/conference/nsdi13/technical-sessions/presentation/nishtala)
- [ARC: A Self-Tuning, Low Overhead Replacement Cache](https://www.usenix.org/conference/fast-03/arc-self-tuning-low-overhead-replacement-cache)
- [Bloom, Space/time trade-offs in hash coding with allowable errors (1970)](https://dl.acm.org/doi/10.1145/362686.362692)
- Next: [Redis & distributed caching](04-redis-and-distributed-caching.md) · Index: [README](README.md)
