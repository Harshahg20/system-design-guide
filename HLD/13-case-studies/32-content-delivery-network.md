# Design a Content Delivery Network (CDN)

> **Difficulty:** Hard · **Frequently reported at / Likely at:** Cloudflare, Akamai, Amazon (CloudFront), Netflix (Open Connect), Google, Meta; also appears as a sub-problem in YouTube/Netflix/Instagram designs · **Time budget:** 45 min
> **Roadmap topics exercised:** [CDNs: push vs pull](../03-networking-dns-cdn/02-content-delivery-networks.md), [DNS & GeoDNS](../03-networking-dns-cdn/01-domain-name-system.md), [HTTP/TCP/TLS](../03-networking-dns-cdn/03-http-tcp-udp.md), [Caching layers](../06-caching/01-caching-fundamentals-and-layers.md), [Eviction & invalidation](../06-caching/03-eviction-and-invalidation.md), [Load balancers](../04-load-balancing-and-app-layer/01-load-balancers.md), [Consistent hashing](../05-databases/04-sharding-and-partitioning.md)

---

## 1. Problem statement & clarifying questions

Design a global CDN (CloudFront / Akamai / Cloudflare) that caches customers' content at edge locations close to end users, reducing latency, origin load and bandwidth cost, while offering cache control, purge, TLS and DDoS protection.

| Area | Question | Assumption |
|---|---|---|
| Content | Static files, video segments, dynamic APIs, or all? | Static + video segments (HTTP cacheable); dynamic acceleration discussed lightly. |
| Model | Pull (origin-fetch on miss) or push (customer uploads)? | Pull as default; push/pre-warm API for big launches. |
| Scale | Traffic, locations? | 100 Tbit/s peak globally across ~300 PoPs (≈ 25 M requests/s peak; derivation in §3). |
| Customers | Multi-tenant SaaS? | Yes — millions of domains with per-customer config. |
| Latency | Targets? | Cache hit TTFB < 30 ms from the nearest PoP; hit ratio ≥ 95 % for static. |
| Freshness | How fast must purge propagate? | Global purge < 5 s for URL purge; tag/surrogate-key purge supported. |
| Security | TLS, WAF, DDoS? | TLS 1.3 everywhere, managed certs, DDoS absorption at the edge. |
| Regions | China, regulatory limits? | Out of scope; mention geo-fencing. |
| Observability | Logs/analytics? | Near-real-time per-customer metrics, raw logs on request. |

## 2. Requirements

**Functional**
1. Route each end user to a nearby, healthy edge node (PoP).
2. Serve cached objects honoring HTTP caching semantics (`Cache-Control`, `Expires`, `ETag`, `Vary`), fetching from origin on a miss.
3. Customer-configurable behaviors: TTL overrides, cache keys (query strings, headers, cookies), compression, redirects, signed URLs/cookies, geo-blocking.
4. **Purge/invalidate** by URL, prefix, or tag.
5. TLS termination with SNI and automatic certificate management; HTTP/2 and HTTP/3.
6. Origin shielding, failover to secondary origin.
7. Analytics and logs.

**Non-functional**
| Property | Target |
|---|---|
| Availability | 99.99 %+; single PoP loss invisible to users |
| Latency | p50 TTFB < 20 ms hit; p99 < 200 ms miss through shield |
| Hit ratio | ≥ 95 % at the edge for static; ≥ 99 % overall after shield → origin offload |
| Throughput | Tbit/s per region; linear scale by adding PoPs/servers |
| Consistency | Eventual; bounded staleness = TTL; purge convergence < 5 s |
| Cost | Bandwidth/egress dominates; optimise cost per GB |

## 3. Capacity estimation

**Traffic**
- 100 Tbit/s peak = 12.5 TB/s. Average object response ~ 500 KB (mix of images, JS, video segments of 2–4 MB) → 12.5 TB/s ÷ 0.5 MB = **25 M requests/s peak globally**; with 300 PoPs ≈ 83 k req/s per PoP average (skewed: big PoPs 500 k+).
- Monthly volume at an average of 40 % of peak: 40 Tbit/s ÷ 8 = 5 TB/s × 2.6 × 10⁶ s ≈ 1.3 × 10¹⁹ B = **~13 EB/month** (Cloudflare/Akamai-class scale; a mid-size CDN delivers 100–1 000 PB/month).

**Per-server capacity**
- A modern edge server with 2×100 GbE NICs, NVMe SSD array, kTLS/sendfile: **~100–200 Gbit/s** for large objects; for small-object HTTPS ≈ 50–100 k req/s.
- PoP of 100 Gbit/s needs ~2 servers (use 6–10 for redundancy and cache capacity); big PoP of 5 Tbit/s ≈ 40 servers.
- Global: 100 Tbit/s ÷ 100 Gbit/s ≈ 1 000 servers at 100 % — real fleets are 20 k–200 k servers because of peak/burst headroom, geographic spread, and cache capacity per PoP.

**Cache size per PoP**
- Working set follows a Zipf-like distribution: top 1 % of objects ≈ 60–80 % of hits. Customer catalogue total 10 PB unique; per PoP want ≥ 95 % hit ratio → hold ~5–10 % of popular content → 0.5–1 PB per big PoP? In practice tiered: RAM (hot, 256 GB–1 TB/server), NVMe (50–100 TB/server), HDD cold (for video libraries, Netflix OCAs hold hundreds of TB/box).
- Example: 10 servers × 60 TB NVMe = **600 TB per PoP**; consistent hashing across servers within the PoP gives ~600 TB *distinct* capacity instead of 10 copies of the same 60 TB.

**Origin offload**
- Edge miss ratio 5 % × 12.5 TB/s = 625 GB/s → hits regional shield tier; shield miss ratio 20 % → **125 GB/s to origins** (1 Tbit/s). Without shield, origins would see 625 GB/s (5 Tbit/s) from 300 PoPs each fetching separately. The shield reduces "origin fan-in" and request collapsing helps further.

**Config & purge**
- 5 M customer configs × 5 KB = 25 GB — distributed to every PoP (or lazily fetched); a purge message is ~200 B; 1 000 purges/s × 300 PoPs trivially small.

**Logs:** 25 M req/s × 300 B = 7.5 GB/s = 650 TB/day raw — must be sampled/aggregated at the PoP and shipped in compressed batches.

## 4. API design

### 4.1 Data plane (end-user)
Standard HTTP(S):
```
GET /assets/app.3f9a1c.js HTTP/2
Host: cdn.customer.com
Accept-Encoding: br, gzip
-> 200 OK
   Cache-Control: public, max-age=31536000, immutable
   Age: 1423            # seconds since cached at edge
   X-Cache: HIT from pop-fra-12   |  MISS | REVALIDATED | STALE
   ETag: "3f9a1c" ; Content-Encoding: br ; Vary: Accept-Encoding
```
Conditional: `If-None-Match` → `304 Not Modified`. Range requests (`Range: bytes=...`) for video/large files are supported and cacheable in chunks.

### 4.2 Control plane (customers)
```http
POST /v1/distributions
{ "domains":["cdn.customer.com"], "origins":[{"host":"origin.customer.com","protocol":"https","weight":100,"failover":"origin-b.customer.com"}],
  "behaviors":[{"path":"/assets/*","ttl_default":86400,"ttl_max":31536000,"cache_key":{"query":"whitelist:v","headers":["Accept-Encoding"],"cookies":"none"},
                "compress":true,"allowed_methods":["GET","HEAD"],"signed_urls":false}],
  "tls":{"mode":"managed","min_version":"1.2"}, "waf_policy":"std-1" }
-> 201 { "distribution_id":"d-8f2","cname":"d-8f2.cdn.example.net","status":"DEPLOYING" }

POST /v1/distributions/{id}/purge
{ "type":"url|prefix|tag|all", "targets":["/assets/app.js","/img/"], "tags":["product-123"] }
-> 202 { "purge_id":"p-77","status":"IN_PROGRESS" }       GET /v1/purges/p-77 -> {"percent_complete":100,"completed_at":...}

POST /v1/distributions/{id}/prewarm   { "urls":[...], "regions":["eu","na"] }   # push-like preload
GET  /v1/distributions/{id}/analytics?from=..&to=..&group_by=pop,status
```
- Auth: API keys / OAuth scopes; purge rate-limited per account ([rate limiter](./03-rate-limiter.md)); idempotent purges (same request returns same `purge_id`).

## 5. Data model

| Data | Where | Notes |
|---|---|---|
| **Customer config** (domains, origins, behaviors, TLS, WAF) | Strongly consistent control DB (Postgres/Spanner-like) → compiled to immutable versioned bundles | Distributed to PoPs (push over a pub/sub tree, or pulled lazily + cached) |
| **Certificates & private keys** | KMS/HSM; encrypted distribution; keyless-SSL option | Keys only in memory at edge |
| **Cache objects** | Edge server memory + SSD; key → (metadata, body chunks) | Local, non-replicated, rebuilt from origin on miss |
| **Cache metadata index** | In-memory hash table: `cache_key_hash → {size, expires_at, etag, disk_offset, vary_hash, last_access, hits}` | ~100 B per object |
| **Purge/event log** | Replicated log (Kafka-like/ pub-sub) with sequence numbers | PoPs consume and apply; late joiners replay |
| **Routing/mapping data** | Network maps: PoP capacity/health/latency per region/ASN | Computed centrally from real-user measurements; consumed by DNS/anycast controllers |
| **Logs/metrics** | Local ring buffers → batched to regional collectors → data lake/OLAP | Sampled |

**Cache key** = `hash(scheme?, host, normalized path, selected query params, selected headers per Vary, device-class/country if configured)`. Normalise to maximise hit rate: sort query params, strip tracking params (`utm_*`), lowercase host, collapse `Accept-Encoding` variants into {br, gzip, identity}. Over-keying (e.g. including cookies) = near-zero hit ratio; under-keying = serving wrong content (security bug).

**Index sizing:** 600 TB per PoP ÷ 100 KB avg object ≈ 6 B objects… ×100 B = 600 GB metadata — too large for RAM; so large-object tier stores fewer, bigger objects, and small-object tier uses Bloom filters / on-SSD indexes (e.g. NGINX/ATS/Varnish disk-cache designs, or Cloudflare's Pingora-based cache) with only hot metadata in RAM.

## 6. High-level architecture

```mermaid
flowchart TB
    U["End users"] --> DNS["Authoritative DNS (GeoDNS + latency maps) / Anycast"]
    DNS --> POP1["PoP A (edge)"]
    DNS --> POP2["PoP B"]
    subgraph PoP["Inside a PoP"]
        R["Router + ECMP"] --> L4["L4 LB (consistent hash)"]
        L4 --> E1["Edge server 1: TLS, HTTP, RAM + SSD cache"]
        L4 --> E2["Edge server 2"]
        L4 --> E3["Edge server N"]
        E1 <-->|"peer lookup on miss (optional)"| E2
    end
    POP1 --> SH["Regional shield / mid-tier cache"]
    POP2 --> SH
    SH --> O1["Customer origin (primary)"]
    SH -.failover.-> O2["Origin (secondary)"]
    SH --> OS[("Origin storage, e.g. S3")]
    subgraph CP["Control plane"]
        API["Customer API / UI"] --> CFG[("Config DB")]
        CFG --> PUB["Config distribution (pub-sub tree)"]
        PURGE["Purge service (sequenced log)"]
        MAP["Traffic mapping + health (RUM, probes)"]
        CERT["Cert manager (ACME) + KMS"]
        ANA["Log pipeline + analytics"]
    end
    PUB --> PoP
    PURGE --> PoP
    MAP --> DNS
    CERT --> PoP
    PoP -.logs/metrics.-> ANA
```

### 6.1 Request flow — cache hit
1. User resolves `cdn.customer.com` (CNAME → `d-8f2.cdn.example.net`); DNS returns IP(s) of the best PoP (GeoDNS/latency map) or an **anycast** VIP.
2. TCP/QUIC + TLS handshake to the PoP (SNI selects the certificate); an L4 LB hashes to an edge server (consistent hashing on cache key **at the L7 tier** or URL to keep each object on one server in the PoP).
3. Edge looks up the cache key in memory index → hit & fresh → serve from RAM/SSD with `X-Cache: HIT`.

### 6.2 Cache miss (pull)
1. Miss → **request coalescing**: the first request becomes the "leader" fetching from upstream; concurrent requests for the same key wait (collapsed forwarding) — prevents stampedes against the origin.
2. Edge asks the **regional shield** (mid-tier); shield checks its cache; if miss, shield fetches from origin once.
3. Response streamed to the user while being written to cache (cut-through; "store-and-stream"), respecting `Cache-Control`/`Surrogate-Control`, `no-store`, `private`, `Set-Cookie` rules.
4. Negative caching: 404/5xx cached for short TTLs (e.g. 5–30 s) to shield the origin.

### 6.3 Revalidation & staleness
Expired objects are **revalidated** with `If-None-Match`/`If-Modified-Since` (cheap 304) rather than refetched; `stale-while-revalidate` serves stale content while refreshing in the background; `stale-if-error` serves stale when the origin is down — huge resilience win.

## 7. Deep dives

### 7.1 Request routing: anycast vs GeoDNS vs HTTP redirect

| | **GeoDNS / latency-based DNS** | **Anycast** | **HTTP redirect / manifest rewriting** |
|---|---|---|---|
| How | Authoritative DNS answers with the IP of the best PoP for the resolver's location/ASN (or EDNS Client Subnet) | Same IP announced from every PoP via BGP; the internet's routing picks the "closest" (fewest AS hops) | App-level: video player manifest lists best hostnames per region (Netflix steers via control plane) |
| Pros | Fine control: capacity/health/cost-aware; works over TCP | Instant failover (route withdrawal), natural DDoS dilution, no DNS dependency | Per-request control; can use real-time load |
| Cons | Resolver ≠ user location (public resolvers; ECS helps); DNS TTL caching slows failover (30–60 s+) | BGP "closest" ≠ lowest latency; coarse control; TCP flows can flip PoPs on route changes (mitigate with short-lived connections/QUIC connection IDs) | Extra RTT, needs client cooperation |
| Used by | Akamai (mapping system), CloudFront (DNS + more) | Cloudflare, Google Cloud CDN (GFE) | Netflix Open Connect steering, Apple |

**Pragmatic hybrid:** DNS for coarse region selection and traffic engineering (drain a PoP by changing answers + withdrawing BGP), anycast for resilience of the DNS servers and for the web VIPs, plus a mapping system fed by **real-user measurements** (RUM), probe data, PoP load and cost. Health feeds back in seconds: unhealthy PoP → withdraw BGP routes / pull from DNS answers. See [DNS](../03-networking-dns-cdn/01-domain-name-system.md).

**Within a PoP:** ECMP across L4 LBs → consistent hashing of **URL/cache-key** onto edge servers so each object lives on 1–2 servers (maximising effective cache size); hot objects replicated in RAM on all servers (adaptive "hot content replication"); otherwise fall back to peer fetch (intra-PoP "cache fill") before going upstream.

### 7.2 Cache hierarchy and replacement

**Tiers:** (1) **edge** (many PoPs, small each) → (2) **regional/mid-tier shield** (fewer, bigger, aggregates misses of many PoPs) → (3) **origin shield** per origin (one designated shield PoP per customer-origin so the origin sees *one* fetch per object) → (4) origin. Each tier adds ~10–50 ms on miss but multiplies offload: 95 % × 80 % → origin sees 1 % of requests.

**Storage within a server:** RAM (hot, LRU/TinyLFU), NVMe (warm), HDD (cold/long tail, video). Writes to SSD sequential (log-structured/segmented) to limit write-amplification and wear; keep the object index small.

**Admission & eviction:**
- **LRU** is simple; but a scan of one-hit-wonders (long tail of unique URLs, e.g. 70 % of objects are requested once) pollutes the cache.
- **Admission control**: "cache on second hit" using a Bloom filter/counting sketch — only admit an object into SSD after it's been requested twice; cuts SSD writes and raises hit ratio. **TinyLFU / W-TinyLFU (Caffeine), SLRU, ARC, GDSF** (size-aware: favour small popular objects) are common. Large video chunks might use segmented LRU with size caps.
- **TTL** from origin headers; heuristics when absent (10 % of `now − Last-Modified`).
- See [eviction & invalidation](../06-caching/03-eviction-and-invalidation.md); LLD: [LRU cache](../../LLD/06-lld-problems/13-lru-cache.md).

**Request collapsing & thundering herd:** with 10 000 concurrent requests for a new viral object, collapse to a single upstream fetch with the others waiting (with timeout/streaming of partial body), or serve `stale` meanwhile. Add **negative-cache** and **jittered TTLs** ([cache stampede](../06-caching/03-eviction-and-invalidation.md)).

**Range requests / video:** chunk objects (e.g. 1–2 MB slices), cache slices independently, so a request for bytes 100 MB–101 MB doesn't require fetching the entire 4 GB file; prefetch next segment for ABR streams ([video streaming](./13-video-streaming-youtube-netflix.md)).

**Push vs pull:** Pull = lazy, simple, first requester pays latency (use pre-warm API/ cache-fill during off-peak). Push = customer (or the CDN's pipeline) proactively copies content to PoPs — ideal for huge, predictable assets (Netflix **fills OCAs overnight** from popularity predictions, so day-time traffic is nearly 100 % hit and doesn't hit origin).

### 7.3 Purge and invalidation at global scale

Requirements: remove or mark stale a URL in **hundreds of PoPs × thousands of servers** within seconds, reliably, even when some are offline.

**Design**
1. Customer calls purge → API validates, assigns a **monotonic sequence number**, writes to a replicated **purge log**.
2. A **fan-out tree** (control plane → regional hubs → PoP agents → servers) distributes the message (gossip/pub-sub; messages tiny). Fan-out tree beats a flat broadcast (no single node sends 100 k messages).
3. Each edge server applies it: for exact-URL purges delete (or mark as `expired`) the index entry; for **prefix/tag purges** you cannot enumerate all keys cheaply, so use a **purge version / epoch stamp**: store a "purge floor" (customer, tag/prefix, timestamp) in memory; at lookup time, an object whose `cached_at < purge_floor` is treated as a miss → *lazy invalidation*, O(1) at purge time, small check at read time.
4. **Surrogate keys / cache tags:** origin returns `Surrogate-Key: product-123 category-9`; the cache indexes objects by tag, or uses the epoch approach above, enabling "purge everything for product-123" in one call.
5. **Reliability:** each PoP tracks the highest applied sequence number; on reconnect, it replays missed purges from the log (anti-entropy). A PoP that has been offline longer than the log retention flushes affected customers' cache wholesale.
6. **Soft purge** = mark stale (serve while revalidate) vs **hard purge** = delete.
7. **Verification:** purge status API aggregates acks; target P99 < 5 s (Fastly advertises purges in roughly 150 ms using a gossip-style protocol; Akamai advertises seconds for Fast Purge — vendor claims, see sources).

**Alternative strategies:** (a) **versioned URLs / content hashing** (`app.3f9a1c.js`, immutable, 1-year TTL) → never purge; the best practice for static assets; (b) short TTLs + `stale-while-revalidate` for HTML/APIs; (c) event-driven purge triggered by CMS on publish. Purge is the escape hatch, not the primary freshness mechanism.

### 7.4 TLS at the edge and security

- **Terminate TLS at the edge** (closest to user) → faster handshakes (RTT to the PoP, not to origin), TLS 1.3 (1-RTT, 0-RTT for idempotent), session tickets, OCSP stapling, ALPN (h2/h3), **QUIC/HTTP3** for lossy mobile networks.
- **Certificates at scale:** millions of domains → SNI selects cert; issue via ACME (Let's Encrypt/other CAs) automatically on domain verification; store private keys in an HSM/KMS; **keyless SSL** (private key operation performed remotely by customer's key server) for strict customers; wildcard + multi-SAN certs; lazy-load certs on first SNI into memory; rotate before expiry (monitor!).
- **Edge → origin:** re-encrypt over TLS (full/strict), mTLS or authenticated origin pulls (`Authorization` header / IP allow-list / Origin Access Control), private backbone/peering to origins.
- **Access control:** **signed URLs/cookies** (HMAC with expiry, path, IP) for paid/private content, validated at the edge without contacting the origin (see [valet key pattern](../11-reliability-resiliency-security/03-security-patterns.md)); token-bound to prevent sharing; geo and referrer restrictions.
- **DDoS & WAF:** anycast spreads attack traffic across 300 PoPs, L3/4 scrubbing (SYN cookies, rate limits) at the router/XDP layer, L7 rate limiting and bot scoring, WAF rules (OWASP CRS), caching absorbs layer-7 floods for cacheable URLs. Cache-key hygiene prevents **cache-poisoning/cache-deception** (unkeyed headers influencing responses; caching `/account` pages because of `.css` suffix). 
- **Request smuggling/normalisation** at the proxy edge; hop-by-hop header stripping.

### 7.5 Dynamic content & origin protection (brief)
Even uncacheable (dynamic) traffic benefits: terminate TLS near the user, reuse **persistent, pre-warmed connections** over optimised backbone to origin, TCP tuning/BBR, HTTP/2 multiplexing, route optimisation (Akamai SureRoute, Cloudflare Argo). **Edge compute** (Workers/Lambda@Edge) runs logic at the PoP: auth, A/B tests, personalisation of cached shells.
Origin protection: **origin shield**, request collapsing, rate limiting per origin, circuit-breaking and **serve-stale-on-error**, health checks with failover to secondary origin, retry budgets.

## 8. Scaling, bottlenecks & failure modes

| Problem | Impact | Mitigation |
|---|---|---|
| **Cold cache / new PoP** | Origin flood on launch | Pre-warm/push, shield tier, ramp traffic via DNS weights |
| **Viral object stampede** | Origin overload | Request collapsing, stale-while-revalidate, per-origin concurrency limits |
| **Hot object on one server** | CPU/NIC saturation on a single edge machine | Replicate hot objects across servers (RAM), bounded-load consistent hashing |
| **Long-tail (one-hit wonders)** | Low hit ratio, SSD wear | Admission filters, size limits, TinyLFU |
| **PoP failure** | Region latency up | Anycast/BGP withdraw, DNS steer; capacity headroom (N+1 per region); spill to neighbouring PoPs |
| **Origin outage** | 5xx to users | `stale-if-error`, secondary origin, extended TTL for static, serve cached error pages |
| **Bad config push** | Global outage (Cloudflare 2019, Fastly 2021 incidents) | Staged rollouts, config validation, canary PoPs, instant rollback, kill-switches, not coupling config with software deploys |
| **Purge lost at some PoP** | Stale content served | Sequence numbers + replay + TTL bounds, purge ack dashboards |
| **Cache poisoning** | Wrong content served to all | Strict cache key, strip unkeyed inputs, `Vary` handling, security review |
| **Backbone/transit congestion** | Slow miss paths | Peering (IXPs, ISP embedded caches), multiple upstreams, cost-aware routing |
| **Cert expiry/ACME failure** | TLS errors for customers | Early renewal (30 days), multi-CA fallback, alerts |
| **Log volume** | Pipeline overload | Sampling, local aggregation, back-pressure |
| **Config propagation lag** | Inconsistent behaviour between PoPs | Versioned configs, monotonic rollout, config epoch in response headers for debugging |

**At 10×:** 10 × bandwidth is mostly a cost/peering problem: embed caches inside ISPs (Netflix OCA/Google GGC), increase per-server throughput via kernel TLS (kTLS) and NIC offload, invest in tiered cache to hold the origin constant, partition customers into cells for blast-radius control.

## 9. Trade-offs & alternatives

| Decision | Option A | Option B | Our pick |
|---|---|---|---|
| Fill model | Pull-through | Push/pre-warm | Pull default; push for predictable huge assets |
| Routing | GeoDNS | Anycast | Hybrid (DNS steering + anycast VIPs) |
| Tiers | Flat edge | Edge + shield (+ origin shield) | Tiered — origin protection > latency cost |
| Eviction | LRU | TinyLFU + admission | TinyLFU/SLRU; LRU baseline |
| Placement in PoP | Replicate on every server | Consistent hash by key | Consistent hash + hot-object replication |
| Purge | Eager delete | Lazy epoch/tag invalidation | Lazy epochs for prefix/tag; eager for URL |
| Freshness | Short TTL | Long TTL + versioned URLs + purge | Versioned assets, long TTL |
| TLS keys | At every edge | Keyless / regional key servers | Keys at edge in memory; keyless option for compliance |
| Consistency | Strong cross-PoP | Eventual (TTL-bounded) | Eventual; the whole point is performance ([CAP](../02-cap-consistency-availability/01-cap-theorem.md)) |
| Build vs buy | Own CDN | Multi-CDN | Own only at huge scale (Netflix); many use multi-CDN with traffic steering for resilience/cost |

## 10. Follow-up questions (with answers)

1. **Push vs pull CDN?** Pull fetches on first request (simple, origin-agnostic, first user slower); push means the publisher/CDN preloads content (good for known large assets, controlled invalidation, requires storage mgmt). Many CDNs support both; Netflix's nightly fill is push driven by popularity forecasts. See [CDN](../03-networking-dns-cdn/02-content-delivery-networks.md).
2. **How does a user get routed to the nearest PoP?** GeoDNS/latency maps (resolver location, EDNS Client Subnet) and/or anycast BGP; fed by health, capacity, and RUM; DNS TTL short (20–60 s) for steering.
3. **How do you purge globally in seconds?** Sequenced purge log → fan-out tree/gossip → lazy epoch/tag invalidation at servers; acks aggregated; reconnecting PoPs replay from last sequence.
4. **How do you avoid a stampede on origin when content expires?** Collapsed forwarding, `stale-while-revalidate`, jittered TTLs, origin shield, per-origin concurrency caps, serve-stale-on-error.
5. **What should be in the cache key?** Scheme-normalised host + path + whitelisted query params + `Vary`-selected headers (e.g. normalised `Accept-Encoding`) — and nothing else (not cookies/UA) unless needed; this maximises hit ratio while avoiding poisoning.
6. **How do you cache personalised content?** Don't cache the personalised response; cache the shared shell and fetch personalised fragments via API/edge compute (ESI-like), or use `Vary` on a small normalised segment (country, device class).
7. **How do you handle huge video files?** Segment into 2–6 s chunks (HLS/DASH) that are individually cacheable; range requests for progressive MP4 with slice caching; prefetch next segments; place popular titles in ISP-embedded caches.
8. **What happens when the origin is down?** Serve stale (`stale-if-error`), failover to secondary origin, negative-cache errors briefly, return branded static error; never let thundering retries hammer the recovering origin.
9. **How do you secure private content?** Signed URLs/cookies verified at the edge (HMAC, expiry, path/IP binding), origin access identity so the origin only accepts the CDN, TLS everywhere, token revocation via short expiries.
10. **How is hit ratio measured and improved?** Per-customer dashboards (hit, miss, revalidated, bypass); fix by normalising cache keys, removing `Set-Cookie`/`Vary: *`/`no-cache` on static assets, longer TTLs with versioned URLs, tiered caching, admission policies.
11. **How do you roll out a CDN software/config update safely?** Canary PoP(s) → regions → global, automatic health/regression gates (error rate, hit ratio), instant rollback, config and code decoupled, kill-switch flags. (Many major outages originate in global config pushes.)
12. **How would you design cache storage on a single edge server?** RAM index + segmented log-structured SSD store; objects chunked; async writeback; W-TinyLFU admission; CRC checks; crash recovery by scanning log headers (or persistent index snapshots); `sendfile`/kTLS for zero-copy.
13. **How do you handle TLS for millions of customer domains?** SNI-based cert selection, lazy-loaded certs from a distributed cert store, automated ACME issuance/renewal, HSM-protected keys, per-customer min TLS version, OCSP stapling.

## 11. Level calibration

| Level | Expectations |
|---|---|
| **Mid** | Explains push vs pull; edge servers + origin; DNS routes to nearest; TTLs and invalidation basics; LRU eviction; simple capacity math. |
| **Senior** | Tiered caches with shield; request collapsing; cache-key design; purge propagation design; anycast vs GeoDNS trade-offs; TLS termination and cert mgmt; health-based failover; consistent hashing inside the PoP; hit-ratio numbers and origin offload math. |
| **Staff** | Control-plane safety (staged config rollout, blast radius), global traffic engineering with RUM/cost/capacity, ISP peering/embedded caches economics, cache-poisoning and security model, admission/eviction research (TinyLFU), storage engine design for flash, multi-CDN strategy, and operational lessons from real incidents. |

## 12. Pitfalls / red flags

- 🔴 "Just replicate everything everywhere" — no cache hierarchy/eviction thinking.
- 🔴 Relying on purge for everyday freshness rather than versioned URLs/TTL strategy.
- 🔴 No stampede protection; each edge miss hits the origin.
- 🔴 Including cookies/UA in cache key → 0 % hit ratio; or ignoring `Vary` → wrong content served.
- 🔴 Using DNS TTL as the only failover mechanism.
- 🔴 Ignoring TLS/cert management and key security.
- 🔴 Global single-step config deploys.
- 🔴 Strong consistency across PoPs (misunderstanding the problem).
- ⚠️ Forgetting dynamic content, range requests, and origin protection.

## 13. Roadmap concepts used (cross-links) & sources

**In this repo**
- [CDNs (push/pull)](../03-networking-dns-cdn/02-content-delivery-networks.md) · [DNS](../03-networking-dns-cdn/01-domain-name-system.md) · [HTTP/TCP/UDP/TLS](../03-networking-dns-cdn/03-http-tcp-udp.md) · [Real-time communication](../03-networking-dns-cdn/05-realtime-communication.md)
- [Caching fundamentals & layers](../06-caching/01-caching-fundamentals-and-layers.md) · [Caching strategies](../06-caching/02-caching-strategies.md) · [Eviction & invalidation](../06-caching/03-eviction-and-invalidation.md) · [Redis & distributed caching](../06-caching/04-redis-and-distributed-caching.md)
- [Load balancers](../04-load-balancing-and-app-layer/01-load-balancers.md) · [LB algorithms / consistent hashing](../04-load-balancing-and-app-layer/02-load-balancing-algorithms.md) · [Availability patterns](../02-cap-consistency-availability/04-availability-patterns.md) · [Security patterns (valet key, gatekeeper)](../11-reliability-resiliency-security/03-security-patterns.md) · [Data management patterns (static content hosting, valet key)](../10-cloud-design-patterns/02-data-management-patterns.md)
- Related cases: [Video streaming](./13-video-streaming-youtube-netflix.md) · [Load balancer](./31-load-balancer.md) · [Object storage](./33-object-storage-s3.md) · [Distributed cache](./05-distributed-cache.md) · [Instagram](./12-instagram-photo-sharing.md) · [Dropbox](./17-dropbox-google-drive.md)
- LLD: [LRU cache](../../LLD/06-lld-problems/13-lru-cache.md)

**External sources**
- Netflix — [Open Connect overview](https://openconnect.netflix.com/en/) · Netflix TechBlog — [Netflix Open Connect (blog)](https://netflixtechblog.com/)
- Nygren, Sitaraman, Sun — [The Akamai Network: A Platform for High-Performance Internet Applications (SIGOPS 2010)](https://dl.acm.org/doi/10.1145/1842733.1842736)
- Cloudflare — [What is a CDN?](https://www.cloudflare.com/learning/cdn/what-is-a-cdn/) · [How anycast works](https://www.cloudflare.com/learning/cdn/glossary/anycast-network/) · [Pingora: open sourced](https://blog.cloudflare.com/pingora-open-source/)
- Fastly — [Purging documentation](https://www.fastly.com/documentation/guides/full-site-delivery/purging/)
- Einziger et al. — [TinyLFU: A Highly Efficient Cache Admission Policy](https://arxiv.org/abs/1512.00727)
- RFC 9111 — [HTTP Caching](https://www.rfc-editor.org/rfc/rfc9111) · RFC 5861 — [stale-while-revalidate / stale-if-error](https://www.rfc-editor.org/rfc/rfc5861)
- AWS — [CloudFront Developer Guide](https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/Introduction.html)
- [system-design-primer: CDN](https://github.com/donnemartin/system-design-primer#content-delivery-network) · [ByteByteGo system-design-101](https://github.com/ByteByteGoHq/system-design-101)
