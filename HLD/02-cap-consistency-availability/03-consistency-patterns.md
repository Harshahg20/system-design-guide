# Consistency Patterns: Weak, Eventual & Strong (and Everything In Between)

> **Roadmap node(s):** Consistency Patterns · Weak Consistency · Eventual Consistency · Strong Consistency · **Level:** Intermediate → Advanced · **Read time:** ~35 min
> **Prerequisites:** [CAP Theorem](01-cap-theorem.md) · [Availability vs Consistency](02-availability-vs-consistency.md) · Next: [Availability Patterns](04-availability-patterns.md)

## 1. TL;DR
- With replicated data, after a write, **"what may a reader see?"** is defined by a **consistency model**. The classic three-way summary: **weak** (no guarantee a read sees a write), **eventual** (replicas converge *if writes stop*), **strong** (every read sees the latest write).
- Real systems offer a **ladder** of models: *linearizable → sequential → causal → session guarantees (read-your-writes, monotonic reads/writes) → eventual → weak/best-effort*. Stronger = easier to program, slower, less available.
- **Strong (linearizable)** — behaves like a single copy. Achieved with a single leader + sync replication, or consensus (Raft/Paxos). Costs latency and availability under partition. Use for money, locks, uniqueness.
- **Eventual** — replicas converge via async replication, read repair, anti-entropy. Cheapest and most available. Use for feeds, counters, caches, DNS. Needs conflict resolution (LWW, vector clocks, CRDTs).
- **Weak** — best-effort: data may never be seen (real-time voice/video, game state, memcached, VoIP). OK when the *next* update supersedes the lost one.
- **Quorums** let you *tune* consistency per request: with `N` replicas, `R + W > N` ⇒ read and write sets overlap ⇒ reads see the latest *acknowledged* write (subject to caveats).
- **Causal consistency** is the strongest model that stays available during partitions — the "sweet spot" for many collaborative apps.

## 2. Why this matters in interviews
Every database/caching/replication question reduces to "which consistency do you offer and what does the user see?". Expect: "explain eventual vs strong consistency", "how does Dynamo/Cassandra tune consistency?", "how do you provide read-your-writes?", "what's the difference between linearizable and serializable?", "how are conflicts resolved?". It's the backbone of [replication](../05-databases/03-replication.md), [KV store design](../13-case-studies/04-distributed-key-value-store.md), [distributed cache](../13-case-studies/05-distributed-cache.md), [chat ordering](../13-case-studies/11-chat-system-whatsapp.md), [collaborative editing](../13-case-studies/18-google-docs-collaborative-editing.md), and [transactions](../05-databases/07-transactions-and-isolation.md).

## 3. Core concepts (from first principles)

### 3.1 What is a consistency model?
A **contract** between a data store and its clients about the **order and visibility** of operations on replicated data. It answers: *If I write `x=5` and then you read `x`, what can you get? What if two people write at once?*

> **Analogy — a group chat with delayed delivery.** *Strong:* everyone sees every message instantly and in the same order, because the chat blocks until all have seen it (slow). *Eventual:* messages arrive at different times at different phones, but eventually everyone has the same history. *Weak:* some messages may never arrive (a live-stream chat that drops frames) — fine if the next one makes the old one irrelevant.

### 3.2 The three headline patterns (as in the System Design Primer)

| Pattern | Guarantee | How it's built | Typical systems | Typical use |
|---|---|---|---|---|
| **Weak consistency** | After a write, reads **may or may not** see it. Best-effort. | Memory-only, no retransmission, fire-and-forget | memcached, VoIP/video calls, real-time multiplayer, UDP-style streams | Data whose loss is tolerable because new data supersedes it |
| **Eventual consistency** | After a write, reads **will eventually** see it (typically ms, sometimes seconds) *if no further writes*. | Async replication; hinted handoff; read repair; anti-entropy (Merkle trees); gossip | DNS, email, Cassandra/Dynamo/Riak (default), S3 (historically for overwrites; now strong read-after-write), CDN caches | High-availability, high-scale systems |
| **Strong consistency** | After a write, **every** subsequent read sees it. | Sync replication, single leader, consensus (Raft/Paxos), 2PC | RDBMS (single primary, sync standby), Spanner, etcd/ZooKeeper, CockroachDB, S3 (current) | Financial, inventory, uniqueness, coordination |

Note: since Dec 2020 Amazon S3 provides **strong read-after-write consistency** for all operations in all regions, a good illustration that "eventual vs strong" labels in older texts can be outdated ([AWS announcement](https://aws.amazon.com/blogs/aws/amazon-s3-update-strong-read-after-write-consistency/)).

### 3.3 The consistency ladder (strongest → weakest)

```mermaid
flowchart TB
    L["Linearizable (atomic / strong)<br/>single global real-time order"] --> S["Sequential<br/>single global order, not tied to real time"]
    S --> C["Causal<br/>cause precedes effect everywhere"]
    C --> SG["Session guarantees<br/>read-your-writes, monotonic reads, monotonic writes, writes-follow-reads"]
    SG --> E["Eventual<br/>replicas converge if writes stop"]
    E --> W["Weak / best-effort<br/>no guarantee"]
```

| Model | Plain-English guarantee | Availability under partition | Cost |
|---|---|---|---|
| **Linearizability** | Every operation appears to take effect **atomically at one instant between its start and end**; reads return the latest completed write; order respects real time | ❌ unavailable on minority | High latency (leader/quorum) |
| **Sequential consistency** | All processes see operations in the **same order**, consistent with each process's program order — but that order needn't match wall-clock time | ❌ | High |
| **Causal consistency** | If A *causally precedes* B (A was seen before B written), **everyone** sees A before B; *concurrent* writes may be seen in different orders | ✅ (can stay available) | Moderate (track dependencies: vector clocks) |
| **Read-your-writes (RYW)** | A client always sees its **own** previous writes | ✅ (with sticky routing/tokens) | Low |
| **Monotonic reads** | Once you've seen a value, you never see an **older** one | ✅ | Low |
| **Monotonic writes** | Your writes are applied **in the order** you issued them | ✅ | Low |
| **Writes-follow-reads** | A write is applied after the reads it was based on | ✅ | Low |
| **Eventual** | Converges when updates cease; no ordering promise meanwhile | ✅ | Lowest |

### 3.4 Linearizability vs serializability (frequent gotcha)
- **Linearizability** is a property of **single-object** operations on a replicated register — *recency* (real-time ordering).
- **Serializability** is a property of **multi-object transactions** — equivalent to *some* serial order, but not necessarily real-time order.
- **Strict serializability** = both (Spanner's "external consistency"). **Snapshot isolation** is neither (allows write skew). See [transactions](../05-databases/07-transactions-and-isolation.md).

### 3.5 Quorum consistency in leaderless / Dynamo-style systems
With `N` replicas per key, writes must be acked by `W`, reads consult `R`:
- **R + W > N** ⇒ at least one replica in any read set has the latest acknowledged write ⇒ the client picks the highest version.
- **R + W ≤ N** ⇒ stale reads possible (but lower latency / higher availability).
- Common: **N=3, W=2, R=2** (tolerates one failure, consistent reads); **W=N, R=1** (fast reads, writes block on any failure); **W=1, R=N** (fast writes).
- **Caveats** — R+W>N is *not* full linearizability: **sloppy quorums + hinted handoff** (writes land on stand-ins), **concurrent writes** (need conflict resolution), **LWW with clock skew** (lost updates), **partial write failures** (a failed write may still have reached some replicas), and **read repair timing**. Linearizable reads in Dynamo-style stores require extra mechanisms (e.g. Cassandra's Paxos-based lightweight transactions).

### 3.6 How eventual consistency *converges*
1. **Read repair** — a read contacts several replicas, notices a stale one, and writes the newest value back.
2. **Hinted handoff** — if a replica is down, another node stores a *hint* and replays it when the replica returns.
3. **Anti-entropy** — background comparison of replicas using **Merkle trees** to find and sync differing key ranges.
4. **Gossip** — nodes exchange state periodically to spread membership and updates ([gossip & CRDT](../12-distributed-systems-advanced/06-gossip-quorum-crdt-and-cdc.md)).

### 3.7 Conflict resolution (the cost of accepting concurrent writes)
| Strategy | How | Pros | Cons |
|---|---|---|---|
| **Last-write-wins (LWW)** | Highest timestamp wins | Simple; always converges | Silently drops concurrent updates; clock skew hazard |
| **Version vectors / vector clocks** | Track causality; detect true concurrency; return *siblings* to app | No silent loss | App must merge; sibling explosion |
| **CRDTs** | Data types whose merge is commutative/associative/idempotent (G-counter, OR-set, LWW-register, sequences) | Automatic, convergent, no coordination | Limited data types; metadata growth |
| **Operational transform** | Transform concurrent operations (Google Docs) | Rich editing | Complex |
| **Application-level merge** | e.g. union carts | Domain-appropriate | Custom code |
| **Single-writer per key** | Route all writes for a key to its owner | No conflicts | Needs leader; availability tied to owner |

Details: [clocks and ordering](../12-distributed-systems-advanced/03-time-clocks-and-ordering.md).

## 4. How it works

### 4.1 Strong consistency via synchronous replication (single leader)

```mermaid
sequenceDiagram
    participant C as Client
    participant L as Leader
    participant F1 as Follower 1
    participant F2 as Follower 2
    C->>L: write x=5
    L->>F1: replicate
    L->>F2: replicate
    F1-->>L: ack
    F2-->>L: ack
    L-->>C: committed (after majority/all acks)
    C->>L: read x
    L-->>C: 5 (always latest)
```
Latency = slowest required ack. Reads go to the leader (or leased follower / quorum) to stay linearizable.

### 4.2 Eventual consistency via async replication

```mermaid
sequenceDiagram
    participant C as Client
    participant L as Leader
    participant F as Follower (lagging)
    C->>L: write x=5
    L-->>C: ack immediately
    L-)F: replicate (async, delayed)
    C->>F: read x
    F-->>C: x=4 (stale!)
    Note over F: replication lag closes
    C->>F: read x (later)
    F-->>C: x=5
```

### 4.3 Quorum write and read (N=3, W=2, R=2)

```mermaid
flowchart LR
    Cl["Client"] -->|"write v2 (needs W=2 acks)"| A["Replica A: v2"]
    Cl --> B["Replica B: v2"]
    Cl -.->|"slow / down"| C["Replica C: v1 (stale)"]
    Cl2["Reader"] -->|"read from R=2: B and C"| B
    Cl2 --> C
    B -->|"v2"| Cl2
    C -->|"v1"| Cl2
    Cl2 --> Pick["Pick highest version (v2) + read-repair C"]
```
Because 2 + 2 > 3, any 2-replica read set includes at least one of {A, B} (the nodes that acked) ⇒ it sees `v2`.

### 4.4 Session guarantees implementation cheat-sheet

| Guarantee | Technique |
|---|---|
| Read-your-writes | Route user's reads to leader for T seconds; or send write token (LSN/version) and require replica ≥ token; or client keeps last-written version |
| Monotonic reads | Sticky session to one replica; or client remembers max version seen and rejects older |
| Monotonic writes | Single writer per session/key; sequence numbers |
| Causal | Attach dependency metadata (vector clock / hybrid logical clock) to writes; replicas delay applying a write until dependencies are applied (COPS, MongoDB causal sessions, Cosmos "session"/"consistent prefix") |

## 5. Real-world examples
- **DNS (eventual):** zone changes propagate via TTL expiry across caching resolvers; operators lower TTL before migrations. See [DNS](../03-networking-dns-cdn/01-domain-name-system.md).
- **Amazon Dynamo / DynamoDB:** eventually consistent reads by default (half cost), optional `ConsistentRead`; global tables replicate across regions with LWW. ([DynamoDB read consistency](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/HowItWorks.ReadConsistency.html))
- **Cassandra:** per-query consistency levels (`ONE`, `QUORUM`, `LOCAL_QUORUM`, `ALL`); hinted handoff, read repair, Merkle-tree anti-entropy ([docs](https://cassandra.apache.org/doc/latest/cassandra/architecture/dynamo.html)).
- **Google Spanner:** external consistency (strict serializability) globally using TrueTime — strong at the cost of commit-wait latency ([paper](https://research.google/pubs/spanner-googles-globally-distributed-database-2/)).
- **MongoDB:** read/write concerns (`w:majority`, `readConcern: majority/linearizable`) and **causally consistent sessions**.
- **Azure Cosmos DB:** five tunable levels — strong, bounded staleness, session, consistent prefix, eventual — a great teaching model of the ladder ([docs](https://learn.microsoft.com/azure/cosmos-db/consistency-levels)).
- **Facebook TAO / Memcache:** eventual across regions with mechanisms (remote markers) to give read-your-writes to the author ([Scaling Memcache](https://research.facebook.com/publications/scaling-memcache-at-facebook/)).
- **Weak consistency:** voice/video calls drop packets rather than retransmit; online games interpolate/extrapolate state — stale or lost data is simply superseded.
- **Kubernetes/etcd:** linearizable reads/writes through Raft ([consensus](../12-distributed-systems-advanced/01-consensus-paxos-raft.md)).

## 6. Hands-on example — a quorum store you can run

```python
# quorum_demo.py  -  python3 quorum_demo.py
import itertools, random

class Replica:
    def __init__(self, name): self.name, self.up, self.store = name, True, {}   # key -> (version, value)
    def put(self, k, ver, v):
        if not self.up: raise ConnectionError(self.name)
        if k not in self.store or ver > self.store[k][0]:
            self.store[k] = (ver, v)
    def get(self, k):
        if not self.up: raise ConnectionError(self.name)
        return self.store.get(k, (0, None))

class QuorumStore:
    def __init__(self, n=3, w=2, r=2):
        self.rs, self.n, self.w, self.r, self.ver = [Replica(f"R{i}") for i in range(n)], n, w, r, 0

    def write(self, k, v, targets=None):
        """Send to ALL replicas, succeed only if >= W acks. Failed writes may still land on some replicas."""
        self.ver += 1
        acks = 0
        for rep in (targets or self.rs):
            try: rep.put(k, self.ver, v); acks += 1
            except ConnectionError: pass
        if acks < self.w: raise RuntimeError(f"write failed: {acks}/{self.w} acks")
        return self.ver

    def read(self, k, from_replicas=None):
        """Ask R replicas (random live ones unless specified); return highest version + read-repair."""
        pool = from_replicas or random.sample(self.rs, self.r)
        answers = []
        for rep in pool:
            try: answers.append((rep.get(k), rep))
            except ConnectionError: pass
        if len(answers) < self.r: raise RuntimeError("read failed: not enough replicas")
        (ver, val), _ = max(answers, key=lambda a: a[0][0])
        for (v2, _), rep in answers:                       # read repair
            if v2 < ver: rep.put(k, ver, val)
        return ver, val

def stale_read_possible(n, w, r):
    """Brute-force: write lands on exactly the first W replicas; can ANY R-subset miss all of them?"""
    written = set(range(w))
    return any(not (set(sub) & written) for sub in itertools.combinations(range(n), r))

if __name__ == "__main__":
    for n, w, r in [(3, 1, 1), (3, 2, 2), (3, 3, 1), (3, 1, 3), (5, 3, 3), (5, 2, 2)]:
        print(f"N={n} W={w} R={r}  R+W>N={r + w > n!s:5}  stale read possible: {stale_read_possible(n, w, r)}")

    s = QuorumStore(3, 2, 2)
    s.write("x", "v1")
    s.rs[2].up = False                       # one replica down
    s.write("x", "v2")                       # still succeeds: 2/3 acks
    s.rs[2].up = True                        # replica back, but stale (has no v2)
    print("replica R2 holds:", s.rs[2].store.get("x"))
    for _ in range(3):
        print("quorum read ->", s.read("x"))       # always v2 because R+W>N
    print("R2 after read-repair (maybe):", s.rs[2].store.get("x"))
```

Actual output:

```text
N=3 W=1 R=1  R+W>N=False  stale read possible: True
N=3 W=2 R=2  R+W>N=True   stale read possible: False
N=3 W=3 R=1  R+W>N=True   stale read possible: False
N=3 W=1 R=3  R+W>N=True   stale read possible: False
N=5 W=3 R=3  R+W>N=True   stale read possible: False
N=5 W=2 R=2  R+W>N=False  stale read possible: True
replica R2 holds: (1, 'v1')
quorum read -> (2, 'v2')
quorum read -> (2, 'v2')
quorum read -> (2, 'v2')
R2 after read-repair (maybe): (2, 'v2')
```

(The last line depends on which replicas the random reads touched; it shows read repair healing the stale `R2`.)

## 7. Trade-offs & decision guide

| Model | Latency | Availability (partition) | Dev complexity | Use for |
|---|---|---|---|---|
| **Linearizable / strong** | High | Low (CP) | Low (simple mental model) | Money, locks, leader election, uniqueness, inventory commit |
| **Sequential** | High-ish | Low | Low-ish | Shared logs (e.g. Kafka partition order is per-partition) |
| **Causal** | Medium | High | Medium | Comments/replies, chat ordering, collaborative apps |
| **Session (RYW/monotonic)** | Low | High | Low–medium | User-facing profile/settings/post flows |
| **Eventual** | Lowest | Highest (AP) | High (conflicts, anomalies) | Feeds, counters, caches, DNS, analytics |
| **Weak** | Lowest | Highest | Lowest guarantees | Streaming media, games, telemetry |

**Rules of thumb**
1. *Default to the **weakest** model that doesn't violate a product invariant*, then add session guarantees where users would notice.
2. *Strong consistency only where an invariant spans clients* (balance ≥ 0, unique username, one seat/one owner).
3. *Never* say "eventual" without a **conflict strategy** and a **staleness bound estimate** (typically ms–s; tail seconds–minutes during failures).

## 8. Common pitfalls & anti-patterns
- ❌ **"R+W>N means strongly consistent."** Not quite: sloppy quorums, concurrent writes, clock-skewed LWW and failed-write residue break linearizability.
- ❌ **LWW on wall-clock time** with unsynchronised clocks — a node with a fast clock "wins" and erases newer data ([time & clocks](../12-distributed-systems-advanced/03-time-clocks-and-ordering.md)).
- ❌ **Confusing linearizable with serializable** (or with ACID-C).
- ❌ **Reading from a replica right after writing to the primary** and being surprised (no RYW).
- ❌ **Assuming cache = replica**: caches add their own staleness; invalidation bugs create *unbounded* inconsistency.
- ❌ **Using eventual consistency for unique constraints** (usernames, coupons).
- ❌ **Ignoring monotonic reads:** a user refreshes twice and sees data go "back in time" because requests hit different replicas.
- ❌ **Multi-key invariants on eventually consistent stores** (transfers between accounts).
- ⚠️ **"Strong" in marketing:** verify with Jepsen reports and the actual read path (follower reads? stale reads? lease assumptions?).

## 9. Interview question bank

| # | Question | Level | Where it shows up | What a strong answer covers |
|---|---|---|---|---|
| 1 | Explain weak, eventual and strong consistency with examples. | Beginner | Fundamentals | Definitions; memcached/VoIP; DNS/Cassandra; RDBMS/Spanner |
| 2 | How does eventual consistency actually converge? | Intermediate | NoSQL | Async replication, read repair, hinted handoff, anti-entropy, gossip |
| 3 | What is read-your-writes and how do you implement it? | Intermediate | Profile/post flows | Leader-routed window, LSN tokens, sticky sessions |
| 4 | Explain `R + W > N`. Does it guarantee strong consistency? | Intermediate | KV store design | Overlap guarantee; caveats (sloppy quorum, concurrent writes, LWW) |
| 5 | Linearizability vs serializability? | Advanced | Databases deep dive | Single-object real-time vs multi-object transaction order; strict serializability |
| 6 | What is causal consistency and when would you use it? | Advanced | Chat/comments | Cause before effect; available during partition; vector/HLC |
| 7 | How do you resolve write conflicts in a multi-leader/leaderless store? | Advanced | Dynamo/Cassandra | LWW pitfalls, vector clocks, CRDTs, app merge |
| 8 | What are monotonic reads and why do users care? | Intermediate | Replica reads | No going back in time; sticky replica/version token |
| 9 | Which consistency would you choose for: bank balance, tweet likes, chat messages, inventory, user profile? | Beginner | Scenario | Per-feature mapping with justification |
| 10 | Why is S3 now strongly consistent when it used to be eventual? Does that matter? | Advanced | Cloud knowledge | Read-after-write; simplifies apps (no listing races); engineering effort |
| 11 | How do Cosmos DB's five consistency levels differ? | Advanced | Azure/multi-model | Strong, bounded staleness, session, consistent prefix, eventual |
| 12 | How would you detect and measure replication lag/staleness? | Intermediate | SRE | Lag metrics, heartbeat tables, canary writes/reads, p99 staleness |
| 13 | What happens to a quorum write that fails after reaching one replica? | Advanced | Cassandra/Dynamo | Partial write may appear later; clients retry idempotently; read repair propagates it |
| 14 | How does Cassandra choose between `QUORUM` and `LOCAL_QUORUM`? | Advanced | Multi-DC | Cross-DC latency vs global consistency; EACH_QUORUM |
| 15 | Design a "likes" counter that is always available and eventually accurate. | Intermediate | Scale design | G-counter CRDT / sharded counters / batching |
| 16 | How can an AP system still enforce uniqueness (e.g. username)? | Advanced | Constraints | Coordination via CP store / compare-and-set / reservation; or accept and compensate |
| 17 | How do you implement strong consistency across regions, and what does it cost? | Advanced | Global DB | Paxos/Raft across regions, TrueTime, commit wait, latency ≈ RTT to quorum |
| 18 | A user updates their avatar and sees the old one after refresh. Why, and how do you fix it? | Intermediate | Bug triage | Replica lag/CDN/cache; RYW, cache-busting URLs, version tokens |

## 10. Worked answers

### Q: Explain `R + W > N`. Does it guarantee strong consistency?

**Model answer.**
- `N` = replicas per key; `W` = acks needed for a write to succeed; `R` = replicas consulted on a read. If `R + W > N`, **any read set intersects any successful write set** (pigeonhole), so the read sees at least one replica with the latest acknowledged value and picks it by version/timestamp.
- Example: N=3, W=2, R=2 → write reaches A,B; read hits {B,C} or {A,C} or {A,B} — each contains A or B. Tolerates one replica failure for both reads and writes.
- **But it is not automatically linearizable:**
  1. *Sloppy quorums / hinted handoff* write to nodes **outside** the key's replica set during failures → overlap lost until handoff completes.
  2. *Concurrent writes* produce siblings; LWW can discard one silently.
  3. *Clock skew* with timestamp versions picks the wrong "latest".
  4. *Failed writes* (acked by < W) can still be partially applied and show up later — a read may observe a value whose write "failed".
  5. *Read-after-read* anomalies without read repair/synchronous repair.
- **Stronger** requires consensus (Paxos/Raft), or lightweight transactions (Cassandra LWT), or single-leader sync replication.

**Follow-ups.**
- *What would you set for a read-heavy workload?* W=N, R=1 (fast reads) but writes block on any node failure; or W=2,R=2 for balance.
- *What for write-heavy and availability-critical?* W=1,R=N is rare; usually W=1/2 with R=1/2 plus anti-entropy and accept eventual.
- *How to still get safe updates?* Conditional writes (compare-and-set on version) via LWT/transactions on a small set of keys.

### Q: Eventual vs strong consistency — which for (a) bank balance, (b) tweet like-counts, (c) chat messages, (d) user profile?

**Model answer.**
- **(a) Balance → strong (linearizable, ideally serializable transactions).** Invariants (`balance ≥ 0`), double-spend risk. Single leader/consensus; errors during partition; idempotent retries.
- **(b) Like-counts → eventual.** Staleness is invisible; need always-on writes at huge scale. Use sharded/CRDT counters, batch increments; relation `(user, post)` stored uniquely to prevent double likes.
- **(c) Chat messages → causal/per-conversation order.** Users must see a reply after the question; global order across chats is unnecessary. Use per-chat sequence numbers (single sequencer per conversation) + client-side reordering; delivery at-least-once with idempotent dedupe ([chat](../13-case-studies/11-chat-system-whatsapp.md)).
- **(d) Profile → eventual with read-your-writes.** The editor sees the change immediately (leader read/token), others within seconds.
- Conclusion: **one product, four different models**; keep the strong footprint small.

**Follow-ups.**
- *Where does ordering break in chat?* Multi-device, retries, and server fan-out — fix with sequence IDs per conversation and idempotency keys.
- *How do you prevent a like being double-counted under retry?* Unique constraint/idempotency; count derived from the set.

### Q: A user changes their avatar and the old avatar shows on refresh. Diagnose and fix.

**Model answer.** Candidate layers where staleness hides: (1) **DB replica lag** — write went to primary, read to a lagging replica; (2) **application cache** (Redis) holding the old profile; (3) **CDN/browser cache** of the *image URL*; (4) **search index/denormalised copies** updating asynchronously.
Diagnose by checking response headers (`Age`, `X-Cache`), replica lag metrics, and the cache keys. Fix per layer:
1. *Replica lag:* RYW — route the author's reads to primary for a window or use LSN tokens.
2. *App cache:* write-through or invalidate on update (`DEL profile:{id}` after commit; consider delete-after-commit via outbox to avoid races) ([caching strategies](../06-caching/02-caching-strategies.md)).
3. *CDN/browser:* **content-addressed or versioned URLs** (`avatar/{id}/{hash}.jpg`) — never purge; the new upload has a new URL, old copies are harmless.
4. *Derived data:* accept eventual propagation, but show the author the new avatar from the primary response.

**Follow-ups.**
- *Why versioned URLs over purge?* Purges are slow/best-effort globally; new URL = guaranteed miss = fresh fetch; old cached copies expire naturally.
- *Race: invalidate-then-write?* Another reader can re-cache old data between invalidate and commit — so invalidate **after** commit (and/or use short TTL + versioned keys).

### Q: How would you design an always-available "like" counter that is eventually accurate across regions?

**Model answer.** Use a **G-Counter CRDT**: each region/node `i` keeps `count[i]` and only increments its own slot; global value = Σ slots; merge = element-wise `max`. Properties: commutative, associative, idempotent ⇒ converges without coordination; supports concurrent increments in every region; handles duplicate/replayed merges. For unlike, use a **PN-Counter** (two G-counters: P and N). For huge fan-in on a single post, shard each region's slot into k sub-counters across nodes to avoid a single hot row, buffer increments (100–500 ms), and publish the aggregated delta. The *membership* (who liked) is an **OR-Set** or unique `(user,post)` row to prevent double counting; counts are derived/cached with a 1–5 s TTL. Accuracy: eventual; staleness bounded by gossip/replication interval. For strict "exactly N" needs (e.g. limited-edition drop) escalate to a CP counter.

**Follow-ups.**
- *Cost of G-Counter?* Metadata O(#replicas); fine for tens of regions/nodes.
- *Can you decrement below zero?* PN-Counter can; enforce invariants (≥0) only with coordination.

## 11. Interviewer's perspective
- **What they probe:** can you map models to features, explain convergence mechanisms, and avoid hand-waving "eventual" — do you know the *anomalies* and the *fixes*?
- 🟢 **Green flags:** distinguishes linearizable/serializable/causal/session; knows R+W>N and its caveats; names read repair, hinted handoff, anti-entropy; proposes read-your-writes tokens; uses CRDTs or idempotency where apt; mentions Jepsen/testing; scopes strong consistency narrowly.
- 🔴 **Red flags:** "eventual consistency means it'll just be fine"; "strong consistency = ACID"; LWW everywhere; no plan for conflict resolution; doesn't know why a user might see stale data after write; claims R+W>N is fully linearizable.
- **Typical follow-up chain:** "What does the user see?" → "How long can it be stale?" → "How do you resolve concurrent writes?" → "How do you give read-your-writes?" → "What does it cost across regions?" → "How do you verify it?"

## 12. Cheat sheet
- **Weak** = best-effort; **eventual** = converges if writes stop; **strong** = every read sees latest write.
- Ladder: **linearizable > sequential > causal > session (RYW, monotonic) > eventual > weak**.
- **R + W > N** ⇒ overlap (necessary for fresh reads, not sufficient for linearizability).
- Convergence tools: **read repair, hinted handoff, anti-entropy (Merkle), gossip**.
- Conflicts: **LWW (lossy), vector clocks (siblings), CRDTs (automatic), single-writer**.
- **Linearizable** = recency on one object; **serializable** = transaction order across objects.
- **Causal** = strongest model that remains available under partition.
- Strong consistency costs **latency (RTT to quorum)** even when healthy.
- Give users **RYW + monotonic reads**; give invariants **strong consistency**.

## 13. Further reading
- [System Design Primer – Consistency patterns](https://github.com/donnemartin/system-design-primer#consistency-patterns)
- Kleppmann, *Designing Data-Intensive Applications*, ch. 5 (Replication), ch. 9 (Consistency and Consensus).
- Peter Bailis, [Linearizability versus Serializability](http://www.bailis.org/blog/linearizability-versus-serializability/); Jepsen's [Consistency Models map](https://jepsen.io/consistency).
- Werner Vogels, [Eventually Consistent](https://www.allthingsdistributed.com/2008/12/eventually_consistent.html).
- Doug Terry et al., *Session Guarantees for Weakly Consistent Replicated Data* (1994).
- Lloyd et al., *Don't Settle for Eventual: Scalable Causal Consistency (COPS)*.
- Shapiro et al., [CRDTs](https://crdt.tech/).
- [Azure Cosmos DB consistency levels](https://learn.microsoft.com/azure/cosmos-db/consistency-levels)
- Related: [Replication](../05-databases/03-replication.md) · [Gossip, quorum, CRDT & CDC](../12-distributed-systems-advanced/06-gossip-quorum-crdt-and-cdc.md) · [Time & clocks](../12-distributed-systems-advanced/03-time-clocks-and-ordering.md)
