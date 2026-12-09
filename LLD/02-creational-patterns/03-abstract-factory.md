# Abstract Factory Pattern

> **Category:** Creational · **Level:** Intermediate · **Read time:** ~15 min
> **Prerequisites:** [Factory Method](02-factory-method.md), [SOLID (OCP, DIP)](../01-foundations/04-solid-principles.md)

## Intent
Provide an interface for creating **families of related or dependent objects** without specifying their concrete classes — and guarantee that products from one family are used together.

## Problem it solves
Your UI toolkit must run on Light and Dark themes (or Windows/macOS, or MySQL/Postgres drivers: connection + command + reader). Each theme has its own `Button` **and** `Checkbox`. If client code instantiates concrete widgets individually, a mismatched pair (`DarkButton` + `LightCheckbox`) is easy to create, and switching the theme means editing every creation site.

**Before** — the client picks concrete classes for each product, and families can be mixed by mistake:

```python
class LightButton:
    def render(self): return "[ light button ]"

class DarkButton:
    def render(self): return "[ DARK button ]"

class LightCheckbox:
    def render(self): return "( ) light checkbox"

class DarkCheckbox:
    def render(self): return "(x) DARK checkbox"


def build_settings_page(theme: str):
    # ❌ theme checks repeated for every widget; easy to mix families
    button = LightButton() if theme == "light" else DarkButton()
    checkbox = LightCheckbox() if theme == "light" else DarkCheckbox()
    return [button.render(), checkbox.render()]


if __name__ == "__main__":
    print(build_settings_page("dark"))
    # Typo-prone, and a developer can still do this:
    print([DarkButton().render(), LightCheckbox().render()])   # inconsistent UI
    # Adding a "HighContrast" theme => edit every page builder
```

**Pain:** scattered theme conditionals, no guarantee of consistency, adding a family touches all client code.

## Structure

```mermaid
classDiagram
    class GUIFactory {
        <<interface>>
        +create_button() Button
        +create_checkbox() Checkbox
    }
    class LightFactory
    class DarkFactory
    class Button {
        <<interface>>
        +render() str
    }
    class Checkbox {
        <<interface>>
        +render() str
    }
    class LightButton
    class DarkButton
    class LightCheckbox
    class DarkCheckbox
    class Client {
        -factory: GUIFactory
        +build_page()
    }
    GUIFactory <|.. LightFactory
    GUIFactory <|.. DarkFactory
    Button <|.. LightButton
    Button <|.. DarkButton
    Checkbox <|.. LightCheckbox
    Checkbox <|.. DarkCheckbox
    LightFactory ..> LightButton
    LightFactory ..> LightCheckbox
    DarkFactory ..> DarkButton
    DarkFactory ..> DarkCheckbox
    Client --> GUIFactory
    Client ..> Button
    Client ..> Checkbox
```

Participants: **AbstractFactory** (one `create_*` per product type), **ConcreteFactory** (one per family), **AbstractProduct** interfaces, **ConcreteProducts**, **Client** (depends only on abstractions).

## Implementation
Two examples in one runnable file: the UI-theme family, and a **database driver family** (connection + query builder) showing how a single config switch swaps an entire vendor stack.

```python
from __future__ import annotations
from abc import ABC, abstractmethod


# =========================== Example 1: UI themes ============================
class Button(ABC):
    @abstractmethod
    def render(self) -> str: ...


class Checkbox(ABC):
    @abstractmethod
    def render(self) -> str: ...


class GUIFactory(ABC):
    @abstractmethod
    def create_button(self) -> Button: ...

    @abstractmethod
    def create_checkbox(self) -> Checkbox: ...


class LightButton(Button):
    def render(self): return "[ light button ]"

class LightCheckbox(Checkbox):
    def render(self): return "( ) light checkbox"

class DarkButton(Button):
    def render(self): return "[ DARK button ]"

class DarkCheckbox(Checkbox):
    def render(self): return "(x) DARK checkbox"


class LightFactory(GUIFactory):
    def create_button(self): return LightButton()
    def create_checkbox(self): return LightCheckbox()


class DarkFactory(GUIFactory):
    def create_button(self): return DarkButton()
    def create_checkbox(self): return DarkCheckbox()


def build_settings_page(factory: GUIFactory) -> list[str]:   # client: abstractions only
    return [factory.create_button().render(), factory.create_checkbox().render()]


# ====================== Example 2: database driver family ====================
class Connection(ABC):
    @abstractmethod
    def execute(self, sql: str) -> str: ...


class QueryBuilder(ABC):
    @abstractmethod
    def select(self, table: str, limit: int) -> str: ...


class DbFactory(ABC):
    @abstractmethod
    def connect(self, dsn: str) -> Connection: ...

    @abstractmethod
    def query_builder(self) -> QueryBuilder: ...


class PgConnection(Connection):
    def __init__(self, dsn): self.dsn = dsn
    def execute(self, sql): return f"[pg:{self.dsn}] ran: {sql}"

class PgQueryBuilder(QueryBuilder):
    def select(self, table, limit): return f"SELECT * FROM {table} LIMIT {limit}"

class MsSqlConnection(Connection):
    def __init__(self, dsn): self.dsn = dsn
    def execute(self, sql): return f"[mssql:{self.dsn}] ran: {sql}"

class MsSqlQueryBuilder(QueryBuilder):
    def select(self, table, limit): return f"SELECT TOP {limit} * FROM {table}"


class PgFactory(DbFactory):
    def connect(self, dsn): return PgConnection(dsn)
    def query_builder(self): return PgQueryBuilder()


class MsSqlFactory(DbFactory):
    def connect(self, dsn): return MsSqlConnection(dsn)
    def query_builder(self): return MsSqlQueryBuilder()


FACTORIES = {"postgres": PgFactory, "mssql": MsSqlFactory}      # one switch, one place


def make_db_factory(vendor: str) -> DbFactory:
    return FACTORIES[vendor]()


class Repository:                                                # vendor-agnostic client
    def __init__(self, db: DbFactory, dsn: str):
        self.conn = db.connect(dsn)
        self.qb = db.query_builder()

    def top(self, table: str, n: int) -> str:
        return self.conn.execute(self.qb.select(table, n))


if __name__ == "__main__":
    for f in (LightFactory(), DarkFactory()):
        print(build_settings_page(f))

    for vendor in ("postgres", "mssql"):
        repo = Repository(make_db_factory(vendor), "db1")
        print(repo.top("users", 5))
```

**Adding a family:** `HighContrastFactory` + its products → zero changes to `build_settings_page`. **Adding a product type** (e.g., `Slider`): add a method to `GUIFactory` and to *every* concrete factory — the pattern's known weak spot.

## Real-world usage
- **Java:** `javax.xml.parsers.DocumentBuilderFactory` / `TransformerFactory`, `java.sql.Connection` (creates `Statement`, `PreparedStatement` — one vendor family), AWT `Toolkit`, JDBC `DriverManager`.
- **Python stdlib / ecosystem:** `sqlite3.connect()` + cursor (DB-API 2 gives the family contract: connection/cursor/exceptions), SQLAlchemy **dialects** (type compiler + DDL compiler + identifier preparer per DB), `matplotlib` backends, Django **database backends** (`DatabaseWrapper`, `SchemaEditor`, `Introspection`, `Operations` per vendor) and **template engines**.
- **Cross-platform GUI/OS toolkits:** Qt/Swing look-and-feel, `tkinter.ttk` themes.
- **Cloud SDK abstraction:** `AwsFactory` → `S3Storage + SqsQueue + SnsNotifier`; `GcpFactory` → `GcsStorage + PubSubQueue + ...`. Any multi-cloud portability layer.
- **Interview problems:** [Online shopping cart](../06-lld-problems/29-online-shopping-cart.md) (region-specific tax/shipping/payment families), [Chess game](../06-lld-problems/25-chess-game.md) (variant rule sets), [Notification system](../06-lld-problems/24-notification-system.md) (channel + formatter + provider per region), [Food delivery](../06-lld-problems/28-food-delivery.md), [Music streaming](../06-lld-problems/31-music-streaming.md) (platform-specific player/codec families), [Logging framework](../06-lld-problems/05-logging-framework.md) (appender + formatter sets for dev vs prod).

## Pros / cons

| ✅ Pros | ❌ Cons |
|---|---|
| **Consistency**: products from one factory are guaranteed compatible | Adding a new product *type* means changing the interface and all factories |
| Isolates concrete classes; client uses abstractions (DIP) | Many classes/interfaces (N families × M products) |
| Swap a whole family via one config/injection point (OCP for families) | Overkill when there is only one family |
| Single-responsibility: creation code in one place | Hard to see which concrete type is used while debugging |

## Pattern vs look-alike patterns

| Pattern | Difference |
|---|---|
| **[Factory Method](02-factory-method.md)** | One product, decided by subclass; Abstract Factory is a *set* of factory methods, often implemented *with* Factory Methods |
| **Simple Factory** | One class with `create(kind)` switch; no families guarantee |
| **[Builder](04-builder.md)** | Constructs one complex object step-by-step; Abstract Factory returns products immediately |
| **[Prototype](05-prototype.md)** | A concrete factory can be implemented by cloning prototype instances (config-driven families) |
| **[Bridge](../03-structural-patterns/02-bridge.md)** | Bridge separates abstraction from implementation hierarchies; Abstract Factory can *create* the right implementor for a Bridge |
| **[Facade](../03-structural-patterns/05-facade.md)** | Facade simplifies use of subsystems; Abstract Factory can hide *how* subsystem objects are created |
| **[Singleton](01-singleton.md)** | Concrete factories are frequently singletons (or DI singletons) |

## Thread-safety notes
- Factories are usually **stateless** → trivially thread-safe; create once at startup and share.
- If concrete factories **cache** shared products (e.g., one connection pool per factory) guard the cache with a lock/`setdefault`, or lean on a [pool](06-object-pool-and-dependency-injection.md).
- Selecting the factory from config **at startup** avoids runtime switching; if you hot-swap factories (feature flag), publish the new factory reference atomically (immutable reference assignment) and let in-flight requests finish with the old one.
- Products created per thread/request should not share mutable state unless documented.

## Interview Q&A

**1. What is Abstract Factory and when do you use it?**
When the system must work with multiple *families* of related objects and ensure a family is used consistently — themes, OS widgets, DB vendors, cloud providers — and the concrete family is chosen once (config/environment).

**2. Abstract Factory vs Factory Method?**
Factory Method: one creation method, polymorphic via subclassing, product type varies. Abstract Factory: an object with several creation methods that together produce a coherent family; typically composition (inject the factory).

**3. What's the main drawback?**
Adding a new product type requires modifying the abstract factory and all concrete factories. Mitigate with generic `create(kind)`, or define products per sub-factory, or accept it since families change less than usage.

**4. How does it support OCP?**
Adding a new *family* = new factory + new products; client code is unchanged. Adding a new product *type* is the axis it doesn't close.

**5. Show where it fits in an e-commerce system.**
A `RegionFactory` (India/EU/US) producing `TaxCalculator`, `ShippingProvider`, and `PaymentGateway`. Each region's set is consistent (GST + Delhivery + UPI vs VAT + DHL + SEPA). The checkout flow takes a `RegionFactory` and never mentions concrete classes.

**6. How would you choose the concrete factory?**
At composition root from config/env/feature flag/tenant. Don't sprinkle `if os == 'mac'` through the client; one place builds the factory.

**7. How is it different from dependency injection?**
DI supplies collaborators from outside; Abstract Factory is a *design* for creating related collaborators. A DI container can *be* the abstract factory, or inject one into classes needing to create objects at runtime.

**8. Can you combine with Singleton?**
Yes — concrete factories are stateless and commonly single-instance. Prefer DI singleton scope over static `getInstance()`.

**9. How would you implement it without class explosion in Python?**
Use factories as dataclasses of constructors: `Theme(button=DarkButton, checkbox=DarkCheckbox)`; the "factory" is a plain object holding callables.

**10. Product compatibility enforcement—how is it guaranteed?**
Only the concrete factory instantiates products, and the client only gets them through that factory; there's no public way to mix them, other than bypassing the abstraction.

## Common mistakes
- ❌ Using it when only one family exists ("future-proofing").
- ❌ Leaking concrete types into the client (`isinstance(button, DarkButton)`).
- ❌ Factories that mix families (`DarkFactory` returning a `LightCheckbox`).
- ❌ Making the abstract factory huge (10+ product types) — split by sub-domain.
- ❌ Confusing it with Factory Method or Builder in explanation.
- ❌ Selecting the family at *every* call instead of once at startup.

## Cheat sheet
- **Intent:** create **families** of related products without naming concrete classes.
- **Participants:** AbstractFactory, ConcreteFactory, AbstractProduct(s), Client.
- **Closes:** new families (OCP). **Doesn't close:** new product types.
- **Choose family:** once, at composition root.
- **Examples:** UI themes, DB vendor stacks, cloud providers, regional tax/shipping/payment sets.
- **Python tip:** a factory can be a plain object/dataclass of constructor callables.
- **Related:** [Factory Method](02-factory-method.md) · [Builder](04-builder.md) · [Bridge](../03-structural-patterns/02-bridge.md) · [Facade](../03-structural-patterns/05-facade.md) · [Singleton](01-singleton.md)
