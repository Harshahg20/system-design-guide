# Design a Payment System (Stripe / PayPal-style Payment Gateway)

> **Difficulty:** Hard · **Frequently reported at:** Stripe, PayPal, Amazon, Uber, Airbnb, Razorpay, PhonePe (a staple of Alex Xu Vol. 2, Hello Interview and ByteByteGo lists) · **Time budget:** 45 min
> **Roadmap topics exercised:** [Idempotent operations](../07-asynchronism/04-idempotent-operations.md), [Transactions](../05-databases/07-transactions-and-isolation.md), [Sagas](../12-distributed-systems-advanced/02-distributed-transactions-saga-2pc.md), [Message queues](../07-asynchronism/01-message-queues.md), [Resiliency patterns](../11-reliability-resiliency-security/02-resiliency-patterns.md), [Security patterns](../11-reliability-resiliency-security/03-security-patterns.md)

## 1. Problem statement & clarifying questions

Design the backend for **accepting payments on behalf of merchants** (e.g. an e-commerce checkout): collect from a customer's card/bank/wallet via external **Payment Service Providers (PSPs)** / card networks, record money movement correctly, handle failures/retries/refunds, and pay out merchants.

**Ask:**
- *Are we the PSP/gateway (like Stripe) or the merchant integrating PSPs?* (assume we're the **payment service** inside a large merchant, orchestrating several PSPs; discuss gateway differences)
- *Methods:* cards, bank transfer/UPI, wallets? (cards + redirect-based methods)
- *Flows:* pay-in only, or also payouts/refunds/chargebacks/subscriptions? (pay-in, refund, payouts at high level)
- *Scale:* transactions/day, peak, currencies? (1M orders/day, peak 10× on sales)
- *Correctness bar:* **never charge twice, never lose money records**; latency secondary (seconds acceptable).
- *Compliance:* PCI DSS — do we store card numbers? (no: tokenise via PSP/vault)
- *Out of scope:* fraud ML internals (mention), tax, invoicing.

## 2. Requirements

**Functional**
1. Create a payment for an order; authorize and capture (immediately or later); support 3-D Secure / redirects.
2. Receive asynchronous results (webhooks) and report status to merchant/order service.
3. Refunds (full/partial), voids, chargebacks/disputes tracking.
4. Immutable **ledger** of all money movements; merchant balances, payouts/settlement.
5. **Reconciliation** against PSP/bank statements.

**Non-functional**
| Property | Target |
|---|---|
| Correctness | **Exactly-once *effect***: no double charge / double refund, no lost payment |
| Durability | No acknowledged payment state ever lost (synchronous replication, WAL, backups) |
| Consistency | Strong within the ledger/payment aggregate; eventual between services |
| Availability | 99.99% to *accept* payment requests; degrade with fallback PSPs; never ack unless durably recorded |
| Latency | p99 < 2–3 s end-to-end (dominated by PSP round trip ~ 300 ms–2 s) |
| Auditability | Every state change traceable; append-only records; 7+ years retention |
| Security | PCI DSS scope minimisation, encryption, tokenisation, least privilege |

## 3. Capacity estimation

```
Orders/day                   = 1M ; avg QPS = 1M / 86,400 ≈ 12/s ; peak (sale, ×10–20) ≈ 120–250 TPS
Payment API calls (incl. retries, status polls, webhooks) ≈ 5× → ~1,000 req/s peak
Payment rows                 = 1M/day × ~2 KB (payment + attempts + events) = 2 GB/day ≈ 730 GB/yr
Ledger entries               = each payment → ~4–6 entries (customer-liability, PSP-receivable, fee, merchant payable…) × 100 B
                             = 1M × 5 × 100 B = 500 MB/day ≈ 180 GB/yr
Webhook/events               = 3 per payment → 3M/day ≈ 35/s
Idempotency keys             = 1M/day × 200 B = 200 MB/day ; keep 24h–7d hot → ~1.4 GB (Redis-sized; durable copy in DB)
```
Throughput is modest by internet standards — **correctness, not scale, is the hard part**. A sharded relational DB (shard by `merchant_id` or `payment_id`) with synchronous replicas handles this easily. Scale thinking: Stripe-scale peaks (Black Friday) are thousands of TPS, still OLTP-sized.

## 4. API design

```http
POST /v1/payments
Authorization: Bearer <merchant_api_key>
Idempotency-Key: 8a1c0d9e-4b2f-4c1b-a1f6-0a8d1e3f9b77          # REQUIRED on all POSTs that move money
{ "orderId": "ord_123", "amount": 49900, "currency": "INR",
  "paymentMethodToken": "pm_tok_9Qz",          # tokenised by vault; we never see PAN
  "capture": true, "returnUrl": "https://shop/return", "metadata": {"cart":"..."} }
→ 201 { "paymentId":"pay_8f3", "status":"REQUIRES_ACTION|PROCESSING|SUCCEEDED|FAILED", "nextAction": {"type":"redirect","url":"..."} }
→ 409 { "error":"IDEMPOTENCY_KEY_REUSED_WITH_DIFFERENT_PARAMS" }       # same key, different body
→ 200 (replay) same response as the first request for same key+body

GET  /v1/payments/{id}                           → status, attempts, amount, refunds[]
POST /v1/payments/{id}/capture      {amount}     (auth-then-capture flow)
POST /v1/payments/{id}/refunds      {amount, reason}     Idempotency-Key required
POST /v1/payments/{id}/cancel                   (void authorization)
POST /v1/webhooks/{psp}                          PSP → us (signature verified, idempotent by event id)
# Merchant-facing events (outbound webhooks, at-least-once, signed, retried with backoff):
payment.succeeded | payment.failed | refund.succeeded | dispute.opened ...
```
**Idempotency contract:** same key + same payload ⇒ same result (even if the first call is still in flight → block or return 409/processing); same key + different payload ⇒ error. Keys expire after 24 h (Stripe) – long enough for retry windows. See [idempotent operations](../07-asynchronism/04-idempotent-operations.md).

## 5. Data model

**Relational (ACID), sharded by `merchant_id`** (keeps a merchant's data & ledger co-located; hot merchants handled via sub-sharding). Money is stored as **integer minor units** + currency code, never floats.

```sql
payment(
  payment_id      VARCHAR PK,          -- ulid/snowflake
  merchant_id     BIGINT, order_id VARCHAR, amount BIGINT, currency CHAR(3),
  status          ENUM('CREATED','REQUIRES_ACTION','PROCESSING','AUTHORIZED','SUCCEEDED','FAILED','CANCELLED','PARTIALLY_REFUNDED','REFUNDED','DISPUTED'),
  psp             VARCHAR, psp_reference VARCHAR UNIQUE NULL,
  version         INT,                 -- optimistic concurrency for state transitions
  created_at, updated_at,
  UNIQUE (merchant_id, order_id)       -- one payment intent per order (idempotent business key)
);  -- shard key: merchant_id

payment_attempt(attempt_id PK, payment_id, psp, request_hash, psp_request_id, status, error_code, started_at, finished_at);
payment_event(event_id PK, payment_id, type, payload JSON, created_at);        -- append-only audit log (event sourcing flavour)

idempotency_key(
  merchant_id BIGINT, idem_key VARCHAR, request_hash CHAR(64),
  response_code INT NULL, response_body JSON NULL, status ENUM('IN_PROGRESS','DONE'),
  payment_id VARCHAR NULL, locked_until TIMESTAMP, created_at,
  PRIMARY KEY (merchant_id, idem_key)
);

-- Double-entry ledger (immutable, append-only)
ledger_account(account_id PK, owner_type ENUM('MERCHANT','CUSTOMER','PSP','PLATFORM_FEE','CLEARING'), owner_id, currency, type ENUM('ASSET','LIABILITY','REVENUE','EXPENSE'));
ledger_transaction(txn_id PK, payment_id, kind ENUM('CHARGE','REFUND','FEE','PAYOUT','ADJUSTMENT'), created_at, idem_ref UNIQUE);
ledger_entry(entry_id PK, txn_id, account_id, direction ENUM('DEBIT','CREDIT'), amount BIGINT CHECK(amount>0), currency, created_at);
-- invariant (enforced in app + checked by auditor job): for every txn_id: SUM(debits) = SUM(credits)
-- balances = derived (SUM) with periodic snapshots/materialised balance rows, never UPDATE of entries
```

## 6. High-level architecture

```mermaid
flowchart LR
  M[Merchant / Checkout] -->|POST /payments + Idempotency-Key| GW[API Gateway: authN, rate limit]
  GW --> PS[Payment Service - orchestrator]
  PS --> IDEM[(Idempotency store)]
  PS --> PDB[(Payment DB - sharded, sync replicas)]
  PS --> RISK[Risk / Fraud service]
  PS --> VAULT[Token Vault - PCI scope]
  PS --> ROUTER[PSP Router: cost, success rate, fallback]
  ROUTER --> PSP1[PSP A]
  ROUTER --> PSP2[PSP B]
  PSP1 -->|webhook| WH[Webhook Receiver] --> PS
  PSP2 -->|webhook| WH
  PS --> OUTBOX[(Transactional outbox)] --> K[[Kafka: payment-events]]
  K --> LEDGER[Ledger Service]
  LEDGER --> LDB[(Ledger DB - double entry)]
  K --> NOTIFY[Merchant webhooks / notifications]
  K --> RECON[Reconciliation Service]
  RECON --> PSPFILES[(PSP settlement files / bank statements)]
  RECON --> LDB
  K --> PAYOUT[Payout / Settlement Service] --> BANK[Bank rails]
  PS --> TIMER[Scheduler: retries, expiries, status polling]
```

**Charge flow**
1. **Idempotency gate:** `INSERT idempotency_key (merchant, key, request_hash, status=IN_PROGRESS)`; if exists → compare hash; if DONE return stored response; if IN_PROGRESS return 409/wait.
2. Create `payment(status=CREATED)` + `payment_event` in the **same transaction**.
3. Risk check → select PSP via router → call PSP with *our* `payment_id`/attempt id as the PSP's idempotency key.
4. PSP responds synchronously (success/decline) or async (3DS redirect, pending) → update `payment` (CAS on `version`), write events + **outbox** row in same txn.
5. Ledger consumer posts double-entry transaction (idempotent on `txn idem_ref = payment_id+kind`).
6. Webhook arrives later → dedupe by PSP event id → reconcile state (monotonic state machine: ignore stale transitions).
7. Merchant webhook sent (retries); order service marks order paid.

## 7. Deep dives

### 7.1 Idempotency and exactly-once *effect*

**Why needed.** Networks fail *after* the PSP charged but *before* we got the response. The client retries; without idempotency → double charge. True exactly-once delivery is impossible; we get **at-least-once delivery + idempotent consumers = exactly-once effect**.

**Layers of idempotency**
1. **Client → us:** `Idempotency-Key` (UUID per *user intent*, generated before the first attempt and reused on every retry). Stored with `request_hash`.
2. **Us → PSP:** pass a deterministic idempotency key (e.g. `payment_id:attempt_n`) so PSP dedupes our own retries. (Stripe, Adyen, Razorpay all support it.)
3. **PSP → us (webhooks):** dedupe by `event_id`; handlers are idempotent (state-machine transitions that only move forward).
4. **Internal consumers (ledger, notifications):** dedupe by `(event_id)` / unique constraints: `ledger_transaction.idem_ref UNIQUE`.

**Implementation sketch**
```text
def create_payment(merchant, key, body):
    h = sha256(canonical(body))
    row = db.insert_if_absent("idempotency_key", pk=(merchant, key),
                              request_hash=h, status="IN_PROGRESS", locked_until=now()+30s)
    if not row.created:
        existing = db.get("idempotency_key", (merchant, key))
        if existing.request_hash != h: raise Conflict("key reused with different params")
        if existing.status == "DONE": return existing.response          # replay
        if existing.locked_until > now(): raise InProgress()            # 409, client retries later
        # else: previous worker died mid-flight -> recover (resume from payment state, don't re-charge blindly)
    with db.transaction():
        pay = db.insert("payment", ..., status="CREATED")
        db.insert("payment_event", ...)
    result = psp.charge(idempotency_key=f"{pay.id}:1", ...)             # PSP dedupes
    with db.transaction():
        db.cas_update("payment", pay.id, expect_version=0, status=map(result))
        db.update("idempotency_key", (merchant, key), status="DONE", response=...)
        db.insert("outbox", event=...)
    return response
```
**Recovery for crashed in-flight requests:** a request that died after calling the PSP leaves `payment.status=PROCESSING` with attempt recorded. A **recovery job** queries PSP by our reference (`GET charge by idempotency key/metadata`) → resolves to SUCCEEDED/FAILED. *Never* "retry as a new charge" before asking the PSP.

**Timeouts are *unknown* outcomes**, not failures: model status `PROCESSING/UNKNOWN`, resolve by polling + webhooks + reconciliation; surface "pending" to the user.

### 7.2 Double-entry ledger

**Principle (accounting):** every movement is a transaction of ≥2 entries; **Σ debits = Σ credits**; entries are **immutable**; corrections are new compensating transactions. Balances are *derived*.

Example: customer pays ₹499, platform fee ₹20, PSP fee ₹10 (deducted by the PSP at settlement).

**Txn 1 — charge succeeds**
| Account | Debit | Credit |
|---|---|---|
| PSP receivable (asset: money the PSP owes us) | 499.00 | |
| Merchant payable (liability) | | 479.00 |
| Platform fee revenue | | 20.00 |
| **Totals** | **499.00** | **499.00** |

**Txn 2 — PSP settles T+2 (net of its fee)**
| Account | Debit | Credit |
|---|---|---|
| Bank (asset) | 489.00 | |
| PSP fee expense | 10.00 | |
| PSP receivable | | 499.00 |
| **Totals** | **499.00** | **499.00** |

(Real chart-of-accounts design varies; the point is that **every rupee has a source and a destination** and each transaction balances.)
Refund: reverse entries (merchant payable debited, PSP receivable credited when refund settles) — never delete.

**Why not a `balance` column updated in place?** Lost updates under concurrency, no audit trail, can't answer "why is the balance X", can't rebuild/verify. Ledger gives auditability and lets reconciliation prove correctness. Performance: maintain **materialised balances** updated in the same DB transaction (or periodic snapshots + incremental sums); guard overdraft with conditional updates `WHERE balance >= :amt`.

**Atomicity:** entries of one ledger transaction are inserted in one DB transaction (same shard — hence shard ledger by `merchant_id`/account owner; cross-shard transfers → two-leg posting with a **clearing account** + saga, or a dedicated ledger DB, e.g. TigerBeetle/Square Books style). See [wallet/UPI](./21-digital-wallet-upi.md) for the same problem in a transfer setting.

**Money rules:** integers in minor units; store currency; explicit rounding rules; FX as separate entries with rate snapshot.

### 7.3 PSP integration, routing and the payment state machine

```mermaid
stateDiagram-v2
  [*] --> CREATED
  CREATED --> REQUIRES_ACTION: 3DS / redirect needed
  REQUIRES_ACTION --> PROCESSING: customer completed
  CREATED --> PROCESSING: sent to PSP
  PROCESSING --> AUTHORIZED: auth ok (capture later)
  PROCESSING --> SUCCEEDED: captured
  PROCESSING --> FAILED: declined / error
  AUTHORIZED --> SUCCEEDED: capture
  AUTHORIZED --> CANCELLED: void
  SUCCEEDED --> PARTIALLY_REFUNDED
  PARTIALLY_REFUNDED --> REFUNDED
  SUCCEEDED --> REFUNDED
  SUCCEEDED --> DISPUTED: chargeback
  PROCESSING --> PROCESSING: unknown outcome (timeout) -> poll
```
- **Monotonic transitions only** (guarded by `version` CAS and allowed-transition table) so out-of-order webhooks can't regress state.
- **PSP router:** pick PSP by method/region/cost/**real-time success rate**; on soft failure (timeout, 5xx) → retry same PSP with same idem key; on hard decline do **not** retry another PSP (customer may be double-charged if first actually succeeded → only fail over after confirming first attempt's final status). Circuit breaker per PSP ([resiliency patterns](../11-reliability-resiliency-security/02-resiliency-patterns.md)); bulkheads per PSP.
- **Retries:** exponential backoff + jitter, bounded; retry only on idempotent-safe/ambiguous errors; different handling for "insufficient funds" (don't retry) vs "network error" (retry).
- **Sync vs async:** card auth is sync (<2 s) but UPI/netbanking/3DS are async — design API as *payment intent* with status polling + webhooks, not a single blocking call.
- **PCI scope reduction:** card data collected by hosted fields/SDK straight to the PSP/vault → returns a **token**; our services never see PAN; vault isolated network, HSM-backed encryption, strict access.

### 7.4 Reconciliation (catching what idempotency and retries miss)

Three-way match between **our payments**, **our ledger**, and **external truth** (PSP settlement/reports, bank statements):
1. Daily (or intraday) ingest PSP settlement files / API reports.
2. Match by `psp_reference`/our reference + amount + currency.
3. Classify: ✅ matched; ❌ in PSP not in ours (missed webhook/lost response → create payment/ledger entry); ❌ in ours not in PSP (phantom success → investigate/reverse); ⚠️ amount mismatch (fees, FX); ⏳ timing difference (settlement lag T+1/T+2).
4. Auto-fix well-understood classes; queue the rest for ops with full audit trail; **alert on unreconciled value over threshold**.
5. Internal invariants: ledger entries sum to zero per txn; Σ merchant payables = Σ amounts captured − refunds − payouts.

Reconciliation is *the safety net* that makes an at-least-once, eventually consistent system trustworthy; mention it unprompted.

### 7.5 Payouts/settlement (brief)
Merchant payable accumulates in ledger; scheduled payout job (T+2) selects `payable − reserves/holds (for chargebacks)`, creates payout instruction (idempotent, unique `(merchant, period)`), submits to bank rail (ACH/NEFT/IMPS/SEPA), listens for result, posts ledger entry. Failure → retry, hold funds, notify.

## 8. Scaling, bottlenecks & failure modes

| Failure | Consequence | Mitigation |
|---|---|---|
| Timeout after PSP charged | Customer charged, we show failure | Treat as UNKNOWN; resolve via PSP lookup / webhook / recon; idempotency key prevents duplicates on retry |
| Duplicate client request (double-click, retry) | Double charge | `Idempotency-Key` + unique `(merchant, order_id)` |
| Duplicate/out-of-order webhook | Double-credit / state regression | Dedupe by event id, monotonic state machine, idempotent ledger posting |
| Service crash between DB write and event publish | Lost/duplicate events | Transactional **outbox** + at-least-once relay; idempotent consumers |
| PSP outage | Payment failures | Circuit breaker, router failover for *new* payments, queue pending, status page |
| DB primary failure | Lost writes? | Sync replication (RPO 0) + automatic failover; ack only after commit |
| Hot merchant (flash sale) | Hot shard | Sub-shard by order id; queue; scale vertically; rate limit |
| Poison webhook | Consumer stuck | DLQ + alert + replay tooling |
| Clock skew | Ordering confusion | Use DB-generated sequences/versions, not wall-clock ordering |
| Secrets/PAN leak | PCI breach | Tokenisation, minimal scope, field-level encryption, no PAN in logs |
| Reconciliation drift | Money mismatch | Daily/hourly recon, alerts, runbooks |
| Replay attack on webhooks | Fake success | Signature verification (HMAC), timestamp tolerance, allowlist IPs |

**10×:** DB write throughput (shard more by merchant/payment id; batch ledger writes; move ledger to purpose-built store); PSP rate limits (multi-PSP, queueing); recon file sizes (stream processing).

## 9. Trade-offs & alternatives

| Decision | A | B | Pick |
|---|---|---|---|
| Delivery semantics | Exactly-once (myth) | At-least-once + idempotency | Latter |
| Source of truth | Mutable balances | Immutable double-entry ledger | Ledger (+ materialised balances for speed) |
| Sync vs async API | Blocking charge | Payment intent + webhooks/polling | Intent model (3DS/UPI require async) |
| Distributed txn | 2PC across services/PSP | Saga + outbox + recon | Saga (PSP can't join 2PC) |
| Consistency | Eventual everywhere | Strong within payment+ledger shard | Strong in aggregate; eventual across services |
| PSP failover | Immediate on any error | Only after resolving ambiguity | Resolve first, then fail over |
| Idempotency store | Redis only | DB (unique key) | DB authoritative (Redis cache optional) — lost keys = double charges |
| Build vs buy ledger | Custom on SQL | Specialised (TigerBeetle, Modern Treasury) | Custom SQL fine up to high scale; specialised for huge TPS |

## 10. Follow-up questions (with answers)

1. **How do you prevent a double charge?** Idempotency key from the client persisted atomically with the request hash, unique `(merchant, order)`, PSP-level idempotency key, CAS on payment state; ambiguous outcomes resolved by querying the PSP.
2. **What if the PSP call times out?** Mark `PROCESSING/UNKNOWN`; do not retry as a *new* charge; retry with the same PSP idempotency key or look it up; rely on webhook/polling; show "pending".
3. **Why a double-entry ledger?** Auditability, invariants (Σ debits = Σ credits), immutability, ability to rebuild and reconcile balances; prevents lost-update bugs of in-place balance updates.
4. **How do you deliver webhooks to merchants reliably?** At-least-once with exponential backoff (hours/days), signed payloads with timestamp, unique event id for merchant-side dedupe, dashboard replay, DLQ.
5. **How do you handle refunds idempotently and safely?** Refund has its own idempotency key and unique constraint `(payment_id, refund_idem)`; guard `refunded_total + amount ≤ captured` via conditional update in one transaction; ledger reversal entries.
6. **Authorization vs capture?** Auth reserves funds (hotels/marketplaces ship later); capture settles within a window (~7 days). Void cancels an auth. Model with `AUTHORIZED` state and a capture deadline timer.
7. **How do you ensure PCI compliance?** Tokenisation at client/hosted fields, vault isolation, encryption (KMS/HSM), no PAN in logs/DB, network segmentation, audit.
8. **How do you choose between PSPs?** Router using static rules (method, currency, region) + dynamic metrics (auth success rate, latency, fees), A/B tests; cascade on *soft* failures only after confirming the first attempt's final state.
9. **Where does 2PC/Saga fit?** Order, payment, inventory are separate services; use saga with compensations (refund, restock) and outbox for reliable events; see [saga](../12-distributed-systems-advanced/02-distributed-transactions-saga-2pc.md).
10. **How do you reconcile?** Match internal ledger vs PSP settlement report vs bank statement daily; classify differences; auto-correct and alert; the safety net for lost webhooks.
11. **How would you scale the DB?** Shard by `merchant_id` (or payment_id) with sync replicas; keep each payment's rows + ledger entries in one shard for local ACID; read replicas for dashboards; archive to warehouse.
12. **Chargebacks?** PSP webhook `dispute.opened` → state `DISPUTED`, ledger moves funds to a dispute-hold account, evidence submission workflow with deadlines; outcome posts win/loss entries.

## 11. Level calibration

| Level | Signals |
|---|---|
| **Mid** | Payment table, calls PSP, webhook updates status, retries; knows idempotency exists. |
| **Senior** | Idempotency design across all layers (client, PSP, webhook, consumers) with request-hash; payment state machine; outbox; ledger with double entry; unknown-outcome handling; reconciliation; PCI tokenisation; shard by merchant. |
| **Staff** | Treats money correctness as invariants with proofs and monitors (recon, ledger zero-sum checks), PSP router with failure semantics (don't cascade before resolving ambiguity), operational tooling (replay, DLQ, runbooks), cross-region/RPO=0 decisions, compliance scope design, ledger architecture trade-offs (build vs specialised), org/process (dual control, audits). |

## 12. Pitfalls / red flags

- ❌ Using floats for money.
- ❌ "Retry the charge" on timeout without idempotency / without checking PSP.
- ❌ Idempotency key stored only in a cache that can evict/fail over.
- ❌ Updating a balance column without an immutable ledger/audit trail.
- ❌ Assuming exactly-once delivery from Kafka/webhooks.
- ❌ Distributed transaction including the PSP (2PC with an external party).
- ❌ Trusting the redirect/browser to confirm payment (use server-side PSP result).
- ❌ Logging card data; storing PAN.
- ⚠️ No reconciliation story — a red flag in any money system.

## 13. Roadmap concepts used (cross-links) & sources

**In this repo:** [Idempotent operations](../07-asynchronism/04-idempotent-operations.md) · [Transactions & isolation](../05-databases/07-transactions-and-isolation.md) · [Saga/2PC](../12-distributed-systems-advanced/02-distributed-transactions-saga-2pc.md) · [CDC & outbox](../12-distributed-systems-advanced/06-gossip-quorum-crdt-and-cdc.md) · [Message queues](../07-asynchronism/01-message-queues.md) · [Resiliency patterns](../11-reliability-resiliency-security/02-resiliency-patterns.md) · [Security patterns](../11-reliability-resiliency-security/03-security-patterns.md) · [Sharding](../05-databases/04-sharding-and-partitioning.md) · [Digital wallet / UPI](./21-digital-wallet-upi.md) · [E-commerce](./22-ecommerce-amazon.md) · [Ticket booking](./19-ticket-booking-bookmyshow.md) · LLD: [Digital wallet](../../LLD/06-lld-problems/22-digital-wallet.md)

**External sources**
- [Stripe blog: Designing robust and predictable APIs with idempotency](https://stripe.com/blog/idempotency) · [Stripe API: Idempotent requests](https://docs.stripe.com/api/idempotent_requests)
- [Airbnb Engineering: Avoiding Double Payments in a Distributed Payments System](https://medium.com/airbnb-engineering/avoiding-double-payments-in-a-distributed-payments-system-2981f6b070bb)
- [Square: Books, an immutable double-entry accounting database service](https://developer.squareup.com/blog/books-an-immutable-double-entry-accounting-database-service/)
- [Modern Treasury: Accounting for Developers](https://www.moderntreasury.com/journal/accounting-for-developers-part-i)
- [microservices.io: Transactional outbox](https://microservices.io/patterns/data/transactional-outbox.html) · [Saga](https://microservices.io/patterns/data/saga.html)
- [PCI Security Standards Council](https://www.pcisecuritystandards.org/)
- [ByteByteGo system-design-101](https://github.com/ByteByteGoHq/system-design-101) · [system-design-primer](https://github.com/donnemartin/system-design-primer)
