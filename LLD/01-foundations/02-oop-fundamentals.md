# OOP Fundamentals

> **Roadmap node(s):** Object-oriented design basics (LLD foundation) · **Level:** Beginner · **Read time:** ~25 min
> **Prerequisites:** [How to answer an LLD interview](01-how-to-answer-an-lld-interview.md)

## 1. TL;DR
- **Class** = blueprint; **object** = instance with its own state. **Enum** = a closed set of named constants.
- The four pillars: **Encapsulation** (hide state behind behaviour), **Abstraction** (expose *what*, hide *how*), **Inheritance** (reuse + is-a), **Polymorphism** (one interface, many behaviours).
- **Interface / abstract base class** = a contract; depend on contracts, not concrete classes.
- Prefer **small, cohesive classes**, **immutability** for value objects, and **composition over inheritance**.
- In Python: `abc.ABC`, `typing.Protocol`, `@dataclass`, `Enum`, `@property`, and `__slots__` are your main tools.

## 2. Why this matters in interviews
Every LLD round assumes fluency here; weak answers show up as procedural code in classes, `isinstance` ladders, and public mutable fields. Typical openers: *"Explain polymorphism with an example"*, *"Abstract class vs interface?"*, *"Why composition over inheritance?"*. These feed directly into [SOLID](04-solid-principles.md) and [patterns](../02-creational-patterns/README.md).

## 3. Core concepts (from first principles)

### 3.1 Classes and objects
A class bundles **state** (fields) and **behaviour** (methods). An object is one instance. Analogy: a cookie cutter (class) and cookies (objects).

### 3.2 Enums
A fixed vocabulary (`OrderStatus.PAID`). Replace magic strings/ints; enable exhaustive handling; can carry data and behaviour.

### 3.3 Encapsulation
Keep fields private (by convention `_x` in Python) and expose **operations that preserve invariants**. A `BankAccount` should offer `withdraw()`, never a writable `balance`. Benefit: you can change internals without breaking callers.

### 3.4 Abstraction
Model only what matters for the use case. An `Account` interface exposes `deposit/withdraw`, not the ledger storage format.

### 3.5 Inheritance
A subclass **is-a** specialised superclass. Gives reuse and substitutability. Dangers: tight coupling (the *fragile base class* problem), deep hierarchies. Test: *"Can a `Sub` be used wherever `Base` is expected without surprises?"* (Liskov, see [SOLID](04-solid-principles.md)).

### 3.6 Polymorphism
- **Subtype (runtime)**: same call, behaviour chosen by the object's actual class.
- **Ad-hoc (overloading)**: not native in Python (use defaults/`singledispatch`).
- **Parametric (generics)**: `list[T]`.
- **Duck typing / structural**: "if it quacks" — formalised by `Protocol`.

### 3.7 Interface vs abstract class
| | Interface (Java/C#) / `Protocol` | Abstract class |
|---|---|---|
| State | None (constants only) | Can hold fields |
| Implementation | None (Java 8+ default methods exist) | Partial implementation |
| Multiple inheritance | Yes | Usually single (Python allows MI) |
| Use for | Capability / contract (`Comparable`, `Payable`) | Shared skeleton (Template Method) |

### 3.8 Other must-knows
- **Coupling** (dependence between modules; lower is better) and **cohesion** (how related a class's duties are; higher is better).
- **Static vs instance** members; **class methods** as alternative constructors.
- **Immutability**: frozen dataclass / tuple → safe sharing, thread safety, hashability.
- **Object identity vs equality**: `is` vs `==`, `__eq__`/`__hash__` contract.
- **Access modifiers**: Java `private/protected/public`; Python uses `_` convention and `__name` mangling.

## 4. How it works

```mermaid
classDiagram
    class Shape {
        <<abstract>>
        +area() float
        +describe() str
    }
    class Circle {
        -radius: float
        +area() float
    }
    class Rectangle {
        -w: float
        -h: float
        +area() float
    }
    Shape <|-- Circle
    Shape <|-- Rectangle
```

**Dynamic dispatch.** `shape.area()` — Python looks up `area` on `type(shape)` following the **MRO** (method resolution order, C3 linearisation) at runtime. That is *the* mechanism behind polymorphism and why you can remove `if isinstance(...)` chains.

**Construction order.** `Sub.__init__` should call `super().__init__()`; a base constructor must not call overridable methods that rely on subclass state (classic bug in Java and Python alike).

## 5. Real-world examples
- **Java Collections**: `List` (interface) → `AbstractList` (abstract class, skeleton) → `ArrayList`/`LinkedList` (concrete). Callers write `List<String> xs = new ArrayList<>()`.
- **Python stdlib**: `collections.abc.Mapping` (ABC with mixin methods), `io.IOBase` hierarchy, `enum.Enum`, `dataclasses`.
- **Django**: `Model` base class with `save()` overridden per model (polymorphism); fields are descriptors (encapsulation).
- **Spring**: beans are injected by interface (`PaymentGateway`), swapped per environment.
- Interview problems that lean hardest on these basics: [Vending machine](../06-lld-problems/02-vending-machine.md), [Deck of cards](../06-lld-problems/09-deck-of-cards-blackjack.md), [Library management](../06-lld-problems/16-library-management.md).

## 6. Hands-on example
A runnable tour: enum with behaviour, encapsulation with invariants, ABC, polymorphism, `Protocol`, immutability and composition.

```python
from __future__ import annotations
import math
from abc import ABC, abstractmethod
from dataclasses import dataclass
from enum import Enum
from typing import Protocol


# --- Enum with data + behaviour -------------------------------------------
class Coin(Enum):
    PENNY = 1
    NICKEL = 5
    DIME = 10

    @property
    def cents(self) -> int:
        return self.value


# --- Encapsulation: invariants protected -----------------------------------
class InsufficientFunds(Exception):
    pass


class BankAccount:
    def __init__(self, owner: str, opening: int = 0):
        if opening < 0:
            raise ValueError("opening balance must be >= 0")
        self._owner = owner
        self._balance = opening          # private by convention

    @property
    def balance(self) -> int:             # read-only view
        return self._balance

    def deposit(self, amt: int) -> None:
        if amt <= 0:
            raise ValueError("amount must be positive")
        self._balance += amt

    def withdraw(self, amt: int) -> None:
        if amt > self._balance:
            raise InsufficientFunds(f"balance={self._balance}, asked={amt}")
        self._balance -= amt


# --- Abstraction + inheritance + polymorphism ------------------------------
class Shape(ABC):
    @abstractmethod
    def area(self) -> float: ...

    def describe(self) -> str:            # shared behaviour in the base
        return f"{type(self).__name__} area={self.area():.2f}"


class Circle(Shape):
    def __init__(self, r: float):
        self.r = r

    def area(self) -> float:
        return math.pi * self.r ** 2


class Rectangle(Shape):
    def __init__(self, w: float, h: float):
        self.w, self.h = w, h

    def area(self) -> float:
        return self.w * self.h


# --- Structural typing: Protocol (duck typing with a contract) -------------
class Notifier(Protocol):
    def send(self, to: str, msg: str) -> None: ...


class EmailNotifier:                       # no inheritance needed
    def send(self, to: str, msg: str) -> None:
        print(f"[email -> {to}] {msg}")


class SmsNotifier:
    def send(self, to: str, msg: str) -> None:
        print(f"[sms   -> {to}] {msg}")


# --- Immutability + composition --------------------------------------------
@dataclass(frozen=True)
class Money:
    amount: int
    currency: str = "INR"

    def add(self, other: Money) -> Money:
        assert self.currency == other.currency
        return Money(self.amount + other.amount, self.currency)


class AlertService:                         # HAS-A notifier (composition)
    def __init__(self, notifier: Notifier):
        self._notifier = notifier

    def low_balance(self, acct: BankAccount, to: str) -> None:
        if acct.balance < 100:
            self._notifier.send(to, f"Low balance: {acct.balance}")


if __name__ == "__main__":
    print(Coin.DIME.cents, [c.name for c in Coin])

    acct = BankAccount("asha", 150)
    acct.withdraw(100)
    try:
        acct.withdraw(500)
    except InsufficientFunds as e:
        print("blocked:", e)

    for s in (Circle(1.5), Rectangle(2, 3)):    # polymorphic call
        print(s.describe())

    print(Money(5).add(Money(7)))
    for n in (EmailNotifier(), SmsNotifier()):  # swap behaviour, same service
        AlertService(n).low_balance(acct, "asha")
```

**Takeaways from the code:** `BankAccount` never exposes a settable balance (invariant: never negative). `Shape.describe()` is written once and works for every subclass. `AlertService` depends on the `Notifier` contract, so adding `PushNotifier` requires **no** edit to it.

## 7. Trade-offs & decision guide

| Question | Prefer | Because |
|---|---|---|
| Reuse behaviour across unrelated types | Composition / mixin | Avoids brittle hierarchies |
| True *is-a* with shared state | Inheritance (abstract base) | Substitutability + less duplication |
| Pure capability contract | Protocol / interface | No shared state, multiple allowed |
| Closed set of values | Enum | Type safety, exhaustive checks |
| Value-like data (money, coordinates) | Frozen dataclass | Immutability, hashing, thread-safe |
| Entity with identity and lifecycle | Normal class | Mutable state with controlled mutators |

**Rule of thumb:** inheritance depth ≤ 2–3; if you're overriding to *disable* inherited behaviour, you picked the wrong abstraction.

## 8. Common pitfalls & anti-patterns
- ❌ **Anemic domain model**: classes are bags of getters/setters, logic lives in a `Manager`. Move behaviour next to data.
- ❌ **`isinstance`/type-code ladders** instead of polymorphism.
- ❌ **Inheritance for code reuse only** (`Stack(list)` leaks `insert`, `sort`). Wrap a list instead.
- ❌ **Public mutable fields** that break invariants.
- ❌ **Mutable default arguments** in Python (`def f(x=[])`).
- ❌ **Overriding `__eq__` without `__hash__`** (objects become unhashable or inconsistent in sets).
- ❌ **Base constructor calling overridable methods**.
- ⚠️ Python has no true `private`; `_x` is a convention, `__x` only mangles names.
- ⚠️ Overusing getters/setters in Python — use `@property` only when you need validation/derivation.

## 9. Interview question bank

| # | Question | Level | Where it shows up | What a strong answer covers |
|---|---|---|---|---|
| 1 | Explain the four pillars with an example | Beginner | Warm-up | One cohesive example, not four unrelated ones |
| 2 | Abstract class vs interface | Beginner | Any OOD | State, partial impl, multiple inheritance, when to use each |
| 3 | Encapsulation vs abstraction | Beginner | Warm-up | *How* (hide data) vs *what* (hide complexity) |
| 4 | Compile-time vs runtime polymorphism | Beginner | Java-heavy loops | Overload vs override; Python's dynamic dispatch |
| 5 | Why composition over inheritance? | Intermediate | Relationships | Coupling, fragile base class, runtime swapping |
| 6 | What is the diamond problem and how does Python solve it? | Intermediate | Python/C++ | MRO/C3 linearisation, `super()` |
| 7 | Why prefer immutable objects? | Intermediate | Concurrency | Thread-safety, hashing, reasoning |
| 8 | `__eq__` and `__hash__` contract | Intermediate | Collections | Equal ⇒ same hash; mutable keys |
| 9 | Overloading vs overriding vs overwriting | Beginner | Java | Signatures, dispatch time |
| 10 | When is an enum better than a class hierarchy? | Intermediate | Modelling | Fixed set, no per-type state; else polymorphism/State pattern |
| 11 | Shallow vs deep copy | Intermediate | [Prototype](../02-creational-patterns/05-prototype.md) | Shared references, `copy.deepcopy`, cycles |

## 10. Worked answers

### Q: Abstract class vs interface?
**Model answer.** "An interface is a pure contract — it says *what* an object can do and carries no state; a class can implement many. An abstract class is a partially built class: it may hold state and shared implementation, and subclasses fill the gaps (Template Method). I pick an interface for capabilities across unrelated types (`Comparable`, `Notifier`) and an abstract class when subclasses share a skeleton and fields (`Shape.describe()`). In Python, `typing.Protocol` gives structural interfaces; `ABC` gives nominal abstract classes."
**Follow-ups:** *Can an interface have implementation?* → Java 8+ default methods, mainly for evolution. *Why would you prefer an interface for a dependency?* → It lets tests inject fakes and removes concrete coupling.

### Q: Why composition over inheritance?
**Model answer.** "Inheritance binds a subclass to every detail of its parent at compile time; a parent change can silently break children, and you can't change behaviour at runtime. Composition holds a collaborator behind an interface — swap it, mock it, combine several. Example: `Duck` with `FlyBehavior` vs `RubberDuck extends Duck` that must override `fly()` to do nothing. I still use inheritance for true is-a with Liskov-safe substitution."
**Follow-ups:** *Counter-example where inheritance wins?* → Framework extension points / Template Method, `Exception` hierarchies. *How to refactor?* → Extract the varying part into an interface and inject it ([Strategy](../04-behavioral-patterns/03-strategy.md)).

### Q: Python's answer to the diamond problem?
**Model answer.** "Python uses C3 linearisation to compute a deterministic MRO that respects local precedence and monotonicity. `super()` follows the MRO, so each class in a diamond is initialised once if everyone cooperates by calling `super().__init__(**kwargs)`. You can inspect it via `Cls.__mro__`."
**Follow-ups:** *When does C3 fail?* → Inconsistent orderings raise `TypeError`. *Java?* → No class MI; interfaces with default methods need explicit resolution.

## 11. Interviewer's perspective
- **Probing:** do you *use* these ideas naturally in code, or just recite definitions?
- 🟢 Green flags: small cohesive classes; interfaces at boundaries; enums instead of strings; frozen value objects; validation in constructors; explains *trade-offs* of inheritance.
- 🔴 Red flags: `type == "x"` branching; public fields mutated everywhere; deep inheritance for reuse; confuses encapsulation with abstraction; can't explain `==` vs `is`.
- **Follow-up chain:** pillars → abstract vs interface → composition over inheritance → LSP violation example → how you'd refactor it.

## 12. Cheat sheet
- Encapsulation = **protect invariants**; Abstraction = **hide complexity**.
- Inheritance = **is-a** (and LSP-safe); otherwise **has-a**.
- Polymorphism removes `if type ==` ladders.
- Interface = capability contract; abstract class = shared skeleton.
- Enum for closed sets; frozen dataclass for values.
- Low coupling, high cohesion.
- `__eq__` ⇒ define `__hash__`; keys must be immutable.
- Python: `ABC`, `Protocol`, `@property`, `@dataclass`, `Enum`.

## 13. Further reading
- Python docs: [`abc`](https://docs.python.org/3/library/abc.html), [`dataclasses`](https://docs.python.org/3/library/dataclasses.html), [`enum`](https://docs.python.org/3/library/enum.html), [`typing.Protocol`](https://docs.python.org/3/library/typing.html#typing.Protocol).
- Michele Simionato, *The Python 2.3 Method Resolution Order* (C3) — [python.org/download/releases/2.3/mro](https://www.python.org/download/releases/2.3/mro/).
- Next: [Class relationships](03-class-relationships.md) · [SOLID](04-solid-principles.md)
