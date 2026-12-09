# The Interview Framework: HLD, LLD & "Extend an Existing System"

> **Level:** All levels · **Read time:** ~35 min · **Use it for:** every design round, from SDE-1 to Principal
> **Prerequisites:** [How to approach system design](../HLD/01-foundations/02-how-to-approach-system-design.md), [How to answer an LLD interview](../LLD/01-foundations/01-how-to-answer-an-lld-interview.md), [Back-of-envelope estimation](../HLD/01-foundations/05-back-of-envelope-estimation.md)

## 1. TL;DR

- A design interview is a **collaborative simulation of a working session**, not an exam with a hidden answer. You are graded on *how you think*, not on matching a reference architecture.
- Use a **fixed skeleton** so you never freeze: *Requirements → Estimation → API → Data model → High-level design → Deep dives → Bottlenecks/failures → Trade-offs & wrap-up*.
- **Time-box ruthlessly.** The most common failure mode is spending 25 minutes on requirements + boxes-and-arrows and never reaching a deep dive.
- **Drive the conversation** (announce the plan, check in, steer to depth), but **yield** when the interviewer redirects — their redirect *is* the rubric talking.
- Say **trade-offs out loud** ("I'm choosing X over Y because…"). Silent correct decisions score lower than narrated reasonable ones.
- When you don't know something: **name what you do know, reason from first principles, state an assumption, and move on.** Never bluff.
- For LLD the skeleton changes: *Requirements → Use cases → Entities → Relationships → Patterns → Code the core → Extend*. For "add a feature to an existing system" it changes again: *Understand → Constrain → Smallest change → Migrate/roll out → Observe*.

## 2. Why this matters in interviews

Interviewers at most large companies fill in a structured feedback form (see [Interviewer's perspective](07-interviewer-perspective.md)). The axes are broadly the same everywhere: **problem navigation/scoping, solution design, technical depth, communication, trade-off reasoning**. A framework is how you *consistently produce evidence* for every axis in 45–60 minutes. Without one, strong engineers regularly under-perform because they leave axes (usually estimation, failure handling, or trade-offs) unaddressed.

## 3. The HLD framework (the "RADIO-style" skeleton)

Several public frameworks exist (e.g. [RADIO](https://www.greatfrontend.com/) for front-end, the System Design Primer's 4-step process, ByteByteGo's 4-step process, Hello Interview's delivery framework). They all converge on the same loop. This guide uses an 8-step version:

```mermaid
flowchart LR
    A["1 Requirements<br/>& scope"] --> B["2 Estimation<br/>(light)"]
    B --> C["3 API"]
    C --> D["4 Data model"]
    D --> E["5 High-level<br/>design"]
    E --> F["6 Deep dives<br/>(2-3)"]
    F --> G["7 Bottlenecks<br/>& failures"]
    G --> H["8 Trade-offs<br/>& wrap-up"]
    F -. "interviewer redirects" .-> E
    G -. "new requirement" .-> A
```

### 3.1 Time budgets

| Step | 45-min round | 60-min round | Output you leave on the board |
|---|---|---|---|
| 0. Intro / listen | 1 | 2 | Problem restated in your words |
| 1. Requirements & scope | 5 | 7 | FR list (in/out), NFR list with numbers |
| 2. Estimation | 3 | 5 | QPS (avg/peak), storage/yr, bandwidth, "what it implies" |
| 3. API design | 3 | 4 | 3–6 endpoints with key params |
| 4. Data model | 4 | 5 | Entities, keys, DB choice + reason |
| 5. High-level design | 8 | 10 | Boxes-and-arrows covering write path & read path |
| 6. Deep dives | 12 | 18 | 2–3 hardest components in detail |
| 7. Bottlenecks & failures | 5 | 6 | Hot keys, SPOFs, region failure, back-pressure |
| 8. Trade-offs & wrap-up | 3 | 3 | Summary, what you'd do next |
| **Buffer / interviewer questions** | 1 | – | |

> 💡 **Rule of thumb:** *by minute 15 (45-min) or minute 20 (60-min) you must have a complete end-to-end design on the board.* Everything after is depth.

> 💡 **Senior+ adjustment:** shrink steps 1–4 by 30–40% (be fast, not shallow) and give deep dives more room. Junior candidates should do the opposite: spend a bit longer on requirements and make the *simple* design clean before touching scale.

### 3.2 Step 1 — Requirements & scope (the highest-leverage 5 minutes)

**Goal:** turn a one-line prompt into a *bounded* problem and show product sense.

Ask in this order:

1. **Users & use cases** — "Who uses this? What are the 3 most important things they do?"
2. **Functional scope** — "Should I include X? I'll assume Y is out of scope unless you want it."
3. **Scale** — DAU/MAU, read:write ratio, data size, growth, peak vs average.
4. **Non-functional priorities** — latency target (p99), availability vs consistency, durability, freshness, global vs single region.
5. **Constraints** — existing tech, compliance (PCI, GDPR), budget, team size (for staff+).

**Phrases that work**

- "Before I draw anything, I'd like to pin down scope. Can I ask 4–5 quick questions?"
- "I'll assume ~100 M DAU with a 100:1 read:write ratio — shout if that's off."
- "Which matters more here: **never losing a write** or **never being unavailable**? That decides CP vs AP."
- "I'll park X and Y as out of scope and revisit if time allows."
- "Let me restate the requirements to make sure we agree." *(Write them down — this is your contract.)*

**Anti-patterns:** asking 15 questions with no pen on the whiteboard; asking questions you could *state as assumptions*; not writing the answers down; ignoring non-functional requirements.

**Template to write on the board**

```
FUNCTIONAL (in)          NON-FUNCTIONAL             OUT OF SCOPE
1. shorten URL           - 100M new URLs/day         - analytics (later)
2. redirect              - p99 redirect < 100ms      - custom domains
3. expiry (optional)     - 99.99% read availability
                         - durable, 10y retention
```

### 3.3 Step 2 — Back-of-envelope estimation (light, purposeful)

**Goal:** derive numbers that *change design decisions*, not to show off arithmetic. See [Numbers & formulas cheatsheet](05-numbers-and-formulas-cheatsheet.md).

Do exactly this:

1. **QPS** = daily actions ÷ 86 400 (round to ~10⁵). Peak ≈ 2–5× average.
2. **Storage** = records/day × bytes × retention (×replication factor).
3. **Bandwidth** = QPS × payload size.
4. **State the implication** — "~58 K peak read QPS → single DB can't serve it → need cache; 36 TB/yr → one node can't hold it comfortably → plan to shard."

**Phrases**

- "I'll round aggressively — order of magnitude is what matters."
- "1 M req/day is about 12 QPS, so 100 M/day is ~1.2 K QPS, ~4 K at peak."
- "That tells me the read path needs a cache but the write path doesn't need sharding on day one."

**Anti-patterns:** 6 minutes of multiplication; unit mistakes (bits vs bytes); skipping the "so what"; false precision (3 decimals).

### 3.4 Step 3 — API design

**Goal:** make the contract explicit, which forces clarity on entities, auth, pagination and idempotency.

- List **3–6 endpoints** (REST unless there's a reason — gRPC internal, WebSocket for push). See [RPC, gRPC, REST, GraphQL](../HLD/03-networking-dns-cdn/04-rpc-grpc-rest-graphql.md).
- For each: verb + path, key params, response shape, **idempotency** for unsafe writes, **pagination** (cursor beats offset at scale), **auth** (who is the caller).
- Mention versioning and rate limits in one sentence.

```
POST /v1/urls            {long_url, custom_alias?, ttl?}  -> 201 {short_url}
GET  /{code}                                              -> 301/302 Location
GET  /v1/feed?cursor=abc&limit=20                         -> {items[], next_cursor}
POST /v1/payments        Idempotency-Key: <uuid>          -> 202 {payment_id, status}
```

**Phrases:** "Writes carry an idempotency key so retries are safe." · "I'll use cursor pagination since offsets get slow and unstable on a live feed."

### 3.5 Step 4 — Data model

**Goal:** show you derive storage choices from **access patterns**, not fashion.

1. List entities and **their queries** ("get by code", "list a user's posts newest-first", "range by time").
2. Choose store(s) per access pattern — see [SQL vs NoSQL](../HLD/05-databases/01-sql-vs-nosql.md) and [NoSQL types](../HLD/05-databases/02-nosql-types.md).
3. State **primary key / partition key / sort key**, secondary indexes, and the **sharding key** (and why it avoids hot spots).
4. Note **consistency needs** per entity (money = strong; likes = eventual).

**Phrases:** "The dominant query is point lookup by code, so a key-value/wide-column store fits; there are no joins." · "I'd start on Postgres; at this scale I can shard by `user_id` later using consistent hashing."

### 3.6 Step 5 — High-level design

**Goal:** an end-to-end picture that satisfies functional requirements and the headline NFRs.

Process:

1. Draw **client → edge (CDN/DNS/LB) → stateless services → data stores** first (the "default web architecture").
2. Trace the **write path**, then the **read path**, narrating each hop.
3. Add **async paths** (queues/streams) only where a requirement justifies them (fan-out, notifications, transcoding, analytics).
4. Label every arrow with **protocol or payload** when non-obvious.
5. **Stop** when the design works; announce your deep-dive candidates.

**Phrases:** "Let me trace one write end-to-end." · "I'm putting a queue here because the user doesn't need to wait for X, and it absorbs spikes." · "I'd like to deep-dive on A and B because they're the riskiest; do you have a preference?"

### 3.7 Step 6 — Deep dives (where levels are decided)

Pick **2–3** components that are (a) hardest, (b) most specific to this problem, (c) where you have real depth. Typical picks:

| Problem family | Typical deep dives |
|---|---|
| Feed / social | fan-out strategy (write vs read, celebrity problem), ranking, cache layout |
| Chat | connection management, message ordering, delivery receipts, offline sync |
| Payments / ledger | idempotency, exactly-once effects, double-entry ledger, reconciliation |
| Geo | geohash/quadtree/S2, driver location ingestion, matching |
| Storage / KV | partitioning, replication/quorum, compaction, failure detection |
| Search | inverted index, sharding, ranking, freshness |
| Video | upload/transcode pipeline, adaptive bitrate, CDN |
| Rate limiter / counters | algorithm, distributed counters, race conditions, hot keys |
| ML/AI systems | retrieval/embedding pipeline, serving latency, freshness, cost, evaluation |

For each deep dive use **the 5-beat pattern**: *problem → options (2–3) → pick + why → how it works (numbers/algorithm) → failure modes*.

**Phrases:** "There are three ways to do X: A, B, C. A is simplest but …; I'd pick B because our read:write is 100:1." · "The tricky bit here is ordering; let me walk through what can go wrong."

### 3.8 Step 7 — Bottlenecks, failures, and scaling

Run this mental checklist and verbalize 4–6 items (see [Reliability patterns](../HLD/11-reliability-resiliency-security/02-resiliency-patterns.md), [Back pressure](../HLD/07-asynchronism/03-back-pressure.md)):

- **SPOFs:** LB, primary DB, queue broker, coordinator, DNS.
- **Hot keys / hot partitions:** celebrity user, viral URL, popular product.
- **Thundering herd / cache stampede:** TTL expiry on a hot key — see [Eviction & invalidation](../HLD/06-caching/03-eviction-and-invalidation.md).
- **Back-pressure & overload:** bounded queues, load shedding, retries with jitter, circuit breakers.
- **Data growth:** retention, tiering, resharding plan.
- **Regional failure:** active-passive vs active-active, RPO/RTO — see [Availability patterns](../HLD/02-cap-consistency-availability/04-availability-patterns.md).
- **Poison messages / duplicates:** DLQ, idempotent consumers.
- **Observability:** the 3–4 metrics and alerts you'd page on (SLOs).
- **What breaks first at 10×?** (A great closing line.)

### 3.9 Step 8 — Trade-offs & wrap-up

- **Summarize in 30 s:** "Requests hit … reads are served from …; the hard parts are … and we solved them with …."
- **Name 2–3 conscious trade-offs** and what you'd change if requirements shifted ("if we needed read-your-writes globally, I'd …").
- **List what you'd do with more time:** security, cost, migration, testing, privacy/compliance.

## 4. Whiteboard & diagram hygiene

| Do | Don't |
|---|---|
| Reserve **left = requirements/numbers**, **center = diagram**, **right = deep-dive scratch** | Fill the board randomly; no room left for deep dives |
| Draw **left-to-right** (clients → data) | Spaghetti with crossing arrows |
| **Label** every box with a role ("Feed Service") and arrows with action ("POST /tweet") | Anonymous rectangles |
| Use **consistent shapes**: rectangle = service, cylinder = DB, parallelogram/queue = log/queue, cloud = external | Mixed conventions |
| Number the arrows for flows ("① write, ② fan-out") | Narrating without pointing |
| Draw the **simple version first**, then *annotate upgrades* (cache, replica, shard) | Draw 25 boxes before any flow |
| Show **data stores per access pattern** | One "Database" box |
| Mark **sync vs async** (solid vs dashed) | Hide where latency lives |
| Re-state the diagram at each phase ("so far we have…") | Silent drawing for minutes |
| In remote interviews: use a **template** (Excalidraw/Miro) and keep fonts large; share intent before moving things | Fiddling with tooling while silent |

**Minimum viable diagram contents:** clients, edge (CDN/LB), API/gateway, 2–5 services, primary store(s), cache, queue/stream (if async), external dependencies. Under 12 boxes at first pass.

## 5. Driving vs following the interviewer

Interviewers fall on a spectrum from **silent observer** to **active co-designer**. Calibrate in the first 5 minutes.

| Interviewer style | What it looks like | What to do |
|---|---|---|
| **Silent / hands-off** | Nods, says "okay", few questions | **You drive.** Announce plan, ask for confirmation at checkpoints ("Shall I go deeper on fan-out or move on?"). Silence ≠ disapproval. |
| **Active / probing** | Interrupts, asks "why not X?" | **Follow.** Answer directly, then offer to return to your plan: "Happy to go there; after that I'll continue with the read path." |
| **Has a specific deep dive in mind** | Steers repeatedly to one area | **Pivot immediately** and give it your best depth — that's the rubric target. |
| **Adversarial / tests pushback** | "That won't scale." | Don't get defensive. Ask what constraint they see, quantify, adjust or defend with numbers. |
| **Over-eager helper** | Starts designing for you | Thank them, absorb the hint, then restate the design in your words — it keeps ownership. |

**Phrases for driving:** "Here's how I'd like to use our time: requirements, a quick estimate, then design and two deep dives." · "I'll cover the happy path first, then failures." · "Is this level of detail useful, or should I go lower/higher?"

**Phrases for following:** "Good point — that changes X. Let me adapt." · "Let me think out loud for a moment." · "I'll note that and come back to it."

**Seniority signal:** juniors *follow well*; seniors *drive well and follow gracefully*; staff+ *reframe the problem* ("the real question is ownership boundary / cost / migration, not the architecture").

## 6. How to handle "I don't know"

1. **Say so, briefly and calmly.** "I haven't used Spanner in production, so I'll reason from what I know about distributed transactions."
2. **Anchor on a neighbouring concept you know** (Raft, 2PC, MVCC, LSM) and **derive** the likely behaviour.
3. **State your assumption explicitly** and the risk if it's wrong: "I'm assuming commit latency is bounded by cross-region RTT; if it's lower, the design simplifies."
4. **Offer how you'd verify** ("I'd check the docs / run a load test / read the paper").
5. **Move on** — don't spiral.

Never: bluff with invented specifics, name-drop without understanding ("we'll just use Kafka"), or go silent. Bluffing gets caught by the *next* follow-up and poisons the earlier correct material.

| Weak | Strong |
|---|---|
| "Uh… I think Cassandra is ACID?" | "I don't remember Cassandra's exact guarantees; I know it's tunable-consistency with quorum reads/writes, so for this I'd use `QUORUM` and treat it as eventually consistent across DCs." |
| "That's not relevant." | "I haven't covered that; give me 30 seconds to reason through it." |

## 7. How to recover from mistakes

| Situation | Recovery script |
|---|---|
| **Wrong estimate** (e.g. off by 1000×) | "I think I dropped a factor — let me recheck the units. 100 M/day ÷ 86 400 is ~1.2 K, not 120 K. That actually simplifies the DB choice." |
| **Design flaw spotted by you** | "Wait — this breaks if two writers race. Let me fix it with …" (self-correction is a *green flag*) |
| **Design flaw spotted by interviewer** | "You're right. The root cause is X. Options: A or B; I'd choose A because …" — no defensiveness, no apology spiral. |
| **Chose wrong component** | "Given the ordering requirement I just realised Y is a better fit than X. Swapping it changes P and Q only." |
| **Lost in a deep dive** | "Let me zoom out. The goal here is …; the simplest thing that could work is …" |
| **Blanking completely** | "Let me take 30 seconds to organise my thoughts." *(Pausing is fine.)* Then fall back on the skeleton: "What are the requirements I haven't addressed yet?" |
| **Running out of time** | "I have ~5 minutes; I'll cover the top two risks and summarise." |

> 💡 Mid-course corrections are **positive signal** when quick and reasoned. The red flag is *not noticing*, or defending a broken design.

## 8. Variants of HLD prompts

| Variant | Adjustment |
|---|---|
| **Classic greenfield** ("Design Twitter") | Full 8-step framework above |
| **Component-level** ("Design a rate limiter / KV store / ID generator") | Skip product features; spend more on API semantics, algorithms, failure modes, correctness |
| **Estimation-heavy** | Lead with numbers, then pick tech to fit |
| **Data-intensive / analytics** | Emphasise ingestion, schema/partitioning, batch vs stream, exactly-once, late data |
| **ML / AI system** | Add: data & labels, features/embeddings, offline vs online, serving latency, evaluation, drift, cost, safety. See [ML section of the HLD bank](02-hld-question-bank.md#k-ml--ai-systems) |
| **Review/critique** ("Here's a design, find the flaws") | Walk the failure checklist (§3.8), then rank issues by blast radius |

## 9. The LLD / OOD framework

LLD rounds (also called machine-coding or OOD) are graded on **clean abstractions, extensibility, correctness, and ability to evolve the design**. See [How to answer an LLD interview](../LLD/01-foundations/01-how-to-answer-an-lld-interview.md) and the [LLD problem set](../LLD/06-lld-problems/README.md).

### 9.1 Time budget (45 / 60 min)

| Step | 45 min | 60 min | Output |
|---|---|---|---|
| 1. Clarify requirements & scope | 5 | 6 | Bullet list of use cases; out-of-scope list |
| 2. Identify actors & use cases | 3 | 4 | Actor → action list |
| 3. Core entities & relationships | 7 | 8 | Class sketch (nouns → classes, verbs → methods) |
| 4. Patterns & key decisions | 5 | 6 | "Strategy for pricing, State for lifecycle…" with *why* |
| 5. Code the core flow | 18 | 25 | Compiling-in-your-head classes + 1 end-to-end scenario |
| 6. Extensibility & concurrency | 5 | 7 | Respond to "what if we add X?"; locks/atomicity |
| 7. Test/walkthrough | 2 | 4 | Run 1–2 scenarios by hand |

### 9.2 Step-by-step

1. **Clarify:** "Single lot or multiple? Vehicle types? Payment? Concurrency needed? Persistence in scope?" State assumptions.
2. **Nouns → classes, verbs → methods.** Mark enums (status/type), value objects, entities, services.
3. **Relationships:** *has-a* (composition) vs *is-a* (inheritance); prefer composition. See [Class relationships](../LLD/01-foundations/03-class-relationships.md).
4. **Responsibilities:** one reason to change per class — [SOLID](../LLD/01-foundations/04-solid-principles.md).
5. **Patterns where they pay for themselves:** Strategy (swappable algorithms), State (lifecycle), Observer (notifications), Factory (creation), Decorator (add-ons), Command (undo). Avoid pattern-stuffing — use the [pattern selection cheatsheet](../LLD/04-behavioral-patterns/12-pattern-selection-cheatsheet.md).
6. **Write code top-down:** interfaces/enums → entities → the orchestrating service → `main` demo. Write **signatures first**, then bodies.
7. **Handle edge cases and errors explicitly** (invalid input, no capacity, double booking).
8. **Concurrency:** identify shared mutable state; choose lock granularity; discuss atomic check-then-act. See [Concurrency fundamentals](../LLD/05-concurrency/01-concurrency-fundamentals.md).
9. **Extend:** pick the interviewer's new requirement and show the *smallest diff* that supports it — that proves the design is open/closed.

**Phrases:** "I'll model `Vehicle` as an enum-typed value since behaviour doesn't differ." · "Fee calculation varies by policy → Strategy, so adding weekend pricing doesn't touch `ParkingLot`." · "Let me walk a scenario through the classes to validate."

**LLD anti-patterns:** designing the database instead of the objects; a God `Manager` class; inheritance trees for variation that should be composition; patterns with no motivating requirement; never writing a method body; no demo; ignoring thread-safety when the prompt says "multiple users".

## 10. The "design a feature in an existing system" framework

Prompts like *"Add 'scheduled posts' to our publishing platform"*, *"Add a recommendations carousel to the checkout page"*, *"We have a monolith; add multi-currency."* These test **engineering judgment under constraints**, not greenfield imagination.

| Step | What you do | Phrases |
|---|---|---|
| 1. **Understand the system as it is** | Ask for the current architecture, data stores, traffic, team ownership, deploy cadence | "Can you sketch today's architecture? What are the system's known pain points?" |
| 2. **Clarify the feature & success metric** | Users, scale, SLAs, how we'll know it worked (business + technical) | "What would success look like in 3 months?" |
| 3. **Find the integration points & constraints** | Which services/tables are touched; blast radius; backward compatibility; compliance | "What's the smallest set of existing components that must change?" |
| 4. **Propose the smallest viable design** | Reuse existing infra; avoid new tech unless justified; show 2 options | "Option A reuses our queue; B adds a scheduler service. I'd start with A." |
| 5. **Data & API changes, with migration** | Additive schema, expand-contract, backfills, dual-writes, versioned APIs | "We'd add the column nullable, backfill, then enforce." |
| 6. **Rollout plan** | Feature flag, shadow traffic, canary %, kill switch, A/B | "Dark-launch to 1% with a flag; compare p99 and error rate." |
| 7. **Failure modes & observability** | New SLOs, dashboards, alerts, runbook; load impact on shared components | "The new job could hammer the DB — I'd rate-limit and use a replica." |
| 8. **Trade-offs & future** | Tech debt incurred, what to refactor later, ownership | "This duplicates logic temporarily; we'd converge after v2." |

**What interviewers look for:** respect for existing constraints, **incremental delivery**, backward compatibility, operational thinking (flags, metrics, rollback), and cross-team/communication awareness (staff+). **Red flag:** "Let's rewrite it in microservices on Kubernetes."

## 11. Common pitfalls (cross-cutting)

- Jumping to Kafka/Redis/Cassandra **before** requirements and numbers.
- Treating the interviewer as an audience instead of a collaborator.
- **Buzzword dumping** without explaining *why here*.
- One-size-fits-all DB; no justification from access patterns.
- Ignoring **failure** and **consistency** entirely.
- **Over-engineering** for 10× scale not in the requirements.
- No numbers anywhere; or numbers never connected to decisions.
- Letting the interviewer ask every "what if X fails?" — **volunteer** failure analysis first.
- Not leaving a final summary.

## 12. One-page checklist (print this)

```
┌──────────────────────── HLD CHECKLIST (45 / 60 min) ───────────────────────┐
│ 0  RESTATE the problem; announce plan & timings                            │
│ 1  REQUIREMENTS (5-7m)  FR in/out • NFR with numbers • assumptions written │
│    users? scale? read:write? latency p99? availability vs consistency?     │
│ 2  ESTIMATE (3-5m)      QPS avg/peak • storage/yr • bandwidth • "so what?" │
│ 3  API (3-4m)           3-6 endpoints • idempotency • pagination • auth    │
│ 4  DATA MODEL (4-5m)    entities • access patterns • DB choice+why • keys  │
│ 5  HIGH-LEVEL (8-10m)   client→edge→services→stores; WRITE path, READ path │
│                         async paths only where justified; label arrows     │
│    ── checkpoint: complete design by minute 15-20 ──                       │
│ 6  DEEP DIVES (12-18m)  pick 2-3 hardest; options→pick→why→numbers→failure │
│ 7  BOTTLENECKS (5-6m)   SPOF • hot key • stampede • back-pressure • region │
│                         data growth • duplicates/poison • metrics/alerts   │
│                         "what breaks first at 10x?"                        │
│ 8  WRAP-UP (3m)         30-sec summary • 2-3 trade-offs • next steps       │
├────────────────────────────────────────────────────────────────────────────┤
│ ALWAYS: think aloud • state assumptions • say "I choose X over Y because"  │
│ IF STUCK: pause • restate goal • simplest thing that works • ask a question│
│ IF WRONG: acknowledge • root cause • fix • move on                         │
│ IF UNKNOWN: say so • reason from neighbour concept • assumption • move on  │
├──────────────────────── LLD CHECKLIST ─────────────────────────────────────┤
│ Clarify scope • actors/use-cases • nouns→classes, verbs→methods • enums    │
│ relationships (compose>inherit) • SOLID • patterns WITH motivation         │
│ code core flow top-down • edge cases • thread-safety • demo • extensions   │
├──────────────────── EXISTING-SYSTEM CHECKLIST ─────────────────────────────┤
│ understand today • success metric • smallest change • migration (expand-   │
│ contract) • flag/canary/rollback • new failure modes • observability       │
└────────────────────────────────────────────────────────────────────────────┘
```

## 13. Interview question bank (about the interview itself)

| # | Question | Level | Where it shows up | What a strong answer covers |
|---|---|---|---|---|
| 1 | "How would you approach a system design problem you've never seen?" | All | Opening/behavioral-ish | The skeleton above; reuse of known building blocks |
| 2 | "You have 10 minutes left; what do you do?" | Senior | Mid-interview | Prioritise top risks; summarise; name what's cut |
| 3 | "Why did you pick that database?" | All | Data model | Access patterns, consistency, scale, ops cost, alternatives |
| 4 | "What would you do differently with more time?" | Senior+ | Wrap-up | Security, cost, migration, testing, observability |
| 5 | "How would you validate this design in production?" | Senior+ | Wrap-up | Load tests, canaries, SLOs, chaos, shadow traffic |
| 6 | "What if requirements change to global?" | Senior | Follow-up | Multi-region data placement, conflict resolution, latency |
| 7 | "Which parts are you least sure about?" | Staff | Wrap-up | Honest risk register + experiments to de-risk |
| 8 | "How would you split this across 3 teams?" | Staff | Org-aware design | Service boundaries, contracts, ownership, Conway's law |

## 14. Worked answers

### Q: "You've been given 45 minutes for 'Design Instagram'. Walk me through how you'll spend them."

**Model answer:** "I'll spend ~5 minutes on scope: photo upload, follow, feed, likes; out of scope DMs/stories/ads. I'll assume 500 M DAU, 100:1 read:write, p99 feed < 300 ms, availability over consistency for the feed but durability for uploads. ~3 minutes of estimation: 500 M × 0.1 uploads ≈ 50 M uploads/day ≈ 600 QPS, ~2 MB each → 100 TB/day, so object storage + CDN is non-negotiable; feed reads ≈ 58 K QPS avg, ~150 K peak → cache-heavy. Then API (upload via pre-signed URL, `GET /feed`), data model (users, follows graph, posts metadata sharded by user, media in blob store), high-level design by minute ~18, then deep dives on **feed generation** (hybrid fan-out for celebrities) and **media pipeline** (resize/transcode, CDN), then failure modes (hot celebrity posts, CDN cache miss storms, region failover) and a 2-minute summary."
**Follow-ups:** *"Why pre-signed URLs?"* → offloads large uploads from app servers, scales independently, enforces auth/size limits. *"What if we skip the estimate?"* → you can't justify cache/CDN/sharding; interviewers read that as hand-waving.

### Q: "You realise at minute 30 that your fan-out-on-write design breaks for celebrities. What now?"

**Model answer:** "Say it out loud: 'I just noticed a flaw — a celebrity with 50 M followers makes a single post trigger 50 M timeline writes, which would blow past write capacity and delay delivery.' Then fix: switch to **hybrid** — push for normal users, pull-and-merge at read time for accounts above a follower threshold (e.g. 100 K), with the threshold tunable. I'd mention the cost: read path now merges two sources, slightly higher p99, so I'd cache the celebrity-post list aggressively." That's a self-correction plus trade-off — strictly better than never noticing.

### Q: "How do you decide when to stop adding components?"

**Model answer:** "Each component must trace to a requirement or a number — cache because 58 K read QPS > single-DB capacity; queue because upload processing is slow and bursty; shard only when storage/QPS exceeds one node. If I can't name the requirement it justifies, it doesn't go on the board. And I explicitly label 'future' additions rather than drawing them."

## 15. Interviewer's perspective

- **Probing:** Can you structure ambiguity? Can you size things? Do you make *reasoned* choices? Do you notice failure?
- 🟢 **Green flags:** states assumptions; numbers drive decisions; volunteers failure modes; self-corrects; checks in with interviewer; clear summary.
- 🔴 **Red flags:** no requirements; tech-first; silent for minutes; defensive; inability to go deep anywhere; never mentions trade-offs.
- **Typical follow-up chain:** *"Why that DB?" → "What if it falls over?" → "How do you scale writes 10×?" → "How do you keep replicas consistent?" → "What's your monitoring story?"* See the full catalogue in [Interviewer's perspective](07-interviewer-perspective.md).

## 16. Cheat sheet

1. **Skeleton:** Requirements → Estimation → API → Data → HLD → Deep dives → Bottlenecks → Trade-offs.
2. **Full design by minute 15–20**; depth afterwards.
3. **Every box must trace to a requirement or number.**
4. **Say "I choose X over Y because…"** at least once per component.
5. **Volunteer failure modes** before being asked.
6. **Don't bluff** — reason from neighbouring concepts.
7. **Self-correct loudly** — it's a green flag.
8. **LLD:** nouns→classes, verbs→methods, patterns with motivation, code the core, extend.
9. **Existing system:** smallest change + migration + flag/canary + observability.
10. **Close with a 30-second summary** and "what breaks first at 10×".

## 17. Further reading

- [System Design Primer — How to approach a system design interview question](https://github.com/donnemartin/system-design-primer#how-to-approach-a-system-design-interview-question) (4-step process).
- [ByteByteGo system-design-101](https://github.com/ByteByteGoHq/system-design-101) — visual primers for the building blocks.
- [AlgoMaster system-design-interview answering framework](https://algomaster.io/learn/system-design-interviews/answering-framework) and [awesome-system-design-resources](https://github.com/ashishps1/awesome-system-design-resources).
- [awesome-low-level-design](https://github.com/ashishps1/awesome-low-level-design) — LLD answering template and problem set.
- [checkcheckzz/system-design-interview](https://github.com/checkcheckzz/system-design-interview) — classic tips and reading list.
- *Designing Data-Intensive Applications* — Martin Kleppmann (the best single book for depth).
- Next in this module: [HLD question bank](02-hld-question-bank.md) · [Numbers cheatsheet](05-numbers-and-formulas-cheatsheet.md) · [Mock scripts](08-mock-interview-scripts.md).
