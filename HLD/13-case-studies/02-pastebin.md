# Design Pastebin (pastebin.com / GitHub Gist)

> **Difficulty:** Easy–Medium · **Frequently reported at:** Amazon, Microsoft, Google, Oracle, Dropbox (classic system-design-primer exercise; frequently asked as the "URL shortener with blobs" variant) · **Time budget:** 45 min
> **Roadmap topics exercised:** [SQL vs NoSQL](../05-databases/01-sql-vs-nosql.md) · [CDN](../03-networking-dns-cdn/02-content-delivery-networks.md) · [Caching](../06-caching/02-caching-strategies.md) · [Message queues / background jobs](../07-asynchronism/02-task-queues-and-background-jobs.md) · [Sharding](../05-databases/04-sharding-and-partitioning.md) · [Security: valet key](../11-reliability-resiliency-security/03-security-patterns.md)
> **Related:** [URL shortener](01-url-shortener.md) (key generation, 301/302, analytics — read it first) · [Dropbox / Drive](17-dropbox-google-drive.md) (large blobs) · [Object storage](33-object-storage-s3.md)

## 1. Problem statement & clarifying questions

> "Design a service where users paste text (code, logs, notes) and get a link they can share. Anyone with the link can read the paste. Pastes can expire."

Pastebin is a **URL shortener plus a blob store**. The new problems are (1) *where do 10 KB–10 MB text bodies live*, (2) *how do we serve them cheaply*, (3) *private/unlisted/expiring access control*, (4) *abuse* — pastebin is a favourite place for leaked credentials and malware.

| Group | Question | Assumption |
|---|---|---|
| Scope | Text only? Files? Syntax highlighting? Edit/versioning? | **Text only**, immutable once created (edits create a new paste or revision). Highlighting client-side. |
| Scale | DAU, pastes/day? | **5 M new pastes/day**, read:write = **10 : 1** |
| Size | Max paste size? | 10 MB hard cap; **average 10 KB** (heavy-tailed: median ~2 KB) |
| Retention | Expiry options? Default? | 10 min / 1 h / 1 day / 1 week / 1 month / never (default 1 month for anonymous) |
| Visibility | Public, unlisted, private (auth-only)? | All three. Unlisted = guess-resistant link; private = owner (+ allowed users) only |
| Users | Accounts? "My pastes" list? | Optional accounts; anonymous pastes allowed |
| Analytics | View counts? | Simple view counter, approximate |
| Abuse | DMCA/secret scanning? | Mention scanning pipeline; not a deep dive |

## 2. Requirements

**Functional (in scope)**
1. Create a paste (text, optional title/language, visibility, expiry).
2. Read a paste by URL (`/p/{key}` and a raw endpoint `/raw/{key}`).
3. Auto-expire and delete; manual delete by owner.
4. List my pastes (authenticated); optionally a "recent public pastes" feed.
5. View counter.

**Out of scope:** collaborative editing ([Google Docs](18-google-docs-collaborative-editing.md)), full-text search across pastes, git-backed gists, comments.

**Non-functional**

| Property | Target |
|---|---|
| Availability | 99.9 % for reads (99.95 % stretch); writes can degrade first |
| Read latency | p99 < 200 ms for ≤ 100 KB pastes (edge cache hit ≪ 50 ms) |
| Durability | 11 nines (object store), pastes must never silently vanish before expiry |
| Consistency | Read-after-create for the creator; eventual elsewhere; **key uniqueness strict** |
| Security | Unlisted keys unguessable (≥ 64–80 bits entropy); no cross-paste XSS; rate limited creation |
| Cost | Storage dominates → compress, expire aggressively, tier cold data |

## 3. Capacity estimation

**Traffic**
- Writes: 5 M/day ÷ 86 400 ≈ **58 writes/s** (peak ×3 ≈ 175/s).
- Reads: 10 × 58 = **580 reads/s** (peak ≈ 1 750/s). Daily reads = 50 M.

**Storage**
- Paste bodies: 5 M × 10 KB = **50 GB/day** → 18 TB/year → **90 TB over 5 years** (before compression). Text compresses ~3–5× with gzip/zstd → ~**20–30 TB**. If 70 % of pastes expire within a month, steady-state is far lower — the *expiry policy is our biggest cost lever*.
- Metadata: key 8 B + owner 8 B + ts 16 B + title/lang/visibility ~100 B + object pointer 60 B ≈ **~200 B** × 5 M/day × 365 × 5 ≈ **9 B rows × 200 B = 1.8 TB** → comfortably a sharded SQL/NoSQL table.
- Key space: 9 B pastes over 5 years. 7-char base62 gives 3.5 T keys (390× headroom) → **7 chars** is enough for *uniqueness*. But for *unlisted* pastes uniqueness is not enough: with 9 B live keys in a 3.5 T space, a random guess hits a real paste with probability 9 B / 3.5 T ≈ **0.26 %** — a scanner at 1 000 req/s finds ~2–3 valid pastes per second. ⇒ use **≥ 10–11 chars (~60–64 bits)** for *unlisted* pastes, or require auth. A good interview insight; see §7.1.

**Bandwidth**
- Read egress: 580/s × 10 KB = **5.8 MB/s** average (~50 Mbit/s), peak ~ 17 MB/s. A CDN absorbs most of it.
- Write ingress: 58/s × 10 KB = **0.6 MB/s**.

**Cache sizing**
- Zipfian: the top 5 % of pastes get ~ 80 % of reads. Daily distinct pastes read ≈ 20 M × 10 KB = 200 GB; cache the hot 10–20 % ≈ **20–40 GB** of bodies (plus metadata ≈ 1–2 GB). Fits one Redis cluster/Memcached pool; CDN carries the rest.

**Takeaway:** low QPS, big bytes. This is a **storage-cost and blob-handling** problem, not a throughput problem.

## 4. API design

```http
POST /v1/pastes
Authorization: Bearer <token>         # optional
Idempotency-Key: <uuid>               # optional
Content-Type: application/json

{ "content": "print('hi')", "title": "demo", "language": "python",
  "visibility": "unlisted",           # public | unlisted | private
  "expires_in": "1d" }                # or "never"

201 Created
{ "key": "k7Qm2xP9aRt", "url": "https://paste.example/p/k7Qm2xP9aRt",
  "raw_url": "https://paste.example/raw/k7Qm2xP9aRt", "expires_at": "..." }
413 Payload Too Large | 429 Too Many Requests | 400 invalid
```

```http
GET  /v1/pastes/{key}                 -> 200 {metadata + content (<=1MB inline)} | 404 | 410 Gone (expired)
GET  /raw/{key}                       -> 200 text/plain; charset=utf-8     (CDN-cacheable, ETag)
DELETE /v1/pastes/{key}               -> 204                               (owner only; purge CDN)
GET  /v1/users/me/pastes?cursor=..&limit=50
```

**Notes**
- **Large uploads (> 1 MB)**: return a **pre-signed upload URL** (valet key pattern) so the client uploads directly to object storage and our API tier never proxies big bodies; then call `POST /v1/pastes/{key}/complete`. See [security patterns — valet key](../11-reliability-resiliency-security/03-security-patterns.md).
- `GET /raw/{key}` should serve `Content-Type: text/plain` with `X-Content-Type-Options: nosniff` and a **separate cookieless domain** (e.g. `usercontent.paste-example.com`) so a malicious HTML paste cannot steal session cookies (XSS isolation).
- Return `ETag`/`Cache-Control: public, max-age=…` for public pastes. Private pastes: `Cache-Control: private, no-store`.

## 5. Data model

Two kinds of data with *opposite* characteristics → split them (this is the key architectural idea).

| Data | Shape | Size | Access | Store |
|---|---|---|---|---|
| **Metadata** (owner, visibility, expiry, object pointer, counters) | small structured rows | ~200 B × 9 B rows | by key; list by user | **Sharded SQL or NoSQL** (MySQL/Postgres shards, DynamoDB, Cassandra) |
| **Content** (the text) | immutable blobs, 10 KB avg, 10 MB max | ~20–90 TB | write once, read many, delete on expiry | **Object storage** (S3/GCS/Azure Blob) — cheap, durable, HTTP-native, lifecycle rules |

```text
Table paste_meta         PARTITION KEY = paste_key (hash)
  paste_key     VARCHAR(12)  PK
  owner_id      BIGINT NULL
  title         VARCHAR(200)
  language      VARCHAR(32)
  visibility    TINYINT       -- 0 public, 1 unlisted, 2 private
  size_bytes    INT
  content_hash  CHAR(64)      -- sha256 of body, for dedupe & integrity
  object_key    VARCHAR(128)  -- e.g. "p/2026/11/29/<sha or key>.zst"
  created_at    TIMESTAMP
  expires_at    TIMESTAMP NULL    -- indexed for sweeper / native TTL
  status        TINYINT       -- active, deleted, flagged
  -- views is NOT here: it is hot-write; keep in Redis/aggregated table

Table user_pastes        PARTITION KEY = owner_id, CLUSTERING = created_at DESC
  owner_id, created_at, paste_key, title, visibility

Table paste_views (or Redis counter flushed periodically)
  paste_key, day, count
```

**SQL vs NoSQL?** Access is by primary key; no joins; huge row count; TTL. NoSQL (Dynamo/Cassandra) scales writes and TTL natively; sharded MySQL works fine and gives secondary indexes + familiar ops. Either is defensible *if you justify it*. See [SQL vs NoSQL](../05-databases/01-sql-vs-nosql.md).

**Why not store text in the DB?** Rows of 10 KB–10 MB bloat buffer pools, slow replication/backups and cost ~10× more per GB than object storage. Rule of thumb: > ~ 100 KB – 1 MB → blob store; small pastes (< 4 KB, the median) *can* be inlined in the metadata row as an optimisation to save one network hop.

**Partitioning:** shard `paste_meta` by `hash(paste_key)` (uniform). `user_pastes` partitions by `owner_id` (a prolific user is a hot partition → cap listing size / paginate). Object-store key prefix should be **randomised or date+hash** to avoid per-prefix throttling (S3 now scales per prefix automatically, but a date-prefix with random suffix is still a clean pattern).

## 6. High-level architecture

```mermaid
flowchart LR
    U["Client"] --> CDN["CDN (public/unlisted raw & HTML)"]
    CDN -->|"miss"| LB["L7 Load Balancer"]
    U --> LB
    LB --> API["Paste API Service (stateless)"]
    API --> RL["Rate Limiter"]
    API --> KGS["Key Generation (range allocator / random)"]
    API --> META[("Metadata DB: sharded SQL/NoSQL")]
    API --> RC[("Redis: meta + hot bodies")]
    API --> OBJ[("Object Storage (S3/GCS)")]
    API -->|"enqueue"| Q[["Queue: scan / index / views"]]
    Q --> SCAN["Abuse Scanner (secrets, malware, spam)"]
    Q --> VIEW["View-count aggregator"]
    SWEEP["Expiry Sweeper / lifecycle rules"] --> META
    SWEEP --> OBJ
    VIEW --> META
```

**Write path**
1. API validates size (≤ 10 MB), rate-limits, authenticates (optional).
2. Allocates a key (§7.1).
3. Content ≤ 1 MB: API compresses (zstd) and `PUT`s to object storage under `object_key`; larger: client uploads via pre-signed URL.
4. Insert metadata row (`IF NOT EXISTS`), status `active`.
5. Return key. Asynchronously enqueue abuse scan (`flagged` → status change + CDN purge).

**Read path**
1. CDN: public/unlisted pastes served from edge (cache key = `/raw/{key}`; TTL up to the paste's remaining life, capped, e.g. 1 h).
2. Miss → API reads metadata from Redis (miss → DB). Check `expires_at`, `status`, visibility/ACL.
3. Fetch body from Redis (hot) or object storage; stream to client with `Content-Encoding: zstd/gzip` as negotiated.
4. Increment view counter in Redis (`INCR`), flushed in batches (§7.4).

**Sequence view of create + read**

```mermaid
sequenceDiagram
    participant C as Client
    participant A as Paste API
    participant K as Key allocator
    participant O as Object store
    participant M as Metadata DB
    participant Q as Scan queue
    C->>A: POST /v1/pastes (content, expiry)
    A->>A: validate size, rate limit
    A->>K: next key (local range / CSPRNG)
    A->>O: PUT p/2026/11/29/key.zst (compressed)
    O-->>A: 200 + etag
    A->>M: INSERT meta IF NOT EXISTS
    M-->>A: ok
    A-->>C: 201 key + url
    A--)Q: enqueue abuse scan (async)
    C->>A: GET /raw/key
    A->>M: read meta (Redis first)
    A->>O: GET object (if not in cache)
    A-->>C: 200 text/plain (ETag, Cache-Control)
```

**Monthly cost sanity check** (order of magnitude, list prices vary): ~25 TB compressed in object storage × ~$0.023/GB-month ≈ **$600/month**; 5.8 MB/s egress ≈ 15 TB/month ≈ **$1.3 K/month** without CDN (less with CDN offload). The metadata cluster (~10–20 nodes) will dominate the bill — a reminder that the "blob" part is cheap and the *database and abuse tooling* are where the money goes.

## 7. Deep dives

### 7.1 Key generation (builds on the [URL shortener](01-url-shortener.md))

Two competing requirements: **short** for sharing vs **unguessable** for unlisted pastes.

| Visibility | Key | Reasoning |
|---|---|---|
| **Public** | 7–8 char base62 from range-allocated counter, scrambled | Discoverable anyway (appears in public lists); short is nice |
| **Unlisted** | **≥ 10–11 base62 chars (~60–64 bits)** random from a CSPRNG | The link *is* the capability. At 9 B live pastes in a 62⁷ space an attacker has 0.26 % hit rate per guess; with 62¹⁰ ≈ 8.4×10¹⁷ it's ~10⁻⁸ per guess — rate-limit + 404 throttling makes enumeration infeasible |
| **Private** | any key + **authorisation check** | Never rely on obscurity for private data |

- **Collision handling** for random keys: conditional insert; collision probability negligible at 64 bits, just retry.
- **Pre-generated key pool (KGS)** is a common primer-style answer: a background job produces random unused keys into a `key_pool` table; app servers reserve a batch (e.g. 1 000) by atomically moving them to `keys_in_use` and cache them in memory. Pros: simple, fast, keys random. Cons: the pool store must hand out each key exactly once (row locks / Redis `SPOP`), and keys cached in memory are lost on crash (fine — waste is cheap). We prefer **random 64-bit + conditional insert** (no coordination at all) for unlisted and the **range allocator** for public.
- Do not use the content hash as the key (equal content → same key leaks "someone else pasted this") unless you explicitly want dedupe of public pastes.

### 7.2 Blob storage, compression, dedupe and tiering

- **Compression**: gzip/zstd text → 3–5× smaller. Store compressed; decompress at the API or let the client do it via `Content-Encoding`. Skip compression for tiny pastes (< 512 B) where overhead dominates.
- **Content-addressed dedupe (optional)**: `object_key = sha256(body)`. Identical pastes (spam floods, config snippets, popular error logs) share one object; maintain a refcount in metadata or defer deletion to a reference-checking GC. Gain depends on workload (10–30 % reported for log/config-heavy services); weigh against GC complexity and the privacy leak that deletion of one paste must not delete another's body.
- **Expiry & lifecycle**: set object lifecycle rules by *tag/prefix* (e.g. `expire/2026-12-29/`) so S3 deletes in bulk without us scanning. For arbitrary per-paste TTLs, group pastes into expiry **day buckets** (`p/exp=2026-12-29/<key>`) — cheap deletion = delete the day prefix after the sweeper confirms DB rows are gone.
- **Tiering**: old, rarely read pastes → S3 Infrequent Access/Glacier Instant Retrieval after 30–90 days (only for `never`-expiry ones). Metadata stays hot.
- **Integrity**: store `content_hash` + checksum on upload; verify on repair.
- **Durability**: object stores replicate across ≥ 3 AZs; no extra work. Metadata DB: RF=3 + PITR backups.

### 7.3 Serving reads cheaply and safely (CDN, caching, XSS)

- **CDN for `/raw/{key}`** with `Cache-Control: public, max-age=3600` for public/unlisted. Purge on delete/flag (surrogate key purge, e.g. `Surrogate-Key: paste-<key>`). Use signed, short-lived URLs/cookies for private pastes (no shared caching).
- **Cache-aside in Redis** for metadata (TTL min(remaining life, 10 min)) and for bodies < 100 KB. Bigger bodies skip Redis → stream from the object store/CDN. See [cache strategies](../06-caching/02-caching-strategies.md).
- **Security of content rendering**: treat pastes as hostile. Serve as `text/plain`, escape all HTML in the viewer, serve from a **sandbox/cookieless domain**, set `Content-Security-Policy: default-src 'none'; sandbox`, `X-Content-Type-Options: nosniff`. Syntax-highlight on the client.
- **Range requests / streaming** for multi-MB logs; support `Range` so a CLI `curl` can tail.
- **Hot paste** (a leaked-credentials link on Hacker News): CDN + request coalescing make this a non-event; the origin sees one request per edge POP per TTL.

### 7.4 View counts without melting the DB

Naïve `UPDATE paste_meta SET views = views + 1` makes every read a write on a hot row. Instead:
1. Increment `INCR views:{key}` in Redis (O(1), ~100 K ops/s per node).
2. Every 30–60 s a flusher job reads `GETDEL`/`SCAN` batches and does one `views += delta` per key (or appends to an analytics table).
3. CDN hits never reach origin — either accept undercounting for cached views, or have the CDN log lines shipped to Kafka and aggregated (more accurate).
Counts are **approximate by design**; if exactness is needed for billing, use a log-based pipeline.

### 7.5 Expiry, cleanup, and abuse pipeline
- **Lazy expiry**: any read checks `expires_at < now` → `410`; the key stays quarantined (never reused for ≥ 30 days to avoid serving someone else's content from stale links/caches).
- **Active expiry**: sweeper walks an `expires_at` index in 1 000-row batches (or uses DB TTL), deletes metadata, emits `deleted` events → CDN purge + object delete. Keep it idempotent and rate-limited to protect the primary.
- **Abuse**: async scan on create (regex/entropy secret detection, malware signatures, URL reputation). Flagged → `status=flagged` + CDN purge; user-report endpoint; per-IP/account rate limits and CAPTCHA for anonymous bursts. Back-pressure: scanner queue is bounded; creation never blocks on scan ([queues](../07-asynchronism/01-message-queues.md)).

## 8. Scaling, bottlenecks & failure modes

| Concern | What breaks | Mitigation |
|---|---|---|
| Large pastes through API tier | Memory/CPU pressure, slow-client pinning | Pre-signed direct-to-S3 uploads, streaming, hard size limits, request timeouts |
| Hot paste | One cache/DB partition overloaded | CDN + L1 cache + coalescing; the body is immutable so it's perfectly cacheable |
| Object store throttling / outage | Reads fail | CDN stale-if-error, serve from Redis, multi-region replicated bucket (CRR), retry with jitter |
| Metadata DB shard failure | Subset of pastes unreadable | Replicas + auto-failover; Redis meta cache covers hot ones |
| Sweeper overload | Deletes cause write storms | Batch + token bucket, run off-peak, tombstone-friendly stores (Cassandra TTL compaction) |
| Storage cost growth | $ grows linearly | Compression, shorter default TTL for anonymous, dedupe, tiering, per-user quotas |
| Spam flood | Fills storage with junk | Rate limit, CAPTCHA, reputation scoring, small anonymous size cap (e.g. 512 KB) |
| 10× scale (50 M/day) | 580 writes/s, 900 TB/5 y | Mostly fine: add DB shards + object store scales infinitely; the first thing to hurt is **cost** and **abuse**, then listing/search features |

**Multi-region:** metadata in a globally replicated KV (Dynamo global tables / Cassandra multi-DC); body in a cross-region replicated bucket; CDN in front. Writes go to the nearest region with **region-prefixed keys** to avoid collisions.

## 9. Trade-offs & alternatives

| Decision | Chosen | Alternative | Why / when to switch |
|---|---|---|---|
| Body location | Object storage (+ inline for tiny) | In DB `BLOB` | Prototype scale only |
| Key | Random 64-bit for unlisted; short for public | Single scheme for all | If *every* paste is public, short keys everywhere |
| Dedup by hash | Optional | None | Switch on if > 15 % duplicate bytes measured; avoid for privacy-sensitive tiers |
| Upload path | API for ≤ 1 MB, pre-signed beyond | Always through API | Simpler, if sizes are capped small (≤ 256 KB) |
| Counter | Redis + async flush | DB increment | Very low traffic |
| Expiry | Native TTL / lifecycle + lazy | Cron full scan | Tiny datasets |
| Consistency | Eventual + read-your-writes via cache write-through | Strong everywhere | Compliance requires it |

## 10. Follow-up questions (with answers)

1. **Why separate metadata from content?** Different size/access/cost profiles: metadata is small, indexed, queried and needs low latency; content is large, immutable, streamed, and cheap in object storage with 11-nines durability and lifecycle rules. It also keeps DB replication, backups and caches small.
2. **How do you stop someone guessing unlisted URLs?** Use ≥ 64 bits of CSPRNG entropy in the key, throttle 404s per IP, don't list unlisted pastes anywhere, and put truly private data behind authz — never rely on obscurity alone.
3. **What if two users paste the exact same text?** Default: two pastes, two keys. Optional content-addressed storage dedupes the body (`sha256`) with a refcount; metadata remains per-paste. Be careful not to leak existence of content across users.
4. **How would you implement expiry for 5 M pastes/day with different TTLs?** Native TTL in the metadata store if available; day-bucketed object prefixes so lifecycle deletes whole prefixes; a sweeper for the rest; lazy checks on read so correctness never depends on the sweeper's timing.
5. **How do you serve a 10 MB log efficiently?** CDN with range support, compressed storage, streaming from object store, never loading it entirely into API memory.
6. **How do you prevent XSS from a malicious paste?** Serve raw as `text/plain` with `nosniff` from a cookieless sandbox domain, escape in the HTML viewer, strict CSP.
7. **How do you count views at scale?** Redis `INCR` + periodic batch flush; accept approximation; use CDN logs if exactness matters.
8. **What happens if object storage is down for 10 min?** CDN `stale-if-error`, Redis hot cache, a replicated secondary bucket; writes could be queued to a local spool and acked as "accepted" or fail fast with 503 — choose by SLA (usually fail the write, keep reads).
9. **How would you add "edit"/versioning?** Treat each revision as an immutable paste with `parent_key`; `latest` pointer in metadata (CAS on version). Keeps CDN-caching trivial.
10. **How do you add full-text search over public pastes?** Async consumer from the create-event stream into Elasticsearch/OpenSearch (public pastes only, size-capped, secrets scrubbed); search is eventually consistent. Never index private/unlisted.
11. **Where do you apply rate limiting and with what limits?** At the gateway per API key/IP/account: e.g. 10 creates/min anonymous, 100/min authenticated; bytes/day quota; token bucket in Redis ([rate limiter](03-rate-limiter.md)).
12. **What's different when the product also needs GDPR/DMCA deletion?** Deletion must remove metadata, object, caches, backups on a policy schedule; keep an audit log; content-addressed dedupe complicates it (refcount GC) — another reason to dedupe only public data.

## 11. Level calibration

| Level | Expected |
|---|---|
| **Mid** | Recognises it's shortener + storage. Estimates ~50 GB/day. Splits metadata (DB) and content (object store/files). Basic key generation, cache, expiry cron. Mentions CDN. |
| **Senior** | Quantifies storage with compression & expiry, argues blob store vs DB with thresholds; key-entropy analysis for unlisted links; pre-signed uploads; lazy+active expiry; view counter without hot rows; XSS isolation; failure analysis for object store/DB; cost levers. |
| **Staff** | Treats cost and abuse as first-class (secret scanning, DMCA, legal retention, tiering economics); multi-region and DR plan (RPO/RTO); dedupe trade-offs and GC correctness; abuse feedback loop to rate limiter/trust scores; phased roadmap; decides what to **not** build (search, edits) and how the design accommodates them later. |

## 12. Pitfalls / red flags

- ❌ Storing paste bodies in the relational table (or Redis) as the system of record.
- ❌ Short sequential keys for *unlisted/private* content — "unlisted" then means "enumerable".
- ❌ Proxying 10 MB uploads through app servers with no limits/timeouts.
- ❌ Serving user content from the main domain (cookie theft / stored XSS).
- ❌ Synchronous view-count updates; per-read DB writes.
- ❌ Expiry relying solely on a cron job (stale reads of expired data), or reusing expired keys immediately.
- ❌ Ignoring abuse entirely (secrets, malware, copyrighted data) — pastebins are abuse magnets.
- ❌ No CDN invalidation path on delete/flag.

## 13. Roadmap concepts used (cross-links) & sources

**In this repo**
- Previous: [URL shortener](01-url-shortener.md) · Next: [Rate limiter](03-rate-limiter.md)
- [SQL vs NoSQL](../05-databases/01-sql-vs-nosql.md) · [NoSQL types](../05-databases/02-nosql-types.md) · [Sharding](../05-databases/04-sharding-and-partitioning.md)
- [CDN](../03-networking-dns-cdn/02-content-delivery-networks.md) · [Caching layers](../06-caching/01-caching-fundamentals-and-layers.md) · [Caching strategies](../06-caching/02-caching-strategies.md) · [Eviction/invalidation](../06-caching/03-eviction-and-invalidation.md)
- [Task queues & background jobs](../07-asynchronism/02-task-queues-and-background-jobs.md) · [Back pressure](../07-asynchronism/03-back-pressure.md)
- [Data management patterns (valet key, static content hosting)](../10-cloud-design-patterns/02-data-management-patterns.md) · [Security patterns](../11-reliability-resiliency-security/03-security-patterns.md)
- [Unique ID generator](06-unique-id-generator.md) · [Object storage (S3)](33-object-storage-s3.md)

**External**
- [system-design-primer — Design Pastebin.com (or Bit.ly)](https://github.com/donnemartin/system-design-primer/tree/master/solutions/system_design/pastebin)
- [ByteByteGo system-design-101](https://github.com/ByteByteGoHq/system-design-101)
- [Amazon S3 — Using presigned URLs](https://docs.aws.amazon.com/AmazonS3/latest/userguide/using-presigned-url.html)
- [Amazon S3 — Lifecycle management](https://docs.aws.amazon.com/AmazonS3/latest/userguide/object-lifecycle-mgmt.html)
- [MDN — Content-Security-Policy](https://developer.mozilla.org/en-US/docs/Web/HTTP/CSP) and [X-Content-Type-Options](https://developer.mozilla.org/en-US/docs/Web/HTTP/Headers/X-Content-Type-Options)
- [OWASP Cheat Sheet Series — XSS Prevention](https://cheatsheetseries.owasp.org/cheatsheets/Cross_Site_Scripting_Prevention_Cheat_Sheet.html)
- [Zstandard — facebook/zstd](https://github.com/facebook/zstd)
