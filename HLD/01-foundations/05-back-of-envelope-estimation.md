# Back-of-the-Envelope Estimation

> **Roadmap node(s):** *(supporting skill for every roadmap node — capacity estimation, powers of two, latency numbers)* · **Level:** Beginner → Intermediate · **Read time:** ~35 min
> **Prerequisites:** [Latency vs Throughput](04-latency-vs-throughput.md) · [How to approach System Design](02-how-to-approach-system-design.md)

## 1. TL;DR
- Estimation is **not about accuracy; it's about the order of magnitude** and about using the number to **make a design decision** (shard or not? cache or not? CDN or not?).
- Memorise a tiny set of constants: **86,400 s/day ≈ 10⁵**, **~2.6 M s/month**, **~31.5 M s/year ≈ 3×10⁷**; **1 M requests/day ≈ 12 QPS**; **peak ≈ 2–3× average**.
- The recipe: **Users → actions/user/day → QPS (avg, peak) → bytes/action → storage/day/year (× replication) → bandwidth → cache size → servers.**
- Know the **powers of two** (KB→PB) and the **latency numbers** (memory ≈ 100 ns, SSD ≈ 100 µs, same-DC RTT ≈ 0.5 ms, cross-continent RTT ≈ 150 ms).
- Always **state assumptions, round aggressively, show units, sanity-check** against a real-world anchor.
- Three full worked examples below: **Twitter, YouTube, WhatsApp**.

## 2. Why this matters in interviews
Step 3 of the [framework](02-how-to-approach-system-design.md). Interviewers use it to test whether you can reason quantitatively and *let numbers pick the architecture*. A 40 QPS system doesn't need Kafka; a 5 Tbps system can't skip a CDN. Frequently appears at the start of every case study ([URL shortener](../13-case-studies/01-url-shortener.md), [news feed](../13-case-studies/10-news-feed-twitter.md), [chat](../13-case-studies/11-chat-system-whatsapp.md), [video](../13-case-studies/13-video-streaming-youtube-netflix.md)). Quick-reference version: [numbers & formulas cheatsheet](../../interview-prep/05-numbers-and-formulas-cheatsheet.md).

## 3. Core concepts (from first principles)

### 3.1 Why estimate at all?
Because architecture is a function of magnitude:

| Estimate says… | Design consequence |
|---|---|
| < ~1K QPS, < 1 TB | Single managed DB + replica is plenty |
| 10K–100K QPS reads | Cache layer + read replicas |
| > ~10K writes/s sustained or > ~10 TB hot data | Partition/shard, or use a horizontally scalable store |
| > 10 Gbps egress | CDN/edge caching mandatory |
| Petabytes | Object storage, tiered cold storage, erasure coding |
| 100M+ concurrent connections | Dedicated connection gateways, partitioned presence |

### 3.2 Time constants

| Quantity | Exact | Use |
|---|---|---|
| Seconds / minute / hour | 60 / 3,600 | — |
| Seconds / day | 86,400 | **≈ 10⁵** (round up, makes mental math easy) |
| Seconds / month (30 d) | 2,592,000 | **≈ 2.5 M** |
| Seconds / year | 31,536,000 | **≈ 3 × 10⁷** |

**Conversion shortcuts**
- **1 M events/day ≈ 12 per second** (10⁶ / 10⁵ = 10, using 86,400 gives 11.6).
- 100 M/day ≈ 1.2 K/s · 1 B/day ≈ 12 K/s · 10 B/day ≈ 120 K/s · 100 B/day ≈ 1.2 M/s.
- **Peak ≈ 2–3× average** (social/consumer), up to 5–10× for event-driven spikes (flash sales, live sports, New Year's Eve).

### 3.3 Powers of two (data sizes)

| Power | Exact value | Approx | Name | Short |
|---|---|---|---|---|
| 2¹⁰ | 1,024 | 10³ (thousand) | Kilobyte | KB |
| 2²⁰ | 1,048,576 | 10⁶ (million) | Megabyte | MB |
| 2³⁰ | 1,073,741,824 | 10⁹ (billion) | Gigabyte | GB |
| 2⁴⁰ | ≈ 1.1 × 10¹² | 10¹² (trillion) | Terabyte | TB |
| 2⁵⁰ | ≈ 1.13 × 10¹⁵ | 10¹⁵ | Petabyte | PB |
| 2⁶⁰ | ≈ 1.15 × 10¹⁸ | 10¹⁸ | Exabyte | EB |

Ladder: **1 KB × 1,000 = 1 MB × 1,000 = 1 GB × 1,000 = 1 TB × 1,000 = 1 PB × 1,000 = 1 EB**. Each step is ×1,000 for estimation purposes.

**Useful ID-space sizes:** 2³² ≈ 4.3 B · 2⁶⁴ ≈ 1.8 × 10¹⁹ · 62⁶ ≈ 5.7 × 10¹⁰ (56.8 B) · 62⁷ ≈ 3.5 × 10¹² (3.5 T) · 62⁸ ≈ 2.2 × 10¹⁴.

### 3.4 Latency numbers every engineer should know
Based on Jeff Dean's well-known list, updated by Colin Scott/others (ballpark; hardware varies, modern NVMe and 25–100 GbE are faster than the classic numbers).

| Operation | Time | Scale-up intuition (1 ns = 1 s) |
|---|---|---|
| L1 cache reference | ~0.5–1 ns | 1 s |
| Branch mispredict | ~5 ns | 5 s |
| L2 cache reference | ~7 ns | 7 s |
| Mutex lock/unlock | ~25 ns | 25 s |
| **Main memory (RAM) reference** | **~100 ns** | 1.5 min |
| Compress 1 KB (fast codec, e.g. Snappy/LZ4) | ~2–3 µs | 40 min |
| Send 1 KB over 1 Gbps network (transmit time) | ~10 µs | 3 h |
| **Read 4 KB random from SSD** | **~100–150 µs** (NVMe ~20–100 µs) | 1.5 days |
| Read 1 MB sequentially from RAM | ~250 µs | 3 days |
| **Round trip within same datacenter** | **~0.5 ms** | 6 days |
| Read 1 MB sequentially from SSD | ~1 ms (NVMe faster) | 11 days |
| **HDD seek** | **~10 ms** | 4 months |
| Read 1 MB sequentially from HDD | ~20–30 ms | ~1 year |
| **Cross-region RTT (e.g., US East ↔ Europe)** | **~70–100 ms** | ~3 years |
| Cross-continent RTT (CA ↔ Netherlands ↔ CA, classic) | ~150 ms | ~5 years |

**Takeaways**
1. **Memory ≫ SSD ≫ disk ≫ network (WAN)** — each step is ~10²–10³× slower. ⇒ cache hot data in RAM.
2. **Sequential ≫ random** (esp. HDD) ⇒ log-structured storage, append-only.
3. **Avoid cross-region round trips on the critical path**; one WAN round trip equals hundreds of in-DC calls.
4. **Compress before sending** large payloads over the WAN when CPU is cheap.
5. A **DB query ≈ 1–10 ms; Redis GET ≈ 0.2–1 ms (same AZ); a call to another microservice ≈ 1–5 ms** typical.

### 3.5 Throughput rules-of-thumb (order of magnitude; always benchmark!)

| Component | Rough capacity per node |
|---|---|
| Web/app server (simple JSON API) | ~1K–10K req/s (language/IO dependent) |
| Relational DB (PostgreSQL/MySQL), simple indexed queries | ~5K–20K reads/s; ~1K–5K writes/s (hardware, durability settings) |
| Redis / Memcached single node | ~50K–200K ops/s (small values) |
| Kafka broker | 100s of MB/s sustained writes (batched, partitioned) |
| Cassandra/DynamoDB-style node | ~5K–20K ops/s per node, scales linearly with nodes |
| NIC | 1/10/25/100 Gbps = 125 MB/s / 1.25 / 3.1 / 12.5 GB/s |
| HDD / SATA SSD / NVMe sequential | ~150 MB/s / ~500 MB/s / ~3 GB/s |
| WebSocket connections per tuned server | ~100K–1M (memory ≈ 5–20 KB each) |

### 3.6 Typical object sizes (to turn "per action" into bytes)

| Item | Size |
|---|---|
| ASCII char / UTF-8 (avg, mixed) | 1 B / ~1–4 B |
| int32 / int64 / timestamp / pointer | 4 B / 8 B |
| UUID (binary / string) | 16 B / 36 B |
| Tweet text (280 chars) + metadata row | ~0.3 KB + ~0.2 KB ≈ **0.5 KB** |
| Typical DB row (user profile) | ~1 KB |
| Web page HTML (compressed) | ~50–100 KB |
| Photo (phone JPEG, resized for feed / original) | ~200 KB–500 KB / 2–5 MB |
| Audio song (~3.5 min, 128–256 kbps) | ~3–7 MB |
| Video: 480p / 720p / 1080p / 4K streaming bitrate | ~1 / ~2.5 / ~5 / ~15–25 Mbps |
| 1 hour of 1080p video at 5 Mbps | 5 Mbps × 3,600 s = 18,000 Mb = **2.25 GB** |

(Bits vs bytes! **Mbps ÷ 8 = MB/s**. Network speeds are in bits, storage in bytes.)

## 4. How it works

### 4.1 The reusable estimation recipe

```mermaid
flowchart TD
    A["1. State assumptions: MAU, DAU, actions/user/day"] --> B["2. Total actions/day"]
    B --> C["3. Average QPS = actions/day / 86,400 (~1e5)"]
    C --> D["4. Peak QPS = avg x 2-3 (or event factor)"]
    D --> E["5. Split reads vs writes (read:write ratio)"]
    E --> F["6. Bytes per write -> storage/day -> /year -> x replication x retention"]
    E --> G["7. Bytes per read -> egress bandwidth (QPS x size)"]
    F --> H["8. Cache size ~ 20% of daily hot read data"]
    G --> H
    H --> I["9. Servers = peak QPS / per-server capacity / utilisation"]
    I --> J["10. Sanity check vs real-world anchor, then decide: shard? cache? CDN?"]
```

**The formulas**

| Quantity | Formula |
|---|---|
| Average QPS | `(DAU × actions per user per day) / 86,400` |
| Peak QPS | `avg QPS × peak factor (2–3, sometimes 10)` |
| Write QPS / Read QPS | split by read:write ratio |
| Storage per day | `new items/day × bytes/item` |
| Storage (N years) | `storage/day × 365 × N × replication factor (3×, or 1.4–1.5× erasure-coded)` (+ ~20–30% index/overhead) |
| Bandwidth (ingress/egress) | `QPS × bytes per request` (×8 for bits) |
| Cache memory (80/20 rule) | `0.2 × (daily read volume of unique items × item size)` |
| Servers | `peak QPS / (per-server QPS × target utilisation 0.5–0.7)` + N+1/AZ redundancy |
| Concurrent users (Little) | `arrival rate × session length` |
| Connections | `concurrent users × connections each` |

### 4.2 Method — "round, don't compute"
- Use **powers of ten** and one significant digit: 86,400 → 10⁵; 2.6 M → 3 M.
- Keep **units** on every line; convert bits↔bytes once.
- Do the **orders of magnitude first**, refine only if a decision hangs on it.
- **State the anchor:** "WhatsApp publicly reported ~100 B messages/day, which is ~1.2 M/s — my estimate is the same order, good."
- If the interviewer's numbers differ, plug theirs into the same formulas — the *method* is graded.

### 4.3 A decision table: numbers → components

| After estimation we see… | Then say… |
|---|---|
| Storage/year ≪ 1 TB, QPS ≪ 1K | "One replicated DB; no sharding." |
| Reads 100× writes, hot set fits in RAM | "Cache-aside with Redis; replicas." |
| Egress ≫ 10 Gbps of static/media bytes | "CDN + object storage; origin sees only misses." |
| Writes > 10K/s sustained | "Partition by key; append-only logs; async via queue." |
| Hot data > ~1 TB RAM | "Distributed cache cluster with consistent hashing." |
| Cross-region users | "Regional deployments; replicate read-mostly data." |

## 5. Real-world examples (anchors to sanity-check against)
Use these as "ballpark anchors" — figures are as publicly reported at various times; they drift, so use order of magnitude and say "roughly".

| System | Publicly reported ballpark | Source type |
|---|---|---|
| WhatsApp messages | ~100 B/day (2020 company statement), ~2 B+ users | Company announcements |
| YouTube uploads | ~500 hours of video uploaded per minute (2019 company stat) | Company stat |
| Twitter/X | ~500 M tweets/day (older, ~2020 estimates); historical ~6K tweets/s avg, record peaks > 140K/s | Company blog / press |
| Google search | ~8.5 B searches/day (~100K/s) | Industry estimates (e.g., Internet Live Stats); approximate |
| Netflix | Large share of peak-time downstream internet traffic in some regions (Sandvine reports) | Industry reports |
| Facebook | ~3 B monthly users | Company filings |
| Amazon Prime Day / Black Friday | Order of 100s of K orders/min peaks (varies by year) | Company/press |
| AWS S3 | Trillions of objects; 11 nines durability | AWS announcements/docs |

## 6. Hands-on examples — three full worked estimations

> Conventions: 1 day = 10⁵ s (≈ 86,400); K = 10³, M = 10⁶, B = 10⁹; peak = 3× avg unless stated.

### 6.1 Worked estimation #1 — Twitter-like service (timeline-centric)

**Assumptions (state aloud):**
- 300 M DAU. 10% of them post; each poster averages 2 tweets/day. Each DAU opens the app ~10 times/day and each open fetches a 20-tweet timeline.
- Tweet: 280 chars text ≈ 300 B + metadata (ids, timestamps, counters) ≈ 200 B → **0.5 KB**.
- 20% of tweets carry one image averaging 500 KB (video ignored here for brevity).
- Average follower count 200; heavy-tailed (celebrities with tens of millions).
- Retention: forever; 3× replication for text; media in object storage with ~1.5× erasure coding overhead.

**Traffic**
- Tweets/day = 300 M × 10% × 2 = **60 M/day**.
- Write QPS avg = 60 M / 10⁵ ≈ **~600–700/s** (using 86,400 → 694/s). Peak 3× ≈ **~2 K/s**.
- Timeline reads/day = 300 M × 10 = **3 B/day** → avg ≈ 3 B / 10⁵ = **30–35 K/s**; peak 3× ≈ **~100 K/s**.
- Read : write ≈ 3 B / 60 M = **50 : 1** ⇒ strongly read-heavy ⇒ precompute/cache timelines.

**Storage**
- Text: 60 M × 0.5 KB = 30 GB/day → ×365 ≈ **11 TB/year** → ×3 replication ≈ **33 TB/year** — *tiny*; text isn't the problem.
- Media: 60 M × 20% = 12 M images/day × 0.5 MB = **6 TB/day** → ×365 ≈ **2.2 PB/year** → ×1.5 (erasure coding) ≈ **3.3 PB/year** + resized variants (thumbnail/medium, ~+30–50%) ≈ **~4.5–5 PB/year**.
- ⇒ Object storage (S3-like) + CDN for media; text in a sharded store.

**Bandwidth**
- Timeline payload (text + metadata only, 20 tweets × 0.5 KB) ≈ 10 KB per read → 35 K/s × 10 KB = **350 MB/s ≈ 2.8 Gbps avg**, ~8–9 Gbps at peak (API tier) — manageable.
- Media egress: suppose each timeline view loads ~6 images × 150 KB (compressed variants) = 0.9 MB → 3 B × 0.9 MB = **2.7 PB/day ≈ 31 GB/s ≈ 250 Gbps avg** ⇒ CDN is **non-negotiable**; at a 95% CDN hit ratio origin sees ~12 Gbps.
- Ingress: 12 M images × 0.5 MB = 6 TB/day ≈ 70 MB/s ≈ 0.55 Gbps.

**Fan-out (design-shaping number)**
- Fan-out-on-write inserts per second (avg) = 700 tweets/s × 200 followers = **140 K timeline-list inserts/s** (peak ~420 K/s) — fine for a Redis cluster.
- A celebrity with 50 M followers → 50 M inserts for one tweet. At 100 K inserts/s that takes ~500 s ⇒ **hybrid**: fan-out-on-write for normal users, **fan-out-on-read (merge at query time)** for celebrities. See [News Feed case study](../13-case-studies/10-news-feed-twitter.md).

**Cache sizing**
- Timeline cache: keep the 800 most recent tweet IDs per *active* user; 8 B per ID → 6.4 KB/user. 300 M users × 6.4 KB ≈ **1.9 TB**; with 2× replication ≈ 4 TB ⇒ ~**30–60 Redis nodes** of 64–128 GB.
- Tweet-object cache: hot tweets (last ~2 days ≈ 120 M × 0.5 KB = 60 GB) — easily fits.

**Servers (rough)**
- API tier: 100 K peak RPS / (2 K RPS/server × 0.6) ≈ **~85** → ~130 with AZ-loss cover.

**Decisions this produced:** precomputed timelines in Redis, sharded tweet store (by tweet_id / user_id), object store + CDN for media, hybrid fan-out for celebrities, async fan-out workers off a queue.

### 6.2 Worked estimation #2 — YouTube-like video platform

**Assumptions:**
- 500 M DAU; each watches 5 videos/day; average watch time per video 6 min; blended streaming bitrate 3 Mbps (adaptive bitrate across 240p–4K).
- Uploads: 500 hours of video per minute (company stat) = **30,000 hours/hour = 720,000 hours/day**.
- Original upload ≈ 2 GB per hour of content (mixed resolutions). We keep the original + ~6–8 transcoded renditions; assume renditions together ≈ 1.5× original ⇒ **~5 GB per uploaded hour** total; with ~1.5× erasure-coded durability ⇒ **~7.5 GB**.
- Average video length ≈ 10 min ⇒ 720 K h × 6 = **~4.3 M videos uploaded/day**.

**Traffic**
- Views/day = 500 M × 5 = **2.5 B/day** ⇒ avg ≈ 2.5 B / 10⁵ = **~29 K views/s**, peak 3× ≈ **~90 K/s** (video-start requests: manifest + first segments).
- Upload requests = 4.3 M/day ⇒ **~50 uploads/s** avg (peak ~150/s) — tiny QPS but each is large and triggers heavy processing.
- Read : write (view : upload) ≈ 2.5 B : 4.3 M ≈ **~580 : 1**.

**Storage**
- Per day: 720 K h × 7.5 GB = **5.4 PB/day** ⇒ ×365 ≈ **~2 EB/year**. (Order of magnitude: *exabyte-scale*. Real operators use storage tiering: hot popular, cold for the long tail, and sometimes re-encode/drop little-watched renditions.)
- Metadata: 4.3 M videos/day × ~2 KB (title, description, tags, renditions, stats) = **~9 GB/day ≈ 3 TB/year** — trivially small; a sharded relational/NoSQL DB suffices. The *bytes* live in object storage.

**Bandwidth & concurrency**
- Bytes per view: 6 min = 360 s × 3 Mbps = 1,080 Mb = **135 MB**.
- Daily egress = 2.5 B × 135 MB ≈ **337 PB/day** ⇒ ÷ 86,400 s ≈ **3.9 TB/s ≈ 31 Tbps average**; peak (×2–3) → **~60–90+ Tbps**.
- Concurrent viewers (Little's Law): L = 29 K/s × 360 s ≈ **~10 M avg**, peak ~25–30 M. Check: 10 M × 3 Mbps = 31 Tbps ✓ (consistent).
- Ingress (uploads): 720 K h × 2 GB = 1.44 PB/day ≈ 17 GB/s ≈ **~135 Gbps** average, accepted at many edge regions with resumable/chunked uploads.

**Origin vs CDN**
- At a 95–98% CDN hit ratio, origin egress = 2–5% × 31 Tbps ≈ **0.6–1.5 Tbps**. Without a CDN, the numbers are physically impractical ⇒ **CDN + ISP-embedded caches (like Netflix Open Connect/Google Global Cache) are the central design element**.

**Transcoding compute (rough)**
- Assume one CPU core needs ~6 core-hours to transcode 1 hour of source into all renditions (a plausible order of magnitude; codec/preset dependent). Then 720 K h/day × 6 = **4.3 M core-hours/day ÷ 24 ≈ 180 K cores running continuously** — which is why hardware encoders (e.g. Google's VCU) and splitting each video into parallel chunks are used. Treat as order of magnitude only.

**Hot-cache sizing at the edge**
- Popularity is Zipf-like; if the top 1% of videos (by popularity) serve ~50–70% of views, edge caches hold only those hot renditions + chunks; the long tail comes from regional/origin caches.

**Decisions this produced:** chunked/resumable uploads → object storage → async transcoding pipeline (queue + DAG of workers) → CDN with adaptive-bitrate manifests (HLS/DASH); metadata in sharded DB; view counts via batched/approximate counters; recommendations separate. See [video streaming case study](../13-case-studies/13-video-streaming-youtube-netflix.md).

### 6.3 Worked estimation #3 — WhatsApp-like chat

**Assumptions:**
- 2 B registered users, **1.5 B DAU**; ~**100 B messages/day** (company-reported order) ⇒ ≈ 67 messages sent per DAU per day.
- Message: ~100 B text payload (encrypted) + ~100 B envelope (ids, timestamps, routing, receipts) ⇒ **~200 B**.
- 5% of messages carry media (image/voice/video) averaging 200 KB ⇒ stored/served via blob store (E2E-encrypted blobs).
- 30% of DAU connected at peak ⇒ **~450 M concurrent connections**; ~10 KB RAM per idle connection on the gateway.
- Server retains messages only until delivered (queue up to ~30 days) — the real product's model; but we also compute the "server stores full history" variant.

**Traffic**
- Messages/s avg = 100 B / 86,400 ≈ **1.16 M msgs/s**; peak ~2.5–3× ⇒ **~3 M msgs/s** (New Year's Eve peaks higher; WhatsApp has reported multi-million-per-second class spikes — treat as order-of-magnitude).
- Each message is delivered to ~1.5 recipients on average (groups) ⇒ **~1.7 M deliveries/s** avg, ~4–5 M peak. Plus ack/receipt events (delivered, read): ×2–3 more small events ⇒ the system handles **~5–10 M events/s** peak.
- Writes ≈ reads here (every message is written once and read once) ⇒ **write-heavy, low-latency**: unlike social feeds, there is no huge read amplification.

**Connections**
- 450 M concurrent / **200 K per gateway** (conservative; tuned Erlang/Netty stacks can do ~1 M) ⇒ **~2,250 gateway servers**; with 1 M each ⇒ ~450. Memory: 200 K × 10 KB = 2 GB per server — fine.
- Connection-state map `user → gateway` (presence/routing): 450 M entries × ~100 B = **45 GB** ⇒ sharded in-memory store (Redis/in-house) — fits in a small cluster.

**Storage**
- *Transient model* (store until delivered): if 5% of messages are undelivered (offline users) and wait ~1 day on average ⇒ 5 B × 200 B = **~1 TB** at any time; ×3 replicas ≈ 3 TB. Tiny.
- *Full-history model* (if server kept everything, e.g. Slack/Telegram-cloud style): 100 B × 200 B = **20 TB/day ≈ 7.3 PB/year** (×3 replication ≈ 22 PB/yr) ⇒ needs a partitioned wide-column store (Cassandra/HBase-like) keyed by `(chat_id, time-bucket)`.
- Media: 5 B × 200 KB = **1 PB/day**; with a retention of 30 days for undelivered/forwarded media ≈ 30 PB hot; plus de-duplication of forwarded media by content hash.

**Bandwidth**
- Text: 1.16 M/s × 200 B = 232 MB/s ≈ **1.9 Gbps** inbound; ×1.5 recipients ≈ 2.8 Gbps outbound — small.
- Media: 1 PB/day ≈ 11.6 GB/s ≈ **93 Gbps** upload; download ≈ ×1.5 ≈ **140 Gbps** average, peak ×3 ≈ ~0.4 Tbps — served via CDN/regional blob stores.

**Servers for message routing (stateless-ish)**
- 3 M msgs/s peak / (20 K msgs/s per server) = **150** servers for the core relay + 2–3× for headroom and AZ cover ⇒ ~450. (Most cost is gateways + media.)

**Decisions this produced:** persistent connection gateways (WebSocket/XMPP-derived protocol) with `user → gateway` routing store; a per-recipient **offline queue** (partition by user_id) with delivery ack and retention TTL; media uploaded separately to blob storage with URL in the message (claim-check); group fan-out on the server (group size cap); ordering per chat by sequence IDs. See [chat system case study](../13-case-studies/11-chat-system-whatsapp.md).

### 6.4 Compact comparison of the three

| Metric | Twitter-like | YouTube-like | WhatsApp-like |
|---|---|---|---|
| Dominant bottleneck | Read fan-out / timeline latency | **Egress bandwidth & storage** | **Concurrent connections & message routing** |
| Avg QPS (main op) | ~35 K reads/s, ~0.7 K writes/s | ~29 K view-starts/s, ~50 uploads/s | ~1.2 M msgs/s |
| Storage growth | ~5 PB/yr (media), ~11 TB/yr text | ~2 EB/yr | ~1 TB transient (or ~7 PB/yr full text) + ~1 PB/day media |
| Egress | ~250 Gbps (media via CDN) | ~30 Tbps | ~140 Gbps (media) |
| Key architectural answer | Precomputed timeline cache + hybrid fan-out | CDN + transcoding pipeline + object store | Persistent gateways + offline queues |

### 6.5 Reusable calculator (runnable)
```python
SEC_PER_DAY = 86_400

def qps(events_per_day: float, peak: float = 3.0):
    avg = events_per_day / SEC_PER_DAY
    return avg, avg * peak

def storage_tb(items_per_day: float, bytes_per_item: float, years: float = 1, replication: float = 3):
    return items_per_day * bytes_per_item * 365 * years * replication / 1e12

def bandwidth_gbps(qps_: float, bytes_per_req: float):
    return qps_ * bytes_per_req * 8 / 1e9

if __name__ == "__main__":
    # Twitter-like writes
    print("tweets QPS (avg,peak):", [round(x) for x in qps(60e6)])
    print("tweet text storage 1y x3 (TB):", round(storage_tb(60e6, 500), 1))
    # YouTube-like egress
    views_per_day, bytes_per_view = 2.5e9, 135e6
    print("YouTube egress avg (Tbps):", round(views_per_day * bytes_per_view * 8 / SEC_PER_DAY / 1e12, 1))
    # WhatsApp-like
    print("WhatsApp msgs/s (avg,peak):", [round(x) for x in qps(100e9)])
    print("WhatsApp media upload (Gbps):", round(100e9 * 0.05 * 200e3 * 8 / SEC_PER_DAY / 1e9))
```
Output when run: tweet QPS ≈ 694 / 2,083; tweet text 1y ×3 ≈ 32.9 TB; YouTube ≈ 31.2 Tbps; WhatsApp ≈ 1,157,407 / 3,472,222 msgs/s and ≈ 93 Gbps.

## 7. Trade-offs & decision guide

| Question | Guidance |
|---|---|
| How precise should I be? | One significant digit, correct order of magnitude, correct units. |
| Average or peak? | Provision for **peak** (with headroom); store/sum with **average**. |
| Replication factor in storage? | 3× for hot replicated stores; 1.2–1.5× for erasure-coded cold/blob. |
| Which numbers to skip? | Anything that wouldn't change a design choice. |
| Interviewer gave different assumptions? | Use theirs — method matters. |
| Estimate vs benchmark? | Interview: estimate. Production: **benchmark and load-test**; estimates are only for first sizing. |
| Pessimistic or optimistic? | Slightly pessimistic for capacity, state your margin. |

## 8. Common pitfalls & anti-patterns
- ❌ **Bits vs bytes** (Mbps vs MB/s) — a ×8 error.
- ❌ **Forgetting replication, indexes, overhead** — real storage is 3–5× raw payload.
- ❌ **Using averages for capacity** — systems die at peak, not average.
- ❌ **False precision** ("427,312 QPS") — signals you don't understand uncertainty.
- ❌ **Using wrong time base** (per-month numbers into per-second without dividing by 2.6 M).
- ❌ **Estimating everything** — burns 15 minutes without influencing design.
- ❌ **Not sanity-checking** — e.g., result exceeds total internet traffic or implies 1 server per user.
- ❌ **Forgetting read amplification / fan-out** (one write → N deliveries).
- ❌ **Ignoring the hot set** — total data is 1 PB but daily hot set is 1 TB (cache that).
- ⚠️ **Stale latency numbers:** modern NVMe/DC networks are faster than the classic table; use as relative guides.

## 9. Interview question bank

| # | Question | Level | Where it shows up | What a strong answer covers |
|---|---|---|---|---|
| 1 | How many seconds in a day/month/year? Why round? | Beginner | Warm-up | 86,400≈10⁵; 2.6 M; 3×10⁷; mental math ease |
| 2 | Convert 10 M requests/day to QPS. | Beginner | Any estimation | ≈115 QPS; peak 2–3× ⇒ ~350 |
| 3 | Estimate QPS and storage for a URL shortener (100 M new URLs/month). | Beginner | URL shortener | ~40 writes/s; 100:1 reads ⇒ 4K/s; 500 B × 100 M × 12 × 5 ≈ 3 TB |
| 4 | Estimate storage for a Twitter-like service for 5 years. | Intermediate | Twitter | Text vs media split; replication; object store |
| 5 | Estimate the bandwidth of YouTube. | Intermediate | Video | views × bytes/view; Tbps; CDN conclusion |
| 6 | How many servers do you need for 50 K RPS? | Intermediate | Capacity | Per-server RPS, utilisation, AZ failure |
| 7 | How many chat servers for 500 M concurrent connections? | Intermediate | Chat | Connections/server, memory/conn, routing map |
| 8 | Recite the latency numbers that most influence design. | Beginner | Fundamentals | RAM 100 ns, SSD 100 µs, DC RTT 0.5 ms, WAN 100–150 ms |
| 9 | How large a cache do you need? | Intermediate | Caching | Daily hot set, 80/20 rule, item size, replication |
| 10 | Estimate storage for Instagram photos per year. | Intermediate | Instagram | Photos/day × sizes × variants × replication |
| 11 | How would you estimate peak vs average traffic? | Intermediate | Capacity | 2–3× typical; event spikes; diurnal patterns; time zones |
| 12 | How many unique IDs can a 7-char base62 code represent? Is it enough? | Beginner | URL shortener | 62⁷≈3.5 T; vs 100 M/month ⇒ ~2,900 years |
| 13 | How many DB shards for 20 TB and 30 K writes/s? | Advanced | Sharding | Capacity (per-node TB) AND throughput (writes/node); max of both + headroom |
| 14 | Estimate the memory needed to track online presence for 500 M users. | Intermediate | Chat | 500 M × (id+gateway+ts ≈ 50–100 B) ≈ 25–50 GB |
| 15 | Is your estimate reasonable? How do you sanity-check? | Intermediate | Calibration | Real-world anchors, per-user arithmetic, bandwidth vs link sizes |
| 16 | Cost-estimate storing 1 PB on cloud object storage per month. | Advanced | Senior/staff | ~$20–25/TB-month standard tier ⇒ ~$20–25K/month; tiering/egress costs (verify current pricing) |
| 17 | Estimate the log/metrics volume for 10 K servers. | Advanced | Monitoring | lines/s × bytes × servers; metric series cardinality × resolution |
| 18 | How would estimates change for a read-heavy vs write-heavy system? | Intermediate | Trade-offs | Cache/replicas vs partition/queues |

## 10. Worked answers

### Q: Estimate QPS and storage for a URL shortener with 100 M new URLs per month, 100:1 read:write, 5-year retention.

**Model answer.**
- Writes: 100 M / (30 × 86,400 ≈ 2.6 M s) ≈ **~40/s** avg; peak 3× ≈ **120/s**.
- Reads: ×100 ⇒ **~4,000/s** avg; peak ≈ **12 K/s**.
- Record ≈ 500 B (code 7 B, long URL ~300 B avg, ids/timestamps/user ≈ 200 B).
- Storage: 100 M × 500 B = 50 GB/month ⇒ 5 years = 60 months ⇒ **3 TB**; ×3 replication ≈ 9 TB; add 30% index/overhead ≈ **~12 TB** — fits on a handful of nodes.
- Bandwidth: writes ≈ 120/s × 0.5 KB = 60 KB/s (nothing); reads: redirects ~12 K/s × ~0.5 KB headers ≈ 6 MB/s (nothing).
- Cache: reads/day = 4 K × 10⁵ ≈ 350 M; assume 20% unique-hot ⇒ 70 M × 0.5 KB ≈ **35 GB** ⇒ 1–2 Redis nodes.
- Code space: 62⁷ ≈ 3.5 T vs 6 B URLs in 5 years ⇒ 7 chars is plenty (≈ 600× headroom).
**Conclusion:** *no sharding needed for capacity*; replication for availability; cache for the 12 K/s read peak; the interesting problem is unique-ID generation and availability, not scale.

**Follow-ups.**
- *What if reads were 1,000:1?* Reads ≈ 40 K/s avg, 120 K/s peak ⇒ more cache nodes + CDN caching of 301s; still no storage problem.
- *What changes if each click is logged for analytics?* 40 K events/s × 100 B = 4 MB/s ≈ 350 GB/day ⇒ separate stream pipeline (Kafka → OLAP), not the primary DB.

### Q: How many shards (or nodes) do you need for 20 TB of data and 30 K writes/s?

**Model answer.** Size by the **tighter of two constraints**:
1. **Capacity:** assume a node comfortably holds ~2 TB of hot data (leaving 50–60% disk headroom and compaction space) ⇒ 20 TB / 2 TB = **10 nodes**; replication ×3 means 30 *physical* nodes, but 10 *shards*.
2. **Throughput:** assume one node sustains ~3 K writes/s at the required durability ⇒ 30 K / 3 K = **10 shards** (peak ×2 ⇒ 20).
3. **Headroom for growth/rebalancing:** target 60% utilisation and 12–18 months growth ⇒ ~**24–32 shards** (use virtual nodes/more partitions than nodes to make resharding cheap).
Final answer: **~24 logical shards, ×3 replicas ≈ 72 physical nodes**; start with fewer physical machines hosting multiple logical shards, then split machines as load grows ([sharding](../05-databases/04-sharding-and-partitioning.md)).

**Follow-ups.**
- *What if data is skewed?* Choose a shard key with high cardinality; add salting for hot keys; consider range+hash hybrids.
- *Why not size for exactly 10?* Zero headroom for peaks, compaction, rebuilds after node failure.

### Q: Estimate the bandwidth and infrastructure for a video platform with 500 M DAU, 5 views/day, 3 Mbps blended bitrate, 6-minute average watch.

**Model answer.** (See §6.2.) Per view 360 s × 3 Mbps = 1,080 Mb = 135 MB. Daily = 2.5 B × 135 MB = **337 PB/day ≈ 31 Tbps average**, ~60–90 Tbps at peak. Concurrency via Little: 29 K starts/s × 360 s ≈ **10 M concurrent** (30 M at peak). One data centre egress is ~Tbps-class at best ⇒ only a **distributed CDN with ISP-embedded caches** works; origin at 95–98% hit ratio sees ~1 Tbps. Storage dominated by renditions (~EB/yr); metadata is TBs. Compute dominated by transcoding (~100 K+ cores continuous), thus chunked parallel transcoding and hardware acceleration. **Design answers:** CDN, adaptive bitrate (HLS/DASH), async transcoding pipeline, tiered storage, popularity-based cache fill (push popular, pull long tail).

**Follow-ups.**
- *How would you cut cost?* Better codecs (AV1/VP9) lower bitrate 30–50% at equal quality; cache popular content at ISP edge; remove unwatched renditions; per-title encoding.
- *What happens at a live event?* Concurrency spikes 10×; pre-position segments at edges, use origin shield / request collapsing, multi-CDN.

### Q: How many gateway servers do you need for a chat app with 500 M concurrent connections?

**Model answer.** Per connection memory ≈ 10 KB (socket buffers + session) — modern tuned servers hold **100 K–1 M connections** (limits: file descriptors, ephemeral ports on LB, memory, heartbeat CPU). Take **200 K/server** conservatively: 500 M / 200 K = **2,500 servers**; headroom for AZ loss and deploys (drain-and-reconnect storms): ×1.5 ⇒ **~3,750**. Heartbeats: 1 per 30 s per connection ⇒ 500 M / 30 ≈ 16.7 M heartbeats/s across the fleet = ~4.4 K/s per server — cheap. Reconnect storms (a gateway dies → 200 K clients reconnect) require jittered backoff and spare capacity. Presence/routing table (`user→gateway`): 500 M × 100 B = 50 GB, sharded in Redis.

**Follow-ups.**
- *How to deploy gateways without dropping everyone?* Connection draining, staggered rollouts, client reconnect with jitter.
- *Where's the next bottleneck?* The routing store and fan-out in big groups, then the offline-message queue write rate.

## 11. Interviewer's perspective
- **What they probe:** comfort with orders of magnitude, ability to turn numbers into decisions, awareness of bits/bytes, peak vs average, replication.
- 🟢 **Green flags:** states assumptions; rounds sensibly; uses 10⁵ s/day; separates read/write; computes storage *and* bandwidth *and* cache; draws a conclusion ("so we need a CDN / no sharding"); sanity-checks; invites interviewer to adjust.
- 🔴 **Red flags:** refuses to guess ("I'd need real data"); arithmetic errors that go uncaught (units!); estimating things irrelevant to design; false precision; ignoring replication; designing before estimating *or* estimating and then ignoring it.
- **Typical follow-up chain:** "What's your peak QPS?" → "Does that change anything?" → "How much RAM for cache?" → "How many nodes?" → "What if traffic doubles?" → "Where does cost explode?"

## 12. Cheat sheet
- **1 day ≈ 10⁵ s; 1 month ≈ 2.5×10⁶ s; 1 year ≈ 3×10⁷ s.** 1 M/day ≈ 12/s.
- **Peak = 2–3× avg.** KB→MB→GB→TB→PB = ×1,000 each.
- **RAM 100 ns · SSD 100 µs · DC RTT 0.5 ms · HDD seek 10 ms · WAN 100–150 ms.**
- Mbps ÷ 8 = MB/s. 1 hr of 5 Mbps video = 2.25 GB.
- Storage = items × size × retention × replication (+~30% overhead).
- Cache ≈ 20% of daily hot data. Servers = peak / (per-server × 0.6).
- Little's Law: concurrent = rate × duration.
- Every estimate ends with a *decision*: shard? cache? CDN? queue?

## 13. Further reading
- [Latency Numbers Every Programmer Should Know (Jeff Dean / Colin Scott)](https://gist.github.com/jboner/2841832) · [interactive version](https://colin-scott.github.io/personal_website/research/interactive_latency.html)
- [System Design Primer – Back-of-the-envelope calculations](https://github.com/donnemartin/system-design-primer#back-of-the-envelope-calculations) — and its [powers of two](https://github.com/donnemartin/system-design-primer#powers-of-two-table) / latency tables.
- Jeff Dean, "Numbers Everyone Should Know" (Stanford talk slides, 2009) and *Building Software Systems at Google and Lessons Learned*.
- [ByteByteGo system-design-101](https://github.com/ByteByteGoHq/system-design-101) — "Latency numbers" visual.
- Related: [Numbers & formulas cheatsheet](../../interview-prep/05-numbers-and-formulas-cheatsheet.md) · [URL shortener](../13-case-studies/01-url-shortener.md) · [News feed](../13-case-studies/10-news-feed-twitter.md) · [Chat](../13-case-studies/11-chat-system-whatsapp.md) · [Video](../13-case-studies/13-video-streaming-youtube-netflix.md)
