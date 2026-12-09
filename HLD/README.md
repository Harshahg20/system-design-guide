# HLD — High-Level Design

How to design systems that are **scalable, available, consistent enough, fast, observable and cheap** — and how to
talk about them in an interview. The module order mirrors the [roadmap.sh System Design roadmap](https://roadmap.sh/system-design)
(see [`../ROADMAP_COVERAGE.md`](../ROADMAP_COVERAGE.md)), then adds advanced distributed-systems topics and 37 full case studies.

## Learning path

| # | Module | Roadmap section(s) | Time | You will be able to… |
|---|---|---|---|---|
| 01 | [Foundations](./01-foundations/README.md) | Introduction, Performance vs Scalability, Latency vs Throughput | 3–4 h | Run the interview framework; do back-of-envelope estimates |
| 02 | [CAP, Consistency, Availability](./02-cap-consistency-availability/README.md) | Availability vs Consistency, Consistency/Availability Patterns | 3–4 h | Choose consistency models; compute availability maths |
| 03 | [Networking, DNS, CDN](./03-networking-dns-cdn/README.md) | DNS, CDN, Communication | 4–5 h | Explain a request end-to-end; pick REST/gRPC/GraphQL/WebSocket |
| 04 | [Load balancing & app layer](./04-load-balancing-and-app-layer/README.md) | Load Balancers, Application Layer | 4 h | Pick LB layers/algorithms; design stateless, discoverable services |
| 05 | [Databases](./05-databases/README.md) | Databases | 6–8 h | Choose a store; replicate, shard, tune, reason about isolation |
| 06 | [Caching](./06-caching/README.md) | Caching | 4–5 h | Place caches, pick strategies, stop stampedes |
| 07 | [Asynchronism](./07-asynchronism/README.md) | Asynchronism, Idempotent Operations, Background Jobs | 5 h | Decouple with queues/streams; make operations safe to retry |
| 08 | [Performance antipatterns](./08-performance-antipatterns/README.md) | Performance Antipatterns | 2–3 h | Spot and fix the 10 classic performance bugs |
| 09 | [Monitoring](./09-monitoring/README.md) | Monitoring | 3 h | Define SLOs, golden signals, alerts |
| 10 | [Cloud design patterns](./10-cloud-design-patterns/README.md) | Cloud Design Patterns | 6 h | Apply ~30 named patterns correctly |
| 11 | [Reliability, resiliency, security](./11-reliability-resiliency-security/README.md) | Reliability Patterns | 4–5 h | Build in circuit breakers, bulkheads, retries, DR, authN/Z |
| 12 | [Advanced distributed systems](./12-distributed-systems-advanced/README.md) | (interview deep-dives) | 6–8 h | Explain Raft, sagas, clocks, bloom filters, fencing, CRDTs |
| 13 | [Case studies](./13-case-studies/README.md) | (apply everything) | 40+ h | Solve 37 classic problems end-to-end |

## The 30-second mental model

```mermaid
flowchart LR
  U[Clients] --> DNS[DNS / GeoDNS]
  DNS --> CDN[CDN]
  CDN --> LB[Load Balancer]
  LB --> GW[API Gateway]
  GW --> S1[Stateless Services]
  S1 --> C[(Cache)]
  S1 --> DB[(Primary DB + Replicas / Shards)]
  S1 --> Q[[Queue / Stream]]
  Q --> W[Workers]
  W --> DB
  W --> OBJ[(Object Store)]
  S1 -.metrics/logs/traces.-> OBS[Observability]
```

Every interview answer is a variation on this picture. The skill is knowing **which boxes to add, why, and what each costs**.

## Interview hot-spots (highest ROI)

1. Estimation → [01/05](./01-foundations/05-back-of-envelope-estimation.md)
2. CAP/PACELC + consistency models → [02/01](./02-cap-consistency-availability/01-cap-theorem.md), [02/03](./02-cap-consistency-availability/03-consistency-patterns.md)
3. Sharding & hot keys → [05/04](./05-databases/04-sharding-and-partitioning.md)
4. Cache strategies & stampede → [06/02](./06-caching/02-caching-strategies.md), [06/03](./06-caching/03-eviction-and-invalidation.md)
5. Queues, delivery semantics, idempotency → [07/01](./07-asynchronism/01-message-queues.md), [07/04](./07-asynchronism/04-idempotent-operations.md)
6. Resiliency patterns → [11/02](./11-reliability-resiliency-security/02-resiliency-patterns.md)
7. Sagas / distributed transactions → [12/02](./12-distributed-systems-advanced/02-distributed-transactions-saga-2pc.md)

## Related tracks

- Object-level design: [`../LLD`](../LLD/README.md) · Roadmap → LLD map: [`../LLD/07-topic-mapping`](../LLD/07-topic-mapping/README.md)
- Interview strategy & banks: [`../interview-prep`](../interview-prep/README.md)
