# Instrumentation, Visualization & Alerts

> **Roadmap node(s):** Instrumentation · Visualization & Alerts · **Level:** Intermediate–Advanced · **Read time:** ~35 min
> **Prerequisites:** [Health, Availability & Performance Monitoring](01-health-availability-performance-monitoring.md), [Security & Usage Monitoring](02-security-and-usage-monitoring.md), [Availability in Numbers](../02-cap-consistency-availability/05-availability-in-numbers.md)

## 1. TL;DR

- **Instrumentation** = adding code/agents so the system emits telemetry. The three classic signals — **logs** (what happened, discrete events), **metrics** (numeric time series, cheap aggregates), **traces** (the path and timing of one request across services) — answer different questions; you need all three, **correlated by trace/request ID**.
- Instrument with **standards**: **OpenTelemetry** (API/SDK/Collector, OTLP) for traces/metrics/logs; Prometheus exposition format for metrics; **structured (JSON) logs** with correlation IDs; **W3C `traceparent`** for context propagation.
- Instrument the right things: **RED** per service/endpoint, **USE** per resource, **golden signals**, plus **business metrics** and **dependency calls**. Keep **label cardinality bounded**; use **histograms** for latency.
- **Visualization**: dashboards are for *understanding* — organise as overview → service → dependency/resource; each panel answers a question; show SLO/error budget and deploy markers. Don't build a wall of 80 graphs.
- **Alerting**: page **only** for **urgent, actionable, user-impacting symptoms**; derive them from **SLIs/SLOs**. Use **multi-window, multi-burn-rate** alerts on the **error budget** (e.g. 14.4× over 1 h & 5 m, 6× over 6 h & 30 m), tickets for slow burns, and everything else on dashboards.
- Fight **alert fatigue**: fewer, better alerts; grouping/dedup/inhibition; runbook for every page; review noisy alerts weekly; healthy on-call (≈ ≤2 actionable pages per shift is a commonly cited target from the Google SRE book).
- **SLI** (measurement) → **SLO** (target) → **error budget** (allowed unreliability) → **policy** (what you do when it's spent). SLAs are the contractual (looser) cousin.

## 2. Why this matters in interviews

This is where "how would you monitor it?" is answered precisely. Interviewers probe: *logs vs metrics vs traces; how do you debug a latency spike across 12 microservices; what's an SLO; what alerts would you create and why; how do you avoid alert fatigue; what are burn-rate alerts; how do you instrument without high cost or cardinality blow-ups.* It is central to the [metrics/logging/monitoring case study](../13-case-studies/26-metrics-logging-monitoring-system.md) and a differentiator between mid-level (lists tools) and senior/staff (SLO-driven, symptom-based alerting, error budget policy, operational maturity). It also ties to [resiliency patterns](../11-reliability-resiliency-security/02-resiliency-patterns.md) and [microservices](../04-load-balancing-and-app-layer/04-microservices-and-service-discovery.md) (distributed tracing is mandatory there).

## 3. Core concepts (from first principles)

### 3.1 Monitoring vs observability

- **Monitoring**: predefined checks/dashboards for **known-unknowns** ("is p99 > 300 ms?").
- **Observability**: the property that you can understand **internal state from external outputs**, answering **unknown-unknowns** ("why is checkout slow *only for iOS users in region eu-west on version 5.2*?") — requires **rich, high-cardinality, correlated** telemetry and the ability to slice/dice it.

### 3.2 The three signals (plus profiles/events)

| | **Logs** | **Metrics** | **Traces** |
|---|---|---|---|
| What | Timestamped event records (text/JSON) | Numeric measurements aggregated over time | A request's journey as a tree of timed **spans** |
| Best for | Details, errors, audit, forensic "what exactly happened?" | Trends, alerting, dashboards, SLOs, capacity | Latency breakdown, dependency maps, cross-service causality |
| Cost | High volume (GB/day); expensive to index | Cheap per series (bytes/sample); cost scales with **cardinality** | Medium–high; manage with **sampling** |
| Cardinality | Unlimited fields | **Must be bounded** (labels) | High (per request) |
| Query | Search/filter (Loki, Elasticsearch, Splunk, CloudWatch Logs) | PromQL/aggregations (Prometheus, Mimir, Datadog, CloudWatch) | Trace search/waterfall (Jaeger, Tempo, Zipkin, X-Ray, Honeycomb) |
| Weakness | Hard to aggregate; noisy; costly | Loses individual-request detail | Sampling may drop the interesting one; instrumentation effort |
| Typical question | "What error did user 42 get?" | "Is the error rate above SLO?" | "Which service added the 800 ms?" |

**Debug workflow ("metrics → traces → logs"):** an **alert** (metric/SLO) tells you *that* something is wrong and *how bad*; a **trace** shows *where* time/errors are; **logs** (filtered by `trace_id`) show *why*; **profiles** (continuous profiling, flame graphs) show *which code*. **Exemplars** link a histogram bucket sample to a trace ID so you jump from a p99 spike to a concrete slow trace.

### 3.3 What to instrument

| Layer | Signals |
|---|---|
| **Service (RED)** | `requests_total{route,method,status}`, `request_duration_seconds` histogram, in-flight requests |
| **Resources (USE)** | CPU/mem/disk/net, thread-pool and connection-pool utilisation + **queue wait**, GC pause, FD count |
| **Dependencies (client side)** | Outbound call count/latency/errors per dependency, retries, circuit-breaker state, timeouts |
| **Queues/streams** | Depth, **age of oldest message**, consumer lag, DLQ count, redeliveries ([message queues](../07-asynchronism/01-message-queues.md)) |
| **Data stores** | Query latency, slow queries, locks, replication lag, cache hit ratio/evictions |
| **Business** | Orders/min, payment success rate, signups, "stream starts per second" — the ultimate symptom metric |
| **Deploy/Change** | Release markers, feature-flag flips, config changes (most incidents correlate with changes) |
| **Security/usage** | See [security & usage monitoring](02-security-and-usage-monitoring.md) |

### 3.4 Metric types (Prometheus vocabulary)

| Type | Meaning | Example | Query pattern |
|---|---|---|---|
| **Counter** | Monotonic, only increases (resets on restart) | `http_requests_total` | `rate()` / `increase()` — never graph raw |
| **Gauge** | Goes up and down | `queue_depth`, `memory_bytes` | Use directly / `avg_over_time` |
| **Histogram** | Counts in buckets + sum + count | `request_duration_seconds_bucket` | `histogram_quantile()` after `sum by (le)`; aggregatable |
| **Summary** | Client-side quantiles | `rpc_duration_seconds{quantile="0.99"}` | Not aggregatable across instances — avoid for SLOs |

**Cardinality rule:** number of series = product of distinct label values. `route` (50) × `status` (6) × `method` (4) = 1,200 — fine. Adding `user_id` (10M) = catastrophe. Use bounded labels (route *templates*, not raw URLs); put per-user/per-request detail in logs/traces/OLAP stores. Typical Prometheus guidance: aim for < ~100k–1M active series per server; watch `prometheus_tsdb_head_series`.

**Naming & units:** `snake_case`, base units (`_seconds`, `_bytes`), `_total` suffix for counters, one metric name = one meaning, consistent labels across services.

### 3.5 Structured logging

- **JSON, one event per line**, stable keys: `timestamp` (UTC ISO-8601), `level`, `service`, `version`, `env`, `msg`, `trace_id`, `span_id`, `request_id`, `user_id` (hashed/pseudonymous if needed), `route`, `status`, `duration_ms`, `error.kind/stack`.
- **Levels:** ERROR = needs attention; WARN = unusual but handled; INFO = business-significant events; DEBUG = off in prod or sampled. Don't log in tight loops.
- **Correlation:** inject `trace_id` into every log line (OTel log bridge/MDC/contextvars) so logs link to traces.
- **Never log secrets/PII** ([02](02-security-and-usage-monitoring.md)); scrub at the collector.
- **Cost control:** sample noisy INFO, drop health-check logs, tier retention (7–30 days hot, archive cold), use **log-derived metrics** sparingly.

### 3.6 Distributed tracing

- A **trace** = tree of **spans** (operation name, start, duration, attributes, status, parent span ID). Sharing a **trace ID** across processes requires **context propagation**: HTTP header **`traceparent: 00-<trace-id 32 hex>-<parent-span-id 16 hex>-<flags>`** (W3C Trace Context), `baggage` for key-values; in queues, put context in message headers (so async hops stay linked; [Kafka headers](../07-asynchronism/05-kafka-and-event-streaming.md)).
- **Instrumentation:** *auto-instrumentation* (agents/libraries for HTTP, gRPC, DB, queues) + *manual spans* around business operations; add attributes like `order.id` (careful with PII/cardinality).
- **Sampling** (cost control):

| Strategy | How | Pros | Cons |
|---|---|---|---|
| **Head-based** | Decide at trace start (e.g. 1%) | Cheap, simple | May miss rare errors/slow traces |
| **Tail-based** | Collector buffers the full trace, then keeps errors/slow/p99 + a baseline sample | Keeps the interesting traces | Needs buffering memory, all spans of a trace routed to same collector |
| **Always-on for errors**, adaptive rate per service | Hybrid | Good balance | Config complexity |

- **Service maps / dependency graphs** from traces expose unexpected calls, N+1 patterns ([performance anti-patterns](../08-performance-antipatterns/01-data-and-io-antipatterns.md)), and critical paths.

### 3.7 OpenTelemetry (OTel)

Vendor-neutral CNCF standard: **API** (what code calls), **SDK** (sampling, processors, exporters), **Collector** (receive → process → export; run as agent/sidecar/gateway), **OTLP** wire protocol, **semantic conventions** (standard attribute names like `http.request.method`, `db.system`). Avoids lock-in: instrument once, export to Prometheus/Grafana/Tempo/Loki, Datadog, New Relic, Honeycomb, Jaeger, etc.

```mermaid
flowchart LR
    subgraph App["Service (instrumented with OTel SDK + auto-instrumentation)"]
      S1["traces"]
      S2["metrics"]
      S3["logs (trace_id injected)"]
    end
    App -- "OTLP" --> C["OTel Collector (batch, memory_limiter, attributes, tail_sampling)"]
    C --> T[("Traces: Tempo / Jaeger")]
    C --> M[("Metrics: Prometheus / Mimir")]
    C --> L[("Logs: Loki / Elasticsearch")]
    T --> G["Grafana (dashboards, explore, alerts)"]
    M --> G
    L --> G
    M --> AM["Alertmanager"] --> ONC["PagerDuty / Opsgenie / Slack"]
```

### 3.8 Visualization

**Principles:**
- **Audience & purpose first:** executive/SLO overview, on-call triage, service deep dive, capacity. Different dashboards, not one mega-dashboard.
- **Hierarchy (top-down):** *Overview* (golden signals + SLO/burn for all key user journeys) → *Service* (RED per endpoint, dependencies, resources, deploy markers) → *Resource/Dependency* (USE: pools, DB, queues). Make "next click" obvious (links with variables).
- **Each panel answers one question** and has units, thresholds/SLO lines, and a short description. Order panels left-to-right by causality: *traffic → errors → latency → saturation*.
- **Choose charts properly:** time series for rates/latency (log-scale for latency distributions), **heatmaps** for latency histograms (reveal bimodality hidden by percentiles), stat/gauge for current SLO and budget remaining, tables for top-N (tenants, endpoints), service maps for topology.
- **Show percentiles p50/p95/p99 together**, error ratio (not count), saturation next to throughput.
- **Annotate events:** deploys, feature flags, incidents, autoscaling.
- **Dashboards-as-code** (Grafana JSON/Jsonnet/Terraform, Grafonnet) in git, reviewed; templated by `$service`, `$env`, `$region`.
- **Avoid:** averages-only, 100-panel walls, stacked area charts of percentiles, colour without meaning, dashboards nobody owns, graphs with no unit.

**Useful dashboard set:** (1) *Service health overview* (SLO status, error budget remaining, burn rate, golden signals per service); (2) *Service detail* (RED + dependencies + resource saturation); (3) *Dependency/infra* (DB, cache, queues); (4) *Release/Change* (deploys vs error rate); (5) *Cost/usage* ([02](02-security-and-usage-monitoring.md)); (6) *On-call "first look"* dashboard linked from every page.

### 3.9 SLI, SLO, SLA and error budgets

- **SLI (Service Level Indicator):** a measured proportion — **`good events ÷ valid events`** — of something users care about. Typical SLIs: *availability* (non-5xx), *latency* (requests < 300 ms), *freshness* (data < 5 min old), *correctness* (valid results), *throughput/coverage* (jobs completed), *durability*.
- **SLO (Objective):** target for an SLI over a **window**: e.g. "99.9% of requests succeed (non-5xx) over a rolling 30 days". Chosen from **user needs and cost**, *not* 100% (infinite cost; users can't perceive beyond their own connectivity). Use a few SLOs per **critical user journey**.
- **SLA (Agreement):** contractual commitment with penalties (credits); looser than the internal SLO (e.g. SLA 99.9%, SLO 99.95%).
- **Error budget** = `1 − SLO`: allowed unreliability in the window. 99.9%/30d ⇒ **0.1%** ⇒ **43.2 minutes** of total outage or 1,000 failed requests per million.
- **Error budget policy** (agreed with product): *budget healthy → ship features faster, take risk; burning fast → freeze risky releases, prioritise reliability work; exhausted → stop launches until recovered, postmortem.* It converts reliability into a shared, measurable engineering/business trade-off.
- **Compositional reality:** dependencies multiply (see [availability in numbers](../02-cap-consistency-availability/05-availability-in-numbers.md)); you can't promise 99.99% on top of a 99.9% dependency without redundancy/fallbacks.

Example SLO document (concise):

```yaml
service: checkout-api
journey: "Place order"
slis:
  availability: "sum(rate(http_requests_total{route='/checkout',status!~'5..'}[W])) / sum(rate(http_requests_total{route='/checkout'}[W]))"
  latency:      "sum(rate(http_request_duration_seconds_bucket{route='/checkout',le='0.3'}[W])) / sum(rate(http_request_duration_seconds_count{route='/checkout'}[W]))"
slos:
  - { sli: availability, objective: 99.9, window: 30d }
  - { sli: latency,      objective: 99.0, window: 30d }   # 99% of requests < 300 ms
exclusions: [synthetic-load-tests, 4xx-client-errors]
error_budget_policy: "docs/error-budget-policy.md"
owners: [team-checkout]
```

### 3.10 Alerting philosophy

**A page must be:** *urgent* (needs a human now), *actionable* (a human can do something), *real* (symptom affecting users or about to), *novel* (not a duplicate of an alert already firing). Everything else is a **ticket**, **dashboard** or **log**.

| Principle | Detail |
|---|---|
| **Alert on symptoms, not causes** | "Checkout error ratio > SLO burn" beats "CPU 85%" or "pod restarted". Cause alerts live on dashboards (for diagnosis) unless they *predict* imminent user pain (disk full in 4 h, cert expires in 7 d) → ticket/low-urgency |
| **SLO-based** | Alert when you're burning the **error budget** too fast, not on arbitrary thresholds |
| **Actionable + runbook** | Every page links to a runbook: what it means, impact, dashboards, first checks, mitigations, escalation, owner |
| **Severity tiers** | **Page** (wake someone: customer-facing outage/fast burn) · **Ticket** (business hours: slow burn, capacity forecast, cert expiry) · **Notify/FYI** (chat/dashboard) |
| **Grouping, dedup, inhibition, silencing** | 50 pods failing = one alert; when "region down" fires, suppress downstream "service X down" alerts; silence during planned work with expiry |
| **`for:` durations** | Avoid pages on 1-minute blips; but long `for:` slows detection — use burn-rate windows instead |
| **Alert on absence** | `absent()`/dead-man's switch for "no data" and "job didn't run" |
| **Ownership & routing** | Route by service/team label; clear escalation policy (primary → secondary → manager) |
| **Review & prune** | Weekly review of pages: *was it actionable? false positive? could automation fix it?* Delete or downgrade the rest |

#### Multi-window, multi-burn-rate alerts (from the Google SRE Workbook)

**Burn rate** = (observed error ratio) ÷ (error budget ratio). Burn 1 ⇒ you'll use exactly the whole budget by the end of the window; burn 14.4 ⇒ the 30-day budget would last only 2 days (50 h).

Why not a simple threshold ("error rate > 1% for 5 min")? Too sensitive to blips (noise, pages that consume negligible budget) and too slow/insensitive to slow leaks (0.5% for days eats the whole budget without ever crossing 1%).

Recommended starting point for a **99.9% / 30-day** SLO (budget 0.1%):

| Severity | Long window | Short window | Burn rate | Budget consumed if sustained | Time to exhaust budget |
|---|---|---|---|---|---|
| **Page** (fast burn) | 1 h | 5 min | **14.4** | 2% in 1 h | ~50 h |
| **Page** (medium burn) | 6 h | 30 min | **6** | 5% in 6 h | 5 days |
| **Ticket** (slow burn) | 3 d | 6 h | **1** | 10% in 3 d | 30 days |

- Alert fires only when **both** windows exceed the threshold: the **long window** proves it's significant (budget actually spent), the **short window** proves it's *still happening* (fast reset after the incident ends).
- Error ratio threshold = `burn × (1 − SLO)`: for 99.9%, burn 14.4 ⇒ **1.44%** errors (over both windows).
- Math check: burn × window ÷ SLO-window = budget consumed. 14.4 × 1 h ÷ 720 h = 2% ✓; 6 × 6 ÷ 720 = 5% ✓; 1 × 72 ÷ 720 = 10% ✓.
- Tune for your SLO/traffic: for **low-traffic** services, a few failures give huge ratios — add minimum-request guards or use longer windows/synthetic traffic.

#### Alert fatigue — causes and cures

| Cause | Cure |
|---|---|
| Alerts on causes (CPU, memory, single pod) | Alert on SLO burn; keep cause metrics on dashboards |
| Flapping thresholds | Hysteresis, `for:`, multi-window rules |
| Duplicates (50 alerts per incident) | Group by service/cluster; inhibit downstream alerts |
| No owner / no runbook | Mandatory `owner` + `runbook` labels; reject alerts in review without them |
| Too sensitive for a non-critical service | Lower severity; business-hours only |
| Never-reviewed legacy alerts | Quarterly alert audit; delete alerts never acted on; track "% pages actionable" |
| Pages for things automation can fix | Auto-remediate (restart, scale, failover) and alert only if automation fails |
| Hero culture / single on-call | Rotations, follow-the-sun, secondary on-call, caps on pages/shift, post-incident reviews |

Google SRE's guidance: **at most ~2 incidents/events per on-call shift** is sustainable, so each can be investigated properly and followed by a postmortem; more means the system or alerting needs fixing.

#### Runbooks and on-call

A good runbook (linked from the alert): **Title/alert name · Meaning & user impact · Severity · Dashboard links · Quick diagnosis steps (commands/queries) · Known causes & mitigations (rollback, scale, failover, feature-flag off, shed load) · Escalation contacts · Verification (how to know it's fixed) · Post-incident tasks.** Keep them short, tested in game days, versioned in git, and updated after each incident. Mature teams automate steps (runbook automation / ChatOps).

**Incident lifecycle:** detect (alert) → triage/declare severity → incident commander + comms → mitigate first (rollback, shed, failover), root-cause later → resolve → **blameless postmortem** with action items → feed back into alerts/SLOs. Track **MTTD, MTTA, MTTR, incident count by cause, budget burn**.

**Monitor the monitoring:** a **dead-man's switch** (always-firing alert whose *absence* pages you, e.g. Watchdog → external heartbeat service), an independent minimal monitoring path, and alerts on scrape failures/ingest lag/rule evaluation errors.

## 4. How it works

### 4.1 End-to-end observability pipeline

```mermaid
flowchart TB
    subgraph Producers
      A1["Service A (OTel SDK)"]
      A2["Service B (OTel SDK)"]
      A3["Infra exporters (node, cAdvisor, kube-state)"]
      A4["Blackbox probes"]
    end
    A1 -->|"OTLP traces/metrics/logs"| COL["OTel Collector (agent + gateway)"]
    A2 --> COL
    A3 -->|"scrape /metrics"| PROM["Prometheus (HA pair) + recording rules"]
    A4 --> PROM
    COL -->|"remote_write"| PROM
    COL --> TRC[("Tempo/Jaeger")]
    COL --> LOG[("Loki/Elasticsearch")]
    PROM --> LTS[("Long-term store: Thanos/Mimir")]
    PROM -->|"alert rules"| AM["Alertmanager (group, route, inhibit, silence)"]
    AM --> PD["PagerDuty/Opsgenie"]
    AM --> SL["Slack / tickets"]
    LTS --> GRAF["Grafana dashboards + Explore"]
    TRC --> GRAF
    LOG --> GRAF
```

### 4.2 From alert to root cause (the debug loop)

```mermaid
sequenceDiagram
    participant AM as Alertmanager
    participant OC as On-call engineer
    participant G as Grafana (metrics)
    participant T as Tracing (Tempo)
    participant L as Logs (Loki)
    participant D as Deploy system
    AM->>OC: PAGE: checkout fast burn (14.4x) + runbook link
    OC->>G: SLO dashboard: errors 6%, p99 up, only route=/pay, only region=eu
    OC->>D: recent changes? payments-svc v5.2 deployed 12 min ago
    OC->>G: click exemplar on p99 spike -> trace_id
    OC->>T: trace shows payments-svc -> fraud-svc span 4.8 s timeout
    OC->>L: logs where trace_id=... => "fraud model timeout, pool exhausted"
    OC->>D: rollback payments-svc to v5.1 (mitigate first)
    G-->>OC: burn rate falls below threshold in 5 min
    OC->>AM: resolve, open postmortem + action items
```

### 4.3 Alert routing (Alertmanager)

```mermaid
flowchart LR
    R["Prometheus alert (labels: severity, team, service)"] --> AM["Alertmanager"]
    AM -->|"group_by [alertname, service]"| G["Grouped notification"]
    G -->|"severity=page, team=checkout"| P["PagerDuty (checkout on-call)"]
    G -->|"severity=ticket"| J["Jira / ticket webhook"]
    G -->|"severity=info"| S["Slack #checkout-alerts"]
    I["Inhibit: if RegionDown firing, mute ServiceDown in region"] -.-> AM
```

## 5. Real-world examples

- **Google** — SRE book/workbook: golden signals, SLOs/error budgets, symptom-based alerting, multiwindow burn rates; internal Borgmon → open-source Prometheus; **Dapper** (2010) is the origin of distributed tracing.
- **Twitter** → **Zipkin**, **Uber** → **Jaeger** (CNCF), **Netflix** → **Atlas** and **Mantis**, **LinkedIn** → *Inviscid/ThirdEye* anomaly detection; **Honeycomb** popularised "observability" with high-cardinality event data and BubbleUp.
- **Grafana Labs** stack (Loki/Grafana/Tempo/Mimir) and **OpenTelemetry** (merger of OpenTracing + OpenCensus) are the open standard; **Datadog/New Relic/Dynatrace** are commercial platforms.
- **GitHub, Slack, Stripe** have published postmortems where lack of the right alerts/dashboards or noisy alerting lengthened incidents; **PagerDuty** and **Atlassian** publish incident-management handbooks.
- **Shopify/Spotify** run SLO programs with error-budget-based prioritisation; **Google's SLO-based alerting** examples are widely replicated (Sloth, Pyrra, OpenSLO generate rules from SLO specs).

## 6. Hands-on example

### 6.1 Runnable: multi-window multi-burn-rate alerting vs a naive threshold

A simulation of **6 days** of per-minute traffic (1,000 req/min, SLO 99.9% over 30 days) with three events: **A** a 30-minute outage at 5% errors (burn 50×), **B** a 20-hour slow leak at 0.8% errors (burn 8×; the real danger — it eats 22% of the monthly budget), and **C** a 3-minute blip at 2% errors (burn 20× but costs just 0.1% of the budget). Run `python3 burn_rate_demo.py`.

```python
import random

SLO = 0.999
BUDGET = 1 - SLO                                  # 0.1% of requests may fail per 30-day window


def make_series(minutes=8640, per_min=1000, seed=3, shift=4320):
    """Per-minute (total, errors). Baseline 0.05% errors plus three events (shifted so a 3-day window is full)."""
    rng = random.Random(seed)
    total = [per_min] * minutes
    err_rate = [0.0005] * minutes
    for t in range(shift + 600, shift + 630):     # A: 30-min outage-ish: 5% errors   (burn 50x)
        err_rate[t] = 0.05
    for t in range(shift + 1500, shift + 2700):   # B: 20-hour slow leak: 0.8% errors (burn 8x)
        err_rate[t] = 0.008
    for t in range(shift + 3500, shift + 3503):   # C: 3-minute blip: 2% errors       (burn 20x, tiny budget cost)
        err_rate[t] = 0.02
    errors = []
    for t in range(minutes):                      # binomial noise via normal approximation
        n, p = total[t], err_rate[t]
        errors.append(max(0, round(n * p + (n * p * (1 - p)) ** 0.5 * rng.gauss(0, 1))))
    return total, errors


class Windows:
    def __init__(self, total, errors):
        self.pt, self.pe = [0], [0]
        for a, b in zip(total, errors):
            self.pt.append(self.pt[-1] + a)
            self.pe.append(self.pe[-1] + b)

    def err_rate(self, end, window):             # error ratio over (end-window, end]
        lo = max(0, end - window)
        t = self.pt[end] - self.pt[lo]
        return (self.pe[end] - self.pe[lo]) / t if t else 0.0

    def burn(self, end, window):                 # burn rate = error ratio / error budget
        return self.err_rate(end, window) / BUDGET


def episodes(flags):
    out, start = [], None
    for t, f in enumerate(flags):
        if f and start is None:
            start = t
        if not f and start is not None:
            out.append((start, t - start))
            start = None
    if start is not None:
        out.append((start, len(flags) - start))
    return out


def evaluate(total, errors):
    w = Windows(total, errors)
    n = len(total)
    return {
        "naive: 5-min error rate > 1%":
            [w.err_rate(t + 1, 5) > 0.01 for t in range(n)],
        "PAGE fast burn: 14.4x over 1h AND 5m":
            [w.burn(t + 1, 60) > 14.4 and w.burn(t + 1, 5) > 14.4 for t in range(n)],
        "PAGE slow burn: 6x over 6h AND 30m":
            [w.burn(t + 1, 360) > 6 and w.burn(t + 1, 30) > 6 for t in range(n)],
        "TICKET: 1x over 3d AND 6h":
            [w.burn(t + 1, 4320) > 1 and w.burn(t + 1, 360) > 1 for t in range(n)],
    }


if __name__ == "__main__":
    total, errors = make_series()
    rules = evaluate(total, errors)
    shift = 4320
    spans = {"A (30 min, 5% errors, burn 50x)": (shift + 600, shift + 1400),
             "B (20 h, 0.8% errors, burn 8x)": (shift + 1500, shift + 3400),
             "C (3-min blip, 2% errors)": (shift + 3500, shift + 3800)}
    starts = {"A": shift + 600, "B": shift + 1500, "C": shift + 3500}
    month_requests = 1000 * 60 * 24 * 30
    cost = {"A": 1000 * 30 * 0.05, "B": 1000 * 1200 * 0.008, "C": 1000 * 3 * 0.02}
    for k, v in cost.items():
        print(f"event {k}: consumes {v / (BUDGET * month_requests):.1%} of the 30-day error budget")
    print()
    for name, flags in rules.items():
        eps = episodes(flags)
        print(f"{name}\n  total firing episodes: {len(eps)}")
        for label, (lo, hi) in spans.items():
            first = next((t for t in range(lo, hi) if flags[t]), None)
            start = starts[label[0]]
            print(f"  {label:<34s} first fires at +{first - start} min" if first is not None
                  else f"  {label:<34s} never fires")
```

Output from a real run:

```text
event A: consumes 3.5% of the 30-day error budget
event B: consumes 22.2% of the 30-day error budget
event C: consumes 0.1% of the 30-day error budget

naive: 5-min error rate > 1%
  total firing episodes: 29
  A (30 min, 5% errors, burn 50x)    first fires at +1 min
  B (20 h, 0.8% errors, burn 8x)     first fires at +62 min
  C (3-min blip, 2% errors)          first fires at +2 min
PAGE fast burn: 14.4x over 1h AND 5m
  total firing episodes: 1
  A (30 min, 5% errors, burn 50x)    first fires at +16 min
  B (20 h, 0.8% errors, burn 8x)     never fires
  C (3-min blip, 2% errors)          never fires
PAGE slow burn: 6x over 6h AND 30m
  total firing episodes: 1
  A (30 min, 5% errors, burn 50x)    never fires
  B (20 h, 0.8% errors, burn 8x)     first fires at +262 min
  C (3-min blip, 2% errors)          never fires
TICKET: 1x over 3d AND 6h
  total firing episodes: 1
  A (30 min, 5% errors, burn 50x)    never fires
  B (20 h, 0.8% errors, burn 8x)     first fires at +47 min
  C (3-min blip, 2% errors)          never fires
```

**Reading it:** the naive rule produces **29 separate firing episodes** (flapping around 1% during the leak, and a page for the 0.1%-of-budget blip C) — classic alert fatigue. The **fast-burn** rule pages once, on the real outage A (after the long window proves it's significant: ~16 min — the price of precision; shrinking windows trades speed for noise). The **medium-burn** rule catches the slow leak B after ~4.4 h, when it has consumed ~5% of the budget, instead of letting it silently eat 22%. The blip C never pages. The **ticket** rule fires for the slow leak as soon as B pushes the 3-day average over 1× (its +47 min also reflects event A's earlier burn still sitting inside the 3-day window). (Synthetic data; window and threshold tuning is workload-specific.)

### 6.2 Runnable: a mini metrics registry (Prometheus text format), structured logs and trace-context propagation

Run `python3 instrumentation_demo.py` (standard library only). It shows how **RED** metrics, **JSON logs with `trace_id`** and a **W3C `traceparent`** fit together — the real libraries (`prometheus_client`, OpenTelemetry) do the same thing with more features.

```python
import json
import random
import re
import time
import uuid
from contextvars import ContextVar


# ---------- 1) Minimal metrics registry that emits Prometheus text exposition format ----------
class Registry:
    def __init__(self):
        self.counters, self.gauges, self.hists = {}, {}, {}

    @staticmethod
    def _key(name, labels):
        return name, tuple(sorted(labels.items()))

    def inc(self, name, labels, v=1):
        k = self._key(name, labels)
        self.counters[k] = self.counters.get(k, 0) + v

    def set(self, name, labels, v):
        self.gauges[self._key(name, labels)] = v

    def observe(self, name, labels, v, buckets=(0.05, 0.1, 0.25, 0.5, 1, 2.5)):
        k = self._key(name, labels)
        h = self.hists.setdefault(k, {"buckets": {b: 0 for b in buckets}, "sum": 0.0, "count": 0})
        for b in buckets:
            if v <= b:
                h["buckets"][b] += 1                      # cumulative: counts observations <= b
        h["sum"] += v
        h["count"] += 1

    @staticmethod
    def _fmt(labels):
        return "{" + ",".join(f'{k}="{v}"' for k, v in labels) + "}" if labels else ""

    def expose(self):
        lines = []
        for (name, labels), v in sorted(self.counters.items()):
            lines.append(f"{name}{self._fmt(labels)} {v}")
        for (name, labels), v in sorted(self.gauges.items()):
            lines.append(f"{name}{self._fmt(labels)} {v}")
        for (name, labels), h in sorted(self.hists.items()):
            for b, c in h["buckets"].items():
                lines.append(f'{name}_bucket{self._fmt(labels + (("le", b),))} {c}')
            lines.append(f'{name}_bucket{self._fmt(labels + (("le", "+Inf"),))} {h["count"]}')
            lines.append(f"{name}_sum{self._fmt(labels)} {h['sum']:.3f}")
            lines.append(f"{name}_count{self._fmt(labels)} {h['count']}")
        return "\n".join(lines)


METRICS = Registry()


# ---------- 2) Structured logs + trace context propagation (W3C traceparent) ----------
TRACE = ContextVar("trace", default=None)


def new_traceparent():
    return f"00-{uuid.uuid4().hex}-{uuid.uuid4().hex[:16]}-01"


def log(level, msg, **fields):
    t = TRACE.get() or {}
    print(json.dumps({"level": level, "msg": msg, "trace_id": t.get("trace_id"), "span_id": t.get("span_id"),
                      **fields}, sort_keys=True))


def handle_request(route, headers, rng):
    """A 'service' that extracts or creates the trace context, logs, and records RED metrics."""
    tp = headers.get("traceparent") or new_traceparent()
    _, trace_id, parent_span, _ = tp.split("-")
    TRACE.set({"trace_id": trace_id, "span_id": uuid.uuid4().hex[:16], "parent": parent_span})
    start = time.perf_counter()
    status = "200"
    try:
        if rng.random() < 0.2:
            raise RuntimeError("db timeout")
        time.sleep(rng.uniform(0.001, 0.004))
        log("info", "request ok", route=route)
    except RuntimeError as exc:
        status = "500"
        log("error", "request failed", route=route, error=str(exc))
    finally:
        dur = time.perf_counter() - start
        METRICS.inc("http_requests_total", {"route": route, "status": status})        # Rate + Errors
        METRICS.observe("http_request_duration_seconds", {"route": route}, dur)        # Duration
    return {"traceparent": f"00-{trace_id}-{TRACE.get()['span_id']}-01"}               # propagate downstream


if __name__ == "__main__":
    rng = random.Random(5)
    METRICS.set("worker_queue_depth", {"queue": "emails"}, 17)                          # Saturation
    out_headers = {}
    for i in range(10):
        out_headers = handle_request("/checkout", {}, rng)
    assert re.fullmatch(r"00-[0-9a-f]{32}-[0-9a-f]{16}-01", out_headers["traceparent"])
    print("\n# ---- GET /metrics ----")
    print(METRICS.expose())
```

Typical output (IDs and durations vary; log lines are shown abbreviated):

```text
{"level": "info", "msg": "request ok", "route": "/checkout", "span_id": "86dc8e...", "trace_id": "8fcb59..."}
{"error": "db timeout", "level": "error", "msg": "request failed", "route": "/checkout", "span_id": "81a695...", "trace_id": "17c936..."}
...
# ---- GET /metrics ----
http_requests_total{route="/checkout",status="200"} 7
http_requests_total{route="/checkout",status="500"} 3
worker_queue_depth{queue="emails"} 17
http_request_duration_seconds_bucket{route="/checkout",le="0.05"} 10
http_request_duration_seconds_bucket{route="/checkout",le="0.1"} 10
...
http_request_duration_seconds_bucket{route="/checkout",le="+Inf"} 10
http_request_duration_seconds_sum{route="/checkout"} 0.029
http_request_duration_seconds_count{route="/checkout"} 10
```

### 6.3 Real-world instrumentation with OpenTelemetry (Python, reference)

```python
# pip install opentelemetry-sdk opentelemetry-exporter-otlp opentelemetry-instrumentation-flask opentelemetry-instrumentation-requests
from opentelemetry import trace, metrics
from opentelemetry.sdk.resources import Resource
from opentelemetry.sdk.trace import TracerProvider
from opentelemetry.sdk.trace.export import BatchSpanProcessor
from opentelemetry.exporter.otlp.proto.grpc.trace_exporter import OTLPSpanExporter
from opentelemetry.sdk.metrics import MeterProvider
from opentelemetry.sdk.metrics.export import PeriodicExportingMetricReader
from opentelemetry.exporter.otlp.proto.grpc.metric_exporter import OTLPMetricExporter
from opentelemetry.instrumentation.flask import FlaskInstrumentor
from opentelemetry.instrumentation.requests import RequestsInstrumentor

resource = Resource.create({"service.name": "checkout-api", "service.version": "2026.11.3", "deployment.environment": "prod"})
trace.set_tracer_provider(TracerProvider(resource=resource))
trace.get_tracer_provider().add_span_processor(BatchSpanProcessor(OTLPSpanExporter(endpoint="otel-collector:4317", insecure=True)))
metrics.set_meter_provider(MeterProvider(resource=resource, metric_readers=[
    PeriodicExportingMetricReader(OTLPMetricExporter(endpoint="otel-collector:4317", insecure=True))]))

app = Flask(__name__)
FlaskInstrumentor().instrument_app(app)        # server spans + http.server.* metrics, W3C context extraction
RequestsInstrumentor().instrument()            # client spans, injects traceparent into outbound calls

tracer = trace.get_tracer("checkout")
orders_counter = metrics.get_meter("checkout").create_counter("orders_placed_total", description="Orders placed")

@app.post("/checkout")
def checkout():
    with tracer.start_as_current_span("charge-card") as span:          # manual span around a business step
        span.set_attribute("payment.provider", "stripe")                # bounded attributes; avoid PII
        result = charge()
        orders_counter.add(1, {"payment.method": result.method})
    return {"ok": True}
```

### 6.4 OpenTelemetry Collector (tail sampling + export) and Prometheus rules

```yaml
# otel-collector.yaml
receivers:
  otlp: { protocols: { grpc: {}, http: {} } }
processors:
  memory_limiter: { check_interval: 1s, limit_mib: 1500 }
  batch: {}
  tail_sampling:                       # keep all errors + slow traces + 5% of the rest
    decision_wait: 10s
    policies:
      - { name: errors,  type: status_code, status_code: { status_codes: [ERROR] } }
      - { name: slow,    type: latency,     latency: { threshold_ms: 1000 } }
      - { name: sample,  type: probabilistic, probabilistic: { sampling_percentage: 5 } }
exporters:
  otlp/tempo: { endpoint: tempo:4317, tls: { insecure: true } }
  prometheusremotewrite: { endpoint: http://mimir:9009/api/v1/push }
  loki: { endpoint: http://loki:3100/loki/api/v1/push }
service:
  pipelines:
    traces:  { receivers: [otlp], processors: [memory_limiter, tail_sampling, batch], exporters: [otlp/tempo] }
    metrics: { receivers: [otlp], processors: [memory_limiter, batch], exporters: [prometheusremotewrite] }
    logs:    { receivers: [otlp], processors: [memory_limiter, batch], exporters: [loki] }
```

```yaml
# prometheus rules: recording rules for SLI error ratio at several windows + multiwindow burn-rate alerts
groups:
- name: slo-checkout-recording
  rules:
  - record: sli:checkout_errors:ratio_rate5m
    expr: sum(rate(http_requests_total{service="checkout",status=~"5.."}[5m])) / sum(rate(http_requests_total{service="checkout"}[5m]))
  - record: sli:checkout_errors:ratio_rate30m
    expr: sum(rate(http_requests_total{service="checkout",status=~"5.."}[30m])) / sum(rate(http_requests_total{service="checkout"}[30m]))
  - record: sli:checkout_errors:ratio_rate1h
    expr: sum(rate(http_requests_total{service="checkout",status=~"5.."}[1h])) / sum(rate(http_requests_total{service="checkout"}[1h]))
  - record: sli:checkout_errors:ratio_rate6h
    expr: sum(rate(http_requests_total{service="checkout",status=~"5.."}[6h])) / sum(rate(http_requests_total{service="checkout"}[6h]))
  - record: sli:checkout_errors:ratio_rate3d
    expr: sum(rate(http_requests_total{service="checkout",status=~"5.."}[3d])) / sum(rate(http_requests_total{service="checkout"}[3d]))

- name: slo-checkout-alerts            # SLO 99.9% => budget 0.001
  rules:
  - alert: CheckoutErrorBudgetFastBurn
    expr: sli:checkout_errors:ratio_rate1h > (14.4 * 0.001) and sli:checkout_errors:ratio_rate5m > (14.4 * 0.001)
    labels: { severity: page, team: checkout }
    annotations:
      summary: "Checkout burning 2% of monthly error budget per hour"
      runbook: "https://runbooks.example.com/checkout/error-budget-burn"
      dashboard: "https://grafana.example.com/d/checkout-slo"
  - alert: CheckoutErrorBudgetMediumBurn
    expr: sli:checkout_errors:ratio_rate6h > (6 * 0.001) and sli:checkout_errors:ratio_rate30m > (6 * 0.001)
    labels: { severity: page, team: checkout }
  - alert: CheckoutErrorBudgetSlowBurn
    expr: sli:checkout_errors:ratio_rate3d > (1 * 0.001) and sli:checkout_errors:ratio_rate6h > (1 * 0.001)
    labels: { severity: ticket, team: checkout }
  - alert: MonitoringWatchdog                 # always firing; an external heartbeat pages if it STOPS arriving
    expr: vector(1)
    labels: { severity: heartbeat }
```

```yaml
# alertmanager.yml (excerpt): routing, grouping, inhibition
route:
  receiver: slack-default
  group_by: [alertname, service]
  group_wait: 30s
  group_interval: 5m
  repeat_interval: 4h
  routes:
  - matchers: [severity="page"]
    receiver: pagerduty-oncall
    continue: false
  - matchers: [severity="ticket"]
    receiver: jira-tickets
  - matchers: [severity="heartbeat"]
    receiver: deadmans-switch
    repeat_interval: 1m
inhibit_rules:
- source_matchers: [alertname="RegionDown"]
  target_matchers: [severity=~"page|ticket"]
  equal: [region]                  # when the whole region is down, mute per-service alerts in that region
```

### 6.5 Grafana dashboard layout for a service (what each row answers)

| Row | Panels | Question answered |
|---|---|---|
| **SLO** | SLO attainment (stat), error budget remaining (gauge), burn rate 1h/6h (time series) with threshold lines at 14.4/6/1 | Are users OK and how fast are we spending budget? |
| **Traffic & errors** | Requests/s by route; error ratio by route/status; deploy annotations | What changed, and where do errors come from? |
| **Latency** | p50/p95/p99 by route; latency heatmap; slow-request exemplars (link to traces) | Is the tail growing; which requests are slow? |
| **Dependencies** | Outbound call rate/latency/errors per dependency; circuit-breaker state; retries | Is a downstream the cause? |
| **Saturation** | CPU + throttling, memory, thread/connection-pool wait, queue depth/age, consumer lag | Are we about to fall over? |
| **Business** | Orders/min, payment success rate | Is the product working (not just the servers)? |

### 6.6 Back-of-envelope: telemetry cost

- **Metrics:** 500 pods × 300 series = 150k series; scrape 15 s → 10k samples/s ≈ 864M samples/day × ~1.5 B ≈ **1.3 GB/day** (15-day retention ≈ 20 GB). One bad label (`user_id`, 1M values × 20 metrics) = **20M series** → 100× bigger; that's why cardinality limits exist.
- **Logs:** 2,000 req/s × 1 KB log line = 2 MB/s = **172 GB/day**; at ~$0.5/GB ingested (typical SaaS order of magnitude) ≈ $86/day → sample INFO and drop health checks.
- **Traces:** 2,000 req/s × 20 spans × 500 B = 20 MB/s = 1.7 TB/day if 100% sampled; **1% head sampling** ≈ 17 GB/day; tail sampling keeping errors + slow + 1% baseline ≈ 30–50 GB/day with all the interesting traces.
- **Alert budget:** if each service has 6 pageable alerts and 30 services page ~1/month each, that's ~180 pages/month for a company — split across rotations it is sustainable; at 10× it isn't.

## 7. Trade-offs & decision guide

| Decision | Option A | Option B | Guidance |
|---|---|---|---|
| Signal for debugging | Logs (rich, expensive) | Traces (causal, sampled) | Metrics to detect, traces to locate, logs to explain — link by trace ID |
| Metrics model | Pull (Prometheus) | Push (OTLP/StatsD) | Pull for long-running services; push/OTLP for serverless/batch; collector bridges both |
| Instrumentation | Auto (fast, generic) | Manual (precise, business context) | Auto first for coverage; manual spans/metrics for key business operations |
| Trace sampling | Head (cheap) | Tail (smart) | Tail-sample errors/slow + baseline; head-sample for simple setups |
| Vendor | SaaS (Datadog, New Relic, Honeycomb) | Self-hosted OSS (Prometheus/Grafana/Loki/Tempo) | SaaS = faster, costlier at scale; OSS = control, ops burden; **OTel** keeps you portable |
| Alert basis | Static thresholds | SLO burn rates | Burn rate for user-facing symptoms; static for hard limits (disk, cert expiry) |
| Alert windows | Short (fast, noisy) | Long (quiet, slow) | Multi-window combos (long for significance + short for recency) |
| Alert sensitivity | Many (high recall) | Few (high precision) | Pages = precision; dashboards/tickets = recall |
| Dashboards | Many specific | Few generic | Layered: overview → service → resource; templated variables |
| Log storage | Index everything | Index labels only (Loki) / sample | Index what you query; archive cheap; sample noise |
| SLO strictness | 99.99% (costly) | 99.9% (typical) | Choose from user need + cost: each extra nine ≈ 10× cost/effort |

## 8. Common pitfalls & anti-patterns

- ❌ **Alerting on causes** (CPU, single-pod restart, GC) → pages with no user impact; **no alerts on symptoms** (SLO burn).
- ❌ **Threshold on averages** or fixed error counts (don't scale with traffic).
- ❌ **Alerts without runbook/owner**, or **duplicates** (one incident → 40 pages).
- ❌ **High-cardinality labels** (user/request IDs, raw URLs) → TSDB blow-up and cost.
- ❌ **Unstructured logs**, no correlation IDs, secrets/PII in logs, DEBUG left on in prod.
- ❌ **No trace context propagation** across async hops (queues) → broken traces; sampling that drops all errors.
- ❌ **Dashboards that nobody owns**, averages only, no SLO/threshold lines, 100 panels.
- ❌ **100% SLO targets** or SLOs nobody uses to make decisions (no error budget policy).
- ❌ **Burn-rate alerts without minimum-traffic guards** on low-traffic services (a single failure = 100% error).
- ❌ **Counting health checks/bots/synthetic traffic** in SLIs; or using server-side-only SLIs that miss CDN/DNS failures.
- ❌ **Monitoring the monitoring never** (Prometheus down = silence = "all green").
- ❌ **Not alerting on missing data** (exporter crashed).
- ❌ **Treating postmortems as blame**; no follow-up to improve alerts/dashboards.
- ❌ **Instrumentation overhead ignored** (synchronous exporters, per-request heavy labels).

## 9. Interview question bank

| # | Question | Level | Where it shows up | What a strong answer covers |
|---|---|---|---|---|
| 1 | Logs vs metrics vs traces — when do you use each? | Beginner | Observability basics | Questions each answers, cost, cardinality, correlation by trace_id |
| 2 | What is OpenTelemetry? | Beginner | Modern stacks | API/SDK/Collector/OTLP, vendor neutrality, semantic conventions |
| 3 | How does distributed tracing work (context propagation)? | Intermediate | Microservices | Trace/span IDs, `traceparent`, baggage, async/queue headers, sampling |
| 4 | RED vs USE vs golden signals — what do you instrument? | Intermediate | Service design | Per-service vs per-resource vs superset; examples |
| 5 | What are SLI, SLO, SLA, error budget? | Beginner | SRE interviews | Definitions with a worked number (99.9% = 43.2 min/30d), policy |
| 6 | How do you choose SLIs/SLOs for a service? | Intermediate | SRE/staff | User journeys, good/valid events, realistic targets, cost of nines, iterate |
| 7 | What is a burn-rate alert? Why multi-window? | Advanced | SRE | Burn math, 14.4/6/1 table, significance vs recency, false-positive/negative trade-offs |
| 8 | How do you avoid alert fatigue? | Intermediate | On-call | Symptom-based, SLO-based, grouping/inhibition, runbooks, review/prune, automation |
| 9 | What should wake someone up at 3 am? | Intermediate | On-call philosophy | Urgent, actionable, user-impacting symptom; everything else ticket/dashboard |
| 10 | Pull vs push monitoring? | Intermediate | Prometheus design | Pull benefits (up metric, service discovery) vs push needs (batch, serverless) |
| 11 | Histogram vs summary; why can't you average percentiles? | Intermediate | Metrics | Aggregation, buckets, `histogram_quantile`, SLO bucket alignment |
| 12 | What is metric cardinality and why does it matter? | Intermediate | Cost/ops | Series count = product of label values; limits; move detail to logs/traces |
| 13 | Walk through debugging a latency spike in a microservices system | Advanced | Scenario | Alert → dashboard slice → deploy check → exemplar → trace → logs → mitigate → postmortem |
| 14 | Head vs tail-based sampling? | Advanced | Tracing at scale | Cost vs fidelity, collector architecture, error/slow retention |
| 15 | Design a monitoring/alerting system for 1,000 services | Advanced | HLD | Collection, TSDB sharding/federation (Thanos/Mimir), cardinality limits, rule eval, alert routing, multi-tenancy, HA — see [metrics system case study](../13-case-studies/26-metrics-logging-monitoring-system.md) |
| 16 | How do you monitor the monitoring system? | Advanced | Staff | Dead-man's switch, independent path, scrape/ingest lag alerts, HA pairs |
| 17 | What goes into a good runbook? | Beginner | On-call | Impact, dashboards, diagnosis, mitigations, escalation, verification |
| 18 | How would you design dashboards for a team? | Intermediate | Visualization | Hierarchy, SLO row, RED/USE, annotations, templating, ownership |
| 19 | What is an error budget policy and how does it change behaviour? | Intermediate | SRE culture | Release gating, reliability work prioritisation, shared accountability |
| 20 | Alert on error *count* or error *ratio*? | Beginner | Alert design | Ratio scales with traffic; count + min-traffic guard; burn rate |

## 10. Worked answers

### Q: Define SLOs and alerts for an e-commerce checkout API (target 99.9% availability and p99 < 500 ms).

**Model answer.**
1. **User journey & SLIs:** "Place order". Availability SLI = `non-5xx responses ÷ valid requests` on `POST /checkout` at the load balancer (exclude health checks, load tests, 4xx client errors). Latency SLI = `requests completing < 500 ms ÷ valid requests` (threshold SLI is aggregatable; p99 is derived).
2. **SLOs (30-day rolling):** availability 99.9% (budget 0.1% = 43.2 min of outage or 1,000 failures per million); latency 99% of requests < 500 ms (budget 1%).
3. **Instrumentation:** `http_requests_total{route,status}`, `http_request_duration_seconds` histogram with a bucket exactly at 0.5 s, dependency metrics (payments, inventory), queue age for order-processing, business metric `orders_placed_total`. Tracing with exemplars. Synthetic probe placing a test order every minute from 3 regions.
4. **Alerts (burn-rate, multi-window):**
   - **Page:** 14.4× burn over 1 h & 5 m (≥1.44% errors); 6× over 6 h & 30 m. Same for the latency SLI (burn computed on the 1% budget: 14.4× ⇒ 14.4% of requests slower than 500 ms).
   - **Ticket:** 1× over 3 d & 6 h.
   - **Synthetic probe:** page if ≥2 regions fail 3 consecutive minutes (guards against total outages when traffic is low and against probe-side false positives).
   - **Cause-based but predictive (ticket):** DB connection pool utilisation > 85% for 15 min; Kafka order-consumer lag age > 10 min; cert expires < 14 d; disk fill ETA < 24 h.
5. **Minimum-traffic guard:** `and sum(rate(http_requests_total[1h])) > 1` so a trickle at 3 am doesn't page on one failure; rely on synthetic probes for low-traffic coverage.
6. **Dashboards:** SLO/burn, RED per route, dependency panel, saturation panel, deploy annotations, business KPI; each alert annotation links to the dashboard and a runbook.
7. **Error budget policy:** >50% budget left → normal releases; <25% left → pause risky launches, prioritise reliability backlog; exhausted → freeze features until budget recovers; postmortem for any single incident that consumed >20%.
8. **Review:** weekly alert review; track pages per shift (target ≤2) and % actionable.

**Follow-ups.** *"Why not alert at 99.9% over 5 minutes?"* — Would page on blips costing a trivial share of the budget; multi-window targets budget impact. *"Why the short window?"* — So the alert clears quickly after mitigation (the long window alone stays high for an hour). *"What if the service has 10 requests/minute?"* — Use longer windows, synthetic traffic, and minimum-event guards; consider SLO on a longer window.

### Q: A user reports "checkout is slow sometimes". You have logs, metrics, traces. How do you investigate in a 15-service system?

**Model answer.**
1. **Quantify with metrics:** checkout latency histogram by route/region/version/client: is it all users or a slice? p50 flat but p99 up? Check error ratio & saturation too. Overlay deploy/feature-flag annotations.
2. **Find a concrete slow request:** exemplar on the p99 bucket → `trace_id` (or search traces `duration > 1s AND route=/checkout`). The trace waterfall shows the critical path: e.g. `checkout → pricing (40 ms) → fraud (2.3 s) → ledger (60 ms)`.
3. **Drill into the slow span:** fraud-svc span attributes (`db.statement`, `retry.count=3`), child spans (model inference vs feature-store call). Compare slow vs fast traces ("trace comparison") to spot differing attributes (e.g. only requests with `cart.size>20`).
4. **Logs for the why:** `{service="fraud", trace_id="…"}` → "feature store timeout, retrying" (a **retry storm** or noisy neighbour?). Check the dependency's metrics: latency/error, connection pool wait, CPU throttling.
5. **Hypothesis & test:** correlate with a deploy (v5.2 changed timeout 500→3000 ms?), traffic mix, cron job, cache hit ratio drop. Reproduce with load test or fault injection.
6. **Mitigate first:** rollback or flag off, add timeout/circuit breaker, scale pool, shed load.
7. **Verify** via SLO burn dropping; **follow-up**: add the missing metric/alert (dependency p99), update runbook, regression test.

**Follow-ups.** *"What if no trace was sampled?"* — Tail sampling retaining slow/error traces; temporarily raise sampling for the route; use logs with request IDs and metrics by dependency. *"What if metrics show everything fine?"* — SLI may be measured at the wrong place (CDN/client); add RUM/synthetics; check averages vs percentiles; check that errors/slow requests aren't excluded.

### Q: Your team gets 40 pages a week and most are noise. How do you fix the alerting?

**Model answer.**
1. **Measure first:** export a month of pages: count by alert, time to ack, **actionability** (did anyone do something?), auto-resolved within 5 min?, duplicate clusters. Pareto: usually 3–5 alerts cause 70% of pages.
2. **Classify each alert:** *delete* (never actionable), *downgrade* to ticket/dashboard (important but not urgent), *fix threshold/windows* (flapping), *replace with symptom/SLO burn alert*, *automate remediation* (restart, rotate), *keep as page* (with runbook).
3. **Structural changes:** adopt SLO burn-rate alerts for user-facing symptoms; add grouping by service/cluster and **inhibition** (region down mutes service-level alerts); `for:` and multi-window to kill flaps; require `owner`, `runbook`, `severity` labels (lint in CI).
4. **Process:** weekly "alert review" in on-call handoff; any page without action → issue to fix/delete; track KPI: pages/shift (≤2), % actionable (>90%), MTTA; error budget policy gives permission to invest in reliability.
5. **Safety:** keep a few cause-based alerts that are *predictive* (disk-full ETA, cert expiry) as tickets; keep the dead-man's switch; test changes by replaying historical metrics/alert rules (backtesting) so you don't create blind spots.
6. **Culture:** blameless reviews, rotate on-call fairly, secondary on-call, compensate/limit load; leadership ensures time for toil reduction.

**Follow-ups.** *"How do you know you didn't remove something important?"* — Backtest rules against past incidents; incident reviews check "did we detect it, how fast, via which alert?"; keep SLO-based safety net that catches user-visible issues regardless. *"What about anomaly detection?"* — Good for dashboards and low-urgency signals; as a paging source it's usually too noisy unless tuned; combine with SLO checks.

### Q: How do you keep metric cardinality under control while still being able to debug per-customer issues?

**Model answer.** Split concerns: **metrics** keep bounded dimensions (service, route template, status class, region, plan tier) — a few thousand series per service — and carry aggregates for alerting/SLOs; **per-customer/per-request** detail goes into **traces and structured logs** (high-cardinality friendly: Tempo/Loki/Elasticsearch/ClickHouse/Honeycomb) and an **OLAP usage store** ([02](02-security-and-usage-monitoring.md)). Enforce guardrails: label allowlists in the client library, collector processors that drop/hash risky attributes, Prometheus `sample_limit`/`label_limit`, alerts on `prometheus_tsdb_head_series` growth, review new metrics in PRs. For per-customer SLOs, track **top-N tenants** by volume (or tiers) as labels and aggregate the long tail as `other`; use **exemplars** to jump from an aggregate spike to a specific tenant's trace; add on-demand debugging (dynamic log level per tenant/feature flag, temporary 100% trace sampling for a tenant).

**Follow-ups.** *"When is high-cardinality in metrics acceptable?"* — When the backend is built for it (e.g., Honeycomb-style event stores, ClickHouse) and cost is understood. *"How do you find the culprit label?"* — `topk(10, count by (__name__)({__name__=~".+"}))`, TSDB status page, per-label cardinality analysis.

## 11. Interviewer's perspective

- **Probing:** can you design **signals → SLOs → alerts → response** as a coherent system, not a list of tools? Do you protect on-call from noise, and do you understand telemetry costs?
- 🟢 **Green flags:** correlates logs/metrics/traces by trace ID; RED/USE/golden signals unprompted; SLI as good/valid ratio; error budget policy; multi-window burn-rate alerts with numbers (14.4/6/1); symptom-based paging + runbooks; cardinality discipline; tail sampling; dashboards hierarchy; monitors the monitor; ties alerts to blameless postmortem learning.
- 🔴 **Red flags:** "I'd set up Grafana and alert on CPU > 80%"; averages; 100% availability goals; alerts with no owner/runbook; unlimited labels; logging everything unstructured; no sampling strategy; ignoring on-call health.
- **Follow-up chain:** *How do you know it's broken?* → *What exactly pages and why?* → *How do you avoid false pages and missed slow burns?* → *How do you find the cause?* → *What does it cost?* → *What happens to feature work when the budget is spent?* → *How do you know monitoring itself is up?*

## 12. Cheat sheet

- **Metrics detect, traces locate, logs explain**; link with **trace_id** and **exemplars**.
- Instrument **RED** (services), **USE** (resources), **golden signals**, **dependencies**, **business KPIs**, **deploys**.
- **Histograms** for latency; **bounded labels** (cardinality = product of label values).
- **W3C `traceparent`** propagates context; put it in **queue message headers** for async hops; **tail-sample** errors + slow.
- **SLI = good ÷ valid**; **SLO** = target over window; **error budget = 1 − SLO** (99.9% ⇒ 43.2 min/30 d); policy ties budget to release velocity.
- **Burn rate = error ratio ÷ budget.** Page: **14.4× (1 h & 5 m)**, **6× (6 h & 30 m)**; ticket: **1× (3 d & 6 h)**. Budget consumed = burn × window ÷ SLO window.
- **Page only on urgent, actionable, user-impacting symptoms**; runbook + owner on every alert; group/inhibit; **≤ ~2 pages/shift**.
- **Dashboards**: overview → service → resource; SLO row; annotate deploys; one question per panel.
- **Monitor the monitoring**: dead-man's switch, alert on absent data and ingest lag.

## 13. Further reading

- [Google SRE Book — Monitoring Distributed Systems](https://sre.google/sre-book/monitoring-distributed-systems/) · [Service Level Objectives](https://sre.google/sre-book/service-level-objectives/) · [SRE Workbook — Alerting on SLOs](https://sre.google/workbook/alerting-on-slos/) · [Implementing SLOs](https://sre.google/workbook/implementing-slos/)
- [OpenTelemetry documentation](https://opentelemetry.io/docs/) and [W3C Trace Context](https://www.w3.org/TR/trace-context/)
- [Prometheus — Instrumentation best practices](https://prometheus.io/docs/practices/instrumentation/), [Alerting best practices](https://prometheus.io/docs/practices/alerting/), [Naming](https://prometheus.io/docs/practices/naming/)
- [Grafana — Dashboard best practices](https://grafana.com/docs/grafana/latest/dashboards/build-dashboards/best-practices/)
- Rob Ewaschuk — [My Philosophy on Alerting](https://docs.google.com/document/d/199PqyG3UsyXlwieHaqbGiWVa8eMWi8zzAn0YfcApr8Q/edit) (symptom-based alerting)
- Sigelman et al. — [Dapper, a Large-Scale Distributed Systems Tracing Infrastructure](https://research.google/pubs/dapper-a-large-scale-distributed-systems-tracing-infrastructure/)
- Charity Majors et al. — *Observability Engineering* (O'Reilly) · [Sloth](https://github.com/slok/sloth) / [Pyrra](https://github.com/pyrra-dev/pyrra) / [OpenSLO](https://github.com/OpenSLO/OpenSLO) (SLO-to-alert generators)
- [PagerDuty Incident Response documentation](https://response.pagerduty.com/) (open-sourced incident-management practices)
- Related: [Health, availability & performance monitoring](01-health-availability-performance-monitoring.md) · [Security & usage monitoring](02-security-and-usage-monitoring.md) · [Metrics/logging/monitoring system design](../13-case-studies/26-metrics-logging-monitoring-system.md) · [Resiliency patterns](../11-reliability-resiliency-security/02-resiliency-patterns.md) · [Module README](README.md)
