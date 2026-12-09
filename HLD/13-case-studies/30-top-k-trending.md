# Design Top-K / Trending (Heavy Hitters)

> **Difficulty:** Medium–Hard · **Frequently reported at / Likely at:** Twitter/X (trending topics), YouTube, Amazon (best sellers), Spotify, Uber, Netflix; "top K frequent items in a stream" is a perennial Google/Meta/Amazon question · **Time budget:** 45 min
> **Roadmap topics exercised:** [Probabilistic data structures (Count-Min Sketch)](../12-distributed-systems-advanced/04-probabilistic-data-structures.md), [Kafka & event streaming](../07-asynchronism/05-kafka-and-event-streaming.md), [Sharding](../05-databases/04-sharding-and-partitioning.md), [Caching](../06-caching/01-caching-fundamentals-and-layers.md), [Back pressure](../07-asynchronism/03-back-pressure.md), [Back-of-envelope estimation](../01-foundations/05-back-of-envelope-estimation.md)

---

## 1. Problem statement & clarifying questions

Design a system that continuously computes the **top K most popular items** (search queries, hashtags, videos, products, songs) over time windows such as the last minute, hour, day — and serves them with low latency. Example: Twitter trending hashtags, YouTube "trending", Amazon "best sellers in category".

| Area | Question | Assumption |
|---|---|---|
| Item type | Hashtags, search queries, videos, products? | Generic "item_id" (string ≤ 100 B). |
| Scale | Events per second? | 1 M events/s peak (page views, likes, searches); 100 B events/day worst case. |
| Cardinality | Distinct items? | Up to ~1 B distinct items per day; long tail. |
| K | How large? | K = 10–100, up to 1 000. |
| Windows | Which? | Last 1 min, 5 min, 1 h, 24 h, 7 d (sliding), plus all-time. |
| Accuracy | Exact vs approximate? | Approximate (≤ 1–2 % error on counts) acceptable for short windows; **exact for day/week** (batch) if business-critical (e.g. best-seller payouts). |
| Freshness | Update lag? | Real-time board: ≤ 10–30 s; batch boards: hourly/daily. |
| Dimensions | Per region/category/language? | Yes — e.g. global, by country, by category. |
| "Trending" vs "popular" | Pure count or velocity (spike vs baseline)? | Both: *Top-K by count* (popular) and *by growth* (trending). |
| Spam/abuse | Bots inflating counts? | Yes — dedupe per user, rate-limit, spam filter. |

## 2. Requirements

**Functional**
- Ingest a high-volume stream of events `(item_id, user_id, ts, [region, category])`.
- Maintain top-K lists per (window × dimension).
- Query API: `GET /top?window=1h&region=US&category=music&k=50`.
- Support sliding and tumbling windows; expire old data automatically.

**Non-functional**
| Property | Target |
|---|---|
| Ingest | 1 M events/s peak sustained |
| Query latency | p99 < 20 ms (served from precomputed cache) |
| Freshness | Real-time window result ≤ 30 s old |
| Availability | 99.99 % reads (stale OK); writes tolerate brief lag |
| Accuracy | Count error ≤ ε·N with high probability for approximate path |
| Memory | Bounded and independent of distinct items (sketches), per node ≤ a few GB |
| Fault tolerance | Node loss without losing window state (checkpointing/replay) |

## 3. Capacity estimation

**Events**
- 1 M/s peak; average 300 k/s → 26 B events/day; peak-day 86 B ≈ 100 B/day.
- Event size ~100 B (item id 20–40 B, user id 8 B, ts 8 B, dims) → 1 M/s × 100 B = **100 MB/s ≈ 0.8 Gbit/s** into Kafka; 8.6 TB/day raw (compressed ~3× → ~3 TB/day).
- Kafka sizing: 100 MB/s write × RF 3 = 300 MB/s disk; with 7-day retention ≈ 60 TB × 3 = **~180 TB**… in practice retain 24–48 h for replay → ~50 TB. Partitions: each partition ~10–20 MB/s → **≥ 10 partitions**; use 64–128 for consumer parallelism & headroom.

**Exact counting memory (why exact isn't free)**
- 1 B distinct items × (item key 30 B + counter 8 B + hash overhead 24 B ≈ 62 B) = **62 GB per window per dimension** (!). With 5 windows × 200 dimension combos → 62 GB × 1000 = 62 TB. Not viable in memory → sketches or sharded stores for the long tail.

**Count-Min Sketch sizing**
- Error: ε = 0.0001 of total stream N; failure prob δ = 0.01 → width `w = ⌈e/ε⌉ = 27 183`, depth `d = ⌈ln(1/δ)⌉ = 5`. Counters of 4 B → **27 183 × 5 × 4 B ≈ 544 KB per sketch**. With 1 000 sketches (windows × dims) → 544 MB total. 
- For N = 1 M/s × 60 s = 6 × 10⁷ events in a 1-min window → additive error ≤ ε·N = **6 000** events with probability 99 % (only overestimates). Heavy hitters (> 100 k hits/min) are accurate to ~6 %; to *rank* the top-10, which typically have millions of hits, error is negligible.

**Top-K heap**
- Heap of K = 100 entries per sketch → trivial memory. Space-Saving algorithm with m = 10 K counters per partition: 10 000 × 62 B = 620 KB.

**Serving**
- Precomputed lists: 200 dims × 5 windows × K = 100 entries × 50 B = 5 MB total. Entire serving state fits in RAM of a single machine; replicate across the API fleet. Reads 50 k/s trivial.

**Batch path**
- Daily 100 B events × 100 B = 10 TB/day scanned by Spark/Flink batch: with 200 workers @ 200 MB/s ≈ 40 GB/s → 250 s scan; a MapReduce aggregation finishes in minutes to an hour. Fine.

## 4. API design

```http
GET /v1/trending?window=1h&scope=region:US&category=music&k=50&type=count|velocity
-> 200 { "window":"1h", "as_of":"2026-11-29T02:14:30Z", "approximate":true, "error_bound":"±0.02%",
         "items":[{"rank":1,"item_id":"#worldcup","count":2812344,"delta_vs_prev":"+380%"}, ...] }
Cache-Control: public, max-age=10

GET /v1/items/{item_id}/count?window=24h            # point estimate (CMS query)
-> { "item_id":"...", "estimate": 183042, "exact": false }

POST /v1/events/batch                                 # ingestion (internal producers; usually go straight to Kafka)
Body: [{ "item_id":"...", "user_id":"...", "ts":..., "region":"US", "category":"music" }, ...]
-> 202
```
- Pagination isn't needed (K is small); return `as_of` so clients know staleness. **Auth:** API keys for internal/partner readers; events are server-originated (don't trust browsers for counting directly).
- **Idempotency:** event ids (UUID/Snowflake) let the ingestion tier dedupe; at-least-once delivery is the norm ([idempotent operations](../07-asynchronism/04-idempotent-operations.md)).

## 5. Data model

| Data | Store | Notes |
|---|---|---|
| Raw events | Kafka (hot, 24–48 h) → object store/Parquet (cold, S3/HDFS), partitioned by `dt/hour` | Source of truth for recomputation/backfill |
| Windowed partial counts | Stream processor state (RocksDB, checkpointed to S3) | Keyed by `(dimension, window_bucket, item_id)` or sketch per bucket |
| Count-Min Sketch per (dimension, bucket) | In-memory + snapshot | Mergeable (element-wise add) |
| Top-K result | Redis (`SET top:{window}:{scope}:{cat}` JSON, or ZSET) + local cache | Overwritten every N seconds; versioned |
| Batch aggregates | Columnar/OLAP (ClickHouse, Druid, BigQuery) or Cassandra `(window, dim, item) → count` | Exact counts for day/week boards |
| Item metadata | Existing catalog service/DB | Joined at read time (names, thumbnails) |

**Partition key:** `item_id` hash for counting (so all events for an item land on one worker and can be counted without cross-node merging) — but this causes **hot partitions** for celebrity items (see §7.4). Alternative: partition arbitrarily (round-robin) and **merge partial sketches/top-K** at an aggregation stage (every sketch is mergeable).

## 6. High-level architecture

```mermaid
flowchart LR
    SRC["Producers: web/app servers, search, video player"] --> K1[("Kafka: raw events (64-128 partitions)")]
    K1 --> DD["Dedupe + filter: bot/spam, user-level dedupe"]
    DD --> LOC["Local aggregator (Flink/Kafka Streams): partial counts or CMS per 10s bucket"]
    LOC --> K2[("Kafka: partial aggregates, keyed by item_id")]
    K2 --> WIN["Window aggregator: tumbling 1-min buckets, sliding via bucket merge"]
    WIN --> TK["Top-K computation: heap / Space-Saving per partition"]
    TK --> MERGE["Global merge: k-way merge of partition top-Ks"]
    MERGE --> REDIS[("Redis: top-K per window x scope")]
    API["Trending API (stateless)"] --> LC[("Local cache 5-10s")]
    LC --> REDIS
    CLI["Clients"] --> CDN["CDN / edge (10s TTL)"] --> API
    K1 --> S3[("Cold storage: Parquet on S3")]
    S3 --> BATCH["Batch (Spark/MapReduce): exact daily/weekly counts"]
    BATCH --> OLAP[("OLAP / Cassandra: exact counts")]
    OLAP --> MERGE2["Reconcile / publish exact boards"]
    MERGE2 --> REDIS
    WIN -.checkpoint.-> CK[("State backend: RocksDB + S3 checkpoints")]
```

### 6.1 Write path (speed layer)
1. Events → Kafka, partitioned by event id/round-robin for even load.
2. A **filter/dedupe** stage drops bots and duplicate (user, item, minute) tuples (Bloom filter or per-user HLL/set with TTL).
3. **Local pre-aggregation** (combiner) per task per 10 s: `Map<item,count>` or CMS — cuts the volume 10–1000× for hot items.
4. Re-partition by `item_id` (shuffle) to the window aggregator; maintain **1-minute tumbling buckets**; sliding windows computed by merging the latest N buckets (§7.2).
5. Each partition maintains a local **top-K candidates** structure; a global merge (k-way) every ~10 s writes the final top-K to Redis.

### 6.2 Read path
Client → CDN (10 s TTL) → API → local cache → Redis → return JSON. Reads never touch the stream processor.

### 6.3 Batch path (Lambda) / reprocessing (Kappa)
Raw events land in S3 hourly; Spark job computes **exact** hourly/daily counts and top-K by group-by; results override/validate the approximate real-time numbers when ready ("correction"). See §7.3.

## 7. Deep dives

### 7.1 Count-Min Sketch + heap for streaming top-K

**Naïve:** `HashMap<item, count>` + sort. Memory ∝ distinct items (62 GB/window) → doesn't scale. Heap on top of a full map saves only sort time.

**Count-Min Sketch (CMS)** — probabilistic frequency table of fixed size:
```
d rows × w columns of counters; d independent hash functions h_i
update(x, c): for i in 1..d:  table[i][h_i(x) mod w] += c
estimate(x):  min over i of table[i][h_i(x) mod w]        # never underestimates
Guarantee:    estimate(x) ≤ true(x) + ε·N   with prob ≥ 1−δ,   w = ⌈e/ε⌉, d = ⌈ln(1/δ)⌉
```
Properties: fixed memory (544 KB in our example), O(d) update/query, **mergeable** (add tables element-wise), only **overestimates** (collisions add). **Conservative update** (increment only the minimum counters) reduces error considerably.

**CMS alone can't list the top-K** (it doesn't store keys). Pair with a **min-heap of size K**:
```python
heap = MinHeap(K); in_heap = {}
for x in stream:
    cms.update(x)
    est = cms.estimate(x)
    if x in in_heap:         heap.update(x, est)            # O(log K)
    elif len(heap) < K:      heap.push(x, est)
    elif est > heap.min():   heap.pop_min(); heap.push(x, est)
```
Cost per event O(d + log K). Top-K candidates are always actual observed items, scored by CMS estimates (small overestimation bias).

**Minimal runnable sketch (Python):**
```python
import hashlib, heapq, math

class CountMin:
    def __init__(self, eps=1e-4, delta=0.01):
        self.w = math.ceil(math.e / eps); self.d = math.ceil(math.log(1 / delta))
        self.t = [[0] * self.w for _ in range(self.d)]
    def _idx(self, x):
        h = hashlib.blake2b(x.encode(), digest_size=16).digest()
        a, b = int.from_bytes(h[:8], "big"), int.from_bytes(h[8:], "big") | 1
        return [(a + i * b) % self.w for i in range(self.d)]       # double hashing
    def add(self, x, c=1):
        for r, i in enumerate(self._idx(x)): self.t[r][i] += c
    def est(self, x):
        return min(self.t[r][i] for r, i in enumerate(self._idx(x)))
```
Merging two workers' sketches = element-wise addition of `t`, so regional sketches (≈ 0.5 MB each) can be shipped cross-region every few seconds instead of raw events.

**Alternative: Space-Saving / Misra-Gries (deterministic heavy hitters).** Keep m counters; if item exists, increment; else if free slot, add; else **replace the item with the minimum count** and set new count = min+1 (remember error). Guarantees any item with frequency > N/m is present; error ≤ N/m. Stores keys → directly yields the top-K list, no separate heap. Mergeable (with care, "mergeable summaries"). Often preferred in practice for heavy hitters; CMS is better when you need point-queries for *arbitrary* items.

| | Exact map | Count-Min + heap | Space-Saving |
|---|---|---|---|
| Memory | O(distinct) | O(1/ε · ln 1/δ) | O(1/ε) |
| Error | 0 | + ε·N (overestimate) | ≤ N/m (overestimate) |
| Arbitrary-item query | ✅ | ✅ | ❌ (only tracked items) |
| Merge across workers | add maps | add tables | merge summaries |
| Deletion/decay | ✅ | ❌ (needs buckets/decay) | limited |

**Distributed top-K correctness trick:** the global top-K is **not** simply the union of each partition's local top-K *if items are split across partitions*. If events are partitioned by **item_id**, each item lives wholly in one partition, so the global top-K ⊆ ∪ local top-K — exact merge via k-way heap merge. If partitioned arbitrarily, you must merge the sketches/count-maps first (sum per item), then extract top-K — or ask each partition for top-(K·c) plus the threshold (Fagin's/TPUT algorithms) to bound the error.

### 7.2 Sliding windows: how to age data out

**Tumbling (fixed) window:** non-overlapping buckets (e.g. every minute) — simple but results jump at boundaries.

**Sliding window "last 1 h, updated every minute":**
1. Keep one structure **per 1-minute bucket** (map or CMS); a 1-hour window = merge of 60 buckets; slide by adding the newest and **dropping the oldest** bucket (O(1) drop; CMS buckets can't "subtract" per-item but whole-bucket removal is exact).
2. To avoid re-merging 60 sketches every minute, keep a running window sketch `W`: `W += newest; W -= oldest` — CMS supports subtraction when the *same* hash functions are used (counters are linear!). Space-Saving doesn't subtract; keep per-bucket summaries and merge on demand, or re-compute top-K from per-bucket top-K candidates.
3. **Hierarchical (pane/two-level) windows:** 24 h window = 24 hourly merged buckets; 7 d = 7 daily; so cost stays O(buckets) ~ 24–60, not O(events). Hourly bucket = merge of 60 minute-buckets after the hour closes.
4. **Exponential decay** alternative ("trending score decays with half-life 1 h"): `score ← score · 2^(−Δt/τ) + 1` — one number per item, no bucket bookkeeping, naturally favours recency. Good for "trending now".
5. **Event time vs processing time:** use event timestamps with **watermarks** and an allowed lateness (e.g. 30 s–2 min); late events beyond that are routed to the batch correction.

**"Trending" ≠ "popular":** big evergreen items (e.g. "weather") dominate counts. Trending = **velocity vs baseline**: `score = (count_now − expected) / sqrt(expected + c)` (z-score-like), or ratio `count_1h / avg_count_same_hour_last_7_days`, with minimum volume thresholds to avoid tiny-denominator spikes; Twitter-style systems also weigh unique users, not raw tweets (one bot posting 10 000 times shouldn't trend). Use HyperLogLog per item per bucket to count **unique users** cheaply ([HyperLogLog](../12-distributed-systems-advanced/04-probabilistic-data-structures.md)).

### 7.3 MapReduce / Flink — Lambda vs Kappa

**Lambda architecture:** parallel **speed layer** (stream, approximate, low-latency) + **batch layer** (exact, high-latency) + **serving layer** merging both.
- Batch (Spark/MapReduce): `map: (item,1)` → `combine` → `reduce: sum` → global sort/top-K via a second job (or a `TopN` with per-reducer heaps then a single final reducer). Classic MapReduce top-K: each mapper keeps a local heap of K; one reducer merges M×K candidates.
- Pros: batch fixes stream errors, late data, bugs; can recompute from raw. Cons: **two code paths** to maintain and keep consistent.

**Kappa architecture:** one streaming code path; reprocess by **replaying the Kafka log** (long retention / tiered storage) through the same job with a new version, then switch readers. Pros: single codebase. Cons: replay cost, needs long retention, exactness depends on stream engine's guarantees.

**Flink specifics:** keyed streams, event-time windows with watermarks, `AggregateFunction` with incremental aggregation, RocksDB state with incremental checkpoints, **exactly-once** state via checkpoint barriers (Chandy–Lamport style) + transactional Kafka sink. For top-K: two-stage — (1) `keyBy(item)` + windowed count → `(item,count,windowEnd)`; (2) `keyBy(windowEnd)` + `ProcessFunction` with `ListState`/heap to keep K largest → emit when watermark passes `windowEnd` (this two-stage pattern is the classic "TopN" example).

| | Lambda | Kappa |
|---|---|---|
| Code paths | 2 | 1 |
| Exactness | Batch gives exact | Stream must be exactly-once; replay to fix |
| Latency | Speed layer: seconds | Seconds |
| Complexity | Higher | Lower; needs replayable log |
| Use here | Real-time CMS board + exact nightly counts | Flink windowed counts with replay on bugs |

**Recommended:** Kappa-style for the real-time boards (windows ≤ 1 h) with Kafka replay; scheduled batch (Spark) for daily/weekly boards where exactness matters and cost is lower. Reconcile — the batch result replaces the approximate for closed windows.

### 7.4 Hot keys, skew, and scaling out

- **Skewed items** (a viral hashtag = 20 % of events) overload the partition owning `hash(item)`. Mitigations: (1) **local combiners** before the shuffle, so each worker sends one `(item, +n)` per 10 s instead of n events; (2) **two-phase aggregation with key salting**: `key = item#rand(0..S-1)` → partial counts → strip salt → final merge; (3) use mergeable sketches so any worker can count any item.
- **Cardinality/long tail:** most items occur once; CMS/Space-Saving keep memory bounded; optionally pre-filter with a Bloom filter so first-time items don't pollute candidates (only promote to heap once seen ≥ 2).
- **Dimensions explosion** (region × category × window): compute the finest-grain partial counts once, **roll up** by merging (sketches are additive) rather than maintaining independent pipelines per dimension.
- **State recovery:** periodic checkpoints (every 30–60 s) of sketches/heaps + Kafka offsets; on failure restore and replay the tail. CMS snapshot ~0.5 MB → trivially cheap to checkpoint.

## 8. Scaling, bottlenecks & failure modes

| Problem | Effect | Fix |
|---|---|---|
| **Hot partition** (viral item) | One task at 100 % CPU; lag | Combiners, salting, sketches, split by random + merge |
| **Consumer lag / back pressure** | Trending delayed | Autoscale consumers (partitions bound parallelism), sample events (count 1 of 10 and scale, valid for heavy hitters), shed low-priority dims ([back pressure](../07-asynchronism/03-back-pressure.md)) |
| **Late/out-of-order events** | Counts in closed windows wrong | Watermarks + allowed lateness; batch correction |
| **Stream processor crash** | Lost in-memory windows | Checkpoints + Kafka replay (exactly-once state) |
| **Duplicate delivery** | Overcount | Event-id dedupe (Bloom + TTL window), idempotent sinks |
| **Bot/spam inflation** | Fake trends | Per-user caps, unique-user scoring (HLL), reputation filter, manual blocklists |
| **Redis/serving outage** | No board | Serve last good snapshot from CDN/local; keep 2–3 historical versions |
| **CMS saturation** (N grows, error ∝ N) | Accuracy degrades | Rotate sketches per window (reset), size w for the window's N, keep exact counters for heavy hitters |
| **Cold start** | Empty boards after deploy | Warm from batch result; keep previous version active until new state caught up |
| **Clock skew across producers** | Events land in wrong bucket | Use server-assigned ingestion time as fallback; NTP; allowed lateness |
| **Region failure** | Partial counts | Per-region pipelines producing regional boards; global board = merge of regional sketches (needs only 0.5 MB per sketch cross-region!) |

**10× scale (10 M events/s):** Kafka 640+ partitions, hierarchical aggregation (edge → region → global), sampling for the head, more aggressive combiners; sketches make cross-region merging cheap — a key insight: ship **sketches, not events**.

## 9. Trade-offs & alternatives

| Decision | Choice | Alternative | Why |
|---|---|---|---|
| Counting | CMS/Space-Saving for real-time, exact batch for closed windows | Exact everywhere | Memory ×1000, latency |
| Window | Bucketed sliding + decay for trending | Pure tumbling | Smooth, bounded memory |
| Processing | Flink (stream) + Spark (batch) | Pure Spark Streaming micro-batch | Lower latency, event-time semantics |
| Architecture | Kappa for ≤ 1 h; Lambda hybrid for day/week | Pure Lambda | Single code path where possible |
| Partition by | `item_id` after combiner | Random + merge | Simplifies exact merging; skew handled by combiners |
| Storage | Redis precomputed top-K | Query OLAP per request | Latency/QPS; OLAP (Druid/ClickHouse `ORDER BY count DESC LIMIT K`) is a great alternative for ad-hoc dims at modest QPS |
| Ranking metric | Velocity-based with unique users | Raw counts | Avoids evergreen domination and bot spam |
| Sampling | Sample 1/N for heavy hitters | Process all | Top items stay stable; saves 10× cost; not for rare-item accuracy |

## 10. Follow-up questions (with answers)

1. **Why not just a hash map and sort at read time?** Memory O(distinct) = tens of GB per window and per dimension, and sorting 1 B items per query is impossible. Use a bounded-memory sketch + heap; or incremental counters + heap and serve precomputed results.
2. **How does Count-Min Sketch work and what are its error bounds?** `d×w` counters, `d` hashes; increment one cell per row; estimate = min across rows. With `w=e/ε`, `d=ln(1/δ)`: `est ≤ true + εN` with probability ≥ `1−δ`; never under-estimates; mergeable by addition.
3. **Why do you need a heap along with CMS?** CMS answers "how many times did x occur?" but can't enumerate keys. The heap keeps the K current best candidates keyed by CMS estimate.
4. **How do you compute a sliding 1-hour window?** Keep per-minute buckets; window = merge of the last 60; on slide add the newest, drop the oldest (CMS linearity allows subtraction). For hours/days use hierarchical buckets so cost doesn't depend on event count.
5. **Lambda vs Kappa — which and why?** Lambda gives exact batch + fast approximate stream but duplicates logic; Kappa uses a single stream job with replay for corrections. For ≤ 1 h boards choose Kappa; for exact daily rollups a scheduled batch is cheaper and simple — a pragmatic hybrid.
6. **How to detect "trending" rather than just "popular"?** Score velocity against a baseline (z-score or ratio vs same hour in prior weeks), require minimum volume, count unique users via HyperLogLog, use exponential decay, and suppress evergreen/spam terms.
7. **Late events?** Event-time windows with watermarks and allowed lateness (e.g. 1 min); later events go to a side output that updates the batch (exact) path; display "as_of".
8. **How would you make it exactly-once?** Flink checkpointing with Kafka transactional producer/consumer offsets (2PC sink) — or accept at-least-once and dedupe by event id because counting is not naturally idempotent; sketches can't "undo" duplicates, so dedupe upstream.
9. **How do you handle a viral item causing a hot partition?** Local combiner, salting, or use mergeable sketches so any task can count it; also cache the final top-K so read side is unaffected.
10. **How do you merge top-K lists from 100 partitions?** If items are partitioned by key → k-way merge of per-partition sorted top-K using a min-heap of size K (O(P·K·log K) worst-case, or O(K log P) with a heap of heads). If not key-partitioned, merge counts first, or use threshold algorithms (TPUT).
11. **How would you serve it at 50 k QPS?** Precompute top-K per (window,scope) every ~10 s into Redis and an in-process cache; the CDN with a 10 s TTL absorbs almost everything; the response is a few KB.
12. **Accuracy complaints — how do you prove the approximate numbers are right?** Shadow-run exact batch on a sample window; export error metrics (rank correlation, top-10 overlap); size sketches from N and ε; use Space-Saving with error bounds stored per item.
13. **How do you support "top K per user's friends / personalised"?** Not a global stream problem — compute per-user over their friends' activity from a feed/index; trending is global/regional. Mention as boundary.
14. **Privacy/abuse?** Count unique hashed user IDs only, enforce k-anonymity thresholds (don't surface items with < N unique users), blocklists for abusive terms.

## 11. Level calibration

| Level | Expectations |
|---|---|
| **Mid** | Kafka → counter → DB/Redis; knows a heap gives top-K; simple per-minute counters; recognises that a naive `GROUP BY ... ORDER BY` doesn't scale; basic windowing. |
| **Senior** | Count-Min Sketch with error analysis, heap/Space-Saving; sliding windows via buckets; combiners and skew handling; Lambda vs Kappa with Flink/Spark; event time vs processing time; merge of partitioned top-K; capacity numbers. |
| **Staff** | Trending-vs-popular signal design (velocity, unique users, decay, baselines); error budgeting & validation harness; cross-region sketch merging; state management & recovery at scale; cost trade-offs (sampling, tiered accuracy); abuse resistance & product semantics; reuse of the pipeline for other aggregations (ads, metrics) — see [ad click aggregation](./36-ad-click-aggregation.md) and [metrics system](./26-metrics-logging-monitoring-system.md). |

## 12. Pitfalls / red flags

- 🔴 Counting in a single SQL table with `UPDATE count = count + 1` per event (row contention, 1 M writes/s).
- 🔴 Sorting all items per query; unbounded in-memory maps.
- 🔴 Ignoring skew/hot keys, or partitioning in a way that makes global top-K merge incorrect.
- 🔴 Using processing time for windows when event time matters; ignoring late data.
- 🔴 Treating sketches as exact; not stating the error bound.
- 🔴 Mixing "popular" and "trending" without defining the metric.
- 🔴 Forgetting spam/bot resistance and dedupe.
- ⚠️ Two code paths (Lambda) with no plan to keep them consistent.
- ⚠️ Applying CMS where deletions are needed without a windowing/decay strategy.

## 13. Roadmap concepts used (cross-links) & sources

**In this repo**
- [Probabilistic data structures: Count-Min Sketch, HyperLogLog, Bloom filter, skip list](../12-distributed-systems-advanced/04-probabilistic-data-structures.md)
- [Kafka & event streaming](../07-asynchronism/05-kafka-and-event-streaming.md) · [Back pressure](../07-asynchronism/03-back-pressure.md) · [Message queues](../07-asynchronism/01-message-queues.md) · [Idempotent operations](../07-asynchronism/04-idempotent-operations.md)
- [Sharding & hot shards](../05-databases/04-sharding-and-partitioning.md) · [NoSQL types](../05-databases/02-nosql-types.md) · [Caching fundamentals](../06-caching/01-caching-fundamentals-and-layers.md) · [Redis](../06-caching/04-redis-and-distributed-caching.md)
- [Time, clocks & ordering (event time, watermarks)](../12-distributed-systems-advanced/03-time-clocks-and-ordering.md) · [Data management patterns (materialized view, CQRS)](../10-cloud-design-patterns/02-data-management-patterns.md)
- Related cases: [Ad click aggregation](./36-ad-click-aggregation.md) · [Metrics system](./26-metrics-logging-monitoring-system.md) · [Leaderboard](./28-leaderboard.md) · [Autocomplete](./08-autocomplete-typeahead.md) · [News feed](./10-news-feed-twitter.md) · [Search engine](./27-search-engine.md)
- LLD: [LRU cache](../../LLD/06-lld-problems/13-lru-cache.md) · [Pub/sub system](../../LLD/06-lld-problems/17-pub-sub-system.md)

**External sources**
- Cormode & Muthukrishnan — [An Improved Data Stream Summary: The Count-Min Sketch and its Applications](https://sites.google.com/site/countminsketch/) (2005)
- Metwally, Agrawal, El Abbadi — [Efficient Computation of Frequent and Top-k Elements in Data Streams (Space-Saving)](https://www.cse.ust.hk/~raywong/comp5331/References/EfficientComputationOfFrequentAndTop-kElementsInDataStreams.pdf)
- Apache Flink — [Windows](https://nightlies.apache.org/flink/flink-docs-stable/docs/dev/datastream/operators/windows/) · [Checkpointing](https://nightlies.apache.org/flink/flink-docs-stable/docs/dev/datastream/fault-tolerance/checkpointing/)
- Akidau et al. — [The Dataflow Model (VLDB 2015)](https://research.google/pubs/the-dataflow-model-a-practical-approach-to-balancing-correctness-latency-and-cost-in-massive-scale-unbounded-out-of-order-data-processing/) · Kleppmann — *Designing Data-Intensive Applications*, ch. 11
- Jay Kreps — [Questioning the Lambda Architecture](https://www.oreilly.com/radar/questioning-the-lambda-architecture/)
- [system-design-primer](https://github.com/donnemartin/system-design-primer) · [ByteByteGo system-design-101](https://github.com/ByteByteGoHq/system-design-101) · Alex Xu, *System Design Interview Vol. 2* — "Top-K / Heavy hitters" section
