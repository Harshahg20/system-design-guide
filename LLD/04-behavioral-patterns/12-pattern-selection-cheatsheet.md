# Design Pattern Selection Cheat Sheet

> **Scope:** all 23 GoF patterns + a few extras · **Level:** Beginner → Advanced · **Read time:** ~12 min
> **Use it:** during an LLD interview to move from "this smells like..." to the right pattern in 10 seconds, and to avoid over-engineering.

## 1. Decision flowchart

Start from the **problem you feel**, not from a pattern name.

```mermaid
flowchart TD
    S([What hurts?]) --> Q1{Creating objects?}
    S --> Q2{Composing / wrapping objects?}
    S --> Q3{Objects talking or varying behaviour?}

    Q1 -->|"Only one instance allowed"| Singleton
    Q1 -->|"Subclass decides which class"| FM[Factory Method]
    Q1 -->|"Families of related products"| AF[Abstract Factory]
    Q1 -->|"Many optional params / step by step"| Builder
    Q1 -->|"Copy an existing complex object"| Prototype
    Q1 -->|"Expensive to create, reuse"| OP[Object Pool]

    Q2 -->|"Incompatible interface"| Adapter
    Q2 -->|"Two dimensions of variation"| Bridge
    Q2 -->|"Part-whole tree"| Composite
    Q2 -->|"Add behaviour dynamically, stackable"| Decorator
    Q2 -->|"Simplify a complex subsystem"| Facade
    Q2 -->|"Millions of similar objects"| Flyweight
    Q2 -->|"Control access / lazy / remote"| Proxy

    Q3 -->|"Walk a collection"| Iterator
    Q3 -->|"Notify many on change"| Observer
    Q3 -->|"Swap algorithm at runtime"| Strategy
    Q3 -->|"Request as object, undo, queue"| Command
    Q3 -->|"Behaviour depends on state"| State
    Q3 -->|"Same skeleton, different steps"| TM[Template Method]
    Q3 -->|"New operations on stable hierarchy"| Visitor
    Q3 -->|"Many-to-many chaos"| Mediator
    Q3 -->|"Save/restore snapshot"| Memento
    Q3 -->|"Pass request along handlers"| CoR[Chain of Responsibility]
    Q3 -->|"Evaluate small language/rules"| Interpreter
    Q3 -->|"Avoid null checks"| NullObject[Null Object]
```

Links: [Singleton](../02-creational-patterns/01-singleton.md) · [Factory Method](../02-creational-patterns/02-factory-method.md) · [Abstract Factory](../02-creational-patterns/03-abstract-factory.md) · [Builder](../02-creational-patterns/04-builder.md) · [Prototype](../02-creational-patterns/05-prototype.md) · [Object Pool & DI](../02-creational-patterns/06-object-pool-and-dependency-injection.md) · [Adapter](../03-structural-patterns/01-adapter.md) · [Bridge](../03-structural-patterns/02-bridge.md) · [Composite](../03-structural-patterns/03-composite.md) · [Decorator](../03-structural-patterns/04-decorator.md) · [Facade](../03-structural-patterns/05-facade.md) · [Flyweight](../03-structural-patterns/06-flyweight.md) · [Proxy](../03-structural-patterns/07-proxy.md) · behavioral: [Iterator](01-iterator.md), [Observer](02-observer.md), [Strategy](03-strategy.md), [Command](04-command.md), [State](05-state.md), [Template Method](06-template-method.md), [Visitor](07-visitor.md), [Mediator](08-mediator.md), [Memento](09-memento.md), [CoR](10-chain-of-responsibility.md), [Interpreter & Null Object](11-interpreter-and-null-object.md).

## 2. "Smell → pattern" table

| Code smell / requirement phrase | Likely pattern | Why |
|---|---|---|
| Long `if/elif` choosing an algorithm ("pricing", "eviction", "split type") | [Strategy](03-strategy.md) | Algorithm per class, picked by client |
| Long `if state == ...` repeated in many methods ("status", "lifecycle") | [State](05-state.md) | Behaviour per state, explicit transitions |
| `switch` on type to create objects ("create vehicle of type X") | [Factory Method](../02-creational-patterns/02-factory-method.md) / Abstract Factory | Centralise creation |
| Constructor with 8+ params, many optional | [Builder](../02-creational-patterns/04-builder.md) | Readable, validated construction |
| "Exactly one X in the system" (config, registry) | [Singleton](../02-creational-patterns/01-singleton.md) (or DI-scoped instance) | Single shared instance |
| "Notify/alert/update everyone when X happens" | [Observer](02-observer.md) | Decouple subject from consumers |
| Objects reference each other in a web (chat, dispatcher) | [Mediator](08-mediator.md) | Central coordination |
| "Undo/redo", "queue operations", "audit actions", "retry" | [Command](04-command.md) (+ [Memento](09-memento.md)) | Requests as objects |
| "Save/restore/checkpoint/rollback" | [Memento](09-memento.md) | Opaque snapshot |
| "Combine features: milk + sugar + extra shot", "stackable toppings" | [Decorator](../03-structural-patterns/04-decorator.md) | Wrap, stack behaviour |
| "Folder contains folders/files", "bundle of items", "org chart" | [Composite](../03-structural-patterns/03-composite.md) | Uniform leaf/node API |
| Third-party/legacy API doesn't match ours (payment gateways, SMS vendors) | [Adapter](../03-structural-patterns/01-adapter.md) | Translate interface |
| Two independent axes (notification type × channel) | [Bridge](../03-structural-patterns/02-bridge.md) | Avoid class explosion |
| Client must orchestrate 5 subsystem calls | [Facade](../03-structural-patterns/05-facade.md) | Single entry point |
| Millions of tiny objects with shared data (chess pieces, glyphs) | [Flyweight](../03-structural-patterns/06-flyweight.md) | Share intrinsic state |
| Lazy load, access control, caching, remote call wrapper | [Proxy](../03-structural-patterns/07-proxy.md) | Same interface, controlled access |
| Same algorithm skeleton in several classes | [Template Method](06-template-method.md) | Fixed flow, varying steps |
| Many operations over a stable object tree (export, size, tax) | [Visitor](07-visitor.md) | Operations outside classes |
| "Handle by level / escalate / pipeline of checks / filters" | [Chain of Responsibility](10-chain-of-responsibility.md) | Handlers in sequence |
| Loop needs to hide how the collection is stored | [Iterator](01-iterator.md) | Uniform traversal |
| Rules/filters configured by users (AND/OR/NOT) | [Interpreter](11-interpreter-and-null-object.md) | Rule AST |
| `if x is None:` everywhere | [Null Object](11-interpreter-and-null-object.md) | Neutral default behaviour |
| Expensive object creation (DB connection, thread) | [Object Pool](../02-creational-patterns/06-object-pool-and-dependency-injection.md) | Reuse instead of create |
| Hard-wired `new` of collaborators, untestable | Dependency Injection | Pass dependencies in |

## 3. All 23 GoF patterns in one line each

### Creational (5)
1. **Singleton:** one instance with a global access point (prefer DI-managed singletons for testability).
2. **Factory Method:** a method that subclasses override to decide which class to instantiate.
3. **Abstract Factory:** create *families* of related objects without naming concrete classes (dark/light UI kit).
4. **Builder:** construct a complex object step by step, separating construction from representation.
5. **Prototype:** create new objects by cloning an existing, configured one.

### Structural (7)
6. **Adapter:** convert one interface into another clients expect.
7. **Bridge:** decouple an abstraction from its implementation so both vary independently.
8. **Composite:** treat individual objects and compositions uniformly in a tree.
9. **Decorator:** attach responsibilities dynamically by wrapping; alternative to subclassing.
10. **Facade:** one simple interface over a complex subsystem.
11. **Flyweight:** share common state among many fine-grained objects to save memory.
12. **Proxy:** a surrogate controlling access (lazy, remote, protection, caching).

### Behavioral (11)
13. **Chain of Responsibility:** pass a request along a chain until a handler deals with it.
14. **Command:** encapsulate a request as an object (queue, log, undo).
15. **Interpreter:** represent a grammar as classes and evaluate sentences.
16. **Iterator:** sequentially access elements without exposing representation.
17. **Mediator:** centralise complex communication between objects.
18. **Memento:** capture and restore an object's state without breaking encapsulation.
19. **Observer:** one-to-many notification when state changes.
20. **State:** object changes behaviour when its internal state changes.
21. **Strategy:** interchangeable algorithms behind one interface.
22. **Template Method:** algorithm skeleton in a base class, steps in subclasses.
23. **Visitor:** add operations to a class hierarchy without modifying it (double dispatch).

*Not in GoF but expected in interviews:* **Dependency Injection**, **Object Pool**, **Null Object**, **Repository**, **Specification**, **Builder with fluent API**, **Registry/Service Locator** (use sparingly).

## 4. Easily confused pairs

| Pair | One-line distinction |
|---|---|
| Strategy vs State | Client chooses the algorithm vs object transitions itself ([State](05-state.md)) |
| Strategy vs Command | Algorithm slot vs request with receiver, args, undo ([Command](04-command.md)) |
| Strategy vs Template Method | Composition/runtime vs inheritance/compile-time ([Template Method](06-template-method.md)) |
| Decorator vs Proxy | Decorator adds behaviour (client builds the stack); proxy controls access (usually one-to-one) |
| Decorator vs Chain of Responsibility | Always delegates to a core vs may stop the chain ([CoR](10-chain-of-responsibility.md)) |
| Adapter vs Facade vs Bridge | Adapter: *make it fit*; Facade: *make it simple*; Bridge: *design it so two axes vary* |
| Observer vs Pub/Sub vs Mediator | Direct subscribe, broker with topics, coordinator with logic ([Mediator](08-mediator.md)) |
| Factory Method vs Abstract Factory | One product via subclass vs a family of products via composition |
| Command vs Memento (undo) | Reverse the operation vs restore the state ([Memento](09-memento.md)) |
| Composite vs Decorator | Tree of many children vs wrapper of exactly one |
| Singleton vs static class | Singleton can implement interfaces, be mocked and lazily created |

## 5. Anti-pattern warnings: don't over-engineer

⚠️ A pattern is a *response to a pain you can name*. If you cannot name the pain, don't apply it.

| Anti-pattern | What it looks like | What to do instead |
|---|---|---|
| **Pattern-itis** | Factory + Strategy + Observer for a 50-line script | Write straightforward code, refactor when the second variant appears (rule of three) |
| **Singleton everywhere** | Global mutable state, hidden dependencies, untestable | Pass dependencies explicitly (DI); one instance ≠ global access |
| **Speculative generality (YAGNI)** | Interfaces with a single implementation "just in case" | Add the abstraction when the second implementation arrives |
| **Inheritance for reuse** | Deep class trees to share code | Composition ([Strategy](03-strategy.md), [Decorator](../03-structural-patterns/04-decorator.md)) |
| **God Mediator / God Facade** | One class that knows everything | Split by bounded context; keep one responsibility |
| **Visitor on a churning hierarchy** | Every new subtype edits ten visitors | Methods on the elements ([Visitor](07-visitor.md)) |
| **State pattern for 2 states** | 5 classes where a boolean works | Enum + `if`/transition table |
| **Observer spaghetti** | Cascading unordered notifications, memory leaks | Explicit events, weak refs, or direct calls |
| **Interpreter for a growing language** | Hand-rolled grammar with 40 node classes | Parser generator + [Visitor](07-visitor.md) |
| **Factory returning one type** | `ShapeFactory.create("circle")` with only Circle | Call the constructor |
| **Service Locator** | Dependencies fetched from a global registry | Constructor injection |
| **Anemic everything** | Data classes + giant "Manager" classes | Put behaviour with data (OOP basics) |

**Interview heuristics:** (1) state the requirements first, (2) name the pain, (3) introduce at most 2–4 patterns that earn their keep, (4) say which patterns you *rejected* and why. See [How to answer an LLD interview](../01-foundations/01-how-to-answer-an-lld-interview.md) and the [pattern × problem matrix](../07-topic-mapping/03-pattern-to-problem-matrix.md).

## 6. Interview Q&A

1. **How do you decide which pattern to use?** — Identify the force: varying algorithm → Strategy, varying behaviour per state → State, notifications → Observer, creation complexity → Factory/Builder, undo/queue → Command; start from the problem, not the pattern.
2. **Which patterns appear most in LLD interviews?** — Strategy, State, Observer, Factory, Singleton, Command, Decorator, Builder, Composite (see the [frequency table](../07-topic-mapping/03-pattern-to-problem-matrix.md)).
3. **Strategy or State for a parking-lot pricing and ticket status?** — Pricing = Strategy (chosen by config/vehicle), ticket status = State (changes by events).
4. **When is a pattern harmful?** — When it adds indirection without a variation to absorb; rule of three, YAGNI.
5. **How do you combine patterns?** — Factory creates Strategies; Command + Memento for undo; Composite + Iterator + Visitor for trees; Observer inside Mediator.
6. **Which patterns are really the same shape?** — Strategy/State/Bridge share a "delegate to an interface" structure; Decorator/Proxy/Adapter/Chain share "same-interface wrappers": differ in intent.
7. **What do interviewers look for?** — Correct pattern *justified by a requirement*, clean interfaces, SOLID adherence, and awareness of trade-offs, not a pattern-name drop.
8. **How do patterns relate to SOLID?** — Most behavioural patterns implement OCP/DIP: depend on abstractions, extend by adding classes ([SOLID](../01-foundations/04-solid-principles.md)).

## 7. Cheat sheet

- Creational: *how objects are made*. Structural: *how objects are assembled*. Behavioral: *how objects talk and vary*.
- Smell first, pattern second; justify every pattern with a requirement.
- Same diagram ≠ same pattern: intent is the differentiator.
- Prefer composition; keep strategies/states stateless where possible.
- If you can't explain what changes independently, you don't need a pattern.
