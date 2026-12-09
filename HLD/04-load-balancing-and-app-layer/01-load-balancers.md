# Load Balancers (L4 vs L7, Reverse Proxy, Health Checks & HA)

> **Roadmap node(s):** Load Balancers, Layer 4 vs Layer 7, Load Balancer vs Reverse Proxy · **Level:** Beginner → Advanced · **Read time:** ~30 min
> **Prerequisites:** [HTTP, TCP, UDP](../03-networking-dns-cdn/03-http-tcp-udp.md), [Performance vs scalability](../01-foundations/03-performance-vs-scalability.md), [DNS](../03-networking-dns-cdn/01-domain-name-system.md)

## 1. TL;DR

- A **load balancer (LB)** distributes incoming traffic across multiple backend servers to improve **throughput, availability and horizontal scalability**, and to hide individual server failures.
- **L4 LB** routes on **IP + port (TCP/UDP)** without understanding the payload: fastest, protocol-agnostic. **L7 LB** terminates the application protocol (HTTP/gRPC) and routes on **host, path, headers, cookies**: smarter, more CPU, enables TLS termination, canary, rewrites, auth, WAF.
- A **reverse proxy** sits in front of servers and forwards client requests; a **load balancer is a reverse proxy that spreads load across several servers**. Reverse proxy ⊇ caching, TLS, compression, routing, security; LB ⊇ distribution + health checks. Most modern L7 LBs (NGINX, HAProxy, Envoy, ALB) are both.
- **Health checks** (active + passive) remove bad nodes; **connection draining** removes them gracefully.
- **The LB itself must not be a single point of failure:** active-passive with a floating VIP (VRRP/keepalived), active-active behind **anycast/ECMP/DNS**, or managed cloud LBs spanning AZs.
- Layers compose: **DNS/GeoDNS → global LB/anycast → regional L4 → L7 LB/gateway → service**.

## 2. Why this matters in interviews

- It's the **first box** after the client in nearly every architecture diagram. Interviewers immediately ask: *L4 or L7? Algorithm? What if it dies? Where does TLS terminate? Sticky sessions?*
- Case studies: [design a load balancer](../13-case-studies/31-load-balancer.md), [rate limiter](../13-case-studies/03-rate-limiter.md), [CDN](../13-case-studies/32-content-delivery-network.md), [chat](../13-case-studies/11-chat-system-whatsapp.md) (WebSocket LB), [CI/CD](../13-case-studies/37-code-deployment-cicd.md) (blue/green via LB).

## 3. Core concepts (from first principles)

**Problem:** one server tops out (CPU, memory, connections) and is a single point of failure. With N servers you need something to **pick one per request**, **stop sending to dead ones**, and present **one address** to clients.

**Analogy:** a restaurant host seats arriving guests at tables with free capacity; skips tables that are closed; guests only see "the restaurant".

### 3.1 What a load balancer does

1. **Distribute** requests/connections across a pool ([algorithms](02-load-balancing-algorithms.md)).
2. **Health-check** backends and route only to healthy ones.
3. **Terminate or pass through TLS** ([TLS](../03-networking-dns-cdn/03-http-tcp-udp.md#42-tls-handshake-tls-12-vs-13)).
4. **Maintain persistence** when needed (sticky sessions).
5. **Absorb spikes & attacks** (connection limits, SYN-flood protection, rate limiting, WAF at L7).
6. **Enable deployments:** rolling, blue/green, canary (weighted pools).
7. **Provide observability:** per-backend latency, error rates, access logs.

### 3.2 Layer 4 vs Layer 7

| | **L4 (transport)** | **L7 (application)** |
|---|---|---|
| Sees | src/dst IP, ports, TCP/UDP flags | Full HTTP/gRPC: method, URL, headers, cookies, body |
| Decision basis | 5-tuple hash, round robin, least conn | Host/path routing, header/cookie rules, weighted canary |
| Connection model | Usually **forwards packets** (NAT/DSR) or splices TCP; client ↔ backend is effectively one TCP flow | **Terminates** client connection and opens **separate** upstream connections (connection pooling/multiplexing) |
| TLS | Passthrough (can't read), or TLS-terminating L4 in some products | Terminates TLS; can re-encrypt to backend (end-to-end) |
| Performance | Very high (millions pps, low latency, little CPU/memory) | Lower (parsing, TLS, buffering) but scalable with horizontal L7 tier |
| Features | Basic: health, persistence by IP | Rewrites, redirects, compression, caching, auth, rate limit, WAF, retries, circuit breaking, request mirroring, gRPC/HTTP2 awareness |
| Protocols | Any TCP/UDP (DBs, MQTT, game servers, SMTP) | HTTP/1.1, HTTP/2, gRPC, WebSocket (and a few others) |
| Gotchas | Can't balance **per request** for long-lived HTTP/2/gRPC connections (pins) ; client IP hidden unless PROXY protocol/DSR | More CPU, more latency (tens–hundreds of µs to ms), more config surface; HTTP parsing vulnerabilities |
| Examples | AWS **NLB**, Google Cloud Network LB, LVS/IPVS, Maglev, HAProxy (tcp mode), Katran (Meta), MetalLB | AWS **ALB**, NGINX, HAProxy (http mode), Envoy, Traefik, Google Cloud HTTP(S) LB |

**Typical combination:** L4 tier (scales to huge pps, sprays connections) **in front of** an L7 tier (smart routing) — e.g. Google Maglev → GFE; Meta Katran (L4) → Proxygen (L7); AWS NLB → Envoy/NGINX fleet.

### 3.3 Load balancer vs reverse proxy (vs forward proxy)

```mermaid
flowchart LR
    subgraph Forward["Forward proxy — acts for CLIENTS"]
      C1[Client A] --> FP[Forward proxy]
      C2[Client B] --> FP
      FP --> Internet[(Internet servers)]
    end
    subgraph Reverse["Reverse proxy — acts for SERVERS"]
      Internet2[(Clients)] --> RP[Reverse proxy / LB]
      RP --> S1[Server 1]
      RP --> S2[Server 2]
    end
```

| | **Forward proxy** | **Reverse proxy** | **Load balancer** |
|---|---|---|---|
| Sits in front of | Clients (egress) | Servers (ingress) | Server pool (ingress, or internal) |
| Who knows about it | Client is configured to use it | Client unaware (thinks it's the server) | Client unaware |
| Purpose | Anonymity, content filtering, egress policy, caching for clients, corporate control | Hide/protect origin, TLS termination, caching, compression, routing, WAF, single entry | **Spread** load, health-check, fail over, scale |
| Number of backends | n/a | **One or many** | **Many** (by definition) |
| Examples | Squid, corporate proxy, VPN-like proxies | NGINX, Varnish, Cloudflare, Envoy | AWS ELB/ALB/NLB, HAProxy, F5 BIG-IP |

**Key sentence for interviews:** *"A load balancer is a specialised reverse proxy whose main job is distributing requests across multiple backends and keeping unhealthy ones out of rotation; a reverse proxy may front a single server purely for TLS, caching or security. In practice NGINX/HAProxy/Envoy do both."* Hardware LBs (F5, Citrix) vs software (HAProxy/NGINX/Envoy) vs cloud-managed (ALB/NLB, GCLB, Azure LB/Application Gateway).

## 4. How it works

### 4.1 Reference topology

```mermaid
flowchart TB
    Client["Clients"] --> DNS["DNS / GeoDNS / Anycast"]
    DNS --> GLB["Global LB / Edge (anycast)"]
    GLB --> R1["Region A"]
    GLB --> R2["Region B"]
    subgraph R1["Region A"]
      L4["L4 LB (NLB / Maglev-style)<br/>HA pair or ECMP fleet"] --> L7a["L7 LB / Ingress<br/>(TLS term, routing)"]
      L7a --> GW["API Gateway"]
      GW --> SvcA["Service A (N instances)"]
      GW --> SvcB["Service B (N instances)"]
      SvcA --> DB[("DB / cache")]
    end
```

### 4.2 Packet-level modes (L4)

| Mode | How | Pros | Cons |
|---|---|---|---|
| **NAT / full-proxy** | LB rewrites destination (and source) IPs; return traffic passes back through the LB | Simple; works anywhere | LB is on the return path (bandwidth bottleneck); stateful |
| **DSR (Direct Server Return)** | LB rewrites only the L2/L3 destination (MAC or encapsulation); **server replies directly to client** | LB sees only inbound (responses are usually 10× bigger) → huge throughput; preserves client IP | Servers need the VIP on loopback; same L2/tunnel; L4 only; harder health/visibility |
| **IP-in-IP / GRE / GUE encapsulation** (Maglev, Katran) | LB tunnels packet to backend which decaps; backend replies directly (DSR) | Cross-subnet, scalable, stateless hashing + connection tracking | Needs MTU care (encap overhead), backend support |
| **TCP splice / proxy** | LB terminates TCP and opens a second connection | Can buffer, multiplex | More state, more latency |

**Connection consistency:** an L4 LB must send all packets of a flow to the same backend: **5-tuple hashing** (stateless) + **connection tracking table**; Maglev uses *consistent hashing* (see [algorithms](02-load-balancing-algorithms.md)) so flows survive backend/LB changes with minimal disruption.

### 4.3 L7 request flow

```mermaid
sequenceDiagram
    participant C as Client
    participant LB as L7 LB (reverse proxy)
    participant B1 as Backend 1
    participant B2 as Backend 2
    C->>LB: TCP + TLS handshake (SNI=api.example.com), HTTP/2
    C->>LB: GET /v1/orders/42 (Host, Cookie, Authorization)
    Note over LB: Route by host+path → pool "orders"<br/>Pick backend (least-conn), check health<br/>Add X-Forwarded-For / X-Request-ID
    LB->>B1: GET /v1/orders/42 (pooled keep-alive upstream conn)
    B1-->>LB: 200 OK
    LB-->>C: 200 OK (compressed, headers rewritten)
    C->>LB: POST /v1/orders (retry-safe?)
    LB->>B2: forward
    B2--xLB: connection reset
    Note over LB: Idempotent? retry on another healthy backend with budget
    LB->>B1: retry
    B1-->>LB: 201
    LB-->>C: 201
```

Client IP preservation: **`X-Forwarded-For` / `Forwarded`** headers (L7), **PROXY protocol** (L4 → backend, v1/v2), or DSR/transparent mode. Only trust headers added by *your own* proxies.

### 4.4 Health checks & draining

| Type | How | Notes |
|---|---|---|
| **Active (probing)** | LB periodically sends TCP connect / HTTP `GET /healthz` / gRPC health RPC | Interval (e.g. 5 s), timeout, **unhealthy threshold** (e.g. 3 failures) and **healthy threshold** (e.g. 2 successes) to avoid flapping |
| **Passive (outlier detection)** | Observe real traffic: consecutive 5xx/timeouts → eject for a backoff period | Catches problems probes miss; Envoy's *outlier detection* |
| **Shallow vs deep** | Shallow = process up, port open. Deep = dependencies (DB, cache) reachable | ⚠️ Deep checks can cause **cascading removal** of all nodes when a shared dependency blips. Prefer *liveness* (is process alive) vs *readiness* (should it get traffic) split, and fail open (panic mode) if too many are unhealthy |
| **Slow start** | Ramp traffic gradually to a newly healthy node (JIT warm-up, caches) | Prevents a fresh node being crushed by least-connections |
| **Connection draining (deregistration delay)** | On scale-in/deploy: stop new connections, let in-flight finish (e.g. 30–300 s), then terminate | Essential for zero-downtime rolling deploys |

**Panic/fail-open behaviour:** if <X% of backends are healthy, send to all anyway (Envoy `panic threshold`, default 50%) — better than total outage from false-positive health checks.

### 4.5 Session persistence (sticky sessions)

Route a user to the same backend: **source-IP hash** (breaks behind NAT/mobile), **cookie insert/pin** (LB sets `AWSALB`/`SERVERID` cookie), **header/consistent-hash on user/session ID**. Use sparingly — it **hurts balance, makes scale-in painful, and loses state if the node dies**. Prefer **stateless services + external session store** ([Horizontal scaling](03-horizontal-scaling.md)). Legit uses: WebSocket/long-lived connections, in-memory caches with locality (consistent hashing), legacy apps.

### 4.6 High availability of the LB itself

| Approach | How it works | Failover | Notes |
|---|---|---|---|
| **Active-passive pair with floating VIP** | Two LBs share a **virtual IP** via VRRP/keepalived; passive monitors heartbeats; on failure it takes over the VIP (gratuitous ARP) | Seconds | Simple; passive capacity idle; needs same L2 network; state sync for conn tracking optional |
| **Active-active with ECMP/anycast** | Many LB nodes announce the same VIP via BGP; routers spread flows (ECMP hash); failed node withdraws route | Seconds | Scales horizontally (Maglev/Katran style); flow disruptions when set changes unless consistent hashing |
| **DNS-based** | Multiple LB IPs behind one name (round robin/health-checked) | TTL-bound (minutes) | Coarse; fine as outer layer ([DNS](../03-networking-dns-cdn/01-domain-name-system.md)) |
| **Cloud managed LB** | Provider runs a distributed fleet across AZs (ALB/NLB/GCLB) | Automatic | Pre-warming / scaling limits for sudden spikes; per-LCU cost |
| **Client-side / sidecar LB** | Each client library or sidecar picks backends (gRPC, Envoy, Finagle) | No central LB | Needs service discovery ([04](04-microservices-and-service-discovery.md)); more distributed logic |
| **Multi-region / GSLB** | Global tier steers traffic across regions | Minutes (DNS) or seconds (anycast) | Plan capacity for N−1 regions |

```mermaid
flowchart LR
    Client --> VIP(("VIP 203.0.113.10"))
    VIP --> LBA["LB-A (ACTIVE)"]
    VIP -.->|"takes over if heartbeat lost"| LBB["LB-B (STANDBY)"]
    LBA <-->|"VRRP heartbeats"| LBB
    LBA --> S1[Server 1]
    LBA --> S2[Server 2]
    LBA --> S3[Server 3]
```

Also: LB tiers are **stateless where possible** (hash-based), config deployed via GitOps with validation/canary, and **capacity planned for N+1 AZ failure**.

## 5. Real-world examples

- **Google Maglev:** software L4 LB running on commodity servers, ECMP + consistent hashing + connection tracking, DSR; see the [Maglev paper (NSDI '16)](https://research.google/pubs/maglev-a-fast-and-reliable-software-network-load-balancer/).
- **Meta Katran:** XDP/eBPF-based L4 LB, open-sourced ([github.com/facebookincubator/katran](https://github.com/facebookincubator/katran)); Proxygen at L7.
- **AWS Elastic Load Balancing:** ALB (L7, HTTP/gRPC/WebSocket, path/host routing), NLB (L4, TCP/UDP/TLS, static IPs, millions of rps), GWLB (appliance insertion) — [docs](https://docs.aws.amazon.com/elasticloadbalancing/latest/userguide/what-is-load-balancing.html).
- **Envoy / Istio / Linkerd:** L7 proxies as sidecars and edge gateways with outlier detection, retries, circuit breaking, zone-aware LB ([Envoy docs](https://www.envoyproxy.io/docs/envoy/latest/intro/arch_overview/upstream/load_balancing/overview)).
- **NGINX / HAProxy:** the workhorse software LBs; HAProxy powers many large sites (GitHub historically, Reddit, Stack Overflow) as L4/L7 LB.
- **Kubernetes:** Services (kube-proxy iptables/IPVS = L4 VIP), Ingress/Gateway API (L7), cloud `LoadBalancer` type provisions external LB.
- **Cloudflare:** anycast across all PoPs; L4 DDoS filtering (Unimog/ECMP), L7 proxy.

## 6. Hands-on example

### 6.1 NGINX as L7 LB with health, retries, TLS, upstream keep-alive

```nginx
upstream orders_pool {
    least_conn;
    server 10.0.1.11:8080 max_fails=3 fail_timeout=10s;
    server 10.0.1.12:8080 max_fails=3 fail_timeout=10s;
    server 10.0.1.13:8080 backup;               # only if others are down
    keepalive 64;                               # reuse upstream connections
}

server {
    listen 443 ssl http2;
    server_name api.example.com;
    ssl_certificate     /etc/ssl/api.crt;
    ssl_certificate_key /etc/ssl/api.key;

    location /v1/orders/ {
        proxy_pass http://orders_pool;
        proxy_http_version 1.1;
        proxy_set_header Connection "";
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_connect_timeout 1s;
        proxy_read_timeout 5s;
        proxy_next_upstream error timeout http_502 http_503;   # retry (idempotent methods only by default)
        proxy_next_upstream_tries 2;
    }
}
```

### 6.2 HAProxy L4 (TCP) and L7 (HTTP) with health checks

```haproxy
frontend fe_tcp_mqtt
    bind :1883
    mode tcp
    default_backend be_mqtt

backend be_mqtt
    mode tcp
    balance leastconn
    server m1 10.0.2.11:1883 check inter 2s fall 3 rise 2
    server m2 10.0.2.12:1883 check inter 2s fall 3 rise 2

frontend fe_http
    bind :80
    mode http
    acl is_api path_beg /api
    use_backend be_api if is_api
    default_backend be_web

backend be_api
    mode http
    balance roundrobin
    option httpchk GET /healthz
    cookie SRV insert indirect nocache      # sticky only if you must
    server a1 10.0.3.11:8080 check cookie a1 weight 100 slowstart 30s
    server a2 10.0.3.12:8080 check cookie a2 weight 100 slowstart 30s
```

### 6.3 Keepalived VIP failover (active-passive)

```text
vrrp_instance VI_1 {
    state MASTER            # BACKUP on the standby
    interface eth0
    virtual_router_id 51
    priority 120            # standby: 100
    advert_int 1            # heartbeat every 1 s -> failover ~3 s
    virtual_ipaddress { 203.0.113.10/24 }
    track_script { chk_haproxy }   # lower priority if haproxy dies
}
```

### 6.4 Capacity math

```
Peak 120,000 req/s, avg response 20 KB, avg TLS conns 300k concurrent.
L7 node (8 vCPU NGINX/Envoy): ~25–40k simple req/s with TLS resumption (benchmark yours!)
=> 120k / 30k = 4 nodes at 100% -> run ~8 (50% util) across 3 AZs (survive 1 AZ loss: 6 nodes carry 120k @ 67%)
Egress: 120k × 20 KB = 2.4 GB/s = ~19 Gbps -> NAT-mode LB on return path needs ≥ 25–40 Gbps NICs; DSR keeps responses off the LB.
Health check load: 8 LBs × 50 backends / 5 s = 80 probes/s — negligible, but make /healthz cheap.
```

### 6.5 Tiny L7 round-robin proxy to see the moving parts (Python stdlib)

```python
# Not production — shows pick/health/retry logic. Run backends on :9001/:9002 with `python3 -m http.server`.
import itertools, urllib.request, urllib.error
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

BACKENDS = ["http://127.0.0.1:9001", "http://127.0.0.1:9002"]
rr = itertools.cycle(BACKENDS)
down = set()

class Proxy(BaseHTTPRequestHandler):
    def do_GET(self):
        for _ in range(len(BACKENDS)):                  # try each backend at most once
            b = next(rr)
            if b in down:
                continue
            try:
                with urllib.request.urlopen(b + self.path, timeout=2) as r:
                    body = r.read()
                self.send_response(r.status); self.send_header("X-Served-By", b)
                self.send_header("Content-Length", str(len(body))); self.end_headers()
                self.wfile.write(body); return
            except (urllib.error.URLError, TimeoutError):
                down.add(b)                              # passive health: eject (add a timer to re-admit)
        self.send_error(503, "no healthy backends")

ThreadingHTTPServer(("127.0.0.1", 8080), Proxy).serve_forever()
```

## 7. Trade-offs & decision guide

| Question | L4 | L7 |
|---|---|---|
| Need path/host/header routing, canary by header, auth, rewrites? | ❌ | ✅ |
| Non-HTTP protocol (DB, MQTT, custom TCP/UDP)? | ✅ | ❌ (mostly) |
| Extreme throughput / lowest latency / static IPs? | ✅ | ⚠️ |
| End-to-end TLS without decrypting at LB? | ✅ passthrough | ⚠️ re-encrypt only |
| gRPC/HTTP2 per-request balancing? | ❌ pins connections | ✅ |
| WAF, rate-limit, caching at LB? | ❌ | ✅ |

| Deployment style | Pros | Cons | Choose when |
|---|---|---|---|
| Cloud managed LB | No ops, multi-AZ, integrated | Cost, limits, feature ceiling | Default on cloud |
| Self-managed NGINX/HAProxy/Envoy | Full control, cheap at scale | You own HA, patching, scaling | Custom routing, on-prem, edge |
| Hardware (F5) | Performance, vendor support | Cost, lock-in, slow change | Legacy/enterprise |
| Client-side / mesh | No central bottleneck, per-request control, locality | Complexity, library/sidecar rollout | Many internal microservices |
| DNS only | Trivial | Slow failover, uneven | Outer layer only |

## 8. Common pitfalls & anti-patterns

- ❌ **LB as single point of failure** (one instance, one AZ).
- ❌ **L4 LB in front of gRPC/HTTP2** with no per-request balancing → one hot backend.
- ❌ **Deep health checks** that touch the DB → DB hiccup removes every node → total outage. Use fail-open/panic mode.
- ❌ **No slow start / drain** → deploys cause error spikes; least-connections floods a cold node.
- ❌ **Idle-timeout mismatch**: if the *backend's* keep-alive timeout is **shorter** than the LB's idle timeout, the backend silently closes a connection the LB still considers reusable → intermittent 502s/resets. Rule of thumb: **backend keep-alive timeout > LB idle timeout** (so the LB is always the one to close idle upstream connections).
- ❌ **Sticky sessions as a crutch** for stateful servers.
- ❌ **Retrying non-idempotent requests** at the LB; unbounded retries amplify overload (retry storm). Use retry budgets.
- ❌ **Trusting client-supplied `X-Forwarded-For`**.
- ❌ **Same-AZ-only backends** or cross-AZ chatter ignoring locality costs/latency.
- ⚠️ **Hash-based algorithms with `hash % N`** (see [algorithms](02-load-balancing-algorithms.md)) — resizing reshuffles everything.
- ⚠️ **TLS cert expiry at the LB** — monitor and auto-renew.
- ⚠️ **Max connections / ephemeral port limits** on the LB→backend side (~64k per src-IP/dst-ip:port tuple).

## 9. Interview question bank

| # | Question | Level | Where it shows up | What a strong answer covers |
|---|---|---|---|---|
| 1 | What is a load balancer and why do we need one? | Beginner | Any design | Distribution, availability, scale-out, single address, health checks |
| 2 | L4 vs L7 load balancing? | Beginner | Core question | Layers, what each sees, TLS, performance, features, examples |
| 3 | Load balancer vs reverse proxy? | Intermediate | Roadmap node | Reverse proxy = in front of servers (even one); LB distributes; overlap; forward proxy contrast |
| 4 | How do health checks work? What are the risks? | Intermediate | Reliability | Active/passive, thresholds, readiness vs liveness, cascading removal, panic mode |
| 5 | How do you make the load balancer highly available? | Intermediate | Failure questions | VRRP/VIP, anycast/ECMP, multi-AZ managed, DNS, state sync |
| 6 | Where do you terminate TLS and why? | Intermediate | Security/perf | Edge termination vs passthrough vs re-encrypt; certs, mTLS, SNI, offload cost |
| 7 | What are sticky sessions and when are they a bad idea? | Intermediate | Stateful apps | Cookie/IP hash; imbalance; scale-in; prefer stateless + shared store |
| 8 | How would you load balance WebSockets / gRPC? | Advanced | Real-time | L7 with upgrade/H2 support, idle timeouts, per-stream balancing, least-conn |
| 9 | Walk through how a request flows through global → regional LBs. | Intermediate | Multi-region | DNS/anycast → regional L4 → L7 → gateway → service; failover levels |
| 10 | What is DSR and why would you use it? | Advanced | High-throughput LBs | Responses bypass LB; need VIP on server; L4 only; pros/cons |
| 11 | How do you preserve the client IP behind an LB? | Intermediate | Logging/security | X-Forwarded-For, PROXY protocol, DSR; trust boundary |
| 12 | How do you do zero-downtime deploys with an LB? | Intermediate | CI/CD | Connection draining, rolling/blue-green/canary, health gates, slow start |
| 13 | Which algorithm would you choose for X? | Intermediate | Algorithms | See [algorithms](02-load-balancing-algorithms.md): round robin vs least-conn vs consistent hash |
| 14 | 502 vs 503 vs 504 from the LB — what do they mean? | Intermediate | Debugging | Bad upstream response; no healthy upstream/overload; upstream timeout |
| 15 | How would you design a load balancer from scratch? | Advanced | [Case study 31](../13-case-studies/31-load-balancer.md) | Data plane/control plane, conn tracking, health, config push, HA, scale |
| 16 | How does the LB handle a thundering herd after a backend restarts? | Advanced | Ops | Slow start, connection limits, queueing/shedding, jitter |
| 17 | What's the difference between a hardware, software, and cloud LB? | Beginner | Choices | Cost, control, scale, ops burden |
| 18 | How do you load balance across regions? | Advanced | Global design | GeoDNS/anycast/GSLB, health, capacity N−1, data locality |
| 19 | When would you use client-side load balancing? | Advanced | Microservices | gRPC/xDS, service discovery, no central hop, locality, complexity |

## 10. Worked answers

### Q: Explain L4 vs L7 load balancing and choose one for (a) a REST API with path-based routing, (b) a MySQL read-replica pool, (c) gRPC microservices.

**Model answer**

*Definitions.* **L4** operates on TCP/UDP connections: it picks a backend when the connection (SYN) arrives using the 5-tuple and then forwards packets for that flow; it never parses the payload. Cheap, very fast, protocol-agnostic, can't see URLs or terminate TLS (passthrough). **L7** terminates the client's connection, parses HTTP/gRPC, makes a **per-request** decision, and opens or reuses upstream connections — enabling content-based routing, TLS termination, header rewriting, retries, rate limiting, WAF, canary.

*(a) REST API with path routing (`/orders` → order pool, `/users` → user pool):* **L7** — routing depends on URL/headers; also want TLS termination, compression, gateway features, gradual rollouts. Possibly behind an **L4 NLB** for static IPs/scale.

*(b) MySQL read replicas:* **L4** (e.g. HAProxy tcp mode, ProxySQL if you need SQL-aware read/write split — which is effectively an L7 for the SQL protocol). Payload is a binary protocol; connection-level balancing with `leastconn` and health checks on replication lag (custom check script: remove replicas lagging > N seconds) is right. Connections are long-lived and pooled, so per-connection balancing is OK.

*(c) gRPC microservices:* **L7** HTTP/2-aware proxy (Envoy/mesh) or **client-side load balancing** with service discovery. L4 would assign each long-lived HTTP/2 connection to one backend; since all of a client's RPCs multiplex over that connection, load skews badly (and new pods get nothing until connections cycle). L7 balances **per request/stream** and adds retries, outlier detection, mTLS.

*Cost note:* L7 TLS termination at ~30k rps/node vs L4 millions pps/node ⇒ scale L7 horizontally behind an L4 tier.

**Follow-ups**
- *Can an L4 LB do HTTP/2 well with connection limits (`max_connection_age`)?* Server-side `MAX_CONNECTION_AGE` forces periodic reconnects which re-balances at L4 — a workaround, with reconnect churn.
- *How do you keep TLS end-to-end but still route by path?* Not possible at L4 (encrypted); you must terminate and re-encrypt at L7, or use SNI-based routing at L4 for host-level (not path-level) decisions.
- *Where does the client IP go with L4 NAT mode?* Backend sees LB IP unless PROXY protocol/DSR used.

### Q: What happens if the load balancer itself fails? Design for no single point of failure.

**Model answer**

I treat the LB like any tier: remove SPOFs at **node, AZ, and region** levels.

1. **Node level:** at least two LB instances. On-prem/VM: **active-passive** with VRRP/keepalived and a floating **VIP**; heartbeat every 1 s, 3 missed beats ⇒ standby claims the VIP and sends gratuitous ARP, failover ≈ 3–5 s. Existing connections are dropped unless connection-state is synchronised (conntrackd/HAProxy peers) — acceptable for HTTP with client retries, painful for long-lived TCP.
2. **Scale out instead of pairing:** **active-active** fleet announcing the VIP via **BGP/ECMP (anycast within the DC)**. Router hashes flows; a node failure withdraws its route (BFD detects in ~1 s). Use **consistent hashing in the LB tier** (Maglev-style) so adding/removing a node remaps only ~1/N flows. Used by Google (Maglev), Meta (Katran), Cloudflare.
3. **AZ level:** LB nodes in ≥3 AZs, backends in all AZs, **cross-zone balancing** (or zonal affinity with overflow). Capacity for N−1 AZ: if 3 AZs, each runs ≤ 66% utilisation.
4. **Region level:** DNS/Anycast GSLB with health-checked failover ([DNS](../03-networking-dns-cdn/01-domain-name-system.md)); multi-provider DNS; data replication aligned ([availability patterns](../02-cap-consistency-availability/04-availability-patterns.md)).
5. **Cloud:** managed LBs already span AZs; still check **scaling/pre-warm limits** for sudden 10× spikes and use multiple LBs/shards to limit blast radius.
6. **Control plane:** config changes deployed progressively with automated validation + instant rollback; the data plane keeps serving with last-known-good config if the control plane (service-discovery feed) is down.
7. **Testing:** chaos-test LB node kills, AZ blackholes; alert on 5xx at the LB, healthy-host count, SYN backlog, certificate expiry.

*Availability maths:* two independent LBs each 99.9% in parallel ≈ 1 − 0.001² = 99.9999% (ignoring failover time, shared dependencies) — see [availability in numbers](../02-cap-consistency-availability/05-availability-in-numbers.md).

**Follow-ups**
- *Active-passive wastes 50%?* Yes; acceptable for small setups, otherwise active-active.
- *What about split-brain with VRRP?* Both claim VIP if heartbeat link fails but data path works → use redundant heartbeat paths, fencing, or switch to routed ECMP.
- *What do clients experience during failover?* A few seconds of connection failures → clients need retries with backoff and idempotency.

### Q: Your L7 LB health checks hit `/health`, which queries the database. The DB has a 20-second blip. What happens and how do you fix it?

**Model answer**

*What happens:* every backend's `/health` fails ⇒ the LB marks **all** backends unhealthy ⇒ returns 503 for everything, even requests that don't need the DB (static pages, cached reads). After the DB recovers, health checks pass, **all nodes return simultaneously** and get hit by queued/retrying clients at once (thundering herd) — outage extended beyond the DB blip.

*Fixes:*
1. **Separate probes:** **liveness** (process alive; no dependencies) vs **readiness** (can serve traffic). The LB uses readiness, but readiness checks the *node-local* conditions (warm-up complete, not overloaded, local disk) — not *shared* dependencies, because a shared dependency failing makes *all* nodes unready equally and removing all of them can't help.
2. **Fail-open/panic mode:** if > X% of nodes unhealthy, route to all (Envoy default panic threshold 50%).
3. **Graceful degradation inside the app:** serve cached/stale data, return feature-flagged partial responses, circuit-break the DB calls ([Resiliency patterns](../11-reliability-resiliency-security/02-resiliency-patterns.md)).
4. **Hysteresis:** thresholds (fall 3 / rise 2), jittered probe intervals, **slow start** after recovery, connection/queue limits and load shedding to avoid herd.
5. **Passive outlier detection** to eject only individual bad nodes based on real 5xx rate.
6. **Observability:** distinguish "LB says unhealthy" from "dependency down" in dashboards.

**Follow-ups**
- *Then how do you stop sending traffic to a node whose DB connection pool is broken (node-specific)?* Include node-local signals (pool exhausted, error-rate over last N seconds) in readiness, or rely on passive ejection.
- *Kubernetes equivalent?* `livenessProbe` vs `readinessProbe` vs `startupProbe`; don't make liveness depend on downstreams or you cause restart storms.

### Q: Compare how you'd put a load balancer in front of a fleet of WebSocket servers vs. a fleet of stateless REST servers.

**Model answer**

| Concern | Stateless REST | WebSocket |
|---|---|---|
| Algorithm | Round robin / least-request / P2C (per-request) | **Least connections** (long-lived: count of open sockets matters) or P2C on connection count |
| Stickiness | Not needed | Not needed after the connection is established (the TCP connection *is* the stickiness); needed only to reconnect to a node with local state (consistent hash by room/user) |
| Timeouts | Seconds | Idle timeout > heartbeat interval (e.g. LB 350 s vs heartbeat 30 s); no short read timeouts |
| Deploys | Rolling with draining 30 s | Long drain; instruct clients to reconnect with jitter; connection rate limiting to avoid herd |
| Health | Request-level | Connection count/CPU/event-loop lag; refuse new conns when near limit |
| Capacity | rps | **concurrent connections** (fds, memory), plus reconnect storm headroom |
| LB layer | L7 or L4 | L4 is often enough and cheaper at millions of connections; L7 if you need path/auth routing at upgrade time |

Since placement is decided once per connection, balance may drift: newly started nodes take only new connections. Mitigate with periodic server-initiated rebalancing (close a % of connections gracefully) and least-connections.

**Follow-ups**
- *Why not round robin for sockets?* Connection durations vary hugely (minutes vs days) so counts diverge.
- *How does a message reach a client connected to a different node?* Pub/sub or registry ([real-time](../03-networking-dns-cdn/05-realtime-communication.md)).

## 11. Interviewer's perspective

- **Probing:** Do you know what each layer can/can't do? Can you reason about failure of the LB, health-check semantics and deployment mechanics? Do you avoid cargo-culting "put an LB in front"?
- 🟢 **Green flags:** distinguishes L4/L7 with examples and consequences (gRPC pinning, TLS); mentions health check pitfalls & draining; proposes multi-tier LBs; HA via VIP/anycast/multi-AZ; client IP preservation; capacity math with AZ loss.
- 🔴 **Red flags:** "the LB is just round robin"; single LB drawn with no HA; sticky sessions for everything; deep health checks hitting DB; conflates LB and API gateway/CDN; no idea what happens at deploy time.
- **Typical follow-up chain:** *where does the LB go?* → *L4 or L7?* → *what if it dies?* → *how does it know a server is dead?* → *how do you deploy without dropping requests?* → *how do you scale the LB?* → *multi-region?*

## 12. Cheat sheet

1. **L4** = IP/port, fast, any protocol, can't read HTTP. **L7** = HTTP-aware routing, TLS termination, per-request balancing.
2. **Reverse proxy** fronts servers (even one); **LB** = reverse proxy that distributes across many + health checks. **Forward proxy** fronts clients.
3. **Health checks:** active + passive; thresholds; **readiness ≠ liveness**; avoid deep shared-dependency checks; panic/fail-open.
4. **Drain connections** and **slow start** for safe deploys/scale events.
5. **LB HA:** VRRP VIP (active-passive), ECMP/anycast (active-active), multi-AZ managed, GSLB across regions.
6. **L4 + gRPC/HTTP2 = pinned connections** → use L7 or client-side LB.
7. **DSR** keeps big responses off the LB; **PROXY protocol / X-Forwarded-For** preserve client IP.
8. Prefer **stateless backends**; use sticky sessions only when unavoidable (WebSockets/local cache).
9. **Plan capacity for N−1 AZ** (≤ ~66% util in 3 AZs).
10. Typical stack: **DNS → L4 → L7 → gateway → services**.

## 13. Further reading

- Google — [Maglev: A Fast and Reliable Software Network Load Balancer](https://research.google/pubs/maglev-a-fast-and-reliable-software-network-load-balancer/)
- AWS — [Elastic Load Balancing: what is it](https://docs.aws.amazon.com/elasticloadbalancing/latest/userguide/what-is-load-balancing.html)
- Envoy — [Load balancing overview](https://www.envoyproxy.io/docs/envoy/latest/intro/arch_overview/upstream/load_balancing/overview), [outlier detection](https://www.envoyproxy.io/docs/envoy/latest/intro/arch_overview/upstream/outlier)
- [NGINX load balancing docs](https://nginx.org/en/docs/http/load_balancing.html) · [HAProxy documentation](https://docs.haproxy.org/)
- [System Design Primer — Load balancer & reverse proxy](https://github.com/donnemartin/system-design-primer#load-balancer)
- Related: [Load-balancing algorithms](02-load-balancing-algorithms.md) · [Horizontal scaling](03-horizontal-scaling.md) · [API gateway](05-api-gateway.md) · [Availability patterns](../02-cap-consistency-availability/04-availability-patterns.md) · [HTTP/TCP/UDP](../03-networking-dns-cdn/03-http-tcp-udp.md)
