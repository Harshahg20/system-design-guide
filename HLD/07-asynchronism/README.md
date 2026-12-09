# 07 — Asynchronism

Asynchronism is about **not making the user (or the caller) wait** for work that is slow, bursty, or unreliable. Instead of "do everything now", systems **accept the request, record the intent, and process it later** via queues, background workers and event streams. This module teaches the building blocks — **message queues, task queues & background jobs, back pressure, idempotency, Kafka-style logs, and publish/subscribe** — together with the failure semantics (duplicates, ordering, poison messages, overload) that interviewers use to separate memorised diagrams from real understanding.

The unifying idea: **async decouples producers from consumers in time, rate and failure**, but you pay with *eventual consistency, duplicates, reordering and operational complexity*. Every file shows how to pay that price deliberately.

## Learning path

| Order | File | Roadmap node(s) | Time | Why it matters |
|---|---|---|---|---|
| 1 | [Message Queues](01-message-queues.md) | Message Queues | ~25 min | Core primitive: acks, visibility timeout, DLQ, poison messages, ordering, **at-most / at-least / exactly-once** |
| 2 | [Task Queues & Background Jobs](02-task-queues-and-background-jobs.md) | Task Queues; Background Jobs (schedule-driven, event-driven, returning results) | ~25 min | How slow work leaves the request path; 202 + job resource; cron in a fleet; retries with backoff + jitter |
| 3 | [Back Pressure](03-back-pressure.md) | Back Pressure | ~22 min | What happens when producers outrun consumers: bounded queues, load shedding, 429/503, adaptive concurrency |
| 4 | [Idempotent Operations](04-idempotent-operations.md) | Idempotent Operations | ~25 min | Why "exactly-once" is really *at-least-once + idempotency*; idempotency keys with runnable SQL/Python |
| 5 | [Kafka & Event Streaming](05-kafka-and-event-streaming.md) | Message Queues (log-based), Pub/Sub | ~30 min | Partitions, ISR, acks, consumer groups, rebalancing, compaction, offsets, lag |
| 6 | [Publish / Subscribe](06-publish-subscribe.md) | Publish/Subscribe | ~24 min | Fan-out to many independent consumers, push vs pull, durable subscriptions, large-scale fan-out |

Suggested reading order is as listed; if short on time read **1 → 4 → 5** (delivery semantics → idempotency → Kafka) and skim the interview tables of the rest.

## How the pieces fit together

```mermaid
flowchart LR
    C["Client request"] --> API["API (accept + enqueue, 202)"]
    API -->|"outbox"| BUS["Broker: queue / topic / log"]
    BUS -->|"competing consumers"| W["Workers (idempotent, retry + DLQ)"]
    BUS -->|"fan-out"| S1["Subscriber A"]
    BUS -->|"fan-out"| S2["Subscriber B"]
    W -->|"slow? bounded queue, 429"| API
    W --> DB[("DB")]
```

## Interview hot-spots

- **Delivery semantics:** at-most-once vs at-least-once vs exactly-once; *why exactly-once = at-least-once + idempotent consumer*.
- **What if the consumer crashes after processing but before ack?** → redelivery → duplicates → dedupe by idempotency key in the **same transaction**.
- **Ordering:** only per partition / message group; choose a **partition key**; retries break order; hot partitions.
- **DLQ and poison messages:** max receives, alert on DLQ depth, redrive tooling.
- **Back pressure:** bounded queues, shed early and by priority, client-side backoff + jitter, retry budgets, scale on *queue age*.
- **Dual write problem:** DB update + publish → **transactional outbox** / CDC.
- **Kafka:** partitions & keys, `acks=all` + `min.insync.replicas=2` + RF=3, ISR, consumer groups, rebalance, lag, compaction, "why is Kafka fast".
- **Queue vs pub/sub vs log**, push vs pull, and when each is the right tool.
- **Cron in a multi-instance deployment** and **long-running jobs** (heartbeats, checkpoints).

## Practice problems

- [Notification system](../13-case-studies/09-notification-system.md) — fan-out, retries, priorities, dedupe
- [Distributed message queue (Kafka-like)](../13-case-studies/23-distributed-message-queue-kafka.md) — design the broker itself
- [Distributed job scheduler](../13-case-studies/24-distributed-job-scheduler.md) — schedule-driven jobs at scale
- [Payment system](../13-case-studies/20-payment-system.md) — idempotency keys, exactly-once effect
- [Ad click aggregation](../13-case-studies/36-ad-click-aggregation.md) — streaming, late events, exactly-once counts
- [Rate limiter](../13-case-studies/03-rate-limiter.md) and [News feed](../13-case-studies/10-news-feed-twitter.md) — overload and fan-out
- LLD: [Pub/Sub system](../../LLD/06-lld-problems/17-pub-sub-system.md) · [Job scheduler](../../LLD/06-lld-problems/36-job-scheduler.md) · [Concurrency patterns (producer-consumer)](../../LLD/05-concurrency/02-concurrency-patterns.md)

## Related modules

- Previous: [06 Caching](../06-caching/README.md) · Next: [08 Performance Anti-patterns](../08-performance-antipatterns/README.md)
- Patterns built on these ideas: [Messaging patterns](../10-cloud-design-patterns/03-messaging-patterns.md), [Resiliency patterns](../11-reliability-resiliency-security/02-resiliency-patterns.md), [Saga & distributed transactions](../12-distributed-systems-advanced/02-distributed-transactions-saga-2pc.md)
