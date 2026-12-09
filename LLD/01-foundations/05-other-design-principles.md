# Other Design Principles: DRY, KISS, YAGNI, Law of Demeter, Tell-Don't-Ask, GRASP & More

> **Roadmap node(s):** Design principles (LLD foundation) · **Level:** Intermediate · **Read time:** ~25 min
> **Prerequisites:** [SOLID principles](04-solid-principles.md), [Class relationships](03-class-relationships.md)

## 1. TL;DR
- **DRY** – one authoritative place for each piece of *knowledge* (not each line of text).
- **KISS** – the simplest design that meets today's requirements.
- **YAGNI** – don't build for hypothetical futures; extension points only where change is likely and cheap.
- **Law of Demeter** – talk to friends, not strangers (`a.b().c().d()` is a smell).
- **Tell, Don't Ask** – tell objects what to do instead of pulling their data and deciding for them.
- **Composition over inheritance**, **Separation of Concerns**, **High cohesion / low coupling**, and **GRASP** (Information Expert, Creator, Controller, …) are the heuristics for *where behaviour goes*.

## 2. Why this matters in interviews
SOLID gets the headlines, but interviewers rate *day-to-day taste* using these. Typical reactions: *"Why did you put `calculateFee` in `Ticket` instead of `ParkingLot`?"* (Information Expert) · *"This chain `order.getCustomer().getAddress().getCity()` — thoughts?"* (Demeter) · *"You added three extension points; do we need them?"* (YAGNI). They also help you resolve the tension between SOLID (abstract more) and KISS/YAGNI (abstract less).

## 3. Core concepts (from first principles)

| Principle | One-liner | Violation smell | Remedy |
|---|---|---|---|
| **DRY** | Single source of truth for knowledge | Copy-paste, parallel `if` chains | Extract function/class/constant/config |
| **KISS** | Simplest thing that works | Clever metaprogramming, deep hierarchies | Straight-line code, fewer classes |
| **YAGNI** | Build when needed, not "just in case" | Unused hooks, config flags, generic frameworks | Delete; add on the 2nd/3rd use |
| **Law of Demeter (LoD)** | A method calls only: itself, its params, its fields, objects it creates | Train-wreck chains | Add delegating method / pass what's needed |
| **Tell, Don't Ask** | Push behaviour into the object that owns data | `if obj.get_x() > 0: obj.set_y(...)` | Move logic into `obj` |
| **Composition over inheritance** | Reuse via has-a | Deep hierarchies, `super()` surprises | Extract collaborator + inject |
| **Separation of Concerns (SoC)** | Different concerns in different modules | Controller with SQL and HTML | Layering: UI / domain / data |
| **High cohesion** | A class's members belong together | `Utils` / `Manager` dumping grounds | Split by responsibility |
| **Low coupling** | Few, narrow dependencies | Changing one class breaks many | Interfaces, events |
| **Principle of Least Astonishment** | Behave how callers expect | Surprising side effects, misleading names | Rename, restructure |
| **Fail fast** | Detect invalid state immediately | Silent `None`s, swallowed exceptions | Validate in constructors, raise early |
| **Encapsulate what varies** | Isolate the volatile part | `if/else` on type everywhere | Strategy/Factory/State |

### GRASP (Larman) — "who should do this?"
| Pattern | Question it answers | Example |
|---|---|---|
| **Information Expert** | Who has the data? Give them the behaviour | `Order.total()` not `OrderCalculator.total(order)` |
| **Creator** | Who creates X? The class that aggregates/contains/closely uses X | `Order` creates `OrderLine` |
| **Controller** | First non-UI object receiving a system event | `ParkingLot.park()` / use-case handler |
| **Low Coupling / High Cohesion** | Evaluative guides for every decision | — |
| **Polymorphism** | Variation by type → polymorphic ops | Replace `switch(type)` |
| **Pure Fabrication** | Invent a class that isn't in the domain when it keeps cohesion | `OrderRepository`, `PricingEngine` |
| **Indirection** | Add a mediator to decouple | Adapter, Facade, Mediator |
| **Protected Variations** | Wrap unstable points with stable interfaces | Strategy, DIP |

## 4. How it works

```mermaid
flowchart LR
    Req["New requirement"] --> Q1{"Does it change<br/>knowledge in 2+ places?"}
    Q1 -- yes --> DRY["DRY: centralise"]
    Q1 -- no --> Q2{"Is variation<br/>real today?"}
    Q2 -- no --> YAGNI["YAGNI/KISS: keep simple"]
    Q2 -- yes --> Q3{"Who owns the data?"}
    Q3 --> IE["Information Expert:<br/>put behaviour there"]
    IE --> Q4{"Caller reaching<br/>through objects?"}
    Q4 -- yes --> LoD["Demeter / Tell-Don't-Ask:<br/>add method on owner"]
    Q4 -- no --> Done["Ship it"]
```

### DRY — but not *too* DRY
DRY is about **knowledge**, not text. Two functions that *look* similar but change for different reasons should stay separate (accidental duplication). Merging them couples unrelated features. Wait for the **rule of three** before extracting.

### Law of Demeter in practice
```
# Violation (train wreck)
city = order.customer.address.city
# Fix: Tell, Don't Ask / delegate
city = order.shipping_city()          # Order hides how it finds it
```
LoD is a *guideline for coupling*, not a ban on dots: fluent builders, collection streams, and immutable data chains are fine.

## 5. Real-world examples
- **DRY**: Django's `settings`, DRY templates/forms generated from models; Rails' "Don't Repeat Yourself" is a literal framework tenet.
- **KISS/YAGNI**: Unix tools; Python's *"Simple is better than complex"* (`import this`); XP (Extreme Programming) origin of YAGNI.
- **Tell Don't Ask**: Rich domain objects in DDD aggregates (`Account.withdraw`) vs anemic models.
- **LoD**: Java `Optional` chains vs null-check pyramids; SDK facades that hide nested config objects.
- **GRASP Information Expert**: `Board.is_winner()` in [Tic-tac-toe](../06-lld-problems/03-tic-tac-toe.md); `Cart.total()` in [Shopping cart](../06-lld-problems/29-online-shopping-cart.md).
- **Separation of concerns**: MVC / hexagonal (ports & adapters) architecture, [Facade](../03-structural-patterns/05-facade.md) boundaries.

## 6. Hands-on example
One runnable file showing *before → after* for DRY, Demeter/Tell-Don't-Ask, Information Expert, fail-fast, and YAGNI.

```python
from __future__ import annotations
from dataclasses import dataclass, field


# ======== Tell, Don't Ask + Law of Demeter + Information Expert ==============
@dataclass
class Address:
    city: str
    pincode: str


@dataclass
class Customer:
    name: str
    address: Address


@dataclass
class OrderLine:
    sku: str
    price: float
    qty: int

    def subtotal(self) -> float:                 # Expert: line knows its own math
        return self.price * self.qty


@dataclass
class OrderBad:
    customer: Customer
    lines: list[OrderLine] = field(default_factory=list)
    status: str = "NEW"


def ship_bad(order: OrderBad) -> str:
    # ❌ Asks for data and decides on behalf of the order; reaches through 3 objects
    if order.status == "NEW" and len(order.lines) > 0:
        order.status = "SHIPPED"
        return f"Shipping to {order.customer.address.city}"
    return "cannot ship"


class Order:
    def __init__(self, customer: Customer):
        self._customer = customer
        self._lines: list[OrderLine] = []
        self._status = "NEW"

    def add(self, sku: str, price: float, qty: int) -> None:
        if qty <= 0 or price < 0:                # fail fast
            raise ValueError("qty must be > 0 and price >= 0")
        self._lines.append(OrderLine(sku, price, qty))

    def total(self) -> float:                    # Information Expert
        return sum(l.subtotal() for l in self._lines)

    def shipping_city(self) -> str:              # Demeter: hide the chain
        return self._customer.address.city

    def ship(self) -> str:                       # Tell: order protects its own rules
        if self._status != "NEW" or not self._lines:
            raise RuntimeError("order cannot be shipped")
        self._status = "SHIPPED"
        return f"Shipping to {self.shipping_city()}"


# ======== DRY: one source of truth for a business rule ===========================
class Pricing:
    GST = 0.18                                   # defined ONCE

    @classmethod
    def with_tax(cls, amount: float) -> float:
        return round(amount * (1 + cls.GST), 2)


# ======== YAGNI / KISS: simple function beats a speculative framework =============
def format_receipt(order: Order) -> str:
    # No ReceiptFormatterFactory<ReceiptStrategy<...>> until a 2nd format exists
    return f"Total (incl. tax): {Pricing.with_tax(order.total())}"


if __name__ == "__main__":
    cust = Customer("Asha", Address("Bengaluru", "560001"))

    ob = OrderBad(cust, [OrderLine("pen", 10, 3)])
    print("bad :", ship_bad(ob))

    o = Order(cust)
    o.add("pen", 10, 3)
    o.add("book", 250, 1)
    print("good:", o.ship())
    print(format_receipt(o))
    try:
        o.ship()                                  # second ship refused by the object itself
    except RuntimeError as e:
        print("guarded:", e)
    try:
        o.add("x", 1, 0)
    except ValueError as e:
        print("fail-fast:", e)
```

**Reading the code:** `ship_bad` leaks business rules into callers (every caller must remember the status check) and reaches `order.customer.address.city`. `Order.ship()` owns the rule (Tell, Don't Ask), `Order.total()` is where the data lives (Information Expert), `shipping_city()` hides structure (Demeter), and `Pricing.GST` is the single source of truth (DRY).

## 7. Trade-offs & decision guide

| Tension | Lean toward | When |
|---|---|---|
| DRY vs duplication | Duplicate | Code is similar *by accident*, evolves independently |
| DRY vs coupling | Extract | Same rule (tax, validation) must change together |
| SOLID/OCP vs YAGNI | YAGNI first | Only one variant, no hint of more |
| LoD vs boilerplate | Break LoD | Pure data structures / fluent APIs (no behaviour) |
| Tell-Don't-Ask vs DTOs | DTOs fine | At boundaries (API, persistence) where data is *meant* to be read |
| Rich domain vs anemic | Rich | Behaviour with invariants; anemic OK for simple CRUD |
| Inheritance vs composition | Composition | Unless true is-a + LSP |

**Decision rule:** *Prefer the design you can explain in one breath and change in one place.*

## 8. Common pitfalls & anti-patterns
- ❌ **Premature abstraction** ("wrong abstraction is worse than duplication" — Sandi Metz).
- ❌ **Over-DRY**: a `process(flag1, flag2, flag3)` function merging unrelated flows.
- ❌ **Speculative generality**: unused parameters, "plugin systems" with one plugin.
- ❌ **Feature envy**: method uses another class's data more than its own — move it (violates Information Expert).
- ❌ **Anemic domain model + God `Service`**.
- ❌ **Train wrecks** that couple callers to internals.
- ❌ **Primitive obsession**: `str` for email/currency/id; use value objects.
- ⚠️ LoD applied dogmatically leads to a wrapper method per field — fine for behaviour, wasteful for data.
- ⚠️ Silent failure (returning `None`/`-1` on invalid input) — prefer exceptions or `Result` types.

## 9. Interview question bank

| # | Question | Level | Where it shows up | What a strong answer covers |
|---|---|---|---|---|
| 1 | DRY vs WET; when is duplication OK? | Beginner | Principles round | Knowledge vs text; rule of three |
| 2 | Explain KISS and YAGNI; how do they interact with OCP? | Intermediate | Pattern justification | Pain-driven abstraction |
| 3 | What's the Law of Demeter? Refactor `a.b.c.d` | Beginner | Code review | Delegating method; coupling reduction |
| 4 | Tell, Don't Ask — example? | Intermediate | Domain modelling | Behaviour with data; invariants |
| 5 | Where should `calculateFee()` live? | Intermediate | [Parking lot](../06-lld-problems/01-parking-lot.md) | Information Expert / strategy |
| 6 | What is feature envy? | Intermediate | Smells | Move method |
| 7 | Anemic vs rich domain model | Senior | DDD discussions | Trade-offs, where logic belongs |
| 8 | What is primitive obsession? | Beginner | Smells | Value objects, validation in one place |
| 9 | Cohesion vs coupling — how do you measure/spot them? | Intermediate | Design review | Reasons to change, import graph, test difficulty |
| 10 | Separation of concerns vs SRP? | Intermediate | Trap | SoC = architecture-level; SRP = class-level |
| 11 | Explain GRASP Creator with an example | Senior | OOA/OOD theory | Aggregates/contains → creates |

## 10. Worked answers

### Q: Where should `calculateFee()` live in a parking system?
**Model answer.** "Information Expert says put it where the data is: the `Ticket` knows entry time and vehicle type, so a `Ticket.duration()` belongs there. But the *rate rules* vary (hourly, flat, weekend surge) — that's a volatile axis, so I use Protected Variations: a `PricingStrategy` interface injected into `ParkingLot` (or `PaymentService`). `ParkingLot.unpark()` asks the ticket for duration and the strategy for the fee. That keeps `Ticket` a simple entity and lets pricing change without editing it."
**Follow-ups:** *Why not inside Ticket?* → Pricing changes for different reasons than ticket data (SRP). *Why not static util?* → Not injectable/testable.

### Q: Show me Tell, Don't Ask.
**Model answer.** "Instead of `if account.get_balance() >= amt: account.set_balance(account.get_balance() - amt)` at every call site (race-prone and rule-duplicating), I call `account.withdraw(amt)`. The account enforces its invariant once, can add overdraft logic later, and callers can't bypass it. It also makes thread-safety feasible because the check-and-update is one method I can lock."
**Follow-ups:** *Isn't asking sometimes needed?* → Yes for queries/reports/DTOs; the rule targets decisions about the object's own state. *Relationship to encapsulation?* → It's its practical enforcement.

### Q: When would you *not* follow DRY?
**Model answer.** "When two blocks look the same but represent different concepts that will diverge — e.g. `validate_user_input` and `validate_admin_input` which share three lines today. Merging them couples teams and adds flags. I wait for the third occurrence, confirm they change together, then extract. The cost of a wrong abstraction exceeds the cost of duplication."
**Follow-ups:** *How do you know they change together?* → Same business rule/owner; one bug fix would apply to both. *Example of must-DRY?* → Tax rate, ID format, permission check.

## 11. Interviewer's perspective
- **Probing:** engineering *judgment* — can you resist both spaghetti and over-engineering?
- 🟢 Green flags: names the principle *and* the cost; keeps the first version small; moves methods to data owners; value objects for domain primitives; says "I'd add that if a second case appears".
- 🔴 Red flags: three abstraction layers for a 5-class problem; `Utils`/`Helper` classes; callers manipulating internals; dogmatic quoting of principles; contradicting themselves (YAGNI claim, then 5 factories).
- **Follow-up chain:** "Why this class?" → "Who else changes with it?" → "Is that abstraction needed now?" → "What's the cheapest change if we're wrong?"

## 12. Cheat sheet
- **DRY** = one place per *rule*; **rule of three** before abstracting.
- **KISS/YAGNI** = today's requirements; mention extension, don't build it.
- **LoD** = one dot where practical; hide structure behind methods.
- **Tell, Don't Ask** = behaviour next to data; invariants in one place.
- **Information Expert** = who has the data does the work.
- **Creator** = whoever contains/aggregates creates.
- **High cohesion, low coupling** — the meta-principle.
- **Fail fast**: validate at construction; raise, don't return `None`.
- **Wrong abstraction > duplication in cost.**

## 13. Further reading
- Hunt & Thomas, *The Pragmatic Programmer* (DRY, orthogonality).
- Craig Larman, *Applying UML and Patterns* (GRASP).
- Sandi Metz, [*The Wrong Abstraction*](https://sandimetz.com/blog/2016/1/20/the-wrong-abstraction).
- Karl Lieberherr, *Law of Demeter* — [Wikipedia overview](https://en.wikipedia.org/wiki/Law_of_Demeter).
- Next: [UML diagrams](06-uml-diagrams.md) · [SOLID](04-solid-principles.md)
