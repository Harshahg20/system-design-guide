# Design a Ticket Booking System (BookMyShow / Ticketmaster)

> **Difficulty:** Hard · **Frequently reported at:** Amazon, Uber, Flipkart, Swiggy, Microsoft, Atlassian, Ticketmaster (very common in India-based and Hello Interview / ByteByteGo lists) · **Time budget:** 45 min
> **Roadmap topics exercised:** [Transactions & isolation](../05-databases/07-transactions-and-isolation.md), [Caching](../06-caching/04-redis-and-distributed-caching.md), [Distributed locking](../12-distributed-systems-advanced/05-distributed-locking-and-id-generation.md), [Message queues](../07-asynchronism/01-message-queues.md), [Rate limiting / back pressure](../07-asynchronism/03-back-pressure.md), [Sagas](../12-distributed-systems-advanced/02-distributed-transactions-saga-2pc.md)
> **LLD sibling:** [Movie ticket booking (LLD)](../../LLD/06-lld-problems/26-movie-ticket-booking.md)

## 1. Problem statement & clarifying questions

Design a platform where users **browse events/movies**, **pick seats**, **pay**, and receive tickets — with **no seat sold twice**, even during flash sales (a Taylor Swift on-sale or a blockbuster opening).

**Ask:**
- *Domain:* movies (many theatres, many shows/day), concerts/sports (few huge events), or both? (assume both; seat-level inventory)
- *Seat model:* reserved seating (pick seat) or general admission (count only)? (reserved is the hard one)
- *Hold semantics:* how long can a user hold seats while paying? (assume 5–10 min)
- *Scale:* browsing DAU, bookings/day, **peak concurrent buyers for a single hot event**?
- *Payment:* integrated via PSP — see [payment system](./20-payment-system.md).
- *Consistency:* **never double-book**; browse can be stale by seconds.
- *Fairness:* queue for flash sales?
- *Extras (out of scope):* dynamic pricing, resale marketplace, recommendation, seat-map editor.

## 2. Requirements

**Functional**
1. Search/browse cities → theatres/venues → shows/events (filter by date, genre, language).
2. View seat map with live availability for a show.
3. Select seats → **hold** them for N minutes.
4. Pay → confirm booking → ticket (QR/e-ticket) + notification.
5. Hold expiry/release, cancellation/refund policy, booking history.

**Non-functional**
| Property | Target |
|---|---|
| Correctness | **Zero double-booking**; a paid booking is never lost |
| Availability | Browse 99.99%; booking 99.9% (prefer correctness: if unsure, fail the hold) |
| Latency | Seat map < 200 ms; hold < 300 ms |
| Scale | Browse: 50k+ rps; hot event: **1M users → 50k seats** in minutes; contention on a tiny set of rows |
| Consistency | Strong for seat state transitions; eventual for catalogue/search/availability counts |
| Fairness / abuse | Bots and scalpers throttled; waiting room |

## 3. Capacity estimation

```
Normal day (BookMyShow-class)
  DAU                        = 10M ; avg browse page views = 20 → 200M page views/day → 2.3k rps avg, peak ×10 = 23k rps
  Bookings/day               = 1.5M tickets-orders (~2.5 seats each ≈ 3.75M seats/day)
  Booking rps avg            = 1.5M / 86,400 ≈ 17/s ; peak (evening, ×20) ≈ 350/s

Catalogue sizing
  Theatres 10k × avg 4 screens × 5 shows/day = 200k shows/day ; keep 14 days open = 2.8M show rows
  Seats per show ≈ 200 (cinema) → 2.8M × 200 = 560M show_seat rows ≈ 560M × 40 B = 22 GB  (fits 1 DB; shard for throughput)
  Seat-state in Redis: 1 bit/seat as bitmap = 70 MB total (!!) or hash per show

Flash sale (hot event)
  Seats                      = 60,000 (stadium)
  Users in queue             = 2M (waiting room), concurrent attempts to open seat map = 500k in first 60 s
  Seat-map reads             = 500k users × 1 poll/3 s ≈ 170k rps → must come from CDN/cache, not DB
  Hold attempts              = 60k seats × ~15 attempts each = ~1M hold attempts in first minutes ≈ 5–10k writes/s on 60k rows (hot rows!)
  Successful bookings        = 60k seats / 2.5 per order = 24k orders in ~10–20 min ≈ 20–40 orders/s → payments easily handled
```
The normal-day system is small; **the design question is contention and fairness on a tiny hot dataset**, so concentrate on seat holds, waiting room, and read offloading.

## 4. API design

```http
GET  /v1/cities/{c}/shows?movieId=..&date=2026-12-05                    → shows by theatre (cacheable, CDN)
GET  /v1/shows/{showId}/seats                                           → { "seatMapVersion": 812, "seats":[{"id":"A12","status":"AVAILABLE|HELD|SOLD","price":250}] }
                                                                          (served from cache; status may be seconds stale)
POST /v1/shows/{showId}/holds
     Idempotency-Key: <uuid>
     { "seatIds":["A12","A13"], "sessionToken":"..." }
→ 201 { "holdId":"h_77", "expiresAt":"2026-12-05T18:10:00Z", "total": 500 }
→ 409 { "error":"SEAT_UNAVAILABLE", "unavailable":["A13"] }             # all-or-nothing
DELETE /v1/holds/{holdId}                                               → release
POST /v1/bookings          { "holdId":"h_77", "paymentMethod":"...", "idemKey":"..." }   → 202 { bookingId, status:"PENDING_PAYMENT" }
GET  /v1/bookings/{id}                                                  → { status: CONFIRMED|FAILED|EXPIRED, ticket: {qr,...} }
POST /v1/webhooks/psp                                                   → payment result callback (signature verified)
# Waiting room
POST /v1/events/{eventId}/queue/join  → { position, ticketToken (signed, short-lived) }
GET  /v1/events/{eventId}/queue/status → { position, etaSec, admitted:false }
```
Hold and booking APIs are **idempotent** (client retries on timeouts must not create two holds or two charges). `holdId` is the unit linking seat reservation → payment → confirmation.

## 5. Data model

| Data | Store | Reason |
|---|---|---|
| Catalogue (movies, venues, shows) | SQL + Elasticsearch (search) + CDN cache | Read-heavy, rarely changes |
| **Seat inventory (`show_seat`)** | **SQL (Postgres/MySQL), strongly consistent**, shard by `show_id` | ACID row-level state transitions; authoritative |
| Hold TTL fast path | Redis (optional accelerator) | Fast, auto-expiring, absorbs thundering contention |
| Bookings/orders/payments | SQL (shard by `user_id` or `booking_id`) | Transactions & audit |
| Queue positions (waiting room) | Redis sorted set / dedicated service | High write, ephemeral |
| Tickets/QR | Object store + DB ref | Immutable |

```sql
show(show_id BIGINT PK, movie_id, venue_id, screen_id, starts_at TIMESTAMP, status);
-- partition/shard key: show_id (all seats of a show live together -> multi-seat holds are single-shard transactions)

show_seat(
  show_id   BIGINT,
  seat_id   VARCHAR,                 -- "A12"
  status    ENUM('AVAILABLE','HELD','SOLD'),
  hold_id   VARCHAR NULL,
  hold_expires_at TIMESTAMP NULL,
  booking_id BIGINT NULL,
  price_cents INT,
  version   INT NOT NULL DEFAULT 0,  -- optimistic locking
  PRIMARY KEY (show_id, seat_id)
);
CREATE INDEX ix_hold_exp ON show_seat(hold_expires_at) WHERE status='HELD';   -- sweeper

holds(hold_id VARCHAR PK, user_id, show_id, seat_ids JSON, expires_at, status ENUM('ACTIVE','CONFIRMED','RELEASED','EXPIRED'));

booking(booking_id BIGINT PK, user_id, show_id, hold_id UNIQUE, status ENUM('PENDING_PAYMENT','CONFIRMED','FAILED','CANCELLED','REFUNDED'),
        amount_cents, payment_id, created_at);                       -- UNIQUE(hold_id) => 1 booking per hold
payment_attempt(payment_id, booking_id, psp_ref, idem_key UNIQUE, status, ...);
```
Why shard by `show_id`: a user's multi-seat selection is one show → one shard → one local ACID transaction (no 2PC). Hot event = one hot shard → mitigate with queue/admission control, not with more sharding of the same show.

## 6. High-level architecture

```mermaid
flowchart LR
  U[Users] --> CDN[CDN: static + seat-map snapshots]
  U --> WR[Waiting Room / Virtual Queue]
  WR -->|admission token| GW[API Gateway: auth, rate limit, bot defence]
  GW --> CAT[Catalogue Service] --> CC[(Cache)] --> CDB[(Catalogue DB)]
  CAT --> ES[(Elasticsearch)]
  GW --> SS[Seat Service]
  SS --> R[(Redis: seat locks + availability cache)]
  SS --> SDB[(Inventory DB sharded by show_id)]
  GW --> BS[Booking Service - saga orchestrator]
  BS --> SDB
  BS --> PAY[Payment Service] --> PSP[PSP / UPI / cards]
  PSP -->|webhook| PAY
  BS --> K[[Kafka: booking-events]]
  K --> NOTIF[Notification: email/SMS/push]
  K --> TKT[Ticket generator]
  K --> SEARCHIDX[Availability projector -> cache/CDN]
  SW[Hold-expiry sweeper] --> SDB
```

**Booking flow (happy path)**
1. User passes waiting room (if event is hot) → gets admission token.
2. `GET seats` (cached snapshot) → user selects seats.
3. `POST holds` → Seat Service runs **atomic conditional update** on `show_seat` rows (`AVAILABLE → HELD`, set `hold_expires_at = now()+8m`) in one transaction; all-or-nothing.
4. `POST bookings` → Booking Service creates `PENDING_PAYMENT`, calls Payment Service with idempotency key; user redirected/3DS/UPI.
5. PSP webhook success → Booking Service in one txn: verify hold still `ACTIVE` and seats still `HELD` by this hold → set `SOLD`, `booking=CONFIRMED`.
6. Event → ticket generation + notification; availability projected to cache/CDN.
7. Failure/expiry → sweeper/saga releases seats (`HELD → AVAILABLE`).

## 7. Deep dives

### 7.1 Seat holds with TTL

Requirement: seats are reserved while user pays (5–10 min) but must **return to inventory automatically** if abandoned.

**Options**
1. **DB row with `hold_expires_at`** (authoritative): a seat is "effectively available" if `status='AVAILABLE' OR (status='HELD' AND hold_expires_at < now())`. Acquire query includes that predicate, so *no sweeper is required for correctness* (lazy expiry). A background sweeper only cleans up and publishes availability changes.
2. **Redis `SET seat:{show}:{seat} holdId NX PX 480000`**: auto-expiring lock, ultra-fast; but Redis is not the source of truth (failover can lose the lock) → treat as an *accelerator/pre-check*, and still verify in the DB at confirm time.
3. **Delayed queue / timing wheel** to emit "hold expired" events (Kafka delay topic / SQS delay / Redis keyspace notification) → release seats and notify user ("your hold expired"). See [job scheduler](./24-distributed-job-scheduler.md).

**Recommended hybrid:** DB is truth with lazy expiry predicate; Redis for fast reject of already-held seats (cache of held set); delayed events for UX and cleanup.

**Extending a hold:** allowed once at payment redirect (set `expires_at += 2 min`) to avoid stranding a user mid-payment. At **confirm time**, the webhook might arrive *after* expiry: policy = if seats are still HELD by the same hold (not reassigned) → confirm; else → auto-refund (saga compensation). Never confirm a booking for seats now sold to someone else.

### 7.2 Preventing double-booking (the core correctness problem)

Three families, compared:

| Approach | How | Pros | Cons |
|---|---|---|---|
| **Pessimistic row lock** | `BEGIN; SELECT ... FROM show_seat WHERE show_id=? AND seat_id IN (...) FOR UPDATE; check status; UPDATE ...; COMMIT;` | Simple, obviously correct; no retries | Lock contention on hot rows → queueing, lock timeouts; deadlocks if seat order differs → **sort seat IDs** before locking |
| **Optimistic concurrency** | `UPDATE show_seat SET status='HELD', hold_id=?, version=version+1 WHERE show_id=? AND seat_id=? AND (status='AVAILABLE' OR hold_expires_at<now()) ` → check `rows_affected == n_seats` else rollback | No long locks; scales; the `WHERE` is a compare-and-set | Losers retry/fail (fine: they should pick other seats); thrash under extreme contention |
| **Distributed lock in Redis** (per seat) | `SET NX PX`; then DB write | Fast reject, offloads DB | Lock ≠ truth; GC pause / expiry / failover can allow two holders (see Redlock debate, [fencing](../12-distributed-systems-advanced/05-distributed-locking-and-id-generation.md)) → still need DB uniqueness/CAS |
| **Unique constraint trick** | Table `seat_booking(show_id, seat_id) PRIMARY KEY` — insert on hold/confirm; duplicate key = taken | Database enforces invariant even if app buggy | Release requires delete; needs expiry handling |

**Answer to give:** *"The invariant is enforced in the database with an atomic conditional update (compare-and-set on status + TTL predicate) inside one transaction per hold, all seats or none. Redis can sit in front to shed load, but the DB (or a fenced token written to it) is the arbiter."*

```sql
-- all-or-nothing hold of 2 seats (Postgres). Seat ids sorted to avoid deadlocks.
BEGIN;
UPDATE show_seat
   SET status='HELD', hold_id=:h, hold_expires_at=now()+interval '8 minutes', version=version+1
 WHERE show_id=:s AND seat_id IN (:a, :b)
   AND (status='AVAILABLE' OR (status='HELD' AND hold_expires_at < now()));
-- application checks affected rows == 2, else ROLLBACK and return 409
COMMIT;

-- confirm after payment success
UPDATE show_seat SET status='SOLD', booking_id=:bk, hold_expires_at=NULL
 WHERE show_id=:s AND hold_id=:h AND status='HELD';       -- must affect n rows, else refund
```
Isolation: `READ COMMITTED` suffices with the conditional `UPDATE` (the update re-evaluates the predicate on the latest row version after waiting for the lock). With `SELECT then UPDATE` you'd need `SERIALIZABLE`/`FOR UPDATE` — see [isolation levels](../05-databases/07-transactions-and-isolation.md). `SELECT … FOR UPDATE SKIP LOCKED` is useful for *"give me any 2 free adjacent-ish seats"* (best-available) — skip seats others are locking.

**General admission** (count-only inventory): `UPDATE inventory SET remaining = remaining - :n WHERE event_id=:e AND remaining >= :n` — a single-row atomic decrement; hot row at 10k/s → split into N counter shards (`remaining` across 16 buckets) or use Redis `DECRBY` with Lua + periodic reconciliation, accept slight over-fragmentation.

**Idempotency & ordering:** hold carries `Idempotency-Key`; duplicate requests return the same `holdId` (unique index on `(user_id, idem_key)`).

### 7.3 Flash sales: waiting room and read offloading

Problem: 2M users vs 60k seats. Without protection: DB melts, everyone sees errors, bots win.

- **Virtual waiting room** (Queue-it / Ticketmaster Verified Fan style): users joining before sale get a **random position** (lottery — fairer than first-come which rewards bots/fast pipes) or FIFO by arrival; stored in Redis ZSET; the system **admits users in batches** at a rate the backend can handle (e.g., 2,000 admissions/min, sized from seats ÷ expected hold success). Admission = **signed token** (JWT with event id, expiry) required by the Seat/Hold API — enforced at the gateway/edge.
- **Rate limiting & bot defence:** per-user/IP/device limits ([rate limiter](./03-rate-limiter.md)), CAPTCHA/proof-of-work at queue entry, one active session per account, verified-fan pre-registration, purchase limits per customer.
- **Read offload:** the seat map is the hottest read. Serve **versioned snapshot** (`seatMapVersion`) from CDN/Redis, updated by an event stream within ~1–2 s; clients poll or subscribe (SSE/WebSocket) for deltas. Staleness is OK because the *hold* is the real check; UX: on conflict, grey out seat and suggest alternatives.
- **Back pressure:** bounded queues in front of Seat Service; shed excess with `429 Retry-After` rather than let latency explode ([back pressure](../07-asynchronism/03-back-pressure.md)).
- **Hot shard:** a single event = one shard; vertical scale + keep transaction tiny (single conditional UPDATE, ~1 ms). 10k writes/s on 60k rows is within a well-tuned Postgres/MySQL node; or **in-memory seat state per event** in a single-writer actor with write-through log (event-level sharding, serialised → no locks), flushing to DB.
- **Pre-warm:** scale gateways/pods before on-sale; pre-render seat map snapshots; DNS/CDN warm.

### 7.4 Booking saga: seat hold ↔ payment ↔ confirmation

Distributed steps across Seat, Payment, Booking, Notification services; no cross-service ACID → **saga** ([2PC vs saga](../12-distributed-systems-advanced/02-distributed-transactions-saga-2pc.md)):

```mermaid
stateDiagram-v2
  [*] --> HELD: hold seats (TTL)
  HELD --> PENDING_PAYMENT: create booking + charge
  PENDING_PAYMENT --> CONFIRMED: payment success + seats still HELD -> SOLD
  PENDING_PAYMENT --> FAILED: payment failed
  PENDING_PAYMENT --> REFUND_REQUIRED: payment success but seats lost/expired
  HELD --> EXPIRED: TTL elapsed
  FAILED --> [*]: release seats
  EXPIRED --> [*]: release seats
  REFUND_REQUIRED --> REFUNDED: auto refund
  CONFIRMED --> CANCELLED: user cancel (policy)
  CANCELLED --> REFUNDED
```
- Orchestrator (Booking Service) persists state; each transition idempotent; payment via idempotency key; **webhook + polling reconciliation** handle lost callbacks.
- Compensations: release seats; refund; cancel ticket. Timeouts at each step; "unknown" payment outcomes are resolved by querying the PSP, **not** by guessing.
- Outbox pattern for events → Kafka ([CDC/outbox](../12-distributed-systems-advanced/06-gossip-quorum-crdt-and-cdc.md)) so "booking confirmed" ↔ DB commit is atomic.

## 8. Scaling, bottlenecks & failure modes

| Risk | What happens | Mitigation |
|---|---|---|
| Hot event DB shard | Lock queue, timeouts | Waiting room, tiny transactions, CAS update, in-memory single-writer per event |
| Seat-map polling storm | CDN/cache overload | Versioned snapshot, long TTL + push deltas, jitter |
| Redis failure/failover | Lost soft locks | DB is truth; Redis only accelerates; on loss, clients re-check via DB |
| PSP slow/down | Holds expire while paying | Extend hold at redirect; circuit breaker; alternative PSP; clear user messaging |
| Webhook lost / duplicated | Stuck PENDING / double-confirm | Idempotent handler + reconciliation job polling PSP for PENDING older than N min |
| Hold sweeper lag | Seats seem held after expiry | Lazy expiry predicate in queries → correctness independent of sweeper |
| Bots | Seats hoarded | Per-user hold cap, CAPTCHA, device fingerprint, short holds on hot events |
| Double refund / double charge | Money bugs | Idempotency keys everywhere, ledger ([payment system](./20-payment-system.md)) |
| Cross-region | Two regions sell same seat | Single "home region" owns each event's inventory (strong consistency), others route to it |
| Deadlocks | Multi-seat lock order | Always lock/update seats in sorted order |

**10×:** browse scales via CDN/cache; hot-event inventory is single-leader by design → scale by admission control and in-memory serialization; catalogue DB by replicas.

## 9. Trade-offs & alternatives

| Decision | A | B | Pick |
|---|---|---|---|
| Concurrency control | Pessimistic `FOR UPDATE` | Optimistic CAS conditional UPDATE | CAS UPDATE for holds (short, no retries needed beyond user reselect); `FOR UPDATE` for complex multi-step |
| Hold storage | Redis TTL | DB `hold_expires_at` | DB truth + Redis cache |
| Seat granularity | Row per seat | Bitmap per show | Row per seat (audit, price, metadata); bitmap for availability cache |
| Fairness | FIFO | Random lottery in waiting room | Lottery/verified-fan for mega events |
| Availability display | Strongly consistent | Cached eventual | Cached; hold is the real check |
| Consistency vs availability on partition | AP (sell anyway) | CP (refuse) | **CP** for seat inventory; browse AP |
| Sharding unit | By seat | By show/event | By show (single-shard txns) |

## 10. Follow-up questions (with answers)

1. **How do you guarantee no double booking without a global lock?** Atomic conditional update (CAS) on seat row inside a DB transaction; all seats in one show share a shard so a multi-seat hold is one local transaction.
2. **User holds seats and closes the browser — what happens?** TTL: lazy-expiry predicate makes the seats instantly re-bookable at `hold_expires_at`; sweeper/delayed event cleans up and refreshes availability.
3. **Payment succeeds after the hold expired?** If the seats are still held by that hold, confirm; otherwise automatic refund. Never override a newer holder.
4. **Why not lock in Redis only?** Redis locks are advisory with failure windows (expiry during GC pause, failover loses lock, clock issues); the DB constraint is the safety net; use fencing/versions at write time.
5. **How do you handle 2M users hitting on-sale?** Waiting room with admission tokens at a controlled rate, CDN-served seat map, rate limits, bot defences, pre-scaling.
6. **How would you implement "best available N adjacent seats"?** Query free seats in a row (or section), find contiguous run of length N (in-memory per show using bitmap or in SQL with window/gap-and-island), then attempt CAS hold; on conflict retry with next run. `SKIP LOCKED` avoids waiting on locked seats.
7. **How do you show live availability to many users cheaply?** Event-driven projection updating a cached versioned seat map (bitmap), served via CDN; push deltas via SSE; only the hold call hits the DB.
8. **How do you do cancellations and refunds?** Booking saga with cancel transition → release seats (`SOLD → AVAILABLE`) if policy allows → refund via PSP with idempotency key; ledger entry; notify.
9. **What isolation level do you need?** Read Committed + conditional UPDATE is enough for the CAS; Serializable/SELECT FOR UPDATE if you do read-then-write; avoid long transactions.
10. **How would you shard the database?** By `show_id`/event_id; keep all seats for a show on one shard; catalogue separate; bookings by `user_id` for history queries (denormalised copy via events).
11. **How do you prevent one user from hoarding seats?** Max seats per hold/user, max concurrent holds, shorter TTL on hot events, penalties after repeated abandonment, CAPTCHA.
12. **Multi-region active-active?** Not for seat inventory: assign each event a home region (single writer). Browse is multi-region via replicas/CDN. Failover promotes replica with brief unavailability, accepting that CP > AP for inventory.

## 11. Level calibration

| Level | Signals |
|---|---|
| **Mid** | Tables for shows/seats/bookings; uses DB transaction/lock to avoid double booking; mentions hold with expiry; caching of catalogue. |
| **Senior** | Compares pessimistic/optimistic/Redis locks with correctness reasoning; TTL holds with lazy expiry; idempotent holds & payments; saga with compensation and webhook reconciliation; read offload for seat map; shard by show; sorted lock order. |
| **Staff** | Designs the flash-sale system end-to-end: waiting room with admission tokens and fairness, in-memory single-writer-per-event option, fencing tokens, hot-shard economics with numbers, bot/abuse strategy, CP choice and home-region model, observability (hold-conversion funnel, oversell alarms), game-day/failure testing. |

## 12. Pitfalls / red flags

- ❌ `SELECT` availability then `UPDATE` without atomicity (classic race).
- ❌ Relying solely on Redis locks/TTL as source of truth.
- ❌ Holding DB locks across the payment step.
- ❌ Seats stuck forever because expiry depended on a cron that failed.
- ❌ Serving seat map from the primary DB under flash load.
- ❌ Confirming booking on client redirect instead of verified PSP webhook/query.
- ❌ No idempotency → duplicate holds/charges on retry.
- ⚠️ Designing "infinite scale" browse and ignoring the real hotspot (one event).

## 13. Roadmap concepts used (cross-links) & sources

**In this repo:** [Transactions & isolation](../05-databases/07-transactions-and-isolation.md) · [Redis](../06-caching/04-redis-and-distributed-caching.md) · [Distributed locking & fencing](../12-distributed-systems-advanced/05-distributed-locking-and-id-generation.md) · [Saga/2PC](../12-distributed-systems-advanced/02-distributed-transactions-saga-2pc.md) · [Idempotency](../07-asynchronism/04-idempotent-operations.md) · [Back pressure](../07-asynchronism/03-back-pressure.md) · [Message queues](../07-asynchronism/01-message-queues.md) · [Sharding](../05-databases/04-sharding-and-partitioning.md) · [Rate limiter](./03-rate-limiter.md) · [Payment system](./20-payment-system.md) · [Hotel booking](./29-hotel-booking-airbnb.md) · [Job scheduler](./24-distributed-job-scheduler.md) · [Notification system](./09-notification-system.md) · LLD: [Movie ticket booking](../../LLD/06-lld-problems/26-movie-ticket-booking.md)

**External sources**
- [PostgreSQL docs: explicit locking, `FOR UPDATE` / `SKIP LOCKED`](https://www.postgresql.org/docs/current/sql-select.html#SQL-FOR-UPDATE-SHARE)
- [Redis: Distributed locks with Redis](https://redis.io/docs/latest/develop/use/patterns/distributed-locks/) · [Kleppmann: How to do distributed locking](https://martin.kleppmann.com/2016/02/08/how-to-do-distributed-locking.html)
- [microservices.io: Saga pattern](https://microservices.io/patterns/data/saga.html)
- [ByteByteGo system-design-101](https://github.com/ByteByteGoHq/system-design-101) · [system-design-primer](https://github.com/donnemartin/system-design-primer)
