# Caching Fundamentals & Layers

> **Roadmap node(s):** Caching · Client Caching · CDN Caching · Web Server Caching · Database Caching · Application Caching · **Level:** Beginner → Intermediate · **Read time:** ~25 min
> **Prerequisites:** [Latency vs throughput](../01-foundations/04-latency-vs-throughput.md), [Back-of-envelope estimation](../01-foundations/05-back-of-envelope-estimation.md), [CDN](../03-networking-dns-cdn/02-content-delivery-networks.md)

## 1. TL;DR
- A **cache** is a faster, smaller, usually temporary copy of data placed closer to the consumer to cut **latency**, protect the **origin** (DB/service) and raise **throughput**. It works because access patterns have **locality** (temporal and spatial) and are **skewed** (Zipf: ~20% of keys serve ~80% of requests).
- Caches exist at **every layer**: client (browser/app/OS), **CDN/edge**, **reverse proxy/web server**, **application** (in-process or distributed like Redis/Memcached), and **database** (buffer pool, query/result cache).
- Effectiveness is the **hit ratio**: average access time ≈ `h × t_cache + (1−h) × t_origin`. Going from 90% → 99% hit often *10×s* the load reduction on the origin.
- Caching's price is **staleness/consistency** (the two hard problems: invalidation and naming). Decide per data type how stale is acceptable (TTL) and who invalidates.
- Cache **read-heavy, expensive-to-compute, slow-changing, widely shared** data. Don't cache write-heavy, highly personalised, tiny or rarely re-read data.
- Always design for **cache failure** (cold start, stampede) — the system must survive with the cache empty (or at least degrade gracefully).

## 2. Why this matters in interviews
Caching is the single most common "make it fast / scale reads" lever and appears in nearly every case study: [URL shortener](../13-case-studies/01-url-shortener.md), [news feed](../13-case-studies/10-news-feed-twitter.md), [video streaming](../13-case-studies/13-video-streaming-youtube-netflix.md), [distributed cache](../13-case-studies/05-distributed-cache.md), [leaderboard](../13-case-studies/28-leaderboard.md), [CDN](../13-case-studies/32-content-delivery-network.md). Interviewers want to hear **where** you cache (which layers), **what** (keys/values, TTL), **how much** (size/hit-ratio estimate), **how it stays correct** (strategy + invalidation), and **what breaks** (stampede, hot keys, cold start).

## 3. Core concepts (from first principles)

### 3.1 The memory hierarchy idea
Every layer of computing trades **speed vs size vs cost**. Caches exploit it.

| Level | Typical access time | Notes |
|---|---|---|
| CPU L1/L2 cache | ~1–4 ns | KBs–MBs |
| RAM | ~100 ns | GBs; in-process cache lives here |
| Same-datacenter network RTT | ~0.5 ms | Redis/Memcached call: ~0.2–1 ms |
| SSD random read | ~0.1 ms (100 µs) | DB page on SSD |
| HDD seek | ~5–10 ms | |
| Cross-region RTT | ~50–150 ms | CDN edge avoids this |
| Typical DB query (indexed) | ~1–10 ms | Complex join/aggregation: 10 ms–seconds |

(Order-of-magnitude figures; see [latency numbers](../01-foundations/05-back-of-envelope-estimation.md).) A Redis hit (~1 ms) vs an uncached DB query (~10–50 ms) is a 10–50× win; an in-process hit (~100 ns–µs) another 1000×.

### 3.2 Hit ratio and the economics
- **Hit ratio** `h = hits / (hits + misses)`; **miss ratio** `1 − h`.
- **Average latency** = `h·t_hit + (1−h)·(t_hit + t_miss)` (the miss still pays the cache lookup).
- **Origin load** = `(1−h) × request rate`.

Worked: 50,000 read QPS, cache hit 1 ms, DB read 20 ms.
| Hit ratio | Origin QPS | Avg latency |
|---|---|---|
| 0% | 50,000 | 20 ms |
| 80% | 10,000 | 0.8·1 + 0.2·21 = 5.0 ms |
| 95% | 2,500 | 0.95·1 + 0.05·21 = 2.0 ms |
| 99% | 500 | 1.2 ms |
The last 4 points of hit ratio cut DB load 5× — hence tuning TTLs, key design and capacity matters.

### 3.3 Why it works: locality and skew
- **Temporal locality:** recently used data is likely used again.
- **Spatial locality:** neighbours of used data are likely used (prefetch).
- **Popularity skew (Zipf):** a small "head" of items gets most traffic. Caching the top ~1–10% of keys typically gives a very high hit ratio. Sizing rule: cache size ≈ working set of the hot set (hot items × avg size), not the entire dataset.

### 3.4 What is worth caching?
✅ Read-heavy (read:write ≥ ~10:1), expensive to compute/fetch (joins, aggregations, ML scoring, remote API), **tolerates some staleness**, shared across many users (catalog, profile, config, rendered pages, auth tokens/sessions).
❌ Write-heavy or always-changing data, strong-consistency needs (account balance at the moment of transfer), per-request unique results (low reuse), huge objects with low reuse, security-sensitive data without proper keying (cross-user leaks!).

### 3.5 Terms
- **Hit / miss**, **cold cache** (empty), **warm-up**, **working set**.
- **TTL** (time to live), **eviction** (when full), **invalidation** (when source changes) — [file 03](03-eviction-and-invalidation.md).
- **Cache key:** deterministic function of the request (`product:{id}:v3`, include locale, version, tenant). Bad keys = collisions or zero reuse.
- **Local (in-process) vs distributed (shared)** cache — see §4.4.
- **Strategies:** cache-aside, read-through, write-through, write-behind, write-around, refresh-ahead — [file 02](02-caching-strategies.md).

## 4. How it works

### 4.1 Layers of caching (end-to-end)
```mermaid
flowchart LR
  U["User / Browser<br/>(1) Client cache"] --> CDN["(2) CDN / Edge cache"]
  CDN --> RP["(3) Reverse proxy / web server cache<br/>(Nginx, Varnish)"]
  RP --> APP["App server<br/>(4a) In-process cache"]
  APP --> DC[("(4b) Distributed cache<br/>Redis / Memcached")]
  APP --> DB[("(5) Database<br/>buffer pool, query cache, replicas")]
  DB --> DISK[("Disk / SSD page cache")]
```
Each layer **short-circuits** the layers behind it. Put the cache as **close to the user as the data's freshness/personalisation allows**.

### 4.2 Client-side caching
- **Browser/HTTP cache** controlled by response headers:
  - `Cache-Control: max-age=31536000, immutable` — fingerprinted static assets (`app.3f9c1.js`); cache "forever", bust by changing the file name.
  - `Cache-Control: no-cache` — may store, but **must revalidate** before use (conditional request). `no-store` — never store (sensitive).
  - `Cache-Control: public` vs `private` (browser only, not shared caches/CDNs); `s-maxage` (CDN TTL, overrides `max-age` for shared caches); `stale-while-revalidate=60`, `stale-if-error=600` (serve stale while refreshing / during outages).
  - **Validators:** `ETag` / `If-None-Match`, `Last-Modified` / `If-Modified-Since` → server returns `304 Not Modified` with no body (saves bandwidth, not a round trip).
  - `Vary: Accept-Encoding, Accept-Language` tells caches which request headers change the response (incorrect `Vary` = serving wrong variant).
- **Other client caches:** Service Workers / Cache API (offline PWA), `localStorage`/IndexedDB, mobile app caches (images, API responses), OS **DNS cache** ([DNS](../03-networking-dns-cdn/01-domain-name-system.md)).
```mermaid
sequenceDiagram
  participant B as Browser
  participant S as Server
  B->>S: GET /logo.png
  S-->>B: 200 + ETag: "abc", Cache-Control: max-age=60
  Note over B: within 60s: served from cache (no network)
  B->>S: GET /logo.png (after 60s) If-None-Match: "abc"
  S-->>B: 304 Not Modified (no body)
```

### 4.3 CDN caching
- Edge servers (PoPs) near users cache **static** (images, JS, video segments) and increasingly **dynamic/API** responses (short TTL, `s-maxage`). Cut RTT from ~100 ms to ~10–20 ms and offload origin bandwidth.
- **Pull CDN:** edge fetches from origin on first miss; **Push CDN:** you upload content proactively ([CDN file](../03-networking-dns-cdn/02-content-delivery-networks.md)). **Origin shield / tiered caching** collapses many edge misses into one origin fetch.
- **Cache key** = URL (+ selected headers/cookies/query params). Beware: including all query params/cookies → near-zero hit ratio; ignoring needed ones → serving wrong content.
- **Invalidation:** versioned URLs (best), purge APIs (seconds to minutes), surrogate keys/tags.
- Cache the **un-personalised shell** and fetch personal bits via API/edge compute.
- Metrics: cache hit ratio, origin offload %, TTFB.

### 4.4 Web-server / reverse-proxy caching
- **Nginx `proxy_cache`**, **Varnish**, **Apache mod_cache**, API gateways ([API gateway](../04-load-balancing-and-app-layer/05-api-gateway.md)) cache whole responses in front of app servers.
- Useful for rarely-changing HTML/JSON (public pages, catalog endpoints), with `proxy_cache_lock` (request coalescing) and `proxy_cache_use_stale updating` to prevent stampedes.
```nginx
proxy_cache_path /var/cache/nginx levels=1:2 keys_zone=api:100m max_size=10g inactive=10m;
location /api/products/ {
  proxy_cache api;
  proxy_cache_key "$scheme$host$request_uri";
  proxy_cache_valid 200 301 60s;          # TTL
  proxy_cache_lock on;                    # coalesce concurrent misses
  proxy_cache_use_stale error timeout updating http_500 http_502;  # serve stale on failure
  proxy_pass http://app_upstream;
}
```
Also: **fragment/page caching** (cache rendered HTML pieces), **opcode/template caches**.

### 4.5 Application-level caching
Two flavours, usually combined (**L1 + L2**):
| | **In-process (L1)** | **Distributed (L2: Redis/Memcached)** |
|---|---|---|
| Latency | ~100 ns–µs (no network) | ~0.2–1 ms (network) |
| Capacity | Bounded by app heap (hundreds of MB) | Cluster RAM (GBs–TBs) |
| Consistency | Each instance has its own copy → **inconsistent across instances** | One shared copy → consistent |
| Invalidation | Hard (broadcast/pub-sub, short TTL) | Easy (delete key) |
| Survives app restart | No (cold per deploy) | Yes |
| Use for | Config, tiny hot data, feature flags, compiled templates, memoisation (Guava/Caffeine, `functools.lru_cache`) | Sessions, shared hot objects, rate-limit counters, leaderboards ([Redis](04-redis-and-distributed-caching.md)) |
```mermaid
flowchart LR
  R["request"] --> L1{"L1 in-process<br/>(Caffeine/LRU, 30s TTL)"}
  L1 -- hit --> OUT["response"]
  L1 -- miss --> L2{"L2 Redis"}
  L2 -- hit --> FILL["fill L1"] --> OUT
  L2 -- miss --> DB[("DB")] --> FILL2["fill L2 + L1"] --> OUT
```
Typical L1 TTL is short (seconds) to bound staleness without a broadcast mechanism; invalidation messages over pub/sub can shorten it.

### 4.6 Database-level caching
- **Buffer pool / shared buffers** (InnoDB buffer pool, Postgres `shared_buffers` + OS page cache): hot pages in RAM. Rule of thumb: size the **working set** to fit in RAM; hit ratio should be > ~99% for OLTP.
- **Query/result cache:** MySQL's query cache was **removed in 8.0** (invalidation overhead, global mutex); don't rely on it. Postgres has none built in (use app caches or materialized views).
- **Prepared-statement / plan caches** avoid parse/plan cost.
- **Read replicas** are a form of "scaling reads", but data may be stale ([replication](../05-databases/03-replication.md)).
- **Materialized views** & summary tables = precomputed query caches ([denormalization](../05-databases/05-federation-and-denormalization.md)).
- **Index** itself is a cache-like structure; good [indexing](../05-databases/06-sql-tuning-and-indexing.md) reduces the need for external caching.
- DB-provided caches: DynamoDB **DAX** (write-through microsecond cache), Aurora buffer cache survival, Redis in front.

### 4.7 Data-flow decision: where should this data be cached?
```mermaid
flowchart TD
  Q1{"Same for all users<br/>and slow-changing?"} -- yes --> CDN["CDN / edge + browser (max-age, s-maxage)"]
  Q1 -- no --> Q2{"Per-user but<br/>expensive to compute?"}
  Q2 -- yes --> APP["Distributed cache keyed by user<br/>(Redis), short TTL"]
  Q2 -- no --> Q3{"Tiny, hot, tolerates seconds of staleness?"}
  Q3 -- yes --> L1["In-process cache (L1)"]
  Q3 -- no --> DB["Rely on DB buffer pool + indexes"]
```

## 5. Real-world examples
- **Facebook Memcache** ("Scaling Memcache at Facebook", NSDI '13): thousands of memcached servers in front of MySQL, leases to fix stale sets and thundering herds, regional pools, `mcrouter` ([paper](https://www.usenix.org/conference/nsdi13/technical-sessions/presentation/nishtala)).
- **Twitter** built Twemcache/Twemproxy and large Redis timeline caches (home timelines stored in Redis lists).
- **Netflix** uses Open Connect (its own CDN) and **EVCache** (memcached-based, replicated across AZs) for personalization data ([Netflix tech blog](https://netflixtechblog.com/)).
- **Stack Overflow** serves most pages with a small set of servers using multi-layer caching (in-process + Redis) ([Nick Craver's architecture series](https://nickcraver.com/blog/2016/02/17/stack-overflow-the-architecture-2016-edition/)).
- **Amazon CloudFront / Cloudflare / Akamai / Fastly** — edge caching with tiered caches and surrogate-key purge.
- **Reddit, Pinterest** — heavy memcached/Redis caching of rendered listings and graph data.

## 6. Hands-on example

### 6.1 Sizing a cache (back-of-envelope)
Product catalog: 10M products × 2 KB = 20 GB total. Traffic 30k read QPS; assume Zipf, hot 5% (500k products) gets ~85% of traffic.
- Cache just the hot set: 500k × 2 KB = **1 GB** (+ ~30–50% overhead for keys/metadata/fragmentation ≈ 1.5 GB). Two replicas for availability → fits one small Redis node.
- Expected hit ratio ≈ 85% (from hot set) → higher with TTL-based admission of the rest. DB read load drops 30k → ~4.5k QPS.
- If instead you try to cache everything (20 GB) you gain maybe +10 points of hit ratio for 13× memory — usually a poor trade.
- Bandwidth: 30k QPS × 2 KB = 60 MB/s = ~480 Mbps → needs a ≥ 1 Gbps NIC; a single-node Redis (~100k+ simple ops/s) is OK; use client-side L1 for the very hottest keys to cut network.

### 6.2 Python: in-process memoisation vs distributed (concept)
```python
from functools import lru_cache

@lru_cache(maxsize=10_000)             # in-process L1 (per process, no TTL!)
def get_country_name(code: str) -> str:
    return db.query("SELECT name FROM countries WHERE code=%s", code)

get_country_name.cache_info()          # CacheInfo(hits=..., misses=..., maxsize=10000, currsize=...)
```
`lru_cache` has **no TTL** and is **per process** — fine for reference data, dangerous for mutable data. For TTL caching use `cachetools.TTLCache` or Caffeine; for shared caching use Redis ([file 04](04-redis-and-distributed-caching.md)). A full cache-aside/LRU/LFU demo is in [caching strategies](02-caching-strategies.md) and [eviction & invalidation](03-eviction-and-invalidation.md).

### 6.3 HTTP caching headers cheat-set
```
# Static, fingerprinted asset
Cache-Control: public, max-age=31536000, immutable
# HTML page (always revalidate; fast 304s)
Cache-Control: no-cache
ETag: "9f2c1"
# Public API listing, CDN 60s, browser 10s, serve stale during refresh
Cache-Control: public, max-age=10, s-maxage=60, stale-while-revalidate=30
# Personalised/sensitive
Cache-Control: private, no-store
Vary: Authorization
```

## 7. Trade-offs & decision guide
| Layer | Latency win | Staleness control | Scope | Best for |
|---|---|---|---|---|
| Browser | Eliminates network | Poor (can't purge) → use versioned URLs | Single user | Static assets, immutable API data |
| CDN/edge | Saves WAN RTT | Purge/TTL | All users in a region | Static, public, media, cacheable APIs |
| Reverse proxy | Saves app work | TTL/purge | All users | Public pages/endpoints |
| In-process | Fastest | Per-instance inconsistent | One instance | Config, tiny hot data |
| Distributed (Redis/Memcached) | Saves DB | Explicit invalidate/TTL | All app instances | Session, objects, counters |
| DB buffer pool | Saves disk | Automatic (always consistent) | DB | Everything, transparently |

General principle: **cache at the highest (closest-to-user) layer where correctness permits**, add layers for different data classes — don't cache the same thing in four layers without a reason (multiplies staleness).

## 8. Common pitfalls & anti-patterns
- ❌ Caching without a **TTL or invalidation plan** → stale forever.
- ❌ **Cache as source of truth** with no durable backing store (unless intentionally; see Redis persistence).
- ❌ **Caching personalised data in a shared cache** (CDN/proxy) without `Vary`/`private` → leaks one user's data to another. Real incidents have occurred.
- ❌ **Over-keying** (including timestamps/session IDs in the key → 0% hits) or **under-keying** (missing locale/tenant → wrong data).
- ❌ Ignoring **cold-start**: deploying/failing over an empty cache stampedes the DB ([file 03](03-eviction-and-invalidation.md)).
- ❌ Caching **errors/nulls** for too long (a transient 500 served for an hour).
- ❌ Huge objects/serialization costs exceeding the DB query cost.
- ❌ Multiple layers each with long TTLs → data stays stale for sum of TTLs.
- ❌ Not monitoring hit ratio, eviction rate, memory, latency percentiles.
- ⚠️ Using MySQL's removed query cache assumptions; relying on `lru_cache` in multi-process servers for mutable data.

## 9. Interview question bank
| # | Question | Level | Where it shows up | What a strong answer covers |
|---|---|---|---|---|
| 1 | What is caching and why does it help? | Beginner | Warm-up | Locality, latency, origin offload, hit ratio |
| 2 | Where can you cache in a web system? | Beginner | Roadmap nodes | Client, CDN, proxy, app (L1/L2), DB |
| 3 | What is cache hit ratio? How do you improve it? | Beginner | Capacity | Formula; keys, TTL, size, warm-up, prefetch |
| 4 | Explain `Cache-Control`, `ETag`, `max-age`, `no-cache` vs `no-store` | Intermediate | Web perf | Revalidation, 304, immutable assets |
| 5 | How do you cache dynamic/personalised content? | Intermediate | News feed, e-comm | Cache the shell, per-user keys, `private`, edge compute |
| 6 | In-process vs distributed cache — when each? | Intermediate | Design | Latency vs consistency, L1+L2 |
| 7 | What would you NOT cache? | Beginner | Judgement | Write-heavy, strong consistency, low reuse, sensitive |
| 8 | How do you size a cache? | Intermediate | Capacity | Hot-set, Zipf, item size, overhead, replicas |
| 9 | How do you invalidate CDN content? | Intermediate | CDN | Versioned URLs, purge, surrogate keys, TTL |
| 10 | Does the DB already cache? Do you still need Redis? | Intermediate | DB design | Buffer pool vs result cache, network round trips, offloading CPU |
| 11 | Why did MySQL remove the query cache? | Advanced | DB depth | Coarse invalidation, mutex contention, scalability |
| 12 | How would you cache a rendered page that includes user info? | Intermediate | Web | ESI/fragment caching, client-side hydration |
| 13 | What is `stale-while-revalidate`? | Intermediate | HTTP | Serve stale instantly, refresh in background |
| 14 | Average latency with 95% hit ratio, 1 ms hit, 20 ms miss? | Beginner | Math | 0.95·1 + 0.05·21 ≈ 2 ms |
| 15 | How do you warm a cache before launch / after failover? | Advanced | Ops | Replay top keys, gradual traffic, snapshot restore, request coalescing |
| 16 | A bug shows user A's data to user B via cache. Likely causes? | Advanced | Security/debug | Missing user in key/`Vary`, shared CDN cache of private response |
| 17 | How do you measure whether caching is worth it? | Intermediate | Engineering judgement | Hit ratio, origin QPS saved, cost, complexity, p99 |

## 10. Worked answers

### Q2/Q5: Design the caching for a product page (global traffic, personalised "recommended for you" and price)
**Model answer.** I split the page by *data class* and cache each at the right layer:
1. **Static assets** (JS/CSS/images): fingerprinted filenames, `Cache-Control: public, max-age=31536000, immutable`, served by CDN → ~100% hit, zero origin load.
2. **Product HTML shell/product details** (same for everyone, change a few times/day): CDN with `s-maxage=60`, `stale-while-revalidate=300`; on product edit, publish an event → purge by **surrogate key** `product:123`. Or server-side render with Redis fragment cache keyed `product:123:v7:en-US`.
3. **Price/inventory** (changes often, correctness matters at checkout): short TTL (5–30 s) in Redis for display; **checkout re-reads the DB** (authoritative). Accept slightly stale display.
4. **Personalised recommendations:** precomputed offline per user, stored in Redis `rec:{userId}` (TTL ~1 h), fetched by client after page load via API (`Cache-Control: private, max-age=60`). Never in CDN.
5. **App layer:** L1 in-process cache (Caffeine, 5–10 s) for tiny hot data (currency rates, feature flags) to avoid even Redis hops.
6. **DB:** buffer pool sized for the working set + read replicas for misses.
Estimates: 100k page views/s peak; CDN hit 95% on shell → origin 5k/s; Redis hit 90% on details → DB 500 QPS. Monitoring: hit ratio per layer, origin offload, p99; alert on hit-ratio drop (deploy/purge storms).

**Follow-ups**
- *"Seller changes price — buyers see old price?"* → bounded staleness (≤30 s) acknowledged in UX; checkout validates; push-invalidate Redis key on price change event.
- *"CDN purge fails?"* → TTL is the safety net; versioned URLs for assets avoid purge dependency.

### Q8: Size the cache for a 10M-item catalog at 30k QPS
**Model answer.** Item 2 KB; total 20 GB. Skewed access → measure/assume hot set share: top 5% (500k items) ≈ 85% of requests. Hot-set memory 500k × 2 KB = 1 GB; with ~40% overhead (keys, Redis dict, fragmentation) ≈ 1.4 GB; headroom to 2–3 GB so eviction isn't constant; replicas for HA (primary + replica, 2 AZs). Hit ratio ≈ 85–90%, DB QPS ≈ 3–4.5k (vs 30k). Network: 30k × 2 KB = 60 MB/s — fine. Validate with the actual access log: compute the cumulative request-share curve vs. unique keys (the "miss-ratio curve"), then pick the knee where marginal hit gain per GB flattens. After launch, monitor `keyspace_hits/(hits+misses)`, `evicted_keys`, `used_memory`; if evictions climb while hit ratio drops, add memory or shrink TTLs/object sizes (compression, fewer fields).

**Follow-ups**
- *"What if the distribution is uniform?"* → caching helps little; must scale the DB (replicas/shards) or precompute.
- *"Compress values?"* → trade CPU for memory; typically 2–5× for JSON with LZ4/zstd.

### Q16: A user saw another user's account page. Debug.
**Model answer.** Highly suspicious of a **shared cache holding a private response**. Check in order: (1) CDN/reverse-proxy config: is the endpoint cacheable? Response headers `Cache-Control: public` or missing `private/no-store`? A proxy that caches responses by URL only while the response depends on `Cookie`/`Authorization` (no `Vary`, no cache-key inclusion) will serve the first user's page to later users. (2) Application cache keys: `profile:{id}` built from a request-scoped variable that was shared/mutable (thread-local race, global variable). (3) Cache poisoning via a shared connection or reused buffer. Immediate mitigation: purge the CDN/proxy cache, set `Cache-Control: private, no-store` on authenticated endpoints, bypass cache on requests with auth cookies; add the user/tenant id to keys; add automated tests asserting headers for authenticated routes; review logs for impacted users (security incident process).

**Follow-ups**
- *"How to prevent in the future?"* → default-deny caching for authenticated routes (opt in), integration tests with two users, CDN rules that bypass on `Authorization`/session cookie.

## 11. Interviewer's perspective
- **Probing:** do you place caches deliberately, quantify benefit, and understand correctness/failure implications?
- 🟢 **Green flags:** names layers and what goes where; calculates hit ratio impact and sizing; knows HTTP caching headers; distinguishes L1/L2; mentions invalidation and staleness budget; thinks about cold start and stampede; separates public vs personalised data.
- 🔴 **Red flags:** "add Redis" with no key/TTL/strategy; caches everything; no invalidation story; cache as the only copy; ignores personalised-data leaks; no numbers.
- **Chain:** "Where would you cache?" → "How big?" → "What if it's empty?" → "How does it stay fresh?" → "What about hot keys?" → "What if Redis goes down?"

## 12. Cheat sheet
- Cache = **faster copy closer to the consumer**; wins by locality + skew.
- `avg = h·t_hit + (1−h)(t_hit + t_miss)`; origin load = `(1−h)·QPS`.
- Layers: **browser → CDN → proxy → app (L1/L2) → DB buffer pool**.
- Static: fingerprint + `max-age=1y, immutable`. HTML: `no-cache` + ETag. Private: `private, no-store`.
- `no-cache` ≠ `no-store`. `s-maxage` = shared caches; `stale-while-revalidate` hides refresh latency.
- L1 is fast but inconsistent across instances; L2 is shared and consistent.
- Cache the **hot set**, not the dataset; size with the miss-ratio curve.
- Include **user/tenant/locale/version** in keys when the response depends on them.
- Design for the **empty cache** (cold start) and for cache outages.

## 13. Further reading
- [MDN — HTTP caching](https://developer.mozilla.org/en-US/docs/Web/HTTP/Caching)
- [RFC 9111 — HTTP Caching](https://www.rfc-editor.org/rfc/rfc9111)
- [Scaling Memcache at Facebook (NSDI '13)](https://www.usenix.org/conference/nsdi13/technical-sessions/presentation/nishtala)
- [AWS — Caching best practices](https://aws.amazon.com/caching/best-practices/)
- [System Design Primer — Cache](https://github.com/donnemartin/system-design-primer#cache)
- Next: [Caching strategies](02-caching-strategies.md) · Index: [README](README.md)
