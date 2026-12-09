# Design a Distributed Key-Value Store (Dynamo / Cassandra style)

> **Difficulty:** Hard · **Frequently reported at:** Amazon, Google, Meta, Databricks, Snowflake, Uber, Stripe, Apple (infrastructure-flavoured roles; the "build DynamoDB/Redis-cluster" question) · **Time budget:** 45–60 min
> **Roadmap topics exercised:** [CAP](../02-cap-consistency-availability/01-cap-theorem.md) · [Consistency patterns (quorum)](../02-cap-consistency-availability/03-consistency-patterns.md) · [Replication](../05-databases/03-replication.md) · [Sharding & consistent hashing](../05-databases/04-sharding-and-partitioning.md) · [Time & vector clocks](../12-distributed-systems-advanced/03-time-clocks-and-ordering.md) · [Gossip, hinted handoff, anti-entropy](../12-distributed-systems-advanced/06-gossip-quorum-crdt-and-cdc.md) · [Probabilistic data structures (Bloom, Merkle)](../12-distributed-systems-advanced/04-probabilistic-data-structures.md)
> **Related:** [Distributed cache](05-distributed-cache.md) · [Unique ID generator](06-unique-id-generator.md) · [Message queue / Kafka](23-distributed-message-queue-kafka.md) · LLD building block: [Hash map](../../LLD/06-lld-problems/12-hash-map.md)

## 1. Problem statement & clarifying questions

> "Design a distributed key-value store supporting `put(key, value)` and `get(key)` that is highly available, horizontally scalable, and tolerates node and datacentre failures."

This is the **"everything" question** for distributed data: partitioning, replication, consistency, failure detection, conflict resolution, storage engine. The strongest answers state the CAP position up front and then derive Dynamo's mechanisms one by one, each solving a named problem.

| Group | Question | Assumption |
|---|---|---|
| API | Only `get/put/delete`? Range scans? Transactions? Secondary indexes? | Single-key ops only; optional range scan within a partition key; no cross-key transactions |
| Size | Typical key/value size? | Key ≤ 256 B, value ≤ 1 MB (avg **1 KB**) |
| Scale | Total data, ops/s? | **100 TB** logical, **1 M ops/s**, 80 % reads / 20 % writes |
| Availability | AP or CP? | **Always writable (AP)**, tunable consistency per request |
| Latency | Targets? | p99 < 10 ms reads and writes within a region |
| Durability | Can we lose acknowledged writes? | No — persisted on ≥ 2 nodes before ack |
| Topology | Multi-AZ? Multi-DC? | Multi-AZ in a region; optional multi-region async |
| Conflicts | Who resolves concurrent writes? | Last-write-wins by default; vector clocks/CRDT as an option |
| Elasticity | Nodes added/removed online? | Yes, with minimal data movement and no downtime |

## 2. Requirements

**Functional:** `put(k, v[, context])`, `get(k) → (v | [v1, v2…], context)`, `delete(k)`; TTL (optional); conditional writes (optional, CAS via lightweight transaction).

**Non-functional**
- **Scalability**: linear by adding nodes; no central coordinator on the data path.
- **High availability**: tolerate node, rack, AZ failures with no manual intervention; writes accepted during partitions ("sloppy quorum").
- **Tunable consistency**: per-operation `R`, `W` against replication factor `N`.
- **Low latency**: single-hop routing; O(1) lookups.
- **Durability**: commit log + replicas.
- **Operability**: online node add/remove, rolling upgrades, repair tooling.
- **Decentralised**: symmetric nodes, no single master (Dynamo/Cassandra); the alternative leader-based design (Bigtable/Spanner/etcd) is discussed in §9.

## 3. Capacity estimation

- **Data**: 100 TB logical × **RF = 3** = **300 TB** physical. Add ~30 % headroom for compaction (LSM needs temp space — size-tiered can need 50 %+ free) and growth → ~**400 TB**.
- **Nodes (storage-bound)**: a node with 8 TB NVMe, run at ≤ 50–60 % utilisation (compaction slack) ≈ 4 TB usable → 400 TB / 4 TB = **~100 nodes**.
- **Throughput**: 1 M ops/s = 800 K reads + 200 K writes. With quorum `R=2, W=2, N=3`: reads touch 2 replicas (or 1 data + 1 digest) → 1.6 M replica reads/s; writes touch all 3 replicas → 600 K replica writes/s. Per node ≈ (1.6 M + 0.6 M) / 100 = **~22 K replica-ops/s** — comfortable for NVMe (a Cassandra node typically sustains 10–50 K ops/s per node depending on hardware/value size).
- **Network**: 1 M ops × ~1 KB ≈ **1 GB/s client-facing**; with replication fan-out 3× writes → +0.4 GB/s inter-node. Across 100 nodes ≈ 14 MB/s per node + repair/streaming overhead. Fine on 10 GbE.
- **Memory**: memtables + bloom filters + key/block cache: Bloom filter at 10 bits/key (≈ 1 % FPR) for 10¹¹ keys (100 TB / 1 KB) × 3 replicas = 3·10¹¹ key copies total → 3·10¹² bits = **~375 GB** across the cluster → ~3.75 GB/node. Plus ~16–32 GB page/row cache; 64–128 GB RAM nodes.
- **Virtual nodes**: 256 vnodes/node × 100 nodes = 25 600 tokens; each vnode ≈ 4 TB/256 ≈ 16 GB of data — a convenient streaming unit.
- **Failure rate**: 100 nodes × ~2–4 %/yr failure → ~3 node losses/year; plus planned rolling restarts. Re-replication of 4 TB at 100 MB/s throttled ≈ 11 h (parallelised across peers via vnodes → ≪ 1 h).

## 4. API design

Client library (smart client) or coordinator gateway; **any node can coordinate** a request.

```text
put(key, value, context=None, consistency=Level, ttl=None) -> {ok, version}
get(key, consistency=Level)                                 -> {values: [v1..vk], context}   # k>1 means conflicting siblings
delete(key, consistency=Level)                              -> ok (writes a tombstone)
cas(key, expected_version, new_value)                       -> ok | conflict           # optional LWT / Paxos
```

Consistency levels (Cassandra naming; Dynamo exposes `R`/`W` numbers):

| Level | Writes wait for | Reads wait for | Use |
|---|---|---|---|
| `ONE` | 1 replica | 1 | lowest latency, weakest |
| `QUORUM` | ⌊N/2⌋+1 | ⌊N/2⌋+1 | default; `R+W>N` → overlap |
| `LOCAL_QUORUM` | quorum in local DC | quorum in local DC | multi-DC without WAN latency |
| `ALL` | all replicas | all | strongest, least available |

Wire protocol: gRPC/binary over TCP with connection pooling; **idempotent puts** (same key + same version/timestamp → safe retry). Include a `context` (vector clock / version) in `get` that the client passes back on `put` so the store can detect causality (§7.2). Requests carry deadlines so slow replicas are abandoned.

## 5. Data model

Logical: a map `key → (value bytes, metadata)`; physical partitioning is by **hash(key)** on a ring.

```text
Record (on disk, per replica):
  key              bytes
  value            bytes          (or tombstone marker)
  version          vector clock {nodeA:3, nodeB:1}   -- or (timestamp_micros) for LWW
  write_ts         int64 µs (hybrid logical clock)
  ttl_expiry       int64 (optional)
  checksum         crc32c

Cluster metadata (gossip-replicated, every node has a full copy):
  ring: sorted list of (token → node) with vnodes, node state {UP, DOWN, JOINING, LEAVING}, dc/rack tags
  schema/keyspace config: replication factor N, strategy (rack/DC aware)

Hint store (local, per node): (target_node, key, value, ts) for hinted handoff
Commit log (append-only), SSTables (immutable sorted files), memtable (in-memory sorted)
```

- **Partition key**: `hash(key)` (e.g. MurmurHash3 / MD5 → 128-bit token). Optionally a composite `(partition_key, clustering_key)` so a partition's rows are stored sorted for efficient range scans (Cassandra model).
- **No secondary index** on the data path by default; global secondary indexes are separate (eventually consistent) tables.
- **Why not SQL?** We need linear write scaling without cross-node joins/transactions — see [SQL vs NoSQL](../05-databases/01-sql-vs-nosql.md), [NoSQL types](../05-databases/02-nosql-types.md).

## 6. High-level architecture

```mermaid
flowchart TB
    CL["Client (smart driver: token-aware routing)"] --> N1
    subgraph Ring["Consistent-hash ring (vnodes), RF = 3, nodes spread across 3 AZs"]
        N1["Node A (coordinator for this request)"]
        N2["Node B (replica)"]
        N3["Node C (replica)"]
        N4["Node D"]
        N5["Node E"]
    end
    N1 -->|"replicate"| N2
    N1 -->|"replicate"| N3
    N1 -. "hint if replica down" .-> N1
    N2 <-->|"gossip (membership, failure detection)"| N4
    N3 <-->|"anti-entropy (Merkle trees)"| N2
    subgraph Node["Inside a node"]
        direction LR
        API["Request coordinator"] --> CLOG["Commit log (sequential)"]
        API --> MEM["Memtable (skip list)"]
        MEM -->|"flush"| SST["SSTables (L0..Ln)"]
        SST --> CMP["Compaction"]
        SST --> BF["Bloom filters + index"]
    end
```

**Write path (`put`, `W=2`, `N=3`)**
1. Client (or LB) sends to any node = **coordinator**; token-aware drivers send straight to a replica.
2. Coordinator hashes the key → token → finds the **N distinct nodes** clockwise on the ring (skipping vnodes of the same physical node/rack to spread across AZs) = the *preference list*.
3. It sends the write to all N replicas in parallel and waits for **W acks**.
4. On each replica: append to the **commit log** (fsync/group commit) → insert into the **memtable** → ack.
5. If a replica is down/slow, the coordinator stores a **hint** (hinted handoff) and still succeeds if W acks arrive (sloppy quorum may use the next healthy node on the ring).
6. Returns success to client after W acks; remaining replicas converge asynchronously.

**Read path (`get`, `R=2`)**
1. Coordinator sends the read to replicas (full data from one, **digest** from others; or all N).
2. Waits for R responses; compares versions. If they differ → returns the newest (LWW) or **all conflicting siblings** (vector clocks) to the client.
3. **Read repair**: writes the winning version back to stale replicas in the background (or synchronously for the queried replicas).
4. On a replica: check memtable → check each SSTable's **Bloom filter** → index lookup → read block (row cache/page cache) → merge by newest timestamp.

## 7. Deep dives

### 7.1 Partitioning with consistent hashing and virtual nodes

**Problem**: `hash(key) % N` reshuffles ~all keys when N changes. **Consistent hashing** (Karger et al.) maps both nodes and keys onto a ring (e.g. 0…2¹²⁷); a key belongs to the first node clockwise. Adding/removing a node moves only ~**1/N** of keys, and only to/from the neighbour.

**Virtual nodes (vnodes)**: each physical node owns many (e.g. 128–256) random tokens.
- ✅ Even load despite random token placement (variance falls as 1/√vnodes).
- ✅ New node steals small slices from *many* peers → parallel streaming, fast bootstrap.
- ✅ Heterogeneous hardware: bigger machine gets more vnodes.
- ❌ More metadata; repair/streaming has many small ranges; a lost node affects many ranges (but gets re-replicated by many peers → faster recovery).

**Replica placement**: the preference list is the next N *distinct physical nodes* clockwise, constrained by rack/AZ awareness (`NetworkTopologyStrategy`): never put two replicas in the same failure domain.

**Alternatives**: fixed hash slots (Redis Cluster 16 384 slots, easier to move explicitly); jump hash (no memory but only add-at-end); rendezvous hashing; range partitioning (HBase/Bigtable/Spanner — supports scans, risks hot ranges). See [sharding](../05-databases/04-sharding-and-partitioning.md), [load-balancing algorithms](../04-load-balancing-and-app-layer/02-load-balancing-algorithms.md).

**Membership**: each node holds the full ring (O(1) routing, "zero-hop DHT"); updates spread by **gossip** — every second a node exchanges versioned state with 1–3 random peers; information reaches all N in O(log N) rounds. Failure detection uses the **phi-accrual detector** (suspicion level rather than binary timeout — adapts to network jitter). See [gossip & quorum](../12-distributed-systems-advanced/06-gossip-quorum-crdt-and-cdc.md).

### 7.2 Replication, quorums, and conflict resolution

**Quorum rule**: with `N` replicas, write quorum `W`, read quorum `R`: if **R + W > N**, any read set intersects the latest successful write set → you see the latest acknowledged write (assuming no sloppy quorums, no clock/ordering anomalies).

| (N, R, W) | Property |
|---|---|
| (3, 2, 2) | Default: tolerates 1 failure for both reads & writes; strong-ish reads |
| (3, 1, 3) | Fast reads, slow/fragile writes (read-heavy, e.g. reference data) |
| (3, 3, 1) | Fast writes, slow reads — rarely sensible |
| (3, 1, 1) | Eventual consistency, max availability/latency; may read stale |

⚠️ Quorums are **not** linearizable by themselves: concurrent writers, sloppy quorums, or a failed write that landed on 1 replica (and is later read-repaired) produce anomalies. For linearizable ops use a consensus path (Paxos/Raft "lightweight transactions", [consensus](../12-distributed-systems-advanced/01-consensus-paxos-raft.md)).

**Conflict detection with vector clocks.** Each value carries a vector `{node: counter}`. A coordinator increments its own counter on write. Comparing clocks `A` and `B`: if every entry of A ≤ B → A is an ancestor (discard A); if neither dominates → **concurrent** → keep both as *siblings* and let the application (or CRDT) merge. Example:

```text
put(cart) at A      -> D1 [A:1]
put at A (no ctx)?  -> D2 [A:2] supersedes D1
Client X reads D2, writes via B -> D3 [A:2, B:1]
Client Y reads D2, writes via C -> D4 [A:2, C:1]
get() sees D3 and D4 : neither ancestor -> siblings; client merges -> D5 [A:2, B:1, C:1, A:3]
```
Vector clocks can grow; Dynamo truncates old entries (accepting rare false conflicts). Riak used *dotted version vectors*. See [time & ordering](../12-distributed-systems-advanced/03-time-clocks-and-ordering.md).

**Last-write-wins (LWW)** (Cassandra, DynamoDB default): pick the highest timestamp. Simple, no siblings, but **silently drops concurrent writes** and depends on clock sync (use NTP/HLC; a skewed clock can resurrect old data). Fine for idempotent "overwrite" workloads (profile, session), wrong for counters/carts.

**CRDTs** (counters, OR-sets) give automatic, mathematically safe merges where the data type allows. 

### 7.3 Handling failures: sloppy quorum, hinted handoff, read repair, anti-entropy

| Mechanism | Fixes | How |
|---|---|---|
| **Sloppy quorum** | Availability during node/partition failure | If a replica in the preference list is down, write to the next healthy node on the ring (outside the top-N) |
| **Hinted handoff** | Temporary failure | The stand-in node stores `(intended_node, key, value)` hints and replays them when the target returns (hint TTL ~3 h; beyond that rely on repair) |
| **Read repair** | Divergence seen on reads | Coordinator pushes newest version to stale replicas after a quorum read; probabilistic for non-quorum reads |
| **Anti-entropy with Merkle trees** | Permanent divergence, long outages, silent corruption | Each node keeps a Merkle (hash) tree per token range; compare roots with a peer, descend only into differing subtrees, stream just the differing keys. Run periodically (`nodetool repair`) |
| **Tombstones & GC grace** | Deletes must propagate | `delete` writes a tombstone with timestamp; retained `gc_grace_seconds` (default 10 days in Cassandra) so every replica sees it before compaction purges it — otherwise "zombie" data returns |
| **Failure detection** | Don't wait forever | Phi-accrual + gossip; mark `DOWN`, not removed (decommission is explicit) to avoid rebalancing storms on flaps |
| **Multi-DC** | Region loss | `NetworkTopologyStrategy` with replicas per DC; `LOCAL_QUORUM` for local latency; async WAN replication |

**Permanent node loss**: replace with a new node taking over the dead one's tokens ("replace address") and stream from surviving replicas; then run repair.

### 7.4 Single-node storage engine: LSM tree

Because writes are 20 % at 200 K/s/cluster and values are small, an **LSM-tree** (Log-Structured Merge) gives sequential-write throughput and compresses well — the engine in Cassandra, RocksDB/LevelDB, HBase, Scylla. (B-trees favour reads and in-place updates; see [SQL tuning & indexing](../05-databases/06-sql-tuning-and-indexing.md).)

```mermaid
flowchart LR
    W["put(k,v)"] --> CL["1. Commit log (append, durable)"]
    W --> MT["2. Memtable (sorted, in RAM)"]
    MT -->|"size threshold, e.g. 64-256 MB"| F["3. Flush -> immutable SSTable (L0)"]
    F --> C["4. Background compaction (merge, drop tombstones/overwritten)"]
    C --> L1["Larger sorted runs L1..Ln"]
    R["get(k)"] --> MT
    R --> BF["Bloom filter per SSTable"]
    BF --> IDX["sparse index -> data block"]
```

- **Write**: sequential append to commit log + in-memory insert → O(1) disk I/O per write; ack without random writes. Group commit amortises `fsync` (trade latency vs durability: `periodic` vs `batch` commit-log sync).
- **Read**: memtable → SSTables newest to oldest. **Bloom filters** (~1 % FPR) skip most SSTables → typical read touches 1–2 files. Index + block cache serve the rest.
- **Compaction strategies**:

| Strategy | Write amp | Read amp | Space amp | Best for |
|---|---|---|---|---|
| **Size-tiered (STCS)** | Low | High | High (up to 2×) | Write-heavy, time-ordered inserts |
| **Leveled (LCS)** | High (~10×) | Low (≈1 SSTable/level) | Low (~1.1×) | Read-heavy, update-heavy |
| **Time-window (TWCS)** | Low | Low within window | Low | TTL/time-series data |

- **Delete** = tombstone; space reclaimed at compaction after `gc_grace`.
- **Crash recovery**: replay commit log into a new memtable; SSTables are immutable so never corrupt.
- Paper: O'Neil et al., *The Log-Structured Merge-Tree* (1996); Bigtable (2006) popularised memtable/SSTable.

### 7.5 Putting consistency back: tunable and "strong when needed"
- Per-request levels (above). For **read-your-writes**, route a client's session to the same coordinator/replica or use `LOCAL_QUORUM` both ways.
- **Lightweight transactions / CAS**: Paxos round per key for `IF NOT EXISTS`/`IF version = x` (4 round trips, ~4–10× latency) — use sparingly (unique usernames, locks).
- **PACELC** view: under partition (P) pick A over C; else (E) trade latency vs consistency per request. See [CAP/PACELC](../02-cap-consistency-availability/01-cap-theorem.md).

## 8. Scaling, bottlenecks & failure modes

| Concern | Symptom | Mitigation |
|---|---|---|
| **Hot partition/key** | One replica set saturated | Key salting / write sharding for counters, client-side caching, cache layer ([distributed cache](05-distributed-cache.md)), adaptive capacity (DynamoDB splits hot partitions), bigger N for reads of hot read-only keys |
| **Large partitions** | Slow repairs, GC pauses | Cap partition size (< 100 MB), bucket time-series keys (`sensor#2026-11-29`) |
| **Compaction backlog** | Read amplification, latency spikes | Throttle, more I/O headroom, TWCS for TTL data, separate compaction thread pool, monitor pending compactions |
| **Tombstone overload** | Range scans slow/timeouts | TTL-aware compaction, avoid queue patterns, lower `gc_grace` only if repair runs often |
| **Bootstrap storm** | Adding many nodes at once | One-at-a-time (or limited) joins; throttle streaming (`stream_throughput`) |
| **AZ failure** | Lose 1/3 replicas | RF=3 across 3 AZs; `QUORUM` still met (2/3); no action; hints accumulate |
| **Split brain / partition** | Both sides accept writes | Expected (AP); resolved by vectors/LWW + repair; for strict needs use LWT |
| **Clock skew** | LWW anomalies | NTP/chrony, HLC, reject writes with future timestamps beyond bound |
| **GC / noisy neighbours** | p99 spikes | Off-heap memtables, speculative retry (send to another replica if > p99), dynamic snitch |
| **10× growth** | 1 000 nodes | Add nodes in racks; vnodes keep movement ~1/N; gossip scales (but tune); consider multi-cluster sharding by tenant; federate metadata |

**What breaks first**: usually *compaction/IO and large partitions*, not CPU; then repair duration (days for a 4 TB node) — design token-range incremental repair and monitor "time since last repair < gc_grace".

## 9. Trade-offs & alternatives

| Choice | Dynamo-style (AP, leaderless) | Leader-based CP (Bigtable/HBase, Spanner, etcd, CockroachDB) |
|---|---|---|
| Consistency | Eventual / tunable | Strong (linearizable per key/range) |
| Availability under partition | High (sloppy quorum) | Minority side unavailable |
| Write path | Any replica; low latency | Via leader; Raft/Paxos majority |
| Conflicts | Siblings/LWW | None (serial order) |
| Range scans | Limited (hash partitioned) | Natural (range partitioned, sorted) |
| Complexity | Repair, clocks, tombstones | Leader election, range splits/merges |
| Examples | Dynamo, Cassandra, Riak, Voldemort, ScyllaDB | Bigtable, HBase, Spanner, TiKV, etcd |

Other decisions: **vector clocks vs LWW** (correctness vs simplicity), **vnodes vs fixed slots**, **LSM vs B-tree** (write vs read amp), **pull vs push gossip**, **client-side vs server-side coordination** (smart clients save a hop; proxies simplify clients), **RF 3 vs 5** (more failure tolerance, 67 % more storage).

## 10. Follow-up questions (with answers)

1. **What does CAP say about your design?** During a partition we remain available (AP) and reconcile later; in normal operation we offer tunable consistency per request (PACELC: PA/EL by default, PC/EC with `R+W>N` or LWT).
2. **R + W > N — does that guarantee linearizability?** No. It guarantees overlap of the read and write sets, giving you the latest *acked* write in simple cases, but sloppy quorums, concurrent writes, partial failed writes, and LWW clock skew can still return stale/non-linearizable results. Use consensus (Paxos/Raft) for linearizable CAS.
3. **How do you add a node without downtime?** New node picks vnodes (tokens), enters `JOINING`, streams the ranges it will own from current replicas while still serving old data; when done it becomes `UP` and old replicas drop the moved ranges after cleanup. Throttle streaming; add nodes one by one.
4. **How does a coordinator know which nodes hold a key?** Every node has the full ring via gossip; it hashes the key and walks clockwise collecting N distinct nodes across failure domains — a zero-hop lookup.
5. **What are hinted handoff and its limits?** A stand-in stores writes meant for a down replica and replays on return; bounded in time/space (hint window ~3 h); not a durability guarantee — anti-entropy repair is still required; it also can overload a just-recovered node (throttle).
6. **How do Merkle trees help?** They let two replicas compare millions of keys by exchanging a few hashes; descend only mismatched branches, so repair bandwidth ∝ number of differing keys, not dataset size.
7. **Vector clocks vs LWW?** VC detect concurrency and preserve both writes at the cost of metadata growth and app-level merging; LWW is simple/small but loses concurrent updates and depends on synchronised clocks. Choose LWW for overwrite-only data, VC/CRDT for things like carts/sets/counters.
8. **How do deletes work and what is the "zombie" problem?** Tombstones propagate like writes; if a node is down longer than `gc_grace` and a tombstone is compacted away elsewhere, the old value on the returning node resurrects. Run repair within `gc_grace`; replace nodes that were down too long.
9. **Why LSM instead of B-tree?** Sequential writes (high ingest), good compression, immutable files simplify replication/backup, at the cost of read/space amplification and compaction I/O; Bloom filters and leveled compaction recover read performance.
10. **How would you support range queries?** Use a composite key: hash on partition key for distribution, sort on clustering key within a partition. Cross-partition range scans require range partitioning (a different design) or secondary structures; discuss the hot-spot trade-off.
11. **How do you handle a hot key?** Detect (sampling), cache above the store, split writes (`key#shard_i`) and merge on read, raise per-key replicas for read-hot data, or isolate (adaptive capacity). Quorum can't fix it — all replicas of the key are the hot set.
12. **How do you guarantee durability on a single node?** Commit log with fsync (group-commit) before ack, multiple replicas in different AZs, checksums on SSTables, periodic snapshot to object storage, and repair for bit rot.
13. **How would multi-region work?** Replicas per DC, `LOCAL_QUORUM` for latency, async cross-DC replication with LWW/VC reconciliation; conflicts are more frequent so prefer CRDTs or home-region ownership per key.

## 11. Level calibration

| Level | Expected |
|---|---|
| **Mid** | Hash partitioning, replication factor, leader vs leaderless, consistent hashing basics, mentions quorum and eventual consistency; a reasonable single-node story (WAL + memtable). |
| **Senior** | Derives Dynamo's mechanisms: vnodes, preference list across AZs, tunable `N/R/W`, hinted handoff, read repair, Merkle-tree anti-entropy, vector clocks vs LWW with failure scenarios; LSM internals incl. Bloom filters, compaction trade-offs, tombstones; capacity math (nodes, bloom memory, repair time). |
| **Staff** | Positions AP vs CP with business-driven choices, LWT/consensus bolt-on, multi-DC strategy, operations (repair scheduling, compaction tuning, rolling upgrades, capacity/skew management, SLOs, noisy neighbours), data-model guidance for clients (partition sizing, hot keys), migration/versioning story, security/multi-tenancy (quotas, encryption at rest), cost model; critiques own design (what Dynamo got wrong → Dynamo*DB* moved to leader-per-partition/Multi-Paxos). |

## 12. Pitfalls / red flags

- ❌ `hash % N` partitioning with no plan for resizing.
- ❌ Saying "just use quorum so it's strongly consistent" without caveats.
- ❌ One replica per node but all replicas in the same rack/AZ.
- ❌ Ignoring conflict resolution entirely ("last write wins" with unsynced clocks, unmentioned).
- ❌ No story for **deletes** (tombstones) or for repair — only happy-path writes.
- ❌ Master node for all writes yet claiming "always available".
- ❌ Choosing a B-tree on HDD for 20 % random writes at scale without justification; or LSM without mentioning compaction costs and read amplification.
- ❌ Forgetting capacity maths (nodes, memory for Bloom filters, repair time).
- ❌ Confusing a *cache* (data loss OK) with a *store* (durability required).

## 13. Roadmap concepts used (cross-links) & sources

**In this repo**
- [CAP theorem](../02-cap-consistency-availability/01-cap-theorem.md) · [Availability vs consistency](../02-cap-consistency-availability/02-availability-vs-consistency.md) · [Consistency patterns](../02-cap-consistency-availability/03-consistency-patterns.md)
- [Replication](../05-databases/03-replication.md) · [Sharding & consistent hashing](../05-databases/04-sharding-and-partitioning.md) · [NoSQL types](../05-databases/02-nosql-types.md) · [SQL tuning & indexing (B-tree vs LSM)](../05-databases/06-sql-tuning-and-indexing.md)
- [Consensus: Paxos/Raft](../12-distributed-systems-advanced/01-consensus-paxos-raft.md) · [Time, clocks, ordering](../12-distributed-systems-advanced/03-time-clocks-and-ordering.md) · [Probabilistic data structures (Bloom, Merkle)](../12-distributed-systems-advanced/04-probabilistic-data-structures.md) · [Gossip, quorum, CRDT, CDC](../12-distributed-systems-advanced/06-gossip-quorum-crdt-and-cdc.md)
- [Redis & distributed caching](../06-caching/04-redis-and-distributed-caching.md) · [Distributed cache case study](05-distributed-cache.md) · [Distributed lock service](25-distributed-lock-service.md)
- **LLD:** [Hash map](../../LLD/06-lld-problems/12-hash-map.md) (bucket/rehash fundamentals behind partitioning)

**External**
- [Dynamo: Amazon's Highly Available Key-value Store (SOSP 2007)](https://www.allthingsdistributed.com/files/amazon-dynamo-sosp2007.pdf)
- [Bigtable: A Distributed Storage System for Structured Data (OSDI 2006)](https://research.google.com/archive/bigtable-osdi06.pdf)
- [Cassandra — A Decentralized Structured Storage System (Lakshman & Malik)](https://www.cs.cornell.edu/projects/ladis2009/papers/lakshman-ladis2009.pdf)
- [Apache Cassandra documentation — architecture (dynamo, storage engine, repair)](https://cassandra.apache.org/doc/latest/cassandra/architecture/overview.html)
- [O'Neil et al. — The Log-Structured Merge-Tree (LSM-Tree)](https://www.cs.umb.edu/~poneil/lsmtree.pdf)
- [Karger et al. — Consistent Hashing and Random Trees (STOC 1997)](https://dl.acm.org/doi/10.1145/258533.258660)
- [Hayashibara et al. — The φ Accrual Failure Detector](https://ieeexplore.ieee.org/document/1353004)
- [Amazon DynamoDB paper (USENIX ATC 2022) — evolution beyond Dynamo](https://www.usenix.org/conference/atc22/presentation/elhemali)
- [ByteByteGo system-design-101](https://github.com/ByteByteGoHq/system-design-101) · [system-design-primer](https://github.com/donnemartin/system-design-primer)
