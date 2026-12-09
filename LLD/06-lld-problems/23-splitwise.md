# Design Splitwise (LLD)

> **Difficulty:** Medium–Hard · **Frequently reported at:** Flipkart, Uber, Walmart Labs, Atlassian, Amazon (expense-sharing is a staple machine-coding round) · **Time budget:** 60 min
> **Patterns used:** [Strategy](../04-behavioral-patterns/03-strategy.md) (split types), [Factory](../02-creational-patterns/02-factory-method.md) (strategy creation, optional), [Observer](../04-behavioral-patterns/02-observer.md) (notifications, optional), [Facade](../03-structural-patterns/05-facade.md) (`ExpenseManager`)
> **Roadmap topic mapped:** algorithms in LLD (graphs/heaps), money handling → [roadmap → LLD map](../07-topic-mapping/01-roadmap-to-lld-map.md) · related: [Digital wallet](./22-digital-wallet.md)

## 1. Problem statement & clarifying questions

Design an expense-sharing app: friends add shared expenses ("I paid 300 for dinner, split among four of us"), the app tracks **who owes whom**, and can **simplify** debts so that few payments settle everyone.

| Question | Why it matters | Assumed answer |
|---|---|---|
| Split types? | Strategy | Equal, exact amounts, percentages, (shares/weights as a bonus) |
| Groups or just friends? | Model | Groups with members; expenses belong to a group |
| Multiple payers per expense? | Complexity | Single payer (extension: multi-payer) |
| Currency? | Money | Single currency, **integer cents** |
| Rounding? | Correctness | Splits must add up *exactly*; leftover cents distributed deterministically |
| Debt simplification? | Algorithm | Yes: minimise number of payments (greedy min-cash-flow) |
| Settle up / partial payments? | Ledger | Yes, any amount; overpayment becomes a credit |
| Edit/delete expenses? | Audit | Out of scope here (extension: reverse + re-add) |

## 2. Requirements

**Functional**
- Add expense: payer, total, participants, split strategy; validate the split.
- Show balances: pairwise ("Bo owes Asha 420") and per-user net.
- **Simplify debts** across the group.
- Settle up (record a payment between two users).

**Non-functional**
- **Exact arithmetic** – shares always sum to the amount; no float drift.
- **Consistency under concurrency** – the books always net to zero.
- Add new split types without touching the manager.

**Out of scope:** UI, currencies/FX, recurring expenses, receipts, notifications transport, authentication.

## 3. Actors & use cases

| Actor | Use cases |
|---|---|
| Member | Add expense, view own balances, settle up |
| Group admin | Create group, add/remove members |
| System | Simplify debts, send reminders (extension) |

## 4. Core entities & relationships

```mermaid
classDiagram
    class ExpenseManager {
        -dict owes
        +add_expense(group, desc, payer, amount, participants, strategy) Expense
        +settle(payer, receiver, cents)
        +pairwise() list
        +net_balances() dict
        +simplify() list
        +adopt_simplified(users)
    }
    class Group {
        +name
        +members
        +expenses
    }
    class Expense {
        +paid_by
        +amount
        +owed
    }
    class User {
        +id
        +name
    }
    class SplitStrategy {
        <<interface>>
        +shares(amount, participants) dict
    }
    class EqualSplit
    class ExactSplit
    class PercentSplit
    class SharesSplit
    ExpenseManager --> Group
    Group o-- User
    Group o-- Expense
    Expense --> User : paid_by
    ExpenseManager ..> SplitStrategy : uses
    SplitStrategy <|.. EqualSplit
    SplitStrategy <|.. ExactSplit
    SplitStrategy <|.. PercentSplit
    SplitStrategy <|.. SharesSplit
```

**Responsibilities (SRP):** strategies *only* turn `(amount, participants)` into per-person shares; `Expense` is an immutable record; `ExpenseManager` maintains the debt graph and offers queries/simplification.

## 5. Design decisions & patterns

### 1. Split strategies
[**Strategy**](../04-behavioral-patterns/03-strategy.md) – one class per split rule, all returning `dict[User, cents]`. The manager validates `sum(shares) == amount` *after* calling any strategy, so a buggy custom strategy can't corrupt balances.

| Type | Input | Validation |
|---|---|---|
| Equal | participants | – (remainder cents distributed) |
| Exact | `user → cents` | sum equals amount; every participant present |
| Percent | `user → %` | percents sum to 100 |
| Shares | `user → weight` | weights > 0 |

**Rounding:** 100.00 split three ways is 33.33 × 3 = 99.99 – one cent is missing. Use the **largest-remainder method**: floor each share, then give the leftover cents to the participants with the largest fractional remainders (ties by index). Deterministic, exact, and fair to within one cent. (Extension: rotate who gets the extra cent across expenses so it isn't always the same person – demo 4 shows how it accumulates.)

### 2. Balance representation
`owes[debtor][creditor] = cents`, always **netted** (never both directions positive). Adding an expense for each non-payer participant creates debt `participant → payer`, first cancelling any opposite debt. Net per user = `Σ owed to them − Σ they owe`; the sum over all users is **always 0**.

### 3. Debt simplification = minimum cash flow
Compute each person's **net balance**. Creditors have net > 0, debtors < 0. Two heaps:
- max-heap of creditors (by amount), max-heap of debtors (by amount owed).
- Repeatedly pop the largest of each, transfer `min(c, d)`, push back the remainder.

```text
while creditors and debtors:
    c = pop max creditor ; d = pop max debtor
    pay = min(c.amount, d.amount) ; record (d -> c, pay)
    push back whichever has a remainder
```

Each iteration **settles at least one person completely**, so the number of payments is at most **n − 1** for n people with non-zero balances. Complexity **O(n log n)**. Honest caveat: finding the *true* minimum number of transactions is **NP-hard** (equivalent to partitioning the balances into the maximum number of zero-sum subsets, each needing |subset|−1 payments); the greedy heap approach is the standard interview answer and is optimal in the common case, but not always. Demo: 7 pairwise debts → 4 payments.

**Important:** the simplified plan *re-routes* money – Eli is told to pay Asha 1,100 even though Eli's original debts were 600 to Asha and 500 to Chen. That's valid because net positions are unchanged, but you must **replace** the old debts with the plan (`adopt_simplified`) before recording settlements; applying plan payments on top of the old pairwise debts leaves a mess.

| Pattern | Where | Why |
|---|---|---|
| [**Strategy**](../04-behavioral-patterns/03-strategy.md) | `SplitStrategy` | New split types (by weight, by item, by income) = new class |
| [**Facade**](../03-structural-patterns/05-facade.md) | `ExpenseManager` | One API over the debt graph |
| **Value objects** | `User` (frozen), `Expense` | Safe dictionary keys, no accidental mutation |
| [**Observer**](../04-behavioral-patterns/02-observer.md) (extension) | notify "Asha added 'Hotel' – you owe 600" | Decouples from notification channels |

## 6. Implementation (Python)

```python
"""Splitwise LLD: split strategies (equal/exact/percent/shares), pairwise balances,
debt simplification via min-cash-flow with two heaps, settle-up."""
from __future__ import annotations

import heapq
import threading
import uuid
from abc import ABC, abstractmethod
from collections import defaultdict
from dataclasses import dataclass, field
from typing import Optional

# All money is integer cents: no float drift, and rounding remainders are distributed explicitly.


class SplitError(Exception): ...


@dataclass(frozen=True)
class User:
    id: str
    name: str


# ------------------------------------------------------------------ split Strategy
class SplitStrategy(ABC):
    @abstractmethod
    def shares(self, amount: int, participants: list[User]) -> dict[User, int]:
        """Return how many cents each participant OWES for this expense. Must sum to `amount`."""


def _distribute(amount: int, weights: list[int]) -> list[int]:
    """Largest-remainder method: split `amount` proportionally; leftover cents go to the largest fractions."""
    total = sum(weights)
    base = [amount * w // total for w in weights]
    leftover = amount - sum(base)
    order = sorted(range(len(weights)), key=lambda i: (-(amount * weights[i] % total), i))
    for i in order[:leftover]:
        base[i] += 1
    return base


class EqualSplit(SplitStrategy):
    def shares(self, amount, participants):
        return dict(zip(participants, _distribute(amount, [1] * len(participants))))


class ExactSplit(SplitStrategy):
    def __init__(self, exact: dict[User, int]) -> None:
        self.exact = exact

    def shares(self, amount, participants):
        if set(self.exact) != set(participants):
            raise SplitError("exact amounts must be given for every participant")
        if sum(self.exact.values()) != amount:
            raise SplitError(f"exact amounts sum to {sum(self.exact.values())}, expected {amount}")
        return dict(self.exact)


class PercentSplit(SplitStrategy):
    def __init__(self, percents: dict[User, int]) -> None:  # whole percents; use basis points for finer
        self.percents = percents

    def shares(self, amount, participants):
        if set(self.percents) != set(participants):
            raise SplitError("percentages must be given for every participant")
        if sum(self.percents.values()) != 100:
            raise SplitError("percentages must add up to 100")
        return dict(zip(participants, _distribute(amount, [self.percents[u] for u in participants])))


class SharesSplit(SplitStrategy):  # e.g. 2 nights vs 3 nights: weights, not percents
    def __init__(self, weights: dict[User, int]) -> None:
        self.weights = weights

    def shares(self, amount, participants):
        if set(self.weights) != set(participants) or any(w <= 0 for w in self.weights.values()):
            raise SplitError("positive weights are required for every participant")
        return dict(zip(participants, _distribute(amount, [self.weights[u] for u in participants])))


@dataclass
class Expense:
    id: str
    description: str
    paid_by: User
    amount: int
    owed: dict[User, int]


@dataclass
class Group:
    name: str
    members: list[User] = field(default_factory=list)
    expenses: list[Expense] = field(default_factory=list)


# ------------------------------------------------------------------ the ledger of balances
class ExpenseManager:
    def __init__(self) -> None:
        # owes[debtor][creditor] = cents. Invariant: never both owes[a][b] and owes[b][a] > 0.
        self.owes: dict[User, dict[User, int]] = defaultdict(lambda: defaultdict(int))
        self._lock = threading.RLock()

    def add_expense(self, group: Group, desc: str, paid_by: User, amount: int,
                    participants: list[User], strategy: SplitStrategy) -> Expense:
        if amount <= 0:
            raise SplitError("amount must be positive")
        if not {paid_by, *participants} <= set(group.members):
            raise SplitError("everyone must be a group member")
        owed = strategy.shares(amount, participants)
        if sum(owed.values()) != amount:  # defence in depth: a buggy custom strategy cannot corrupt balances
            raise SplitError("strategy shares do not add up to the amount")
        exp = Expense(uuid.uuid4().hex[:6], desc, paid_by, amount, owed)
        with self._lock:
            group.expenses.append(exp)
            for user, share in owed.items():
                if user != paid_by:
                    self._add_debt(user, paid_by, share)
        return exp

    def _add_debt(self, debtor: User, creditor: User, cents: int) -> None:
        reverse = self.owes[creditor][debtor]  # net against an existing opposite debt
        if reverse >= cents:
            self.owes[creditor][debtor] -= cents
        else:
            self.owes[creditor][debtor] = 0
            self.owes[debtor][creditor] += cents - reverse

    def settle(self, payer: User, receiver: User, cents: int) -> None:
        """payer hands cash to receiver: reduces what payer owes receiver (or creates a credit if overpaid)."""
        with self._lock:
            self._add_debt(receiver, payer, cents)  # modelled as receiver 'owing' payer, which nets it off

    def pairwise(self) -> list[tuple[str, str, int]]:
        with self._lock:
            return sorted((d.name, c.name, v) for d, row in self.owes.items() for c, v in row.items() if v > 0)

    def net_balances(self) -> dict[User, int]:
        """+ = is owed money (creditor), - = owes money (debtor). Always sums to zero."""
        net: dict[User, int] = defaultdict(int)
        with self._lock:
            for d, row in self.owes.items():
                for c, v in row.items():
                    net[d] -= v
                    net[c] += v
        return {u: v for u, v in net.items() if v}

    def adopt_simplified(self, users_by_name: dict[str, User]) -> list[tuple[str, str, int]]:
        """Replace the pairwise web of debts with the simplified plan (same net positions, fewer edges)."""
        with self._lock:
            plan = self.simplify()
            self.owes = defaultdict(lambda: defaultdict(int))
            for debtor, creditor, cents in plan:
                self.owes[users_by_name[debtor]][users_by_name[creditor]] = cents
            return plan

    # ---- min cash flow
    def simplify(self) -> list[tuple[str, str, int]]:
        """Greedy: repeatedly settle the biggest debtor against the biggest creditor.
        Each step zeroes at least one person => at most (n-1) payments for n people with non-zero balance.
        Time O(n log n). (Truly minimal is NP-hard: it is a zero-sum subset partitioning problem.)"""
        net = self.net_balances()
        creditors = [(-v, u.name) for u, v in net.items() if v > 0]  # max-heap via negation
        debtors = [(v, u.name) for u, v in net.items() if v < 0]     # most negative first
        heapq.heapify(creditors)
        heapq.heapify(debtors)
        payments: list[tuple[str, str, int]] = []
        while creditors and debtors:
            c_neg, creditor = heapq.heappop(creditors)
            d_neg, debtor = heapq.heappop(debtors)
            pay = min(-c_neg, -d_neg)
            payments.append((debtor, creditor, pay))
            if -c_neg > pay:
                heapq.heappush(creditors, (c_neg + pay, creditor))
            if -d_neg > pay:
                heapq.heappush(debtors, (d_neg + pay, debtor))
        return payments


def show(label: str, rows: list[tuple[str, str, int]]) -> None:
    print(label)
    for d, c, v in rows:
        print(f"   {d:<6} pays {c:<6} {v / 100:>8.2f}")
    if not rows:
        print("   (all settled)")


if __name__ == "__main__":
    a, b, c, d, e = (User(x.lower(), x) for x in ["Asha", "Bo", "Chen", "Dev", "Eli"])
    group = Group("Goa trip", [a, b, c, d, e])
    mgr = ExpenseManager()

    print("== 1. Split strategies on one 100.00 bill among Asha, Bo, Chen ==")
    trio = [a, b, c]
    print("equal   :", {u.name: s for u, s in EqualSplit().shares(10000, trio).items()}, "(cents; 33.34 + 33.33 + 33.33)")
    print("exact   :", {u.name: s for u, s in ExactSplit({a: 5000, b: 3000, c: 2000}).shares(10000, trio).items()})
    print("percent :", {u.name: s for u, s in PercentSplit({a: 50, b: 30, c: 20}).shares(10000, trio).items()})
    print("shares  :", {u.name: s for u, s in SharesSplit({a: 2, b: 2, c: 1}).shares(10000, trio).items()})
    for bad in (lambda: ExactSplit({a: 5000, b: 3000, c: 1000}).shares(10000, trio),
                lambda: PercentSplit({a: 50, b: 30, c: 30}).shares(10000, trio)):
        try:
            bad()
        except SplitError as err:
            print("invalid ->", err)

    print("\n== 2. Trip expenses ==")
    mgr.add_expense(group, "Hotel", a, 300_000, [a, b, c, d, e], EqualSplit())            # 3000.00 by Asha
    mgr.add_expense(group, "Dinner", b, 45_000, [a, b, c], PercentSplit({a: 40, b: 40, c: 20}))  # 450.00 by Bo
    mgr.add_expense(group, "Scooters", c, 120_000, [c, d, e], ExactSplit({c: 20000, d: 50000, e: 50000}))  # 1200 by Chen
    mgr.add_expense(group, "Taxi", d, 10_000, [a, d], SharesSplit({a: 1, d: 3}))          # 100.00 by Dev
    show("pairwise balances (who owes whom):", mgr.pairwise())
    print("net:", {u.name: v / 100 for u, v in sorted(mgr.net_balances().items(), key=lambda kv: kv[0].name)},
          "| sums to", sum(mgr.net_balances().values()))

    print()
    plan = mgr.simplify()
    show(f"simplified plan ({len(plan)} payments instead of {len(mgr.pairwise())}):", plan)

    print("\n== 3. Adopt the simplified debts, then everyone pays what the plan says ==")
    by_name = {u.name: u for u in group.members}
    mgr.adopt_simplified(by_name)
    print("net positions unchanged by simplification:", sorted(v for v in mgr.net_balances().values()))
    for debtor, creditor, cents in plan:
        mgr.settle(by_name[debtor], by_name[creditor], cents)
    show("remaining pairwise balances after settle-up:", mgr.pairwise())
    mgr.settle(by_name["Bo"], by_name["Asha"], 500)   # Bo over-pays by 5.00 -> becomes a credit
    show("after Bo over-pays Asha by 5.00:", mgr.pairwise())

    print("\n== 4. Rounding stays exact: 100.00 / 3 people, repeated 1000 times ==")
    m2 = ExpenseManager()
    g2 = Group("g", [a, b, c])
    for _ in range(1000):
        m2.add_expense(g2, "x", a, 10000, [a, b, c], EqualSplit())
    print("Bo owes Asha:", m2.owes[b][a], "cents | Chen owes Asha:", m2.owes[c][a], "cents | total cents conserved:",
          m2.owes[b][a] + m2.owes[c][a] == 1000 * 10000 - sum(ex.owed[a] for ex in g2.expenses))

    print("\n== 5. Concurrent expenses keep the books balanced ==")
    m3 = ExpenseManager()
    g3 = Group("g", [a, b, c, d])
    users = [a, b, c, d]
    ts = [threading.Thread(target=lambda i=i: [m3.add_expense(g3, "t", users[i % 4], 1000 + i, users, EqualSplit()) for _ in range(200)])
          for i in range(8)]
    [t.start() for t in ts]; [t.join() for t in ts]
    print("net balances sum to zero:", sum(m3.net_balances().values()) == 0, "| expenses recorded:", len(g3.expenses))
```

**Demo output (real run, Python 3.14):**

```text
== 1. Split strategies on one 100.00 bill among Asha, Bo, Chen ==
equal   : {'Asha': 3334, 'Bo': 3333, 'Chen': 3333} (cents; 33.34 + 33.33 + 33.33)
exact   : {'Asha': 5000, 'Bo': 3000, 'Chen': 2000}
percent : {'Asha': 5000, 'Bo': 3000, 'Chen': 2000}
shares  : {'Asha': 4000, 'Bo': 4000, 'Chen': 2000}
invalid -> exact amounts sum to 9000, expected 10000
invalid -> percentages must add up to 100

== 2. Trip expenses ==
pairwise balances (who owes whom):
   Bo     pays Asha     420.00
   Chen   pays Asha     600.00
   Chen   pays Bo        90.00
   Dev    pays Asha     575.00
   Dev    pays Chen     500.00
   Eli    pays Asha     600.00
   Eli    pays Chen     500.00
net: {'Asha': 2195.0, 'Bo': -330.0, 'Chen': 310.0, 'Dev': -1075.0, 'Eli': -1100.0} | sums to 0

simplified plan (4 payments instead of 7):
   Eli    pays Asha    1100.00
   Dev    pays Asha    1075.00
   Bo     pays Chen     310.00
   Bo     pays Asha      20.00

== 3. Adopt the simplified debts, then everyone pays what the plan says ==
net positions unchanged by simplification: [-110000, -107500, -33000, 31000, 219500]
remaining pairwise balances after settle-up:
   (all settled)
after Bo over-pays Asha by 5.00:
   Asha   pays Bo         5.00

== 4. Rounding stays exact: 100.00 / 3 people, repeated 1000 times ==
Bo owes Asha: 3333000 cents | Chen owes Asha: 3333000 cents | total cents conserved: True

== 5. Concurrent expenses keep the books balanced ==
net balances sum to zero: True | expenses recorded: 1600
```

## 7. Concurrency & consistency considerations

- **Invariant:** the sum of all net balances is 0 and per-pair debts are netted. `add_expense` mutates *several* pairs (one per participant), so it holds the manager's lock for the whole update → readers never see half an expense (demo 5: 8 threads × 200 expenses, still zero-sum).
- **Granularity:** a lock per group is enough (groups are independent); a global lock is simplest for an interview.
- **Validation outside the lock:** strategy computation is pure and runs before locking; only the mutation is inside.
- **Persistence:** store expenses as an immutable event log (`expense`, `expense_share`); derive balances by aggregation or maintain a `balance(group, debtor, creditor)` table updated in the same DB transaction as the expense insert. Settlement is another append-only row. Simplification is a read-time computation (don't store simplified debts as truth).
- **Concurrent edits** (two people adding expenses at once): additive, so order doesn't matter – a nice property of this model. Deleting/editing an expense = append a reversing expense + the corrected one.
- **Idempotency:** client-provided expense id prevents double-adding on retry (see [idempotent operations](../../HLD/07-asynchronism/04-idempotent-operations.md)).

## 8. Extensibility — "what if the interviewer adds…"

| Follow-up | How the design absorbs it |
|---|---|
| **Multiple payers** | `paid: dict[User, cents]`; net = paid − owed per user; debts derived from the net |
| **Itemised splits** (each item shared by different people) | A `ItemizedSplit` strategy summing per-item `EqualSplit`s |
| **Edit / delete expense** | Reverse the original (negate shares) then add the corrected one; keep the history |
| **Multi-currency** | Store currency per expense; convert to the group's base currency at the expense date; keep rate for audit |
| **Recurring expenses (rent)** | Scheduler creating expenses with deterministic ids |
| **Group-level simplification vs. global** | `simplify(group)` filters to members; global across groups needs per-group ledgers merged by user |
| **Settle via payment app** | `settle` triggers a [wallet transfer](./22-digital-wallet.md) with an idempotency key |
| **Reminders** | Scheduled job over `pairwise()`; Observer-driven notifications → [notification system](./24-notification-system.md) |
| **Fairer rounding** | Rotate the leftover-cent recipient (e.g. by expense id hash) |

## 9. Testing approach

1. **Split strategies:** equal for 3, 4, 7 people → sum exactly equals amount; percent 33/33/34; exact with wrong total rejected; percent not summing to 100 rejected.
2. **Largest remainder:** property test – for random amounts/weights, `sum(shares) == amount` and each share within 1 cent of the exact proportion.
3. **Netting:** A owes B 10, then B's expense makes B owe A 4 → A owes B 6 (no two-way debts).
4. **Net balances sum to zero** after random sequences of expenses and settlements.
5. **Simplification:** result has ≤ n−1 payments; applying them yields all-zero net balances; classic cases: chain A→B→C (becomes A→C), cycle A→B→C→A (becomes nothing).
6. **Settle up** partial and overpayment (credit appears in the other direction).
7. **Validation:** payer/participants must be group members; negative or zero amount rejected.
8. **Concurrency:** many threads adding expenses → zero-sum and expense count correct.

## 10. Interview Q&A

| # | Question | Model answer |
|---|---|---|
| 1 | Why Strategy for splits? | Each split type is a self-contained algorithm with its own validation; new types don't modify the manager (Open/Closed). |
| 2 | How do you handle rounding? | Integer cents + largest-remainder allocation so shares sum exactly; optionally rotate who gets the extra cent. |
| 3 | How do you track who owes whom? | `owes[debtor][creditor]` netted per pair; or just net balance per user (enough for simplification). |
| 4 | Explain debt simplification. | Compute net balance per person; repeatedly match the largest debtor with the largest creditor using two heaps; each step clears at least one person ⇒ ≤ n−1 transfers, O(n log n). |
| 5 | Is that the minimum number of transactions? | Not always – the true minimum is NP-hard (partition into the max number of zero-sum groups). Greedy is the practical answer; an exact search (bitmask DP/backtracking) works for small n (~≤ 12–20). |
| 6 | Why store money as integers? | Floats can't represent decimals exactly; sums drift and "split sums" stop matching the total. |
| 7 | What's the complexity of `add_expense`? | O(p) for p participants (strategy + p updates). Balances queries O(pairs); simplify O(n log n). |
| 8 | How do you make it thread-safe? | Lock around the multi-pair mutation (per group); strategies are pure functions computed outside the lock. |
| 9 | How would you persist and scale? | Append-only expenses/shares/settlements; balances table or aggregation; partition by group id; simplification computed on read. |
| 10 | How do you support editing an expense? | Reverse + re-add (event-sourcing style) so history and balances stay consistent. |
| 11 | What if the payer is not a participant? | Fine: payer fronts the money for others; they're simply not in `participants` (they get paid back in full). |
| 12 | How do you verify correctness? | Invariants: shares sum to amount; per-user nets sum to 0; after executing the simplified plan all nets are 0. Property-based tests. |

## 11. Common mistakes / red flags

- ❌ `float` amounts; splitting `100/3` and losing a cent.
- ❌ Not validating exact/percent totals.
- ❌ Hard-coding split types in `if/elif` chains inside `add_expense`.
- ❌ Keeping two-way debts (`A→B 10` *and* `B→A 4`) instead of netting.
- ❌ Mutating shared balances without a lock (lost updates).
- ❌ Claiming the greedy simplification is always the true minimum.
- ❌ Applying a simplified plan on top of old pairwise debts instead of replacing them.
- ❌ Treating the payer incorrectly (payer's own share must not become a debt to themselves).

## 12. Level calibration

| Level | What the answer looks like |
|---|---|
| **Mid (SDE-2)** | Users/groups/expenses, equal/exact/percent via a clean abstraction, balance sheet that nets correctly, settle up. |
| **Senior** | Strategy + integer cents + largest-remainder rounding, heap-based simplification with complexity and correctness argument, concurrency-safe updates, strong tests (property-style). |
| **Staff** | Discusses NP-hardness and exact vs greedy, event-sourced ledger and audits, multi-currency/FX history, scaling by group partition, integration with payments (idempotent settlements) and fairness/UX of simplification. |

## Sources

- Problem framing: [ashishps1/awesome-low-level-design](https://github.com/ashishps1/awesome-low-level-design) and [donnemartin/system-design-primer](https://github.com/donnemartin/system-design-primer) (paraphrased; code and analysis original).
- Algorithm background: minimum cash flow / "settle up" debt-simplification problem (classic greedy with max-heaps; general minimisation is NP-hard).
