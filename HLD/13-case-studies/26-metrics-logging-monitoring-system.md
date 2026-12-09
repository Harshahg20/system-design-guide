# Design a Metrics, Logging & Monitoring System

> **Difficulty:** Hard · **Frequently reported at / Likely at:** Likely at: Datadog, Amazon (CloudWatch), Google (Monarch/Borgmon-style), Uber, Meta; implied by "design a metrics/observability platform" in ByteByteGo and Grokking-style lists · **Time budget:** 45 min
> **Roadmap topics exercised:** [Instrumentation, Visualization & Alerts](../09-monitoring/03-instrumentation-visualization-alerts.md), [Health/Availability/Performance Monitoring](../09-monitoring/01-health-availability-performance-monitoring.md), [Kafka & event streaming](../07-asynchronism/05-kafka-and-event-streaming.md), [Sharding](../05-databases/04-sharding-and-partitioning.md), [NoSQL types (time-series, wide-column)](../05-databases/02-nosql-types.md), [Back pressure](../07-asynchronism/03-back-pressure.md), [Probabilistic data structures](../12-distributed-systems-advanced/04-probabilistic-data-structures.md)

---

## 1. Problem statement & clarifying questions

Design an internal platform (think Prometheus + Grafana + Loki + Alertmanager, or Datadog / Amazon CloudWatch) that collects **metrics** and **logs** from a large fleet of servers and services, stores them, lets engineers query and visualise them, and **alerts** when something is wrong.

Questions worth asking (and the assumption I will state out loud):

| Area | Question | Assumption |
|---|---|---|
| Scope | Metrics only, or logs and traces too? | Metrics are the core; logs are a second pipeline. Traces mentioned but out of scope. |
| Scale | How many hosts / services / metrics? | 100k hosts, ~500 metric series per host, plus app-level custom metrics → ~100 M active series. |
| Resolution | Scrape / emit interval? | 10 s default resolution. |
| Retention | How long do we keep data? | Raw 15 days, 1-min rollups 90 days, 1-hour rollups 2 years. |
| Query | Dashboards, ad-hoc, or both? | Both. Dashboards dominate (auto-refresh every 10–60 s). |
| Alerts | Rule-based thresholds only, or anomaly detection? | Rule-based with multi-window burn rates; ML anomaly detection is a stretch goal. |
| Push vs. pull | Do we control the clients? | Yes, we ship an agent/SDK; support both pull (scrape) and push. |
| Tenancy | Single company or multi-tenant SaaS? | Internal, multi-team (soft multi-tenancy with quotas). |
| Consistency | Is losing a few data points OK? | Yes — monitoring prefers **availability over completeness**. |

## 2. Requirements

**Functional (in scope)**
- Ingest metrics (counter, gauge, histogram) with labels/tags from hosts, containers and apps.
- Ingest logs (structured JSON and plain text) and make them searchable.
- Query API: time-range queries, aggregation across labels (`sum by (service)`), percentiles, rate-of-change.
- Dashboards (read-heavy) and alert rules with notification routing (PagerDuty, Slack, email).
- Downsampling and retention policies.

**Out of scope:** distributed tracing storage (mention OpenTelemetry/Jaeger), billing, RUM (real-user monitoring), ML anomaly detection (mention).

**Non-functional**
| Property | Target |
|---|---|
| Write throughput | ~10 M data points/s sustained, 3× burst |
| Ingest availability | 99.99% — the monitoring system must be **more available than what it monitors** |
| Query latency | p95 < 1 s for dashboards over ≤ 1 h; < 5 s for 7-day queries |
| Alert latency | < 1 min from event to page |
| Freshness | Data queryable < 15 s after emission |
| Durability | Best effort for raw points (loss of seconds acceptable); alert rules and dashboards are durable config |
| Consistency | Eventual; no cross-series transactions |

> 💡 The monitoring paradox: if your monitoring depends on the same infra it monitors, it dies exactly when you need it. Mention **independent failure domains** and a tiny "meta-monitoring" system early.

## 3. Capacity estimation

**Series and points**
- Active series: 100 k hosts × 500 = 50 M, + app/custom series 50 M → **100 M active series**.
- Resolution 10 s → 6 points/min/series → **100 M / 10 = 10 M points/s** (this is the headline write rate).
- Peak 3× → ~30 M points/s (deploys, restarts, and label churn cause spikes).

**Raw size per point**
- Naïve: 8 B timestamp + 8 B value + series ID (8 B) = 24 B.
- Time-series compression (Gorilla-style delta-of-delta timestamps + XOR floats) gets **~1.3–2 B/point**. Use 1.5 B.

**Storage**
- Raw per day: 10 M pts/s × 86 400 s = 8.64 × 10¹¹ points/day × 1.5 B ≈ **1.3 TB/day**.
- 15 days raw: ≈ **19.5 TB** (× replication 3 ≈ **58 TB**).
- 1-min rollups: 100 M series × 1440 pts/day × (we store min, max, sum, count = 4 values ≈ 6 B) ≈ 864 GB/day; 90 days ≈ 78 TB (× 3 = 233 TB). In practice many series are sparse, so drop 3–5×; plan ~50 TB.
- 1-hour rollups: 24 pts/day × 4 values × 100 M × 1.5 B ≈ 14 GB/day; 2 years ≈ 10 TB.

**Network**
- Wire format (protobuf, snappy-compressed, batched) ≈ 6–10 B/pt → 10 M × 8 B = **80 MB/s ≈ 640 Mbit/s** average ingest, ~2 Gbit/s peak. Fine for a fleet of ingestion nodes.

**Logs (second pipeline)**
- Assume 100 k hosts × 50 lines/s × 200 B = **1 GB/s ≈ 86 TB/day raw**. With gzip/zstd ~8× → ~11 TB/day. Retain 7 days hot (~77 TB), 30–90 days in object storage. Logs dwarf metrics in bytes, so logs need **sampling, level filtering and retention tiers** more urgently.

**Query load**
- 10 k engineers, 2 k dashboards open at peak, each with ~12 panels refreshing every 30 s → 2 000 × 12 / 30 = **800 queries/s** from dashboards, + alert rules: 100 k rules evaluated each 30 s = **3.3 k queries/s** (alerts dominate!). Cache and batch alert evaluation.

**Index size (cardinality)**
- Inverted index series-to-postings: ~100 M series × ~80 B/series (labels interned) = 8 GB… but label *churn* (new pod name per deploy) multiplies it. A fleet with 10 % daily churn produces 10 M new series/day; index must handle **cardinality explosions** (see §7.4).

## 4. API design

### 4.1 Ingestion (write)

```http
POST /api/v1/write            # push (Prometheus remote-write-like)
Content-Type: application/x-protobuf
Content-Encoding: snappy
X-Tenant-ID: payments-team
Authorization: Bearer <token>

WriteRequest {
  timeseries: [{
    labels: [{name:"__name__", value:"http_requests_total"},
             {name:"service", value:"checkout"},
             {name:"host",    value:"ip-10-0-3-17"},
             {name:"status",  value:"500"}],
    samples: [{timestamp_ms: 1764362400000, value: 18234.0}, ...]
  }, ...]
}
-> 204 No Content            # accepted into the write-ahead buffer
-> 429 Too Many Requests     # tenant over quota; Retry-After header
-> 400 (cardinality limit exceeded / out-of-order beyond window)
```

Pull model: the collector scrapes `GET http://host:9100/metrics` (OpenMetrics text) every 10 s using targets from **service discovery** (Kubernetes API, Consul).

### 4.2 Logs

```http
POST /api/v1/logs/push
{ "stream": {"service":"checkout","env":"prod","host":"..."},
  "entries": [["1764362400123456789", "{\"level\":\"ERROR\",\"msg\":\"timeout\",\"trace_id\":\"ab12\"}"]] }
```

### 4.3 Query

```http
GET /api/v1/query_range?query=sum(rate(http_requests_total{service="checkout",status=~"5.."}[5m])) by (region)
                       &start=1764358800&end=1764362400&step=15
-> { "status":"success", "data":{"resultType":"matrix","result":[{"metric":{"region":"us-east"},"values":[[ts,"12.3"],...]}]} }

GET /api/v1/logs/query?query={service="checkout"} |= "timeout" | json | level="ERROR"&limit=500&start=..&end=..
```

### 4.4 Alert rules (config API, stored durably)

```yaml
- alert: HighErrorBudgetBurn
  expr: |
    (sum(rate(http_requests_total{status=~"5.."}[5m])) / sum(rate(http_requests_total[5m]))) > (14.4 * 0.001)
    and
    (sum(rate(http_requests_total{status=~"5.."}[1h])) / sum(rate(http_requests_total[1h]))) > (14.4 * 0.001)
  for: 2m
  labels: {severity: page, team: payments}
  annotations: {runbook: "https://runbooks/checkout-5xx"}
```

Auth: per-tenant tokens (mTLS between agents and gateway), per-tenant quotas (series count, samples/s, query concurrency). Pagination for logs by `(timestamp, offset)` cursor.

## 5. Data model

### 5.1 Metric data point

A **series** = unique `(metric name, sorted label set)`. Series ID = 64-bit hash of the canonical label set (collision-checked) mapped to a compact integer.

```
Series:   series_id -> {metric_name, labels{k:v}}                (index)
Samples:  (series_id, timestamp, value)  — append-only, per-series ordered
Postings: label_name=value  ->  sorted list of series_ids         (inverted index)
```

**Query example:** `{service="checkout", status="500"}` = intersect the postings lists of `service=checkout` and `status=500` (sorted-list merge, bitmaps, or roaring bitmaps), then fetch each series' chunks for the time range.

### 5.2 Why not SQL / vanilla NoSQL?

| Option | Verdict |
|---|---|
| Relational (Postgres) | Row-per-point is 24+ B overhead, B-tree write amplification; fine at ~10 k pts/s, not 10 M. TimescaleDB narrows the gap via chunking + compression but still a vertical-scaling story at this volume. |
| Cassandra / wide-column | Good horizontally; partition by `(series_id, time-bucket)`. Used by early OpenTSDB/Netflix Atlas-era systems; high operational cost and weak compression compared to purpose-built TSDBs. |
| **Purpose-built TSDB** (Prometheus TSDB, VictoriaMetrics, M3DB, Gorilla/Monarch lineage) | ✅ Chosen: append-only, columnar-ish chunks per series, delta-of-delta + XOR compression, in-memory head block, immutable blocks on disk/object store. |
| Elasticsearch / OpenSearch for logs | ✅ Common for logs (full-text inverted index) but expensive. Loki-style "index only labels, grep the chunks" is cheaper. |

### 5.3 Partitioning

- **Partition key:** `hash(series_id)` modulo shards (a **series always lands on one shard**, so rate/derivative calculations are local). Time dimension is partitioned by **blocks** (2 h head → compacted into larger blocks).
- Use **consistent hashing** ([sharding](../05-databases/04-sharding-and-partitioning.md)) with replication factor 3 and a quorum of 2 for writes.
- Index sharded the same way; the query layer fans out and merges.

### 5.4 Logs

```
Chunk:  stream_id (hash of labels) + time window -> compressed block of lines
Index:  labels -> stream_ids                       (small: labels only)
        optional: token/bloom-filter index per chunk for needle-in-haystack
```

### 5.5 Config store (rules, dashboards, tenants, routing)
Relational (Postgres) — low volume, relational integrity, transactional; versioned in Git ("config as code").

## 6. High-level architecture

```mermaid
flowchart LR
    subgraph Fleet["Fleet (100k hosts)"]
        A1["App + SDK (StatsD / OTel)"]
        A2["Node agent / exporter"]
        A3["Log shipper (Fluent Bit / Vector)"]
    end
    subgraph Collect["Collection tier"]
        SD["Service Discovery"]
        COL["Collectors / Scrapers (sharded)"]
        GW["Ingest Gateway (auth, quotas, validation)"]
    end
    K[("Kafka: metrics topics, partitioned by series hash")]
    KL[("Kafka: logs topics")]
    subgraph Store["Storage tier"]
        ING["TSDB Ingesters (head block + WAL)"]
        OBJ[("Object store: immutable blocks")]
        LOGI["Log ingesters / indexers"]
        LOGS[("Log chunks in object store + label index")]
    end
    COMP["Compactor + Downsampler"]
    subgraph Query["Query tier"]
        QF["Query Frontend (split, cache, queue)"]
        QE["Query Engines (fan-out, merge)"]
        RC[("Result cache (Redis/Memcached)")]
    end
    subgraph Alert["Alerting"]
        RE["Rule Evaluator (sharded)"]
        AM["Alert Manager (dedupe, group, silence, route)"]
    end
    UI["Dashboards (Grafana-like)"]
    NOTIF["PagerDuty / Slack / Email"]
    CFG[("Config DB: rules, dashboards, tenants")]

    A1 --> GW
    A2 --> COL
    SD --> COL
    COL --> GW
    A3 --> GW
    GW --> K
    GW --> KL
    K --> ING
    KL --> LOGI
    ING --> OBJ
    LOGI --> LOGS
    OBJ --> COMP --> OBJ
    UI --> QF --> QE
    QF --- RC
    QE --> ING
    QE --> OBJ
    QE --> LOGS
    RE --> QE
    RE --> AM --> NOTIF
    CFG --> RE
    CFG --> UI
```

### 6.1 Write path (metrics)
1. Agent/SDK **batches** points (e.g. 1 s or 1 000 points), compresses and sends to the nearest **ingest gateway** (L7 behind an [LB](../04-load-balancing-and-app-layer/01-load-balancers.md)).
2. Gateway authenticates the tenant, enforces quotas (token bucket per tenant — see [rate limiter](./03-rate-limiter.md)), validates labels, and publishes to **Kafka** partitioned by `hash(series_id)`. Kafka is the **shock absorber** between a bursty fleet and the storage tier ([back pressure](../07-asynchronism/03-back-pressure.md)).
3. **Ingesters** consume partitions, append to a **WAL** for crash recovery, and keep the latest 2 h in an in-memory **head block**.
4. Every 2 h the head is flushed as an immutable, compressed **block** (index + chunks) to object storage. Compactor merges small blocks into larger ones (2 h → 12 h → 24 h) and creates downsampled copies.

### 6.2 Read path
1. Dashboard sends `query_range` to **query frontend**: it splits long ranges into day-aligned sub-queries, checks the **result cache** (immutable past intervals cache extremely well), and queues per-tenant for fairness.
2. Query engines resolve label matchers via the index, fan out to ingesters (recent) and object-store blocks (historical), stream-aggregate partial results and merge.
3. The engine picks the **resolution** automatically: range ≤ 6 h → raw; ≤ 7 d → 1 min; larger → 1 h (step-aware).

### 6.3 Alert path
Rule evaluator (sharded by rule-group hash, with leader election per shard or a replicated pair) runs queries on the interval, tracks `pending → firing → resolved` state, and sends firing alerts to the **alert manager**, which **deduplicates, groups, silences, inhibits and routes**.

## 7. Deep dives

### 7.1 Time-series database internals

**Why TSDBs are different from general DBs:** writes are append-only and recent, reads are range scans over one series, deletes happen by time (drop whole blocks), and values change slowly — all exploitable.

**Storage layout (Prometheus-TSDB/Gorilla style)**
```
        ┌──────── head (RAM, last ~2h) ───────┐   ┌── persisted blocks (disk/S3) ──┐
 write →│ WAL ➜ per-series open chunk (≈120 pts)│ → │ block: index | chunks/ | meta   │
        └──────────────────────────────────────┘   └────────────────────────────────┘
```
- **Chunk** = ~120 points of one series compressed together.
- **Timestamp compression (delta-of-delta):** with fixed 10 s interval, the second-order delta is 0 for ~96 % of points → encoded in **1 bit**.
- **Value compression (XOR):** XOR with previous value; for slowly changing floats the XOR has many leading/trailing zeros → store only the meaningful bits. Facebook's Gorilla paper reports ~**1.37 B/point** average (12× vs. 16 B raw).
- **Out-of-order samples:** accept within a small window (e.g. 10 min) via a separate out-of-order head, otherwise reject.
- **Index:** label → postings list of series IDs; label values interned in a symbol table; postings stored delta-encoded or as roaring bitmaps.
- **Deletion/retention:** drop whole expired blocks — O(1), no tombstones, no compaction of dead rows (a huge win over B-trees/LSM row stores).

**Sharding and replication.** Ingest ring (consistent hash of series). Replicas get the same writes (RF 3); an ingester that dies replays its WAL or is replaced and recovers its recent data from peers. Queries merge replicas and **deduplicate** by (series, timestamp).

**Alternative: LSM stores.** M3DB, Cassandra-based stores and InfluxDB (TSM engine, an LSM variant) all use write-optimised layouts; the key is a time-aware compaction strategy (TWCS in Cassandra) so old data is never rewritten.

### 7.2 Ingestion pipeline: pull vs push, agents, and back pressure

| Aspect | Pull (Prometheus) | Push (StatsD, OTLP, CloudWatch agent) |
|---|---|---|
| Health signal | Failed scrape = target down (`up` metric) for free | Silence is ambiguous: dead host or no traffic? |
| Control | Server controls interval and load | Clients may flood |
| Short-lived jobs | Need a push-gateway | Natural |
| Firewall/NAT | Needs reachability to targets | Easy egress-only |
| Scale | Scrapers sharded by target hash | Gateways behind LB |

**Recommended hybrid:** pull for long-lived infra targets (with discovery), push for batch jobs, serverless and edge/mobile. Both land in the same gateway/Kafka.

**Making ingestion not fall over**
- **Local agent buffering** (disk-backed, bounded) so a gateway outage doesn't lose data; drop oldest on overflow (freshness > completeness).
- **Pre-aggregation at the agent/StatsD tier:** 1 000 req/s counter increments become one point per 10 s. This is the largest write-volume saver. Histograms are aggregated by *merging bucket counts*, **never by averaging percentiles**.
- **Per-tenant limits:** max active series, max samples/s, max label cardinality; reject with 429 and surface the offending metric.
- **Kafka partitioning** by series hash means one ingester owns a series → no cross-node contention for the head block.
- **Load shedding priority:** drop debug-level metrics/logs first; never drop the signals alert rules depend on (tier "critical" tenants).
- **Idempotency:** a retry of the same `(series, ts, value)` is idempotent — duplicate samples with identical timestamp are dropped on append ([idempotent ops](../07-asynchronism/04-idempotent-operations.md)).

### 7.3 Downsampling and retention

Raw 10 s data for 2 years would cost ~14 TB × 48 ≈ **700 TB**; nobody needs 10 s precision from last March. Downsample:

| Tier | Resolution | Retention | Stored aggregates |
|---|---|---|---|
| Raw | 10 s | 15 d | value |
| Rollup 1 | 1 min | 90 d | min, max, sum, count (→ avg = sum/count) |
| Rollup 2 | 1 h | 2 y | min, max, sum, count |

**Why store sum+count (not avg):** averages can't be re-aggregated across time windows or series; `sum` and `count` can. For counters store the *last value* and compute `rate` from deltas (handling resets). For **histograms** keep per-bucket counts so percentiles can be recomputed after aggregation (t-digest/DDSketch are alternatives that bound relative error and merge well).

**Mechanics:** the compactor reads closed blocks, writes downsampled blocks; the query engine chooses the tier from `step` so a 30-day graph with 1-hour step reads ~720 points/series rather than 259 200. Retention = delete blocks older than policy (cheap).

**Gotcha:** downsampling is lossy — spikes shorter than the window can vanish; hence keep **max** in rollups so "peak CPU" alarms still work on historic data.

### 7.4 Alerting: from rules to a human, without alert fatigue

```mermaid
sequenceDiagram
    participant RE as Rule Evaluator
    participant QE as Query Engine
    participant AM as Alert Manager
    participant PD as PagerDuty / Slack
    loop every 30s
        RE->>QE: evaluate expr
        QE-->>RE: result vector
        RE->>RE: state: inactive -> pending -> firing (after 'for')
    end
    RE->>AM: POST alerts (labels, annotations)
    AM->>AM: dedupe by label set, group by (alertname, team), inhibit, silence
    AM->>PD: one grouped notification (wait 30s, repeat every 4h)
    Note over AM,PD: Resolved notification when RE stops sending
```

Key design points:
- **State lives with the evaluator** (pending timers). Run evaluators as HA pairs that both evaluate; the alert manager **dedupes**. Alert managers gossip among themselves (Prometheus Alertmanager uses a gossip mesh) so notifications are sent once even with duplicates.
- **`for:` clause** suppresses flaps; **hysteresis** (different fire/resolve thresholds) prevents oscillation.
- **Symptom-based, SLO-driven alerts:** page on *user-visible* symptoms using **multi-window multi-burn-rate** (e.g. 14.4× over 1 h **and** 5 min → page; 6× over 6 h → page; 1× over 3 d → ticket). See Google's SRE Workbook chapter. Cause-based alerts (CPU > 80 %) go to dashboards or tickets.
- **Grouping & inhibition:** one rack failure shouldn't send 400 pages — group by `cluster`, and inhibit "service down" when "datacenter down" is firing.
- **Alert evaluation load** (3.3 k qps in our estimate) is cheap *only if* rules are batched by shared selectors and results hit recent in-memory data; evaluate against ingesters (not cold blocks).
- **Dead-man's switch:** an always-firing "Watchdog" alert to an *external* service; absence of heartbeat pages you that the monitoring system itself is dead (meta-monitoring).
- **Missing data** (`absent()`, `up == 0`) must be a first-class alert condition.

### 7.5 (Bonus) High-cardinality: the silent killer
A label like `user_id` or `request_id` multiplies series: 1 M users × 50 metrics = 50 M series. Cost scales with **active series**, not points. Defences: label allow-lists at the agent, cardinality limits per metric & tenant, "top-N cardinality" dashboards, and move per-request data to **logs/traces**. This is the most common real-world failure.

### 7.6 Logs pipeline in brief
Shipper (Fluent Bit/Vector) → Kafka → parser/enricher (JSON parse, PII scrub, add `trace_id`) → either **Elasticsearch-style full inverted index** (fast arbitrary search, ~1.5–3× storage overhead) or **Loki/ClickHouse-style label index + compressed chunks** (cheap, slower grep). Tiering: 3–7 d hot on SSD, then Parquet/zstd in object storage queried by Athena/Trino-like engines. Link logs ↔ metrics ↔ traces via shared labels and `trace_id` ([observability pillars](../09-monitoring/03-instrumentation-visualization-alerts.md)).

## 8. Scaling, bottlenecks & failure modes

| Problem | Symptom | Mitigation |
|---|---|---|
| **Cardinality explosion** | Ingesters OOM; index blows up | Per-tenant series limits, drop labels, relabeling rules, shard-by-metric-name for hot metrics |
| **Thundering herd after outage** | All agents flush buffered data simultaneously | Jittered retry with exponential backoff; gateway 429 with `Retry-After`; Kafka absorbs |
| **Hot shard** (one huge metric) | One ingester saturated | Shuffle-sharding per tenant; split series by `hash(series_id)` not `hash(metric_name)` |
| **Expensive queries** (`sum` over 10 M series, 1 y range) | Query nodes OOM, dashboard times out | Query limits (max series, max samples), query frontend splitting + caching, use recording rules (pre-computed) for heavy dashboards |
| **Dashboard stampede** | 500 users open same dashboard at incident start | Result cache with single-flight request coalescing ([stampede](../06-caching/03-eviction-and-invalidation.md)) |
| **Ingester crash** | Lose last ≤ 2 h of head | WAL replay + RF=3 replicas; Kafka offsets let a new ingester replay |
| **Regional failure** | Region's telemetry gone | Per-region full stack + a global read layer (federation); alerts evaluated in-region AND a global meta-monitor outside |
| **Clock skew** | Out-of-order/rejected samples | Use agent-side timestamps with NTP; server rejects far-future; allow small OOO window |
| **Alert storm** | Pager flood | Grouping, inhibition, rate-limited notifications, severity routing |
| **Monitoring dependent on prod** | Dies with prod | Separate cluster/account/region, minimal dependencies (no dependence on the DB it monitors), static fallback paths |

**What breaks first at 10×** (1 B series, 100 M pts/s): (1) index memory/cardinality, (2) compaction bandwidth to object store, (3) query fan-out latency — fix by **hierarchical aggregation** (regional pre-aggregation tier), recording rules, and sharding tenants into independent "cells".

## 9. Trade-offs & alternatives

| Decision | Option A | Option B | Our pick |
|---|---|---|---|
| Collection | Pull | Push | Hybrid; pull for infra |
| Buffer | Direct to TSDB | Kafka between | Kafka (burst absorption, replay) — costs ~100–500 ms latency |
| Storage engine | Build on Cassandra/HBase | Purpose-built TSDB | Purpose-built; 5–10× better compression |
| Long-term store | Keep everything local | Object store blocks (Thanos/Mimir/Cortex model) | Object store — cheap, decoupled compute |
| Percentiles | Pre-computed per host, averaged (❌ wrong) | Histogram buckets / DDSketch merged | Mergeable histograms |
| Logs index | Full inverted index (ES) | Label-only + grep (Loki) | Depends on query patterns; label-only for cost |
| Alert eval | Inside query layer | Dedicated evaluator tier | Dedicated, sharded |
| Consistency | Strong | Eventual | Eventual; prefer availability ([CAP](../02-cap-consistency-availability/01-cap-theorem.md)) |
| Vendor | Build | Buy (Datadog, CloudWatch) | At ≤ 10 M series buy; at 100 M+ build/OSS-self-host often cheaper |

## 10. Follow-up questions (with answers)

1. **How do you compute p99 latency across 1 000 hosts?** Never average per-host p99s. Each host exports a histogram (fixed buckets or a mergeable sketch such as DDSketch/t-digest); sum bucket counts across hosts, then interpolate the quantile. Bucket boundaries must be consistent; error is bounded by bucket width.
2. **Pull vs push — which and why?** Pull gives free liveness (`up==0`), server-controlled load, and easy debugging by curling `/metrics`; push is required for ephemeral jobs and across NAT. Hybrid in practice.
3. **A team accidentally adds `user_id` as a label. What happens, and how do you stop it?** Series count jumps by orders of magnitude, OOMing ingesters. Enforce per-tenant active-series limits at the gateway, reject/relabel offending metric with a clear error, and show cardinality dashboards. Move per-user detail to logs/traces.
4. **How do you keep alerts from firing twice if two evaluators run?** Both send to the alert manager cluster, which dedupes on the label-set fingerprint and uses gossip to ensure one notification; evaluators are stateless apart from `for:` timers which converge quickly.
5. **How do you alert on a service that stops reporting entirely?** `absent(metric)` or `up == 0` rules, plus a heartbeat/dead-man's-switch for the pipeline. Without this, silence looks like "healthy".
6. **How would you make dashboards fast over 30 days?** Step-aware downsampled tiers, query-frontend splitting by day + caching immutable ranges, recording rules for heavy aggregations, limit points per panel (≈ pixel width).
7. **Counter resets (process restart) — how does `rate()` stay correct?** On a decrease, treat as a reset: add the post-reset value to the accumulated delta. Window-edge extrapolation handles partial intervals. Downsampled counters keep the last value so resets remain detectable.
8. **What if Kafka is down?** Gateways fall back to buffering to local disk with bounded size, agents buffer locally; ingest degrades but doesn't drop for minutes. Alerts evaluate on the last stored data — the evaluator must flag "stale data".
9. **How do you do multi-tenancy fairly?** Per-tenant quotas (series, samples/s, query concurrency, query cost), shuffle-sharding so a noisy tenant touches only a subset of nodes, per-tenant weighted fair queue in the query frontend.
10. **How is retention enforced cheaply?** Immutable time-partitioned blocks: delete the block files/objects. No per-row deletes or compaction churn.
11. **How do you handle clock skew and late data?** Timestamp at the agent; allow an out-of-order window (e.g. 10 min) on ingest; compaction folds OOO data; alerts use `for` windows tolerant of small lag. Reject points too far in the future.
12. **How would you monitor the monitoring system?** A small independent stack (different region/account) scraping the main stack's own metrics and the watchdog heartbeat; synthetic probes writing a canary metric and reading it back to measure end-to-end freshness.
13. **Why Kafka rather than writing straight into the ingesters?** Burst absorption, replayability for ingester recovery, decoupling producers from storage deploys; cost is extra latency and operational complexity — for small systems skip it.

## 11. Level calibration

| Level | What they should deliver |
|---|---|
| **Mid (L4/SDE II)** | Agents → collector → time-series store → dashboards + alert evaluator. Knows time-series data is append-only and time-partitioned; picks a TSDB or Cassandra with a sensible key; mentions downsampling and retention. Misses cardinality and percentile aggregation. |
| **Senior (L5)** | Quantifies 10 M pts/s and compression; Kafka buffering and back pressure; push vs pull trade-offs; histogram merging; dedupe in alerting; separates query frontend/caching; identifies cardinality explosion unprompted. |
| **Staff (L6+)** | Independent failure domain and meta-monitoring; multi-tenant cell architecture with shuffle sharding; SLO-burn-rate alerting philosophy; cost modelling (series count as the billing unit, hot/cold tiers); migration/adoption strategy (OpenTelemetry standardisation, naming conventions); build-vs-buy with numbers. |

## 12. Pitfalls / red flags

- 🔴 Storing each data point as a row in MySQL/Postgres at this scale without justification.
- 🔴 Averaging percentiles (or storing only avg in downsampled data).
- 🔴 Ignoring cardinality; treating "number of points" as the only scaling dimension.
- 🔴 Monitoring that shares fate with production (same cluster/DB/region).
- 🔴 Alerting on causes (CPU 80 %) rather than symptoms; no grouping/dedupe → alert fatigue.
- 🔴 Strong consistency / distributed transactions for metrics — wasteful.
- 🔴 No plan for missing data / dead agents.
- 🔴 Forgetting that the query side (dashboards + alert rules) can be heavier than ingestion.
- ⚠️ Unlimited log retention and full indexing of every field.

## 13. Roadmap concepts used (cross-links) & sources

**In this repo**
- [Instrumentation, visualization & alerts](../09-monitoring/03-instrumentation-visualization-alerts.md) · [Health/availability/performance monitoring](../09-monitoring/01-health-availability-performance-monitoring.md) · [Security & usage monitoring](../09-monitoring/02-security-and-usage-monitoring.md)
- [Kafka & event streaming](../07-asynchronism/05-kafka-and-event-streaming.md) · [Back pressure](../07-asynchronism/03-back-pressure.md) · [Message queues](../07-asynchronism/01-message-queues.md)
- [NoSQL types](../05-databases/02-nosql-types.md) · [Sharding](../05-databases/04-sharding-and-partitioning.md) · [Replication](../05-databases/03-replication.md)
- [Probabilistic data structures (HyperLogLog, Count-Min)](../12-distributed-systems-advanced/04-probabilistic-data-structures.md) · [Availability in numbers](../02-cap-consistency-availability/05-availability-in-numbers.md)
- Related cases: [Rate limiter](./03-rate-limiter.md) · [Distributed message queue](./23-distributed-message-queue-kafka.md) · [Top-K trending](./30-top-k-trending.md) · [Ad click aggregation](./36-ad-click-aggregation.md) · [Search engine](./27-search-engine.md)
- LLD: [Logging framework](../../LLD/06-lld-problems/05-logging-framework.md) · [Pub/sub system](../../LLD/06-lld-problems/17-pub-sub-system.md)

**External sources**
- Facebook Gorilla paper — [Gorilla: A Fast, Scalable, In-Memory Time Series Database (VLDB 2015)](https://www.vldb.org/pvldb/vol8/p1816-teller.pdf)
- Google SRE Workbook — [Alerting on SLOs](https://sre.google/workbook/alerting-on-slos/) and SRE Book — [Monitoring Distributed Systems](https://sre.google/sre-book/monitoring-distributed-systems/)
- Prometheus — [Storage](https://prometheus.io/docs/prometheus/latest/storage/) and [Alertmanager](https://prometheus.io/docs/alerting/latest/alertmanager/)
- Grafana Labs — [Mimir architecture](https://grafana.com/docs/mimir/latest/references/architecture/) and [Loki architecture](https://grafana.com/docs/loki/latest/get-started/overview/)
- Thanos — [thanos.io](https://thanos.io/)
- Uber — [M3: Uber's open source, large-scale metrics platform](https://www.uber.com/blog/m3/)
- Google — [Monarch: Google's Planet-Scale In-Memory Time Series Database (VLDB 2020)](https://research.google/pubs/monarch-googles-planet-scale-in-memory-time-series-database/)
- OpenTelemetry — [opentelemetry.io/docs](https://opentelemetry.io/docs/)
- ByteByteGo — [system-design-101](https://github.com/ByteByteGoHq/system-design-101) · [system-design-primer](https://github.com/donnemartin/system-design-primer)
