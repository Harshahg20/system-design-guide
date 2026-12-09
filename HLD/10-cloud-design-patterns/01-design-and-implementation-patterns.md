# Cloud Design Patterns — Design & Implementation

> **Roadmap node(s):** Cloud Design Patterns (Ambassador, Anti-Corruption Layer, Backends for Frontend, Compute Resource Consolidation, External Configuration Store, Gateway Aggregation, Gateway Offloading, Gateway Routing, Leader Election, Pipes and Filters, Sidecar, Strangler Fig) · **Level:** Intermediate · **Read time:** ~45 min
> **Prerequisites:** [Microservices & service discovery](../04-load-balancing-and-app-layer/04-microservices-and-service-discovery.md), [API gateway](../04-load-balancing-and-app-layer/05-api-gateway.md), [Load balancers](../04-load-balancing-and-app-layer/01-load-balancers.md)

## 1. TL;DR

- These twelve patterns are about **how you structure and deploy components** so that a distributed system stays evolvable: where cross-cutting code lives (sidecar, ambassador, gateway offloading), how clients talk to many services (aggregation, routing, BFF), and how you migrate or integrate legacy code (strangler fig, anti-corruption layer).
- **Sidecar / Ambassador** move networking, TLS, retries and telemetry out of application code and into a co-located process — this is the foundation of every service mesh.
- **Gateway Offloading / Routing / Aggregation** are three different jobs of the same edge component ([API gateway](../04-load-balancing-and-app-layer/05-api-gateway.md)); **BFF** says "one gateway per client type".
- **Strangler Fig** is the *only* sane way to replace a big legacy system: route a slice of traffic to the new system, grow the slice, delete the old code.
- **Anti-Corruption Layer (ACL)** stops a legacy or third-party domain model from leaking into your clean model.
- **Leader Election** picks one coordinator among equals — use a lease in etcd/ZooKeeper/DynamoDB, never roll your own consensus (deep dive: [Raft](../12-distributed-systems-advanced/01-consensus-paxos-raft.md)).

## 2. Why this matters in interviews

- Almost every HLD answer that says "microservices" gets the follow-up *"how do clients call 20 services?"* (aggregation / BFF) and *"how do you roll out TLS, tracing and retries consistently across 200 services?"* (sidecar / mesh).
- "We have a 12-year-old monolith — how do you migrate?" is a staff-level classic; the expected answer is **strangler fig + anti-corruption layer**, never a big-bang rewrite.
- "Only one instance should run the cron / consume this partition / do compaction" → leader election with **fencing tokens**.
- Interviewers use these names as shared vocabulary. Using the right name shows you have seen production systems; understanding the **trade-off** (extra hop, extra latency, new operational burden) shows seniority.
- Frequently reported at: Amazon, Microsoft, Uber, Netflix (microservice-migration and edge-layer discussions). *Implied by: microservices, API gateway, service mesh topics.*

## 3. Core concepts (from first principles)

Cloud applications are many small processes on unreliable networks. Three recurring problems appear:

1. **Cross-cutting concerns** (TLS, auth, retries, logging, config, rate limiting) are needed by every service. Copy-pasting a library into each language/runtime does not scale. → *Sidecar, Ambassador, Gateway Offloading.*
2. **Client ↔ service topology** — mobile clients should not make 15 round-trips over a 4G link, and different clients need different payloads. → *Gateway Aggregation, Gateway Routing, BFF.*
3. **Change over time** — systems must be migrated, integrated with models you do not control, and coordinated. → *Strangler Fig, Anti-Corruption Layer, External Config Store, Leader Election, Compute Resource Consolidation, Pipes & Filters.*

```mermaid
flowchart LR
    subgraph Edge
      GW["API Gateway: offloading + routing + aggregation"]
      BFF1["BFF: Mobile"]
      BFF2["BFF: Web"]
    end
    subgraph Pod
      APP["App container"] --- SC["Sidecar / Ambassador proxy"]
    end
    Client --> GW --> BFF1 & BFF2
    BFF1 --> SC
    SC --> Svc["Downstream services"]
    Legacy["Legacy system"] --- ACL["Anti-corruption layer"] --- Svc
```

| Pattern | One-line purpose | Typical tech |
|---|---|---|
| Ambassador | Out-of-process helper for *outbound* calls | Envoy, Linkerd proxy |
| Anti-Corruption Layer | Translate between two domain models | Adapter/facade service |
| Backends for Frontend | One backend per client type | GraphQL/BFF services |
| Compute Resource Consolidation | Pack many tasks into one compute unit | K8s pods, Lambda handlers |
| External Configuration Store | Config outside the deployable | Consul, AWS AppConfig, etcd |
| Gateway Aggregation | One client call → many backend calls | Kong, GraphQL, Apollo |
| Gateway Offloading | Gateway does TLS/auth/rate limit | NGINX, Kong, AWS API GW |
| Gateway Routing | One endpoint → many services by path/header | Envoy, ALB, Istio gateway |
| Leader Election | Choose one coordinator | etcd, ZooKeeper, Consul |
| Pipes and Filters | Chain of independent processing stages | Unix pipes, Kafka Streams |
| Sidecar | Co-located helper process in same pod/host | Istio/Envoy, Dapr, Fluent Bit |
| Strangler Fig | Incremental migration behind a facade | Gateway + feature flags |

---

## Pattern 1: Ambassador

**Problem.** A service must call remote dependencies reliably (retries, timeouts, circuit breaking, TLS, metrics). Implementing this in every language/framework leads to inconsistent behaviour, and legacy apps cannot be modified at all.

**Solution.** Deploy an **out-of-process proxy next to the client** (same host/pod) that handles all *outbound* networking on behalf of the application. The app talks to `localhost:port`; the ambassador does service discovery, retries, circuit breaking, mTLS, and emits telemetry. It is a *specialisation of the sidecar* focused on outbound connectivity.

**How it works.**

```mermaid
sequenceDiagram
    participant App
    participant Amb as Ambassador (localhost)
    participant Svc as Remote service
    App->>Amb: HTTP call to localhost:9001
    Amb->>Amb: discover endpoint, mTLS, timeout
    Amb->>Svc: request (attempt 1)
    Svc--xAmb: 503
    Amb->>Svc: retry with backoff (attempt 2)
    Svc-->>Amb: 200 OK
    Amb-->>App: 200 OK (+ metrics emitted)
```

**When to use.** Polyglot fleets; legacy apps you cannot change; you want one place to implement retries/TLS/telemetry; client-side concerns that must not depend on app deploys.
**When NOT to use.** Latency-critical paths where even ~0.2–1 ms of local hop matters (use in-process library); tiny deployments where a library is simpler; when you cannot afford the extra CPU/memory per pod (a proxy per pod adds up — e.g. 50 MB × 5,000 pods).

**Real-world example.** Envoy as an outbound proxy under Istio/AWS App Mesh; Twitter's Finagle-style clients moved out of process by Linkerd; Google's Cloud SQL Auth Proxy (an ambassador that handles auth + TLS to Cloud SQL); `twemproxy` for Redis connections; HashiCorp Consul Connect proxies.

**Config sketch** (Envoy cluster with retries and circuit breaking):

```yaml
clusters:
- name: payments
  connect_timeout: 0.5s
  type: STRICT_DNS
  circuit_breakers:
    thresholds: [{max_connections: 100, max_pending_requests: 50, max_retries: 3}]
  load_assignment:
    cluster_name: payments
    endpoints: [{lb_endpoints: [{endpoint: {address: {socket_address: {address: payments.svc, port_value: 8443}}}}]}]
# route-level: retry_policy: {retry_on: "5xx,connect-failure", num_retries: 2, per_try_timeout: 0.3s}
```

**Interview questions.**
- *Ambassador vs sidecar?* Ambassador = a sidecar whose job is **outbound proxying**. Sidecar is the general "co-located helper" pattern (logging agent, config reloader, ambassador, adapter).
- *Ambassador vs API gateway?* The gateway is a shared **edge** component for inbound client traffic; the ambassador is per-instance and handles **east-west outbound** traffic.
- *Cost?* An extra network hop on localhost, extra memory per instance, and a new component to upgrade fleet-wide (that is why meshes have control planes).

---

## Pattern 2: Anti-Corruption Layer (ACL)

**Problem.** Your new system has to integrate with a legacy or third-party system whose domain model, data formats, and quirks (e.g. `CUST_TYPE = 'X7'`, SOAP envelopes, 3-letter status codes) would **contaminate** your clean domain model if you adopted them directly.

**Solution.** Insert a **translation layer** (adapter/facade + translator) between the two subsystems. The ACL converts concepts, protocols and error semantics in both directions so that neither side needs to change. The term comes from Domain-Driven Design (Eric Evans).

**How it works.**

```mermaid
flowchart LR
    New["New service (clean domain model)"] --> ACL["Anti-Corruption Layer: facade + translator + adapter"]
    ACL --> Legacy["Legacy / 3rd-party system (messy model)"]
    ACL -. "maps CUST_TYPE X7 to Customer.Premium" .-> New
```

**When to use.** Migrations (together with Strangler Fig); integrating acquired companies' systems; wrapping vendor APIs (Salesforce, SAP, payment gateways) so you can swap vendors; protecting a bounded context.
**When NOT to use.** Both systems already share a model; a trivial one-field mapping (an ACL is overkill); when the ACL becomes a **permanent** bottleneck/ownership problem — decide who owns it and whether it has a sunset date.

**Real-world example.** Wrapping Stripe/Adyen behind your own `PaymentProvider` interface; Amazon's "Selling Partner API" wrappers; during a mainframe-to-microservice migration the ACL exposes REST/JSON over COBOL copybooks/MQ; Azure Architecture Center uses it with Strangler Fig.

**Code sketch** (Python):

```python
# new domain model
from dataclasses import dataclass
@dataclass(frozen=True)
class Customer: id: str; tier: str; active: bool

class LegacyCrmClient:               # messy external API
    def get(self, cid): return {"CUST_NO": cid, "CUST_TYPE": "X7", "STAT": "A"}

class CustomerAcl:                   # the anti-corruption layer
    TIER = {"X7": "premium", "X1": "basic"}
    def __init__(self, legacy: LegacyCrmClient): self._legacy = legacy
    def get_customer(self, cid: str) -> Customer:
        r = self._legacy.get(cid)
        return Customer(r["CUST_NO"], self.TIER.get(r["CUST_TYPE"], "basic"), r["STAT"] == "A")

if __name__ == "__main__":
    print(CustomerAcl(LegacyCrmClient()).get_customer("42"))
```

**Interview questions.**
- *ACL vs Adapter pattern?* Adapter is a class-level GoF pattern converting an interface ([LLD adapter](../../LLD/03-structural-patterns/01-adapter.md)); ACL is an **architectural** layer that also translates *semantics* (domain concepts, invariants, error models) and may be a whole service.
- *Where does it live?* In the **new** system's boundary (owned by the team that wants protection) — either library inside the service or a separate service if shared.
- *Failure modes?* Performance (extra hop and mapping), semantic drift when legacy changes, becoming a dumping ground of business logic.

---

## Pattern 3: Backends for Frontend (BFF)

**Problem.** A single general-purpose API serves web, iOS, Android, smart TV, partner clients. Each needs different payload shapes, aggregation, pagination, and release cadence. The shared API becomes bloated, every change risks another client, and mobile clients over-fetch.

**Solution.** Create **one backend per frontend experience** (e.g. `web-bff`, `mobile-bff`) owned by the **same team** as that frontend. Each BFF aggregates downstream services and shapes data for its client. (Coined by Sam Newman / SoundCloud.)

**How it works.**

```mermaid
flowchart LR
    Web --> WBFF["Web BFF"]
    iOS --> MBFF["Mobile BFF"]
    Android --> MBFF
    TV --> TBFF["TV BFF"]
    WBFF & MBFF & TBFF --> U["User svc"]
    WBFF & MBFF & TBFF --> O["Order svc"]
    WBFF & MBFF & TBFF --> C["Catalog svc"]
```

**When to use.** Clients have materially different needs; frontend teams want release independence; mobile bandwidth matters; you want client-specific auth/session handling.
**When NOT to use.** One client type, or nearly identical clients (use plain gateway + GraphQL); small team that cannot own N backends — duplication of logic across BFFs becomes a maintenance trap (put shared logic in downstream services, not in the BFFs).

**Real-world example.** SoundCloud and Netflix (the Netflix API moved from one generic REST API to client-specific "adapter" scripts, later to GraphQL federation); Spotify; Airbnb's GraphQL-based BFF; AWS AppSync as managed BFF; Apollo Federation.

**Config sketch** (GraphQL BFF resolver composing services):

```js
// mobile-bff: one round-trip, trimmed payload
const resolvers = { Query: { home: async (_, {userId}, {api}) => {
  const [user, orders] = await Promise.all([api.user(userId), api.orders(userId, {limit: 3})]);
  return { greeting: `Hi ${user.firstName}`, recentOrders: orders.map(o => ({id: o.id, status: o.status})) };
}}};
```

**Interview questions.**
- *BFF vs API gateway?* Gateways are generic edge infrastructure (auth, routing); a BFF is **application code** with client-specific business-view logic; they are usually stacked: gateway → BFF.
- *BFF vs GraphQL?* GraphQL lets one backend serve different shapes via client queries; BFF gives separate deployables and ownership. Many orgs use GraphQL **inside** a BFF.
- *Risk?* Duplicated logic and drift between BFFs; mitigate by pushing domain logic down into services.

---

## Pattern 4: Compute Resource Consolidation

**Problem.** Dozens of small tasks (a scheduler, an image resizer, a notifier) each run in their own VM/container. Utilisation is 5–10 %, and you pay per instance, deploy per instance, and monitor per instance.

**Solution.** **Consolidate multiple tasks/workloads into a single compute unit** (process, container, pod, VM) so they share resources and management overhead. Group tasks with similar scaling, lifecycle, processing, and network characteristics.

**How it works.**

```mermaid
flowchart LR
    subgraph Before
      T1["Task A VM"]; T2["Task B VM"]; T3["Task C VM"]
    end
    subgraph After
      HOST["One host/pod: A + B + C modules, shared thread pool"]
    end
    Before --> After
```

**When to use.** Low-utilisation tasks with compatible scaling and security profiles; cost-sensitive internal tools; many tiny Lambda-like handlers sharing a runtime.
**When NOT to use.** Tasks with different scaling profiles (one needs 100 pods, other 2), fault-isolation needs (a leak in A kills B — see [Bulkhead](../11-reliability-resiliency-security/02-resiliency-patterns.md#pattern-1-bulkhead)), different security/compliance zones, or when team autonomy suffers. It is the **opposite** tension to microservices — be explicit about the trade-off.

**Real-world example.** Kubernetes bin-packing multiple containers per node/pod; a "worker" process hosting several Celery queues; modular monoliths; AWS Lambda functions that bundle several related routes behind a single handler to reduce cold starts; Azure Functions apps hosting multiple functions.

**Config sketch** (K8s pod with resource requests/limits to contain noisy neighbours):

```yaml
containers:
- {name: resizer,  image: app/resizer,  resources: {requests: {cpu: 100m, memory: 128Mi}, limits: {cpu: 500m, memory: 256Mi}}}
- {name: notifier, image: app/notifier, resources: {requests: {cpu: 50m,  memory: 64Mi},  limits: {cpu: 200m, memory: 128Mi}}}
```

**Interview questions.**
- *Isn't this against microservices?* It trades isolation for efficiency — modular deployment units can be consolidated while logically separate (modular monolith).
- *How do you prevent noisy neighbours?* cgroup limits/quotas, per-task thread pools (bulkheads), separate processes inside the unit.
- *When to split back?* When scaling or failure profiles diverge, or deploy conflicts slow teams.

---

## Pattern 5: External Configuration Store

**Problem.** Configuration baked into the deployable (config files, env vars in images) requires redeploys to change, differs subtly between instances, and secrets leak into repos.

**Solution.** Move configuration to a **central external store** (key-value + versioning + access control + change notifications). Apps read at start-up, cache locally, and subscribe/poll for changes; secrets use a dedicated vault.

**How it works.**

```mermaid
sequenceDiagram
    participant Admin
    participant Store as Config store (Consul/AppConfig)
    participant App as App instances
    Admin->>Store: PUT feature.checkout_v2 = 10% (versioned)
    App->>Store: GET config at startup (cached)
    Store-->>App: v41
    loop every 30s or watch
      App->>Store: GET if version > 41
      Store-->>App: v42 (hot reload)
    end
```

**When to use.** Multiple instances/environments; feature flags; runtime tuning (timeouts, rate limits); regulated audit of config changes.
**When NOT to use.** Single small app; config that must be **immutable per release** (tie to build for reproducibility); when the store becomes a startup **hard dependency** without fallback — always cache last-known-good config.

**Real-world example.** AWS AppConfig / SSM Parameter Store, Azure App Configuration, HashiCorp Consul KV, etcd, Spring Cloud Config, Kubernetes ConfigMaps (+ reloaders), LaunchDarkly/Unleash for flags, HashiCorp Vault for secrets ([secrets management](../11-reliability-resiliency-security/03-security-patterns.md#secrets-management)).

**Code sketch** (last-known-good + hot reload):

```python
import json, threading, time
class ConfigClient:
    def __init__(self, fetch, interval=30, fallback_path="/var/cache/app-config.json"):
        self._fetch, self._cfg, self._lock = fetch, {}, threading.Lock()
        try: self._cfg = fetch()                         # startup fetch
        except Exception: self._cfg = json.load(open(fallback_path))   # last-known-good
        threading.Thread(target=self._poll, args=(interval,), daemon=True).start()
    def _poll(self, interval):
        while True:
            time.sleep(interval)
            try:
                new = self._fetch()
                with self._lock: self._cfg = new
            except Exception: pass                       # keep old config on failure
    def get(self, key, default=None):
        with self._lock: return self._cfg.get(key, default)
```

**Interview questions.**
- *Push vs pull for config changes?* Pull (polling with version/ETag) is simple and robust; push (watch/long-poll/SNS) gives faster propagation; most use polling + jitter.
- *Config store down at startup?* Fall back to baked-in defaults or cached last-known-good; never crash-loop an entire fleet.
- *Risk of bad config?* Config pushes cause outages — use staged rollouts, validation, versioning, and instant rollback (AWS AppConfig deployment strategies).

---

## Pattern 6: Gateway Aggregation

**Problem.** A client needs data from several services to render one screen. Making N calls over a high-latency, flaky mobile network is slow, chatty and drains battery.

**Solution.** Place a **gateway that receives one request, fans out to N backends in parallel, combines the results and returns a single response**.

**How it works.**

```mermaid
sequenceDiagram
    participant C as Client
    participant G as Gateway
    participant U as User svc
    participant O as Orders svc
    participant R as Recs svc
    C->>G: GET /dashboard
    par fan-out
      G->>U: profile
      G->>O: recent orders
      G->>R: recommendations
    end
    U-->>G: profile
    O-->>G: orders
    R--xG: timeout (optional, degraded)
    G-->>C: combined JSON (recs omitted)
```

**When to use.** Chatty clients; mobile; screens that need data from 3+ services; you want to hide internal topology.
**When NOT to use.** Single backend call is enough; when the gateway becomes a god-component with business logic (move to BFF/orchestration service); when partial failure semantics are unclear — **define which calls are required vs optional** and set per-call timeouts. Latency = *max* of backends (+overhead), and availability multiplies down (see [availability in numbers](../02-cap-consistency-availability/05-availability-in-numbers.md)).

**Real-world example.** Netflix API/Zuul + GraphQL federation; Kong/Apollo Router; AWS API Gateway + Lambda; Azure API Management policies; AWS AppSync resolvers.

**Code sketch** (async fan-out with per-call timeouts and optional fields):

```python
import asyncio
async def call(coro, timeout, optional=False):
    try: return await asyncio.wait_for(coro, timeout)
    except Exception:
        if optional: return None
        raise
async def dashboard(user_id, svc):
    profile, orders, recs = await asyncio.gather(
        call(svc.profile(user_id), 0.3),
        call(svc.orders(user_id), 0.5),
        call(svc.recs(user_id), 0.2, optional=True))
    return {"profile": profile, "orders": orders, **({"recs": recs} if recs else {})}
```

**Interview questions.**
- *What's the tail-latency problem?* Total latency = slowest call; p99 of the aggregate ≈ much worse than any single p99 — use timeouts, hedged requests, optional components.
- *Aggregation in gateway vs BFF vs GraphQL?* Same goal; BFF owns client-specific logic; GraphQL lets the client choose fields.
- *How to handle partial failure?* Required vs optional; return partial data with a degraded flag; circuit breakers per backend ([circuit breaker](../11-reliability-resiliency-security/02-resiliency-patterns.md#pattern-2-circuit-breaker)).

---

## Pattern 7: Gateway Offloading

**Problem.** Every service re-implements shared, non-business functionality: TLS termination, authentication, rate limiting, CORS, request logging, compression, WAF. Result: duplicated code, uneven security, and expensive upgrades.

**Solution.** **Offload these cross-cutting functions to the gateway** (or reverse proxy), so services only contain business logic. Specialised gateway teams manage them centrally.

**How it works.**

```mermaid
flowchart LR
    C["Client (HTTPS)"] --> G["Gateway: TLS term, JWT validate, rate limit, WAF, logging, gzip"]
    G -->|"HTTP/mTLS + identity headers"| S1["Service A"]
    G --> S2["Service B"]
```

**When to use.** Many services with common edge needs; need consistent security posture; want to scale TLS/CPU-heavy work separately.
**When NOT to use.** Services need end-to-end encryption/zero trust inside the perimeter (offload at edge **and** use mTLS internally); gateway becomes a single point of failure/bottleneck (run N replicas, autoscale); fine-grained **authorisation** that needs domain data (do in service — gateways should do authn and coarse authz).

**Real-world example.** NGINX/Envoy/Kong plugins (jwt, rate-limiting, cors); AWS API Gateway with Cognito authorisers and usage plans; AWS ALB TLS termination + WAF; Cloudflare; Azure Front Door.

**Config sketch** (Kong declarative config):

```yaml
services:
- name: orders
  url: http://orders.internal:8080
  routes: [{name: orders-route, paths: [/orders]}]
  plugins:
  - {name: jwt}
  - {name: rate-limiting, config: {minute: 600, policy: redis, redis_host: redis}}
  - {name: cors}
```

**Interview questions.**
- *Isn't offloading authn at the gateway a risk?* Yes if internal traffic is trusted blindly — combine with mTLS and propagate verified identity (signed headers/JWT) so services still validate ([security patterns](../11-reliability-resiliency-security/03-security-patterns.md)).
- *Which concerns should NOT be offloaded?* Business authorisation, domain validation, anything requiring service data.
- *Gateway as SPOF?* Multiple AZ replicas behind an L4 LB, stateless, config as code, rate limit state in Redis.

---

## Pattern 8: Gateway Routing

**Problem.** Clients should not know the addresses of N services, and you want to evolve backends (split, version, canary) without client changes. Exposing many endpoints complicates DNS, certificates and CORS.

**Solution.** Expose **one endpoint** and have a **layer-7 gateway route requests** to backends by path, host, header, method, or weight (versioning, canary, blue/green).

**How it works.**

```mermaid
flowchart LR
    C["Client: api.example.com"] --> G{"L7 Gateway router"}
    G -->|"/orders/*"| O["Orders v2"]
    G -->|"/users/*"| U["Users"]
    G -->|"/search/* header x-beta:1"| S2["Search v2 canary (5%)"]
    G -->|"/search/*"| S1["Search v1"]
```

**When to use.** Microservices behind one domain; API versioning; canary releases; multi-tenant routing; strangler-fig migrations.
**When NOT to use.** One monolith; when routing rules become complex business logic (keep rules declarative and data-driven); when the router is not HA.

**Real-world example.** Envoy/Istio `VirtualService` with weighted routes; Kubernetes Ingress/Gateway API `HTTPRoute`; AWS ALB listener rules; NGINX `location`; Traefik.

**Config sketch** (Istio weighted canary routing):

```yaml
apiVersion: networking.istio.io/v1beta1
kind: VirtualService
metadata: {name: search}
spec:
  hosts: [search]
  http:
  - match: [{headers: {x-beta: {exact: "1"}}}]
    route: [{destination: {host: search, subset: v2}}]
  - route:
    - {destination: {host: search, subset: v1}, weight: 95}
    - {destination: {host: search, subset: v2}, weight: 5}
```

**Interview questions.**
- *Gateway routing vs load balancing?* Routing chooses **which service/version**; load balancing chooses **which instance** of it ([LB algorithms](../04-load-balancing-and-app-layer/02-load-balancing-algorithms.md)).
- *How do you do canary releases?* Weighted routes + metrics-based automatic rollback (Argo Rollouts/Flagger).
- *Sticky routing?* Hash on user/session header to keep a user on one version during a rollout.

---

## Pattern 9: Leader Election

**Problem.** A group of identical instances needs **one** of them to perform a task — run a cron, own a shard, write to a resource, coordinate others. Without coordination you get duplicate work or conflicting writes; with a fixed leader you get a single point of failure.

**Solution.** Instances **elect a leader dynamically** using a consensus-backed primitive — a lease/lock with TTL in etcd/ZooKeeper/Consul/DynamoDB/Redis — and re-elect when the leader fails. The leader renews its lease (heartbeat); if it stops, the lease expires and another instance wins. Use **fencing tokens** (monotonic epoch) so a stale leader cannot corrupt state after a pause.

*(Brief here; consensus internals, Raft terms and quorum are in [Consensus: Paxos & Raft](../12-distributed-systems-advanced/01-consensus-paxos-raft.md), and fencing/locking in [distributed locking](../12-distributed-systems-advanced/05-distributed-locking-and-id-generation.md).)*

**How it works.**

```mermaid
sequenceDiagram
    participant A as Instance A
    participant B as Instance B
    participant S as etcd / lease store
    A->>S: try acquire lease "job-leader" TTL=10s
    S-->>A: granted, token=7
    B->>S: try acquire
    S-->>B: denied (held by A)
    loop every 3s
      A->>S: renew lease
    end
    Note over A: A pauses (GC / partition)
    S->>S: lease expires
    B->>S: acquire
    S-->>B: granted, token=8
    A->>S: write with token=7
    S-->>A: rejected (stale token)
```

**When to use.** Singleton scheduled jobs; partition/shard ownership; single-writer to a non-concurrent resource; master in a replicated service (DB primary).
**When NOT to use.** Work can be made **idempotent and parallel** (competing consumers) — leader election adds a bottleneck; very high-throughput data path (leader becomes the cap); when the store itself is flaky/not consensus-based (single Redis `SETNX` without fencing gives *no* safety guarantee).

**Real-world example.** Kubernetes controller-manager and scheduler use `Lease` objects; Kafka controller (KRaft); Elasticsearch master election; etcd `concurrency.Election`; Hazelcast; Apache Curator (`LeaderLatch`) on ZooKeeper; AWS: DynamoDB conditional writes + TTL; Azure Blob lease; Chubby at Google.

**Code sketch** (runnable lease-based election with fencing token, in-memory store):

```python
import threading, time

class LeaseStore:
    """Stand-in for etcd/DynamoDB: atomic compare-and-set with TTL + monotonic token."""
    def __init__(self, clock=time.monotonic):
        self._lock, self._clock = threading.Lock(), clock
        self._holder, self._expiry, self._token = None, 0.0, 0
    def acquire_or_renew(self, node, ttl):
        with self._lock:
            now = self._clock()
            if self._holder in (None, node) or now >= self._expiry:
                if self._holder != node: self._token += 1      # new epoch only on change
                self._holder, self._expiry = node, now + ttl
                return True, self._token
            return False, self._token
    def write(self, token, value, log):                         # fenced write
        with self._lock:
            if token < self._token: return False                # stale leader rejected
            log.append((token, value)); return True

if __name__ == "__main__":
    t = [0.0]; store = LeaseStore(clock=lambda: t[0]); log = []
    print("A:", store.acquire_or_renew("A", 10))   # (True, 1)
    print("B:", store.acquire_or_renew("B", 10))   # (False, 1)
    t[0] = 11                                       # A stalls; lease expires
    print("B:", store.acquire_or_renew("B", 10))   # (True, 2)
    print("A stale write ok?", store.write(1, "x", log))   # False
    print("B write ok?", store.write(2, "y", log), log)
```

**Interview questions.**
- *Why isn't a Redis `SETNX` lock enough?* No fencing: a paused leader (GC pause, VM stall) wakes up believing it still leads; downstream must reject stale epochs. Plus async replication may lose the key on failover (Redlock debate — see [locking](../12-distributed-systems-advanced/05-distributed-locking-and-id-generation.md)).
- *Split brain?* Two nodes both think they lead. Prevent with quorum-based stores (majority), lease TTL > clock-skew + renew period, and fencing tokens.
- *Election time vs failure detection?* Lease TTL (e.g. 15 s) bounds failover time; shorter TTL = faster failover but more false elections under GC/latency spikes.

---

## Pattern 10: Pipes and Filters

**Problem.** A task requires several processing steps (decode → validate → enrich → transform → store). Implemented as one monolithic module it is hard to test, reuse, scale unevenly, or reorder.

**Solution.** Decompose the task into **independent filters** (each does one transformation) connected by **pipes** (channels such as queues/streams). Each filter has a standard input/output contract, can be scaled independently, and is composable. *(Messaging flavour — with queues between filters, ordering, DLQs — is covered again in [messaging patterns](03-messaging-patterns.md#pattern-5-pipes-and-filters-messaging-view).)*

**How it works.**

```mermaid
flowchart LR
    In["Source"] --> F1["Filter: decode"] --> P1[["pipe"]] --> F2["Filter: validate"] --> P2[["pipe"]] --> F3["Filter: enrich"] --> Out["Sink"]
```

**When to use.** ETL/stream processing; image/video pipelines; request pre-processing; steps with different scaling needs; steps that can be reused in different pipelines.
**When NOT to use.** Steps are tightly coupled and share lots of state; you need **transactional** all-or-nothing across steps (see [saga](../11-reliability-resiliency-security/02-resiliency-patterns.md#pattern-3-compensating-transaction)); per-hop overhead dominates (tiny steps).

**Real-world example.** Unix `cat | grep | sort`; Kafka Streams/Flink topologies; AWS Step Functions/SQS-chained Lambdas; Apache Beam; Logstash pipeline (input → filter → output); Servlet filter chains / ASP.NET middleware; Express/Koa middleware.

**Code sketch** (generators as pipes):

```python
def decode(lines):
    for l in lines: yield l.strip().split(",")
def validate(rows):
    for r in rows:
        if len(r) == 2 and r[1].isdigit(): yield r
def enrich(rows):
    for u, a in rows: yield {"user": u, "amount": int(a), "tier": "gold" if int(a) > 100 else "std"}

if __name__ == "__main__":
    raw = ["alice,150", "bob,x", "carol,20"]
    print(list(enrich(validate(decode(raw)))))
```

**Interview questions.**
- *Idempotency?* Filters consume from at-least-once pipes, so each must be idempotent ([idempotent operations](../07-asynchronism/04-idempotent-operations.md)).
- *Where do bad messages go?* Dead-letter queue per filter; include the filter name and error.
- *Slow filter?* Scale it out (competing consumers) or apply [back pressure](../07-asynchronism/03-back-pressure.md).

---

## Pattern 11: Sidecar

**Problem.** Applications need auxiliary capabilities (logging agents, metrics, config reload, proxying, secrets rotation, TLS) that are best isolated from app code: different language, different release cycle, different failure domain.

**Solution.** Deploy the helper as a **separate process/container co-located with the app** (same pod/VM; shared lifecycle, network namespace and optionally volumes). The sidecar extends the app without modifying it, and is deployed/scaled/upgraded 1:1 with it.

**How it works.**

```mermaid
flowchart LR
    subgraph Pod
      APP["App container (business logic)"]
      LOG["Sidecar: log shipper (Fluent Bit)"]
      PX["Sidecar: Envoy proxy (mTLS, retries, metrics)"]
      APP -- "localhost" --> PX
      APP -- "shared volume /var/log" --> LOG
    end
    PX --> Net["Other services"]
    LOG --> ES["Log backend"]
```

**When to use.** Cross-cutting capabilities in polyglot fleets; legacy apps; service mesh data plane; log/metric shipping; secret/config refreshers; Dapr building blocks.
**When NOT to use.** Latency/resource-constrained workloads (a proxy per pod costs CPU/RAM and ~0.5–2 ms per hop — Istio **ambient mode** and eBPF-based meshes like Cilium exist to avoid it); simple single-language shops where a shared library is cheaper; sidecar-per-function in serverless.

**Real-world example.** Istio/Linkerd/Envoy sidecars; AWS App Mesh; Dapr; Fluent Bit/Filebeat log shippers; Vault Agent injector; Google Cloud SQL proxy; Kubernetes native sidecar containers (`restartPolicy: Always` initContainers, GA in K8s 1.33).

**Config sketch** (Pod with log-shipping sidecar):

```yaml
apiVersion: v1
kind: Pod
metadata: {name: web}
spec:
  volumes: [{name: logs, emptyDir: {}}]
  containers:
  - {name: app, image: web:1.4, volumeMounts: [{name: logs, mountPath: /var/log/app}]}
  - {name: shipper, image: fluent/fluent-bit, volumeMounts: [{name: logs, mountPath: /var/log/app, readOnly: true}]}
```

**Interview questions.**
- *Sidecar vs library?* Library = in-process, lowest latency, language-bound, upgrades require app redeploy. Sidecar = language-agnostic, independent upgrades, extra hop + resources.
- *Startup/shutdown ordering?* App may start before proxy is ready (traffic dropped) or proxy dies before app drains; use native sidecar containers, `holdApplicationUntilProxyStarts`, preStop hooks.
- *Sidecar vs ambassador vs adapter?* Ambassador = outbound proxy; adapter = normalise app's output (e.g. expose Prometheus metrics); sidecar = umbrella.

---

## Pattern 12: Strangler Fig

**Problem.** A legacy system is too large, risky and entangled to rewrite in one shot, yet it blocks business progress. Big-bang rewrites are late, over budget, and often never reach feature parity.

**Solution.** **Incrementally migrate** by putting a **facade (proxy/gateway)** in front of the legacy system. Re-implement one slice (vertical feature) at a time in the new system, route that slice's traffic to the new implementation, keep everything else going to legacy, and eventually retire legacy ("strangling" it like the fig tree strangles its host). Named by Martin Fowler.

**How it works.**

```mermaid
flowchart TB
    C["Clients"] --> F{"Facade / Gateway routing"}
    F -->|"/billing (migrated 100%)"| N["New billing service"]
    F -->|"/catalog (10% canary)"| N2["New catalog service"]
    F -->|"everything else + 90% catalog"| L["Legacy monolith"]
    N --- ACL["ACL / data sync"] --- L
    N2 --- ACL
```

Steps: (1) **Identify** a seam (a bounded context with few dependencies); (2) **Add facade** with 100 % pass-through; (3) **Build** new slice; (4) **Dual-run / shadow traffic** and compare outputs; (5) **Shift traffic** gradually; (6) **Migrate data** (dual writes → CDC → cut over); (7) **Delete** legacy code.

**When to use.** Legacy monoliths/mainframes; risky critical systems; when you need continuous delivery of value during migration.
**When NOT to use.** Small system (rewrite is cheaper); the legacy system **cannot be intercepted** (no single entry point); the facade itself becomes a bottleneck/long-term tangle; teams that never finish — always track and delete the dead code, else you operate **both** forever.

**Real-world example.** Amazon's retail monolith → services; Shopify's modular monolith extractions; Monzo/Capital One mainframe migrations; Netflix's data-centre → AWS migration; AWS Migration Hub "Refactor Spaces" is a managed Strangler Fig facade (API GW + routes).

**Config sketch** (NGINX facade with percentage-based split using `split_clients`):

```nginx
split_clients "${remote_addr}${uri}" $backend {
    10%   new_catalog;
    *     legacy;
}
upstream new_catalog { server catalog-v2:8080; }
upstream legacy      { server legacy-monolith:8080; }
server { listen 80;
  location /catalog/ { proxy_pass http://$backend; }
  location /         { proxy_pass http://legacy; } }
```

**Interview questions.**
- *How do you migrate the data?* Dual-write with reconciliation, or **CDC** from legacy DB into new store ([CDC](../12-distributed-systems-advanced/06-gossip-quorum-crdt-and-cdc.md)), make new service owner of data per slice, then cut writes over and stop sync.
- *How do you validate correctness?* Shadow traffic (mirror requests, compare responses, discard new output), canary percentages, feature flags, easy rollback.
- *Strangler vs big-bang?* Incremental value, reversible, risk-limited vs single cutover risk; strangler costs temporary duplicate infra and a facade.

---

## 7. Trade-offs & decision guide

| Need | Pick | Cost |
|---|---|---|
| Uniform retries/TLS/telemetry for outbound calls | Sidecar/Ambassador (mesh) | CPU/RAM per pod, extra hop, upgrade choreography |
| Same for inbound edge traffic | Gateway Offloading | Gateway is critical path/SPOF-risk |
| Fewer client round-trips | Gateway Aggregation / GraphQL | Tail latency, god-gateway risk |
| Client-specific API | BFF | Duplicated logic, more services |
| Different services behind one URL / canary | Gateway Routing | Router config sprawl |
| Replace legacy safely | Strangler Fig (+ ACL) | Temporary duplication, facade ownership |
| Protect domain model | ACL | Extra layer & latency |
| Singleton work | Leader Election | Failover delay, split-brain risk |
| Save cost on idle tasks | Compute Resource Consolidation | Weaker isolation |
| Runtime tuning without deploys | External Config Store | Bad-config blast radius, new dependency |
| Decomposable processing | Pipes & Filters | Per-hop overhead, ordering/idempotency |

**Rule of thumb:** start with the simplest thing (a library, a monolith, one gateway); add a pattern when a concrete pain (inconsistency, coupling, change risk) appears.

## 8. Common pitfalls & anti-patterns

- ❌ **God gateway**: business rules, orchestration and aggregation all in the gateway → deployment bottleneck. Keep it thin; push logic to BFF/services.
- ❌ **Sidecar everywhere by default** without measuring cost; no plan for proxy upgrades or startup ordering.
- ❌ **Strangler without an end**: both systems run for years. Set deletion milestones.
- ❌ **Leader election via naive lock without fencing** or with TTL shorter than worst-case GC pause.
- ❌ **Config store as hard startup dependency** or config changes pushed to 100 % at once.
- ❌ **ACL that accretes business logic** — it should translate, not decide.
- ❌ **Aggregation without timeouts** — one slow dependency takes down the whole screen ([retry storms and chatty I/O](../08-performance-antipatterns/02-compute-and-resource-antipatterns.md)).
- ❌ **Consolidating tasks with different failure domains** into the same process.

## 9. Interview question bank

| # | Question | Level | Where it shows up | What a strong answer covers |
|---|---|---|---|---|
| 1 | What is the sidecar pattern and why is it used in service meshes? | Beginner | Microservices, mesh | Co-located proxy; offloads mTLS/retries/telemetry; polyglot; cost |
| 2 | Ambassador vs sidecar vs adapter? | Intermediate | Microservices | Sidecar umbrella; outbound proxy; output normaliser |
| 3 | API gateway vs BFF vs GraphQL? | Intermediate | API design, mobile | Ownership, payload shaping, stacking |
| 4 | How would you cut mobile round-trips for a home screen? | Intermediate | Feed/e-commerce | Aggregation, parallel fan-out, timeouts, optional fields |
| 5 | What should be offloaded to the gateway and what not? | Intermediate | Edge design | Authn/TLS/rate limit yes; business authz no; mTLS inside |
| 6 | Design a gateway routing layer for canary releases | Intermediate | Deployment | Weighted routes, header-based, metrics rollback |
| 7 | How do you migrate a monolith to microservices? | Advanced | Staff-level | Strangler, seams, ACL, CDC, shadow traffic, deletion |
| 8 | What is an anti-corruption layer? Example? | Intermediate | DDD, migration | Translation of models/semantics, vendor swap |
| 9 | Only one instance should run a job. How? | Intermediate | Schedulers | Lease + TTL, etcd, fencing, idempotent job fallback |
| 10 | What is a fencing token and why is it needed? | Advanced | Locking | GC pause scenario, monotonic epoch, resource checks |
| 11 | Where do you keep configuration and how does it change at runtime? | Beginner | 12-factor | External store, versioning, last-known-good, staged rollout |
| 12 | A bad config push took down the fleet. Prevent recurrence? | Advanced | Reliability | Validation, canary config, rollback, blast-radius |
| 13 | Compute Resource Consolidation vs microservices? | Intermediate | Cost, architecture | Isolation vs utilisation, noisy neighbours |
| 14 | How do you build an image-processing pipeline? | Intermediate | Pipelines | Pipes & filters, queues, idempotency, DLQ |
| 15 | Gateway as single point of failure — mitigate? | Intermediate | HA | Multi-AZ replicas, stateless, L4 in front, config as code |
| 16 | Sidecar startup/shutdown ordering problems? | Advanced | K8s | Native sidecars, readiness gating, preStop drain |

## 10. Worked answers

### Q: How would you migrate a 10-year-old monolith to microservices without stopping feature delivery?

**Model answer.**
1. **Don't rewrite — strangle.** Put a routing facade (API gateway/reverse proxy) in front of the monolith with 100 % pass-through. This is a zero-risk first deliverable and also gives us metrics per endpoint.
2. **Pick seams** using domain boundaries and *change frequency × coupling*: choose modules with clear data ownership (e.g. notifications, search, billing), not the tangled core first.
3. **Protect the new model** with an **Anti-Corruption Layer** so new services do not inherit legacy schemas; the ACL translates e.g. `CUST_TYPE` codes into domain concepts.
4. **Data**: new service owns its data. Initially sync via **CDC** (Debezium on the monolith DB → Kafka → new store), then flip writes, then stop sync. Avoid dual-writes without reconciliation.
5. **Validate**: shadow traffic (mirror to new service, compare, discard), then canary 1 % → 10 % → 50 % → 100 % with automated rollback on SLO regressions.
6. **Delete**: remove the legacy module and its tables; track "legacy LOC remaining" as a KPI.
7. **Platform first**: have CI/CD, tracing, config store, and sidecar/mesh ready so each new service is cheap — otherwise you build a distributed monolith.

**Follow-ups.**
- *How do you keep transactions that used to span modules?* Redesign boundaries; if unavoidable, use sagas/outbox ([distributed transactions](../12-distributed-systems-advanced/02-distributed-transactions-saga-2pc.md)).
- *What if the monolith has no HTTP entry point?* Intercept at the next seam: message bus, DB triggers/CDC, or UI composition.
- *When would you NOT do this?* If the monolith is small or the pain is deployment cadence, a **modular monolith** might suffice.

### Q: Design leader election for a cron scheduler running on 5 pods.

**Model answer.**
- Use a **lease in a consensus-backed store** (Kubernetes `Lease`, etcd, or DynamoDB conditional put). Key `scheduler-leader`, value = pod id + **epoch/fencing token**, TTL 15 s, renew every 5 s.
- Followers watch/poll the key; when the lease expires one wins the CAS and increments the epoch.
- Every side effect from the leader (writing "job X dispatched", pushing to a queue) carries the epoch; the sink rejects lower epochs — this handles a leader that was GC-paused for 20 s and wakes up.
- **Defence in depth**: make jobs idempotent (dedupe key = `job_id + scheduled_time`), because at-least-once is realistic.
- Failover bound: TTL + renew skew ≈ ≤ 15–20 s; trade-off against false failovers. Tune TTL > p99.9 pause + network latency.
- Alternatives: external scheduler (Kubernetes CronJob, Temporal schedules, AWS EventBridge Scheduler) so you do not own election at all — often the better answer.

**Follow-ups.**
- *Network partition isolates the leader from the store?* It cannot renew → must **step down on its own** after TTL (check own deadline before acting using a monotonic clock).
- *Why not run all 5 and dedupe?* Possible if idempotent — simpler, but wasteful and noisy; election is better for non-idempotent singleton work.
- *Why not Redis?* Single-node Redis lock is not partition-safe; Redlock is debated ([locking](../12-distributed-systems-advanced/05-distributed-locking-and-id-generation.md)).

### Q: Your mobile home screen calls 8 services and the p99 is 4 s. Fix it.

**Model answer.**
1. Measure: waterfall trace — are calls sequential? chatty? one slow dependency?
2. **Gateway aggregation / mobile BFF**: one call from device; BFF fans out **in parallel** (latency = max, not sum), tightly bounded per-call timeouts (e.g. 300 ms) and **optional vs required** sections; return what is ready (skeleton + progressive loading).
3. **Shape payloads** for mobile (fields trimmed, images sized) → fewer bytes.
4. **Cache** per-section (user-profile 60 s, recommendations 5 min) at BFF/CDN ([caching](../06-caching/01-caching-fundamentals-and-layers.md)).
5. Protect with **circuit breakers/bulkheads per downstream** so recs outage doesn't block the screen ([resiliency](../11-reliability-resiliency-security/02-resiliency-patterns.md)).
6. Hedged requests for the tail; precompute (materialised view) the expensive recommendations section ([materialized view](02-data-management-patterns.md#pattern-5-materialized-view)).
- Target: p99 ≈ slowest required dependency (~400–500 ms) + 50 ms overhead.

**Follow-ups.** *What if the BFF itself becomes the bottleneck?* Scale horizontally (stateless), per-client BFFs, cache. *Partial results confuse users?* Mark sections as loading/unavailable in UI contract.

### Q: Sidecar proxies add latency and resources. How do you decide?

**Model answer.** Quantify: per hop ≈ 0.3–1 ms at p50 (can reach several ms at p99 under CPU limits), memory ≈ 40–100 MB per proxy; with 3 hops in a call chain that is ~1–6 ms and a notable fleet cost. Benefits: uniform mTLS, retries, traffic shifting, telemetry without code. Decision: if the fleet is >~20 services, polyglot, and compliance requires mTLS everywhere → mesh with sidecars (or ambient/eBPF to cut cost). If few services in one language → use a library (gRPC interceptors, Resilience4j) and a gateway. Hybrid: sidecar only for services needing it.

**Follow-ups.** *What replaces sidecars?* Per-node proxies (ambient mesh ztunnel), eBPF (Cilium). *Upgrade story?* Control plane rolling restarts; canary mesh versions.

## 11. Interviewer's perspective

- **What they are probing:** Can you name a pattern *and* its cost? Do you reach for a pattern to solve a real pain, or pattern-spam? Do you understand failure modes (split brain, gateway SPOF, partial failure)?
- 🟢 **Green flags:** distinguishes gateway vs BFF vs mesh; mentions fencing tokens; proposes strangler with shadow traffic and data migration via CDC; quantifies sidecar overhead; talks about deletion of legacy.
- 🔴 **Red flags:** "just rewrite it"; leader election via plain `SETNX` as "safe"; gateway that contains business logic; no timeouts in aggregation; treating patterns as always-good.
- **Typical follow-up chain:** "How do clients call many services?" → aggregation → "What if one is slow?" → timeouts/optional/circuit breaker → "How do you roll out the change safely?" → gateway routing/canary → "How do you know it's healthy?" → health checks/SLOs ([monitoring](../09-monitoring/03-instrumentation-visualization-alerts.md)).

## 12. Cheat sheet

- **Sidecar** = co-located helper; **Ambassador** = sidecar for outbound calls; **Adapter** = normalise output.
- **Offloading** = gateway does TLS/authn/rate-limit; **Routing** = pick the service/version; **Aggregation** = fan-out/fan-in.
- **BFF** = one backend per client type, owned by the frontend team.
- **Strangler Fig** = facade + slice-by-slice migration + shadow traffic + delete the old.
- **ACL** = translate models so legacy doesn't leak into your domain.
- **Leader election** = lease + TTL + heartbeat + **fencing token**; prefer managed schedulers.
- **External config** = versioned, cached, staged rollout, last-known-good.
- **Pipes & filters** = small idempotent stages + queues + DLQ.
- **Compute consolidation** = utilisation vs isolation trade-off.

## 13. Further reading

- Azure Architecture Center — [Cloud design patterns catalogue](https://learn.microsoft.com/azure/architecture/patterns/)
- Martin Fowler — [Strangler Fig Application](https://martinfowler.com/bliki/StranglerFigApplication.html)
- Sam Newman — [Backends For Frontends](https://samnewman.io/patterns/architectural/bff/)
- Envoy — [Documentation](https://www.envoyproxy.io/docs/envoy/latest/) · Istio — [Docs](https://istio.io/latest/docs/)
- Martin Kleppmann — [How to do distributed locking](https://martin.kleppmann.com/2016/02/08/how-to-do-distributed-locking.html)
- Kubernetes — [Sidecar containers](https://kubernetes.io/docs/concepts/workloads/pods/sidecar-containers/)
- Next: [Data management patterns](02-data-management-patterns.md) · [Messaging patterns](03-messaging-patterns.md) · [Module index](README.md)
