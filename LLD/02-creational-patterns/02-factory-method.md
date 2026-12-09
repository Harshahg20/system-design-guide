# Factory Method Pattern (and Simple Factory)

> **Category:** Creational · **Level:** Beginner → Intermediate · **Read time:** ~15 min
> **Prerequisites:** [OOP fundamentals](../01-foundations/02-oop-fundamentals.md), [SOLID (OCP & DIP)](../01-foundations/04-solid-principles.md)

## Intent
Define an interface for creating an object, but let **subclasses (or a registry) decide which class to instantiate**. Callers depend on the product *interface*, never on concrete classes.

*Terminology:* **Simple Factory** (a function/class with a `create(type)` switch) is an idiom, not a GoF pattern. **Factory Method** (GoF) is a method in a base class that subclasses override to produce the product. Interviews use "factory" loosely — know all three: Simple Factory, Factory Method, [Abstract Factory](03-abstract-factory.md).

## Problem it solves
Client code that does `if kind == "email": EmailNotifier() elif ...` couples every caller to every concrete class. Adding a channel means editing many places (violates OCP).

**Before** — creation logic scattered through the business code:

```python
class EmailNotifier:
    def send(self, to, msg): print(f"EMAIL to {to}: {msg}")

class SmsNotifier:
    def send(self, to, msg): print(f"SMS to {to}: {msg}")


def notify_order_shipped(channel: str, to: str):
    # ❌ creation + selection logic embedded; repeated in every feature
    if channel == "email":
        n = EmailNotifier()
    elif channel == "sms":
        n = SmsNotifier()
    else:
        raise ValueError(channel)
    n.send(to, "Your order shipped")


def notify_password_reset(channel: str, to: str):
    if channel == "email":                    # ❌ duplicated ladder
        n = EmailNotifier()
    elif channel == "sms":
        n = SmsNotifier()
    else:
        raise ValueError(channel)
    n.send(to, "Reset your password")


if __name__ == "__main__":
    notify_order_shipped("email", "a@x.com")
    notify_password_reset("sms", "+9199")
    # Adding PushNotifier => edit BOTH functions (and every future one)
```

**Pain:** shotgun surgery on every new product type, callers know concrete classes, hard to mock.

## Structure

```mermaid
classDiagram
    class Product {
        <<interface>>
        +operation()
    }
    class ConcreteProductA
    class ConcreteProductB
    class Creator {
        <<abstract>>
        +factory_method() Product
        +some_operation()
    }
    class ConcreteCreatorA {
        +factory_method() Product
    }
    class ConcreteCreatorB {
        +factory_method() Product
    }
    Product <|.. ConcreteProductA
    Product <|.. ConcreteProductB
    Creator <|-- ConcreteCreatorA
    Creator <|-- ConcreteCreatorB
    Creator ..> Product : uses
    ConcreteCreatorA ..> ConcreteProductA : creates
    ConcreteCreatorB ..> ConcreteProductB : creates
```

`Creator.some_operation()` holds the **algorithm** and calls `factory_method()` — the subclass supplies the variable step (a Template Method flavour: see [Template Method](../04-behavioral-patterns/06-template-method.md)).

## Implementation
Three flavours in one runnable file: **Simple Factory with registry** (idiomatic, OCP-friendly in Python), **classic Factory Method** (subclass decides), and **parameterised class-method factories**.

```python
from __future__ import annotations
from abc import ABC, abstractmethod
from typing import Callable


# ---------- Product hierarchy -------------------------------------------------
class Notifier(ABC):
    @abstractmethod
    def send(self, to: str, msg: str) -> None: ...


class EmailNotifier(Notifier):
    def send(self, to, msg): print(f"EMAIL -> {to}: {msg}")


class SmsNotifier(Notifier):
    def send(self, to, msg): print(f"SMS   -> {to}: {msg}")


class PushNotifier(Notifier):                         # added later, no edits above
    def send(self, to, msg): print(f"PUSH  -> {to}: {msg}")


# ---------- 1) Simple Factory with a self-registering registry ----------------
class NotifierFactory:
    _registry: dict[str, Callable[[], Notifier]] = {}

    @classmethod
    def register(cls, key: str, ctor: Callable[[], Notifier]) -> None:
        cls._registry[key] = ctor

    @classmethod
    def create(cls, key: str) -> Notifier:
        try:
            return cls._registry[key]()
        except KeyError:
            raise ValueError(f"unknown notifier '{key}'; known={sorted(cls._registry)}")


NotifierFactory.register("email", EmailNotifier)
NotifierFactory.register("sms", SmsNotifier)
NotifierFactory.register("push", PushNotifier)        # OCP: extend by registration


# ---------- 2) Classic Factory Method (GoF) -----------------------------------
class Document(ABC):
    @abstractmethod
    def render(self) -> str: ...


class PdfDocument(Document):
    def render(self): return "<pdf bytes>"


class HtmlDocument(Document):
    def render(self): return "<html>...</html>"


class Exporter(ABC):                                  # Creator
    @abstractmethod
    def create_document(self) -> Document:            # the factory method
        ...

    def export(self, name: str) -> str:               # algorithm uses the product
        doc = self.create_document()
        return f"{name}.{type(doc).__name__.lower()} => {doc.render()}"


class PdfExporter(Exporter):
    def create_document(self) -> Document: return PdfDocument()


class HtmlExporter(Exporter):
    def create_document(self) -> Document: return HtmlDocument()


# ---------- 3) Alternative constructors via classmethod -----------------------
class Money:
    def __init__(self, cents: int):
        self.cents = cents

    @classmethod
    def from_rupees(cls, rupees: float) -> "Money":
        return cls(round(rupees * 100))

    @classmethod
    def zero(cls) -> "Money":
        return cls(0)

    def __repr__(self): return f"Money({self.cents}c)"


# ---------- Business code now free of concrete classes ------------------------
def notify_order_shipped(channel: str, to: str) -> None:
    NotifierFactory.create(channel).send(to, "Your order shipped")


if __name__ == "__main__":
    notify_order_shipped("email", "a@x.com")
    notify_order_shipped("push", "device-42")
    try:
        NotifierFactory.create("pigeon")
    except ValueError as e:
        print("error:", e)

    for exporter in (PdfExporter(), HtmlExporter()):
        print(exporter.export("report"))

    print(Money.from_rupees(12.5), Money.zero())
```

## Real-world usage
- **Python stdlib:** `dict.fromkeys`, `int.from_bytes`, `datetime.fromtimestamp`, `Path.cwd()` (alternative-constructor class methods); `logging.getLogger(name)`; `codecs.lookup(encoding)`; `socket.socket()`/`open()` choosing concrete I/O class from mode (`io.open` → `TextIOWrapper`, `BufferedReader`...).
- **Java:** `Calendar.getInstance()`, `NumberFormat.getInstance()`, `List.of(...)`, `Executors.newFixedThreadPool(n)`, `DriverManager.getConnection(url)` (selects driver), `Collection.iterator()` (each collection's factory method returns its own `Iterator`).
- **Django:** `get_user_model()`, `models.Manager.create()`, storage/backends selected by settings string via `import_string`; DRF serializer `get_serializer_class()` hooks.
- **Spring:** `BeanFactory` / `FactoryBean`, `@Bean` methods.
- **Interview problems:** [Notification system](../06-lld-problems/24-notification-system.md) (channel factory), [Logging framework](../06-lld-problems/05-logging-framework.md) (appender/formatter factory), [Vending machine](../06-lld-problems/02-vending-machine.md) (state objects), [Chess game](../06-lld-problems/25-chess-game.md) (piece factory), [Deck of cards](../06-lld-problems/09-deck-of-cards-blackjack.md), [Parking lot](../06-lld-problems/01-parking-lot.md) (vehicle/spot/pricing creation), [Ride sharing](../06-lld-problems/27-ride-sharing.md) (ride matching strategy selection), [Online shopping cart](../06-lld-problems/29-online-shopping-cart.md) (payment-method factory).

## Pros / cons

| ✅ Pros | ❌ Cons |
|---|---|
| Removes `new ConcreteClass()` from clients (DIP) | More classes/indirection for tiny problems |
| One place to add a new product (OCP, esp. with registry) | Subclass-per-product (classic form) can explode hierarchy |
| Central place for construction logic: validation, caching, pooling | Registry = global mutable state; typos become runtime errors |
| Easier testing (swap factory) | Hides which concrete type you got (debugging) |

## Pattern vs look-alike patterns

| Pattern | What it creates | Key difference |
|---|---|---|
| **Simple Factory** | One product family via a `switch`/registry in a single place | Not GoF; no subclassing; fine for most interviews |
| **Factory Method** | One product, **subclass chooses** | Inheritance-based; creation is a *step* in a bigger algorithm |
| **[Abstract Factory](03-abstract-factory.md)** | **Families** of related products | Interface with multiple factory methods; guarantees compatible sets (e.g., `MacButton + MacCheckbox`) |
| **[Builder](04-builder.md)** | One complex object step-by-step | Focus on *how* to assemble; Factory focuses on *which type* |
| **[Prototype](05-prototype.md)** | A copy of an existing instance | Creation by cloning, no class selection |
| **[Strategy](../04-behavioral-patterns/03-strategy.md)** | Not creational | Factories often *produce* strategies; Strategy is the thing selected |
| **Singleton** | Single instance | Factory can return a shared instance but doesn't restrict count |

**Rule of thumb:** *Factory Method* → "which **one** class?" · *Abstract Factory* → "which **family** of classes?"

## Thread-safety notes
- Factories that **only construct** and hold no state are inherently thread-safe.
- A **registry** (`dict`) mutated at runtime needs a lock or copy-on-write; best practice is **register at import/startup** and treat as read-only afterwards.
- If the factory **caches instances** (flyweight-style) or returns a singleton, the cache needs synchronisation: use `dict.setdefault`, a lock, or `functools.lru_cache`.
- Returned products should be either immutable or documented as not shared.
- Beware **import-order** bugs with self-registering plugins (registration must happen before `create`).

## Interview Q&A

**1. What problem does Factory Method solve?**
It decouples *what* a client needs (an interface) from *which* class satisfies it, centralising creation so new products don't force changes to client code (OCP, DIP).

**2. Simple Factory vs Factory Method?**
Simple Factory = one function/class with conditional logic creating products; to add a type you edit it (or use a registry). Factory Method = a base-class method overridden by subclasses, so each subclass decides; the base algorithm is reused.

**3. Factory Method vs Abstract Factory?**
Factory Method creates **one** product via inheritance; Abstract Factory exposes **several** creation methods to build **families** that must be used together, usually via composition (the client holds a factory object).

**4. How do you keep a factory open for extension?**
Use a registry/plugin map or entry points instead of an `if/elif`; new products register themselves. In Java, reflection/ServiceLoader; in Python, decorators or entry points.

**5. When is a factory overkill?**
When there's one implementation and no foreseeable second, or creation is trivial (`Point(x, y)`). Use plain constructors; refactor later (rule of three).

**6. How does a factory help testing?**
Inject a factory (or a factory function) into the class under test; tests supply one that returns fakes. Avoids constructing real network clients inside business logic.

**7. Can a factory return an existing object instead of a new one?**
Yes — pooling, caching, singleton or flyweight behaviour are common (`Integer.valueOf`, `logging.getLogger`). Callers must not assume uniqueness.

**8. Where would you use it in a parking-lot design?**
`VehicleFactory.create(type, plate)`, `SpotFactory` for floors, and `PricingStrategyFactory` that picks `Hourly`/`Flat` from config. Each keeps `ParkingLot` free of concrete classes.

**9. How would you implement a factory in a statically typed language without reflection?**
`switch` on an enum inside the factory (centralised), or a `Map<Key, Supplier<Product>>` registry initialised at startup.

**10. What are Python-specific idioms for factories?**
Classes are first-class objects, so a factory can be `dict[str, type]`; `@classmethod` alternative constructors; `functools.partial`; `__init_subclass__` for auto-registration.

## Common mistakes
- ❌ Factory that is just a giant `if/elif` that everyone edits (defeats OCP).
- ❌ Returning different, incompatible types (no common interface).
- ❌ Passing raw strings from user input without validation/error messages.
- ❌ Making the factory a global singleton hiding dependencies; inject it instead.
- ❌ Using factories for objects with one implementation ("`UserFactory` for `User`").
- ❌ Confusing *Factory Method* with *Abstract Factory* in an interview.
- ❌ Factory also doing business logic (violates SRP).

## Cheat sheet
- **One-liner:** "Ask a factory for a `Product`; never `new` a concrete class in client code."
- **Variants:** Simple Factory (switch/registry) · Factory Method (subclass decides) · Abstract Factory (families).
- **OCP trick:** registry map + register at startup.
- **Python:** `@classmethod` alt constructors, class-as-value registry.
- **Use when:** type chosen at runtime / from config / user input; creation logic repeated.
- **Skip when:** single implementation, trivial construction.
- **Related:** [Abstract Factory](03-abstract-factory.md) · [Builder](04-builder.md) · [Prototype](05-prototype.md) · [Strategy](../04-behavioral-patterns/03-strategy.md) · [Singleton](01-singleton.md)
