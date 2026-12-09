# Design a Coffee Vending Machine (LLD)

> **Difficulty:** Medium · **Frequently reported at:** Amazon, Flipkart, Paytm, Swiggy, PhonePe (a popular machine-coding variant of the vending-machine question, centred on recipes and ingredients) · **Time budget:** 45 min
> **Patterns used:** [Decorator](../03-structural-patterns/04-decorator.md) (add-ons), [Factory Method](../02-creational-patterns/02-factory-method.md) (menu), [Strategy](../04-behavioral-patterns/03-strategy.md) (payment), [Observer](../04-behavioral-patterns/02-observer.md) (low stock), [Template Method](../04-behavioral-patterns/06-template-method.md) (brew steps, as step lists) · **Roadmap topic mapped:** [Roadmap → LLD map](../07-topic-mapping/01-roadmap-to-lld-map.md)

> ℹ️ This problem complements [Vending machine](./02-vending-machine.md). That one is about **State + coin change**; this one is about **composable products, recipes, inventory reservation and concurrent brewing**.

## 1. Problem statement & clarifying questions

> "Design a coffee machine that makes different drinks from ingredients, supports add-ons, and takes payment."

| Group | Question | Assumption |
|---|---|---|
| Menu | Fixed drinks or configurable recipes? | Registry of recipes (espresso, latte, tea, hot chocolate) — new drink = new entry |
| Customisation | Extra shot, milk, sugar, chocolate? Stackable? | Yes; add-ons stack (extra milk twice) and change price + recipe |
| Ingredients | Finite stock? Alerts? | Finite; **low-stock alerts** to the operator |
| Payment | Cash/card? When is the customer charged? | Strategy; charged only after ingredients are secured; refunded/never charged on failure |
| Brewing | One at a time or parallel? | **N brew heads** (default 2); orders queue for a free head |
| Failure | What if an ingredient runs out mid-order? | Impossible by design: reserve **atomically** before brewing |
| Admin | Refill, maintenance mode? | Yes |
| Money | Representation? | Integer cents |

## 2. Requirements (functional / non-functional / out of scope)

**Functional**
1. Show menu with prices.
2. Order a drink with 0..n add-ons; price and ingredients are computed from the composition.
3. Reserve all ingredients atomically; reject with a clear reason when any is insufficient.
4. Charge via the chosen payment method; on failure release the ingredients.
5. Brew (ordered step list) using at most N concurrent brew heads.
6. Alert listeners once when an ingredient drops below its threshold; allow refill and maintenance mode.

**Non-functional**
- **Atomicity** of "ingredients + payment + brew": no money lost, no negative stock.
- **Concurrency-safe** under many simultaneous customers (kiosk with app orders, or multiple heads).
- **Open for extension**: add-ons, drinks, payment types, alert channels without editing the machine.

**Out of scope**: hardware drivers, temperatures/timers, loyalty programs, real payment gateways.

## 3. Actors & use cases

| Actor | Use cases |
|---|---|
| **Customer** | View menu · Order drink with add-ons · Pay · Collect |
| **Operator** | Refill ingredients · Set maintenance · Receive low-stock alerts |

```mermaid
sequenceDiagram
    participant C as Customer
    participant M as CoffeeMachine
    participant F as BeverageFactory
    participant I as Inventory
    participant P as Payment
    C->>M: order("latte", extras=[shot, sugar])
    M->>F: create(latte + decorators)
    F-->>M: Beverage (price, recipe, steps)
    M->>I: reserve(recipe) atomic
    alt not enough
        I-->>M: OutOfIngredientError
        M-->>C: rejected (nothing charged)
    else reserved
        M->>P: charge(price)
        alt payment fails
            M->>I: release(recipe)
        else paid
            M->>I: check_low()
            M->>M: acquire brew head, brew
            M-->>C: Receipt
        end
    end
```

## 4. Core entities & relationships

```mermaid
classDiagram
    class CoffeeMachine {
        -IngredientInventory inventory
        -BoundedSemaphore brewers
        +order(key, payment, extras) Receipt
    }
    class Beverage {
        <<interface>>
        +name()
        +price()
        +recipe()
        +steps()
    }
    class BaseBeverage
    class AddOn {
        <<abstract decorator>>
        -Beverage inner
    }
    class ExtraShot
    class ExtraMilk
    class Sugar
    class Chocolate
    class BeverageFactory {
        +create(key, extras) Beverage
    }
    class IngredientInventory {
        +reserve(recipe)
        +release(recipe)
        +check_low()
        +refill()
    }
    class StockListener {
        <<interface>>
        +on_low(ingredient, left)
    }
    class Payment {
        <<interface>>
        +charge(cents)
    }
    class CardPayment
    class CashPayment
    class Ingredient {
        <<enumeration>>
        WATER
        COFFEE
        MILK
        SUGAR
        CHOCOLATE
        TEA
    }
    CoffeeMachine o-- IngredientInventory
    CoffeeMachine ..> BeverageFactory
    CoffeeMachine ..> Payment
    Beverage <|.. BaseBeverage
    Beverage <|.. AddOn
    AddOn o-- Beverage : wraps
    AddOn <|-- ExtraShot
    AddOn <|-- ExtraMilk
    AddOn <|-- Sugar
    AddOn <|-- Chocolate
    IngredientInventory o-- StockListener
    IngredientInventory ..> Ingredient
    Payment <|.. CardPayment
    Payment <|.. CashPayment
```

| Class | Responsibility |
|---|---|
| `Beverage` / `BaseBeverage` | A drink's name, price, ingredient recipe and brew steps |
| `AddOn` decorators | Wrap a beverage; add price, ingredients, and a step |
| `BeverageFactory` | Builds a configured beverage from menu key + add-on keys |
| `IngredientInventory` | Thread-safe stock; atomic `reserve`/`release`; low-stock events |
| `Payment` strategies | Charge cents or fail |
| `CoffeeMachine` | Orchestrates reserve → charge → brew with a bounded set of heads |

## 5. Design decisions & patterns

| Decision | Choice | Why | Rejected |
|---|---|---|---|
| Add-ons | **[Decorator](../03-structural-patterns/04-decorator.md)** | Combinations are unbounded (shot × milk × sugar × …). Each wraps any beverage and *composes* price + recipe + steps; stackable | Subclass per combo (`LatteWithShotAndSugar`) — combinatorial explosion; boolean flags in one class |
| Menu | **Factory** with registry | One place to add drinks; machine depends on `Beverage` only | `if key == "latte"` ladders in the machine |
| Ingredients | **Reserve first, then charge** (+ release on failure) | The customer is never charged for a drink we can't make; stock never negative | Check stock, charge, then deduct (race window) |
| Atomic reserve | Single lock; validate **all** ingredients before deducting any | All-or-nothing; prevents partial deductions (e.g. coffee deducted but milk short) | Deduct ingredient-by-ingredient and roll back on error |
| Payment | **[Strategy](../04-behavioral-patterns/03-strategy.md)** | Cash, card, wallet, QR interchangeable | Payment `if` chains |
| Alerts | **[Observer](../04-behavioral-patterns/02-observer.md)**, fired *after commit* and de-duplicated | A rolled-back reservation shouldn't page the operator; one alert per low period | Notify inside `reserve` (false alerts, discovered while testing this exact code) |
| Concurrency | `BoundedSemaphore(heads)` | Models a physical limit; waiting customers queue naturally | One global lock around brewing (serialises everything) |
| Steps | List of step names from base + add-ons | Gives "Template Method"-like ordered process without a class per drink | Hard-coded sequences per drink |
| Enum values | Distinct values per ingredient | **Python gotcha:** enum members with equal values become *aliases* — an early draft used units (`"ml"`, `"g"`) as values and silently merged WATER/MILK | Using units as enum values |

> 💡 **Interview tip:** explain *why reserve-then-charge*. The order of operations is the crux: whatever step can fail last should be reversible (we can release ingredients; we can't un-brew).

## 6. Implementation (Python)

Save as `coffee_machine.py`, run `python3 coffee_machine.py`.

```python
"""Coffee Vending Machine LLD - recipes + Decorator add-ons, Factory registry, atomic
ingredient reservation, payment Strategy, low-stock Observer, bounded concurrent brewers."""
from __future__ import annotations

import threading
import time
from abc import ABC, abstractmethod
from dataclasses import dataclass
from enum import Enum
from typing import Optional


class Ingredient(Enum):
    WATER = 1
    COFFEE = 2
    MILK = 3
    SUGAR = 4
    CHOCOLATE = 5
    TEA = 6

    @property
    def unit(self) -> str:                                # NB: equal enum *values* would silently become aliases
        return "ml" if self in (Ingredient.WATER, Ingredient.MILK) else "g"


class MachineError(Exception): ...
class UnknownBeverageError(MachineError): ...
class OutOfIngredientError(MachineError): ...
class PaymentFailedError(MachineError): ...
class MaintenanceError(MachineError): ...


Recipe = dict  # Ingredient -> quantity


# ---------- Decorator: beverages + add-ons ----------
class Beverage(ABC):
    @abstractmethod
    def name(self) -> str: ...
    @abstractmethod
    def price(self) -> int: ...                           # cents
    @abstractmethod
    def recipe(self) -> Recipe: ...
    @abstractmethod
    def steps(self) -> list[str]: ...


class BaseBeverage(Beverage):
    def __init__(self, name: str, price: int, recipe: Recipe, steps: list[str]):
        self._n, self._p, self._r, self._s = name, price, dict(recipe), list(steps)

    def name(self): return self._n
    def price(self): return self._p
    def recipe(self): return dict(self._r)
    def steps(self): return list(self._s)


class AddOn(Beverage):
    """Wraps any beverage (including another AddOn) and adds cost + ingredients + a step."""
    label, extra_price, extra, step = "", 0, {}, ""

    def __init__(self, inner: Beverage):
        self.inner = inner

    def name(self): return f"{self.inner.name()} + {self.label}"
    def price(self): return self.inner.price() + self.extra_price

    def recipe(self):
        r = self.inner.recipe()
        for ing, q in self.extra.items():
            r[ing] = r.get(ing, 0) + q
        return r

    def steps(self): return self.inner.steps() + [self.step]


class ExtraShot(AddOn):
    label, extra_price, extra, step = "extra shot", 50, {Ingredient.COFFEE: 9, Ingredient.WATER: 30}, "pull extra shot"


class ExtraMilk(AddOn):
    label, extra_price, extra, step = "extra milk", 30, {Ingredient.MILK: 60}, "add steamed milk"


class Sugar(AddOn):
    label, extra_price, extra, step = "sugar", 0, {Ingredient.SUGAR: 5}, "stir in sugar"


class Chocolate(AddOn):
    label, extra_price, extra, step = "chocolate", 40, {Ingredient.CHOCOLATE: 10}, "dust chocolate"


ADD_ONS = {"shot": ExtraShot, "milk": ExtraMilk, "sugar": Sugar, "chocolate": Chocolate}


# ---------- Factory / registry ----------
class BeverageFactory:
    _MENU = {
        "espresso": ("Espresso", 200, {Ingredient.COFFEE: 18, Ingredient.WATER: 30}, ["grind beans", "pull shot"]),
        "latte": ("Latte", 300, {Ingredient.COFFEE: 18, Ingredient.WATER: 30, Ingredient.MILK: 150},
                  ["grind beans", "pull shot", "steam milk", "pour"]),
        "tea": ("Tea", 150, {Ingredient.TEA: 4, Ingredient.WATER: 200}, ["heat water", "steep tea"]),
        "hot chocolate": ("Hot Chocolate", 250, {Ingredient.CHOCOLATE: 30, Ingredient.MILK: 200},
                          ["heat milk", "mix chocolate"]),
    }

    @classmethod
    def create(cls, key: str, extras: tuple[str, ...] = ()) -> Beverage:
        if key not in cls._MENU:
            raise UnknownBeverageError(key)
        b: Beverage = BaseBeverage(*cls._MENU[key])
        for e in extras:
            if e not in ADD_ONS:
                raise UnknownBeverageError(f"add-on {e}")
            b = ADD_ONS[e](b)
        return b

    @classmethod
    def menu(cls) -> dict[str, int]:
        return {k: v[1] for k, v in cls._MENU.items()}


# ---------- Inventory with atomic reservation + Observer ----------
class StockListener(ABC):
    @abstractmethod
    def on_low(self, ing: Ingredient, left: int) -> None: ...


class AlertLog(StockListener):
    def __init__(self):
        self.alerts: list[str] = []

    def on_low(self, ing, left):
        self.alerts.append(f"LOW {ing.name}: {left}{ing.unit} left")


class IngredientInventory:
    def __init__(self, stock: dict[Ingredient, int], low_threshold: Optional[dict[Ingredient, int]] = None):
        self._stock = dict(stock)
        self._low = low_threshold or {}
        self._lock = threading.Lock()
        self._alerted: set[Ingredient] = set()
        self._listeners: list[StockListener] = []

    def subscribe(self, l: StockListener) -> None: self._listeners.append(l)

    def level(self, ing: Ingredient) -> int:
        return self._stock.get(ing, 0)

    def reserve(self, need: Recipe) -> None:
        """All-or-nothing: either every ingredient is deducted or none is."""
        with self._lock:
            short = [f"{i.name} (need {q}, have {self._stock.get(i, 0)})"
                     for i, q in need.items() if self._stock.get(i, 0) < q]
            if short:
                raise OutOfIngredientError("insufficient: " + ", ".join(short))
            for i, q in need.items():
                self._stock[i] -= q

    def check_low(self, ingredients) -> None:
        """Called only after a sale is committed, so a rolled-back reservation never raises a false alert."""
        with self._lock:
            for i in ingredients:
                if self._stock[i] < self._low.get(i, -1) and i not in self._alerted:
                    self._alerted.add(i)                      # one alert per low period (cleared on refill)
                    for l in self._listeners:
                        l.on_low(i, self._stock[i])

    def release(self, need: Recipe) -> None:                # compensation if payment fails
        with self._lock:
            for i, q in need.items():
                self._stock[i] += q

    def refill(self, ing: Ingredient, qty: int) -> None:
        with self._lock:
            self._stock[ing] = self._stock.get(ing, 0) + qty
            self._alerted.discard(ing)


# ---------- Strategy: payment ----------
class Payment(ABC):
    @abstractmethod
    def charge(self, cents: int) -> None: ...               # raises PaymentFailedError


class CardPayment(Payment):
    def __init__(self, limit: int):
        self.limit, self.charged = limit, 0

    def charge(self, cents):
        if cents > self.limit - self.charged:
            raise PaymentFailedError("card declined")
        self.charged += cents


class CashPayment(Payment):
    def __init__(self, inserted: int):
        self.inserted = inserted

    def charge(self, cents):
        if self.inserted < cents:
            raise PaymentFailedError(f"insufficient cash: {self.inserted}c < {cents}c")
        self.inserted -= cents                              # remainder returned as change


@dataclass
class Receipt:
    description: str
    price: int
    steps: list


# ---------- The machine ----------
class CoffeeMachine:
    def __init__(self, inventory: IngredientInventory, brew_units: int = 2, brew_seconds: float = 0.0):
        self.inventory = inventory
        self._brewers = threading.BoundedSemaphore(brew_units)   # physical brewing heads
        self._brew_seconds = brew_seconds
        self.maintenance = False
        self.active = self.max_active = 0
        self._stat_lock = threading.Lock()
        self.revenue = 0

    def order(self, key: str, payment: Payment, extras: tuple[str, ...] = ()) -> Receipt:
        if self.maintenance:
            raise MaintenanceError("machine out of service")
        bev = BeverageFactory.create(key, extras)
        need = bev.recipe()
        self.inventory.reserve(need)                         # 1) secure ingredients (atomic)
        try:
            payment.charge(bev.price())                      # 2) charge; on failure give ingredients back
        except PaymentFailedError:
            self.inventory.release(need)
            raise
        self.inventory.check_low(need)
        with self._brewers:                                   # 3) brew when a head is free
            with self._stat_lock:
                self.active += 1
                self.max_active = max(self.max_active, self.active)
            time.sleep(self._brew_seconds)                    # simulate brewing time
            with self._stat_lock:
                self.active -= 1
                self.revenue += bev.price()
        return Receipt(bev.name(), bev.price(), bev.steps())


if __name__ == "__main__":
    print("menu (cents):", BeverageFactory.menu())
    inv = IngredientInventory(
        {Ingredient.WATER: 2000, Ingredient.COFFEE: 100, Ingredient.MILK: 500, Ingredient.SUGAR: 50,
         Ingredient.CHOCOLATE: 100, Ingredient.TEA: 40},
        low_threshold={Ingredient.MILK: 250, Ingredient.COFFEE: 30})
    alerts = AlertLog(); inv.subscribe(alerts)
    m = CoffeeMachine(inv)

    r = m.order("latte", CardPayment(1000), extras=("shot", "sugar"))
    print(f"\n{r.description}: {r.price}c | steps: {' > '.join(r.steps)}")
    print("composed recipe:", {i.name: q for i, q in BeverageFactory.create('latte', ('shot', 'sugar')).recipe().items()})

    cash = CashPayment(400)
    r = m.order("espresso", cash)
    print(f"{r.description}: {r.price}c, change returned: {cash.inserted}c")

    before = {i.name: inv.level(i) for i in Ingredient}
    for label, call in [
        ("card declined", lambda: m.order("latte", CardPayment(100))),
        ("not enough cash", lambda: m.order("tea", CashPayment(100))),
        ("unknown drink", lambda: m.order("mocha", CashPayment(500))),
        ("not enough milk", lambda: m.order("hot chocolate", CashPayment(900), extras=("milk", "milk", "milk"))),
    ]:
        try:
            call()
        except MachineError as e:
            print(f"{label}: {type(e).__name__}: {e}")
    after = {i.name: inv.level(i) for i in Ingredient}
    print("inventory unchanged after failures (atomic reserve + rollback):", before == after)
    m.order("latte", CardPayment(500))                      # milk drops to 200ml -> below the 250ml threshold
    print("alerts:", alerts.alerts)

    m.maintenance = True
    try:
        m.order("tea", CashPayment(500))
    except MaintenanceError as e:
        print("maintenance:", e)

    # concurrency: milk for exactly 7 lattes (7 x 150 = 1050ml); 20 customers; 2 brew heads
    inv2 = IngredientInventory({Ingredient.WATER: 10_000, Ingredient.COFFEE: 1000, Ingredient.MILK: 1050})
    m2 = CoffeeMachine(inv2, brew_units=2, brew_seconds=0.005)
    ok, fail, lock = [], [], threading.Lock()

    def customer(i):
        try:
            m2.order("latte", CardPayment(500))
            with lock: ok.append(i)
        except OutOfIngredientError:
            with lock: fail.append(i)

    ts = [threading.Thread(target=customer, args=(i,)) for i in range(20)]
    [t.start() for t in ts]; [t.join() for t in ts]
    print(f"\n20 concurrent orders: served={len(ok)} (expected 7), rejected={len(fail)}, "
          f"milk left={inv2.level(Ingredient.MILK)}ml, revenue={m2.revenue}c")
    print(f"max simultaneous brews: {m2.max_active} (heads=2)")
```

**Demo output (real run):**

```text
menu (cents): {'espresso': 200, 'latte': 300, 'tea': 150, 'hot chocolate': 250}

Latte + extra shot + sugar: 350c | steps: grind beans > pull shot > steam milk > pour > pull extra shot > stir in sugar
composed recipe: {'COFFEE': 27, 'WATER': 60, 'MILK': 150, 'SUGAR': 5}
Espresso: 200c, change returned: 200c
card declined: PaymentFailedError: card declined
not enough cash: PaymentFailedError: insufficient cash: 100c < 150c
unknown drink: UnknownBeverageError: mocha
not enough milk: OutOfIngredientError: insufficient: MILK (need 380, have 350)
inventory unchanged after failures (atomic reserve + rollback): True
alerts: ['LOW MILK: 200ml left']
maintenance: machine out of service

20 concurrent orders: served=7 (expected 7), rejected=13, milk left=0ml, revenue=2100c
max simultaneous brews: 2 (heads=2)
```

Notes: decorators produced `Latte + extra shot + sugar` at 350 c with the summed recipe (`COFFEE 27, WATER 60, MILK 150, SUGAR 5`) and a concatenated step list. Four failing orders (declined card, insufficient cash, unknown drink, milk shortage) left inventory **unchanged**. The low-milk alert fired once. In the concurrency test, milk for exactly 7 lattes meant 7 of 20 customers were served and 13 rejected, milk ended at 0, revenue 2100 c, and never more than 2 brews ran simultaneously.

## 7. Concurrency & consistency considerations

- **Atomic reserve.** `reserve` validates every ingredient then deducts under one lock. If it validated and deducted per ingredient, two customers could each take the "last" milk while the other ingredients were already deducted → partial states.
- **Lock ordering with multiple resources.** One inventory lock avoids deadlocks. If you split into per-ingredient locks, acquire in a fixed order (e.g. by enum value).
- **Reserve → charge → brew pipeline.** Reservation is the *escrow*: it removes the race. Failure of charge triggers `release` (compensation, like a mini-[saga](../../HLD/12-distributed-systems-advanced/02-distributed-transactions-saga-2pc.md)). If a brew head fails mid-way, you'd refund and either release (if unused) or mark waste.
- **Brew capacity.** `BoundedSemaphore(N)` caps parallelism; customers wait fairly (not guaranteed FIFO in Python semaphores — use a queue + worker pool if strict ordering matters). The `BoundedSemaphore` raises on over-release, catching bugs.
- **Alerts** are computed under the inventory lock but invoked there as well; production code should enqueue notifications to avoid slow listeners holding the lock ([producer–consumer](../05-concurrency/02-concurrency-patterns.md)).
- **Idempotency.** For app-originated orders include an `order_id`; a retried request must not double-charge or double-brew ([idempotent operations](../../HLD/07-asynchronism/04-idempotent-operations.md)).

## 8. Extensibility — "what if the interviewer adds…"

| Follow-up | How the design absorbs it |
|---|---|
| **New drink / new add-on** | One `_MENU` row or one tiny `AddOn` subclass registered in `ADD_ONS`. No change to the machine. |
| **Sizes (S/M/L)** | `SizeDecorator` scaling the recipe by a factor and price by a rule; or a `Size` parameter in the factory. Be careful: scaling must round up ingredients. |
| **Discounts / loyalty / happy hour** | `PricingPolicy` strategy applied by the machine after `bev.price()`; or a `DiscountDecorator`. |
| **App/remote ordering with a queue** | `OrderQueue` + worker pool feeding `order()`; add `order_id`, status (`QUEUED/BREWING/READY`) and notifications. |
| **Per-ingredient suppliers & auto-reorder** | `LowStockListener` that creates purchase orders. |
| **Refund when brewing fails** | Add `Refundable` to `Payment` (`refund(cents)`) and a try/except around the brew step with compensation. |

## 9. Testing approach

| # | Test | Expected |
|---|---|---|
| 1 | Price of latte + shot + sugar | 300 + 50 + 0 = 350 |
| 2 | Recipe composition with stacked milk ×2 | Milk quantity = base + 2 × 60 |
| 3 | Step order | Base steps first, then add-on steps in wrap order |
| 4 | Insufficient single ingredient | `OutOfIngredientError`; **no** ingredient deducted |
| 5 | Payment declined | Ingredients released; stock identical to before |
| 6 | Unknown drink or add-on | `UnknownBeverageError` |
| 7 | Low-stock alert | Fired once at threshold, not again until refill |
| 8 | 20 threads, stock for 7 drinks | Exactly 7 served, stock never negative |
| 9 | Concurrency of brewing | `max_active ≤ heads` |

```python
def test_failed_payment_releases_ingredients():
    inv = IngredientInventory({i: 1000 for i in Ingredient})
    m = CoffeeMachine(inv)
    before = {i: inv.level(i) for i in Ingredient}
    try:
        m.order("latte", CardPayment(limit=10))
    except PaymentFailedError:
        pass
    assert before == {i: inv.level(i) for i in Ingredient}
```

## 10. Interview Q&A

**1. Why Decorator for add-ons?**
Add-ons compose arbitrarily and each changes the same attributes (price, ingredients, steps). Decorators let you stack them at runtime without a subclass per combination, and each add-on stays independent and testable.

**2. Decorator vs Builder here?**
A Builder (`CoffeeBuilder().with_shot().with_sugar().build()`) is also valid and yields a flat object — simpler to inspect. Decorator is better when add-ons carry behaviour and can be stacked arbitrarily; Builder when you need validation of the complete configuration. Mention both and choose based on mutation/validation needs.

**3. Why reserve ingredients before charging?**
It converts a race into a reversible step. If charging fails we release; if stock is insufficient we never touch the payment. The reverse order would charge customers for drinks we can't make.

**4. How do you avoid two customers consuming the last milk?**
Reserve under a lock that validates all ingredients and deducts together. The demo's 20-thread test with stock for exactly 7 drinks proves exactly 7 succeed.

**5. How would you handle a brew failure after payment?**
Compensate: refund via `Payment.refund`, mark partially used ingredients as waste (or release if untouched), mark the head faulty and alert. This is a saga-style compensating transaction.

**6. What does the semaphore model?**
The physical number of brewing heads. Customers beyond N wait. For fairness and visibility use an explicit queue and worker threads and expose queue position/ETA.

**7. How do you design the menu for easy change?**
Data-driven recipes (`_MENU`) loaded from config/DB; the factory builds beverages from data. Adding a drink is a data change, not a code change.

**8. How do you prevent double alerts and false alerts?**
Emit after commit (not at reserve time) and keep a "currently alerted" set cleared on refill. This is a real bug class — noisy alerts on rolled-back reservations.

**9. How would you add sizes?**
A `SizeDecorator`/parameter multiplies recipe quantities (ceil) and applies price tiers. Keep price in cents; avoid float scaling.

**10. How is this different from the vending machine problem?**
Vending: sells *stocked items*; the hard parts are state transitions and coin change. Coffee: sells *composed products made from consumable ingredients*; the hard parts are composition, atomic reservation, and capacity-limited concurrent production.

**11. Scale to a fleet of 10,000 machines?**
Each machine is autonomous (works offline); telemetry (stock, faults, sales) streams to a central service via a message bus; remote config pushes menus/prices; payments are idempotent with offline queueing. Hand-over to HLD: [notification](../../HLD/13-case-studies/09-notification-system.md) and [metrics](../../HLD/13-case-studies/26-metrics-logging-monitoring-system.md).

## 11. Common mistakes / red flags

- ❌ Subclass explosion for each drink + add-on combination.
- ❌ Check-then-act on stock without a lock; deducting ingredients one by one.
- ❌ Charging before verifying availability (or no rollback path).
- ❌ Alerts fired inside a reservation that later rolls back.
- ❌ Machine class that knows every drink's recipe (`if "latte"`).

## 12. Level calibration

| Level | Looks like |
|---|---|
| **Mid** | Drink classes (maybe subclass per drink), ingredient counts, add-ons as flags, simple payment, single-threaded. |
| **Senior** | Decorator or builder for add-ons, factory/registry for drinks, atomic reserve-then-charge with rollback, Strategy for payment, Observer for alerts, semaphore for brew heads, concurrency test with exact counts. |
| **Staff** | Order pipeline with queueing, idempotent order IDs, compensation/refund flows, offline-first fleet design, telemetry and remote config, data-driven menus, SLA/uptime thinking and A/B pricing. |

## Sources

- Problem list: [ashishps1/awesome-low-level-design](https://github.com/ashishps1/awesome-low-level-design) (paraphrased; design and code are original).
- Decorator (coffee-add-on) is a classic teaching example; see the [Decorator](../03-structural-patterns/04-decorator.md) page in this repo and [Refactoring Guru – Decorator](https://refactoring.guru/design-patterns/decorator).
- Background on OO design interviews: [donnemartin/system-design-primer](https://github.com/donnemartin/system-design-primer).
- Related: [Vending machine](./02-vending-machine.md), [Observer](../04-behavioral-patterns/02-observer.md), [Concurrency patterns](../05-concurrency/02-concurrency-patterns.md).
