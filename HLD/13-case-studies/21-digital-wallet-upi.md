# Design a Digital Wallet / UPI-style Payment System (Paytm / PhonePe / Google Pay)

> **Difficulty:** Hard · **Frequently reported at:** PhonePe, Paytm, Google Pay, Razorpay, Amazon Pay, PayPal, Stripe, Flipkart (commonly reported in India-focused and fintech loops; also in Alex Xu Vol. 2 "Digital Wallet" chapter) · **Time budget:** 45 min
> **Roadmap topics exercised:** [Transactions & isolation](../05-databases/07-transactions-and-isolation.md), [2PC vs Saga](../12-distributed-systems-advanced/02-distributed-transactions-saga-2pc.md), [Idempotency](../07-asynchronism/04-idempotent-operations.md), [Sharding](../05-databases/04-sharding-and-partitioning.md), [Consensus](../12-distributed-systems-advanced/01-consensus-paxos-raft.md), [Event sourcing](../10-cloud-design-patterns/02-data-management-patterns.md)
> **LLD sibling:** [Digital wallet (LLD)](../../LLD/06-lld-problems/22-digital-wallet.md) · **Related HLD:** [Payment system](./20-payment-system.md)

## 1. Problem statement & clarifying questions

Two related designs interviewers blend:
1. **Prepaid wallet** (Paytm Wallet, PayPal balance): users hold *our* balance; top-up from bank, pay merchants, send P2P.
2. **UPI-style instant bank-to-bank payments**: we are a **TPAP** (third-party app provider — PhonePe, GPay) on top of NPCI's switch; money moves between bank accounts; we don't hold the funds.

**Ask:**
- *Which model?* (cover both: ledger-based wallet core + NPCI flow for bank-linked pay)
- *Scale:* India UPI processes on the order of **hundreds of millions to >1B transactions/day** nationally (published monthly by NPCI); a single app at 30–50% market share → ~150–400M txns/day. Assume 100M txn/day for us.
- *Operations:* top-up (add money), P2P transfer, P2M (merchant) pay, refund, withdraw to bank, statements?
- *Consistency:* money never created/destroyed; no double debit; exactly-once effect.
- *Latency:* user-perceived < 2–5 s (UPI SLA target is few seconds end-to-end).
- *Regulatory:* KYC tiers, balance & transaction limits (RBI/NPCI), audit retention. Out of scope: fraud ML, rewards, credit lines.

## 2. Requirements

**Functional**
1. Register/link bank account via UPI handle (VPA like `name@bank`), set UPI PIN (PIN entered into the bank's/NPCI's secure CommonLibrary UI — **TPAP never sees the PIN**).
2. **Wallet:** add money, check balance, pay/transfer wallet→wallet, wallet→merchant, withdraw.
3. **UPI pay/collect:** send money to VPA/QR/phone, collect requests, check status, transaction history.
4. Refunds and reversals; dispute raising; notifications.
5. Limits: per-txn, daily, monthly caps by KYC level.

**Non-functional**
| Property | Target |
|---|---|
| Correctness | **Conservation of money**; each transfer atomic *in effect*; no negative balance (wallet) |
| Consistency | Strong for account/ledger state; transaction status eventually resolved across parties but never wrong |
| Availability | 99.95–99.99%; bank/NPCI partial outages are common → graceful handling |
| Latency | Wallet transfer < 500 ms; UPI p95 < 2–3 s |
| Durability | Zero loss of committed transactions; 7+ yr audit |
| Throughput | Peak ≈ 3–5× average (festival/salary-day; 10× during flash events) |
| Security | Device binding (SIM+device), PIN via bank-secured channel, tokenisation, HSM, signed/encrypted messages |

## 3. Capacity estimation

```
Transactions/day            = 100M
Average TPS                 = 100M / 86,400 ≈ 1,160 TPS
Peak (×5)                   ≈ 6,000 TPS ; design headroom ×2 → 12k TPS
Ledger writes               = each wallet transfer = 2 entries (debit+credit) + 1 txn row → peak ~18–36k row writes/s
Record sizes                = txn row ~300 B; entries 2 × 100 B → ~500 B/txn → 50 GB/day ≈ 18 TB/yr (before replication, ×3 ≈ 55 TB/yr)
Hot storage                 = keep 13 months online (~20 TB) ; older → warehouse/cold (regulatory retention 7–10 yrs)
Users                       = 300M registered, 50M DAU; balance reads ≈ 10 per DAU per day = 500M/day ≈ 6k/s avg (cache!)
Idempotency/dedupe records  = 100M/day × 100 B = 10 GB/day, keep 7 days hot = 70 GB
Notifications/events        = 100M × ~3 = 300M/day ≈ 3.5k/s avg
Shard count                 : target ≤ 1–2k TPS per primary shard → at 12k TPS peak ≈ 8–12 shards min; plan 64 logical shards for growth
```
Insight: throughput is **moderate per shard** — design effort goes to **atomicity across two accounts** (which may be on different shards) and to **resolving uncertain outcomes with external parties**.

## 4. API design

```http
POST /v1/wallet/topups              Idempotency-Key: ...   { "amount": 50000, "currency":"INR", "source":"UPI|CARD|NETBANKING" } → 202 { txnId, status:"PENDING", nextAction }
POST /v1/wallet/transfers           Idempotency-Key: ...   { "toWalletId":"w_9", "amount": 12000, "note":"dinner" }          → 200|202 { txnId, status:"SUCCESS|PENDING|FAILED" }
POST /v1/upi/pay                    Idempotency-Key: ...   { "payerVpa":"a@psp", "payeeVpa":"b@bank", "amount": 25000, "upiPinBlob":"<encrypted by bank lib>", "deviceId":"..." }
POST /v1/upi/collect                { "payeeVpa":"me@psp", "payerVpa":"you@bank", "amount": ..., "expiry": "..." }
GET  /v1/transactions/{txnId}       → { status, timeline:[...], rrn:"...", failureReason }      # RRN = NPCI retrieval reference no.
GET  /v1/wallet/balance             → { available: 1250000, held: 0, currency:"INR", asOf }
GET  /v1/wallet/statement?cursor=...&limit=50   → keyset pagination on (created_at, txn_id)
POST /v1/transactions/{id}/refund   Idempotency-Key: ...
Webhooks/callbacks (from NPCI/PSP bank/PG): POST /internal/npci/callback   (signed XML/JSON, deduped by txn id + RRN)
```
Amounts are integer **paise**. `txnId` is client-visible, `Idempotency-Key` prevents double submit on flaky mobile networks; status API is the source for the app's polling/push updates.

## 5. Data model

**Core principle:** an **immutable double-entry ledger** is the source of truth; `wallet.balance` is a *derived/cached* value updated atomically with entries.

```sql
wallet_account(
  account_id   BIGINT PK,         -- shard key (hash)  [consistent hashing to logical shards]
  user_id      BIGINT, kyc_level TINYINT, currency CHAR(3),
  balance      BIGINT NOT NULL CHECK (balance >= 0),   -- paise; derived cache, updated in same txn as entries
  held_amount  BIGINT NOT NULL DEFAULT 0,               -- reservations
  version      BIGINT, status ENUM('ACTIVE','FROZEN','CLOSED'),
  daily_spent  BIGINT, daily_reset_at DATE                -- limit counters (or separate table)
);

transfer(                           -- the business transaction (saga/state-machine row)
  txn_id       VARCHAR PK, idem_key VARCHAR UNIQUE, type ENUM('P2P','P2M','TOPUP','WITHDRAW','REFUND','UPI_PAY'),
  from_account BIGINT, to_account BIGINT, amount BIGINT,
  status       ENUM('INITIATED','DEBITED','CREDITED','SUCCESS','FAILED','REVERSING','REVERSED','UNKNOWN'),
  external_ref VARCHAR NULL /* RRN/UPI txn id */, failure_code VARCHAR,
  created_at, updated_at
);   -- keyed by txn_id; lives on the *initiator's* shard

ledger_entry(                       -- append-only
  entry_id BIGINT PK, txn_id VARCHAR, account_id BIGINT, direction ENUM('DR','CR'), amount BIGINT, balance_after BIGINT,
  created_at TIMESTAMP,
  UNIQUE (txn_id, account_id, direction)          -- idempotent posting: replay cannot double-post
);  -- partition by account_id; secondary index (account_id, created_at DESC) for statements

limit_usage(account_id, window ENUM('DAY','MONTH'), window_start, used BIGINT, PRIMARY KEY(account_id, window, window_start));
outbox(id, aggregate_id, type, payload, created_at, published BOOL);       -- transactional outbox → Kafka
```
**Partition key = `account_id`**: balance check + debit for one account is single-shard ACID. A transfer touching two accounts on different shards is the core challenge (deep dive 7.1). System/clearing accounts (`PLATFORM_FLOAT`, `NPCI_SETTLEMENT`, `FEE`) are hot → sharded into N sub-accounts to avoid single-row hotspot (`balance` of float account spread over e.g. 64 rows, summed on read).

## 6. High-level architecture

```mermaid
flowchart LR
  APP[Mobile app: device-bound, SDK] --> GW[API Gateway: authN, device check, rate limit]
  GW --> TS[Transaction Service - orchestrator / state machine]
  TS --> IDEM[(Idempotency + transfer table)]
  TS --> LIM[Limits and Risk Service]
  TS --> WS[Wallet / Ledger Service]
  WS --> WDB[(Sharded Ledger DB by account_id)]
  TS --> UPIGW[UPI Gateway - TPAP integration]
  UPIGW -->|signed requests| PSPBANK[PSP bank / sponsor bank]
  PSPBANK <--> NPCI[NPCI UPI switch]
  NPCI <--> REMBANK[Remitter bank - debits payer]
  NPCI <--> BENBANK[Beneficiary bank - credits payee]
  NPCI -->|callbacks| UPIGW
  TS --> OB[(Outbox)] --> K[[Kafka: txn-events]]
  K --> NOTIF[Push/SMS notifications]
  K --> RECON[Reconciliation engine]
  K --> HIST[Statement / history store - read model]
  K --> FRAUD[Fraud / AML stream]
  RECON --> SETT[Settlement files from NPCI/banks]
  SCHED[Timers: status check, auto-reversal] --> TS
```

**Wallet P2P (same system):** App → Gateway → Transaction Service (idempotency check, limits) → Wallet Service executes the transfer atomically (single shard, or saga across shards) → events → notify both.

**UPI pay (TPAP view — simplified NPCI "pay" flow)**
1. App resolves payee VPA (via NPCI VPA validation) → shows name.
2. User enters amount and UPI PIN into the **secure PIN component** (NPCI Common Library): PIN encrypted on-device with keys so only the issuer bank can decrypt; TPAP backend carries an opaque blob.
3. TPAP → PSP bank → NPCI `ReqPay` (signed). NPCI routes **debit request to remitter bank**, which verifies PIN/balance and debits the payer account.
4. NPCI sends **credit request to beneficiary bank**; on success returns response; NPCI sends final `RespPay` (SUCCESS/FAILURE/**DEEMED/pending**) back through the PSP bank to TPAP; TPAP updates state, notifies user.
5. If response lost/timeout → TPAP calls `ReqCheckTxn`/status API (using txn id / RRN) with backoff; unresolved → state `PENDING/DEEMED`; **NPCI's settlement files & dispute (T+1) are the final authority** (reconciliation, auto-reversal for debit-without-credit).

## 7. Deep dives

### 7.1 Atomic transfer: single shard, 2PC, or saga?

Goal: debit A and credit B atomically, A and B possibly on different shards.

**Option 0 — Co-locate (best when possible):** if both accounts are on the same shard → one local ACID transaction.
```sql
BEGIN;
UPDATE wallet_account SET balance = balance - :amt, version = version + 1
 WHERE account_id = :A AND balance >= :amt AND status='ACTIVE';     -- conditional: prevents overdraft, no read-modify-write race
-- rows_affected must be 1, else ROLLBACK (insufficient funds)
UPDATE wallet_account SET balance = balance + :amt WHERE account_id = :B AND status='ACTIVE';
INSERT INTO ledger_entry (txn_id, account_id, direction, amount, ...) VALUES (:t,:A,'DR',:amt,...), (:t,:B,'CR',:amt,...);  -- UNIQUE makes this idempotent
UPDATE transfer SET status='SUCCESS' WHERE txn_id=:t;
INSERT INTO outbox ...;
COMMIT;
```
(Lock ordering: always update lower account_id first to avoid deadlocks when A↔B transfers cross.)

**Option 1 — 2PC (XA) across shards:** coordinator prepares both shards then commits. Strong atomicity, but **blocking** (coordinator crash leaves locks held), latency of 2 round trips + fsyncs, poor availability, hot rows locked longer. Used inside some NewSQL systems with Raft-replicated participants (Spanner, CockroachDB, TiDB use 2PC *over consensus groups*, which fixes the blocking problem) — fine if you adopt such a DB.

**Option 2 — Saga (with a clearing/escrow step):** typical for sharded SQL wallets and for anything involving external parties.
```
Step 1 (shard of A):  DEBIT A → move funds to ESCROW (txn row = DEBITED), write entries + outbox [local ACID]
Step 2 (shard of B):  CREDIT B from ESCROW (idempotent on txn_id) [local ACID]
Step 3:               mark SUCCESS
Compensation if Step 2 permanently fails (B closed/frozen): REVERSE → credit A back from escrow (txn → REVERSED)
```
Each step is **idempotent** (unique `(txn_id, account, direction)`), persisted state-machine row + outbox/Kafka to drive the next step; a **recovery scheduler** scans transfers stuck in `DEBITED` > N seconds and drives them forward/back. Money is always in exactly one place: A, escrow, or B — **conservation invariant** holds at every commit. Intermediate state visible (A debited, B not yet) for milliseconds → acceptable; show "processing".

**Option 3 — Single-leader ledger service/TigerBeetle-style:** push the double-entry primitive (two-phase *pending → posted/voided* transfers) into one specialised high-throughput replicated state machine (millions of TPS on one cluster) → eliminates cross-shard problem for the hot path.

| | Co-locate | 2PC | Saga + escrow | Specialised ledger |
|---|---|---|---|---|
| Atomicity | ACID | ACID (blocking) | Eventual w/ compensation, conservation holds | ACID within cluster |
| Latency | Lowest | Highest | Medium (async steps) | Low |
| Availability | High | Lower | High | High (Raft) |
| Complexity | Low | Medium–High | High (state machines, recovery) | Adopt new store |
| Use | P2P within shard, same-user wallets | NewSQL internally | Cross-shard, external parties (UPI, bank) | Very high TPS cores |

**Preventing overdraft & double-spend:** conditional `UPDATE ... WHERE balance >= amt` (compare-and-set), never `SELECT` then `UPDATE` without a lock; or `SELECT ... FOR UPDATE`; or optimistic `version`. For hot merchant accounts receiving thousands of credits/s: **don't update a single row per credit** — batch credits (aggregate in memory/Kafka micro-batches → one update per 100 ms), or write only ledger entries and compute balance lazily/with sharded sub-balances.

### 7.2 Idempotency, retries and UNKNOWN outcomes (UPI/NPCI reality)

- Mobile networks drop responses: every money-moving call has a client **idempotency key** → `transfer.idem_key UNIQUE`; replays return the existing transfer.
- External calls (bank/NPCI) are **at-least-once with unknown outcomes**: after a timeout the debit may or may not have happened. Rules: 
  1. Persist `transfer` (INITIATED) **before** calling out; include our `txn_id` as the NPCI transaction id (NPCI de-dupes on txn id).
  2. On timeout → state `UNKNOWN/PENDING`; schedule **status checks** (`CheckTxnStatus`) with backoff (e.g., 5 s, 15 s, 1 m, 5 m …) — **never** treat timeout as failure and never re-submit with a new txn id.
  3. If status says SUCCESS → post ledger entries/notify; FAILURE → release hold; "no record" after window → fail & reverse; ambiguity → wait for NPCI settlement file.
  4. **Debit-but-no-credit** cases are handled by auto-reversal initiated by NPCI/remitter bank (and TPAP raises/handles disputes); our reconciliation matches RRN/txn id against NPCI's reports and corrects state.
- **Webhook/callback handling:** verify signature, dedupe by `(txn_id, event type)`, apply only forward-moving transitions; return 200 quickly then process async.
- **Wallet top-up from UPI/cards** is itself a payment-in flow handled exactly like [payment system](./20-payment-system.md): wallet is credited only after *confirmed* external success.

### 7.3 Limits, KYC and risk controls

- **Wallet limits** (RBI PPI rules): KYC-lite wallets have lower balance/monthly caps than full-KYC; **UPI** has per-transaction and per-day (e.g. ₹1 lakh typical, higher for specific categories) and per-bank limits set by NPCI/banks — treat the numbers as configurable policy, not constants.
- **Enforcement point:** inside the same transaction that debits (so concurrent requests can't bypass): `UPDATE limit_usage SET used = used + :amt WHERE account_id=:a AND window='DAY' AND window_start=:d AND used + :amt <= :cap` → 0 rows ⇒ limit exceeded. On later failure/reversal, decrement (compensating).
- **Velocity/fraud rules:** device binding (SIM + device fingerprint), new-payee cool-offs, first-time large-amount holds, mule-account graph detection, streaming rules (Flink) over Kafka events; synchronous *lightweight* risk check in path, heavy ML asynchronously (may freeze account/deferred settlement).
- **Collect-request abuse** (fraudulent collect requests): limits, expiry, user confirmation, per-payee caps.
- **Audit/AML:** immutable ledger, retained 7–10 yrs; suspicious transaction reports pipeline.

### 7.4 Balance reads, statements and hot accounts (brief)
- Balance = `wallet_account.balance` (authoritative, single-shard read; 6k/s trivial); cache with 1–2 s TTL only for *display*, never for authorisation.
- Statement/history = **read model** built from events (CQRS) in a wide-column/search store keyed `(account_id, created_at)`; eventual (seconds) lag acceptable.
- Hot accounts (large merchants, platform fee accounts): sub-account sharding, micro-batched credits, async settlement to merchant bank.

### 7.5 Runnable sketch: escrow saga with idempotent steps (SQLite stands in for two shards)

```python
import sqlite3
db = sqlite3.connect(":memory:")
db.executescript("""
CREATE TABLE wallet(account_id INTEGER PRIMARY KEY, balance INTEGER NOT NULL CHECK(balance >= 0));
CREATE TABLE transfer(txn_id TEXT PRIMARY KEY, src INTEGER, dst INTEGER, amount INTEGER, status TEXT);
CREATE TABLE ledger(txn_id TEXT, account_id INTEGER, direction TEXT, amount INTEGER, UNIQUE(txn_id, account_id, direction));
INSERT INTO wallet VALUES (1, 10000), (2, 500), (999, 0);   -- 999 = escrow account
""")

def step_debit(txn_id, src, amount):
    with db:
        row = db.execute("SELECT status FROM transfer WHERE txn_id=?", (txn_id,)).fetchone()
        if row: return row[0]                                   # replay -> same answer
        cur = db.execute("UPDATE wallet SET balance=balance-? WHERE account_id=? AND balance>=?", (amount, src, amount))
        if cur.rowcount != 1:                                    # conditional update = overdraft guard
            db.execute("INSERT INTO transfer VALUES (?,?,?,?,?)", (txn_id, src, None, amount, "FAILED")); return "FAILED"
        db.execute("UPDATE wallet SET balance=balance+? WHERE account_id=999", (amount,))
        db.execute("INSERT INTO ledger VALUES (?,?,?,?),(?,?,?,?)", (txn_id, src, "DR", amount, txn_id, 999, "CR", amount))
        db.execute("INSERT INTO transfer VALUES (?,?,?,?,?)", (txn_id, src, None, amount, "DEBITED")); return "DEBITED"

def step_credit(txn_id, dst):
    with db:
        amount, status = db.execute("SELECT amount, status FROM transfer WHERE txn_id=?", (txn_id,)).fetchone()
        if status == "SUCCESS": return "SUCCESS"                 # replayed callback -> no double credit
        db.execute("INSERT INTO ledger VALUES (?,?,?,?),(?,?,?,?)", (txn_id, 999, "DR", amount, txn_id, dst, "CR", amount))
        db.execute("UPDATE wallet SET balance=balance-? WHERE account_id=999", (amount,))
        db.execute("UPDATE wallet SET balance=balance+? WHERE account_id=?", (amount, dst))
        db.execute("UPDATE transfer SET status='SUCCESS', dst=? WHERE txn_id=?", (dst, txn_id)); return "SUCCESS"

total = lambda: db.execute("SELECT SUM(balance) FROM wallet").fetchone()[0]
print("total before:", total())
print(step_debit("t1", 1, 3000), step_debit("t1", 1, 3000))      # client retry is a no-op
print("mid-saga:", db.execute("SELECT * FROM wallet").fetchall(), "total:", total())
print(step_credit("t1", 2), step_credit("t1", 2))                # duplicate callback is a no-op
print("final:", db.execute("SELECT * FROM wallet").fetchall(), "total:", total())
print("overdraft attempt:", step_debit("t2", 2, 99999))
```
Real output:
```text
total before: 10500
DEBITED DEBITED
mid-saga: [(1, 7000), (2, 500), (999, 3000)] total: 10500
SUCCESS SUCCESS
final: [(1, 7000), (2, 3500), (999, 0)] total: 10500
overdraft attempt: FAILED
```
Things to point out to the interviewer: (1) the **sum of all balances is constant at every commit** (the conservation invariant), including while money sits in escrow; (2) each step is a *local* transaction and safe to replay; (3) the overdraft guard is the `WHERE balance >= ?` conditional update, not a prior `SELECT`; (4) in production each step lives on its own shard and is driven by a durable state machine row + outbox event rather than a direct function call; (5) the compensation path (`REVERSING`) is the mirror image of step 1: move the escrow amount back to the sender with its own unique ledger keys.

### 7.6 Wallet top-up and bank withdrawal (the "edges" of the wallet)

- **Top-up (money in):** `INITIATED → PENDING_EXTERNAL → CREDITED`. The wallet is credited **only after** the external rail confirms success (UPI collect/pay, card auth+capture, netbanking). A webhook and a polling job both drive the transition; the ledger posting `Dr PSP/bank receivable, Cr wallet liability` has unique key `topup:{txn_id}`. If the user closes the app mid-payment, nothing is lost: the server-side state machine continues.
- **Withdrawal (money out):** `Dr wallet liability, Cr payout-in-transit` posted first (funds *reserved*, so the user cannot spend them twice); then an IMPS/UPI payout instruction is sent with our txn id; on success `Dr payout-in-transit, Cr bank`; on failure reverse the first entry. This reserve-then-send ordering is the safe one — sending first and debiting later can overdraw the account.
- **Regulatory:** wallet float is customer money held in an escrow/nodal account at a bank; the ledger must reconcile daily to the bank balance (Σ wallet liabilities ≤ nodal balance). Treat that reconciliation as a first-class monitored invariant.

### 7.7 Capacity of one shard and how to size the fleet

```
Per-shard primary (NVMe, 16 vCPU): ~2–5k simple conditional UPDATE+INSERT transactions/s with synchronous replication (≈ 1–3 ms commit latency)
Wallet transfer = 2 local txns (debit shard + credit shard) in the saga → counts twice against shard capacity
Target 12k transfers/s peak → 24k local txns/s → at ~3k/s each ≈ 8 shards for steady state; ×3 headroom → 24 shards; provision 64 logical shards so growth = moving logical shards, not re-hashing
Replica cost: 3 copies (1 sync replica in-AZ, 1 async cross-AZ/region for DR) → ~3× storage (≈ 55 TB/yr → 165 TB/yr raw)
```
Latency budget for a wallet P2P transfer (target p99 ≤ 500 ms): gateway/auth 40 ms + idempotency+limits 20 ms + debit txn 15 ms + queue hop 10 ms + credit txn 15 ms + response ≈ **100–150 ms typical**, leaving slack for tail latency and retries.

## 8. Scaling, bottlenecks & failure modes

| Failure / bottleneck | Impact | Mitigation |
|---|---|---|
| Shard primary failure | Accounts on shard unavailable | Sync replica + fast automatic failover (RPO 0); queue retries with idempotency |
| Crash between saga steps | Funds in escrow / A debited, B not credited | Persisted state machine + recovery scanner; idempotent steps |
| Bank/NPCI timeouts or degraded banks | UNKNOWN outcomes pile up | Status-check scheduler, backoff, per-bank circuit breakers, user messaging ("pending, will auto-refund"), bank-health-based routing/hints |
| Duplicate webhooks/callbacks | Double credit | Dedupe by event id + unique ledger constraint |
| Hot merchant / platform account row | Lock contention | Sub-accounts, micro-batching, async balance rollup |
| Festival peak (10×) | Queues & latency | Pre-scale, shed non-critical (rewards, promotions), prioritise money paths, bounded queues + 429 |
| Replay/MITM | Fraud | TLS pinning, request signing, nonces, device binding |
| Ledger/balance drift | Silent bug | Continuous invariant checks: Σ debits = Σ credits globally; `balance == Σ entries` per account sampled; alert and freeze |
| Limit counter bypass by race | Over-limit spend | Enforce in the same DB txn with conditional update |
| Dispute/chargeback storms | Ops overload | Automated dispute states, reconciliation auto-matching |

**10×:** resharding by account_id range/hash with consistent hashing and **dual-write/shadow copy** migration; separate hot-path ledger cluster; archive cold entries; Kafka partitions by account_id for ordering.

## 9. Trade-offs & alternatives

| Decision | A | B | Pick |
|---|---|---|---|
| Source of truth | Mutable balance only | Double-entry ledger + derived balance | Ledger + atomically updated balance |
| Cross-shard atomicity | 2PC | Saga + escrow | Saga (availability), 2PC only inside NewSQL |
| Overdraft guard | Read-then-write | Conditional UPDATE / row lock | Conditional UPDATE |
| Sharding key | user_id | account_id | account_id (a user may own multiple wallets/accounts) |
| Status of external call | Treat timeout as failure | UNKNOWN + resolve | UNKNOWN + resolve |
| Balance read | Cache for auth | Authoritative DB | DB for auth; cache for display |
| Statements | Query ledger | CQRS read model | Read model |
| Consistency | Eventual | Strong per account | Strong per account; eventual cross-service |

## 10. Follow-up questions (with answers)

1. **How do you make P2P transfers atomic across shards?** Saga with escrow: debit sender → escrow, credit receiver from escrow, compensate on permanent failure; each step is a local ACID txn, idempotent, driven by a durable state machine; conservation of money holds at every commit.
2. **2PC vs Saga — why?** 2PC gives atomic commit but blocks on coordinator failure, increases latency/lock time, and can't include external banks/NPCI. Saga trades isolation for availability; mitigate visibility of intermediate states via explicit `PENDING` statuses.
3. **How do you prevent double-spend?** Conditional atomic debit (`balance >= amt`), idempotency key on the request, unique ledger constraint, per-account serialization via the shard's row lock.
4. **What does the TPAP do when NPCI doesn't respond?** Persist as pending with the same txn id, poll status API with backoff, never resubmit as new; final truth via NPCI settlement/reconciliation; user sees "pending" and auto-reversal if debit without credit.
5. **Why can't the TPAP see the UPI PIN?** PIN is captured by NPCI's secure common library UI, encrypted to the issuer bank's keys; TPAP and PSP only relay an opaque blob — reduces fraud/PCI-like scope.
6. **How do you enforce daily limits under concurrency?** Conditional UPDATE on a limit-usage row in the same transaction as the debit; decrement on reversal.
7. **How do you handle a hot merchant account receiving 5k credits/s?** Sub-account sharding, micro-batching credit postings, ledger append-only with derived balance, async settlement; avoid row-level lock convoy.
8. **How would you do reconciliation?** Daily/intraday: match our transfers+ledger vs NPCI/PSP-bank files by RRN/txn id & amount; classify success/failed/deemed; auto-post corrections; alert on drift beyond threshold; maintain audit trail.
9. **How do you design refunds?** New compensating transfer linked to original (`original_txn_id`), idempotent; for UPI the refund goes back through the bank rails (reversal) and ledger records reverse entries; guard cumulative refunds ≤ original.
10. **How would you shard and later reshard?** Hash(account_id) → many logical shards mapped to physical nodes; add nodes by moving logical shards (copy + CDC catch-up + cutover); transfers between shards use saga so moves don't require global locks.
11. **Eventual vs strong consistency on balances?** Strong for the account row (authorisation), eventual for history/analytics/notifications. Never show a cached balance to approve a payment.
12. **How do you make the system auditable?** Immutable ledger entries, `balance_after` snapshots, outbox events, append-only audit store, periodic third-party recon, access control + dual approvals on adjustments.

## 11. Level calibration

| Level | Signals |
|---|---|
| **Mid** | Accounts table with balance, transaction table, DB transaction for debit+credit, idempotency mention, basic notifications. |
| **Senior** | Double-entry ledger, conditional update for overdraft, idempotency key + unique constraints, cross-shard problem named with saga and compensations, UNKNOWN-outcome handling, recon, limits within transaction, outbox. |
| **Staff** | Compares co-location/2PC-over-Raft/saga/specialised ledger with failure analysis, escrow conservation invariant, hot-account strategies, NPCI/UPI flow details and operational realities (bank downtime, deemed transactions, T+1 settlement), invariants as monitors, resharding plan, regulatory/KYC architecture, load-shedding priority during peaks. |

## 12. Pitfalls / red flags

- ❌ Read balance → compute → write (race condition) instead of conditional update.
- ❌ Treating a timeout from a bank/NPCI as failure and retrying with a new transaction id.
- ❌ Floating-point amounts.
- ❌ 2PC across external parties; or ignoring cross-shard atomicity entirely.
- ❌ Mutable ledger entries / deleting records to "fix" mistakes.
- ❌ Single shared "platform fee" row updated by every transaction.
- ❌ Caching balances for authorisation decisions.
- ❌ Exposing PIN/PAN handling to your own servers.
- ⚠️ Not distinguishing wallet (we hold money) from UPI (banks hold money).

## 13. Roadmap concepts used (cross-links) & sources

**In this repo:** [Transactions & isolation](../05-databases/07-transactions-and-isolation.md) · [Saga/2PC](../12-distributed-systems-advanced/02-distributed-transactions-saga-2pc.md) · [Consensus (Raft)](../12-distributed-systems-advanced/01-consensus-paxos-raft.md) · [Idempotency](../07-asynchronism/04-idempotent-operations.md) · [Outbox/CDC](../12-distributed-systems-advanced/06-gossip-quorum-crdt-and-cdc.md) · [Sharding](../05-databases/04-sharding-and-partitioning.md) · [CQRS/Event sourcing](../10-cloud-design-patterns/02-data-management-patterns.md) · [Resiliency](../11-reliability-resiliency-security/02-resiliency-patterns.md) · [Payment system](./20-payment-system.md) · [Ticket booking](./19-ticket-booking-bookmyshow.md) · [Notification system](./09-notification-system.md) · LLD: [Digital wallet](../../LLD/06-lld-problems/22-digital-wallet.md)

**External sources**
- [NPCI — UPI product overview](https://www.npci.org.in/what-we-do/upi/product-overview) (statistics and specifications published by NPCI)
- [Square: Books — immutable double-entry accounting service](https://developer.squareup.com/blog/books-an-immutable-double-entry-accounting-database-service/)
- [TigerBeetle docs — financial transactions database, two-phase transfers](https://docs.tigerbeetle.com/)
- Garcia-Molina & Salem, "Sagas" (SIGMOD 1987) · [microservices.io: Saga](https://microservices.io/patterns/data/saga.html)
- [Spanner paper (Corbett et al., OSDI 2012)](https://research.google/pubs/spanner-googles-globally-distributed-database-2/)
- [Stripe: Idempotency](https://stripe.com/blog/idempotency)
- [ByteByteGo system-design-101](https://github.com/ByteByteGoHq/system-design-101) · [system-design-primer](https://github.com/donnemartin/system-design-primer)
