# Design an ATM (LLD)

> **Difficulty:** Medium · **Frequently reported at:** Amazon, Microsoft, Goldman Sachs, Flipkart-style OOD rounds (a perennial "classic OOD" question) · **Time budget:** 45 min
> **Patterns used:** [State](../04-behavioral-patterns/05-state.md) (session lifecycle), [Chain of Responsibility](../04-behavioral-patterns/10-chain-of-responsibility.md) (cash dispensing), [Facade](../03-structural-patterns/05-facade.md) (`ATM`), [Strategy](../04-behavioral-patterns/03-strategy.md) (bank port)
> **Roadmap topic mapped:** state machines, idempotent/atomic operations → [roadmap → LLD map](../07-topic-mapping/01-roadmap-to-lld-map.md) · **HLD companion:** [Payment system](../../HLD/13-case-studies/20-payment-system.md)

## 1. Problem statement & clarifying questions

Design the software of an ATM: a customer inserts a card, authenticates with a PIN, then checks balance, withdraws or deposits cash. The machine holds a limited stock of notes in several denominations.

**Questions to ask**

| Question | Why it matters | Assumed answer |
|---|---|---|
| Which operations? | Scope | Balance, withdraw, deposit; transfers/PIN change are extensions |
| Denominations and currency? | Dispensing algorithm | USD 100/50/20/10; whole units |
| How many wrong PINs? | State transitions | 3, then the card is blocked/retained |
| Daily withdrawal limit? | Business rule | Enforced by the bank per account (500 in the demo) |
| Is the ATM talking to a real bank? | Seams for testing | Behind a `BankService` interface; in-memory fake here |
| One user at a time? | Concurrency scope | Yes per machine; but *many ATMs share accounts* |
| What if the machine can't make exact change? | Failure semantics | Reject the request, never debit the account |

## 2. Requirements

**Functional**
- Insert card → enter PIN → choose operation → eject card.
- Withdraw: validate amount, check machine cash, check account balance and daily limit, dispense notes, debit account.
- Deposit and balance enquiry.
- After 3 wrong PINs the card is blocked and the session ends.
- Operations are only legal in the right state (no withdrawal before PIN).

**Non-functional**
- **Atomicity:** an account is never debited without cash being dispensed (and vice versa) – decide the failure order carefully.
- **Concurrency:** two ATMs withdrawing from the same account cannot overdraw it.
- Extensible: new denominations, new operations, new bank back-end.
- Testable without hardware.

**Out of scope:** card-reader/cash-dispenser hardware drivers, receipt printing, network encryption (PIN block, HSM), multi-currency.

## 3. Actors & use cases

| Actor | Use cases |
|---|---|
| Customer | Insert card, enter PIN, balance, withdraw, deposit, eject |
| Bank (external system) | Verify PIN, hold balances, enforce limits, block cards |
| ATM technician | Refill cash inventory, take machine out of service |

## 4. Core entities & relationships

```mermaid
classDiagram
    class ATM {
        -ATMState state
        -BankService bank
        -CashDispenser dispenser
        +insert_card(card_no)
        +enter_pin(pin)
        +check_balance() int
        +withdraw(amount) dict
        +deposit(amount) int
        +eject()
    }
    class ATMState {
        <<interface>>
        +insert_card(atm, card_no)
        +enter_pin(atm, pin)
        +withdraw(atm, amount)
        +eject(atm)
    }
    class IdleState
    class HasCardState
    class AuthenticatedState
    class BankService {
        <<interface>>
        +verify_pin(card, pin) bool
        +debit(card, amount, limit) int
        +credit(card, amount) int
        +block_card(card)
    }
    class InMemoryBank
    class CashDispenser {
        -CashInventory inventory
        -DispenseHandler head
        +plan(amount) dict
        +commit(plan)
    }
    class DispenseHandler {
        <<abstract>>
        -int denomination
        -DispenseHandler next
        +plan(amount, inventory, acc) int
    }
    class CashInventory {
        +notes dict
        +total() int
    }
    ATM --> ATMState : current state
    ATMState <|.. IdleState
    ATMState <|.. HasCardState
    ATMState <|.. AuthenticatedState
    ATM --> BankService
    BankService <|.. InMemoryBank
    ATM --> CashDispenser
    CashDispenser --> DispenseHandler : chain head
    DispenseHandler --> DispenseHandler : next
    CashDispenser --> CashInventory
```

**Responsibilities (SRP)**
- `ATM` – context + facade; holds session data, delegates every action to the current state, serialises access with a lock.
- `ATMState` subclasses – what each action *means now* (and which ones are illegal).
- `CashDispenser` + handlers – turn an amount into a note plan; mutate inventory only on `commit`.
- `BankService` – the only door to account data; the ATM never touches balances directly.

```mermaid
stateDiagram-v2
    [*] --> Idle
    Idle --> HasCard : insert_card (card not blocked)
    HasCard --> Authenticated : correct PIN
    HasCard --> HasCard : wrong PIN (attempts < 3)
    HasCard --> Idle : 3rd wrong PIN (card blocked) or eject
    Authenticated --> Authenticated : balance / withdraw / deposit
    Authenticated --> Idle : eject
```

## 5. Design decisions & patterns

| Pattern | Where | Why | Rejected alternative |
|---|---|---|---|
| [**State**](../04-behavioral-patterns/05-state.md) | `IdleState`, `HasCardState`, `AuthenticatedState` | Behaviour of every button depends on the session phase. Each state class owns its legal transitions; adding "OutOfService" or "AwaitingReceipt" is a new class | A giant `if state == ...` in every method; `ATM` grows with each feature and illegal actions slip through |
| [**Chain of Responsibility**](../04-behavioral-patterns/10-chain-of-responsibility.md) | `$100 → $50 → $20 → $10` handlers | Each handler takes as many notes of its denomination as it can and passes the *remainder* on. New denomination = insert one handler; order = greedy largest-first | One method with a loop over a sorted list (fine in practice! the chain is the pattern the interviewer is fishing for) |
| **Plan / commit (two-phase)** | `plan()` is a dry run, `commit()` mutates | Lets us verify the machine *can* pay before debiting, so no refund path needed | Debit first, dispense later, refund on failure: needs compensation logic |
| [**Facade**](../03-structural-patterns/05-facade.md) | `ATM` | One small API for the UI/hardware layer | Exposing states and dispenser to callers |
| **Port & adapter** (Dependency Inversion) | `BankService` | Swap fake / real bank; test without network | Direct account objects inside `ATM` |

**Ordering of a withdrawal (the key correctness argument):**
1. `plan` the notes (can the *machine* do it? no side effects) →
2. `bank.debit` (can the *account* do it? atomic check-and-debit) →
3. `commit` the notes (physically dispense).
Failing at step 1 or 2 changes nothing. Step 3 is local and cannot fail logically; if hardware jams, a real system raises an incident/reversal – mention it.

**Caveat on greedy:** largest-first is optimal for canonical systems like 100/50/20/10 but can fail on exotic sets (e.g. notes {25, 20, 10} and amount 40: greedy takes 25, cannot finish the remaining 15, yet 20+20 works). For arbitrary denominations use DP/bounded coin change; the chain stays the same shape if each handler delegates to a planner.

## 6. Implementation (Python)

```python
"""ATM LLD: State pattern for the session, Chain of Responsibility for cash dispensing."""
from __future__ import annotations

import threading
from abc import ABC, abstractmethod
from dataclasses import dataclass, field
from enum import Enum, auto
from typing import Optional


# ---------------------------------------------------------------- errors
class ATMError(Exception): ...
class InvalidOperation(ATMError): ...
class AuthenticationFailed(ATMError): ...
class CardBlocked(ATMError): ...
class InsufficientFunds(ATMError): ...
class CannotDispense(ATMError): ...
class DailyLimitExceeded(ATMError): ...


# ---------------------------------------------------------------- bank back-end
@dataclass
class Account:
    number: str
    balance: int  # whole currency units (use Decimal / minor units in real money code)
    withdrawn_today: int = 0
    lock: threading.Lock = field(default_factory=threading.Lock, repr=False)


@dataclass
class Card:
    number: str
    account_number: str
    pin: str
    blocked: bool = False


class BankService(ABC):
    """The ATM talks to the bank only through this port (Dependency Inversion)."""
    @abstractmethod
    def verify_pin(self, card_no: str, pin: str) -> bool: ...
    @abstractmethod
    def block_card(self, card_no: str) -> None: ...
    @abstractmethod
    def is_blocked(self, card_no: str) -> bool: ...
    @abstractmethod
    def balance(self, card_no: str) -> int: ...
    @abstractmethod
    def debit(self, card_no: str, amount: int, daily_limit: int) -> int: ...
    @abstractmethod
    def credit(self, card_no: str, amount: int) -> int: ...


class InMemoryBank(BankService):
    def __init__(self) -> None:
        self.cards: dict[str, Card] = {}
        self.accounts: dict[str, Account] = {}

    def add(self, card: Card, account: Account) -> None:
        self.cards[card.number], self.accounts[account.number] = card, account

    def _acct(self, card_no: str) -> Account:
        return self.accounts[self.cards[card_no].account_number]

    def verify_pin(self, card_no: str, pin: str) -> bool:
        return self.cards[card_no].pin == pin

    def block_card(self, card_no: str) -> None:
        self.cards[card_no].blocked = True

    def is_blocked(self, card_no: str) -> bool:
        return self.cards[card_no].blocked

    def balance(self, card_no: str) -> int:
        return self._acct(card_no).balance

    def debit(self, card_no: str, amount: int, daily_limit: int) -> int:
        acct = self._acct(card_no)
        with acct.lock:  # check-and-debit must be atomic (two ATMs, one account)
            if acct.withdrawn_today + amount > daily_limit:
                raise DailyLimitExceeded(f"daily limit {daily_limit} would be exceeded")
            if acct.balance < amount:
                raise InsufficientFunds("insufficient balance")
            acct.balance -= amount
            acct.withdrawn_today += amount
            return acct.balance

    def credit(self, card_no: str, amount: int) -> int:
        acct = self._acct(card_no)
        with acct.lock:
            acct.balance += amount
            return acct.balance


# ---------------------------------------------------------------- cash dispensing: Chain of Responsibility
class CashInventory:
    def __init__(self, notes: dict[int, int]) -> None:
        self.notes = dict(notes)  # denomination -> count

    def total(self) -> int:
        return sum(d * c for d, c in self.notes.items())


class DispenseHandler(ABC):
    """One link per denomination. plan() is a DRY RUN: it never mutates inventory."""

    def __init__(self, denomination: int) -> None:
        self.denomination = denomination
        self._next: Optional[DispenseHandler] = None

    def set_next(self, nxt: DispenseHandler) -> DispenseHandler:
        self._next = nxt
        return nxt  # enables h100.set_next(h50).set_next(h20)

    def plan(self, amount: int, inventory: CashInventory, acc: dict[int, int]) -> int:
        """Return the remainder this chain could not cover."""
        use = min(amount // self.denomination, inventory.notes.get(self.denomination, 0))
        if use:
            acc[self.denomination] = use
        remaining = amount - use * self.denomination
        if remaining and self._next:
            return self._next.plan(remaining, inventory, acc)
        return remaining


class NoteHandler(DispenseHandler):
    pass


class CashDispenser:
    def __init__(self, inventory: CashInventory, denominations: tuple[int, ...] = (100, 50, 20, 10)) -> None:
        self.inventory = inventory
        self.denominations = tuple(sorted(denominations, reverse=True))
        handlers = [NoteHandler(d) for d in self.denominations]
        for a, b in zip(handlers, handlers[1:]):
            a.set_next(b)
        self._head = handlers[0]
        self._lock = threading.Lock()

    def plan(self, amount: int) -> dict[int, int]:
        acc: dict[int, int] = {}
        if amount <= 0 or amount % self.denominations[-1]:
            raise CannotDispense(f"amount must be a positive multiple of {self.denominations[-1]}")
        if self._head.plan(amount, self.inventory, acc):
            raise CannotDispense("ATM cannot make exact change for this amount")
        return acc

    def commit(self, plan: dict[int, int]) -> None:
        with self._lock:
            for d, n in plan.items():
                self.inventory.notes[d] -= n


# ---------------------------------------------------------------- session: State pattern
class ATMState(ABC):
    """Default every action to 'illegal'; each concrete state overrides what it allows."""
    name = "?"

    def insert_card(self, atm: ATM, card_no: str) -> None:
        raise InvalidOperation(f"[{self.name}] cannot insert card now")

    def enter_pin(self, atm: ATM, pin: str) -> None:
        raise InvalidOperation(f"[{self.name}] no card to authenticate")

    def check_balance(self, atm: ATM) -> int:
        raise InvalidOperation(f"[{self.name}] authenticate first")

    def withdraw(self, atm: ATM, amount: int) -> dict[int, int]:
        raise InvalidOperation(f"[{self.name}] authenticate first")

    def deposit(self, atm: ATM, amount: int) -> int:
        raise InvalidOperation(f"[{self.name}] authenticate first")

    def eject(self, atm: ATM) -> None:
        raise InvalidOperation(f"[{self.name}] no card inserted")


class IdleState(ATMState):
    name = "Idle"

    def insert_card(self, atm: ATM, card_no: str) -> None:
        if atm.bank.is_blocked(card_no):
            raise CardBlocked("card is blocked; contact your bank")
        atm.card_no, atm.pin_attempts = card_no, 0
        atm.state = HasCardState()


class HasCardState(ATMState):
    name = "HasCard"

    def enter_pin(self, atm: ATM, pin: str) -> None:
        if atm.bank.verify_pin(atm.card_no, pin):  # type: ignore[arg-type]
            atm.state = AuthenticatedState()
            return
        atm.pin_attempts += 1
        if atm.pin_attempts >= atm.MAX_PIN_ATTEMPTS:
            atm.bank.block_card(atm.card_no)  # type: ignore[arg-type]
            atm._reset()
            raise CardBlocked("too many wrong PINs; card retained")
        raise AuthenticationFailed(f"wrong PIN ({atm.MAX_PIN_ATTEMPTS - atm.pin_attempts} attempts left)")

    def eject(self, atm: ATM) -> None:
        atm._reset()


class AuthenticatedState(ATMState):
    name = "Authenticated"

    def check_balance(self, atm: ATM) -> int:
        return atm.bank.balance(atm.card_no)  # type: ignore[arg-type]

    def withdraw(self, atm: ATM, amount: int) -> dict[int, int]:
        plan = atm.dispenser.plan(amount)  # 1) can the MACHINE pay out? (no side effects)
        atm.bank.debit(atm.card_no, amount, atm.DAILY_LIMIT)  # type: ignore[arg-type]  # 2) can the ACCOUNT pay?
        atm.dispenser.commit(plan)  # 3) only now touch the cash
        return plan

    def deposit(self, atm: ATM, amount: int) -> int:
        if amount <= 0:
            raise InvalidOperation("deposit must be positive")
        return atm.bank.credit(atm.card_no, amount)  # type: ignore[arg-type]

    def eject(self, atm: ATM) -> None:
        atm._reset()


class ATM:
    MAX_PIN_ATTEMPTS = 3
    DAILY_LIMIT = 500

    def __init__(self, bank: BankService, dispenser: CashDispenser) -> None:
        self.bank, self.dispenser = bank, dispenser
        self.state: ATMState = IdleState()
        self.card_no: Optional[str] = None
        self.pin_attempts = 0
        self._lock = threading.RLock()  # a physical ATM serves one user at a time

    def _reset(self) -> None:
        self.card_no, self.pin_attempts, self.state = None, 0, IdleState()

    # Public API delegates to the current state (the State pattern)
    def insert_card(self, card_no: str) -> None:
        with self._lock:
            self.state.insert_card(self, card_no)

    def enter_pin(self, pin: str) -> None:
        with self._lock:
            self.state.enter_pin(self, pin)

    def check_balance(self) -> int:
        with self._lock:
            return self.state.check_balance(self)

    def withdraw(self, amount: int) -> dict[int, int]:
        with self._lock:
            return self.state.withdraw(self, amount)

    def deposit(self, amount: int) -> int:
        with self._lock:
            return self.state.deposit(self, amount)

    def eject(self) -> None:
        with self._lock:
            self.state.eject(self)


def attempt(label: str, fn, *args):
    try:
        print(f"  {label:<28} -> {fn(*args)}")
    except ATMError as e:
        print(f"  {label:<28} -> {type(e).__name__}: {e}")


if __name__ == "__main__":
    bank = InMemoryBank()
    bank.add(Card("4111", "ACC1", "1234"), Account("ACC1", 1000))
    bank.add(Card("4222", "ACC2", "9999"), Account("ACC2", 50))
    inv = CashInventory({100: 5, 50: 2, 20: 5, 10: 5})  # 500+100+100+50 = 750 in machine
    atm = ATM(bank, CashDispenser(inv))

    print("Scenario 1: happy path")
    atm.insert_card("4111")
    atm.enter_pin("1234")
    attempt("balance", atm.check_balance)
    attempt("withdraw 270", atm.withdraw, 270)
    attempt("withdraw 25 (not a multiple)", atm.withdraw, 25)
    attempt("deposit 80", atm.deposit, 80)
    attempt("balance", atm.check_balance)
    atm.eject()
    print("  machine cash left:", inv.notes, "=", inv.total())

    print("Scenario 2: illegal operation in wrong state")
    attempt("withdraw w/o card", atm.withdraw, 20)

    print("Scenario 3: business rules")
    atm.insert_card("4111"); atm.enter_pin("1234")
    attempt("withdraw 300 (daily limit)", atm.withdraw, 300)  # 270 already + 300 > 500
    atm.eject()
    atm.insert_card("4222"); atm.enter_pin("9999")
    attempt("withdraw 100 (balance 50)", atm.withdraw, 100)
    atm.eject()

    print("Scenario 4: machine-side constraint")
    atm2 = ATM(bank, CashDispenser(CashInventory({100: 1, 50: 0, 20: 0, 10: 0})))
    atm2.insert_card("4111"); atm2.enter_pin("1234")
    attempt("withdraw 70, only $100 notes", atm2.withdraw, 70)
    print("  account untouched:", atm2.check_balance())
    atm2.eject()

    print("Scenario 5: three wrong PINs block the card")
    atm.insert_card("4222")
    for _ in range(3):
        attempt("enter wrong PIN", atm.enter_pin, "0000")
    attempt("insert blocked card", atm.insert_card, "4222")
    print("  ATM state after retention:", atm.state.name)

    print("Scenario 6: two ATMs race on one account (balance 100, 2 x withdraw 100)")
    bank.add(Card("4333", "ACC3", "1111"), Account("ACC3", 100))
    machines = [ATM(bank, CashDispenser(CashInventory({100: 10}), (100,))) for _ in range(2)]
    for m in machines:
        m.DAILY_LIMIT = 1000
        m.insert_card("4333"); m.enter_pin("1111")
    results: list[str] = []

    def go(m: ATM) -> None:
        try:
            m.withdraw(100); results.append("ok")
        except ATMError as e:
            results.append(type(e).__name__)

    ts = [threading.Thread(target=go, args=(m,)) for m in machines]
    [t.start() for t in ts]; [t.join() for t in ts]
    print("  outcomes:", sorted(results), "| final balance:", bank.balance("4333"))
```

**Demo output (real run, Python 3.14):**

```text
Scenario 1: happy path
  balance                      -> 1000
  withdraw 270                 -> {100: 2, 50: 1, 20: 1}
  withdraw 25 (not a multiple) -> CannotDispense: amount must be a positive multiple of 10
  deposit 80                   -> 810
  balance                      -> 810
  machine cash left: {100: 3, 50: 1, 20: 4, 10: 5} = 480
Scenario 2: illegal operation in wrong state
  withdraw w/o card            -> InvalidOperation: [Idle] authenticate first
Scenario 3: business rules
  withdraw 300 (daily limit)   -> DailyLimitExceeded: daily limit 500 would be exceeded
  withdraw 100 (balance 50)    -> InsufficientFunds: insufficient balance
Scenario 4: machine-side constraint
  withdraw 70, only $100 notes -> CannotDispense: ATM cannot make exact change for this amount
  account untouched: 810
Scenario 5: three wrong PINs block the card
  enter wrong PIN              -> AuthenticationFailed: wrong PIN (2 attempts left)
  enter wrong PIN              -> AuthenticationFailed: wrong PIN (1 attempts left)
  enter wrong PIN              -> CardBlocked: too many wrong PINs; card retained
  insert blocked card          -> CardBlocked: card is blocked; contact your bank
  ATM state after retention: Idle
Scenario 6: two ATMs race on one account (balance 100, 2 x withdraw 100)
  outcomes: ['InsufficientFunds', 'ok'] | final balance: 0
```

## 7. Concurrency & consistency considerations

- **One machine, one user.** `ATM` uses an `RLock` so a hardware callback thread and the UI thread can't interleave `enter_pin`/`withdraw`.
- **Many machines, one account** is the real race (Scenario 6). `InMemoryBank.debit` does *check balance → subtract* inside a per-account lock; without it two ATMs could both see 100 and both pay. In a real bank this is a DB transaction (`UPDATE … SET bal = bal - :x WHERE bal >= :x`, or `SELECT … FOR UPDATE`) – see [transactions & isolation](../../HLD/05-databases/07-transactions-and-isolation.md).
- **Idempotency:** if the network drops after the bank debited but before the ATM got the reply, the ATM must retry with the *same transaction id* so the bank doesn't debit twice → [idempotent operations](../../HLD/07-asynchronism/04-idempotent-operations.md). The demo omits ids to stay small; production designs carry one per request.
- **Failure ordering** (plan → debit → commit) removes the need for a compensation step in the normal path. If the dispenser physically fails *after* the debit, the ATM sends a **reversal** (compensating transaction) – log it, never silently swallow it.
- **Cash inventory** is mutated only in `commit` under a lock, so a technician refill and a withdrawal cannot corrupt counts.

## 8. Extensibility — "what if the interviewer adds…"

| Follow-up | How the design absorbs it |
|---|---|
| **Fund transfer / PIN change / mini-statement** | New method on `ATMState` (default = illegal) + override in `AuthenticatedState`. Existing states untouched |
| **New denomination ($5)** | `CashDispenser((100, 50, 20, 10, 5))` – one more handler in the chain |
| **Different dispensing preference** (e.g. "prefer $20s") | Make the chain order a [Strategy](../04-behavioral-patterns/03-strategy.md) or let a `DispensePlanner` decide handler order |
| **Out-of-service / low-cash states** | New `OutOfServiceState` that rejects everything; transition when inventory < threshold |
| **Session timeout** | A timer thread calls `atm.eject()` from `HasCard`/`Authenticated` after N seconds idle |
| **Audit log / receipts** | [Observer](../04-behavioral-patterns/02-observer.md) on transactions, or a [Decorator](../03-structural-patterns/04-decorator.md) around `BankService` |
| **Multiple banks / interbank switch** | Another `BankService` adapter routing by card BIN prefix |

## 9. Testing approach

1. **State legality table:** every (state × action) pair – illegal ones raise `InvalidOperation`.
2. **PIN flow:** wrong, wrong, right → authenticated; wrong ×3 → card blocked and re-insert refused.
3. **Dispense plan:** 270 → `{100:2, 50:1, 20:1}`; 25 → rejected (not a multiple of 10); 70 with only $100 notes → rejected with **account unchanged**.
4. **Limits:** daily limit and insufficient funds leave the machine's inventory untouched.
5. **Atomicity:** bank fake that fails `debit` → assert `inventory.notes` unchanged; the plan is not committed.
6. **Race test:** two ATMs, one account with balance 100, both withdraw 100 → exactly one succeeds (Scenario 6), final balance 0.
7. **Chain unit test:** one handler in isolation with a stub inventory.

## 10. Interview Q&A

| # | Question | Model answer |
|---|---|---|
| 1 | Why State instead of `if/else` on a flag? | Each state encapsulates legal actions & transitions (open/closed, easy to add states); `if/else` duplicates checks in every method and rots. Cost: more classes. |
| 2 | Why Chain of Responsibility for notes? | Each denomination is a link that handles its share and forwards the remainder; adding/removing a denomination is local. Honest note: a loop over a sorted list is equivalent – the chain is just the OO expression. |
| 3 | Complexity of dispensing? | O(d) for d denominations (greedy); memory O(d). For non-canonical sets use DP: O(amount × d). |
| 4 | Does greedy always work? | Not for arbitrary denominations (e.g. {25,20,10}, amount 40 – greedy gets stuck; or {1,3,4}, amount 6 – not minimal). It does for 100/50/20/10. Also machine stock can make greedy fail where another combination exists – then fall back to bounded DP. |
| 5 | Debit first or dispense first? | Neither blindly: dry-run the plan, then atomic debit, then physical dispense. If hardware fails after debit → compensating reversal. |
| 6 | Two ATMs, same account – what prevents overdraft? | Atomic check-and-debit at the bank (per-account lock / DB row lock / conditional UPDATE). The ATM must not cache and decide on balances. |
| 7 | Network timeout after the bank debited – what now? | Retry with the same idempotency key / transaction id; bank returns the original result. Or query transaction status before dispensing. |
| 8 | How do you handle "card retained"? | `HasCardState` blocks the card via the bank on the 3rd failure and resets to `Idle`; the physical retention is a hardware action triggered by the same transition. |
| 9 | Where does the daily limit live? | At the bank (source of truth, shared across channels). The ATM may pre-check for UX, but the bank decides. |
| 10 | How would you add a "low cash" mode? | A new state or a guard in `plan` (inventory below threshold → reject big amounts); alert technicians via an Observer. |
| 11 | How do you test it without hardware? | Interfaces for bank and dispenser; fakes with scripted failures; no sleeps. |
| 12 | Is this class thread-safe? | Per-machine yes (lock); cross-machine consistency is the bank's job. |

## 11. Common mistakes / red flags

- ❌ Letting `ATM` hold account balances or compare PINs itself (bank logic leaks into the machine).
- ❌ Debiting before checking the machine can dispense the amount.
- ❌ State pattern where states are enums + `switch` in `ATM` ("State pattern in name only").
- ❌ No exact-change handling (e.g. 25 or 70 with only $100 notes).
- ❌ Not resetting session data (card number, attempts) on eject → next customer inherits it.
- ❌ Ignoring the "wrong PIN" counter being reset on a *new* card insertion.
- ❌ Storing PINs in plaintext (the bank should verify an encrypted PIN block / hash).
- ❌ Floating-point money.

## 12. Level calibration

| Level | What the answer looks like |
|---|---|
| **Mid (SDE-2)** | Clear classes (ATM, Card, Account, CashDispenser), a state machine for the session, a working withdraw with denominations, correct error cases. |
| **Senior** | State + Chain of Responsibility with a clean plan/commit split, bank behind an interface, reasoning about atomicity, multi-ATM races, idempotent retries, test strategy, greedy limitations. |
| **Staff** | Talks failure modes end to end (reversals, reconciliation, journal, hardware faults, out-of-service policies), security (PIN block/HSM, tamper), cash-forecasting/replenishment as a platform concern, and how the ATM talks to an interbank switch. |

## Sources

- Problem framing: [ashishps1/awesome-low-level-design](https://github.com/ashishps1/awesome-low-level-design) and [donnemartin/system-design-primer](https://github.com/donnemartin/system-design-primer) (paraphrased; all code and analysis here are original).
- Pattern references: Gamma et al., *Design Patterns* (State, Chain of Responsibility, Facade).
