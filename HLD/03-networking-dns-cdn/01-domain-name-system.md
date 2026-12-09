# Domain Name System (DNS)

> **Roadmap node(s):** DNS · **Level:** Beginner → Intermediate · **Read time:** ~25 min
> **Prerequisites:** [Latency vs throughput](../01-foundations/04-latency-vs-throughput.md), [Back-of-envelope estimation](../01-foundations/05-back-of-envelope-estimation.md)

## 1. TL;DR

- DNS is a **globally distributed, hierarchical, heavily cached database** that maps names (`api.example.com`) to records (mostly IP addresses).
- Resolution walks **root → TLD → authoritative** name servers, but a **recursive resolver** (ISP, 8.8.8.8, 1.1.1.1) does the walking and **caches** answers for the record's **TTL**.
- **TTL is the central trade-off:** low TTL = faster failover / migration but more query load and latency; high TTL = cheap and fast but slow to change.
- DNS is also a **traffic-steering tool**: round-robin A records, weighted / latency-based / geo routing, health-checked failover, and **anycast** for the DNS servers themselves.
- DNS is **eventually consistent by design** and not a precise load balancer — clients and resolvers cache, so you cannot drain a server "instantly" via DNS.
- Almost every large outage story includes DNS somewhere (expired domain, bad config push, resolver overload) — treat it as critical infrastructure.

## 2. Why this matters in interviews

- It is the **first hop** of every "what happens when you type a URL" answer ([03](03-http-tcp-udp.md#what-happens-when-you-type-a-url)).
- In global designs (chat, video, e-commerce) you are expected to say *how users reach the nearest region*: **GeoDNS / latency-based routing / anycast**, then a regional [load balancer](../04-load-balancing-and-app-layer/01-load-balancers.md).
- Failover questions ("region goes down — now what?") hinge on **TTL, health checks and DNS caching behaviour**.
- Interviewers want to hear: *DNS is cached at many layers, so failover is minutes not seconds; DNS-based LB is coarse; use it only for the outer layer.*

## 3. Core concepts (from first principles)

**Analogy:** DNS is the phone book of the internet — but instead of one book, it is a hierarchy of books, and every office keeps a photocopy of the pages it looked up recently (cache) which expire after a set time (TTL).

### 3.1 The namespace is a tree

```
                       . (root)
          ┌──────────────┼──────────────┐
         com            org            in ...        <- TLDs
          │
       example                                       <- registered domain
       ┌───┴────┐
      www      api                                   <- hostnames / subdomains
```

`www.example.com.` is read right-to-left: root → `com` → `example` → `www`. The trailing dot is the root.

### 3.2 Who are the players?

| Role | What it does | Examples |
|---|---|---|
| **Stub resolver** | Tiny client library in your OS/browser; asks one recursive resolver | `getaddrinfo()`, browser's built-in resolver |
| **Recursive resolver** (a.k.a. caching resolver) | Does the full lookup on your behalf and caches results | ISP resolver, Google 8.8.8.8, Cloudflare 1.1.1.1 |
| **Root name servers** | Know who runs each TLD. 13 logical addresses (a–m), run as hundreds of anycast instances | operated by multiple organisations |
| **TLD name servers** | Know the authoritative servers for each domain under the TLD | `.com`, `.org`, `.io`, country codes |
| **Authoritative name server** | Holds the real records for a zone; answers definitively | Route 53, Cloudflare DNS, Azure DNS, self-hosted BIND/PowerDNS |
| **Registrar / registry** | Sells and records domain ownership; sets the **NS** records at the TLD | GoDaddy, Namecheap, Verisign (registry for `.com`) |

### 3.3 Record types you must know

| Type | Purpose | Example |
|---|---|---|
| **A** | Name → IPv4 | `api.example.com. 300 IN A 203.0.113.10` |
| **AAAA** | Name → IPv6 | `... AAAA 2001:db8::10` |
| **CNAME** | Alias to another *name* (cannot coexist with other records at the same name, so not allowed at the zone apex) | `www → example.cdn.net.` |
| **NS** | Delegates a zone to name servers | `example.com. NS ns1.dnsprovider.com.` |
| **MX** | Mail servers with priority | `10 mail.example.com.` |
| **TXT** | Arbitrary text: SPF, DKIM, domain verification | `"v=spf1 include:..."` |
| **SRV** | Host + port for a service (used by service discovery, SIP, Kubernetes headless services) | `_grpc._tcp.svc → host:port, priority, weight` |
| **PTR** | Reverse lookup, IP → name | used for mail reputation, logs |
| **SOA** | Zone metadata: serial, refresh, **negative-caching TTL** | one per zone |
| **ALIAS / ANAME** (provider-specific) | CNAME-like at the apex; resolved server-side by the DNS provider | Route 53 "Alias", Cloudflare "CNAME flattening" |
| **CAA** | Which CAs may issue certificates for the domain | security hardening |

### 3.4 TTL — the knob that controls everything

Each record carries a **Time To Live** in seconds. Any cache (recursive resolver, OS, browser, even some apps/JVMs) may reuse the answer until the TTL expires.

- **Low TTL (30–60 s):** failover and migrations take effect quickly. Cost: more queries to authoritative servers, a slightly higher average lookup latency, and more exposure to authoritative-server outages (caches expire sooner).
- **High TTL (hours/days):** cheap, fast, resilient to short authoritative outages. Cost: you cannot undo a bad change for hours.
- **Negative caching:** "NXDOMAIN" (name does not exist) answers are cached too, governed by the SOA's minimum/negative TTL. Creating a record right after a failed lookup can look "broken" for a while.
- **Caveat:** some resolvers and clients **ignore or clamp TTLs** (e.g. enforce minimum floors, or Java's historical infinite caching of successful lookups when a security manager is installed). Plan failover assuming *some* clients lag well beyond your TTL.

💡 **Migration recipe:** lower TTL to 60 s *at least one old-TTL ago* → change the record → watch traffic move → raise TTL again.

## 4. How it works

### 4.1 Recursive resolution (cold cache)

```mermaid
sequenceDiagram
    participant C as Client (stub)
    participant R as Recursive Resolver
    participant Root as Root NS
    participant TLD as .com TLD NS
    participant Auth as Authoritative NS (example.com)

    C->>R: A www.example.com ?
    Note over R: Cache miss
    R->>Root: A www.example.com ?
    Root-->>R: Referral: ask .com TLD servers (NS + glue)
    R->>TLD: A www.example.com ?
    TLD-->>R: Referral: ask ns1.example-dns.net
    R->>Auth: A www.example.com ?
    Auth-->>R: A 203.0.113.10 (TTL 300)
    R-->>C: 203.0.113.10
    Note over R: Cached for 300 s (also NS records cached longer)
```

In practice most lookups are **cache hits** at the resolver (and the OS/browser cache before it), so the full walk happens rarely; root/TLD NS records are cached for long TTLs (often a day or two).

### 4.2 Iterative vs recursive

- **Recursive query:** client says "give me the final answer" (stub → resolver).
- **Iterative query:** server replies with "I don't know, but ask them" referrals (resolver → root/TLD/authoritative).

### 4.3 Transport and security

- DNS uses **UDP port 53** by default (small, one round trip), falling back to **TCP 53** for large responses (truncated flag, zone transfers, DNSSEC-heavy answers). Modern deployments also support **DNS over TLS (DoT, 853)** and **DNS over HTTPS (DoH)** to hide queries from on-path observers.
- **DNSSEC** adds signatures so a resolver can verify answers came from the zone owner (protects against cache poisoning/spoofing). It signs data; it does **not** encrypt it.
- **EDNS Client Subnet (ECS):** lets public resolvers pass a truncated client IP prefix to authoritative servers so GeoDNS can pick a nearby endpoint (otherwise the authoritative sees only the resolver's location — a classic GeoDNS inaccuracy for users of far-away public resolvers).

### 4.4 DNS as a traffic-steering layer

```mermaid
flowchart TB
    U[User] --> R[Recursive Resolver]
    R --> A["Authoritative DNS<br/>(Route 53 / Cloudflare / Azure DNS)"]
    A -->|"Geo / latency / weighted / failover policy"| E1["Region EU: LB 198.51.100.1"]
    A --> E2["Region US: LB 203.0.113.1"]
    A --> E3["Region APAC: LB 192.0.2.1"]
    E1 --> S1[Servers]
    E2 --> S2[Servers]
    E3 --> S3[Servers]
```

| Technique | How it works | Good for | Limits |
|---|---|---|---|
| **DNS round robin** | Multiple A records for one name; resolver returns them in rotating order | Cheap spreading across a few LBs | No health awareness (unless provider checks), uneven due to caching, clients choose first IP |
| **Weighted routing** | Return record A with probability w₁/(w₁+w₂) | Canary releases, gradual migrations | Granularity is limited by caching and per-resolver aggregation |
| **Latency-based routing** | Provider measures latency from resolver networks to each region | Multi-region active-active | Based on resolver location unless ECS present |
| **GeoDNS / geolocation** | Answer depends on resolver's (or ECS client's) geography | Data-residency rules, localized content | Geo-IP databases are imperfect; VPN/public-resolver skew |
| **Health-checked failover** | Provider probes endpoints; unhealthy records removed from answers | Active-passive DR | Failover time ≈ health-check detection + TTL + client caching |
| **Anycast** | Same IP announced from many locations via BGP; network routes to the "closest" | DNS servers themselves, CDNs, DDoS absorption | Routing instability can split TCP flows; requires BGP/ASN |

⚠️ DNS-based LB is the **outermost, coarsest** layer. Do fine-grained balancing, health checking and draining in a real [load balancer](../04-load-balancing-and-app-layer/01-load-balancers.md).

### 4.5 Anycast vs unicast for DNS servers

Root servers, Cloudflare 1.1.1.1, Google 8.8.8.8 and most big authoritative providers use **anycast**: dozens-to-hundreds of sites announce the same IP; BGP delivers each query to a topologically near site. Benefits: low latency, built-in failover (a dead site withdraws its route), and DDoS dilution across sites. DNS is a perfect fit for anycast because most queries are single stateless UDP packets.

## 5. Real-world examples

- **Root servers:** 13 named root server identities (a.root-servers.net … m.root-servers.net), but **well over a thousand anycast instances** worldwide — see [root-servers.org](https://root-servers.org/).
- **Amazon Route 53** offers simple, weighted, latency, geolocation, geoproximity, multi-value and failover routing policies, with health checks and "alias" records at the zone apex ([docs](https://docs.aws.amazon.com/Route53/latest/DeveloperGuide/routing-policy.html)).
- **Cloudflare 1.1.1.1** and **Google Public DNS** are anycast recursive resolvers; both support DoH/DoT.
- **Dyn (2016):** a DDoS attack against managed DNS provider Dyn made many popular sites unreachable for hours — a textbook *"DNS provider as single point of failure"* lesson. Mitigation: use **multiple DNS providers** (multi-provider NS sets).
- **Facebook outage (Oct 2021):** a backbone configuration change made their authoritative DNS servers withdraw BGP routes, so `facebook.com` couldn't be resolved at all; well documented in [Cloudflare's write-up](https://blog.cloudflare.com/october-2021-facebook-outage/) and Facebook's own post-mortem.
- **Kubernetes** uses cluster DNS (CoreDNS) so `my-svc.my-ns.svc.cluster.local` resolves to a virtual IP, or to pod IPs for headless services — a form of [service discovery](../04-load-balancing-and-app-layer/04-microservices-and-service-discovery.md).

## 6. Hands-on example

### 6.1 Inspect resolution with `dig`

```bash
# What the resolver returns (with TTL counting down on repeated runs)
dig www.example.com A +noall +answer

# Walk the hierarchy yourself, root -> TLD -> authoritative
dig +trace www.example.com

# Ask a specific authoritative server directly (bypasses resolver caches)
dig @ns1.example-dns.net www.example.com A +norecurse

# Check what the TTL is on each query; run twice to watch it decrease
dig api.github.com +noall +answer +ttlid

# Reverse lookup
dig -x 8.8.8.8 +short
```

### 6.2 Zone file snippet

```text
$TTL 300
@       IN SOA ns1.example-dns.net. admin.example.com. (
            2026112901 ; serial
            3600       ; refresh
            600        ; retry
            1209600    ; expire
            60 )       ; negative-cache TTL

@       IN NS   ns1.example-dns.net.
@       IN NS   ns2.example-dns.net.
@       IN A    203.0.113.10
www     IN CNAME example.com.
api     60 IN A 198.51.100.7
api     60 IN A 198.51.100.8       ; simple DNS round robin
_sip._tcp IN SRV 10 60 5060 sip1.example.com.
@       IN CAA  0 issue "letsencrypt.org"
```

### 6.3 Back-of-envelope: DNS failover time

```
Health-check interval:        10 s
Failures needed to mark down:  3     -> detection ≈ 30 s
Record TTL:                    60 s  -> caches may serve stale up to 60 s
Resolver/OS/browser stickiness: +0–60 s (clients that ignore TTL: much longer)

Worst-case time-to-mostly-recovered ≈ 30 + 60 + ~60 = ~2.5 min
Tail clients (ignore TTL): 5–30+ min
=> DNS failover supports "minutes" RTO, not "seconds".
```

### 6.4 Python: resolve and see all addresses

```python
import socket

# Returns every address a name resolves to (IPv4 + IPv6); apps usually try them in order.
for family, _, _, _, sockaddr in socket.getaddrinfo("example.com", 443, proto=socket.IPPROTO_TCP):
    print(family.name, sockaddr[0])
```

Client behaviour matters: libraries that keep only the first IP or resolve once at startup defeat DNS round robin and failover. **Re-resolve periodically** and honour TTL in long-lived clients (JVM `networkaddress.cache.ttl`, Go/Node connection pools, gRPC resolver refresh).

## 7. Trade-offs & decision guide

| Decision | Option A | Option B | Choose A when | Choose B when |
|---|---|---|---|---|
| TTL | Low (30–60 s) | High (1 h+) | Failover/migrations expected; DNS-based traffic steering | Stable endpoints; want resilience against authoritative outages |
| Failover mechanism | DNS health-checked failover | Anycast / floating IP / LB | RTO of minutes is acceptable; cheap DR | Need seconds-level failover; stateful flows |
| Geo steering | GeoDNS | Anycast (CDN/edge) | Few regions, need residency control | Many PoPs, want network-level proximity and DDoS absorption |
| DNS provider | Single | Multiple (secondary provider) | Low criticality | Revenue-critical; provider outage unacceptable |
| Service discovery | DNS (SRV/headless) | Registry (Consul/etcd) / mesh | Simple, language-agnostic, tolerant of staleness | Need fast updates, health, metadata, client-side LB |
| Apex alias | CNAME (not allowed at apex) | ALIAS/ANAME/flattening | Subdomains (`www`) | Root domain pointing to a CDN/LB hostname |

## 8. Common pitfalls & anti-patterns

- ❌ **Using DNS as a precise load balancer.** Caching makes distribution uneven and draining impossible.
- ❌ **Long TTL right before a migration.** You can't pull traffic back for hours.
- ❌ **Too-low TTL everywhere.** Multiplies query volume and makes you fragile to authoritative outages.
- ❌ **Single DNS provider** for a critical domain. Consider a secondary provider.
- ❌ **Hard-coding IPs** in clients/config; or resolving once at startup and never again.
- ❌ **CNAME at the zone apex** (illegal with other apex records like NS/SOA/MX); use ALIAS/flattening.
- ❌ **Forgetting domain/cert expiry** and registrar locks; domain expiry is a surprisingly common outage cause.
- ❌ **Split-horizon mistakes:** internal and external views returning inconsistent answers.
- ❌ **Assuming GeoDNS is perfect**; public resolvers without ECS mislocate users.
- ⚠️ **Dangling CNAMEs** pointing at deprovisioned cloud resources → subdomain takeover risk.
- ⚠️ **Large DNS answers** (many records + DNSSEC) cause UDP fragmentation/TCP fallback.

## 9. Interview question bank

| # | Question | Level | Where it shows up | What a strong answer covers |
|---|---|---|---|---|
| 1 | What is DNS and why do we need it? | Beginner | Opening of most network questions | Name→IP mapping, hierarchy, caching, decoupling names from IPs so servers can move |
| 2 | Walk me through resolving `www.example.com`. | Beginner | "Type a URL" | Stub → recursive → root → TLD → authoritative; caches at browser/OS/resolver; TTL |
| 3 | A vs CNAME vs ALIAS? Why can't apex be a CNAME? | Intermediate | CDN/LB setup | CNAME = alias to a name; exclusive at a name; apex has SOA/NS; ALIAS/flattening workaround |
| 4 | What is TTL and how do you choose it? | Beginner | Failover, migrations | Trade-off of freshness vs load; pre-lowering TTL; resolvers that ignore TTL |
| 5 | Recursive vs authoritative server? | Beginner | Definitions | Roles, who caches, who owns data |
| 6 | How does DNS-based load balancing work and what are its limits? | Intermediate | Global LB | Multiple A records, weighted/latency; caching skew, no draining, no health unless provider checks |
| 7 | How would you route users to the nearest region? | Intermediate | Multi-region designs | GeoDNS/latency routing, ECS caveat, anycast alternative, then regional LB |
| 8 | Your primary region fails. How fast can DNS fail over? | Advanced | DR/availability | Detection + TTL + client caching; ~minutes; compare to anycast/GSLB; pre-warmed standby |
| 9 | What is anycast and why is it used for DNS and CDNs? | Intermediate | Edge design | Same IP many sites, BGP shortest path, DDoS dilution, failure handling, TCP flow caveats |
| 10 | What is DNS cache poisoning and how is it mitigated? | Advanced | Security | Forged responses; source-port & TXID randomisation, DNSSEC, DoT/DoH, 0x20 encoding |
| 11 | DNS uses UDP or TCP? | Beginner | Protocol trivia | UDP 53 default; TCP for large/zone transfer/DoT; EDNS0 raises UDP size |
| 12 | How does Kubernetes / service discovery use DNS? | Intermediate | Microservices | CoreDNS, ClusterIP vs headless, SRV, TTL/staleness issues |
| 13 | How would you migrate a domain to a new datacenter with zero downtime? | Advanced | Ops scenario | Lower TTL early, dual-run, weighted shift, monitor old IP traffic, keep old stack until tail drains |
| 14 | What is negative caching? | Intermediate | Debugging | NXDOMAIN cached per SOA; why newly created records appear "missing" |
| 15 | How do you make DNS itself highly available? | Advanced | Reliability | Multiple NS, anycast, multi-provider, DNSSEC key mgmt, monitoring, registrar lock |
| 16 | What is EDNS Client Subnet and what's the privacy trade-off? | Advanced | CDN/GeoDNS | Better geo answers vs leaking client prefix to authoritative servers |
| 17 | How would DNS play into a CDN request path? | Intermediate | CDN design | CNAME to CDN hostname, CDN's DNS returns nearby edge via anycast or geo/latency mapping |
| 18 | What happens if DNS is down but you have the IP? | Beginner | Debugging | Direct IP works; Host/SNI issues for virtual hosting & TLS; cached entries survive briefly |

## 10. Worked answers

### Q: Walk me through what happens when a client resolves `www.example.com`, cold and warm.

**Model answer**

1. **Application/OS cache.** Browser checks its internal cache (typically up to ~1 min for the browser cache, depending on browser), then the OS cache and `/etc/hosts`.
2. **Stub → recursive resolver.** OS sends a UDP/53 query (or DoH/DoT) to the configured resolver (ISP, corporate, 1.1.1.1).
3. **Resolver cache.** If it has an unexpired answer, it returns immediately (**warm path**, typically 1–20 ms depending on proximity).
4. **Cold path.** The resolver asks a **root** server (usually already knows the TLD NS from cache) → receives a referral to **.com** servers → asks them → receives a referral to **example.com's authoritative** servers (NS + glue if the NS names are inside the zone) → asks them → gets an **A/AAAA** record with TTL (say 300 s).
5. **Caching and return.** Resolver caches the answer (and referrals) and returns it. If a CNAME is encountered (e.g. `www → d123.cdn.net`), the resolver restarts resolution for the target name — CDN's authoritative servers may return a **different IP depending on resolver location**.
6. The client then opens a TCP/QUIC connection to that IP ([03](03-http-tcp-udp.md)).

**Numbers to give:** cold full walk ≈ 3 sequential round trips (~50–200 ms globally, worse with retries); warm ≈ one local RTT. This is why DNS prefetch (`<link rel="dns-prefetch">`) and keeping hostnames per page low matters.

**Follow-ups**
- *Why do we need glue records?* If `example.com`'s NS is `ns1.example.com`, you'd need to resolve example.com to find its name server — circular. The TLD supplies the NS's IP as glue.
- *What if the first authoritative NS is down?* Resolver retries other NS records; that's why you list ≥2 NS on separate networks/providers.
- *Is the root queried every time?* No — TLD NS sets are cached for long TTLs, so roots see a small fraction of traffic.

### Q: Your service is active in two regions. How do you send users to the nearest region and fail over when one dies?

**Model answer**

*Steering:* Put the public hostname (`api.example.com`) on a **DNS provider with latency-based or geolocation routing** (Route 53, Cloudflare, NS1, Azure Traffic Manager). Each region exposes a regional [load balancer](../04-load-balancing-and-app-layer/01-load-balancers.md) VIP. The provider returns the lowest-latency healthy region based on the resolver's (or ECS) location. Alternatively use **anycast** (global accelerator style): announce one IP from edge PoPs; TCP terminates at the nearest PoP which forwards over the provider's backbone — faster failover (no DNS caching) and better for TCP.

*Failover:* Configure **health checks** (HTTP /healthz from multiple vantage points) tied to records. On failure, the unhealthy region's records are withdrawn.

*Timing math:* with 10 s checks × 3 failures = 30 s detection, TTL 60 s, plus client caching: ~2–3 min to mostly recover, long tail beyond. If the RTO is tighter than that, add anycast/global accelerator or client-side retry to a secondary endpoint (e.g. mobile SDK with multiple hostnames).

*Data considerations:* routing users to region B only helps if B has their data → [replication](../05-databases/03-replication.md) and the [consistency trade-offs](../02-cap-consistency-availability/03-consistency-patterns.md) (async replication = possible data loss = RPO > 0).

*Safety:* avoid failover flapping with hysteresis; test with game days; keep standby capacity warm or autoscale ready ("thundering herd" onto the surviving region — capacity-plan for N+1 regions).

**Follow-ups**
- *Why not just a very low TTL like 1 s?* Many resolvers floor TTLs, query load multiplies, tail clients ignore it, and you lose resilience to authoritative outages.
- *Sticky sessions across regions?* Prefer stateless services plus region-local sessions or a global session store; see [horizontal scaling](../04-load-balancing-and-app-layer/03-horizontal-scaling.md).
- *Users of a public resolver in another country?* ECS or anycast fixes it; otherwise they get a suboptimal region.

### Q: Why do outages caused by DNS tend to be so long and wide, and how would you design to limit the blast radius?

**Model answer**

DNS is **a dependency of everything** (including your own monitoring and deployment tooling) and is **cached with TTLs you can't recall**. Failure modes:

1. **Authoritative unavailable** (DDoS, bad config, withdrawn routes): caches survive for the TTL, then everything fails — the outage "arrives" after one TTL and persists after you fix it for another TTL (negative caching and retries make it longer).
2. **Bad record published** (wrong IP, deleted record): propagates quickly to the authoritative but lingers in caches for the TTL.
3. **Expired domain/certs/DNSSEC signatures**: hard failures with no fallback.
4. **Resolver overload:** retry storms when authoritative is slow (every client retries, increasing load).

Mitigations: **multi-provider authoritative DNS** (same zone signed/served by two vendors via zone transfer or API sync), **anycast**, **sensible TTLs** (e.g. 60–300 s for dynamic records, hours for static), **change management** (staged rollout, validation/linting, automatic rollback, canary zones), **registrar lock + auto-renew + expiry monitoring**, **out-of-band access** to critical systems that doesn't depend on your own DNS, **serve-stale** (RFC 8767) on resolvers, and client-side **IP fallbacks/cached last-known-good** for mobile apps.

**Follow-ups**
- *Can you cache DNS in your app safely?* Yes — respect TTL, keep last-known-good for N hours on resolution failure, and re-resolve in the background.
- *DNSSEC would have prevented the Facebook outage?* No — that was availability (routes withdrawn), not integrity.

### Q: Explain GeoDNS vs anycast and when you'd choose each.

**Model answer**

| Aspect | GeoDNS / latency routing | Anycast |
|---|---|---|
| Where the decision happens | In DNS answer (application layer) | In BGP routing (network layer) |
| Granularity | Per resolver (or ECS prefix) | Per packet/flow, per network path |
| Failover speed | DNS TTL + health checks (minutes) | Route withdrawal (seconds to tens of seconds) |
| Stateful TCP | Stable: client keeps the chosen IP | Flows may break if routes shift mid-connection (mitigated by short flows / QUIC / consistent routing) |
| Control | Fine: you choose region per country, weights, legal restrictions | Coarse: depends on BGP topology |
| Requirements | A DNS provider | Own ASN/IP space or a provider (Cloudflare, AWS Global Accelerator, Azure Front Door) |

Choose **GeoDNS** for a few regions, data-residency needs, simple setup. Choose **anycast** for global edge/CDN, DNS servers, DDoS resilience, fast failover. Many production systems **combine** them: anycast DNS servers → geo/latency answers → regional anycast/LB VIPs.

**Follow-ups**
- *How does anycast handle TCP?* Most connections are short and BGP paths are stable; providers use connection-aware ECMP or terminate at the edge so shifting only affects new connections.

## 11. Interviewer's perspective

- **What they're probing:** Do you understand layered caching and eventual consistency in a real system? Can you reason quantitatively about failover time? Do you know DNS isn't a load balancer?
- 🟢 **Green flags:** mentions TTL trade-offs with numbers; knows recursive vs authoritative; knows caching exists at browser/OS/resolver/ISP; proposes anycast/multi-provider for criticality; discusses ECS and GeoDNS limitations; asks about RTO.
- 🔴 **Red flags:** "DNS will instantly switch users"; thinks DNS round robin provides health checks; confuses DNS with CDN; hard-coded IPs; no idea what happens if the DNS provider is down.
- **Typical follow-up chain:** *How does a browser find the server?* → *What's TTL?* → *How do you fail over a region?* → *Why was it slow?* → *What if your DNS provider is DDoS'd?* → *How would you do canary routing via DNS?* (weighted records, small %, monitor, ramp).

## 12. Cheat sheet

1. Resolution path: **stub → recursive → root → TLD → authoritative**; most answers come from cache.
2. **TTL = how long anyone may cache.** You can't recall it. Lower it *before* a migration.
3. **A/AAAA** = IPs, **CNAME** = alias to a name (not at apex), **NS** = delegation, **MX** = mail, **TXT** = metadata, **SRV** = host+port.
4. DNS is **UDP/53** first, **TCP/53** for big answers; **DoT/DoH** encrypt; **DNSSEC** signs (not encrypts).
5. DNS load balancing is **coarse and eventually consistent**; real balancing happens in the L4/L7 LB.
6. Failover time ≈ **health-check detection + TTL + client stickiness** → minutes.
7. **Anycast** = same IP from many sites; used by roots, public resolvers, CDNs.
8. Use **two DNS providers** and monitor domain/cert expiry for critical domains.
9. **ECS** improves geo-accuracy but leaks client subnet info.

## 13. Further reading

- Cloudflare Learning Center — [What is DNS?](https://www.cloudflare.com/learning/dns/what-is-dns/)
- [RFC 1034](https://www.rfc-editor.org/rfc/rfc1034) and [RFC 1035](https://www.rfc-editor.org/rfc/rfc1035) — DNS concepts and implementation
- [RFC 8767](https://www.rfc-editor.org/rfc/rfc8767) — Serving stale data to improve DNS resiliency
- AWS — [Route 53 routing policies](https://docs.aws.amazon.com/Route53/latest/DeveloperGuide/routing-policy.html)
- [System Design Primer — DNS](https://github.com/donnemartin/system-design-primer#domain-name-system)
- Related: [CDNs](02-content-delivery-networks.md) · [HTTP/TCP/UDP](03-http-tcp-udp.md) · [Load balancers](../04-load-balancing-and-app-layer/01-load-balancers.md) · [Availability patterns](../02-cap-consistency-availability/04-availability-patterns.md)
