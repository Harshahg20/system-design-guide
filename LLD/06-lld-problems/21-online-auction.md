# Design an Online Auction System (LLD)

> **Difficulty:** Medium–Hard · **Frequently reported at:** Amazon, eBay-style marketplaces, Flipkart/Walmart machine-coding rounds · **Time budget:** 60 min
> **Patterns used:** [Observer](../04-behavioral-patterns/02-observer.md) (bid/outbid/won notifications), [Strategy](../04-behavioral-patterns/03-strategy.md) (settlement price), [State](../04-behavioral-patterns/05-state.md) (auction lifecycle), [Command](../04-behavioral-patterns/04-command.md) (bids as immutable records)
> **Roadmap topic mapped:** concurrency control, event notification → [roadmap → LLD map](../07-topic-mapping/01-roadmap-to-lld-map.md) · related: [Notification system](./24-notification-system.md), [Pub-sub](./17-pub-sub-system.md)

## 1. Problem statement & clarifying questions

Design an online auction: sellers list items with a start price and an end time; buyers place increasing bids; when time expires the highest bidder wins. Interested users get notified of important events.

| Question | Why it matters | Assumed answer |
|---|---|---|
| Auction type? | Rules + settlement | English (ascending); optional second-price (eBay-style) |
| Minimum bid increment? | Validation | Fixed (5) – could be tiered |
| Reserve price? | Sale outcome | Optional; below reserve → no sale |
| Anti-sniping? | Fairness | A bid in the last 2 min extends the deadline |
| Proxy ("max") bidding? | Complexity | Supported as an extension |
| Can the seller bid / cancel? | Rules | No self-bidding; cancel only before bids |
| Payments? | Scope | Out of scope (winner + price produced) |
| Scale? | Concurrency focus | Many auctions; hot ones get hundreds of bids per second near the end |

## 2. Requirements

**Functional**
- Create auction (item, seller, start price, reserve, start/end).
- Place bid: validated against status, bidder ≠ seller, ≥ current + increment.
- Automatic close at end time; winner and final price computed; no sale if reserve not met.
- Notify: seller (new bid), previous leader (outbid), winner/seller (result), watchers (lost).
- Anti-sniping extension; proxy bidding; second-price settlement (optional).

**Non-functional**
- **Linearisable bids per auction:** strictly increasing accepted bids; exactly one winner.
- High concurrency on a single hot auction; independent auctions don't block each other.
- Notifications must not slow down or break bidding.
- Deterministic tests (injectable clock).

**Out of scope:** payments/escrow, shipping, fraud detection, search/browse, images.

## 3. Actors & use cases

| Actor | Use cases |
|---|---|
| Seller | Create auction, cancel (no bids), see bids, get notified of sale |
| Bidder | Watch, place bid, set max (proxy) bid, get outbid/won/lost notifications |
| System (scheduler) | Start/close auctions at the right time, send notifications |

## 4. Core entities & relationships

```mermaid
classDiagram
    class Auction {
        -AuctionStatus status
        -list bids
        -datetime end
        -lock
        +place_bid(user, amount) Bid
        +set_max_bid(user, maximum)
        +close_if_due()
        +cancel()
    }
    class Bid {
        +bidder
        +amount
        +at
    }
    class User
    class AuctionListener {
        <<interface>>
        +on_event(event, auction, user, detail)
    }
    class SettlementRule {
        <<interface>>
        +price(highest, runner_up, reserve, increment) Decimal
    }
    class FirstPrice
    class SecondPrice
    class AuctionStatus {
        <<enumeration>>
        SCHEDULED
        ACTIVE
        ENDED
        CANCELLED
    }
    Auction o-- Bid
    Bid --> User
    Auction --> User : seller
    Auction --> AuctionListener : notifies
    Auction --> SettlementRule
    Auction --> AuctionStatus
    SettlementRule <|.. FirstPrice
    SettlementRule <|.. SecondPrice
```

```mermaid
stateDiagram-v2
    [*] --> SCHEDULED
    SCHEDULED --> ACTIVE : start time reached
    SCHEDULED --> CANCELLED : seller cancels
    ACTIVE --> ACTIVE : valid bid (may extend end)
    ACTIVE --> ENDED : end time reached
    ACTIVE --> CANCELLED : cancel (only if no bids)
```

**Responsibilities (SRP):** `Auction` = rules + serialised bid log for *one* item; `Bid` = immutable fact; `SettlementRule` = what the winner pays; listeners = side effects. Auction state is **derived from the clock** (`_refresh_status`) so there is no race between "timer fired" and "bid arrived".

## 5. Design decisions & patterns

| Decision | Rationale | Alternative rejected |
|---|---|---|
| **One lock per auction** | A bid is *validate-then-append*; that pair must be atomic. Independent auctions never contend | Global lock (serialises the whole marketplace); lock-free CAS on highest bid (possible, but the audit log, anti-sniping and proxy logic need a consistent multi-field update) |
| **Append-only bid list** | Immutable audit trail; winner = last element; strictly increasing amounts is a checkable invariant | Mutating a "current highest" field only (loses history, harder to compute runner-up) |
| **Status derived from clock** | `place_bid` first calls `_refresh_status()`: if `now ≥ end` the auction closes *inside the same lock*, so a late bid is rejected even if the scheduler is late | Relying on a timer thread to flip status (bids can sneak in after the deadline) |
| [**Observer**](../04-behavioral-patterns/02-observer.md) | `OUTBID`, `NEW_BID`, `WON`, `SOLD`, `LOST`, `NO_SALE`, `EXTENDED` events | Auction directly calling email/SMS (couples domain to channels) |
| [**Strategy**](../04-behavioral-patterns/03-strategy.md) for settlement | First-price vs second-price share bidding logic | Subclassing `Auction` per type |
| **Proxy bidding** | Hidden maxima fight each other until none can raise (`_proxy_respond`) – each step raises by the minimum increment | Letting users script their own bots |
| **Anti-sniping** | A bid within the window pushes `end` to `now + window` – removes the incentive to bid in the last second | Fixed hard deadline (invites sniping) |

**Settlement example (demo 4):** Ben has a hidden max of 300, Cat 180. Cat's last possible bid is 180, Ben auto-counters 185. Under second-price, Ben pays `runner_up + increment = 185` – not 300.

**Notifications** run inside the lock in this teaching code for simplicity. **Production:** record events inside the lock and dispatch *after* releasing it (or publish to a queue → [pub/sub](./17-pub-sub-system.md), [notification system](./24-notification-system.md)); a slow listener must never delay bids.

## 6. Implementation (Python)

```python
"""Online auction LLD: state machine, bid validation under a per-auction lock, Observer notifications,
anti-sniping extension, proxy (auto) bidding, pluggable settlement price (first vs second price)."""
from __future__ import annotations

import threading
import uuid
from abc import ABC, abstractmethod
from dataclasses import dataclass, field
from datetime import datetime, timedelta
from decimal import Decimal
from enum import Enum, auto
from typing import Callable, Optional


class AuctionStatus(Enum):
    SCHEDULED = auto()
    ACTIVE = auto()
    ENDED = auto()
    CANCELLED = auto()


class AuctionError(Exception): ...


@dataclass(frozen=True)
class User:
    id: str
    name: str


@dataclass(frozen=True)
class Bid:
    bidder: User
    amount: Decimal
    at: datetime


# ------------------------------------------------------------------ Observer
class AuctionListener(ABC):
    @abstractmethod
    def on_event(self, event: str, auction: "Auction", user: User, detail: str) -> None: ...


class RecordingListener(AuctionListener):
    def __init__(self) -> None:
        self.events: list[str] = []
        self._lock = threading.Lock()

    def on_event(self, event, auction, user, detail):
        with self._lock:
            self.events.append(f"{event:<9} -> {user.name:<6} {detail}")


# ------------------------------------------------------------------ settlement Strategy
class SettlementRule(ABC):
    @abstractmethod
    def price(self, highest: Bid, runner_up: Optional[Bid], reserve: Decimal, increment: Decimal) -> Decimal: ...


class FirstPrice(SettlementRule):  # winner pays own bid (classic English auction display)
    def price(self, highest, runner_up, reserve, increment):
        return highest.amount


class SecondPrice(SettlementRule):  # eBay-style: pay runner-up + one increment (never above own max)
    def price(self, highest, runner_up, reserve, increment):
        base = runner_up.amount + increment if runner_up else reserve
        return min(highest.amount, max(base, reserve))


class Auction:
    MIN_INCREMENT = Decimal("5")

    def __init__(self, item: str, seller: User, start_price: Decimal, start: datetime, end: datetime,
                 reserve: Decimal = Decimal(0), settlement: SettlementRule = FirstPrice(),
                 snipe_window: timedelta = timedelta(minutes=2), clock: Callable[[], datetime] = datetime.now) -> None:
        self.id, self.item, self.seller = uuid.uuid4().hex[:6], item, seller
        self.start_price, self.start, self.end, self.reserve = start_price, start, end, reserve
        self.settlement, self.snipe_window, self.clock = settlement, snipe_window, clock
        self.status = AuctionStatus.SCHEDULED
        self.bids: list[Bid] = []  # append-only audit trail, amounts strictly increasing
        self.listeners: list[AuctionListener] = []
        self.watchers: set[User] = set()
        self.max_bids: dict[User, Decimal] = {}  # proxy bidding: user -> hidden maximum
        self.winner: Optional[Bid] = None
        self.final_price: Optional[Decimal] = None
        self._lock = threading.RLock()  # per-auction: auctions never contend with each other

    # -- helpers
    def _emit(self, event: str, user: User, detail: str) -> None:
        for l in self.listeners:
            l.on_event(event, self, user, detail)

    def _refresh_status(self) -> None:
        now = self.clock()
        if self.status is AuctionStatus.SCHEDULED and now >= self.start:
            self.status = AuctionStatus.ACTIVE
        if self.status is AuctionStatus.ACTIVE and now >= self.end:
            self._close()

    @property
    def highest(self) -> Optional[Bid]:
        return self.bids[-1] if self.bids else None

    def minimum_next_bid(self) -> Decimal:
        return self.start_price if not self.bids else self.bids[-1].amount + self.MIN_INCREMENT

    # -- commands
    def watch(self, user: User) -> None:
        self.watchers.add(user)

    def place_bid(self, user: User, amount: Decimal) -> Bid:
        with self._lock:  # validate + append is ONE critical section (check-then-act)
            self._refresh_status()
            if self.status is not AuctionStatus.ACTIVE:
                raise AuctionError(f"auction is {self.status.name}")
            if user == self.seller:
                raise AuctionError("seller cannot bid on own item")
            if amount < self.minimum_next_bid():
                raise AuctionError(f"bid {amount} below minimum {self.minimum_next_bid()}")
            now = self.clock()
            prev = self.highest
            bid = Bid(user, amount, now)
            self.bids.append(bid)
            if self.end - now <= self.snipe_window:  # anti-sniping: late bid extends the deadline
                self.end = now + self.snipe_window
                self._emit("EXTENDED", self.seller, f"new end {self.end:%H:%M:%S}")
            if prev and prev.bidder != user:
                self._emit("OUTBID", prev.bidder, f"by {amount} (was {prev.amount})")
            self._emit("NEW_BID", self.seller, f"{user.name} bid {amount}")
            self._proxy_respond(bid)
            return bid

    def set_max_bid(self, user: User, maximum: Decimal) -> None:
        """Proxy bidding: system raises this user's bid by the minimum needed, up to `maximum`."""
        with self._lock:
            self.max_bids[user] = maximum
            if self.highest is None or self.highest.bidder != user:
                self.place_bid(user, min(maximum, self.minimum_next_bid()))

    def _proxy_respond(self, last: Bid) -> None:
        """Hidden maximums compete until nobody can raise any more (each step adds >= MIN_INCREMENT)."""
        while True:
            leader = self.bids[-1]
            challengers = [(mx, u) for u, mx in self.max_bids.items()
                           if u != leader.bidder and mx >= self.minimum_next_bid()]
            if not challengers or self.status is not AuctionStatus.ACTIVE:
                return
            mx, user = max(challengers, key=lambda c: (c[0], c[1].id))
            counter = min(mx, leader.amount + self.MIN_INCREMENT)
            self.bids.append(Bid(user, counter, self.clock()))
            self._emit("OUTBID", leader.bidder, f"auto-bid by {user.name} to {counter}")

    def _close(self) -> None:
        self.status = AuctionStatus.ENDED
        if not self.bids or self.bids[-1].amount < self.reserve:
            self._emit("NO_SALE", self.seller, "reserve not met" if self.bids else "no bids")
            return
        self.winner = self.bids[-1]
        distinct = [b for b in reversed(self.bids) if b.bidder != self.winner.bidder]
        runner = distinct[0] if distinct else None
        self.final_price = self.settlement.price(self.winner, runner, self.reserve, self.MIN_INCREMENT)
        self._emit("WON", self.winner.bidder, f"{self.item} for {self.final_price}")
        self._emit("SOLD", self.seller, f"{self.item} to {self.winner.bidder.name} for {self.final_price}")
        for w in self.watchers - {self.winner.bidder}:
            self._emit("LOST", w, f"{self.item} sold")

    def close_if_due(self) -> None:  # called by a scheduler thread; idempotent
        with self._lock:
            self._refresh_status()

    def cancel(self) -> None:
        with self._lock:
            if self.bids:
                raise AuctionError("cannot cancel once bids exist")
            self.status = AuctionStatus.CANCELLED


if __name__ == "__main__":
    t0 = datetime(2026, 6, 1, 12, 0, 0)
    now = [t0]
    clock = lambda: now[0]
    seller, ann, ben, cat = User("s", "Sam"), User("a", "Ann"), User("b", "Ben"), User("c", "Cat")

    print("== 1. Normal flow with Observer notifications ==")
    rec = RecordingListener()
    a = Auction("Vintage watch", seller, Decimal(100), t0, t0 + timedelta(hours=1), reserve=Decimal(150), clock=clock)
    a.listeners.append(rec)
    a.watch(cat)
    early = Auction("Not yet", seller, Decimal(10), t0 + timedelta(hours=1), t0 + timedelta(hours=2), clock=clock)
    try:
        early.place_bid(ann, Decimal(10))
    except AuctionError as e:
        print("  bid before start ->", e)
    for who, amt in [(ann, 100), (ben, 110), (ann, 130), (ben, 160)]:
        a.place_bid(who, Decimal(amt))
    for bad, amt in [(seller, 500), (cat, 162)]:
        try:
            a.place_bid(bad, Decimal(amt))
        except AuctionError as e:
            print(f"  rejected ({bad.name}):", e)
    now[0] = t0 + timedelta(hours=1, seconds=1)
    a.close_if_due()
    print("status:", a.status.name, "| winner:", a.winner.bidder.name, "| price:", a.final_price)
    print("\n".join("  " + e for e in rec.events))

    print("\n== 2. Reserve not met ==")
    now[0] = t0
    rec2 = RecordingListener()
    b = Auction("Old phone", seller, Decimal(10), t0, t0 + timedelta(minutes=30), reserve=Decimal(100), clock=clock)
    b.listeners.append(rec2)
    b.place_bid(ann, Decimal(20))
    now[0] = t0 + timedelta(minutes=31)
    b.close_if_due()
    print("  ", rec2.events[-1])
    try:
        b.place_bid(ben, Decimal(500))
    except AuctionError as e:
        print("  late bid ->", e)

    print("\n== 3. Anti-sniping: bid 30s before the end pushes the deadline ==")
    now[0] = t0
    c = Auction("Painting", seller, Decimal(50), t0, t0 + timedelta(minutes=10), clock=clock)
    c.place_bid(ann, Decimal(50))
    now[0] = t0 + timedelta(minutes=9, seconds=30)
    c.place_bid(ben, Decimal(60))
    print("   end moved from 12:10:00 to", f"{c.end:%H:%M:%S}")

    print("\n== 4. Proxy bidding + second-price settlement ==")
    now[0] = t0
    d = Auction("Camera", seller, Decimal(100), t0, t0 + timedelta(hours=1), settlement=SecondPrice(), clock=clock)
    d.place_bid(ann, Decimal(100))
    d.set_max_bid(ben, Decimal(300))      # Ben hides a max of 300; system bids 105 for him
    d.place_bid(ann, Decimal(150))        # Ann bids 150 manually -> Ben auto-counters 155
    d.set_max_bid(cat, Decimal(180))      # Cat's hidden max 180 fights Ben's hidden max 300
    print("   bid ladder:", [(x.bidder.name, int(x.amount)) for x in d.bids])
    now[0] = t0 + timedelta(hours=1, seconds=1)
    d.close_if_due()
    print("   winner:", d.winner.bidder.name, "bid", d.winner.amount, "-> pays second price", d.final_price)

    print("\n== 5. Concurrency: 40 threads bid on one auction ==")
    now[0] = t0
    e = Auction("Guitar", seller, Decimal(10), t0, t0 + timedelta(hours=1), clock=clock)
    users = [User(f"u{i}", f"U{i}") for i in range(40)]
    accepted: list[int] = []
    lk = threading.Lock()

    def go(i: int) -> None:
        for step in range(5):
            amount = Decimal(10 + i * 7 + step * 3)
            try:
                e.place_bid(users[i], amount)
                with lk:
                    accepted.append(int(amount))
            except AuctionError:
                pass

    ts = [threading.Thread(target=go, args=(i,)) for i in range(40)]
    [t.start() for t in ts]; [t.join() for t in ts]
    amounts = [int(b.amount) for b in e.bids]
    print("   some bids accepted (count varies per run):", len(amounts) > 0, "| strictly increasing:", all(x < y for x, y in zip(amounts, amounts[1:])),
          "| highest is max seen:", amounts[-1] == max(accepted))
```

**Demo output (real run, Python 3.14):**

```text
== 1. Normal flow with Observer notifications ==
  bid before start -> auction is SCHEDULED
  rejected (Sam): seller cannot bid on own item
  rejected (Cat): bid 162 below minimum 165
status: ENDED | winner: Ben | price: 160
  NEW_BID   -> Sam    Ann bid 100
  OUTBID    -> Ann    by 110 (was 100)
  NEW_BID   -> Sam    Ben bid 110
  OUTBID    -> Ben    by 130 (was 110)
  NEW_BID   -> Sam    Ann bid 130
  OUTBID    -> Ann    by 160 (was 130)
  NEW_BID   -> Sam    Ben bid 160
  WON       -> Ben    Vintage watch for 160
  SOLD      -> Sam    Vintage watch to Ben for 160
  LOST      -> Cat    Vintage watch sold

== 2. Reserve not met ==
   NO_SALE   -> Sam    reserve not met
  late bid -> auction is ENDED

== 3. Anti-sniping: bid 30s before the end pushes the deadline ==
   end moved from 12:10:00 to 12:11:30

== 4. Proxy bidding + second-price settlement ==
   bid ladder: [('Ann', 100), ('Ben', 105), ('Ann', 150), ('Ben', 155), ('Cat', 160), ('Ben', 165), ('Cat', 170), ('Ben', 175), ('Cat', 180), ('Ben', 185)]
   winner: Ben bid 185 -> pays second price 185

== 5. Concurrency: 40 threads bid on one auction ==
   some bids accepted (count varies per run): True | strictly increasing: True | highest is max seen: True
```

## 7. Concurrency & consistency considerations

- **Critical section** = `_refresh_status` + validation against `minimum_next_bid` + append + proxy responses. Two threads can't both see "highest = 100" and both append 105: the second re-reads inside the lock and is rejected as too low (demo 5 asserts strictly increasing amounts and highest = max accepted).
- **Fairness near the deadline:** acceptance order is lock-acquisition order; tie-break by arrival is therefore consistent. For *distributed* auction servers, route all bids for an auction to a **single owner node/partition** (consistent hashing by auction id) – then the lock is still local; or use a DB row lock/`version` check (optimistic concurrency).
- **Deadline race:** both bid and close are performed under the same lock and both call `_refresh_status`, so "exactly one of {bid accepted, auction closed}" wins at the boundary.
- **Idempotency:** bid requests carry a client id; a retry of an already-accepted bid must not raise the price again. In practice "same bidder + same amount" is rejected by the minimum-increment rule anyway.
- **Closing job** should be idempotent (`close_if_due` is) and safe to run on multiple nodes.
- **Clock source:** use server time, not client time; avoid wall-clock jumps (use UTC; monotonic for in-process timers).
- **Back-pressure:** a hot auction can generate bursts – bound the queue of pending bids at the gateway and shed excess with a clear error.
- Background: [concurrency fundamentals](../05-concurrency/01-concurrency-fundamentals.md).

## 8. Extensibility — "what if the interviewer adds…"

| Follow-up | How the design absorbs it |
|---|---|
| **Buy-it-now** | `buy_now_price`: a bid ≥ it ends the auction immediately via the same `_close` path |
| **Sealed-bid / Vickrey auctions** | New `BidAcceptancePolicy` strategy (bids hidden until close) + `SecondPrice` settlement |
| **Dutch (descending) auction** | Different pricing function over time; first acceptor wins – `AuctionRules` strategy |
| **Tiered increments** (e.g. +1 below 100, +5 above) | `IncrementPolicy` strategy replaces `MIN_INCREMENT` |
| **Bid retraction / fraud** | Bids are append-only; model retractions as compensating records with audit |
| **Scale-out** | Partition by auction id; each auction owned by one node; bids go through a queue to that owner |
| **Email/push/SMS notifications** | More `AuctionListener`s publishing to a notification pipeline |
| **Search / categories** | Separate read model fed by auction events (CQRS style) |
| **Escrow/payment on win** | `WON` event triggers a payment saga; unpaid → offer to the runner-up |

## 9. Testing approach

1. **Validation matrix:** before start, after end, seller bid, below minimum, equal to current, exactly minimum → each yields the expected result.
2. **Lifecycle with `FakeClock`:** SCHEDULED → ACTIVE at start; ENDED at end; late bid rejected without needing a timer.
3. **Events:** exactly one `OUTBID` to the previous leader; no `OUTBID` when the leader raises their own bid; `WON/SOLD/LOST` at close; `NO_SALE` for no bids / reserve not met.
4. **Anti-sniping:** bid at `end − 30s` extends `end` once per bid; bid earlier doesn't.
5. **Proxy bidding ladder:** assert the full sequence (as in demo 4) and the final price under both settlement rules.
6. **Concurrency:** many threads bid on one auction → amounts strictly increasing, winner = max; different auctions in parallel scale.
7. **Cancel rules:** allowed before bids, rejected after.
8. **Idempotent close:** calling `close_if_due` twice emits events once.

## 10. Interview Q&A

| # | Question | Model answer |
|---|---|---|
| 1 | How do you guarantee a bid isn't lost or accepted twice? | Validate-and-append under a per-auction lock (or DB row lock/conditional update). Each accepted bid is appended exactly once; amounts are strictly increasing. |
| 2 | Why per-auction rather than global lock? | Throughput: unrelated auctions shouldn't serialise. Contention is only among bidders of the same item. |
| 3 | How is the end-of-auction race handled? | Status is derived from the clock inside the same critical section as bids; a bid after `end` finds the auction closed. |
| 4 | What does Observer buy you here? | The auction emits domain events; email/SMS/push/analytics subscribe independently. New channel = new listener. |
| 5 | Should notifications run inside the lock? | No in production – queue them (outbox) and send after releasing; slow or failing listeners must not affect bidding. |
| 6 | Complexity of `place_bid`? | O(1) for plain bids; proxy bidding adds O(M) per step for M max-bidders and O(steps) = O((max−current)/increment) in the worst case. |
| 7 | How does proxy bidding work? | Users store a hidden max; after each bid the system repeatedly lets the highest-max challenger outbid the leader by one increment until no max exceeds the current price. |
| 8 | First-price vs second-price? | First: winner pays their bid. Second: winner pays runner-up + increment, encouraging truthful max bids. Strategy object, same bid log. |
| 9 | Anti-sniping – trade-offs? | Fairer, but unpredictable end times; cap total extensions to avoid infinite auctions. |
| 10 | Distributed deployment? | Shard by auction id; single writer per auction (leader), replicate the log; clients get updates through pub/sub/WebSocket. See [WebSockets](../../HLD/03-networking-dns-cdn/05-realtime-communication.md). |
| 11 | How do you prevent shill bidding or bots? | Out of core LLD: rate limit ([rate limiter](./18-rate-limiter.md)), identity checks, anomaly detection, bid history audit. |
| 12 | How do you test deadline logic without sleeping? | Inject a clock; advance it explicitly; test the boundary (`now == end`). |

## 11. Common mistakes / red flags

- ❌ Check-then-act on the highest bid without a lock (lost updates, equal bids both accepted).
- ❌ A global lock, or *no* lock "because Python has the GIL".
- ❌ Relying on a timer thread alone to close – late bids sneak in.
- ❌ Overwriting `current_bid` with no history; can't compute runner-up or audit.
- ❌ Notifying inside the lock via slow I/O; letting a listener exception abort the bid.
- ❌ Allowing the seller to bid or allowing bids lower than increment.
- ❌ Floats for money.
- ❌ Not handling the "no bids / reserve not met" outcome.

## 12. Level calibration

| Level | What the answer looks like |
|---|---|
| **Mid (SDE-2)** | Auction/Bid/User entities, bid validation, winner at end, simple observer or callback. |
| **Senior** | Per-auction lock with the clock-derived state, Observer events, Strategy for settlement, anti-sniping, reserve handling, injectable clock, concurrency test. |
| **Staff** | Distributed ownership/sharding by auction, outbox + notification pipeline, proxy-bidding economics, fraud/abuse handling, payment saga on win, real-time fan-out (WebSockets) and auditability. |

## Sources

- Problem framing: [ashishps1/awesome-low-level-design](https://github.com/ashishps1/awesome-low-level-design) and [donnemartin/system-design-primer](https://github.com/donnemartin/system-design-primer) (paraphrased; code and analysis original).
