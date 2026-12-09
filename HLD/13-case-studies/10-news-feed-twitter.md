# Design a News Feed / Twitter Timeline

> **Difficulty:** Hard · **Frequently reported at:** Meta, Twitter/X, LinkedIn, Pinterest, Snap, Google, Amazon (one of the most-asked HLD questions; also "design Facebook news feed", "design Instagram feed") · **Time budget:** 45–60 min
> **Roadmap topics exercised:** [Caching](../06-caching/02-caching-strategies.md) · [Pub/Sub & fan-out](../07-asynchronism/06-publish-subscribe.md) · [Message queues / Kafka](../07-asynchronism/05-kafka-and-event-streaming.md) · [Sharding](../05-databases/04-sharding-and-partitioning.md) · [Denormalization](../05-databases/05-federation-and-denormalization.md) · [Replication & consistency](../05-databases/03-replication.md) · [CQRS / materialized views](../10-cloud-design-patterns/02-data-management-patterns.md)
> **Related:** [Instagram](12-instagram-photo-sharing.md) · [Chat system](11-chat-system-whatsapp.md) · [Notification system](09-notification-system.md) · [Unique ID generator](06-unique-id-generator.md) · [Top-K / trending](30-top-k-trending.md) · LLD: [Social network](../../LLD/06-lld-problems/32-social-network.md)

## 1. Problem statement & clarifying questions

> "Design a service where users post short messages (tweets) and follow other users; each user sees a *home timeline* — a reverse-chronological (or ranked) feed of posts from the people they follow."

The core is one tension: **a post is written once but read by many followers; a feed is read far more often than posts are written.** You choose *when* to do the work of assembling a feed: at **write time** (fan-out-on-write / push), at **read time** (fan-out-on-read / pull), or a **hybrid** — and the reason a hybrid exists is the **celebrity problem** (one account with 100 M followers).

| Group | Question | Assumption |
|---|---|---|
| Scope | Post, follow, home timeline, user timeline, like/retweet? Search, trends, DMs? | Post (text ≤ 280 chars + media refs), follow/unfollow, **home timeline**, user timeline, like, retweet. Search/DM out of scope |
| Scale | MAU/DAU, posts/day? | **500 M MAU, 200 M DAU**, **50 M posts/day** (avg 0.25/DAU), each DAU opens feed **10×/day** |
| Graph | Avg followers/followees? Max? | Avg **200** followees; followers heavy-tailed: median ~50, p99 ~ 20 K, top accounts **10–100 M** |
| Ordering | Chronological or ranked? | **Reverse-chronological** (v1); ranking as a stage (§7.5) |
| Latency | Feed load time? | **p99 < 200 ms** to render first page (20 posts) |
| Freshness | How soon should a follower see a new post? | **< 5 s** for typical accounts; celebrities within ~10–30 s acceptable |
| Consistency | Strong? | Eventual; but **read-your-writes** for own posts |
| Media | Images/videos? | Stored in blob/CDN; feed carries URLs ([Instagram](12-instagram-photo-sharing.md), [video](13-video-streaming-youtube-netflix.md)) |
| History | How far back can a user scroll? | ~800 recent items from cache; older via DB (cursor) |

## 2. Requirements

**Functional**
1. `POST tweet` (text, media refs, reply/quote).
2. `follow/unfollow`.
3. `GET home timeline` (paginated, infinite scroll) — posts from followees.
4. `GET user timeline` — a user's own posts.
5. Like, retweet; counters (approximate OK).
6. Delete/edit propagation (soft delete visible quickly).

**Non-functional**
- **Read-heavy**: 20:1+ read/write on posts; feed read is the hot path.
- **Low latency** feed reads (< 200 ms p99); **high availability** (99.99 %, feed degrades to stale rather than errors).
- **Eventual consistency** for fan-out; no lost posts (durable).
- **Scalable to celebrities** without write storms; **graceful degradation**.
- **Cost efficiency**: memory for precomputed timelines is the dominant cost.

## 3. Capacity estimation

**Writes**
- 50 M posts/day ÷ 86 400 ≈ **580 posts/s** avg; peak ×5 (events) ≈ **3 000/s**.
- Likes/retweets: ~10× posts = 5 800/s avg (counters via async aggregation).

**Reads**
- 200 M DAU × 10 feed opens = 2 B/day ≈ **23 K feed reads/s** avg; peak ×3 ≈ **70 K/s**. Each read returns 20 items → 1.4 M item-reads/s peak (served from cache as IDs + hydrated objects).
- Read:write on posts ≈ 2 B ÷ 50 M = 40:1.

**Fan-out (push model) cost**
- Avg fan-out = avg followers ≈ 200 (followers ≈ followees on average).
- Timeline insertions: 580 × 200 ≈ **116 K inserts/s** avg; peak 3 000 × 200 = **600 K inserts/s**. Heavy but each is a tiny Redis `LPUSH/ZADD` (~100 K ops/s per core-bound node) → ~10–20 shard-primaries. OK.
- **Celebrity**: 1 post from a 50 M-follower account = **50 M inserts** — at 300 K inserts/s capacity = 170 s of *entire cluster capacity* per tweet. If 100 such accounts post at once, impossible → hence hybrid (§7.2).
- **Pull-model cost**: per read, merge 200 followee timelines → 200 key reads + merge. 70 K/s × 200 = **14 M ops/s** peak — an order of magnitude more expensive than push for the typical user.

**Storage**
- Post: id 8 B + user 8 B + text 280 B (UTF-8 ≤ ~560 B) + ts 8 B + media refs 100 B + counters/flags ≈ **~700 B** (say 1 KB with indexes) × 50 M/day = **50 GB/day = 18 TB/year** (+ replication ×3 = 55 TB/year). Media excluded (PB scale, blob store).
- Social graph: 500 M users × 200 edges × 2 directions (follows + followers) × 16 B ≈ **3.2 TB** (edge = user_id + follower_id + ts).
- **Timeline cache**: store only post ids (8 B) + maybe score/ts (8 B) → 16 B. Keep **800 entries** per user for **active** users (say 300 M "recently active" users in 30 d): 300 M × 800 × 16 B ≈ **3.8 TB**; for DAU only (200 M): 2.6 TB. With replication ×2 ≈ **5–8 TB RAM** across ~ 100–150 Redis nodes of 64 GB. Note: inactive users get **no precomputed timeline** (rebuilt lazily on login, "cache miss path").
- **Hot post/object cache**: hydrate by id from a post cache — 10–20 % of last 7 days = 350 M × 1 KB × 10 % ≈ 35 GB (small).
- Bandwidth: feed response ≈ 20 posts × 1.5 KB (with user snippets) = 30 KB → 70 K/s × 30 KB = **2.1 GB/s peak** (compress ×3–4 → ~600 MB/s); media goes via CDN.

## 4. API design

```http
POST /v1/posts
Authorization: Bearer <token>
Idempotency-Key: <uuid>
{ "text": "Hello world", "media_ids": ["m_91"], "reply_to": null, "quote_of": null }
201 Created   { "post_id": "1796413948123750400", "created_at": "2026-11-29T00:00:00Z" }   # Snowflake id (string)

DELETE /v1/posts/{post_id}                              -> 204
POST   /v1/users/{id}/follow    | DELETE .../follow     -> 204 (idempotent)
POST   /v1/posts/{id}/like      | DELETE .../like       -> 204

GET /v1/timeline/home?limit=20&cursor=<opaque>          # cursor = (last_post_id) or ranker session token
200 { "items": [ {post...}, ... ], "next_cursor": "1796413948123750001", "stale": false }

GET /v1/users/{id}/posts?limit=20&cursor=...            # user timeline (no fan-out; direct query)
GET /v1/timeline/home/updates?since_id=...              # "N new posts" pill (cheap count/peek)
```

- **Cursor pagination by post id** (time-sortable Snowflake IDs — see [unique ID generator](06-unique-id-generator.md)), not offset: stable under inserts, index-friendly (`WHERE id < cursor ORDER BY id DESC LIMIT 20`).
- Responses are **hydrated** (author name/avatar, counts) via batch gets (`MGET`) — never N+1 calls.
- `stale: true` when serving a degraded cached feed; clients can show a banner/refresh.

## 5. Data model

**Access patterns:** (1) append post; (2) get posts by id (batch); (3) list a user's posts newest-first; (4) get followers of u (fan-out); (5) get followees of u (pull model, celebrity merge); (6) read/trim home timeline.

| Data | Store | Key design |
|---|---|---|
| **Posts** | Sharded MySQL/Postgres or Cassandra/Manhattan-like KV | PK `post_id` (Snowflake), shard by `post_id` hash; secondary table **`user_posts`** partitioned by `author_id`, clustered by `post_id DESC` |
| **Social graph** | Sharded relational/graph-ish store (Twitter FlockDB; Facebook TAO) | Two tables: `follows(follower_id, followee_id, ts)` sharded by follower_id (for "who do I follow") and `followers(followee_id, follower_id, ts)` sharded by followee_id (for fan-out) — **dual-written** denormalisation |
| **Home timeline** (materialised view) | **Redis** list/sorted set per user (+ spill to disk store for older) | Key `tl:{user_id}` → `[post_id…]` newest first, capped ~800; shard by `user_id` |
| **Counters** (likes, retweets, views) | Redis/counter service → periodically flushed to DB | `cnt:{post_id}:likes`; sharded counters for hot posts |
| **Post cache** | Memcached/Redis | `post:{id}` → serialized post |
| **User profile** | Sharded SQL + cache | `user_id` |
| **Media** | Object store + CDN | by media id |
| **Celebrity flag** | in user profile / graph metadata | `is_celebrity`, `follower_count` |

```text
posts(post_id BIGINT PK, author_id BIGINT, text VARCHAR(560), media JSON, reply_to BIGINT, created_at TS, deleted BOOL)
user_posts(author_id, post_id DESC) -- (author_id partition key, post_id clustering)
follows(follower_id, followee_id, created_at)    PK (follower_id, followee_id)   -- shard by follower_id
followers(followee_id, follower_id, created_at)  PK (followee_id, follower_id)   -- shard by followee_id
```

**Why denormalise the graph twice?** One direction can't serve both "followees of u" (pull) and "followers of u" (push fan-out) without cross-shard scatter-gather. Paying double storage and dual writes buys single-shard reads for both. See [federation & denormalization](../05-databases/05-federation-and-denormalization.md), [sharding](../05-databases/04-sharding-and-partitioning.md).

**Why a precomputed timeline?** It is a **materialised view / CQRS read model** ([data-management patterns](../10-cloud-design-patterns/02-data-management-patterns.md)): reads become an O(1) key lookup instead of a 200-way merge.

## 6. High-level architecture

```mermaid
flowchart LR
    C["Clients (mobile / web)"] --> CDN["CDN (media, static)"]
    C --> LB["L7 LB / API Gateway (auth, rate limit)"]
    LB --> PS["Post Service"]
    LB --> TS["Timeline Service (read)"]
    LB --> GS["Graph Service (follow/unfollow)"]
    PS --> PDB[("Post store (sharded)")]
    PS --> K[["Kafka: post-created events"]]
    PS --> UP[("user_posts index")]
    K --> FO["Fan-out workers (partitioned by author)"]
    FO --> GS2["Graph read: followers(author)"]
    GS2 --> GDB[("Social graph store (sharded, dual-index)")]
    FO -->|"push post_id to each normal follower (active only)"| TL[("Timeline cache: Redis cluster")]
    TS -->|"1. read tl:user (ids)"| TL
    TS -->|"2. merge celebrity posts (pull)"| UP
    TS -->|"3. hydrate ids"| PC[("Post/User cache")]
    PC -->|"miss"| PDB
    TS --> RANK["Ranker / filters (optional)"]
    K --> CNT["Counters / analytics / search indexer / notifications"]
    GS --> GDB
    GS -->|"on follow: backfill recent posts"| TL
```

**Write path (post a tweet)**
1. Post Service: validate, assign Snowflake `post_id`, write to Post store + `user_posts` (durable, replicated) → ack 201 to the author (**author sees own post immediately** from `user_posts`/own-timeline merge).
2. Publish `PostCreated{post_id, author_id, ts}` to Kafka (outbox/transactional publish).
3. Fan-out workers consume (partition by `author_id`): look up follower list in pages (e.g. 10 K per batch); **for each follower who is active**, `LPUSH tl:{follower} post_id` + `LTRIM 0 799` (pipelined per Redis shard).
4. Skip fan-out if author is a **celebrity** (hybrid, §7.2); their posts are pulled at read time.
5. Side consumers: notifications, search index, counters, analytics.

**Read path (home timeline)**
1. Timeline Service reads `tl:{user}` (ids) from Redis (1 RTT).
2. For each **celebrity the user follows** (typically < 10–50, flagged in the user's "followed-celebrities" list), fetch their latest N post ids from `user_posts`/hot cache; merge by id (time order).
3. Hydrate: batch `MGET post:{id}` and author profiles from the cache; fall back to DB for misses.
4. Apply filters (blocked/muted users, deleted posts, privacy), optional ranking; return page + cursor.
5. Cache-miss path (inactive user returning, or Redis loss): **rebuild** timeline by pull — read followees (≤ 200), fetch each one's recent posts, merge top 800, write to cache; latency higher but rare.

## 7. Deep dives

### 7.1 Fan-out on write vs fan-out on read

| | **Push (fan-out-on-write)** | **Pull (fan-out-on-read)** |
|---|---|---|
| When feed is built | At post time | At read time |
| Read cost | **O(1)** key read (fast, cheap) | O(#followees) reads + merge (slow, expensive) |
| Write cost | O(#followers) inserts per post | O(1) |
| Freshness | New post appears after fan-out latency (ms–s) | Always fresh |
| Wasted work | Writes to inactive users' timelines; deleted/edited posts need fix-up | Repeated merge for same data |
| Storage | Duplicates ids per follower (cheap: 8–16 B each) | None extra |
| Celebrity | **Disaster**: 50 M inserts per post, hot-key writes, lag | Natural |
| Typical user | ✅ ideal | ❌ costly at 70 K reads/s |
| Failure | Fan-out backlog → stale feeds | Slow reads → timeouts |

**Quantified**: push does 116 K tiny writes/s average; pull does ~14 M reads/s at peak — push wins ~100× on total work for normal users because reads dominate.

### 7.2 The hybrid (what Twitter actually did) and the celebrity threshold

- **Rule**: if `follower_count > T` (e.g. 100 K–1 M, or by *active-follower* count), mark as **celebrity/"high-fan-out"** → **don't fan out**; at read time, merge their recent posts into the follower's precomputed timeline.
- **Cost model for choosing T**: fan-out cost per post ≈ `followers × c_w`; pull cost per post ≈ (read QPS of followers) × `c_r`. Break-even where `followers × 1 ≈ (reads of followers' feeds that include this author) × (merge cost)`. In practice choose T so that < 0.1 % of accounts (but ~30–50 % of total fan-out volume) are pulled.
- **Active-only fan-out**: only push to timelines of users active in last N days (e.g. 7–30); inactive users get lazily rebuilt on return. Cuts write amplification by 2–5×.
- **Tiered fan-out**: mid-size accounts (10 K–1 M) push to *active* followers asynchronously with lower priority; mega accounts pull.
- **Merge at read**: the user follows ≤ ~10–50 celebrities; fetch each one's latest ~20 post ids from a **hot celebrity cache** (a tiny, very hot dataset — ~100 K accounts × 20 ids) and merge-sort with the cached timeline by `post_id` (time-sortable). Cost: ≤ 50 cache reads in parallel → still one network round-trip batch.
- **Edge cases**: a user crossing the threshold (post-hoc flip) — future posts switch strategy; existing pushed entries remain valid. Unfollowing a celebrity → drop from the celebrity list (no timeline surgery needed); unfollowing a normal user → lazily filter at read (check followee set) or delete their ids (expensive; usually just filter and let trimming expire them).
- **Fan-out engineering**: chunked follower pages; **shuffle/rate limit** to avoid hammering a single Redis shard (a celebrity's followers sit across all shards — good — but a burst concentrates writes; use token buckets per shard); prioritise followers by recent activity so the most likely readers see it first (Twitter did "active users first").
- **Fan-out lag SLO**: p99 post→timeline < 5 s for normal accounts; alert on Kafka lag; backpressure by dropping to pull for the whole tier if backlog grows ([back pressure](../07-asynchronism/03-back-pressure.md)).

```python
import heapq
from itertools import islice

def home_timeline(cached_ids, celeb_feeds, limit=20, max_id=None):
    """cached_ids: list[int] newest-first (precomputed push part);
       celeb_feeds: list[list[int]] each newest-first (pulled at read time).
       Ids are time-sortable (Snowflake) so numeric order == time order."""
    streams = [iter(cached_ids)] + [iter(f) for f in celeb_feeds]
    merged = heapq.merge(*streams, reverse=True)        # k-way merge, newest first
    out, last = [], None
    for pid in merged:
        if max_id is not None and pid >= max_id:        # cursor: only older than max_id
            continue
        if pid == last:                                  # dedupe (e.g. retweets / double-push)
            continue
        out.append(pid); last = pid
        if len(out) == limit:
            break
    return out

if __name__ == "__main__":
    print(home_timeline([90, 80, 70, 40], [[95, 60], [85, 50]], limit=6))
    # [95, 90, 85, 80, 70, 60]
```

### 7.3 Timeline storage in Redis, hot keys and failure handling

- **Structure**: per user a **list** (`LPUSH` + `LTRIM`) of post ids, or **sorted set** (`ZADD` score=post_id) which makes dedupe and range/cursor queries natural: `ZREVRANGEBYSCORE tl:u (cursor -inf LIMIT 0 20`. Memory ~ 40–60 B/entry for ZSET vs ~ 8–16 B for compact lists/listpacks. Twitter stored timelines in a Redis-based cache ("Haplo"/Timeline Service) as compact lists of tweet ids + metadata.
- **Sharding**: `hash(user_id)` → shard (consistent hashing / slots) — a single user's timeline is on one shard; fan-out writes are spread uniformly. Replicas (1–2) for failover.
- **Not durable** by design: timeline cache is a derived view; on Redis loss we **rebuild** from posts + graph (slow path). Mitigate stampede of rebuilds (cap rebuild concurrency, serve a minimal "recent from top followees" feed first).
- **Memory control**: cap length (800), TTL for inactive users (evict timelines unused for 30 d), compress ids (varint), keep only ids (hydrate separately). See [eviction](../06-caching/03-eviction-and-invalidation.md) and [Redis](../06-caching/04-redis-and-distributed-caching.md).
- **Hot keys**: a viral post's `post:{id}` object and counters get millions of reads → replicate hot objects (L1 in-process cache, key suffixes), sharded counters (`likes:{id}:{0..N}` summed on read), CDN for static views.
- **Counters**: increments to Redis/Kafka → aggregator → DB; show approximate counts ("1.2 M"); exact counts only for the author's own analytics.
- **Deletes/edits**: write a **tombstone** (`deleted=true`) in post store + publish event; read path filters deleted posts at hydration (so timelines needn't be rewritten); background job removes ids.

### 7.4 Social graph storage and the follow action

- **Scale**: 500 M users × 200 edges = 100 B edges ≈ 3.2 TB (+ both directions). Sharded relational (Twitter's **FlockDB** was a sharded MySQL graph store with composite indexes) or a **TAO**-like object/association store with cache (Facebook).
- **Follower list pagination**: fan-out workers read `followers(author)` in pages (e.g. 5–10 K) ordered by follower id; each page enqueues sub-tasks, so one huge author is parallelised across many workers.
- **Follow**: dual-write both edges (transaction or outbox → idempotent), update counters, **backfill**: pull the followee's last ~20–50 posts into the follower's timeline so the new follow is immediately visible. If followee is celebrity → just add to the user's celebrity set.
- **Unfollow**: delete edges; mark in per-user "recently unfollowed" set to filter until trimmed.
- **Mutuals/Blocks/Mutes**: kept as separate small per-user sets, applied at read time (cheap, immediate; privacy-critical).
- **Consistency**: graph edges strongly consistent per user shard; fan-out reads from replicas (slightly stale OK).

### 7.5 Ranking, pagination, and quality of the feed

- **Reverse chronological** (v1) is simple and cheap. **Ranked feeds** (Facebook/X "For you") add: candidate generation (timeline cache + celebrity pulls + recommendations from graph-neighbours) → light ranker (features: author affinity, recency, engagement predictions) → heavy ML ranker on top ~500 → re-rank for diversity/policies. Keeps the same storage but adds a **scoring stage in the Timeline Service**; the ranker needs feature store lookups (≤ 20 ms budget) and caches rank results per session.
- **Stable pagination with ranking**: store a *session snapshot* (ranked list of ids for this session in cache) and paginate over it, otherwise reordering between pages causes duplicates/skips.
- **"New posts" pill**: poll `updates?since_id=` (cheap count) or push via SSE/WebSocket for online users ([real-time comms](../03-networking-dns-cdn/05-realtime-communication.md)).
- **Pre-warming**: when a user opens the app, prefetch next page; background refresh keeps the first screen fast.
- **Ads and injections**: merge sponsored posts at defined slots after ranking; frequency capped.

## 8. Scaling, bottlenecks & failure modes

| Concern | What happens | Mitigation |
|---|---|---|
| **Celebrity post** | 50 M writes, shard hot spots, lag | Hybrid pull for celebs, no fan-out; hot-celebrity cache; read-time merge |
| **Fan-out backlog** | Feeds stale (minutes) | Autoscale workers on Kafka lag, prioritise active followers, shed to pull mode, per-shard rate limits |
| **Redis shard failure** | Timelines for those users lost | Replicas + failover; rebuild on miss with throttling; graceful `stale` feed from a secondary cache |
| **Thundering rebuild** | After a cluster loss, millions rebuild at once | Concurrency caps, request coalescing per user, serve partial feed (top followees) first, warm in priority order |
| **Hot post object** | Cache node overload | L1 caching, key replication, CDN for post JSON, sharded counters |
| **Graph shard hot** | Mega-follower list scan | Paginated scans via replicas; precomputed follower id blocks; cache celebrity metadata |
| **Write amplification** | Cost of 116 K–600 K inserts/s | Active-only fan-out; trim to 800; batch pipelines; compress ids; skip when follower muted/blocked author |
| **Celebrity thresholds drifting** | Wrong strategy | Periodic reclassification; hysteresis (T_up > T_down) to avoid flapping |
| **Eventual consistency anomalies** | Own post missing, deleted post visible | Merge own recent posts at read time (read-your-writes); filter tombstones at hydration; session stickiness |
| **Multi-region** | Cross-region latency | Regional timeline caches; post replicated async cross-region (follower's region fan-out from replicated event stream); celebrities pulled from global hot cache; conflict-free because posts are immutable |
| **10× scale (2 B DAU?)** | 1 M posts/s? | Larger shards, finer partitioning (by user and by time), selective materialisation (only top-N for engaged users), more aggressive pull for mid-tier, ML-driven fan-out prediction |

**What breaks first:** fan-out write throughput and Redis memory, followed by hot-key hydration. That's why capacity planning centres on *timeline cache memory (TB)* and *fan-out inserts/s*.

## 9. Trade-offs & alternatives

| Decision | Choice | Alternative | Notes |
|---|---|---|---|
| Fan-out | Hybrid push/pull | Pure push (Instagram early on, small celebrity set) / Pure pull (simplicity) | Pure push fine if no mega accounts; pure pull fine if tiny scale or ranked-at-read systems |
| Timeline store | Redis lists/ZSETs of ids | Cassandra wide rows `(user, post_id DESC)` | Cassandra durable & cheaper per GB but higher latency; Twitter/Instagram historically used Redis (+ Cassandra/PG backing) |
| Ids | Snowflake time-sortable | UUID + timestamp column | Sortable ids make cursor pagination & merges trivial |
| Hydration | Cache-aside batch gets | Denormalise full post into timeline entries | Denormalising bloats memory & complicates edits/deletes; ids + cache is leaner |
| Graph | Dual-indexed sharded SQL / TAO | Graph DB (Neo4j) | Queries are 1-hop only; graph DBs don't scale like sharded KV for this access pattern |
| Ranking | Chronological first | ML ranking | ML needs feature store, experimentation, more infra; product-driven |
| Consistency | Eventual feed, strong own-posts | Strong everywhere | Cost and latency prohibitive |
| Delete handling | Tombstone + filter at read | Rewrite timelines | Rewrite is O(followers) per delete |

## 10. Follow-up questions (with answers)

1. **Why not compute the feed on read for everyone?** Reads outnumber posts ~40:1 and each feed read would merge ~200 followee streams; at 70 K reads/s that is ~14 M backend ops/s vs ~0.6 M inserts/s for push. Push shifts work to the (rarer) write and makes reads O(1).
2. **What breaks with pure push?** Celebrities: 50 M inserts per tweet, lag minutes, hot shards. Plus wasted writes to inactive users. Hence hybrid + active-only fan-out.
3. **How do you define "celebrity"?** Threshold on follower count (100 K–1 M) or, better, expected fan-out cost relative to read rate; with hysteresis and periodic re-evaluation; can also be per-region.
4. **How does a new follower see old posts?** On follow, backfill the last N posts from the followee into the follower's timeline (or add to the celebrity list); unfollow just removes from graph and filters at read.
5. **How do you keep timelines from growing forever?** Cap at ~800 items (`LTRIM`/ZSET trim), TTL/evict inactive users' timelines, and serve older history from the user-timelines in DB via cursor on demand.
6. **How do you ensure a user sees their own post immediately?** Merge the author's recent posts at read time (or write to the author's own timeline synchronously before returning 201); session affinity to read from the primary region/replica that has the write.
7. **How do you handle deleted posts?** Tombstone in the post store; hydration filters deleted; async job removes ids from timelines; cache invalidation of the post object; legal takedown prioritised.
8. **How do you paginate?** Cursor = last seen post id (time-sortable) — stable under new inserts; for ranked feeds cursor refers to a server-side session snapshot.
9. **How do you scale the counters (likes) for a viral tweet?** Sharded counters or Kafka → batched aggregation; read approximate values from cache; periodic reconcile to DB; no row-lock increments.
10. **How would you shard the post store?** By `post_id` hash (uniform) with a secondary `user_posts` partitioned by `author_id`; avoid sharding by time (hot latest shard); ids carry shard hints (Instagram style) if routing is needed.
11. **What if Redis loses a shard?** Timelines are derived: replicas fail over; otherwise rebuild lazily by pull for those users with rate limits and a partial-feed fallback; monitor rebuild queue.
12. **How do you add ranking later?** Insert a ranking stage after candidate retrieval (cached timeline + celeb posts + recs), with a feature store and ML model; store ranked session snapshot; A/B test; keep chronological fallback.
13. **How would you handle multi-region?** Posts are immutable and replicated; fan-out happens per region from the replicated event stream (so each region builds timelines for its local users); counters merge as CRDT-style sums; writes by a user go to their home region.

## 11. Level calibration

| Level | Expected |
|---|---|
| **Mid** | Understands feed = posts of followees; proposes either pull (SQL join) or push; adds cache & pagination; notes celebrity problem when prompted; basic schema with posts/follows. |
| **Senior** | Quantifies fan-out (116 K–600 K inserts/s), compares push/pull with numbers, designs hybrid with threshold, timeline cache sizing (TB), dual-indexed graph, hydration & counters, cursor pagination, failure/rebuild strategy, async via Kafka, read-your-writes. |
| **Staff** | Cost/benefit model for threshold & active-only fan-out, ranking architecture (candidate → rank → re-rank, feature store, session snapshots), multi-region design with immutable posts, abuse/spam/privacy (blocks, mutes, protected accounts), operational concerns (fan-out lag SLOs, shedding to pull, capacity planning, game-day for cache loss), evolution path from MVP; can critique Twitter's real-life choices. |

## 12. Pitfalls / red flags

- ❌ A single SQL query `SELECT … FROM posts WHERE author IN (followees) ORDER BY ts DESC` at scale (no precomputation).
- ❌ Pure push with no answer to celebrities (or pure pull with no cost numbers).
- ❌ Storing full post bodies in every follower's timeline (memory blow-up, edit/delete nightmare).
- ❌ Offset pagination (`LIMIT 20 OFFSET 400`) on a live feed.
- ❌ Sharding by timestamp/time ranges → hot shard; or sharding the follower graph in only one direction.
- ❌ Fan-out inline in the post request (blocking the author on 200+ writes) instead of async.
- ❌ Ignoring inactive users (wasting writes) and cache-rebuild stampedes.
- ❌ No story for deletes, blocks/mutes, or read-your-writes.
- ❌ Treating the timeline cache as durable source of truth.

## 13. Roadmap concepts used (cross-links) & sources

**In this repo**
- [Caching strategies](../06-caching/02-caching-strategies.md) · [Eviction & invalidation](../06-caching/03-eviction-and-invalidation.md) · [Redis & distributed caching](../06-caching/04-redis-and-distributed-caching.md)
- [Sharding](../05-databases/04-sharding-and-partitioning.md) · [Denormalization & federation](../05-databases/05-federation-and-denormalization.md) · [Replication](../05-databases/03-replication.md) · [SQL vs NoSQL](../05-databases/01-sql-vs-nosql.md)
- [Kafka & event streaming](../07-asynchronism/05-kafka-and-event-streaming.md) · [Pub/Sub](../07-asynchronism/06-publish-subscribe.md) · [Back pressure](../07-asynchronism/03-back-pressure.md) · [Data-management patterns (CQRS, materialized view)](../10-cloud-design-patterns/02-data-management-patterns.md)
- [Unique ID generator (Snowflake)](06-unique-id-generator.md) · [Notification system](09-notification-system.md) · [Instagram](12-instagram-photo-sharing.md) · [Chat system](11-chat-system-whatsapp.md) · [Top-K](30-top-k-trending.md)
- **LLD:** [Social network](../../LLD/06-lld-problems/32-social-network.md)

**External**
- [system-design-primer — Design the Twitter timeline and search](https://github.com/donnemartin/system-design-primer/tree/master/solutions/system_design/twitter) · [Design a social network (social_graph)](https://github.com/donnemartin/system-design-primer/tree/master/solutions/system_design/social_graph)
- [Raffi Krikorian — Timelines at Scale (InfoQ, QCon 2013)](https://www.infoq.com/presentations/Twitter-Timeline-Scalability/)
- [Bronson et al. — TAO: Facebook's Distributed Data Store for the Social Graph (USENIX ATC 2013)](https://www.usenix.org/system/files/conference/atc13/atc13-bronson.pdf)
- [twitter/the-algorithm — open-sourced recommendation/timeline code](https://github.com/twitter/the-algorithm)
- [Instagram Engineering — Scaling the feed & Sharding IDs](https://instagram-engineering.com/sharding-ids-at-instagram-1cf5a71e5a5c)
- [Redis — Sorted sets](https://redis.io/docs/latest/develop/data-types/sorted-sets/) · [Redis — Lists](https://redis.io/docs/latest/develop/data-types/lists/)
- [ByteByteGo system-design-101](https://github.com/ByteByteGoHq/system-design-101)
