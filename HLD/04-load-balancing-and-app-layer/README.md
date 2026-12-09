# Module 04 — Load Balancing & the Application Layer

Once traffic reaches your data centre, something has to spread it across many machines, keep working when machines die, and give services a way to find each other. This module covers **load balancers** (L4/L7, reverse proxies, health checks), the **algorithms** they run (with runnable code), **horizontal scaling** of stateless services, **microservices and service discovery**, and the **API gateway** that fronts them all.

## Learning path

| Order | File | Roadmap node(s) | Time | Why it matters |
|---|---|---|---|---|
| 1 | [01-load-balancers.md](01-load-balancers.md) | Load Balancers, Layer 4 vs Layer 7, LB vs Reverse Proxy | ~30 min | The first box on every architecture diagram; interviewers always ask "what if the LB dies?" |
| 2 | [02-load-balancing-algorithms.md](02-load-balancing-algorithms.md) | Round robin, weighted, least connections, IP hash, consistent hashing | ~35 min | Runnable code; consistent hashing is reused in caches, sharding, and CDNs |
| 3 | [03-horizontal-scaling.md](03-horizontal-scaling.md) | Horizontal Scaling | ~30 min | Stateless design, session management, autoscaling — the standard scaling answer |
| 4 | [04-microservices-and-service-discovery.md](04-microservices-and-service-discovery.md) | Application Layer, Microservices, Service Discovery | ~35 min | Monolith vs microservices debate, discovery models, service mesh |
| 5 | [05-api-gateway.md](05-api-gateway.md) | API Gateway (routing, auth, rate limiting) | ~25 min | Single entry point; BFF; what belongs in the gateway and what does not |

## Interview hot-spots

- **L4 vs L7** and **load balancer vs reverse proxy** — precise definitions, not hand-waving ([01](01-load-balancers.md)).
- **Making the LB itself highly available** — active-passive with VIP, anycast, DNS ([01](01-load-balancers.md)).
- **Consistent hashing with virtual nodes** — why `hash % N` breaks and how many keys move ([02](02-load-balancing-algorithms.md)).
- **Power of two choices** — the "one weird trick" for balancing without global state ([02](02-load-balancing-algorithms.md)).
- **Where does session state live when you scale out?** ([03](03-horizontal-scaling.md)).
- **When should you NOT use microservices?** Client-side vs server-side discovery ([04](04-microservices-and-service-discovery.md)).
- **What belongs in the API gateway?** Gateway as single point of failure ([05](05-api-gateway.md)).

## How this module connects to the rest

- Before the LB: [DNS and CDN](../03-networking-dns-cdn/README.md).
- Scaling theory: [Performance vs scalability](../01-foundations/03-performance-vs-scalability.md).
- Failover and redundancy: [Availability patterns](../02-cap-consistency-availability/04-availability-patterns.md).
- Consistent hashing for data: [Sharding](../05-databases/04-sharding-and-partitioning.md).
- Resilience between services: [Resiliency patterns](../11-reliability-resiliency-security/02-resiliency-patterns.md).
- Gateway-related cloud patterns: [Design & implementation patterns](../10-cloud-design-patterns/01-design-and-implementation-patterns.md).

## Practice problems

- [Design a load balancer](../13-case-studies/31-load-balancer.md)
- [Rate limiter](../13-case-studies/03-rate-limiter.md) — often placed at the gateway.
- [Distributed cache](../13-case-studies/05-distributed-cache.md) — consistent hashing in practice.
- [Distributed key-value store](../13-case-studies/04-distributed-key-value-store.md)
- [Code deployment / CI-CD](../13-case-studies/37-code-deployment-cicd.md) — rolling/canary behind an LB.
- [E-commerce](../13-case-studies/22-ecommerce-amazon.md) — microservices decomposition.
