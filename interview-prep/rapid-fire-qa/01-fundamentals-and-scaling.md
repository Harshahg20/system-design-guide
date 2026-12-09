# Rapid-Fire Q&A 01 — Fundamentals & Scaling

> **Roadmap nodes:** Performance vs Scalability · Latency vs Throughput · CAP Theorem · Consistency Patterns · Availability Patterns · Availability in Numbers · DNS · CDN · Load Balancers (L4/L7) · Horizontal Scaling · Microservices · Service Discovery
> **How to use:** read the question, answer out loud in ≤30 s, then reveal the model answer. Legend: 🟢 basic · 🟡 intermediate · 🔴 advanced.
> Back to [index](./README.md).

---

## 1. Performance vs Scalability

**Q1. 🟢 What is the difference between performance and scalability?**
Performance = how fast the system serves a *single* request under light load. Scalability = whether performance and capacity are maintained as load (or data) grows by adding resources.
A system can be fast but not scalable (one beefy box at 5 ms/req that dies at 2k QPS) or scalable but slow per request.
Deep-dive: [../../HLD/01-foundations/03-performance-vs-scalability.md](../../HLD/01-foundations/03-performance-vs-scalability.md)

**Q2. 🟢 Quick rule to tell a performance problem from a scalability problem?**
If the system is slow for a **single user**, it's a performance problem. If it is fast for one user but slow under **heavy load**, it's a scalability problem.
Follow-up: *Which one does adding servers fix?* Usually only the second.

**Q3. 🟢 Vertical vs horizontal scaling — define and compare.**
Vertical = bigger machine (more CPU/RAM); simple, no code change, but hard ceiling, cost grows super-linearly, single point of failure.
Horizontal = more machines; near-linear capacity and fault tolerance, but needs statelessness, load balancing, data partitioning, and handles distributed-systems complexity.
Deep-dive: [../../HLD/04-load-balancing-and-app-layer/03-horizontal-scaling.md](../../HLD/04-load-balancing-and-app-layer/03-horizontal-scaling.md)

**Q4. 🟡 When is vertical scaling the right answer?**
Early stage, a relational primary that is hard to shard, licensing per-node, or when the working set fits in a big box's RAM (e.g. 1–2 TB). It buys time cheaply. Plan the horizontal path (read replicas → sharding) before you hit the ceiling.

**Q5. 🟡 What are the three axes of the scale cube?**
X = clone the whole app behind a load balancer; Y = split by function (microservices); Z = split by data (sharding by user/tenant key). Mature systems use all three.
Deep-dive: [../../HLD/01-foundations/03-performance-vs-scalability.md](../../HLD/01-foundations/03-performance-vs-scalability.md)

**Q6. 🟡 Why do stateless services scale more easily?**
Any instance can serve any request, so the LB can route freely, instances can be killed/added at will (autoscaling), and failure of one loses nothing. State is pushed to a shared tier (DB, Redis, object store).

**Q7. 🟡 Your service handles 1k QPS fine but p99 explodes at 1.2k QPS. What's happening?**
Likely a queueing effect: utilisation near 100% on some resource (CPU, DB connections, thread pool) makes wait time grow non-linearly (M/M/1: wait ∝ ρ/(1−ρ)). Find the saturated resource, add headroom (target ≤60–70% utilisation), add back-pressure/load shedding.
Deep-dive: [../../HLD/01-foundations/04-latency-vs-throughput.md](../../HLD/01-foundations/04-latency-vs-throughput.md)

**Q8. 🔴 Name three things that stop linear scaling (Amdahl/USL).**
(1) Serial fractions (Amdahl): if 5% of work is serial, max speedup = 20×. (2) Contention on shared resources (locks, single DB primary, hot partitions). (3) Coherency/coordination cost (cross-node chatter, consensus) — USL says throughput can even *decrease* past a point.

**Q9. 🟡 What is a "single point of failure" and how do you find them?**
Any component whose failure takes down the system: one LB, one DB primary, one DNS provider, one AZ, a shared config service. Walk the request path box-by-box asking "what if this dies?"; remove with redundancy and failover.

**Q10. 🟢 Scalability vs elasticity?**
Scalability = ability to handle growth; elasticity = ability to scale out *and back in* automatically with demand (cloud autoscaling) to save cost.

## 2. Latency vs Throughput

**Q11. 🟢 Define latency and throughput.**
Latency = time for one operation (ms). Throughput = operations per unit time (req/s, MB/s). Aim for max throughput with acceptable latency.
Deep-dive: [../../HLD/01-foundations/04-latency-vs-throughput.md](../../HLD/01-foundations/04-latency-vs-throughput.md)

**Q12. 🟡 Are latency and throughput inversely related?**
Not strictly. Batching/pipelining raises throughput while *increasing* per-item latency (Kafka linger.ms, DB group commit). Conversely, pushing a system to its throughput limit inflates latency via queueing. They're coupled through concurrency (Little's law).

**Q13. 🟡 State Little's Law and use it.**
L = λ × W (items in system = arrival rate × time in system). If a service gets 2,000 req/s and each takes 50 ms, average concurrency = 100. So you need ≥100 worker slots (plus headroom) or requests queue.

**Q14. 🟢 Why do we look at p95/p99 instead of the average?**
Averages hide the tail. One slow request in 100 is "rare" per request but with fan-out (a page making 50 backend calls) most users hit a slow one: P(all fast) = 0.99⁵⁰ ≈ 60%. Track p50/p95/p99/p99.9.

**Q15. 🔴 What is tail-latency amplification and how do you mitigate it?**
Fan-out requests wait for the slowest sub-call. Mitigate: hedged requests (send a duplicate after p95 delay), request timeouts + partial results, reducing fan-out, replicas for load-balanced reads, avoiding GC/compaction pauses, isolating noisy neighbours.

**Q16. 🟢 Bandwidth vs throughput vs latency?**
Bandwidth = theoretical max capacity of a link; throughput = what you actually achieve; latency = delay per message. A fat pipe can still be slow if RTT is high (TCP window limits).

**Q17. 🟡 Name latency numbers every engineer should know.**
L1 ~1 ns, RAM ~100 ns, SSD random read ~100 µs, same-DC round trip ~0.5 ms, disk seek ~10 ms, cross-continent RTT ~100–150 ms. Memory is ~1000× faster than SSD, SSD ~100× faster than HDD seeks.
Deep-dive: [../../HLD/01-foundations/05-back-of-envelope-estimation.md](../../HLD/01-foundations/05-back-of-envelope-estimation.md)

**Q18. 🟡 How would you reduce latency for users on another continent?**
CDN for static/cacheable content, GeoDNS/anycast to nearest region, multi-region read replicas, edge compute, connection reuse (HTTP/2/3, TLS 1.3 / 0-RTT), compress payloads, async for non-critical work.

**Q19. 🟡 Your API p50 is 40 ms but p99 is 2 s. Where do you look first?**
Tail causes: GC pauses, cold caches/cache misses falling to DB, lock contention, slow queries on specific tenants, noisy neighbours, retries/timeouts, one slow replica or AZ. Slice p99 by endpoint, host, tenant and downstream; check traces.

**Q20. 🟢 What is throughput measured in for a DB vs a network?**
DB: TPS/QPS (and IOPS for storage). Network: Mbps/Gbps. Queue: messages/s.

## 3. Back-of-envelope estimation

**Q21. 🟢 Estimate QPS for 100 M DAU, each making 10 requests a day.**
1 B requests/day ÷ 86,400 ≈ 11.6k QPS average; peak ≈ 2–3× → ~30k QPS. Quick trick: 1 M req/day ≈ 12 QPS.
Deep-dive: [../../HLD/01-foundations/05-back-of-envelope-estimation.md](../../HLD/01-foundations/05-back-of-envelope-estimation.md)

**Q22. 🟢 Estimate storage: 500 M new tweets/day, 300 bytes each, 5 years.**
500 M × 300 B = 150 GB/day ≈ 55 TB/yr ≈ 275 TB over 5 years (before replication ×3 ≈ 825 TB, and before media).

**Q23. 🟡 How do you size a cache for a read-heavy system?**
Apply the 80/20 rule: cache the hot ~20% of daily data. If daily reads touch 1 TB of distinct objects, ~200 GB across a Redis cluster (add ~30% overhead for metadata/fragmentation). Validate by expected hit-rate vs cost.

**Q24. 🟡 How many servers for 30k peak QPS if one box handles 1k QPS?**
30 at 100% utilisation; target 60–70% utilisation → ~45; add N+1/N+2 and AZ redundancy (survive losing a whole AZ of 3 → ×1.5) → ~60–70.

**Q25. 🟢 Memorise: powers of two.**
2¹⁰ ≈ 1 K, 2²⁰ ≈ 1 M, 2³⁰ ≈ 1 B, 2⁴⁰ ≈ 1 T. 1 char = 1 byte (ASCII), UUID = 16 B, int64 = 8 B.

**Q26. 🟡 Estimate bandwidth for a video platform: 1 M concurrent viewers at 3 Mbps.**
3 Tbps egress — impossible from origin; requires CDN/edge caches and ISP-embedded appliances (e.g. Netflix Open Connect).

## 4. CAP theorem & PACELC

**Q27. 🟢 State the CAP theorem.**
During a **network partition** a distributed data store must choose between **Consistency** (every read sees the latest write / linearizable) and **Availability** (every non-failing node responds). You can't have both while partitioned.
Deep-dive: [../../HLD/02-cap-consistency-availability/01-cap-theorem.md](../../HLD/02-cap-consistency-availability/01-cap-theorem.md)

**Q28. 🟢 Why is "pick 2 of 3" misleading?**
Partitions are not optional in a distributed system — they *will* happen — so P is a given. The real choice is C vs A *when a partition happens*. In normal operation you can have both.

**Q29. 🟡 Give examples of CP and AP systems.**
CP-leaning: etcd/ZooKeeper, HBase, MongoDB (default majority writes), Spanner. AP-leaning: Cassandra/Dynamo (tunable), Riak, DNS, CouchDB. Many are tunable per request (quorum levels).

**Q30. 🟡 What does the "C" in CAP mean vs the "C" in ACID?**
CAP C = linearizability (single up-to-date copy illusion across replicas). ACID C = application invariants hold after a transaction (e.g. balance ≥ 0). Different concepts.

**Q31. 🟡 What is PACELC?**
If **P**artition: choose **A** or **C**; **E**lse (normal operation): choose **L**atency or **C**onsistency. It captures the day-to-day trade-off: synchronous replication = consistent but slower. Dynamo: PA/EL; Spanner: PC/EC; MongoDB: PA/EC-ish.
Deep-dive: [../../HLD/02-cap-consistency-availability/01-cap-theorem.md](../../HLD/02-cap-consistency-availability/01-cap-theorem.md)

**Q32. 🟡 A bank balance vs a social "like" count — which side of CAP?**
Balance: CP — reject/serialise rather than show or allow a wrong value. Likes: AP — eventual consistency is fine; availability and latency matter more.

**Q33. 🔴 During a partition, what does a CP system do with the minority side?**
It refuses writes (and usually linearizable reads) on the minority partition, since it can't reach a quorum; clients get errors/timeouts. The majority side continues. After healing, minority nodes catch up from the leader's log.

**Q34. 🔴 Can a system be "CA"?**
Only if it's not distributed (single node) or assumes partitions never happen. A single-node RDBMS is "CA" trivially. In practice a partition within a cluster forces a choice.

**Q35. 🟡 Availability vs consistency — how do you decide in an interview?**
Ask: "What is the cost of a stale read vs an unavailable system?" Money/inventory/booking → consistency on the critical write path; feeds, counters, recommendations → availability. Often split: strong for the write path, eventual for derived/read views.
Deep-dive: [../../HLD/02-cap-consistency-availability/02-availability-vs-consistency.md](../../HLD/02-cap-consistency-availability/02-availability-vs-consistency.md)

## 5. Consistency patterns

**Q36. 🟢 Weak vs eventual vs strong consistency?**
Weak: after a write, reads may or may not see it (best effort; e.g. VoIP, video chat, in-memory caches). Eventual: if no new writes, all replicas converge (typically ms; DNS, email). Strong: after a write completes, every read sees it (RDBMS, Spanner).
Deep-dive: [../../HLD/02-cap-consistency-availability/03-consistency-patterns.md](../../HLD/02-cap-consistency-availability/03-consistency-patterns.md)

**Q37. 🟡 What is linearizability?**
Operations appear to take effect atomically at a single point between invocation and response, and real-time order is respected. Strongest single-object model; costs coordination (latency).

**Q38. 🟡 Linearizable vs serializable?**
Linearizable: single-object, real-time recency guarantee. Serializable: multi-object transaction isolation (equivalent to *some* serial order, not necessarily real-time). "Strict serializability" = both.

**Q39. 🟡 What is read-your-writes consistency and how do you implement it with async replicas?**
A user always sees their own writes. Implement by routing a user's reads to the primary for N seconds after their write, or tracking a write timestamp/LSN and only reading from replicas that have caught up, or sticky routing.

**Q40. 🟡 What are monotonic reads and causal consistency?**
Monotonic reads: you never see data go "back in time" across successive reads (pin a user to one replica). Causal: if A causally precedes B, everyone sees A before B (comments appearing before the post they reply to is prevented). Causal is the strongest model available without sacrificing availability.

**Q41. 🟡 Explain quorum reads/writes with N, R, W.**
With N replicas, write to W and read from R. If **R + W > N** the read and write sets overlap, so a read sees the latest acknowledged write (assuming no sloppy quorum). N=3, W=2, R=2 is the classic setting; W=1,R=1 is fast but eventual.
Deep-dive: [../../HLD/12-distributed-systems-advanced/06-gossip-quorum-crdt-and-cdc.md](../../HLD/12-distributed-systems-advanced/06-gossip-quorum-crdt-and-cdc.md)

**Q42. 🔴 Does R + W > N guarantee linearizability?**
No. Sloppy quorums/hinted handoff, concurrent writes with clock-based last-write-wins, failed partial writes that are later read, and read-repair timing can all produce stale or non-linearizable results. You additionally need e.g. read-repair-before-return or consensus.

**Q43. 🟡 How are write conflicts resolved in eventually consistent stores?**
Last-write-wins (simple, loses data, clock-dependent), vector clocks + app merge (Dynamo shopping cart), CRDTs (automatic convergent merge), or avoiding conflicts via single-writer-per-key.

**Q44. 🟡 A user posts then refreshes and doesn't see their post. Diagnose.**
Read hit a lagging replica or a stale cache. Fix with read-your-writes (route to primary/caught-up replica after write, or write-through/invalidate cache on write), not by making everything strongly consistent.

**Q45. 🟢 Real-world example of eventual consistency?**
DNS propagation, Amazon S3 listing (historically), social-media follower counts, Cassandra with low consistency level.

## 6. Availability patterns & numbers

**Q46. 🟢 What do the "nines" mean?**
99.9% = ~8.76 h downtime/yr (~43 min/month); 99.99% = ~52.6 min/yr; 99.999% = ~5.26 min/yr.
Deep-dive: [../../HLD/02-cap-consistency-availability/05-availability-in-numbers.md](../../HLD/02-cap-consistency-availability/05-availability-in-numbers.md)

**Q47. 🟡 Availability of services in sequence vs in parallel?**
Sequence: multiply — A×B (two 99.9% services in series = 99.8%). Parallel (redundant): 1 − (1−A)(1−B) — two 99.9% in parallel = 99.9999%. This is why redundancy beats gold-plating one box, and why long dependency chains hurt.

**Q48. 🟡 Your checkout calls 5 services each at 99.9%. What's the max availability?**
0.999⁵ ≈ 99.5% (~1.8 days/yr). Mitigate with graceful degradation, async calls, caching fallbacks, and reducing hard dependencies.

**Q49. 🟢 Active-passive vs active-active failover?**
Active-passive: standby (hot/warm/cold) takes over on failure via heartbeat; simpler, wasted capacity, failover gap. Active-active: both serve traffic; better utilisation and faster recovery but needs data sync/conflict handling and capacity to absorb a lost node.
Deep-dive: [../../HLD/02-cap-consistency-availability/04-availability-patterns.md](../../HLD/02-cap-consistency-availability/04-availability-patterns.md)

**Q50. 🟡 Disadvantages of failover?**
Added hardware/complexity, potential data loss if replication is async (RPO > 0), split-brain risk if the standby wrongly promotes while primary is alive (mitigate with fencing/STONITH, quorum).

**Q51. 🟡 Define SLI, SLO, SLA, error budget.**
SLI = measured indicator (e.g. % successful requests). SLO = internal target (99.9% over 30 days). SLA = contractual promise with penalties (looser than SLO). Error budget = 1 − SLO, spendable on releases/risk.

**Q52. 🟡 RTO vs RPO?**
RTO = max acceptable time to restore service; RPO = max acceptable data loss window (time). Sync replication → RPO≈0; async → RPO ≈ replication lag; backups only → RPO = backup interval.

**Q53. 🟡 DR strategies from cheap to expensive?**
Backup & restore → pilot light → warm standby → multi-site active-active. Cost and RTO/RPO both improve down the list.
Deep-dive: [../../HLD/11-reliability-resiliency-security/01-high-availability-patterns.md](../../HLD/11-reliability-resiliency-security/01-high-availability-patterns.md)

**Q54. 🔴 What is split-brain and how do you prevent it?**
Two nodes both believe they're primary after a partition, accepting conflicting writes. Prevent with quorum-based leader election (odd number of voters), fencing tokens/epochs, STONITH, and lease expiry.

**Q55. 🟡 Master-slave vs master-master replication for availability?**
Master-slave: simple; if master dies, promote a slave (possible loss of recent writes). Master-master: both accept writes, no promotion delay, but needs conflict resolution, loosens consistency, and increases write latency or conflict risk.
Deep-dive: [../../HLD/05-databases/03-replication.md](../../HLD/05-databases/03-replication.md)

## 7. DNS

**Q56. 🟢 What does DNS do and what's the lookup flow?**
Translates names to IPs. Browser/OS cache → recursive resolver (ISP/8.8.8.8) → root → TLD (.com) → authoritative NS → answer cached per TTL.
Deep-dive: [../../HLD/03-networking-dns-cdn/01-domain-name-system.md](../../HLD/03-networking-dns-cdn/01-domain-name-system.md)

**Q57. 🟢 Common DNS record types?**
A (IPv4), AAAA (IPv6), CNAME (alias), MX (mail), NS (nameserver), TXT (verification/SPF), SRV (service host+port), SOA.

**Q58. 🟡 How does TTL affect failover?**
Low TTL (30–60 s) → faster failover but more DNS queries and resolver load; high TTL → cheaper but slow to change. Also many resolvers/clients ignore TTLs, so DNS failover is never instant.

**Q59. 🟡 Explain DNS-based load balancing and GeoDNS.**
Return multiple A records (round robin) or choose the answer by weight, health, or client location (GeoDNS/latency-based routing) to steer users to the nearest region. Coarse: no connection-level awareness, caching skews distribution.

**Q60. 🔴 Your site is down after a DNS change, but only for some users. Why?**
Resolvers cache old records until TTL expires (and some exceed it), negative caching of NXDOMAIN, differing resolver propagation, stale OS/browser caches. Prep: lower TTL days before a migration.

**Q61. 🟡 DNS is a SPOF — mitigations?**
Use multiple authoritative providers (multi-DNS), anycast nameservers, long-enough-but-not-too-long TTLs, health-checked records. (The 2016 Dyn outage is the cautionary tale.)

**Q62. 🟡 Anycast vs unicast?**
Anycast: many servers advertise the same IP; BGP routes users to the topologically nearest. Used by root DNS, CDNs, DDoS scrubbing. Caveat: route flaps can break long-lived TCP connections.

## 8. CDN

**Q63. 🟢 What is a CDN and why use it?**
Geographically distributed edge caches that serve content from near users. Lower latency, offloads origin, absorbs traffic spikes/DDoS, cheaper egress.
Deep-dive: [../../HLD/03-networking-dns-cdn/02-content-delivery-networks.md](../../HLD/03-networking-dns-cdn/02-content-delivery-networks.md)

**Q64. 🟢 Push vs pull CDN?**
Push: you upload content to the CDN proactively — good for small/rarely changing sites or large known assets; you manage invalidation. Pull: CDN fetches from origin on first request (cache miss) and caches by TTL — less maintenance, first user pays the miss.

**Q65. 🟡 What can't/shouldn't be cached on a CDN?**
Highly personalised or authenticated responses (unless keyed carefully via `Vary`/signed cookies/edge logic), POST responses, rapidly changing data without short TTL. Use `Cache-Control: private/no-store` accordingly.

**Q66. 🟡 How do you invalidate a CDN cache?**
Versioned/fingerprinted URLs (`app.3f9a.js`) — preferred, no purge needed; explicit purge API (slow/rate-limited, eventually consistent); short TTL + `stale-while-revalidate`; surrogate keys/tags for group purges.

**Q67. 🟡 Cache hit ratio at your CDN fell from 95% to 60% overnight. Why?**
Likely: a deploy changed URLs/query strings or cache keys (e.g. new tracking param, `Vary: Cookie/User-Agent`), TTLs shortened, `Set-Cookie` or `no-cache` headers added to responses, a purge-all, new popular long-tail content, or origin shield misconfigured. Inspect cache key and response headers for a sample miss.

**Q68. 🔴 What is an origin shield / tiered caching?**
A mid-tier cache between edge POPs and origin that collapses misses from many POPs into one origin fetch, raising offload and protecting the origin from thundering herds.

**Q69. 🟡 How does a CDN help with DDoS?**
Absorbs volumetric traffic over a huge distributed edge, hides origin IP, applies WAF/rate limits, terminates TLS at edge. Must lock origin to CDN IPs only.

**Q70. 🟢 Disadvantages of CDNs?**
Cost (per GB/request), stale content risk, extra complexity in invalidation and cache keys, privacy/vendor lock-in, and one more thing that can fail.

## 9. Load balancers

**Q71. 🟢 What does a load balancer do?**
Distributes incoming requests across healthy backends to improve throughput, availability, and allow scaling/rolling deploys; performs health checks and may terminate TLS.
Deep-dive: [../../HLD/04-load-balancing-and-app-layer/01-load-balancers.md](../../HLD/04-load-balancing-and-app-layer/01-load-balancers.md)

**Q72. 🟡 Layer 4 vs Layer 7 load balancing?**
L4 routes on IP/port (TCP/UDP) without inspecting payload — very fast, cheap, protocol-agnostic (NLB, LVS, HAProxy TCP). L7 understands HTTP: routes by path/host/header/cookie, does TLS termination, retries, rewrite, compression, WAF (ALB, Nginx, Envoy) — more CPU, more features.

**Q73. 🟡 Load balancer vs reverse proxy?**
Overlap heavily. A reverse proxy sits in front of servers and can cache, compress, TLS-terminate, even with a single backend. An LB's key job is spreading load across several. Nginx/HAProxy/Envoy do both.

**Q74. 🟢 Forward proxy vs reverse proxy?**
Forward: acts on behalf of *clients* (corporate egress filtering, anonymity). Reverse: acts on behalf of *servers* (LB, caching, security).

**Q75. 🟢 Name load-balancing algorithms.**
Round robin, weighted RR, least connections, least response time, IP/URL hash, consistent hashing, power-of-two-choices, random.
Deep-dive: [../../HLD/04-load-balancing-and-app-layer/02-load-balancing-algorithms.md](../../HLD/04-load-balancing-and-app-layer/02-load-balancing-algorithms.md)

**Q76. 🟡 Round robin vs least connections — when does RR fail?**
RR assumes equal request cost and equal servers. With long-lived connections or heterogeneous requests (some take 10 ms, some 10 s) it overloads some nodes; least-connections adapts to actual load.

**Q77. 🔴 Why "power of two random choices"?**
Pick two random backends and send to the less loaded. Gets exponentially better max-load than random (O(log log n) vs O(log n / log log n)) without global state — scales to many LBs with stale load info.

**Q78. 🟡 Who load-balances the load balancer?**
Run an active-passive pair with a virtual IP (keepalived/VRRP), or multiple LBs behind anycast/DNS/ECMP routing; cloud LBs are managed multi-AZ.

**Q79. 🟡 Active vs passive health checks?**
Active: LB probes (`/healthz`) periodically. Passive: LB observes real traffic failures (5xx, timeouts) and ejects the node (outlier detection). Combine both; make health checks shallow-but-meaningful (don't have every node fail because a shared DB blipped).

**Q80. 🟡 How do you handle sticky sessions and why avoid them?**
Cookie/IP affinity pins a user to a node. Downsides: uneven load, lost sessions on node death, hampers autoscale. Prefer stateless servers with sessions in Redis or signed JWT.

**Q81. 🟡 Users report random 502/504 after deploy. What do you check at the LB?**
Health-check thresholds vs startup time, connection draining/deregistration delay, keep-alive timeout mismatch (LB idle timeout > backend's → reset), backends restarting at once, readiness probe, capacity during rolling deploy.

**Q82. 🟡 What's SSL/TLS termination at the LB — pros and cons?**
Pro: offloads crypto, central cert management, enables L7 routing. Con: plaintext inside the network (re-encrypt for zero-trust/compliance with mTLS to backends).

**Q83. 🔴 Why can consistent hashing help load balancing/caching?**
Mapping keys to nodes on a ring moves only ~K/N keys when a node is added/removed, preserving cache locality. Virtual nodes smooth the distribution.
Deep-dive: [../../HLD/05-databases/04-sharding-and-partitioning.md](../../HLD/05-databases/04-sharding-and-partitioning.md)

## 10. Horizontal scaling & app layer

**Q84. 🟢 What must change in an app before scaling it horizontally?**
Make it stateless: externalise sessions, uploads, scheduled jobs and in-memory caches; make config environment-driven; ensure idempotent handlers; handle graceful shutdown.
Deep-dive: [../../HLD/04-load-balancing-and-app-layer/03-horizontal-scaling.md](../../HLD/04-load-balancing-and-app-layer/03-horizontal-scaling.md)

**Q85. 🟡 Autoscaling: which metrics and what pitfalls?**
Scale on CPU, request rate/concurrency, queue depth (best for workers), or custom latency. Pitfalls: slow warm-up, flapping (use cooldowns/hysteresis), scaling DB-bound apps just moves the bottleneck, connection-pool explosion on the DB.

**Q86. 🟡 Where do you store user sessions in a scaled-out app?**
Server-side sessions in Redis/Memcached (revocable, small cookie), or signed stateless tokens (JWT; no lookup but hard to revoke → short TTL + refresh). Trade-off: revocation vs lookup latency.

**Q87. 🔴 After scaling the app tier 10×, the database falls over. Why and how to fix?**
Each instance holds a connection pool → connection count explosion, and read/write QPS multiplies. Fix: PgBouncer/proxy pooling, caching, read replicas, batching, queueing writes, then sharding.

## 11. Microservices & service discovery

**Q88. 🟢 Monolith vs microservices?**
Monolith: one deployable; simple dev, transactions, low latency; scales as a unit and couples teams. Microservices: independently deployable services per business capability; independent scaling/tech/teams, but network failures, distributed data/transactions, observability and ops overhead.
Deep-dive: [../../HLD/04-load-balancing-and-app-layer/04-microservices-and-service-discovery.md](../../HLD/04-load-balancing-and-app-layer/04-microservices-and-service-discovery.md)

**Q89. 🟡 When should you NOT use microservices?**
Small team/early product, unclear domain boundaries, no CI/CD/observability maturity. Start with a modular monolith; split along proven seams (the Strangler Fig approach).

**Q90. 🟡 How do you decide service boundaries?**
Domain-Driven Design bounded contexts; high cohesion within, low coupling between; each service owns its data; split by rate of change and scaling profile; avoid "distributed monolith" where services must deploy together.

**Q91. 🟡 Database-per-service: how do you do a join or transaction across services?**
No cross-service joins: use API composition, CQRS/materialized views, event-carried state, and sagas for multi-service consistency.
Deep-dive: [../../HLD/12-distributed-systems-advanced/02-distributed-transactions-saga-2pc.md](../../HLD/12-distributed-systems-advanced/02-distributed-transactions-saga-2pc.md)

**Q92. 🟢 What is service discovery and why needed?**
In dynamic environments instance IPs change constantly (autoscaling, deploys). A registry maps service name → healthy instances so callers find them without hard-coded addresses.

**Q93. 🟡 Client-side vs server-side discovery?**
Client-side: client queries the registry (Eureka/Consul) and load-balances itself — fewer hops but logic in each client/language. Server-side: client calls a router/LB (K8s Service, AWS ALB) that consults the registry — simpler clients, extra hop.

**Q94. 🟡 Self-registration vs third-party registration?**
Self: each instance registers/heartbeats itself (couples code to registry). Third-party: platform/agent (Kubernetes, Registrator) registers instances — cleaner.

**Q95. 🟡 How does Kubernetes do service discovery?**
Pods are selected by Services (stable virtual IP via kube-proxy/iptables/IPVS), resolved through CoreDNS (`svc.namespace.svc.cluster.local`); EndpointSlices track ready pods using readiness probes.

**Q96. 🔴 What is a service mesh and what problems does it solve?**
Sidecar proxies (Envoy) per pod plus a control plane (Istio/Linkerd) handle mTLS, retries, timeouts, circuit breaking, traffic shifting, and telemetry uniformly without app code. Costs: resource overhead, added latency, operational complexity.

**Q97. 🟡 What is an API gateway and how does it differ from a service mesh?**
Gateway = north-south edge entry (auth, rate limits, routing, aggregation). Mesh = east-west service-to-service traffic policy.
Deep-dive: [../../HLD/04-load-balancing-and-app-layer/05-api-gateway.md](../../HLD/04-load-balancing-and-app-layer/05-api-gateway.md)

**Q98. 🟡 A microservice call chain A→B→C→D is slow and flaky. What do you do?**
Distributed tracing to find the slow hop; set timeouts shorter downstream than upstream (deadline propagation), add retries with backoff+jitter only for idempotent calls, circuit breakers, caching, parallelise independent calls, make some hops async, and reconsider chatty boundaries.
Deep-dive: [../../HLD/11-reliability-resiliency-security/02-resiliency-patterns.md](../../HLD/11-reliability-resiliency-security/02-resiliency-patterns.md)

**Q99. 🔴 How do you version and roll out service changes without downtime?**
Backward-compatible changes (expand/contract for schemas, additive fields), consumer-driven contract tests, blue/green or canary releases with auto-rollback, feature flags, and keeping old API versions until clients migrate.

**Q100. 🟢 What's the "approach" framework for a system-design interview?**
Clarify requirements → estimate scale → API & data model → high-level design → deep-dive bottlenecks → trade-offs/failure modes/monitoring. Time-box ~5/5/10/15/10.
Deep-dive: [../../HLD/01-foundations/02-how-to-approach-system-design.md](../../HLD/01-foundations/02-how-to-approach-system-design.md)
