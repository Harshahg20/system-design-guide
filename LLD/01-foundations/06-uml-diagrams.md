# UML Diagrams for LLD Interviews (Class, Use-Case, Sequence, Activity, State)

> **Roadmap node(s):** Modelling & documentation (LLD foundation) · **Level:** Beginner · **Read time:** ~25 min
> **Prerequisites:** [Class relationships](03-class-relationships.md), [How to answer an LLD interview](01-how-to-answer-an-lld-interview.md)

## 1. TL;DR
- UML is a **communication tool**: in an interview you sketch just enough to align on structure and behaviour.
- Five diagrams cover 95% of LLD: **Class** (structure), **Use-case** (scope), **Sequence** (interaction over time), **Activity** (workflow/flow), **State** (lifecycle of one object).
- Start with **use-case → class → sequence**; add **state** if an entity has a lifecycle (order, elevator, vending machine); **activity** for branching workflows.
- Each diagram answers a different question: *what exists?* · *what do actors do?* · *who calls whom?* · *what are the steps?* · *what states can it be in?*
- All diagrams below are **Mermaid**, so they render in GitHub and Cursor and are easy to keep in the repo.

## 2. Why this matters in interviews
Interviewers want to *see* your thinking. A 60-second class diagram on a whiteboard communicates ownership, cardinality, and patterns faster than 100 lines of code. Sequence diagrams expose **who orchestrates** (a god class or a clean facade?). State diagrams are *the* tool for [Vending machine](../06-lld-problems/02-vending-machine.md), [ATM](../06-lld-problems/14-atm.md), [Elevator](../06-lld-problems/15-elevator-system.md), and [Traffic signal](../06-lld-problems/06-traffic-signal-system.md). Know the notation of arrows cold — mixing aggregation and composition is a frequent slip.

## 3. Core concepts (from first principles)

**Structural diagrams** show *static* structure (classes, packages). **Behavioural diagrams** show *dynamic* behaviour (interactions, flows, states).

| Diagram | Kind | Answers | Use in interview when… |
|---|---|---|---|
| Class | Structural | What are the classes, attributes, operations, relationships? | Always (step 3) |
| Use-case | Behavioural | Who uses the system, for what goals? | Scoping requirements (step 1) |
| Sequence | Behavioural | In what order do objects interact for a scenario? | Showing orchestration / concurrency / a tricky flow |
| Activity | Behavioural | What are the steps and decisions in a workflow? | Algorithms, business processes, parallel steps |
| State | Behavioural | How does an object's state change on events? | Entities with lifecycle; State pattern |

### Class diagram notation cheat sheet
| Notation | Meaning |
|---|---|
| `+` / `-` / `#` / `~` | public / private / protected / package |
| `<<interface>>`, `<<abstract>>`, `<<enumeration>>` | stereotypes |
| `A <\|-- B` | inheritance (B extends A) |
| `A <\|.. B` | realization (B implements A) |
| `A *-- B` | composition (filled diamond at A) |
| `A o-- B` | aggregation (hollow diamond at A) |
| `A --> B` | association (A knows B) |
| `A ..> B` | dependency (A uses B) |
| `"1" -- "0..*"` | multiplicity labels |

## 4. How it works

### 4.1 Use-case diagram (scope)
Mermaid has no native use-case type, so we model it with a flowchart: actors as stadium shapes, use-cases as ellipses, a system boundary as a subgraph. Use `include` (mandatory sub-step) and `extend` (optional) edges.

```mermaid
flowchart LR
    Driver(["Driver"])
    Attendant(["Attendant"])
    Admin(["Admin"])
    subgraph PL["Parking Lot System"]
        UC1(("Park vehicle"))
        UC2(("Unpark & pay"))
        UC3(("Issue ticket"))
        UC4(("Pay by card / cash"))
        UC5(("Add / remove spots"))
        UC6(("View occupancy"))
    end
    Driver --- UC1
    Driver --- UC2
    Attendant --- UC1
    Attendant --- UC6
    Admin --- UC5
    Admin --- UC6
    UC1 -. "include" .-> UC3
    UC2 -. "include" .-> UC4
```
*Reading it:* "Park vehicle" always includes "Issue ticket". Keep use-cases at **user-goal** level ("Park vehicle"), not UI steps ("Click button").

### 4.2 Class diagram (structure)
```mermaid
classDiagram
    class ParkingLot {
        -spots: List~Spot~
        -pricing: PricingStrategy
        +park(v: Vehicle) Ticket
        +unpark(id: str) float
    }
    class Spot {
        -id: int
        -type: VehicleType
        +isFree() bool
    }
    class Vehicle {
        <<abstract>>
        +plate: str
        +type() VehicleType
    }
    class Car
    class Bike
    class Ticket {
        +id: str
        +entryTime: datetime
    }
    class PricingStrategy {
        <<interface>>
        +fee(t: Ticket) float
    }
    class HourlyPricing
    class VehicleType {
        <<enumeration>>
        CAR
        BIKE
    }
    ParkingLot "1" *-- "1..*" Spot : owns
    ParkingLot o-- PricingStrategy : uses
    ParkingLot ..> Ticket : creates
    Ticket "1" --> "1" Spot
    Ticket "1" --> "1" Vehicle
    Vehicle <|-- Car
    Vehicle <|-- Bike
    PricingStrategy <|.. HourlyPricing
    Spot --> VehicleType
```
**How to draw it quickly (90 seconds):** 1) boxes for nouns; 2) add 2–3 key fields/methods each; 3) draw inheritance first, then composition/aggregation, then associations; 4) label multiplicities that matter; 5) circle the patterns ("Strategy here").

### 4.3 Sequence diagram (interaction over time)
Use it to show **who orchestrates** and where **locks/async** appear.

```mermaid
sequenceDiagram
    autonumber
    actor D as Driver
    participant G as EntryGate
    participant L as ParkingLot
    participant A as SpotAllocator
    participant T as TicketService
    D->>G: arrive(vehicle)
    G->>L: park(vehicle)
    activate L
    L->>A: allocate(vehicle.type)
    alt spot available
        A-->>L: spot
        L->>T: issue(vehicle, spot)
        T-->>L: ticket
        L-->>G: ticket
        G-->>D: print ticket, open barrier
    else lot full
        A-->>L: none
        L-->>G: ParkingFullError
        G-->>D: show "FULL"
    end
    deactivate L
    Note over L,A: allocate() runs inside a lock
```
Symbols: solid arrow = synchronous call; dashed = return; `alt/else` = branches; `loop`, `par` (parallel) and `opt` are also available.

### 4.4 Activity diagram (workflow)
Mermaid renders activities best as a flowchart with start/end nodes, decisions (diamonds) and optional parallel forks (annotated).

```mermaid
flowchart TD
    S((Start)) --> A["Scan ticket"]
    A --> B{"Ticket valid?"}
    B -- no --> E["Show error"] --> X((End))
    B -- yes --> C["Compute duration"]
    C --> D["Compute fee via PricingStrategy"]
    D --> F{"Fee > 0?"}
    F -- no --> H["Open barrier"]
    F -- yes --> P["Collect payment"]
    P --> G{"Payment ok?"}
    G -- no --> P2["Retry / call attendant"] --> P
    G -- yes --> R["Free the spot"]
    R --> H
    H --> X
```
Use activity diagrams for algorithms and **parallel flows** (fork/join). They are less common in LLD interviews than sequence/state diagrams.

### 4.5 State diagram (lifecycle)
Draw this when an object's *behaviour depends on its state* → candidate for the [State pattern](../04-behavioral-patterns/05-state.md).

```mermaid
stateDiagram-v2
    [*] --> Idle
    Idle --> HasMoney: insertCoin
    HasMoney --> HasMoney: insertCoin
    HasMoney --> Dispensing: selectProduct [enough money & in stock]
    HasMoney --> Idle: cancel / refund
    HasMoney --> HasMoney: selectProduct [insufficient]
    Dispensing --> Idle: itemTaken / change
    Idle --> OutOfService: fault
    OutOfService --> Idle: serviced
    OutOfService --> [*]
```
Notation: `event [guard] / action`. The state diagram doubles as your **test plan**: every transition is a test case, and every missing transition is an explicit "invalid operation".

## 5. Real-world examples
- **Class diagrams** are how [JPA/Hibernate](https://hibernate.org/) entity models and Django models are often documented.
- **Sequence diagrams** drive API contract reviews: client → gateway → service → DB, as in [HLD case studies](../../HLD/13-case-studies/README.md).
- **State diagrams** formalise protocols: TCP state machine, order lifecycle (`CREATED → PAID → SHIPPED → DELIVERED / CANCELLED`), payment status.
- **Use-case diagrams** feature in requirement docs (Rational Unified Process); in interviews they replace the verbal "actors and goals" step.
- Tools: [Mermaid](https://mermaid.js.org/), PlantUML, draw.io, Excalidraw.

## 6. Hands-on example
A state diagram is only useful if the code mirrors it. Here is the vending-machine state diagram from 4.5 turned into a **table-driven state machine** that enforces transitions and rejects invalid events.

```python
from __future__ import annotations
from enum import Enum, auto


class S(Enum):
    IDLE = auto()
    HAS_MONEY = auto()
    DISPENSING = auto()
    OUT_OF_SERVICE = auto()


class E(Enum):
    INSERT_COIN = auto()
    SELECT = auto()
    CANCEL = auto()
    ITEM_TAKEN = auto()
    FAULT = auto()
    SERVICED = auto()


class InvalidTransition(Exception):
    pass


class VendingMachine:
    PRICE = 30

    def __init__(self, stock: dict[str, int]):
        self.state = S.IDLE
        self.balance = 0
        self.stock = dict(stock)
        self.log: list[str] = []
        # (state, event) -> handler returning next state
        self._table = {
            (S.IDLE, E.INSERT_COIN): self._insert,
            (S.HAS_MONEY, E.INSERT_COIN): self._insert,
            (S.HAS_MONEY, E.SELECT): self._select,
            (S.HAS_MONEY, E.CANCEL): self._cancel,
            (S.DISPENSING, E.ITEM_TAKEN): self._taken,
            (S.IDLE, E.FAULT): lambda **k: S.OUT_OF_SERVICE,
            (S.OUT_OF_SERVICE, E.SERVICED): lambda **k: S.IDLE,
        }

    def fire(self, event: E, **kw) -> S:
        handler = self._table.get((self.state, event))
        if handler is None:
            raise InvalidTransition(f"{event.name} not allowed in {self.state.name}")
        self.state = handler(**kw)
        return self.state

    # --- actions / guards ---
    def _insert(self, coin: int = 10, **_) -> S:
        self.balance += coin
        return S.HAS_MONEY

    def _select(self, item: str = "", **_) -> S:
        if self.stock.get(item, 0) == 0:
            self.log.append(f"{item} sold out")
            return S.HAS_MONEY                                # guard failed: stay
        if self.balance < self.PRICE:
            self.log.append(f"need {self.PRICE - self.balance} more")
            return S.HAS_MONEY                                # guard failed: stay
        self.stock[item] -= 1
        self.balance -= self.PRICE
        self.log.append(f"dispensing {item}")
        return S.DISPENSING

    def _cancel(self, **_) -> S:
        self.log.append(f"refund {self.balance}")
        self.balance = 0
        return S.IDLE

    def _taken(self, **_) -> S:
        if self.balance:
            self.log.append(f"change {self.balance}")
            self.balance = 0
        return S.IDLE


if __name__ == "__main__":
    vm = VendingMachine({"chips": 1})
    vm.fire(E.INSERT_COIN, coin=10)
    vm.fire(E.SELECT, item="chips")             # insufficient -> stays
    vm.fire(E.INSERT_COIN, coin=25)
    print(vm.fire(E.SELECT, item="chips"))      # DISPENSING
    print(vm.fire(E.ITEM_TAKEN))                # IDLE (change returned)
    try:
        vm.fire(E.SELECT, item="chips")         # invalid in IDLE
    except InvalidTransition as e:
        print("rejected:", e)
    print(vm.log)
```
Production-grade variant: one class per state ([State pattern](../04-behavioral-patterns/05-state.md)); the table form is quicker to write on a whiteboard.

## 7. Trade-offs & decision guide

| Situation | Diagram to draw | Why |
|---|---|---|
| Interviewer gives vague prompt | Use-case (or bullet list) | Align on scope |
| Explaining structure/ownership | Class | Shows relationships & patterns |
| "Walk me through checkout" | Sequence | Shows orchestration & responsibilities |
| Entity has modes (Idle/Active/…) | State | Reveals invalid transitions |
| Complex branching algorithm | Activity / pseudo-code | Decision logic |
| Short on time | Class + one sequence | Highest signal per minute |

Detail level: **conceptual** (names only) in interviews; include method signatures only for key classes. Don't draw getters/setters.

## 8. Common pitfalls & anti-patterns
- ❌ Drawing **every** field/method — unreadable; show only what supports your argument.
- ❌ Confusing **aggregation** (hollow) vs **composition** (filled), or arrow directions for inheritance (arrow points to the *parent*).
- ❌ Mixing **dependency** (dashed) and **association** (solid).
- ❌ Missing **multiplicities** on one-to-many links.
- ❌ Sequence diagrams where one object (`Manager`) handles everything → reveals a God class.
- ❌ Diagram that doesn't match the code.
- ❌ Use-cases at UI-click granularity.
- ⚠️ Mermaid gotchas: generics use `~T~`, e.g. `List~Spot~`; quote labels with special characters; `<|--` etc. need classDiagram.

## 9. Interview question bank

| # | Question | Level | Where it shows up | What a strong answer covers |
|---|---|---|---|---|
| 1 | Which UML diagrams do you use for LLD and when? | Beginner | Opening | Class, sequence, state; why each |
| 2 | Draw the class diagram for X | Beginner | Every OOD round | Entities, cardinality, patterns |
| 3 | Association vs aggregation vs composition notation | Beginner | UML basics | Symbols + lifecycle meaning |
| 4 | Inheritance vs realization arrows | Beginner | UML basics | Solid vs dashed, hollow triangle |
| 5 | When do you prefer sequence over activity? | Intermediate | Behaviour modelling | Object collaboration vs control flow |
| 6 | Draw the state machine for an ATM / elevator / order | Intermediate | [ATM](../06-lld-problems/14-atm.md), [Elevator](../06-lld-problems/15-elevator-system.md) | Events, guards, actions, invalid transitions |
| 7 | Include vs extend in use-cases | Intermediate | Use-case | Mandatory vs optional behaviour |
| 8 | How do you represent an interface and its implementers? | Beginner | Class diagram | `<<interface>>` + dashed hollow arrow |
| 9 | How do you show concurrency in a sequence diagram? | Senior | Concurrency | `par` fragment, activation bars, lock notes |
| 10 | How do you keep diagrams in sync with code? | Senior | Process | Diagram-as-code (Mermaid/PlantUML), generated from code, review in PRs |

## 10. Worked answers

### Q: Draw a class diagram for an elevator system and explain your choices.
**Model answer.** "`ElevatorSystem` composes `Elevator`s and a `Dispatcher` (strategy for choosing which elevator serves a request). `Elevator` has a `Direction` enum and a state (`Idle`, `MovingUp`, `MovingDown`, `DoorsOpen`) — State pattern. `Request` is either external (floor + direction) or internal (target floor). Composition between `ElevatorSystem` and `Elevator` because they only exist within the building; the `Dispatcher` interface has `NearestCar` and `ZoneBased` implementations." I'd then show a **sequence diagram** for 'hall call → dispatcher → elevator → doors' and a **state diagram** for one elevator. Full solution: [Elevator system](../06-lld-problems/15-elevator-system.md).
**Follow-ups:** *Why Strategy for dispatch?* → Algorithms vary and are testable in isolation. *Where's concurrency?* → Request queue per elevator; dispatcher reads positions.

### Q: When do you choose a state diagram, and what does it reveal that a class diagram can't?
**Model answer.** "A class diagram shows *what exists*; a state diagram shows *what is legal when*. For an order, `ship()` is only valid from `PAID`; the class diagram can't express that. Drawing states, events, and guards makes invalid transitions explicit — each one a test case — and tells me whether to use a status enum + guard clauses (few states) or the State pattern (behaviour differs substantially per state)."
**Follow-ups:** *Hierarchical states?* → Composite states in UML, e.g. `Active { Idle, Moving }`. *Where is the code?* → Table-driven or State objects.

## 11. Interviewer's perspective
- **Probing:** do you communicate structure and flow clearly, and do your diagrams reflect real OO decisions (not decorations)?
- 🟢 Green flags: diagrams are small and purposeful; multiplicities and arrow types correct; state diagram for stateful entities; sequence diagram used to justify a facade/orchestrator; code matches the picture.
- 🔴 Red flags: 30-class mega diagram; all arrows the same; no diagram at all for a stateful problem; sequence diagram with a single all-powerful controller.
- **Typical follow-up chain:** "Draw the classes" → "Show me the flow for `park()`" → "What happens when the lot is full?" → "What states does a ticket have?"

## 12. Cheat sheet
- **Class** = nouns + relationships; **Use-case** = actors + goals; **Sequence** = who calls whom, in order; **Activity** = steps + decisions; **State** = events change states.
- Arrows: `<|--` inherits · `<|..` implements · `*--` composes · `o--` aggregates · `-->` associates · `..>` depends.
- Triangle points to the **parent**; diamond sits on the **whole**.
- State transition label: `event [guard] / action`.
- Draw order in interview: use-cases → class → sequence (→ state).
- Diagram-as-code (Mermaid) beats images for reviewability.

## 13. Further reading
- [Mermaid docs](https://mermaid.js.org/intro/) — class, sequence, state, flowchart syntax.
- Martin Fowler, [*UML Distilled*](https://martinfowler.com/books/uml.html).
- [Object Management Group UML spec](https://www.omg.org/spec/UML/).
- Next: [LLD vs HLD and API design](07-lld-vs-hld-and-api-design.md) · [State pattern](../04-behavioral-patterns/05-state.md)
