# Idempotent Operations

> **Roadmap node(s):** Idempotent Operations · **Level:** Intermediate–Advanced · **Read time:** ~25 min
> **Prerequisites:** [Message Queues](01-message-queues.md), [Task Queues & Background Jobs](02-task-queues-and-background-jobs.md), [Transactions & Isolation](../05-databases/07-transactions-and-isolation.md)

## 1. TL;DR

- An operation is **idempotent** if performing it **once or many times has the same effect** as performing it once (`f(f(x)) = f(x)`). Reads, `PUT`, `DELETE`, `SET x = 5` are naturally idempotent; `POST /charge`, `balance += 10`, "send email" are not.
- Networks and brokers force **retries**; retries create **duplicates**; duplicates must be harmless. Idempotency is therefore the **price of reliability** in distributed systems.
- **Exactly-once delivery doesn't exist**; **exactly-once effect** = **at-least-once delivery + idempotent processing** (dedupe).
- Implementation toolbox: **idempotency keys** (client-generated UUID) + a **dedupe store** with a unique constraint, **natural idempotency** (upserts, set-not-increment), **conditional writes / versions**, **deterministic IDs**, and **transactional inbox/outbox**.
- Store the **request fingerprint** with the key (reject same key + different body), the **response** (replay it), and a **TTL** longer than the max retry window. Handle **in-flight concurrency** with a unique insert or lock.
- Pass the key **end-to-end** to downstream side effects (payment gateway, email provider) — one non-idempotent hop breaks the chain.

## 2. Why this matters in interviews

Any design involving payments, orders, wallets, inventory, notifications or "at-least-once" queues eventually hits: *"What if the request is retried? What if the message is delivered twice?"* The strongest signal you can send is to bring up idempotency **before** the interviewer asks, and then describe a concrete mechanism (key + unique constraint + stored response), not a slogan. Core to [Payment system](../13-case-studies/20-payment-system.md), [Digital wallet / UPI](../13-case-studies/21-digital-wallet-upi.md), [Notification system](../13-case-studies/09-notification-system.md), [Ticket booking](../13-case-studies/19-ticket-booking-bookmyshow.md) and [E-commerce](../13-case-studies/22-ecommerce-amazon.md).

## 3. Core concepts (from first principles)

### 3.1 Why duplicates are inevitable

Client sends request → server processes → response is lost (timeout, dropped connection, LB reset). The client cannot distinguish *"request never arrived"* from *"processed but response lost"*. Its only safe-ish choices are:

- **Don't retry** → possible lost operation (at-most-once).
- **Retry** → possible duplicate (at-least-once).

Reliable systems pick *retry* and make the server **idempotent**. The same applies between a broker and a consumer (redelivery after missing ack), between a producer and a broker (producer retry after lost confirm), and between services calling each other.

### 3.2 Idempotent vs safe vs pure

| Term | Meaning | Examples |
|---|---|---|
| **Safe** | No side effects at all | `GET`, `HEAD` |
| **Idempotent** | Repeating has no *additional* effect | `PUT /users/1 {…}`, `DELETE /users/1`, `SET key v`, `UPDATE … SET status='PAID'` |
| **Non-idempotent** | Each call changes state further | `POST /orders`, `UPDATE … SET balance = balance - 10`, `INSERT` without unique key, "send SMS" |

HTTP defines `GET, HEAD, OPTIONS, PUT, DELETE` as idempotent and `POST, PATCH` as not necessarily so (RFC 9110). *Idempotent ≠ same response*: the second `DELETE` may return `404` yet the **server state** is unchanged.

### 3.3 Making operations naturally idempotent

| Non-idempotent | Idempotent rewrite |
|---|---|
| `counter = counter + 1` | Record `(event_id)` in a set; derive count; or `INSERT … ON CONFLICT DO NOTHING` then count |
| `balance = balance - amount` | Insert a ledger row with unique `transaction_id`; balance = sum of ledger |
| `POST /orders` (server generates id) | `PUT /orders/{client-generated-uuid}` or `POST` + `Idempotency-Key` |
| `INSERT INTO t VALUES (…)` | `INSERT … ON CONFLICT (natural_key) DO UPDATE/NOTHING` |
| "append to list" | Set the whole list / key by element id |
| `UPDATE … SET stock = stock - 1` | Conditional / versioned: `… WHERE version = $v`, or reservation rows keyed by `(order_id, sku)` |
| Send email | Record `(user, template, dedupe_key)` first with unique constraint; send only if insert succeeded (still "at-least-once" if crash between — acceptable for email, or use provider idempotency) |
| State transition `SHIPPED` | Guard on state machine: `WHERE status = 'PAID'` (second attempt matches 0 rows) |

### 3.4 Idempotency keys

A **client-generated, unique token** that identifies one logical operation (not one HTTP attempt). The client generates it **once per intent**, reuses it on every retry, and sends it in a header (`Idempotency-Key: 8f3c…`, the convention popularised by **Stripe** and in an IETF draft). The server uses it to recognise repeats.

Key rules:
1. **Scope** the key (per tenant/user/endpoint) to prevent collisions and cross-user probing.
2. Generate with **UUIDv4/ULID** (or a deterministic hash of business identity, e.g. `order_id + step`).
3. Store **request hash** to detect misuse: same key, different payload → **422/409**.
4. Store the **final response** (status + body) and **replay** it for duplicates.
5. Define states: *absent → in-progress → completed (success or deterministic failure)*. Concurrent duplicates while in progress get **409 Conflict / 425** (or wait).
6. **TTL**: ≥ maximum client retry horizon (Stripe keeps keys ≥ 24 h; queue consumers: ≥ max redelivery/retention window).
7. Don't cache **transient** failures (5xx/timeouts) as final: allow retry to re-execute. Do cache deterministic failures (validation, insufficient funds) if you want stable responses.

### 3.5 The exactly-once "myth", precisely

- **Delivery** is about the transport: how many times the message *arrives*. Retries make it ≥ 1 (at-least-once).
- **Processing/effect** is about how many times the *state change* happens. By deduplicating on a stable ID, effect becomes exactly 1.
- Therefore **"exactly-once" systems = at-least-once + dedupe**. Kafka's EOS does this internally (idempotent producer with producer-id + sequence numbers, transactions, `read_committed`), which is why it works inside the Kafka ecosystem but doesn't extend to your Postgres/Stripe/email without your own dedupe. See [Kafka](05-kafka-and-event-streaming.md).

## 4. How it works

### 4.1 Idempotency-key request flow

```mermaid
sequenceDiagram
    participant C as Client
    participant S as Server
    participant DB as DB (idempotency_keys + business tables)
    C->>S: POST /charge (Idempotency-Key: K, body B)
    S->>DB: BEGIN, INSERT key K (hash(B))  -- unique
    alt K is new
        S->>DB: business writes, store response R, COMMIT
        S--xC: response R lost (timeout)
        C->>S: retry POST /charge (same K, same B)
        S->>DB: SELECT K -> found, hash matches
        S-->>C: replay stored response R (no second charge)
    else K exists, hash differs
        S-->>C: 422 key reused with different request
    else K exists, still in progress
        S-->>C: 409 Conflict (retry shortly)
    end
```

### 4.2 Idempotent consumer (inbox pattern)

```mermaid
flowchart TD
    M["Message m (id=42) from queue"] --> T{"BEGIN TX: INSERT INTO processed(id) ON CONFLICT DO NOTHING"}
    T -- "inserted 1 row (first time)" --> B["Apply business effect in same TX"]
    B --> CMT["COMMIT"] --> ACK["ack message"]
    T -- "0 rows (duplicate)" --> SKIP["Skip effect"] --> ACK
```
The dedupe insert and the business write **must be in the same transaction**; otherwise a crash between them recreates the duplicate/lost-update window.

### 4.3 Calling an external (non-transactional) side effect

When the effect lives outside your DB (payment gateway), you can't wrap it in a DB transaction. Pattern:

1. `INSERT idempotency row (status=IN_PROGRESS, key=K)` → commit.
2. Call the external service **passing K** (or derive an external key from K). Providers that honour keys (Stripe, Adyen, PayPal, Razorpay, AWS APIs with `ClientToken`) dedupe for you.
3. `UPDATE … status=COMPLETED, response=R` → commit.
4. A **recovery job** finds rows stuck in `IN_PROGRESS` > timeout and re-drives them *with the same K* (safe because the provider is idempotent) or queries the provider for the outcome.

This is a tiny **saga**/state machine; see [distributed transactions](../12-distributed-systems-advanced/02-distributed-transactions-saga-2pc.md).

### 4.4 Where idempotency is needed (map)

```mermaid
flowchart LR
    CL["Client / Mobile"] -- "retry on timeout" --> API["API (needs idempotency key)"]
    API --> DB[("DB")]
    API --> OB["Outbox"] --> BR["Broker (at-least-once)"]
    BR -- "redelivery" --> CO["Consumer (needs inbox/dedupe)"]
    CO --> EXT["External API (pass key through)"]
```

## 5. Real-world examples

- **Stripe** pioneered the public `Idempotency-Key` header: keys saved (for ≥24 h) with the first status code/body, replayed on retries, and compared against request parameters. Their blog "Designing robust and predictable APIs with idempotency" is the canonical reference.
- **AWS** APIs accept a `ClientToken`/`ClientRequestToken` (EC2 `RunInstances`, CloudFormation, SQS FIFO `MessageDeduplicationId` with a **5-minute dedupe window**).
- **Kafka** idempotent producer (`enable.idempotence=true`; default in recent clients) uses producer ID + per-partition sequence numbers so broker drops duplicate retries; transactions extend this to read-process-write cycles.
- **Payment networks / UPI / banks** carry unique transaction/reference IDs (e.g. RRN, UTR) so replays or reversals are recognised.
- **Uber / Shopify / PayPal** engineering posts describe idempotency layers for payment and order APIs; **Amazon Builders' Library** has "Making retries safe with idempotent APIs".
- **Webhooks** (Stripe, GitHub, Shopify) send an event ID; receivers must dedupe because delivery is at-least-once.

## 6. Hands-on example

### 6.1 Runnable: idempotency-key payment API (SQLite) + lost response + retry

Run `python3 idem_demo.py`. It shows (A) double charge without a key, (B) correct behaviour with a key and a lost response, (C) concurrent duplicates with the same key, and (D) key reuse with a different body. Uses only the standard library; includes exponential backoff with full jitter on the client.

```python
import hashlib
import json
import os
import random
import sqlite3
import tempfile
import threading
import time

SCHEMA = """
CREATE TABLE accounts(id TEXT PRIMARY KEY, balance INTEGER NOT NULL);
CREATE TABLE payments(id INTEGER PRIMARY KEY AUTOINCREMENT, account TEXT NOT NULL, amount INTEGER NOT NULL);
CREATE TABLE idempotency_keys(
    key          TEXT PRIMARY KEY,           -- unique => exactly one winner
    request_hash TEXT NOT NULL,
    response     TEXT NOT NULL,
    created_at   REAL NOT NULL
);
"""


def new_db():
    path = os.path.join(tempfile.mkdtemp(), "demo.db")
    conn = sqlite3.connect(path)
    conn.executescript(SCHEMA)
    conn.execute("INSERT INTO accounts VALUES ('alice', 1000)")
    conn.commit()
    conn.close()
    return path


def charge(db, key, account, amount):
    """Server-side handler. Returns (http_status, body)."""
    req_hash = hashlib.sha256(json.dumps([account, amount]).encode()).hexdigest()
    conn = sqlite3.connect(db, isolation_level=None, timeout=10)
    try:
        conn.execute("BEGIN IMMEDIATE")                 # serialise writers (like a row lock)
        if key is not None:
            row = conn.execute(
                "SELECT request_hash, response FROM idempotency_keys WHERE key=?", (key,)
            ).fetchone()
            if row:
                conn.execute("ROLLBACK")
                if row[0] != req_hash:
                    return 422, {"error": "idempotency key reused with different request"}
                return 200, {**json.loads(row[1]), "replayed": True}
        bal = conn.execute("SELECT balance FROM accounts WHERE id=?", (account,)).fetchone()[0]
        if bal < amount:
            conn.execute("ROLLBACK")
            return 402, {"error": "insufficient funds"}
        conn.execute("UPDATE accounts SET balance = balance - ? WHERE id=?", (amount, account))
        cur = conn.execute("INSERT INTO payments(account, amount) VALUES (?, ?)", (account, amount))
        resp = {"payment_id": cur.lastrowid, "new_balance": bal - amount}
        if key is not None:
            conn.execute(
                "INSERT INTO idempotency_keys VALUES (?, ?, ?, ?)",
                (key, req_hash, json.dumps(resp), time.time()),
            )
        conn.execute("COMMIT")                           # business write + key + response: ATOMIC
        return 200, resp
    except Exception:
        conn.execute("ROLLBACK")
        raise
    finally:
        conn.close()


class LostResponse(Exception):
    pass


def flaky_network(handler, lose_first_n):
    """Wraps a handler: it executes, but the first N responses never reach the client."""
    state = {"calls": 0}

    def call(*args):
        state["calls"] += 1
        result = handler(*args)
        if state["calls"] <= lose_first_n:
            raise LostResponse("timeout waiting for response")
        return result

    return call


def client_with_retry(call, *args, max_attempts=5, base=0.02, cap=0.2):
    for attempt in range(1, max_attempts + 1):
        try:
            return call(*args)
        except LostResponse:
            time.sleep(random.uniform(0, min(cap, base * 2 ** attempt)))   # full jitter
    raise RuntimeError("gave up")


def summary(db):
    conn = sqlite3.connect(db)
    bal = conn.execute("SELECT balance FROM accounts WHERE id='alice'").fetchone()[0]
    n = conn.execute("SELECT COUNT(*) FROM payments").fetchone()[0]
    conn.close()
    return f"balance={bal} payments={n}"


if __name__ == "__main__":
    # A) No idempotency key: response lost, client retries => DOUBLE CHARGE
    db = new_db()
    call = flaky_network(lambda *a: charge(db, None, "alice", 100), lose_first_n=1)
    print("A) no key  :", client_with_retry(call), "->", summary(db))

    # B) Same scenario WITH key: retry is recognised => single charge, response replayed
    db = new_db()
    call = flaky_network(lambda *a: charge(db, "key-123", "alice", 100), lose_first_n=1)
    print("B) with key:", client_with_retry(call), "->", summary(db))

    # C) 8 concurrent duplicates of the same request (e.g. double-click + LB retry)
    db = new_db()
    results = []
    threads = [threading.Thread(target=lambda: results.append(charge(db, "key-xyz", "alice", 100)))
               for _ in range(8)]
    for t in threads:
        t.start()
    for t in threads:
        t.join()
    replays = sum(1 for _, body in results if body.get("replayed"))
    print(f"C) 8 concurrent: replays={replays} -> {summary(db)}")

    # D) Same key, different body => rejected
    print("D) key reuse:", charge(db, "key-xyz", "alice", 999))
```

Expected: A → balance 800, 2 payments (bug). B → balance 900, 1 payment, `replayed: True`. C → exactly one real charge, 7 replays. D → `422`.

### 6.2 Runnable: idempotent consumer (inbox table) under duplicate and out-of-order redelivery

```python
import sqlite3

conn = sqlite3.connect(":memory:")
conn.executescript("""
CREATE TABLE processed_messages(message_id TEXT PRIMARY KEY);
CREATE TABLE wallet(user TEXT PRIMARY KEY, balance INTEGER NOT NULL);
INSERT INTO wallet VALUES ('bob', 0);
""")


def handle(msg):
    """Apply 'credit' exactly once per message_id, atomically with the dedupe insert."""
    with conn:                                    # one transaction
        cur = conn.execute(
            "INSERT OR IGNORE INTO processed_messages(message_id) VALUES (?)", (msg["id"],)
        )
        if cur.rowcount == 0:
            return "duplicate-skipped"
        conn.execute("UPDATE wallet SET balance = balance + ? WHERE user = ?",
                     (msg["amount"], msg["user"]))
        return "applied"


if __name__ == "__main__":
    deliveries = [
        {"id": "m1", "user": "bob", "amount": 50},
        {"id": "m2", "user": "bob", "amount": 20},
        {"id": "m1", "user": "bob", "amount": 50},   # redelivery (consumer crashed before ack)
        {"id": "m3", "user": "bob", "amount": 5},
        {"id": "m2", "user": "bob", "amount": 20},   # redelivery
    ]
    for m in deliveries:
        print(m["id"], "->", handle(m))
    print("final balance:", conn.execute("SELECT balance FROM wallet").fetchone()[0], "(expected 75)")
```

### 6.3 SQL patterns (PostgreSQL)

```sql
-- (1) Idempotency key table with in-flight state
CREATE TABLE idempotency_keys (
  tenant_id     BIGINT       NOT NULL,
  key           TEXT         NOT NULL,
  request_hash  BYTEA        NOT NULL,
  status        TEXT         NOT NULL DEFAULT 'IN_PROGRESS',   -- IN_PROGRESS | COMPLETED
  response_code INT,
  response_body JSONB,
  locked_until  TIMESTAMPTZ,
  created_at    TIMESTAMPTZ  NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, key)
);

-- (2) Claim the key: exactly one concurrent caller gets a row back
INSERT INTO idempotency_keys (tenant_id, key, request_hash, locked_until)
VALUES ($1, $2, $3, now() + interval '30 seconds')
ON CONFLICT (tenant_id, key) DO NOTHING
RETURNING 1;
-- 1 row  => we own it: run business logic, then UPDATE ... SET status='COMPLETED', response_* = ...
-- 0 rows => SELECT the existing row: COMPLETED -> replay; IN_PROGRESS -> 409; hash mismatch -> 422

-- (3) Natural idempotency: upsert by deterministic natural key
INSERT INTO subscriptions (user_id, plan, started_at)
VALUES ($1, $2, now())
ON CONFLICT (user_id) DO UPDATE SET plan = EXCLUDED.plan;

-- (4) Ledger instead of mutable balance: unique txn id makes credit idempotent
CREATE TABLE ledger (txn_id UUID PRIMARY KEY, account_id BIGINT, delta BIGINT NOT NULL, created_at TIMESTAMPTZ DEFAULT now());
INSERT INTO ledger (txn_id, account_id, delta) VALUES ($1, $2, $3) ON CONFLICT (txn_id) DO NOTHING;

-- (5) State-machine guard: second execution matches 0 rows
UPDATE orders SET status = 'SHIPPED' WHERE id = $1 AND status = 'PAID';

-- (6) Cleanup (schedule-driven background job)
DELETE FROM idempotency_keys WHERE created_at < now() - interval '48 hours';
```

### 6.4 Redis variant (fast dedupe in front of the DB)

```text
SET dedupe:{key} IN_PROGRESS NX EX 60     -> OK  : first caller, proceed
                                          -> nil : duplicate; GET dedupe:{key} to decide replay / 409
...after success...
SET dedupe:{key} <response-json> EX 86400
```
Redis `SET NX` is a good *fast path*, but treat the **database unique constraint as the source of truth** — Redis can lose keys on failover or eviction.

### 6.5 Sizing the dedupe store

- 2,000 writes/s × 86,400 s × 2 days retention ≈ 345 M keys; at ~150 bytes/row ≈ **52 GB** → partition by day (`DROP PARTITION` instead of `DELETE`), or use Redis/DynamoDB with TTL. Shard by key hash.
- Message-ID dedupe window should exceed **max broker retention for redelivery + consumer downtime** (e.g. Kafka consumer offset reset can replay days).

## 7. Trade-offs & decision guide

| Approach | Pros | Cons | Use when |
|---|---|---|---|
| **Natural idempotency** (upsert, set, state guard) | No extra storage, simplest | Not always possible (increments, sends) | Always try first |
| **Idempotency-key table (SQL, same DB tx)** | Strong, atomic with business write | Extra writes, TTL cleanup, hot index | Payment/order APIs on one DB |
| **Redis `SET NX` dedupe** | Very fast, TTL native | Not durable → can double-process after loss; use as accelerator | High QPS, tolerable rare dup, or in front of DB |
| **Provider-side idempotency** (Stripe, SQS FIFO dedupe id) | Zero code for the hop | Limited window (SQS 5 min), vendor-specific | Pass-through side effects |
| **Versioning / optimistic concurrency** | Prevents lost update & duplicates of stale writes | Callers handle conflicts | Editing resources |
| **Deterministic IDs (hash of content/business key)** | Stateless dedupe | Needs stable identity | Events, files (content-addressed) |
| **Transactional inbox + outbox** | End-to-end effectively-once with a DB | More tables/relay processes | Event-driven microservices |

**Where to place the check:** as close to the side effect as possible, in the same transaction. Gateway-level dedupe is an optimisation, not a guarantee.

## 8. Common pitfalls & anti-patterns

- ❌ **Check-then-act without a unique constraint** (`SELECT` key → not found → process) — two concurrent duplicates both pass. Use `INSERT … ON CONFLICT` / unique index.
- ❌ **Dedupe record and business write in different transactions/stores** → crash window.
- ❌ **Server-generated keys** — the client can't reuse them on retry. Keys come from the client (or deterministic business identity).
- ❌ **Key per HTTP attempt** (new UUID on each retry) — defeats the purpose.
- ❌ **Ignoring the request hash** — same key with different payload silently returns the old response.
- ❌ **TTL shorter than retry horizon** (or SQS 5-min dedupe window assumed longer).
- ❌ **Caching 5xx/timeouts as final**, permanently failing a retriable operation.
- ❌ **Idempotent API but non-idempotent downstream** (email/SMS, third-party) — pass keys through or accept and document at-least-once.
- ❌ Treating `PATCH`/`POST` as idempotent because "it usually is".
- ❌ **Global key namespace** → cross-tenant collisions and information leaks.
- ❌ Using timestamps as dedupe keys (clock skew, collisions).

## 9. Interview question bank

| # | Question | Level | Where it shows up | What a strong answer covers |
|---|---|---|---|---|
| 1 | What is idempotency? Give examples. | Beginner | Any API question | `f(f(x)) = f(x)`; GET/PUT/DELETE vs POST; `SET` vs `+=` |
| 2 | Why do we need idempotency in distributed systems? | Beginner | Reliability | Lost responses, retries, redelivery, at-least-once |
| 3 | Is `DELETE` idempotent if second call returns 404? | Beginner | HTTP trivia | State vs response; yes |
| 4 | How do you prevent double charging on a retried payment request? | Intermediate | Payments | Idempotency key, unique constraint, stored response, same tx, pass to PSP |
| 5 | Exactly-once delivery — possible? | Intermediate | Queues/Kafka | No; at-least-once + dedupe; Kafka EOS scope |
| 6 | Design the idempotency-key storage | Intermediate | API design | Schema, scope, request hash, TTL, states, cleanup, sharding |
| 7 | Two identical requests arrive simultaneously. What happens? | Advanced | Concurrency | Unique insert as arbiter, in-progress state, 409 or wait, no check-then-act |
| 8 | Same idempotency key, different body? | Intermediate | Edge cases | 422/409; request fingerprint |
| 9 | How would you make a queue consumer idempotent? | Intermediate | Event-driven | Inbox table in same tx, natural keys, upserts, versions |
| 10 | The external payment gateway call succeeded but we crashed before saving. Now what? | Advanced | Sagas | IN_PROGRESS record, same key to PSP, recovery job, query provider |
| 11 | How long do you keep keys? | Intermediate | Ops | ≥ retry/redelivery horizon, cost maths, partition drop |
| 12 | How do you make `balance -= x` idempotent? | Intermediate | Wallets | Ledger with unique txn id; or version/CAS |
| 13 | Where would you generate the key — client or server? | Intermediate | API | Client; per intent; stable across retries; deterministic alternatives |
| 14 | Idempotency vs deduplication vs optimistic locking? | Advanced | Senior | Related but distinct goals: repeat-safety, drop-duplicates, conflict detection |
| 15 | How do Kafka's idempotent producer & transactions work? | Advanced | Streaming | PID + sequence; transactional.id; `read_committed`; boundary of guarantee |
| 16 | Webhook receiver gets the same event 3 times. | Beginner | Integrations | Event ID dedupe, verify signature, ack fast, process async |
| 17 | How do you test idempotency? | Intermediate | Quality | Replay-every-request tests, chaos (drop responses), concurrent duplicates, property tests |

## 10. Worked answers

### Q: Design idempotent `POST /payments` so mobile retries never double charge.

**Model answer.**
1. **Contract:** client generates a UUID per *payment intent* (when the user taps Pay) and sends `Idempotency-Key`. It persists the key locally so an app restart reuses it.
2. **Storage:** `idempotency_keys(tenant, key, request_hash, status, response_code, response_body, locked_until, created_at)` with PK `(tenant, key)`; `payments` has its own `UNIQUE(tenant, idempotency_key)` as a second guard.
3. **Algorithm:** `INSERT … ON CONFLICT DO NOTHING RETURNING` is the arbiter.
   - *Won* → mark IN_PROGRESS, call PSP **with a derived key** (same K, so PSP dedupes), write payment + COMPLETED + response in a DB transaction.
   - *Lost + COMPLETED + same hash* → replay stored status/body.
   - *Lost + IN_PROGRESS* → 409 with `Retry-After` (or wait briefly).
   - *Lost + hash differs* → 422.
4. **Crash recovery:** a sweeper finds IN_PROGRESS rows past `locked_until`, asks the PSP for the status of that key (or re-submits with the same key — PSP guarantees at-most-one), then completes the row.
5. **Retention:** 24–72 h (client retry horizon + margin); partitioned by day; replay gives *stable* answers during this window.
6. **Failure classes:** cache deterministic failures (card declined) so the retry gets the same result; don't cache 5xx/timeouts.
7. **Observability:** metric for `idempotent_replays_total` (healthy signal), conflicts, stuck IN_PROGRESS count.

**Follow-ups.** *"Why not just check if a payment with the same amount/user exists?"* — Legitimate repeated purchases look identical; the key captures *intent*. *"What if the DB is sharded?"* — Shard by `(tenant, key)` or by the account, keeping key + business write in the same shard so the transaction stays local. *"What if the client loses the key?"* — Then it's a new intent; mitigate with UX (disable button, show pending state, server-side detection of rapid duplicates as a soft warning).

### Q: Your consumer reads from Kafka/SQS and updates a wallet. How do you get effectively-once results?

**Model answer.**
- **Accept at-least-once delivery:** commit offsets / ack *after* the DB commit. Duplicates can come from rebalances, crashes, visibility timeouts, producer retries.
- **Each event has a stable `event_id`** assigned at creation (UUID or `(aggregate_id, sequence)`), propagated end-to-end.
- **Inbox table in the same DB transaction as the wallet update:** `INSERT INTO processed(event_id) ON CONFLICT DO NOTHING`; if 0 rows, skip. Alternatively model the wallet as an append-only **ledger** keyed by `event_id` so the dedupe *is* the business write.
- **Ordering:** key by `account_id` so a given account's events are processed in order; use per-aggregate **version** to drop stale/out-of-order events (`WHERE version = $expected`).
- **Offsets in the DB (Kafka alt):** store `(topic, partition, offset)` with the result in the same transaction and seek to it on startup → exactly-once effect without a dedupe table.
- **Cleanup:** TTL ≥ retention of the topic (can replay) — otherwise a replay after dedupe expiry double-applies.
- **Poison messages:** malformed → DLQ rather than blocking the partition.

**Follow-ups.** *"Why not Kafka transactions?"* — EOS covers Kafka→Kafka; your DB write is outside it. *"Redis for dedupe?"* — Fast but non-durable; fine as a first filter, DB constraint as truth.

### Q: How would you make "send welcome email" effectively-once?

**Model answer.** You can't make an SMTP/API send truly transactional with your DB. Use the **outbox + provider dedupe** approach: in the signup transaction, insert an `email_outbox(dedupe_key = 'welcome:'||user_id)` row with a `UNIQUE` constraint; a worker claims rows and sends via the provider with `dedupe_key` as the provider's idempotency token (SES/SendGrid/Postmark support message IDs/custom args — if not, record "sent" **before** sending for at-most-once, or **after** for at-least-once, and pick based on cost of a duplicate vs a miss). For a welcome email a rare duplicate is acceptable, so: send, then mark SENT; a crash re-sends. For OTP/billing receipts decide explicitly and document. This shows you map the guarantee to **business impact** rather than over-engineering.

## 11. Interviewer's perspective

- **Probing:** can you move from the slogan "make it idempotent" to a concrete, race-free mechanism, and do you understand where guarantees end?
- 🟢 **Green flags:** brings it up unprompted; client-generated key; unique constraint as arbiter; same-transaction dedupe; request hash; stored response replay; TTL reasoning; passes key downstream; says "exactly-once = at-least-once + idempotent"; mentions recovery for crash between external call and commit.
- 🔴 **Red flags:** "use a timestamp"; check-then-insert race; relying on Redis only; server-generated key; believes broker offers true exactly-once end-to-end; ignores in-flight duplicates.
- **Follow-up chain:** *Retry duplicates?* → *Concurrent identical requests?* → *Where's the key stored and for how long?* → *Gateway call succeeded but DB commit failed?* → *Consumer duplicates?* → *How do you test it?*

## 12. Cheat sheet

- **Idempotent = repeat-safe.** Retries are mandatory; so idempotency is mandatory.
- **Exactly-once effect = at-least-once delivery + dedupe/idempotent handler.**
- **Client generates the key per intent**; reuse across retries; scope it.
- **Unique constraint is the arbiter** — never check-then-act.
- Store **request hash + response**; replay on duplicate; 422 on mismatch; 409 while in progress.
- **Dedupe write and business write in one transaction**; ack after commit.
- Prefer **natural idempotency**: upsert, ledger with txn id, state-guarded updates.
- Pass the key to **every downstream side effect**; sweep stuck IN_PROGRESS.
- TTL ≥ retry/redelivery horizon.

## 13. Further reading

- [Stripe API — Idempotent requests](https://docs.stripe.com/api/idempotent_requests) and the blog [Designing robust and predictable APIs with idempotency](https://stripe.com/blog/idempotency)
- [Amazon Builders' Library — Making retries safe with idempotent APIs](https://aws.amazon.com/builders-library/making-retries-safe-with-idempotent-APIs/)
- [Brave New Geek — You Cannot Have Exactly-Once Delivery](https://bravenewgeek.com/you-cannot-have-exactly-once-delivery/)
- [Confluent — Exactly-once Semantics in Apache Kafka](https://www.confluent.io/blog/exactly-once-semantics-are-possible-heres-how-apache-kafka-does-it/)
- [RFC 9110 §9.2.2 — Idempotent Methods](https://www.rfc-editor.org/rfc/rfc9110.html#name-idempotent-methods)
- [Microservices.io — Idempotent Consumer pattern](https://microservices.io/patterns/communication-style/idempotent-consumer.html) and [Transactional outbox](https://microservices.io/patterns/data/transactional-outbox.html)
- Related: [Message Queues](01-message-queues.md) · [Kafka](05-kafka-and-event-streaming.md) · [Payment system](../13-case-studies/20-payment-system.md) · [CDC & outbox](../12-distributed-systems-advanced/06-gossip-quorum-crdt-and-cdc.md)
