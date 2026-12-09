# Design a Vending Machine (LLD)

> **Difficulty:** Medium · **Frequently reported at:** Amazon, Microsoft, Adobe, Walmart Labs (a staple State-pattern question in OOD lists) · **Time budget:** 45 min
> **Patterns used:** [State](../04-behavioral-patterns/05-state.md) (core), [Strategy](../04-behavioral-patterns/03-strategy.md) (change-making), [Factory Method](../02-creational-patterns/02-factory-method.md) (products, optional) · **Roadmap topic mapped:** [Roadmap → LLD map](../07-topic-mapping/01-roadmap-to-lld-map.md)

## 1. Problem statement & clarifying questions

> "Design a vending machine that sells products for coins."

| Group | Question | Assumption |
|---|---|---|
| Money | Coins only, or notes/cards too? | **Coins** (1, 5, 10, 25, 100 cents); card is a follow-up |
| Money | Does the machine give change? From what? | Yes, from an internal **coin drawer**; if it cannot, refund everything |
| Products | Fixed slots or free-form catalogue? Price per product? | Product **code** (e.g. `A1`) with price; stock per code |
| Flow | Insert money first or select first? | **Insert, then select** (but we reject select-before-money) |
| Flow | Can the user cancel? | Yes, any time before dispensing → full refund |
| Admin | Who restocks / collects cash? | An admin API (`restock`) — auth is out of scope |
| Faults | Jams, power loss? | Out of scope; mention an `OUT_OF_SERVICE` state |
| Concurrency | One user at a time? | **Yes** (physical kiosk) but admin & user may overlap → thread-safe |

## 2. Requirements (functional / non-functional / out of scope)

**Functional**
1. Accept coins; show running credit.
2. Select a product: validate code, stock and sufficient credit.
3. Dispense, compute and return **exact change**; if exact change is impossible, abort and refund.
4. Cancel → return exactly the coins that were inserted.
5. Admin can restock; track coin drawer totals.

**Non-functional**
- **Correct state transitions** – illegal actions (select with no money, insert coin while dispensing) are rejected, not silently ignored.
- **Atomic purchase** – money, stock, and change change together or not at all.
- Adding a state (e.g. `OUT_OF_SERVICE`) must not require touching existing states.

**Out of scope**: card/NFC payments, networking/telemetry, hardware drivers, tax.

## 3. Actors & use cases

| Actor | Use cases |
|---|---|
| **Customer** | Insert coin · Select product · Cancel/refund · Collect item & change |
| **Operator** | Restock · Set price · Collect cash · Mark out-of-service |
| **Machine hardware** (system) | Dispense item, drop coins |

```mermaid
stateDiagram-v2
    [*] --> IDLE
    IDLE --> HAS_MONEY: insert_coin
    HAS_MONEY --> HAS_MONEY: insert_coin
    HAS_MONEY --> IDLE: cancel (refund)
    HAS_MONEY --> DISPENSING: select (paid and in stock)
    DISPENSING --> IDLE: item + change delivered
    DISPENSING --> IDLE: cannot make change (refund)
    IDLE --> IDLE: select / cancel (error)
```

## 4. Core entities & relationships

```mermaid
classDiagram
    class VendingMachine {
        -State state
        -int credit
        +insert_coin(Coin)
        +select(code)
        +cancel() dict
    }
    class State {
        <<interface>>
        +insert_coin()
        +select()
        +cancel()
    }
    class IdleState
    class HasMoneyState
    class DispensingState
    class Inventory {
        +restock()
        +available()
        +dispense()
    }
    class CashBox {
        +add(Coin)
        +make_change(amount) dict
    }
    class Product {
        +code
        +name
        +price
    }
    class Coin {
        <<enumeration>>
        PENNY
        NICKEL
        DIME
        QUARTER
        DOLLAR
    }
    VendingMachine o-- State
    VendingMachine *-- Inventory
    VendingMachine *-- CashBox
    Inventory o-- Product
    CashBox ..> Coin
    State <|.. IdleState
    State <|.. HasMoneyState
    State <|.. DispensingState
```

| Class | Responsibility |
|---|---|
| `VendingMachine` (**context**) | Holds shared data (credit, inserted coins), owns the lock, delegates every user action to the current state |
| `State` + concrete states | Decide what each action *means right now* and which state comes next |
| `Inventory` | Product catalogue and stock counts (nothing about money) |
| `CashBox` | Coin counts and change-making algorithm |
| `Coin`, `Product` | Immutable value types |

## 5. Design decisions & patterns

| Decision | Choice | Why | Rejected |
|---|---|---|---|
| Behaviour per mode | **[State pattern](../04-behavioral-patterns/05-state.md)** | Each state class answers "what does `insert_coin`/`select`/`cancel` do *now*?". New state = new class. No giant `if state == ...` ladders | `enum` + `switch` in every method: N methods × M states = tangled conditionals that grow with each new state (violates OCP) |
| Who changes state? | States call `machine._set(next_state)` | Transitions live next to the behaviour that causes them | Central transition table (fine for pure FSMs, but harder to attach behaviour) |
| Change algorithm | Greedy inside `CashBox`, swappable | Greedy is optimal for canonical coin systems; DP needed for odd denominations (§8) | Hard-code greedy everywhere |
| Atomic purchase | Bank coins → try change → on failure **roll back** and refund | Customer never loses money because the drawer was short | Charging first and failing later |
| Coins/Products | Enums and frozen dataclasses | Immutable, hashable, trivial to test | Plain ints and strings |

> 💡 **State vs Strategy:** both swap an object behind a context. *Strategy* is chosen by the client and rarely changes; *State* changes itself as the machine runs and states know about each other. Vending machine → State. Change-making algorithm → Strategy.

The default methods on the `State` base class raise `InvalidOperationError`; each concrete state overrides only what it supports. This keeps illegal-action handling in one place (a Null-Object-like default).

## 6. Implementation (Python)

Save as `vending_machine.py`, run `python3 vending_machine.py`.

```python
"""Vending Machine LLD - State pattern, inventory, greedy change-making, refunds."""
from __future__ import annotations

import threading
from abc import ABC, abstractmethod
from dataclasses import dataclass
from enum import Enum
from typing import Optional


# ---------- value types ----------
class Coin(Enum):                      # value in cents
    PENNY = 1
    NICKEL = 5
    DIME = 10
    QUARTER = 25
    DOLLAR = 100


class VendingError(Exception): ...
class SoldOutError(VendingError): ...
class UnknownProductError(VendingError): ...
class InvalidOperationError(VendingError): ...
class CannotMakeChangeError(VendingError): ...


@dataclass(frozen=True)
class Product:
    code: str
    name: str
    price: int                         # cents


# ---------- inventory & cash drawer ----------
class Inventory:
    def __init__(self):
        self._products: dict[str, Product] = {}
        self._stock: dict[str, int] = {}

    def restock(self, product: Product, qty: int) -> None:
        self._products[product.code] = product
        self._stock[product.code] = self._stock.get(product.code, 0) + qty

    def get(self, code: str) -> Product:
        if code not in self._products:
            raise UnknownProductError(code)
        return self._products[code]

    def available(self, code: str) -> bool:
        return self._stock.get(code, 0) > 0

    def dispense(self, code: str) -> None:
        if not self.available(code):
            raise SoldOutError(code)
        self._stock[code] -= 1

    def total_items(self) -> int:
        return sum(self._stock.values())


class CashBox:
    """Holds coin counts; makes change with a pluggable algorithm."""
    def __init__(self, coins: Optional[dict[Coin, int]] = None):
        self.coins: dict[Coin, int] = {c: 0 for c in Coin}
        for c, n in (coins or {}).items():
            self.coins[c] += n

    def add(self, coin: Coin) -> None:
        self.coins[coin] += 1

    def total(self) -> int:
        return sum(c.value * n for c, n in self.coins.items())

    def make_change(self, amount: int) -> dict[Coin, int]:
        """Greedy (largest coin first). Optimal for canonical systems like US coins.
        Raises if the drawer cannot pay exactly `amount`."""
        out: dict[Coin, int] = {}
        remaining = amount
        for coin in sorted(Coin, key=lambda c: -c.value):
            take = min(remaining // coin.value, self.coins[coin])
            if take:
                out[coin] = take
                remaining -= take * coin.value
        if remaining:
            raise CannotMakeChangeError(f"short by {remaining}c")
        return out

    def pay_out(self, change: dict[Coin, int]) -> None:
        for c, n in change.items():
            self.coins[c] -= n


# ---------- State pattern ----------
class State(ABC):
    name = "?"
    def insert_coin(self, m: "VendingMachine", coin: Coin) -> None: raise InvalidOperationError(f"{self.name}: cannot insert coin")
    def select(self, m: "VendingMachine", code: str) -> None: raise InvalidOperationError(f"{self.name}: cannot select")
    def cancel(self, m: "VendingMachine") -> dict[Coin, int]: raise InvalidOperationError(f"{self.name}: cannot cancel")


class IdleState(State):
    name = "IDLE"
    def insert_coin(self, m, coin):
        m._credit_coin(coin)
        m._set(HasMoneyState())

    def select(self, m, code):
        raise InvalidOperationError("IDLE: insert money first")


class HasMoneyState(State):
    name = "HAS_MONEY"
    def insert_coin(self, m, coin):
        m._credit_coin(coin)

    def select(self, m, code):
        product = m.inventory.get(code)
        if not m.inventory.available(code):
            raise SoldOutError(code)
        if m.credit < product.price:
            raise InvalidOperationError(f"need {product.price - m.credit}c more")
        m._set(DispensingState())
        m._dispense(product)                    # DispensingState is transient

    def cancel(self, m):
        refund = m._refund_all()
        m._set(IdleState())
        return refund


class DispensingState(State):
    name = "DISPENSING"        # all user actions rejected while mechanism runs


# ---------- Context ----------
class VendingMachine:
    def __init__(self, inventory: Inventory, cash: CashBox):
        self.inventory, self.cash = inventory, cash
        self.credit = 0
        self._inserted: list[Coin] = []
        self._state: State = IdleState()
        self._lock = threading.RLock()
        self.log: list[str] = []

    # --- public API: delegate to state, under one lock ---
    def insert_coin(self, coin: Coin) -> None:
        with self._lock:
            self._state.insert_coin(self, coin)

    def select(self, code: str) -> None:
        with self._lock:
            self._state.select(self, code)

    def cancel(self) -> dict[Coin, int]:
        with self._lock:
            return self._state.cancel(self)

    @property
    def state_name(self) -> str:
        return self._state.name

    # --- internals used by states ---
    def _set(self, s: State) -> None:
        self.log.append(f"{self._state.name} -> {s.name}")
        self._state = s

    def _credit_coin(self, coin: Coin) -> None:
        self._inserted.append(coin)
        self.credit += coin.value

    def _refund_all(self) -> dict[Coin, int]:
        refund: dict[Coin, int] = {}
        for c in self._inserted:
            refund[c] = refund.get(c, 0) + 1
        self._inserted.clear()
        self.credit = 0
        return refund

    def _dispense(self, product: Product) -> None:
        # 1) bank inserted coins, 2) try to pay change; if impossible, roll back & refund
        for c in self._inserted:
            self.cash.add(c)
        change_due = self.credit - product.price
        try:
            change = self.cash.make_change(change_due)
        except CannotMakeChangeError:
            for c in self._inserted:                         # roll back banking
                self.cash.coins[c] -= 1
            refund = self._refund_all()
            self._set(IdleState())
            self.log.append(f"refund (no change): {fmt(refund)}")
            raise
        self.cash.pay_out(change)
        self.inventory.dispense(product.code)
        self.log.append(f"dispensed {product.name}; change {fmt(change)}")
        self._inserted.clear()
        self.credit = 0
        self._set(IdleState())


def fmt(d: dict[Coin, int]) -> str:
    return "{" + ", ".join(f"{c.name}x{n}" for c, n in d.items()) + "}" if d else "{}"


# ---------- coin change: greedy vs DP (follow-up) ----------
def min_coins_dp(amount: int, denoms: list[int]) -> Optional[int]:
    INF = float("inf")
    dp = [0] + [INF] * amount
    for a in range(1, amount + 1):
        for d in denoms:
            if d <= a and dp[a - d] + 1 < dp[a]:
                dp[a] = dp[a - d] + 1
    return None if dp[amount] == INF else int(dp[amount])


def min_coins_greedy(amount: int, denoms: list[int]) -> Optional[int]:
    n = 0
    for d in sorted(denoms, reverse=True):
        n, amount = n + amount // d, amount % d
    return n if amount == 0 else None


if __name__ == "__main__":
    inv = Inventory()
    inv.restock(Product("A1", "Chips", 65), 2)
    inv.restock(Product("B2", "Soda", 125), 1)
    cash = CashBox({Coin.QUARTER: 4, Coin.DIME: 4, Coin.NICKEL: 4})
    vm = VendingMachine(inv, cash)

    print("state:", vm.state_name)
    try:
        vm.select("A1")
    except InvalidOperationError as e:
        print("error:", e)

    vm.insert_coin(Coin.DOLLAR)
    print("state:", vm.state_name, "credit:", vm.credit)
    vm.select("A1")                      # 100 - 65 = 35c change -> quarter + dime
    print("after chips: state", vm.state_name, "| cash box:", cash.total(), "c")

    vm.insert_coin(Coin.QUARTER)
    print("refund on cancel:", fmt(vm.cancel()), "| state:", vm.state_name)

    vm.insert_coin(Coin.DOLLAR)
    try:
        vm.select("B2")
    except InvalidOperationError as e:
        print("error:", e)
    vm.insert_coin(Coin.QUARTER)
    vm.insert_coin(Coin.QUARTER)
    vm.select("B2")
    try:
        vm.insert_coin(Coin.DOLLAR); vm.select("B2")
    except SoldOutError as e:
        print("sold out:", e, "->", fmt(vm.cancel()))

    # exact-change problem: drawer has only quarters, customer needs 15c back
    vm2 = VendingMachine(Inventory(), CashBox({Coin.QUARTER: 5}))
    vm2.inventory.restock(Product("C3", "Gum", 85), 1)
    vm2.insert_coin(Coin.DOLLAR)
    try:
        vm2.select("C3")
    except CannotMakeChangeError as e:
        print("cannot make change:", e, "| log:", vm2.log[-1], "| state:", vm2.state_name)

    print("\nstate log:", *vm.log, sep="\n  ")

    print("\nGreedy vs DP, amount=6, denoms {1,3,4}:",
          "greedy =", min_coins_greedy(6, [1, 3, 4]), "| dp =", min_coins_dp(6, [1, 3, 4]))
    print("US coins, amount=41:", "greedy =", min_coins_greedy(41, [1, 5, 10, 25]),
          "| dp =", min_coins_dp(41, [1, 5, 10, 25]))

    # concurrency: 10 customers share one machine with 2 items; threads serialise on the lock
    inv3 = Inventory(); inv3.restock(Product("D4", "Candy", 50), 2)
    vm3 = VendingMachine(inv3, CashBox({Coin.QUARTER: 20}))
    sold = []
    def customer():
        try:
            with vm3._lock:                         # a kiosk serves ONE customer session at a time
                vm3.insert_coin(Coin.QUARTER); vm3.insert_coin(Coin.QUARTER)
                vm3.select("D4"); sold.append(1)
        except SoldOutError:
            vm3.cancel()
    ts = [threading.Thread(target=customer) for _ in range(10)]
    [t.start() for t in ts]; [t.join() for t in ts]
    print("concurrent sales:", len(sold), "| items left:", inv3.total_items())
```

**Demo output (real run):**

```text
state: IDLE
error: IDLE: insert money first
state: HAS_MONEY credit: 100
after chips: state IDLE | cash box: 225 c
refund on cancel: {QUARTERx1} | state: IDLE
error: need 25c more
sold out: B2 -> {DOLLARx1}
cannot make change: short by 15c | log: refund (no change): {DOLLARx1} | state: IDLE

state log:
  IDLE -> HAS_MONEY
  HAS_MONEY -> DISPENSING
  dispensed Chips; change {QUARTERx1, DIMEx1}
  DISPENSING -> IDLE
  IDLE -> HAS_MONEY
  HAS_MONEY -> IDLE
  IDLE -> HAS_MONEY
  HAS_MONEY -> DISPENSING
  dispensed Soda; change {QUARTERx1}
  DISPENSING -> IDLE
  IDLE -> HAS_MONEY
  HAS_MONEY -> IDLE

Greedy vs DP, amount=6, denoms {1,3,4}: greedy = 3 | dp = 2
US coins, amount=41: greedy = 4 | dp = 4
concurrent sales: 2 | items left: 0
```

Walk-through: inserting a dollar and picking Chips (65c) pays 35c as `QUARTER + DIME` (greedy). The drawer grows by 65c (160 → 225). `cancel` returns the exact inserted coin. In the exact-change scenario the drawer holds only quarters, so 15c is impossible: the machine **rolls back** and refunds the dollar. The coin-change demo prints the classic failure of greedy on denominations `{1,3,4}` (greedy 3 coins, DP 2) while US coins agree.

## 7. Concurrency & consistency considerations

- **One lock on the context.** Every public method acquires `VendingMachine._lock`; states execute inside it. Transition + data mutation are therefore atomic. An `RLock` is used because state code may call helpers that re-enter.
- **Session vs call atomicity.** Per-call locking does *not* stop two threads interleaving `insert_coin; select` sessions. A physical kiosk has one user, so we model a session as a single critical section in the demo (`with vm3._lock`). For a networked machine, model a `Session` object per user and make it the unit of locking.
- **Stock invariants.** `dispense` is called only after credit and stock were validated inside the same critical section, so stock can't go negative.
- **Admin vs customer.** `restock` should share the inventory lock (or use a dedicated `Inventory` lock) so a restock cannot interleave with a dispense mid-update.
- **Failure atomicity.** If the dispenser jams after we bank coins, you need compensation (refund) — an in-memory analogue of a [saga](../../HLD/12-distributed-systems-advanced/02-distributed-transactions-saga-2pc.md). We keep it simple by failing *before* hardware actuation.
- More background: [Concurrency fundamentals](../05-concurrency/01-concurrency-fundamentals.md).

## 8. Extensibility — "what if the interviewer adds…"

| Follow-up | How the design absorbs it |
|---|---|
| **Refunds / cancel** | Already present in `HasMoneyState.cancel`. For partial refunds after a jam, add `RefundState` or a compensation step in `DispensingState`. |
| **Restocking & low-stock alerts** | `Inventory.restock` is the admin API. Add an **Observer**: `Inventory` notifies `RestockAlertListener` when stock ≤ threshold. |
| **Coin change: greedy vs DP** | Greedy takes the largest coin ≤ remaining; optimal for *canonical* systems (US, Euro). For arbitrary denominations (e.g. `{1,3,4}`, amount 6) greedy gives 3 coins vs DP's 2. DP is O(amount × #coins). **Real machines also have limited coin counts**, which turns it into bounded coin change — DP over `(coin index, remaining)` or a backtracking search. Hide it behind `ChangeStrategy` (`GreedyChange`, `DPChange`) injected into `CashBox`. |
| **Card / UPI payment** | Introduce `PaymentMethod` (Strategy). `HasMoneyState` works on "authorised amount"; for cards authorise then capture only after dispense succeeds. |
| **Out-of-service / maintenance mode** | Add `OutOfServiceState` — every action raises. Enter it on hardware fault; no other states change. |
| **Exact-change-only light** | A `CashBox.can_guarantee_change(max_price)` check feeds the display; machine rejects coin insertion in a 'no change' state. |
| **Multiple selections / cart** | `HasMoneyState` keeps a list of selected codes; `select` accumulates, a new `confirm` action charges the total. |
| **Product factory** | A `ProductFactory.create("SODA")` (see [Factory Method](../02-creational-patterns/02-factory-method.md)) when products carry subclass behaviour (e.g. refrigerated). |

## 9. Testing approach

| # | Test | Expected |
|---|---|---|
| 1 | `select` while IDLE | `InvalidOperationError`, state stays IDLE |
| 2 | Insert 100, buy 65c item | Change `QUARTER+DIME`, stock −1, state IDLE |
| 3 | Insert 25 then `cancel` | Returns exactly one quarter |
| 4 | Insert less than price, select | Error "need Nc more", credit untouched |
| 5 | Last item sold, next customer selects | `SoldOutError`; cancel refunds |
| 6 | Drawer cannot make change | `CannotMakeChangeError`, **all** coins refunded, drawer unchanged |
| 7 | Greedy vs DP on `{1,3,4}`, 6 | 3 vs 2 |
| 8 | 10 threads, 2 items | Exactly 2 sales, stock 0 |
| 9 | Illegal sequence in each state (table-driven) | Every illegal action raises |

```python
def test_cancel_refunds_exactly_inserted_coins():
    vm = VendingMachine(Inventory(), CashBox())
    vm.insert_coin(Coin.QUARTER); vm.insert_coin(Coin.DIME)
    assert vm.cancel() == {Coin.QUARTER: 1, Coin.DIME: 1}
    assert vm.state_name == "IDLE" and vm.credit == 0
```

## 10. Interview Q&A

**1. Why the State pattern here instead of `if/else`?**
Behaviour depends on mode and there are several actions. With `if/else` each action method needs a branch per state; adding `OUT_OF_SERVICE` touches all methods. With State, one new class is added. Cost: more classes — acceptable once ≥3 states or non-trivial transitions.

**2. Who owns the transition logic — states or the context?**
States decide the next state (they know the rules); the context only exposes `_set`. If many states share transitions, a table-driven FSM may be simpler.

**3. How do you make change?**
Greedy: iterate coins largest → smallest, take `min(remaining // value, available)`. O(#denominations). Valid for canonical systems; must also respect **availability** of each coin.

**4. When does greedy fail?**
Non-canonical denominations, e.g. `{1,3,4}` for 6 → greedy `4+1+1` (3 coins) vs `3+3` (2). Also with *bounded* coin counts greedy can fail even when a solution exists (need 6 with `{4×1, 3×2}`; greedy takes the 4 then cannot form 2). Use DP/backtracking.

**5. What's the DP recurrence and complexity?**
`dp[a] = 1 + min(dp[a − d])` for each denomination `d ≤ a`, `dp[0]=0`. Time O(A·n), space O(A). Reconstruct coins with a parent array.

**6. How do you guarantee the customer doesn't lose money?**
Make purchase atomic: bank → compute change → commit, or roll back and refund when change is impossible. Validate stock and credit *before* touching money.

**7. How would you handle two admin/user threads?**
One lock per machine (or finer: inventory lock + cash lock with fixed ordering to avoid deadlock). Expose coarse operations, never raw collections.

**8. How would you add card payments?**
Extract `PaymentMethod` (Strategy): `CashPayment`, `CardPayment`. For cards: authorise at selection, dispense, then capture; void if dispense fails. States remain unchanged.

**9. Singleton for the machine?**
No need — one object per physical machine, injected where required. A fleet is managed by a `MachineRegistry` keyed by machine id. Singleton would hurt testing.

**10. How do you represent money?**
Integers in the smallest unit (cents). Never `float` — rounding errors (`0.1 + 0.2`).

**11. How would you unit-test `DispensingState`?**
Inject a fake dispenser (hardware port) that can fail; assert rollback and state. This is why hardware access sits behind an interface.

**12. What if the machine loses power mid-transaction?**
Persist credit/inserted coins to non-volatile storage on each change; on boot, if credit > 0, refund and go to IDLE. A write-ahead log of the purchase gives crash recovery.

## 11. Common mistakes / red flags

- ❌ A `state` enum with a giant `switch` repeated in every method.
- ❌ Dispensing before verifying the machine can pay change.
- ❌ Using `float` for prices.
- ❌ Forgetting the *sold-out* and *cancel* paths.
- ❌ States holding their own copies of credit/inventory (state should be stateless or share the context).
- ❌ Ignoring concurrency (restock during a sale) or describing locks without saying *what* is protected.
- ⚠️ Claiming greedy change is "always optimal" — know the counter-example.

## 12. Level calibration

| Level | Looks like |
|---|---|
| **Mid** | Enum-based states with a switch, or State classes after a hint. Handles insert/select/cancel and basic change. Greedy only. |
| **Senior** | Picks State pattern unprompted, separates Inventory/CashBox/Machine, makes purchase atomic with rollback, discusses greedy vs DP with the counter-example, adds a lock, and designs for fault states. |
| **Staff** | Treats the machine as an unreliable IoT device: durable transaction log, telemetry/restock Observer, remote config of prices, fleet management, idempotent payment capture, and testability through hardware ports. |

## Sources

- Problem list: [ashishps1/awesome-low-level-design](https://github.com/ashishps1/awesome-low-level-design) (paraphrased; design and code are original).
- OO-design interview practice background: [donnemartin/system-design-primer](https://github.com/donnemartin/system-design-primer).
- Related: [State](../04-behavioral-patterns/05-state.md), [Strategy](../04-behavioral-patterns/03-strategy.md), [Coffee vending machine](./10-coffee-vending-machine.md).
