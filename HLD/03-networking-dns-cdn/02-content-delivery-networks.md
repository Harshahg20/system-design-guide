# Content Delivery Networks (CDN)

> **Roadmap node(s):** CDN, Push CDNs, Pull CDNs · **Level:** Beginner → Intermediate · **Read time:** ~25 min
> **Prerequisites:** [Domain Name System](01-domain-name-system.md), [Latency vs throughput](../01-foundations/04-latency-vs-throughput.md)

## 1. TL;DR

- A **CDN** is a geographically distributed fleet of **edge caches (PoPs)** that serve content from near the user, cutting **latency** (fewer RTTs over shorter distances) and **origin load/bandwidth**.
- **Pull CDN:** edge fetches from origin **on first request (cache miss)** and caches by TTL — simple, lazy, great default. **Push CDN:** you **upload content to the CDN** ahead of time — more control, good for large/rarely-changing assets, but you manage uploads and invalidation.
- Cacheability is controlled by **HTTP headers** (`Cache-Control`, `ETag`, `Vary`); the **cache key** (URL + selected headers/query params) decides what counts as "the same object".
- Best practice: **immutable, content-hashed URLs** (`app.3fa9c1.js`) with a year-long TTL — invalidation becomes "ship a new URL".
- Modern CDNs also do **TLS termination, DDoS/WAF, HTTP/3, image optimisation, edge compute, and request routing via anycast or DNS**.
- Watch for: **cache stampede at origin**, **low hit ratio from high-cardinality cache keys**, **stale content**, and **caching personalised responses by mistake**.

## 2. Why this matters in interviews

- Any media-, image- or static-heavy design (YouTube/Netflix, Instagram, Dropbox, e-commerce, maps) needs a CDN in the first five minutes. Interviewers expect you to say *what* is cached, *how* it gets there (push vs pull), *how long* (TTL), and *how to invalidate*.
- Back-of-envelope: "How much origin bandwidth do we save at 95% hit ratio?" — see §6.
- Variants: "Design a CDN" ([case study](../13-case-studies/32-content-delivery-network.md)), "How do you serve a viral video?", "How do you roll out a new JS bundle without breaking users?".

## 3. Core concepts (from first principles)

**Why it's faster.** Latency is bounded by the speed of light in fibre (~200,000 km/s, i.e. ~5 µs/km one way) plus handshakes. A user in Mumbai fetching from Virginia pays ~200+ ms RTT *per round trip* and a TCP + TLS setup costs 2–3 RTTs before the first byte. An edge 20 ms away cuts each round trip 10×, and TCP congestion windows ramp better on short, low-loss paths.

**Analogy:** instead of every customer ordering from a single central warehouse overseas, retailers stock popular items in local stores. Pull = the store orders from the warehouse the first time a customer asks and then keeps it; push = you deliver stock to the stores before they open.

### 3.1 Vocabulary

| Term | Meaning |
|---|---|
| **Origin** | Your real server / object store (S3, web servers) — source of truth |
| **Edge / PoP** | Point of Presence: a data centre of cache servers near users |
| **Mid-tier / shield / parent cache** | An intermediate cache layer that collapses misses from many edges into one request to origin |
| **Cache hit / miss** | Served from edge vs forwarded upstream |
| **Cache hit ratio (CHR)** | hits / (hits + misses); a *byte* hit ratio is often more relevant for cost |
| **TTL** | How long an object stays fresh at the edge |
| **Cache key** | What identifies an object (host + path + normalised query + some headers) |
| **Purge / invalidate** | Remove or mark stale before TTL |
| **Stale-while-revalidate / stale-if-error** | Serve stale while refreshing / when origin is failing |

### 3.2 What belongs on a CDN?

- ✅ **Static assets:** JS/CSS/fonts/images, downloads, video segments (HLS/DASH), maps tiles.
- ✅ **Cacheable API GETs:** product catalog, public config, short-TTL (1–60 s) hot endpoints.
- ✅ **Dynamic acceleration (even if uncacheable):** TLS termination at the edge, persistent warm connections to origin, optimised routing, HTTP/3 to the user.
- ❌ **Personalised/authenticated responses** unless keyed correctly (`Vary`, signed cookies, or edge logic).
- ❌ **Writes** (POST/PUT) — only proxied.

## 4. How it works

### 4.1 Request routing: how does the user reach a nearby edge?

1. **DNS-based:** `cdn.example.com` is a **CNAME** to `example.cdn-provider.net`; the CDN's authoritative DNS returns the IP of a nearby/healthy edge, chosen from resolver location (or EDNS client subnet) and load ([DNS](01-domain-name-system.md)).
2. **Anycast:** the same IP is announced from every PoP; BGP routes the client to a close one. Used by Cloudflare and others; also gives natural failover and DDoS dilution.
3. **Hybrid:** anycast to the nearest PoP, then internal mapping to the best cache server inside it.

### 4.2 Pull CDN flow (lazy / origin-pull)

```mermaid
sequenceDiagram
    participant U as User
    participant E as Edge PoP
    participant S as Shield (mid-tier)
    participant O as Origin

    U->>E: GET /img/logo.png
    alt Edge HIT
        E-->>U: 200 (cached) + Age: 120
    else Edge MISS
        E->>S: GET /img/logo.png
        alt Shield HIT
            S-->>E: 200 (cached)
        else Shield MISS
            S->>O: GET /img/logo.png
            O-->>S: 200 + Cache-Control: max-age=86400
            S-->>E: 200 (store)
        end
        E-->>U: 200 (store, serve)
    end
```

- **First request per edge is slow** (a miss); later ones are fast.
- **Request collapsing / coalescing:** if 10,000 users miss at once, the edge sends **one** origin request and queues the rest — essential to prevent a [thundering herd](../06-caching/03-eviction-and-invalidation.md) on a viral object.
- Freshness is determined by origin headers: `Cache-Control: max-age`/`s-maxage`, `Expires`, validators (`ETag`, `Last-Modified`) enabling **conditional GET** (`If-None-Match` → `304 Not Modified`, which costs a round trip but no body).

### 4.3 Push CDN flow

```mermaid
flowchart LR
    Dev["Publisher / CI pipeline"] -->|"upload / sync"| CDNStore["CDN storage (origin-in-CDN)"]
    CDNStore -->|"replicate"| E1[Edge A]
    CDNStore -->|"replicate"| E2[Edge B]
    CDNStore -->|"replicate"| E3[Edge C]
    U1[User A] --> E1
    U2[User B] --> E2
```

You explicitly upload objects (e.g. a game patch, firmware, a movie) to the CDN's storage; it replicates to edges (all or selected regions) before users ask. There are no first-request misses, and the origin may be bypassed entirely, but **you** own the lifecycle: upload, versioning, deletion, storage cost for content nobody requests.

### 4.4 Push vs pull comparison

| Aspect | **Pull CDN** | **Push CDN** |
|---|---|---|
| How content arrives | On first request via cache miss | Pre-uploaded by you |
| Origin needed? | Yes (always reachable for misses) | Optional (content lives in CDN storage) |
| First-user latency | Slower (miss penalty) | Fast (pre-positioned) |
| Operational effort | Low — set headers, point CDN at origin | Higher — upload tooling, versioning, cleanup |
| Storage efficiency | Only requested content cached; LRU evicts cold objects | May store lots of cold content in all regions |
| Freshness control | TTL + purge | You decide when to push new versions |
| Traffic spikes at origin | Possible on cold start / purge | None for pushed objects |
| Best for | Websites, APIs, long-tail catalogs, frequent changes | Large, predictable, rarely-changing files: software updates, game assets, scheduled video releases |

> The system-design primer's framing: sites with **little traffic or content that's updated rarely** may prefer pull; **small sites with low update rate** may prefer push. In practice, most real systems are pull-based with **pre-warming** (a scripted prefetch) for big launches — a pragmatic hybrid.

### 4.5 Cache keys, headers and invalidation

```http
# Immutable fingerprinted asset
Cache-Control: public, max-age=31536000, immutable

# HTML page: always revalidate at the browser, but let CDN keep 5 minutes
Cache-Control: public, max-age=0, s-maxage=300, stale-while-revalidate=60

# Personalised response: don't store in shared caches
Cache-Control: private, no-store
```

| Directive | Meaning |
|---|---|
| `public` / `private` | Shared caches (CDN) may / may not store |
| `max-age` / `s-maxage` | Freshness for browsers / for shared caches (overrides max-age at CDN) |
| `no-cache` | May store, but **must revalidate** before reuse |
| `no-store` | Do not store at all |
| `stale-while-revalidate` | Serve stale for N s while refreshing in background |
| `stale-if-error` | Serve stale for N s if origin errors |
| `Vary: Accept-Encoding` | Cache separate variants (gzip/br); `Vary: Cookie` effectively destroys hit ratio |

**Invalidation strategies (best → worst for most cases):**

1. **Versioned/hashed URLs** — never invalidate; deploy new filenames (`/static/app.9c2f.js`). The HTML (short TTL) references them.
2. **Short TTL + stale-while-revalidate** for semi-dynamic content.
3. **Tag/surrogate-key purge** (`Surrogate-Key: product-123`) — purge all objects of an entity at once (Fastly, Cloudflare Cache-Tags).
4. **URL purge / wildcard purge** — works but propagation takes seconds to minutes; rate-limited; wildcard purges can cause an origin stampede.

### 4.6 Protecting content: signed URLs and tokens

Private/paid content (videos, downloads) uses **signed URLs/cookies**: the origin app generates a URL containing an expiry and an HMAC signature; the edge validates it without calling your backend.

```
https://cdn.example.com/video/42/seg001.ts?exp=1796000000&sig=base64(HMAC(secret, path+exp))
```

This is the same idea as the [Valet Key pattern](../10-cloud-design-patterns/02-data-management-patterns.md) and S3 pre-signed URLs. Also use **origin access control** so the origin only accepts traffic from the CDN, not directly.

## 5. Real-world examples

- **Netflix Open Connect:** Netflix ships its own cache appliances (OCAs) into ISP networks and IXPs, pre-positions popular titles during off-peak hours (a **push/pre-fill** model), and the client picks an OCA via steering from Netflix control plane. See [Open Connect](https://openconnect.netflix.com/).
- **Cloudflare:** anycast network with hundreds of PoPs; tiered cache, Argo smart routing, WAF/DDoS integrated; see [Cloudflare Learning Center — CDN](https://www.cloudflare.com/learning/cdn/what-is-a-cdn/).
- **Amazon CloudFront / Akamai / Fastly / Azure Front Door / Google Cloud CDN:** common managed choices; Fastly is known for instant purge and VCL/edge compute; Akamai for scale in enterprise/media.
- **Static web frameworks (Next.js/Vercel, Netlify):** put hashed build assets on CDN, with HTML cached at edge using ISR/stale-while-revalidate semantics.
- **Video streaming (HLS/DASH):** video is chopped into 2–10 s segments, each an independently cacheable object (`seg001.ts`); manifests (`.m3u8`/`.mpd`) have short TTLs for live streams. See [video streaming case study](../13-case-studies/13-video-streaming-youtube-netflix.md).

## 6. Hands-on example

### 6.1 Origin offload estimate

```
Assumptions
  Site serves 50 TB/day of static content (peak 10 Gbps)
  CDN byte hit ratio: 95%

Origin traffic       = 50 TB × (1 − 0.95) = 2.5 TB/day  (peak ≈ 0.5 Gbps)
Origin savings       = 47.5 TB/day egress
At $0.05/GB egress   = 47,500 GB × $0.05 ≈ $2,375/day avoided at origin (CDN has its own bill)

Hit-ratio sensitivity: 90% -> 5 TB/day at origin (2× more than at 95%)
=> Pushing hit ratio from 90→95→99% halves, then cuts by 5× again the origin load.
```

### 6.2 Origin config: NGINX cache headers

```nginx
# Hashed static assets: cache for a year, never revalidate
location /static/ {
    add_header Cache-Control "public, max-age=31536000, immutable";
}

# HTML: browsers revalidate, CDN caches for 5 min and may serve stale during refresh/errors
location / {
    add_header Cache-Control "public, max-age=0, s-maxage=300, stale-while-revalidate=60, stale-if-error=600";
}

# API with per-user data: never cache in shared caches
location /api/me {
    add_header Cache-Control "private, no-store";
}
```

### 6.3 Generating a signed URL (Python)

```python
import hmac, hashlib, base64, time
from urllib.parse import quote

SECRET = b"rotate-me"

def sign(path: str, ttl_s: int = 300) -> str:
    exp = int(time.time()) + ttl_s
    msg = f"{path}:{exp}".encode()
    sig = base64.urlsafe_b64encode(hmac.new(SECRET, msg, hashlib.sha256).digest()).decode().rstrip("=")
    return f"https://cdn.example.com{quote(path)}?exp={exp}&sig={sig}"

def verify(path: str, exp: int, sig: str) -> bool:
    if exp < time.time():
        return False
    msg = f"{path}:{exp}".encode()
    good = base64.urlsafe_b64encode(hmac.new(SECRET, msg, hashlib.sha256).digest()).decode().rstrip("=")
    return hmac.compare_digest(good, sig)       # constant-time compare

print(sign("/video/42/seg001.ts"))
```

### 6.4 Testing what the CDN is doing

```bash
curl -sI https://example.com/static/app.9c2f.js | egrep -i 'cache-control|age|etag|x-cache|cf-cache-status|via'
# Age: >0 and x-cache: HIT  => served from cache
```

## 7. Trade-offs & decision guide

| Decision | Option A | Option B | Choose A when | Choose B when |
|---|---|---|---|---|
| Content loading | Pull | Push | Lots of objects, long tail, frequent change | Few huge predictable assets, launch-day spikes, no reliable origin |
| Invalidation | Hashed URLs | Purge APIs | Static assets, build pipelines | Editorial content, price changes needing near-instant freshness |
| TTL | Long | Short + SWR | Immutable assets | Mutable content where freshness matters |
| Cache layers | Edge only | Edge + shield | Small origin load | Large global footprint; protects origin from N-PoP miss amplification |
| CDN vendors | Single | Multi-CDN | Simplicity | Regional performance gaps, vendor-outage resilience, negotiation leverage |
| Dynamic content | Bypass CDN | Edge-cache short TTL / edge compute | Highly personalised | Same response for many users (e.g. trending list, 5 s TTL) |
| Own CDN | Third-party | Build (Open Connect-style) | Normal scale | Egress cost dominates and you have ISP-level scale |

## 8. Common pitfalls & anti-patterns

- ❌ **Caching personalised content** (cookies/Authorization) in a shared cache → data leak. Use `private`/`no-store` or key on user context carefully.
- ❌ **`Vary: Cookie` or high-cardinality query strings** (tracking params) in the cache key → hit ratio collapses. Normalise/ignore irrelevant params.
- ❌ **Mutable URLs with long TTL** (`/app.js` cached 1 year) → users stuck on old code.
- ❌ **Mass purge without protection** → origin stampede; use request collapsing, shield tier, and staged purges.
- ❌ **Origin directly reachable**, bypassing CDN (and its WAF/DDoS protection).
- ❌ **Ignoring the cost of misses** for long-tail content: each distinct edge pays a miss, so a global footprint can hurt hit ratio for cold objects (a shield tier helps).
- ❌ **Caching error responses** (500s) for long; set short negative TTLs.
- ⚠️ **Range requests & large files:** ensure CDN supports byte-range caching or "slice" mode; otherwise it fetches whole files for small ranges.
- ⚠️ **Cookies on static domains** inflate every request and defeat caching; use a cookieless asset domain.
- ⚠️ **Clock skew & `Age`**: understand that `Age` plus `max-age` decides freshness; a double-cache (CDN + browser) can double staleness.

## 9. Interview question bank

| # | Question | Level | Where it shows up | What a strong answer covers |
|---|---|---|---|---|
| 1 | What is a CDN and what problems does it solve? | Beginner | Any media/static design | Latency (RTT), origin offload, availability, DDoS absorption |
| 2 | Push vs pull CDN — differences and when to use each? | Beginner | Roadmap node | Lazy fetch vs pre-upload; first-hit penalty; ops burden; examples |
| 3 | How does a user get routed to the nearest edge? | Intermediate | CDN internals | DNS CNAME mapping, ECS, anycast, health/load awareness |
| 4 | How do you invalidate content on a CDN? | Intermediate | Deployments | Hashed URLs, TTL+SWR, tag purge, wildcard risks |
| 5 | What is a cache key and why does it matter? | Intermediate | Hit-ratio debugging | URL normalisation, Vary, query params, cookies |
| 6 | How would you stop a viral object from overloading the origin? | Advanced | Thundering herd | Request coalescing, shield tier, stale-while-revalidate, pre-warm |
| 7 | What's a CDN hit ratio and how would you improve it? | Intermediate | Performance tuning | Normalise keys, longer TTLs, shield, remove Vary, bigger cache, tiered storage |
| 8 | Which content should *not* be cached on a CDN? | Beginner | Pitfalls | Personalised, auth, POSTs, secrets; or key them correctly |
| 9 | How do you serve private/paid video through a CDN? | Intermediate | Streaming/DRM | Signed URLs/cookies, short expiry, origin lock-down, DRM, token binding |
| 10 | Design a CDN (high-level). | Advanced | Case study 32 | PoPs, routing, cache hierarchy, eviction, purge propagation, origin shield, monitoring |
| 11 | How does a CDN help with HTTPS and DDoS? | Intermediate | Security | TLS termination at edge, absorb L3/L4/L7 floods, WAF, rate-limit, hide origin IP |
| 12 | How do you deploy a new JS bundle without breaking users? | Intermediate | Frontend infra | Hashed filenames, keep old assets for N days, HTML short TTL, atomic switch |
| 13 | How does adaptive-bitrate streaming interact with a CDN? | Advanced | Video design | Segments as cacheable objects, manifests TTL, ABR ladder, pre-positioning, cache churn |
| 14 | What are the costs of a CDN and how would you estimate them? | Intermediate | Capacity | Egress GB × price, requests, origin egress saved, purge/log costs |
| 15 | Can a CDN cache API responses? How? | Intermediate | API design | GET only, short TTL, `s-maxage`, key on params, SWR; avoid per-user |
| 16 | A purge didn't take effect everywhere. Why? | Advanced | Ops scenario | Propagation delay, browser cache, multiple layers (shield, ISP, service worker), `Vary` variants |
| 17 | What is a mid-tier/shield cache and what's the trade-off? | Advanced | Scalability | Fewer origin fetches vs extra hop latency on miss and a possible bottleneck |
| 18 | When would you build your own CDN or use multi-CDN? | Advanced | Strategy | Scale, cost, performance variance, failover with DNS steering / real-user monitoring |

## 10. Worked answers

### Q: Push vs pull CDN — how do you choose, and what do you do in practice?

**Model answer**

*Definitions.* **Pull**: the CDN lazily fetches from your origin on a cache miss and caches according to TTL. **Push**: you proactively upload/replicate content to the CDN's storage; the edge serves it without ever contacting your origin.

*Decision factors.*

| Factor | Points to pull | Points to push |
|---|---|---|
| Catalog size | Huge, long-tail (images, product pages) | Small/medium, known set |
| Change rate | Frequent small changes | Rare, versioned releases |
| Traffic shape | Organic | Spiky, scheduled (game patch, movie premiere) |
| Origin capacity | Can survive cold-start misses | Fragile/slow origin or very large files |
| Team effort | Want minimal ops | OK to own upload pipeline |

*In practice* most teams use **pull with good headers** (the default for 90% of websites), then add **pre-warming** (script requests to selected edges or use the CDN's prefetch API) for launches, and **push** for software distribution / video libraries where objects are immutable and large. Netflix's Open Connect effectively *pre-fills* appliances nightly with predicted-popular titles — push-style distribution with demand-driven placement.

*Numbers.* A 4 GB game patch to 5 M users in 24 h = 20 PB. With pull and cold edges, the first requester at each PoP triggers a 4 GB origin fetch (×~300 PoPs = ~1.2 TB total from origin with a shield → just 4 GB if a shield tier collapses misses). Pushing pre-fills one copy per region before launch and avoids launch-hour origin spikes.

**Follow-ups**
- *What's the downside of push?* Storage cost for cold content, operational tooling, risk of serving old version if a push fails partially.
- *How do you handle a hot new object in pull mode?* Request coalescing + shield + SWR; or pre-warm.
- *Which one is S3 + CloudFront?* CloudFront pulls from S3 as origin; the S3 upload is a push *to your origin*, not to the CDN.

### Q: You ship a front-end change. How do you make sure every user gets it quickly but you don't break users mid-session?

**Model answer**

1. **Fingerprint** every static asset by content hash (`main.4ab91c.js`). Serve with `Cache-Control: public, max-age=31536000, immutable`. Because the URL changes with content, there's nothing to invalidate.
2. The **HTML entry point** is the only mutable file; give it `max-age=0, s-maxage=60, stale-while-revalidate` (or no CDN caching) so users/CDN pick up the new references quickly.
3. **Keep old asset versions deployed** for ≥ the longest page lifetime/cached HTML (e.g. 7 days). Otherwise a user holding old HTML requests `main.old.js` → 404 → broken page. This is the classic "chunk load error" after deploys.
4. **Atomic switch**: upload all new assets first, *then* flip the HTML. Never the other way round.
5. **Rollback** = redeploy the previous HTML (assets still there).
6. Purge only the HTML URL(s) if you can't wait for TTL; avoid wildcard purges.
7. Monitor: 404 rate on `/static/`, JS error rate, CDN hit ratio, `Age` header.

**Follow-ups**
- *Service workers?* They add another cache; version the SW and implement "update available" flows.
- *API compatibility?* Old clients still run against new API → [versioning](04-rpc-grpc-rest-graphql.md#api-versioning) and backward-compatible changes.
- *Why not set a 5-minute TTL on JS and call it a day?* Mixed versions (HTML new, JS old or vice versa) during the window; less caching efficiency.

### Q: Design the caching/delivery path for a video platform at a high level. What does the CDN do and what goes wrong?

**Model answer**

- **Pipeline:** upload → transcode to an ABR ladder (e.g. 240p–4K) → package into 2–6 s **HLS/DASH segments** + manifest → store in object storage (origin).
- **Delivery:** player fetches the manifest, then segments via CDN (`GET /v/123/720p/seg0042.m4s`). Each segment is immutable → `max-age` of days+, perfect for cache. Manifests for VOD are also immutable per version; live manifests have ~1–2 s TTLs.
- **Tiers:** edge → regional shield → origin storage. Popular titles live in edge RAM/SSD; long-tail is served from the shield/origin. A 95%+ byte hit ratio is achievable for popular content, much lower for long tail (hence tiering and pre-positioning of predicted-popular titles at ISPs).
- **Routing:** DNS/anycast to nearest PoP; client-side ABR + multi-CDN failover (switch hostname on repeated 5xx/timeouts).
- **Security:** signed URLs/cookies with short expiry, geo restrictions, DRM for premium; origin only reachable from CDN.
- **What goes wrong:** (1) cold-start/premiere spikes → pre-warm and shield; (2) long-tail churn evicting hot objects → size-aware admission (don't admit one-hit wonders; e.g. bloom-filter doorkeeper); (3) cache-key fragmentation from tokens in query strings → move tokens to cookies/headers or strip from key; (4) live streams: tiny TTLs, request coalescing absolutely mandatory; (5) cost: egress dominates → negotiate, ISP embedding, multi-CDN with cost-based steering.
- **Numbers:** 1080p ≈ 5 Mbps → one hour ≈ 2.25 GB. 1 M concurrent viewers × 5 Mbps = 5 Tbps peak — impossible from a single origin, trivial for a distributed edge.

**Follow-ups**
- *How does the player know which CDN to use?* Server-provided steering manifest / multi-CDN switching based on throughput and error telemetry.
- *How do you keep storage cost under control?* Tiered storage, evicting unpopular renditions, per-title encoding.

## 11. Interviewer's perspective

- **Probing:** do you reach for a CDN reflexively and know what it does *and doesn't* solve (dynamic, personalised, write traffic)? Do you understand cache keys, headers, invalidation?
- 🟢 **Green flags:** immutable hashed URLs; request collapsing and shield tier; TTL/SWR; signed URLs; mentions hit-ratio maths and cost; knows pull vs push trade-offs without being asked; mentions origin lock-down.
- 🔴 **Red flags:** "CDN makes everything faster" (including writes); no invalidation story; caches authenticated pages; treats the CDN as a database; doesn't consider origin overload on miss storms.
- **Follow-up chain:** *What do you cache?* → *For how long?* → *How do you update it?* → *What if 1 M users request a just-purged object?* → *How do you protect paid content?* → *What if the CDN fails?* (multi-CDN, DNS failover, origin capacity).

## 12. Cheat sheet

1. CDN = edge caches near users → **lower latency, offloaded origin, DDoS shield**.
2. **Pull** = fetch on miss (default). **Push** = you upload ahead (big, static, predictable).
3. **Immutable hashed URLs + 1-year TTL**; HTML short-lived. Avoid purges when you can.
4. **Cache key** pollution (cookies, tracking params, `Vary`) is the #1 hit-ratio killer.
5. **Request coalescing + shield tier** prevent origin stampedes.
6. `s-maxage` = CDN TTL; `private`/`no-store` = never in shared cache; `stale-while-revalidate` smooths refresh.
7. **Signed URLs** protect private content; lock origin to CDN.
8. Routing = **DNS mapping or anycast**; failover via multi-CDN + health checks.
9. Hit-ratio math: origin traffic = total × (1 − CHR).

## 13. Further reading

- Cloudflare — [What is a CDN?](https://www.cloudflare.com/learning/cdn/what-is-a-cdn/)
- MDN — [HTTP caching](https://developer.mozilla.org/en-US/docs/Web/HTTP/Caching)
- [RFC 9111 — HTTP Caching](https://www.rfc-editor.org/rfc/rfc9111) and [RFC 5861 — stale-while-revalidate / stale-if-error](https://www.rfc-editor.org/rfc/rfc5861)
- Netflix — [Open Connect overview](https://openconnect.netflix.com/en/)
- [System Design Primer — CDN](https://github.com/donnemartin/system-design-primer#content-delivery-network)
- Related: [DNS](01-domain-name-system.md) · [HTTP/TCP/UDP](03-http-tcp-udp.md) · [Caching layers](../06-caching/01-caching-fundamentals-and-layers.md) · [Eviction & invalidation](../06-caching/03-eviction-and-invalidation.md) · [CDN case study](../13-case-studies/32-content-delivery-network.md)
