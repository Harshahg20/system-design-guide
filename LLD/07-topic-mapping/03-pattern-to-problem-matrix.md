# Pattern × Problem Matrix

> **Level:** Beginner → Intermediate · **Read time:** ~15 min (reference) · **Use it to:** choose which patterns to study first, and to find practice problems for any pattern
> **Prerequisites:** [Pattern selection cheat sheet](../04-behavioral-patterns/12-pattern-selection-cheatsheet.md)
> **Companions:** [Roadmap → LLD map](01-roadmap-to-lld-map.md) · [HLD → LLD bridge](02-hld-to-lld-bridge.md)

## 1. TL;DR

- 26 patterns (23 GoF + Object Pool, Dependency Injection, Null Object) × the 36 problems in [`../06-lld-problems/`](../06-lld-problems/README.md).
- ✅ means *the pattern is a natural, interview-worthy fit* for that problem (not merely possible). Each problem file explains the *why*.
- **Study order by payoff:** Strategy → State → Observer → Factory Method → Builder → Singleton/DI → Command → Decorator → Facade → everything else (see §5).
- Almost every problem uses **3–6** patterns; interviewers reward 2–4 *well-justified* ones, not name-dropping ([over-engineering warnings](../04-behavioral-patterns/12-pattern-selection-cheatsheet.md)).

## 2. How to read the matrix

Columns are problem numbers (header links open the problem). Rows are patterns (links open the pattern file). A ✅ at (pattern, problem) means: *if you design this problem, you should be able to say where and why you use this pattern.*

**Legend: LLD problems**

| # | Problem | # | Problem | # | Problem |
|---|---|---|---|---|---|
| 01 | [Parking Lot](../06-lld-problems/01-parking-lot.md) | 02 | [Vending Machine](../06-lld-problems/02-vending-machine.md) | 03 | [Tic-Tac-Toe](../06-lld-problems/03-tic-tac-toe.md) |
| 04 | [Snake & Ladder](../06-lld-problems/04-snake-and-ladder.md) | 05 | [Logging Framework](../06-lld-problems/05-logging-framework.md) | 06 | [Traffic Signal](../06-lld-problems/06-traffic-signal-system.md) |
| 07 | [Task Management](../06-lld-problems/07-task-management-system.md) | 08 | [Stack Overflow](../06-lld-problems/08-stack-overflow.md) | 09 | [Blackjack](../06-lld-problems/09-deck-of-cards-blackjack.md) |
| 10 | [Coffee Machine](../06-lld-problems/10-coffee-vending-machine.md) | 11 | [Call Center](../06-lld-problems/11-call-center.md) | 12 | [Hash Map](../06-lld-problems/12-hash-map.md) |
| 13 | [LRU Cache](../06-lld-problems/13-lru-cache.md) | 14 | [ATM](../06-lld-problems/14-atm.md) | 15 | [Elevator](../06-lld-problems/15-elevator-system.md) |
| 16 | [Library](../06-lld-problems/16-library-management.md) | 17 | [Pub/Sub](../06-lld-problems/17-pub-sub-system.md) | 18 | [Rate Limiter](../06-lld-problems/18-rate-limiter.md) |
| 19 | [Car Rental](../06-lld-problems/19-car-rental-system.md) | 20 | [Hotel](../06-lld-problems/20-hotel-management.md) | 21 | [Auction](../06-lld-problems/21-online-auction.md) |
| 22 | [Digital Wallet](../06-lld-problems/22-digital-wallet.md) | 23 | [Splitwise](../06-lld-problems/23-splitwise.md) | 24 | [Notification System](../06-lld-problems/24-notification-system.md) |
| 25 | [Chess](../06-lld-problems/25-chess-game.md) | 26 | [Movie Booking](../06-lld-problems/26-movie-ticket-booking.md) | 27 | [Ride Sharing](../06-lld-problems/27-ride-sharing.md) |
| 28 | [Food Delivery](../06-lld-problems/28-food-delivery.md) | 29 | [Shopping Cart](../06-lld-problems/29-online-shopping-cart.md) | 30 | [Stock Brokerage](../06-lld-problems/30-stock-brokerage.md) |
| 31 | [Music Streaming](../06-lld-problems/31-music-streaming.md) | 32 | [Social Network](../06-lld-problems/32-social-network.md) | 33 | [Cricinfo](../06-lld-problems/33-cricinfo.md) |
| 34 | [In-Memory FS](../06-lld-problems/34-in-memory-file-system.md) | 35 | [Text Editor Undo/Redo](../06-lld-problems/35-text-editor-undo-redo.md) | 36 | [Job Scheduler](../06-lld-problems/36-job-scheduler.md) |

## 3. The matrix

**Header numbers:** 01 Parking Lot · 02 Vending · 03 Tic-Tac-Toe · 04 Snake & Ladder · 05 Logging · 06 Traffic Signal · 07 Task Mgmt · 08 Stack Overflow · 09 Blackjack · 10 Coffee · 11 Call Center · 12 Hash Map · 13 LRU · 14 ATM · 15 Elevator · 16 Library · 17 Pub/Sub · 18 Rate Limiter · 19 Car Rental · 20 Hotel · 21 Auction · 22 Wallet · 23 Splitwise · 24 Notification · 25 Chess · 26 Movie Booking · 27 Ride Sharing · 28 Food Delivery · 29 Cart · 30 Brokerage · 31 Music · 32 Social · 33 Cricinfo · 34 In-Memory FS · 35 Undo/Redo · 36 Job Scheduler

| Pattern | [01](../06-lld-problems/01-parking-lot.md) | [02](../06-lld-problems/02-vending-machine.md) | [03](../06-lld-problems/03-tic-tac-toe.md) | [04](../06-lld-problems/04-snake-and-ladder.md) | [05](../06-lld-problems/05-logging-framework.md) | [06](../06-lld-problems/06-traffic-signal-system.md) | [07](../06-lld-problems/07-task-management-system.md) | [08](../06-lld-problems/08-stack-overflow.md) | [09](../06-lld-problems/09-deck-of-cards-blackjack.md) | [10](../06-lld-problems/10-coffee-vending-machine.md) | [11](../06-lld-problems/11-call-center.md) | [12](../06-lld-problems/12-hash-map.md) | [13](../06-lld-problems/13-lru-cache.md) | [14](../06-lld-problems/14-atm.md) | [15](../06-lld-problems/15-elevator-system.md) | [16](../06-lld-problems/16-library-management.md) | [17](../06-lld-problems/17-pub-sub-system.md) | [18](../06-lld-problems/18-rate-limiter.md) | [19](../06-lld-problems/19-car-rental-system.md) | [20](../06-lld-problems/20-hotel-management.md) | [21](../06-lld-problems/21-online-auction.md) | [22](../06-lld-problems/22-digital-wallet.md) | [23](../06-lld-problems/23-splitwise.md) | [24](../06-lld-problems/24-notification-system.md) | [25](../06-lld-problems/25-chess-game.md) | [26](../06-lld-problems/26-movie-ticket-booking.md) | [27](../06-lld-problems/27-ride-sharing.md) | [28](../06-lld-problems/28-food-delivery.md) | [29](../06-lld-problems/29-online-shopping-cart.md) | [30](../06-lld-problems/30-stock-brokerage.md) | [31](../06-lld-problems/31-music-streaming.md) | [32](../06-lld-problems/32-social-network.md) | [33](../06-lld-problems/33-cricinfo.md) | [34](../06-lld-problems/34-in-memory-file-system.md) | [35](../06-lld-problems/35-text-editor-undo-redo.md) | [36](../06-lld-problems/36-job-scheduler.md) | Σ |
|---|:-:|:-:|:-:|:-:|:-:|:-:|:-:|:-:|:-:|:-:|:-:|:-:|:-:|:-:|:-:|:-:|:-:|:-:|:-:|:-:|:-:|:-:|:-:|:-:|:-:|:-:|:-:|:-:|:-:|:-:|:-:|:-:|:-:|:-:|:-:|:-:|:-:|
| **Creational** ||||||||||||||||||||||||||||||||||||| |
| [Singleton](../02-creational-patterns/01-singleton.md) |✅|·|·|·|✅|✅|·|·|·|·|·|·|·|·|·|·|✅|·|·|·|·|·|·|·|·|·|·|·|·|·|·|·|·|·|·|✅| 5 |
| [Factory Method](../02-creational-patterns/02-factory-method.md) |✅|·|·|·|✅|·|·|·|·|✅|·|·|·|·|·|·|·|·|·|·|·|✅|·|✅|✅|·|·|·|✅|·|·|·|·|·|·|·| 7 |
| [Abstract Factory](../02-creational-patterns/03-abstract-factory.md) |·|·|·|·|·|·|·|·|✅|✅|·|·|·|·|·|·|·|·|·|·|·|·|·|·|✅|·|·|·|·|·|·|·|·|·|·|·| 3 |
| [Builder](../02-creational-patterns/04-builder.md) |·|·|·|·|✅|·|✅|·|·|·|·|·|·|·|·|·|·|·|✅|✅|·|·|·|✅|·|✅|·|✅|·|·|·|·|·|·|·|·| 7 |
| [Prototype](../02-creational-patterns/05-prototype.md) |·|·|·|·|·|·|·|·|✅|·|·|·|·|·|·|·|·|·|·|·|·|·|·|·|✅|·|·|·|·|·|·|·|·|✅|·|·| 3 |
| [Object Pool](../02-creational-patterns/06-object-pool-and-dependency-injection.md) |·|·|·|·|·|·|·|·|·|·|✅|·|·|·|·|·|·|·|·|·|·|·|·|·|·|·|·|·|·|·|·|·|·|·|·|✅| 2 |
| [Dependency Injection](../02-creational-patterns/06-object-pool-and-dependency-injection.md) |·|·|·|·|✅|·|·|·|·|·|·|·|✅|·|·|·|✅|✅|·|·|·|✅|·|✅|·|·|·|·|·|·|·|·|·|·|·|✅| 7 |
| **Structural** ||||||||||||||||||||||||||||||||||||| |
| [Adapter](../03-structural-patterns/01-adapter.md) |·|·|·|·|·|·|·|·|·|·|·|·|·|·|·|·|·|·|·|·|·|✅|·|✅|·|✅|·|✅|✅|·|·|·|·|·|·|·| 5 |
| [Bridge](../03-structural-patterns/02-bridge.md) |·|·|·|·|✅|·|·|·|·|·|·|·|·|·|·|·|·|·|·|·|·|·|·|✅|·|·|·|·|·|·|·|·|·|·|·|·| 2 |
| [Composite](../03-structural-patterns/03-composite.md) |·|·|·|·|·|·|✅|·|·|·|·|·|·|·|·|·|·|·|·|·|·|·|·|·|·|·|·|·|✅|·|·|·|·|✅|·|·| 3 |
| [Decorator](../03-structural-patterns/04-decorator.md) |·|·|·|·|✅|·|·|·|·|✅|·|·|·|·|·|·|·|✅|·|·|·|·|·|·|·|·|·|✅|✅|·|·|·|·|·|·|·| 5 |
| [Facade](../03-structural-patterns/05-facade.md) |·|✅|·|·|·|·|·|·|·|·|·|·|·|✅|·|✅|·|·|·|✅|·|·|·|·|·|✅|·|·|·|·|·|·|·|·|·|·| 5 |
| [Flyweight](../03-structural-patterns/06-flyweight.md) |·|·|·|·|·|·|·|·|✅|·|·|·|·|·|·|·|·|·|·|·|·|·|·|·|✅|·|·|·|·|·|·|·|·|·|✅|·| 3 |
| [Proxy](../03-structural-patterns/07-proxy.md) |·|·|·|·|·|·|·|·|·|·|·|·|✅|✅|·|·|·|✅|·|·|·|·|·|·|·|·|·|·|·|·|·|·|·|✅|·|·| 4 |
| **Behavioral** ||||||||||||||||||||||||||||||||||||| |
| [Iterator](../04-behavioral-patterns/01-iterator.md) |·|·|·|·|·|·|·|·|✅|·|·|✅|·|·|·|·|·|·|·|·|·|·|·|·|·|·|·|·|·|·|✅|✅|·|✅|·|·| 5 |
| [Observer](../04-behavioral-patterns/02-observer.md) |·|·|·|·|✅|✅|✅|✅|·|·|·|·|·|·|·|·|✅|·|·|·|✅|·|✅|✅|·|·|✅|✅|·|✅|·|✅|✅|·|·|·| 13 |
| [Strategy](../04-behavioral-patterns/03-strategy.md) |✅|·|·|✅|·|·|·|·|✅|✅|✅|✅|✅|·|✅|·|·|✅|✅|✅|✅|·|✅|·|·|·|✅|✅|✅|✅|✅|·|·|·|·|✅| 19 |
| [Command](../04-behavioral-patterns/04-command.md) |·|·|✅|·|·|·|✅|·|·|·|·|·|·|✅|✅|·|·|·|·|·|·|·|·|·|✅|·|·|·|·|✅|·|·|·|·|✅|✅| 8 |
| [State](../04-behavioral-patterns/05-state.md) |·|✅|✅|·|·|✅|✅|·|·|✅|✅|·|·|✅|✅|✅|·|·|✅|✅|✅|✅|·|·|✅|✅|✅|✅|✅|✅|·|·|·|·|·|✅| 20 |
| [Template Method](../04-behavioral-patterns/06-template-method.md) |·|·|✅|✅|·|·|·|·|✅|·|·|·|·|✅|·|·|·|·|·|·|·|✅|·|·|✅|·|·|·|·|·|·|·|·|·|·|✅| 7 |
| [Visitor](../04-behavioral-patterns/07-visitor.md) |·|·|·|·|·|·|·|·|·|·|·|·|·|·|·|·|·|·|·|·|·|·|·|·|·|·|·|·|✅|·|·|·|·|✅|✅|·| 3 |
| [Mediator](../04-behavioral-patterns/08-mediator.md) |·|·|·|·|·|✅|·|·|·|·|✅|·|·|·|✅|·|✅|·|·|·|·|·|·|·|·|·|✅|·|·|·|·|✅|·|·|·|·| 6 |
| [Memento](../04-behavioral-patterns/09-memento.md) |·|·|✅|·|·|·|·|·|·|·|·|·|·|·|·|·|·|·|·|·|·|·|·|·|✅|·|·|·|·|·|·|·|·|·|✅|·| 3 |
| [Chain of Responsibility](../04-behavioral-patterns/10-chain-of-responsibility.md) |·|✅|·|·|✅|·|·|·|·|·|✅|·|·|✅|·|·|·|✅|·|·|·|·|·|·|·|·|·|·|·|·|·|·|·|·|·|·| 5 |
| [Interpreter](../04-behavioral-patterns/11-interpreter-and-null-object.md) |·|·|·|·|·|·|·|·|·|·|·|·|·|·|·|·|·|·|·|·|·|·|·|·|·|·|·|·|✅|·|·|·|·|✅|·|·| 2 |
| [Null Object](../04-behavioral-patterns/11-interpreter-and-null-object.md) |·|·|·|·|✅|·|·|·|·|·|·|·|✅|·|·|·|·|·|·|·|·|·|·|·|✅|·|·|·|·|·|·|·|·|·|·|·| 3 |
| **Patterns per problem** |3|3|4|2|9|4|5|1|6|5|5|2|4|6|4|2|4|5|3|4|3|5|2|6|9|4|4|6|8|4|2|3|1|6|4|7| 155 |

## 4. Problem → patterns (reverse index: what to rehearse for each problem)

| # | Problem | Patterns to be ready to justify |
|---|---|---|
| 01 | [Parking Lot](../06-lld-problems/01-parking-lot.md) | Singleton, Factory Method, Strategy |
| 02 | [Vending Machine](../06-lld-problems/02-vending-machine.md) | Facade, State, Chain of Responsibility |
| 03 | [Tic-Tac-Toe](../06-lld-problems/03-tic-tac-toe.md) | Command, State, Template Method, Memento |
| 04 | [Snake & Ladder](../06-lld-problems/04-snake-and-ladder.md) | Strategy, Template Method |
| 05 | [Logging Framework](../06-lld-problems/05-logging-framework.md) | Singleton, Factory Method, Builder, Dependency Injection, Bridge, Decorator, Observer, Chain of Responsibility, Null Object |
| 06 | [Traffic Signal](../06-lld-problems/06-traffic-signal-system.md) | Singleton, Observer, State, Mediator |
| 07 | [Task Management](../06-lld-problems/07-task-management-system.md) | Builder, Composite, Observer, Command, State |
| 08 | [Stack Overflow](../06-lld-problems/08-stack-overflow.md) | Observer |
| 09 | [Blackjack](../06-lld-problems/09-deck-of-cards-blackjack.md) | Abstract Factory, Prototype, Flyweight, Iterator, Strategy, Template Method |
| 10 | [Coffee Machine](../06-lld-problems/10-coffee-vending-machine.md) | Factory Method, Abstract Factory, Decorator, Strategy, State |
| 11 | [Call Center](../06-lld-problems/11-call-center.md) | Object Pool, Strategy, State, Mediator, Chain of Responsibility |
| 12 | [Hash Map](../06-lld-problems/12-hash-map.md) | Iterator, Strategy |
| 13 | [LRU Cache](../06-lld-problems/13-lru-cache.md) | Dependency Injection, Proxy, Strategy, Null Object |
| 14 | [ATM](../06-lld-problems/14-atm.md) | Facade, Proxy, Command, State, Template Method, Chain of Responsibility |
| 15 | [Elevator](../06-lld-problems/15-elevator-system.md) | Strategy, Command, State, Mediator |
| 16 | [Library](../06-lld-problems/16-library-management.md) | Facade, State |
| 17 | [Pub/Sub](../06-lld-problems/17-pub-sub-system.md) | Singleton, Dependency Injection, Observer, Mediator |
| 18 | [Rate Limiter](../06-lld-problems/18-rate-limiter.md) | Dependency Injection, Decorator, Proxy, Strategy, Chain of Responsibility |
| 19 | [Car Rental](../06-lld-problems/19-car-rental-system.md) | Builder, Strategy, State |
| 20 | [Hotel](../06-lld-problems/20-hotel-management.md) | Builder, Facade, Strategy, State |
| 21 | [Auction](../06-lld-problems/21-online-auction.md) | Observer, Strategy, State |
| 22 | [Digital Wallet](../06-lld-problems/22-digital-wallet.md) | Factory Method, Dependency Injection, Adapter, State, Template Method |
| 23 | [Splitwise](../06-lld-problems/23-splitwise.md) | Observer, Strategy |
| 24 | [Notification System](../06-lld-problems/24-notification-system.md) | Factory Method, Builder, Dependency Injection, Adapter, Bridge, Observer |
| 25 | [Chess](../06-lld-problems/25-chess-game.md) | Factory Method, Abstract Factory, Prototype, Flyweight, Command, State, Template Method, Memento, Null Object |
| 26 | [Movie Booking](../06-lld-problems/26-movie-ticket-booking.md) | Builder, Adapter, Facade, State |
| 27 | [Ride Sharing](../06-lld-problems/27-ride-sharing.md) | Observer, Strategy, State, Mediator |
| 28 | [Food Delivery](../06-lld-problems/28-food-delivery.md) | Builder, Adapter, Decorator, Observer, Strategy, State |
| 29 | [Shopping Cart](../06-lld-problems/29-online-shopping-cart.md) | Factory Method, Adapter, Composite, Decorator, Strategy, State, Visitor, Interpreter |
| 30 | [Stock Brokerage](../06-lld-problems/30-stock-brokerage.md) | Observer, Strategy, Command, State |
| 31 | [Music Streaming](../06-lld-problems/31-music-streaming.md) | Iterator, Strategy |
| 32 | [Social Network](../06-lld-problems/32-social-network.md) | Iterator, Observer, Mediator |
| 33 | [Cricinfo](../06-lld-problems/33-cricinfo.md) | Observer |
| 34 | [In-Memory FS](../06-lld-problems/34-in-memory-file-system.md) | Prototype, Composite, Proxy, Iterator, Visitor, Interpreter |
| 35 | [Text Editor Undo/Redo](../06-lld-problems/35-text-editor-undo-redo.md) | Flyweight, Command, Visitor, Memento |
| 36 | [Job Scheduler](../06-lld-problems/36-job-scheduler.md) | Singleton, Object Pool, Dependency Injection, Strategy, Command, State, Template Method |

## 5. Top patterns by frequency

Share = fraction of the 36 problems where the pattern is a natural fit.

| Rank | Pattern | Problems | Share | Tier |
|---|---|---|---|---|
| 1 | [State](../04-behavioral-patterns/05-state.md) | 20 | 56% | S: learn first |
| 2 | [Strategy](../04-behavioral-patterns/03-strategy.md) | 19 | 53% | S: learn first |
| 3 | [Observer](../04-behavioral-patterns/02-observer.md) | 13 | 36% | A: very common |
| 4 | [Command](../04-behavioral-patterns/04-command.md) | 8 | 22% | A: very common |
| 5 | [Builder](../02-creational-patterns/04-builder.md) | 7 | 19% | A: very common |
| 6 | [Dependency Injection](../02-creational-patterns/06-object-pool-and-dependency-injection.md) | 7 | 19% | A: very common |
| 7 | [Factory Method](../02-creational-patterns/02-factory-method.md) | 7 | 19% | A: very common |
| 8 | [Template Method](../04-behavioral-patterns/06-template-method.md) | 7 | 19% | A: very common |
| 9 | [Mediator](../04-behavioral-patterns/08-mediator.md) | 6 | 17% | B: situational |
| 10 | [Adapter](../03-structural-patterns/01-adapter.md) | 5 | 14% | B: situational |
| 11 | [Chain of Responsibility](../04-behavioral-patterns/10-chain-of-responsibility.md) | 5 | 14% | B: situational |
| 12 | [Decorator](../03-structural-patterns/04-decorator.md) | 5 | 14% | B: situational |
| 13 | [Facade](../03-structural-patterns/05-facade.md) | 5 | 14% | B: situational |
| 14 | [Iterator](../04-behavioral-patterns/01-iterator.md) | 5 | 14% | B: situational |
| 15 | [Singleton](../02-creational-patterns/01-singleton.md) | 5 | 14% | B: situational |
| 16 | [Proxy](../03-structural-patterns/07-proxy.md) | 4 | 11% | B: situational |
| 17 | [Abstract Factory](../02-creational-patterns/03-abstract-factory.md) | 3 | 8% | C: know the idea |
| 18 | [Composite](../03-structural-patterns/03-composite.md) | 3 | 8% | C: know the idea |
| 19 | [Flyweight](../03-structural-patterns/06-flyweight.md) | 3 | 8% | C: know the idea |
| 20 | [Memento](../04-behavioral-patterns/09-memento.md) | 3 | 8% | C: know the idea |
| 21 | [Null Object](../04-behavioral-patterns/11-interpreter-and-null-object.md) | 3 | 8% | C: know the idea |
| 22 | [Prototype](../02-creational-patterns/05-prototype.md) | 3 | 8% | C: know the idea |
| 23 | [Visitor](../04-behavioral-patterns/07-visitor.md) | 3 | 8% | C: know the idea |
| 24 | [Bridge](../03-structural-patterns/02-bridge.md) | 2 | 6% | C: know the idea |
| 25 | [Interpreter](../04-behavioral-patterns/11-interpreter-and-null-object.md) | 2 | 6% | C: know the idea |
| 26 | [Object Pool](../02-creational-patterns/06-object-pool-and-dependency-injection.md) | 2 | 6% | C: know the idea |

**What the numbers say**

- **Strategy, State, Observer** together touch most problems: they model *variation* (pricing, matching, eviction), *lifecycles* (orders, bookings, jobs) and *notifications*. If you only have a day, master these three plus [Factory Method](../02-creational-patterns/02-factory-method.md).
- **Builder, DI, Template Method, Command** form the second tier (complex construction, testable wiring, fixed flows, undo/queued work).
- **Interpreter, Visitor, Memento, Prototype, Bridge, Object Pool** are rare but have signature problems: file systems, undo/redo, chess, notifications, schedulers. Know *those* problem associations.
- **Clusters you can reuse:** *Lifecycle problems* (02, 06, 10, 14, 15, 26, 27, 28) → State + Strategy + Observer. *Game problems* (03, 04, 09, 25) → Template Method + Strategy + State + Memento/Command. *Storage/structure problems* (12, 13, 34) → Strategy + Iterator + Composite/Proxy. *Platform problems* (05, 17, 18, 24, 36) → Observer + Strategy + CoR + Singleton/DI + concurrency ([concurrency](../05-concurrency/README.md)).

## 6. Pattern signatures: the one-line "tell" per problem family

| Problem family | Problems | Signature patterns | The tell in the prompt |
|---|---|---|---|
| Allocation / pricing | 01, 19, 20, 26 | Strategy, Factory, State, Builder | "different pricing", "types of vehicles/rooms", "reserve" |
| Vending / dispensing machines | 02, 10, 14 | State, CoR, Command, Facade | "insert coin", "select", "dispense change", "PIN" |
| Games | 03, 04, 09, 25 | Template Method, State, Strategy, Command/Memento | "turns", "undo move", "variants of rules" |
| Notification / events | 17, 24, 33, 08 | Observer, Strategy, Bridge, Builder, CoR | "notify", "subscribe", "channels", "retry" |
| Caches and data structures | 12, 13, 34, 35 | Strategy, Proxy, Iterator, Composite, Command/Memento | "evict", "undo", "directory tree", "iterate" |
| Marketplace / workflow | 21, 22, 27, 28, 29, 30 | State, Strategy, Observer, Adapter, Command | "order status", "match", "bid", "payment" |
| Scheduling / control | 06, 11, 15, 36, 07 | Mediator, State, Strategy, Command, Singleton | "controller", "dispatch", "assign", "schedule" |

## 7. Interview Q&A

1. **Which patterns should I prioritise if I have a week?** — Day 1: Strategy + State. Day 2: Observer + Factory Method. Day 3: Builder + Singleton/DI. Day 4: Command + Decorator + Facade. Day 5: CoR + Template Method + Composite. Day 6: Proxy + Adapter + Iterator. Day 7: Visitor/Memento/Mediator/Flyweight + rehearse two full problems.
2. **Why is Strategy the most common pattern?** — Most LLD problems contain a "how" that varies: pricing, matching, eviction, scheduling, splitting. Strategy isolates it and satisfies the Open/Closed Principle ([Strategy](../04-behavioral-patterns/03-strategy.md)).
3. **When do State and Strategy appear together?** — Entities have a lifecycle (State) and each state uses a configurable policy (Strategy): e.g. a ride is `REQUESTED → MATCHED → ONGOING → COMPLETED` (State) while matching and fare use Strategies ([problem 27](../06-lld-problems/27-ride-sharing.md)).
4. **Which patterns pair for undo/redo?** — Command (+ Memento for snapshots); Flyweight and Visitor appear when the document model is rich ([problem 35](../06-lld-problems/35-text-editor-undo-redo.md)).
5. **Which patterns for a notification system?** — Observer (events) + Strategy/Bridge (channels) + Builder (message) + CoR/retry + Factory + Adapter (providers) ([problem 24](../06-lld-problems/24-notification-system.md)).
6. **Is it bad to use many patterns?** — Yes if unjustified. Use the *fewest* that remove a named pain; say which you rejected ([cheat sheet](../04-behavioral-patterns/12-pattern-selection-cheatsheet.md)).
7. **How do I choose between Chain of Responsibility and Decorator in a rate-limiter/logging design?** — Chain if each element can *reject or handle* (levels, filters); Decorator if each *adds behaviour around a core* (formatting, retry) ([CoR vs Decorator](../04-behavioral-patterns/10-chain-of-responsibility.md)).
8. **Where do concurrency concerns attach to patterns?** — Singleton (safe initialisation), Observer (subscriber list), Object Pool (bounded blocking), Command/queue (producer-consumer), State (atomic transitions), Cache/Proxy (locks, stampede) ([concurrency patterns](../05-concurrency/02-concurrency-patterns.md)).

**Interviewer's lens:** 🟢 names patterns *after* identifying the requirement they serve, and can say why the neighbouring pattern doesn't fit. 🔴 starts with "I'll use Factory, Singleton and Observer" before reading the requirements.

## 8. Cheat sheet

- **Top 3:** Strategy, State, Observer. **Next 4:** Factory Method, Builder, DI/Singleton, Command.
- Lifecycle → State; variation → Strategy; notification → Observer; construction → Factory/Builder; undo/queue → Command; pipeline/escalation → CoR.
- 3–6 patterns per problem is normal; 2–4 *justified* ones is ideal.
- The matrix is a *study aid*: always re-derive from the requirements in the interview.

## 9. Further reading

- GoF: *Design Patterns: Elements of Reusable Object-Oriented Software* (Gamma, Helm, Johnson, Vlissides); [Refactoring.Guru patterns catalogue](https://refactoring.guru/design-patterns/catalog).
- [awesome-low-level-design](https://github.com/ashishps1/awesome-low-level-design) (problem list and pattern examples).
- Repo: [creational](../02-creational-patterns/README.md), [structural](../03-structural-patterns/README.md), [behavioral](../04-behavioral-patterns/README.md), [concurrency](../05-concurrency/README.md), [roadmap map](01-roadmap-to-lld-map.md).

