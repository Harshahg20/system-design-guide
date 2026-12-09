# Design a Library Management System (LLD)

> **Difficulty:** Medium · **Frequently reported at:** Amazon, Microsoft, Walmart Labs and many "classic OOD" lists (appears in Grokking-style OOD courses) · **Time budget:** 45 min
> **Patterns used:** [Strategy](../04-behavioral-patterns/03-strategy.md) (search, fines), [Observer](../04-behavioral-patterns/02-observer.md) (hold-ready notifications), [Facade](../03-structural-patterns/05-facade.md) (`Library`), [State](../04-behavioral-patterns/05-state.md) (copy lifecycle)
> **Roadmap topic mapped:** domain modelling, queues/fairness → [roadmap → LLD map](../07-topic-mapping/01-roadmap-to-lld-map.md) · similar: [Movie ticket booking](./26-movie-ticket-booking.md)

## 1. Problem statement & clarifying questions

Design a library system: members search a catalogue, borrow and return physical books, renew loans, reserve ("hold") titles that are out, and pay fines for late returns.

| Question | Why it matters | Assumed answer |
|---|---|---|
| Title vs physical copy? | Core modelling decision | **Book** (metadata, ISBN) vs **BookItem** (barcode, one per copy) |
| Loan period, renewals, limits? | Business rules | 14 days, 1 renewal, 3 books per member |
| Holds: who gets the returned copy? | Fairness | FIFO queue per title |
| Fines? | Policy | Per overdue day, capped; large unpaid fines block borrowing |
| Search criteria? | Strategy | Title, author, subject |
| Digital books/e-readers? | Scope | Out of scope |
| Staff roles (librarian/admin)? | Actors | Librarian mostly via the same `Library` API |
| Multiple branches? | Scope | Out of scope (extension) |

## 2. Requirements

**Functional**
- Catalogue: add books with N copies; search by title/author/subject.
- Members borrow (up to limit), return, renew (once, only if no one is waiting).
- Place a hold when no copy is available; first in queue is notified when a copy returns; copy is held on a shelf for that member.
- Compute fines at return; block borrowing when fines exceed a threshold.

**Non-functional**
- Correct under concurrency: the last copy can't be loaned twice.
- Fair: hold queue is FIFO; nobody "jumps" it by walking up to the shelf.
- Extensible policies (fines, search); injectable clock for tests.

**Out of scope:** payments, barcode scanners, reports, inter-library loans, reference-only books.

## 3. Actors & use cases

| Actor | Use cases |
|---|---|
| Member | Search, borrow, return, renew, place/cancel hold, pay fines |
| Librarian | Add books/copies, register members, check out/in on behalf of members, waive fines |
| System | Notify hold-ready, compute fines, expire stale holds (extension) |

## 4. Core entities & relationships

```mermaid
classDiagram
    class Library {
        -dict books
        -dict items
        -dict members
        -dict loans
        -dict holds
        +search(strategy, query) list
        +checkout(member_id, isbn) Loan
        +return_item(barcode) int
        +renew(barcode) Loan
        +place_hold(member_id, isbn) int
    }
    class Book {
        +isbn
        +title
        +authors
        +subjects
    }
    class BookItem {
        +barcode
        +status
        +held_for
    }
    class Member {
        +id
        +max_loans
        +active_loans
        +fines_due
    }
    class Loan {
        +borrowed_at
        +due_at
        +renewals
    }
    class SearchStrategy {
        <<interface>>
        +matches(book, query) bool
    }
    class FinePolicy {
        <<interface>>
        +fine(due_at, returned_at) int
    }
    class LibraryListener {
        <<interface>>
        +on_event(event, member, detail)
    }
    Library o-- Book
    Book "1" o-- "many" BookItem : copies
    Library o-- Member
    Library o-- Loan
    Loan --> BookItem
    Loan --> Member
    Library --> SearchStrategy
    Library --> FinePolicy
    Library --> LibraryListener : notifies
    SearchStrategy <|.. ByTitle
    SearchStrategy <|.. ByAuthor
    SearchStrategy <|.. BySubject
    FinePolicy <|.. PerDayFine
```

```mermaid
stateDiagram-v2
    [*] --> AVAILABLE
    AVAILABLE --> LOANED : checkout
    LOANED --> AVAILABLE : return (no holds)
    LOANED --> RESERVED : return (hold queue not empty)
    RESERVED --> LOANED : holder checks out
    RESERVED --> AVAILABLE : hold expires (extension)
    LOANED --> LOST : reported lost
```

**Responsibilities (SRP):** `Book` = metadata; `BookItem` = one physical copy and its status; `Member` = limits and fines; `Loan` = one borrowing event; `Library` = orchestrates rules and owns the lock; strategies = replaceable policies.

## 5. Design decisions & patterns

- **Book vs BookItem split** (the single most important modelling point): hold queues are per *title*, loans are per *copy*. Merging them forces duplicate metadata and makes "any available copy" awkward.
- **Hold shelf = a status, not a queue pop.** When a copy returns and a queue exists, the copy becomes `RESERVED` for `queue[0]`. `checkout` refuses to give *other* members AVAILABLE copies while someone is waiting (`_queue_ahead_of`), otherwise a walk-up borrower would steal it.
- **Fines computed at return**, stored on the member; checkout is blocked above a threshold.

| Pattern | Where | Why | Rejected |
|---|---|---|---|
| [**Strategy**](../04-behavioral-patterns/03-strategy.md) | `SearchStrategy`, `FinePolicy` | Search predicate and fine formula change independently; add "by publisher" or "grace period" with zero edits to `Library` | `if search_type == ...` chains |
| [**Observer**](../04-behavioral-patterns/02-observer.md) | `LibraryListener.on_event` | Email/SMS/push for `HOLD_READY`, `OVERDUE`, `FINE_ADDED` are cross-cutting | Library calling an `EmailSender` directly |
| [**Facade**](../03-structural-patterns/05-facade.md) | `Library` | Simple API over catalogue, loans, holds, fines | Clients juggling five managers |
| **Enum status** per copy | `ItemStatus` | Few states, simple transitions; upgrade to the [State pattern](../04-behavioral-patterns/05-state.md) if behaviour per state grows | Full State classes (over-engineering here) |

## 6. Implementation (Python)

```python
"""Library management LLD: catalog search (Strategy), loans, holds (Observer), fines (Strategy)."""
from __future__ import annotations

import threading
import uuid
from abc import ABC, abstractmethod
from collections import deque
from dataclasses import dataclass, field
from datetime import datetime, timedelta
from enum import Enum, auto
from typing import Callable, Optional


class ItemStatus(Enum):
    AVAILABLE = auto()
    LOANED = auto()
    RESERVED = auto()  # on the hold shelf for a specific member
    LOST = auto()


class LibraryError(Exception): ...


# ------------------------------------------------------------------ entities
@dataclass(frozen=True)
class Book:  # the *title* (metadata), shared by many physical copies
    isbn: str
    title: str
    authors: tuple[str, ...]
    subjects: tuple[str, ...] = ()


@dataclass
class BookItem:  # one physical copy, identified by barcode
    barcode: str
    book: Book
    status: ItemStatus = ItemStatus.AVAILABLE
    held_for: Optional[str] = None  # member id when RESERVED


@dataclass
class Member:
    id: str
    name: str
    max_loans: int = 3
    active_loans: int = 0
    fines_due: int = 0  # cents


@dataclass
class Loan:
    id: str
    item: BookItem
    member: Member
    borrowed_at: datetime
    due_at: datetime
    returned_at: Optional[datetime] = None
    renewals: int = 0


# ------------------------------------------------------------------ strategies
class SearchStrategy(ABC):
    @abstractmethod
    def matches(self, book: Book, query: str) -> bool: ...


class ByTitle(SearchStrategy):
    def matches(self, book, query):
        return query.lower() in book.title.lower()


class ByAuthor(SearchStrategy):
    def matches(self, book, query):
        return any(query.lower() in a.lower() for a in book.authors)


class BySubject(SearchStrategy):
    def matches(self, book, query):
        return query.lower() in (s.lower() for s in book.subjects)


class FinePolicy(ABC):
    @abstractmethod
    def fine(self, due_at: datetime, returned_at: datetime) -> int: ...


class PerDayFine(FinePolicy):
    def __init__(self, cents_per_day: int = 50, cap: int = 2000) -> None:
        self.rate, self.cap = cents_per_day, cap

    def fine(self, due_at, returned_at):
        late_days = max(0, (returned_at - due_at).days + (1 if (returned_at - due_at) % timedelta(days=1) else 0))
        return min(self.cap, late_days * self.rate)  # any started late day counts; cap avoids absurd fines


# ------------------------------------------------------------------ observer for holds
class LibraryListener(ABC):
    @abstractmethod
    def on_event(self, event: str, member: Member, detail: str) -> None: ...


class PrintNotifier(LibraryListener):
    def __init__(self, sink: Callable[[str], None] = print) -> None:
        self.sink = sink

    def on_event(self, event, member, detail):
        self.sink(f"    [notify {member.name}] {event}: {detail}")


# ------------------------------------------------------------------ service
class Library:
    LOAN_DAYS = 14
    MAX_RENEWALS = 1
    HOLD_SHELF_DAYS = 3
    FINE_BLOCK = 1000  # cents: members owing more may not borrow

    def __init__(self, fine_policy: FinePolicy, clock: Callable[[], datetime] = datetime.now) -> None:
        self.fine_policy, self.clock = fine_policy, clock
        self.books: dict[str, Book] = {}
        self.items: dict[str, BookItem] = {}
        self.copies: dict[str, list[BookItem]] = {}  # isbn -> physical copies
        self.members: dict[str, Member] = {}
        self.loans: dict[str, Loan] = {}  # barcode -> active loan
        self.holds: dict[str, deque[str]] = {}  # isbn -> FIFO queue of member ids
        self.listeners: list[LibraryListener] = []
        self._lock = threading.RLock()  # one coarse lock: simple + correct for a single library

    # -- setup
    def add_book(self, book: Book, copies: int) -> list[BookItem]:
        with self._lock:
            self.books[book.isbn] = book
            made = [BookItem(f"{book.isbn}-{i + 1}", book) for i in range(copies)]
            self.copies.setdefault(book.isbn, []).extend(made)
            self.items.update({i.barcode: i for i in made})
            return made

    def add_member(self, m: Member) -> None:
        self.members[m.id] = m

    def _notify(self, event: str, member: Member, detail: str) -> None:
        for l in self.listeners:
            l.on_event(event, member, detail)

    # -- search
    def search(self, strategy: SearchStrategy, query: str) -> list[Book]:
        return [b for b in self.books.values() if strategy.matches(b, query)]

    # -- borrowing
    def checkout(self, member_id: str, isbn: str) -> Loan:
        with self._lock:
            m = self.members[member_id]
            if m.active_loans >= m.max_loans:
                raise LibraryError(f"{m.name} reached the loan limit ({m.max_loans})")
            if m.fines_due > self.FINE_BLOCK:
                raise LibraryError(f"{m.name} owes {m.fines_due / 100:.2f}; pay fines first")
            item = self._pick_copy(isbn, m)
            if item is None:
                raise LibraryError("no copy available; place a hold instead")
            if item.status is ItemStatus.RESERVED:
                self._drop_hold(isbn, m.id)
            now = self.clock()
            loan = Loan(uuid.uuid4().hex[:6], item, m, now, now + timedelta(days=self.LOAN_DAYS))
            item.status, item.held_for = ItemStatus.LOANED, None
            self.loans[item.barcode] = loan
            m.active_loans += 1
            return loan

    def _pick_copy(self, isbn: str, m: Member) -> Optional[BookItem]:
        for it in self.copies.get(isbn, []):
            if it.status is ItemStatus.RESERVED and it.held_for == m.id:
                return it  # my own held copy takes precedence
        for it in self.copies.get(isbn, []):
            # copies reserved for others are untouchable; fair to the hold queue
            if it.status is ItemStatus.AVAILABLE and not self._queue_ahead_of(isbn, m.id):
                return it
        return None

    def _queue_ahead_of(self, isbn: str, member_id: str) -> bool:
        q = self.holds.get(isbn)
        return bool(q) and q[0] != member_id

    def renew(self, barcode: str) -> Loan:
        with self._lock:
            loan = self.loans[barcode]
            if loan.renewals >= self.MAX_RENEWALS:
                raise LibraryError("renewal limit reached")
            if self.holds.get(loan.item.book.isbn):
                raise LibraryError("cannot renew: another member is waiting")
            loan.due_at += timedelta(days=self.LOAN_DAYS)
            loan.renewals += 1
            return loan

    def return_item(self, barcode: str) -> int:
        """Returns fine in cents. If someone is waiting, the copy goes to the hold shelf."""
        with self._lock:
            loan = self.loans.pop(barcode)
            now = self.clock()
            loan.returned_at = now
            loan.member.active_loans -= 1
            fine = self.fine_policy.fine(loan.due_at, now)
            loan.member.fines_due += fine
            item = loan.item
            queue = self.holds.get(item.book.isbn)
            if queue:
                nxt = self.members[queue[0]]  # stays at queue head until they borrow or expire
                item.status, item.held_for = ItemStatus.RESERVED, nxt.id
                self._notify("HOLD_READY", nxt,
                             f"'{item.book.title}' is on the hold shelf for {self.HOLD_SHELF_DAYS} days")
            else:
                item.status = ItemStatus.AVAILABLE
            return fine

    # -- holds
    def place_hold(self, member_id: str, isbn: str) -> int:
        with self._lock:
            q = self.holds.setdefault(isbn, deque())
            if member_id in q:
                raise LibraryError("already on the hold queue")
            if any(i.status is ItemStatus.AVAILABLE for i in self.copies[isbn]) and not q:
                raise LibraryError("a copy is available; just check it out")
            q.append(member_id)
            return len(q)  # position

    def _drop_hold(self, isbn: str, member_id: str) -> None:
        q = self.holds.get(isbn)
        if q and member_id in q:
            q.remove(member_id)

    def pay_fines(self, member_id: str) -> None:
        self.members[member_id].fines_due = 0


if __name__ == "__main__":
    now = [datetime(2026, 1, 1, 9, 0)]
    lib = Library(PerDayFine(50), clock=lambda: now[0])
    lib.listeners.append(PrintNotifier())
    ddia = Book("111", "Designing Data-Intensive Applications", ("Martin Kleppmann",), ("databases", "distributed"))
    clean = Book("222", "Clean Code", ("Robert C. Martin",), ("software",))
    lib.add_book(ddia, copies=1)
    lib.add_book(clean, copies=2)
    for mid, name in [("m1", "Asha"), ("m2", "Bo"), ("m3", "Chen")]:
        lib.add_member(Member(mid, name))

    print("Search by author 'martin':", [b.title for b in lib.search(ByAuthor(), "martin")])
    print("Search by subject 'distributed':", [b.title for b in lib.search(BySubject(), "distributed")])

    print("\n-- Asha borrows DDIA (the only copy); Bo and Chen queue up")
    loan = lib.checkout("m1", "111")
    print("  due:", loan.due_at.date())
    for m in ("m2", "m3"):
        print(f"  hold position for {m}:", lib.place_hold(m, "111"))
    try:
        lib.renew("111-1")
    except LibraryError as e:
        print("  renew blocked:", e)
    try:
        lib.checkout("m3", "111")
    except LibraryError as e:
        print("  Chen cannot jump the queue:", e)

    print("\n-- Day 20: Asha returns 6 days late")
    now[0] += timedelta(days=20)
    fine = lib.return_item("111-1")
    print(f"  fine = {fine / 100:.2f}; copy status = {lib.items['111-1'].status.name} held_for={lib.items['111-1'].held_for}")
    try:
        lib.checkout("m3", "111")
    except LibraryError as e:
        print("  Chen still blocked while Bo's hold is ready:", e)
    lib.checkout("m2", "111")
    print("  Bo collected it. Queue now:", list(lib.holds["111"]))

    print("\n-- Loan limit and renewal")
    now[0] += timedelta(days=1)
    lib.members["m3"].max_loans = 1
    l2 = lib.checkout("m3", "222")
    print("  Chen renews once:", lib.renew("222-1").due_at.date())
    for fn, label in [(lambda: lib.renew("222-1"), "second renew"), (lambda: lib.checkout("m3", "222"), "second book")]:
        try:
            fn()
        except LibraryError as e:
            print(f"  {label} blocked: {e}")

    print("\n-- Concurrency: 5 members race for the last copy of 'Clean Code'")
    for i in range(4, 9):
        lib.add_member(Member(f"m{i}", f"User{i}"))
    results: list[str] = []

    def grab(mid: str) -> None:
        try:
            lib.checkout(mid, "222")
            results.append("ok")
        except LibraryError:
            results.append("fail")

    ts = [threading.Thread(target=grab, args=(f"m{i}",)) for i in range(4, 9)]
    [t.start() for t in ts]; [t.join() for t in ts]
    print("  outcomes:", sorted(results), "(2 copies total, 1 already with Chen)")
```

**Demo output (real run, Python 3.14):**

```text
Search by author 'martin': ['Designing Data-Intensive Applications', 'Clean Code']
Search by subject 'distributed': ['Designing Data-Intensive Applications']

-- Asha borrows DDIA (the only copy); Bo and Chen queue up
  due: 2026-01-15
  hold position for m2: 1
  hold position for m3: 2
  renew blocked: cannot renew: another member is waiting
  Chen cannot jump the queue: no copy available; place a hold instead

-- Day 20: Asha returns 6 days late
    [notify Bo] HOLD_READY: 'Designing Data-Intensive Applications' is on the hold shelf for 3 days
  fine = 3.00; copy status = RESERVED held_for=m2
  Chen still blocked while Bo's hold is ready: no copy available; place a hold instead
  Bo collected it. Queue now: ['m3']

-- Loan limit and renewal
  Chen renews once: 2026-02-19
  second renew blocked: renewal limit reached
  second book blocked: Chen reached the loan limit (1)

-- Concurrency: 5 members race for the last copy of 'Clean Code'
  outcomes: ['fail', 'fail', 'fail', 'fail', 'ok'] (2 copies total, 1 already with Chen)
```

*(The demo's fine of 3.00 = 6 late days × 0.50; the "hold shelf for 3 days" text is informational – automatic hold expiry is listed under extensibility.)*

## 7. Concurrency & consistency considerations

- **Invariant:** a `BookItem` is in exactly one status and referenced by at most one active `Loan`. `checkout`/`return_item`/`place_hold` all mutate shared dictionaries and counters, so they run under one coarse `RLock`. The last-copy race in the demo yields exactly one success.
- **Coarse vs fine locks:** a single lock is fine for one library branch (operations are microseconds). If contention matters, lock **per ISBN** (copies + hold queue are per-title) and **per member** (loan counters) – always acquire in a fixed order (member before ISBN, or by id) to avoid deadlock.
- **Persistence:** with a database, "pick a copy and mark it loaned" is `UPDATE book_item SET status='LOANED' WHERE barcode=? AND status='AVAILABLE'` (optimistic) or `SELECT … FOR UPDATE SKIP LOCKED`. The rows-affected count tells you whether you won the race → [transactions & isolation](../../HLD/05-databases/07-transactions-and-isolation.md).
- **Observer calls under the lock:** notifying while holding the lock risks slow listeners stalling everyone. Production: collect events, release the lock, then dispatch (or push to a queue → [pub/sub](./17-pub-sub-system.md)).
- **Time:** inject the clock; use UTC; due dates as timestamps, fines by *calendar day* policy.

## 8. Extensibility — "what if the interviewer adds…"

| Follow-up | How the design absorbs it |
|---|---|
| **Multiple branches** | `Branch` owns copies; `Library` becomes a registry; holds can be fulfilled by any branch (transfer status `IN_TRANSIT`) |
| **Hold expiry (3 days on shelf)** | Scheduled job: `RESERVED` items older than N days move to the next in queue → another notification |
| **Different member tiers** (student 5 books, faculty 10) | `Member.max_loans` already per member; or `MembershipPolicy` strategy with loan period, fine rate |
| **Digital lending (e-books, N simultaneous licences)** | `BookItem` subtype whose copies are *licences* returned automatically at expiry |
| **Recommendations / popular books** | Observer subscribes to checkout events and updates counters |
| **Lost/damaged books** | Status `LOST` + replacement-fee charge via `FinePolicy`-like `FeePolicy` |
| **Overdue reminders** | Scheduler iterates loans due soon and emits `DUE_SOON` events |
| **Reading rooms / reference-only** | Flag on `BookItem`; `_pick_copy` ignores non-lendable copies |

## 9. Testing approach

1. **Loan limit / fine block:** member at `max_loans` cannot borrow; member with fines over threshold cannot borrow; after `pay_fines` can.
2. **Fine policy:** returned on due date → 0; 1 second late → 1 day; very late → capped (parametrised tests with a fake clock).
3. **Hold fairness:** A has the only copy; B, C queue; A returns → copy `RESERVED` for B; C's checkout fails; B's succeeds and the queue becomes `[C]`.
4. **Renewal rules:** once only; blocked if someone is waiting.
5. **Search strategies:** case-insensitive, partial match, no match.
6. **Concurrency:** N threads race for one copy → exactly one success.
7. **Listener test:** `HOLD_READY` delivered once, to the right member.
8. **Status invariants:** after every operation assert `items LOANED ⇔ has loan`.

## 10. Interview Q&A

| # | Question | Model answer |
|---|---|---|
| 1 | Why separate `Book` and `BookItem`? | Metadata is shared; status/barcode is per copy. Holds are per title, loans per copy. Avoids duplicating data and models "N copies" naturally. |
| 2 | How do you search efficiently? | In-memory demo scans O(B). For scale: inverted index (token → ISBNs), trie for prefix, or an external search engine (Elasticsearch); per-field indexes for author/subject. |
| 3 | Complexity of checkout? | O(copies of that title) to find a copy (could be O(1) with an `available` set); everything else O(1). |
| 4 | How do you keep the hold queue fair? | FIFO `deque` per ISBN; returned copy goes to `RESERVED` for the head; others can't borrow AVAILABLE copies while a queue exists. |
| 5 | Where does fine calculation live and why? | In a `FinePolicy` strategy – business rule that changes (grace days, caps, per-member rates) without touching `Library`. |
| 6 | Prevent two members from borrowing the last copy. | One lock (or per-ISBN lock) around check-and-update; in a DB, a conditional update / `FOR UPDATE`. |
| 7 | What if the notifier is slow or fails? | Don't call it under the lock; queue events, retry, and don't roll back the loan on notification failure (at-least-once, idempotent consumers). |
| 8 | How would you add reservation expiry? | Add `held_until`; a scheduler/cron scans `RESERVED` items and promotes the next member (or releases the copy). |
| 9 | How to model different media or member types? | Subclassing for `BookItem` types is OK, but prefer composition: policies (loan period, fine rate) injected by media/member type. |
| 10 | How do you persist this? | Tables: book, book_item, member, loan, hold(isbn, member, position/created_at), fine. Unique partial index on active loan per `book_item`; index holds by `(isbn, created_at)`. |
| 11 | How do you test time-dependent rules? | Inject `clock`; advance it in tests; never call `datetime.now()` inside the domain. |
| 12 | Is renewal safe against concurrent return? | Both operate under the same lock/transaction on the loan; second one sees the loan gone / updated and fails cleanly. |

## 11. Common mistakes / red flags

- ❌ A single `Book` class with a `copies: int` counter – loses per-copy state, barcodes, who holds which copy.
- ❌ Hold queue ignored at checkout (queue jumping).
- ❌ Fines computed with floats; fine logic hard-coded in `Member` or `Loan`.
- ❌ Calling `datetime.now()` everywhere (untestable) or using naive local time.
- ❌ Members with unlimited loans, no renewal rule, no blocked-by-fines check.
- ❌ Notifying inside the critical section; catching exceptions from listeners and aborting the return.
- ❌ Forgetting to decrement `active_loans` on return or increment on checkout (counter drift).

## 12. Level calibration

| Level | What the answer looks like |
|---|---|
| **Mid (SDE-2)** | Correct entities (Book/BookItem/Member/Loan), checkout/return with limits and due dates, fine calculation, simple search. |
| **Senior** | Hold queue with fairness, Strategy for fines/search, Observer notifications, thread-safety of the last copy, injected clock, tests for edge cases, persistence sketch. |
| **Staff** | Multi-branch inventory & transfers, search infrastructure, event-driven notifications with outbox, data model & indexes, SLAs for hold fulfilment, analytics (demand forecasting to buy copies), and API/idempotency design. |

## Sources

- Problem framing: [ashishps1/awesome-low-level-design](https://github.com/ashishps1/awesome-low-level-design) and [donnemartin/system-design-primer](https://github.com/donnemartin/system-design-primer) (paraphrased; code and analysis original).
