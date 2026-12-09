# Application Layer, Microservices & Service Discovery

> **Roadmap node(s):** Application Layer, Microservices, Service Discovery · **Level:** Intermediate → Advanced · **Read time:** ~35 min
> **Prerequisites:** [Horizontal scaling](03-horizontal-scaling.md), [Load balancers](01-load-balancers.md), [RPC/gRPC/REST/GraphQL](../03-networking-dns-cdn/04-rpc-grpc-rest-graphql.md)

## 1. TL;DR

- The **application layer** (web/app tier) holds business logic, separated from the **web/presentation tier** and the **data tier**. Splitting layers lets each **scale and deploy independently** and lets you apply the **single responsibility principle** at the system level.
- **Microservices** = many small, independently deployable services, each owning **one business capability and its own data**, communicating over the network. **Monolith** = one deployable unit. A **modular monolith** is often the best starting point.
- Microservices buy **independent deploy/scale, team autonomy, fault isolation, tech flexibility** — and cost **network latency, partial failure, distributed data consistency, operational complexity, and testing difficulty**. Adopt them to solve *organisational and scaling* problems, not as a default.
- With dynamic instances (autoscaling, containers) you need **service discovery**: a **registry** (Consul, etcd, Eureka, ZooKeeper, Kubernetes API/DNS) that tracks live instances; clients find them via **client-side discovery** (client queries registry + load balances) or **server-side discovery** (a router/LB queries the registry). Registration is **self** or **third-party**; liveness via **heartbeats/health checks**.
- A **service mesh** (Istio, Linkerd, Consul Connect) moves discovery, load balancing, mTLS, retries and observability into **sidecar proxies** (data plane) configured by a **control plane**.
- Design rules: **database per service, API-first contracts, async events for cross-service workflows (sagas), timeouts/retries/circuit breakers, observability (tracing), versioned backward-compatible APIs**.

## 2. Why this matters in interviews

- "Would you build this as a monolith or microservices?" and "How do services find each other?" are standard probes — they test judgement more than vocabulary.
- Case studies naturally decompose into services ([e-commerce](../13-case-studies/22-ecommerce-amazon.md), [ride sharing](../13-case-studies/14-ride-sharing-uber.md), [payments](../13-case-studies/20-payment-system.md)); interviewers expect service boundaries, data ownership, and communication styles.
- Senior signals: knowing when **not** to use microservices, handling **distributed transactions**, **failure isolation**, and **discovery/health** semantics.

## 3. Core concepts (from first principles)

### 3.1 The application layer (separating tiers)

Classic 3-tier: **Presentation (web servers/UI) → Application (business logic/API servers) → Data (DB/cache/storage)**. System-design-primer framing: separating the web layer from the application layer lets you **scale and configure each independently** (add API servers without adding web servers), and encourages **small, loosely-coupled services** each with a clear responsibility — like *Amazon's* "two-pizza teams" (teams small enough to be fed by two pizzas) each owning services end-to-end.

```mermaid
flowchart LR
    U[Users] --> WEB["Web tier<br/>(static, SSR, reverse proxy)"]
    WEB --> APP["Application tier<br/>(business logic / APIs)"]
    APP --> DATA["Data tier<br/>(DBs, caches, queues, object store)"]
```

Benefits of tiering: independent scaling, security zoning (DB in private subnet), team specialisation, technology independence. The application tier is where **monolith vs microservices** is decided.

### 3.2 Monolith vs modular monolith vs microservices

| | **Monolith** | **Modular monolith** | **Microservices** |
|---|---|---|---|
| Deployable units | 1 | 1 (with enforced internal module boundaries) | Many (dozens–thousands) |
| Communication | In-process calls | In-process via module interfaces | Network (REST/gRPC/events) |
| Data | One shared DB | One DB, schemas/tables owned per module | **DB per service** |
| Scaling | Whole app scales together | Whole app | Per service |
| Deploy | All-or-nothing | All-or-nothing (but internally decoupled) | Independent, frequent |
| Team structure | One/few teams | Several teams, clear modules | Many autonomous teams |
| Failure isolation | Poor (one bug can crash all) | Poor | Good (if designed with bulkheads/timeouts) |
| Consistency | ACID transactions | ACID | Eventual (sagas), no cross-service ACID |
| Complexity | Low | Low–medium | High (distributed systems tax) |
| Best when | Early stage, small team, unclear domain | Growing product; want option to split later | Large org, clear domain boundaries, divergent scaling needs |

**Distributed monolith (the anti-pattern):** microservices that must deploy together, share a database, or call each other synchronously in long chains — all the costs, none of the benefits.

### 3.3 Microservice design principles

1. **Bounded context / business capability** per service (Domain-Driven Design): *Orders, Payments, Inventory, Catalog, Shipping, Notifications*. Boundaries follow the domain and team ownership (Conway's law), not technical layers.
2. **Own your data.** Each service has a private database; others access via API/events only. No shared tables.
3. **Smart endpoints, dumb pipes** — logic in services; transport is simple (HTTP/gRPC/messages).
4. **Design for failure:** timeouts, retries with backoff, circuit breakers, bulkheads, fallbacks ([Resiliency patterns](../11-reliability-resiliency-security/02-resiliency-patterns.md)).
5. **Decentralised governance, but with paved roads:** shared platform for CI/CD, observability, auth; teams choose tools within guardrails.
6. **Automate everything:** CI/CD, infrastructure as code, containers/Kubernetes.
7. **Backward-compatible contracts** and consumer-driven contract tests ([API evolution](../03-networking-dns-cdn/04-rpc-grpc-rest-graphql.md#api-versioning)).
8. **Observability first:** correlation IDs, distributed tracing, RED/USE metrics ([monitoring](../09-monitoring/03-instrumentation-visualization-alerts.md)).

### 3.4 Communication styles

| Style | Use for | Examples | Notes |
|---|---|---|---|
| **Synchronous request/response** | Queries needing an immediate answer | REST, gRPC | Couples availability: latency & failures multiply along the call chain |
| **Asynchronous messaging / events** | Commands/events across domains, workflows, fan-out | Kafka, RabbitMQ, SQS/SNS | Decouples in time & availability; eventual consistency; needs idempotency |
| **Hybrid (CQRS + events)** | Reads from local materialised views; writes via commands | Event-carried state transfer | Fewer sync calls ([data patterns](../10-cloud-design-patterns/02-data-management-patterns.md)) |

**Availability math:** a request that synchronously touches 5 services each with 99.9% availability has ≈ 0.999⁵ ≈ **99.5%** availability (~44 h/yr downtime vs ~8.8 h for a single 99.9% service) — a strong argument for async flows, caching, and fewer synchronous hops ([Availability in numbers](../02-cap-consistency-availability/05-availability-in-numbers.md)).

### 3.5 Cross-cutting concerns in microservices

- **Data consistency:** no distributed ACID; use **sagas** (choreography or orchestration with compensating transactions), **outbox pattern** for reliable event publishing, **idempotent consumers** ([distributed transactions](../12-distributed-systems-advanced/02-distributed-transactions-saga-2pc.md)).
- **Querying across services:** API composition (gateway/BFF aggregates), **CQRS read models**, denormalised views kept via events.
- **Security:** edge authentication (OIDC at gateway), **service-to-service mTLS**, token propagation / downscoping, least-privilege network policies ([Security patterns](../11-reliability-resiliency-security/03-security-patterns.md)).
- **Config & secrets:** externalised config store, secrets manager.
- **Deployment:** containers + orchestrator (Kubernetes), blue/green/canary, feature flags.
- **Testing:** unit → component → **contract tests** → few end-to-end tests; testing in production with canaries/observability.
- **Versioning & rollout:** expand → migrate → contract; N−1 compatibility.

## 4. How it works

### 4.1 A typical microservice architecture

```mermaid
flowchart TB
    Client["Web / Mobile"] --> CDN["CDN"] --> GW["API Gateway / BFF"]
    GW --> Auth["Auth Service"]
    GW --> Catalog["Catalog Service"] --> CatDB[("Catalog DB")]
    GW --> Orders["Order Service"] --> OrdDB[("Orders DB")]
    GW --> Users["User Service"] --> UsrDB[("Users DB")]
    Orders -->|"gRPC (sync, deadline)"| Inv["Inventory Service"] --> InvDB[("Inventory DB")]
    Orders -->|"OrderPlaced event"| Bus[("Event bus / Kafka")]
    Bus --> Pay["Payment Service"] --> PayDB[("Payments DB")]
    Bus --> Ship["Shipping Service"]
    Bus --> Notif["Notification Service"]
    subgraph Platform
      SD[("Service registry / DNS")]
      Cfg[("Config & secrets")]
      Obs["Logs · Metrics · Traces"]
    end
    Orders -.-> SD
    Inv -.-> SD
```

### 4.2 Why discovery is needed

In dynamic environments instance IPs/ports **change constantly** (autoscaling, deploys, crashes, rescheduling). Hard-coded addresses and static config don't work. A **service registry** is a database of **service name → set of live instances (IP:port, metadata, health)**.

### 4.3 Service discovery patterns

```mermaid
flowchart LR
    subgraph CSD["Client-side discovery"]
      C1["Client (smart: LB lib)"] -->|"1. query"| R1[("Registry")]
      C1 -->|"2. pick instance + call"| S1["Service instance"]
    end
    subgraph SSD["Server-side discovery"]
      C2["Client (dumb)"] -->|"1. call service name"| LB2["Router / LB"]
      LB2 -->|"2. query"| R2[("Registry")]
      LB2 -->|"3. forward"| S2["Service instance"]
    end
```

| | **Client-side discovery** | **Server-side discovery** |
|---|---|---|
| Who queries registry | The client (library/sidecar) | A router/LB/proxy (or platform, e.g. Kubernetes Service/kube-proxy) |
| Load balancing | Client picks (RR, P2C, locality-aware, [algorithms](02-load-balancing-algorithms.md)) | Central LB/proxy picks |
| Extra network hop | ❌ none | ✅ one |
| Client complexity | Higher (every language needs library; caching; refresh) | Low (just call a stable name/VIP) |
| Failure behaviour | Client has cached endpoints; resilient to registry blips | LB is critical path (needs HA) |
| Examples | Netflix Eureka + Ribbon, gRPC client LB + xDS, Consul DNS/API, Finagle | AWS ELB + ECS/EKS, **Kubernetes Service + kube-proxy**, NGINX/Envoy with dynamic upstreams |
| Best for | Polyglot-light, performance-critical, many services | Simplicity, heterogeneous clients, platform-managed |

**Registration patterns**
- **Self-registration:** each instance registers itself on start, sends heartbeats/renews a lease, deregisters on shutdown (Eureka, Consul agent API, ZooKeeper ephemeral nodes). Couples service to registry client.
- **Third-party registration:** a **registrar** (orchestrator, sidecar, agent) watches deployments and registers/deregisters instances (Kubernetes controllers, Registrator, Consul-K8s sync). Services stay unaware.

**Liveness:** **TTL/lease + heartbeat** (instance renews every ~10–30 s; expire if missed → eviction), **active health checks** (registry/agent probes HTTP/TCP/gRPC), **ephemeral nodes** (ZooKeeper/etcd lease tied to session). Prefer *readiness* semantics: register only when the instance can take traffic ([LB health checks](01-load-balancers.md#44-health-checks--draining)).

**Registry consistency trade-off (CAP):** **Eureka** is AP — favours availability; may return stale entries but keeps serving during partitions ("self-preservation mode" stops evicting when too many heartbeats are lost). **Consul/etcd/ZooKeeper** are CP (Raft/Zab) — consistent, but a registry quorum loss blocks writes. For discovery, **stale-but-available beats consistent-but-down**; clients should **cache last-known-good** endpoints and tolerate registry outages ([CAP](../02-cap-consistency-availability/01-cap-theorem.md), [consensus](../12-distributed-systems-advanced/01-consensus-paxos-raft.md)).

**Discovery via DNS:** simplest option: `orders.service.consul` / `orders.default.svc.cluster.local` returns A or SRV records. Cons: DNS caching & TTL (see [DNS](../03-networking-dns-cdn/01-domain-name-system.md)), clients that resolve once and pin to an IP, no weights/metadata beyond SRV. Kubernetes: ClusterIP Service = stable virtual IP load-balanced by kube-proxy (iptables/IPVS/eBPF); **headless Service** (`clusterIP: None`) returns pod IPs for client-side balancing (gRPC, StatefulSets).

### 4.4 Service mesh

```mermaid
flowchart LR
    subgraph PodA["Pod: Order service"]
      A["App"] <--> PA["Sidecar proxy (Envoy)"]
    end
    subgraph PodB["Pod: Inventory service"]
      B["App"] <--> PB["Sidecar proxy (Envoy)"]
    end
    PA -->|"mTLS, retries, LB, tracing"| PB
    CP["Control plane (Istio / Linkerd / Consul)"] -.->|"xDS config: endpoints, routes, certs, policies"| PA
    CP -.-> PB
```

- **Data plane:** sidecar proxies (or per-node/eBPF "ambient" proxies) intercept all traffic: **service discovery via control plane (xDS)**, load balancing (P2C/least-request/locality), **mTLS** with automatic cert rotation, retries/timeouts/circuit breaking, traffic splitting (canary), rate limiting, **telemetry** (golden signals, traces).
- **Control plane:** pushes config & identities.
- **Pros:** consistent cross-cutting features in every language without library changes; zero-trust networking; rich traffic control. **Cons:** operational complexity, extra latency (~1–3 ms per hop typical, varies) and resource overhead per pod, debugging difficulty, upgrade coordination. Adopt when you have **many services/languages** and need uniform security/observability; skip for a handful of services.

### 4.5 Resilient service-to-service calls (the "call-site" checklist)

1. **Timeout** every call (derived from the caller's remaining deadline).
2. **Retry** only idempotent/safe ops, with **exponential backoff + jitter** and a **retry budget** (e.g. ≤ 10% extra traffic).
3. **Circuit breaker** to stop hammering a failing dependency; **bulkheads** (separate pools) to contain it.
4. **Fallbacks/graceful degradation** (cached data, default value, hide feature).
5. **Load shedding / back-pressure** on the server side ([Back pressure](../07-asynchronism/03-back-pressure.md)).
6. **Idempotency** + **deadline propagation** + **tracing IDs**.

### 4.6 Decomposition strategies & migration (Strangler Fig)

- **By business capability / subdomain (DDD)** — preferred.
- **By volatility/scale profile** — extract hot or fast-changing parts.
- **Strangler Fig:** put a routing facade (gateway) in front of the monolith, **carve out one capability at a time** into a new service, route its traffic to the new service, repeat; the monolith shrinks ([Cloud patterns](../10-cloud-design-patterns/01-design-and-implementation-patterns.md)). Use **Anti-Corruption Layer** to protect new models from legacy ones and **change-data-capture** to keep data in sync during migration ([CDC](../12-distributed-systems-advanced/06-gossip-quorum-crdt-and-cdc.md)).
- **Data splitting is the hard part:** break foreign keys and joins, replace with API calls/events/denormalised copies.

## 5. Real-world examples

- **Amazon:** moved from a monolith ("Obidos") to service-oriented architecture around 2001–2002 with the mandate that teams expose functionality via service interfaces; "you build it, you run it" and two-pizza teams ([ACM Queue interview with Werner Vogels](https://queue.acm.org/detail.cfm?id=1142065)).
- **Netflix:** migrated from a data-centre monolith to hundreds of AWS microservices after a 2008 database corruption incident; open-sourced **Eureka** (discovery), **Ribbon** (client-side LB), **Hystrix** (circuit breaker), **Zuul** (gateway) — later superseded by gRPC/Envoy-style tooling ([Netflix tech blog](https://netflixtechblog.com/)).
- **Uber:** grew to thousands of microservices; later introduced **domain-oriented microservice architecture (DOMA)** with gateways per domain to tame sprawl ([Uber engineering](https://www.uber.com/blog/microservice-architecture/)).
- **Segment → monolith (2018):** moved destination workers back from many microservices to a single service because operational overhead outweighed benefits ([Segment blog: "Goodbye Microservices"](https://segment.com/blog/goodbye-microservices/)).
- **Amazon Prime Video (2023):** a video-quality monitoring component moved from distributed serverless to a monolith for ~90% cost reduction — an example of choosing the architecture per workload ([Prime Video tech blog](https://www.primevideotech.com/video-streaming/scaling-up-the-prime-video-audio-video-monitoring-service-and-reducing-costs-by-90)).
- **Shopify:** "modular monolith" at huge scale ([Shopify engineering](https://shopify.engineering/shopify-monolith)).
- **Kubernetes:** built-in service discovery (DNS + Services + EndpointSlices); **Consul** (HashiCorp) for multi-platform discovery and mesh; **etcd** is the K8s state store; **ZooKeeper** historically used for discovery (SmartStack/Kafka/HBase).
- **Envoy xDS APIs:** the de facto control-plane protocol for dynamic endpoints (EDS), routes, clusters.

## 6. Hands-on example

### 6.1 Minimal service registry with TTL leases and client-side round robin (Python)

```python
import itertools, threading, time

class Registry:
    """In-memory registry: name -> {instance: lease_expiry}. Real ones: Consul/etcd/Eureka."""
    def __init__(self, ttl: float = 3.0):
        self.ttl, self._svc, self._lock = ttl, {}, threading.Lock()

    def register(self, name, addr):                    # also used as heartbeat/renew
        with self._lock:
            self._svc.setdefault(name, {})[addr] = time.time() + self.ttl

    def deregister(self, name, addr):
        with self._lock:
            self._svc.get(name, {}).pop(addr, None)

    def instances(self, name):
        now = time.time()
        with self._lock:                                # lazy eviction of expired leases
            live = {a: e for a, e in self._svc.get(name, {}).items() if e > now}
            self._svc[name] = live
            return sorted(live)

class Client:
    """Client-side discovery: caches endpoints, refreshes periodically, round-robins."""
    def __init__(self, registry, name, refresh=1.0):
        self.reg, self.name, self.refresh = registry, name, refresh
        self._cache, self._ts, self._rr = [], 0.0, itertools.count()
    def pick(self):
        if time.time() - self._ts > self.refresh:
            fresh = self.reg.instances(self.name)
            if fresh or not self._cache:                # keep last-known-good if registry returns nothing
                self._cache = fresh
            self._ts = time.time()
        if not self._cache:
            raise RuntimeError("no instances")
        return self._cache[next(self._rr) % len(self._cache)]

if __name__ == "__main__":
    reg = Registry(ttl=1.0)
    for a in ("10.0.0.1:8080", "10.0.0.2:8080", "10.0.0.3:8080"):
        reg.register("orders", a)
    c = Client(reg, "orders", refresh=0.2)
    print([c.pick() for _ in range(6)])
    # instance .2 crashes: it stops heartbeating; others keep renewing
    for _ in range(5):
        time.sleep(0.4)
        reg.register("orders", "10.0.0.1:8080"); reg.register("orders", "10.0.0.3:8080")
    print("live:", reg.instances("orders"))
    print([c.pick() for _ in range(4)])
```

Run it: after ~2 s the crashed instance's lease expires and the client stops routing to it.

### 6.2 Kubernetes Service discovery (server-side) and headless Service (client-side)

```yaml
apiVersion: v1
kind: Service
metadata: { name: orders }
spec:
  selector: { app: orders }
  ports: [ { port: 80, targetPort: 8080 } ]      # ClusterIP VIP; kube-proxy balances per connection
---
apiVersion: v1
kind: Service
metadata: { name: orders-headless }
spec:
  clusterIP: None                                  # DNS returns all ready pod IPs -> client-side LB (gRPC round_robin)
  selector: { app: orders }
  ports: [ { port: 8080 } ]
```

```bash
# inside any pod
curl http://orders.default.svc.cluster.local/healthz       # ClusterIP
nslookup orders-headless.default.svc.cluster.local         # multiple A records (pod IPs)
```

### 6.3 Consul service definition with health check

```json
{
  "service": {
    "name": "orders",
    "port": 8080,
    "tags": ["v2", "canary"],
    "check": { "http": "http://localhost:8080/healthz", "interval": "5s", "timeout": "1s",
               "deregister_critical_service_after": "60s" }
  }
}
```
Query: `dig @127.0.0.1 -p 8600 orders.service.consul SRV` or `GET /v1/health/service/orders?passing`.

### 6.4 Capacity/latency/availability math for a call chain

```
Gateway → Orders → Inventory → Pricing → Promotions   (4 sync hops, each p99 = 50 ms, availability 99.9%)
Chain availability:   0.999^5 ≈ 99.5%  (≈ 44 h downtime/yr)  vs single service 99.9% (≈ 8.8 h)
p99 latency (worst case if they stack): ≈ 5 × 50 = 250 ms; tail amplification: P(any of 5 calls > p99) ≈ 1 − 0.99⁵ ≈ 4.9%
=> The user-facing p95 ≈ the individual p99. Fixes: parallelise independent calls, cache, hedged requests,
   async events, merge chatty services, set deadlines (budget 300 ms total, propagate remaining).
```

## 7. Trade-offs & decision guide

| Decision | Choose A when | Choose B when |
|---|---|---|
| **Monolith/modular monolith** vs **Microservices** | Small team (< ~15–20 devs), early product, domain unclear, simple ops | Many teams needing independent release cadence, divergent scaling (e.g. search vs checkout), clear bounded contexts, strong platform/DevOps maturity |
| Sync vs async between services | Need immediate answer; simple query | Workflows, fan-out, spikes, loose coupling, cross-domain commands |
| Client-side vs server-side discovery | Performance/locality-aware balancing; gRPC; few languages | Simplicity; many client types; platform-provided (K8s) |
| Registry type | **AP** (Eureka) for availability-first; **CP** (Consul/etcd) for stronger consistency & KV/locks | — |
| DNS-based vs registry API | Simplicity, ubiquity | Need health, metadata, weights, fast updates |
| Mesh vs libraries | Many services/languages; zero-trust; uniform policy | Few services; latency-sensitive; want less moving parts |
| DB per service vs shared DB | Autonomy, independent scaling/evolution | Very early or tightly coupled (accept coupling knowingly) |
| Orchestration vs choreography (sagas) | Complex, ordered workflows; central visibility | Simple, loosely coupled flows; fewer participants |

**Rule of thumb:** *"Start with a well-structured modular monolith; extract services along stable seams when team/scale pain is real."* Microservices solve **organisational scaling** more than raw performance.

## 8. Common pitfalls & anti-patterns

- ❌ **Distributed monolith:** shared DB, lock-step deploys, synchronous call chains.
- ❌ **Nanoservices:** too fine-grained → chatty, latency, ops overhead.
- ❌ **Shared database** across services (hidden coupling, schema lock-in).
- ❌ **No timeouts/circuit breakers** → one slow dependency cascades into a system-wide outage.
- ❌ **Synchronous chains** of 5+ calls; **retry storms** across layers (retries multiply: 3 retries × 3 layers = 27× load).
- ❌ **Starting with microservices** for a product without product–market fit.
- ❌ **Skipping platform investment** (CI/CD, observability, service templates) — each team reinvents the wheel.
- ❌ **Discovery misuse:** clients resolve once and pin; registries without health/lease → routing to dead nodes; registry as SPOF (no client cache).
- ❌ **Heartbeats too slow/fast:** slow → long black-hole window; fast → flapping/registry load; avoid evicting en masse during network partitions (self-preservation).
- ❌ **Breaking API changes** without versioning/contract tests.
- ❌ **Distributed transactions via 2PC** across services in hot paths; use sagas/outbox/idempotency.
- ⚠️ **Entity services anti-pattern** (CRUD wrappers per table) instead of capability services.
- ⚠️ **Mesh adoption too early** — complexity before value.
- ⚠️ **Ignoring Conway's law** — architecture mirrors team boundaries; reorganise teams with services.

## 9. Interview question bank

| # | Question | Level | Where it shows up | What a strong answer covers |
|---|---|---|---|---|
| 1 | What is the application layer and why separate it from the web layer? | Beginner | Roadmap node | Independent scaling/config, SRP, security zoning, loose coupling |
| 2 | Monolith vs microservices — trade-offs? | Beginner | Any design | Deploy/scale/team autonomy vs complexity, latency, consistency; modular monolith |
| 3 | When would you NOT use microservices? | Intermediate | Judgement | Small team, unclear domain, low scale, weak DevOps; examples (Segment, Prime Video) |
| 4 | How do you decide service boundaries? | Intermediate | Decomposition | DDD bounded contexts, capabilities, data ownership, change frequency, team ownership, avoid chatty cuts |
| 5 | What is service discovery and why needed? | Beginner | Roadmap node | Dynamic IPs, registry, health; hard-coded addresses fail |
| 6 | Client-side vs server-side discovery? | Intermediate | Core | Who queries registry; hop count; complexity; examples (Eureka vs K8s Service) |
| 7 | How do instances register and how are dead ones removed? | Intermediate | Registry internals | Self vs third-party registration; heartbeats/leases/ephemeral nodes; health checks; self-preservation |
| 8 | Consul/etcd vs Eureka — consistency choices? | Advanced | CAP | CP vs AP; stale reads vs unavailability; client caching |
| 9 | How does Kubernetes do service discovery? | Intermediate | Platform | CoreDNS, Services, kube-proxy, EndpointSlices, headless, readiness |
| 10 | What is a service mesh? When is it worth it? | Advanced | Platform | Sidecar data plane, control plane, mTLS, traffic mgmt, cost/complexity |
| 11 | How do microservices handle data consistency/transactions? | Advanced | Orders/payments | DB per service, sagas, outbox, idempotency, eventual consistency |
| 12 | How would you do a query joining data from multiple services? | Intermediate | Reporting/APIs | API composition, BFF, CQRS/materialised views, avoid distributed joins |
| 13 | How do you prevent cascading failures between services? | Advanced | Reliability | Timeouts, retries w/ budgets, circuit breakers, bulkheads, load shedding, async |
| 14 | How would you migrate a monolith to microservices? | Advanced | Migration | Strangler fig, ACL, seams, data splitting, CDC, incremental, metrics |
| 15 | Sync vs async communication between services — how do you choose? | Intermediate | Design | Coupling, latency, availability math, event-driven, idempotency |
| 16 | How do you secure service-to-service traffic? | Intermediate | Security | mTLS, SPIFFE identities, token propagation, network policy, least privilege |
| 17 | How do you test microservices? | Intermediate | Quality | Pyramid, contract tests (Pact), component tests, canary/synthetic, testing in prod |
| 18 | What is a distributed monolith and how do you avoid it? | Intermediate | Anti-pattern | Shared DB, lock-step deploys, chatty sync; fix boundaries/ownership |
| 19 | How do you version and evolve APIs between services? | Intermediate | Contracts | Backward compat, additive changes, expand/contract, consumer-driven contracts |
| 20 | How does DNS-based discovery differ from a registry? | Intermediate | Trade-offs | TTL staleness, SRV, caching clients; richer metadata/health in registries |

## 10. Worked answers

### Q: Should we build this as a monolith or microservices? (A new marketplace app; 12 engineers; expect 10× growth in 2 years.)

**Model answer**

**Recommendation: start with a *modular monolith*, designed to be split later.** Reasoning:

1. **Team and domain maturity.** 12 engineers can't staff independent on-call, CI/CD and observability for 15 services; the domain boundaries (listings vs orders vs payments) are not yet proven — wrong cuts are expensive in microservices (cross-service changes, data migrations) and cheap in a monolith (refactor inside one repo/transaction).
2. **Operational cost.** Microservices add the "distributed systems tax": network failure modes, service discovery, tracing, versioning, distributed transactions. Early product velocity matters more.
3. **Performance.** In-process calls (ns) vs network calls (ms); ACID transactions across modules are free in one DB.
4. **Preserve the option to split:** enforce **module boundaries** (separate packages with explicit public interfaces, no cross-module table access, per-module DB schemas, internal events), use an in-process event bus, keep a clear anti-corruption layer for third-party integrations, and **no shared mutable globals**. Add architecture tests that fail the build on illegal dependencies.
5. **Scale path:** the monolith is stateless ⇒ **horizontally scalable behind a load balancer** ([03](03-horizontal-scaling.md)) with DB replicas/cache; most products reach millions of users this way (Shopify, Stack Overflow).
6. **When to extract a service** (triggers): (a) a component needs a very different scaling profile (search, media processing, notifications), (b) a team needs independent release cadence, (c) different reliability/compliance isolation (payments/PCI), (d) different tech needs (ML inference), (e) deploy contention or build times. Extract using the **Strangler Fig** with a gateway; start with leaf/edge capabilities (notifications, image processing, search) that have few synchronous dependencies.
7. **If the company already has a strong platform team and 100+ engineers**, microservices from day one for clearly separate domains can make sense.

**Follow-ups**
- *What if they insist on microservices from the beginning?* Start with 3–5 coarse-grained services aligned with team boundaries, a shared platform template (logging, tracing, auth, health, deployment), contracts in a monorepo, and an explicit rule: no shared DB.
- *How do you keep modular monolith boundaries honest?* Static analysis (ArchUnit/import-linter), module-owned schemas, code owners, and publishing domain events instead of calling across modules.
- *Counter-example?* Segment re-consolidated microservices into one service after operational pain; Amazon Prime Video moved one pipeline back to a monolith to cut costs by ~90%.

### Q: Explain service discovery. Compare client-side and server-side discovery and describe how registration and health work.

**Model answer**

*Why:* instances are ephemeral; IP:port change with autoscaling, deploys, failures. Consumers need a stable *name* → *current healthy endpoints* mapping.

*Registry:* a highly-available store of `service → instances (addr, port, metadata, health, zone)`. Options: **Consul**, **etcd/ZooKeeper** (CP, consensus-based), **Eureka** (AP, peer replication), **Kubernetes** API (etcd-backed; exposed via CoreDNS + Services/EndpointSlices), cloud-native (AWS Cloud Map, ECS Service Connect).

*Registration:*
- **Self-registration** — instance calls the registry on startup with a TTL lease and renews periodically (heartbeat 10–30 s, expiry 3× heartbeat); deregisters on graceful shutdown (SIGTERM handler: deregister → drain → exit). Simple but couples app to registry SDK.
- **Third-party** — platform/sidecar registers on the app's behalf (K8s endpoints controller adds pod IP when **readiness** passes). Keeps apps clean.

*Health:* TTL lease expiry (crash detection), active probes by registry/agent (HTTP /healthz), and *passive* outlier detection by clients/proxies. Register as available only when **ready** (not just alive).

*Consuming:*
- **Client-side:** client library/sidecar fetches/watches endpoints, caches them, and balances (round robin, P2C, locality-aware zone preference) → no extra hop, rich policies; cost: logic in every client/language, stale caches; keep last-known-good if registry unavailable.
- **Server-side:** client calls a stable VIP/DNS name; a router/LB/kube-proxy resolves & balances → thin clients; extra hop; the router must be HA. Kubernetes `ClusterIP` is server-side; **headless** services + gRPC `round_robin` is client-side.

*Failure scenarios:* (1) **Registry outage** → clients continue with cached endpoints (don't fail closed); (2) **network partition** → AP registries serve stale data but stay up (Eureka self-preservation avoids mass eviction); CP registries may refuse writes on the minority side; (3) **zombie instance** (process hung, but heartbeat thread alive) → add application-level health checks; (4) **thundering herd** of watchers on mass change → jittered refresh/long-poll/streaming (xDS) with delta updates.

*Mesh:* in Istio/Linkerd, the control plane (watching Kubernetes) pushes endpoint lists to sidecars via xDS; apps just call `http://orders`; sidecar does client-side balancing — client-side semantics, server-side ergonomics.

**Follow-ups**
- *DNS as discovery?* Works (K8s, Consul DNS) but TTL caching and clients that resolve once cause stale routing; fine for coarse-grained, bad for fast churn without short TTL and re-resolution.
- *How do you do zone-aware routing?* Registry metadata (zone/region); balancers prefer same-zone instances with overflow to others → cuts latency & cross-AZ cost.
- *How does discovery interact with deployments?* New version registers with tag/weights → canary via weighted routing; old instances deregister + drain.

### Q: You split an order flow into Orders, Inventory, Payment and Shipping services. A customer places an order. How do you keep data consistent and handle failures?

**Model answer**

No cross-service ACID transaction; use a **saga** with **idempotent steps**, **compensations** and the **outbox pattern**.

*Flow (orchestrated saga, central Order Orchestrator or the Order service):*
1. `POST /orders` (with `Idempotency-Key`) → Order service writes order `PENDING` + an **outbox** event in **one local transaction**.
2. Outbox relay publishes `OrderCreated` → Inventory reserves stock (`RESERVED`; with a TTL reservation) → emits `StockReserved`/`StockRejected`.
3. Payment charges the card (idempotent with the order ID as key) → `PaymentSucceeded`/`PaymentFailed`.
4. Shipping creates a shipment → `ShipmentScheduled`. Order becomes `CONFIRMED`.
5. **Failure → compensation:** if Payment fails, Orchestrator issues `ReleaseStock` and marks `CANCELLED`; if Shipping fails, `RefundPayment` + `ReleaseStock`. Compensations must be **idempotent and retriable**; some actions are not reversible (email sent) → order steps so irreversible ones come last.
6. **Delivery semantics:** at-least-once messaging ⇒ every consumer dedupes by event/message ID ([Idempotent operations](../07-asynchronism/04-idempotent-operations.md)); keep a `processed_events` table per consumer.
7. **Timeouts & stuck sagas:** saga state machine persisted; timers for steps; dead-letter queue and a repair UI/process.
8. **Isolation anomalies:** since steps are visible before the saga completes (no isolation), use **semantic locks** (order status `PENDING`), commutative updates, or reservation records.
9. **Observability:** correlation ID across events; saga dashboard; alerts on saga age.

*Choreography vs orchestration:* choreography (each service reacts to events) has less coupling to a coordinator but is hard to follow beyond ~3–4 services; orchestration centralises logic and visibility at the cost of a coordinator that knows the flow ([messaging patterns](../10-cloud-design-patterns/03-messaging-patterns.md), [Sagas & 2PC](../12-distributed-systems-advanced/02-distributed-transactions-saga-2pc.md)).

*What about 2PC?* Blocking, couples availability, unsupported by many NoSQL/queue systems, poor at scale — avoid across microservices.

**Follow-ups**
- *User sees "order placed" but payment later fails?* Show `PENDING`, notify on completion/failure; design UX for async.
- *Exactly-once?* Not available end-to-end; achieve effectively-once through idempotency + outbox + inbox.
- *What if Inventory is down?* Order stays PENDING, retry with backoff via queue; or fail fast with 503 and let client retry (depends on business tolerance).

### Q: Seven sync hops in a request path give a p99 of 900 ms and 99.3% availability. How do you improve it without rewriting everything?

**Model answer**

1. **Measure first:** distributed traces → critical path, per-hop latency/error contribution, fan-out and serial dependencies.
2. **Remove or parallelise hops:** call independent downstreams concurrently (latency = max not sum); merge chatty services or move to a **BFF/gateway aggregation** layer; denormalise read data via events (**materialised view**) so most requests are local.
3. **Cache** at edge/BFF/service (TTL + stale-while-revalidate); **hedged requests** for tail latency (send a backup after p95 to another replica; budget ≤ 5% extra).
4. **Make non-critical hops optional:** recommendations/ads/personalisation behind **timeouts + fallbacks** (render without them).
5. **Async for non-essential work:** emit events instead of calling (analytics, notifications, email).
6. **Resilience:** per-hop deadlines from a global budget (e.g. 400 ms), circuit breakers, bulkheads, retry budgets, load shedding — raises effective availability because failures are contained/degrade gracefully instead of propagating.
7. **Availability:** serial 0.999⁷ ≈ 99.3% → degrade optional dependencies to *soft* dependencies so only the hard-core (e.g. 3 hops) count: 0.999³ ≈ 99.7%; add redundancy/multi-AZ for those.
8. **Locality:** same-AZ routing, connection reuse/HTTP2/gRPC, avoid cross-region calls in the hot path.
9. **Re-evaluate boundaries:** if two services always change and deploy together or call each other on nearly every request, merge them.

**Follow-ups**
- *Why does p99 matter more with fan-out?* With 7 calls each at p99=100 ms, ~6.8% of requests see at least one slow call ⇒ the system's p93 ≈ the component's p99.
- *Would a mesh fix this?* It standardises retries/timeouts/telemetry but doesn't remove hops; fix architecture first.

## 11. Interviewer's perspective

- **Probing:** Judgement, not buzzwords. Can you articulate the *costs* of microservices and *when* they pay off? Do you understand discovery as a failure-tolerant data problem, not just "use Consul"?
- 🟢 **Green flags:** proposes modular monolith first / extraction triggers; DB-per-service + sagas/outbox; sync vs async reasoning with availability math; client vs server-side discovery with caching/health; timeouts/circuit breakers/retry budgets; strangler migration; mentions platform/observability needs.
- 🔴 **Red flags:** "microservices because Netflix"; shared database; synchronous chains without timeouts; no answer for transactions; discovery = hard-coded IPs/DNS only; ignoring operational overhead; nanoservices per table.
- **Typical follow-up chain:** *monolith or micro?* → *how do services find each other?* → *what if the registry is down?* → *how do you do the order transaction?* → *one dependency is slow — what happens?* → *how do you deploy 40 services safely?* → *how would you migrate?*

## 12. Cheat sheet

1. **Tiers:** web → application → data; split for independent scaling and clearer responsibilities.
2. **Microservices = independent deploy + own data + business-capability boundaries**; cost = distributed-systems complexity. **Default: modular monolith first.**
3. **Distributed monolith** (shared DB, lock-step deploys) is the worst of both worlds.
4. **Discovery:** registry of live instances; **client-side** (client balances, no hop) vs **server-side** (router/K8s Service, one hop).
5. Registration: **self** vs **third-party**; liveness via **heartbeat leases / health checks**; register on **ready**.
6. **Eureka = AP, Consul/etcd/ZK = CP**; clients should **cache last-known-good**.
7. **Mesh** = sidecars + control plane for mTLS, retries, LB, telemetry — adopt only at real scale.
8. Chain availability multiplies: **0.999⁵ ≈ 99.5%**; reduce sync hops, parallelise, degrade gracefully.
9. Cross-service consistency = **sagas + outbox + idempotent consumers**, not 2PC.
10. Migrate with **Strangler Fig**; split data last and carefully.

## 13. Further reading

- Martin Fowler & James Lewis — [Microservices](https://martinfowler.com/articles/microservices.html) · Fowler — [MonolithFirst](https://martinfowler.com/bliki/MonolithFirst.html)
- Chris Richardson — [microservices.io patterns](https://microservices.io/patterns/index.html) (incl. [service discovery](https://microservices.io/patterns/client-side-discovery.html), [saga](https://microservices.io/patterns/data/saga.html))
- Segment — [Goodbye Microservices](https://segment.com/blog/goodbye-microservices/) · Shopify — [Under Deconstruction: The State of Shopify's Monolith](https://shopify.engineering/shopify-monolith)
- Kubernetes — [Service](https://kubernetes.io/docs/concepts/services-networking/service/) · [DNS for Services and Pods](https://kubernetes.io/docs/concepts/services-networking/dns-pod-service/)
- Consul — [Service discovery docs](https://developer.hashicorp.com/consul/docs/concepts/service-discovery) · Envoy — [xDS overview](https://www.envoyproxy.io/docs/envoy/latest/api-docs/xds_protocol)
- [System Design Primer — Application layer, Microservices, Service discovery](https://github.com/donnemartin/system-design-primer#application-layer)
- Related: [Horizontal scaling](03-horizontal-scaling.md) · [API gateway](05-api-gateway.md) · [Resiliency patterns](../11-reliability-resiliency-security/02-resiliency-patterns.md) · [Messaging patterns](../10-cloud-design-patterns/03-messaging-patterns.md) · [E-commerce case study](../13-case-studies/22-ecommerce-amazon.md)
