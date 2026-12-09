# Rapid-Fire Conceptual Q&A Bank

500 short, crisp questions with model answers covering the full [roadmap.sh System Design](https://roadmap.sh/system-design) topic list, plus advanced distributed systems and low-level design (OOP, SOLID, GoF patterns, concurrency). Each answer is 2–6 lines and links to the deep-dive module where the topic is explained properly.

## How to use (flashcard-style self-test)

1. **Pick a file or section** (each H2 is a sub-topic) and read only the question line.
2. **Cover the answer** (hand, second window, or just scroll slowly). Say your answer **out loud in ≤30 seconds**: definition → one number/example → one trade-off.
3. **Reveal and score yourself**: ✅ got it · 🟨 partial · ❌ missed. Re-queue ❌ items for tomorrow, 🟨 items for the weekend (spaced repetition).
4. **Follow the deep-dive link** for anything you missed twice.
5. Answer *scenario* questions (e.g. "cache hit ratio dropped from 95% to 60%") as a **debugging checklist**, not a single guess: hypothesise, say which metric you'd check, then fix.
6. Mix levels: warm up with 🟢, spend most time on 🟡, use 🔴 to test staff-level depth.

**Difficulty legend:** 🟢 basic (definitions, must-know) · 🟡 intermediate (comparisons, design decisions, scenarios) · 🔴 advanced (internals, subtle failure modes).

## Index

| File | Topics | Questions |
|---|---|---|
| [01-fundamentals-and-scaling.md](./01-fundamentals-and-scaling.md) | Performance vs scalability, latency vs throughput, back-of-envelope estimation, CAP/PACELC, consistency patterns, availability patterns & "nines", SLI/SLO/SLA, RTO/RPO, DNS, CDN, load balancers (L4/L7, algorithms), horizontal scaling, microservices, service discovery, API gateway, service mesh | 100 |
| [02-databases-and-caching.md](./02-databases-and-caching.md) | SQL vs NoSQL, ACID/BASE, NoSQL types, replication, sharding & consistent hashing, federation, denormalization, indexing/SQL tuning, transactions & isolation, caching layers, 4 strategies (cache-aside, write-through, write-behind, refresh-ahead), eviction, stampede/penetration/avalanche, Redis | 100 |
| [03-async-distributed-and-reliability.md](./03-async-distributed-and-reliability.md) | Message/task queues, delivery semantics, DLQ, back pressure, idempotency, Kafka vs RabbitMQ, event sourcing/CQRS, Raft/Paxos, sagas/2PC, clocks, Bloom filter/HLL/CMS, locks & fencing, ID generation, gossip/CRDT/CDC, circuit breaker/retry/bulkhead, HA & DR | 100 |
| [04-api-networking-security-monitoring.md](./04-api-networking-security-monitoring.md) | HTTP/1.1–3, TCP/UDP, TLS, REST/RPC/gRPC/GraphQL, WebSockets/SSE/WebRTC, auth (OAuth2/OIDC/JWT), OWASP, 10 performance antipatterns, monitoring (health/availability/performance/security/usage), tracing, alerting & SLO burn, cloud design patterns | 100 |
| [05-lld-oop-patterns-concurrency.md](./05-lld-oop-patterns-concurrency.md) | OOP, class relationships, SOLID & other principles, UML, all GoF creational/structural/behavioral patterns (+ Object Pool, DI, Null Object), concurrency primitives, deadlocks, producer-consumer, thread pools, classic concurrency problems | 100 |
| **Total** | | **500** |

## Suggested 5-day rotation

| Day | Do |
|---|---|
| 1 | File 01 (🟢 + 🟡) |
| 2 | File 02 |
| 3 | File 03 |
| 4 | File 04 |
| 5 | File 05, then re-do all ❌ items |

## Where to go next

- Full interview framework: [../01-interview-framework.md](../01-interview-framework.md)
- Long-form question banks: [../02-hld-question-bank.md](../02-hld-question-bank.md) · [../03-lld-question-bank.md](../03-lld-question-bank.md)
- Numbers and trade-off cheat sheets: [../05-numbers-and-formulas-cheatsheet.md](../05-numbers-and-formulas-cheatsheet.md) · [../06-tradeoffs-cheatsheet.md](../06-tradeoffs-cheatsheet.md)
- Study plans: [../09-study-plans.md](../09-study-plans.md)
- Module deep-dives: [HLD](../../HLD/) · [LLD](../../LLD/)

> Answers are deliberately short and paraphrased; numbers (e.g. IOPS limits, default timeouts) vary by product version — treat them as interview-grade approximations.
