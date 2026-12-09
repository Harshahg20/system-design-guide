# 05 — Databases

Almost every system-design answer is, at its core, a **data** decision: *what do we store, in what shape, how is it copied, how is it split, and what guarantees do readers and writers get?* This module takes you from "SQL or NoSQL?" through the four NoSQL families, scaling a database with **replication** (reads, HA), **sharding** (writes, size) and **federation/denormalization** (domain split, read-optimised copies), to the single-node internals that decide whether a query takes 1 ms or 10 s (**indexes, query plans, B-tree vs LSM**) and the correctness rules (**transactions & isolation**). Read it in order — each file builds on the previous one — and finish with the [caching module](../06-caching/README.md), which sits directly in front of everything you learn here.

## Learning path

| Order | File | Roadmap node(s) | Time | Why it matters |
|---|---|---|---|---|
| 1 | [SQL vs NoSQL](01-sql-vs-nosql.md) | SQL vs NoSQL; ACID vs BASE | ~20 min | The opening move of every case study — derive the store from requirements, not hype |
| 2 | [NoSQL types](02-nosql-types.md) | Key-Value, Document, Wide Column, Graph | ~25 min | Name the data model *and* the key design (partition/clustering keys, embed vs reference) |
| 3 | [Replication](03-replication.md) | Replication (master-slave / master-master) | ~25 min | HA + read scale; replication lag, read-your-writes, failover, split brain, quorums |
| 4 | [Sharding & partitioning](04-sharding-and-partitioning.md) | Sharding | ~30 min | Scale writes: shard-key selection (user_id vs geo vs time), consistent hashing, resharding, hot shards |
| 5 | [Federation & denormalization](05-federation-and-denormalization.md) | Federation; Denormalization | ~20 min | Split by domain and trade write cost for read speed — plus how to keep copies correct (outbox/CDC) |
| 6 | [SQL tuning & indexing](06-sql-tuning-and-indexing.md) | SQL Tuning | ~30 min | `EXPLAIN` reasoning, composite indexes, N+1, pagination, pooling, B-tree vs LSM |
| 7 | [Transactions & isolation](07-transactions-and-isolation.md) | ACID, isolation, MVCC, locking | ~35 min | Dirty/non-repeatable/phantom/lost-update/write-skew with concrete interleavings; double-booking fixes |

**Total:** ~3 hours of focused reading, plus the runnable code (ring hashing, LSM toy, read-your-writes router, MVCC/write-skew simulator, SQLite `EXPLAIN` demo).

### Prerequisites
- [CAP theorem](../02-cap-consistency-availability/01-cap-theorem.md) and [consistency patterns](../02-cap-consistency-availability/03-consistency-patterns.md) — the vocabulary behind replication and NoSQL trade-offs.
- [Back-of-envelope estimation](../01-foundations/05-back-of-envelope-estimation.md) — you will size shards and replicas with it.

## Interview hot-spots
- **"Which database and why?"** — access patterns, scale numbers, consistency needs; one system of record, derived stores via CDC.
- **"Choose a shard key"** — cardinality, even distribution, query alignment, immutability; why timestamp keys create a hot tail.
- **"Add a node — what moves?"** — `hash mod N` vs consistent hashing with virtual nodes vs fixed logical shards.
- **"User posted, refreshed, and it's gone"** — async replication lag; read-your-writes via leader reads or LSN-aware routing.
- **"Primary died — walk through failover"** — detect, elect highest-LSN replica, promote, redirect, **fence**; RPO/RTO.
- **"The query is slow"** — measure → `EXPLAIN` → composite index (equality first, range last) → covering index → keyset pagination → N+1.
- **"Two users book the last seat"** — atomic conditional `UPDATE`, unique constraint, `FOR UPDATE`, hold-with-TTL; write skew and why SI isn't serializable.
- **"Celebrity / hot key"** — cache, replicate, salt/shard the counter, aggregate in memory.
- **"Transfer across shards"** — co-locate, saga with idempotency, 2PC trade-offs.

## Practice problems (case studies that exercise this module)
- [URL shortener](../13-case-studies/01-url-shortener.md) — KV vs SQL, key generation, shard by short code
- [Distributed key-value store](../13-case-studies/04-distributed-key-value-store.md) — consistent hashing, quorums, replication
- [Chat system](../13-case-studies/11-chat-system-whatsapp.md) — wide-column message storage, partition bucketing
- [News feed](../13-case-studies/10-news-feed-twitter.md) — denormalised timelines, fan-out
- [Ticket booking](../13-case-studies/19-ticket-booking-bookmyshow.md) — isolation, holds, double-booking
- [Payment system](../13-case-studies/20-payment-system.md) and [digital wallet](../13-case-studies/21-digital-wallet-upi.md) — ACID, ledger, sagas
- [E-commerce](../13-case-studies/22-ecommerce-amazon.md) — federation, inventory consistency, polyglot persistence
- [Proximity service](../13-case-studies/15-proximity-service-yelp.md) — geo indexing and sharding

## Related modules
- Next module: [06 — Caching](../06-caching/README.md)
- Distributed-systems depth: [consensus](../12-distributed-systems-advanced/01-consensus-paxos-raft.md), [distributed transactions](../12-distributed-systems-advanced/02-distributed-transactions-saga-2pc.md), [gossip, quorum, CRDT & CDC](../12-distributed-systems-advanced/06-gossip-quorum-crdt-and-cdc.md)
- Performance traps around the DB: [data & I/O antipatterns](../08-performance-antipatterns/01-data-and-io-antipatterns.md)
- Cloud patterns: [data management patterns](../10-cloud-design-patterns/02-data-management-patterns.md) (CQRS, event sourcing, materialized view, sharding)
