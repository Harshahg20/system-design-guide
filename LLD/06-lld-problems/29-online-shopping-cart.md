# Design an Online Shopping Cart & Checkout (LLD)

> **Difficulty:** Medium · **Frequently reported at:** Amazon, Walmart, Flipkart, Shopify (e-commerce LLD is a staple of Amazon loops) · **Time budget:** 45 min
> **Patterns used:** [Decorator](../03-structural-patterns/04-decorator.md) (discounts) · [Strategy](../04-behavioral-patterns/03-strategy.md) (alternative for coupons) · [State](../04-behavioral-patterns/05-state.md) (order) · [Factory Method](../02-creational-patterns/02-factory-method.md) (payment) · [Facade](../03-structural-patterns/05-facade.md)
> **Roadmap topic mapped:** [Roadmap → LLD map](../07-topic-mapping/01-roadmap-to-lld-map.md) · **HLD companion:** [E-commerce (Amazon)](../../HLD/13-case-studies/22-ecommerce-amazon.md), [Payment system](../../HLD/13-case-studies/20-payment-system.md)

## 1. Problem statement & clarifying questions

Design the cart, pricing, inventory and checkout of an online store: add products, apply stackable discounts/coupons, **reserve stock**, pay with different methods, and track the order lifecycle.

| Question | Why | Assumption |
|---|---|---|
| Guest vs logged-in cart? | Persistence & merging | One in-memory cart per session (persistence out of scope) |
| Can coupons stack? In which order? | Decorator order matters | Yes; applied in the order configured |
| When is stock decremented — add-to-cart, checkout, payment? | The key correctness decision | **Reserved at checkout, committed on payment**, released on cancel |
| Payment methods? | Factory | Card, UPI (extensible) |
| Cancel after payment? Returns? | State machine | Cancel until shipped (refund + restock); returns out of scope |
| Money type? | Floating-point bugs | `Decimal` |

## 2. Requirements

**Functional:** add/remove/update items; compute price with stackable discounts and an itemised breakdown; checkout reserves inventory atomically for all lines; pay via a chosen method; order states `CREATED → PAID → SHIPPED`, `CANCELLED`; cancel releases/refunds correctly.
**Non-functional:** **never oversell**; deadlock-free multi-item checkout; pricing rules added without touching existing code; payment providers pluggable; deterministic money arithmetic.
**Out of scope:** product catalogue/search, tax and shipping, address book, returns, promotions engine UI, persistence.

## 3. Actors & use cases

**Actors:** Shopper, Payment provider, Warehouse/fulfilment (marks shipped), Admin (defines coupons).
**Use cases:** manage cart · view price breakdown · checkout · pay · cancel · ship.

```mermaid
sequenceDiagram
    participant U as Shopper
    participant C as CheckoutService
    participant P as PriceCalculator
    participant I as Inventory
    participant O as Order
    U->>C: checkout(cart)
    C->>P: calculate(cart) (decorator chain)
    C->>I: reserve(all lines) all-or-nothing
    C-->>U: Order(CREATED)
    U->>O: pay(method from factory)
    O->>I: commit (reserved -> sold)
    O-->>U: PAID
```

## 4. Core entities & relationships

```mermaid
classDiagram
    class Product { +sku +price +category }
    class Cart {
        +lines
        +add() remove()
        +quantities()
    }
    class Inventory {
        -stock
        -reserved
        +reserve(wanted)
        +release() commit() restock()
    }
    class PriceCalculator {
        <<interface>>
        +calculate(cart)* PriceBreakdown
    }
    class BasePrice
    class DiscountDecorator {
        <<abstract>>
        -inner PriceCalculator
        +discount()*
    }
    class PercentOff
    class FlatOffAbove
    class CategoryPercentOff
    class PaymentMethod {
        <<interface>>
        +pay(amount)*
        +refund(ref)
    }
    class PaymentFactory { +create(kind) PaymentMethod }
    class Order {
        +state OrderState
        +pay() ship() cancel()
    }
    class OrderState {
        <<abstract>>
    }
    class CheckoutService { +checkout(cart) Order }
    PriceCalculator <|.. BasePrice
    PriceCalculator <|.. DiscountDecorator
    DiscountDecorator o-- PriceCalculator : wraps
    DiscountDecorator <|-- PercentOff
    DiscountDecorator <|-- FlatOffAbove
    DiscountDecorator <|-- CategoryPercentOff
    Cart o-- Product
    CheckoutService --> Inventory
    CheckoutService --> PriceCalculator
    CheckoutService ..> Order
    Order --> OrderState
    Order --> PaymentMethod
    OrderState <|-- Created
    OrderState <|-- Paid
    OrderState <|-- Shipped
    OrderState <|-- Cancelled
    PaymentFactory ..> PaymentMethod
```

**SRP:** `Cart` holds intent only; `PriceCalculator` chain owns pricing; `Inventory` owns stock invariants; `Order` + state classes own the lifecycle and its side effects; `PaymentFactory` owns provider construction.

## 5. Design decisions & patterns

1. **Decorator for discounts** ([Decorator](../03-structural-patterns/04-decorator.md)). Each rule wraps a `PriceCalculator`, receives the *running* breakdown, and appends one itemised adjustment. Rules compose freely (`PercentOff(FlatOffAbove(CategoryPercentOff(BasePrice)))`) without an N² explosion of "coupon-A-plus-B" classes; **order is explicit and testable** (percentage after flat ≠ flat after percentage). Strategy is the sibling answer — one `DiscountStrategy` list iterated by the cart — and is simpler when rules are independent; choose Decorator when rules depend on the running total.
2. **Two-phase inventory: reserve → commit/release.** `available = stock − reserved`. Checkout *reserves* (so concurrent shoppers see accurate availability), payment *commits* (stock−, reserved−), cancellation *releases* (reserved−) or *restocks* after a paid order. Rejected: decrement at add-to-cart (abandoned carts starve inventory) and decrement only at payment (oversell, you discover it after charging).
3. **Deadlock-free multi-item locking.** Per-SKU locks acquired in **sorted SKU order** via `ExitStack`; validation of *all* lines happens before any mutation, so `reserve` is all-or-nothing.
4. **State pattern for the order** ([State](../04-behavioral-patterns/05-state.md)) because behaviour differs by state: cancelling a `Created` order merely releases the reservation, cancelling a `Paid` order refunds + restocks, a `Shipped` order cannot be cancelled. That is exactly where State beats a status enum.
5. **Factory for payment** ([Factory Method](../02-creational-patterns/02-factory-method.md)). `PaymentFactory.create("upi")` hides constructors; adding a method = new class + registry entry. Checkout depends on the `PaymentMethod` interface only.
6. **`Decimal` for money.** Never `float`. Quantise adjustments to cents.
7. **Price before reserve.** Pricing is pure (no side effects), so failing to reserve leaves nothing to undo.

## 6. Implementation (Python)

```python
"""Shopping cart LLD: Decorator (discounts), inventory reservation, State (order), Factory (payment)."""
from __future__ import annotations

import itertools
import threading
from abc import ABC, abstractmethod
from contextlib import ExitStack
from dataclasses import dataclass, field
from decimal import Decimal as D
from enum import Enum


class OutOfStockError(Exception): ...
class IllegalTransitionError(Exception): ...
class PaymentDeclinedError(Exception): ...


@dataclass(frozen=True)
class Product:
    sku: str
    name: str
    price: D
    category: str = "general"


# ---------------------------------------------------------------- inventory reservation
class Inventory:
    """stock = physically on hand, reserved = held by unpaid orders; available = stock - reserved."""

    def __init__(self) -> None:
        self._stock: dict[str, int] = {}
        self._reserved: dict[str, int] = {}
        self._locks: dict[str, threading.Lock] = {}

    def add_stock(self, sku: str, qty: int) -> None:
        self._stock[sku] = self._stock.get(sku, 0) + qty
        self._reserved.setdefault(sku, 0)
        self._locks.setdefault(sku, threading.Lock())

    def available(self, sku: str) -> int:
        return self._stock[sku] - self._reserved[sku]

    def reserve(self, wanted: dict[str, int]) -> None:
        """All-or-nothing. Locks are taken in sorted-sku order, so two checkouts can never deadlock."""
        with ExitStack() as stack:
            for sku in sorted(wanted):
                stack.enter_context(self._locks[sku])
            for sku, qty in wanted.items():
                if self.available(sku) < qty:
                    raise OutOfStockError(f"{sku}: wanted {qty}, only {self.available(sku)} left")
            for sku, qty in wanted.items():
                self._reserved[sku] += qty

    def release(self, wanted: dict[str, int]) -> None:
        for sku in sorted(wanted):
            with self._locks[sku]:
                self._reserved[sku] -= wanted[sku]

    def commit(self, wanted: dict[str, int]) -> None:  # payment succeeded: reservation becomes a sale
        for sku in sorted(wanted):
            with self._locks[sku]:
                self._reserved[sku] -= wanted[sku]
                self._stock[sku] -= wanted[sku]

    def restock(self, wanted: dict[str, int]) -> None:  # refund after sale
        for sku in sorted(wanted):
            with self._locks[sku]:
                self._stock[sku] += wanted[sku]


# ---------------------------------------------------------------- cart
class Cart:
    def __init__(self) -> None:
        self.lines: dict[str, tuple[Product, int]] = {}

    def add(self, p: Product, qty: int = 1) -> None:
        old = self.lines.get(p.sku, (p, 0))[1]
        self.lines[p.sku] = (p, old + qty)

    def remove(self, sku: str) -> None:
        self.lines.pop(sku, None)

    def quantities(self) -> dict[str, int]:
        return {sku: q for sku, (_, q) in self.lines.items()}


# ---------------------------------------------------------------- Decorator: pricing
@dataclass
class PriceBreakdown:
    subtotal: D
    adjustments: list[tuple[str, D]] = field(default_factory=list)  # negative = discount

    @property
    def total(self) -> D:
        return max(D(0), self.subtotal + sum((a for _, a in self.adjustments), D(0)))


class PriceCalculator(ABC):
    @abstractmethod
    def calculate(self, cart: Cart) -> PriceBreakdown: ...


class BasePrice(PriceCalculator):
    def calculate(self, cart):
        return PriceBreakdown(sum((p.price * q for p, q in cart.lines.values()), D(0)))


class DiscountDecorator(PriceCalculator, ABC):
    def __init__(self, inner: PriceCalculator) -> None:
        self.inner = inner

    def calculate(self, cart):
        result = self.inner.calculate(cart)
        label, amount = self.discount(cart, result)
        if amount:
            result.adjustments.append((label, -amount.quantize(D("0.01"))))
        return result

    @abstractmethod
    def discount(self, cart: Cart, so_far: PriceBreakdown) -> tuple[str, D]: ...


class PercentOff(DiscountDecorator):
    def __init__(self, inner, code: str, pct: int) -> None:
        super().__init__(inner)
        self.code, self.pct = code, pct

    def discount(self, cart, so_far):
        return f"{self.code} ({self.pct}% off)", so_far.total * self.pct / 100


class FlatOffAbove(DiscountDecorator):
    def __init__(self, inner, code: str, amount: D, min_spend: D) -> None:
        super().__init__(inner)
        self.code, self.amount, self.min_spend = code, amount, min_spend

    def discount(self, cart, so_far):
        return (f"{self.code} (flat {self.amount} off)", self.amount) if so_far.total >= self.min_spend else ("", D(0))


class CategoryPercentOff(DiscountDecorator):
    def __init__(self, inner, category: str, pct: int) -> None:
        super().__init__(inner)
        self.category, self.pct = category, pct

    def discount(self, cart, so_far):
        eligible = sum((p.price * q for p, q in cart.lines.values() if p.category == self.category), D(0))
        return f"{self.category} sale ({self.pct}%)", eligible * self.pct / 100


# ---------------------------------------------------------------- Factory: payment
class PaymentMethod(ABC):
    @abstractmethod
    def pay(self, amount: D) -> str: ...
    def refund(self, ref: str) -> None:
        print(f"   [{type(self).__name__}] refunded {ref}")


class CardPayment(PaymentMethod):
    def __init__(self, limit: D = D(10_000)) -> None:
        self.limit = limit

    def pay(self, amount):
        if amount > self.limit:
            raise PaymentDeclinedError(f"card limit {self.limit} exceeded")
        return f"card-{amount}"


class UpiPayment(PaymentMethod):
    def pay(self, amount):
        return f"upi-{amount}"


class PaymentFactory:
    _registry = {"card": CardPayment, "upi": UpiPayment}

    @classmethod
    def create(cls, kind: str, **kwargs) -> PaymentMethod:
        try:
            return cls._registry[kind](**kwargs)
        except KeyError:
            raise ValueError(f"unknown payment method {kind!r}") from None


# ---------------------------------------------------------------- State: order
class OrderState(ABC):
    name = "?"

    def pay(self, o: "Order", method: PaymentMethod): raise IllegalTransitionError(f"{self.name}: pay")
    def ship(self, o: "Order"): raise IllegalTransitionError(f"{self.name}: ship")
    def cancel(self, o: "Order"): raise IllegalTransitionError(f"{self.name}: cancel")


class Created(OrderState):
    name = "CREATED"

    def pay(self, o, method):
        o.payment_ref = method.pay(o.total)  # raises PaymentDeclinedError -> stays CREATED, stock still reserved
        o.method = method
        o.inventory.commit(o.quantities)
        o.state = Paid()

    def cancel(self, o):
        o.inventory.release(o.quantities)  # un-reserve
        o.state = Cancelled()


class Paid(OrderState):
    name = "PAID"
    def ship(self, o): o.state = Shipped()

    def cancel(self, o):
        o.method.refund(o.payment_ref)
        o.inventory.restock(o.quantities)
        o.state = Cancelled()


class Shipped(OrderState):
    name = "SHIPPED"  # no cancel: must be returned instead (new flow)


class Cancelled(OrderState):
    name = "CANCELLED"


class Order:
    _ids = itertools.count(1)

    def __init__(self, quantities: dict[str, int], breakdown: PriceBreakdown, inventory: Inventory) -> None:
        self.id = next(Order._ids)
        self.quantities, self.breakdown, self.inventory = quantities, breakdown, inventory
        self.total = breakdown.total
        self.state: OrderState = Created()
        self.payment_ref = ""
        self.method: PaymentMethod | None = None
        self._lock = threading.Lock()

    def pay(self, method: PaymentMethod) -> None:
        with self._lock:
            self.state.pay(self, method)

    def ship(self) -> None:
        with self._lock:
            self.state.ship(self)

    def cancel(self) -> None:
        with self._lock:
            self.state.cancel(self)


class CheckoutService:
    def __init__(self, inventory: Inventory, calculator: PriceCalculator) -> None:
        self.inventory, self.calculator = inventory, calculator

    def checkout(self, cart: Cart) -> Order:
        wanted = cart.quantities()
        breakdown = self.calculator.calculate(cart)  # price first (pure), then reserve stock
        self.inventory.reserve(wanted)
        return Order(wanted, breakdown, self.inventory)


def _fmt(b: PriceBreakdown) -> str:
    parts = [f"subtotal {b.subtotal}"] + [f"{lbl}: {amt}" for lbl, amt in b.adjustments] + [f"TOTAL {b.total}"]
    return " | ".join(parts)


if __name__ == "__main__":
    laptop = Product("L1", "Laptop", D("1000"), "electronics")
    mouse = Product("M1", "Mouse", D("25.50"), "electronics")
    book = Product("B1", "Book", D("15"), "books")
    inv = Inventory()
    for p, n in ((laptop, 5), (mouse, 3), (book, 100)):
        inv.add_stock(p.sku, n)

    cart = Cart()
    cart.add(laptop); cart.add(mouse, 2); cart.add(book, 3)
    calc = PercentOff(FlatOffAbove(CategoryPercentOff(BasePrice(), "electronics", 10), "SAVE50", D("50"), D("500")), "WELCOME", 5)
    print("price:", _fmt(calc.calculate(cart)))  # decorators compose in order
    print("no-discount price:", _fmt(BasePrice().calculate(cart)))

    svc = CheckoutService(inv, calc)
    order = svc.checkout(cart)
    print(f"order {order.id} {order.state.name}; laptop available now = {inv.available('L1')}")
    try:
        order.pay(PaymentFactory.create("card", limit=D(100)))
    except PaymentDeclinedError as e:
        print("card declined:", e, "->", order.state.name, "| still reserved:", inv.available("L1"))
    order.pay(PaymentFactory.create("upi"))
    print("paid via UPI ->", order.state.name, "| laptop stock:", inv._stock["L1"])
    order.cancel()
    print("cancelled after payment ->", order.state.name, "| laptop stock:", inv._stock["L1"])
    try:
        order.ship()
    except IllegalTransitionError as e:
        print("illegal:", e)

    # race: 10 shoppers, only 3 mice left
    wins, fails = [], []
    gate = threading.Barrier(10)

    def shopper(i: int) -> None:
        c = Cart(); c.add(mouse)
        gate.wait()
        try:
            wins.append(svc.checkout(c))
        except OutOfStockError:
            fails.append(i)

    ts = [threading.Thread(target=shopper, args=(i,)) for i in range(10)]
    [t.start() for t in ts]; [t.join() for t in ts]
    print(f"10 shoppers / 3 mice -> reserved: {len(wins)}, out-of-stock: {len(fails)}, available: {inv.available('M1')}")
    wins[0].cancel()
    print("one shopper abandons -> available:", inv.available("M1"))
```

**Demo output (real run):**

```text
price: subtotal 1096.00 | electronics sale (10%): -105.10 | SAVE50 (flat 50 off): -50.00 | WELCOME (5% off): -47.04 | TOTAL 893.86
no-discount price: subtotal 1096.00 | TOTAL 1096.00
order 1 CREATED; laptop available now = 4
card declined: card limit 100 exceeded -> CREATED | still reserved: 4
paid via UPI -> PAID | laptop stock: 4
   [UpiPayment] refunded upi-893.86
cancelled after payment -> CANCELLED | laptop stock: 5
illegal: CANCELLED: ship
10 shoppers / 3 mice -> reserved: 3, out-of-stock: 7, available: 0
one shopper abandons -> available: 1
```

Notes: the decorators apply innermost-first (category sale → `SAVE50` → `WELCOME`); a declined card leaves the order `CREATED` with stock still reserved; pay-then-cancel refunds and restocks (laptop stock 4 → 5); of 10 concurrent shoppers for 3 mice exactly 3 reserve; one abandoning shopper frees a unit.

## 7. Concurrency & consistency considerations

- **Oversell is the invariant.** Check (`available ≥ qty`) and act (`reserved += qty`) happen under the SKU lock(s); concurrent checkouts see a consistent number.
- **Lock ordering:** sorted SKUs eliminate circular wait between `{A,B}` and `{B,A}` checkouts ([deadlock conditions](../05-concurrency/01-concurrency-fundamentals.md)).
- **Order-level lock** serialises `pay`/`cancel`/`ship`, so a double-clicked "Pay" can't commit stock twice and "cancel" can't race "ship".
- **Reservation expiry:** unpaid orders must release stock after a TTL (e.g. 15 min) — a janitor job or [scheduler](36-job-scheduler.md) calls `cancel()` on stale `CREATED` orders (see the same idea in [movie booking](26-movie-ticket-booking.md)).
- **Payment idempotency:** use the order id as idempotency key with the provider; retry-safe ([HLD: idempotent operations](../../HLD/07-asynchronism/04-idempotent-operations.md)).
- **Payment ↔ inventory atomicity** is a mini-saga: charge, then commit; if commit fails, refund. In microservices, use outbox/saga ([HLD: payment system](../../HLD/13-case-studies/20-payment-system.md)). In a DB: `UPDATE stock SET reserved = reserved + :q WHERE sku=:s AND stock - reserved >= :q` is the atomic reserve.

## 8. Extensibility — "what if the interviewer adds…"

| Follow-up | How the design absorbs it |
|---|---|
| **Buy-X-get-Y, bundle, tiered pricing** | New `DiscountDecorator` subclass reading `cart.lines`. |
| **Coupon validity (expiry, usage limits, per-user)** | A `CouponPolicy` (Strategy) checked in a `CouponDecorator` before applying; usage counters in a coupon store with atomic increment. |
| **Tax / shipping fee** | More decorators that add positive adjustments, after discounts. |
| **New payment method / wallet split** | Register in `PaymentFactory`; split payments → `CompositePayment` ([Composite](../03-structural-patterns/03-composite.md)). |
| **Returns & partial refunds** | New `Returned` state; `Shipped.return_item()` triggers refund + restock. |
| **Flash sale with huge contention** | Pre-allocated Redis counters / queue-based admission; keep the same `Inventory` interface. |
| **Price changes while in cart** | Snapshot price at checkout (done: `Order.breakdown`); show "price changed" before commit. |

## 9. Testing approach

| Test | Intent |
|---|---|
| `PercentOff(FlatOffAbove(...))` equals hand-computed total | Decorator ordering |
| Checkout failing on 2nd line leaves 1st line's stock untouched | All-or-nothing |
| 12 threads, 3 units → 3 orders, 0 available | No oversell |
| Declined payment keeps reservation; cancel releases; later pay raises | State + inventory |
| Unknown payment type → `ValueError` | Factory contract |

```python
import threading
import unittest
from decimal import Decimal as D

from shopping_cart import (BasePrice, Cart, CheckoutService, FlatOffAbove, IllegalTransitionError, Inventory,
                           OutOfStockError, PaymentDeclinedError, PaymentFactory, PercentOff, Product)

P = Product("p", "Pen", D("10"))
Q = Product("q", "Ink", D("20"))


def inv(**stock):
    i = Inventory()
    for sku, n in stock.items():
        i.add_stock(sku, n)
    return i


class CartTests(unittest.TestCase):
    def test_decorators_stack_in_order(self):
        c = Cart(); c.add(P, 10)  # 100
        calc = PercentOff(FlatOffAbove(BasePrice(), "F", D("20"), D("50")), "P10", 10)  # (100-20)=80 -> -8 = 72
        self.assertEqual(calc.calculate(c).total, D("72.00"))

    def test_checkout_is_all_or_nothing(self):
        i = inv(p=5, q=1)
        c = Cart(); c.add(P, 2); c.add(Q, 2)
        with self.assertRaises(OutOfStockError):
            CheckoutService(i, BasePrice()).checkout(c)
        self.assertEqual(i.available("p"), 5)  # nothing leaked

    def test_no_oversell_under_contention(self):
        i = inv(p=3)
        svc, ok, gate = CheckoutService(i, BasePrice()), [], threading.Barrier(12)

        def buy():
            c = Cart(); c.add(P); gate.wait()
            try:
                ok.append(svc.checkout(c))
            except OutOfStockError:
                pass
        ts = [threading.Thread(target=buy) for _ in range(12)]
        [t.start() for t in ts]; [t.join() for t in ts]
        self.assertEqual(len(ok), 3)
        self.assertEqual(i.available("p"), 0)

    def test_declined_payment_keeps_reservation_then_cancel_releases(self):
        i = inv(p=1)
        c = Cart(); c.add(P)
        o = CheckoutService(i, BasePrice()).checkout(c)
        with self.assertRaises(PaymentDeclinedError):
            o.pay(PaymentFactory.create("card", limit=D("1")))
        self.assertEqual(i.available("p"), 0)
        o.cancel()
        self.assertEqual(i.available("p"), 1)
        with self.assertRaises(IllegalTransitionError):
            o.pay(PaymentFactory.create("upi"))

    def test_factory_rejects_unknown_method(self):
        with self.assertRaises(ValueError):
            PaymentFactory.create("bitcoin")


if __name__ == "__main__":
    unittest.main()
```

```text
Ran 5 tests in 0.001s
OK
```

## 10. Interview Q&A

**Q1. How do you stop overselling?** Atomic reserve under per-SKU locks (or one conditional `UPDATE` in SQL), reserve on checkout, commit on payment, TTL-release on abandonment. O(k log k) for k lines (sorting) plus O(k) work.

**Q2. Why Decorator and not a list of discount Strategies?** When later rules depend on earlier results (percentage after flat) the wrapping chain models it naturally and yields an itemised breakdown; for independent rules a list of strategies is simpler. In both, the checkout code is closed for modification.

**Q3. How do you avoid deadlock for multi-item orders?** Global lock ordering (sorted SKU) — breaks the circular-wait condition. Alternative: one coarse inventory lock (simpler, lower throughput) or `tryLock` with back-off.

**Q4. When exactly do you decrement stock?** Two numbers: `reserved` (soft hold) at checkout, `stock` (hard) at payment. Pure add-to-cart decrement punishes abandoners; payment-time-only risks selling what you don't have.

**Q5. Why State for the order?** Cancel/pay/ship have state-dependent *side effects* (release vs refund+restock vs forbidden). State keeps them in one class each and makes illegal transitions explicit.

**Q6. What if the payment succeeds but the app crashes before marking PAID?** Idempotency key + reconciliation job: look up the provider by order id; if charged, finish the transition. Write `PAYMENT_PENDING` before calling the provider to make the gap observable.

**Q7. How would you model money and rounding?** `Decimal` (or integer minor units), quantise per adjustment, define rounding mode (banker's vs half-up) and apply discounts to the pre-tax amount consistently.

**Q8. How do you persist the cart for guests, then merge on login?** Cart keyed by session/device id; on login merge lines (sum quantities, cap by stock), delete the guest cart. Store carts in Redis/DB, not process memory.

**Q9. Where does the coupon store live and how do you enforce "one use per user"?** A coupon table with `(code, user_id)` unique constraint inserted in the same transaction as order creation; or atomic `INCR` with a limit. Application-level check-then-act is a race.

**Q10. How does this scale on a flash sale?** Shard inventory by SKU, use a queue/virtual waiting room, pre-warm counters in Redis (`DECRBY` with floor check in Lua), asynchronously reconcile to the DB. See [HLD e-commerce](../../HLD/13-case-studies/22-ecommerce-amazon.md).

## 11. Common mistakes / red flags

- ❌ `float` for money.
- ❌ `if stock >= qty: stock -= qty` without synchronisation.
- ❌ Reserving items one by one with no rollback → partial reservations leak.
- ❌ Hard-coded `if coupon == "SAVE10"` branches in `Cart.total()`.
- ❌ Taking locks in arbitrary order (deadlock).
- ❌ Cancel logic that doesn't distinguish paid vs unpaid orders (double refund / lost stock).

## 12. Level calibration

| Level | Expected |
|---|---|
| **Mid** | Cart/Product/Order classes, simple discount via if/else or one Strategy, payment interface, order status enum. |
| **Senior** | Composable discounts (Decorator/Strategy), two-phase inventory with thread safety and lock ordering, State for order with compensation, Factory for payment, Decimal money, tests including a race. |
| **Staff** | Reservation TTL and janitor, idempotent payment & reconciliation, coupon abuse prevention, flash-sale architecture, mapping to DB atomic updates / sagas / outbox, consistency across catalogue-inventory-payment services. |

---

**Sources / further reading (paraphrased):** [ashishps1/awesome-low-level-design](https://github.com/ashishps1/awesome-low-level-design) (online shopping), [donnemartin/system-design-primer](https://github.com/donnemartin/system-design-primer), HLD companions [E-commerce](../../HLD/13-case-studies/22-ecommerce-amazon.md) and [Payment system](../../HLD/13-case-studies/20-payment-system.md).
