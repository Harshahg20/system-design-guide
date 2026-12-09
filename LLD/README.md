# LLD — Low-Level Design (Object-Oriented Design)

LLD (a.k.a. OOD / machine-coding round) asks you to turn a vague product ("design a parking lot") into
**clean classes, interfaces, relationships and working code** that are extensible, testable and thread-safe.
HLD answers *"which boxes?"*; LLD answers *"what is inside one box?"*.

All code is **Python 3.10+**, runnable, with demo output. Concepts transfer directly to Java / C++ / Go / C#.

## Module map

| # | Module | What's inside |
|---|---|---|
| 01 | [Foundations](./01-foundations/README.md) | LLD interview framework, OOP, class relationships, SOLID, other principles (DRY/KISS/YAGNI/LoD), UML, API design |
| 02 | [Creational patterns](./02-creational-patterns/README.md) | Singleton, Factory Method, Abstract Factory, Builder, Prototype, Object Pool & DI |
| 03 | [Structural patterns](./03-structural-patterns/README.md) | Adapter, Bridge, Composite, Decorator, Facade, Flyweight, Proxy |
| 04 | [Behavioral patterns](./04-behavioral-patterns/README.md) | Iterator, Observer, Strategy, Command, State, Template Method, Visitor, Mediator, Memento, Chain of Responsibility, Interpreter, Null Object + selection cheat-sheet |
| 05 | [Concurrency](./05-concurrency/README.md) | Locks, semaphores, condvars, CAS, deadlock; producer-consumer, thread pools, reader-writer; runnable classic problems |
| 06 | [LLD problems](./06-lld-problems/README.md) | **36 problems** — easy → hard, each with requirements, UML, code, follow-ups, Q&A |
| 07 | [Topic mapping](./07-topic-mapping/README.md) | **Roadmap → LLD map**, HLD case study → LLD bridge, pattern × problem matrix |

## How the roadmap.sh topics map to LLD

The system-design roadmap is HLD-flavoured, but nearly every node has an LLD angle — e.g.

| Roadmap topic | LLD interview angle |
|---|---|
| Caching strategies, eviction | [LRU cache](./06-lld-problems/13-lru-cache.md), pluggable eviction (Strategy) |
| Load-balancing algorithms | Strategy-based load balancer (round-robin, least-conn, consistent hashing) |
| Rate limiting / Throttling | [Rate limiter](./06-lld-problems/18-rate-limiter.md) (token bucket/sliding window) |
| Message queues / Pub-Sub | [Pub-Sub system](./06-lld-problems/17-pub-sub-system.md), [Notification system](./06-lld-problems/24-notification-system.md) |
| Task queues / background jobs / scheduler | [Job scheduler](./06-lld-problems/36-job-scheduler.md) |
| Circuit breaker / retry / bulkhead | State pattern + decorators — [resilience code](../HLD/11-reliability-resiliency-security/02-resiliency-patterns.md) |
| Monitoring & alerts | Observer + Chain of Responsibility for alert rules |
| CQRS / Event sourcing | Command + Memento; [text editor undo/redo](./06-lld-problems/35-text-editor-undo-redo.md) |
| Idempotent operations | [Digital wallet](./06-lld-problems/22-digital-wallet.md) transfer with idempotency key |
| Leader election, service discovery | Interfaces + registry/heartbeat design |

Full node-by-node table (all ~200 roadmap nodes): **[`07-topic-mapping/01-roadmap-to-lld-map.md`](./07-topic-mapping/01-roadmap-to-lld-map.md)**.

## Recommended order

1. [01-foundations](./01-foundations/README.md) — framework + SOLID (do not skip).
2. Patterns (02 → 03 → 04), reading just the "Intent / Structure / Look-alikes" of each first.
3. [Concurrency fundamentals](./05-concurrency/01-concurrency-fundamentals.md).
4. Problems in order of difficulty: Easy 01–12 → Medium 13–24 → Hard 25–36.
5. [Pattern × problem matrix](./07-topic-mapping/03-pattern-to-problem-matrix.md) to find gaps.

## The 8-step LLD answer (summary)

1. **Clarify** requirements & scope (actors, use-cases, constraints, out of scope).
2. **Identify entities** (nouns) and **behaviours** (verbs).
3. **Relationships** (is-a vs has-a; composition over inheritance).
4. **Interfaces first**, then classes (depend on abstractions).
5. **Apply patterns only where they pay** (Strategy, State, Observer, Factory…).
6. **Code the core flow** end-to-end, then edge cases.
7. **Concurrency & consistency** — what's shared? lock granularity?
8. **Extensibility** — walk through 3 "what if" changes.

Details: [`01-how-to-answer-an-lld-interview.md`](./01-foundations/01-how-to-answer-an-lld-interview.md).
