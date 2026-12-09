# Design an Ad Click Event Aggregation System

> **Difficulty:** Hard · **Frequently reported at / Likely at:** Google (Ads), Meta (Ads), Amazon (Ads), Twitter/X, Pinterest, Snap, LinkedIn, Uber; covered in Alex Xu's *System Design Interview Vol. 2* ("Ad Click Event Aggregation") · **Time budget:** 45–60 min
> **Roadmap topics exercised:** [Kafka & event streaming](../07-asynchronism/05-kafka-and-event-streaming.md), [Idempotent operations](../07-asynchronism/04-idempotent-operations.md), [Back pressure](../07-asynchronism/03-back-pressure.md), [Time & ordering](../12-distributed-systems-advanced/03-time-clocks-and-ordering.md), [Probabilistic data structures (HyperLogLog, Bloom)](../12-distributed-systems-advanced/04-probabilistic-data-structures.md), [Sharding](../05-databases/04-sharding-and-partitioning.md), [NoSQL types](../05-databases/02-nosql-types.md)

---

## 1. Problem statement & clarifying questions

Design a system that collects **ad click events** from users at massive scale, **aggregates** them (e.g. clicks per ad per minute, per campaign, per country), and serves the aggregates to advertisers (dashboards/APIs) and to **billing** — with accurate counts (money depends on them), low latency (near real-time), and resilience to duplicates, late events, fraud and failures.

| Area | Question | Assumption |
|---|---|---|
| Events | Only clicks, or impressions/conversions too? | Clicks primarily; impressions share the pipeline at ~100× volume (mention). |
| Scale | Clicks/day? | 1 B ad clicks/day → ~10 k QPS average; peak 5× = 50 k/s. Impressions 100 B/day. |
| Queries | What aggregates? | (a) clicks for ad_id in last M minutes (1-min granularity); (b) top-N most clicked ads in last M minutes; (c) filter by country/device/IP-class/advertiser. |
| Latency | Dashboard freshness? | End-to-end ≤ 1–2 min for dashboards; billing numbers final within hours. |
| Accuracy | Approximate OK? | **Billing: exact** (or auditable); dashboards: reconciled. Top-N approximate OK in real time. |
| Delivery semantics | Exactly-once? | Required *effect*: counted once in aggregates (dedupe + idempotent sinks). |
| Late data | How late can events arrive? | Mobile clients buffer offline: up to hours; accept a bounded lateness (e.g. 15 min) in real-time path; later → batch corrections. |
| Fraud | Click spam/bots? | Yes, must be filtered before billing. |
| Retention | Raw and aggregated? | Raw 90 days hot / years cold; aggregates 2+ yrs. |
| Multi-region | Yes? | Events captured at regional edges, aggregated regionally and globally. |

## 2. Requirements

**Functional**
1. Ingest click events: `(ad_id, user/device id, timestamp, ip, country, campaign, click_id, …)`.
2. Aggregate counts by `(ad_id, minute)` plus filters (country, device, etc.).
3. Query API: count of clicks per ad over an interval (per minute buckets); top-N ads in last M minutes; breakdown by dimension.
4. Support **reprocessing/backfill** (recalculate after bug fixes or late events).
5. Dedupe and fraud filtering; billing-grade totals.

**Non-functional**
| Property | Target |
|---|---|
| Throughput | 50 k events/s peak ingest (design for 10× = 500 k/s) |
| Latency | Aggregates visible ≤ 60–120 s after event time |
| Accuracy | Exactly-once effect; reconciliation error < 0.01 % vs batch |
| Availability | 99.99 % ingestion (never lose a click: money); queries 99.9 % |
| Durability | Zero loss once acked (replicated log) |
| Scalability | Horizontal; partitions by ad_id |
| Fault tolerance | Recover from node/region failure with no double counting |
| Auditability | Raw events immutable; can recompute any past aggregate |

## 3. Capacity estimation

**Ingest**
- 1 B clicks/day ÷ 86 400 = **11.6 k/s average**; peak ×5 ≈ **58 k/s**. (Alex Xu uses 10⁹/day, 10 k QPS avg, 50 k peak.)
- Event size ~ 100–200 B (ids, ts, ip, ua hash, geo, auction ids). 1 B × 150 B = **150 GB/day** raw ≈ 55 TB/yr (≈ 18 TB/yr compressed with Parquet/zstd).
- If impressions included: 100 B/day × 100 B = 10 TB/day — sample or aggregate at the edge; keep only clicks raw.

**Kafka**
- 58 k/s × 150 B = 8.7 MB/s peak (trivial). With RF=3 and 7-day retention: 150 GB × 3 × 7 ≈ 3 TB. Partitions: 64–128 so consumers parallelise and traffic can grow 10×.

**Aggregates**
- Active ads: 10 M, but clicks are heavily skewed: 1 B clicks/day ÷ ~5 clicks per non-empty `(ad_id, minute)` cell ≈ **200 M rows/day** in the minute table.
- Row: `(ad_id 8 B, minute 4 B, count 8 B, + dims)` ≈ 30–50 B → 200 M × 40 B = **8 GB/day** (~3 TB/yr) — small. Dimensional cuboids multiply this (ad × country × device maybe 20×, i.e. ~160 GB/day), so precompute only the needed ones and let the OLAP engine handle ad-hoc slices.
- Query load: assume 5 k QPS reads, each ≤ a few hundred rows.

**Stream processing**
- Window state: ~1 M active keys × 16 B = 16 MB per 1-minute window; retaining 15 min of lateness ≈ 240 MB — trivial.
- Dedupe state (click_ids seen within the TTL): 1 B IDs/day × 16 B ≈ **16 GB per 24 h** — fits a RocksDB state backend or a Redis cluster; a Bloom filter (1 B items at 0.1 % FPR ≈ 1.8 GB) can pre-filter, with an exact check on probable hits.

**Top-N**
- Sorted by clicks over the last 1–60 min: per-partition heaps; ≤ a few MB ([top-K deep dive](./30-top-k-trending.md)).

**Takeaway:** volumes are modest in bytes; the challenge is **correctness semantics** (exactly-once, event time, late data, reprocessing) rather than raw scale.

## 4. API design

### 4.1 Click ingestion (redirect-based tracking)
```http
GET /c?adc=eyJhZF9pZCI6...&cid=9f2e1a…&sig=…            # ad link served on the page includes signed params
-> 302 Location: https://advertiser.example.com/landing?...
   Set-Cookie: click_id=...; side effect: event enqueued
```
Flow: the **ad click URL points to our tracking domain**; the server logs the click and redirects (302) to the advertiser. The click logger must be **tiny and fast** (log → Kafka asynchronously; never block the redirect on downstream systems). Server-side generation of a unique `click_id` (UUIDv7/Snowflake) at ad-serve time is better than client IDs because we can bind `{ad_id, impression_id, user, ts}` into a **signed token** (anti-forgery) — see [ID generation](../12-distributed-systems-advanced/05-distributed-locking-and-id-generation.md).

```http
POST /v1/events/clicks:batch        # for SDKs / server-to-server (S2S)
{ "events":[{ "click_id":"01HX...","ad_id":"ad_123","campaign_id":"c_9","ts":1764362400123,"user_id":"u_77","ip":"198.51.100.7","ua":"...","country":"IN","device":"ios" }] }
-> 202 Accepted
```
Idempotent by `click_id`.

### 4.2 Aggregation query API
```http
GET /v1/ads/{ad_id}/clicks?from=2026-11-29T01:00Z&to=2026-11-29T02:00Z&granularity=1m&filter=country:IN
-> { "ad_id":"ad_123","granularity":"1m","data":[{"ts":"2026-11-29T01:00Z","clicks":132,"status":"final|provisional"}, ...], "watermark":"2026-11-29T01:58:30Z" }

GET /v1/ads/top?window=5m&n=100&filter=country:US                 # top-N most clicked ads
-> { "window":"5m","as_of":"...","approximate":true,"items":[{"ad_id":"ad_9","clicks":8123}, ...] }

GET /v1/billing/campaigns/{id}/clicks?date=2026-11-28             # reconciled, billing-grade (batch)
```
- Include `watermark`/`status` fields so advertisers know which buckets are final vs provisional (late events may still change them).
- Auth: advertiser-scoped API keys/OAuth; row-level security by advertiser_id.

## 5. Data model

| Data | Purpose | Store | Key/partitioning |
|---|---|---|---|
| **Raw click events** (immutable) | Source of truth, audit, replay | Kafka (7–14 d) → object store (Parquet, partitioned by `date/hour`) | Kafka key = `ad_id` (or hash) |
| **Deduplicated/validated events** | Clean stream | Kafka topic `clicks.validated` | key = ad_id |
| **Aggregates (minute grain)** | Serve queries | OLAP columnar: **ClickHouse / Druid / Pinot**; or Cassandra/DynamoDB for key-value reads | `(ad_id, minute_ts, dims...)`; partition by ad_id hash & time |
| **Precomputed rollups** | 1h/1d aggregates for long ranges | Same OLAP (materialised views / rollup tables) | |
| **Top-N cache** | Fast top-N queries | Redis ZSET / in-memory | `topn:{window}:{filter}` |
| **Dedup state** | seen click_ids | Flink keyed state (RocksDB) + TTL; or Redis `SET NX EX` | key = click_id |
| **Fraud features** | per-IP/device/user rates, ASN reputation | Redis / feature store | |
| **Billing ledger** | Final charges | Relational (Postgres) w/ transactions | per advertiser |
| **Dead-letter / invalid events** | Debug | Kafka DLQ + S3 | |

**Aggregate table (ClickHouse-style):**
```sql
CREATE TABLE ad_click_agg_1m (
  ad_id UInt64, minute DateTime, country LowCardinality(String), device LowCardinality(String),
  clicks AggregateFunction(sum, UInt64), uniq_users AggregateFunction(uniq, UInt64)
) ENGINE = AggregatingMergeTree PARTITION BY toYYYYMMDD(minute) ORDER BY (ad_id, minute, country, device);
```
Use **idempotent upserts**: writing the same `(ad_id, minute, dims)` result twice must not double count — either "replace by key with the window's total" (stream computes totals per window and overwrites) or include an `(attempt/offset)` version column with `ReplacingMergeTree`. Do **not** use `count = count + 1` increments from at-least-once processors.

**Why not a relational DB?** 50 k writes/s of increments with hot-row contention on popular ads; columnar OLAP engines or KV stores with batched writes are a better fit. SQL is fine for the billing ledger (low volume, strong transactions).

## 6. High-level architecture

```mermaid
flowchart LR
    U["User clicks ad"] --> CL["Click Logger / Redirector (edge, stateless)"]
    CL -->|"302"| ADV["Advertiser site"]
    CL --> K1[("Kafka: raw_clicks (key = click_id/ad_id)")]
    SDK["S2S / SDK batch API"] --> K1
    K1 --> VAL["Validate + dedupe + enrich (Flink): signature check, schema, geo/IP, bot filter"]
    VAL -->|"invalid"| DLQ[("Dead-letter topic")]
    VAL --> K2[("Kafka: validated_clicks")]
    K2 --> AGG["Windowed aggregator (Flink): event-time windows, watermarks, allowed lateness"]
    AGG --> K3[("Kafka: aggregates (per ad per minute)")]
    K3 --> SINK["Idempotent sink writer"]
    SINK --> OLAP[("OLAP store: ClickHouse / Druid / Pinot")]
    AGG --> TOPN["Top-N aggregator"] --> RED[("Redis: top-N")]
    QAPI["Query API"] --> OLAP
    QAPI --> RED
    DASH["Advertiser dashboards"] --> QAPI
    K1 --> LAKE[("Data lake: raw Parquet on S3")]
    LAKE --> BATCH["Batch (Spark): exact recompute, fraud ML, backfills"]
    BATCH --> REC["Reconciliation + corrections"]
    REC --> OLAP
    REC --> BILL[("Billing ledger (Postgres)")]
    FRD["Fraud/IVT detection service"] --> VAL
    FRD --> BATCH
```

### 6.1 Flow
1. **Click logger** (fast, stateless, behind LB, multi-region) verifies the signed ad URL, stamps `server_ts`, produces to Kafka with `acks=all`, returns the redirect. Kafka is the durability point ([idempotent producer](../07-asynchronism/05-kafka-and-event-streaming.md)).
2. **Validation/dedupe stage** removes duplicates (same `click_id` within TTL), invalid signatures, impossible timestamps, known bots; enriches with geo/ASN/device.
3. **Aggregation stage** maintains **event-time tumbling windows** (1 minute) keyed by `ad_id` (+ dims), driven by **watermarks**; emits window results when the watermark passes window end (+ allowed lateness updates after).
4. **Sink** writes aggregates idempotently to OLAP; top-N to Redis.
5. **Batch layer** (hourly/daily Spark) recomputes from the raw lake with full fraud rules and complete late data; its results overwrite/reconcile the streaming numbers; billing uses the batch-final numbers.

## 7. Deep dives

### 7.1 Exactly-once aggregation: dedupe, idempotency, transactional pipelines

"Exactly-once" is really **at-least-once delivery + idempotent processing** (effectively-once). Sources of duplicates: client retries, redirect double-clicks, producer retries, consumer restart (reprocessing from last offset), sink retries.

**Layered defence**
1. **Producer idempotence:** Kafka `enable.idempotence=true` gives per-partition dedupe of producer retries ( PID + sequence ) — prevents broker-side duplicates only.
2. **Business-key dedupe:** a unique `click_id` per click (generated at ad-serve/redirect time). The validation operator keeps keyed state `seen[click_id]` with TTL = max duplicate horizon (e.g. 30 min–24 h; double-clicks within seconds, mobile retries within minutes). Memory: ~16 B × 1 B/day ≈ 16 GB/day state → RocksDB backend or Bloom filter pre-check. Clicks without client IDs: define a **dedupe key** `(user, ad, impression_id)` + time bucket.
3. **Exactly-once state in the stream engine:** Flink **checkpointing** (Chandy–Lamport barriers) snapshots operator state + Kafka offsets atomically; on failure, state and offsets roll back together, so replayed events aren't double counted in state. For sinks, use **two-phase-commit sinks** (Kafka transactions) or **idempotent upserts** keyed by `(ad_id, window_start)`.
4. **Idempotent sink writes:** the aggregator emits the *full window total* for `(ad_id, minute)` (a pure function of the input events), so the sink does `UPSERT key → total` (overwrite). Re-emission after a retry/restart/late event just rewrites the same or an updated total. Contrast the broken approach: `UPDATE SET count = count + delta` (not idempotent).
5. **Reconciliation:** nightly batch recompute from raw → compare with stream aggregates; alert on drift > threshold; overwrite with batch truth.

**Transactional alternative:** Kafka Streams `processing.guarantee=exactly_once_v2` — consume-process-produce atomically within Kafka via transactions; works when both input and output are Kafka topics (then a Kafka Connect sink to the DB is idempotent via upsert).

**Why no distributed 2PC with the OLAP DB:** most OLAP stores lack XA; rely on idempotent upserts.

### 7.2 Windowing, event time, late events, watermarks

- **Event time vs processing time:** a click made at 10:00:58 may arrive at 10:03 (mobile offline, network retries). Aggregating by arrival time shifts counts into the wrong minute and breaks billing alignment → **use event time** (timestamp assigned at click: server-side `server_ts` when the click logger receives it is robust; client timestamps are untrusted—use as secondary with sanity bounds).
- **Window types:** *tumbling* 1-minute windows (base grain); *hopping/sliding* windows for "last 5 minutes updated every minute" (computed by merging 5 one-minute pane aggregates — avoid re-aggregating raw events); *session windows* for conversion funnels (not needed here).
- **Watermark:** the engine's notion "no events with ts < W will arrive anymore (probably)". Watermark = `max_event_time_seen − allowed_out_of_orderness` (e.g. 10 s). A window `[10:00,10:01)` is **fired** when W ≥ 10:01. Heuristic: if some partitions are idle, watermark stalls → configure idle-partition timeouts.
- **Allowed lateness:** keep window state for an extra period (e.g. 15 min). Events arriving after the first firing but within lateness **update** and re-emit the window total (an *accumulating* refinement — the sink must upsert!). Events later than lateness go to a **side output** (late stream) → stored in raw lake → corrected by the **batch reconciliation**.
- **Trade-off:** larger watermark delay/lateness = more accurate but higher latency and state; smaller = fresher but more "late" corrections. Common compromise: fire quickly (watermark delay ≈ 5–15 s) for dashboards flagged `provisional`; allow 15 min lateness; batch finalises (e.g. after 3 hours / next day) → `final`.
- **Dataflow model** (Akidau et al.): *What* results are computed (aggregation), *Where* in event time (windows), *When* in processing time they are materialised (watermark/triggers), *How* refinements relate (discard/accumulate/retract) — a nice framework to name in the interview.
- **Clock sanity:** reject events with timestamps > now + 5 min (future) or older than e.g. 7 days.

### 7.3 Lambda vs Kappa (and which here)

| | **Lambda** | **Kappa** |
|---|---|---|
| Paths | Streaming (fast, approximate, provisional) + Batch (slow, exact, final); serving layer merges | Single streaming path; reprocess by replaying the log |
| Corrections | Batch overwrites stream results | Replay with new code version, then cut over |
| Complexity | Two codebases (risk of divergence) | One codebase; needs long-retention replayable log and idempotent sinks |
| Late data | Handled by batch re-computation | Handled by allowed lateness + replay |
| Costs | Batch compute plus stream compute | Replays are expensive; retention storage |
| Typical fit | **Billing** (needs auditable batch truth), fraud ML needing full-history features | Real-time analytics with tolerable approximations |

**Recommendation here:** *hybrid, Kappa-leaning*: one Flink codebase used in both modes (streaming for freshness; the same job run in **batch mode** over the lake for backfills/reconciliation — Flink/Beam unify batch and stream). Streaming results labelled `provisional`; a scheduled **reconciliation job** produces `final` numbers used for billing. This keeps one logic implementation while preserving a batch audit path. (Alex Xu's book recommends this "streaming + batch reconciliation" structure.)

**Replay mechanics:** Kafka retention (7–14 d) + raw Parquet lake; to fix a bug, deploy fixed job v2 reading from the lake/earliest offsets writing to a *new* table version; compare; atomically swap the view; backfill idempotently by upserting windows.

### 7.4 Fraud, invalid traffic (IVT), and dedupe at business level

Fraud directly steals money; advertisers dispute bills. Layers:
1. **Cheap inline filters (stream):** signature validation of ad URLs (prevents forged clicks), IP/ASN denylists (datacenter, known proxies/Tor), user-agent anomalies, **rate limits** per IP/device/user/ad (e.g. > N clicks/min on the same ad → flagged; [rate limiter](./03-rate-limiter.md)), click-to-impression join check (a click must correspond to a served impression within X minutes; **impression_id** signed), minimum dwell/time-to-click (< 200 ms is bot-like), geo/timezone mismatch.
2. **Stateful stream features:** per-entity counters in sliding windows (Count-Min Sketch/HyperLogLog for distinct users/IPs per ad — [probabilistic structures](../12-distributed-systems-advanced/04-probabilistic-data-structures.md)); click-through rate outlier detection per publisher/site (z-scores vs baseline).
3. **Batch ML (offline):** gradient-boosted/graph models over history (device farms, coordinated rings, click-injection on mobile install attribution), executed hourly/daily on the raw lake; produce **retroactive invalidations** (a list of click_ids or entity IDs) → corrections applied to aggregates and billing (credit memos).
4. **Policy:** classify events as `valid | invalid | suspicious`; keep invalid events in raw but **exclude from billing**; aggregates carry both `clicks_total` and `clicks_valid` so advertisers see filtered counts. Standards: MRC/IAB invalid traffic guidelines (GIVT/SIVT).
5. **Feedback loop:** fraud labels flow back to feature store and filters.
Dedupe vs fraud: dedupe collapses technical duplicates (same event twice); fraud filtering removes *distinct but illegitimate* clicks.

### 7.5 Hot ads, skew and the aggregation tree
- A viral ad (or a bot-attacked ad) can generate 20 % of clicks → one partition (key = ad_id) overloaded. Mitigation: **two-stage aggregation** — stage 1 pre-aggregates per partition/task with a random salt `ad_id#k` (local combiner, 1–10 s micro-window), stage 2 re-keys by `ad_id` and sums partial counts ([hot partitions](../05-databases/04-sharding-and-partitioning.md)). Window results remain exact (counts are associative).
- **Pre-aggregation at the edge** (click logger instance batches `(ad_id, minute)` counts every second) reduces Kafka volume 10–100× for hot ads, but raw events must still land in the lake for audit; count + sample.
- **Top-N:** each partition keeps a min-heap of top-k per window; periodic global merge; approximate counts (Count-Min) fine for display; exact top-N via the batch layer.
- **Partitioning for multi-dimension queries:** pre-aggregate select dimension combinations (cuboids) in the stream (e.g. `ad`, `ad×country`, `campaign`, `advertiser`), others served by the OLAP engine at query time from minute-grain data (Druid/Pinot rollups).

### 7.6 Serving layer choices
| Option | Pros | Cons | Fit |
|---|---|---|---|
| **ClickHouse / Druid / Pinot** (columnar OLAP with real-time ingestion) | Ad-hoc dims, fast scans/GROUP BY, rollups, sub-second | Operational complexity; updates (upserts) limited/eventual | ✅ primary for dashboards/API |
| **Cassandra/DynamoDB (KV)** | Predictable point reads, simple idempotent upserts | No ad-hoc group-bys; need precomputed cuboids | ✅ for fixed query patterns & scale |
| **Redis** | Top-N, recent windows | Memory cost | ✅ cache/top-N |
| **Postgres/MySQL** | Strong consistency | Not for 50 k increments/s; fine for billing ledger | billing only |
Late updates are expected; OLAP table design with `ReplacingMergeTree`/upsert on `(ad_id, minute, dims)` or **segment replacement** after reconciliation (Druid's batch re-index replaces a time chunk atomically).

## 8. Scaling, bottlenecks & failure modes

| Problem | Effect | Mitigation |
|---|---|---|
| **Duplicate clicks** | Overbilling | click_id dedupe with TTL; idempotent producers; upserts |
| **Late events** | Wrong minute counts | Event time + watermark + allowed lateness + batch reconciliation |
| **Hot ad partitions** | Lag | Local combiners, salted two-stage agg, more partitions |
| **Consumer lag / backlog** | Stale dashboards | Autoscale on lag, back pressure to click loggers is *not* allowed → Kafka buffers; shed enrichment first |
| **Flink job crash** | State loss | Checkpoints (every 30–60 s) to S3, exactly-once state restore, fast restart; HA JobManager |
| **Kafka broker/zone loss** | Ingest outage | RF=3 across AZs, `min.insync.replicas=2`, `acks=all`; click logger local disk buffer fallback |
| **Click logger overload / region failure** | Lost clicks (money!) | Stateless autoscaled edge, multi-region active-active with GeoDNS, client-side retries with same click_id (idempotent), local spill-to-disk |
| **Clock skew** | Wrong windows | Use server-side receipt time as event time; NTP; reject future timestamps |
| **Schema evolution** | Pipeline break | Schema registry (Avro/Protobuf), backward-compatible changes, DLQ |
| **Reprocessing storms** | Overload sinks | Rate-limit replays, separate cluster/ table version, idempotent upserts |
| **OLAP hot partitions / small segments** | Slow queries | Time + ad_id partitioning, compaction, rollups, tiered storage |
| **Data skew in queries** | Heavy advertiser dashboards | Per-tenant query limits, caching of recent minutes, pre-aggregated rollups |
| **Fraud attack burst** | Inflated billing | Early rate limits + retroactive invalidation; billing hold window (e.g. 24–72 h before invoicing) |
| **Regional aggregation** | Global totals lag | Region-local aggregation then merge counts (additive) — cross-region replication of aggregates via Kafka MirrorMaker |
| **Poison messages** | Stuck consumers | DLQ after N retries; schema validation |

**At 10× (500 k/s clicks; 10 B/day):** Kafka 256–512 partitions; Flink parallelism ×10 with RocksDB incremental checkpoints; edge pre-aggregation; OLAP cluster scaled with rollup-at-ingest; per-region aggregation. Bytes still modest; operational maturity (monitoring, replay, drift checks) matters more than raw scale.

## 9. Trade-offs & alternatives

| Decision | Choice | Alternative | Why |
|---|---|---|---|
| Time semantics | Event time + watermarks | Processing time | Correct minute attribution; handles lateness |
| Delivery | At-least-once + idempotent upserts + dedupe | True exactly-once via 2PC sinks | Simpler/robust; 2PC across OLAP unrealistic |
| Architecture | Streaming + batch reconciliation (Kappa-leaning) | Pure Lambda / pure Kappa | Audit trail for money with single logic |
| Stream engine | Flink | Spark Structured Streaming / Kafka Streams / Beam-Dataflow | Flink: event time, state, low latency; Kafka Streams: simpler when everything is Kafka |
| Serving store | ClickHouse/Druid/Pinot | Cassandra + precomputed cuboids | Ad-hoc slicing vs fixed patterns |
| Counting top-N | Heaps/CMS real-time + batch exact | Exact only | Latency/cost |
| Dedup state | Keyed state + TTL (exact) | Bloom filter (approx) | Money → exact; Bloom for pre-filter only |
| Lateness | 15 min + batch fix | Unlimited | Bound state |
| Edge pre-agg | Yes for hot keys | No | Reduces Kafka load, but keep raw for audit |
| Fraud | Inline + batch | Only batch | Block obvious abuse early; sophisticated rings offline |

## 10. Follow-up questions (with answers)

1. **How do you guarantee exactly-once counting?** Combine producer idempotence, a unique click_id with keyed dedupe state (TTL), Flink checkpoints (offsets+state atomically), and idempotent upserts of per-window totals in the sink; reconcile nightly against a batch recompute from raw events.
2. **How do you handle late events?** Windows are by event time; watermarks trigger on-time results; allowed lateness re-emits updated totals; beyond lateness, send to a side output/lake and let the reconciliation job correct the aggregates; label buckets `provisional`/`final`.
3. **What happens if the aggregator crashes mid-window?** Restore from last checkpoint (state + Kafka offsets) and reprocess from that offset; deterministic window totals + idempotent sink overwrite means no double counting.
4. **How would you do top-N most clicked ads in the last M minutes?** Per-partition counts → local top-k heap per window → merge heaps; for sliding windows combine 1-min panes; serve from Redis; approximate (CMS/Space-Saving) in real time, exact from batch. See [top-K](./30-top-k-trending.md).
5. **Lambda or Kappa?** Kappa-leaning hybrid: single streaming job for freshness plus the same logic in batch mode over the raw lake for backfills and billing-grade reconciliation. Pure Kappa risks audit/replay cost; pure Lambda doubles code.
6. **How do you detect click fraud?** Signed ad URLs, impression-click joins, rate limits per IP/device, bot/ASN lists, behavioural anomalies, CTR outliers, offline ML on full history; invalidate retroactively and adjust billing; keep raw for disputes.
7. **How do you deal with a hot ad?** Salted two-stage aggregation/local combiners, more partitions, edge pre-aggregation; query side caches the last minutes.
8. **How do you change the aggregation logic or fix a bug and backfill?** Deploy job v2 in parallel, replay from lake/Kafka into a new table version using idempotent window upserts, compare to v1, swap via a view; never mutate raw data.
9. **How do you size the dedupe state?** `unique_clicks_per_TTL × bytes_per_key` ≈ 1 B/day × 16 B = 16 GB per 24 h; use RocksDB-backed keyed state with TTL cleanup; Bloom filter pre-check (≈ 1.8 GB at 0.1 % FPR) to avoid disk lookups.
10. **How do you make sure no clicks are lost?** Click logger acks only after Kafka `acks=all` with `min.insync.replicas=2`; local on-disk spool if Kafka unreachable; client retries with the same ID; end-to-end counters (count at logger vs count in lake vs count in aggregates) with alerts on divergence.
11. **Why not just increment a counter in Redis/SQL per click?** At-least-once retries double count; hot rows; no event-time/late-event semantics; no replay/audit. Use the log as truth and compute aggregates deterministically from it.
12. **How do you support queries by arbitrary dimensions (country, device, placement)?** Minute-grain rollups with dimensions in a columnar OLAP store (ClickHouse/Druid/Pinot) with `GROUP BY` at query time; precompute heavy cuboids; low-cardinality dimension encoding.
13. **How do you serve billing vs dashboards differently?** Dashboards read provisional streaming aggregates (seconds-minutes latency); billing reads reconciled batch results after a hold window (e.g. 24–72 h) so fraud filtering and late data are complete, stored in a transactional ledger.
14. **How do you secure the click endpoint?** HMAC-signed parameters with expiry, per-IP rate limits, bot detection, TLS, no open redirects (whitelist advertiser URLs) to avoid phishing abuse.

## 11. Level calibration

| Level | Expectations |
|---|---|
| **Mid** | Client → API → Kafka → consumer → DB with per-ad counters; basic dashboards; mentions batching; recognises duplicates may occur. May propose SQL increments (should be nudged toward stream processing and idempotency). |
| **Senior** | Kafka + Flink/Spark streaming, event-time windows, watermarks, late data handling, dedupe via IDs, idempotent sinks, OLAP serving store, Lambda vs Kappa trade-offs, hot-key mitigation, reconciliation, capacity numbers, basic fraud filters. |
| **Staff** | Rigorous exactly-once reasoning end-to-end (producer → state → sink), reconciliation and audit strategy for billing, replay/backfill operations and versioned outputs, fraud/IVT architecture and retroactive credits, multi-region aggregation and disaster recovery, data governance/privacy (PII, GDPR deletion), operational observability (end-to-end count checks, lag SLOs), cost optimisation (pre-aggregation, tiered storage). |

## 12. Pitfalls / red flags

- 🔴 `UPDATE count = count + 1` per event in SQL/Redis as the aggregation strategy.
- 🔴 Using processing time for windows; ignoring late and out-of-order events.
- 🔴 Claiming "exactly-once" without explaining dedupe keys, idempotent sinks, and checkpoint/transaction mechanics.
- 🔴 No raw-event retention → no audit, replay, or correction ability.
- 🔴 Blocking the click redirect on downstream processing.
- 🔴 No fraud/IVT consideration for a money-related system.
- 🔴 Ignoring hot keys; single-partition bottlenecks.
- 🔴 Two divergent codebases (Lambda) with no reconciliation plan.
- ⚠️ Over-engineering for bytes (volumes are modest); under-engineering correctness.
- ⚠️ Trusting client timestamps and IDs without validation.

## 13. Roadmap concepts used (cross-links) & sources

**In this repo**
- [Kafka & event streaming](../07-asynchronism/05-kafka-and-event-streaming.md) · [Message queues](../07-asynchronism/01-message-queues.md) · [Idempotent operations](../07-asynchronism/04-idempotent-operations.md) · [Back pressure](../07-asynchronism/03-back-pressure.md) · [Pub/sub](../07-asynchronism/06-publish-subscribe.md)
- [Time, clocks & ordering](../12-distributed-systems-advanced/03-time-clocks-and-ordering.md) · [Probabilistic data structures (HLL, CMS, Bloom)](../12-distributed-systems-advanced/04-probabilistic-data-structures.md) · [ID generation](../12-distributed-systems-advanced/05-distributed-locking-and-id-generation.md) · [Saga/2PC](../12-distributed-systems-advanced/02-distributed-transactions-saga-2pc.md) · [CDC & outbox](../12-distributed-systems-advanced/06-gossip-quorum-crdt-and-cdc.md)
- [Sharding](../05-databases/04-sharding-and-partitioning.md) · [NoSQL types (columnar/time-series)](../05-databases/02-nosql-types.md) · [SQL vs NoSQL](../05-databases/01-sql-vs-nosql.md) · [Data management patterns (materialized view, CQRS, event sourcing)](../10-cloud-design-patterns/02-data-management-patterns.md)
- [Security & usage monitoring](../09-monitoring/02-security-and-usage-monitoring.md) · [Instrumentation & alerts](../09-monitoring/03-instrumentation-visualization-alerts.md)
- Related cases: [Top-K trending](./30-top-k-trending.md) · [Metrics system](./26-metrics-logging-monitoring-system.md) · [Rate limiter](./03-rate-limiter.md) · [Distributed message queue](./23-distributed-message-queue-kafka.md) · [Unique ID generator](./06-unique-id-generator.md) · [Payment system](./20-payment-system.md) · [URL shortener (redirect tracking)](./01-url-shortener.md)
- LLD: [Pub/sub system](../../LLD/06-lld-problems/17-pub-sub-system.md) · [Rate limiter](../../LLD/06-lld-problems/18-rate-limiter.md)

**External sources**
- Akidau et al. — [The Dataflow Model (VLDB 2015)](https://research.google/pubs/the-dataflow-model-a-practical-approach-to-balancing-correctness-latency-and-cost-in-massive-scale-unbounded-out-of-order-data-processing/) · Akidau — [Streaming 101](https://www.oreilly.com/radar/the-world-beyond-batch-streaming-101/) and [Streaming 102](https://www.oreilly.com/radar/the-world-beyond-batch-streaming-102/)
- Apache Flink — [Event time & watermarks](https://nightlies.apache.org/flink/flink-docs-stable/docs/concepts/time/) · [Fault tolerance via checkpoints / exactly-once](https://nightlies.apache.org/flink/flink-docs-stable/docs/learn-flink/fault_tolerance/) · [Two-phase commit sink (blog)](https://flink.apache.org/2018/02/28/an-overview-of-end-to-end-exactly-once-processing-in-apache-flink-with-apache-kafka-too/)
- Confluent — [Exactly-once semantics in Apache Kafka](https://www.confluent.io/blog/exactly-once-semantics-are-possible-heres-how-apache-kafka-does-it/)
- Jay Kreps — [Questioning the Lambda Architecture](https://www.oreilly.com/radar/questioning-the-lambda-architecture/) · Nathan Marz — *Big Data* (Lambda architecture)
- Apache Druid — [druid.apache.org/docs](https://druid.apache.org/docs/latest/design/) · ClickHouse — [AggregatingMergeTree](https://clickhouse.com/docs/en/engines/table-engines/mergetree-family/aggregatingmergetree) · Apache Pinot — [docs.pinot.apache.org](https://docs.pinot.apache.org/)
- Kleppmann — *Designing Data-Intensive Applications*, ch. 11 (Stream Processing)
- Alex Xu & Sahn Lam — *System Design Interview Vol. 2*, "Ad Click Event Aggregation" · [ByteByteGo system-design-101](https://github.com/ByteByteGoHq/system-design-101) · [system-design-primer](https://github.com/donnemartin/system-design-primer)
