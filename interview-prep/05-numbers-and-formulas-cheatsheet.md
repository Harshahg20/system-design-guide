# Numbers & Formulas Cheatsheet

> **Level:** All levels · **Read time:** ~25 min (reference) · **Use it for:** estimation in the first 10 minutes of any HLD round, and for sanity-checking your own claims
> **Prerequisites:** [Back-of-envelope estimation](../HLD/01-foundations/05-back-of-envelope-estimation.md), [Latency vs throughput](../HLD/01-foundations/04-latency-vs-throughput.md), [Availability in numbers](../HLD/02-cap-consistency-availability/05-availability-in-numbers.md)

> ⚠️ **All hardware and product throughput figures in §9 are rough, order-of-magnitude ballparks** that vary enormously with hardware generation, configuration, payload size and workload. They are meant to help you decide *"one node, ten nodes, or a thousand?"* in an interview — not to be quoted as benchmarks. In an interview, say "roughly" and show your assumptions.

## 1. TL;DR

- Memorise **orders of magnitude**, not digits: *memory ≈ 100 ns, SSD ≈ 100 µs, same-DC RTT ≈ 0.5 ms, disk seek ≈ 10 ms, cross-continent RTT ≈ 150 ms.*
- **1 day ≈ 10⁵ seconds** (86 400). So **X per day ÷ 10⁵ ≈ QPS**; 1 M/day ≈ 12 QPS; 100 M/day ≈ 1.2 K QPS. Peak ≈ **2–5×** average.
- **Storage = items × bytes × retention × replication.** Replication ×3 (or ×1.4 with erasure coding).
- **Little's Law:** `L = λ · W` (concurrency = arrival rate × time in system).
- **Utilisation hurts latency non-linearly:** at 80% utilisation an M/M/1 queue waits 4× the service time; at 95%, 19×. Plan for **≤ 60–70%** at peak.
- **Bloom filter:** ~**9.6 bits/element for 1% FPR**, ~14.4 bits for 0.1%. **Base62:** 7 chars = 3.5 × 10¹² IDs.
- Always finish an estimate with **"so what?"** — which design decision does the number force?

## 2. Why this matters in interviews

Estimation shows you can **connect scale to architecture**. Interviewers rarely care about exact digits; they care that you (1) pick sensible assumptions, (2) do clean arithmetic with units, (3) notice when the result *changes the design* (cache needed? shard needed? CDN? queue?). A wrong order of magnitude (e.g., claiming 1 TB/s for a chat app) signals poor intuition. See [framework step 2](01-interview-framework.md#33-step-2--back-of-envelope-estimation-light-purposeful).

## 3. Latency numbers (order of magnitude)

Adapted from the widely circulated "Latency numbers every programmer should know" (Jeff Dean / Peter Norvig lineage; see [the gist](https://gist.github.com/jboner/2841832) and the [interactive, year-adjustable version by Colin Scott](https://colin-scott.github.io/personal_website/research/interactive_latency.html)). Values drift with hardware; the **ratios** are what matter.

| Operation | Approx. time | Mental model |
|---|---|---|
| L1 cache reference | ~1 ns | instant |
| Branch mispredict | ~3–5 ns | |
| L2 cache reference | ~4–10 ns | |
| Mutex lock/unlock (uncontended) | ~20–50 ns | |
| Main-memory reference | ~100 ns | 100× L1 |
| Compress 1 KB (fast codec, e.g. Snappy/LZ4) | ~2–5 µs | |
| Send 1 KB over 1 Gbps network | ~10 µs | |
| Read 4 KB random from NVMe SSD | ~20–100 µs | |
| Read 1 MB sequentially from memory | ~50–250 µs | |
| **Round trip within same datacenter** | **~0.5 ms** | 500 µs |
| Read 1 MB sequentially from SSD | ~0.2–1 ms | |
| Cross-AZ (same region) round trip | ~1–2 ms | |
| HDD seek | ~5–10 ms | |
| Read 1 MB sequentially from HDD | ~5–20 ms | |
| **Cross-region (e.g., US ↔ EU) round trip** | **~70–150 ms** | speed of light + routing |
| US-West ↔ Asia round trip | ~150–250 ms | |
| TCP handshake (1 RTT) + TLS 1.3 (1 RTT) | 2 RTT before first byte | reuse connections! |

**Application-level ballparks (in-DC, warm):** Redis/Memcached GET ~0.2–1 ms (including network) · indexed Postgres/MySQL point read ~1–5 ms · simple REST call between services ~1–10 ms · uncached DNS lookup ~20–120 ms · CDN edge hit ~10–50 ms to the user · mobile network RTT ~50–200 ms.

**Takeaways to say aloud**

1. *Memory is ~1000× faster than SSD and ~100 000× faster than a cross-region hop* → cache aggressively, avoid chatty cross-region calls.
2. *Sequential beats random* by orders of magnitude → logs/LSM trees, batching, append-only designs.
3. *Network round trips dominate* → batch, pipeline, co-locate, keep connections warm. See [performance anti-patterns: chatty I/O](../HLD/08-performance-antipatterns/01-data-and-io-antipatterns.md).

## 4. Powers of two, units, and time

### 4.1 Powers of two

| Power | Exact | Approx. | Name |
|---|---|---|---|
| 2⁸ | 256 | | byte values |
| 2¹⁰ | 1,024 | ~10³ (thousand) | **1 KB** |
| 2¹⁶ | 65,536 | 6.5 × 10⁴ | ports, 64 K |
| 2²⁰ | 1,048,576 | ~10⁶ (million) | **1 MB** |
| 2³⁰ | 1,073,741,824 | ~10⁹ (billion) | **1 GB** |
| 2³² | 4,294,967,296 | 4.3 × 10⁹ | IPv4 space, 32-bit int range |
| 2⁴⁰ | 1.1 × 10¹² | ~10¹² (trillion) | **1 TB** |
| 2⁵⁰ | 1.13 × 10¹⁵ | ~10¹⁵ | **1 PB** |
| 2⁶⁴ | 1.8 × 10¹⁹ | | 64-bit space |

Shortcut: every **10 bits ≈ ×1000**. So 2⁴⁰ ≈ 10¹², 2⁷⁰ ≈ 10²¹.

### 4.2 Data sizes (typical, for estimation)

| Item | Typical size |
|---|---|
| ASCII char / UTF-8 (Latin) | 1 byte (UTF-8 non-Latin up to 3–4 B) |
| int32 / int64 / UUID | 4 B / 8 B / 16 B (36 chars as text) |
| Timestamp | 8 B |
| Tweet / short text message (with metadata) | ~200–300 B (text ≤ 280 chars ≈ 280–560 B) |
| Typical DB row (user/order) | 0.5–2 KB |
| JSON API response (small) | 1–10 KB |
| Web page (HTML) | ~100 KB; full page with assets ~2 MB |
| Photo (phone JPEG, original) | 2–5 MB; compressed thumbnail ~20–100 KB |
| Audio (music, 128–320 kbps) | ~1 MB/min at 128 kbps |
| Video 720p / 1080p / 4K (streamed) | ~2.5 / ~5 / ~15–25 Mbps |
| Embedding vector (768-dim float32) | 3 KB (768 × 4 B) |

### 4.3 Time

| Unit | Seconds |
|---|---|
| 1 day | 86,400 (~10⁵) |
| 1 month (30 d) | ~2.6 × 10⁶ |
| 1 year | ~3.15 × 10⁷ (~π × 10⁷) |
| 10⁶ s | ~11.6 days |
| 10⁹ s | ~31.7 years |

### 4.4 Bandwidth ↔ bytes

- **Bits vs bytes:** `Mbps ÷ 8 = MB/s`. 1 Gbps = 125 MB/s. 10 Gbps = 1.25 GB/s. 100 Gbps = 12.5 GB/s.
- **Egress per user:** 5 Mbps video × 1 M concurrent viewers = **5 Tbps** → needs a CDN with hundreds of PoPs (see [CDN](../HLD/03-networking-dns-cdn/02-content-delivery-networks.md)).
- **Data per day from rate:** 1 MB/s ≈ 86 GB/day ≈ 31 TB/yr.
- **Compression:** text/JSON gzip ≈ 3–8×; already-compressed media ≈ 1×.

## 5. Availability, nines and downtime

| Availability | Downtime / year | Downtime / month (30 d) | Downtime / day |
|---|---|---|---|
| 99% ("two nines") | 3.65 days (87.6 h) | 7.2 h | 14.4 min |
| 99.9% ("three nines") | 8.76 h | 43.2 min | 1.44 min (86 s) |
| 99.95% | 4.38 h | 21.6 min | 43 s |
| 99.99% ("four nines") | 52.6 min | 4.32 min | 8.6 s |
| 99.999% ("five nines") | 5.26 min | 25.9 s | 0.86 s |
| 99.9999% | 31.5 s | 2.6 s | 0.09 s |

**Composition rules** (see [availability in numbers](../HLD/02-cap-consistency-availability/05-availability-in-numbers.md)):

- **Serial dependencies multiply:** `A = A₁ × A₂ × …`. Three components at 99.9% → 0.999³ = **99.7%** (~26 h/yr). *More dependencies on the request path = lower availability.*
- **Redundant (parallel) components:** `A = 1 − (1−A₁)(1−A₂)`. Two independent 99% replicas → **99.99%**. Caveat: *independence* is rare (shared deploys, shared dependencies, correlated failures).
- **Error budget** = `1 − SLO`. A 99.9% monthly SLO leaves 43 minutes to spend on incidents/deploys.
- **RTO / RPO:** recovery time objective (how long to be back) / recovery point objective (how much data you can lose). Sync replication → RPO≈0; async → RPO = replication lag.

## 6. QPS, storage and bandwidth formulas

### 6.1 The recipe

```
avg QPS      = (daily active users × actions per user per day) / 86,400
peak QPS     ≈ avg QPS × (2 … 5)           # use 3 if unsure; events (sales, matches) can be 10×+
read QPS     = total QPS × read fraction   # e.g. 100:1 → 99% reads
storage/day  = new items per day × bytes per item
storage/yr   = storage/day × 365 × replication factor (× indexes ≈ 1.2–2×)
bandwidth    = QPS × bytes per request     (ingress = writes, egress = reads)
servers      = ceil(peak QPS / QPS per server / target utilisation)
```

**Quick conversions:** `1 M/day ≈ 12 QPS` · `10 M/day ≈ 116 QPS` · `100 M/day ≈ 1.16 K QPS` · `1 B/day ≈ 11.6 K QPS` · `100 B/day ≈ 1.16 M QPS`.

### 6.2 Worked example A — URL shortener

*Assumptions:* 100 M new URLs/day; read:write = 100:1; 500 B per record; retain 5 years.

- Write QPS = 100 M / 86 400 ≈ **1.2 K**; peak ≈ ×2 → ~2.4 K.
- Read QPS = 100 × 1.2 K ≈ **116 K avg**; peak ≈ **~230 K**.
- Records = 100 M × 365 × 5 ≈ **1.8 × 10¹¹**; storage = 1.8 × 10¹¹ × 500 B ≈ **91 TB** (×3 replicas ≈ 270 TB).
- Key space: base62, 7 chars = 3.5 × 10¹² ≫ 1.8 × 10¹¹ ✅ (see §10).
- **So what?** 116 K read QPS → cache (hot URLs, 80/20) + replicas; 91 TB → shard or use a scale-out KV store; writes at ~1.2 K QPS are trivial.

### 6.3 Worked example B — Twitter-like timeline

*Assumptions:* 200 M DAU; each posts 2 tweets/day; each opens the feed 10×/day; tweet ≈ 300 B; 10% of tweets carry a 500 KB image.

- Write QPS = 400 M / 86 400 ≈ **4.6 K** (peak ~14 K).
- Feed read QPS = 200 M × 10 / 86 400 ≈ **23 K avg**, **~70 K peak**.
- Text storage/day = 400 M × 300 B = **120 GB/day** → **44 TB/yr** (×3 ≈ 131 TB).
- Media/day = 40 M × 0.5 MB = **20 TB/day** → **7.3 PB/yr** → object storage + CDN, never the DB.
- Fan-out on write: 4.6 K tweets/s × avg 200 followers ≈ **~1 M timeline inserts/s** → write amplification is *the* design problem (hybrid fan-out for celebrities). See [news feed](../HLD/13-case-studies/10-news-feed-twitter.md).

### 6.4 Worked example C — Chat system

*Assumptions:* 500 M DAU; 40 messages/user/day; message ≈ 100 B; 50% of DAU online at peak.

- Messages/day = 20 B → **231 K QPS avg** (~460 K peak).
- Storage = 20 B × 100 B = **2 TB/day** → **730 TB/yr** (before replication/media).
- Concurrent connections ≈ 250 M. At ~100 K connections per tuned gateway → **~2,500 gateways**; at ~500 K → ~500 (see §9).
- **So what?** The hard parts are the connection tier and per-conversation ordering, not raw storage. See [chat system](../HLD/13-case-studies/11-chat-system-whatsapp.md).

### 6.5 Worked example D — Video bandwidth

- 1 M concurrent viewers × 5 Mbps = **5 Tbps** egress. At a CDN edge node with 100 Gbps, that's ≥ 50 nodes fully saturated (in practice hundreds, because of geography and hit ratios).
- Upload side: 1 M uploads/day × 300 MB raw = **300 TB/day**; transcoding into ~5 renditions multiplies stored bytes by roughly 1.5–3× (renditions are smaller than the source). See [video streaming](../HLD/13-case-studies/13-video-streaming-youtube-netflix.md).

## 7. Little's Law, queueing and utilisation

### 7.1 Little's Law

`L = λ · W` — average number in the system = arrival rate × average time in the system. Works for any stable system, any distribution.

| Use | Calculation |
|---|---|
| **Concurrency of a service** | 20 K req/s × 50 ms = **1,000** in-flight requests → need ≥ 1,000 concurrent workers/connections (or async I/O) |
| **DB connections** | 5 K queries/s × 5 ms = **25** busy connections; provision 2–3× → ~50–75 (pools bigger than needed hurt the DB) |
| **Queue depth** | 1 K msg/s arriving, 200 ms processing → 200 in flight; backlog grows if λ > service capacity |
| **Thread pool** | threads ≈ λ · (service time) / utilisation target |

### 7.2 Utilisation vs latency (M/M/1 intuition)

With utilisation `ρ = λ/μ` and service time `S`: mean time in system `W = S / (1 − ρ)`; mean queue length `Lq = ρ² / (1 − ρ)`.

| Utilisation ρ | Latency multiplier W/S | Mean queue length |
|---|---|---|
| 50% | 2× | 0.5 |
| 70% | 3.3× | 1.6 |
| 80% | **5×** | 3.2 |
| 90% | **10×** | 8.1 |
| 95% | **20×** | 18 |
| 99% | 100× | 98 |

**Interview line:** *"I'll size for ~60–70% utilisation at peak; beyond ~80% queueing delay explodes, and tail latency (p99) explodes earlier than the mean."*

### 7.3 Erlang-ish notes (multi-server queues)

- **Offered load** (in erlangs) `R = λ · S` ≈ number of servers' worth of work. Example: λ = 1,000/s, S = 10 ms → R = 10 erlangs → you need *more than* 10 servers.
- **Square-root staffing rule:** `c ≈ R + β·√R` with β ≈ 1–2 for reasonable waiting probability → c ≈ 10 + 1.5·√10 ≈ **~15 servers** (utilisation ≈ 67%).
- **Pooling effect:** one shared queue feeding *c* servers (M/M/c) has much lower waiting than *c* separate queues with *1* server each → prefer **shared queues / work stealing / least-connections** over static partitioning when possible. (Erlang C gives the probability that an arrival must wait.)
- **Variability matters** (Kingman's approximation): wait ∝ ρ/(1−ρ) × (squared coefficient of variation of arrivals + of service times)/2 × S → long-tail requests (big queries) wreck p99; isolate them in separate pools (bulkhead).
- **Retries inflate λ:** if failures trigger *r* retries, effective load is up to `(1+r)×` → retry storms. Use budgets, jitter, circuit breakers.

## 8. Caching, sharding and Kafka sizing

### 8.1 Cache sizing (80/20 rule)

Rule of thumb: **~20% of the data serves ~80% of reads** (real distributions are often Zipf-like; measure!). So cache **the hot 20% of *daily-accessed unique* items** and expect ~80% hit rate.

```
cache bytes ≈ 0.2 × (unique items accessed per day) × avg item size × overhead (1.2–1.5)
DB load     ≈ (1 − hit rate) × read QPS
```

**Worked example:** 500 M product-page reads/day; avg object 10 KB; ~50 M unique products touched/day.
- Read QPS = 500 M / 86 400 ≈ **5.8 K avg**, ~**17 K peak**.
- Hot set = 0.2 × 50 M = 10 M objects × 10 KB = **100 GB** (×1.3 overhead ≈ 130 GB) → a small Redis cluster (e.g., 3–4 shards × 64 GB, plus replicas).
- At 80% hit rate, DB sees 0.2 × 17 K ≈ **3.5 K QPS** at peak instead of 17 K ✅.
- **Amdahl for caches:** average latency = `h · t_cache + (1−h) · t_db`. At h = 0.8, t_cache = 1 ms, t_db = 10 ms → 2.8 ms; at h = 0.95 → 1.45 ms. *The last few % of hit rate matter a lot for p99.* See [caching](../HLD/06-caching/01-caching-fundamentals-and-layers.md).

### 8.2 Shard-count formulas

```
shards_needed = max( ceil(total_data / data_per_shard_max),
                     ceil(peak_QPS   / QPS_per_shard_max),
                     ceil(peak_write_QPS / write_QPS_per_shard_max) ) × headroom (1.5–2×)
```

**Worked example:** 50 TB (after replication factored separately), 120 K peak QPS; one shard comfortably holds 2 TB and serves 10 K QPS.
- By data: 25 · by QPS: 12 → **25**; × 1.5 headroom ≈ 38.
- **Practical advice:** pre-split into many **logical shards** (e.g., 256–1024) mapped onto fewer physical nodes, so you can add nodes by moving logical shards instead of re-hashing keys. See [sharding](../HLD/05-databases/04-sharding-and-partitioning.md).
- **Consistent hashing:** with *v* virtual nodes per physical node, load imbalance (std-dev) is roughly `~1/√v` — ~10% at v = 100; use 100–256 vnodes. Adding a node moves only ~`1/N` of keys (vs. nearly all keys with `hash(key) mod N`).
- **Hot shard test:** if one key can exceed `QPS_per_shard_max`, sharding alone won't save you → replicate hot keys / split key (`key#0..k`) / local caches.

### 8.3 Kafka partition sizing

Following the widely used rule from Confluent's guidance ([How to choose the number of topics/partitions](https://www.confluent.io/blog/how-choose-number-topics-partitions-kafka-cluster/)): measure per-partition producer throughput `p` and consumer throughput `c`, then

```
partitions ≥ max( T / p , T / c )         # T = target topic throughput
then multiply by growth headroom (1.5–2×); keep consumer-group parallelism ≤ partitions
```

**Worked example:** target T = 200 MB/s; one partition sustains ~10 MB/s of produce (p) and your consumer processes ~5 MB/s per partition (c).
- T/p = 20; T/c = 40 → **40 partitions**; with 1.5× headroom → **~60 → round to 64**.
- Consumers: up to 64 in the group (more than that sit idle).
- **Storage:** `ingest rate × retention × replication`. 100 MB/s × 7 days = 100 e6 × 604,800 ≈ **60.5 TB** × RF 3 = **~181 TB** across brokers.
- **Brokers:** at ~100–200 MB/s sustained per broker (disk/network bound; see §9), 300 MB/s write × RF 3 ≈ 900 MB/s of replicated writes → **~5–9 brokers** (plus headroom).
- **Pitfalls:** too many partitions → slower leader election/recovery & more file handles/memory; *key-based ordering is only per partition* → changing partition count re-maps keys. See [Kafka](../HLD/07-asynchronism/05-kafka-and-event-streaming.md).

## 9. Typical hardware / product capacities (APPROXIMATE ballparks)

> ⚠️ **Treat as ± an order of magnitude.** Real numbers depend on hardware, payload, schema, indexes, durability settings, network, client behaviour. When uncertain in an interview, *state the assumption* ("assume one Postgres primary handles ~10 K simple QPS") and move on.

| Component | Ballpark (single node unless stated) | Notes / what changes it |
|---|---|---|
| **Commodity app server** (stateless CRUD with DB calls) | ~1–5 K req/s per server (4–16 vCPU); heuristic "**~1 K QPS/server**" for planning | CPU-bound work or heavy serialisation → less; async I/O frameworks → more |
| **PostgreSQL / MySQL primary** | **~10–50 K simple indexed reads/s**; **~1–10 K writes (TPS)/s**; practical data sizes up to **low TBs** before sharding becomes attractive | fsync/commit policy, row size, indexes, hot rows/locks; read replicas multiply read capacity |
| **Redis (single instance)** | **~100 K ops/s** typical; **up to ~1 M ops/s** with pipelining; sub-ms latency; memory-bound (tens–hundreds of GB) | single-threaded command execution per instance; big values/commands (`KEYS`, huge sorted sets) hurt |
| **Memcached (multi-threaded)** | **~100 K – 1 M ops/s** | network-bound for small values |
| **Kafka broker** | **~50–200+ MB/s** sustained write per broker (disk/network bound); a cluster reaches millions msgs/s | replication factor, batching, compression, page cache |
| **RabbitMQ / SQS-like brokers** | RabbitMQ: **~10s of K msgs/s** per node typical; SQS standard: effectively unlimited throughput, FIFO queues have documented per-queue limits (check current docs) | persistence/ack mode matter |
| **NGINX / HAProxy (L7)** | **~10–50 K+ req/s per core** for small responses; **~100 K+/box**; **10 K+ concurrent connections trivially**, ~1 M tuned | TLS termination costs ~CPU; HTTP/2/3 differences |
| **L4 load balancer (hardware/DPDK/eBPF)** | millions of packets/s; 10s of Gbps | much higher than L7 |
| **WebSocket gateway server** | **~50–100 K connections** typical; **~1 M tuned** | memory per connection ~10–50 KB; heartbeat/fan-out rates dominate CPU |
| **Cassandra / ScyllaDB node** | Cassandra: **~10–50 K writes/s/node**; Scylla often several× higher | compaction, replication factor, consistency level |
| **DynamoDB** | Documented historical *per-partition* limits ≈ **1,000 WCU / 3,000 RCU, ~10 GB** (adaptive capacity changes practical behaviour) | design for key distribution; check current docs |
| **Amazon S3** | AWS documents **≥ 3,500 PUT/COPY/POST/DELETE and ≥ 5,500 GET/HEAD requests/s per prefix** | check current docs; first-byte latency ~10s of ms |
| **Elasticsearch shard** | healthy shard size ~**10–50 GB**; thousands of docs indexed/s per node | too many small shards hurt |
| **Single SSD (NVMe)** | **~0.5–7 GB/s** seq, **100 K–1 M IOPS** | SATA SSD ≈ 500 MB/s |
| **Single HDD** | **~100–200 MB/s** seq, **~100–200 IOPS** | |
| **Network** | 1 GbE = 125 MB/s · 10 GbE = 1.25 GB/s · 25/100 GbE common in DCs | |
| **Server RAM** | 64–512 GB common; up to TBs | |

**Using them:** *Peak 120 K read QPS → one Postgres can't; with a 90% hit-rate cache the DB sees 12 K → one primary + a few replicas is enough.* This is the shape of an interview estimate.

## 10. Probabilistic structures & ID math

### 10.1 Bloom filter sizing

For `n` items and target false-positive rate `p`:

```
m (bits) = − n · ln(p) / (ln 2)²          ≈ 1.44 · n · log₂(1/p)
k (hashes) = (m / n) · ln 2
bits per element: p=1% → 9.6 · p=0.1% → 14.4 · p=0.01% → 19.2
```

| n | p | m | Memory | k |
|---|---|---|---|---|
| 1 M | 1% | 9.6 M bits | **1.2 MB** | 7 |
| 100 M | 0.1% | 1.44 B bits | **~180 MB** | 10 |
| 1 B | 1% | 9.6 B bits | **~1.2 GB** | 7 |

**Uses:** skip disk lookups for non-existent keys (LSM, Cassandra), crawler "seen URL" pre-filter, cache-penetration guard. **No false negatives; can't delete** (counting Bloom/cuckoo variants can). See [probabilistic data structures](../HLD/12-distributed-systems-advanced/04-probabilistic-data-structures.md).

### 10.2 Other sketches (rules of thumb)

- **HyperLogLog:** relative error ≈ `1.04/√m` (m registers). Redis uses 12 KB per HLL for ~0.81% error, counting up to ~10¹⁸ distinct items. Mergeable (union = element-wise max).
- **Count-Min Sketch:** width `w = ⌈e/ε⌉`, depth `d = ⌈ln(1/δ)⌉`; overestimates by ≤ ε·N with probability 1−δ. ε = 0.1%, δ = 1% → w ≈ 2,719, d = 5 → ~13.6 K counters.

### 10.3 Base62 / short-code length

`length L` gives `62^L` codes:

| L | 62^L | Enough for… |
|---|---|---|
| 5 | 9.2 × 10⁸ | ~1 B |
| 6 | 5.7 × 10¹⁰ | 57 B |
| **7** | **3.5 × 10¹²** | 3.5 T — good for 100 M/day × 10+ yrs (3.65 × 10¹¹) |
| 8 | 2.2 × 10¹⁴ | |

Required length: `L = ⌈log₆₂(N)⌉`. For N = 1.8 × 10¹¹ → log₆₂ = 6.3 → **7**.
**Random codes need collision handling** (birthday bound): with *n* = 10⁹ random 7-char codes in 3.5 × 10¹² space, per-insert collision probability ≈ n/N ≈ **0.03%**, and ~**1.4 × 10⁵** colliding pairs in total → *check-and-retry on insert* or use counter/ID-based encoding instead. See [URL shortener](../HLD/13-case-studies/01-url-shortener.md).
*(Base64URL: 64^L; hex: 16^L — 16 hex chars = 2⁶⁴.)*

### 10.4 ID generator math (Snowflake-style)

`64 bits = 1 (sign) + 41 (ms timestamp) + 10 (worker) + 12 (sequence)`

- 2⁴¹ ms ≈ 2.2 × 10¹² ms ≈ **69.7 years** from the custom epoch.
- 12-bit sequence → **4,096 IDs/ms/worker** = ~4.1 M IDs/s/worker; 10-bit worker → 1,024 workers.
- UUIDv4: 122 random bits (≈ 5.3 × 10³⁶); 50% collision probability only after ~2.7 × 10¹⁸ IDs. 128-bit, poor index locality (random) → prefer time-ordered IDs (UUIDv7/ULID/Snowflake) for B-tree primary keys. See [ID generation](../HLD/12-distributed-systems-advanced/05-distributed-locking-and-id-generation.md).

### 10.5 Other quick formulas

| Need | Formula / rule |
|---|---|
| **Index size (B-tree)** | rows × (key bytes + ~8–16 B pointer/overhead) → 1 B rows × ~24 B ≈ 24 GB |
| **Replication lag impact** | stale-read window ≈ replication lag (ms–s); use read-your-writes via primary/sticky reads |
| **Quorum** | `R + W > N` ⇒ read sees latest write; N = 3, W = 2, R = 2 tolerates 1 failure |
| **Raft/Paxos cluster** | tolerates `f` failures with `2f + 1` nodes (3 → 1, 5 → 2) |
| **Erasure coding (k data + m parity)** | storage overhead `(k+m)/k`: 10+4 = 1.4× (vs 3× replication); tolerates any m losses |
| **Token-bucket state** | ~16–32 B per key → 100 M users ≈ **1.6–3.2 GB** |
| **Retry backoff** | `delay = min(cap, base · 2^attempt) · random(0.5…1)` (full jitter) |
| **Heartbeat/failure detection** | timeout ≈ 3–10 × heartbeat interval; balance false positives vs detection time |
| **Vector index memory** | `N × dim × 4 B` (fp32): 100 M × 768 × 4 B ≈ **307 GB** before index overhead; PQ compresses 8–64× |
| **Cost sanity** | storage ~\$20/TB-month (object, hot), egress ~\$0.05–0.09/GB (varies; check provider) — order of magnitude only |

## 11. Common pitfalls

- **Bits vs bytes** (Mbps vs MB/s) and **KB vs KiB** confusion.
- Using **average** QPS for capacity instead of **peak**; forgetting spiky events.
- Forgetting **replication ×3** and **index/overhead ×1.2–2** in storage.
- Treating Little's Law as applying only to averages of *stable* systems — it doesn't tell you tail latency.
- Quoting hardware numbers as facts instead of assumptions.
- **False precision** (e.g., "11,574.07 QPS").
- Estimating and then *not using* the result in the design.

## 12. Interview question bank

| # | Question | Level | Where it shows up | What a strong answer covers |
|---|---|---|---|---|
| 1 | "Estimate QPS and storage for [system]." | All | Step 2 of any HLD | Assumptions, units, peak factor, retention, replication, "so what" |
| 2 | "How many servers do you need?" | Mid | Capacity | peak QPS ÷ per-server QPS ÷ utilisation; N+1/N+2 redundancy |
| 3 | "How much cache memory?" | Mid | Caching | 80/20 hot set × item size × overhead; hit-rate effect on DB load |
| 4 | "How many Kafka partitions?" | Senior | Streaming | T/p, T/c, headroom, ordering/key implications, broker count |
| 5 | "What availability can you promise with 3 dependent services at 99.9%?" | Mid | Reliability | multiply → 99.7%; mitigate with redundancy, timeouts, degradation |
| 6 | "Why does latency spike at 90% CPU?" | Senior | Queueing | M/M/1: W = S/(1−ρ); tail effects; headroom; autoscale triggers |
| 7 | "Size a Bloom filter for 1 B URLs at 1% FPR." | Senior | Crawler/storage | 9.6 bits/elem → 1.2 GB, k = 7, no deletes |
| 8 | "How long should a short code be?" | Mid | URL shortener | N = rate × years; L = ⌈log₆₂ N⌉; collisions |
| 9 | "How many connections can one chat server hold?" | Senior | Chat | tuned 100 K–1 M; memory/connection; fd limits; heartbeats; kernel tuning |
| 10 | "How much bandwidth does streaming need?" | Mid | Video | concurrent × bitrate; CDN offload; origin shield |

## 13. Worked answers

### Q: "Estimate infrastructure for a photo-sharing app with 100 M DAU."

**Model answer:** *Assumptions (state them):* each user uploads 0.1 photos/day, views 100 photos/day; original 3 MB, stored variants add ~1 MB; read:write 1000:1 in photo views.
- Uploads: 10 M/day → **116 QPS** (peak ~350). Storage/day = 10 M × 4 MB = **40 TB/day** → **14.6 PB/yr** (×1.4 with erasure coding ≈ 20 PB; ×3 replication would be ~44 PB → use EC for cold).
- Views: 10 B/day → **116 K QPS** avg, **~350 K peak**. Thumbnails/feed images ≈ 100 KB each → 350 K × 100 KB = **35 GB/s ≈ 280 Gbps** peak egress → *must* be CDN-served (a single origin can't).
- **So what:** uploads are trivial in QPS but huge in bytes → direct-to-object-storage via pre-signed URLs + async resize; reads are the real load → CDN hit ratio ≥ 95% leaves origin ~14 Gbps; metadata (posts, follows) is small (~TBs) and fits sharded SQL/NoSQL.
**Follow-ups:** *"What if CDN hit ratio drops to 80%?"* → origin egress ×4 (~56 Gbps) → origin shield + more cache tiers + pre-warm popular content. *"Cost?"* → egress dominates; negotiate CDN pricing, use modern formats (WebP/AVIF), responsive sizes.

### Q: "Your service must hit 99.95% monthly availability but depends on a database (99.9%), a cache (99.9%), and an auth service (99.95%). Is it feasible?"

**Model answer:** *Naïvely serial:* 0.999 × 0.999 × 0.9995 ≈ **99.75%** → can't reach 99.95%. Options: (1) **Redundancy** — replicate the DB with automated failover across AZs (parallel availability), (2) **Remove hard dependencies** — cache failure → fall back to DB (degraded, not down); auth via local JWT validation with cached JWKS so auth outage doesn't block requests, (3) **Timeouts/circuit breakers** to avoid cascading failures, (4) **Deployment safety** (canaries) since most outages are self-inflicted. Note independence caveat: correlated failures (shared region/network, bad deploys) limit gains — hence multi-AZ/region and chaos testing.

### Q: "How would you decide the number of shards for a 100 TB dataset serving 200 K QPS?"

**Model answer:** Pick per-shard limits from measurement (say 2 TB, 10 K QPS). By data: 50; by QPS: 20 → take max = 50, × 1.5 headroom ≈ **75**; round to **128 logical shards** over ~75 physical nodes. Use consistent hashing/range-map with a directory so rebalancing moves logical shards. Check **hot keys** separately (a single hot key capped by one shard's QPS) and **cross-shard queries** (scatter-gather cost grows linearly with shard count) — it may justify denormalisation or a secondary index service.

## 14. Interviewer's perspective

- **Probing:** can you produce *reasonable* numbers quickly and **use them**?
- 🟢 **Green flags:** states assumptions; rounds sensibly; notices peak vs average; sanity-checks (e.g., "that's 100 TB/day — more than all of X, so I probably mis-set a unit"); uses numbers to justify caches, shards, CDNs.
- 🔴 **Red flags:** off-by-1000× unit errors left uncorrected; arithmetic theatre without conclusions; refusing to estimate ("depends"); unrealistic per-node capacities.
- **Typical follow-up chain:** *"What's the bottleneck at these numbers?" → "What if traffic 10×?" → "What if payload doubles?" → "How would you validate the estimate?"* (load test, production metrics, sampling).

## 15. Cheat sheet

1. **86,400 s/day ≈ 10⁵**; **1 M/day ≈ 12 QPS**; peak = 2–5× avg.
2. **Memory 100 ns · SSD 100 µs · DC RTT 0.5 ms · HDD seek 10 ms · cross-continent 150 ms.**
3. **10 bits ≈ ×1000**; KB/MB/GB/TB/PB = 10³…10¹⁵ (powers of 2 ≈ same).
4. **Nines:** 99.9% = 8.76 h/yr · 99.99% = 52.6 min/yr · 99.999% = 5.26 min/yr.
5. **Serial multiplies, parallel complements** — `A₁A₂…` vs `1−(1−A)ⁿ`.
6. **Little:** `L = λW`. **Utilisation:** keep ≤ 70%; W = S/(1−ρ).
7. **Cache:** hot 20% ≈ 80% hits; DB load = (1−h) × QPS.
8. **Shards** = max(data, QPS, writes) × 1.5; pre-split into many logical shards.
9. **Kafka:** partitions ≥ max(T/p, T/c); storage = rate × retention × RF.
10. **Bloom:** 9.6 bits/elem @1%; **base62 7 chars = 3.5 T**; **Snowflake 41-bit ms ≈ 70 yrs, 4,096 IDs/ms/node**.

## 16. Further reading

- Latency numbers: [Jeff Dean / "numbers everyone should know" gist](https://gist.github.com/jboner/2841832) · [Colin Scott's interactive version](https://colin-scott.github.io/personal_website/research/interactive_latency.html).
- [System Design Primer — Back-of-the-envelope calculations and appendix](https://github.com/donnemartin/system-design-primer#appendix) (powers of two, latency numbers).
- [Confluent: choosing the number of Kafka partitions](https://www.confluent.io/blog/how-choose-number-topics-partitions-kafka-cluster/) · [Redis docs: HyperLogLog](https://redis.io/docs/latest/develop/data-types/probabilistic/hyperloglogs/) · [Bloom filter paper summary (Wikipedia)](https://en.wikipedia.org/wiki/Bloom_filter).
- *Designing Data-Intensive Applications* (Kleppmann) — ch. 1 (percentiles, Little's law), ch. 5–6 (replication, partitioning).
- This repo: [Estimation](../HLD/01-foundations/05-back-of-envelope-estimation.md) · [Latency vs throughput](../HLD/01-foundations/04-latency-vs-throughput.md) · [Availability in numbers](../HLD/02-cap-consistency-availability/05-availability-in-numbers.md) · [Trade-offs cheatsheet](06-tradeoffs-cheatsheet.md).
