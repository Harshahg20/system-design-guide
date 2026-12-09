# HLD Question Bank — 200+ System Design Questions

> **Level:** All levels · **Read time:** reference (skim by category) · **Use it for:** choosing practice problems, last-minute revision, mock interviews
> **Prerequisites:** [Interview framework](01-interview-framework.md) · **Companions:** [Company-wise list](04-company-wise-question-list.md), [Numbers cheatsheet](05-numbers-and-formulas-cheatsheet.md), [Trade-offs cheatsheet](06-tradeoffs-cheatsheet.md)

## 1. TL;DR

- **200+ HLD questions** in 12 categories: storage, social, messaging, media, geo, e-commerce/fintech, infra/platform, data/analytics, search, real-time, **ML/AI systems**, and classics.
- Questions with a full write-up link to a **case study** in [`../HLD/13-case-studies/`](../HLD/13-case-studies/README.md). The rest have a **4–8 line solution sketch**: components, key decisions, pitfalls.
- Difficulty: **E** (≈ SDE-1/2 warm-up, ≤ 30 min), **M** (SDE-2/3, standard 45-min), **H** (senior/staff depth, or very broad).
- A sketch is *not* a model answer — it is the **skeleton you should be able to expand to 45 minutes** using the [framework](01-interview-framework.md).

## 2. Why this matters in interviews

Interviewers draw from a **long tail**: the 20 famous questions (URL shortener, feed, chat…) plus variants that recombine the same building blocks (queues, caches, sharding, fan-out, geo-indexes, idempotency). If you can *map an unfamiliar prompt onto a known building block*, you can handle anything. Use the "Key concepts" column to practise that mapping.

## 3. How to use this bank

1. **Pick by concept, not by name.** Each row lists concepts tested; rotate through them.
2. For a **case-study question**: attempt cold for 45 min → read the case study → write the gap list.
3. For a **sketch question**: expand the sketch into a full design on paper in 20 minutes; then compare with the pitfalls.
4. Re-do problems **after 1 week** with a timer (spaced repetition).
5. Tags: 🟦 has case study · ⬜ sketch only. Difficulty: **E / M / H**.

> **Attribution:** Many topic ideas are paraphrased from public lists — the [System Design Primer](https://github.com/donnemartin/system-design-primer), [awesome-system-design-resources](https://github.com/ashishps1/awesome-system-design-resources), [karanpratapsingh/system-design](https://github.com/karanpratapsingh/system-design), [ByteByteGo system-design-101](https://github.com/ByteByteGoHq/system-design-101), [checkcheckzz/system-design-interview](https://github.com/checkcheckzz/system-design-interview), and Shashank's [system-design preparation notes](https://github.com/shashank88/system_design). Solution sketches are original summaries. Frequency claims elsewhere in this repo are hedged ("frequently reported", "likely").

## 4. Index

[A. Storage & data infrastructure](#a-storage--data-infrastructure) · [B. Social & content](#b-social--content) · [C. Messaging & communication](#c-messaging--communication) · [D. Media & streaming](#d-media--streaming) · [E. Geo & location](#e-geo--location) · [F. E-commerce & fintech](#f-e-commerce--fintech) · [G. Infra & platform](#g-infra--platform) · [H. Data & analytics](#h-data--analytics) · [I. Search](#i-search) · [J. Real-time systems](#j-real-time-systems) · [K. ML & AI systems](#k-ml--ai-systems) · [L. Classics & miscellaneous](#l-classics--miscellaneous)

Full-write-up quick index: [URL shortener](../HLD/13-case-studies/01-url-shortener.md) · [Pastebin](../HLD/13-case-studies/02-pastebin.md) · [Rate limiter](../HLD/13-case-studies/03-rate-limiter.md) · [KV store](../HLD/13-case-studies/04-distributed-key-value-store.md) · [Distributed cache](../HLD/13-case-studies/05-distributed-cache.md) · [ID generator](../HLD/13-case-studies/06-unique-id-generator.md) · [Crawler](../HLD/13-case-studies/07-web-crawler.md) · [Typeahead](../HLD/13-case-studies/08-autocomplete-typeahead.md) · [Notifications](../HLD/13-case-studies/09-notification-system.md) · [News feed](../HLD/13-case-studies/10-news-feed-twitter.md) · [Chat](../HLD/13-case-studies/11-chat-system-whatsapp.md) · [Instagram](../HLD/13-case-studies/12-instagram-photo-sharing.md) · [Video streaming](../HLD/13-case-studies/13-video-streaming-youtube-netflix.md) · [Uber](../HLD/13-case-studies/14-ride-sharing-uber.md) · [Proximity](../HLD/13-case-studies/15-proximity-service-yelp.md) · [Maps](../HLD/13-case-studies/16-google-maps.md) · [Dropbox](../HLD/13-case-studies/17-dropbox-google-drive.md) · [Docs](../HLD/13-case-studies/18-google-docs-collaborative-editing.md) · [Ticketing](../HLD/13-case-studies/19-ticket-booking-bookmyshow.md) · [Payments](../HLD/13-case-studies/20-payment-system.md) · [Wallet/UPI](../HLD/13-case-studies/21-digital-wallet-upi.md) · [E-commerce](../HLD/13-case-studies/22-ecommerce-amazon.md) · [Kafka](../HLD/13-case-studies/23-distributed-message-queue-kafka.md) · [Job scheduler](../HLD/13-case-studies/24-distributed-job-scheduler.md) · [Lock service](../HLD/13-case-studies/25-distributed-lock-service.md) · [Metrics](../HLD/13-case-studies/26-metrics-logging-monitoring-system.md) · [Search engine](../HLD/13-case-studies/27-search-engine.md) · [Leaderboard](../HLD/13-case-studies/28-leaderboard.md) · [Airbnb](../HLD/13-case-studies/29-hotel-booking-airbnb.md) · [Top-K](../HLD/13-case-studies/30-top-k-trending.md) · [Load balancer](../HLD/13-case-studies/31-load-balancer.md) · [CDN](../HLD/13-case-studies/32-content-delivery-network.md) · [S3](../HLD/13-case-studies/33-object-storage-s3.md) · [Stock exchange](../HLD/13-case-studies/34-stock-exchange.md) · [Zoom](../HLD/13-case-studies/35-video-conferencing-zoom.md) · [Ad clicks](../HLD/13-case-studies/36-ad-click-aggregation.md) · [CI/CD](../HLD/13-case-studies/37-code-deployment-cicd.md)

---

## A. Storage & data infrastructure

**Questions with a full case study**

| # | Question | Diff | Key concepts tested | Case study |
|---|---|---|---|---|
| 1 | Design a URL shortener (TinyURL/bit.ly) | E | base62/ID generation, read-heavy caching, 301 vs 302, expiry, analytics | 🟦 [01-url-shortener](../HLD/13-case-studies/01-url-shortener.md) |
| 2 | Design Pastebin | E | blob vs metadata split, object storage, expiry, abuse | 🟦 [02-pastebin](../HLD/13-case-studies/02-pastebin.md) |
| 3 | Design a distributed key-value store (Dynamo-style) | H | partitioning, consistent hashing, quorum, vector clocks, gossip, LSM | 🟦 [04-distributed-key-value-store](../HLD/13-case-studies/04-distributed-key-value-store.md) |
| 4 | Design a distributed cache (Memcached/Redis cluster) | M | eviction, sharding, replication, hot keys, stampede | 🟦 [05-distributed-cache](../HLD/13-case-studies/05-distributed-cache.md) |
| 5 | Design a unique ID generator (Snowflake) | M | k-sortable IDs, clock skew, worker IDs, ticket servers | 🟦 [06-unique-id-generator](../HLD/13-case-studies/06-unique-id-generator.md) |
| 6 | Design object storage (S3) | H | chunking, erasure coding, metadata service, durability (11 nines), consistency | 🟦 [33-object-storage-s3](../HLD/13-case-studies/33-object-storage-s3.md) |
| 7 | Design Dropbox / Google Drive | H | block-level dedup, delta sync, metadata DB, conflict resolution, notifications | 🟦 [17-dropbox-google-drive](../HLD/13-case-studies/17-dropbox-google-drive.md) |

**Sketch-only questions**

**8. Design a distributed file system (GFS / HDFS)** — **H** · *chunking, metadata master, replication, rack awareness, consistency*
- **Components:** single (HA) metadata master (namespace + chunk map, edit log + checkpoints), chunkservers storing 64–128 MB chunks, client library that talks to master only for metadata.
- **Key decisions:** 3× replication across racks; lease-based primary for mutation ordering; heartbeats + re-replication; relaxed consistency for record-append.
- **Pitfalls:** master as SPOF/memory bottleneck (namespace fits in RAM → federate), small-file problem, rebalancing storms. See the [GFS paper](https://static.googleusercontent.com/media/research.google.com/en//archive/gfs-sosp2003.pdf).

**9. Design a time-series database** — **H** · *LSM/columnar blocks, downsampling, high-cardinality tags, retention*
- **Components:** write-ahead log → in-memory head block → immutable compressed blocks (delta-of-delta timestamps, XOR floats); inverted index on tags; compaction; query engine.
- **Key decisions:** partition by time (and series hash); roll-ups for old data; TTL retention; ingest via batched protocol.
- **Pitfalls:** cardinality explosion from unbounded tag values, out-of-order writes, hot recent shard, query fan-out. Cf. [Facebook Gorilla paper](http://www.vldb.org/pvldb/vol8/p1816-teller.pdf).

**10. Design a photo blob store optimised for billions of small files (Haystack-style)** — **H** · *small-file problem, needle/volume files, in-memory index*
- **Components:** directory service, volume servers appending photos to large files, in-memory index (photo id → offset), CDN in front.
- **Key decisions:** one disk read per photo (no per-file inode metadata I/O); compaction for deletes; replication across volumes.
- **Pitfalls:** index rebuild time on restart (checkpoint it), delete/compaction coordination, hot photos (CDN). Cf. [Facebook Haystack](https://www.usenix.org/legacy/event/osdi10/tech/full_papers/Beaver.pdf).

**11. Design a distributed counter (page views / likes at scale)** — **M** · *write contention, sharded counters, eventual consistency, CRDT counters*
- **Components:** N sub-counters per key in KV store/Redis, write-behind aggregator, periodic roll-up to durable store.
- **Key decisions:** shard counter (key#rand(0..N)); read = sum or cached aggregate; approximate is OK for display, exact for billing (use stream aggregation).
- **Pitfalls:** hot key melting one node, double-counting on retries (idempotent events), reads that are too stale or too costly.

**12. Design a key-value store with per-key TTL (expiring keys)** — **M** · *lazy vs active expiry, timer wheels, memory reclaim*
- **Components:** hash table + expiry min-heap or hierarchical timing wheel; background sweeper sampling keys (Redis style) plus lazy check on read.
- **Key decisions:** lazy+active hybrid; replicate expirations as explicit deletes; jitter TTLs.
- **Pitfalls:** mass expiry spikes (avalanche), clock skew between replicas, memory not reclaimed if only lazy.

**13. Design a globally distributed SQL database (Spanner-style)** — **H** · *Paxos/Raft groups, 2PC across shards, TrueTime/HLC, interleaved tables*
- **Components:** range-partitioned splits, each a Raft group; transaction coordinator; timestamp oracle or bounded-uncertainty clocks; SQL layer.
- **Key decisions:** external consistency via commit-wait (Spanner) vs HLC (CockroachDB); leader placement near writers; read-only txns at snapshot timestamps.
- **Pitfalls:** cross-region latency on every commit, hot ranges, schema changes online. See [consensus](../HLD/12-distributed-systems-advanced/01-consensus-paxos-raft.md), [time & clocks](../HLD/12-distributed-systems-advanced/03-time-clocks-and-ordering.md), [Spanner paper](https://static.googleusercontent.com/media/research.google.com/en//archive/spanner-osdi2012.pdf).

**14. Design a backup & deduplication system** — **M** · *content-defined chunking, fingerprint index, reference counts, GC*
- **Components:** chunker (rolling hash), fingerprint index (SHA-256 → location), chunk store, snapshot manifests, garbage collector.
- **Key decisions:** variable-size chunks (better dedup under insertions); Bloom filter in front of the index; encrypt after dedup (or convergent encryption trade-off).
- **Pitfalls:** index too large for RAM, GC races with in-flight backups, restore performance from fragmented chunks.

**15. Design a tiered storage / cold archival system (hot–warm–cold–archive)** — **M** · *lifecycle policies, access-pattern tracking, retrieval SLAs, cost*
- **Components:** metadata with last-access time, lifecycle engine moving objects between tiers (SSD → HDD → tape/Glacier-like), restore queue.
- **Key decisions:** policy by age/size/access; minimum storage durations; async restore with notifications.
- **Pitfalls:** retrieval fees from flapping objects between tiers, small-object overhead, metadata growing larger than the data savings.

**16. Design a multi-region replicated key-value store with conflict resolution** — **H** · *multi-leader, LWW vs CRDT, vector clocks, anti-entropy*
- **Components:** regional clusters, async cross-region replication stream, conflict resolver, Merkle-tree anti-entropy.
- **Key decisions:** LWW with HLC for simplicity; CRDTs for counters/sets; per-key home region for strong ops.
- **Pitfalls:** lost updates under LWW, tombstone resurrection, replication lag visible to users (read-your-writes sessions). See [replication](../HLD/05-databases/03-replication.md), [CRDTs](../HLD/12-distributed-systems-advanced/06-gossip-quorum-crdt-and-cdc.md).

**17. Design a distributed sequencer / ordering service** — **H** · *total order, Raft log, batching, leader failover*
- **Components:** replicated log (Raft/Paxos group), batching sequencer, clients with sequence acknowledgements.
- **Key decisions:** single leader with group commit; fencing tokens for clients; epochs on failover.
- **Pitfalls:** leader as throughput ceiling (shard by key-space), duplicate submissions (idempotent request ids), clock dependence.

**18. Design a multi-tenant database-as-a-service** — **H** · *isolation, noisy neighbors, placement, backup/restore, quotas*
- **Components:** control plane (provisioning, placement, billing), data plane (shared clusters or per-tenant instances), proxy with tenant routing/limits.
- **Key decisions:** pooled vs siloed tenancy by tier; per-tenant quotas & throttling; tenant-aware sharding and migration.
- **Pitfalls:** noisy neighbor, one-size-fits-all schema migrations, cross-tenant data leakage bugs.

**19. Design an in-memory database with persistence (Redis-like)** — **M** · *single-threaded event loop, AOF/RDB snapshot, replication, eviction*
- **Components:** hash tables + specialised structures (sorted sets, streams), AOF with fsync policy, fork-based snapshots, replicas, cluster hash slots.
- **Key decisions:** durability knob (fsync always/everysec/no); copy-on-write snapshots; slot-based sharding (16 384 slots in Redis Cluster).
- **Pitfalls:** fork latency/memory spikes with large heaps, slow commands blocking the loop, eviction under memory pressure. See [Redis & distributed caching](../HLD/06-caching/04-redis-and-distributed-caching.md).

**20. Design a document database (MongoDB-like)** — **M** · *flexible schema, secondary indexes, sharding, replica sets*
- **Components:** storage engine (B-tree or LSM), oplog replication, config servers, query routers (mongos).
- **Key decisions:** shard key choice (hashed vs ranged), write concern/read concern levels, multi-document transactions only where needed.
- **Pitfalls:** monotonically increasing shard keys (hot shard), unbounded array growth, scatter-gather queries.

**21. Design a resumable large-file upload service** — **M** · *chunked uploads, checksums, resumability, pre-signed URLs*
- **Components:** upload session API, chunk store (object storage multipart), manifest/commit, integrity check (per-chunk hash).
- **Key decisions:** client-side chunking (5–100 MB), parallel parts, session expiry, GC of abandoned parts.
- **Pitfalls:** orphaned parts costing storage, retries causing duplicate parts (idempotent part numbers), auth tokens expiring mid-upload.

**22. Design a metadata service for a very large filesystem (billions of files)** — **H** · *namespace partitioning, directory hotspots, caching, consistency*
- **Components:** partitioned metadata store (by directory subtree or hash of inode), cache layer with leases, journal.
- **Key decisions:** dynamic subtree partitioning vs hash partitioning (renames cost vs balance); lease-based client cache.
- **Pitfalls:** huge directories as hot spots, cross-partition renames (need 2PC/saga), `ls` of a million entries.

**23. Design a distributed configuration store (etcd/ZooKeeper-like)** — **M** · *Raft, watches, leases, linearizable reads, small data*
- **Components:** 3–5 node Raft cluster, MVCC key space, watch streams, leases/TTL, client libs.
- **Key decisions:** linearizable reads via leader/ReadIndex vs serializable reads from followers; compaction of revisions.
- **Pitfalls:** treating it as a general DB (small values only), watch storms, odd-sized clusters and split-brain. See [consensus](../HLD/12-distributed-systems-advanced/01-consensus-paxos-raft.md).

**24. Design a content-addressable store (Git-object-store-like)** — **M** · *hashing, immutability, Merkle DAG, packfiles, garbage collection*
- **Components:** object store keyed by hash; refs; packfiles with delta compression; fetch/push negotiation.
- **Key decisions:** immutability gives free caching/dedup; reachability-based GC.
- **Pitfalls:** hash collisions (use strong hash), large binaries (LFS-like pointers), GC vs in-flight pushes.

**25. Design a write-optimised log store (WAL / commit log as a service)** — **M** · *append-only segments, fsync/group commit, retention, replication*
- **Components:** segment files + sparse index, replicated via leader/follower or quorum, tailing readers.
- **Key decisions:** group commit to amortise fsync; retention by size/time; page-cache friendly sequential I/O.
- **Pitfalls:** fsync policy vs durability claims, slow follower holding back ISR, unbounded segment count.

**26. Design a read-heavy product catalog store (billions of reads, rare writes)** — **M** · *denormalised read model, CDN/edge caching, invalidation, CQRS*
- **Components:** write DB (source of truth) → CDC → materialised read store + cache + CDN.
- **Key decisions:** versioned documents; cache-aside with event-driven invalidation; TTL as a safety net.
- **Pitfalls:** stale price/inventory mismatches (separate volatile fields), cache stampedes on launches.

---

## B. Social & content

**Questions with a full case study**

| # | Question | Diff | Key concepts tested | Case study |
|---|---|---|---|---|
| 27 | Design a news feed / Twitter timeline | M–H | fan-out on write/read/hybrid, celebrity problem, ranking, cache of timelines | 🟦 [10-news-feed-twitter](../HLD/13-case-studies/10-news-feed-twitter.md) |
| 28 | Design Instagram (photo sharing) | M | media pipeline, CDN, feed, follow graph, object storage | 🟦 [12-instagram-photo-sharing](../HLD/13-case-studies/12-instagram-photo-sharing.md) |

**Sketch-only questions**

**29. Design Facebook's social graph / friends service** — **H** · *graph storage, TAO-style cache, friend-of-friend, privacy checks*
- **Components:** objects + associations model, sharded MySQL/graph store with a write-through graph cache tier, async cross-region replication.
- **Key decisions:** denormalised adjacency lists per user; two-hop queries via precomputation or bounded traversal; ACL checks at read.
- **Pitfalls:** celebrity high-degree nodes, cache consistency across regions, N-hop explosion. Cf. [TAO paper](https://cs.uwaterloo.ca/~brecht/courses/854-Emerging-2014/readings/data-store/tao-facebook-distributed-datastore-atc-2013.pdf).

**30. Design Reddit (subreddits, voting, ranking)** — **M** · *vote counters, hot/top ranking algorithms, comment trees, caching*
- **Components:** posts/comments store, vote events → stream → score aggregation, ranked listing cache per subreddit.
- **Key decisions:** time-decayed "hot" score computed incrementally; comment tree stored as materialised path or closure table; vote dedupe by (user,item).
- **Pitfalls:** vote brigading/fraud, hot-thread write contention, deep comment tree rendering (lazy load "more replies").

**31. Design "People You May Know" (LinkedIn/Facebook)** — **H** · *graph traversal, offline batch + online filtering, feature scoring*
- **Components:** offline job (friends-of-friends counts, shared attributes) → candidate store; online ranker/filter (blocks, dismissed).
- **Key decisions:** precompute top-N per user daily; incremental updates for new connections; privacy filters online.
- **Pitfalls:** super-nodes making 2-hop joins explode (sample/cap), stale suggestions of already-connected users, feedback loops.

**32. Design Tinder (swipe & match)** — **M** · *geo search, deck prefetch, mutual-like detection, rate limiting*
- **Components:** geo-sharded profile index, recommendation queue per user, swipe service writing to a store, match detector.
- **Key decisions:** store swipes as (A→B) keys; on right-swipe check reverse key atomically; prefetch decks in batches; exclude seen.
- **Pitfalls:** race condition on mutual swipes (use atomic check-and-set or single-partition ownership), popular-profile hot spots, bots.

**33. Design a Q&A site (Stack Overflow / Quora)** — **M** · *relational model, tags, search, reputation, vote integrity*
- **Components:** relational core (questions, answers, votes, users), search index, cache of hot pages, async reputation updater.
- **Key decisions:** monolith + read replicas is a legit answer at this scale; denormalised vote counts; event-sourced reputation.
- **Pitfalls:** premature microservices, reputation double-award on retries, SEO/CDN caching of logged-in pages.

**34. Design Pinterest (pins, boards, discovery)** — **M** · *image pipeline, graph of boards/pins, home feed from interests, recommendation*
- **Components:** media pipeline (resize variants), pin/board stores sharded by user, follow graph, feed service mixing following + recommended.
- **Key decisions:** sharding by object id with embedded shard ids; asynchronous related-pins computation.
- **Pitfalls:** repin duplicate-content dedup, hot boards, recommendation cold start.

**35. Design TikTok's For-You feed** — **H** · *candidate generation, ranking, real-time feedback, video prefetch*
- **Components:** candidate generators (ANN retrieval on embeddings, trending, follow), ranker (model server), re-ranker (diversity), event stream for feedback, CDN prefetch.
- **Key decisions:** multi-stage funnel (1M → 1K → 100 → 10); real-time features from stream (watch time); exploration for new creators.
- **Pitfalls:** feedback loops/filter bubbles, cold start, latency budget across stages. See also #197 (recommendation system) in [section K](#k-ml--ai-systems).

**36. Design a comments system (nested, high-volume)** — **M** · *tree storage, pagination, ordering, moderation*
- **Components:** comments table keyed by (post_id, ts/id), parent pointers or materialised path, counters, moderation queue.
- **Key decisions:** cursor-paginate top-level; lazy load replies; rank by score/time; async spam checks.
- **Pitfalls:** hot posts (viral) → partition by (post, bucket), delete semantics for threads, N+1 on author lookups.

**37. Design a "likes / reactions" system** — **M** · *idempotent toggles, counters, dedupe, hot items*
- **Components:** likes store keyed by (item, user), counter service (sharded), async fan-in to feed/notification.
- **Key decisions:** unique (user,item) enforces idempotency; count is eventually consistent cache; "did I like?" via per-user bitmap/Bloom or point read.
- **Pitfalls:** hot celebrity posts, counter drift vs source of truth (periodic reconciliation), unlike race conditions.

**38. Design a follower/following service** — **M** · *bidirectional edges, large fan-out, counts, pagination*
- **Components:** two tables (followers by target, following by source), counters, event stream for downstream feed updates.
- **Key decisions:** dual-write via outbox; shard by user id; page by cursor; approximate follower counts.
- **Pitfalls:** hot celebrity partition (shard `user#bucket`), inconsistent dual writes, unfollow races.

**39. Design Stories (24-hour ephemeral content)** — **M** · *TTL, media pipeline, ring/tray ordering, view tracking*
- **Components:** story store with TTL, media variants on CDN, tray builder (who has unseen stories), viewer-log stream.
- **Key decisions:** TTL with soft-delete then physical purge; tray ranking cached per user; seen-state as compact set per author.
- **Pitfalls:** deleting from CDN after expiry (signed URLs/short TTL), view-count write storm, privacy leaks via URL guessing.

**40. Design a blogging/publishing platform (Medium/Substack)** — **E–M** · *CMS, CDN-heavy reads, subscriptions, email delivery*
- **Components:** content store + object storage, rendering/caching layer, subscription/payment service, email fan-out queue.
- **Key decisions:** static-ish rendering + CDN; async newsletter send via queue with rate pacing; search via index.
- **Pitfalls:** cache invalidation on edits, bulk-email deliverability/throttling, paywall enforcement at the edge.

**41. Design a polling/voting system (online voting, Twitter polls)** — **M** · *one-person-one-vote, counters, anti-fraud, audit*
- **Components:** vote write path (idempotent per voter), aggregation stream, results cache, audit log.
- **Key decisions:** unique constraint (poll, voter); approximate live tallies, exact final via batch; deadline enforcement server-side.
- **Pitfalls:** duplicate votes via retries/multiple accounts, hot poll partition, tally vs audit drift.

**42. Design a news aggregator (Google News / Flipboard)** — **M** · *crawl/ingest, dedup/clustering, ranking, freshness*
- **Components:** feed/crawler ingestion, near-duplicate clustering (SimHash/MinHash), ranker, per-topic indexes, personalisation layer.
- **Key decisions:** story clusters as the unit; freshness-weighted ranking; cache topic pages.
- **Pitfalls:** duplicate/near-duplicate flooding, publisher rate-limits, breaking-news latency.

**43. Design a content moderation pipeline** — **M–H** · *async scanning, ML classifiers, human review queue, appeals*
- **Components:** upload hook → queue → ML classifiers (text/image/video) → decision service → human review tooling → enforcement.
- **Key decisions:** pre- vs post-publication moderation by risk; hash-matching known bad content (PhotoDNA-style); risk-tiered SLAs.
- **Pitfalls:** false positives/appeals, reviewer well-being & queue prioritisation, adversarial evasion, regional policy differences.

**44. Design Facebook Timeline / user profile page** — **M** · *denormalised aggregates, time-ordered reads, privacy*
- **Components:** per-user activity log (time-ordered), aggregators for photos/friends/posts, caches, privacy filter.
- **Key decisions:** write-time denormalisation for read-heavy profile pages; cursor on (user_id, ts).
- **Pitfalls:** privacy changes retroactively applying, hot celebrity profiles, partial failures rendering sections (degrade gracefully). Cf. [timeline write-up](http://highscalability.com/blog/2012/1/23/facebook-timeline-brought-to-you-by-the-power-of-denormaliza.html).

**45. Design a block/mute/privacy-controls service** — **M** · *ACL evaluation at read, graph checks, consistency of enforcement*
- **Components:** relationship store (blocks/mutes/visibility), policy evaluation library/service, caches, audit.
- **Key decisions:** enforce at *every* read path (feed, search, notifications), not only profile; propagate via events; bloom filter prefilter.
- **Pitfalls:** stale caches leaking content after block, enforcement gaps in secondary systems (search/analytics), latency of policy checks in fan-out.

---

## C. Messaging & communication

**Questions with a full case study**

| # | Question | Diff | Key concepts tested | Case study |
|---|---|---|---|---|
| 46 | Design a notification system (push/SMS/email) | M | queues, templating, preferences, retries, dedupe, rate limits | 🟦 [09-notification-system](../HLD/13-case-studies/09-notification-system.md) |
| 47 | Design WhatsApp / chat system | M–H | WebSockets, message ordering, delivery receipts, offline store, group fan-out, E2E crypto | 🟦 [11-chat-system-whatsapp](../HLD/13-case-studies/11-chat-system-whatsapp.md) |
| 48 | Design Zoom / video conferencing | H | WebRTC, SFU vs MCU, signalling, adaptive bitrate, region routing | 🟦 [35-video-conferencing-zoom](../HLD/13-case-studies/35-video-conferencing-zoom.md) |

**Sketch-only questions**

**49. Design Slack (workspaces, channels, threads)** — **M–H** · *multi-tenant sharding, WebSocket gateway, search, message history*
- **Components:** gateway servers (WebSocket) + channel/presence servers, message store sharded by workspace/channel, search index, file service.
- **Key decisions:** shard by workspace (tenant isolation) with channel-level sub-sharding for giants; fan-out to online members via pub/sub; fetch history by cursor.
- **Pitfalls:** huge workspaces/channels (@channel storms), reconnect thundering herds, unread-count consistency. Cf. [Slack's real-time messaging](https://slack.engineering/real-time-messaging/).

**50. Design Discord (servers, voice, huge channels)** — **H** · *message storage at trillions scale, hot partitions, presence*
- **Components:** gateway, guild (server) actors, message store (wide-column partitioned by (channel, time bucket)), voice via SFU.
- **Key decisions:** time-bucketed partitions to bound partition size; request coalescing for hot channels; one in-memory owner per guild.
- **Pitfalls:** hot partitions on popular channels, compaction pauses (GC) in storage layer. See [How Discord stores trillions of messages](https://discord.com/blog/how-discord-stores-trillions-of-messages).

**51. Design an email service (Gmail-scale)** — **H** · *SMTP in/out, spam filtering, storage per mailbox, search, threading*
- **Components:** MTA fleet, spam/virus pipeline, mailbox store (wide-column per user), search index, IMAP/web frontends.
- **Key decisions:** shard by user; store immutable messages + mutable labels separately; async indexing.
- **Pitfalls:** deliverability/reputation (SPF/DKIM/DMARC), spam floods, attachment storage dedup, big-mailbox hot users.

**52. Design an SMS/OTP gateway** — **M** · *provider routing, retries, rate limits, delivery receipts, fraud*
- **Components:** API + queue, router choosing carrier/aggregator by cost/quality, DLR (delivery receipt) webhook processor.
- **Key decisions:** idempotent send requests; failover between providers; per-number rate limits; short OTP TTL.
- **Pitfalls:** SMS pumping fraud, duplicate sends on retry, carrier throttling, regional regulation (DLT in India, etc.).

**53. Design a push-notification gateway (APNs/FCM style, billions of devices)** — **M–H** · *token registry, fan-out, collapse keys, TTL, throttling*
- **Components:** device-token store, topic subscriptions, fan-out workers per platform, provider connection pools, feedback loop for invalid tokens.
- **Key decisions:** partition fan-out jobs by token ranges; collapse keys & TTL for stale messages; priority lanes.
- **Pitfalls:** invalid-token cleanup, provider rate limits, thundering fan-out on breaking news, regional time-zone scheduling.

**54. Design group chat for 100K members (broadcast channels)** — **H** · *fan-out on read, per-user cursors, rate limits*
- **Components:** channel log (single append-only stream), per-member read cursor, push only to online/active subscribers.
- **Key decisions:** store once, read many (avoid per-member inbox copies); push a lightweight "new message" signal then pull; slow-mode.
- **Pitfalls:** write amplification if inbox-per-user, reconnect storms, ordering across shards (use a channel sequencer).

**55. Design a webhook delivery system** — **M** · *at-least-once, retries/backoff, signing, DLQ, per-endpoint isolation*
- **Components:** event store, delivery queue partitioned per endpoint, worker pool with timeouts, signature (HMAC) service, retry scheduler, dashboard.
- **Key decisions:** exponential backoff with jitter up to N days; circuit-breaker per endpoint; at-least-once with idempotency keys for consumers.
- **Pitfalls:** one slow endpoint head-of-line blocking others, replay attacks (timestamp in signature), unbounded retries.

**56. Design a managed pub/sub service (Google Pub/Sub / SNS-like)** — **H** · *topics, subscriptions, ack/redelivery, ordering keys, scaling*
- **Components:** topic partitions, subscription cursors, ack deadlines, redelivery scheduler, push endpoints, DLQ.
- **Key decisions:** per-subscription state; ordering via ordering keys → partition; at-least-once default.
- **Pitfalls:** unbounded backlog, poison messages, ack deadline too short → duplicates. See [Pub/Sub](../HLD/07-asynchronism/06-publish-subscribe.md).

**57. Design ephemeral/self-destructing messaging** — **M** · *TTL, E2E encryption, screenshot limits, server-side deletion*
- **Components:** message relay store with TTL, E2E key exchange (Signal protocol idea), device-local timers.
- **Key decisions:** delete from server on delivery+ack; client enforces expiry; minimal metadata retention.
- **Pitfalls:** backups/replicas retaining data, multi-device sync, clock tampering.

**58. Design chat message search** — **M** · *per-user index, E2E tension, indexing latency, retention*
- **Components:** async indexer from message stream into per-tenant/per-user shards, query service with ACL filter.
- **Key decisions:** shard by user/workspace; index tokens not raw; local on-device search when E2E-encrypted.
- **Pitfalls:** index size vs retention, deleted messages lingering in index, cross-user leakage.

**59. Design a customer-support ticketing system (Zendesk-like)** — **M** · *state machine, SLA timers, routing, email ingestion*
- **Components:** ticket store, workflow/state engine, email-to-ticket parser, routing rules, SLA timers via scheduler, search.
- **Key decisions:** tickets as state machines with audit trail; SLA timers in a delay queue; tenant sharding.
- **Pitfalls:** email threading mismatches, SLA clocks with business hours/timezones, duplicate ticket creation.

**60. Design a VoIP calling service (1:1 audio calls)** — **H** · *signalling, NAT traversal (STUN/TURN), codecs, jitter buffers*
- **Components:** signalling servers (WebSocket/SIP), STUN/TURN relays, media over UDP (SRTP), presence.
- **Key decisions:** P2P when possible; TURN fallback; adaptive bitrate and FEC; regional relay selection.
- **Pitfalls:** TURN cost at scale, mobile network handoffs, call-setup latency. See [real-time communication](../HLD/03-networking-dns-cdn/05-realtime-communication.md).

**61. Design a bulk email/SMS marketing campaign system** — **M** · *scheduling, segmentation, throttling, unsubscribe compliance*
- **Components:** campaign planner, segment query → recipient batches, send workers with per-ISP throttles, tracking pixel/click redirects, suppression list.
- **Key decisions:** idempotent batch sends; IP warm-up and pacing; real-time suppression checks.
- **Pitfalls:** duplicate sends on retry, ISP blocklisting, time-zone-aware scheduling, legal opt-out.


---

## D. Media & streaming

**Questions with a full case study**

| # | Question | Diff | Key concepts tested | Case study |
|---|---|---|---|---|
| 62 | Design YouTube / Netflix (video streaming) | H | upload → transcode DAG, adaptive bitrate (HLS/DASH), CDN, metadata, recommendations | 🟦 [13-video-streaming-youtube-netflix](../HLD/13-case-studies/13-video-streaming-youtube-netflix.md) |
| 63 | Design a CDN | M–H | edge caching, request routing (anycast/DNS), cache hierarchy, invalidation, origin shield | 🟦 [32-content-delivery-network](../HLD/13-case-studies/32-content-delivery-network.md) |

**Sketch-only questions**

**64. Design Spotify (music streaming)** — **M** · *audio chunks, CDN, playlists, offline mode, recommendations*
- **Components:** catalog service, audio storage in multiple bitrates, CDN, playlist/library service, playback-event stream, recommendation pipeline.
- **Key decisions:** small segment streaming with prefetch of next track; playlists as ordered lists with fractional indexing/versions; DRM-protected offline cache.
- **Pitfalls:** royalty-grade play counting (dedupe, minimum-play thresholds), collaborative-playlist conflicts, cold CDN for new releases.

**65. Design Twitch / live streaming platform** — **H** · *ingest (RTMP/SRT), transcoding ladder, low-latency HLS, chat at scale*
- **Components:** regional ingest PoPs, live transcoders (multi-bitrate), segmenter/packager, CDN delivery, separate chat service.
- **Key decisions:** trade latency vs scale (HLS ~5–10 s, LL-HLS ~2–3 s, WebRTC <1 s for small audiences); origin shield to protect packagers; chat fan-out with sampling/slow-mode.
- **Pitfalls:** streamer failover mid-stream, transcoder capacity planning per stream, viral stream thundering herd on the playlist file.

**66. Design a live sports streaming service for 25M+ concurrent viewers (Hotstar-style)** — **H** · *predictable spikes, pre-warming, CDN multi-vendor, graceful degradation*
- **Components:** multi-CDN delivery, manifest origin with aggressive caching, autoscale/pre-scale on schedule, edge-tier request coalescing, feature-flagged "degrade" modes.
- **Key decisions:** pre-scale for known events (scale for the *peak*, not average); reduce non-essential features under load; throttle bitrate ladder.
- **Pitfalls:** autoscaling lag vs instant spikes (e.g., wicket moments), thundering herd on API calls at start/ad breaks, per-user licence/DRM server throughput.

**67. Design a video upload & transcoding pipeline** — **M–H** · *chunked upload, DAG of tasks, GPU/CPU workers, retries, idempotency*
- **Components:** upload service → object storage → queue → splitter → parallel transcoders per chunk/ladder → merger/packager → thumbnails/subtitles → publish.
- **Key decisions:** split by GOP/segment for parallelism; DAG orchestrator with per-task idempotency; spot instances with checkpointing.
- **Pitfalls:** poison/corrupt videos, stragglers (speculative re-execution), cost explosion from over-wide ladders for low-view videos (encode lazily).

**68. Design Google Photos** — **H** · *backup sync, dedup, face/object ML indexing, search, sharing*
- **Components:** upload/sync client, blob store + thumbnails, metadata DB, async ML pipelines (faces, labels, location), search index, sharing/ACL service.
- **Key decisions:** content hash dedup; ML as asynchronous enrichment; album/share via ACL lists.
- **Pitfalls:** privacy of face data, reprocessing when models update, hot shared albums.

**69. Design an image resizing / thumbnail service** — **E–M** · *on-demand vs precomputed, CDN caching, URL-signed transformations*
- **Components:** origin images, transformation workers, CDN with cache key = (image, params), signed URLs.
- **Key decisions:** on-demand with CDN caching for long-tail; precompute a small fixed set for hot sizes; limit allowed params (avoid DoS).
- **Pitfalls:** cache explosion from arbitrary sizes, CPU cost spikes, format negotiation (WebP/AVIF) via `Accept`.

**70. Design a podcast platform** — **E–M** · *RSS ingest, large static files, range requests, analytics*
- **Components:** RSS crawler/ingestor, episode metadata store, audio on object storage + CDN, download-count pipeline.
- **Key decisions:** HTTP range requests; IAB-style dedup for counts; push notifications on new episodes.
- **Pitfalls:** feed polling load (use WebSub/conditional GET), count inflation, cold start on popular episodes.

**71. Design offline downloads with DRM for a streaming app** — **M** · *licence servers, device binding, expiry, key rotation*
- **Components:** license service (Widevine/FairPlay/PlayReady), encrypted segments (CENC), device registry, download manager.
- **Key decisions:** time-boxed offline licences; concurrent-device limits; encrypt once, serve many.
- **Pitfalls:** licence server as a startup-spike bottleneck, clock tampering, revoked-account handling offline.

**72. Design Instagram Reels / short-video upload and playback** — **M–H** · *short-form transcoding, prefetch, ranking*
- **Components:** upload → fast transcode (few renditions) → CDN; feed ranker; client prefetch of next N videos.
- **Key decisions:** prioritise start-up latency (first segment small, preload); popularity-based CDN pre-warming.
- **Pitfalls:** battery/data cost of over-prefetch, rights/music licensing, abuse of reupload (perceptual hashes).

**73. Design a copyright/content-ID matching system** — **H** · *audio/video fingerprinting, index lookup, claims workflow*
- **Components:** fingerprint extractor, reference-fingerprint index (LSH or inverted hash), matching service, claim/dispute workflow.
- **Key decisions:** robust perceptual fingerprints; two-stage candidate → verify; async scanning on upload.
- **Pitfalls:** false positives (fair use), index scale, adversarial transformations.

**74. Design Imgur / image hosting** — **E** · *object storage, CDN, hashing for IDs, abuse*
- **Components:** upload API, object storage, metadata DB, CDN, moderation queue.
- **Key decisions:** content-hash dedup; short random IDs; lazy thumbnail generation; hotlink/bandwidth controls.
- **Pitfalls:** CDN egress cost, illegal content scanning, orphaned files.

**75. Design live comments / live chat for streams** — **M–H** · *very high fan-out, sampling, ordering, moderation*
- **Components:** ingest API, per-stream partition, sampler/aggregator, edge fan-out (WebSocket/SSE through pub/sub tier), moderation filter.
- **Key decisions:** *don't deliver everything to everyone* — sample/batch at high rates; eventual ordering is fine.
- **Pitfalls:** connection storms on stream start, per-viewer bandwidth, spam floods.

---

## E. Geo & location

**Questions with a full case study**

| # | Question | Diff | Key concepts tested | Case study |
|---|---|---|---|---|
| 76 | Design Uber / ride-sharing | H | driver location ingestion, geo-index, matching, ETA, surge, state machine, dispatch | 🟦 [14-ride-sharing-uber](../HLD/13-case-studies/14-ride-sharing-uber.md) |
| 77 | Design a proximity service (Yelp / nearby places) | M | geohash/quadtree/S2, read-heavy index, sharding, ranking | 🟦 [15-proximity-service-yelp](../HLD/13-case-studies/15-proximity-service-yelp.md) |
| 78 | Design Google Maps | H | map tiles, routing (Dijkstra/CH/A*), ETA with live traffic, geocoding | 🟦 [16-google-maps](../HLD/13-case-studies/16-google-maps.md) |

**Sketch-only questions**

**79. Design a food-delivery platform (Swiggy / DoorDash / Zomato)** — **H** · *three-sided marketplace, dispatch, ETA, menu/inventory, surge/batching*
- **Components:** restaurant/menu service, search & discovery (geo + cuisine), order service (state machine), dispatch/matching, rider tracking, payments, notifications.
- **Key decisions:** order as a saga across restaurant-accept → rider-assign → pickup → deliver; batched assignment (optimise multiple orders/riders) vs greedy; ETA = prep time + travel.
- **Pitfalls:** restaurant prep-time variance, rider cancellations, menu/stock freshness, peak lunch hot cells. LLD angle: [food delivery](../LLD/06-lld-problems/28-food-delivery.md).

**80. Design "Nearby Friends"** — **M–H** · *location pub/sub, privacy, update frequency, Redis geo*
- **Components:** location ingest via WebSocket, per-user latest-location cache with TTL, friend-channel pub/sub, geo proximity check.
- **Key decisions:** fan-out to *online friends only*; throttle updates (distance/time thresholds); opt-in sharing with expiry.
- **Pitfalls:** fan-out blow-up for users with many friends, battery drain, privacy leaks via precise coordinates.

**81. Design ride pooling (UberPool/Share)** — **H** · *route detours, batching, insertion heuristics, fairness*
- **Components:** request batcher (every few seconds), route-insertion optimiser, ETA service, pricing.
- **Key decisions:** batch to improve matches; constrain max detour and wait time; insert-based heuristic rather than full VRP.
- **Pitfalls:** NP-hard routing (use heuristics/time-boxed search), dynamic re-planning when riders cancel, fairness/pricing disputes.

**82. Design an ETA service** — **H** · *graph routing, live traffic, ML correction, caching*
- **Components:** road-graph partitions with contraction hierarchies, traffic ingestion stream (probe data), ML model correcting base ETA, cache by (origin cell, dest cell, time bucket).
- **Key decisions:** hierarchical routing for speed; segment speed aggregation per time-of-week; ML residual model.
- **Pitfalls:** cold segments (no probe data), cache staleness during incidents, tail latency on long routes.

**83. Design geofencing & location alerts** — **M** · *point-in-polygon at scale, spatial index, event dedupe*
- **Components:** geofence store with spatial index (R-tree/S2 cells), location event stream, enter/exit detector with per-device state, notifier.
- **Key decisions:** index fences by covering cells; keep last-known state per device to emit transitions only; hysteresis to avoid flapping.
- **Pitfalls:** GPS jitter generating false transitions, giant fences, per-device state size.

**84. Design a real-time fleet tracking system** — **M** · *high write rate, latest vs history, stream processing, maps UI*
- **Components:** device gateway (MQTT/TCP), Kafka, stream processor (latest position, geofence, alerts), hot store for latest + time-series store for history, map UI via WebSocket.
- **Key decisions:** separate "latest" (KV) from "history" (TSDB); downsample history; delta encoding.
- **Pitfalls:** out-of-order/duplicated GPS packets, offline buffering bursts, hot tenant skew.

**85. Design a bike/scooter-sharing service** — **M** · *IoT lock state, geo availability, reservation timeouts, rebalancing*
- **Components:** device gateway, vehicle state store, nearby-availability index, trip state machine, billing, ops rebalancing tools.
- **Key decisions:** reservation with TTL; trip as state machine with idempotent commands; battery/maintenance flags excluded from supply.
- **Pitfalls:** lost connectivity at end-trip (offline end), double reservations, theft/geo-fencing.

**86. Design surge / dynamic pricing** — **M–H** · *supply-demand aggregation per cell, smoothing, fairness, feedback*
- **Components:** per-cell demand/supply counters (stream), pricing model, multiplier cache, quote service with TTL'd quotes.
- **Key decisions:** hexagonal cells (H3); smoothing in time and space; lock quoted price for N minutes.
- **Pitfalls:** oscillation/feedback loops, boundary effects between cells, regulatory caps and transparency.

**87. Design a parking-spot finder / smart parking** — **E–M** · *sensor ingestion, availability counters, reservations, geo search*
- **Components:** sensor events → availability service, geo index of lots, reservation with hold-TTL, payments.
- **Key decisions:** per-lot counters with reconcile from sensors; soft holds expire automatically.
- **Pitfalls:** sensor drift, reservation hoarding, double booking under concurrent holds.

**88. Design a map tile service** — **M** · *pre-rendered/vector tiles, zoom levels, CDN, updates*
- **Components:** tile generation pipeline (offline), tile store keyed by (z,x,y), CDN, style service for vector tiles.
- **Key decisions:** vector tiles reduce storage/bandwidth and enable client styling; pre-generate to a max zoom, render on demand for deeper.
- **Pitfalls:** cache invalidation after map edits, hot tiles at city centres, storage at high zoom (4^z growth).

**89. Design last-mile delivery route optimisation** — **H** · *VRP heuristics, time windows, re-planning, driver app*
- **Components:** order intake, clustering/batching, VRP solver (heuristics/OR-tools-style) as a worker service, route publishing, live re-optimiser.
- **Key decisions:** solve offline in batches; time-boxed local search; incremental re-plans.
- **Pitfalls:** solver time vs freshness, infeasible windows, service-time variance.

**90. Design live location sharing ("share my trip")** — **M** · *time-boxed links, WebSocket/SSE fan-out, privacy*
- **Components:** share-token service, location stream to viewer channel, TTL cleanup.
- **Key decisions:** unguessable token with expiry; viewer subscribes to publisher channel; lower update rate.
- **Pitfalls:** link leakage, battery drain, stale position when app is backgrounded.

**91. Design a weather data / alert service** — **E–M** · *ingest from sensors/models, grid indexing, caching, alert fan-out*
- **Components:** ingestion (radar/stations/model output), gridded store, query API by lat/lon → grid cell, alerting by polygon subscriptions.
- **Key decisions:** cache forecasts per cell per hour; push alerts via geofence matching.
- **Pitfalls:** bursty model-run updates, query-time interpolation cost, alert storms.

**92. Design a flight tracker (live aircraft map)** — **M** · *ADS-B ingestion, high-rate updates, viewport queries*
- **Components:** receiver ingest, dedupe/merge stream, latest-position store with spatial index, viewport subscription via WebSocket.
- **Key decisions:** subscribe by tile/viewport; throttle to 1 Hz; interpolate on client.
- **Pitfalls:** duplicate/conflicting reports, hot tiles around hub airports, mobile bandwidth.

---

## F. E-commerce & fintech

**Questions with a full case study**

| # | Question | Diff | Key concepts tested | Case study |
|---|---|---|---|---|
| 93 | Design a payment system | H | idempotency, ledger, PSP integration, reconciliation, exactly-once effects, state machine | 🟦 [20-payment-system](../HLD/13-case-studies/20-payment-system.md) |
| 94 | Design a digital wallet / UPI | H | double-entry, atomic transfers, limits, bank rails, saga/2PC | 🟦 [21-digital-wallet-upi](../HLD/13-case-studies/21-digital-wallet-upi.md) |
| 95 | Design Amazon (e-commerce) | H | catalog, search, cart, checkout, inventory, order saga, recommendations | 🟦 [22-ecommerce-amazon](../HLD/13-case-studies/22-ecommerce-amazon.md) |
| 96 | Design BookMyShow / ticket booking | M–H | seat locking, TTL holds, concurrency, flash-sale spikes, payments | 🟦 [19-ticket-booking-bookmyshow](../HLD/13-case-studies/19-ticket-booking-bookmyshow.md) |
| 97 | Design Airbnb / hotel booking | M–H | availability calendar, double-booking prevention, search + ranking, payments/escrow | 🟦 [29-hotel-booking-airbnb](../HLD/13-case-studies/29-hotel-booking-airbnb.md) |
| 98 | Design a stock exchange / order matching engine | H | order book, price-time priority, sequencer, determinism, low latency | 🟦 [34-stock-exchange](../HLD/13-case-studies/34-stock-exchange.md) |

**Sketch-only questions**

**99. Design a flight-booking system** — **H** · *inventory across fare classes, GDS integration, holds, price changes, overbooking*
- **Components:** search (cached fares/availability), booking/PNR service, supplier/GDS adapters, payment, ticketing, notifications.
- **Key decisions:** short-lived price/seat hold; search results are *cached and possibly stale* → re-validate at booking; saga for book → pay → ticket.
- **Pitfalls:** price changes between search and pay, partial failure (paid but not ticketed → compensate/refund), overbooking policy.

**100. Design a flash-sale system (e.g., limited-quantity launch)** — **H** · *burst traffic, inventory contention, queueing, fairness, bot defense*
- **Components:** CDN/static shell, virtual waiting room, rate limiter, atomic inventory counter (Redis `DECR`/Lua) as admission gate, order queue, async fulfilment.
- **Key decisions:** reject early (cheap) before touching the DB; reserve inventory with TTL; async order creation.
- **Pitfalls:** overselling from race conditions, cache/DB inventory drift, bots, thundering herd on a single SKU key.

**101. Design an inventory management system** — **M–H** · *reservation vs commit, multi-warehouse, eventual vs strong, oversell policy*
- **Components:** inventory ledger (events) per SKU×location, reservation service with TTL, availability read-model, replenishment feeds.
- **Key decisions:** available = on-hand − reserved; strong consistency per SKU partition; read model eventually consistent; backorder policy.
- **Pitfalls:** reservation leaks (expire/timeouts), cross-warehouse allocation races, reconciling physical counts.

**102. Design a shopping cart service** — **E–M** · *guest vs logged-in carts, merge, TTL, price changes, high availability*
- **Components:** cart store (KV/Dynamo-style) keyed by user/session, merge on login, price/stock re-validation at checkout.
- **Key decisions:** availability over consistency (Dynamo cart origin story); store SKU+qty not prices; conflict merge = union/max.
- **Pitfalls:** stale prices, deleted-item resurrection with naïve merge, unbounded carts.

**103. Design an order management system (OMS)** — **H** · *order state machine, saga, idempotent steps, returns/refunds*
- **Components:** order service (state machine), orchestrator, payment/inventory/shipping adapters, event log, customer notifications.
- **Key decisions:** orchestration (workflow engine) vs choreography; compensation per step; immutable event history.
- **Pitfalls:** stuck orders without timeouts/watchdogs, duplicate events, partial refunds math. See [saga & 2PC](../HLD/12-distributed-systems-advanced/02-distributed-transactions-saga-2pc.md).

**104. Design a coupon / promotion engine** — **M** · *rule evaluation, stacking, per-user limits, budget caps*
- **Components:** rules store (conditions/actions), evaluation engine, usage counters (per user & global), simulation/preview tools.
- **Key decisions:** precompute eligible promos; atomic counters for usage caps; deterministic stacking/priority.
- **Pitfalls:** abuse (multi-account), race on last-use coupons, rule conflicts, performance of rule evaluation at checkout.

**105. Design an online stock brokerage** — **H** · *order routing, risk checks, market data fan-out, positions/ledger, regulatory audit*
- **Components:** order gateway, pre-trade risk engine, smart order router → exchange adapters, market-data distribution, portfolio/ledger service, audit store.
- **Key decisions:** pre-trade checks in-memory and low-latency; ledger is append-only double-entry; separate read-optimised portfolio views. LLD angle: [stock brokerage](../LLD/06-lld-problems/30-stock-brokerage.md).
- **Pitfalls:** market-open spikes, stale quotes, state divergence vs exchange (reconcile), regulatory record keeping.

**106. Design a double-entry ledger service** — **H** · *immutability, balances as derived data, atomicity, idempotency, audit*
- **Components:** accounts, journal entries (debits = credits), balance snapshots, idempotent posting API, reconciliation jobs.
- **Key decisions:** append-only entries, balance derived and cached; serialisable txns per account or partitioned by account; idempotency key per posting.
- **Pitfalls:** hot accounts (platform fee account) → shard sub-accounts, negative balances, backdated entries, float math (use integers/decimals).

**107. Design a fraud detection system (rules + ML, real-time)** — **H** · *low-latency scoring, feature store, rules engine, feedback labels, false positives*
- **Components:** event stream, feature computation (real-time aggregates), rules engine, ML scorer, decision service (allow/step-up/deny), case-management, label feedback.
- **Key decisions:** hybrid rules+ML; strict latency budget (e.g., tens of ms) with fail-open/closed policy per risk; velocity features via windowed counters.
- **Pitfalls:** training/serving skew, delayed labels (chargebacks in weeks), adversaries adapting, unexplained declines. See also #195 (feature store) in [section K](#k-ml--ai-systems).

**108. Design a subscription billing system** — **M–H** · *recurring schedules, proration, retries (dunning), invoices, taxes*
- **Components:** plan/pricing catalog, subscription state machine, scheduler for renewals, invoice generator, payment retries, entitlement service.
- **Key decisions:** time-zone-safe schedulers; idempotent invoice generation per period; dunning with smart retry windows.
- **Pitfalls:** double-charging on retry, proration edge cases, clock/month-end logic, revenue recognition.

**109. Design a price tracker / price-comparison site (e.g., Junglee-style)** — **M** · *crawl/feeds, normalization, product matching, history store*
- **Components:** crawlers/feeds, product-matching (GTIN, ML), time-series price store, alerts, search.
- **Key decisions:** respectful crawl schedule by popularity; canonical product entity; change-only storage.
- **Pitfalls:** anti-bot/legal constraints, mismatched products, stale prices shown as current.

**110. Design a payment reconciliation system** — **M–H** · *file ingestion, matching, breaks workflow, idempotent processing*
- **Components:** settlement file ingest (SFTP/API), normaliser, matching engine (exact → fuzzy), exceptions queue, adjustments/ledger entries.
- **Key decisions:** match on (reference, amount, date) with tolerances; immutable raw files; replayable pipeline.
- **Pitfalls:** timing differences across cut-offs, duplicates, partial settlements, FX rounding.

**111. Design a Stripe-like payments API platform** — **H** · *API design, idempotency keys, webhooks, versioning, multi-tenant isolation, PCI*
- **Components:** public API gateway, payment intents state machine, vault/tokenisation (PCI scope isolation), PSP routing, webhook delivery, dashboard/reporting.
- **Key decisions:** idempotency-key storage with request fingerprint; PaymentIntent lifecycle; date-based API versioning; secrets/tokens never touch app logs. See Stripe's [idempotency](https://stripe.com/blog/idempotency) and [API design](https://stripe.com/blog/payment-api-design) posts.
- **Pitfalls:** retried requests creating duplicates, webhook ordering assumptions, PCI scope creep, ledger/PSP mismatches.

**112. Design a crypto exchange** — **H** · *matching engine, wallets (hot/cold), custody, deposits/withdrawals confirmations*
- **Components:** order book/matching engine (single-threaded per market), ledger, wallet service (hot/warm/cold), blockchain watchers, risk & surveillance.
- **Key decisions:** deterministic matching with a sequenced log; confirmation thresholds per chain; withdrawal approvals & limits.
- **Pitfalls:** reorgs (credited deposits reversed), hot-wallet exposure, API rate abuse, precision (use integer satoshis/wei).

**113. Design a loyalty / rewards points system** — **M** · *ledger of points, expiry, redemption atomicity, fraud*
- **Components:** points ledger (earn/burn/expire entries), rules for earn rates, redemption service, expiry batch.
- **Key decisions:** immutable ledger with FIFO burn for expiry; idempotent earn events from orders.
- **Pitfalls:** double-earn on retries, returns clawing back points, balance reads vs concurrent redemptions.

**114. Design product ratings & reviews** — **M** · *aggregation, spam/fake review detection, ranking helpfulness, eventual counters*
- **Components:** reviews store, aggregator for rating stats, helpfulness votes, moderation/fake-detection pipeline, search.
- **Key decisions:** store (user,product) unique; incremental rating averages (sum,count); verified-purchase badge.
- **Pitfalls:** review bombing, hot products, recalculating averages on edits/deletes.

**115. Design an online auction system (eBay)** — **M–H** · *bid concurrency, end-time handling, sniping, proxy bidding*
- **Components:** auction service (single-writer per auction), bid log, timer/closer, notifications, payments/escrow. LLD angle: [online auction](../LLD/06-lld-problems/21-online-auction.md).
- **Key decisions:** serialise bids per auction (partition by auction id); extend end time on late bids; proxy (max) bidding.
- **Pitfalls:** clock skew on end time (use server time), lost bids on failover, shill bidding.

**116. Design refunds & chargebacks handling** — **M** · *state machines, deadlines, evidence, ledger reversals*
- **Components:** dispute intake (webhooks from acquirer), case state machine with deadlines, evidence collector, ledger adjustments.
- **Key decisions:** reverse entries (never mutate history); deadline timers; partial refund tracking against original capture.
- **Pitfalls:** refund > captured amount, duplicate refund requests (idempotency), missed deadlines.

**117. Design a lending / credit-decision platform** — **H** · *application workflow, bureau integrations, scoring, audit/explainability*
- **Components:** application service (state machine), bureau/KYC adapters, decision engine (rules + model), underwriting queue, disbursal/ledger.
- **Key decisions:** async calls to external bureaus with timeouts and fallbacks; versioned models/policies with audit trails; explainable adverse-action reasons.
- **Pitfalls:** PII handling, model/policy version traceability, partial failures between disbursal and ledger.

**118. Design a cross-border remittance system** — **H** · *FX quotes, compliance (AML/KYC), correspondent rails, settlement, reconciliation*
- **Components:** quote service (locked FX rates with TTL), compliance screening, payment orchestration over rails, nostro/vostro ledgers, reconciliation.
- **Key decisions:** lock quote; saga with compensations; sanctions screening before funds movement.
- **Pitfalls:** rail timeouts with unknown outcome (query-then-retry), rate staleness, cut-off times/holidays.

**119. Design a bank's core transaction/account system** — **H** · *ACID transfers, ledger, holds, statements, regulatory audit*
- **Components:** accounts + ledger on a strongly consistent RDBMS, transaction service with idempotency, holds/authorizations, statement batch jobs, event stream to downstream.
- **Key decisions:** single-DB ACID transfers within a shard; for cross-shard use saga with pending/hold entries; outbox for events.
- **Pitfalls:** hot accounts, cross-shard transfers w/o atomicity, end-of-day batch windows.

**120. Design a seat-selection map with concurrent holds (stadium / flights)** — **M** · *optimistic locking, TTL holds, realtime seat status*
- **Components:** seat state store (available/held/booked), hold service with TTL, WebSocket updates of seat map.
- **Key decisions:** compare-and-set on seat version; auto-release on expiry; best-available algorithm separate.
- **Pitfalls:** zombie holds, thundering updates to many viewers (batch/diff), group bookings atomicity.

---

## G. Infra & platform

**Questions with a full case study**

| # | Question | Diff | Key concepts tested | Case study |
|---|---|---|---|---|
| 121 | Design a rate limiter | M | token bucket, sliding window, distributed counters, Redis Lua, fail-open | 🟦 [03-rate-limiter](../HLD/13-case-studies/03-rate-limiter.md) |
| 122 | Design a load balancer | M | L4/L7, algorithms, health checks, HA, connection draining | 🟦 [31-load-balancer](../HLD/13-case-studies/31-load-balancer.md) |
| 123 | Design a distributed message queue (Kafka-like) | H | log, partitions, ISR replication, consumer groups, retention, exactly-once | 🟦 [23-distributed-message-queue-kafka](../HLD/13-case-studies/23-distributed-message-queue-kafka.md) |
| 124 | Design a distributed job scheduler | M–H | delay queues, leader election, at-least-once execution, sharded scheduling | 🟦 [24-distributed-job-scheduler](../HLD/13-case-studies/24-distributed-job-scheduler.md) |
| 125 | Design a distributed lock service | H | leases, fencing tokens, consensus, Redlock debate | 🟦 [25-distributed-lock-service](../HLD/13-case-studies/25-distributed-lock-service.md) |
| 126 | Design a metrics / logging / monitoring system | H | ingestion, TSDB, aggregation, alerting, cardinality | 🟦 [26-metrics-logging-monitoring-system](../HLD/13-case-studies/26-metrics-logging-monitoring-system.md) |
| 127 | Design a code deployment / CI-CD system | M–H | build pipeline, artifact storage, rollout strategies, rollback, scheduling | 🟦 [37-code-deployment-cicd](../HLD/13-case-studies/37-code-deployment-cicd.md) |

**Sketch-only questions**

**128. Design an API gateway** — **M** · *routing, authN/Z, rate limiting, transformation, observability*
- **Components:** edge listeners, route table (hot-reloaded), auth plugin chain, rate limiter, request/response transformers, upstream pools with circuit breakers.
- **Key decisions:** stateless data plane + separate control plane for config; plugin pipeline; central JWT validation with cached JWKS.
- **Pitfalls:** gateway as SPOF/latency tax, config push races, "smart gateway" accumulating business logic. See [API gateway](../HLD/04-load-balancing-and-app-layer/05-api-gateway.md).

**129. Design service discovery (Consul/Eureka-like)** — **M** · *registration, health checks, client vs server-side discovery, consistency vs availability*
- **Components:** registry cluster (AP or CP), agent/sidecar health checking, client caches with watch/push, DNS interface.
- **Key decisions:** AP (Eureka) tolerates partitions with stale data; CP (etcd/Consul) for strong membership; TTL heartbeats + graceful deregistration.
- **Pitfalls:** self-preservation mode vs stale entries, thundering re-registration after outage, cache TTLs. See [service discovery](../HLD/04-load-balancing-and-app-layer/04-microservices-and-service-discovery.md).

**130. Design a distributed logging system (ELK/Loki style)** — **M–H** · *agents, buffering, indexing cost, retention tiers, sampling*
- **Components:** node agents, Kafka buffer, parsers/enrichers, storage (inverted-index vs label-index+object-store), query layer, retention policies.
- **Key decisions:** structured logs; separate hot (index) and cold (object storage) tiers; sampling/dropping debug logs; PII scrubbing.
- **Pitfalls:** indexing cost explosion, log storms during incidents (back-pressure), multi-line parsing, cross-tenant leaks.

**131. Design a distributed tracing system (Jaeger/Zipkin/Dapper)** — **M** · *context propagation, sampling, collection, storage, query by trace id*
- **Components:** instrumentation libs (trace/span ids in headers), local agent, collector, storage (wide-column/object store), UI/query.
- **Key decisions:** head-based vs tail-based sampling; baggage kept small; async batching exporters.
- **Pitfalls:** broken propagation across async hops, storage cost, sampling bias hiding rare errors. See [instrumentation](../HLD/09-monitoring/03-instrumentation-visualization-alerts.md).

**132. Design a feature-flag service (LaunchDarkly-style)** — **M** · *low-latency evaluation, streaming updates, targeting rules, audit, safety*
- **Components:** control plane (UI, rules, audit), flag store, streaming/polling distribution to SDKs, local SDK evaluation with cached rules.
- **Key decisions:** evaluate locally in the SDK (no network hop on hot path); versioned rule payloads over SSE/long-poll; default values if offline.
- **Pitfalls:** flag debt, inconsistent evaluation across services, config push poisoning (staged rollout of config itself).

**133. Design a container orchestrator (mini Kubernetes)** — **H** · *API server + etcd, controllers/reconcile loops, scheduler bin-packing, kubelet*
- **Components:** API server, consistent store (etcd), scheduler (filter + score), controllers (desired vs actual), node agents, networking/service proxy.
- **Key decisions:** declarative desired state with level-triggered reconcile loops; optimistic concurrency via resourceVersion; pluggable scheduling.
- **Pitfalls:** etcd as bottleneck (watch fan-out), thundering restarts, noisy neighbors/resource limits.

**134. Design a serverless/FaaS platform** — **H** · *cold start, isolation (microVMs), placement, scaling to zero, billing*
- **Components:** front door/router, function metadata store, placement service, worker hosts with microVM/containers, warm pools, metering.
- **Key decisions:** warm pool + snapshotting to cut cold starts; concurrency per instance; per-function quotas.
- **Pitfalls:** cold starts for latency-sensitive paths, noisy neighbor, noisy retry amplification with async triggers.

**135. Design a secrets management / KMS service** — **H** · *envelope encryption, HSM, rotation, access policy, audit*
- **Components:** root key in HSM, data-key hierarchy (envelope encryption), policy engine, audit log, replication across regions.
- **Key decisions:** never expose master keys; short-lived leases for dynamic secrets; mandatory audit.
- **Pitfalls:** key rotation without re-encrypting everything (envelope design), availability as a hard dependency of all services (cache/fallback), cyclic bootstrapping.

**136. Design an authentication / SSO / OAuth2 provider** — **H** · *OAuth2/OIDC flows, token issuance/rotation, session management, MFA, key rotation*
- **Components:** authorization endpoint, token service (JWT access + opaque refresh), user store, consent, MFA, JWKS endpoint, revocation.
- **Key decisions:** short-lived JWTs + rotating refresh tokens; PKCE for public clients; central session for SSO. See [security patterns](../HLD/11-reliability-resiliency-security/03-security-patterns.md).
- **Pitfalls:** token theft/replay, revocation vs stateless JWTs, redirect-URI validation, password-hashing cost (Argon2/bcrypt).

**137. Design a multi-tenant SaaS platform** — **H** · *isolation models, noisy neighbors, tenant-aware routing, billing/metering*
- **Components:** tenant registry/control plane, tenant-aware gateway, pooled/siloed data layers, quotas & metering.
- **Key decisions:** pool for small tenants, silo for large/regulated; tenant id in every key and log line; per-tenant rate limits.
- **Pitfalls:** cross-tenant data leaks, one tenant's spike hurting all, migrating tenants between tiers.

**138. Design an alerting system** — **M** · *rule evaluation, dedupe/grouping, routing, silencing, escalation*
- **Components:** rule evaluator (queries TSDB periodically), alert state machine (pending/firing/resolved), grouper/deduper, notifier with routing tree, on-call schedules.
- **Key decisions:** burn-rate alerts on SLOs; `for:` durations to avoid flapping; routing by labels.
- **Pitfalls:** alert storms (group/inhibit), evaluator HA (dup vs missed alerts), alerting on the monitoring system itself.

**139. Design a config distribution system (push config to 100K hosts)** — **M–H** · *versioning, staged rollout, pull vs push, rollback, auditing*
- **Components:** config store (versioned), distribution tree/CDN, host agents with local cache, rollout controller with canaries.
- **Key decisions:** pull-based with long-poll/watch; staged % rollout with health gating; last-known-good fallback.
- **Pitfalls:** bad config global outage (a canonical failure), thundering herd on fetch, drift between hosts.

**140. Design a cron-as-a-service / workflow orchestration engine (Airflow/Temporal)** — **H** · *DAGs, durable timers, retries, state persistence, exactly-once-ish*
- **Components:** workflow definitions, scheduler, durable state store/event history, worker pools, UI.
- **Key decisions:** event-sourced workflow history enabling replay (Temporal-style) vs DB-state DAG runs (Airflow-style); idempotent activities; sharded timers.
- **Pitfalls:** non-deterministic workflow code, long-running workflows & versioning, scheduler as a bottleneck/SPOF.

**141. Design an A/B experimentation platform** — **M–H** · *assignment hashing, exposure logging, metrics pipeline, stats engine, guardrails*
- **Components:** assignment service/SDK (deterministic hash(user, experiment)), exposure log stream, metrics computation (batch/stream), stats engine, UI.
- **Key decisions:** salted hashing for stable, independent assignment; log exposures at decision time; sequential testing/guardrail metrics.
- **Pitfalls:** sample-ratio mismatch, peeking/multiple comparisons, interaction between concurrent experiments, novelty effects.

**142. Design a package registry (npm / PyPI / Docker registry)** — **M** · *content-addressed storage, metadata, mirroring, supply-chain security*
- **Components:** metadata DB, blob store (content-addressed), CDN, auth/ACL, search, scanning pipeline.
- **Key decisions:** immutable versions; CDN-heavy reads; signed artifacts.
- **Pitfalls:** typosquatting/malicious packages, left-pad-style unpublish, hot packages at release time.

**143. Design a Git hosting service (GitHub-like)** — **H** · *repo storage, packfiles, replication, pull requests, CI hooks, large repos*
- **Components:** Git storage nodes (repos as sharded filesystems with replicas), routing layer, metadata DB (PRs, issues), webhooks, search.
- **Key decisions:** route by repo id to a primary + replicas (e.g., 3-way writes); fork networks share objects; async background maintenance (gc/repack).
- **Pitfalls:** monorepo hotspots, push storms, fork-network storage coupling, large file handling.

**144. Design a DNS service (authoritative + resolver)** — **H** · *hierarchical caching, anycast, TTLs, zone replication, DDoS*
- **Components:** authoritative servers (anycast) with zone replication (AXFR/IXFR or push), recursive resolvers with caches, GeoDNS/health-aware answers.
- **Key decisions:** anycast for latency & DDoS absorption; low TTL for failover vs cache load; DNSSEC trade-offs. See [DNS](../HLD/03-networking-dns-cdn/01-domain-name-system.md).
- **Pitfalls:** negative caching surprises, TTL not honoured by clients, amplification attacks.

**145. Design usage metering & billing for a cloud/API platform** — **M–H** · *high-volume events, dedupe, aggregation windows, late data, invoicing accuracy*
- **Components:** metering SDK/agents → stream → dedupe (event ids) → hourly aggregation → rating/pricing → invoice.
- **Key decisions:** idempotent event ids; immutable raw events for audit; reconcile streaming totals with batch.
- **Pitfalls:** late/out-of-order events, double counting, clock skew, customer disputes without raw-data traceability.

**146. Design an autoscaler** — **M** · *metrics → decisions, cooldowns, predictive scaling, stability*
- **Components:** metrics pipeline, controller (target tracking/step), cooldown/hysteresis, cluster/node provisioner.
- **Key decisions:** scale on leading indicators (queue depth/RPS per instance) not only CPU; asymmetric scale-up fast/down slow; predictive for known cycles.
- **Pitfalls:** flapping, slow provisioning (warm pools), scaling DB-bound services without fixing the DB.

**147. Design a task queue (Celery/Sidekiq-style)** — **M** · *broker, workers, retries, priorities, scheduled tasks, results*
- **Components:** broker (Redis/RabbitMQ/SQS), worker pools with prefetch limits, retry policy with backoff, result backend, scheduler.
- **Key decisions:** at-least-once + idempotent tasks; visibility timeout; priority queues vs separate pools. See [task queues](../HLD/07-asynchronism/02-task-queues-and-background-jobs.md).
- **Pitfalls:** long tasks exceeding visibility timeouts (dups), poison tasks, queue starvation by large batch.

**148. Design a service mesh (data plane + control plane)** — **H** · *sidecar proxies, mTLS, traffic shifting, observability, config push*
- **Components:** sidecar proxy per pod (Envoy-like), control plane (xDS config, cert authority), policy and telemetry.
- **Key decisions:** mTLS with short-lived certs; incremental xDS pushes; retries/timeouts centralised with budgets.
- **Pitfalls:** retry amplification, latency/CPU overhead of sidecars, control-plane outages (data plane must keep working).

**149. Design a global rate limiting / quota service for a public API platform** — **H** · *tiers, bursts, distributed counters, accuracy vs cost, headers*
- **Components:** gateway enforcement points with local token buckets, shared counter store (sharded Redis), quota/plan service, usage reporting.
- **Key decisions:** local-with-periodic-sync for scale (approximate) vs central per-request check (exact but costly); `429` + `Retry-After` + remaining-quota headers.
- **Pitfalls:** hot API keys, clock sync across regions, fail-open vs fail-closed policy.

**150. Design a blue/green & canary release controller** — **M** · *traffic shifting, health analysis, automatic rollback, DB migrations*
- **Components:** deployment orchestrator, traffic router (LB/mesh weights), metric analysis (SLO comparisons), rollback automation.
- **Key decisions:** compare canary vs baseline on error rate/latency with statistical guard; expand/contract DB migrations compatible with both versions.
- **Pitfalls:** insufficient traffic for statistical power, schema incompatibility, stateful session drains.


---

## H. Data & analytics

**Questions with a full case study**

| # | Question | Diff | Key concepts tested | Case study |
|---|---|---|---|---|
| 151 | Design ad click aggregation | H | stream processing, windows, exactly-once, late events, reconciliation (lambda/kappa) | 🟦 [36-ad-click-aggregation](../HLD/13-case-studies/36-ad-click-aggregation.md) |
| 152 | Design Top-K / trending topics | M–H | Count-Min Sketch, heaps, sliding windows, MapReduce/stream, approximate vs exact | 🟦 [30-top-k-trending](../HLD/13-case-studies/30-top-k-trending.md) |
| 153 | Design a leaderboard | M | Redis sorted sets, sharded ranks, ties, time-windowed boards | 🟦 [28-leaderboard](../HLD/13-case-studies/28-leaderboard.md) |

**Sketch-only questions**

**154. Design web analytics (Google Analytics-like)** — **H** · *tracking pixel/SDK, high-volume ingest, sessionization, OLAP, privacy*
- **Components:** JS tag/SDK → collection edge (cheap `204` endpoint) → Kafka → stream processing (sessionization/enrichment) → columnar OLAP store (ClickHouse/Druid-like) → query API & dashboards.
- **Key decisions:** pre-aggregate common dimensions, raw events in cold store; bot filtering; sampling for huge properties.
- **Pitfalls:** ad blockers/ITP, late events, high-cardinality dimensions, GDPR consent & IP anonymisation.

**155. Design unique visitor counting (HyperLogLog)** — **M** · *cardinality estimation, mergeable sketches, windows*
- **Components:** per (site, hour) HLL sketches in Redis/store, merge on query for day/week ranges.
- **Key decisions:** HLL ≈ 1.04/√m relative error (Redis uses 12 KB, ~0.81%); mergeable → roll-ups cheap; exact counts only when billing requires.
- **Pitfalls:** can't *delete* from an HLL, small-set bias handling, mixing precisions. See [probabilistic data structures](../HLD/12-distributed-systems-advanced/04-probabilistic-data-structures.md).

**156. Design a real-time analytics dashboard** — **M–H** · *stream ingestion, pre-aggregation, push to UI, freshness vs cost*
- **Components:** event stream → windowed aggregations (Flink/Kafka Streams) → serving store (Druid/Pinot/Redis) → WebSocket/SSE to UI.
- **Key decisions:** tumbling/hopping windows; watermarks for lateness; serve from pre-aggregates, not raw scans.
- **Pitfalls:** late-data corrections, hot dimensions, dashboard fan-out query storms (cache + coalesce).

**157. Design a log aggregation & analytics pipeline** — **M** · *shipping, buffering, schema, partitioning, columnar storage for queries*
- **Components:** agents → queue → ETL/stream enrichment → object storage (Parquet, partitioned by date) + query engine (Presto/Athena-like) and optional hot index.
- **Key decisions:** Parquet + partition pruning; schema registry; compaction of small files.
- **Pitfalls:** small-files problem, schema drift, PII in logs, cost of full scans.

**158. Design an ETL / data-lake & warehouse platform** — **H** · *ingestion (batch/CDC), lakehouse tables, orchestration, quality, governance*
- **Components:** CDC/batch ingest, raw → curated → serving zones, table format (Iceberg/Delta/Hudi), orchestration, catalog, warehouse/BI.
- **Key decisions:** ELT with transformations in-warehouse; idempotent partition overwrites; data contracts.
- **Pitfalls:** backfill correctness, schema evolution, data quality drift, runaway compute cost.

**159. Design a CDC (change data capture) pipeline** — **M–H** · *log-based capture, ordering, schema changes, snapshot + stream, exactly-once-ish sinks*
- **Components:** connector reading DB WAL/binlog (Debezium-style), Kafka topics per table keyed by PK, sinks (search, cache, warehouse), schema registry.
- **Key decisions:** initial snapshot + streaming handoff; partition by PK to preserve per-row order; idempotent upserts in sinks. See [CDC & outbox](../HLD/12-distributed-systems-advanced/06-gossip-quorum-crdt-and-cdc.md).
- **Pitfalls:** schema changes breaking consumers, large transactions, replication slot bloat.

**160. Design a clickstream / event tracking platform (Segment-like)** — **M–H** · *SDKs, schema validation, fan-out to destinations, replay*
- **Components:** SDKs, collector, validation/enrichment, durable log, destination connectors with per-destination retry queues.
- **Key decisions:** at-least-once with event ids; per-destination isolation; replayable log.
- **Pitfalls:** slow destination backpressure, schema evolution, exactly-once expectations.

**161. Design an audit-log system** — **M** · *immutability, tamper evidence, retention, search*
- **Components:** append-only ingestion, hash-chained or WORM storage, indexed search, retention/legal-hold policies.
- **Key decisions:** write synchronously for critical events (or outbox) vs async for the rest; Merkle/hash-chain for tamper evidence.
- **Pitfalls:** lost events on crash, PII retention conflicts (right to erasure), query cost on large tenants.

**162. Design a data catalog & lineage system** — **M** · *metadata crawling, graph of datasets/jobs, search, ownership*
- **Components:** metadata ingestors (warehouse, orchestration, BI), graph store for lineage, search index, UI/API.
- **Key decisions:** lineage from query logs/parsers + orchestrator events; column-level where feasible.
- **Pitfalls:** stale metadata, incomplete lineage, permissions propagation.

**163. Design exactly-once stream processing** — **H** · *checkpoints, transactional sinks, idempotence, two-phase commit with sinks*
- **Components:** replayable log (Kafka), stateful operators with periodic distributed snapshots (Chandy–Lamport-style), transactional/idempotent sinks.
- **Key decisions:** "effectively once" = at-least-once + idempotent/transactional output; checkpoint interval vs latency.
- **Pitfalls:** side effects outside the transaction, long checkpoints under skew, state size growth. See [idempotent operations](../HLD/07-asynchronism/04-idempotent-operations.md).

**164. Design a scheduled report generation system** — **M** · *schedulers, large queries, async delivery, caching, access control*
- **Components:** schedule store, job queue, query executor (read replica/warehouse), renderer (PDF/CSV), object storage + signed links, email.
- **Key decisions:** async with status polling; row/size limits; cache identical reports.
- **Pitfalls:** timeouts on huge queries, expensive reruns, data-access leaks via shareable links.

**165. Design metrics roll-up / downsampling** — **M** · *retention tiers, aggregation correctness (percentiles!), compaction*
- **Components:** raw 10 s data → 1 min → 1 h tiers via stream or batch jobs; per-tier retention; query planner picking tier.
- **Key decisions:** store sum/count/min/max (not averages); percentiles via histograms/sketches (t-digest/HDR), never average percentiles.
- **Pitfalls:** averaging averages, late data into closed windows, tier boundary gaps.

**166. Design a distributed SQL query engine (Presto/Trino-like)** — **H** · *coordinator/worker, MPP, connectors, spill, skew*
- **Components:** coordinator (parse/plan/optimise), workers executing stages with exchange shuffles, connectors to object stores/DBs, metadata catalog.
- **Key decisions:** separate compute from storage; cost-based optimiser with stats; partition-aware pruning.
- **Pitfalls:** data skew, memory pressure/spill, small-file overhead, noisy concurrent queries (resource groups).

**167. Design a data deduplication pipeline for streaming events** — **M** · *dedupe keys, windows, state size, Bloom filters*
- **Components:** keyed state (event_id) with TTL window in stream processor or Redis, Bloom filter prefilter, late-duplicate policy.
- **Key decisions:** dedup window sized to the retry horizon; exact state vs probabilistic (accept FPs only if safe).
- **Pitfalls:** state growth, duplicates arriving after window, partial-failure retries creating new ids.

**168. Design a data-quality / anomaly-detection monitoring system** — **M** · *metrics on datasets, thresholds vs statistical, alerting, ownership*
- **Components:** checks (freshness, volume, null rate, distribution), scheduler, anomaly detector (seasonal baselines), alert routing to dataset owners.
- **Key decisions:** learn seasonality (day-of-week) baselines; severity-based routing; block downstream publishes on critical failures.
- **Pitfalls:** alert fatigue, false alarms around holidays, checks running on stale snapshots.

---

## I. Search

**Questions with a full case study**

| # | Question | Diff | Key concepts tested | Case study |
|---|---|---|---|---|
| 169 | Design a web search engine | H | crawl → index → rank, inverted index, sharding, PageRank, query serving | 🟦 [27-search-engine](../HLD/13-case-studies/27-search-engine.md) |
| 170 | Design autocomplete / typeahead | M | trie/prefix index, top-K per prefix, caching, personalisation, updates | 🟦 [08-autocomplete-typeahead](../HLD/13-case-studies/08-autocomplete-typeahead.md) |
| 171 | Design a web crawler | M | frontier, politeness, dedup (URL + content), robots.txt, distribution | 🟦 [07-web-crawler](../HLD/13-case-studies/07-web-crawler.md) |

**Sketch-only questions**

**172. Design an Elasticsearch-like distributed search engine** — **H** · *Lucene segments, shards/replicas, near-real-time, routing, scoring*
- **Components:** coordinator nodes, data nodes with shards (Lucene indexes), translog, master for cluster state, segment merges.
- **Key decisions:** shard count fixed at index creation (plan for growth/rollover indices); refresh interval trades freshness vs throughput; BM25 scoring.
- **Pitfalls:** too many small shards, deep pagination (use search_after), mapping explosions, split-brain without quorum.

**173. Design e-commerce product search (facets, filters, ranking)** — **H** · *index design, faceted counts, relevance + business signals, freshness*
- **Components:** product pipeline (CDC) → index with attributes, query understanding (synonyms, spell), ranker (text + popularity + personalisation), facet aggregation.
- **Key decisions:** two-phase retrieval then rerank; inventory/price via fast-updated fields or filtered at fetch; A/B testable ranking.
- **Pitfalls:** zero-result queries, index lag for price/stock, facet cost on high-cardinality fields.

**174. Design personalised typeahead** — **M–H** · *blending global + personal + trending, latency budget, privacy*
- **Components:** global prefix index, per-user recent/history store, trending stream updater, blender/ranker, cache.
- **Key decisions:** client debounce; cache by prefix; <100 ms server budget; blend scores with weights.
- **Pitfalls:** offensive/sensitive suggestions (filters), cache key explosion per user, staleness of trends.

**175. Design a spell-correction / "did you mean" service** — **M** · *edit distance, n-gram index, query logs, language models*
- **Components:** candidate generation (symmetric-delete/BK-tree/n-gram), scoring with query-log frequency and context, decision threshold.
- **Key decisions:** use query logs as the dictionary of "real" strings; limit edit distance ≤ 2; confidence thresholds for auto-correct.
- **Pitfalls:** rare-but-correct terms, multilingual input, latency of candidate expansion.

**176. Design enterprise document search with ACLs** — **H** · *permission-aware retrieval, connectors, indexing, security trimming*
- **Components:** connectors (Drive/SharePoint/Slack), permission sync, index with ACL fields, query-time security trimming, ranking.
- **Key decisions:** store ACL principals per doc; filter at query time (or pre-filtered shards); fast incremental permission updates.
- **Pitfalls:** permission staleness leaking data, group-expansion cost, huge ACL lists.

**177. Design log search (Splunk-like)** — **M–H** · *time-partitioned indices, ingestion, query language, retention*
- **Components:** forwarders, indexers (time-bucketed), search heads, hot/warm/cold tiers.
- **Key decisions:** partition by time → prune; bloom filters per segment for term existence; scatter-gather queries.
- **Pitfalls:** unbounded queries, high ingestion bursts, cold storage latency.

**178. Design geo-search (search within radius/polygon plus text)** — **M–H** · *geospatial index with inverted index, filter-then-rank*
- **Components:** index with geo-field (geohash/S2/BKD tree), text index, composed query planner.
- **Key decisions:** geo filter first (cheap pruning) then rank; precision tuning; shard by region.
- **Pitfalls:** dateline/pole edge cases, dense areas, ranking by distance vs relevance trade-off.

**179. Design people search (LinkedIn/Facebook)** — **M–H** · *typo-tolerant name search, graph-distance ranking, privacy*
- **Components:** index of people (names, companies, skills), personal graph signals (connection degree) at rank time, privacy filter.
- **Key decisions:** n-gram analysers for names; federated search per network degree; personalised boosting.
- **Pitfalls:** privacy settings enforcement, name variants/transliteration, celebrity name collisions.

**180. Design code search (GitHub/Sourcegraph-like)** — **H** · *trigram index, regex support, repo sharding, ranking*
- **Components:** trigram/ngram inverted index per repo shard, indexer on push, query planner (regex → trigrams), result ranking.
- **Key decisions:** trigram index enables regex pre-filtering; index default branch only; incremental indexing.
- **Pitfalls:** monorepo scale, generated/vendor code noise, index lag after pushes.

**181. Design near-duplicate detection (documents/web pages)** — **M–H** · *SimHash/MinHash+LSH, banding, clustering*
- **Components:** shingling/featurisation, SimHash (64-bit) or MinHash signatures, LSH banding for candidate pairs, verifier.
- **Key decisions:** SimHash with Hamming distance ≤3 via table permutations; offline batch + online check.
- **Pitfalls:** threshold tuning, boilerplate (nav/footers) dominating signatures, scale of candidate pairs.

---

## J. Real-time systems

**Questions with a full case study**

| # | Question | Diff | Key concepts tested | Case study |
|---|---|---|---|---|
| 182 | Design Google Docs / collaborative editing | H | OT vs CRDT, op log, presence, conflict resolution, snapshots | 🟦 [18-google-docs-collaborative-editing](../HLD/13-case-studies/18-google-docs-collaborative-editing.md) |

**Sketch-only questions**

**183. Design a multiplayer game backend (real-time, authoritative server)** — **H** · *tick loop, state sync, lag compensation, matchmaking, anti-cheat*
- **Components:** matchmaker, game servers (authoritative simulation at fixed tick), gateway (UDP/WebSocket), state persistence, leaderboards.
- **Key decisions:** authoritative server with client prediction & reconciliation; interest management (send only nearby state); region-based matchmaking.
- **Pitfalls:** cheating (never trust client), server tick overload, reconnect/state recovery, hot game rooms.

**184. Design a collaborative whiteboard (Miro/Figma-like)** — **H** · *CRDT/OT, vector ops, cursors, large boards, offline*
- **Components:** WebSocket sessions per board (sticky), op log + periodic snapshots, CRDT state, presence channel, asset storage.
- **Key decisions:** CRDT (e.g., LWW registers per property, sequence CRDT for z-order) for offline/merge simplicity; spatial partitioning for huge boards.
- **Pitfalls:** history growth (compaction), cursor update flood (throttle/coalesce), undo semantics in multi-user.

**185. Design a real-time stock ticker / market-data distribution** — **H** · *multicast/fan-out, conflation, snapshots + deltas, entitlements*
- **Components:** feed handlers, normaliser, sequenced distribution (pub/sub), conflation per subscriber, snapshot service for late joiners.
- **Key decisions:** snapshot + incremental updates with sequence numbers; conflate for slow consumers; entitlement checks per symbol.
- **Pitfalls:** gaps (resync on missed seq), slow-consumer back-pressure, fan-out cost at open.

**186. Design live scores / Cricinfo-style updates** — **M** · *ingest from scorers, fan-out to millions, caching, push vs poll*
- **Components:** scorer input API, canonical match-state store (event-sourced ball-by-ball), pub/sub, CDN-cached JSON snapshots, WebSocket/SSE for live. LLD angle: [Cricinfo](../LLD/06-lld-problems/33-cricinfo.md).
- **Key decisions:** immutable event stream → derive scorecard views; CDN with 1–2 s TTL for polling clients, SSE for opted-in; commentary as an append-only list.
- **Pitfalls:** spike on key events, corrections to past balls (event amendments), consistency between scorecard and commentary.

**187. Design a WebSocket gateway / real-time delivery tier** — **H** · *millions of connections, sticky routing, presence, back-pressure, reconnect*
- **Components:** connection servers (stateful, evented), connection registry (user → server), pub/sub backbone, auth at handshake, heartbeats.
- **Key decisions:** thin gateway layer (no business logic); per-connection bounded send buffers; exponential backoff + jitter on reconnect; drain on deploy.
- **Pitfalls:** reconnect storms after deploy/outage, memory per connection (~tens of KB), slow consumers hogging buffers.

**188. Design a presence service (online/offline/typing)** — **M** · *heartbeats, TTL, fan-out limits, eventual consistency*
- **Components:** heartbeat/TTL store (Redis key per user with expiry), presence pub/sub for subscribed friends/channels, aggregator for large groups.
- **Key decisions:** presence is best-effort; throttle changes; don't push presence for large groups (pull on demand).
- **Pitfalls:** flapping on flaky mobile networks (debounce offline), fan-out explosion, multi-device merge rules.

**189. Design real-time bidding (RTB) for ads** — **H** · *sub-100 ms auctions, budget pacing, targeting lookup, fraud*
- **Components:** bid request gateway, user/segment lookup (in-memory), bidder (model scoring), auction (second-price/first-price), budget pacing service, logging stream.
- **Key decisions:** hard deadline (~100 ms end-to-end) with timeouts; in-memory profile stores replicated; budget counters with approximate pacing.
- **Pitfalls:** budget overspend due to async counters, tail latency, invalid traffic, massive QPS (millions/sec).

**190. Design an IoT telemetry ingestion platform** — **H** · *MQTT, device registry/auth, time-series storage, rules, OTA*
- **Components:** MQTT brokers (clustered), device identity (X.509), stream processing/rules, TSDB, command/control channel, OTA updates.
- **Key decisions:** device shadows for offline commands; QoS levels; per-device quotas; batching on device.
- **Pitfalls:** reconnect storms, clock drift on devices, firmware update rollout failures, per-device auth at scale.

**191. Design live polling / Q&A for large events (Slido-like)** — **M** · *burst writes, aggregation, real-time broadcast, moderation*
- **Components:** write API → stream → windowed aggregator → cache → broadcast channel; moderation queue.
- **Key decisions:** aggregate server-side, push deltas at 1–2 Hz; dedupe by participant token.
- **Pitfalls:** thundering joins, bot votes, broadcast fan-out cost.

**192. Design a real-time notification feed (in-app bell with unread counts)** — **M** · *per-user inbox, counters, read state, push vs pull*
- **Components:** notification events → per-user inbox store (partitioned by user, time-ordered), unread counter, WebSocket push, mark-read API.
- **Key decisions:** counter as cached value with reconciliation; group/collapse similar notifications ("5 people liked…").
- **Pitfalls:** fan-out write amplification for popular entities, counter drift, retention.

**193. Design a video-call signalling & room service** — **H** · *room state, SFU assignment, join/leave, reconnection, scaling*
- **Components:** signalling servers (WebSocket), room registry with owner/SFU assignment, SFU pool, TURN, recording hooks. See [Zoom](../HLD/13-case-studies/35-video-conferencing-zoom.md).
- **Key decisions:** sticky room → SFU; cascade SFUs for big rooms; ICE restarts for network changes.
- **Pitfalls:** room hotspots, split rooms on failover, bandwidth cost.

---

## K. ML & AI systems

> These questions are increasingly common for ML-adjacent and senior roles — **likely** in "ML system design" rounds (see the [company-wise list](04-company-wise-question-list.md)). The same framework applies, with three additions: **data & feedback loops**, **latency/cost of inference**, and **evaluation/safety**.

**All sketch questions** (no case study yet; these are fully expanded in your own practice)

**194. Design a RAG chatbot (retrieval-augmented generation over company documents)** — **H** · *chunking, embeddings, vector search, reranking, prompt assembly, evaluation, ACLs, freshness*
- **Components:** ingestion (connectors → parse → chunk with overlap → embed → vector DB + metadata/BM25 index); query path: rewrite → hybrid retrieve (vector + keyword) → rerank (cross-encoder) → build prompt with citations → LLM → guardrails → response + feedback logging.
- **Key decisions:** chunk by semantic/structural boundaries (~200–800 tokens); hybrid retrieval beats vector-only for exact terms; **ACL filter at retrieval time**, not after generation; stream tokens for perceived latency; cache frequent Q→A (semantic cache).
- **Pitfalls:** hallucinated answers without citations, stale index after doc updates (incremental re-embed), prompt injection from retrieved docs, embedding model change forcing full re-index (versioned indexes), evaluation without a golden set (use retrieval recall@k + answer faithfulness).
- **Metrics:** retrieval recall@k/MRR, answer groundedness, p95 latency, cost/query, thumbs-up rate.

**195. Design a feature store** — **H** · *offline/online parity, point-in-time correctness, backfills, freshness, serving latency*
- **Components:** feature definitions (registry/DSL), batch pipeline (warehouse) → offline store (Parquet/warehouse), streaming pipeline → online store (Redis/DynamoDB-like KV), serving API, monitoring (drift, freshness).
- **Key decisions:** **same transformation code** for train and serve to prevent skew; point-in-time joins for training sets (no future leakage); TTL and entity keys in online store; materialisation jobs from offline → online.
- **Pitfalls:** training/serving skew, label leakage from naïve joins, hot entity keys, backfill cost, feature versioning/ownership. Cf. [Feast](https://feast.dev/) as an open-source reference.

**196. Design an LLM gateway (multi-provider proxy)** — **H** · *routing, rate limits/quotas, caching, fallbacks, observability, cost control, safety*
- **Components:** unified API (OpenAI-compatible), auth & per-team quotas, router (cost/latency/quality, model fallbacks), semantic + exact cache, prompt/response logging with PII redaction, guardrails, streaming support, usage metering.
- **Key decisions:** token-based rate limits (TPM/RPM) not just request counts; retries with provider failover and idempotency; streaming pass-through with backpressure; per-tenant budgets.
- **Pitfalls:** logging sensitive prompts (redact/encrypt, retention), provider rate-limit cascades (circuit breakers), cache poisoning/leaking across tenants (tenant-scoped keys), tail latency from long generations (timeouts, max_tokens).

**197. Design a recommendation system (e-commerce / video / feed)** — **H** · *candidate generation → ranking → re-ranking, features, cold start, feedback loops, A/B testing*
- **Components:** event logging; offline training (two-tower retrieval, ranking model); embeddings in ANN index; online serving: retrieval (multiple sources) → feature fetch → ranker → business rules/diversity → response; experimentation layer.
- **Key decisions:** multi-stage funnel to meet ~100–200 ms; precompute embeddings & popular lists; exploration (bandits) for cold start; log impressions *and* positions for unbiased training.
- **Pitfalls:** position bias, popularity/filter-bubble feedback loops, stale embeddings, offline metric (AUC) ≠ online metric (CTR/retention) → rely on A/B, training-serving skew.
- **Metrics:** recall@K (retrieval), NDCG/AUC (ranking), CTR/watch-time/revenue (online), diversity/coverage.

**198. Design a vector search / vector database** — **H** · *ANN algorithms (HNSW/IVF/PQ), sharding, filtering, updates, recall-latency trade-off*
- **Components:** ingestion & embedding, index shards (HNSW or IVF-PQ) with replicas, metadata/filter store, query router with scatter-gather & top-K merge, segment merge/compaction, snapshots to object storage.
- **Key decisions:** HNSW (high recall, memory-heavy) vs IVF-PQ (compressed, disk-friendly); filtered search via pre-filter, post-filter or filter-aware traversal; LSM-like immutable segments for updates; tune `ef`/`nprobe` for recall vs latency.
- **Pitfalls:** memory cost (N × dim × 4 B; 100 M × 768-dim fp32 ≈ 307 GB before graph overhead), recall drop with aggressive filters, delete/update handling, embedding model upgrades (dual indexing).

**199. Design an ML model serving platform (online inference)** — **H** · *low-latency serving, batching, autoscaling, versioning, canarying, GPU utilisation*
- **Components:** model registry, serving fleet (CPU/GPU) behind a router, dynamic batching, feature fetch, canary/shadow traffic, monitoring (latency, drift, accuracy).
- **Key decisions:** dynamic batching to raise GPU utilisation vs latency SLO; model warm-up and pre-loading; shadow → canary → full rollout; separate pools per model size/priority.
- **Pitfalls:** cold-start load times for big models, GPU bin-packing/fragmentation, silent degradation (monitor drift & business KPIs), version skew between features and model.

**200. Design an ML training / MLOps platform** — **H** · *data pipelines, distributed training, experiment tracking, scheduling, reproducibility*
- **Components:** data versioning/feature pipelines, job scheduler (GPU cluster, gang scheduling), distributed training (data/model parallel), checkpointing to object storage, experiment tracker, model registry, CI/CD for models.
- **Key decisions:** checkpoint frequently (preemption tolerance); fair-share quotas & priorities; immutable datasets/configs for reproducibility.
- **Pitfalls:** straggler/failed workers wasting GPU time, data loading bottlenecks, unreproducible runs, cost blow-ups (idle GPUs).

**201. Design a semantic cache for LLM responses** — **M** · *embedding similarity thresholds, invalidation, correctness, multi-tenancy*
- **Components:** embed incoming prompt → ANN lookup of previous prompts → similarity threshold → return cached answer (or miss → call LLM → store), TTL, tenant-scoped namespaces.
- **Key decisions:** conservative threshold + optional LLM-judge verification for risky domains; include context (system prompt, params, retrieved docs hash) in the key; TTL by volatility.
- **Pitfalls:** false hits returning wrong answers, personalised/PII data leaking across users, stale answers after knowledge changes.

**202. Design an embedding generation pipeline (batch + streaming)** — **M–H** · *throughput, batching, idempotency, versioning, cost, backfills*
- **Components:** change stream/crawl → chunker → batched embedding workers (GPU/API) → vector store + metadata; backfill jobs for model upgrades.
- **Key decisions:** content-hash to skip unchanged chunks; versioned collections (blue/green re-embedding); rate-limit-aware batching for API providers.
- **Pitfalls:** mixing embeddings from different models in one index, poison documents, backfill starving real-time updates.

**203. Design an AI agent platform (tool-calling, multi-step workflows)** — **H** · *orchestration, tool sandboxing, state/memory, retries, human-in-the-loop, observability*
- **Components:** agent runtime (plan/act loop), tool registry with schemas & permissions, sandboxed execution, short/long-term memory store, durable workflow state, tracing & evals, approval gates.
- **Key decisions:** durable execution so long-running runs survive restarts; least-privilege tool scopes & per-tool timeouts/budgets; step limits and cost caps; idempotent tool calls.
- **Pitfalls:** prompt injection via tool outputs, runaway loops/cost, non-determinism hindering debugging (record full traces), unsafe side effects without approvals.

**204. Design a search ranking / learning-to-rank system** — **H** · *features, LTR models, click models, online/offline eval, latency*
- **Components:** retrieval (inverted index) → L1 cheap ranker → L2 LTR model (GBDT/neural) → business rules; click logs → training data pipeline; evaluation harness (NDCG, interleaving).
- **Key decisions:** cascade ranking to control latency; unbiased LTR / position-bias correction; interleaving for faster online tests.
- **Pitfalls:** click bias, feature freshness, offline/online metric mismatch.

**205. Design a spam detection system (email / comments)** — **M–H** · *rules + ML, adversarial drift, feedback loops, precision/recall trade-off*
- **Components:** ingestion hook, feature extraction (content, sender reputation, URLs), layered filters (blocklists → rules → ML), quarantine & user feedback loop, retraining pipeline.
- **Key decisions:** optimise for **high precision** (false positives are costly); sender reputation as strong feature; fast rule updates for emerging attacks.
- **Pitfalls:** adversarial adaptation, label noise from user reports, latency impact on delivery, region/language drift.

**206. Design ad CTR prediction & serving** — **H** · *huge sparse features, embeddings, calibration, real-time updates, budget pacing integration*
- **Components:** candidate ads from targeting index, CTR/CVR model serving with feature lookups, auction (eCPM), calibration layer, logging/feedback with delayed conversions.
- **Key decisions:** calibrated probabilities are required for auctions; online learning or frequent retraining; handle delayed feedback.
- **Pitfalls:** feature/embedding table size (sharded parameter servers), position bias, calibration drift, strict latency (~tens of ms).

**207. Design a content-moderation ML system** — **H** · *multi-modal classifiers, thresholds, human review loop, appeals, policy versioning*
- **Components:** async + sync scanning paths, classifier ensemble (text/image/video), thresholds → auto-action / queue for humans, reviewer tools, audit & appeals.
- **Key decisions:** risk-based routing (auto-remove only above high confidence); per-policy/region thresholds; continuous labelling from reviewers.
- **Pitfalls:** bias/false positives, adversarial evasion, reviewer queue SLAs, model/policy version traceability.

**208. Design real-time personalisation (homepage ranking)** — **H** · *session features, bandits, caching vs freshness, fallbacks*
- **Components:** event stream → real-time feature updates → ranker; candidate caches; exploration layer (Thompson sampling/UCB); safe default for cold start.
- **Key decisions:** cache expensive candidate sets, compute cheap session-based reranking at request time; fallbacks when feature store is slow.
- **Pitfalls:** over-personalisation, latency from feature fan-out, degenerate feedback loops.

**209. Design an LLM evaluation & experimentation platform** — **H** · *golden sets, LLM-as-judge, regression testing, online A/B, human labelling*
- **Components:** dataset/versioning service, eval runner (offline: deterministic metrics, rubric-based LLM judges, human review), prompt/model version registry, online experiment hooks, dashboards.
- **Key decisions:** treat prompts+model+retrieval config as a versioned *release*; block releases on regression thresholds; calibrate LLM-judges against human labels.
- **Pitfalls:** judge bias/self-preference, test-set contamination, non-determinism (seeds/temperature, multiple samples), over-fitting to the eval set.

**210. Design a batch inference platform (score 1B items nightly)** — **M–H** · *throughput, sharding, GPU scheduling, idempotent retries, output sinks*
- **Components:** input partitioning from lake, job orchestrator, worker pool (spot GPUs), checkpointed progress per shard, writer to feature/online store.
- **Key decisions:** shard by key range with idempotent output writes; autoscale on queue depth; micro-batching.
- **Pitfalls:** stragglers, spot preemption without checkpointing, overwhelming downstream stores on write.

**211. Design enterprise document Q&A with fine-grained permissions** — **H** · *security trimming in retrieval, audit, tenant isolation, data residency*
- **Components:** per-source ACL sync, index with principals, retrieval-time filter, answer generation constrained to permitted chunks, audit logs, tenant-isolated indexes/keys.
- **Key decisions:** *never* retrieve then filter after generation; store ACL version with chunk; per-tenant encryption keys; regional deployment for residency.
- **Pitfalls:** ACL staleness, group nesting expansion cost, citations leaking titles of unauthorised docs.

**212. Design a speech-to-text (transcription) service** — **M–H** · *streaming vs batch, chunking, diarisation, GPU serving, cost*
- **Components:** ingest (upload/stream), VAD + chunking, ASR model serving (streaming via WebSocket/gRPC), post-processing (punctuation, diarisation), storage & search.
- **Key decisions:** streaming ASR with partial/final hypotheses vs offline high-accuracy batch; autoscale GPU workers by audio-seconds.
- **Pitfalls:** long-audio memory, speaker overlap, domain vocabulary (custom lexicons), PII in transcripts.

**213. Design a text-to-image (generative) service** — **H** · *GPU queue, async jobs, fairness, caching, safety filters, cost*
- **Components:** request API → priority queue (per-tenant fairness) → GPU workers (batching, model residency) → safety classifiers → object storage + CDN → webhook/poll.
- **Key decisions:** async job model with idempotent job ids; model/LoRA hot-swap with locality-aware scheduling; pre/post safety filters.
- **Pitfalls:** GPU cold starts and model-swapping thrash, abuse/safety, queue starvation by large batch users, cost attribution.

**214. Design prompt management & versioning** — **M** · *templates, versions, rollouts, evals, secrets, audit*
- **Components:** prompt registry (versioned, immutable), variables/schema, rollout via flags, eval hooks, audit log, SDK with caching.
- **Key decisions:** prompts as code-reviewed artefacts with eval gates; runtime fetch + cache with pinned versions; rollback path.
- **Pitfalls:** unversioned prompts edited in prod, secret leakage in prompts, divergence between environments.

**215. Design an AI customer-support assistant** — **H** · *RAG + actions, escalation, guardrails, analytics, human handoff*
- **Components:** channel adapters, intent routing, RAG over KB/tickets, tool actions (refund, order lookup) with approval policy, handoff to agents with context, feedback & QA analytics.
- **Key decisions:** strict action permissions + confirmations; confidence-based escalation; conversation state store.
- **Pitfalls:** confident wrong answers, unauthorised actions via prompt injection, PII handling, measuring deflection vs satisfaction.

**216. Design a model registry & governance system** — **M** · *versioning, lineage, approvals, stage transitions, audit*
- **Components:** artefact store, metadata DB (training data, code, metrics), stage workflow (staging → prod), approvals, deployment hooks.
- **Key decisions:** immutable versions with lineage; promotion gates (metrics, bias checks); signing artefacts.
- **Pitfalls:** orphaned/unknown prod models, missing lineage for audits, rollbacks needing dependent feature versions.

**217. Design a data labelling platform** — **M** · *task assignment, quality control, consensus, active learning*
- **Components:** task generator, queue/assignment engine, labelling UI, QA (gold tasks, inter-annotator agreement), export & versioning, active-learning selector.
- **Key decisions:** redundancy (N annotators) with consensus; gold questions for quality scoring; pay/priority by difficulty.
- **Pitfalls:** annotator bias/drift, ambiguous guidelines, PII exposure to external workers.

**218. Design a code-completion assistant (Copilot-like)** — **H** · *low-latency inference, context retrieval, caching, privacy, telemetry*
- **Components:** IDE plugin (debounce, local context), context builder (open files, repo retrieval), inference gateway (streaming, speculative decoding/caching), post-filters (licence/safety), telemetry (accept rate).
- **Key decisions:** strict latency budget (~hundreds of ms) via small/fast models for inline suggestions and larger for chat; prefix caching of shared context; opt-out/privacy controls.
- **Pitfalls:** stale context, suggesting vulnerable/licensed code, request storms on every keystroke (debounce/cancel), enterprise data residency.

**219. Design an AI safety / guardrails layer** — **M–H** · *input/output filtering, policy engine, latency, jailbreak defence, logging*
- **Components:** input classifiers (PII, injection, policy), output validators (schema, toxicity, groundedness), policy engine with per-tenant rules, audit logs, fallback responses.
- **Key decisions:** layered defence (cheap rules → classifiers → LLM judge on risky cases); budget latency by running checks in parallel with generation when safe; log decisions.
- **Pitfalls:** over-blocking harming UX, evasion via encoding/translation, latency tax, inconsistent policies across products.

**220. Design a multi-tenant fine-tuning / LoRA serving service** — **H** · *adapter management, hot-swapping, isolation, batching across adapters, cost*
- **Components:** training job service (per-tenant LoRA), adapter registry/storage, serving fleet with a shared base model and dynamic adapter loading, router with adapter affinity.
- **Key decisions:** shared base weights + small adapters (MBs) instead of full model copies; LRU adapter cache per GPU; batch requests across adapters where supported.
- **Pitfalls:** adapter-load latency on cache miss, tenant isolation of data/models, noisy neighbors on shared GPUs.

**221. Design an ML-driven anomaly detection platform (metrics/logs/transactions)** — **H** · *seasonal baselines, streaming scoring, alert quality, labelling loop*
- **Components:** stream ingestion, per-series baselines (seasonal decomposition/online models), scoring service, alert deduper, analyst feedback loop.
- **Key decisions:** per-series model state in keyed stream state; cold-start fallbacks to static thresholds; severity scoring.
- **Pitfalls:** alert fatigue, concept drift, huge cardinality, evaluating without labels.

---

## L. Classics & miscellaneous

These recur in older public lists (Shashank's notes, checkcheckzz, System Design Primer era) and are good "recombine the building blocks" exercises.

**222. Design an election-results counting system (votes from lakhs of booths in real time)** — **M** · *hierarchical aggregation, idempotent submissions, consistency, live dashboards*
- **Components:** booth upload API (signed, idempotent per booth), regional aggregators (booth → constituency → state → national), leading-seat computation, public read tier on CDN.
- **Key decisions:** hierarchical roll-up reduces fan-in; versioned booth submissions (latest wins with audit); read tier cached for 1–5 s.
- **Pitfalls:** duplicate/conflicting submissions, hot national aggregate (pre-aggregate per level), authenticity/tamper-proofing. (Inspired by a question in [Shashank's notes](https://github.com/shashank88/system_design).)

**223. Design an exception/keyword alerting system over logs from many servers** — **M** · *log shipping, pattern matching, dedupe, alert routing*
- **Components:** agents tailing logs → stream → matcher (regex/Aho-Corasick) → dedupe window → alert router; archive for later search.
- **Key decisions:** match at the edge for low latency vs centrally for flexibility; rate-limit identical alerts.
- **Pitfalls:** alert storms, multi-line stack traces, agent overhead on hosts.

**224. Design an online multiplayer card game / poker** — **M–H** · *table state, turn timers, persistence, concurrency, cheating*
- **Components:** lobby/matchmaker, table actor (single-writer game state), WebSocket gateway, persistence of hand history, wallet service for chips.
- **Key decisions:** one in-memory authority per table with event-log persistence; hidden info never sent to unauthorised clients.
- **Pitfalls:** disconnect/timeouts auto-actions, double-spend of chips, collusion detection.

**225. Design "recently viewed items" (Amazon-style last-N products)** — **E** · *per-user bounded list, TTL, write-heavy events, privacy*
- **Components:** event on product view → per-user capped list (Redis list/sorted set by timestamp, `LTRIM`), read API joined with product cache.
- **Key decisions:** bounded N (e.g., 50); dedupe by moving to front; asynchronous write acceptable.
- **Pitfalls:** stale/removed products, hot keys for logged-out sessions, cookie vs account merge.

**226. Design a hotel/ATM finder (location-based lookup)** — **E–M** · *geospatial index, read-heavy, ranking by distance/open-now*
- **Components:** store records with geohash/quadtree index, query by cell + neighbours, filter & sort by distance. See [Proximity service](../HLD/13-case-studies/15-proximity-service-yelp.md).
- **Key decisions:** query the 9 neighbouring cells to avoid border misses; cache popular areas.
- **Pitfalls:** uneven density (adaptive cells), stale open/closed status.

**227. Design an online judge (LeetCode-style)** — **M–H** · *sandboxed execution, queueing, resource limits, test harness, plagiarism*
- **Components:** submission API, queue, sandbox workers (containers/gVisor/Firecracker with cgroup limits), test-case storage, verdict service, contest leaderboard.
- **Key decisions:** strict CPU/memory/time/syscall limits; network disabled; idempotent re-judging; separate contest vs practice pools.
- **Pitfalls:** sandbox escapes, contest-time spikes, nondeterministic timing (run multiple times), test-data leakage.

**228. Design a calendar & meeting-scheduling system (Google Calendar)** — **M–H** · *recurring events, time zones, free/busy, invitations, sync*
- **Components:** events store with recurrence rules (RRULE) + exceptions, free/busy index, invitation workflow, reminders via scheduler, sync API (sync tokens).
- **Key decisions:** store rules not expanded instances; expand on read within a window; store in UTC + IANA tz.
- **Pitfalls:** DST edge cases, editing "this and following", conflicting edits across devices.

**229. Design a read-heavy encyclopedic site (Wikipedia-like)** — **M** · *CDN caching, revisions, search, purge on edit*
- **Components:** wikitext/revision store, parser/renderer, edge/CDN cache with targeted purge, search index, edit pipeline & anti-vandalism.
- **Key decisions:** cache rendered HTML per page version; purge on edit via pub/sub; read replicas.
- **Pitfalls:** template changes invalidating thousands of pages, edit wars/concurrent edits, thundering herd after purge.

**230. Design a survey/forms platform (Google Forms/Typeform)** — **E–M** · *schema-flexible questions, response storage, analytics, spam*
- **Components:** form definitions (versioned JSON), response store partitioned by form, aggregation jobs, export, CAPTCHA/rate limits.
- **Key decisions:** immutable form versions; append-only responses; async aggregation.
- **Pitfalls:** viral-form write spikes, schema edits after responses exist, spam.

**231. Design a garbage collector / memory allocator (systems classic)** — **H** · *free lists, size classes, mark-sweep, generational, fragmentation*
- **Components:** allocator with size-class bins, thread-local caches, collector (mark-sweep, generational, concurrent).
- **Key decisions:** thread-local arenas to avoid lock contention; generational hypothesis (most objects die young); compaction trade-offs.
- **Pitfalls:** fragmentation, stop-the-world pauses, write barriers overhead. (Classic from checkcheckzz-style lists.)

**232. Design a file-sharing / peer-to-peer distribution system (BitTorrent-like)** — **M–H** · *piece selection, tracker/DHT, incentives, integrity*
- **Components:** torrent metadata (piece hashes), tracker or DHT for peer discovery, piece exchange protocol (rarest-first), choke/unchoke.
- **Key decisions:** hash-verify each piece; rarest-first for availability; tit-for-tat incentives.
- **Pitfalls:** free-riders, NAT traversal, swarm cold start (seed capacity).

**233. Design a social "year in review"/wrapped batch feature (Spotify Wrapped-style)** — **M** · *offline aggregation, one-day spike, precompute, personalised cards*
- **Components:** yearly event log → batch aggregation per user → result store (KV) → CDN-cacheable card images/JSON → launch-day serving.
- **Key decisions:** precompute everything before launch; static assets generated offline; feature flag launch.
- **Pitfalls:** launch-day thundering herd, late-arriving data cutoff, privacy/opt-out handling.

---

## 5. Coverage matrix: building blocks → questions that exercise them

| Building block | Where it is stress-tested (question numbers) |
|---|---|
| Caching & CDN | 1, 4, 26, 62, 63, 69, 186, 229 |
| Sharding / partitioning | 3, 20, 22, 38, 49, 50, 119, 172 |
| Message queues / streams | 46, 55, 56, 123, 147, 151, 159, 163 |
| Idempotency / exactly-once effects | 93, 94, 106, 111, 110, 145, 163, 167 |
| Consensus / locks / coordination | 13, 17, 23, 125, 129, 140 |
| Geo-indexing | 76, 77, 78, 80, 83, 178, 226 |
| Real-time / WebSocket fan-out | 47, 49, 75, 187, 188, 192 |
| Counters / approximate algorithms | 11, 37, 152, 155, 165, 181 |
| Workflow / sagas / state machines | 79, 99, 103, 108, 116, 140 |
| ML retrieval & serving | 35, 194, 195, 197, 198, 199, 204, 206 |
| Multi-tenancy & security | 18, 135, 136, 137, 176, 211 |

## 6. Interview question bank (meta-questions about the bank)

| # | Question | Level | Where it shows up | What a strong answer covers |
|---|---|---|---|---|
| M1 | "Pick the 3 hardest parts of *any* design here." | Senior | Deep-dive selection | Identify the unique bottleneck (fan-out, hot key, ordering, contention) |
| M2 | "Which building block is common to #1, #11, #121?" | Mid | Pattern mapping | Idempotent counters/ID generation, atomic ops, Redis |
| M3 | "How would your design change if reads become 100× more than writes?" | Mid–Senior | Follow-up | Replicas, caching, denormalised read models, CDN |
| M4 | "How would you migrate the design to multi-region?" | Senior–Staff | Follow-up | Data placement, conflict resolution, failover, latency budgets |
| M5 | "What data would you collect to *know* the system works?" | Staff | Wrap-up | SLOs/SLIs, business KPIs, error budgets |

## 7. Worked answers

### Q: "You get a question not in any list — e.g. 'Design a system to let users share their screens in a virtual classroom.' What do you do?"

**Model answer:** "I decompose it into building blocks I know: it's *Zoom* (real-time media: WebRTC, SFU) plus *presence/rooms* (signalling, WebSockets) plus maybe *recording* (async pipeline to object storage + CDN). I ask for scale (class sizes, concurrent rooms), latency tolerance (interactive vs one-way), and whether recording/search is in scope. Then I use the standard framework, deep-diving on whichever building block is *new* to the interviewer's problem — here, SFU vs MCU and bandwidth for a screen-share stream (a high-resolution, low-FPS video)." **Follow-up:** *Why SFU?* — it forwards streams without transcoding, so server CPU stays low and each viewer gets the best layer via simulcast.

### Q: "How do you quickly decide between a push- and pull-based design for a new system?" 

**Model answer:** Look at fan-out ratio and read latency need. If one write goes to many readers and read latency is critical, **push** (precompute per-reader state) shifts cost to writes; if fan-out is huge or most recipients are inactive, **pull/hybrid** avoids waste. Examples: feed (#27 hybrid), live comments (#75 sample), notifications (#46 push with queues). See [Trade-offs: push vs pull](06-tradeoffs-cheatsheet.md).

## 8. Interviewer's perspective

- **Probing:** can you recognise the *shape* of a problem and apply the right pattern instead of reciting a memorised architecture?
- 🟢 **Green flags:** decomposes new prompts into known building blocks; asks about scale before choosing; states the unique hard part early.
- 🔴 **Red flags:** reciting a memorised "YouTube answer" regardless of the prompt; reaching for the same stack for everything; ignoring cost.
- **Typical follow-up chain:** *"What if traffic 10×?" → "What if a region dies?" → "What if the data model changes?" → "How do you test it?"*

## 9. Cheat sheet

1. 200+ questions reduce to ~20 **building blocks** (see §5) — practise the blocks.
2. **Estimate first** → it tells you whether you need shards/caches/queues.
3. Every system has **one hard thing**: name it in the first 10 minutes.
4. ML systems: **data → features → model → serving → feedback**, plus evaluation and safety.
5. Money/inventory/seat questions → **idempotency + atomicity + reconciliation**.
6. Geo questions → **cell-based index** (geohash/S2/H3) and **write-rate vs read-rate** split.
7. Real-time questions → **connection tier** separate from business logic; **fan-out strategy** is the crux.

## 10. Further reading

- [System Design Primer](https://github.com/donnemartin/system-design-primer) · [awesome-system-design-resources](https://github.com/ashishps1/awesome-system-design-resources) · [karanpratapsingh/system-design](https://github.com/karanpratapsingh/system-design) · [ByteByteGo system-design-101](https://github.com/ByteByteGoHq/system-design-101)
- [HLD case-study index](../HLD/13-case-studies/README.md) · [Company-wise list](04-company-wise-question-list.md) · [Trade-offs](06-tradeoffs-cheatsheet.md) · [Mock scripts](08-mock-interview-scripts.md)
- Papers: [Dynamo](https://www.allthingsdistributed.com/files/amazon-dynamo-sosp2007.pdf), [Bigtable](https://static.googleusercontent.com/media/research.google.com/en//archive/bigtable-osdi06.pdf), [Spanner](https://static.googleusercontent.com/media/research.google.com/en//archive/spanner-osdi2012.pdf), [Kafka](https://notes.stephenholiday.com/Kafka.pdf).
