# LLD Problems — Index & Practice Guide

36 classic low-level-design (OOD / machine-coding) problems, each written with the same template: clarifying questions → requirements → class diagram → patterns with rationale → **full runnable Python 3.10+ code with real demo output** → concurrency notes → extensibility follow-ups → tests → interview Q&A → mistakes → level calibration.

Read [How to answer an LLD interview](../01-foundations/01-how-to-answer-an-lld-interview.md) first, skim [SOLID](../01-foundations/04-solid-principles.md) and the [pattern selection cheat-sheet](../04-behavioral-patterns/12-pattern-selection-cheatsheet.md), then work through the problems in the suggested order below. When an interviewer's follow-up sounds like HLD, hop to [HLD → LLD bridge](../07-topic-mapping/02-hld-to-lld-bridge.md).

---

## 1. Learning path (suggested order)

| Stage | Goal | Problems (in order) |
|---|---|---|
| **A. Warm-up** (entities, enums, clean APIs) | Get comfortable decomposing a prompt in 45 min | 03 Tic-tac-toe → 04 Snake & ladder → 01 Parking lot → 09 Blackjack |
| **B. State & Strategy** | Model behaviour that changes over time; swappable policies | 02 Vending machine → 10 Coffee machine → 06 Traffic signal → 14 ATM → 19 Car rental |
| **C. Observer / Chain / Command** | Events, escalation chains, undo | 05 Logging framework → 11 Call center → 17 Pub/sub → 24 Notification system → 35 Text editor undo/redo |
| **D. Data-structure flavoured** | Algorithms + OO + thread-safety | 13 LRU cache → 12 Hash map → 18 Rate limiter → 34 In-memory file system |
| **E. Domain-rich systems** | Many entities, workflows, invariants | 07 Task management → 08 Stack Overflow → 16 Library → 20 Hotel → 29 Shopping cart → 23 Splitwise → 22 Digital wallet |
| **F. Concurrency-heavy & booking** | Race conditions, holds, double-booking | 26 Movie ticket booking → 21 Online auction → 36 Job scheduler → 30 Stock brokerage |
| **G. Capstones** | Large state spaces, scheduling, matching | 15 Elevator → 25 Chess → 27 Ride sharing → 28 Food delivery → 31 Music streaming → 32 Social network → 33 Cricinfo |

> Don't try all 36. A strong prep is **~10–12 problems done properly** (write → run → review), covering each pattern family at least twice. Use the [pattern × problem matrix](../07-topic-mapping/03-pattern-to-problem-matrix.md) to check coverage.

---

## 2. Full problem table

Difficulty is relative to a 45-minute round: 🟢 Easy · 🟡 Medium · 🔴 Hard. Pattern columns reflect the shipped solution in each file.

| # | Problem | Difficulty | Patterns used | Key concepts |
|---|---|---|---|---|
| 01 | [Parking lot](./01-parking-lot.md) | 🟢 Easy–Medium | Strategy, Decorator, Observer | Multi-floor, spot/vehicle compatibility, pricing, check-then-act race |
| 02 | [Vending machine](./02-vending-machine.md) | 🟡 Medium | **State**, Strategy | State machine, atomic purchase + rollback, coin change greedy vs DP |
| 03 | [Tic-tac-toe](./03-tic-tac-toe.md) | 🟢 Easy | Strategy, Observer, Command | O(1) win detection, N×N, undo, minimax |
| 04 | [Snake & ladder](./04-snake-and-ladder.md) | 🟢 Easy | Builder, Strategy, Observer | Unified `Jump`, board validation, injectable dice, deterministic tests |
| 05 | [Logging framework](./05-logging-framework.md) | 🟡 Medium | Singleton, Chain of Responsibility, Strategy, Decorator | Level hierarchy, appenders/formatters, async queue, lazy formatting |
| 06 | [Traffic signal system](./06-traffic-signal-system.md) | 🟡 Medium | **State**, Strategy, Observer | Phases, safety interlock, all-red, preemption, tick-based time |
| 07 | [Task management system](./07-task-management-system.md) | 🟡 Medium | Observer, Command, Specification/Strategy, State | Workflow transitions, composable filters, undo, atomic claim |
| 08 | [Stack Overflow](./08-stack-overflow.md) | 🟡 Medium | Strategy, Observer, Facade | Votes per user, reversible reputation, privileges, tag index |
| 09 | [Deck of cards & Blackjack](./09-deck-of-cards-blackjack.md) | 🟢 Easy–Medium | Template Method, Strategy, Factory | Neutral `Card`, soft/hard aces, shuffle, rigged decks |
| 10 | [Coffee vending machine](./10-coffee-vending-machine.md) | 🟡 Medium | **Decorator**, Factory, Strategy, Observer | Composable recipes, reserve-then-charge, bounded brewers |
| 11 | [Call center](./11-call-center.md) | 🟡 Medium | **Chain of Responsibility**, Strategy, Observer | Escalation vs overflow, priority queue, drain on release |
| 12 | [Hash map](./12-hash-map.md) | 🟡 Medium | Iterator, Template Method, Strategy | Chaining vs open addressing, resize, lock striping, differential tests |
| 13 | [LRU cache](./13-lru-cache.md) | 🟡 Medium | Strategy (eviction), Proxy/Decorator (thread-safety, TTL), Iterator | HashMap + doubly linked list, O(1), TTL, thread safety |
| 14 | [ATM](./14-atm.md) | 🟡 Medium | State, Chain of Responsibility (dispensing), Facade, Strategy (bank port) | Card/PIN states, cash dispensing, transaction atomicity |
| 15 | [Elevator system](./15-elevator-system.md) | 🔴 Hard | State, Strategy (SCAN/LOOK, dispatch), Observer, Facade, Command | SCAN/LOOK scheduling, multi-car dispatch, state machine |
| 16 | [Library management](./16-library-management.md) | 🟡 Medium | Strategy (search, fines), Observer, Facade, State | Catalogue, lending rules, reservations, notifications |
| 17 | [Pub/sub system](./17-pub-sub-system.md) | 🟡 Medium | Observer, Strategy (overflow), Mediator, Command | Topics, subscribers, async delivery, ordering, back-pressure |
| 18 | [Rate limiter](./18-rate-limiter.md) | 🟡 Medium | Strategy, Decorator, Factory, Proxy | Token bucket, sliding window, per-key state, thread-safety |
| 19 | [Car rental system](./19-car-rental-system.md) | 🟡 Medium | Strategy + Decorator (pricing), State, Factory, Facade | Inventory, reservation windows, overlap detection, billing |
| 20 | [Hotel management](./20-hotel-management.md) | 🟡 Medium | Strategy + Decorator (pricing), State, Facade, Observer | Room types, availability by date range, booking lifecycle |
| 21 | [Online auction](./21-online-auction.md) | 🟡 Medium | Observer, Strategy (settlement), State, Command | Bidding rules, concurrent bids, auction lifecycle, anti-sniping |
| 22 | [Digital wallet](./22-digital-wallet.md) | 🟡–🔴 | Command, Strategy, Facade, State, Observer | Ledger, idempotency, atomic transfers, double-entry |
| 23 | [Splitwise](./23-splitwise.md) | 🟡 Medium | Strategy (splits), Factory, Observer, Facade | Equal/exact/percent splits, balance sheet, debt simplification |
| 24 | [Notification system](./24-notification-system.md) | 🟡 Medium | Strategy, Observer, Chain of Responsibility (fallback), Template Method | Channels, templates, retries, preferences, rate limiting |
| 25 | [Chess game](./25-chess-game.md) | 🔴 Hard | Template Method, Command, Memento, Factory Method, Strategy | Board/pieces, legal moves, check/checkmate, undo |
| 26 | [Movie ticket booking](./26-movie-ticket-booking.md) | 🟡–🔴 | State, Strategy, Decorator-style pricing, Observer, Facade | Seat holds with timeout, double-booking prevention, payments |
| 27 | [Ride sharing](./27-ride-sharing.md) | 🔴 Hard | Strategy (matching, pricing), State, Observer, Decorator-style surge, Facade | Driver matching, trip lifecycle, surge pricing |
| 28 | [Food delivery](./28-food-delivery.md) | 🔴 Hard | State (table-driven), Strategy, Observer, Facade | Menus, order lifecycle, assignment, ETAs |
| 29 | [Online shopping cart](./29-online-shopping-cart.md) | 🟡 Medium | Decorator (discounts), Strategy, State, Factory Method, Facade | Cart, pricing rules, inventory reservation, checkout |
| 30 | [Stock brokerage](./30-stock-brokerage.md) | 🔴 Hard | Observer, Strategy, Facade; heaps with lazy deletion | Order types, matching, portfolios, price feeds |
| 31 | [Music streaming](./31-music-streaming.md) | 🟡 Medium | Iterator, Strategy, Observer, Proxy (premium), Memento-style snapshots | Playlists, player state, shuffle/repeat, recommendations |
| 32 | [Social network](./32-social-network.md) | 🟡–🔴 | Strategy (feed), Observer, Facade; BFS / mutual friends | Graph of friends/follows, feed generation, privacy |
| 33 | [Cricinfo](./33-cricinfo.md) | 🟡 Medium | Observer, Composite, State, Facade | Match/innings/over modelling, live score updates, statistics |
| 34 | [In-memory file system](./34-in-memory-file-system.md) | 🟡 Medium | Composite, Visitor, Facade (+ Proxy, Iterator alternatives) | Tree of files/dirs, paths, ls/mkdir/search, permissions |
| 35 | [Text editor with undo/redo](./35-text-editor-undo-redo.md) | 🟡 Medium | Command, Memento, Flyweight, Composite (macros); gap buffer | Two stacks, command merging, cursor/selection |
| 36 | [Job scheduler](./36-job-scheduler.md) | 🔴 Hard | Strategy, thread pool (producer–consumer), State, Observer, Template Method | Priority queue, delayed/recurring jobs, workers, retries |

---

## 3. Pattern index — which problems exercise which pattern

| Pattern (page) | Practise with |
|---|---|
| [Singleton](../02-creational-patterns/01-singleton.md) | 05 Logging · 06 Traffic (optional city controller) · 11 Call center (optional) |
| [Factory Method](../02-creational-patterns/02-factory-method.md) / [Abstract Factory](../02-creational-patterns/03-abstract-factory.md) | 09 Cards · 10 Coffee · 19 Car rental · 24 Notifications · 28 Food delivery |
| [Builder](../02-creational-patterns/04-builder.md) | 04 Snake & ladder (board) · 29 Shopping cart (order) |
| [Prototype](../02-creational-patterns/05-prototype.md) / [Object pool & DI](../02-creational-patterns/06-object-pool-and-dependency-injection.md) | 36 Job scheduler (worker pool) · 07 Tasks (templates) |
| [Decorator](../03-structural-patterns/04-decorator.md) | 10 Coffee · 01 Parking (daily cap) · 05 Logging (async appender) · 13 LRU (sync wrapper) |
| [Facade](../03-structural-patterns/05-facade.md) | 08 Stack Overflow · 14 ATM · 29 Cart |
| [Composite](../03-structural-patterns/03-composite.md) | 34 File system · 31 Playlists · 32 Social graph |
| [Proxy](../03-structural-patterns/07-proxy.md) | 12 Hash map (synchronised wrapper) · 13 LRU |
| [Strategy](../04-behavioral-patterns/03-strategy.md) | 01, 03, 04, 07, 08, 09, 10, 11, 12, 18, 19, 23, 27, 28, 29, 36 … almost everything |
| [Observer](../04-behavioral-patterns/02-observer.md) | 01, 05, 06, 07, 08, 11, 16, 17, 21, 24, 30, 33 |
| [State](../04-behavioral-patterns/05-state.md) | 02 Vending · 06 Traffic · 14 ATM · 15 Elevator · 25 Chess · 26 Booking |
| [Command](../04-behavioral-patterns/04-command.md) | 03 Tic-tac-toe (undo) · 07 Tasks · 25 Chess · 35 Editor · 30 Brokerage |
| [Chain of Responsibility](../04-behavioral-patterns/10-chain-of-responsibility.md) | 05 Logging · 11 Call center · 14 ATM (cash denominations) · 24 Notifications |
| [Template Method](../04-behavioral-patterns/06-template-method.md) | 09 Card game rounds · 36 Job scheduler |
| [Iterator](../04-behavioral-patterns/01-iterator.md) / [Visitor](../04-behavioral-patterns/07-visitor.md) | 12 Hash map · 34 File system · 31 Playlist |
| [Mediator](../04-behavioral-patterns/08-mediator.md) / [Memento](../04-behavioral-patterns/09-memento.md) | 17 Pub/sub · 35 Editor undo |
| [Null object / Interpreter](../04-behavioral-patterns/11-interpreter-and-null-object.md) | 34 File system search expressions · 18 Rate limiter (no-op limiter) |

Concurrency angle: most booking/stock/wallet problems hinge on **check-then-act races** — review [concurrency fundamentals](../05-concurrency/01-concurrency-fundamentals.md), [concurrency patterns](../05-concurrency/02-concurrency-patterns.md) and [the runnable concurrency problems](../05-concurrency/03-concurrency-problems.md).

---

## 4. How to practise an LLD problem in 45 minutes

### The clock

| Minutes | Phase | What you do | Output |
|---|---|---|---|
| 0–5 | **Clarify** | Ask scope, actors, scale, concurrency, "what's out of scope?" questions. State assumptions aloud | 5–8 bullet assumptions |
| 5–10 | **Requirements & use cases** | Functional / non-functional / out of scope; list actors and 4–6 use cases | Short list on the whiteboard |
| 10–17 | **Entities & class diagram** | Nouns → classes/enums, verbs → methods; relationships (has-a before is-a); decide ownership & who enforces each rule | `classDiagram` sketch |
| 17–22 | **Patterns & key decisions** | Name where behaviour varies (Strategy), changes by mode (State), notifies (Observer)… and *why*; what you reject | 3–5 decisions with rationale |
| 22–38 | **Code the core** | Enums → entities → interfaces → one orchestrating service; get one end-to-end flow running before polishing | Runnable `__main__` demo |
| 38–43 | **Test, concurrency, edge cases** | Walk happy path + 2 failure paths; point to the lock/atomicity; name complexity | 3 test cases spoken/written |
| 43–45 | **Extensibility & wrap-up** | "If you add X, I'd change Y only." Mention what you'd do with more time | Confident close |

### The practice loop (≈ 90 min per problem the first time)

1. **Attempt cold (45 min, timer on).** Write the code in a single file, no peeking. Run it.
2. **Compare** with the solution in this folder: diagram first, then pattern choices, then code. Note 3 things you missed (a rule, a race, a pattern, an edge case).
3. **Run the reference** (`python3 file.py`) and read the demo output and the concurrency test — can you explain each printed line?
4. **Answer the Q&A out loud** (section 10 of each file) without notes; flag the ones you stumbled on.
5. **Redo from memory after 3 days, then 10 days** (spaced repetition). Second attempt should hit the 45-min budget *with* a lock and two extensions.
6. **Mutate it:** add the first follow-up from "Extensibility" and time yourself. If it takes more than ~5 minutes, your design wasn't open for extension — find out why.

### Self-grading checklist (what interviewers score)

- [ ] I asked clarifying questions and wrote down assumptions.
- [ ] Requirements covered functional **and** non-functional (thread-safety, extensibility, testability).
- [ ] Each class has one responsibility; no god class; inheritance only where behaviour differs.
- [ ] I used patterns to solve a stated problem — and said what I rejected.
- [ ] Time and randomness are injectable; enums/value objects instead of magic strings/ints.
- [ ] State shared between threads is protected; I can name the check-then-act race in this problem.
- [ ] Money is integer cents; IDs not object references between aggregates.
- [ ] Error handling: invalid input and illegal transitions raise specific exceptions.
- [ ] Code runs end-to-end and the demo shows success + failure paths.
- [ ] I proposed at least three extensions and showed which class changes.

### Tips that move the needle

- **Start with the demo you want to see** (`__main__`), then write the classes needed to make it work.
- **Name the invariant** for each problem ("a spot has at most one vehicle", "score equals sum of votes") and show where it is enforced.
- **Prefer small interfaces** (`decide()`, `charge()`, `choose()`), then stop; don't build plugin frameworks.
- **Say the trade-off** out loud: enum-with-table vs State classes; Decorator vs Builder; lock per object vs global lock.
- **Time-box polish**: skip rendering, persistence, auth unless asked. State they are out of scope.
- **Practice talking**: record yourself explaining the class diagram in 2 minutes.

---

## 5. Interview hot-spots

- **"Add a new X without editing existing code"** → Strategy / Factory / Decorator + Open-Closed. See [SOLID](../01-foundations/04-solid-principles.md).
- **"What if two users do this at the same time?"** → identify the shared state, make find-and-reserve atomic (lock/CAS/DB conditional update). Problems 01, 21, 22, 26.
- **"How would you undo that?"** → Command (+ Memento). Problems 03, 07, 25, 35.
- **"The behaviour depends on the mode"** → State. Problems 02, 06, 14, 15.
- **"Notify other components"** → Observer, then discuss sync vs async delivery. Problems 05, 11, 17, 24.
- **"Now scale it to many machines"** → hand over to HLD: [HLD case studies](../../HLD/13-case-studies/README.md).

## 6. Related modules

| Module | Why |
|---|---|
| [LLD foundations](../01-foundations/README.md) | Framework, OOP, SOLID, UML |
| [Creational](../02-creational-patterns/README.md) · [Structural](../03-structural-patterns/README.md) · [Behavioral](../04-behavioral-patterns/README.md) | Pattern deep dives |
| [Concurrency](../05-concurrency/README.md) | Locks, queues, thread-safe building blocks |
| [Topic mapping](../07-topic-mapping/README.md) | Roadmap ↔ LLD angle, HLD ↔ LLD bridge, pattern × problem matrix |

## Sources

- Problem list and categories: [ashishps1/awesome-low-level-design](https://github.com/ashishps1/awesome-low-level-design) (titles paraphrased; designs, code and analysis in this folder are original).
- Interview-prep background: [donnemartin/system-design-primer](https://github.com/donnemartin/system-design-primer) and [prasadgujar/low-level-design-primer](https://github.com/prasadgujar/low-level-design-primer).
