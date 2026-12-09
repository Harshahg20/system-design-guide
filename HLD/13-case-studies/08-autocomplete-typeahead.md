# Design Search Autocomplete / Typeahead Suggestions

> **Difficulty:** Medium · **Frequently reported at:** Google, Amazon, Meta, LinkedIn, Uber, Airbnb, Twitter/X, Microsoft (a primer-adjacent classic; *System Design Interview Vol. 1* devotes a chapter; very common in product-search loops) · **Time budget:** 45 min
> **Roadmap topics exercised:** [Caching](../06-caching/02-caching-strategies.md) · [CDN](../03-networking-dns-cdn/02-content-delivery-networks.md) · [Sharding](../05-databases/04-sharding-and-partitioning.md) · [Kafka & streaming](../07-asynchronism/05-kafka-and-event-streaming.md) · [Probabilistic data structures (trie, Count-Min Sketch)](../12-distributed-systems-advanced/04-probabilistic-data-structures.md) · [Latency vs throughput](../01-foundations/04-latency-vs-throughput.md)
> **Related:** [Top-K / trending](30-top-k-trending.md) (the same heavy-hitter pipeline) · [Search engine](27-search-engine.md) · [Distributed cache](05-distributed-cache.md) · [LLD: pub/sub system](../../LLD/06-lld-problems/17-pub-sub-system.md) (event pipeline analogue)

## 1. Problem statement & clarifying questions

> "As a user types in a search box, show the top 5–10 most relevant query suggestions that begin with what they've typed so far."

The experience budget is brutal: the suggestion list must appear **faster than the next keystroke** (≈ 100 ms end to end, ≈ 20–50 ms server-side p99), at **very high QPS** (every keystroke is a request), over a corpus of **hundreds of millions of distinct queries** that shifts hourly (trending). The core question is *what data structure and serving architecture* delivers ranked prefix lookups, and *how fresh* the ranking must be.

| Group | Question | Assumption |
|---|---|---|
| Matching | Prefix only, or fuzzy / typo-tolerant / infix? | **Prefix match** (+ optional typo correction as extension) |
| Ranking | By global popularity, personalised, location, recency? | **Global frequency with recency decay**; personalisation as a re-rank layer |
| Count | How many suggestions? | **Top 5** (mobile) / 10 (desktop) |
| Language | Multi-language / Unicode? | Multi-language; normalise (lowercase, accent fold); CJK needs tokenisation |
| Scale | DAU, queries/day? | **100 M DAU × 10 searches** = 1 B searches/day |
| Latency | Target? | **p99 < 50 ms server**, < 100 ms perceived |
| Freshness | How fast must trends appear? | New popular queries visible in **≤ 15–60 min**; "breaking news" faster via separate fast path |
| Safety | Filter offensive/legal/PII suggestions? | Yes — blocklist + classifier before serving |
| Availability | If down? | Degrade gracefully: search still works, no suggestions |
| Data | Source? | Query logs (anonymised), catalogue titles, trending feeds |

## 2. Requirements

**Functional**
1. `suggest(prefix, limit, context)` returns ranked completions.
2. Update suggestions from new search activity (offline/near-real-time).
3. Filter inappropriate/blocked terms; honour deletion requests ("forget this suggestion").
4. Optional personalisation, locale, device-specific results.

**Non-functional**
- **Latency**: p99 ≤ 50 ms server; ~ 20 ms median. Client-side debounce 50–150 ms.
- **Scale**: ≥ 100 K QPS peak; horizontally scalable; read-heavy (writes are batch).
- **Availability** ≥ 99.99 %; failure of the freshness pipeline must **not** break serving (serve stale).
- **Consistency**: eventual (suggestion lists may be minutes/hours stale).
- **Relevance**: top-k quality measured by CTR/MRR.
- **Privacy**: aggregate with minimum-count thresholds (k-anonymity) so a rare personal query never surfaces for others.

## 3. Capacity estimation

**Traffic**
- 100 M DAU × 10 searches/day = **1 B searches/day** ≈ 11 600 searches/s.
- Average query length ≈ 4 words ≈ **25 characters**. Without optimisation one request per keystroke = 25 req/search; with **client debouncing & min-length (≥ 2 chars)**, **~6 requests per search** (users type fast, send after ~100 ms pause).
- Suggest QPS = 11 600 × 6 ≈ **70 K QPS** average; peak ×2 ≈ **140 K QPS**.
- Browser/CDN/server caches absorb a lot: prefix distribution is extremely skewed (top 1 000 short prefixes ≈ a large share of requests). With 70–90 % cache hits, the **backend** sees ~ 14–40 K QPS peak-adjusted.

**Data size**
- Distinct queries seen per year: maybe 5–10 B; keep those with count ≥ threshold (e.g. ≥ 10 searches over 30 days) → assume **~100 M** servable queries (long tail removed — also a privacy win).
- Average query 25 B (UTF-8) + 8 B count = ~33 B; raw list ≈ **3.3 GB** (≈ 5 GB with metadata). Trivial vs. the problem's scale ⇒ the whole dataset **fits in memory on one machine**; sharding is for QPS and availability, not capacity.
- **Trie with top-k at each node**: unique prefixes ≈ number of trie nodes. With prefix sharing, ~ 2–3× the number of queries (≈ 250 M nodes). Per node: children map/array ~ 16–32 B + top-5 pointers (5 × 4 B ids) 20 B + counts ≈ 64–80 B → **≈ 20 GB** (compressed radix tree / DAWG ≈ 3–5× smaller). Fits in RAM on a 64 GB box. 
- **Precomputed prefix → top-10 table** (hash map): number of distinct prefixes with ≤ 20 chars of 100 M queries ≈ ~250 M; each entry stores 10 query ids (4 B) = 40 B + key 12 B avg → **~13 GB**. Same order.
- **Per-response size**: 5–10 suggestions × 30 B ≈ 300 B JSON (~200 B gzip) → 140 K QPS × 0.3 KB = **42 MB/s ≈ 336 Mbit/s** peak egress — easy; CDN handles.

**Serving fleet**: a single in-memory-trie server can answer ~20–50 K QPS (hash lookup + list copy, ≈ 20 µs CPU). For 140 K peak with 3× headroom → ~ 12 servers per replica set; with 2–3 replicas (availability, regions) ≈ **30–40 servers** globally, plus cache tier. Shard by prefix only when data or per-node QPS demands (§7.4).

**Pipeline volume**: 1 B searches/day = 11.6 K events/s average (~ 100–200 B each) ≈ **2 MB/s** to Kafka; 200 GB/day raw. Aggregation to counts per query per hour is a small MapReduce/Flink job.

## 4. API design

```http
GET /v1/suggest?q=how%20to&limit=8&lang=en&loc=IN-KA&ctx=web&uid=<optional>
Accept-Encoding: gzip

200 OK
Cache-Control: public, max-age=300           # shared by all users for non-personalised results
ETag: "v2026112902-3fa1"
{
  "q": "how to",
  "suggestions": [
     { "text": "how to tie a tie",  "score": 0.92, "type": "query" },
     { "text": "how to lose weight","score": 0.88, "type": "query" },
     { "text": "how to screenshot on mac", "score": 0.85, "type": "query" }
  ],
  "version": "2026112902"                     # data snapshot id (debugging, experiments)
}
```

- **Client behaviour** (matters as much as the server): debounce 100–200 ms, cancel in-flight requests when the user types the next char (`AbortController`), only call after ≥ 1–2 chars, **cache responses per prefix in-memory/sessionStorage** (typing back-space re-uses them), prefetch the next likely prefix, show **locally cached recents** instantly.
- **Telemetry endpoint**: `POST /v1/suggest/events { q, selected_text, position, session_id }` — impressions, clicks, abandoned (feeds relevance); batched and `sendBeacon`.
- **Admin**: `POST /v1/suggest/blocklist { "term": "…" }` with immediate effect via cache purge; `DELETE /v1/suggest/{id}` for takedowns.
- **Versioning**: data snapshot version in response/ETag; `304` on revalidation saves bytes.
- **HTTP/2 + keep-alive**; GET (cacheable) rather than POST; prefix in query param, lowercase/normalised so cache keys coincide.

## 5. Data model

Two planes:

**Online (serving) plane — immutable, versioned, in-memory snapshots**
```text
PrefixIndex (per shard, built offline, loaded atomically):
  trie / radix tree nodes:   node_id, label, children[], top_k[ (query_id, score) ... k=10 ], is_terminal
  query_table:               query_id -> (text, score, flags[blocked, adult, lang])
  version, built_at, checksum

Alternative: KV map  prefix -> [query_id...]   (every prefix up to length L, say 20, materialised)
```

**Offline plane — logs and aggregates**
```text
raw_events (Kafka -> object store, Parquet):   ts, session_id, user_hash, query, locale, device, event_type[search|click|suggest_shown|suggest_click]
query_stats_hourly (warehouse):                query, window_start, locale, count_total, count_unique_users
query_scores (output):                         query, locale, score = Σ count_w · decay(w) · quality_signals
blocklist:                                     term/regex, reason, added_by
```

- **Partition key**: serving shards are keyed by **prefix range / first 1–2 characters** (hash would defeat range locality; see §7.4); offline events keyed by `hash(query)` so all counts for one query land on the same reducer.
- **Store choice**: serving data lives in **memory** (trie/hash map) loaded from snapshot files in object storage; for dynamic updates a **Redis** sorted-set per prefix (`ZREVRANGE prefix 0 9`) or Elasticsearch/OpenSearch with `completion` suggester (FST in memory) are alternatives (§7.1). Source of truth for counts: data lake/warehouse, not the serving tier.

## 6. High-level architecture

```mermaid
flowchart LR
    U["User typing"] -->|"debounced GET /suggest?q=pre"| EDGE["CDN / Edge cache (prefix key)"]
    EDGE -->|"miss"| LB["L7 LB (route by prefix range)"]
    LB --> S1["Suggestion service shard A-F (in-memory trie, 3 replicas)"]
    LB --> S2["Suggestion service shard G-M"]
    LB --> S3["Suggestion service shard N-Z / other scripts"]
    S1 --> RC[("Redis: hot prefix cache + personalisation features")]
    S1 --> SNAP[("Snapshot store (S3): trie files, versioned")]
    subgraph Offline["Offline / near-real-time data pipeline"]
        SRCH["Search service (query logs)"] -->|"events"| K[["Kafka: search_events"]]
        K --> FLINK["Stream job: windowed counts + Count-Min Sketch (trending)"]
        K --> LAKE[("Data lake (Parquet)")]
        LAKE --> BATCH["Batch job (Spark): aggregate, decay, filter, dedupe, normalise"]
        FLINK --> FAST[("Fast-path trending store")]
        BATCH --> BUILD["Trie / index builder (top-k per node)"]
        BLK["Blocklist + safety classifier"] --> BUILD
        BUILD --> SNAP
    end
    SNAP -->|"hot swap new version"| S1
    FAST -->|"merge trending boosts"| S1
    U -->|"submitted query + clicks"| SRCH
```

**Query (read) path**
1. Browser: local prefix cache → else request `GET /suggest?q=`.
2. CDN/edge: cache key = normalised `(q, lang, loc-bucket)`; TTL 5–15 min (hit rate 60–90 % for short prefixes).
3. LB routes to the shard owning the prefix range; server looks up the **node for the prefix** in the trie (O(L)) and returns its precomputed top-k (**O(1)** after locating node) — no subtree traversal at query time.
4. Optional **re-rank** with personalisation/context (recent searches, location) from Redis; add trending boosts from the fast path.
5. Filter blocklisted items; return JSON.

**Update (write) path**
1. Search service logs each submitted query (and suggestion clicks) to Kafka.
2. Batch (hourly/daily): Spark aggregates counts, applies exponential time decay, drops low-count/PII-looking queries, normalises, joins with blocklist, and **builds a new immutable trie snapshot** with top-k at each node.
3. Snapshots are uploaded to object storage with a manifest/version; servers download, validate checksum, build in the background and **atomically swap** the pointer (blue/green in-process). Roll back by switching to the previous version.
4. Fast path (every 1–5 min): streaming job computes trending queries (Count-Min Sketch/heavy hitters in sliding windows) and writes boosts that servers merge at query time or via incremental patch.

## 7. Deep dives

### 7.1 Data structure options (trie vs inverted index vs precomputed map)

| Option | How it works | Query time | Memory | Update | Pros | Cons |
|---|---|---|---|---|---|---|
| **Naïve trie + DFS at query** | Walk to prefix node, DFS subtree, sort by count | O(L + subtree) — can be millions of nodes for short prefixes | Moderate | Easy to increment counts | Simple | Catastrophic for short prefixes (`a` → millions of nodes) |
| **Trie with top-k cached at every node (chosen)** | Each node stores its k best completions (ids/pointers) | **O(L)**, ~µs | `nodes × k × 4 B` extra | Rebuild offline / patch ancestors | Very fast, deterministic, easy to snapshot | Memory ↑ with k; updating counts needs recomputing ancestors' top-k (O(L·k) per change) |
| **Radix (compressed) trie / DAWG / FST** | Merge single-child chains; share suffixes | O(L) | **3–10× smaller** | Immutable build; rebuild | Great cache locality; used by Lucene suggesters (FST) | Harder to mutate in place |
| **Precomputed `prefix → top-k` hash map / KV** | Offline job materialises every prefix up to length L (e.g. 20) | **O(1)** hash lookup | ~13 GB (our numbers) | Replace entire map via snapshot | Simplest serving (even Redis/DynamoDB/CDN-cacheable); trivially shardable by key hash | Memory ↑ with long queries; no fuzzy; prefixes > L fall back |
| **Elasticsearch/OpenSearch `completion` suggester / edge n-grams** | FST in heap for prefix suggest; or n-gram analyser + search | ~ms | Moderate | Near real-time index updates | Fuzzy, filtering (context suggester), ops familiarity | Heavier than needed; p99 harder; weights static unless re-indexed |
| **Redis sorted sets per prefix** | `ZINCRBY prefix score query` for each prefix; `ZREVRANGE prefix 0 9` | O(log N + k) | `prefixes × members` — large (each query is stored under L prefixes) | Real-time | Live updates | Memory-hungry (~L× duplication), hot keys on short prefixes, needs trimming (`ZREMRANGEBYRANK`) |

**Decision**: serve from **precomputed top-k** (trie-with-top-k or the equivalent prefix map), built offline and replicated read-only to many servers; add a **small real-time overlay** for trending. Key insight to say out loud: *"query-time DFS is O(subtree) so we precompute top-k per node; that trades memory (cheap) for latency (precious)."*

```python
import heapq
from collections import defaultdict

class Node:
    __slots__ = ("children", "top")
    def __init__(self):
        self.children = {}
        self.top = []                      # list of (score, query), best first, len <= K

class TypeaheadTrie:
    def __init__(self, k=5):
        self.root, self.k = Node(), k

    def build(self, query_scores):
        """Offline build: O(total_chars * k). query_scores: dict[str, float]"""
        for q, s in query_scores.items():
            node = self.root
            for ch in q:
                node = node.children.setdefault(ch, Node())
                node.top.append((s, q))
                if len(node.top) > 2 * self.k:                 # amortised trimming
                    node.top = heapq.nlargest(self.k, node.top)
        self._finalise(self.root)

    def _finalise(self, node):
        node.top = heapq.nlargest(self.k, node.top)
        for c in node.children.values():
            self._finalise(c)

    def suggest(self, prefix):
        node = self.root
        for ch in prefix:
            node = node.children.get(ch)
            if node is None:
                return []
        return [q for _, q in node.top]                       # O(len(prefix)) + k

if __name__ == "__main__":
    t = TypeaheadTrie(k=3)
    t.build({"tree": 50, "try": 90, "trie": 40, "true": 70, "tea": 60, "ted": 10})
    print(t.suggest("tr"))   # ['try', 'true', 'tree']
    print(t.suggest("te"))   # ['tea', 'ted']
```

### 7.2 Ranking: popularity, recency, personalisation, quality

- **Base score**: weighted count over time with **exponential decay** so trends rise and stale queries fall: `score(q) = Σ_d count_d(q) · 2^(−age_d / half_life)` (half-life ≈ 7–14 days for general, 1–6 h for the trending layer).
- **Normalise** before counting: lowercase, trim, collapse whitespace, strip accents (language-aware), unify obvious variants (singular/plural optional), drop queries with PII patterns (emails, phone/credit-card numbers), minimum unique-user count (k-anonymity, e.g. ≥ 10 distinct users) to avoid leaking rare personal queries.
- **Click-through feedback**: score ∝ clicks on that suggestion at that position (with position-bias correction) rather than raw searches — learned ranking (LambdaMART/GBDT) over features: count, CTR, recency, length, spelling quality, entity type, locale, vertical.
- **Personalisation**: merge global top-k (e.g. top-20 candidates from trie) with the user's recent/frequent queries & context (location, device) at serving time. Keep the **global list cacheable** (CDN) and do personalisation as a thin, cheap layer: client-side merge with local history is the cheapest of all (zero server cost, strong privacy).
- **Diversity & safety**: de-duplicate near-identical suggestions, apply blocklist/classifier (adult, hate, legal takedown, autocomplete-defamation policies), avoid suggesting queries that return no results.
- **Typo tolerance**: either edit-distance automaton / BK-tree over the vocabulary, or a separate "did-you-mean" model; n-gram index (edge n-grams) in ES gives cheap fuzzy; keep it off the primary path.

### 7.3 The data pipeline: batch + streaming (lambda-lite)

```mermaid
flowchart LR
    A["Search events (Kafka)"] --> B["Stream job (Flink): 1-min tumbling windows"]
    A --> C["Raw lake (hourly Parquet)"]
    B --> D["Count-Min Sketch + heap: top trending queries (last 1h)"]
    C --> E["Spark daily/hourly: counts per query per locale, decay"]
    D --> F["Fast overlay (Redis / small side-trie)"]
    E --> G["Builder: filter, blocklist, rank, top-k tries per shard"]
    G --> H[("S3 snapshot v_N")]
    H --> I["Servers: download, verify, atomic swap"]
    F --> I
```

- **Batch path** (hourly or every few hours): authoritative; deterministic; reprocessable; scales via Spark. Output = immutable snapshot ⇒ trivial rollback, caching, canarying, A/B tests by shipping different snapshots.
- **Streaming path** (minutes): tackles "breaking news"; uses **Count-Min Sketch** + min-heap to keep approximate top-N per window with bounded memory (see [Top-K / trending](30-top-k-trending.md) and [probabilistic structures](../12-distributed-systems-advanced/04-probabilistic-data-structures.md)). Output a *small* set (≤ 10–100 K entries) merged at query time: for prefix p, take trie top-k ∪ overlay entries starting with p, re-rank with boost.
- **Incremental trie update** (alternative to rebuild): maintain counts in a write-optimised structure; every N minutes apply deltas; for each changed query walk its L prefixes updating top-k lists (O(L·k)). Works but complicated by concurrency; the **copy-on-write snapshot** approach avoids locks: build new → swap pointer (RCU style).
- **Atomic swap & warm-up**: servers load snapshot into memory (a few GB, tens of seconds), run smoke checks (sample prefixes, size, checksum), switch pointer, keep previous version for instant rollback. Stagger rollout across replicas/regions (canary 1 % → 100 %).
- **Delete/takedown path**: blocklist applied at *both* build time and as a query-time filter (so removal is immediate, not "at next build").
- **Data volume**: 1 B events/day → aggregated to ~ 10⁸–10⁹ (query, locale) rows/day; Spark handles in minutes.

### 7.4 Scaling serving: caching layers and sharding

**Layered caching** (most effective lever): 
1. **Client** per-prefix cache + local recents (hit rate ~ 30–50 % within a session as users type/backspace).
2. **CDN/edge** with short TTL (5–15 min) and normalised cache keys; important for the top ~1 M prefixes (hot short prefixes concentrate a large share of traffic — ~"1–3 letter prefixes" are hit by everyone).
3. **Server-side hot-prefix cache** (in-process LRU or Redis) — though a trie lookup is itself ~µs, caching *post-processed* responses (personalised/merged/filtered JSON) saves CPU.
4. Because the data fits in memory per node, **every replica holds the full trie**; scale QPS horizontally with stateless replicas behind the LB (simple, resilient). 

**When to shard** (data > RAM or multi-language giant corpora):
- **By prefix range** (e.g. first 1–2 chars → shard): keeps all completions of a prefix on one shard (single-hop query), but *skewed* (`s`, `c`, `a` are far heavier than `x`, `q`) → use **adaptive ranges** from observed frequency (like Bigtable tablets: split hot ranges, merge cold), or a lookup table `prefix2 → shard` rebalanced periodically.
- **By hash(prefix)** at a fixed depth (e.g. first 3 chars) — better balance, but short prefixes (1–2 chars) need special handling (replicate those few thousand tiny top-k lists everywhere/cache them at the edge).
- **By locale/language** first, then by prefix — natural isolation, different corpora.
- Shard map stored in config (ZooKeeper/etcd); LBs/clients route by prefix; each shard replicated ≥ 3×; consistent-hash replicas for load balance ([sharding](../05-databases/04-sharding-and-partitioning.md), [LB algorithms](../04-load-balancing-and-app-layer/02-load-balancing-algorithms.md)).

**Latency budget** (p99 ≤ 50 ms): client debounce (not counted) → CDN RTT 10–30 ms → LB 1 ms → trie lookup 0.05 ms → merge/filter 0.2 ms → serialisation 0.1 ms → return. Network dominates; therefore **place servers/CDN near users** (regional deployments) and use HTTP/2, small payloads, TLS session resumption.

### 7.5 Edge cases & product quality
- **Very short prefixes (1 char)**: precompute and push to CDN with long TTL; don't compute at runtime.
- **Unicode**: normalise NFKC, case-fold; for CJK use character-level tries or word segmentation, for RTL languages store logical order; transliteration for mixed-script input.
- **Multi-word queries & word-level matching**: users type "new yo" — prefix on the full string works; for "york new" style *infix/word-prefix* matching, index each word-suffix ("n-gram per word start") at the cost of 2–4× memory.
- **Query-vs-entity suggestions** (products, people, places): a second source of suggestions (catalog titles) with its own scoring; merge by type with caps (e.g. 3 entities + 5 queries).
- **Abuse/poisoning**: attackers can spam searches to push an offensive term into suggestions (Google bombing). Defences: unique-user thresholds, bot filtering, per-user dedupe (count each user once per query per day), anomaly detection on sudden spikes, manual review for high-impact prefixes.
- **A/B experimentation**: ship alternative snapshots/rankers keyed by experiment id; the CDN key includes `exp` bucket.

## 8. Scaling, bottlenecks & failure modes

| Concern | What happens | Mitigation |
|---|---|---|
| **Hot prefixes** (`a`, `the`, `how`) | Millions of identical requests | CDN + client caches, precomputed static JSON for ≤ 2-char prefixes, replicate widely |
| **Snapshot corruption / bad build** | All servers serve garbage | Checksums, validation tests (known-good prefixes, size delta < X %), canary rollout, instant rollback to previous version |
| **Memory growth** (k or L increases) | OOM | Radix tree / FST compression, cap prefix length (e.g. 30), evict long-tail queries, tune k |
| **Pipeline lag/failure** | Stale suggestions | Serve last snapshot (stale is OK), alert when data age > SLA, retry with idempotent jobs |
| **Thundering herd on deploy** | Cold caches after new snapshot | Warm-up (pre-run top prefixes), staggered rollout, CDN TTL jitter |
| **Spiky events** (celebrity death, sports final) | Trending query not in snapshot | Fast overlay path with minute-level latency, manual "injected suggestions" with expiry |
| **Region outage** | Users lose suggestions | Multi-region active-active; client falls back to local history; search still works |
| **Skewed shards** | Hot shard CPU high | Adaptive range split, more replicas for hot shards, route short prefixes to edge |
| **Abuse (bots hitting suggest)** | Cost/DoS | [Rate limit](03-rate-limiter.md) per IP/session, require min chars, bot detection, CDN shielding |
| **Privacy incidents** | Suggesting personal queries | Min unique users threshold, PII scrubbing, short retention, differential-privacy noise in counts, manual escalation |
| **10× scale (1.4 M QPS)** | CDN & replicas | CDN hit rate matters most; add regional replicas; shard by language/locale; precompute per-segment tries |

## 9. Trade-offs & alternatives

| Decision | Chosen | Alternative | When alternative wins |
|---|---|---|---|
| Structure | Trie/map with precomputed top-k | ES completion suggester | Need fuzzy/context filters and already operate ES; small team |
| Update model | Immutable snapshots + fast overlay | In-place incremental updates | Strict real-time requirement (e.g. social media trends in seconds) |
| Freshness | Minutes–hours | Seconds | News/social, at 10× cost/complexity |
| Sharding | Full replicas; shard only if needed | Prefix-range shards from day 1 | Corpus ≫ RAM (multi-language, billions of entities) |
| Ranking | Decayed popularity + CTR model | Pure frequency | MVP |
| Personalisation | Client-side merge / thin re-rank | Fully server-side personalised trie per user | Strong account-based products (needs per-user storage; poor cacheability) |
| Cache key | Normalised prefix + locale | Include user id | Only for personalised endpoints; destroys CDN hit rate |
| Fuzzy matching | Separate path | Integrated n-gram index | Mobile typing with frequent typos |

## 10. Follow-up questions (with answers)

1. **Why store top-k at each trie node instead of computing on the fly?** DFS of a short prefix's subtree can touch millions of nodes; storing top-k makes every lookup O(prefix length). The cost is memory (nodes × k × id size), which is cheap compared with latency.
2. **How does the trie get updated?** Mostly offline: aggregate query logs, rebuild a new immutable trie/prefix map and hot-swap. A small streaming "trending overlay" captures sudden changes. In-place updates need O(L·k) top-k fix-ups per change and locking, so we avoid them.
3. **How do you cut QPS at the backend?** Client debounce & cancellation, client/session caching, CDN caching with normalised keys, min prefix length, precomputed static responses for short prefixes, HTTP keep-alive.
4. **How would you shard the trie?** Prefix-range shards with adaptive boundaries from observed traffic, replicate hot shards; or hash on the first n chars with edge-cached tiny prefixes; or simply replicate the full trie since it fits in RAM and shard only by language.
5. **How do you rank suggestions?** Decayed query frequency + CTR + recency/trending boosts + locale/context; optionally a learned ranker; filter by safety and result-existence.
6. **How do you keep suggestions fresh without hammering the system?** Two-speed pipeline: hourly batch for the base index, minute-level stream for trending overlay; snapshots are cheap to distribute.
7. **How do you handle offensive or legally removed suggestions?** Blocklist at build and at query time; classifier + human review for sensitive prefixes; propagate removals via CDN purge; audit trail.
8. **What about privacy?** Aggregate over many users, require minimum distinct-user counts, scrub PII, short retention of raw logs, avoid user-specific data in shared caches, differential privacy for counts if needed.
9. **What is the latency budget?** ~100 ms total perceived; server p99 ≤ 50 ms; network dominates → edge/regional deployment, small payloads, HTTP/2, no blocking calls in the hot path.
10. **Trie vs Elasticsearch — which and why?** Trie/prefix map for the simplest, fastest, cheapest serving of pure prefix top-k with controlled memory; ES when you want fuzzy, filters (category/geo), and managed ops; ES completion suggester internally also uses an FST so it is "a trie in memory".
11. **How do you support typos?** Add fuzzy automata/edit-distance search over a vocabulary or n-gram index; a spell-correction model producing alternate prefixes, whose results are merged and re-ranked; limit to when exact prefix results are sparse.
12. **How do you detect trending queries?** Sliding-window heavy-hitters using Count-Min Sketch or Space-Saving with decayed counts, compared to a baseline (ratio vs last week) to avoid always showing evergreen heavy queries ([top-k](30-top-k-trending.md)).
13. **What if the pipeline is down for a day?** Serving continues from the last good snapshot (stale but fine); alert on data age; backfill on recovery. Serving must never depend on the pipeline's availability.

## 11. Level calibration

| Level | Expected |
|---|---|
| **Mid** | Describes a trie, sorts by frequency, mentions caching and that counts come from logs; rough QPS math; understands why to avoid DB `LIKE 'pre%'` at scale. |
| **Senior** | Precomputed top-k per node with memory math; offline snapshot build + atomic swap; client debouncing and CDN caching; sharding options and skew; trending via streaming; blocklist/privacy; metrics (latency, CTR); compares ES/Redis alternatives with reasons. |
| **Staff** | Treats relevance as a product: learned ranking with CTR/position-bias, experimentation platform via snapshots, privacy engineering (k-anonymity, DP), poisoning/abuse defence, multi-language/script design, regional placement vs. cost, fast-path vs. batch economics, SLOs for freshness *and* latency, operational runbooks for bad builds. Knows when to stop optimising (the data fits in RAM!). |

## 12. Pitfalls / red flags

- ❌ Suggesting from a SQL `LIKE 'prefix%'` on the query table at 100 K QPS.
- ❌ DFS the subtree on every request (no top-k precomputation).
- ❌ Updating the live trie on every search (write contention, thrashing) — or no plan to update at all.
- ❌ No client-side debounce/cancel → 25× the QPS.
- ❌ Shard by raw first letter without noticing skew; or hashing so prefixes are scattered across shards.
- ❌ Personalised results in the shared cache key (CDN hit-rate collapse) or personal queries leaking to others.
- ❌ Ignoring safety (offensive/PII suggestions) and abuse (query spamming).
- ❌ Making the serving path depend on the Kafka/Spark pipeline being healthy.
- ❌ Over-engineering sharding when 20 GB fits on one box — know your numbers.

## 13. Roadmap concepts used (cross-links) & sources

**In this repo**
- [Caching fundamentals & layers](../06-caching/01-caching-fundamentals-and-layers.md) · [Caching strategies](../06-caching/02-caching-strategies.md) · [CDN](../03-networking-dns-cdn/02-content-delivery-networks.md) · [HTTP](../03-networking-dns-cdn/03-http-tcp-udp.md)
- [Sharding & partitioning](../05-databases/04-sharding-and-partitioning.md) · [NoSQL types](../05-databases/02-nosql-types.md) · [LB algorithms](../04-load-balancing-and-app-layer/02-load-balancing-algorithms.md)
- [Kafka & event streaming](../07-asynchronism/05-kafka-and-event-streaming.md) · [Probabilistic data structures: trie, Count-Min Sketch](../12-distributed-systems-advanced/04-probabilistic-data-structures.md) · [Latency vs throughput](../01-foundations/04-latency-vs-throughput.md)
- Case studies: [Top-K / trending](30-top-k-trending.md) · [Search engine](27-search-engine.md) · [Distributed cache](05-distributed-cache.md) · [Rate limiter](03-rate-limiter.md)

**External**
- [system-design-primer — Design a key-value cache to save the results of the most recent web server queries (`query_cache`)](https://github.com/donnemartin/system-design-primer/tree/master/solutions/system_design/query_cache)
- [Elasticsearch — Suggesters (completion suggester, FST-based)](https://www.elastic.co/guide/en/elasticsearch/reference/current/search-suggesters.html)
- [Cormode & Muthukrishnan — An Improved Data Stream Summary: The Count-Min Sketch](https://sites.google.com/site/countminsketch/)
- [Apache Flink documentation — windowing & stateful stream processing](https://nightlies.apache.org/flink/flink-docs-stable/)
- [ByteByteGo system-design-101](https://github.com/ByteByteGoHq/system-design-101)
