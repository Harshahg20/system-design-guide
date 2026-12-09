# Design Instagram (Photo Sharing & Feed)

> **Difficulty:** Medium–Hard · **Frequently reported at:** Meta, Google, Amazon, Pinterest, Snap, Uber, Microsoft (very common: "design Instagram / Flickr / Pinterest / Google Photos"; primer lists "picture sharing system like Instagram") · **Time budget:** 45–60 min
> **Roadmap topics exercised:** [CDN](../03-networking-dns-cdn/02-content-delivery-networks.md) · [Object storage & static content hosting](../10-cloud-design-patterns/02-data-management-patterns.md) · [Sharding](../05-databases/04-sharding-and-partitioning.md) · [Caching](../06-caching/02-caching-strategies.md) · [Task queues](../07-asynchronism/02-task-queues-and-background-jobs.md) · [Kafka](../07-asynchronism/05-kafka-and-event-streaming.md) · [Back-of-envelope](../01-foundations/05-back-of-envelope-estimation.md)
> **Related:** [News feed / Twitter](10-news-feed-twitter.md) (feed fan-out — read first; this file focuses on what's *different*: media) · [Video streaming](13-video-streaming-youtube-netflix.md) · [Object storage (S3)](33-object-storage-s3.md) · [Dropbox/Drive](17-dropbox-google-drive.md) · [Unique ID generator](06-unique-id-generator.md) · LLD: [Social network](../../LLD/06-lld-problems/32-social-network.md)

## 1. Problem statement & clarifying questions

> "Design a photo-sharing social network: users upload photos (and short videos), follow others, see a feed of followees' posts, like and comment."

Compared with the Twitter feed problem, the **new** difficulties are: (1) **media is huge** — petabytes/day to store and exabytes/year of egress to deliver; (2) a **media processing pipeline** (resize, transcode, strip EXIF, moderate); (3) **storage tiers and CDN economics** (hot vs warm vs cold photos); (4) **read-heavy global delivery with tight latency** to mobile devices on poor networks.

| Group | Question | Assumption |
|---|---|---|
| Scope | Photo + short video upload, follow, feed, like, comment, profile grid, explore/search? Stories, DMs, ads? | Photo (+ short video ≤ 60 s) posts, follow, **home feed**, profile, like, comment. Stories/Reels/DMs/Explore/ads **out of scope** (mention extension points) |
| Scale | MAU/DAU? uploads/day? | **1 B MAU, 500 M DAU**, **100 M photo/video uploads per day** |
| Reads | Views per DAU? | Each DAU views ~ **100 media/day** (feed scroll + profiles) and loads feed ~ **10×/day** |
| Sizes | Photo size? | Original ≈ **2 MB** (phone JPEG/HEIC); we store 5 derived renditions |
| Latency | Upload and view targets? | Upload "post" visible to followers **< 10 s**; image first byte **< 200 ms** via CDN; feed API p99 < 300 ms |
| Consistency | Strong? | Eventual feed; **read-your-writes** for the poster; likes counts approximate |
| Durability | Photo loss? | **Never lose** an acknowledged upload (11 nines) |
| Availability | Target | 99.99 % view path; upload 99.9 % |
| Moderation | Needed? | Yes: CSAM hash matching, nudity/violence classifiers before/after publish (async + quick takedown) |
| Privacy | Private accounts? | Yes: follower approval; ACL check on every read incl. CDN URLs (signed) |
| Geo | Global? | Yes: multi-region, CDN everywhere |

## 2. Requirements

**Functional**
1. Upload photo/video with caption, tags, location; edit caption; delete.
2. Follow/unfollow; private accounts (approve followers).
3. **Home feed** (followees' posts, ranked/chronological), profile grid, post detail.
4. Like/unlike, comment (threaded optional), counts.
5. Image/video delivery in multiple resolutions (adaptive to device/network).
6. Notifications for likes/comments/follows ([notification system](09-notification-system.md)).

**Non-functional**
- **Read-heavy** (≈ 100:1 views : uploads), **global low latency** (CDN).
- **Durable** media storage; cheap at petabyte scale; lifecycle tiers.
- **Scalable** upload path (spiky, large bodies, flaky mobile networks → resumable uploads).
- **Eventual consistency** for feed/counters; no lost posts.
- **Safe**: moderation, privacy checks, abuse prevention.
- **Cost-aware**: storage and egress dominate the bill (§3).

## 3. Capacity estimation

**Traffic**
- Uploads: 100 M/day ÷ 86 400 ≈ **1 160/s** avg, peak ×3 ≈ **3 500/s**.
- Feed loads: 500 M DAU × 10 = 5 B/day ≈ **58 K/s** avg, peak ×3 ≈ **175 K/s**.
- Media views: 500 M × 100 = 50 B/day ≈ **580 K/s** avg, peak ~1.7 M/s (mostly served by CDN, **≥ 95 %** hit rate ⇒ origin ≈ 30–85 K/s).
- Likes ~ 2 B/day = 23 K/s; comments 200 M/day = 2.3 K/s.

**Storage (media dominates)**
- Renditions per photo (JPEG/WebP/AVIF): thumbnail 150 px ≈ 8 KB, small 320 px ≈ 25 KB, medium 640 px ≈ 70 KB, large 1080 px ≈ 200 KB, **original ≈ 2 MB** ⇒ ≈ **2.3 MB** per photo (original is 87 %!). If we drop/compress originals aggressively (re-encode to ~800 KB), per photo ≈ 1.1 MB.
- 100 M × 2.3 MB = **230 TB/day** ≈ **84 PB/year**; ×~1.3 replication-equivalent with erasure coding (e.g. 10+4 = 1.4×) ⇒ **~118 PB/year** physical. Videos (10 % of uploads × ~20 MB transcoded ladder) add 100 M × 10 % × 20 MB = **200 TB/day** — comparable. ⇒ **~0.4 PB/day total**, ~150 PB/year.
- Tiering reduces cost: ~80 % of views hit photos < 7 days old. Move old originals to cold (Glacier-like) after 90 days, keep renditions warm. Savings 3–5× on the tail.
- **Metadata** (post id, user, caption, location, timestamps, media pointers, counters): ~1 KB × 100 M/day = **100 GB/day ≈ 36 TB/year** — small, sharded SQL/NoSQL.
- Social graph: 1 B users × ~300 follows avg = 3×10¹¹ edges × 2 indexes × 16 B ≈ **~10 TB**.
- Likes: 2 B/day × 24 B (post, user, ts) = 48 GB/day = 17 TB/year; comments 200 M × 300 B = 60 GB/day.

**Bandwidth**
- **Egress (the budget breaker)**: 50 B views/day × avg served size (mix of renditions, ~ 150 KB; feed thumbs small) = **7.5 PB/day ≈ 700 Gbit/s average**, peak ~2 Tbit/s. At CDN list prices of $0.01–0.05/GB that's $75 K–375 K/day ⇒ only affordable with negotiated rates, own CDN/peering (Meta operates its own edge/PoPs), efficient codecs (WebP/AVIF save 25–50 %), responsive sizes (don't ship 1080 px to a 320 px slot), and lazy loading.
- **Ingress**: 3 500 uploads/s × 2 MB = **7 GB/s peak (56 Gbit/s)** to upload endpoints/edge — use regional edges and resumable chunked uploads.
- **Origin shield** traffic: 5 % misses × 580 K/s ≈ 29 K/s average image fetches from storage × 150 KB = 4.4 GB/s.

**Cache**
- CDN capacity per region is huge; app-level caches: post metadata hot set (7 days × 100 M × 1 KB × 20 % hot ≈ 140 GB), feed timelines (3–4 TB Redis, see [news feed](10-news-feed-twitter.md)), user profiles (1 B × 500 B × 20 % = 100 GB).

## 4. API design

```http
# 1) Ask for an upload slot (small JSON call; media bytes NEVER pass through app servers)
POST /v1/media/uploads
{ "type": "image/jpeg", "size_bytes": 2412031, "sha256": "…", "width": 4032, "height": 3024 }
201 { "upload_id": "up_a1", "media_id": "m_1796…", "parts": [{"n":1,"url":"https://upload.cdn…/…?X-Amz-Signature=…"}], "expires_in": 900 }

# 2) Client uploads bytes directly to nearest edge/object store (pre-signed / resumable; chunked for video)
PUT <pre-signed-url>   (Content-Range for resumable parts)

# 3) Create the post (idempotent) once upload is complete
POST /v1/posts
Idempotency-Key: <uuid>
{ "media_ids": ["m_1796…"], "caption": "Sunset", "location_id": "loc_9", "tags": ["u_44"] }
202 Accepted { "post_id": "1796413948123750400", "status": "processing" }   # visible to author immediately; to others after processing

GET  /v1/feed?limit=20&cursor=<opaque>              -> { items:[{post, media:{variants:[{w:320,url},{w:640,url}…]}, author, like_count, liked_by_me}], next_cursor }
GET  /v1/users/{id}/posts?limit=30&cursor=…         # profile grid
POST /v1/posts/{id}/likes   | DELETE …              # 204, idempotent
POST /v1/posts/{id}/comments { "text": "Nice!" }    # 201
GET  /v1/posts/{id}/comments?cursor=…
POST /v1/users/{id}/follow | DELETE                 # 204 (private account => 202 pending)
```

- **Media URLs**: `https://cdn.example.com/m/{media_id}/{variant}.{ext}?sig=…&exp=…` — **signed, expiring** URLs for private accounts; immutable and content-addressed for public ones (`Cache-Control: public, max-age=31536000, immutable`). Variant chosen by client from `variants[]` using viewport + network quality (or via `Accept` hints/`srcset`).
- **Cursor pagination** by `post_id` (time-sortable [Snowflake](06-unique-id-generator.md)).
- **Rate limits** per user (uploads/min, likes/min, follow/hour) — [rate limiter](03-rate-limiter.md).

## 5. Data model

| Data | Store | Key / partitioning | Notes |
|---|---|---|---|
| **Media blobs** (originals + renditions) | **Object store** (S3-like / Haystack-style blob store) | Key `m/{shard}/{media_id}/{variant}` (random prefix) | 11-nines durability; erasure-coded; lifecycle tiers |
| **Media metadata** | Sharded SQL/NoSQL | `media_id` → dims, formats, variants[], storage_class, checksum, moderation_state | |
| **Posts** | **Sharded PostgreSQL/MySQL** (Instagram used PostgreSQL with logical shards) or Cassandra | Shard by `author_id`/`post_id`; id embeds shard (see §7.4) | Posts by user: `(author_id, post_id DESC)` |
| **Social graph** | Sharded SQL / TAO-like | `followers(followee, follower)`, `follows(follower, followee)` dual indexes | See [news feed](10-news-feed-twitter.md) |
| **Home timeline** | Redis (post ids) | `tl:{user_id}` | Hybrid fan-out (celebrities pulled) |
| **Likes** | Sharded store | `(post_id, user_id)` unique + `(user_id, post_id)` for "liked posts"; **counters separate** | Counter in Redis / counter service, flushed |
| **Comments** | Wide-column/SQL | PK `(post_id, comment_id)` | Newest-first or top comments |
| **Users/profiles** | Sharded SQL + cache | `user_id` | |
| **Search / hashtags / explore** | Elasticsearch / dedicated ML systems | | Out of scope |
| **Moderation records** | SQL/event log | `media_id` | Audit |

```text
posts(post_id BIGINT PK  /* snowflake: ts | shard | seq */, author_id, caption, location_id,
      media_ids JSON, status ENUM(processing, published, rejected, deleted), created_at, like_count_snapshot, comment_count_snapshot)
media(media_id PK, owner_id, type, width, height, bytes, sha256, storage_class, variants JSON, moderation ENUM(pending, ok, flagged), created_at)
likes(post_id, user_id, created_at)  PK(post_id, user_id)
```

## 6. High-level architecture

```mermaid
flowchart TB
    C["Mobile / Web clients"] -->|"1. create upload slot"| API["API Gateway + Auth + Rate limit"]
    API --> US["Upload Service"]
    US --> OBJ[("Origin media store (object storage, multi-AZ)")]
    C -->|"2. resumable PUT via edge"| EDGE["Upload edge / regional PoP"]
    EDGE --> OBJ
    OBJ -->|"object-created event"| K1[["Kafka: media-uploaded"]]
    K1 --> PIPE["Media processing workers"]
    PIPE --> RES["Resize / transcode / strip EXIF / blurhash"]
    PIPE --> MOD["Moderation (hash match + ML)"]
    RES --> OBJ
    PIPE --> MDB[("Media metadata DB")]
    C -->|"3. create post"| PS["Post Service"]
    PS --> PDB[("Post DB (sharded)")]
    PS --> K2[["Kafka: post-published"]]
    K2 --> FO["Feed fan-out workers (hybrid push/pull)"]
    FO --> GDB[("Social graph")]
    FO --> TL[("Timeline cache (Redis)")]
    K2 --> NOTIF["Notifications / search indexer / analytics"]
    C -->|"4. GET /feed"| FS["Feed Service"]
    FS --> TL
    FS --> PC[("Post / user / count caches")]
    PC --> PDB
    FS --> RANK["Ranker (optional ML)"]
    C -->|"5. fetch images"| CDN["CDN (multi-tier: edge + regional shield)"]
    CDN -->|"miss"| ORIGIN["Image origin (resizing proxy / blob store gateway)"]
    ORIGIN --> OBJ
    LK["Like / Comment Service"] --> CNT[("Counters (Redis) + Like store")]
    LK --> K3[["Kafka: engagement events"]]
```

**Upload + publish path**
```mermaid
sequenceDiagram
    participant U as Client
    participant A as API / Upload Service
    participant E as Edge / Object store
    participant K as Kafka
    participant W as Media workers
    participant P as Post Service
    participant F as Fan-out workers
    U->>A: POST /media/uploads (type,size,sha256)
    A-->>U: pre-signed URL(s) + media_id
    U->>E: PUT bytes (resumable, chunked)
    E-->>K: object-created event
    K->>W: process (resize x5, strip EXIF, moderate)
    W->>E: write renditions
    W->>A: media ready (metadata update)
    U->>P: POST /posts (media_id, caption) [Idempotency-Key]
    P-->>U: 202 post_id (author sees it instantly)
    P->>K: post-published (after media ready, or on moderation-ok)
    K->>F: fan-out to followers' timelines
```

**Read path (feed + images)**: Feed Service reads post-ids from the user's Redis timeline (+ celebrity pull), hydrates posts/authors/counts from caches in batch, returns media **variant URLs**; the client fetches images from the CDN. The app servers never touch image bytes on reads.

## 7. Deep dives

### 7.1 Upload path & media processing pipeline

**Why direct-to-storage uploads?** 3 500 uploads/s × 2 MB = 7 GB/s; proxying through app servers wastes CPU/memory/bandwidth and ties up workers for slow mobile uploads (minutes). Use **pre-signed, short-lived URLs** (valet-key pattern, [data-management patterns](../10-cloud-design-patterns/02-data-management-patterns.md)) to upload straight to the nearest **upload edge → object store**; app servers handle only the control plane.

- **Resumable/chunked uploads** (tus-style / S3 multipart): mobile networks drop; split into 256 KB–5 MB parts, retry parts individually, resume after reconnect using `upload_id`; server stitches parts and verifies **checksum** (sha256 from client) → integrity + **dedupe** for re-uploads (same hash → reuse media_id).
- **Client-side prep**: resize to max 1080–2048 px, re-encode (HEIC→JPEG/WebP), strip nothing sensitive client-side (server enforces), compute blurhash/low-quality placeholder. Cuts upload bytes by 2–4×.
- **Async processing** (event-driven; [task queues](../07-asynchronism/02-task-queues-and-background-jobs.md)): Object-created event → Kafka → worker pool:
  1. Validate magic bytes/type; reject bombs (decompression limits), cap dimensions.
  2. **Strip EXIF** (GPS, device) from public renditions (privacy), apply orientation.
  3. Generate renditions (e.g. 150, 320, 640, 1080 px; formats JPEG + WebP/AVIF) using libvips/ImageMagick (libvips ≈ 4–8× faster, lower memory). CPU ≈ 100–300 ms/photo ⇒ 3 500/s peak × 0.2 s = 700 cores. Videos: transcode ladder (240/480/720/1080p, H.264/H.265/AV1) with chunk-parallel workers (GPU/ASIC) — see [video streaming](13-video-streaming-youtube-netflix.md).
  4. **Moderation**: perceptual-hash match against known-bad databases (PhotoDNA-style for CSAM, mandatory), ML classifiers (nudity, violence, spam) → states `ok / needs_review / reject`. Run *before* distribution to followers (post status `processing → published | rejected`), but allow the **author to see their post instantly** (optimistic UI).
  5. Persist rendition pointers & metadata; emit `media-ready`.
- **Idempotent, retriable workers**: key outputs by `(media_id, variant)`; reprocessing is safe; DLQ for poison images; autoscale on queue lag.
- **Post visibility rule**: publish (fan-out) only when all required renditions exist **or** at least the first-view variant (e.g. 640 px) exists; remaining variants lazy.
- **On-the-fly resizing alternative**: store original; CDN origin runs a resizing proxy (Thumbor/imgproxy/Cloudinary-like) generating variants on first request and caching them at the CDN. Saves storage (no pre-render of rarely used sizes) at the cost of first-view latency + CPU spikes and cache-key explosion; hybrid: pre-render the 2–3 hot sizes, on-demand for the rest.

### 7.2 Blob storage, tiers and CDN delivery (where the money goes)

- **Why not a filesystem/NFS?** Billions of small files kill metadata servers: Facebook's **Haystack** (OSDI'10) reported that photo reads needed ~3 disk I/Os (directory, inode, data) with NAS; Haystack packs many photos into large append-only volume files with an in-memory index → **1 disk I/O per read**. Later **f4** (OSDI'14) added erasure coding (Reed–Solomon 10+4 ⇒ 1.4× instead of 3× replication; XOR across DCs ⇒ 2.1×) for **warm** (older, rarely read) photos. Modern equivalent: S3/GCS/Azure Blob with lifecycle policies. See [object storage (S3)](33-object-storage-s3.md).
- **Hot / warm / cold policy** (photo popularity decays fast — most reads in first days):

| Tier | Age | Storage | Redundancy | Cost/GB-month (relative) |
|---|---|---|---|---|
| Hot | 0–30 d | SSD/replicated object store | 3× replication | 1.0× |
| Warm | 30–365 d | HDD, erasure coded | 1.4–2.1× | ~0.4× |
| Cold | > 1 y originals | archive tier (Glacier-class) | EC + cross-region | ~0.05–0.1× |

  Renditions of old-but-popular posts are re-promoted via access-frequency tracking.
- **CDN design**: multi-tier — edge PoP → regional shield (reduces origin load, collapses duplicate misses) → origin. Immutable URLs (`media_id` + variant + content hash) ⇒ `max-age=1 year`, never purge; deletion is handled by revoking access (signature expiry / tombstone at origin; purge API for legal takedown). Hit rate target ≥ 95–98 %; ~**popularity skew** (Zipf) helps; long-tail photos miss and go to origin. **Prefetch/preconnect** next feed images; **adaptive quality** by network (Save-Data header); modern formats (AVIF/WebP) via `Accept` negotiation → 30–50 % bytes saved.
- **Private content**: signed URLs with short TTL (5–60 min), cookie-based signing for CDN, or token auth at the edge worker. Cache key excludes signature so cached objects are shared (edge validates the token separately).
- **Origin protection**: request coalescing, origin shield, rate limits, per-region replicas of hot objects; thundering-herd protection for viral photos ([cache stampede](../06-caching/03-eviction-and-invalidation.md)).
- **Cross-region**: upload to nearest region; async replicate to ≥ 2 regions (for DR and regional CDN origin proximity). Metadata replicated via DB replication / multi-region KV.
- **Cost levers**: smaller renditions, modern codecs, lazy variants, tiering, cache-friendly immutability, peering, discard unused renditions, dedupe by content hash for reposts.

### 7.3 Feed generation for photos (delta from the Twitter design)

The feed mechanics are the same hybrid push/pull as the [news feed case study](10-news-feed-twitter.md): store only **post ids** in per-user Redis timelines; fan out on write for normal accounts to *active* followers; pull celebrity posts at read time; cursor pagination by time-sortable ids. What changes for Instagram:
- **Ranking is mandatory** (Instagram moved from chronological to ranked in 2016): candidate generation (timeline ids + unseen + recommended) → ML ranker using signals (relationship strength, recency, predicted like/comment probability, content type, dwell time) → diversity (no 5 posts in a row from one author) → serve. Rank at read time over ~500 candidates with a feature store; cache ranked session snapshot for stable pagination.
- **Payload shaping**: each feed item includes **image variants with dimensions** (so the client reserves layout space — avoids layout shift) and a **blurhash/tiny placeholder** (≈ 20–30 bytes) shown while the CDN image loads; videos autoplay muted from the lowest ladder rung.
- **Prefetch & budgets**: deliver first 5 posts' metadata immediately; stream the rest; client prefetches next page when 3 items from the end.
- **Visibility check**: each item re-validated against ACLs (private account, blocked, deleted) at hydration — timeline cache entries are ids only, so privacy changes take effect immediately.
- **Stale-while-revalidate feed**: on cold start, show cached last feed instantly, then refresh (perceived performance).

### 7.4 Metadata sharding, IDs, and counters

**IDs & sharding (Instagram's published approach).** They sharded PostgreSQL logically (thousands of logical shards mapped to a few physical servers, so rebalancing = moving a logical shard). Needing time-sortable, shard-aware 64-bit IDs *without* a separate ID service, they generate IDs inside Postgres with a PL/pgSQL function per shard: `41 bits ms-since-epoch | 13 bits logical shard id | 10 bits per-shard sequence (mod 1024)`. Benefits: sortable by time, the **shard is derivable from the ID** (route reads with no lookup), no coordination. Details: [unique ID generator](06-unique-id-generator.md) · Instagram engineering post (sources).
- **Partitioning posts**: by `author_id` shard so "profile grid" is a single-shard query; the home feed uses timeline ids → batch-get posts (scatter-gather across shards by id — fine with caching; use `shard = id >> 10 & 0x1FFF`).
- **Logical → physical mapping** in a small config store; moving a hot logical shard to a new server = copy + cutover; this is the **resharding without rehash** idea ([sharding](../05-databases/04-sharding-and-partitioning.md)).

**Likes and comments**
- Write path: `POST like` → idempotent insert `(post_id, user_id)` (unique key prevents double-like) → increment counter asynchronously.
- **Counters** at 23 K likes/s with viral skew (a post getting 100 K likes/min): never `UPDATE posts SET likes = likes+1` (row lock hot spot). Use Redis `INCR` (batched flush to DB every few seconds) or Kafka → stream aggregation; **sharded counters** for hot posts (`likes:{post}:{0..15}`, sum on read, cached); show approximate counts (`1.2M`).
- `liked_by_me` check: batch lookup via a Redis set/Bloom filter of the viewer's recent likes, or `(user_id, post_id)` point-reads for the 20 posts in a page (one multi-get).
- Comments: partition by `post_id`, newest/top ordering, pagination cursor; viral posts get "top comments" cache; moderation filters on write; mentions → notifications.
- **Denormalised counts** stored on the post row (snapshot) are updated by the aggregator for sorting/ranking features, but read path uses cache.

### 7.5 Reliability, consistency and abuse

- **Atomicity of "post" creation**: DB row + Kafka event — use **outbox pattern** so a crash cannot leave a post without fan-out ([CDC/outbox](../12-distributed-systems-advanced/06-gossip-quorum-crdt-and-cdc.md)).
- **Read-your-writes**: after upload, the author's client uses its **local copy** and the post is merged into their own feed/profile from the Post DB (not waiting for fan-out/moderation); other users see it after publish.
- **Delete**: tombstone + cache invalidation + CDN access revocation; renditions deleted asynchronously; legal takedown prioritised; backups follow retention policy.
- **Abuse**: rate limits on upload/follow/like (bot detection), spam classifiers, shadow-banning, device attestation; CSAM and terrorism content hashing mandatory; appeals pipeline.
- **Privacy**: strip location EXIF; private-account ACL in feed hydration and signed CDN URLs; GDPR export/delete.
- **Backup/DR**: cross-region replicated blobs and metadata; periodic restore drills; RPO ≈ seconds for metadata, minutes for media replication.

## 8. Scaling, bottlenecks & failure modes

| Concern | What happens | Mitigation |
|---|---|---|
| **Egress cost/bandwidth** | Dominant cost & capacity limit | Modern codecs, adaptive variants, CDN peering/embedded caches, smarter prefetch, lazy loading |
| **Upload spikes** (New Year's Eve ×5–10) | Edge/object store saturate; workers lag | Autoscale processing, queue buffering, degrade gracefully (publish with only 640 px rendition first), regional upload edges |
| **Processing backlog** | Posts stuck "processing" | Priority lanes (new uploads vs backfills), autoscale on lag, DLQ; show author the post immediately |
| **Hot photo/celebrity post** | CDN origin & counter hot keys | Immutable CDN objects, origin shield, sharded counters, replicate hot metadata to L1 caches |
| **Storage growth** (≈ 0.4 PB/day) | Capacity and cost | Tiering/EC, dedupe, delete unused renditions, original re-encode, TTL for drafts/failed uploads (abort incomplete multipart after 24 h) |
| **Metadata shard hot** | Celebrity author's shard | Logical shards (move), read replicas, aggressive caching, fan-out by id not author |
| **Region outage** | Feeds/images down | Multi-region active-active reads; replicated blobs; DNS/anycast failover; stale feed from client cache |
| **Moderation lag/false positives** | Harmful content visible or good content blocked | Pre-publish fast checks + async deep checks; human review queues; quick takedown path to purge CDN |
| **Corrupt/malicious images** | Worker crashes, RCE | Sandboxed decoders (seccomp/containers), resource limits, fuzzing, patch libvips/ImageMagick fast |
| **10× scale** | 1 PB/day, 20 Tbit/s | Own CDN/PoPs & peering, edge compute for resizing, AVIF/AV1 everywhere, ML-based tiering (predict popularity), more logical shards, cell architecture |

**What breaks first:** *Cost* (egress + storage) long before QPS. Then the processing pipeline during spikes, then counters/hot keys, then feed fan-out (see [news feed](10-news-feed-twitter.md)).

## 9. Trade-offs & alternatives

| Decision | Chosen | Alternative | Notes |
|---|---|---|---|
| Upload | Direct-to-object-store, resumable | Through app servers | App path simpler but wastes compute & fails on flaky networks |
| Renditions | Pre-generate 4–5 hot sizes + lazy others | Fully on-the-fly | On-the-fly cuts storage but adds origin CPU & first-view latency |
| Originals | Keep (cold) + EC | Discard after re-encode | Discarding saves ~85 % storage but loses fidelity/legal evidence & future codec re-encode ability |
| Storage | S3-like/Haystack/f4 | Distributed FS (HDFS/Ceph) | Object stores simpler; custom blob stores justified at exabyte scale |
| Metadata DB | Sharded Postgres/MySQL (+cache) | Cassandra/DynamoDB | SQL gives transactions/indexes for graph & comments; NoSQL for scale; Instagram used Postgres + Cassandra (feed/activity) |
| Feed | Hybrid + ranked | Chronological | Ranking boosts engagement but adds ML infra & explainability issues |
| Moderation | Async with fast pre-check | Fully synchronous | Sync adds upload latency; async risks brief exposure — mitigate via staged visibility |
| Likes | Counters + async | Strong transactional counts | Strong counts don't scale on viral posts |
| CDN | Third-party + own | Own only | Own edge pays off only at Meta/Netflix scale |

## 10. Follow-up questions (with answers)

1. **Why not let the API server receive the upload?** It becomes the bottleneck: 7 GB/s peak, slow-client connection hogging, scaling & failure coupling. Pre-signed direct uploads + resumable parts offload bytes to the storage edge; app servers keep only the control plane.
2. **How do you serve images with low latency worldwide?** CDN with immutable URLs, multi-tier (edge + shield), right-sized variants, modern formats, HTTP/2/3, and preconnect/prefetch; origin close to storage; cache hit target ≥ 95 %.
3. **How do you generate thumbnails?** Async worker pipeline triggered by the object-created event; libvips; write renditions with deterministic keys; idempotent retries; hot sizes pre-rendered, rare ones on demand.
4. **How would you store billions of photos efficiently?** Object store with large packed objects (Haystack style) or S3; erasure coding for warm data; tiering by age/popularity; dedupe by content hash; compress renditions.
5. **How do you shard the metadata DB and generate IDs?** Logical shards (thousands) mapped to physical servers; time-sortable 64-bit IDs embedding shard id and sequence, generated in-DB or by Snowflake workers; route by ID with no lookup service; shard by author for profile queries.
6. **How do you handle the celebrity with 100 M followers posting a photo?** Don't fan out; followers pull at read time; the post's media objects and metadata are heavily cached/CDN'd; counters sharded; notifications throttled/batched.
7. **How do you implement likes at scale?** Idempotent unique insert + async counter aggregation (Redis/Kafka); sharded counters for hot posts; approximate display; `liked_by_me` via batched point lookups.
8. **How do you ensure privacy for private accounts?** ACL check at feed hydration and on direct post fetch; signed short-lived CDN URLs; no public caching of private variants; revoke by rotating keys/short TTL.
9. **How do you keep the feed fast on bad networks?** Tiny placeholders (blurhash), progressive JPEG/AVIF, adaptive variant selection, prefetch, reduced-data mode, cached last feed, small JSON payloads with batching.
10. **How do you do content moderation at this scale?** Hash matching (PhotoDNA-class) mandatory before publish, ML classifiers async with SLAs, reviewer queues, user reports, rapid takedown/purge, re-scan when models improve.
11. **What happens if processing fails midway?** Idempotent workers retry; post stays `processing`; DLQ after N tries with alert; author can re-upload; abandoned multipart uploads garbage-collected by lifecycle rules.
12. **How would you support stories/reels?** Same upload/processing/CDN stack with TTL (24 h) for stories — a separate "story tray" store keyed by author with expiry; reels use the video ladder & ranked recommendation feed rather than follow graph.
13. **How do you control costs?** Egress: codecs, sizing, peering, caching; storage: tiers/EC/dedupe; compute: libvips, autoscale, spot instances for batch; and measure **cost per 1 000 views**.

## 11. Level calibration

| Level | Expected |
|---|---|
| **Mid** | Upload service + blob storage + metadata DB + CDN; thumbnails via workers/queue; follow graph and feed with simple fan-out; cache; rough storage numbers (PB). |
| **Senior** | Quantifies storage/egress (renditions, tiers, EC), pre-signed resumable uploads, event-driven processing pipeline with idempotency & moderation, hybrid feed with ranking mention, shard-aware IDs, counters design, CDN strategy (immutable URLs, signed URLs), failure handling and cost levers. |
| **Staff** | Treats cost as primary constraint (cost per view, codec/egress economics, tiering policy driven by popularity prediction), cell/multi-region architecture, Haystack/f4-style storage reasoning, privacy/safety systems (CSAM hashing, GDPR deletes, ACL in cache layers), ranking platform & experimentation, capacity planning for spikes, org/ops considerations (on-call, runbooks, game days), build-vs-buy for CDN/storage. |

## 12. Pitfalls / red flags

- ❌ Storing images in the database (or on app-server local disks).
- ❌ Proxying uploads/downloads through application servers.
- ❌ One image size for all clients; no CDN; no cache-control immutability.
- ❌ Synchronous thumbnailing/moderation inside the upload request.
- ❌ Ignoring storage/egress math (the whole problem is dominated by bytes, not QPS).
- ❌ `likes = likes + 1` row updates on viral posts.
- ❌ Sharding posts by timestamp (hot latest shard) or by random id with no way to route/profile-list.
- ❌ Public CDN URLs for private-account photos.
- ❌ Not stripping EXIF GPS; not sandboxing image decoders; no moderation/CSAM story.
- ❌ Reusing the Twitter design verbatim without addressing media, ranking, and cost.

## 13. Roadmap concepts used (cross-links) & sources

**In this repo**
- [CDN](../03-networking-dns-cdn/02-content-delivery-networks.md) · [Caching layers](../06-caching/01-caching-fundamentals-and-layers.md) · [Caching strategies](../06-caching/02-caching-strategies.md) · [Eviction & stampede](../06-caching/03-eviction-and-invalidation.md)
- [Task queues & background jobs](../07-asynchronism/02-task-queues-and-background-jobs.md) · [Kafka](../07-asynchronism/05-kafka-and-event-streaming.md) · [Idempotent operations](../07-asynchronism/04-idempotent-operations.md)
- [Sharding & partitioning](../05-databases/04-sharding-and-partitioning.md) · [SQL vs NoSQL](../05-databases/01-sql-vs-nosql.md) · [NoSQL types](../05-databases/02-nosql-types.md) · [Denormalization](../05-databases/05-federation-and-denormalization.md)
- [Data-management patterns (valet key, static content hosting)](../10-cloud-design-patterns/02-data-management-patterns.md) · [Security patterns](../11-reliability-resiliency-security/03-security-patterns.md) · [Back-of-envelope estimation](../01-foundations/05-back-of-envelope-estimation.md)
- Case studies: [News feed](10-news-feed-twitter.md) · [Video streaming](13-video-streaming-youtube-netflix.md) · [Object storage](33-object-storage-s3.md) · [Dropbox/Drive](17-dropbox-google-drive.md) · [Unique ID generator](06-unique-id-generator.md) · [Notification system](09-notification-system.md) · [Chat](11-chat-system-whatsapp.md)
- **LLD:** [Social network](../../LLD/06-lld-problems/32-social-network.md)

**External**
- [Instagram Engineering — Sharding & IDs at Instagram](https://instagram-engineering.com/sharding-ids-at-instagram-1cf5a71e5a5c)
- [High Scalability — Instagram Architecture: 14 Million Users, Terabytes of Photos, 100s of Instances, Dozens of Technologies](http://highscalability.com/blog/2011/12/6/instagram-architecture-14-million-users-terabytes-of-photos.html)
- [Instagram Engineering — What Powers Instagram: Hundreds of Instances, Dozens of Technologies](http://instagram-engineering.tumblr.com/post/13649370142/what-powers-instagram-hundreds-of-instances)
- [Beaver et al. — Finding a Needle in Haystack: Facebook's Photo Storage (OSDI 2010)](https://www.usenix.org/legacy/event/osdi10/tech/full_papers/Beaver.pdf)
- [Muralidhar et al. — f4: Facebook's Warm BLOB Storage System (OSDI 2014)](https://www.usenix.org/system/files/conference/osdi14/osdi14-paper-muralidhar.pdf)
- [High Scalability — Flickr Architecture](http://highscalability.com/flickr-architecture)
- [libvips — fast image processing library](https://www.libvips.org/)
- [tus.io — open protocol for resumable uploads](https://tus.io/)
- [Amazon S3 — Multipart upload overview](https://docs.aws.amazon.com/AmazonS3/latest/userguide/mpuoverview.html)
- [system-design-primer](https://github.com/donnemartin/system-design-primer) · [ByteByteGo system-design-101](https://github.com/ByteByteGoHq/system-design-101)
