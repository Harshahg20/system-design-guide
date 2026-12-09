# Message Queues

> **Roadmap node(s):** Message Queues · **Level:** Intermediate · **Read time:** ~25 min
> **Prerequisites:** [Latency vs Throughput](../01-foundations/04-latency-vs-throughput.md), [Availability Patterns](../02-cap-consistency-availability/04-availability-patterns.md), [Horizontal Scaling](../04-load-balancing-and-app-layer/03-horizontal-scaling.md)

## 1. TL;DR

- A **message queue** is a durable buffer between a **producer** and a **consumer**. It decouples them in *time* (consumer can be down), *rate* (producer can burst) and *failure* (a crash on one side does not crash the other).
- Queues turn "do it now, and make the user wait" into "accept it now, do it soon" — the foundation of **asynchronism**.
- Delivery guarantees: **at-most-once** (may lose), **at-least-once** (may duplicate), **exactly-once** (in practice = at-least-once delivery + **idempotent** processing).
- Production queues need: **acknowledgements**, **visibility timeout / redelivery**, a **dead-letter queue (DLQ)** for **poison messages**, **retries with backoff**, and **monitoring of queue depth and age**.
- **Ordering** is only guaranteed within a partition / message group / single consumer — never globally at scale. Choose a **partition key** to get ordering where you need it.
- Typical products: **RabbitMQ** (smart broker, routing), **Amazon SQS** (managed, simple, standard or FIFO), **ActiveMQ**, **Azure Service Bus**; for log-style streaming see [Kafka](05-kafka-and-event-streaming.md).

## 2. Why this matters in interviews

Almost every HLD answer past the first diagram reaches for a queue: *notification fan-out, video transcoding, order processing, email sending, web crawling, ad-click aggregation, payment webhooks.* Interviewers want to hear that you know **why** you add it (smoothing bursts, isolating failures, independent scaling), **what you give up** (latency, simplicity, ordering, exactly-once) and **how it fails** (duplicates, poison messages, unbounded growth, lost messages on producer crash).

Frequently reported themes: "What happens if the consumer crashes after processing but before ack?", "How do you guarantee ordering?", "How do you avoid processing a payment twice?", "What is a DLQ?" Related case studies: [Notification system](../13-case-studies/09-notification-system.md), [Distributed message queue](../13-case-studies/23-distributed-message-queue-kafka.md), [Payment system](../13-case-studies/20-payment-system.md), [Job scheduler](../13-case-studies/24-distributed-job-scheduler.md).

## 3. Core concepts (from first principles)

### 3.1 The problem queues solve

Imagine a restaurant where the waiter must stand at the kitchen until your dish is cooked before taking another order. Throughput collapses. Real restaurants use an **order ticket rail**: waiters drop tickets, cooks pull them at their own pace. That rail is a queue.

In software, **synchronous** calls couple three things:

| Coupling | Symptom without a queue | What the queue gives you |
|---|---|---|
| **Time** | Caller blocks until callee finishes; callee down = caller fails | Producer returns after enqueue; consumer can be offline |
| **Rate** | Burst of 10k req/s hits a service sized for 1k | Queue absorbs the burst; consumer drains at its max rate (**load leveling**) |
| **Failure** | One slow dependency cascades up the call chain | Retries and DLQ localise failures |

### 3.2 Vocabulary

- **Producer / Publisher** — writes messages.
- **Consumer / Worker** — reads and processes messages.
- **Broker** — the server that stores and routes messages (RabbitMQ node, SQS service, Kafka brokers).
- **Message** — a payload (usually JSON/Avro/Protobuf) plus metadata (ID, timestamp, headers, attributes).
- **Queue** — an ordered store; in the **competing consumers** model each message is processed by *one* consumer. (If every subscriber needs every message you want [pub/sub](06-publish-subscribe.md).)
- **Acknowledgement (ack)** — consumer tells broker "done, you may delete it". **Nack** = "failed, redeliver/discard".
- **Visibility timeout** (SQS) / **unacked redelivery** (RabbitMQ, on channel close) — after a message is handed out, it is hidden from other consumers for a while; if no ack arrives, it reappears.
- **Dead-letter queue (DLQ)** — a side queue where messages go after exceeding a max delivery attempts or when explicitly rejected.
- **Poison message** — a message that *always* fails (malformed payload, bug triggered by data). Without a DLQ it blocks the queue or loops forever.
- **Queue depth** and **message age** — the two health numbers to watch.

### 3.3 Delivery semantics

Network and process failures mean that after a send or a process there is *always* a moment where the sender doesn't know whether the other side succeeded (the **Two Generals problem**). That forces a choice:

| Semantics | How | Failure outcome | Typical use |
|---|---|---|---|
| **At-most-once** | Fire and forget; ack/delete **before** processing; no retry | Message may be **lost**, never duplicated | Metrics samples, non-critical logs, "latest position" telemetry |
| **At-least-once** | Process, **then** ack; redeliver if no ack; retry producer sends | Message may be **duplicated**, never lost | Default for most systems: orders, emails, payments (with idempotency) |
| **Exactly-once** | See below | Each message's *effect* happens once | Money, inventory, counters |

**Why "exactly-once delivery" is essentially a myth:** a message crossing a network can only be made reliable by retrying until acknowledged, and retries produce duplicates when the ack (not the message) is lost. You cannot atomically "deliver and process" across two independent systems. What systems *can* provide is **exactly-once processing / effect**, built from:

> **at-least-once delivery + idempotent (or deduplicating) consumer = effectively-once**

Kafka's "exactly-once semantics" (idempotent producer + transactions + `read_committed`) works because input offsets, output messages and state are all in Kafka and committed atomically; once you write to an *external* database or call an HTTP API, you are back to needing [idempotent operations](04-idempotent-operations.md).

### 3.4 Ordering

- A **single queue with a single consumer** preserves order — and has no parallelism.
- With **competing consumers**, message 1 may be slower than message 2 → out-of-order completion. Retries make it worse (message 1 fails, is redelivered after message 2 succeeded).
- Scalable systems provide **per-key ordering**: all messages with the same **partition key** (e.g. `user_id`, `order_id`, `account_id`) go to the same partition/shard/message group, consumed by one consumer at a time. Examples: Kafka partitions, SQS FIFO `MessageGroupId`, RabbitMQ consistent-hash exchange or single-active-consumer, Azure Service Bus sessions.
- Choose the key to match the *entity whose invariants need ordering*. Too coarse → hot partition; too fine → no useful ordering.

## 4. How it works

### 4.1 Basic architecture

```mermaid
flowchart LR
    P1["Producer A"] --> Q["Queue (durable)"]
    P2["Producer B"] --> Q
    Q --> C1["Consumer 1"]
    Q --> C2["Consumer 2"]
    Q --> C3["Consumer 3"]
    Q -. "max retries exceeded" .-> DLQ["Dead-Letter Queue"]
    DLQ --> OPS["Alert + manual / automated redrive"]
```

### 4.2 Message lifecycle with acks and redelivery

```mermaid
sequenceDiagram
    participant P as Producer
    participant B as Broker
    participant C as Consumer
    P->>B: send(msg)
    B-->>P: persisted (confirm)
    C->>B: receive()
    B-->>C: msg (hidden for visibility timeout)
    C->>C: process(msg)
    alt success
        C->>B: ack / delete
        B->>B: remove msg
    else crash or timeout
        Note over B: no ack before timeout
        B->>B: msg visible again, receiveCount++
        C->>B: receive() again (duplicate delivery)
    end
    Note over B: receiveCount > maxReceive => move to DLQ
```

The crash window "processed but not yet acked" is the origin of at-least-once duplicates.

### 4.3 The producer side: don't lose the message either

A common bug: update the DB, then publish to the queue; the process crashes between the two → DB changed, no event. The fix is the **transactional outbox**: write the event to an `outbox` table in the *same DB transaction* as the state change, and let a relay publish it (at-least-once). See [CDC & outbox](../12-distributed-systems-advanced/06-gossip-quorum-crdt-and-cdc.md). Producers also use **publisher confirms** (RabbitMQ) / `acks=all` (Kafka) so they know the broker persisted the message.

### 4.4 Retries, backoff and DLQ policy

- **Immediate retry** is usually wrong: the dependency is probably still down; you amplify load (see [Retry Storm](../08-performance-antipatterns/02-compute-and-resource-antipatterns.md)).
- Use **exponential backoff with jitter** (SQS: raise visibility timeout on each failure; RabbitMQ: retry queues with TTL, or delayed-message plugin; Kafka: retry topics `orders.retry.1m`, `orders.retry.10m`).
- Cap with **maxReceiveCount** (commonly 3–10) → **DLQ**.
- **Alert on DLQ depth > 0**, keep the original message plus failure reason/stack trace in headers, and build a **redrive** tool (SQS has a built-in DLQ redrive).
- DLQ retention should be longer than the main queue's (e.g. 14 days vs 4 days) so you have time to investigate.

### 4.5 RabbitMQ vs SQS vs Kafka at a glance

| Aspect | RabbitMQ | Amazon SQS | Kafka |
|---|---|---|---|
| Model | Smart broker: exchanges (direct/topic/fanout/headers) → queues | Simple managed queue (Standard or FIFO) | Distributed append-only **log**, consumer-pulled |
| Message after consumption | Deleted on ack | Deleted by consumer | **Retained** by time/size; replayable |
| Ordering | Per queue (single consumer) | FIFO queues per message group; Standard = best effort | Per partition |
| Throughput | Tens of thousands/s per node | Practically unlimited (standard); FIFO limited (300 msg/s per API action without batching, 3k with batching; high-throughput mode higher) | Hundreds of thousands to millions/s per cluster |
| Routing | Rich | Via SNS fan-out | Topics/partitions only |
| Ops burden | You run it (or CloudAMQP) | Zero | Significant (or managed: MSK, Confluent) |
| Best for | Task routing, RPC, complex routing | Simple decoupling on AWS | Event streaming, replay, huge scale |

(Quotas change; check current docs.)

## 5. Real-world examples

- **Amazon SQS** was one of the very first AWS services (2004); Amazon retail uses queues pervasively to decouple order pipeline stages.
- **Uber** and **LinkedIn** moved to Kafka-style logs for event pipelines; **LinkedIn** created Kafka for activity-stream ingestion.
- **Shopify, Instagram, GitHub** use Redis/RabbitMQ-backed job queues (Sidekiq, Celery, Resque) to run emails, image processing and webhooks off the request path — see [Task queues](02-task-queues-and-background-jobs.md).
- **Stripe** documents idempotency keys and webhook retry with exponential backoff for up to ~3 days — a model for consumer-visible at-least-once.
- **Netflix** uses queues (SQS, Kafka via Keystone) to decouple the encoding pipeline stages.

## 6. Hands-on example

A small, runnable in-memory queue that demonstrates **visibility timeout, redelivery, poison messages and a DLQ**. Run with `python3 queue_demo.py`.

```python
import threading
import time
import uuid
from collections import OrderedDict


class Message:
    def __init__(self, body):
        self.id = uuid.uuid4().hex[:6]
        self.body = body
        self.receive_count = 0
        self.visible_at = 0.0


class SimpleQueue:
    """Toy SQS-like queue: at-least-once, visibility timeout, DLQ."""

    def __init__(self, name, visibility_timeout=0.3, max_receives=3, dlq=None):
        self.name = name
        self.visibility_timeout = visibility_timeout
        self.max_receives = max_receives
        self.dlq = dlq
        self._msgs = OrderedDict()
        self._lock = threading.Lock()

    def send(self, body):
        m = Message(body)
        with self._lock:
            self._msgs[m.id] = m
        return m.id

    def receive(self):
        now = time.monotonic()
        with self._lock:
            for m in list(self._msgs.values()):
                if m.visible_at > now:
                    continue
                if m.receive_count >= self.max_receives and self.dlq is not None:
                    del self._msgs[m.id]           # exceeded -> dead-letter it
                    self.dlq.send(m.body)
                    print(f"  [{self.name}] -> DLQ: {m.body!r}")
                    continue
                m.receive_count += 1
                m.visible_at = now + self.visibility_timeout
                return m
        return None

    def delete(self, msg_id):                     # the "ack"
        with self._lock:
            self._msgs.pop(msg_id, None)

    def depth(self):
        with self._lock:
            return len(self._msgs)


def worker(q, crash_once):
    """Process messages; 'BAD' always raises; one message crashes before ack."""
    crashed = set()
    idle_rounds = 0
    while idle_rounds < 6:
        m = q.receive()
        if m is None:
            idle_rounds += 1
            time.sleep(0.15)
            continue
        idle_rounds = 0
        try:
            if m.body == "BAD":
                raise ValueError("poison message")
            if m.body in crash_once and m.id not in crashed:
                crashed.add(m.id)
                print(f"  worker crashed after processing {m.body!r} (no ack)")
                continue                           # simulate crash before ack
            print(f"  processed {m.body!r} (attempt {m.receive_count})")
            q.delete(m.id)                         # ack AFTER processing
        except Exception as exc:
            print(f"  failed {m.body!r}: {exc} (attempt {m.receive_count})")


if __name__ == "__main__":
    dlq = SimpleQueue("orders-dlq")
    q = SimpleQueue("orders", visibility_timeout=0.3, max_receives=3, dlq=dlq)
    for body in ["order-1", "order-2", "BAD", "order-3"]:
        q.send(body)
    worker(q, crash_once={"order-2"})
    print("main depth:", q.depth(), "| DLQ depth:", dlq.depth())
```

Expected behaviour: `order-2` is processed twice (duplicate delivery — the consumer must be idempotent), `BAD` is attempted 3 times and lands in the DLQ.

### Same idea with a real broker (Python + RabbitMQ `pika`, sketch)

```python
import json
import pika

conn = pika.BlockingConnection(pika.ConnectionParameters("localhost"))
ch = conn.channel()
ch.queue_declare(queue="orders", durable=True,
                 arguments={"x-dead-letter-exchange": "", "x-dead-letter-routing-key": "orders.dlq"})
ch.queue_declare(queue="orders.dlq", durable=True)
ch.confirm_delivery()                                  # publisher confirms
ch.basic_publish("", "orders", json.dumps({"id": 1}),
                 properties=pika.BasicProperties(delivery_mode=2))   # persistent

def handle(ch_, method, props, body):
    try:
        process(json.loads(body))
        ch_.basic_ack(method.delivery_tag)
    except Exception:
        ch_.basic_nack(method.delivery_tag, requeue=False)  # -> DLX -> DLQ

ch.basic_qos(prefetch_count=10)                        # bound in-flight work (back pressure!)
ch.basic_consume("orders", handle)
ch.start_consuming()
```

### Sizing a queue (back-of-envelope)

- Producers emit **2,000 msg/s** at peak, consumers handle **150 msg/s each** → need ≥ 14 consumers; provision ~20 (headroom).
- Average message 2 KB, retention 4 days: 2,000 × 2 KB × 86,400 × 4 ≈ **1.4 TB** if the queue never drains — a reason to alert on **age of oldest message** rather than only depth.
- Little's law: in-flight messages = arrival rate × processing time = 2,000 × 0.1 s = 200 → set consumer prefetch/visibility accordingly. See [Latency vs Throughput](../01-foundations/04-latency-vs-throughput.md).

## 7. Trade-offs & decision guide

| Choose… | When |
|---|---|
| **Synchronous call** | User needs the result *now*, work is fast (<100 ms), dependency is reliable |
| **Queue (async work)** | Work is slow, spiky, retryable, or the dependency is flaky; user can be told "accepted" |
| **Standard queue (unordered)** | Maximum throughput, consumers idempotent, order irrelevant |
| **FIFO / partitioned queue** | Per-entity ordering matters (account ledger, state machine transitions) |
| **At-least-once + idempotent consumer** | Default for anything important |
| **At-most-once** | Loss is acceptable and duplicates are harmful or costly |
| **Queue vs log** | Queue: work distribution, delete after processing. Log ([Kafka](05-kafka-and-event-streaming.md)): replay, multiple independent consumers, event sourcing, analytics |

Costs of adding a queue: extra latency, extra infrastructure to operate, eventual consistency visible to users, harder debugging (need trace IDs across the hop), and the need to design for duplicates and reordering.

## 8. Common pitfalls & anti-patterns

- ❌ **Ack before processing** → silent message loss when the worker crashes.
- ❌ **No idempotency** under at-least-once → double charges, double emails.
- ❌ **No DLQ / no max retries** → poison message loops forever, or blocks a FIFO group.
- ❌ **Visibility timeout shorter than processing time** → message redelivered while still being processed → concurrent duplicate work. Extend (heartbeat) or size to p99 × 2.
- ❌ **Unbounded queue** with no alerting → hours of lag nobody notices; see [back pressure](03-back-pressure.md).
- ❌ **Large payloads in messages** — use the **claim-check** pattern (store blob in S3, put the pointer in the message); see [messaging patterns](../10-cloud-design-patterns/03-messaging-patterns.md).
- ❌ **Assuming global order** with multiple consumers.
- ❌ **Dual write** (DB then publish) without outbox.
- ❌ Using a queue as a database or for request/response RPC where a direct call is simpler.
- ❌ Hot partition key (e.g. `country`, `tenant_id` with one giant tenant).

## 9. Interview question bank

| # | Question | Level | Where it shows up | What a strong answer covers |
|---|---|---|---|---|
| 1 | What is a message queue and why use one? | Beginner | Any async design | Decoupling in time/rate/failure; load leveling; producer/consumer |
| 2 | Queue vs pub/sub? | Beginner | Notification, feed fan-out | Competing consumers vs every subscriber gets a copy; link to [pub/sub](06-publish-subscribe.md) |
| 3 | At-most-once vs at-least-once vs exactly-once? | Intermediate | Payments, ordering | Ack timing; duplicates vs loss; exactly-once = at-least-once + idempotency |
| 4 | Consumer crashes after processing but before ack — what happens? | Intermediate | Reliability follow-up | Visibility timeout, redelivery, duplicate → idempotent consumer |
| 5 | What is a DLQ and when does a message go there? | Intermediate | Any queue design | maxReceiveCount, poison messages, alerting, redrive |
| 6 | How do you guarantee ordering? | Intermediate | Chat, ledger, state machines | Per-key partitioning, single consumer per key, retries break order, FIFO throughput limits |
| 7 | How do you handle a poison message? | Intermediate | Reliability | Bounded retries, DLQ, schema validation, don't block partition (skip + park) |
| 8 | How do you size consumers and the queue? | Intermediate | Capacity estimation | Little's law, drain rate vs arrival rate, headroom, autoscale on depth/age |
| 9 | How do you avoid losing a message on the producer side? | Advanced | Event-driven systems | Transactional outbox, publisher confirms, `acks=all` |
| 10 | RabbitMQ vs SQS vs Kafka? | Intermediate | Tech selection | Table in §4.5; replay, routing, ops, throughput |
| 11 | Queue is growing without bound. What do you do? | Advanced | Incident scenario | Check consumer errors vs throughput, scale out, backpressure/shed, DLQ, find slow dependency |
| 12 | Visibility timeout set to 30s but jobs take up to 5 min — what breaks? | Intermediate | Gotcha | Duplicate concurrent processing; heartbeat extension; right-size |
| 13 | How do you make a consumer idempotent? | Intermediate | Payments | Idempotency key + dedupe table, upserts, natural idempotency; see [idempotency](04-idempotent-operations.md) |
| 14 | How do you do request/response over a queue? | Advanced | Async API | `correlation_id` + reply-to queue, or 202 + status polling; see [Async request-reply](../10-cloud-design-patterns/03-messaging-patterns.md) |
| 15 | How would you delay a message by 10 minutes? | Intermediate | Reminders, retries | SQS DelaySeconds (max 15 min), RabbitMQ TTL+DLX, scheduler table, Kafka retry topics |
| 16 | How do you prioritise messages? | Intermediate | Notifications, jobs | Separate queues per priority with weighted consumers, avoid starvation |
| 17 | When would you *not* use a queue? | Beginner | Judgment | Needs sync response, low latency, simple/low volume, adds failure modes |

## 10. Worked answers

### Q: A consumer processes an order, then crashes before acking. How do you avoid charging twice?

**Model answer.**
1. State the semantics: with ack-after-process we have **at-least-once**, so duplicates *will* happen — not only from crashes but from visibility-timeout expiry, network partitions between consumer and broker, and producer retries.
2. Make the **handler idempotent**. Each message carries a stable **idempotency key** (e.g. `order_id`, or a producer-generated UUID). The consumer does, in **one DB transaction**: `INSERT INTO processed_messages(key) ...` (unique constraint) and the business write (insert payment, update order). If the insert conflicts, it's a duplicate: skip the side effect and ack.
3. For *external* side effects (payment gateway), pass the same idempotency key downstream (Stripe `Idempotency-Key` header) so the gateway dedupes.
4. Ack only after the transaction commits. Set visibility timeout > p99 processing time and extend with heartbeats on long jobs.
5. Retention of dedupe keys: at least the maximum redelivery window (e.g. 7 days) plus margin; a TTL index or periodic cleanup.

**Follow-ups.**
- *"Why not just use exactly-once delivery?"* — It does not exist across a network boundary + external side effects; Kafka transactions only cover Kafka-to-Kafka.
- *"What if dedupe store is a different system than the business DB?"* — You lose atomicity; prefer same DB, or make the business write itself idempotent (upsert by natural key / `UNIQUE(order_id)`), or use outbox + inbox.
- *"What about the key's scope?"* — Per operation, not per user; a retried identical request reuses the key, a new intent gets a new one.

### Q: How would you design for ordering of events per user at 100k msg/s?

**Model answer.**
- Global ordering at that scale is impossible without a single bottleneck; requirement is almost always **per-entity** ordering.
- Partition by `user_id` (hash). Same user → same partition → one consumer in the group reads it sequentially. Kafka: key = user_id; SQS FIFO: `MessageGroupId = user_id`.
- Parallelism = number of partitions (e.g. 100k msg/s ÷ 5k msg/s per consumer ≈ 20 consumers → 64 partitions for headroom and future growth, since partitions can't be easily reduced).
- Retries: a failed message blocks later messages of the same key if you want strict order. Options: block-and-retry with backoff (strict), or park to a retry topic and accept reordering with **version numbers/sequence** so consumers drop stale updates.
- Hot keys: one celebrity user could saturate one partition; mitigate by sub-keying if ordering across sub-streams isn't needed, or by splitting heavy logic off the ordered path.
- Rebalance/failover: while a partition moves, in-flight messages may be re-processed → idempotency again.

**Follow-ups.** *"Can you change partition count later?"* — Adding partitions changes key→partition mapping and breaks ordering during the transition; plan capacity up front or migrate to a new topic. *"What if a message must be processed after a *different* user's message?"* — Cross-key ordering requires a single partition or a saga/coordinator; question the requirement.

### Q: The queue depth keeps growing in production. Walk me through it.

**Model answer.**
1. **Quantify**: arrival rate vs consumption rate vs error rate; depth *and* oldest-message age; is it a step change (deploy, dependency outage) or gradual (traffic growth)?
2. **Consumers healthy?** Crash loops, repeated failures (→ retries inflate load), a poison message monopolising a FIFO group, visibility timeout too short (messages processed twice = wasted capacity).
3. **Downstream bottleneck?** Slow DB or API dominates; adding consumers will make it worse (see [Retry storms](../08-performance-antipatterns/02-compute-and-resource-antipatterns.md)). Apply [back pressure](03-back-pressure.md): cap concurrency, circuit-break.
4. **Mitigate**: scale consumers (autoscale on depth/age, e.g. KEDA), shed or defer low-priority work, move poison messages to DLQ, temporarily raise batch size.
5. **Protect the producer side**: if queue age breaches the SLA, return 429/degrade features instead of accepting unbounded work.
6. **Prevent**: SLO on message age, alerts on depth *derivative*, load tests, runbook, capacity headroom ≥ 2×.

**Follow-ups.** *"Why alert on age and not depth?"* — Depth is meaningless without rate; 1M messages at 100k/s drain is 10 s, 1k messages stuck for 3 hours is an outage. *"Autoscaling oscillates"* — use stabilization windows and scale on backlog-per-consumer.

## 11. Interviewer's perspective

- **Probing:** do you know the *failure semantics*, not just the box-and-arrow? Can you reason about duplicates, ordering and overload?
- 🟢 **Green flags:** mentions ack-after-process and idempotency unprompted; DLQ with alerting; outbox for producer; per-key ordering; message age monitoring; claim-check; says "exactly-once effect".
- 🔴 **Red flags:** "the queue guarantees exactly once"; no retry or DLQ plan; global ordering claim; queue as a magic fix for an under-provisioned consumer; ignoring producer-side dual-write.
- **Typical follow-up chain:** *Why a queue?* → *What if consumer crashes?* → *Duplicates?* → *Ordering?* → *Poison message?* → *Backlog growing?* → *Kafka vs SQS?*

## 12. Cheat sheet

- Queue = **durable buffer** → decouple time, rate, failure.
- **Ack after processing** ⇒ at-least-once ⇒ **consumers must be idempotent**.
- **Exactly-once = at-least-once + idempotency**; delivery alone can't be exactly-once.
- **Visibility timeout** > p99 processing time; heartbeat for long jobs.
- **DLQ** after N receives; alert on DLQ depth; keep reason; support redrive.
- **Order only per key** (partition / message group); retries break order.
- **Outbox** on the producer side; **claim check** for large payloads.
- Watch **message age**, depth trend, consumer lag, DLQ depth, error rate.

## 13. Further reading

- [System Design Primer — Asynchronism](https://github.com/donnemartin/system-design-primer#asynchronism)
- [Amazon SQS Developer Guide](https://docs.aws.amazon.com/AWSSimpleQueueService/latest/SQSDeveloperGuide/welcome.html) (visibility timeout, DLQ, FIFO)
- [RabbitMQ Tutorials & Reliability Guide](https://www.rabbitmq.com/tutorials) and [Reliability Guide](https://www.rabbitmq.com/docs/reliability)
- [Microsoft Azure — Messaging cloud design patterns](https://learn.microsoft.com/en-us/azure/architecture/patterns/category/messaging)
- [Brave New Geek — You Cannot Have Exactly-Once Delivery](https://bravenewgeek.com/you-cannot-have-exactly-once-delivery/)
- Next: [Task Queues & Background Jobs](02-task-queues-and-background-jobs.md) · [Idempotent Operations](04-idempotent-operations.md) · [Kafka](05-kafka-and-event-streaming.md)
