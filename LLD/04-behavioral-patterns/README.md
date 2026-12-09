# Behavioral Design Patterns

Behavioral patterns describe **how objects communicate, share responsibility and vary their behaviour**. They are the most heavily tested family in LLD interviews: nearly every problem (parking lot, vending machine, elevator, notification system, text editor, rate limiter) needs at least one of Strategy, State, Observer or Command. This module teaches each pattern with a "before" code smell, a runnable "after" Python implementation, real-world uses, the look-alike patterns it is confused with, and interview Q&A. It finishes with a selection cheat sheet that maps smells to patterns and warns against over-engineering.

## Learning path

| Order | File | Roadmap node(s) | Time | Why it matters |
|---|---|---|---|---|
| 1 | [01-iterator.md](01-iterator.md) | Application layer (collections, pagination) | 12 min | Language-native; hides representation, lazy traversal |
| 2 | [02-observer.md](02-observer.md) | Monitoring, Pub/Sub, Event-driven | 15 min | Most common "notify" requirement; leads to pub/sub |
| 3 | [03-strategy.md](03-strategy.md) | Load-balancing algorithms, eviction, throttling | 13 min | Highest-frequency LLD pattern; kills `if/else` |
| 4 | [04-command.md](04-command.md) | Task queues, background jobs, CQRS | 14 min | Undo/redo, queues, schedulers |
| 5 | [05-state.md](05-state.md) | Async request-reply, circuit breaker, sagas | 15 min | Lifecycle problems (vending, elevator, orders) |
| 6 | [06-template-method.md](06-template-method.md) | Frameworks / lifecycle hooks | 11 min | Reuse a fixed flow; contrast with Strategy |
| 7 | [07-visitor.md](07-visitor.md) | Pipes & filters, tree processing | 15 min | Expression problem; file system operations |
| 8 | [08-mediator.md](08-mediator.md) | API gateway, message broker, orchestration | 13 min | Dispatcher/controller designs |
| 9 | [09-memento.md](09-memento.md) | Snapshots, event-sourcing checkpoints | 12 min | State restore, undo hybrid with Command |
| 10 | [10-chain-of-responsibility.md](10-chain-of-responsibility.md) | API gateway filters, middleware | 14 min | Pipelines, escalation, rate-limit/auth chains |
| 11 | [11-interpreter-and-null-object.md](11-interpreter-and-null-object.md) | Rules engines, no-op defaults | 15 min | Rule/filter DSLs; removing null checks |
| 12 | [12-pattern-selection-cheatsheet.md](12-pattern-selection-cheatsheet.md) | All patterns | 12 min | Decision flowchart, smell → pattern, all 23 GoF one-liners |

Recommended reading order for a rushed prep (1 evening): **Strategy → State → Observer → Command → Chain of Responsibility → cheat sheet**, then skim the rest.

## Interview hot-spots

- **Strategy vs State vs Command** is the single most asked comparison; each file has a table, and the [cheat sheet](12-pattern-selection-cheatsheet.md) consolidates it.
- **Observer vs Pub/Sub vs Mediator**: know the coupling, direction and broker differences ([Observer](02-observer.md), [Mediator](08-mediator.md)).
- **Chain of Responsibility vs Decorator**: may-stop vs always-delegate ([CoR](10-chain-of-responsibility.md)).
- **Undo/redo design**: Command stack vs Memento snapshots ([Command](04-command.md), [Memento](09-memento.md)).
- **Thread-safety of Observer/Command/Strategy** shows up as follow-ups; see [concurrency patterns](../05-concurrency/02-concurrency-patterns.md).
- Be able to say which patterns you *rejected* and why (over-engineering warnings in the cheat sheet).

## Practice problems

| Pattern | LLD problems to practise |
|---|---|
| Strategy | [Parking Lot](../06-lld-problems/01-parking-lot.md), [Rate Limiter](../06-lld-problems/18-rate-limiter.md), [LRU Cache](../06-lld-problems/13-lru-cache.md), [Splitwise](../06-lld-problems/23-splitwise.md) |
| State | [Vending Machine](../06-lld-problems/02-vending-machine.md), [Elevator](../06-lld-problems/15-elevator-system.md), [ATM](../06-lld-problems/14-atm.md), [Movie Ticket Booking](../06-lld-problems/26-movie-ticket-booking.md) |
| Observer | [Pub/Sub System](../06-lld-problems/17-pub-sub-system.md), [Notification System](../06-lld-problems/24-notification-system.md), [Cricinfo](../06-lld-problems/33-cricinfo.md) |
| Command | [Text Editor Undo/Redo](../06-lld-problems/35-text-editor-undo-redo.md), [Job Scheduler](../06-lld-problems/36-job-scheduler.md) |
| Chain of Responsibility | [Logging Framework](../06-lld-problems/05-logging-framework.md), [Call Center](../06-lld-problems/11-call-center.md) |
| Visitor / Composite / Iterator | [In-Memory File System](../06-lld-problems/34-in-memory-file-system.md) |
| Mediator | [Traffic Signal](../06-lld-problems/06-traffic-signal-system.md), [Ride Sharing](../06-lld-problems/27-ride-sharing.md) |

Full coverage: [pattern × problem matrix](../07-topic-mapping/03-pattern-to-problem-matrix.md). Related modules: [creational patterns](../02-creational-patterns/README.md), [structural patterns](../03-structural-patterns/README.md), [concurrency](../05-concurrency/README.md), [LLD problems](../06-lld-problems/README.md).
