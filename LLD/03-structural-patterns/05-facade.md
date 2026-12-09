# Facade Pattern

> **Category:** Structural · **Level:** Beginner · **Read time:** ~12 min
> **Prerequisites:** [Class relationships](../01-foundations/03-class-relationships.md), [Other design principles (Law of Demeter, SoC)](../01-foundations/05-other-design-principles.md), [Adapter](01-adapter.md)

## Intent
Provide a **unified, simplified interface to a set of interfaces in a subsystem**, making the subsystem easier to use and reducing coupling between clients and its many internal classes.

## Problem it solves
Completing one business action ("place an order", "play a movie", "start the car") requires calling many classes in the right order with the right data. Every client re-implements that choreography, learns all subsystem classes, and breaks when internals change.

**Before** — every client orchestrates five subsystems itself:

```python
class Inventory:
    def reserve(self, sku, qty): print(f"inventory: reserved {qty} x {sku}"); return True
    def release(self, sku, qty): print(f"inventory: released {qty} x {sku}")

class Payment:
    def charge(self, user, amount): print(f"payment: charged {user} {amount}"); return "txn-1"
    def refund(self, txn): print(f"payment: refunded {txn}")

class Shipping:
    def schedule(self, user, sku): print(f"shipping: scheduled {sku} for {user}"); return "trk-9"

class Notifications:
    def email(self, user, msg): print(f"email -> {user}: {msg}")

class Fraud:
    def check(self, user, amount): print("fraud: ok"); return True


def web_controller(user, sku, qty, price):
    # ❌ the client must know order, error handling and compensation for all subsystems
    inv, pay, ship, note, fraud = Inventory(), Payment(), Shipping(), Notifications(), Fraud()
    if not fraud.check(user, price * qty):
        return "rejected"
    if not inv.reserve(sku, qty):
        return "out of stock"
    txn = pay.charge(user, price * qty)
    if not txn:
        inv.release(sku, qty)
        return "payment failed"
    track = ship.schedule(user, sku)
    note.email(user, f"Order shipped {track}")
    return "ok"


def mobile_controller(user, sku, qty, price):
    ...  # ❌ same 20 lines copy-pasted, slightly different => drift


if __name__ == "__main__":
    print(web_controller("asha", "pen", 2, 10))
```

**Pain:** duplicated orchestration, high coupling to subsystem classes (Law of Demeter), inconsistent error handling across clients.

## Structure

```mermaid
classDiagram
    class Client
    class OrderFacade {
        +place_order(user, sku, qty, price) str
    }
    class Inventory
    class Payment
    class Shipping
    class Notifications
    class Fraud
    Client --> OrderFacade
    OrderFacade --> Inventory
    OrderFacade --> Payment
    OrderFacade --> Shipping
    OrderFacade --> Notifications
    OrderFacade --> Fraud
```

The facade **knows** the subsystem; the subsystem does **not** know the facade. Clients may still reach subsystem classes directly for advanced use ("optional facade"). You can have several facades for different client needs, and facades can be layered.

## Implementation
`OrderFacade` hides the choreography *and* compensation (a mini-saga), dependencies are injected so it is testable; plus a second tiny example (`HomeTheater`) and a function-level façade in Python.

```python
from __future__ import annotations
from dataclasses import dataclass


# -------------------------- subsystem classes -----------------------------------
class Inventory:
    def __init__(self, stock: dict[str, int]): self._stock = dict(stock)
    def reserve(self, sku: str, qty: int) -> bool:
        if self._stock.get(sku, 0) >= qty:
            self._stock[sku] -= qty
            return True
        return False
    def release(self, sku: str, qty: int) -> None:
        self._stock[sku] = self._stock.get(sku, 0) + qty


class Payment:
    def charge(self, user: str, amount: float) -> str | None:
        return None if amount > 1000 else f"txn-{user}-{int(amount)}"
    def refund(self, txn: str) -> None: print(f"  payment: refunded {txn}")


class Shipping:
    def schedule(self, user: str, sku: str) -> str: return f"trk-{sku}-{user}"


class Notifications:
    def email(self, user: str, msg: str) -> None: print(f"  email -> {user}: {msg}")


class Fraud:
    def check(self, user: str, amount: float) -> bool: return user != "mallory"


# ----------------------------------- facade ----------------------------------------
@dataclass(frozen=True)
class OrderResult:
    ok: bool
    message: str
    tracking: str | None = None


class OrderFacade:
    def __init__(self, inventory: Inventory, payment: Payment, shipping: Shipping,
                 notifications: Notifications, fraud: Fraud):
        self._inv, self._pay, self._ship = inventory, payment, shipping
        self._note, self._fraud = notifications, fraud

    def place_order(self, user: str, sku: str, qty: int, price: float) -> OrderResult:
        total = price * qty
        if not self._fraud.check(user, total):
            return OrderResult(False, "rejected by fraud check")
        if not self._inv.reserve(sku, qty):
            return OrderResult(False, "out of stock")
        txn = self._pay.charge(user, total)
        if txn is None:
            self._inv.release(sku, qty)                      # compensate
            return OrderResult(False, "payment failed")
        try:
            track = self._ship.schedule(user, sku)
        except Exception:
            self._pay.refund(txn)                            # compensate
            self._inv.release(sku, qty)
            return OrderResult(False, "shipping failed")
        self._note.email(user, f"Order shipped, tracking {track}")
        return OrderResult(True, "ok", track)


# --------------------------- another tiny facade --------------------------------------
class Amplifier:
    def on(self): print("  amp on"); 
    def volume(self, v): print(f"  amp volume {v}")
class Projector:
    def on(self): print("  projector on")
    def wide(self): print("  projector widescreen")
class Player:
    def play(self, title): print(f"  playing {title}")


class HomeTheaterFacade:
    def __init__(self, amp: Amplifier, proj: Projector, player: Player):
        self._amp, self._proj, self._player = amp, proj, player

    def watch_movie(self, title: str) -> None:
        self._amp.on(); self._amp.volume(8)
        self._proj.on(); self._proj.wide()
        self._player.play(title)


if __name__ == "__main__":
    facade = OrderFacade(Inventory({"pen": 5}), Payment(), Shipping(), Notifications(), Fraud())
    print(facade.place_order("asha", "pen", 2, 10))
    print(facade.place_order("asha", "pen", 9, 10))          # out of stock
    print(facade.place_order("mallory", "pen", 1, 10))       # fraud
    print(facade.place_order("ravi", "pen", 3, 500))         # payment fails -> inventory released
    print(facade.place_order("ravi", "pen", 3, 5))           # stock was released, so works

    HomeTheaterFacade(Amplifier(), Projector(), Player()).watch_movie("Inception")
```

Clients (web, mobile, CLI) now call **one method**; policy for ordering/compensation lives in one place. In a real system the compensation steps become a [saga](../../HLD/12-distributed-systems-advanced/02-distributed-transactions-saga-2pc.md) when subsystems are separate services.

## Real-world usage
- **Python stdlib:** `shutil.copytree/rmtree` (many `os` calls behind one), `subprocess.run()` (facade over `Popen`), `urllib.request.urlopen`, `logging.basicConfig()`, `requests.get()` (facade over Session/Adapters/PreparedRequest), `json.dumps/loads`, `sqlite3.connect().execute()`; `pathlib.Path.read_text()`.
- **Java:** `javax.faces.context.FacesContext`, SLF4J `LoggerFactory`, `java.net.URL.openStream()`, `Files.readAllLines()`, JDBC `DriverManager`; Spring `JdbcTemplate`, `RestTemplate`.
- **Frameworks/SDKs:** Django ORM `Model.objects.create()`, `boto3` high-level `resource` API, Stripe/Twilio SDK convenience methods, **API gateways / BFF** as architectural-scale facades ([API gateway](../../HLD/04-load-balancing-and-app-layer/05-api-gateway.md)), compilers' `compile()` entry point (lexer + parser + codegen).
- **Interview problems:** [Parking lot](../06-lld-problems/01-parking-lot.md) (`ParkingLot` itself is a facade over allocator/pricing/ticketing), [ATM](../06-lld-problems/14-atm.md), [Online shopping cart](../06-lld-problems/29-online-shopping-cart.md) (checkout facade), [Library management](../06-lld-problems/16-library-management.md), [Movie ticket booking](../06-lld-problems/26-movie-ticket-booking.md) (booking service), [Hotel management](../06-lld-problems/20-hotel-management.md), [Car rental system](../06-lld-problems/19-car-rental-system.md), [Stock brokerage](../06-lld-problems/30-stock-brokerage.md), [Food delivery](../06-lld-problems/28-food-delivery.md), [Logging framework](../06-lld-problems/05-logging-framework.md) (Logger API).

## Pros / cons

| ✅ Pros | ❌ Cons |
|---|---|
| Simple entry point; shields clients from subsystem complexity | Can become a **God object** coupled to everything |
| Decouples clients from subsystem classes (Law of Demeter) | Hides capabilities; power users need to bypass it |
| Central place for orchestration, error handling, transactions | Another layer to maintain; may leak subsystem types through return values |
| Layering: subsystems can change behind a stable API | Does not by itself add functionality — just a convenience |
| Easier testing of clients (mock one facade) | Cross-cutting policy hidden inside (surprises) |

## Pattern vs look-alike patterns

| Pattern | Purpose | Interface | Number of wrapped classes |
|---|---|---|---|
| **Facade** | **Simplify** a subsystem | **New, simpler** | **Many** |
| **[Adapter](01-adapter.md)** | Make **incompatible** interface fit | Changes to match a target | Usually **one** |
| **[Proxy](07-proxy.md)** | **Control access** to one object | **Same** as subject | One |
| **[Decorator](04-decorator.md)** | **Add behaviour** | **Same** | One |
| **[Mediator](../04-behavioral-patterns/08-mediator.md)** | Centralise **bi-directional** communication among peers who know the mediator | Peers talk *through* mediator | Many, but they are aware of it; Facade is one-way (client → subsystem; subsystem unaware) |
| **[Abstract Factory](../02-creational-patterns/03-abstract-factory.md)** | Hide *creation* of families | Creation interface | Many |
| **[Singleton](../02-creational-patterns/01-singleton.md)** | Facades are often (needlessly) singletons — prefer DI |

**Quick rule:** *Adapter makes things fit; Facade makes things easy; Proxy makes things safe/lazy/remote; Decorator makes things richer.*

## Thread-safety notes
- A stateless facade that only **delegates** adds no thread-safety problems — but it also **doesn't make multi-step operations atomic**: `reserve → charge → ship` can interleave with other threads/requests, so oversell/refund races are possible. Make the critical section explicit (lock, DB transaction, optimistic version check) or use idempotent steps + compensation (saga).
- Don't hold a global lock across slow remote calls inside the facade (latency collapse). Lock only the shared-state steps (e.g., inventory reservation).
- If the facade caches or pools subsystem objects, synchronise that state. Inject subsystem dependencies so each is individually thread-safe.
- Partial failure handling is the real concurrency issue: define whether the facade is *all-or-nothing* (compensations) or *best-effort*.

## Interview Q&A

**1. What is the Facade pattern?**
A class that exposes a simple, high-level API over a complex subsystem, coordinating multiple classes so clients don't need to know them.

**2. Facade vs Adapter?**
Facade simplifies a whole subsystem with a *new* interface; Adapter converts *one* interface to *another expected* one so existing code fits. Intent: convenience vs compatibility.

**3. Facade vs Mediator?**
Facade is a one-way convenience API; subsystem classes don't know it exists. Mediator coordinates *two-way* interaction among colleagues who hold a reference to the mediator and communicate through it.

**4. Does a Facade prevent access to the subsystem?**
No — it's an optional convenience. If you must restrict access, combine with package/module visibility or use a Proxy.

**5. How do you avoid a God-class facade?**
Keep it thin (orchestration only), split by use-case/bounded context (`CheckoutFacade`, `ReturnsFacade`), and push domain rules into the subsystem classes.

**6. Where does `ParkingLot` fit?**
Typically the façade/controller: `park()` coordinates `SpotAllocator`, `TicketService`, `PricingStrategy`. Clients call two methods; internals evolve independently.

**7. How does a Facade help testing?**
Clients depend on one interface that can be faked; the facade's own logic is tested with subsystem fakes injected via constructor.

**8. Facade in microservices?**
An API gateway / BFF or an orchestration service is a facade over many services; beware distributed failure, so use timeouts, retries, circuit breakers, sagas.

**9. Should a Facade be a Singleton?**
Not by default. It's usually stateless, so one shared instance via DI is fine, but static singleton access hinders testing.

**10. Give a real Python example.**
`requests.get(url)` hides `Session`, adapters, `PreparedRequest`, redirects, cookies and encodings behind one call; `subprocess.run` hides `Popen`/pipes/wait/timeouts.

## Common mistakes
- ❌ Putting business rules in the facade (it should coordinate, not decide).
- ❌ Facade that exposes every subsystem method (a pointless pass-through).
- ❌ Making subsystem classes depend on the facade (cyclic dependency).
- ❌ Assuming the facade makes the workflow atomic.
- ❌ Hard-coding subsystem construction inside the facade — inject dependencies.
- ❌ One facade for the whole application.
- ❌ Confusing with Adapter/Proxy in explanation.

## Cheat sheet
- **Intent:** one simple door to a complicated subsystem.
- **One-way knowledge:** facade → subsystem; never the reverse.
- **Keep thin:** orchestration, error handling, compensation — not domain rules.
- **vs Adapter:** simplify vs convert · **vs Mediator:** one-way vs two-way.
- **Atomicity is not free:** add locks/transactions/sagas.
- **Examples:** `requests.get`, `shutil.copytree`, `ParkingLot`, checkout service, API gateway.
- **Related:** [Adapter](01-adapter.md) · [Proxy](07-proxy.md) · [Mediator](../04-behavioral-patterns/08-mediator.md) · [Abstract Factory](../02-creational-patterns/03-abstract-factory.md) · [LLD vs HLD & API design](../01-foundations/07-lld-vs-hld-and-api-design.md)
