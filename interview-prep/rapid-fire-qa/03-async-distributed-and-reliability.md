# Rapid-Fire Q&A 03 — Async, Distributed Systems & Reliability

> **Roadmap nodes:** Asynchronism · Message Queues · Task Queues · Back Pressure · Idempotent Operations · Pub/Sub · Reliability / Resiliency patterns · High Availability · plus advanced: Raft/Paxos, Sagas, Clocks, Bloom filters, Locks, Gossip/CRDT/CDC
> **How to use:** cover the answer, say it aloud, then check. 🟢 basic · 🟡 intermediate · 🔴 advanced. Back to [index](./README.md).

---

## 1. Message queues & asynchronism

**Q1. 🟢 Why go asynchronous?**
Decouple producer from consumer, absorb bursts, smooth load, keep user-facing latency low (do slow work later), and isolate failures. Cost: eventual completion, harder debugging, need for idempotency.
Deep-dive: [../../HLD/07-asynchronism/01-message-queues.md](../../HLD/07-asynchronism/01-message-queues.md)

**Q2. 🟢 What is a message queue?**
A durable buffer where producers enqueue messages and consumers dequeue them, typically point-to-point (each message handled by one consumer in a group). Examples: SQS, RabbitMQ, ActiveMQ.

**Q3. 🟢 Queue vs topic (pub/sub)?**
Queue: each message delivered to one consumer (work distribution). Topic: each message delivered to every subscriber (fan-out). Kafka/SQS+SNS combine both through consumer groups/fan-out.
Deep-dive: [../../HLD/07-asynchronism/06-publish-subscribe.md](../../HLD/07-asynchronism/06-publish-subscribe.md)

**Q4. 🟡 Explain at-most-once, at-least-once, exactly-once delivery.**
At-most-once: send and forget — may lose. At-least-once: retry until ack — may duplicate (the practical default). Exactly-once: end-to-end is unachievable in general; you get *effectively-once* via at-least-once + idempotent consumers/dedupe or transactional writes (Kafka EOS within Kafka).

**Q5. 🟡 When does a consumer ack — before or after processing?**
After successfully processing (at-least-once, needs idempotency). Ack before processing = at-most-once (message lost if crash mid-work). Use visibility timeouts/ack deadlines to redeliver unacked messages.

**Q6. 🟢 What's a dead-letter queue (DLQ)?**
Where messages go after N failed attempts (poison messages) so they don't block the queue. Monitor/alert on DLQ depth, inspect, fix, and redrive.

**Q7. 🟡 How do you handle poison messages?**
Cap retries with backoff, route to DLQ with error metadata, avoid head-of-line blocking (separate retry topics/delay queues), add schema validation at the producer.

**Q8. 🟡 Is ordering guaranteed in a queue?**
Only within a single partition/queue-FIFO group, and only with one consumer in flight per ordering key. Standard SQS is best-effort; SQS FIFO has message groups; Kafka orders per partition. Use a partition key (e.g. `order_id`) to keep related events ordered.

**Q9. 🟡 Kafka vs RabbitMQ?**
Kafka: distributed append-only log, high throughput (millions msg/s), retention & replay, consumer-offset model, partitioned ordering, great for event streaming/log pipelines. RabbitMQ: smart broker (exchanges, routing keys, ack/nack, per-message TTL, priorities), push-based, low-latency task distribution, messages removed on ack.
Deep-dive: [../../HLD/07-asynchronism/05-kafka-and-event-streaming.md](../../HLD/07-asynchronism/05-kafka-and-event-streaming.md)

**Q10. 🟡 SQS vs Kafka — which for what?**
SQS: fully managed, simple work queue, per-message ack, no ordering by default, no replay. Kafka: ordered replayable log, multiple independent consumer groups, stream processing. Pick SQS for job dispatch with little ops; Kafka for event backbone/analytics/CDC.

**Q11. 🟢 What's a visibility timeout?**
After a consumer receives a message in SQS-like systems, it's hidden for N seconds; if not deleted (acked) by then it reappears for another consumer. Set > worst-case processing time (or extend via heartbeat).

**Q12. 🟡 Queue depth keeps growing. What do you do?**
Check consumer lag cause: slow processing, poison messages stuck retrying, downstream outage, consumers crashed, under-provisioned. Scale consumers (limited by partitions in Kafka), optimise handler, batch, apply back-pressure or shed, alert on age of oldest message rather than only depth.

**Q13. 🟡 Competing consumers pattern?**
Multiple identical workers pull from one queue to process in parallel, scaling throughput and giving resilience. Requires idempotent handling, and ordering is relaxed.
Deep-dive: [../../HLD/10-cloud-design-patterns/03-messaging-patterns.md](../../HLD/10-cloud-design-patterns/03-messaging-patterns.md)

**Q14. 🟡 Queue-based load leveling?**
Put a queue between a bursty producer and a service; the service consumes at its sustainable rate. Protects the backend and avoids over-provisioning for peak.

**Q15. 🟡 Claim check pattern?**
Store the large payload in blob storage and put only a reference (and metadata) on the queue — respects message size limits (SQS 256 KB, Kafka default ~1 MB) and cuts broker load.

**Q16. 🟡 Asynchronous request-reply?**
Client submits a job, receives `202 Accepted` with a status URL/job ID, polls (or gets webhook/WebSocket callback) for the result. Used for long-running work like report generation.

**Q17. 🟡 Transactional outbox — what problem does it solve?**
The "dual write" problem: updating the DB and publishing an event can't be atomic. Write the event into an outbox table in the same DB transaction; a relay (poller/CDC like Debezium) publishes it, giving at-least-once publication.
Deep-dive: [../../HLD/12-distributed-systems-advanced/06-gossip-quorum-crdt-and-cdc.md](../../HLD/12-distributed-systems-advanced/06-gossip-quorum-crdt-and-cdc.md)

**Q18. 🔴 Can you get exactly-once with Kafka?**
Within Kafka: idempotent producer (PID + sequence numbers) plus transactions give exactly-once for read-process-write between Kafka topics. Once you touch an external system (DB, email) you need idempotent/transactional sinks again.

**Q19. 🟡 Push vs pull consumption?**
Push (RabbitMQ): low latency but can overwhelm slow consumers (use prefetch limits). Pull (Kafka/SQS): consumer controls rate (natural back-pressure), batch-friendly, slight latency from polling (long polling mitigates).

## 2. Task queues & background jobs

**Q20. 🟢 Task queue vs message queue?**
Task queues (Celery, Sidekiq, BullMQ) add job semantics on top: scheduling, retries/backoff, priorities, result storage, workers. Message queues are lower-level transport.
Deep-dive: [../../HLD/07-asynchronism/02-task-queues-and-background-jobs.md](../../HLD/07-asynchronism/02-task-queues-and-background-jobs.md)

**Q21. 🟢 Types of background jobs?**
Schedule-driven (cron, nightly reports), event-driven (on user signup send email), and jobs that return results (async request-reply/status polling).

**Q22. 🟡 How do you run a cron job on N replicas without running it N times?**
Leader election/distributed lock, a dedicated scheduler service, or platform cron (K8s CronJob, EventBridge) that enqueues a single job; make the job idempotent anyway.

**Q23. 🟡 How to design retries for background jobs?**
Exponential backoff with jitter, max attempts, DLQ, only retry transient errors, idempotent jobs, retry budget per system to avoid storms.

**Q24. 🟡 A job takes 3 hours and workers deploy twice a day. Concern?**
Jobs get killed mid-run. Make them resumable (checkpoint progress), split into smaller tasks, handle SIGTERM gracefully (finish/requeue), and use visibility-timeout heartbeats.

**Q25. 🟡 Scheduler Agent Supervisor pattern?**
A scheduler orchestrates steps across remote services, an agent invokes each, a supervisor monitors for failures/timeouts and triggers recovery or compensation. Used for long multi-step workflows.

## 3. Back pressure & overload

**Q26. 🟢 What is back pressure?**
A mechanism for a slow consumer to signal upstream to slow down (or buffer/drop) instead of being overwhelmed — bounded queues, blocking, 429/503 responses, reactive-streams demand signalling.
Deep-dive: [../../HLD/07-asynchronism/03-back-pressure.md](../../HLD/07-asynchronism/03-back-pressure.md)

**Q27. 🟡 Why are unbounded queues dangerous?**
They hide overload: memory grows, latency increases (items wait ages, may already be useless), then OOM. Prefer bounded queues that reject early (fail fast).

**Q28. 🟡 Load shedding vs rate limiting vs throttling?**
Rate limiting: cap per-client rate (fairness). Throttling: slow down/limit usage (often per tenant or system-wide). Load shedding: drop low-priority/excess requests when the *system* is overloaded to keep serving the rest.

**Q29. 🟡 Strategies when a downstream can't keep up?**
Buffer (bounded), drop (lossy ok), block/slow producer, reject with 429/Retry-After, scale consumers, sample, prioritise critical traffic.

**Q30. 🔴 Why does retrying make overload worse (retry storm)?**
Each failure triggers N retries → offered load multiplies (e.g. 3 layers × 3 retries = 27×) just when capacity is lowest. Fix: retry budgets (≤10% extra), exponential backoff + jitter, retries at one layer only, circuit breakers, deadlines.
Deep-dive: [../../HLD/08-performance-antipatterns/02-compute-and-resource-antipatterns.md](../../HLD/08-performance-antipatterns/02-compute-and-resource-antipatterns.md)

**Q31. 🟡 What is a token bucket vs leaky bucket?**
Token bucket: tokens accrue at rate r up to capacity b; each request consumes one — allows bursts up to b. Leaky bucket: requests enter a queue drained at a fixed rate — smooths output, no bursts.

**Q32. 🟡 Your service is at 100% CPU and latency is climbing; what's the fastest protection?**
Shed load at the edge (return 503/429 for non-critical routes), enable concurrency limits (adaptive, e.g. gradient/AIMD), scale out, disable expensive features via flags — then root-cause.

## 4. Idempotency

**Q33. 🟢 What is idempotency?**
An operation that produces the same result/state whether performed once or many times. `PUT`, `DELETE` are idempotent by HTTP spec; `POST` generally isn't.
Deep-dive: [../../HLD/07-asynchronism/04-idempotent-operations.md](../../HLD/07-asynchronism/04-idempotent-operations.md)

**Q34. 🟢 Why does it matter in distributed systems?**
Networks lose responses; clients and brokers retry; so the same request may arrive twice. Without idempotency you double-charge, double-ship, double-send.

**Q35. 🟡 How do you implement idempotency keys for a payment API?**
Client sends a unique `Idempotency-Key`. Server atomically inserts (key → status/response) with a unique constraint before processing; duplicates return the stored response (or 409 if in progress). Keys expire after ~24h. Scope key to user + endpoint and hash the request body to detect misuse.
Deep-dive: [../../HLD/13-case-studies/20-payment-system.md](../../HLD/13-case-studies/20-payment-system.md)

**Q36. 🟡 Idempotent vs safe HTTP methods?**
Safe = no state change (GET, HEAD, OPTIONS). Idempotent = repeated calls leave same state (GET, PUT, DELETE, HEAD, OPTIONS). POST/PATCH not guaranteed idempotent.

**Q37. 🟡 How do you make a consumer idempotent?**
Dedupe table keyed by message ID (unique constraint), natural idempotent operations (`SET balance=X` / upserts instead of `balance += x`), conditional writes with versions, or storing processed offsets with the output transactionally.

**Q38. 🟡 Is `counter = counter + 1` idempotent? How to fix?**
No. Make it so by recording each increment's unique event ID (set insertion or dedupe table), or using absolute values with versions, or CRDT counters.

**Q39. 🔴 A payment request times out. Did it succeed? What do you do?**
Unknown outcome. Retry with the *same* idempotency key (safe), or query status by key/reference; reconcile asynchronously with the provider's ledger; never blindly create a new charge.

**Q40. 🟡 Why isn't "exactly-once" realistic?**
Two Generals problem: sender can't distinguish lost request from lost ack. So systems deliver at-least-once and make processing idempotent, achieving *effectively once* semantics.

## 5. Kafka & event streaming

**Q41. 🟢 Core Kafka concepts?**
Topics split into partitions (ordered, append-only logs), replicated across brokers (leader + ISR followers). Producers write by key/partitioner; consumer groups divide partitions among consumers; offsets track position.
Deep-dive: [../../HLD/07-asynchronism/05-kafka-and-event-streaming.md](../../HLD/07-asynchronism/05-kafka-and-event-streaming.md)

**Q42. 🟡 How does Kafka achieve high throughput?**
Sequential disk I/O, OS page cache, zero-copy (`sendfile`), batching and compression, partition-level parallelism, and a simple log abstraction.

**Q43. 🟡 How many consumers can usefully read a topic with 12 partitions in one group?**
12; extra consumers sit idle (one partition → one consumer within a group). Scale beyond that by adding partitions (note: breaks key→partition mapping for existing keys).

**Q44. 🟡 What are consumer group rebalances and why do they hurt?**
When members join/leave, partitions are reassigned; consumption pauses ("stop-the-world" in eager protocol). Reduce via cooperative-sticky assignor, static membership, tuned `session.timeout.ms`/`max.poll.interval.ms`.

**Q45. 🟡 What is ISR and `acks=all` + `min.insync.replicas`?**
ISR = replicas caught up with leader. `acks=all` waits for all ISR; with `min.insync.replicas=2` and RF=3 the system tolerates one broker loss with no data loss and rejects writes if fewer than 2 in sync (favouring consistency).

**Q46. 🟡 Log compaction?**
Retention that keeps only the latest record per key (tombstones delete), making a topic a changelog/materialised KV state — used for CDC tables, configs, Kafka Streams state restore.

**Q47. 🟡 How does Kafka guarantee ordering?**
Within a partition only. Use a key (e.g. `user_id`) so related events land in the same partition. Enable idempotent producer (`max.in.flight` ≤5) to preserve order during retries.

**Q48. 🔴 Consumer lag is growing on one partition only. Why?**
Hot key (skew) sending most traffic to that partition, a poison message stuck retrying, a slow consumer instance/GC, or large messages. Fix with better partitioning (salting), DLQ for poison pill, parallelism inside consumer keyed by sub-key.

**Q49. 🟡 Kafka vs a database as the system of record?**
Kafka is a log, not a query engine; good as an event backbone and durable stream; poor for ad-hoc queries/point lookups. Event sourcing uses Kafka as the source of truth but still needs read models.

**Q50. 🟡 Event sourcing and CQRS in a nutshell?**
Event sourcing: store immutable events as the source of truth; state = fold(events). CQRS: separate write model from optimised read models, updated asynchronously. Gains: audit, replay, scalable reads. Costs: eventual consistency, schema evolution, complexity.
Deep-dive: [../../HLD/10-cloud-design-patterns/02-data-management-patterns.md](../../HLD/10-cloud-design-patterns/02-data-management-patterns.md)

**Q51. 🟡 Pub/Sub fan-out design: 1 event, 5 subscribers with different speeds?**
Use independent subscriptions/consumer groups so each has its own offset/queue; slow subscribers don't block others; per-subscriber DLQ and retention; schema registry for contracts.

**Q52. 🟡 Stream vs batch processing?**
Batch: bounded data, high throughput, higher latency (Spark, nightly). Stream: unbounded, low latency, windows/watermarks (Flink, Kafka Streams). Lambda vs Kappa architecture combine/unify.

**Q53. 🔴 What are watermarks and late events?**
Watermark = heuristic "no events with time < T expected anymore"; it decides when event-time windows close. Late events beyond allowed lateness are dropped, sent to side output, or trigger updates.

## 6. Consensus: Paxos/Raft

**Q54. 🟢 What problem does consensus solve?**
Getting multiple nodes to agree on a single value/sequence (leader, log entry) despite crashes and message delay. Basis for replicated state machines (etcd, Consul, ZooKeeper's ZAB, Spanner).
Deep-dive: [../../HLD/12-distributed-systems-advanced/01-consensus-paxos-raft.md](../../HLD/12-distributed-systems-advanced/01-consensus-paxos-raft.md)

**Q55. 🟡 Explain Raft in 30 seconds.**
Nodes are follower/candidate/leader. Leader election via randomized timeouts and majority votes per term. Leader replicates log entries; an entry is committed once stored on a majority; followers apply committed entries in order. Safety: only candidates with up-to-date logs can win.

**Q56. 🟡 Why odd cluster sizes (3, 5)?**
A majority quorum is ⌊n/2⌋+1. 3 nodes tolerate 1 failure, 4 also tolerate only 1 (no gain), 5 tolerate 2. Larger clusters = slower writes (more acks), so 3–5 typical.

**Q57. 🟡 What happens in Raft when the leader fails?**
Followers time out (randomised 150–300 ms-ish), a follower becomes candidate in a new term, requests votes; wins with majority, becomes leader and replicates; the old leader on return sees a higher term and steps down.

**Q58. 🔴 How does Raft avoid split votes and stale leaders?**
Randomised election timeouts break symmetry; terms act as logical clocks — nodes reject messages from lower terms; leader must contact a majority to commit, so a partitioned old leader can't commit.

**Q59. 🔴 Paxos vs Raft?**
Same fault model (crash, async network, majority). Paxos: single-decree basic form, multi-Paxos is under-specified and hard to implement. Raft: designed for understandability with explicit leader, log replication, membership changes.

**Q60. 🟡 Leader election use cases in system design?**
Single writer for a partition, cron/scheduler singleton, primary DB selection, cache warmer. Implement via ZooKeeper/etcd lease or Raft; protect with fencing tokens.
Deep-dive: [../../HLD/10-cloud-design-patterns/01-design-and-implementation-patterns.md](../../HLD/10-cloud-design-patterns/01-design-and-implementation-patterns.md)

**Q61. 🟡 ZooKeeper vs etcd vs Consul?**
All provide a consistent small KV store with watches/leases. ZooKeeper (ZAB, Java; Kafka legacy/Hadoop), etcd (Raft, Go; Kubernetes), Consul (Raft + gossip, service discovery/health built in).

## 7. Distributed transactions & sagas

**Q62. 🟢 2PC vs Saga?**
2PC: atomic commit with locks held through prepare; blocking, low availability, but strong atomicity. Saga: sequence of local transactions, each with a compensating action on failure; eventual consistency, no global locks, scalable.
Deep-dive: [../../HLD/12-distributed-systems-advanced/02-distributed-transactions-saga-2pc.md](../../HLD/12-distributed-systems-advanced/02-distributed-transactions-saga-2pc.md)

**Q63. 🟡 Choreography vs orchestration sagas?**
Choreography: services react to each other's events — decoupled but hard to see/debug the whole flow, cyclic dependencies. Orchestration: central coordinator drives steps — clear flow and error handling, but coordinator becomes a component to build/scale.

**Q64. 🟡 Design the saga for "book trip: flight + hotel + payment".**
Reserve flight → reserve hotel → charge payment. If payment fails: cancel hotel, cancel flight (compensations). Each step idempotent with a saga ID; persist saga state; "pending" states visible to users; compensation retried until success.

**Q65. 🟡 What if a compensating transaction itself fails?**
Retry with backoff (compensations must be idempotent and retriable), escalate to DLQ/manual intervention; design compensations to be always possible (semantic undo, e.g. refund rather than delete).
Deep-dive: [../../HLD/11-reliability-resiliency-security/02-resiliency-patterns.md](../../HLD/11-reliability-resiliency-security/02-resiliency-patterns.md)

**Q66. 🔴 Sagas lack isolation. What anomalies and countermeasures?**
Dirty reads of in-flight state, lost updates. Countermeasures: semantic locks (PENDING flags), commutative updates, pessimistic view (order of steps), re-reading values, versioning.

## 8. Time, clocks & ordering

**Q67. 🟡 Why can't you trust wall-clock time across machines?**
Clock skew/drift (NTP accuracy ms to 100s of ms), leap seconds, VM pauses, backwards jumps. Using timestamps to order events or for LWW can silently lose writes.
Deep-dive: [../../HLD/12-distributed-systems-advanced/03-time-clocks-and-ordering.md](../../HLD/12-distributed-systems-advanced/03-time-clocks-and-ordering.md)

**Q68. 🟡 Lamport clock rules?**
Each node keeps counter L; increment before each local event; attach L on messages; on receive set L = max(L, received)+1. Guarantees: if a→b then L(a)<L(b) (not the converse).

**Q69. 🟡 Vector clocks vs Lamport clocks?**
Vector clocks (one counter per node) can detect concurrency (neither dominates) as well as causality; Lamport can't. Cost: size grows with nodes (prune/dotted version vectors).

**Q70. 🟡 What are Hybrid Logical Clocks?**
Combine physical time with a logical counter: close to wall-clock for human use/ordering but monotonic and causal. Used by CockroachDB, MongoDB.

**Q71. 🔴 What is TrueTime?**
Google's API returning a time *interval* [earliest, latest] bounded by GPS/atomic clocks (~ms). Spanner waits out the uncertainty ("commit wait") to guarantee external consistency.

**Q72. 🟡 Total order vs partial order vs causal order?**
Total: all events ordered the same by everyone (consensus/atomic broadcast). Partial/causal: only cause-effect pairs ordered; concurrent events unordered. Causal is cheaper and often enough.

**Q73. 🟡 Why do leases require clock assumptions, and how do fencing tokens help?**
A lease holder may pause (GC) past expiry and still act. Fencing token: monotonically increasing number issued with each lock grant; the storage service rejects writes with a lower token — correctness without trusting clocks.

## 9. Probabilistic data structures

**Q74. 🟢 What's a Bloom filter and where is it used?**
Bit array + k hash functions; answers "definitely not present" or "possibly present". No false negatives, tunable false positives, no deletes (counting variant allows). Uses: avoid disk lookups in LSM trees, cache-penetration guard, crawler URL-seen, unique username check.
Deep-dive: [../../HLD/12-distributed-systems-advanced/04-probabilistic-data-structures.md](../../HLD/12-distributed-systems-advanced/04-probabilistic-data-structures.md)

**Q75. 🟡 How to size a Bloom filter?**
For n items and false-positive rate p: bits m ≈ −n·ln p / (ln 2)² (≈ 9.6 bits/item for 1%) and k ≈ (m/n)·ln 2 (≈ 7). 1 B items at 1% ≈ 1.2 GB.

**Q76. 🟡 HyperLogLog?**
Estimates cardinality (count distinct) with ~12 KB and ~0.8% error using the max leading-zero run of hashed values; mergeable. Redis `PFADD/PFCOUNT`. Use for unique visitors.

**Q77. 🟡 Count-Min Sketch?**
2-D counter array with d hash rows; increment on add, take the min across rows to estimate frequency (overestimates only). Use: heavy hitters/Top-K trending, rate limiting approximations.
Deep-dive: [../../HLD/13-case-studies/30-top-k-trending.md](../../HLD/13-case-studies/30-top-k-trending.md)

**Q78. 🟡 Merkle tree?**
Hash tree where each node = hash of children; compare roots to find differing ranges in O(log n). Used in Dynamo/Cassandra anti-entropy, Git, blockchains, S3-like sync.

**Q79. 🟡 Trie — uses in system design?**
Prefix search/autocomplete, IP routing (radix), dictionary. Store top-K per node to serve typeahead quickly.
Deep-dive: [../../HLD/13-case-studies/08-autocomplete-typeahead.md](../../HLD/13-case-studies/08-autocomplete-typeahead.md)

## 10. Locks, IDs, gossip, CRDT, CDC

**Q80. 🟡 How do you build a distributed lock?**
Options: Redis `SET NX PX` with token; ZooKeeper ephemeral sequential nodes; etcd leases; DB row lock/advisory lock. Always include TTL, owner token, safe release, and fencing tokens for correctness-critical uses.
Deep-dive: [../../HLD/12-distributed-systems-advanced/05-distributed-locking-and-id-generation.md](../../HLD/12-distributed-systems-advanced/05-distributed-locking-and-id-generation.md)

**Q81. 🔴 The Redlock debate in two lines?**
Antirez: acquiring locks on a majority of 5 independent Redis nodes is safe enough. Kleppmann: it relies on bounded clock/pause assumptions; for correctness use a consensus system with fencing tokens; Redlock fine only for efficiency (best-effort) locks.

**Q82. 🟡 Snowflake ID layout?**
64 bits: 1 unused + 41 bits timestamp (ms since custom epoch, ~69 yr) + 10 bits machine/datacenter + 12 bits sequence (4096 IDs/ms/node). Time-sortable, unique without coordination.
Deep-dive: [../../HLD/13-case-studies/06-unique-id-generator.md](../../HLD/13-case-studies/06-unique-id-generator.md)

**Q83. 🟡 UUID v4 vs ULID vs Snowflake?**
UUIDv4: 128-bit random, no coordination, but not sortable → index fragmentation. ULID/UUIDv7: time-ordered, good index locality. Snowflake: 64-bit, compact, needs worker-ID assignment. Clock going backwards must be handled.

**Q84. 🟡 Gossip protocol?**
Each node periodically shares state with random peers; information spreads epidemic-style in O(log N) rounds. Used for membership/failure detection (Cassandra, Consul/SWIM), scalable and fault-tolerant but eventually consistent.

**Q85. 🟡 Hinted handoff and anti-entropy?**
Hinted handoff: when a replica is down, another node stores the write hint and replays it later. Anti-entropy: background reconciliation (Merkle trees) repairs divergence. Both support high availability in leaderless stores.

**Q86. 🟡 What are CRDTs?**
Conflict-free Replicated Data Types whose merge is commutative, associative, idempotent, so replicas converge without coordination. Examples: G-Counter, PN-Counter, OR-Set, LWW-Register, sequence CRDTs for collaborative editing.

**Q87. 🟡 CDC — what and why?**
Change Data Capture streams row-level changes from the DB log (Debezium) to consumers: cache invalidation, search indexing, replication to warehouse, outbox relay — without dual writes.

## 11. Reliability, resiliency & HA patterns

**Q88. 🟢 Circuit breaker — how does it work?**
States: Closed (calls pass; count failures) → Open (fail fast for a cool-down) → Half-Open (allow a few trial calls; success closes, failure re-opens). Prevents cascading failure and gives the dependency time to recover.
Deep-dive: [../../HLD/11-reliability-resiliency-security/02-resiliency-patterns.md](../../HLD/11-reliability-resiliency-security/02-resiliency-patterns.md)

**Q89. 🟢 Retry pattern — rules of thumb?**
Retry only transient/idempotent failures, exponential backoff with jitter (e.g. 100 ms·2ⁿ ± random), cap attempts and total deadline, respect `Retry-After`, avoid retries at multiple layers.

**Q90. 🟡 Bulkhead pattern?**
Isolate resources (thread pools, connection pools, queues, or separate instances) per dependency/tenant so one failing/slow part can't exhaust shared capacity — like ship compartments.

**Q91. 🟡 Timeouts — how to choose?**
Based on downstream p99–p99.9 plus margin, and shorter than caller's deadline. Propagate remaining deadline. No timeout = hung threads = cascading failure.

**Q92. 🟡 Graceful degradation examples?**
Serve cached/stale data, hide recommendations, switch to read-only mode, default responses, queue writes for later. Decide per feature what's critical vs optional.

**Q93. 🟡 Health Endpoint Monitoring: liveness vs readiness?**
Liveness: is the process stuck? restart if not. Readiness: can it serve traffic now (dependencies warmed)? remove from LB if not. Don't make liveness depend on downstream deps, or you restart-loop during an outage.
Deep-dive: [../../HLD/11-reliability-resiliency-security/01-high-availability-patterns.md](../../HLD/11-reliability-resiliency-security/01-high-availability-patterns.md)

**Q94. 🟡 Deployment stamps / cells / geodes?**
Deployment stamps: replicate full self-contained units (cells) per region/tenant group — blast radius limited, scale by adding stamps. Geodes: geographically distributed nodes each able to serve any request with replicated data.

**Q95. 🟡 Blue/green vs canary vs rolling deploy?**
Blue/green: switch traffic between two full environments (fast rollback, double cost). Canary: route a small % to the new version and watch metrics. Rolling: replace instances gradually (cheap, mixed versions for a while).

**Q96. 🔴 Walk through a cascading failure and how to stop it.**
DB slows → request threads pile up → app exhausts pools → LB health fails → traffic shifts to fewer nodes → they overload → clients retry → full outage. Stop it with timeouts, bulkheads, circuit breakers, load shedding, retry budgets, bounded queues, and autoscale with caps.

**Q97. 🟡 Chaos engineering — what/why?**
Deliberately inject failures (kill instances, add latency, drop AZ) in a controlled manner to verify resilience before real incidents (Netflix Chaos Monkey, Gremlin). Start with hypothesis + small blast radius.

**Q98. 🟡 Throttling pattern vs queue-based load leveling?**
Throttling rejects/limits excess to protect the service (immediate feedback). QBLL buffers the excess for later processing (delayed but accepted). Choose by whether work can wait.

**Q99. 🟡 Compensating Transaction pattern?**
Undo the effect of earlier steps in an eventually consistent workflow with semantically opposite operations (refund, release inventory). Must be idempotent and retryable.

**Q100. 🟡 How do you design a multi-region active-active system?**
Route by geo; each region serves local reads and writes; partition data ownership (home region per user) or use conflict-free/last-writer data; replicate asynchronously; handle failover by shifting traffic; test region evacuation. Costs: conflicts, cross-region latency for global invariants.
