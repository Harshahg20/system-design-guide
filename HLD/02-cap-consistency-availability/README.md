# HLD Module 02 — CAP, Consistency & Availability

Every distributed system must answer two awkward questions: *"What do users see when data is replicated and something fails?"* and *"How much downtime can we afford, and what does it cost?"* This module gives you the theory (CAP, PACELC), the vocabulary (weak/eventual/strong, linearizable, causal, quorum), the practical patterns (fail-over, replication, split-brain defences) and the maths (nines, series/parallel availability, SLO/SLA, RTO/RPO) to answer them with confidence — and to make **per-feature** trade-offs instead of hand-waving "we'll use eventual consistency".

## Learning path

| Order | File | Roadmap node(s) | Time | Why it matters |
|---|---|---|---|---|
| 1 | [01 – CAP Theorem](01-cap-theorem.md) | CAP Theorem (+ PACELC) | ~30 min | Precise definitions, CP vs AP, PACELC, runnable partition simulation — the most name-dropped (and mis-explained) theorem |
| 2 | [02 – Availability vs Consistency](02-availability-vs-consistency.md) | Availability vs Consistency | ~25 min | The practical face of CAP: per-feature decisions, degraded modes, reservations, read-your-writes, idempotent retries |
| 3 | [03 – Consistency Patterns](03-consistency-patterns.md) | Weak, Eventual, Strong consistency | ~35 min | Full consistency ladder, linearizable vs serializable, quorums (`R+W>N`), convergence and conflict resolution (with runnable quorum demo) |
| 4 | [04 – Availability Patterns](04-availability-patterns.md) | Availability Patterns, Fail-Over, Replication | ~30 min | Active-passive vs active-active, hot/warm/cold standby, split-brain & fencing, DR strategies (with failover simulation) |
| 5 | [05 – Availability in Numbers](05-availability-in-numbers.md) | Availability in Numbers | ~35 min | Nines table, serial/parallel/k-of-n maths, MTBF/MTTR, SLI/SLO/SLA, error budgets, burn-rate alerts, RTO/RPO |

**Suggested order:** 1 → 2 → 3 → 4 → 5 (theory → decision-making → models → mechanisms → numbers).

## Interview hot-spots
- "**Explain CAP — and why 'CA' isn't a real choice for a distributed database.**" Then "**What is PACELC?**"
- "**Banking ledger vs social feed — which consistency and why?**" (always answer per feature, state what users see).
- "**What does `R + W > N` guarantee — and what doesn't it?**" (sloppy quorums, LWW, concurrent writes).
- "**Linearizability vs serializability**", "**read-your-writes**", "**monotonic reads**", "**causal consistency**".
- "**Two users book the last seat at the same time**" / "**the primary DB dies mid-checkout**".
- "**Active-active vs active-passive**", "**what is split-brain**", "**how do you test failover**".
- "**10 microservices at 99.9% — what's the end-to-end availability?**" and "**how do you design for 99.99%?**"
- "**SLI vs SLO vs SLA, error budgets, RTO vs RPO.**"

## Prerequisites & what comes next
- Prerequisite: [HLD 01 – Foundations](../01-foundations/README.md) (especially latency/throughput and estimation).
- Applied next in: [Databases – replication](../05-databases/03-replication.md) and [sharding](../05-databases/04-sharding-and-partitioning.md); [High-availability patterns](../11-reliability-resiliency-security/01-high-availability-patterns.md); [Consensus (Raft/Paxos)](../12-distributed-systems-advanced/01-consensus-paxos-raft.md); [Time, clocks & ordering](../12-distributed-systems-advanced/03-time-clocks-and-ordering.md); [Gossip, quorum, CRDT & CDC](../12-distributed-systems-advanced/06-gossip-quorum-crdt-and-cdc.md).
- Next module in sequence: [03 – Networking, DNS & CDN](../03-networking-dns-cdn/README.md).

## Practice problems
Apply these ideas where they bite hardest:
- [Distributed Key-Value Store](../13-case-studies/04-distributed-key-value-store.md) — quorums, hinted handoff, conflict resolution.
- [Distributed Cache](../13-case-studies/05-distributed-cache.md) — replication, failover, consistency vs hit-rate.
- [Payment System](../13-case-studies/20-payment-system.md) — CP ledger, idempotency, reconciliation.
- [Ticket Booking (BookMyShow)](../13-case-studies/19-ticket-booking-bookmyshow.md) — last-seat race, holds with TTL.
- [Distributed Lock Service](../13-case-studies/25-distributed-lock-service.md) — consensus, fencing tokens, split-brain.
- [Chat System (WhatsApp)](../13-case-studies/11-chat-system-whatsapp.md) — causal/per-conversation ordering, delivery guarantees.
- [Load Balancer](../13-case-studies/31-load-balancer.md) — making the LB itself highly available.
- [Metrics, Logging & Monitoring](../13-case-studies/26-metrics-logging-monitoring-system.md) — SLOs and burn-rate alerting.

## Related interview-prep material
- [Interview framework](../../interview-prep/01-interview-framework.md) · [Trade-offs cheatsheet](../../interview-prep/06-tradeoffs-cheatsheet.md) · [Numbers & formulas cheatsheet](../../interview-prep/05-numbers-and-formulas-cheatsheet.md) · [Rapid-fire: async, distributed & reliability](../../interview-prep/rapid-fire-qa/03-async-distributed-and-reliability.md)
