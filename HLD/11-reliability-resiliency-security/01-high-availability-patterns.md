# High Availability Patterns — Stamps, Geodes, Multi-Region & Disaster Recovery

> **Roadmap node(s):** Reliability Patterns → High Availability (Deployment Stamps, Geodes, Health Endpoint Monitoring, Queue-Based Load Leveling, Leader Election, Throttling) · **Level:** Intermediate–Advanced · **Read time:** ~50 min
> **Prerequisites:** [Availability patterns](../02-cap-consistency-availability/04-availability-patterns.md), [Availability in numbers](../02-cap-consistency-availability/05-availability-in-numbers.md), [Replication](../05-databases/03-replication.md), [Load balancers](../04-load-balancing-and-app-layer/01-load-balancers.md)

## 1. TL;DR

- **High availability (HA)** = keep serving through failures of instances, zones, and whole regions. It's an engineering budget: each extra "nine" costs roughly 10× more effort and money.
- **Remove single points of failure at every layer** — redundancy + health detection + automatic failover + tested runbooks.
- **Deployment Stamps** (a.k.a. cells/pods/shards of the *whole stack*) cap the **blast radius** and scale linearly; **Geodes** make every region a full active replica so traffic can go anywhere.
- **Multi-region**: active-passive (simple, minutes of RTO) vs active-active (near-zero RTO, but you must solve data conflicts and global routing).
- **DR strategies** by cost vs RTO/RPO: *backup & restore* → *pilot light* → *warm standby* → *multi-site active-active*.
- **Health endpoint monitoring**, **QBLL**, **throttling** and **leader election** are the supporting patterns: detect, absorb, protect, coordinate.
- The "gotcha": failover that has never been tested **does not work**.

## 2. Why this matters in interviews

- "Design for 99.99 %" / "survive a region outage" appear in virtually every senior HLD round ([payment system](../13-case-studies/20-payment-system.md), [video streaming](../13-case-studies/13-video-streaming-youtube-netflix.md), [ride sharing](../13-case-studies/14-ride-sharing-uber.md), [distributed KV store](../13-case-studies/04-distributed-key-value-store.md)).
- Interviewers want you to **quantify** (nines, RTO/RPO, cost) and to know what *actually* limits availability: shared dependencies, deployments, config pushes, and humans — not just hardware.
- Frequently reported at: Amazon, Google, Netflix, Microsoft, Uber. *Implied by: availability patterns, replication, DNS/CDN topics.*

## 3. Core concepts (from first principles)

**Availability** = uptime / (uptime + downtime). `99.9 %` ≈ 8.77 h/year, `99.99 %` ≈ 52.6 min/year, `99.999 %` ≈ 5.26 min/year ([the maths and SLA/SLO/SLI](../02-cap-consistency-availability/05-availability-in-numbers.md)).

**Serial vs parallel**: components in series multiply (`0.999 × 0.999 = 0.998`); redundant components in parallel combine failure probabilities (`1 − (1−0.999)² = 0.999999`) — **if failures are independent**. Common-mode failures (same bad deploy, same config, same cloud control plane, same DNS provider) break independence — that is why *deployment stamps and regions are failure domains*.

**Failure domains** (smallest to largest): process → host → rack → AZ → region → provider → (global dependencies: DNS, identity, config). Design so each can fail without taking down the next one up.

**RTO / RPO**
- **RTO (Recovery Time Objective):** max tolerable time to restore service.
- **RPO (Recovery Point Objective):** max tolerable data loss, measured in time (e.g. 5 min of writes).
- Both are *business* decisions; engineering picks the cheapest design that meets them.

```mermaid
flowchart LR
    U["Users"] --> GD{"Global routing: Anycast / GeoDNS / Global LB"}
    GD --> R1["Region A (full stack)"]
    GD --> R2["Region B (full stack)"]
    R1 <-->|"async replication"| R2
    subgraph R1x["Region A: 3 AZs"]
      A1["AZ1"]; A2["AZ2"]; A3["AZ3"]
    end
```

| Pattern | Core idea | Primary benefit |
|---|---|---|
| Deployment Stamps | Replicate whole app+data stack as independent units | Blast-radius control, linear scale |
| Geodes | Every region active & equal; data geo-replicated | Low latency, region-failure tolerance |
| Health Endpoint Monitoring | Active checks drive routing/restart | Fast detection |
| Queue-Based Load Leveling | Queue buffers bursts | Absorb spikes, decouple |
| Leader Election | One coordinator via lease | Singleton work without SPOF |
| Throttling | Cap resource consumption | Stay alive under overload |

---

## Pattern 1: Deployment Stamps

**Problem.** One giant shared deployment serving all tenants/users has a **huge blast radius** (one bad deploy or noisy tenant hurts everyone), hits scaling ceilings (DB size, connection limits, cloud quotas), makes data-residency compliance hard, and is risky to upgrade.

**Solution.** Deploy **multiple independent copies ("stamps"/"cells"/"scale units") of the entire workload** — compute, cache, database, queues — each serving a **subset of tenants** (by tenant ID, geography or tier). A thin **global control plane/router** maps tenants to stamps. Stamps share nothing (no cross-stamp calls on the data path), are deployed identically from the same IaC, and are rolled out **one at a time** (canary stamp first).

**How it works.**

```mermaid
flowchart TB
    C["Clients"] --> RT["Global router: tenant -> stamp map (cached, highly available)"]
    RT --> S1["Stamp 1: LB + app + DB + cache (tenants A-F, 10k tenants)"]
    RT --> S2["Stamp 2: LB + app + DB + cache (tenants G-M)"]
    RT --> S3["Stamp 3 (EU): residency-bound tenants"]
    CP["Control plane: provisioning, tenant placement, deploy orchestration"] -.-> S1 & S2 & S3
```

Key design points: **capacity per stamp is fixed and tested** (e.g. 5,000 tenants / 2 TB / 20k QPS), you add stamps instead of growing them; a blast radius of `1/N` of tenants; **tenant migration** between stamps for rebalancing; staged deploys ("ring deployments": canary stamp → 5 % → 25 % → 100 %); per-stamp SLO dashboards.

**When to use.** Multi-tenant SaaS; compliance/data residency; very large scale where a single deployment hits limits; limiting blast radius for high-SLA customers; noisy-neighbour isolation.
**When NOT to use.** Small apps (operational overhead of N stamps); workloads needing **cross-tenant queries** on the hot path (e.g. a social graph where everyone interacts — stamps by user would require cross-stamp calls); teams without strong IaC/automation (stamp sprawl and drift is painful).

**Real-world example.** **AWS cell-based architecture** (Route 53 data plane, DynamoDB, Amazon's "static stability" and shuffle sharding in the Builders' Library); Slack's cell-based architecture ("cells" per AZ, post-2022 outage work); Salesforce "instances/pods" (na1, eu5…); Microsoft Azure DevOps/"scale units"; Shopify "pods"; Atlassian's per-region "shards"; Stripe's isolated pods/cells.

**Code sketch** (runnable tenant → stamp placement with consistent lookup, capacity-aware assignment):

```python
import hashlib

class StampDirectory:
    """Control-plane map. New tenants go to the least-loaded stamp with capacity; existing tenants are sticky."""
    def __init__(self, stamps, capacity): self.cap, self.load, self.map = capacity, {s: 0 for s in stamps}, {}
    def place(self, tenant, region=None):
        if tenant in self.map: return self.map[tenant]
        candidates = [s for s, n in self.load.items() if n < self.cap and (region is None or s.startswith(region))]
        if not candidates: raise RuntimeError("all stamps full -> provision a new stamp")
        s = min(candidates, key=lambda x: self.load[x]); self.map[tenant] = s; self.load[s] += 1; return s
    def add_stamp(self, name): self.load[name] = 0

if __name__ == "__main__":
    d = StampDirectory(["us-1", "us-2", "eu-1"], capacity=3)
    for t in ["acme", "globex", "initech", "umbrella", "hooli"]: print(t, "->", d.place(t, region="us"))
    print("EU tenant ->", d.place("gdpr-corp", region="eu"))
    print("sticky:", d.place("acme"))
    try:
        for t in ["t1", "t2", "t3"]: d.place(t, region="us")
    except RuntimeError as e: print("capacity:", e)
    d.add_stamp("us-3"); print("after adding stamp:", d.place("t3", region="us"))
```

**Config sketch** (Terraform module instantiated per stamp):

```hcl
variable "stamps" { default = { "us-1" = "us-east-1", "us-2" = "us-east-1", "eu-1" = "eu-west-1" } }
module "stamp" {
  for_each = var.stamps
  source   = "./modules/app-stack"          # VPC + EKS + RDS + Redis + SQS, identical per stamp
  name     = each.key
  region   = each.value
  # deploy ring: canary stamp first (tag ring=0), then ring=1, ring=2 via CI pipeline
}
```

**Interview questions.**
- *Stamps vs sharding?* Sharding partitions **data**; stamps partition the **entire stack** (compute + data + dependencies), giving fault isolation, not just capacity.
- *What stays global?* Only the thin control plane (router, tenant directory, billing, identity) — keep it small, simple, static-stable (cached, no dependency on it for the data path).
- *How do you deploy safely?* Ring/canary deploys stamp by stamp with automated rollback on SLO breach; if a bad version hits stamp 1, only ~1/N of customers are affected.

---

## Pattern 2: Geodes

**Problem.** Users are global. A single-region deployment adds 150–300 ms of latency for far-away users and is a **regional single point of failure**. Traditional primary-region + passive DR region wastes capacity and has painful, error-prone failover.

**Solution.** Deploy a **"geode"** — a self-sufficient, identical backend unit — **in every region** with **all geodes active**, serving local users. A **global routing layer** (Anycast/GeoDNS/Global LB) sends users to the nearest healthy geode, and a **geo-distributed data store** replicates data between geodes (multi-primary / multi-leader or globally-replicated store). If one geode fails, traffic shifts to another with no "failover event" — all regions already serve traffic.

**How it works.**

```mermaid
flowchart TB
    U1["User (Mumbai)"] --> GLB["Global LB / Anycast / GeoDNS"]
    U2["User (Frankfurt)"] --> GLB
    U3["User (Virginia)"] --> GLB
    GLB --> G1["Geode: ap-south (stateless app + local data replica)"]
    GLB --> G2["Geode: eu-west"]
    GLB --> G3["Geode: us-east"]
    G1 <-->|"multi-region replication"| G2
    G2 <-->|"multi-region replication"| G3
    G1 <--> G3
```

Hard parts: **data replication and conflicts** (last-write-wins, CRDTs, per-entity home region, vector clocks — see [CRDTs & quorum](../12-distributed-systems-advanced/06-gossip-quorum-crdt-and-cdc.md), [consistency patterns](../02-cap-consistency-availability/03-consistency-patterns.md)), **cross-region latency** for strongly consistent operations (consensus across regions costs 50–200 ms RTT — [Raft/Paxos](../12-distributed-systems-advanced/01-consensus-paxos-raft.md)), **cost** of N full regions, and **data sovereignty** (some data must stay in-region).

**When to use.** Global user base needing low latency; very high availability (region outage tolerance, e.g. 99.99 %+); read-heavy or conflict-tolerant data (profiles, catalog, sessions, feeds); services designed stateless with replicated state.
**When NOT to use.** Strong consistency/transactional workloads that can't tolerate conflicts or multi-region write latency (payments ledger often uses single-writer home region per account); small user base in one geography; teams unable to operate multi-region data (conflict handling, debugging).

**Real-world example.** **Netflix** (active-active across 3 AWS regions with regional evacuation drills — "Chaos Kong"); **Amazon DynamoDB Global Tables** (multi-region multi-writer, last-writer-wins); **Google Spanner** (globally consistent via TrueTime, paxos groups with leaders near writers); **CockroachDB** (geo-partitioned, `REGIONAL BY ROW`); **Azure Cosmos DB** (multi-region writes, 5 consistency levels); Cassandra multi-DC with `LOCAL_QUORUM`; Cloudflare Durable Objects (single home per object); Fly.io.

**Config sketch** (CockroachDB multi-region table with home region by row; Route 53 latency routing with health checks is shown in the multi-region section below):

```sql
ALTER DATABASE app PRIMARY REGION "us-east1";
ALTER DATABASE app ADD REGION "europe-west1"; ALTER DATABASE app ADD REGION "asia-south1";
ALTER DATABASE app SURVIVE REGION FAILURE;
ALTER TABLE users SET LOCALITY REGIONAL BY ROW;      -- each row's leaseholder lives near its home region
```

**Interview questions.**
- *Geodes vs stamps?* Stamps = independent isolated copies each owning a *subset of tenants* (isolation, scale). Geodes = identical *replicas of the same dataset* in each region (latency, regional resilience). They compose: geode-per-region, each region containing stamps.
- *How do you handle conflicting writes in two regions?* Prefer **partitioning by home region** so one entity has one writer; else LWW with hybrid logical clocks, CRDTs, or domain merge rules; otherwise route writes for that entity to its home region.
- *What happens during a partition between regions?* AP systems keep serving both sides and reconcile later; CP systems stop serving minority-side writes ([CAP/PACELC](../02-cap-consistency-availability/01-cap-theorem.md)).

---

## Pattern 3: Health Endpoint Monitoring

**Problem.** Failures are detected by users (angry tweets) instead of the platform. Open TCP ports don't prove an instance can serve requests; you need continuous, automated verification that drives **routing and recovery**. *(Resiliency angle with liveness/readiness separation and Kubernetes probes is covered in [Resiliency → Health Endpoint Monitoring](02-resiliency-patterns.md#pattern-4-health-endpoint-monitoring); observability angle in [health monitoring](../09-monitoring/01-health-availability-performance-monitoring.md).)*

**Solution.** Each service exposes a **health endpoint** that runs **functional checks** (can I reach my DB/cache/queue? is disk OK? is the cert valid?) and returns an HTTP status (200/503) plus optional JSON detail. External **probers** — load balancers, DNS health checks, orchestrators, third-party synthetic monitors from *multiple locations* — poll it, and act: stop routing, restart, fail over to another region, page on-call. For **HA** the important extensions are: multi-location probing (avoid false positives from the prober's own network), **hysteresis** (N consecutive failures/successes before flipping), and *synthetic transactions* that exercise real user journeys.

**How it works.**

```mermaid
sequenceDiagram
    participant P as Prober (multi-region, Route 53 / ALB / Pingdom)
    participant A as App instance
    participant DB as Database
    participant CM as Routing / alerting
    loop every 10s
      P->>A: GET /health/ready
      A->>DB: SELECT 1 (timeout 200ms, cached 5s)
      DB-->>A: ok
      A-->>P: 200 {db: ok, cache: ok}
    end
    P->>A: GET /health/ready
    A--xP: 503 {db: timeout}
    Note over P: 3 consecutive failures (hysteresis)
    P->>CM: mark unhealthy: remove from rotation, page if region-wide
```

**When to use.** Every production service behind an LB/orchestrator; DNS/global failover decisions; canary analysis during deployments (health of new stamp).
**When NOT to use / caveats.** Never make checks so deep that a minor optional dependency outage marks every instance unhealthy (**cascading unreadiness**); checks must be cheap, time-bounded, rate-limited, protected from outsiders (don't leak internals); beware **flapping** (use thresholds/hysteresis); for global failover prefer *aggregated* health (e.g. "error-rate and synthetic success in region") over a single instance probe.

**Real-world example.** AWS ALB/NLB target-group health checks, Route 53 health checks + failover/latency records and *calculated* health checks; Azure Traffic Manager endpoint monitoring; Kubernetes probes; Envoy active health checks + outlier detection; Consul/Eureka; Google Cloud health checks.

**Code (runnable)** — health endpoint with per-dependency timeouts and cached results, using only the standard library:

```python
import json, threading, time, urllib.request, urllib.error
from concurrent.futures import ThreadPoolExecutor, TimeoutError as FutTimeout
from http.server import BaseHTTPRequestHandler, HTTPServer

DEPENDENCIES = {                                           # name -> (check fn, critical?)
    "database": (lambda: True, True),
    "cache": (lambda: (_ for _ in ()).throw(ConnectionError("redis down")), False),   # optional dep fails
}
_cache, _lock, _pool = {}, threading.Lock(), ThreadPoolExecutor(max_workers=4)

def run_check(name, fn, timeout=0.2, ttl=5.0):
    with _lock:
        hit = _cache.get(name)
        if hit and time.monotonic() - hit[0] < ttl: return hit[1]          # cached: don't hammer deps
    try: _pool.submit(fn).result(timeout=timeout); res = "ok"
    except FutTimeout: res = "timeout"
    except Exception as e: res = f"error: {e}"
    with _lock: _cache[name] = (time.monotonic(), res)
    return res

def readiness():
    results = {n: run_check(n, fn) for n, (fn, _) in DEPENDENCIES.items()}
    critical_ok = all(results[n] == "ok" for n, (_, crit) in DEPENDENCIES.items() if crit)
    return (200 if critical_ok else 503), {"status": "ready" if critical_ok else "unready", "checks": results}

class H(BaseHTTPRequestHandler):
    def do_GET(self):
        if self.path == "/health/live": code, body = 200, {"status": "alive"}     # shallow: process responds
        elif self.path == "/health/ready": code, body = readiness()               # deep: critical deps only
        else: code, body = 404, {}
        self.send_response(code); self.send_header("Content-Type", "application/json"); self.end_headers()
        self.wfile.write(json.dumps(body).encode())
    def log_message(self, *a): pass

if __name__ == "__main__":
    srv = HTTPServer(("127.0.0.1", 0), H); port = srv.server_address[1]
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    for path in ("/health/live", "/health/ready"):
        r = urllib.request.urlopen(f"http://127.0.0.1:{port}{path}"); print(path, r.status, r.read().decode())
    DEPENDENCIES["database"] = (lambda: time.sleep(1), True); _cache.clear()      # simulate DB hang
    try: urllib.request.urlopen(f"http://127.0.0.1:{port}/health/ready")
    except urllib.error.HTTPError as e: print("/health/ready", e.code, e.read().decode())
    srv.shutdown(); srv.server_close(); _pool.shutdown(wait=False)
```

**Config sketch** (Route 53 health-checked failover):

```hcl
resource "aws_route53_health_check" "primary" {
  fqdn = "api.us-east-1.example.com"  port = 443  type = "HTTPS"  resource_path = "/health/ready"
  failure_threshold = 3  request_interval = 10  regions = ["us-west-1","eu-west-1","ap-southeast-1"]   # multi-location probing
}
resource "aws_route53_record" "api_primary" {
  zone_id = var.zone  name = "api.example.com"  type = "A"  set_identifier = "primary"
  failover_routing_policy { type = "PRIMARY" }  health_check_id = aws_route53_health_check.primary.id
  alias { name = aws_lb.us.dns_name  zone_id = aws_lb.us.zone_id  evaluate_target_health = true }
}
```

**Interview questions.**
- *What should a health endpoint check?* Only what's needed to serve (critical deps, with short timeouts, cached); separate liveness (restart) from readiness (routing).
- *How do you avoid false failovers?* Multi-region probers + quorum of failing probers, consecutive-failure thresholds, TTL-aware DNS expectations, human approval for region-wide failover where split-brain is costly.
- *Why can DNS-based failover be slow?* TTL caching by resolvers/clients (some ignore TTL); use low TTL (30–60 s) or Anycast/global LB for faster convergence ([DNS](../03-networking-dns-cdn/01-domain-name-system.md)).

---

## Pattern 4: Queue-Based Load Leveling

**Problem.** Bursty traffic overloads backends sized for average load; availability suffers when the backend falls over (timeouts, retry storms) even though total daily load is modest. Sizing for peak is wasteful.

**Solution.** **Decouple with a durable queue**: producers publish quickly, consumers process at a steady rate; if the consumer fleet or database is briefly unavailable, messages wait instead of failing. For **availability**, QBLL turns a synchronous *hard* dependency into an asynchronous *soft* one: the front end stays up (accepting and acknowledging work) even when back-end processing is degraded. (Sizing maths, runnable simulation, interview Q&A: [Messaging → QBLL](../10-cloud-design-patterns/03-messaging-patterns.md#pattern-7-queue-based-load-leveling-qbll). Failure-handling view: [Resiliency → QBLL](02-resiliency-patterns.md#pattern-6-queue-based-load-leveling-qbll).)

**How it works.**

```mermaid
flowchart LR
    FE["Front end (always up)"] -->|"enqueue + 202"| Q[["Multi-AZ replicated queue"]]
    Q --> W1["Consumer AZ-a"] & W2["Consumer AZ-b"]
    W1 & W2 --> DB[("DB (Multi-AZ)")]
    Q -. "queue age > 5 min alarm / scale consumers (KEDA)" .-> OPS["Autoscaler / on-call"]
```

HA considerations: queue must itself be **multi-AZ and durable** (SQS/Kinesis/Kafka with RF=3, `min.insync.replicas=2`, `acks=all`); consumers spread across AZs; **DLQ** for poison messages; capacity planning for a *recovery backlog* (after a 30-minute outage at 2k msg/s = 3.6 M messages to drain on top of live traffic — consumers need headroom ≥ 2× or the backlog never clears).

**When to use.** Spiky or non-interactive writes; protecting databases; absorbing partial outages of downstream systems; cross-region buffering.
**When NOT to use.** Synchronous low-latency answers are required; sustained overload (queue grows forever); strictly ordered workloads with high fan-out unless you partition (sequential convoy).

**Real-world example.** SQS in front of DB writers; Kafka as durable ingest buffer (LinkedIn, Uber); Azure Service Bus; Google Pub/Sub; order intake queues for flash sales; email/SMS pipelines.

**Config sketch** (SQS + DLQ + autoscaling consumers on queue length with KEDA):

```yaml
apiVersion: keda.sh/v1alpha1
kind: ScaledObject
metadata: {name: order-writer}
spec:
  scaleTargetRef: {name: order-writer}
  minReplicaCount: 3                  # spread across 3 AZs via topologySpreadConstraints
  maxReplicaCount: 60
  triggers:
  - type: aws-sqs-queue
    metadata: {queueURL: https://sqs.us-east-1.amazonaws.com/123/orders, queueLength: "100", awsRegion: us-east-1}
```

**Interview questions.**
- *Is a queue itself a SPOF?* It's a managed, replicated dependency — use multi-AZ brokers; for cross-region resilience replicate (MirrorMaker 2 / SQS per region) and accept duplicates.
- *Backlog after outage?* Plan drain rate; consumers need headroom; protect backend with rate-limited drain (**don't** unleash the backlog at full speed and re-crash the DB).
- *Autoscale metric?* Backlog per consumer / age of oldest message, not CPU.

---

## Pattern 5: Leader Election

**Problem.** Replicated components need **exactly one** coordinator at a time (DB primary, scheduler, shard owner), and failover must be automatic. A statically assigned leader is a SPOF; two leaders (split brain) corrupt data.

**Solution.** Use **leases with TTL in a quorum-based store** (etcd/ZooKeeper/Consul/DynamoDB) or a consensus protocol (Raft/Paxos) so that at most one node holds leadership; followers watch and take over when the lease lapses; **fencing tokens** reject stale leaders. *Brief here — full pattern and runnable fencing code: [Leader Election](../10-cloud-design-patterns/01-design-and-implementation-patterns.md#pattern-9-leader-election); consensus deep dive: [Paxos & Raft](../12-distributed-systems-advanced/01-consensus-paxos-raft.md).*

**How it works.**

```mermaid
flowchart LR
    subgraph Quorum["etcd / ZK quorum (3 or 5 nodes across AZs)"]
      E1["node1"]; E2["node2"]; E3["node3"]
    end
    N1["Leader (lease TTL 15s)"] -->|"renew"| Quorum
    N2["Follower"] -->|"watch"| Quorum
    N3["Follower"] -->|"watch"| Quorum
```

HA numbers: **failover time ≈ lease TTL + election + warm-up** (typically 10–30 s for app-level leaders; 1–10 s for Raft-based stores with election timeouts of 150–500 ms plus leader-lease). Quorum rules: a cluster of `2f+1` nodes tolerates `f` failures (3 nodes → 1, 5 nodes → 2); place nodes in ≥3 AZs, because 2 AZs cannot form a majority after one fails.

**When to use.** Primary-replica databases (Patroni on etcd for PostgreSQL), job schedulers, partition ownership, single-writer queues. **When NOT:** if idempotent parallel workers will do ([competing consumers](../10-cloud-design-patterns/03-messaging-patterns.md#pattern-4-competing-consumers)) or a managed service exists.

**Real-world example.** **Patroni + etcd** for PostgreSQL HA; Kubernetes controllers; Kafka KRaft; MongoDB replica-set elections; Redis Sentinel; Elasticsearch/OpenSearch master election; Orchestrator for MySQL.

**Config sketch** (Patroni leader key TTL):

```yaml
scope: pg-prod
etcd3: {hosts: etcd-a:2379,etcd-b:2379,etcd-c:2379}
bootstrap:
  dcs:
    ttl: 30            # leader lease
    loop_wait: 10      # renewal period
    retry_timeout: 10
    maximum_lag_on_failover: 1048576   # bytes of WAL a replica may lag and still be promoted (bounds RPO)
    synchronous_mode: false
```

**Interview questions.**
- *Why three AZs and an odd number of nodes?* Majority quorum: 3 nodes tolerate 1 failure, 2 nodes tolerate none (and even counts waste capacity); with 3 AZs one AZ failure still leaves a majority.
- *What bounds data loss on DB leader failover?* Replication mode: async = RPO > 0 (replica lag), sync = RPO 0 with write latency/availability cost; Patroni's `maximum_lag_on_failover`.
- *How avoid split brain?* Quorum + leases + fencing (STONITH, token), and deny writes when lease can't be renewed.

---

## Pattern 6: Throttling

**Problem.** Load exceeds capacity — viral event, buggy client in a loop, a tenant running a bulk import, or failover shifting a whole region's traffic onto the survivors. Without limits, latency explodes, queues fill, and the service becomes **unavailable for everyone**.

**Solution.** **Control resource consumption** by admitting only what the system can serve: per-client/tenant **rate limits and quotas**, **concurrency limits**, **priority-based load shedding** (drop non-critical work first), **graceful degradation** (disable expensive features), and **queue-then-delay** (defer non-urgent work). Return **429/503 with `Retry-After`**. Throttling is how you stay **statically stable** during a failover: when region A fails and region B suddenly gets 2× traffic, throttling and shedding protect B from collapse. *(Token-bucket implementation: [Resiliency → Throttling and Token Bucket](02-resiliency-patterns.md#pattern-9-throttling-and-token-bucket); full limiter design: [rate limiter case study](../13-case-studies/03-rate-limiter.md).)*

**How it works.**

```mermaid
flowchart LR
    R["Requests"] --> CL{"Classify: tenant, priority, cost"}
    CL --> RL{"Per-tenant quota OK?"}
    RL -->|"no"| R429["429 + Retry-After"]
    RL -->|"yes"| AD{"System load > threshold?"}
    AD -->|"load > 80%: shed LOW"| SH["503 shed (low priority)"]
    AD -->|"load > 95%: shed NORMAL"| SH
    AD -->|"ok / CRITICAL always admitted"| SVC["Service"]
    SVC -. "latency, queue depth, CPU" .-> AD
```

**When to use.** Public/multi-tenant APIs; protecting shared resources; capacity planning for N+1/regional failover; when autoscaling is slower than the spike (minutes vs seconds).
**When NOT to use.** As a replacement for capacity; with limits so strict legitimate use is blocked; when clients retry immediately on 429 (amplification) — enforce backoff via `Retry-After` and client libraries.

**Real-world example.** AWS API Gateway throttling & usage plans, DynamoDB provisioned/on-demand throttling with burst capacity, Stripe rate limiters + "load shedders" (critical vs non-critical), Google SRE criticality levels (CRITICAL_PLUS…SHEDDABLE), Netflix **concurrency-limits** (adaptive, TCP-Vegas-inspired), Envoy adaptive concurrency filter, Linux `tc`.

**Code (runnable)** — priority-based load shedding keyed to utilisation (admission control):

```python
import random

PRIORITY = {"critical": 0, "normal": 1, "low": 2}
SHED_ABOVE = {"low": 0.70, "normal": 0.90, "critical": 1.01}      # utilisation at which each class is rejected

class AdmissionController:
    def __init__(self, capacity): self.capacity, self.in_flight = capacity, 0
    def utilisation(self): return self.in_flight / self.capacity
    def admit(self, klass):
        if self.utilisation() >= SHED_ABOVE[klass]: return False   # shed this class first
        self.in_flight += 1; return True
    def done(self): self.in_flight -= 1

if __name__ == "__main__":
    ac, rng = AdmissionController(capacity=100), random.Random(3)
    stats = {k: [0, 0] for k in PRIORITY}                           # [admitted, shed]
    for step in range(2000):                                       # overload: arrivals outpace completions
        klass = rng.choices(list(PRIORITY), weights=[10, 50, 40])[0]
        stats[klass][0 if ac.admit(klass) else 1] += 1
        if step % 3 == 0 and ac.in_flight: ac.done()               # service completes 1 per 3 arrivals
    for k, (ok, shed) in stats.items(): print(f"{k:>8}: admitted={ok:4d} shed={shed:4d}  ({shed/(ok+shed):.0%} shed)")
```

**Interview questions.**
- *Throttling vs back pressure vs load shedding?* Throttling = enforce limits by client/policy; back pressure = signal slowdown *upstream* via bounded buffers/credits ([back pressure](../07-asynchronism/03-back-pressure.md)); load shedding = drop work by priority when overloaded.
- *Why prefer shedding at the edge?* Rejecting early costs microseconds, while accepting then timing out wastes resources and causes retries (goodput collapse).
- *How does throttling help failover?* After a region loss the survivors get 100 % + extra load; pre-set quotas and shedding keep the most important traffic within capacity while autoscaling catches up.

---

## Multi-region architecture: active-passive vs active-active

Two regions are the minimum to survive a regional outage; three or more also gives quorum for consensus-based stores and survives one region loss while still having a majority.

```mermaid
flowchart TB
    subgraph AP["Active-Passive"]
      GA["DNS / Global LB"] -->|"100% traffic"| PA["Region A (active)"]
      PA -->|"async replication (RPO > 0)"| PB["Region B (standby: cold/warm)"]
      GA -. "failover: promote B, shift DNS" .-> PB
    end
    subgraph AA["Active-Active"]
      GB["Global LB (latency routing)"] -->|"50%"| AA1["Region A"]
      GB -->|"50%"| AA2["Region B"]
      AA1 <-->|"multi-writer replication + conflict resolution"| AA2
    end
```

| Dimension | Active-passive | Active-active |
|---|---|---|
| Traffic | All to primary; secondary idle (or read-only) | Both serve users |
| RTO | Minutes (detect + promote + DNS) | Seconds–near-zero (just reroute) |
| RPO | Replication lag (async: seconds–minutes); 0 if sync (latency!) | Near 0 per region but conflict risk |
| Capacity | Secondary can be small (but must scale on failover) | Each region needs headroom (e.g. 2 regions → each sized to take ≥100 % or throttle) |
| Data complexity | Single writer — simple | Multi-writer — conflicts, CRDTs, home-region routing |
| Cost | ~1.2–2× | ~2×+ (and engineering cost) |
| Testing | Failover rarely exercised → risky | Continuously exercised |
| Latency to users | Far users pay RTT | Nearest region |

**Capacity math for active-active:** with `N` regions, to survive loss of one each region must handle `1/(N−1)` of global peak → N=2 requires each to hold 100 % (or accept degradation via throttling); N=3 requires 50 % each (≈ 150 % total provisioned); N=4 → 33 % each (133 % total). *More regions reduce the failover headroom cost* but increase operational and replication complexity.

**Routing options.** **Anycast / Global Accelerator / Cloudflare** (BGP-based; failover in seconds, no DNS caching issue), **GeoDNS / latency-based DNS** (TTL-limited, 30–300 s effective), **client-side retry across regional endpoints** (mobile SDKs), **global L7 LBs** (GCP Global LB). Keep a **static-stability** property: the data plane must keep running on the last-known config if the control plane (DNS provider, config service, IdP) is unavailable.

**Data strategies in active-active**
1. **Home region per entity** (user pinned to a region; others forward) — simplest and strongest; failover re-homes users.
2. **Multi-leader with LWW/HLC** (DynamoDB Global Tables, Cosmos) — easy, risk of lost updates; fine for profiles/settings, wrong for counters/balances.
3. **CRDTs/mergeable data types** — counters, sets, collaborative docs.
4. **Consensus across regions** (Spanner/CockroachDB) — strong consistency, write latency = cross-region RTT quorum (e.g. us-east↔eu-west ≈ 70–90 ms).
5. **Event sourcing + async replication** with deterministic reconciliation.

**Common failure story:** shared global dependency (a DNS provider, a single IdP, a global config store, a shared "us-east-1" control plane) takes down "independent" regions simultaneously. Audit **global dependencies** and make them static-stable.

---

## Disaster recovery strategies: RTO and RPO

*(AWS Well-Architected "Disaster Recovery of Workloads on AWS" whitepaper defines the four standard strategies.)*

```mermaid
flowchart LR
    BR["Backup & Restore (RPO hours, RTO 24h+)"] --> PL["Pilot Light (RPO minutes, RTO 10s of min)"]
    PL --> WS["Warm Standby (RPO seconds, RTO minutes)"]
    WS --> AA["Multi-site Active-Active (RPO ~0, RTO ~0-minutes)"]
```

| Strategy | What runs in DR region | Typical RPO | Typical RTO | Cost (relative to prod) | Failover steps |
|---|---|---|---|---|---|
| **Backup & restore** | Nothing; backups copied cross-region (S3 CRR, snapshots) | Hours (backup interval) | Hours to a day+ (provision infra, restore data) | ~1.05× | Provision IaC → restore DB/snapshots → deploy → switch DNS |
| **Pilot light** | Data layer replicating continuously (e.g. Aurora cross-region replica); app servers **off** (AMIs/images ready) | Seconds–minutes | Tens of minutes (start/scale compute, promote DB) | ~1.1–1.3× | Promote DB → scale up pre-defined stacks → DNS |
| **Warm standby** | Full stack running at **reduced capacity**, continuously updated | Seconds–minutes | Minutes (scale out + switch) | ~1.3–1.6× | Scale up → switch traffic |
| **Multi-site active-active** | Full production capacity in both, both serving traffic | Near zero (sync/async w/ conflict mgmt) | Seconds–minutes (traffic shift) | ~2× + eng | Remove failed region from routing |

Rules of thumb: pick strategy per **tier** of workload (payments: warm standby/active-active; internal reports: backup & restore); **RPO is limited by replication mode and backup frequency**; **RTO is limited by detection time + decision time + provisioning + data promotion + DNS/cache propagation + warm-up (caches, connection pools, JIT)** — compute each term explicitly.

**RTO budget example (warm standby):** detect 2 min (3×30 s failed health checks) + decide 3 min (automated, or human approval) + promote DB 2 min + scale compute 5 min + DNS/TTL 1 min + cache warm 2 min = **~15 min**. To hit a 5-min RTO you must automate decision, pre-scale, use Anycast/low TTL, and keep caches warm — i.e. move toward active-active.

**DR essentials**
- **Backups aren't DR until restored.** Test restores regularly; use immutability (S3 Object Lock, Vault Lock) against ransomware; separate account/credentials for the backup vault.
- **Failover is a decision.** Define triggers, owners, and whether automatic. Automatic failover risks flapping/split-brain on false positives; manual is slower but safer — many orgs automate infra steps but require a human "go".
- **Failback** (returning to the primary) is a second migration: reverse replication, reconcile writes made in DR, then cut back — plan it.
- **Data consistency checks** after failover: replicas may lack the last N seconds of writes (RPO); decide on reconciliation (replay queue, event log, customer comms).
- **DR drills / game days**: simulate region loss quarterly (Netflix Chaos Kong; AWS Fault Injection Service; Azure Chaos Studio); measure *actual* RTO/RPO.
- **Dependencies in the DR region**: secrets, certs, IAM, feature flags, container registries, DNS zone, third-party allowlists (IP ranges!) — the classic reason DR fails.

**Config sketch** (Aurora global DB cross-region replica for pilot light; failover with `failover-global-cluster`):

```bash
aws rds create-global-cluster --global-cluster-identifier app-global --source-db-cluster-identifier arn:aws:rds:us-east-1:123:cluster:app
aws rds create-db-cluster --region us-west-2 --db-cluster-identifier app-dr --global-cluster-identifier app-global --engine aurora-postgresql
# during DR (managed planned failover; for outages use --allow-data-loss / detach+promote):
aws rds failover-global-cluster --global-cluster-identifier app-global --target-db-cluster-identifier arn:aws:rds:us-west-2:123:cluster:app-dr
```

---

## 7. Trade-offs & decision guide

| Need | Choice | Trade-off |
|---|---|---|
| Contain blast radius, scale multi-tenant | Deployment stamps/cells | N× operational surface, tenant placement logic |
| Global low latency + region tolerance | Geodes / active-active | Data conflicts, 2×+ cost |
| Cheap DR, hours OK | Backup & restore | Long RTO, restore never tested = risk |
| Moderate RTO at moderate cost | Pilot light / warm standby | Scale-up time, drift between regions |
| Near-zero RTO | Active-active | Complexity |
| Absorb bursts | QBLL | Latency, backlog |
| Survive overload | Throttling + shedding | Some users rejected |
| Singleton coordinator | Leader election | Failover time, split-brain risk |

| Target availability | Allowed downtime/yr | Typical architecture |
|---|---|---|
| 99.9 % | 8.8 h | Single region, multi-AZ, automated failover |
| 99.95 % | 4.4 h | + health checks, tested runbooks, backups |
| 99.99 % | 52 min | Multi-AZ everything + warm standby/active-passive region, automated deploy safety |
| 99.999 % | 5.3 min | Active-active multi-region, cells, no global SPOF; extremely disciplined ops |

**Honest note:** most outages come from **changes** (deploys, config, schema migrations, certificate expiry) rather than hardware. Spend as much on safe-deploy practices (canaries, ring/stamp rollouts, feature flags, fast rollback) as on redundancy.

## 8. Common pitfalls & anti-patterns

- ❌ **Untested failover** ("DR region exists on a slide"); stale AMIs/IaC drift; missing secrets/quotas in the DR region.
- ❌ **Shared global dependency** (one DNS provider, IdP, config store) defeating multi-region.
- ❌ **Active-active without a conflict strategy** → silent data loss with LWW.
- ❌ **Insufficient failover capacity**: survivor region can't take 2× traffic; no throttling.
- ❌ **Health checks that are too deep/too shallow**; false-positive failovers; flapping without hysteresis.
- ❌ **DNS failover with long TTLs**; clients ignoring TTL.
- ❌ **Even number of consensus nodes / two-AZ quorum** → no majority after one failure.
- ❌ **Backup without restore tests**; backups in the same account/region/credentials as prod.
- ❌ **Deploying to all stamps/regions at once.**
- ❌ **Believing nines are additive**: serial dependencies multiply (5 services × 99.9 % = 99.5 %).

## 9. Interview question bank

| # | Question | Level | Where it shows up | What a strong answer covers |
|---|---|---|---|---|
| 1 | Define RTO and RPO. How do they drive design? | Beginner | DR | Definitions, business tiers, cost vs strategy |
| 2 | Name the four AWS DR strategies | Beginner | DR | Backup-restore, pilot light, warm standby, active-active + RTO/RPO/cost |
| 3 | Active-passive vs active-active? | Intermediate | Multi-region | Table: RTO, data conflicts, capacity, cost |
| 4 | How do you design for 99.99 %? | Intermediate | Any HLD | Nines math, redundancy, safe deploys, no global SPOF |
| 5 | What are deployment stamps/cells? Why? | Intermediate | SaaS design | Blast radius, tenant routing, ring deploys |
| 6 | Stamps vs sharding vs geodes | Advanced | Architecture | Scope of replication, goals, composition |
| 7 | How do you handle write conflicts across regions? | Advanced | Global design | Home region, LWW/HLC, CRDT, consensus |
| 8 | Region goes down — walk me through failover | Intermediate | Ops/SRE | Detect, decide, promote, route, verify, failback |
| 9 | How do you size capacity for N-region active-active? | Advanced | Capacity | 1/(N−1) rule, throttling, autoscale lag |
| 10 | Design health checks for a global service | Intermediate | Monitoring | Liveness vs readiness, multi-location, hysteresis |
| 11 | DNS vs Anycast failover | Intermediate | Networking | TTL, caching, BGP, convergence |
| 12 | Why 3 AZs / odd quorum? | Intermediate | Consensus | Majority, 2f+1 |
| 13 | After failover you find 30 s of data missing | Advanced | DR | RPO, async replication, reconciliation, sync trade-off |
| 14 | How do you absorb a 10× spike? | Intermediate | Capacity | QBLL, throttling/shedding, autoscale, priority |
| 15 | What kills availability most in practice? | Intermediate | SRE | Changes/deploys, config, dependencies, humans |
| 16 | How would you test your DR plan? | Intermediate | Reliability | Game days, chaos, restore drills, metrics |
| 17 | Backups vs replication — difference? | Beginner | Data | Replication copies corruption/deletes; backups give point-in-time |
| 18 | Leader election and failover time budget | Advanced | HA | Lease TTL, quorum, fencing |

## 10. Worked answers

### Q: Design a payment API for 99.99 % availability across two regions with RPO ≈ 0 for committed payments.

**Model answer.**
1. **Target math**: 99.99 % = 52.6 min/yr → region failure must be handled in minutes; no manual heroics; deploys must not cause > a few minutes of downtime per year.
2. **Architecture**: active-active compute in 2+ regions behind Anycast/global LB; each region multi-AZ. Stateless services; state in a store that supports **synchronous replication** for the ledger.
3. **Data and RPO ≈ 0**: payments ledger needs strong consistency — either (a) *single-writer home region per account/merchant* with **synchronous** replication to a second region (adds ~RTT ≈ 60–90 ms to writes; acceptable for payments), or (b) a consensus DB (Spanner/CockroachDB, 3 regions so a majority survives). Idempotency keys stored in the same transaction so retries after failover are safe.
4. **Failover**: health checks (multi-location, 3 failures) drive routing away from an unhealthy region; for DB leader loss, quorum elects a new leader in seconds; RTO ≈ 1–2 min. Region-level failover for the *writer home* is automatic for consensus DBs; for home-region designs use a runbook with automation + human approval.
5. **Capacity**: with 3 regions, each sized ≥ 50 % of global peak; with 2 regions each at 100 % or throttle non-critical (reports, webhooks) first — critical payment API gets priority.
6. **Overload & bursts**: QBLL for non-critical (webhooks, notifications), throttling per merchant, shedding of low-priority.
7. **Deploys**: stamps/cells + ring deploy; schema changes expand/contract; feature flags; automatic rollback on SLO burn.
8. **Verification**: quarterly region-evacuation game day, measure actual RTO/RPO; backups with PITR (protects against logical corruption that replication copies).
9. **Trade-offs I'd call out**: sync cross-region commits cost latency; availability vs consistency under partition (CP for ledger → minority side refuses writes).

**Follow-ups.** *What if both regions can't talk to each other (partition)?* CP: keep the side with majority (3rd region/witness) writable; the other returns errors or queues requests for later (async request-reply). *Can you get RPO 0 without sync replication?* No — async replication means up to lag-seconds of loss; mitigations: durable queues of intent, client retries with idempotency keys, reconciliation with PSPs.

### Q: Your company runs in one region with a DB primary + replica. Propose a DR plan with a 15-minute RTO and 1-minute RPO on a budget.

**Model answer.** Candidates: **warm standby** (RTO ≈ 5–15 min, RPO seconds) fits; pilot light is borderline (scale-up and testing might exceed 15 min); backup & restore fails both.
- **Data**: cross-region async replica (Aurora Global DB: lag typically < 1 s; or PostgreSQL streaming replication to DR region; monitor lag, alert at 30 s since RPO = 60 s).
- **Compute**: smaller fleet (20–25 %) running continuously in DR, same images deployed by the same pipeline (avoid drift); autoscaling pre-configured with raised max; warm caches via replication or priming job.
- **Network**: Route 53 health-checked failover records with 60 s TTL or Global Accelerator; DR region has its own ALB, certificates, secrets, IAM, quotas pre-requested.
- **Runbook & automation**: scripted `promote-db → scale-up → switch traffic → verify` (Step Functions / Terraform / SSM); decision owner and criteria ("region impaired > 10 min or health checks failing"); failback plan.
- **RTO budget**: detect 3 min + decide 2 min + DB promote 2 min + scale-up 4 min + DNS 1 min = **12 min** (3 min of slack).
- **Cost**: ≈ 1.3–1.5× baseline; reduce by running DR at 20 %, using spot for warm pool, and tiering — only the Tier-1 services get warm standby; Tier-2 use pilot light, Tier-3 backups.
- **Testing**: semi-annual drill; measure; fix drift; record RTO/RPO achieved.

**Follow-ups.** *What if the DR region lacks capacity at disaster time?* Reserve capacity (On-Demand Capacity Reservations) or keep baseline running — a classic hidden risk. *Ransomware/logical corruption?* Replication copies it — add immutable PITR backups in a separate account.

### Q: What is a deployment stamp architecture and when would you adopt it over simply sharding the database?

**Model answer.** Sharding partitions only the data layer; app, cache, queues, quotas and the deploy pipeline remain shared, so a bad deploy, a poison tenant query, a connection-pool exhaustion or a cloud quota can still take down *every* tenant. A **stamp** replicates the entire stack and assigns each tenant to one stamp — failures, deploys and noisy neighbours are contained to `1/N`. Adopt when: (1) SLA/blast-radius demands (a single outage shouldn't hit > 5–10 % of customers), (2) the largest single deployment hits limits (DB size, instance quotas, LB limits), (3) data residency by region, (4) enterprise tenants need dedicated stamps. Costs: N× infra baseline, tenant placement/migration tooling, cross-stamp features (admin search, global analytics) must go through async pipelines, and strong IaC/automation to prevent drift. Mitigations: standard stamp module, ring deployments, central control plane kept tiny and static-stable, tenant mover tooling, per-stamp observability. Implementation in practice: AWS cells, Slack, Salesforce pods.

**Follow-ups.** *How big should a stamp be?* Big enough to be cost-efficient and small enough that its loss is tolerable (e.g. ≤ 5 % of traffic); tested at ~70 % of max capacity. *How do you route?* Tenant ID in subdomain/header → router (edge function/cache) → stamp; router must cache the mapping so a control-plane outage doesn't stop traffic.

## 11. Interviewer's perspective

- **What they are probing:** Can you turn "HA" into **numbers** (nines, RTO/RPO, capacity headroom) and identify **real failure modes** (shared dependencies, deploys, untested failover)? Do you know the cost of each step up in availability?
- 🟢 **Green flags:** quantifies downtime; separates RTO from RPO; picks DR strategy by tier with costs; mentions blast radius/cells; designs for failure domains (AZ/region); includes testing/game days; mentions static stability and global dependencies; capacity math for N regions.
- 🔴 **Red flags:** "just add a replica"; active-active with no conflict resolution; assuming DNS fails over instantly; backups never restored; ignoring deployment risk; claiming 100 % availability; 2-node quorum.
- **Typical follow-up chain:** "Multi-AZ" → "region fails?" → "how fast, how much data loss?" → "can the survivor handle the load?" → "how do you know failover works?" → "what about the DNS/IdP/config service?" → "what causes your next outage?" (deploys).

## 12. Cheat sheet

- **Nines**: 99.9 = 8.8 h/yr; 99.99 = 52 min; 99.999 = 5 min. Serial multiplies; parallel helps only if independent.
- **RTO** = time to recover; **RPO** = data you can lose. Replication mode sets RPO; detection + decision + promotion + routing sets RTO.
- **DR ladder**: backup & restore (hrs) → pilot light (10s of min) → warm standby (min) → active-active (~0).
- **Stamps/cells** = whole-stack copies per tenant subset (blast radius); **geodes** = same data replicated in every region (latency + resilience).
- **Active-active needs a data story**: home region, LWW/HLC, CRDT, or consensus.
- **N-region headroom**: each region needs `1/(N−1)` of peak.
- **Health checks**: liveness ≠ readiness; multi-location; hysteresis; DNS TTL matters.
- **Throttle + shed + queue** to survive overload and failover surges.
- **Quorum**: 2f+1 nodes across ≥3 AZs; fence stale leaders.
- **Untested failover = no failover**; most outages are changes, not hardware.

## 13. Further reading

- Azure Architecture Center — [Deployment Stamps](https://learn.microsoft.com/azure/architecture/patterns/deployment-stamp), [Geode](https://learn.microsoft.com/azure/architecture/patterns/geodes), [Health Endpoint Monitoring](https://learn.microsoft.com/azure/architecture/patterns/health-endpoint-monitoring), [QBLL](https://learn.microsoft.com/azure/architecture/patterns/queue-based-load-leveling), [Leader Election](https://learn.microsoft.com/azure/architecture/patterns/leader-election), [Throttling](https://learn.microsoft.com/azure/architecture/patterns/throttling)
- AWS — [Disaster Recovery of Workloads on AWS (whitepaper)](https://docs.aws.amazon.com/whitepapers/latest/disaster-recovery-workloads-on-aws/disaster-recovery-workloads-on-aws.html); Amazon Builders' Library — [Static stability using Availability Zones](https://aws.amazon.com/builders-library/static-stability-using-availability-zones/), [Workload isolation using shuffle-sharding](https://aws.amazon.com/builders-library/workload-isolation-using-shuffle-sharding/)
- Slack Engineering — [Slack's migration to a cellular architecture](https://slack.engineering/slacks-migration-to-a-cellular-architecture/)
- Google — [SRE Book: Embracing Risk](https://sre.google/sre-book/embracing-risk/) and [Handling Overload](https://sre.google/sre-book/handling-overload/)
- Netflix Tech Blog — [Active-Active for Multi-Regional Resiliency](https://netflixtechblog.com/active-active-for-multi-regional-resiliency-c47719f6685b)
- Related: [Resiliency patterns](02-resiliency-patterns.md) · [Security patterns](03-security-patterns.md) · [Cloud design patterns](../10-cloud-design-patterns/README.md) · [Module index](README.md)
