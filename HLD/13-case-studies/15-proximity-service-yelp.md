# Design a Proximity Service (Yelp / Nearby Places)

> **Difficulty:** Medium · **Frequently reported at:** Meta, Google, Yelp, Amazon, Uber (appears in Alex Xu's *System Design Interview Vol. 2*, Grokking and ByteByteGo lists) · **Time budget:** 45 min
> **Roadmap topics exercised:** [Sharding](../05-databases/04-sharding-and-partitioning.md), [Caching](../06-caching/01-caching-fundamentals-and-layers.md), [Replication](../05-databases/03-replication.md), [SQL indexing](../05-databases/06-sql-tuning-and-indexing.md), [NoSQL types](../05-databases/02-nosql-types.md)

## 1. Problem statement & clarifying questions

Design a service that, given a user's location and a radius, returns **nearby businesses/places** (restaurants, gas stations), with business pages, reviews and photos.

**Ask:**
- *Read vs write mix?* (extremely read-heavy; businesses change rarely)
- *Radius options?* (0.5, 1, 2, 5, 20 km; max 20–50 km)
- *Scale?* 100M DAU, 200M businesses.
- *Business updates visible immediately?* (no — next-day or minutes is fine)
- *Ranking?* distance only, or relevance/rating/popularity? (assume distance + filters; mention ranking)
- *Moving objects?* no (that is [ride sharing](./14-ride-sharing-uber.md)). Static points.
- *Freshness / consistency?* eventual OK.

## 2. Requirements

**Functional**
1. Search businesses within radius of `(lat, lon)`, filterable by category / open now / rating.
2. Business CRUD by owners (rare writes).
3. View business details, reviews, photos.

**Out of scope:** review ranking ML, ads, map rendering ([Google Maps](./16-google-maps.md)), moving drivers.

**Non-functional:** latency p99 < 200 ms for search; availability 99.99% (reads); high read scalability; **eventual consistency** for business updates; low operational complexity.

## 3. Capacity estimation

```
Businesses                       = 200M
Per business record              ≈ 1 KB metadata (name, address, hours, category…)  → 200 GB
Geo index entry                  ≈ 8 B cell id + 8 B business_id = ~16 B (+ overhead ~ 64 B) → 200M × 64 B ≈ 13 GB
Photos                           = in object store, not in this tier

DAU                              = 100M
Searches / user / day            = 5          → 500M searches/day
Avg search QPS                   = 500M / 86,400 ≈ 5,800/s
Peak (×5, lunch/dinner)          ≈ 30,000 QPS
Business detail views            ≈ 3× search → ~17k/s avg
Business writes                  = 200M × 1%/month changes → 2M/mo ≈ 0.8 writes/s (negligible)
```
**Conclusions:** data is small (the whole geo index ≈ 13 GB fits in memory on one machine); the bottleneck is **read QPS** → replicate rather than shard for capacity; shard only for operational/failure isolation or if you add heavy per-business data. This is the key insight many candidates miss.

## 4. API design

```http
GET /v1/search/nearby?lat=37.7749&lon=-122.4194&radius=2000&category=cafe&open_now=true&limit=20&cursor=eyJ...
→ 200 { "businesses":[{"id":"b_81","name":"Blue Bottle","distanceM":340,"rating":4.6,"lat":..,"lon":..}], "nextCursor":"..." }

GET    /v1/businesses/{id}                       → full details (cached)
POST   /v1/businesses                            → create (owner auth)       Idempotency-Key header
PUT    /v1/businesses/{id}                       → update
DELETE /v1/businesses/{id}
GET    /v1/businesses/{id}/reviews?cursor=...
POST   /v1/businesses/{id}/reviews
```
Pagination uses **cursor** (distance + id tie-breaker) not offset. Radius capped server-side. Search is a pure read: safe to cache and to retry. See [API design](../03-networking-dns-cdn/04-rpc-grpc-rest-graphql.md).

## 5. Data model

**Business table** (source of truth) — relational is fine: small, relational with reviews, owners, hours. Shard by `business_id` only if needed; otherwise one primary + read replicas.

```sql
business(
  business_id BIGINT PK, owner_id BIGINT, name VARCHAR, category_id INT,
  lat DOUBLE, lon DOUBLE, address TEXT, city VARCHAR, country CHAR(2),
  hours JSON, rating_avg DECIMAL(2,1), rating_count INT, created_at, updated_at
);

-- Geo index table (the thing we query by location):
geo_index(
  cell_id    BIGINT/VARCHAR,       -- geohash prefix at fixed precision, or S2/H3 cell id
  business_id BIGINT,
  category_id INT,
  PRIMARY KEY (cell_id, business_id)       -- partition/shard key = cell_id
);
CREATE INDEX idx_geo_cat ON geo_index(cell_id, category_id);

review(review_id BIGINT PK, business_id BIGINT, user_id BIGINT, rating TINYINT, text TEXT, created_at TIMESTAMP);
-- index (business_id, created_at DESC); shard by business_id
```

Why not index raw `(lat, lon)` columns? A composite B-tree `(lat, lon)` can range on lat then filters lon among a huge band (a 2-km-tall strip across the whole planet) → inefficient. Two independent single-column indexes → intersect two large sets. A **single-dimension key that preserves locality** (geohash / S2 / H3 cell) turns 2-D proximity into a handful of 1-D prefix/equality lookups.

## 6. High-level architecture

```mermaid
flowchart LR
  C[Client] --> LB[Load Balancer / API GW]
  LB --> LBS[Location-Based Service - stateless, read-only]
  LB --> BS[Business Service - CRUD, details]
  LBS --> GC[("Geo index - Redis / in-memory replicas")]
  LBS --> BC[("Business cache - Redis")]
  BC --> RR[(Business DB - read replicas)]
  BS --> PRI[(Business DB - primary)]
  PRI --> RR
  PRI -->|CDC / nightly job| IDX[Geo index builder] --> GC
  BS --> OBJ[(Object store: photos)] --> CDN[CDN]
```

- **Location-Based Service (LBS):** stateless; receives `(lat, lon, radius)`, computes covering cells, fetches business ids from the geo index, fetches business records (batch `MGET`) from cache, filters/ranks by exact distance, returns page.
- **Business Service:** CRUD to primary DB; updates propagate to geo index via CDC/queue (eventually consistent; day-level OK for most fields).
- Reads scale by adding **LBS replicas + index replicas** (index is small; every node can hold a full copy).

**Search flow**
1. Client → LBS with `(lat, lon, r)`.
2. Map `r` → precision/level (e.g. 2 km → geohash precision 5 (~4.9 km cell) or 6 (~1.2 km)).
3. Compute cell of the point + 8 neighbours (or S2 `RegionCoverer` cells).
4. Fetch business ids for those cells (Redis `SMEMBERS cell:{id}` or SQL `WHERE cell_id IN (...)`).
5. Batch-load business details from cache; compute exact haversine distance; drop those > r; sort; paginate.
6. If < K results, expand to coarser precision / larger ring and repeat.

## 7. Deep dives

### 7.1 Geohash vs quadtree vs S2 (and H3)

**Geohash.** Encode lat/lon by alternately bisecting the ranges, interleave bits, base32: `9q8yy` (San Francisco). Longer prefix = smaller cell. Nearby points *mostly* share a prefix.

| Precision | Cell size (approx) | Typical use |
|---|---|---|
| 4 | 39 km × 19.5 km | city region |
| 5 | 4.9 km × 4.9 km | 5–20 km search |
| 6 | 1.2 km × 0.61 km | 1–2 km search |
| 7 | 153 m × 153 m | block level |

Gotchas:
- **Boundary problem:** two points 10 m apart may sit in different cells with totally different prefixes (e.g. across the equator/prime meridian or any cell boundary). Fix: always query the target cell **plus its 8 neighbours**.
- **Cells aren't squares near poles; sizes vary with latitude.**
- Prefix lengths are discrete (×4/×8 area jumps); choose precision so one cell ≥ radius, then filter exactly.
- **Uneven density:** one geohash cell in Manhattan has 100× the businesses of a rural one → variable result size. Expand-or-shrink strategy: if too many, query at finer precision, if too few, go coarser.

**Quadtree.** In-memory tree: root = whole world; each node splits into 4 quadrants when it holds more than N (say 100) businesses; leaves hold business ids; leaves are linked to neighbours.
- Query: descend to the leaf containing the point, collect from it and its neighbours; if not enough, climb to the parent and gather siblings.
- **Adaptive density** is the major benefit: dense downtown leaves are tiny; deserts are huge. Result-count per leaf is bounded.
- Memory: 200M points, N=100 → ~2M leaves, ~ +0.7M internal nodes ≈ 3M nodes × ~100 B ≈ 300 MB for the tree plus ~1.6 GB for ids → **~2 GB**, fits in RAM on each server.
- Cost: build at startup (a few minutes) — roll out gradually or load from a snapshot; updates are rare so rebuild nightly or apply incremental inserts (splits are local); no natural way to put it into a plain KV/SQL store; needs replication of a custom structure.

**Google S2 / Uber H3.** S2 maps the sphere onto a cube then onto a **Hilbert curve**, giving 64-bit cell IDs where numerically close IDs are spatially close; the `RegionCoverer` returns a small set of variable-level cells covering an arbitrary circle/polygon → perfect for "radius" search with `cell_id BETWEEN lo AND hi` range scans in a B-tree/LSM. H3 uses hexagons with uniform neighbour distance. Both fix geohash's boundary and distortion weaknesses.

| Criterion | Geohash | Quadtree | S2 / H3 |
|---|---|---|---|
| Implementation | Trivial; string ops | Custom in-memory | Library |
| Works in KV / SQL / Redis | ✅ prefix / equality | ❌ not natively | ✅ cell id ranges |
| Adaptive to density | ❌ fixed (but multi-precision) | ✅ | ⚠️ multi-level covering helps |
| Boundary handling | 8-neighbour query | neighbour pointers | covering handles it |
| Update cost | Delete+insert row | Tree mutation | Delete+insert row |
| Best for | Simple/medium scale, DB-native | Static dense data, in-memory | Large global systems |

**Decision:** *Geohash (or S2) cell ids in a KV/index table* for the baseline—simple, cacheable, shardable by cell—and mention **quadtree** when density skew matters (e.g. Yelp city search in dense areas) and **S2** for production-grade global correctness. Both Yelp-style and Alex-Xu answers accept geohash+Redis or SQL; the interviewer wants reasoning on trade-offs, not a specific winner.

### 7.2 Making the geo index fast and scalable

- **Option A — Redis:** `GEOADD`/`GEOSEARCH` (geohash score in a sorted set). One sorted-set key per region/category keeps sets < few million entries. Memory ≈ 13 GB for all businesses: replicate fully on N nodes.
- **Option B — SQL/NoSQL on `(cell_id, business_id)`:** query `WHERE cell_id IN (c0..c8)`; trivially cacheable per cell key (`cell:9q8yy` → list of business ids; TTL hours).
- **Option C — Elasticsearch/OpenSearch with `geo_point`/`geo_distance`:** once you need text + geo + filters + ranking together (BKD-tree under the hood). The usual production answer when search has facets; see [search engine](./27-search-engine.md).

**Scaling:** because the dataset is 13 GB: *replicate, don't shard*, for capacity. Shard (by cell prefix / region) only for locality, per-region failover, or when per-business payload grows. Shard by **geohash prefix** needs care for hot city shards (NYC) → use consistent hashing across finer prefixes or replicate hot shards ([hot shards](../05-databases/04-sharding-and-partitioning.md)).

### 7.3 Freshness: keeping the index in sync

Business writes are ≪ 1/s. Strategy: write to DB → CDC/outbox event → index builder updates `geo_index` rows and invalidates `cell:*` cache keys → search nodes (in-memory replicas) pick changes up via pub/sub or periodic reload. For deletes (permanently closed), a tombstone propagates within minutes; LBS also filters `status=closed` at business fetch (safety net). Business hours / "open now" evaluated at query time from the cached `hours` against local timezone, not indexed. See [CDC](../12-distributed-systems-advanced/06-gossip-quorum-crdt-and-cdc.md).

### 7.4 Ranking & pagination (brief)

Candidates (≤ 1–2k) are small enough to score in-process: `score = w1·distance_decay + w2·rating·log(reviews) + w3·open_now + personalization`. Pagination: snapshot candidate ids at first request and return a cursor encoding `(search_id, offset)` backed by short-TTL cache, or recompute deterministically with `(score, id)` tiebreak.

### 7.5 Worked example: radius query end to end

Query: user at `(37.7749, -122.4194)` (San Francisco), radius 1 km, category `cafe`.

```python
import math

BASE32 = "0123456789bcdefghjkmnpqrstuvwxyz"

def geohash_encode(lat, lon, precision=6):
    lat_rng, lon_rng, bits, bit, ch, even, out = [-90.0, 90.0], [-180.0, 180.0], [16, 8, 4, 2, 1], 0, 0, True, []
    while len(out) < precision:
        rng, val = (lon_rng, lon) if even else (lat_rng, lat)
        mid = (rng[0] + rng[1]) / 2
        if val >= mid:
            ch |= bits[bit]; rng[0] = mid
        else:
            rng[1] = mid
        even, bit = not even, bit + 1
        if bit == 5:
            out.append(BASE32[ch]); bit, ch = 0, 0
    return "".join(out)

def haversine_m(lat1, lon1, lat2, lon2):
    R = 6_371_000
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dphi, dl = p2 - p1, math.radians(lon2 - lon1)
    a = math.sin(dphi / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 2 * R * math.asin(math.sqrt(a))

print(geohash_encode(37.7749, -122.4194, 6))   # -> 9q8yyk  (a ~1.2 km x 0.6 km cell)
```
Steps the Location-Based Service performs:
1. Radius 1 km → precision 6 (cell ≈ 1.2 km × 0.6 km). Because the cell is *narrower than the radius* in one dimension, include the **8 neighbours** (and, for a strict guarantee, drop to precision 5 if the circle crosses a ring of neighbours).
2. `cells = [9q8yyk] + neighbours(9q8yyk)` → 9 keys. Compute neighbours with a library (`pygeohash`, `python-geohash`, S2's `GetEdgeNeighbors`) — never by string arithmetic.
3. Pipeline `SMEMBERS cell:{c}` for the 9 keys in one Redis round trip (typically 20–400 ids in a dense city).
4. `MGET biz:{id}` in one batch for lat/lon/category/hours (hot businesses are already in cache).
5. Filter `category == cafe`, exact `haversine_m(...) <= 1000`, compute `open_now` from the cached hours and the business timezone.
6. Sort by score, return the first page + cursor (`score`, `business_id`).

Latency budget: LB/gateway 5 ms + Redis pipeline 2 ms + business MGET 3 ms + filter/rank (≈ 400 candidates) 2 ms + serialization 3 ms ≈ **15–20 ms server time** — far below the 200 ms p99 goal, leaving room for network RTT and tail latency.

**Reference: the same query in Elasticsearch/OpenSearch** (when text + geo + filters live together):
```json
POST /businesses/_search
{
  "size": 20,
  "query": { "bool": {
    "filter": [
      { "term": { "category": "cafe" } },
      { "term": { "open_now_bucket": "mon-1900" } },
      { "geo_distance": { "distance": "1km", "location": { "lat": 37.7749, "lon": -122.4194 } } }
    ]
  } },
  "sort": [ { "_geo_distance": { "location": { "lat": 37.7749, "lon": -122.4194 }, "order": "asc", "unit": "m" } } ]
}
```
Internally Lucene indexes `geo_point` with a BKD tree (a k-d tree variant), prunes whole tree regions outside the circle, and then does exact-distance checks — conceptually the same "cover the region with cheap-to-test cells, then exact filter" idea as geohash/S2, packaged in one engine.

### 7.6 Ops, observability and rollout

- **Golden signals per tier:** LBS p50/p99 latency and error rate; cache hit ratio for `cell:*` and `biz:*` (target > 95% / > 99%); candidates-per-query histogram (detects too-coarse precision); empty-result rate (detects indexing gaps or wrong precision in sparse regions).
- **Index rebuild safety:** build the new geo index into a *versioned* key space (`cell:v42:*`), validate against the brute-force scan on a sample (e.g. 10k random queries, 100% result equality), then flip a single `index_version` config pointer; roll back by flipping it back. This blue/green index swap avoids serving a half-built index.
- **Data quality:** nightly job detects duplicates (same name + address within 30 m), invalid coordinates (0,0 "null island"), and businesses outside their claimed city; quarantine rather than index.
- **Abuse/limits:** per-API-key rate limits ([rate limiter](./03-rate-limiter.md)); cap `limit` ≤ 50 and `radius` ≤ 50 km to bound fan-out; scraping defence via behavioural throttling.

### 7.7 Extensions worth a sentence each

- **Reviews & photos:** reviews sharded by `business_id`, write ~ 10× business writes but still low QPS; rating aggregates maintained asynchronously (stream) not via `AVG()` on read; photos in object storage behind a CDN, thumbnails generated asynchronously.
- **Personalised ranking / "near me" feed:** retrieve by geo then re-rank with ML features (cuisine affinity, price tier, time of day); features precomputed in a feature store keyed by `(user_id)` and `(business_id)`.
- **Search along a route or in a polygon (neighbourhood):** use S2 `RegionCoverer` on the polyline/polygon to obtain a cell union, query each cell range; this is the main reason big systems favour S2 over geohash.
- **Real-time attributes (wait time, busy-ness):** keep out of the geo index; store as a small TTL'd key per business and join at ranking time.

## 8. Scaling, bottlenecks & failure modes

| Risk | Behaviour | Mitigation |
|---|---|---|
| Hot cell (Times Square, lunch hour) | One cache key hammered | Local in-process cache (1–5 s), key replication (`cell:x#1..#n`), request coalescing |
| Cache stampede after deploy | All nodes rebuild | Warm from snapshot, jittered TTLs, single-flight ([cache stampede](../06-caching/03-eviction-and-invalidation.md)) |
| Dense areas return thousands | Slow rank & big payloads | Finer cells, cap candidates, pre-aggregate by category |
| Index node loss | Reduced capacity | Replicas behind LB; each holds a full copy; stateless LBS |
| Stale data | Closed business shown | TTL bounds + status check at fetch |
| DB primary failure | Writes unavailable | Reads unaffected (replicas/cache); promote replica; writes are rare so acceptable downtime |
| Query at ocean/polar/antimeridian | Neighbour calc wraps wrong | Use library that handles wrap-around; clamp latitude |
| Region/geo failover | Wrong region served | Multi-region read replicas; GeoDNS routes users to nearest ([DNS](../03-networking-dns-cdn/01-domain-name-system.md)) |

**10×:** QPS 300k → add replicas + CDN-level caching of popular `cell+category` results (quantise lat/lon to cell centre so many users share cache keys!). That quantisation trick is a strong senior-level insight.

## 9. Trade-offs & alternatives

| Decision | A | B | Pick |
|---|---|---|---|
| Geo index | Geohash cells | Quadtree / S2 | Geohash baseline; S2/quadtree for density/global |
| Storage of index | SQL table | Redis/in-memory | Redis/in-memory replicas, SQL as source of truth |
| Scale strategy | Shard by cell | Replicate whole index | Replicate (data 13 GB); shard for isolation |
| Search backend | Home-grown | Elasticsearch | ES when text+filters; custom for pure radius |
| Consistency | Strong | Eventual | Eventual (rare writes, human-scale staleness OK) |
| Distance calc | Euclid on degrees | Haversine | Haversine (or equirectangular approx for short range) |

## 10. Follow-up questions (with answers)

1. **Why not `WHERE lat BETWEEN … AND lon BETWEEN …`?** A B-tree can only exploit one range efficiently; the second predicate scans a global strip. A 1-D locality-preserving key (geohash/S2) converts it to a few prefix lookups.
2. **How do you handle the geohash boundary problem?** Query the 8 neighbour cells in addition to the centre; then exact-distance filter.
3. **Search radius 20 km in a city vs the desert?** Choose precision by radius, then adaptively refine: finer if > limit candidates, coarser/expand rings if < limit. Quadtree does this natively.
4. **How do you support "open now" and category filters?** Category: secondary index/`(cell, category)` key or filter after fetch; open-now computed at query time from structured hours + timezone.
5. **How do you scale reads to 10× without sharding?** Replicate the in-memory index, CDN/edge cache for quantised-cell queries, local caches, cache business objects separately (details cached by id).
6. **How would the design change for moving objects (drivers)?** Constant high-rate writes invalidate "rarely updated" assumptions: in-memory sharded index with TTL, no DB index table — see [Uber](./14-ride-sharing-uber.md).
7. **How do you add a new business so it appears in search?** Write to DB; CDC event computes `cell_id` for its coordinates; insert into `geo_index`; invalidate that cell's cache key; visible within seconds–minutes.
8. **How do you rank by relevance not only distance?** Retrieve candidates by geo then score with features; if text query exists, use Elasticsearch with `function_score` combining BM25, `gauss` distance decay and rating.
9. **Which geohash precision for a 5 km radius?** The 3×3 block (centre + 8 neighbours) covers a circle of radius r from any point in the centre cell only if the cell edge ≥ r. Precision 5 cells are ~4.9 km, just short of 5 km, so either use precision 4 (39 × 19.5 km; over-fetches ~30× more area, then exact-filter) or stay at precision 5 and also pull the next ring. Rule: pick the finest precision whose cell edge is ≥ radius, accept some over-fetch, and exact-filter.
10. **What about privacy of user locations?** Don't log precise lat/lon for long; quantise to cell centre before caching/logging; retention limits; coarse location for analytics.
11. **How do you shard if the index grows 100× (e.g. includes all POIs, buildings)?** Shard by S2 cell range (parent level ~ 6–8) with consistent hashing; hot metro cells replicated; scatter-gather only for queries spanning shard boundaries.
12. **How do you test correctness?** Property tests: for random points, results of index query == brute-force haversine scan; fuzz around cell boundaries, poles, antimeridian.

## 11. Level calibration

| Level | Signals |
|---|---|
| **Mid** | Recognises need for spatial index; proposes geohash or quadtree; separates business DB from index; caching. |
| **Senior** | Does arithmetic showing 13 GB index and read-dominated load → replicate not shard; explains boundary problem, 8-neighbour query, adaptive precision; CDC for index freshness; handles dense vs sparse; hot-cell caching. |
| **Staff** | Compares geohash/quadtree/S2 on locality (Hilbert vs Z-order) and covering; quantised-cell query caching/CDN; Elasticsearch integration with ranking; global region strategy; correctness testing against brute force; privacy; evolution to moving objects. |

## 12. Pitfalls / red flags

- ❌ Indexing `(lat, lon)` with two B-trees and calling it done.
- ❌ Sharding the geo index "because scale" without computing that it's 13 GB.
- ❌ Forgetting neighbours (misses results at boundaries).
- ❌ Euclidean distance on raw degrees.
- ❌ Using offset pagination on a dynamic geo query.
- ❌ Treating this as the Uber problem (needless write-heavy machinery) or ignoring that writes are rare.
- ⚠️ Memorising "use geohash" without being able to explain precision vs radius.

## 13. Roadmap concepts used (cross-links) & sources

**In this repo:** [Sharding](../05-databases/04-sharding-and-partitioning.md) · [Replication](../05-databases/03-replication.md) · [SQL indexing](../05-databases/06-sql-tuning-and-indexing.md) · [NoSQL types](../05-databases/02-nosql-types.md) · [Cache strategies](../06-caching/02-caching-strategies.md) · [Redis](../06-caching/04-redis-and-distributed-caching.md) · [CDC](../12-distributed-systems-advanced/06-gossip-quorum-crdt-and-cdc.md) · [Back-of-envelope](../01-foundations/05-back-of-envelope-estimation.md) · [Ride sharing](./14-ride-sharing-uber.md) · [Google Maps](./16-google-maps.md) · [Search engine](./27-search-engine.md) · [Hotel booking](./29-hotel-booking-airbnb.md)

**External sources**
- [Geohash — Wikipedia](https://en.wikipedia.org/wiki/Geohash) · [Quadtree — Wikipedia](https://en.wikipedia.org/wiki/Quadtree)
- [S2 Geometry](http://s2geometry.io/) · [H3](https://h3geo.org/docs/) · [Uber's H3 post](https://www.uber.com/blog/h3/)
- [Redis GEOSEARCH](https://redis.io/docs/latest/commands/geosearch/)
- [Yelp Engineering Blog](https://engineeringblog.yelp.com/)
- Alex Xu, *System Design Interview – Volume 2*, "Proximity Service" chapter · [ByteByteGo system-design-101](https://github.com/ByteByteGoHq/system-design-101) · [system-design-primer](https://github.com/donnemartin/system-design-primer)
