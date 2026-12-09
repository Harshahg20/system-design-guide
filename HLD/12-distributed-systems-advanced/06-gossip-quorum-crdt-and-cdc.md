# Gossip, Quorums, Anti-Entropy, CRDTs & Change Data Capture

> **Roadmap node(s):** Replication, Consistency, Event Sourcing / CQRS (leads into), Idempotent Operations · **Level:** Advanced · **Read time:** ~40 min
> **Prerequisites:** [Replication](../05-databases/03-replication.md), [Consistency patterns](../02-cap-consistency-availability/03-consistency-patterns.md), [CAP theorem](../02-cap-consistency-availability/01-cap-theorem.md), [Time & clocks](03-time-clocks-and-ordering.md)

## 1. TL;DR

- **Gossip (epidemic) protocols**: each node periodically exchanges state with a few random peers. Information reaches all N nodes in **O(log N) rounds**, with no central coordinator and graceful behaviour under failures. Used for **membership, failure detection and metadata spread** (Cassandra, Consul/Serf, Dynamo, Redis Cluster).
- **Quorum replication**: write to **W** of **N** replicas, read from **R**; if **R + W > N** every read set overlaps every write set, so a read sees the latest *acknowledged* write (assuming no concurrent writes/sloppiness). N=3, R=W=2 is the common default.
- **Sloppy quorum + hinted handoff** keep writes available when home replicas are down; **read repair** and **anti-entropy** (Merkle trees) make replicas converge afterwards.
- **CRDTs** (Conflict-free Replicated Data Types) merge concurrent updates **deterministically without coordination** (merge is commutative, associative, idempotent): G-Counter, PN-Counter, LWW-Register, OR-Set, sequences for text editing.
- **CDC (Change Data Capture)** turns a database's commit log into a stream of change events (Debezium → Kafka). Combine with the **transactional outbox** to publish events reliably, keep caches/search indexes/warehouses in sync, and migrate systems.

## 2. Why this matters in interviews

- Dynamo-style [distributed KV store](../13-case-studies/04-distributed-key-value-store.md) and [distributed cache](../13-case-studies/05-distributed-cache.md) designs *always* reach: "How do replicas stay in sync? What are your R and W? What if a node is down for an hour?"
- "How do nodes learn who is alive?" → gossip. "How do two data centres both accept writes and merge?" → CRDTs/LWW/vector clocks. "How do I keep Elasticsearch/cache in sync with the DB?" → CDC.
- Also in [collaborative editing](../13-case-studies/18-google-docs-collaborative-editing.md) (OT vs CRDT), [notification/ticketing](../13-case-studies/09-notification-system.md) pipelines, [payment](../13-case-studies/20-payment-system.md) event streams, and [Kafka](../07-asynchronism/05-kafka-and-event-streaming.md)-centred architectures.
- Strong answers quote **R + W > N** *and* its limits (it is not linearizability by itself), mention **hinted handoff**, **read repair**, **anti-entropy** as three distinct convergence mechanisms, and understand *why CRDT merges must be commutative/idempotent*.

## 3. Core concepts (from first principles)

### 3.1 Gossip protocols

Analogy: a rumour in an office — each person tells a few random colleagues each minute; soon everyone knows.

**Styles**

| Style | Each round a node… | Notes |
|---|---|---|
| **Push** | sends its new info to k random peers | Fast early; slow at the end when most already know |
| **Pull** | asks k random peers for their news | Slow early; fast at the end |
| **Push-pull** | exchanges both ways | Fastest, most robust; what Cassandra/Dynamo-like systems do |

**Maths.** With push gossip and fan-out 1, the whole cluster is informed in about `log2 N + ln N` rounds with high probability (the runnable demo below measures it: ≈ 12 rounds for 100 nodes, ≈ 24 for 10 000). Per-round message cost is O(N) cluster-wide (O(1) per node) — the load per node does **not** grow with cluster size. Updates tolerate message loss and node failure because information travels along many random paths.

**Failure detection — SWIM.** Instead of N² heartbeats, each node periodically **pings one random peer**; if no ack, it asks **k other peers to ping indirectly** (`ping-req`); still nothing → marks it **suspect** (not dead), gossips the suspicion, and only after a timeout declares it **dead** unless the node refutes it. This reduces false positives from a single bad link. Cassandra uses a **φ (phi) accrual failure detector**: a continuous suspicion level based on the heartbeat inter-arrival distribution rather than a fixed timeout.

**What gets gossiped:** membership list + states (up/down/joining/leaving), token ranges/ownership, schema versions, load, application metadata (with version numbers/heartbeat generations so newer state wins). **Seed nodes** help new nodes bootstrap (not a central authority).

**Trade-offs:** eventual (probabilistic) convergence; bandwidth overhead grows with state size (use digests and delta exchange); poor fit for strongly consistent data (use consensus for that — [Raft](01-consensus-paxos-raft.md)).

### 3.2 Quorum math (R + W > N)

Setup: **N** replicas per key, **W** acks required for a write, **R** replicas contacted for a read.

- **Overlap rule:** if `R + W > N`, any read quorum shares ≥ 1 replica with the latest write quorum ⇒ the read can find the newest version (pick highest version/timestamp).
- **Fault tolerance:** writes tolerate `N − W` unavailable replicas; reads tolerate `N − R`.
- **Latency:** you wait for the W-th (or R-th) *fastest* replica → higher W/R ⇒ higher tail latency.

| N | W | R | R+W>N? | Behaviour |
|---|---|---|---|---|
| 3 | 2 | 2 | ✅ | Balanced; tolerates 1 down for both (typical default) |
| 3 | 3 | 1 | ✅ | Fast reads, writes fail if any replica down |
| 3 | 1 | 3 | ✅ | Fast writes, slow/fragile reads |
| 3 | 1 | 1 | ❌ | Fastest, eventually consistent, may read stale |
| 5 | 3 | 3 | ✅ | Tolerates 2 down (Raft-like majority) |
| 5 | 2 | 2 | ❌ | Very available, stale reads possible |

**Cassandra consistency levels** map directly: `ONE`, `QUORUM` (= ⌊N/2⌋+1), `LOCAL_QUORUM` (quorum within the local DC; avoids cross-DC latency), `EACH_QUORUM`, `ALL`. Tunable per query.

**Caveats — why R+W>N ≠ linearizable:**
1. **Concurrent writes** are resolved by timestamps/vector clocks, possibly losing writes ([time & clocks](03-time-clocks-and-ordering.md)).
2. **Sloppy quorums** (below) break the overlap guarantee.
3. A write that **fails** (fewer than W acks) may still have been applied on some replicas → later reads can see it ("dirty" partial write) — no atomic rollback.
4. A read concurrent with a write can return old/new values non-monotonically unless readers write back (**read repair** helps) — Cassandra/Dynamo are *not* linearizable by default; Cassandra offers **lightweight transactions** (Paxos) for compare-and-set.
5. Replicas restored from stale backups or with lost data can break overlap.

### 3.3 Sloppy quorum and hinted handoff

A **strict quorum** requires the W replicas to be the key's **N designated home nodes** on the ring. If some are down, the write fails. Dynamo's **sloppy quorum** instead uses the **first N healthy nodes** in the preference list, which may include non-home nodes. The stand-in node stores the data with a **hint** ("this belongs to node X") in a separate local store; when X returns, the hint is **replayed** to X and deleted (**hinted handoff**).

- ✅ Writes stay available through node failures/partitions ("always writable").
- ⚠️ Reads with R nodes may miss data parked on a stand-in node → temporarily **stale** until handoff completes; the overlap guarantee is gone.
- ⚠️ Hints have limits: Cassandra stores hints for a bounded window (`max_hint_window`, ~3 h by default) — if a node is down longer, it must be repaired with anti-entropy (`nodetool repair`). Hint backlogs can overload a recovering node.

### 3.4 Read repair and anti-entropy

Three complementary mechanisms to converge replicas:

| Mechanism | When | How | Fixes |
|---|---|---|---|
| **Hinted handoff** | After a short outage | Stand-in node replays missed writes | Writes during a brief downtime |
| **Read repair** | On read | Coordinator queries R (or all N) replicas, compares versions, returns newest, **writes newest back to stale replicas** (sync or async) | Hot data that is actually read |
| **Anti-entropy repair** | Background / scheduled | Replicas exchange **Merkle trees** per key range, stream only differing ranges ([Merkle tree](04-probabilistic-data-structures.md#35-merkle-tree-hash-tree)) | Cold data, long outages, lost hints, bit rot |

Deletes need care: a removed key is stored as a **tombstone** (kept ≥ `gc_grace_seconds`, 10 days by default in Cassandra). If a replica is down longer than that and then returns, the deleted data can **resurrect** — so run repair at least once per grace period.

### 3.5 CRDTs (Conflict-free Replicated Data Types)

Idea: design the data type so that **concurrent updates always merge to the same result on every replica, in any order, any number of times** — so replicas never need to coordinate to converge (**strong eventual consistency**, SEC: same set of updates ⇒ same state).

Two families:
- **State-based (CvRDT):** replicas ship their *whole state*; `merge(a, b)` must be the **least upper bound** in a join-semilattice — **commutative, associative, idempotent**. Robust to duplicate/reordered messages; larger messages (use deltas).
- **Operation-based (CmRDT):** replicas ship *operations*; delivery must be reliable and causal (exactly-once or idempotent ops), operations must commute. Smaller messages.

| CRDT | State | Merge | Semantics / gotchas |
|---|---|---|---|
| **G-Counter** (grow-only) | Map `nodeId → count` | per-node **max**; value = **sum** | Increment only |
| **PN-Counter** | Two G-Counters (P, N) | merge both; value = P − N | Can't enforce `≥ 0` invariants (e.g. stock) without coordination |
| **LWW-Register** | (value, timestamp, nodeId) | higher timestamp wins | Loses concurrent writes; needs good clocks/HLC; ties broken by node ID |
| **MV-Register** | Set of (value, vector clock) | keep all concurrent values | Dynamo "siblings"; app resolves |
| **G-Set / 2P-Set** | Add set (+ tombstone set) | union | 2P-Set can't re-add after remove |
| **OR-Set** (observed-remove) | Set of (element, unique tag) + tombstones | union adds and tombstones | **Add-wins** on concurrent add/remove; metadata grows → compaction |
| **Sequence CRDTs** (RGA, Logoot, Yjs/YATA, Automerge) | Ordered elements with unique IDs | merge by IDs | Collaborative text/lists |

**Limitations:** metadata growth (tombstones, version vectors) needs garbage collection (which itself may need coordination); some invariants (uniqueness, non-negative balances, "exactly one winner") **cannot** be preserved without coordination — see the CAP-style trade-off; semantics can surprise users (add-wins, LWW dropping data).

**CRDT vs OT** (operational transformation): both enable collaborative editing; OT (Google Docs) transforms operations against concurrent ones and typically needs a central server for ordering; CRDTs are decentralised/offline-friendly but carry per-character metadata.

### 3.6 CDC and the outbox

**Change Data Capture** = observing committed changes in a database and emitting them as events.

| Method | How | Pros | Cons |
|---|---|---|---|
| **Log-based** | Read the DB's WAL/binlog (Postgres logical decoding, MySQL binlog, Mongo oplog) | Low overhead, **captures every committed change incl. deletes**, preserves order, no app changes | Needs DB config/permissions, connector ops, schema-change handling |
| **Trigger-based** | DB triggers write to a changelog table | Works anywhere | Write overhead, coupled to schema |
| **Query/polling-based** | `SELECT ... WHERE updated_at > ?` | Simple | Misses deletes & intermediate states, load on DB, lag |
| **Dual-write (anti-pattern)** | App writes DB and broker | — | Inconsistent on partial failure |

**Debezium** (on Kafka Connect) provides log-based connectors for Postgres, MySQL, MongoDB, SQL Server, Oracle, etc.: it first takes a consistent **snapshot** of existing rows, then **streams** changes, emitting events with `before`/`after` images, source position (LSN/binlog offset) and operation type (`c/u/d/r`) into per-table Kafka topics. Delivery is **at-least-once** (offsets stored in Kafka Connect; duplicates possible after restart) with per-key ordering preserved when keyed by primary key.

**Use cases:** transactional **outbox** (reliable event publication — see [2PC/Saga/outbox](02-distributed-transactions-saga-2pc.md#36-transactional-messaging--the-outbox-pattern)); **cache invalidation/refresh**; **search index sync** (DB → Elasticsearch); **data warehouse/lake ingestion**; **materialized views / CQRS read models** ([data management patterns](../10-cloud-design-patterns/02-data-management-patterns.md)); **zero-downtime migrations** (strangler fig: replicate old DB → new); audit trail; cross-region replication.

## 4. How it works

### 4.1 Gossip round and SWIM failure detection

```mermaid
sequenceDiagram
    participant A as Node A
    participant B as Node B (suspected)
    participant C as Node C
    participant D as Node D
    A->>B: ping
    Note over A,B: no ack within timeout
    A->>C: ping-req(B)
    A->>D: ping-req(B)
    C->>B: ping
    D->>B: ping
    Note over C,D: no ack either
    A-->>C: gossip: B is SUSPECT (incarnation 7)
    A-->>D: gossip: B is SUSPECT
    Note over A,D: if B refutes with incarnation 8 it is alive again, else after timeout B is DEAD
```

### 4.2 Dynamo-style write and read path (N=3, W=2, R=2)

```mermaid
sequenceDiagram
    participant Cl as Client
    participant Co as Coordinator
    participant R1 as Replica 1
    participant R2 as Replica 2
    participant R3 as Replica 3 (down)
    participant H as Stand-in node H
    Cl->>Co: put(k, v)
    par fan-out
        Co->>R1: write
        Co->>R2: write
        Co->>R3: write (timeout)
    end
    R1-->>Co: ack
    R2-->>Co: ack
    Note over Co: W=2 acks reached, return OK
    Co->>H: write with hint for R3 (sloppy quorum)
    Note over H,R3: R3 returns, H replays hint, deletes it
    Cl->>Co: get(k)
    Co->>R1: read
    Co->>R2: read
    R1-->>Co: v2
    R2-->>Co: v1 (stale)
    Co-->>Cl: v2
    Co->>R2: read repair: write v2
```

### 4.3 CRDTs

Merge semantics at a glance (state-based):

```mermaid
flowchart LR
    A["Replica A: {A:5, B:0}"] --> M(("merge = per-key max"))
    B["Replica B: {A:3, B:3}"] --> M
    M --> R["Both converge: {A:5, B:3} value=8"]
```

**OR-Set add-wins example.** R1 and R2 both hold `milk#t1`. R1 removes milk → tombstones `milk#t1`. Concurrently R2 adds milk again → `milk#t2`. Merge: adds = {t1, t2}, tombstones = {t1} ⇒ `milk#t2` remains ⇒ **milk is in the set** (the remove only affected the add it *observed*). A plain "2P-Set" or LWW-set would give surprising results depending on timestamps.

### 4.4 Change Data Capture (CDC) and the outbox

```mermaid
flowchart LR
    App["Service"] -->|"txn: business row + outbox row"| PG[("Postgres")]
    PG -->|"WAL via logical replication slot"| DBZ["Debezium connector (Kafka Connect)"]
    DBZ --> K["Kafka topics"]
    K --> ES["Search index"]
    K --> Cache["Cache invalidator"]
    K --> DW["Warehouse / lake"]
    K --> Svc["Other microservices (idempotent consumers)"]
```

**Operational gotchas:** a stalled/forgotten Postgres **replication slot** makes the primary retain WAL indefinitely (disk fills) — monitor slot lag; large initial snapshots can lock/load tables (use incremental snapshots); **schema evolution** needs a schema registry (Avro/Protobuf) and compatibility rules; events carry **before/after** images so consumers can compute diffs; use **tombstone events** for deletes in compacted topics ([Kafka log compaction](../07-asynchronism/05-kafka-and-event-streaming.md)); consumers must be **idempotent** ([idempotent operations](../07-asynchronism/04-idempotent-operations.md)).

## 5. Real-world examples

- **Amazon Dynamo (2007)** introduced the combination: consistent hashing, N/R/W quorums, **sloppy quorum + hinted handoff**, vector clocks, **Merkle-tree anti-entropy**, and **gossip-based membership** ([paper](https://www.allthingsdistributed.com/files/amazon-dynamo-sosp2007.pdf)). **Cassandra, Riak and Voldemort** adopted it; Cassandra documents its [Dynamo-style architecture](https://cassandra.apache.org/doc/latest/cassandra/architecture/dynamo.html) including gossip, hinted handoff, read repair and repair.
- **HashiCorp Serf/Consul/Nomad** use a SWIM-based gossip (memberlist library) for membership and failure detection (Consul's *strong* data uses Raft — gossip and consensus together).
- **Redis Cluster** nodes exchange gossip messages (cluster bus) to detect failures and propagate slot configuration.
- **CRDTs in production:** Riak data types (counters, sets, maps), Redis Enterprise Active-Active (CRDB), SoundCloud's Roshi (LWW-element-set), Yjs/Automerge for local-first collaborative apps; Figma's multiplayer is *inspired by* CRDT ideas but uses a central server for ordering ([Figma blog](https://www.figma.com/blog/how-figmas-multiplayer-technology-works/)). See [crdt.tech](https://crdt.tech/).
- **Debezium/CDC:** widely used for outbox, search sync, and data-lake ingestion; documented patterns include Debezium's *outbox event router* ([blog](https://debezium.io/blog/2019/02/19/reliable-microservices-data-exchange-with-the-outbox-pattern/)). Netflix described its DBLog CDC framework; LinkedIn's Databus pioneered log-based CDC.
- **DynamoDB** (the managed service, distinct from the Dynamo paper) uses leader-per-partition replication and offers eventual or strongly consistent reads — note how a modern system *moved away* from the leaderless design to simplify consistency.

## 6. Hands-on example

### 6.1 Quorum math, a Dynamo-style store (sloppy quorum, hinted handoff, read repair) and a gossip simulation

The first block brute-forces *all* read/write subsets to prove `R+W>N ⇔ guaranteed overlap`; the store demo shows a strict write failing with 2 of 3 replicas down, a sloppy write succeeding, one replica fixed by hinted handoff and the other by read repair; the gossip simulation measures rounds to infect N nodes.

```python
"""Quorum math, a tiny Dynamo-style replicated register (hinted handoff + read repair), and gossip spread."""
import itertools
import math
import random
import zlib


# ---------- 1. quorum overlap math ----------
def quorum_report(n, r, w):
    strong = r + w > n
    # brute force: do EVERY read set and EVERY write set intersect?
    ok = all(set(rs) & set(ws)
             for rs in itertools.combinations(range(n), r)
             for ws in itertools.combinations(range(n), w))
    assert ok == strong
    tol_w, tol_r = n - w, n - r
    print(f"N={n} R={r} W={w}: R+W>N={strong!s:5} | write tolerates {tol_w} down, read tolerates {tol_r} down")


# ---------- 2. Dynamo-style replicated register ----------
class Replica:
    def __init__(self, name):
        self.name, self.up, self.data, self.hints = name, True, {}, []   # data: key -> (version, value)


class DynamoishStore:
    def __init__(self, names, n=3, r=2, w=2):
        self.nodes = {x: Replica(x) for x in names}
        self.ring = list(names)
        self.n, self.r, self.w, self.clock = n, r, w, 0

    def preference_list(self, key):
        i = zlib.crc32(key.encode()) % len(self.ring)   # stable across runs (builtin hash() is salted)
        return [self.ring[(i + j) % len(self.ring)] for j in range(len(self.ring))]

    def put(self, key, value, sloppy=False):
        self.clock += 1
        v = (self.clock, value)
        pl = self.preference_list(key)
        home, spare = pl[:self.n], pl[self.n:]
        acks = 0
        for h in home:
            node = self.nodes[h]
            if node.up:
                node.data[key] = v
                acks += 1
            elif sloppy:                                         # sloppy quorum: borrow a healthy spare node
                for s in spare:
                    if self.nodes[s].up:
                        self.nodes[s].hints.append((h, key, v))  # hint: "deliver to h when it returns"
                        acks += 1
                        break
        return acks >= self.w

    def get(self, key, read_repair=True):
        pl = self.preference_list(key)[:self.n]
        resp = [(h, self.nodes[h].data.get(key, (0, None))) for h in pl if self.nodes[h].up]
        if len(resp) < self.r:
            raise RuntimeError("read quorum unavailable")
        newest = max(v for _, v in resp)
        if read_repair:                                           # push newest value to stale replicas we just saw
            for h, v in resp:
                if v < newest:
                    self.nodes[h].data[key] = newest
        return newest[1]

    def recover(self, name):
        self.nodes[name].up = True
        for node in self.nodes.values():                          # hinted handoff
            for hint in [x for x in node.hints if x[0] == name]:
                self.nodes[name].data[hint[1]] = max(self.nodes[name].data.get(hint[1], (0, None)), hint[2])
                node.hints.remove(hint)


# ---------- 3. gossip (push) rumour spreading ----------
def gossip_rounds(n, fanout=1, seed=0):
    rng = random.Random(seed)
    infected = {0}
    rounds = 0
    while len(infected) < n:
        rounds += 1
        for node in list(infected):
            for peer in rng.sample(range(n), fanout):
                infected.add(peer)
    return rounds


if __name__ == "__main__":
    for n, r, w in [(3, 2, 2), (3, 1, 1), (5, 3, 3), (3, 1, 3), (3, 3, 1)]:
        quorum_report(n, r, w)

    print("\n-- Dynamo-style store: N=3 R=2 W=2 on a 5-node ring")
    s = DynamoishStore(list("ABCDE"))
    key = "cart:42"
    home = s.preference_list(key)[:3]
    print("home replicas for key:", home)
    s.put(key, "v1")
    s.nodes[home[0]].up = False; s.nodes[home[1]].up = False      # 2 of 3 home replicas down
    print("strict quorum write with 2 replicas down  ->", s.put(key, "v2"))
    print("sloppy quorum write (hinted handoff)       ->", s.put(key, "v2", sloppy=True))
    s.recover(home[0])                                               # hinted handoff delivers v2 to home[0]
    s.nodes[home[1]].up = True                                       # home[1] returns WITHOUT hint replay
    stale = [h for h in home if s.nodes[h].data[key][1] != "v2"]
    print("replicas still holding stale data:", stale, "(home[0] was fixed by hinted handoff)")
    print("read (R=2) returns:", s.get(key), "-> read repair fixes the stale replica")
    print("stale after repair:", [h for h in home if s.nodes[h].data[key][1] != "v2"])

    print("\n-- gossip: rounds to infect all N nodes (push, fanout=1), ~log2(N)+ln(N)")
    for n in (100, 1_000, 10_000):
        rds = sum(gossip_rounds(n, seed=i) for i in range(3)) / 3
        print(f"N={n:>7,}: ~{rds:.1f} rounds   (log2 N + ln N = {math.log2(n)+math.log(n):.1f})")
```

Output:

```text
N=3 R=2 W=2: R+W>N=True  | write tolerates 1 down, read tolerates 1 down
N=3 R=1 W=1: R+W>N=False | write tolerates 2 down, read tolerates 2 down
N=5 R=3 W=3: R+W>N=True  | write tolerates 2 down, read tolerates 2 down
N=3 R=1 W=3: R+W>N=True  | write tolerates 0 down, read tolerates 2 down
N=3 R=3 W=1: R+W>N=True  | write tolerates 2 down, read tolerates 0 down

-- Dynamo-style store: N=3 R=2 W=2 on a 5-node ring
home replicas for key: ['A', 'B', 'C']
strict quorum write with 2 replicas down  -> False
sloppy quorum write (hinted handoff)       -> True
replicas still holding stale data: ['B'] (home[0] was fixed by hinted handoff)
read (R=2) returns: v2 -> read repair fixes the stale replica
stale after repair: []

-- gossip: rounds to infect all N nodes (push, fanout=1), ~log2(N)+ln(N)
N=    100: ~12.3 rounds   (log2 N + ln N = 11.2)
N=  1,000: ~17.7 rounds   (log2 N + ln N = 16.9)
N= 10,000: ~24.3 rounds   (log2 N + ln N = 22.5)
```

### 6.2 CRDTs: G-Counter, PN-Counter, LWW-Register, OR-Set

`converge()` merges every replica pair (twice, to show idempotence); assertions confirm convergence and add-wins semantics.

```python
"""State-based CRDTs: G-Counter, PN-Counter, LWW-Register, OR-Set (+ convergence checks)."""
import itertools
import uuid


class GCounter:
    def __init__(self, node):
        self.node, self.p = node, {}

    def inc(self, n=1):
        self.p[self.node] = self.p.get(self.node, 0) + n

    def value(self):
        return sum(self.p.values())

    def merge(self, other):                         # element-wise max: commutative, associative, idempotent
        for k, v in other.p.items():
            self.p[k] = max(self.p.get(k, 0), v)


class PNCounter:
    def __init__(self, node):
        self.pos, self.neg = GCounter(node), GCounter(node)

    def inc(self, n=1): self.pos.inc(n)
    def dec(self, n=1): self.neg.inc(n)
    def value(self): return self.pos.value() - self.neg.value()

    def merge(self, other):
        self.pos.merge(other.pos); self.neg.merge(other.neg)


class LWWRegister:
    """Last-writer-wins: ties broken by node id so every replica picks the same winner."""
    def __init__(self, node):
        self.node, self.val, self.stamp = node, None, (0, "")

    def set(self, val, ts):
        if (ts, self.node) > self.stamp:
            self.val, self.stamp = val, (ts, self.node)

    def merge(self, other):
        if other.stamp > self.stamp:
            self.val, self.stamp = other.val, other.stamp


class ORSet:
    """Observed-Remove Set: add generates a unique tag; remove deletes only the tags it has SEEN,
    so a concurrent add wins ('add-wins')."""
    def __init__(self):
        self.adds, self.tombs = set(), set()        # sets of (element, tag)

    def add(self, e):
        self.adds.add((e, uuid.uuid4().hex[:6]))

    def remove(self, e):
        self.tombs |= {(x, t) for (x, t) in self.adds if x == e}

    def elements(self):
        return {x for (x, t) in self.adds - self.tombs}

    def merge(self, other):
        self.adds |= other.adds
        self.tombs |= other.tombs


def converge(replicas):
    for a, b in itertools.permutations(replicas, 2):  # simulate arbitrary gossip order & duplication
        a.merge(b)


if __name__ == "__main__":
    # G-Counter: three data centres count page views independently
    a, b, c = GCounter("A"), GCounter("B"), GCounter("C")
    a.inc(5); b.inc(3); c.inc(7)
    converge([a, b, c]); converge([a, b, c])        # merging twice changes nothing (idempotent)
    print("G-Counter values:", a.value(), b.value(), c.value())

    # PN-Counter: likes / unlikes
    x, y = PNCounter("X"), PNCounter("Y")
    x.inc(10); y.inc(4); y.dec(6); x.dec(1)
    converge([x, y])
    print("PN-Counter values:", x.value(), y.value(), "(10+4-6-1 = 7)")

    # LWW-Register: concurrent writes, higher timestamp wins (note: loses the other write!)
    r1, r2 = LWWRegister("n1"), LWWRegister("n2")
    r1.set("alice@old.com", ts=100); r2.set("alice@new.com", ts=105)
    converge([r1, r2])
    print("LWW values:", r1.val, r2.val)

    # OR-Set: replica 1 removes 'milk' while replica 2 concurrently re-adds it => add wins
    s1, s2 = ORSet(), ORSet()
    s1.add("milk"); s1.add("eggs")
    s2.merge(s1)                                     # both replicas have the initial state
    s1.remove("milk")                                # R1: remove (sees original tag only)
    s2.add("milk")                                   # R2: concurrent add (new tag)
    converge([s1, s2])
    print("OR-Set after merge:", sorted(s1.elements()), sorted(s2.elements()), "(milk survives: add-wins)")
    assert s1.elements() == s2.elements() == {"milk", "eggs"}
    assert a.value() == b.value() == c.value() == 15
```

Output:

```text
G-Counter values: 15 15 15
PN-Counter values: 7 7 (10+4-6-1 = 7)
LWW values: alice@new.com alice@new.com
OR-Set after merge: ['eggs', 'milk'] ['eggs', 'milk'] (milk survives: add-wins)
```

### 6.3 Debezium connector config (Postgres outbox → Kafka), for reference

```json
{
  "name": "orders-outbox-connector",
  "config": {
    "connector.class": "io.debezium.connector.postgresql.PostgresConnector",
    "database.hostname": "pg", "database.port": "5432",
    "database.user": "debezium", "database.password": "***", "database.dbname": "shop",
    "plugin.name": "pgoutput",
    "slot.name": "orders_outbox_slot",
    "table.include.list": "public.outbox",
    "transforms": "outbox",
    "transforms.outbox.type": "io.debezium.transforms.outbox.EventRouter",
    "transforms.outbox.route.by.field": "aggregate_type",
    "transforms.outbox.table.field.event.key": "aggregate_id",
    "transforms.outbox.table.field.event.payload": "payload",
    "topic.prefix": "shop"
  }
}
```

(Property names vary slightly across Debezium versions — check the docs for yours. The runnable outbox + idempotent-consumer demo is in [file 02](02-distributed-transactions-saga-2pc.md#62-runnable-transactional-outbox--idempotent-consumer-sqlite3).)

### 6.4 Back-of-envelope

- **Gossip bandwidth:** 1 000 nodes, 1 gossip/s, 1 KB digest to 3 peers ⇒ 3 KB/s outbound per node (≈ 24 kbit/s), 3 MB/s cluster-wide — negligible; full state is exchanged only on digest mismatch.
- **Quorum latency:** with N = 3 and an independent 1 % chance that any one replica is slower than 50 ms: `W=1` is slow only if all 3 are slow (≈ 0.0001 %), `W=2` if at least 2 are slow (3·0.01²·0.99 + 0.01³ ≈ **0.03 %**), `W=3` if any is slow (1 − 0.99³ ≈ **3 %**). So W=2 cuts the slow-write tail ~100× versus waiting for all replicas, while still keeping `R+W>N`.
- **Hint backlog:** a node down 1 h at 5 000 writes/s × 1 KB × (1/3 of writes owned) ≈ 6 GB of hints parked on peers — which is why hint windows are capped and repair exists.

## 7. Trade-offs & decision guide

| Need | Choose | Trade-off |
|---|---|---|
| Strongly consistent replicated data | Consensus (Raft/Paxos), single leader per shard | Latency, unavailable in minority partition |
| Highly available multi-DC writes, tolerate conflicts | **Leaderless quorums + vector clocks/LWW/CRDT** | Conflict resolution, stale reads |
| Cluster membership & failure detection at scale | **Gossip / SWIM** | Eventual, probabilistic |
| Convergent counters/sets/collab state | **CRDTs** | Metadata growth, can't enforce global invariants |
| Keep derived stores in sync with a DB | **CDC (log-based)** | Ops complexity, at-least-once, schema evolution |
| Reliable event publication | **Outbox + CDC** | Extra table + connector |
| Cold data convergence | **Anti-entropy repair** (Merkle) | IO/CPU cost; schedule regularly |
| Brief node outages | **Hinted handoff** | Bounded window; stale reads meanwhile |

**Choosing R/W:** read-heavy → `W=N, R=1` (rare); write-heavy → `W=1, R=N`; balanced/default → **quorum/quorum**; multi-DC → `LOCAL_QUORUM` for latency, `EACH_QUORUM`/`QUORUM` only for critical writes.

## 8. Common pitfalls & anti-patterns

- ❌ Believing `R+W>N` gives **linearizability** or protects against concurrent-write conflicts.
- ❌ Using **sloppy quorum** and still reasoning with the strict overlap guarantee.
- ❌ Never running **anti-entropy repair** (tombstone resurrection after `gc_grace_seconds`, divergent cold data).
- ❌ Gossip with a **huge** per-node state — bandwidth and convergence time blow up; gossip metadata, not data.
- ❌ Fixed-timeout failure detectors on a jittery network → flapping; prefer φ-accrual/SWIM suspicion.
- ❌ LWW-Register for data where concurrent writes matter (e.g. profile edits on two devices) without understanding the loss.
- ❌ Using a PN-Counter for **inventory** that must never go negative (needs coordination or escrow/reservations).
- ❌ Polling-based "CDC" that misses deletes; or forgetting **replication-slot lag** monitoring → full primary disk.
- ❌ CDC consumers that aren't idempotent; assuming exactly-once.
- ⚠️ Treating hinted handoff as durable storage (hints expire/overflow).
- ⚠️ Ignoring clock skew in LWW and TTL tombstones.

## 9. Interview question bank

| # | Question | Level | Where it shows up | What a strong answer covers |
|---|---|---|---|---|
| 1 | What is a gossip protocol and why use it? | Beginner | Membership, Cassandra | Random peers, O(log N) spread, no SPOF, scalable, eventual |
| 2 | Push vs pull vs push-pull gossip? | Intermediate | Deep dive | Convergence phases; push-pull best |
| 3 | How does SWIM detect failures? | Advanced | Consul/Serf | Ping, ping-req, suspicion, incarnation numbers |
| 4 | Explain R + W > N. | Beginner | KV store | Overlap argument; tolerance; latency trade-offs |
| 5 | Choose N, R, W for a shopping cart vs bank ledger. | Intermediate | KV design | Availability vs consistency; cart=low W/sloppy+merge; ledger=consensus/quorum + CAS |
| 6 | Does R+W>N guarantee linearizability? | Advanced | Consistency deep dive | No: concurrent writes, sloppy quorum, partial writes, clock; read-repair/LWT |
| 7 | What is sloppy quorum and hinted handoff? | Intermediate | Dynamo | Stand-in nodes, hints, replay; availability vs staleness; hint window |
| 8 | Read repair vs anti-entropy — difference? | Intermediate | Cassandra | On-read vs background Merkle; hot vs cold data; tombstone GC |
| 9 | How do Merkle trees help replicas sync? | Intermediate | Anti-entropy | Hash descent, O(k log n), granularity |
| 10 | How does a leaderless DB handle a node down for a week? | Advanced | Operations | Hints expire → repair/rebuild; tombstone gc_grace; bootstrap |
| 11 | What is a CRDT? Give examples. | Intermediate | Collaboration, geo-replication | Merge properties; G/PN-counter, OR-Set, LWW; SEC |
| 12 | State-based vs operation-based CRDTs? | Advanced | Deep dive | Messages size, delivery assumptions, join-semilattice |
| 13 | Implement a distributed like-counter across 3 DCs. | Intermediate | Social apps | G/PN-Counter per DC, merge by max, periodic sync; vs central counter / sharded counters |
| 14 | CRDT vs OT for collaborative editing? | Advanced | Google Docs | Central ordering vs decentralised; metadata; offline; Yjs/Automerge |
| 15 | What is CDC and how is it better than dual writes? | Intermediate | Event-driven design | WAL-based, captures all changes, order, no app change; Debezium |
| 16 | Keep Elasticsearch in sync with Postgres. | Intermediate | Search design | CDC → Kafka → indexer, idempotent upserts by id+version, backfill via snapshot |
| 17 | What are the failure modes of log-based CDC? | Advanced | Operations | Slot lag/disk, schema changes, snapshot load, duplicates, ordering across tables |
| 18 | Why does a delete sometimes come back to life in Cassandra? | Advanced | Operations | Tombstone GC before repair; run repair within gc_grace |
| 19 | How does a new node join a gossip cluster? | Intermediate | Cassandra | Seed nodes, token allocation, streaming, join state gossip |
| 20 | When would you rather use consensus than CRDTs? | Advanced | Design judgment | Invariants (uniqueness, balance ≥ 0), linearizable ops |

## 10. Worked answers

### Q: Design replication for a Dynamo-style key-value store that must stay writable if any one node or an entire AZ fails. Pick N, R, W, and explain convergence.

**Model answer.**
1. **Placement:** consistent hashing with virtual nodes; each key lives on **N = 3** replicas in *three different AZs* (rack-aware placement), so one AZ loss removes at most one replica.
2. **Quorums:** `W = 2, R = 2` ⇒ `R + W = 4 > 3`. One AZ down: both reads and writes still succeed (2 of 3 alive). Latency = second-fastest replica, cutting tail latency vs `W=3`. For cart-like data requiring max availability: allow `W = 1` + sloppy quorum; for critical operations use `QUORUM` + CAS (LWT) or route through consensus.
3. **Sloppy quorum + hinted handoff:** if a home replica is down, write to the next healthy node on the ring with a hint; replay on return. Hint TTL ≈ 3 h; beyond that rely on repair.
4. **Conflict handling:** concurrent writes from different coordinators resolved by **vector clocks** (return siblings, client merges) or **LWW with HLC timestamps** where loss is acceptable; for counters/sets use CRDT types.
5. **Convergence:** (a) *read repair* on every read (R=2 compare; write newest back), (b) background **Merkle-tree anti-entropy** per token range (daily/weekly, within `gc_grace` for tombstones), (c) hinted handoff for short outages.
6. **Membership:** gossip with φ-accrual failure detector; seed nodes; tokens/ownership gossiped with generation numbers.
7. **Numbers to quote:** tolerates 1 failed replica per key; tail latency ≈ p(2nd-fastest of 3); hinted data per hour of node downtime ≈ write rate × object size × (1/N-owned share).
8. **Caveats to volunteer:** not linearizable; stale reads possible with sloppy quorum; cross-key transactions unsupported.

**Follow-ups.** *What if two AZs fail?* Only 1 replica left: reads/writes at quorum fail (CP-ish behaviour) unless you downgrade to `ONE` (AP). *How do you add a node?* It claims virtual-node token ranges, streams data from existing replicas (bootstrap), gossips `JOINING→NORMAL`; old owners stop serving that range after handoff.

### Q: Implement a "likes" counter that works across three data centres, each accepting writes during partitions. How do you avoid lost updates? Is there a limit?

**Model answer.**
- **Naive:** `likes = likes + 1` replicated with LWW → concurrent increments overwrite each other (lost updates).
- **PN-Counter CRDT:** each DC keeps `P[dc]` (likes) and `N[dc]` (unlikes), increments only its own slot. Merge = per-slot `max`; value = ΣP − ΣN. Gossip/replicate state periodically (or deltas). Commutative, associative, idempotent ⇒ duplicate/reordered messages are harmless, all DCs converge (strong eventual consistency).
- **Per-user correctness:** a counter doesn't know *who* liked, so one user could like twice. Fix: store per-post **OR-Set of user IDs** (add-wins) and derive count (or keep counter + set for dedupe). Memory O(likers) — bound with a per-user bitmap/Bloom for very popular posts, or accept approximate counts displayed ("1.2 M") with exact count in the background.
- **Limit:** a CRDT can't enforce a global constraint like "at most 100 likes" or "inventory ≥ 0" because that requires coordination. For such limits use **escrow/reservations** (split the budget across DCs, each spends locally), or a consensus-backed counter.
- **Alternative:** a single-writer sharded counter (Redis `INCR` in a "home" region, async replication) — simpler, stale in other regions, failover risk.
- **Operational:** periodic compaction; count display is **eventually consistent** (seconds); metrics on replication lag.

**Follow-ups.** *Why max and not sum on merge?* Summing would double-count when the same state is merged twice (non-idempotent). *Hot post, 1 M likes/s?* Local buffering + batching increments; shard the counter into K slots per DC to avoid a hot key; merge by max per slot.

### Q: Keep an Elasticsearch index in sync with a Postgres `products` table, handling backfill, deletes and ordering.

**Model answer.**
1. **Reject dual-write** (app writes DB then ES) — failures leave them inconsistent.
2. **Log-based CDC:** Debezium Postgres connector (logical decoding via `pgoutput`, replication slot) emits `c/u/d/r` events to a Kafka topic `shop.public.products`, key = product id (so per-product order is preserved by partition).
3. **Initial load:** the connector's **snapshot** (`r` events) backfills existing rows, then streams new changes without gaps (snapshot LSN → stream from that point).
4. **Indexer consumer:** upsert into ES using `_id = product_id` with **external versioning** (`version = source LSN` or `updated_at`/row version) so older events never overwrite newer ones — gives **idempotence** for at-least-once delivery and out-of-order replays. Deletes: `d` event → ES delete (or tombstone).
5. **Ordering:** guaranteed per key, not across tables → for joined documents (product + category), either denormalise in the DB view/outbox, or reindex the document when either source changes.
6. **Failure modes:** connector lag (alert on end-to-end lag), **replication slot** growth (alert on retained WAL bytes), schema changes (schema registry + compatible evolution), poison messages (DLQ), ES rejections (retry with backoff), full reindex via blue/green index + alias swap.
7. **Alternatives:** periodic bulk reindex (simple but lagging, misses deletes unless diffed); application-level outbox (explicit events, richer semantics) published by CDC.

**Follow-ups.** *Consistency level?* Eventual — typical lag 100 ms–seconds; read-your-writes for the editor by reading from DB or waiting for the version. *Large initial snapshot locks?* Use incremental snapshots (watermark-based) to avoid long locks and allow resumable backfill.

## 11. Interviewer's perspective

- **What they probe:** do you know the *three convergence mechanisms* and the *limits* of quorums? Can you pick a conflict-resolution strategy that matches the data (counter ⇒ CRDT, document ⇒ merge/OT, config ⇒ consensus)?
- 🟢 **Green flags:** `R+W>N` plus its caveats; explains hinted handoff vs repair; sizes hint backlog; knows tombstone/gc_grace; defines CRDT merge laws; realises CRDTs can't enforce invariants; chooses CDC over dual-write and handles idempotency/ordering; mentions replication-slot lag.
- 🔴 **Red flags:** "quorum = strong consistency"; "gossip is like broadcast"; LWW for everything; CRDT counter for stock; polling for CDC; "Debezium gives exactly-once".
- **Typical follow-up chain:** *How do replicas converge?* → *Node down for a day?* → *Concurrent writes?* → *Can you lose data? (LWW/clock skew)* → *Show a merge function* → *How do other systems consume changes?* (CDC) → *Duplicates?* (idempotent consumers).

## 12. Cheat sheet

- **Gossip:** random peers, push/pull/push-pull, ≈ `log2 N + ln N` rounds; **SWIM** = ping → ping-req → suspect → dead; φ-accrual in Cassandra.
- **Quorum:** `R+W>N` ⇒ overlap; N=3, R=W=2 default; tolerates `N−W` / `N−R` failures; **not linearizable** by itself.
- **Sloppy quorum + hinted handoff** = write availability, stale reads; hints are time-bounded.
- **Read repair** (hot data), **anti-entropy / Merkle** (cold data), **hints** (short outages); repair within `gc_grace` to avoid zombie deletes.
- **CRDT merge** = commutative + associative + idempotent; **G-Counter** max/sum; **PN** = P−N; **OR-Set** add-wins; **LWW** loses writes.
- CRDTs can't enforce **global invariants** → escrow or consensus.
- **CDC:** log-based > trigger > polling; Debezium → Kafka; **at-least-once**, per-key order; monitor slot lag.
- **Outbox + CDC** = reliable events; consumers **idempotent** with version/inbox checks.

## 13. Further reading

- DeCandia et al., [*Dynamo: Amazon's Highly Available Key-value Store*](https://www.allthingsdistributed.com/files/amazon-dynamo-sosp2007.pdf) · [Cassandra: Dynamo architecture](https://cassandra.apache.org/doc/latest/cassandra/architecture/dynamo.html)
- Demers et al., [*Epidemic Algorithms for Replicated Database Maintenance*](https://dl.acm.org/doi/10.1145/41840.42851) · Das et al., [*SWIM*](https://www.cs.cornell.edu/projects/Quicksilver/public_pdfs/SWIM.pdf)
- Shapiro et al., [*Conflict-free Replicated Data Types*](https://inria.hal.science/inria-00555588) · [crdt.tech](https://crdt.tech/) · [Yjs](https://github.com/yjs/yjs) · [Automerge](https://github.com/automerge/automerge)
- [Debezium documentation](https://debezium.io/documentation/) · [Debezium outbox pattern](https://debezium.io/blog/2019/02/19/reliable-microservices-data-exchange-with-the-outbox-pattern/) · [microservices.io: transactional outbox](https://microservices.io/patterns/data/transactional-outbox.html)
- Kleppmann, [*Designing Data-Intensive Applications*](https://dataintensive.net/), ch. 5 (replication) & 11 (stream processing / CDC)
- Back: [Locking & ID generation](05-distributed-locking-and-id-generation.md) · [Distributed transactions](02-distributed-transactions-saga-2pc.md) · [Module index](README.md)
