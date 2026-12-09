# Design a Search Engine (Web Search)

> **Difficulty:** Hard · **Frequently reported at / Likely at:** Google, Microsoft (Bing), Amazon (product search), Elastic, LinkedIn, Pinterest; classic "design Google Search" / "design a document search system" prompt · **Time budget:** 45 min
> **Roadmap topics exercised:** [Sharding & partitioning](../05-databases/04-sharding-and-partitioning.md), [Replication](../05-databases/03-replication.md), [Caching layers](../06-caching/01-caching-fundamentals-and-layers.md), [Message queues](../07-asynchronism/01-message-queues.md), [Load balancing](../04-load-balancing-and-app-layer/01-load-balancers.md), [Probabilistic data structures](../12-distributed-systems-advanced/04-probabilistic-data-structures.md), [Back-of-envelope estimation](../01-foundations/05-back-of-envelope-estimation.md)

---

## 1. Problem statement & clarifying questions

Design a web-scale search engine: users type a text query and receive a ranked list of relevant pages in well under half a second. The system must **crawl** the web, **index** it, and **serve** queries.

| Area | Question | Assumption |
|---|---|---|
| Scope | Whole web, or a vertical (e-commerce, enterprise)? | Whole web, but design is reusable (the same pipeline powers site search). |
| Features | Plain keyword search? Phrase / boolean / filters? Snippets? Spell correction? Autocomplete? | Keywords + phrase + snippets + "did you mean". Autocomplete is a separate case ([typeahead](./08-autocomplete-typeahead.md)). |
| Freshness | How fresh must the index be? | News: minutes. General pages: days. Tiered crawl frequency. |
| Scale | Pages and QPS? | 50 B pages indexed, 100 k queries/s peak (≈ 8.5 B/day). |
| Ranking | Do we need personalization / ML ranking? | Design the pipeline with a pluggable multi-stage ranker; discuss BM25 + PageRank + ML re-rank. |
| Multi-language | Yes? | English first; tokenisation is pluggable per language. |
| Abuse | Spam, SEO manipulation? | Yes; spam filtering is part of the index pipeline. |

## 2. Requirements

**Functional**
- Crawl the web and discover new/changed pages ([web crawler case study](./07-web-crawler.md) covers the crawler in depth; here we summarise and focus on indexing + serving).
- Build an index supporting keyword, phrase, and filter queries.
- Return top-10 results with title, URL, snippet, in < 200 ms server-side.
- Ranking blends text relevance, page authority (PageRank / link graph), freshness, quality signals.

**Non-functional**
| Property | Target |
|---|---|
| Latency | p50 < 100 ms, p99 < 300 ms for query serving |
| Availability | 99.99 % for serving; crawling/indexing may degrade |
| Scalability | Linear: add shards for more documents, add replicas for more QPS |
| Freshness | Tiered: minutes (news) to weeks (tail) |
| Consistency | Eventual — index is built offline in batches/segments; stale results OK |
| Fault tolerance | Lose a machine or datacenter without losing results |

## 3. Capacity estimation

**Corpus**
- 50 B indexed pages. Average HTML ~100 KB; extracted text ~10 KB.
- Raw crawl store: 50 B × 100 KB = **5 PB** (compressed ~3–4× → ~1.5 PB).
- Extracted text: 50 B × 10 KB = **500 TB** (compressed ~150 TB).

**Inverted index**
- Avg 1 000 distinct-ish term occurrences per page after stop-word removal; assume ~300 unique terms per page.
- Postings: 50 B × 300 = 1.5 × 10¹³ postings.
- With compression (delta-encoded doc IDs + variable-byte / PForDelta / Elias-Fano; ~1–2 B per posting including positions-free freq): ~**20–30 TB**; with positions for phrase queries multiply by 2–4× → **~80 TB**. Say **~100 TB** index replicated ×3 ≈ **300 TB** hot on SSD/RAM-backed.
- Dictionary (vocabulary): ~1 B distinct tokens including numbers/typos/names; at ~20 B/term + pointer ≈ 30 GB (sharded; fits in RAM per-shard).

**Sharding**
- Per-machine capacity: ~1 TB of index on NVMe + 128 GB RAM for hot postings → 100 TB / 1 TB = **~100 shards (document partitions)**; in practice, thousands of smaller shards for balance (e.g. 5 000 shards × 20 GB). Replication ×3 → 15 000 index servers.
- Query fan-out to every shard (document-partitioned) → each query touches ~5 000 shard replicas in parallel (hence tail latency matters — see §7.4).

**QPS**
- 8.5 B/day / 86 400 = **~100 k QPS average**, peak 2–3× = **~300 k QPS**.
- Each query hits all doc-partitions: 300 k × 5 000 = 1.5 × 10⁹ shard-queries/s across the cluster ÷ 15 000 servers ≈ 100 k shard-queries/s per server — far too high for a disk/SSD-backed leaf (realistic: a few thousand/s). Therefore: **tiered index** — a small "top-tier" index of the highest-quality ~5 % of pages answers most queries; only on insufficient results fall back to lower tiers. Also result caching (§7.5). With tiers + caching, effective load is ~50× lower (≈ 2 k shard-queries/s per server — realistic with in-memory postings).

**Crawl bandwidth**
- Recrawl cycle: head pages daily, tail monthly. Average ~1 B pages/day × 100 KB = **100 TB/day ≈ 9.3 Gbit/s** sustained, plus DNS and robots.txt.

**Query-log storage**
- 8.5 B queries/day × 200 B = 1.7 TB/day — fuels spell-check, ranking learning-to-rank, trending ([top-K](./30-top-k-trending.md)).

## 4. API design

### 4.1 Search

```http
GET /v1/search?q=consistent+hashing+explained&page=1&lang=en&safe=on&filters=site:example.com
Headers: Accept-Language, X-Client-Region
-> 200 {
  "query": "consistent hashing explained",
  "corrected_query": null,
  "total_estimate": 1240000,
  "took_ms": 142,
  "results": [
     {"doc_id":"d_8821","url":"https://...","title":"...","snippet":"... <b>consistent hashing</b> ...","score":0.93}
  ],
  "next_page_token": "eyJvZmZzZXQiOjEwfQ=="
}
```
- **Pagination:** `page` is OK for ≤ 10 pages; deep paging (page 1000) is intentionally not supported — each shard would need to return `offset+limit` results. Use `search_after` cursors for systems that need it (Elasticsearch).

### 4.2 Internal APIs
```
gRPC Searcher.Query(QueryPlan) -> ShardResult{top_k doc_ids + scores}   # leaf shard
gRPC Indexer.AddBatch(DocumentBatch)                                   # index pipeline
gRPC DocStore.Get(doc_ids[]) -> {url,title,text snippets}              # snippet generation
POST /v1/admin/reindex?site=..    # webmaster request / sitemap ping
```
Auth: public search is anonymous (rate-limited by IP + bot detection, see [rate limiter](./03-rate-limiter.md)); internal gRPC uses mTLS.

## 5. Data model

| Store | Content | Tech choice & reasoning |
|---|---|---|
| **Crawl frontier** | URLs to fetch, priority, next-fetch time, per-host politeness | Distributed priority queue + per-host queues (Kafka/Bigtable) |
| **Raw document store** | Fetched HTML keyed by `url_hash` + fetch time | Distributed blob/wide-column (GFS/Colossus/Bigtable, HDFS, S3) — large, write-once, batch-read |
| **Document metadata (forward index)** | `doc_id → {url, title, lang, length, pagerank, quality, crawl_time, outlinks}` | Wide-column / KV (Bigtable, Cassandra); partition by `doc_id` |
| **Inverted index** | `term → postings list [(doc_id, tf, positions)]` | Custom immutable segment files (Lucene-like), memory-mapped |
| **Link graph** | `(src_doc, dst_doc)` edges | Offline graph store (HDFS/Parquet) processed by batch (MapReduce/Spark/Pregel) |
| **Query logs & click logs** | For ranking, spell-check, autocomplete | Append-only log → data lake |
| **Result cache** | `normalized_query → top-k` | Redis/Memcached + in-process cache |

**Inverted-index structure (conceptual):**

```
Dictionary (sorted, FST/trie):     Postings file:
  "hashing"  -> offset 0x91A0  ->  df=3.2M | [doc 7 (tf3), doc 19 (tf1), doc 44 (tf2) ... ] (delta-encoded, blocks of 128 w/ skip pointers)
  "consistent" -> ...              
Positions file (for phrase queries): doc 7 -> [4, 19, 77]
Doc-values / forward index:      doc_id -> {length, pagerank, ...}
```
- **doc_id** = dense 32/64-bit integer assigned per shard (not the URL hash) so delta-encoding stays tiny.
- **Document-partitioned (local) index:** each shard indexes a subset of documents and holds a *complete* inverted index for them. **Term-partitioned (global) index:** each shard holds the postings for a subset of *terms* (see §7.3 for the comparison).

## 6. High-level architecture

```mermaid
flowchart TB
    subgraph Offline["Offline: crawl and index pipeline"]
        FR["URL Frontier (priority + politeness)"]
        CR["Distributed Crawlers"]
        RAW[("Raw doc store (HDFS / blob)")]
        PARSE["Parse, extract text + links, language detect, dedupe (SimHash)"]
        SPAM["Spam / quality classifier"]
        LG[("Link graph")]
        PR["PageRank batch job (MapReduce / Pregel)"]
        IDX["Index builder: tokenize, stem, invert, compress"]
        SEG[("Immutable index segments (per shard)")]
    end
    subgraph Online["Online: serving"]
        U["User"] --> LB["Global LB / GeoDNS"]
        LB --> FE["Search Frontend / API"]
        FE --> QP["Query Processor: normalize, spell-correct, expand, rewrite"]
        FE --- RC[("Result Cache")]
        QP --> ROOT["Root Aggregator"]
        ROOT --> MID1["Mid-tier aggregator"]
        ROOT --> MID2["Mid-tier aggregator"]
        MID1 --> S1["Leaf shard replica set 1"]
        MID1 --> S2["Leaf shard replica set 2"]
        MID2 --> S3["Leaf shard replica set 3"]
        MID2 --> S4["Leaf shard replica set N"]
        ROOT --> RR["Re-ranker (ML / LTR)"]
        RR --> SN["Snippet generator"]
        SN --> DS[("Doc store")]
    end
    FR --> CR --> RAW --> PARSE --> SPAM --> IDX --> SEG
    PARSE --> LG --> PR --> IDX
    SEG -.deploy new segments.-> S1
    SEG -.-> S3
    CR -.new links.-> FR
    FE --> LOGS[("Query + click logs")]
    LOGS -.feeds.-> RR
```

### 6.1 Indexing flow (write path)
1. Crawler fetches URL (respecting robots.txt, per-host politeness), stores raw bytes + headers in the raw store.
2. Parser extracts visible text, title, anchors, outlinks; detects language; **near-duplicate detection** via SimHash/MinHash so mirrors don't pollute results.
3. Quality/spam classification; assign `doc_id`.
4. **Analysis chain**: lowercase → Unicode normalise → tokenise → stop-word handling → stemming/lemmatisation → (optional) synonyms/n-grams.
5. Invert: group `(term, doc_id, positions)` and write immutable **segments** (Lucene-style); background **merge** compacts segments.
6. Link graph edges are written; PageRank job periodically produces `doc_id → pagerank`, joined into doc-values.
7. New segments are shipped to leaf shards and atomically swapped in.

### 6.2 Query flow (read path)
1. Frontend normalises the query, checks the **result cache**.
2. **Query processor**: tokenise with the same analyser, spell-correct, expand synonyms, detect intent/entities, build a **query plan** (AND of terms, phrases, filters).
3. **Root aggregator** scatters to a mid-tier → each **leaf shard** (one replica per shard, chosen by load/latency) which: looks up each term in the dictionary, intersects postings lists (skipping with skip pointers), scores candidates with a cheap function (BM25 + static rank), keeps a local top-K (e.g. 1 000).
4. Aggregators gather and merge top-K lists → candidate set of ~1 000 docs.
5. **Re-ranker** (expensive ML model, GBDT/neural) re-scores the top ~200–1000 using hundreds of features (click-through, freshness, language match, personalization, anchor text).
6. Snippets: fetch doc text for top 10 from doc store, find best passages around query terms, highlight.
7. Cache and return; log query + impression.

## 7. Deep dives

### 7.1 Crawl → index pipeline, and building an inverted index

**Why inverted?** A forward index (doc → words) forces scanning all 50 B documents per query. An inverted index maps `term → sorted list of doc_ids`, turning search into a few list intersections.

**Building at scale (MapReduce flavour)**
```
Map:    (doc_id, text)            -> for each token: emit (term, (doc_id, pos))
Shuffle: group by term             (hash-partition by term range)
Reduce: (term, [(doc,pos)...])    -> sort by doc_id, compute tf, delta-encode, write postings
```
Modern engines do this per shard in-process (Lucene builds an in-memory buffer and flushes segments), then run a **merge policy** (tiered/LSM-like) to bound segment count. Updates are *append-only*: a changed doc = new version in a new segment + tombstone for the old — same LSM idea as [SQL tuning/LSM](../05-databases/06-sql-tuning-and-indexing.md).

**Compression matters** because query speed is bound by memory/IO bandwidth: store postings as **gaps** (`d1, d2-d1, ...`), encode with **variable-byte**, **PForDelta**, **Simple-8b** or **Elias–Fano**/roaring bitmaps for dense lists; add **skip pointers** every 128 entries to jump during intersection.

**Freshness: tiers and real-time index.**
- Base index (big, rebuilt/merged daily-weekly) + **real-time index** (small, in-memory, updated within seconds for news/social) + deletions bitmap. Queries consult all and merge. Google's Caffeine moved from batch rebuilds to continuous incremental updates.
- Crawl priority from change-rate estimation, PageRank, and sitemaps; see [web crawler](./07-web-crawler.md).

**Duplicate detection:** exact (content hash) and near-duplicate (SimHash 64-bit with Hamming distance ≤ 3, or MinHash+LSH). Keep canonical URL, merge anchor text.

### 7.2 Ranking: BM25, PageRank, and learning-to-rank

**Stage 1 — text relevance: TF-IDF → BM25.**

TF-IDF: `score(q,d) = Σ tf(t,d) · log(N / df(t))` — rare terms count more, repeated terms count more (linearly — too much).

**BM25** adds saturation and length normalisation:

```
BM25(q,d) = Σ_t  IDF(t) · [ tf(t,d)·(k1+1) ] / [ tf(t,d) + k1·(1 − b + b·|d|/avgdl) ]
IDF(t)    = ln( 1 + (N − df(t) + 0.5) / (df(t) + 0.5) )
k1 ≈ 1.2–2.0 (tf saturation),  b ≈ 0.75 (length normalisation)
```
Worked intuition: a term appearing 3× in a 100-word page beats the same 3× in a 10 000-word page; the 20th occurrence adds almost nothing (saturation) — it resists keyword stuffing. Fields (title, anchor text, body, URL) are scored separately (BM25F) and weighted — a title match is worth more.

**Stage 2 — authority: PageRank.** A page is important if important pages link to it. With damping `d = 0.85`:

```
PR(p) = (1 − d)/N + d · Σ_{q → p}  PR(q) / outdeg(q)
```
Computed iteratively (power iteration, ~30–50 rounds) as a **batch graph job** (MapReduce / Pregel / Spark GraphX): each iteration = one MapReduce pass sending `PR(q)/outdeg(q)` along edges, summing at the destination. Dangling nodes redistribute mass uniformly; spam link-farms countered by TrustRank and link-quality demotion. PageRank is **query-independent** → stored as a doc-value and used at scoring time (cheap).

**Stage 3 — learning-to-rank.** Take top ~500 candidates, build features (BM25 per field, PageRank, click-through rate, dwell time, freshness, URL depth, HTTPS, language match, device, location, query-doc embedding similarity), score with **LambdaMART (GBDT)** or a neural cross-encoder, optimise NDCG. Training labels come from human raters (quality guidelines) + click logs (with position-bias correction). Two-stage design is key: cheap scorer over millions, expensive scorer over hundreds.

**Semantic/vector layer:** modern engines add **dense-embedding retrieval** (ANN: HNSW / IVF-PQ) alongside lexical retrieval and fuse (e.g. reciprocal rank fusion) — fixes vocabulary mismatch ("car" vs "automobile").

### 7.3 Sharding the index: document vs term partitioning

| | **Document-partitioned (local index)** | **Term-partitioned (global index)** |
|---|---|---|
| Layout | Shard i holds full inverted index for docs subset i | Shard j holds postings for terms subset j across all docs |
| Query | Fan out to **all** shards; each returns local top-K; merge | Contact only shards owning the query terms; ship long postings lists to a coordinator for intersection |
| Latency | Bound by slowest shard (tail latency) | Network transfer of big postings lists (e.g. "the") |
| Load balance | Even; adding docs spreads evenly | Skewed: hot terms ("covid", "iphone") create hot shards |
| Updates | Local, cheap; new doc touches 1 shard | One doc touches many shards (all its terms) |
| Failure | Lose a shard = lose a fraction of docs (graceful) | Lose a shard = lose all queries containing its terms |
| Used by | Google, Lucene/Elasticsearch/Solr, Bing (in practice) | Early research systems; niche |

**Chosen: document-partitioned** with replication for QPS and fault tolerance, plus **tiering** (hot/high-quality tier, then bulk, then archive) so most queries don't fan out to everything. Shard placement via consistent hashing of doc_id or by crawl-batch; each shard is replicated 3+× across racks/zones ([replication](../05-databases/03-replication.md)). To avoid "scatter to 5 000 shards for every query", organisations additionally use **topical/cluster-based partitioning** (route a query to the few shards likely to hold relevant docs) at the cost of recall.

### 7.4 Query processing and tail latency

- **Parsing & rewriting:** normalise (`Café`→`cafe`), spell-correct (noisy-channel model over query logs, edit distance ≤ 2 using a BK-tree/FST or SymSpell), expand with synonyms, detect operators (`site:`, quotes, `-term`).
- **Retrieval algorithms:** *Term-at-a-time* vs *document-at-a-time* (DAAT) with **WAND / Block-Max WAND** dynamic pruning: skip documents whose upper-bound score cannot enter the current top-K heap — 5–10× speedup on disjunctive queries.
- **Phrase queries:** intersect on doc_id, then verify positions (`pos(w2) = pos(w1)+1`). Cheaper alternatives: index common bigrams/shingles ("new york").
- **Tail latency at fan-out (the Tail-at-Scale problem):** with 5 000 parallel shard calls, if each has p99 = 100 ms, P(at least one slow) = 1 − 0.99⁵⁰⁰⁰ ≈ 100 %. Mitigations: **hedged requests** (send to a second replica after p95 time), **tied requests** (cancel the other when one starts), **partial results** with a hard timeout (return top-K from 99 % of shards and mark degraded), canary/slow-machine ejection, and per-shard in-memory serving.
- **Early termination:** order postings by static quality (champion lists / impact-ordered indexes) so the top results appear first; stop after enough good candidates.
- **Caching hierarchy:** (1) full-query result cache (head queries — about 30–50 % of traffic repeats), (2) postings-list cache for hot terms on each leaf, (3) snippet/doc cache. Invalidate by TTL + index version bump ([eviction & invalidation](../06-caching/03-eviction-and-invalidation.md)).

### 7.5 Snippets, spell-check, and abuse (briefly)
Snippet = pick passages with highest density of query terms; store compressed doc text in a doc store keyed by `doc_id` colocated with the shard. Spell-check candidates generated from query logs (what others typed next). Bot/abuse: rate limit by IP/token, CAPTCHAs, scraping detection.

## 8. Scaling, bottlenecks & failure modes

| Risk | What happens | Mitigation |
|---|---|---|
| **Slow shard / straggler** | p99 explodes at high fan-out | Hedged requests, replica selection by queue depth, timeouts → partial results |
| **Hot queries** (breaking news) | Sudden QPS spike on tiny term set | Result cache with request coalescing, real-time index tier, pre-warm trending queries from [top-K](./30-top-k-trending.md) pipeline |
| **Bad index push** | Corrupt/empty segment breaks serving | Canary shard deploys, checksum validation, atomic segment swap, rollback to previous version |
| **Replica loss** | Reduced capacity | RF ≥ 3 across zones; replace and re-sync from peers/segment store |
| **Datacenter failure** | Region down | Full serving stack per region (each holds a full index copy); GeoDNS/anycast failover |
| **Crawler traps / spam farms** | Frontier floods with junk | Depth/host limits, URL normalisation, quality scoring, domain-level budgets |
| **Index growth** | Shards exceed memory | Split shards (re-shard by doc_id range), push tail docs to a cold tier on cheaper storage, prune low-quality docs |
| **Query of death** | A pathological query crashes leaf (regex, huge OR) | Query complexity limits, sandboxed evaluation, per-query CPU/time budget |
| **Thundering herd on cache expiry** | Backend stampede | Single-flight, soft TTL + background refresh |
| **Clock/ordering issues in freshness** | Old version overrides new | Version = crawl timestamp; highest wins on merge |

At **10×** (500 B pages, 3 M QPS): index size goes from 100 TB to 1 PB → many more shards; fan-out cost dominates, so hierarchical tiers and semantic routing become mandatory; ranking cost per query must be amortised with caching and cascades; energy/hardware cost becomes the main constraint.

## 9. Trade-offs & alternatives

| Decision | Choice | Alternative | Why |
|---|---|---|---|
| Partitioning | Document-partitioned | Term-partitioned | Balanced load, graceful degradation, cheap updates |
| Index update | Immutable segments + merge | In-place update | Lock-free reads, sequential IO, cache-friendly |
| Ranking | Multi-stage cascade | Single expensive model | Latency budget |
| Freshness | Base + real-time index | Full periodic rebuild | Minutes-level freshness without rebuild cost |
| Consistency | Eventual | Strong | Search tolerates staleness; availability wins ([CAP](../02-cap-consistency-availability/01-cap-theorem.md)) |
| Exact vs approximate | Approx top-K with pruning | Exhaustive scoring | 10× less CPU, tiny recall loss |
| Build vs buy | Elasticsearch/OpenSearch/Solr for ≤ 10 B docs | Custom engine for web scale | Operational cost vs control |
| Result completeness | Partial results on timeout | Wait for all shards | User prefers fast 99 % answer |

## 10. Follow-up questions (with answers)

1. **How does an inverted index handle multi-term AND queries efficiently?** Fetch each term's postings, start with the shortest list, and intersect using skip pointers or galloping/binary search into longer lists; complexity ≈ O(n_short · log n_long). Dense lists as bitmaps allow bitwise AND.
2. **How do you support phrase search?** Store positions per posting; intersect on doc_id, then check position adjacency. Pre-index frequent bigrams as pseudo-terms to avoid position-heavy joins.
3. **TF-IDF vs BM25?** BM25 saturates term frequency (diminishing returns) and normalises for document length, using tunable `k1`, `b`; empirically stronger and resists keyword stuffing.
4. **How is PageRank computed on billions of nodes?** Iterative power method distributed as a graph batch job: each iteration scatters rank along out-edges and gathers sums; partitioned by node; converges in ~30–50 iterations; stored as a static doc score. Handles dangling nodes and teleportation.
5. **How do you keep the index fresh without rebuilding it?** LSM-style segments: small real-time segments for new/changed docs, deletion tombstones, background merges; prioritised recrawl of high-change pages.
6. **What happens when one shard is slow?** Hedged requests to another replica, a hard per-query deadline, return partial results flagged degraded; long-term, eject the slow node.
7. **How would you add typo tolerance?** Query-log-based noisy-channel correction; candidate generation with edit-distance ≤ 2 via SymSpell or an FST; rank candidates by `P(query) · P(typo|candidate)`; auto-correct only when confidence high, else "did you mean".
8. **How do you avoid returning duplicates (mirror sites)?** SimHash/MinHash at index time → canonical clusters; show one result per cluster; pass link-equity to the canonical.
9. **How do you update ranking without downtime?** Ranking models are versioned artifacts; A/B test via interleaving on a query slice; roll forward gradually; keep previous version for rollback. Static features (PageRank) are doc-values refreshed with segment rebuilds.
10. **How would you scale to double the QPS?** Add replicas (stateless horizontal read scaling) — index is read-only, so replicas are cheap; add result-cache capacity; don't add shards unless corpus grows.
11. **Why not just use Elasticsearch?** For ≤ ~10 B docs/ enterprise search, yes. At web scale you need custom tiers, specialised compression, a custom ranking cascade, and a purpose-built crawler/graph pipeline. Also mention the cost of ES's `_source`/doc-values overhead.
12. **How do you personalise results without ruining cacheability?** Cache the non-personalised candidate list keyed by normalised query; apply personalisation as a re-rank step on the top-N using a small user profile; privacy: keep user features server-side with consent.
13. **How do you handle languages like Chinese/Japanese with no whitespace?** Language-specific analysers (dictionary segmentation, or character n-grams/bigrams); detect language at index time and tag the doc.

## 11. Level calibration

| Level | Expectation |
|---|---|
| **Mid** | Draws crawler → index → serving; explains the inverted index with a small example; mentions TF-IDF; shards the index and caches results; handles basic capacity math. |
| **Senior** | Doc- vs term-partitioning trade-offs; BM25 formula intuition; PageRank as an offline batch job; multi-stage ranking; index segments & merging; tail-latency mitigations (hedging, partial results); capacity math for index size and shard counts; freshness tiers. |
| **Staff** | Full pipeline economics (cost per query), tiered index with early termination (WAND), ML ranking lifecycle (training data, position bias, interleaved experiments), safe index deployment and rollback, spam/adversarial robustness, semantic retrieval fusion, multi-region serving, and org-level concerns (privacy, freshness SLAs per vertical). |

## 12. Pitfalls / red flags

- 🔴 Proposing `LIKE '%term%'` on SQL, or a single Elasticsearch box, for web scale.
- 🔴 Computing PageRank/BM25 for every doc at query time.
- 🔴 Ignoring fan-out tail latency; assuming every shard answers in the mean time.
- 🔴 Mutating index files in place under live traffic.
- 🔴 Forgetting spam, duplicates, and robots.txt/politeness.
- 🔴 Skipping capacity maths for the index (can't say how many shards/why).
- 🔴 Deep pagination via `OFFSET` across shards.
- ⚠️ Treating ranking as only one formula (no cascade, no feedback loop).

## 13. Roadmap concepts used (cross-links) & sources

**In this repo**
- [Sharding & partitioning](../05-databases/04-sharding-and-partitioning.md) · [Replication](../05-databases/03-replication.md) · [NoSQL types](../05-databases/02-nosql-types.md) · [SQL tuning & indexing (B-tree, LSM)](../05-databases/06-sql-tuning-and-indexing.md)
- [Caching fundamentals](../06-caching/01-caching-fundamentals-and-layers.md) · [Eviction & invalidation](../06-caching/03-eviction-and-invalidation.md)
- [Load balancers](../04-load-balancing-and-app-layer/01-load-balancers.md) · [Message queues](../07-asynchronism/01-message-queues.md) · [Kafka](../07-asynchronism/05-kafka-and-event-streaming.md)
- [Bloom filters, trie, skip list, Count-Min](../12-distributed-systems-advanced/04-probabilistic-data-structures.md) · [DNS & GeoDNS](../03-networking-dns-cdn/01-domain-name-system.md)
- Related cases: [Web crawler](./07-web-crawler.md) · [Autocomplete / typeahead](./08-autocomplete-typeahead.md) · [Top-K trending](./30-top-k-trending.md) · [Distributed cache](./05-distributed-cache.md) · [Distributed KV store](./04-distributed-key-value-store.md)
- LLD: [In-memory file system](../../LLD/06-lld-problems/34-in-memory-file-system.md) · [LRU cache](../../LLD/06-lld-problems/13-lru-cache.md)

**External sources**
- Brin & Page — [The Anatomy of a Large-Scale Hypertextual Web Search Engine](http://infolab.stanford.edu/~backrub/google.html)
- Dean — [Challenges in Building Large-Scale Information Retrieval Systems (WSDM 2009 keynote)](https://research.google/pubs/web-search-for-a-planet-the-google-cluster-architecture/)
- Dean & Barroso — [The Tail at Scale (CACM 2013)](https://research.google/pubs/the-tail-at-scale/)
- Manning, Raghavan, Schütze — [Introduction to Information Retrieval (free online)](https://nlp.stanford.edu/IR-book/)
- Robertson & Zaragoza — [The Probabilistic Relevance Framework: BM25 and Beyond](https://www.staff.city.ac.uk/~sbrp622/papers/foundations_bm25_review.pdf)
- Apache Lucene — [Index file formats](https://lucene.apache.org/core/9_0_0/core/org/apache/lucene/codecs/lucene90/package-summary.html) · Elastic — [How Elasticsearch works](https://www.elastic.co/guide/en/elasticsearch/reference/current/scalability.html)
- Google — [Our new search index: Caffeine](https://googleblog.blogspot.com/2010/06/our-new-search-index-caffeine.html)
- Ding & Suel — [Faster Top-k Document Retrieval Using Block-Max Indexes (SIGIR 2011)](https://dl.acm.org/doi/10.1145/2009916.2010048)
- [system-design-primer: Design a web crawler / search](https://github.com/donnemartin/system-design-primer) · [ByteByteGo system-design-101](https://github.com/ByteByteGoHq/system-design-101)
