# Availability vs Consistency

> **Roadmap node(s):** Availability vs Consistency · **Level:** Intermediate · **Read time:** ~25 min
> **Prerequisites:** [CAP Theorem](01-cap-theorem.md) · Next: [Consistency Patterns](03-consistency-patterns.md)

## 1. TL;DR
- **Availability** = the system answers requests (ideally correctly). **Consistency** = every client sees the same, up-to-date data. When components fail or the network splits, **you cannot maximise both** — each design picks a point on a spectrum.
- It is a **business decision**, not a purely technical one: *What is worse for this feature — a wrong/stale answer, or no answer?*
- **Pick per feature.** Payments, inventory, seat booking → favour consistency. Feeds, likes, carts, search, recommendations → favour availability.
- Even **without failures**, stronger consistency costs **latency** and **throughput** (synchronous replication, coordination, locks).
- You can *buy back* much of the lost availability or consistency with patterns: **degraded modes, stale-while-revalidate, read-your-writes routing, idempotent retries, reservations with TTL, compensation (sagas).**
- Interview gold: *"Here is the user-visible anomaly, here is why it's acceptable, here is how we reconcile."*

## 2. Why this matters in interviews
This node is the **practical face of CAP**. Interviewers rarely ask "recite CAP"; they ask *"what happens if the DB primary dies mid-checkout?"* or *"two users book the last seat simultaneously — what do they see?"*. Your answer must pick a side for *that feature*, explain the user experience, and propose mitigations. Appears in [ticket booking](../13-case-studies/19-ticket-booking-bookmyshow.md), [payments](../13-case-studies/20-payment-system.md), [e-commerce inventory](../13-case-studies/22-ecommerce-amazon.md), [hotel booking](../13-case-studies/29-hotel-booking-airbnb.md), [news feed](../13-case-studies/10-news-feed-twitter.md), [distributed KV store](../13-case-studies/04-distributed-key-value-store.md), plus database selection ([SQL vs NoSQL](../05-databases/01-sql-vs-nosql.md)).

## 3. Core concepts (from first principles)

### 3.1 Two different "goods"
| | **Availability** | **Consistency** |
|---|---|---|
| Question | "Will I get an answer?" | "Will the answer be correct and the same for everyone?" |
| Failure it protects against | Node/network/region failures | Divergent replicas, stale reads, lost updates |
| Measured by | Success ratio (SLI), uptime nines | Staleness (seconds/versions behind), anomaly rate, invariant violations |
| User-visible failure | Error page, timeout | Wrong balance, oversold seat, duplicate or missing data |
| Cost when over-served | Money (redundancy), complexity | Latency, throughput, availability |

> **Analogy — a library with two branches.** If a book is checked out at Branch 1, should Branch 2's terminal say "available" while the link is down? *Consistent* branches refuse to answer until they can verify (a patron is sent away). *Available* branches answer with what they know (a patron might drive across town for a book that's gone). Which is worse depends on the cost of a wasted trip vs. a turned-away patron.

### 3.2 Why they conflict: replication + failure
Data is replicated for **availability and durability**. But replicas must agree to be **consistent**. Agreement takes communication; communication can fail or be slow.
- **Wait for all replicas** → consistent but **one slow/dead replica stalls writes** (availability ↓, latency ↑).
- **Don't wait** → fast and available, but replicas may **disagree** (consistency ↓).

Numeric illustration — write availability with **per-node availability p = 99.9%** and 3 replicas:

| Write policy | Condition to succeed | Write availability | Downtime/yr (≈) |
|---|---|---|---|
| Wait for **all 3** (W=3) | all up | 0.999³ = **99.70%** | ~26 h |
| Wait for **majority** (W=2 of 3) | ≥2 up | 3p²(1−p)+p³ ≈ **99.9997%** | ~95 s |
| Wait for **any 1** (W=1) | ≥1 up | 1−(0.001)³ = **99.9999999%** | ~0.03 s |

So **stronger write agreement ⇒ lower availability** (and higher latency, because you wait for the slowest of the acks). Majority quorums are the sweet spot most systems pick ([quorum](03-consistency-patterns.md)).

### 3.3 Two spectrums, not a switch
- **Consistency spectrum** (strong → weak): linearizable → sequential → causal → read-your-writes / monotonic reads → eventual. See [consistency patterns](03-consistency-patterns.md).
- **Availability spectrum**: single node → multi-AZ failover → multi-region active-passive → multi-region active-active ([availability patterns](04-availability-patterns.md), [numbers](05-availability-in-numbers.md)).
Design = pick a point on each spectrum *per operation*.

```mermaid
quadrantChart
    title Feature placement
    x-axis "Prefer Availability" --> "Prefer Consistency"
    y-axis "Low business cost of wrong data" --> "High business cost of wrong data"
    quadrant-1 "CP - strong consistency"
    quadrant-2 "Mixed - reserve then confirm"
    quadrant-3 "AP - eventual is fine"
    quadrant-4 "Consistency optional"
    "Payments": [0.9, 0.95]
    "Inventory commit": [0.85, 0.85]
    "Seat booking": [0.8, 0.8]
    "User profile": [0.55, 0.4]
    "Shopping cart": [0.25, 0.35]
    "Like counts": [0.1, 0.1]
    "Feed": [0.15, 0.15]
```

### 3.4 Beyond failures: the latency price of consistency (PACELC "ELC")
Even when everything is healthy:
- **Sync replication to another AZ:** +1–2 ms per write. **To another region:** +50–150 ms.
- **Distributed transactions (2PC):** multiple round trips + locks held ⇒ lower throughput.
- **Strong reads** must go to the leader or a quorum ⇒ no cheap local read.
Therefore *consistency also taxes the happy path*, which is why large systems relax it wherever the product allows.

### 3.5 Anomalies you can observe when you favour availability
| Anomaly | Example | Mitigation |
|---|---|---|
| **Stale read** | Just-posted comment missing on refresh | Read-your-writes routing; short TTL; version stamps |
| **Lost update** | Two edits; one overwritten (LWW) | Optimistic concurrency (version/ETag), CRDT/merge |
| **Write skew / double booking** | Two buyers get the last seat | Reservation w/ unique constraint, conditional write |
| **Duplicate side effects** | Retry sends two emails/charges | Idempotency keys |
| **Non-monotonic reads** | Refresh shows older data | Session stickiness / monotonic read tokens |
| **Divergent replicas** | Different values on two sides after partition | Anti-entropy, merge policies ([CRDTs](../12-distributed-systems-advanced/06-gossip-quorum-crdt-and-cdc.md)) |

### 3.6 Anomalies you observe when you favour consistency
Timeouts and error pages, **reduced throughput**, lock contention, head-of-line blocking behind a slow replica, thundering retries after recovery — mitigated by timeouts, [circuit breakers](../11-reliability-resiliency-security/02-resiliency-patterns.md), degraded read-only mode, and [load shedding](../07-asynchronism/03-back-pressure.md).

## 4. How it works — patterns that soften the trade-off

### 4.1 Degraded modes (keep partial availability, protect invariants)
When the strongly consistent dependency is unreachable:
- **Read-only mode:** serve reads (maybe slightly stale), reject writes.
- **Queue intents:** accept "place order" as *pending* into a durable queue; confirm later ([queue-based load levelling](../10-cloud-design-patterns/03-messaging-patterns.md)).
- **Static fallbacks:** cached homepage, last-known recommendations.

### 4.2 Reservation + confirmation (the "two-step" pattern)
Avoid holding a strongly consistent lock for the whole user session:

```mermaid
sequenceDiagram
    participant U as User
    participant S as Booking Service
    participant DB as Strongly consistent DB
    U->>S: Select seat 12A
    S->>DB: INSERT hold(12A, user, expires=now+5min) WHERE NOT EXISTS (hold or booking)
    alt got hold
        DB-->>S: ok
        S-->>U: Held for 5 minutes
        U->>S: Pay
        S->>DB: Convert hold -> booking (conditional on hold still valid)
        DB-->>S: ok
        S-->>U: Confirmed
    else seat taken
        DB-->>S: conflict
        S-->>U: Sorry, seat unavailable
    end
```
Consistency is concentrated in **one tiny conditional write** (unique constraint / compare-and-set); everything else (browsing seat maps, search) is eventually consistent and cached.

### 4.3 Read-your-writes without full strong consistency
After a user writes, route *that user's* reads to the leader (or a replica known to be caught up) for N seconds, or pass a **version/LSN token** and only read from replicas whose position ≥ token. Everyone else reads from replicas — cheap and available.

### 4.4 Stale-while-revalidate / serve-stale-on-error
Cache layers can keep serving the last good value when the origin fails (`stale-if-error`), turning an origin outage into an invisible degradation ([caching](../06-caching/01-caching-fundamentals-and-layers.md), [CDN](../03-networking-dns-cdn/02-content-delivery-networks.md)).

### 4.5 Compensation instead of prevention ("apologies")
Accept the write now, detect the violation later, **fix it** — e.g., Amazon oversells by one unit → cancels/refunds/backorders. Pat Helland's "memories, guesses and apologies" framing. Works when the apology is cheaper than the coordination ([saga](../12-distributed-systems-advanced/02-distributed-transactions-saga-2pc.md)).

### 4.6 Bounded staleness
Instead of "eventual" (unbounded), promise "at most N seconds / K versions stale" (Cosmos DB bounded-staleness; Spanner stale reads with timestamp bound). Lets you reason about the user impact.

### 4.7 Decision flow

```mermaid
flowchart TD
    Q["For this operation: is a wrong/stale answer worse than no answer?"] -->|Yes: money, inventory, uniqueness| CP["Favour consistency: single leader / quorum, sync replication, transactions"]
    Q -->|No: staleness is tolerable| AP["Favour availability: async replicas, caches, accept writes anywhere"]
    CP --> M1["Mitigate downtime: multi-AZ consensus, read-only degraded mode, retries w/ idempotency"]
    AP --> M2["Mitigate anomalies: read-your-writes, bounded staleness, CRDT/merge, compensation"]
```

## 5. Real-world examples
- **Amazon shopping cart (Dynamo):** always accept "add to cart" (availability), merge divergent carts later; **checkout/payment is strongly consistent**. The same company runs both ends of the spectrum by feature.
- **Airline / BookMyShow / Ticketmaster seat maps:** browsing is cached/eventual; *hold-then-pay* uses strongly consistent conditional writes and TTL on holds. See [ticket booking](../13-case-studies/19-ticket-booking-bookmyshow.md).
- **Banks:** the core ledger is strongly consistent; the mobile app's *transaction history* screen may be slightly delayed; ATMs during outages use limits (bounded risk) and settle later.
- **Facebook TAO / Instagram:** read-heavy social graph served from regional caches/replicas (eventual) with leader-routed writes; Facebook's "Scaling Memcache" paper describes remote-marker techniques for read-your-writes after cross-region writes ([paper](https://research.facebook.com/publications/scaling-memcache-at-facebook/)).
- **Google Spanner / CockroachDB:** buy strong consistency globally; accept higher write latency (consensus + commit wait) — ideal for ads billing, financial metadata.
- **DNS:** pure availability; stale records until TTL expiry, which is why DNS changes "propagate".
- **Stripe:** exposes **idempotency keys** so clients can retry through ambiguity (timeouts) without double-charging — converting an availability problem (retry!) into a safe operation ([Stripe docs](https://stripe.com/docs/api/idempotent_requests)).

## 6. Hands-on example

### 6.1 Per-request consistency (DynamoDB-style knob, runnable sketch)
```python
import random, time

class Replica:
    def __init__(self, name): self.name, self.data, self.lag_ms = name, {}, random.randint(5, 200)

class Store:
    """3 replicas; async replication with lag. read(consistent=True) hits the leader."""
    def __init__(self):
        self.leader = Replica("leader")
        self.followers = [Replica("f1"), Replica("f2")]
        self.pending = []                                    # (apply_at, key, val)

    def write(self, k, v):
        self.leader.data[k] = v
        for f in self.followers:
            self.pending.append((time.time() + f.lag_ms / 1000, f, k, v))

    def _apply(self):
        now = time.time()
        for item in [p for p in self.pending if p[0] <= now]:
            _, f, k, v = item; f.data[k] = v; self.pending.remove(item)

    def read(self, k, consistent=False):
        self._apply()
        node = self.leader if consistent else random.choice(self.followers)
        return node.data.get(k), node.name

s = Store()
s.write("balance:alice", 100)
print("eventual   :", s.read("balance:alice"))                 # likely (None, 'f1') -> stale!
print("consistent :", s.read("balance:alice", consistent=True)) # (100, 'leader')
time.sleep(0.3)
print("after 300ms:", s.read("balance:alice"))                  # (100, 'f2')  -> converged
```

### 6.2 Serve-stale-on-error (availability guard in front of a consistent store)
```python
import time

class StaleOnErrorCache:
    def __init__(self, fetch, ttl=5, stale_ttl=300):
        self.fetch, self.ttl, self.stale_ttl, self.store = fetch, ttl, stale_ttl, {}

    def get(self, key):
        v = self.store.get(key)
        now = time.time()
        if v and now - v[1] < self.ttl:
            return v[0], "fresh"
        try:
            val = self.fetch(key)                      # strongly consistent origin
            self.store[key] = (val, now)
            return val, "origin"
        except Exception:
            if v and now - v[1] < self.stale_ttl:      # origin down: degrade, don't fail
                return v[0], "STALE"
            raise                                      # nothing safe to serve

# usage: product details tolerate staleness; the "buy" path never uses this cache.
```

### 6.3 Seat booking: consistency in one conditional write (SQL)
```sql
-- unique(seat_id, show_id) enforces "no double booking" even under concurrency
INSERT INTO seat_hold (show_id, seat_id, user_id, expires_at)
VALUES (:show, :seat, :user, now() + interval '5 minutes')
ON CONFLICT (show_id, seat_id) DO NOTHING;      -- 1 row affected => you hold it; 0 => someone else does
```
(Expired holds are removed by a sweeper or ignored via `expires_at > now()` in a partial unique index/conditional upsert.)

## 7. Trade-offs & decision guide

| Feature | Pick | User-visible consequence | Mitigation |
|---|---|---|---|
| Payment capture / ledger | **Consistency** | Occasional "try again" | Idempotency keys, multi-AZ consensus, retries |
| Inventory / seat commit | **Consistency** (at commit only) | "Sold out" at the last moment | Hold-with-TTL, cached availability counts |
| Username uniqueness | **Consistency** | Signup may be slow/fail | Dedicated strongly consistent store |
| User profile edit | AP + **read-your-writes** | None for the editor; others see after seconds | Leader-routed own reads |
| Shopping cart | **Availability** | Rare duplicate/deleted item reappears | Merge semantics (add-wins), UX confirmation |
| Feed / timeline | **Availability** | Seconds-old posts | Cache + async fan-out |
| Like/view counters | **Availability** | Count lags/approx | Batching, sharded/approx counters |
| Search results | **Availability** | New item appears after index refresh | Near-real-time indexing |
| Config / feature flags | Consistency-ish (bounded) | Clients refetch | Versioned config, TTL |
| Leader election / locks | **Consistency** | Brief unavailability during election | Consensus (Raft), fencing tokens |

## 8. Common pitfalls & anti-patterns
- ❌ **One global consistency setting for the entire product** — wastes latency on likes, risks money on payments.
- ❌ **"We'll use eventual consistency" without naming the anomaly and the mitigation.**
- ❌ **Strong consistency "just in case"** across regions: every write pays ~100 ms and region isolation kills availability.
- ❌ **Treating retries as free:** under failure, naive retries amplify load and can double-apply writes — require idempotency.
- ❌ **Last-write-wins with unsynchronised clocks** → silent data loss ([clocks](../12-distributed-systems-advanced/03-time-clocks-and-ordering.md)).
- ❌ **Caching strongly consistent data forever** (cache becomes the inconsistency source) — pair with invalidation/versioning.
- ❌ **Assuming async replica reads are "good enough" for read-after-write flows** (login → profile page shows old data).
- ❌ **Thinking availability only means redundancy** — dependency chains and deployment bugs reduce it ([availability in numbers](05-availability-in-numbers.md)).
- ⚠️ **Consistency fiction:** a system claiming "strong" while reading from cache or replica — check the actual read path.

## 9. Interview question bank

| # | Question | Level | Where it shows up | What a strong answer covers |
|---|---|---|---|---|
| 1 | Availability vs consistency — what's the trade-off? | Beginner | Fundamentals | Definitions, failure scenario, per-feature choice |
| 2 | Give examples where you'd choose consistency over availability, and vice versa. | Beginner | Scenario | Payments/inventory vs feed/cart; user impact |
| 3 | Two users try to book the last seat simultaneously. What happens? | Intermediate | Ticketing | Conditional write/unique constraint, hold TTL, one wins, other gets clear error |
| 4 | The primary DB fails mid-checkout. What does the user see and what happens to the order? | Intermediate | Payments/e-commerce | Failover, idempotent retry, order state machine, no double charge |
| 5 | How do you give users read-your-writes with async replicas? | Intermediate | Profile/comment flows | Leader-routed reads window, LSN tokens, sticky sessions, client-side optimistic UI |
| 6 | Why does strong consistency reduce availability? | Beginner | CAP follow-up | Waiting for replicas/quorum; math of W=3 vs W=2 |
| 7 | What does eventual consistency really mean for users? | Beginner | NoSQL | Replicas converge; staleness window; anomalies |
| 8 | How would you design an inventory system for a flash sale? | Advanced | E-commerce | Atomic decrement (Redis/DB), reservation queue, oversell policy, backpressure |
| 9 | How do you make retries safe in a system that favours availability? | Intermediate | Payments/APIs | Idempotency keys, dedupe store, at-least-once + idempotent consumers |
| 10 | How does a multi-region active-active design handle conflicts? | Advanced | Multi-region | Home region, LWW/HLC, CRDTs, conflict UX |
| 11 | How would you provide a degraded mode if your strongly consistent store is down? | Intermediate | Reliability | Read-only mode, queued intents, serve-stale cache, feature flags |
| 12 | What's bounded staleness and when is it useful? | Advanced | Cosmos DB/Spanner | Max lag guarantee, reasoning about user impact |
| 13 | Is it okay to oversell and apologise? When? | Advanced | Product trade-offs | Cost of apology < cost of coordination; airline/Amazon examples; compensation |
| 14 | How do you measure consistency in production? | Advanced | SRE | Replication lag metrics, staleness probes, invariant checkers, Jepsen-style tests |
| 15 | Why is DNS considered an availability-first system? | Intermediate | DNS | TTL caching, hierarchical, eventual propagation |
| 16 | How do caches interact with consistency? | Intermediate | Caching | Staleness, invalidation, write-through vs aside, TTL as bounded staleness |
| 17 | Explain the latency cost of strong consistency even without failures. | Intermediate | PACELC | Sync replication, quorum reads, 2PC, cross-region RTT |
| 18 | How would you test your system's behaviour under partition? | Advanced | Reliability | Fault injection (toxiproxy, chaos, Jepsen), game days, invariants |

## 10. Worked answers

### Q: Two users try to book the very last seat at the same time. What happens end to end?

**Model answer.**
- **Goal:** no double booking (strong consistency for *this* operation), but keep the rest of the experience highly available and fast.
- **Browsing** (seat map, availability counts): served from cache/replicas — eventual; may show a seat as free for a second after it's taken.
- **Selecting a seat:** `INSERT hold(show, seat, user, expires_at) ... ON CONFLICT DO NOTHING` (or Redis `SET key user NX EX 300`, or DynamoDB conditional put). Exactly **one** insert succeeds; the loser gets "seat just taken — choose another" (HTTP 409).
- **Payment:** the winner has a 5-minute hold; payment processed with an **idempotency key**; on success, a conditional update converts hold → booking `WHERE hold.user=:u AND expires_at>now()`. If payment fails/times out, hold expires and the seat returns to the pool.
- **Failure cases:** DB primary dies after hold but before confirming — retry with same idempotency key; after failover the unique constraint still guarantees one winner (sync replication to a standby or consensus store). If the primary is unreachable, the booking path returns 503 (CP) while browsing stays up from caches.
- **Scale:** per-show partitioning; hot shows (Taylor Swift) → virtual waiting room / queue to cap request rate to the booking DB ([back pressure](../07-asynchronism/03-back-pressure.md)).

**Follow-ups.**
- *Why not lock the seat in the cache only?* Cache can lose data on failover; use cache for speed but make the DB/consensus store the source of truth.
- *What if the hold expires during payment?* Payment callback checks hold; if expired and seat taken, auto-refund (compensation).

### Q: The primary database fails in the middle of a checkout. What does the user see, and how do you keep the order correct?

**Model answer.**
1. **Detect & failover:** health checks mark primary down; a synchronous standby (or consensus leader) is promoted in ~10–60 s ([availability patterns](04-availability-patterns.md)). With sync replication, no acknowledged write is lost (RPO ≈ 0).
2. **During failover (CP behaviour):** writes fail/time out; the app returns a friendly "we're confirming your order" or 503 and keeps the cart (cart is AP/cached).
3. **Ambiguity problem:** the client doesn't know if the order committed. Solution: **client-generated idempotency key** per checkout attempt; server stores `(key → result)` in the same transaction as the order; on retry it returns the original result rather than creating a second order or charge.
4. **Order state machine:** `CREATED → PAYMENT_PENDING → PAID → FULFILLED`; transitions are conditional updates; the payment provider call is made *after* committing `PAYMENT_PENDING`, and reconciled via webhooks/polling (outbox pattern).
5. **After recovery:** a reconciliation job finds orders stuck in `PAYMENT_PENDING` and queries the PSP, closing the loop.

**Follow-ups.**
- *RPO/RTO?* RPO ≈ 0 with sync replica; RTO tens of seconds. See [availability in numbers](05-availability-in-numbers.md).
- *What if payment succeeded but order write failed?* The PSP webhook + idempotency key lets us create/repair the order; worst case refund (compensating transaction).

### Q: How do you give a user read-your-writes when reads come from asynchronous replicas?

**Model answer.** Options, cheapest to strongest:
1. **Optimistic UI:** the client renders its own write immediately (no server involvement) — hides lag for the author only.
2. **Time-window leader reads:** after a write, set a short-lived cookie/session flag; for the next ~5–10 s (≥ p99 replication lag) route that user's reads to the primary.
3. **Version/LSN tokens:** write returns commit position; subsequent reads include it; the router uses a replica only if its replay position ≥ token, else waits briefly or falls back to the leader (Aurora/Postgres LSN, DynamoDB conditional reads, Cosmos session consistency).
4. **Sticky replica per session:** gives monotonic reads (not read-your-writes by itself).
5. **Synchronous replication or quorum reads** — strongest but costs latency/availability.
Pick (2) or (3) for most apps; monitor replication lag and alert when it exceeds the window.

**Follow-ups.**
- *What about reading someone else's recent write?* No guarantee under eventual consistency — acceptable for feeds.
- *How do you set the window?* Observe p99.9 replica lag; add margin; fall back to leader when lag spikes (lag-aware routing).

### Q: You are building a flash-sale inventory (10,000 units, 1 M users hit at once). Consistency vs availability?

**Model answer.** Overselling is costly; the system must be correct on the *decrement* but protected from the stampede.
- **Admission control:** virtual waiting room/rate limit → admit ~5–10K users/s to the buying path ([rate limiter](../13-case-studies/03-rate-limiter.md)).
- **Atomic decrement** in a single-writer location: Redis `DECR`/Lua script per SKU (sharded by SKU) or a DB row with `UPDATE stock SET qty=qty-1 WHERE sku=:s AND qty>0`. 10 K units × few thousand ops/s is easily handled by one Redis shard, with AOF/replica for durability.
- **Reservations:** decrement creates a reservation with a 10-min TTL; unpaid reservations return to stock (sweeper).
- **Durability:** write reservation to a durable DB/queue (outbox) before acknowledging; reconcile Redis counter vs DB periodically.
- **Reads:** product page shows approximate "stock" from a cache (eventual).
- **Fail mode:** if the counter store is unavailable → *reject* purchases (CP) rather than oversell; keep browsing up.
- **Oversell policy:** if business accepts, sell slightly beyond and backorder/refund.

**Follow-ups.**
- *Redis failover can lose the last writes — what then?* Reconcile against the DB ledger; accept small oversell/under-sell windows or use a consensus-backed counter for the commit.
- *How to shard a hot SKU?* Split stock into K sub-counters (e.g. 100 buckets of 100) and pick randomly; handle the "last few units" specially.

## 11. Interviewer's perspective
- **What they probe:** can you decide *per feature* and quantify the user impact; do you know mitigation patterns beyond "use eventual consistency"?
- 🟢 **Green flags:** names the anomaly explicitly; mixes strong and eventual within one product; uses idempotency keys, reservations/TTL, read-your-writes techniques; discusses degraded mode; knows latency cost without failures; mentions monitoring of replication lag.
- 🔴 **Red flags:** "just use a strongly consistent DB everywhere"; "eventual consistency is fine" for payments; ignores retries/duplicates; no plan for failover ambiguity; doesn't know what users experience.
- **Typical follow-up chain:** "What if the primary dies right now?" → "What does the user see?" → "Could they be charged twice?" → "What about two simultaneous buyers?" → "How would you test that?" → "How does this change multi-region?"

## 12. Cheat sheet
- Ask: **is wrong worse than down?** Money/inventory → wrong is worse. Feed/likes → down is worse.
- Consistency taxes **latency** (always) and **availability** (during failures).
- Majority quorum (W=2 of 3) ≈ the sweet spot: 99.9997% write availability at p=99.9%.
- Concentrate strong consistency in **one small conditional write**; keep the rest eventual.
- Retries + availability ⇒ **idempotency keys** are mandatory.
- Tools: read-your-writes tokens, bounded staleness, hold-with-TTL, sagas/compensation, serve-stale-on-error.
- Name the **anomaly**, the **why-acceptable**, and the **reconciliation** — every time.

## 13. Further reading
- [System Design Primer – Availability vs consistency](https://github.com/donnemartin/system-design-primer#availability-vs-consistency)
- Pat Helland, [*Life beyond Distributed Transactions: an Apostate's Opinion*](https://www.ics.uci.edu/~cs223/papers/cidr07p15.pdf) and *Memories, Guesses, and Apologies*.
- Werner Vogels, [*Eventually Consistent*](https://www.allthingsdistributed.com/2008/12/eventually_consistent.html) (ACM Queue).
- Kleppmann, *Designing Data-Intensive Applications*, ch. 5 & 9 (replication lag, consistency & consensus).
- [Stripe – Designing robust and predictable APIs with idempotency](https://stripe.com/blog/idempotency)
- Related: [CAP Theorem](01-cap-theorem.md) · [Consistency patterns](03-consistency-patterns.md) · [Availability patterns](04-availability-patterns.md) · [Idempotent operations](../07-asynchronism/04-idempotent-operations.md)
