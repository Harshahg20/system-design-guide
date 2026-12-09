# Module 11 — Reliability, Resiliency & Security Patterns

This module covers the **roadmap.sh "Reliability Patterns"** section — the *availability*, *resiliency* and *security* groupings of the [Azure Architecture Center cloud design patterns catalogue](https://learn.microsoft.com/azure/architecture/patterns/) — and extends them with what interviews actually probe: multi-region and disaster-recovery strategies with RTO/RPO, runnable Python implementations of the core resiliency patterns (circuit breaker, retry with exponential backoff and jitter, bulkhead, token-bucket throttling, saga/compensation, scheduler-agent-supervisor), and a security toolbox (federated identity, gatekeeper, valet key, OAuth2/OIDC, JWT pitfalls, mTLS, secrets, OWASP). Read it after [Module 10](../10-cloud-design-patterns/README.md); several patterns (Leader Election, QBLL, Health Endpoint Monitoring, Valet Key, Throttling) appear in both modules from complementary angles and cross-link to each other.

## Learning path

| Order | File | Roadmap node(s) | Time | Why it matters |
|---|---|---|---|---|
| 1 | [01-high-availability-patterns.md](01-high-availability-patterns.md) | Deployment Stamps, Geodes, Health Endpoint Monitoring, QBLL, Leader Election, Throttling (+ multi-region, DR) | ~50 min | "Survive a region outage / design for 99.99 %" — nines, blast radius, RTO/RPO, DR ladder |
| 2 | [02-resiliency-patterns.md](02-resiliency-patterns.md) | Bulkhead, Circuit Breaker, Compensating Transaction, Health Endpoint Monitoring, Leader Election, QBLL, Retry, Scheduler Agent Supervisor (+ throttling) | ~55 min | "What if service X is down/slow?" — the most common HLD follow-up; runnable code |
| 3 | [03-security-patterns.md](03-security-patterns.md) | Federated Identity, Gatekeeper, Valet Key (+ authn/authz, OAuth2/OIDC, JWT, mTLS, secrets, OWASP) | ~55 min | Every design gets "how is it secured?"; token lifecycle, uploads, zero trust |

**Prerequisites:** [availability patterns](../02-cap-consistency-availability/04-availability-patterns.md), [availability in numbers](../02-cap-consistency-availability/05-availability-in-numbers.md), [message queues](../07-asynchronism/01-message-queues.md), [back pressure](../07-asynchronism/03-back-pressure.md), [health & availability monitoring](../09-monitoring/01-health-availability-performance-monitoring.md).
**Go deeper:** [consensus: Paxos & Raft](../12-distributed-systems-advanced/01-consensus-paxos-raft.md) (leader election internals), [distributed transactions: saga & 2PC](../12-distributed-systems-advanced/02-distributed-transactions-saga-2pc.md), [distributed locking & fencing](../12-distributed-systems-advanced/05-distributed-locking-and-id-generation.md).

## Interview hot-spots

- **Nines & budgets**: 99.9 % = 8.8 h/yr, 99.99 % = 52 min; serial components multiply; common-mode failures break independence.
- **RTO vs RPO** and the four DR strategies (backup & restore, pilot light, warm standby, active-active) with cost trade-offs; untested failover is no failover.
- **Active-active needs a data story** — home region, LWW/HLC, CRDTs, or consensus; capacity headroom `1/(N−1)` per region.
- **Slow is worse than down** — timeouts → retries (backoff + **jitter**, budgets) → circuit breaker → bulkhead → fallback; beware **retry storms**.
- **Saga vs 2PC**, idempotent compensations, orchestration vs choreography.
- **Liveness vs readiness** probes; deep health checks and cascading unreadiness.
- **OAuth2 Authorization Code + PKCE**, OIDC vs SAML, **JWT pitfalls** (`alg`, `aud`, revocation, storage), **401 vs 403**.
- **Valet key** for uploads (pre-signed URLs, scope/TTL/multipart/quarantine) and **gatekeeper + zero trust** (never trust the gateway alone).
- **mTLS & secrets**: short-lived certs/credentials, vault, rotation; OWASP #1 broken access control, SSRF.

## Practice problems

- [Payment system](../13-case-studies/20-payment-system.md) — idempotent retries, sagas, DR/RPO, PCI scope
- [Rate limiter](../13-case-studies/03-rate-limiter.md) — token bucket, distributed limiting, throttling
- [Distributed job scheduler](../13-case-studies/24-distributed-job-scheduler.md) — leader election, supervisor, retries
- [Notification system](../13-case-studies/09-notification-system.md) — QBLL, DLQ, retry with backoff
- [Video streaming](../13-case-studies/13-video-streaming-youtube-netflix.md) and [Ride sharing](../13-case-studies/14-ride-sharing-uber.md) — multi-region, health checks, graceful degradation
- [Distributed key-value store](../13-case-studies/04-distributed-key-value-store.md) — replication, quorum, failure handling
- [Dropbox / Google Drive](../13-case-studies/17-dropbox-google-drive.md) — valet-key uploads, auth
- [Code deployment / CI-CD](../13-case-studies/37-code-deployment-cicd.md) — stamps/ring deployments, safe rollouts
