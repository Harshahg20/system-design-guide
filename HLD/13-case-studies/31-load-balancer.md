# Design a Load Balancer

> **Difficulty:** Medium–Hard · **Frequently reported at / Likely at:** Google, Amazon (ELB/NLB team), Cloudflare, Meta (Katran/Proxygen), Microsoft Azure, Netflix; "design a load balancer" is a standard infrastructure-team question · **Time budget:** 45 min
> **Roadmap topics exercised:** [Load balancers (L4 vs L7, health checks, HA)](../04-load-balancing-and-app-layer/01-load-balancers.md), [Load-balancing algorithms](../04-load-balancing-and-app-layer/02-load-balancing-algorithms.md), [Horizontal scaling](../04-load-balancing-and-app-layer/03-horizontal-scaling.md), [DNS](../03-networking-dns-cdn/01-domain-name-system.md), [HTTP/TCP/UDP/TLS](../03-networking-dns-cdn/03-http-tcp-udp.md), [Availability patterns](../02-cap-consistency-availability/04-availability-patterns.md), [Consensus](../12-distributed-systems-advanced/01-consensus-paxos-raft.md)

---

## 1. Problem statement & clarifying questions

Design a **load balancer (LB)** service like AWS ELB/ALB/NLB, Google Maglev, or Envoy/HAProxy/NGINX deployments: it accepts client connections on one or more virtual IPs (VIPs) and distributes requests across a pool of backend servers, while detecting failures and staying highly available itself.

| Area | Question | Assumption |
|---|---|---|
| Layer | L4 (TCP/UDP), L7 (HTTP/gRPC), or both? | Offer both: an L4 tier at the edge, an L7 tier behind it. |
| Scale | Throughput, connections, requests/s? | 10 Mpps / 100 Gbit/s per site; 10 M concurrent connections; 1 M HTTP req/s per L7 cluster. |
| Tenancy | One LB for one service or a multi-tenant cloud LB product? | Multi-tenant ("LB-as-a-service"): thousands of VIPs, config via API. |
| Features | TLS termination, HTTP/2, WebSocket, sticky sessions, rate limit, path routing? | Yes for L7; L4 is pass-through. |
| Algorithms | Which balancing policies? | RR, weighted RR, least-connections, consistent hashing, power-of-two-choices. |
| Health | Active and passive checks? | Both. |
| HA | What if the LB dies? | No single point of failure; failover in < 5 s; connection survival where possible. |
| Dynamic backends | Autoscaling, service discovery? | Yes; API/DNS/xDS-based membership. |
| Global | Multi-region/GSLB? | Yes via DNS/anycast (brief). |

## 2. Requirements

**Functional**
1. Accept client traffic on VIP:port; forward to a healthy backend according to a policy.
2. Health checks (active probes + passive outlier detection); remove/restore backends automatically.
3. Session persistence (stickiness) where required.
4. TLS termination/origination, HTTP routing by host/path/header (L7).
5. Connection draining on deploy/scale-in; graceful backend removal.
6. Config management API: create LB, listeners, pools, rules; zero-downtime changes.
7. Observability: per-backend latency, errors, RPS, connection counts.

**Non-functional**
| Property | Target |
|---|---|
| Added latency | L4: < 100 µs; L7: < 1–2 ms (excluding TLS handshake) |
| Throughput | Line rate (≥ 40/100 GbE per node for L4) |
| Availability | 99.99–99.999 % — LB availability caps everything behind it |
| Scalability | Horizontal: add nodes → add capacity linearly |
| Failover | Detect & reroute < 5 s (L4 ECMP/BGP withdraw ≈ 1–3 s with BFD) |
| Consistency | Config convergence in seconds; brief inconsistency across LB nodes acceptable if hashing is consistent |
| Security | DDoS resistance (SYN flood), TLS best practices, isolation between tenants |

## 3. Capacity estimation

**Traffic**
- 1 M HTTP req/s at L7, average request 2 KB, response 20 KB → inbound 2 GB/s = 16 Gbit/s, outbound 20 GB/s = **160 Gbit/s** (responses dominate).
- Direct Server Return (DSR) for L4 means responses bypass the LB; the LB handles only the 16 Gbit/s request direction.
- Packet rate: 20 GB/s ÷ 1 500 B ≈ 13 Mpps outbound; small request packets at 1 M req/s × ~3 packets = 3 Mpps inbound plus ACKs.

**Per-node capacity (rule of thumb)**
| Node type | Throughput | Notes |
|---|---|---|
| Kernel L4 (iptables/IPVS) | ~1–3 Mpps | per core limited by interrupts |
| User-space/DPDK or XDP/eBPF L4 (Maglev, Katran) | **10–15 Mpps** per node, 10–40 Gbit/s | 8 cores dedicated |
| L7 proxy (Envoy/HAProxy/NGINX) | 50–100 k req/s per 8-core node for plain HTTP; **~5–20 k new TLS handshakes/s/core** (ECDSA P-256) | CPU bound; TLS and header parsing |

- L7: 1 M req/s ÷ 50 k = **20 nodes** + 100 % headroom for N+1 and failure of an AZ → ~40 nodes.
- L4: 3 Mpps ÷ 10 Mpps = 1 node; run **≥ 4** for HA/ECMP (even though capacity says 1).

**Connections & memory**
- 10 M concurrent connections L7: each connection ~ 10–20 KB (kernel buffers + proxy state) → 100–200 GB across fleet → 5 GB per node at 40 nodes — OK.
- L4 connection table (stateful NAT) 10 M × 64 B = 640 MB; Maglev-style L4 is *connection-tracking light* using consistent hashing + small per-node table.

**TLS**
- New connections/s: 200 k/s; ECDSA handshake ~0.15 ms CPU → 30 core-seconds/s → ~4 nodes' worth of 8 cores; session resumption (tickets) lowers this 5–10×.

**Health checks**
- 10 000 backends × 1 probe/5 s = 2 000 probes/s per checker region; multiply by number of LB nodes if each probes independently (40 × 2 000 = 80 000/s → too chatty for backends!). Therefore **centralised/shared health checking** (one checker group, results distributed to LB nodes) or probe-sharding is preferred.

**Config size:** 10 k LBs × 50 rules × 1 KB = 500 MB → push deltas, never the whole thing.

## 4. API design

### 4.1 Data-plane
Clients use standard protocols (TCP/TLS/HTTP) to the VIP — nothing custom.

### 4.2 Control-plane API (REST/gRPC; idempotent PUTs, etag-based optimistic concurrency)

```http
POST /v1/load-balancers
{ "name":"checkout-lb", "type":"application|network", "scheme":"internet-facing",
  "listeners":[{"port":443,"protocol":"HTTPS","cert_arn":"...","default_pool":"checkout-v2"}],
  "idle_timeout_s":60 }
-> 201 { "id":"lb-9a1","vip":"203.0.113.10","dns_name":"checkout-lb-9a1.lb.example.com" }

PUT  /v1/pools/{pool_id}
{ "algorithm":"least_request|round_robin|ring_hash|maglev|p2c",
  "health_check":{"type":"HTTP","path":"/healthz","interval_s":5,"timeout_s":2,"unhealthy_threshold":3,"healthy_threshold":2},
  "slow_start_s":30, "connection_draining_s":120,
  "stickiness":{"type":"cookie|source_ip|header","ttl_s":3600} }

PUT  /v1/pools/{pool_id}/members          # register/deregister backends
[{ "addr":"10.0.3.17:8080","weight":100,"az":"a" }, ...]
POST /v1/pools/{pool_id}/members/{id}:drain

POST /v1/rules                            # L7 routing
{ "lb_id":"lb-9a1","priority":10,"match":{"host":"api.example.com","path_prefix":"/v2/"},
  "action":{"forward":{"pool":"api-v2","weights":[{"pool":"api-v2","w":95},{"pool":"api-v2-canary","w":5}]}} }

GET  /v1/load-balancers/{id}/metrics?from=..&to=..   # requests, 4xx/5xx, p99, active_conns, healthy_hosts
```
- **Auth:** IAM/OAuth; mTLS for control-plane to data-plane; per-tenant quotas.
- **Versioned config snapshots** with staged rollout (canary a few LB nodes first) and instant rollback.

## 5. Data model

LB data is **configuration (small, relational, strongly consistent) + runtime state (ephemeral, in-memory)**.

```sql
load_balancer(lb_id PK, tenant_id, type, vip, scheme, created_at, config_version)
listener(listener_id PK, lb_id FK, port, protocol, tls_cert_id, default_pool_id)
route_rule(rule_id PK, listener_id FK, priority, match JSONB, action JSONB)
pool(pool_id PK, tenant_id, algorithm, health_check JSONB, drain_s, sticky JSONB)
pool_member(member_id PK, pool_id FK, addr, port, weight, az, admin_state, health_state, last_check_at)
certificate(cert_id PK, tenant_id, chain_pem_ref, key_ref -> KMS/HSM, not_after)
```
- **Config store:** a replicated strongly consistent store — Postgres/MySQL with replicas, or etcd/ZooKeeper (Raft/ZAB — [consensus](../12-distributed-systems-advanced/01-consensus-paxos-raft.md)) for watch-based push. Partition by `tenant_id`/`lb_id` if scale demands.
- **Distribution:** control plane compiles config into versioned snapshots pushed over streaming gRPC (**xDS** model: LDS/RDS/CDS/EDS) to every data-plane node; nodes keep last-known-good config on disk to survive control-plane outages ("data plane must outlive control plane").
- **Runtime state per node (not persisted):** connection table (5-tuple → backend), per-backend active counts/EWMA latency, health state, circuit-breaker counters, session-affinity map. Shared state across nodes (e.g. sticky tables) is avoided; use **hash-based** affinity instead.
- **Certificates/keys:** stored in KMS/HSM, delivered via SDS (secret discovery service), memory-only on nodes.

## 6. High-level architecture

```mermaid
flowchart TB
    C["Clients"] --> DNS["DNS / GeoDNS / Anycast VIP"]
    DNS --> R["Edge routers (ECMP, BGP)"]
    R --> L4A["L4 LB node A (Maglev/IPVS/eBPF)"]
    R --> L4B["L4 LB node B"]
    R --> L4C["L4 LB node C"]
    L4A --> L7A["L7 proxy A (Envoy/NGINX/HAProxy): TLS, HTTP routing"]
    L4B --> L7B["L7 proxy B"]
    L4C --> L7C["L7 proxy C"]
    L7A --> S1["Backend pool 1"]
    L7B --> S1
    L7C --> S2["Backend pool 2"]
    L4A -. DSR / pass-through .-> S3["Raw TCP backends (DB proxies, games)"]
    subgraph CP["Control plane"]
        API["LB API"] --> CFG[("Config store (etcd/SQL)")]
        CFG --> XDS["xDS config server"]
        HC["Health-check service (distributed prober)"]
        CTL["Autoscaler + deployment controller"]
        MET[("Metrics/Logs")]
    end
    XDS -->|"config snapshots"| L4A
    XDS --> L7A
    HC -->|"health state"| XDS
    HC -.probes.-> S1
    HC -.probes.-> S2
    L7A -.metrics.-> MET
    L4A -.metrics.-> MET
    CTL --> L7A
```

### 6.1 Packet / request flow (L4 → L7 → backend)
1. Client resolves `api.example.com` → VIP (anycast IP advertised via BGP from multiple LB sites/nodes).
2. Edge routers ECMP-hash 5-tuple across L4 nodes (same flow → same node while topology stable).
3. L4 node picks a backend (here an L7 proxy) via **consistent hashing (Maglev table)** on the 5-tuple; encapsulates (GRE/IP-in-IP) or rewrites MAC (DSR) and forwards. No TLS or HTTP parsing.
4. L7 proxy terminates TCP/TLS, parses HTTP, evaluates routing rules, selects a backend by algorithm among healthy members, reuses a pooled upstream connection (HTTP keep-alive/HTTP/2 multiplexing), forwards the request, optionally retries idempotent requests on failure, streams the response, adds `X-Forwarded-For`.
5. Metrics/logs emitted; passive health stats updated.

### 6.2 Control flow
Admin API → config store → xDS server → streaming updates → nodes apply atomically (new config swapped via pointer flip; in-flight connections continue on old config until drained).

## 7. Deep dives

### 7.1 L4 vs L7 — what each does, and how to combine

| | **L4 (transport)** | **L7 (application)** |
|---|---|---|
| Sees | IP, port, TCP/UDP flags | HTTP method/host/path/headers/cookies, gRPC methods |
| Decision unit | Connection (flow) | Request (can differ per request on one connection) |
| TLS | Pass-through (or terminate at L4 in some products) | Terminates, inspects, re-encrypts |
| Cost/perf | Very cheap: per-packet lookup; 10+ Mpps/node | Expensive: parse, buffer, TLS, regex |
| Features | NAT/DSR, conn-limits, SYN-cookies | Routing, rewrite, auth, rate limit, compression, WAF, retries, canary splits, mirroring |
| Failure behaviour | Connection stuck to dead backend until RST/timeout | Can retry on another backend transparently |
| Protocols | Any TCP/UDP (DB, MQTT, gaming, QUIC) | HTTP/1.1, 2, gRPC, WebSocket (QUIC/HTTP3 partial) |
| Examples | AWS NLB, Maglev, Katran, IPVS | AWS ALB, NGINX, Envoy, HAProxy, Traefik |

**Common production pattern: two tiers.** L4 (stateless, hash-based, scales to line rate, absorbs SYN floods) in front of an L7 fleet (feature-rich, autoscaled). L4 gives one stable VIP + cheap ECMP scale-out; L7 gives the smarts. See [LB vs reverse proxy](../04-load-balancing-and-app-layer/01-load-balancers.md).

**Forwarding modes at L4:** (a) **NAT** (LB rewrites dst IP, return traffic must pass back through LB); (b) **DSR** (rewrite MAC / use tunnel; backend replies directly to client with VIP bound on loopback — saves egress bandwidth, but no response inspection); (c) **Proxy mode** (two TCP connections).

### 7.2 Consistent hashing, algorithms, and affinity

Algorithms (full treatment in [LB algorithms](../04-load-balancing-and-app-layer/02-load-balancing-algorithms.md)):
- **Round-robin / weighted RR** — simple; blind to request cost.
- **Least connections / least-request (EWMA latency)** — adapts to heterogenous backends; needs accurate counts (per-node view is approximate when many LB nodes).
- **Power of two choices (P2C):** pick 2 random backends, send to the less loaded; achieves exponentially better max load than random (O(log log n) vs O(log n / log log n)) and needs only local, stale-tolerant info — **the default in Envoy/NGINX-style fleets**.
- **Hash-based (IP hash, header/cookie hash)** — affinity w/o state.

**Why consistent hashing at L4?** With N L4 nodes behind ECMP, flows can be re-hashed to a *different* L4 node when a node is added/removed (routers ECMP is not consistent). If the second node then picks a *different backend* for an in-flight connection → RST. Solution (Maglev): every L4 node uses the **same deterministic backend-selection function** (Maglev consistent hash lookup table of size M ≈ 65 537) over the 5-tuple, so any node maps a flow to the same backend; plus a small per-node connection-tracking table so existing flows survive *backend-set* changes.

**Maglev hashing in brief:** each backend has a preference permutation of table slots (offset, skip from two hashes); backends take turns claiming their next free preferred slot until the table is filled → near-equal load share (±1 %) and minimal disruption (~1/N flows move when a backend leaves — slightly more than ring hash but with better balance and O(1) lookup).

**Ring consistent hash** (virtual nodes, 100–200 per backend) is used at L7 for cache-affine routing (same URL/user → same backend). Add **bounded loads** ("consistent hashing with bounded loads": cap a node at (1+ε)× average and spill to the next) to avoid hot-key overload.

**Sticky sessions:** (1) source-IP hash (breaks behind NAT/CGNAT and mobile); (2) cookie inserted by LB (`SERVERID=b3`) — L7 only; (3) consistent hash of a session/user header — stateless, survives LB node restarts. Prefer stateless services + shared session store over stickiness ([horizontal scaling](../04-load-balancing-and-app-layer/03-horizontal-scaling.md)); stickiness hurts balancing and complicates draining.

**Slow start / warm-up:** a newly added backend (cold JIT, empty cache) gets a ramped weight over 30–60 s, otherwise "least-connections" sends it a flood (it has 0 connections) and it falls over.

### 7.3 Health checks: active, passive, and avoiding cascading failure

- **Active:** LB probes `GET /healthz` every 5 s, timeout 2 s; mark unhealthy after 3 consecutive failures, healthy after 2 successes (hysteresis prevents flapping). Check types: TCP connect, HTTP status/body match, gRPC health protocol, script. **Deep vs shallow health**: `/healthz` should verify the instance can serve (not that every dependency is up — a DB blip must not eject the whole fleet).
- **Passive (outlier detection):** observe real traffic; eject a backend after N consecutive 5xx/timeouts for an exponentially growing penalty (Envoy `outlier_detection`); catches failures between probes in < 1 s.
- **Panic mode / fail-open:** if too many backends (e.g. > 50 %) are marked unhealthy, **stop ejecting** and route to all — otherwise a flapping health check turns a partial outage into a total one. (Envoy's "panic threshold".)
- **Distributed health checking:** probing from every LB node multiplies load; instead, a health-check service probes and distributes state through the control plane, with each LB node also keeping passive stats. For multi-AZ, probe from within the same AZ to avoid network-partition false positives.
- **Retry budgets and circuit breaking:** retry only idempotent requests, limit retries to e.g. 10 % of base traffic (retry budget), cap outstanding requests per backend → prevents **retry storms** ([retry storm anti-pattern](../08-performance-antipatterns/02-compute-and-resource-antipatterns.md), [resiliency patterns](../11-reliability-resiliency-security/02-resiliency-patterns.md)).
- **Zone-aware routing:** prefer same-AZ backends (lower latency/cost), spill over when the local share is unhealthy.

### 7.4 Connection draining, deploys, and graceful config change

- **Draining (deregistration delay):** when a backend is removed (deploy, scale-in, failed health), the LB stops sending **new** connections/requests immediately but lets **in-flight** requests/connections finish up to `drain_timeout` (e.g. 120 s; long for WebSocket/streams), then closes. For HTTP/1.1 send `Connection: close`; for HTTP/2 send GOAWAY; for L4, stop adding new flows to the backend in the hash table while the connection-tracking table keeps existing flows pinned.
- **Rolling deploy of backends:** drain → deploy → health check passes → slow-start → next. Orchestrators (Kubernetes `preStop` hook + `terminationGracePeriodSeconds`) must coordinate so the pod stops receiving traffic *before* SIGTERM (race with endpoint propagation — add a `sleep` in preStop).
- **LB-node deploys:** "hot restart" (Envoy) passes listening sockets to the new process via Unix domain socket; old process drains. Or drain L7 nodes at the L4 tier (withdraw weight) first.
- **Config updates:** atomically swap immutable config snapshots; validate (dry-run) before push; staged rollout to 1 → 5 % → 100 % of nodes with automatic rollback on error-rate increase.

### 7.5 High availability of the LB itself: VRRP, ECMP, anycast

Problem: the LB is a **single point of failure** unless duplicated, and its failover must also be fast.

| Technique | How | Failover | Use |
|---|---|---|---|
| **Active-passive VRRP/keepalived** | Two nodes share a floating VIP; master sends VRRP advertisements (every 1 s); backup takes the VIP on timeout (≈ 3 s) and sends gratuitous ARP | 1–5 s; state sync (conntrackd) optional | Single-site small deployments; wastes the standby |
| **Active-active with ECMP** | Router advertises equal-cost paths to N LB nodes (each announces the VIP via **BGP** to the ToR/router); flows hashed across nodes | BGP hold timers (BFD → sub-second) withdraw dead node; flows on dead node reset unless consistent hashing makes the next node choose the same backend | Hyperscale L4 (Maglev, Katran) |
| **Anycast** | Same VIP advertised from multiple *sites*; internet routing sends clients to the nearest | Withdraw route at failed site → BGP converge (seconds–minutes) | Global edge, DDoS absorption (Cloudflare, Google) |
| **DNS-based (round robin / GeoDNS / health-aware)** | DNS returns multiple LB IPs | Bound by TTL (30–60 s; clients cache longer) | Coarse region failover; combine with the above |
| **Cloud LB** | Provider runs a distributed fleet; DNS name resolves to multiple IPs that change with scaling | Managed | AWS ELB, GCP Maglev/GFE |

**ECMP problem on node set change:** router hash re-maps flows (e.g. with N→N−1 many flows move). Solution: **resilient/consistent hashing in the router** (supported in modern switches) + the Maglev-consistent backend choice + connection-state sync or redirect-to-owner. Also protect with **SYN cookies**, rate limiting, and DDoS scrubbing upstream.

**Split-brain in VRRP:** both nodes claim VIP when the heartbeat link fails → duplicate IP/ARP chaos. Mitigate with multiple heartbeat paths, fencing/STONITH, or avoid VRRP in favour of routed ECMP.

**Control-plane HA:** 3–5 node etcd/Raft ensemble across AZs; data planes cache config and keep serving if the control plane is down.

### 7.6 TLS termination (performance and security)
Terminate at L7: keep **session tickets/resumption** (TLS 1.3 0-RTT carefully for replay-safe requests), OCSP stapling, ALPN for HTTP/2, ECDSA certificates (cheaper than RSA-2048 handshakes by ~5–10×), hardware offload or dedicated TLS-terminator tier for very large fleets. Private keys never on disk — fetched from KMS/HSM via SDS; rotated automatically. Re-encrypt to backends (mTLS) in zero-trust networks, at the cost of CPU. Details: [HTTP/TCP/UDP/TLS](../03-networking-dns-cdn/03-http-tcp-udp.md).

## 8. Scaling, bottlenecks & failure modes

| Failure / bottleneck | Impact | Mitigation |
|---|---|---|
| LB node crash | Its flows drop | ECMP + BFD (sub-second withdraw), consistent hashing, client retries (idempotent) |
| Whole AZ lost | 33 % capacity loss | Over-provision N+1 AZ; cross-AZ ECMP; autoscale; shed non-critical traffic |
| **SYN flood / DDoS** | Connection-table exhaustion | SYN cookies, stateless L4 tier, rate limits, scrubbing/anycast absorption |
| **Thundering herd after failover** | New node flooded; TLS handshakes spike | Connection ramp, session resumption, jittered client reconnect, pre-warmed standby |
| **Hot backend** | Skewed load | P2C/least-request, bounded-load hashing, weights, outlier ejection |
| **Health-check flapping** | Oscillating membership | Hysteresis thresholds, panic mode, jittered intervals |
| **Config push bug** | Global outage (classic) | Staged rollout, validation, last-known-good, auto-rollback, config diffs reviewed |
| Control plane down | No new changes | Data plane runs on cached config; static stability |
| **Connection exhaustion** (ephemeral ports 64 k per src-dst IP pair) | `EADDRNOTAVAIL` at L7→backend | Upstream connection pooling, HTTP/2, multiple source IPs, `SO_REUSEPORT` |
| Slowloris / slow clients | Worker/conn pinned | Timeouts (header, body, idle), connection limits per IP, event-driven proxy |
| Large request buffering | Memory spikes | Stream bodies, cap sizes |
| Kernel bottleneck | Interrupt storms at > 1 Mpps | XDP/eBPF/DPDK, RSS multi-queue, CPU pinning, NIC offloads |
| Stale DNS | Clients hit removed IPs | Low TTL, keep old IPs alive until traffic drains |

**At 10×:** go multi-site anycast, shard L7 fleets per tenant/cell (blast-radius isolation), push TLS to hardware/offload, and drop to DSR for response-heavy flows.

## 9. Trade-offs & alternatives

| Decision | Option A | Option B | Notes |
|---|---|---|---|
| Layer | L4 only | L4 + L7 tiers | Two tiers give both scale and features; one L7 tier is simpler for small shops |
| Placement | Hardware appliance (F5) | Software on commodity (Maglev/Envoy) | Software scales horizontally and is programmable |
| Per-service sidecar | Central LB | Client-side LB / service mesh (gRPC xDS, Envoy sidecar) | Client-side removes a hop and a SPOF but needs library/mesh and discovery ([service discovery & mesh](../04-load-balancing-and-app-layer/04-microservices-and-service-discovery.md)) |
| State | Sticky tables | Stateless consistent hashing | Stateless is more robust |
| Failover | VRRP active-passive | ECMP/BGP active-active | Active-active uses all capacity, more network sophistication |
| Health checks | Each node probes | Centralised prober | Centralised avoids N× probe load |
| Algorithm | Least-conn (global counts) | P2C (local, random) | P2C scales without coordination |
| Retry | Aggressive | Budgeted | Prevent retry storms |
| TLS | Terminate at LB | Pass-through | Termination enables L7 features, pass-through preserves end-to-end |

## 10. Follow-up questions (with answers)

1. **L4 vs L7 — when each?** L4 when you only need fast connection-level distribution for any TCP/UDP protocol, or as the scalable front tier; L7 when you need content-based routing, TLS termination, retries, header manipulation, canaries, WAF. Often both in series.
2. **How would you avoid the LB being a single point of failure?** Multiple LB nodes advertising the VIP via BGP/ECMP (or anycast across sites), BFD for fast detection, VRRP for small setups, DNS failover for region-level, and stateless/consistent-hash selection so any node can handle any flow.
3. **Why consistent hashing in a load balancer?** So that when LB nodes or backends change, only a small fraction of flows move; for L4 it keeps a flow on the same backend even if the router sends it to another LB node; for caches it preserves cache affinity.
4. **Explain power-of-two-choices and why it works.** Sample two backends uniformly, pick the one with fewer outstanding requests. The max load drops from Θ(log n / log log n) (random) to Θ(log log n) — near-optimal with O(1) information and no global state or herd behaviour (pure least-conn with stale info herds onto the "emptiest" node).
5. **How does connection draining work?** Stop new assignments to the node; keep existing connections until completion or timeout; signal clients (`Connection: close`, HTTP/2 GOAWAY); then terminate. In Kubernetes, coordinate with `preStop` and readiness probes.
6. **A backend is slow but passes health checks — how do you handle it?** Passive outlier detection on latency/5xx, least-request/EWMA balancing to route around, request timeouts + hedging, and deeper health endpoints that include saturation metrics.
7. **How do you support WebSockets or long-lived gRPC streams?** Long idle timeouts, connection upgrade support, draining with long grace + client reconnect with jitter, L7 balancing at *connection* level (requests inside stay on one backend), and `least_conn` rather than RR.
8. **How do you do canary/weighted routing?** L7 rule with weighted pools (95/5), sticky by user hash to avoid flipping variants per request, metrics-driven automated ramp/rollback.
9. **What happens to in-flight requests if an L7 node dies?** TCP resets; clients/upstream retry idempotent requests; for non-idempotent ones use idempotency keys at the application. Mitigate by fast L4 withdrawal and keeping nodes graceful on planned restarts.
10. **How do you scale the LB to 10× traffic?** L4 tier: add nodes (ECMP) + DSR; L7: autoscale on CPU/RPS/handshake rate, shard by tenant (cells), TLS session resumption and offload, anycast across sites for geography.
11. **How would you implement rate limiting / DDoS protection?** L4: SYN cookies, per-source connection caps, upstream scrubbing; L7: token bucket per client key shared via local + async global counters ([rate limiter](./03-rate-limiter.md)), WAF rules, bot detection.
12. **How do you roll out an LB config change safely?** Validate, dry-run, push to canary nodes, watch error/latency SLOs, progressive rollout, keep last-known-good, one-click rollback. Config bugs are among the top causes of large outages.
13. **Global LB — how does a request pick a region?** GeoDNS / latency-based DNS or anycast + health-aware steering; capacity-aware (spill when region saturated); consistent hashing of user → home region for data affinity.

## 11. Level calibration

| Level | Expectations |
|---|---|
| **Mid** | Explains what an LB does, round-robin/least-conn, health checks, L4 vs L7 differences, active-passive pair; sketches reverse-proxy architecture; basic capacity math. |
| **Senior** | Two-tier L4/L7 design; consistent hashing/Maglev rationale; P2C; health-check design incl. panic mode and hysteresis; draining; VRRP vs ECMP/anycast; config distribution; TLS CPU numbers; DSR; failure/DDoS modes. |
| **Staff** | Full control-plane/data-plane separation & static stability; safe config rollout and blast-radius cells; kernel-bypass (XDP/DPDK) performance engineering; retry budgets and cascading-failure analysis; multi-tenant isolation and noisy-neighbour control; cost modelling; integration with service mesh and global traffic management. |

## 12. Pitfalls / red flags

- 🔴 "Just put NGINX in front" with no HA plan for the LB itself.
- 🔴 Using DNS round-robin alone as the load balancer (TTL caching, no health awareness).
- 🔴 Sticky sessions as the default instead of stateless services.
- 🔴 No connection draining → dropped requests on every deploy.
- 🔴 Health check that tests every dependency → mass ejection during a downstream blip; no panic threshold.
- 🔴 Least-connections with stale/global counts → herding onto fresh nodes; no slow-start.
- 🔴 Unlimited retries (retry storm) or retrying non-idempotent calls.
- 🔴 Pushing config to 100 % of nodes at once.
- ⚠️ Forgetting that responses dominate bandwidth (hence DSR) or that TLS handshakes dominate CPU.

## 13. Roadmap concepts used (cross-links) & sources

**In this repo**
- [Load balancers](../04-load-balancing-and-app-layer/01-load-balancers.md) · [LB algorithms (RR, least-conn, consistent hashing, P2C)](../04-load-balancing-and-app-layer/02-load-balancing-algorithms.md) · [Horizontal scaling & sessions](../04-load-balancing-and-app-layer/03-horizontal-scaling.md) · [Service discovery & mesh](../04-load-balancing-and-app-layer/04-microservices-and-service-discovery.md) · [API gateway](../04-load-balancing-and-app-layer/05-api-gateway.md)
- [DNS, GeoDNS](../03-networking-dns-cdn/01-domain-name-system.md) · [HTTP/TCP/UDP/TLS](../03-networking-dns-cdn/03-http-tcp-udp.md) · [Availability patterns](../02-cap-consistency-availability/04-availability-patterns.md) · [Availability in numbers](../02-cap-consistency-availability/05-availability-in-numbers.md)
- [Resiliency patterns](../11-reliability-resiliency-security/02-resiliency-patterns.md) · [High-availability patterns](../11-reliability-resiliency-security/01-high-availability-patterns.md) · [Consensus (Raft/etcd)](../12-distributed-systems-advanced/01-consensus-paxos-raft.md) · [Sharding & consistent hashing](../05-databases/04-sharding-and-partitioning.md)
- Related cases: [CDN](./32-content-delivery-network.md) · [Rate limiter](./03-rate-limiter.md) · [Distributed cache](./05-distributed-cache.md) · [Code deployment CI/CD](./37-code-deployment-cicd.md) · [Video conferencing](./35-video-conferencing-zoom.md)
- LLD: [Rate limiter](../../LLD/06-lld-problems/18-rate-limiter.md) · [Hash map](../../LLD/06-lld-problems/12-hash-map.md)

**External sources**
- Eisenbud et al. — [Maglev: A Fast and Reliable Software Network Load Balancer (NSDI 2016)](https://research.google/pubs/maglev-a-fast-and-reliable-software-network-load-balancer/)
- Meta — [Katran: A high performance layer 4 load balancer](https://engineering.fb.com/2018/05/22/open-source/open-sourcing-katran-a-scalable-network-load-balancer/) · [Katran on GitHub](https://github.com/facebookincubator/katran)
- Mitzenmacher — [The Power of Two Choices in Randomized Load Balancing](https://www.eecs.harvard.edu/~michaelm/postscripts/tpds2001.pdf)
- Mirrokni, Thorup, Zadimoghaddam — [Consistent Hashing with Bounded Loads](https://arxiv.org/abs/1608.01350)
- Envoy docs — [Load balancing](https://www.envoyproxy.io/docs/envoy/latest/intro/arch_overview/upstream/load_balancing/overview) · [Outlier detection](https://www.envoyproxy.io/docs/envoy/latest/intro/arch_overview/upstream/outlier) · [xDS](https://www.envoyproxy.io/docs/envoy/latest/api-docs/xds_protocol)
- HAProxy — [Documentation](https://docs.haproxy.org/) · NGINX — [HTTP load balancing](https://docs.nginx.com/nginx/admin-guide/load-balancer/http-load-balancer/)
- AWS — [Elastic Load Balancing: how it works](https://docs.aws.amazon.com/elasticloadbalancing/latest/userguide/how-elastic-load-balancing-works.html)
- RFC 5798 — [VRRP v3](https://www.rfc-editor.org/rfc/rfc5798)
- [system-design-primer](https://github.com/donnemartin/system-design-primer) · [ByteByteGo system-design-101](https://github.com/ByteByteGoHq/system-design-101)
