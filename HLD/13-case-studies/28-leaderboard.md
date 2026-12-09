# Design a Leaderboard

> **Difficulty:** Medium · **Frequently reported at / Likely at:** Gaming companies (Riot, Epic, Zynga, Supercell), Amazon, Meta, Uber (driver rankings); a staple of Redis sorted-set tutorials and ByteByteGo/Hello Interview "real-time leaderboard" · **Time budget:** 45 min
> **Roadmap topics exercised:** [Redis & distributed caching](../06-caching/04-redis-and-distributed-caching.md), [Sharding & partitioning](../05-databases/04-sharding-and-partitioning.md), [Message queues](../07-asynchronism/01-message-queues.md), [Replication](../05-databases/03-replication.md), [Probabilistic data structures](../12-distributed-systems-advanced/04-probabilistic-data-structures.md), [Back-of-envelope estimation](../01-foundations/05-back-of-envelope-estimation.md)

---

## 1. Problem statement & clarifying questions

Design a real-time leaderboard for an online game (or any ranked-score product): players submit scores; users see the **top N**, **their own rank**, and **players around them**, for different time windows (daily, weekly, all-time) and scopes (global, region, friends, per game mode).

| Area | Question | Assumption |
|---|---|---|
| Scale | Players / DAU / concurrent? | 100 M registered, 20 M DAU, 2 M peak concurrent. |
| Scores | What does "score" mean — max, cumulative sum, latest? | Configurable per board: **best score** (max) or **cumulative** (sum of points). |
| Ties | How are ties ordered? | Earlier achiever ranks higher (tie-break by timestamp). |
| Freshness | Must rank be exact and real-time? | Top-N and own rank within ~1–2 s. Exact for top 10k; approximate beyond is acceptable. |
| Windows | Daily/weekly/monthly/all-time? Seasons that reset? | Yes, daily + weekly + monthly + all-time; seasons reset on schedule. |
| Scope | Global only? Friends? Per country? | Global, per-region, and friends leaderboard. |
| Anti-cheat | Do we trust client scores? | No — scores are submitted by the authoritative game server. |
| History | Need rank history/archive? | Past seasons archived read-only. |

## 2. Requirements

**Functional**
1. Submit/update a player's score (idempotent per game-event).
2. Get **top K** players (K ≤ 100, with pagination up to some depth).
3. Get **my rank** and score.
4. Get **rank neighbourhood** (±N around me) and **friends leaderboard**.
5. Multiple boards (game mode × time window × region); automatic resets for periodic boards.

**Non-functional**
| Property | Target |
|---|---|
| Write rate | 50 k score updates/s peak (avg ~5 k/s) |
| Read rate | 200 k/s peak (top-K views and own-rank) — read-heavy 4:1 vs writes |
| Latency | p99 < 50 ms for reads, < 100 ms for submit |
| Availability | 99.99 % for reads; writes may queue briefly |
| Consistency | Rank is eventually consistent (sub-second to seconds); a player must read **their own** update promptly (read-your-writes) |
| Durability | No lost score submissions (persist to DB/log); leaderboard cache is rebuildable |

## 3. Capacity estimation

**Writes**
- 20 M DAU × avg 10 score-affecting events/day = 2 × 10⁸/day → 2 315/s average; peak ×10 (events, tournaments) ≈ **25–50 k/s**.
- Each event updates 4 boards (daily, weekly, monthly, all-time) + region board = 5 sorted-set writes → **250 k ZADD/s peak**. A single Redis node does ~100 k ops/s, so we need ≥ 3–4 shards for ops alone.

**Memory per sorted-set entry**
- Redis skiplist + hash entry for a ZSET member ≈ 64–100 B overhead + member bytes (8 B user_id as string ~ 10–16 B) ≈ **~100 B/entry** (listpack encoding for small sets is cheaper).
- All-time board: 100 M × 100 B = **10 GB**; fits on one big node in RAM!
- Daily board: only 20 M active × 100 B = 2 GB; weekly 50 M active → 5 GB; monthly 8 GB; per-region boards partition the same totals. Per game mode × 5 modes → 5×(10+2+5+8) = 125 GB total → across a cluster of ~8 shards × 32 GB with replicas (×2) → 16 nodes. 

**Reads**
- 200 k/s × (cached top-100 ≈ 100 × 30 B = 3 KB payload) = 600 MB/s → needs a **local/app-tier cache of the top-K** (it changes slowly relative to read rate) — see §7.3.
- `ZREVRANK` is O(log N): N = 100 M → log₂ ≈ 27 steps; sub-ms.

**Durable store**
- Event log: 2 × 10⁸ events/day × 100 B = 20 GB/day = **7.3 TB/year**. Store in Kafka (7-day retention) → Cassandra/S3 (long-term).

**Network:** top-100 payload 3 KB × 200 k/s = 600 MB/s = ~5 Gbit/s at origin if uncached → CDN/edge/app cache with 1–2 s TTL drops it by > 99 %.

## 4. API design

```http
POST /v1/boards/{board_id}/scores                       # called by game server (authenticated, signed)
Headers: Idempotency-Key: <match_id>:<player_id>
Body: { "player_id": 8123, "score": 4350, "mode": "ranked", "ts": 1764362400123 }
-> 202 { "accepted": true, "new_rank_hint": null }      # async accepted
-> 200 { "rank": 1042, "score": 4350 }                  # sync variant for read-your-writes

GET  /v1/boards/{board_id}/top?limit=100&offset=0       # offset cap e.g. 10_000
-> { "board":"ranked:weekly:2026-W48", "updated_at":..., "entries":[{"rank":1,"player_id":..,"name":"..","score":..}, ...] }

GET  /v1/boards/{board_id}/players/{player_id}          # my rank + score
-> { "rank": 1042, "score": 4350, "percentile": 99.8 }

GET  /v1/boards/{board_id}/players/{player_id}/around?count=5
-> entries ranked (rank-5 .. rank+5)

GET  /v1/boards/{board_id}/friends?player_id=...        # friends leaderboard (uses social graph)
```
- **Auth:** clients read with user JWT; score writes only from trusted game servers (mTLS + HMAC-signed payloads) — never trust client-reported scores.
- **Idempotency:** keyed by `match_id:player_id`, so a retried submit doesn't double-add cumulative points ([idempotent operations](../07-asynchronism/04-idempotent-operations.md)).
- **Pagination:** offset limited; deep ranks return "rank approx" instead of paging into millions.

## 5. Data model

**Source of truth (durable):** an append-only score-event log.

```sql
-- Cassandra / DynamoDB style (partition by board + player to avoid hot partition)
score_events( player_id BIGINT, ts TIMEUUID, match_id UUID, delta INT, mode TEXT,
              PRIMARY KEY ((player_id), ts) )

player_scores( board_id TEXT, player_id BIGINT, score BIGINT, updated_at TIMESTAMP,
               PRIMARY KEY ((board_id, bucket(player_id)), player_id) )   -- materialised totals

players( player_id BIGINT PK, display_name, country, avatar_url, ...)     -- profile DB (SQL or KV)
friends( player_id, friend_id )                                          -- graph / adjacency list
```
Why not SQL `ORDER BY score DESC LIMIT 100`? Works at 100 k rows with an index; at 100 M rows with 50 k writes/s, index maintenance churns, and rank lookup (`SELECT COUNT(*) WHERE score > x`) is O(N) or O(log N) with an order-statistic tree that SQL engines don't expose. A relational design is OK as the durable store, not as the ranking engine.

**Ranking structure (hot): Redis sorted set (ZSET).**

```
ZADD   lb:ranked:weekly:2026-W48  4350  "p:8123"        # O(log N)
ZREVRANK lb:ranked:weekly:2026-W48 "p:8123"             # 0-based rank, O(log N)
ZREVRANGE lb:ranked:weekly:2026-W48 0 99 WITHSCORES     # top 100, O(log N + 100)
ZREVRANGE lb:... (rank-5) (rank+5)                      # neighbours
ZINCRBY  lb:... 120 "p:8123"                            # cumulative scoring
```
**Tie-breaking:** pack score and time into one double: `composite = score * 2^20 + (MAX_TS - ts_seconds_since_epoch_offset)` — so equal scores sort by earlier timestamp. Doubles hold 53 bits of mantissa exactly: with 33 bits score + 20 bits of time delta fine; if scores exceed that, use a lexicographic key `ZADD` with all scores equal and member = `zero-padded score:ts:player` (ZRANGEBYLEX), or keep tie-break in a secondary field.

**Partition key choices (for sharding the ZSET):** see §7.2 — by **score range** vs by **player-hash** (scatter-gather) vs by **board** (one ZSET per node).

**Board naming:** `lb:{game}:{mode}:{region}:{window}:{period_id}` → resets are free: a new period creates a *new key*; the old key is expired/archived (`EXPIRE`, `RENAME`).

## 6. High-level architecture

```mermaid
flowchart LR
    GS["Game Servers (authoritative)"] -->|"score events"| API["Score Ingest API"]
    API --> K[("Kafka: score-events (partition = player_id)")]
    K --> ACC["Score Aggregator workers (idempotent, dedupe)"]
    ACC --> DB[("Durable store: Cassandra/Dynamo — score_events + player_scores")]
    ACC --> R1[("Redis ZSET shards: boards")]
    R1 -.replicas.-> R2[("Redis replicas")]
    C["Clients"] --> CDN["Edge cache / CDN (1-2s TTL for top-K)"]
    CDN --> RAPI["Leaderboard Read API (stateless)"]
    RAPI --> LC[("Local top-K cache, 1s refresh")]
    RAPI --> R2
    RAPI --> PROF[("Profile service / cache")]
    RAPI --> FR[("Friends graph")]
    SCH["Scheduler: period rollover + snapshot"] --> R1
    SCH --> ARC[("Archive: S3/Parquet season results")]
    ACC -.rebuild from log.-> R1
```

### Write path
1. Game server posts score event → ingest API validates signature, de-dupes by idempotency key (Redis `SET NX` with TTL), appends to Kafka (keyed by `player_id` → per-player ordering).
2. Aggregator worker consumes: computes new score (max or sum) in the durable store (conditional write / LWT), then updates all relevant boards with `ZADD` (for max: `ZADD GT` option) / `ZINCRBY`.
3. Ack back; the client's next read sees its new rank (see read-your-writes below).

### Read path
- **Top-K:** read API serves from an in-process cache refreshed every ~1 s from `ZREVRANGE` (one Redis call per second per API node, not per request); enriches names/avatars from the profile cache.
- **My rank:** `ZREVRANK` + `ZSCORE` (pipelined) O(log N). For friends board: fetch friend IDs (cache), `ZMSCORE` for them in one call, sort in app (friend counts are small: ≤ 5 000).
- **Around me:** `ZREVRANK` then `ZREVRANGE rank-5 rank+5`.

**Read-your-writes:** after submit, the sync path returns the new rank from the Redis command pipeline; or the client keeps its own optimistic score for 2 s.

## 7. Deep dives

### 7.1 How a Redis sorted set works (and why it fits)

A ZSET is a **hash table** (member → score) plus a **skip list** (ordered by score) — see [probabilistic structures: skip list](../12-distributed-systems-advanced/04-probabilistic-data-structures.md). Skip list levels are chosen randomly with p = 0.25; each node keeps `span` (the number of nodes skipped by each forward pointer), which makes **rank queries O(log N)** — the order-statistic property B-trees lack unless augmented.

```
level 3:  H ───────────────────────► 42 ──────────────────► ∅      (span = skipped count)
level 2:  H ──────────► 17 ────────► 42 ─────► 77 ────────► ∅
level 1:  H ──► 8 ────► 17 ─► 25 ──► 42 ─► 60 ► 77 ──► 90 ► ∅
rank(x) = sum of spans along the search path
```
- Insert/update/delete/rank/range: O(log N); top-K: O(log N + K).
- Small ZSETs (< 128 entries) use listpack/ziplist — compact linear arrays.
- Memory ≈ 100 B/entry as estimated; a single node with 64 GB RAM holds ~500 M entries *in theory*; keep fork/persistence headroom (RDB `fork` copy-on-write doubles worst case) — realistic cap 30–50 % of RAM for the data.
- Single-threaded command execution → atomic ops; one core ≈ 100 k+ simple ops/s; **hot board = hot core**.

### 7.2 Scaling beyond one ZSET: sharded rank

At 100 M players one ZSET is fine for memory (10 GB) but **ops/s on a single key** become the bottleneck (all writes hit one core), and failover of 10 GB nodes is slow. Options:

| Strategy | How | Rank query | Pros | Cons |
|---|---|---|---|---|
| **A. One ZSET per board on a dedicated node** | Hash(board_id) → node | O(log N) exact | Simplest; exact | Hot board = hot node; ≤ ~100 k writes/s per board |
| **B. Hash-partition players across K ZSETs (scatter-gather)** | shard = hash(player) % K | Rank = Σ over shards of `ZCOUNT(shard, "(score", "+inf")` + 1 → K parallel calls | Writes scale linearly; each ZSET small | Reads cost K calls; top-K = merge K top-K lists (heap merge) |
| **C. Range-partition by score** | Shard i holds scores in [s_i, s_{i+1}) | Rank = Σ sizes of higher-score shards (cached counters) + local `ZREVRANK` | Rank = 1 local call + cached prefix sums; top-K from first shard(s) | Hot shards (everyone clusters at low scores; the top shard is tiny but hot-read); players **migrate** shards when scores cross boundaries (delete + insert) → needs careful atomicity |
| **D. Bucketed / approximate rank** | Maintain histogram of counts per score bucket (e.g. 1 000 buckets); rank ≈ players_in_higher_buckets + local rank | Rank in O(1)+O(log b) | Scales to billions; cheap | Approximate for the long tail |

**Recommended hybrid (what real systems do):**
1. **Top tier (exact):** keep an exact ZSET for the top ~100 k–1 M players (hot, small). 
2. **Long tail (approximate):** for everyone else, show *"Top 12%"* or estimated rank derived from a **score histogram** (Count of players per score bucket, maintained with `HINCRBY`; update on score change: decrement old bucket, increment new). `rank ≈ Σ_{b > bucket(score)} count[b] + fraction·count[bucket]`. Error bounded by bucket size / N — users at rank 18,432,117 don't care if it says 18,430,000.
3. If exact rank is required for all 100 M (e.g. prize money), use option B/C with prefix sums and accept K fan-out calls (K = 8 → ~2 ms with pipelining).

**Resizing & failover:** use Redis Cluster hash slots (board key → slot) with replicas; for option B use hash tags `{board}:shard:3` to colocate where needed; resharding via slot migration. Rebuilding a ZSET from the log: replay Kafka/DB; keep snapshots (RDB) + the event log so a lost shard recovers by `snapshot + tail of events`. See [Redis & distributed caching](../06-caching/04-redis-and-distributed-caching.md) and [sharding](../05-databases/04-sharding-and-partitioning.md).

**Hot-key mitigation:** Reads of top-100 are the hot key. Don't read it from Redis per request: local cache with 1 s TTL (collapsed with single-flight), plus **read replicas** (`READONLY`), plus CDN caching for anonymous global view.

### 7.3 Time windows, resets, and rolling windows

- **Fixed windows (daily/weekly):** key per period (`...:2026-W48`). Write to all active windows on each event. At rollover the scheduler (cron + leader election) snapshots the final top-N to the archive, freezes the key (read-only, `EXPIRE` later), and the new period's key starts empty. No bulk delete required — the key just stops receiving writes.
- **All-time:** single ZSET; cumulative sums via `ZINCRBY`.
- **Rolling window (last 7 days)**: two approaches — (a) keep **per-day ZSETs** and compute the sum on demand using `ZUNIONSTORE ... WEIGHTS` into a temp key refreshed every N seconds (cost O(Σ sizes)), or (b) maintain the rolling total incrementally: on each day boundary, subtract the day that falls off using the event log (`ZINCRBY -x`). (a) is simpler and fine for top-tier only; (b) is exact but needs the per-day deltas.
- **Seasonal soft reset:** new season initial score = f(previous) (e.g. MMR compression). Do it as an offline batch job writing the new key.

### 7.4 Ordering, idempotency and consistency of updates

- **Max-score boards:** `ZADD key GT score member` (Redis ≥ 6.2) updates only if the new score is greater — naturally idempotent and order-independent. 
- **Cumulative boards:** `ZINCRBY` is *not* idempotent; dedupe at ingest by `(match_id, player_id)` (Redis set with TTL or a unique constraint in the durable store) before applying. Keep Kafka partitioned by `player_id` so a player's events are processed in order by one consumer.
- **Dual write problem** (DB + Redis): the DB is the source of truth; if the Redis update fails, the consumer retries (at-least-once + idempotent). A reconciliation job periodically compares sample ranges and repairs. Or use CDC from the DB to drive Redis updates (outbox) — see [CDC & outbox](../12-distributed-systems-advanced/06-gossip-quorum-crdt-and-cdc.md).
- **Replica lag:** Redis replication is async; a failover may lose the last few ms of ZADDs → rebuild from the event log (the leaderboard is a **derived view**).

### 7.5 Friends and regional boards
- **Regional:** just another key set (`...:region:IN`) written alongside the global one (write fan-out ×R). Alternatively compute lazily for the top tier only.
- **Friends:** pull model — fetch friend list (≤ 5 000), `ZMSCORE` on the global board for each, sort. O(F log F) at read time; cache for 30 s. For large social graphs (millions of followers) you can't do this per read — restrict to friends who played recently or use a per-user leaderboard built via fan-out-on-write (rarely worth it). See [news-feed fan-out](./10-news-feed-twitter.md) for the same trade-off.

### 7.6 Worked example: approximate rank from a histogram + exact top tier

```python
# Pseudo-Python: rank lookup with exact top tier (ZSET) + histogram tail
BUCKET = 100                       # score granularity
def bucket(score): return score // BUCKET

def update_score(r, board, player, old, new):
    pipe = r.pipeline()
    pipe.zadd(f"{board}:top", {player: new}, gt=True)       # exact tier (trimmed periodically)
    if old is not None:
        pipe.hincrby(f"{board}:hist", bucket(old), -1)
    pipe.hincrby(f"{board}:hist", bucket(new), 1)
    pipe.execute()

def rank(r, board, player, score, top_size=1_000_000):
    exact = r.zrevrank(f"{board}:top", player)
    if exact is not None and exact < top_size:
        return exact + 1, "exact"
    hist = {int(b): int(c) for b, c in r.hgetall(f"{board}:hist").items()}   # cached 1s in app memory
    higher = sum(c for b, c in hist.items() if b > bucket(score))
    same   = hist.get(bucket(score), 0)
    est = higher + same // 2 + 1        # assume uniform inside the bucket
    return est, "approx"
```
Numbers: 100 M players, scores 0–1 000 000, bucket 100 → 10 000 buckets → the histogram is ~160 KB; the whole thing is cached in each API process and refreshed every second. Error is at most half a bucket's population — e.g. a bucket with 20 000 players gives ±10 000 on a rank of ~40 M (0.025 %). 

**Trimming the exact tier:** a background job runs `ZREMRANGEBYRANK board:top 0 -(top_size+1)` to keep the ZSET at ~1 M entries; players that fall out are still in the durable store and the histogram.

## 8. Scaling, bottlenecks & failure modes

| Issue | Impact | Mitigation |
|---|---|---|
| **Hot top-K key** (200 k reads/s) | Single Redis core saturated | Local/edge cache 1–2 s, read replicas, request coalescing |
| **Tournament spike** (everyone submits at the final second) | Write burst > 10× | Kafka buffering; aggregator consumers scale by partition count; shed to "best effort" ordering |
| **Redis node failure** | Lost recent writes, board unavailable | Replicas + Sentinel/Cluster failover; rebuild from snapshot + Kafka replay; serve stale cache meanwhile |
| **Rank scatter-gather latency** (option B) | Tail of slowest shard | Hedged requests, timeouts → fall back to approximate rank |
| **Big period rollover** (all boards at midnight UTC) | Thundering herd on new keys + cold caches | Stagger per region/timezone; pre-create keys; warm top-K |
| **Cheating / forged scores** | Corrupts rankings | Server-authoritative scores, signature checks, anomaly detection (statistical outliers), delayed shadow-ban removal (`ZREM` + log) |
| **Memory growth** | Boards never expire | TTL on old periods, archive to S3; prune inactive players from daily boards |
| **Dual-write drift** | DB and Redis disagree | Idempotent consumers, periodic reconcile, rebuild job |
| **Score ties flood** | Many players at the same score (e.g. level 1) | Composite score with timestamp; show "rank = tied at 5 000" bucket |
| **Region failover** | Lost board in region | Boards are derived; replay in standby region from replicated Kafka (MirrorMaker) |

**At 10× scale:** 1 B players — all-time ZSET 100 GB → must shard (option B/C), histogram-based approximate rank for the tail, top-tier exact; ingest via Kafka stays horizontally scalable.

## 9. Trade-offs & alternatives

| Decision | Choice | Alternative | Why |
|---|---|---|---|
| Ranking engine | Redis ZSET | SQL index + COUNT | O(log N) rank, in-memory, simple |
| Exactness | Exact top tier + approximate tail | Exact for all | Exact rank for 100 M costs 8× fan-out, little user value |
| Pipeline | Kafka → workers | Direct write from API | Smoothing, idempotency, replay/rebuild |
| Persistence | Event log + materialised totals | Only Redis (AOF) | Redis is derived; DB is truth |
| Partitioning | Player hash (B) for writes; score-range (C) for read speed | Single board node (A) | Depends on board size / write rate |
| Reads | Local+edge cache | Hit Redis each time | 99 % less Redis load, ≤ 2 s staleness |
| Alternative stores | DynamoDB + GSI, Cassandra + materialised top-N, Elasticsearch `sort`, Aerospike | — | Possible but need O(1)-ish rank → Redis/ordered structure best |

## 10. Follow-up questions (with answers)

1. **Why a sorted set and not `ORDER BY score DESC LIMIT 10`?** Rank queries need order statistics. A ZSET's skip list stores spans so `ZREVRANK` is O(log N); SQL needs `COUNT(*) WHERE score > ?` which is O(N) scan or an index-range count; at high write rates B-tree churn also hurts.
2. **How do you handle ties fairly?** Encode the tie-break into the score (`score` high bits, inverted timestamp low bits) or use equal scores plus lexicographic member order. Define it as "earlier wins"; document it; test boundary at 2^53 precision.
3. **How do you get the exact rank for 100 M players when sharded by hash?** `rank = 1 + Σ_shards ZCOUNT(shard, (my_score, +inf))`, executed in parallel; with ties incorporate the composite key. Cost = K pipelined calls.
4. **What if one board has 100 k writes/s?** Shard by player hash into K ZSETs, batch writes by pipeline, buffer in Kafka; top-K = k-way merge of per-shard top-K lists (each returns its local top-K, merged by a heap) — correctness holds because a global top-K must be within the union of local top-Ks.
5. **How do you reset a weekly leaderboard at midnight without downtime?** Period-scoped keys; scheduler snapshots, then clients/aggregators switch to the new key by computing `period_id` from event time (not wall clock — events delayed past midnight still attribute to the right week). Old key lives read-only for the archive window.
6. **How do you recover if Redis loses data?** Leaderboard is derived: restore RDB snapshot and replay events since the snapshot offset from Kafka; or full rebuild from the durable `player_scores` table by bulk `ZADD` (100 M entries ≈ minutes with pipelining across shards).
7. **Friends leaderboard for users with 5 000 friends?** `ZMSCORE` batch (single call), sort client-side, cache 30 s. Not feasible for millions of friends — cap or precompute for active subset.
8. **Can the user see their rank instantly after a match?** Return the rank synchronously from the write path (pipelined `ZADD`+`ZREVRANK`), accepting that a slow DB write is async (queued) — or optimistic local update.
9. **How do you prevent cheating?** Scores come only from authoritative servers (signed), validate plausibility (max score per match, rate limits), anomaly detection (z-score vs cohort), admin tooling to `ZREM` and reconcile with the event log, and soft-hide suspicious accounts pending review.
10. **What about a leaderboard of "most improved" or percentile?** Percentile = `rank/N` with `ZCARD`. "Most improved" is a derived board computed from deltas (`ZINCRBY` with delta = new - weekly baseline).
11. **Memory estimate for 1 B entries?** ~100 GB per 1 B at ~100 B each; plus replica copy and fork headroom → shard across ≥ 8×32 GB primaries; consider storing only IDs and score (compact member encoding e.g. 8-byte binary ids).
12. **Why not use a Bloom filter/Count-Min for ranking?** Count-Min gives approximate frequencies, not ordered ranks; a histogram/CDF sketch (t-digest, quantile sketch) *does* give approximate percentile ranks — a good fit for the long-tail tier.

## 11. Level calibration

| Level | What we expect |
|---|---|
| **Mid** | Knows Redis sorted sets, ZADD/ZREVRANGE/ZREVRANK; durable DB behind it; cache top-K; basic capacity (10 GB fits in RAM); mentions periodic resets via key naming. |
| **Senior** | Quantifies ops/s and memory; Kafka ingest with idempotency; explains skip-list rank complexity; discusses sharding trade-offs (hash vs range) and scatter-gather; tie-breaking; replica lag and rebuild strategy; hot-key mitigation; read-your-writes. |
| **Staff** | Hybrid exact/approximate design with histograms or quantile sketches; windowed boards (rolling) cost analysis; multi-region story, anti-cheat/fraud pipeline, operational runbooks (rollover storms, rebuild time), cost vs product value of exactness (what rank is *worth*), and generalisation to other ranked feeds. |

## 12. Pitfalls / red flags

- 🔴 SQL `ORDER BY` + `COUNT(*)` for rank at hundreds of millions of rows.
- 🔴 Trusting client-submitted scores.
- 🔴 Treating Redis as the only copy with no replay path.
- 🔴 Ignoring ties and the 2^53 double-precision limit when packing a timestamp.
- 🔴 One giant ZSET and no plan for hot-key/ops ceilings or fork-time memory spikes.
- 🔴 Using `KEYS`/`ZRANGE 0 -1` on big sets in production.
- 🔴 Hitting Redis on every top-K read.
- ⚠️ Pursuing exact global rank for 100 M players when "Top 5 %" meets the product need.
- ⚠️ Using wall-clock time for period attribution (late events land in the wrong week).

## 13. Roadmap concepts used (cross-links) & sources

**In this repo**
- [Redis & distributed caching (sorted sets, leaderboards, clustering)](../06-caching/04-redis-and-distributed-caching.md) · [Caching fundamentals](../06-caching/01-caching-fundamentals-and-layers.md) · [Eviction, stampede, hot keys](../06-caching/03-eviction-and-invalidation.md)
- [Sharding & partitioning](../05-databases/04-sharding-and-partitioning.md) · [Replication](../05-databases/03-replication.md) · [NoSQL types](../05-databases/02-nosql-types.md)
- [Message queues](../07-asynchronism/01-message-queues.md) · [Kafka](../07-asynchronism/05-kafka-and-event-streaming.md) · [Idempotent operations](../07-asynchronism/04-idempotent-operations.md)
- [Probabilistic data structures (skip list, Count-Min)](../12-distributed-systems-advanced/04-probabilistic-data-structures.md) · [CDC & outbox](../12-distributed-systems-advanced/06-gossip-quorum-crdt-and-cdc.md)
- Related cases: [Top-K trending](./30-top-k-trending.md) · [News feed](./10-news-feed-twitter.md) · [Distributed cache](./05-distributed-cache.md) · [Rate limiter](./03-rate-limiter.md)
- LLD: [LRU cache](../../LLD/06-lld-problems/13-lru-cache.md) · [Online auction](../../LLD/06-lld-problems/21-online-auction.md) · [Cricinfo](../../LLD/06-lld-problems/33-cricinfo.md)

**External sources**
- Redis docs — [Sorted sets](https://redis.io/docs/latest/develop/data-types/sorted-sets/) and [ZADD](https://redis.io/docs/latest/commands/zadd/) · [Redis Cluster spec](https://redis.io/docs/latest/operate/oss_and_stack/reference/cluster-spec/)
- William Pugh — [Skip Lists: A Probabilistic Alternative to Balanced Trees (1990)](https://15721.courses.cs.cmu.edu/spring2018/papers/08-oltpindexes1/pugh-skiplists-cacm1990.pdf)
- Dunning & Ertl — [Computing extremely accurate quantiles using t-Digests](https://arxiv.org/abs/1902.04023)
- ByteByteGo — [system-design-101](https://github.com/ByteByteGoHq/system-design-101) · [system-design-primer](https://github.com/donnemartin/system-design-primer)
- Alex Xu, *System Design Interview Vol. 2* — "Real-time Gaming Leaderboard" chapter (book).
