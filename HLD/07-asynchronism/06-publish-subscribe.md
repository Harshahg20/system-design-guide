# Publish / Subscribe (Pub/Sub)

> **Roadmap node(s):** Publish/Subscribe (Pub/Sub), Asynchronism · **Level:** Intermediate · **Read time:** ~24 min
> **Prerequisites:** [Message Queues](01-message-queues.md), [Kafka & Event Streaming](05-kafka-and-event-streaming.md)

## 1. TL;DR

- **Pub/Sub** decouples **publishers** (who emit events to a *topic*) from **subscribers** (who register interest). Publishers don't know who listens; **every subscription receives its own copy** of each matching message (**fan-out**).
- Queue = *competing consumers* (each message processed once by one worker). Pub/Sub = *each subscriber/subscription gets every message*; inside a subscription you can still have competing consumers (**queue per subscriber**).
- Models: **topic-based** (subscribe to `orders.created`), **content-based** (filter on attributes), **wildcard/hierarchical** (`orders.*.eu`), **type-based** (event classes).
- **Push** (broker calls your HTTPS endpoint/Lambda) vs **pull** (consumer polls). Push = low latency & simple consumers but needs back pressure/auth/retries; pull = consumer-controlled rate (natural [back pressure](03-back-pressure.md)).
- **Durability matters:** ephemeral pub/sub (Redis `PUBLISH`, NATS core, MQTT QoS 0) drops messages for offline subscribers; **durable subscriptions** (SNS→SQS, Google Pub/Sub, Kafka consumer groups, JMS durable) buffer them.
- Canonical production pattern: **SNS topic → many SQS queues** (or Kafka topic → many consumer groups) — fan-out + independent retries + per-subscriber DLQ.
- Costs: eventual consistency, duplicate delivery, schema coupling (event contracts), hard-to-trace flows, and "who consumes this?" discoverability.

## 2. Why this matters in interviews

Pub/Sub is the answer to "N services must react to one event" — new order → inventory, billing, email, analytics, recommendations. It underlies [notification systems](../13-case-studies/09-notification-system.md), [news feed fan-out](../13-case-studies/10-news-feed-twitter.md), [chat](../13-case-studies/11-chat-system-whatsapp.md) presence/typing, [ride tracking](../13-case-studies/14-ride-sharing-uber.md), and live dashboards. Interviewers probe: *queue vs topic? push vs pull? what if a subscriber is down or slow? ordering? how do you add a new consumer without touching the producer? at-least-once & duplicates? event schema evolution? fan-out for a user with 50M followers?*

## 3. Core concepts (from first principles)

### 3.1 The problem: tight coupling at the producer

Without pub/sub, the Order service must call Inventory, Billing, Email, Analytics… in code:

```text
OrderService.placeOrder():
    inventory.reserve(); billing.charge(); email.send(); analytics.track(); ...   ← knows everyone, fails if any is down
```
Each new consumer = change + redeploy producer; latency = sum of all calls; failure of one blocks the rest. With pub/sub the producer emits **one** `OrderPlaced` event; consumers subscribe independently.

Analogy: a **newspaper**: the publisher prints once; any number of subscribers receive their own copy; the publisher doesn't know them individually. (A *queue* is a **ticket counter line**: each customer is served by exactly one clerk.)

### 3.2 Roles & vocabulary

| Term | Meaning |
|---|---|
| **Publisher / Producer** | Emits messages to a topic; unaware of subscribers. |
| **Topic / Channel / Subject** | Logical address for messages (`orders`, `sensors/eu/temp`). |
| **Subscription** | A subscriber's registration (topic + filter + delivery config). Owns its own backlog and cursor. |
| **Subscriber** | Consumer(s) attached to a subscription. |
| **Broker / Event bus** | Routes and stores messages (SNS, Google Pub/Sub, EventBridge, Kafka, NATS, RabbitMQ topic exchange, Redis). |
| **Fan-out** | One message → many subscriptions. |
| **Filter** | Subscription rule on topic name or message attributes. |
| **Durable subscription** | Broker retains messages while subscriber is offline. |

### 3.3 Subscription matching models

| Model | How | Example |
|---|---|---|
| **Topic-based** | Exact topic name | Kafka topic, SNS topic |
| **Hierarchical / wildcard** | Pattern on dotted/slashed names | RabbitMQ topic exchange (`orders.*.created`, `#`), MQTT (`home/+/temp`, `home/#`), NATS (`orders.>`) |
| **Content-based** | Predicate on attributes/payload | SNS filter policies, Google Pub/Sub filters, EventBridge rules |
| **Type-based** | Subscribe to event class | In-process event buses (Guava/Spring events) |

### 3.4 Queue vs Pub/Sub vs Log

| | Work queue (SQS) | Pub/Sub (SNS, Redis pub/sub) | Log (Kafka) |
|---|---|---|---|
| Who gets a message | One consumer | **All** subscriptions | One consumer **per group**, all groups |
| Offline subscriber | Messages wait in queue | Ephemeral: lost; durable: buffered | Messages retained, resume from offset |
| Replay | No | Usually no | **Yes** |
| Typical use | Task distribution | Notifications, fan-out | Event streaming, integration backbone |

In practice **pub/sub + queues are combined**: topic fan-out into per-consumer queues, each with competing workers: that gives both "everyone gets it" and "scale each consumer horizontally".

### 3.5 Push vs pull delivery

| | Push | Pull |
|---|---|---|
| Who initiates | Broker → subscriber (HTTP webhook, Lambda, WebSocket, gRPC stream) | Subscriber polls/streams from broker |
| Latency | Lowest | Poll interval (or long-poll/streaming pull) |
| Rate control | Broker must respect subscriber capacity (flow control, ack deadline, `max outstanding`) | Subscriber decides when and how much |
| Operational | Needs public/authenticated endpoint, retries with backoff, DLQ | Needs polling loop, credentials to broker |
| Examples | SNS→HTTPS/Lambda, Pub/Sub push subscriptions, webhooks, Redis pub/sub, MQTT | SQS polling, Kafka, Pub/Sub pull/StreamingPull |

Rule of thumb: **pull for internal high-throughput consumers**, push for **serverless/webhook** integrations and real-time UI updates (via WebSocket/SSE gateways, see [realtime communication](../03-networking-dns-cdn/05-realtime-communication.md)).

### 3.6 Event kinds (design of messages)

- **Event notification:** thin event (`OrderPlaced{order_id}`); subscribers call back for details. Low coupling, extra calls, race with changing data.
- **Event-carried state transfer:** event contains the data subscribers need (`OrderPlaced{order_id, items, address, total}`) → no call-backs, subscribers can maintain local read models; larger events and versioning burden.
- **Command vs event:** a command (`ChargeCard`) targets one handler and expects it to act — use a queue; an event (`CardCharged`) states a fact — use pub/sub. Name events in past tense.
- Always include: `event_id` (dedupe), `type`, `version`/schema id, `occurred_at`, `producer`, `correlation/trace id`, `partition/ordering key`. Use schemas (Avro/Protobuf/JSON Schema + registry) with **backward-compatible** evolution (add optional fields; never repurpose).

## 4. How it works

### 4.1 Fan-out with durable subscribers (SNS → SQS pattern)

```mermaid
flowchart LR
    ORD["Order Service (publisher)"] -->|"publish OrderPlaced"| T(("Topic: orders"))
    T -->|"filter: all"| Q1["SQS: inventory-queue"] --> W1["Inventory workers"]
    T -->|"filter: amount > 100"| Q2["SQS: fraud-queue"] --> W2["Fraud workers"]
    T -->|"filter: all"| Q3["SQS: email-queue"] --> W3["Email workers"]
    T -->|"push"| L["Lambda / Webhook (analytics)"]
    Q1 -. "max receives" .-> D1["DLQ inventory"]
    Q3 -. "max receives" .-> D3["DLQ email"]
```
Each subscriber has its **own queue, retry policy, DLQ and scaling**. A slow email service doesn't slow inventory. Adding a subscriber = create a queue + subscription; the publisher is untouched.

### 4.2 Message flow & guarantees

```mermaid
sequenceDiagram
    participant P as Publisher
    participant B as Broker (topic)
    participant S1 as Subscription A (backlog)
    participant S2 as Subscription B (backlog)
    participant CA as Consumer A
    participant CB as Consumer B (down)
    P->>B: publish(m1, attrs)
    B->>S1: copy m1 (filter match)
    B->>S2: copy m1 (filter match)
    CA->>S1: pull / push delivery
    CA-->>S1: ack
    Note over S2,CB: B offline: m1 waits in durable subscription (or is lost if ephemeral)
    CB->>S2: later pulls m1, acks
```

### 4.3 Redis Pub/Sub vs Redis Streams

- **Redis Pub/Sub (`PUBLISH`/`SUBSCRIBE`)**: fire-and-forget, at-most-once, **no persistence, no replay**; if the subscriber is disconnected it misses messages. Great for ephemeral signals (cache invalidation broadcast, live presence, WebSocket gateway fan-out between app servers).
- **Redis Streams** (`XADD`, `XREADGROUP`, `XACK`): persistent log with consumer groups — closer to Kafka-lite. See [Redis & distributed caching](../06-caching/04-redis-and-distributed-caching.md).

### 4.4 Fan-out at scale: write-time vs read-time

A topic with a handful of subscribers is easy. **Millions of subscribers per publisher** (celebrity followers, live sports chat) needs different tactics:

| Strategy | Idea | Pros | Cons |
|---|---|---|---|
| **Fan-out on write** | On publish, push the item into each subscriber's inbox/feed | Fast reads | Write amplification (50M copies for one tweet), delays |
| **Fan-out on read** | Subscribers pull from publishers' timelines when reading | Cheap writes | Slow, heavy reads |
| **Hybrid** | Write-time for normal users, read-time for celebrities | Balanced | Complexity |
| **Hierarchical fan-out** | Publish to few edge brokers/shards that each fan out to connected clients | Scales connections | More hops |

See the [news feed](../13-case-studies/10-news-feed-twitter.md) and [notification](../13-case-studies/09-notification-system.md) case studies.

### 4.5 Ordering, duplicates and failures

- **Ordering:** typically per partition/message group/ordering key (Google Pub/Sub ordering keys, SNS FIFO message groups, Kafka partitions). No ordering across subscribers or topics.
- **Delivery:** durable pub/sub is **at-least-once** → idempotent subscribers (see [idempotency](04-idempotent-operations.md)).
- **Poison messages / slow subscriber:** per-subscription **retry policy + DLQ**, ack deadlines (extend or tune), max outstanding messages (flow control).
- **Subscriber added later:** only receives new messages unless the broker supports **replay/seek** (Kafka, Pub/Sub seek to timestamp, Kinesis) — design **bootstrap** (snapshot + stream) for new consumers.
- **Lost publisher message:** use the **outbox pattern** so state change and publish are atomic ([CDC & outbox](../12-distributed-systems-advanced/06-gossip-quorum-crdt-and-cdc.md)).

### 4.6 Topic design guidelines

- Topic per **event type/aggregate** (`orders.events`) rather than per consumer or per entity (millions of topics).
- Keep topics **stable contracts**; version payloads; avoid breaking changes.
- Prefer coarse topics + **filters/attributes** over explosion of topics, unless isolation/ACLs/retention differ.
- Naming: `<domain>.<entity>.<event>` e.g. `payments.charge.succeeded`.
- Governance: schema registry, ownership, retention, access control per topic; document consumers (catalog).

## 5. Real-world examples

- **AWS:** SNS topics fanning out to SQS queues/Lambda/HTTP; **EventBridge** for event routing with content-based rules and schema registry.
- **Google Cloud Pub/Sub:** global, at-least-once, push and pull subscriptions, ordering keys, dead-letter topics, seek/replay.
- **Kafka at LinkedIn/Uber/Netflix** acts as the pub/sub backbone via consumer groups (see [Kafka](05-kafka-and-event-streaming.md)).
- **Slack/Discord/WhatsApp-style** real-time systems use pub/sub between gateway servers (e.g. Redis/NATS/Erlang pg) to route messages to the right connected sockets.
- **MQTT** (IoT) uses hierarchical topics with QoS 0/1/2 and retained messages; **NATS** offers subject-based lightweight pub/sub (JetStream adds persistence).
- **Google Cloud and Azure** (Event Grid, Service Bus topics & subscriptions with filters, sessions) provide managed equivalents.

## 6. Hands-on example

### 6.1 Runnable: in-process pub/sub with durable per-subscriber queues, wildcards, filters, bounded backlog

Run `python3 pubsub_demo.py`. Shows fan-out, wildcard topics, content filters, an offline durable subscriber catching up, and a slow subscriber with a bounded queue (drop-oldest policy).

```python
import fnmatch
import threading
import time
from collections import deque


class Subscription:
    def __init__(self, name, pattern, filter_fn=None, max_backlog=1000, durable=True):
        self.name = name
        self.pattern = pattern              # e.g. "orders.*"
        self.filter_fn = filter_fn          # content-based filter on message attributes
        self.durable = durable              # False => ephemeral (messages lost while offline)
        self.online = True
        self.backlog = deque(maxlen=max_backlog)   # bounded: oldest dropped when full
        self.dropped = 0

    def matches(self, topic, msg):
        return fnmatch.fnmatch(topic, self.pattern) and (self.filter_fn is None or self.filter_fn(msg))

    def deliver(self, topic, msg):
        if not self.online and not self.durable:
            return                                   # ephemeral subscriber misses it
        if len(self.backlog) == self.backlog.maxlen:
            self.dropped += 1                        # drop-oldest (deque does it automatically)
        self.backlog.append((topic, msg))

    def pull(self, n=10):
        out = []
        while self.backlog and len(out) < n:
            out.append(self.backlog.popleft())
        return out


class Broker:
    def __init__(self):
        self.subs = []
        self._lock = threading.Lock()

    def subscribe(self, sub):
        with self._lock:
            self.subs.append(sub)
        return sub

    def publish(self, topic, msg):
        with self._lock:
            targets = [s for s in self.subs if s.matches(topic, msg)]
        for s in targets:                            # FAN-OUT: each subscription gets its own copy
            s.deliver(topic, dict(msg))
        return len(targets)


if __name__ == "__main__":
    b = Broker()
    inventory = b.subscribe(Subscription("inventory", "orders.*"))
    fraud = b.subscribe(Subscription("fraud", "orders.created",
                                     filter_fn=lambda m: m["amount"] > 100))
    emails = b.subscribe(Subscription("emails", "orders.*", durable=True))
    live_ui = b.subscribe(Subscription("live-ui", "orders.*", durable=False))   # ephemeral
    slow = b.subscribe(Subscription("slow-analytics", "orders.*", max_backlog=3))

    emails.online = False                            # both go offline
    live_ui.online = False

    for i, amount in enumerate([50, 500, 20, 900, 70], start=1):
        n = b.publish("orders.created", {"id": i, "amount": amount})
        print(f"published order {i} (amount={amount}) -> delivered to {n} subscriptions")
    b.publish("orders.cancelled", {"id": 2, "amount": 500})

    print("\ninventory backlog   :", len(inventory.backlog), "(got created + cancelled)")
    print("fraud backlog       :", [m["id"] for _, m in fraud.backlog], "(only amount > 100, created only)")
    print("emails (was offline):", len(emails.backlog), "buffered -> catches up when online")
    print("live-ui (ephemeral) :", len(live_ui.backlog), "-> missed everything while offline")
    print("slow-analytics      :", [m["id"] for _, m in slow.backlog], "dropped =", slow.dropped,
          "(bounded backlog, drop-oldest)")
    emails.online = True
    print("emails catch up     :", [(t, m["id"]) for t, m in emails.pull(10)])
```

### 6.2 AWS SNS → SQS fan-out with filter policy (Terraform-ish / CLI)

```bash
aws sns create-topic --name orders
aws sqs create-queue --queue-name fraud-queue \
  --attributes '{"RedrivePolicy":"{\"deadLetterTargetArn\":\"arn:aws:sqs:...:fraud-dlq\",\"maxReceiveCount\":\"5\"}"}'
aws sns subscribe --topic-arn arn:aws:sns:...:orders --protocol sqs \
  --notification-endpoint arn:aws:sqs:...:fraud-queue \
  --attributes '{"FilterPolicy":"{\"amount_band\":[\"high\"],\"event\":[\"created\"]}","RawMessageDelivery":"true"}'
# Publisher sets MessageAttributes: event=created, amount_band=high
```
Remember the **queue policy** that allows the topic to `sqs:SendMessage`.

### 6.3 Google Cloud Pub/Sub (Python, pull with flow control)

```python
from google.cloud import pubsub_v1

subscriber = pubsub_v1.SubscriberClient()
path = subscriber.subscription_path("my-project", "billing-sub")

def callback(message):
    handle(message.data, message.attributes)      # idempotent; dedupe on message.message_id / event_id
    message.ack()                                 # nack() => redelivery; dead-letter after N attempts

flow = pubsub_v1.types.FlowControl(max_messages=100)   # back pressure: cap outstanding messages
future = subscriber.subscribe(path, callback=callback, flow_control=flow)
future.result()
```

### 6.4 Capacity maths: fan-out cost

- 5k events/s × 8 subscriptions = **40k deliveries/s**; at 1 KB ≈ 40 MB/s egress. Each subscription's backlog cost: if one consumer is down for 1 h → 5k × 3,600 × 1 KB = **18 GB** buffered in *that* subscription only. Set retention and DLQ limits accordingly.
- Celebrity post to 20M followers, push-based fan-out at 100k deliveries/s per fan-out cluster → 200 s to finish → hybrid fan-out-on-read for big accounts.

## 7. Trade-offs & decision guide

| Need | Choose |
|---|---|
| One event, many independent reactions | **Pub/Sub topic + durable subscriptions** |
| Each task done by exactly one worker | **Queue** |
| Replay, many consumers, huge throughput | **Kafka-style log** |
| Ephemeral real-time broadcast, loss OK | Redis Pub/Sub, NATS core, MQTT QoS 0 |
| Serverless integrations, low ops | SNS/EventBridge/Pub/Sub push |
| Complex routing/content filters | RabbitMQ topic/headers exchange, EventBridge |
| Strict per-entity ordering at scale | Partitioned log, ordering keys, FIFO groups |

Push vs pull: push when subscriber is serverless/low-volume; pull when consumers are your own workers and rates vary. 

Costs of pub/sub: indirect control flow ("who reacts to this?"), eventual consistency, schema governance, duplicate handling, and the risk of **event storms/cascades** (event A triggers B triggers A). Use correlation IDs and loop detection; prefer orchestration for multi-step processes that need visibility (see [sagas](../12-distributed-systems-advanced/02-distributed-transactions-saga-2pc.md), [messaging patterns: choreography](../10-cloud-design-patterns/03-messaging-patterns.md)).

## 8. Common pitfalls & anti-patterns

- ❌ **Ephemeral pub/sub for critical events** (Redis `PUBLISH` for order events) — silent loss.
- ❌ **One shared queue for many subscribers** (they steal each other's messages) — need queue-per-subscriber.
- ❌ **Publisher knows subscribers** (calling them "through" the bus) — defeats decoupling.
- ❌ **Breaking schema changes** with no versioning; consumers crash on unknown fields (be tolerant readers).
- ❌ **No DLQ / retry policy per subscription** — one poison message blocks or loops.
- ❌ **Unbounded backlog for a dead subscriber** — cost and storage explosion; set retention & alerts.
- ❌ **Using events as RPC** (publish then wait for the reply on another topic) when a direct call is clearer.
- ❌ **Event cycles / storms** between services.
- ❌ **Dual write** (DB + publish) without outbox.
- ❌ **Assuming ordering across topics/subscribers.**
- ❌ **Topic per entity** (millions) — broker metadata blow-up; use keys instead.

## 9. Interview question bank

| # | Question | Level | Where it shows up | What a strong answer covers |
|---|---|---|---|---|
| 1 | What is pub/sub and why use it? | Beginner | Any event-driven design | Decoupling, fan-out, independent scaling, extensibility |
| 2 | Pub/sub vs message queue? | Beginner | Concept check | Every subscription gets copy vs competing consumers; combine via queue-per-subscriber |
| 3 | Push vs pull subscriptions? | Intermediate | Notification, webhooks | Latency vs rate control; back pressure; examples |
| 4 | What happens to messages if a subscriber is offline? | Intermediate | Reliability | Ephemeral vs durable subscriptions; retention; replay |
| 5 | How do you guarantee each subscriber gets every message? | Intermediate | Reliability | Durable per-subscriber queue/cursor, at-least-once, acks, DLQ |
| 6 | How to add a new consumer without touching the producer? | Beginner | Extensibility | New subscription; replay/bootstrap for history |
| 7 | How to ensure ordering in pub/sub? | Intermediate | Chat, state machines | Ordering key/partition; no cross-key order; retries |
| 8 | Design fan-out for a user with 50M followers | Advanced | News feed | Write vs read fan-out, hybrid, queues, rate-limited fan-out workers |
| 9 | How do you handle duplicates in subscribers? | Intermediate | Consumers | event_id dedupe/idempotency, [idempotent ops](04-idempotent-operations.md) |
| 10 | How do you handle a slow subscriber? | Intermediate | Back pressure | Own queue, flow control, scale out, DLQ, drop policy; isolate |
| 11 | Content-based vs topic-based filtering | Intermediate | Event routing | Attributes/filter policies vs topic explosion; broker support |
| 12 | Event notification vs event-carried state transfer? | Advanced | Microservices | Coupling, size, staleness, call-back load |
| 13 | How do you evolve event schemas safely? | Advanced | Governance | Registry, backward/forward compatibility, tolerant reader, versioning |
| 14 | Redis Pub/Sub vs Kafka vs SNS? | Intermediate | Tech selection | Durability, replay, scale, guarantee; table |
| 15 | How to publish an event atomically with a DB change? | Advanced | Microservices | Outbox + relay/CDC |
| 16 | Choreography vs orchestration with pub/sub | Advanced | Sagas | Coupling, visibility, failure handling, cycles |
| 17 | How do you scale WebSocket servers for live updates? | Advanced | Chat/live | Pub/sub between gateways, presence registry, sharding by channel |

## 10. Worked answers

### Q: Order placed → inventory, payment, email, analytics, fraud must react. Design the eventing.

**Model answer.**
- **Topic:** `orders.events` with event types (`OrderPlaced`, `OrderCancelled`, …), message attributes (`event_type`, `region`, `amount_band`) and an ordering key `order_id`.
- **Fan-out:** one **durable subscription (queue) per consumer** — inventory, payments, email, analytics, fraud — each with own retry policy, DLQ, autoscaling and (for fraud) a **filter** (`amount > 100`). On AWS: SNS FIFO/standard → SQS; on GCP: Pub/Sub subscriptions; or Kafka consumer groups.
- **Producer reliability:** Order service writes `orders` row + `outbox` row in one transaction; a relay (CDC/Debezium or poller) publishes at-least-once.
- **Consumer correctness:** idempotent handlers keyed by `event_id` (inbox table); ordering by `order_id` only; payments and inventory both react to `OrderPlaced`, then emit their own events (`PaymentSucceeded`, `StockReserved`) → an **orchestrator/saga** (or choreography) completes the order; compensations on failure.
- **Event shape:** event-carried state (items, totals, customer id) so consumers don't call back into Order service during incidents; `schema_version` and registry-enforced compatibility.
- **Ops:** per-subscription metrics (age of oldest message, DLQ depth), tracing (`trace_id` in attributes), runbook to redrive DLQs; retention 7 days to survive consumer outages.
- **Why not synchronous calls:** latency = sum, coupling, availability = product of all dependencies' availability.

**Follow-ups.** *"Email service is down 2 hours?"* — Its queue buffers (calculate size); others unaffected; DLQ only for poison, not outages; alert on age. *"New analytics team wants history?"* — Replay from Kafka/Pub/Sub seek, or backfill from DB snapshot then switch to stream. *"Prevent double inventory reservation?"* — Idempotent reserve keyed by `(order_id, sku)`.

### Q: Design live updates for a chat/live-score app with 1M concurrent WebSocket users across 100 gateway servers.

**Model answer.**
- Each user connects to one gateway (via L4/L7 LB with sticky connection). The system keeps `channel → set of gateways` interest (in memory per gateway plus pub/sub topics).
- A message to channel `C` is published to a pub/sub backbone (Redis Pub/Sub or NATS for ephemeral delivery; Kafka for durability/history). Each **gateway subscribes to channels that have local members**; on message it writes to local sockets.
- **Durability split:** persist the message first (DB/Kafka) for history/reconnect (clients send `last_seen_id` and catch up from the log), then use the ephemeral bus for low-latency fan-out. Loss on the ephemeral path is repaired by catch-up.
- **Scale:** shard channels across pub/sub nodes by `hash(channel)`; hot channels (a final match with 500k viewers) need hierarchical fan-out: publisher → few relay tiers → gateways; batch writes per socket; drop/skip intermediate score frames for slow clients (**latest-wins** back pressure).
- **Back pressure:** per-connection bounded send buffer; disconnect/skip slow clients.
- **Failure:** gateway crash → clients reconnect (jittered backoff) and resume from `last_seen_id`.

**Follow-ups.** *"Why not Kafka topic per user?"* — Too many topics; consumers are gateways, not users. *"Ordering?"* — per channel sequence number assigned at persist time; clients reorder/ignore stale.

### Q: How do you handle a celebrity post to 50M followers in a pub/sub-style feed system?

**Model answer.** Pure fan-out-on-write means 50M inbox writes (at 100k writes/s = ~8 min, with large storage and cost). Use **hybrid**: for normal users, fan-out on write via queues (workers insert into followers' timelines, partitioned by follower id); for celebrities (follower count > threshold, e.g. 1M) skip write fan-out and **merge their recent posts at read time** into each follower's cached timeline. Throttle fan-out workers, prioritise active followers first (last-active within 7 days), push notifications to a sampled/segmented subset. Use idempotent timeline inserts (`UNIQUE(user_id, post_id)`), and bounded queues with back pressure. Mention caching timelines in Redis and capping timeline length.

**Follow-ups.** *"How do you choose the threshold?"* — Cost model: write amplification vs read-time merge latency; adapt dynamically. *"What about unfollow/delete?"* — Tombstone events + lazy filtering at read time.

## 11. Interviewer's perspective

- **Probing:** whether you understand *delivery semantics per subscriber*, not just a diagram with a topic in the middle; and whether you can scale fan-out realistically.
- 🟢 **Green flags:** queue-per-subscriber; durable vs ephemeral distinction; DLQ per subscription; idempotency; outbox; event schema/versioning; hybrid fan-out; ordering key; back pressure for slow subscribers; replay/bootstrap for new consumers.
- 🔴 **Red flags:** "just use Redis pub/sub" for important events; one shared queue for all subscribers; assuming global order; no plan for slow/offline subscribers; producer calls consumers directly; ignores schema evolution.
- **Follow-up chain:** *Why pub/sub?* → *Subscriber offline?* → *Duplicates?* → *Ordering?* → *Slow subscriber?* → *New subscriber needs history?* → *50M subscribers?* → *Schema change?*

## 12. Cheat sheet

- **Queue = one consumer per message; Pub/Sub = every subscription gets a copy.**
- Production pattern: **topic → queue per subscriber** (SNS+SQS) or **Kafka consumer groups**.
- **Durable subscription** buffers; **ephemeral** (Redis Pub/Sub, MQTT QoS0) drops.
- **Push** = low latency, broker must respect capacity; **pull** = consumer-controlled back pressure.
- Durable delivery is **at-least-once** → **idempotent subscribers**, `event_id` in every event.
- **Ordering only per key/partition**; none across subscribers/topics.
- Publish atomically with state via **outbox**; new consumers need **replay or snapshot+stream**.
- Huge fan-out → **hybrid write/read fan-out**, hierarchical relays, drop-latest for slow clients.

## 13. Further reading

- [AWS — Fanout to Amazon SQS queues with SNS](https://docs.aws.amazon.com/sns/latest/dg/sns-sqs-as-subscriber.html) and [SNS message filtering](https://docs.aws.amazon.com/sns/latest/dg/sns-message-filtering.html)
- [Google Cloud Pub/Sub — Overview & subscription types](https://cloud.google.com/pubsub/docs/overview)
- [Azure — Publisher-Subscriber pattern](https://learn.microsoft.com/en-us/azure/architecture/patterns/publisher-subscriber)
- [Redis — Pub/Sub](https://redis.io/docs/latest/develop/interact/pubsub/) and [Streams](https://redis.io/docs/latest/develop/data-types/streams/)
- [RabbitMQ — Topic exchange tutorial](https://www.rabbitmq.com/tutorials/tutorial-five-python)
- Martin Fowler — [What do you mean by "Event-Driven"?](https://martinfowler.com/articles/201701-event-driven.html)
- Related: [Message Queues](01-message-queues.md) · [Kafka](05-kafka-and-event-streaming.md) · [Messaging patterns](../10-cloud-design-patterns/03-messaging-patterns.md) · [LLD: Pub/Sub system](../../LLD/06-lld-problems/17-pub-sub-system.md) · [Notification system](../13-case-studies/09-notification-system.md)
