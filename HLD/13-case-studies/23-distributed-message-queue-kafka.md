# Design a Distributed Message Queue (Kafka-style Log)

> **Difficulty:** Hard · **Frequently reported at:** Confluent, LinkedIn, Uber, Amazon, Meta, Google, Stripe (listed in Alex Xu Vol. 2 "Distributed Message Queue" chapter, Hello Interview and ByteByteGo lists) · **Time budget:** 45 min
> **Roadmap topics exercised:** [Kafka & event streaming](../07-asynchronism/05-kafka-and-event-streaming.md), [Message queues](../07-asynchronism/01-message-queues.md), [Pub/Sub](../07-asynchronism/06-publish-subscribe.md), [Replication](../05-databases/03-replication.md), [Consensus (Raft)](../12-distributed-systems-advanced/01-consensus-paxos-raft.md), [Quorum](../12-distributed-systems-advanced/06-gossip-quorum-crdt-and-cdc.md), [Back pressure](../07-asynchronism/03-back-pressure.md)
> **LLD sibling:** [Pub-sub system (LLD)](../../LLD/06-lld-problems/17-pub-sub-system.md)

## 1. Problem statement & clarifying questions

Design a **distributed, durable, high-throughput messaging system**: producers publish messages to **topics**, consumers read them (at their own pace, possibly many independent groups), with replay, ordering guarantees and horizontal scalability — i.e. an Apache Kafka / Pulsar / Redpanda-class system, not a "task queue".

**Ask:**
- *Queue or log?* Do consumers need **replay** and multiple independent readers (log) or competing consumers with delete-on-ack (queue)? (assume log-first; show how to emulate queue semantics)
- *Throughput/latency:* millions of msgs/s cluster-wide, single-digit-ms publish latency at p99 acceptable up to ~10s of ms?
- *Ordering:* global? per key? (per-partition ordering; no global order)
- *Delivery semantics:* at-most/at-least/exactly-once? (at-least-once default; exactly-once *effect* via idempotent producer + transactions)
- *Durability:* can we lose acknowledged messages? (no, with `acks=all` + min ISR)
- *Retention:* time/size-based (days) or forever/compacted?
- *Message size:* ~1 KB typical, ≤ 1 MB.
- *Multi-tenancy, quotas, security (TLS/SASL/ACLs)?* mention.

## 2. Requirements

**Functional**
1. Create topics with N partitions and replication factor R.
2. Producers `send(topic, key, value)`; routed to a partition (key hash / round robin / custom).
3. Consumers subscribe via **consumer groups**; each partition consumed by exactly one member of a group; groups independent.
4. Consumers track **offsets**; can seek/replay to any retained offset.
5. Retention (time/size) and optional **log compaction** (latest value per key).
6. Admin: add partitions, reassign, quotas, ACLs.

**Non-functional**
| Property | Target |
|---|---|
| Throughput | ≥ 1M msgs/s & 1 GB/s cluster; linear scaling with brokers/partitions |
| Latency | End-to-end p99 < 10–50 ms; produce ack p99 < 10 ms (acks=1) / ~15–30 ms (acks=all) |
| Durability | No loss of acked messages with `acks=all`, `min.insync.replicas ≥ 2`, R=3 |
| Availability | Survive broker loss; leader re-election in seconds |
| Ordering | Total order within a partition |
| Scalability | Thousands of partitions per broker, 100s of brokers |
| Fault tolerance | Tolerate R−1 broker failures w/o loss (with unclean election disabled) |

## 3. Capacity estimation

```
Target workload             = 1,000,000 msgs/s, avg 1 KB  → 1 GB/s ingress (8 Gbps)
Replication factor 3        → disk write = 3 GB/s cluster-wide; inter-broker replication traffic = 2 GB/s
Retention 3 days            = 1 GB/s × 86,400 × 3 = 259 TB raw per replica set → ×3 = ~777 TB on disk (compress ~3–4× → ~220 TB)
Broker spec (per node)      : 10 × 4 TB NVMe/HDD RAID/JBOD = 40 TB, 25 Gbps NIC, ~64–128 GB RAM (page cache!)
Brokers for storage         = 777 TB / (40 TB × 0.6 usable fill) ≈ 32 ; for network: ingress+replication+consumers
   Per broker net           = (ingress share + 2 repl-in + 2 repl-out + consumers ×fanout 3 out) → ~ 1 GB/s /32 ×(1+2+3)=~190 MB/s ≈ 1.5 Gbps ✔
Partitions                  = target per-partition throughput ≈ 10–50 MB/s write ; for 1 GB/s with headroom, 200–500 partitions per hot topic; cluster ~ 10–50k partitions total (≈ 1–2k per broker including replicas)
Consumer parallelism        ≤ #partitions per group (plan partitions = 2–3× expected max consumers)
Metadata size               = 50k partitions × ~1 KB = 50 MB → trivial but controller work scales with partitions
Producer batching           = batch.size 64–256 KB + linger.ms 5–20 → 100–400 msgs per batch → ~5–10k produce requests/s cluster wide (not 1M)
```
Key insight: **sequential disk I/O + page cache + batching + zero-copy** — not RAM-only — is why Kafka sustains GB/s on commodity disks (HDD sequential ≈ 100–200 MB/s each; SSD GB/s). See deep dive 7.1.

## 4. API design

Binary TCP protocol (length-prefixed, versioned requests); client libraries do batching, retries, partitioning. Conceptual API:

```text
# Producer
send(topic, key?, value, headers?, partition?) -> Future<RecordMetadata{partition, offset, timestamp}>
  config: acks = 0 | 1 | all ; retries ; enable.idempotence=true ; batch.size ; linger.ms ; compression.type ; max.in.flight ; transactional.id

# Consumer
subscribe(topics | pattern) ; assign(partitions)         # group-managed vs manual
poll(timeout) -> records[]                               # pull-based
commit(offsets) | auto-commit(interval) ; seek(partition, offset) ; seekToBeginning/End ; seekByTimestamp
  config: group.id ; auto.offset.reset = earliest|latest ; max.poll.records ; isolation.level = read_committed

# Admin
createTopic(name, partitions, replicationFactor, configs{retention.ms, cleanup.policy=delete|compact, min.insync.replicas})
alterPartitions / reassignPartitions / describeGroup / resetOffsets / quotas / ACLs

# Wire-level requests (conceptual)
ProduceRequest{acks, timeout, topic->partition->recordBatch}   ; FetchRequest{topic, partition, fetchOffset, maxBytes, maxWait, minBytes}
Metadata, JoinGroup, SyncGroup, Heartbeat, OffsetCommit, OffsetFetch, FindCoordinator, InitProducerId, AddPartitionsToTxn, EndTxn
```
**Pull vs push:** consumers *pull* with long-poll (`fetch.min.bytes`, `fetch.max.wait`) → consumer controls rate (natural [back pressure](../07-asynchronism/03-back-pressure.md)), batching, replay; trade-off: idle polling latency (mitigated by long poll). Push (RabbitMQ) = lower latency per message but needs flow control (prefetch/credits).

## 5. Data model

**Topic → Partitions → Segments → Records.**

```text
topic "orders" (partitions = 3, RF = 3)
  partition 0 : leader broker 2, replicas [2,5,7], ISR [2,5,7]
     /data/orders-0/
        00000000000000000000.log        <- segment file, base offset 0
        00000000000000000000.index      <- sparse offset index: relative offset -> file position
        00000000000000000000.timeindex  <- timestamp -> offset
        00000000000000368769.log        <- next segment, base offset 368769 (active segment = last)
        leader-epoch-checkpoint , partition.metadata
```
**Record batch (on disk = on wire = in page cache, same bytes):**
```text
baseOffset(8) | batchLength(4) | partitionLeaderEpoch(4) | magic(1) | crc(4) | attributes(2: compression, txn, control) |
lastOffsetDelta | firstTimestamp | maxTimestamp | producerId | producerEpoch | baseSequence | recordCount |
records[ {attrs, timestampDelta, offsetDelta, keyLen, key, valueLen, value, headers} ... ]  (compressed as a unit)
```
**Cluster metadata** (controller state): topics, partitions, replica assignments, ISR, leader & **leader epoch**, configs, ACLs, consumer group state. Stored in the **KRaft quorum** (Raft-replicated metadata log, replaced ZooKeeper — KIP-500) — see [consensus](../12-distributed-systems-advanced/01-consensus-paxos-raft.md).

**Consumer offsets:** internal compacted topic `__consumer_offsets` (key = `(group, topic, partition)`, value = offset+metadata), 50 partitions by default; group coordinator = leader of partition `hash(group.id) % 50`. Transaction state: `__transaction_state`.

**Indexing:** offset index is *sparse* (one entry per ~4 KB of log) → binary search the index then linear scan a few KB; time index similar. Lookup by offset: find segment by base offset (sorted map) → index → file position → sequential read.

## 6. High-level architecture

```mermaid
flowchart LR
  subgraph Producers
    P1[Producer A]
    P2[Producer B]
  end
  subgraph Cluster["Broker cluster"]
    direction TB
    C[KRaft Controller quorum: metadata, leader election]
    B1["Broker 1: P0 leader, P1 follower"]
    B2["Broker 2: P1 leader, P2 follower"]
    B3["Broker 3: P2 leader, P0 follower"]
  end
  subgraph ConsumerGroupX["Consumer group X"]
    C1[Consumer 1 -> P0]
    C2[Consumer 2 -> P1]
    C3[Consumer 3 -> P2]
  end
  subgraph ConsumerGroupY["Consumer group Y - independent"]
    D1[Consumer -> P0,P1,P2]
  end
  P1 -->|"produce (batch), key hash -> partition"| B1
  P2 --> B2
  B1 <-->|replicate| B3
  B2 <-->|replicate| B1
  B3 <-->|replicate| B2
  C -.metadata.-> B1
  C -.metadata.-> B2
  C -.metadata.-> B3
  B1 -->|fetch| C1
  B2 -->|fetch| C2
  B3 -->|fetch| C3
  B1 --> D1
  B2 --> D1
  B3 --> D1
  C1 -.offset commit.-> B2
```

**Write path**
1. Producer fetches metadata (partition → leader) and caches it.
2. `send()` → serializer → **partitioner** (`murmur2(key) % numPartitions`; null key → sticky/round-robin per batch) → per-partition **batch** in an accumulator; `Sender` thread flushes when `batch.size` or `linger.ms` hit; compress batch.
3. Leader appends the batch to the active segment's log (page cache, `write()`), assigns offsets, updates leader epoch; followers **fetch** (they are consumers of the leader) and append.
4. Leader advances **high watermark (HW)** = min(LEO of all ISR members); with `acks=all` the leader responds when the batch ≤ HW (all ISR have it). Consumers can only read up to HW.
5. Flush to disk is async by OS (`fsync` rarely) — durability comes from replication, not fsync per message.

**Read path:** consumer sends `FetchRequest(offset)` to the leader of each assigned partition; broker looks up segment/index, and uses **`sendfile` (zero-copy)** from page cache to socket (or disk → NIC via DMA) — no user-space copy; returns a batch ≤ `max.bytes`; consumer processes and commits offsets.

## 7. Deep dives

### 7.1 Why the log is fast: segments, sequential I/O, page cache, zero-copy, batching

1. **Append-only log per partition** → purely sequential writes (HDD sequential ≈ 100–200 MB/s, SSD ≥ 1 GB/s); no random seeks, no in-place updates, no B-tree maintenance.
2. **OS page cache is the cache**: Kafka doesn't maintain its own heap cache (avoids GC and double-caching); recent data is served from RAM when consumers keep up (tail reads), cold data via sequential disk reads. A broker restart keeps cache warm because it's the OS's.
3. **Zero-copy** (`sendfile(2)`): classic path = disk→kernel buffer→user buffer→socket buffer→NIC (4 copies, 2 syscalls context switch); `sendfile` = disk/page cache→NIC (DMA gather) with no user-space copies; works because on-disk bytes == wire bytes (no per-record re-encoding). Caveat: with TLS, data must pass through user space (encryption) → loses zero-copy benefit, costing CPU.
4. **Batching everywhere:** producer batches, broker stores batches as the unit, replication fetches batches, consumers fetch batches; **end-to-end compression** (producer compresses batch, broker stores compressed, consumer decompresses) saves network and disk (zstd/lz4/snappy).
5. **Segments** (default 1 GB or 7 days): old data is deleted by *dropping whole segment files* (O(1)), not per-record deletion; retention by time (`retention.ms`) or size (`retention.bytes`). Active segment rolls on size/time.
6. **Sparse indexes** keep memory tiny and lookup O(log n) + small scan.
7. **Partition count trade-offs:** more partitions ⇒ more parallelism but more open files, more leader elections to recover, longer unavailability on broker failure, more replication overhead & memory for batches; rule of thumb: ≤ ~4k partitions/broker, ≤ ~200k per cluster (KRaft raises limits).

### 7.2 Replication: leader/follower, ISR, high watermark, leader election, durability

**Model:** each partition has one **leader** (all reads/writes) and R−1 **followers** that pull. **ISR (in-sync replicas)** = replicas that are caught up within `replica.lag.time.max.ms` (default ~30 s in modern versions; originally message-lag based).

- **High watermark (HW):** offset below which all ISR have the data = what consumers may read. **LEO** = log end offset per replica. Leader tracks follower LEOs from fetch requests.
- **`acks`:** `0` fire-and-forget; `1` leader wrote it (lost if leader dies before followers fetch); `all` leader waits until all ISR replicate. Combined with `min.insync.replicas=2` (with R=3): a write is acked only if ≥2 replicas (incl. leader) have it; if ISR shrinks below 2, producers get `NotEnoughReplicas` → **choose consistency over availability** (CP) for that partition.
- **Leader election:** when a leader dies, the controller picks the **new leader from the ISR** (clean election). **Unclean leader election** (allowing an out-of-sync replica) trades durability for availability (AP) — off by default; may lose acked messages and cause log divergence.
- **Leader epochs:** each leadership term has an incrementing epoch recorded with offsets; new followers/restarted brokers **truncate to the offset where the epoch diverged** (fixes the old HW-based truncation data-loss/divergence bug, KIP-101). Fencing: stale leaders' requests rejected by epoch.
- **Failure of follower:** leader removes it from ISR (shrink); when it catches up it rejoins (expand).
- **Rack awareness:** replicas spread across racks/AZs (`broker.rack`) so an AZ loss keeps quorum; cross-AZ network costs real money → follower fetching (KIP-392: consumers read from nearest replica) reduces cross-AZ egress.

Durability scenarios (R=3, min ISR=2, acks=all):
| Event | Result |
|---|---|
| 1 broker down | Writes continue (ISR=2); reads continue; no loss |
| 2 brokers down | ISR=1 < min ISR → produce rejected (reads OK) — no data loss; availability reduced |
| Leader crash after ack | Ack implies ≥2 replicas had it → new leader from ISR has it |
| Network partition isolates leader | Leader shrinks ISR (followers unreachable) → <min ISR → stops accepting acks=all writes; controller elects new leader; old leader fenced via epoch |

### 7.3 Consumer groups, offsets and rebalancing

- **Group = logical subscriber.** Partitions of subscribed topics are **divided among members**; each partition → exactly one consumer in the group at a time (that gives per-partition order and no duplicate processing within group). Different groups each get **all** messages (pub/sub); one group with N consumers = queue-like competing consumers.
- **Parallelism ≤ #partitions;** extra consumers sit idle → plan partition count accordingly.
- **Group coordinator** (a broker) manages membership via `JoinGroup/SyncGroup/Heartbeat`; group leader (a consumer) computes assignment with a strategy: range, round-robin, **sticky**, cooperative-sticky (incremental rebalance — only moved partitions pause).
- **Rebalance** is triggered by member join/leave/crash (missed heartbeats beyond `session.timeout.ms`), `max.poll.interval.ms` exceeded (slow processing), or partition changes. "Stop-the-world" eager rebalance pauses all consumption → use cooperative protocol and **static membership** (`group.instance.id`) to avoid rebalance on rolling restarts.
- **Offsets:** per `(group, topic, partition)` the *next* offset to read. Commit modes:
  - **Auto-commit** (periodic) → can lose or duplicate on crash.
  - **Manual commit after processing** → **at-least-once** (crash before commit ⇒ reprocess); handlers must be idempotent.
  - **Commit before processing** → **at-most-once** (crash after commit ⇒ message skipped).
  - Store offsets **with the result in the same transaction** (e.g., DB) → effectively exactly-once into that DB.
- **Lag** = log-end-offset − committed offset: the key health metric (alert on growth).
- **Ordering:** guaranteed per partition; so choose key = entity id (user/order) to keep related events ordered; changing partition count remaps keys (break ordering for in-flight) → over-provision partitions up front.
- **Retries / DLQ:** Kafka itself has no per-message ack/redelivery; implement retry topics (`orders.retry.1m`, `.10m`) and a **dead-letter topic**; avoid blocking the partition on a poison pill.
- **Queue semantics emulation:** need per-message ack/visibility timeout/priority/delay? Use SQS/RabbitMQ/Pulsar shared subscription, or build on top (retry topics). Kafka 4.x "queues for Kafka" (share groups, KIP-932) is adding this natively — mention as evolving.

### 7.4 Delivery guarantees: idempotent producer, transactions, exactly-once

- **Producer retries can duplicate** (ack lost) and **reorder** (retry batch 1 after batch 2 succeeded with `max.in.flight>1`).
- **Idempotent producer** (`enable.idempotence=true`): broker assigns `producerId` (PID) + epoch; producer attaches monotonically increasing **sequence number per (PID, partition)**; broker keeps last 5 batches' sequences per PID → duplicates detected & dropped, out-of-order rejected → exactly-once **per partition per producer session**, with ordering preserved up to 5 in-flight.
- **Transactions** (`transactional.id`): atomic writes across partitions/topics + consumer offset commits (`sendOffsetsToTransaction`): *consume–transform–produce* loop gets **exactly-once semantics inside Kafka** (Kafka Streams `processing.guarantee=exactly_once_v2`). Mechanism: transaction coordinator + `__transaction_state` log; two-phase commit writing **control markers** (COMMIT/ABORT) into each partition; consumers with `isolation.level=read_committed` read only up to the **last stable offset (LSO)** and skip aborted records.
- **Limits:** EOS covers Kafka→Kafka; side effects to external systems (DB, HTTP) still need **idempotent writes / transactional outbox** (see [idempotent operations](../07-asynchronism/04-idempotent-operations.md)). "Exactly-once delivery" doesn't exist; **exactly-once effect** = at-least-once + dedupe/idempotency.

### 7.5 Log compaction, retention and tiered storage (brief)
- `cleanup.policy=compact`: retains **latest record per key** (tombstone = null value deletes the key after `delete.retention.ms`); cleaner thread rewrites older segments; used for changelogs, `__consumer_offsets`, state restore (table ↔ stream duality).
- Retention `delete` vs `compact` vs both; time index supports "seek to timestamp".
- **Tiered storage** (KIP-405): older segments offloaded to S3/object storage; brokers keep hot tail → decouples storage from compute, cheaper long retention.

### 7.6 Worked example: a miniature log with segments, offsets and a consumer group (runnable)

```python
import bisect, zlib

class Partition:
    """Toy partition: append-only segments + sparse index; consumers read by offset."""
    def __init__(self, segment_size=3):
        self.segment_size, self.segments = segment_size, [[]]     # list of segments; each = list of (offset, key, value)
        self.base_offsets, self.next_offset = [0], 0
    def append(self, key, value):
        if len(self.segments[-1]) >= self.segment_size:           # roll the active segment
            self.segments.append([]); self.base_offsets.append(self.next_offset)
        self.segments[-1].append((self.next_offset, key, value)); self.next_offset += 1
        return self.next_offset - 1
    def read(self, offset, max_records=10):
        s = bisect.bisect_right(self.base_offsets, offset) - 1    # find segment by base offset (index lookup)
        out = []
        while s < len(self.segments) and len(out) < max_records:
            out += [r for r in self.segments[s] if r[0] >= offset][: max_records - len(out)]
            s += 1
        return out
    def delete_old_segments(self, keep=1):                         # retention = drop whole segment files
        while len(self.segments) > keep:
            self.segments.pop(0); self.base_offsets.pop(0)

class Topic:
    def __init__(self, n): self.parts = [Partition() for _ in range(n)]
    def send(self, key, value):
        p = zlib.crc32(key.encode()) % len(self.parts)             # key hash -> partition (per-key ordering)
        return p, self.parts[p].append(key, value)

class Group:
    def __init__(self, topic, members):
        self.topic, self.offsets = topic, {}                       # committed offsets per partition
        self.assign = {m: [p for p in range(len(topic.parts)) if p % len(members) == i] for i, m in enumerate(members)}
    def poll(self, member):
        out = []
        for p in self.assign[member]:
            recs = self.topic.parts[p].read(self.offsets.get(p, 0))
            out += [(p, r) for r in recs]
            if recs: self.offsets[p] = recs[-1][0] + 1             # commit AFTER processing -> at-least-once
        return out

t = Topic(2)
for i in range(8): t.send(f"user{i % 6}", f"event-{i}")
g = Group(t, ["c1", "c2"])
print("c1:", [(p, r[0], r[1], r[2]) for p, r in g.poll("c1")])
print("c2:", [(p, r[0], r[1], r[2]) for p, r in g.poll("c2")])
print("c1 again (nothing new):", g.poll("c1"))
print("segments p1:", [len(s) for s in t.parts[1].segments], "base offsets:", t.parts[1].base_offsets)
```
Real output (tuples are `(partition, offset, key, value)`):
```text
c1: [(0, 0, 'user4', 'event-4'), (0, 1, 'user5', 'event-5')]
c2: [(1, 0, 'user0', 'event-0'), (1, 1, 'user1', 'event-1'), (1, 2, 'user2', 'event-2'), (1, 3, 'user3', 'event-3'), (1, 4, 'user0', 'event-6'), (1, 5, 'user1', 'event-7')]
c1 again (nothing new): []
segments p1: [3, 3] base offsets: [0, 3]
```
(The skew — 2 records vs 6 — is itself a lesson: with few keys, hash partitioning is uneven; `user0` events `event-0` and `event-6` stay in order on partition 1.)

What it demonstrates: records with the same key always land in the same partition and keep order; each partition is read by exactly one group member; a second group would get its own offsets and see everything again; retention deletes whole segments; committing after processing gives at-least-once. (Replication, ISR and the HW are the missing pieces — covered in 7.2.)

### 7.7 Producer and consumer tuning cheat-sheet

| Goal | Producer settings | Broker/topic settings | Consumer settings |
|---|---|---|---|
| **Max durability** | `acks=all`, `enable.idempotence=true`, `retries=MAX`, `delivery.timeout.ms=120000` | `replication.factor=3`, `min.insync.replicas=2`, `unclean.leader.election.enable=false` | `enable.auto.commit=false`, commit after processing, `isolation.level=read_committed` if transactional |
| **Max throughput** | `batch.size=128–512KB`, `linger.ms=10–50`, `compression.type=zstd/lz4`, `buffer.memory` ↑ | More partitions, `num.network.threads/io.threads` tuned, `log.flush.*` left default | `fetch.min.bytes` ↑, `max.poll.records` tuned, multiple consumers ≤ partitions |
| **Min latency** | `linger.ms=0–1`, small batches, `acks=1` (if loss tolerable) | Page cache hot (RAM ≥ working set), SSD | `fetch.min.bytes=1`, `fetch.max.wait.ms` small |
| **Ordering** | idempotence on (preserves order with ≤5 in-flight) or `max.in.flight=1` | Fixed partition count | One processing thread per partition |
| **Avoid rebalance storms** | — | `group.initial.rebalance.delay.ms` | `partition.assignment.strategy=CooperativeSticky`, `group.instance.id` set, `session.timeout.ms` ≥ 30 s, process quickly or raise `max.poll.interval.ms` |

### 7.8 Capacity planning worked example: partitions per topic

Goal: a topic ingesting **200 MB/s** consumed by a stream job that processes at most **20 MB/s per consumer thread**, with 2× headroom for growth.

```
Producer-side need   : 200 MB/s ÷ ~25 MB/s per partition (comfortable leader write rate)   = 8
Consumer-side need   : 200 MB/s × 2 (headroom) ÷ 20 MB/s per consumer                      = 20 consumers → ≥ 20 partitions
Operational headroom : round up to a number with many divisors for even assignment         → 24 partitions (divisible by 2,3,4,6,8,12)
Broker spread        : 24 partitions × RF3 = 72 replicas over 12 brokers → 6 replicas per broker  ✔ (well under ~4k limit)
Retention disk       : 200 MB/s × 86,400 × 3 days = 51.8 TB per replica set ×3 = 155 TB ÷ 12 brokers ≈ 13 TB/broker (before compression)
```
If you later need > 24 consumers, you must add partitions — which breaks per-key ordering across the change unless consumers drain first — so choose the number once, with room.

## 8. Scaling, bottlenecks & failure modes

| Risk | Behaviour | Mitigation |
|---|---|---|
| Hot partition (skewed key) | One broker/partition saturated | Better key choice, key salting with downstream merge, more partitions, custom partitioner |
| Slow consumer | Lag grows, retention may delete unread data | Autoscale consumers (≤ partitions), alert on lag, increase retention, back-pressure upstream |
| Rebalance storms | Throughput stalls | Cooperative sticky assignor, static membership, tune session/poll timeouts, avoid long processing in poll loop |
| Broker disk full | Broker shuts partition | Retention tuning, quotas, tiered storage, alerts at 70% |
| ISR shrink under load | Acks fail/latency up | Right-size replication bandwidth, `replica.fetch.*`, avoid noisy neighbours, throttle reassignments |
| Controller failure | Metadata ops stall | KRaft quorum (3–5 controllers) fast failover; brokers keep serving data plane |
| Partition reassignment / adding brokers | Heavy data movement | Throttle (`replication.throttle`), Cruise Control for balancing |
| Under-replicated partitions after AZ loss | Reduced safety | Rack-aware placement, min ISR, alerts |
| Large messages | Memory/GC and batch limits | Cap at ~1 MB, use claim-check pattern (blob store ref) — see [messaging patterns](../10-cloud-design-patterns/03-messaging-patterns.md) |
| Producer overload | Broker queue/latency | Quotas (bytes/s per client), back-pressure via `buffer.memory`/`max.block.ms` |
| Clock/timestamps | Odd retention | Prefer `LogAppendTime` where needed |
| Poison message | Consumer stuck | Retry topics + DLQ, skip policy |
| Cross-region | DR | MirrorMaker 2 / Cluster Linking / stretch cluster (≤ ~100 ms RTT) |

**10×:** more partitions/brokers, tiered storage, dedicated clusters per domain (blast radius), quotas/multi-tenancy, compression upgrades (zstd), reduce cross-AZ cost with follower fetching.

## 9. Trade-offs & alternatives

| Decision | A | B | Pick/Note |
|---|---|---|---|
| Model | Log (Kafka, Pulsar, Redpanda) | Queue (RabbitMQ, SQS) | Log for streaming, replay, fan-out, high throughput; queue for per-message routing/ack/priority/delay |
| Consumption | Pull | Push | Pull (rate control, batching, replay) |
| Durability | fsync per write | Replication (acks=all) | Replication; fsync rarely |
| Availability vs consistency on partition | Unclean election (AP) | ISR-only (CP) | CP default; per-topic override |
| Metadata | ZooKeeper | KRaft (built-in Raft) | KRaft (fewer moving parts, more partitions) |
| Storage | Local disks only | Tiered storage | Tiered for long retention |
| Partition key | By entity id (ordering) | Round-robin (balance) | Entity id unless ordering irrelevant |
| Exactly-once | Idempotent consumer | Kafka transactions | Both: idempotent sink + EOS in stream pipelines |
| Compaction | Retain by time | Compact by key | Compact for state/changelog topics |
| Architecture | Shared-nothing brokers (Kafka) | Separate compute/storage (Pulsar/BookKeeper, Redpanda tiered) | Trade ops complexity vs elasticity |

## 10. Follow-up questions (with answers)

1. **How does Kafka achieve high throughput on spinning disks?** Sequential append-only writes, batching/compression, page cache, zero-copy `sendfile`, sparse indexes; replication gives durability so fsync isn't per message.
2. **What does `acks=all` guarantee, and what is `min.insync.replicas` for?** Ack after all current ISR members have the record; `min.insync.replicas` enforces a floor on ISR size so "all" can't degrade to just the leader; below floor producers error (consistency over availability).
3. **How do you guarantee ordering?** Within a partition only; key by entity so related messages hit the same partition; idempotent producer or `max.in.flight=1` to prevent retry reordering; consumer processes a partition serially.
4. **What happens when a consumer in a group dies?** Missed heartbeats → coordinator triggers rebalance → its partitions reassigned; resume from last committed offset → messages after that are reprocessed (at-least-once).
5. **How do you achieve exactly-once?** Idempotent producer (PID+sequence) + transactions with `read_committed` for Kafka-to-Kafka; for external sinks make writes idempotent or store offsets atomically with results; or outbox.
6. **How many partitions should a topic have?** `max(target throughput / per-partition throughput, max consumers)`; leave headroom (2–3×) because increasing later changes key→partition mapping; avoid excess (metadata, open files, election time).
7. **How would you handle a hot key?** Salt the key into sub-keys (key#0..k) and aggregate downstream, split heavy tenants to dedicated topics, or use custom partitioning; monitor per-partition bytes.
8. **Leader fails — what is lost?** With acks=all and min ISR ≥ 2: nothing acked is lost since new leader comes from ISR; with acks=1: possibly the last unreplicated records; with unclean election: may lose acked data.
9. **How do consumers find the leader and what if it moves?** Metadata requests to any broker; client caches; on `NotLeaderForPartition` refresh metadata and retry.
10. **What is log compaction and when use it?** Keep last value per key: changelog/state topics (e.g. user profile table), consumer offsets, CDC snapshots — lets new consumers rebuild state without full history.
11. **How is a message queue different from Kafka for delayed/priority messages?** Kafka lacks per-message delay/priority/ack; emulate with delay topics/timing in consumers (poor), or use a queue broker/scheduler ([job scheduler](./24-distributed-job-scheduler.md)).
12. **How would you design this from scratch — what are the pieces?** Storage engine (segmented log + indexes), replication protocol (leader/follower + ISR + epochs), metadata/consensus layer (Raft), client protocol (batching, partitioner, groups), group coordinator + offsets topic, retention/compaction, quotas/security/monitoring. (Walk through exactly the sections above.)

## 11. Level calibration

| Level | Signals |
|---|---|
| **Mid** | Topics/partitions, producer/consumer, replication for durability, consumer groups at high level, at-least-once vs at-most-once. |
| **Senior** | Segment/index internals, ISR/HW/acks/min-ISR semantics, rebalancing and offset commit trade-offs, ordering via keys, idempotent producer, sizing math, why pull, retries/DLQ patterns. |
| **Staff** | Leader epochs & truncation correctness, unclean election CAP trade-off, transaction coordinator/LSO, KRaft vs ZooKeeper, tiered storage economics, cross-AZ cost optimisation, multi-tenant quotas, partition-count capacity planning, failure drills (ISR shrink, controller loss), alternative architectures (Pulsar/BookKeeper, Redpanda thread-per-core), when *not* to use Kafka. |

## 12. Pitfalls / red flags

- ❌ Claiming "Kafka is fast because it's in-memory" (it's sequential disk + page cache + zero-copy).
- ❌ Confusing consumer groups with partitions (more consumers than partitions doesn't help).
- ❌ Saying exactly-once delivery is possible end-to-end without caveats.
- ❌ Using acks=1 for critical data, or min.insync.replicas=1 with R=3 and expecting durability.
- ❌ Expecting global ordering across partitions.
- ❌ Auto-commit offsets with side-effecting handlers.
- ❌ Creating huge numbers of tiny topics/partitions; or too few to scale consumers.
- ❌ Treating Kafka as a task queue with per-message retry/priority.
- ⚠️ Forgetting rebalance, lag monitoring, and poison-pill handling.

## 13. Roadmap concepts used (cross-links) & sources

**In this repo:** [Kafka & event streaming](../07-asynchronism/05-kafka-and-event-streaming.md) · [Message queues](../07-asynchronism/01-message-queues.md) · [Pub/Sub](../07-asynchronism/06-publish-subscribe.md) · [Idempotent operations](../07-asynchronism/04-idempotent-operations.md) · [Back pressure](../07-asynchronism/03-back-pressure.md) · [Replication](../05-databases/03-replication.md) · [Raft/Paxos](../12-distributed-systems-advanced/01-consensus-paxos-raft.md) · [Quorum & CDC](../12-distributed-systems-advanced/06-gossip-quorum-crdt-and-cdc.md) · [Messaging patterns](../10-cloud-design-patterns/03-messaging-patterns.md) · [Notification system](./09-notification-system.md) · [Job scheduler](./24-distributed-job-scheduler.md) · LLD: [Pub-sub system](../../LLD/06-lld-problems/17-pub-sub-system.md)

**External sources**
- [Apache Kafka documentation — Design](https://kafka.apache.org/documentation/#design) and [Implementation](https://kafka.apache.org/documentation/#implementation)
- Jay Kreps, [The Log: What every software engineer should know about real-time data's unifying abstraction](https://notes.stephenholiday.com/Kafka.pdf)
- [KIP-98: Exactly Once Delivery and Transactional Messaging](https://cwiki.apache.org/confluence/display/KAFKA/KIP-98+-+Exactly+Once+Delivery+and+Transactional+Messaging)
- [KIP-500: Replace ZooKeeper with a Self-Managed Metadata Quorum](https://cwiki.apache.org/confluence/display/KAFKA/KIP-500%3A+Replace+ZooKeeper+with+a+Self-Managed+Metadata+Quorum)
- [KIP-405: Tiered Storage](https://cwiki.apache.org/confluence/display/KAFKA/KIP-405%3A+Kafka+Tiered+Storage)
- [Apache Pulsar architecture](https://pulsar.apache.org/docs/concepts-architecture-overview/)
- [ByteByteGo system-design-101](https://github.com/ByteByteGoHq/system-design-101) · [system-design-primer](https://github.com/donnemartin/system-design-primer)
