# Design a Distributed Lock Service (Chubby / ZooKeeper / etcd-style)

> **Difficulty:** Hard · **Frequently reported at:** Google, Amazon, Uber, Databricks, Confluent, Stripe (a common senior/staff "design a distributed lock / coordination service" prompt; also a frequent deep-dive inside other designs) · **Time budget:** 45 min
> **Roadmap topics exercised:** [Distributed locking & ID generation](../12-distributed-systems-advanced/05-distributed-locking-and-id-generation.md), [Consensus (Paxos/Raft)](../12-distributed-systems-advanced/01-consensus-paxos-raft.md), [Time, clocks & ordering](../12-distributed-systems-advanced/03-time-clocks-and-ordering.md), [Leader election](../10-cloud-design-patterns/01-design-and-implementation-patterns.md), [Replication](../05-databases/03-replication.md), [CAP](../02-cap-consistency-availability/01-cap-theorem.md)

## 1. Problem statement & clarifying questions

Design a **highly available service that lets distributed clients acquire mutual-exclusion locks** on named resources — used for leader election, singleton jobs, resource ownership, and protecting shared state — and that remains **safe** even under client crashes, GC pauses, network partitions and clock drift.

**Ask:**
- *Purpose:* **efficiency** locks (avoid duplicate work; occasional double-run is OK) vs **correctness** locks (protect shared data; double-holder is a bug)? This decides everything. (assume we must support correctness)
- *Semantics:* exclusive only, or shared/read-write? reentrant? fair (FIFO)? blocking `lock()` vs `tryLock()`?
- *Lifetime:* leases with TTL (auto-release on crash)? max hold time?
- *Scale:* number of locks, ops/s, clients? (coordination service, not a data plane: ~10–100k ops/s, ~1M ephemeral locks/watches)
- *Latency:* acquire p99 < 10–50 ms in a region; cross-region?
- *Consistency:* linearizable lock state; availability may be sacrificed in a minority partition (CP).
- *What do guarded resources support?* Can the protected resource check **fencing tokens**? (key for safety)

## 2. Requirements

**Functional**
1. `acquire(lockName, ttl, owner)` → success + **lease** + **fencing token**; or fail/wait.
2. `release(lockName, token)`; auto-release on lease expiry.
3. `renew/heartbeat(lease)`; keepalive sessions.
4. Optional: wait queue / fairness, watch for lock release, read-write locks, lock listing, force-unlock (admin).
5. Leader election & membership built on same primitives (ephemeral nodes / keys).

**Non-functional**
| Property | Target |
|---|---|
| **Safety (mutual exclusion)** | At most one *valid* holder at any logical time; stale holders must be rejected by the resource (fencing) |
| **Liveness** | A crashed holder's lock is eventually released (lease expiry) → no deadlock forever |
| Availability | Service available while a **majority** of replicas is up (CP) |
| Latency | Acquire/release p99 low-ms (in-region) — one consensus round |
| Fault tolerance | Tolerate f failures with 2f+1 nodes (3 → 1, 5 → 2) |
| Scalability | Reads scale via followers (with care); writes bounded by leader |
| Durability | Lock state & token counter survive restarts (replicated log) |

## 3. Capacity estimation

```
Clients                      = 100k service instances ; each holds 1–2 sessions
Locks (names)                = 1M active ; avg 100 B state → 100 MB (fits in RAM on every replica)
Acquire/release ops          = 20k/s steady; 100k/s bursts (leader-election storms after a failure)
Heartbeats (keepalive)       = 100k sessions / 5 s interval = 20k/s (cheap, served by leader; use session multiplexing)
Watches                      = up to 1M outstanding watch registrations (memory per watch ~ 200 B → 200 MB)
Raft write path              = each write = 1 leader append + fsync + replicate to majority + commit → ~1–5 ms in-region (fsync dominated); batching → 20–50k writes/s per cluster (etcd benchmarks: ~10–30k writes/s)
Cluster size                 = 3 or 5 nodes (more nodes = slower writes; reads/watch can be served by followers)
Storage                      = snapshot (≈ memory size ~ 100s MB–GB) + WAL; compaction regularly
Bandwidth                    = 100k ops/s × 200 B ≈ 20 MB/s — trivial
```
Observation: **Data is tiny, correctness is everything.** A coordination service is deliberately small, strongly consistent, memory-resident, and *not* scaled by sharding — you run several independent clusters (per region / per domain) instead.

## 4. API design

```http
# Session / lease (Chubby / etcd style)
POST /v1/sessions                 { "ttlSec": 10 }                                → { sessionId, leaseId, expiresAt }
POST /v1/sessions/{id}/keepalive                                                   → { expiresAt }          (client lib: every ttl/3)
DELETE /v1/sessions/{id}                                                           → releases all locks held by session

# Locks
POST /v1/locks/{name}/acquire     { "sessionId":"s_1", "mode":"EXCLUSIVE|SHARED", "wait":"NONE|BLOCK", "timeoutMs": 5000 }
→ 200 { "acquired": true,  "fencingToken": 41872, "lockVersion": 7 }
→ 409 { "acquired": false, "holder": "s_9", "retryAfterMs": 200 }
POST /v1/locks/{name}/release     { "sessionId":"s_1", "fencingToken":41872 }       → 200 (idempotent)
GET  /v1/locks/{name}                                                               → { holder, token, expiresAt, waiters:[...] }
GET  /v1/locks/{name}/watch?index=7   (long poll / gRPC stream)                     → event when lock state changes

# Lower-level KV (ZooKeeper / etcd-style primitives the recipes use)
PUT /v1/kv/{key}  { value, leaseId, prevRevision? }    → compare-and-set; txn: If(createRevision(key)==0).Then(Put).Else(Get)
```
**Client contract:** every successful acquire returns a **monotonically increasing fencing token**. Clients must pass the token to any resource they mutate under the lock (DB, storage, queue), and the *resource* rejects any request carrying a token lower than one it has already seen. See deep dive 7.2.

## 5. Data model

State machine replicated by consensus (every replica holds the full state):

```text
LockTable:    name → { holderSession, mode, fencingToken, acquiredRevision, waiters[] (queue of session+seq) }
SessionTable: sessionId → { clientId, ttl, expiresAtLogicalTime, ownedLocks[], ephemeralKeys[] }
TokenCounter: global (or per-lock) monotonically increasing int, advanced only through the Raft log
KV tree (ZooKeeper znodes / etcd keys): path → { value, version, createRevision, modRevision, lease?, ephemeral?, sequential? }
WatchTable:   (path/prefix, revision) → subscribers
Raft log + snapshots on disk (WAL + periodic snapshot + compaction)
```
**Why fencing token = Raft log index / etcd `modRevision` / ZooKeeper `zxid`:** it is already a globally ordered, strictly increasing number that every replica agrees on → free fencing token. In etcd, use `lock key's CreateRevision`; in ZooKeeper, the sequential node number or `czxid`.

**Partitioning:** none inside a cluster (single Raft group = linearizable). Scale by **namespacing across independent clusters** (e.g., per-region, per-team) — locks never need cross-cluster atomicity.

## 6. High-level architecture

```mermaid
flowchart TB
  subgraph Clients
    C1[Client A: holds lock, token=41]
    C2[Client B: waits / retries]
    C3[Client C: leader candidate]
  end
  subgraph LockCluster["Lock service cluster (Raft group, 3-5 nodes)"]
    L[Leader: serializes writes]
    F1[Follower 1]
    F2[Follower 2]
    L -->|AppendEntries| F1
    L -->|AppendEntries| F2
  end
  C1 -->|"acquire / keepalive (via leader)"| L
  C2 -->|acquire / watch| F1
  C3 -->|session keepalive| L
  C1 -->|"write(data, token=41)"| RES[(Protected resource: DB / storage)]
  C2 -.->|"stale write token=40 -> REJECTED"| RES
  RES -->|"remembers max token seen"| RES
```

**Acquire flow:** client → leader (followers redirect) → leader appends `AcquireLock(name, session)` to the Raft log → committed by majority → state machine checks: lock free? (or holder's session expired?) → assign `fencingToken = log index` → return to client. If held: queue as waiter (or fail), client **watches** the lock's key and retries on release event (avoids polling).

**Expiry flow:** leader tracks session deadlines using **its own monotonic clock** (and replicates "expire session S" as a log entry so all replicas agree); on expiry → release all locks, wake the first waiter. Followers never expire on their own clocks.

## 7. Deep dives

### 7.1 Lease-based locks: why TTLs, and why they are not enough

**Why leases.** A lock with no expiry deadlocks forever if the holder crashes. A **lease** = lock valid for TTL; holder must renew (**keepalive**) before expiry; if it dies/partitions, the lock auto-releases. In Chubby/etcd the lease belongs to a **session**; locks/ephemeral nodes are tied to it.

**Timing rules**
- Client renews every `TTL/3` (tolerate 2 lost heartbeats); considers lock lost if it can't renew within `TTL − safetyMargin` and **stops working immediately** ("jeopardy" state in Chubby: client library tells app lease is uncertain; grace period then session expiry).
- Server measures TTL on its **monotonic** clock, started when it *receives* the keepalive; client measures conservatively from when it *sent* it, and assumes max clock-drift rate ε → client's view of expiry is earlier than server's.
- Choose TTL: too short → spurious expiry on GC/network blips (lock churn); too long → slow recovery after crash. Typical 5–30 s; leader election commonly 10–15 s.

**The fundamental problem (Kleppmann):**
```mermaid
sequenceDiagram
  participant A as Client A
  participant L as Lock service
  participant R as Resource (storage)
  participant B as Client B
  A->>L: acquire -> OK (lease 10s)
  Note over A: long GC pause / VM freeze / network stall (> 10s)
  L->>L: lease expires, release lock
  B->>L: acquire -> OK (token 42)
  B->>R: write (token 42) OK
  Note over A: pause ends, A still believes it holds the lock
  A->>R: write (stale) ... CORRUPTS DATA unless fenced
```
No amount of clever timing in the lock service fixes this; the holder cannot know it paused. **Leases alone provide liveness, not safety.** Safety requires **fencing**.

### 7.2 Fencing tokens (the real safety mechanism)

- Every grant returns a number that **only increases** (per lock name or globally).
- Client attaches token to every operation on the protected resource.
- Resource (or its gateway) stores `maxTokenSeen` and **rejects** requests with `token < maxTokenSeen` (and for single-writer semantics may reject `==` from a different owner).
- Sequence above: B writes with token 42; later A's write carries token 41 → rejected. Mutual exclusion is enforced **at the resource**, which is the only place with the authority to enforce it.

```sql
-- storage-side fencing with a conditional write (works in any DB)
UPDATE accounts SET balance = :new, fence_token = :tok
 WHERE id = :id AND fence_token <= :tok;           -- 0 rows → stale holder, reject
-- object stores: use conditional PUT (If-Match / generation precondition) with the token embedded in the object's metadata
-- Kafka: epochs/producer fencing; HDFS/Chubby: sequencer checked by file servers
```
**When you can't fence the resource** (third-party API, email, non-transactional side effect): you can only reduce, not eliminate, double execution → make the action idempotent ([idempotent operations](../07-asynchronism/04-idempotent-operations.md)) and treat the lock as an *efficiency* optimisation.

**Chubby's variant:** lock holder obtains a **sequencer** (lock name + mode + generation); passes it to servers, which verify with Chubby or cache validity. Alternative cheap variant: *lock-delay* — after a session is lost, Chubby holds the lock unavailable for a delay (default 1 min) so a delayed old-holder request is unlikely to collide.

### 7.3 Making the lock service itself consistent & available: Raft / ZooKeeper (Zab) / etcd

- **Single-node Redis/DB lock = single point of failure**; failover of async-replicated Redis can **lose** a held lock (replica promoted without the key) → two holders. A **consensus-replicated state machine** gives linearizability: a lock grant is committed on a majority before ack.
- **Raft recap** (see [consensus](../12-distributed-systems-advanced/01-consensus-paxos-raft.md)): leader election via terms and randomized timeouts; log replication with `AppendEntries`; commit when stored on majority; read linearizability via **ReadIndex / lease reads** (leader confirms leadership with a heartbeat round) or by routing reads through the log; snapshots + log compaction. **ZooKeeper** uses **Zab** (atomic broadcast, similar properties); **Chubby** uses Paxos; **etcd/Consul** use Raft.
- **Quorum math:** `2f+1` nodes tolerate `f` failures; 3 nodes → 1; 5 nodes → 2. More nodes ≠ more throughput (every write waits for majority); odd sizes; spread across 3 AZs (5 nodes: 2-2-1) so one AZ loss keeps quorum.
- **CAP stance:** CP. Minority partition → no leader → lock operations fail/blocked (clients treat "unknown" as *not holding the lock* after TTL). Majority side proceeds.
- **Client sessions survive leader failover:** sessions/leases are in the replicated state; new leader **extends** all session deadlines by a grace period on takeover (Chubby/ZK/etcd all do something like this) to avoid mass expiry during election.
- **Ephemeral nodes (ZooKeeper):** znode tied to a session auto-deleted at expiry — basis for locks/leader election.

**ZooKeeper lock recipe (herd-effect-free):**
1. Client creates **ephemeral sequential** node `/locks/orders/lock-` → gets `lock-0000000017`.
2. `getChildren(/locks/orders)`; if my node has the **lowest** sequence → I hold the lock.
3. Else `exists(watch)` on the **immediate predecessor** node only (not the parent) → wake exactly one waiter when it disappears (no thundering herd) → recheck.
4. Release = delete my node (or session expiry deletes it). The **sequence number** (or `czxid`) is the fencing token. Gives FIFO fairness.

**etcd lock:** `lease = grant(ttl)`; `txn(If(createRevision(key)==0).Then(put(key, owner, lease)).Else(get(key)))` — or `concurrency.Mutex` using prefix + `CreateRevision` ordering (same wait-on-predecessor approach); the revision = fencing token; `keepalive(lease)` in background.

**Leader election** = lock on a well-known key where the holder is the leader; epoch/token = term number; followers watch the key. (Kubernetes controller-manager leader election uses lease objects in etcd.)

### 7.4 Redis locks and the Redlock debate

**Single-instance Redis lock (efficiency-grade):**
```text
SET lock:{name} {random-owner-id} NX PX 30000        # acquire; random id so only the owner can release
-- release with Lua (compare-and-delete), never plain DEL:
if redis.call("get", KEYS[1]) == ARGV[1] then return redis.call("del", KEYS[1]) else return 0 end
```
Failure modes: single node dies → lock service down or (with async replica failover) **lock lost/duplicated**; TTL expiry during holder pause → two holders; no fencing token (no monotonic counter unless you add `INCR`, but not tied to consensus).

**Redlock (antirez):** acquire the same key with TTL on **N=5 independent** Redis masters; lock held if ≥ 3 acquired within a time much smaller than TTL; validity = TTL − elapsed − clock-drift allowance; release on all. Aim: fault tolerance without consensus.

**The debate (Martin Kleppmann, 2016 vs. Salvatore Sanfilippo):**
| Point | Kleppmann's critique | antirez's response |
|---|---|---|
| Safety under process pauses | Any lease-based lock without fencing is unsafe; Redlock has no fencing tokens (no monotonic token) | Pauses between acquire and use can be handled by checking validity after the work; fencing is application-level |
| Timing assumptions | Redlock assumes bounded network delay, process pauses, and clock drift — breaks with NTP jumps/clock steps (**asynchronous system with unreliable clocks**) | Redlock tolerates bounded drift; uses monotonic time in implementations; real systems have bounded behaviour |
| Right tool | For *efficiency*: single Redis is enough (Redlock heavier). For *correctness*: use a consensus system (ZooKeeper/etcd) + fencing tokens | Redlock offers better guarantees than single-instance; adequate for many uses |
**Practical summary for interviews:** *Redis (single or Redlock) is fine when a rare double-holder is harmless (dedupe work, rate limits, cache warmers); when double-holder = data corruption, use a consensus-backed lock plus fencing tokens validated by the resource.* Show you understand both sides.

### 7.5 Alternative lock implementations (brief)

| Mechanism | Safety | Notes |
|---|---|---|
| DB row lock / `SELECT ... FOR UPDATE` | Strong within one DB | Holding txn across network calls is dangerous; good for protecting DB rows |
| DB lease row (`UPDATE lock SET owner=?, expires=? WHERE name=? AND (owner IS NULL OR expires<now())`) | Linearizable if primary single leader | Simple, durable; fencing via `version` column incremented per grant; polling cost |
| Postgres advisory locks | Per-session; released on disconnect | Single DB scope |
| ZooKeeper / etcd / Consul | Strong (consensus) | Preferred for coordination; ops overhead |
| Redis single / Redlock | Weak / debated | Efficiency locks |
| Cloud: DynamoDB conditional writes + TTL (lock client), S3 conditional writes | Strong per item | Serverless-friendly; fencing via version attribute |
| Optimistic concurrency (CAS/version) | **No lock at all** | Often the better design: avoid distributed locks by making updates conditional |

**Design advice:** *prefer to eliminate the lock* — idempotency, CAS on versions, partitioned ownership (each key has one owner via consistent hashing + epochs), single-writer queues.

### 7.6 Fairness, wait queues, read-write locks, reentrancy
- **Fairness (FIFO):** waiters queue by sequence number (ZK) or by `createRevision` (etcd); only the head proceeds → no starvation; unfair (barging) gives higher throughput.
- **Shared/exclusive:** readers create `read-` sequential nodes; a reader holds if no `write-` node precedes it; writers wait for all earlier nodes (ZK read/write lock recipe). Beware writer starvation.
- **Reentrancy:** lock record stores `(owner, holdCount)`; same owner reacquire increments count; requires stable owner identity (not thread id across processes).
- **Timeouts & deadlock:** `tryLock(timeout)` + lease expiry prevents infinite wait; cycle detection is not provided by the service — impose global lock ordering in clients.

## 8. Scaling, bottlenecks & failure modes

| Failure / risk | Impact | Mitigation |
|---|---|---|
| Lock-service leader crash | Writes stall until new election (~sub-second to seconds) | Raft randomized timeouts; session grace extension on new leader; clients retry with backoff |
| Network partition: client cut off, lock service fine | Lease expires; client must stop | Client-side lease timer with safety margin; fencing tokens at resource |
| Lock-service minority partition | No quorum → ops fail | CP by design; clients fail closed (do not proceed without lock) |
| Client GC pause / VM freeze longer than TTL | Zombie holder acts | **Fencing tokens** (resource rejects stale), shorter critical sections, check lease before commit |
| Clock jump (NTP step) | Premature/late expiry | Use monotonic clocks for TTLs; leader-only expiry decision replicated via log |
| Thundering herd on release | Spike on lock service | Wait-on-predecessor watches; randomized backoff; jitter |
| Leader-election storm after outage | 100k clients renew at once | Jittered reconnect, session multiplexing, rate limit, bigger TTL, grace period |
| Too many watches / sessions | Memory & CPU on leader | Quotas per client, session multiplexing, tune heartbeat intervals |
| Large values/keys abuse | Raft log bloat | Value size limits (≤1 MB; typically ~KB), quotas, don't use as a database |
| Slow disk fsync | Write latency spikes | Dedicated SSD for WAL, avoid co-location with noisy workloads |
| Snapshot/compaction pauses | Latency blips | Incremental snapshots, tune thresholds |
| Split brain from misconfig | Two leaders | Strict quorum config, static membership checks, fencing via term/epoch |
| Cross-region latency | Slow acquire | Run regional clusters; global locks only when necessary (accept 100ms+ commits), or hierarchical locking |

**10×:** can't shard one Raft group for linearizable locks → run multiple clusters by namespace, push heavy read traffic to followers (serializable reads for non-critical data), batch keepalives, reduce lock granularity/frequency (prefer leader-based single-writer designs).

## 9. Trade-offs & alternatives

| Decision | A | B | Pick |
|---|---|---|---|
| Lock backing store | Redis | Consensus store (ZK/etcd) | Consensus for correctness; Redis for efficiency |
| Safety mechanism | TTL only | TTL + fencing tokens | Always fencing when resource can check |
| Consistency | AP (always grant) | CP (majority) | CP; fail closed |
| Lease clock | Wall clock | Monotonic + drift margin | Monotonic |
| Cluster size | 3 | 5 (7) | 3 for small; 5 across 3 AZs for prod |
| Waiting | Poll | Watch (event) | Watch on predecessor |
| Fairness | FIFO | Barging | FIFO for correctness/starvation-free; barging for throughput |
| Granularity | Coarse (one big lock) | Fine-grained | Fine-grained; but beware lock count/watches |
| Alternative | Distributed lock | Optimistic CAS / single-writer ownership | Prefer CAS/ownership; lock as last resort |

## 10. Follow-up questions (with answers)

1. **Why isn't a TTL lock enough?** A paused holder resumes after its lease expired and acts as if it still owns the lock. Leases give liveness; safety requires fencing tokens verified by the resource.
2. **What is a fencing token and where does it come from?** A monotonically increasing number issued with each grant (Raft log index / etcd revision / ZK zxid or sequential number). The protected resource rejects operations bearing a lower token than it has seen.
3. **Is Redlock safe?** Debated: it relies on bounded delays/drift and lacks fencing tokens; Kleppmann advises consensus-based locks + fencing for correctness, and a single Redis for efficiency. State assumptions explicitly.
4. **How does ZooKeeper avoid the thundering herd?** Ephemeral-sequential nodes; each waiter watches only its immediate predecessor, so only one client wakes per release.
5. **What if the lock service loses quorum?** Lock operations unavailable (CP). Clients must not assume they hold the lock beyond their lease; they stop critical work and retry. Resource-level fencing still protects data.
6. **How do you implement leader election with this service?** All candidates try to acquire/create an ephemeral key under a lease; holder is leader with epoch = token; others watch; on leader loss, a new election occurs; leaders must stop acting when their lease/session is in doubt.
7. **How do you choose the TTL?** Balance failover time vs false expirations: TTL ≈ 5–10× max expected pause/jitter, heartbeat at TTL/3; measure p99.9 GC/network stalls; shorter for rapid failover, longer for stability.
8. **Why not use the application's database for locks?** You can (lease row with conditional UPDATE + version fencing) when the DB is already the resource; but it adds polling, and DB failover/replication lag semantics matter; a dedicated coordination service handles watches and sessions better.
9. **Read-write locks?** Sequential nodes labeled read/write; readers hold unless an earlier writer exists; writers wait for all earlier nodes; watch the nearest conflicting predecessor.
10. **How do you make unlock idempotent and safe?** Release carries owner id + token; server only releases if matches (compare-and-delete); duplicates are no-ops; expired lease cannot release someone else's lock.
11. **How would you build multi-region locks?** Prefer per-region locks and region-affine ownership; for global, run a stretched consensus group across ≥3 regions (writes cost cross-region RTT) or use a leader region + lease delegation; weigh necessity.
12. **When should you avoid distributed locks entirely?** When operations can be made idempotent, conditional (CAS/version checks), commutative, or serialized by partitioned single-writer ownership (Kafka partition per key) — simpler and safer.

## 11. Level calibration

| Level | Signals |
|---|---|
| **Mid** | `SET NX PX` in Redis with TTL, release with owner check; mentions deadlock avoidance via expiry. |
| **Senior** | Distinguishes efficiency vs correctness locks; explains lease + keepalive; fencing tokens; consensus-backed service (ZK/etcd) with quorum math; wait-on-predecessor watch; CP failure behavior. |
| **Staff** | Walks through GC-pause timeline and why only the resource can enforce safety; Redlock debate with assumptions; session/lease handling across leader failover; clock model (monotonic, drift); designing the service itself (Raft state machine, sessions, watches, compaction); operational limits (value size, watch counts, fsync), multi-region strategy; argues for eliminating locks via CAS/ownership. |

## 12. Pitfalls / red flags

- ❌ "Redis SET NX + TTL is a perfect lock."
- ❌ Releasing with plain `DEL` (can delete another client's lock).
- ❌ No fencing token → assuming the client can know it still holds the lock.
- ❌ Using wall-clock time for lease expiry across machines.
- ❌ Proceeding when the lock service is unreachable ("fail open").
- ❌ Locks held across slow I/O/network calls with short TTLs and no renewal.
- ❌ Polling in a tight loop instead of watches/backoff.
- ❌ Using the coordination service as a general-purpose database (large values/high write rate).
- ⚠️ Not asking what the lock protects.

## 13. Roadmap concepts used (cross-links) & sources

**In this repo:** [Distributed locking, fencing & Redlock](../12-distributed-systems-advanced/05-distributed-locking-and-id-generation.md) · [Consensus (Paxos/Raft)](../12-distributed-systems-advanced/01-consensus-paxos-raft.md) · [Time, clocks & ordering](../12-distributed-systems-advanced/03-time-clocks-and-ordering.md) · [Gossip, quorum & CDC](../12-distributed-systems-advanced/06-gossip-quorum-crdt-and-cdc.md) · [CAP](../02-cap-consistency-availability/01-cap-theorem.md) · [Leader election pattern](../10-cloud-design-patterns/01-design-and-implementation-patterns.md) · [Redis](../06-caching/04-redis-and-distributed-caching.md) · [Idempotent operations](../07-asynchronism/04-idempotent-operations.md) · [Job scheduler](./24-distributed-job-scheduler.md) · [Ticket booking](./19-ticket-booking-bookmyshow.md) · [Unique ID generator](./06-unique-id-generator.md) · [Distributed KV store](./04-distributed-key-value-store.md)

**External sources**
- Burrows, [The Chubby lock service for loosely-coupled distributed systems (OSDI 2006)](https://static.googleusercontent.com/media/research.google.com/en//archive/chubby-osdi06.pdf)
- Ongaro & Ousterhout, [In Search of an Understandable Consensus Algorithm (Raft)](https://raft.github.io/raft.pdf)
- [Apache ZooKeeper recipes and solutions (locks, leader election)](https://zookeeper.apache.org/doc/r3.9.2/recipes.html)
- [etcd docs](https://etcd.io/docs/) — leases, `concurrency` package (Mutex, Election)
- Martin Kleppmann, [How to do distributed locking](https://martin.kleppmann.com/2016/02/08/how-to-do-distributed-locking.html) · antirez, [Is Redlock safe?](http://antirez.com/news/101) · [Redis: Distributed locks pattern](https://redis.io/docs/latest/develop/use/patterns/distributed-locks/)
- Kleppmann, *Designing Data-Intensive Applications*, Ch. 8–9 (fencing tokens, linearizability, consensus)
- [ByteByteGo system-design-101](https://github.com/ByteByteGoHq/system-design-101) · [system-design-primer](https://github.com/donnemartin/system-design-primer)
