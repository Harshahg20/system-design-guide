# Design a Car Rental System (LLD)

> **Difficulty:** Medium · **Frequently reported at:** Amazon, Microsoft, Uber, Adobe and many "classic OOD" lists (vehicle-rental / reservation family) · **Time budget:** 45 min
> **Patterns used:** [Strategy](../04-behavioral-patterns/03-strategy.md) + [Decorator](../03-structural-patterns/04-decorator.md) (pricing), [State](../04-behavioral-patterns/05-state.md) (reservation lifecycle), [Factory](../02-creational-patterns/02-factory-method.md) (vehicle types, optional), [Facade](../03-structural-patterns/05-facade.md)
> **Roadmap topic mapped:** reservation/inventory, optimistic vs pessimistic locking → [roadmap → LLD map](../07-topic-mapping/01-roadmap-to-lld-map.md) · related: [Hotel management](./20-hotel-management.md), [Movie ticket booking](./26-movie-ticket-booking.md), [HLD: Hotel booking](../../HLD/13-case-studies/29-hotel-booking-airbnb.md)

## 1. Problem statement & clarifying questions

Design a rental company system: customers search for available vehicles for a date range (by type/branch), reserve one, pick it up, return it and pay. Reservations must never double-book a vehicle.

| Question | Why it matters | Assumed answer |
|---|---|---|
| Single branch or many? | Search scope | Many branches; search can filter |
| Reserve a *specific* car or a *type*? | Allocation model | Both: `reserve(plate)` and `reserve_any(type)` |
| Time granularity? | Overlap logic | Timestamps; billing by started day |
| Pricing rules? | Strategy | Per-day by vehicle type; weekend surcharge; long-rental discount |
| Cancellation policy? | Money | Full refund ≥ 48h before pickup, else 50% |
| Late return / damage? | Lifecycle | Late fee per started hour (capped); damage out of scope |
| Payment/insurance/one-way rentals? | Scope | Out of scope (extensions) |
| Driver licence validation? | Business rule | Licence must be valid through the end of the rental |

## 2. Requirements

**Functional**
- Search available vehicles for `[start, end)` by type/branch.
- Reserve (specific car or any of a type), cancel, pick up, return.
- Compute the quote at booking and the final charge at return (late fee).
- Prevent overlapping reservations for the same vehicle.

**Non-functional**
- **No double-booking** under concurrent requests (correctness over throughput).
- Pricing is pluggable and composable.
- Search is read-heavy, booking is the critical write – keep the critical section tiny.
- Money uses `Decimal`, rounded explicitly.

**Out of scope:** payment gateway, insurance, fuel/mileage policy, maintenance scheduling, dynamic pricing by demand.

## 3. Actors & use cases

| Actor | Use cases |
|---|---|
| Customer | Search, reserve, cancel, pick up, return, view bill |
| Branch agent | Hand over/receive vehicle, record return time |
| Fleet manager | Add vehicles, set prices, retire/maintain vehicles |

## 4. Core entities & relationships

```mermaid
classDiagram
    class RentalService {
        -dict vehicles
        -dict calendars
        -PricingStrategy pricing
        +available(start, end, type, branch) list
        +reserve(customer, plate, start, end) Reservation
        +reserve_any(customer, type, start, end) Reservation
        +cancel(res_id, now) Decimal
        +pick_up(res_id, now)
        +return_vehicle(res_id, now) Decimal
    }
    class Vehicle {
        +plate
        +type
        +model
        +branch
    }
    class Customer {
        +id
        +name
        +license_valid_until
    }
    class Reservation {
        +start
        +end
        +quote
        +status
        +blocks(start, end) bool
    }
    class PricingStrategy {
        <<interface>>
        +price(vehicle, start, end) Decimal
    }
    class DailyRatePricing
    class WeekendSurcharge
    class LongRentalDiscount
    RentalService o-- Vehicle
    RentalService o-- Reservation
    Reservation --> Vehicle
    Reservation --> Customer
    RentalService --> PricingStrategy
    PricingStrategy <|.. DailyRatePricing
    PricingStrategy <|.. WeekendSurcharge
    PricingStrategy <|.. LongRentalDiscount
    WeekendSurcharge o-- PricingStrategy : wraps
    LongRentalDiscount o-- PricingStrategy : wraps
```

```mermaid
stateDiagram-v2
    [*] --> CONFIRMED : reserve
    CONFIRMED --> CANCELLED : cancel
    CONFIRMED --> PICKED_UP : pick_up
    PICKED_UP --> RETURNED : return_vehicle
    CANCELLED --> [*]
    RETURNED --> [*]
```

**Responsibilities (SRP):** `Reservation` owns the *overlap predicate* (`blocks`) and its own status; `RentalService` owns calendars and locking; pricing classes only compute money; `Vehicle`/`Customer` are data.

## 5. Design decisions & patterns

### The overlap check (the question behind the question)

Model each booking as a **half-open interval** `[start, end)`. Two intervals overlap **iff**

```text
new.start < existing.end  AND  existing.start < new.end
```

Half-open means a car returned at 10:00 can be picked up by the next customer at 10:00 (demo 1: "starts at end" and "ends at start" both book). Cancelled/returned reservations must be ignored by `blocks()`.

| Approach | Search availability | Book | Notes |
|---|---|---|---|
| **Per-vehicle list, linear scan** (demo) | O(V × R_v) | O(R_v) | Simple, perfect for interviews |
| Per-vehicle **sorted list/interval tree** | O(V log R) | O(log R) | For busy vehicles / long calendars |
| DB: `NOT EXISTS (… overlapping …)` + exclusion constraint | index-assisted | atomic in DB | Postgres `EXCLUDE USING gist (vehicle WITH =, tstzrange WITH &&)` makes double-booking *impossible* |
| Date-bucket counters (`vehicle × day`) | O(days) | O(days) | Hotel-style; loses sub-day precision |

| Pattern | Where | Why |
|---|---|---|
| [**Strategy**](../04-behavioral-patterns/03-strategy.md) | `PricingStrategy` | Price rules vary by market/season; swap without touching booking |
| [**Decorator**](../03-structural-patterns/04-decorator.md) | `WeekendSurcharge(inner)`, `LongRentalDiscount(inner)` | Stack rules in any order: `Discount(Weekend(Base))` – no class explosion (`WeekendAndDiscountPricing`…) |
| [**State**](../04-behavioral-patterns/05-state.md) (enum-based) | `ReservationStatus` | Few states, simple transitions; promote to State classes if per-state behaviour grows (e.g. different cancellation fees) |
| [**Factory**](../02-creational-patterns/02-factory-method.md) (optional) | creating `Vehicle` subtypes | Needed only when types carry behaviour; here a `VehicleType` enum suffices |

**Why `reserve_any` re-tries:** search is a snapshot; between `available()` and `reserve()` someone else may win the car. The loop treats `RentalError` as "next candidate".

## 6. Implementation (Python)

```python
"""Car rental LLD: interval-overlap availability, pricing Strategy, reservation lifecycle, atomic booking."""
from __future__ import annotations

import threading
import uuid
from abc import ABC, abstractmethod
from dataclasses import dataclass, field
from datetime import datetime, timedelta
from decimal import ROUND_HALF_UP, Decimal
from enum import Enum, auto
from typing import Optional


def money(x: Decimal) -> Decimal:
    return x.quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)


class VehicleType(Enum):
    ECONOMY = auto()
    SUV = auto()
    LUXURY = auto()


class ReservationStatus(Enum):
    CONFIRMED = auto()
    PICKED_UP = auto()
    RETURNED = auto()
    CANCELLED = auto()


class RentalError(Exception): ...


@dataclass(frozen=True)
class Vehicle:
    plate: str
    type: VehicleType
    model: str
    branch: str


@dataclass
class Customer:
    id: str
    name: str
    license_valid_until: datetime


@dataclass
class Reservation:
    id: str
    vehicle: Vehicle
    customer: Customer
    start: datetime  # half-open interval [start, end)
    end: datetime
    quote: Decimal
    status: ReservationStatus = ReservationStatus.CONFIRMED
    picked_up_at: Optional[datetime] = None
    final_charge: Optional[Decimal] = None

    def blocks(self, start: datetime, end: datetime) -> bool:
        """THE overlap predicate. Two half-open intervals overlap iff each starts before the other ends."""
        live = self.status in (ReservationStatus.CONFIRMED, ReservationStatus.PICKED_UP)
        return live and self.start < end and start < self.end


# ------------------------------------------------------------------ pricing Strategy
class PricingStrategy(ABC):
    @abstractmethod
    def price(self, vehicle: Vehicle, start: datetime, end: datetime) -> Decimal: ...


class DailyRatePricing(PricingStrategy):
    RATES = {VehicleType.ECONOMY: Decimal("40"), VehicleType.SUV: Decimal("70"), VehicleType.LUXURY: Decimal("150")}

    def price(self, vehicle, start, end):
        seconds = (end - start).total_seconds()
        days = max(1, -(-int(seconds) // 86400))  # ceil: a started day is a billed day
        return self.RATES[vehicle.type] * days


class WeekendSurcharge(PricingStrategy):
    """Decorator-style strategy: wraps another strategy and adds a premium per weekend day."""

    def __init__(self, inner: PricingStrategy, pct: Decimal = Decimal("0.25")) -> None:
        self.inner, self.pct = inner, pct

    def price(self, vehicle, start, end):
        base = self.inner.price(vehicle, start, end)
        weekend_days = sum(1 for i in range((end - start).days or 1)
                           if (start + timedelta(days=i)).weekday() >= 5)
        total_days = max(1, (end - start).days)
        return money(base + base * self.pct * Decimal(weekend_days) / Decimal(total_days))


class LongRentalDiscount(PricingStrategy):
    def __init__(self, inner: PricingStrategy, min_days: int = 7, pct: Decimal = Decimal("0.10")) -> None:
        self.inner, self.min_days, self.pct = inner, min_days, pct

    def price(self, vehicle, start, end):
        base = self.inner.price(vehicle, start, end)
        return money(base * (1 - self.pct)) if (end - start).days >= self.min_days else base


LATE_FEE_PER_HOUR_FRACTION = Decimal("0.15")  # 15% of the daily rate per late hour (cap = 1 extra day)


# ------------------------------------------------------------------ service
class RentalService:
    def __init__(self, pricing: PricingStrategy) -> None:
        self.pricing = pricing
        self.vehicles: dict[str, Vehicle] = {}
        self._by_plate: dict[str, list[Reservation]] = {}  # per-vehicle calendar
        self._reservations: dict[str, Reservation] = {}
        self._locks: dict[str, threading.Lock] = {}
        self._guard = threading.Lock()

    def add_vehicle(self, v: Vehicle) -> None:
        with self._guard:
            self.vehicles[v.plate] = v
            self._by_plate[v.plate] = []
            self._locks[v.plate] = threading.Lock()

    # -- search (read-only; may be slightly stale by the time you book -> booking re-checks)
    def available(self, start: datetime, end: datetime, vtype: Optional[VehicleType] = None,
                  branch: Optional[str] = None) -> list[Vehicle]:
        if start >= end:
            raise RentalError("end must be after start")
        return [v for v in self.vehicles.values()
                if (vtype is None or v.type is vtype) and (branch is None or v.branch == branch)
                and not any(r.blocks(start, end) for r in self._by_plate[v.plate])]

    # -- booking: check + insert under the vehicle's lock = no double-booking
    def reserve(self, customer: Customer, plate: str, start: datetime, end: datetime) -> Reservation:
        if start >= end:
            raise RentalError("end must be after start")
        if customer.license_valid_until < end:
            raise RentalError("driving licence expires before the rental ends")
        vehicle = self.vehicles[plate]
        with self._locks[plate]:
            if any(r.blocks(start, end) for r in self._by_plate[plate]):
                raise RentalError(f"{plate} is not available for that period")
            res = Reservation(uuid.uuid4().hex[:6], vehicle, customer, start, end,
                              self.pricing.price(vehicle, start, end))
            self._by_plate[plate].append(res)
            self._reservations[res.id] = res
            return res

    def reserve_any(self, customer: Customer, vtype: VehicleType, start: datetime, end: datetime,
                    branch: Optional[str] = None) -> Reservation:
        """Search then try to book; if we lose a race, move on to the next candidate."""
        for v in self.available(start, end, vtype, branch):
            try:
                return self.reserve(customer, v.plate, start, end)
            except RentalError:
                continue
        raise RentalError("no vehicle of that type is available")

    def cancel(self, res_id: str, now: datetime) -> Decimal:
        """Refund policy: >=48h before pickup = 100%, otherwise 50%."""
        res = self._reservations[res_id]
        with self._locks[res.vehicle.plate]:
            if res.status is not ReservationStatus.CONFIRMED:
                raise RentalError(f"cannot cancel a {res.status.name} reservation")
            res.status = ReservationStatus.CANCELLED  # interval is released: blocks() ignores it
            return res.quote if res.start - now >= timedelta(hours=48) else res.quote / 2

    def pick_up(self, res_id: str, now: datetime) -> None:
        res = self._reservations[res_id]
        with self._locks[res.vehicle.plate]:
            if res.status is not ReservationStatus.CONFIRMED:
                raise RentalError("reservation is not in CONFIRMED state")
            res.status, res.picked_up_at = ReservationStatus.PICKED_UP, now

    def return_vehicle(self, res_id: str, now: datetime) -> Decimal:
        res = self._reservations[res_id]
        with self._locks[res.vehicle.plate]:
            if res.status is not ReservationStatus.PICKED_UP:
                raise RentalError("vehicle was not picked up")
            res.status = ReservationStatus.RETURNED
            charge = res.quote
            if now > res.end:  # late return: 15% of the daily rate per started hour, capped at 1 day
                late_hours = -(-int((now - res.end).total_seconds()) // 3600)
                daily = self.pricing.price(res.vehicle, res.end, res.end + timedelta(days=1))
                charge = money(charge + min(daily, daily * LATE_FEE_PER_HOUR_FRACTION * late_hours))
            res.final_charge = charge
            return charge


if __name__ == "__main__":
    svc = RentalService(LongRentalDiscount(WeekendSurcharge(DailyRatePricing())))
    for plate, t, model, branch in [("KA01", VehicleType.ECONOMY, "Swift", "BLR"),
                                    ("KA02", VehicleType.ECONOMY, "i20", "BLR"),
                                    ("KA03", VehicleType.SUV, "Creta", "BLR"),
                                    ("MH01", VehicleType.LUXURY, "BMW 5", "MUM")]:
        svc.add_vehicle(Vehicle(plate, t, model, branch))
    alice = Customer("c1", "Alice", datetime(2030, 1, 1))
    bob = Customer("c2", "Bob", datetime(2030, 1, 1))
    expired = Customer("c3", "Eve", datetime(2026, 3, 1))

    d = lambda day, hour=10: datetime(2026, 3, day, hour)  # March 2026: Mar 7-8 is Sat/Sun
    print("== 1. Overlap rules (half-open intervals) ==")
    r1 = svc.reserve(alice, "KA01", d(10), d(13))
    print(f"Alice KA01 Mar10-13 quote={r1.quote}")
    for label, (s, e) in {"Mar 12-15 (overlaps tail)": (d(12), d(15)),
                          "Mar 8-11  (overlaps head)": (d(8), d(11)),
                          "Mar 11-12 (inside)": (d(11), d(12)),
                          "Mar 13-15 (starts at end)": (d(13), d(15)),
                          "Mar 7-10  (ends at start)": (d(7), d(10))}.items():
        try:
            svc.reserve(bob, "KA01", s, e)
            print(f"  {label:<26} -> BOOKED")
        except RentalError:
            print(f"  {label:<26} -> rejected")

    print("\n== 2. Search + reserve_any ==")
    print("Economy cars free Mar 10-13:", [v.plate for v in svc.available(d(10), d(13), VehicleType.ECONOMY)])
    r2 = svc.reserve_any(bob, VehicleType.ECONOMY, d(10), d(13))
    print("Bob got:", r2.vehicle.plate)
    try:
        svc.reserve_any(alice, VehicleType.ECONOMY, d(11), d(12))
    except RentalError as e:
        print("Third economy request:", e)

    print("\n== 3. Pricing strategies (SUV) ==")
    print("Weekday 3 days  (Mar 2-5) :", svc.pricing.price(svc.vehicles["KA03"], d(2), d(5)))
    print("Includes Sat+Sun (Mar 6-9):", svc.pricing.price(svc.vehicles["KA03"], d(6), d(9)))
    print("10 days -> 10% off        :", svc.pricing.price(svc.vehicles["KA03"], d(16), d(26)))

    print("\n== 4. Lifecycle: cancel refunds, pickup, late return ==")
    r3 = svc.reserve(alice, "MH01", d(20), d(22))
    print("quote", r3.quote, "| refund if cancelled 3 days ahead:", svc.cancel(r3.id, d(17)))
    print("slot is free again:", [v.plate for v in svc.available(d(20), d(22), VehicleType.LUXURY)])
    r4 = svc.reserve(alice, "KA03", d(2), d(4))
    svc.pick_up(r4.id, d(2))
    print("quote", r4.quote, "| returned 5h late, final charge:", svc.return_vehicle(r4.id, d(4, 15)))
    try:
        svc.reserve(expired, "KA03", d(30), d(31, 10))
    except RentalError as e:
        print("Eve:", e)

    print("\n== 5. Race: 10 threads book the same car for the same dates ==")
    outcomes: list[bool] = []

    def attempt(i: int) -> None:
        try:
            svc.reserve(Customer(f"x{i}", f"X{i}", datetime(2030, 1, 1)), "KA02", d(25), d(27))
            outcomes.append(True)
        except RentalError:
            outcomes.append(False)

    ts = [threading.Thread(target=attempt, args=(i,)) for i in range(10)]
    [t.start() for t in ts]; [t.join() for t in ts]
    print("successful bookings:", outcomes.count(True), "of 10")
```

**Demo output (real run, Python 3.14):**

```text
== 1. Overlap rules (half-open intervals) ==
Alice KA01 Mar10-13 quote=120.00
  Mar 12-15 (overlaps tail)  -> rejected
  Mar 8-11  (overlaps head)  -> rejected
  Mar 11-12 (inside)         -> rejected
  Mar 13-15 (starts at end)  -> BOOKED
  Mar 7-10  (ends at start)  -> BOOKED

== 2. Search + reserve_any ==
Economy cars free Mar 10-13: ['KA02']
Bob got: KA02
Third economy request: no vehicle of that type is available

== 3. Pricing strategies (SUV) ==
Weekday 3 days  (Mar 2-5) : 210.00
Includes Sat+Sun (Mar 6-9): 245.00
10 days -> 10% off        : 661.50

== 4. Lifecycle: cancel refunds, pickup, late return ==
quote 337.50 | refund if cancelled 3 days ahead: 337.50
slot is free again: ['MH01']
quote 140.00 | returned 5h late, final charge: 192.50
Eve: driving licence expires before the rental ends

== 5. Race: 10 threads book the same car for the same dates ==
successful bookings: 1 of 10
```

## 7. Concurrency & consistency considerations

- **Critical section = check overlap + insert**, per vehicle. A **per-vehicle lock** means bookings of *different* cars proceed in parallel while two bookings of the *same* car serialise. Demo 5: 10 threads, same car/dates → exactly 1 success.
- **Search is lock-free and may be stale** → always **re-validate inside the lock** when booking (check-then-act).
- **Cancel/pick-up/return** take the same per-vehicle lock, so status changes and overlap checks are consistent.
- **Multi-vehicle operations** (e.g. "book two cars") must acquire locks in a global order (sort by plate) to avoid deadlock.
- **Persistence variants:** (1) DB exclusion constraint; (2) `SELECT … FOR UPDATE` on the vehicle row, then overlap check; (3) optimistic: add a `version` column on the vehicle/calendar, retry on conflict. See [transactions & isolation](../../HLD/05-databases/07-transactions-and-isolation.md).
- **Holds with expiry:** for a checkout flow, create `PENDING` reservations that block the interval for ~10 min and auto-release if unpaid (same pattern as [ticket booking](./26-movie-ticket-booking.md)).
- Pricing is computed once at booking and **stored as `quote`** so later rate changes don't alter confirmed bookings.

## 8. Extensibility — "what if the interviewer adds…"

| Follow-up | How the design absorbs it |
|---|---|
| **More pricing rules** (holidays, loyalty, insurance add-ons) | Another `PricingStrategy` decorator; compose in config |
| **Dynamic/demand pricing** | Strategy with access to a demand service (inject it) |
| **Reserve by type only, assign car at pickup** | Like hotels: count overlapping reservations by type vs fleet size ([Hotel](./20-hotel-management.md)) |
| **Maintenance windows / blocked periods** | Model as a `Reservation`-like blocker on the same calendar |
| **One-way rentals** (return to another branch) | `pickup_branch`/`return_branch` on reservation; vehicle's branch changes on return; availability must consider inbound cars |
| **Payment & deposits** | `PaymentService` port; reservation goes `PENDING_PAYMENT → CONFIRMED` |
| **Damage / fuel / mileage fees** | `ReturnInspection` produces extra `Charge`s on the bill |
| **Overbooking / upgrades** | Policy: if no car of the booked type is ready, upgrade to next class |
| **Notifications** (booking confirmed, return due) | [Observer](../04-behavioral-patterns/02-observer.md) → [Notification system](./24-notification-system.md) |

## 9. Testing approach

1. **Overlap matrix:** table-driven tests for every relation: before, touching-start, inside, contains, touching-end, after (demo 1 covers the half-open edge cases).
2. **Cancelled/returned ignored:** book, cancel, re-book same slot succeeds.
3. **Search vs reserve race:** two threads `reserve_any` for the last car → one succeeds, one gets a clean error.
4. **Pricing:** parameterised: weekday vs weekend, 6 vs 7+ days, composition order.
5. **Late return fee:** 1 min late = 1 started hour; capped at one extra day.
6. **Licence expiry** before end date rejected; boundary equals.
7. **Lifecycle guards:** can't pick up a cancelled reservation, can't return before pickup.
8. **Concurrency:** N threads, same vehicle → exactly one booking; different vehicles → all succeed.

## 10. Interview Q&A

| # | Question | Model answer |
|---|---|---|
| 1 | How do you detect overlapping bookings? | Half-open intervals: `a.start < b.end and b.start < a.end`. Ignore cancelled/returned. Touching intervals are *not* overlapping. |
| 2 | Complexity? | Naive: O(R_v) per vehicle to book, O(V×R) to search. With a sorted calendar/interval tree: O(log R) per vehicle. |
| 3 | How do you prevent double booking? | Make check+insert atomic: per-vehicle lock (in-process), DB exclusion constraint or row lock (persistent), or optimistic version check with retry. |
| 4 | Why a Decorator for pricing? | Rules compose (`discount(weekend(base))`) without a combinatorial number of classes; order is explicit config. |
| 5 | Why store the quote on the reservation? | Immutability of agreed price; later rate changes must not rewrite history. |
| 6 | Search then book – why is that racy and how do you cope? | Search is a stale snapshot. Re-check inside the lock; `reserve_any` loops over candidates. Return a typed "unavailable" error. |
| 7 | How would you model "any car of type X" at scale? | Type-level inventory counters per time bucket, assign the physical car at pickup (like hotels); trades flexibility for better utilisation. |
| 8 | How do you handle timezones? | Store UTC instants; convert at the edges; billing days defined by branch local time. |
| 9 | Cancellation refund policy design? | `CancellationPolicy` strategy taking `(reservation, now)`; keep it separate from pricing. |
| 10 | What goes in the database and what indexes? | `vehicle`, `reservation(vehicle_id, start, end, status)`; GiST/range index on `(vehicle_id, tstzrange)`; index on `(branch, type)`. |
| 11 | Overbooking? | Airlines do; rental can allow with an upgrade policy, tracked via probability of no-shows. Needs explicit business approval. |
| 12 | How would you make search fast for 100k vehicles? | Index by `(branch, type)`; precomputed availability bitsets per day; cache popular queries with short TTL; verify at booking. |

## 11. Common mistakes / red flags

- ❌ Using `<=` in the overlap test (blocks back-to-back rentals) or only checking whether `new.start` falls inside an existing booking (misses *containment*).
- ❌ Not ignoring cancelled reservations.
- ❌ A single global lock (kills throughput) or no lock at all.
- ❌ Floats for money; recomputing price from today's rates at return.
- ❌ Hard-coding prices in `Vehicle` subclasses (`class SUV: price = 70`) with `if/else` weekend logic scattered around.
- ❌ Reservation status as free-form strings; unchecked transitions.
- ❌ Search that returns vehicles and then trusts it blindly at booking time.

## 12. Level calibration

| Level | What the answer looks like |
|---|---|
| **Mid (SDE-2)** | Entities, overlap check, search by type/dates, simple price calculation, reserve/cancel. |
| **Senior** | Correct half-open interval logic, atomic booking with per-resource locks, Strategy/Decorator pricing, lifecycle states, late fees, tests for the overlap matrix and races. |
| **Staff** | Data-model driven (exclusion constraints, indexes), inventory/availability at fleet scale, one-way rentals & rebalancing, overbooking policy, pricing optimisation, payment/idempotency, and consistent behaviour across services. |

## Sources

- Problem framing: [ashishps1/awesome-low-level-design](https://github.com/ashishps1/awesome-low-level-design) and [donnemartin/system-design-primer](https://github.com/donnemartin/system-design-primer) (paraphrased; code and analysis original).
