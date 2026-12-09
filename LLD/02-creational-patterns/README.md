# Creational Design Patterns

Creational patterns answer one question: **"who creates objects, when, and how many?"** — without hard-wiring client code to concrete classes. They protect the rest of your design from changes in *what* gets built (Factory, Abstract Factory), *how* it is assembled (Builder), *how it is copied* (Prototype), *how many exist* (Singleton, Object Pool) and *who supplies collaborators* (Dependency Injection). Each file follows the same layout: Intent → "before" code with the pain → Structure (mermaid) → runnable Python → real-world usage → pros/cons → look-alike comparison → thread-safety → interview Q&A → mistakes → cheat sheet.

## Learning path

| Order | File | Roadmap node(s) | Time | Why it matters |
|---|---|---|---|---|
| 1 | [Singleton](01-singleton.md) | Design patterns (creational) | 15 min | Most-asked *and* most-criticised pattern; double-checked locking, testability |
| 2 | [Factory Method](02-factory-method.md) | Design patterns (creational) | 15 min | Simple factory vs Factory Method; registry-based OCP |
| 3 | [Abstract Factory](03-abstract-factory.md) | Design patterns (creational) | 15 min | Families of products; vs Factory Method |
| 4 | [Builder](04-builder.md) | Design patterns (creational) | 15 min | Many optional params, immutability, validation |
| 5 | [Prototype](05-prototype.md) | Design patterns (creational) | 12 min | Shallow vs deep copy; clone-based creation |
| 6 | [Object Pool & Dependency Injection](06-object-pool-and-dependency-injection.md) | Resource pooling, DIP | 20 min | Connection/thread pools; DI replaces Singleton; testability |

Prerequisites: [SOLID](../01-foundations/04-solid-principles.md) (especially OCP and DIP) and [class relationships](../01-foundations/03-class-relationships.md). Next module: [Structural patterns](../03-structural-patterns/README.md).

## Quick chooser

| You need… | Reach for |
|---|---|
| Exactly one shared instance | Singleton (prefer DI singleton scope) |
| Pick a class at runtime from a key/config | Factory Method / registry |
| Create a consistent *set* of related objects (theme, DB vendor, region) | Abstract Factory |
| Object with many optional/validated fields | Builder |
| Copy a configured/expensive object | Prototype |
| Reuse costly or scarce resources | Object Pool |
| Make classes testable and swappable | Dependency Injection |

## Interview hot-spots
- **Singleton**: thread-safe lazy init (double-checked locking + `volatile`), why it hurts testing, DI alternative, "singleton in a distributed system".
- **Factory Method vs Abstract Factory** (very common compare question).
- **Builder** for immutable objects with validation; Builder vs telescoping constructors.
- **Shallow vs deep copy** in Prototype; what not to clone.
- **Connection/thread pool**: sizing, leaks, timeouts, exhaustion behaviour.
- Pattern *justification*: state the pain first, then name the pattern (see [how to answer an LLD interview](../01-foundations/01-how-to-answer-an-lld-interview.md)).

## Practice problems
- [Logging framework](../06-lld-problems/05-logging-framework.md) — Singleton registry, Factory for appenders/formatters.
- [Notification system](../06-lld-problems/24-notification-system.md) — Factory + Builder.
- [Parking lot](../06-lld-problems/01-parking-lot.md) — factories for vehicles/spots, DI for pricing.
- [Chess game](../06-lld-problems/25-chess-game.md) — Prototype/clone for board simulation, piece factory.
- [Online shopping cart](../06-lld-problems/29-online-shopping-cart.md) — Abstract Factory for regions, Builder for orders.
- Cross-reference all patterns: [Pattern-to-problem matrix](../07-topic-mapping/03-pattern-to-problem-matrix.md) · [Pattern selection cheatsheet](../04-behavioral-patterns/12-pattern-selection-cheatsheet.md).
