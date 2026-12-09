# 09 — Monitoring

You cannot operate, scale or defend a system you cannot see. This module covers the roadmap's monitoring nodes — **Health, Availability, Performance, Security, Usage, Instrumentation, Visualization & Alerts** — as one coherent practice: **emit good telemetry (logs, metrics, traces) → turn it into SLIs/SLOs → visualise it → alert only on what matters → respond with runbooks → learn from incidents.** It also supplies the language interviewers expect: **RED / USE / four golden signals**, **percentiles and histograms**, **SLI / SLO / error budget**, **multi-window burn-rate alerts**, **alert fatigue**, and **runbooks**.

Every file includes runnable demos (percentile/histogram maths, health probes with hysteresis, attack-detection rules, idempotent usage metering, burn-rate alert simulation, a mini Prometheus-format metrics registry) plus real Prometheus, Alertmanager, OpenTelemetry and Grafana configuration.

## Learning path

| Order | File | Roadmap node(s) | Time | Why it matters |
|---|---|---|---|---|
| 1 | [Health, Availability & Performance Monitoring](01-health-availability-performance-monitoring.md) | Health Monitoring, Availability Monitoring, Performance Monitoring | ~30 min | Liveness/readiness/startup probes, availability SLI & synthetic probes, RED/USE/golden signals, why averages lie and percentiles can't be averaged |
| 2 | [Security & Usage Monitoring](02-security-and-usage-monitoring.md) | Security Monitoring, Usage Monitoring | ~28 min | Audit logging, SIEM/detection rules (brute force, spraying, ATO, exfiltration), tamper-evident logs; billing-grade usage metering, quotas, capacity forecasting |
| 3 | [Instrumentation, Visualization & Alerts](03-instrumentation-visualization-alerts.md) | Instrumentation, Visualization & Alerts | ~35 min | Logs vs metrics vs traces, OpenTelemetry/Prometheus/Grafana, SLOs & error budgets, multi-window burn-rate alerts, alert fatigue, runbooks, on-call |

Read in order: file 1 gives the *what to measure*, file 2 extends it to *who is attacking / who is using what*, file 3 shows *how to emit, display and alert on it*.

## Interview hot-spots

- **Health checks:** liveness vs readiness vs startup; why liveness must not call dependencies; detection time = interval × threshold; correlated readiness failure.
- **Latency:** p50/p95/p99 vs mean; histograms; "you can't average percentiles"; tail latency amplification by fan-out; coordinated omission.
- **Frameworks:** RED (services), USE (resources), four golden signals; saturation as the leading indicator.
- **Availability:** request-based SLI (good ÷ valid), the nines table, serial/parallel composition, multi-region synthetic probes.
- **Three pillars:** when to use logs vs metrics vs traces; trace-context propagation (`traceparent`), sampling (head vs tail), cardinality limits.
- **SLO engineering:** SLI/SLO/SLA, error budget and its policy, **burn-rate alerts (14.4× / 6× / 1×)**, why multi-window.
- **Alert design:** page on symptoms, every page actionable with a runbook, grouping/inhibition, alert-fatigue cures, on-call load (~≤2 pages per shift), dead-man's switch.
- **Security monitoring:** what to log, brute force vs spraying vs stuffing, ATO correlation, honeytokens, tamper-evident audit logs, no secrets in logs.
- **Usage monitoring:** idempotent metering with event IDs, event-time windows & late data, reconciliation, quotas (fast/approximate) vs billing (slow/exact), capacity forecasting with N+1 headroom.
- **Design question:** "Design a metrics/monitoring system" — see the case study below.

## Practice problems

- [Design a metrics, logging & monitoring system](../13-case-studies/26-metrics-logging-monitoring-system.md) — ingestion, TSDB, rules, alerting, cardinality
- [Rate limiter](../13-case-studies/03-rate-limiter.md) — quota enforcement and usage counters
- [Notification system](../13-case-studies/09-notification-system.md) — delivery metrics, DLQ, alerting on queue age
- [Distributed message queue](../13-case-studies/23-distributed-message-queue-kafka.md) — lag/ISR/URP monitoring
- [Ad click aggregation](../13-case-studies/36-ad-click-aggregation.md) — usage/metering-style pipelines, late events
- [Payment system](../13-case-studies/20-payment-system.md) — availability SLOs, audit trails, reconciliation
- [Code deployment / CI-CD](../13-case-studies/37-code-deployment-cicd.md) — canary analysis and automatic rollback on SLO burn

## Related modules

- Previous: [08 Performance Anti-patterns](../08-performance-antipatterns/README.md) (what to *detect*) · Next: [10 Cloud Design Patterns](../10-cloud-design-patterns/README.md)
- Builds on: [Availability in numbers](../02-cap-consistency-availability/05-availability-in-numbers.md), [Load balancers & health checks](../04-load-balancing-and-app-layer/01-load-balancers.md)
- Feeds into: [High availability patterns (health endpoint monitoring)](../11-reliability-resiliency-security/01-high-availability-patterns.md), [Resiliency patterns](../11-reliability-resiliency-security/02-resiliency-patterns.md), [Security patterns](../11-reliability-resiliency-security/03-security-patterns.md)
