# How to Approach a System Design Problem

> **Roadmap node(s):** How to approach System Design? · **Level:** Beginner → Intermediate · **Read time:** ~25 min
> **Prerequisites:** [What is System Design?](01-what-is-system-design.md) · Useful alongside: [Back-of-envelope estimation](05-back-of-envelope-estimation.md)

## 1. TL;DR
- Use a **repeatable framework**: *Clarify → Requirements → Estimate → API → Data model → High-level design → Deep dives → Bottlenecks/failures → Wrap-up.*
- **Time-box** a 45-minute round (plan in §4.2). The classic failure is spending 25 minutes on one component and never drawing the full picture.
- **Drive the conversation.** You are the lead engineer; the interviewer is a stakeholder who also drops hints. Pause, check in, and follow hints.
- **Start simple, then evolve**: a working end-to-end design first, then scale it where the numbers say it will break.
- **Say trade-offs out loud**: "I choose X over Y because of requirement Z; the cost is W."
- Always close with **failure modes, monitoring and what you would do next** — it is cheap and signals seniority.

## 2. Why this matters in interviews
A design question is deliberately underspecified ("Design Twitter"). Two candidates with identical knowledge can score very differently because one has a *process* and the other freestyles. Interviewers' rubrics (as widely described in prep guides such as Hello Interview, ByteByteGo and Grokking) usually grade: **problem navigation, requirements gathering, high-level design, depth, trade-offs, communication**. A framework protects you from nerves, makes your thinking visible, and leaves room for the interviewer to steer toward the area they care about.

This is the single most reusable file in the HLD section: every [case study](../13-case-studies/README.md) follows the same skeleton (see the case-study template in the style of those files). The expanded interview version lives in [interview-prep/01-interview-framework.md](../../interview-prep/01-interview-framework.md).

## 3. Core concepts (from first principles)

### 3.1 Why a framework works
System design is a **search problem** over an enormous space of possible architectures. Requirements and numbers *prune* that space; each building block is a move that fixes one class of problem. A framework simply fixes the order of pruning so you never design before you know what you are designing *for*.

> **Analogy — a doctor's visit.** History (clarify) → symptoms (requirements) → measurements (estimates) → diagnosis (high-level design) → treatment details (deep dives) → risks and follow-up (failures, monitoring). A doctor who prescribes before the history is dangerous; so is an engineer who draws Kafka before knowing the QPS.

### 3.2 Two kinds of requirements
| Type | Questions | Example (chat app) |
|---|---|---|
| **Functional** | What must users be able to do? | 1:1 chat, group chat, delivery receipts, media |
| **Non-functional** | How well, how much, how reliably? | 500M DAU, p99 delivery < 500 ms, no message loss, 99.99% available |
| **Out of scope** | What will we *explicitly not* do? | Voice calls, end-to-end encryption design, ads |

Scoping *out* is as important as scoping *in*: it buys you the time to go deep.

### 3.3 Breadth first, then depth
Interviewers want to see (a) a complete system that works end-to-end, and (b) depth in the few hardest parts. Spending time on depth *before* breadth leaves a half-design; spending only on breadth looks shallow. The standard rhythm: **~15 min breadth → ~20 min depth → ~10 min scaling/failure/wrap-up**.

## 4. How it works

### 4.1 The framework (step by step)

```mermaid
flowchart TD
    S1["1. Clarify the problem & scope"] --> S2["2. Functional + non-functional requirements"]
    S2 --> S3["3. Back-of-envelope estimation"]
    S3 --> S4["4. API design"]
    S4 --> S5["5. Data model + storage choice"]
    S5 --> S6["6. High-level architecture"]
    S6 --> S7["7. Deep dives on 2-3 hard parts"]
    S7 --> S8["8. Scale, bottlenecks, failure modes"]
    S8 --> S9["9. Trade-offs, monitoring, wrap-up"]
    S7 -. "interviewer hint" .-> S6
    S8 -. "new requirement" .-> S2
```

**Step 1 — Clarify & scope (≈ 3–5 min).** Ask grouped questions:
- *Users & scale:* who uses it, DAU/MAU, growth, geographic spread?
- *Features:* the 3–5 core use cases; what is out of scope?
- *Read/write pattern:* read-heavy? write-heavy? bursty?
- *Constraints:* latency expectations, platforms, regulatory, budget, existing stack.
- *Data:* sizes, retention, media?
State your assumptions aloud and write them on the board.

**Step 2 — Requirements (≈ 2–3 min).** List FRs (top 3–5) and NFRs: scale, latency, availability, **consistency needs per feature**, durability. Explicitly choose a side of CAP where it matters ("timeline: eventual is fine; payments: strong").

**Step 3 — Estimation (≈ 3–5 min).** QPS (average and peak), storage per year, bandwidth, cache size. Only the numbers that *change a decision*. Show the arithmetic; round aggressively. Recipe in [05](05-back-of-envelope-estimation.md).

**Step 4 — API design (≈ 3 min).** 3–6 endpoints with verbs, key params, pagination, auth, idempotency for writes. This forces concreteness and reveals data needs.

**Step 5 — Data model (≈ 3–5 min).** Entities, relationships, access patterns, SQL vs NoSQL with a reason, primary/partition key, indexes ([SQL vs NoSQL](../05-databases/01-sql-vs-nosql.md)).

**Step 6 — High-level design (≈ 5–8 min).** Boxes and arrows: clients → DNS/CDN → LB → services → cache/DB/queue → workers. Walk the **write path** and **read path** once with the interviewer. Keep it simple; this is the "version 1".

**Step 7 — Deep dives (≈ 12–15 min).** Pick the 2–3 hardest or most interesting parts (often the interviewer picks): e.g. feed fan-out, ID generation, hot partitions, ranking, consistency of counters. Compare alternatives and justify.

**Step 8 — Scaling & failures (≈ 5 min).** "What breaks at 10×?" SPOFs, hot keys, regional failure, retries storms, data growth, back-pressure.

**Step 9 — Wrap-up (≈ 2 min).** Summarise decisions and trade-offs; mention monitoring/alerts (SLIs), security/abuse, and what you would build next.

### 4.2 The 45-minute time-boxed plan

| Minutes | Phase | Output on the board | Check-in with interviewer |
|---|---|---|---|
| 0–5 | Clarify + requirements (FR, NFR, out-of-scope) | Bullet list of requirements + assumptions | "Does this scope match what you had in mind?" |
| 5–10 | Estimation + API sketch | QPS, storage, bandwidth; 4–6 endpoints | "Shall I proceed with these numbers?" |
| 10–15 | Data model + storage choices | Entity sketch, key choices | — |
| 15–25 | High-level architecture; walk write + read paths | Full box diagram | "Anything you would like me to go deeper on?" |
| 25–38 | Deep dives (2–3 areas) | Algorithms, schema detail, alternatives | Follow their hints |
| 38–43 | Scaling, bottlenecks, failure modes, monitoring | SPOF list, mitigations | "Which failure worries you most?" |
| 43–45 | Summary + trade-offs + next steps | Verbal recap | Questions |

For a **60-minute** round, add the extra time to deep dives. For **30 minutes**, merge steps 4–5 and do one deep dive. If the interviewer interrupts with a deep question early, *take it* — the plan serves the conversation, not vice versa.

### 4.3 Time budget as a pie
```
Clarify+Req  ▓▓▓▓▓▓          11%
Estimation   ▓▓▓▓            9%
API+Data     ▓▓▓▓▓▓▓▓       18%
HLD          ▓▓▓▓▓▓▓▓▓      20%
Deep dives   ▓▓▓▓▓▓▓▓▓▓▓▓  29%
Scale+Wrap   ▓▓▓▓▓▓▓       13%
```

### 4.4 What to say at each stage (phrasebook)
| Moment | Say |
|---|---|
| Opening | "Before designing, let me clarify scope and scale." |
| Assumption | "I'll assume 100M DAU; shout if that's off by an order of magnitude." |
| Choosing | "I'm choosing X over Y because the workload is read-heavy; the cost is staleness of up to N seconds." |
| Stuck | "Let me think out loud — two options come to mind…" |
| Checking | "Does this level of detail work, or should I zoom in somewhere?" |
| Closing | "To summarise the key trade-offs…" |

## 5. Real-world examples

- **Grokking-style and ByteByteGo-style frameworks.** Popular prep sources converge on the same skeleton — requirements → estimation → API → data model → HLD → deep dive → bottlenecks (e.g. the *System Design Primer* "How to approach a system design interview question": use cases/constraints → high-level design → core components → scale it).
- **Amazon's PR/FAQ / design-doc culture.** Real engineering organisations write design docs that start with goals/non-goals, then alternatives considered — the same discipline as the interview framework (non-goals = "out of scope").
- **Google's SRE capacity planning.** Real teams do the same "estimate → provision → measure → adjust" loop; numbers come first. See the [Google SRE book](https://sre.google/sre-book/table-of-contents/).
- **Instagram's engineering blog** on scaling with a tiny team repeatedly stresses *keep it simple, proven components, measure everything* — the "start simple, evolve" step of the framework.

## 6. Hands-on example — a fully narrated mini design: "Design a URL shortener" (compressed)

Below, the candidate speaks in *quotes*; annotations show why each step matters. (The full-depth version is the [URL shortener case study](../13-case-studies/01-url-shortener.md).)

**① Clarify (min 0–3).**
> "Let me clarify. The core is: given a long URL, return a short one; visiting the short URL redirects. Do we need custom aliases? Expiry? Analytics? … Good, I'll make custom aliases and expiry in scope, analytics out of scope. Scale: how many new URLs per month? — 100M. Read:write? — about 100:1. Redirect latency matters; availability matters more than anything fancy."

*Why:* in 60 seconds we got scale, ratio, features and priority — the four things that decide the design.

**② Requirements (min 3–5).**
> "FR: create short URL, redirect, optional alias, optional expiry. NFR: 100M writes/month, 100:1 reads, redirect p99 < 100 ms, 99.99% availability for redirects, links must not be lost (durable), short code unguessable-ish and ≤ 7 chars. Consistency: eventual is fine for redirects after creation within ~1 s; uniqueness of codes must be strict."

*Why:* we named **where consistency is strict (uniqueness)** and where relaxed (replica lag).

**③ Estimation (min 5–9).**
> "Writes: 100M / (30 × 86,400 s ≈ 2.6M s) ≈ **~40 writes/s** average, peak maybe 3× → ~120/s. Reads: 100× → **~4,000 reads/s** average, peak ~12K/s. Storage: each record ~500 B (long URL up to ~2 KB worst case but average ~300 B plus metadata). 100M × 500 B = 50 GB/month → 5 years: 60 months × 50 GB ≈ **3 TB**. That is tiny for modern DBs; reads dominate, so a cache helps. Cache: 20% of daily-hot URLs: reads/day = 4,000 × 86,400 ≈ 350M; if 20% of URLs cover most traffic, ~70M × 500 B ≈ 35 GB — fits on one or two Redis nodes."

*Why:* the numbers say **no sharding needed for storage**, but **caching and replication are needed for read throughput/availability**. That insight shapes everything next.

**④ API (min 9–11).**
> "`POST /v1/urls {long_url, alias?, expires_at?}` → `201 {short_url}` — with an idempotency key so retries don't mint two codes. `GET /{code}` → `301/302` redirect. I'd use **302** if we need to count clicks or allow edits; **301** is cacheable by browsers and reduces load but loses control."

**⑤ Data model (min 11–14).**
> "One table `url(code PK, long_url, user_id, created_at, expires_at)`. Access pattern is purely key-value lookup by code, no joins — so a key-value/wide-column store or even sharded SQL works. With only 3 TB I'd start with a replicated relational DB or DynamoDB-style KV; I'd pick KV for horizontal scalability and simple ops."

**⑥ High-level design (min 14–22).**

```mermaid
flowchart LR
    C["Client"] --> LB["Load Balancer"]
    LB --> API["Stateless URL Service"]
    API --> R[("Redis cache")]
    API --> DB[("KV / DB (replicated)")]
    API --> KGS["Key Generation Service"]
    KGS --> KDB[("Pre-generated keys")]
```

> "Write path: client → LB → service → get a unique code from the **Key Generation Service** (pre-generates base62 codes in ranges, so no collision checks at write time) → store → return. Read path: LB → service → check Redis → on miss read DB, populate cache → return 302 with `Location`. The service is stateless so we scale horizontally."

**⑦ Deep dive (min 22–35): "how do you generate the code?"**
> "Three options: (a) hash the URL (MD5/SHA → take 7 base62 chars) — simple but collisions need checks and the same URL produces the same code for different users; (b) random 7-char base62 with a uniqueness check — 62⁷ ≈ 3.5 trillion codes, collisions rare but must retry; (c) a counter/range allocator → base62-encode — no collisions, but sequential codes are guessable unless we shuffle/obfuscate. I pick (c) with ranges handed to each app server (e.g. blocks of 1M) so servers don't contend, plus bit-shuffling for unguessability. If a range allocator dies we lose at most one range — acceptable because the space is huge."

*Why this is the strong move:* alternatives, numbers (62⁷), failure impact, and a decision.

**⑧ Scale & failures (min 35–41).**
> "SPOFs: the LB (run active-passive pair/managed), the KGS (two instances with disjoint ranges), the DB (primary + replicas across AZs). Hot keys: a viral link hammers one cache key → local in-process cache + request coalescing. At 10×, writes are still ~1.2K/s peak — fine; reads 120K/s → more cache nodes and CDN caching of 301s. Abuse: rate limit creation per user/IP ([rate limiter](../13-case-studies/03-rate-limiter.md))."

**⑨ Wrap-up (min 41–45).**
> "Summary: stateless service + KV store + cache + range-based key generation. Trade-offs: 302 vs 301, eventual consistency for replicas, guessability vs simplicity. Monitoring: redirect latency p99, cache hit ratio, 5xx rate, KGS range remaining. Next: analytics pipeline and link-safety scanning."

## 7. Trade-offs & decision guide

| Approach | Pros | Cons | Use when |
|---|---|---|---|
| **Strict framework** (this file) | Complete coverage, calm, easy to grade | Can feel robotic | Default; junior/mid |
| **Interviewer-led / conversational** | Natural, follows interest | Gaps if you don't track coverage | Staff-level, collaborative interviewers |
| **Top-down (HLD→depth)** | Always have a full design | Late depth if mismanaged | Most problems |
| **Bottom-up (hard part first)** | Shows depth early | Risk of never drawing the system | Only if the interviewer asks "start with X" |
| **Requirements-light** | More time for design | Wrong problem solved | Never |

**Rule of thumb:** keep the framework as your *internal checklist* and the interviewer's interests as your *navigation*.

## 8. Common pitfalls & anti-patterns
- ❌ **Diving into a design without clarifying** — you may solve the wrong problem.
- ❌ **Silent thinking.** Interviewers can't grade what they can't hear.
- ❌ **Estimation theatre:** computing 20 numbers that change nothing. Compute only what decides something.
- ❌ **One monster component**: spending 30 minutes on the DB schema.
- ❌ **Treating the interviewer's hint as an attack.** Hints are gifts; follow them.
- ❌ **No data model / no API** — the diagram floats without contract or storage detail.
- ❌ **Buzzwords without reasons** ("we'll use Kafka" — why? throughput? replay? decoupling?).
- ❌ **Never closing.** No summary, no failure modes, no monitoring.
- ❌ **Ignoring consistency & failure.** Every design needs "what if node X dies / data is stale?"
- ⚠️ **Overusing "it depends"** without naming the dependency.

## 9. Interview question bank

| # | Question | Level | Where it shows up | What a strong answer covers |
|---|---|---|---|---|
| 1 | How do you approach an open-ended design question? | Beginner | Every round | Clarify → requirements → estimate → API → data → HLD → deep dive → failures |
| 2 | What clarifying questions would you ask for "Design Twitter"? | Beginner | Design rounds | Scale (DAU), features, read/write ratio, media, consistency, latency, geography |
| 3 | How do you split functional and non-functional requirements? | Beginner | Requirements phase | Examples; NFRs quantified |
| 4 | How would you allocate 45 minutes? | Beginner | Meta-question | Time plan in §4.2; flexibility |
| 5 | When is back-of-envelope estimation worth doing? | Intermediate | Estimation phase | Only decision-relevant numbers; QPS, storage, cache sizing |
| 6 | The interviewer gives a vague one-liner. How do you narrow scope? | Beginner | Opening | Core use cases, explicit out-of-scope, confirm assumptions |
| 7 | How do you choose which components to deep-dive? | Intermediate | Mid-round | Hardest/riskiest, interviewer hints, areas driven by NFRs |
| 8 | What do you do if you do not know a technology the interviewer mentions? | Intermediate | Behavioural-in-design | Honesty, reason from first principles, relate to known analogue |
| 9 | How do you present trade-offs without sounding indecisive? | Intermediate | Senior rounds | Options → criteria → decision → cost accepted |
| 10 | Your design is complete with 15 minutes left. What next? | Intermediate | Pacing | Scale 10×, failure modes, monitoring, security, cost |
| 11 | The interviewer changes a requirement mid-way (e.g. strong consistency). How do you react? | Advanced | Adaptability | Re-evaluate affected components only; state new trade-off |
| 12 | How do you decide between SQL and NoSQL during a design? | Intermediate | Data-model step | Access patterns, scale, consistency, joins; see [SQL vs NoSQL](../05-databases/01-sql-vs-nosql.md) |
| 13 | Walk through a request's path through your design. | Beginner | HLD step | Read and write paths with every hop |
| 14 | How do you handle the "scale it 10×" follow-up? | Intermediate | Bottleneck step | Identify what breaks first, targeted fix, not "add everything" |
| 15 | How do you show seniority vs mid-level in the same problem? | Advanced | Calibration | Operational concerns, org/cost, migration path, SLOs |
| 16 | What non-functional requirements do you always ask about? | Intermediate | Requirements | Scale, latency, availability, consistency, durability, security, cost |
| 17 | How would you evolve this design over time (MVP → scale)? | Advanced | Staff-level | Phased roadmap, what to defer, triggers for each phase |
| 18 | How do you avoid over-engineering? | Intermediate | Senior screens | Let numbers justify components; MVP first; defer sharding |

## 10. Worked answers

### Q: How do you approach an open-ended design question?

**Model answer.** I use a fixed skeleton, and tell the interviewer I am doing so:

1. **Clarify & scope (≈5 min):** users, features (top 3–5), what's out of scope, scale, read/write ratio, latency/availability/consistency expectations.
2. **Estimate (≈5 min):** average and peak QPS, storage/year, bandwidth, cache size — only numbers that influence design.
3. **API + data model (≈8 min):** key endpoints, entities, access patterns → storage choice.
4. **High-level design (≈8 min):** end-to-end diagram, walk read and write paths.
5. **Deep dives (≈12 min):** the 2–3 hardest components, alternatives, why.
6. **Scale/failure/wrap-up (≈7 min):** SPOFs, hot spots, 10× growth, monitoring, trade-off summary.

I check in at each boundary ("does this match your expectation?"), and treat hints as steering.

**Follow-ups.**
- *What if the interviewer wants to jump straight to a deep dive?* Do a 60-second scoped version of the earlier steps, state assumptions, then dive; breadth can be backfilled.
- *How do you decide the deep-dive topics?* The ones where the NFR is hardest to meet (e.g. fan-out for celebrities, unique IDs, hot partitions).

### Q: The interviewer changes a requirement mid-way: "Actually we need strong consistency for the balance."

**Model answer.** I'd acknowledge, then localise the impact rather than redrawing everything:
1. *Scope it:* "Strong consistency for the balance read-after-write — the rest of the app can stay eventual?" (Confirm.)
2. *Identify affected components:* data store, replication mode, caching, failure behaviour.
3. *Redesign locally:* route balance reads/writes to the **primary** (or use a consensus-backed store such as Spanner/CockroachDB/etcd-style quorum), use **synchronous replication** or quorum `R+W>N`, bypass or write-through the cache for balances, wrap updates in **transactions** with row locks/optimistic versioning.
4. *State the cost:* higher write latency (cross-AZ sync ~1–2 ms; cross-region 50–150+ ms), reduced availability during partitions (CP choice, see [CAP](../02-cap-consistency-availability/01-cap-theorem.md)), lower throughput per partition.
5. *Mitigate:* keep the strongly consistent footprint small (only balance), serve other data from replicas/caches.

**Follow-ups.**
- *Can you still scale writes?* Yes by sharding on account_id; transactions across accounts need 2PC/saga ([distributed transactions](../12-distributed-systems-advanced/02-distributed-transactions-saga-2pc.md)).
- *What do users see during a partition?* The minority side rejects balance operations (unavailable) rather than serve stale/incorrect balance.

### Q: Your design is done with 15 minutes left. What do you do?

**Model answer.** Use the time on *risk*, in this order: (1) **Bottlenecks at 10×**: compute which component saturates first with numbers; (2) **Failure modes**: SPOFs, AZ/region loss, retry storms, poison messages, hot keys; (3) **Data concerns**: consistency anomalies users can notice, backup/restore, retention, GDPR deletion; (4) **Observability**: SLIs (latency p99, error rate, queue lag, cache hit ratio), alerts with burn-rate; (5) **Security/abuse**: authn/z, rate limiting, input validation; (6) **Evolution**: what I'd defer in MVP and the trigger that causes me to build it. I would explicitly ask: "Which of these would you like me to go deeper on?"

**Follow-ups.**
- *Why not add more features?* Features beyond scope earn nothing; hardening the existing design earns senior-level signal.
- *What if you spot a flaw in your own design?* Say so and fix it — self-correction is a strong green flag.

### Q: How do you avoid over-engineering?

**Model answer.** Let **numbers and stated NFRs justify each component**. Procedure: draft the simplest system (LB + stateless app + one DB). For each proposed addition ask "which requirement/number fails without it?". Example: at 40 writes/s and 3 TB over 5 years, *sharding is unjustified* but *replication is justified* by the 99.99% availability goal. Also prefer reversible decisions (cache, replicas) before irreversible ones (shard key, service split), and prefer managed services over custom-built infrastructure.

**Follow-ups.**
- *Where do you draw the line between over- and under-engineering?* At the point where a plausible 12–24 month growth would break the design *and* the migration would be painful (e.g. choose a shardable key even if you don't shard yet).
- *What's the cost of premature microservices?* Network latency, partial failures, distributed transactions, ops burden for a team that doesn't need them.

## 11. Interviewer's perspective
- **What they probe:** can you structure ambiguity, communicate clearly, estimate sensibly, and reason about trade-offs?
- 🟢 **Green flags:** asks scoped clarifying questions; writes assumptions down; estimates *then uses* the numbers; completes an end-to-end design; checks in; notices own flaws; links decisions to requirements; mentions failure and monitoring unprompted.
- 🔴 **Red flags:** starts drawing in minute 1; monologues without checking in; never estimates; ignores hints; picks tech by name-dropping; cannot justify a choice; leaves no time for failures; argues instead of adapting.
- **Typical follow-up chain:** "Why that database?" → "What happens at 10× traffic?" → "What if this node dies?" → "How do you keep X consistent?" → "How would you test/monitor it?" → "What would you simplify if you had one week?"

## 12. Cheat sheet
- **C-R-E-A-D-H-D-S-W**: Clarify, Requirements, Estimate, API, Data, HLD, Deep-dive, Scale/failure, Wrap-up.
- 45 min ≈ 5 / 5 / 5 / 10 / 15 / 5 (req / estimate+API / data / HLD / deep dive / scale+wrap).
- Write assumptions on the board; confirm them.
- Always walk **one write path and one read path**.
- Numbers must change a decision — otherwise skip.
- Name the consistency requirement per feature.
- Every box: "what if it fails?"
- End with a trade-off summary + monitoring.

## 13. Further reading
- [System Design Primer – How to approach a system design interview question](https://github.com/donnemartin/system-design-primer#how-to-approach-a-system-design-interview-question)
- [ByteByteGo system-design-101](https://github.com/ByteByteGoHq/system-design-101)
- [Karan Pratap Singh – System Design](https://github.com/karanpratapsingh/system-design)
- [Hello Interview – System Design in a Hurry](https://www.hellointerview.com/learn/system-design/in-a-hurry/introduction)
- Within this repo: [Interview framework (expanded)](../../interview-prep/01-interview-framework.md) · [Mock interview scripts](../../interview-prep/08-mock-interview-scripts.md) · [Estimation](05-back-of-envelope-estimation.md) · [Case studies](../13-case-studies/README.md)
