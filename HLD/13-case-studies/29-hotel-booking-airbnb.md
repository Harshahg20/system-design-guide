# Design a Hotel Booking System (Airbnb / Booking.com)

> **Difficulty:** Hard · **Frequently reported at / Likely at:** Airbnb, Booking.com, Expedia, Amazon, Uber; widely reported as "design Airbnb / hotel reservation system" (ByteByteGo Vol. 2, Hello Interview, Grokking) · **Time budget:** 45 min
> **Roadmap topics exercised:** [Transactions & isolation](../05-databases/07-transactions-and-isolation.md), [Sharding](../05-databases/04-sharding-and-partitioning.md), [Idempotent operations](../07-asynchronism/04-idempotent-operations.md), [Distributed transactions / saga](../12-distributed-systems-advanced/02-distributed-transactions-saga-2pc.md), [Caching](../06-caching/01-caching-fundamentals-and-layers.md), [Message queues](../07-asynchronism/01-message-queues.md), [Distributed locking](../12-distributed-systems-advanced/05-distributed-locking-and-id-generation.md)

---

## 1. Problem statement & clarifying questions

Design a platform where hosts/hotels list rooms or homes, guests search by destination and dates, view availability and price, and **book and pay** — with no double bookings.

| Area | Question | Assumption |
|---|---|---|
| Inventory model | Hotel chain (many identical rooms of a *type*) or Airbnb (unique listings)? | Support both: `room_type` with `quantity` (hotel) and quantity = 1 (unique listing). |
| Scale | Listings, bookings? | 5 M listings, 100 M MAU, 1 M bookings/day (≈ Booking.com-scale). |
| Search | Search by location, dates, guests, price, amenities, map viewport? | Yes — search is the dominant traffic. |
| Booking | Instant book vs host approval? | Instant book primary; approval flow as extension. |
| Payments | In scope? | Yes: authorize at booking, capture at check-in or immediately (policy), refunds. Detail in [payment system](./20-payment-system.md). |
| Overbooking | Allowed? | Hotels sometimes deliberately overbook 1–5 %; default: **no**, configurable. |
| Pricing | Dynamic pricing? | Per-night price stored in inventory calendar; pricing engine out of scope (mention). |
| Concurrency | Many guests trying the last room? | Yes — correctness there is the heart of the problem. |
| Time zones, currencies | Yes | Dates are property-local; store currency per listing. |
| Reviews, messaging | Out of scope | Mention only. |

## 2. Requirements

**Functional**
1. Hosts create/update listings, room types, photos, calendar availability and price rules.
2. Guests search with filters (location + date range + guests + price + amenities) and see accurate availability.
3. Guest views listing details with price breakdown.
4. Guest books: reserve inventory for each night in the range, pay, receive confirmation.
5. Cancel/modify with refund policies. Booking history for guest/host.

**Non-functional**
| Property | Target |
|---|---|
| Availability | Search 99.99 %; booking 99.95 % |
| Correctness | **No double booking** (strong consistency per room-night) |
| Latency | Search p95 < 500 ms; booking p95 < 2 s (incl. payment) |
| Scale | Search ≈ 100× bookings; read-heavy |
| Durability | Bookings and payments never lost |
| Consistency | Strong for inventory and booking; eventual for search index (can be seconds stale — but final check at booking) |

## 3. Capacity estimation

**Booking write path**
- 1 M bookings/day → 11.6 /s average; peak (holiday sales, 10×) ≈ **120 bookings/s**. Tiny! The hard part is correctness, not QPS.
- Each booking: avg 3 nights → rows updated in inventory = 3.

**Search read path**
- Conversion funnel: ~1–3 % of searches → bookings. So 1 M / 0.02 = **50 M searches/day** ≈ 580/s average; peak ×5 = **~3 000 searches/s**, each often followed by 5–10 detail views and pagination → total read QPS ~30 k/s.

**Inventory table size**
- 5 M listings × 365 days (forward-looking 1 year) = **1.8 B (listing, date) rows**; for hotels with room types (say 1 M room types, avg 20 rooms) store counts per type per date: still ~1.8 B rows. Row ≈ 60 B → **~110 GB** (+ indexes ×2) → ~300 GB. Fits one big DB… but shard for HA/throughput (e.g. 16 shards by listing_id).
- Daily roll-forward: 5 M new rows/day (generate one date per listing/day).

**Bookings table**
- 1 M/day × 365 = 365 M/yr × 1 KB = **365 GB/yr** (incl. payment refs, guest info). 5-year retention ≈ 2 TB — manageable.

**Search index**
- 5 M listings × 5 KB document = 25 GB — small. Availability bitmaps: 5 M × 365 bits = 228 MB (!). Entire availability in memory is trivial: 5 M × 365 / 8 B = **228 MB**.

**Media**
- 5 M listings × 20 photos × 500 KB = **50 TB** in object storage + CDN ([CDN](./32-content-delivery-network.md), [object storage](./33-object-storage-s3.md)).

**Bandwidth:** photo-heavy; 30 k reads/s × 300 KB/page ≈ 9 GB/s from CDN edge, mostly cache hits.

## 4. API design

```http
GET  /v1/search?location=Lisbon&checkin=2027-03-10&checkout=2027-03-14&guests=2
                &price_max=200&amenities=wifi,pool&bbox=38.6,-9.3,38.8,-9.0&page_token=...
-> { "results":[{ "listing_id":"l_88", "title":"..", "thumb":"cdn://..", "price_total":412.50,
                  "price_per_night":103.12, "currency":"EUR", "rating":4.8,"available":true }],
     "next_page_token":"...", "index_as_of":"2026-11-29T06:50:12Z" }

GET  /v1/listings/{id}?checkin=...&checkout=...&guests=2      # live price + live availability check
-> { ..., "quote": {"quote_id":"q_77","expires_at":"...","nights":[{"date":"2027-03-10","price":100},..],"taxes":..,"fees":..,"total":412.50} }

POST /v1/reservations                                         # create (idempotent!)
Headers: Idempotency-Key: 6f1e... ; Authorization: Bearer <jwt>
Body: { "quote_id":"q_77", "listing_id":"l_88", "room_type_id":"rt_2",
        "checkin":"2027-03-10","checkout":"2027-03-14","guests":2, "payment_method_id":"pm_x" }
-> 201 { "reservation_id":"r_9001","status":"PENDING_PAYMENT" | "CONFIRMED", "hold_expires_at":"..." }
-> 409 { "error":"NO_AVAILABILITY" }  |  402 payment failed  |  200 replay of same Idempotency-Key

POST /v1/reservations/{id}/confirm   # (optional two-step: after payment redirect/3DS)
POST /v1/reservations/{id}/cancel
GET  /v1/reservations/{id}   |  GET /v1/users/me/reservations?status=upcoming

PUT  /v1/hosts/listings/{id}/calendar   { "from":"..","to":"..","available":false,"price":120 }   # host side
```
- **Idempotency key** is mandatory on `POST /reservations` — mobile retries, double-clicks, and client timeouts after a *successful* server action are routine ([idempotent operations](../07-asynchronism/04-idempotent-operations.md)).
- **Pagination:** opaque cursor token (search ranking is dynamic — offset paging gives duplicates).
- **Quote ID** pins the displayed price so the guest pays what they saw (short TTL, e.g. 15 min).

## 5. Data model

**Storage choice:** inventory + reservations + payments need **ACID, constraints and transactions** → relational (PostgreSQL/MySQL), sharded by `listing_id` (or `hotel_id`). Search uses a separate **search index** (Elasticsearch/OpenSearch or custom geo index). Photos in object storage. Cache in Redis. See [SQL vs NoSQL](../05-databases/01-sql-vs-nosql.md).

```sql
listing(listing_id PK, host_id, title, description, geo POINT, city_id, type, max_guests,
        amenities JSONB, rating_avg, currency, cancellation_policy_id, status)

room_type(room_type_id PK, listing_id FK, name, capacity, total_quantity, base_price)

-- THE core table: one row per (room_type, date)
room_inventory(
  room_type_id   BIGINT,
  date           DATE,
  total_inventory INT NOT NULL,          -- physical units (1 for a unique listing)
  total_reserved  INT NOT NULL DEFAULT 0,
  price_cents     INT NOT NULL,
  version         INT NOT NULL DEFAULT 0,   -- for optimistic locking
  PRIMARY KEY (room_type_id, date),
  CHECK (total_reserved >= 0)      -- upper bound enforced in the conditional UPDATE (supports overbook factor)
)

reservation(
  reservation_id UUID PK, user_id, listing_id, room_type_id, checkin DATE, checkout DATE,
  nights INT, status ENUM('HELD','PENDING_PAYMENT','CONFIRMED','CANCELLED','EXPIRED','COMPLETED'),
  total_cents, currency, idempotency_key UNIQUE, hold_expires_at, created_at, payment_id
)
-- one row per night makes constraints and cancellations simple:
reservation_night(reservation_id, room_type_id, date, PRIMARY KEY(reservation_id, date))

payment(payment_id, reservation_id, provider_ref, amount_cents, status, ...)  -- see payment system
```

**Partition/shard key:** `listing_id` (or `hotel_id`/`room_type_id`) — the booking transaction touches only rows of **one listing**, so it never crosses shards (avoids 2PC). Reservations are co-located with the inventory they consume; a global secondary table `reservations_by_user` (denormalised, async) serves "my trips".

**Why per-date rows instead of "ranges"?** (a) A booking is a set of nights; availability must be ≥ 1 for **every** night — a simple `UPDATE ... WHERE date BETWEEN ... AND total_reserved < total_inventory` and verifying row-count = nights expresses it; (b) host can block/price individual dates; (c) uniform for hotels (counts) and listings (0/1). Alternative designs (interval trees, `tstzrange` with GiST exclusion constraints in Postgres) work well for **unique-resource** reservations: `EXCLUDE USING gist (listing_id WITH =, daterange(checkin,checkout) WITH &&)` makes double-booking *impossible at the DB level*.

## 6. High-level architecture

```mermaid
flowchart TB
    U["Guest app / web"] --> CDN["CDN (photos, static)"]
    U --> GW["API Gateway (auth, rate limit)"]
    GW --> SS["Search Service"]
    GW --> LS["Listing Service"]
    GW --> BS["Booking / Reservation Service"]
    GW --> HS["Host Service (calendar, pricing)"]
    SS --> ES[("Search Index: ES + geo + availability bitmaps")]
    SS --> RC[("Redis: hot availability / quote cache")]
    LS --> LDB[("Listing DB (sharded)")]
    LS --> OBJ[("Object store: photos")]
    BS --> INV[("Inventory + Reservation DB (sharded by listing_id, ACID)")]
    BS --> PAY["Payment Service"]
    PAY --> PSP["PSP (Stripe/Adyen)"]
    BS --> K[("Kafka: reservation events")]
    HS --> INV
    K --> IDXW["Index updater: availability + price into ES"]
    IDXW --> ES
    K --> NOTIF["Notification service: email / push"]
    K --> ANA["Analytics / ranking features"]
    K --> OUTB["Search-invalidation + user-trips view"]
    EXP["Hold-expiry worker (scheduler)"] --> INV
    PAY -. webhooks .-> BS
```

### 6.1 Search flow (read path)
1. Query → geo + filter retrieval from **Elasticsearch/OpenSearch** (geo_distance/bbox, amenities, price range). Availability is applied as a **filter** using a per-listing availability bitmap/range-set stored in the index doc or a side store: for a check-in/out range, `available[d] == true for all d in range`.
2. Rank (relevance, quality, price, personalisation); return page with cursor.
3. Results labelled "index_as_of"; **search is allowed to be slightly stale** (a listing may show as available but be gone).
4. On listing detail view and especially at checkout, **authoritative availability + price** is read from the inventory DB (or its cache) — never trust search.

### 6.2 Booking flow (write path)

```mermaid
sequenceDiagram
    participant G as Guest
    participant B as Booking Service
    participant DB as Inventory/Reservation DB
    participant P as Payment Service
    participant PSP as PSP
    participant K as Kafka
    G->>B: POST /reservations (Idempotency-Key, quote_id)
    B->>B: dedupe key (UNIQUE idempotency_key)
    B->>DB: single txn - check and increment total_reserved per night (atomic), INSERT reservation (PENDING_PAYMENT, hold 10 min), COMMIT
    alt not enough inventory
        DB-->>B: 0 rows / constraint violation
        B-->>G: 409 NO_AVAILABILITY
    end
    B->>P: authorize(amount, idempotency_key=reservation_id)
    P->>PSP: authorize
    PSP-->>P: authorized / declined / requires 3DS
    alt authorized
        P-->>B: ok
        B->>DB: UPDATE reservation SET status=CONFIRMED
        B->>K: ReservationConfirmed
        B-->>G: 201 CONFIRMED
    else declined or timeout
        B->>DB: release nights (decrement total_reserved), status=CANCELLED/EXPIRED
        B-->>G: 402 payment failed
    end
    K-->>K: consumers: email, search-index update, analytics
```

## 7. Deep dives

### 7.1 Inventory per date range and preventing double booking

**The invariant:** for each `(room_type, date)`: `reserved ≤ total` (or `≤ total × overbook factor`).

A booking spanning nights `[checkin, checkout)` must reserve **all nights atomically** — all or none.

**Approach A — Pessimistic row locking (simple, correct)**
```sql
BEGIN;
SELECT date, total_inventory, total_reserved
  FROM room_inventory
 WHERE room_type_id = :rt AND date >= :checkin AND date < :checkout
 ORDER BY date            -- consistent lock ordering → no deadlocks
 FOR UPDATE;
-- app verifies every row has total_reserved < total_inventory AND row count = nights
UPDATE room_inventory SET total_reserved = total_reserved + 1
 WHERE room_type_id = :rt AND date >= :checkin AND date < :checkout;
INSERT INTO reservation(...); INSERT INTO reservation_night(...);
COMMIT;
```
- Always lock in **date order** to avoid deadlocks between overlapping ranges.
- Works great because contention is **per listing**, and bookings/sec per listing are tiny except for viral listings or flash sales.

**Approach B — Single conditional UPDATE (no explicit lock)**
```sql
UPDATE room_inventory
   SET total_reserved = total_reserved + 1
 WHERE room_type_id = :rt AND date >= :checkin AND date < :checkout
   AND total_reserved < total_inventory;
-- affected_rows must == nights; otherwise ROLLBACK
```
Atomic at the row level; the row-count check provides all-or-nothing. Under READ COMMITTED each row's check is evaluated against the latest committed value after waiting for the row lock, so no oversell.

**Approach C — Optimistic concurrency (version column / CAS)**
`UPDATE ... SET total_reserved = total_reserved+1, version = version+1 WHERE ... AND version = :seen` — retry on conflict. Best when conflicts are rare (most listings), worse for hot ones (retry storms).

**Approach D — DB exclusion constraint for unique listings** (Postgres range types): declare `EXCLUDE USING gist (listing_id WITH =, daterange(checkin, checkout, '[)') WITH &&) WHERE (status IN ('HELD','CONFIRMED'))`. Overlapping inserts fail with a constraint error — correctness enforced by the database, not application code. 

**Approach E — Distributed lock / Redis** (`SETNX listing:date`)? Avoid as the *source of truth*: locks can expire mid-operation; use only as an optimisation to reduce DB contention (fencing tokens are required for safety — see [distributed locking](../12-distributed-systems-advanced/05-distributed-locking-and-id-generation.md)).

**Isolation levels:** READ COMMITTED + conditional update is enough for B. A SELECT-then-UPDATE under READ COMMITTED **without** a lock has a lost-update/write-skew race (two guests read 1 room left, both book). Fix with `FOR UPDATE`, SERIALIZABLE, or conditional update ([transactions & isolation](../05-databases/07-transactions-and-isolation.md)).

**Temporary holds (soft reservation):** while a guest enters payment details, hold inventory for ~10 minutes: row `status=HELD`, `hold_expires_at`. A scheduler/worker (or Redis key TTL + DB sweeper — the DB is the truth) releases expired holds: `UPDATE reservation SET status='EXPIRED' ...; decrement inventory`. Make release idempotent. Alternative: **no hold**, just take the booking at payment time and fail if sold out (simpler, worse UX at checkout).

### 7.2 Overbooking, cancellations, and modifications

- **Deliberate overbooking** (airline/hotel style): allow `total_reserved ≤ floor(total_inventory × 1.05)` driven by historic no-show/cancellation rates; operational process to "walk" guests to another property and compensate. Configurable factor per property; business-owned. Alert if overbook factor exceeded.
- **Accidental overbooking** (bugs, channel-manager sync lag with other OTAs): third-party channel managers push updates into the same inventory via an API; use the same transactional path; reconciliation job compares our counts with partner PMS (property management system) nightly and on every webhook; use **optimistic version stamps** for partner updates.
- **Cancellation:** transaction: mark reservation `CANCELLED`, `reserved -= 1` for each night, trigger refund per policy (tiers: free until X days; partial; non-refundable) — refund via payment saga (§7.4); publish event so search index reopens dates.
- **Modification (change dates):** treat as *atomic cancel+rebook* in one transaction (acquire new nights, then release old nights) to avoid losing inventory if the new dates fail; price difference charged/refunded.

### 7.3 Search with availability

Hard part: filter by **date-range availability across millions of listings** with geo, price and ranking, in < 500 ms.

Options:
1. **Search only on static attributes, check availability afterwards** (post-filter): fetch top-N (e.g., 500) candidates by geo/relevance, then bulk-check availability via cache/DB → drop unavailable. Simple; fails for peak/sold-out destinations (needs deep over-fetch and iterating).
2. **Availability inside the search index** (what scalable systems do): each listing document carries a compact availability structure — **bitset of 365+ days** (45 bytes) or a list of blocked ranges — plus per-night price. The query's range → bitmask AND check, evaluated as an index filter (custom Lucene filter/script or ES `bitset` field). 5 M × 365 bits = 228 MB, tiny — can live fully in RAM on each search node.
3. **Hybrid:** the index narrows by geo/attributes; a **availability service** (Redis bitmaps, `BITFIELD`/`BITCOUNT` over date offsets, or an in-memory map in a sidecar) filters and prices the candidates in batch.

**Keeping the index fresh:** reservation & host-calendar changes are published (outbox/CDC → Kafka) and applied within seconds to the index. Lag is acceptable because the booking path re-verifies. For hot, sold-out searches show "Only 1 left" using the authoritative count refreshed at lower TTL.

**Geo:** geohash/S2/H3 cells or Elasticsearch `geo_point` with bbox/polygon filters; see [proximity service](./15-proximity-service-yelp.md). **Ranking:** ML (quality, conversion likelihood by price, location, host score, personalisation) — Airbnb publishes extensively on this (see sources).

**Price per stay:** sum of per-night prices + fees/taxes; compute at query time from the compact price calendar; cache quotes keyed `(listing, checkin, checkout, guests)` with short TTL and pin with `quote_id`.

### 7.4 Payments and the saga

Reservation + payment spans **two systems** (our DB, PSP) with no shared transaction. Use a **saga** with compensations ([distributed transactions & saga](../12-distributed-systems-advanced/02-distributed-transactions-saga-2pc.md)):

| Step | Action | Compensation |
|---|---|---|
| 1 | Reserve inventory + create reservation (`PENDING_PAYMENT`, hold expiry) | Release inventory |
| 2 | **Authorize** payment (idempotency key = reservation_id) | Void authorization |
| 3 | Mark reservation `CONFIRMED`; emit event | Cancel + refund |
| 4 | **Capture** at check-in (or immediately; policy-dependent) / payout to host after check-in (+24 h) | Refund |

Failure cases:
- **PSP timeout (unknown outcome):** never assume failure. Query PSP by idempotency key / reference; or wait for the **webhook**; keep reservation in `PENDING_PAYMENT` until hold expires; reconciliation job resolves orphans (authorized but no confirmed reservation → void; confirmed but no auth → alert/cancel).
- **Crash after DB commit, before authorizing:** the expiry worker cancels unpaid holds.
- **Double-click / retry:** unique `idempotency_key` on reservation + PSP idempotency key prevents double charge.
- **3DS/SCA redirect:** reservation stays `PENDING_PAYMENT`; hold extended once; the webhook finalises.
- **Outbox pattern** to atomically write the reservation and the "ReservationConfirmed" event ([CDC & outbox](../12-distributed-systems-advanced/06-gossip-quorum-crdt-and-cdc.md)).
- Money handling: store amounts as integer minor units + currency; double-entry ledger — see [payment system](./20-payment-system.md) and [digital wallet](./21-digital-wallet-upi.md).

### 7.5 Hot listings and flash events
A single viral listing/hotel on a sale day sees many concurrent writers on the same rows: row locks serialise them (OK — at 100 bookings/s it's fine). If extreme (concert-ticket style), use a **queue/waiting room** and single-writer-per-listing processing ([ticket booking](./19-ticket-booking-bookmyshow.md)).

## 8. Scaling, bottlenecks & failure modes

| Area | Risk | Mitigation |
|---|---|---|
| Inventory DB | Hot listing row contention | Order locks, short transactions (no network calls inside!), queue per listing, shard by listing_id |
| Search | Peak season traffic; stale index | Horizontal ES shards by geo/city; availability bitsets in memory; cache popular searches (city+dates) for 30–60 s |
| Cache | Stale availability served at checkout | Authoritative DB check on book; cache only for search, never for the decision |
| Cross-shard | Booking multiple listings (trip bundles) | Saga; never 2PC across shards on the hot path |
| Payment outage | Bookings fail | Multi-PSP routing, queue and retry, hold extension, degrade to "pay later" where policy allows |
| Region failure | Lost inventory DB | Sync replica in second AZ; async cross-region replica + manual/automated failover; single "home region" per listing avoids multi-writer conflicts ([replication](../05-databases/03-replication.md)) |
| Double webhook delivery | Duplicate confirmation | Idempotent handler (unique constraint on event id) |
| Expired-hold storm | Many holds expire together | Jittered sweeper, partitioned by shard |
| Calendar generation | 5 M rows/day | Batch job, partition tables by date range; archive past dates |
| Data growth | 1.8 B+ rows | Partition by date (monthly), drop/archive past partitions |

At 10× (10 M bookings/day, 1 200/s peak): still modest per shard with ~16–64 shards; search QPS and image bandwidth scale first; ranking-model serving cost dominates.

## 9. Trade-offs & alternatives

| Decision | Choice | Alternative | Rationale |
|---|---|---|---|
| Inventory store | Relational, per-date rows | NoSQL w/ conditional writes (DynamoDB `ConditionExpression`) | Need multi-row atomicity (all nights) → SQL transactions; DynamoDB `TransactWriteItems` is workable too |
| Concurrency | Row lock / conditional update | Optimistic version / distributed locks | Contention is low and DB-enforced correctness is simplest |
| Hold | 10-min soft hold | No hold | Better UX; costs expiry machinery |
| Search | ES + availability bitsets | SQL with date joins | Geo + facets + ranking need a search engine |
| Search freshness | Eventual (seconds) | Real-time consistent | Booking re-validates; cheaper |
| Payment | Saga + idempotency | 2PC | PSPs don't support XA |
| Overbooking | Config per property | Never | Hotel revenue management |
| Sharding | By listing_id | By user or by city | Booking transaction local to one shard; city shards risk hotspots |
| Dates | Per-night rows | Range types | Rows for counts; range exclusion for unique units |

## 10. Follow-up questions (with answers)

1. **Two users book the last room at the same time — what happens?** Both transactions run the conditional update/`FOR UPDATE`; DB serialises on the row; the second sees `reserved == total` and affects 0 rows → rolled back with 409. Correctness comes from the DB, not from the app check.
2. **Why not check availability in Redis and book there?** Redis could be the source of truth only with careful Lua atomic scripts and persistence guarantees; losing it loses bookings. Use Redis as a cache/hold accelerator; the transactional DB is the authority.
3. **How do you hold a room while the user pays?** `HELD/PENDING_PAYMENT` status with `hold_expires_at` ≈ 10 min; sweeper releases expired holds idempotently; payment webhook confirms. Extend once for 3DS.
4. **What if the payment succeeds but your service crashes before confirming?** PSP webhook + reconciliation job: for any `PENDING_PAYMENT` reservation, query PSP by reference; confirm if authorized, else release. Idempotent confirm.
5. **How do you let search show only available hotels?** Availability bitsets in the search index/an availability service; bitmask AND for the date window; update via event stream; final authoritative check at booking.
6. **How do you handle a date range spanning 30 nights?** Same transaction touches 30 rows locked in date order — fine. Cap max stay (e.g. 90 nights) to bound lock footprints.
7. **Overbooking by design — how does the system support it?** `overbook_factor` per room type enforced in the conditional update (`total_reserved < floor(total_inventory*factor)`), analytics-driven factor, ops workflow for relocation, alerts.
8. **How do you shard, and what about queries like "my bookings"?** Inventory/reservation by `listing_id`; maintain a denormalised `reservations_by_user` table/index updated via events (eventual), so user queries don't scatter across shards.
9. **Time zones and the "night" definition?** Store date as the property-local calendar date; check-in/out times per property; avoid UTC timestamps for nights; only convert for display.
10. **Cancellation after check-in time / partial refunds?** Policy engine computes refund by tier from reservation snapshot (policy at booking time is copied, not referenced); refund is a saga step with idempotency key; inventory release only if future nights remain.
11. **How do you stop bots/scrapers from draining inventory with holds?** Rate limit, require auth, CAPTCHA at hold, cap concurrent holds per user, short hold TTL ([rate limiter](./03-rate-limiter.md)).
12. **How would you support multiple channels (Booking.com, Expedia) selling the same room?** Channel manager integration pushing availability via API into the same inventory transaction path, with per-channel allotments or shared pool + overbooking buffer; reconcile regularly.
13. **How do you test double-booking?** Concurrency tests: N threads booking the last unit; property-based tests across overlapping ranges; chaos tests killing the service between steps; invariants checked by a nightly SQL audit (`reserved` equals sum of active `reservation_night`).

## 11. Level calibration

| Level | Expectations |
|---|---|
| **Mid** | Tables for hotel/room/reservation; basic booking flow; knows to use a DB transaction to avoid double booking; separate search with some index; simple capacity math (bookings tiny, searches big). |
| **Senior** | Per-date inventory with all-or-nothing multi-night reservation; row locking vs optimistic vs constraints with isolation reasoning; idempotency keys; hold + expiry; search index with availability and eventual consistency; saga with PSP and reconciliation; sharding by listing; caching rules (never for decision). |
| **Staff** | Cross-system correctness (channel managers, overbooking policy), invariant auditing, failure injection across saga steps, global data placement (home region), search ranking/ML lifecycle & experimentation, cost of search availability filtering, org-level concerns (fraud, trust & safety, regulatory taxes, multi-currency ledger). |

## 12. Pitfalls / red flags

- 🔴 `SELECT count` then `INSERT` without locking → race, double booking.
- 🔴 Using the search index/cache as the authority for availability.
- 🔴 Calling the payment provider inside a DB transaction holding row locks (lock hold time = PSP latency).
- 🔴 No idempotency keys on booking/payment.
- 🔴 2PC between booking DB and payment provider.
- 🔴 Storing dates in UTC timestamps for "nights".
- 🔴 No expiry for holds → inventory leak.
- 🔴 Locking rows in inconsistent order → deadlocks.
- ⚠️ Using a Redis lock as the only guard; ⚠️ designing for 100 k bookings/s when the real load is ~100/s (misplaced scaling), while ignoring search.

## 13. Roadmap concepts used (cross-links) & sources

**In this repo**
- [Transactions & isolation](../05-databases/07-transactions-and-isolation.md) · [SQL vs NoSQL](../05-databases/01-sql-vs-nosql.md) · [Sharding](../05-databases/04-sharding-and-partitioning.md) · [Replication](../05-databases/03-replication.md) · [SQL tuning & indexes](../05-databases/06-sql-tuning-and-indexing.md)
- [Idempotent operations](../07-asynchronism/04-idempotent-operations.md) · [Message queues](../07-asynchronism/01-message-queues.md) · [Kafka](../07-asynchronism/05-kafka-and-event-streaming.md)
- [Saga & 2PC](../12-distributed-systems-advanced/02-distributed-transactions-saga-2pc.md) · [Distributed locking](../12-distributed-systems-advanced/05-distributed-locking-and-id-generation.md) · [CDC & outbox](../12-distributed-systems-advanced/06-gossip-quorum-crdt-and-cdc.md)
- [Caching strategies](../06-caching/02-caching-strategies.md) · [Resiliency patterns (retry, circuit breaker)](../11-reliability-resiliency-security/02-resiliency-patterns.md)
- Related cases: [Ticket booking](./19-ticket-booking-bookmyshow.md) · [Payment system](./20-payment-system.md) · [Proximity service](./15-proximity-service-yelp.md) · [E-commerce](./22-ecommerce-amazon.md) · [Digital wallet](./21-digital-wallet-upi.md)
- LLD: [Hotel management](../../LLD/06-lld-problems/20-hotel-management.md) · [Movie ticket booking](../../LLD/06-lld-problems/26-movie-ticket-booking.md) · [Car rental](../../LLD/06-lld-problems/19-car-rental-system.md)

**External sources**
- Airbnb — [Applying Deep Learning to Airbnb Search (arXiv)](https://arxiv.org/abs/1810.09591)
- Airbnb Engineering — [Avoiding Double Payments in a Distributed Payments System](https://medium.com/airbnb-engineering/avoiding-double-payments-in-a-distributed-payments-system-2981f6b070bb)
- PostgreSQL docs — [Range types & exclusion constraints](https://www.postgresql.org/docs/current/rangetypes.html) · [Explicit locking (`FOR UPDATE`)](https://www.postgresql.org/docs/current/explicit-locking.html)
- Stripe — [Idempotent requests](https://docs.stripe.com/api/idempotent_requests) · Chris Richardson — [Saga pattern](https://microservices.io/patterns/data/saga.html)
- Alex Xu — *System Design Interview Vol. 2*, "Hotel Reservation System" · [ByteByteGo system-design-101](https://github.com/ByteByteGoHq/system-design-101) · [system-design-primer](https://github.com/donnemartin/system-design-primer)
