# Availability Patterns: Fail-Over and Replication

> **Roadmap node(s):** Availability Patterns · Fail-Over · Active-Passive · Active-Active · Replication · **Level:** Intermediate · **Read time:** ~30 min
> **Prerequisites:** [Availability vs Consistency](02-availability-vs-consistency.md) · Next: [Availability in Numbers](05-availability-in-numbers.md)

## 1. TL;DR
- **High availability (HA)** comes from **redundancy + fast, safe failure detection + automated recovery**. Remove every single point of failure (SPOF) — including the load balancer, DNS, the database and even the "failover manager" itself.
- Two classic **fail-over** patterns: **Active-Passive** (hot/warm/cold standby takes over on failure) and **Active-Active** (all nodes serve traffic; survivors absorb the load).
- **Replication** is what makes failover possible: *master-slave* (single writer, replicas) or *master-master* (multi-writer). Sync replication → no data loss but slower; async → fast but you may lose the last few writes on failover (**RPO > 0**).
- Failover needs three ingredients: **health checks/heartbeats**, **a decision mechanism** (quorum/consensus to avoid split-brain), and **traffic redirection** (VIP, DNS, LB, service discovery).
- **Split-brain** (two nodes both think they are primary) is the nightmare — prevent with quorum, **fencing tokens**, STONITH and leases.
- Typical numbers: automated DB failover ≈ 10–60 s; stateless web-tier failover (LB health check) ≈ 1–30 s; DNS-based failover ≈ TTL + resolver caching (minutes).
- Always **test failover** (game days / chaos) — an untested standby is a hope, not a plan.

## 2. Why this matters in interviews
After you draw a design, the next question is *"what is the single point of failure?"* and *"what happens when this dies?"*. Interviewers expect you to name the pattern (active-passive vs active-active), the replication mode, the RPO/RTO, how failure is detected, and how you avoid split-brain. Appears in [load balancer](../13-case-studies/31-load-balancer.md), [distributed KV store](../13-case-studies/04-distributed-key-value-store.md), [payment system](../13-case-studies/20-payment-system.md), [distributed lock service](../13-case-studies/25-distributed-lock-service.md), [object storage](../13-case-studies/33-object-storage-s3.md), and every "multi-region" follow-up. Deeper patterns live in [High availability patterns](../11-reliability-resiliency-security/01-high-availability-patterns.md).

## 3. Core concepts (from first principles)

### 3.1 The core idea — redundancy
If a component fails with probability *f*, two independent copies *both* fail with probability *f²*. Redundancy converts "one failure = outage" into "one failure = degraded but alive". The quantitative treatment (serial vs parallel availability) is in [availability in numbers](05-availability-in-numbers.md); here we focus on *how* to organise the copies.

> **Analogy — a hospital generator.** The grid fails; the generator must start *fast* (detection + switchover), carry the *right load* (capacity), and not feed power back into the grid while linemen work (split-brain/fencing). A generator you never test is the one that won't start on the night you need it.

### 3.2 Fail-over patterns

#### Active-Passive (a.k.a. master-slave fail-over)
One node serves traffic (**active**); one or more **passive/standby** nodes stay ready. Active sends **heartbeats** to the standby (or a monitor checks both). On missed heartbeats, the standby **takes over** (usually by taking the **virtual/floating IP** or being added to the LB/DNS).

| Standby type | State | Failover time (RTO) | Cost | Data freshness (RPO) |
|---|---|---|---|---|
| **Hot standby** | Running, data continuously replicated, ready to serve | Seconds | High (idle capacity) | Near 0 (sync) / seconds (async) |
| **Warm standby** | Running, scaled down or lagging | Minutes | Medium | Seconds–minutes |
| **Cold standby** | Powered off / not provisioned; restore from backup/IaC | Tens of minutes–hours | Low | Last backup (minutes–hours) |

```mermaid
flowchart LR
    C["Clients"] --> VIP(("Virtual IP / LB"))
    VIP --> A["Active node"]
    A -- "heartbeat + replication" --> P["Passive (standby) node"]
    M["Monitor / consensus"] -. "health checks" .-> A
    M -. "health checks" .-> P
    A ==>|"on failure: VIP moves"| P
```

**Pros:** simple mental model, no write conflicts, easy consistency. **Cons:** standby capacity is idle (cost), failover takes time (RTO), the standby may be missing the last writes (RPO), failover logic can itself be buggy or untested, and **only one node's capacity** is used.

#### Active-Active (multi-active, a.k.a. master-master)
**Both (all) nodes serve traffic** concurrently, usually behind a load balancer (or DNS/anycast). On failure, the survivors absorb the load (so you must provision headroom: N+1).

```mermaid
flowchart LR
    C["Clients"] --> LB["Load Balancer / GeoDNS"]
    LB --> N1["Node 1 (serving)"]
    LB --> N2["Node 2 (serving)"]
    LB --> N3["Node 3 (serving)"]
    N1 <-- "replication / shared store" --> N2
    N2 <-- "replication / shared store" --> N3
```

**Pros:** better resource use, near-zero failover time (LB just stops sending to the dead node), horizontal scale, regional proximity. **Cons:** needs headroom, **data consistency is hard** if each node writes (conflicts → multi-master problems), more complex app logic, more complicated testing (partial failures).

| | Active-Passive | Active-Active |
|---|---|---|
| Traffic served by | One node | All nodes |
| Failover time | Seconds–minutes | ~Instant (LB health-check interval) |
| Capacity utilisation | ~50% (idle standby) | Higher (but needs N+1 headroom) |
| Write conflicts | None (single writer) | Possible (multi-writer) → resolution policy |
| Complexity | Lower | Higher |
| Typical for | Primary DBs, legacy apps, stateful leaders | Stateless web/API tiers, caches, multi-region reads, Cassandra/DynamoDB |

*Terminology note:* The System Design Primer phrases failover as active-passive vs active-active **at the traffic level** (active-active = both servers managing traffic, spreading the load; DNS must know both public IPs, or the app must know both), and separately discusses master-slave / master-master **replication** for data.

### 3.3 Replication — the data side of availability

| Mode | Writers | Reads | Failure behaviour | Trade-off |
|---|---|---|---|---|
| **Master–slave (primary–replica)** | 1 master; slaves replicate | Master + slaves (read scaling) | If master dies, **promote** a slave | Possible data loss (async lag); promotion time; replicas stale |
| **Master–master (multi-leader)** | ≥2 masters, each replicates to the other | Any | If one dies the other continues | Needs conflict resolution; sync or async; loosens consistency or adds latency |
| **Leaderless (quorum)** | Any replica; quorum acks | Quorum | No failover event — quorum continues | Tunable consistency; hinted handoff/read repair ([consistency patterns](03-consistency-patterns.md)) |
| **Consensus group (Raft/Paxos)** | 1 elected leader per term; majority commit | Leader (or leased) | Automatic leader election in ~1–10 s | Strong consistency; majority required ([consensus](../12-distributed-systems-advanced/01-consensus-paxos-raft.md)) |

Sync vs async replication:

| | **Synchronous** | **Asynchronous** | **Semi-sync** |
|---|---|---|---|
| Write latency | + RTT to replica | Local only | + RTT to ≥ 1 replica |
| Data loss on failover (RPO) | ~0 | Replication lag (ms–s, sometimes more) | ~0 if the acked replica is promoted |
| Availability impact | Write blocked if replica down (unless degraded to async) | None | Falls back to async on timeout (MySQL) |
| Use | Financial core | Read scaling, cross-region DR | Common compromise |

Deep dive: [Database replication](../05-databases/03-replication.md).

### 3.4 Failure detection
- **Heartbeats / health checks:** TCP connect, HTTP `/health`, deep checks (can it reach DB?). Tune `interval × failures_threshold` → detection time vs false positives (e.g. 2 s × 3 = 6 s).
- **Failure detectors:** φ-accrual (Cassandra, Akka) computes suspicion level rather than binary up/down.
- **Distinguish liveness vs readiness:** *alive* (process runs) vs *ready* (can serve traffic). Don't kill a node that's merely warming its cache.
- **Quorum-based decisions:** an external majority (ZooKeeper/etcd/Sentinel quorum/Patroni+etcd) decides who is primary — never rely on two nodes alone.
- **Gray failures:** node answers health checks but is slow/erroring — use **outlier detection**, latency-based checks and passive monitoring ([health endpoint monitoring](../11-reliability-resiliency-security/02-resiliency-patterns.md), [monitoring](../09-monitoring/01-health-availability-performance-monitoring.md)).

### 3.5 Split-brain and fencing
**Split-brain:** after a partition, both the old primary and the newly promoted one accept writes → divergent data, possibly irreconcilable.
Defences:
1. **Quorum/majority** — only the side with majority may be primary (odd cluster sizes: 3, 5).
2. **Leases** — primary holds a time-limited lease; must renew; stops serving when it can't. (Beware clock/pause issues.)
3. **Fencing tokens** — monotonically increasing epoch number issued at each promotion; **storage rejects writes with a stale token** ([locks & fencing](../12-distributed-systems-advanced/05-distributed-locking-and-id-generation.md)).
4. **STONITH** ("shoot the other node in the head") — power-fence the old primary via IPMI/cloud API before promoting.
5. **Shared-nothing + consensus store for role** (Patroni/etcd, Orchestrator, Redis Sentinel quorum).

### 3.6 Traffic redirection mechanisms (how clients find the survivor)

| Mechanism | Failover speed | Notes |
|---|---|---|
| **Virtual IP (VRRP/keepalived)** | 1–5 s | Same L2 network; classic for LB pairs and DB master |
| **Load balancer health checks** | 1–30 s | Remove failed targets; LB itself must be HA (pair / managed anycast) |
| **DNS failover** (Route 53 health checks, low TTL) | TTL + resolver caching (30 s–minutes+) | Works across regions; some resolvers ignore low TTL ([DNS](../03-networking-dns-cdn/01-domain-name-system.md)) |
| **Anycast / BGP** | Seconds | CDNs & DNS providers; withdraw route on failure |
| **Service discovery** (Consul/Eureka/K8s endpoints) | Seconds | Client-side or sidecar-based ([service discovery](../04-load-balancing-and-app-layer/04-microservices-and-service-discovery.md)) |
| **Client-side retry + multiple endpoints** | Immediate | Database drivers with seed lists (Cassandra, Mongo `replicaSet`) |

### 3.7 Scope of redundancy — failure domains
Redundancy must span the *failure domain* you want to survive:
`process → host → rack → availability zone (AZ) → region → provider`.
Most designs target **multi-AZ** (cheap, low-latency, covers datacenter faults); **multi-region** (covers regional outage, adds latency/consistency cost); **multi-cloud** (rarely justified; operational burden).

## 4. How it works

### 4.1 Active-passive failover timeline (database)

```mermaid
sequenceDiagram
    participant App as Application
    participant P as Primary
    participant S as Standby
    participant Mon as Monitor (quorum)
    P-->>S: stream WAL (replication)
    Mon->>P: health check OK
    Note over P: Primary crashes (t=0)
    Mon->>P: health check fails (x3, ~6s)
    Mon->>Mon: Quorum agrees: primary is down
    Mon->>S: Promote (epoch/term = n+1)
    S->>S: Replay remaining WAL, become writable (~5-30s)
    Mon->>App: Update VIP / endpoint to S
    App->>S: Reconnect, retry idempotent writes
    Note over P,S: Old primary later returns -> fenced, rejoins as replica (rewind/resync)
```
**RTO** ≈ detect (6 s) + decide (1–2 s) + promote (5–30 s) + redirect (1–60 s) ≈ **15–100 s**. **RPO** = unreplicated tail (0 with sync, replication-lag with async).

### 4.2 Active-active across AZs with N+1 headroom

```mermaid
flowchart TB
    DNS["DNS / Global LB"] --> LB1["LB (AZ-a)"]
    DNS --> LB2["LB (AZ-b)"]
    DNS --> LB3["LB (AZ-c)"]
    LB1 --> A1["App x N (AZ-a)"]
    LB2 --> A2["App x N (AZ-b)"]
    LB3 --> A3["App x N (AZ-c)"]
    A1 --> DB[("DB cluster: primary in AZ-a + sync standby AZ-b + async replica AZ-c")]
    A2 --> DB
    A3 --> DB
```
If one AZ is lost, the remaining two take ~50% more load each → each AZ is provisioned for ≥ 50% of total peak (i.e. total capacity ≈ 150% of peak for 3 AZs).

### 4.3 Disaster-recovery spectrum (multi-region)

| Strategy (AWS-style) | RTO | RPO | Cost | How |
|---|---|---|---|---|
| **Backup & restore** | Hours | Hours (last backup) | $ | Snapshots/backups copied cross-region; rebuild with IaC |
| **Pilot light** | 10s of minutes | Minutes | $$ | Core data replicated; app servers off but AMIs/IaC ready |
| **Warm standby** | Minutes | Seconds–minutes | $$$ | Scaled-down full stack running; scale up on failover |
| **Multi-site active-active** | ~0–minutes | ~0–seconds | $$$$ | Full stacks in ≥ 2 regions, traffic split, conflict handling |

Choose by business impact (cost of downtime per hour vs infra cost). See [HA patterns](../11-reliability-resiliency-security/01-high-availability-patterns.md) and [availability in numbers](05-availability-in-numbers.md) for RTO/RPO.

### 4.4 Graceful degradation (partial availability)
If a non-critical dependency fails, drop the feature, not the page: hide recommendations, show cached prices, switch search to a simpler backend, queue emails. Use circuit breakers + fallbacks ([resiliency](../11-reliability-resiliency-security/02-resiliency-patterns.md)).

## 5. Real-world examples
- **AWS RDS Multi-AZ:** synchronous standby in another AZ; automatic failover (commonly ~60–120 s for classic Multi-AZ; Aurora typically faster, tens of seconds; consult current docs) with DNS endpoint flip. ([RDS Multi-AZ docs](https://docs.aws.amazon.com/AmazonRDS/latest/UserGuide/Concepts.MultiAZ.html))
- **GitHub's 2018 outage:** a brief network partition led an orchestrator to promote a US-West primary MySQL cluster while US-East had unreplicated writes → data divergence and ~24 hours to restore consistency — a textbook failover/split-brain lesson ([GitHub post-incident analysis](https://github.blog/news-insights/company-news/oct21-post-incident-analysis/)).
- **Redis Sentinel / Redis Cluster:** Sentinel nodes vote (quorum) to promote a replica; async replication means acknowledged writes can be lost on failover (documented behaviour).
- **PostgreSQL + Patroni:** etcd/Consul as the distributed lock/consensus for who is leader; automatic failover with fencing of the old primary.
- **Netflix:** active-active across three AWS regions; "Chaos Kong" simulates evacuating a whole region; traffic shifted via DNS/proxy layers (Netflix tech blog: *Active-Active for Multi-Regional Resiliency*).
- **Google Spanner / Cloud SQL HA:** consensus (Paxos) replicas across zones — leader election instead of manual promotion.
- **Cloudflare/Fastly:** anycast routes traffic to the nearest healthy PoP; withdrawal of BGP route on failure = automatic failover.
- **Kubernetes:** Deployments + readiness probes + multiple replicas across zones (topology spread); control plane via etcd quorum.
- **Load balancers themselves:** AWS ELB/ALB is a managed multi-AZ fleet; self-managed HAProxy typically uses keepalived (VRRP) VIP pairs ([load balancers](../04-load-balancing-and-app-layer/01-load-balancers.md)).

## 6. Hands-on example — failure detection, promotion and fencing

```python
# failover_sim.py  -  python3 failover_sim.py
class Storage:
    """Accepts writes only from the highest epoch seen (fencing token check)."""
    def __init__(self): self.max_epoch, self.log = 0, []
    def write(self, node, epoch, value):
        if epoch < self.max_epoch:
            raise PermissionError(f"{node} FENCED (epoch {epoch} < {self.max_epoch})")
        self.max_epoch = epoch
        self.log.append((node, epoch, value))

class Node:
    def __init__(self, name): self.name, self.alive, self.epoch, self.role = name, True, 0, "replica"

class Monitor:
    """Tiny stand-in for etcd/ZooKeeper: decides the primary and issues increasing epochs."""
    def __init__(self, nodes, miss_threshold=3):
        self.nodes, self.misses, self.threshold, self.epoch = nodes, {n.name: 0 for n in nodes}, miss_threshold, 0
        self.primary = None

    def elect(self):
        candidates = [n for n in self.nodes if n.alive]
        self.primary = candidates[0]
        self.epoch += 1
        for n in self.nodes: n.role = "replica"
        self.primary.role, self.primary.epoch = "primary", self.epoch
        print(f"  [monitor] promoted {self.primary.name} with epoch {self.epoch}")

    def tick(self):
        p = self.primary
        self.misses[p.name] = 0 if p.alive else self.misses[p.name] + 1
        if self.misses[p.name] >= self.threshold:
            print(f"  [monitor] {p.name} missed {self.misses[p.name]} heartbeats -> failover")
            self.misses[p.name] = 0
            self.elect()

a, b = Node("A"), Node("B")
store, mon = Storage(), Monitor([a, b])
mon.elect()
store.write("A", a.epoch, "x=1"); print("A wrote x=1")

a.alive = False; print("A crashes (or is partitioned)")
for t in range(3): mon.tick()                      # 3 missed heartbeats -> B promoted
store.write("B", b.epoch, "x=2"); print("B wrote x=2")

# "Zombie" A wakes up believing it is still primary (GC pause / partition healed)
try:
    store.write("A", a.epoch, "x=999")
except PermissionError as e:
    print("zombie write blocked:", e)
print("log:", store.log)
```

Actual output:

```text
  [monitor] promoted A with epoch 1
A wrote x=1
A crashes (or is partitioned)
  [monitor] A missed 3 heartbeats -> failover
  [monitor] promoted B with epoch 2
B wrote x=2
zombie write blocked: A FENCED (epoch 1 < 2)
log: [('A', 1, 'x=1'), ('B', 2, 'x=2')]
```

The zombie write from `A` (epoch 1) is rejected because storage has already seen epoch 2 — **fencing prevents split-brain corruption** even when detection is imperfect.

### 6.1 Health-check tuning arithmetic
- Interval 5 s, unhealthy threshold 3, healthy threshold 2 → detection ≈ 15 s; recovery ≈ 10 s.
- Faster (1 s × 2) = 2 s detection but more false positives (GC pauses, brief loss) → **flapping**, which causes its own outages. Use *hysteresis* and *jitter*; deep checks for DB failover, shallow for LB.
- Client retry budget: if failover = 30 s, clients need timeouts/retries covering ≥ 30–60 s with exponential backoff + jitter, plus idempotency ([idempotent operations](../07-asynchronism/04-idempotent-operations.md)).

## 7. Trade-offs & decision guide

| Situation | Choose | Why |
|---|---|---|
| Stateless web/API tier | **Active-active** behind LB, multi-AZ | Trivial; capacity + availability |
| Relational primary DB | **Active-passive** w/ sync standby (or managed Multi-AZ/Aurora) | Single writer avoids conflicts; RPO≈0 |
| Need read scale + HA | Primary + sync standby + async read replicas | Separate concerns |
| Strongly consistent coordination store | **Consensus group** (3 or 5 nodes) | Automatic leader election, majority commit |
| Global low-latency writes | **Active-active multi-region** w/ conflict handling (CRDT/LWW/home region) | Locality; accepts complexity |
| Budget-constrained DR | Pilot light / warm standby | Meets modest RTO/RPO cheaply |
| Strict RPO=0 | Sync replication (same region, cross-AZ) | Cross-region sync costs 50–150 ms/write |
| Short RTO | Hot standby + automated failover + low-TTL redirect | Seconds-level recovery |

## 8. Common pitfalls & anti-patterns
- ❌ **SPOF hiding in plain sight:** a single LB, a single NAT gateway, a single DNS provider, a single CI runner, the **failover controller itself**, shared storage, a single AZ.
- ❌ **Untested failover** — standby has stale config/credentials/capacity; first real failure is the first test.
- ❌ **Two-node "clusters" deciding on their own** → split-brain; use an odd quorum or external arbiter.
- ❌ **Async replication + promoting a lagging replica without checking lag** → silent data loss (RPO violations). GitHub 2018 is the case study.
- ❌ **Active-active without headroom**: when a node dies the survivors overload → cascading failure.
- ❌ **Fast health checks causing flapping** or shallow checks that miss gray failures.
- ❌ **DNS failover assumed instant** — resolvers/clients cache beyond TTL; JVM caches DNS forever by default in some configs.
- ❌ **Multi-master writes to the same row** with LWW and no conflict policy.
- ❌ **Ignoring the "failback" path** — returning to the original primary safely (resync, rewind, avoid flip-flop).
- ❌ **Correlated failures:** replicas in the same rack/AZ/OS version/deployment — a bad deploy kills them all (use staggered rollouts, canaries).
- ⚠️ **Failover storms:** thousands of clients reconnecting simultaneously → use jittered backoff & connection limits.

## 9. Interview question bank

| # | Question | Level | Where it shows up | What a strong answer covers |
|---|---|---|---|---|
| 1 | Active-passive vs active-active failover — differences and when to use each? | Beginner | HA discussion | Traffic, utilisation, failover time, conflicts; examples |
| 2 | Hot, warm and cold standby? | Beginner | DR | RTO/RPO/cost table |
| 3 | What is a single point of failure? Find the SPOFs in this diagram. | Beginner | Any design | LB, DB, DNS, AZ, config store, the failover manager |
| 4 | How does failover work for a primary database? | Intermediate | DB design | Detect, decide (quorum), promote, redirect, fence, failback |
| 5 | Master-slave vs master-master replication trade-offs? | Intermediate | DB replication | Single writer vs conflicts; read scaling; lag; promotion |
| 6 | What is split-brain and how do you prevent it? | Intermediate | HA/consensus | Quorum, leases, fencing tokens, STONITH |
| 7 | Synchronous vs asynchronous replication — what do you lose with each? | Intermediate | Payments/DB | Latency vs RPO; semi-sync |
| 8 | How do you detect failures reliably without false positives? | Intermediate | Monitoring | Heartbeats, thresholds, φ-accrual, deep vs shallow, hysteresis |
| 9 | How do you make the load balancer itself highly available? | Intermediate | LB design | Pair with VRRP/keepalived, managed multi-AZ LB, anycast, DNS over multiple LBs |
| 10 | DNS failover: how fast is it really? | Intermediate | Multi-region | TTL, resolver caching, health-checked records, alternatives (anycast, GSLB) |
| 11 | Design multi-AZ HA for a web app with a SQL DB. | Intermediate | Case studies | LBs per AZ, stateless app, primary+sync standby, N+1 capacity, backups |
| 12 | How would you achieve multi-region active-active for a write-heavy app? | Advanced | Global systems | Home-region ownership, CRDT/LWW, async replication, conflict UX, global routing |
| 13 | What are RTO and RPO? How do they drive design? | Intermediate | DR | Definitions; map to standby type & replication mode |
| 14 | What happens to in-flight requests during failover? | Advanced | Reliability | Retries with idempotency, connection draining, client timeouts, queue buffering |
| 15 | Your failover worked in test but failed in production. Why might that be? | Advanced | Postmortem-style | Config drift, capacity, stale DNS, untested credentials, gray failures, split-brain, replication lag |
| 16 | How do you perform a safe failback? | Advanced | Operations | Resync/rewind old primary as replica; switchover not failover; maintenance window |
| 17 | How do you avoid cascading failure when one AZ is lost? | Advanced | Capacity | N+1/AZ headroom, load shedding, circuit breakers, autoscaling lead time |
| 18 | How do you test HA? | Intermediate | SRE | Game days, chaos engineering (Chaos Monkey/Kong), fault injection, DR drills |

## 10. Worked answers

### Q: Design HA for a web application with a relational database across availability zones. What happens when the primary DB's AZ goes down?

**Model answer.**
- **Edge:** DNS → managed multi-AZ load balancer (ALB/NLB) – itself redundant. Health checks every 5–10 s remove dead targets.
- **App tier:** stateless, ≥ 2 instances per AZ across 3 AZs, autoscaling; sized so **any 2 AZs carry 100% of peak** (so each AZ runs ~50% of peak; total ≈ 150%). Sessions in Redis (itself multi-AZ replicated) or JWT.
- **DB tier:** primary in AZ-a with **synchronous standby in AZ-b** (RPO≈0) and **async read replica in AZ-c** (read scaling, DR candidate). Managed service (RDS Multi-AZ/Aurora) or Patroni+etcd (3-node quorum across 3 AZs).
- **AZ-a failure:** (1) LB drops AZ-a app targets (≤ 30 s). (2) DB monitor loses primary heartbeats (~6–10 s), quorum (etcd across 3 AZs) confirms, promotes the sync standby in AZ-b with epoch n+1 (~5–30 s). (3) Endpoint flips (DNS CNAME/VIP/proxy, ~seconds–60 s). (4) Apps reconnect; in-flight writes fail → clients retry with idempotency keys. (5) Old primary is fenced; when AZ-a returns it rejoins as replica after rewind/resync. **Total user impact:** ~30–90 s of write errors (reads from replicas can continue); **no data loss** thanks to sync replication.
- **Observability/testing:** alert on replication lag, failover events; quarterly AZ-evacuation game day.
- **Residual SPOFs/risks:** control-plane dependencies (DNS provider, IAM, config store), region-wide failure (add cross-region async replica + runbook), bad deploys (canary + staged rollout).

**Follow-ups.**
- *Why not active-active DB?* Multi-writer needs conflict handling; unneeded at this scale; single writer + replicas gives simplicity.
- *What if the sync standby is slow/down?* Writes block; semi-sync fallback to async with alert (accept RPO>0 temporarily), or add a second sync candidate (quorum commit).
- *What does the user see?* Brief "temporary issue — retrying" for writes; read-only pages work.

### Q: What is split-brain, how did GitHub's 2018 incident illustrate it, and how do you prevent it?

**Model answer.** *Split-brain:* after a partition, two nodes both act as primary. In Oct 2018 GitHub lost connectivity for ~43 s between its US East coast network hub and primary datacenter; their orchestrator promoted MySQL primaries on the *West* coast while the East coast had accepted writes that hadn't replicated. Both sides then took writes → divergent data; restoring consistency took ~24 h of degraded service (reconciliation from backups/binlogs). Lessons:
1. **Async replication + automated promotion** = possible lost/diverged writes. Either use semi-sync/quorum commit or accept manual reconciliation tooling.
2. **Topology-aware failover:** don't promote across a high-latency WAN link automatically; understand the app's cross-region latency tolerance.
3. **Prevention toolkit:** majority quorum for role decisions; **fencing tokens/epochs** checked by storage; **STONITH**/network fencing of the old primary; leases with conservative timeouts; two-phase promotion (freeze writes, verify replica lag, promote); runbooks and drills.
4. **Detection of divergence:** checksums/Merkle comparisons, binlog position checks before reattaching a node.

**Follow-ups.**
- *Is a lease with clocks enough?* No — pauses (GC/VM freeze) can outlast the lease → still need storage-side fencing (Kleppmann's argument on distributed locks).
- *Would sync replication have helped?* It prevents losing acked writes on the East coast, but at WAN cost and with availability impact if the replica is unreachable — a trade-off GitHub weighed.

### Q: Active-active vs active-passive — pick for (a) stateless API tier, (b) primary SQL database, (c) global session store, (d) payment ledger.

**Model answer.**
- **(a) API tier → active-active.** Stateless, scale out, LB health checks, N+1 headroom; failover ≈ health check interval.
- **(b) SQL DB → active-passive** (primary + sync standby, automatic promotion). Single writer ⇒ no conflict handling; read replicas for scale. Active-active (multi-master) only if you must write in several regions and can design conflict-free schemas (rare).
- **(c) Session store → active-active** leaderless/replicated (Redis cluster/Dynamo-style), eventual consistency fine; or avoid state with JWT.
- **(d) Ledger → active-passive with consensus** (Spanner/CockroachDB/Raft-based) — strong consistency and automatic leader election, sync replicas in ≥ 3 AZs; cross-region via consensus or single-region primary + async DR with a defined RPO.
Principle: **stateless → active-active; stateful with invariants → single writer (active-passive/leader) with quorum.**

**Follow-ups.**
- *How do you handle headroom for (a)?* Provision N+1 per AZ; autoscaling lead time means pre-provision.
- *Can (d) be active-active across regions?* With Spanner-like TrueTime/Paxos yes, paying cross-region latency; or shard ownership by region (home-region accounts).

### Q: Your failover drill succeeded last quarter but the real failover took 12 minutes and lost data. What could have gone wrong?

**Model answer.** Systematic post-mortem hypotheses:
1. **Config/credential drift** — standby lacked a new secret/parameter group; app couldn't connect.
2. **Replication lag** at failure time (batch job spike) → async RPO bigger than drill conditions.
3. **Capacity** — standby under-provisioned/cold caches; promoted node saturated; autoscaling too slow.
4. **DNS/client caching** — TTL ignored; connection pools holding dead connections; no reconnection logic.
5. **Gray failure** — primary partially working; health checks passed/failed intermittently → flapping or delayed decision.
6. **Split-brain** — old primary kept accepting writes; no fencing.
7. **Dependency failure** — the failover controller (single instance), DNS provider or secrets manager was in the failed domain.
8. **Human/runbook gaps** — manual steps, unclear ownership, alert fatigue.
Prevention: regular game days under *production-like load*, automated config validation (IaC), replication-lag guards in promotion logic, fencing, synthetic canaries, SLO alerts, chaos engineering, and blameless postmortems feeding runbook updates.

**Follow-ups.**
- *How do you reduce RTO further?* Hot standby, connection proxies (PgBouncer/ProxySQL/RDS Proxy) that hold client sessions during failover, pre-warmed replicas.
- *How do you handle data loss?* Compare binlogs/WAL, replay from backups/CDC streams, reconcile business-level (payments vs PSP).

## 11. Interviewer's perspective
- **What they probe:** do you naturally ask "what if this dies?", know the failover mechanics end to end, and understand the data-loss/split-brain traps?
- 🟢 **Green flags:** finds SPOFs unprompted (incl. LB and failover manager); states RTO/RPO and maps to standby/replication mode; mentions quorum + fencing; sizes N+1 headroom; plans for client retries/idempotency; mentions testing (chaos/game days); knows DNS failover limits; talks about graceful degradation.
- 🔴 **Red flags:** "just add a replica" with no promotion story; two-node auto-failover; ignores replication lag; claims DNS failover is instant; doesn't consider the LB/DNS as SPOFs; no capacity headroom; no testing plan.
- **Typical follow-up chain:** "What's the SPOF?" → "How do you detect failure?" → "How long to recover?" → "Do you lose data?" → "What if both think they're primary?" → "How do you test it?" → "What if the whole region fails?"

## 12. Cheat sheet
- HA = **redundancy + detection + automated, fenced recovery**.
- **Active-passive:** one serves, standby waits (hot/warm/cold). **Active-active:** all serve; needs headroom.
- Stateless ⇒ active-active. Single-writer DB ⇒ active-passive with sync standby/quorum.
- Sync = RPO≈0 but slower/less available; async = fast but may lose the tail.
- **Split-brain defences:** quorum, leases, **fencing tokens**, STONITH.
- Typical RTO: LB 1–30 s; DB 15–100 s; DNS minutes; DR backup/restore hours.
- Multi-AZ by default; multi-region only when RTO/regulation/latency demand.
- **Test failover regularly**; watch replication lag; avoid correlated failures.

## 13. Further reading
- [System Design Primer – Availability patterns](https://github.com/donnemartin/system-design-primer#availability-patterns) (fail-over, replication).
- Microsoft Azure Architecture Center, [Reliability patterns](https://learn.microsoft.com/azure/architecture/framework/resiliency/reliability-patterns) and [Health endpoint monitoring](https://learn.microsoft.com/azure/architecture/patterns/health-endpoint-monitoring).
- [AWS Disaster Recovery of Workloads on AWS (whitepaper)](https://docs.aws.amazon.com/whitepapers/latest/disaster-recovery-workloads-on-aws/disaster-recovery-workloads-on-aws.html)
- GitHub Engineering, [October 21 post-incident analysis](https://github.blog/news-insights/company-news/oct21-post-incident-analysis/)
- Kleppmann, [How to do distributed locking](https://martin.kleppmann.com/2016/02/08/how-to-do-distributed-locking.html) (fencing tokens).
- Google SRE Book, [Managing Critical State: Distributed Consensus for Reliability](https://sre.google/sre-book/managing-critical-state/)
- Related: [Replication](../05-databases/03-replication.md) · [High availability patterns](../11-reliability-resiliency-security/01-high-availability-patterns.md) · [Availability in numbers](05-availability-in-numbers.md) · [Load balancers](../04-load-balancing-and-app-layer/01-load-balancers.md)
