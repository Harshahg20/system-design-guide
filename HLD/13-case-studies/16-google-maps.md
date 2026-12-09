# Design Google Maps (Maps, Routing, ETA, Navigation)

> **Difficulty:** Hard · **Frequently reported at:** Google, Uber, Lyft, Apple, Microsoft (listed in Alex Xu's *System Design Interview Vol. 2* and Hello Interview-style lists) · **Time budget:** 45 min
> **Roadmap topics exercised:** [CDN](../03-networking-dns-cdn/02-content-delivery-networks.md), [Caching](../06-caching/01-caching-fundamentals-and-layers.md), [Sharding](../05-databases/04-sharding-and-partitioning.md), [Kafka / streaming](../07-asynchronism/05-kafka-and-event-streaming.md), [Real-time communication](../03-networking-dns-cdn/05-realtime-communication.md)

## 1. Problem statement & clarifying questions

Design a mapping service: **render a map** (zoom/pan), **search places**, **compute routes** between A and B with **ETA**, and provide **turn-by-turn navigation** with live traffic and rerouting.

**Ask:**
- *Which pieces?* Map display, geocoding/search, routing, ETA, navigation, traffic? (assume: tiles, routing, ETA, navigation + traffic; geocoding as a black-box/see [proximity](./15-proximity-service-yelp.md))
- *Platforms:* mobile + web; offline maps? (mention only)
- *Scale:* 1B MAU, 5M concurrent navigating users peak?
- *Travel modes:* drive, walk, transit, bike? (driving primary; modes = different graph weights)
- *Real-time traffic?* yes — crowdsourced from users' GPS.
- *Accuracy:* ETA within ~10%; route computed < 1 s.
- *Map data updates:* roads change → weekly/monthly base map refresh; traffic every minute.

## 2. Requirements

**Functional**
1. Display map at any zoom level for any region (tile-based rendering).
2. Search for address/place → coordinates (geocoding); reverse-geocode.
3. Route computation between origin and destination (multiple alternatives) with ETA.
4. Turn-by-turn navigation with live location, rerouting on deviation/traffic.
5. Live traffic layer; incident reports.

**Out of scope:** street view, satellite imagery pipeline, transit schedules, ads, business reviews.

**Non-functional**
| Property | Target |
|---|---|
| Tile latency | < 100 ms from CDN; first paint quickly (progressive) |
| Route latency | < 1 s p95 for continental routes |
| Availability | 99.99% for tiles/routing; degrade to stale traffic |
| Consistency | Eventual (base map, traffic); strong not needed |
| Scale | Tiles dominate bandwidth; location firehose from navigating users |
| Mobile | Battery, data usage, intermittent connectivity → offline & delta-friendly |

## 3. Capacity estimation

**Map tiles.** Web-mercator pyramid: zoom level `z` has `4^z` tiles (256×256 or 512×512 px). Zoom 0 = 1 tile, z=21 ≈ 4.4e12 tiles.
```
Tiles up to z=15:  Σ 4^z (z=0..15) ≈ 1.43e9 tiles (global)
Vector tile avg size ≈ 20 KB (gzip/pbf) → 1.43e9 × 20 KB ≈ 28 TB   (up to z=15)
All zooms to z=21 only for populated land, realistically ~ a few hundred TB
Raster alternative: ~ 15–30 KB PNG → similar order but multiple styles ×
```
**Tile traffic.**
```
MAU = 1B ; DAU ≈ 300M ; sessions/day = 2 ; tiles/session ≈ 200 (pans, zooms)
Tile requests/day = 300M × 2 × 200 = 1.2e11 → 1.4M tiles/s average; peak ≈ 4M/s
Egress = 1.4M × 20 KB = 28 GB/s ≈ 224 Gbps avg (peak ~ 700 Gbps)
CDN hit ratio ≥ 99% (tiles are static, immutable per version) → origin ≈ 14k req/s
```
**Navigation location firehose.**
```
Concurrent navigating users (peak) = 5M
GPS ping every 5 s → 5M / 5 = 1M location writes/s at peak
Payload 50 B → 50 MB/s ingress (small); even at a 1M/s sustained rate that is 86B pings/day ≈ 4.3 TB/day if retained (real average is several times lower)
```
**Road graph.** World road network ≈ ~1B+ road segments (edges) and ~1B nodes order of magnitude (OSM planet has ~9B nodes but most are shape points; routable intersections ≈ hundreds of millions). Assume 500M nodes, 1B directed edges × ~32 B = 32 GB raw → fits in RAM of a big machine per continent shard; with hierarchy/preprocessing ~2–3× more.
**Routing QPS:** 300M DAU × 0.3 route requests + reroutes (navigation reroute every ~minute for 5M users = 80k/s!) → ~10k/s avg route queries from planning, plus reroute/ETA refresh load → size for ~100k route queries/s at peak, each ~ms with CH (below).

## 4. API design

```http
# Tiles (static, CDN-cacheable; versioned URL = immutable)
GET /tiles/v{version}/{style}/{z}/{x}/{y}.pbf          → vector tile (Mapbox Vector Tile / protobuf)
                                                          Cache-Control: public, max-age=31536000, immutable

# Geocoding
GET /v1/geocode?q=1600+Amphitheatre+Pkwy&bias=lat,lon  → [{placeId, lat, lon, formatted, confidence}]
GET /v1/reverse-geocode?lat=..&lon=..

# Routing
POST /v1/routes
{ "origin": {"lat":..,"lon":..}, "destination": {...}, "waypoints":[...],
  "mode":"DRIVE", "departAt":"now|ISO", "avoid":["tolls"], "alternatives":3 }
→ 200 { "routes":[ { "distanceM": 14200, "durationSec": 1260, "durationInTrafficSec": 1510,
         "polyline": "<encoded>", "steps":[{ "instruction":"Turn left onto Main St", "distanceM":300, "maneuver":"turn-left"}] } ] }

# Navigation session (stream)
WS /v1/navigation  client→server: {"lat","lon","speed","heading","ts"} (every few s) ;
                   server→client: {"reroute": {...}, "etaSec": 1380, "incidentAhead": {...}}
POST /v1/traffic/incidents  {type:"ACCIDENT", lat, lon}    # crowdsourced reports
```
Routes polylines are encoded (Google "encoded polyline" delta compression) to shrink payload. Auth by API key/OAuth + quota/rate limiting ([rate limiter](./03-rate-limiter.md)).

## 5. Data model

| Data | Store | Notes |
|---|---|---|
| Raw map source (OSM-like + proprietary + imagery-derived) | Object store / data lake | Batch ETL; versioned |
| **Tiles** | Object store (blob) keyed by `(version, z, x, y)` behind CDN | Precomputed for low zooms; dynamic/lazy generation for high zoom |
| **Road graph** (nodes, edges, attributes) | Partitioned binary files, loaded in memory by routing servers | Not an OLTP DB. Immutable per release |
| Edge speed profiles | Time-series store / key-value: `edge_id → 168 weekly buckets (7×24) of speed` | Historical average by hour-of-week |
| **Live traffic** | In-memory KV (`edge_id → current speed`, TTL ~5–10 min) | Updated by stream processor |
| Places / POIs | Search index + DB | See [proximity service](./15-proximity-service-yelp.md) |
| User location pings | Kafka → data lake | Ephemeral, privacy-controlled retention |

```text
edge(edge_id PK, from_node, to_node, length_m, road_class, free_flow_speed, turn_restrictions_ref, one_way, geometry_ref)
  -- partition key (graph storage): tile/cell id of from_node (S2/H3/geohash), so neighbouring edges are co-located
live_speed(edge_id → {speed_kph, confidence, updated_at})            -- Redis / in-memory shard by edge_id range
tile_index(version, z, x, y → object_key, etag)                      -- or directly path-addressed in blob storage
```
**Why not a graph database?** Routing hot loops need cache-friendly adjacency arrays, tight memory layout, and preprocessed hierarchies; custom in-memory structures are 100–1000× faster than generic graph DB traversal.

## 6. High-level architecture

```mermaid
flowchart TB
  subgraph Offline["Offline / batch pipeline"]
    SRC[Map sources: OSM, gov data, imagery, probe data] --> ETL[Cleaning, conflation, topology build]
    ETL --> GRAPH[Road graph builder]
    ETL --> TILEGEN[Tile generator: vector/raster per zoom]
    GRAPH --> CHB[Contraction Hierarchy preprocessing] --> GSTORE[(Graph shards - versioned)]
    TILEGEN --> TSTORE[(Tile object store)]
    PROBE[(Historical probe data)] --> SPD[Speed profile builder] --> PROF[(Edge speed profiles)]
  end
  subgraph Online
    C[Mobile / Web client] -->|tiles| CDN[CDN] --> TSTORE
    C -->|route / geocode| GW[API Gateway]
    GW --> RS[Routing Service] --> GS[(Graph shards in memory)]
    RS --> TR[(Live traffic cache)]
    RS --> PROF
    GW --> ETAS[ETA Service]
    GW --> GEO[Geocoding / Places]
    C -->|location pings| LOC[Location Ingest] --> K[[Kafka: probes]]
    K --> MM[Map matching] --> AGG[Segment speed aggregator] --> TR
    K --> LAKE[(Probe data lake)] --> PROBE
    NAV[Navigation Service] --> RS
    C <-->|WS| NAV
    NAV --> TR
  end
```

**Flows**
- **Render:** client computes visible tile coordinates `(z,x,y)` from viewport → requests tiles from CDN (parallel) → overlays vector styling on device (GPU). CDN miss → tile store (precomputed) → (rare) on-demand generation.
- **Route:** client → gateway → Routing Service: geocode endpoints → snap to nearest road edges → bidirectional CH/A* over the graph with traffic-aware weights → alternatives → polyline + steps → ETA Service refines.
- **Navigate:** WS session; pings → map matching to find current edge → check deviation; periodically recompute ETA against live traffic; push reroutes. 
- **Traffic update:** pings from all users → map matching → per-segment speeds averaged over a 1–2 min window → written to traffic cache → influences routing and ETA.

## 7. Deep dives

### 7.1 Map tiles and rendering

**Pyramid:** at zoom `z`, the world is a `2^z × 2^z` grid in Web Mercator (EPSG:3857). Tile coordinates from lat/lon:
```python
import math
def latlon_to_tile(lat, lon, z):
    n = 2 ** z
    x = int((lon + 180.0) / 360.0 * n)
    lat_rad = math.radians(lat)
    y = int((1.0 - math.asinh(math.tan(lat_rad)) / math.pi) / 2.0 * n)
    return x, y
```
**Raster vs vector tiles**

| | Raster (PNG/JPG) | Vector (protobuf, MVT) |
|---|---|---|
| Size | 15–50 KB | ~10–30 KB, smaller at similar detail |
| Styling | Baked on server; one set per style/DPI | Client styles on GPU: dark mode, language, rotation, smooth zoom |
| Overzoom | Blurry | Crisp, tiles reused over several zoom levels |
| Server cost | Render per style/resolution | Generate once; style on device |
| Client cost | Trivial | GPU rendering needed |

Vector is standard today (Google, Mapbox, Apple); raster is still used for satellite imagery.

**Generation strategy:** precompute all tiles up to ~z=12–14 (≈ 360M tiles cumulative at z=14 ≈ 358M); beyond that generate **lazily** and cache in the CDN/object store (long-tail areas rarely requested). Tile content is **immutable per map version** → URL includes version → `immutable` caching for a year, a new release just changes the path (no purge storms).

**Delivery:** CDN with multi-tier caching; pre-warm popular metros; client prefetches the neighbours + next zoom level; HTTP/2 or HTTP/3 multiplexing for dozens of small tile requests. Mobile offline: bundle per-region tile packs and graph pieces.

### 7.2 Road graph, partitioning and routing

**Model:** directed weighted graph `G=(V,E)`; node = intersection, edge = road segment; weight = travel time = `length / speed(edge, time)`; plus turn costs/restrictions (model via edge-based graph or per-node turn tables).

**Algorithms compared**

| Algorithm | Idea | Query time on continental graph | Notes |
|---|---|---|---|
| Dijkstra | Expand by smallest distance | seconds (explores ~millions of nodes) | Correct baseline; too slow alone |
| Bidirectional Dijkstra | Search from both ends | ~2× fewer nodes | Simple win |
| A* | Heuristic (straight-line / landmark ALT) toward target | faster, but admissible heuristic must be travel-time based (`dist / max_speed`) → weak | Good for local routes |
| **Contraction Hierarchies (CH)** | Preprocess: order nodes by "importance", contract least important first adding **shortcut edges** preserving shortest paths; query = bidirectional search only going "upward" in rank | **~sub-millisecond to few ms** | Preprocessing hours for a continent; weights mostly static |
| **Customizable CH / CRP / MLD** | Separate *topology* preprocessing from *weights* (metric customization in seconds) | few ms | Fits live traffic: recustomize weights every minute (used by OSRM-MLD, Microsoft CRP) |
| Hub labelling / transit nodes | Precomputed labels | µs | Huge memory |

**CH intuition.** Contract node `v`: for each pair of neighbours `(u,w)` where the shortest `u→w` path goes through `v`, add shortcut `u→w` with weight `w(u,v)+w(v,w)` (only if no witness path shorter exists). After contracting all nodes in order, the query runs a bidirectional Dijkstra where each side relaxes only edges going to *higher-ranked* nodes; paths meet at the top ("highways" in the hierarchy). Unpack shortcuts to get the real path.

**Traffic-awareness problem:** classic CH assumes fixed weights; live traffic changes weights every minute.
- Option 1: CH on **historical time-dependent profiles** (hour-of-week speeds), then correct the ETA with live traffic along the chosen path (cheap, most common).
- Option 2: **Customizable** hierarchies (CCH / MLD) → recompute weights over fixed topology in seconds, serve live routes.
- Option 3: Run A*/bidirectional Dijkstra with live weights only on a **local area**, use the precomputed hierarchy for the long-distance portion (hybrid).

**Partitioning a global graph.** Don't load the planet in one machine for latency isolation and RAM: partition into **regions** (e.g., via METIS / geographic cells) with a small **border-node overlay**: intra-region queries stay on one shard; cross-region queries use a **high-level overlay graph** on boundary nodes (precomputed shortest distances between border nodes), then expand the two end regions. Hierarchical routing = two levels (like highways vs local roads). Co-locate shards by region, replicate shards N×, route queries via geo-aware LB.

**Alternatives & multiple routes:** penalty method (inflate used edges, rerun), via-node plateaus, or k-shortest with similarity constraint. Preferences (avoid tolls/ferries) change edge weights/eligibility → separate hierarchy per profile (car/bike/foot).

### 7.3 ETA and traffic

**Segment speed estimation:** `probe pings → map-match → (edge, speed)` samples; aggregate with robust statistics (median/trimmed mean) over sliding windows (1–5 min); require min sample count else fall back to **historical profile** for that `(edge, hour-of-week)` and blend: `speed = α·live + (1−α)·historical` with α rising with sample count/confidence. Fill gaps with neighbouring edges' speeds and road class.

**Route ETA:** `ETA = Σ edge_len/speed_at_arrival_time + Σ turn/intersection delays`. For long routes, traffic seen now will have changed when the user gets there → use **time-dependent weights** (profile at predicted arrival time at each edge). ML models on top (Google/DeepMind used Graph Neural Networks over road segments, "supersegments") correct for systematic bias, special events, weather. Evaluate with MAPE against actual trip durations.

**Incidents:** crowdsourced reports + sudden speed collapse on many consecutive edges → incident events with TTL, fed to routing as closures/penalties.

### 7.4 Map matching (snapping GPS to roads)

GPS is noisy (±5–20 m; worse in urban canyons/tunnels). Taking the nearest road per ping creates jumps across parallel roads/ramps.
- **Candidate generation:** per ping, find edges within ~50 m using a spatial index (R-tree/S2 cells over edges).
- **HMM (Newson & Krumm 2009):** hidden state = road edge; **emission probability** from distance ping→edge (Gaussian); **transition probability** from the difference between great-circle distance of consecutive pings and the *route distance* between the candidate edges (exponential). **Viterbi** decodes the most likely edge sequence. Online (streaming) version uses a sliding window with delayed decisions.
- Uses: (1) feeding the traffic pipeline with correct segment speeds, (2) navigation current-position display, (3) detecting off-route (matching probability low / on a different edge than the route for N seconds → reroute).
- In tunnels: dead-reckoning with speed/heading/IMU until signal returns.

### 7.5 Navigation & rerouting (brief)
Client holds the route locally (works offline mid-trip). Server pushes updates only when ETA/route delta exceeds a threshold (e.g. new route saves > 2 min). Deviation → client requests reroute from current matched edge; server uses CH query from the current edge to destination (sub-10 ms compute), so rerouting is cheap even at 80k/s.

### 7.6 Worked example: bidirectional Dijkstra and a toy contraction

```python
import heapq

def dijkstra(graph, src, dst):
    """graph: {u: [(v, w), ...]} ; returns (dist, settled_nodes)"""
    dist, pq, settled = {src: 0}, [(0, src)], 0
    while pq:
        d, u = heapq.heappop(pq)
        if d > dist.get(u, float("inf")):
            continue
        settled += 1
        if u == dst:
            return d, settled
        for v, w in graph.get(u, []):
            nd = d + w
            if nd < dist.get(v, float("inf")):
                dist[v] = nd
                heapq.heappush(pq, (nd, v))
    return float("inf"), settled

# A -- B -- C -- D  (a local street chain) plus a fast "highway" A -> D of cost 5
g = {"A": [("B", 2), ("D", 5)], "B": [("A", 2), ("C", 2)], "C": [("B", 2), ("D", 2)], "D": [("C", 2), ("A", 5)]}
print(dijkstra(g, "A", "D"))     # (5, 4): the 5-cost shortcut wins, but plain Dijkstra still settles all 4 nodes
                                 # (A, B, C are cheaper than D) -- on a continental graph that is millions of nodes
```
**Toy contraction:** contract node `B` (lowest "importance"): neighbours `A` and `C` are connected only through `B` (A–B–C = 4), so add shortcut `A→C (4)` unless a **witness path** `A…C` of cost ≤ 4 exists without `B`. After contracting B and C, the graph is `A —5— D` plus shortcuts; the upward-only query "A→D" now settles only a couple of nodes regardless of how many local streets were contracted away. On a real continental graph the same idea reduces ~10⁷–10⁸ settled nodes to a few hundred–thousand.

Memory/time sanity for the interview (hedged, order-of-magnitude): preprocessing a continent-size CH takes minutes to hours on a big machine and a few GB of extra edges; queries run in ~1 ms; **customisable** variants (CCH/MLD) cut re-weighting to seconds at the cost of ~2–5× slower queries — the right trade when traffic changes every minute.

### 7.7 Tile pipeline, versioning and rollout

1. **Ingest & conflate:** merge sources (OSM extracts, authoritative gov data, probe-derived road changes, imagery ML) → resolve conflicts → topology validation (every road connected, no zero-length edges, one-way consistency, turn restrictions reference real edges).
2. **Build artefacts in lock step:** from one cleaned dataset, build both *tiles* and the *routing graph* so the map the user sees and the roads the router uses can't disagree (a classic bug: rendered road exists but isn't routable, or vice versa).
3. **Shard & publish:** tiles → object store under `/tiles/v{N}/…`; graph shards → versioned files; manifests list artefact checksums.
4. **Canary:** serve `v{N}` to ~1% of traffic / a few regions; compare routing results on a corpus of ~1M historical trips (distance, ETA, route similarity) against `v{N-1}`; block rollout on regressions (e.g. > 0.5% of routes changing by > 10%).
5. **Cut-over & rollback:** routing servers load the new graph alongside the old (blue/green) and flip atomically per region; tiles are immutable so rollback = pointing clients at the previous version path; keep N−1 and N−2 for slow-updating clients.

### 7.8 Offline maps and low-connectivity behaviour (brief)
Offline region = packed tile archive (single-file, range-addressable, e.g. MBTiles/PMTiles-style) + a compact routing subgraph (hierarchy included) + POI/geocoder index for the region (tens to hundreds of MB per metro). The device runs the same CH query locally; live traffic is unavailable so ETA uses historical profiles. On reconnect, reconcile: fetch newer tile version diffs, upload buffered probe pings (privacy-trimmed).

## 8. Scaling, bottlenecks & failure modes

| Risk | Behaviour | Mitigation |
|---|---|---|
| Tile bandwidth | 200–700 Gbps | CDN with ≥99% hit; vector tiles; immutable URLs; client caching/prefetch |
| Hot tiles (event, city) | CDN hot objects | Multi-tier CDN; tiles are small and replicated widely |
| New map version rollout | Mixed versions across devices | Versioned URLs; keep old version N−1 for weeks |
| Routing server memory | Graph too big | Region shards + border overlay; memory-mapped files; replicas |
| Traffic pipeline lag | Stale speeds | Windowed aggregation with watermarks; fall back to historical profile if `updated_at` older than TTL |
| Bad GPS/probe poisoning | False congestion | Outlier filtering, minimum distinct-device count, device reputation |
| Kafka/stream outage | No live traffic | Degrade to historical-profile ETAs; routing continues |
| Region outage | Region's routing down | Multi-region replicas of read-only graph shards; anycast/GeoDNS failover |
| Graph/data bug (one-way wrong) | Dangerous routes | Staged rollout, canary map release, validation tests on route corpus, human-edited fix path |
| Thundering reroute (big incident) | 10× reroute QPS | Rate limit/backoff; return cached alternative routes; don't send all users to the same alternate (add randomization/penalties to avoid herd congestion) |

**10×:** tiles scale by CDN; routing scales horizontally (stateless over immutable graph); traffic ingest by Kafka partitions keyed by geo cell.

## 9. Trade-offs & alternatives

| Decision | A | B | Pick |
|---|---|---|---|
| Tile format | Raster | Vector | Vector (flexibility, size) + raster for imagery |
| Tile generation | All precomputed | Lazy | Precompute low zooms; lazy high zooms |
| Routing algo | A* | CH/CCH | CH family with traffic correction; A* for local/dynamic |
| Traffic in routing | Re-preprocess | Customizable weights / profile + correction | Profiles + live correction; CCH if budget |
| Graph storage | Graph DB | In-memory partitioned arrays | In-memory arrays |
| Position updates | Always upload | Adaptive/batched | Adaptive; privacy-preserving aggregation |
| ETA | Formula | ML-corrected | Formula + ML residual model |

## 10. Follow-up questions (with answers)

1. **How many tiles exist and how do you store them?** `4^z` per level; up to z=15 ≈ 1.4B tiles; store as immutable blobs keyed by version/z/x/y (or packed archives like PMTiles/MBTiles) behind CDN; generate deep zooms lazily.
2. **Why is Dijkstra insufficient?** On a 500M-node graph a cross-country query explores a huge part of the graph (seconds); at 100k QPS you'd need thousands of cores. CH reduces to thousands of settled nodes.
3. **Why not precompute all-pairs shortest paths?** `N²` = 2.5e17 entries; impossible. Hierarchies/hub labels compress structure instead.
4. **How do you handle live traffic with CH?** Static CH on historical weights + live correction along path, or customizable CH/MLD re-customised each minute; full details above.
5. **How is ETA computed for a route that takes 3 hours?** Time-dependent: use predicted speeds when you'll *reach* each segment, not current speeds everywhere; ML smoothing.
6. **How do you detect that the user left the route?** Map-matched edge not on route for N seconds or matching probability below threshold → reroute from matched position.
7. **How do you reduce mobile data/battery?** Vector tiles, delta tile updates, prefetch along route over Wi-Fi, offline packs, adaptive GPS sampling, batch uploads of probes.
8. **How do you update the map when a road closes?** Incident layer overrides edge weights quickly (minutes); base graph fixed in next release; both serve until the new version supersedes.
9. **How do you shard the routing graph?** Geographic partitions with overlay of border nodes; queries confined to one shard if both ends inside, else two shards + overlay; replicas for QPS.
10. **How do you geocode an address?** Parse/normalise → inverted index over address components (Elasticsearch/custom trie + geo bias) → rank by match quality & user location; interpolate house numbers along street segments.
11. **How would you support public transit?** Time-expanded or time-dependent graph with timetables (GTFS) + walking links, RAPTOR algorithm; separate service combining realtime feeds.
12. **How do you protect user privacy in traffic data?** Anonymise/rotate device ids, strip trip endpoints (trim first/last 100–500 m), aggregate per segment with k-anonymity threshold before use.

## 11. Level calibration

| Level | Signals |
|---|---|
| **Mid** | Tile pyramid + CDN; graph with Dijkstra/A*; DB for geocoding; mentions caching. |
| **Senior** | Quantifies tiles and QPS; vector vs raster; explains why Dijkstra won't scale and describes CH or hierarchical partitioning; live traffic pipeline (probe → map matching → speed); ETA and rerouting flow. |
| **Staff** | CH vs CCH/MLD trade-off with traffic, border-overlay partitioning, HMM map matching, ML ETA with GNNs and evaluation, map release management/canary, privacy-preserving probes, herd-effect in rerouting, offline strategy, cost modelling. |

## 12. Pitfalls / red flags

- ❌ Serving tiles from application servers without CDN; no tile versioning/immutability.
- ❌ Putting the road network in a relational DB and running recursive CTE shortest paths.
- ❌ Ignoring traffic (static weights) or ignoring that traffic changes while you drive.
- ❌ Snapping each GPS point to the nearest road without context.
- ❌ Treating the world as a single graph on a single machine without partitioning story.
- ❌ Forgetting turn restrictions and one-way edges.
- ⚠️ Deep-diving the UI/rendering when interviewer wants routing & data pipeline (or the reverse).

## 13. Roadmap concepts used (cross-links) & sources

**In this repo:** [CDN](../03-networking-dns-cdn/02-content-delivery-networks.md) · [Caching](../06-caching/01-caching-fundamentals-and-layers.md) · [Sharding](../05-databases/04-sharding-and-partitioning.md) · [Kafka](../07-asynchronism/05-kafka-and-event-streaming.md) · [WebSockets](../03-networking-dns-cdn/05-realtime-communication.md) · [Back-of-envelope](../01-foundations/05-back-of-envelope-estimation.md) · [Proximity service](./15-proximity-service-yelp.md) · [Ride sharing](./14-ride-sharing-uber.md) · [Rate limiter](./03-rate-limiter.md) · LLD: [Ride sharing](../../LLD/06-lld-problems/27-ride-sharing.md)

**External sources**
- [Contraction hierarchies — Wikipedia](https://en.wikipedia.org/wiki/Contraction_hierarchy); Geisberger et al., "Exact Routing in Large Road Networks Using Contraction Hierarchies" (2012, Transportation Science)
- [OSRM](https://project-osrm.org/) · [Valhalla](https://github.com/valhalla/valhalla) · [GraphHopper](https://github.com/graphhopper/graphhopper)
- Newson & Krumm, "Hidden Markov Map Matching Through Noise and Sparseness" (ACM SIGSPATIAL 2009)
- [DeepMind: Traffic prediction with advanced Graph Neural Networks](https://deepmind.google/discover/blog/traffic-prediction-with-advanced-graph-neural-networks/)
- [Mapbox Vector Tile spec](https://github.com/mapbox/vector-tile-spec) · [OpenStreetMap](https://www.openstreetmap.org/) · [Google Maps coordinates & tiles guide](https://developers.google.com/maps/documentation/javascript/coordinates)
- [ByteByteGo system-design-101](https://github.com/ByteByteGoHq/system-design-101) · [system-design-primer](https://github.com/donnemartin/system-design-primer)
