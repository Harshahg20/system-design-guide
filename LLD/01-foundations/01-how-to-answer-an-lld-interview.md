# How to Answer an LLD / OOD Interview

> **Roadmap node(s):** Low-level design process (maps to *How to approach System Design?*) · **Level:** Beginner · **Read time:** ~25 min
> **Prerequisites:** [OOP fundamentals](02-oop-fundamentals.md), [Class relationships](03-class-relationships.md)

## 1. TL;DR
- An LLD round is a **45-minute structured conversation** that ends in *working, extensible code* — not a UML poster and not a pattern-name-dropping contest.
- Use a fixed framework: **Requirements → Entities → Relationships → Patterns → Code → Extensibility → Concurrency**.
- Spend ~25% of the time *before* writing code. Candidates who start coding at minute 3 almost always redesign at minute 30.
- Patterns are a **response to a pain** (a new requirement that would force `if/else` edits), never a decoration.
- Always finish with a **runnable demo** and a short "what if the requirement changes" discussion.
- The interviewer grades *communication and judgment* at least as much as syntax.

## 2. Why this matters in interviews
LLD (a.k.a. OOD, machine-coding, "design a parking lot") is a standard round at product companies. Frequently reported at: Amazon, Microsoft, Uber, Flipkart, Atlassian, Google (as "design a class structure"). Likely at: most mid/senior loops for backend roles.

The prompt is deliberately under-specified ("Design a parking lot"). Interviewers watch **how you resolve ambiguity**, how you **decompose**, whether your classes have a **single reason to change**, and whether you can **evolve** the design when they add a requirement mid-way. See the full problem set in [LLD problems](../06-lld-problems/README.md).

## 3. Core concepts (from first principles)

**Analogy.** Designing a class model is like drawing the floor plan of a building *and* deciding where future walls can move. Requirements are the client brief; entities are rooms; relationships are doors; patterns are standard structural solutions (load-bearing walls vs. partition walls) so you can renovate without demolition.

Key vocabulary:
- **Entity / domain object** – a noun in the problem (`Vehicle`, `ParkingSpot`).
- **Behavior / service** – a verb that doesn't belong to one entity (`FeeCalculator`, `SpotAllocator`).
- **Extension point** – the place you *predict* will vary (pricing rules, allocation strategy).
- **Seam** – an interface boundary where you can swap an implementation (also what makes code testable).

### The 7-step framework

| Step | Minutes (of 45) | Output |
|---|---|---|
| 1. Clarify requirements | 5 | Written functional list, out-of-scope list, assumptions |
| 2. Identify entities & actors | 4 | Noun list → candidate classes, enums |
| 3. Relationships & class diagram | 6 | Rough diagram: has-a / is-a / uses |
| 4. Choose patterns (only where pain exists) | 3 | 1–3 patterns with justification |
| 5. Write code (core flow first) | 18 | Compilable classes + demo `main` |
| 6. Extensibility discussion | 5 | 2–3 "what if" walk-throughs |
| 7. Concurrency & edge cases | 4 | Locks, atomicity, failure handling |

## 4. How it works

```mermaid
flowchart LR
    A["1. Requirements<br/>clarify + scope"] --> B["2. Entities<br/>nouns, enums, actors"]
    B --> C["3. Relationships<br/>has-a / is-a / uses"]
    C --> D["4. Patterns<br/>only for real pain"]
    D --> E["5. Code<br/>core flow, demo"]
    E --> F["6. Extensibility<br/>what-if changes"]
    F --> G["7. Concurrency<br/>locks, atomicity"]
    G -.->|"feedback"| B
```

### Step 1 – Requirements
Ask in four buckets: **who** (actors), **what** (core use cases), **how much** (scale — a single process? thousands of users?), **boundaries** (payments? UI? persistence?). State assumptions aloud and *write them down*. Typical questions: "Is it single-process or distributed?", "Do we need persistence?", "Which operations must be atomic?", "What are the failure cases?".

### Step 2 – Entities
Underline nouns in your requirements: *Vehicle, Spot, Ticket, Gate, Payment*. Classify:
- Real-world things → classes.
- Fixed sets of values → **enums** (`VehicleType`).
- Rules/algorithms → **strategy-like classes** (pricing, allocation).
- A coordinating class → **facade/manager** (`ParkingLot`).

### Step 3 – Relationships
Decide for each pair: association, aggregation, composition, inheritance, or dependency ([details](03-class-relationships.md)). Default to **composition over inheritance**. Sketch a `classDiagram` ([UML guide](06-uml-diagrams.md)).

### Step 4 – Patterns
Say the *pain first*: "Pricing will change per vehicle type and time of day, so I'll make it a **Strategy**." Pattern catalogue: [creational](../02-creational-patterns/README.md), [structural](../03-structural-patterns/README.md), [behavioral](../04-behavioral-patterns/README.md).

### Step 5 – Code
Order: enums & value objects → entities → interfaces → implementations → orchestrator → demo. Write the **happy path end-to-end first**, then add error handling. Keep methods short; name things after the domain.

### Step 6 – Extensibility
Interviewers add a twist: "now add EV charging spots". Show which file changes — ideally *one new class, zero edits* (Open/Closed, see [SOLID](04-solid-principles.md)).

### Step 7 – Concurrency
Identify **shared mutable state** (the spot inventory), the **critical section** (check-then-allocate), and the **lock granularity**. See [concurrency fundamentals](../05-concurrency/01-concurrency-fundamentals.md).

## 5. Real-world examples
- **Java's `java.util.logging`/Log4j** — `Logger` (facade), `Handler` (strategy), `Formatter` (strategy), `Level` (enum). Exactly what you'd design in [Logging framework](../06-lld-problems/05-logging-framework.md).
- **Python `logging` stdlib** — same decomposition: `Logger`, `Handler`, `Formatter`, `Filter` (chain of responsibility-ish).
- **Django ORM** — `Model` (entity), `QuerySet` (fluent builder), `Manager` (factory/facade), `Backend` (bridge to DBs).
- The **elevator controller** in real buildings uses a state machine + scheduling strategy — see [Elevator system](../06-lld-problems/15-elevator-system.md).

## 6. Hands-on example — narrated mini interview: "Design a Parking Lot (tiny)"

**Interviewer:** "Design a parking lot."

**You (Step 1):** "Clarifying: single lot, multiple floors? *Assume one lot, many spots.* Vehicle types — car, bike? *Assume CAR and BIKE.* Operations: park a vehicle → issue ticket; unpark → compute fee. Pricing: hourly, car costs more than bike. Payment/UI/persistence out of scope. Single process but multi-threaded entry gates. OK?"

**You (Step 2):** "Entities: `Vehicle`, `VehicleType` (enum), `Spot`, `Ticket`, `ParkingLot`; behaviour: `PricingStrategy`."

**You (Step 3–4):** "`ParkingLot` *composes* spots. Pricing varies → **Strategy**. I'll skip Factory/Observer — no pain yet."

**You (Step 5):** write code:

```python
from __future__ import annotations
import threading
import time
import uuid
from abc import ABC, abstractmethod
from dataclasses import dataclass, field
from enum import Enum


class VehicleType(Enum):
    CAR = "car"
    BIKE = "bike"


@dataclass(frozen=True)
class Vehicle:
    plate: str
    type: VehicleType


@dataclass
class Spot:
    id: int
    type: VehicleType
    vehicle: Vehicle | None = None

    @property
    def free(self) -> bool:
        return self.vehicle is None


@dataclass
class Ticket:
    spot: Spot
    vehicle: Vehicle
    entry_ts: float = field(default_factory=time.time)
    id: str = field(default_factory=lambda: uuid.uuid4().hex[:6])


class PricingStrategy(ABC):
    @abstractmethod
    def fee(self, vehicle: Vehicle, seconds: float) -> float: ...


class HourlyPricing(PricingStrategy):
    RATES = {VehicleType.CAR: 20.0, VehicleType.BIKE: 5.0}

    def fee(self, vehicle: Vehicle, seconds: float) -> float:
        hours = max(1, -(-int(seconds) // 3600))  # ceil, min 1 hour
        return hours * self.RATES[vehicle.type]


class ParkingFullError(Exception):
    pass


class ParkingLot:
    def __init__(self, spots: list[Spot], pricing: PricingStrategy):
        self._spots = spots
        self._pricing = pricing
        self._lock = threading.Lock()          # guards check-then-allocate
        self._active: dict[str, Ticket] = {}

    def park(self, v: Vehicle) -> Ticket:
        with self._lock:
            spot = next((s for s in self._spots if s.free and s.type == v.type), None)
            if spot is None:
                raise ParkingFullError(f"No free {v.type.value} spot")
            spot.vehicle = v
            t = Ticket(spot, v)
            self._active[t.id] = t
            return t

    def unpark(self, ticket_id: str, now: float | None = None) -> float:
        with self._lock:
            t = self._active.pop(ticket_id)
            t.spot.vehicle = None
        return self._pricing.fee(t.vehicle, (now or time.time()) - t.entry_ts)


if __name__ == "__main__":
    lot = ParkingLot([Spot(1, VehicleType.CAR), Spot(2, VehicleType.BIKE)], HourlyPricing())
    t = lot.park(Vehicle("KA01", VehicleType.CAR))
    print("ticket", t.id, "spot", t.spot.id)
    try:
        lot.park(Vehicle("KA02", VehicleType.CAR))
    except ParkingFullError as e:
        print("expected:", e)
    print("fee:", lot.unpark(t.id, now=t.entry_ts + 2.5 * 3600))
```

**You (Step 6):** "EV spots? Add `VehicleType.EV` and a rate entry — no change to `ParkingLot`. Different pricing (weekend)? New `PricingStrategy` — zero edits to `ParkingLot`. Nearest-to-entrance allocation? I'd extract an `AllocationStrategy` next."

**You (Step 7):** "`park` is check-then-act on shared spots so it's inside one lock. At scale I'd shard locks per floor/type or use a free-list queue per type to make allocation O(1)."

Full version: [Parking lot](../06-lld-problems/01-parking-lot.md).

## 7. Trade-offs & decision guide

| Decision | Option A | Option B | Pick A when… |
|---|---|---|---|
| Depth vs breadth | Few classes, fully coded | Many classes, stubs | Interview is 45 min — always A |
| Patterns | Use only what's needed | Show off many | Always "needed only" |
| Inheritance vs composition | Deep hierarchy | Composition + interfaces | Prefer composition unless true *is-a* |
| Concurrency | Coarse global lock | Fine-grained / lock-free | Coarse first; refine if asked |
| Persistence | In-memory dict | Repository interface | In-memory + repository seam if time |

## 8. Common pitfalls & anti-patterns
- ❌ **Silent coding**: not narrating decisions. The interviewer can't grade what they can't hear.
- ❌ **God class** (`ParkingLotManager` with 600 lines doing pricing, allocation, payment).
- ❌ **Pattern soup**: Singleton + Factory + Observer + Visitor for a 5-class problem.
- ❌ **Skipping requirements** and designing a different problem than asked.
- ❌ **Stringly typed**: `if type == "car"` all over instead of enums/polymorphism.
- ❌ **No demo/test**: code you never ran.
- ❌ **Over-engineering for scale** (Kafka in an LLD) — LLD is about structure; mention scale only as an extension.
- ⚠️ Ignoring failure paths (full lot, invalid ticket, double unpark).

## 9. Interview question bank

| # | Question | Level | Where it shows up | What a strong answer covers |
|---|---|---|---|---|
| 1 | Walk me through how you approach an LLD problem | Beginner | Opening of any round | The 7 steps with timings |
| 2 | How do you pick classes from requirements? | Beginner | Entity step | Noun/verb analysis, enums, services |
| 3 | When do you use inheritance vs composition? | Intermediate | Relationships | Is-a test, LSP, flexibility |
| 4 | How do you decide which pattern to use? | Intermediate | Pattern step | Pain-first, extension points |
| 5 | How would you add a new requirement without modifying existing code? | Intermediate | Extensibility | OCP, strategy/factory registries |
| 6 | Where does concurrency matter in your design? | Intermediate | Final 5 min | Shared state, critical section, lock granularity |
| 7 | How do you make the design testable? | Intermediate | Follow-up | DI, interfaces, injectable clock |
| 8 | Your design has a God class; how do you split it? | Senior | Review | SRP, extract class/strategy |
| 9 | What would change if this were distributed? | Senior | Bridging to HLD | Persistence, idempotency, distributed locks; see [LLD vs HLD](07-lld-vs-hld-and-api-design.md) |
| 10 | How do you handle ambiguity if the interviewer won't answer? | Beginner | Requirements | State assumption, proceed, flag it |

## 10. Worked answers

### Q: "Walk me through how you approach an LLD problem."
**Model answer.** "I follow seven steps. First I clarify requirements in five minutes — actors, core use cases, scale, and what's out of scope — and I write them down. Next I list entities from the nouns and mark enums and services. Then I decide relationships, defaulting to composition, and sketch a class diagram. I choose patterns only where I can name a pain — say, pricing varying by vehicle means Strategy. Then I code the happy path end-to-end with a demo, followed by extensibility scenarios and finally concurrency: what's shared, what's the critical section, what lock granularity."
**Follow-ups:** *"What if requirements are vague?"* → State explicit assumptions and confirm. *"What do you cut if time is short?"* → Persistence, UI, exotic edge cases; never the core flow.

### Q: "How do you know when to introduce a pattern?"
**Model answer.** "Predict what *varies* — the volatile axis — and isolate it behind an interface. If I see an `if/elif` on a type that will grow, that's Strategy/Factory. If I need to notify many parties, Observer. If object lifecycle/state drives behaviour, State. I avoid patterns where there's only one implementation and no foreseeable second; I'd rather mention it as an extension."
**Follow-ups:** *"Isn't that over-engineering?"* → Only when there's a real second variant or the interviewer hints at one. *"Name a pattern you would not use here."* → Singleton for `ParkingLot` — hurts testing.

### Q: "Make this thread-safe."
**Model answer.** "Identify invariants: a spot is held by at most one vehicle. The check-then-act in `park` is a race, so I put it in a critical section. Start with one lock per lot; then partition by spot type so cars and bikes don't contend; then maybe a per-type free-list for O(1) allocation. I also keep fee calculation outside the lock since it's pure."
**Follow-ups:** *"Deadlock risks?"* → Only if acquiring multiple locks; impose a global order. *"Distributed?"* → DB row lock / compare-and-set; see [HLD locking](../../HLD/12-distributed-systems-advanced/05-distributed-locking-and-id-generation.md).

## 11. Interviewer's perspective — grading rubric

| Dimension | Weight | 🟢 Green flags | 🔴 Red flags |
|---|---|---|---|
| Requirements & communication | 20% | Asks scoped questions, states assumptions, narrates | Starts coding immediately; silent |
| Decomposition / OO modelling | 25% | Clear responsibilities, sensible enums/interfaces, SRP | God class, procedural code in classes |
| Pattern judgment | 15% | Pain-first, minimal, correct | Pattern soup, wrong pattern |
| Code quality & correctness | 20% | Runs, readable, handles errors | Doesn't compile/run, magic strings |
| Extensibility | 10% | Absorbs twist with one new class | Needs edits across the codebase |
| Concurrency & edge cases | 10% | Names races + lock scope | "Just add synchronized everywhere" |

**Typical follow-up chain:** *"Add a new vehicle type"* → *"Change pricing to surge"* → *"Two gates enter simultaneously"* → *"Make it persist/distributed"*.

**Level calibration:** *Junior* — correct classes, working happy path. *Mid* — adds patterns correctly, handles edge cases. *Senior* — anticipates extension points, discusses trade-offs, concurrency and testability unprompted. *Staff* — bridges to system boundaries (APIs, persistence, scale) without losing the LLD focus.

## 12. Cheat sheet
- **R-E-R-P-C-E-C**: Requirements, Entities, Relationships, Patterns, Code, Extensibility, Concurrency.
- Nouns → classes/enums; verbs → methods/services; *varying rules* → strategies.
- 5 min requirements, 18 min code, 5 min extensibility, 4 min concurrency.
- Composition by default; inheritance only for true *is-a*.
- Pattern = **pain + name + justification**.
- Always: demo `main`, error path, one thread-safety remark.
- If stuck: simplify, state assumption, move on.

## 13. Further reading
- [Awesome Low Level Design](https://github.com/ashishps1/awesome-low-level-design) — problem and pattern lists.
- *Head First Design Patterns* (Freeman & Robson) and *Design Patterns* (Gamma et al., "GoF").
- [Refactoring.Guru — design patterns](https://refactoring.guru/design-patterns)
- Next: [OOP fundamentals](02-oop-fundamentals.md) · Module index: [README](README.md)
