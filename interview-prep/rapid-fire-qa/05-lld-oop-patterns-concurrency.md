# Rapid-Fire Q&A 05 — LLD: OOP, SOLID, Design Patterns & Concurrency

> **Scope:** OOP pillars · class relationships · SOLID · other principles · UML · creational / structural / behavioral patterns (all 23 GoF + Object Pool, DI, Null Object) · concurrency primitives & problems · LLD problem-solving heuristics.
> **How to use:** cover the answer, say it aloud, then check. 🟢 basic · 🟡 intermediate · 🔴 advanced. Back to [index](./README.md).

---

## 1. OOP fundamentals

**Q1. 🟢 Four pillars of OOP?**
Encapsulation (hide state behind methods), Abstraction (expose essential behaviour, hide detail), Inheritance (reuse/specialise via is-a), Polymorphism (one interface, many implementations).
Deep-dive: [../../LLD/01-foundations/02-oop-fundamentals.md](../../LLD/01-foundations/02-oop-fundamentals.md)

**Q2. 🟢 Abstract class vs interface?**
Interface: contract only (Python: `Protocol`/ABC with abstract methods); multiple implementation allowed. Abstract class: partial implementation + shared state, single inheritance in most languages. Use interface for capability, abstract class for shared template behaviour.

**Q3. 🟢 Overloading vs overriding?**
Overloading: same name, different parameters, resolved at compile time (not native in Python). Overriding: subclass replaces a base method, resolved at runtime (polymorphism).

**Q4. 🟡 Composition over inheritance — why?**
Inheritance couples subclass to parent internals (fragile base class), makes hierarchies rigid, and explodes combinations. Composition ("has-a" + delegation) swaps behaviour at runtime and is easier to test.
Deep-dive: [../../LLD/01-foundations/03-class-relationships.md](../../LLD/01-foundations/03-class-relationships.md)

**Q5. 🟢 Association vs aggregation vs composition vs dependency?**
Dependency: uses temporarily (method param). Association: knows about (field). Aggregation: whole-part, part can outlive whole (Team–Player). Composition: strong ownership, part dies with whole (House–Room).

**Q6. 🟡 Static vs dynamic dispatch / polymorphism types?**
Compile-time (overloading, generics) vs runtime (overriding via vtable/duck typing). Python is dynamic—duck typing and ABCs.

**Q7. 🟡 Encapsulation in Python?**
Convention-based: `_protected`, `__private` (name-mangled); use `@property` for controlled access; dataclasses with `frozen=True` for immutability.

**Q8. 🟢 What is an enum good for in LLD?**
Fixed set of states/types (VehicleType, OrderStatus) to avoid magic strings and enable exhaustive checks; can carry behaviour (state/strategy-like).

**Q9. 🟡 Immutability — benefits?**
Thread-safe without locks, safe as dict keys/cached values, easier reasoning. Use frozen dataclasses/tuples; copy-on-write for updates.

**Q10. 🟡 When is inheritance appropriate?**
True is-a relationships satisfying LSP, shared invariants, and a stable base (e.g. `Account → SavingsAccount`). Otherwise prefer composition/interfaces.

**Q11. 🟡 Dependency injection — what and why?**
Pass collaborators in (constructor) rather than instantiating inside; enables swapping implementations and mocking in tests; supports DIP. Containers (Spring, Dagger) automate wiring but manual constructor injection is often enough.
Deep-dive: [../../LLD/02-creational-patterns/06-object-pool-and-dependency-injection.md](../../LLD/02-creational-patterns/06-object-pool-and-dependency-injection.md)

## 2. SOLID & other principles

**Q12. 🟢 State SOLID.**
S: Single Responsibility; O: Open/Closed; L: Liskov Substitution; I: Interface Segregation; D: Dependency Inversion.
Deep-dive: [../../LLD/01-foundations/04-solid-principles.md](../../LLD/01-foundations/04-solid-principles.md)

**Q13. 🟢 Single Responsibility Principle — example violation?**
`Invoice` that computes totals, prints PDFs, and saves to DB has three reasons to change. Split into `Invoice`, `InvoicePrinter`, `InvoiceRepository`.

**Q14. 🟡 Open/Closed — how to achieve?**
Extend behaviour without modifying existing code via polymorphism/strategy: add a new `DiscountStrategy` class rather than another `if/elif` branch in a function.

**Q15. 🟡 Liskov Substitution — classic violation?**
`Square extends Rectangle` where setting width changes height breaks callers that assume independent dimensions. Subtypes must honour base-type contracts (pre/post-conditions, invariants).

**Q16. 🟡 Interface Segregation?**
Don't force clients to depend on methods they don't use: split a fat `Worker` interface into `Workable`, `Eatable` so a `Robot` isn't forced to implement `eat()`.

**Q17. 🟡 Dependency Inversion vs Dependency Injection?**
DIP: depend on abstractions; high-level policy shouldn't depend on low-level details (principle). DI: technique to supply dependencies from outside (mechanism) that helps realise DIP.

**Q18. 🟡 DRY, KISS, YAGNI — define and note tension.**
Don't repeat knowledge; keep it simple; don't build speculative features. Tension: premature abstraction for DRY violates YAGNI; duplicate twice, abstract on the third time ("rule of three").
Deep-dive: [../../LLD/01-foundations/05-other-design-principles.md](../../LLD/01-foundations/05-other-design-principles.md)

**Q19. 🟡 Law of Demeter?**
A unit should talk only to its immediate friends: avoid `a.getB().getC().doX()`. Add a delegating method; reduces coupling.

**Q20. 🟡 Tell, Don't Ask?**
Instead of pulling state and deciding outside (`if account.balance > x: account.balance -= x`), tell the object to do it (`account.withdraw(x)`), keeping invariants inside.

**Q21. 🟡 Cohesion and coupling?**
Aim for high cohesion (class does one related thing) and low coupling (few, abstract dependencies). They drive maintainability.

**Q22. 🔴 How to spot an SRP/OCP violation in a code review?**
Giant `if/elif` or `switch` on type that grows with each feature; class name with "And"/"Manager" doing many things; changes to unrelated features touch the same class.

**Q23. 🟡 GRASP principles one-liners?**
Information Expert (assign responsibility to the class with the data), Creator, Controller, Low Coupling, High Cohesion, Polymorphism, Pure Fabrication, Indirection, Protected Variations.

## 3. UML & LLD process

**Q24. 🟢 Which UML diagrams to draw in an LLD interview?**
Class diagram (entities, relationships, key methods) primarily; sequence diagram for key flows; state diagram for stateful entities (elevator, order). Use-case list at the start.
Deep-dive: [../../LLD/01-foundations/06-uml-diagrams.md](../../LLD/01-foundations/06-uml-diagrams.md)

**Q25. 🟡 UML arrows: inheritance, realization, composition, aggregation?**
Inheritance: solid line + hollow triangle. Realization: dashed + hollow triangle. Composition: filled diamond at whole. Aggregation: hollow diamond. Dependency: dashed open arrow.

**Q26. 🟢 Steps to answer an LLD question?**
Clarify requirements → identify actors/use cases → find nouns (entities) and verbs (methods) → define relationships → apply patterns where they fit → code core flows → discuss extensibility/concurrency/tests.
Deep-dive: [../../LLD/01-foundations/01-how-to-answer-an-lld-interview.md](../../LLD/01-foundations/01-how-to-answer-an-lld-interview.md)

**Q27. 🟡 How do you avoid over-engineering in an LLD round?**
Start from requirements; add a pattern only when you can name the variation point it protects. Say "I'd add X if requirement Y arrives" rather than coding speculative layers.

**Q28. 🟡 How do you design for testability?**
Inject dependencies (clock, repo, notifier), keep pure logic separate from I/O, small interfaces, deterministic time/random via injection, avoid global singletons.
Deep-dive: [../../LLD/01-foundations/07-lld-vs-hld-and-api-design.md](../../LLD/01-foundations/07-lld-vs-hld-and-api-design.md)

**Q29. 🟡 Error handling in an LLD design?**
Domain-specific exceptions (`InsufficientFundsError`), validate at boundaries, fail fast, don't swallow, return Result objects where failure is expected, keep state consistent on failure (atomic updates).

**Q30. 🟡 Where does the "roadmap node → LLD" mapping help?**
It shows e.g. rate limiter → Strategy, LRU cache → HashMap + DoublyLinkedList, pub/sub → Observer, circuit breaker → State.
Deep-dive: [../../LLD/07-topic-mapping/01-roadmap-to-lld-map.md](../../LLD/07-topic-mapping/01-roadmap-to-lld-map.md)

## 4. Creational patterns

**Q31. 🟢 Singleton — what and risks?**
One instance with global access (config, logger, registry). Risks: hidden global state, hard testing, thread-safety on lazy init, violates SRP. Prefer DI of a single shared instance. Python: module-level instance or `__new__` with lock.
Deep-dive: [../../LLD/02-creational-patterns/01-singleton.md](../../LLD/02-creational-patterns/01-singleton.md)

**Q32. 🟡 Thread-safe lazy Singleton — how?**
Double-checked locking (check, lock, re-check), eager init at import, or initialization-on-demand holder (Java), Python module singleton. Beware memory-visibility issues in languages without proper barriers (volatile).

**Q33. 🟢 Factory Method?**
Define a creation interface and let subclasses decide which class to instantiate (`NotificationFactory.create("email")`), removing `new` from client code.
Deep-dive: [../../LLD/02-creational-patterns/02-factory-method.md](../../LLD/02-creational-patterns/02-factory-method.md)

**Q34. 🟡 Simple Factory vs Factory Method vs Abstract Factory?**
Simple factory: one function/class with a switch (not GoF). Factory Method: inheritance-based, subclass overrides creation. Abstract Factory: creates *families* of related objects (UI toolkit: Button+Checkbox for Windows vs Mac).
Deep-dive: [../../LLD/02-creational-patterns/03-abstract-factory.md](../../LLD/02-creational-patterns/03-abstract-factory.md)

**Q35. 🟢 Builder — when?**
Objects with many optional parameters or multi-step construction; fluent API, immutable result, validation in `build()` (e.g. `HttpRequest.builder().url().header().build()`). Avoids telescoping constructors.
Deep-dive: [../../LLD/02-creational-patterns/04-builder.md](../../LLD/02-creational-patterns/04-builder.md)

**Q36. 🟡 Prototype pattern?**
Create objects by cloning an existing instance (deep vs shallow copy) — useful when construction is expensive or for template objects (game units, document templates). Python: `copy.deepcopy`.
Deep-dive: [../../LLD/02-creational-patterns/05-prototype.md](../../LLD/02-creational-patterns/05-prototype.md)

**Q37. 🟡 Object Pool pattern — when and pitfalls?**
Reuse expensive objects (DB connections, threads) instead of creating/destroying. Pitfalls: leaks (not returning), stale state (reset on release), pool sizing, thread-safety, blocking vs failing when exhausted.
Deep-dive: [../../LLD/02-creational-patterns/06-object-pool-and-dependency-injection.md](../../LLD/02-creational-patterns/06-object-pool-and-dependency-injection.md)

**Q38. 🟡 Shallow vs deep copy gotcha?**
Shallow copies share nested mutable objects—mutating a nested list affects the clone. Deep copy duplicates the graph (cost, cycles handled by `deepcopy` memo).

**Q39. 🟡 Which creational pattern for a parking lot's vehicle creation, a report generator with many options, and a DB connection manager?**
Factory (vehicle type), Builder (report options), Singleton/Object Pool (connection manager).

## 5. Structural patterns

**Q40. 🟢 Adapter?**
Converts one interface into another expected by the client (wrap a third-party payment SDK to your `PaymentGateway` interface). Object adapter (composition) preferred over class adapter.
Deep-dive: [../../LLD/03-structural-patterns/01-adapter.md](../../LLD/03-structural-patterns/01-adapter.md)

**Q41. 🟡 Bridge vs Adapter?**
Adapter fixes incompatibility *after* the fact. Bridge is designed upfront to decouple abstraction from implementation so both vary independently (Shape × Renderer; Notification × Channel).
Deep-dive: [../../LLD/03-structural-patterns/02-bridge.md](../../LLD/03-structural-patterns/02-bridge.md)

**Q42. 🟢 Composite?**
Treat individual objects and compositions uniformly via a shared interface (File/Folder, UI widgets, org chart). Operations recurse over children.
Deep-dive: [../../LLD/03-structural-patterns/03-composite.md](../../LLD/03-structural-patterns/03-composite.md)

**Q43. 🟢 Decorator?**
Wrap an object to add behaviour dynamically while keeping the same interface (coffee + milk + sugar; stream wrappers; middleware). Alternative to subclass explosion.
Deep-dive: [../../LLD/03-structural-patterns/04-decorator.md](../../LLD/03-structural-patterns/04-decorator.md)

**Q44. 🟡 Decorator vs Proxy vs Adapter?**
All wrap an object. Decorator: same interface, adds behaviour. Proxy: same interface, controls access (lazy load, auth, cache). Adapter: *different* interface.

**Q45. 🟢 Facade?**
Simplified unified interface over a complex subsystem (`HomeTheater.watchMovie()` orchestrating amp, projector, lights). Reduces coupling; doesn't forbid direct subsystem access.
Deep-dive: [../../LLD/03-structural-patterns/05-facade.md](../../LLD/03-structural-patterns/05-facade.md)

**Q46. 🟡 Flyweight?**
Share intrinsic (immutable) state among many objects to save memory; extrinsic state passed in (characters in a text editor, tree sprites in games, chess piece types). Trade CPU/complexity for memory.
Deep-dive: [../../LLD/03-structural-patterns/06-flyweight.md](../../LLD/03-structural-patterns/06-flyweight.md)

**Q47. 🟡 Proxy types?**
Virtual (lazy init), protection (access control), remote (RPC stub), caching, logging/smart reference.
Deep-dive: [../../LLD/03-structural-patterns/07-proxy.md](../../LLD/03-structural-patterns/07-proxy.md)

**Q48. 🟡 Which pattern models a file system, a middleware chain, and a legacy-API wrapper?**
Composite; Decorator (or Chain of Responsibility); Adapter.

**Q49. 🟡 Python's `@decorator` — same as the Decorator pattern?**
Related in spirit (wrapping behaviour) but function-level; the GoF Decorator wraps objects implementing the same interface. Both add behaviour without modifying the wrapped thing.

## 6. Behavioral patterns

**Q50. 🟢 Strategy?**
Encapsulate interchangeable algorithms behind an interface and select at runtime (payment methods, pricing, sorting, rate-limit algorithms). Eliminates conditionals.
Deep-dive: [../../LLD/04-behavioral-patterns/03-strategy.md](../../LLD/04-behavioral-patterns/03-strategy.md)

**Q51. 🟢 Observer?**
One-to-many dependency: subject notifies subscribed observers on change (event listeners, pub/sub, stock tickers). Watch for memory leaks (unsubscribe), notification order, and exceptions in observers.
Deep-dive: [../../LLD/04-behavioral-patterns/02-observer.md](../../LLD/04-behavioral-patterns/02-observer.md)

**Q52. 🟡 Observer vs Pub/Sub?**
Observer: subject holds direct references to observers (in-process, synchronous). Pub/Sub: a broker decouples publishers and subscribers (topics, async, across processes).

**Q53. 🟢 State pattern?**
Object behaviour changes with internal state; each state is a class implementing the same interface and handling transitions (vending machine: Idle → HasMoney → Dispensing). Replaces big state `if` chains.
Deep-dive: [../../LLD/04-behavioral-patterns/05-state.md](../../LLD/04-behavioral-patterns/05-state.md)

**Q54. 🟡 State vs Strategy?**
Same structure. Strategy: client picks an algorithm; strategies usually don't know each other. State: context transitions itself; states know about next states; driven by internal events.

**Q55. 🟢 Command?**
Encapsulate a request as an object (execute/undo): queueing, logging, macro commands, undo/redo in editors, remote controls.
Deep-dive: [../../LLD/04-behavioral-patterns/04-command.md](../../LLD/04-behavioral-patterns/04-command.md)

**Q56. 🟡 Implement undo/redo.**
Command with `execute()`/`undo()`; two stacks (undo, redo); executing new command clears redo. Alternative: Memento snapshots for coarse state.
Deep-dive: [../../LLD/06-lld-problems/35-text-editor-undo-redo.md](../../LLD/06-lld-problems/35-text-editor-undo-redo.md)

**Q57. 🟢 Iterator?**
Sequential access to elements without exposing representation (`__iter__`/`__next__`, generators). Allows multiple traversals/strategies (in-order, BFS).
Deep-dive: [../../LLD/04-behavioral-patterns/01-iterator.md](../../LLD/04-behavioral-patterns/01-iterator.md)

**Q58. 🟢 Template Method?**
Base class defines an algorithm skeleton, subclasses override steps (data-processing pipeline: read → transform → write). Inversion of control — "Hollywood principle".
Deep-dive: [../../LLD/04-behavioral-patterns/06-template-method.md](../../LLD/04-behavioral-patterns/06-template-method.md)

**Q59. 🟡 Template Method vs Strategy?**
Template: inheritance, varies steps within a fixed skeleton. Strategy: composition, swaps the entire algorithm. Prefer Strategy for runtime flexibility.

**Q60. 🟡 Visitor?**
Add new operations to an object structure without modifying its classes using double dispatch (`accept(visitor)`). Good when structure is stable but operations change (AST, file system tree: size/export). Bad when new element types are frequent.
Deep-dive: [../../LLD/04-behavioral-patterns/07-visitor.md](../../LLD/04-behavioral-patterns/07-visitor.md)

**Q61. 🟡 Mediator?**
Central object coordinates communication among colleagues so they don't reference each other (chat room, air-traffic control, UI form). Risk: mediator becomes a god-object.
Deep-dive: [../../LLD/04-behavioral-patterns/08-mediator.md](../../LLD/04-behavioral-patterns/08-mediator.md)

**Q62. 🟡 Mediator vs Observer?**
Observer: one-way broadcast, subject unaware of specifics. Mediator: bidirectional coordination logic centralised in one object; colleagues talk only to the mediator.

**Q63. 🟡 Memento?**
Capture and restore an object's internal state without breaking encapsulation (originator creates memento, caretaker stores). Used for snapshots/undo, checkpoints. Mind memory cost — snapshot deltas.
Deep-dive: [../../LLD/04-behavioral-patterns/09-memento.md](../../LLD/04-behavioral-patterns/09-memento.md)

**Q64. 🟢 Chain of Responsibility?**
Pass a request along a chain of handlers until one handles it (support levels, logging levels, middleware, approval chains, ATM cash dispense denominations).
Deep-dive: [../../LLD/04-behavioral-patterns/10-chain-of-responsibility.md](../../LLD/04-behavioral-patterns/10-chain-of-responsibility.md)

**Q65. 🟡 Chain of Responsibility vs Decorator?**
CoR handlers may stop propagation and often only one handles; Decorators always delegate and augment. Middleware pipelines blur both.

**Q66. 🟡 Interpreter?**
Define a grammar as class hierarchy and evaluate sentences (expression evaluators, rule engines, simple query DSLs). Rarely needed; use parser generators for complex grammars.
Deep-dive: [../../LLD/04-behavioral-patterns/11-interpreter-and-null-object.md](../../LLD/04-behavioral-patterns/11-interpreter-and-null-object.md)

**Q67. 🟡 Null Object pattern?**
Provide a do-nothing object implementing the interface instead of `None`, removing null checks (`NullLogger`, `NoDiscount`). Beware hiding real errors.

**Q68. 🟡 Pick the pattern: (a) notifications via email/SMS/push; (b) discount rules; (c) approval workflow; (d) elevator states; (e) game save/restore.**
(a) Strategy/Factory (+ Observer for triggering); (b) Strategy or Decorator; (c) Chain of Responsibility; (d) State; (e) Memento.
Deep-dive: [../../LLD/04-behavioral-patterns/12-pattern-selection-cheatsheet.md](../../LLD/04-behavioral-patterns/12-pattern-selection-cheatsheet.md)

**Q69. 🟡 Pattern ↔ problem examples?**
Parking lot: Strategy (pricing), Factory (vehicle/spot), Singleton (lot). Logger: Chain/Singleton/Strategy. Vending machine: State. Elevator: State+Strategy. Pub/Sub: Observer. Text editor: Command+Memento.
Deep-dive: [../../LLD/07-topic-mapping/03-pattern-to-problem-matrix.md](../../LLD/07-topic-mapping/03-pattern-to-problem-matrix.md)

**Q70. 🔴 When are design patterns harmful?**
When used to look clever: unnecessary indirection, class explosion, harder debugging. Patterns document known solutions; apply when the problem force exists. In Python many (Strategy, Iterator, Command) collapse into functions/first-class objects.

**Q71. 🟡 How would you add a new payment method without changing existing code?**
Define `PaymentStrategy` interface, add `UpiPayment` class, register it in a factory/registry (config-driven). OCP satisfied; existing strategies untouched; add tests for the new one.

## 7. Concurrency fundamentals

**Q72. 🟢 Process vs thread?**
Process: isolated address space, heavier, IPC needed. Thread: shares memory within process, lighter, context-switch cheap but needs synchronisation.
Deep-dive: [../../LLD/05-concurrency/01-concurrency-fundamentals.md](../../LLD/05-concurrency/01-concurrency-fundamentals.md)

**Q73. 🟢 Concurrency vs parallelism?**
Concurrency: structuring tasks that overlap in time (may be one core). Parallelism: tasks literally running simultaneously on multiple cores.

**Q74. 🟢 What is a race condition?**
Outcome depends on unsynchronised interleaving of operations on shared state, e.g. `counter += 1` (read-modify-write) lost updates. Fix with locks, atomics, or avoiding shared mutable state.

**Q75. 🟢 Mutex vs semaphore?**
Mutex: exclusive ownership lock (one thread at a time; owner unlocks). Semaphore: counter allowing N concurrent holders (resource pool, rate-limiting); binary semaphore ≈ mutex but without ownership.

**Q76. 🟡 Condition variables — why use them?**
Let threads wait efficiently for a condition (queue not empty) and be signalled, instead of busy-waiting. Always wait in a `while` loop (spurious wakeups) while holding the lock.

**Q77. 🟡 Four Coffman deadlock conditions and prevention?**
Mutual exclusion, hold-and-wait, no preemption, circular wait. Break one: global lock ordering (most practical), try-lock with timeout, acquire all at once, avoid nested locks.

**Q78. 🟡 Deadlock vs livelock vs starvation?**
Deadlock: threads blocked forever waiting on each other. Livelock: threads keep reacting but make no progress (two people sidestepping). Starvation: a thread never gets resources (unfair scheduling/priority).

**Q79. 🟡 What is the Python GIL and its implication?**
CPython lets only one thread run bytecode at a time: threads don't speed up CPU-bound work (use `multiprocessing`/native extensions) but do help I/O-bound work. Compound operations still need locks (`counter += 1` isn't atomic).

**Q80. 🟡 Reentrant lock (RLock) — why?**
Same thread may acquire repeatedly without self-deadlock (recursive/nested calls to locked methods). Slightly slower; can mask design issues.

**Q81. 🔴 Compare-and-swap (CAS) and lock-free?**
Atomic hardware instruction: update only if the current value equals expected. Enables lock-free counters/queues; issues: ABA problem, retry spin under contention, complexity. Use for simple counters, not complex structures.

**Q82. 🟡 Reader-writer lock?**
Many concurrent readers or one exclusive writer; boosts read-heavy workloads. Beware writer starvation or reader starvation depending on preference; sometimes a copy-on-write snapshot is simpler.

**Q83. 🟡 volatile / memory visibility / happens-before?**
Without synchronisation, one thread's writes may not be visible to another due to caches/reordering. Locks, volatile/atomics, and thread start/join establish happens-before. Python's GIL hides much of this, other languages don't.

**Q84. 🟡 Async/await vs threads?**
Async: single-threaded cooperative multitasking via event loop — excellent for many I/O-bound tasks with low overhead; blocking calls stall everything. Threads: preemptive, simpler for blocking libraries, higher memory/context cost.

**Q85. 🟡 Optimistic vs pessimistic concurrency in LLD?**
Pessimistic: lock before changing (ticket seat reservation under lock). Optimistic: version check at commit and retry. Pick based on contention.

## 8. Concurrency patterns & problems

**Q86. 🟢 Producer-consumer?**
Producers put items into a bounded thread-safe queue; consumers take. Bounded size gives back-pressure; implement with Condition vars/semaphores or `queue.Queue`.
Deep-dive: [../../LLD/05-concurrency/02-concurrency-patterns.md](../../LLD/05-concurrency/02-concurrency-patterns.md)

**Q87. 🟡 Thread pool — why and sizing?**
Reuse a fixed set of worker threads to avoid creation cost and limit concurrency. Sizing: CPU-bound ≈ #cores; I/O-bound ≈ cores × (1 + wait/compute). Choose queue bounds and rejection policy.

**Q88. 🟡 Implement a blocking bounded queue.**
Lock + two conditions (`not_full`, `not_empty`) + deque. `put`: while full wait(not_full); append; notify(not_empty). `get`: mirror.
Deep-dive: [../../LLD/05-concurrency/03-concurrency-problems.md](../../LLD/05-concurrency/03-concurrency-problems.md)

**Q89. 🟡 Dining philosophers — solutions?**
Resource ordering (always lock lower-numbered fork first), limit to N−1 diners (semaphore), try-lock with back-off, or a waiter/arbitrator. Demonstrates deadlock avoidance.

**Q90. 🟡 FooBar alternate / ZeroEvenOdd / H2O — what do they test?**
Thread signalling and ordering with semaphores/conditions/barriers: enforce a deterministic sequence between threads without busy waiting.

**Q91. 🟡 Thread-safe LRU cache with TTL — design points.**
HashMap + doubly-linked list for O(1) get/put; guard with a lock (or striped locks/sharded caches for contention); store expiry timestamps with lazy expiry on access plus a background sweeper; avoid holding the lock during loading (use per-key futures to prevent stampede).
Deep-dive: [../../LLD/06-lld-problems/13-lru-cache.md](../../LLD/06-lld-problems/13-lru-cache.md)

**Q92. 🟡 How does ConcurrentHashMap (Java) avoid a global lock?**
Fine-grained: CAS on empty bins and synchronized on the head node of a bucket (Java 8+), previously segment locks; reads are mostly lock-free.
Deep-dive: [../../LLD/06-lld-problems/12-hash-map.md](../../LLD/06-lld-problems/12-hash-map.md)

**Q93. 🟡 Actor model?**
Each actor owns private state and communicates via asynchronous messages processed one at a time from a mailbox — no shared memory, no locks (Erlang, Akka). Failures handled by supervision.

**Q94. 🟡 Futures/promises?**
Handles to results of async computations; compose with `then`/`await`, with timeouts and cancellation. Prefer over manual thread join + shared variables.

**Q95. 🟡 How do you make a parking-lot "assign nearest spot" thread-safe?**
Atomically claim a spot: lock around allocate (or lock-free using per-spot CAS flags / concurrent priority queue per spot type); release returns it; keep operations short. Double booking is the bug to prevent.
Deep-dive: [../../LLD/06-lld-problems/01-parking-lot.md](../../LLD/06-lld-problems/01-parking-lot.md)

**Q96. 🟡 How do you prevent two users booking the same seat in a movie-ticket LLD?**
Atomic state transition AVAILABLE → LOCKED(user, expiry) under lock or CAS, confirm on payment, auto-release on timeout, final BOOKED. Idempotent confirm.
Deep-dive: [../../LLD/06-lld-problems/26-movie-ticket-booking.md](../../LLD/06-lld-problems/26-movie-ticket-booking.md)

**Q97. 🟡 Design a rate limiter class — patterns involved?**
Strategy (token bucket, sliding window algorithms), Factory for limiter selection, thread-safe counters/locks per key, injectable clock for tests.
Deep-dive: [../../LLD/06-lld-problems/18-rate-limiter.md](../../LLD/06-lld-problems/18-rate-limiter.md)

**Q98. 🟡 Design a pub/sub system class design.**
`Broker` with topics → subscriber lists; `Publisher.publish(topic, msg)`; subscribers via Observer; delivery through per-subscriber queues + worker threads for isolation; handle slow subscribers, ack/retry, and unsubscribe safely.
Deep-dive: [../../LLD/06-lld-problems/17-pub-sub-system.md](../../LLD/06-lld-problems/17-pub-sub-system.md)

**Q99. 🟡 Elevator system: which patterns & concurrency concerns?**
State (moving/idle/door open), Strategy (scheduling like SCAN/LOOK), Observer (floor displays), Command (requests); concurrency: request queue safe for multiple button presses, single controller thread per elevator.
Deep-dive: [../../LLD/06-lld-problems/15-elevator-system.md](../../LLD/06-lld-problems/15-elevator-system.md)

**Q100. 🔴 How do you test concurrent code?**
Deterministic unit tests with injected schedulers/clocks, stress tests with many threads and invariants checked (no lost updates/double bookings), run repeatedly (flaky = bug), use race detectors/thread sanitizers, property-based testing, and minimise shared state by design.
Deep-dive: [../../LLD/05-concurrency/03-concurrency-problems.md](../../LLD/05-concurrency/03-concurrency-problems.md)
