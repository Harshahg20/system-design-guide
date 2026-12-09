# Design a URL Shortener (bit.ly / TinyURL)

> **Difficulty:** Easy–Medium · **Frequently reported at:** Google, Meta, Amazon, Microsoft, Uber (the single most common warm-up HLD question; also a staple of Grokking / ByteByteGo / Hello Interview lists) · **Time budget:** 45 min
> **Roadmap topics exercised:** [Back-of-envelope estimation](../01-foundations/05-back-of-envelope-estimation.md) · [SQL vs NoSQL](../05-databases/01-sql-vs-nosql.md) · [Sharding](../05-databases/04-sharding-and-partitioning.md) · [Caching strategies](../06-caching/02-caching-strategies.md) · [ID generation](../12-distributed-systems-advanced/05-distributed-locking-and-id-generation.md) · [Message queues](../07-asynchronism/01-message-queues.md)
> **Related:** [Pastebin](02-pastebin.md) (same key-generation problem, big blobs) · [Unique ID generator](06-unique-id-generator.md) · [Rate limiter](03-rate-limiter.md)

## 1. Problem statement & clarifying questions

> "Design a service that takes a long URL and returns a short alias. When users hit the short URL they are redirected to the original."

It looks trivial (a hash map!). The interview is really about **(a)** generating short unique keys without collisions at scale, **(b)** a 100:1 read-heavy workload served from cache, and **(c)** the little product decisions (301 vs 302, expiry, analytics) that have real engineering consequences.

**Questions to ask the interviewer**

| Group | Question | Assumption I will state |
|---|---|---|
| Scope | Only create + redirect, or also analytics, custom aliases, expiry, link editing? | Create, redirect, custom alias, expiry, basic click analytics. No link editing. |
| Scale | How many new URLs/month and what read:write ratio? | **500 M new URLs / month**, **100 : 1** reads to writes |
| Retention | How long do links live? | Default 5 years; user-set expiry supported |
| Keys | Max length of short key? Are keys guessable/sequential allowed? | ≤ 7 chars `[a-zA-Z0-9]`; **non-guessable** preferred |
| Users | Anonymous allowed? Auth? | Anonymous creation with API key rate limit; registered users own links |
| Consistency | Is a just-created link allowed to be unavailable for a second? | Read-your-writes for the creator; eventual elsewhere is OK |
| Availability | Is redirect more critical than create? | Yes. Redirect availability 99.99 %, create 99.9 % |
| Abuse | Phishing/malware handling? | Out of scope for depth, mention a scan pipeline |

## 2. Requirements

**Functional (in scope)**
1. `shorten(longUrl, [customAlias], [expiry])` → short URL.
2. `redirect(shortKey)` → HTTP redirect to long URL.
3. Optional custom alias; unique across system.
4. Expiry (TTL) and manual deletion.
5. Click analytics (count, referrer, country, device) — **asynchronous, approximate OK**.

**Out of scope:** link previews, QR codes, A/B-split links, user-management UI, malware scanning internals.

**Non-functional**

| Property | Target | Why |
|---|---|---|
| Redirect latency | p99 < 50 ms server-side | It sits in front of every click; users feel it |
| Availability | 99.99 % reads | A dead short link is a dead marketing campaign |
| Durability | Never lose a mapping | A lost mapping is permanent breakage of links already printed/shared |
| Consistency | Eventual for reads is fine; **uniqueness of key is strict** | Two long URLs on the same key is a correctness (and security) bug |
| Unpredictability | Keys not enumerable | Prevents scraping of private links |

## 3. Capacity estimation

Do the arithmetic out loud (see [estimation recipes](../01-foundations/05-back-of-envelope-estimation.md)).

**Traffic**
- New URLs: 500 M / month ÷ (30 × 86 400 s ≈ 2.59 M s) ≈ **193 ≈ 200 writes/s** average.
- Reads: 100 × 200 = **20 000 redirects/s** average.
- Peak (assume 2×–3× average, viral events): **~50 K reads/s**, ~500 writes/s.
- Reads per day: 20 000 × 86 400 ≈ **1.7 B redirects/day**.

**Storage (5 years)**
- URLs stored: 500 M × 12 × 5 = **30 B records**.
- Per-record size: short key 7 B + long URL avg 200 B (cap 2 KB) + user_id 8 B + created/expiry 16 B + overhead ≈ **~300 B** (call it 500 B to include indexes/replication metadata).
- Raw: 30 B × 500 B = **15 TB**; with replication factor 3 → **45 TB**. Easily spread over tens of commodity nodes — storage is *not* the hard part.

**Key-space check**
| Length | Charset | Combinations |
|---|---|---|
| 6 | base62 | 62⁶ ≈ 5.7 × 10¹⁰ (57 B) — enough for 30 B but only 1.9× headroom |
| **7** | base62 | 62⁷ ≈ **3.5 × 10¹²** (3.5 T) — 116× headroom for 30 B keys ✅ |
| 8 | base62 | 62⁸ ≈ 2.2 × 10¹⁴ |

7 characters gives lots of room even if we skip some keys (reserved words, offensive strings, collision gaps).

**Bandwidth**
- Redirect response is ~ 300–500 B of headers → 20 K × 0.5 KB = **10 MB/s** egress (peak 25 MB/s). Trivial.
- Ingress for writes: 200 × 0.5 KB = 100 KB/s. Trivial.

**Cache sizing (80/20 rule)**
- 1.7 B reads/day; assume the hottest 20 % of daily *distinct* URLs account for 80 % of traffic.
- Cache record ~ 300 B (key + long URL + expiry). If ~ 20 % of 1.7 B ≈ 340 M distinct hot keys/day → 340 M × 300 B ≈ **100 GB**. That fits in a small Redis/Memcached cluster (e.g. 6 × 32 GB nodes with replicas). In practice the real hot set is much smaller (heavy skew), so 50–100 GB is conservative.

**Summary**: ~20 K reads/s, 200 writes/s, 15 TB. Read-dominated, small records, key-value access → the textbook case for *cache + NoSQL/partitioned KV*.

## 4. API design

REST, JSON. Auth via `Authorization: Bearer <token>` or `X-API-Key`; anonymous limited by IP.

```http
POST /v1/urls
Idempotency-Key: 7f3b1c2e-...            # optional; same key => same short URL
Content-Type: application/json

{ "long_url": "https://example.com/a/very/long?x=1",
  "custom_alias": "summer-sale",          // optional, 4-32 chars [a-zA-Z0-9_-]
  "expires_at": "2027-12-31T00:00:00Z" }  // optional

201 Created
{ "short_key": "aZ3kP9x",
  "short_url": "https://sho.rt/aZ3kP9x",
  "long_url": "https://example.com/a/very/long?x=1",
  "expires_at": "2027-12-31T00:00:00Z" }

409 Conflict   (custom alias taken)
400 Bad Request (invalid URL / blocked domain)
429 Too Many Requests (rate limited; Retry-After header)
```

```http
GET /{short_key}                           # the hot path
301/302 Found
Location: https://example.com/a/very/long?x=1
Cache-Control: private, max-age=...        # only for 301 / if we allow caching
404 Not Found  (unknown)    410 Gone (expired / deleted)
```

```http
DELETE /v1/urls/{short_key}                 # owner only  -> 204
GET    /v1/urls/{short_key}/stats?from=...&to=...&granularity=day -> clicks, referrers, countries
GET    /v1/users/me/urls?cursor=<opaque>&limit=50                 # cursor pagination, not offset
```

**Design notes**
- **Idempotency**: client retries on timeout must not create duplicates → accept an `Idempotency-Key` (stored 24 h) or derive a deterministic key from `(user_id, long_url)` (see §7.1). See [idempotent operations](../07-asynchronism/04-idempotent-operations.md).
- **Validation**: parse and normalise the URL (scheme must be http/https, strip fragments if desired, lowercase host, length ≤ 2 KB), reject self-referencing links (`sho.rt` → `sho.rt`) to avoid redirect loops.
- **Cursor pagination** for listing: stable under inserts, O(1) with an index on `(user_id, created_at)`.

## 5. Data model

**Access patterns**: (1) get by `short_key` (99 % of traffic), (2) insert with uniqueness on `short_key`, (3) list by user, (4) expire old rows. No joins, no multi-row transactions, trivially key-addressable → **a partitioned KV/wide-column store (DynamoDB, Cassandra, or sharded MySQL/Postgres)** fits. A single relational DB would also work up to ~ a few TB with read replicas; we pick NoSQL for easier horizontal scaling to 30 B rows. See [SQL vs NoSQL](../05-databases/01-sql-vs-nosql.md) and [NoSQL types](../05-databases/02-nosql-types.md).

```text
Table: url_mapping            -- PK = short_key  (hash partition key, high cardinality, uniform)
  short_key     VARCHAR(10)   PRIMARY KEY (partition key)
  long_url      VARCHAR(2048)
  user_id       BIGINT        NULL
  created_at    TIMESTAMP
  expires_at    TIMESTAMP     NULL          -- also used as native TTL in DynamoDB/Cassandra
  is_custom     BOOLEAN
  status        ENUM(active, disabled, malware)

Table: user_urls  (secondary access pattern; GSI in Dynamo / separate table in Cassandra)
  user_id       BIGINT        partition key
  created_at    TIMESTAMP     clustering key (DESC)
  short_key     VARCHAR(10)

Table: click_events  (append-only, in a column store / Kafka -> ClickHouse/Druid, NOT in the hot DB)
  short_key, ts, country, referrer, user_agent_hash, ip_hash

Table: key_ranges (only if using counter-range allocation; lives in ZooKeeper/etcd or a tiny DB)
  range_id, start, end, owner_node, leased_until
```

**Partition key choice:** `short_key` — random-looking base62 keys spread uniformly, so there are no hot partitions *by construction* (unless one link goes viral → handle with cache, see §8). If we used a sequential counter and **range**-partitioned on it, the newest range would be a write hot-spot; hash-partition it. See [sharding](../05-databases/04-sharding-and-partitioning.md).

**Indexes:** unique on `short_key` (the PK), secondary on `(user_id, created_at)`, sparse index on `expires_at` for the cleanup sweeper if the store has no native TTL.

## 6. High-level architecture

```mermaid
flowchart LR
    C["Client / Browser"] --> CDN["CDN / Edge (optional cache of 301s)"]
    CDN --> LB["L7 Load Balancer"]
    LB --> RS["Redirect Service (stateless)"]
    LB --> WS["Write / Shorten Service (stateless)"]
    RS --> CACHE[("Redis Cluster: short_key -> long_url")]
    RS -->|"miss"| DB[("URL Store: sharded KV / NoSQL")]
    RS -->|"async click event"| K[["Kafka: clicks topic"]]
    WS --> RL["Rate Limiter"]
    WS --> KGS["Key Generation Service (range allocator)"]
    KGS --> ZK[("ZooKeeper / etcd: range leases")]
    WS --> DB
    WS -->|"populate on create (optional)"| CACHE
    K --> AGG["Stream Aggregator (Flink/Spark)"]
    AGG --> OLAP[("Analytics store: ClickHouse / Druid")]
    SW["Expiry Sweeper (cron)"] --> DB
```

**Write path (`POST /v1/urls`)**
1. LB → Shorten Service; rate limiter checks API key/IP ([rate limiter case study](03-rate-limiter.md)).
2. Validate + normalise the URL; optional blocklist/Safe-Browsing check.
3. If `custom_alias`: conditional insert `IF NOT EXISTS`; 409 on conflict.
4. Else obtain the next key from the node-local **pre-allocated range** (counter) → base62 encode (+ optional bijective scramble, §7.1).
5. Conditional write `(short_key → long_url, …)` to the store (replicated to a quorum).
6. Return 201. Optionally warm the cache.

**Read path (`GET /{key}`)**
1. (Optional) CDN/edge returns cached 301.
2. Redirect Service looks up Redis. **Hit (~95 %+)** → reply with `Location`.
3. **Miss** → read DB (single-partition get), populate cache with TTL = min(expiry, 24 h), reply. Use request coalescing to avoid stampedes ([eviction & invalidation](../06-caching/03-eviction-and-invalidation.md)).
4. If not found / expired → 404 / 410. **Negative-cache** misses for ~60 s to blunt scanners.
5. Emit a click event to Kafka **after** responding (fire-and-forget; never block the redirect on analytics).

## 7. Deep dives

### 7.1 Key generation — the heart of the problem

Goal: globally unique, short (≤ 7), ideally non-guessable, generated at ≥ 500/s with no single point of failure.

| Approach | How | Pros | Cons |
|---|---|---|---|
| **A. Hash the URL** (MD5/SHA-256 → base62 → first 7 chars) | `base62(md5(long_url))[:7]` | Stateless; same URL → same key (free dedupe) | **Collisions** (truncation to 42 bits → birthday bound: ≈ 1.18·√(62⁷) ≈ 2.2 M keys already gives a ~50 % chance of *some* collision); need check-and-retry loop with salt; the check is a DB read per write |
| **B. Random key + check** | Random 7 chars; conditional insert; retry on conflict | Non-guessable; simple | Collision probability grows with fill; at 30 B/3.5 T ≈ 0.9 % fill still tiny, but each write needs a conditional insert (we need that anyway) |
| **C. Global counter → base62** | Atomic `INCR` (Redis/DB sequence) → encode | Zero collisions; short keys early | **Sequential = guessable/enumerable**; single counter is a bottleneck/SPOF |
| **D. Counter ranges via ZooKeeper (chosen)** | Each app server leases a block of e.g. 1 M IDs from ZK/etcd; hands them out locally; encodes → base62 | No per-write coordination; no collisions; survives ZK outage for a while | Gap in IDs if a server dies (fine: 3.5 T key space); still sequential → apply a **bijective scramble** |
| **E. Pre-generated key pool (KGS)** | Offline job fills `unused_keys`; servers fetch batches, mark used | Fast; non-guessable if keys random | Extra DB, must hand each key out exactly once (lock/transaction), batch loss on crash |
| **F. Snowflake-style 64-bit ID → base62** | 41 b time + 10 b worker + 12 b seq → ~11 base62 chars | No coordination at all | Too long (11 chars) for a "short" URL |

**Chosen design: D + scramble.**

```text
 ZooKeeper path /ranges/next = 4_000_000_000
 Server S1 does CAS: take [4_000_000_000, 4_001_000_000)  -> next = 4_001_000_000
 S1 serves keys locally: id = counter++     (AtomicLong, no network)
 When 80% consumed, pre-fetch next range asynchronously.

 key = base62( permute(id) )      # permute = invertible mixing, e.g. multiply by a large odd
                                  # constant mod 62^7 or a 4-round Feistel network on 42 bits
```

- **Why scramble?** `id` is sequential so `base62(id)` yields `aaaaab`, `aaaaac` … trivially enumerable. A *bijection* on `[0, 62⁷)` keeps uniqueness (no collisions, no DB check needed) but looks random. Example: `perm(x) = (x × 2 654 435 761 + 12 345) mod 62⁷` works if the multiplier is coprime with 62⁷ (it is odd and not divisible by 31, so ✔). A Feistel network gives stronger mixing; for enumeration resistance choose a secret key.
- **Base62 encode**: repeatedly `x % 62`, map to `[0-9a-zA-Z]`, left-pad with `0` to fixed length.

```python
ALPHABET = "0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ"
N = 62 ** 7
MULT, ADD = 2_654_435_761, 12_345          # gcd(MULT, 62**7) == 1

def to_key(counter: int) -> str:
    x = (counter * MULT + ADD) % N         # bijection on [0, N)
    out = []
    for _ in range(7):
        x, r = divmod(x, 62)
        out.append(ALPHABET[r])
    return "".join(reversed(out))
```

- **Custom aliases** live in the same namespace: reject aliases that match the 7-char generated format *or* reserve a prefix, otherwise a custom alias could collide with a future generated key. Simple rule: generated keys are exactly 7 chars; custom aliases must be 4–6 or 8–32 chars (or contain `-`/`_`).
- **Collision handling** (for hash/random variants, and as defence in depth): conditional write `PUT IF NOT EXISTS`; on conflict re-derive with a different salt (`hash(long_url + attempt)`) up to N times, then fall back to the counter.
- **Deduplication question**: should the same long URL yield the same short URL? Per-user dedupe is a product decision. If required, keep a secondary index `hash(user_id, long_url) → short_key`; otherwise allow duplicates (also gives per-campaign analytics: the same URL shared on 5 channels needs 5 distinct short links).
- **Failure**: if ZK is unreachable, servers keep serving from their remaining local range (e.g. 1 M keys ≈ 33 min at 500/s) — a nice talking point. See [ID generation](06-unique-id-generator.md) and [distributed locking / ranges](../12-distributed-systems-advanced/05-distributed-locking-and-id-generation.md).

### 7.2 Redirect semantics: 301 vs 302 (vs 307/308)

| Code | Meaning | Browser caches? | Effect on us |
|---|---|---|---|
| **301 Moved Permanently** | Resource has a new permanent URI | **Yes, aggressively** (possibly forever) | Fewer hits on our servers, lower latency for repeat visitors, but we **lose click analytics** for repeat visits and cannot change/expire/delete the target — the browser won't ask again |
| **302 Found** (temporary) | Temporary redirect | No (unless `Cache-Control` says so) | Every click hits us → accurate analytics, instant takedown/expiry/edit; costs more capacity |
| 307 / 308 | Like 302 / 301 but **method-preserving** (POST stays POST) | 307 no, 308 yes | Only matters for non-GET short links |

**Decision**: **302** (or 301 with a short `Cache-Control: max-age=…`) because analytics, expiry and takedown (phishing!) are core product features; 20 K QPS is cheap. Offer 301 as a premium/"permanent link" option for SEO use cases, because 301s pass link equity to the target while 302s historically don't. State it as a conscious trade-off, not a default.

### 7.3 Caching the read path

- **Cache-aside** with Redis cluster; key `short_key`, value `long_url|expires_at|status`. Details in [caching strategies](../06-caching/02-caching-strategies.md) and [Redis](../06-caching/04-redis-and-distributed-caching.md).
- **Eviction**: LRU (or LFU, which keeps viral links resident under scan traffic) with a TTL. Memory target ≈ 100 GB (§3).
- **Hit rate maths**: with 95 % hit rate, DB load = 5 % × 20 K = 1 K reads/s — a single replica set could do it. At 99 % it is 200/s.
- **Thundering herd** on a newly viral key: single-flight per key inside each redirect node (`sync.Once`/in-process lock) + jittered TTL; optionally a second tier of in-process LRU (~10 K hottest keys, TTL 5–10 s) to absorb a hot key before it reaches Redis.
- **Invalidate on delete/disable**: write path deletes the key from Redis and publishes an invalidation message; since 302 bypasses browsers' caches this takes effect within seconds.
- **CDN**: for 301 links, an edge cache absorbs the global long tail; for 302 with analytics, edge workers can serve the redirect *and* log the click at the edge (Cloudflare Workers/Lambda@Edge style). See [CDN](../03-networking-dns-cdn/02-content-delivery-networks.md).

### 7.4 Analytics pipeline (keep it off the hot path)

```mermaid
flowchart LR
    R["Redirect Service"] -->|"async, batched, lossy-OK"| K[["Kafka: click_events (partition by short_key)"]]
    K --> S["Flink / Spark Streaming: 1-min tumbling windows"]
    S --> R1[("Real-time counters: Redis / Druid")]
    K --> L[("Data lake (Parquet on S3)")]
    L --> B["Daily batch: dedupe bots, geo-enrich"] --> W[("Warehouse / ClickHouse")]
```

- The redirect handler writes to an in-memory buffer; a background thread flushes batches to Kafka (`acks=1`, at-least-once). If Kafka is down we **drop or spool to local disk**, never fail the redirect.
- Partition by `short_key` so a stream task owns all events for a link and can keep per-link counters (count-min sketch / HyperLogLog for unique visitors — see [probabilistic structures](../12-distributed-systems-advanced/04-probabilistic-data-structures.md)).
- Bot filtering, geo-IP, user-agent parsing happen downstream, not inline.
- Exactly-once not required; counters are *approximate*, reconciled by the daily batch ("lambda-ish" architecture).

### 7.5 (Short) Expiry & cleanup
- Prefer native TTL (DynamoDB TTL, Cassandra `USING TTL`). Otherwise a **lazy** check on read (`expires_at < now` → 410, delete async) plus a low-priority **sweeper** that scans an index on `expires_at` in small batches.
- **Key reuse**: do *not* recycle expired keys immediately (stale caches/bookmarks would point to the wrong site); quarantine for e.g. 6–12 months or never recycle (the key space is huge).

## 8. Scaling, bottlenecks & failure modes

| Concern | What happens | Mitigation |
|---|---|---|
| **Hot key** (viral link, 500 K req/s) | One cache shard/partition melts | In-process L1 cache, replicate hot key across cache nodes (key suffix `#0..#N`), CDN for 301 |
| **Cache stampede** after Redis node failure | DB gets 20 K×(share) reads at once | Single-flight, request coalescing, consistent hashing so only 1/N keys move, stale-while-revalidate, circuit-break DB with load shedding |
| **Cache penetration** (scanners hitting random keys) | All misses go to DB | Negative caching, Bloom filter of existing keys in front of DB (30 B keys × 10 bits ≈ 37 GB — shardable; or per-partition filters), rate limit per IP |
| **DB partition loss** | Subset of keys unavailable | RF = 3 across AZs; quorum reads/writes; cache serves the hot subset |
| **ZooKeeper outage** | Cannot lease new ranges | Local range buffer (≈ 30+ min), alert at < 20 % remaining, 3/5-node ZK ensemble across AZs |
| **App-server crash holding a range** | Unused IDs lost | Acceptable (gaps are free); never re-issue |
| **Region failure** | Whole region gone | Multi-region active-active reads with async replication; writes to home region or per-region key prefix (see below) |
| **Abuse** (spam/phishing) | Reputation damage, blocklists | Rate limit creation, URL reputation scan (async), report-abuse → status=`disabled` + cache purge |
| **Data growth** | 15 TB → 150 TB at 10× | Add partitions (consistent hashing/range split), TTL, cold-tier old mappings |

**At 10×** (200 K reads/s, 2 K writes/s): the cache layer scales out first (it is the hot path), then Kafka partitions for analytics; the KV store itself barely notices because 95 %+ is absorbed. The first genuine bottleneck is usually the **analytics ingestion** and **hot keys**, not storage.

**Multi-region**: give each region its own key range / region prefix bit so keys never collide across regions; replicate mappings asynchronously (each key is write-once, so there are no conflicting updates — a lovely property: the data is effectively an immutable log, which makes replication and caching trivially safe). Only `disable/delete` mutate state, and those can be last-writer-wins with tombstones.

## 9. Trade-offs & alternatives

| Decision | Chosen | Alternative | When the alternative wins |
|---|---|---|---|
| Key generation | Range-leased counter + bijective scramble | Random + conditional insert | Tiny scale; want zero infra (no ZooKeeper) |
| Redirect code | 302 | 301 | SEO/permanent links, extreme cost sensitivity, analytics unimportant |
| Storage | DynamoDB/Cassandra-style KV | Sharded MySQL + replicas | Team has strong MySQL ops; scale ≤ a few TB; want SQL for admin/reporting |
| Analytics | Async Kafka → stream → OLAP | Increment counter in DB per click | Very low traffic; accuracy-first at small scale |
| Dedupe long URLs | Optional (per user) | Always same key per URL | Public "paste a link" tools that want idempotent behaviour |
| Cache | Redis cluster (+ L1 in-process) | Memcached | Pure string cache, multi-threaded simplicity; no need for persistence/data structures |
| Key length | 7 base62 | 6 or base64url | 6 if < 5 B total keys; base64url packs more bits per char but `-`/`_` look ugly in some channels |

## 10. Follow-up questions (with answers)

1. **How do you guarantee two servers never issue the same key?** Each server owns a disjoint leased range from ZooKeeper (CAS on `/ranges/next`), and applies a *bijective* scramble, so uniqueness is by construction. The DB `PUT IF NOT EXISTS` is a second safety net, mainly for custom aliases.
2. **What if the same long URL is submitted twice?** Product choice. By default create a new key (separate analytics per link). If dedupe is wanted, store a secondary index on `hash(user_id ‖ normalized_url)`, or use a deterministic key derivation and treat the second insert as idempotent.
3. **How do you stop people enumerating `sho.rt/aaaaab`, `aaaaac`…?** Scramble the counter with a secret-keyed bijection / Feistel network, or use random keys. For truly private links, add a longer random token (≥ 128 bit) and require auth.
4. **301 or 302, and why?** 302 because we need analytics, expiry and takedown to work on every click. 301 is cached by browsers possibly indefinitely, so we lose control. Offer 301 as an opt-in.
5. **Where does 95 % of latency go and how do you hit p99 < 50 ms?** Redis lookup ≈ 1 ms + network. Keep services in the same AZ as cache, no synchronous DB, no synchronous analytics, keep-alive connections, small payloads.
6. **How do you handle a link that suddenly gets 1 M req/s?** Hot-key defences: in-process L1 cache with short TTL, replicated key copies across cache shards, CDN edge caching for 301 or edge-computed redirects for 302, request coalescing so misses collapse into a single DB read.
7. **How would you implement custom aliases safely?** Conditional write on `short_key`; reserved-word list (`api`, `admin`, `health`), profanity filter, a disjoint format from generated keys, rate limits per user, case-sensitivity decision documented.
8. **How do you do expiry at 30 B rows?** Native TTL where available; otherwise lazy expiry on read + a rate-limited sweeper on an `expires_at` index; keep a quarantine before key reuse.
9. **What consistency does the system need?** Reads are eventually consistent except that a creator should be able to use the link immediately → read-your-writes via writing through to the cache on create (or reading from the leader for N seconds). See [consistency patterns](../02-cap-consistency-availability/03-consistency-patterns.md).
10. **How would you prevent abuse (phishing, malware)?** Per-IP/API-key limits on create; async URL scanning against Safe Browsing/internal reputation; a `disabled` status that purges caches; interstitial warning page for flagged domains; report-abuse flow.
11. **Why not store analytics in the same DB?** 1.7 B events/day = ~20 K writes/s of tiny rows that would triple the load on the critical store and need aggregation anyway; use an append log + OLAP store, and make the pipeline lossy-tolerant.
12. **Design for multi-region?** Region-prefixed key ranges; write-once rows replicate async; reads local; failover by DNS / anycast; deletions as tombstones propagated with high priority. See [replication](../05-databases/03-replication.md).

## 11. Level calibration

| Level | What the answer looks like |
|---|---|
| **Mid (L4/SDE-2)** | Correct estimates; REST API; picks base62 on a counter or hash+truncate; knows cache + DB; explains 301 vs 302; mentions collisions and a retry. Single DB with replicas is acceptable. |
| **Senior (L5/SDE-3)** | Quantifies key space and collision probability (birthday bound); compares ≥ 3 key-generation designs and picks range allocation with failure analysis; designs cache hierarchy with stampede/penetration protections; async analytics pipeline; partition key reasoning; abuse handling; discusses availability of the ID service. |
| **Staff (L6+)** | Frames it as a read-heavy immutable-data system; multi-region story using write-once semantics; cost model (cache vs CDN vs 301 trade-offs; $/million redirects); abuse/legal (GDPR deletion, link rot, key reuse policy); operational plans (capacity alarms for range exhaustion, canarying, hot-key detection, SLOs and error budgets); proposes evolution path (single DB → sharded → edge) and decides what *not* to build. |

## 12. Pitfalls / red flags

- ❌ Using a **single auto-increment** column/Redis counter with no plan for SPOF or throughput.
- ❌ Hashing + truncating with **no collision strategy** (or saying "MD5 never collides").
- ❌ Sequential, guessable keys for supposedly private URLs.
- ❌ Writing click analytics **synchronously** on the redirect path.
- ❌ Choosing 301 without noticing the analytics/expiry consequences (or the reverse, without justifying).
- ❌ Range-partitioning on a time-ordered key → write hot spot; or using `short_key` LIKE queries.
- ❌ No negative cache / Bloom filter → trivial DoS by random-key scanning.
- ❌ Forgetting expiry, deletion, and cache invalidation entirely.
- ❌ Over-engineering (Kafka + Flink + Cassandra) for 200 writes/s without justifying — know when "Postgres + Redis" is enough.

## 13. Roadmap concepts used (cross-links) & sources

**In this repo**
- Estimation: [back-of-envelope](../01-foundations/05-back-of-envelope-estimation.md)
- Storage: [SQL vs NoSQL](../05-databases/01-sql-vs-nosql.md), [NoSQL types](../05-databases/02-nosql-types.md), [sharding](../05-databases/04-sharding-and-partitioning.md), [replication](../05-databases/03-replication.md)
- Caching: [layers](../06-caching/01-caching-fundamentals-and-layers.md), [strategies](../06-caching/02-caching-strategies.md), [eviction & stampede](../06-caching/03-eviction-and-invalidation.md), [Redis](../06-caching/04-redis-and-distributed-caching.md)
- Async: [message queues](../07-asynchronism/01-message-queues.md), [Kafka](../07-asynchronism/05-kafka-and-event-streaming.md), [idempotency](../07-asynchronism/04-idempotent-operations.md)
- Distributed: [ID generation & locking](../12-distributed-systems-advanced/05-distributed-locking-and-id-generation.md), [probabilistic structures](../12-distributed-systems-advanced/04-probabilistic-data-structures.md)
- Edge/LB: [CDN](../03-networking-dns-cdn/02-content-delivery-networks.md), [load balancers](../04-load-balancing-and-app-layer/01-load-balancers.md), [API gateway](../04-load-balancing-and-app-layer/05-api-gateway.md)
- Sibling case studies: [Pastebin](02-pastebin.md), [Rate limiter](03-rate-limiter.md), [Unique ID generator](06-unique-id-generator.md), [Distributed cache](05-distributed-cache.md)

**External**
- [donnemartin/system-design-primer — Design Pastebin.com (or Bit.ly)](https://github.com/donnemartin/system-design-primer/tree/master/solutions/system_design/pastebin)
- [ByteByteGo system-design-101](https://github.com/ByteByteGoHq/system-design-101)
- [RFC 9110 §15.4 — Redirection 3xx status codes (301/302/307/308)](https://www.rfc-editor.org/rfc/rfc9110#name-redirection-3xx)
- [Instagram Engineering — Sharding & IDs at Instagram](https://instagram-engineering.com/sharding-ids-at-instagram-1cf5a71e5a5c) (embedding shard + time + sequence in an ID)
- [Flickr — Ticket Servers: Distributed Unique Primary Keys on the Cheap](https://code.flickr.net/2010/02/08/ticket-servers-distributed-unique-primary-keys-on-the-cheap/)
- [Apache ZooKeeper documentation](https://zookeeper.apache.org/doc/current/)
- [Amazon DynamoDB Developer Guide — TTL & partition key design](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/Introduction.html)
