# The Interviewer's Perspective — How Design Interviews Are Evaluated

> **Level:** All levels · **Read time:** ~35 min · **Use it for:** reverse-engineering the rubric so your 45 minutes produce the *right evidence*
> **Prerequisites:** [Interview framework](01-interview-framework.md) · **Companions:** [Trade-offs](06-tradeoffs-cheatsheet.md), [Mock scripts](08-mock-interview-scripts.md), [Company-wise list](04-company-wise-question-list.md)

> **Note on sources & accuracy:** Company rubrics are internal and differ; what follows is a **synthesis of commonly described, publicly discussed practices** (structured feedback forms, level calibration, signal-based evaluation) as discussed in public interviewing guides and by engineers who have served as interviewers — not any company's confidential rubric. Level names/mappings are approximate (see §4).

## 1. TL;DR

- Interviewers are typically trained to be **evidence-based**: they write down *what you said and did*, map it to a handful of **signals** (problem navigation, solution design, technical depth, communication, trade-offs), then recommend a **level-appropriate hire / no-hire**.
- They are *not* checking whether you reproduced a reference architecture. They are checking **how you think under ambiguity, whether your decisions are justified, and whether you can go deep**.
- **Level matters:** the same answer can be "strong hire" for L4 and "no hire" for L6. Seniority = **more ambiguity handled, more depth, more proactive risk-finding, broader trade-off awareness**.
- You control the evidence: **state assumptions, drive the structure, volunteer failure modes, quantify, and make trade-offs explicit.**
- Follow-ups are **chained probes** designed to find the edge of your knowledge. Reaching an edge is normal; *how you behave at the edge* is the signal.
- Treat the interviewer as **a collaborator and a source of requirements** — an ally who has seen the problem before and wants you to succeed.

## 2. Why this matters in interviews

Knowing the rubric changes behaviour: instead of "tell them everything I know", you aim to **produce evidence for every signal** within the time box. Candidates routinely fail not for technical weakness but for *invisible* strengths (they thought of caching but never said so) or *avoidable* gaps (never clarified requirements, never discussed failure).

## 3. How interviewers are generally trained to evaluate

Common elements across large tech companies (details vary):

1. **Structured question, flexible depth.** A prepared prompt with a menu of expected topics and follow-up probes; the interviewer adapts depth to the candidate's level.
2. **Take notes of concrete evidence** (quotes, decisions, mistakes), not impressions. Training warns against *halo/horns effects*, *similarity bias* ("thinks like me"), *anchoring on first impressions*, and *recency bias*.
3. **Rate each signal independently** on a scale (often 4–5 points: strong no-hire → strong hire), then give an overall recommendation **for the target level**.
4. **Write feedback before discussing with others** (avoids groupthink), then a **hiring-committee/debrief** compares evidence across rounds.
5. **Calibration:** interviewers compare against past candidates ("what would a typical L5 do here?") — which is why specific *behaviours* matter more than polish.
6. **Hindsight discipline:** judge what the candidate demonstrated, not what they could have done.

> 💡 What this means for you: a hiring committee reads **written evidence**, often a few paragraphs. Make it easy to write: *"Candidate clarified requirements, sized storage, chose X over Y because …, proactively identified hot-key issue, handled follow-ups on …"*.

## 4. Level expectations (approximate)

Names vary by company; mapping is **indicative** (see e.g. [levels.fyi](https://www.levels.fyi/) for public comparisons). "SDE" naming follows Amazon-style titles; "L#" follows Google-style.

| Generic level | Typical titles | System-design expectation (as commonly described) |
|---|---|---|
| **L3 / SDE-1 / new grad** | Software Engineer I | Often *no* HLD or a light one. Can explain client–server, REST API, a relational schema, basic caching idea. Needs guidance. Strong code/LLD ability matters more. |
| **L4 / SDE-2** | Software Engineer II | Produces a **working end-to-end design** for a well-scoped problem with some guidance; sensible DB choice, caching, queue, basic scaling; rough estimation; handles main follow-ups. |
| **L5 / Senior / SDE-3** | Senior SWE | **Drives independently**: requirements → estimation → design → 2+ deep dives; explicit trade-offs; failure modes & operational concerns; handles ambiguity; designs for 10× growth. |
| **L6 / Staff** | Staff Engineer | Handles **vague, cross-cutting problems**; reframes requirements; evaluates multiple architectures with business/cost/org constraints; **deep expertise** in at least one subsystem; plans migration, rollout, ownership, and risk; mentors via the way they structure the discussion. |
| **L7 / Principal / Senior Staff** | Principal Engineer | Defines **strategy & platform**: multi-year evolution, build-vs-buy, cross-org consequences, reliability/security/compliance/cost at portfolio level; anticipates problems interviewer didn't mention; brings *real-world scars* — "I've seen this fail because…". |

### 4.1 What "better" looks like by level (same question, e.g. *Design a notification system*)

| Aspect | L4 | L5 | L6+ |
|---|---|---|---|
| Scope | Takes given scope | Clarifies and prioritises scope | Challenges scope, defines tenancy/SLAs/product boundaries |
| Estimation | Rough QPS | QPS + storage + peaks, drives decisions | Cost model, capacity plan, growth curve |
| Design | Queue + workers + providers | + preferences, templating, dedupe, retry/DLQ, rate limits per channel/user | + multi-tenancy isolation, provider failover economics, compliance (opt-out, quiet hours, GDPR), org/API strategy |
| Depth | One component moderately | 2–3 components deeply | Any component to first principles; knows failure history of similar systems |
| Trade-offs | Names a few | Compares options with numbers | Frames decision criteria, reversibility, migration, org impact |
| Ops | Mentions monitoring | SLOs, alarms, runbooks | Incident patterns, chaos/DR, cost governance, on-call load |

## 5. The five signals (and how they're scored)

| Signal | What the interviewer asks themselves | Evidence they listen for |
|---|---|---|
| **1. Problem navigation** (scoping & structure) | Did they turn ambiguity into a bounded problem and keep control of time? | Clarifying questions; written FR/NFR; assumptions; priorities; announced plan; time checks |
| **2. Solution design** | Is the architecture sound, complete and fit for the stated requirements? | End-to-end flows; sensible components; data model & access patterns; APIs; consistency/availability choices |
| **3. Technical depth & breadth** | Do they really understand the components they use? | Explains *how* things work (replication, indexing, queues); handles probing follow-ups; accurate numbers |
| **4. Trade-offs & judgment** | Do they weigh options against requirements and own consequences? | "A over B because…"; cost of decisions; alternatives; failure modes; evolution |
| **5. Communication & collaboration** | Could I work with this person? | Think-aloud; clear diagrams; checks in; receives feedback gracefully; concise; adapts to hints |

> Some companies also score **estimation/quantitative reasoning**, **operational readiness**, or **domain/ML knowledge** separately; many fold them into the above.

### 5.1 Scoring rubric (illustrative 4-point scale per signal)

| Score | Meaning | Problem navigation | Solution design | Depth | Trade-offs | Communication |
|---|---|---|---|---|---|---|
| **4 – Strong** | Exceeds level bar | Led throughout; crisp scope; excellent time use | Elegant, complete, anticipates needs | Deep, accurate, first-principles | Rich, quantified; proactive alternatives | Exceptional clarity; collaborative |
| **3 – Solid** | Meets bar | Clarified, structured, minor time slips | Sound & complete with small gaps | Good on main components | Compared key options | Clear; handled feedback well |
| **2 – Weak** | Below bar | Needed prompting to scope; drifted | Gaps/inconsistencies; missed key requirement | Surface-level or buzzwords | One-sided; unjustified choices | Hard to follow; defensive/silent |
| **1 – Poor** | Far below bar | Jumped to solution; no structure | Unworkable or incomplete | Incorrect fundamentals | None | Unclear; unresponsive |

### 5.2 Overall recommendation (illustrative)

| Pattern of signal scores | Typical recommendation |
|---|---|
| Mostly 3–4, no 1s, strong on level-defining signal (depth at L5+, ambiguity at L6+) | **Hire / Strong hire** |
| Mix of 3s and 2s, one major gap in a core signal | **Lean no-hire / borderline** — depends on other rounds |
| Any 1, or multiple 2s incl. solution design/depth | **No hire** |
| One shining 4 but a 1–2 in communication/collaboration | Often **no hire** (collaboration risk) |
| All 3s but missing *level-defining* behaviour (e.g., L6 who only follows) | **Hire at lower level** or no-hire |

## 6. Green-flag and red-flag catalogue

### 6.1 Green flags 🟢 (grouped by signal)

**Problem navigation**
1. Restates the problem in own words and confirms.
2. Asks scale/NFR questions *before* designing.
3. Writes assumptions and requirements visibly.
4. Explicitly scopes out features ("I'll park analytics").
5. Announces a plan with timings and sticks to it.
6. Checks in at transitions ("Shall I go deeper on X or move to Y?").
7. Recovers cleanly when redirected.

**Solution design**
8. Designs write and read paths separately and traces an example request.
9. Chooses data stores from access patterns.
10. Defines APIs with idempotency/pagination/auth.
11. Considers consistency requirements per data type.
12. Addresses the *hard part specific to this problem* early.
13. Keeps the first design simple, then evolves it.

**Depth**
14. Explains internals when asked (replication, compaction, rebalancing).
15. Uses correct terminology and numbers.
16. Connects concepts (e.g., idempotency ↔ retries ↔ at-least-once).
17. Knows failure modes of chosen tech.
18. Can go deep in at least one area without prompting.

**Trade-offs**
19. "I choose A over B because [requirement/number]."
20. States the cost of the decision and mitigation.
21. Volunteers failure modes (SPOF, hot key, region failure).
22. Mentions operational concerns (metrics, alarms, deploys).
23. Identifies the switching condition ("if X, I'd change to Y").
24. Separates must-haves from nice-to-haves.

**Communication**
25. Thinks aloud; narrates the diagram.
26. Concise answers; no rambling.
27. Treats hints as gifts and incorporates them.
28. Admits uncertainty and reasons from first principles.
29. Corrects own mistakes quickly.
30. Summarises at the end.

### 6.2 Red flags 🔴

**Problem navigation**
1. Starts drawing/naming tech immediately.
2. Never asks about scale or requirements.
3. Boiling the ocean — no scoping.
4. Loses track of time; no deep dive reached.
5. Cannot recover when redirected.

**Solution design**
6. Components without justification ("I'll add Kafka").
7. One "Database" box; no data model.
8. Ignores read vs write asymmetry.
9. Design doesn't satisfy a stated requirement.
10. Over-engineering (multi-region/microservices for 100 QPS).

**Depth**
11. Buzzword salad; can't explain how X works.
12. Confident but wrong about fundamentals (e.g., "Cassandra is ACID").
13. Shallow everywhere; no area of depth.
14. Magical thinking ("the queue guarantees exactly-once").
15. Memorised architecture that doesn't adapt to follow-ups.

**Trade-offs**
16. No alternatives considered.
17. Dogmatic statements ("NoSQL is always faster").
18. Ignores failure and consistency entirely.
19. Never quantifies.
20. Hand-waves about cost/ops.

**Communication**
21. Long silences while drawing.
22. Defensive when challenged.
23. Ignores or fights interviewer hints.
24. Talks at the interviewer; no check-ins.
25. Disorganised board; unlabeled arrows.
26. Bluffing instead of "I don't know, but here's how I'd reason".

## 7. Common candidate failure modes (and fixes)

| # | Failure mode | Why it hurts | Fix |
|---|---|---|---|
| 1 | **Tech-first thinking** ("let's use Cassandra and Kafka") | Hides reasoning; misfit risks | Requirements → numbers → access patterns → tech |
| 2 | **Skipping requirements** | Solves the wrong problem | Spend 5–7 min; write FR/NFR; confirm |
| 3 | **Estimation theatre** | Time wasted; no decisions | Round aggressively; end with "so what" |
| 4 | **Breadth without depth** | No evidence of expertise | Pick 2–3 deep dives early; go to internals |
| 5 | **Depth without breadth** | Never completes the design | Time-box; full end-to-end by minute 15–20 |
| 6 | **No failure analysis** | Misses reliability signal | Run the bottleneck checklist unprompted |
| 7 | **Pattern-matching a memorised answer** | Fails on twist | Re-derive from requirements; ask "what's different here?" |
| 8 | **Over-engineering** | Signals poor judgment | Start simple; add complexity only if a number demands |
| 9 | **Under-engineering** | Ignores scale clues | Check design against stated QPS/data |
| 10 | **Passive** (waits to be led) | Weak ownership signal at senior+ | Announce plan; drive; ask for steer |
| 11 | **Ignoring hints** | Poor collaboration signal | Acknowledge, incorporate, thank |
| 12 | **Defensiveness** | Culture/collaboration risk | "Good point — here's how that changes things" |
| 13 | **Bluffing** | Destroys trust | "I haven't used that; I'd reason from…" |
| 14 | **Unclear diagrams** | Hard to follow; hard to write up | Labeled boxes, numbered flows, consistent shapes |
| 15 | **Running out of time** | No trade-off/failure coverage | Checkpoints; cut scope explicitly |
| 16 | **Not summarising** | Evidence scattered | 30-second recap with trade-offs and next steps |

## 8. The 50 probing follow-up questions interviewers use

Grouped by theme; each is a typical probe (paraphrased from common practice). The right column is the **hook** a strong answer should contain. Links go to the relevant study material.

### 8.1 Failure & reliability (1–10)

| # | Probe | What it tests | Strong-answer hook |
|---|---|---|---|
| 1 | "What happens if this node dies?" | Failure handling | Detection (heartbeat), replication/failover, client retries, data durability, RTO/RPO — [availability](../HLD/02-cap-consistency-availability/04-availability-patterns.md) |
| 2 | "What if the database primary fails mid-write?" | Durability & consistency | Sync/semi-sync replica promotion, uncommitted writes, idempotent retries |
| 3 | "What if the message is delivered twice?" | Idempotency | Idempotency keys, dedupe table, at-least-once — [idempotent ops](../HLD/07-asynchronism/04-idempotent-operations.md) |
| 4 | "What if a whole region goes down?" | DR/multi-region | Active-passive vs active-active, DNS/GLB failover, data replication lag, runbook — [HA patterns](../HLD/11-reliability-resiliency-security/01-high-availability-patterns.md) |
| 5 | "What if a downstream service is slow, not down?" | Resilience | Timeouts, circuit breaker, bulkhead, load shedding, retries with jitter — [resiliency](../HLD/11-reliability-resiliency-security/02-resiliency-patterns.md) |
| 6 | "How do you prevent a retry storm?" | Overload behaviour | Retry budgets, exponential backoff + jitter, server-side throttling, circuit breaking |
| 7 | "What's your single point of failure?" | Architecture review | Identify LB/DB/queue/coordinator; redundancy; static stability |
| 8 | "How do you handle poison messages?" | Async robustness | Retry limit, DLQ, alerting, replay tooling |
| 9 | "How do you deploy this safely?" | Operations | Canary/blue-green, feature flags, automatic rollback, schema expand-contract — [CI/CD](../HLD/13-case-studies/37-code-deployment-cicd.md) |
| 10 | "How would you know it's broken at 3 a.m.?" | Observability | SLIs/SLOs, golden signals, burn-rate alerts, tracing — [monitoring](../HLD/09-monitoring/03-instrumentation-visualization-alerts.md) |

### 8.2 Scale & performance (11–20)

| # | Probe | What it tests | Strong-answer hook |
|---|---|---|---|
| 11 | "How do you handle hot keys?" | Skew | Key splitting/salting, local caches, replication of hot keys, request coalescing — [caching](../HLD/06-caching/03-eviction-and-invalidation.md) |
| 12 | "What if traffic 10×?" | Scaling plan | Identify first bottleneck (usually DB), caching, sharding, async, autoscale; numbers |
| 13 | "How do you shard this?" | Partitioning | Shard key from access pattern, hash vs range, hot-shard risk, resharding plan — [sharding](../HLD/05-databases/04-sharding-and-partitioning.md) |
| 14 | "How would you add a shard without downtime?" | Rebalancing | Logical shards, consistent hashing, dual-write/backfill, cutover, verification |
| 15 | "What's your p99 latency budget, and where does it go?" | Performance reasoning | Hop-by-hop budget, tail amplification, parallel calls, caches |
| 16 | "How do you handle a thundering herd on cache expiry?" | Cache stampede | Request coalescing, jittered TTLs, soft-TTL/stale-while-revalidate, locks |
| 17 | "What's the bottleneck at 100 K QPS?" | Quantitative reasoning | Per-node capacity ballparks — [numbers](05-numbers-and-formulas-cheatsheet.md) |
| 18 | "How do you reduce read load on the database?" | Read scaling | Replicas, cache layers, denormalised read models, CDN |
| 19 | "How do you handle a viral/celebrity entity?" | Skew & fan-out | Hybrid fan-out, per-entity caches, rate limits |
| 20 | "What if data grows 100×?" | Growth | Tiered storage, TTL/retention, archival, partitioning by time |

### 8.3 Data & consistency (21–30)

| # | Probe | What it tests | Strong-answer hook |
|---|---|---|---|
| 21 | "Why this database?" | Data modelling | Access patterns, consistency, scale, operational maturity, alternatives |
| 22 | "How do you keep the cache consistent with the DB?" | Invalidation | Cache-aside + delete on write, TTL, versioning, CDC-driven invalidation |
| 23 | "What if two users book the last seat at once?" | Concurrency control | Atomic conditional update, optimistic version, holds with TTL, single-writer partition |
| 24 | "What isolation level do you need?" | Transactions | Anomalies (lost update, write skew), serialisable vs snapshot, locks — [transactions](../HLD/05-databases/07-transactions-and-isolation.md) |
| 25 | "How do you do a transaction across two services?" | Distributed txns | Avoid 2PC; saga + outbox + compensation — [saga/2PC](../HLD/12-distributed-systems-advanced/02-distributed-transactions-saga-2pc.md) |
| 26 | "What consistency do users see after writing?" | Consistency model | Read-your-writes, monotonic reads, replication lag mitigation |
| 27 | "How do replicas stay in sync, and what if one lags?" | Replication | Log shipping, lag monitoring, read routing, failover safety — [replication](../HLD/05-databases/03-replication.md) |
| 28 | "How do you guarantee ordering?" | Messaging | Per-key partition ordering, sequence numbers, single writer, limits across partitions |
| 29 | "How do you do schema migration without downtime?" | Evolution | Expand/contract, backfill, dual-write, feature flags, compatibility |
| 30 | "How would you handle GDPR deletion?" | Compliance | Data inventory, deletion propagation to caches/indexes/backups/logs, tombstones, audit |

### 8.4 API, security & operations (31–40)

| # | Probe | What it tests | Strong-answer hook |
|---|---|---|---|
| 31 | "How do you make this API idempotent?" | API design | Idempotency-Key header, request fingerprint, stored response, TTL |
| 32 | "How do you paginate this list?" | API scalability | Cursor/keyset vs offset, stable ordering, consistency under writes |
| 33 | "How do you rate-limit abusive clients?" | Protection | Algorithm, key (user/IP/API key), distributed counters, headers, fail-open vs closed — [rate limiter](../HLD/13-case-studies/03-rate-limiter.md) |
| 34 | "How do you authenticate and authorise?" | Security | OAuth2/OIDC, JWT lifetimes, scopes/RBAC, service-to-service mTLS — [security](../HLD/11-reliability-resiliency-security/03-security-patterns.md) |
| 35 | "How do you protect sensitive data?" | Security/privacy | Encryption in transit/at rest, key management, tokenisation, least privilege, audit |
| 36 | "How do you version the API?" | Evolution | URL/header/date versions, additive changes, deprecation policy |
| 37 | "How would you test this?" | Quality | Unit/integration/contract tests, load tests, chaos, canary analysis, shadow traffic |
| 38 | "How do you debug a latency regression?" | Operations | Metrics → traces → profiling; recent deploys; dependency analysis |
| 39 | "What would the on-call experience be like?" | Operability | Alert quality, runbooks, automation, blast radius |
| 40 | "How much will this cost?" | Cost awareness | Dominant cost drivers (egress, storage, compute), optimisation levers |

### 8.5 Design evolution & judgment (41–50)

| # | Probe | What it tests | Strong-answer hook |
|---|---|---|---|
| 41 | "Why not [simpler alternative]?" | Judgment | When the simpler option suffices and the number that flips it |
| 42 | "Why not [fancier alternative]?" | Over-engineering check | Cost/complexity vs benefit now; revisit condition |
| 43 | "What would you do with 2× the time?" | Prioritisation | Highest-risk gaps: security, DR, testing, cost |
| 44 | "What would you cut if you had 1 week to ship?" | Pragmatism | MVP slice; managed services; defer scale features |
| 45 | "How would this change for a global user base?" | Evolution | Multi-region data, latency, residency, conflict resolution |
| 46 | "How would you migrate from the old system?" | Migration | Strangler fig, dual-run, shadow reads, backfill, cutover & rollback |
| 47 | "What are the biggest risks in your design?" | Self-critique | Honest risk register + de-risking experiments |
| 48 | "What if requirements change to X?" | Adaptability | Which parts change; how decoupled is the design |
| 49 | "How would you split the work across 3 teams?" | Org/Conway | Service boundaries, interfaces, ownership, sequencing |
| 50 | "Have you seen this fail? What happened?" | Real-world experience (L6+) | Concrete incident story with root cause and learning |

### 8.6 How follow-ups chain

Interviewers rarely ask isolated questions; they **chain** probes along a theme until they find your limit:

```mermaid
flowchart LR
    A["Your design choice<br/>(e.g. Redis cache)"] --> B["Why this?<br/>alternatives?"]
    B --> C["What if it fails?"]
    C --> D["What if load 10x /<br/>hot key?"]
    D --> E["Consistency with<br/>source of truth?"]
    E --> F["How do you operate /<br/>monitor / deploy it?"]
    F --> G["Cost / migration /<br/>evolution"]
```

**Example chain — cache:** "Why Redis?" → "What if it crashes?" (cold cache stampede on DB) → "How do you prevent that?" (warm-up, rate limit to DB, replicas, request coalescing) → "How do you keep it in sync?" (invalidation, TTL, versioning) → "What eviction policy?" (LRU/LFU reasoning) → "What's the memory needed?" (80/20 sizing) → "How do you shard it?" (consistent hashing; hot-key handling).

**Example chain — payments:** "A payment API call times out — what do you do?" → "What if the PSP charged but you didn't record it?" (unknown outcome → query status/webhook, reconcile) → "How do you stop double charges?" (idempotency keys at every hop) → "How do you reconcile with the bank?" (settlement files, matching, breaks queue) → "What if the ledger and PSP disagree?" (immutable ledger, adjusting entries) → "How do you test this?" (fault injection).

**Example chain — feed:** "How do you build the timeline?" → "What about a user with 50 M followers?" → "Why not just pull for everyone?" → "How do you rank?" → "How do you keep it fresh yet cheap?" → "What if the timeline cache loses a node?"

**How to behave in a chain:** (1) answer directly in ≤ 60 s; (2) explicitly state the trade-off; (3) when you reach the edge of your knowledge, *say so* and reason from principles; (4) keep the thread in the larger design ("this affects the write path I drew earlier").

## 9. How to turn the interviewer into an ally

| Technique | How | Example phrase |
|---|---|---|
| **Co-create requirements** | Treat them as the product owner; ask, then confirm | "Let me confirm my understanding of the scope…" |
| **Surface assumptions** | Explicit and revisable | "I'm assuming ~100 M DAU; tell me if that's off." |
| **Invite steering** | Prevent deep-diving the wrong area | "I see two risky areas — A and B. Which should we go deeper on?" |
| **Treat hints as gifts** | Thank and incorporate | "That's a great point; it changes my cache design — let me adjust." |
| **Think aloud** | Lets them give partial credit and nudges | "I'm weighing X vs Y; leaning X because…" |
| **Show you value critique** | Defuses adversarial dynamics | "What would you worry about in this design?" |
| **Checkpoint summaries** | Aligns and shows structure | "So far we have… next I'll do…" |
| **Be honest at the edge** | Builds trust | "I haven't operated this; here's how I'd reason and verify." |
| **Respect time** | Interviewer needs time for all signals | "I'm at 30 minutes; I'll wrap up the deep dive in 3 minutes, then discuss failures." |
| **End strong** | Leaves a clear last impression | 30-second summary + risks + next steps |

**When the interviewer disagrees:** don't capitulate or argue. *Ask their concern, quantify, and either adapt or defend with data.* "Interesting — you're worried about write amplification at celebrity scale. With 10⁷ followers, that's 10⁷ writes per post; that's why I proposed hybrid. If you'd prefer pure pull, the read-path cost is X. Which constraint matters more?"

**When you get a hint you don't understand:** ask a clarifying question; silence is worse than "Could you say more about the concern?"

## 10. Common pitfalls (from the interviewer's seat)

- **Candidates mistake interviewer silence for approval or disapproval** — it is neither; it's note-taking.
- **Candidates optimise for completeness over depth** — a design with 25 boxes and no depth reads as shallow.
- **Candidates ignore the level** — a staff candidate drawing only the happy path signals mid-level.
- **Reusing a prepared answer verbatim** when the prompt has a twist (different NFRs) — interviewers deliberately add twists to detect this.

## 11. Interview question bank (about being evaluated)

| # | Question | Level | Where it shows up | What a strong answer covers |
|---|---|---|---|---|
| 1 | "What would make this design fail?" | Senior | Closing | Honest risks, ranked by impact/likelihood, mitigation |
| 2 | "If you disagree with a teammate's design, what do you do?" | All (behavioural-ish) | Collaboration signal | Data-driven discussion, options, decision framework, disagree-and-commit |
| 3 | "How would you review this design?" | Senior–Staff | Design-review variant | Requirements check, failure checklist, trade-off critique, ranking issues |
| 4 | "How do you decide when to stop designing?" | Staff | Judgment | Risk-based: reversible vs irreversible decisions, prototype/measure |
| 5 | "How do you explain this to a non-technical stakeholder?" | Staff+ | Communication | Business outcomes, risks, cost, timeline, without jargon |

## 12. Worked answers

### Q: "The interviewer says: 'What happens if this node dies?' — walk me through a strong answer."

**Model answer:** "Let me assume it's a cache node. **Detection:** the cluster/clients notice via health checks or failed connections within a few seconds. **Impact:** with consistent hashing only ~1/N of keys remap; those keys miss and hit the DB. **Risk:** a miss storm — I'd protect the DB with request coalescing, a per-key lock/single-flight, and rate-limiting to the DB. **Recovery:** replicas (if we have them) are promoted; otherwise the new node warms organically — optionally pre-warm hot keys from a snapshot. **Data safety:** it's a cache, so no durable data is lost; if this were the primary DB, I'd rely on synchronous/semi-sync replicas and fail over with fencing to avoid split-brain, accepting a short write unavailability. **Verification:** we'd alert on cache-miss ratio and DB QPS, and run game-days to prove it." **Follow-up:** *"What if two nodes die?"* → with replication factor 2 some shards lose all copies → misses for those; capacity headroom on DB matters; this is why DB must be sized to tolerate the cache's loss for a short window, or we need graceful degradation (serve stale, shed load).

### Q: "How do you handle hot keys?"

**Model answer:** "First **detect**: per-key QPS metrics/sampling, top-K sketches. Then by layer: (1) **local in-process cache** with short TTL on app servers absorbs repeated reads; (2) **replicate** the hot key across several cache shards and randomise reads; (3) for hot *writes* (counters), **split the key** (`counter#0..k`) and aggregate asynchronously; (4) **coalesce** concurrent misses (single-flight); (5) for CDN-served objects, tiered caches/origin shield. Trade-off: slight staleness and extra memory; mitigate with short TTLs/versioned keys. If a single DB row is hot (inventory), serialise by partition ownership or use a counter service with reservations." **Follow-up:** *"How do you know a key is hot before it hurts?"* → heavy-hitter detection (Count-Min Sketch/top-K), alerts on per-shard skew.

### Q: "You've finished the design with 12 minutes left. What do you do?"

**Model answer:** Offer the interviewer a choice, but have a default: "I'd like to spend 6 minutes on failure modes and bottlenecks — hot keys, regional failure, back-pressure — then 3 minutes on the trade-offs I made, and leave 3 for your questions. Does that work?" This shows control of time and ensures the interviewer gets evidence on the signals (trade-offs, reliability) that candidates most often skip.

## 13. Interviewer's perspective (meta)

- **Probing:** are the *level-defining behaviours* present? (L4: working design; L5: independent + depth; L6: ambiguity + breadth + strategy; L7: org/strategy + real-world wisdom).
- 🟢 **Green flags:** see §6.1 — especially *proactive* failure analysis, explicit trade-offs, handling hints well.
- 🔴 **Red flags:** see §6.2 — especially buzzwords without understanding and defensiveness.
- **Typical follow-up chain:** see §8.6.

## 14. Cheat sheet

1. They score **evidence**, not vibes: make your reasoning *audible and visible*.
2. **Five signals:** navigation, design, depth, trade-offs, communication.
3. **Level = ambiguity × depth × proactivity × breadth.**
4. **Volunteer** failures, numbers and trade-offs before you're asked.
5. **Edge of knowledge:** say so, reason from principles, move on.
6. **Hints are gifts;** disagreements are data — quantify and adapt.
7. **Time-box:** full design by minute 15–20; deep dives; wrap-up with summary.
8. **Don't recite** — adapt to twists.
9. **Ask for steer** at transitions.
10. **Close strong:** summary + risks + next steps.

## 15. Further reading

- [Hello Interview — system design delivery framework and level expectations](https://www.hellointerview.com/) · [ByteByteGo](https://bytebytego.com/) · [AlgoMaster: answering framework](https://algomaster.io/learn/system-design-interviews/answering-framework).
- [Levels.fyi](https://www.levels.fyi/) for approximate level mapping across companies.
- [Google's *re:Work* guide on structured interviewing](https://rework.withgoogle.com/guides/hiring-use-structured-interviewing/steps/introduction/) — public description of structured interview rationale.
- *Designing Data-Intensive Applications* — where most probe topics (replication, partitioning, transactions) are explained rigorously.
- This module: [Framework](01-interview-framework.md) · [Mock scripts](08-mock-interview-scripts.md) · [Trade-offs](06-tradeoffs-cheatsheet.md) · [Numbers](05-numbers-and-formulas-cheatsheet.md).
