# Design a Web Crawler (Googlebot-style)

> **Difficulty:** Medium–Hard · **Frequently reported at:** Google, Microsoft (Bing), Amazon, Meta, Apple, Databricks, Anthropic/OpenAI-style data teams (a primer classic: "Design a web crawler"; very common as a staff-level "design Googlebot / LLM data crawler" question) · **Time budget:** 45–60 min
> **Roadmap topics exercised:** [Message queues](../07-asynchronism/01-message-queues.md) · [Kafka](../07-asynchronism/05-kafka-and-event-streaming.md) · [Back pressure](../07-asynchronism/03-back-pressure.md) · [DNS](../03-networking-dns-cdn/01-domain-name-system.md) · [Sharding](../05-databases/04-sharding-and-partitioning.md) · [Probabilistic data structures (Bloom filter, SimHash)](../12-distributed-systems-advanced/04-probabilistic-data-structures.md) · [Rate limiting](03-rate-limiter.md)
> **Related:** [Search engine](27-search-engine.md) (the consumer of crawled pages) · [Object storage](33-object-storage-s3.md) · [Distributed job scheduler](24-distributed-job-scheduler.md)

## 1. Problem statement & clarifying questions

> "Design a web crawler that discovers and downloads web pages (starting from seed URLs) for a search engine / data-mining pipeline."

The deceptively simple loop — *fetch page → extract links → enqueue unseen links* — hides the real problems: **billions of URLs in the frontier**, **politeness** (don't DDoS a small website), **duplicate and near-duplicate content**, **spider traps**, **freshness** (re-crawl at the right cadence), and **robustness** against the awful variety of the real web.

| Group | Question | Assumption |
|---|---|---|
| Purpose | Search indexing, ML training data, price monitoring, archiving? | **General-purpose search-engine crawl** (HTML text primarily) |
| Scale | Pages/month? Total corpus? | **1 B pages/month** (new + re-crawl), corpus ≈ 5 B pages |
| Content | HTML only or images/PDF/video? JS-rendered pages? | HTML + PDFs (text); **JS rendering for a small fraction** via headless browsers |
| Freshness | How fresh? | News: minutes; popular sites: daily; long tail: weeks–months |
| Politeness | Obey robots.txt? Crawl-delay? | **Yes**: robots.txt, per-host rate limits, identifiable User-Agent |
| Dedupe | Exact/near-duplicates? | Both (URL dedupe + content fingerprint) |
| Extensibility | Pluggable processors (PII scrub, language detect, malware)? | Yes: pipeline of modules |
| Fault tolerance | Crawler crash/restart? | Must resume; at-least-once fetch is fine |
| Duration | One-shot or continuous? | **Continuous** |
| Storage | Retention? | Keep raw HTML ~30–90 days + latest parsed version forever |

## 2. Requirements

**Functional**
1. Start from seed URLs; discover links; download pages.
2. Respect `robots.txt`, `Crawl-delay`, `noindex`/`nofollow` meta/header rules, sitemaps.
3. Deduplicate URLs (canonicalisation) and content (exact + near-duplicate).
4. Store raw content + metadata; emit parsed content/links downstream (indexer).
5. Schedule re-crawls by change frequency/importance.
6. Extensible processing pipeline.

**Non-functional**
- **Scalability**: ≥ 400–800 pages/s sustained; horizontally scalable fetchers.
- **Politeness**: never exceed per-host rate limits (default ≤ 1 req/s per host, adaptive).
- **Robustness**: survive malformed HTML, infinite pages, slow servers, huge files, redirects.
- **Fault tolerance & resumability**: durable frontier; no re-seeding after crash.
- **Freshness vs coverage** balance; **efficiency** (don't waste bandwidth on dups).
- **Extensibility** and observability.

## 3. Capacity estimation

- **Fetch rate**: 1 B pages/month ÷ (30 × 86 400 ≈ 2.59 M s) ≈ **386 pages/s** average; design for **~800 pages/s** peak (2×) including re-crawls and retries.
- **Bandwidth**: average HTML ≈ **100 KB** (compressed over the wire ~30 KB, but we count decompressed storage). 386 × 100 KB ≈ **38.6 MB/s ≈ 310 Mbit/s** (peak ~620 Mbit/s). If we also fetch embedded resources (images) multiply by ~10–20× — we do **not** (out of scope).
- **Storage (raw HTML)**: 1 B × 100 KB = **100 TB/month**; gzip/zstd (3–5×) → ~**25 TB/month**. Keep 3 months raw = 75 TB compressed, plus latest-version store for the 5 B-page corpus: 5 B × 100 KB / 4 = **125 TB**. Metadata (URL, hash, status, timestamps, ~500 B/URL) for ~30 B known URLs = **15 TB**.
- **Link extraction**: ~50 outlinks/page → 386 × 50 ≈ **19 300 candidate URLs/s** to check against "seen". Most are duplicates (~90 %+) → ~1 900 new URLs/s enter the frontier (≈ 5 B new URLs/month — matches growth of the known URL set).
- **URL-seen set**: 30 B URLs. Exact set of 8-byte hashes = **240 GB** (shardable across 8–16 nodes in RAM/SSD). Bloom filter at 10 bits/URL (1 % FPR) = 30 B × 10 bits = **37.5 GB**; 14 bits/URL for 0.1 % FPR ≈ 52 GB. False positives mean "we skip a new URL we never crawl" — tolerable at 0.1–1 % for general crawl; use exact store (RocksDB) for critical crawls.
- **Fetcher concurrency** (Little's law, [latency vs throughput](../01-foundations/04-latency-vs-throughput.md)): concurrent fetches = rate × latency = 800/s × ~1 s average (DNS + TCP + TLS + download + slow tail) ≈ **800 in-flight connections** ⇒ easily 4–10 async fetcher nodes (each 100–200 concurrent) — but **politeness** is the real limit: 1 req/s/host means ≥ **800 distinct hosts** must be active at any moment. Big sites (1 000 000 pages on one host) at 1 req/s would take 11.5 days → per-host crawl budget & parallelism ≤ N per host for large, robust hosts (Wikipedia-scale) negotiated/adaptive.
- **DNS**: 800 fetches/s but only ~100 K distinct hosts hot at a time; with caching (TTL 1–24 h) < 5 % uncached → ~40 lookups/s, but each uncached resolve is 20–200 ms → a custom async DNS resolver with a large cache is essential (§7.4).
- **CPU for parsing**: ~5–10 ms/page ⇒ 800/s × 8 ms = 6.4 cores. Trivial; JS rendering ~ 2–5 s of CPU per page → keep to ≤ 1–3 % of pages (≈ 8–24 pages/s ⇒ 40–120 cores of headless Chrome).

## 4. API design

Mostly internal, a pipeline of services around queues. There is a small control API:

```http
POST /v1/crawl/seeds        { "urls": ["https://example.com/"], "priority": 8, "depth_limit": 10 }
POST /v1/crawl/recrawl      { "url": "https://news.example.com/a", "reason": "ping" }      # on-demand (ping/sitemap)
GET  /v1/crawl/status?host=example.com   -> { queued, crawled_24h, error_rate, crawl_delay, robots_fetched_at }
PUT  /v1/policy/hosts/{host}             { "max_qps": 2, "allow": true, "render_js": false }  # ops/legal overrides
GET  /v1/pages?url=...&version=latest    -> metadata + pointer to stored content (for downstream consumers)
```

Internal message contracts (Kafka/Protobuf):

```text
FetchTask   { url, canonical_url, host, priority, depth, discovered_from, attempt, not_before_ts }
FetchResult { url, final_url, status, headers, content_ref (object-store key), fetch_ms, ip, fetched_at, etag, last_modified, content_hash, simhash }
ParsedPage  { url, title, text_ref, outlinks[{url, anchor, rel}], lang, canonical_hint, meta_robots }
```
- **User-Agent**: `MyBot/1.0 (+https://example.com/bot)` — documented, with contact and reverse DNS verifiable (what Googlebot does) so site owners can trust/block.
- **Conditional GET**: send `If-None-Match`/`If-Modified-Since` for re-crawls (304 saves bandwidth).

## 5. Data model

| Store | Purpose | Tech | Key / partition |
|---|---|---|---|
| **URL metadata / crawl state** | per-URL: status, last_fetch, next_fetch, etag, content_hash, change_rate, depth, priority | Wide-column (Cassandra/Bigtable) or RocksDB-sharded | `host_hash` (partition) + `url` (clustering) — keeps a host's URLs together for locality, frontier scans and politeness |
| **Frontier** | URLs awaiting fetch, organised by priority & host | Kafka topics + per-host queues in Redis/RocksDB (§7.1) | partition by `hash(host)` so one worker owns a host's politeness state |
| **URL-seen set** | Dedup | Sharded Bloom filter + exact backing store | `hash(canonical_url)` |
| **Content store** | Raw page bodies | Object storage (S3/GCS/HDFS) as WARC/compressed blobs | `content_hash` or `host/date/hash` |
| **Content fingerprints** | exact (SHA-256) & near-dup (SimHash 64-bit) | KV + LSH index | `simhash band` buckets |
| **Host table / robots cache** | per host: robots.txt body, parsed rules, crawl-delay, IPs, error counts, last_fetch_ts, politeness token | Redis / Cassandra | `host` |
| **Link graph** | edges (src → dst, anchor) for ranking (PageRank) | Distributed graph/column store or Parquet in data lake | `src_hash` |

```text
url_state(
  host_hash BIGINT, url_hash BIGINT, url TEXT,                   -- PK ((host_hash), url_hash)
  status SMALLINT, last_fetch TIMESTAMP, next_fetch TIMESTAMP,
  etag TEXT, last_modified TEXT, content_hash BYTES, simhash BIGINT,
  change_rate FLOAT,          -- EWMA of "changed since last crawl"
  fail_count TINYINT, depth TINYINT, priority FLOAT
)
host_state( host TEXT PK, robots_txt TEXT, robots_fetched_at TS, crawl_delay_ms INT,
            next_allowed_fetch TS, ips LIST<INET>, error_ewma FLOAT, quota_per_day INT )
```
Partitioning by **host** (not URL) is the central data-model decision: all per-host state (robots, politeness clock, queue) is co-located so no distributed coordination is needed to respect rate limits.

## 6. High-level architecture

```mermaid
flowchart LR
    SEED["Seed URLs / sitemaps / pings"] --> FR
    subgraph FR["URL Frontier (priority + politeness)"]
        PQ["Prioritizer (front queues by priority)"] --> BQ["Back queues: one per host (politeness)"]
        HEAP["Host-ready min-heap (next_allowed_fetch)"]
        BQ --- HEAP
    end
    FR -->|"1 host's URL when ready"| FET["Fetcher workers (async I/O)"]
    FET --> DNS["DNS resolver + cache"]
    FET --> ROB["robots.txt cache"]
    FET -->|"HTTP GET (conditional)"| WEB(("The Web"))
    FET -->|"raw body"| OBJ[("Object store: WARC / zstd")]
    FET -->|"FetchResult"| K[["Kafka: fetch-results"]]
    K --> PARSE["Parser / extractor"]
    PARSE --> DUP["Content dedupe: SHA-256 + SimHash"]
    PARSE --> LNK["Link extractor + URL normaliser"]
    LNK --> SEEN["URL-seen filter (Bloom + KV)"]
    SEEN -->|"new URLs"| FR
    DUP -->|"unique pages"| IDX["Indexer / downstream pipelines"]
    PARSE --> MET[("URL metadata store")]
    SCH["Recrawl scheduler (change-rate model)"] --> FR
    MET --> SCH
    RENDER["Headless-browser pool (JS pages)"] <--> FET
    MON["Monitoring + per-host dashboards + kill switch"] -.-> FET
```

**Crawl loop**
1. **Frontier** hands out the next URL whose host is *ready* (politeness clock expired) and has the highest priority.
2. **Fetcher**: resolve DNS (cached) → check robots rules for host (cached ≤ 24 h) → conditional `GET` with timeouts (connect 3 s, total 30 s, max body 10 MB) → follow ≤ 5 redirects → store body in object store.
3. **Parser**: detect encoding & type, extract text/links/meta, canonicalise.
4. **Dedupe**: exact content hash → near-dup SimHash lookup; mark duplicates (don't index, but keep link graph).
5. **Link handling**: normalise & filter (scheme, blocklist, depth, trap heuristics) → URL-seen check → insert new URLs in frontier with priority.
6. **Scheduler** re-enqueues pages at `next_fetch = now + f(change_rate, importance)`.

## 7. Deep dives

### 7.1 The URL frontier: priority + politeness (Mercator design)

A single FIFO queue gives breadth-first crawling but (a) ignores importance, (b) hits one host with thousands of consecutive requests = a DoS. The Mercator frontier separates the two concerns:

```mermaid
flowchart TB
    IN["Newly discovered / due URLs"] --> PR["Prioritizer: score = f(PageRank, host rank, depth, freshness need, change rate)"]
    PR --> F1["Front queue P1 (high)"]
    PR --> F2["Front queue P2"]
    PR --> F3["Front queue Pk (low)"]
    F1 --> BS["Biased selector (weighted random by priority)"]
    F2 --> BS
    F3 --> BS
    BS --> R["Router: host -> back queue (host-to-queue map)"]
    R --> B1["Back queue 1 (host A only)"]
    R --> B2["Back queue 2 (host B only)"]
    R --> BM["Back queue m"]
    H["Min-heap keyed by next_allowed_time per back queue"] --> FETCH["Fetch thread: pop earliest ready queue -> fetch one URL -> reinsert with t = now + delay(host)"]
    B1 --> H
    B2 --> H
    BM --> H
```

- **Front queues (priority)**: k queues; the prioritizer assigns each URL to one based on a score. The biased selector favours high-priority queues but gives low ones a chance (starvation-free).
- **Back queues (politeness)**: each back queue contains URLs from **exactly one host** at a time; a heap tracks the time the host may next be contacted (`last_fetch + max(crawl_delay, c × last_fetch_duration)`; Mercator used ~10× the time the last fetch took so slow hosts are hit gently). Number of back queues ≈ 3× number of fetcher threads so threads never starve.
- When a back queue empties, pull URLs from front queues until finding one for a *different* host and rebind the queue to that host.
- **Distributed**: partition hosts across crawler nodes by `consistent_hash(host)`; each node owns the politeness state for its hosts — no cross-node coordination. Cross-node discovered URLs are forwarded to the owner node via Kafka partitioned by host (batching to reduce traffic, since ~90 % of links are intra-host and stay local).
- **Persistence**: frontier lives mostly on disk/SSD (billions of URLs): in-memory buffers for the active heads of queues, disk-based queues (RocksDB, Kafka compacted topics) for the tail. A crash replays from the log; fetch is idempotent (at-least-once).
- **Priority sources**: PageRank-ish importance of the URL's host/page, depth from seed (shallow first), change frequency (news front pages), sitemap `priority`/`lastmod`, user pings (IndexNow), traffic data.
- **Crawl strategies**: BFS (default, good coverage and discovers high-quality pages first), **best-first/focused crawl** (topic classifiers), **depth-limited**, **per-host budgets** (a host with 100 M auto-generated URLs can't consume the entire crawl — "quota per host per day").

### 7.2 Politeness, robots.txt and being a good citizen

- **robots.txt**: fetch `https://host/robots.txt` before first crawl, cache (≤ 24 h, honour `Cache-Control`); on 4xx treat as *allow all* (per RFC 9309), on 5xx treat as *disallow all temporarily* (retry, but don't hammer); parse `User-agent`, `Allow`, `Disallow` (longest-match precedence, wildcards `*`, `$`), `Sitemap:`. `Crawl-delay` is non-standard (Google ignores it; Bing/Yandex honour) — support it anyway as an upper bound.
- **Per-host rate**: default 1 req/s (or from crawl-delay); **adaptive**: slow down on 429/503/timeouts (exponential backoff with `Retry-After`), speed up for healthy hosts that publish higher limits. Limit **concurrent connections per host/IP** (≤ 1–2) and **per IP address**, not only per hostname (many hostnames share one server — virtual hosting!). Resolve and key politeness on the IP (or /24) as well as host.
- **Identification & transparency**: stable UA with URL, reverse-DNS verifiable IP ranges, abuse contact; honour opt-out within hours (kill switch per host).
- **Legal/ethical**: terms of service, GDPR/PII, copyright/`noai`-style meta signals, paywalls — keep a policy engine hooking the frontier.
- **Sitemaps** & change feeds: prefer `sitemap.xml` (`lastmod`, `changefreq`) and push signals (WebSub, IndexNow) to avoid blind recrawling.
- Cross-link: the per-host limiter is a **token bucket keyed by host** ([rate limiter](03-rate-limiter.md)); but since the frontier already serialises by host, a simple `next_allowed_time` suffices.

### 7.3 Deduplication: URLs, exact content, and near-duplicates

**(a) URL canonicalisation + URL-seen test**
- Normalise: lowercase scheme/host, strip default port (`:80/:443`), resolve `.`/`..`, sort/strip tracking params (`utm_*`, `sessionid`), remove fragments, decode unreserved percent-escapes, add trailing slash rules, `http→https` preference, honour `<link rel="canonical">` as a *hint*.
- **Seen-set**: Bloom filter (sharded by hash) for O(1) membership with no false negatives. At 30 B URLs: **~37 GB at 1 % FPR** (m/n = 9.6 bits, k ≈ 7 hash functions); counting/scalable Bloom filters or *partitioned Bloom + periodic rebuild* handle growth ([probabilistic structures](../12-distributed-systems-advanced/04-probabilistic-data-structures.md)). A positive means "probably seen" (skip; ~1 % of new URLs lost); a negative is certain → insert. For exact semantics: 64-bit fingerprint in RocksDB with a Bloom filter in front (LSM read path) — 240 GB.
- **Cuckoo filters** support deletion (useful when URLs are purged/expire).

**(b) Exact content duplicates**: `SHA-256(normalised body)` in a KV store. Same hash → same content at a different URL (mirrors, `index.html` vs `/`) → keep one canonical, record alias.

**(c) Near-duplicate detection (boilerplate, tracking IDs, timestamps)**
- **SimHash** (Charikar; used by Google, Manku et al. 2007): compute a 64-bit fingerprint where similar documents have small **Hamming distance**:
  1. Tokenise into shingles/features (words/3-grams), weight by TF.
  2. For each feature compute a 64-bit hash; maintain a 64-int vector: add +w where the bit is 1, −w where 0.
  3. Fingerprint bit i = sign(vector[i]).
  Near-duplicate if Hamming distance ≤ 3 (for 64-bit; Google's setting).
- **Indexing for fast lookup** ("all fingerprints within distance 3"): split 64 bits into 4 blocks of 16; two fingerprints within distance 3 must agree **exactly on at least one of the 4 blocks** (pigeonhole: ≤ 3 differing bits can touch at most 3 blocks). Keep 4 permuted tables keyed by each block → candidate set → verify Hamming distance. Memory: 5 B × 8 B × 4 tables = 160 GB (shardable).
- **MinHash + LSH** (Jaccard on shingles) is the alternative; SimHash is cheaper per doc (64-bit) and plenty for web crawl.
- Use results to **skip indexing duplicates**, down-rank in search, and avoid recrawling mirror farms.

```python
import hashlib, re
def simhash(text: str, bits: int = 64) -> int:
    v = [0] * bits
    toks = re.findall(r"\w+", text.lower())
    for i in range(len(toks) - 2):                       # 3-word shingles
        shingle = " ".join(toks[i:i+3])
        h = int.from_bytes(hashlib.md5(shingle.encode()).digest()[:8], "big")
        for b in range(bits):
            v[b] += 1 if (h >> b) & 1 else -1
    return sum(1 << b for b in range(bits) if v[b] > 0)

def hamming(a: int, b: int) -> int:
    return bin(a ^ b).count("1")
# near-dup if hamming(simhash(p1), simhash(p2)) <= 3
```

### 7.4 DNS, connections and fetcher engineering

- **DNS is a top bottleneck**: a synchronous `getaddrinfo` takes 10–200 ms and blocks threads. Use an **async resolver** (c-ares, Unbound, custom UDP client) and a **large in-memory cache** keyed by host with TTL = max(DNS TTL, 1–6 h) (crawlers can ignore very short TTLs, but must re-resolve periodically to avoid stale IPs); cache negative results (NXDOMAIN) for minutes; **prefetch DNS** for URLs about to be dequeued (look-ahead of several seconds). Run local recursive resolvers (Unbound) near the crawlers to avoid hammering ISP resolvers. See [DNS](../03-networking-dns-cdn/01-domain-name-system.md).
- **Connection reuse**: HTTP keep-alive/HTTP2 to the same host (politeness permitting) — saves TCP+TLS handshake (~2–3 RTT). Because a host's URLs are served by one worker, connection pools are naturally effective.
- **Timeouts & limits**: connect 3 s, read 10 s, total 30 s; max body 10 MB (`Content-Length` and streaming cutoff); max redirects 5; max header size; ignore compression bombs (limit decompressed size, e.g. 50 MB / ratio checks); TLS errors → record, don't retry hard.
- **Async I/O** (epoll/io_uring; Go goroutines; Python `asyncio`/`aiohttp`; Rust/Tokio) → thousands of concurrent sockets per node.
- **Retry policy**: network errors/5xx → exponential backoff (1 m, 5 m, 30 m, 6 h, 1 d), ≤ 5 attempts; 404/410 → mark gone, retry once later, then deprioritise; 301 → update canonical URL; 429 → honour `Retry-After` and reduce host rate.
- **Content-type & size filters** (MIME sniffing; skip binaries, video); handle charset detection (`Content-Type`, BOM, `<meta charset>`, chardet).
- **JavaScript rendering**: detect pages that need it (empty `<body>` + big bundles, SPA signatures) → route to a **headless-Chromium pool** with a strict budget (timeouts, network blocking of ads/analytics). It's 100× more expensive; render only for high-value pages.
- **Checkpointing**: workers are stateless; the frontier and results are in durable logs/stores. Crawl state can be re-derived from Kafka offsets + metadata store.

### 7.5 Freshness: recrawl scheduling & spider traps

**Recrawl policy**
- Model each page's **change rate λ** (pages as Poisson processes — Cho & Garcia-Molina). After each crawl compare `content_hash`/ETag → changed? Update EWMA of change interval.
- Optimal revisit interval balances staleness cost vs fetch cost; uniform recrawl is *not* optimal — pages that change too fast aren't worth chasing (they're stale anyway), too slow don't need visits. Practical policy: `interval = clamp(k / λ, min=5 min, max=60 d)` boosted by importance (PageRank, traffic, news).
- Conditional GET (ETag/Last-Modified) makes "no change" cheap; **sitemap lastmod**, feeds (RSS/Atom), WebSub, IndexNow pings prioritise real changes.
- Use **crawl budget** per host: `daily_budget = f(host importance, server health)`.

**Spider traps and quality filters**
- Infinite calendars (`/2026/11/30`, `?page=99999`), session-ID URLs, soft-404 pages, auto-generated link farms, relative-link loops (`/a/b/a/b/…`).
- Defences: max URL length (2 KB), max path depth (≈ 15–20), repeated path segments detection, **per-host cap** on URLs, per-host duplicate-rate monitoring (if > 90 % of recent fetches are near-dups → throttle & de-prioritise), parameter-aware canonicalisation, anchor-text/host-reputation scoring, and time-boxed crawl per directory pattern.
- **Hostile content**: honeypot links for bots, malware, zip bombs, slow-loris servers → strict resource limits, sandboxed parsers (memory/CPU caps), no execution except in isolated renderers.

## 8. Scaling, bottlenecks & failure modes

| Concern | What breaks | Mitigation |
|---|---|---|
| **Frontier size** (tens of billions URLs) | Doesn't fit in RAM | Disk-backed queues, in-memory head buffers, host-sharded partitions, compaction of dead URLs |
| **Hot host** (millions of URLs) | Single partition hotspot, slow crawl | Per-host quotas; multiple connections for trusted hosts; split by path prefix if needed |
| **DNS outage/slow** | Fetch stalls | Local caching resolvers, multiple upstreams, prefetch, negative caching, timeouts |
| **Fetcher crash** | In-flight URLs lost | Lease/visibility timeout on tasks (re-deliver after N min), idempotent processing |
| **Politeness violation** (bug/restart storms) | Site blocks us/legal | Persist `next_allowed_fetch` in the host store; on restart wait conservative default delay; global kill switches; canary new versions on test hosts |
| **Parser crash on malformed HTML** | Poison messages | Sandbox + try/catch, DLQ after N failures ([queues](../07-asynchronism/01-message-queues.md)), fuzz testing |
| **Back pressure** | Parsers slower than fetchers | Bounded Kafka consumption, pause fetchers when lag > threshold ([back pressure](../07-asynchronism/03-back-pressure.md)) |
| **Storage growth** | Raw HTML grows without bound | Compression, dedup, retention windows, tier to cold storage, store only deltas for re-crawls |
| **Network egress limits/costs** | Bandwidth cap | Conditional GET, compress (`Accept-Encoding`), prioritise by value |
| **IP blocking/captchas** | Fetch failure rate climbs | Respect rules (primary defence), distribute across IP pools responsibly, back off; don't evade explicit blocks |
| **10× scale (10 B pages/month)** | 3 860 pages/s, 6 Gbit/s | More fetcher nodes in many regions (closer to origin → lower latency), more frontier shards (consistent hashing by host), GeoDNS-aware placement, Bloom filter 375 GB sharded |

**Multi-region**: place fetchers in regions near target sites (reduces RTT and gives region-appropriate content); host → region affinity table; ship results to central object store via Kafka MirrorMaker/replication.

## 9. Trade-offs & alternatives

| Decision | Chosen | Alternative | Trade-off |
|---|---|---|---|
| Traversal | Priority + BFS | DFS / pure BFS | DFS goes deep into traps; BFS ignores quality — priority gets best of both |
| URL-seen | Bloom + exact store | Exact only / Bloom only | Memory vs missed URLs (FPR) |
| Dedupe | SHA-256 + SimHash | Exact only | Near-dup saves 20–30 % storage/index, adds compute and LSH index |
| Partitioning | By host | By URL hash | Host partitioning = politeness without coordination, but skew from huge hosts |
| Fetching | Async I/O workers | Thread per request | Async scales to thousands of sockets |
| Queue tech | Kafka + per-host queues in RocksDB/Redis | SQS/RabbitMQ | Kafka replayable & partitioned; per-host delayed scheduling needs custom structure |
| Recrawl | Change-rate adaptive | Fixed interval | Adaptive saves bandwidth, needs history |
| JS rendering | Selective | Everything | Cost 100× vs coverage of SPAs |
| Build vs buy | Custom | Common Crawl / Scrapy / Nutch / StormCrawler | Use open source for prototypes (Apache Nutch + Hadoop, StormCrawler, Scrapy); custom at web scale |

## 10. Follow-up questions (with answers)

1. **How do you ensure you don't overload a website?** Per-host back queues with a `next_allowed_time` heap; delay = max(crawl-delay, ~10× last response time); limit concurrent connections per host and per IP; honour 429/`Retry-After`; global per-IP caps; persist the clocks so restarts don't burst.
2. **How do you avoid crawling the same URL twice?** Canonicalise URLs, then check a sharded Bloom filter + exact fingerprint store before enqueueing; also dedupe in the frontier (a queued URL isn't re-added).
3. **How do you detect near-duplicate pages?** SimHash 64-bit fingerprint; near-dup if Hamming distance ≤ 3; index with 4 block-permuted tables for O(1) candidate lookup; verify; mark and skip/de-rank.
4. **How do you handle spider traps?** URL length/depth limits, repeated-segment detection, per-host URL caps, duplicate-rate monitoring, parameter normalisation, and crawl-budget per host; plus human-curated blocklists.
5. **How do you partition work across crawler nodes?** Consistent-hash by host so one node owns all state (robots, politeness, queues, connection pool) for a host; forward cross-partition links via Kafka keyed by host. Rebalance with minimal movement on node add/remove.
6. **What is in the frontier and how big can it be?** Prioritised queues of URLs yet to crawl (tens of billions). RAM holds only heads; the bulk is on disk. Keep it durable so a crash doesn't lose progress.
7. **How often do you re-crawl?** Adaptive: estimate change rate from history (hash/ETag comparisons), importance weighting, sitemap/lastmod hints, push signals; conditional GETs make no-change cheap. News pages minutes; static pages weeks.
8. **How would you crawl JS-heavy sites?** Selective rendering via headless browsers in an isolated pool with strict budgets; prefer discovering API/JSON endpoints or server-side-rendered variants; detect need by heuristics.
9. **How do you handle `robots.txt` failures?** 404 → allow; 5xx/timeouts → treat as disallow temporarily, retry later with backoff (cap duration; after prolonged unavailability fall back to cached copy ≤ 30 days). Cache rules per host; refetch daily.
10. **How do you keep DNS from being a bottleneck?** Async resolver, large cache with TTL floor, prefetch ahead of the frontier, negative caching, local recursive resolvers, per-host IP pinning in the host table.
11. **How to ensure fault tolerance?** Stateless fetchers/parsers; durable Kafka + stores; task leases/visibility timeouts and retries with DLQs; idempotent writes keyed by `(url, fetch_ts)`; frontier snapshots; blue/green crawler releases with canary hosts.
12. **How do you prioritise URLs?** Score by link-based importance (PageRank/host rank), depth, freshness need, user demand, sitemap hints; implement via k front queues with weighted selection; ensure low-priority queues aren't starved.
13. **How would you measure crawl quality?** Coverage (sample of known-good URLs found), freshness (age-weighted staleness of top sites), duplicate ratio, fetch success rate, politeness violations (= 0), cost per useful page.

## 11. Level calibration

| Level | Expected |
|---|---|
| **Mid** | Basic loop (queue → fetch → parse → store → enqueue links); BFS with a queue; URL-seen set (hash set/Bloom filter); respects robots.txt; some scaling talk (multiple workers, distributed queue); rough bandwidth/storage estimates. |
| **Senior** | Mercator-style frontier with separate priority and politeness; host-sharded design; Bloom filter sizing; SimHash/exact content dedupe; DNS caching and async I/O; retry/backoff and DLQs; recrawl policy; spider traps; storage layout and capacity numbers; back-pressure between stages. |
| **Staff** | Reasons about crawl economics (budget per host, value per page, freshness–coverage optimisation with change-rate models), legal/ethical policy engine, adversarial web (cloaking, honeypots, malware), global fetcher placement, migration/versioning of frontier formats, observability/SLOs (freshness, coverage), cost modelling, and how the crawler feeds ranking/indexing ([search engine](27-search-engine.md)) — plus when to buy (Common Crawl/partners) vs. build. |

## 12. Pitfalls / red flags

- ❌ A single global queue/DB table as the frontier with `SELECT … LIMIT` polling — no politeness, no scale.
- ❌ Ignoring `robots.txt`, crawl-delay and per-IP limits (guaranteed IP bans and legal trouble).
- ❌ Hash set of full URL strings in memory for billions of URLs (no sizing).
- ❌ Skipping URL normalisation → duplicate explosion (`?utm=`, trailing slash, case).
- ❌ DFS crawling or no depth/host caps → spider traps.
- ❌ Blocking, synchronous DNS/HTTP inside threads (poor concurrency).
- ❌ No consideration of freshness; recrawling everything uniformly.
- ❌ Not handling large/slow/malicious responses (timeouts, size caps, zip bombs).
- ❌ No explanation of how crash recovery works (state only in worker memory).
- ❌ Treating "extensibility" as an afterthought — modules (PII scrubbing, language ID, malware scan) should be pluggable pipeline stages.

## 13. Roadmap concepts used (cross-links) & sources

**In this repo**
- [Message queues](../07-asynchronism/01-message-queues.md) · [Kafka & streaming](../07-asynchronism/05-kafka-and-event-streaming.md) · [Back pressure](../07-asynchronism/03-back-pressure.md) · [Task queues](../07-asynchronism/02-task-queues-and-background-jobs.md) · [Idempotent operations](../07-asynchronism/04-idempotent-operations.md)
- [DNS](../03-networking-dns-cdn/01-domain-name-system.md) · [HTTP/TCP/TLS](../03-networking-dns-cdn/03-http-tcp-udp.md) · [Latency vs throughput (Little's law)](../01-foundations/04-latency-vs-throughput.md)
- [Sharding & consistent hashing](../05-databases/04-sharding-and-partitioning.md) · [NoSQL types](../05-databases/02-nosql-types.md) · [Probabilistic data structures](../12-distributed-systems-advanced/04-probabilistic-data-structures.md)
- [Retry & resiliency patterns](../11-reliability-resiliency-security/02-resiliency-patterns.md) · [Rate limiter](03-rate-limiter.md) · [Search engine](27-search-engine.md) · [Distributed job scheduler](24-distributed-job-scheduler.md) · [Object storage](33-object-storage-s3.md)

**External**
- [system-design-primer — Design a web crawler](https://github.com/donnemartin/system-design-primer/tree/master/solutions/system_design/web_crawler)
- [Stanford IR Book (Manning, Raghavan, Schütze) — Chapter 20: Web crawling and indexes (Mercator frontier)](https://nlp.stanford.edu/IR-book/html/htmledition/web-crawling-and-indexes-1.html)
- Heydon & Najork — *Mercator: A Scalable, Extensible Web Crawler* (World Wide Web journal, 1999) — the paper behind the frontier design
- [Manku, Jain, Das Sarma — Detecting Near-Duplicates for Web Crawling (WWW 2007)](https://research.google/pubs/detecting-near-duplicates-for-web-crawling/)
- [RFC 9309 — Robots Exclusion Protocol](https://www.rfc-editor.org/rfc/rfc9309)
- [Google Search Central — Overview of Google crawlers & crawl budget](https://developers.google.com/search/docs/crawling-indexing/overview-google-crawlers)
- Cho & Garcia-Molina — *Effective Page Refresh Policies for Web Crawlers* (ACM TODS, 2003) — change-rate based revisit scheduling
- [Common Crawl](https://commoncrawl.org/) · [Apache Nutch](https://nutch.apache.org/) · [StormCrawler](https://stormcrawler.apache.org/) · [Scrapy](https://scrapy.org/)
- [ByteByteGo system-design-101](https://github.com/ByteByteGoHq/system-design-101)
