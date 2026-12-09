# Design a Ride-Sharing Service (LLD)

> **Difficulty:** Hard · **Frequently reported at:** Uber, Lyft, Ola, Amazon, Microsoft (the classic "design Uber's core classes" question) · **Time budget:** 45–60 min
> **Patterns used:** [Strategy](../04-behavioral-patterns/03-strategy.md) (matching, pricing) · [State](../04-behavioral-patterns/05-state.md) (trip) · [Observer](../04-behavioral-patterns/02-observer.md) (notifications) · [Decorator](../03-structural-patterns/04-decorator.md)-style surge wrapper · [Facade](../03-structural-patterns/05-facade.md)
> **Roadmap topic mapped:** [Roadmap → LLD map](../07-topic-mapping/01-roadmap-to-lld-map.md) · **HLD companion:** [Ride sharing (Uber)](../../HLD/13-case-studies/14-ride-sharing-uber.md), [Proximity service](../../HLD/13-case-studies/15-proximity-service-yelp.md)

## 1. Problem statement & clarifying questions

Design the in-process core of a ride-hailing app: riders request rides, the system **matches** a nearby driver, the **trip** progresses through its lifecycle, a **fare** is computed, and both parties are **notified**.

| Question | Why | Assumption |
|---|---|---|
| Ride types (economy, premium, pool)? | Vehicle filter, pricing multiplier | Economy + premium; no pooling |
| How to choose the driver? | Strategy | Nearest by default; swap in best-rated, ETA-based |
| How is price computed? | Strategy | Base + per-km × vehicle multiplier; **surge** by demand/supply |
| Can a rider/driver cancel? | Terminal states | Before start: yes |
| Real-time location and ETA? | Index, streaming | Location is an attribute we can update; map APIs out of scope |
| Payments, ratings, promos? | Scope | Out of scope (hooks only) |

## 2. Requirements

**Functional:** register drivers and go online/offline; rider requests a ride (pickup, drop, vehicle type); match an available driver within radius; start / complete / cancel trip; compute fare at completion; notify rider and driver on every state change.
**Non-functional:** a driver must never be assigned to two trips; matching/pricing algorithms replaceable at runtime; thread-safe under concurrent requests; clear failure when no driver is found.
**Out of scope:** payments, driver onboarding, maps/ETA, pooling, scheduled rides, real-time streaming (see HLD).

## 3. Actors & use cases

**Actors:** Rider, Driver, Matching engine (system), Notification service.
**Use cases:** request ride · cancel · driver accepts (here: auto-assign) · start trip · end trip & pay · receive updates.

```mermaid
sequenceDiagram
    participant R as Rider
    participant S as RideService
    participant M as MatchingStrategy
    participant D as Driver
    R->>S: request_ride(pickup, drop, type)
    S->>M: rank(pickup, nearby available drivers)
    M-->>S: drivers best-first
    loop until one reserved
        S->>D: try_reserve() (atomic CAS)
    end
    S-->>R: Trip(DRIVER_ASSIGNED) + notify
    R->>S: start / complete
    S-->>R: fare (PricingStrategy)
```

## 4. Core entities & relationships

```mermaid
classDiagram
    class RideService {
        -list drivers
        -MatchingStrategy matching
        -PricingStrategy pricing
        +request_ride() Trip
        +start(trip)
        +complete(trip) float
        +cancel(trip)
    }
    class Driver {
        +status DriverStatus
        +location Location
        +rating
        +try_reserve() bool
        +release()
    }
    class Rider
    class Trip {
        +state TripState
        +fare
        -observers
        +subscribe(o)
    }
    class TripState {
        <<abstract>>
        +assign() start() complete() cancel()
    }
    class MatchingStrategy {
        <<interface>>
        +rank(pickup, drivers)*
    }
    class PricingStrategy {
        <<interface>>
        +fare(ctx)*
    }
    class TripObserver {
        <<interface>>
        +on_update(trip)*
    }
    RideService --> MatchingStrategy
    RideService --> PricingStrategy
    RideService o-- Driver
    RideService ..> Trip : creates
    Trip --> Rider
    Trip --> Driver
    Trip --> TripState
    Trip o-- TripObserver
    TripState <|-- Requested
    TripState <|-- Assigned
    TripState <|-- InProgress
    TripState <|-- Completed
    TripState <|-- Cancelled
    MatchingStrategy <|-- NearestDriver
    MatchingStrategy <|-- BestRatedWithinRadius
    PricingStrategy <|-- DistancePricing
    PricingStrategy <|-- SurgePricing
    SurgePricing o-- PricingStrategy : wraps
```

```mermaid
stateDiagram-v2
    [*] --> REQUESTED
    REQUESTED --> DRIVER_ASSIGNED : driver reserved
    REQUESTED --> CANCELLED : no driver / rider cancels
    DRIVER_ASSIGNED --> IN_PROGRESS : pickup
    DRIVER_ASSIGNED --> CANCELLED : cancel
    IN_PROGRESS --> COMPLETED : drop-off
```

**SRP:** `Driver` owns its own availability (atomic); strategies own *policy*; `Trip` owns lifecycle + observer list; `RideService` orchestrates only.

## 5. Design decisions & patterns

1. **Strategy for matching** ([Strategy](../04-behavioral-patterns/03-strategy.md)). The strategy returns a **ranked list**, not a single driver. Why? Between ranking and reserving, another request may take the best driver; the service simply walks the list until `try_reserve()` succeeds. A "pick one" API would force retry loops inside every strategy.
2. **Strategy + wrapper for pricing.** `DistancePricing` computes the base fare; `SurgePricing` *wraps* it and multiplies by `clamp(demand/supply, 1, cap)`. New promos or night fees are further wrappers ([Decorator](../03-structural-patterns/04-decorator.md) idea) — no `if` ladder.
3. **State for trip lifecycle** ([State](../04-behavioral-patterns/05-state.md)). Illegal transitions (completing before starting, starting a cancelled trip) are rejected by the state object itself, not by scattered checks in the service.
4. **Observer for notifications** ([Observer](../04-behavioral-patterns/02-observer.md)). `Trip._to()` is the *only* place state changes, and it publishes to subscribers. Rider app, driver app, analytics, and fraud checks subscribe independently. Rejected: service calling `notify_rider()` and `notify_driver()` directly — every new consumer would modify the service.
5. **Atomic driver reservation.** `try_reserve()` is a compare-and-set on `status` under a per-driver lock. This is the single point where "no double assignment" is guaranteed, regardless of how many requests run in parallel.
6. **Linear scan vs spatial index.** `_nearby` scans all drivers: O(D). Say out loud that production uses a geohash / quadtree / H3 cell index so lookups are O(drivers in neighbouring cells) — see [Proximity service](../../HLD/13-case-studies/15-proximity-service-yelp.md).
7. **Rejected:** a single `Ride` class with a status enum and giant switch; matching baked into `RideService`.

## 6. Implementation (Python)

```python
"""Ride sharing LLD: Strategy (matching, pricing), State (trip), Observer (notifications)."""
from __future__ import annotations

import itertools
import math
import threading
from abc import ABC, abstractmethod
from dataclasses import dataclass
from enum import Enum


class VehicleType(Enum):
    ECONOMY = 1.0
    PREMIUM = 1.8  # fare multiplier


class DriverStatus(Enum):
    OFFLINE = "offline"
    AVAILABLE = "available"
    ON_TRIP = "on_trip"


class NoDriverAvailableError(Exception): ...
class IllegalTransitionError(Exception): ...


@dataclass(frozen=True)
class Location:
    lat: float
    lon: float

    def km_to(self, other: "Location") -> float:  # haversine
        p1, p2 = math.radians(self.lat), math.radians(other.lat)
        dphi, dl = p2 - p1, math.radians(other.lon - self.lon)
        a = math.sin(dphi / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
        return 6371 * 2 * math.asin(math.sqrt(a))


class Driver:
    def __init__(self, name: str, loc: Location, vehicle: VehicleType, rating: float) -> None:
        self.name, self.location, self.vehicle, self.rating = name, loc, vehicle, rating
        self.status = DriverStatus.OFFLINE
        self._lock = threading.Lock()

    def go_online(self) -> None:
        with self._lock:
            self.status = DriverStatus.AVAILABLE

    def try_reserve(self) -> bool:
        """Atomic compare-and-set AVAILABLE -> ON_TRIP; prevents two riders getting one driver."""
        with self._lock:
            if self.status is DriverStatus.AVAILABLE:
                self.status = DriverStatus.ON_TRIP
                return True
            return False

    def release(self) -> None:
        with self._lock:
            self.status = DriverStatus.AVAILABLE

    def __repr__(self) -> str:
        return self.name


@dataclass
class Rider:
    name: str


# ------------------------------------------------------- Strategy: driver matching
class MatchingStrategy(ABC):
    @abstractmethod
    def rank(self, pickup: Location, candidates: list[Driver]) -> list[Driver]:
        """Return candidates best-first."""


class NearestDriver(MatchingStrategy):
    def rank(self, pickup, candidates):
        return sorted(candidates, key=lambda d: d.location.km_to(pickup))


class BestRatedWithinRadius(MatchingStrategy):
    def rank(self, pickup, candidates):
        return sorted(candidates, key=lambda d: (-d.rating, d.location.km_to(pickup)))


# ------------------------------------------------------- Strategy: pricing
@dataclass
class FareContext:
    distance_km: float
    vehicle: VehicleType
    demand: int  # open requests nearby
    supply: int  # available drivers nearby


class PricingStrategy(ABC):
    @abstractmethod
    def fare(self, ctx: FareContext) -> float: ...


class DistancePricing(PricingStrategy):
    def __init__(self, base: float = 40.0, per_km: float = 12.0) -> None:
        self.base, self.per_km = base, per_km

    def fare(self, ctx):
        return (self.base + self.per_km * ctx.distance_km) * ctx.vehicle.value


class SurgePricing(PricingStrategy):  # decorates another strategy
    def __init__(self, inner: PricingStrategy, cap: float = 3.0) -> None:
        self.inner, self.cap = inner, cap

    def fare(self, ctx):
        ratio = ctx.demand / max(ctx.supply, 1)
        surge = min(self.cap, max(1.0, ratio))
        return self.inner.fare(ctx) * surge


# ------------------------------------------------------- State: trip lifecycle
class TripState(ABC):
    name = "?"

    def assign(self, t: "Trip", d: Driver): raise IllegalTransitionError(f"{self.name}: assign")
    def start(self, t: "Trip"): raise IllegalTransitionError(f"{self.name}: start")
    def complete(self, t: "Trip"): raise IllegalTransitionError(f"{self.name}: complete")
    def cancel(self, t: "Trip"): raise IllegalTransitionError(f"{self.name}: cancel")


class Requested(TripState):
    name = "REQUESTED"
    def assign(self, t, d): t.driver = d; t._to(Assigned())
    def cancel(self, t): t._to(Cancelled())


class Assigned(TripState):
    name = "DRIVER_ASSIGNED"
    def start(self, t): t._to(InProgress())
    def cancel(self, t): t._to(Cancelled())


class InProgress(TripState):
    name = "IN_PROGRESS"
    def complete(self, t): t._to(Completed())


class Completed(TripState):
    name = "COMPLETED"


class Cancelled(TripState):
    name = "CANCELLED"


# ------------------------------------------------------- Observer
class TripObserver(ABC):
    @abstractmethod
    def on_update(self, trip: "Trip") -> None: ...


class PrintNotifier(TripObserver):
    def __init__(self, who: str) -> None:
        self.who = who

    def on_update(self, trip):
        print(f"   [notify {self.who}] trip {trip.id} -> {trip.state.name}")


class Trip:
    _ids = itertools.count(1)

    def __init__(self, rider: Rider, pickup: Location, drop: Location, vehicle: VehicleType) -> None:
        self.id = next(Trip._ids)
        self.rider, self.pickup, self.drop, self.vehicle = rider, pickup, drop, vehicle
        self.driver: Driver | None = None
        self.fare = 0.0
        self.state: TripState = Requested()
        self._observers: list[TripObserver] = []
        self._lock = threading.RLock()

    def subscribe(self, o: TripObserver) -> None:
        self._observers.append(o)

    def _to(self, new: TripState) -> None:
        self.state = new
        for o in list(self._observers):
            o.on_update(self)


# ------------------------------------------------------- service
class RideService:
    def __init__(self, matching: MatchingStrategy, pricing: PricingStrategy, radius_km: float = 5.0) -> None:
        self.matching, self.pricing, self.radius_km = matching, pricing, radius_km
        self._drivers: list[Driver] = []
        self._open_requests = 0
        self._lock = threading.Lock()

    def register(self, d: Driver) -> None:
        self._drivers.append(d)  # a geohash/quadtree index would replace this list at scale

    def _nearby(self, loc: Location, vehicle: VehicleType) -> list[Driver]:
        return [d for d in self._drivers if d.status is DriverStatus.AVAILABLE and d.vehicle is vehicle
                and d.location.km_to(loc) <= self.radius_km]

    def request_ride(self, rider: Rider, pickup: Location, drop: Location, vehicle: VehicleType,
                     observers: list[TripObserver] = ()) -> Trip:
        trip = Trip(rider, pickup, drop, vehicle)
        for o in observers:
            trip.subscribe(o)
        with self._lock:
            self._open_requests += 1
        try:
            for driver in self.matching.rank(pickup, self._nearby(pickup, vehicle)):
                if driver.try_reserve():  # may lose the race to another request -> try next best
                    with trip._lock:
                        trip.state.assign(trip, driver)
                    return trip
            trip.state.cancel(trip)
            raise NoDriverAvailableError(f"no {vehicle.name} driver within {self.radius_km} km")
        finally:
            with self._lock:
                self._open_requests -= 1

    def start(self, trip: Trip) -> None:
        with trip._lock:
            trip.state.start(trip)

    def complete(self, trip: Trip) -> float:
        with trip._lock:
            trip.state.complete(trip)
            ctx = FareContext(trip.pickup.km_to(trip.drop), trip.vehicle,
                              demand=max(self._open_requests, 1), supply=len(self._nearby(trip.pickup, trip.vehicle)) + 1)
            trip.fare = round(self.pricing.fare(ctx), 2)
            trip.driver.location = trip.drop
            trip.driver.release()
            return trip.fare

    def cancel(self, trip: Trip) -> None:
        with trip._lock:
            driver = trip.driver
            trip.state.cancel(trip)
            if driver:
                driver.release()


if __name__ == "__main__":
    here = Location(12.9716, 77.5946)  # Bengaluru
    near, mid, far = Location(12.9750, 77.5990), Location(12.9900, 77.6100), Location(13.3, 77.9)
    d1, d2, d3 = Driver("Asha", near, VehicleType.ECONOMY, 4.6), Driver("Bala", mid, VehicleType.ECONOMY, 4.95), \
        Driver("Chen", far, VehicleType.ECONOMY, 5.0)
    svc = RideService(NearestDriver(), SurgePricing(DistancePricing()))
    for d in (d1, d2, d3):
        svc.register(d)
        d.go_online()
    dest = Location(12.9352, 77.6245)

    t1 = svc.request_ride(Rider("Ravi"), here, dest, VehicleType.ECONOMY, [PrintNotifier("rider"), PrintNotifier("driver")])
    print("NearestDriver picked:", t1.driver, "| far driver (Chen) out of radius, not considered")
    svc.start(t1)
    print("fare:", svc.complete(t1), "| distance km:", round(here.km_to(dest), 2))

    svc.matching = BestRatedWithinRadius()
    t2 = svc.request_ride(Rider("Sita"), here, dest, VehicleType.ECONOMY)
    print("BestRatedWithinRadius picked:", t2.driver)
    svc.cancel(t2)
    print("cancelled; driver status:", t2.driver.status.value, "| trip:", t2.state.name)
    try:
        svc.start(t2)
    except IllegalTransitionError as e:
        print("illegal:", e)

    d1.location = near  # Asha finished far away; bring her back so 2 drivers are in radius
    d2.release()
    results: list[str] = []
    barrier = threading.Barrier(6)

    def rider_thread(i: int) -> None:
        barrier.wait()
        try:
            tr = svc.request_ride(Rider(f"r{i}"), here, dest, VehicleType.ECONOMY)
            results.append(tr.driver.name)
        except NoDriverAvailableError:
            results.append("none")

    ts = [threading.Thread(target=rider_thread, args=(i,)) for i in range(6)]
    [t.start() for t in ts]
    [t.join() for t in ts]
    print("6 concurrent requests, 2 drivers ->", sorted(results))
    try:
        svc.request_ride(Rider("late"), here, dest, VehicleType.PREMIUM)
    except NoDriverAvailableError as e:
        print("premium request:", e)
```

**Demo output (real run):**

```text
   [notify rider] trip 1 -> DRIVER_ASSIGNED
   [notify driver] trip 1 -> DRIVER_ASSIGNED
NearestDriver picked: Asha | far driver (Chen) out of radius, not considered
   [notify rider] trip 1 -> IN_PROGRESS
   [notify driver] trip 1 -> IN_PROGRESS
   [notify rider] trip 1 -> COMPLETED
   [notify driver] trip 1 -> COMPLETED
fare: 102.22 | distance km: 5.18
BestRatedWithinRadius picked: Bala
cancelled; driver status: available | trip: CANCELLED
illegal: CANCELLED: start
6 concurrent requests, 2 drivers -> ['Asha', 'Bala', 'none', 'none', 'none', 'none']
premium request: no PREMIUM driver within 5.0 km
```

Read the output: observers fire on each transition; the 5.18 km fare is ≈ `40 + 12×5.18` — the surge factor is 1.0 because supply ≥ demand; `BestRatedWithinRadius` prefers Bala (4.95) over nearer Asha; with 6 simultaneous requests and 2 drivers, exactly two succeed and four get `none` — no driver is double-booked; no premium vehicle exists, so that request fails cleanly.

## 7. Concurrency & consistency considerations

- **The hot invariant:** one driver ↔ at most one active trip. Enforced by `Driver.try_reserve()` (lock + CAS). Matching reads may be stale (a driver can become unavailable between `_nearby` and `try_reserve`) — that's fine because the CAS is authoritative and we fall through to the next candidate.
- **Per-trip lock** serialises transitions (rider cancels while driver starts). Lock order: trip → driver (never the reverse) to avoid deadlock.
- **Observers run synchronously** here for clarity. In production publish to a queue so a slow push notification cannot hold the trip lock ([HLD: notification system](../../HLD/13-case-studies/09-notification-system.md)).
- **Demand counter** uses its own small lock; surge reads are approximate and that is acceptable.
- **Distributed:** driver locations flow through a geo-sharded index; reservation becomes a conditional write/lease in a store keyed by `driver_id`, with a timeout so a crashed dispatcher doesn't strand a driver. See [HLD: Uber](../../HLD/13-case-studies/14-ride-sharing-uber.md) and [concurrency fundamentals](../05-concurrency/01-concurrency-fundamentals.md).

## 8. Extensibility — "what if the interviewer adds…"

| Follow-up | How the design absorbs it |
|---|---|
| **Driver must accept (timeout, then next driver)** | Add an `OFFERED` state with a deadline; on reject/timeout, release and continue down the same ranked list. |
| **Ride pooling** | A `Trip` holds several `Rider`s; a `PoolMatchingStrategy` ranks *existing* trips by detour; pricing strategy splits fare. |
| **ETA-based matching** | New `MatchingStrategy` calling an `EtaProvider` (Adapter around a maps API). |
| **Scheduled rides** | `ScheduledRequest` queue + a scheduler that creates the `Trip` at T-10 min (see [job scheduler](36-job-scheduler.md)). |
| **Promo codes / wallet** | More `PricingStrategy` wrappers; payment via a `PaymentMethod` factory ([shopping cart](29-online-shopping-cart.md) shows it). |
| **Driver cancellation penalties** | A new observer reacting to `CANCELLED` + `trip.driver` |
| **Different cities/regions** | One `RideService` per region (shard by city), each with its own strategies. |

## 9. Testing approach

| Test | Intent |
|---|---|
| Nearest vs best-rated strategies pick different drivers | Strategy swap |
| 10 threads, 1 driver → exactly 1 trip | Atomic reservation |
| `complete()` before `start()` raises `IllegalTransitionError` | State machine |
| Surge capped at the configured maximum | Pricing wrapper |
| Cancelling an assigned trip frees the driver | Resource release |
| No driver in radius → `NoDriverAvailableError` and trip `CANCELLED` | Failure path |

```python
import threading
import unittest

from ride_sharing import (BestRatedWithinRadius, DistancePricing, Driver, FareContext, IllegalTransitionError, Location,
                          NearestDriver, NoDriverAvailableError, RideService, Rider, SurgePricing, VehicleType)

HERE, DEST = Location(12.97, 77.59), Location(12.93, 77.62)


def svc_with(*drivers, matching=None):
    svc = RideService(matching or NearestDriver(), DistancePricing())
    for d in drivers:
        svc.register(d)
        d.go_online()
    return svc


class RideTests(unittest.TestCase):
    def test_nearest_vs_best_rated(self):
        close = Driver("close", Location(12.971, 77.591), VehicleType.ECONOMY, 4.0)
        star = Driver("star", Location(12.99, 77.61), VehicleType.ECONOMY, 5.0)
        self.assertEqual(svc_with(close, star).request_ride(Rider("r"), HERE, DEST, VehicleType.ECONOMY).driver, close)
        close.release(); star.release()
        self.assertEqual(svc_with(close, star, matching=BestRatedWithinRadius()).request_ride(
            Rider("r"), HERE, DEST, VehicleType.ECONOMY).driver, star)

    def test_never_double_assigns_a_driver(self):
        d = Driver("solo", HERE, VehicleType.ECONOMY, 4.5)
        svc, got, gate = svc_with(d), [], threading.Barrier(10)

        def go():
            gate.wait()
            try:
                got.append(svc.request_ride(Rider("r"), HERE, DEST, VehicleType.ECONOMY))
            except NoDriverAvailableError:
                pass
        ts = [threading.Thread(target=go) for _ in range(10)]
        [t.start() for t in ts]; [t.join() for t in ts]
        self.assertEqual(len(got), 1)

    def test_state_machine_blocks_illegal_moves(self):
        d = Driver("d", HERE, VehicleType.ECONOMY, 4.5)
        svc = svc_with(d)
        t = svc.request_ride(Rider("r"), HERE, DEST, VehicleType.ECONOMY)
        with self.assertRaises(IllegalTransitionError):
            svc.complete(t)  # cannot complete before start

    def test_surge_is_capped(self):
        ctx = FareContext(10, VehicleType.ECONOMY, demand=100, supply=1)
        self.assertEqual(SurgePricing(DistancePricing(), cap=2.0).fare(ctx), 2 * DistancePricing().fare(ctx))


if __name__ == "__main__":
    unittest.main()
```

```text
Ran 4 tests in 0.001s
OK
```

## 10. Interview Q&A

**Q1. How do you guarantee a driver isn't assigned twice?** Make availability transition atomic: `try_reserve()` under the driver's lock (or a conditional write in a DB). Matching is optimistic — rank, then reserve, fall back to the next. O(1) per reservation.

**Q2. Complexity of finding nearby drivers?** Linear scan O(D) here. With a geohash/H3/quadtree grid: O(k) over drivers in the rider's cell and neighbours (k ≈ tens). Updates are O(1) (move between cells).

**Q3. Why return a ranked list from `MatchingStrategy`?** It decouples *policy* (ordering) from *concurrency* (reservation). The service handles races and fallback uniformly for every strategy.

**Q4. How is surge pricing computed and where does it live?** As a `PricingStrategy` wrapper using demand/supply in the pickup area (here a capped ratio). Keeping it a strategy lets you A/B test algorithms and compose it with promos. Production uses smoothed, per-cell multipliers refreshed every few minutes to prevent flapping.

**Q5. State pattern vs enum + switch for trips?** State localises legal transitions and side-effects; adding `OFFERED` touches only neighbouring states. Cost: more classes. For ≤4 states a transition table is also acceptable; pick State when states carry behaviour (notifications, fees).

**Q6. How do you add notifications without changing `RideService`?** Observer: subscribe new listeners to `Trip`. The service stays closed for modification.

**Q7. What if the driver app doesn't respond?** Offer with a timeout (`OFFERED` state + scheduler); on timeout release the driver, penalise acceptance rate, try the next ranked driver. Bounded retries, then fail the request.

**Q8. Observer called under a lock — problem?** Yes: a slow subscriber blocks transitions or can re-enter the service and deadlock. Fix: collect events inside the lock and dispatch after release / via a queue.

**Q9. How would you test matching deterministically?** Inject strategies, fixed coordinates, fake drivers; for concurrency use a barrier-released thread herd and assert on the invariant (unique driver per trip).

**Q10. How to scale to a city with 1M drivers?** Shard by geographic cell; drivers push location every ~4 s into an in-memory geo-index; matching service queries neighbouring cells; reservations via per-driver conditional writes. See [HLD Uber](../../HLD/13-case-studies/14-ride-sharing-uber.md).

## 11. Common mistakes / red flags

- ❌ Inheriting `Rider` and `Driver` from `User` for no behavioural reason (or conversely duplicating fields).
- ❌ Strategy returns one driver, then the service assigns without an atomic check → double assignment.
- ❌ Fare logic inside `Trip`/`Driver`.
- ❌ Status as a free-form string; no enforcement of legal transitions.
- ❌ Notifying by direct calls inside the service (no Observer), or calling observers while holding every lock.
- ❌ Ignoring "no driver found" and cancellation/cleanup of the reserved driver.

## 12. Level calibration

| Level | Expected |
|---|---|
| **Mid** | Rider/Driver/Trip classes, enum statuses, simple nearest-driver loop, price = distance × rate. |
| **Senior** | Strategy for matching *and* pricing, State for trip, Observer, atomic reservation with explanation, cancellation paths, tests with races. |
| **Staff** | Spatial index choice, offer/accept protocol with timeouts, surge stability, idempotent trip creation, event-driven notifications, regional sharding, mapping to the HLD design. |

---

**Sources / further reading (paraphrased):** [ashishps1/awesome-low-level-design](https://github.com/ashishps1/awesome-low-level-design) (ride sharing problem), [donnemartin/system-design-primer](https://github.com/donnemartin/system-design-primer), [H3 hexagonal index](https://h3geo.org/) for spatial indexing.
