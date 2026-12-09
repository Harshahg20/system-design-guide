# Design an E-Commerce Platform (Amazon / Flipkart)

> **Difficulty:** Hard · **Frequently reported at:** Amazon, Flipkart, Walmart, Shopify, eBay, Meesho (one of the most common open-ended HLD prompts; also in Grokking and ByteByteGo lists) · **Time budget:** 45 min
> **Roadmap topics exercised:** [Microservices](../04-load-balancing-and-app-layer/04-microservices-and-service-discovery.md), [SQL vs NoSQL](../05-databases/01-sql-vs-nosql.md), [Caching](../06-caching/02-caching-strategies.md), [Message queues](../07-asynchronism/01-message-queues.md), [Saga](../12-distributed-systems-advanced/02-distributed-transactions-saga-2pc.md), [Search](./27-search-engine.md)
> **LLD sibling:** [Online shopping cart (LLD)](../../LLD/06-lld-problems/29-online-shopping-cart.md)

## 1. Problem statement & clarifying questions

Design an online marketplace where users **search/browse products**, **add to cart**, **check out and pay**, and track **orders**, with sellers listing inventory.

**Ask:**
- *Scope:* storefront (search, product page, cart, checkout, orders). Seller tools, recommendations, reviews, logistics, returns? (assume seller catalogue ingestion + order lifecycle; others mentioned)
- *Marketplace or first-party?* (marketplace: many sellers, same SKU can have multiple offers)
- *Scale:* 300M MAU, 50M DAU, 5M orders/day? Peak events (Prime Day/Big Billion Days) 10–20×?
- *Inventory semantics:* can we oversell? (no overselling for scarce items; accept brief inconsistency for display)
- *Consistency:* checkout/payment/inventory strong; catalogue/search eventual.
- *Latency:* product page < 200 ms; search < 300 ms; checkout < 2 s excluding payment.
- *Geography:* multi-region, multi-currency? (mention)

## 2. Requirements

**Functional**
1. Browse/search catalogue with filters, sorting, facets.
2. Product detail (price, images, availability, reviews summary).
3. Cart: add/update/remove, persistent across devices, merge on login.
4. Checkout: address, shipping option, price & promo computation, payment.
5. Order management: placement, status tracking, cancellation, return.
6. Inventory management across warehouses & sellers.

**Non-functional**
| Property | Target |
|---|---|
| Availability | Browse/search 99.99%; checkout 99.95% (degrade features, not purchase) |
| Latency | PDP p99 < 300 ms; search p99 < 400 ms |
| Scale | ~100k+ rps reads at peak; orders 5M/day, peaks of ~1–2k orders/s |
| Consistency | **No oversell**; order/payment atomic in effect; catalogue/search eventually consistent (seconds–minutes) |
| Durability | Orders and payments never lost |
| Resilience | Partial failures (recommendations, reviews down) must not block checkout |

## 3. Capacity estimation

```
DAU                         = 50M ; sessions/user/day = 3 ; page views/session = 15 → 2.25B page views/day
Avg read QPS                = 2.25e9 / 86,400 ≈ 26k/s ; peak (×5 daily, ×3 sale) ≈ 400k/s (mostly CDN/cache-able)
Search                      = 50M × 3 sessions × 30% searching × 3 queries = 135M/day ≈ 1.6k/s avg, peak ≈ 15–25k/s
Cart operations             = 50M DAU × 2 carts ops ≈ 100M/day ≈ 1.2k/s avg, 10k/s peak
Orders                      = 5M/day ≈ 58/s avg ; sale peak ≈ 10–20× ≈ 1,000/s
Order rows                  = 5M × (order 1 KB + 3 line items × 0.5 KB) ≈ 12.5 GB/day ≈ 4.5 TB/yr
Catalogue                   = 300M products/offers × 10 KB = 3 TB metadata + images (object store: 300M × 8 images × 300 KB ≈ 720 TB)
Search index                = 300M docs × 2 KB ≈ 600 GB (×3 replicas ≈ 1.8 TB across a cluster)
Inventory rows              = SKU × warehouse ≈ 300M × ~3 avg = 900M rows × 50 B ≈ 45 GB (hot subset in cache)
Inventory write QPS         = ~3 line items × 1,000 orders/s ≈ 3k/s peak — modest overall, but single-SKU hotspots (flash sale item) = thousands/s on ONE row
```
Takeaway: reads dwarf writes (~100:1); **cache aggressively** (CDN + Redis + local). The only truly hard contention is **inventory on hot SKUs** and **order/payment consistency**.

## 4. API design

```http
GET  /v1/search?q=iphone+15&category=phones&brand=apple&price_lte=80000&sort=relevance&page_token=..   → results + facets
GET  /v1/products/{productId}                           → catalogue (cacheable) ; /offers → price/availability (short TTL)
GET  /v1/products/{id}/availability?pincode=560001      → { inStock: true, qtyHint:"LOW", promiseDate:"2026-12-02" }

# Cart
GET    /v1/cart
PUT    /v1/cart/items/{skuId}   { qty: 2 }               (idempotent set-quantity, not "add")
DELETE /v1/cart/items/{skuId}

# Checkout (two-step: price/validate, then place)
POST /v1/checkout/sessions      { cartId, addressId, shippingOption, couponCodes } → { sessionId, priceBreakdown, expiresAt, reservedUntil }
POST /v1/orders
     Idempotency-Key: <uuid>
     { sessionId, paymentMethod:{type:"CARD", token:"pm_..."} }
→ 202 { orderId, status:"PENDING_PAYMENT" }
GET  /v1/orders/{orderId}          → status timeline
POST /v1/orders/{orderId}/cancel
GET  /v1/orders?cursor=...         → history (keyset pagination)

# Seller
POST /v1/seller/offers/bulk   (async ingestion: file or batch API)  → { jobId }
PUT  /v1/seller/inventory/{sku}  { qty, warehouseId }
```
Notes: idempotent order creation; `PUT` for cart quantity (retry-safe); price shown in cart is **re-validated** at checkout (price may have changed).

## 5. Data model

Polyglot persistence, one store per service (database-per-service):

| Service | Store | Reason / key |
|---|---|---|
| **Catalogue** | Document DB (DynamoDB/MongoDB/Cassandra) `product_id` + CDN/Redis cache | Flexible attributes per category, read-heavy |
| **Search** | Elasticsearch/OpenSearch, CDC from catalogue | Text relevance, facets, geo/pincode filters |
| **Pricing/promotions** | KV + rule engine, cached | Frequent changes, per-seller/offer |
| **Inventory** | **SQL/NewSQL (strong consistency)** shard by `sku_id` (+ warehouse) + Redis counter for flash sales | Atomic decrement; invariant `available ≥ 0` |
| **Cart** | DynamoDB/Redis (key `user_id`), TTL 30–90 d | Very high QPS, simple access, no joins |
| **Orders** | Sharded SQL (shard by `user_id` or `order_id`) + order-event log | ACID per order, history by user |
| **Payments** | Dedicated service/DB, see [payment system](./20-payment-system.md) | PCI/ledger isolation |
| **Reviews / ratings** | Wide-column + aggregated counters, async | Write-heavy, eventual |
| **Recommendations** | Feature store + offline ML + online cache | |

```sql
-- Inventory (strongly consistent)
inventory(
  sku_id BIGINT, warehouse_id INT,
  on_hand INT, reserved INT, version BIGINT,
  CHECK (on_hand - reserved >= 0),
  PRIMARY KEY (sku_id, warehouse_id)                         -- shard key sku_id
);
inventory_reservation(
  reservation_id VARCHAR PK, order_id VARCHAR, sku_id BIGINT, warehouse_id INT, qty INT,
  status ENUM('ACTIVE','COMMITTED','RELEASED','EXPIRED'), expires_at TIMESTAMP,
  UNIQUE (order_id, sku_id)                                  -- idempotent reserve
);

-- Orders
orders(order_id BIGINT PK, user_id BIGINT, status ENUM('PENDING_PAYMENT','CONFIRMED','PACKED','SHIPPED','OUT_FOR_DELIVERY','DELIVERED','CANCELLED','RETURN_REQUESTED','RETURNED','REFUNDED'),
       total_amount BIGINT, currency CHAR(3), address_snapshot JSON, payment_id VARCHAR, idem_key VARCHAR UNIQUE, created_at, version INT);
order_item(order_id BIGINT, line_no INT, sku_id BIGINT, seller_id BIGINT, qty INT, unit_price BIGINT, tax BIGINT, status, PRIMARY KEY(order_id, line_no));
-- shard by user_id (order history query) with orders_by_id lookup index/table; seller view via async projection keyed by seller_id

-- Cart (DynamoDB-style)
cart(user_id PK, items MAP<sku_id, {qty, addedAt, priceSnapshot}>, updatedAt, ttl)
```
Key choices: **snapshot** price/address into the order (catalogue changes must not mutate history); inventory is *its own bounded context* with reservation records for traceability and expiry.

## 6. High-level architecture

```mermaid
flowchart LR
  U[Web / App] --> CDN[CDN: images, static, cached PDP fragments]
  CDN --> GW[API Gateway / BFF]
  GW --> SRCH[Search Service] --> ES[(Elasticsearch)]
  GW --> CAT[Catalogue Service] --> CCACHE[(Redis cache)] --> CDB[(Catalogue DB)]
  GW --> PRICE[Pricing and Promotions]
  GW --> CART[Cart Service] --> CARTDB[(Cart store)]
  GW --> CHK[Checkout / Order Service - saga orchestrator]
  CHK --> INV[Inventory Service] --> IDB[(Inventory DB)]
  CHK --> PAY[Payment Service] --> PSP[PSP]
  CHK --> ODB[(Orders DB - sharded)]
  CHK --> OBX[(Outbox)] --> K[[Kafka: order-events]]
  K --> FUL[Fulfilment / Warehouse mgmt]
  K --> SHIP[Shipping / Logistics]
  K --> NOTIF[Notifications]
  K --> ANALYTICS[Analytics / data lake]
  K --> SIDX[Search indexer / availability projector]
  SELLER[Seller Portal] --> CATING[Catalogue Ingestion] --> CAT
  CAT -->|CDC| K
  K --> ES
  REC[Recommendation Service] --> GW
```

**Browse/read path:** CDN → gateway → search/catalogue (cache-first) → product page assembled from catalogue (cached), price (short TTL), availability (cached hint), reviews (aggregate). Gateway uses *parallel fan-out with timeouts + fallbacks* (graceful degradation: hide recommendations if slow).

**Write path (checkout):** see deep dives 7.1–7.3.

## 7. Deep dives

### 7.1 Inventory reservation

Goals: **don't oversell**, don't lose sales to abandoned carts, handle hot SKUs.

**When to reserve?**
| Strategy | When | Pros | Cons |
|---|---|---|---|
| Add-to-cart | Never reserve (display only) | Max availability; no stuck stock | Oversell risk at checkout → "sorry, sold out" |
| **Checkout-start (soft hold)** | Reserve for 10–15 min when user begins payment | Fair UX, protects purchase intent | Stuck stock if abandoned (TTL release) |
| Payment success (hard commit) | Decrement permanently only after payment success | Accurate | Must handle failure after payment → refund/backorder |
| Hybrid (recommended) | Soft hold at checkout, commit on payment success, TTL release | | |

**Mechanics (SQL, single-row atomicity):**
```sql
-- reserve
UPDATE inventory SET reserved = reserved + :q, version = version + 1
 WHERE sku_id=:s AND warehouse_id=:w AND on_hand - reserved >= :q;      -- 0 rows → out of stock at this warehouse
INSERT INTO inventory_reservation (reservation_id, order_id, sku_id, warehouse_id, qty, status, expires_at)
VALUES (:r, :o, :s, :w, :q, 'ACTIVE', now() + interval '15 minutes');    -- UNIQUE(order_id, sku_id) → idempotent
-- commit on payment success
UPDATE inventory SET on_hand = on_hand - :q, reserved = reserved - :q WHERE sku_id=:s AND warehouse_id=:w;
UPDATE inventory_reservation SET status='COMMITTED' WHERE reservation_id=:r AND status='ACTIVE';
-- release (failure/expiry)
UPDATE inventory SET reserved = reserved - :q WHERE ...; UPDATE inventory_reservation SET status='RELEASED' ...;
```
A **sweeper** (or delayed queue) expires reservations (`expires_at < now() AND status='ACTIVE'`) → idempotent release.

**Warehouse selection:** given pincode, choose warehouse(s) by promise date/cost/stock; split shipments if needed; reserve per warehouse atomically (multi-item cart = several reservations within the order saga; all-or-nothing via compensation).

**Hot SKU (flash sale of 10k phones, 1M users):** a single row `UPDATE` at thousands/s serialises on a row lock. Options:
1. **Sharded counter:** split `available` into N sub-rows (e.g., 20 buckets of 500); each request picks a random bucket, falls over to others when empty → N× parallelism; slight "stranded stock" at the tail is acceptable.
2. **Redis atomic decrement** (Lua `DECRBY if >= q`) as admission gate for the sale; DB reservation written async/with outbox; reconcile Redis vs DB; Redis loss → rebuild from DB (accept brief conservative oversell protection: gate lets fewer through).
3. **Queue-based serialisation:** all orders for the SKU flow through a single partition (Kafka key = sku_id) to a single consumer that processes sequentially in memory (single-writer, no lock contention); users get async "confirmed/ sold out".
4. **Waiting room + purchase limits** (see [ticket booking](./19-ticket-booking-bookmyshow.md)).

**Display availability:** show coarse hints ("Only 3 left", "In stock") from cached projection updated via events; never gate purchase on it.

### 7.2 Cart, pricing and checkout orchestration (saga)

**Cart:** key-value per user; items hold `skuId`, `qty`, *price snapshot only for UX*; guest carts keyed by device/cookie id, **merged** on login (sum quantities, cap, prefer latest price); TTL to expire; writes are idempotent `set-quantity`; stored in DynamoDB/Redis (not SQL) because access is by key at high QPS with no cross-user transactions. Avoid reserving stock here.

**Pricing at checkout:** server recomputes everything (items × current offer price, promotions/coupons, taxes by address/GST, shipping fees) — never trust client totals; returns `priceBreakdown` with expiry; mismatch vs cart → show diff and ask to confirm.

**Checkout saga** (orchestrated by Order Service; each step idempotent, state persisted):

```mermaid
sequenceDiagram
  participant C as Client
  participant O as Order Service
  participant I as Inventory
  participant P as Payment
  participant F as Fulfilment
  participant N as Notification
  C->>O: POST /orders (Idempotency-Key)
  O->>O: create order PENDING_PAYMENT (txn + outbox)
  O->>I: reserve items (TTL 15m)
  I-->>O: reserved / OUT_OF_STOCK
  O->>P: create payment intent (idempotent)
  P-->>O: payment pending / action required
  C->>P: authenticate (3DS/UPI)
  P-->>O: payment.succeeded (webhook/event)
  O->>I: commit reservation
  O->>O: order CONFIRMED (txn + outbox)
  O-->>F: OrderConfirmed event
  O-->>N: send confirmation
  Note over O,I: On payment failure/timeout: release reservation, order CANCELLED
  Note over O,P: If payment succeeds but reservation expired or commit fails: refund (compensation) and notify
```
- **Orchestration vs choreography:** checkout is a critical, linear workflow with compensations → **orchestrator** (explicit state machine, easier to reason/observe). Downstream consumers (fulfilment, notifications, analytics) are **choreographed** via events. See [2PC vs saga](../12-distributed-systems-advanced/02-distributed-transactions-saga-2pc.md).
- **Outbox pattern** ensures DB state change and event publication are atomic.
- **Timeouts/unknowns:** payment unknown → pending + reconcile; order stays `PENDING_PAYMENT` until PSP says otherwise; reservation TTL extended while payment in-flight.
- **Idempotency:** `Idempotency-Key` + unique `(user_id, idem_key)`; reserve unique `(order_id, sku)`.

### 7.3 Order state machine and fulfilment

```mermaid
stateDiagram-v2
  [*] --> PENDING_PAYMENT
  PENDING_PAYMENT --> CONFIRMED: payment success
  PENDING_PAYMENT --> CANCELLED: payment failed / timeout
  CONFIRMED --> PACKED
  CONFIRMED --> CANCELLED: user cancel (pre-ship) -> refund + restock
  PACKED --> SHIPPED
  SHIPPED --> OUT_FOR_DELIVERY
  OUT_FOR_DELIVERY --> DELIVERED
  OUT_FOR_DELIVERY --> SHIPPED: delivery attempt failed
  SHIPPED --> RTO: return to origin
  DELIVERED --> RETURN_REQUESTED
  RETURN_REQUESTED --> RETURNED
  RETURNED --> REFUNDED
  RTO --> REFUNDED
```
- **Allowed-transition table + optimistic version** (`UPDATE orders SET status=:new, version=version+1 WHERE order_id=:id AND status=:expected`) stops illegal/out-of-order transitions (e.g., late webhook after cancel).
- Order is split into **sub-orders/shipments** per seller/warehouse: each has its own lifecycle; order-level status is an aggregate.
- Append every transition to an **order event log** (audit, customer timeline, ML, replays).
- Cancellation paths: pre-ship (instant: release/restock + refund), post-ship (reverse logistics), partial cancellation per line item.

### 7.4 Catalogue, search and availability projections

- **Catalogue ingestion:** sellers upload via API/CSV → validation (schema per category), dedupe by GTIN/ASIN-like canonical product id, enrichment (images resize, attribute extraction) in a pipeline (Kafka + workers) → catalogue DB → CDC → search index + cache invalidation. Product (canonical) vs **Offer** (seller price/stock/condition) are separate entities; PDP shows the "buy box" winner chosen by price, rating, delivery speed.
- **Search:** Elasticsearch with analyzers/synonyms, facets from attribute fields, ranking = BM25 + business signals (conversion, rating, availability for pincode, sponsored). Index updates near-real-time (seconds) from events; price/availability as *filterable* fields updated by lightweight partial updates. Typeahead and spell-correction as separate services ([autocomplete](./08-autocomplete-typeahead.md), [search engine](./27-search-engine.md)).
- **Availability projection:** inventory events → denormalised `availability(sku, pincode-cluster)` in Redis/ES for PDP/search; staleness bounded by seconds; final check at reserve.
- **Caching layers:** CDN (static, images, anonymous PDP fragments), Redis (catalogue by id, price), local in-process (hot promos); invalidation via events + short TTLs; stampede protection for viral products ([cache stampede](../06-caching/03-eviction-and-invalidation.md)).

## 8. Scaling, bottlenecks & failure modes

| Risk | Impact | Mitigation |
|---|---|---|
| Hot SKU flash sale | Row-lock contention, DB meltdown | Sharded counters / Redis gate / single-writer queue / waiting room |
| Big sale 10–20× | All tiers stressed | Pre-scale, cache warm-up, feature flags to shed (recommendations, reviews), load shedding at gateway, queue-based checkout |
| Search cluster overload | Browse fails | Replicas, query caching, circuit breaker, degrade to cached/popular results |
| Payment provider outage | Checkout failures | Multi-PSP, COD/alternate methods, pending-state orders, circuit breaker |
| Partial saga failure | Money taken, no order / stock stuck | Persisted state, recovery sweeper, compensation, reconciliation |
| Inventory drift (DB vs warehouse reality) | Oversell / phantom stock | Cycle counts, event-sourced stock movements, periodic reconcile, safety buffer |
| Cart store hot keys (bots) | Throttle | Rate limiting, per-user caps, bot defence |
| Catalogue/search staleness | Wrong price shown | Final price re-computed at checkout; show diff |
| Cross-region failover | Duplicate orders | Idempotency key replicated, single home region per order/user shard |
| Thundering herd after cache flush | Origin overload | Request coalescing, jittered TTL, multi-level cache |
| Order DB growth | Cost/latency | Shard by user_id, archive delivered orders >1 yr to cold store, CQRS read models |

**10×:** shard orders more, partition Kafka by `order_id`/`sku_id`, split inventory by warehouse region, isolate read replicas per consumer, make checkout asynchronous with a queue.

## 9. Trade-offs & alternatives

| Decision | A | B | Pick |
|---|---|---|---|
| Architecture | Monolith | Microservices | Microservices by bounded context (Cart, Catalogue, Inventory, Orders, Payments) with strict ownership of data |
| Distributed txn | 2PC | Saga + outbox | Saga |
| Saga style | Choreography | Orchestration | Orchestrate checkout; choreograph downstream |
| Inventory consistency | Strong | Eventual | Strong in inventory service, eventual projections for display |
| Reserve timing | Add-to-cart | Checkout/payment | Checkout-time soft hold + TTL |
| Cart store | SQL | KV (Dynamo/Redis) | KV |
| Search | DB `LIKE` | Dedicated search engine | Elasticsearch/OpenSearch |
| Price integrity | Trust client | Server recompute | Server recompute with expiry |
| Hot SKU | Row lock | Sharded counter / queue | Sharded counter or queue + waiting room |

## 10. Follow-up questions (with answers)

1. **How do you prevent overselling?** Atomic conditional decrement/reserve (`on_hand − reserved ≥ qty`) in the inventory service's DB; reservations with TTL; commit on payment; never trust cached availability for the final decision.
2. **How would you design the cart?** KV store by user id with TTL, idempotent set-quantity, guest→user merge, price not trusted, no stock hold; high availability favored over consistency (AP is OK, as Amazon's Dynamo/cart motivation).
3. **What if payment succeeds but the order service crashes?** Order exists in PENDING_PAYMENT (written before payment); webhook/reconciliation job finds payment success and drives order forward; if unrecoverable (stock gone) → refund saga.
4. **How do you make order placement idempotent?** Client idempotency key unique per user; return existing order for duplicate key; downstream steps keyed by `(order_id, step)`.
5. **How do you handle a flash sale with 1M users for 10k items?** Waiting room, rate limiting, sharded inventory counters or Redis gate, async order confirmation, CDN-served PDP, purchase caps per user, bot protection.
6. **How do you keep search results fresh?** CDC from catalogue/inventory/pricing → Kafka → indexer partial updates (seconds); periodic full reindex into new index + alias swap for schema changes.
7. **Why not 2PC across inventory, payment, and order?** External PSP can't participate; availability/latency costs; coordinator blocking; saga with compensations matches real-world refund/restock semantics.
8. **How do you split an order across sellers/warehouses?** Order → shipment groups; separate reservations/payments allocation (payment single, settlement split among sellers via ledger); independent shipment state machines.
9. **How do you manage consistency between order DB and events?** Transactional outbox + CDC; consumers idempotent; ordering by `order_id` partition key.
10. **How do you shard the order DB?** By `user_id` for history reads, with global secondary lookup by `order_id` (index table/consistent routing embedding shard id in order id); seller-side views via async projection.
11. **How do you handle price changes between cart and checkout?** Recompute at checkout; show delta; lock price for the checkout-session TTL; order stores price snapshot.
12. **What if recommendations or reviews are down during checkout?** Timeouts + circuit breakers + static fallbacks; checkout path has minimal hard dependencies (cart, pricing, inventory, payment, orders).

## 11. Level calibration

| Level | Signals |
|---|---|
| **Mid** | Service decomposition, SQL for orders, cache/search, queue for async; basic oversell prevention via transaction. |
| **Senior** | Reservation with TTL and commit/release lifecycle, saga with compensation and outbox, idempotent checkout, polyglot persistence justified, search via CDC, graceful degradation, order state machine with guards. |
| **Staff** | Hot-SKU strategies (sharded counters/single-writer queue/waiting room) with trade-offs; orchestrated vs choreographed sagas; failure-mode catalogue and reconciliation (inventory vs warehouse, payment vs orders); multi-region order ownership; marketplace concepts (offers, buy box, seller settlements); sale-event readiness (pre-scale, load shedding, kill switches); cost/latency budgets per request path. |

## 12. Pitfalls / red flags

- ❌ One giant relational DB for catalogue, cart, inventory, orders, search.
- ❌ Check-then-decrement stock without atomicity.
- ❌ Reserving stock on add-to-cart without expiry (stock hoarding) — or never reserving and surprising users at payment.
- ❌ Distributed transaction across payment provider and DB.
- ❌ Trusting client-provided prices/totals.
- ❌ Hard dependency of checkout on non-critical services (reviews/recs).
- ❌ Ignoring idempotency, outbox, and reconciliation.
- ⚠️ Spending all the time on catalogue/UI and skipping the checkout correctness story.

## 13. Roadmap concepts used (cross-links) & sources

**In this repo:** [Microservices](../04-load-balancing-and-app-layer/04-microservices-and-service-discovery.md) · [API gateway](../04-load-balancing-and-app-layer/05-api-gateway.md) · [SQL vs NoSQL](../05-databases/01-sql-vs-nosql.md) · [NoSQL types](../05-databases/02-nosql-types.md) · [Sharding](../05-databases/04-sharding-and-partitioning.md) · [Caching strategies](../06-caching/02-caching-strategies.md) · [Eviction & stampede](../06-caching/03-eviction-and-invalidation.md) · [Message queues](../07-asynchronism/01-message-queues.md) · [Idempotency](../07-asynchronism/04-idempotent-operations.md) · [Saga/2PC](../12-distributed-systems-advanced/02-distributed-transactions-saga-2pc.md) · [CDC/outbox](../12-distributed-systems-advanced/06-gossip-quorum-crdt-and-cdc.md) · [Resiliency patterns](../11-reliability-resiliency-security/02-resiliency-patterns.md) · [Payment system](./20-payment-system.md) · [Search engine](./27-search-engine.md) · [Ticket booking](./19-ticket-booking-bookmyshow.md) · [Notification system](./09-notification-system.md) · LLD: [Online shopping cart](../../LLD/06-lld-problems/29-online-shopping-cart.md)

**External sources**
- [Amazon Dynamo paper (DeCandia et al., SOSP 2007)](https://www.allthingsdistributed.com/files/amazon-dynamo-sosp2007.pdf) — shopping-cart motivated design
- [Amazon Builders' Library](https://aws.amazon.com/builders-library/) — timeouts/retries/backoff, avoiding fallback, static stability
- [microservices.io: Saga](https://microservices.io/patterns/data/saga.html) · [Transactional outbox](https://microservices.io/patterns/data/transactional-outbox.html)
- [Elasticsearch guide](https://www.elastic.co/guide/index.html)
- [ByteByteGo system-design-101](https://github.com/ByteByteGoHq/system-design-101) · [system-design-primer](https://github.com/donnemartin/system-design-primer)
