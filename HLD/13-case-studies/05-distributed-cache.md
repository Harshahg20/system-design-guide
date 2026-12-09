# Design a Distributed Cache (Memcached / Redis Cluster / Facebook "mcrouter")

> **Difficulty:** Medium–Hard · **Frequently reported at:** Meta, Amazon, Google, Netflix, Uber, LinkedIn (and as "design a cache" / "design Memcached" in infra-flavoured loops) · **Time budget:** 45 min
> **Roadmap topics exercised:** [Caching fundamentals](../06-caching/01-caching-fundamentals-and-layers.md) · [Caching strategies](../06-caching/02-caching-strategies.md) · [Eviction & invalidation](../06-caching/03-eviction-and-invalidation.md) · [Redis & distributed caching](../06-caching/04-redis-and-distributed-caching.md) · [Sharding / consistent hashing](../05-databases/04-sharding-and-partitioning.md) · [Replication](../05-databases/03-replication.md)
> **Related:** [Distributed KV store](04-distributed-key-value-store.md) (the *durable* sibling) · [URL shortener](01-url-shortener.md) · [Rate limiter](03-rate-limiter.md) · LLD: [LRU Cache](../../LLD/06-lld-problems/13-lru-cache.md)

## 1. Problem statement & clarifying questions

> "Design a distributed in-memory cache used by hundreds of services to reduce database load and latency."

The *single-node* LRU is an LLD exercise ([LRU Cache LLD](../../LLD/06-lld-problems/13-lru-cache.md)). The HLD question is: **how do many machines act as one huge, fast, fault-tolerant cache**, and how do we keep it consistent enough with the database, without stampedes and hot keys melting a shard?

| Group | Question | Assumption |
|---|---|---|
| Role | Cache-aside for apps, or transparent read/write-through *data tier*? | **Look-aside cache-aside** primarily; optional read-through proxy |
| API | `get/set/delete/incr/cas`, TTL, complex types? | Strings/bytes + TTL + atomic `incr` + `cas`; Redis-like structures are an extension |
| Scale | Ops/s, working-set size, item size? | **2 M reads/s + 200 K writes/s peak**, working set **5 TB**, avg item **2 KB** |
| Latency | Target? | **p99 < 1 ms** server side (≈ 2–3 ms client-observed) |
| Availability | If the cache dies? | Must degrade gracefully: DB-backed fallback with protection; ≥ 99.99 % |
| Consistency | Stale reads acceptable? | Bounded staleness (TTL ≤ minutes) + explicit invalidation on update |
| Durability | Persistence? | **No** (cache is disposable); optional snapshot for warm restart |
| Multi-tenancy | Many teams? | Yes: namespacing, quotas, per-tenant limits |
| Multi-region | Needed? | Regional pools + cross-region invalidation |

## 2. Requirements

**Functional**
1. `get(key)`, `set(key, value, ttl)`, `delete(key)`, `add` (set-if-absent), `cas(key, value, token)`, `incr/decr`.
2. TTL-based expiry and policy-based eviction (LRU/LFU) when memory is full.
3. Elastic scale-out/in; client routing transparent to apps.
4. Optional: multi-get (batching), pub/sub invalidation stream, tags/namespaces.

**Non-functional**
- **Latency**: sub-ms p99; throughput millions of ops/s.
- **Availability**: no single point of failure; node loss = partial miss, not outage.
- **Scalability**: horizontal; adding a node moves ~1/N of keys (consistent hashing).
- **Efficiency**: high memory utilisation; low per-item overhead (slab allocator).
- **Consistency**: eventual with TTL bound; avoid *stale-set races* (§7.3).
- **Protection**: stampede, penetration, avalanche, hot-key mitigations (§7.4).

**Out of scope:** durable storage semantics (that's [the KV store](04-distributed-key-value-store.md)), full query language.

## 3. Capacity estimation

- **Memory**: 5 TB working set × 1.25 overhead (item header ≈ 48–56 B, slab internal fragmentation, hash table) ≈ **6.25 TB**. Nodes with 64 GB RAM, ~**52 GB usable** (leave 20 % for OS/fragmentation/buffers) → 6.25 TB / 52 GB ≈ **120 nodes**. Choose 128 cache nodes (+ replicas for hot tiers).
- **Items**: 5 TB / 2 KB = 2.5 × 10⁹ items → 20 M items per node. Hash table of 20 M pointers × 8 B = 160 MB. Trivial.
- **Throughput**: 2.2 M ops/s / 128 nodes ≈ **17 K ops/s/node** — Memcached does 200 K+ ops/s/node on a few cores; Redis single-thread ~ 80–120 K simple ops/s. We have 5–10× headroom, which is what you want for hot-key skew (one node may see 5× average).
- **Network**: 2.2 M × (2 KB value + ~100 B overhead) ≈ **4.6 GB/s ≈ 37 Gbit/s** cluster-wide → 290 Mbit/s per node → well within 10 GbE; mind *incast* when a client fans out multi-gets across many nodes (see §7.5).
- **Hit ratio target**: 98 %. DB sees `2 M × 2 % = 40 K` reads/s. Compare 95 % → 100 K/s. Show how **each point of hit rate** (1 % = 20 K DB reads/s) matters; DB capacity planned for *hit rate collapse* (cold start) ≈ must survive the cache being empty for N minutes or have a warm-up/ramp plan.
- **Connection count**: 5 000 app servers × 128 nodes = 640 K connections — too many for each node to hold with threads; use **connection pooling via proxy (mcrouter/twemproxy/Envoy)**, UDP for gets (Facebook), or multiplexing.
- **Replication cost**: 2× replicas for the hot tier doubles memory; typically only tier-0 keys (top 1 %) are replicated.

## 4. API design

Binary/text protocol (Memcached) or RESP (Redis) over TCP; client library does routing.

```text
GET     key                         -> value | MISS
MGET    key1 key2 ... keyN          -> { key: value } (batch; one round-trip per node)
SET     key value [EX ttl] [NX|XX]  -> OK            # NX = set-if-absent (lock/stampede guard)
CAS     key value cas_token         -> OK | EXISTS   # optimistic concurrency
DELETE  key                         -> OK | NOT_FOUND
INCR    key delta                   -> new_value
TOUCH   key ttl                     -> OK            # refresh TTL w/o rewrite
```
**Admin/control plane**: `POST /nodes` (add/remove), `GET /topology`, per-tenant quota APIs, `flush(namespace)` (done by bumping a **namespace version** in keys, not by scanning).

**Key conventions**: `{service}:{entity}:{id}:{schema_version}` — version in the key lets you roll out a new serialisation format without mass invalidation. Max key 250 B, value ≤ 1 MB (hard cap to avoid head-of-line blocking).

**Client semantic**: always set a **TTL** (jittered ±10–20 %); never rely on cache for correctness; timeouts of ~10–50 ms; fall back to the source of truth.

## 5. Data model

Inside a node (Memcached-style):

```text
Hash table:  hash(key) -> item pointer (open addressing / chained, incremental resize)
Item:        [header: key_len, val_len, flags, exptime, cas_id, lru_links][key][value]
Slab classes: chunk sizes grow by factor 1.25: 96B, 120B, 152B, ... 1MB
              each slab page = 1 MB carved into equal chunks of its class
LRU:         per slab class segmented LRU (HOT / WARM / COLD) in modern memcached;
             Redis: approximated LRU/LFU (sampled), 'maxmemory-policy allkeys-lru|allkeys-lfu|volatile-ttl'
```

- **Why slabs?** They avoid `malloc` fragmentation and give O(1) allocation; the cost is internal fragmentation (≤ 25 %) and *slab calcification* (pages stuck in a class that no longer matches the workload → rebalancer needed).
- **Redis alternative**: jemalloc, rich types, single-threaded command execution (I/O threads since 6.0), optional persistence (RDB/AOF), Cluster with 16 384 hash slots.
- **Cluster metadata** (the "data model" of the control plane): ring/slot map `slot -> node`, node health, replica sets, config version. Stored in a coordination service (ZooKeeper/etcd) or gossiped (Redis Cluster).

**Partition key** = the cache key itself (hashed). Choose keys with **high cardinality & uniform access**; embedding the tenant/entity in the key does not affect placement, only a *hash tag* `{user42}:profile` forces co-location (Redis) — use deliberately (multi-key ops) because it creates hot slots.

## 6. High-level architecture

```mermaid
flowchart LR
    APP["Application servers (cache client lib)"] -->|"1. get(k)"| PX["Cache proxy tier (mcrouter / Envoy / twemproxy)"]
    APP -.->|"smart client alternative: route directly by ring"| C1
    PX -->|"consistent hash / slot map"| C1[("Cache node 1")]
    PX --> C2[("Cache node 2")]
    PX --> CN[("Cache node N")]
    C1 --- R1[("Replica of node 1 (hot tier)")]
    CFG[("Config / topology service (etcd / ZooKeeper)")] --> PX
    CFG --> APP
    APP -->|"2. miss: read"| DB[("Primary DB")]
    APP -->|"3. populate (set with TTL)"| PX
    DB -->|"binlog / CDC"| INV["Invalidation pipeline (mcsqueal / Debezium + Kafka)"]
    INV -->|"delete(k)"| PX
    MON["Monitoring: hit ratio, evictions, latency, hot keys"] -.-> PX
```

**Read path (cache-aside)**
1. App → `get(key)` via client/proxy → consistent-hash picks node.
2. Hit → value returned (~0.3–1 ms).
3. Miss → app reads DB (with **single-flight/lease** guard) → `set(key, value, ttl)` → return.

**Write path**
- Cache-aside default: update DB first → **`delete(key)`** (invalidate, not update) — avoids racy overwrites. Details in [caching strategies](../06-caching/02-caching-strategies.md).
- Invalidations reliably via **DB change-log tailing** (Facebook `mcsqueal`, Debezium/CDC) rather than relying on the app to always issue the delete after commit ([CDC/outbox](../12-distributed-systems-advanced/06-gossip-quorum-crdt-and-cdc.md)).

**Sequence: miss with lease (stampede-safe)**

```mermaid
sequenceDiagram
    participant A1 as App 1
    participant A2 as App 2
    participant P as Cache proxy
    participant C as Cache node
    participant D as Database
    A1->>P: get(k)
    P->>C: get(k)
    C-->>A1: MISS + lease token L1
    A2->>P: get(k)
    C-->>A2: MISS, lease held -> wait 10ms / stale value
    A1->>D: SELECT ...
    D-->>A1: row v1
    A1->>P: set(k, v1, ttl, lease=L1)
    C-->>A1: STORED (token valid)
    A2->>P: get(k) (retry)
    C-->>A2: HIT v1
```

**Reference client logic (cache-aside with single-flight and jittered TTL)**

```python
import random, threading

_inflight: dict[str, threading.Event] = {}
_lock = threading.Lock()

def get_user(cache, db, user_id, base_ttl=600):
    key = f"user:{user_id}:v3"                 # schema version in the key
    val = cache.get(key)
    if val is not None:
        return None if val == "__NULL__" else val        # negative cache hit
    with _lock:                                           # process-local single-flight
        ev = _inflight.get(key)
        leader = ev is None
        if leader:
            ev = _inflight[key] = threading.Event()
    if not leader:
        ev.wait(timeout=0.05)                             # followers wait briefly, then re-read cache
        return cache.get(key)
    try:
        row = db.fetch_user(user_id)
        ttl = int(base_ttl * random.uniform(0.9, 1.2))    # jitter -> no synchronized expiry
        cache.set(key, row if row else "__NULL__", ttl if row else 45)
        return row
    finally:
        with _lock:
            _inflight.pop(key, None).set()
```

**Topology choices**

| Model | Description | Pros | Cons |
|---|---|---|---|
| **Smart client** (ring in client lib) | Each client hashes & talks to nodes | No extra hop; simple infra | Topology push to all clients; language-specific; connection explosion |
| **Proxy tier** (mcrouter/twemproxy/Envoy) | Clients talk to stateless proxies | Pooling, pluggable policies (failover, shadowing, replication), centralised topology | +1 hop (~100–200 µs), proxy HA |
| **Server-side redirect** (Redis Cluster `MOVED`) | Any node answers with redirect | No proxy | Extra RTT on stale maps; client must be cluster-aware |

## 7. Deep dives

### 7.1 Partitioning: consistent hashing, vnodes, and rebalancing

- **Naïve modulo** (`hash(key) % N`): adding a node remaps ≈ (N−1)/N of keys → effectively a cold cache → DB stampede. Unacceptable.
- **Consistent hashing with vnodes** (e.g. ketama: 100–200 points per node): add/remove moves ≈ 1/N keys, load spreads evenly across peers. Lookup = binary search on sorted ring (O(log V)) or precomputed table. See [sharding & consistent hashing](../05-databases/04-sharding-and-partitioning.md) and [LB algorithms](../04-load-balancing-and-app-layer/02-load-balancing-algorithms.md).
- **Fixed slots** (Redis Cluster: `CRC16(key) mod 16384`) → explicit slot migration with `MIGRATE`, `ASK/MOVED` redirects; easier to reason about than rings and good for resharding live.
- **Jump consistent hash** (Google) uses no memory and minimal movement but only supports append/remove-last of nodes — good for batch-style shards, not ad-hoc failures.
- **Rebalancing safely**: when a node joins, new node starts cold; route reads to *old owner first, fall back to new* ("cold cluster warm-up", Facebook), or **warm via a replica copy** before cutting over. Add nodes gradually (≤ 5–10 % per step) to cap the miss spike.
- **Node failure**: remove node from ring → its 1/N keys re-hash to neighbours (cold). With a **gutter pool** (§7.4), a small standby pool absorbs the traffic for the failed node's keys with short TTLs, protecting the DB.

### 7.2 Replication & high availability

A cache is disposable, so HA means *miss-rate containment*, not durability.

| Approach | How | Pros | Cons |
|---|---|---|---|
| **None** (Memcached) | Node loss = 1/N misses | Cheapest memory | Cold spike after loss |
| **Primary–replica** (Redis Sentinel/Cluster) | Async replica per primary; automatic failover | Warm failover; read scaling for hot keys | 2× memory; async ⇒ may lose last writes (OK for cache); failover detection lag (seconds) |
| **Replicated pools / "regional pool"** (Facebook) | Hot keys replicated across multiple *clusters* | Spreads hot-key load | Invalidation fan-out cost |
| **Client-side double-write** (mcrouter `PrefixPolicyRoute`/replication) | Write to 2 nodes; read from preferred, fall back | Simple and fast | Doubles write traffic, may diverge |

- **Redis failure detection**: gossip heartbeat → `PFAIL` → `FAIL` when majority of masters agree; replica promoted via election in a few seconds. **Split-brain**: minority partition masters stop accepting writes after `cluster-node-timeout`.
- **Cache-tier rule of thumb**: replicate only what the DB can't survive missing (top 1 % hot keys); accept misses for the tail.

### 7.3 Consistency with the database: races and fixes

Cache-aside has two classic races ([invalidation](../06-caching/03-eviction-and-invalidation.md)):

1. **Stale set race** — Reader R misses, reads DB value v1; Writer W updates DB to v2 and deletes the cache; R then `set`s v1 → cache is stale until TTL.
   **Fix: leases** (Facebook memcache): on a miss, cache returns a *lease token* tied to the key; `set` is accepted only if the token is still valid; a `delete` invalidates outstanding leases. Also rate-limits the thundering herd (only one lease per key per ~10 s).
2. **Delete-then-write ordering** — if the app deletes the key *before* committing, a concurrent reader repopulates the old value. **Rule**: update DB → then delete; use delayed second delete ("delayed double delete") or CDC-driven invalidation if unsure.
- **Cross-region**: writes occur in the master region; replicas' caches are invalidated via the replicated DB stream (so the delete reaches remote regions only after DB replication has applied); remote reads may use a **"remote marker"** to route to master region briefly after a local write to preserve read-your-writes.
- **TTL as the safety net**: every key has a TTL (e.g. 1–60 min) so any missed invalidation self-heals.
- **Versioned keys** (`user:42:v87`) avoid invalidation entirely for immutable-ish data: write new key, switch pointer.

### 7.4 Failure protection patterns: stampede, penetration, avalanche, hot key

| Problem | Meaning | Mitigations |
|---|---|---|
| **Cache stampede / thundering herd** | Popular key expires → thousands of concurrent misses hit DB | Single-flight per key (process-local mutex), **leases/`SET NX` lock** with short TTL, **stale-while-revalidate / refresh-ahead**, probabilistic early expiration (XFetch: recompute with probability rising near expiry) |
| **Cache penetration** | Requests for keys that **don't exist** always miss | **Negative caching** (cache "NULL" for 30–60 s), Bloom filter of valid IDs, input validation |
| **Cache avalanche** | Many keys expire at once, or a node/cluster dies | TTL jitter, staggered warm-up, replicas, multi-level cache, DB protection (rate limit/circuit breaker), **gutter pool** |
| **Hot key** | One key gets e.g. 500 K ops/s → one shard saturates | Replicate hot key to M nodes (`key#0..M-1`, random choice on read, write-all on update), **local L1 in-process cache** (TTL 1–5 s), detect via sampling (`redis --hotkeys`, proxy counters), request coalescing, client-side batching |
| **Big key** | 10 MB values block the event loop | Hard size cap, compress, split into chunks, use CDN/object store |
| **Cold start** | Empty cache after deploy/failure | Pre-warm from replica/snapshot or replay top keys; ramp traffic; keep DB capacity for worst-case miss rate |

**Gutter pool**: a small dedicated pool (~1 % of nodes) that stores entries for keys whose primary node failed, with very short TTL (seconds) — protects the DB without risking long-lived stale data.

### 7.5 Memory management, eviction, and performance internals

- **Eviction policy**: **LRU** (recency), **LFU** (frequency; resists scans, preferred for skewed workloads; Redis LFU uses a probabilistic Morris counter with decay), **FIFO/random** (cheap), **TTL-first**. Exact LRU needs a doubly-linked list + hash map (O(1)) but a global lock; production caches use *segmented LRU* (memcached HOT/WARM/COLD with lock-per-segment, bumping rate-limited to once per 60 s) or *sampled approximate LRU* (Redis samples 5 keys and evicts the worst), and **TinyLFU/W-TinyLFU** (Caffeine, Ristretto) for admission control.
- **Expiry**: lazy (check on access) + active sampling (Redis tests 20 random TTL keys 10×/s; if > 25 % expired repeat), or a timer wheel / background crawler (memcached LRU crawler).
- **Slab rebalancing** to stop calcification; **item compression** for large values (LZ4/zstd, flag in header).
- **Concurrency model**: Memcached = multi-threaded (libevent, per-thread event loops, global item locks striped); Redis = single-threaded command execution → no locks, atomic commands, but one core per shard ⇒ run many shards per machine; use pipelining and `MGET` to amortise RTT.
- **Incast**: a `multiget` of 100 keys across 100 nodes triggers 100 simultaneous responses → switch buffer overflow; mitigations: client-side sliding window limiting outstanding requests, batching per node, UDP for small gets (Facebook), smarter key co-location.
- **Serialisation**: compact (protobuf/flatbuffers/msgpack) beats JSON; store pre-rendered fragments for CPU savings.
- **Persistence (optional)**: RDB snapshots/AOF for warm restart; for a pure cache, prefer *no persistence* (fork stalls, I/O) and rely on replicas.

## 8. Scaling, bottlenecks & failure modes

| Concern | What happens | Mitigation |
|---|---|---|
| Node crash | 1/N keys miss; DB spike | Replica failover (hot tier), gutter pool, DB circuit breaker + rate limit, request coalescing |
| Network partition between app and a shard | Timeouts, retries pile up | Short timeouts (10–50 ms), **no retry storms** (budgeted retries w/ jitter), treat as miss, circuit breaker per node |
| Memory fragmentation / eviction thrash | Hit ratio falls | Monitor `evictions/s`, slab stats, right-size items, raise capacity or TTL |
| Hot shard | p99 spikes | §7.4 hot key defences; add replicas for reads |
| Thundering herd after deploy | All app instances cold | Staggered rollout; persistent local L1; pre-warm |
| Config/topology skew | Clients disagree on ring → duplicate keys & stale data | Versioned topology, atomic rollout, proxies as single source |
| Multi-tenant noisy neighbour | One team's scan evicts others | Namespaced pools or quotas (memory/ops per tenant), separate clusters for critical tenants |
| Security | Unauthenticated Redis exposure | TLS + auth/ACLs, private subnets, never expose to internet |
| 10× scale (20 M ops/s, 50 TB) | ~1 000+ nodes | Multi-cluster "pools" per workload class, front L1/L2 tiers, regional pools with replication, more proxies, per-cluster limits (e.g. ≤ 200 nodes to bound gossip/incast) |

**Observability**: hit ratio (global & per-keyspace), eviction rate, p50/p99/p999 latency, connection count, memory fragmentation, top keys, miss-penalty (DB latency on miss), replica lag, slowlog. Alert on hit-ratio drop > 3–5 pts (usually a deploy or key-format bug).

## 9. Trade-offs & alternatives

| Dimension | Option A | Option B | Notes |
|---|---|---|---|
| Engine | **Memcached** (simple, multithreaded, slab) | **Redis** (rich types, persistence, scripting, cluster) | Memcached for pure KV at extreme throughput/memory efficiency; Redis for data structures, atomic ops, pub/sub |
| Placement | Look-aside (app owns cache logic) | Read-/write-through (cache owns DB access) | Look-aside = flexible, resilient to cache outage; read-through simpler for apps but couples cache to DB |
| Topology | Smart client | Proxy tier | Proxy for large fleets / polyglot orgs |
| Invalidation | TTL only | TTL + explicit delete/CDC | Latter for correctness-sensitive data |
| Write policy | Delete on write | Update on write (write-through) | Delete avoids races; write-through gives always-warm but riskier |
| Availability | No replicas | Replicated hot tier | Cost vs miss storm |
| Hashing | Ring + vnodes | Fixed slots | Slots for operational control |
| Local cache | None | L1 in-process + L2 distributed | L1 absorbs hot keys but adds staleness/consistency issues |

When **not** to cache: low read:write, highly personalised and unique queries, strict read-after-write across users, data that is cheap to compute/fetch relative to cache hop.

## 10. Follow-up questions (with answers)

1. **How do you pick which node stores a key and what happens when a node is added?** Consistent hashing with vnodes (or slot map). Only ~1/N of keys move to the new node; they start cold, so add gradually and/or warm via the old owner.
2. **LRU or LFU?** LRU is simple and good for temporal locality; LFU resists one-time scans and works better for skewed (Zipf) workloads; modern systems (W-TinyLFU) combine admission by frequency with recency windows. Choose via hit-ratio simulation on real traces.
3. **How do you prevent a stampede when a hot key expires?** Single-flight/lease so only one request rebuilds; others wait or get stale data; jittered TTLs; refresh-ahead/probabilistic early recompute.
4. **How do you keep the cache consistent with the DB?** Update DB, then delete key (not set); use CDC-based invalidation for reliability; leases for the stale-set race; TTL as a safety net; accept bounded staleness.
5. **What if a single key gets 1 M req/s?** L1 in-process cache with seconds TTL, replicate the key under N suffixes, serve from multiple nodes, coalesce requests, possibly push to the CDN.
6. **Write-through vs write-behind vs cache-aside?** Cache-aside: lazy, resilient. Write-through: synchronous dual write, consistent but slower. Write-behind: async batching, fastest but risks data loss on crash (needs durability/queue). See [strategies](../06-caching/02-caching-strategies.md).
7. **How do you handle node failure gracefully?** Detect fast (gossip/healthchecks), remove from ring, replicas promote, gutter pool absorbs traffic, DB protected by rate limit + circuit breaker; alert on elevated misses.
8. **Why are clients dangerous at scale?** Connection explosion (apps × nodes), inconsistent topology views, and retry storms. A proxy tier with pooling and a single topology source fixes most.
9. **How do you implement TTL expiry efficiently?** Lazy deletion on access + background sampled/segmented scanning; for huge keyspaces a hierarchical timer wheel; avoid synchronous scanning of everything.
10. **How would you make the cache multi-region?** Regional cache pools, writes to master DB region, replicated DB log drives invalidations to remote caches; use remote markers for read-your-writes; avoid cross-region cache reads on the hot path.
11. **How do you size it?** Working-set bytes × overhead ÷ usable RAM per node; add headroom for skew (2×) and failures (N+2); verify with hit-ratio vs. size curve (miss-ratio curve).
12. **What do you cache negative results for and how long?** Existence checks and 404s for 30–60 s to defeat penetration; shorter than positives so newly created entities appear quickly (or proactively set on create).
13. **Redis single-threaded — is it a bottleneck?** Per shard, yes (CPU-bound at ~100 K ops/s simple). Scale by running multiple shards/cores per host, using pipelining/MGET, I/O threads (6.0+) for network parsing.

## 11. Level calibration

| Level | Expected |
|---|---|
| **Mid** | Explains cache-aside, TTL, LRU, consistent hashing; sizes memory; mentions stampede and invalidation; picks Redis/Memcached. |
| **Senior** | Derives node count and ops/s per node; compares client vs proxy routing; replication/failover trade-offs; leases/CDC invalidation; hot-key & penetration/avalanche protections; slab/eviction internals; observability (hit ratio, evictions). |
| **Staff** | Treats the cache as a *platform*: multi-tenancy, quotas, regional pools, cross-region invalidation, cold-start/capacity plans (DB must survive 0 % hit), cost/benefit (miss-ratio curves, $ per hit), migration/versioned keys, failure-injection, SLOs; can critique Facebook's design choices and know when to avoid caching or replace with materialised views/CDN. |

## 12. Pitfalls / red flags

- ❌ `hash(key) % N` partitioning.
- ❌ No TTL anywhere ("we'll invalidate perfectly").
- ❌ Updating the cache and DB with two uncoordinated writes (lost updates/stale data).
- ❌ Treating the cache as a database: relying on it for durability or as the only copy.
- ❌ Ignoring stampede/penetration/avalanche/hot-key; no DB protection when the cache fails.
- ❌ Retry storms to a failing cache node; unbounded timeouts.
- ❌ Giant values/lists in one key; `KEYS *` / unbounded scans in production.
- ❌ Caching per-user, low-reuse data (waste) or ignoring hit-ratio measurement.
- ❌ Not planning cold start/capacity for the "empty cache" scenario.

## 13. Roadmap concepts used (cross-links) & sources

**In this repo**
- [Caching fundamentals & layers](../06-caching/01-caching-fundamentals-and-layers.md) · [Caching strategies](../06-caching/02-caching-strategies.md) · [Eviction & invalidation](../06-caching/03-eviction-and-invalidation.md) · [Redis & distributed caching](../06-caching/04-redis-and-distributed-caching.md)
- [Sharding](../05-databases/04-sharding-and-partitioning.md) · [Replication](../05-databases/03-replication.md) · [LB algorithms (consistent hashing, power of two choices)](../04-load-balancing-and-app-layer/02-load-balancing-algorithms.md)
- [Back pressure](../07-asynchronism/03-back-pressure.md) · [Resiliency patterns (circuit breaker, bulkhead, retry)](../11-reliability-resiliency-security/02-resiliency-patterns.md) · [Performance anti-patterns: no caching, retry storm](../08-performance-antipatterns/02-compute-and-resource-antipatterns.md)
- [Cache-aside & other data-management patterns](../10-cloud-design-patterns/02-data-management-patterns.md) · [Probabilistic structures (Bloom filters)](../12-distributed-systems-advanced/04-probabilistic-data-structures.md)
- Case studies: [KV store](04-distributed-key-value-store.md) · [URL shortener](01-url-shortener.md) · [Rate limiter](03-rate-limiter.md) · [News feed](10-news-feed-twitter.md)
- **LLD:** [LRU Cache](../../LLD/06-lld-problems/13-lru-cache.md)

**External**
- [Scaling Memcache at Facebook (NSDI 2013)](https://www.usenix.org/system/files/conference/nsdi13/nsdi13-final170_update.pdf) — leases, gutter pools, regional pools, mcsqueal
- [facebook/mcrouter](https://github.com/facebook/mcrouter) · [twitter/twemproxy](https://github.com/twitter/twemproxy) · [Netflix/EVCache](https://github.com/Netflix/EVCache)
- [Redis Cluster specification](https://redis.io/docs/latest/operate/oss_and_stack/reference/cluster-spec/) · [Redis eviction policies](https://redis.io/docs/latest/develop/reference/eviction/)
- [Memcached documentation / wiki](https://docs.memcached.org/)
- [Vattani et al. — Optimal Probabilistic Cache Stampede Prevention (XFetch)](https://cseweb.ucsd.edu/~avattani/papers/cache_stampede.pdf)
- [A Fast, Minimal Memory, Consistent Hash Algorithm (Jump Hash)](https://arxiv.org/abs/1406.2294)
- [TinyLFU: A Highly Efficient Cache Admission Policy](https://arxiv.org/abs/1512.00727) · [Caffeine (Java)](https://github.com/ben-manes/caffeine)
- [system-design-primer — Cache section](https://github.com/donnemartin/system-design-primer#cache) · [ByteByteGo system-design-101](https://github.com/ByteByteGoHq/system-design-101)
