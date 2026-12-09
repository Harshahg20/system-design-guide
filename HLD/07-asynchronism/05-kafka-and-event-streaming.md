# Kafka & Event Streaming

> **Roadmap node(s):** Message Queues (log-based brokers) · Publish/Subscribe · Event streaming · **Level:** Advanced · **Read time:** ~30 min
> **Prerequisites:** [Message Queues](01-message-queues.md), [Idempotent Operations](04-idempotent-operations.md), [Replication](../05-databases/03-replication.md), [Sharding & partitioning](../05-databases/04-sharding-and-partitioning.md)

## 1. TL;DR

- **Apache Kafka** is a distributed, partitioned, replicated **append-only commit log**. Producers append records; consumers **pull** and track their own **offset**. Records are **retained** (by time/size, or compacted by key), not deleted on consumption.
- **Topic → partitions** is the unit of parallelism, ordering and replication. **Order is guaranteed only within a partition**; the record **key** decides the partition (`hash(key) % partitions`).
- Each partition has a **leader** and **followers**; the **ISR** (in-sync replicas) are followers caught up with the leader. Durability is tuned with `acks`, `replication.factor`, `min.insync.replicas`.
- **Consumer groups**: each partition is consumed by exactly one member of a group → horizontal scaling up to #partitions; different groups read the same data independently (pub/sub). **Rebalancing** moves partitions when members join/leave.
- **Log compaction** keeps the latest record per key (changelog/state table semantic); **tombstones** (null value) delete keys.
- Throughput comes from sequential disk I/O, OS page cache, zero-copy `sendfile`, batching and compression. Delivery default is **at-least-once**; **idempotent producer + transactions** give exactly-once *within Kafka*.
- Kafka is a **log** (replayable, many consumers, ordered per key); SQS/RabbitMQ are **queues** (work distribution, per-message ack/delete, richer routing).

## 2. Why this matters in interviews

"Use Kafka" is the default answer for high-throughput async pipelines — logs, clickstream, CDC, notifications fan-out, feeds, ad-click aggregation, payments events. Interviewers then dig: *partition count and key choice, ordering, consumer lag, rebalances, exactly-once, ISR/acks trade-offs, retention vs compaction, hot partitions, why Kafka is fast.* Cases: [Distributed message queue (Kafka design)](../13-case-studies/23-distributed-message-queue-kafka.md), [Ad click aggregation](../13-case-studies/36-ad-click-aggregation.md), [Metrics/logging](../13-case-studies/26-metrics-logging-monitoring-system.md), [Top-K trending](../13-case-studies/30-top-k-trending.md), [News feed](../13-case-studies/10-news-feed-twitter.md), [Notification system](../13-case-studies/09-notification-system.md).

## 3. Core concepts (from first principles)

### 3.1 The log abstraction

A **log** is an append-only sequence of records ordered by an increasing **offset**. Writers only append at the tail; readers read from any offset and move forward. Because records are immutable and sequential:
- Reading doesn't mutate anything — any number of consumers can read independently at their own pace.
- **Replay** is trivial: reset the offset.
- Disk access is sequential (fast, even on spinning disks and great on SSD).

```text
Partition 0:  [0]a [1]b [2]c [3]d [4]e [5]f ...  ← append here
                       ▲ consumer A offset=2    ▲ consumer B offset=5
```

Analogy: a **ledger book** everyone can read from any page; nobody tears pages out when they've read them (they're archived after the retention period).

### 3.2 Vocabulary

| Term | Meaning |
|---|---|
| **Broker** | A Kafka server; a cluster has many (typically 3+). |
| **Topic** | Named stream of records (e.g. `orders`). |
| **Partition** | Ordered, immutable log shard of a topic; unit of parallelism and replication. |
| **Record** | `key`, `value`, `headers`, `timestamp` (+ offset assigned by broker). |
| **Offset** | Position of a record within a partition (per-partition, monotonic). |
| **Producer** | Appends records; chooses partition (key hash / round-robin / custom). |
| **Consumer** | Reads records sequentially from assigned partitions. |
| **Consumer group** | Set of consumers sharing a `group.id`; partitions are divided among them. |
| **Leader / follower** | Per-partition roles: all reads/writes go to the leader; followers replicate. |
| **ISR** | In-Sync Replicas: leader + followers within `replica.lag.time.max.ms` of leader. |
| **High watermark (HW)** | Highest offset replicated to all ISR; consumers can only read up to HW. |
| **Controller** | Broker (KRaft quorum in modern Kafka; ZooKeeper-based in legacy) managing metadata and leader election. |
| **Segment** | A partition's log is split into segment files (`.log` + `.index` + `.timeindex`). |

## 4. How it works

### 4.1 Architecture

```mermaid
flowchart LR
    subgraph Producers
      P1["Producer A"]
      P2["Producer B"]
    end
    subgraph Cluster["Kafka cluster (3 brokers, RF=3)"]
      subgraph B1["Broker 1"]
        T0L["orders-P0 (leader)"]
        T1F1["orders-P1 (follower)"]
      end
      subgraph B2["Broker 2"]
        T1L["orders-P1 (leader)"]
        T0F1["orders-P0 (follower)"]
      end
      subgraph B3["Broker 3"]
        T0F2["orders-P0 (follower)"]
        T1F2["orders-P1 (follower)"]
      end
    end
    subgraph GroupA["Consumer group: billing"]
      C1["consumer 1 ← P0"]
      C2["consumer 2 ← P1"]
    end
    subgraph GroupB["Consumer group: analytics"]
      C3["consumer 1 ← P0, P1"]
    end
    P1 --> T0L
    P2 --> T1L
    T0L -. replicate .-> T0F1
    T0L -. replicate .-> T0F2
    T1L -. replicate .-> T1F1
    T1L -. replicate .-> T1F2
    T0L --> C1
    T1L --> C2
    T0L --> C3
    T1L --> C3
```

Leaders are spread across brokers so load is balanced; each broker is leader for some partitions and follower for others.

### 4.2 Storage internals: log segments

On disk each partition is a directory (`orders-0/`) of **segment files**, named by the first offset they contain:

```text
orders-0/
  00000000000000000000.log        # records (append-only), up to segment.bytes (default 1 GiB)
  00000000000000000000.index      # sparse offset → file position
  00000000000000000000.timeindex  # sparse timestamp → offset
  00000000000000368769.log        # next segment starts at offset 368769
  ...
  leader-epoch-checkpoint
```
- Only the **active segment** is written; older ones are immutable and become candidates for **retention deletion** or **compaction** as whole files (cheap: delete file, no per-record work).
- **Sparse index** (one entry per ~4 KB): binary search finds the nearest offset entry, then scan a few KB to the exact record.
- **Why fast:** (1) sequential appends; (2) OS **page cache** serves recent data from memory — Kafka mostly doesn't maintain its own cache; (3) **zero-copy** `sendfile()` moves bytes from page cache to the socket without copying through user space (not with TLS though); (4) **batching + compression** (lz4/snappy/zstd) amortise overhead; (5) consumers pull in big batches.
- **Retention:** `retention.ms` (default 7 days) / `retention.bytes` delete whole old segments. `cleanup.policy=compact` rewrites segments retaining the last value per key (below).

### 4.3 Producing: partitioner, batching, acks

- **Partitioner:** with a key, `partition = murmur2(key) % numPartitions` (default Java client) → same key always same partition → per-key order. No key → sticky/round-robin batches.
- **Batching:** records accumulate per partition up to `batch.size` or `linger.ms`; larger batch/linger = higher throughput, higher latency. `compression.type` applies per batch.
- **`acks`:**

| `acks` | Meaning | Durability | Latency |
|---|---|---|---|
| `0` | Don't wait | Can lose on any failure | Lowest |
| `1` | Leader wrote to its log | Lost if leader dies before followers copy | Low |
| `all` (`-1`) | All **ISR** replicas have it | Survives as long as one ISR member survives | Higher |

- **`min.insync.replicas`** (broker/topic): with `acks=all`, the write is rejected (`NotEnoughReplicas`) if ISR size < this value. Classic safe setup: **`replication.factor=3`, `min.insync.replicas=2`, `acks=all`** → tolerate 1 broker failure without losing acknowledged data *and* stay writable. Trade-off: availability drops if 2 of 3 are down (CP-leaning choice; see [CAP](../02-cap-consistency-availability/01-cap-theorem.md)).
- **`unclean.leader.election.enable=false`** (default): never elect an out-of-sync replica (would lose data); partition goes offline instead — consistency over availability.
- **Idempotent producer** (`enable.idempotence=true`, default in Kafka ≥3.0 clients): broker tracks `(producerId, partition, sequence)`, dropping duplicate retries and preserving order (requires `acks=all`, `max.in.flight ≤ 5`).
- **Transactions:** `transactional.id`, atomic multi-partition writes + consumer offset commit → exactly-once for read-process-write within Kafka; consumers use `isolation.level=read_committed`.

### 4.4 Replication & ISR

```mermaid
sequenceDiagram
    participant P as Producer
    participant L as Leader (B1)
    participant F1 as Follower (B2, in ISR)
    participant F2 as Follower (B3, lagging, out of ISR)
    P->>L: produce(batch) acks=all
    L->>L: append to local log
    F1->>L: fetch (offset n)
    L-->>F1: records
    F2--xL: slow / network issue
    Note over L: ISR = {L, F1}, HW advances when all ISR have the record
    L-->>P: ack (min.insync.replicas=2 satisfied)
    Note over L,F2: F2 removed from ISR after replica.lag.time.max.ms, rejoins when caught up
```
- Followers **pull** from the leader (same fetch protocol as consumers).
- **High watermark** = min offset replicated by all ISR; consumers never see records above HW, so a leader failure can't "unsee" data they've read.
- **Leader failure:** controller picks a new leader **from the ISR** (replica with all committed data). **Leader epochs** fence stale leaders and fix log divergence on truncation.

### 4.5 Consuming: consumer groups, offsets, rebalancing

- Within a group, **each partition is assigned to exactly one consumer**; a consumer may own several. **Max useful parallelism = #partitions** (extra consumers sit idle). Different groups are independent (pub/sub semantics, see [Pub/Sub](06-publish-subscribe.md)).
- **Offsets** are committed to the internal compacted topic `__consumer_offsets` (key = `(group, topic, partition)`). Committed offset = "next record to read".
  - **Auto-commit** (`enable.auto.commit=true`, every 5 s) can commit before processing finishes (at-most-once on crash) or after (duplicates). 
  - **Manual commit after processing** → **at-least-once** (default recommendation); commit **before** processing → at-most-once.
  - **Transactional** (`sendOffsetsToTransaction`) → exactly-once Kafka-to-Kafka.
- **Lag** = log-end-offset − committed offset, per partition: *the* consumer health metric.
- **Rebalancing:** triggered when members join/leave/crash (missed heartbeats `session.timeout.ms`, or `poll()` not called within `max.poll.interval.ms`), or partitions/subscriptions change. 
  - **Eager** protocol ("stop the world"): everyone revokes all partitions, then reassigns — brief total pause.
  - **Cooperative incremental** (`CooperativeStickyAssignor`): only moved partitions are revoked.
  - **Static membership** (`group.instance.id`) avoids rebalance on quick restarts.
  - Reduce pain: keep processing per `poll()` short, tune `max.poll.records`, avoid long GC pauses, use cooperative-sticky.
  - After a rebalance a partition may be re-read from the last **committed** offset → duplicates → [idempotent consumers](04-idempotent-operations.md).

```mermaid
stateDiagram-v2
    [*] --> Stable
    Stable --> PreparingRebalance: member joins / leaves / heartbeat timeout
    PreparingRebalance --> CompletingRebalance: all members rejoined
    CompletingRebalance --> Stable: leader assigns partitions (sync)
    Stable --> [*]
```

### 4.6 Log compaction

With `cleanup.policy=compact` Kafka retains **at least the latest value for each key** in the older ("clean") part of the log; the head ("dirty") remains uncompacted.

```text
Before: [0]k1=A [1]k2=B [2]k1=C [3]k3=D [4]k2=null(tombstone) [5]k1=E
After:  [3]k3=D [4]k2=null (kept for delete.retention.ms) [5]k1=E       (offsets preserved, gaps appear)
```
- Use for **changelogs / tables**: CDC streams, Kafka Streams state-store changelogs, `__consumer_offsets`, config/state topics. A new consumer can rebuild full current state by reading the compacted topic from the start.
- **Tombstone** = key with null value → deletes the key after `delete.retention.ms`.
- Compaction never reorders and preserves offsets; it's not instantaneous (`min.cleanable.dirty.ratio`).
- Can combine: `cleanup.policy=compact,delete`.

### 4.7 Partition count and key design

- **Throughput sizing:** measure per-partition producer and consumer throughput (say 10 MB/s produce, 5 MB/s consume). For target 200 MB/s ingest and 100 MB/s processing per group → max(200/10, 100/5) = **20 partitions**, plus headroom (e.g. 32–48). Partitions are cheap but not free (file handles, replication, longer leader election and rebalance with tens of thousands per cluster).
- **Increasing** partitions later changes `hash(key) % N` → breaks per-key ordering for existing keys and compaction assumptions; **decreasing** is not supported. Over-provision modestly or use a new topic + migration.
- **Key choice:** the entity needing ordering (`user_id`, `order_id`, `account_id`). A skewed key (celebrity user, null key hot-spot) creates a **hot partition**; mitigate with composite keys (`user_id#bucket`) when order across buckets isn't needed, custom partitioners, or splitting heavy producers.
- **Ordering across partitions** is *not* guaranteed; if you need global order use 1 partition (throughput ceiling) or sequence numbers + reordering downstream.

### 4.8 Failure handling patterns on Kafka

- **Retry topics + DLQ:** failed record → publish to `orders.retry.1m` / `.10m` consumed with a delay (pause until `timestamp + delay`), finally `orders.dlq` with headers (`original-topic`, `error`, `attempts`). Non-blocking, preserves throughput; sacrifices per-key order for retried messages.
- **Poison pills** (deserialisation errors): catch, send to DLQ, commit past it — otherwise the consumer loops forever. Use schema registry (Avro/Protobuf/JSON-Schema) with compatibility rules.
- **Backpressure:** pull model; `pause()`/`resume()`; see [back pressure](03-back-pressure.md).
- **Outbox → Kafka (CDC, e.g. Debezium)** for DB-to-stream atomicity: [CDC & outbox](../12-distributed-systems-advanced/06-gossip-quorum-crdt-and-cdc.md).

### 4.9 Streams vs queues

```mermaid
flowchart TB
    subgraph QueueModel["Queue (SQS / RabbitMQ)"]
      QP["Producers"] --> QQ["Queue"] --> QC1["Consumer 1"]
      QQ --> QC2["Consumer 2"]
      QX["Message removed after ack"]
    end
    subgraph LogModel["Log (Kafka)"]
      LP["Producers"] --> LL["Partitioned log (retained)"]
      LL --> LG1["Group A (offset 120)"]
      LL --> LG2["Group B (offset 40, replaying)"]
    end
```

| Aspect | Queue (RabbitMQ/SQS) | Log / stream (Kafka, Pulsar, Kinesis) |
|---|---|---|
| After consumption | Deleted | Retained until retention/compaction |
| Consumer state | Broker tracks per-message state | Consumer tracks offset |
| Replay / reprocess | Not natively | Native (seek to offset/timestamp) |
| Multiple independent consumers | Needs fan-out topology | Natural (consumer groups) |
| Ordering | Per queue | Per partition |
| Per-message features | Priority, TTL, delay, routing, selective ack | Limited (no priority, no per-message delay) |
| Scaling consumers | Add consumers freely | Capped at #partitions |
| Typical | Task/work queues, RPC | Event streaming, analytics, CDC, event sourcing |

Alternatives: **Apache Pulsar** (segmented storage in BookKeeper, multi-tenancy, queue + stream), **Amazon Kinesis Data Streams** (managed shards, ~1 MB/s write per shard in provisioned mode, 24 h default retention extendable; check current limits), **Redpanda** (Kafka API in C++), **Google Pub/Sub**, **Azure Event Hubs** (Kafka-compatible endpoint).

### 4.10 Stream processing

Kafka Streams / ksqlDB / Flink / Spark Structured Streaming consume topics, apply **windows, joins, aggregations**, and write results back; state stores are backed by compacted changelog topics. Event time vs processing time, watermarks and late data matter (see [Ad click aggregation](../13-case-studies/36-ad-click-aggregation.md)).

## 5. Real-world examples

- **LinkedIn** created Kafka (2010–11) to unify activity tracking and operational metrics pipelines; handles trillions of messages/day (their engineering blog and Jay Kreps' "The Log" essay).
- **Netflix** Keystone pipeline routes trillions of events/day via Kafka to downstream consumers; **Uber** uses Kafka as backbone for trip/pricing events (with uReplicator/federation for multi-region); **Confluent Cloud** and **AWS MSK** offer managed Kafka.
- **Pinterest, Airbnb, Shopify, Cloudflare** document Kafka-based pipelines on their engineering blogs (logs, search indexing, CDC).
- **Debezium** (open source CDC) streams database change logs into Kafka topics for microservice integration and cache/search-index updates.
- **Discord/Slack-like** systems often use Kafka for ingestion and fan-out to downstream consumers (indexing, notifications, analytics).

## 6. Hands-on example

### 6.1 Runnable: mini Kafka (partitions, keys, consumer groups, offsets, rebalance, compaction)

An educational in-memory simulation — not a Kafka client — that makes the mechanics concrete. Run `python3 mini_kafka.py`.

```python
import zlib


class Topic:
    def __init__(self, name, num_partitions):
        self.name = name
        self.partitions = [[] for _ in range(num_partitions)]   # each: list of (key, value)

    def produce(self, key, value):
        # Same key -> same partition (like murmur2(key) % N)
        p = zlib.crc32(key.encode()) % len(self.partitions)
        self.partitions[p].append((key, value))
        return p, len(self.partitions[p]) - 1                     # (partition, offset)

    def compact(self, p):
        """Keep the latest record per key; drop tombstones (value None). Offsets of survivors preserved."""
        log = self.partitions[p]
        latest = {}
        for off, (k, v) in enumerate(log):
            latest[k] = off
        return {off: log[off] for off in sorted(latest.values()) if log[off][1] is not None}


class ConsumerGroup:
    def __init__(self, topic):
        self.topic = topic
        self.members = []
        self.committed = {p: 0 for p in range(len(topic.partitions))}   # __consumer_offsets
        self.assignment = {}

    def rebalance(self):
        """Round-robin partitions over members (eager rebalance: recompute everything)."""
        self.assignment = {m: [] for m in self.members}
        for p in range(len(self.topic.partitions)):
            if self.members:
                self.assignment[self.members[p % len(self.members)]].append(p)
        return dict(self.assignment)

    def join(self, member):
        self.members.append(member)
        return self.rebalance()

    def leave(self, member):
        self.members.remove(member)
        return self.rebalance()

    def poll(self, member, max_records=3):
        out = []
        for p in self.assignment.get(member, []):
            start = self.committed[p]
            for off in range(start, min(start + max_records, len(self.topic.partitions[p]))):
                out.append((p, off, *self.topic.partitions[p][off]))
        return out

    def commit(self, p, next_offset):
        self.committed[p] = next_offset

    def lag(self):
        return {p: len(self.topic.partitions[p]) - self.committed[p] for p in self.committed}


if __name__ == "__main__":
    t = Topic("orders", num_partitions=3)
    for i in range(9):
        user = f"user-{i % 4}"
        p, off = t.produce(user, f"event-{i}")
        print(f"produce key={user} -> partition={p} offset={off}")

    g = ConsumerGroup(t)
    print("\njoin c1 :", g.join("c1"))
    print("join c2 :", g.join("c2"))
    print("join c3 :", g.join("c3"), "<- one consumer per partition (max parallelism = 3)")
    print("join c4 :", g.join("c4"), "<- 4th consumer is idle")
    print("c3 leaves:", g.leave("c3"), "<- rebalance")

    print("\nlag before:", g.lag())
    for rec in g.poll("c1"):
        print("c1 got", rec)
        g.commit(rec[0], rec[1] + 1)             # commit AFTER processing -> at-least-once
    print("lag after c1:", g.lag())

    # Crash scenario: process but do not commit -> redelivery on next poll
    first = g.poll("c2")[:1]
    print("\nc2 processed", first, "then crashed before commit -> next poll returns it again:",
          g.poll("c2")[:1])

    # Compaction
    ct = Topic("user-profile", 1)
    for k, v in [("u1", "A"), ("u2", "B"), ("u1", "C"), ("u3", "D"), ("u2", None), ("u1", "E")]:
        ct.produce(k, v)
    print("\ncompacted log (offset: record):", ct.compact(0))
```

### 6.2 Producer & consumer configs worth knowing (Python `confluent-kafka` style)

```python
from confluent_kafka import Producer, Consumer

producer = Producer({
    "bootstrap.servers": "broker1:9092,broker2:9092",
    "acks": "all",                         # wait for all ISR
    "enable.idempotence": True,            # dedupe producer retries, keep order
    "compression.type": "lz4",
    "linger.ms": 10, "batch.size": 131072, # throughput vs latency
    "delivery.timeout.ms": 120000,
})
producer.produce("orders", key="user-42", value=b'{"order_id": 1}')   # key => partition => ordering
producer.flush()

consumer = Consumer({
    "bootstrap.servers": "broker1:9092",
    "group.id": "billing",
    "enable.auto.commit": False,                    # commit after processing
    "auto.offset.reset": "earliest",                # where to start with no committed offset
    "partition.assignment.strategy": "cooperative-sticky",
    "max.poll.interval.ms": 300000,
    "isolation.level": "read_committed",            # only see committed transactional writes
})
consumer.subscribe(["orders"])
while True:
    msg = consumer.poll(1.0)
    if msg is None or msg.error():
        continue
    handle(msg)                                      # idempotent!
    consumer.commit(message=msg, asynchronous=False)  # or batch commits
```

### 6.3 Topic creation and durable settings

```bash
kafka-topics.sh --bootstrap-server broker1:9092 --create --topic orders \
  --partitions 24 --replication-factor 3 \
  --config min.insync.replicas=2 --config retention.ms=604800000 \
  --config cleanup.policy=delete

kafka-consumer-groups.sh --bootstrap-server broker1:9092 --describe --group billing
# GROUP  TOPIC  PARTITION  CURRENT-OFFSET  LOG-END-OFFSET  LAG  CONSUMER-ID
```

### 6.4 Back-of-envelope: cluster sizing

- Ingest 100k msgs/s × 1 KB = **100 MB/s**; RF=3 → 300 MB/s disk/network writes cluster-wide (leader write + 2 replica fetches).
- Retention 7 days: 100 MB/s × 86,400 × 7 ≈ **60 TB** raw × RF 3 ≈ **181 TB**; with compression 3:1 ≈ 60 TB. Spread across 9 brokers ≈ 6–7 TB each.
- Consumers: 3 groups each reading everything → egress 300 MB/s (+ replication traffic). Network per broker ≈ (100×3 replication + 300 egress)/9 ≈ ~70 MB/s — fine on 10 GbE.
- Partitions: 100 MB/s ÷ 10 MB/s per partition ≈ 10 minimum; choose 24–48.
- Keep tens of thousands of partitions per cluster at most (KRaft raises ceilings; check current guidance).

## 7. Trade-offs & decision guide

| Choose | When |
|---|---|
| **Kafka** | Very high throughput, replay, many consumers, per-key ordering, stream processing, CDC, event sourcing, audit logs |
| **SQS (Standard/FIFO)** | Simple managed work queue on AWS, low ops, variable consumers, no replay need |
| **RabbitMQ** | Complex routing, priorities, per-message TTL/delay, RPC patterns, lower throughput |
| **Pulsar** | Multi-tenancy, geo-replication built in, mixed queue/stream, tiered storage |
| **Kinesis / Event Hubs / Google Pub/Sub** | Managed on a given cloud; accept shard/limit models |
| **Redis Streams** | Lightweight streams with consumer groups where Redis already exists and data is small |

| Durability knob | Safer | Faster |
|---|---|---|
| `acks` | `all` | `1` / `0` |
| `replication.factor` | 3 | 1–2 |
| `min.insync.replicas` | 2 | 1 |
| `unclean.leader.election` | false | true (data loss risk) |
| Flush | rely on replication (default) | — |
| Consumer commit | after processing (dupes) | before (loss) |

## 8. Common pitfalls & anti-patterns

- ❌ **Assuming global ordering** across partitions.
- ❌ **Too few partitions** (can't scale consumers later without breaking key order) or **too many** (rebalance time, memory, metadata).
- ❌ **Null/low-cardinality/skewed keys** → hot partitions.
- ❌ **`acks=1` or `min.insync.replicas=1` with RF=3** and believing data is safe.
- ❌ **Unclean leader election enabled** for important topics.
- ❌ **Auto-commit + slow processing** → lost or duplicated work; **no idempotency**.
- ❌ **Long processing inside `poll()` loop** → exceeding `max.poll.interval.ms` → rebalance storm.
- ❌ **Big messages** (>1 MB default `message.max.bytes`) — use claim-check.
- ❌ **Using Kafka as a request/response RPC or a queue needing per-message ack/priority/delay.**
- ❌ **Unbounded retention without capacity planning**, or compaction used without keys.
- ❌ **No schema governance** — breaking consumers; no DLQ for poison pills.
- ❌ **Not monitoring** consumer lag, under-replicated partitions, ISR shrink/expand rate, request latency, disk usage.

## 9. Interview question bank

| # | Question | Level | Where it shows up | What a strong answer covers |
|---|---|---|---|---|
| 1 | What is Kafka and how does it differ from a traditional queue? | Beginner | Tech selection | Log, retention, offsets, pull, replay, multiple groups |
| 2 | What are topics, partitions and offsets? | Beginner | Fundamentals | Partition = ordered shard; offset per partition; parallelism |
| 3 | How does Kafka guarantee ordering? | Intermediate | Event design | Per partition only; key → partition; one consumer per partition in group |
| 4 | Explain consumer groups & rebalancing | Intermediate | Scaling consumers | Assignment, max parallelism, triggers, eager vs cooperative, static membership |
| 5 | How is durability achieved? Explain acks, ISR, min.insync.replicas | Advanced | Payments, reliability | RF=3, acks=all, ISR, HW, unclean election |
| 6 | Why is Kafka fast? | Intermediate | Internals | Sequential I/O, page cache, zero-copy, batching, compression |
| 7 | What is log compaction? When use it? | Intermediate | State topics | Latest per key, tombstones, changelog, cleanup policy |
| 8 | Delivery semantics in Kafka? Exactly-once? | Advanced | Reliability | At-least-once default; idempotent producer; transactions; scope limits; consumer idempotency |
| 9 | How do you pick number of partitions? | Intermediate | Capacity | Throughput math, consumer parallelism, future growth, can't shrink, key remap |
| 10 | A consumer is lagging. How do you debug and fix? | Advanced | Ops scenario | Lag per partition, slow handler, hot partition, rebalances, scale up to partitions, batch, async |
| 11 | What happens when a broker (partition leader) dies? | Intermediate | Failure | Controller elects from ISR, epoch, clients refresh metadata, producer retries, RF/min.insync |
| 12 | How do you handle poison messages / retries in Kafka? | Intermediate | Pipeline design | Retry topics, DLQ, headers, schema registry, don't block partition |
| 13 | Kafka vs RabbitMQ vs SQS vs Kinesis | Intermediate | Selection | Table in §7/§4.9 |
| 14 | How would you replay events after a bug fix? | Intermediate | Event sourcing | New consumer group / reset offsets to timestamp, idempotency, retention limits |
| 15 | Hot partition — causes & mitigations? | Advanced | Scale | Skewed key, composite key/salting, custom partitioner, more partitions with care |
| 16 | How do you guarantee DB update + event publish atomically? | Advanced | Microservices | Outbox + CDC/relay, not dual-write; idempotent consumers |
| 17 | Multi-region Kafka? | Advanced | Staff-level | MirrorMaker 2/Cluster Linking, active-passive vs active-active, offset translation, stretched cluster latency trade-off |
| 18 | ZooKeeper vs KRaft? | Intermediate | Ops | Metadata quorum in Kafka itself (KRaft), simpler ops, faster failover, ZK removed in 4.0 |

## 10. Worked answers

### Q: Design the topic layout and settings for an `orders` event stream where no acknowledged order may be lost and each customer's events must be ordered. ~20k events/s peak.

**Model answer.**
- **Topic/key:** `orders`, key = `customer_id` (ordering unit). Per-customer order within a partition; cross-customer order not required.
- **Partitions:** event ≈ 2 KB → 40 MB/s ingest. Say a partition sustains 10 MB/s producer and a consumer handles ~3 MB/s (business logic dominated) → processing needs 40/3 ≈ 14; choose **32 partitions** (headroom, divisible by common consumer counts).
- **Durability:** RF=3 across 3 AZs (rack-aware), `min.insync.replicas=2`, producer `acks=all`, `enable.idempotence=true`, `unclean.leader.election.enable=false`. This survives one AZ/broker loss without losing acked data; if two replicas fail, writes are rejected (we choose consistency over availability — producers buffer/retry, return 503 upstream via [back pressure](03-back-pressure.md)).
- **Producer side:** write DB row + outbox in one transaction; a CDC relay (Debezium) publishes to Kafka (avoid dual write).
- **Consumers:** group per downstream (billing, inventory, notifications); manual commit after processing; idempotent handlers keyed by `order_id + event_version`; `cooperative-sticky` assignor; `max.poll.records` tuned so loop < `max.poll.interval.ms`.
- **Failures:** retry topics (1m, 10m) + DLQ with alerts; schema registry with backward compatibility.
- **Retention:** 7 days (replay window) + a compacted `orders-state` topic for the latest state per order; archive to object storage for long-term audit.
- **Monitoring:** consumer lag/age, under-replicated partitions, ISR shrink rate, producer error rate, disk usage, request latencies.

**Follow-ups.** *"What if one customer is 30% of traffic?"* — Hot partition; if their events must remain ordered, scale that partition's consumer vertically/optimise handler; otherwise sub-key by `(customer, session/order)`. *"Why not acks=1?"* — Leader crash after ack, before replication = acknowledged order lost. *"Why 2 not 3 for min ISR?"* — With 3 you lose write availability when any single broker fails.

### Q: Explain exactly what happens in a rebalance and why it can cause duplicates or downtime. How do you mitigate?

**Model answer.**
1. **Trigger:** consumer joins, leaves, misses heartbeats (`session.timeout.ms`, default 45 s in newer clients), or fails to call `poll()` within `max.poll.interval.ms` (default 5 min), or partition count/subscription changes.
2. **Protocol:** group coordinator (a broker) moves group to *PreparingRebalance*; members re-send `JoinGroup`; the elected leader member computes assignment with the configured assignor; coordinator distributes via `SyncGroup`. In the **eager** protocol every consumer first **revokes all partitions** (so processing stops globally); in the **cooperative** protocol only moved partitions are revoked in a second round.
3. **Duplicates:** the revoked partition's new owner starts from the *last committed* offset; anything the old owner processed but hadn't committed is re-processed. Mitigation: commit in `onPartitionsRevoked`, process idempotently.
4. **Downtime:** during eager rebalance with big groups, lag spikes; slow consumers cause repeated rebalances ("rebalance storms") when `max.poll.interval.ms` is exceeded.
5. **Mitigations:** cooperative-sticky assignor; static membership (`group.instance.id` + larger session timeout) so rolling restarts don't trigger rebalances; keep handlers fast / move heavy work off the poll thread with bounded queues + `pause()`; right-size `max.poll.records`; avoid scaling consumers on every blip (stabilisation window).

**Follow-ups.** *"Why would a consumer be kicked even though it's alive?"* — Long GC or processing blocking the poll loop beyond `max.poll.interval.ms`; heartbeats run on a background thread but liveness of the loop is checked separately. *"What about Kafka Streams?"* — Standby replicas and warm-up tasks reduce state-restore downtime.

### Q: Consumer lag for `payments-consumer` is growing. How do you investigate and what would you do?

**Model answer.**
1. **Where:** `kafka-consumer-groups --describe` — lag by partition. *All partitions* growing → global throughput/capacity or downstream issue. *One partition* → hot key or stuck/poison message.
2. **Rates:** compare produce rate vs consume rate over time; step change at a deploy? Consumer count vs partitions (idle consumers?). Rebalance frequency in logs (`Revoking previously assigned partitions`).
3. **Handler profile:** latency per record — DB/API dependency slow? thread dump; GC pauses. Retries blocking? Check DLQ rate.
4. **Fixes:** scale consumers up to #partitions; batch DB writes; parallelise within a partition while preserving key order (per-key worker queues); fix slow dependency or add circuit breaker; skip/park poison message; increase partitions if consumer count capped (acknowledge key-remapping cost).
5. **Protect:** SLO on lag *time* (age of oldest unprocessed message), alert at burn rate; capacity headroom ≥ 2× for catch-up; ensure retention ≥ worst-case catch-up (else data loss on expiry).

**Follow-ups.** *"Lag is zero in all partitions yet users see delays?"* — Look at end-to-end latency: producer batching, ingestion before Kafka, downstream after the consumer. *"Can lag cause data loss?"* — Yes if lag exceeds retention: unread segments get deleted.

## 11. Interviewer's perspective

- **Probing:** do you understand Kafka's *guarantees and their boundaries* rather than reciting the logo? Can you reason about partitions/keys, durability knobs and consumer behaviour under failure?
- 🟢 **Green flags:** explains key→partition→ordering; RF=3/min.insync=2/acks=all trade-off; consumer idempotency despite "exactly-once"; lag monitoring; outbox/CDC; partition math; compaction use-case; DLQ/retry topic design; knows rebalance pitfalls; knows Kafka isn't ideal for per-message delay/priority.
- 🔴 **Red flags:** "Kafka guarantees global order"; "exactly-once means no duplicates ever, end-to-end"; increase partitions casually; Kafka for everything including RPC; `acks=1` for payments; ignores hot keys; never mentions ISR or consumer groups.
- **Follow-up chain:** *Why Kafka over SQS?* → *Partition key?* → *How many partitions?* → *Broker dies?* → *Consumer crashes?* → *Duplicates?* → *Reprocess last week?* → *Lag growing?* → *Multi-region?*

## 12. Cheat sheet

- **Log, not queue**: append-only, retained, replayable; consumers keep **offsets**.
- **Order = per partition**; `partition = hash(key) % N`; changing N remaps keys.
- **Parallelism = #partitions** (per group); groups are independent subscribers.
- Durable setup: **RF=3, `min.insync.replicas=2`, `acks=all`, idempotent producer, no unclean election**.
- **ISR** = caught-up replicas; **HW** = what consumers can see; leader chosen from ISR.
- **Commit after processing ⇒ at-least-once**; make consumers **idempotent**; EOS only inside Kafka.
- **Rebalance** pauses/duplicates → cooperative-sticky + static membership + short poll loops.
- **Compaction** = latest value per key (+ tombstones) for state/changelog topics.
- Fast because: **sequential I/O, page cache, zero-copy, batching, compression**.
- Monitor: **consumer lag (time), URP, ISR shrinks, disk, request latency**.

## 13. Further reading

- [Apache Kafka documentation](https://kafka.apache.org/documentation/) (design, replication, log compaction sections)
- Jay Kreps — [The Log: What every software engineer should know about real-time data's unifying abstraction](https://notes.stephenholiday.com/Kafka.pdf)
- [Confluent — Exactly-once Semantics are Possible: Here's How Kafka Does it](https://www.confluent.io/blog/exactly-once-semantics-are-possible-heres-how-apache-kafka-does-it/)
- [Kafka: The Definitive Guide (O'Reilly)](https://www.confluent.io/resources/kafka-the-definitive-guide-v2/)
- [Debezium documentation](https://debezium.io/documentation/)
- Related: [Message Queues](01-message-queues.md) · [Pub/Sub](06-publish-subscribe.md) · [Idempotent Operations](04-idempotent-operations.md) · [Design a distributed message queue](../13-case-studies/23-distributed-message-queue-kafka.md)
