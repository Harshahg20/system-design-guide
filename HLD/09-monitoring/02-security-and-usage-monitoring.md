# Security & Usage Monitoring

> **Roadmap node(s):** Security Monitoring · Usage Monitoring · **Level:** Intermediate–Advanced · **Read time:** ~28 min
> **Prerequisites:** [Health, Availability & Performance Monitoring](01-health-availability-performance-monitoring.md), [Security patterns](../11-reliability-resiliency-security/03-security-patterns.md), [Message Queues](../07-asynchronism/01-message-queues.md)

## 1. TL;DR

- **Security monitoring** = collecting and analysing signals that reveal **attacks, abuse, misconfiguration and insider misuse**: authentication/authorisation events, privileged actions, data access, config/IAM changes, network anomalies, WAF/IDS hits, secret access, and supply-chain events. Goal: **detect fast (low MTTD), respond fast (low MTTR), and prove what happened (audit)**.
- Core building blocks: **structured security/audit logs** (who/what/when/where/result), a central **SIEM** (Splunk, Elastic Security, Microsoft Sentinel, Chronicle, Wazuh), **detection rules** (brute force, impossible travel, privilege escalation, mass export), **WAF/IDS/EDR**, **cloud audit trails** (CloudTrail, Azure Activity Log, GCP Audit Logs), **tamper-evident, access-controlled retention**.
- **Usage monitoring** = tracking **how the system and its features are consumed**: API calls per tenant, storage/bandwidth, feature adoption, DAU/MAU, quota consumption, cost. It powers **billing/metering, quotas and rate limits, capacity planning, product decisions and FinOps**.
- Metering pipelines must be **idempotent, auditable, event-time-aware (late data) and reconcilable** — a billing error is a business incident. (At-least-once events + dedupe by `event_id`.)
- Both disciplines depend on **good instrumentation and bounded cardinality** (see [03](03-instrumentation-visualization-alerts.md)); both need **alert tuning** (security: false positives drown real attacks; usage: noisy per-tenant thresholds) and **runbooks**.
- Keep **PII/secrets out of logs**, protect logs from tampering, and separate **security telemetry** (long retention, restricted) from **debug logs** (short retention, broad access).

## 2. Why this matters in interviews

*"How would you detect credential stuffing / account takeover?"*, *"Design audit logging"*, *"How do you meter API usage for billing?"*, *"How do you enforce per-tenant quotas?"*, *"How do you forecast capacity?"*. These show up in [rate limiter](../13-case-studies/03-rate-limiter.md), [payment system](../13-case-studies/20-payment-system.md), [metrics/logging system](../13-case-studies/26-metrics-logging-monitoring-system.md), [ad click aggregation](../13-case-studies/36-ad-click-aggregation.md) and multi-tenant SaaS designs. Interviewers look for **threat-oriented thinking** (what are the attacks? what signals reveal them?) and **correctness in metering** (idempotency, late events, reconciliation) — both senior-level differentiators.

## 3. Core concepts (from first principles)

### 3.1 Security monitoring

**Mindset:** assume breach. Prevention (authN/authZ, encryption, patching — see [security patterns](../11-reliability-resiliency-security/03-security-patterns.md)) will sometimes fail; monitoring is the **detective control** that limits blast radius and dwell time. Industry reports commonly show attacker dwell times of days to weeks; faster detection = smaller damage.

**Detective vs preventive vs corrective controls:**

| Type | Examples |
|---|---|
| Preventive | MFA, least privilege, WAF blocking, network segmentation, input validation, rate limiting |
| **Detective** | Log analysis, SIEM alerts, IDS, anomaly detection, file-integrity monitoring, honeytokens, audit reviews |
| Corrective | Auto-block IP, revoke tokens, isolate host, rotate secrets, incident runbooks (SOAR) |

#### What to monitor (signal catalogue)

| Domain | Signals | Example detections |
|---|---|---|
| **Authentication** | Login success/failure, MFA failures/bypass, password resets, token issuance, session creation, new device/geo | Brute force (N failures per account/IP/window), **password spraying** (few attempts × many accounts), credential stuffing (high failure ratio from many IPs/botnets), impossible travel, login after many failures, MFA fatigue (repeated push prompts) |
| **Authorisation** | 403/401 spikes, role/permission changes, access-denied by resource | Privilege escalation (user added to admin), IDOR scans (sequential ID access across tenants), unusual deny rates |
| **Data access** | Reads/exports of sensitive tables, bulk downloads, query volume per principal, S3 object access | Mass export, off-hours bulk read, service account reading unrelated data → exfiltration |
| **Admin / config changes** | IAM policy edits, security group changes, key creation, feature-flag/WAF changes, CI/CD pipeline edits | Public bucket created, MFA disabled, new access key for root, audit logging turned off |
| **Network** | VPC/NetFlow logs, DNS queries, egress volume/destinations, TLS anomalies, DDoS indicators | Beaconing to rare domains, large egress to unknown IP, port scans, SYN/HTTP floods |
| **Application/WAF** | OWASP-style attack signatures (SQLi, XSS, path traversal), 4xx/5xx patterns, bot scores | Spike in blocked SQLi payloads, scanner user-agents, abnormal request shapes |
| **Host / container** | Process execution, file integrity, shell in container, privilege changes (EDR/Falco/auditd) | Reverse shell, crypto-miner CPU pattern, container running as root spawning shell |
| **Secrets & keys** | Secrets manager access, KMS decrypt calls, key rotation | Secret read from unusual identity/location, sudden decrypt volume |
| **Supply chain** | Dependency changes, image provenance, CI secrets use | New dependency with typosquat name, unsigned image deployed |

#### Audit logs: what a good security event contains

**Who** (actor: user/service identity, tenant, auth method, source IP, user agent, device), **what** (action, resource, parameters — *not* secrets/PII values), **when** (UTC timestamp, synchronised clocks via NTP), **where** (service/host/region, request/trace ID), **outcome** (success/failure/reason), **context** (before/after for config changes). Emit **structured JSON** with a stable schema (e.g. OCSF/ECS/CEF). Log **decisions** at authorisation points, not just HTTP access logs.

Properties: **append-only / tamper-evident** (hash chains, WORM storage like S3 Object Lock, signed logs, forwarded off-host immediately), **access-controlled** (admins can't erase their own trail), **complete** (no sampling for security events), **time-synchronised**, **retained** per policy (e.g. PCI DSS asks for at least 12 months with 3 months immediately available; SOC 2/ISO 27001/HIPAA/GDPR have their own expectations — verify the current standard for your case).

#### Pipeline

```mermaid
flowchart LR
    A["Apps / API gateway (audit + auth events)"] --> COL["Collectors (OTel Collector, Fluent Bit, Filebeat)"]
    B["Cloud trails (CloudTrail, Activity Log)"] --> COL
    C["WAF / IDS / EDR / DNS / VPC flow"] --> COL
    COL --> BUS["Buffer (Kafka / Kinesis)"]
    BUS --> SIEM[("SIEM / data lake (index + long retention WORM)")]
    SIEM --> RULES["Detection engine (rules, correlation, UEBA/ML)"]
    RULES --> ALERT["Alert triage (dedupe, severity, enrich with asset + user context)"]
    ALERT --> SOAR["SOAR / on-call (auto-block, ticket, page)"]
    SIEM --> HUNT["Threat hunting + forensics + compliance reports"]
```

Using a buffer/bus ([Kafka](../07-asynchronism/05-kafka-and-event-streaming.md)) protects the pipeline from bursts and allows replay when new detection rules are deployed.

#### Detection techniques

- **Rule/threshold-based** (known bad): "≥5 failed logins/min/IP". Cheap, explainable; evaded by slow-and-low attacks.
- **Correlation** (multi-event): failed logins ➜ success ➜ new MFA device ➜ mass export within 30 min = likely account takeover. Chains map to **MITRE ATT&CK** tactics (initial access → persistence → exfiltration).
- **Statistical / baseline anomaly** (z-score, EWMA, seasonal baselines, peer-group comparison): request rate, data volume per user, new geography. Needs baselines per entity; prone to false positives.
- **UEBA / ML** (user and entity behaviour analytics): clustering, isolation forests; treat as signal enrichment, not sole alert source.
- **Deception**: **honeytokens/canary credentials** and honeypot tables/buckets — any touch is a high-fidelity alert (almost zero false positives).
- **Threat intelligence**: known-bad IPs/domains/hashes; low-confidence on its own.
- **Preventive-detective loop:** every alert should map to a **response action** (block, step-up auth, revoke session, notify user).

#### Alert quality

- Optimise **precision on pages**, recall on dashboards/hunting. A SOC drowning in false positives will miss the real one (alert fatigue, see [03](03-instrumentation-visualization-alerts.md)).
- Track **MTTD** (mean time to detect), **MTTR/MTTC** (respond/contain), alert **precision**, and the **% of alerts with a runbook**.
- **Enrich** alerts (user's role, device, previous geo, asset criticality) so the first responder can decide quickly.
- Detection-as-code: version-controlled rules, tests with replayed attack logs, peer review, ATT&CK coverage map.

#### Operational & privacy considerations

- **Never log secrets** (passwords, tokens, API keys, full card numbers) or raw PII — mask/hash/tokenise; scrub at the collector; separate *security* logs (restricted access, longer retention) from *debug* logs.
- **Log injection**: sanitise newline/control characters; use structured logging.
- **Cost control**: tier hot/warm/cold storage; sample *debug* not *security*; filter noisy health-check lines before indexing.
- **Monitor the monitoring**: alert if log sources go silent (an attacker disabling logging is itself an alert — "audit trail stopped" is a P1).
- **Edge defences feed monitoring**: WAF/rate-limit/bot-management metrics ([API gateway](../04-load-balancing-and-app-layer/05-api-gateway.md), [rate limiter](../13-case-studies/03-rate-limiter.md)); DDoS indicators (traffic spikes by ASN/geo, SYN/HTTP floods, abnormal request/URL entropy).

### 3.2 Usage monitoring

**Definition:** measuring *consumption* of the system by users, tenants, features and infrastructure — distinct from *health* (is it working?) and *performance* (how fast?). Usage answers: **who uses what, how much, how often, at what cost.**

| Use case | Metrics | Consumers |
|---|---|---|
| **Metering & billing** | Billable units per tenant (API calls, GB-months, compute-seconds, seats, messages sent) | Finance, billing system, customers |
| **Quotas & rate limits** | Current consumption vs plan limits per tenant/API key/endpoint | API gateway, entitlement service |
| **Capacity planning** | Resource utilisation trends, peak/average ratios, growth rate, headroom | SRE, platform |
| **Cost / FinOps** | Cost per tenant/feature/service (showback/chargeback), unit economics | Engineering leadership, finance |
| **Product analytics** | DAU/WAU/MAU, retention, funnel conversion, feature adoption | Product, growth |
| **Abuse & fairness** | Top consumers, anomalous consumption, [noisy neighbours](../08-performance-antipatterns/02-compute-and-resource-antipatterns.md) | Trust & safety, SRE |
| **Deprecation & roadmap** | Calls per API version, clients on old SDKs | API owners |

**Characteristics:** typically **high cardinality** (per tenant × per feature × per endpoint), needs **dimensions** (tenant, plan, region, SKU), **exactness** for billing but **approximation** for analytics (HyperLogLog for distinct users, sampling), and **retention** for months/years (billing disputes, trend analysis).

#### Metering pipeline (billing-grade)

```mermaid
flowchart LR
    GW["API gateway / services (emit usage events with event_id, tenant, units, event_time)"] --> OB["Local buffer / outbox"]
    OB --> K["Kafka usage-events (partition by tenant)"]
    K --> DEDUP["Stream processor: dedupe by event_id, validate, enrich plan/SKU"]
    DEDUP --> AGG["Windowed aggregation (event time, tolerate late events)"]
    AGG --> STORE[("Usage store: raw events (immutable) + hourly/daily rollups")]
    STORE --> BILL["Billing / invoicing"]
    STORE --> QUOTA["Entitlement: quota counters + alerts"]
    STORE --> DASH["Customer usage dashboard"]
    STORE --> REC["Reconciliation job: gateway counts vs metered vs invoiced"]
```

Design rules:

1. **Emit events, not just counters**, for billable usage: an immutable record `{event_id, tenant, sku, quantity, event_time, source}` lets you recompute, audit and fix. Pre-aggregated counters can't be corrected.
2. **Idempotency:** at-least-once delivery means duplicates; dedupe by `event_id` within a retention window ([idempotent operations](../07-asynchronism/04-idempotent-operations.md)). Producer-side outbox prevents loss.
3. **Event time vs processing time:** assign usage to the hour it *happened*; allow a **lateness window** (e.g. 24–72 h) before closing the billing period; late-after-close events become adjustments on the next invoice.
4. **Reconciliation:** compare independent sources (edge logs vs metering totals vs billing) daily; alert on drift > 0.1%.
5. **Two-speed paths:** *real-time approximate* counters (Redis `INCR` with TTL windows) for quota enforcement and customer dashboards; *slow exact* pipeline for invoicing.
6. **Quota enforcement vs measurement:** enforcement must be fast and local (gateway rate limiter/token bucket — [rate limiter](../13-case-studies/03-rate-limiter.md)); measurement can lag. Decide fail-open vs fail-closed when the counter store is down.
7. **Cardinality discipline:** don't put `tenant_id` as a Prometheus label if you have 100k tenants — send usage to an analytics store (ClickHouse, BigQuery, Druid, Pinot) instead of the metrics TSDB.
8. **Privacy:** usage analytics often touches personal data — aggregate, anonymise, honour consent/retention (GDPR).

#### Capacity planning from usage

- Track **utilisation + growth**: e.g. storage +7 GB/day on 800 GB limit. **Linear/seasonal regression** to forecast time-to-exhaustion; alert when forecast < lead time to procure (e.g. 30 days).
- **Peak-to-average ratio** (e.g. 3×) and **N+1 / N+2 headroom** (survive losing one AZ), plus **launch events** (marketing spikes).
- Size to **saturation points** found by load tests (the knee in the latency curve), not to theoretical limits; keep utilisation targets (e.g. CPU 50–60% at peak so that a failure doesn't overload survivors).
- Tie to [back-of-envelope estimation](../01-foundations/05-back-of-envelope-estimation.md) in design interviews: QPS × payload × retention = storage/bandwidth.

## 4. How it works

### 4.1 Security detection flow (account takeover example)

```mermaid
sequenceDiagram
    participant A as Attacker (botnet)
    participant API as Auth API
    participant L as Audit log pipeline
    participant D as Detection engine
    participant R as Response (SOAR)
    participant U as User / SOC
    A->>API: 10,000 login attempts across 4,000 IPs (leaked credentials)
    API->>L: auth_failed {user, ip, ua, reason}
    API->>L: auth_success {user=alice, ip=203.0.113.9, new_device=true}
    L->>D: stream events
    D->>D: rule: failure ratio >30% over 5 min (global) => CREDENTIAL_STUFFING (medium)
    D->>D: correlation: success after >=5 failures + new device + password reset email change => ATO (high)
    D->>R: alert with context (user, ip, geo, velocity)
    R->>API: revoke sessions, force MFA, block ASN / challenge CAPTCHA
    R->>U: notify user + open incident ticket
```

### 4.2 Defence-in-depth feedback loop

```mermaid
flowchart LR
    P["Prevent: MFA, rate limit, WAF, least privilege"] --> M["Monitor: audit logs, anomaly, honeytokens"]
    M --> RSP["Respond: block, revoke, isolate (runbooks, SOAR)"]
    RSP --> L["Learn: postmortem, new detections"]
    L --> P
```

### 4.3 Usage event lifecycle (late data)

```mermaid
sequenceDiagram
    participant S as Service
    participant K as Kafka
    participant P as Processor
    participant W as Hourly window (hour 14)
    S->>K: usage{id=e1, t=14:59:58, qty=1}
    K->>P: deliver (arrives 15:00:07)
    P->>W: add to hour 14 (event time)
    K->>P: redelivery of e1 (duplicate)
    P->>P: seen(e1) => drop
    S->>K: usage{id=e9, t=14:30, qty=3} (delayed by network, arrives 16:10)
    K->>P: deliver
    P->>W: still within lateness window => add to hour 14, re-emit rollup
```

## 5. Real-world examples

- **AWS CloudTrail + GuardDuty + Security Hub**: API-level audit trail with managed threat detection (anomalous API calls, crypto-mining, exfil); org-wide trails sent to a locked-down log-archive account with S3 Object Lock.
- **Google (BeyondCorp / Chronicle)** and **Microsoft Sentinel** provide cloud-scale SIEM/SOAR; **Netflix** open-sourced **Security Monkey / Repokid** (config/IAM monitoring, least privilege) and publishes detection engineering practices; **Cloudflare** and **Akamai** surface DDoS and bot analytics at the edge.
- **GitHub** audit logs and **Slack/Okta** security events feed customers' SIEMs; **Okta/Auth0** expose attack-protection signals (breached password detection, suspicious IP throttling, bot detection).
- **Stripe** (and most API businesses) meter usage with immutable events and idempotency; **Stripe Billing usage records** and **AWS Marketplace Metering** formalise the "report usage events with idempotency keys" model; **Snowflake/Datadog** bill on metered consumption with detailed usage dashboards.
- **Twilio/OpenAI-style APIs** enforce per-key rate and token quotas with tiered limits and show real-time usage dashboards.
- **FinOps Foundation** practices (tagging, showback/chargeback, unit economics) standardise cost usage monitoring across cloud providers.

## 6. Hands-on example

### 6.1 Runnable: auth-event detection rules, anomaly detection and a tamper-evident audit log

Run `python3 security_demo.py` (standard library only). It demonstrates **brute force**, **password spraying**, **compromise-after-failures** correlation, a **z-score anomaly** on request rate, and a **hash-chained audit log** that detects tampering.

```python
import hashlib
import json
import statistics
from collections import defaultdict, deque


# ---------- 1) Detection rules over an authentication event stream ----------
def detect(events, window=60, fail_threshold=5, spray_users=4):
    """events: (ts_seconds, ip, user, success). Returns alerts (ts, rule, detail)."""
    alerts = []
    fails_by_ip = defaultdict(deque)             # ip -> deque[(ts, user)]
    fail_streak = defaultdict(int)               # (ip, user) -> consecutive failures
    for ts, ip, user, ok in sorted(events):
        dq = fails_by_ip[ip]
        while dq and ts - dq[0][0] > window:     # slide the window
            dq.popleft()
        if not ok:
            dq.append((ts, user))
            fail_streak[(ip, user)] += 1
            same_user = sum(1 for _, u in dq if u == user)
            users = {u for _, u in dq}
            if same_user == fail_threshold:
                alerts.append((ts, "BRUTE_FORCE", f"{ip} failed {same_user}x for user={user} in {window}s"))
            if len(users) == spray_users:
                alerts.append((ts, "PASSWORD_SPRAY", f"{ip} failed for {len(users)} distinct users in {window}s"))
        else:
            if fail_streak[(ip, user)] >= fail_threshold:
                alerts.append((ts, "POSSIBLE_COMPROMISE", f"login SUCCESS for {user} from {ip} after "
                                                          f"{fail_streak[(ip, user)]} failures"))
            fail_streak[(ip, user)] = 0
    return alerts


# ---------- 2) Statistical anomaly detection on request rate (z-score vs trailing baseline) ----------
def rate_anomalies(series, baseline_n=24, z_threshold=4.0):
    out = []
    for i in range(baseline_n, len(series)):
        base = series[i - baseline_n:i]
        mu, sd = statistics.mean(base), statistics.pstdev(base) or 1.0
        z = (series[i] - mu) / sd
        if abs(z) >= z_threshold:
            out.append((i, series[i], round(z, 1)))
    return out


# ---------- 3) Tamper-evident audit log (hash chain) ----------
class AuditLog:
    def __init__(self):
        self.entries = []
        self._prev = "0" * 64

    def append(self, actor, action, resource):
        body = {"actor": actor, "action": action, "resource": resource, "prev": self._prev}
        digest = hashlib.sha256(json.dumps(body, sort_keys=True).encode()).hexdigest()
        self.entries.append({**body, "hash": digest})
        self._prev = digest

    def verify(self):
        prev = "0" * 64
        for i, e in enumerate(self.entries):
            body = {k: e[k] for k in ("actor", "action", "resource", "prev")}
            if e["prev"] != prev or hashlib.sha256(json.dumps(body, sort_keys=True).encode()).hexdigest() != e["hash"]:
                return False, i
            prev = e["hash"]
        return True, None


if __name__ == "__main__":
    events = []
    t = 1000
    for i in range(6):                                            # brute force one account
        events.append((t + i * 5, "203.0.113.9", "alice", False))
    events.append((t + 40, "203.0.113.9", "alice", True))         # ...then succeeds
    for i, u in enumerate(["bob", "carol", "dave", "erin", "frank"]):   # spray: one password, many users
        events.append((t + 100 + i * 3, "198.51.100.7", u, False))
    events += [(t + 200, "192.0.2.1", "gina", False), (t + 210, "192.0.2.1", "gina", True)]  # normal typo
    print("== auth detections ==")
    for a in detect(events):
        print(a)

    normal = [100, 104, 98, 101, 99, 103, 97, 102, 100, 105, 99, 98, 101, 100, 103, 102, 99, 100, 104, 101,
              98, 100, 102, 99]
    print("\n== request-rate anomalies (z-score vs trailing baseline) ==")
    print(rate_anomalies(normal + [101, 103, 480, 100]))

    log = AuditLog()
    for a, act, res in [("alice", "READ", "customers/42"), ("bob", "UPDATE", "roles/admin"),
                        ("alice", "EXPORT", "customers/*")]:
        log.append(a, act, res)
    print("\n== audit log ==", "intact:", log.verify())
    log.entries[1]["actor"] = "mallory"                           # attacker rewrites history
    print("after tampering:", log.verify())
```

Output:

```text
== auth detections ==
(1020, 'BRUTE_FORCE', '203.0.113.9 failed 5x for user=alice in 60s')
(1040, 'POSSIBLE_COMPROMISE', 'login SUCCESS for alice from 203.0.113.9 after 6 failures')
(1109, 'PASSWORD_SPRAY', '198.51.100.7 failed for 4 distinct users in 60s')

== request-rate anomalies (z-score vs trailing baseline) ==
[(26, 480, 186.2)]

== audit log ==  intact: (True, None)
after tampering: (False, 1)
```
Note the single typo-then-success by `gina` produces **no alert** — precision matters. In production you'd also key rules per account (not only per IP, since botnets rotate IPs), add global failure-ratio rules for credential stuffing, and use a streaming engine (Flink, Kafka Streams, SIEM correlation rules) rather than in-memory dicts.

### 6.2 Runnable: idempotent usage metering, late events, quota check, capacity forecast

Run `python3 usage_demo.py` (Python 3.10+ for `statistics.linear_regression`).

```python
from collections import defaultdict
from statistics import linear_regression

PLAN_LIMITS = {"free": 1_000, "pro": 50_000}          # API calls per hour


class UsageMeter:
    """Idempotent usage ingestion + hourly tumbling windows + quota checks."""

    def __init__(self, plans):
        self.plans = plans                              # tenant -> plan
        self.seen = set()                               # dedupe on event_id (bounded TTL store in real life)
        self.hourly = defaultdict(int)                  # (tenant, hour) -> units
        self.duplicates = 0

    def ingest(self, event):
        if event["event_id"] in self.seen:              # at-least-once delivery => duplicates are normal
            self.duplicates += 1
            return
        self.seen.add(event["event_id"])
        hour = event["ts"] // 3600                      # event time (not arrival time) => late events land correctly
        self.hourly[(event["tenant"], hour)] += event["units"]

    def over_quota(self, tenant, hour):
        return self.hourly[(tenant, hour)] > PLAN_LIMITS[self.plans[tenant]]


def forecast_days_until(limit, daily_usage_gb):
    xs = list(range(len(daily_usage_gb)))
    slope, intercept = linear_regression(xs, daily_usage_gb)
    if slope <= 0:
        return None
    return (limit - intercept) / slope - xs[-1]


if __name__ == "__main__":
    m = UsageMeter({"acme": "free", "globex": "pro"})
    evts = [{"event_id": f"e{i}", "tenant": "acme", "units": 100, "ts": 7200 + i} for i in range(11)]
    evts += [{"event_id": "g1", "tenant": "globex", "units": 20_000, "ts": 7300}]
    for e in evts + evts[:3]:                           # 3 redelivered duplicates
        m.ingest(e)
    m.ingest({"event_id": "late1", "tenant": "acme", "units": 50, "ts": 3700})   # late event for hour 1
    print("duplicates dropped:", m.duplicates)
    print("acme hour 2 usage:", m.hourly[("acme", 2)], "over quota (free=1000)?", m.over_quota("acme", 2))
    print("acme hour 1 usage (late event):", m.hourly[("acme", 1)])
    print("globex hour 2 usage:", m.hourly[("globex", 2)], "over quota (pro=50000)?", m.over_quota("globex", 2))

    disk = [410, 418, 423, 431, 440, 446, 455, 462, 470, 477]      # GB used, daily samples
    days = forecast_days_until(800, disk)
    print(f"disk grows ~{(disk[-1] - disk[0]) / (len(disk) - 1):.1f} GB/day -> ~{days:.0f} days until 800 GB")
```

Output:

```text
duplicates dropped: 3
acme hour 2 usage: 1100 over quota (free=1000)? True
acme hour 1 usage (late event): 50
globex hour 2 usage: 20000 over quota (pro=50000)? False
disk grows ~7.4 GB/day -> ~43 days until 800 GB
```

### 6.3 Detection and metering in config (real-world flavours)

```yaml
# Falco rule (container runtime security): shell spawned in a container
- rule: Terminal shell in container
  desc: A shell was spawned in a container with an attached terminal
  condition: spawned_process and container and shell_procs and proc.tty != 0
  output: "Shell in container (user=%user.name container=%container.name cmd=%proc.cmdline)"
  priority: WARNING
```

```sql
-- SIEM-style query: password spraying (one IP, many accounts, few attempts each) - generic SQL flavour
SELECT src_ip, COUNT(DISTINCT username) AS users, COUNT(*) AS attempts
FROM auth_events
WHERE outcome = 'FAILURE' AND ts > now() - interval '10 minutes'
GROUP BY src_ip
HAVING COUNT(DISTINCT username) >= 20 AND COUNT(*) / COUNT(DISTINCT username) <= 3;

-- Usage rollup (hourly) with idempotent upsert from the stream processor
INSERT INTO usage_hourly (tenant_id, sku, hour_start, units)
SELECT tenant_id, sku, date_trunc('hour', event_time), SUM(quantity)
FROM usage_events_dedup WHERE ingest_batch = $1
GROUP BY 1, 2, 3
ON CONFLICT (tenant_id, sku, hour_start) DO UPDATE SET units = EXCLUDED.units;   -- recompute from raw, not +=
```

```promql
# Prometheus: failed-login ratio (global) and per-endpoint 401/403 anomaly signals
sum(rate(auth_attempts_total{outcome="failure"}[5m])) / sum(rate(auth_attempts_total[5m])) > 0.3
sum(rate(http_requests_total{status=~"401|403"}[5m])) by (route) > 5 * sum(rate(http_requests_total{status=~"401|403"}[5m] offset 1d)) by (route)
```

### 6.4 Back-of-envelope numbers

- **Audit log volume:** 2,000 req/s × 1 audit event × 500 B ≈ 1 MB/s ≈ **86 GB/day**; retain 12 months hot-cold tiered ≈ 31 TB raw (compression 5–10× → 3–6 TB). Budget it.
- **Brute-force economics:** an attacker testing 1,000 passwords/min on one account is stopped by lockout/step-up after ~5 attempts; distributed across 10k IPs at 1 attempt/hour each is invisible to per-IP rules — hence **per-account**, **global ratio** and **breached-password** checks.
- **Metering cardinality:** 50k tenants × 20 SKUs × 24 hours = 24M rollup rows/day (≈ 2 GB/day at ~80 B/row) — fine in a columnar store, fatal as Prometheus label combinations.
- **Quota counters:** per-tenant token bucket in Redis: 1 key per tenant+API (~100 bytes) → 1M keys ≈ 100 MB; 100k checks/s is easily within a Redis cluster.

## 7. Trade-offs & decision guide

| Decision | Option A | Option B | Guidance |
|---|---|---|---|
| Detection style | Rules (explainable, cheap) | ML/UEBA (finds unknowns, noisy) | Rules for known TTPs, ML for enrichment/hunting; always measure precision |
| Block vs alert | Auto-block (fast, risk of false-positive lockouts) | Alert/human review | Auto-block high-confidence (honeytoken, known bad); step-up/challenge for medium; alert for low |
| Log everything vs selective | Full fidelity (costly, forensics-ready) | Sampled/filtered (cheap, gaps) | Never sample security/audit events; sample debug; tier storage |
| Central SIEM vs per-service | Central correlation | Local logs | Central for correlation and tamper resistance; keep local fallback |
| Usage counters | Real-time approximate (Redis) | Exact event pipeline | Both: approximate for enforcement/dashboards, exact for billing |
| Metering store | TSDB (Prometheus) | Columnar/OLAP (ClickHouse, BigQuery, Druid) | OLAP for per-tenant high-cardinality; TSDB for infra metrics |
| Quota failure mode | Fail-open (availability) | Fail-closed (protect) | Free tier/read endpoints fail-open; expensive/abuse-prone endpoints fail-closed with local fallback limits |
| Usage granularity | Per-event raw | Pre-aggregated | Keep raw for audit (cheap storage), aggregate for serving |
| Capacity forecast | Linear | Seasonal (Holt-Winters/Prophet) | Linear for steady growth; seasonal for weekly/yearly cycles; add event multipliers |

## 8. Common pitfalls & anti-patterns

- ❌ **Logging secrets/PII** (passwords in failed-login logs, tokens in URLs, full card data) — monitoring becomes the breach.
- ❌ **Audit logs writable by the actors being audited**; no off-host copy; no integrity protection.
- ❌ **Only per-IP rules** (botnets rotate IPs) or **only per-account** (spraying evades) — need both plus global ratios.
- ❌ **Alert on every WAF block** → thousands of low-value alerts; tune, aggregate, escalate on correlation.
- ❌ **No "logging stopped" detection** — silent blind spots.
- ❌ **Clocks not synchronised** → can't correlate across systems; ordering lies.
- ❌ **Billing from non-idempotent counters** with no raw events; double-counting on retries, no reconciliation.
- ❌ **Processing-time bucketing** for usage → events land in the wrong billing period.
- ❌ **Tenant ID as a metrics label** at high cardinality → TSDB outage.
- ❌ **Quota enforcement in the slow pipeline** (lag lets tenants blow limits) or **enforcement without measurement** (can't explain bills).
- ❌ **Capacity planning on averages** rather than peaks, ignoring failure headroom (N+1).
- ❌ **Treating usage data as non-sensitive** — privacy/regulatory obligations apply.
- ❌ **Security alerts without runbooks/owners**; findings that nobody triages.

## 9. Interview question bank

| # | Question | Level | Where it shows up | What a strong answer covers |
|---|---|---|---|---|
| 1 | What is security monitoring and how does it differ from preventive security? | Beginner | Security design | Detective controls, assume breach, MTTD/MTTR |
| 2 | What would you log for security/audit purposes? | Intermediate | Audit logging | Who/what/when/where/outcome, structured, no secrets, tamper-evident, retention |
| 3 | How do you detect brute force vs credential stuffing vs password spraying? | Intermediate | Auth systems | Per-account, per-IP, global failure ratio, distinct-user counts, breached-password, CAPTCHA/MFA |
| 4 | Design audit logging for a multi-tenant SaaS | Advanced | HLD | Schema, pipeline, immutability (WORM/hash chain), tenant access to own logs, retention, volume maths |
| 5 | How do you prevent tampering with logs? | Intermediate | Security | Off-host shipping, append-only/WORM, hash chaining/signing, separate account/permissions |
| 6 | What is a SIEM? How do alerts get triaged? | Intermediate | SOC concepts | Collection, normalisation, correlation, enrichment, severity, SOAR |
| 7 | How do you keep security alert noise low? | Intermediate | Alert design | Precision focus, correlation, thresholds, suppression, honeytokens, tuning loop |
| 8 | How would you detect data exfiltration? | Advanced | Security | Volume/baseline per principal, egress monitoring, DLP, honeytokens, unusual access patterns |
| 9 | How do you detect an insider or a compromised service account? | Advanced | Security | Peer-group baselines, least privilege, access graph, off-hours/odd resources, KMS/secret access logs |
| 10 | What is usage monitoring and why separate from performance monitoring? | Beginner | Concept | Consumption vs health; billing, quotas, capacity, product |
| 11 | Design a usage metering & billing pipeline for an API product | Advanced | HLD | Event model, idempotency, event-time windows, late data, reconciliation, rollups, quotas |
| 12 | How do you enforce quotas in real time without hurting latency? | Advanced | Rate limiter | Local token bucket + async sync, Redis counters, fail-open/closed, eventual accuracy |
| 13 | How do you forecast capacity? | Intermediate | SRE | Growth trend, seasonality, peak ratio, headroom/N+1, lead time, load-test knees |
| 14 | Why not store per-tenant usage as Prometheus metrics? | Intermediate | Metrics systems | Cardinality, cost, use OLAP; exemplars/aggregates only |
| 15 | How do you handle duplicate or late usage events? | Advanced | Streaming | Dedupe by event_id, event-time windows, allowed lateness, adjustments |
| 16 | What security signals would you add to an API gateway? | Intermediate | API design | AuthN/Z failures, rate-limit hits, token anomalies, geo/ASN, request-shape anomalies, WAF |
| 17 | How do you reconcile billing with actual usage? | Advanced | Fintech/SaaS | Independent sources, drift thresholds, audits, immutable raw events, replay |
| 18 | How do you balance monitoring depth with privacy (GDPR)? | Advanced | Compliance | Data minimisation, masking, retention limits, access control, purpose limitation |

## 10. Worked answers

### Q: Design detection and response for account takeover (ATO) on a consumer login API (50M users, 3k logins/s peak).

**Model answer.**
1. **Threat model:** credential stuffing with leaked credentials (distributed botnets), password spraying, phishing/MFA fatigue, session hijacking, insider/support abuse. Goals: detect within minutes, limit damage before money/data moves.
2. **Signals (emit as structured events):** `auth_attempt` {user, ip, ASN, geo, device fingerprint, UA, outcome, reason, MFA method}; `session_created`, `password_reset`, `email_changed`, `mfa_changed`, `payout_added`, `high_value_action`.
3. **Prevention that generates signals:** per-account and per-IP rate limits (token bucket in Redis), progressive delays, CAPTCHA/step-up auth on risk, breached-password checks (k-anonymity hash prefix API), MFA/passkeys, device cookies.
4. **Detections (streaming, e.g. Flink or SIEM rules):**
   - **Global failure ratio** (5-min) > baseline + 4σ → *credential stuffing campaign*; escalate protections globally (CAPTCHA for unknown devices).
   - **Per-account:** ≥5 failures/10 min; **per-IP/ASN:** many distinct accounts with ≤3 attempts each (spraying).
   - **Correlation (high severity):** (a) success after ≥5 failures *or* from new device/geo + (b) within 30 min: email/phone/MFA/password change or payout destination added or bulk export → *probable ATO*.
   - **Impossible travel:** two successful logins whose geo-distance/time exceed plausible speed (with VPN allowances).
   - **Honey accounts:** seeded accounts that no legitimate user touches; any login = confirmed attacker infrastructure → feed IP blocklists.
5. **Response (SOAR):** low → challenge/step-up; medium → revoke sessions + force password reset + notify user; high → freeze sensitive actions for 24 h, require re-verification, open incident; block IPs/ASNs temporarily with TTL; update WAF/bot rules.
6. **Metrics & tuning:** precision of ATO alerts (confirmed ÷ alerts), time to contain, user friction (CAPTCHA rate, false lockouts), attack volume. Replay historical attack logs against new rules before enabling; use detection-as-code.
7. **Architecture:** gateway → Kafka (partition by user_id) → stream processor (per-user/IP windows with state store) + SIEM (long retention); data minimisation (hash IPs for long-term analytics if policy requires).

**Follow-ups.** *"Slow-and-low attacks at 1 try/hour/IP?"* — Global ratio and per-account (across all IPs) rules plus breached-password checks and device reputation. *"False positives locking real users?"* — Prefer step-up over lockout; allow unlock via verified channel; measure friction. *"Where do you store state?"* — Redis for fast counters/limits; stream state store for windows; SIEM for investigation.

### Q: Design the usage metering and billing pipeline for a public API (billions of calls/day, per-tenant plans, monthly invoices, customers can see usage near-real-time).

**Model answer.**
- **Event model:** gateway emits `{event_id (UUID), tenant_id, api_key_id, sku, quantity, event_time, region, status}` for each billable call (or batched per second per key to reduce volume, preserving a deterministic batch ID). Raw events immutable.
- **Transport & reliability:** local buffer/outbox → Kafka `usage-events` partitioned by `tenant_id` (ordering per tenant, locality). At-least-once; consumers **dedupe by `event_id`** (TTL ≥ retention horizon, bloom filter + store) — [idempotency](../07-asynchronism/04-idempotent-operations.md).
- **Processing:** stream job (Flink/Kafka Streams) validates, enriches (plan, SKU price version), assigns **event-time hourly windows** with **allowed lateness** (e.g. 48 h); writes raw events to object storage/lakehouse (parquet) and rollups to a columnar store (ClickHouse/Druid/BigQuery). Rollup writes are **upserts recomputed from raw** (idempotent).
- **Serving paths:** (1) **Real-time approximate**: Redis counters/HyperLogLog for customer dashboards and quota alerts (80%/100% emails), (2) **exact**: nightly batch recompute from raw events becomes source of truth for invoices.
- **Quota enforcement:** gateway local token buckets synchronised to a central counter periodically; over-limit → 429 or overage billing per plan; fail-open for free tier reads if counter store is down but cap with local per-node limits.
- **Billing:** month close at T+2 days (lateness window); invoice generation reads exact rollups; later events become **credit/debit adjustments**; every invoice line traceable to raw event query.
- **Reconciliation & audit:** compare gateway access-log counts vs metering totals vs billed totals daily (drift > 0.05% alerts); sample customer disputes; immutable raw retention ≥ 13 months.
- **Scale math:** 5B calls/day ≈ 58k/s average, ~200k/s peak; batching per (tenant,key,second) reduces events 10–50×; raw 100 B/event ≈ 500 GB/day uncompressed (~50–100 GB compressed).
- **Cardinality:** don't put tenant/key in metrics labels; use OLAP; keep top-N tenant metrics only.
- **Failure scenarios:** processor crash → replay from offset (dedupe protects); region failure → per-region pipelines with idempotent merge; clock skew → trust gateway timestamps with validation window.

**Follow-ups.** *"What if a tenant disputes a bill?"* — Query raw events (immutable), replay price version at event time, show per-day/SKU breakdown. *"Exactly-once?"* — At-least-once delivery + idempotent upsert/dedupe by `event_id` = exactly-once effect. *"How do you handle price changes mid-month?"* — Price version stored on the rollup keyed by `event_time`; effective-dated pricing table.

### Q: Detect and respond to bulk data exfiltration by a legitimate-looking account.

**Model answer.** Combine **data-access auditing**, **baselines**, **egress monitoring**, **honeytokens**, and **response automation**:
1. *Audit:* log each read/export with principal, rows/bytes returned, resource sensitivity tier, query ID — at the data access layer (DB audit/proxy), object store access logs, and API gateway.
2. *Baseline:* per-principal (and per-role peer group) daily bytes/rows read, distinct tables/customers accessed, hour-of-day patterns. Alert when volume > baseline + k·σ **or** > p99 of peer group, or when a principal touches an unusual number of distinct tenants (IDOR scan pattern).
3. *Egress:* VPC flow/proxy logs for large outbound transfers to new destinations; DLP for patterns (SSNs, card numbers); signed-URL download counts.
4. *Honeytokens/canary records:* fake customer rows or fake S3 objects with alerts on any access — near-zero false positives.
5. *Response:* throttle or suspend the principal, revoke tokens/sessions, snapshot logs for forensics, notify the data owner/legal per breach-response plan, and rotate credentials; reduce blast radius with least privilege, row-level security, short-lived credentials, per-principal export quotas.
6. *Detection quality:* tag known batch jobs/ETL service accounts as expected to avoid noise; require approvals (just-in-time access) for bulk exports; review alerts weekly.

**Follow-ups.** *"How is this different from DDoS monitoring?"* — Exfil is low-rate/high-value and identity-centric; DDoS is high-rate/volumetric and source-centric. *"Slow exfiltration over weeks?"* — Long-window baselines, cumulative-volume rules, and honeytokens catch what short windows miss.

### Q: How do you forecast capacity for a service and decide when to scale?

**Model answer.** Gather **utilisation of the binding resource** (often not CPU: could be DB IOPS, connections, partitions, disk, memory), compute **growth rate** from 8–12 weeks, fit **linear or seasonal** models, and convert to **time-to-threshold** (e.g. 70% of safe capacity). Safe capacity = knee of the load-test curve minus N+1 headroom (survive AZ loss): if 3 AZs each at 50% peak, losing one pushes survivors to 75%. Include **known events** (launch, Black Friday multiplier from last year) and **peak-to-average ratio**. Set **forecast alerts** (e.g. "disk exhausts in <30 days") that open tickets, not pages; purchase/provision lead times determine the alert horizon. Validate quarterly via load tests and game days; track cost per unit (QPS/GB) to find efficiency wins before buying hardware.

**Follow-ups.** *"Autoscaling makes planning unnecessary?"* — Not for stateful tiers, quotas/limits, cold-start lag, cost budgets, or downstream bottlenecks. *"What if growth is exponential?"* — Use log-scale fit, shorter horizons, and treat as a product/capacity risk requiring architecture work (sharding, tiering).

## 11. Interviewer's perspective

- **Probing:** can you think like an **attacker** (what would they do, what trace would that leave) and like an **accountant** (is every unit measured exactly once, reconcilable, explainable)?
- 🟢 **Green flags:** names concrete signals and correlation rules; per-account + per-IP + global detections; immutable/tamper-evident logs; honeytokens; SOAR/runbooks; separates security vs debug logs; metering with event IDs, idempotency, event-time + lateness, reconciliation; OLAP for high-cardinality usage; headroom/N+1 in capacity; privacy awareness.
- 🔴 **Red flags:** "just log everything and look at it"; logs with secrets; only IP-based blocking; no response plan; alert flood; billing from lossy counters; processing-time windows; tenant IDs as Prometheus labels; capacity by averages; no mention of false positives/precision.
- **Follow-up chain:** *What attacks matter here?* → *What would you log?* → *How do you detect it without drowning in false positives?* → *What happens when the alert fires?* → *How do you prove logs weren't altered?* → *(usage)* *How do you avoid double counting?* → *Late events?* → *How do you reconcile?*

## 12. Cheat sheet

- Security monitoring = **detective control**: log **who/what/when/where/outcome**, ship off-host, make it **tamper-evident**, keep **secrets/PII out**.
- Detect **brute force** (per-account), **spraying** (distinct accounts per IP), **stuffing** (global failure ratio), **ATO** (success after failures + sensitive change), **exfil** (volume vs baseline), **config drift** (IAM/WAF changes), **logging stopped**.
- **Honeytokens** = highest-fidelity alerts; **correlation** beats single-event rules; measure **precision, MTTD, MTTR**.
- Usage monitoring = **billing, quotas, capacity, product, cost**.
- Metering: **immutable events + `event_id` dedupe + event-time windows + lateness + reconciliation**.
- Enforce quotas **fast and approximate**, bill **slow and exact**; use **OLAP** (not Prometheus labels) for per-tenant usage.
- Capacity: **forecast time-to-threshold**, keep **N+1 headroom**, tie to load-test knees.
- Alert on **absence** of logs/usage data (silent failure).

## 13. Further reading

- [OWASP — Logging Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Logging_Cheat_Sheet.html) and [Application Logging Vocabulary](https://cheatsheetseries.owasp.org/cheatsheets/Logging_Vocabulary_Cheat_Sheet.html)
- [MITRE ATT&CK](https://attack.mitre.org/) (adversary tactics/techniques for detection coverage)
- [NIST SP 800-92 — Guide to Computer Security Log Management](https://csrc.nist.gov/pubs/sp/800/92/final) · [NIST SP 800-137 — Continuous Monitoring](https://csrc.nist.gov/pubs/sp/800/137/final)
- [AWS — CloudTrail](https://docs.aws.amazon.com/awscloudtrail/latest/userguide/cloudtrail-user-guide.html) and [GuardDuty](https://docs.aws.amazon.com/guardduty/latest/ug/what-is-guardduty.html)
- [Falco — runtime security](https://falco.org/docs/) · [Wazuh](https://documentation.wazuh.com/current/index.html) (open-source SIEM/XDR)
- [FinOps Foundation — Framework](https://www.finops.org/framework/)
- [Stripe — Usage-based billing: usage records](https://docs.stripe.com/billing/subscriptions/usage-based) (metering concepts)
- Related: [Health, availability & performance monitoring](01-health-availability-performance-monitoring.md) · [Instrumentation, visualization & alerts](03-instrumentation-visualization-alerts.md) · [Security patterns](../11-reliability-resiliency-security/03-security-patterns.md) · [Rate limiter case study](../13-case-studies/03-rate-limiter.md) · [Module README](README.md)
