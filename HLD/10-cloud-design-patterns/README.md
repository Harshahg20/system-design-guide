# Module 10 — Cloud Design Patterns

This module covers the **roadmap.sh "Cloud Design Patterns"** section, using the well-known [Azure Architecture Center cloud design patterns catalogue](https://learn.microsoft.com/azure/architecture/patterns/) as the backbone and mapping every pattern to AWS, Azure, GCP and open-source equivalents (Envoy, Istio, Kong, Kafka, Redis, Temporal, Resilience4j…). Patterns are *named, reusable solutions* to recurring problems in distributed systems — in interviews they are shared vocabulary: saying "strangler fig with an anti-corruption layer" or "queue-based load leveling with competing consumers" conveys an entire design in one sentence. Each pattern is documented with **Problem · Solution · How it works (diagram) · When to use / not · Real-world example · code/config sketch · interview Q&A**, and every file ends with a question bank, worked answers, an interviewer's-perspective section and a cheat sheet.

## Learning path

| Order | File | Roadmap node(s) | Time | Why it matters |
|---|---|---|---|---|
| 1 | [01-design-and-implementation-patterns.md](01-design-and-implementation-patterns.md) | Ambassador, Anti-Corruption Layer, BFF, Compute Resource Consolidation, External Config Store, Gateway Aggregation / Offloading / Routing, Leader Election, Pipes & Filters, Sidecar, Strangler Fig | ~45 min | How to structure services, edges and migrations; the foundation of API gateways and service meshes |
| 2 | [02-data-management-patterns.md](02-data-management-patterns.md) | Cache-Aside, CQRS, Event Sourcing, Index Table, Materialized View, Sharding, Static Content Hosting, Valet Key | ~45 min | Scaling reads/writes, shaping data per consumer, offloading bytes — appears in nearly every case study |
| 3 | [03-messaging-patterns.md](03-messaging-patterns.md) | Async Request-Reply, Claim Check, Choreography, Competing Consumers, Pipes & Filters, Priority Queue, QBLL, Scheduler Agent Supervisor, Sequential Convoy, Pub/Sub | ~45 min | Async workflows, spikes, ordering, fan-out; the toolbox behind notification, payment and job-scheduler designs |

**Suggested prerequisites:** [microservices & service discovery](../04-load-balancing-and-app-layer/04-microservices-and-service-discovery.md), [API gateway](../04-load-balancing-and-app-layer/05-api-gateway.md), [caching strategies](../06-caching/02-caching-strategies.md), [message queues](../07-asynchronism/01-message-queues.md).
**Continue with:** [Module 11 — Reliability, Resiliency & Security](../11-reliability-resiliency-security/README.md), which covers the availability, resiliency and security groupings of the same catalogue (some patterns appear in both modules from a different angle: Leader Election, QBLL, Health Endpoint Monitoring, Valet Key, Throttling).

## Interview hot-spots

- **"We have a monolith — how do we migrate?"** → Strangler Fig + Anti-Corruption Layer + CDC for data (never big-bang).
- **"How do clients call 15 services?"** → Gateway Aggregation / BFF / GraphQL, with timeouts and optional sections.
- **"Roll out TLS, retries and tracing everywhere"** → Sidecar / Ambassador / service mesh and its cost.
- **"Handle a 50× traffic spike"** → QBLL + Competing Consumers + throttling + Priority Queue.
- **"Only one instance should run this job"** → Leader Election with leases and **fencing tokens**.
- **"Per-entity ordering at scale"** → Sequential Convoy (Kafka key / SQS FIFO group).
- **"Long-running API call"** → Asynchronous Request-Reply; **"big payloads"** → Claim Check; **"big uploads"** → Valet Key.
- **"Read-heavy product page / audit-heavy ledger"** → Cache-Aside, CQRS, Materialized View, Event Sourcing — and name the consistency cost.
- **"Outbox vs dual write?"** and **"exactly-once?"** come up with almost every messaging pattern.

## Practice problems

- [Notification system](../13-case-studies/09-notification-system.md) — pub/sub, priority queues, competing consumers
- [Payment system](../13-case-studies/20-payment-system.md) — sagas, idempotency, event sourcing
- [News feed](../13-case-studies/10-news-feed-twitter.md) — materialized views, fan-out, cache-aside
- [Dropbox / Google Drive](../13-case-studies/17-dropbox-google-drive.md) — valet key, claim check, async processing
- [Distributed job scheduler](../13-case-studies/24-distributed-job-scheduler.md) — leader election, scheduler-agent-supervisor
- [Distributed message queue (Kafka)](../13-case-studies/23-distributed-message-queue-kafka.md), [E-commerce](../13-case-studies/22-ecommerce-amazon.md), [Rate limiter](../13-case-studies/03-rate-limiter.md)

LLD angle for GoF-level versions of some of these (adapter, proxy, observer): [LLD structural patterns](../../LLD/03-structural-patterns/01-adapter.md) and [roadmap-to-LLD map](../../LLD/07-topic-mapping/01-roadmap-to-lld-map.md).
