# Design a Stock Brokerage / Order-Matching Engine (LLD)

> **Difficulty:** Hard · **Frequently reported at:** Goldman Sachs, Robinhood, Zerodha, Jane Street/HFT-style loops, Amazon (order-book question) · **Time budget:** 60 min
> **Patterns used:** [Observer](../04-behavioral-patterns/02-observer.md) (trades, price alerts) · [Strategy](../04-behavioral-patterns/03-strategy.md) (matching rule / order types) · [Facade](../03-structural-patterns/05-facade.md) (`Brokerage`) · data structures: **heaps** with lazy deletion
> **Roadmap topic mapped:** [Roadmap → LLD map](../07-topic-mapping/01-roadmap-to-lld-map.md) · **HLD companion:** [Stock exchange](../../HLD/13-case-studies/34-stock-exchange.md)

## 1. Problem statement & clarifying questions

Design a brokerage platform where users hold cash and shares, place **buy/sell orders** (limit and market), orders are **matched** by a price-time-priority engine, portfolios are updated, and users get **price alerts**.

| Question | Why | Assumption |
|---|---|---|
| Are we the exchange (matching) or a broker routing to one? | Scope of the matching engine | We implement an in-house matching engine per symbol (that is the interesting LLD) |
| Order types? | Strategy/extensibility | Limit and market; cancel. Stop/IOC/FOK as extensions |
| Matching rule? | Core algorithm | Price-time priority, trade at the **resting** order's price |
| Partial fills? | State | Yes: `NEW → PARTIALLY_FILLED → FILLED` |
| Pre-trade risk? | Prevents negative balances/short selling | Reserve cash for buys, shares for sells; no margin/shorting |
| Alerts? | Observer | "Notify me when ACME ≥ X / ≤ Y", one-shot |
| Money type? | Floats are forbidden | Integer cents |

## 2. Requirements

**Functional:** accounts with cash/holdings; place limit/market orders; cancel; match continuously; execute partial fills; update balances at trade time; publish trades; price alerts; read depth of book.
**Non-functional:** correctness above all (**conservation** of cash and shares); fairness (price-time priority); low-latency matching (`O(log n)` per resting/matched order); thread-safe; extensible order types.
**Out of scope:** margin/derivatives, auctions, circuit breakers, FIX connectivity, persistence/market-data distribution, fees/taxes.

## 3. Actors & use cases

**Actors:** Trader, Matching engine, Market-data subscribers, Risk module, Admin.
**Use cases:** place order · cancel order · view depth/portfolio · subscribe to price alert · receive fill notifications.

```mermaid
sequenceDiagram
    participant T as Trader
    participant B as Brokerage
    participant A as Account (risk)
    participant K as OrderBook
    participant L as Listeners
    T->>B: place(symbol, side, qty, price?)
    B->>A: reserve cash/shares (reject if insufficient)
    B->>K: submit(order)  (under book lock)
    K-->>B: trades (price-time priority)
    B->>A: settle buyer & seller
    B->>L: on_trade(trade) -> price alerts, tape
```

## 4. Core entities & relationships

```mermaid
classDiagram
    class Brokerage {
        +place(acct, symbol, side, qty, price) Order
        +cancel(order) bool
        +add_listener(l)
    }
    class OrderBook {
        -bids heap
        -asks heap
        +submit(order) list~Trade~
        +cancel(order)
        +depth()
    }
    class Order {
        +side +qty +price +seq
        +remaining
        +status OrderStatus
    }
    class Trade { +qty +price +buy +sell }
    class Account {
        +cash
        +holdings
        +reserve(order)
        +settle(order, qty, price)
        +release(order)
    }
    class TradeListener {
        <<interface>>
        +on_trade(trade)*
    }
    class PriceAlertService
    class Alert
    Brokerage o-- OrderBook : one per symbol
    Brokerage o-- TradeListener
    OrderBook o-- Order
    OrderBook ..> Trade : produces
    Order --> Account
    TradeListener <|.. PriceAlertService
    PriceAlertService o-- Alert
```

**SRP:** `OrderBook` = matching only (no money); `Account` = balances & risk reservations; `Brokerage` = orchestration (reserve → match → settle → publish); `PriceAlertService` = one subscriber of the trade stream.

## 5. Design decisions & patterns

1. **Two heaps per book, price-time priority.** Bids: max-heap keyed `(-price, seq)`; asks: min-heap keyed `(price, seq)`. `seq` is a global monotonically increasing arrival number, so equal prices are served FIFO. Top-of-book is `O(1)`, insert/remove `O(log n)`. Alternative: `SortedDict` of price → FIFO deque (O(log P) per level, O(1) within level, easy depth view) — mention it as what real engines approximate (arrays/linked lists per price level).
2. **Lazy cancellation.** `heapq` can't delete from the middle. Cancel flips `status = CANCELLED` (O(1)); stale entries are popped when they surface at the top. Trade-off: memory held until surfacing; mitigate with periodic compaction when stale > 50%.
3. **Trade at the resting price.** An aggressive buy at 10.60 fills at the asks' 10.00 / 10.50; the buyer's reservation at the limit is released and only the execution price is charged ("price improvement").
4. **Market order = IOC limit with a collar.** A market buy becomes a limit at `last × 1.10` that never rests. This gives risk-checkable reservation and protects against fat-finger sweeps (same idea as real exchange collars/protections).
5. **Pre-trade risk reservation in `Account`.** Reserve at placement, settle on each fill, release the unfilled remainder on cancel/IOC. This prevents negative cash/shares with no global lock; `settle()` for buyer and seller run in separate critical sections (never nested) so account locks can't deadlock.
6. **Observer for market data** ([Observer](../04-behavioral-patterns/02-observer.md)). `Brokerage` publishes each `Trade` to `TradeListener`s: price alerts, tape/ticker, portfolio notifier. Alerts fire **outside** the service lock and are one-shot.
7. **Strategy hooks:** order type (`LIMIT`, `MARKET`) and matching algorithm (price-time vs pro-rata) can be extracted behind a `MatchingPolicy`; I kept one concrete rule and noted the seam — avoid speculative abstraction in a 45-minute round.
8. **Rejected:** a single global lock for all symbols (needless contention — books are independent; shard by symbol); floating-point prices.

## 6. Implementation (Python)

```python
"""Stock brokerage LLD: order book (heaps), price-time matching engine, risk checks, Observer price alerts.
Prices are integer cents to avoid float errors."""
from __future__ import annotations

import heapq
import itertools
import threading
from abc import ABC, abstractmethod
from dataclasses import dataclass, field
from enum import Enum
from typing import Callable


class Side(Enum):
    BUY = "BUY"
    SELL = "SELL"


class OrderKind(Enum):
    LIMIT = "LIMIT"
    MARKET = "MARKET"  # implemented as an IOC order with a price collar


class OrderStatus(Enum):
    NEW = "NEW"
    PARTIALLY_FILLED = "PARTIALLY_FILLED"
    FILLED = "FILLED"
    CANCELLED = "CANCELLED"
    REJECTED = "REJECTED"


class RejectedError(Exception): ...


def fmt(cents: int) -> str:
    return f"{cents / 100:.2f}"


@dataclass
class Order:
    id: int
    account: "Account"
    symbol: str
    side: Side
    qty: int
    price: int  # limit price (for MARKET: the collar)
    kind: OrderKind
    seq: int
    remaining: int = 0
    status: OrderStatus = OrderStatus.NEW

    def __post_init__(self) -> None:
        self.remaining = self.qty

    @property
    def active(self) -> bool:
        return self.status in (OrderStatus.NEW, OrderStatus.PARTIALLY_FILLED)


@dataclass(frozen=True)
class Trade:
    symbol: str
    qty: int
    price: int
    buy: Order
    sell: Order


# ---------------------------------------------------------------- accounts & risk
class Account:
    def __init__(self, name: str, cash: int) -> None:
        self.name, self.cash = name, cash
        self.holdings: dict[str, int] = {}
        self.reserved_cash = 0
        self.reserved_shares: dict[str, int] = {}
        self._lock = threading.Lock()

    def reserve(self, o: Order) -> None:
        with self._lock:
            if o.side is Side.BUY:
                need = o.qty * o.price
                if self.cash - self.reserved_cash < need:
                    raise RejectedError(f"{self.name}: insufficient funds (need {fmt(need)})")
                self.reserved_cash += need
            else:
                free = self.holdings.get(o.symbol, 0) - self.reserved_shares.get(o.symbol, 0)
                if free < o.qty:
                    raise RejectedError(f"{self.name}: insufficient shares of {o.symbol}")
                self.reserved_shares[o.symbol] = self.reserved_shares.get(o.symbol, 0) + o.qty

    def settle(self, o: Order, qty: int, trade_price: int) -> None:
        with self._lock:
            if o.side is Side.BUY:
                self.reserved_cash -= qty * o.price  # release what we held at the limit...
                self.cash -= qty * trade_price  # ...pay the (possibly better) execution price
                self.holdings[o.symbol] = self.holdings.get(o.symbol, 0) + qty
            else:
                self.reserved_shares[o.symbol] -= qty
                self.holdings[o.symbol] -= qty
                self.cash += qty * trade_price

    def release(self, o: Order) -> None:  # unfilled remainder of a cancelled/IOC order
        with self._lock:
            if o.side is Side.BUY:
                self.reserved_cash -= o.remaining * o.price
            else:
                self.reserved_shares[o.symbol] -= o.remaining


# ---------------------------------------------------------------- order book + matching
class OrderBook:
    """Bids: max-heap by (price desc, seq asc). Asks: min-heap by (price asc, seq asc) => price-time priority.
    Cancels are lazy: mark CANCELLED, discard when the order reaches the top of the heap."""

    def __init__(self, symbol: str) -> None:
        self.symbol, self.last_price = symbol, None
        self._bids: list[tuple] = []
        self._asks: list[tuple] = []
        self._lock = threading.Lock()

    def _top(self, heap: list) -> Order | None:
        while heap and not heap[0][2].active:
            heapq.heappop(heap)
        return heap[0][2] if heap else None

    def submit(self, o: Order) -> list[Trade]:
        trades: list[Trade] = []
        with self._lock:
            opposite = self._asks if o.side is Side.BUY else self._bids
            while o.remaining > 0:
                best = self._top(opposite)
                if best is None:
                    break
                crosses = o.price >= best.price if o.side is Side.BUY else o.price <= best.price
                if not crosses:
                    break
                qty = min(o.remaining, best.remaining)
                buy, sell = (o, best) if o.side is Side.BUY else (best, o)
                trades.append(Trade(self.symbol, qty, best.price, buy, sell))  # trade at the RESTING price
                self.last_price = best.price
                for x in (o, best):
                    x.remaining -= qty
                    x.status = OrderStatus.FILLED if x.remaining == 0 else OrderStatus.PARTIALLY_FILLED
            if o.remaining > 0:
                if o.kind is OrderKind.MARKET:  # IOC: never rests
                    o.status = OrderStatus.CANCELLED if o.remaining == o.qty else OrderStatus.PARTIALLY_FILLED
                else:
                    key = -o.price if o.side is Side.BUY else o.price
                    heapq.heappush(self._bids if o.side is Side.BUY else self._asks, (key, o.seq, o))
        return trades

    def cancel(self, o: Order) -> bool:
        with self._lock:
            if not o.active:
                return False
            o.status = OrderStatus.CANCELLED
            return True

    def depth(self) -> tuple[list[tuple[int, int]], list[tuple[int, int]]]:
        with self._lock:
            def agg(heap, reverse):
                levels: dict[int, int] = {}
                for _, _, x in heap:
                    if x.active:
                        levels[x.price] = levels.get(x.price, 0) + x.remaining
                return sorted(levels.items(), reverse=reverse)
            return agg(self._bids, True), agg(self._asks, False)


# ---------------------------------------------------------------- Observer: market data / alerts
class TradeListener(ABC):
    @abstractmethod
    def on_trade(self, trade: Trade) -> None: ...


@dataclass
class Alert:
    user: str
    symbol: str
    threshold: int
    above: bool
    callback: Callable[[str], None]


class PriceAlertService(TradeListener):
    def __init__(self) -> None:
        self._alerts: list[Alert] = []
        self._lock = threading.Lock()

    def subscribe(self, alert: Alert) -> None:
        with self._lock:
            self._alerts.append(alert)

    def on_trade(self, t: Trade) -> None:
        with self._lock:
            fired = [a for a in self._alerts if a.symbol == t.symbol
                     and ((a.above and t.price >= a.threshold) or (not a.above and t.price <= a.threshold))]
            for a in fired:
                self._alerts.remove(a)  # one-shot
        for a in fired:  # call back outside the lock
            a.callback(f"{a.user}: {a.symbol} {'>=' if a.above else '<='} {fmt(a.threshold)} (last {fmt(t.price)})")


# ---------------------------------------------------------------- facade
class Brokerage:
    COLLAR = 0.10  # market orders may pay at most +10% / sell at least -10% of last price

    def __init__(self) -> None:
        self._books: dict[str, OrderBook] = {}
        self._ids, self._seq = itertools.count(1), itertools.count(1)
        self._listeners: list[TradeListener] = []
        self.tape: list[Trade] = []
        self._tape_lock = threading.Lock()

    def add_listener(self, l: TradeListener) -> None:
        self._listeners.append(l)

    def book(self, symbol: str) -> OrderBook:
        return self._books.setdefault(symbol, OrderBook(symbol))

    def place(self, acct: Account, symbol: str, side: Side, qty: int, price: int | None = None) -> Order:
        book = self.book(symbol)
        kind = OrderKind.LIMIT if price is not None else OrderKind.MARKET
        if qty <= 0:
            raise RejectedError("qty must be positive")
        if price is None:
            if book.last_price is None:
                raise RejectedError("no reference price for market order")
            price = int(book.last_price * (1 + self.COLLAR if side is Side.BUY else 1 - self.COLLAR))
        order = Order(next(self._ids), acct, symbol, side, qty, price, kind, next(self._seq))
        acct.reserve(order)  # pre-trade risk check (may raise RejectedError)
        trades = book.submit(order)
        for t in trades:
            t.buy.account.settle(t.buy, t.qty, t.price)
            t.sell.account.settle(t.sell, t.qty, t.price)
        if order.kind is OrderKind.MARKET and order.remaining:
            acct.release(order)  # IOC remainder
        with self._tape_lock:
            self.tape.extend(trades)
        for t in trades:
            for l in self._listeners:
                l.on_trade(t)
        return order

    def cancel(self, order: Order) -> bool:
        if self.book(order.symbol).cancel(order):
            order.account.release(order)
            return True
        return False


if __name__ == "__main__":
    bro = Brokerage()
    alerts = PriceAlertService()
    bro.add_listener(alerts)
    alice, bob, carol, dave = (Account(n, 100_000_00) for n in ("alice", "bob", "carol", "dave"))
    bob.holdings["ACME"], carol.holdings["ACME"] = 200, 200
    alerts.subscribe(Alert("dave", "ACME", 1040, True, lambda m: print("   ALERT ->", m)))

    s1 = bro.place(bob, "ACME", Side.SELL, 100, 1000)
    s2 = bro.place(carol, "ACME", Side.SELL, 50, 1050)
    s3 = bro.place(bob, "ACME", Side.SELL, 30, 1050)  # same price as s2, arrives later -> lower priority
    print("book (bids, asks):", bro.book("ACME").depth())
    b1 = bro.place(alice, "ACME", Side.BUY, 120, 1060)
    print(f"alice BUY 120 @10.60 -> {b1.status.value}; trades:",
          [(t.qty, fmt(t.price)) for t in bro.tape])  # fills at resting prices 10.00 then 10.50
    print("book now:", bro.book("ACME").depth(), "| s2:", s2.status.value, s2.remaining, "| s3:", s3.status.value)

    bro.place(alice, "ACME", Side.BUY, 55, 1050)  # 30 left from s2 fill first (time priority), then s3
    print("after second buy -> s2:", s2.status.value, "| s3:", s3.status.value, s3.remaining, "left")
    print("alice cash:", fmt(alice.cash), "holdings:", alice.holdings, "| bob cash:", fmt(bob.cash))

    try:
        bro.place(alice, "ACME", Side.BUY, 100_000, 1000)
    except RejectedError as e:
        print("rejected:", e)
    bid = bro.place(dave, "ACME", Side.BUY, 10, 900)
    print("dave resting bid; reserved cash:", fmt(dave.reserved_cash), "->", end=" ")
    bro.cancel(bid)
    print("after cancel:", fmt(dave.reserved_cash), bid.status.value)

    m = bro.place(dave, "ACME", Side.BUY, 500)  # market order: only what is available fills, rest cancelled (IOC)
    print("market BUY 500 ->", m.status.value, f"filled {m.qty - m.remaining}")

    # concurrency: 8 threads trade at random; money and shares must be conserved
    import random
    random.seed(7)
    traders = [Account(f"t{i}", 1_000_000_00) for i in range(8)]
    for t in traders:
        t.holdings["XYZ"] = 1000
    bro.book("XYZ").last_price = 5000
    total_cash = sum(a.cash for a in traders)

    def worker(acct: Account, rnd: random.Random) -> None:
        for _ in range(300):
            try:
                bro.place(acct, "XYZ", rnd.choice(list(Side)), rnd.randint(1, 20), rnd.randint(4950, 5050))
            except RejectedError:
                pass

    ths = [threading.Thread(target=worker, args=(a, random.Random(i))) for i, a in enumerate(traders)]
    [t.start() for t in ths]; [t.join() for t in ths]
    print("XYZ traded:", any(t.symbol == "XYZ" for t in bro.tape),
          "| cash conserved:", sum(a.cash for a in traders) == total_cash,
          "| shares conserved:", sum(a.holdings["XYZ"] for a in traders) == 8000)
```

**Demo output (real run):**

```text
book (bids, asks): ([], [(1000, 100), (1050, 80)])
   ALERT -> dave: ACME >= 10.40 (last 10.50)
alice BUY 120 @10.60 -> FILLED; trades: [(100, '10.00'), (20, '10.50')]
book now: ([], [(1050, 60)]) | s2: PARTIALLY_FILLED 30 | s3: NEW
after second buy -> s2: FILLED | s3: PARTIALLY_FILLED 5 left
alice cash: 98212.50 holdings: {'ACME': 175} | bob cash: 101262.50
rejected: alice: insufficient funds (need 1000000.00)
dave resting bid; reserved cash: 90.00 -> after cancel: 0.00 CANCELLED
market BUY 500 -> PARTIALLY_FILLED filled 5
XYZ traded: True | cash conserved: True | shares conserved: True
```

Reading it: alice's 120-lot at 10.60 walks the book (100 @ 10.00, 20 @ 10.50); `s2` (earlier) fills before `s3` (later) at the same price; the alert at ≥10.40 fires when the 10.50 trade prints; a 500-lot market order only gets the 5 shares left and the rest is cancelled; the 8-thread random stress run conserves total cash and shares.

## 7. Concurrency & consistency considerations

- **Matching is a serial critical section per symbol.** `OrderBook._lock` makes "look at best opposite → trade → update remaining → rest remainder" atomic. Real exchanges go further: a **single-threaded matcher per symbol** (sequencer + event loop) for determinism and speed; threads here model concurrent API calls.
- **Different symbols are independent** → parallelism by sharding books across threads/nodes.
- **Account locks protect balances**; reservation prevents the classic double-spend (two buy orders each passing a balance check). Check-and-reserve is one critical section.
- **Settlement outside the book lock:** shorter lock hold-time; it is safe because each account update is commutative and uses its own lock; the *sequence* of trades is already fixed by the book.
- **Conservation invariants** are test oracles: `Σ cash` and `Σ shares` never change; `reserved ≥ 0`.
- **Observers** run after locks are released to avoid re-entrancy and latency coupling.
- **Distributed:** an event-sourced sequencer (log of orders) feeds replicated matchers; clients get acks via gateways. See [HLD stock exchange](../../HLD/13-case-studies/34-stock-exchange.md) and [message queues/logs](../../HLD/07-asynchronism/05-kafka-and-event-streaming.md).

## 8. Extensibility — "what if the interviewer adds…"

| Follow-up | How the design absorbs it |
|---|---|
| **Stop / stop-limit orders** | Hold in a separate trigger structure (heap by stop price); on each trade, activate triggered orders by converting to market/limit and calling `submit`. |
| **IOC / FOK / GTC / day orders** | A `TimeInForce` enum; FOK needs a pre-check of available liquidity under the book lock; day orders expire via a scheduler ([job scheduler](36-job-scheduler.md)). |
| **Modify order** | Cancel+replace (loses time priority if price/qty up) — explain exchange semantics. |
| **Self-trade prevention** | In the match loop skip/cancel if `best.account is o.account` (policy flag). |
| **Fees/commission** | Fee strategy applied in `settle`. |
| **Short selling / margin** | Risk module becomes a `RiskPolicy` strategy computing buying power. |
| **Market data (L2 depth stream)** | Another `TradeListener`/book-event listener publishing depth diffs. |
| **Persistence/recovery** | Append every accepted order to a log; rebuild books by replay (deterministic matching). |

## 9. Testing approach

| Test | Intent |
|---|---|
| Better price beats earlier arrival; equal price → earlier arrival | Priority rules |
| Execution at resting price; reservation fully released | Settlement math |
| Cancelled order never trades; second cancel returns `False` | Lazy deletion |
| Over-sell / insufficient funds rejected | Risk checks |
| Alert fires exactly once | Observer one-shot |
| 8 threads × 300 random orders → cash & shares conserved | Concurrency invariants |

```python
import unittest

from stock_brokerage import (Account, Alert, Brokerage, OrderStatus, PriceAlertService, RejectedError, Side, fmt)


def world():
    bro = Brokerage()
    buyer, s1, s2 = Account("b", 1_000_000), Account("s1", 0), Account("s2", 0)
    s1.holdings["X"] = s2.holdings["X"] = 100
    return bro, buyer, s1, s2


class BrokerageTests(unittest.TestCase):
    def test_price_priority_then_time_priority(self):
        bro, buyer, s1, s2 = world()
        late_cheap = bro.place(s2, "X", Side.SELL, 10, 100)
        early_dear = bro.place(s1, "X", Side.SELL, 10, 105)
        bro.place(buyer, "X", Side.BUY, 10, 110)
        self.assertEqual(late_cheap.status, OrderStatus.FILLED)  # cheaper wins regardless of arrival
        self.assertEqual(early_dear.status, OrderStatus.NEW)

    def test_trade_executes_at_resting_price_and_refunds_difference(self):
        bro, buyer, s1, _ = world()
        bro.place(s1, "X", Side.SELL, 10, 100)
        bro.place(buyer, "X", Side.BUY, 10, 120)
        self.assertEqual(buyer.cash, 1_000_000 - 10 * 100)
        self.assertEqual(buyer.reserved_cash, 0)

    def test_cancel_is_lazy_but_never_matches(self):
        bro, buyer, s1, s2 = world()
        a = bro.place(s1, "X", Side.SELL, 10, 100)
        bro.place(s2, "X", Side.SELL, 10, 101)
        self.assertTrue(bro.cancel(a))
        bro.place(buyer, "X", Side.BUY, 10, 105)
        self.assertEqual(buyer.holdings["X"], 10)
        self.assertEqual(buyer.cash, 1_000_000 - 1010)  # matched s2, not the cancelled order
        self.assertFalse(bro.cancel(a))

    def test_risk_checks(self):
        bro, buyer, s1, _ = world()
        with self.assertRaises(RejectedError):
            bro.place(s1, "X", Side.SELL, 101, 100)  # more than owned
        with self.assertRaises(RejectedError):
            bro.place(buyer, "X", Side.BUY, 1, 2_000_000)

    def test_alert_fires_once(self):
        bro, buyer, s1, _ = world()
        svc, hits = PriceAlertService(), []
        bro.add_listener(svc)
        svc.subscribe(Alert("u", "X", 100, True, hits.append))
        for _ in range(2):
            bro.place(s1, "X", Side.SELL, 1, 100)
            bro.place(buyer, "X", Side.BUY, 1, 100)
        self.assertEqual(len(hits), 1)


if __name__ == "__main__":
    unittest.main()
```

```text
Ran 5 tests in 0.000s
OK
```

## 10. Interview Q&A

**Q1. Which data structure holds the order book and why?** Two heaps (max for bids, min for asks) keyed by (price, arrival seq): `O(1)` best price, `O(log n)` insert/pop. Production books use price-level maps with FIFO queues per level (O(1) at the touch, easy aggregation for depth).

**Q2. How do you cancel from a heap?** Lazy deletion: mark cancelled; discard when popped/peeked (amortised `O(log n)`). Alternative: an indexed heap or per-level doubly-linked lists for true `O(1)`/`O(log n)` removal; costs more code.

**Q3. At what price does a trade execute?** At the resting order's price — the passive side sets the price, the aggressor gets any improvement. Mention this is the standard continuous-matching convention.

**Q4. How do you ensure price-time priority with heaps?** Composite key `(price, seq)` with a strictly increasing sequence from an atomic counter; ties on price resolve FIFO.

**Q5. Complexity of processing one incoming order that sweeps `k` resting orders?** `O(k log n)` pops + `O(log n)` if the remainder rests.

**Q6. How do you avoid overspending/overselling?** Reserve before submitting, settle per fill, release remainder. The check-and-reserve is atomic per account; matching is serialised per symbol.

**Q7. How would you implement market orders safely?** IOC with a collar derived from last price; reject if no reference price; unfilled remainder cancelled and reservation released.

**Q8. Where do price alerts fit?** Observer on the trade stream: O(A_symbol) scan per trade here; at scale index alerts in two heaps per symbol (above: min-heap by threshold; below: max-heap) so each trade pops only fired alerts in `O(f log A)`.

**Q9. How is it made fast and deterministic at scale?** Single-threaded matcher per symbol fed by a sequenced input log (LMAX-style), preallocated structures, no locks on the hot path, replay for recovery/audit. See the [HLD stock exchange](../../HLD/13-case-studies/34-stock-exchange.md).

**Q10. What fairness/ordering issues exist across symbols/threads?** Orders for one symbol need a total order (seq); cross-symbol ordering is irrelevant. Assign `seq` inside the book lock if arrival order must exactly match processing order (here the counter is taken just before submit — fine for the demo, but a real system sequences at the gateway).

## 11. Common mistakes / red flags

- ❌ Floats for prices/cash.
- ❌ Sorting a list on every order (`O(n log n)`) instead of a heap/price-level structure.
- ❌ Forgetting time priority (using price only, with unstable ordering).
- ❌ Executing at the incoming order's price instead of the resting price.
- ❌ No pre-trade reservation → negative balances under concurrency.
- ❌ Matching engine mutating accounts directly (mixes concerns) or holding all locks during notifications.
- ❌ Letting market orders rest in the book or sweep without a collar.
- ❌ Not handling partial fills / leaving reservations after cancel.

## 12. Level calibration

| Level | Expected |
|---|---|
| **Mid** | Order/Trade/Account classes, buy/sell lists, simple matching loop (maybe `O(n)`), basic balance checks. |
| **Senior** | Heaps with price-time priority, partial fills, execution at resting price, risk reservation, cancels, Observer for alerts, locks per book, invariants as tests. |
| **Staff** | Single-writer matcher, event-sourced log + replay, price-level structures, collars/circuit breakers, order modification semantics, market-data fan-out, latency budgets, failure/recovery, regulatory audit trail. |

---

**Sources / further reading (paraphrased):** [ashishps1/awesome-low-level-design](https://github.com/ashishps1/awesome-low-level-design) (stock brokerage problem), [donnemartin/system-design-primer](https://github.com/donnemartin/system-design-primer), [Martin Fowler — The LMAX Architecture](https://martinfowler.com/articles/lmax.html) (single-threaded matching ideas).
