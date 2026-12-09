# Style Guide & File Manifest (for all authors)

This repo is a modular System Design interview guidebook (HLD + LLD), built around the
[roadmap.sh System Design roadmap](https://roadmap.sh/system-design). Every file must be
**self-contained, readable top-to-bottom by a beginner, and still useful to a senior engineer**.

Workspace root: `/Users/harshahg/system_design`

---

## 0. Ground rules

1. **Write original prose.** Open-source repos (system-design-primer, awesome-system-design-resources,
   awesome-low-level-design, karanpratapsingh/system-design, ByteByteGo system-design-101, awesome-scalability, etc.)
   are *sources of topics and questions*. Paraphrase and add value; never paste long verbatim passages. Cite with links.
2. **Be accurate.** Numbers, algorithms, and product behaviour must be correct. If unsure, hedge ("commonly ~", "varies by version") rather than invent.
3. **Do not fabricate company interview history.** For "asked at" use wording such as
   *"Frequently reported at: Google, Meta, Amazon"* only when it is widely reported (LeetCode Discuss, Glassdoor, blogs,
   Grokking/ByteByteGo/Hello Interview lists). Otherwise write *"Likely at: ..."* or *"Implied by: <topic>"*.
4. **Every file ends with interview material** (questions + model answers + interviewer's lens). That is the point of this repo.
5. **Diagrams**: use Mermaid fenced blocks (` ```mermaid `) for architecture/sequence/class/state diagrams; ASCII is OK for small sketches.
   Keep Mermaid syntax simple and valid (quote labels containing parentheses or special chars: `A["Load Balancer (L7)"]`).
6. **Code**: fenced with language tag. LLD code is **Python 3.10+**, single-file runnable with a `if __name__ == "__main__":` demo.
   **You must actually run every LLD code block** (extract to /tmp, `python3 file.py`) and fix errors before finishing. Keep thread-safe where relevant.
7. **Formatting**: GitHub-flavoured Markdown, one H1 per file, tables for comparisons, short paragraphs, bold key terms, emoji sparingly (✅ ❌ ⚠️ 💡 only).
8. **Links**: use relative links between files exactly as in the manifest below (e.g. from `HLD/06-caching/02-caching-strategies.md`
   to `../05-databases/03-replication.md`). Link generously to related topics. Do **not** link to files not in the manifest.
   External links must be real, well-known URLs (official docs, engineering blogs, the GitHub repos named above). Never invent URLs.
9. **Do not edit files outside your assignment.** Do not touch `README.md` at the repo root, `HLD/README.md`, `LLD/README.md`
   (the coordinator writes those). You DO write the `README.md` index inside each module folder you own (see §3).
10. Do not delete or modify `SYSTEM_DESIGN_GUIDEBOOK.md` / `SYSTEM_DESIGN_THEORY.md` at the root. You MAY read them for reusable ideas
    (they are the user's earlier notes) but your output must be a deeper, better-structured rewrite, not a copy.
11. Aim for depth: concept files **250–500 lines**; case-study / LLD-problem files **300–600 lines**. Quality over padding.

---

## 1. Template — HLD / concept topic file

```markdown
# <Title>

> **Roadmap node(s):** <exact roadmap.sh node names> · **Level:** Beginner|Intermediate|Advanced · **Read time:** ~N min
> **Prerequisites:** [link](...), [link](...)

## 1. TL;DR
3–6 bullets a candidate can say in 30 seconds.

## 2. Why this matters in interviews
Where it shows up (which case studies / follow-ups), and what interviewers want to hear.

## 3. Core concepts (from first principles)
Plain-English explanation + analogy + definitions. Build up gradually.

## 4. How it works
Diagrams (mermaid/ASCII), step-by-step flow, internals where useful.

## 5. Real-world examples
Named systems/companies (e.g. "Netflix uses…", "Discord moved from… to…") — factual, brief, with source links when possible.

## 6. Hands-on example
Code / config / SQL / pseudo-code / back-of-envelope numbers. Runnable where possible.

## 7. Trade-offs & decision guide
Comparison table + "when to choose what".

## 8. Common pitfalls & anti-patterns

## 9. Interview question bank
| # | Question | Level | Where it shows up | What a strong answer covers |
(10–20 rows, ranging from definitional to scenario-based to "what would you do if…")

## 10. Worked answers (3–5 of the above, in depth)
### Q: …
**Model answer** (structured, with numbers and trade-offs), then **Follow-ups the interviewer will ask** with short answers.

## 11. Interviewer's perspective
- What they are probing · 🟢 green flags · 🔴 red flags · typical follow-up chain

## 12. Cheat sheet
5–10 one-liners to memorise.

## 13. Further reading
Real links (official docs, papers, engineering blogs, repos).
```

## 2. Template — HLD case-study file (`HLD/13-case-studies/NN-*.md`)

```markdown
# Design <System>

> **Difficulty:** Easy|Medium|Hard · **Frequently reported at / Likely at:** … · **Time budget:** 45 min
> **Roadmap topics exercised:** links to module files (caching, sharding, queues, …)

## 1. Problem statement & clarifying questions
Questions to ask the interviewer (grouped) + what you assume.
## 2. Requirements
Functional (in scope / out of scope) · Non-functional (scale, latency, availability, consistency, durability).
## 3. Capacity estimation
Show the arithmetic (QPS, peak, storage/yr, bandwidth, cache size).
## 4. API design
REST/gRPC/WebSocket endpoints with request/response shape, pagination, idempotency keys, auth.
## 5. Data model
Entities, SQL vs NoSQL choice with reasoning, schema/keys, partition key, indexes.
## 6. High-level architecture
Mermaid diagram + request flows (write path, read path).
## 7. Deep dives (2–4 hardest sub-problems)
Algorithms, alternatives compared, why chosen.
## 8. Scaling, bottlenecks & failure modes
Hot keys, thundering herd, regional failover, back-pressure, data growth, what breaks first at 10×.
## 9. Trade-offs & alternatives
## 10. Follow-up questions (with answers)
8–12 realistic follow-ups.
## 11. Level calibration
What separates a mid-level, senior, and staff answer for this problem.
## 12. Pitfalls / red flags
## 13. Roadmap concepts used (cross-links) & sources
Links to module files + real external sources (engineering blogs, papers, primer repos).
```

## 3. Template — LLD problem file (`LLD/06-lld-problems/NN-*.md`)

```markdown
# Design <System> (LLD)

> **Difficulty:** Easy|Medium|Hard · **Frequently reported at / Likely at:** … · **Time budget:** 45 min
> **Patterns used:** links to pattern files · **Roadmap topic mapped:** link to ../07-topic-mapping/01-roadmap-to-lld-map.md

## 1. Problem statement & clarifying questions
## 2. Requirements (functional / non-functional / out of scope)
## 3. Actors & use cases
## 4. Core entities & relationships
Mermaid `classDiagram` + short responsibility list (SRP view).
## 5. Design decisions & patterns
Which patterns and *why* (and what you rejected).
## 6. Implementation (Python)
Full runnable code in one block (or a few logical blocks that concatenate to one file) + demo output (paste the real output you got).
## 7. Concurrency & consistency considerations
## 8. Extensibility — "what if the interviewer adds…" (3–6 items) and how the design absorbs each
## 9. Testing approach (a few key test cases)
## 10. Interview Q&A (8–12 questions with answers incl. complexity & trade-offs)
## 11. Common mistakes / red flags
## 12. Level calibration (what mid vs senior answer looks like)
```

## 4. Module README template (every module folder has a `README.md`)

```markdown
# <Module name>
One-paragraph purpose. A **learning path** table: Order | File | Roadmap node(s) | Time | Why it matters.
"Interview hot-spots" bullets. "Practice problems" links to the relevant case studies / LLD problems.
```

---

## 5. MANIFEST (exact paths — create exactly these names; link only to these)

### HLD

```
HLD/01-foundations/
  README.md
  01-what-is-system-design.md            # roadmap: What is System Design?, Introduction
  02-how-to-approach-system-design.md     # roadmap: How to approach System Design?
  03-performance-vs-scalability.md        # roadmap: Performance vs Scalability (+ vertical/horizontal, scalability cube, stateless vs stateful)
  04-latency-vs-throughput.md             # roadmap: Latency vs Throughput (+ percentiles, bandwidth, Little's law)
  05-back-of-envelope-estimation.md       # estimation: powers of two, latency numbers, QPS/storage/bandwidth recipes, worked examples

HLD/02-cap-consistency-availability/
  README.md
  01-cap-theorem.md                       # CAP Theorem (+ PACELC)
  02-availability-vs-consistency.md       # Availability vs Consistency
  03-consistency-patterns.md              # Weak, Eventual, Strong consistency (+ linearizability, causal, read-your-writes, quorum)
  04-availability-patterns.md             # Availability Patterns: Fail-Over (active-passive/active-active), Replication
  05-availability-in-numbers.md           # Availability in Numbers (nines, serial/parallel availability maths, SLA/SLO/SLI, RTO/RPO)

HLD/03-networking-dns-cdn/
  README.md
  01-domain-name-system.md                # DNS (+ DNS load balancing, GeoDNS, TTL)
  02-content-delivery-networks.md         # CDN: Push CDNs, Pull CDNs
  03-http-tcp-udp.md                      # HTTP (1.1/2/3), TCP, UDP, TLS, OSI, what happens when you type a URL
  04-rpc-grpc-rest-graphql.md             # RPC, gRPC, REST, GraphQL, API design, versioning, pagination
  05-realtime-communication.md            # WebSockets, SSE, long polling, webhooks, WebRTC overview

HLD/04-load-balancing-and-app-layer/
  README.md
  01-load-balancers.md                    # Load Balancers, Layer 4 vs Layer 7, LB vs Reverse Proxy, forward proxy, health checks, HA of LB itself
  02-load-balancing-algorithms.md         # round robin, weighted, least conn, IP hash, consistent hashing, power of two choices (with code)
  03-horizontal-scaling.md                # Horizontal Scaling, stateless services, session management, autoscaling
  04-microservices-and-service-discovery.md  # Application Layer, Microservices, Service Discovery, monolith vs micro, service mesh
  05-api-gateway.md                       # API gateway (routing, auth, rate limiting, aggregation), BFF intro

HLD/05-databases/
  README.md
  01-sql-vs-nosql.md                      # SQL vs NoSQL, ACID vs BASE, selection guide
  02-nosql-types.md                       # Key-Value Store, Document Store, Wide Column Store, Graph Databases (+ time-series, search, vector)
  03-replication.md                       # DB Replication: single/multi/leaderless, sync/async, lag, failover
  04-sharding-and-partitioning.md         # Sharding, partitioning strategies, consistent hashing, hot shards, resharding, cross-shard queries
  05-federation-and-denormalization.md    # Federation, Denormalization
  06-sql-tuning-and-indexing.md           # SQL Tuning: indexes (B-tree, LSM), EXPLAIN, N+1, pooling, normalization
  07-transactions-and-isolation.md        # ACID, isolation levels, MVCC, locking, deadlocks, optimistic vs pessimistic

HLD/06-caching/
  README.md
  01-caching-fundamentals-and-layers.md   # Caching; Client, CDN, Web Server, Database, Application caching
  02-caching-strategies.md                # Cache-Aside, Write-Through, Write-Behind, Refresh-Ahead (+ read-through, write-around)
  03-eviction-and-invalidation.md         # LRU/LFU/FIFO/TTL, invalidation, stampede/thundering herd, penetration, avalanche, hot key
  04-redis-and-distributed-caching.md     # Redis/Memcached internals, clustering, consistent hashing, persistence, patterns (locks, rate limit, leaderboards)

HLD/07-asynchronism/
  README.md
  01-message-queues.md                    # Message Queues (delivery semantics, DLQ, ordering, RabbitMQ/SQS)
  02-task-queues-and-background-jobs.md   # Task Queues, Background Jobs (Schedule Driven, Event-Driven, Returning Results)
  03-back-pressure.md                     # Back Pressure (+ load shedding, bounded queues, reactive streams)
  04-idempotent-operations.md             # Idempotent Operations (idempotency keys, dedupe, exactly-once myth)
  05-kafka-and-event-streaming.md         # Kafka internals, partitions, consumer groups, log compaction, streams vs queues
  06-publish-subscribe.md                 # Pub/Sub, fan-out, topics, push vs pull

HLD/08-performance-antipatterns/
  README.md
  01-data-and-io-antipatterns.md          # Busy Database, Chatty I/O, Extraneous Fetching, Monolithic Persistence, Synchronous I/O
  02-compute-and-resource-antipatterns.md # Busy Frontend, Improper Instantiation, Noisy Neighbor, Retry Storm, No Caching

HLD/09-monitoring/
  README.md
  01-health-availability-performance-monitoring.md  # Health Monitoring, Availability Monitoring, Performance Monitoring
  02-security-and-usage-monitoring.md               # Security Monitoring, Usage Monitoring
  03-instrumentation-visualization-alerts.md        # Instrumentation, Visualization & Alerts (+ logs/metrics/traces, SLOs, burn-rate alerts, on-call)

HLD/10-cloud-design-patterns/
  README.md
  01-design-and-implementation-patterns.md  # Ambassador, Anti-Corruption Layer, Backends for Frontend, Compute Resource Consolidation, External Config Store, Gateway Aggregation/Offloading/Routing, Leader Election, Pipes & Filters, Sidecar, Strangler Fig
  02-data-management-patterns.md            # Cache-Aside, CQRS, Event Sourcing, Index Table, Materialized View, Sharding, Static Content Hosting, Valet Key
  03-messaging-patterns.md                  # Asynchronous Request-Reply, Claim Check, Choreography, Competing Consumers, Pipes & Filters, Priority Queue, Queue-Based Load Leveling, Scheduler Agent Supervisor, Sequential Convoy, Publisher/Subscriber

HLD/11-reliability-resiliency-security/
  README.md
  01-high-availability-patterns.md        # High Availability: Deployment Stamps, Geodes, Health Endpoint Monitoring, Queue-Based Load Leveling, Leader Election, Throttling (+ multi-region, DR strategies)
  02-resiliency-patterns.md               # Resiliency: Bulkhead, Circuit Breaker, Compensating Transaction, Health Endpoint Monitoring, Leader Election, QBLL, Retry, Scheduler Agent Supervisor (with code)
  03-security-patterns.md                 # Security: Federated Identity, Gatekeeper, Valet Key (+ authn/authz, OAuth2/OIDC, JWT, mTLS, secrets, OWASP)

HLD/12-distributed-systems-advanced/
  README.md
  01-consensus-paxos-raft.md
  02-distributed-transactions-saga-2pc.md
  03-time-clocks-and-ordering.md          # physical vs logical clocks, Lamport, vector clocks, HLC, TrueTime
  04-probabilistic-data-structures.md     # Bloom filter, HyperLogLog, Count-Min Sketch, skip list, Merkle tree, trie
  05-distributed-locking-and-id-generation.md  # locks/fencing tokens, Redlock debate, Snowflake, ULID, UUID, ticket servers
  06-gossip-quorum-crdt-and-cdc.md        # gossip, quorum, hinted handoff, anti-entropy, CRDTs, CDC/outbox

HLD/13-case-studies/
  README.md
  01-url-shortener.md
  02-pastebin.md
  03-rate-limiter.md
  04-distributed-key-value-store.md
  05-distributed-cache.md
  06-unique-id-generator.md
  07-web-crawler.md
  08-autocomplete-typeahead.md
  09-notification-system.md
  10-news-feed-twitter.md
  11-chat-system-whatsapp.md
  12-instagram-photo-sharing.md
  13-video-streaming-youtube-netflix.md
  14-ride-sharing-uber.md
  15-proximity-service-yelp.md
  16-google-maps.md
  17-dropbox-google-drive.md
  18-google-docs-collaborative-editing.md
  19-ticket-booking-bookmyshow.md
  20-payment-system.md
  21-digital-wallet-upi.md
  22-ecommerce-amazon.md
  23-distributed-message-queue-kafka.md
  24-distributed-job-scheduler.md
  25-distributed-lock-service.md
  26-metrics-logging-monitoring-system.md
  27-search-engine.md
  28-leaderboard.md
  29-hotel-booking-airbnb.md
  30-top-k-trending.md
  31-load-balancer.md
  32-content-delivery-network.md
  33-object-storage-s3.md
  34-stock-exchange.md
  35-video-conferencing-zoom.md
  36-ad-click-aggregation.md
  37-code-deployment-cicd.md
```

### LLD

```
LLD/01-foundations/
  README.md
  01-how-to-answer-an-lld-interview.md    # step framework, time boxing, what interviewers grade
  02-oop-fundamentals.md                  # classes, objects, enums, interfaces, encapsulation, abstraction, inheritance, polymorphism
  03-class-relationships.md               # association, aggregation, composition, dependency, inheritance vs composition
  04-solid-principles.md                  # each with violation + fix code + interview Qs
  05-other-design-principles.md           # DRY, KISS, YAGNI, Law of Demeter, Tell-Don't-Ask, composition over inheritance, GRASP, separation of concerns
  06-uml-diagrams.md                      # class, use-case, sequence, activity, state diagrams (mermaid)
  07-lld-vs-hld-and-api-design.md         # bridging; designing clean interfaces, error handling, immutability, testability, DI

LLD/02-creational-patterns/
  README.md
  01-singleton.md
  02-factory-method.md
  03-abstract-factory.md
  04-builder.md
  05-prototype.md
  06-object-pool-and-dependency-injection.md

LLD/03-structural-patterns/
  README.md
  01-adapter.md
  02-bridge.md
  03-composite.md
  04-decorator.md
  05-facade.md
  06-flyweight.md
  07-proxy.md

LLD/04-behavioral-patterns/
  README.md
  01-iterator.md
  02-observer.md
  03-strategy.md
  04-command.md
  05-state.md
  06-template-method.md
  07-visitor.md
  08-mediator.md
  09-memento.md
  10-chain-of-responsibility.md
  11-interpreter-and-null-object.md
  12-pattern-selection-cheatsheet.md

LLD/05-concurrency/
  README.md
  01-concurrency-fundamentals.md          # threads vs processes, races, mutex, semaphore, condvar, CAS, deadlock/livelock, memory model
  02-concurrency-patterns.md              # producer-consumer, thread pool, reader-writer, signaling, actor model, futures
  03-concurrency-problems.md              # FooBar, ZeroEvenOdd, H2O, blocking queue, thread-safe cache w/ TTL, concurrent hashmap, dining philosophers (all runnable)

LLD/06-lld-problems/
  README.md
  01-parking-lot.md
  02-vending-machine.md
  03-tic-tac-toe.md
  04-snake-and-ladder.md
  05-logging-framework.md
  06-traffic-signal-system.md
  07-task-management-system.md
  08-stack-overflow.md
  09-deck-of-cards-blackjack.md
  10-coffee-vending-machine.md
  11-call-center.md
  12-hash-map.md
  13-lru-cache.md
  14-atm.md
  15-elevator-system.md
  16-library-management.md
  17-pub-sub-system.md
  18-rate-limiter.md
  19-car-rental-system.md
  20-hotel-management.md
  21-online-auction.md
  22-digital-wallet.md
  23-splitwise.md
  24-notification-system.md
  25-chess-game.md
  26-movie-ticket-booking.md
  27-ride-sharing.md
  28-food-delivery.md
  29-online-shopping-cart.md
  30-stock-brokerage.md
  31-music-streaming.md
  32-social-network.md
  33-cricinfo.md
  34-in-memory-file-system.md
  35-text-editor-undo-redo.md
  36-job-scheduler.md

LLD/07-topic-mapping/
  README.md
  01-roadmap-to-lld-map.md                # EVERY roadmap.sh node -> LLD angle (class design, pattern, problem)
  02-hld-to-lld-bridge.md                 # each HLD case study -> LLD sub-components, patterns, interfaces
  03-pattern-to-problem-matrix.md         # design pattern x LLD problem matrix
```

### Interview prep

```
interview-prep/
  README.md
  01-interview-framework.md
  02-hld-question-bank.md
  03-lld-question-bank.md
  04-company-wise-question-list.md
  05-numbers-and-formulas-cheatsheet.md
  06-tradeoffs-cheatsheet.md
  07-interviewer-perspective.md
  08-mock-interview-scripts.md
  09-study-plans.md
  10-sources-and-reading.md
  rapid-fire-qa/
    README.md
    01-fundamentals-and-scaling.md
    02-databases-and-caching.md
    03-async-distributed-and-reliability.md
    04-api-networking-security-monitoring.md
    05-lld-oop-patterns-concurrency.md
```

Raw source material fetched for you (read-only, copy not allowed verbatim): `/tmp/src/`
- `roadmap-sh-system-design.json` (the roadmap graph), `primer.md` (donnemartin/system-design-primer),
  `awesome-sd.md` / `awesome-lld.md` (ashishps1), `karan.md` (karanpratapsingh/system-design), `sd101.md` (ByteByteGo),
  `scalability.md` (awesome-scalability), `checkcheck.md`, `ir.md`, `shashank.md`.
You also have network access; use `curl` to fetch more from GitHub raw URLs if helpful.
