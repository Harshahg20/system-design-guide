# SOLID Principles

> **Roadmap node(s):** Design principles (LLD foundation) · **Level:** Intermediate · **Read time:** ~35 min
> **Prerequisites:** [OOP fundamentals](02-oop-fundamentals.md), [Class relationships](03-class-relationships.md)

## 1. TL;DR
- **S**RP – a class has **one reason to change** (one actor/responsibility).
- **O**CP – **open for extension, closed for modification**: add behaviour by adding code, not editing tested code.
- **L**SP – subtypes must be **substitutable** for their base types without breaking callers' expectations.
- **I**SP – many small, client-specific interfaces beat one fat interface.
- **D**IP – high-level policy depends on **abstractions**; details (DB, email, clock) are injected.
- SOLID is a *diagnostic lens*, not a law: it justifies patterns like Strategy, Factory, Decorator, Adapter.

## 2. Why this matters in interviews
Almost every LLD round ends with "is your design SOLID?" or a twist that tests OCP ("add a new payment type"). Interviewers frequently ask you to **spot and fix a violation**, or to **justify** a class split. Strong candidates tie each principle to a *concrete change scenario*, not a slogan.

## 3. Core concepts (from first principles)
SOLID (popularised by Robert C. Martin) attacks one problem: **change is expensive when code is tangled**. Each principle reduces the *blast radius* of a change.

| Principle | Symptom of violation | Typical cure |
|---|---|---|
| SRP | One class edited for unrelated reasons; huge classes | Extract class / split by actor |
| OCP | `if/elif` on type that grows with every feature | Strategy, Factory registry, polymorphism |
| LSP | Subclass throws `NotImplemented`, ignores contract, `isinstance` checks | Fix hierarchy, composition, narrower base |
| ISP | Empty / `raise NotImplementedError` methods in implementers | Split interface by role |
| DIP | `new ConcreteDb()` inside business logic; hard to test | Constructor injection of an abstraction |

## 4. How it works

```mermaid
flowchart TB
    subgraph Before["Before: high-level depends on details"]
        OS["OrderService<br/>(validates, prices, saves, emails)"] --> MySQL["MySQLRepo"]
        OS --> SMTP["SmtpMailer"]
    end
    subgraph After["After: both depend on abstractions"]
        OS2["OrderService<br/>(orchestration only)"] --> R["OrderRepository (abstraction)"]
        OS2 --> N["Notifier (abstraction)"]
        MR["MySQLRepo"] -.->|implements| R
        MemR["InMemoryRepo (tests)"] -.->|implements| R
        Mail["SmtpMailer"] -.->|implements| N
    end
```
*(Solid arrows = "depends on"; dotted = "implements". After DIP, details depend on abstractions owned by the high-level module — the dependency arrow is *inverted*.)*

Each section below shows a **violation**, then the **fix**, both runnable.

## 5. Real-world examples
- **SRP**: Django separates `models`, `views`, `forms`, `serializers`; Spring `@Service` vs `@Repository`.
- **OCP**: Python `logging` — add a `Handler` without touching `Logger`; Java `Comparator` plug-ins; Django middleware.
- **LSP**: Java's `Collections.unmodifiableList().add()` throws `UnsupportedOperationException` — a well-known LSP tension; `java.util.Stack extends Vector` is an inheritance-for-reuse mistake.
- **ISP**: Python `collections.abc` splits into `Iterable`, `Sized`, `Container`, `Mapping`… instead of one mega interface; Java `Runnable`/`Callable`.
- **DIP**: Spring dependency injection; Python `unittest.mock` works because collaborators are injectable. Used in [Parking lot](../06-lld-problems/01-parking-lot.md), [Notification system](../06-lld-problems/24-notification-system.md), [Logging framework](../06-lld-problems/05-logging-framework.md).

## 6. Hands-on example

### 6.1 SRP — Single Responsibility

**Violation.** `Invoice` computes totals, formats a PDF-ish string, and persists itself: three reasons to change (finance rules, presentation, storage).

```python
import json


class Invoice:                                   # ❌ 3 responsibilities
    def __init__(self, items):
        self.items = items                       # [(name, price, qty)]

    def total(self):                             # finance team's rule
        return sum(p * q for _, p, q in self.items)

    def render(self):                            # design team's format
        return "\n".join(f"{n} x{q} = {p*q}" for n, p, q in self.items) + f"\nTOTAL {self.total()}"

    def save(self, path):                        # DBA's storage
        with open(path, "w") as f:
            json.dump(self.items, f)


if __name__ == "__main__":
    inv = Invoice([("pen", 10, 3), ("book", 250, 1)])
    print(inv.render())
```

**Fix.** Split by actor/reason to change.

```python
import json
import tempfile, os
from dataclasses import dataclass


@dataclass(frozen=True)
class Item:
    name: str
    price: float
    qty: int


class Invoice:                                    # ✅ pure domain/data + total
    def __init__(self, items: list[Item]):
        self.items = items

    def total(self) -> float:
        return sum(i.price * i.qty for i in self.items)


class InvoiceRenderer:                            # presentation changes independently
    def render(self, inv: Invoice) -> str:
        lines = [f"{i.name} x{i.qty} = {i.price * i.qty}" for i in inv.items]
        return "\n".join(lines + [f"TOTAL {inv.total()}"])


class InvoiceRepository:                          # storage changes independently
    def save(self, inv: Invoice, path: str) -> None:
        with open(path, "w") as f:
            json.dump([i.__dict__ for i in inv.items], f)


if __name__ == "__main__":
    inv = Invoice([Item("pen", 10, 3), Item("book", 250, 1)])
    print(InvoiceRenderer().render(inv))
    p = os.path.join(tempfile.gettempdir(), "inv.json")
    InvoiceRepository().save(inv, p)
    print("saved", os.path.getsize(p), "bytes")
```

**Interview tip:** "Reason to change" = **actor**. If the CFO and the DBA can both force edits in the same class, split it. Don't over-split: a 3-method class with one actor is fine.

### 6.2 OCP — Open/Closed

**Violation.** Every new shipping method edits `ShippingCalculator`.

```python
class ShippingCalculator:                         # ❌ modified for every new carrier
    def cost(self, method: str, weight: float) -> float:
        if method == "standard":
            return 5 + 0.5 * weight
        elif method == "express":
            return 15 + 1.0 * weight
        else:
            raise ValueError(method)


if __name__ == "__main__":
    c = ShippingCalculator()
    print(c.cost("standard", 2), c.cost("express", 2))
```

**Fix.** Polymorphism (Strategy). New method = new class; the calculator is closed.

```python
from abc import ABC, abstractmethod


class ShippingStrategy(ABC):
    @abstractmethod
    def cost(self, weight: float) -> float: ...


class Standard(ShippingStrategy):
    def cost(self, weight): return 5 + 0.5 * weight


class Express(ShippingStrategy):
    def cost(self, weight): return 15 + 1.0 * weight


class Drone(ShippingStrategy):                    # added later: NO edits above
    def cost(self, weight): return 30 + 2.0 * weight


class ShippingCalculator:
    def __init__(self, strategies: dict[str, ShippingStrategy]):
        self._s = strategies                      # registry injected

    def cost(self, method: str, weight: float) -> float:
        return self._s[method].cost(weight)


if __name__ == "__main__":
    calc = ShippingCalculator({"standard": Standard(), "express": Express(), "drone": Drone()})
    print(calc.cost("standard", 2), calc.cost("express", 2), calc.cost("drone", 2))
```

See [Strategy](../04-behavioral-patterns/03-strategy.md) and [Factory Method](../02-creational-patterns/02-factory-method.md) (to build the registry).

### 6.3 LSP — Liskov Substitution

**Violation.** Classic: `Square` as a `Rectangle`. Code that sets width and height independently breaks.

```python
class Rectangle:
    def __init__(self, w, h): self._w, self._h = w, h
    def set_width(self, w): self._w = w
    def set_height(self, h): self._h = h
    def area(self): return self._w * self._h


class Square(Rectangle):                          # ❌ changes the contract
    def set_width(self, w): self._w = self._h = w
    def set_height(self, h): self._w = self._h = h


def resize_and_check(r: Rectangle) -> int:
    r.set_width(5)
    r.set_height(4)
    return r.area()                               # client expects 20


if __name__ == "__main__":
    print("Rectangle:", resize_and_check(Rectangle(1, 1)))   # 20
    print("Square   :", resize_and_check(Square(1, 1)))      # 16 -> surprise!
```

**Fix.** Don't inherit; give both a common abstraction that makes **no mutation promises**, and use immutable values.

```python
from abc import ABC, abstractmethod
from dataclasses import dataclass


class Shape(ABC):
    @abstractmethod
    def area(self) -> float: ...


@dataclass(frozen=True)
class Rectangle(Shape):
    w: float
    h: float
    def area(self): return self.w * self.h


@dataclass(frozen=True)
class Square(Shape):
    side: float
    def area(self): return self.side ** 2


def total_area(shapes: list[Shape]) -> float:     # works for ANY Shape
    return sum(s.area() for s in shapes)


if __name__ == "__main__":
    print(total_area([Rectangle(5, 4), Square(3)]))
    r = Rectangle(1, 1)
    r2 = Rectangle(5, 4)    # "resize" = new immutable value
    print(r.area(), r2.area())
```

**LSP rules of thumb** (Meyer/Liskov): subtypes may not *strengthen preconditions*, *weaken postconditions*, break *invariants*, or throw new exception types the base doesn't promise. Another classic: `Penguin(Bird)` with `fly()` that raises — split into `Bird` and `FlyingBird`.

### 6.4 ISP — Interface Segregation

**Violation.** A fat `Worker` forces robots to implement `eat()`.

```python
from abc import ABC, abstractmethod


class Worker(ABC):                                # ❌ fat interface
    @abstractmethod
    def work(self): ...
    @abstractmethod
    def eat(self): ...


class Human(Worker):
    def work(self): print("human working")
    def eat(self): print("human eating")


class Robot(Worker):
    def work(self): print("robot working")
    def eat(self): raise NotImplementedError("robots don't eat")   # smell


if __name__ == "__main__":
    for w in (Human(), Robot()):
        w.work()
        try:
            w.eat()
        except NotImplementedError as e:
            print("boom:", e)
```

**Fix.** Role interfaces; clients depend only on what they use.

```python
from typing import Protocol


class Workable(Protocol):
    def work(self) -> None: ...


class Feedable(Protocol):
    def eat(self) -> None: ...


class Human:
    def work(self): print("human working")
    def eat(self): print("human eating")


class Robot:
    def work(self): print("robot working")


def run_shift(workers: list[Workable]) -> None:
    for w in workers:
        w.work()


def lunch(eaters: list[Feedable]) -> None:
    for e in eaters:
        e.eat()


if __name__ == "__main__":
    run_shift([Human(), Robot()])
    lunch([Human()])
```

### 6.5 DIP — Dependency Inversion

**Violation.** `OrderService` constructs concrete collaborators; you can't test it without a real "SMTP".

```python
class SmtpMailer:
    def send(self, to, msg):
        print(f"SMTP -> {to}: {msg}")            # imagine a real network call


class MySqlRepo:
    def __init__(self): self.rows = []
    def save(self, order): self.rows.append(order)


class OrderService:                                # ❌ new-ing concrete classes
    def __init__(self):
        self.repo = MySqlRepo()
        self.mailer = SmtpMailer()

    def place(self, order, email):
        self.repo.save(order)
        self.mailer.send(email, f"Order {order} placed")


if __name__ == "__main__":
    OrderService().place("O-1", "a@x.com")        # can't swap, can't fake
```

**Fix.** Define abstractions in the high-level module, inject implementations (constructor injection). Tests pass fakes.

```python
from typing import Protocol


class OrderRepository(Protocol):
    def save(self, order: str) -> None: ...


class Notifier(Protocol):
    def send(self, to: str, msg: str) -> None: ...


class OrderService:                                # ✅ depends on abstractions only
    def __init__(self, repo: OrderRepository, notifier: Notifier):
        self._repo, self._notifier = repo, notifier

    def place(self, order: str, email: str) -> None:
        self._repo.save(order)
        self._notifier.send(email, f"Order {order} placed")


# Production-style implementations
class SmtpMailer:
    def send(self, to, msg): print(f"SMTP -> {to}: {msg}")


class InMemoryRepo:
    def __init__(self): self.rows: list[str] = []
    def save(self, order): self.rows.append(order)


# Test doubles
class FakeNotifier:
    def __init__(self): self.sent = []
    def send(self, to, msg): self.sent.append((to, msg))


if __name__ == "__main__":
    OrderService(InMemoryRepo(), SmtpMailer()).place("O-1", "a@x.com")

    fake, repo = FakeNotifier(), InMemoryRepo()    # unit test, no network
    OrderService(repo, fake).place("O-2", "b@x.com")
    assert repo.rows == ["O-2"] and fake.sent == [("b@x.com", "Order O-2 placed")]
    print("test passed")
```

**DIP ≠ dependency injection.** DIP is the *principle* (depend on abstractions, with the abstraction owned by the consumer); DI is a *technique* (pass collaborators in). Inversion of Control containers (Spring, Dagger) automate wiring. See [OOD & dependency injection](../02-creational-patterns/06-object-pool-and-dependency-injection.md).

## 7. Trade-offs & decision guide

| Principle | Benefit | Cost if overdone | Apply when |
|---|---|---|---|
| SRP | Small, focused, testable classes | Class explosion; indirection | Different actors/reasons to change |
| OCP | Add features safely | Premature abstraction | A *second* variant exists or is clearly coming |
| LSP | Safe polymorphism | Hard to retrofit | Any public hierarchy/interface |
| ISP | Lean contracts, easy fakes | Many tiny interfaces | Implementers stub out methods |
| DIP | Testability, swappable infra | Wiring complexity | Crossing I/O, time, randomness, 3rd-party boundaries |

**Heuristic:** apply a principle **when a change hurts**, not before. "Rule of three": abstract on the third variant.

## 8. Common pitfalls & anti-patterns
- ❌ **SRP = one method per class** (misread). It is *one reason to change*, not one function.
- ❌ **OCP via speculative interfaces** for things that never vary (YAGNI — see [other principles](05-other-design-principles.md)).
- ❌ **LSP**: subclass throws `NotImplementedError`/`UnsupportedOperation`, or tightens argument validation.
- ❌ **ISP**: "marker" god interfaces `IService` with 20 methods.
- ❌ **DIP**: interface per class mirroring the implementation (`IUserServiceImpl`) with one implementation and no boundary.
- ❌ **Service locator / global singletons** instead of injection — hidden dependencies.
- ⚠️ Treating SOLID as dogma; every principle has a cost.
- ⚠️ Violating DIP in the *domain* layer by importing frameworks (ORM annotations in entities).

## 9. Interview question bank

| # | Question | Level | Where it shows up | What a strong answer covers |
|---|---|---|---|---|
| 1 | Explain each SOLID principle with an example | Beginner | Warm-up | One consistent domain, violation + fix |
| 2 | Is this class violating SRP? How to split? | Intermediate | Code review round | Identify actors, extract classes |
| 3 | How does the Strategy pattern relate to OCP? | Intermediate | Pattern follow-up | Polymorphism replaces `if` ladders |
| 4 | Why is Square-extends-Rectangle an LSP violation? | Beginner | Classic | Behavioural contract, not syntax |
| 5 | Give an LSP violation in a real library | Senior | Deep dive | `unmodifiableList.add`, `Stack extends Vector` |
| 6 | ISP vs SRP? | Intermediate | Trap | SRP = class responsibilities; ISP = client-facing interface size |
| 7 | DIP vs dependency injection vs IoC | Intermediate | Spring/Dagger | Principle vs technique vs framework |
| 8 | How do you make a class that calls `datetime.now()` testable? | Intermediate | Testability | Inject a `Clock` |
| 9 | Can OCP ever be fully achieved? | Senior | Philosophy | No: strategic closure — pick the axes of change |
| 10 | How do you apply SOLID without over-engineering? | Senior | Judgment | YAGNI, rule of three, pain-driven |
| 11 | Design the `ParkingLot` pricing so new rules need no edits | Intermediate | [Parking lot](../06-lld-problems/01-parking-lot.md) | Strategy + DI |

## 10. Worked answers

### Q: Explain OCP and show how you would apply it to payment methods.
**Model answer.** "OCP says modules should be open to extension but closed to modification. With `if method == 'card' … elif 'upi'`, every new method edits tested code and risks regressions. I define a `PaymentMethod` interface with `pay(amount)`; `Card`, `Upi`, `Wallet` implement it; `Checkout` depends on the interface and receives the chosen implementation (via a registry or factory). Adding `BNPL` is a new class + registration. Nuance: closure is *relative* — I choose which axis to close (payment type) knowing others (new workflow steps) may still need edits."
**Follow-ups:** *Where does the `if` go?* → Into a single composition root/factory, not scattered. *Downside?* → More types; justified only when variants grow.

### Q: Why is `Square extends Rectangle` a Liskov violation?
**Model answer.** "Substitutability is about *behaviour*, not syntax. `Rectangle` promises that setting width doesn't change height. `Square` must change both, so code written against `Rectangle` (`set_width(5); set_height(4); area()==20`) breaks. A subtype may not weaken postconditions or break the base's invariants. Fix: no inheritance; make shapes immutable values under a `Shape` interface exposing only `area()`, or return new objects for 'resize'."
**Follow-ups:** *Another example?* → `Penguin.fly()` raising. *How to detect?* → Contract tests run against every subtype; `isinstance` checks in client code are a smell.

### Q: How would you make `OrderService` easy to unit test?
**Model answer.** "Apply DIP: `OrderService` depends on `OrderRepository` and `Notifier` abstractions injected through the constructor, plus a `Clock`/`IdGenerator` if it needs time or IDs. In tests I pass an in-memory repo and a fake notifier that records calls, then assert on state — no network or DB. The wiring happens once at the composition root (`main`) or a DI container."
**Follow-ups:** *Mocks vs fakes?* → Prefer fakes for state, mocks for interaction verification. *Too many constructor args?* → SRP smell — the class does too much; split or introduce a facade.

## 11. Interviewer's perspective
- **Probing:** can you connect principles to *concrete code changes*, and do you know the cost of over-applying them?
- 🟢 Green flags: names the actor/axis of change; shows the diff needed to add a feature; uses DI for I/O/time; cites LSP as *behavioural* contract; pushes back on needless abstraction.
- 🔴 Red flags: recites acronyms with no code; "interface for everything"; `isinstance` in clients; singletons everywhere; can't explain ISP vs SRP.
- **Typical follow-up chain:** "Is this SOLID?" → "Add a new type" (OCP) → "How do you test it?" (DIP) → "Which principle did you bend and why?"

## 12. Cheat sheet
- **SRP** – one actor, one reason to change.
- **OCP** – new behaviour = new class; no edits to stable code.
- **LSP** – subtype honours the base *contract* (pre/post-conditions, invariants).
- **ISP** – clients shouldn't depend on methods they don't use.
- **DIP** – depend on abstractions; inject details; abstraction owned by the consumer.
- Smells: giant `if/elif`, `NotImplementedError`, `isinstance`, `new` inside business logic.
- Patterns map: OCP→Strategy/Factory/Decorator; DIP→DI/Factory/Adapter; ISP→role interfaces.

## 13. Further reading
- Robert C. Martin, *Clean Architecture* and the article [*Principles of OOD*](http://butunclebob.com/ArticleS.UncleBob.PrinciplesOfOod).
- Barbara Liskov & Jeannette Wing, *A Behavioral Notion of Subtyping* (1994).
- [Python `collections.abc`](https://docs.python.org/3/library/collections.abc.html) as an ISP case study.
- Next: [Other design principles](05-other-design-principles.md) · [Strategy](../04-behavioral-patterns/03-strategy.md) · [Decorator](../03-structural-patterns/04-decorator.md)
