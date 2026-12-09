# Health, Availability & Performance Monitoring

> **Roadmap node(s):** Health Monitoring · Availability Monitoring · Performance Monitoring · **Level:** Intermediate · **Read time:** ~30 min
> **Prerequisites:** [Availability in Numbers](../02-cap-consistency-availability/05-availability-in-numbers.md), [Latency vs Throughput](../01-foundations/04-latency-vs-throughput.md), [Load Balancers](../04-load-balancing-and-app-layer/01-load-balancers.md)

## 1. TL;DR

- **Monitoring** = continuously collecting signals about a system so you can **detect, diagnose and prevent** problems. Three questions: *Is it up? (health/availability) Is it fast enough? (performance) Is it healthy for the long term? (capacity/trends).*
- **Health monitoring**: is each instance/service *able to do work right now*? Mechanisms: **liveness / readiness / startup probes**, health endpoints (`/healthz`), heartbeats, dependency checks, synthetic transactions. Used by load balancers, orchestrators and humans. (Pattern: *Health Endpoint Monitoring*.)
- **Availability monitoring**: what fraction of the time/requests did users get a *successful* answer? Measure from **outside** (blackbox probes from multiple regions) *and* from **inside** (request success ratio). SLI = good events ÷ valid events; compare with the SLO (see [03](03-instrumentation-visualization-alerts.md)).
- **Performance monitoring**: latency (**percentiles**, not averages), throughput, errors, **saturation**, resource use. Frameworks: **RED** (Rate, Errors, Duration — for services), **USE** (Utilisation, Saturation, Errors — for resources), **Four Golden Signals** (latency, traffic, errors, saturation).
- Rules of thumb: **averages lie** (use histograms/percentiles), **you can't average percentiles** (aggregate histograms), **alert on symptoms users feel**, and **monitor from the user's point of view**.
- Health checks must be **cheap, honest and non-cascading** (a readiness check that calls a shared dependency can take your whole fleet out of rotation at once).

## 2. Why this matters in interviews

Every HLD answer ends with "how do you know it's working?" Interviewers (especially for senior roles) want: *what signals, from where, with what thresholds, what pages whom.* Concretely: *"How does the load balancer know a node is bad?"* (health checks), *"How do you measure availability?"* (SLI/SLO, synthetic probes), *"What do you monitor for service X?"* (RED/USE/golden signals), *"Why p99 and not average?"*, *"Your p99 doubled; what do you check?"*. Foundation for the [monitoring/metrics case study](../13-case-studies/26-metrics-logging-monitoring-system.md) and for [availability patterns](../02-cap-consistency-availability/04-availability-patterns.md) (failover depends on detection) and [resiliency patterns](../11-reliability-resiliency-security/02-resiliency-patterns.md).

## 3. Core concepts (from first principles)

### 3.1 Why monitor at all

You can't improve or defend what you can't see. Monitoring supports four jobs:

1. **Detection / alerting** — know about failures before users tell you.
2. **Diagnosis / debugging** — narrow down *where* and *why* quickly.
3. **Capacity planning & trends** — forecast growth, right-size.
4. **Business & SLO reporting** — prove reliability, steer product/engineering trade-offs.

**Monitoring vs observability:** monitoring watches **known** failure modes with predefined checks ("is CPU > 90%?"); **observability** is the ability to ask **new** questions of high-cardinality telemetry (logs, metrics, traces) to debug *unknown* failures. You need both ([03](03-instrumentation-visualization-alerts.md)).

**Black-box vs white-box:** *black-box* monitoring tests behaviour from outside as a user would (HTTP probe, synthetic login). *White-box* uses internal instrumentation (queue depth, error counters). Black-box is best for **symptoms/paging** ("users can't check out"); white-box for **causes/diagnosis** ("DB pool is exhausted"). (Terms from the Google SRE book.)

### 3.2 Health monitoring

Question: **"Can this component do useful work right now?"**

| Check | Asks | Used by | On failure |
|---|---|---|---|
| **Liveness** | Is the process alive and not deadlocked? | Orchestrator (Kubernetes `livenessProbe`), supervisor | **Restart** the container/process |
| **Readiness** | Is it ready to *receive traffic* (warmed up, deps reachable, not draining)? | Load balancer, Kubernetes `readinessProbe`, service mesh | **Remove from rotation** (don't restart) |
| **Startup** | Has the slow-starting app finished initialising? | Kubernetes `startupProbe` | Delay liveness/readiness until success |
| **Deep / dependency check** | Can it talk to DB/cache/queue and do a trivial real operation? | Dashboards, on-call, synthetic monitors | Alert; sometimes drain |
| **Heartbeat** | Did the component "check in" recently? | Cron jobs, workers, leader election, DMS | Alert if heartbeat is **absent** (dead-man's switch) |
| **Synthetic transaction** | Does a scripted user journey (login → search → checkout in test mode) succeed within an SLA? | Uptime monitoring | Page |

Design rules for health endpoints (*Health Endpoint Monitoring* pattern — see [high availability patterns](../11-reliability-resiliency-security/01-high-availability-patterns.md)):

- **Liveness must not depend on other services.** If liveness calls the database, a DB blip makes Kubernetes restart every pod — a self-inflicted outage.
- **Readiness may check *critical local* dependencies**, but beware **correlated failure**: if every pod's readiness depends on one shared DB, the DB hiccup removes *all* pods from rotation → total outage even though degraded service might have been possible. Prefer: readiness = "I'm initialised and not overloaded"; handle dependency failure with timeouts, fallbacks and circuit breakers.
- Keep checks **cheap** (they run every few seconds on every instance), **bounded** (timeout < probe timeout), **unauthenticated-but-internal** (don't expose details publicly), and **honest** (return 503 when not ready, not a pretty 200).
- Use **thresholds and hysteresis**: *failureThreshold = 3, successThreshold = 2* to avoid flapping.
- **Graceful shutdown:** on SIGTERM flip readiness to failing, wait for in-flight requests (connection draining), then exit.
- Include **version/build info** in a separate `/info` endpoint for debugging.

Typical health response:

```json
{ "status": "degraded",
  "version": "2026.11.3",
  "checks": { "db": {"status": "up", "latency_ms": 4}, "cache": {"status": "down"}, "disk_free_pct": 41 } }
```

Load-balancer health checks (L4 TCP connect vs L7 HTTP path), their intervals and thresholds determine **failure detection time**: with interval 5 s and unhealthy threshold 3, a dead node still receives traffic for up to ~15 s — compute this against your availability target ([load balancers](../04-load-balancing-and-app-layer/01-load-balancers.md)).

### 3.3 Availability monitoring

**Availability** = proportion of time (or requests) the service performs correctly. Two ways to measure:

| Method | Formula | Pros | Cons |
|---|---|---|---|
| **Time-based** (uptime) | `up_minutes ÷ total_minutes` | Simple; contract-friendly (SLA) | Treats partial failures as up/down binary; hides "up but slow/erroring" |
| **Request-based** (SLI) | `good_requests ÷ valid_requests` | Reflects real user impact; weights by traffic | Needs good instrumentation; low-traffic noise; must define "good" |

**Defining "good":** HTTP status not 5xx **and** latency under a threshold (e.g. <300 ms) **and** (where relevant) correct content. Exclude invalid events (4xx caused by clients, load-test traffic).

**Where to measure:**
- **Server-side** (load balancer/app metrics) — accurate for what reached you; misses requests that never arrived (DNS failure, network, LB down).
- **Client-side / RUM** (real-user monitoring in browser/app) — true user experience, includes CDN/DNS/ISP issues, noisy.
- **Synthetic probes** (blackbox: Prometheus Blackbox Exporter, Pingdom, UptimeRobot, CloudWatch Synthetics, Datadog Synthetics, Checkly) from **multiple regions and networks** every 30–60 s — catch total failures and regional/DNS/cert problems, give a baseline when traffic is low. Require **N-of-M regional failures** before paging to avoid false positives.
- **Dependency/third-party monitoring** (payments, auth provider status pages).
- **Certificate/domain expiry** (a classic preventable outage): alert 30/14/7 days before expiry.

**The nines and the arithmetic** (see [availability in numbers](../02-cap-consistency-availability/05-availability-in-numbers.md)):

| Availability | Downtime / year | / 30 days | / day |
|---|---|---|---|
| 99% | 3.65 days | 7.2 h | 14.4 min |
| 99.9% | 8.76 h | 43.2 min | 1.44 min |
| 99.95% | 4.38 h | 21.6 min | 43 s |
| 99.99% | 52.6 min | 4.32 min | 8.6 s |
| 99.999% | 5.26 min | 26 s | 0.86 s |

Serial dependencies multiply (3 × 99.9% ≈ 99.7%); redundancy in parallel improves (two 99% replicas independent ≈ 99.99%). Monitoring itself must be *more* available than the system it monitors (and independent of it — don't host the status page on the same infrastructure).

### 3.4 Performance monitoring

**What to measure** — start with a framework instead of a random metric list:

| Framework | For | Signals |
|---|---|---|
| **RED** (Tom Wilkie) | Request-driven *services* | **R**ate (req/s), **E**rrors (failed req/s or %), **D**uration (latency distribution) |
| **USE** (Brendan Gregg) | *Resources* (CPU, memory, disk, NIC, pools, queues) | **U**tilisation (% busy), **S**aturation (queued/waiting work), **E**rrors |
| **Four Golden Signals** (Google SRE) | Any user-facing system | **Latency** (separate success vs error latency), **Traffic**, **Errors**, **Saturation** |

Use **RED per service endpoint** and **USE per resource**; the golden signals are the superset for paging.

**Latency done right:**
- Track **distributions**: p50 (typical), p95/p99 (tail), p99.9 (worst-ish). Users experience tails: a page making 40 backend calls hits the p99 of at least one with probability `1 − 0.99^40 ≈ 33%` (*tail at scale*, Dean & Barroso).
- **Averages hide tails**; a mean of 61 ms can coexist with p99.9 of 2.8 s (see §6).
- **Percentiles can't be averaged or summed** across instances/time windows; store **histograms** (counts per latency bucket) and compute quantiles from the merged histogram (Prometheus `histogram_quantile(0.99, sum by (le) (rate(http_request_duration_seconds_bucket[5m])))`). Pick bucket boundaries around your SLO threshold.
- **Measure latency separately** for successes and errors (fast failures flatter the average), per endpoint and by dependency.
- **Coordinated omission:** load generators that wait for a response before sending the next request under-report latency during stalls; use constant-rate / open-model load tools (wrk2, k6 arrival-rate executors).
- **Apdex** = (satisfied + tolerating/2) ÷ total, with thresholds T and 4T: a single 0–1 user-satisfaction score (useful for reporting; less so for alerting).

**Saturation** (how "full" a resource is) is the leading indicator: CPU run-queue length, thread-pool queue, DB connection pool wait time, disk queue depth, memory/GC pause, Kafka consumer lag, queue age. Latency explodes as utilisation → 100% (see [back pressure](../07-asynchronism/03-back-pressure.md)); alert on saturation *before* errors begin.

**What a typical service dashboard shows:**

| Layer | Metrics |
|---|---|
| Edge/LB | requests/s, 4xx/5xx rate, TLS errors, active connections, target health count, p50/p95/p99 latency |
| Application | RED per endpoint, in-flight requests, thread/event-loop saturation, GC pause, error budget burn |
| Dependencies (DB/cache/queue/3rd-party) | query latency, pool usage, replication lag, cache hit ratio, evictions, consumer lag, DLQ depth, circuit-breaker state |
| Infrastructure | CPU (usage + throttling/steal), memory (RSS, OOM kills), disk (IOPS, latency, free space), network (bytes, retransmits, drops) |
| Business | orders/min, signups, payment success rate — catches "technically up but broken" |

**Techniques beyond metrics:** **APM/distributed tracing** (see where time goes per request), **continuous profiling** (pprof/Pyroscope/Parca — CPU/memory flame graphs in prod), **eBPF** tooling, **load/soak/stress tests** for baselines and regression detection (performance budgets in CI), **real-user monitoring** (Core Web Vitals: LCP, INP, CLS), **database monitoring** (slow query log, `pg_stat_statements`, lock waits, replication lag), and detection of [performance anti-patterns](../08-performance-antipatterns/README.md) (N+1, retry storms, noisy neighbours).

## 4. How it works

### 4.1 Layers of a monitoring pipeline

```mermaid
flowchart LR
    subgraph Targets
      A["Services (RED metrics, /metrics)"]
      B["Hosts / containers (USE: node_exporter, cAdvisor)"]
      C["Dependencies (DB, cache, queue exporters)"]
      D["Synthetic probes (blackbox, multi-region)"]
    end
    A --> S["Collection (pull: Prometheus / push: agents, OTel Collector)"]
    B --> S
    C --> S
    D --> S
    S --> T[("Time-series DB (Prometheus, Mimir, Thanos, VictoriaMetrics)")]
    T --> V["Dashboards (Grafana)"]
    T --> R["Rules engine (recording + alerting)"]
    R --> AM["Alertmanager (group, dedupe, route, silence)"]
    AM --> P["Pager / chat / ticket"]
```

### 4.2 Health checks in the request path

```mermaid
sequenceDiagram
    participant LB as Load balancer
    participant N1 as Node 1
    participant N2 as Node 2 (DB connection broken)
    loop every 5 s
        LB->>N1: GET /readyz
        N1-->>LB: 200
        LB->>N2: GET /readyz
        N2-->>LB: 503 (3 consecutive failures)
    end
    Note over LB,N2: after unhealthyThreshold (3 x 5 s = ~15 s) N2 removed from rotation
    LB->>N1: user traffic only
    Note over N2: orchestrator liveness OK, so no restart, recovers, passes 2 checks, rejoins
```

### 4.3 Kubernetes probes (config)

```yaml
containers:
- name: api
  image: shop/api:2026.11.3
  ports: [{ containerPort: 8080 }]
  startupProbe:                    # allow up to 30 x 5 s = 150 s to boot (cache warm-up, migrations)
    httpGet: { path: /livez, port: 8080 }
    periodSeconds: 5
    failureThreshold: 30
  livenessProbe:                   # restart if wedged; NO dependency checks here
    httpGet: { path: /livez, port: 8080 }
    periodSeconds: 10
    timeoutSeconds: 1
    failureThreshold: 3
  readinessProbe:                  # take out of Service endpoints when not ready
    httpGet: { path: /readyz, port: 8080 }
    periodSeconds: 5
    timeoutSeconds: 1
    failureThreshold: 2
    successThreshold: 2
  lifecycle:
    preStop: { exec: { command: ["sleep", "10"] } }   # let LB deregister before SIGTERM handling
terminationGracePeriodSeconds: 45
```

### 4.4 External availability probes (Prometheus Blackbox Exporter)

```yaml
# prometheus.yml (excerpt)
scrape_configs:
- job_name: blackbox-https
  metrics_path: /probe
  params: { module: [http_2xx] }
  static_configs:
  - targets: [https://shop.example.com/healthz, https://shop.example.com/api/v1/products/1]
  relabel_configs:
  - source_labels: [__address__]
    target_label: __param_target
  - source_labels: [__param_target]
    target_label: instance
  - target_label: __address__
    replacement: blackbox-exporter:9115

# alerting rule: page only if failing from multiple probe locations, for 3 minutes
- alert: SiteDown
  expr: count by (instance) (probe_success{job="blackbox-https"} == 0) >= 2
  for: 3m
  labels: { severity: page }
  annotations: { summary: "{{ $labels.instance }} failing from >=2 probe locations", runbook: "https://runbooks.example.com/site-down" }
- alert: TLSCertExpiringSoon
  expr: probe_ssl_earliest_cert_expiry - time() < 14 * 86400
  labels: { severity: ticket }
```

### 4.5 Useful PromQL for RED + availability + saturation

```promql
# Rate (req/s) per route
sum by (route) (rate(http_requests_total[5m]))

# Errors (% of requests that are 5xx)
sum(rate(http_requests_total{status=~"5.."}[5m])) / sum(rate(http_requests_total[5m]))

# Duration: p99 from histogram buckets (aggregate buckets across instances FIRST)
histogram_quantile(0.99, sum by (le, route) (rate(http_request_duration_seconds_bucket[5m])))

# Availability SLI (request-based, "good" = non-5xx), 30-day window
sum(increase(http_requests_total{status!~"5.."}[30d])) / sum(increase(http_requests_total[30d]))

# Saturation examples
avg_over_time(node_load1[5m]) / count(node_cpu_seconds_total{mode="idle"})          # run-queue per core
sum(kafka_consumergroup_lag) by (consumergroup)                                       # consumer lag
rate(container_cpu_cfs_throttled_periods_total[5m]) / rate(container_cpu_cfs_periods_total[5m])  # CPU throttling
```

## 5. Real-world examples

- **Google SRE** codified the *four golden signals*, black-box vs white-box monitoring and symptom-based paging in the SRE Book ("Monitoring Distributed Systems").
- **Netflix** runs *Atlas* (in-memory dimensional time-series DB) and publishes *stream-starts-per-second (SPS)* as a business-health signal — the metric that tells them something is wrong before any single technical metric.
- **Prometheus** (SoundCloud → CNCF) popularised pull-based metrics with labels; **Grafana** (dashboards), **Thanos/Mimir/VictoriaMetrics** (long-term, HA).
- **Uber's M3** and **Facebook's Gorilla** (in-memory TSDB paper) exist because monitoring itself needs extreme scale: millions of series, seconds of ingest latency.
- **AWS** Route 53 health checks + CloudWatch Synthetics; **Cloudflare** and **Fastly** expose edge availability/latency. Major outages (e.g. expired certificates, health-check misconfigurations that removed all backends) are recurring postmortem themes.
- **Kubernetes** formalised liveness/readiness/startup probes — widely misconfigured in practice (liveness hitting the DB causing restart storms).

## 6. Hands-on example

### 6.1 Runnable: why averages lie, histogram quantiles, and why you can't average percentiles

Run `python3 latency_demo.py` (standard library only).

```python
import bisect
import math
import random
import statistics


def percentile(sorted_vals, p):
    """Nearest-rank percentile on a sorted list."""
    k = max(0, math.ceil(p / 100 * len(sorted_vals)) - 1)
    return sorted_vals[k]


def histogram_quantile(q, buckets, counts):
    """Prometheus-style estimate: linear interpolation inside the bucket containing the rank."""
    total = sum(counts)
    rank = q * total
    cum, lower = 0, 0.0
    for upper, c in zip(buckets, counts):
        if cum + c >= rank:
            return lower + (upper - lower) * (rank - cum) / c if c else upper
        cum += c
        lower = upper
    return buckets[-1]


def gen_latencies(n, slow_fraction, rng):
    """Mostly ~40 ms (lognormal) plus a small fraction of slow requests (GC, cold cache, retries)."""
    out = []
    for _ in range(n):
        if rng.random() < slow_fraction:
            out.append(rng.uniform(800, 3000))
        else:
            out.append(rng.lognormvariate(math.log(40), 0.35))
    return out


if __name__ == "__main__":
    rng = random.Random(11)
    lat = gen_latencies(100_000, 0.01, rng)
    s = sorted(lat)
    print("-- why averages lie --")
    print(f"mean={statistics.mean(lat):7.1f} ms  p50={percentile(s, 50):7.1f}  p95={percentile(s, 95):7.1f}  "
          f"p99={percentile(s, 99):7.1f}  p99.9={percentile(s, 99.9):7.1f}  max={s[-1]:7.1f}")

    print("-- histogram buckets (what Prometheus stores) vs exact percentiles --")
    buckets = [5, 10, 25, 50, 100, 250, 500, 1000, 2500, 5000]
    counts = [0] * len(buckets)
    for v in lat:
        counts[bisect.bisect_left(buckets, v)] += 1
    for q in (0.5, 0.95, 0.99):
        est = histogram_quantile(q, buckets, counts)
        print(f"p{int(q * 100)} exact={percentile(s, q * 100):7.1f} ms  estimated-from-buckets={est:7.1f} ms")

    print("-- you cannot average percentiles --")
    healthy = [gen_latencies(10_000, 0.0, rng) for _ in range(9)]      # 9 healthy instances
    sick = gen_latencies(10_000, 0.3, rng)                             # 1 unhealthy instance
    per_instance_p99 = [percentile(sorted(x), 99) for x in healthy + [sick]]
    merged = sorted(v for x in healthy + [sick] for v in x)
    print(f"average of per-instance p99 = {statistics.mean(per_instance_p99):7.1f} ms")
    print(f"true fleet p99 (merged)     = {percentile(merged, 99):7.1f} ms   <- aggregate histograms, not percentiles")

    print("-- availability SLI from request outcomes --")
    total, good = 1_000_000, 999_120
    sli, budget = good / total, 1 - 0.999
    print(f"SLI={sli:.4%}  SLO=99.9%  budget_used={(1 - sli) / budget:.0%} of the window's error budget")
```

Sample output (your numbers will match, since the seed is fixed):

```text
-- why averages lie --
mean=   61.2 ms  p50=   40.2  p95=   73.6  p99=  159.2  p99.9= 2788.7  max= 2999.7
-- histogram buckets (what Prometheus stores) vs exact percentiles --
p50 exact=   40.2 ms  estimated-from-buckets=   41.0 ms
p95 exact=   73.6 ms  estimated-from-buckets=   93.1 ms
p99 exact=  159.2 ms  estimated-from-buckets=  248.7 ms
-- you cannot average percentiles --
average of per-instance p99 =   372.5 ms
true fleet p99 (merged)     =  2289.0 ms   <- aggregate histograms, not percentiles
-- availability SLI from request outcomes --
SLI=99.9120%  SLO=99.9%  budget_used=88% of the window's error budget
```

Take-aways: the **mean (61 ms) looks fine** while the tail is 40–50× worse; histogram estimates are only as precise as your **bucket boundaries** (note the p99 estimate error when the bucket is wide: choose buckets near the SLO threshold); and **averaging per-instance p99s (372 ms) badly understates the true fleet p99 (2.3 s)**.

### 6.2 Runnable: health endpoints (liveness vs readiness) and a probe with hysteresis

Run `python3 health_demo.py`. It starts a tiny HTTP server with `/livez` (no dependency checks) and `/readyz` (checks DB + warm cache), then a Kubernetes-style prober that flips state only after consecutive failures/successes.

```python
import json
import threading
import time
import urllib.error
import urllib.request
from http.server import BaseHTTPRequestHandler, HTTPServer

STATE = {"db_ok": True, "started": time.time(), "warm": False}


class Handler(BaseHTTPRequestHandler):
    def log_message(self, *args):          # keep demo output clean
        pass

    def _send(self, code, body):
        data = json.dumps(body).encode()
        self.send_response(code)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def do_GET(self):
        if self.path == "/livez":           # liveness: "is the process wedged?" - NO dependency checks
            self._send(200, {"status": "alive"})
        elif self.path == "/readyz":        # readiness: "can I take traffic now?"
            checks = {"db": "ok" if STATE["db_ok"] else "down", "cache_warm": STATE["warm"]}
            ready = STATE["db_ok"] and STATE["warm"]
            self._send(200 if ready else 503, {"ready": ready, "checks": checks})
        else:
            self._send(404, {"error": "not found"})


def probe(url, timeout=0.5):
    try:
        with urllib.request.urlopen(url, timeout=timeout) as r:
            return r.status
    except urllib.error.HTTPError as e:
        return e.code
    except Exception:
        return 0


class Prober:
    """Flip state only after N consecutive results (avoids flapping)."""

    def __init__(self, failure_threshold=3, success_threshold=2):
        self.ft, self.st = failure_threshold, success_threshold
        self.healthy, self.fails, self.oks = False, 0, 0

    def observe(self, ok):
        if ok:
            self.oks, self.fails = self.oks + 1, 0
            if not self.healthy and self.oks >= self.st:
                self.healthy = True
        else:
            self.fails, self.oks = self.fails + 1, 0
            if self.healthy and self.fails >= self.ft:
                self.healthy = False
        return self.healthy


if __name__ == "__main__":
    server = HTTPServer(("127.0.0.1", 0), Handler)
    port = server.server_address[1]
    threading.Thread(target=server.serve_forever, daemon=True).start()
    base = f"http://127.0.0.1:{port}"
    prober = Prober()
    script = [("starting up (cache cold)", {"warm": False}), ("warmed up", {"warm": True}),
              ("DB goes down", {"db_ok": False}), ("DB recovers", {"db_ok": True})]
    for label, change in script:
        STATE.update(change)
        for _ in range(4):
            live = probe(base + "/livez")
            ready = probe(base + "/readyz")
            in_rotation = prober.observe(ready == 200)
            print(f"{label:<26s} livez={live} readyz={ready} -> in load balancer rotation: {in_rotation}")
    server.shutdown()
```

Observe: during "DB goes down" `livez` stays 200 (so the orchestrator does **not** restart the process), `readyz` returns 503, and the node leaves rotation only after **3 consecutive failures** (hysteresis); it rejoins after **2 successes**. Also note the caveat: if the DB were *shared by all instances*, every instance would leave rotation simultaneously — see pitfalls.

### 6.3 Instrumenting RED metrics in an app (Python + `prometheus_client`)

```python
import time
from prometheus_client import Counter, Histogram, Gauge, start_http_server

REQUESTS = Counter("http_requests_total", "Requests", ["route", "method", "status"])
LATENCY = Histogram("http_request_duration_seconds", "Latency", ["route"],
                    buckets=(.005, .01, .025, .05, .1, .25, .3, .5, 1, 2.5, 5))   # include your SLO bound (0.3 s)
INFLIGHT = Gauge("http_requests_in_flight", "In-flight requests")

def instrumented(route):
    def deco(fn):
        def wrapper(*a, **kw):
            INFLIGHT.inc()
            start = time.perf_counter()
            status = "500"
            try:
                resp = fn(*a, **kw)
                status = str(getattr(resp, "status", 200))
                return resp
            finally:
                LATENCY.labels(route).observe(time.perf_counter() - start)
                REQUESTS.labels(route, "GET", status).inc()
                INFLIGHT.dec()
        return wrapper
    return deco

start_http_server(9100)       # exposes /metrics for Prometheus to scrape
```
Keep **label cardinality bounded** (route templates like `/users/{id}`, not raw URLs or user IDs) — see [03](03-instrumentation-visualization-alerts.md).

### 6.4 Back-of-envelope: detection time and probe cost

- LB health check: interval 5 s, unhealthy threshold 3 → **worst-case detection ≈ 15 s** (+ timeout). At 2,000 req/s with 1 of 10 nodes dead, ~200 req/s hit a dead node for 15 s ≈ **3,000 failed requests** unless clients retry on another node. Budget: against a 99.95% monthly SLO (21.6 min = ~1,296 s of full outage), 15 s per node-failure event is ~1.2% of budget — acceptable; a 60 s detection time is not if node failures are frequent.
- Synthetic probes: 3 regions × 1 probe/min × 5 endpoints = 21,600 probes/day — trivial cost, huge value.
- Metrics volume: 200 services × 50 series each × 10 instances = 100k active series; scrape every 15 s → 6.7k samples/s ≈ 1.3 bytes/sample compressed ≈ ~0.75 GB/day (Prometheus ~1–2 bytes/sample).

## 7. Trade-offs & decision guide

| Decision | Option A | Option B | Guidance |
|---|---|---|---|
| Probe depth | Shallow (process alive) | Deep (checks dependencies) | Liveness shallow; readiness = local readiness + maybe critical deps with care; deep checks for dashboards/synthetics |
| Measurement point | Server-side metrics | Synthetic / RUM | Do all: server-side for precision, synthetic for total-outage & low-traffic, RUM for true UX |
| Availability definition | Time-based uptime | Request-based SLI | Use request-based for engineering, time-based only where contractually required |
| Pull vs push metrics | Pull (Prometheus) | Push (StatsD, OTLP, agents) | Pull: simple discovery, up/down for free; push: short-lived jobs, firewalled sources (use Pushgateway sparingly) |
| Latency stats | Percentiles from histograms | Summaries (client-side quantiles) | Histograms: aggregatable across instances; summaries can't be aggregated |
| Sampling resolution | 1 s | 15–60 s | 15 s typical; higher for fast-moving signals; downsample for retention |
| Thresholds | Static | Adaptive/anomaly-based | Start static on SLOs; anomaly detection supplements, doesn't replace |
| Probe frequency | Frequent (fast detection) | Infrequent (cheap, fewer false alarms) | Detection time ≈ interval × threshold; match to SLO budget |

## 8. Common pitfalls & anti-patterns

- ❌ **Liveness probe calling dependencies** → dependency blip triggers restart storm.
- ❌ **Readiness depending on a single shared dependency** → whole fleet leaves rotation; prefer graceful degradation.
- ❌ **Health endpoint always returns 200** ("green dashboard, broken system") or does expensive work every call.
- ❌ **Alerting on averages**, on CPU > 80% alone, or on causes instead of symptoms.
- ❌ **Averaging percentiles** across hosts or time buckets.
- ❌ **Monitoring only from inside** — blind to DNS, CDN, certificate, network, regional failures.
- ❌ **Single-region probe** → false positives from the monitor's own network.
- ❌ **Monitoring system co-located with (and dependent on) the monitored system** — fails together; no external heartbeat/dead-man's switch.
- ❌ **High-cardinality labels** (user_id, URL with IDs, request IDs) → TSDB explosion.
- ❌ **No saturation metrics** — you see the outage but never the approach.
- ❌ **Ignoring error latency** or counting health-check traffic in SLIs.
- ❌ **Dashboards without owners/thresholds/units** — wall of graphs nobody understands.
- ❌ **Load tests with coordinated omission** that make latency look good.
- ❌ **Not alerting on the absence of data** (a dead exporter looks like "no errors").

## 9. Interview question bank

| # | Question | Level | Where it shows up | What a strong answer covers |
|---|---|---|---|---|
| 1 | Liveness vs readiness vs startup probes? | Beginner | Kubernetes, LB design | Restart vs remove-from-rotation vs delay; no deps in liveness |
| 2 | How does a load balancer detect an unhealthy backend? | Beginner | LB/HA design | Active health checks (TCP/HTTP), passive (error ejection), intervals/thresholds, detection-time maths |
| 3 | How would you design a `/health` endpoint? | Intermediate | API/service design | Shallow vs deep, timeouts, security, degraded state, hysteresis |
| 4 | How do you measure availability? | Intermediate | SRE/HLD | Request-based SLI vs uptime, good/valid definition, SLO, multiple vantage points |
| 5 | Why use p99 instead of the average? | Beginner | Latency questions | Tail experience, fan-out amplification, histograms |
| 6 | Can you average percentiles across servers? | Intermediate | Metrics systems | No; aggregate histograms; `histogram_quantile` |
| 7 | RED vs USE vs golden signals? | Intermediate | Monitoring design | Services vs resources vs superset; examples |
| 8 | What would you monitor for a message-queue consumer service? | Intermediate | Async design | Lag/age, throughput, error/DLQ rate, processing latency, redeliveries, saturation |
| 9 | Your p99 doubled but p50 is flat. What do you check? | Advanced | Debugging scenario | Tail causes: GC, cold cache, hot shard, slow dependency, retries, noisy neighbour, queueing; traces by percentile, per-instance split |
| 10 | How do you avoid false-positive pages from synthetic probes? | Intermediate | Alert design | Multi-region N-of-M, `for:` duration, retries, probe from independent networks |
| 11 | Design monitoring for a 3-tier web app | Intermediate | HLD | Layers, signals per tier, SLO-based alerts, dashboards, on-call |
| 12 | How would you detect a silent failure (jobs stopped running)? | Advanced | Batch/worker systems | Heartbeat/dead-man's switch, `absent()`, freshness SLI, watchdog |
| 13 | What is saturation and why is it a leading indicator? | Intermediate | Capacity | Queues/pools/IO wait; latency knee; alert before errors |
| 14 | Black-box vs white-box monitoring? | Intermediate | SRE | Symptoms vs causes; page on black-box, debug with white-box |
| 15 | How do you monitor third-party dependency availability? | Intermediate | Integrations | Synthetic probes, per-dependency error/latency metrics, circuit-breaker state, status feeds |
| 16 | How do you know your monitoring is working? | Advanced | Staff-level | Meta-monitoring, dead-man's switch, independent monitoring plane, game days |
| 17 | What's "coordinated omission"? | Advanced | Load testing | Closed-loop generator under-reports; use constant-arrival-rate tools |
| 18 | How would you graph and alert on a 99.9% availability SLO? | Advanced | SRE | SLI query, error budget, burn rate — see [03](03-instrumentation-visualization-alerts.md) |

## 10. Worked answers

### Q: Design health checking for a fleet of API servers behind a load balancer on Kubernetes. What goes in liveness, readiness and startup, and what failure modes should you avoid?

**Model answer.**
- **Startup probe** (`/livez`, generous `failureThreshold × period`, e.g. 150 s): covers JIT warm-up, config load, cache priming, DB migrations check. Until it passes, liveness/readiness are paused — prevents slow starters being killed.
- **Liveness** (`/livez`): returns 200 if the main loop/thread pool can respond — *nothing else*. No DB, no downstream calls. Purpose: detect deadlock/wedged runtimes → restart. Timeout 1 s, failureThreshold 3.
- **Readiness** (`/readyz`): 200 if (a) initialised, (b) not draining, (c) internal queues/threadpools below a saturation threshold, (d) *optionally* a cheap check of **critical local** dependencies. Provide `successThreshold` 2 and `failureThreshold` 2–3.
- **Graceful shutdown:** `preStop` sleep + readiness false on SIGTERM, then drain in-flight requests (e.g. 30 s), then exit; LB deregistration delay aligned.
- **Failure modes to avoid:**
  1. *Liveness depends on DB* → DB blip → restart storm → thundering herd on DB reconnect → longer outage.
  2. *Readiness depends on shared dependency* → all pods unready → 503 for 100% of users although cached/degraded responses were possible. Use circuit breakers + fallbacks and report **degraded**, not unready, for non-critical dependencies.
  3. *Heavy checks* (running a full query each 5 s per pod) → load on DB: 500 pods × 1/5 s = 100 qps of health queries.
  4. *Probe timeouts shorter than GC pauses* → flapping. 
  5. *Health checks hitting authenticated routes* → always failing/cached incorrectly.
- **Detection-time maths:** readiness period 5 s × failureThreshold 2 ≈ 10 s before endpoints removal + LB propagation (a few seconds). Document the 10–15 s window and ensure clients/LB retry on idempotent requests.
- **Observability:** metric `up`, readiness transitions/min (flapping alert), restarts count, time-to-ready.

**Follow-ups.**
- *"What about passive health checks?"* — Envoy/NGINX **outlier detection** ejects hosts on consecutive 5xx/timeouts, quicker than polling; combine active + passive.
- *"How do you check a deep dependency without overloading it?"* — Cache result for several seconds in-process, share via a single prober, or do deep checks in synthetics/dashboards only.
- *"How does this relate to the Health Endpoint Monitoring pattern?"* — Same idea, exposing endpoints that external tools probe; keep authenticated/internal; return structured details for humans.

### Q: Explain how you'd measure and report availability for a payments API, and why uptime percentage isn't enough.

**Model answer.**
1. **Define the SLI (request-based):** `good ÷ valid`, where *valid* = well-formed API requests from real clients (exclude 4xx caused by caller, health checks, load tests) and *good* = HTTP 2xx/3xx **and** completed < 500 ms (latency part of availability for payments) **and** idempotently correct (no duplicate charges — separate correctness SLI).
2. **Measurement points:** (a) LB/gateway metrics (authoritative for traffic received), (b) client SDK telemetry or partner-reported errors (what failed before reaching us), (c) **blackbox synthetic** test-mode transactions every minute from 3+ regions (low-traffic baseline, DNS/cert coverage).
3. **SLO:** e.g. 99.95% over rolling 30 days ⇒ error budget 0.05% ≈ 21.6 minutes of full outage-equivalent or 0.05% of requests failing (≈ 5,000 failures per 10 M requests).
4. **Why uptime% isn't enough:** a 100% "up" service that fails 2% of requests (one bad shard, a failing payment method) has perfect ping-uptime but terrible user impact; also traffic-weighted: a 5-minute outage at peak hurts far more than 5 minutes at 3 am; time-based also can't express *partial/slow* failures.
5. **Reporting:** burn-rate alerts internally; monthly SLO report with per-customer/regional breakdown; SLA (contractual) is looser than SLO (internal target) — e.g. SLA 99.9%, SLO 99.95%.
6. **Dependencies:** compose via serial maths: API 99.99% × PSP 99.95% × DB 99.99% ≈ 99.93% → set realistic SLOs and add fallbacks (secondary PSP) to improve.

**Follow-ups.** *"What about planned maintenance?"* — Count it in the SLI for user-facing (honesty) or exclude per SLA terms; prefer zero-downtime deployments. *"Low traffic at night?"* — Request-based SLI noisy; synthetic probes and longer windows smooth it. *"Per-customer availability?"* — Compute SLI per tenant tier to catch noisy-neighbour or single-customer failures hidden by global averages.

### Q: "p99 latency doubled from 300 ms to 600 ms while p50 stayed at 40 ms. Walk through your investigation."

**Model answer.**
1. **Scope the tail:** which endpoints/routes, regions, instances, customers, times? Compare p99 per instance (using histograms): is it *one* bad instance (bad node, noisy neighbour, GC) or fleet-wide?
2. **Correlate with changes:** deploy, config flag, traffic mix change, dependency change, autoscaling event, cron job, cache flush.
3. **Break down by trace:** pull exemplar slow traces (trace-ID exemplars linked from the histogram) and see *which span* dominates: DB query, cache miss, downstream call, queueing before handler, lock wait, retry.
4. **Check typical tail causes:** GC/stop-the-world pauses (GC metrics), **cold caches** or low hit ratio, **hot partition/shard**, slow dependency p99 (fan-out amplifies: 20 calls → 18% chance one hits p99), connection-pool wait, CPU throttling (cgroup limits), **retries/timeouts** inflating latency, network (retransmits, cross-AZ), lock contention, large payload outliers, autoscaler lag.
5. **Check saturation:** pool queues, thread pools, disk latency, event-loop lag; USE method per resource.
6. **Mitigate:** roll back the change, shed/limit offender, add capacity, hedged requests for idempotent reads (with budget), cache, fix the slow query; **verify** via histograms after.
7. **Prevent:** SLO alert on latency SLI (% requests < 300 ms), performance tests in CI, exemplars, continuous profiling.

**Follow-ups.** *"Why is p50 unchanged?"* — Only a minority of requests are affected (e.g. those hitting the slow path, one shard, or GC pauses); the mean/p50 mask it, which is why alerts must be percentile- or SLI-based. *"How would you prove it's the dependency?"* — Trace spans plus dependency-side metrics, compare with their SLI, test with fault injection.

## 11. Interviewer's perspective

- **Probing:** do you think in **user-visible symptoms**, distributions and saturation — and know the **failure modes of monitoring itself** (flapping probes, correlated readiness, averaged percentiles)?
- 🟢 **Green flags:** distinguishes liveness/readiness; uses RED/USE/golden signals unprompted; request-based SLI with a defined "good"; histograms and percentiles; synthetic multi-region probes; alerts on symptoms with runbooks; mentions saturation, tail latency, detection-time maths; monitors the monitors.
- 🔴 **Red flags:** "monitor CPU and memory"; average latency only; single `/health` that returns 200 or checks everything; alert on every metric; no mention of users; no idea how LB removes bad nodes; averaging percentiles.
- **Follow-up chain:** *How do you know a node is bad?* → *How fast?* → *What if the check itself causes harm?* → *How do you measure availability?* → *What would you page on?* → *p99 doubled—now what?* → *How do you know monitoring works?*

## 12. Cheat sheet

- **Liveness** = restart if wedged (no deps). **Readiness** = take traffic? **Startup** = still booting.
- **Detection time ≈ probe interval × failure threshold** (+ timeout, + propagation).
- **Availability SLI = good ÷ valid requests**; measure inside **and** outside (multi-region synthetics).
- **Use histograms**; **never average percentiles**; averages hide tails; fan-out amplifies tails (`1 − 0.99^N`).
- **RED** for services, **USE** for resources, **Golden Signals** = latency, traffic, errors, saturation.
- **Saturation leads, errors lag** — alert before the cliff.
- **Page on symptoms, debug with causes**; black-box for paging, white-box for diagnosis.
- Alert on **absence of data**; run a **dead-man's switch**; monitoring must be more available than the system.
- Bound **label cardinality**; align histogram buckets to the SLO threshold.

## 13. Further reading

- [Google SRE Book — Monitoring Distributed Systems](https://sre.google/sre-book/monitoring-distributed-systems/)
- [Prometheus docs — Histograms and summaries](https://prometheus.io/docs/practices/histograms/) and [Blackbox exporter](https://github.com/prometheus/blackbox_exporter)
- [Kubernetes — Configure liveness, readiness and startup probes](https://kubernetes.io/docs/tasks/configure-pod-container/configure-liveness-readiness-startup-probes/)
- Brendan Gregg — [The USE Method](https://www.brendangregg.com/usemethod.html) · Tom Wilkie — [The RED Method](https://grafana.com/blog/2018/08/02/the-red-method-how-to-instrument-your-services/)
- Dean & Barroso — [The Tail at Scale](https://research.google/pubs/the-tail-at-scale/)
- [Azure — Health Endpoint Monitoring pattern](https://learn.microsoft.com/en-us/azure/architecture/patterns/health-endpoint-monitoring) and [Monitoring and diagnostics guidance](https://learn.microsoft.com/en-us/azure/architecture/best-practices/monitoring)
- Gil Tene — [How NOT to Measure Latency](https://www.youtube.com/watch?v=lJ8ydIuPFeU) (coordinated omission)
- Related: [Security & usage monitoring](02-security-and-usage-monitoring.md) · [Instrumentation, visualization & alerts](03-instrumentation-visualization-alerts.md) · [Availability in numbers](../02-cap-consistency-availability/05-availability-in-numbers.md) · [Module README](README.md)
