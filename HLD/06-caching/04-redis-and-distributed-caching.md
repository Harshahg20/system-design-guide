# Redis, Memcached & Distributed Caching

> **Roadmap node(s):** Application Caching (distributed cache: Redis, Memcached) · **Level:** Intermediate → Advanced · **Read time:** ~40 min
> **Prerequisites:** [Caching strategies](02-caching-strategies.md), [Eviction & invalidation](03-eviction-and-invalidation.md), [Sharding & consistent hashing](../05-databases/04-sharding-and-partitioning.md)

## 1. TL;DR
- **Redis** is an in-memory **data-structure server** (strings, hashes, lists, sets, **sorted sets**, streams, bitmaps, HyperLogLog, geo) with a **single-threaded command execution** model, optional persistence (RDB snapshots / AOF log), replication, Sentinel (HA) and **Cluster** (sharding). **Memcached** is a simpler, multi-threaded, pure key-value cache with no persistence or rich types.
- A distributed cache **partitions keys across nodes**: client-side **consistent hashing** (memcached/ketama), proxy (Twemproxy/Envoy/mcrouter), or **server-side hash slots** (Redis Cluster: `CRC16(key) mod 16384`, slots assigned to masters).
- Killer Redis use cases: **cache**, **session store**, **leaderboards (sorted sets)**, **rate limiting (INCR/Lua/sorted set)**, **queues/streams**, **pub/sub**, **counters/unique counts (HyperLogLog)**, **geo lookups**, **distributed locks** (with caveats!).
- **Persistence ≠ durability by default:** RDB loses minutes; AOF `everysec` loses ~1 s; replication is **asynchronous** — acknowledged writes can be lost on failover. Treat Redis as a cache/derived store unless you design around it.
- **Distributed locks with Redis are advisory and unsafe for correctness** without **fencing tokens**; fine for efficiency (avoid duplicate work), not for protecting money. Redlock is controversial.
- Capacity: one Redis node ≈ **100k+ ops/s** (simple commands, pipelined much more) at ~sub-ms latency; limited by **RAM** (and single-core per shard); scale out with Cluster, not bigger boxes.

## 2. Why this matters in interviews
Redis is the default answer to "what cache/store do you use?" — so you must know *why*, how it scales, what it guarantees, and where it fails. It appears in [distributed cache](../13-case-studies/05-distributed-cache.md), [rate limiter](../13-case-studies/03-rate-limiter.md), [leaderboard](../13-case-studies/28-leaderboard.md), [URL shortener](../13-case-studies/01-url-shortener.md), [news feed](../13-case-studies/10-news-feed-twitter.md), [notification system](../13-case-studies/09-notification-system.md), [distributed lock service](../13-case-studies/25-distributed-lock-service.md), [top-K](../13-case-studies/30-top-k-trending.md), [ride sharing (geo)](../13-case-studies/14-ride-sharing-uber.md).

## 3. Core concepts (from first principles)

### 3.1 Why in-memory + single-threaded is fast
- RAM access (~100 ns) vs SSD (~100 µs) vs network RTT (~0.5 ms): a Redis call is dominated by the **network**, not the command. So pipelining/batching matters more than micro-optimisation.
- Commands are executed **one at a time on a single thread** (I/O threads exist since Redis 6 for socket reads/writes, but command execution remains serial). Consequences: every command is **atomic** (no locks needed for `INCR`), no context switching, predictable latency — but **one slow command blocks everyone** (`KEYS *`, big `SMEMBERS`, `FLUSHALL`, long Lua scripts, huge `DEL` → use `UNLINK`, `SCAN`).
- Scale-up is bounded by one core per shard → scale **out** with shards.

### 3.2 Data structures and what they're for
| Type | Operations (examples) | Use cases | Complexity notes |
|---|---|---|---|
| **String** | `GET/SET/INCR/SETNX/EXPIRE`, `SET k v NX PX 30000` | Cache values, counters, locks, flags, serialized JSON | O(1); value ≤ 512 MB (keep small) |
| **Hash** | `HSET/HGET/HINCRBY/HGETALL` | Object/profile fields, partial updates; memory-efficient small hashes (listpack) | O(1) per field |
| **List** | `LPUSH/RPOP/BRPOP/LRANGE/LTRIM` | Queues, recent activity, **timeline** (`LPUSH` + `LTRIM 0 799`) | O(1) ends, O(n) middle |
| **Set** | `SADD/SISMEMBER/SINTER/SUNION/SPOP` | Tags, unique visitors, **mutual friends** (`SINTER`), dedupe | O(1) add/member |
| **Sorted set (ZSET)** | `ZADD/ZINCRBY/ZRANGE/ZREVRANGE/ZRANK/ZRANGEBYSCORE/ZREMRANGEBYSCORE` | **Leaderboards**, delay queues (score = timestamp), sliding-window rate limit, priority queues, time-ordered feeds | O(log n) via **skip list + hash table** |
| **Stream** | `XADD/XREADGROUP/XACK` | Durable-ish event log with consumer groups ([Kafka-lite](../07-asynchronism/05-kafka-and-event-streaming.md)) | Append O(1) |
| **Bitmap / Bitfield** | `SETBIT/GETBIT/BITCOUNT/BITOP` | DAU/feature flags per user id (1 bit/user: 100M users ≈ 12.5 MB) | O(1)/O(n) |
| **HyperLogLog** | `PFADD/PFCOUNT/PFMERGE` | Approximate unique counts, ~12 KB per key, ~0.81% std error | O(1) ([probabilistic DS](../12-distributed-systems-advanced/04-probabilistic-data-structures.md)) |
| **Geo** | `GEOADD/GEOSEARCH` | Nearby drivers/places (stored in a ZSET with geohash score) | O(log n + m) |
| **Pub/Sub** | `PUBLISH/SUBSCRIBE` | Fire-and-forget fan-out, cache invalidation broadcasts (at-most-once!) | No persistence |
| **Lua / Functions, Transactions** | `EVAL`, `MULTI/EXEC/WATCH` | Atomic multi-step logic (rate limiter, safe unlock) | Blocks server while running |

### 3.3 Redis vs Memcached
| | **Redis** | **Memcached** |
|---|---|---|
| Data model | Rich types | Opaque string values |
| Threads | Single-threaded execution (+ I/O threads) | Multi-threaded |
| Persistence | RDB/AOF | None |
| Replication/HA | Built-in (replicas, Sentinel, Cluster) | None built in (client-side/replicated by app/proxy) |
| Eviction | Many policies, approximated LRU/LFU | Slab allocator + (segmented) LRU |
| Memory efficiency for simple strings | Slightly higher overhead | Very efficient (slabs), good for huge simple caches |
| Atomic ops | Many (INCR, Lua, transactions) | `incr/decr`, CAS |
| Scaling | Cluster (server-side slots) | Client-side consistent hashing |
| Pick when | Need structures, persistence, pub/sub, locks, leaderboards | Plain, huge, multi-core cache for simple blobs (e.g., HTML fragments) |

Redis forks (Valkey, KeyDB, Dragonfly) and managed services (ElastiCache, MemoryDB, Memorystore, Azure Cache for Redis) vary in licence/threading/durability — verify specifics for the one you use.

### 3.4 Persistence and durability
| Mode | How | Loss window | Notes |
|---|---|---|---|
| **None** | Pure cache | Everything on restart | Fine for derived data |
| **RDB snapshot** | Periodic fork + point-in-time dump | Minutes (since last snapshot) | Compact, fast restart; fork can spike latency/memory (copy-on-write) |
| **AOF** | Append every write command; fsync `always` / `everysec` / `no` | `everysec` ≈ ≤ 1 s; `always` ≈ none but slow | Larger, rewrite (compaction) needed |
| **RDB + AOF** | Both | AOF governs recovery | Common production setting |
| **Replication** | Async primary → replicas | Unreplicated tail on failover | `WAIT n timeout` gives *best-effort* sync, not guaranteed durability |
| **MemoryDB-style** (managed) | Multi-AZ transaction log before ack | ~None | Redis API with durable log |

### 3.5 Replication, Sentinel, Cluster
```mermaid
flowchart TB
  subgraph Sentinel["Redis Sentinel (HA, no sharding)"]
    M["Master"] --> R1["Replica"]
    M --> R2["Replica"]
    S1(("Sentinel")) -.monitor.-> M
    S2(("Sentinel")) -.-> M
    S3(("Sentinel")) -.-> M
  end
  subgraph Cluster["Redis Cluster (sharding + HA)"]
    A["Master A<br/>slots 0–5460"] --> A2["Replica A"]
    B["Master B<br/>slots 5461–10922"] --> B2["Replica B"]
    C["Master C<br/>slots 10923–16383"] --> C2["Replica C"]
  end
```
- **Sentinel:** monitors master/replicas, quorum-based failure detection, promotes a replica, tells clients the new master. Data not sharded: the dataset must fit one node.
- **Cluster:** shards the keyspace into **16384 hash slots**; each master owns a subset; nodes gossip over a cluster bus; clients cache the slot map and are redirected with `MOVED` (permanent) / `ASK` (during migration). Failover: replicas promoted by majority of masters.

## 4. How it works

### 4.1 Redis Cluster hash slots — worked example
- `slot = CRC16(key) mod 16384` (CRC16-CCITT/XMODEM).
- Verified with the code in §6.1: `slot("foo") = 12182`, `slot("bar") = 5061`.
- With 3 masters: `foo` (12182) → master C (10923–16383); `bar` (5061) → master A.
- **Why 16384 and not 65536?** Heartbeat messages carry a slot bitmap — 16384 bits = 2 KB vs 8 KB; cluster sizes are intended ≤ ~1000 masters, so 16384 slots suffice (rationale from Redis's author).
- **Hash tags:** only the substring in `{...}` is hashed, so `{user:1000}.cart` and `{user:1000}.profile` share slot 1649 → **multi-key operations** (`MGET`, `SINTER`, Lua scripts, `MULTI/EXEC`) work only when all keys are in the **same slot**. Use tags deliberately; don't put a hot entity's everything under one tag (hot slot).
- **Resharding:** move slots (and their keys) between nodes online: `CLUSTER SETSLOT … MIGRATING/IMPORTING`, `MIGRATE`; clients get `ASK` redirects for keys mid-migration; add a node = assign it N slots taken from others — the **fixed-slot design** from [sharding §4.4](../05-databases/04-sharding-and-partitioning.md).
```mermaid
sequenceDiagram
  participant C as Client
  participant A as Node A (slots 0–5460)
  participant B as Node B (slots 5461–10922)
  C->>A: GET foo (slot 12182)
  A-->>C: -MOVED 12182 nodeC:6379
  Note over C: update slot map cache
  C->>C: GET foo → Node C (hit)
```
- **Limitations:** no cross-slot transactions, only DB 0, `KEYS`/`SCAN` per node, large keys unbalance slots, during a network partition only the side holding a majority of masters keeps accepting writes — minority-side masters stop after `cluster-node-timeout` (consistency over availability), and async replication can still lose acknowledged writes.

### 4.2 Client-side consistent hashing (memcached-style)
Clients hash `key` onto a ring of server entries (with ~100–200 vnodes per server). Adding/removing a server remaps ~1/N of keys (see runnable ring in [sharding §6.1](../05-databases/04-sharding-and-partitioning.md)); the rest hit the same server, so cache hit ratio survives scaling events. Downsides: every client must share the same server list/hash function (config drift → split brain of caches); no replication or failover by itself. Proxies (mcrouter, Twemproxy, Envoy) centralise this.

### 4.3 Distributed lock caveats
**Simple Redis lock:**
```
acquire:  SET lock:order:42 <random-token> NX PX 30000     -- NX: only if absent, PX: auto-expire
release:  Lua: if redis.call("GET",KEYS[1]) == ARGV[1] then return redis.call("DEL",KEYS[1]) else return 0 end
```
Rules: **random token** per holder (so you only delete your own lock), **TTL** so crashed holders don't deadlock, release with **compare-and-delete in Lua** (atomic), optionally **renew** (watchdog) for long work.

**Why it is not a correctness primitive (failure scenarios):**
1. **Process pause / TTL expiry:** client A takes the lock (TTL 30 s), then pauses (GC, VM stall, slow network) > 30 s; lock expires; client B acquires; A wakes and *still thinks it holds the lock* → both write.
```
A: SET lock NX PX 30s → OK
A: ... GC pause 40 s ...
B: SET lock NX → OK (A's expired)
B: writes to resource
A: wakes, writes to resource   ← two "owners"
```
2. **Async replication failover:** A acquires on master; master crashes before replicating; replica promoted lacks the key; B acquires → two holders. (Redlock tries to mitigate with 5 independent masters and majority acquisition.)
3. **Clock jumps** affecting expiry (Redlock timing assumptions).
**The fix for correctness: fencing tokens** — the lock service issues a monotonically increasing number with each acquisition; the *resource* (DB/storage) rejects writes with a token lower than the highest it has seen. Redis `SET NX` doesn't produce a monotonic token by itself (you could `INCR` a counter, but the resource must check it). Use **ZooKeeper/etcd** (consensus-based leases with revisions/zxid), or put the check in the DB (`UPDATE … WHERE version = ?`, unique constraints) — see [distributed locking & ID generation](../12-distributed-systems-advanced/05-distributed-locking-and-id-generation.md) and [consensus](../12-distributed-systems-advanced/01-consensus-paxos-raft.md).
**The Redlock debate:** Martin Kleppmann's "How to do distributed locking" argues Redlock is unsafe under timing assumptions and lacks fencing; Salvatore Sanfilippo's response argues the assumptions are acceptable. Interview-safe stance: *"Redis locks are fine for **efficiency** (avoid duplicate cron/work, best-effort); for **correctness** use fencing tokens, DB constraints/optimistic concurrency, or a consensus store."*

### 4.4 Common patterns, step by step
**A. Leaderboard (sorted set)**
```
ZADD lb:2026w48 1500 "alice"          # set/replace score         O(log n)
ZINCRBY lb:2026w48 25 "alice"         # add points atomically     O(log n)
ZREVRANGE lb:2026w48 0 9 WITHSCORES   # top 10                    O(log n + 10)
ZREVRANK lb:2026w48 "alice"           # 0-based rank from top     O(log n)
ZREVRANGE lb:2026w48 (rank-5) (rank+5) # neighbours around me
EXPIRE lb:2026w48 1209600             # keep two weeks
```
Memory: ~100–150 B per member (skip list + dict + member string) → 10M players ≈ 1–1.5 GB: one node. Ties: score is a double; to break ties by earliest achiever encode `score*2^k + (MAX_TS - ts)` or use lexicographic member ordering. For **billions** of users: shard by score range or user buckets and merge top-K, or keep per-region boards plus global top-K from a stream job ([leaderboard case study](../13-case-studies/28-leaderboard.md)).

**B. Rate limiting**
| Algorithm | Redis implementation | Properties |
|---|---|---|
| **Fixed window** | `INCR rl:{user}:{minute}`; `EXPIRE` on first | Simple, O(1); **boundary burst** (2× limit across window edge) |
| **Sliding window log** | `ZADD` timestamp; `ZREMRANGEBYSCORE ≤ now−W`; `ZCARD` | Exact; O(log n); memory ∝ requests |
| **Sliding window counter** | Two fixed windows weighted by overlap | Cheap, ~approximate |
| **Token bucket** | Hash `{tokens,last_refill}` updated in **Lua** | Allows bursts; smooth; atomic |
Atomic token bucket in Lua (sketch):
```lua
-- KEYS[1]=bucket  ARGV: now_ms, rate_per_s, capacity, cost
local d = redis.call('HMGET', KEYS[1], 't', 'ts')
local tokens = tonumber(d[1]) or tonumber(ARGV[3]); local ts = tonumber(d[2]) or tonumber(ARGV[1])
tokens = math.min(tonumber(ARGV[3]), tokens + (tonumber(ARGV[1]) - ts) / 1000 * tonumber(ARGV[2]))
local ok = tokens >= tonumber(ARGV[4]); if ok then tokens = tokens - tonumber(ARGV[4]) end
redis.call('HMSET', KEYS[1], 't', tokens, 'ts', ARGV[1]); redis.call('PEXPIRE', KEYS[1], 60000)
return ok and 1 or 0
```
Lua guarantees atomicity (no race between read and write). In Cluster the key(s) must be in one slot. See [rate limiter case study](../13-case-studies/03-rate-limiter.md).

**C. Session store:** `SET sess:{id} <json> EX 1800`, sliding expiry with `EXPIRE` on access; or hash per session. Keeps app servers stateless ([horizontal scaling](../04-load-balancing-and-app-layer/03-horizontal-scaling.md)). Decide: if sessions are lost on failover, users re-login (often acceptable) or use persistence/replicas.

**D. Unique visitors/DAU:** `PFADD dau:2026-11-29 user123` / `PFCOUNT` (12 KB, ±0.81%); exact via `SETBIT dau:day uid 1` + `BITCOUNT` (12.5 MB per 100M ids).

**E. Delay queue / scheduler:** `ZADD delayed <run_at_epoch> <job_id>`; worker polls `ZRANGEBYSCORE delayed -inf now LIMIT 0 10`, claims with `ZREM` (atomic: only the worker that removes it processes).

**F. Cache invalidation broadcast:** `PUBLISH inval "product:42"`; app servers drop L1 entries (at-most-once → TTL backstop).

**G. Geo (nearby drivers):** `GEOADD drivers lon lat id`; `GEOSEARCH drivers FROMLONLAT lon lat BYRADIUS 2 km ASC COUNT 20`.

### 4.5 Pipelining, transactions, memory
- **Pipelining:** send many commands without waiting for replies → one RTT for N commands (10–100× throughput for small ops). **`MGET`/`HMGET`** similar.
- **`MULTI/EXEC`** = queued atomic block (no rollback on command error); `WATCH` gives optimistic locking (CAS).
- **Memory:** fragmentation, `maxmemory` + eviction policy, big keys (> 1 MB) and hot keys cause latency spikes; use `MEMORY USAGE`, `--bigkeys`; compress or split values; prefer small hashes (listpack encoding) for many small objects. Plan **~30–50% headroom** for fork copy-on-write (RDB/AOF rewrite) and fragmentation.
- **Observability:** `INFO` (`keyspace_hits/misses`, `evicted_keys`, `used_memory`, `instantaneous_ops_per_sec`, `connected_clients`, `latest_fork_usec`), `SLOWLOG`, `LATENCY DOCTOR`.

## 5. Real-world examples
- **Twitter** historically ran very large Redis/memcached fleets for timelines (home timeline lists in Redis).
- **GitHub, Stack Overflow, Instagram, Snapchat, Pinterest** use Redis (and/or memcached) heavily — e.g., Instagram's use of Redis for media-to-user mapping and feed caching is documented in engineering posts; Stack Overflow's architecture posts show Redis as L2 cache.
- **Facebook Memcache** — thousands of memcached servers, regional pools, mcrouter proxy ([NSDI '13](https://www.usenix.org/conference/nsdi13/technical-sessions/presentation/nishtala)).
- **Discord, Riot, gaming companies:** Redis ZSET leaderboards, presence, matchmaking queues.
- **API gateways (Stripe, GitHub, Cloudflare-style):** Redis-backed token-bucket / sliding-window limiters.
- **Uber:** Redis/Geo and in-house caches (CacheFront on Docstore, documented in Uber engineering blog) for read-heavy paths.
- **AWS ElastiCache, MemoryDB, Azure Cache for Redis, Google Memorystore** — managed Redis/Memcached.

## 6. Hands-on example

### 6.1 Runnable Python: hash-slot calculator, sorted-set leaderboard, sliding-window rate limiter
No Redis server needed — this re-implements the *semantics* so you can see the numbers (and verify slot values: `redis-cli CLUSTER KEYSLOT foo` → `12182`). Save as `redisdemo.py`.
```python
import bisect, re
from collections import defaultdict, deque

def crc16(data: bytes) -> int:                      # CRC16-CCITT (XMODEM), as in the Redis Cluster spec
    crc = 0
    for b in data:
        crc ^= b << 8
        for _ in range(8):
            crc = ((crc << 1) ^ 0x1021) & 0xFFFF if crc & 0x8000 else (crc << 1) & 0xFFFF
    return crc

def key_slot(key: str) -> int:
    m = re.search(r"\{([^}]+)\}", key)                # hash tag: only the {...} part is hashed
    return crc16((m.group(1) if m else key).encode()) % 16384

class ZSet:
    """Sorted-set semantics (ZADD/ZINCRBY/ZREVRANGE/ZREVRANK) with a sorted list: O(log n) search, O(n) insert.
    Redis uses a skip list + hash table so inserts are O(log n)."""
    def __init__(self): self.score, self.items = {}, []        # items sorted by (score, member)
    def zadd(self, member, score):
        if member in self.score: self.items.pop(bisect.bisect_left(self.items, (self.score[member], member)))
        self.score[member] = score; bisect.insort(self.items, (score, member))
    def zincrby(self, member, delta): self.zadd(member, self.score.get(member, 0) + delta)
    def zrevrange(self, start, stop):
        return [(m, s) for s, m in reversed(self.items)][start:stop + 1]
    def zrevrank(self, member):
        return len(self.items) - 1 - bisect.bisect_left(self.items, (self.score[member], member))

class SlidingWindowLimiter:
    """Sliding-window log (what ZADD/ZREMRANGEBYSCORE/ZCARD does in Redis)."""
    def __init__(self, limit, window): self.limit, self.window, self.log = limit, window, defaultdict(deque)
    def allow(self, key, now):
        q = self.log[key]
        while q and q[0] <= now - self.window: q.popleft()      # ZREMRANGEBYSCORE
        if len(q) < self.limit: q.append(now); return True      # ZADD
        return False

if __name__ == "__main__":
    for k in ("foo", "bar", "user:1000", "{user:1000}.cart", "{user:1000}.profile"):
        print(f"slot({k!r}) = {key_slot(k)}")
    print("crc16('123456789') = 0x%04X (spec test vector 0x31C3)" % crc16(b"123456789"))

    lb = ZSet()
    for p, s in [("alice", 120), ("bob", 90), ("carol", 150), ("dave", 90)]: lb.zadd(p, s)
    lb.zincrby("bob", 70)
    print("top3:", lb.zrevrange(0, 2), "| bob rank:", lb.zrevrank("bob") + 1)

    rl = SlidingWindowLimiter(limit=3, window=1.0)
    print("rate limit 3/s:", [rl.allow("ip1", t) for t in (0.0, 0.1, 0.2, 0.3, 1.05, 1.1)])
```
Actual output:
```
slot('foo') = 12182
slot('bar') = 5061
slot('user:1000') = 1649
slot('{user:1000}.cart') = 1649
slot('{user:1000}.profile') = 1649
crc16('123456789') = 0x31C3 (spec test vector 0x31C3)
top3: [('bob', 160), ('carol', 150), ('alice', 120)] | bob rank: 1
rate limit 3/s: [True, True, True, False, True, True]
```
Observe: the three hash-tagged keys land in the same slot (1649) so they can be used together in `MULTI/EXEC` or Lua on a cluster; `bob` jumped to rank 1 after `ZINCRBY +70`; the limiter rejected the 4th request in the window and recovered as old entries aged out.

### 6.2 Real Redis usage with `redis-py`
```python
import redis, time, uuid
r = redis.Redis(host="localhost", decode_responses=True)

# Leaderboard
r.zincrby("lb:global", 25, "alice")
top10 = r.zrevrange("lb:global", 0, 9, withscores=True)
rank  = r.zrevrank("lb:global", "alice")            # None if absent

# Fixed-window rate limit: 100 req/min/user
def allow(user: str, limit=100) -> bool:
    key = f"rl:{user}:{int(time.time() // 60)}"
    pipe = r.pipeline()
    pipe.incr(key); pipe.expire(key, 61)
    count, _ = pipe.execute()
    return count <= limit

# Lock (efficiency-grade) with safe release
UNLOCK = r.register_script("""
if redis.call('get', KEYS[1]) == ARGV[1] then return redis.call('del', KEYS[1]) else return 0 end""")
def with_lock(name: str, ttl_ms=10_000):
    token = str(uuid.uuid4())
    if not r.set(f"lock:{name}", token, nx=True, px=ttl_ms):
        return None
    return lambda: UNLOCK(keys=[f"lock:{name}"], args=[token])

release = with_lock("nightly-report")
if release:
    try:  ...  # do the work (must be idempotent; remember: lock may expire mid-work)
    finally: release()
```

### 6.3 Sizing a Redis cluster
Requirements: 50k cache reads/s peak + 10k writes/s, 120 GB of hot data, p99 < 5 ms, HA across 2 AZs.
- **Memory:** 120 GB × 1.3 overhead/fragmentation = ~156 GB; keep ≤ ~65% of node RAM for fork headroom → with 32 GB nodes (usable ~20 GB data) → 156 / 20 ≈ 8 masters. Use **9–12 masters** (round up, growth headroom).
- **Replicas:** 1 per master in another AZ → 18–24 nodes. Failure: lose one master → replica promoted (~seconds, `cluster-node-timeout` default 15 s in older docs; tune).
- **Throughput:** 60k ops/s total spread over 12 masters = 5k ops/s each — trivial vs ~100k/s per node, so the cluster is **memory-bound, not CPU-bound**. If values were tiny, a single large node + replica could suffice.
- **Network:** 60k ops/s × 2 KB = 120 MB/s ≈ 1 Gbps aggregate across nodes; fine.
- **Slots:** 16384 / 12 ≈ 1365 slots per master; add a node later by moving ~1/13 of slots.

## 7. Trade-offs & decision guide
| Need | Choose |
|---|---|
| Simple big blob cache, multi-core, no persistence | Memcached |
| Cache + structures (counters, sorted sets, sets, pub/sub) | Redis |
| HA but data fits a node | Redis + Sentinel (or managed Multi-AZ) |
| > RAM of one node or > ~100k ops/s | Redis Cluster / managed cluster-mode |
| Must not lose acknowledged writes | Not plain Redis: Redis w/ AOF always + sync replica (still imperfect), MemoryDB-style, or a real DB |
| Mutual exclusion for **correctness** | ZooKeeper/etcd lease + fencing token, or DB constraint |
| Leaderboard up to ~10⁷ players | Single ZSET; beyond → sharded ZSETs + merge |
| Rate limiting with bursts | Token bucket (Lua); strictness → sliding window log |

## 8. Common pitfalls & anti-patterns
- ❌ `KEYS *`, `SMEMBERS` on huge sets, `FLUSHALL`, big `DEL` in production → blocks the single thread (use `SCAN`, `SSCAN`, `UNLINK`).
- ❌ Big keys (100 MB lists/hashes) → latency spikes, uneven slots, slow failover/migration.
- ❌ Hot key / hot slot (all rate-limit counters under one hash tag).
- ❌ Treating Redis as the system of record with default persistence + async replication.
- ❌ No `maxmemory` + `noeviction` → OOM; or `volatile-*` with no TTL'd keys → nothing to evict.
- ❌ Lock without token/TTL or Redlock-for-correctness without fencing.
- ❌ Pub/Sub for must-deliver messages (no persistence/acks) — use Streams/Kafka.
- ❌ Missing timeouts and retries with jitter on clients → cascade when Redis stalls ([resiliency](../11-reliability-resiliency-security/02-resiliency-patterns.md)).
- ❌ Multi-key ops across slots in Cluster (`CROSSSLOT` errors).
- ❌ Not pipelining chatty loops (N RTTs).
- ⚠️ `fork()` latency & memory doubling during RDB/AOF rewrite on huge instances; transparent huge pages enabled.
- ⚠️ Assuming `EXPIRE` is exact: expiry is lazy + sampled; memory may linger.

## 9. Interview question bank
| # | Question | Level | Where it shows up | What a strong answer covers |
|---|---|---|---|---|
| 1 | Why is Redis fast? | Beginner | Warm-up | In-memory, single-thread atomic ops, efficient structures, pipelining |
| 2 | Redis vs Memcached | Beginner | Cache choice | Types, persistence, HA, threading |
| 3 | Redis data structures and a use case each | Beginner | Design | String/hash/list/set/zset/stream/HLL/geo |
| 4 | Build a leaderboard with Redis | Intermediate | Gaming/contest | ZADD/ZINCRBY/ZREVRANGE/ZREVRANK; memory; scale-out; ties |
| 5 | Design a rate limiter with Redis | Intermediate | API platform | Fixed/sliding/token bucket; Lua atomicity; slot; failure mode |
| 6 | How does Redis Cluster shard data? | Intermediate | Scaling | 16384 slots, CRC16, MOVED/ASK, hash tags, resharding |
| 7 | How would you do distributed locking with Redis? Is it safe? | Advanced | Lock service | SET NX PX, token, Lua release, pause problem, fencing, Redlock debate |
| 8 | Redis persistence options and durability | Intermediate | Reliability | RDB vs AOF, fsync policies, async replication loss |
| 9 | What happens when a Redis master dies? | Intermediate | HA | Sentinel/Cluster failover, data loss window, client redirect |
| 10 | Hot key problem in Redis Cluster | Advanced | Scale | L1, key replication, replicas, detection |
| 11 | Pub/Sub vs Streams | Intermediate | Messaging | At-most-once vs persistent log + consumer groups |
| 12 | Consistent hashing vs hash slots | Intermediate | Distributed cache | Ring+vnodes vs fixed partitions; trade-offs |
| 13 | Why can't you run `KEYS *` in prod? | Beginner | Ops | Single-threaded, O(n) blocking; SCAN |
| 14 | Count unique users per day for 500M users | Intermediate | Analytics | HLL (12 KB, 0.81%) vs bitmap (62.5 MB) vs set |
| 15 | Design a distributed cache (like Memcached/Redis) | Advanced | Case study | Partitioning, replication, eviction, hot keys, consistency |
| 16 | Redis as primary DB — when OK? | Advanced | Judgement | Data size, durability, recovery time, alternatives |
| 17 | How do you keep Redis and DB consistent? | Advanced | Cache design | [Strategies](02-caching-strategies.md), CDC invalidation, TTL |
| 18 | How would you implement a delayed job queue in Redis? | Intermediate | Schedulers | ZSET by run_at, ZREM claim, reliability caveats |

## 10. Worked answers

### Q4: Design a global leaderboard for a game with 20M players (top-100, "my rank", friends view).
**Model answer.**
- **Data model:** `ZSET lb:season42` with member = `user_id`, score = points. Updates via `ZINCRBY` (atomic) or `ZADD GT`. Display names/avatars in a separate `HASH`/cache.
- **Queries:** top-100 → `ZREVRANGE 0 99 WITHSCORES` (O(log n + 100)); my rank → `ZREVRANK` (O(log n)); around me → rank±5 slice; friends board → `ZMSCORE` over friend ids (batch) and sort client-side (friend list ≤ few hundred).
- **Capacity:** 20M × ~120 B ≈ 2.4 GB → fits a single node (+ replica). Write rate: if 5% of 20M players are active and each posts an update about once a minute, that is 1M/60 ≈ 17k `ZINCRBY`/s — within one node (~100k ops/s); even a 3× spike fits. (If *all* 20M updated every minute it would be 333k/s and need sharding.)
- **Durability/recovery:** scores are derived from authoritative match results in the DB/Kafka; Redis can be **rebuilt** by replaying events (tolerates failover loss). Enable AOF everysec + replica for faster recovery.
- **Ties:** compose score = `points * 10^10 + (10^10 − timestamp_ms/1000)` so earlier achievers rank higher (stay within 2^53 for doubles).
- **Scale beyond one node (billions or heavy fan-in):** shard by `user_id % S` into S ZSETs; top-K = merge top-K of each shard (K × S entries); exact rank = Σ over shards of `ZCOUNT(score > mine)` (S parallel calls). Or approximate rank for far-down players via score buckets/histograms (tell the user "~rank 1.2M").
- **Time windows:** daily/weekly boards as separate keys with `EXPIRE`; `ZUNIONSTORE` to combine; reset by key rotation.
- **Hot spots:** top-100 read by everyone → cache result for 1 s in L1/Redis; recompute once.

**Follow-ups**
- *"Redis loses its master?"* → promote replica, lose ≤ 1 s of increments; reconcile from event stream.
- *"Real-time vs near-real-time?"* → decide staleness (1 s cached top-100 is fine).
- *"Cross-shard exact rank cost?"* → S round trips, O(S log n) — parallelise.

### Q5: Design a distributed rate limiter on Redis for an API gateway (100 req/min/user, burst allowed, 100k rps overall).
**Model answer.**
- **Algorithm:** **token bucket** per user (capacity 100 for burst; refill 100/60 per s) — allows bursts but enforces the average. Alternative: sliding-window counter for cheaper memory with bounded error.
- **Atomicity:** do read-refill-consume in a **Lua script** (one round trip, no races between gateway nodes). Key: `rl:{user_id}` hash with `tokens`, `ts`; `PEXPIRE` ~2× window so idle users vanish.
- **Cluster:** Lua touches one key → one slot; fine. Hash by `user_id` so load spreads. Heavy single tenants → per-tenant sharding `rl:{tenant}:{0..N}` with split limit.
- **Capacity:** 100k rps × 1 Lua call = 100k ops/s → ~1–2 cluster shards at ~50–100k ops/s each (Lua is a bit costlier); use 6–8 masters for headroom. Latency +~1 ms per request; mitigate with **local pre-checks** (gateway keeps a small local token allowance, syncs periodically — approximate but cheap) for the busiest users.
- **Failure mode:** if Redis is down → **fail open** (allow, maybe with coarse local limiter) for general traffic; **fail closed** for abuse-sensitive endpoints (login, SMS). Timeouts ≤ 10–20 ms with circuit breaker.
- **Response:** `429` + `Retry-After`, `X-RateLimit-Remaining` headers.
- **Clock:** use Redis `TIME` inside the script (or pass gateway time and accept skew) to avoid per-gateway clock drift.
See [rate limiter case study](../13-case-studies/03-rate-limiter.md) for the full design.

**Follow-ups**
- *"Why not fixed window?"* → boundary burst up to 2× the limit.
- *"Multi-region?"* → per-region limits + async reconciliation, or route users to a home region; global strictness is costly (cross-region RTT).

### Q7: Is a Redis lock (`SET NX PX`) safe? How would you make a critical section safe?
**Model answer.**
- Mechanics: `SET k token NX PX ttl`, release via Lua compare-and-delete. Gives mutual exclusion **only while** the holder finishes within TTL and the lock key isn't lost.
- Failure 1 — **pause beyond TTL** (GC/IO stall): lock expires, second holder enters, first resumes believing it still holds. Failure 2 — **failover loss**: async replica didn't have the key. Failure 3 — **clock/timing assumptions** (Redlock).
- **Safe design:** treat the lock as an *optimisation*, and enforce correctness at the **resource**: (a) **fencing token** — acquire returns increasing token `n`; each write carries `n`; storage rejects `n < max_seen`; (b) **optimistic concurrency** (`UPDATE … WHERE version = :v`); (c) **unique constraints/idempotency keys**. If you truly need leader-grade locks, use **etcd/ZooKeeper/Consul** (consensus, sessions with leases, revision numbers as fencing tokens).
- Use Redis locks for: dedupe cron execution across pods, cache-fill coalescing, rate-limited expensive jobs — where double execution is harmless (idempotent) or merely wasteful.
- Operational: watchdog renewal at TTL/3, bounded wait with jitter, lock names scoped by resource, metrics for contention.

**Follow-ups**
- *"What about Redlock?"* → 5 independent masters, majority acquisition within validity time; still relies on bounded clock drift/pauses and has no fencing; contested by Kleppmann.
- *"How would the fencing token be generated with Redis?"* → `INCR lock:order:42:seq` at acquisition (stored/checked by the resource) — but the INCR itself is subject to failover loss, so a consensus store is stronger.

### Q6: Explain Redis Cluster sharding; how do you add a node?
**Model answer.** The keyspace is partitioned into 16384 hash slots; `slot = CRC16(key) mod 16384`; each master owns a slot range and has replicas. Clients cache the slot→node map and follow `MOVED` redirects, refreshing the map. Adding a node: start it, `CLUSTER MEET`; `redis-cli --cluster reshard`/`rebalance` assigns it slots (e.g., 1365 from 4 old masters: ~341 each); for each slot, source marks `MIGRATING`, target `IMPORTING`, keys are moved with `MIGRATE`; requests for keys mid-flight get `ASK` redirects; when done `CLUSTER SETSLOT … NODE`. No downtime; load shifts proportionally; ~1/(N+1) of data moves (same property as consistent hashing, but with explicit fixed slots). Constraints: multi-key ops need hash tags; big keys migrate slowly (blocking `MIGRATE`); during migration latency may rise; ensure replicas are re-assigned.

**Follow-ups**
- *"What if a master fails during resharding?"* → replica promoted; migration state recovered via `redis-cli --cluster fix`.
- *"Why 16384?"* → heartbeat bitmap size (2 KB) and practical cluster size limit.

## 11. Interviewer's perspective
- **Probing:** do you know Redis as a *tool with trade-offs* (not a magic box), and can you build patterns on its primitives?
- 🟢 **Green flags:** picks the right data structure; quantifies memory/ops; knows hash slots, hash tags, MOVED; calls out async replication data loss; positions locks as efficiency-only or adds fencing; mentions pipelining; designs fallback when Redis is down; knows eviction + `maxmemory`.
- 🔴 **Red flags:** "Redis is durable"; using `KEYS`; lock without TTL/token; Pub/Sub for reliable messaging; ignoring single-thread blocking; "just add more Redis" without sharding story.
- **Chain:** "Use Redis for X" → "What data structure?" → "Memory?" → "Master dies?" → "Shard it?" → "Hot key?" → "Lock safety?" → "Fallback if Redis is down?"

## 12. Cheat sheet
- Redis = in-memory **data-structure server**, **single-threaded execution** → atomic commands, but **no slow commands** (`KEYS`, big `DEL`).
- ~100k ops/s/node; memory-bound; **pipeline** to beat RTT.
- ZSET = skip list + hash: `ZADD/ZINCRBY/ZREVRANGE/ZREVRANK` → **leaderboards**, delay queues, sliding windows.
- Rate limit: **token bucket in Lua** (or INCR fixed window, ZSET sliding log).
- Cluster: **16384 slots**, `CRC16(key) mod 16384`, `MOVED/ASK`, **hash tags `{}`** for multi-key ops.
- Persistence: RDB (minutes loss), AOF everysec (~1 s), async replication → **can lose acked writes**.
- Locks: `SET NX PX` + token + Lua release = **efficiency lock**; correctness needs **fencing tokens**/consensus.
- Pub/Sub = at-most-once; Streams = durable log + consumer groups.
- Memcached = simple, multi-threaded, no persistence, client-side consistent hashing.
- Always have a **fallback and timeouts** for cache outages ([stampede](03-eviction-and-invalidation.md)).

## 13. Further reading
- [Redis docs — Data types](https://redis.io/docs/latest/develop/data-types/) · [Cluster spec](https://redis.io/docs/latest/operate/oss_and_stack/reference/cluster-spec/) · [Persistence](https://redis.io/docs/latest/operate/oss_and_stack/management/persistence/) · [Distributed locks with Redis (Redlock)](https://redis.io/docs/latest/develop/use/patterns/distributed-locks/)
- Martin Kleppmann, [How to do distributed locking](https://martin.kleppmann.com/2016/02/08/how-to-do-distributed-locking.html)
- [Scaling Memcache at Facebook (NSDI '13)](https://www.usenix.org/conference/nsdi13/technical-sessions/presentation/nishtala)
- [Memcached wiki](https://github.com/memcached/memcached/wiki)
- [System Design Primer — Cache](https://github.com/donnemartin/system-design-primer#cache)
- Next module: [07 — Asynchronism](../07-asynchronism/README.md) · Back to [README](README.md)
