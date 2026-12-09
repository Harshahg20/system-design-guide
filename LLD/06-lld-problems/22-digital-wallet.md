# Design a Digital Wallet (LLD)

> **Difficulty:** Hard · **Frequently reported at:** PhonePe, Paytm, Google Pay, Stripe, PayPal, Razorpay, Uber (payments/wallet machine-coding rounds are common at fintechs) · **Time budget:** 60 min
> **Patterns used:** [Command](../04-behavioral-patterns/04-command.md) (transactions as records), [Strategy](../04-behavioral-patterns/03-strategy.md) (limits/fees, optional), [Facade](../03-structural-patterns/05-facade.md) (`WalletService`), [State](../04-behavioral-patterns/05-state.md) (transaction status), [Observer](../04-behavioral-patterns/02-observer.md) (events, optional)
> **Roadmap topic mapped:** transactions, idempotent operations, locking → [roadmap → LLD map](../07-topic-mapping/01-roadmap-to-lld-map.md) · **HLD companions:** [Digital wallet / UPI](../../HLD/13-case-studies/21-digital-wallet-upi.md), [Payment system](../../HLD/13-case-studies/20-payment-system.md), [Idempotent operations](../../HLD/07-asynchronism/04-idempotent-operations.md)

## 1. Problem statement & clarifying questions

Design a wallet service where users hold a balance, **top up**, **transfer** to other users, **withdraw**, and see a statement. Money must never be created, lost or double-spent, even with retries and concurrency.

| Question | Why it matters | Assumed answer |
|---|---|---|
| Single currency? | Money type, FX | Single currency per wallet; cross-currency rejected |
| Money representation? | Precision | **Integer minor units** (paise/cents) – never floats |
| Overdraft allowed? | Balance rule | No (except system/reversal flows) |
| Top-up source? | Double entry | External bank/card = `SYSTEM` wallet |
| Retries from clients/network? | Idempotency | Yes – every mutating call carries an **idempotency key** |
| Reversals/refunds? | Compensation | Yes, as new compensating transactions |
| Limits/KYC? | Rules | A per-transaction limit; KYC tiers as extension |
| Scale? | Concurrency | Many concurrent transfers; hot merchant wallets |

## 2. Requirements

**Functional**
- Create wallet; `top_up`, `transfer`, `withdraw`, `reverse`, `balance`, `statement`.
- Every operation is recorded as a transaction with status `SUCCESS/FAILED/REVERSED`.
- **Idempotent**: retrying with the same key returns the original outcome and moves money at most once.
- Audit: reconcile ledger vs balances.

**Non-functional**
- **Atomic transfer:** debit and credit both happen or neither (also for crashes in real systems).
- **Deadlock-free** under opposing transfers (A→B and B→A simultaneously).
- **No negative balances; money conserved.**
- **Immutable, append-only ledger** as the source of truth.

**Out of scope:** KYC, fraud scoring, FX, interest, card tokenisation, settlement with banks.

## 3. Actors & use cases

| Actor | Use cases |
|---|---|
| User | Top up, send money, withdraw, view balance/statement |
| Merchant | Receive payments, refunds (reversals) |
| Ops/Finance | Reconcile, investigate transactions, issue reversals |
| System (bank/card network) | The counter-party on top-ups/withdrawals |

## 4. Core entities & relationships

```mermaid
classDiagram
    class WalletService {
        -dict wallets
        -list ledger
        -dict transactions
        -dict idempotency
        +create_wallet(id, owner)
        +top_up(wallet, amount, key) Transaction
        +transfer(src, dst, amount, key) Transaction
        +withdraw(wallet, amount, key) Transaction
        +reverse(tx_id, key) Transaction
        +reconcile() dict
    }
    class Wallet {
        +id
        +owner
        +currency
        +balance
        -lock
    }
    class Transaction {
        +id
        +type
        +src
        +dst
        +amount
        +status
        +idempotency_key
    }
    class LedgerEntry {
        +seq
        +tx_id
        +wallet_id
        +delta
    }
    class TxType {
        <<enumeration>>
        TOP_UP
        TRANSFER
        WITHDRAW
        REVERSAL
    }
    class TxStatus {
        <<enumeration>>
        SUCCESS
        FAILED
        REVERSED
    }
    WalletService o-- Wallet
    WalletService o-- Transaction
    WalletService o-- LedgerEntry
    Transaction --> TxType
    Transaction --> TxStatus
    Transaction "1" --> "2" LedgerEntry : produces
    LedgerEntry --> Wallet
```

**Responsibilities (SRP):** `Wallet` = a balance + its lock (a *cache* of the ledger); `LedgerEntry` = one signed movement (immutable); `Transaction` = business intent + outcome; `WalletService` = the only place money moves (`_move`), so invariants live in one function.

## 5. Design decisions & patterns

### 1. Double-entry ledger
Every transaction writes **two entries that sum to zero** (debit source, credit destination). A top-up debits the `SYSTEM` wallet (the outside world) – so **the sum of all ledger entries is always 0**, a one-line global invariant (`reconcile()` checks it). Balances are a cached projection of the ledger; if they ever disagree, the ledger wins.

### 2. Integer minor units
Binary floats can't represent 0.10 exactly; summing them drifts. Store cents/paise as `int` (or `Decimal` with fixed scale). Format only at the edges.

### 3. Atomic transfer with **lock ordering**
Transfer needs both wallet locks. If A→B takes `A` then `B` while B→A takes `B` then `A`, they **deadlock**. Fix: always acquire in a global order (sort by wallet id). The demo hammers six opposing flows with 3,000 transfers: no deadlock, money conserved.

| Option | Pros | Cons |
|---|---|---|
| **Ordered per-wallet locks** (chosen) | Fine-grained, simple, no global bottleneck | Lock order discipline; in-process only |
| Single global lock | Trivial and correct | Serialises *all* transfers |
| Optimistic (version column + retry) | Great for DB, low contention | Retry storms on hot wallets |
| Single-writer per wallet (actor/queue, partitioned by wallet id) | No locks; ordered | Cross-partition transfers need a saga/2PC → [distributed transactions](../../HLD/12-distributed-systems-advanced/02-distributed-transactions-saga-2pc.md) |

### 4. Idempotency
Clients retry on timeouts. Store `idempotency_key → result` *in the same atomic unit* as the money movement. Same key + same request ⇒ return the stored result (failures too!). Same key + **different** request ⇒ reject (`DuplicateRequest`) – a client bug. Concurrent duplicates: the first request registers an in-flight marker; others wait for its result (demo 6: 8 racing threads → one transaction id). See Stripe's write-up on idempotency keys in *Sources*.

### 5. Reversal = compensating transaction
History is never edited. A reversal posts the opposite movement (allowed to overdraw the recipient in this model; real systems might hold/claw back or dispute) and flips the original's status to `REVERSED`.

| Pattern | Where | Why |
|---|---|---|
| [**Command**](../04-behavioral-patterns/04-command.md) (as data) | `Transaction` record | Replayable, auditable intents with a unique id |
| **Single mutation choke-point** | `_move` | One place for validation, locking, ledger append, idempotency |
| [**Facade**](../03-structural-patterns/05-facade.md) | `WalletService` | Simple public API; internals hidden |
| [**State**](../04-behavioral-patterns/05-state.md) (enum) | `TxStatus` | Few transitions: SUCCESS → REVERSED only |
| [**Strategy**](../04-behavioral-patterns/03-strategy.md) (extension) | `LimitPolicy`, `FeePolicy` | Per-KYC-tier limits, fees |

## 6. Implementation (Python)

```python
"""Digital wallet LLD: integer money, immutable double-entry ledger, idempotent operations,
atomic transfers with lock ordering, reversals as compensating transactions, reconciliation."""
from __future__ import annotations

import itertools
import threading
from dataclasses import dataclass, field
from enum import Enum, auto
from typing import Optional

SYSTEM_WALLET = "SYSTEM"  # the 'outside world' (bank / card network): lets top-ups balance


class TxStatus(Enum):
    SUCCESS = auto()
    FAILED = auto()
    REVERSED = auto()


class TxType(Enum):
    TOP_UP = auto()
    TRANSFER = auto()
    WITHDRAW = auto()
    REVERSAL = auto()


class WalletError(Exception): ...
class InsufficientFunds(WalletError): ...
class DuplicateRequest(WalletError): ...
class LimitExceeded(WalletError): ...


@dataclass(frozen=True)
class LedgerEntry:
    """Append-only. Every transaction produces entries that sum to ZERO (double entry)."""
    seq: int
    tx_id: str
    wallet_id: str
    delta: int  # signed minor units (paise/cents); credit > 0, debit < 0


@dataclass(frozen=True)
class Transaction:
    id: str
    type: TxType
    src: str
    dst: str
    amount: int
    status: TxStatus
    idempotency_key: str
    reason: str = ""
    reverses: Optional[str] = None


@dataclass
class Wallet:
    id: str
    owner: str
    currency: str = "INR"
    balance: int = 0  # cache of SUM(ledger deltas) -- the ledger is the source of truth
    lock: threading.Lock = field(default_factory=threading.Lock, repr=False)


def fmt(minor: int) -> str:
    return f"{minor / 100:,.2f}"


class WalletService:
    DAILY_SEND_LIMIT = 50_000_00  # per wallet, minor units (demo: not time-windowed)

    def __init__(self) -> None:
        self.wallets: dict[str, Wallet] = {SYSTEM_WALLET: Wallet(SYSTEM_WALLET, "bank")}
        self.ledger: list[LedgerEntry] = []
        self.transactions: dict[str, Transaction] = {}
        self._idem: dict[str, Transaction] = {}  # idempotency key -> original result
        self._ledger_lock = threading.Lock()  # protects seq + append only (tiny critical section)
        self._idem_lock = threading.Lock()
        self._tx_seq = itertools.count(1)
        self._seq = itertools.count(1)
        self._inflight: dict[str, threading.Event] = {}

    def create_wallet(self, wid: str, owner: str, currency: str = "INR") -> Wallet:
        w = Wallet(wid, owner, currency)
        self.wallets[wid] = w
        return w

    # ---- core: one private method does ALL money movement, so invariants live in one place
    def _move(self, tx_type: TxType, src: str, dst: str, amount: int, key: str, *,
              reason: str = "", reverses: Optional[str] = None, allow_overdraft_src: bool = False) -> Transaction:
        if amount <= 0:
            raise WalletError("amount must be positive")
        if src == dst:
            raise WalletError("cannot transfer to the same wallet")
        # --- idempotency: same key => same outcome, money moves at most once
        with self._idem_lock:
            prior = self._idem.get(key)
            if prior is not None:
                return self._replay(prior, src, dst, amount)
            gate = self._inflight.get(key)
            if gate is None:
                self._inflight[key] = threading.Event()
        if gate is not None:  # a concurrent request with this key is running: wait for its result
            gate.wait()
            return self._replay(self._idem[key], src, dst, amount)
        try:
            a, b = self.wallets[src], self.wallets[dst]
            if a.currency != b.currency and SYSTEM_WALLET not in (src, dst):
                raise WalletError("currency mismatch (needs an FX service)")
            first, second = sorted((a, b), key=lambda w: w.id)  # GLOBAL lock order => no deadlock
            with first.lock, second.lock:
                tx_id = f"tx{next(self._tx_seq):05d}"
                if src != SYSTEM_WALLET and not allow_overdraft_src and a.balance < amount:
                    tx = Transaction(tx_id, tx_type, src, dst, amount, TxStatus.FAILED, key, "insufficient funds", reverses)
                    self.transactions[tx_id] = tx
                    self._idem[key] = tx  # failures are idempotent too: a retry gets the same answer
                    raise InsufficientFunds(f"{src} has {fmt(a.balance)}, needs {fmt(amount)}")
                a.balance -= amount
                b.balance += amount
                tx = Transaction(tx_id, tx_type, src, dst, amount, TxStatus.SUCCESS, key, reason, reverses)
                self.transactions[tx_id] = tx
                self._append(tx_id, src, -amount)  # the two ledger rows + balances commit together
                self._append(tx_id, dst, +amount)
                self._idem[key] = tx
            return tx
        except InsufficientFunds:
            raise
        finally:
            with self._idem_lock:
                ev = self._inflight.pop(key, None)
            if ev:
                if key not in self._idem:  # unexpected error: don't leave waiters hanging
                    self._idem[key] = Transaction("-", tx_type, src, dst, amount, TxStatus.FAILED, key, "error")
                ev.set()

    @staticmethod
    def _replay(prior: Transaction, src: str, dst: str, amount: int) -> Transaction:
        """Same key + same request => same answer (success OR failure). Same key + different request => bug."""
        if (prior.src, prior.dst, prior.amount) != (src, dst, amount):
            raise DuplicateRequest("idempotency key reused with different parameters")
        if prior.status is TxStatus.FAILED:
            raise InsufficientFunds(prior.reason)
        return prior

    def _append(self, tx_id: str, wallet_id: str, delta: int) -> None:
        with self._ledger_lock:
            self.ledger.append(LedgerEntry(next(self._seq), tx_id, wallet_id, delta))

    # ---- public API
    def top_up(self, wallet_id: str, amount: int, key: str) -> Transaction:
        return self._move(TxType.TOP_UP, SYSTEM_WALLET, wallet_id, amount, key)

    def transfer(self, src: str, dst: str, amount: int, key: str) -> Transaction:
        if amount > self.DAILY_SEND_LIMIT:
            raise LimitExceeded("amount exceeds per-transaction limit")
        return self._move(TxType.TRANSFER, src, dst, amount, key)

    def withdraw(self, wallet_id: str, amount: int, key: str) -> Transaction:
        return self._move(TxType.WITHDRAW, wallet_id, SYSTEM_WALLET, amount, key)

    def reverse(self, tx_id: str, key: str) -> Transaction:
        """Never edit history: post an opposite transaction (compensating) and mark the original."""
        orig = self.transactions[tx_id]
        if any(t.reverses == tx_id for t in self.transactions.values()):
            raise WalletError("already reversed")
        if orig.status is not TxStatus.SUCCESS:
            raise WalletError("only successful transactions can be reversed")
        rev = self._move(TxType.REVERSAL, orig.dst, orig.src, orig.amount, key,
                         reason=f"reversal of {tx_id}", reverses=tx_id, allow_overdraft_src=True)
        self.transactions[tx_id] = Transaction(**{**orig.__dict__, "status": TxStatus.REVERSED})
        return rev

    def balance(self, wallet_id: str) -> int:
        return self.wallets[wallet_id].balance

    def statement(self, wallet_id: str) -> list[LedgerEntry]:
        return [e for e in self.ledger if e.wallet_id == wallet_id]

    # ---- audit
    def reconcile(self) -> dict[str, object]:
        by_wallet: dict[str, int] = {}
        for e in self.ledger:
            by_wallet[e.wallet_id] = by_wallet.get(e.wallet_id, 0) + e.delta
        return {
            "ledger_sums_to_zero": sum(e.delta for e in self.ledger) == 0,
            "balances_match_ledger": all(self.wallets[w].balance == by_wallet.get(w, 0) for w in self.wallets),
        }


if __name__ == "__main__":
    svc = WalletService()
    for wid, owner in [("A", "Asha"), ("B", "Bo"), ("C", "Chen")]:
        svc.create_wallet(wid, owner)

    print("== 1. Top-up and transfer ==")
    svc.top_up("A", 1000_00, "k-topup-1")
    t = svc.transfer("A", "B", 250_00, "k-pay-1")
    print(f"{t.id} {t.type.name} {t.src}->{t.dst} {fmt(t.amount)} {t.status.name}")
    print("balances:", {w: fmt(svc.balance(w)) for w in "ABC"})

    print("\n== 2. Idempotency: client retries the same request 3x (timeout, retry) ==")
    for _ in range(3):
        svc.transfer("A", "B", 250_00, "k-pay-1")
    print("A still:", fmt(svc.balance("A")), "| B still:", fmt(svc.balance("B")), "| ledger rows:", len(svc.ledger))
    try:
        svc.transfer("A", "B", 999_00, "k-pay-1")  # same key, different amount
    except DuplicateRequest as e:
        print("key reuse with a different amount ->", e)

    print("\n== 3. Insufficient funds is recorded and is also idempotent ==")
    for attempt in range(2):
        try:
            svc.transfer("C", "A", 10_00, "k-bad-1")
        except InsufficientFunds as e:
            print(f"attempt {attempt + 1}:", e)
    print("FAILED tx recorded:", [x.id for x in svc.transactions.values() if x.status is TxStatus.FAILED])

    print("\n== 4. Reversal (compensating transaction) ==")
    rev = svc.reverse(t.id, "k-rev-1")
    print(f"{rev.id} {rev.reason}; A={fmt(svc.balance('A'))} B={fmt(svc.balance('B'))}; original is now {svc.transactions[t.id].status.name}")
    try:
        svc.reverse(t.id, "k-rev-2")
    except WalletError as e:
        print("second reversal ->", e)

    print("\n== 5. Concurrent opposing transfers (A->B and B->C->A) ==")
    svc.top_up("B", 500_00, "k-topup-2")
    svc.top_up("C", 500_00, "k-topup-3")
    before = sum(svc.balance(w) for w in svc.wallets)

    def spam(src: str, dst: str, tag: str) -> None:
        for i in range(500):
            try:
                svc.transfer(src, dst, 1_00, f"{tag}-{i}")
            except InsufficientFunds:
                pass

    ts = [threading.Thread(target=spam, args=p) for p in
          [("A", "B", "ab"), ("B", "A", "ba"), ("B", "C", "bc"), ("C", "B", "cb"), ("C", "A", "ca"), ("A", "C", "ac")]]
    [x.start() for x in ts]; [x.join() for x in ts]
    print("finished without deadlock; total money conserved:", before == sum(svc.balance(w) for w in svc.wallets))
    print("any negative balance:", any(svc.balance(w) < 0 for w in "ABC"))

    print("\n== 6. Same idempotency key from 8 threads at once ==")
    results = []
    ts = [threading.Thread(target=lambda: results.append(svc.transfer("A", "C", 7_00, "k-race").id)) for _ in range(8)]
    [x.start() for x in ts]; [x.join() for x in ts]
    print("distinct transaction ids returned:", sorted(set(results)))

    print("\n== 7. Reconciliation ==")
    print(svc.reconcile())
    print("A's last 3 statement lines:", [(e.tx_id, fmt(e.delta)) for e in svc.statement("A")[-3:]])
```

**Demo output (real run, Python 3.14):**

```text
== 1. Top-up and transfer ==
tx00002 TRANSFER A->B 250.00 SUCCESS
balances: {'A': '750.00', 'B': '250.00', 'C': '0.00'}

== 2. Idempotency: client retries the same request 3x (timeout, retry) ==
A still: 750.00 | B still: 250.00 | ledger rows: 4
key reuse with a different amount -> idempotency key reused with different parameters

== 3. Insufficient funds is recorded and is also idempotent ==
attempt 1: C has 0.00, needs 10.00
attempt 2: insufficient funds
FAILED tx recorded: ['tx00003']

== 4. Reversal (compensating transaction) ==
tx00004 reversal of tx00002; A=1,000.00 B=0.00; original is now REVERSED
second reversal -> already reversed

== 5. Concurrent opposing transfers (A->B and B->C->A) ==
finished without deadlock; total money conserved: True
any negative balance: False

== 6. Same idempotency key from 8 threads at once ==
distinct transaction ids returned: ['tx03007']

== 7. Reconciliation ==
{'ledger_sums_to_zero': True, 'balances_match_ledger': True}
A's last 3 statement lines: [('tx03005', '-1.00'), ('tx03006', '-1.00'), ('tx03007', '-7.00')]
```

*Note: transaction ids in section 5/6 vary run to run only if thread interleaving changes the number of successful micro-transfers; the invariants (conservation, no negatives, one id for the racing key) always hold.*

## 7. Concurrency & consistency considerations

- **Atomicity in-process:** both wallets' locks are held while balances change *and* both ledger rows are appended, so no reader (holding a wallet lock) can see a half-done transfer. The ledger itself has a tiny lock only for sequence/append.
- **Lock ordering** prevents deadlock; **lock hold time** is O(1). A `SYSTEM` wallet is a **hot lock** (every top-up/withdraw touches it) – in production don't lock it: it has no balance constraint, so use append-only entries and aggregate later.
- **Hot wallets** (a popular merchant receiving thousands of payments/sec): per-wallet locking serialises credits. Options: sub-wallets/sharded balances summed on read, batching credits, or an async ledger with a single-writer log per wallet.
- **Persistence:** `BEGIN; SELECT … FOR UPDATE` both wallets **ordered by id**; check balance; insert two ledger rows and the transaction (unique constraint on `idempotency_key`); `UPDATE` balances; `COMMIT`. A unique-key violation = duplicate request → fetch and return the stored result. → [transactions & isolation](../../HLD/05-databases/07-transactions-and-isolation.md).
- **Crash safety:** if the process dies mid-transfer in a real system, the DB transaction rolls back – that is what "atomic" must mean. For cross-service transfers use **saga + outbox** (debit, then credit via event; compensate on failure) → [distributed transactions](../../HLD/12-distributed-systems-advanced/02-distributed-transactions-saga-2pc.md).
- **Failed attempts are recorded and idempotent** too, so retries get a consistent answer.
- **Reconciliation** (`reconcile()`): (1) ledger sums to zero; (2) every cached balance equals the sum of its entries. Run continuously in production and alert on drift.
- More: [concurrency fundamentals](../05-concurrency/01-concurrency-fundamentals.md) (deadlock & lock ordering).

## 8. Extensibility — "what if the interviewer adds…"

| Follow-up | How the design absorbs it |
|---|---|
| **Fees / cashback** | A `FeePolicy` strategy adds extra ledger entries (to a `FEES` wallet) *inside the same atomic move* so totals still sum to zero |
| **Daily/monthly limits, KYC tiers** | `LimitPolicy` strategy queried before `_move`; counters in a windowed store |
| **Multi-currency** | Wallet per currency; FX service creates two linked transactions via a house FX wallet |
| **Holds / authorisations** (pre-auth then capture) | Split balance into `available` and `held`; hold = ledger entries to a `HOLD` account; capture/release complete it |
| **Scheduled/recurring payments** | Scheduler enqueues transfers with deterministic idempotency keys (`schedule_id:run_date`) |
| **Event notifications** | [Observer](../04-behavioral-patterns/02-observer.md) / outbox → [notification system](./24-notification-system.md) |
| **Statement pagination & export** | Index ledger by `(wallet_id, seq)`; cursor pagination |
| **Disputes / chargebacks** | Reversal workflow with states `DISPUTED`; clawback policy |
| **Scale-out** | Partition wallets by id; cross-partition transfers via saga or two-phase commit; see [HLD wallet](../../HLD/13-case-studies/21-digital-wallet-upi.md) |

## 9. Testing approach

1. **Happy path:** top-up then transfer; balances, ledger rows (2 per tx), statement.
2. **Insufficient funds** → `FAILED` transaction recorded; balances unchanged; retry returns the same error.
3. **Idempotency:** same key ×N → one ledger pair; different payload with same key → `DuplicateRequest`.
4. **Concurrent duplicate keys** (8 threads) → one transaction id.
5. **Deadlock test:** opposing transfer storms with a watchdog timeout – the test fails if it doesn't finish.
6. **Conservation property test:** random operations, then `sum(balances) == 0` including `SYSTEM`, no negatives, `reconcile()` is all `True`.
7. **Reversal:** balances restored; second reversal rejected; reversing a FAILED tx rejected.
8. **Invalid input:** zero/negative amounts, same-wallet transfer, unknown wallet, currency mismatch.
9. **Fault injection** (persistent version): crash between ledger insert and balance update → recovery restores consistency.

## 10. Interview Q&A

| # | Question | Model answer |
|---|---|---|
| 1 | Why not store just a balance? | A balance alone has no audit trail and can't be verified. An immutable ledger is the truth; balances are a cache you can rebuild and reconcile. |
| 2 | Why integers for money? | Float rounding errors; use minor units (int) or fixed-scale `Decimal`. |
| 3 | How do you avoid deadlock in transfers? | Acquire the two wallet locks in a global total order (e.g. by id). Opposing transfers then queue instead of cycling. |
| 4 | How does idempotency work and where is the key stored? | Client sends a unique key; server stores `key → result` atomically with the money movement (unique constraint). Retries return the stored result; mismatched payload is an error. |
| 5 | What if the response is lost after success? | Client retries with the same key → server returns the original success without moving money again. |
| 6 | Reversal vs delete/update? | Never mutate history: post an opposite transaction referencing the original; both remain auditable. |
| 7 | Complexity of a transfer? | O(1) time (two locks, two appends); space O(1) per transaction; statement queries O(k) with an index. |
| 8 | How do you handle a hot merchant wallet? | Shard the balance into N sub-accounts, batch credits, or use a single-writer log; reads sum sub-balances. |
| 9 | Transfer across two services/shards? | Saga: debit (with idempotency), emit event, credit; on failure compensate. Or 2PC where available. Use an outbox for reliable events. |
| 10 | How do you detect corruption/bugs? | Reconciliation: ledger sums to zero; cached balances = ledger sums; compare to bank statements daily. |
| 11 | Isolation level needed (DB)? | Row locks (`FOR UPDATE`) or serializable with retries; read-committed alone allows lost updates if you read-modify-write without locking. |
| 12 | Where would limits and fees live? | In policy objects consulted in the same atomic unit; fee entries keep the zero-sum property. |

## 11. Common mistakes / red flags

- ❌ `float` money; or rounding at every step.
- ❌ Mutating balances with no ledger/audit trail.
- ❌ Debit and credit as two separate operations with a window of inconsistency.
- ❌ Locking `src` then `dst` in arbitrary order (deadlock) or a single global lock for everything.
- ❌ No idempotency; or idempotency stored *outside* the atomic unit (double-spend on crash).
- ❌ Reusing an idempotency key for a different request silently.
- ❌ Check-then-act on balance without holding the lock.
- ❌ Editing/deleting transactions instead of compensating.
- ❌ Forgetting to record failures (retry gets a different answer).

## 12. Level calibration

| Level | What the answer looks like |
|---|---|
| **Mid (SDE-2)** | Wallet/Transaction entities, top-up/transfer with balance checks, a lock, basic statement. |
| **Senior** | Double-entry ledger, integer money, ordered locks, idempotency keys incl. failures and concurrent duplicates, reversals, reconciliation, race/deadlock tests. |
| **Staff** | End-to-end consistency across services (saga/outbox), partitioning and hot accounts, regulatory/audit requirements, reconciliation with external ledgers, holds/captures, observability of money invariants, disaster recovery. |

## Sources

- Problem framing: [ashishps1/awesome-low-level-design](https://github.com/ashishps1/awesome-low-level-design) and [donnemartin/system-design-primer](https://github.com/donnemartin/system-design-primer) (paraphrased; code and analysis original).
- Background: [Stripe – Designing robust and predictable APIs with idempotency](https://stripe.com/blog/idempotency); [Double-entry bookkeeping (Wikipedia)](https://en.wikipedia.org/wiki/Double-entry_bookkeeping).
