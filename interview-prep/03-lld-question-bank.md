# LLD / OOD Question Bank — 100+ Problems, 30+ Pattern Scenarios, 20+ Concurrency Q&A

> **Level:** All levels · **Read time:** reference · **Use it for:** choosing machine-coding / OOD practice, pattern recognition drills, concurrency revision
> **Prerequisites:** [How to answer an LLD interview](../LLD/01-foundations/01-how-to-answer-an-lld-interview.md), [SOLID](../LLD/01-foundations/04-solid-principles.md), [Interview framework §9](01-interview-framework.md#9-the-lld--ood-framework)

## 1. TL;DR

- **108 LLD questions**: 36 have full runnable write-ups in [`../LLD/06-lld-problems/`](../LLD/06-lld-problems/README.md); 72 have a **4–8 line sketch** (entities, patterns, key methods, gotchas).
- **36 pattern-identification scenarios** (§5) — "which pattern is this?" with the tell-tale phrase and the common wrong answer.
- **27 concurrency interview questions with answers** (§6) — races, locks, deadlocks, pools, memory model, plus the classic problems.
- Difficulty: **E** (≈ 30–45 min, ≤ 6 classes), **M** (45–60 min, state machine / one or two patterns / basic concurrency), **H** (60+ min, rich rules, several patterns, concurrency).

> **Attribution:** problem names and difficulty bands are informed by public lists — [awesome-low-level-design](https://github.com/ashishps1/awesome-low-level-design) (AlgoMaster), the [System Design Primer](https://github.com/donnemartin/system-design-primer)'s OOD section, [checkcheckzz/system-design-interview](https://github.com/checkcheckzz/system-design-interview#ood) and the [low-level-design-primer](https://github.com/prasadgujar/low-level-design-primer). Sketches and answers are original. "Frequently reported" labels in this repo are hedged; see [company-wise list](04-company-wise-question-list.md).

## 2. Why this matters in interviews

LLD rounds (a.k.a. OOD, machine coding, "design the classes for…") are standard at many product companies — in particular India's product/e-commerce/fintech scene (often 60–90 min *machine-coding* with runnable code) and at big-tech "object-oriented design" slots. The prompt is deliberately vague; graders look for **decomposition, SRP, extensibility without modification, correct state transitions, and thread-safety awareness**. Practising 15–20 diverse problems covers >90% of what you will see because they re-use the same ~10 shapes (state machine, inventory/booking, scheduler, registry+strategy, event/observer, composite tree, undo, rule engine).

## 3. How to use this bank

1. Pick by **shape**, not by name. The "Shape" tags (state-machine, booking, tree, …) are in the sketches.
2. Timer on: 10 min design (classes + relationships on paper), 30 min code, 5 min extension.
3. Compare to the linked write-up; list *new patterns or edge cases* you missed.
4. Re-run with a **new requirement** ("now add multiple floors / discounts / concurrency").
5. Link: [Pattern selection cheatsheet](../LLD/04-behavioral-patterns/12-pattern-selection-cheatsheet.md) · [Pattern × problem matrix](../LLD/07-topic-mapping/03-pattern-to-problem-matrix.md).

---

## 4. LLD problems

### 4.1 Problems with a full write-up (36)

| # | Problem | Diff | Domain / shape | Key patterns & concepts | Write-up |
|---|---|---|---|---|---|
| 1 | Parking Lot | E | Booking/inventory | Strategy (pricing, slot-finding), Factory (vehicles), enums, ticket lifecycle | [01-parking-lot](../LLD/06-lld-problems/01-parking-lot.md) |
| 2 | Vending Machine | E | State machine | State, inventory, coin handling | [02-vending-machine](../LLD/06-lld-problems/02-vending-machine.md) |
| 3 | Tic-Tac-Toe | E–M | Game | board abstraction, win-check O(1), Strategy (players/AI) | [03-tic-tac-toe](../LLD/06-lld-problems/03-tic-tac-toe.md) |
| 4 | Snake & Ladder | E–M | Game | board/dice/player, jumps map, Strategy (dice), turn loop | [04-snake-and-ladder](../LLD/06-lld-problems/04-snake-and-ladder.md) |
| 5 | Logging Framework | E–M | Utility | Chain of Responsibility, Singleton, Observer (appenders), Strategy (formatters) | [05-logging-framework](../LLD/06-lld-problems/05-logging-framework.md) |
| 6 | Traffic Signal System | E–M | State machine/timers | State, scheduler, Observer | [06-traffic-signal-system](../LLD/06-lld-problems/06-traffic-signal-system.md) |
| 7 | Task Management System | E–M | Productivity | Observer, Strategy (assignment), State (status), filters | [07-task-management-system](../LLD/06-lld-problems/07-task-management-system.md) |
| 8 | Stack Overflow | E–M | Social/Q&A | entities, voting, reputation, tags, Observer | [08-stack-overflow](../LLD/06-lld-problems/08-stack-overflow.md) |
| 9 | Deck of Cards / Blackjack | M | Game | Enum, Strategy (hand evaluation), Template Method (game flow) | [09-deck-of-cards-blackjack](../LLD/06-lld-problems/09-deck-of-cards-blackjack.md) |
| 10 | Coffee Vending Machine | E–M | Builder/State | Builder/Decorator (recipes/add-ons), inventory, State | [10-coffee-vending-machine](../LLD/06-lld-problems/10-coffee-vending-machine.md) |
| 11 | Call Center | M | Routing/escalation | Chain of Responsibility, queues, State | [11-call-center](../LLD/06-lld-problems/11-call-center.md) |
| 12 | HashMap (from scratch) | M | Data structure | hashing, collisions, resizing, generics, iteration | [12-hash-map](../LLD/06-lld-problems/12-hash-map.md) |
| 13 | LRU Cache | M | Data structure | HashMap + doubly linked list, O(1), thread-safety | [13-lru-cache](../LLD/06-lld-problems/13-lru-cache.md) |
| 14 | ATM | M | State machine | State, Chain of Responsibility (cash dispensing), Command | [14-atm](../LLD/06-lld-problems/14-atm.md) |
| 15 | Elevator System | M–H | Scheduling/state | State, Strategy (scheduling: SCAN/LOOK), Observer, multi-elevator dispatch | [15-elevator-system](../LLD/06-lld-problems/15-elevator-system.md) |
| 16 | Library Management | M | Booking/lending | entities, fines (Strategy), reservations, Observer | [16-library-management](../LLD/06-lld-problems/16-library-management.md) |
| 17 | Pub-Sub System | M | Messaging | Observer, topics, subscriber queues, thread safety | [17-pub-sub-system](../LLD/06-lld-problems/17-pub-sub-system.md) |
| 18 | Rate Limiter | M | Algorithms | Strategy (token bucket, sliding window), Factory, concurrency | [18-rate-limiter](../LLD/06-lld-problems/18-rate-limiter.md) |
| 19 | Car Rental | M | Booking | availability by date range, pricing Strategy, reservation | [19-car-rental-system](../LLD/06-lld-problems/19-car-rental-system.md) |
| 20 | Hotel Management | M | Booking | rooms/reservations, State, Strategy (pricing), Factory | [20-hotel-management](../LLD/06-lld-problems/20-hotel-management.md) |
| 21 | Online Auction | M | Concurrency/state | State, Observer, bid atomicity, Strategy (auction type) | [21-online-auction](../LLD/06-lld-problems/21-online-auction.md) |
| 22 | Digital Wallet | M | Finance | ledger/transactions, atomic transfer, idempotency, locks | [22-digital-wallet](../LLD/06-lld-problems/22-digital-wallet.md) |
| 23 | Splitwise | M–H | Finance/graph | split Strategy (equal/exact/percent), balance sheet, debt simplification | [23-splitwise](../LLD/06-lld-problems/23-splitwise.md) |
| 24 | Notification System | M | Messaging | Strategy/Factory (channels), Observer, templates, retries | [24-notification-system](../LLD/06-lld-problems/24-notification-system.md) |
| 25 | Chess Game | H | Game/rules | polymorphic pieces, move validation, Command (undo), State | [25-chess-game](../LLD/06-lld-problems/25-chess-game.md) |
| 26 | Movie Ticket Booking | M–H | Booking/concurrency | seat locks, State, Strategy (pricing), concurrency | [26-movie-ticket-booking](../LLD/06-lld-problems/26-movie-ticket-booking.md) |
| 27 | Ride Sharing | H | Matching | Strategy (matching/pricing), State (trip), Observer | [27-ride-sharing](../LLD/06-lld-problems/27-ride-sharing.md) |
| 28 | Food Delivery | H | Marketplace | order State, Strategy (assignment), Observer, cart | [28-food-delivery](../LLD/06-lld-problems/28-food-delivery.md) |
| 29 | Online Shopping Cart | M–H | E-commerce | Composite (bundles), Strategy (discounts), Decorator, Factory | [29-online-shopping-cart](../LLD/06-lld-problems/29-online-shopping-cart.md) |
| 30 | Stock Brokerage | H | Finance | order types (Strategy/Command), portfolio, Observer (price alerts) | [30-stock-brokerage](../LLD/06-lld-problems/30-stock-brokerage.md) |
| 31 | Music Streaming | M–H | Media | playlists, Iterator, Strategy (recommendation/shuffle), State (player) | [31-music-streaming](../LLD/06-lld-problems/31-music-streaming.md) |
| 32 | Social Network | M–H | Social/graph | graph, Observer (feed), Strategy (feed ranking), privacy | [32-social-network](../LLD/06-lld-problems/32-social-network.md) |
| 33 | Cricinfo | H | Event/commentary | Observer, event model, Composite (scorecards) | [33-cricinfo](../LLD/06-lld-problems/33-cricinfo.md) |
| 34 | In-Memory File System | M–H | Tree | Composite, path parsing, permissions, Visitor (search/size) | [34-in-memory-file-system](../LLD/06-lld-problems/34-in-memory-file-system.md) |
| 35 | Text Editor with Undo/Redo | M | Command/Memento | Command, Memento, stacks, Composite macros | [35-text-editor-undo-redo](../LLD/06-lld-problems/35-text-editor-undo-redo.md) |
| 36 | Job Scheduler | M–H | Scheduling/concurrency | priority queue, thread pool, Strategy, Command, retries | [36-job-scheduler](../LLD/06-lld-problems/36-job-scheduler.md) |

### 4.2 Sketch-only problems (72)

Format: **#. Problem** — difficulty · *shape* — then **Entities**, **Patterns**, **Key methods**, **Gotchas**.

#### Games & puzzles

**37. Minesweeper** — **M** · *grid + recursion*
- **Entities:** `Board`, `Cell` (mine?, adjacentCount, state: hidden/revealed/flagged), `Game` (state: playing/won/lost), `Difficulty`.
- **Patterns:** State (game status), Factory/Builder (board setup), Strategy (mine placement).
- **Key methods:** `reveal(r,c)` (flood-fill BFS on zero cells), `toggleFlag(r,c)`, `isWon()`.
- **Gotchas:** first click never a mine (place mines *after* first click), iterative flood-fill to avoid stack overflow, win = all non-mine cells revealed.

**38. Sudoku solver/validator** — **M** · *constraint satisfaction*
- **Entities:** `Grid`, `Cell`, `Validator` (row/col/box sets), `Solver`.
- **Patterns:** Strategy (solving algorithm: backtracking, DLX), Template Method.
- **Key methods:** `isValid(r,c,val)`, `solve()` with backtracking, `isSolved()`.
- **Gotchas:** maintain row/col/box bitmasks for O(1) checks; choose most-constrained cell first (MRV); uniqueness check for puzzle generators.

**39. Connect Four** — **E–M** · *grid + win detection*
- **Entities:** `Board` (7×6), `Disc`, `Player`, `Game`.
- **Patterns:** Strategy (players human/AI), State (turn/finished).
- **Key methods:** `drop(col)` returns landing row, `checkWin(r,c)` scanning 4 directions from last move.
- **Gotchas:** check only lines through the last move (O(1)), full-column rejection, draw detection.

**40. 2048** — **M** · *grid transforms*
- **Entities:** `Board`, `Tile`, `Move` (enum), `Game`.
- **Patterns:** Command (moves, undo), Strategy (spawn).
- **Key methods:** `move(dir)` — compress → merge once per tile → compress; `spawn()`; `isGameOver()`.
- **Gotchas:** a tile merges at most once per move; implement one direction and rotate the board for the others; spawn only if board changed.

**41. Bowling score calculator** — **M** · *rules engine*
- **Entities:** `Game`, `Frame` (10th special), `Roll`.
- **Patterns:** Template Method, State (frame completion), Strategy (scoring rules).
- **Key methods:** `roll(pins)`, `score()` with strike/spare bonuses looking ahead.
- **Gotchas:** 10th frame allows up to 3 rolls, bonus lookahead across frames, validation (pins ≤ remaining).

**42. Monopoly (simplified)** — **H** · *rules + polymorphism*
- **Entities:** `Board`, `Square` (abstract: Property, Utility, Tax, Chance, Jail, Go), `Player`, `Dice`, `Bank`, `Card`.
- **Patterns:** Template Method / polymorphic `onLand(player)`, Strategy (cards), Observer (events), State (in jail).
- **Key methods:** `Game.turn()`, `Square.onLand`, `Player.pay/receive`, `Property.buy/rent`.
- **Gotchas:** bankruptcy/asset liquidation, doubles-three-times-jail rule, keep rules out of `Board`.

**43. Battleship** — **M** · *two-board game*
- **Entities:** `Board`, `Ship`, `Coordinate`, `Player`, `Game`.
- **Patterns:** Strategy (placement/attack AI), State, Observer (hit/sunk events).
- **Key methods:** `place(ship, start, dir)`, `fire(coord)` → Miss/Hit/Sunk, `allSunk()`.
- **Gotchas:** overlap/out-of-bounds validation, don't leak ship positions via the opponent's view, repeated shot handling.

**44. Ludo / Snakes-style multi-token board game** — **M** · *turn engine*
- **Entities:** `Board` (track + home column), `Token`, `Player`, `Dice`, `Rule`.
- **Patterns:** Strategy (rules: extra turn on 6, capture), State (token: yard/track/home), Command.
- **Key methods:** `legalMoves(player, roll)`, `move(token, steps)`, `capture`.
- **Gotchas:** safe squares, exact roll to finish, wrap-around indexing per colour.

**45. Uno / card-matching game** — **M** · *rule engine*
- **Entities:** `Card` (colour, value/action), `Deck`, `DiscardPile`, `Player`, `Game` (direction, current).
- **Patterns:** Strategy/Command (action cards), State (direction/skip), Factory (deck).
- **Key methods:** `play(card)`, `isPlayable`, `applyEffect`, `draw`.
- **Gotchas:** reshuffle discard pile when deck empties, wild-draw-four challenge rules, "UNO" call penalty.

**46. Texas Hold'em hand evaluator** — **M–H** · *ranking logic*
- **Entities:** `Card`, `Hand`, `HandRank` (enum), `Evaluator`, `Table`.
- **Patterns:** Strategy/Chain of Responsibility (check best category first), Comparator.
- **Key methods:** `best5of7(cards)`, `compare(handA, handB)`, tie-breaking by kickers.
- **Gotchas:** wheel straight (A-2-3-4-5), flush vs straight-flush, kicker comparisons, splitting pots.

**47. Wordle / Mastermind** — **E–M** · *feedback algorithm*
- **Entities:** `Game`, `Guess`, `Feedback` (per-letter state), `Dictionary`.
- **Patterns:** Strategy (feedback/solver), Factory (word source).
- **Key methods:** `guess(word)` → feedback, `isWon()`.
- **Gotchas:** duplicate-letter feedback (count remaining letters, two-pass algorithm), dictionary validation, hard-mode constraints.

**48. Tetris** — **M–H** · *real-time loop + geometry*
- **Entities:** `Board`, `Tetromino` (shape + rotation), `Piece`, `Game`, `ScoreKeeper`.
- **Patterns:** Factory (random bag), Command (input), State, Observer (score/levels).
- **Key methods:** `tick()`, `rotate()`, `move(dx)`, `lockPiece()`, `clearLines()`.
- **Gotchas:** wall-kick rules, collision checks before commit, 7-bag randomiser, decoupling tick rate from input.

#### Booking, reservation & scheduling

**49. Airline management / flight booking** — **M–H** · *booking*
- **Entities:** `Flight`, `Aircraft`, `Seat`, `Passenger`, `Booking`, `Payment`, `Airport`, `Schedule`.
- **Patterns:** Strategy (pricing/seat selection), State (booking), Observer (flight status notifications), Facade.
- **Key methods:** `search(from,to,date)`, `holdSeat`, `confirm`, `cancel`.
- **Gotchas:** concurrent seat holds with TTL, overbooking policy, multi-leg itineraries.

**50. Restaurant reservation system** — **M** · *booking*
- **Entities:** `Restaurant`, `Table`, `Reservation`, `TimeSlot`, `Customer`, `WaitList`.
- **Patterns:** Strategy (table assignment), Observer (waitlist notify), State.
- **Key methods:** `findTable(partySize, slot)`, `reserve`, `cancel` (promotes waitlist).
- **Gotchas:** overlapping slot checks, table combining for large parties, no-show handling.

**51. Doctor appointment booking** — **M** · *booking*
- **Entities:** `Doctor`, `Patient`, `Slot`, `Appointment`, `Specialty`.
- **Patterns:** Strategy (slot search/ranking), State, Observer (reminders).
- **Key methods:** `availableSlots(doctor, date)`, `book(slot)` atomically, `reschedule`.
- **Gotchas:** double booking → atomic slot claim; time zones; recurring availability + exceptions.

**52. Concert / event ticket booking** — **M** · *booking*
- **Entities:** `Event`, `Venue`, `Section`, `Seat`, `Ticket`, `Order`.
- **Patterns:** State (seat: available/held/sold), Strategy (pricing tiers), Observer.
- **Key methods:** `holdSeats(seats, ttl)`, `purchase(holdId)`, `releaseExpired`.
- **Gotchas:** hold expiry thread/scheduler, group atomicity (all seats or none), lock ordering to avoid deadlock.

**53. Meeting-room booking** — **M** · *interval scheduling*
- **Entities:** `Room`, `Booking`, `Employee`, `Calendar`.
- **Patterns:** Strategy (room selection), Observer (notifications).
- **Key methods:** `book(start,end,capacity)`, `isFree(room, interval)`, `cancel`.
- **Gotchas:** interval overlap logic (`a.start < b.end && b.start < a.end`), sorted structure per room for O(log n), recurring bookings.

**54. Bus/train ticket booking (RedBus / IRCTC-style)** — **M–H** · *booking + routes*
- **Entities:** `Route`, `Trip`, `Stop`, `Seat/Berth`, `Booking`, `Passenger`, `Fare`.
- **Patterns:** Strategy (fare by distance/class), State (booking: RAC/waitlist/confirmed), Observer (waitlist promotion).
- **Key methods:** `search(src,dst,date)`, `book(trip, seats)`, `cancel` → promote waitlist.
- **Gotchas:** partial-segment availability (seat free between stops), waitlist/RAC promotion order, quota rules.

**55. Salon / gym class scheduling** — **E–M** · *booking*
- **Entities:** `Service/Class`, `Staff/Trainer`, `Slot`, `Booking`, `Membership`.
- **Patterns:** Strategy (membership rules), State, Observer (reminders).
- **Key methods:** `book`, `cancel`, `capacityLeft`, `waitlist`.
- **Gotchas:** capacity vs staff availability, cancellation windows, membership credit consumption.

**56. Course registration** — **M** · *constraint booking*
- **Entities:** `Course`, `Section`, `Student`, `Enrollment`, `Prerequisite`, `Semester`.
- **Patterns:** Chain of Responsibility (validation rules: prereqs, capacity, conflicts), Observer (waitlist), State.
- **Key methods:** `enroll(student, section)`, `drop`, `waitlistPosition`.
- **Gotchas:** schedule conflict detection, atomic capacity decrement, prerequisite graphs.

**57. Airbnb-style rental (LLD)** — **M–H** · *booking + search*
- **Entities:** `Listing`, `Host`, `Guest`, `Booking`, `Calendar`, `Review`, `PricingRule`.
- **Patterns:** Strategy (pricing, cancellation policy), State, Builder (search filters), Observer.
- **Key methods:** `search(filters)`, `book(listing, dates)`, `cancel(policy)`.
- **Gotchas:** date-range availability checks atomically, cancellation policy as pluggable strategy, double booking.

**58. Amazon Locker / parcel pickup** — **M** · *resource allocation*
- **Entities:** `LockerStation`, `Compartment` (size), `Package`, `AccessCode`, `Courier`.
- **Patterns:** Strategy (compartment assignment: smallest fit), State (compartment), Factory.
- **Key methods:** `deposit(package)` → code, `pickup(code)`, `expireStale`.
- **Gotchas:** best-fit compartment, code expiry and return-to-sender, concurrent deposits.

#### Finance & payments

**59. Banking system (accounts, transfers)** — **M** · *ledger + concurrency*
- **Entities:** `Bank`, `Account` (Savings/Checking), `Transaction`, `Customer`, `Statement`.
- **Patterns:** Strategy (fees/interest), Command (transactions, rollback), State (account), Observer (alerts).
- **Key methods:** `deposit`, `withdraw`, `transfer(a,b,amt)` locking in consistent order, `statement(range)`.
- **Gotchas:** deadlock in transfers (lock ordering), `BigDecimal`/integer cents, overdraft rules, idempotent transaction ids.

**60. Credit-card system** — **M** · *billing cycle*
- **Entities:** `Card`, `Account`, `Statement`, `Transaction`, `Merchant`, `RewardRule`.
- **Patterns:** Strategy (interest/rewards), State (card: active/blocked), Observer, Chain (auth checks).
- **Key methods:** `authorize(amount)`, `post(txn)`, `closeCycle()`, `pay`.
- **Gotchas:** auth hold vs posted amounts, interest compounding/min-due, dispute handling.

**61. Expense tracker / budgeting** — **E–M** · *aggregation*
- **Entities:** `User`, `Expense`, `Category`, `Budget`, `Report`.
- **Patterns:** Strategy (report/grouping), Observer (budget alerts), Builder (filters).
- **Key methods:** `addExpense`, `report(period, groupBy)`, `checkBudget`.
- **Gotchas:** currency conversion, recurring expenses, time-zone boundaries for "this month".

**62. Order book / matching engine (LLD)** — **H** · *data structures + determinism*
- **Entities:** `Order` (limit/market, side, qty, price, seq), `OrderBook` (bids/asks), `Trade`, `Symbol`.
- **Patterns:** Strategy (order types), Command (cancel/amend), Observer (trade feed).
- **Key methods:** `submit(order)` → match against best opposite price (price-time priority), `cancel(id)`.
- **Gotchas:** `TreeMap<price, FIFO queue>` per side, partial fills, self-trade prevention, determinism (single-threaded per symbol). HLD view: [stock exchange](../HLD/13-case-studies/34-stock-exchange.md).

**63. Payment gateway (LLD)** — **M–H** · *integration + state machine*
- **Entities:** `Payment`, `PaymentMethod` (Card/UPI/Wallet), `Provider`, `Refund`, `Webhook`.
- **Patterns:** Strategy/Adapter (providers), State (payment lifecycle), Chain (routing/fallback), Idempotency key.
- **Key methods:** `charge(req, idemKey)`, `refund`, `handleWebhook`.
- **Gotchas:** duplicate charges on retries, webhook vs sync reconciliation, provider failover, money as minor units. HLD view: [payment system](../HLD/13-case-studies/20-payment-system.md).

**64. Insurance claim processing** — **M** · *workflow*
- **Entities:** `Policy`, `Claim`, `Adjuster`, `Document`, `Payout`.
- **Patterns:** State (claim lifecycle), Chain of Responsibility (approval tiers), Strategy (payout calc).
- **Key methods:** `submit`, `assign`, `approve/reject`, `payout`.
- **Gotchas:** audit trail, approval limits by amount, coverage validation windows.

**65. Loan EMI & repayment schedule** — **M** · *calculation + schedule*
- **Entities:** `Loan`, `Installment`, `Borrower`, `InterestModel`, `Payment`.
- **Patterns:** Strategy (reducing vs flat interest), Template Method, Builder.
- **Key methods:** `schedule()`, `applyPayment` (prepayment), `outstanding(date)`.
- **Gotchas:** rounding policy (carry residue to last instalment), prepayment recalculation, day-count conventions.

**66. Coupon / discount engine (LLD)** — **M** · *rule engine*
- **Entities:** `Coupon`, `Rule`/`Condition`, `Cart`, `Discount`, `UsageTracker`.
- **Patterns:** Strategy (discount types), Chain/Composite (rule combination), Decorator (stacking).
- **Key methods:** `applicable(cart)`, `apply(cart)`, priority/stacking resolution.
- **Gotchas:** per-user usage limits under concurrency, stacking order (percentage before flat?), rounding.

#### Infrastructure & utility components

**67. LFU Cache** — **M–H** · *data structure*
- **Entities:** `LFUCache`, frequency buckets (`freq → LinkedHashSet/DLL`), node map.
- **Patterns:** Strategy (eviction policy interface shared with LRU).
- **Key methods:** `get`, `put`, `touch(key)` moving between buckets, `minFreq` maintenance.
- **Gotchas:** O(1) requires min-freq tracking; tie-break by recency within the same freq; thread-safety.

**68. Cache with TTL and pluggable eviction** — **M** · *infra*
- **Entities:** `Cache<K,V>`, `Entry` (value, expiresAt), `EvictionPolicy`, `Clock`.
- **Patterns:** Strategy (eviction), Decorator (stats/logging), Observer (eviction listeners).
- **Key methods:** `get/put/remove`, `evictIfNeeded`, background sweeper.
- **Gotchas:** lazy + active expiry, injectable clock for tests, lock granularity. Cf. [concurrency problems](../LLD/05-concurrency/03-concurrency-problems.md).

**69. Thread pool / executor** — **M** · *concurrency*
- **Entities:** `ThreadPool`, `Worker`, `TaskQueue` (blocking), `Future`, `RejectionPolicy`.
- **Patterns:** Producer-Consumer, Strategy (rejection/queue), Command (tasks), Template.
- **Key methods:** `submit(callable)` → `Future`, `shutdown()`, `awaitTermination`.
- **Gotchas:** graceful vs immediate shutdown, exceptions inside tasks, bounded queue back-pressure. See [concurrency patterns](../LLD/05-concurrency/02-concurrency-patterns.md).

**70. Bounded blocking queue** — **M** · *concurrency*
- **Entities:** `BlockingQueue<T>` with lock + two condition variables (notFull/notEmpty).
- **Patterns:** Monitor object, Producer-Consumer.
- **Key methods:** `put` (blocks when full), `take` (blocks when empty), `offer/poll` with timeout.
- **Gotchas:** `while` not `if` around `await`, signal vs signalAll, interrupt handling.

**71. In-process event bus** — **M** · *messaging*
- **Entities:** `EventBus`, `Event`, `Subscriber`, `Topic`, `Dispatcher`.
- **Patterns:** Observer/Mediator, Strategy (sync vs async dispatch), Chain (filters).
- **Key methods:** `subscribe(type, handler)`, `publish(event)`, `unsubscribe`.
- **Gotchas:** handler exceptions isolation, memory leaks from forgotten subscribers (weak refs), ordering guarantees.

**72. Dependency-injection container** — **M–H** · *reflection/lifecycle*
- **Entities:** `Container`, `Binding`, `Scope` (singleton/transient), `Provider`.
- **Patterns:** Factory, Singleton (scopes), Proxy (lazy), Builder.
- **Key methods:** `bind(type, impl)`, `resolve(type)` (recursive constructor injection).
- **Gotchas:** circular dependency detection, scope leaks (singleton holding request-scoped), thread-safe lazy singleton. See [object pool & DI](../LLD/02-creational-patterns/06-object-pool-and-dependency-injection.md).

**73. URL shortener (LLD)** — **E–M** · *encoding + storage abstraction*
- **Entities:** `UrlService`, `Encoder` (base62/hash), `UrlRepository`, `ShortUrl` (expiry).
- **Patterns:** Strategy (encoding), Repository, Factory.
- **Key methods:** `shorten(url, alias?)`, `resolve(code)`, `expire`.
- **Gotchas:** collision handling, custom alias uniqueness, idempotent re-shorten. HLD view: [URL shortener](../HLD/13-case-studies/01-url-shortener.md).

**74. Circuit breaker library** — **M** · *state machine + concurrency*
- **Entities:** `CircuitBreaker` (CLOSED/OPEN/HALF_OPEN), `Config` (threshold, window, timeout), `Clock`.
- **Patterns:** State, Decorator/Proxy (wrap calls), Strategy (failure policy).
- **Key methods:** `call(fn)`, `onSuccess/onFailure`, transitions on timer.
- **Gotchas:** thread-safe counters over rolling window, limiting probes in HALF_OPEN, fallback functions. See [resiliency patterns](../HLD/11-reliability-resiliency-security/02-resiliency-patterns.md).

**75. Feature-flag evaluator** — **M** · *rules + config*
- **Entities:** `Flag`, `Rule`, `Context` (user attrs), `Variation`, `FlagStore`.
- **Patterns:** Strategy (rule matchers), Chain, Observer (flag updates), Null Object (default).
- **Key methods:** `isEnabled(flag, ctx)`, percentage rollout via stable hash.
- **Gotchas:** stable bucketing (hash(userId + flagKey)), rule precedence, safe defaults when store is down.

**76. Configuration manager with hot reload** — **M** · *Observer + layering*
- **Entities:** `ConfigSource` (file/env/remote), `ConfigManager`, `Listener`.
- **Patterns:** Observer, Chain/Composite (layered override), Singleton/DI.
- **Key methods:** `get(key, default)`, `reload()`, `subscribe`.
- **Gotchas:** atomic snapshot swap (readers never see partial config), type coercion, secret handling.

**77. Spreadsheet (Excel-lite) with formulas** — **H** · *graph + evaluation*
- **Entities:** `Sheet`, `Cell` (value/formula), `Formula` AST, `DependencyGraph`.
- **Patterns:** Interpreter, Observer (dependent recompute), Composite (expression tree), Visitor.
- **Key methods:** `set(cell, value|formula)`, `get`, recompute in topological order.
- **Gotchas:** cycle detection → `#CYCLE`, incremental recompute only dependents, range references.

**78. Mini Git / version control** — **H** · *DAG + content addressing*
- **Entities:** `Blob`, `Tree`, `Commit`, `Branch/Ref`, `Repository`, `Index`.
- **Patterns:** Composite (trees), Memento (snapshots), Command, Visitor (diff).
- **Key methods:** `commit(msg)`, `branch`, `checkout`, `diff`, `merge` (3-way, LCA).
- **Gotchas:** content hash as id (dedupe), fast-forward vs merge commits, conflict representation.

**79. Email client** — **M** · *entities + filters*
- **Entities:** `Mailbox`, `Folder`, `Email`, `Attachment`, `Filter/Rule`, `Contact`.
- **Patterns:** Chain/Strategy (rules), Observer (new mail), Composite (folders), Builder (compose).
- **Key methods:** `send`, `receive`, `applyRules`, `search`, `move`.
- **Gotchas:** threads/conversations, draft autosave, rule ordering.

**80. Autocomplete (trie) component** — **M** · *data structure*
- **Entities:** `Trie`, `TrieNode`, `Suggester`, `RankingStrategy`.
- **Patterns:** Strategy (ranking), Composite (trie), Observer (usage updates).
- **Key methods:** `insert(word, weight)`, `suggest(prefix, k)`, `recordSelection`.
- **Gotchas:** top-K per node caching vs DFS, memory, case/unicode normalisation. HLD view: [typeahead](../HLD/13-case-studies/08-autocomplete-typeahead.md).

**81. Web crawler (LLD)** — **M–H** · *producer-consumer + politeness*
- **Entities:** `Frontier`, `Fetcher`, `Parser`, `UrlFilter`, `Visited`, `RobotsCache`.
- **Patterns:** Producer-Consumer, Strategy (filters), Chain (pipeline), Observer.
- **Key methods:** `crawl(seed, depth)`, `enqueue(url)`, `fetch/parse`.
- **Gotchas:** per-host rate limiting, normalising URLs, thread-safe visited set, termination detection. HLD view: [web crawler](../HLD/13-case-studies/07-web-crawler.md).

**82. JSON parser / expression evaluator** — **M–H** · *parsing*
- **Entities:** `Lexer`, `Token`, `Parser`, `AST` nodes, `Evaluator`.
- **Patterns:** Interpreter, Visitor, Composite, Factory.
- **Key methods:** `tokenize`, `parse` (recursive descent), `evaluate`.
- **Gotchas:** operator precedence, error reporting with position, nested structure depth.

**83. Build system / dependency resolver** — **M–H** · *graph*
- **Entities:** `Task`, `DependencyGraph`, `Executor`, `Cache`.
- **Patterns:** Command, Observer, Strategy (scheduling), Template.
- **Key methods:** topological sort with cycle detection, parallel execution of independent tasks, incremental rebuild via hashing.
- **Gotchas:** diamond dependencies, partial failure propagation, thread-safe state.

**84. State-machine / workflow engine** — **H** · *generic framework*
- **Entities:** `StateMachine`, `State`, `Transition` (guard, action), `Event`, `Context`.
- **Patterns:** State, Command, Builder (fluent definition), Observer (transition hooks).
- **Key methods:** `fire(event)`, `can(event)`, persistence of current state.
- **Gotchas:** guards vs actions, re-entrancy (events fired in actions), idempotent transitions for retries.

**85. Rules engine** — **M–H** · *composition*
- **Entities:** `Rule`, `Condition`, `Action`, `Fact`, `RuleSet`.
- **Patterns:** Specification, Chain of Responsibility, Strategy, Composite (AND/OR/NOT).
- **Key methods:** `evaluate(facts)`, priority ordering, conflict resolution.
- **Gotchas:** rule ordering/precedence, infinite chaining, explainability (which rule fired).

**86. In-memory SQL-like database** — **H** · *parsing + storage*
- **Entities:** `Database`, `Table`, `Row`, `Column`, `Index`, `QueryParser`, `Executor`.
- **Patterns:** Interpreter, Strategy (index choice), Visitor, Command (transactions).
- **Key methods:** `create`, `insert`, `select(where, orderBy)`, `update`, `delete`, `begin/commit/rollback`.
- **Gotchas:** index maintenance on writes, type validation, transaction isolation basics.

**87. Key-value store with transactions & snapshots** — **M–H** · *versioning*
- **Entities:** `Store`, `Transaction` (read/write set), `Snapshot`, `VersionedValue`.
- **Patterns:** Memento, Command (undo log), Proxy.
- **Key methods:** `begin/commit/rollback`, nested transactions, `get(key, version)`.
- **Gotchas:** nested rollback semantics, isolation level choice, GC of old versions.

**88. Metrics collector library** — **M** · *concurrency + aggregation*
- **Entities:** `Counter`, `Gauge`, `Histogram`, `Registry`, `Reporter`.
- **Patterns:** Singleton/Registry, Observer (reporters), Strategy (exporters), Decorator.
- **Key methods:** `inc`, `observe`, `snapshot`, scheduled flush.
- **Gotchas:** lock-free/atomic counters, histogram bucket design, label cardinality.

**89. Cron / calendar scheduler** — **M–H** · *time logic*
- **Entities:** `Schedule` (cron expr), `Job`, `Scheduler`, `Trigger`, `Clock`.
- **Patterns:** Command, Strategy (trigger types), Observer, Template.
- **Key methods:** `nextFireTime(after)`, `schedule`, `cancel`, tick loop with `DelayQueue`.
- **Gotchas:** DST/time zones, missed-fire policy after downtime, drift.

**90. Bloom filter component** — **M** · *probabilistic DS*
- **Entities:** `BloomFilter`, `HashFamily`, `BitSet`.
- **Patterns:** Strategy (hash functions), Builder (params from n,p).
- **Key methods:** `add`, `mightContain`, `fromExpected(n, p)`.
- **Gotchas:** can't delete (counting variant), sizing math, thread-safe bit setting. See [probabilistic DS](../HLD/12-distributed-systems-advanced/04-probabilistic-data-structures.md).

**91. Object pool (DB connection pool)** — **M** · *resource management*
- **Entities:** `Pool<T>`, `Pooled<T>`, `Factory`, `Config` (min/max/timeout).
- **Patterns:** Object Pool, Factory, Proxy (return on close), Strategy (validation).
- **Key methods:** `acquire(timeout)`, `release`, health check, eviction of idle.
- **Gotchas:** leak detection, blocking when exhausted, stale connections. See [object pool](../LLD/02-creational-patterns/06-object-pool-and-dependency-injection.md).

**92. Pagination / cursor iterator library** — **E–M** · *iterator*
- **Entities:** `Page<T>`, `Cursor`, `PagedIterator<T>`, `DataSource`.
- **Patterns:** Iterator, Template, Proxy (lazy fetch).
- **Key methods:** `hasNext/next`, `fetch(cursor, size)`.
- **Gotchas:** stable ordering, cursor encoding, consistency under concurrent writes. See [Iterator](../LLD/04-behavioral-patterns/01-iterator.md).

#### Devices & real-world systems

**93. Smart-home hub (IoT devices)** — **M** · *device abstraction*
- **Entities:** `Device` (Light, Thermostat, Lock), `Hub`, `Scene`, `Automation`, `Event`.
- **Patterns:** Command (actions), Observer (events), Factory/Adapter (vendor protocols), Composite (scenes/groups).
- **Key methods:** `execute(cmd)`, `registerAutomation(trigger, actions)`.
- **Gotchas:** offline devices, idempotent commands, conflicting automations.

**94. Printer spooler / job queue** — **M** · *queue + scheduling*
- **Entities:** `Printer`, `PrintJob`, `Queue`, `Spooler`, `User`.
- **Patterns:** Producer-Consumer, Strategy (priority scheduling), State (job), Observer.
- **Key methods:** `submit`, `cancel`, `nextJob`, status updates.
- **Gotchas:** multiple printers load-balancing, fairness, cancelling in-flight jobs.

**95. Washing machine / microwave controller** — **E–M** · *state machine*
- **Entities:** `Machine`, `Program/Mode`, `Cycle`, `Sensor`, `Door`.
- **Patterns:** State, Strategy (programs), Template Method (cycle steps), Observer.
- **Key methods:** `start`, `pause`, `openDoor` (invalid in some states), `tick`.
- **Gotchas:** illegal transitions (door open while running), safe-state on errors.

**96. Fire-alarm / sensor monitoring system** — **M** · *event-driven*
- **Entities:** `Sensor` (smoke/heat), `Zone`, `Alarm`, `Controller`, `Notifier`.
- **Patterns:** Observer, Chain of Responsibility (escalation), State, Strategy (thresholds).
- **Key methods:** `onReading`, `trigger`, `acknowledge`, `reset`.
- **Gotchas:** debouncing noisy sensors, escalation timeouts, failed-sensor heartbeat.

**97. Car wash / assembly line pipeline** — **E–M** · *pipeline*
- **Entities:** `Station`, `Job`, `Pipeline`, `Operator`.
- **Patterns:** Chain of Responsibility / Pipes & Filters, Template Method, Decorator (add-on services).
- **Key methods:** `process(job)`, add/remove stages dynamically.
- **Gotchas:** bottleneck stage buffering, failure/rework paths.

**98. Ticket-vending / metro card system** — **M** · *balance + fare*
- **Entities:** `Station`, `Fare` rules, `Card`, `Gate`, `Journey`.
- **Patterns:** Strategy (fare calc), State (journey: tapped-in/out), Observer.
- **Key methods:** `tapIn`, `tapOut` (compute fare), `recharge`.
- **Gotchas:** missing tap-out penalty, daily caps, offline gate sync.

#### Social, product & enterprise

**99. LinkedIn (profiles, connections, jobs)** — **M–H** · *social graph*
- **Entities:** `Member`, `Profile`, `Connection`, `Post`, `Job`, `Application`, `Message`.
- **Patterns:** Observer (feed/notifications), Strategy (recommendations/search), Builder (profile), State (connection request).
- **Key methods:** `sendRequest/accept`, `search`, `apply`, `feed`.
- **Gotchas:** privacy settings, mutual-connection queries, request state machine.

**100. Twitter (tweets, follow, timeline) — LLD** — **M** · *graph + feed*
- **Entities:** `User`, `Tweet`, `Timeline`, `FollowGraph`, `Like`.
- **Patterns:** Observer (fan-out), Strategy (timeline generation), Decorator (retweet/quote).
- **Key methods:** `tweet`, `follow`, `getTimeline(k)` merging k sorted lists via heap.
- **Gotchas:** merge-k-sorted for pull model, celebrity fan-out, delete propagation. HLD view: [news feed](../HLD/13-case-studies/10-news-feed-twitter.md).

**101. Tinder (matching)** — **M** · *matching*
- **Entities:** `User`, `Profile`, `Swipe`, `Match`, `Preference`, `Chat`.
- **Patterns:** Strategy (candidate ranking), Observer (match event), Factory.
- **Key methods:** `swipe(a,b,dir)` checks reverse swipe → create `Match`, `candidates(user)`.
- **Gotchas:** mutual swipe race, no re-showing seen profiles, daily limits.

**102. YouTube / Netflix catalogue & playback** — **M–H** · *media domain*
- **Entities:** `Video`, `Channel/Title`, `User`, `Playlist`, `WatchHistory`, `Subscription`, `Recommendation`.
- **Patterns:** Strategy (recommendation/ranking), Observer (subscriptions), State (player), Iterator (playlist).
- **Key methods:** `upload`, `play(resume)`, `like`, `recommend(user)`.
- **Gotchas:** resume points, view-count dedupe, content-rating parental controls.

**103. Chat application (Slack/WhatsApp LLD)** — **M–H** · *messaging*
- **Entities:** `User`, `Conversation` (direct/group), `Message`, `Participant`, `ReadReceipt`, `Presence`.
- **Patterns:** Observer/Mediator (chat room mediates), Strategy (delivery), State (message: sent/delivered/read), Command.
- **Key methods:** `send(conv, msg)`, `markRead`, `addMember`, `history(cursor)`.
- **Gotchas:** ordering per conversation (sequence numbers), offline delivery queue, group read-receipt aggregation. HLD view: [chat system](../HLD/13-case-studies/11-chat-system-whatsapp.md).

**104. Project management / Jira-Kanban board** — **M** · *workflow*
- **Entities:** `Project`, `Board`, `Column`, `Issue`, `Sprint`, `User`, `Workflow`.
- **Patterns:** State (workflow), Observer (watchers), Strategy (sort/filter), Command (move/undo), Composite (epics → stories → subtasks).
- **Key methods:** `moveIssue`, `assign`, `startSprint`, `search(filter)`.
- **Gotchas:** configurable workflows with guards, history/audit, permissions.

**105. Google Calendar (LLD)** — **M–H** · *recurrence + time*
- **Entities:** `Calendar`, `Event`, `RecurrenceRule`, `Attendee`, `Reminder`, `Invitation`.
- **Patterns:** Strategy (recurrence), Observer (reminders/invites), Composite (event series + exceptions), Builder.
- **Key methods:** `create`, `instancesBetween(range)`, `respond`, `findFreeSlots`.
- **Gotchas:** store rule + exceptions rather than instances, DST, "this and following" edits.

**106. Google Drive / file sharing (LLD)** — **M–H** · *tree + ACL*
- **Entities:** `Node` (File/Folder), `User`, `Permission` (role), `ShareLink`, `Version`.
- **Patterns:** Composite (folders), Proxy (permission check), Memento (versions), Visitor (size/search).
- **Key methods:** `share(node, user, role)`, `canAccess`, `move`, `restoreVersion`.
- **Gotchas:** permission inheritance with overrides, cycles when moving folders, link-share expiry. HLD view: [Dropbox/Drive](../HLD/13-case-studies/17-dropbox-google-drive.md).

**107. Hospital management** — **M** · *entities + scheduling*
- **Entities:** `Patient`, `Doctor`, `Appointment`, `Ward/Bed`, `Admission`, `Bill`, `Prescription`.
- **Patterns:** State (admission), Strategy (billing), Observer, Factory (staff roles).
- **Key methods:** `admit`, `discharge`, `allocateBed`, `generateBill`.
- **Gotchas:** bed allocation races, privacy/roles, insurance billing variants.

**108. Online voting / polling system** — **E–M** · *integrity*
- **Entities:** `Poll`, `Option`, `Voter`, `Vote`, `Result`.
- **Patterns:** Strategy (counting: plurality/ranked-choice), Observer (live results), State (poll open/closed).
- **Key methods:** `vote(voter, option)` once per voter, `close`, `tally`.
- **Gotchas:** uniqueness under concurrency, anonymity vs auditability, deadline handling.

---

## 5. Design-pattern identification scenarios (36)

**How to use:** cover the right-hand columns and name the pattern; then check the tell-tale phrase. Links go to the pattern chapters. Always justify with *what varies* and *what stays stable*.

| # | Scenario (what the interviewer says / requirement) | Pattern | Tell-tale phrase / why | Common wrong answer |
|---|---|---|---|---|
| 1 | "Pricing can be per-hour, flat, or surge — swap at runtime." | [Strategy](../LLD/04-behavioral-patterns/03-strategy.md) | Interchangeable algorithms behind one interface | Inheritance with `if/else` in subclass |
| 2 | "When an order's status changes, email, SMS and the warehouse system must all be told." | [Observer](../LLD/04-behavioral-patterns/02-observer.md) | One-to-many dependency, decoupled publisher | Direct calls inside `Order` |
| 3 | "Vending machine behaves differently when idle, has money, dispensing, out-of-stock." | [State](../LLD/04-behavioral-patterns/05-state.md) | Behaviour depends on internal state; transitions | Strategy (state changes itself, strategies don't) |
| 4 | "Support undo/redo for editor operations." | [Command](../LLD/04-behavioral-patterns/04-command.md) (+ [Memento](../LLD/04-behavioral-patterns/09-memento.md)) | Encapsulate request as object with `execute/undo` | Observer |
| 5 | "Need exactly one configuration registry in the process." | [Singleton](../LLD/02-creational-patterns/01-singleton.md) (prefer DI) | Single shared instance — mention testability downsides | Static utility class with global state, no justification |
| 6 | "Create different `Notification` objects (email/SMS/push) based on a config string." | [Factory Method](../LLD/02-creational-patterns/02-factory-method.md) | Creation logic centralised, caller depends on interface | `new` scattered everywhere |
| 7 | "Create a *family* of UI widgets that must match (dark/light theme)." | [Abstract Factory](../LLD/02-creational-patterns/03-abstract-factory.md) | Families of related objects | Factory Method (single product) |
| 8 | "Object has 10 optional parameters; some combos invalid." | [Builder](../LLD/02-creational-patterns/04-builder.md) | Step-by-step construction, immutability, validation in `build()` | Telescoping constructors |
| 9 | "Clone an expensive-to-create template object (e.g., document template)." | [Prototype](../LLD/02-creational-patterns/05-prototype.md) | Copy existing instance | Factory |
| 10 | "Use a legacy payment SDK whose interface doesn't match ours." | [Adapter](../LLD/03-structural-patterns/01-adapter.md) | Convert one interface to another | Facade (simplifies, doesn't convert) |
| 11 | "Provide a simple `placeOrder()` hiding inventory, payment, shipping subsystems." | [Facade](../LLD/03-structural-patterns/05-facade.md) | Simplified entry point to a complex subsystem | Mediator |
| 12 | "Add logging, caching and retry around a service without touching it, stackable." | [Decorator](../LLD/03-structural-patterns/04-decorator.md) | Wrap with same interface, add behaviour dynamically | Inheritance explosion |
| 13 | "Lazy-load a heavy image; check permission before access; remote object stub." | [Proxy](../LLD/03-structural-patterns/07-proxy.md) | Same interface, controls access | Decorator (adds behaviour; proxy controls) |
| 14 | "Folders contain files and folders; compute total size uniformly." | [Composite](../LLD/03-structural-patterns/03-composite.md) | Part–whole tree, uniform treatment | Visitor alone |
| 15 | "Shape × renderer (vector/raster) combos explode into subclasses." | [Bridge](../LLD/03-structural-patterns/02-bridge.md) | Two independent dimensions of variation | Inheritance matrix |
| 16 | "Millions of characters in a document share font/glyph data." | [Flyweight](../LLD/03-structural-patterns/06-flyweight.md) | Share intrinsic state to save memory | Singleton |
| 17 | "Process requests through validation → auth → rate-limit; any step may stop it." | [Chain of Responsibility](../LLD/04-behavioral-patterns/10-chain-of-responsibility.md) | Pass along handlers; each decides | Giant `if` chain / Strategy |
| 18 | "Every game type follows the same steps (init, play turn, check win) but details differ." | [Template Method](../LLD/04-behavioral-patterns/06-template-method.md) | Fixed skeleton, overridable steps | Strategy (swap whole algorithm vs. steps) |
| 19 | "Traverse a playlist/collection without exposing internals; multiple traversal styles." | [Iterator](../LLD/04-behavioral-patterns/01-iterator.md) | Sequential access abstraction | Exposing list directly |
| 20 | "Chat room where participants shouldn't know each other; central coordination." | [Mediator](../LLD/04-behavioral-patterns/08-mediator.md) | Many-to-many → hub; reduces coupling | Observer (broadcasts; mediator coordinates) |
| 21 | "Add new operations (export XML, compute tax) across a stable class hierarchy without editing it." | [Visitor](../LLD/04-behavioral-patterns/07-visitor.md) | Double dispatch; hierarchy stable, operations vary | Adding methods everywhere |
| 22 | "Evaluate arithmetic/boolean expressions defined by a small grammar." | [Interpreter](../LLD/04-behavioral-patterns/11-interpreter-and-null-object.md) | Grammar → AST evaluation | Strategy |
| 23 | "Return 'no discount' without `null` checks everywhere." | [Null Object](../LLD/04-behavioral-patterns/11-interpreter-and-null-object.md) | Neutral default implementation | Optional/`None` checks scattered |
| 24 | "Take snapshots of game state and roll back to checkpoints." | [Memento](../LLD/04-behavioral-patterns/09-memento.md) | Capture/restore state without breaking encapsulation | Command alone |
| 25 | "DB connections are expensive; reuse a bounded set." | [Object Pool](../LLD/02-creational-patterns/06-object-pool-and-dependency-injection.md) | Reuse costly resources, bounded | Singleton |
| 26 | "Classes shouldn't construct their dependencies so we can swap fakes in tests." | [Dependency Injection](../LLD/02-creational-patterns/06-object-pool-and-dependency-injection.md) | Inversion of control | Service Locator / Singleton |
| 27 | "Parking lot assigns the nearest / cheapest / random slot per policy." | [Strategy](../LLD/04-behavioral-patterns/03-strategy.md) | Policy family | State |
| 28 | "ATM dispenses with the fewest notes: 2000 → 500 → 100 handlers." | [Chain of Responsibility](../LLD/04-behavioral-patterns/10-chain-of-responsibility.md) | Each handler takes what it can, passes remainder | Strategy |
| 29 | "Coffee with optional milk, sugar, caramel — price is cumulative." | [Decorator](../LLD/03-structural-patterns/04-decorator.md) | Stackable add-ons | Builder (if only configuring, not wrapping) |
| 30 | "Logger writes to console, file and remote; formats differ per sink." | [Observer](../LLD/04-behavioral-patterns/02-observer.md) + [Strategy](../LLD/04-behavioral-patterns/03-strategy.md) | Multiple sinks (observers) × pluggable formatter | One class with flags |
| 31 | "Workflow where approvals escalate to manager, director, VP by amount." | [Chain of Responsibility](../LLD/04-behavioral-patterns/10-chain-of-responsibility.md) | Escalation chain | State |
| 32 | "Different taxes per country; adding a country must not change existing code." | [Strategy](../LLD/04-behavioral-patterns/03-strategy.md) (+ Factory to pick) | Open/closed for variations | `switch(country)` |
| 33 | "Same remote control works for TV, AC, lights; supports macros and undo." | [Command](../LLD/04-behavioral-patterns/04-command.md) + [Composite](../LLD/03-structural-patterns/03-composite.md) | Request objects, macro = composite of commands | Adapter |
| 34 | "A document is exported as PDF, HTML or Markdown from the same model." | [Visitor](../LLD/04-behavioral-patterns/07-visitor.md) or [Strategy](../LLD/04-behavioral-patterns/03-strategy.md) | Operation varies over a stable structure | Subclass per format |
| 35 | "Token-bucket vs sliding-window rate limit selected by API tier." | [Strategy](../LLD/04-behavioral-patterns/03-strategy.md) + [Factory](../LLD/02-creational-patterns/02-factory-method.md) | Algorithm family + selection | Inheritance only |
| 36 | "Wrap a slow third-party API with caching but keep the same interface." | [Proxy](../LLD/03-structural-patterns/07-proxy.md) (caching proxy) or [Decorator](../LLD/03-structural-patterns/04-decorator.md) | Same interface; add cache transparently | Rewriting the client |

> 💡 **Interview tip:** after naming the pattern, say *what varies* ("pricing algorithm"), *what is stable* ("`ParkingLot` API") and *what you gain* ("add weekend pricing without touching `ParkingLot`"). Also say when **not** to use a pattern: avoid Singleton for testability; don't introduce State for 2 flags. Full guide: [pattern selection cheatsheet](../LLD/04-behavioral-patterns/12-pattern-selection-cheatsheet.md).

---

## 6. Concurrency interview questions with answers (27)

Background: [Concurrency fundamentals](../LLD/05-concurrency/01-concurrency-fundamentals.md) · [Concurrency patterns](../LLD/05-concurrency/02-concurrency-patterns.md) · [Runnable problems](../LLD/05-concurrency/03-concurrency-problems.md).

**1. What is a race condition? Give an example and a fix.**
When correctness depends on thread interleaving. Classic: *check-then-act* (`if balance >= x: balance -= x`) or *read-modify-write* (`count += 1` is three steps). **Fix:** make the compound action atomic — a lock around the whole critical section, an atomic primitive (`AtomicInteger.incrementAndGet`, CAS), or confine the state to one thread (actor/queue).

**2. Mutex vs semaphore vs monitor?**
A **mutex** gives exclusive ownership (the locker unlocks). A **semaphore** is a counter permitting up to *N* concurrent holders (can be released by another thread — good for signalling and resource pools). A **monitor** couples a mutex with condition variables (Java `synchronized` + `wait/notify`, Python `Condition`). Use mutex for invariants, semaphore for limits/signalling.

**3. What are the four Coffman conditions for deadlock, and how do you prevent it?**
Mutual exclusion, hold-and-wait, no preemption, circular wait. Break any one: **global lock ordering** (breaks circular wait — e.g., lock accounts by ascending id in a transfer), acquire all locks at once or `tryLock` with timeout/back-off (breaks hold-and-wait/no preemption), or avoid nested locks entirely.

**4. Deadlock vs livelock vs starvation?**
Deadlock: threads blocked forever waiting on each other. Livelock: threads keep running but make no progress (both back off and retry in lock-step — add randomised back-off). Starvation: a thread never gets the resource (unfair locks, reader-preference RW locks); fix with fair locks/priority aging.

**5. `volatile` vs atomic vs lock?**
`volatile` guarantees *visibility* and ordering of a single variable's reads/writes but **not** atomic compound ops (`i++`). Atomics add atomic RMW via CAS. Locks give mutual exclusion and a happens-before edge over a multi-step critical section. Use volatile for flags (`stopRequested`), atomics for counters/refs, locks for multi-field invariants.

**6. What is CAS and the ABA problem?**
Compare-and-swap atomically sets a value only if it equals the expected one — the basis of lock-free structures. **ABA:** value changes A→B→A; CAS succeeds though state changed in between (dangerous in lock-free stacks with node reuse). Mitigation: version-stamped/tagged pointers (`AtomicStampedReference`), hazard pointers, or garbage collection that prevents address reuse.

**7. Implement a bounded producer–consumer buffer.**
One lock + two conditions (`notFull`, `notEmpty`), or two semaphores (`empty = capacity`, `full = 0`) plus a mutex. `put`: wait while full → add → signal notEmpty. `take`: wait while empty → remove → signal notFull. **Always `while`, never `if`,** around waits (spurious wakeups, multiple consumers). Prefer library `BlockingQueue`/`queue.Queue` in production.

**8. Reader–writer lock: when and what are the pitfalls?**
Many readers *or* one writer — good when reads ≫ writes and critical sections are non-trivial. Pitfalls: writer starvation (reader-preference), lock upgrade deadlocks (read→write), overhead exceeds a plain mutex for tiny sections. Alternatives: copy-on-write snapshots, `StampedLock` optimistic reads.

**9. How do you size a thread pool?**
CPU-bound: ≈ `cores` (+1). I/O-bound: `cores × (1 + wait/compute)` (Little's-law style; Brian Goetz's formula). Measure — also bound the queue, pick a rejection policy, and separate pools for slow dependencies (bulkhead). Link: [back pressure](../HLD/07-asynchronism/03-back-pressure.md).

**10. What is a reentrant lock and why does it matter?**
A thread already holding the lock can re-acquire it (hold count increments). Without it, a `synchronized` method calling another `synchronized` method of the same object would self-deadlock. Cost: must track owner/count; you must unlock as many times as you locked (use `try/finally`).

**11. Why must you wait on a condition in a loop?**
Spurious wakeups, and another thread may consume the condition between `signal` and your wake-up (Mesa-style semantics). So: `while (!predicate) cond.await();`.

**12. How do you write a thread-safe singleton?**
Best: eager static init, or the initialization-on-demand holder idiom (class-loader guarantees), or an enum singleton (Java). Double-checked locking needs a `volatile` field to prevent seeing a partially constructed object. In Python, use module-level instance or a lock around lazy init. Better still: dependency injection rather than a global.

**13. Make an LRU cache thread-safe.**
Simplest: one lock around `get`/`put` (even `get` mutates recency order!). Better throughput: lock striping/segmenting (but strict global LRU is harder), approximate LRU (sampling, CLOCK), or use a concurrent cache library (Caffeine). Mention that reads that reorder a linked list defeat read-write locks.

**14. What is lock striping / how does `ConcurrentHashMap` scale?**
Partition the map into segments/buckets each with its own lock (older Java) or use per-bucket CAS + synchronized on the bin head (Java 8+). Contention drops from one global lock to roughly 1/N. Trade-off: cross-segment operations (`size`, iteration) are weakly consistent or costlier.

**15. Print odd/even numbers alternately with two threads.**
Use a shared turn variable guarded by a lock + condition (`while turn != me: wait`), or two semaphores ping-ponging (`odd.acquire → print → even.release`). Generalises to FooBar, ZeroEvenOdd, H2O with barriers. See [concurrency problems](../LLD/05-concurrency/03-concurrency-problems.md).

**16. Dining philosophers — how do you avoid deadlock?**
Resource ordering (always pick the lower-numbered fork first), a waiter/semaphore allowing at most N−1 philosophers to try, or odd/even asymmetric pick-up. Each breaks circular wait or hold-and-wait.

**17. Why does immutability help concurrency?**
Immutable objects can be shared freely without locks (safe publication still needed). Prefer immutable value objects/messages; use copy-on-write for rarely-changing shared collections. It shrinks the set of things you must reason about.

**18. Optimistic vs pessimistic locking?**
Pessimistic: lock first, then modify (good under high contention; risks deadlocks and lower throughput). Optimistic: read a version, modify, commit only if version unchanged (CAS / `UPDATE … WHERE version=?`) and retry on failure — good when conflicts are rare. In LLD: optimistic for seat booking with low contention; pessimistic/row-lock for hot accounts.

**19. A bank `transfer(a, b, amt)` is called concurrently in both directions — what goes wrong and how do you fix it?**
Locking `a` then `b` in call order can deadlock (T1: A→B, T2: B→A). Fix: acquire locks in a canonical order (by account id), or use a single global/ledger lock, or do it as an atomic DB transaction with ordered row locks. Also make transfers idempotent (txn id) and check balance inside the lock.

**20. Futures/promises vs callbacks vs async/await?**
Futures represent a value to be available later (composable: `then`, `allOf`); callbacks are simple but nest ("callback hell") and scatter error handling; async/await gives sequential-looking code over futures/event loops. Always handle timeouts, cancellation, and exceptions explicitly.

**21. Threads vs event loop (asyncio/Node)?**
Threads give parallelism (on multiple cores, language permitting) but cost memory and need locks. An event loop multiplexes many I/O-bound tasks on one thread — no data races between tasks except at `await` points, but one CPU-bound/blocking call stalls everyone (offload to a pool).

**22. What does the Python GIL imply for LLD answers?**
In CPython only one thread executes bytecode at a time: CPU-bound threads don't speed up (use `multiprocessing`/native extensions), but I/O-bound threads do. **It does not make your code thread-safe:** compound operations like `x += 1` or check-then-act still race — you still need locks. (Newer free-threaded builds exist; check version-specific behaviour.)

**23. What is the happens-before relationship / memory visibility?**
A guarantee that writes by one thread are visible to another: unlock → lock on the same monitor, volatile write → read, thread start/join, etc. Without such an edge, the compiler/CPU may reorder or cache values, so a thread may never see another's update. This is why unsynchronised "flag" loops can spin forever.

**24. Make a token-bucket rate limiter thread-safe.**
State = (tokens, lastRefill). `allow()` must atomically refill-then-consume. Options: a lock around the method (fine for per-key limiters), a CAS loop on a packed state, or per-key buckets in a concurrent map (compute-if-absent). Use a monotonic clock, not wall-clock time. Distributed variant: Redis Lua script. See [rate limiter LLD](../LLD/06-lld-problems/18-rate-limiter.md) and [HLD](../HLD/13-case-studies/03-rate-limiter.md).

**25. How do you test concurrent code?**
Stress tests with many threads and randomised sleeps, deterministic schedulers/latches to force interleavings, run repeatedly (races are probabilistic), use tooling (ThreadSanitizer, `-race` in Go, Java's jcstress), assert invariants (sum of balances constant), and design for testability (inject clocks/executors; keep logic in single-threaded cores).

**26. What is the actor model and when would you use it?**
Each actor owns private state and processes messages sequentially from a mailbox; no shared mutable state, so no locks within an actor. Great for per-entity serialisation (an order, a chat room, an auction). Trade-offs: message latency, mailbox overflow/back-pressure, harder global invariants and debugging.

**27. CountDownLatch / CyclicBarrier / Phaser — when?**
Latch: one-shot "wait until N events happened" (start gate, wait for N workers). Barrier: N threads wait for each other at a rendezvous point and can repeat (phased computations, H2O molecule assembly). Both are signalling tools — prefer them to ad-hoc `sleep` or busy-waiting.

---

## 7. Worked answers (LLD meta)

### Q: "You're given 45 minutes and 'Design a Parking Lot'. How do you start and what do you cut?"

**Model answer:** "I'll clarify: single vs multi-level, vehicle types, pricing model, payment, entry/exit gates, concurrency. Assumptions: multi-level, motorcycle/car/truck, hourly pricing, one ticket per entry. Entities: `ParkingLot`, `Level`, `Slot` (type, status), `Vehicle`, `Ticket`, `PricingStrategy`, `PaymentProcessor`. Key decisions: Strategy for pricing and for slot-finding (nearest to entrance vs first-fit), enums for types, `Ticket` as the lifecycle object. I'll code `park()` and `unpark()` end-to-end with a demo, and *explicitly cut* payments gateways and persistence. Concurrency: `park()` must claim a slot atomically — a lock per level or CAS on slot state." See the full solution in [01-parking-lot](../LLD/06-lld-problems/01-parking-lot.md) and a narrated version in [mock scripts](08-mock-interview-scripts.md).

### Q: "Your design has an `if vehicle.type == CAR … elif TRUCK …` chain in three places. What do you do?"

**Model answer:** Replace the conditional with polymorphism or a lookup: introduce a `VehicleType` enum carrying behaviour (required slot size, rate multiplier) or `Vehicle` subclasses/strategies; centralise creation in a Factory. Result: adding `Bus` touches one place. This is Open/Closed — see [SOLID](../LLD/01-foundations/04-solid-principles.md). Caveat: if types differ only in data (not behaviour), an enum with fields beats subclasses.

### Q: "How would you make `ParkingLot.park()` thread-safe without a global lock?"

**Model answer:** Partition state: per-level (or per-slot-type) locks, and choose the slot and mark it occupied inside the same critical section (check-then-act). Option: maintain per-type free-slot queues (`ConcurrentLinkedQueue`/`queue.Queue`) so `park` is a `poll()` and `unpark` an `offer()` — atomic by construction. Mention that the invariant ("a slot is never assigned twice") is what you test with a multi-threaded stress test.

## 8. Interviewer's perspective

- **Probing:** Do you decompose cleanly? Can you justify patterns? Do you keep the design extensible *without over-engineering*? Is the code runnable and correct on the happy path and 2–3 edge cases?
- 🟢 **Green flags:** clarifies scope; enums + clean interfaces; patterns named *with motivation*; writes a demo; handles invalid transitions; discusses thread-safety and extension unprompted.
- 🔴 **Red flags:** database-first thinking; God classes; inheritance for everything; pattern name-dropping; no code; ignoring errors; shared mutable state with no locking when concurrency is mentioned.
- **Typical follow-up chain:** *"Add a new vehicle/pricing type" → "Make it thread-safe" → "Add persistence" → "How would this become a distributed service?" → "How would you test it?"*

## 9. Cheat sheet

1. **Nouns → classes, verbs → methods**, enums for fixed sets, value objects immutable.
2. **Strategy** for varying algorithms, **State** for lifecycles, **Observer** for notifications, **Factory** for creation, **Decorator** for stackable add-ons, **Command** for undo, **Composite** for trees.
3. **Open/Closed** is the interviewer's favourite follow-up: *show the smallest diff for the new requirement*.
4. **Concurrency:** identify shared state → pick lock granularity → make check-then-act atomic → avoid nested locks or order them.
5. **Money = integers/decimals**, never floats; **time = injectable clock**.
6. **Cut scope explicitly** and say what you'd add next.
7. Practise ~15 problems of different **shapes** rather than 50 of the same shape.

## 10. Further reading

- [LLD problem set](../LLD/06-lld-problems/README.md) · [Pattern × problem matrix](../LLD/07-topic-mapping/03-pattern-to-problem-matrix.md) · [Roadmap → LLD map](../LLD/07-topic-mapping/01-roadmap-to-lld-map.md)
- [awesome-low-level-design](https://github.com/ashishps1/awesome-low-level-design) · [System Design Primer — OOD section](https://github.com/donnemartin/system-design-primer#object-oriented-design)
- *Head First Design Patterns*; *Clean Code*; *Refactoring* (as recommended in the awesome-lld list).
- Concurrency practice: [AlgoMaster concurrency interview course](https://algomaster.io/learn/concurrency-interview) (problem names: FooBar, ZeroEvenOdd, H2O, thread-safe cache with TTL, blocking queue).
- Next: [Mock scripts (LLD parking-lot dialogue)](08-mock-interview-scripts.md#mock-4--lld-parking-lot-45-minutes)
