# Design a Ride-Sharing Service (Uber / Lyft / Ola)

> **Difficulty:** Hard · **Frequently reported at:** Uber, Lyft, Google, Meta, Amazon, Ola/Swiggy (a staple in Grokking / ByteByteGo / Hello Interview lists) · **Time budget:** 45 min
> **Roadmap topics exercised:** [Sharding](../05-databases/04-sharding-and-partitioning.md), [Real-time communication](../03-networking-dns-cdn/05-realtime-communication.md), [Kafka / streaming](../07-asynchronism/05-kafka-and-event-streaming.md), [Caching](../06-caching/04-redis-and-distributed-caching.md), [Distributed locking](../12-distributed-systems-advanced/05-distributed-locking-and-id-generation.md), [Consensus/membership](../12-distributed-systems-advanced/06-gossip-quorum-crdt-and-cdc.md)
> **LLD sibling:** [Ride-sharing (LLD)](../../LLD/06-lld-problems/27-ride-sharing.md)

## 1. Problem statement & clarifying questions

Design a platform where **riders request a ride**, nearby **drivers are matched**, the rider **tracks the driver live**, the trip is metered and **paid**.

**Ask:**
- *Scope:* just the rider↔driver matching & tracking, or also pricing, payments, pooling, scheduled rides? (assume: request, match, track, trip lifecycle, ETA, surge-lite; payments is a black box → see [payment system](./20-payment-system.md))
- *Scale:* DAU riders, active drivers, cities? How often do drivers report location? (assume Uber-class)
- *Matching objective:* nearest driver, lowest ETA, global batching? (start with nearest-ETA, discuss batching)
- *Consistency:* can a driver be offered two trips at once? (no)
- *Latency:* match within ~ few seconds; driver location freshness ≤ 5 s
- *Geo:* global, but each city is largely independent → natural partition.

**Assumptions:** 100M MAU, 20M rides/day, 1M concurrently active drivers globally at peak, GPS ping every 4 s, cities largely independent.

## 2. Requirements

**Functional**
1. Rider sees nearby available drivers & fare/ETA estimate.
2. Rider requests ride (pickup, destination, type); system matches a driver; driver accepts/declines.
3. Rider and driver see each other's live location during pickup and trip.
4. Trip lifecycle: requested → matched → driver arriving → in progress → completed → paid; cancellation.
5. Fare calculation incl. surge; ratings (out of scope: pooling, scheduled rides, driver onboarding).

**Non-functional**
| Property | Target |
|---|---|
| Latency | Request→match < 5 s p95 (ideal < 1 s of compute); location propagation < 2–3 s |
| Availability | 99.99% for request/match; degrade (stale locations) rather than fail |
| Consistency | **Strong for trip assignment** (a driver is in ≤1 active trip; a trip has ≤1 driver). Eventual for location, ratings, history |
| Scale | ~250k location writes/s, 10k+ ride requests/s peak |
| Durability | Trip & payment records durable; location history best-effort/analytics |

## 3. Capacity estimation

```
Active drivers (peak)       = 1M concurrent
Location update interval    = 4 s
Location write QPS          = 1M / 4 = 250,000 writes/s
Payload per ping            ≈ 100 B (driver_id, lat, lon, heading, speed, ts, status)
Ingress bandwidth           = 250k × 100 B = 25 MB/s ≈ 200 Mbps (trivial)
Daily location volume       = 250k × 86,400 ≈ 2.2e10 pings/day ≈ 2.2 TB/day (if archived to data lake)
```
```
Rides/day                   = 20M → 230 rides/s avg; peak 5–10x ≈ 2k/s (Friday night, per-city spikes bigger)
Rider app opens + map views = 100M MAU × 10% DAU × 10 views = ~100M nearby-driver queries/day ≈ 1.2k/s avg, ~10k/s peak
Rider tracking             = 2M concurrent in trip/pickup × 1 update / 2 s = 1M push msgs/s to riders
Trip rows                   = 20M/day × ~1 KB = 20 GB/day ≈ 7 TB/yr  (small!)
In-memory driver index      = 1M drivers × ~64 B = 64 MB (!) — fits in RAM on one node; shard by city for QPS & isolation
```
Insight to state out loud: **the hot data (current locations) is tiny but the write rate is huge**; the durable data (trips) is modest. So: in-memory geo index sharded by region + Kafka for the location firehose + relational/NewSQL for trips.

## 4. API design

```http
# Rider
GET  /v1/drivers/nearby?lat=12.97&lon=77.59&radius=2000&type=ECONOMY      → [{driverId, lat, lon, heading, etaSec}]
POST /v1/fare-estimates       { pickup:{lat,lon}, dropoff:{lat,lon}, type } → { fareRange, surge:1.4, etaPickupSec, quoteId, expiresAt }
POST /v1/rides                { quoteId, pickup, dropoff, type, paymentMethodId }
     Idempotency-Key: <uuid>                                               → 202 { rideId, status:"MATCHING" }
GET  /v1/rides/{rideId}                                                      → { status, driver, vehicle, etaSec, route }
POST /v1/rides/{rideId}/cancel

# Driver
POST /v1/drivers/me/status    { status: "ONLINE|OFFLINE" }
POST /v1/drivers/me/location  { lat, lon, heading, speed, ts }   (or streamed over persistent connection, batched)
POST /v1/rides/{rideId}/accept | /decline | /arrived | /start | /end

# Realtime (WebSocket / gRPC stream / MQTT / push fallback)
WS   /v1/stream   → server pushes: ride_offer, ride_status, driver_location, eta_update
```
Notes: driver pings are batched in a long-lived connection (cheaper than 250k HTTPS handshakes/s). Offers carry an expiry (10–15 s). Ride creation is **idempotent** (client retries on flaky mobile networks) — see [idempotent operations](../07-asynchronism/04-idempotent-operations.md).

## 5. Data model

| Data | Store | Why |
|---|---|---|
| Live driver locations | **In-memory geo index** (Redis GEO/custom service, sharded by cell/city), TTL ≈ 30 s | Write-heavy, ephemeral, needs radius queries |
| Location history (breadcrumbs) | Kafka → data lake / Cassandra | Analytics, disputes, ML (ETA, surge) |
| Trips, riders, drivers, payments refs | **Sharded SQL / NewSQL** (MySQL via Schemaless-style, Spanner, CockroachDB) | Transactions on state transitions, auditability |
| Trip state machine / active assignments | Same DB (source of truth) + cache | Strong consistency for assignment |
| Surge/supply-demand counters | Stream processing (Flink/Samza) → cache | Windowed aggregates per cell |

```sql
trips(
  trip_id       BIGINT PK,              -- time-sortable ID (snowflake), shard by trip_id
  rider_id      BIGINT, driver_id BIGINT NULL,
  status        ENUM('REQUESTED','MATCHING','DRIVER_ASSIGNED','ARRIVED','IN_PROGRESS','COMPLETED','CANCELLED'),
  pickup_lat DOUBLE, pickup_lon DOUBLE, pickup_cell BIGINT,    -- S2/H3 cell id for analytics & routing to city shard
  dropoff_lat DOUBLE, dropoff_lon DOUBLE,
  fare_quote_id, surge_multiplier DECIMAL(3,2),
  version INT,                           -- optimistic concurrency on transitions
  requested_at, matched_at, started_at, ended_at TIMESTAMP
);
-- Secondary lookups via index tables: trips_by_rider(rider_id, requested_at DESC), trips_by_driver(driver_id, requested_at DESC)

drivers(driver_id PK, name, vehicle_id, rating, status ENUM('OFFLINE','AVAILABLE','OFFERED','ON_TRIP'), current_trip_id NULL, city_id);

-- live location (Redis): GEOADD drivers:{cellOrCity} lon lat driverId ;  HSET driver:{id} status..., EXPIRE 30
```
Partition key for trips: `trip_id` (uniform). For live geo index: **city / cell id** — gives locality for radius queries and per-city isolation (a blast-radius boundary).

## 6. High-level architecture

```mermaid
flowchart LR
  RA[Rider app] -- HTTPS/WS --> GW[API Gateway + LB]
  DA[Driver app] -- persistent conn --> GW
  GW --> RS[Ride Service]
  GW --> LS[Location Service]
  GW --> PS[Push / Realtime Gateway]
  LS -->|GEOADD| GEO[("Geo Index: in-memory, sharded by cell/city")]
  LS -->|produce| K[[Kafka: driver-locations]]
  K --> ARCH[(Data lake / history)]
  K --> SURGE[Stream proc: supply-demand per cell] --> PRICE[Pricing Service]
  RS --> MATCH[Matching / Dispatch Service]
  MATCH --> GEO
  MATCH --> ETA[ETA / Routing Service]
  MATCH --> LOCK[(Assignment lock / DB txn)]
  RS --> TDB[(Trips DB - sharded)]
  MATCH -->|offer| PS --> DA
  PS --> RA
  RS --> PAY[Payment Service]
  RS --> NOTIF[Notification Service]
```

**Flow A — location update:** driver app → gateway → Location Service → (1) `GEOADD` into the cell shard (overwrite previous position; TTL), (2) publish to Kafka for history/surge/ML. Drivers crossing cell boundaries are removed from the old cell (or the index is rebuilt each ping because it's cheap).

**Flow B — ride request:**
1. Rider `POST /rides` (idempotent) → Ride Service writes `trips(status=MATCHING)`.
2. Matching Service queries geo index for candidate `AVAILABLE` drivers around the pickup (expanding rings).
3. Rank candidates by **ETA** (road network, not straight line) + driver quality/acceptance rate.
4. **Atomically reserve** the top candidate (`AVAILABLE → OFFERED`, conditional update), send offer via push/WebSocket with timeout.
5. Accept → `DRIVER_ASSIGNED` (transactional with trip row); decline/timeout → release and try the next candidate.
6. Both apps now stream location/ETA until trip completes; Payment Service charges on `COMPLETED`.

**Flow C — nearby drivers (rider map):** read-only query to the geo index, cached/coalesced at ~1–2 s granularity per cell (everyone staring at the same busy area gets the same snapshot).

## 7. Deep dives

### 7.1 Geospatial indexing: geohash vs quadtree vs S2 vs H3

Goal: given `(lat, lon, radius)`, return nearby drivers fast, with 250k updates/s.

| Scheme | Idea | Pros | Cons |
|---|---|---|---|
| **Geohash** | Interleave lat/lon bits → base32 string; shared prefix ⇒ nearby; fixed grid (precision = cell size) | Trivial; string prefix works with any KV/DB index; easy sharding | Cell edge problem (neighbours with different prefix) → must query 8 neighbours; non-uniform cell area (shrinks east-west with latitude); Z-order jumps |
| **Quadtree** | Recursively split a square into 4 until a cell holds ≤ N points; adaptive | Dense areas split deeper — balanced load per leaf; good for static POIs | Dynamic updates → splits/merges, tree is in-memory structure to shard/replicate; harder in a plain KV store |
| **Google S2** | Sphere → cube → Hilbert curve; 64-bit cell IDs, 30 levels, covering API (region→cell union) | Hilbert curve = better locality; sphere-correct; cheap region covering | More complex library |
| **Uber H3** | Hexagonal hierarchical grid (16 res.) | All 6 neighbours equidistant → clean "k-ring" queries, uniform smoothing for surge & ETA; good analytics | Hexagons don't nest perfectly (child centres approximate) |

**Pick (say this):** *Fixed-resolution grid keyed by cell id (H3 res ≈ 8–9, edge ≈ 0.4–0.17 km; or S2 level ~13)*. For a radius query: compute cell of pickup, take **k-ring** of cells covering radius, union the driver sets, then exact-distance filter and rank by ETA. For sharding: **shard by a coarse parent cell / city** so neighbouring queries stay on one node.

```python
# nearby drivers sketch (H3)
def nearby(lat, lon, radius_m):
    center = h3.latlng_to_cell(lat, lon, 9)               # ~0.17 km edge
    k = ceil(radius_m / 350)                              # ring count to cover radius
    cells = h3.grid_disk(center, k)
    candidates = [d for c in cells for d in index[c]]     # index: cell -> set(driver_id)
    return sorted(candidates, key=lambda d: haversine(d.pos, (lat, lon)))[:50]
```
Update path: `old = driver.cell; new = cell(lat,lon); if old != new: index[old].remove(id); index[new].add(id)` — O(1). Redis GEO (sorted set + geohash score, `GEOSEARCH`) is the fastest way to prototype; large systems use custom in-memory services (e.g. Uber's DISCO built on Ringpop + H3/S2 covering).

Boundaries & density: Manhattan vs rural → fixed grids waste work in sparse areas (many empty cells) and overload dense ones; mitigate with adaptive resolution (S2 covering with min/max level, or quadtree) and ring expansion until ≥ K candidates found.

### 7.2 Matching / dispatch

**Greedy nearest-driver** (simple): for each request independently pick the lowest-ETA available driver. Problems: locally optimal, can starve riders, thundering offers.

**Batched / global matching** (what large marketplaces move to): every ~2 s window, collect open requests and available drivers in a region, build a bipartite graph with edge cost = ETA (+ penalties), solve **min-cost assignment** (Hungarian / auction / greedy approximation). Lower total wait, better utilisation; costs ~2 s of added latency and compute. Typical staff-level answer: start greedy, offer batching as an optimisation for dense cities.

**Preventing double assignment (the correctness core):**
- Driver state machine: `AVAILABLE → OFFERED(trip, expires) → ON_TRIP → AVAILABLE`.
- Reservation is a **conditional atomic update** on the driver row: `UPDATE drivers SET status='OFFERED', offered_trip=:t, expires=:e WHERE id=:d AND status='AVAILABLE'` (rows-affected=1 means we won), or a Redis Lua / `SET NX PX` lock keyed `driver:{id}:lock`. See [distributed locking](../12-distributed-systems-advanced/05-distributed-locking-and-id-generation.md).
- Offer timeouts are enforced by a delayed event (not only the driver app), so a crashed phone doesn't leave the driver stuck `OFFERED`.
- If matcher shards own **regions**, a driver exists in exactly one region's matcher at a time → no cross-matcher race for the common case; boundary riders query both and use the conditional update as the arbiter.

Also: offer to one driver at a time (sequential, higher acceptance quality) vs broadcast to top-N (faster, but wasteful and requires "first accept wins" arbitration). Uber-like systems mostly use sequential/limited parallel offers.

### 7.3 Location update firehose

250k writes/s of **idempotent, last-write-wins** state. Design:
- Persistent connection (WebSocket/gRPC stream/MQTT) per driver; server-side batching; adaptive frequency (every 4 s while idle, 1 s near pickup/dropoff or when turning; reduce when stationary) — saves battery and cost.
- Location Service is **stateless**; writes the latest position to the geo index (overwrite) and appends to Kafka partitioned by `driver_id` (ordering per driver) — consumers: history store, surge aggregator, ETA model features, fraud/GPS-spoof detection.
- Back-pressure: if downstream lags, **drop intermediate pings** (only latest matters) — a rare place where lossy is correct. See [back pressure](../07-asynchronism/03-back-pressure.md).
- Rider-side tracking: a Realtime/Push gateway subscribes `trip:{id}` topic; when driver pings arrive for a driver on a trip, fan out to that single rider (1:1, cheap). Smooth client-side with interpolation + dead-reckoning so 4 s pings look continuous.
- Map matching on the server snaps noisy GPS to roads (see [Google Maps](./16-google-maps.md)).

### 7.4 ETA and pricing

- **Pickup ETA:** road-network shortest path (Dijkstra/A*, contraction hierarchies — see [Google Maps](./16-google-maps.md)) weighted by live+historical speed per segment (ML-corrected). For ranking 50 candidates, don't run 50 full routes: use **straight-line prefilter → top ~10 → routing-matrix API** (many-to-one), cached per cell pair.
- **Surge pricing:** stream job computes `demand (requests, app-opens)` vs `supply (available drivers)` per hex cell per ~1–2 min window; multiplier = f(demand/supply), smoothed across neighbouring cells and over time to avoid oscillation; price quote is **locked for the rider** via `quoteId` + expiry.

### 7.5 Trip state machine and recovery

Every transition is a compare-and-set on `trips.version` so duplicate/late events (driver double-taps "arrived", rider cancels at the same instant the driver accepts) cannot corrupt state.

```mermaid
stateDiagram-v2
  [*] --> REQUESTED
  REQUESTED --> MATCHING: quote accepted
  MATCHING --> DRIVER_ASSIGNED: driver accepts (CAS)
  MATCHING --> CANCELLED: rider cancels / no drivers
  DRIVER_ASSIGNED --> ARRIVED: driver at pickup
  DRIVER_ASSIGNED --> MATCHING: driver cancels (re-match)
  DRIVER_ASSIGNED --> CANCELLED: rider cancels (fee policy)
  ARRIVED --> IN_PROGRESS: rider on board
  ARRIVED --> CANCELLED: no-show timer
  IN_PROGRESS --> COMPLETED: driver ends trip
  COMPLETED --> [*]
  CANCELLED --> [*]
```
- **Race: rider cancels while driver accepts.** Both are conditional updates (`WHERE status='MATCHING'` vs `WHERE status IN ('MATCHING','DRIVER_ASSIGNED')`); whichever commits first wins and the loser gets a deterministic error ("trip no longer available") — the driver is released back to `AVAILABLE` in the same transaction as the cancellation.
- **Timers as events, not sleeps:** offer expiry, driver-arrival wait, no-show — each is a delayed event on a queue (or timing wheel; see [job scheduler](./24-distributed-job-scheduler.md)) that carries the expected `version`; if the trip has already moved on the event is a no-op.
- **Crash recovery:** a `trip-recovery` consumer re-reads trips stuck in `MATCHING` older than N seconds and re-enqueues them; trips `IN_PROGRESS` without pings for > T minutes raise a safety alert instead of being auto-completed.
- **Fare finalisation:** on `COMPLETED`, an async job computes final fare from the *map-matched breadcrumb trail* (distance + time + surge snapshot + tolls), then calls the [payment system](./20-payment-system.md) with an idempotency key derived from `trip_id`. Payment failure does not roll back the trip; it creates a receivable and retries.

### 7.6 Operating the marketplace

| Signal | Why it matters | Typical action |
|---|---|---|
| Time-to-match p50/p95 per city | Core product KPI | Widen search radius, raise surge, batch matches |
| Offer acceptance rate | Low → drivers ignoring offers or bad ETAs | Re-rank by acceptance, tweak offer timeout |
| Geo-index staleness (age of newest ping per cell) | Detects ingest lag | Alert; fall back to widened ring queries |
| `OFFERED` drivers older than timeout | Leaked reservations | Reaper job, alert on non-zero |
| Cancellation reasons / rates | Quality of ETA | Retrain ETA model |
| Supply/demand ratio per hex | Drives surge | Pricing control loop |

**Rollouts are per city** (feature flags and config keyed by `city_id`): a bad matching change affects one metro, not the planet; this also lets you run A/B experiments on matching policy by geography (switchback tests) because rider and driver populations interact within a city.

## 8. Scaling, bottlenecks & failure modes

| Issue | Behaviour | Mitigation |
|---|---|---|
| Geo index shard dies | Drivers invisible in that city | Replica per shard; drivers repopulate within one ping interval (4 s) — state is self-healing; trips DB unaffected |
| Hot cell (stadium/airport) | One cell with thousands of drivers/riders | Finer resolution or sub-sharding by cell; airport **queues** as separate logic; throttle map-poll refresh |
| Event surge (NYE) | Requests 10× | Autoscale matcher per city; shed non-critical features (e.g. disable "pool"), widen batching window |
| Duplicate offers | Two matchers offer same driver | Conditional update/lock arbitration; offer expiry events |
| Mobile network flaps | Retries, duplicate POST /rides | Idempotency-Key; client resumes by `GET /rides/active` after reconnect |
| Push channel down | Driver misses offer | Fallback to FCM/APNs/SMS; offer timeout & re-offer |
| Region outage | City stops | Cities map to a home region + warm standby; trips state replicated cross-region (async → accept bounded RPO), riders in flight re-matched |
| Trips DB growth | Only ~7 TB/yr | Not a problem; archive old trips to cold store |
| GPS spoofing / fraud | Fake supply | Speed-plausibility checks, device attestation, stream anomaly detection |

**What breaks first at 10×:** the location write path and the realtime push fan-out (connections, not bytes). Mitigations: more regional shards, connection-gateway tier (millions of sockets via [WebSocket gateways](../03-networking-dns-cdn/05-realtime-communication.md)), reduce ping rate adaptively.

## 9. Trade-offs & alternatives

| Decision | Option A | Option B | Choice / reason |
|---|---|---|---|
| Geo index | Geohash in Redis | H3/S2 custom service | Redis for MVP; H3/S2 for scale, uniform neighbours, covering |
| Matching | Greedy per request | Batched global assignment | Greedy first; batch for dense cities |
| Location transport | HTTP polling | Persistent stream | Stream (cost, latency, battery) |
| Source of truth for assignment | Redis lock only | DB conditional update | DB (durable); Redis as accelerator only |
| Trips DB | Sharded MySQL | NewSQL (Spanner/Cockroach) | Either; need cross-row txn on state change, shard by trip_id |
| Offer strategy | Sequential | Parallel top-N | Sequential w/ short timeout; parallel when supply is scarce |
| Surge granularity | City-wide | Per hex cell | Per cell, smoothed |

## 10. Follow-up questions (with answers)

1. **How do you find drivers within 2 km efficiently?** Cell-based index (H3/S2/geohash) → query centre cell + k-ring → exact distance filter → rank by ETA. O(cells + candidates), not O(drivers).
2. **Why not just SQL with `lat BETWEEN … AND lon BETWEEN …`?** Two independent range predicates can't use one B-tree efficiently; at 250k writes/s a disk-based index would melt; need in-memory spatial index with TTL.
3. **How do you guarantee a driver doesn't get two rides?** Atomic conditional state transition (`AVAILABLE→OFFERED` compare-and-set) in the driver record; trip assignment commits in a transaction; expiries handled by delayed events.
4. **What happens if the matching service crashes mid-offer?** Trip stays `MATCHING` in DB; a recovery worker (or the next matcher via a Kafka consumer-group rebalance) re-reads open trips and continues; driver offer expires and driver returns to `AVAILABLE`.
5. **How does the rider see smooth driver movement?** Push each ping; client animates between pings with interpolation and road snapping, optionally extrapolating along the route with heading/speed.
6. **How would you design ride pooling?** Matching becomes a vehicle-routing problem: insert a new rider into an existing route if detour ≤ threshold for all riders; requires route-insertion heuristics, higher-dimension state in the matcher. Out of scope for 45 min but name it.
7. **How do you handle cancellations/no-shows?** Explicit state machine with timers (driver-arrived wait timer → fee), compensating actions (release driver, void payment hold), all idempotent.
8. **How do you shard the system?** Geo-sharded by city/cell for live state (locality), hash-sharded by `trip_id` for the trips DB. Rebalancing: city shards can be split by sub-cell ranges; consistent hashing of cells to nodes ([sharding](../05-databases/04-sharding-and-partitioning.md)).
9. **How do you compute surge without hammering the DB?** Streaming windowed aggregation (Kafka → Flink) keyed by cell, results cached in Redis with TTL; pricing reads from cache.
10. **How do you reduce driver battery/data?** Adaptive ping rate, batch pings, delta-encoded payloads, binary protocol (protobuf).
11. **What about consistency of location between rider and driver apps?** Single source: both receive the same server-relayed stream; eventual, sub-second to few-second lag acceptable.
12. **Cross-region/cross-city trips (airport pickup across boundary)?** Region boundary overlap zones: matcher queries both neighbouring shards; reservation arbitrated by the driver's home shard.

## 11. Level calibration

| Level | Signals |
|---|---|
| **Mid** | Quad/geohash idea, location in Redis, trips in SQL, WebSocket for tracking, basic matching by nearest. |
| **Senior** | Quantifies location write QPS and realises hot data is small; compares geohash/quadtree/S2/H3; atomic driver reservation; Kafka firehose; ETA via road network not Euclidean; idempotent request, failure recovery, city-level sharding and blast radius. |
| **Staff** | Batched global matching & marketplace economics, supply/demand/surge control loop, ETA ML on graph, hexagonal smoothing, multi-region cell ownership & failover, lossy-by-design telemetry, experiment/rollout per city, cost of connections. |

## 12. Pitfalls / red flags

- ❌ Storing live locations in the primary relational DB; or polling the DB for nearby drivers.
- ❌ Using straight-line distance as ETA without caveat.
- ❌ No story for double-assignment or offer timeouts.
- ❌ Treating location updates as must-not-lose (wasteful; latest wins).
- ❌ One global geo index/lock (no sharding, no failure isolation).
- ❌ Ignoring idempotency on ride creation over flaky mobile networks.
- ⚠️ Spending the whole interview on UI-like features (ratings, promos) instead of matching and location.

## 13. Roadmap concepts used (cross-links) & sources

**In this repo:** [Sharding](../05-databases/04-sharding-and-partitioning.md) · [Consistent hashing](../04-load-balancing-and-app-layer/02-load-balancing-algorithms.md) · [WebSockets/SSE](../03-networking-dns-cdn/05-realtime-communication.md) · [Kafka](../07-asynchronism/05-kafka-and-event-streaming.md) · [Redis](../06-caching/04-redis-and-distributed-caching.md) · [Transactions](../05-databases/07-transactions-and-isolation.md) · [Distributed locks](../12-distributed-systems-advanced/05-distributed-locking-and-id-generation.md) · [Proximity service](./15-proximity-service-yelp.md) · [Google Maps](./16-google-maps.md) · [Payment system](./20-payment-system.md) · [Notification system](./09-notification-system.md) · LLD: [Ride sharing](../../LLD/06-lld-problems/27-ride-sharing.md)

**External sources**
- [Uber Engineering: H3 — Uber's Hexagonal Hierarchical Spatial Index](https://www.uber.com/blog/h3/) · [H3 docs](https://h3geo.org/docs/)
- [S2 Geometry library](http://s2geometry.io/)
- [Uber Engineering blog](https://www.uber.com/blog/engineering/) — DISCO/dispatch, real-time push platform, Schemaless posts
- [Geohash (Wikipedia)](https://en.wikipedia.org/wiki/Geohash) · [Redis GEOSEARCH](https://redis.io/docs/latest/commands/geosearch/)
- [ByteByteGo system-design-101](https://github.com/ByteByteGoHq/system-design-101) · [system-design-primer](https://github.com/donnemartin/system-design-primer)
