# Design a Parking Lot (LLD)

> **Difficulty:** Easy–Medium · **Frequently reported at:** Amazon, Microsoft, Uber, Flipkart (one of the most commonly reported OOD prompts across LeetCode Discuss and Grokking-style lists) · **Time budget:** 45 min
> **Patterns used:** [Strategy](../04-behavioral-patterns/03-strategy.md) (allocation + pricing), [Decorator](../03-structural-patterns/04-decorator.md) (daily cap), [Observer](../04-behavioral-patterns/02-observer.md) (display board), [Factory Method](../02-creational-patterns/02-factory-method.md) (extensibility) · **Roadmap topic mapped:** [Roadmap → LLD map](../07-topic-mapping/01-roadmap-to-lld-map.md)

## 1. Problem statement & clarifying questions

> "Design a parking lot. Vehicles enter, get a ticket, park, and pay when leaving."

The prompt is intentionally vague. **Spend the first 5 minutes asking**, then *state your assumptions out loud*.

| Group | Question to ask | Assumption we make |
|---|---|---|
| Scope | One building or a chain of lots? | **One lot**, multiple floors |
| Vehicles | Which vehicle types? | Motorcycle, car, truck |
| Spots | Fixed spot sizes? Can a small vehicle use a big spot? | Small / medium / large; a vehicle may use a **bigger** spot if its own size is full |
| Entry | Do we assign the spot, or does the driver choose? | **System assigns** the spot at entry |
| Pricing | Flat, hourly, per vehicle type? Grace period? | **Hourly by vehicle type**, round up to next hour, 15-min free grace |
| Payment | Online/cash/card? Do we model the payment gateway? | Fee computation only; payment is **out of scope** (stub) |
| Display | Do we show free spots at the gate? | Yes — a **display board** that reacts to changes |
| Scale | Multiple entry/exit gates operating concurrently? | **Yes** → must be thread-safe |
| Extras | EV charging, reservations, handicapped spots? | Not now — but design must absorb them (§8) |

## 2. Requirements (functional / non-functional / out of scope)

**Functional**
1. The lot has multiple floors; each floor has spots of types SMALL / MEDIUM / LARGE.
2. On entry, the system finds a compatible free spot and issues a **ticket** (id, vehicle, spot, entry time). If none exists → "lot full".
3. On exit, the driver presents the ticket; the system computes the **fee**, frees the spot, invalidates the ticket.
4. Fee depends on vehicle type and parked duration, with a grace period and an optional daily cap.
5. Display board shows free spots per type, updated on every park/unpark.
6. A vehicle (plate) cannot hold two active tickets; a ticket cannot be redeemed twice.

**Non-functional**
- **Thread-safe**: two gates must never assign the same spot.
- **Extensible**: new pricing rule or allocation policy without editing `ParkingLot`.
- **Testable**: time is injected (`clock`), so fee tests are deterministic.
- Allocation in O(#spots) is fine for an interview; mention an O(1) free-list per spot type as an optimisation.

**Out of scope**: payment gateway, number-plate recognition (ANPR), persistence, reservations, EV charging (discussed in §8).

## 3. Actors & use cases

| Actor | Use cases |
|---|---|
| **Driver** | Enter & receive ticket · Exit & pay · See availability |
| **Gate attendant / kiosk** | Issue ticket · Scan ticket · Collect payment |
| **Admin** | Add floors/spots · Change pricing · View occupancy |
| **Display board** (system actor) | Subscribe to availability changes |

```mermaid
flowchart LR
    D([Driver]) --> P[Park vehicle]
    D --> U[Unpark and pay]
    D --> V[View availability]
    A([Admin]) --> C[Configure floors and pricing]
    A --> O[View occupancy]
    P -.-> T[(Issue Ticket)]
    U -.-> F[(Compute Fee)]
```

## 4. Core entities & relationships

```mermaid
classDiagram
    class ParkingLot {
        -List~ParkingFloor~ floors
        -Dict active_tickets
        +park(Vehicle) Ticket
        +unpark(ticket_id) Receipt
        +subscribe(listener)
    }
    class ParkingFloor {
        +int level
        +List~ParkingSpot~ spots
    }
    class ParkingSpot {
        +SpotType type
        +Vehicle vehicle
        +can_fit(Vehicle) bool
    }
    class Vehicle {
        +plate
        +VehicleType type
    }
    class Ticket {
        +id
        +entry_time
    }
    class Receipt {
        +fee
        +exit_time
    }
    class SpotAllocationStrategy {
        <<interface>>
        +choose(floors, vehicle) ParkingSpot
    }
    class PricingStrategy {
        <<interface>>
        +fee(ticket, exit_time) float
    }
    class AvailabilityListener {
        <<interface>>
        +on_change(free)
    }
    ParkingLot "1" *-- "many" ParkingFloor
    ParkingFloor "1" *-- "many" ParkingSpot
    ParkingLot o-- SpotAllocationStrategy
    ParkingLot o-- PricingStrategy
    ParkingLot o-- AvailabilityListener
    Ticket --> Vehicle
    Ticket --> ParkingSpot
    Receipt --> Ticket
    SpotAllocationStrategy <|.. BestFitNearestStrategy
    SpotAllocationStrategy <|.. LowestFloorFirstStrategy
    PricingStrategy <|.. HourlyPricing
    PricingStrategy <|.. DailyCapPricing
    DailyCapPricing o-- PricingStrategy : wraps
    AvailabilityListener <|.. DisplayBoard
```

**Responsibilities (SRP view)**

| Class | Single responsibility |
|---|---|
| `Vehicle` | Immutable identity (plate + type) |
| `ParkingSpot` | Knows its type and whether a given vehicle fits |
| `ParkingFloor` | Owns a group of spots; reports its own free counts |
| `SpotAllocationStrategy` | *Which* spot to pick (policy) |
| `PricingStrategy` | *How much* to charge (policy) |
| `ParkingLot` | Orchestrates park/unpark atomically; owns tickets and the lock |
| `DisplayBoard` | Presents availability; knows nothing about tickets |

## 5. Design decisions & patterns

| Decision | Choice | Why | Rejected alternative |
|---|---|---|---|
| Spot selection | **[Strategy](../04-behavioral-patterns/03-strategy.md)** `SpotAllocationStrategy` | Policies change (nearest-to-exit, lowest floor, best-fit). Swap without touching the lot. | `if/elif` in `park()` → violates Open/Closed |
| Pricing | **[Strategy](../04-behavioral-patterns/03-strategy.md)** `PricingStrategy` | Weekend rates, per-vehicle rates, flat fee are all different algorithms | Fee logic inside `Ticket` → couples data to policy |
| Daily cap | **[Decorator](../03-structural-patterns/04-decorator.md)** `DailyCapPricing(inner)` | Cap composes with *any* base pricing (hourly, flat, surge) | Subclass explosion (`CappedHourly`, `CappedFlat`…) |
| Display board | **[Observer](../04-behavioral-patterns/02-observer.md)** | Lot publishes; boards, mobile apps, analytics subscribe. Lot never learns who listens | Lot calling `board.update()` directly |
| Vehicle types | Enum + compatibility table | A table is data; adding `VAN` is one line | `class Car(Vehicle)`, `class Truck(Vehicle)` with no behaviour differences — **inheritance for the sake of it** |
| Time | Injected `clock` callable | Deterministic tests, no `sleep` | Calling `datetime.now()` inline |
| Concurrency | One `RLock` in `ParkingLot` around *find + reserve* | Simple and provably correct | Locking per spot without a global find step → check-then-act race |

> 💡 **Interview tip:** vehicle subclasses (`Car`, `Bike`) are the classic trap. Ask "what *behaviour* differs?" If the answer is only the size/rate, an **enum + table** is the better model. Only subclass when behaviour differs (e.g. an `ElectricCar` that needs a charger).

**Allocation policy comparison**

| Strategy | Picks | Pros | Cons |
|---|---|---|---|
| `BestFitNearestStrategy` | Smallest compatible size, then lowest floor | Keeps scarce LARGE spots free for trucks | Bikes may be parked far from the exit |
| `LowestFloorFirstStrategy` | Lowest floor first | Fast exit for drivers | A bike may burn a LARGE spot |

## 6. Implementation (Python)

Single file, Python 3.10+. Save as `parking_lot.py` and run `python3 parking_lot.py`.

```python
"""Parking Lot LLD - multi-floor, typed spots, pluggable allocation & pricing."""
from __future__ import annotations

import itertools
import threading
from abc import ABC, abstractmethod
from dataclasses import dataclass
from datetime import datetime, timedelta
from enum import Enum
from math import ceil
from typing import Callable, Optional


# ---------- enums & errors ----------
class VehicleType(Enum):
    MOTORCYCLE = 1
    CAR = 2
    TRUCK = 3


class SpotType(Enum):          # value doubles as "size rank" (smaller = tighter fit)
    SMALL = 1
    MEDIUM = 2
    LARGE = 3


# Which spot sizes can host which vehicle (a bike MAY use a bigger spot if needed)
COMPATIBLE = {
    VehicleType.MOTORCYCLE: {SpotType.SMALL, SpotType.MEDIUM, SpotType.LARGE},
    VehicleType.CAR: {SpotType.MEDIUM, SpotType.LARGE},
    VehicleType.TRUCK: {SpotType.LARGE},
}


class ParkingError(Exception): ...
class ParkingFullError(ParkingError): ...
class InvalidTicketError(ParkingError): ...
class DuplicateVehicleError(ParkingError): ...


# ---------- domain objects ----------
@dataclass(frozen=True)
class Vehicle:
    plate: str
    type: VehicleType


class ParkingSpot:
    def __init__(self, floor: int, number: int, type: SpotType):
        self.floor, self.number, self.type = floor, number, type
        self.vehicle: Optional[Vehicle] = None

    @property
    def id(self) -> str:
        return f"F{self.floor}-{self.type.name[0]}{self.number}"

    def is_free(self) -> bool:
        return self.vehicle is None

    def can_fit(self, v: Vehicle) -> bool:
        return self.is_free() and self.type in COMPATIBLE[v.type]


class ParkingFloor:
    def __init__(self, level: int, layout: dict[SpotType, int]):
        self.level = level
        self.spots: list[ParkingSpot] = []
        n = itertools.count(1)
        for st, count in layout.items():
            self.spots += [ParkingSpot(level, next(n), st) for _ in range(count)]

    def free_count(self) -> dict[SpotType, int]:
        out = {t: 0 for t in SpotType}
        for s in self.spots:
            if s.is_free():
                out[s.type] += 1
        return out


@dataclass
class Ticket:
    id: str
    vehicle: Vehicle
    spot: ParkingSpot
    entry_time: datetime


@dataclass
class Receipt:
    ticket: Ticket
    exit_time: datetime
    fee: float


# ---------- Strategy: spot allocation ----------
class SpotAllocationStrategy(ABC):
    @abstractmethod
    def choose(self, floors: list[ParkingFloor], v: Vehicle) -> Optional[ParkingSpot]: ...


class BestFitNearestStrategy(SpotAllocationStrategy):
    """Tightest spot size first (keep LARGE for trucks), then lowest floor / number."""
    def choose(self, floors, v):
        cands = [s for f in floors for s in f.spots if s.can_fit(v)]
        return min(cands, key=lambda s: (s.type.value, s.floor, s.number), default=None)


class LowestFloorFirstStrategy(SpotAllocationStrategy):
    """Closest to the exit (ground floor) first, regardless of size."""
    def choose(self, floors, v):
        cands = [s for f in floors for s in f.spots if s.can_fit(v)]
        return min(cands, key=lambda s: (s.floor, s.type.value, s.number), default=None)


# ---------- Strategy (+ Decorator): pricing ----------
class PricingStrategy(ABC):
    @abstractmethod
    def fee(self, ticket: Ticket, exit_time: datetime) -> float: ...


class HourlyPricing(PricingStrategy):
    def __init__(self, rates: dict[VehicleType, float], grace_minutes: int = 15):
        self.rates, self.grace = rates, timedelta(minutes=grace_minutes)

    def fee(self, ticket, exit_time):
        dur = exit_time - ticket.entry_time
        if dur <= self.grace:
            return 0.0
        hours = max(1, ceil(dur.total_seconds() / 3600))     # round UP to next hour
        return float(hours * self.rates[ticket.vehicle.type])


class DailyCapPricing(PricingStrategy):
    """Decorator: never charge more than `cap` per started 24h block."""
    def __init__(self, inner: PricingStrategy, cap: float):
        self.inner, self.cap = inner, cap

    def fee(self, ticket, exit_time):
        days = max(1, ceil((exit_time - ticket.entry_time).total_seconds() / 86400))
        return float(min(self.inner.fee(ticket, exit_time), days * self.cap))


# ---------- Observer: availability display ----------
class AvailabilityListener(ABC):
    @abstractmethod
    def on_change(self, free: dict[SpotType, int]) -> None: ...


class DisplayBoard(AvailabilityListener):
    def __init__(self):
        self.last: dict[SpotType, int] = {}

    def on_change(self, free):
        self.last = dict(free)


# ---------- Facade: the lot ----------
class ParkingLot:
    def __init__(self, floors: list[ParkingFloor], allocation: SpotAllocationStrategy,
                 pricing: PricingStrategy, clock: Callable[[], datetime] = datetime.now):
        self.floors, self.allocation, self.pricing, self.clock = floors, allocation, pricing, clock
        self._lock = threading.RLock()
        self._active: dict[str, Ticket] = {}            # ticket id -> ticket
        self._plates: set[str] = set()                  # one vehicle, one ticket
        self._ticket_seq = itertools.count(1)
        self._listeners: list[AvailabilityListener] = []

    def subscribe(self, l: AvailabilityListener) -> None:
        self._listeners.append(l)

    def free_counts(self) -> dict[SpotType, int]:
        with self._lock:
            total = {t: 0 for t in SpotType}
            for f in self.floors:
                for t, c in f.free_count().items():
                    total[t] += c
            return total

    def _notify(self):
        snap = self.free_counts()
        for l in self._listeners:
            l.on_change(snap)

    def park(self, v: Vehicle) -> Ticket:
        with self._lock:                                  # find + reserve must be ATOMIC
            if v.plate in self._plates:
                raise DuplicateVehicleError(v.plate)
            spot = self.allocation.choose(self.floors, v)
            if spot is None:
                raise ParkingFullError(f"no spot for {v.type.name}")
            spot.vehicle = v
            t = Ticket(f"T{next(self._ticket_seq):04d}", v, spot, self.clock())
            self._active[t.id] = t
            self._plates.add(v.plate)
            self._notify()
            return t

    def unpark(self, ticket_id: str) -> Receipt:
        with self._lock:
            t = self._active.pop(ticket_id, None)
            if t is None:
                raise InvalidTicketError(ticket_id)       # unknown or already used
            now = self.clock()
            fee = self.pricing.fee(t, now)
            t.spot.vehicle = None
            self._plates.discard(t.vehicle.plate)
            self._notify()
            return Receipt(t, now, fee)


# ---------- helpers for demo ----------
class FakeClock:
    def __init__(self, start: datetime):
        self.now = start

    def __call__(self) -> datetime:
        return self.now

    def advance(self, **kw):
        self.now += timedelta(**kw)


def build_lot(allocation=None, pricing=None, clock=None) -> ParkingLot:
    floors = [
        ParkingFloor(0, {SpotType.SMALL: 1, SpotType.MEDIUM: 2, SpotType.LARGE: 1}),
        ParkingFloor(1, {SpotType.SMALL: 1, SpotType.MEDIUM: 2, SpotType.LARGE: 1}),
    ]
    pricing = pricing or DailyCapPricing(
        HourlyPricing({VehicleType.MOTORCYCLE: 10, VehicleType.CAR: 40, VehicleType.TRUCK: 100}), cap=300)
    return ParkingLot(floors, allocation or BestFitNearestStrategy(), pricing, clock or datetime.now)


if __name__ == "__main__":
    clock = FakeClock(datetime(2026, 1, 5, 9, 0))
    lot = build_lot(clock=clock)
    board = DisplayBoard()
    lot.subscribe(board)

    bike = lot.park(Vehicle("KA-01-BIKE", VehicleType.MOTORCYCLE))
    car1 = lot.park(Vehicle("KA-02-CAR1", VehicleType.CAR))
    truck = lot.park(Vehicle("KA-03-TRK", VehicleType.TRUCK))
    print("bike ->", bike.spot.id, "| car ->", car1.spot.id, "| truck ->", truck.spot.id)
    print("board:", {k.name: v for k, v in board.last.items()})

    try:
        lot.park(Vehicle("KA-02-CAR1", VehicleType.CAR))
    except DuplicateVehicleError as e:
        print("duplicate rejected:", e)

    clock.advance(minutes=10)
    print("fee (10 min, grace):", lot.unpark(bike.id).fee)
    clock.advance(hours=2, minutes=20)
    r = lot.unpark(car1.id)
    print(f"fee (car, 2h30m -> 3 started hours x 40): {r.fee}")
    clock.advance(hours=30)
    print("fee (truck, 32h40m, capped at 2 days x 300):", lot.unpark(truck.id).fee)

    try:
        lot.unpark(car1.id)
    except InvalidTicketError as e:
        print("reused ticket rejected:", e)

    # Fill up, then show ParkingFull
    for i in range(6):
        try:
            lot.park(Vehicle(f"TRK-{i}", VehicleType.TRUCK))
        except ParkingFullError as e:
            print(f"truck {i}: FULL ({e})")

    # Concurrency: 40 threads race for the remaining spots; no spot may be double-booked
    lot2 = build_lot()
    results, lock = [], threading.Lock()

    def worker(i):
        try:
            t = lot2.park(Vehicle(f"RACE-{i}", VehicleType.CAR))
            with lock:
                results.append(t.spot.id)
        except ParkingFullError:
            pass

    threads = [threading.Thread(target=worker, args=(i,)) for i in range(40)]
    [t.start() for t in threads]
    [t.join() for t in threads]
    print(f"race: {len(results)} cars parked (cap: 2 floors x (2 MEDIUM + 1 LARGE) = 6), "
          f"unique spots = {len(set(results))}")
```

**Demo output (real run):**

```text
bike -> F0-S1 | car -> F0-M2 | truck -> F0-L4
board: {'SMALL': 1, 'MEDIUM': 3, 'LARGE': 1}
duplicate rejected: KA-02-CAR1
fee (10 min, grace): 0.0
fee (car, 2h30m -> 3 started hours x 40): 120.0
fee (truck, 32h40m, capped at 2 days x 300): 600.0
reused ticket rejected: T0002
truck 2: FULL (no spot for TRUCK)
truck 3: FULL (no spot for TRUCK)
truck 4: FULL (no spot for TRUCK)
truck 5: FULL (no spot for TRUCK)
race: 6 cars parked (cap: 2 floors x (2 MEDIUM + 1 LARGE) = 6), unique spots = 6
```

Notes on the output: the truck got `F0-L4` (the only LARGE spot on floor 0). The car got a MEDIUM spot (best fit) rather than a LARGE one. The 10-minute stay is inside the grace window → free. The 32h40m truck stay would be 33 hours × 100 = 3300, but the **decorator caps it** at 2 started days × 300 = 600. The race test proves exactly 6 of 40 racing cars were parked, in 6 distinct spots.

## 7. Concurrency & consistency considerations

- **Check-then-act race.** `choose()` then `spot.vehicle = v` is two steps. Without a lock, two gates can both see spot `F0-M2` free and both assign it. We hold one `RLock` across *choose + reserve + issue ticket*.
- **Why `RLock`?** `park()` calls `_notify()` → `free_counts()`, which re-acquires the lock. A re-entrant lock avoids self-deadlock.
- **Idempotent exit.** `_active.pop(ticket_id, None)` is the single atomic "claim" of a ticket; a double-scan (two kiosks) yields exactly one `Receipt` and one `InvalidTicketError`.
- **Listener callbacks run under the lock** here (simple, consistent snapshot). In production, publish to a queue and notify *outside* the lock so a slow subscriber can't stall gates. See [Observer](../04-behavioral-patterns/02-observer.md).
- **Scaling the lock.** A single lock serialises all gates; for a 5,000-spot lot this is still microseconds. If needed: shard locks per floor, or keep a per-`SpotType` free-list (`deque`) so allocation is O(1) and only the list needs guarding. For a *distributed* lot (many servers), move the spot reservation into the database (`UPDATE … WHERE vehicle_id IS NULL`) — see [optimistic vs pessimistic locking](../../HLD/05-databases/07-transactions-and-isolation.md).
- Related: [Concurrency fundamentals](../05-concurrency/01-concurrency-fundamentals.md).

## 8. Extensibility — "what if the interviewer adds…"

| Follow-up | How the design absorbs it |
|---|---|
| **EV charging spots** | Add `SpotType.EV` (or a `has_charger` flag) and `VehicleType.EV_CAR`; extend the `COMPATIBLE` table (EV car → EV spots, then MEDIUM). Charging billing = a second `PricingStrategy` (per-kWh) combined with a `CompositePricing([parking, charging])`. Allocation strategies are untouched. |
| **Multi-floor / multi-building** | Already floor-aware. For many lots, introduce `ParkingLotRegistry` (Facade) and make `ParkingLot` per building; allocation strategy picks among floors. |
| **Pricing by vehicle type / time of day / surge** | New `PricingStrategy` implementations (`PeakHourPricing`) or wrap with a `Decorator` (`WeekendSurcharge(inner)`). Zero edits to `ParkingLot`. |
| **Reservation** | Add `Reservation` (spot, vehicle, window) and a `RESERVED` state to `ParkingSpot`. `can_fit()` also checks "no reservation overlaps now". Allocation excludes spots reserved in the next N minutes. Needs a hold timeout (a scheduled job releasing no-shows). |
| **Handicapped / VIP spots** | Add attribute to `Vehicle` (permit) and filter in `can_fit`; or an allocation strategy decorator that prefers reserved-category spots. |
| **Lost ticket** | `unpark_by_plate(plate)` using the `_plates` index; charge a flat penalty via a `LostTicketPricing` strategy. |
| **Payments** | Introduce `PaymentProcessor` (ABC) with `CashPayment`, `CardPayment`; `unpark` becomes a two-phase flow (`checkout` → `pay` → `release spot`). |
| **Multiple entry/exit gates** | Add `EntryGate`/`ExitGate` classes delegating to the lot (Facade); thread-safety is already handled. |

## 9. Testing approach

Use `unittest`/`pytest` with the injected `FakeClock`.

| # | Test | Expected |
|---|---|---|
| 1 | Park a bike, car, truck in an empty lot | Spot sizes: SMALL, MEDIUM, LARGE (best-fit) |
| 2 | Park a car when only LARGE spots remain | Car gets a LARGE spot (allowed fallback) |
| 3 | Park a truck when only MEDIUM remain | `ParkingFullError` |
| 4 | Unpark inside grace period (10 min) | Fee `0.0` |
| 5 | Parked 2h01m, car rate 40 | 3 started hours → `120.0` |
| 6 | 40-hour stay with cap 300/day | Fee ≤ 2 × 300 |
| 7 | Redeem the same ticket twice | Second call raises `InvalidTicketError` |
| 8 | Same plate parks twice | `DuplicateVehicleError` |
| 9 | 40 threads, 6 spots | Exactly 6 tickets, 6 unique spots |
| 10 | Display board after park/unpark | Counts equal `lot.free_counts()` |

```python
def test_grace_and_rounding():
    clock = FakeClock(datetime(2026, 1, 5, 9, 0))
    lot = build_lot(clock=clock)
    t = lot.park(Vehicle("X", VehicleType.CAR))
    clock.advance(hours=2, minutes=1)
    assert lot.unpark(t.id).fee == 120.0
```

## 10. Interview Q&A

**1. Why not subclass `Vehicle` into `Car`, `Bike`, `Truck`?**
They differ only in data (size, rate). An enum + lookup table keeps the model small and open to a new type with one line. Subclass only if behaviour differs.

**2. Where does the fee calculation live and why?**
In a `PricingStrategy`. It changes independently from parking mechanics (OCP), and it can be unit-tested with a fake clock. `Ticket` stays a plain record.

**3. What is the time/space complexity of `park()`?**
Time O(S) (S = total spots) since we scan all spots and take the min; space O(1) extra. Optimise to O(1) amortised using one min-heap/deque of free spots per `SpotType`, ordered by `(floor, number)`; best-fit then checks compatible types in size order.

**4. How do you guarantee no two cars get the same spot?**
Make *find + reserve* a single critical section (the lot's lock). Locking only the assignment would still allow a check-then-act race.

**5. Why does a bike get a LARGE spot sometimes — isn't that wasteful?**
Only when nothing smaller is free, and the policy is replaceable. `BestFitNearestStrategy` minimises this waste; a lot could also disallow the fallback by editing the `COMPATIBLE` table.

**6. How would you support 100 lots across a city?**
Each lot is an aggregate with its own lock/state. A `ParkingService` routes by `lot_id`. Persist spot state in a DB with conditional updates for reservation; this is where LLD hands over to HLD ([ticket booking](../../HLD/13-case-studies/19-ticket-booking-bookmyshow.md) has the same seat-hold problem).

**7. How do you handle a lost ticket?**
Look up by plate via `_plates`/DB index, take the entry time from the record, charge penalty pricing. Never trust driver-provided times.

**8. Why inject the clock?**
Determinism. Tests for rounding, grace, and caps run instantly and don't flake around hour boundaries.

**9. How would you implement the pricing "first hour 50, then 30/h"?**
New `TieredPricing` strategy with a list of `(upto_hours, rate)` tiers; plug in unchanged. Decorators remain applicable.

**10. Observer vs polling for the display board?**
Observer gives push updates with no wasted reads and decouples the lot from UI types. Trade-off: callbacks must be cheap or asynchronous, and listener failures must not break `park()`.

**11. What if the system crashes with cars inside?**
In-memory state is lost. Persist tickets (and spot assignment) in a DB; on restart rebuild spots from active tickets. Make ticket creation + spot assignment one transaction.

**12. How would you model "reserved for 30 min" without a scheduler?**
Store `hold_until` on the spot; treat the spot as free if `now > hold_until` (lazy expiry on read). No background job needed.

## 11. Common mistakes / red flags

- ❌ Jumping to code before clarifying the vehicle/spot rules.
- ❌ A class hierarchy of vehicles with empty subclasses.
- ❌ Pricing hard-coded in `unpark()` with `if vehicle == "CAR"` chains.
- ❌ No concurrency story — two gates, one spot.
- ❌ Using `datetime.now()` everywhere, making fee tests impossible.
- ❌ God class `ParkingLot` doing allocation, billing, display, and persistence.
- ❌ Letting a vehicle hold several active tickets or letting tickets be re-used.
- ⚠️ Forgetting to free the spot on every exit path (use one method; avoid scattered `spot.vehicle = None`).

## 12. Level calibration

| Level | What the answer looks like |
|---|---|
| **Mid (SDE-2)** | Correct entities (Lot/Floor/Spot/Vehicle/Ticket), spot-type compatibility, working park/unpark, fee computation. May use `if/else` for pricing but accepts the Strategy suggestion quickly. Mentions a lock when prompted. |
| **Senior** | Volunteers Strategy for allocation & pricing, explains why enum beats vehicle subclasses, injects the clock, identifies the check-then-act race and fixes it, handles lost/duplicate tickets, and proposes O(1) allocation structures. Absorbs EV/reservation follow-ups with small, local changes. |
| **Staff** | Frames aggregate boundaries and consistency (what lives in memory vs DB, conditional updates), discusses multi-lot routing, observability (occupancy metrics), failure recovery, and the evolution path to a service — while keeping the code design tidy. |

## Sources

- Problem list and prompt idea: [ashishps1/awesome-low-level-design](https://github.com/ashishps1/awesome-low-level-design) (paraphrased; design and code are original).
- Background on object-oriented design interview practice: [donnemartin/system-design-primer](https://github.com/donnemartin/system-design-primer) (object-oriented design section).
- Related: [LLD interview framework](../01-foundations/01-how-to-answer-an-lld-interview.md), [Strategy](../04-behavioral-patterns/03-strategy.md), [Observer](../04-behavioral-patterns/02-observer.md).
