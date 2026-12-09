# Design a Video Streaming Platform (YouTube / Netflix)

> **Difficulty:** Hard · **Frequently reported at:** Google, Meta, Amazon, Netflix (widely listed in Grokking / ByteByteGo / Hello Interview style lists) · **Time budget:** 45 min
> **Roadmap topics exercised:** [CDN](../03-networking-dns-cdn/02-content-delivery-networks.md), [Message queues](../07-asynchronism/01-message-queues.md), [Task queues](../07-asynchronism/02-task-queues-and-background-jobs.md), [Sharding](../05-databases/04-sharding-and-partitioning.md), [Caching](../06-caching/01-caching-fundamentals-and-layers.md), [Back pressure](../07-asynchronism/03-back-pressure.md)

## 1. Problem statement & clarifying questions

Design a service where users **upload videos** and other users **watch them on any device and network**, with search/recommendation around it. Two flavours exist and interviewers expect you to pick one explicitly:

| Flavour | Example | Content | Hard part |
|---|---|---|---|
| UGC (user-generated) | YouTube, Instagram Reels | Millions of uploaders, long-tail catalogue | Upload + transcode firehose, long-tail cache misses |
| Premium / licensed | Netflix, Disney+ | Small curated catalogue (~10–20k titles) | Predictive pre-positioning on ISP boxes, DRM, per-title encoding |

**Questions to ask**
- *Scope:* upload + playback only, or also search, recommendations, comments, live streaming? (assume: upload, playback, basic search/metadata; recommendations are a black box)
- *Scale:* DAU, videos per day, average video length, max length (assume YouTube-class)?
- *Devices/network:* mobile, TV, web; flaky networks? (yes → adaptive bitrate is mandatory)
- *Content protection:* DRM / signed URLs required? (assume signed URLs for UGC, DRM mention for premium)
- *Latency:* time-to-first-frame target? upload-to-playable target? (assume start < 2 s, 720p playable in a few minutes after upload)
- *Regions:* global? (yes, multi-region with CDN)

**Assumptions:** UGC-style, 500M DAU, 2.5B views/day, 500 hours of video uploaded per minute, live streaming out of scope.

## 2. Requirements

**Functional (in scope)**
1. Upload a video (large file, resumable) with title/description/thumbnail.
2. Video is processed and becomes watchable in multiple resolutions.
3. Stream video with smooth adaptation to bandwidth (adaptive bitrate), seek, resume.
4. Search/browse by title, channel; view counts, likes (approximate OK).

**Out of scope:** live streaming, recommendations ML, ads, comments, monetization, DRM details (mentioned only).

**Non-functional**
| Property | Target |
|---|---|
| Availability | Playback 99.99%; upload 99.9% (playback is the money path) |
| Latency | Time to first frame < 2 s p95; rebuffer ratio < 0.5% |
| Scalability | ~30k views/s avg, ~100k/s peak; ~tens of Tbps egress |
| Durability | Original uploads: 11 nines (never lose the source) |
| Consistency | Metadata eventually consistent is fine; view counts approximate; an uploaded video must not be published until fully processed (read-your-writes for the uploader) |
| Cost | Egress and storage dominate bill → cost-aware design (codec choice, tiering, ISP caches) |

## 3. Capacity estimation

**Traffic**
```
DAU                      = 500M
Views / user / day       = 5            → 2.5B views/day
Avg view QPS             = 2.5e9 / 86,400 ≈ 29k/s
Peak (3x)                ≈ 90k playback-start requests/s
Uploads                  = 500 h/min = 30,000 h/h = 720,000 h of video/day
```

**Storage (uploads)**
```
Video-seconds per day    = 720,000 h × 3600 = 2.59e9 s
Source bitrate (avg)     ≈ 4 Mbps = 0.5 MB/s
Source bytes / day       = 2.59e9 × 0.5 MB ≈ 1.3 PB/day
Transcoded ladder        ≈ 1–1.5x source (many renditions but small ones; plus VP9/AV1 copies) → take 1.3 PB
Total / day              ≈ 2.6 PB/day   → ~950 PB/year ≈ ~1 EB/year (before replication)
With 3x replication / EC 1.5x → ~1.5–3 EB/year raw
```
Conclusion: object storage with **erasure coding** and **tiering** (hot → warm → cold), plus aggressive pruning of unwatched renditions (re-transcode on demand for the long tail).

**Egress bandwidth**
```
Avg watch time           = 6 min per view
Watch-seconds / day      = 2.5e9 × 360 s = 9e11 s
Avg concurrent viewers   = 9e11 / 86,400 ≈ 10.4M
Peak concurrent (3x)     ≈ 31M
Avg delivered bitrate    ≈ 3 Mbps
Peak egress              ≈ 31M × 3 Mbps ≈ 93 Tbps
```
No origin can serve this: **>95% must be served from CDN / ISP-embedded caches**. Origin egress budget ≈ 5% ≈ 5 Tbps.

**Cache sizing (CDN)** — video popularity is Zipfian: top ~1% of videos ≈ 70–80% of watch time. If hot set = 1% of 800M videos × ~100 MB (multi-rendition avg) = 800 TB globally, spread over thousands of edge nodes (each 100–500 TB NVMe/HDD) → very feasible.

**Metadata**: 800M videos × ~2 KB = 1.6 TB (fits easily; sharded for QPS, not size). View-count events: 30k/s × ~100 B = 3 MB/s into a stream.

## 4. API design

All control-plane APIs go through an API gateway with OAuth2 bearer tokens. The **data plane** (bytes) never touches app servers: uploads go straight to object storage via pre-signed URLs; playback goes to CDN.

```http
# 1. Initiate resumable upload
POST /v1/videos
Authorization: Bearer <token>
Idempotency-Key: 7c1f...
{ "title": "...", "description": "...", "sizeBytes": 2147483648, "contentType": "video/mp4" }
→ 201 { "videoId": "v_9fQ2x", "uploadId": "u_81d", "partSizeBytes": 16777216,
        "partUrls": ["https://upload.cdn/.../part/1?sig=..."], "expiresAt": "..." }

# 2. Upload parts directly to object store (multipart / tus-style resumable)
PUT  <presigned partUrl>   (16 MB chunks, retried independently)

# 3. Complete
POST /v1/videos/{videoId}/complete   { "uploadId": "u_81d", "parts": [{"n":1,"etag":"..."}] }
→ 202 { "status": "PROCESSING" }

# 4. Status (poll or push via webhook/SSE)
GET  /v1/videos/{videoId}  → { "status": "PROCESSING|READY|FAILED", "renditions": [...], "progress": 0.62 }

# 5. Playback manifest
GET  /v1/videos/{videoId}/playback
→ 200 { "manifestUrl": "https://cdn.example/v/v_9fQ2x/master.m3u8?exp=...&sig=...",
        "drm": null, "thumbnailSprite": "..." }

# 6. Search / browse (cursor pagination)
GET  /v1/search?q=lofi&limit=20&cursor=eyJ...
# 7. Telemetry (batched, fire-and-forget)
POST /v1/events/playback  [ {"videoId":..., "t":..., "event":"heartbeat|rebuffer|bitrate_switch", ...} ]
```
Notes: the manifest and segments are **plain HTTP GETs of static files** (HLS/DASH) → trivially cacheable ([CDN](../03-networking-dns-cdn/02-content-delivery-networks.md)). Auth is by **signed URL / signed cookie with expiry** (valet-key pattern, see [security patterns](../11-reliability-resiliency-security/03-security-patterns.md)).

## 5. Data model

| Store | Data | Choice & reason |
|---|---|---|
| **Object store** (S3/GCS/Colossus/HDFS) | raw uploads, transcoded segments, thumbnails | Immutable blobs, EC, cheap |
| **Metadata DB** | video, channel, rendition rows | Sharded MySQL/Vitess or Spanner/Cassandra; read-heavy → cache in front |
| **Counters** | views, likes | Streaming aggregation → periodic batch write; Redis/Cassandra counters |
| **Search index** | title, tags, transcript | Elasticsearch/Lucene, built async from CDC |
| **Watch history / progress** | per-user | Wide-column (Cassandra/Bigtable), key = user_id |

```sql
videos(
  video_id        BIGINT PK,         -- snowflake-style; shard key = video_id
  uploader_id     BIGINT,
  title           VARCHAR, description TEXT,
  status          ENUM('UPLOADING','PROCESSING','READY','FAILED','TAKEN_DOWN'),
  duration_ms     INT, source_object_key VARCHAR,
  created_at      TIMESTAMP, visibility ENUM(...)
);  -- partition: hash(video_id); secondary index by uploader_id via index table

renditions(
  video_id BIGINT, rendition_id VARCHAR,      -- e.g. '1080p_h264_5000k'
  codec VARCHAR, bitrate_kbps INT, width INT, height INT,
  playlist_key VARCHAR, segment_prefix VARCHAR,
  PRIMARY KEY (video_id, rendition_id)         -- co-located with video
);

channel_videos(channel_id BIGINT, created_at TIMESTAMP, video_id BIGINT,
  PRIMARY KEY (channel_id, created_at DESC));   -- Cassandra-style wide row

watch_progress(user_id BIGINT, video_id BIGINT, position_ms INT, updated_at TIMESTAMP,
  PRIMARY KEY (user_id, video_id));             -- partition key user_id
```
Why partition on `video_id`: playback lookups are by id (uniform distribution via hash). Channel pages use a separate table keyed by `channel_id` (denormalization, see [federation & denormalization](../05-databases/05-federation-and-denormalization.md)). A mega-channel is a hot partition → cache + bucket the key (`channel_id, month`).

**Object layout** (immutable, versioned by content hash):
```
/raw/{videoId}/original.mp4
/v/{videoId}/master.m3u8
/v/{videoId}/{rendition}/index.m3u8
/v/{videoId}/{rendition}/seg_00001.m4s     (2–6 s each, CMAF fMP4)
```

## 6. High-level architecture

```mermaid
flowchart LR
  subgraph Client
    U[Uploader app]
    P[Player app - ABR]
  end
  U -->|1 init| GW[API Gateway]
  GW --> VS[Video Service]
  VS --> MD[(Metadata DB)]
  U -->|2 multipart PUT presigned| OS[(Object Store - raw)]
  OS -->|3 upload-complete event| Q[[Kafka: video-uploaded]]
  Q --> ORCH[Workflow Orchestrator - DAG]
  ORCH --> SPL[Splitter - GOP chunks]
  SPL --> TQ[[Task queue]]
  TQ --> W["Transcode Workers (CPU/GPU/ASIC pool)"]
  W --> OS2[(Object Store - renditions)]
  ORCH --> PKG[Packager + Manifest]
  PKG --> OS2
  ORCH --> MD
  ORCH --> IDX[Search Indexer] --> ES[(Search)]
  P -->|A get manifest| GW
  P -->|B get segments| CDN[CDN edge / ISP cache]
  CDN -->|miss| MID[Regional mid-tier cache]
  MID -->|miss| OS2
  P -->|C telemetry| EV[[Event stream]] --> AGG[Aggregators] --> CNT[(Counters / Analytics)]
```

**Upload path**
1. Client calls `POST /videos`; Video Service creates row `status=UPLOADING`, returns pre-signed multipart URLs.
2. Client uploads 8–16 MB parts in parallel to the **nearest regional ingest endpoint** (resumable; only failed parts retried).
3. Object store emits an event; orchestrator starts the **transcode DAG** (deep dive 1).
4. When the minimum ladder (e.g. 360p/720p) is ready, flip `status=READY` (progressive publishing); higher renditions arrive later.

**Playback path**
1. Player calls `/playback` → gets signed master manifest URL (+ DRM license URL for premium).
2. Player fetches master playlist, picks initial rendition from a bandwidth estimate, fetches segments from the CDN.
3. Each segment download informs the throughput estimator; the **ABR algorithm** decides next segment's rendition (deep dive 2).
4. CDN edge hit → serve; miss → mid-tier → origin (with request coalescing so one miss triggers one origin fetch).

## 7. Deep dives

### 7.1 Upload → transcode DAG

**Why a DAG, not one big ffmpeg job?** A 2-hour 4K source takes many hours to encode serially. Splitting makes latency ~ `longest chunk` instead of `total`, and lets us retry only failed pieces.

```mermaid
flowchart TD
  A[Validate + probe: codec, duration, malware, policy] --> B[Split into GOP-aligned chunks ~ 10-60 s]
  B --> C1[Encode chunk x ladder rung 1]
  B --> C2[Encode chunk x ladder rung 2]
  B --> Cn[Encode chunk x ladder rung N]
  A --> D[Audio extract + encode AAC/Opus]
  A --> E[Thumbnails + sprite sheet + preview]
  A --> F[Content ID / safety classification]
  C1 --> G[Stitch / package to CMAF segments]
  C2 --> G
  Cn --> G
  D --> G
  G --> H[Write manifests: master + media playlists]
  H --> I[Publish: status=READY, invalidate caches, index search]
  F --> I
```

Key design points:
- **Chunking on keyframe (GOP) boundaries** so chunks are independently decodable. Parallelism = chunks × ladder rungs. Orchestrators: Netflix Cosmos / Conductor-like workflow engines, Google's internal pipeline, Temporal/Airflow/Step Functions for a DIY build.
- **Idempotent tasks**: output key = `hash(input chunk + encode params)`; reruns overwrite the same object. At-least-once task delivery ([idempotent operations](../07-asynchronism/04-idempotent-operations.md)).
- **Heterogeneous worker pools**: CPU for x264, GPU/ASIC (YouTube's VCU "Argos") for VP9/AV1; spot/preemptible instances are fine because tasks are small and retryable.
- **Priority queues**: new uploads from a popular channel > re-encodes of old videos; shed/queue-level [back pressure](../07-asynchronism/03-back-pressure.md) when a spike (e.g. a live event ends) arrives.
- **Encoding ladder**: classic fixed ladder (e.g. 240p/360p/480p/720p/1080p/1440p/2160p) vs **per-title / per-shot encoding** (Netflix): analyse complexity and pick the bitrate where quality (VMAF) saturates; saves ~20–30%+ bandwidth for the same quality.
- **Codec economics**: H.264 everywhere (compat), VP9/AV1 for popular videos (30–50% smaller but 5–20x more CPU) → only spend the encode cost where view count will amortise it. Cold videos get a cheap ladder, promoted later when they trend.
- **Failure handling**: poison inputs (corrupt files) → bounded retries → DLQ + `FAILED` status with reason surfaced to uploader.

### 7.2 Adaptive bitrate streaming (HLS / DASH) and the player

**Protocols.** Both slice each rendition into 2–10 s segments and describe them in a manifest; the client pulls segments over plain HTTP.

| | HLS (Apple, RFC 8216) | MPEG-DASH |
|---|---|---|
| Manifest | `.m3u8` text playlists (master → media) | `.mpd` XML |
| Segments | TS or fMP4/CMAF | fMP4/CMAF |
| Ecosystem | Native on Apple, widely supported elsewhere | Android, smart TVs, browsers via MSE |
| Today | **CMAF** lets one set of segments serve both | |

```
#EXTM3U
#EXT-X-STREAM-INF:BANDWIDTH=800000,RESOLUTION=640x360,CODECS="avc1.4d401e,mp4a.40.2"
360p/index.m3u8
#EXT-X-STREAM-INF:BANDWIDTH=2800000,RESOLUTION=1280x720
720p/index.m3u8
#EXT-X-STREAM-INF:BANDWIDTH=5000000,RESOLUTION=1920x1080
1080p/index.m3u8
```

**Why HTTP segments (and not RTSP/RTMP push)?** Reuses CDNs, caches, firewalls; stateless servers; trivially scales; the client holds the intelligence.

**ABR logic (client side):**
- *Throughput-based*: estimate = EWMA/harmonic mean of recent segment download rates; pick highest rung below `0.8 × estimate`.
- *Buffer-based (BBA, used by Netflix research)*: choose rung from current buffer level — low buffer → lowest rung, high buffer → upgrade. More stable under noisy throughput.
- *Hybrid / MPC*: model-predictive control over next N segments to maximise `quality − λ·rebuffer − μ·switches`.
- Startup: begin at a conservative rung (often 360p/480p), upgrade after 2–3 segments → fast time-to-first-frame.

**Segment length trade-off:** short (2 s) = faster adaptation and lower live latency but more requests, worse compression (more keyframes) and bigger manifests; long (10 s) = fewer requests, better compression, slow adaptation. 4–6 s is the common VOD compromise.

### 7.3 CDN and Netflix Open Connect

**Tiered caching:** `Player → Edge (PoP) → Regional mid-tier → Origin (object store)`. Origin shield + request coalescing prevent stampedes on viral videos ([cache stampede](../06-caching/03-eviction-and-invalidation.md)).

**Netflix Open Connect:** instead of renting generic CDN capacity, Netflix ships its own appliances (OCAs) **inside ISP networks and IXPs**. Because the catalogue is small and predictable:
1. Overnight (off-peak) **fill**: popularity predictions drive which titles/renditions are pushed to which OCAs (proactive push CDN, not pull).
2. Control plane (running on AWS) at playback start returns a **ranked list of OCA URLs** based on client IP/ISP, BGP/health, load, and file presence.
3. Result: >90% of traffic served from within the viewer's ISP; origin/transit cost near zero at peak.

**UGC (YouTube-like) is the opposite problem:** huge long-tail; ~hot 1% handled by edge cache (pull-through), mid-tail by regional tiers, the tail by origin with **cache-fill admission policies** (don't cache a first-time-seen object; admit on second hit, using a Bloom-filter-based "seen once" check — see [probabilistic data structures](../12-distributed-systems-advanced/04-probabilistic-data-structures.md)).

**Hot-content mitigations:** pre-warm CDNs on scheduled premieres, consistent hashing of video→cache server inside a PoP to avoid duplicate storage, multi-CDN with steering based on real-user-measurement telemetry.

### 7.4 View counting & metadata at scale (brief)
30k–100k view events/s. Write path: client heartbeat → regional collector → Kafka → stream aggregator (windowed) → batched counter updates; display is approximate (+ fraud/bot filtering pass that can retroactively correct). Never `UPDATE videos SET views = views+1` on the hot row (hot-key; see [sharding](../05-databases/04-sharding-and-partitioning.md)).

## 8. Scaling, bottlenecks & failure modes

| Risk | What happens | Mitigation |
|---|---|---|
| Viral video / premiere | Thundering herd on one object; origin overload | Origin shield, request coalescing, pre-warm, replicate hot object across more edge nodes |
| Upload surge (event ends) | Transcode queue grows, "processing…" for hours | Priority + autoscaled spot fleet, publish low-res first, degrade ladder temporarily |
| Poison video | Worker crash-loop | Bounded retries, DLQ, sandboxed (seccomp) ffmpeg workers — decoders are an attack surface |
| Worker lost mid-encode | Task incomplete | Visibility timeout → re-queue; idempotent output keys |
| CDN PoP outage | Viewers stalled | DNS/anycast/steering fail over to next-closest PoP; player retries alternate host from manifest |
| Region outage (control plane) | Can't fetch manifests/upload | Multi-region metadata (async replication); manifest URLs cached; playback continues from already-loaded manifest |
| Metadata DB hot shard | Popular channel/video | Cache aside + hot-key replication, shard on hash(video_id) |
| Storage growth ~1 EB/yr | Cost explodes | Erasure coding, tiering, delete unwatched renditions & re-encode on demand, dedup identical re-uploads (content hash/fingerprint) |
| Copyright takedown | Must propagate quickly | Status flag + CDN purge API + signed-URL expiry bounds exposure |

**What breaks first at 10×:** egress cost and CDN capacity (→ ISP caches, better codecs), then transcode compute (→ ASICs, per-title budget), then metadata DB QPS (→ more cache, more shards).

## 9. Trade-offs & alternatives

| Decision | Option A | Option B | Choice |
|---|---|---|---|
| Delivery protocol | HLS/DASH over HTTP | RTMP/WebRTC | HTTP segments for VOD (cacheable); WebRTC/LL-HLS only for ultra-low-latency live |
| Transcode timing | Eager full ladder | Lazy (on first request) | Eager minimal ladder + lazy/hot-promotion for expensive codecs |
| CDN model | Pull (on-demand) | Push/pre-position (Open Connect) | Push for small predictable catalogue; pull + tiers for UGC |
| Chunk size (encode) | Small → more parallel | Large → better quality | GOP-aligned 10–60 s |
| Count accuracy | Exact synchronous | Approximate async | Approximate + batch reconcile |
| Storage | Replicated | Erasure coded | EC (cost) with replicated hot tier |
| Upload path | Through app servers | Pre-signed direct-to-store | Direct (app servers never carry bytes) |

## 10. Follow-up questions (with answers)

1. **How do you resume an interrupted 5 GB upload?** Multipart upload with fixed-size parts; client asks `ListParts` (or server returns completed part numbers) and uploads only missing parts; each part checksummed (MD5/CRC32C); `complete` is idempotent.
2. **How do you make the video playable ASAP after upload?** Publish progressively: transcode the first few minutes/low rungs first (or all chunks at the lowest rungs), flip to READY, then add higher renditions and update the master manifest (players re-read manifest on next session).
3. **How do you pick the bitrate ladder?** Start with a fixed ladder; improve via per-title encoding: encode samples at multiple resolution/CRF pairs, compute VMAF vs bitrate convex hull, choose rungs on the hull. Animation needs far fewer bits than sports.
4. **How would you reduce CDN egress cost?** Better codecs (AV1) for popular content, per-title encoding, ISP-embedded caches/peering, cache-admission policies, bitrate caps on mobile data-saver, avoid re-fetching with long immutable `Cache-Control`.
5. **How do you prevent hot-linking / unauthorized access?** Signed URLs / cookies with short expiry bound to path prefix (and optionally IP); DRM (Widevine/FairPlay/PlayReady) for premium; tokens validated at the edge so origin isn't hit.
6. **Live streaming — what changes?** Ingest via RTMP/SRT/WebRTC, real-time transcoding with tiny segments (1–2 s, LL-HLS/LL-DASH chunked transfer), sliding-window manifest, no pre-positioning; latency vs reliability trade-off (glass-to-glass 3–10 s typical; <1 s needs WebRTC).
7. **How do you handle the "resume where I left off" feature?** Heartbeat every ~10–30 s writes `(user, video, position)` to a user-keyed wide-column store, last-write-wins; read on playback start. Coalesce writes client-side to cut QPS.
8. **How are thumbnails/preview-on-hover served?** Generated in the DAG, packed into sprite sheets or short mp4 previews, served as static CDN objects.
9. **How do you detect duplicate/re-uploaded content?** Perceptual fingerprints (audio + video) matched against a fingerprint index (Content-ID style) in parallel with transcoding; matches trigger policy actions.
10. **What if the metadata DB is down?** Playback of already-open sessions continues (manifest + segments from CDN); new `/playback` calls served from cache for popular ids; degrade gracefully—hide uncached long-tail rather than fail the whole home page.
11. **How would you do multi-region?** Uploads land in nearest region; renditions replicated asynchronously to regions where views are predicted; metadata multi-leader or Spanner-style global; CDN is the global layer. See [high availability patterns](../11-reliability-resiliency-security/01-high-availability-patterns.md).
12. **How do you measure quality of experience?** Client telemetry: startup time, rebuffer ratio, average bitrate, bitrate switches, playback failures; aggregated per CDN/ISP/device to drive steering and alerts ([monitoring](../09-monitoring/03-instrumentation-visualization-alerts.md)).

## 11. Level calibration

| Level | What it looks like |
|---|---|
| **Mid (L4/SDE-2)** | Upload to blob store, async transcode queue, serve via CDN, shard metadata. Mentions HLS by name. Estimation roughly right. |
| **Senior (L5)** | Pre-signed multipart uploads, chunked parallel transcode DAG with idempotency/retries, ABR explained (buffer vs throughput), tiered CDN, hot-video and viral handling, cost awareness (EC, codec trade-off). Clear failure modes. |
| **Staff (L6+)** | Drives the cost model (egress dominates; ISP caches, per-title encoding, codec ROI), predictive pre-positioning, QoE telemetry loop driving CDN steering, security of transcoding sandboxes, content-ID/takedown flows, live vs VOD architecture split, org/operational concerns (capacity planning, burst fleets, SLOs). |

## 12. Pitfalls / red flags

- ❌ Streaming video **through app servers** or storing videos in a relational DB.
- ❌ One monolithic encode per video (no chunking/parallelism, no retry granularity).
- ❌ Ignoring adaptive bitrate — "just serve the mp4" fails on mobile networks.
- ❌ No estimation of egress → missing that bandwidth/cost is the dominant constraint.
- ❌ Incrementing a single counter row per view (hot row).
- ❌ Forgetting CDN invalidation/takedown and signed URL expiry.
- ❌ Treating transcoders as trusted (they parse hostile input).
- ⚠️ Over-engineering recommendations/search when the question is about delivery pipeline.

## 13. Roadmap concepts used (cross-links) & sources

**In this repo:** [CDN](../03-networking-dns-cdn/02-content-delivery-networks.md) · [HTTP/TCP/UDP](../03-networking-dns-cdn/03-http-tcp-udp.md) · [Message queues](../07-asynchronism/01-message-queues.md) · [Task queues](../07-asynchronism/02-task-queues-and-background-jobs.md) · [Kafka](../07-asynchronism/05-kafka-and-event-streaming.md) · [Idempotency](../07-asynchronism/04-idempotent-operations.md) · [Sharding](../05-databases/04-sharding-and-partitioning.md) · [Caching strategies](../06-caching/02-caching-strategies.md) · [Back-of-envelope](../01-foundations/05-back-of-envelope-estimation.md) · [Valet key](../10-cloud-design-patterns/02-data-management-patterns.md) · [Object storage case study](./33-object-storage-s3.md) · [CDN case study](./32-content-delivery-network.md) · LLD sibling: [music streaming](../../LLD/06-lld-problems/31-music-streaming.md)

**External sources**
- [Netflix Open Connect](https://openconnect.netflix.com/) — OCA architecture and fill strategy
- [Netflix TechBlog: Per-Title Encode Optimization](https://netflixtechblog.com/per-title-encode-optimization-7e99442b62a2) and [Dynamic Optimizer](https://netflixtechblog.com/dynamic-optimizer-a-perceptual-video-encoding-optimization-framework-e19f1e3a277f)
- [Netflix TechBlog: Cosmos platform](https://netflixtechblog.com/the-netflix-cosmos-platform-35c14d9351ad)
- [RFC 8216 — HTTP Live Streaming](https://datatracker.ietf.org/doc/html/rfc8216) · [DASH Industry Forum](https://dashif.org/)
- [ByteByteGo system-design-101](https://github.com/ByteByteGoHq/system-design-101) — "How does YouTube/Netflix work" illustrations
- [donnemartin/system-design-primer](https://github.com/donnemartin/system-design-primer)
- Huang et al., "A Buffer-Based Approach to Rate Adaptation" (SIGCOMM 2014) — buffer-based ABR
