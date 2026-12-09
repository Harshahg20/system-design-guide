# Design a Hotel Management System (LLD)

> **Difficulty:** Medium · **Frequently reported at:** Amazon, Microsoft, Oracle, MakeMyTrip/Booking-style OOD rounds · **Time budget:** 45 min
> **Patterns used:** [Strategy](../04-behavioral-patterns/03-strategy.md) + [Decorator](../03-structural-patterns/04-decorator.md) (nightly pricing), [State](../04-behavioral-patterns/05-state.md) (booking & room), [Facade](../03-structural-patterns/05-facade.md) (`Hotel`), [Observer](../04-behavioral-patterns/02-observer.md) (housekeeping, optional)
> **Roadmap topic mapped:** inventory & availability, consistency → [roadmap → LLD map](../07-topic-mapping/01-roadmap-to-lld-map.md) · compare: [Car rental](./19-car-rental-system.md) · **HLD companion:** [Hotel booking (Airbnb)](../../HLD/13-case-studies/29-hotel-booking-airbnb.md)

## 1. Problem statement & clarifying questions

Design a hotel's reservation and front-desk system: guests book a **room type** for a date range, check in (a physical room is assigned), accrue extra charges, check out and pay; housekeeping tracks room readiness.

| Question | Why it matters | Assumed answer |
|---|---|---|
| Book a *specific room* or a *room type*? | Core allocation model | **Type** (hotel-style); room assigned at check-in |
| Granularity? | Overlap logic | **Nights** (check-in day inclusive, check-out day exclusive) |
| Pricing rules? | Strategy | Base rate per type, weekend premium, seasonal multipliers |
| Cancellation / no-shows? | Inventory release | Cancel before arrival; night audit releases no-shows |
| Extra services? | Bill | Folio of charges (minibar, laundry) |
| Overbooking? | Business | Not allowed (extension) |
| Multiple hotels / channels? | Scope | One hotel; channels out of scope |
| Payment? | Scope | Out of scope; produce an invoice |

## 2. Requirements

**Functional**
- Check availability for a room type and stay; quote the price.
- Book, cancel; check in (assign a clean room of the booked type), post charges, check out (invoice), mark rooms clean.
- Night-audit job: mark unclaimed arrivals as no-show to free inventory.

**Non-functional**
- **Never oversell** a room type on any night (even with concurrent bookings).
- Price at booking time is honoured at checkout (rate lock).
- Pluggable pricing; clear room/booking state machines.

**Out of scope:** payments, loyalty, channel managers, multi-property, group blocks, overbooking policy.

## 3. Actors & use cases

| Actor | Use cases |
|---|---|
| Guest | Search/quote, book, cancel |
| Front-desk clerk | Check in, add charges, check out |
| Housekeeping | Mark room clean / out-of-order |
| Revenue manager | Configure rates and seasons |
| System | Night audit (no-shows) |

## 4. Core entities & relationships

```mermaid
classDiagram
    class Hotel {
        -dict rooms
        -dict bookings
        -NightlyRate rates
        +available_count(type, check_in, check_out) int
        +quote(type, check_in, check_out) Decimal
        +book(guest, type, check_in, check_out) Booking
        +cancel(booking_id)
        +check_in(booking_id, today) Room
        +add_charge(booking_id, desc, amount)
        +check_out(booking_id) invoice
        +release_no_shows(today) int
    }
    class Room {
        +number
        +type
        +status
    }
    class Booking {
        +guest
        +room_type
        +check_in
        +check_out
        +status
        +room
        +folio
        +locked_rates
        +nights() list
    }
    class Guest
    class Charge
    class NightlyRate {
        <<interface>>
        +rate(room_type, night) Decimal
    }
    class BaseRate
    class WeekendPremium
    class SeasonalMultiplier
    Hotel o-- Room
    Hotel o-- Booking
    Booking --> Guest
    Booking --> Room : assigned at check-in
    Booking o-- Charge
    Hotel --> NightlyRate
    NightlyRate <|.. BaseRate
    NightlyRate <|.. WeekendPremium
    NightlyRate <|.. SeasonalMultiplier
    WeekendPremium o-- NightlyRate : wraps
    SeasonalMultiplier o-- NightlyRate : wraps
```

```mermaid
stateDiagram-v2
    direction LR
    [*] --> CONFIRMED
    CONFIRMED --> CANCELLED
    CONFIRMED --> NO_SHOW : night audit
    CONFIRMED --> CHECKED_IN
    CHECKED_IN --> CHECKED_OUT
```

Room status cycle: `CLEAN → OCCUPIED → DIRTY → CLEAN` (and `OUT_OF_ORDER`, which removes capacity).

**Responsibilities (SRP):** `Room` = physical state; `Booking` = the contract (type, nights, price lock, folio); `NightlyRate` chain = money; `Hotel` = inventory rules and the lock.

## 5. Design decisions & patterns

### Booking by type: availability = capacity − worst-night demand

Cars are unique (interval overlap per car). Hotel rooms of a type are **fungible**, so the question is: *on every night of the stay, are there fewer bookings of this type than rooms of this type?*

```text
available(type, stay) = capacity(type) − max over nights n of  bookings(type holding inventory on n)
```

Use the **max** across nights (not the sum/average): one sold-out night makes the whole stay unavailable (demo 1: a request for the sold-out night of Mar 4 is rejected, while Mar 5–6 is allowed). Booking holds inventory while `CONFIRMED` or `CHECKED_IN`; `CANCELLED`, `NO_SHOW`, `CHECKED_OUT` release it.

**Why assign the physical room at check-in:** housekeeping delays, maintenance and early/late departures make late binding flexible; it also avoids shuffling bookings when a specific room breaks. Cost: check-in can fail if no clean room is ready (we raise and let staff upgrade/wait).

| Pattern | Where | Why |
|---|---|---|
| [**Strategy**](../04-behavioral-patterns/03-strategy.md) | `NightlyRate` | Pricing varies independently of booking logic |
| [**Decorator**](../03-structural-patterns/04-decorator.md) | `SeasonalMultiplier(WeekendPremium(BaseRate))` | Compose price rules per night; order is explicit |
| **Rate lock (snapshot)** | `Booking.locked_rates` | Guest pays the price quoted at booking even if rates change |
| [**State**](../04-behavioral-patterns/05-state.md) (enum) | `BookingStatus`, `RoomStatus` | Few well-defined transitions with guard checks |
| [**Facade**](../03-structural-patterns/05-facade.md) | `Hotel` | Front-desk API in one place |

Alternative considered: a `(room_type, date) → remaining` **inventory table** decremented on booking (what big OTAs do). It makes availability O(nights) and booking a simple atomic decrement, but cancellations/no-shows must increment correctly. Our "count bookings" approach is easier to reason about and can't drift out of sync; mention the counter table as the scale-up.

## 6. Implementation (Python)

```python
"""Hotel management LLD: book by room TYPE (inventory counting per night), assign a physical room at
check-in, nightly pricing Strategy (decorators), folio/invoice with extra charges."""
from __future__ import annotations

import threading
import uuid
from abc import ABC, abstractmethod
from dataclasses import dataclass, field
from datetime import date, timedelta
from decimal import Decimal
from enum import Enum, auto
from typing import Optional


class RoomType(Enum):
    SINGLE = auto()
    DOUBLE = auto()
    SUITE = auto()


class RoomStatus(Enum):
    CLEAN = auto()
    OCCUPIED = auto()
    DIRTY = auto()  # needs housekeeping after checkout
    OUT_OF_ORDER = auto()


class BookingStatus(Enum):
    CONFIRMED = auto()
    CHECKED_IN = auto()
    CHECKED_OUT = auto()
    CANCELLED = auto()
    NO_SHOW = auto()


class HotelError(Exception): ...


@dataclass
class Room:
    number: str
    type: RoomType
    status: RoomStatus = RoomStatus.CLEAN


@dataclass
class Guest:
    id: str
    name: str


@dataclass
class Charge:
    description: str
    amount: Decimal


@dataclass
class Booking:
    id: str
    guest: Guest
    room_type: RoomType
    check_in: date  # nights are [check_in, check_out): guest leaves on check_out morning
    check_out: date
    status: BookingStatus = BookingStatus.CONFIRMED
    room: Optional[Room] = None
    folio: list[Charge] = field(default_factory=list)
    locked_rates: dict[date, Decimal] = field(default_factory=dict)  # price snapshot taken at booking time

    def nights(self) -> list[date]:
        return [self.check_in + timedelta(days=i) for i in range((self.check_out - self.check_in).days)]

    def holds_inventory(self) -> bool:
        return self.status in (BookingStatus.CONFIRMED, BookingStatus.CHECKED_IN)


# ------------------------------------------------------------------ nightly pricing Strategy + decorators
class NightlyRate(ABC):
    @abstractmethod
    def rate(self, rt: RoomType, night: date) -> Decimal: ...


class BaseRate(NightlyRate):
    TABLE = {RoomType.SINGLE: Decimal("80"), RoomType.DOUBLE: Decimal("120"), RoomType.SUITE: Decimal("300")}

    def rate(self, rt, night):
        return self.TABLE[rt]


class WeekendPremium(NightlyRate):  # Fri & Sat nights cost more
    def __init__(self, inner: NightlyRate, pct: str = "0.20") -> None:
        self.inner, self.pct = inner, Decimal(pct)

    def rate(self, rt, night):
        r = self.inner.rate(rt, night)
        return r * (1 + self.pct) if night.weekday() in (4, 5) else r


class SeasonalMultiplier(NightlyRate):
    def __init__(self, inner: NightlyRate, start: date, end: date, factor: str) -> None:
        self.inner, self.start, self.end, self.factor = inner, start, end, Decimal(factor)

    def rate(self, rt, night):
        r = self.inner.rate(rt, night)
        return r * self.factor if self.start <= night <= self.end else r


# ------------------------------------------------------------------ the hotel
class Hotel:
    def __init__(self, name: str, rooms: list[Room], rates: NightlyRate) -> None:
        self.name, self.rates = name, rates
        self.rooms = {r.number: r for r in rooms}
        self.bookings: dict[str, Booking] = {}
        self._lock = threading.RLock()  # inventory is hotel-wide: availability + insert must be atomic

    def _capacity(self, rt: RoomType) -> int:
        return sum(1 for r in self.rooms.values() if r.type is rt and r.status is not RoomStatus.OUT_OF_ORDER)

    def _booked(self, rt: RoomType, night: date) -> int:
        return sum(1 for b in self.bookings.values() if b.room_type is rt and b.holds_inventory() and night in b.nights())

    def available_count(self, rt: RoomType, check_in: date, check_out: date) -> int:
        """Rooms of this type free on EVERY night in the stay = capacity - worst-night demand."""
        with self._lock:
            nights = [check_in + timedelta(days=i) for i in range((check_out - check_in).days)]
            return self._capacity(rt) - max((self._booked(rt, n) for n in nights), default=0)

    def quote(self, rt: RoomType, check_in: date, check_out: date) -> Decimal:
        return sum((self.rates.rate(rt, check_in + timedelta(days=i)) for i in range((check_out - check_in).days)), Decimal(0))

    def book(self, guest: Guest, rt: RoomType, check_in: date, check_out: date) -> Booking:
        if check_out <= check_in:
            raise HotelError("check-out must be after check-in")
        with self._lock:
            if self.available_count(rt, check_in, check_out) <= 0:
                raise HotelError(f"no {rt.name} room available for {check_in}..{check_out}")
            b = Booking(uuid.uuid4().hex[:6], guest, rt, check_in, check_out)
            b.locked_rates = {n: self.rates.rate(rt, n) for n in b.nights()}  # later rate changes don't hit this guest
            self.bookings[b.id] = b
            return b

    def cancel(self, booking_id: str) -> None:
        with self._lock:
            b = self.bookings[booking_id]
            if b.status is not BookingStatus.CONFIRMED:
                raise HotelError("only CONFIRMED bookings can be cancelled")
            b.status = BookingStatus.CANCELLED

    def check_in(self, booking_id: str, today: date) -> Room:
        """Physical room assigned only now: gives housekeeping/overbooking flexibility."""
        with self._lock:
            b = self.bookings[booking_id]
            if b.status is not BookingStatus.CONFIRMED:
                raise HotelError(f"booking is {b.status.name}")
            if today != b.check_in:
                raise HotelError("not the arrival date")
            room = next((r for r in self.rooms.values() if r.type is b.room_type and r.status is RoomStatus.CLEAN), None)
            if room is None:
                raise HotelError("no clean room ready; offer an upgrade or wait for housekeeping")
            room.status, b.room, b.status = RoomStatus.OCCUPIED, room, BookingStatus.CHECKED_IN
            return room

    def add_charge(self, booking_id: str, description: str, amount: str) -> None:
        with self._lock:
            b = self.bookings[booking_id]
            if b.status is not BookingStatus.CHECKED_IN:
                raise HotelError("charges can only be posted to an in-house guest")
            b.folio.append(Charge(description, Decimal(amount)))

    def check_out(self, booking_id: str) -> tuple[Decimal, list[Charge]]:
        with self._lock:
            b = self.bookings[booking_id]
            if b.status is not BookingStatus.CHECKED_IN:
                raise HotelError("guest is not checked in")
            lines = [Charge(f"Room {b.room.number} night {n}", b.locked_rates[n]) for n in b.nights()]  # type: ignore[union-attr]
            lines += b.folio
            b.status, b.room.status = BookingStatus.CHECKED_OUT, RoomStatus.DIRTY  # type: ignore[union-attr]
            return sum((c.amount for c in lines), Decimal(0)), lines

    def mark_clean(self, room_no: str) -> None:
        with self._lock:
            r = self.rooms[room_no]
            if r.status is RoomStatus.DIRTY:
                r.status = RoomStatus.CLEAN

    def release_no_shows(self, today: date) -> int:
        """Night-audit job: unclaimed confirmed bookings for earlier arrival dates free their inventory."""
        with self._lock:
            n = 0
            for b in self.bookings.values():
                if b.status is BookingStatus.CONFIRMED and b.check_in < today:
                    b.status, n = BookingStatus.NO_SHOW, n + 1
            return n


if __name__ == "__main__":
    rooms = [Room("101", RoomType.SINGLE), Room("102", RoomType.SINGLE),
             Room("201", RoomType.DOUBLE), Room("301", RoomType.SUITE)]
    rates = SeasonalMultiplier(WeekendPremium(BaseRate()), date(2026, 12, 20), date(2026, 12, 31), "1.5")
    hotel = Hotel("Grand Python", rooms, rates)
    d = lambda m, day: date(2026, m, day)
    ann, ben, cat, dev = Guest("g1", "Ann"), Guest("g2", "Ben"), Guest("g3", "Cat"), Guest("g4", "Dev")

    print("== 1. Inventory by type (2 SINGLE rooms) ==")
    print("free SINGLE Mar 2-5:", hotel.available_count(RoomType.SINGLE, d(3, 2), d(3, 5)))
    b1 = hotel.book(ann, RoomType.SINGLE, d(3, 2), d(3, 5))
    b2 = hotel.book(ben, RoomType.SINGLE, d(3, 4), d(3, 7))   # overlaps b1 on night of Mar 4
    print("after 2 overlapping bookings, free Mar 4-5:", hotel.available_count(RoomType.SINGLE, d(3, 4), d(3, 5)))
    for label, (a, b) in {"Mar 4-5": (d(3, 4), d(3, 5)), "Mar 5-6 (b1 left)": (d(3, 5), d(3, 6))}.items():
        try:
            hotel.book(cat, RoomType.SINGLE, a, b)
            print(f"  Cat books SINGLE {label}: OK")
        except HotelError as e:
            print(f"  Cat books SINGLE {label}: rejected -> {e}")

    print("\n== 2. Cancellation frees inventory ==")
    hotel.cancel(b2.id)
    print("free SINGLE Mar 4-5 after Ben cancels:", hotel.available_count(RoomType.SINGLE, d(3, 4), d(3, 5)))

    print("\n== 3. Check-in, extras, checkout, housekeeping ==")
    room = hotel.check_in(b1.id, d(3, 2))
    print(f"Ann checked into room {room.number}")
    hotel.add_charge(b1.id, "Minibar", "12.50")
    hotel.add_charge(b1.id, "Laundry", "20")
    total, lines = hotel.check_out(b1.id)
    for c in lines:
        print(f"  {c.description:<28}{c.amount:>8.2f}")
    print(f"  {'TOTAL':<28}{total:>8.2f}")
    print("room status after checkout:", hotel.rooms[room.number].status.name)
    b3 = hotel.book(dev, RoomType.DOUBLE, d(3, 6), d(3, 7))
    hotel.check_in(b3.id, d(3, 6))
    print("Dev is in the only DOUBLE (201); free DOUBLE rooms that night:", hotel.available_count(RoomType.DOUBLE, d(3, 6), d(3, 7)))
    hotel.mark_clean(room.number)

    print("\n== 4. Pricing: weekend premium and Christmas season (SUITE) ==")
    for label, (a, b) in {"Mon-Wed (Mar 2-4)": (d(3, 2), d(3, 4)), "Fri+Sat (Mar 6-8)": (d(3, 6), d(3, 8)),
                          "Dec 24-26 (season, Thu-Sat)": (d(12, 24), d(12, 27))}.items():
        print(f"  {label:<28}{hotel.quote(RoomType.SUITE, a, b):>9.2f}")

    print("\n== 5. Night audit: no-shows release inventory ==")
    ns = hotel.book(ann, RoomType.SUITE, d(4, 1), d(4, 3))
    print("free SUITE Apr 1-3 before audit:", hotel.available_count(RoomType.SUITE, d(4, 1), d(4, 3)))
    print("no-shows released (Ann's Apr 1 suite + Cat's stale Mar 5 booking):", hotel.release_no_shows(d(4, 2)), "| free after:", hotel.available_count(RoomType.SUITE, d(4, 1), d(4, 3)))

    print("\n== 6. Race: 8 threads book the single SUITE for the same nights ==")
    wins: list[bool] = []

    def go(i: int) -> None:
        try:
            hotel.book(Guest(f"r{i}", f"R{i}"), RoomType.SUITE, d(5, 10), d(5, 12)); wins.append(True)
        except HotelError:
            wins.append(False)

    ts = [threading.Thread(target=go, args=(i,)) for i in range(8)]
    [t.start() for t in ts]; [t.join() for t in ts]
    print("successful bookings:", wins.count(True), "of 8")
```

**Demo output (real run, Python 3.14):**

```text
== 1. Inventory by type (2 SINGLE rooms) ==
free SINGLE Mar 2-5: 2
after 2 overlapping bookings, free Mar 4-5: 0
  Cat books SINGLE Mar 4-5: rejected -> no SINGLE room available for 2026-03-04..2026-03-05
  Cat books SINGLE Mar 5-6 (b1 left): OK

== 2. Cancellation frees inventory ==
free SINGLE Mar 4-5 after Ben cancels: 1

== 3. Check-in, extras, checkout, housekeeping ==
Ann checked into room 101
  Room 101 night 2026-03-02      80.00
  Room 101 night 2026-03-03      80.00
  Room 101 night 2026-03-04      80.00
  Minibar                        12.50
  Laundry                        20.00
  TOTAL                         272.50
room status after checkout: DIRTY
Dev is in the only DOUBLE (201); free DOUBLE rooms that night: 0

== 4. Pricing: weekend premium and Christmas season (SUITE) ==
  Mon-Wed (Mar 2-4)              600.00
  Fri+Sat (Mar 6-8)              720.00
  Dec 24-26 (season, Thu-Sat)   1530.00

== 5. Night audit: no-shows release inventory ==
free SUITE Apr 1-3 before audit: 0
no-shows released (Ann's Apr 1 suite + Cat's stale Mar 5 booking): 2 | free after: 1

== 6. Race: 8 threads book the single SUITE for the same nights ==
successful bookings: 1 of 8
```

## 7. Concurrency & consistency considerations

- **Invariant:** for each `(type, night)`, `holding bookings ≤ capacity`. Availability check and booking insert must be one atomic step → a hotel-wide `RLock` (demo 6: 8 threads race for the single suite → 1 winner). The critical section is microseconds.
- **Finer granularity:** lock per room *type* (bookings of SINGLE and SUITE don't interact). Stays spanning multiple nights still lock only one type. With persistence, lock the `(type, date)` inventory rows in **date order** to avoid deadlocks between overlapping multi-night bookings.
- **DB patterns:** (a) inventory table with `UPDATE … SET remaining = remaining - 1 WHERE type=? AND date=? AND remaining > 0` for each night in one transaction (all-or-nothing); (b) serializable isolation on the count query (retry on serialization failure). → [transactions & isolation](../../HLD/05-databases/07-transactions-and-isolation.md).
- **Check-in assignment** also takes the lock: two clerks must not assign the same clean room.
- **Night audit** is a batch job that mutates statuses – it takes the same lock (or runs as a transaction).
- **Idempotency:** booking requests from a web client should carry an idempotency key so a retry doesn't create two bookings → [idempotent operations](../../HLD/07-asynchronism/04-idempotent-operations.md).

## 8. Extensibility — "what if the interviewer adds…"

| Follow-up | How the design absorbs it |
|---|---|
| **Overbooking (sell 105%)** | `capacity(type)` becomes `capacity × overbook_factor`; handle walk-ins with an upgrade/relocation policy |
| **Late checkout / early check-in fees** | Extra `Charge` lines; `NightlyRate`-like `FeePolicy` |
| **Dynamic pricing by occupancy** | New `NightlyRate` decorator that calls `occupancy(type, night)` |
| **Group bookings / room blocks** | `Booking` with `quantity`; availability uses `quantity` instead of 1 |
| **Specific room requests (sea view)** | Attributes on `Room`; at check-in prefer matching rooms; premium charge |
| **Housekeeping workflow** | Observer: `CHECKED_OUT` event creates a cleaning task; `mark_clean` completes it |
| **Multiple properties** | `Hotel` becomes one instance per property; a `Chain` facade routes by id |
| **Payments / deposits** | Booking `PENDING_PAYMENT` with expiry hold, like ticket booking |
| **Waitlist** | Queue per `(type, night-range)`; promote on cancellation ([Observer](../04-behavioral-patterns/02-observer.md)) |

## 9. Testing approach

1. **Night arithmetic:** a booking Mar 4–5 occupies one night (Mar 4); check-out day is free for the next guest (Mar 5–6 allowed – demo 1).
2. **Worst-night rule:** capacity 2; bookings A (Mar 2–5) and B (Mar 4–7) → Mar 3 free = 1, Mar 4 free = 0, request Mar 3–5 must fail.
3. **Cancel / no-show / checkout** each release inventory; checked-in stays hold it.
4. **Pricing:** weekday, Fri+Sat premium, seasonal overlap (premium × season); rate lock survives a later rate change.
5. **Check-in:** wrong date rejected; no clean room → clear error; assigned room becomes OCCUPIED then DIRTY after checkout; `mark_clean` only from DIRTY.
6. **Folio:** charges only for in-house guests; invoice = nights + extras.
7. **Race:** N threads, 1 room → 1 booking; N threads, N rooms → N bookings.
8. **Out-of-order room** reduces capacity.

## 10. Interview Q&A

| # | Question | Model answer |
|---|---|---|
| 1 | How is hotel availability different from car rental? | Rooms of a type are fungible, so count demand per night against capacity (max over nights) instead of interval-overlap per unit. |
| 2 | Why max over nights? | A stay needs a room on **every** night; the scarcest night decides. |
| 3 | Complexity of availability? | O(nights × bookings) naive; O(nights) with a `(type,date)` counter table; O(log) with segment trees if ranges are huge. |
| 4 | When do you assign the physical room? | At check-in (late binding) – flexible for housekeeping/maintenance; at booking if guests choose rooms. |
| 5 | How do you stop overselling under concurrency? | Atomic check+insert (lock per room type) or atomic conditional decrements in a DB transaction, all nights or none. |
| 6 | How do you model the price? | Strategy + Decorators per night; snapshot into `locked_rates` at booking. |
| 7 | What if rates change after booking? | The guest keeps the locked rates; only new bookings use new rates. |
| 8 | No-shows and cancellations? | Night audit moves unclaimed `CONFIRMED` arrivals to `NO_SHOW` (policy may charge first night); cancel frees inventory immediately. |
| 9 | How to implement overbooking safely? | Raise effective capacity using historical no-show rates; maintain a relocation/upgrade policy and compensation workflow. |
| 10 | How do you scale to millions of searches? | Pre-aggregated inventory per `(property, type, date)` (cache + read replica), search separate from booking; book path re-validates. See [HLD hotel booking](../../HLD/13-case-studies/29-hotel-booking-airbnb.md). |
| 11 | Can state transitions be enforced? | Guard methods check current status (`CONFIRMED → CHECKED_IN` only); for rich behaviour use State classes. |
| 12 | How do you test date logic? | Pass `today` explicitly (no hidden clock); fixed dates; include DST/month/year boundaries. |

## 11. Common mistakes / red flags

- ❌ Booking a specific `Room` object up front, then having no flexibility when it breaks.
- ❌ Counting nights inclusively (`check_out` charged) → double-counted turnover day.
- ❌ Averaging or summing availability across nights instead of taking the minimum/worst night.
- ❌ Recomputing price at checkout from current rates.
- ❌ Check-then-insert without a lock/transaction (oversell).
- ❌ Cancelled and no-show bookings still consuming inventory.
- ❌ Room status as free strings; checkout without marking the room dirty.
- ❌ Floats for money.

## 12. Level calibration

| Level | What the answer looks like |
|---|---|
| **Mid (SDE-2)** | Entities (Hotel, Room, Booking, Guest), search by type and dates, book/cancel, price per night. |
| **Senior** | Type-based inventory with worst-night logic, late room assignment, Strategy/Decorator pricing with rate lock, state guards, lock per type, tests including the race. |
| **Staff** | Inventory-table design with transactions, overbooking economics, channel distribution & consistency, search/booking separation, idempotent APIs, audit trails, reconciliation and revenue management concerns. |

## Sources

- Problem framing: [ashishps1/awesome-low-level-design](https://github.com/ashishps1/awesome-low-level-design) and [donnemartin/system-design-primer](https://github.com/donnemartin/system-design-primer) (paraphrased; code and analysis original).
