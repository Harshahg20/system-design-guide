# Advanced Distributed Systems (Deep-Dive Follow-Ups)

This module collects the **"go deeper" topics** interviewers reach for once you have drawn the basic architecture: *How do replicas agree on a leader? How do you update two services atomically? Whose clock do you trust? How do you count a billion uniques in 12 KB? Is your lock really safe? How do replicas converge after a partition?* Each file is self-contained, builds from first principles, contains **runnable Python** (verified on Python 3.10+; stdlib only), and ends with a question bank, worked answers and the interviewer's lens.

These topics are the "dive deeper" targets behind several roadmap.sh nodes: **Leader Election**, **Replication**, **Consistency**, **Idempotent Operations**, **Compensating Transaction**, and **Event Sourcing / CQRS**. Read the earlier modules ([CAP & consistency](../02-cap-consistency-availability/README.md), [Databases](../05-databases/README.md), [Asynchronism](../07-asynchronism/README.md)) first if terms like *quorum*, *replication lag* or *idempotency key* are new.

## Learning path

| Order | File | Roadmap node(s) | Time | Why it matters |
|---|---|---|---|---|
| 1 | [01-consensus-paxos-raft.md](01-consensus-paxos-raft.md) | Leader Election, Replication, Consistency | ~35 min | Foundation for every "what if the primary dies / two leaders" question; Raft (with a runnable election + log-replication simulator), Paxos intuition, ZooKeeper/etcd, split-brain, fencing |
| 2 | [02-distributed-transactions-saga-2pc.md](02-distributed-transactions-saga-2pc.md) | Compensating Transaction, Idempotent Operations, Event Sourcing/CQRS | ~35 min | Checkout/payment/booking follow-ups: 2PC/3PC, Saga (orchestration vs choreography), TCC, transactional outbox — runnable saga orchestrator and outbox |
| 3 | [03-time-clocks-and-ordering.md](03-time-clocks-and-ordering.md) | Consistency, Replication | ~30 min | Why timestamps lie; Lamport, vector clocks (runnable), HLC, TrueTime/Spanner; LWW pitfalls |
| 4 | [04-probabilistic-data-structures.md](04-probabilistic-data-structures.md) | Caching, Key-Value / Wide-Column internals | ~35 min | Bloom filter (runnable FP math), counting Bloom, HyperLogLog, Count-Min Sketch, skip list, Merkle tree, trie — and where each lives in Cassandra, Redis, Bigtable, Dynamo |
| 5 | [05-distributed-locking-and-id-generation.md](05-distributed-locking-and-id-generation.md) | Leader Election, Idempotent Operations | ~35 min | Redis locks, the Redlock debate (Kleppmann vs antirez), fencing tokens, ZooKeeper/etcd locks; UUID v4/v7, ULID, Snowflake (runnable), ticket servers, base62 |
| 6 | [06-gossip-quorum-crdt-and-cdc.md](06-gossip-quorum-crdt-and-cdc.md) | Replication, Consistency, Event Sourcing/CQRS | ~40 min | Gossip/SWIM, `R+W>N`, sloppy quorum, hinted handoff, read repair, anti-entropy, CRDTs (G/PN-counter, LWW, OR-set runnable), CDC with Debezium and the outbox |

**Suggested order:** 1 → 2 → 3 for the "coordination" story; 4 stands alone (read it before the crawler/Top-K/autocomplete case studies); 5 → 6 for the "Dynamo-style" story.

## Interview hot-spots

- **"What happens when the leader dies / the network partitions?"** → terms, majority quorum, minority can't commit, fencing ([01](01-consensus-paxos-raft.md)).
- **"Payment succeeded but inventory failed."** → saga + compensation + idempotency keys; avoid 2PC across services ([02](02-distributed-transactions-saga-2pc.md)).
- **"How do you update the DB and publish an event atomically?"** → transactional outbox + CDC ([02](02-distributed-transactions-saga-2pc.md), [06](06-gossip-quorum-crdt-and-cdc.md)).
- **"Can't we just order by timestamp?"** → clock skew, Lamport/vector/HLC, LWW data loss ([03](03-time-clocks-and-ordering.md)).
- **"Check membership / count uniques / find top-K cheaply."** → Bloom, HLL, Count-Min with numbers ([04](04-probabilistic-data-structures.md)).
- **"Is SETNX a safe distributed lock?"** → TTL pauses, fencing tokens, Redlock debate ([05](05-distributed-locking-and-id-generation.md)).
- **"Design a unique ID generator."** → Snowflake bit math, clock rollback, worker IDs ([05](05-distributed-locking-and-id-generation.md)).
- **"How do replicas converge? What are R, W, N?"** → quorums, hinted handoff, read repair, Merkle anti-entropy, CRDTs ([06](06-gossip-quorum-crdt-and-cdc.md)).

## Practice problems

- [Design a distributed key-value store](../13-case-studies/04-distributed-key-value-store.md) — quorums, gossip, vector clocks, anti-entropy (files 3, 4, 6)
- [Design a distributed lock service](../13-case-studies/25-distributed-lock-service.md) — Raft, leases, fencing (files 1, 5)
- [Design a unique ID generator](../13-case-studies/06-unique-id-generator.md) — Snowflake, UUIDv7 (files 3, 5)
- [Design a payment system](../13-case-studies/20-payment-system.md) and [digital wallet / UPI](../13-case-studies/21-digital-wallet-upi.md) — saga, idempotency, outbox (file 2)
- [Design ticket booking](../13-case-studies/19-ticket-booking-bookmyshow.md) — seat holds, TCC, locks (files 2, 5)
- [Design a web crawler](../13-case-studies/07-web-crawler.md), [Top-K trending](../13-case-studies/30-top-k-trending.md), [Autocomplete](../13-case-studies/08-autocomplete-typeahead.md) — Bloom filters, Count-Min, tries (file 4)
- [Design collaborative editing](../13-case-studies/18-google-docs-collaborative-editing.md) — OT vs CRDT (files 3, 6)
- [Design a distributed message queue](../13-case-studies/23-distributed-message-queue-kafka.md) — controller election, replication (file 1)

## Related modules

[Replication](../05-databases/03-replication.md) · [Transactions & isolation](../05-databases/07-transactions-and-isolation.md) · [Idempotent operations](../07-asynchronism/04-idempotent-operations.md) · [Kafka](../07-asynchronism/05-kafka-and-event-streaming.md) · [Resiliency patterns](../11-reliability-resiliency-security/02-resiliency-patterns.md) · [Data management patterns (CQRS, event sourcing)](../10-cloud-design-patterns/02-data-management-patterns.md) · [Consistency patterns](../02-cap-consistency-availability/03-consistency-patterns.md)
