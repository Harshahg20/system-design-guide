# Structural Design Patterns

Structural patterns answer: **"how do I compose classes and objects into larger structures while keeping them flexible?"** They are mostly about *wrapping* and *composition*: Adapter, Facade, Proxy and Decorator all wrap another object but with different intents; Composite builds trees; Bridge splits two hierarchies; Flyweight shares state. The single most-asked comparison in interviews is **Adapter vs Facade vs Proxy vs Decorator**, so this module's files each contain a look-alike table. Every file follows the same layout: Intent → "before" code with the pain → Structure (mermaid) → runnable Python → real-world usage → pros/cons → look-alikes → thread-safety → interview Q&A → mistakes → cheat sheet.

## Learning path

| Order | File | Roadmap node(s) | Time | Why it matters |
|---|---|---|---|---|
| 1 | [Adapter](01-adapter.md) | Design patterns (structural) | 13 min | Wrap 3rd-party/legacy APIs; ports & adapters; vendor swap |
| 2 | [Bridge](02-bridge.md) | Design patterns (structural) | 13 min | Kill M×N class explosion; abstraction × implementation |
| 3 | [Composite](03-composite.md) | Design patterns (structural) | 14 min | Trees: file systems, menus, bundles; uniform treatment |
| 4 | [Decorator](04-decorator.md) | Design patterns (structural) | 14 min | Stackable behaviour; function decorators; middleware |
| 5 | [Facade](05-facade.md) | Design patterns (structural) | 12 min | One simple entry point; orchestration; `ParkingLot`-style controllers |
| 6 | [Flyweight](06-flyweight.md) | Design patterns (structural) | 13 min | Share immutable state; memory optimisation |
| 7 | [Proxy](07-proxy.md) | Design patterns (structural) | 15 min | Lazy, protection, caching, remote proxies; Spring AOP |

Prerequisites: [Class relationships](../01-foundations/03-class-relationships.md), [SOLID](../01-foundations/04-solid-principles.md), and the [creational patterns](../02-creational-patterns/README.md). Next: [Behavioral patterns](../04-behavioral-patterns/README.md).

## Which wrapper? (quick chooser)

| You want to… | Pattern | Interface relationship |
|---|---|---|
| Make an incompatible class fit what clients expect | **Adapter** | Changes it |
| Add behaviour dynamically, stackable | **Decorator** | Keeps it (+ adds) |
| Control access: lazy, auth, cache, remote | **Proxy** | Keeps it (guards) |
| Simplify a complex subsystem | **Facade** | New simpler one |
| Treat leaf and group uniformly | **Composite** | Shared component interface |
| Vary abstraction and implementation independently | **Bridge** | Two linked hierarchies |
| Save memory with many similar objects | **Flyweight** | Shared immutable instances |

## Interview hot-spots
- **Adapter vs Facade vs Proxy vs Decorator** (every file has the nuance; see [Proxy](07-proxy.md) and [Decorator](04-decorator.md)).
- **Decorator vs inheritance** — subclass explosion and runtime composition; Python `@decorator` vs the GoF pattern.
- **Bridge vs Strategy vs Adapter**.
- **Composite**: transparent vs safe, cycle prevention, caching aggregates; the in-memory file system problem.
- **Flyweight**: intrinsic vs extrinsic state, immutability, interning.
- **Virtual proxy lazy init** (double-checked locking) and Spring's proxy-based `@Transactional` self-invocation gotcha.

## Practice problems
- [In-memory file system](../06-lld-problems/34-in-memory-file-system.md) — Composite.
- [Coffee vending machine](../06-lld-problems/10-coffee-vending-machine.md) — Decorator.
- [Notification system](../06-lld-problems/24-notification-system.md) — Adapter, Bridge, Decorator.
- [Logging framework](../06-lld-problems/05-logging-framework.md) — Bridge, Decorator, Facade.
- [Chess game](../06-lld-problems/25-chess-game.md) — Flyweight, Composite.
- [Rate limiter](../06-lld-problems/18-rate-limiter.md) — Proxy.
- [Parking lot](../06-lld-problems/01-parking-lot.md) — Facade.
- Cross-reference: [Pattern-to-problem matrix](../07-topic-mapping/03-pattern-to-problem-matrix.md) · [Pattern selection cheatsheet](../04-behavioral-patterns/12-pattern-selection-cheatsheet.md).
