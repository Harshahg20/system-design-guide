# Design a Food Delivery System (LLD)

> **Difficulty:** Medium–Hard · **Frequently reported at:** Swiggy, Zomato, Uber (Eats), DoorDash, Amazon (typical "Swiggy/Zomato LLD" round) · **Time budget:** 45–60 min
> **Patterns used:** [State](../04-behavioral-patterns/05-state.md) (table-driven variant) · [Strategy](../04-behavioral-patterns/03-strategy.md) (partner assignment) · [Observer](../04-behavioral-patterns/02-observer.md) (status updates) · [Facade](../03-structural-patterns/05-facade.md)
> **Roadmap topic mapped:** [Roadmap → LLD map](../07-topic-mapping/01-roadmap-to-lld-map.md) · **HLD relatives:** [Ride sharing](../../HLD/13-case-studies/14-ride-sharing-uber.md), [Notification system](../../HLD/13-case-studies/09-notification-system.md), [E-commerce](../../HLD/13-case-studies/22-ecommerce-amazon.md)

## 1. Problem statement & clarifying questions

Design the order-management and delivery-dispatch core of a food-delivery app: customers order from a restaurant's menu, the restaurant prepares, a delivery partner is assigned, picks up, delivers — and everyone is notified at each step.

| Question | Why | Assumption |
|---|---|---|
| Single restaurant per order? | Simplifies cart | Yes |
| Who triggers transitions? | Authorization per actor | Restaurant: accept/prepare/ready; partner: pickup/deliver; customer: cancel |
| When is a partner assigned? | Dispatch timing | When the order becomes READY (alternative: at ACCEPT to overlap travel time) |
| What if no partner is free? | Queueing | Order waits and is assigned the moment someone frees up |
| Cancellation window? | Terminal states | Allowed up to READY |
| Payment, ratings, ETA? | Scope | Out of scope (hooks) |

## 2. Requirements

**Functional:** restaurants with menus and stock flags; place order (validate items); lifecycle `PLACED → ACCEPTED → PREPARING → READY → PICKED_UP → DELIVERED` plus `REJECTED`/`CANCELLED`; assign partner using a pluggable strategy; waiting queue when no partner; observers for customer/restaurant/partner.
**Non-functional:** illegal transitions are impossible; one partner ↔ one active order; assignment policy swappable; thread-safe; observers can't break the order flow.
**Out of scope:** payment, promo, ETA prediction, route optimisation, multi-order batching.

## 3. Actors & use cases

**Actors:** Customer, Restaurant, Delivery partner, Dispatcher (system).
**Use cases:** place order · accept/reject · prepare · mark ready · assign partner · pick up · deliver · cancel · notify.

```mermaid
sequenceDiagram
    participant C as Customer
    participant S as DeliveryService
    participant O as Order
    participant R as Restaurant
    participant P as Partner
    C->>S: place_order(items)
    S-->>C: Order(PLACED)
    R->>S: accept / start_preparing / mark_ready
    S->>O: transition(READY)
    O-->>C: notify listeners
    S->>P: try_reserve (strategy ranked)
    P->>S: pick_up, deliver
    S->>O: transition(DELIVERED)
    S->>P: release, assign next waiting order
```

## 4. Core entities & relationships

```mermaid
classDiagram
    class Restaurant { +menu +out_of_stock }
    class MenuItem { +name +price }
    class Order {
        +status OrderStatus
        +partner
        +total
        +transition(new)
        +subscribe(listener)
    }
    class DeliveryPartner {
        +status
        +try_reserve() bool
        +release(delivered)
    }
    class DeliveryService {
        -waiting deque
        +place_order()
        +accept() mark_ready()
        +pick_up() deliver() cancel()
    }
    class AssignmentStrategy {
        <<interface>>
        +rank(order, partners)*
    }
    class OrderListener {
        <<interface>>
        +on_status(order, old, new)*
    }
    Restaurant o-- MenuItem
    Order --> Restaurant
    Order --> DeliveryPartner
    Order o-- OrderListener
    DeliveryService o-- DeliveryPartner
    DeliveryService --> AssignmentStrategy
    DeliveryService ..> Order : creates
    AssignmentStrategy <|-- NearestToRestaurant
    AssignmentStrategy <|-- FairShare
    OrderListener <|-- ConsoleListener
```

```mermaid
stateDiagram-v2
    [*] --> PLACED
    PLACED --> ACCEPTED
    PLACED --> REJECTED
    PLACED --> CANCELLED
    ACCEPTED --> PREPARING
    ACCEPTED --> CANCELLED
    PREPARING --> READY
    PREPARING --> CANCELLED
    READY --> PICKED_UP
    READY --> CANCELLED
    PICKED_UP --> DELIVERED
```

**SRP:** `Order` guards its own state machine; `DeliveryService` orchestrates & dispatches; `AssignmentStrategy` holds policy; `DeliveryPartner` owns its availability flag.

## 5. Design decisions & patterns

1. **Order lifecycle as a transition table.** `TRANSITIONS: dict[Status, set[Status]]` *is* the specification — one place to read, test and extend. This is the data-driven cousin of the [State pattern](../04-behavioral-patterns/05-state.md). Choose the table when states differ only in "what can come next"; choose full State classes when each state carries **different behaviour** (as in [ride sharing](27-ride-sharing.md)). Naming this trade-off is a strong signal.
2. **Strategy for assignment** ([Strategy](../04-behavioral-patterns/03-strategy.md)): `NearestToRestaurant`, `FairShare` (least completed deliveries). Returns a ranked list; the service reserves atomically and falls through on conflicts (same idea as [ride sharing](27-ride-sharing.md)).
3. **Observer for notifications** ([Observer](../04-behavioral-patterns/02-observer.md)). `Order.transition` is the *only* mutation point, so every change publishes exactly one event. Events are collected under the lock and dispatched **after** releasing it, so a slow/failing listener cannot deadlock or corrupt the order.
4. **Waiting queue for partner shortage.** READY orders with no partner go to a FIFO `deque`; when a partner is released (delivery or cancel) `_drain_waiting` assigns the head. Alternative: a priority queue by order age/customer tier.
5. **Validation at the edge.** `place_order` checks the menu and stock before an `Order` exists, so an `Order` is always valid by construction.
6. **Rejected:** boolean flags (`is_prepared`, `is_delivered`) — leads to impossible combinations; assigning at `PLACED` — wastes partner time while the kitchen is cooking.

## 6. Implementation (Python)

```python
"""Food delivery LLD: order state machine, Strategy for partner assignment, Observer for updates."""
from __future__ import annotations

import itertools
import threading
from abc import ABC, abstractmethod
from collections import deque
from dataclasses import dataclass, field
from enum import Enum


class OrderStatus(Enum):
    PLACED = "PLACED"
    ACCEPTED = "ACCEPTED"
    PREPARING = "PREPARING"
    READY = "READY"
    PICKED_UP = "PICKED_UP"
    DELIVERED = "DELIVERED"
    CANCELLED = "CANCELLED"
    REJECTED = "REJECTED"


S = OrderStatus
# The whole lifecycle as data: easy to audit, easy to extend, one place to enforce.
TRANSITIONS: dict[OrderStatus, set[OrderStatus]] = {
    S.PLACED: {S.ACCEPTED, S.REJECTED, S.CANCELLED},
    S.ACCEPTED: {S.PREPARING, S.CANCELLED},
    S.PREPARING: {S.READY, S.CANCELLED},
    S.READY: {S.PICKED_UP, S.CANCELLED},
    S.PICKED_UP: {S.DELIVERED},
    S.DELIVERED: set(), S.CANCELLED: set(), S.REJECTED: set(),
}


class IllegalTransitionError(Exception): ...
class InvalidOrderError(Exception): ...


@dataclass(frozen=True)
class MenuItem:
    name: str
    price: float


@dataclass
class Restaurant:
    name: str
    x: float
    y: float
    menu: dict[str, MenuItem] = field(default_factory=dict)
    out_of_stock: set[str] = field(default_factory=set)

    def add(self, name: str, price: float) -> None:
        self.menu[name] = MenuItem(name, price)


class PartnerStatus(Enum):
    AVAILABLE = 1
    BUSY = 2


class DeliveryPartner:
    def __init__(self, name: str, x: float, y: float) -> None:
        self.name, self.x, self.y = name, x, y
        self.status = PartnerStatus.AVAILABLE
        self.completed = 0
        self._lock = threading.Lock()

    def try_reserve(self) -> bool:
        with self._lock:
            if self.status is PartnerStatus.AVAILABLE:
                self.status = PartnerStatus.BUSY
                return True
            return False

    def release(self, delivered: bool = True) -> None:
        with self._lock:
            self.status = PartnerStatus.AVAILABLE
            self.completed += int(delivered)

    def __repr__(self) -> str:
        return self.name


# ------------------------------------------------------------ Observer
class OrderListener(ABC):
    @abstractmethod
    def on_status(self, order: "Order", old: OrderStatus, new: OrderStatus) -> None: ...


class ConsoleListener(OrderListener):
    def __init__(self, audience: str, only: set[OrderStatus] | None = None) -> None:
        self.audience, self.only = audience, only

    def on_status(self, order, old, new):
        if self.only is None or new in self.only:
            print(f"   [{self.audience}] order#{order.id}: {old.value} -> {new.value}")


class Order:
    _ids = itertools.count(100)

    def __init__(self, customer: str, restaurant: Restaurant, items: list[tuple[str, int]]) -> None:
        self.id = next(Order._ids)
        self.customer, self.restaurant, self.items = customer, restaurant, items
        self.total = sum(restaurant.menu[n].price * q for n, q in items)
        self.status = OrderStatus.PLACED
        self.partner: DeliveryPartner | None = None
        self.history = [OrderStatus.PLACED]
        self._listeners: list[OrderListener] = []
        self._lock = threading.RLock()

    def subscribe(self, l: OrderListener) -> None:
        self._listeners.append(l)

    def transition(self, new: OrderStatus) -> None:
        with self._lock:
            if new not in TRANSITIONS[self.status]:
                raise IllegalTransitionError(f"{self.status.value} -> {new.value}")
            old, self.status = self.status, new
            self.history.append(new)
            events = [(l, old, new) for l in self._listeners]
        for l, o, n in events:  # notify outside the lock
            l.on_status(self, o, n)


# ------------------------------------------------------------ Strategy: assignment
class AssignmentStrategy(ABC):
    @abstractmethod
    def rank(self, order: Order, partners: list[DeliveryPartner]) -> list[DeliveryPartner]: ...


class NearestToRestaurant(AssignmentStrategy):
    def rank(self, order, partners):
        r = order.restaurant
        return sorted(partners, key=lambda p: abs(p.x - r.x) + abs(p.y - r.y))  # Manhattan distance


class FairShare(AssignmentStrategy):  # spreads work: fewest completed deliveries first
    def rank(self, order, partners):
        return sorted(partners, key=lambda p: p.completed)


class DeliveryService:
    def __init__(self, strategy: AssignmentStrategy) -> None:
        self.strategy = strategy
        self.partners: list[DeliveryPartner] = []
        self._waiting: deque[Order] = deque()  # READY orders with no partner yet
        self._lock = threading.Lock()

    def add_partner(self, p: DeliveryPartner) -> None:
        self.partners.append(p)

    def place_order(self, customer: str, restaurant: Restaurant, items: list[tuple[str, int]],
                    listeners: list[OrderListener] = ()) -> Order:
        for name, qty in items:
            if name not in restaurant.menu or name in restaurant.out_of_stock or qty <= 0:
                raise InvalidOrderError(f"{name} unavailable")
        order = Order(customer, restaurant, items)
        for l in listeners:
            order.subscribe(l)
        return order

    # restaurant side
    def accept(self, o: Order) -> None: o.transition(S.ACCEPTED)
    def start_preparing(self, o: Order) -> None: o.transition(S.PREPARING)

    def mark_ready(self, o: Order) -> None:
        o.transition(S.READY)
        self._try_assign(o)

    def _try_assign(self, o: Order) -> bool:
        with self._lock:
            free = [p for p in self.partners if p.status is PartnerStatus.AVAILABLE]
            for p in self.strategy.rank(o, free):
                if p.try_reserve():
                    o.partner = p
                    return True
            if o not in self._waiting:
                self._waiting.append(o)
            return False

    # partner side
    def pick_up(self, o: Order) -> None:
        if o.partner is None:
            raise IllegalTransitionError("no partner assigned yet")
        o.transition(S.PICKED_UP)

    def deliver(self, o: Order) -> None:
        o.transition(S.DELIVERED)
        o.partner.release()
        self._drain_waiting()

    def cancel(self, o: Order) -> None:
        o.transition(S.CANCELLED)
        if o.partner:
            o.partner.release(delivered=False)
            o.partner = None
            self._drain_waiting()
        with self._lock:
            if o in self._waiting:
                self._waiting.remove(o)

    def _drain_waiting(self) -> None:
        with self._lock:
            pending = list(self._waiting)
        for o in pending:
            with self._lock:
                if o.status is not S.READY or o.partner is not None:
                    continue
                self._waiting.remove(o)
            if not self._try_assign(o):
                break


if __name__ == "__main__":
    pizza = Restaurant("PizzaHub", 0, 0)
    pizza.add("Margherita", 250.0)
    pizza.add("Garlic Bread", 120.0)
    pizza.out_of_stock.add("Garlic Bread")
    svc = DeliveryService(NearestToRestaurant())
    p1, p2 = DeliveryPartner("Kiran", 1, 1), DeliveryPartner("Lata", 5, 5)
    svc.add_partner(p1)
    svc.add_partner(p2)

    try:
        svc.place_order("mia", pizza, [("Garlic Bread", 1)])
    except InvalidOrderError as e:
        print("rejected:", e)

    cust = ConsoleListener("customer", {S.ACCEPTED, S.PICKED_UP, S.DELIVERED})
    o1 = svc.place_order("mia", pizza, [("Margherita", 2)], [cust])
    print(f"order#{o1.id} total = {o1.total}")
    svc.accept(o1); svc.start_preparing(o1); svc.mark_ready(o1)
    print("assigned partner:", o1.partner)
    try:
        svc.deliver(o1)
    except IllegalTransitionError as e:
        print("illegal:", e)
    svc.pick_up(o1); svc.deliver(o1)
    print("history:", [s.value for s in o1.history])

    # two READY orders, only one partner free -> second waits, then is auto-assigned
    o2 = svc.place_order("noah", pizza, [("Margherita", 1)])
    o3 = svc.place_order("opal", pizza, [("Margherita", 1)])
    p2.try_reserve()  # Lata goes offline/busy
    for o in (o2, o3):
        svc.accept(o); svc.start_preparing(o); svc.mark_ready(o)
    print("o2 partner:", o2.partner, "| o3 partner:", o3.partner, "(waiting)")
    svc.pick_up(o2); svc.deliver(o2)
    print("after o2 delivered -> o3 partner:", o3.partner)
    svc.cancel(o3)
    print("o3 cancelled; Kiran status:", p1.status.name, "| Kiran deliveries:", p1.completed)
```

**Demo output (real run):**

```text
rejected: Garlic Bread unavailable
order#100 total = 500.0
   [customer] order#100: PLACED -> ACCEPTED
assigned partner: Kiran
illegal: READY -> DELIVERED
   [customer] order#100: READY -> PICKED_UP
   [customer] order#100: PICKED_UP -> DELIVERED
history: ['PLACED', 'ACCEPTED', 'PREPARING', 'READY', 'PICKED_UP', 'DELIVERED']
o2 partner: Kiran | o3 partner: None (waiting)
after o2 delivered -> o3 partner: Kiran
o3 cancelled; Kiran status: AVAILABLE | Kiran deliveries: 2
```

Reading it: unavailable items fail fast; the table rejects `READY → DELIVERED`; the customer listener only receives the statuses it subscribed to; when Lata is busy, `o3` becomes READY with **no partner** and is assigned automatically when Kiran finishes `o2`; cancelling frees the partner without counting a delivery.

## 7. Concurrency & consistency considerations

- **Per-order `RLock`** protects `status`/`history`; the check ("is this transition legal?") and the write are one critical section, so two actors racing (restaurant marks ready while customer cancels) produce exactly one winner and one `IllegalTransitionError`.
- **Partner reservation** is a CAS under the partner's own lock; the dispatcher holds `DeliveryService._lock` while ranking and reserving so the waiting queue and partner state stay consistent. Lock order: service → partner; order lock is **not** held while taking the service lock (avoid cycles).
- **Listeners are invoked outside locks** to prevent re-entrancy deadlocks (a listener calling back into the service).
- **Idempotency:** retried "mark ready" calls fail the transition check rather than double-assign.
- **Distributed:** in production each transition is an event on a log (`OrderStatusChanged`), persisted with optimistic versioning (`UPDATE ... WHERE status = :expected`). Notification fan-out goes through a queue ([HLD notification system](../../HLD/13-case-studies/09-notification-system.md)); dispatch uses geo-indexed partner lookup ([HLD Uber](../../HLD/13-case-studies/14-ride-sharing-uber.md)).

## 8. Extensibility — "what if the interviewer adds…"

| Follow-up | How the design absorbs it |
|---|---|
| **Batching (one partner, two orders)** | Partner holds a list of orders with capacity; strategy ranks by detour; `try_reserve` becomes `try_add`. |
| **Restaurant doesn't respond in N minutes** | Scheduler (see [job scheduler](36-job-scheduler.md)) fires `REJECTED`/auto-cancel on a deadline; table already allows it from PLACED. |
| **Dynamic ETA / delivery fee** | `PricingStrategy` & `EtaStrategy` injected into the service (Strategy). |
| **Pre-assign at ACCEPT** | Call `_try_assign` earlier; add a `PARTNER_ASSIGNED` sub-state; strategy unchanged. |
| **Order modification** | Allowed only in `PLACED`; add an explicit transition `PLACED → PLACED` guarded by an event type, or version the order. |
| **Multiple restaurants / split orders** | `Order` becomes `Cart → [SubOrder]`; each sub-order has its own state machine; parent derives status. |
| **Refunds on cancellation** | Observer on `CANCELLED` calls a `PaymentService`; or compensate in a saga ([HLD](../../HLD/12-distributed-systems-advanced/02-distributed-transactions-saga-2pc.md)). |

## 9. Testing approach

| Test | Intent |
|---|---|
| `PLACED → READY` raises | Table enforcement |
| Terminal states have empty successor sets | Spec invariant |
| Unknown / out-of-stock item rejected | Validation |
| Waiting order is assigned when a partner frees up | Queue draining |
| `FairShare` picks the idle partner over the nearer busy-history one | Strategy swap |

```python
import unittest

from food_delivery import (DeliveryPartner, DeliveryService, FairShare, IllegalTransitionError, InvalidOrderError,
                           NearestToRestaurant, OrderStatus, Restaurant, TRANSITIONS)


def setup(strategy=None):
    r = Restaurant("R", 0, 0)
    r.add("dosa", 100)
    svc = DeliveryService(strategy or NearestToRestaurant())
    return r, svc


class FoodTests(unittest.TestCase):
    def test_state_machine_rejects_skips(self):
        r, svc = setup()
        o = svc.place_order("c", r, [("dosa", 1)])
        with self.assertRaises(IllegalTransitionError):
            svc.mark_ready(o)  # PLACED -> READY is not allowed

    def test_terminal_states_have_no_exits(self):
        for s in (OrderStatus.DELIVERED, OrderStatus.CANCELLED, OrderStatus.REJECTED):
            self.assertFalse(TRANSITIONS[s])

    def test_unknown_item_rejected(self):
        r, svc = setup()
        with self.assertRaises(InvalidOrderError):
            svc.place_order("c", r, [("pizza", 1)])

    def test_waiting_order_gets_partner_when_one_frees_up(self):
        r, svc = setup()
        p = DeliveryPartner("p", 1, 1); svc.add_partner(p)
        a, b = svc.place_order("c", r, [("dosa", 1)]), svc.place_order("d", r, [("dosa", 1)])
        for o in (a, b):
            svc.accept(o); svc.start_preparing(o); svc.mark_ready(o)
        self.assertIsNone(b.partner)
        svc.pick_up(a); svc.deliver(a)
        self.assertIs(b.partner, p)

    def test_fair_share_prefers_idle_partner(self):
        r, svc = setup(FairShare())
        busy, idle = DeliveryPartner("busy", 0, 0), DeliveryPartner("idle", 9, 9)
        busy.completed = 5
        svc.add_partner(busy); svc.add_partner(idle)
        o = svc.place_order("c", r, [("dosa", 1)])
        svc.accept(o); svc.start_preparing(o); svc.mark_ready(o)
        self.assertIs(o.partner, idle)


if __name__ == "__main__":
    unittest.main()
```

```text
Ran 5 tests in 0.000s
OK
```

## 10. Interview Q&A

**Q1. How do you model the order lifecycle?** A transition table (or State classes) with `PLACED → … → DELIVERED` and terminal `CANCELLED/REJECTED`. Every mutation goes through one `transition()` method that checks the table, records history, and publishes an event. Cost O(1) per transition.

**Q2. Table vs State pattern?** Table: compact, data-driven, trivially testable; best when transitions are the only variation. State classes: when states own behaviour (different fees, permissions, side-effects). Mixed approach: table for legality + handlers per transition.

**Q3. How do you choose a delivery partner?** Strategy: nearest-to-restaurant, fairness, rating, or an ETA-based scorer. Rank → try-reserve → fall through. Ranking O(P log P); with a geo-index only nearby partners are ranked.

**Q4. What if no partner is available?** Park the order in a FIFO queue and re-run assignment on every release event; add timeouts and surge incentives for long waits; optionally dispatch earlier (at ACCEPT) for slow-cooking restaurants.

**Q5. How do you prevent two orders from getting the same partner?** `try_reserve()` is atomic (lock/CAS); the dispatcher never relies on a stale "available" snapshot.

**Q6. Why dispatch notifications outside the lock?** Listeners may block (network) or call back into the service; running them under the order lock risks latency spikes and deadlocks. Collect events inside, deliver after release (or enqueue).

**Q7. How do you guarantee exactly one notification per transition?** One mutation point publishes one event per accepted transition; with a message broker add event ids and consumer-side dedupe ([idempotent operations](../../HLD/07-asynchronism/04-idempotent-operations.md)).

**Q8. How do you handle cancel vs restaurant "ready" race?** Both go through `transition()` under the order lock; the second caller sees the new status and the table rejects it. The loser gets a clear error and the UI refreshes.

**Q9. How would this be persisted?** Orders table with `status`, `version`; `order_events` append-only. Transition = conditional update. Replaying events reconstructs history/audit.

**Q10. Scaling to 100k orders/min?** Shard orders by `order_id`/city, run dispatch per zone, queue-based notifications, cache menus, idempotent APIs. See [message queues](../../HLD/07-asynchronism/01-message-queues.md).

## 11. Common mistakes / red flags

- ❌ Boolean flags instead of a state machine; direct `order.status = X` assignments from many places.
- ❌ Dispatch logic (`if nearest...`) inside `Order` or `Restaurant`.
- ❌ Not handling "no partner" — silent drop or exception.
- ❌ Notifying listeners while holding locks, or a listener failure aborting the transition.
- ❌ Partner remains BUSY after cancellation (leaked resource).
- ❌ Allowing cancellation after pickup, or delivery before pickup.
- ❌ Modelling customer/restaurant/partner as subclasses of one `User` with unused fields.

## 12. Level calibration

| Level | Expected |
|---|---|
| **Mid** | Entities (Customer, Restaurant, Menu, Order, Partner), status enum, place/assign/deliver methods. |
| **Senior** | Enforced state machine, Strategy for assignment, Observer, waiting queue, cancellation/resource release, atomic reservation, tests. |
| **Staff** | Event-sourced order log, optimistic concurrency, SLA timers, batching & ETA models, regional dispatch sharding, failure/compensation flows, observability of state-time histograms. |

---

**Sources / further reading (paraphrased):** [ashishps1/awesome-low-level-design](https://github.com/ashishps1/awesome-low-level-design) (food delivery problem), [donnemartin/system-design-primer](https://github.com/donnemartin/system-design-primer), [Uber Engineering blog](https://www.uber.com/blog/engineering/) for dispatch architecture ideas.
