# Transactions & Isolation Levels

> **Roadmap node(s):** ACID · Isolation levels · MVCC & locking (supports: SQL Tuning, Replication, Sharding) · **Level:** Intermediate → Advanced · **Read time:** ~35 min
> **Prerequisites:** [SQL vs NoSQL](01-sql-vs-nosql.md), [SQL tuning & indexing](06-sql-tuning-and-indexing.md), [Consistency patterns](../02-cap-consistency-availability/03-consistency-patterns.md)

## 1. TL;DR
- A **transaction** groups operations into one atomic, isolated, durable unit (**ACID**). Atomicity/durability come from the **WAL**; isolation comes from **locks** and/or **MVCC**.
- **Isolation is a dial, not a switch.** Weaker levels allow **anomalies**: dirty read, non-repeatable read, phantom, lost update, **write skew**. Stronger levels prevent more but cost throughput or cause aborts.
- Standard levels: **Read Uncommitted → Read Committed → Repeatable Read → Serializable.** Real engines differ from the SQL standard (Postgres RR = snapshot isolation; MySQL RR ≠ Postgres RR; Oracle "serializable" is snapshot isolation).
- **MVCC** (multi-version concurrency control) keeps multiple row versions so **readers don't block writers** and vice versa.
- **Pessimistic locking** (`SELECT … FOR UPDATE`) vs **optimistic concurrency** (version column / compare-and-swap, retry on conflict): choose by contention.
- **Deadlocks** are normal under locking: detect/abort a victim, retry; prevent via consistent lock ordering and short transactions.
- Across shards/services you lose single-node ACID → sagas/2PC ([distributed transactions](../12-distributed-systems-advanced/02-distributed-transactions-saga-2pc.md)).

## 2. Why this matters in interviews
Any correctness-critical design — bookings, payments, inventory, wallets — hinges on this. Typical probes: *"Two users book the last seat simultaneously"*, *"Prevent double spend"*, *"What isolation level would you use?"*, *"Explain write skew."* Appears in [ticket booking](../13-case-studies/19-ticket-booking-bookmyshow.md), [payment system](../13-case-studies/20-payment-system.md), [digital wallet](../13-case-studies/21-digital-wallet-upi.md), [hotel booking](../13-case-studies/29-hotel-booking-airbnb.md), [e-commerce](../13-case-studies/22-ecommerce-amazon.md), [stock exchange](../13-case-studies/34-stock-exchange.md).

## 3. Core concepts (from first principles)

### 3.1 Transactions and ACID mechanics
```sql
BEGIN;
UPDATE accounts SET balance = balance - 100 WHERE id = 1;
UPDATE accounts SET balance = balance + 100 WHERE id = 2;
COMMIT;      -- or ROLLBACK
```
- **Atomicity** — **undo log** (rollback) + WAL ensures all-or-nothing, even across a crash.
- **Durability** — commit record forced to the **WAL** (`fsync`) before acknowledging; recovery = **redo** committed, **undo** uncommitted (ARIES-style). See [SQL vs NoSQL](01-sql-vs-nosql.md#32-acid-precisely).
- **Consistency** — constraints + app invariants.
- **Isolation** — the subject of this file.

### 3.2 Anomalies — definitions with concrete interleavings
Notation: `T1`, `T2` transactions; `r(x)` read, `w(x)` write, `c` commit. Data: `balance = 100` unless stated.

**1. Dirty read** — reading *uncommitted* data that may be rolled back.
```
T1: w(balance = 500)
T2:                    r(balance) → 500     ← dirty
T1: ROLLBACK
T2 acts on 500, which never existed.
```

**2. Non-repeatable (fuzzy) read** — same row read twice in one txn returns different values (someone committed in between).
```
T1: r(balance) → 100
T2:               w(balance = 150); c
T1: r(balance) → 150     ← changed under me
```

**3. Phantom read** — same *predicate query* returns a different **set of rows** (rows inserted/deleted by another committed txn).
```
T1: SELECT COUNT(*) FROM bookings WHERE room=7 AND day='Fri' → 0
T2:               INSERT booking(room 7, Fri); c
T1: SELECT COUNT(*) ... → 1       ← phantom row
```

**4. Lost update** — two read-modify-write cycles overlap; one overwrites the other.
```
T1: r(balance) → 100
T2: r(balance) → 100
T1: w(balance = 100 + 50); c
T2: w(balance = 100 + 30); c      ← final 130, T1's +50 lost (should be 180)
```

**5. Write skew** — two txns read overlapping data, make *disjoint* writes based on what they read, jointly violating an invariant. Invariant: ≥ 1 doctor on call.
```
Initially alice=on, bob=on.
T1: r(alice, bob) → both on → "safe for me to leave"
T2: r(alice, bob) → both on → "safe for me to leave"
T1: w(alice = off); c
T2: w(bob   = off); c               ← nobody on call! (no row written by both → no write-write conflict)
```
Snapshot isolation does **not** catch this. Classic real-world versions: double-booking a meeting room, username uniqueness check-then-insert, "total balance across accounts ≥ 0", overselling the last item when decrement is split.

### 3.3 Isolation levels (SQL standard) and what they permit
| Level | Dirty read | Non-repeatable read | Phantom | Lost update* | Write skew* |
|---|---|---|---|---|---|
| **Read Uncommitted** | ✅ possible | ✅ | ✅ | ✅ | ✅ |
| **Read Committed** | ❌ | ✅ | ✅ | ✅ (read-modify-write in app) | ✅ |
| **Repeatable Read** (standard) | ❌ | ❌ | ✅ (std) | engine-dependent | ✅ |
| **Snapshot Isolation** (not in std; Postgres RR, Oracle "SERIALIZABLE", SQL Server SNAPSHOT) | ❌ | ❌ | ❌ for reads | ❌ (first-committer-wins aborts) | ✅ **possible** |
| **Serializable** | ❌ | ❌ | ❌ | ❌ | ❌ |

\* Not formally in the 1992 standard; added by later critiques (Berenson et al., 1995).

**What real engines do** (verify against your version's docs):
| Engine | Default | Notes |
|---|---|---|
| PostgreSQL | Read Committed | RR = snapshot isolation (no phantoms; aborts on write-write conflict with `could not serialize access`); Serializable = **SSI** (detects dangerous read-write dependency cycles, aborts one txn); Read Uncommitted behaves as Read Committed |
| MySQL InnoDB | Repeatable Read | Consistent snapshot for plain `SELECT`; **locking reads/writes** use the *latest* committed data and **next-key/gap locks** (blocks phantoms for those); Serializable turns plain selects into shared locking reads |
| Oracle | Read Committed | "Serializable" is actually snapshot isolation (write skew possible) |
| SQL Server | Read Committed (locking; or RCSI if enabled) | `SNAPSHOT` isolation optional; Serializable uses range locks |
| CockroachDB / Spanner | Serializable (default / external consistency) | Distributed, optimistic retries |

### 3.4 How isolation is implemented
**A. Two-phase locking (2PL)** — pessimistic.
- Shared (S) locks for reads, exclusive (X) for writes; **growing phase** acquire, **shrinking phase** release after commit (strict 2PL).
- Serializable via **predicate / range / gap locks** for phantoms (index-range locks).
- Readers block writers and vice versa → lower concurrency, deadlocks.

**B. MVCC** — each write creates a **new version** tagged with the writer's txn id/commit timestamp. A reader sees the version visible to its **snapshot** (taken per *statement* in Read Committed, per *transaction* in RR/SI).
```mermaid
flowchart LR
  subgraph Row["Row 'balance' versions"]
    V1["v1 = 100<br/>created by tx 10"] --> V2["v2 = 150<br/>created by tx 20<br/>(committed)"] --> V3["v3 = 200<br/>tx 30<br/>(uncommitted)"]
  end
  R1["Reader snapshot @tx 15"] -.sees.-> V1
  R2["Reader snapshot @tx 25"] -.sees.-> V2
  W["Writer tx 30"] -.writes.-> V3
```
- Postgres stores old tuples **in the heap** (cleaned by **VACUUM**; long-running txns hold back cleanup → bloat). InnoDB/Oracle keep old versions in **undo logs/rollback segments**.
- Readers never block writers → high concurrency for read-heavy loads.

**C. Optimistic concurrency control (OCC)** — run without locks, validate at commit (versions/timestamps), abort/retry on conflict. Good when conflicts are rare. Used at app level (version column), in SSI, and in distributed DBs (Spanner/Cockroach variants).

### 3.5 Locking in practice
| Statement | Meaning |
|---|---|
| `SELECT … FOR UPDATE` | Exclusive row lock; others block on same rows (waits for commit) |
| `SELECT … FOR SHARE` | Shared lock — allows other readers, blocks writers |
| `FOR UPDATE NOWAIT` | Error immediately if locked |
| `FOR UPDATE SKIP LOCKED` | Skip locked rows — **work-queue pattern** (many workers claim distinct jobs) |
| Advisory locks | App-defined locks in the DB (`pg_advisory_lock`) |
| Table locks | DDL/maintenance; avoid in OLTP |

**Granularity:** row < page < table. Escalation (SQL Server) can cause blocking.

### 3.6 Deadlocks
```
T1: UPDATE accounts SET … WHERE id=1;   (holds lock A)
T2: UPDATE accounts SET … WHERE id=2;   (holds lock B)
T1: UPDATE accounts SET … WHERE id=2;   (waits for B)
T2: UPDATE accounts SET … WHERE id=1;   (waits for A)  ← cycle → deadlock
```
DB runs a **wait-for graph** detector (or timeout); aborts a victim (`40P01` in Postgres, error 1213 in MySQL). Prevention: **acquire locks in a consistent global order** (e.g., lower account id first), keep txns short, access rows in the same order, use lower isolation or optimistic approach, retry on deadlock error.

## 4. How it works

### 4.1 Read Committed vs Repeatable Read snapshots
```mermaid
sequenceDiagram
  participant T1 as T1 (reader)
  participant DB
  participant T2 as T2 (writer)
  T1->>DB: BEGIN
  T1->>DB: SELECT balance → 100
  T2->>DB: UPDATE balance=150, COMMIT
  alt Read Committed
    T1->>DB: SELECT balance → 150 (new snapshot per statement)
  else Repeatable Read / Snapshot
    T1->>DB: SELECT balance → 100 (same snapshot for whole txn)
  end
```

### 4.2 Preventing each anomaly — the toolbox
| Anomaly | Prevent by |
|---|---|
| Dirty read | Any level ≥ Read Committed (Postgres never allows) |
| Non-repeatable read | Repeatable Read / Snapshot, or `SELECT … FOR UPDATE` |
| Phantom | Serializable, range/gap locks, or **materialising the conflict** (a row to lock) / unique constraint |
| Lost update | Atomic update (`SET balance = balance + 50`), `FOR UPDATE`, version check (OCC), or RR/SI (aborts) |
| Write skew | **Serializable (SSI)**, or lock the *rows that were read* (`FOR UPDATE` on both doctors), or *materialise conflict* (single "on-call-roster" row), or a **constraint/exclusion constraint** |

### 4.3 Preventing double-booking: four working strategies
Setup: `seats(show_id, seat_no, status, version)`.

1. **Atomic conditional update** (simplest, usually best):
```sql
UPDATE seats SET status='HELD', held_by=:u, held_until=now()+interval '5 min'
WHERE show_id=:s AND seat_no=:n AND status='AVAILABLE';
-- rows affected = 1 → you got it; 0 → lost the race
```
Works at *any* isolation level because the check and write are one atomic statement under a row lock.

2. **Pessimistic lock:**
```sql
BEGIN;
SELECT status FROM seats WHERE show_id=:s AND seat_no=:n FOR UPDATE;   -- others wait
-- if AVAILABLE
UPDATE seats SET status='BOOKED', booked_by=:u WHERE show_id=:s AND seat_no=:n;
COMMIT;
```
3. **Optimistic (version):**
```sql
UPDATE seats SET status='BOOKED', version=version+1
WHERE show_id=:s AND seat_no=:n AND version=:read_version;   -- 0 rows → conflict → retry/fail
```
4. **Unique constraint as arbiter:** `UNIQUE (show_id, seat_no)` on a `bookings` table; `INSERT` fails for the second booker. Great for phantoms (nothing to lock before the row exists).

For *"at most 100 tickets for a promo"*, use a counter row with atomic `UPDATE … SET sold = sold + 1 WHERE sold < 100`, or a Redis atomic counter then DB confirm ([Redis](../06-caching/04-redis-and-distributed-caching.md)).

### 4.4 Distributed transaction options (beyond one node)
```mermaid
flowchart LR
  A["Single DB txn (ACID)"] -->|"data on many shards"| B{"Choose"}
  B --> C["Co-locate by shard key → still local"]
  B --> D["2PC: prepare/commit<br/>(blocking, lock-holding)"]
  B --> E["Saga: local txns + compensations<br/>(eventual)"]
  B --> F["Distributed SQL: Spanner/Cockroach<br/>(consensus per range)"]
```
See [sharding](04-sharding-and-partitioning.md) and [distributed transactions](../12-distributed-systems-advanced/02-distributed-transactions-saga-2pc.md).

## 5. Real-world examples
- **PostgreSQL SSI** (Cahill et al., implemented by Kevin Grittner & Dan Ports, 9.1) — first widely deployed serializable snapshot isolation; Postgres docs explicitly describe write-skew examples.
- **MySQL InnoDB** next-key locking prevents phantoms for locking reads at RR; many are surprised that plain `SELECT` + `UPDATE` can still behave unexpectedly because `UPDATE` reads latest data.
- **Spanner** provides external consistency (strict serializability) using TrueTime ([time & clocks](../12-distributed-systems-advanced/03-time-clocks-and-ordering.md)).
- **Ticketing (BookMyShow/Ticketmaster-style):** short-lived seat **holds** (TTL) with atomic conditional updates; payment confirms hold → booked.
- **Banks** run double-entry ledgers with serializable (or equivalent constraint-based) guarantees; many payment companies use Postgres/MySQL + idempotency keys + explicit locking.
- **Job queues on Postgres/MySQL:** `FOR UPDATE SKIP LOCKED` (used by libraries like Que, GoodJob, Oban, pg-boss).

## 6. Hands-on example

### 6.1 Runnable simulation: write skew vs SSI-style detection, lost update
A tiny MVCC store (snapshot reads, first-committer-wins) so the interleavings above can be *executed* deterministically. Save as `mvcc.py` and run `python3 mvcc.py`.
```python
"""Toy MVCC store: snapshot isolation (first-committer-wins on write-write conflicts)."""
import itertools

class Store:
    def __init__(self, initial):
        self.versions = {k: [(0, v)] for k, v in initial.items()}   # key -> [(commit_ts, value)]
        self.clock = itertools.count(1)
    def read_at(self, key, ts):
        return max((cv for cv in self.versions[key] if cv[0] <= ts), key=lambda x: x[0])[1]

class Txn:
    def __init__(self, store, name, serializable=False):
        self.s, self.name, self.start = store, name, next(store.clock)
        self.writes, self.reads, self.serializable = {}, set(), serializable
    def get(self, key):
        self.reads.add(key)
        return self.writes.get(key, self.s.read_at(key, self.start))   # own writes + snapshot
    def put(self, key, v): self.writes[key] = v
    def commit(self):
        for k in self.writes:                                   # write-write conflict check
            if self.s.versions[k][-1][0] > self.start:
                return f"{self.name}: ABORT (write-write conflict on {k})"
        if self.serializable:                                   # SSI-lite: abort if something we READ changed
            for k in self.reads:
                if self.s.versions[k][-1][0] > self.start:
                    return f"{self.name}: ABORT (serialization failure: read {k} changed)"
        ts = next(self.s.clock)
        for k, v in self.writes.items(): self.s.versions[k].append((ts, v))
        return f"{self.name}: COMMIT"

def on_call_demo(serializable):
    s = Store({"alice_on_call": True, "bob_on_call": True})
    t1, t2 = Txn(s, "T1(Alice)", serializable), Txn(s, "T2(Bob)", serializable)
    # Invariant: at least one doctor stays on call. Each checks the count, then leaves.
    if t1.get("alice_on_call") + t1.get("bob_on_call") >= 2: t1.put("alice_on_call", False)
    if t2.get("alice_on_call") + t2.get("bob_on_call") >= 2: t2.put("bob_on_call", False)
    print(" ", t1.commit()); print(" ", t2.commit())
    now = Txn(s, "check")
    print("  final:", {k: now.get(k) for k in ("alice_on_call", "bob_on_call")})

def lost_update_demo():
    s = Store({"balance": 100})
    t1, t2 = Txn(s, "T1"), Txn(s, "T2")
    t1.put("balance", t1.get("balance") + 50); t2.put("balance", t2.get("balance") + 30)
    print(" ", t1.commit()); print(" ", t2.commit())

if __name__ == "__main__":
    print("Snapshot isolation, write skew (disjoint writes):"); on_call_demo(False)
    print("Serializable (SSI-lite):");                         on_call_demo(True)
    print("Snapshot isolation, lost update (same row):");      lost_update_demo()
```
Real output:
```
Snapshot isolation, write skew (disjoint writes):
  T1(Alice): COMMIT
  T2(Bob): COMMIT
  final: {'alice_on_call': False, 'bob_on_call': False}      <- invariant broken
Serializable (SSI-lite):
  T1(Alice): COMMIT
  T2(Bob): ABORT (serialization failure: read alice_on_call changed)
  final: {'alice_on_call': False, 'bob_on_call': True}       <- invariant preserved; Bob retries
Snapshot isolation, lost update (same row):
  T1: COMMIT
  T2: ABORT (write-write conflict on balance)                <- SI blocks lost update
```
The "SSI-lite" rule (abort if anything I read was changed by a concurrent committer) is **stricter than real SSI** (which only aborts on dangerous read-write dependency *cycles*), so it over-aborts, but it shows the idea: serializability = detect that your snapshot-based decision was invalidated.

### 6.2 Doing it in real PostgreSQL (two psql sessions)
Write skew fixed with serializable:
```sql
-- Session A                                   -- Session B
BEGIN ISOLATION LEVEL SERIALIZABLE;            BEGIN ISOLATION LEVEL SERIALIZABLE;
SELECT count(*) FROM doctors                   SELECT count(*) FROM doctors
 WHERE on_call;            -- 2                 WHERE on_call;            -- 2
UPDATE doctors SET on_call=false               UPDATE doctors SET on_call=false
 WHERE name='alice';                            WHERE name='bob';
COMMIT;  -- ok                                 COMMIT;  -- ERROR: could not serialize access
                                                --   due to read/write dependencies (SQLSTATE 40001)
-- Application MUST retry B on 40001.
```
Alternative without serializable: `SELECT … FROM doctors WHERE on_call FOR UPDATE;` in both transactions (locks the rows read; second waits, re-evaluates, sees 1 on call).

### 6.3 Optimistic lock with retry (Python-style pseudocode)
```python
def transfer(db, src, dst, amount, retries=5):
    for attempt in range(retries):
        with db.transaction(isolation="read committed"):
            a = db.one("SELECT balance, version FROM accounts WHERE id=%s", src)
            if a.balance < amount: raise InsufficientFunds
            n = db.exec("UPDATE accounts SET balance=balance-%s, version=version+1 "
                        "WHERE id=%s AND version=%s", amount, src, a.version)
            if n == 0: continue                      # someone else changed it → retry
            db.exec("UPDATE accounts SET balance=balance+%s WHERE id=%s", amount, dst)
            return
        time.sleep(random.uniform(0, 0.01 * 2**attempt))   # jittered backoff
    raise TooMuchContention
```
Deadlock-safe locking variant: `SELECT … FROM accounts WHERE id IN (src,dst) ORDER BY id FOR UPDATE` (always lock in id order).

### 6.4 Quick maths — choosing between pessimistic and optimistic
Let *p* = probability two transactions conflict on the same row within a transaction's lifetime. Optimistic expected attempts ≈ 1/(1−p). At p = 1% → ~1.01 attempts (excellent). At p = 50% (a hot row, e.g. flash-sale stock) → 2 attempts on average and a retry storm under load → use a single atomic `UPDATE … WHERE stock > 0` or a queue to serialise instead.

## 7. Trade-offs & decision guide
| Need | Pick |
|---|---|
| Default OLTP | Read Committed (+ atomic statements, constraints) |
| Consistent multi-query report in one txn | Repeatable Read / Snapshot (on a replica if possible) |
| Invariants spanning rows (no write-skew) | Serializable (+ retries) or explicit locking/constraints |
| High contention hot row | Atomic update / queue / sharded counter; avoid long optimistic retries |
| Low contention, long think-time (web form edit) | Optimistic (version / ETag) |
| Work queue in SQL | `FOR UPDATE SKIP LOCKED` |
| Cross-service | Saga + idempotency |

| | Pessimistic | Optimistic |
|---|---|---|
| Conflict handling | Wait (block) | Detect at commit, retry |
| Best when | High contention | Low contention |
| Risk | Deadlocks, blocking, lock timeouts | Wasted work, retry storms |
| Holds DB resources | Yes (locks, connection) | No while thinking |

## 8. Common pitfalls & anti-patterns
- ❌ **Read-modify-write in app code** at Read Committed (`x = SELECT; UPDATE SET v = x+1`) → lost updates. Use `SET v = v + 1`.
- ❌ Assuming "Repeatable Read"/"Serializable" means the same everywhere (Oracle's serializable allows write skew; MySQL RR vs Postgres RR differ).
- ❌ Check-then-insert for uniqueness without a unique constraint.
- ❌ **Long transactions** (user think-time, external HTTP calls inside txn) → lock hold, bloat, replication lag.
- ❌ No retry loop for serialization failures (`40001`) and deadlocks (`40P01`).
- ❌ Inconsistent lock order across code paths → deadlocks.
- ❌ `SELECT … FOR UPDATE` on a large range → lock escalation/blocking.
- ❌ Using distributed 2PC in a high-QPS path.
- ❌ Idempotency ignored on retry → duplicate side effects ([idempotent operations](../07-asynchronism/04-idempotent-operations.md)).
- ⚠️ Reading from an async replica inside a "transaction" that expects primary state ([replication lag](03-replication.md)).
- ⚠️ Caching the "available" flag and trusting it for correctness: always re-check in the DB write ([caching layers](../06-caching/01-caching-fundamentals-and-layers.md)).

## 9. Interview question bank
| # | Question | Level | Where it shows up | What a strong answer covers |
|---|---|---|---|---|
| 1 | Explain ACID with an example | Beginner | Warm-up | Transfer example, WAL/undo, isolation levels |
| 2 | List isolation levels and anomalies they prevent | Beginner | Standard | Table; dirty/non-repeatable/phantom |
| 3 | Dirty vs non-repeatable vs phantom read — examples | Intermediate | Standard | Concrete interleavings |
| 4 | What is MVCC? Benefit/cost? | Intermediate | DB internals | Versions, snapshots, readers don't block; vacuum/undo cost |
| 5 | What is write skew? Example? Fix? | Advanced | Booking, scheduling | Doctors on call; SSI, FOR UPDATE, constraint |
| 6 | Prevent two users booking the last seat | Intermediate | BookMyShow, hotels | Atomic conditional update, unique constraint, hold TTL |
| 7 | Pessimistic vs optimistic locking | Intermediate | Design | Contention-based choice, retry |
| 8 | What causes a deadlock? How to prevent? | Intermediate | Banking transfers | Cycle, wait-for graph, ordering, retry |
| 9 | Default isolation of Postgres/MySQL/Oracle? | Intermediate | Trivia that matters | RC / RR / RC; engine-specific semantics |
| 10 | Is Postgres Repeatable Read the same as MySQL's? | Advanced | Depth probe | SI vs snapshot + locking reads, gap locks |
| 11 | How to implement a job queue on SQL? | Intermediate | Task queues | `SKIP LOCKED`, visibility timeouts |
| 12 | Lost update — how to prevent without locks? | Intermediate | Counters/balances | Atomic update, CAS version, SI abort |
| 13 | What does `SELECT FOR UPDATE` do under MVCC? | Advanced | Depth | Locks rows, reads latest committed; blocks writers |
| 14 | Transfer between accounts on different shards | Advanced | Wallet/payments | Saga, 2PC trade-offs, idempotency, ledger |
| 15 | Why are long transactions harmful? | Intermediate | Ops | Locks, MVCC bloat, replication lag |
| 16 | Serializable is "safe" — why not always use it? | Intermediate | Trade-off | Aborts/retries, throughput, predicate locks cost |
| 17 | How do you make a retry safe? | Intermediate | Reliability | Idempotency key, unique constraint, dedupe table |
| 18 | Strict serializability vs serializability | Advanced | Spanner/consensus | Real-time order; linearizable + serializable |

## 10. Worked answers

### Q5: What is write skew? Show an example and three ways to prevent it.
**Model answer.** Two transactions read an overlapping set of rows, each makes a decision based on that read, then writes to **different** rows; both commit because there's no write-write conflict, but together they violate an invariant that held for each in isolation.
Example: clinic needs ≥ 1 doctor on call. Alice and Bob both run `SELECT count(*) WHERE on_call` → 2, each sets *their own* flag to false, both commit → 0 on call. Snapshot isolation (Postgres RR, Oracle "serializable") permits it; Read Committed too.
Prevention:
1. **Serializable isolation** (Postgres SSI, CockroachDB, Spanner): the DB tracks read-write dependencies and aborts one transaction with `40001`; app **must retry**. Cost: some aborts; best when invariants are varied.
2. **Lock the read set:** `SELECT … WHERE on_call FOR UPDATE` in both txns → second waits and then re-evaluates after the first commits (sees count = 1, doesn't leave). Precise but pessimistic; only works if the rows that matter already exist.
3. **Materialise the conflict:** introduce a single row (e.g., `roster(shift_id)`) that every transaction must update/lock, turning write skew into a write-write conflict; or enforce with a **constraint** (exclusion constraint, trigger, unique index).
Other manifestations: double-booked meeting room (phantom: no row to lock yet → unique `(room, slot)` constraint or exclusion constraint on time ranges), username claims, spending limits across accounts, overselling when stock is split over rows.

**Follow-ups**
- *"Why doesn't RR prevent it?"* → snapshots protect each txn's reads but the writes are to different rows, so first-committer-wins never triggers.
- *"Is MySQL RR affected?"* → plain-select based logic yes; use `FOR UPDATE`/serializable.

### Q6: Two users try to buy the last ticket concurrently. Design the DB interaction.
**Model answer.** I don't trust application-level check-then-act. Flow:
1. **Hold phase:** `UPDATE seats SET status='HELD', held_by=:u, held_until=now()+5min WHERE show_id=:s AND seat_no=:n AND (status='AVAILABLE' OR held_until < now())`. Check rows affected: 1 = success, 0 = taken. This single statement is atomic under the row lock at any isolation level; with MVCC the loser waits for the winner's commit, re-evaluates the `WHERE` (Read Committed) or gets a serialization error (RR/SI) and retries/fails.
2. **Payment** happens outside the DB txn (never hold locks across external calls). A background job releases expired holds (or the `held_until` check handles it lazily).
3. **Confirm phase:** `UPDATE seats SET status='BOOKED' WHERE … AND held_by=:u AND held_until >= now()`; insert booking with `UNIQUE(show_id, seat_no)` as a second line of defence; **idempotency key** on the booking request so retries don't double book/charge.
4. **Scale:** hot shows (100k users, 1 show) — shard by `show_id` means all contention on one shard; use a **queue/virtual waiting room** to throttle admissions, cache seat map reads (read-only; always verify in DB at write), and keep hold TTL short. Redis `SET NX EX` can front the hold for speed, with the DB as source of truth ([Redis locks](../06-caching/04-redis-and-distributed-caching.md)).
Numbers: if a popular show has 50k seats and 500k concurrent users, seat-row write rate peaks at maybe 5–20k conditional updates/s, spread over many rows → fine for a few shards; the real hot spot is the *same* seat row (many users clicking the same "best" seat), which the conditional update resolves quickly (losers return in ms).

**Follow-ups**
- *"What if payment succeeds after the hold expires?"* → check on confirm; if seat gone, refund (compensating action) — saga.
- *"What if the DB fails over mid-booking?"* → idempotent confirm + unique constraint make retries safe.

### Q8: Money transfer deadlocks under load. Why and how do you fix it?
**Model answer.** Transfers A→B and B→A concurrently each lock their source row first, then the destination → cycle. The DB's deadlock detector aborts one (Postgres checks after `deadlock_timeout`, default 1 s), so you see errors and latency spikes. Fixes: (1) **canonical lock order** — `SELECT … WHERE id IN (a,b) ORDER BY id FOR UPDATE` so everyone locks the lower id first; (2) keep the txn tiny (no external calls); (3) use **atomic statements** where possible (a single `UPDATE … CASE` or ledger inserts with no read-modify-write → no row contention); (4) **ledger design:** append `(txn_id, account, delta)` rows (inserts don't conflict), compute balances via running aggregates/snapshots, enforce non-negative via periodic constraint or reservation; (5) catch `40P01`/`1213` and retry with jitter; (6) monitor deadlock counters. If both accounts are on different shards, don't lock across shards; use a saga with an intermediate "in-flight" state.

**Follow-ups**
- *"Detect vs prevent?"* → detection (wait-for graph) is default; prevention via ordering or wound-wait/wait-die schemes in some systems.

### Q10: Is Postgres Repeatable Read the same as MySQL Repeatable Read?
**Model answer.** No. **Postgres RR = snapshot isolation**: every statement in the txn sees one snapshot taken at the first statement; concurrent writers to the same row cause the later one to *fail* with a serialization error; phantoms are prevented for reads; write skew is possible. **MySQL InnoDB RR:** plain `SELECT`s read a consistent snapshot (so non-repeatable reads are prevented), but `UPDATE`, `DELETE`, `SELECT … FOR UPDATE` operate on the **latest committed** version and take **next-key (record+gap) locks** that block phantoms for locking operations. So a txn can `SELECT` a row (sees old value), then `UPDATE` it (acts on the new committed value) — behaviour that surprises developers; and lost updates *are* prevented only for locking/atomic statements, not for app-level read-modify-write using plain SELECT. Hence cross-engine portability of "isolation = X" is poor; code to the invariant (atomic statements, constraints, explicit locks, retries) instead of the label.

**Follow-ups**
- *"Which level for a financial ledger?"* → Serializable (Postgres) with retries, or RC + explicit locking/constraints + idempotency; say you'd test the invariant under concurrency.

## 11. Interviewer's perspective
- **Probing:** can you move from labels to *interleavings*; do you know that databases differ; do you design so correctness doesn't depend on isolation subtleties?
- 🟢 **Green flags:** draws timelines; mentions atomic conditional updates and unique constraints before reaching for locks; explains write skew; mentions retries for serialization/deadlock; ties hot-row contention to queueing/sharded counters; knows MVCC costs (vacuum, long txns).
- 🔴 **Red flags:** "use Serializable everywhere, done" (no retry/throughput mention); "Repeatable Read prevents all anomalies"; check-then-insert without constraint; holds txn open during payment call; thinks distributed txns are free.
- **Chain:** "Last seat" → "What isolation level?" → "Does that stop double booking?" → "Two seats must be booked atomically — deadlocks?" → "Across shards?" → "Retries/idempotency?"

## 12. Cheat sheet
- ACID: **A/D = WAL**, **I = locks or MVCC**, C = constraints + app.
- Anomalies ladder: dirty → non-repeatable → phantom → lost update → **write skew**.
- RC: per-statement snapshot; RR/SI: per-txn snapshot; Serializable: no anomalies (retries!).
- **SI ≠ serializable** (write skew); Postgres SSI fixes it.
- Prefer **atomic conditional updates** (`WHERE status='AVAILABLE'`, `SET n = n+1`) + **unique constraints**.
- `FOR UPDATE` = pessimistic; version column = optimistic; `SKIP LOCKED` = queues.
- Deadlock cure: **consistent lock order + short txns + retry**.
- Hot row → atomic update / queue / sharded counter, not optimistic retry storm.
- Never hold a transaction across external I/O or user think-time.
- Cross-shard → co-locate, saga, or distributed SQL; 2PC last.

## 13. Further reading
- Kleppmann, *DDIA*, ch. 7 (Transactions) — best treatment of write skew and SSI
- [PostgreSQL docs — Transaction Isolation](https://www.postgresql.org/docs/current/transaction-iso.html) and [Explicit Locking](https://www.postgresql.org/docs/current/explicit-locking.html)
- [MySQL InnoDB locking & isolation levels](https://dev.mysql.com/doc/refman/8.0/en/innodb-transaction-isolation-levels.html)
- [Berenson et al., A Critique of ANSI SQL Isolation Levels (1995)](https://arxiv.org/abs/cs/0701157)
- [Cahill et al., Serializable Isolation for Snapshot Databases (2008)](https://dl.acm.org/doi/10.1145/1376616.1376690)
- [Jepsen consistency map](https://jepsen.io/consistency)
- Next: [Caching fundamentals & layers](../06-caching/01-caching-fundamentals-and-layers.md) · Index: [README](README.md)
