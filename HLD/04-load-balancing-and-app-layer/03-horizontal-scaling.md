# Horizontal Scaling (Stateless Services, Sessions & Autoscaling)

> **Roadmap node(s):** Horizontal Scaling (also: Performance vs Scalability, vertical vs horizontal) · **Level:** Beginner → Intermediate · **Read time:** ~30 min
> **Prerequisites:** [Performance vs scalability](../01-foundations/03-performance-vs-scalability.md), [Load balancers](01-load-balancers.md), [Latency vs throughput](../01-foundations/04-latency-vs-throughput.md)

## 1. TL;DR

- **Vertical scaling (scale up)** = bigger machine; simple, no code changes, but has a **hard ceiling**, a **single point of failure**, and non-linear cost. **Horizontal scaling (scale out)** = more machines behind a [load balancer](01-load-balancers.md); near-linear capacity, built-in redundancy, but requires **stateless design** and handles distributed-systems complexity.
- The key enabler is **statelessness**: any instance can serve any request because no durable or per-user state lives in process memory — move it to **shared stores** (DB, cache, object storage, session store) or into the **client** (signed tokens).
- **Session management options:** server-side session in **Redis/DB** (most common), **self-contained JWT/signed cookie** (stateless but harder to revoke), **sticky sessions** (avoid if you can).
- **Autoscaling** adds/removes instances from metrics (CPU, RPS per instance, queue depth, latency) with **cooldowns**, **min/max bounds**, **warm-up** and **graceful draining**; scale **proportionally on a leading signal** and always handle the **stateful tier** (DB, cache) separately: replication, sharding.
- Horizontal scaling shifts the bottleneck: after the app tier, the **database, shared cache, connection counts, and downstream services** become limits ([Amdahl / USL](#3-core-concepts-from-first-principles)).

## 2. Why this matters in interviews

- It's *the* answer to "how would you scale this?" — then interviewers dig: *what blocks scaling out? where do sessions live? what about the DB? how does autoscaling decide? what's the cost?*
- Every case study uses it for the stateless tier ([URL shortener](../13-case-studies/01-url-shortener.md), [news feed](../13-case-studies/10-news-feed-twitter.md), [e-commerce](../13-case-studies/22-ecommerce-amazon.md)).
- A strong answer distinguishes **stateless app tier (easy)** from **stateful tier (hard: replication, sharding, consistency)**.

## 3. Core concepts (from first principles)

### 3.1 Vertical vs horizontal

| | **Vertical (scale up)** | **Horizontal (scale out)** |
|---|---|---|
| What | Add CPU/RAM/disk to one node | Add more nodes |
| Code changes | Usually none | Need statelessness, shared state, idempotency |
| Ceiling | Largest machine (hundreds of vCPUs / TBs RAM) | Practically very high |
| Failure | Single point of failure; restart = downtime | Redundancy; lose a node ≈ lose 1/N capacity |
| Cost curve | Super-linear at the top end | ~Linear (+ overhead of LB/coordination) |
| Latency | No network hop; in-process | Network hops between tiers |
| Ops | Simple | More moving parts (deploy, discovery, config) |
| Best for | Databases early on (simple), legacy monoliths, single-writer bottlenecks, quick wins | Stateless web/API tiers, workers, caches, sharded stores |

Pragmatic path: **scale up first (cheap/simple), scale out when you hit ceiling, cost, or availability needs** — most real systems do both (e.g. scale-out app tier + scale-up primary DB + read replicas).

### 3.2 Stateless vs stateful services

- **Stateless service:** processing a request depends only on the request and external stores. Any replica can handle any request ⇒ trivial to add/remove, replace, restart, or roll out.
- **Stateful service:** keeps meaningful state locally (sessions in memory, uploaded files on local disk, in-memory counters/locks, WebSocket connections, local caches that must be consistent). Scaling it needs **partitioning (sharding)**, **replication**, **leader election** ([Replication](../05-databases/03-replication.md), [Sharding](../05-databases/04-sharding-and-partitioning.md)).

**The "12-factor" mindset** ([12factor.net](https://12factor.net/)): config via environment, logs to stdout, **processes are stateless and share-nothing**, backing services as attached resources, disposability (fast start, graceful shutdown), dev/prod parity.

**Where does the state go?**

| State type | Move it to | Notes |
|---|---|---|
| User sessions | Redis/Memcached/DB, or signed token in client | See §4.2 |
| Uploaded files/media | Object storage (S3/GCS/Blob) + CDN | Never local disk of a web node |
| Business data | Database (replicated/sharded) | Source of truth |
| Caches | Shared distributed cache + small local L1 for hot reads | [Caching](../06-caching/01-caching-fundamentals-and-layers.md) |
| Background work | Queue + worker pool | [Task queues](../07-asynchronism/02-task-queues-and-background-jobs.md) |
| Locks/coordination | Redis/etcd/ZooKeeper/DB | [Distributed locking](../12-distributed-systems-advanced/05-distributed-locking-and-id-generation.md) |
| Real-time connections | Gateway tier + registry/pub-sub | [Real-time](../03-networking-dns-cdn/05-realtime-communication.md) |
| In-memory counters/rate limits | Shared store (Redis) or approximate local + sync | [Rate limiter](../13-case-studies/03-rate-limiter.md) |
| Scheduled jobs | Single scheduler with leader election / distributed scheduler | Avoid N instances all running the cron |

### 3.3 Why scaling out isn't linear

- **Amdahl's law:** speedup = 1 / ((1−p) + p/N), where *p* is the parallelisable fraction. With p = 95%, 100 nodes give at most ~16.8×, and infinite nodes cap at 20×.
- **Universal Scalability Law (Gunther):** adds **contention (α)** and **coherency/crosstalk (β)** costs: throughput C(N) = N / (1 + α(N−1) + βN(N−1)); beyond a point adding nodes *reduces* throughput (shared locks, cache-coherency, chatty coordination).
- **Practical bottlenecks after app tier scale-out:** DB writes/connections, shared cache hot keys, a downstream service with fixed capacity, LB limits, network egress, and config/deploy complexity.

```
Amdahl, p = 0.95:   N=4 → 3.5×   N=16 → 9.1×   N=64 → 15.4×   N=∞ → 20×
```

## 4. How it works

### 4.1 Scaling the stateless tier

```mermaid
flowchart TB
    Client --> LB["Load Balancer"]
    LB --> A1["App 1"]
    LB --> A2["App 2"]
    LB --> A3["App N (auto-scaled)"]
    A1 & A2 & A3 --> Cache[("Redis: sessions + cache")]
    A1 & A2 & A3 --> DBP[("Primary DB")]
    DBP --> DBR1[("Read replica 1")]
    DBP --> DBR2[("Read replica 2")]
    A1 & A2 & A3 --> S3[("Object storage")]
    A1 & A2 & A3 --> Q[["Queue"]] --> W["Worker pool (auto-scaled on queue depth)"]
```

Steps to make a service horizontally scalable:
1. **Externalise state** (sessions, files, caches, locks).
2. **Make requests idempotent** — retries and duplicate deliveries happen ([Idempotent operations](../07-asynchronism/04-idempotent-operations.md)).
3. **Health endpoints** (liveness/readiness) so LB and orchestrator can manage instances.
4. **Fast start + graceful shutdown:** handle `SIGTERM` (stop accepting, finish in-flight, then exit) — vital for rolling deploys and scale-in.
5. **Immutable builds** (container image) + config from env/secret store.
6. **Connection management:** DB pools sized so `instances × pool_size ≤ DB max connections` (use a proxy like PgBouncer/RDS Proxy).
7. **Observability:** per-instance metrics, distributed tracing ([monitoring](../09-monitoring/03-instrumentation-visualization-alerts.md)).
8. **Spread across AZs**; avoid affinities that break scaling.

### 4.2 Session management strategies

```mermaid
flowchart LR
    subgraph A["A) Sticky sessions"]
      c1[Client] --> lb1[LB cookie→node] --> n1["Node 1 (memory)"]
    end
    subgraph B["B) Centralised session store"]
      c2[Client] --> lb2[LB round-robin] --> n2[Any node] --> r[("Redis sessions")]
    end
    subgraph C["C) Client-side signed token (JWT)"]
      c3["Client holds token"] --> lb3[LB] --> n3["Any node verifies signature"]
    end
```

| Approach | How | Pros | Cons | Use when |
|---|---|---|---|---|
| **Sticky sessions** | LB pins client → server (cookie/IP hash) | No code changes; fastest (in-memory) | Uneven load; lost sessions on node death/scale-in; blocks true statelessness | Legacy apps, WebSockets, short-term crutch |
| **Central session store (Redis/DB)** | Cookie holds opaque session ID; data in Redis with TTL | Simple revocation (delete key), small cookies, any node serves | Extra network hop (~0.3–1 ms), Redis must be HA ([Redis](../06-caching/04-redis-and-distributed-caching.md)) | **Default choice** for web apps |
| **Signed/encrypted client token (JWT, signed cookie)** | All state in the token; server verifies signature | No lookup; fully stateless; great for service-to-service and microservices | Hard to revoke before expiry (need deny-list/short TTL + refresh tokens); token size; don't store secrets (JWT is signed, not encrypted, unless JWE) | APIs, mobile, microservices ([Security patterns](../11-reliability-resiliency-security/03-security-patterns.md)) |
| **Session replication between nodes** | App servers replicate sessions among themselves (Tomcat clustering) | Failover without external store | Chatty, scales poorly (O(N²)), memory-heavy | Mostly legacy |
| **Database sessions** | Sessions in SQL | Durable | Slower; DB load | Low traffic, simplicity |

**Redis session pattern:** `SET session:{id} <json> EX 1800` and refresh TTL on activity ("sliding expiration"); keep **small** payloads; use secure/HttpOnly/SameSite cookies; rotate ID on login (session-fixation defence); replicate Redis; treat session loss as "user re-logs in", not data loss.

### 4.3 Autoscaling

**Types:**
- **Reactive (metric-based, target tracking):** keep a metric near a target, e.g. average CPU 55% or **requests per instance** 500 → compute `desired = ceil(current × metric/target)` (Kubernetes HPA formula).
- **Step/threshold scaling:** if CPU > 70% for 3 min add 2; < 30% for 15 min remove 1.
- **Scheduled:** known peaks (9 am, Black Friday, matches).
- **Predictive:** forecast from history (AWS predictive scaling; Netflix Scryer).
- **Event-driven / queue-based:** scale workers on **queue depth or lag per worker** (KEDA, SQS backlog/instance).

```mermaid
flowchart LR
    M["Metrics (CPU, RPS/instance, queue depth, p95 latency)"] --> P["Autoscaler policy<br/>(target, min/max, cooldown)"]
    P -->|"desired replicas"| O["Orchestrator (ASG / K8s)"]
    O --> I["Instances (warm-up → ready)"]
    I --> LB["LB registers after readiness"]
    I --> M
```

**Design parameters and pitfalls**

| Parameter | Guidance |
|---|---|
| **Signal choice** | Prefer *saturation/leading* signals tied to the bottleneck: RPS or in-flight requests per instance, queue depth, event-loop lag; CPU works for CPU-bound services; memory is a poor scaling signal (GC behaviour) |
| **Target utilisation** | 50–70% leaves headroom for spikes during boot time and for AZ loss |
| **Min/max** | Min ≥ 2 (3 across AZs) for HA; max protects budget & downstream (don't let the app tier scale into a DB that can't take it) |
| **Scale-out fast, scale-in slow** | Add aggressively (e.g. +50% / 1 min), remove conservatively (−10% / 10 min) to avoid flapping |
| **Cooldown / stabilisation window** | Prevent oscillation (K8s HPA default scale-down stabilisation 5 min) |
| **Warm-up** | Instance boot + app warm-up (JIT, caches, connection pools) can take 30 s–5 min → scale *ahead of* demand; keep a warm pool/over-provision; slow-start in LB |
| **Draining** | Scale-in must drain connections and finish in-flight work ([LB draining](01-load-balancers.md#44-health-checks--draining)) |
| **Downstream protection** | Connection pool limits, rate limits, back-pressure, circuit breakers ([Back pressure](../07-asynchronism/03-back-pressure.md)) |
| **Spiky/instant traffic** | Autoscaling takes minutes → use queues for absorb ([Queue-based load leveling](../10-cloud-design-patterns/03-messaging-patterns.md)), CDN, load shedding, pre-scaling |
| **Cost** | Right-size instances, spot/preemptible for stateless workers, scale to zero for idle (serverless) |

**Kubernetes HPA formula:** `desiredReplicas = ceil(currentReplicas × currentMetric / targetMetric)`; with 10 pods at 90% CPU and target 60%: 10 × 90/60 = **15** pods.

### 4.4 Scaling the stateful tier (preview)

| Tier | Scale reads | Scale writes | Notes |
|---|---|---|---|
| **SQL DB** | **Read replicas**, caching | Vertical scale-up → **sharding/partitioning** → distributed SQL | Replication lag → consistency ([Replication](../05-databases/03-replication.md)) |
| **NoSQL (Dynamo/Cassandra/Mongo)** | Add replicas/nodes | Add shards/nodes (consistent hashing) | Built for scale-out; model data by access pattern |
| **Cache (Redis)** | Replicas, client-side caching | Cluster slots / consistent hashing | Hot keys limit scale-out |
| **Message broker (Kafka)** | Consumer groups, partitions | More partitions/brokers | Partition count bounds parallelism ([Kafka](../07-asynchronism/05-kafka-and-event-streaming.md)) |
| **Search/analytics** | Replicas | Shards | Fan-out queries |

### 4.5 The scalability progression (a common interview narrative)

1. Single server (web + DB). 2. Split DB from app. 3. Add LB + multiple stateless app servers; externalise sessions. 4. Add cache + CDN. 5. DB read replicas. 6. Async processing with queues/workers. 7. Shard the DB / use NoSQL for hot datasets. 8. Multi-AZ → multi-region. 9. Microservices where team/scale demands ([04](04-microservices-and-service-discovery.md)). 10. Observability, autoscaling, cost control.

## 5. Real-world examples

- **Netflix:** stateless services on AWS autoscaling groups; "Scryer" predictive autoscaling plus reactive scaling; Chaos Monkey kills random instances to prove statelessness ([Netflix tech blog](https://netflixtechblog.com/)).
- **Instagram (early years):** scaled with Django app servers behind LBs, PostgreSQL sharding + Redis/Memcached; many more stateless servers than DB nodes ([Instagram engineering](https://instagram-engineering.com/)).
- **Stack Overflow:** famously scaled **up** with a few big SQL Server machines and a modest number of web servers — a reminder that vertical scaling plus caching can go a very long way ([Nick Craver's architecture posts](https://nickcraver.com/blog/2016/02/17/stack-overflow-the-architecture-2016-edition/)).
- **Kubernetes HPA/KEDA:** standard open-source autoscaling by metrics/queue depth ([HPA docs](https://kubernetes.io/docs/tasks/run-application/horizontal-pod-autoscale/), [KEDA](https://keda.sh/)).
- **AWS Auto Scaling / Azure VMSS / GCP MIG:** target-tracking, step, scheduled and predictive policies.
- **Twitter, Facebook, Uber:** stateless service tiers + sharded data stores; Facebook's Memcache architecture ([NSDI '13 paper](https://www.usenix.org/conference/nsdi13/technical-sessions/presentation/nishtala)) shows scaling the cache tier.

## 6. Hands-on example

### 6.1 Stateless app + Redis sessions (Python/Flask-style pseudocode that runs with fakeredis or Redis)

```python
import json, secrets, time
import redis                                   # pip install redis

r = redis.Redis(host="redis", decode_responses=True)
SESSION_TTL = 1800

def create_session(user_id: str) -> str:
    sid = secrets.token_urlsafe(32)            # unguessable; rotate on login
    r.set(f"session:{sid}", json.dumps({"uid": user_id, "iat": time.time()}), ex=SESSION_TTL)
    return sid                                 # sent as Secure; HttpOnly; SameSite=Lax cookie

def load_session(sid: str):
    key = f"session:{sid}"
    raw = r.get(key)
    if raw:
        r.expire(key, SESSION_TTL)             # sliding expiration
        return json.loads(raw)
    return None                                # expired/revoked -> re-authenticate

def logout(sid: str): r.delete(f"session:{sid}")   # instant revocation (JWTs can't do this easily)
```

### 6.2 Graceful shutdown (stateless worker friendly to autoscaling)

```python
import signal, threading, http.server

stop = threading.Event()
signal.signal(signal.SIGTERM, lambda *_: stop.set())     # K8s/ASG send SIGTERM before SIGKILL (grace period)

def main():
    server = http.server.ThreadingHTTPServer(("0.0.0.0", 8080), Handler)
    t = threading.Thread(target=server.serve_forever, daemon=True); t.start()
    stop.wait()                       # 1) readiness probe starts failing -> LB stops sending new requests
    server.shutdown()                 # 2) stop accepting
    wait_for_inflight_requests(timeout=25)   # 3) finish in-flight work (< terminationGracePeriodSeconds)
    flush_logs_and_close_pools()      # 4) clean exit
```

### 6.3 Kubernetes HPA (CPU + custom RPS metric)

```yaml
apiVersion: autoscaling/v2
kind: HorizontalPodAutoscaler
metadata: { name: api }
spec:
  scaleTargetRef: { apiVersion: apps/v1, kind: Deployment, name: api }
  minReplicas: 3
  maxReplicas: 60
  metrics:
    - type: Resource
      resource: { name: cpu, target: { type: Utilization, averageUtilization: 60 } }
    - type: Pods
      pods: { metric: { name: http_requests_per_second }, target: { type: AverageValue, averageValue: "400" } }
  behavior:
    scaleUp:   { stabilizationWindowSeconds: 0,   policies: [ { type: Percent, value: 100, periodSeconds: 60 } ] }
    scaleDown: { stabilizationWindowSeconds: 600, policies: [ { type: Percent, value: 10,  periodSeconds: 60 } ] }
```

### 6.4 Capacity planning: how many instances?

```
Target peak: 30,000 RPS. One instance sustains 600 RPS at p95 < 200 ms at 65% CPU (load-tested).
Instances at target util  = 30,000 / 600 = 50
Headroom for 1-AZ loss (3 AZs): need 50 / (2/3) = 75 instances (25 per AZ) → 25 × 3
Autoscaler: min 30 (off-peak), max 90 (peak + 20% surge); scale on RPS/instance=450 (75% of 600) so the new instances (2-min warm-up) arrive before saturation.
DB connections: 90 instances × pool 20 = 1,800 connections → above Postgres sweet spot (~hundreds) → add PgBouncer (transaction pooling), cap pool per instance to 10, or use RDS Proxy.
Cost sanity: 75 × $0.10/h ≈ $7.5/h ≈ $5.5k/month on-demand; spot/reserved can cut 40–70%.
```

### 6.5 Amdahl calculator

```python
def amdahl(p: float, n: int) -> float:
    return 1 / ((1 - p) + p / n)

for n in (2, 4, 16, 64, 256):
    print(n, round(amdahl(0.95, n), 1))     # 1.9, 3.5, 9.1, 15.4, 18.6  -> limit 20x
```

## 7. Trade-offs & decision guide

| Situation | Prefer | Why |
|---|---|---|
| Early-stage, small load, relational DB | **Scale up** + backups/replica | Simplicity; time-to-market |
| Stateless web/API at growing load | **Scale out** behind LB + autoscaling | Cheap capacity + HA |
| Single-writer DB hitting CPU/IO limits | Scale up → read replicas → cache → shard | Escalating complexity only as needed |
| Spiky/unpredictable traffic | Autoscale + queue buffering + CDN | Elastic; absorb bursts |
| Predictable daily peaks | Scheduled + predictive scaling | Capacity ready before the peak |
| Stateful workloads (WebSockets, in-memory state) | Shard by key (consistent hashing) + registry | Locality; avoid global state |
| Cost-sensitive batch/worker tier | Spot instances + queue + checkpoints | Tolerates interruptions |
| Very bursty, short, event-driven | Serverless (scale to zero) | No idle cost; cold-start trade-off |

| Session strategy | Choose when |
|---|---|
| Central store (Redis) | Default; need revocation; moderate session data |
| Signed token (JWT) | Stateless APIs, mobile, microservices; short TTL + refresh |
| Sticky | Temporary fix; WebSockets |

## 8. Common pitfalls & anti-patterns

- ❌ **Local state in app nodes** (in-memory sessions, uploaded files on disk, local cron/lock) — breaks as soon as you add a second instance.
- ❌ **Scaling the app tier while the DB is the bottleneck** → more connections, worse contention. Find the real bottleneck first (load test, profiling).
- ❌ **Connection-pool explosion:** `instances × pool` exceeds DB limits → outage on scale-out.
- ❌ **Autoscaling on the wrong metric** (CPU for an I/O-bound or lock-bound service) or **too slow** relative to boot time.
- ❌ **Flapping:** aggressive scale-in without cooldowns; killing instances mid-request (no draining).
- ❌ **Sticky sessions as architecture**; or a **JWT with 30-day expiry** and no revocation.
- ❌ **Cache stampede after scale-out**: cold new instances with local caches hit the DB simultaneously.
- ❌ **No max cap** → runaway cost (or a retry storm autoscaling forever).
- ❌ **Treating autoscaling as a substitute for capacity planning/load testing**; ignoring downstream limits (third-party rate limits).
- ⚠️ **Cron/scheduled jobs run N times** on N instances → use leader election / a scheduler service.
- ⚠️ **Clock skew** between instances affects TTLs/tokens — use NTP and tolerance.
- ⚠️ **Per-instance in-memory rate limits** are N× too lenient — use shared counters or divide limits.
- ⚠️ **Configuration drift** — use immutable images and central config.

## 9. Interview question bank

| # | Question | Level | Where it shows up | What a strong answer covers |
|---|---|---|---|---|
| 1 | Vertical vs horizontal scaling — differences and when to choose each? | Beginner | Any scaling discussion | Ceiling, SPOF, cost, complexity; hybrid approach; DB vs app tier |
| 2 | What does it mean for a service to be stateless? Why does it matter? | Beginner | Core concept | No local durable/user state; any replica serves any request; externalised state; easier deploy/failover |
| 3 | Where do you store user sessions when scaling out? | Intermediate | Web apps | Redis vs JWT vs sticky; revocation, TTL, size, HA |
| 4 | Sticky sessions — pros/cons? | Intermediate | LB design | Imbalance, failure loss, scale-in pain; when acceptable |
| 5 | JWT vs server-side sessions? | Intermediate | Auth at scale | Stateless verification vs revocation, size, rotation, refresh tokens |
| 6 | How would you autoscale a web service? Which metrics? | Intermediate | Cloud design | Target tracking on RPS/instance or CPU, min/max, cooldown, warm-up, scale-in drain |
| 7 | Autoscaling reacts too slowly to a spike. What now? | Advanced | Ops | Predictive/scheduled, over-provision, queue buffer, CDN, load shedding, faster boot, warm pools |
| 8 | After scaling the app tier 10×, the DB melts. Why and what next? | Advanced | Bottlenecks | Connection pools, write limits; replicas, cache, pooling proxy, sharding, CQRS |
| 9 | How do you design a service to be restarted/killed at any time? | Intermediate | Reliability | Idempotency, graceful shutdown, externalised state, health probes, retries |
| 10 | How do you scale a stateful service (e.g. WebSocket gateway, in-memory cache)? | Advanced | Real-time/caching | Partition by key (consistent hashing), registry, replication, rebalancing |
| 11 | What limits horizontal scalability (Amdahl, USL)? | Advanced | Theory | Serial fraction, contention, coherency; coordination costs |
| 12 | How do you run a cron job in a scaled-out service? | Intermediate | Gotchas | Leader election, distributed lock/scheduler, idempotent jobs |
| 13 | How do you handle file uploads in a horizontally scaled system? | Intermediate | Storage | Object store with pre-signed URLs; no local disk; async processing |
| 14 | How many servers do you need for X RPS? Show math. | Intermediate | Estimation | Per-instance capacity from load test, headroom, AZ loss, DB connection check |
| 15 | How do you do zero-downtime deployment on a scaled-out fleet? | Intermediate | CI/CD | Rolling/blue-green/canary, readiness gates, drain, backward-compatible DB changes |
| 16 | Scale-out vs scale-up for a database? | Intermediate | DB | Replicas for reads, sharding for writes, vertical limits, trade-offs |
| 17 | How do you keep rate limits correct across N instances? | Advanced | Rate limiting | Central Redis counters / token buckets / sticky by key / approximate sync |
| 18 | How would you scale from 1 to 10 million users? | Advanced | Classic | Progression: split tiers, LB, stateless, cache/CDN, replicas, queues, sharding, multi-region |

## 10. Worked answers

### Q: Walk me through scaling a web application from 1 user to 10 million users.

**Model answer** (stage-by-stage; each step is triggered by a **measured bottleneck**, not by dogma)

| Stage | Users / load | Change | Bottleneck it fixes | New problem introduced |
|---|---|---|---|---|
| 0 | 1–100 | Single box: web + DB; backups | – | SPOF, resource contention |
| 1 | ~1k | Separate **DB server**; managed DB; DNS | CPU/mem contention | Network hop; DB SPOF |
| 2 | ~10k | Vertical scale both; add **CDN** for static assets; enable HTTP caching | Static traffic, bandwidth | Ceiling approaches |
| 3 | ~100k | **LB + 2–3 stateless app servers**; sessions to Redis; files to S3; multi-AZ | App CPU, availability | State externalisation, deploy complexity |
| 4 | ~500k | **Cache** (Redis) for hot reads; **DB read replicas**; connection pooling | DB read load | Replica lag; cache invalidation |
| 5 | ~1–2M | **Async work** via queues + worker pool (emails, thumbnails, feeds); autoscaling | Slow request paths, spikes | Eventual consistency, idempotency |
| 6 | ~5M | **Shard** the write-heavy tables / adopt NoSQL for specific access patterns; denormalise | Write throughput, dataset size | Cross-shard queries, resharding ([Sharding](../05-databases/04-sharding-and-partitioning.md)) |
| 7 | ~10M | **Multi-region** (GeoDNS/anycast), regional caches, **service decomposition** by domain/team, observability, SLOs, chaos testing | Global latency, team scale, blast radius | Consistency across regions ([CAP](../02-cap-consistency-availability/01-cap-theorem.md)), operational complexity |

Each stage I'd state **how I'd know** (metrics: CPU saturation, p99, DB QPS, replication lag, queue depth) and **how I'd validate** (load test, canary). Throughout, I'd keep the app tier **stateless**, make operations **idempotent**, and protect the DB with caching, pooling and back-pressure. Numbers: assume 10 M DAU × 20 requests/day ≈ 2,300 avg RPS, peak ×3–5 ≈ 7–12k RPS; at ~500 RPS/instance → 15–25 instances (+AZ headroom ≈ 30–40). DB: if 80% reads and cache hit 90%, the DB sees ~8% of requests ≈ 1k RPS reads + writes — comfortably a primary with replicas until write volume demands sharding.

**Follow-ups**
- *When do you introduce microservices?* When team scaling and independent deploy/scale needs outweigh the operational cost — not for raw RPS reasons alone ([04](04-microservices-and-service-discovery.md)).
- *What's the first thing that breaks?* Usually the database (connections, then writes) or a shared cache hot key.
- *Cost?* Compare per-stage monthly costs; autoscale; reserved/spot.

### Q: Design session management for a web app with 50 instances. What would you pick, and how do you handle logout and a Redis outage?

**Model answer**

*Choice:* **Server-side sessions in a replicated Redis** (opaque 256-bit session ID in a `Secure; HttpOnly; SameSite` cookie; session data in Redis with sliding TTL ~30 min, absolute max e.g. 12 h).

*Why:* any of 50 instances can serve any request (no stickiness); **instant revocation** (logout, password change, admin kill → `DEL`); small cookies; session size under our control; lookup cost ≈ 0.5 ms intra-AZ. Compare **JWT-only**: zero lookups, ideal for service-to-service and mobile, but revocation needs deny-lists or very short TTL (5–15 min) + refresh token rotation, and you can't change claims mid-session. A hybrid is common: **short-lived JWT access token (5–15 min) + server-stored refresh token** with rotation and reuse-detection.

*HA:* Redis with replicas + automatic failover (Sentinel/Cluster/managed); keys spread by session ID; capacity: 5M active sessions × 1 KB = 5 GB → trivial. Cross-AZ replicas.

*Logout:* delete key + clear cookie; for JWT-style tokens maintain a small `revoked_jti` set with TTL = token lifetime.

*Redis outage:* sessions are *recoverable state*: fail closed for sensitive ops, but degrade gracefully — users re-login (acceptable) rather than downtime; mitigate with replicas, short client timeouts, circuit breaker, and optional **encrypted cookie fallback** for non-sensitive session data. Don't store anything irreplaceable in sessions (persist carts/drafts in the DB).

*Security:* rotate ID on privilege change (session fixation), bind to user-agent/IP loosely (risk of false logouts), CSRF tokens, rate-limit login.

*Sticky sessions*: only as an optimisation for WebSocket gateways; never as the correctness mechanism.

**Follow-ups**
- *Cart before login?* Anonymous session ID → cart in Redis/DB, merge on login.
- *Multi-region?* Region-local Redis + sticky region by DNS, or global session store (latency) / JWT with region-aware keys; accept re-login on region failover.
- *GDPR/PII in sessions?* Keep minimal PII, encrypt at rest, short TTL.

### Q: Your API autoscaling group has 20 instances. A traffic spike takes you from 8k to 40k RPS in 2 minutes; instances take 3 minutes to become ready. What happens and what do you do?

**Model answer**

*What happens:* target-tracking on CPU only starts adding capacity after metrics breach (1–3 min of metric lag) + 3 min boot ⇒ ~5 min with 20 instances absorbing 5× load → saturation, queueing, timeouts; clients retry → **retry storm** worsens it; health checks may fail so LB removes overloaded nodes → capacity shrinks further (death spiral); DB connection pools saturate.

*Mitigations in layers:*
1. **Absorb at the edge:** CDN/edge caching for cacheable reads (a 5–60 s TTL on hot GETs can cut origin load 70–90%), request coalescing.
2. **Protect the service:** **load shedding** and rate limits (return 429/503 with `Retry-After` for low-priority traffic, preserve critical paths), **bounded queues** and per-instance concurrency limits, timeouts + retry budgets with jitter ([Back pressure](../07-asynchronism/03-back-pressure.md), [Resiliency](../11-reliability-resiliency-security/02-resiliency-patterns.md)).
3. **Scale faster:** scale on a **leading metric** (RPS per instance/in-flight requests, not CPU), **aggressive scale-out policy** (+100% per minute), lower target utilisation (50%), **warm pool / pre-initialised instances**, smaller faster-booting images, lazy-load caches; **scheduled/predictive scaling** if the spike is predictable (campaigns, TV events); overprovision a buffer (N+50%).
4. **Decouple with queues** for writes that can be async (queue-based load leveling) so spikes become backlog, not errors ([messaging patterns](../10-cloud-design-patterns/03-messaging-patterns.md)).
5. **Downstream:** raise DB capacity ahead (replicas/cache), pooling proxy, circuit breakers; protect third parties with rate limits.
6. **Test it:** load/spike tests, game days; track "time-to-scale" as an SLO input.

*Numbers:* at 600 RPS/instance, 40k RPS needs ≈ 67 instances (+ headroom ≈ 80); with 20 running you can serve 12k → shed ≥ 70% or serve from cache until capacity arrives; pre-scaling to 40 doubles survival time.

**Follow-ups**
- *Why not just set min=80?* Cost: 4× idle spend most of the day; use scheduled/predictive scaling to raise min only around events.
- *Serverless?* Faster scale (seconds, burst limits) but cold starts, concurrency limits, and cost at steady high load.
- *How do you avoid autoscaling into a DB meltdown?* Max cap, connection pool limits, and DB-aware back-pressure.

### Q: A service keeps a per-instance in-memory counter for rate limiting (100 req/min per user). You scale from 1 to 10 instances. What breaks and how do you fix it?

**Model answer**

*What breaks:* each instance counts only the requests it sees; with round-robin a user can make up to 10 × 100 = **1,000/min** — limits are N× too lenient and inconsistent (and reset on instance restart).

*Options:*
1. **Central counter (Redis)** with an atomic Lua script / `INCR` + `EXPIRE` (fixed window) or token bucket / sliding-window log; +~0.5 ms per request, Redis HA required; shard counters by user ID with consistent hashing at scale.
2. **Route by user** (consistent hash on user ID at the LB) so each user's requests land on one instance — then local counters are right; but node loss resets counters and hot users can overload a node.
3. **Local approximate + periodic sync:** each instance enforces `limit/N` plus asynchronously syncs usage (gossip/Redis) — cheap, but approximate (acceptable for abuse protection).
4. **Gateway-level enforcement** ([API gateway](05-api-gateway.md)) so the logic lives in one tier.

I'd choose **Redis token bucket at the gateway** for strict limits, with a local fallback bucket (fail-open with conservative limit) if Redis is down. See [rate limiter case study](../13-case-studies/03-rate-limiter.md).

**Follow-ups**
- *Atomicity?* Use Lua script (`EVALSHA`) so read-modify-write is atomic.
- *Clock/window edge cases?* Sliding window counters mitigate boundary bursts.

## 11. Interviewer's perspective

- **Probing:** Do you instinctively identify **state** as the barrier to scale-out? Can you reason about the **next bottleneck**? Do you know autoscaling's limits (lag, warm-up)?
- 🟢 **Green flags:** "make it stateless, externalise sessions/files/locks"; distinguishes app tier vs data tier scaling; quantifies capacity with headroom for AZ loss; mentions connection pool limits; autoscaling on leading signals with cooldowns, warm-up, drain; idempotency; mentions Amdahl/coordination limits.
- 🔴 **Red flags:** "just add more servers" without addressing state/DB; sticky sessions as the solution; autoscaling as magic; ignoring downstream limits; no graceful shutdown; unbounded max instances.
- **Typical follow-up chain:** *scale out the app tier* → *where do sessions go?* → *now the DB is slow* → *what if traffic doubles in a minute?* → *how do you deploy without downtime?* → *what about cost?* → *multi-region?*

## 12. Cheat sheet

1. **Scale up** = simple, capped, SPOF. **Scale out** = elastic, redundant, needs **stateless** design.
2. **Externalise state:** sessions→Redis/JWT, files→object store, work→queues, locks→etcd/Redis.
3. Scale-out is **sub-linear** (Amdahl/USL); the next bottleneck is usually the **DB or shared dependency**.
4. **Size pools:** `instances × pool ≤ DB max connections` (use a pooling proxy).
5. Autoscale on **leading, bottleneck-aligned metrics** (RPS/instance, queue depth); **fast out, slow in**; cooldowns; warm-up; **drain**.
6. **HPA:** `desired = ceil(current × metric / target)`.
7. Capacity: `peak RPS / per-instance RPS / target util`, then **+AZ-loss headroom (×1.5 for 3 AZs)**.
8. **Graceful shutdown + readiness probes + idempotent handlers** = safe elasticity.
9. Sticky sessions = last resort; JWT = no lookup but hard revocation.

## 13. Further reading

- [The Twelve-Factor App](https://12factor.net/)
- AWS Well-Architected — [Reliability pillar](https://docs.aws.amazon.com/wellarchitected/latest/reliability-pillar/welcome.html)
- Kubernetes — [Horizontal Pod Autoscaling](https://kubernetes.io/docs/tasks/run-application/horizontal-pod-autoscale/) · [KEDA](https://keda.sh/)
- Neil Gunther — [Universal Scalability Law](http://www.perfdynamics.com/Manifesto/USLscalability.html)
- Nick Craver — [Stack Overflow: The Architecture (2016)](https://nickcraver.com/blog/2016/02/17/stack-overflow-the-architecture-2016-edition/)
- [System Design Primer — Scalability / Horizontal scaling](https://github.com/donnemartin/system-design-primer#horizontal-scaling)
- Related: [Load balancers](01-load-balancers.md) · [Algorithms](02-load-balancing-algorithms.md) · [Microservices](04-microservices-and-service-discovery.md) · [Performance vs scalability](../01-foundations/03-performance-vs-scalability.md) · [Replication](../05-databases/03-replication.md) · [Sharding](../05-databases/04-sharding-and-partitioning.md)
