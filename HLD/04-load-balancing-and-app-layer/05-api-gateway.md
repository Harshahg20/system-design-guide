# API Gateway (Routing, Auth, Rate Limiting, Aggregation & BFF)

> **Roadmap node(s):** API Gateway (Application Layer / Microservices) · **Level:** Intermediate · **Read time:** ~25 min
> **Prerequisites:** [Load balancers](01-load-balancers.md), [Microservices and service discovery](04-microservices-and-service-discovery.md), [RPC/gRPC/REST/GraphQL](../03-networking-dns-cdn/04-rpc-grpc-rest-graphql.md)

## 1. TL;DR

- An **API gateway** is the **single entry point** for client requests into a microservice system: it **routes** to the right service and applies **cross-cutting concerns** once — **authentication/authorisation, rate limiting & quotas, TLS termination, request/response transformation, caching, logging/metrics/tracing, CORS, WAF, protocol translation**.
- It can also **aggregate** (fan-out to several services and merge — "gateway aggregation") and expose **client-specific APIs** — the **Backends for Frontends (BFF)** pattern.
- **Gateway vs load balancer vs reverse proxy:** an LB spreads traffic over *instances of one service*; a gateway is an **L7 reverse proxy with API-aware policy** that routes among *different services/APIs* (and often delegates the instance-level balancing to an LB/mesh/discovery).
- **Keep it thin.** Business logic in the gateway turns it into a **distributed-monolith bottleneck**; organise policy as configuration/plugins, keep **domain logic in services**.
- **Availability:** the gateway is on the critical path → run it **stateless, horizontally scaled, multi-AZ**, with timeouts, circuit breakers, and a bounded blast radius (multiple gateways / per-domain / per-client).
- Common products: **Kong, NGINX/OpenResty, Envoy-based (Ambassador/Emissary, Istio ingress, Contour), AWS API Gateway/ALB, Azure API Management, Google Apigee/API Gateway, Traefik, Spring Cloud Gateway, KrakenD**.

## 2. Why this matters in interviews

- In nearly every microservice design, the first box after the CDN/LB is the gateway. Interviewers ask: *what does it do, what should it NOT do, where does auth live, how do you rate-limit, is it a SPOF/bottleneck, BFF vs one gateway?*
- It is the natural home for **rate limiting** ([rate limiter case study](../13-case-studies/03-rate-limiter.md)), **API versioning/routing**, **canary/traffic-shifting**, and **aggregation** to reduce mobile round trips.

## 3. Core concepts (from first principles)

**Problem without a gateway:** clients must know every service's address, speak each protocol, authenticate to each, handle each service's rate limits and versions. Cross-cutting concerns are duplicated (and inconsistently implemented) in 40 services; any internal refactor (splitting a service) breaks clients; mobile apps make many chatty calls over slow networks.

**Analogy:** a hotel front desk — guests (clients) talk only to reception: it checks ID (authn), enforces policies (limits), directs requests to housekeeping/restaurant/concierge (routing), and sometimes bundles multiple requests into one answer (aggregation) so guests don't visit each department.

### 3.1 Responsibilities

| Capability | What it means | Notes |
|---|---|---|
| **Routing** | Map `host + path + method + headers` → upstream service/version | Path prefix `/orders/*`, header-based canary, weighted traffic split |
| **Service discovery integration** | Resolve upstream names to instances | Consul/K8s/Eureka; or delegate to mesh/LB ([04](04-microservices-and-service-discovery.md)) |
| **Authentication** | Validate API keys, JWT/OIDC tokens, mTLS client certs, sessions | Verify signature + expiry + audience at the edge; pass identity downstream (header/JWT) |
| **Authorisation (coarse)** | Scopes/roles/plans per route | **Fine-grained, object-level authz stays in services** (avoid BOLA/IDOR) |
| **Rate limiting & quotas** | Per key/user/IP/route; burst + sustained; plans/tiers | Token bucket in Redis/local; return `429` + `Retry-After` |
| **TLS termination** | HTTPS at edge, re-encrypt/mTLS internally | Cert management, SNI |
| **Request/response transformation** | Header add/strip, rewrite paths, JSON↔XML, protocol translation (REST↔gRPC) | Keep light |
| **Aggregation / composition** | Fan-out to N services, merge results | Gateway aggregation pattern; parallel calls with per-call timeouts |
| **Caching** | Cache idempotent GETs at gateway | Short TTLs; respect `Vary`/auth |
| **Resilience** | Timeouts, retries (idempotent only), circuit breakers, bulkheads, load shedding | Protect upstreams; fail fast |
| **Observability** | Access logs, metrics (RED), trace-ID generation/propagation | Single place to see edge traffic |
| **Security** | WAF rules, bot detection, schema validation, request size limits, CORS, IP allow/deny | Defence in depth, not the only layer |
| **Developer experience** | API keys/portal, docs (OpenAPI), versioning, monetisation/analytics | Typical of API management products |
| **Protocol bridging** | HTTP/1.1 ↔ HTTP/2/gRPC, WebSocket upgrade, gRPC-Web, GraphQL federation | See [API styles](../03-networking-dns-cdn/04-rpc-grpc-rest-graphql.md) |

### 3.2 Gateway vs load balancer vs reverse proxy vs service mesh vs BFF

| | **Load balancer** | **Reverse proxy** | **API gateway** | **Service mesh (sidecar)** | **BFF** |
|---|---|---|---|---|---|
| Position | In front of instances of a tier | In front of servers | Edge: north-south entry to many APIs | Between services: east-west | Per client type, behind/at the edge |
| Aware of | Connections/requests, health | HTTP; caching, TLS | **APIs, identities, plans, versions** | Service identities, L7 metrics | Client-specific data needs |
| Main job | Distribute + failover | Protect/accelerate/hide | **Policy + routing + composition** | Secure/observe/control internal calls | Tailor APIs to a UI |
| Typical tech | ALB/NLB, HAProxy | NGINX, Varnish | Kong, Apigee, AWS API GW, Envoy gateway | Istio, Linkerd | Node/GraphQL service |
| Stateful? | No | Mostly no | No (policy store external) | No | No |

They **compose**: `Client → CDN/WAF → L4/L7 LB → API Gateway → (mesh) → services`. Many products blur the lines (NGINX/Envoy can be all of them).

### 3.3 Backends for Frontends (BFF) — intro

**Problem:** one general-purpose API cannot serve web, iOS, Android, smart TV, and partners optimally — different payload sizes, screens, auth flows, and release cadence. A single gateway accumulating client-specific `if (mobile)` logic becomes a bottleneck.

**BFF:** a **dedicated backend per client experience**, owned by the **frontend team**, that **aggregates and shapes** downstream service calls for that client (Sam Newman, popularised by SoundCloud).

```mermaid
flowchart LR
    Web["Web app"] --> BFFW["Web BFF"]
    iOS["iOS app"] --> BFFM["Mobile BFF"]
    Android["Android app"] --> BFFM
    Partner["Partner API"] --> BFFP["Public API gateway"]
    BFFW --> Orders["Order svc"]
    BFFW --> Catalog["Catalog svc"]
    BFFM --> Orders
    BFFM --> Catalog
    BFFM --> Reco["Reco svc"]
    BFFP --> Orders
```

- **Gateway = horizontal concerns** (auth, rate limit, routing, TLS) shared by all.
- **BFF = vertical, client-specific composition** (which fields, which calls, pagination style, caching) — can be a GraphQL server, a Node service, or gateway plug-ins.
- A common combination: **edge gateway** (policy) → **BFFs** (composition) → services.
- Trade-offs: more services to run and duplicate logic across BFFs (mitigate with shared libraries), but **independent evolution and smaller payloads** for each client.

## 4. How it works

### 4.1 Request pipeline

```mermaid
sequenceDiagram
    participant C as Client
    participant G as API Gateway
    participant A as Auth/IdP (JWKS cache)
    participant R as Rate-limit store (Redis)
    participant S1 as Orders service
    participant S2 as Inventory service

    C->>G: HTTPS GET /v1/orders/42 (Authorization: Bearer JWT)
    G->>G: TLS term, WAF/size checks, assign X-Request-ID, start trace
    G->>G: Route match: /v1/orders/* → orders upstream (v1)
    G->>A: (cached) fetch signing keys, verify JWT sig, exp, aud, scope
    G->>R: Token-bucket check (key = client_id:route)
    alt over limit
        G-->>C: 429 Too Many Requests + Retry-After
    else allowed
        G->>S1: GET /orders/42 + X-User-Id + traceparent (timeout 300ms, retry-idempotent ×1)
        S1-->>G: 200 JSON
        G-->>C: 200 (+ cache headers, compressed)
    end
    Note over G,S2: Aggregation route: gateway calls S1 and S2 in parallel (per-call timeout), merges, returns partial data if S2 times out
```

**Order of policies matters:** cheap rejects first — **TLS/WAF/size limits → IP rate limit (anonymous) → authentication → per-user rate limit → authorisation → routing → upstream call**. Doing expensive authn before rejecting obvious floods makes the gateway a DoS target.

### 4.2 Authentication at the gateway

- **JWT/OIDC:** gateway validates signature (cached **JWKS**), `exp`, `nbf`, `iss`, `aud`, scopes. Forwards verified identity to services via headers (`X-User-Id`, `X-Scopes`) or an **internal token** (token exchange to a short-lived, narrowly scoped JWT) — services trust *only* the gateway (network policy/mTLS) ⇒ **zero-trust inside still advised: services validate/authorise anyway** ([Security patterns](../11-reliability-resiliency-security/03-security-patterns.md): *Gatekeeper*, *Federated Identity*).
- **API keys:** identify callers/plans; hash at rest; rotate; **keys are identification, not strong authentication**.
- **OAuth2 introspection** for opaque tokens (adds a call → cache results briefly).
- **mTLS** for partner/B2B clients.
- **Session cookie → token exchange** for browsers (BFF holds the tokens server-side, browser only holds an HttpOnly cookie — safer than SPAs storing tokens in localStorage).

### 4.3 Rate limiting at the gateway

| Algorithm | Behaviour | Pros | Cons |
|---|---|---|---|
| **Token bucket** | Bucket of capacity B refilled at rate r; each request consumes 1 | Allows bursts up to B; smooth average | Needs state per key |
| **Leaky bucket** | Queue drained at constant rate | Smooth output | Adds latency; queue limits |
| **Fixed window counter** | Count per minute window | Trivial | Boundary burst (2× at the edge of windows) |
| **Sliding window log/counter** | Precise or approximated rolling window | Accurate | More memory/CPU |

Dimensions: per **API key/user/IP/route/tenant plan**; **global** and **per-route** limits; **concurrency limits** (in-flight) to protect upstreams; **quota** (per day/month) separate from **rate** (per second). Distributed enforcement: **central Redis** with Lua (accurate, one extra hop), or **local limiter per gateway node** with budget = `limit / nodes` (fast, approximate), or hybrid (local with periodic sync). Response: `429` + `Retry-After` + `RateLimit-*` headers. Detailed design: [rate limiter case study](../13-case-studies/03-rate-limiter.md).

### 4.4 Aggregation (gateway composition)

```python
# Pseudocode: parallel fan-out with per-call timeouts and graceful partial responses
async def product_page(product_id, user):
    deadline = 0.3
    catalog, price, stock, reviews = await asyncio.gather(
        call("catalog", product_id, timeout=0.15),            # required
        call("pricing", product_id, user, timeout=0.15),      # required
        call("inventory", product_id, timeout=0.1, optional=True),
        call("reviews", product_id, timeout=0.1, optional=True),
        return_exceptions=True)
    if is_error(catalog) or is_error(price): raise Unavailable()
    return {"product": catalog, "price": price,
            "stock": None if is_error(stock) else stock,          # degrade gracefully
            "reviews": [] if is_error(reviews) else reviews}
```

Rules: **parallelise** independent calls; **timeouts per call** < overall deadline; separate **required vs optional** data; return **partial results**; avoid putting business rules here (move to a BFF/composition service). For client-shaped queries consider **GraphQL federation** at this layer.

### 4.5 Gateway topologies

| Topology | Description | Pros | Cons |
|---|---|---|---|
| **Single edge gateway** | One gateway for all APIs | Simple, uniform policy | Bottleneck for team changes; blast radius; "god gateway" |
| **Per-domain / per-team gateways** | Each domain owns its gateway (Uber DOMA-style) | Autonomy; limited blast radius | Policy duplication; more infra |
| **BFF per client** | Gateway/BFF per frontend | Tailored payloads; independent release | More services; duplication |
| **Two-tier** | Edge gateway (security/rate limit) → internal gateways/BFFs/mesh | Separation of concerns | More hops; ops complexity |
| **Sidecar/mesh only** (no edge gateway) | Ingress + mesh handles policy | Uniform east-west & north-south | Weaker API management features (keys, plans, portal) |

### 4.6 Scaling and HA of the gateway

- **Stateless** instances (config from a control plane/GitOps; state in Redis/IdP caches), autoscaled behind an L4 LB across ≥3 AZs.
- **Don't do heavy work** (large body transformation, synchronous calls to slow policy services) in the hot path; cache auth keys and decisions.
- **Per-upstream concurrency/timeouts/circuit breakers**; **bulkhead** by route/tenant so one noisy tenant doesn't starve others.
- **Config safety:** validate, canary, atomic reload without dropping connections; keep last-known-good.
- **Latency budget:** a gateway typically adds ~1–5 ms (more with heavy plugins/auth lookups) — measure; avoid network calls in the hot path.
- **Observability:** golden signals per route; trace sampling; audit logs.
- **Failure of dependencies:** if rate-limit store (Redis) or IdP is down, define **fail-open vs fail-closed** per route (public read → fail-open with local limits; payments → fail-closed).

## 5. Real-world examples

- **Netflix Zuul / Spring Cloud Gateway:** edge service for dynamic routing, filters (auth, canary), resilience; Netflix later built **Zuul 2** (async, Netty) and uses **GraphQL federation (DGS)** ([Netflix: Zuul 2](https://netflixtechblog.com/zuul-2-the-netflix-journey-to-asynchronous-non-blocking-systems-45947377fb5c)).
- **Amazon API Gateway:** managed REST/HTTP/WebSocket APIs with auth (IAM/Cognito/JWT/Lambda authorisers), throttling (token bucket, account/stage/key limits), usage plans, caching, canary stages ([docs](https://docs.aws.amazon.com/apigateway/latest/developerguide/welcome.html)).
- **Kong / Apigee / Azure API Management / Tyk:** plugin-based gateways with developer portals, analytics and monetisation ([Kong docs](https://docs.konghq.com/gateway/latest/)).
- **Envoy-based gateways** (Istio Ingress, Emissary, Envoy Gateway) and the Kubernetes **Gateway API** ([gateway-api.sigs.k8s.io](https://gateway-api.sigs.k8s.io/)) standardise ingress configuration.
- **SoundCloud:** originated the **BFF** pattern when mobile/web needs diverged ([Phil Calçado: "The Back-end for Front-end Pattern"](https://philcalcado.com/2015/09/18/the_back_end_for_front_end_pattern_bff.html)).
- **Uber:** domain gateways in **DOMA** to reduce coupling in a sprawling service graph ([Uber blog](https://www.uber.com/blog/microservice-architecture/)).
- **Stripe/GitHub/Twilio public APIs:** versioned, key/OAuth-authenticated, rate-limited with `X-RateLimit`-style headers.

## 6. Hands-on example

### 6.1 Kong declarative config (routing + JWT + rate limit + plugins)

```yaml
_format_version: "3.0"
services:
  - name: orders
    url: http://orders.internal:8080
    connect_timeout: 1000
    read_timeout: 3000
    retries: 1
    routes:
      - name: orders-v1
        paths: ["/v1/orders"]
        strip_path: false
    plugins:
      - name: jwt                       # verify token signature/exp at the edge
      - name: rate-limiting
        config: { minute: 600, policy: redis, redis_host: redis, limit_by: consumer, fault_tolerant: true }
      - name: correlation-id
        config: { header_name: X-Request-ID, generator: uuid }
  - name: catalog
    url: http://catalog.internal:8080
    routes: [ { name: catalog-v1, paths: ["/v1/catalog"] } ]
    plugins:
      - name: proxy-cache               # cache idempotent GETs
        config: { response_code: [200], request_method: ["GET"], cache_ttl: 30, strategy: memory }
```

### 6.2 NGINX as a minimal gateway (routing, limits, auth subrequest, canary)

```nginx
limit_req_zone $binary_remote_addr zone=perip:10m rate=20r/s;
map $http_x_canary $orders_pool { default orders_v1; "true" orders_v2; }

upstream orders_v1 { least_conn; server 10.0.1.11:8080; server 10.0.1.12:8080; keepalive 32; }
upstream orders_v2 { server 10.0.9.11:8080; }

server {
    listen 443 ssl http2;
    server_name api.example.com;

    location = /_auth {                      # delegate authn to an internal auth service
        internal;
        proxy_pass http://auth.internal/validate;
        proxy_pass_request_body off;
        proxy_set_header Content-Length "";
        proxy_set_header X-Original-URI $request_uri;
    }

    location /v1/orders/ {
        limit_req zone=perip burst=40 nodelay;
        auth_request /_auth;
        auth_request_set $uid $upstream_http_x_user_id;
        proxy_set_header X-User-Id $uid;
        proxy_set_header X-Request-ID $request_id;
        proxy_connect_timeout 1s;  proxy_read_timeout 3s;
        proxy_next_upstream error timeout http_503;  proxy_next_upstream_tries 2;
        proxy_pass http://$orders_pool;
    }
}
```

### 6.3 Token bucket limiter (what the gateway plugin does) — runnable

```python
import time, threading

class TokenBucket:
    def __init__(self, rate_per_s: float, burst: int):
        self.rate, self.burst = rate_per_s, burst
        self.tokens, self.ts = float(burst), time.monotonic()
        self.lock = threading.Lock()

    def allow(self, cost: int = 1) -> bool:
        with self.lock:
            now = time.monotonic()
            self.tokens = min(self.burst, self.tokens + (now - self.ts) * self.rate)   # refill
            self.ts = now
            if self.tokens >= cost:
                self.tokens -= cost
                return True
            return False

buckets: dict[str, TokenBucket] = {}
def check(api_key: str) -> tuple[int, dict]:
    b = buckets.setdefault(api_key, TokenBucket(rate_per_s=5, burst=10))
    return (200, {}) if b.allow() else (429, {"Retry-After": "1"})

if __name__ == "__main__":
    codes = [check("key-A")[0] for _ in range(15)]       # instant burst of 15
    print(codes)                                          # first 10 allowed (burst), the rest 429
    time.sleep(1)
    print([check("key-A")[0] for _ in range(6)])          # ~5 tokens refilled -> 5×200 then 429
```

### 6.4 Capacity sketch

```
Peak 50,000 RPS at the edge; gateway node (NGINX/Envoy, 8 vCPU) ≈ 15–25k RPS with JWT verify (local, cached keys) + rate limit (local).
→ 50,000 / 20,000 = 2.5 → run ≥ 6 nodes across 3 AZs (survive an AZ loss: 4 nodes × 20k = 80k ≥ 50k).
Redis rate limiter: 50k checks/s ≈ 50k Lua calls/s — within one Redis shard (100k+ ops/s) but a latency (+0.3–0.5 ms) and SPOF → use local pre-check + Redis for global accuracy, fail-open fallback.
Latency budget: edge (TLS+route+auth+limit) ≤ 5 ms p99; upstream timeout total ≤ 300 ms.
```

## 7. Trade-offs & decision guide

| Decision | Option A | Option B | Choose A when | Choose B when |
|---|---|---|---|---|
| Gateway presence | Gateway | Direct service exposure / LB only | Many services, external clients, uniform policy needs | Single service, internal-only traffic |
| Topology | Single gateway | Per-domain / BFF per client | Small org/few services | Many teams, diverse clients, blast radius concerns |
| Auth location | Gateway validates tokens | Every service validates | Uniform edge policy, performance | Zero-trust (do both: edge + service-level authz) |
| Rate limiting | Central (Redis) | Local per node | Strict quotas/billing | Abuse protection, ultra-low latency |
| Aggregation | In gateway/BFF | Client composes | Slow/mobile clients, chatty UIs | Clients are servers with good networks |
| Build vs buy | Managed (AWS API GW/Apigee) | Self-hosted (Kong/Envoy/NGINX) | Speed, low ops | Cost at scale, custom behaviour, portability |
| Mesh vs gateway | Mesh for east-west + gateway for north-south | Gateway only | Many services/languages | Few services |
| Protocol | REST edge, gRPC internal | gRPC/GraphQL at edge | Public APIs; browser clients | Controlled clients; strong schema needs |

## 8. Common pitfalls & anti-patterns

- ❌ **God gateway:** business logic, orchestration and data transformation accumulate → single team bottleneck, slow releases. Keep policy-only; push composition to BFFs/services.
- ❌ **Gateway as SPOF/bottleneck:** single instance/AZ, synchronous calls to slow dependencies in the hot path, no timeouts.
- ❌ **Authn only at the gateway** (services trust any caller on the network) → lateral movement risk. Use mTLS/network policies, service-level authz.
- ❌ **Coarse authz only:** object-level checks must be in services (BOLA/IDOR is the top API vulnerability — [OWASP API Security Top 10](https://owasp.org/API-Security/)).
- ❌ **Unbounded retries at the gateway** → amplifies outages; retry only idempotent calls with a budget.
- ❌ **Per-node in-memory rate limits** with many nodes → effective limit N× higher; or **Redis outage → total outage** because the limiter fails closed.
- ❌ **Caching authenticated responses** without keying on identity.
- ❌ **Ignoring request size/timeouts** → slowloris and large-body DoS; set limits.
- ❌ **Different gateways with inconsistent policies** (no central config/versioning).
- ⚠️ **Long-lived WebSocket/SSE through a gateway** with default timeouts → dropped connections; configure idle timeouts and buffering.
- ⚠️ **Header spoofing:** strip inbound `X-User-Id`-style headers from clients before injecting verified ones.
- ⚠️ **Gateway version/config drift** across environments; no canary for gateway config changes.
- ⚠️ **Latency creep** from plugin chains — measure per-plugin cost.

## 9. Interview question bank

| # | Question | Level | Where it shows up | What a strong answer covers |
|---|---|---|---|---|
| 1 | What is an API gateway and why use one? | Beginner | Microservice designs | Single entry, routing, cross-cutting concerns, client decoupling |
| 2 | API gateway vs load balancer vs reverse proxy? | Intermediate | Roadmap/definitions | Scope & awareness (API/identity vs instances), layering, overlap |
| 3 | What belongs in the gateway and what doesn't? | Intermediate | Judgement | Auth, rate limit, routing, TLS vs business logic, fine-grained authz, data access |
| 4 | How would you implement rate limiting at the gateway? | Intermediate | [Rate limiter](../13-case-studies/03-rate-limiter.md) | Token bucket, per key/route, Redis/Lua vs local, 429/Retry-After, fail-open/closed |
| 5 | How does authentication work through the gateway? | Intermediate | Security | JWT verification w/ JWKS cache, identity propagation, mTLS internally, service-level authz |
| 6 | What is the BFF pattern and when would you use it? | Intermediate | Mobile/web | Per-client aggregation layer; vs single gateway; ownership by frontend team |
| 7 | How do you prevent the gateway from becoming a bottleneck/SPOF? | Advanced | Reliability | Stateless horizontal scaling, multi-AZ, thin logic, caching, timeouts, split by domain |
| 8 | Gateway aggregation vs client-side composition vs GraphQL? | Advanced | API design | Round trips on mobile, partial failures, coupling, caching, N+1 |
| 9 | How do you do canary releases/blue-green via the gateway? | Intermediate | CI/CD | Weighted routing, header-based routing, metrics gates, rollback |
| 10 | How do you handle API versioning at the gateway? | Intermediate | API evolution | Path/header routing to versioned services, deprecation, transformations, telemetry |
| 11 | What happens if the auth service or Redis is down? | Advanced | Failure modes | Cached keys, local fallback, fail-open vs fail-closed per route, circuit breakers |
| 12 | How do you propagate identity and trace context downstream? | Intermediate | Observability/security | Verified headers/internal JWT, `traceparent`, request IDs, strip spoofed headers |
| 13 | How would you design a gateway from scratch? | Advanced | System design | Data plane vs control plane, plugin pipeline, config distribution, routing trie, hot reload, rate limit store |
| 14 | How do you secure public APIs against abuse beyond rate limits? | Advanced | Security | WAF, bot detection, schema validation, quotas, anomaly detection, API keys + OAuth, request size/time limits |
| 15 | How does the gateway interact with service discovery? | Intermediate | Microservices | Registry/K8s endpoints, health, client-side vs delegating to LB/mesh |
| 16 | Should gateway and service mesh coexist? | Advanced | Platform | North-south vs east-west; overlapping features; mesh ingress gateway |
| 17 | How do you handle WebSocket/gRPC streaming via the gateway? | Advanced | Real-time | Upgrade support, idle timeouts, connection limits, gRPC-Web/HTTP2 |
| 18 | How would you cache responses at the gateway safely? | Intermediate | Performance | GET only, key on path+params+auth scope, TTL, `Vary`, purge, no PII leakage |

## 10. Worked answers

### Q: What should an API gateway do, and — just as importantly — what should it *not* do?

**Model answer**

**Do (cross-cutting, domain-agnostic, cheap, declarative):**
1. **Edge security:** TLS termination, WAF/IP rules, request size/time limits, CORS, bot checks.
2. **Authentication:** validate JWT/API key/mTLS; coarse authorisation (scopes, plan, route allow-list); forward verified identity.
3. **Traffic management:** routing (host/path/header), weighted/canary routing, rate limiting + quotas + concurrency caps, timeouts, idempotent-only retries, circuit breaking, load shedding.
4. **Protocol handling:** HTTP/2, gRPC-Web ↔ gRPC, WebSocket upgrade, REST ↔ gRPC transcoding.
5. **Observability:** request IDs, trace context, access logs, per-route RED metrics.
6. **Light aggregation / response shaping** where it prevents chatty clients — or delegate to a BFF.

**Don't:**
1. **Business rules or workflows** (pricing, order orchestration) — creates a distributed monolith and a team bottleneck; the gateway becomes the thing every team must change.
2. **Fine-grained/object-level authorisation** (does user X own order 42?) — requires domain data; belongs in the owning service. Gateway-only auth leaves services exposed to anything inside the network.
3. **Direct database access** or heavy data transformation/computation in the hot path.
4. **Stateful behaviour** (sessions in memory, sticky logic) — breaks horizontal scaling.
5. **Hidden long synchronous chains** to slow policy services (adds latency and a failure dependency per request) — cache decisions/keys instead.
6. **Replace service-level resilience** — services still need their own timeouts, validation and authz (defence in depth).

*Rule of thumb:* *if a change requires a domain expert, it doesn't belong in the gateway; if it applies identically to every API, it does.* Keep config in Git, versioned, validated, and rolled out with canaries.

**Follow-ups**
- *Where does aggregation go then?* In a **BFF** or composition service owned by the client team; the edge gateway stays policy-only.
- *JWT validation locally or call IdP each time?* Locally with cached JWKS (keys rotate, refresh on `kid` miss); introspect opaque tokens with short caches.
- *Do you still need mTLS inside?* Yes — protects against compromised workloads and spoofed headers; mesh automates it.

### Q: Design rate limiting at the API gateway for a public API with free (60 req/min) and paid (6,000 req/min) tiers, running on 10 gateway nodes.

**Model answer**

*Requirements:* per-API-key limits by plan; bursts tolerated; accurate enough for billing fairness; low latency (< 1 ms overhead typical); survives limiter-store failure; transparent to clients.

*Algorithm:* **token bucket** per `(api_key, route-group)` — free: rate 1/s, burst 20; paid: rate 100/s, burst 2,000. Easy to explain, supports bursts, constant memory per key (`tokens`, `last_refill_ts`).

*Where state lives:*
- **Central Redis** (cluster; keys sharded by API key via consistent hashing): one **Lua script** atomically refills + decrements → exact global limits. Cost: one Redis round trip (~0.3–0.5 ms in-AZ) per request; 50k RPS ⇒ 50k ops/s (OK for a small cluster).
- **Optimisation — local token leases:** each gateway node takes a *lease* of N tokens (e.g. 10% of the bucket) from Redis and spends them locally, refilling when exhausted → ~10–50× fewer Redis calls, bounded inaccuracy (≤ nodes × lease), good for high-volume paid keys. Free-tier keys (rarely heavy) can do exact per-request checks.
- **Pure local `limit/10` per node:** cheapest but inaccurate when traffic isn't evenly spread by the LB — acceptable only for coarse abuse protection.

*Response behaviour:* `429 Too Many Requests` + `Retry-After` + `RateLimit-Limit/Remaining/Reset`; don't charge rejected requests; log/metric per key; separate **quota** (monthly) from **rate** (per second).

*Failure modes:* **Redis down →** per-route choice: **fail-open** with conservative local limits for read endpoints; **fail-closed** for expensive/sensitive ones (e.g. password reset, payments). Circuit-break the limiter calls with a tight timeout (e.g. 5 ms) so the limiter doesn't add latency when unhealthy.

*Edge cases:* clock skew (use Redis `TIME` or monotonic local); burst abuse via many keys (add IP/ASN limits and anomaly detection); distinct limits for *concurrency* (in-flight) to protect upstreams; **order of checks:** cheap unauthenticated IP limit before JWT validation.

*Capacity:* 10 nodes × 20k RPS capability; Redis memory: 1M active keys × ~100 B ≈ 100 MB.

**Follow-ups**
- *Why not fixed window?* Boundary bursts allow 2× rate at the window edge; sliding-window counters fix it at slightly higher cost.
- *How would you make it multi-region?* Region-local buckets with a share of the global limit (e.g. 70/30) + async reconciliation; strict global limits cost a cross-region round trip.
- *How do you handle a customer upgrading plans?* Config change propagates via control plane; bucket parameters read from a cached plan lookup (TTL ~30 s).

### Q: Your mobile app's home screen needs data from 6 services over a 4G connection and takes 2 s. How do you fix it architecturally, and where does the gateway/BFF fit?

**Model answer**

*Diagnosis:* the client performs 6 sequential REST calls over a high-latency link: each costs ≥ 1 RTT (≈ 100–150 ms on mobile incl. radio), plus payloads carrying fields the screen never uses. Sum ≈ 6 × (RTT + server time) ≈ 1–2 s.

*Fix 1 — Aggregate server-side in a **Mobile BFF**:* one `GET /home` call; the BFF (close to the services, in the same region/DC where RTT ≈ 1 ms) fans out to the 6 services **in parallel** with per-call timeouts and returns just the fields the screen needs, with a stable, versioned contract. Client latency becomes ≈ 1 RTT + max(downstream) ≈ 150–300 ms.

*Fix 2 — Resilience in the BFF:* mark **required** (profile, feed) vs **optional** (recommendations, badges) data; optional failures return empty/cached sections ("graceful degradation"); circuit breakers per dependency; overall deadline (e.g. 400 ms); cache slow-changing data (catalog, config) with short TTLs; ETag/conditional GETs for unchanged payloads.

*Fix 3 — Payload shaping:* compact JSON/Protobuf, field selection, image URLs via CDN with responsive sizes, HTTP/2 or HTTP/3 to share one connection ([HTTP](../03-networking-dns-cdn/03-http-tcp-udp.md)), compression (brotli/gzip).

*Alternative — GraphQL BFF:* clients specify exact fields; DataLoader batches downstream calls; persisted queries for caching; cost limits. Choose if many screens/clients and fast UI iteration; choose a plain REST BFF endpoint per screen if the number of screens is manageable.

*Where the gateway fits:* the **edge gateway** terminates TLS, authenticates, rate-limits, and routes `/mobile/*` to the Mobile BFF; the BFF holds composition logic (owned by mobile team); internal calls to services use gRPC with deadlines. Don't put composition in the edge gateway (god-gateway). Add tracing to prove the improvement (p95 home-screen API 2000 ms → ~350 ms).

**Follow-ups**
- *One BFF or one per platform?* One per *experience* (mobile vs web) if payloads/flows differ; share libraries to avoid duplication; avoid per-OS BFFs unless needed.
- *What if one downstream is slow (p99 3 s)?* Per-call timeout + fallback; hedge; cache; make it optional/lazy-loaded after first paint.
- *Offline/poor networks?* Caching in app, stale-while-revalidate, pagination, background sync.

## 11. Interviewer's perspective

- **Probing:** Do you understand the gateway as a **policy/edge** component rather than a business tier? Can you reason about its failure modes (SPOF, latency, limiter store down) and its relation to LB/mesh/BFF?
- 🟢 **Green flags:** distinct roles for LB vs gateway vs mesh vs BFF; thin gateway; auth + rate limit + routing + observability; fail-open/closed decisions; stateless HA; canary via weighted routing; defence-in-depth (services authorise too); pipelines ordered cheap-first.
- 🔴 **Red flags:** "gateway does everything" (business logic); single instance; no mention of auth/rate-limit; treating the gateway as the only security layer; unbounded retries; aggregating in the client over slow links without justification; conflating gateway with load balancer.
- **Typical follow-up chain:** *where does auth happen?* → *how is rate limiting done across nodes?* → *what if Redis dies?* → *is the gateway a SPOF?* → *how do you add a new service/route/version?* → *how do you serve mobile and web differently?* → *how do you roll out a gateway config change safely?*

## 12. Cheat sheet

1. **Gateway = single entry** for routing + cross-cutting policy (authn, rate limit, TLS, observability, light transformation).
2. **LB** spreads traffic across instances; **gateway** is API-aware (routes across services/versions, identity, plans); **mesh** secures east-west; **BFF** tailors APIs per client.
3. **Keep it thin & stateless** — no business logic, no object-level authz, no session state.
4. **Order of policies:** TLS/WAF/size → IP limit → authn → user limit → authz → route → upstream.
5. **Rate limit** with token bucket; central Redis (Lua) for accuracy, local leases for speed; `429` + `Retry-After`; define **fail-open vs fail-closed**.
6. **Auth:** verify JWT locally with cached JWKS; propagate identity; strip spoofable headers; services still authorise.
7. **Aggregation:** parallel calls, per-call timeouts, required vs optional, partial responses — preferably in a **BFF**.
8. **HA:** horizontally scaled, multi-AZ, config via GitOps with canary, per-domain gateways to limit blast radius.
9. Canary/blue-green via **weighted or header routing** at the gateway.

## 13. Further reading

- Chris Richardson — [API Gateway pattern](https://microservices.io/patterns/apigateway.html)
- Microsoft — [Gateway Routing](https://learn.microsoft.com/en-us/azure/architecture/patterns/gateway-routing), [Gateway Aggregation](https://learn.microsoft.com/en-us/azure/architecture/patterns/gateway-aggregation), [Gateway Offloading](https://learn.microsoft.com/en-us/azure/architecture/patterns/gateway-offloading), [Backends for Frontends](https://learn.microsoft.com/en-us/azure/architecture/patterns/backends-for-frontends)
- Phil Calçado — [The Back-end for Front-end Pattern (BFF)](https://philcalcado.com/2015/09/18/the_back_end_for_front_end_pattern_bff.html)
- [OWASP API Security Top 10](https://owasp.org/API-Security/)
- AWS — [API Gateway developer guide](https://docs.aws.amazon.com/apigateway/latest/developerguide/welcome.html) · Kong — [Gateway docs](https://docs.konghq.com/gateway/latest/) · [Kubernetes Gateway API](https://gateway-api.sigs.k8s.io/)
- [System Design Primer — Application layer](https://github.com/donnemartin/system-design-primer#application-layer)
- Related: [Load balancers](01-load-balancers.md) · [Microservices & service discovery](04-microservices-and-service-discovery.md) · [Design & implementation patterns (Gateway patterns, BFF)](../10-cloud-design-patterns/01-design-and-implementation-patterns.md) · [Rate limiter case study](../13-case-studies/03-rate-limiter.md) · [Security patterns](../11-reliability-resiliency-security/03-security-patterns.md)
