# Design a Movie Ticket Booking System (LLD)

> **Difficulty:** Medium–Hard · **Frequently reported at:** Amazon, Flipkart, Uber, Microsoft (BookMyShow-style questions are a staple of LLD rounds) · **Time budget:** 45–60 min
> **Patterns used:** [State](../04-behavioral-patterns/05-state.md) · [Strategy](../04-behavioral-patterns/03-strategy.md) · [Decorator-style composition](../03-structural-patterns/04-decorator.md) (pricing) · [Observer](../04-behavioral-patterns/02-observer.md) (notifications, optional) · [Facade](../03-structural-patterns/05-facade.md) (`BookingService`)
> **Roadmap topic mapped:** [Roadmap → LLD map](../07-topic-mapping/01-roadmap-to-lld-map.md) · **HLD companion:** [Ticket booking (BookMyShow)](../../HLD/13-case-studies/19-ticket-booking-bookmyshow.md)

## 1. Problem statement & clarifying questions

Design the core of an online movie ticket booking platform: browse shows, pick seats, **hold them while paying**, confirm, and cancel — without ever selling the same seat twice.

| Question | Why it matters | Assumption |
|---|---|---|
| Are seats reserved (assigned) or general admission? | Reserved seats = per-seat inventory and locking | Reserved seats |
| How long may a user hold seats while paying? | Drives lock expiry | 5 minutes |
| Multiple seats per booking? Partial success allowed? | Atomicity | 1..N seats, **all-or-nothing** |
| Pricing rules? | Strategy vs hard-coded | Per seat type + weekend surge; pluggable |
| Cancellation and refunds? | Terminal states, compensation | Cancel before show → full refund |
| Scale / concurrency? | One screening is the hot spot | Many users racing for the same seats |

## 2. Requirements

**Functional:** list shows; view live seat map; hold N seats; pay; get confirmation; cancel; holds auto-expire; price depends on seat type and show time.
**Non-functional:** **no double booking** (strict correctness), holds released without manual intervention, contention limited to one show, pluggable pricing/payment, deterministic testability (injectable clock).
**Out of scope:** search/recommendations, theatre admin UI, GST/convenience-fee rules, real payment integration, distributed deployment (see HLD).

## 3. Actors & use cases

**Actors:** customer, payment gateway (external), system timer (expiry sweeper), admin (creates shows — out of scope).
**Use cases:** view seat map → hold seats → pay → receive ticket; cancel; hold expires.

```mermaid
sequenceDiagram
    participant U as User
    participant S as BookingService
    participant SH as Show
    participant G as PaymentGateway
    U->>S: start_booking(seats)
    S->>SH: try_lock(user, seats, ttl)
    SH-->>S: expiry (or SeatUnavailableError)
    S-->>U: Booking(PENDING, amount)
    U->>S: pay(booking)
    S->>G: charge(amount)
    S->>SH: confirm(user, seats)
    alt lock lost in the meantime
        S->>G: refund (compensate)
    else ok
        S-->>U: CONFIRMED
    end
```

## 4. Core entities & relationships

```mermaid
classDiagram
    class Movie { +title +minutes }
    class Seat { +id +SeatType type }
    class ShowSeat {
        +SeatStatus status
        +locked_by
        +lock_expires
    }
    class Show {
        -dict seats
        -Lock lock
        +try_lock(user, ids, ttl)
        +confirm(user, ids)
        +release(user, ids)
    }
    class Booking {
        +BookingState state
        +amount
        +expires
    }
    class BookingState {
        <<abstract>>
        +confirm(b)
        +cancel(b)
        +expire(b)
    }
    class PricingStrategy {
        <<interface>>
        +price(seat, show)*
    }
    class PaymentGateway {
        <<interface>>
        +charge()*
        +refund()*
    }
    class BookingService {
        +start_booking()
        +pay()
        +cancel()
        +sweep_expired()
    }
    Show --> Movie
    Show o-- ShowSeat
    ShowSeat --> Seat
    Booking --> Show
    Booking --> BookingState
    BookingState <|-- Pending
    BookingState <|-- Confirmed
    BookingState <|-- Cancelled
    BookingState <|-- Expired
    PricingStrategy <|-- BasePricing
    PricingStrategy <|-- WeekendSurge
    WeekendSurge o-- PricingStrategy : wraps
    PaymentGateway <|-- FakeGateway
    BookingService --> PricingStrategy
    BookingService --> PaymentGateway
    BookingService --> Booking
```

**Key modelling point:** a physical `Seat` is static; its *availability* is per **show**. Hence `ShowSeat` (seat × show) carries `status`, `locked_by` and `lock_expires`. Confusing the two is a classic red flag.

```mermaid
stateDiagram-v2
    [*] --> PENDING : seats locked
    PENDING --> CONFIRMED : payment ok + lock still valid
    PENDING --> EXPIRED : TTL elapsed
    PENDING --> CANCELLED : user cancels
    CONFIRMED --> CANCELLED : cancel + refund
    CANCELLED --> [*]
    EXPIRED --> [*]
```

## 5. Design decisions & patterns

1. **Seat locking with expiry (the heart of the problem).** Booking is two-phase: *hold* (`AVAILABLE → LOCKED`, with owner and expiry) then *confirm* (`LOCKED → BOOKED`). A hold protects the seat while the user types card details but frees it automatically if they walk away.
2. **Lazy expiry + sweeper.** `_effective_status()` treats an expired `LOCKED` seat as `AVAILABLE` at read/lock time, so **correctness never depends on a background thread**; the `sweep_expired()` job only tidies booking objects. Rejected: a timer per booking (many threads/timers, races between timer and payment).
3. **State pattern for `Booking`** ([State](../04-behavioral-patterns/05-state.md)). Legal transitions live in the state classes; an illegal one (`cancel` an `EXPIRED` booking) raises `IllegalTransitionError`. Replaces `if status == ...` ladders in the service.
4. **Strategy for pricing** ([Strategy](../04-behavioral-patterns/03-strategy.md)). `BasePricing` and `WeekendSurge` implement one interface; `WeekendSurge` *wraps* another strategy ([Decorator](../03-structural-patterns/04-decorator.md) style), so surge × coupon × loyalty compose without a class explosion.
5. **Compensation over distributed transactions.** Charging the card and flipping the seat are two systems. We charge first, then confirm; if confirm fails because the lock expired in between, we **refund** (compensating action). The alternative (confirm then charge) risks selling a seat that is never paid for. See [HLD ticket booking](../../HLD/13-case-studies/19-ticket-booking-bookmyshow.md) and [payment system](../../HLD/13-case-studies/20-payment-system.md).
6. **Facade** — `BookingService` is the single entry point so UI/API code never touches `Show` internals.
7. **Injectable `Clock`** makes expiry deterministic in tests and demos (no `sleep`).

## 6. Implementation (Python)

```python
"""Movie ticket booking: seat locks with expiry, State for booking, Strategy for pricing."""
from __future__ import annotations

import itertools
import threading
from abc import ABC, abstractmethod
from dataclasses import dataclass
from datetime import datetime
from enum import Enum
from typing import Optional


class SeatType(Enum):
    REGULAR = "regular"
    PREMIUM = "premium"


class SeatStatus(Enum):
    AVAILABLE = "available"
    LOCKED = "locked"
    BOOKED = "booked"


class SeatUnavailableError(Exception): ...
class LockExpiredError(Exception): ...
class IllegalTransitionError(Exception): ...
class PaymentFailedError(Exception): ...


class Clock:
    def now(self) -> float:
        import time
        return time.monotonic()


class FakeClock(Clock):
    def __init__(self) -> None:
        self.t = 0.0

    def now(self) -> float:
        return self.t

    def advance(self, seconds: float) -> None:
        self.t += seconds


@dataclass(frozen=True)
class Seat:
    id: str
    type: SeatType = SeatType.REGULAR


@dataclass
class ShowSeat:
    seat: Seat
    status: SeatStatus = SeatStatus.AVAILABLE
    locked_by: Optional[str] = None
    lock_expires: float = 0.0


@dataclass(frozen=True)
class Movie:
    title: str
    minutes: int


# -------------------------------------------------------------- pricing (Strategy)
class PricingStrategy(ABC):
    @abstractmethod
    def price(self, seat: Seat, show: "Show") -> float: ...


class BasePricing(PricingStrategy):
    RATES = {SeatType.REGULAR: 150.0, SeatType.PREMIUM: 300.0}

    def price(self, seat, show):
        return self.RATES[seat.type]


class WeekendSurge(PricingStrategy):  # wraps another strategy -> composable
    def __init__(self, inner: PricingStrategy, factor: float = 1.25) -> None:
        self.inner, self.factor = inner, factor

    def price(self, seat, show):
        base = self.inner.price(seat, show)
        return base * self.factor if show.start.weekday() >= 5 else base


# -------------------------------------------------------------- show: owns seat inventory
class Show:
    def __init__(self, show_id: str, movie: Movie, start: datetime, seats: list[Seat], clock: Clock) -> None:
        self.id, self.movie, self.start, self.clock = show_id, movie, start, clock
        self._seats = {s.id: ShowSeat(s) for s in seats}
        self._lock = threading.Lock()  # one lock per show: contention is limited to one screening

    def _effective_status(self, ss: ShowSeat) -> SeatStatus:
        if ss.status is SeatStatus.LOCKED and ss.lock_expires <= self.clock.now():
            return SeatStatus.AVAILABLE  # lazy expiry: no background thread required for correctness
        return ss.status

    def seat(self, seat_id: str) -> Seat:
        return self._seats[seat_id].seat

    def try_lock(self, user_id: str, seat_ids: list[str], ttl: float) -> float:
        """All-or-nothing hold. Returns the expiry timestamp."""
        with self._lock:
            chosen = []
            for sid in seat_ids:
                ss = self._seats.get(sid)
                if ss is None or self._effective_status(ss) is not SeatStatus.AVAILABLE:
                    raise SeatUnavailableError(sid)
                chosen.append(ss)
            expires = self.clock.now() + ttl
            for ss in chosen:
                ss.status, ss.locked_by, ss.lock_expires = SeatStatus.LOCKED, user_id, expires
            return expires

    def confirm(self, user_id: str, seat_ids: list[str]) -> None:
        with self._lock:
            owned = [self._seats[s] for s in seat_ids]
            if not all(ss.status is SeatStatus.LOCKED and ss.locked_by == user_id
                       and ss.lock_expires > self.clock.now() for ss in owned):
                raise LockExpiredError(",".join(seat_ids))
            for ss in owned:
                ss.status = SeatStatus.BOOKED

    def release(self, user_id: str, seat_ids: list[str]) -> None:
        with self._lock:
            for sid in seat_ids:
                ss = self._seats[sid]
                if ss.locked_by == user_id and ss.status is not SeatStatus.AVAILABLE:
                    ss.status, ss.locked_by, ss.lock_expires = SeatStatus.AVAILABLE, None, 0.0

    def seat_map(self) -> str:
        sym = {SeatStatus.AVAILABLE: "_", SeatStatus.LOCKED: "L", SeatStatus.BOOKED: "X"}
        with self._lock:
            return " ".join(f"{sid}:{sym[self._effective_status(ss)]}" for sid, ss in self._seats.items())


# -------------------------------------------------------------- booking (State pattern)
class BookingState(ABC):
    name = "?"

    def confirm(self, b: "Booking"): raise IllegalTransitionError(f"{self.name} -> confirm")
    def cancel(self, b: "Booking"): raise IllegalTransitionError(f"{self.name} -> cancel")
    def expire(self, b: "Booking"): raise IllegalTransitionError(f"{self.name} -> expire")


class Pending(BookingState):
    name = "PENDING"
    def confirm(self, b): b.state = Confirmed()
    def cancel(self, b): b.state = Cancelled()
    def expire(self, b): b.state = Expired()


class Confirmed(BookingState):
    name = "CONFIRMED"
    def cancel(self, b): b.state = Cancelled()


class Cancelled(BookingState):
    name = "CANCELLED"


class Expired(BookingState):
    name = "EXPIRED"


class Booking:
    _ids = itertools.count(1)

    def __init__(self, user_id: str, show: Show, seat_ids: list[str], amount: float, expires: float) -> None:
        self.id = f"BK{next(Booking._ids)}"
        self.user_id, self.show, self.seat_ids, self.amount, self.expires = user_id, show, seat_ids, amount, expires
        self.state: BookingState = Pending()
        self.lock = threading.Lock()  # serialises transitions of this booking

    @property
    def status(self) -> str:
        return self.state.name


class PaymentGateway(ABC):
    @abstractmethod
    def charge(self, user_id: str, amount: float) -> str: ...
    @abstractmethod
    def refund(self, ref: str) -> None: ...


class FakeGateway(PaymentGateway):
    def __init__(self, fail_for: set[str] = frozenset()) -> None:
        self.fail_for = fail_for

    def charge(self, user_id, amount):
        if user_id in self.fail_for:
            raise PaymentFailedError(user_id)
        return f"txn-{user_id}-{amount:.0f}"

    def refund(self, ref):
        print(f"   [gateway] refunded {ref}")


class BookingService:
    HOLD_SECONDS = 300

    def __init__(self, pricing: PricingStrategy, gateway: PaymentGateway, clock: Clock) -> None:
        self.pricing, self.gateway, self.clock = pricing, gateway, clock
        self._bookings: list[Booking] = []
        self._payments: dict[str, str] = {}

    def start_booking(self, user_id: str, show: Show, seat_ids: list[str]) -> Booking:
        expires = show.try_lock(user_id, seat_ids, self.HOLD_SECONDS)
        amount = sum(self.pricing.price(show.seat(s), show) for s in seat_ids)
        booking = Booking(user_id, show, seat_ids, amount, expires)
        self._bookings.append(booking)
        return booking

    def pay(self, b: Booking) -> Booking:
        with b.lock:
            if self.clock.now() >= b.expires:
                self._expire(b)
                raise LockExpiredError(b.id)
            ref = self.gateway.charge(b.user_id, b.amount)  # may raise PaymentFailedError -> seats stay held until expiry
            try:
                b.show.confirm(b.user_id, b.seat_ids)
            except LockExpiredError:
                self.gateway.refund(ref)  # compensate: we charged but lost the seats
                b.state.expire(b)
                raise
            b.state.confirm(b)
            self._payments[b.id] = ref
            return b

    def cancel(self, b: Booking) -> None:
        with b.lock:
            was_confirmed = isinstance(b.state, Confirmed)
            b.state.cancel(b)  # raises if already cancelled/expired
            b.show.release(b.user_id, b.seat_ids)  # works for LOCKED and BOOKED seats owned by this user
            if was_confirmed:
                self.gateway.refund(self._payments[b.id])

    def _expire(self, b: Booking) -> None:
        if isinstance(b.state, Pending):
            b.state.expire(b)
            b.show.release(b.user_id, b.seat_ids)

    def sweep_expired(self) -> int:
        n = 0
        for b in list(self._bookings):
            if isinstance(b.state, Pending) and self.clock.now() >= b.expires:
                with b.lock:
                    self._expire(b)
                    n += 1
        return n


if __name__ == "__main__":
    clock = FakeClock()
    seats = [Seat(f"A{i}") for i in range(1, 5)] + [Seat(f"P{i}", SeatType.PREMIUM) for i in range(1, 3)]
    show = Show("S1", Movie("Dune 3", 150), datetime(2026, 12, 5, 19, 0), seats, clock)  # a Saturday
    svc = BookingService(WeekendSurge(BasePricing()), FakeGateway(fail_for={"dave"}), clock)

    a = svc.start_booking("alice", show, ["A1", "A2"])
    print("alice holds A1,A2 ->", a.status, f"amount={a.amount}", "|", show.seat_map())
    try:
        svc.start_booking("bob", show, ["A2", "A3"])
    except SeatUnavailableError as e:
        print("bob wanted A2,A3 -> rejected (all-or-nothing), seat:", e, "| A3 still free:", "A3:_" in show.seat_map())
    b = svc.start_booking("bob", show, ["A3"])
    print("alice pays ->", svc.pay(a).status, "|", show.seat_map())

    clock.advance(301)
    print("t+301s sweep expired:", svc.sweep_expired(), "| bob's booking:", b.status, "|", show.seat_map())
    try:
        svc.pay(b)
    except (LockExpiredError, IllegalTransitionError) as e:
        print("bob pays late ->", type(e).__name__)

    d = svc.start_booking("dave", show, ["P1"])
    try:
        svc.pay(d)
    except PaymentFailedError:
        print("dave's card declined; status still", d.status, "(seat held until expiry)")
    svc.cancel(d)
    print("dave cancels ->", d.status, "|", show.seat_map())

    winners: list[str] = []
    barrier = threading.Barrier(8)

    def racer(i: int) -> None:
        barrier.wait()
        try:
            svc.start_booking(f"user{i}", show, ["P2"])
            winners.append(f"user{i}")
        except SeatUnavailableError:
            pass

    threads = [threading.Thread(target=racer, args=(i,)) for i in range(8)]
    [t.start() for t in threads]
    [t.join() for t in threads]
    print("8 racers for P2 -> winners:", len(winners))

    print("alice cancels confirmed booking:")
    svc.cancel(a)
    print("  ", a.status, "|", show.seat_map())
```

**Demo output (real run):**

```text
alice holds A1,A2 -> PENDING amount=375.0 | A1:L A2:L A3:_ A4:_ P1:_ P2:_
bob wanted A2,A3 -> rejected (all-or-nothing), seat: A2 | A3 still free: True
alice pays -> CONFIRMED | A1:X A2:X A3:L A4:_ P1:_ P2:_
t+301s sweep expired: 1 | bob's booking: EXPIRED | A1:X A2:X A3:_ A4:_ P1:_ P2:_
bob pays late -> LockExpiredError
dave's card declined; status still PENDING (seat held until expiry)
dave cancels -> CANCELLED | A1:X A2:X A3:_ A4:_ P1:_ P2:_
8 racers for P2 -> winners: 1
alice cancels confirmed booking:
   [gateway] refunded txn-alice-375
   CANCELLED | A1:_ A2:_ A3:_ A4:_ P1:_ P2:L
```

Notes on the output: bob's request for `A2,A3` is rejected as a whole and `A3` is *not* leaked; after 301 simulated seconds bob's hold is swept to `EXPIRED` and his late payment fails; eight threads racing for `P2` yield exactly **one** winner; cancelling a confirmed booking frees the seats and refunds.

## 7. Concurrency & consistency considerations

- **Check-then-act race.** "Is the seat free? then lock it" must be atomic. `Show.try_lock` does validation *and* mutation of all requested seats under one `threading.Lock`, giving all-or-nothing semantics and no partial holds.
- **Lock granularity.** One lock per `Show` (not global, not per seat). Per-seat locks would allow more parallelism but force ordered acquisition (sort seat ids) to avoid deadlock when two users request overlapping sets. One lock per show is simple and a screening has only a few hundred seats.
- **Booking-level lock** serialises `pay` / `cancel` / `sweep` on the *same* booking (double-click on "Pay" cannot charge twice). Lock order is always `booking.lock → show._lock`, never reverse.
- **Idempotency.** The payment call should carry the booking id as an idempotency key; retries after a timeout must not double-charge.
- **Distributed version.** In production the show's seat state lives in a DB/Redis: lock = `UPDATE ... SET status='LOCKED' WHERE seat_id IN (...) AND (status='AVAILABLE' OR lock_expires < now())` checking affected rows (optimistic), or Redis `SET key NX PX ttl` per seat. TTLs give automatic expiry. Details in the [HLD case study](../../HLD/13-case-studies/19-ticket-booking-bookmyshow.md) and [distributed locking](../../HLD/12-distributed-systems-advanced/05-distributed-locking-and-id-generation.md).
- See [concurrency fundamentals](../05-concurrency/01-concurrency-fundamentals.md) for check-then-act and lock ordering.

## 8. Extensibility — "what if the interviewer adds…"

| Follow-up | How the design absorbs it |
|---|---|
| **Coupons / loyalty discounts** | More `PricingStrategy` decorators (`CouponDiscount(inner, code)`); the service is unchanged. |
| **Food add-ons / convenience fee** | Make a booking contain `LineItem`s; each line priced by its own strategy; or a `FeeDecorator`. |
| **Notifications** (SMS/email on confirm/expiry) | `Booking` state changes publish events to [Observers](../04-behavioral-patterns/02-observer.md); notifier subscribes. |
| **Waitlist for sold-out shows** | On `release`, publish `SeatReleased`; waitlist consumer attempts `try_lock` for the first waiter (queue per show). |
| **Dynamic pricing by occupancy** | New strategy reading `show.occupancy()`; no schema change. |
| **Multi-city / multi-theatre search** | Add `Theatre`, `City` aggregates and an index by (city, movie, date); the booking core stays per-`Show`. |
| **Seat-selection UX (best available N seats)** | A `SeatAllocator` strategy that proposes seat ids; then the normal `try_lock`. |

## 9. Testing approach

| Test | Intent |
|---|---|
| Overlapping request is rejected and leaks nothing | All-or-nothing hold |
| Expired hold is claimable by another user without any sweeper; original payment fails | Lazy expiry + `LockExpiredError` |
| 20 threads race for one seat → exactly 1 winner | Concurrency correctness |
| Weekend price > weekday price | Strategy composition |
| Illegal transitions (cancel expired) raise | State machine |

```python
import threading
import unittest
from datetime import datetime

from movie_booking import (BasePricing, BookingService, FakeClock, FakeGateway, LockExpiredError, Movie, Seat,
                           SeatUnavailableError, Show, WeekendSurge)


def make():
    clock = FakeClock()
    show = Show("S", Movie("M", 100), datetime(2026, 12, 7, 19), [Seat(f"A{i}") for i in range(1, 6)], clock)  # Monday
    return clock, show, BookingService(BasePricing(), FakeGateway(), clock)


class BookingTests(unittest.TestCase):
    def test_hold_is_all_or_nothing(self):
        _, show, svc = make()
        svc.start_booking("u1", show, ["A1"])
        with self.assertRaises(SeatUnavailableError):
            svc.start_booking("u2", show, ["A2", "A1"])
        svc.start_booking("u3", show, ["A2"])  # A2 was not leaked by the failed attempt

    def test_expired_hold_frees_seat_lazily_and_blocks_payment(self):
        clock, show, svc = make()
        b = svc.start_booking("u1", show, ["A1"])
        clock.advance(svc.HOLD_SECONDS + 1)
        svc.start_booking("u2", show, ["A1"])  # no sweeper ran, still allowed
        with self.assertRaises(LockExpiredError):
            svc.pay(b)

    def test_only_one_thread_wins_a_seat(self):
        _, show, svc = make()
        wins, gate = [], threading.Barrier(20)

        def go(i):
            gate.wait()
            try:
                svc.start_booking(f"u{i}", show, ["A3"]); wins.append(i)
            except SeatUnavailableError:
                pass
        ts = [threading.Thread(target=go, args=(i,)) for i in range(20)]
        [t.start() for t in ts]; [t.join() for t in ts]
        self.assertEqual(len(wins), 1)

    def test_weekend_surge_prices(self):
        clock, show, _ = make()
        weekday = WeekendSurge(BasePricing()).price(Seat("A1"), show)
        show.start = datetime(2026, 12, 5, 19)  # Saturday
        self.assertGreater(WeekendSurge(BasePricing()).price(Seat("A1"), show), weekday)


if __name__ == "__main__":
    unittest.main()
```

```text
Ran 4 tests in 0.001s
OK
```

## 10. Interview Q&A

**Q1. How do you prevent two users from booking the same seat?**
Make "check availability + mark locked" a single atomic step (mutex per show here; conditional `UPDATE`/Redis `SET NX` in a distributed system). Confirm only if the lock is still owned by the same user and unexpired. Complexity: O(k) for k seats under the lock.

**Q2. Why a temporary lock instead of booking at payment time?**
Without a hold, two users can both enter payment details and one finds out *after* paying that the seat is gone. A hold gives UX certainty at the cost of temporarily reducing inventory (seats held by abandoners) — mitigate with short TTLs.

**Q3. How do you expire locks?** Lazy evaluation on access (correctness) plus a periodic sweeper (cleanup/metrics). Pure timers per booking scale badly and race with payment; a DB/Redis TTL does it for free in a distributed deployment.

**Q4. Why the State pattern for booking?** The allowed operations differ by state; State localises them and makes illegal transitions impossible to ignore. An enum + `switch` works for 4 states but spreads rules across the service; State classes also let you attach per-state side effects. Trade-off: more classes; for a tiny machine a transition table (`dict[(state, event)] -> state`) is a fine alternative.

**Q5. What if payment succeeds but the seat lock has expired?** Refund (compensating transaction) and tell the user. To shrink the window, extend the TTL when a payment attempt *starts* (e.g. +2 min) or re-lock before charging. This is a mini-saga ([HLD: distributed transactions](../../HLD/12-distributed-systems-advanced/02-distributed-transactions-saga-2pc.md)).

**Q6. Per-show lock vs per-seat locks?** Per-show: simpler, no deadlock risk; throughput bounded by one screening's request rate (fine). Per-seat: higher parallelism; must sort seat ids before locking to avoid lock-ordering deadlocks; more memory. Choose per-show unless profiling says otherwise.

**Q7. How would you scale during a blockbuster release?** Shard by `show_id`; a virtual waiting room throttles traffic; read seat maps from cache but **always** validate at lock time; return 409 for conflicts. See the [HLD case study](../../HLD/13-case-studies/19-ticket-booking-bookmyshow.md).

**Q8. How is pricing extended without modifying `BookingService`?** New `PricingStrategy` implementations or wrappers (Open/Closed). Complexity O(k) per booking.

**Q9. How do you make `pay` idempotent?** Use the booking id as the gateway idempotency key and guard transitions with the booking lock/state: a second `pay` finds `CONFIRMED` and raises/returns the existing result instead of charging again.

**Q10. Why inject a Clock?** Tests can jump 5 minutes instantly; no flaky sleeps; also supports time-travel debugging.

## 11. Common mistakes / red flags

- ❌ Modelling availability on `Seat` instead of `ShowSeat` (same seat is free for the 6 pm show and taken for the 9 pm show).
- ❌ Check-then-act without a lock ("if seat.free: seat.free = False").
- ❌ Locking seats one by one without rollback → partial holds leak seats.
- ❌ Relying only on a background thread for expiry (stale holds block sales if it dies).
- ❌ Charging the card *before* verifying the hold is still valid, with no refund path.
- ❌ A global lock for the whole system.

## 12. Level calibration

| Level | Expected |
|---|---|
| **Mid** | Correct entities (Movie, Theatre, Show, Seat, Booking), seat statuses, basic booking flow; mentions "lock the seat while paying". |
| **Senior** | `ShowSeat` insight, atomic all-or-nothing locking with expiry, State machine, Strategy pricing, payment-failure compensation, thread-safety with justified lock granularity, tests via fake clock. |
| **Staff** | Maps in-memory design to DB/Redis conditional updates and TTLs, idempotency keys, waiting room / load shedding, hot-show sharding, consistency of cached seat maps, SLOs for hold-to-confirm. |

---

**Sources / further reading (paraphrased):** [ashishps1/awesome-low-level-design](https://github.com/ashishps1/awesome-low-level-design) (movie ticket booking problem), [donnemartin/system-design-primer](https://github.com/donnemartin/system-design-primer) (OOD & concurrency pointers), HLD companion [Ticket booking](../../HLD/13-case-studies/19-ticket-booking-bookmyshow.md).
