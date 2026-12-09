# Design a Distributed Rate Limiter

> **Difficulty:** Medium · **Frequently reported at:** Stripe, Cloudflare, Google, Amazon, Uber, Meta, Databricks (a perennial favourite; also shows up as a sub-question in nearly every API-platform design) · **Time budget:** 45 min
> **Roadmap topics exercised:** [API gateway](../04-load-balancing-and-app-layer/05-api-gateway.md) · [Redis & distributed caching](../06-caching/04-redis-and-distributed-caching.md) · [Back pressure](../07-asynchronism/03-back-pressure.md) · [Retry storms](../08-performance-antipatterns/02-compute-and-resource-antipatterns.md) · [Consistency patterns](../02-cap-consistency-availability/03-consistency-patterns.md) · [Sharding](../05-databases/04-sharding-and-partitioning.md)
> **LLD companion:** the in-process algorithms, class design and thread-safety are covered in [LLD: Rate Limiter](../../LLD/06-lld-problems/18-rate-limiter.md). This file is the **distributed / HLD** view.

## 1. Problem statement & clarifying questions

> "Design a rate limiter that caps how many requests a client can make in a time window, and rejects (or delays) the rest."

A rate limiter protects services from **abuse** (scrapers, brute-force), **accidents** (a client bug in a retry loop), and **overload** (noisy neighbours), and also enforces **business quotas** (free tier = 100 req/min). The interview tests algorithm trade-offs *and* the distributed-systems reality: counters shared by hundreds of servers with microsecond budgets.

| Group | Question | Assumption |
|---|---|---|
| Placement | Client-side, server-side middleware, API gateway, or a standalone service? | **Standalone service/library used by the API gateway and by internal services** |
| Identity | Limit by what: user id, API key, IP, endpoint, tenant? | Configurable **rules** over `(dimension, resource)` e.g. `api_key + POST /v1/charges` |
| Behaviour | Hard reject or shape/queue? | Reject with `429` + `Retry-After`; optional shadow/"log-only" mode |
| Scale | Requests/s through limiter? Number of distinct keys? | **500 K checks/s peak**, **100 M distinct keys/day**, ~10 M active in a window |
| Latency | Overhead budget? | **< 2 ms p99** added; must not be the bottleneck |
| Accuracy | Exact or approximate? | Approximate OK (≤ ~1–5 % error) in exchange for speed; exact for billing quotas |
| Failure | If the limiter is down: fail open or closed? | **Fail open** by default (availability > strictness), fail closed for security-critical rules (login, OTP) |
| Topology | Single region or global limits? | Per-region limits plus eventually-consistent global quota |

## 2. Requirements

**Functional**
1. Evaluate `allow(client, resource)` against configurable rules (limit, window, burst).
2. Multiple rules per request (e.g. 10/s **and** 1000/hour **and** 50 000/day).
3. Return rate-limit metadata: `X-RateLimit-Limit`, `-Remaining`, `-Reset`, and `Retry-After` on 429.
4. Dynamic rule updates without redeploy.
5. Observability: allowed/blocked counts per rule/client.

**Non-functional**
- **Low latency**: ≤ 1–2 ms; ideally a single Redis round trip.
- **High availability**: limiter failure must not take down the API.
- **Accuracy**: no big over-admission under concurrency (atomic check-and-update).
- **Scalability**: linear horizontal scale; no global lock.
- **Fairness**: one hot client can't starve the limiter itself.

**Out of scope:** adaptive/global load shedding based on server health (mention), WAF/DDoS L3/L4 scrubbing (that's done upstream by the edge/CDN).

## 3. Capacity estimation

- **Traffic**: 500 K checks/s at peak (avg ~ 150 K/s). Each check = 1 Redis round trip with a Lua script.
- **Redis throughput**: one core-bound Redis instance does ~100 K simple ops/s; a Lua script with 2–3 commands ~ 50–80 K/s. ⇒ 500 K / 60 K ≈ 8.3 → **~12 shards** for headroom (50 % CPU), each with a replica.
- **Memory per key** (token bucket = 2 fields `tokens`, `ts` + key overhead): ~ 100–150 B. 10 M active keys × 150 B ≈ **1.5 GB**. Tiny. (Add 3 rules per key → ~5 GB.)
- **Sliding window log** (one timestamp per request, 8–16 B in a sorted set + overhead ≈ 50–60 B each): for a 100 req/min limit × 10 M users worst case = 1 B entries × 50 B = **50 GB** — what makes the *log* variant expensive (see §7).
- **Sliding window counter**: 2 counters per key ≈ 100 B → 1 GB per rule.
- **Network**: request ~ 100 B + response ~ 50 B × 500 K = **~75 MB/s** — fine.
- **Latency budget**: LB→gateway 0.2 ms, gateway→Redis same-AZ RTT ≈ 0.3–0.6 ms + script 0.05 ms → ~1 ms. Cross-AZ doubles it; keep limiter Redis in-AZ or use local pre-checks (§7.4).
- **Config**: rules ≤ 10 K entries (KBs) → cached in every gateway node.

## 4. API design

The limiter is typically a **library/sidecar call** (gRPC) from the gateway, not a public API; but both views matter.

```protobuf
service RateLimit {
  rpc ShouldAllow(RateLimitRequest) returns (RateLimitResponse);   // hot path, p99 < 2ms
}
message RateLimitRequest  { string domain = 1;                    // e.g. "public_api"
                            repeated Descriptor descriptors = 2;  // [{k:"api_key",v:"ak_123"},{k:"route",v:"POST /charges"}]
                            uint32 hits_addend = 3; }             // cost (default 1; heavy endpoints cost more)
message RateLimitResponse { enum Code {OK=0; OVER_LIMIT=1;} Code code = 1;
                            repeated Status statuses = 2;         // per-rule limit/remaining/reset
                            uint32 retry_after_ms = 3; }
```
(This mirrors the shape of Envoy's global rate-limit service — see sources.)

**HTTP behaviour to clients**
```http
HTTP/1.1 429 Too Many Requests
Retry-After: 12
RateLimit-Limit: 100
RateLimit-Remaining: 0
RateLimit-Reset: 12            # IETF draft "RateLimit header fields"; many APIs use X-RateLimit-*
Content-Type: application/json
{ "error": "rate_limited", "message": "100 requests per minute exceeded", "retry_after": 12 }
```

**Admin API** (control plane): `PUT /v1/rules/{id}` `{ domain, key_template, algorithm, limit, window, burst, action: block|log|throttle }`; `GET /v1/rules`; `POST /v1/overrides` (per-customer higher limit); rules stored in etcd/DB and pushed to gateways (watch/long-poll), not looked up per request.

## 5. Data model

**Rules (control plane, small, strongly consistent)** — relational or etcd:
```text
rule(id, domain, match{dimension,resource}, algorithm, limit, window_sec, burst, action, priority, tenant_override_json)
```

**Counters (data plane, huge, ephemeral)** — in Redis (or Memcached/in-process). Key design:
```text
rl:{domain}:{rule_id}:{client_id}:{window_bucket}      # fixed / sliding-counter
rl:{domain}:{rule_id}:{client_id}                       # token bucket hash {tokens, ts}
rl:log:{domain}:{rule_id}:{client_id}                   # sorted set (score=ts, member=req_id)
```
- **Partition key** = `{domain}:{client_id}` hashed by Redis Cluster slot (use hash tags `{client_id}` so all rules for one client live on one slot → a multi-rule check is a single Lua call).
- **TTL** = window length (+ small slack) so keys disappear by themselves → memory is bounded by *active* clients.
- Why in-memory KV, not SQL? ~ 500 K atomic read-modify-write/s with sub-ms latency is exactly what an in-memory store with server-side scripting offers. A SQL row-lock design would be 1–2 orders of magnitude slower. See [Redis](../06-caching/04-redis-and-distributed-caching.md).

## 6. High-level architecture

```mermaid
flowchart LR
    C["Clients"] --> LB["L7 LB / Edge"]
    LB --> GW["API Gateway nodes (rate-limit filter)"]
    GW -->|"local pre-check (hot-key local counters)"| LC["In-process limiter cache"]
    GW -->|"ShouldAllow (gRPC / Redis Lua)"| RLS["Rate Limit Service (optional thin tier)"]
    RLS --> R1[("Redis shard 1 + replica")]
    RLS --> R2[("Redis shard 2 + replica")]
    RLS --> RN[("Redis shard N + replica")]
    GW -->|"allowed"| SVC["Backend services"]
    CFG[("Rules store: etcd / DB")] -->|"watch / push"| GW
    CFG -->|"watch / push"| RLS
    GW -->|"metrics: allowed / blocked"| MON["Metrics + Alerts"]
    GW -->|"429 + Retry-After"| C
```

**Request flow**
1. Gateway extracts identity (API key from header, user id from JWT, else client IP — be aware of NAT / `X-Forwarded-For` spoofing: trust only the last hop you control).
2. Matches applicable rules from its **local rule cache** (no network).
3. For each rule builds the Redis key, runs the algorithm's **Lua script** atomically (one round trip using `EVALSHA`; pipeline multiple rules or one script for all).
4. If any rule rejects → 429 with headers; else add headers with the most-restrictive remaining and forward.
5. Emits metrics; on Redis timeout (> 5–10 ms) → **fail open** (allow + count `limiter_error`), with circuit breaker to skip Redis for a short time.

**Where to place it?**

| Placement | Pros | Cons |
|---|---|---|
| Client-side | Cheapest | Untrusted; only courtesy limiting |
| In each app (library) | Fine-grained, business-aware (per-endpoint cost) | Duplicated logic across languages |
| **API gateway / sidecar (chosen)** | Central, protects every service, language-agnostic | Gateway is on the critical path; must be HA |
| Dedicated service | Reusable, can implement complex policy | Extra network hop (~1 ms) |
| Edge/CDN (Cloudflare/WAF) | Stops traffic before it reaches your network | Coarse (IP/path); identity unknown |

Use **layers**: edge (IP/L7 floods) → gateway (per key/tenant) → service-level (per-resource/cost, e.g. DB-heavy endpoints, via [bulkheads](../11-reliability-resiliency-security/02-resiliency-patterns.md)).

## 7. Deep dives

### 7.1 The five algorithms (the question every interviewer asks)

Let limit = **L requests / window W**.

| Algorithm | State per key | Burst behaviour | Accuracy | Memory | Notes |
|---|---|---|---|---|---|
| **Fixed window counter** | 1 counter (+ window id) | Up to **2L** across a window boundary (L at 0:59 + L at 1:00) | Poor at edges | O(1) | Simplest; `INCR` + `EXPIRE` |
| **Sliding window log** | Sorted set of timestamps | None; exact | **Exact** | O(L) per key | Heavy: each request stored |
| **Sliding window counter** (hybrid) | 2 counters (current & previous window) | Smooth; approximation | ~99.9 % close (Cloudflare reported 0.003 % wrong decisions on 400 M requests) | O(1) | `est = prev × (1 − elapsed/W) + curr` |
| **Token bucket** | `tokens`, `last_refill_ts` | Allows bursts up to bucket size B, steady rate R | Exact for the model | O(1) | Used by Stripe & AWS API Gateway; refill lazily on request |
| **Leaky bucket** | queue (or `level`, `last_ts`) | Smooths output to constant rate R; queue bounded | Exact (as meter) | O(1) (meter) / O(queue) | Good for protecting a fixed-rate downstream; adds latency if queued |

**Fixed window boundary problem**: with L=100/min, a client sends 100 at 12:00:59 and 100 at 12:01:00 → 200 in 2 seconds, passing a "100/min" rule. Hence sliding variants.

**Sliding window counter maths**: limit 100/min, current minute has 30 requests so far, previous minute had 84, we're 25 % (15 s) into the current minute:
`est = 84 × (1 − 0.25) + 30 = 63 + 30 = 93 < 100` → allow. Assumes uniform distribution in the previous window — an approximation that's fine in practice.

**Token bucket**: bucket capacity B (burst), refill rate R tokens/s. On request at time *t*:
`tokens = min(B, tokens + (t − last) × R)`; if `tokens ≥ cost` → `tokens −= cost`, allow; else reject and `retry_after = (cost − tokens)/R`. Lazy refill means no background timers per key. Two tunables (B, R) express "sustained rate + burst allowance" naturally; supports *weighted* costs.

**Leaky bucket** as a meter ≈ token bucket mirrored; as a queue it *shapes* traffic (NGINX `limit_req` is leaky bucket; `burst` = queue size, `nodelay` flips it to token-bucket-like behaviour).

**Which to choose?** Default to **token bucket** (burst-friendly, O(1), easy to explain/tune) for API limits and **sliding window counter** when users expect "N per rolling minute" semantics; use **sliding window log** only when exactness matters and L is small (e.g. 5 login attempts / 15 min).

### 7.2 Atomicity & the Redis Lua implementation

Naïve `GET` then `SET` from many gateways is a classic **race**: two nodes read `tokens=1`, both allow. Options: (1) optimistic `WATCH/MULTI` (retries under contention, extra RTTs), (2) **Lua script** — Redis runs it atomically on a single thread; one RTT; the standard answer.

```lua
-- Token bucket. KEYS[1]=bucket key
-- ARGV: capacity, refill_per_sec, now_ms, cost
local cap   = tonumber(ARGV[1])
local rate  = tonumber(ARGV[2])
local now   = tonumber(ARGV[3])      -- pass client time OR use redis.call('TIME') to avoid clock skew across gateways
local cost  = tonumber(ARGV[4])

local data  = redis.call('HMGET', KEYS[1], 'tokens', 'ts')
local tokens = tonumber(data[1]) or cap
local ts     = tonumber(data[2]) or now

local delta  = math.max(0, now - ts) / 1000.0
tokens = math.min(cap, tokens + delta * rate)

local allowed = 0
local retry_ms = 0
if tokens >= cost then
  tokens = tokens - cost
  allowed = 1
else
  retry_ms = math.ceil((cost - tokens) / rate * 1000)
end

redis.call('HSET', KEYS[1], 'tokens', tokens, 'ts', now)
redis.call('PEXPIRE', KEYS[1], math.ceil(cap / rate * 1000) * 2)   -- GC idle keys
return {allowed, math.floor(tokens), retry_ms}
```

```lua
-- Sliding window log (exact). KEYS[1]=zset ; ARGV: now_ms, window_ms, limit, unique_member
redis.call('ZREMRANGEBYSCORE', KEYS[1], 0, ARGV[1] - ARGV[2])
local count = redis.call('ZCARD', KEYS[1])
if count < tonumber(ARGV[3]) then
  redis.call('ZADD', KEYS[1], ARGV[1], ARGV[4])
  redis.call('PEXPIRE', KEYS[1], ARGV[2])
  return {1, tonumber(ARGV[3]) - count - 1}
end
return {0, 0}
```

```lua
-- Sliding window counter. KEYS[1]=curr key, KEYS[2]=prev key ; ARGV: limit, elapsed_fraction(0..1), window_sec
local curr = tonumber(redis.call('GET', KEYS[1]) or '0')
local prev = tonumber(redis.call('GET', KEYS[2]) or '0')
local est  = prev * (1 - tonumber(ARGV[2])) + curr
if est + 1 > tonumber(ARGV[1]) then return {0, 0} end
redis.call('INCR', KEYS[1]); redis.call('EXPIRE', KEYS[1], tonumber(ARGV[3]) * 2)
return {1, math.floor(tonumber(ARGV[1]) - est - 1)}
```

Gotchas: in Redis Cluster all keys in one script must hash to the **same slot** (use `{client_id}` hash tags); use `EVALSHA` after `SCRIPT LOAD`; `redis.call('TIME')` inside scripts is allowed (Redis ≥ 5 with effects replication; older versions require `redis.replicate_commands()`); keep scripts O(1)/O(log N) so they never block the single thread. Pure fixed window is simply `INCR key; if result==1 then EXPIRE key W`. See also the [LLD version](../../LLD/06-lld-problems/18-rate-limiter.md).

### 7.3 Distributed deployment: consistency vs latency

| Strategy | How | Pros | Cons |
|---|---|---|---|
| **Centralised Redis (sharded by client)** | Every check hits the shard owning `client_id` | Accurate, simple | Network RTT per request; shard = SPOF mitigated by replicas |
| **Sticky routing** | LB hashes client to one gateway; local in-memory counter | Zero network hop | Imbalance, loss on node failure, rebalancing resets counts |
| **Local counters + periodic sync** (gossip/batch) | Each node takes a **share of the quota** (L/N) or counts locally and syncs deltas every 100–500 ms | Very low latency, resilient | Over-admission up to (N × sync-interval × rate); good enough for abuse control |
| **Hybrid (Envoy/Lyft style)** | Local token pre-fetch: node requests a **lease of k tokens** from central store and spends locally | Tunable accuracy vs RTT | Complexity; leased-but-unused tokens wasted on node death |
| **Cell/regional** | Independent limits per region + coarse global budget allocated by a controller | Survives region partition | Global limit approximate |

Replication: Redis replicas are **asynchronous**. On failover you may lose a few ms of counter updates (slight over-admission) — acceptable. Don't use Redis `WAIT`/sync for rate limiting; accuracy at that level isn't worth latency. Compare with strongly consistent stores (etcd/ZooKeeper) which are far too slow/costly for per-request counters ([CAP](../02-cap-consistency-availability/01-cap-theorem.md): we choose **AP with bounded error**).

**Race conditions** also exist *across* rules (check A passes, check B fails but A already consumed) — solve by evaluating all rules in one script/hash-tagged slot and **consuming only if all pass**, or accept minor leakage.

**Clock skew**: token bucket uses timestamps; different gateways' clocks differ → use Redis `TIME` inside the script, or a monotonically increasing server-side clock, never client-supplied time.

### 7.4 Hot keys and protecting the limiter itself

- A single abusive IP/tenant at 100 K req/s would melt one Redis shard (hot key). Mitigations: **local negative cache** — once a key is over the limit, cache "blocked until T" in-process (e.g. 100 ms–1 s) so blocked traffic never reaches Redis; coarse **edge limits** first; shard hot tenants by sub-key (`client:{0..k}`) and sum, or use per-node token leases for them.
- **Fail-open/closed policy per rule**; circuit breaker around Redis with timeouts of ~5–10 ms; fall back to a local in-memory approximate limiter (each node enforces L/N) so we degrade gracefully instead of disabling protection.
- **Thundering retries**: reject early and cheaply; return `Retry-After` with jitter guidance; clients should use exponential backoff + jitter ([retry storms](../08-performance-antipatterns/02-compute-and-resource-antipatterns.md)).

### 7.5 Rule management, observability, and policy
- Rules pushed via etcd/xDS-style watch; versioned; staged rollout with **shadow mode** (compute decision, log, don't enforce) to tune limits safely.
- Priorities and overrides (`enterprise_customer_42: 10× default`); **cost-weighted** limits (`POST /export` costs 20 tokens).
- Dashboards: allowed vs blocked per rule, top blocked clients, Redis latency, fail-open count. Alert on sudden block-rate spikes (client bug or attack) and on `limiter_error` > 0.5 %.

## 8. Scaling, bottlenecks & failure modes

| Failure / pressure | Effect | Mitigation |
|---|---|---|
| Redis shard down | Limits for its clients fail | Replica promotion (seconds); fail-open w/ local fallback limiter; alert |
| Redis latency spike (GC, big keys, `KEYS *`) | Gateway latency up | Hard timeout 5–10 ms, circuit breaker, never run slow commands, monitor slowlog |
| Hot client key | Shard CPU saturated | Local blocked-cache, key splitting, edge limits |
| Clock skew | Wrong refill | Redis `TIME`, monotonic clocks |
| Rule push failure | Stale limits | Version + TTL on rules; gateways keep last-known-good; alert on drift |
| Thundering herd after outage | Burst once limiter returns | Warm-up/ramp; keep fail-open for short duration; token buckets start full → cap burst |
| Memory growth | Many one-off keys (random IPs) | TTL on every key, `maxmemory-policy volatile-ttl`, limit key cardinality, sample/skip cold keys |
| 10× traffic (5 M checks/s) | ~120 Redis shards | Move to **local-first + lease** model so only ~1 in k requests hits Redis; shard by `client_id` hash with consistent hashing for painless resharding |

## 9. Trade-offs & alternatives

| Axis | Option A | Option B | Guidance |
|---|---|---|---|
| Accuracy vs cost | Sliding log (exact) | Sliding window counter (approx.) | Counter for 95 % of cases; log for tiny, security-critical limits |
| Burst handling | Token bucket (allow bursts) | Leaky bucket (smooth) | Bucket for client-facing APIs; leaky for protecting a fixed-capacity backend |
| Centralised vs local | Redis per request | Local counters + sync | Start central; add local pre-check/leases at scale |
| Fail mode | Open | Closed | Open for availability; closed for auth/OTP/payments abuse vectors |
| Placement | Gateway | Per-service library | Gateway for coarse; library for cost-aware, resource-specific limits |
| Reject vs queue | 429 immediately | Delay/queue | Reject for user-facing APIs; queue for async/batch workloads ([queues](../07-asynchronism/01-message-queues.md)) |
| Store | Redis | Memcached / DynamoDB / local | Memcached lacks Lua/atomic structures; DynamoDB works (conditional updates) but slower/costlier per op |

## 10. Follow-up questions (with answers)

1. **Why Lua rather than `GET` then `SET`?** Because read-modify-write across two RPCs lets concurrent gateways both observe the same value and over-admit. Lua executes atomically on the single-threaded Redis, in one RTT. Alternatives: `INCR` for fixed windows (itself atomic), `WATCH/MULTI` (retries).
2. **Explain the boundary problem and how you fix it.** Fixed windows allow up to 2L at the edge. Use sliding window counter (weighted previous window) or log, or token bucket.
3. **Token bucket vs leaky bucket?** Token bucket permits bursts up to capacity then enforces the rate (output is bursty); leaky bucket outputs at a constant rate by queuing/dropping excess (smooths). Both O(1) as meters; leaky-as-queue adds latency.
4. **What do you key the limit on?** The authenticated principal (API key/user/tenant) first; IP as fallback for anonymous; plus resource/route. Beware NAT (many users per IP) and spoofable `X-Forwarded-For`.
5. **Redis goes down — now what?** Fail-open with a local in-memory approximate limiter and alerts; for login/payment endpoints fail closed or tighten local limit. Replica failover restores accurate counting; accept brief over-admission.
6. **How do you rate limit across multiple regions?** Per-region limits with a fraction of the global quota, with a slow reconciliation loop (or central allocator) shifting budget based on usage; accept approximation. True global strict limits require cross-region coordination = high latency.
7. **How do you handle one customer making 100 K req/s against the limiter itself?** Local blocked-key cache, edge limits, split hot keys, and shed at the load balancer; the limiter must be cheaper to run than the service it protects.
8. **How do you rate limit by cost (e.g. expensive endpoints)?** Token bucket with `cost` parameter; or separate buckets per endpoint class.
9. **Which HTTP status and headers?** 429, `Retry-After`, `RateLimit-Limit/Remaining/Reset` (or `X-RateLimit-*`). 503 is for server overload, not client quota.
10. **How do you roll out new limits safely?** Shadow mode → soft (log + header) → enforce on 1 % → 100 %; per-tenant overrides; kill switch.
11. **How is this different from back pressure/load shedding?** Rate limiting is per-client policy applied regardless of server health; load shedding/back pressure reacts to the server's current capacity regardless of who's calling ([back pressure](../07-asynchronism/03-back-pressure.md)). Real systems use both (e.g. Stripe's request-rate limiter + concurrent-request limiter + load shedder).
12. **How would you implement it with no Redis?** In-process token buckets per node with sticky routing or L/N shares, or a gossip protocol (Cloudflare used Memcached with sliding-window counter; Envoy has a local token-bucket filter and a global gRPC service).

## 11. Level calibration

| Level | Expected |
|---|---|
| **Mid** | Names fixed window, sliding window, token bucket; places limiter at gateway; uses Redis `INCR`+`EXPIRE`; returns 429. May miss atomicity/boundary issues, but recovers with hints. |
| **Senior** | Compares 4–5 algorithms with memory/accuracy numbers; writes the Lua or explains atomicity; sizes Redis shards; designs key/hash-tag scheme; fail-open policy; hot key and clock-skew handling; headers and client behaviour; rule management. |
| **Staff** | Multi-layer (edge/gateway/service) strategy; local-lease hybrid and quantifies over-admission error; multi-region quota allocation; shadow rollouts, per-tenant fairness, cost-based limits; ties to load shedding, concurrency limits, SLOs; operational concerns (observability, runbooks, abuse feedback); decides when limiter itself becomes a risk and designs graceful degradation. |

## 12. Pitfalls / red flags

- ❌ `GET` + `SET` race (no atomicity).
- ❌ Sliding window **log** for millions of users with high limits (memory explosion) — no mention of the counter variant.
- ❌ Limiter as a **single point of failure** with fail-closed default for all traffic.
- ❌ Relying on application-server clocks / local time in a distributed bucket.
- ❌ Identifying clients only by IP (NAT, IPv6 rotation, spoofed headers).
- ❌ No TTL on counter keys → unbounded memory.
- ❌ Synchronous cross-region calls for every check.
- ❌ Ignoring retries: a 429 without `Retry-After`/backoff guidance creates a retry storm.
- ❌ Treating rate limiting as the only protection; it's not a substitute for authentication, quotas billing, or capacity planning.

## 13. Roadmap concepts used (cross-links) & sources

**In this repo**
- [API gateway](../04-load-balancing-and-app-layer/05-api-gateway.md) · [Load balancers](../04-load-balancing-and-app-layer/01-load-balancers.md) · [Redis & distributed caching](../06-caching/04-redis-and-distributed-caching.md) · [Sharding](../05-databases/04-sharding-and-partitioning.md)
- [Back pressure](../07-asynchronism/03-back-pressure.md) · [Resiliency patterns (circuit breaker, bulkhead)](../11-reliability-resiliency-security/02-resiliency-patterns.md) · [High-availability patterns (throttling)](../11-reliability-resiliency-security/01-high-availability-patterns.md)
- [CAP theorem](../02-cap-consistency-availability/01-cap-theorem.md) · [Consistency patterns](../02-cap-consistency-availability/03-consistency-patterns.md) · [Probabilistic structures (Count-Min Sketch for approximate counts)](../12-distributed-systems-advanced/04-probabilistic-data-structures.md)
- Sibling case studies: [URL shortener](01-url-shortener.md) · [Distributed cache](05-distributed-cache.md) · [Load balancer](31-load-balancer.md)
- **LLD:** [Rate Limiter class design](../../LLD/06-lld-problems/18-rate-limiter.md)

**External**
- [Stripe Engineering — Scaling your API with rate limiters](https://stripe.com/blog/rate-limiters) (request-rate, concurrency, fleet-usage load shedders, worker-utilisation shedders)
- [Cloudflare — How we built rate limiting capable of scaling to millions of domains](https://blog.cloudflare.com/counting-things-a-lot-of-different-things/) (sliding window counter)
- [Envoy `ratelimit` global service](https://github.com/envoyproxy/ratelimit)
- [Redis — Scripting with Lua (`EVAL`)](https://redis.io/docs/latest/develop/interact/programmability/eval-intro/)
- [system-design-primer](https://github.com/donnemartin/system-design-primer) · [ByteByteGo system-design-101](https://github.com/ByteByteGoHq/system-design-101)
- [IETF draft — RateLimit header fields for HTTP](https://datatracker.ietf.org/doc/draft-ietf-httpapi-ratelimit-headers/)
- [NGINX `limit_req` (leaky bucket)](https://nginx.org/en/docs/http/ngx_http_limit_req_module.html)
- [Amazon API Gateway — request throttling (token bucket)](https://docs.aws.amazon.com/apigateway/latest/developerguide/api-gateway-request-throttling.html)
