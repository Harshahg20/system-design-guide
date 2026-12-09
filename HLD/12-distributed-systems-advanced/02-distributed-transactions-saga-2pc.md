# Distributed Transactions: 2PC, 3PC, Saga, TCC & the Outbox Pattern

> **Roadmap node(s):** Compensating Transaction, Idempotent Operations, Event Sourcing / CQRS (leads into), Consistency · **Level:** Advanced · **Read time:** ~35 min
> **Prerequisites:** [Transactions & isolation](../05-databases/07-transactions-and-isolation.md), [Idempotent operations](../07-asynchronism/04-idempotent-operations.md), [Message queues](../07-asynchronism/01-message-queues.md), [Consensus](01-consensus-paxos-raft.md)

## 1. TL;DR

- A **distributed transaction** updates data in more than one service/database and must end **all-or-nothing** (atomic) — or at least *consistently recoverable*.
- **2PC (two-phase commit):** a coordinator asks all participants to **prepare** (vote), then tells everyone to **commit** or **abort**. Strong atomicity, but **blocking** if the coordinator dies after participants voted yes, plus locks held across network round-trips. Used inside databases (XA, Spanner, Percolator-style) and rarely across microservices.
- **3PC** adds a pre-commit phase to avoid blocking but assumes bounded delays and fails under partitions — mostly of theoretical interest.
- **Saga:** a chain of *local* transactions, each with a **compensating action** (undo-by-semantic-reversal). No global locks; the system is **eventually consistent** and temporarily shows intermediate states (*ACD, not ACID — no isolation*). **Orchestration** (a central coordinator) vs **choreography** (events between services).
- **TCC (Try-Confirm-Cancel):** reserve resources in *Try*, then *Confirm* or *Cancel* — a business-level 2PC that avoids long DB locks.
- The **transactional outbox** (plus CDC or a relay) solves the *dual-write problem*: atomically change your DB **and** publish an event. Pair it with **idempotent consumers** since delivery is at-least-once.

## 2. Why this matters in interviews

Any design that spans services — **checkout/payment, ticket booking, wallet transfer, hotel booking, order fulfilment** — eventually gets "what if payment succeeds but inventory fails?" or "how do you keep the DB and Kafka in sync?" This is where **senior** candidates separate from mid-level ones: they don't say "distributed transaction" and stop; they pick *per use case* between 2PC, saga, TCC or "avoid the problem by keeping it in one DB", and discuss compensation failures, idempotency, and observability.

Case studies that rely on it: [payment system](../13-case-studies/20-payment-system.md), [digital wallet/UPI](../13-case-studies/21-digital-wallet-upi.md), [ticket booking](../13-case-studies/19-ticket-booking-bookmyshow.md), [hotel booking](../13-case-studies/29-hotel-booking-airbnb.md), [e-commerce](../13-case-studies/22-ecommerce-amazon.md). Pattern background: [compensating transaction](../11-reliability-resiliency-security/02-resiliency-patterns.md), [choreography](../10-cloud-design-patterns/03-messaging-patterns.md), [event sourcing / CQRS](../10-cloud-design-patterns/02-data-management-patterns.md).

## 3. Core concepts (from first principles)

### 3.1 The problem: the dual-write

```text
# pseudo-code (not runnable)
db.commit(order)           # succeeds
broker.publish(order_evt)  # process crashes before this line  -> event lost, downstream never knows
```

Reverse the order and you may publish an event for an order that then fails to commit. There is **no way to make two independent systems commit atomically** without a protocol — either an atomic-commit protocol (2PC) or a design that tolerates intermediate states (saga, outbox).

### 3.2 Two-Phase Commit (2PC)

```mermaid
sequenceDiagram
    participant Co as Coordinator
    participant A as Participant A (Orders DB)
    participant B as Participant B (Payments DB)
    Co->>A: PREPARE
    Co->>B: PREPARE
    A-->>Co: VOTE-YES (changes durable, locks held)
    B-->>Co: VOTE-YES
    Note over Co: log COMMIT decision durably
    Co->>A: COMMIT
    Co->>B: COMMIT
    A-->>Co: ACK
    B-->>Co: ACK
```

- **Phase 1 (voting):** each participant makes its changes durable in a *prepared* state (it can no longer unilaterally abort) and votes yes/no.
- **Phase 2 (decision):** all yes → commit; any no/timeout → abort. The coordinator **logs the decision before** sending it.
- **The blocking problem:** if the coordinator crashes *after* participants voted yes but before they learn the outcome, they are **in doubt** — they hold locks and cannot commit or abort on their own until the coordinator recovers. Mitigations: replicate the coordinator's log with consensus (Spanner runs 2PC *across Paxos groups*, so each "participant" and the coordinator is itself fault tolerant), participant-to-participant recovery protocols, heuristic decisions (dangerous).
- **Cost:** 2 synchronous round trips, a durable write at each step, locks held for the whole duration → poor throughput and availability if participants are slow. Also needs all participants to support it (XA): most NoSQL stores, SaaS APIs (Stripe, SMS gateways) and many brokers don't.

### 3.3 Three-Phase Commit (3PC)

Adds a **pre-commit** phase so participants know *everyone voted yes* before committing, allowing a participant group to safely decide after a coordinator failure using timeouts. It is **non-blocking only under assumptions** (reliable failure detection, bounded delays, no partitions). In an asynchronous network with partitions it can violate atomicity, so real systems use **2PC over a replicated (Paxos/Raft) coordinator** instead. In interviews: know that 3PC exists, *why* it is rarely used, and the fix that is actually used.

### 3.4 Saga

A saga (Garcia-Molina & Salem, 1987) splits a long transaction into a sequence of **local transactions** `T1 … Tn`. For each `Ti` you define a **compensation** `Ci` that semantically undoes it. If `Tk` fails, run `C(k-1) … C1`.

| Property | Explanation |
|---|---|
| Atomicity | *Eventually* — either all steps complete, or all completed steps get compensated |
| Consistency | Business invariants restored by compensation (not by rollback) |
| Isolation | **None.** Other transactions can see (and act on) intermediate state → "semantic lock", versioning, *commutative updates*, or pessimistic "pending" states are needed |
| Durability | Each local transaction is durable |

**Step categories** (Richardson, microservices.io): *compensable* transactions (can be undone), a **pivot** transaction (the go/no-go point — after it succeeds the saga will complete), and *retriable* transactions (after the pivot; must eventually succeed, so they are retried forever and must be idempotent).

**Compensations must be:** idempotent (may run more than once), commutative with a delayed/late forward step ("compensation arrives before the action it compensates" is real), and **unable to fail for business reasons** (refund can retry forever; if impossible, escalate to a human/dead-letter queue).

#### Orchestration vs choreography

```mermaid
flowchart LR
    subgraph Orchestration
      O["Saga Orchestrator"] -->|"1. reserve"| I["Inventory"]
      O -->|"2. charge"| P["Payment"]
      O -->|"3. ship"| S["Shipping"]
    end
    subgraph Choreography
      OS["Order svc"] -- "OrderCreated" --> IS["Inventory svc"]
      IS -- "StockReserved" --> PS["Payment svc"]
      PS -- "PaymentFailed" --> IS
      PS -- "PaymentCompleted" --> SS["Shipping svc"]
    end
```

| | Orchestration | Choreography |
|---|---|---|
| Control | Central orchestrator tells each service what to do | Each service reacts to events and emits new ones |
| Visibility / debugging | **Easy** — one place holds the state machine | Hard — flow is implicit across services (needs tracing, correlation IDs) |
| Coupling | Services know the orchestrator's API | Services know event schemas (looser); risk of cyclic dependencies |
| Single point of failure | Orchestrator (must be HA + persist state) | None, but "who owns the workflow?" is unclear |
| Best for | 4+ steps, complex branching, timeouts, human steps | 2–3 steps, simple flows, highly autonomous teams |
| Tools | Temporal, Netflix Conductor, AWS Step Functions, Camunda, Azure Durable Functions | Kafka/SNS/EventBridge + consumers |

### 3.5 TCC — Try / Confirm / Cancel

Each service exposes three operations:
1. **Try:** check and *reserve* (e.g. place a **hold** on ₹500 in the wallet, mark seat as `HELD` with an expiry).
2. **Confirm:** make the reservation permanent (capture the hold, mark seat `BOOKED`).
3. **Cancel:** release the reservation.

A coordinator calls Try on all; if all succeed → Confirm all (must be idempotent and not fail); otherwise Cancel all (idempotent; must handle **empty cancel** — cancel arriving before try — and **suspension**: a late try after cancel must be rejected). TCC gives **stronger isolation than a saga** (resources are *reserved*, other transactions see them as unavailable) with **no long-lived DB locks**, at the cost of writing three APIs per service. It is how card authorizations (auth → capture / void) and seat holds naturally work.

### 3.6 Transactional messaging & the Outbox pattern

Goal: *atomically* update state and publish an event.

```mermaid
flowchart LR
    App["Service"] -->|"1. one local ACID txn"| DB[("DB: orders + outbox table")]
    DB -->|"2a. CDC (Debezium reads WAL)"| K["Kafka / Broker"]
    DB -.->|"2b. or polling relay"| K
    K --> C1["Consumer A (idempotent)"]
    K --> C2["Consumer B (idempotent)"]
```

1. In the **same DB transaction** that changes business data, insert a row into an **`outbox`** table (event id, aggregate id, type, payload).
2. A separate **relay** publishes unpublished rows to the broker and marks/deletes them: either **polling** (simple; adds latency and DB load) or **log-based CDC** such as [Debezium](https://debezium.io/) tailing the DB's WAL (low latency, preserves commit order — see [CDC](06-gossip-quorum-crdt-and-cdc.md#44-change-data-capture-cdc-and-the-outbox)).
3. Delivery is **at-least-once** (relay may crash after publish, before marking). Consumers dedupe by event id (**inbox table** / idempotency key).

Variants: **Transactional outbox** (above), **listen-to-yourself** (publish first, then consume your own event to write the DB — avoids dual write but changes consistency), **event sourcing** (the event log *is* the state; publishing is just reading the log — see [data management patterns](../10-cloud-design-patterns/02-data-management-patterns.md)), **Kafka transactions** (atomic produce + consumer-offset commit within Kafka only; *not* DB+Kafka).

## 4. How it works

### 4.1 Orchestrated saga with failure — order flow

```mermaid
sequenceDiagram
    participant O as Orchestrator
    participant I as Inventory
    participant P as Payment
    participant S as Shipping
    O->>I: reserve_stock (T1)
    I-->>O: ok
    O->>P: charge (T2)
    P-->>O: ok
    O->>S: create_shipment (T3)
    S-->>O: FAIL (no courier)
    O->>P: refund (C2)
    P-->>O: ok
    O->>I: release_stock (C1)
    I-->>O: ok
    Note over O: state = ABORTED, persisted after every step
```

Implementation rules that interviewers love:
- **Persist saga state before each call** (state machine in DB or a durable-workflow engine); on orchestrator restart, resume from the log.
- Every step carries an **idempotency key** = `saga_id:step` so retries after timeouts don't double-charge.
- **Timeouts and retries** with exponential backoff + jitter for *transient* errors; only **business** errors trigger compensation.
- Handle the **ambiguous timeout** ("did the charge happen?"): query by idempotency key, or compensate defensively (refund is a no-op if no charge exists).
- **Dead-letter + human queue** for compensations that keep failing.
- **Isolation anomalies:** lost updates, dirty reads of intermediate state → use *semantic locks* (`status = PENDING`), *commutative updates*, *re-read value* checks, or *reordering* (put the step most likely to fail first and the hardest to compensate last).

### 4.2 2PC vs Saga vs TCC at a glance

| | 2PC | Saga | TCC |
|---|---|---|---|
| Atomicity | Strong (atomic commit) | Eventual (via compensation) | Eventual but reserved resources |
| Isolation | Yes (locks held) | **No** | Partial (reservations visible as "held") |
| Latency | 2 sync rounds | Sum of steps (async possible) | Try + Confirm rounds |
| Availability | Blocks on failures | High | High |
| Needs participant support | XA / prepared state | Compensating API | Try/Confirm/Cancel API |
| Scales across orgs/3rd parties | ❌ | ✅ | ✅ (if they offer auth/capture) |
| Typical use | Within one DB cluster, Spanner, XA between 2 DBs | Cross-service business flows | Payments, inventory holds, seat locks |

## 5. Real-world examples

- **Google Spanner** uses 2PC across Paxos-replicated shards for multi-shard transactions, with TrueTime for external consistency ([paper](https://static.googleusercontent.com/media/research.google.com/en//archive/spanner-osdi2012.pdf)); the coordinator is itself a Paxos group, avoiding the classic blocking problem.
- **Google Percolator** implements snapshot-isolation transactions on Bigtable with a 2PC-like protocol where the *primary lock* acts as the commit point ([paper](https://research.google/pubs/large-scale-incremental-processing-using-distributed-transactions-and-notifications/)); TiDB uses the same model.
- **Uber** built the *Cadence* workflow engine (open-sourced; forked as **Temporal**) for exactly this: durable orchestrated sagas ([Temporal docs](https://docs.temporal.io/)).
- **Amazon** — Pat Helland's [*Life Beyond Distributed Transactions*](https://www.ics.uci.edu/~cs223/papers/cidr07p15.pdf) argues for entity-scoped atomicity + messaging with idempotent, at-least-once handling — the intellectual root of sagas/outbox in large web systems.
- **Card payments:** authorize → capture/void (TCC in the wild). **Airlines/hotels:** hold inventory with expiry, confirm on payment.
- **Debezium outbox** is the documented path for reliable microservice data exchange ([Debezium blog](https://debezium.io/blog/2019/02/19/reliable-microservices-data-exchange-with-the-outbox-pattern/)).

## 6. Hands-on example

### 6.1 Runnable saga orchestrator with compensation (Python 3.10+)

Three steps (reserve stock → charge → ship). Includes transient-error retries, business-error compensation in reverse order, and idempotent compensations guarded by flags in the context. The assertions at the end check that no stock or money leaks.

```python
"""Orchestrated saga with compensation, retries and a durable (in-memory) saga log."""
import time
from dataclasses import dataclass
from typing import Callable


class TransientError(Exception):
    """Retryable (timeout, 503)."""


class BusinessError(Exception):
    """Non-retryable (card declined, out of stock) -> start compensation."""


@dataclass
class Step:
    name: str
    action: Callable[[dict], None]
    compensation: Callable[[dict], None]   # MUST be idempotent and must not fail "for business reasons"


class SagaOrchestrator:
    def __init__(self, steps, max_retries=3):
        self.steps, self.max_retries = steps, max_retries
        self.log = []                      # in real life: a DB table, written BEFORE each call

    def _call(self, fn, ctx, what):
        for attempt in range(1, self.max_retries + 1):
            try:
                return fn(ctx)
            except TransientError as e:
                self.log.append(f"RETRY {what} attempt={attempt}: {e}")
                time.sleep(0)              # real code: exponential backoff + jitter
        raise BusinessError(f"{what}: retries exhausted")

    def run(self, ctx):
        done = []
        for step in self.steps:
            try:
                self.log.append(f"START {step.name}")
                self._call(step.action, ctx, step.name)
                self.log.append(f"DONE  {step.name}")
                done.append(step)
            except BusinessError as e:
                self.log.append(f"FAIL  {step.name}: {e} -> compensating")
                for s in reversed(done):   # undo in reverse order
                    self.log.append(f"COMP  {s.name}")
                    self._call(s.compensation, ctx, "compensate " + s.name)
                self.log.append("SAGA ABORTED")
                return False
        self.log.append("SAGA COMPLETED")
        return True


# ---- fake downstream services --------------------------------------------------
stock = {"sku-1": 5}
wallet = {"alice": 100}
shipments = []


def reserve_stock(ctx):
    if stock[ctx["sku"]] < ctx["qty"]:
        raise BusinessError("out of stock")
    stock[ctx["sku"]] -= ctx["qty"]
    ctx["stock_reserved"] = True


def release_stock(ctx):
    if ctx.pop("stock_reserved", False):   # idempotent: second call is a no-op
        stock[ctx["sku"]] += ctx["qty"]


def charge(ctx):
    if ctx.get("fail_times", 0) > 0:        # simulate N transient failures, then success
        ctx["fail_times"] -= 1
        raise TransientError("payment gateway timeout")
    if wallet[ctx["user"]] < ctx["amount"]:
        raise BusinessError("insufficient funds")
    wallet[ctx["user"]] -= ctx["amount"]
    ctx["charged"] = True


def refund(ctx):
    if ctx.pop("charged", False):
        wallet[ctx["user"]] += ctx["amount"]


def ship(ctx):
    if ctx.get("no_courier"):
        raise BusinessError("no courier available")
    shipments.append(ctx["order"])


def cancel_shipment(ctx):
    if ctx["order"] in shipments:
        shipments.remove(ctx["order"])


def make_saga():
    return SagaOrchestrator([
        Step("reserve_stock", reserve_stock, release_stock),
        Step("charge_payment", charge, refund),
        Step("create_shipment", ship, cancel_shipment),
    ])


if __name__ == "__main__":
    cases = {
        "happy path": dict(order="o1", sku="sku-1", qty=1, user="alice", amount=30),
        "payment declined": dict(order="o2", sku="sku-1", qty=1, user="alice", amount=500),
        "shipping fails after payment": dict(order="o3", sku="sku-1", qty=2, user="alice",
                                             amount=40, no_courier=True),
        "flaky gateway (2 timeouts, then OK)": dict(order="o4", sku="sku-1", qty=1, user="alice",
                                        amount=10, fail_times=2),
    }
    for title, ctx in cases.items():
        saga = make_saga()
        ok = saga.run(dict(ctx))
        print(f"\n=== {title}: {'COMPLETED' if ok else 'ABORTED'}")
        print("\n".join("   " + line for line in saga.log))
        print(f"   state -> stock={stock} wallet={wallet} shipments={shipments}")
    # Invariant: money and stock are only consumed for shipped orders
    assert stock["sku-1"] == 5 - len(shipments)
    assert wallet["alice"] == 100 - 30 - 10
    print("\ninvariants hold: no leaked stock or money after compensations")
```

Actual output:

```text

=== happy path: COMPLETED
   START reserve_stock
   DONE  reserve_stock
   START charge_payment
   DONE  charge_payment
   START create_shipment
   DONE  create_shipment
   SAGA COMPLETED
   state -> stock={'sku-1': 4} wallet={'alice': 70} shipments=['o1']

=== payment declined: ABORTED
   START reserve_stock
   DONE  reserve_stock
   START charge_payment
   FAIL  charge_payment: insufficient funds -> compensating
   COMP  reserve_stock
   SAGA ABORTED
   state -> stock={'sku-1': 4} wallet={'alice': 70} shipments=['o1']

=== shipping fails after payment: ABORTED
   START reserve_stock
   DONE  reserve_stock
   START charge_payment
   DONE  charge_payment
   START create_shipment
   FAIL  create_shipment: no courier available -> compensating
   COMP  charge_payment
   COMP  reserve_stock
   SAGA ABORTED
   state -> stock={'sku-1': 4} wallet={'alice': 70} shipments=['o1']

=== flaky gateway (2 timeouts, then OK): COMPLETED
   START reserve_stock
   DONE  reserve_stock
   START charge_payment
   RETRY charge_payment attempt=1: payment gateway timeout
   RETRY charge_payment attempt=2: payment gateway timeout
   DONE  charge_payment
   START create_shipment
   DONE  create_shipment
   SAGA COMPLETED
   state -> stock={'sku-1': 3} wallet={'alice': 60} shipments=['o1', 'o4']

invariants hold: no leaked stock or money after compensations
```

> In production, `log` is a **durable table**, each `_call` writes `STARTED`/`DONE` rows *before/after* the remote call, steps send an idempotency key, and the orchestrator resumes `RUNNING` sagas after a restart. Temporal/Step Functions give you this for free.

### 6.2 Runnable transactional outbox + idempotent consumer (sqlite3)

Shows: the order row and the outbox row commit (or roll back) *together*; a relay that crashes after publishing causes a **duplicate**; the consumer's inbox table makes the duplicate harmless.

```python
"""Transactional outbox + at-least-once relay + idempotent consumer (sqlite3)."""
import json
import sqlite3
import uuid

db = sqlite3.connect(":memory:")
db.executescript("""
CREATE TABLE orders(id TEXT PRIMARY KEY, total INTEGER);
CREATE TABLE outbox(id TEXT PRIMARY KEY, topic TEXT, payload TEXT, published INTEGER DEFAULT 0);
CREATE TABLE consumer_inbox(event_id TEXT PRIMARY KEY);   -- dedupe table on the consumer side
""")


def place_order(order_id, total, crash_before_commit=False):
    """Business write and event are ONE local ACID transaction -> no dual-write problem."""
    with db:                                              # BEGIN ... COMMIT / ROLLBACK
        db.execute("INSERT INTO orders VALUES (?,?)", (order_id, total))
        db.execute("INSERT INTO outbox(id,topic,payload) VALUES (?,?,?)",
                   (str(uuid.uuid4()), "order.created", json.dumps({"order": order_id, "total": total})))
        if crash_before_commit:
            raise RuntimeError("crash before commit")      # both rows roll back together


broker = []                                               # pretend Kafka topic


def relay_once(fail_ack=False):
    """Poll unpublished rows, publish, then mark published. A crash between publish and mark
    => the event is re-published next time (at-least-once)."""
    rows = db.execute("SELECT id, topic, payload FROM outbox WHERE published=0 ORDER BY rowid").fetchall()
    for eid, topic, payload in rows:
        broker.append((eid, topic, payload))
        if fail_ack:
            return                                         # simulate crash before UPDATE
        with db:
            db.execute("UPDATE outbox SET published=1 WHERE id=?", (eid,))


processed = []


def consume(event):
    eid, _, payload = event
    try:
        with db:
            db.execute("INSERT INTO consumer_inbox VALUES (?)", (eid,))   # PK violation => duplicate
            processed.append(json.loads(payload)["order"])               # side effect in same txn
    except sqlite3.IntegrityError:
        print("   duplicate ignored:", eid[:8])


if __name__ == "__main__":
    place_order("o-1", 100)
    try:
        place_order("o-2", 200, crash_before_commit=True)
    except RuntimeError as e:
        print("o-2 failed:", e)
    print("orders:", db.execute("SELECT id FROM orders").fetchall(),
          "| outbox rows:", db.execute("SELECT count(*) FROM outbox").fetchone()[0])
    relay_once(fail_ack=True)       # published, but crashed before marking
    relay_once()                    # restarted relay publishes again -> duplicate
    print("broker has", len(broker), "messages for 1 order (at-least-once)")
    for ev in broker:
        consume(ev)
    print("processed exactly once effectively:", processed)
```

Actual output:

```text
o-2 failed: crash before commit
orders: [('o-1',)] | outbox rows: 1
broker has 2 messages for 1 order (at-least-once)
   duplicate ignored: 1f1bdb66
processed exactly once effectively: ['o-1']
```

### 6.3 Back-of-envelope: why 2PC hurts

Suppose 3 participants, each with 5 ms network RTT and a 2 ms fsync. 2PC holds row locks for ≈ prepare (RTT + fsync) + decision log (fsync) + commit (RTT + fsync) ≈ **5+2+2+5+2 ≈ 16 ms**, versus ~2 ms for a local commit. If the hot row is a popular product's inventory, max throughput on that row ≈ 1 / 16 ms ≈ **60 TPS**; with a 1 s coordinator hiccup the lock is held for 1 s → queue builds up. Sagas hold local locks only for the duration of each local transaction (~2 ms).

## 7. Trade-offs & decision guide

| Situation | Recommended approach |
|---|---|
| All data fits in one DB / one shard | **Just use a local ACID transaction.** Redesign boundaries first (the best distributed transaction is the one you avoid). |
| Two internal databases, low volume, both support XA | 2PC (accept blocking risk) |
| Multi-service business workflow, long-running (seconds–days) | **Saga**, orchestrated if > 3 steps |
| Need resource reservation / isolation (money, seats, stock) | **TCC** or saga with *pending/hold* states |
| Publish event after DB change | **Outbox + CDC/relay**, idempotent consumers |
| Global SQL DB needing strong cross-shard txns | Spanner/CockroachDB-style 2PC over consensus groups |
| Third-party API with no undo | Make it the **last** (pivot/retriable) step, or reconcile out-of-band (nightly) |

**Always add:** idempotency keys, per-saga correlation IDs, timeouts, metrics on "stuck sagas", and a reconciliation job (the safety net for bugs in compensation logic).

## 8. Common pitfalls & anti-patterns

- ❌ **Dual write** (DB + broker without outbox) — the #1 source of lost events.
- ❌ Compensations that aren't idempotent, or that can fail for business reasons ("refund denied").
- ❌ Assuming a saga gives **isolation** — concurrent flows read half-done state (e.g. showing stock as sold then restoring it).
- ❌ Choreography with 8+ services — an invisible distributed state machine nobody can debug.
- ❌ Using 2PC across microservices over HTTP/REST — you reinvented a slow, blocking, unreliable XA.
- ❌ Not persisting orchestrator state; losing in-flight sagas on a restart.
- ❌ Treating **exactly-once** as achievable end-to-end; it's *at-least-once delivery + idempotent processing* ([idempotency](../07-asynchronism/04-idempotent-operations.md)).
- ❌ Outbox rows never cleaned up (table bloat) or relay not ordered per aggregate (events for the same order reordered).
- ⚠️ Compensation for non-reversible actions (sent email/SMS): use a *correction* message, not an undo.

## 9. Interview question bank

| # | Question | Level | Where it shows up | What a strong answer covers |
|---|---|---|---|---|
| 1 | What is a distributed transaction and why is it hard? | Beginner | E-commerce, payments | No shared commit; partial failure; atomicity vs availability |
| 2 | Explain two-phase commit. | Beginner | DB internals, XA | Prepare/commit, coordinator log, locks held |
| 3 | What are 2PC's drawbacks? | Intermediate | Follow-up | Blocking in-doubt state, latency, coordinator SPOF, needs XA |
| 4 | Why is 3PC rarely used? | Advanced | Theory | Extra round; assumes sync network; partitions break it; Paxos-backed 2PC instead |
| 5 | What is a Saga? Orchestration vs choreography? | Intermediate | Microservices | Local txns + compensations; table of trade-offs; tools |
| 6 | Design order checkout across Inventory, Payment, Shipping. | Intermediate | E-commerce | Orchestrated saga, compensations, idempotency keys, pending states |
| 7 | What if a compensation fails? | Advanced | Saga deep dive | Retry forever with backoff, idempotent, DLQ, manual intervention, reconciliation |
| 8 | Saga lacks isolation — what anomalies occur and how to mitigate? | Advanced | Saga deep dive | Dirty reads, lost updates; semantic locks, commutative ops, versioning, ordering |
| 9 | What is TCC and how does it differ from saga? | Advanced | Payments/inventory | Try reserves, confirm/cancel; empty-cancel & suspension; stronger isolation |
| 10 | What is the dual-write problem and how does the outbox solve it? | Intermediate | Event-driven | Single local txn writes outbox; relay/CDC; at-least-once |
| 11 | Polling publisher vs CDC for the outbox? | Intermediate | Event-driven | Latency, DB load, ordering, Debezium, operational complexity |
| 12 | How do you get "exactly-once" processing? | Intermediate | Kafka/queues | At-least-once + idempotent consumer/inbox; Kafka transactions limits |
| 13 | Payment succeeded but the response timed out. What now? | Intermediate | Payments | Idempotency key, status query, reconciliation, don't blindly retry-charge |
| 14 | How does Spanner do cross-shard transactions? | Advanced | Global DB | 2PC across Paxos groups + TrueTime commit wait |
| 15 | How do you make a saga orchestrator highly available? | Advanced | Platform design | Persist state, stateless workers, resume on restart, partition by saga id; Temporal |
| 16 | Event sourcing + saga: how do they relate? | Advanced | CQRS | Events as source of truth, process managers, replay, snapshot |
| 17 | When would you NOT use a saga? | Intermediate | Design judgment | Single DB suffices; need hard isolation; money movement within a ledger → local ACID |
| 18 | How do you test and observe sagas? | Intermediate | Operations | Correlation IDs, step metrics, stuck-saga alerts, chaos tests, replay |

## 10. Worked answers

### Q: Design the checkout flow (inventory → payment → shipping) so that you never charge a customer for an item you can't ship.

**Model answer.**
1. **Boundaries:** three services, each with its own DB, so no cross-service ACID. Use an **orchestrated saga** (4+ steps with branching/timeouts makes visibility valuable); implement with Temporal/Step Functions or a persisted state machine.
2. **Step order** (reduce the cost of failure): `reserve_stock` (cheap to undo, most likely to fail) → `authorize_payment` (hold, not capture; TCC-style) → `create_shipment` → `capture_payment` (pivot; after it the saga must complete) → `send_confirmation` (retriable). Because payment is only *authorized* until shipping is confirmed, failure of shipping just **voids** the authorization — no refund fees, nothing for the customer to notice.
3. **Compensations:** `release_stock`, `void_authorization`, `cancel_shipment`. Idempotent; keyed by `order_id:step`.
4. **Idempotency & retries:** each call has `Idempotency-Key = order_id:step` (stable across retries). Transient errors → retry with exponential backoff + jitter (cap ~5 attempts or a time budget). Business errors → compensate.
5. **Ambiguous timeouts:** query the downstream by idempotency key; if unknown, retry (safe thanks to the key) rather than assume failure.
6. **Isolation anomalies:** while `reserve_stock` is held, the product page shows reduced stock — acceptable. Use a **reservation TTL** (e.g. 15 min) so abandoned sagas release stock automatically.
7. **Publishing events** (`OrderConfirmed` to analytics, email): **outbox** in the Order service.
8. **Safety net:** a nightly reconciliation job comparing orders, payments and shipments; alerts on sagas stuck > N minutes; a dead-letter queue for failed compensations.

**Follow-ups.**
- *What if the orchestrator crashes mid-saga?* State is persisted after each step; a worker picks up RUNNING sagas and resumes (steps are idempotent so re-execution is safe).
- *Why not 2PC?* Payment providers and most services don't expose XA, locks across services kill throughput on hot SKUs, and a coordinator crash would block inventory.
- *Choreography instead?* Fine for 2–3 steps; at 5+ it becomes hard to see "where is order 123?" — you'd need a process-manager anyway.

### Q: Your service writes to Postgres and publishes to Kafka. Sometimes events are lost. Fix it.

**Model answer.**
1. **Diagnosis:** a dual write — commit and publish are separate operations; a crash/timeout between them loses or phantom-publishes events.
2. **Fix — transactional outbox:** in the *same* transaction as the business write, `INSERT INTO outbox(id, aggregate_id, type, payload, created_at)`. A **relay** publishes to Kafka and then marks the row. Two relay options: (a) polling `SELECT ... WHERE published=false ORDER BY id LIMIT n FOR UPDATE SKIP LOCKED` (simple, ~100s ms–s latency, extra DB load); (b) **Debezium** reading the Postgres WAL via logical replication and routing outbox rows to topics (ms latency, preserves commit order, needs connector ops).
3. **Guarantees:** *at-least-once*, ordered per aggregate if you key Kafka messages by `aggregate_id`. **No lost events**, but **duplicates** (relay crash after publish, Kafka retries).
4. **Consumers** must dedupe: store `event_id` in an *inbox* table inside the same transaction as the side effect (as in the runnable demo), or make the effect naturally idempotent (upsert by key / versioned update).
5. **Housekeeping:** delete published rows in batches or partition the outbox table by time; monitor outbox lag (age of oldest unpublished row) as an SLO.
6. **Alternatives:** event sourcing (events are the state), or Kafka-only flow where the DB is updated by a consumer (listen-to-yourself) — trades read-your-writes for simplicity.

**Follow-ups.**
- *Can't I just use Kafka transactions?* They make produce + offset-commit atomic *within Kafka*; they can't include your Postgres commit.
- *Ordering across aggregates?* Not guaranteed; if needed, design a single partition key or tolerate with versions/timestamps.
- *What if Debezium falls behind?* Outbox lag alert; WAL retention grows (disk risk) — monitor replication slot lag.

### Q: Explain 2PC's blocking problem and how real systems avoid it.

**Model answer.** After voting YES a participant has *promised* it can commit and is holding locks; it may not decide alone because the coordinator might have decided abort (another participant said no) or commit. If the coordinator crashes before sending the decision, the participant is **in doubt** — stuck holding locks, blocking other transactions on those rows, potentially for as long as the coordinator is down. Ways out: (1) **make the coordinator highly available** — persist its decision log in a replicated state machine (Spanner puts the coordinator's state in a Paxos group; CockroachDB stores a transaction record replicated by Raft); (2) **cooperative termination** — participants ask each other whether anyone has seen the decision (works if at least one participant knows; otherwise still blocked); (3) **timeouts + heuristic decisions** (XA allows heuristic commit/rollback — risks inconsistency); (4) avoid it using sagas/TCC. 3PC theoretically removes blocking by adding a pre-commit state but breaks under partitions, which is why it isn't used.

**Follow-ups.** *Where does the commit point lie?* The instant the coordinator durably logs COMMIT. *What does a participant do on restart if it was prepared?* Ask the coordinator (or recover from its own log and wait). *Why is Percolator different?* The "primary lock" in Bigtable is the commit point, so a crashed client doesn't block — others can roll its transaction forward/back by looking at the primary.

## 11. Interviewer's perspective

- **What they probe:** do you know that distributed atomicity is *costly*, and can you choose the lightest mechanism that satisfies the business invariant? Do you reason about **failure sequences** (timeouts, duplicates, crashed orchestrator)?
- 🟢 **Green flags:** says "avoid distributed transactions where possible"; names compensations *and* their idempotency; orders steps to put the pivot late; mentions outbox/inbox, idempotency keys, reconciliation; knows saga ≠ isolation; mentions Temporal/Step Functions as practical answers.
- 🔴 **Red flags:** "just use 2PC" across microservices; "exactly-once" without caveats; compensations assumed to always succeed; publishing to a broker inside the DB transaction callback and calling it atomic; no plan for crash recovery.
- **Typical follow-up chain:** *Payment OK, inventory failed?* → *Refund fails?* → *Duplicate request?* → *Orchestrator crashes?* → *How do you see stuck orders?* → *How do analytics get events reliably?* (outbox/CDC).

## 12. Cheat sheet

- **2PC** = prepare → commit; atomic but **blocking**, lock-holding, coordinator is a SPOF unless replicated by consensus.
- **3PC** adds pre-commit; correct only with synchronous assumptions → not used in practice.
- **Saga** = local txns + compensations; **ACD without I**; orchestrated (visible) vs choreographed (decoupled).
- **TCC** = Try (reserve) → Confirm/Cancel; handle empty cancel & suspension.
- **Order steps:** compensable → pivot → retriable; put the riskiest early, the hardest-to-undo late.
- **Outbox** = business row + event row in one local txn; relay/CDC publishes; consumers dedupe (**inbox**).
- Delivery is **at-least-once**; "exactly-once" = at-least-once + idempotency.
- Always: idempotency keys, timeouts, retries with jitter, DLQ, reconciliation, saga-state observability.

## 13. Further reading

- Garcia-Molina & Salem, [*Sagas* (SIGMOD 1987)](https://www.cs.cornell.edu/andru/cs711/2002fa/reading/sagas.pdf)
- Chris Richardson, [Saga pattern](https://microservices.io/patterns/data/saga.html) · [Transactional outbox](https://microservices.io/patterns/data/transactional-outbox.html)
- Pat Helland, [*Life Beyond Distributed Transactions*](https://www.ics.uci.edu/~cs223/papers/cidr07p15.pdf)
- Corbett et al., [*Spanner*](https://static.googleusercontent.com/media/research.google.com/en//archive/spanner-osdi2012.pdf) · Peng & Dabek, [*Percolator*](https://research.google/pubs/large-scale-incremental-processing-using-distributed-transactions-and-notifications/)
- [Debezium outbox pattern](https://debezium.io/blog/2019/02/19/reliable-microservices-data-exchange-with-the-outbox-pattern/) · [Temporal docs](https://docs.temporal.io/)
- Kleppmann, [*Designing Data-Intensive Applications*](https://dataintensive.net/), ch. 7 & 9
- Related: [Consensus](01-consensus-paxos-raft.md) · [CDC & outbox in context](06-gossip-quorum-crdt-and-cdc.md) · [Kafka](../07-asynchronism/05-kafka-and-event-streaming.md) · [Module index](README.md)
