# Topic Mapping: Roadmap, HLD and Patterns → LLD

This module is the **bridge** between the System Design roadmap, the HLD case studies and the LLD problems. Read it when you know a concept (say *circuit breaker* or *consistent hashing*) and want to know **how it becomes classes**, or when you've finished an HLD case study and want the matching low-level exercise. It contains: (1) a node-by-node map of the [roadmap.sh System Design roadmap](https://roadmap.sh/system-design) to LLD angles, patterns, practice problems and ~35 runnable mini-designs; (2) a decomposition of all 37 HLD case studies into LLD sub-components and interfaces; (3) a matrix of 26 design patterns against the 36 LLD problems with a frequency ranking.

## Learning path

| Order | File | Roadmap node(s) | Time | Why it matters |
|---|---|---|---|---|
| 1 | [01-roadmap-to-lld-map.md](01-roadmap-to-lld-map.md) | **Every** roadmap node (introduction → caching → async → monitoring → cloud & reliability patterns) | 60 min (reference) | One row per node: LLD angle · pattern · LLD problem · interview question, plus runnable mini-designs (LRU/eviction, load balancers, consistent hashing, rate limiting, circuit breaker, retry, bulkhead, pub/sub, queues, scheduler, leader election, CQRS/event sourcing, idempotency, service registry, gateway chain, sidecar, health check, async request-reply, saga, …) |
| 2 | [02-hld-to-lld-bridge.md](02-hld-to-lld-bridge.md) | All HLD [case studies](../../HLD/13-case-studies/README.md) | 45 min (reference) | For each of 37 case studies: sub-components, key interfaces, patterns, related LLD problem, likely twist; two worked HLD→code examples |
| 3 | [03-pattern-to-problem-matrix.md](03-pattern-to-problem-matrix.md) | n/a (patterns) | 15 min | Which patterns to study first; which problems to practise for each pattern; reverse index per problem |

## Interview hot-spots

- *"Design the class structure of a rate limiter / cache / load balancer / circuit breaker"*: the roadmap map gives the interface and variants for each ([§8 LB](01-roadmap-to-lld-map.md#8-load-balancers), [§11 caching](01-roadmap-to-lld-map.md#11-caching), [§20 resiliency](01-roadmap-to-lld-map.md#20-reliability-patterns-resiliency)).
- *HLD round followed by an LLD round on the same domain* (Uber, BookMyShow, Notification System): use the [bridge](02-hld-to-lld-bridge.md) to pick the zoom-in component.
- *"Which design patterns did you use and why?"*: use the [matrix](03-pattern-to-problem-matrix.md) to prepare 2–4 justified patterns per problem.
- *"Make it thread-safe / scale it out"*: the map flags concurrency and partitioning concerns per node; see [concurrency](../05-concurrency/README.md).

## Practice problems

- Start with the highest-payoff problems from the matrix: [Parking Lot](../06-lld-problems/01-parking-lot.md), [Vending Machine](../06-lld-problems/02-vending-machine.md), [LRU Cache](../06-lld-problems/13-lru-cache.md), [Rate Limiter](../06-lld-problems/18-rate-limiter.md), [Pub/Sub](../06-lld-problems/17-pub-sub-system.md), [Notification System](../06-lld-problems/24-notification-system.md), [Movie Ticket Booking](../06-lld-problems/26-movie-ticket-booking.md), [Job Scheduler](../06-lld-problems/36-job-scheduler.md).
- Pair each with its HLD counterpart: [Rate Limiter](../../HLD/13-case-studies/03-rate-limiter.md), [Distributed Cache](../../HLD/13-case-studies/05-distributed-cache.md), [Notification System](../../HLD/13-case-studies/09-notification-system.md), [Ticket Booking](../../HLD/13-case-studies/19-ticket-booking-bookmyshow.md), [Distributed Job Scheduler](../../HLD/13-case-studies/24-distributed-job-scheduler.md).
- All LLD problems: [06-lld-problems](../06-lld-problems/README.md). Pattern modules: [creational](../02-creational-patterns/README.md), [structural](../03-structural-patterns/README.md), [behavioral](../04-behavioral-patterns/README.md).
