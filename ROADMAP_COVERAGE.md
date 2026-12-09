# Roadmap Coverage Matrix

Every node of the [roadmap.sh System Design roadmap](https://roadmap.sh/system-design) mapped to:
**HLD file** (concept + interview Qs) · **LLD angle** (how it shows up in low-level design — see [`LLD/07-topic-mapping`](./LLD/07-topic-mapping/01-roadmap-to-lld-map.md)).

Legend: ✅ dedicated section/file · 🔗 covered inside a larger file

---

## 1. Introduction

| Roadmap node | HLD file | Notes |
|---|---|---|
| What is System Design? / Introduction | [HLD/01/01](./HLD/01-foundations/01-what-is-system-design.md) | ✅ |
| How to approach System Design? | [HLD/01/02](./HLD/01-foundations/02-how-to-approach-system-design.md), [interview framework](./interview-prep/01-interview-framework.md) | ✅ |
| Performance vs Scalability | [HLD/01/03](./HLD/01-foundations/03-performance-vs-scalability.md) | ✅ |
| Latency vs Throughput | [HLD/01/04](./HLD/01-foundations/04-latency-vs-throughput.md) | ✅ |
| *(extra)* Back-of-envelope estimation | [HLD/01/05](./HLD/01-foundations/05-back-of-envelope-estimation.md), [numbers cheat-sheet](./interview-prep/05-numbers-and-formulas-cheatsheet.md) | ✅ |

## 2. Availability vs Consistency

| Roadmap node | HLD file |
|---|---|
| CAP Theorem | [HLD/02/01](./HLD/02-cap-consistency-availability/01-cap-theorem.md) ✅ |
| Availability vs Consistency | [HLD/02/02](./HLD/02-cap-consistency-availability/02-availability-vs-consistency.md) ✅ |
| Consistency Patterns → Weak / Eventual / Strong | [HLD/02/03](./HLD/02-cap-consistency-availability/03-consistency-patterns.md) ✅ |
| Availability Patterns → Fail-Over | [HLD/02/04](./HLD/02-cap-consistency-availability/04-availability-patterns.md) ✅ |
| Availability Patterns → Replication | [HLD/02/04](./HLD/02-cap-consistency-availability/04-availability-patterns.md) 🔗, [HLD/05/03](./HLD/05-databases/03-replication.md) ✅ |
| Availability in Numbers | [HLD/02/05](./HLD/02-cap-consistency-availability/05-availability-in-numbers.md) ✅ |

## 3. Background Jobs

| Roadmap node | HLD file |
|---|---|
| Background Jobs | [HLD/07/02](./HLD/07-asynchronism/02-task-queues-and-background-jobs.md) ✅ |
| Event-Driven | [HLD/07/02](./HLD/07-asynchronism/02-task-queues-and-background-jobs.md) 🔗, [HLD/10/03](./HLD/10-cloud-design-patterns/03-messaging-patterns.md) |
| Schedule Driven | [HLD/07/02](./HLD/07-asynchronism/02-task-queues-and-background-jobs.md) 🔗, [case study 24 – job scheduler](./HLD/13-case-studies/24-distributed-job-scheduler.md) |
| Returning Results | [HLD/07/02](./HLD/07-asynchronism/02-task-queues-and-background-jobs.md) 🔗, async request-reply in [HLD/10/03](./HLD/10-cloud-design-patterns/03-messaging-patterns.md) |

## 4. Domain Name System · CDN

| Roadmap node | HLD file |
|---|---|
| Domain Name System | [HLD/03/01](./HLD/03-networking-dns-cdn/01-domain-name-system.md) ✅ |
| Content Delivery Networks | [HLD/03/02](./HLD/03-networking-dns-cdn/02-content-delivery-networks.md) ✅, [case study 32](./HLD/13-case-studies/32-content-delivery-network.md) |
| Push CDNs / Pull CDNs | [HLD/03/02](./HLD/03-networking-dns-cdn/02-content-delivery-networks.md) ✅ |

## 5. Load Balancers

| Roadmap node | HLD file |
|---|---|
| Load Balancers | [HLD/04/01](./HLD/04-load-balancing-and-app-layer/01-load-balancers.md) ✅, [case study 31](./HLD/13-case-studies/31-load-balancer.md) |
| Layer 4 Load Balancing / Layer 7 Load Balancing | [HLD/04/01](./HLD/04-load-balancing-and-app-layer/01-load-balancers.md) ✅ |
| LB vs Reverse Proxy | [HLD/04/01](./HLD/04-load-balancing-and-app-layer/01-load-balancers.md) ✅ |
| Load Balancing Algorithms | [HLD/04/02](./HLD/04-load-balancing-and-app-layer/02-load-balancing-algorithms.md) ✅ (runnable code) |
| Horizontal Scaling | [HLD/04/03](./HLD/04-load-balancing-and-app-layer/03-horizontal-scaling.md) ✅ |

## 6. Application Layer

| Roadmap node | HLD file |
|---|---|
| Application Layer | [HLD/04/04](./HLD/04-load-balancing-and-app-layer/04-microservices-and-service-discovery.md) ✅ |
| Microservices | [HLD/04/04](./HLD/04-load-balancing-and-app-layer/04-microservices-and-service-discovery.md) ✅ |
| Service Discovery | [HLD/04/04](./HLD/04-load-balancing-and-app-layer/04-microservices-and-service-discovery.md) ✅ |
| *(extra)* API Gateway | [HLD/04/05](./HLD/04-load-balancing-and-app-layer/05-api-gateway.md) ✅ |

## 7. Databases

| Roadmap node | HLD file |
|---|---|
| Databases / SQL vs NoSQL | [HLD/05/01](./HLD/05-databases/01-sql-vs-nosql.md) ✅ |
| Key-Value Store / Document Store / Wide Column Store / Graph Databases | [HLD/05/02](./HLD/05-databases/02-nosql-types.md) ✅ |
| Replication | [HLD/05/03](./HLD/05-databases/03-replication.md) ✅ |
| Sharding | [HLD/05/04](./HLD/05-databases/04-sharding-and-partitioning.md) ✅ |
| Federation / Denormalization | [HLD/05/05](./HLD/05-databases/05-federation-and-denormalization.md) ✅ |
| SQL Tuning | [HLD/05/06](./HLD/05-databases/06-sql-tuning-and-indexing.md) ✅ |
| *(extra)* Transactions & isolation | [HLD/05/07](./HLD/05-databases/07-transactions-and-isolation.md) ✅ |

## 8. Caching

| Roadmap node | HLD file |
|---|---|
| Caching | [HLD/06/01](./HLD/06-caching/01-caching-fundamentals-and-layers.md) ✅ |
| Client Caching / CDN Caching / Web Server Caching / Database Caching / Application Caching | [HLD/06/01](./HLD/06-caching/01-caching-fundamentals-and-layers.md) ✅ |
| Cache-Aside / Write-Through / Write-Behind / Refresh-Ahead | [HLD/06/02](./HLD/06-caching/02-caching-strategies.md) ✅ |
| *(extra)* Eviction, invalidation, stampede | [HLD/06/03](./HLD/06-caching/03-eviction-and-invalidation.md) ✅ |
| *(extra)* Redis / distributed caching | [HLD/06/04](./HLD/06-caching/04-redis-and-distributed-caching.md) ✅ |

## 9. Asynchronism

| Roadmap node | HLD file |
|---|---|
| Message Queues | [HLD/07/01](./HLD/07-asynchronism/01-message-queues.md) ✅ |
| Task Queues | [HLD/07/02](./HLD/07-asynchronism/02-task-queues-and-background-jobs.md) ✅ |
| Back Pressure | [HLD/07/03](./HLD/07-asynchronism/03-back-pressure.md) ✅ |
| Idempotent Operations | [HLD/07/04](./HLD/07-asynchronism/04-idempotent-operations.md) ✅ |
| *(extra)* Kafka & streaming, Pub/Sub | [HLD/07/05](./HLD/07-asynchronism/05-kafka-and-event-streaming.md), [HLD/07/06](./HLD/07-asynchronism/06-publish-subscribe.md) ✅ |

## 10. Communication

| Roadmap node | HLD file |
|---|---|
| HTTP / TCP / UDP | [HLD/03/03](./HLD/03-networking-dns-cdn/03-http-tcp-udp.md) ✅ |
| RPC / gRPC / REST / GraphQL | [HLD/03/04](./HLD/03-networking-dns-cdn/04-rpc-grpc-rest-graphql.md) ✅ |
| *(extra)* WebSockets / SSE / long polling | [HLD/03/05](./HLD/03-networking-dns-cdn/05-realtime-communication.md) ✅ |

## 11. Performance Antipatterns

| Roadmap node | HLD file |
|---|---|
| Busy Database · Chatty I/O · Extraneous Fetching · Monolithic Persistence · Synchronous I/O | [HLD/08/01](./HLD/08-performance-antipatterns/01-data-and-io-antipatterns.md) ✅ |
| Busy Frontend · Improper Instantiation · Noisy Neighbor · Retry Storm · No Caching | [HLD/08/02](./HLD/08-performance-antipatterns/02-compute-and-resource-antipatterns.md) ✅ |

## 12. Monitoring

| Roadmap node | HLD file |
|---|---|
| Health Monitoring · Availability Monitoring · Performance Monitoring | [HLD/09/01](./HLD/09-monitoring/01-health-availability-performance-monitoring.md) ✅ |
| Security Monitoring · Usage Monitoring | [HLD/09/02](./HLD/09-monitoring/02-security-and-usage-monitoring.md) ✅ |
| Instrumentation · Visualization & Alerts | [HLD/09/03](./HLD/09-monitoring/03-instrumentation-visualization-alerts.md) ✅, [case study 26](./HLD/13-case-studies/26-metrics-logging-monitoring-system.md) |

## 13. Cloud Design Patterns

### Design & Implementation → [HLD/10/01](./HLD/10-cloud-design-patterns/01-design-and-implementation-patterns.md)
Ambassador · Anti-Corruption Layer · Backends for Frontend · Compute Resource Consolidation · External Config Store ·
Gateway Aggregation · Gateway Offloading · Gateway Routing · Leader Election · Pipes & Filters · Sidecar · Strangler Fig  ✅
(Leader Election deep dive: [HLD/12/01](./HLD/12-distributed-systems-advanced/01-consensus-paxos-raft.md))

### Data Management → [HLD/10/02](./HLD/10-cloud-design-patterns/02-data-management-patterns.md)
Cache-Aside · CQRS · Event Sourcing · Index Table · Materialized View · Sharding · Static Content Hosting · Valet Key  ✅

### Messaging → [HLD/10/03](./HLD/10-cloud-design-patterns/03-messaging-patterns.md)
Async Request-Reply · Claim Check · Choreography · Competing Consumers · Pipes & Filters · Priority Queue ·
Queue-Based Load Leveling · Scheduler Agent Supervisor · Sequential Convoy · Publisher/Subscriber  ✅

## 14. Reliability Patterns

| Roadmap node | HLD file |
|---|---|
| **Availability / High Availability** → Deployment Stamps · Geodes · Health Endpoint Monitoring · Queue-Based Load Leveling · Throttling · Leader Election | [HLD/11/01](./HLD/11-reliability-resiliency-security/01-high-availability-patterns.md) ✅ |
| **Resiliency** → Bulkhead · Circuit Breaker · Compensating Transaction · Health Endpoint Monitoring · Leader Election · Queue-Based Load Leveling · Retry · Scheduler Agent Supervisor | [HLD/11/02](./HLD/11-reliability-resiliency-security/02-resiliency-patterns.md) ✅ (runnable code) |
| **Security** → Federated Identity · Gatekeeper · Valet Key | [HLD/11/03](./HLD/11-reliability-resiliency-security/03-security-patterns.md) ✅ |

## 15. Beyond the roadmap (what interviews add)

| Topic | File |
|---|---|
| Consensus (Raft/Paxos), distributed transactions, clocks, probabilistic DS, locks & IDs, gossip/CRDT/CDC | [HLD/12](./HLD/12-distributed-systems-advanced/README.md) |
| 37 end-to-end HLD case studies | [HLD/13](./HLD/13-case-studies/README.md) |
| LLD: OOP, SOLID, UML, 23 GoF patterns, concurrency | [LLD/01–05](./LLD/README.md) |
| 36 LLD problems with runnable code | [LLD/06](./LLD/06-lld-problems/README.md) |
| Roadmap → LLD mapping · HLD → LLD bridge · pattern × problem matrix | [LLD/07](./LLD/07-topic-mapping/README.md) |
| Question banks, rapid-fire Q&A, interviewer rubric, mocks, study plans | [interview-prep](./interview-prep/README.md) |
