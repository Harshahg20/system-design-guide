# Mock Interview Scripts — 3 Narrated HLD Interviews + 1 LLD Interview

> **Level:** Mid → Staff · **Read time:** ~60 min · **Use it for:** hearing what a *good* interview sounds like — phrasing, pacing, probing follow-ups, a mid-course correction, and a scoring debrief
> **Prerequisites:** [Interview framework](01-interview-framework.md), [Interviewer's perspective](07-interviewer-perspective.md) · **Related case studies:** [URL shortener](../HLD/13-case-studies/01-url-shortener.md), [News feed](../HLD/13-case-studies/10-news-feed-twitter.md), [Payment system](../HLD/13-case-studies/20-payment-system.md), [Parking lot LLD](../LLD/06-lld-problems/01-parking-lot.md)

> **About these scripts:** the dialogues are **illustrative, constructed examples** (not transcripts of real interviews and not tied to any company). They compress what is normally a longer conversation. Numbers are assumptions made in the dialogue. Annotations in *italics with 💡* explain which **signal** the interviewer would record.

## 1. TL;DR

- **Mock 1 — URL shortener (mid-level, ~L4/SDE-2):** shows a clean framework, simple correct design, and a *mid-course correction* on ID generation.
- **Mock 2 — News feed (senior, ~L5):** shows self-driven structure, quantified trade-offs, hybrid fan-out as a correction, and proactive failure analysis.
- **Mock 3 — Payment system (staff, ~L6):** shows reframing ambiguity, correctness-first reasoning (idempotency, ledger, unknown outcomes), an outbox correction, and org/operational awareness.
- **Mock 4 — Parking lot LLD (45 min):** full dialogue + runnable code skeleton + extension and concurrency follow-ups.
- Each HLD ends with a **scoring debrief** (signals × level) and **coaching notes**.

## 2. Why this matters in interviews

Reading frameworks is not the same as *hearing* one executed. These scripts model the **cadence**: announce plan → clarify → estimate → design → deep-dive → fail → trade-offs → summarise, with the interviewer probing the way real interviewers do ([50 probes](07-interviewer-perspective.md#8-the-50-probing-follow-up-questions-interviewers-use)). Use them to shadow-practise: read the interviewer lines, **answer yourself first**, then compare.

## 3. How to use the scripts

1. Cover the candidate lines; answer each interviewer prompt aloud in 30–60 s.
2. Compare: did you state assumptions? numbers? trade-offs? failure modes?
3. Note *where the candidate recovers* (the corrections) — practise saying it out loud.
4. Run the same prompt with a friend using the [framework checklist](01-interview-framework.md#12-one-page-checklist-print-this).

---

## Mock 1 — URL Shortener (mid-level, ~L4 / SDE-2, 45 minutes)

**Setting:** whiteboard / shared doc. Interviewer: "Design a URL shortening service like bit.ly."

### 0:00–0:05 — Requirements & scope

**Interviewer:** Design a URL shortening service like bit.ly. You have about 45 minutes.

**Candidate:** Happy to. Before I draw anything, let me ask a few scoping questions. Is the core flow *create a short link* and *redirect to the original*? 

**Interviewer:** Yes, those two.

**Candidate:** Do users need custom aliases, link expiry, or analytics like click counts?

**Interviewer:** Custom aliases are nice-to-have. Expiry yes, optional TTL. Basic click counts — but you can treat analytics as lower priority.

**Candidate:** Got it. And scale? I'll assume **100 million new URLs per day** and a **read:write ratio of 100:1**, redirect latency under **100 ms p99**, and links kept up to **5 years**. Does that sound reasonable?

**Interviewer:** Reasonable. Availability matters more than strict consistency.

**Candidate:** Great — so reads should be highly available; a brief delay before a brand-new link is visible everywhere is okay. Let me write that down:

```
FR (in):  create short URL (opt. alias, opt. TTL) · redirect · expiry
FR (out): analytics (later), user accounts, link editing
NFR:      100M writes/day · 100:1 reads · p99 redirect < 100ms · 99.99% read availability
          durable 5y · links unguessable-enough (not strictly secret)
```

*💡 Signal (navigation): scoped features, wrote assumptions, stated what matters (availability > consistency).*

### 0:05–0:08 — Estimation

**Candidate:** Quick numbers. 100 M/day ÷ 86,400 ≈ **1.2 K writes/s**; reads are 100× → **~116 K reads/s average**, maybe ~230 K at peak. Storage: assume ~500 bytes per record (long URL, code, timestamps, owner). 100 M × 365 × 5 = **1.8 × 10¹¹ records ≈ 91 TB**. Short code length: base62, 7 characters gives 62⁷ ≈ **3.5 × 10¹²** — comfortably above 1.8 × 10¹¹.

**Interviewer:** And what do these numbers tell you?

**Candidate:** Three things: reads dominate, so **caching** is essential — the working set of popular links is small; 91 TB of data means a **single node won't do**, so I'll plan to partition; and writes at ~1 K/s are trivial, so the write path doesn't drive complexity.

*💡 Signal: numbers connected to decisions; correct arithmetic.*

### 0:08–0:12 — API & data model

**Candidate:**

```
POST /v1/urls   {long_url, custom_alias?, ttl_days?}  -> 201 {short_url, code, expires_at}
GET  /{code}                                          -> 302 Location: <long_url>
```

On the redirect: **301 vs 302**? 301 is cacheable by browsers, which reduces load but means we never see the repeat clicks and can't expire/change the link; 302 keeps traffic flowing through us for analytics and expiry. I'd use **302** since you mentioned click counts and expiry.

**Interviewer:** Good. Data model?

**Candidate:** A single table keyed by the short code: `code (PK), long_url, created_at, expires_at, owner_id`. The only hot query is point-lookup by `code`, there are no joins — so a **key-value / wide-column store** (or sharded SQL) fits. I'd shard by `hash(code)`. Writes are low-volume, so I'd go with a managed NoSQL store for horizontal scaling, with replication factor 3.

### 0:12–0:20 — High-level design

**Candidate:** Here's the picture:

```mermaid
flowchart LR
    C["Client"] --> CDN["CDN / Edge (optional)"]
    CDN --> LB["Load Balancer"]
    LB --> API["URL Service (stateless)"]
    API --> CACHE["Redis cache<br/>code -> long_url"]
    API --> DB[("KV store<br/>code -> record")]
    API --> IDG["ID Generator"]
    API --> Q["Click events queue"] --> AN["Analytics workers"] --> OLAP[("Counts store")]
```

**Write path:** client calls `POST`; service validates the URL, gets a unique ID from the generator, base62-encodes it, writes `(code → long_url)` to the DB, returns the short URL. **Read path:** `GET /abc123` → check Redis; on hit redirect; on miss read DB, populate cache with TTL, redirect; async-publish a click event for analytics.

**Interviewer:** How do you generate the code? That's the interesting part.

### 0:20–0:35 — Deep dive: ID generation (with a mid-course correction)

**Candidate:** A simple approach: take an **MD5 of the long URL, base62-encode, and use the first 7 characters**. That's stateless and gives the same code for the same URL.

**Interviewer:** What could go wrong?

**Candidate:** *(pauses)* Truncation to 7 characters means **collisions** are possible — two different URLs mapping to the same prefix. With ~10¹¹ items in a 3.5 × 10¹² space, by the birthday bound collisions are *frequent*, not rare. I'd need check-then-write with retries — and under concurrency that check-then-insert is a race unless the DB enforces uniqueness. Also, the same URL by two users gets the same code, which conflicts with per-user analytics and custom TTLs.

*💡 Signal (trade-offs/self-correction): noticed the flaw before the interviewer spelled it out.*

**Candidate:** So I'd change approach: use a **unique counter** and base62-encode it. Collision-free by construction. A single global counter is a bottleneck and SPOF, so I'd use **range allocation**: a small coordination service (e.g., ZooKeeper/etcd or a DB sequence) hands out **blocks of, say, 1 million IDs** to each app server; each server increments locally in memory. Per block we do one coordination call.

**Interviewer:** What happens if an app server crashes with 400,000 IDs left in its block?

**Candidate:** Those IDs are simply **lost** — we have 3.5 × 10¹² codes and we use ~1.8 × 10¹¹, so skipping a few million is fine. We never reuse blocks, which preserves uniqueness. 

**Interviewer:** Sequential codes are guessable. Is that a problem?

**Candidate:** It depends on whether links must be private. If enumeration matters, I'd **scramble the ID** with a reversible bijection (e.g., a Feistel network/format-preserving permutation keyed by a secret) before base62 — still collision-free, but non-sequential. If secrecy is critical, links aren't the right protection anyway — use auth.

**Interviewer:** And custom aliases?

**Candidate:** Insert with a **conditional write** (`IF NOT EXISTS`) on the alias key; on conflict return `409`. Custom aliases live in the same keyspace, so the generator must not produce codes that collide with them — reserve a prefix or check on generation (rare).

### 0:35–0:42 — Scale, caching, failures

**Interviewer:** 116 K reads per second. How do you handle it?

**Candidate:** Redis cache with an **LRU** policy in front of the DB. The popularity distribution is skewed, so ~20% of links serve ~80% of traffic. Cache sizing: say 20% of daily-unique links: if 10 M distinct links are read per day at ~500 B, that's ~5 GB — tiny; I'd budget tens of GB with replicas. Expected hit rate ~90%+, leaving the DB with ~10–20 K QPS, which the sharded store handles.

**Interviewer:** What if a cache node dies?

**Candidate:** With consistent hashing only ~1/N of keys remap; those requests miss and go to the DB. To avoid a **stampede** on the DB, I'd use single-flight request coalescing and replicas of cache shards. The DB is sized to survive losing one cache shard for a short window.

**Interviewer:** What about one link going viral — 50 K requests/s for one code?

**Candidate:** That's a **hot key**. First, an **in-process LRU** on each app server with a short TTL (a few seconds) absorbs most of it. Second, a CDN can cache 302s briefly (`Cache-Control: max-age=…`), trading a tiny staleness window against load; I'd accept that for non-expired links. If the link has an expiry, we set the CDN max-age below the remaining TTL.

**Interviewer:** How do you expire links?

**Candidate:** **Lazy expiry** on read (check `expires_at`, treat as 404) plus a background sweeper that deletes expired rows in batches so storage doesn't grow unbounded — cheap since expired links are rare relative to total.

**Interviewer:** And click analytics at that volume?

**Candidate:** Don't write to the DB on the redirect path. Publish a click event to a **queue** (Kafka), aggregate in a stream processor into per-link per-hour counters, and store in a counts table. It's **eventually consistent** and at-least-once, so I'd dedupe by event ID or accept slight overcounting for display and recompute exact numbers from the log if needed.

### 0:42–0:45 — Wrap-up

**Candidate:** To summarise: stateless URL service behind a load balancer; **counter-range ID generation + base62** for collision-free codes; sharded KV store for durability; Redis plus local caches for the 100:1 read load; **302 redirects** so we can expire and count; analytics asynchronously via a queue. Trade-offs: I rejected hash-truncation due to collisions; I accept some wasted IDs on crashes; analytics counts are eventually consistent. With more time I'd cover abuse prevention (malware/phishing URL scanning, rate limits per user), multi-region deployment, and custom domains.

### Scoring debrief — Mock 1 (target level: L4 / SDE-2)

| Signal | Score (1–4) | Evidence |
|---|---|---|
| Problem navigation | **3.5** | Clarified scope, stated assumptions, kept time; analytics deferred sensibly |
| Solution design | **3** | Correct, simple, end-to-end; sensible store; read/write paths clear |
| Technical depth | **3** | Good on ID generation, caching; could go deeper on KV store internals/replication |
| Trade-offs | **3** | 301 vs 302, hash vs counter, lazy vs active expiry; corrected own flaw |
| Communication | **3.5** | Clear, structured, think-aloud |
| **Recommendation** | **Hire (L4); borderline-strong for L5** | Missing for L5: multi-region, deeper failure analysis, abuse/security depth, quantified DB limits |

**Coaching notes:** (1) *The correction on hash truncation is a strength — keep it audible.* (2) To reach L5: discuss replication/consistency of the KV store, rate limiting and abuse, multi-region failover, capacity numbers per node. (3) Mention the 301-vs-302 caching trade-off with numbers (load on redirect path) earlier.

---

## Mock 2 — News Feed (senior, ~L5, 45 minutes)

**Setting:** Interviewer: "Design a social media news feed (home timeline)." This candidate drives; the interviewer probes.

### 0:00–0:06 — Plan and requirements

**Candidate:** I'll structure this as: requirements, estimation, API and data model, high-level design, then two deep dives — *feed generation* and *ranking/serving* — followed by failure modes and trade-offs. If that works, I'll start with questions.

**Interviewer:** Sounds good.

**Candidate:** Functionally: users create posts (text/images), follow others, and see a **home feed** of posts from followed accounts, newest or ranked, with pagination. Out of scope for now: DMs, stories, ads. Is ranking in scope, or reverse-chronological?

**Interviewer:** Start with reverse-chronological; we can discuss ranking at the end.

**Candidate:** Non-functionals: **feed load p99 < 300 ms**, high availability, eventual consistency is fine (a post appearing within seconds is okay), durability for posts. Scale: assume **200 M DAU**, each opens the feed ~10×/day, posts ~2×/day (many users only read), average **200 followers**, with a **long tail of celebrities with tens of millions**.

**Interviewer:** Good. Go on.

### 0:06–0:10 — Estimation

**Candidate:**
- Posts: 200 M × 2 = 400 M/day ≈ **4.6 K writes/s** (peak ~14 K).
- Feed reads: 200 M × 10 = 2 B/day ≈ **23 K/s**, peak ~70 K.
- Post storage: 400 M × ~300 B ≈ **120 GB/day ≈ 44 TB/year**; media separately in object storage — roughly 10% of posts × 500 KB ≈ 20 TB/day, so images go to blob storage + CDN.
- **Fan-out:** 4.6 K posts/s × 200 followers ≈ **~1 M timeline inserts/s** if I precompute timelines. That's the critical number — it's the write-amplification problem.

**Interviewer:** So what's your strategy?

### 0:10–0:18 — API, data model, first design

**Candidate:**

```
POST /v1/posts           {text, media_ids[]}      -> 201 {post_id}      (Idempotency-Key)
POST /v1/follow/{uid}                              -> 204
GET  /v1/feed?cursor=<opaque>&limit=20             -> {posts[], next_cursor}
```

Cursor pagination because the feed changes constantly; offsets would duplicate or skip items.

**Data:** `posts(post_id, author_id, text, media, created_at)` — a partitioned store keyed by `post_id` (Snowflake-style, time-ordered); `follows(follower_id, followee_id)` stored both directions (by follower for "who do I follow", by followee for fan-out); a **timeline store** per user: `user_id -> list of post_ids` (Redis sorted set / list capped at ~800 entries) for precomputed feeds; users and media metadata separately.

**First design:**

```mermaid
flowchart LR
    C["Client"] --> GW["API Gateway / LB"]
    GW --> PS["Post Service"] --> PDB[("Posts DB<br/>sharded")]
    PS --> K["Kafka: post_created"]
    K --> FO["Fan-out workers"]
    FO --> FG[("Follow graph")]
    FO --> TL[("Timeline cache<br/>Redis: user -> post_ids")]
    GW --> FS["Feed Service"] --> TL
    FS --> PC[("Post cache")] 
    FS --> PDB
    PS --> OBJ[("Object storage + CDN")]
```

**Write path:** post is persisted, event emitted; fan-out workers read the author's followers and push the `post_id` into each follower's timeline list. **Read path:** feed service reads the user's timeline (post IDs), **hydrates** the posts from the post cache/DB in a batch, filters (blocked/deleted), returns the page.

### 0:18–0:30 — Deep dive: fan-out (with a mid-course correction)

**Candidate:** I chose **fan-out on write**, which makes reads very fast — a single Redis read plus a batched hydrate. *(thinks)* But wait — I computed ~1 M inserts/s on average, and that average hides the tail. A celebrity with **50 M followers** produces 50 M timeline writes per post. At a sustained 100 K inserts/s per worker fleet that's ~8 minutes of delay for that one post, and it floods the fan-out queue and starves normal users. So pure push is wrong for the tail.

*💡 Signal: caught own flaw, quantified it.*

**Candidate:** I'll switch to a **hybrid**: fan-out on write for accounts below a follower threshold (say 100 K, tunable), and **fan-out on read** for celebrities. When a user loads their feed, the feed service reads their precomputed timeline **and merges** recent posts from the celebrities they follow (stored in a small per-celebrity "recent posts" cache), sorted by time. A user follows only a handful of celebrities on average, so the read-time merge is bounded — say ≤ 20 lists of 50 items.

**Interviewer:** What are the costs of the hybrid?

**Candidate:** Read path becomes slightly more complex and slower — p99 rises a bit due to extra reads/merge; I'd cache the merged result for a short time per user. And there's a **threshold boundary** problem: a user crossing the threshold changes strategy; I'd handle it by treating the transition lazily (on next post) and not rewriting history.

**Interviewer:** Fan-out workers are lagging — the Kafka consumer group falls behind. What do you do?

**Candidate:** Several levers: (1) **back-pressure and prioritisation** — separate topics/queues for *active* followers vs. inactive ones: only fan out immediately to users active in the last N days; dormant users build their feed lazily on next login. (2) Autoscale consumers on lag. (3) **Partition by author or follower shard** so ordering/hot partitions are controlled. (4) Drop/skip fan-out for users with full timelines. Monitoring: consumer lag and age-of-oldest-unprocessed as the primary SLI for freshness.

**Interviewer:** How big is the timeline cache?

**Candidate:** 800 post IDs × 8 B ≈ 6.4 KB/user plus overhead, say ~10 KB. For 200 M DAU that's **~2 TB** — I'd only cache *active* users (e.g., last 7 days), shard Redis by `user_id` with consistent hashing, and replicate. Cold users rebuild from the follow graph + post store on demand.

### 0:30–0:38 — Failure modes & reliability (volunteered, then probed)

**Candidate:** Let me cover failure modes proactively. (1) **Redis shard dies:** timelines for ~1/N users are gone; reads fall back to **rebuilding** from the follow graph (pull path) — slower, so I'd rate-limit rebuilds and protect the DB; replicas minimise the occurrence. (2) **Kafka/fan-out outage:** posts still persist; feeds are stale until recovery — acceptable given eventual consistency; the pull path covers freshness for the author's own view. (3) **Hot post** (viral): hydration reads hammer one post-cache key → local in-process caches + key replication. (4) **Deletion/privacy changes:** hydration filters deleted/blocked posts at read time, since we store IDs, not content. 

**Interviewer:** What about consistency — a user posts and immediately refreshes. Do they see it?

**Candidate:** Fan-out is async, so no guarantee. For **read-your-writes**, the feed service merges the user's own recent posts directly from the posts store (or a per-user recent-posts cache) into their feed. Other users get eventual delivery within seconds.

**Interviewer:** What would your SLOs and alerts be?

**Candidate:** SLIs: feed p99 latency, error rate, **freshness** (time from post to appearance in followers' timelines — p95 under 10 s), fan-out lag. Burn-rate alerts on latency and freshness; page on sustained queue age; dashboards by shard to catch hot partitions.

### 0:38–0:43 — Ranking & ML (as promised)

**Interviewer:** Now suppose we want a ranked feed rather than chronological.

**Candidate:** I'd keep the architecture but add a **ranking stage** after candidate retrieval: gather ~500–1,000 candidates (from the timeline + celebrity merge + maybe recommended accounts), fetch features (post age, author affinity, engagement counters, user preferences) from a **feature store**, score with a lightweight model (GBDT or small neural net) within a latency budget (~50–100 ms), apply business rules (diversity, no repeated authors), then return the top page. Training data come from impression/click logs; I'd log impressions *and* positions to correct position bias. Cost: ranking adds latency and compute, so I'd cache per-user ranked pages briefly and degrade to chronological if the ranker is slow or down.

### 0:43–0:45 — Wrap-up

**Candidate:** Summary: write path persists the post then asynchronously fans out to follower timelines for normal accounts; celebrities are merged at read time; reads are a Redis timeline fetch plus batched hydrate; SLOs focus on latency and freshness. Key trade-offs: hybrid fan-out for write amplification vs. read complexity; eventual consistency with read-your-own-writes patch; cache only active users to control memory. Next I'd look at media pipeline, abuse/spam, privacy enforcement across all read paths, and multi-region replication.

### Scoring debrief — Mock 2 (target level: L5 / Senior)

| Signal | Score | Evidence |
|---|---|---|
| Problem navigation | **4** | Announced plan, scoped ranking, drove structure, time-boxed |
| Solution design | **3.5** | Clear read/write paths; correct hybrid; good data modelling; read-your-writes handled |
| Technical depth | **3.5** | Quantified fan-out, cache sizing, lag handling; could go deeper on follow-graph storage and Kafka partitioning |
| Trade-offs | **4** | Hybrid decision with costs; threshold boundary; active-vs-dormant optimisation |
| Communication | **3.5** | Crisp, proactive; checked in at transitions |
| **Recommendation** | **Strong hire (L5)**; *lean hire for L6* | For L6: more on org/ownership, cost modelling, multi-region active-active, abuse/trust & safety architecture, evolution plan |

**Coaching notes:** (1) The correction (pure push → hybrid) with a **quantified** reason is exactly what interviewers want. (2) Volunteering failure modes before being asked earned the "senior" signal. (3) Next level up: discuss how you'd *measure* whether the hybrid threshold is right (experiments, cost per feed), and the operational plan for rolling it out safely.

---

## Mock 3 — Payment System (staff, ~L6, 60 minutes)

**Setting:** Interviewer: "Design a payment system." (Deliberately vague.) The candidate must reframe ambiguity.

### 0:00–0:08 — Framing the problem (ambiguity first)

**Interviewer:** Design a payment system.

**Candidate:** "Payment system" can mean several things — a merchant-facing **payments platform** like a PSP, an internal **checkout** for one retailer, or a **wallet/bank transfer** system. They have different hard parts. Can I propose a scope and have you correct me?

**Interviewer:** Go ahead.

**Candidate:** I'll assume we're building a **merchant-facing payment platform**: merchants integrate via API to charge customers' **cards** (and maybe bank debits). We integrate with external **acquirers/PSPs/card networks** rather than being the bank. Core flows: *create payment → authorise → capture → refund*, webhooks to merchants, and **settlement/reconciliation**. In scope: correctness, idempotency, a ledger, reconciliation, multi-region reliability. Out of scope: building the card network, full fraud ML (I'll treat risk as a pluggable decision), and merchant onboarding/KYC UI. OK?

**Interviewer:** That's fine.

**Candidate:** Priorities, in order: **(1) never lose or duplicate money** (correctness), **(2) high availability of the authorise path** (a failed checkout loses merchants revenue), **(3) auditability** (every cent traceable), **(4) latency** — payments are 1–3 s anyway dominated by external networks, so I care about *our* overhead < ~100–200 ms. Scale: assume **50 M payments/day**, peak ~**3 K TPS**, and 99.99% API availability.

*💡 Signal (staff): reframed vague prompt, set priority order explicitly, rooted decisions in business risk.*

### 0:08–0:14 — Estimation & principles

**Candidate:** 50 M/day ≈ **580 TPS average**, ~3 K peak with campaign spikes. Each payment generates ~10 ledger entries/events (auth, capture, fees, tax, settlement lines) → ~30 K writes/s at peak to the ledger/event store — still moderate for a partitioned relational DB. Storage: ~2 KB/payment of state + ~1 KB ledger per entry×10 → ~12 KB × 50 M ≈ **600 GB/day** (~220 TB/year) — retention for audit (7+ years), so tiered storage matters.

Design principles I'll hold to: (a) **idempotency everywhere**, (b) an **append-only double-entry ledger** as the source of truth for money, (c) **explicit state machines** for payment lifecycle, (d) **no distributed transactions** — local transactions + outbox + sagas, (e) treat every external call as having a possible **unknown outcome**.

### 0:14–0:24 — API and architecture

**Candidate:**

```
POST /v1/payment_intents     Idempotency-Key: <uuid>   {amount, currency, customer, payment_method, metadata}
POST /v1/payment_intents/{id}/confirm
POST /v1/payment_intents/{id}/capture   {amount?}
POST /v1/refunds             Idempotency-Key           {payment_intent, amount}
GET  /v1/payment_intents/{id}
Webhooks: payment_intent.succeeded / .failed, refund.updated, dispute.created  (signed, retried)
```

```mermaid
flowchart LR
    M["Merchant"] --> GW["API Gateway<br/>authN, rate limit"]
    GW --> IDM["Idempotency layer"]
    IDM --> PIS["Payment Intent Service<br/>(state machine)"]
    PIS --> DB[("Payments DB<br/>+ outbox table")]
    DB -->|"CDC / outbox relay"| BUS["Event bus"]
    BUS --> ORCH["Payment Orchestrator<br/>routing + retries"]
    ORCH --> PSP1["PSP / Acquirer A"]
    ORCH --> PSP2["PSP / Acquirer B"]
    BUS --> LED["Ledger Service<br/>double-entry"]
    LED --> LDB[("Ledger DB<br/>append-only")]
    BUS --> WH["Webhook Service"]
    PSP1 --> RECON["Reconciliation<br/>settlement files"]
    RECON --> LED
    PIS --> VAULT["Vault / Tokenisation<br/>(PCI scope)"]
```

**Design notes:** card data never touches general services — a **vault/tokenisation** component isolates PCI scope; the rest handle tokens. The **Payment Intent Service** owns the lifecycle state machine: `requires_confirmation → processing → requires_capture/succeeded/failed/canceled`.

### 0:24–0:36 — Deep dive 1: idempotency and unknown outcomes (with a correction)

**Interviewer:** The merchant's request times out. What happens?

**Candidate:** The merchant retries with the **same Idempotency-Key**. At the gateway/idempotency layer we store `(merchant_id, key) → request fingerprint, status (in-progress/completed), response`, atomically with first processing. If the key exists and fingerprint matches, we return the stored response (or `409`/wait while in-progress); if the fingerprint *differs*, we return `422`. Keys expire after ~24 h–30 days. The check-and-set is done with a unique constraint in the same DB transaction as the payment creation, so two concurrent identical requests can't both proceed.

**Interviewer:** Fine. Now the harder one: we call the acquirer to authorise and the HTTP call **times out**. Did the card get charged?

**Candidate:** We *don't know* — that's the crux of payments. I won't mark it failed and I won't retry blindly. State becomes `processing/unknown`. The orchestrator then (1) **queries the acquirer** for the transaction status using our own idempotent reference (most PSPs accept a client-supplied request ID so a retry returns the original result), (2) if still unknown, relies on the **asynchronous notification/webhook or settlement file** from the acquirer, and (3) surfaces `processing` to the merchant, finalising via webhook. If the acquirer lacks idempotency support, we use **auth reversal/void** after timeout windows for safety and reconcile. Everything about this payment is serialised through its state machine, with transitions guarded by **optimistic version checks**.

**Interviewer:** How do you emit events reliably when you update the payment state?

**Candidate:** *(first answer)* The service updates the Payments DB and then publishes an event to Kafka. 

*(pauses)* Actually, that's a **dual-write problem**: if the process crashes between the DB commit and the publish, we lose the event — or, if reversed, publish an event for a rolled-back state. For money flows that's unacceptable. I'll use the **transactional outbox**: in the *same local DB transaction* as the state change, insert a row into an `outbox` table; a relay (CDC like Debezium or a poller) publishes outbox rows to the bus with **at-least-once** delivery; consumers dedupe by event ID (idempotent consumers). No distributed transaction needed.

*💡 Signal: self-correction with the right pattern; names consequences.*

### 0:36–0:46 — Deep dive 2: the ledger and reconciliation

**Interviewer:** Tell me about the ledger.

**Candidate:** The ledger is an **immutable, append-only, double-entry** record: every money movement is a **journal entry** with ≥2 lines where **debits = credits**, e.g. a successful capture of ₹1,000 with a 2% fee:

```
DR  Customer-funds-in-transit (acquirer receivable)   1,000
CR  Merchant balance (pending)                          980
CR  Platform fee revenue                                 20
```

Balances are **derived** (and cached/snapshotted), never mutated in place; corrections are new **reversing/adjusting entries**. Amounts stored as **integers in minor units** with explicit currency — no floats. Each posting carries an **idempotency key** (payment_id + event type) so reprocessing an event can't double-post; uniqueness is enforced by a DB constraint. 

**Interviewer:** Contention — your platform fee account gets touched by every payment.

**Candidate:** That's a classic **hot account**. I'd shard the fee account into **N sub-accounts** (e.g., by `payment_id mod N`) and sum on read/at settlement, or aggregate postings in batches. Merchant balance accounts are naturally partitioned by merchant. The ledger DB is partitioned by account/time; reads for statements are served from read models.

**Interviewer:** How do you know the ledger matches the real world?

**Candidate:** **Reconciliation** in three layers: (1) *internal* — ledger invariants (sum of all entries = 0, per-payment balances), run continuously; (2) *external* — match our transaction records with **acquirer settlement files** and bank statements daily (key: acquirer reference + amount + currency), classifying **breaks** (missing on either side, amount mismatch, duplicates) into an exceptions queue with SLAs and an ops tool; (3) *merchant payouts* — payout batches are generated from ledger balances with their own idempotency and verified against bank confirmations. Unmatched items create **adjustment entries**, never edits.

### 0:46–0:54 — Reliability, multi-region, security, org

**Interviewer:** How do you survive a region failure without double-charging?

**Candidate:** Payments are **partitioned by merchant** with a **home region** that is the single writer for that merchant's state (avoids multi-leader conflicts). Data is replicated synchronously to a second AZ in-region (RPO≈0 for committed payments) and asynchronously cross-region. On regional failure, a **fenced failover** promotes the standby region for affected merchants; idempotency keys and the state machines make replayed requests safe; for the async-replication gap we **reconcile** with acquirer data before declaring unknown payments final. Stateless layers are active-active; the ledger and payment state stay single-writer per partition. I'd also run **game days** for failover and for acquirer outages.

**Interviewer:** What if acquirer A degrades?

**Candidate:** The orchestrator uses **health-aware routing** with circuit breakers and per-acquirer success-rate metrics; it can **fail over to acquirer B** for *new* authorisations (never re-submit an in-flight one to a different acquirer without resolving its status first — otherwise double charge). Retries use capped exponential backoff with jitter and a retry budget to avoid amplifying the outage.

**Interviewer:** Security and compliance?

**Candidate:** PCI DSS scope minimisation via **tokenisation** and an isolated vault (HSM-backed keys, envelope encryption, strict access/audit); TLS/mTLS between services; secrets in a KMS; PII encryption and retention policies; **webhook signatures** (HMAC with timestamps to prevent replay); least-privilege operator access and **four-eyes** for adjustments; immutable audit logs.

**Interviewer:** You're the tech lead. How would you split this across teams and ship it?

**Candidate:** Boundaries follow the **correctness-critical cores**: (1) *Payments API & state machine*, (2) *Ledger & reconciliation*, (3) *Acquirer integrations (adapters + routing)*, (4) *Platform/vault/security*, (5) *Merchant experience (webhooks, dashboard)*. Contracts between them are event schemas and the idempotency semantics. Rollout: start with **one acquirer and card-only**, shadow-run the ledger against the legacy system, dual-run reconciliation, then canary by merchant cohort with kill switches. Success metrics: authorisation success rate, duplicate-charge rate (target zero), reconciliation break rate and time-to-resolve, p99 latency overhead, and incident count.

### 0:54–0:60 — Trade-offs & wrap-up

**Candidate:** The key trade-offs: **availability vs. correctness** — I'd accept returning `processing` rather than guessing; **single-writer-per-merchant** simplifies correctness at the cost of failover complexity; **outbox + at-least-once** over 2PC for resilience, accepting duplicate-safe consumers; **append-only ledger** over mutable balances for audit, accepting more storage and derived-balance machinery. Biggest risks: acquirer API inconsistencies on idempotency, hot ledger accounts, and operational reconciliation load — mitigated with sub-accounts, strong observability, and automation of break resolution. Next: fraud/risk integration, dispute handling (chargebacks as ledger flows), multi-currency/FX, and cost optimisation of routing (interchange/fees).

### Scoring debrief — Mock 3 (target level: L6 / Staff)

| Signal | Score | Evidence |
|---|---|---|
| Problem navigation | **4** | Reframed ambiguity, defined scope/priority order, explicit risks |
| Solution design | **4** | Correctness-first architecture; coherent state machine/ledger/outbox/vault |
| Technical depth | **4** | Unknown outcomes, idempotency semantics, double-entry, hot accounts, reconciliation layers |
| Trade-offs & judgment | **4** | Availability vs correctness; routing failover hazard; single-writer vs multi-region |
| Communication / leadership | **3.5** | Clear, structured; team split & rollout plan show staff-level scope |
| **Recommendation** | **Strong hire (L6)** | For L7: multi-year platform evolution (ledger-as-a-product, multi-rail abstraction), cost/regulatory strategy across regions, build-vs-buy of core components, org-level risk management |

**Coaching notes:** (1) The **reframing** in the first minutes is the clearest staff signal. (2) The **outbox correction** was handled correctly; staff candidates should preempt it. (3) *Never* retry an in-flight payment to a different acquirer before its status is resolved — a classic probe. (4) To reach L7: tie architecture to business strategy (margins, rails, compliance) and describe how the platform evolves over 2–3 years.

---

## Mock 4 — LLD: Parking Lot (45 minutes)

**Setting:** Interviewer: "Design a parking lot." Candidate codes in an editor. See also the full write-up: [Parking lot LLD](../LLD/06-lld-problems/01-parking-lot.md) and the [LLD framework](01-interview-framework.md#9-the-lld--ood-framework).

### 0:00–0:07 — Clarify requirements

**Interviewer:** Design a parking lot.

**Candidate:** Let me clarify. Single lot with multiple levels? Vehicle types? How is it priced? Do we need payment, and is concurrency in scope (multiple entry gates)?

**Interviewer:** Multiple levels. Motorcycles, cars, trucks. Hourly pricing by vehicle type. Payment can be abstracted. Multiple entry/exit gates, so yes, think about concurrency.

**Candidate:** Assumptions: slots have sizes **small/medium/large**; a motorcycle can use any slot, a car medium or large, a truck only large; allocation prefers the **smallest slot that fits** (best fit) and the **lowest level** (closest to the exit); entering gives a **ticket**; exiting computes the fee from duration, rounded up to whole hours with a 1-hour minimum. Out of scope: payment gateway, reservations, persistence, EV chargers (I'll show how they'd slot in).

*💡 Signal: clear, bounded scope; stated rule decisions as assumptions.*

### 0:07–0:15 — Entities and design decisions

**Candidate:** Nouns → classes: `Vehicle` (plate, type), `Slot` (id, size type, level, occupant), `Ticket` (id, vehicle, slot, entry/exit time, amount), `ParkingLot` (the orchestrator). Enums for `VehicleType` and `SlotType`. Two behaviours vary, so I'll use **Strategy**: `PricingStrategy` (hourly now; weekend/dynamic later) and `SlotAllocationStrategy` (best-fit/lowest-level now; nearest-to-entrance later). A **compatibility table** `FITS` maps vehicle type to acceptable slot types in preference order — data rather than `if/else`.

```mermaid
classDiagram
    class ParkingLot {
      -slots: list~Slot~
      -active: dict~str, Ticket~
      +park(vehicle) Ticket
      +unpark(ticketId) Ticket
      +available() dict
    }
    class Slot { +id +type +level +vehicle +free }
    class Ticket { +id +vehicle +slot +entry_time +exit_time +amount }
    class Vehicle { +plate +type }
    class PricingStrategy { <<interface>> +price(vehicle, duration) }
    class HourlyPricing
    class SlotAllocationStrategy { <<interface>> +pick(slots, vehicle) }
    class BestFitLowestLevel
    ParkingLot o-- Slot
    ParkingLot --> PricingStrategy
    ParkingLot --> SlotAllocationStrategy
    ParkingLot --> Ticket
    Ticket --> Slot
    Ticket --> Vehicle
    PricingStrategy <|.. HourlyPricing
    SlotAllocationStrategy <|.. BestFitLowestLevel
```

**Interviewer:** Why not subclasses `Car`, `Truck`, `Motorcycle`?

**Candidate:** They differ only in **data** (which slots fit, the rate), not behaviour. An enum plus a table avoids an inheritance tree that adds nothing. If vehicles later gain behaviour — say, EVs needing charging sessions — I can introduce a type or a capability then.

### 0:15–0:33 — Code the core flow

**Candidate:** I'll write signatures and core flows first, inject the clock for testability, and protect the **choose-and-claim** step with a lock so two gates can't be assigned the same slot.

```python
from __future__ import annotations

import threading
import uuid
from abc import ABC, abstractmethod
from dataclasses import dataclass, field
from datetime import datetime, timedelta
from enum import Enum
from typing import Callable, Dict, List, Optional


# ---------- enums & value objects ----------
class VehicleType(Enum):
    MOTORCYCLE = 1
    CAR = 2
    TRUCK = 3


class SlotType(Enum):
    SMALL = 1    # fits motorcycle
    MEDIUM = 2   # fits car (or motorcycle)
    LARGE = 3    # fits truck (or smaller)


# which slot types can host which vehicle, in preference order (best fit first)
FITS: Dict[VehicleType, List[SlotType]] = {
    VehicleType.MOTORCYCLE: [SlotType.SMALL, SlotType.MEDIUM, SlotType.LARGE],
    VehicleType.CAR: [SlotType.MEDIUM, SlotType.LARGE],
    VehicleType.TRUCK: [SlotType.LARGE],
}


@dataclass(frozen=True)
class Vehicle:
    plate: str
    type: VehicleType


class ParkingFullError(Exception):
    pass


class InvalidTicketError(Exception):
    pass


# ---------- entities ----------
class Slot:
    def __init__(self, slot_id: str, type_: SlotType, level: int):
        self.id, self.type, self.level = slot_id, type_, level
        self.vehicle: Optional[Vehicle] = None

    @property
    def free(self) -> bool:
        return self.vehicle is None


@dataclass
class Ticket:
    id: str
    vehicle: Vehicle
    slot: Slot
    entry_time: datetime
    exit_time: Optional[datetime] = None
    amount: Optional[float] = None


# ---------- strategies ----------
class PricingStrategy(ABC):
    @abstractmethod
    def price(self, vehicle: Vehicle, duration: timedelta) -> float: ...


class HourlyPricing(PricingStrategy):
    RATES = {VehicleType.MOTORCYCLE: 10.0, VehicleType.CAR: 20.0, VehicleType.TRUCK: 50.0}

    def price(self, vehicle: Vehicle, duration: timedelta) -> float:
        hours = max(1, -(-int(duration.total_seconds()) // 3600))  # ceil, min 1h
        return hours * self.RATES[vehicle.type]


class SlotAllocationStrategy(ABC):
    @abstractmethod
    def pick(self, slots: List[Slot], vehicle: Vehicle) -> Optional[Slot]: ...


class BestFitLowestLevel(SlotAllocationStrategy):
    """Prefer the smallest slot type that fits, then the lowest level (closest to the exit)."""

    def pick(self, slots: List[Slot], vehicle: Vehicle) -> Optional[Slot]:
        for slot_type in FITS[vehicle.type]:
            candidates = [s for s in slots if s.free and s.type == slot_type]
            if candidates:
                return min(candidates, key=lambda s: (s.level, s.id))
        return None


# ---------- orchestrator ----------
class ParkingLot:
    def __init__(self, slots: List[Slot], pricing: PricingStrategy,
                 allocator: SlotAllocationStrategy,
                 clock: Callable[[], datetime] = datetime.now):
        self._slots = slots
        self._pricing = pricing
        self._allocator = allocator
        self._clock = clock                      # injectable -> deterministic tests
        self._active: Dict[str, Ticket] = {}
        self._lock = threading.Lock()            # protects slot state + active tickets

    def park(self, vehicle: Vehicle) -> Ticket:
        with self._lock:                         # choose + claim must be one atomic step
            if any(t.vehicle == vehicle for t in self._active.values()):
                raise ValueError(f"{vehicle.plate} is already parked")
            slot = self._allocator.pick(self._slots, vehicle)
            if slot is None:
                raise ParkingFullError(f"No slot available for {vehicle.type.name}")
            slot.vehicle = vehicle
            ticket = Ticket(uuid.uuid4().hex[:8], vehicle, slot, self._clock())
            self._active[ticket.id] = ticket
            return ticket

    def unpark(self, ticket_id: str) -> Ticket:
        with self._lock:
            ticket = self._active.pop(ticket_id, None)
            if ticket is None:
                raise InvalidTicketError(ticket_id)
            ticket.exit_time = self._clock()
            ticket.amount = self._pricing.price(ticket.vehicle, ticket.exit_time - ticket.entry_time)
            ticket.slot.vehicle = None
            return ticket

    def available(self) -> Dict[SlotType, int]:
        with self._lock:
            out = {t: 0 for t in SlotType}
            for s in self._slots:
                if s.free:
                    out[s.type] += 1
            return out


def build_lot(clock=datetime.now) -> ParkingLot:
    slots = []
    for level in (0, 1):
        slots += [Slot(f"L{level}-S{i}", SlotType.SMALL, level) for i in range(2)]
        slots += [Slot(f"L{level}-M{i}", SlotType.MEDIUM, level) for i in range(2)]
        slots += [Slot(f"L{level}-L{i}", SlotType.LARGE, level) for i in range(1)]
    return ParkingLot(slots, HourlyPricing(), BestFitLowestLevel(), clock)


if __name__ == "__main__":
    now = [datetime(2026, 1, 1, 9, 0)]
    lot = build_lot(clock=lambda: now[0])

    t1 = lot.park(Vehicle("KA01-CAR", VehicleType.CAR))
    t2 = lot.park(Vehicle("KA02-BIKE", VehicleType.MOTORCYCLE))
    t3 = lot.park(Vehicle("KA03-TRK", VehicleType.TRUCK))
    print("parked:", t1.slot.id, t2.slot.id, t3.slot.id)
    print("available:", {k.name: v for k, v in lot.available().items()})

    now[0] += timedelta(hours=2, minutes=10)       # 2h10m -> billed as 3h
    done = lot.unpark(t1.id)
    print(f"car paid {done.amount} for {done.exit_time - done.entry_time}")

    # concurrency check: 20 threads race for the 5 slots that can host a car (4 medium + 1 large)
    results, errors = [], []
    def worker(i):
        try:
            results.append(lot.park(Vehicle(f"RACE-{i}", VehicleType.CAR)).slot.id)
        except ParkingFullError:
            errors.append(i)
    threads = [threading.Thread(target=worker, args=(i,)) for i in range(20)]
    [t.start() for t in threads]; [t.join() for t in threads]
    assert len(results) == len(set(results)), "a slot was assigned twice!"
    print(f"race: {len(results)} parked (unique slots), {len(errors)} rejected")
```

**Demo output (actual run):**

```text
parked: L0-M0 L0-S0 L0-L0
available: {'SMALL': 3, 'MEDIUM': 3, 'LARGE': 1}
car paid 60.0 for 2:10:00
race: 5 parked (unique slots), 15 rejected
```

*The car is billed 3 hours × 20 = 60. The race test launches 20 threads for the 5 slots that can host a car (4 medium + 1 large), proving no slot is assigned twice.*

### 0:33–0:40 — Interviewer follow-ups

**Interviewer:** Walk me through concurrency. Why one lock — is that a bottleneck?

**Candidate:** The critical invariant is *"a slot is assigned to at most one vehicle"*. `park` must **read free slots, choose, and mark occupied atomically**; that's why it's inside a lock. A single lock is fine at tens of operations per second — it's O(n) scan under the lock though. If throughput mattered, I'd **partition**: per-level locks or per-slot-type free lists (`queue.Queue`/deque), so `park` is a pop and `unpark` is a push — O(1) and atomic. A multi-lot deployment would partition by lot. I'd keep the lock-based version first because it's simplest to reason about, and measure.

**Interviewer:** Add **weekend pricing** and **EV charging slots**.

**Candidate:** Weekend pricing is a new `PricingStrategy` — e.g., `WeekendSurchargePricing(inner: PricingStrategy)` as a **Decorator** that multiplies the inner price if either entry or exit falls on a weekend; no change to `ParkingLot`. EV slots: add `SlotType.EV`, add `EV` to the allowed list for `VehicleType.CAR`/ a new `ELECTRIC_CAR` type whose `FITS` prefers `EV` slots first, then falls back to medium. If charging time is billed, introduce a `ChargingSession` attached to the `Ticket` and a `PricingStrategy` that sums parking + charging — still no change to the orchestrator.

**Interviewer:** What about `unpark` with a lost ticket?

**Candidate:** Add `find_ticket_by_plate` (an index `plate → ticket_id`) and a policy object (`LostTicketPolicy`) that applies a flat fee; the same lock protects the index. I'd also raise a typed `InvalidTicketError` for unknown/duplicate-exit tickets — already in the code — so double-exit is rejected.

**Interviewer:** How would you test it?

**Candidate:** Unit tests with the **injected clock**: pricing boundaries (59 min, 61 min, exactly 60), best-fit selection when the small slots are full, "full" errors, double unpark, and the concurrency test above run repeatedly. Property test: after N random park/unpark ops, free + occupied == total and no vehicle appears twice.

### Debrief — Mock 4 (target: mid/senior LLD)

| Criterion | Score | Evidence |
|---|---|---|
| Requirements & scope | **3.5** | Clear assumptions; explicit out-of-scope |
| Object model & SRP | **3.5** | Small focused classes; enum+table instead of needless inheritance |
| Patterns with motivation | **3.5** | Strategy ×2 (pricing, allocation), Decorator for weekend; no pattern-stuffing |
| Code quality & correctness | **3.5** | Runs; typed; injected clock; errors modelled |
| Concurrency | **3** | Correct critical section; discussed O(1) alternative |
| Extensibility | **4** | Weekend pricing / EV absorbed without touching orchestrator |
| Communication | **3.5** | Narrated design decisions |
| **Recommendation** | **Hire (L4–L5)** | For stronger senior signal: per-level locking implementation, event/Observer for occupancy display, persistence/repository abstraction |

**Common mistakes avoided here:** database-first modelling; God `Manager` class; hard-coded `if vehicle.type == …` chains; no demo; ignoring thread-safety; floating-point money (production code would use `Decimal`/integer cents — fine for a demo, worth a mention).

---

## 4. Practice protocol (using these scripts)

| Round | Action |
|---|---|
| 1 | Read the interviewer prompt only; do a **full cold attempt** (45 min). |
| 2 | Read the matching mock; mark where it differs from your approach. |
| 3 | Re-do the **deep dive** that you handled worst, aloud, with a timer (10 min). |
| 4 | Re-attempt the whole problem 1 week later; ask a friend to inject *two* probes from the [50 follow-ups](07-interviewer-perspective.md#8-the-50-probing-follow-up-questions-interviewers-use). |

## 5. Common pitfalls when practising

- **Reading instead of speaking** — interviewing is a *verbal* skill; practise aloud.
- **Memorising these dialogues** — the point is the *structure*, not the script; adapt when prompts change.
- **Skipping the debrief** — write your own rubric scores after each mock.

## 6. Interview question bank (derived from the mocks)

| # | Question | Level | Where it shows up | What a strong answer covers |
|---|---|---|---|---|
| 1 | "Why not truncate a hash for short codes?" | Mid | Mock 1 | Birthday collisions, concurrent insert races, per-user semantics; counter+base62 |
| 2 | "What if your fan-out queue is hours behind?" | Senior | Mock 2 | Prioritise active users, autoscale on lag, lazy rebuild, freshness SLO |
| 3 | "The acquirer call timed out — now what?" | Staff | Mock 3 | Unknown outcome, idempotent status query, don't re-route in-flight, reconcile |
| 4 | "How do you avoid dual-write inconsistencies?" | Senior–Staff | Mock 3 | Transactional outbox + CDC, idempotent consumers |
| 5 | "How would you make `park()` scalable?" | Mid–Senior | Mock 4 | Partitioned locks / free lists, O(1) allocation, measure first |
| 6 | "How do you add a new pricing rule without changing the orchestrator?" | Mid | Mock 4 | Strategy/Decorator, open-closed |

## 7. Worked answers

### Q: "In Mock 2, why is the hybrid threshold 100 K and how would you tune it?"

**Model answer:** The threshold balances **write amplification** against **read-path cost**. Pick it so that fan-out of one post at the threshold completes within the freshness SLO (e.g., 100 K inserts at ~50–100 K/s ≈ 1–2 s). Tune with data: measure fan-out cost (inserts/s, queue lag) vs. extra read latency from merging celebrities, via an experiment across thresholds (e.g., 50 K, 100 K, 500 K), comparing p99 feed latency, freshness p95, and infrastructure cost. Make it a **dynamic config per author** (and optionally by recent post frequency), not a constant.

### Q: "In Mock 3, why single-writer-per-merchant instead of multi-region active-active writes?"

**Model answer:** Payments need **serialised state transitions** and unique idempotency keys; multi-writer replication would require conflict resolution on money-related state — LWW is unacceptable. Single-writer per partition with fenced failover gives linearisable per-merchant state at the cost of failover complexity and cross-region latency for merchants far from their home region (mitigated by routing merchants to the nearest home region at onboarding). Stateless tiers remain active-active.

## 8. Interviewer's perspective

- **Probing (mock-level):** does the candidate *produce evidence* for each signal in the time box, **including a correction**?
- 🟢 **Green flags:** assumptions stated, numbers used, self-correction, volunteer failure modes, level-appropriate scope (reframing at staff).
- 🔴 **Red flags:** (in these contexts) hashing without collision analysis; dual-write without outbox; naïve retry of payments; locking the world without discussing the critical section.
- **Typical follow-up chain:** see [§8.6 of Interviewer's perspective](07-interviewer-perspective.md#86-how-follow-ups-chain).

## 9. Cheat sheet

1. **Announce the plan, write assumptions, estimate, connect numbers to decisions.**
2. **Corrections are green flags** — state the flaw, the consequence, the fix.
3. **Hash truncation → collisions; use counters/ranges + base62.**
4. **Pure fan-out-on-write fails for celebrities → hybrid.**
5. **Payments: idempotency + unknown outcome + outbox + immutable double-entry ledger + reconciliation.**
6. **Never double-submit an in-flight payment to another acquirer before resolving status.**
7. **LLD: enum + table > needless subclasses; Strategy for varying policy; lock the choose-and-claim step.**
8. **End every design with a 30-second summary + risks.**

## 10. Further reading

- Case studies: [URL shortener](../HLD/13-case-studies/01-url-shortener.md) · [News feed](../HLD/13-case-studies/10-news-feed-twitter.md) · [Payment system](../HLD/13-case-studies/20-payment-system.md) · [Parking lot LLD](../LLD/06-lld-problems/01-parking-lot.md).
- Concepts: [Idempotent operations](../HLD/07-asynchronism/04-idempotent-operations.md) · [Saga & 2PC](../HLD/12-distributed-systems-advanced/02-distributed-transactions-saga-2pc.md) · [CDC & outbox](../HLD/12-distributed-systems-advanced/06-gossip-quorum-crdt-and-cdc.md) · [Strategy](../LLD/04-behavioral-patterns/03-strategy.md) · [Decorator](../LLD/03-structural-patterns/04-decorator.md).
- External: Stripe on [idempotency](https://stripe.com/blog/idempotency) and [payment API design](https://stripe.com/blog/payment-api-design); Airbnb on [avoiding double payments](https://medium.com/airbnb-engineering/avoiding-double-payments-in-a-distributed-payments-system-2981f6b070bb); [Pat Helland — *Life beyond distributed transactions*](https://queue.acm.org/detail.cfm?id=3025012); [Designing Data-Intensive Applications](https://dataintensive.net/).
- Companion: [Framework](01-interview-framework.md) · [Interviewer's perspective](07-interviewer-perspective.md) · [Company-wise list](04-company-wise-question-list.md).
