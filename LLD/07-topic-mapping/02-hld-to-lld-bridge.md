# HLD → LLD Bridge: from 37 case studies to class designs

> **Level:** Intermediate → Advanced · **Read time:** ~45 min (reference file)
> **Prerequisites:** [LLD vs HLD & API design](../01-foundations/07-lld-vs-hld-and-api-design.md), [How to answer an LLD interview](../01-foundations/01-how-to-answer-an-lld-interview.md)
> **Companions:** [Roadmap → LLD map](01-roadmap-to-lld-map.md) · [Pattern × problem matrix](03-pattern-to-problem-matrix.md)

## 1. TL;DR

- Every HLD case study contains **one or two components that interviewers zoom into** during an LLD round ("OK, now code the rate limiter / the cache / the seat-hold logic").
- For each of the 37 [HLD case studies](../../HLD/13-case-studies/README.md) this file lists the **LLD sub-components**, the **key interfaces**, the **patterns** that fit, and the **closest LLD problem** in [`../06-lld-problems/`](../06-lld-problems/README.md) so you can practise the zoom-in.
- Bridge method: *boxes in the HLD diagram → classes/interfaces; arrows → method calls or events; databases → repositories; queues → Command/Observer; "scale it" → thread-safety + partitioning keys in the model.*

## 2. Why this matters in interviews

Large companies often run **one HLD round and one LLD round with the same domain** (e.g. "design Uber" then "now code the driver-matching service"; "design BookMyShow" then "code seat locking"). If you can move smoothly between the levels you show seniority. The reverse is also common: a coding round starts as LLD ("design a parking lot") and escalates to HLD ("now 10,000 lots in 50 cities").

## 3. The bridge method (5 steps)

1. **Pick the zoom target.** Choose the component with the most *logic* (matching, allocation, scheduling, limiting), not the databases.
2. **Define the interface first.** One verb per responsibility (`allocate`, `publish`, `acquire`, `evict`), return types that make errors explicit.
3. **List the variants.** Anything described as "algorithm", "provider", "type" or "policy" becomes a [Strategy](../04-behavioral-patterns/03-strategy.md)/[Factory](../02-creational-patterns/02-factory-method.md)/[Adapter](../03-structural-patterns/01-adapter.md).
4. **Model the lifecycle.** Anything with statuses becomes a [State](../04-behavioral-patterns/05-state.md) machine (order, booking, job, ride).
5. **Add the concurrency and partitioning story.** What is shared and mutable? What is the shard/partition key? Where is idempotency needed? ([concurrency](../05-concurrency/README.md))

## 4. Index

| # | HLD case study | Best-fit LLD problem(s) |
|---|---|---|
| 01 | [URL Shortener](../../HLD/13-case-studies/01-url-shortener.md) | [12 Hash Map](../06-lld-problems/12-hash-map.md), [13 LRU Cache](../06-lld-problems/13-lru-cache.md) |
| 02 | [Pastebin](../../HLD/13-case-studies/02-pastebin.md) | [34 In-Memory FS](../06-lld-problems/34-in-memory-file-system.md), [12 Hash Map](../06-lld-problems/12-hash-map.md) |
| 03 | [Rate Limiter](../../HLD/13-case-studies/03-rate-limiter.md) | [18 Rate Limiter](../06-lld-problems/18-rate-limiter.md) |
| 04 | [Distributed Key-Value Store](../../HLD/13-case-studies/04-distributed-key-value-store.md) | [12 Hash Map](../06-lld-problems/12-hash-map.md) |
| 05 | [Distributed Cache](../../HLD/13-case-studies/05-distributed-cache.md) | [13 LRU Cache](../06-lld-problems/13-lru-cache.md) |
| 06 | [Unique ID Generator](../../HLD/13-case-studies/06-unique-id-generator.md) | [01 Parking Lot](../06-lld-problems/01-parking-lot.md) (ticket ids), [12 Hash Map](../06-lld-problems/12-hash-map.md) |
| 07 | [Web Crawler](../../HLD/13-case-studies/07-web-crawler.md) | [36 Job Scheduler](../06-lld-problems/36-job-scheduler.md) |
| 08 | [Autocomplete / Typeahead](../../HLD/13-case-studies/08-autocomplete-typeahead.md) | [12 Hash Map](../06-lld-problems/12-hash-map.md), [34 In-Memory FS](../06-lld-problems/34-in-memory-file-system.md) (trie of nodes) |
| 09 | [Notification System](../../HLD/13-case-studies/09-notification-system.md) | [24 Notification System](../06-lld-problems/24-notification-system.md) |
| 10 | [News Feed (Twitter)](../../HLD/13-case-studies/10-news-feed-twitter.md) | [32 Social Network](../06-lld-problems/32-social-network.md) |
| 11 | [Chat System (WhatsApp)](../../HLD/13-case-studies/11-chat-system-whatsapp.md) | [17 Pub/Sub](../06-lld-problems/17-pub-sub-system.md), [32 Social Network](../06-lld-problems/32-social-network.md) |
| 12 | [Instagram / Photo Sharing](../../HLD/13-case-studies/12-instagram-photo-sharing.md) | [32 Social Network](../06-lld-problems/32-social-network.md) |
| 13 | [Video Streaming (YouTube/Netflix)](../../HLD/13-case-studies/13-video-streaming-youtube-netflix.md) | [31 Music Streaming](../06-lld-problems/31-music-streaming.md) |
| 14 | [Ride Sharing (Uber)](../../HLD/13-case-studies/14-ride-sharing-uber.md) | [27 Ride Sharing](../06-lld-problems/27-ride-sharing.md) |
| 15 | [Proximity Service (Yelp)](../../HLD/13-case-studies/15-proximity-service-yelp.md) | [27 Ride Sharing](../06-lld-problems/27-ride-sharing.md) (nearby search), [20 Hotel](../06-lld-problems/20-hotel-management.md) |
| 16 | [Google Maps](../../HLD/13-case-studies/16-google-maps.md) | [27 Ride Sharing](../06-lld-problems/27-ride-sharing.md) (routing/ETA) |
| 17 | [Dropbox / Google Drive](../../HLD/13-case-studies/17-dropbox-google-drive.md) | [34 In-Memory FS](../06-lld-problems/34-in-memory-file-system.md) |
| 18 | [Google Docs (Collaborative Editing)](../../HLD/13-case-studies/18-google-docs-collaborative-editing.md) | [35 Text Editor Undo/Redo](../06-lld-problems/35-text-editor-undo-redo.md) |
| 19 | [Ticket Booking (BookMyShow)](../../HLD/13-case-studies/19-ticket-booking-bookmyshow.md) | [26 Movie Ticket Booking](../06-lld-problems/26-movie-ticket-booking.md) |
| 20 | [Payment System](../../HLD/13-case-studies/20-payment-system.md) | [22 Digital Wallet](../06-lld-problems/22-digital-wallet.md), [14 ATM](../06-lld-problems/14-atm.md) |
| 21 | [Digital Wallet / UPI](../../HLD/13-case-studies/21-digital-wallet-upi.md) | [22 Digital Wallet](../06-lld-problems/22-digital-wallet.md), [23 Splitwise](../06-lld-problems/23-splitwise.md) |
| 22 | [E-commerce (Amazon)](../../HLD/13-case-studies/22-ecommerce-amazon.md) | [29 Online Shopping Cart](../06-lld-problems/29-online-shopping-cart.md) |
| 23 | [Distributed Message Queue (Kafka)](../../HLD/13-case-studies/23-distributed-message-queue-kafka.md) | [17 Pub/Sub](../06-lld-problems/17-pub-sub-system.md) |
| 24 | [Distributed Job Scheduler](../../HLD/13-case-studies/24-distributed-job-scheduler.md) | [36 Job Scheduler](../06-lld-problems/36-job-scheduler.md), [07 Task Management](../06-lld-problems/07-task-management-system.md) |
| 25 | [Distributed Lock Service](../../HLD/13-case-studies/25-distributed-lock-service.md) | [18 Rate Limiter](../06-lld-problems/18-rate-limiter.md) (atomic state), [concurrency problems](../05-concurrency/03-concurrency-problems.md) |
| 26 | [Metrics, Logging & Monitoring](../../HLD/13-case-studies/26-metrics-logging-monitoring-system.md) | [05 Logging Framework](../06-lld-problems/05-logging-framework.md) |
| 27 | [Search Engine](../../HLD/13-case-studies/27-search-engine.md) | [16 Library](../06-lld-problems/16-library-management.md) (search), [08 Stack Overflow](../06-lld-problems/08-stack-overflow.md) |
| 28 | [Leaderboard](../../HLD/13-case-studies/28-leaderboard.md) | [08 Stack Overflow](../06-lld-problems/08-stack-overflow.md), [33 Cricinfo](../06-lld-problems/33-cricinfo.md) |
| 29 | [Hotel Booking (Airbnb)](../../HLD/13-case-studies/29-hotel-booking-airbnb.md) | [20 Hotel Management](../06-lld-problems/20-hotel-management.md), [19 Car Rental](../06-lld-problems/19-car-rental-system.md) |
| 30 | [Top-K / Trending](../../HLD/13-case-studies/30-top-k-trending.md) | [13 LRU Cache](../06-lld-problems/13-lru-cache.md), [33 Cricinfo](../06-lld-problems/33-cricinfo.md) |
| 31 | [Load Balancer](../../HLD/13-case-studies/31-load-balancer.md) | [15 Elevator](../06-lld-problems/15-elevator-system.md) (selection strategy), [11 Call Center](../06-lld-problems/11-call-center.md) |
| 32 | [Content Delivery Network](../../HLD/13-case-studies/32-content-delivery-network.md) | [13 LRU Cache](../06-lld-problems/13-lru-cache.md) |
| 33 | [Object Storage (S3)](../../HLD/13-case-studies/33-object-storage-s3.md) | [34 In-Memory FS](../06-lld-problems/34-in-memory-file-system.md) |
| 34 | [Stock Exchange](../../HLD/13-case-studies/34-stock-exchange.md) | [30 Stock Brokerage](../06-lld-problems/30-stock-brokerage.md) |
| 35 | [Video Conferencing (Zoom)](../../HLD/13-case-studies/35-video-conferencing-zoom.md) | [17 Pub/Sub](../06-lld-problems/17-pub-sub-system.md), [32 Social Network](../06-lld-problems/32-social-network.md) (rooms) |
| 36 | [Ad Click Aggregation](../../HLD/13-case-studies/36-ad-click-aggregation.md) | [33 Cricinfo](../06-lld-problems/33-cricinfo.md) (stream aggregation), [18 Rate Limiter](../06-lld-problems/18-rate-limiter.md) (windows) |
| 37 | [Code Deployment / CI-CD](../../HLD/13-case-studies/37-code-deployment-cicd.md) | [36 Job Scheduler](../06-lld-problems/36-job-scheduler.md), [07 Task Management](../06-lld-problems/07-task-management-system.md) |

## 5. Case-by-case decomposition

Legend: **Sub-components** = classes/modules you'd draw · **Interfaces** = the key abstractions · **Patterns** = see [catalogue](../04-behavioral-patterns/12-pattern-selection-cheatsheet.md) · **Related LLD** = practise here · **Twist** = likely LLD follow-up.

### 01. URL Shortener · [HLD](../../HLD/13-case-studies/01-url-shortener.md)
- **Sub-components:** `ShortenerService`, `CodeGenerator` (base62/counter/hash), `UrlRepository`, `RedirectService`, `ExpiryPolicy`, optional `AnalyticsRecorder`.
- **Interfaces:** `CodeGenerator.next() -> str`, `UrlRepository.save/find`, `Clock`.
- **Patterns:** [Strategy](../04-behavioral-patterns/03-strategy.md) (generator), [Factory](../02-creational-patterns/02-factory-method.md), Repository, [Proxy](../03-structural-patterns/07-proxy.md) (cache in front of repo), [Observer](../04-behavioral-patterns/02-observer.md) (click events).
- **Related LLD:** [12 Hash Map](../06-lld-problems/12-hash-map.md), [13 LRU Cache](../06-lld-problems/13-lru-cache.md).
- **Twist:** custom aliases, collision handling, expiry, thread-safe counter.

### 02. Pastebin · [HLD](../../HLD/13-case-studies/02-pastebin.md)
- **Sub-components:** `PasteService`, `PasteRepository`, `ContentStore` (blob), `KeyGenerator`, `VisibilityPolicy`, `ExpiryScheduler`.
- **Interfaces:** `ContentStore.put/get`, `KeyGenerator`, `AccessPolicy.can_read(user, paste)`.
- **Patterns:** Repository, Strategy (visibility/expiry), [Builder](../02-creational-patterns/04-builder.md) (paste options), [Claim Check](01-roadmap-to-lld-map.md#18-cloud-design-patterns-messaging) (metadata vs body).
- **Related LLD:** [34 In-Memory FS](../06-lld-problems/34-in-memory-file-system.md), [12 Hash Map](../06-lld-problems/12-hash-map.md).
- **Twist:** private/unlisted pastes, burn-after-read (atomic read-and-delete).

### 03. Rate Limiter · [HLD](../../HLD/13-case-studies/03-rate-limiter.md)
- **Sub-components:** `RateLimiter` (algorithms), `RuleStore` (limits per API/tier), `KeyExtractor`, `LimitFilter` (middleware), `Clock`, `CounterStore` (local/Redis).
- **Interfaces:** `RateLimiter.allow(key) -> Decision`, `CounterStore.incr_with_ttl`.
- **Patterns:** **Strategy** (token bucket/sliding window), [Chain of Responsibility](../04-behavioral-patterns/10-chain-of-responsibility.md) (filter), [Decorator](../03-structural-patterns/04-decorator.md), Factory.
- **Related LLD:** [18 Rate Limiter](../06-lld-problems/18-rate-limiter.md).
- **Twist:** per-user + global limits, burst, thread-safety, distributed counters ([snippet](01-roadmap-to-lld-map.md#19-reliability-patterns-availability)).

### 04. Distributed Key-Value Store · [HLD](../../HLD/13-case-studies/04-distributed-key-value-store.md)
- **Sub-components:** `KVNode` (memtable/WAL/SSTable or in-memory dict), `Partitioner` (hash ring), `ReplicaSet`, `Coordinator` (quorum read/write), `VersionedValue` (vector clock/timestamp), `GossipMembership`.
- **Interfaces:** `Store.put/get/delete`, `Partitioner.owner(key)`, `ConsistencyLevel.quorum(n)`.
- **Patterns:** Strategy (partitioner, consistency), [Proxy](../03-structural-patterns/07-proxy.md) (coordinator), [Observer](../04-behavioral-patterns/02-observer.md) (membership), [Command](../04-behavioral-patterns/04-command.md) (WAL records).
- **Related LLD:** [12 Hash Map](../06-lld-problems/12-hash-map.md); see [consistent-hash and quorum snippets](01-roadmap-to-lld-map.md#8-load-balancers).
- **Twist:** TTL, versioning/conflict resolution, compaction.

### 05. Distributed Cache · [HLD](../../HLD/13-case-studies/05-distributed-cache.md)
- **Sub-components:** `CacheNode`, `EvictionPolicy`, `ShardRouter` (consistent hashing), `CacheClient`, `TtlManager`, `Stats`.
- **Interfaces:** `Cache.get/put/delete`, `EvictionPolicy.on_access/victim`, `Router.node_for(key)`.
- **Patterns:** **Strategy** (eviction), [Decorator](../03-structural-patterns/04-decorator.md) (TTL/stats), Singleton/DI (client), [Proxy](../03-structural-patterns/07-proxy.md), [Observer](../04-behavioral-patterns/02-observer.md) (eviction listeners).
- **Related LLD:** [13 LRU Cache](../06-lld-problems/13-lru-cache.md); [thread-safe TTL cache](../05-concurrency/03-concurrency-problems.md).
- **Twist:** O(1) LRU, stampede protection, write policies ([snippets](01-roadmap-to-lld-map.md#11-caching)).

### 06. Unique ID Generator · [HLD](../../HLD/13-case-studies/06-unique-id-generator.md)
- **Sub-components:** `IdGenerator` (Snowflake-style: timestamp + worker + sequence), `WorkerIdProvider`, `Clock`.
- **Interfaces:** `IdGenerator.next_id() -> int`, `Clock.now_ms()`.
- **Patterns:** Strategy (UUID/Snowflake/counter), Singleton/DI, Template Method.
- **Related LLD:** [01 Parking Lot](../06-lld-problems/01-parking-lot.md) (ticket ids), [12 Hash Map](../06-lld-problems/12-hash-map.md); see the worked example in §6 below.
- **Twist:** clock moving backwards, sequence overflow within a millisecond, thread-safety.

### 07. Web Crawler · [HLD](../../HLD/13-case-studies/07-web-crawler.md)
- **Sub-components:** `Frontier` (priority/politeness queues), `Fetcher`, `Parser`, `UrlFilter` chain (robots, dedupe, domain), `VisitedSet`, `Scheduler`.
- **Interfaces:** `Frontier.add/next`, `Fetcher.fetch(url)`, `UrlFilter.accept(url)`.
- **Patterns:** [Chain of Responsibility](../04-behavioral-patterns/10-chain-of-responsibility.md) (filters), Producer-Consumer, [Template Method](../04-behavioral-patterns/06-template-method.md) (crawl loop), Strategy (priority).
- **Related LLD:** [36 Job Scheduler](../06-lld-problems/36-job-scheduler.md).
- **Twist:** per-domain rate limit, BFS depth limit, thread-safe visited set.

### 08. Autocomplete / Typeahead · [HLD](../../HLD/13-case-studies/08-autocomplete-typeahead.md)
- **Sub-components:** `Trie` with per-node top-k, `SuggestionRanker`, `QueryLogAggregator`, `CacheLayer`.
- **Interfaces:** `Autocomplete.insert(word, weight)`, `suggest(prefix, k)`, `Ranker.score`.
- **Patterns:** [Composite](../03-structural-patterns/03-composite.md) (trie nodes), Strategy (ranking), [Iterator](../04-behavioral-patterns/01-iterator.md), Proxy (cache).
- **Related LLD:** [34 In-Memory FS](../06-lld-problems/34-in-memory-file-system.md) (tree of nodes), [12 Hash Map](../06-lld-problems/12-hash-map.md).
- **Twist:** top-k per node (heap), updating weights, memory footprint.

### 09. Notification System · [HLD](../../HLD/13-case-studies/09-notification-system.md)
- **Sub-components:** `NotificationService`, `Channel` (Email/SMS/Push), `TemplateEngine`, `PreferenceStore`, `RetryPolicy`, `RateLimiter`, `DeliveryTracker`.
- **Interfaces:** `Channel.send(msg) -> Result`, `Template.render(ctx)`, `Preference.allows(user, type, channel)`.
- **Patterns:** Strategy/[Bridge](../03-structural-patterns/02-bridge.md) (type × channel), [Observer](../04-behavioral-patterns/02-observer.md), [Adapter](../03-structural-patterns/01-adapter.md) (vendors), [Builder](../02-creational-patterns/04-builder.md), CoR (fallback channels), Decorator (retry).
- **Related LLD:** [24 Notification System](../06-lld-problems/24-notification-system.md).
- **Twist:** priorities, user opt-outs, dedupe, retries with DLQ.

### 10. News Feed (Twitter) · [HLD](../../HLD/13-case-studies/10-news-feed-twitter.md)
- **Sub-components:** `User`, `Post`, `FollowGraph`, `FeedService` (fan-out on write/read), `FeedRanker`, `Timeline` (paginated), `NotificationHook`.
- **Interfaces:** `FeedStrategy.build(user)`, `FollowGraph.followers(u)`, `Ranker.score(post)`.
- **Patterns:** [Observer](../04-behavioral-patterns/02-observer.md) (fan-out), Strategy (push vs pull vs hybrid, ranking), [Iterator](../04-behavioral-patterns/01-iterator.md) (pagination), [Decorator](../03-structural-patterns/04-decorator.md) (post types).
- **Related LLD:** [32 Social Network](../06-lld-problems/32-social-network.md).
- **Twist:** celebrity users (hybrid fan-out), feed pagination with cursors.

### 11. Chat System (WhatsApp) · [HLD](../../HLD/13-case-studies/11-chat-system-whatsapp.md)
- **Sub-components:** `ChatRoom` (1:1/group), `Message` (status: sent/delivered/read), `ConnectionRegistry`, `Presence`, `MessageStore`, `Gateway`.
- **Interfaces:** `Room.send(msg)`, `Session.deliver(msg)`, `MessageStore.history(room, cursor)`.
- **Patterns:** [Mediator](../04-behavioral-patterns/08-mediator.md) (room), [Observer](../04-behavioral-patterns/02-observer.md), [State](../04-behavioral-patterns/05-state.md) (message status), Command (send/retry).
- **Related LLD:** [17 Pub/Sub](../06-lld-problems/17-pub-sub-system.md), [32 Social Network](../06-lld-problems/32-social-network.md).
- **Twist:** offline delivery queue, ordering, read receipts, group size limits.

### 12. Instagram / Photo Sharing · [HLD](../../HLD/13-case-studies/12-instagram-photo-sharing.md)
- **Sub-components:** `Photo`, `MediaStore`, `ThumbnailPipeline`, `Feed`, `Like/Comment`, `FollowGraph`.
- **Interfaces:** `MediaStore.put(bytes) -> url`, `ImageProcessor.process(img)`, `FeedService`.
- **Patterns:** Pipes & Filters (image pipeline), [Observer](../04-behavioral-patterns/02-observer.md), [Proxy](../03-structural-patterns/07-proxy.md) (lazy media), Strategy.
- **Related LLD:** [32 Social Network](../06-lld-problems/32-social-network.md).
- **Twist:** counters (likes) under concurrency, idempotent like/unlike.

### 13. Video Streaming (YouTube/Netflix) · [HLD](../../HLD/13-case-studies/13-video-streaming-youtube-netflix.md)
- **Sub-components:** `Video`, `TranscodeJob` pipeline, `Rendition` (bitrate), `Playlist/Manifest`, `Player` (adaptive bitrate), `Recommender`, `WatchHistory`.
- **Interfaces:** `Transcoder.transcode(video, profile)`, `BitrateSelector.pick(bandwidth)`, `Recommender.next(user)`.
- **Patterns:** Strategy (ABR, recommendation), State (player), Command/queue (transcode jobs), [Iterator](../04-behavioral-patterns/01-iterator.md) (playlist), [Observer](../04-behavioral-patterns/02-observer.md).
- **Related LLD:** [31 Music Streaming](../06-lld-problems/31-music-streaming.md).
- **Twist:** resume playback, shuffle/repeat modes, offline cache.

### 14. Ride Sharing (Uber) · [HLD](../../HLD/13-case-studies/14-ride-sharing-uber.md)
- **Sub-components:** `Rider`, `Driver`, `Trip` (state machine), `MatchingService`, `LocationIndex` (geohash/grid), `FareCalculator`, `PaymentGateway`.
- **Interfaces:** `MatchingStrategy.match(request, drivers)`, `FareStrategy.fare(trip)`, `LocationIndex.nearby(point, r)`.
- **Patterns:** Strategy (match/fare), [State](../04-behavioral-patterns/05-state.md) (trip), [Observer](../04-behavioral-patterns/02-observer.md) (location updates), [Mediator](../04-behavioral-patterns/08-mediator.md) (dispatcher), Factory (ride types).
- **Related LLD:** [27 Ride Sharing](../06-lld-problems/27-ride-sharing.md).
- **Twist:** surge pricing, driver rejects request, concurrent assignment (one driver, two riders).

### 15. Proximity Service (Yelp) · [HLD](../../HLD/13-case-studies/15-proximity-service-yelp.md)
- **Sub-components:** `Business`, `GeoIndex` (geohash/quadtree), `SearchService`, `Review/Rating`, `Filter` chain (category, open now).
- **Interfaces:** `GeoIndex.insert/nearby(lat, lon, radius)`, `Filter.accept(business)`.
- **Patterns:** Composite (quadtree), Strategy (index type), [Chain of Responsibility](../04-behavioral-patterns/10-chain-of-responsibility.md) / Specification (filters), [Iterator](../04-behavioral-patterns/01-iterator.md).
- **Related LLD:** [27 Ride Sharing](../06-lld-problems/27-ride-sharing.md) (nearby search), [20 Hotel](../06-lld-problems/20-hotel-management.md) (search & filter).
- **Twist:** moving objects, boundary cells, ranking by distance + rating.

### 16. Google Maps · [HLD](../../HLD/13-case-studies/16-google-maps.md)
- **Sub-components:** `Graph` (nodes/edges, weights), `RoutePlanner` (Dijkstra/A*), `TrafficProvider`, `TileService`, `ETAEstimator`.
- **Interfaces:** `RoutingStrategy.route(src, dst)`, `EdgeWeight.cost(edge, time)`.
- **Patterns:** Strategy (algorithm, cost model), Decorator (traffic-aware weights), [Iterator](../04-behavioral-patterns/01-iterator.md), Observer (traffic updates).
- **Related LLD:** [27 Ride Sharing](../06-lld-problems/27-ride-sharing.md) (ETA, nearest driver).
- **Twist:** avoid tolls, alternate routes, live traffic changes during the search.

### 17. Dropbox / Google Drive · [HLD](../../HLD/13-case-studies/17-dropbox-google-drive.md)
- **Sub-components:** `FileNode`/`Folder` (Composite), `Chunker`, `ChunkStore`, `MetadataService`, `SyncClient`, `VersionHistory`, `ShareLink`.
- **Interfaces:** `Node.size()`, `ChunkStore.put(hash, bytes)`, `SyncEngine.diff(local, remote)`.
- **Patterns:** [Composite](../03-structural-patterns/03-composite.md), [Visitor](../04-behavioral-patterns/07-visitor.md) (size/search), [Memento](../04-behavioral-patterns/09-memento.md) (versions), Observer (change events), Proxy (permissions).
- **Related LLD:** [34 In-Memory FS](../06-lld-problems/34-in-memory-file-system.md).
- **Twist:** conflict resolution, dedupe by chunk hash, permissions inheritance.

### 18. Google Docs (Collaborative Editing) · [HLD](../../HLD/13-case-studies/18-google-docs-collaborative-editing.md)
- **Sub-components:** `Document` (piece table/rope), `Operation` (insert/delete), `OT/CRDT Engine`, `Session`, `CursorTracker`, `RevisionHistory`.
- **Interfaces:** `Operation.apply(doc)`, `Operation.transform(other)`, `History.undo/redo`.
- **Patterns:** [Command](../04-behavioral-patterns/04-command.md) (operations), [Memento](../04-behavioral-patterns/09-memento.md) (snapshots), [Observer](../04-behavioral-patterns/02-observer.md) (broadcast), [Mediator](../04-behavioral-patterns/08-mediator.md) (server).
- **Related LLD:** [35 Text Editor Undo/Redo](../06-lld-problems/35-text-editor-undo-redo.md).
- **Twist:** undo of *my* edits only, concurrent inserts at the same index.

### 19. Ticket Booking (BookMyShow) · [HLD](../../HLD/13-case-studies/19-ticket-booking-bookmyshow.md)
- **Sub-components:** `Show`, `Seat` (Available → Held → Booked), `SeatLockManager` (TTL holds), `BookingService`, `PaymentService`, `Notification`.
- **Interfaces:** `SeatLockManager.hold(show, seats, user, ttl)`, `Booking.confirm()`, `PricingStrategy`.
- **Patterns:** [State](../04-behavioral-patterns/05-state.md) (seat/booking), Strategy (pricing), [Observer](../04-behavioral-patterns/02-observer.md), Facade, Saga (payment failure → release).
- **Related LLD:** [26 Movie Ticket Booking](../06-lld-problems/26-movie-ticket-booking.md).
- **Twist:** two users select the last seat; hold expiry; payment timeout.

### 20. Payment System · [HLD](../../HLD/13-case-studies/20-payment-system.md)
- **Sub-components:** `PaymentService`, `PaymentMethod`/`Gateway` adapters, `Ledger`, `IdempotencyStore`, `ReconciliationJob`, `RefundService`, `PaymentState`.
- **Interfaces:** `Gateway.charge(req, idem_key)`, `Ledger.post(entries)`, `IdempotencyStore.execute`.
- **Patterns:** [Adapter](../03-structural-patterns/01-adapter.md) (gateways), [State](../04-behavioral-patterns/05-state.md), Strategy (routing), Command, Saga ([snippet](01-roadmap-to-lld-map.md#20-reliability-patterns-resiliency)).
- **Related LLD:** [22 Digital Wallet](../06-lld-problems/22-digital-wallet.md), [14 ATM](../06-lld-problems/14-atm.md).
- **Twist:** retries and duplicate charges, partial failures, double-entry bookkeeping.

### 21. Digital Wallet / UPI · [HLD](../../HLD/13-case-studies/21-digital-wallet-upi.md)
- **Sub-components:** `Wallet`, `Account`, `Transaction` (state machine), `TransferService`, `Ledger`, `LimitPolicy`, `NotificationService`.
- **Interfaces:** `TransferService.transfer(from, to, amt, idem_key)`, `Policy.check(txn)`.
- **Patterns:** [State](../04-behavioral-patterns/05-state.md), [Template Method](../04-behavioral-patterns/06-template-method.md) (validate → debit → credit → record), Command, Observer.
- **Related LLD:** [22 Digital Wallet](../06-lld-problems/22-digital-wallet.md), [23 Splitwise](../06-lld-problems/23-splitwise.md) (settle-up).
- **Twist:** atomic debit+credit, lock ordering to avoid deadlock, daily limits.

### 22. E-commerce (Amazon) · [HLD](../../HLD/13-case-studies/22-ecommerce-amazon.md)
- **Sub-components:** `Catalog`, `Cart`, `Inventory` (reserve/commit), `Order` (state), `PricingEngine` (discounts/tax), `PaymentService`, `Shipment`.
- **Interfaces:** `Inventory.reserve(sku, qty)`, `DiscountStrategy.apply(cart)`, `Order.transition(event)`.
- **Patterns:** Strategy/Decorator (discounts), [State](../04-behavioral-patterns/05-state.md), [Visitor](../04-behavioral-patterns/07-visitor.md) (tax per item type), Facade (checkout), Saga.
- **Related LLD:** [29 Online Shopping Cart](../06-lld-problems/29-online-shopping-cart.md).
- **Twist:** overselling under concurrency, coupon stacking rules.

### 23. Distributed Message Queue (Kafka) · [HLD](../../HLD/13-case-studies/23-distributed-message-queue-kafka.md)
- **Sub-components:** `Topic`, `Partition` (append-only log + offsets), `Producer` (partitioner), `ConsumerGroup`, `OffsetStore`, `Broker`.
- **Interfaces:** `Producer.send(topic, key, value)`, `Consumer.poll()`, `Partitioner.partition(key, n)`.
- **Patterns:** [Observer](../04-behavioral-patterns/02-observer.md)/Pub-Sub, Strategy (partitioner, assignment), [Iterator](../04-behavioral-patterns/01-iterator.md) (log reader), Producer-Consumer.
- **Related LLD:** [17 Pub/Sub](../06-lld-problems/17-pub-sub-system.md).
- **Twist:** consumer groups, offset commit semantics, retention, slow consumers.

### 24. Distributed Job Scheduler · [HLD](../../HLD/13-case-studies/24-distributed-job-scheduler.md)
- **Sub-components:** `Job`, `Trigger` (cron/delay/once), `Scheduler` (min-heap), `WorkerPool`, `JobStore`, `LeaderElector`, `RetryPolicy`, `Supervisor`.
- **Interfaces:** `Trigger.next_fire(after)`, `Job.run(ctx)`, `Executor.submit`.
- **Patterns:** [Command](../04-behavioral-patterns/04-command.md), [State](../04-behavioral-patterns/05-state.md), Strategy (trigger/retry), [Observer](../04-behavioral-patterns/02-observer.md) (job events), Object Pool.
- **Related LLD:** [36 Job Scheduler](../06-lld-problems/36-job-scheduler.md), [07 Task Management](../06-lld-problems/07-task-management-system.md).
- **Twist:** exactly-once vs at-least-once, missed fires after downtime, job dependencies (DAG).

### 25. Distributed Lock Service · [HLD](../../HLD/13-case-studies/25-distributed-lock-service.md)
- **Sub-components:** `LockManager`, `Lease` (TTL + renew), `FencingToken`, `WaitQueue`, `LockClient` (auto-renew), `Watcher`.
- **Interfaces:** `Lock.acquire(timeout) -> token`, `release(token)`, `renew`.
- **Patterns:** [State](../04-behavioral-patterns/05-state.md), Proxy (client), [Observer](../04-behavioral-patterns/02-observer.md) (watch), Strategy (backend).
- **Related LLD:** [concurrency problems](../05-concurrency/03-concurrency-problems.md) (blocking queue/conditions), [18 Rate Limiter](../06-lld-problems/18-rate-limiter.md) (atomic state).
- **Twist:** reentrancy, lock fairness, expired-holder writes ([fencing snippet](01-roadmap-to-lld-map.md#16-cloud-design-patterns-design--implementation)).

### 26. Metrics, Logging & Monitoring · [HLD](../../HLD/13-case-studies/26-metrics-logging-monitoring-system.md)
- **Sub-components:** `Logger` hierarchy, `Appender`/`Sink`, `Formatter`, `MetricsRegistry` (counter/gauge/histogram), `Collector`, `AlertRule`, `Dashboard` query.
- **Interfaces:** `Appender.append(record)`, `Metric.record(v)`, `AlertRule.evaluate(series)`.
- **Patterns:** [Chain of Responsibility](../04-behavioral-patterns/10-chain-of-responsibility.md) (levels), [Observer](../04-behavioral-patterns/02-observer.md), [Decorator](../03-structural-patterns/04-decorator.md) (formatters), Singleton/DI (registry), Strategy (aggregation).
- **Related LLD:** [05 Logging Framework](../06-lld-problems/05-logging-framework.md).
- **Twist:** async appenders, log rotation, dynamic levels, high-cardinality labels.

### 27. Search Engine · [HLD](../../HLD/13-case-studies/27-search-engine.md)
- **Sub-components:** `Analyzer` (tokenise/stem), `InvertedIndex`, `QueryParser` (AND/OR/NOT), `Ranker` (TF-IDF/BM25), `IndexWriter`, `Searcher`.
- **Interfaces:** `Index.add(doc)`, `Query.evaluate(index) -> postings`, `Ranker.score`.
- **Patterns:** [Interpreter](../04-behavioral-patterns/11-interpreter-and-null-object.md) (query AST), Strategy (ranker), Pipes & Filters (analyzer), [Composite](../03-structural-patterns/03-composite.md).
- **Related LLD:** [16 Library](../06-lld-problems/16-library-management.md) (search by fields), [08 Stack Overflow](../06-lld-problems/08-stack-overflow.md) (tag search).
- **Twist:** phrase queries, incremental index updates, relevance tuning.

### 28. Leaderboard · [HLD](../../HLD/13-case-studies/28-leaderboard.md)
- **Sub-components:** `Leaderboard` (sorted structure), `ScoreUpdater`, `RankQuery`, `SnapshotJob`, `Period` (daily/weekly).
- **Interfaces:** `add_score(user, delta)`, `top(k)`, `rank(user)`.
- **Patterns:** Strategy (scoring/period), [Observer](../04-behavioral-patterns/02-observer.md) (score events), Decorator, Materialized view.
- **Related LLD:** [08 Stack Overflow](../06-lld-problems/08-stack-overflow.md) (reputation), [33 Cricinfo](../06-lld-problems/33-cricinfo.md).
- **Twist:** ties, rank of arbitrary user in O(log n), concurrent updates.

### 29. Hotel Booking (Airbnb) · [HLD](../../HLD/13-case-studies/29-hotel-booking-airbnb.md)
- **Sub-components:** `Listing`, `Room`, `Reservation` (state), `AvailabilityCalendar`, `PricingStrategy`, `SearchFilter`, `PaymentService`.
- **Interfaces:** `Calendar.is_available(range)`, `ReservationService.book(...)`, `Pricing.price(listing, range)`.
- **Patterns:** [State](../04-behavioral-patterns/05-state.md), Strategy (pricing, cancellation), [Builder](../02-creational-patterns/04-builder.md), Specification (filters), Facade.
- **Related LLD:** [20 Hotel Management](../06-lld-problems/20-hotel-management.md), [19 Car Rental](../06-lld-problems/19-car-rental-system.md).
- **Twist:** overlapping date ranges, double booking, cancellation policies.

### 30. Top-K / Trending · [HLD](../../HLD/13-case-studies/30-top-k-trending.md)
- **Sub-components:** `Counter` (exact/count-min sketch), `SlidingWindow` buckets, `TopKHeap`, `Aggregator`, `Publisher`.
- **Interfaces:** `record(item)`, `top(k, window)`.
- **Patterns:** Strategy (exact vs approximate), [Observer](../04-behavioral-patterns/02-observer.md), Flyweight, Decorator (decay).
- **Related LLD:** [13 LRU Cache](../06-lld-problems/13-lru-cache.md) (hash + order structure), [33 Cricinfo](../06-lld-problems/33-cricinfo.md).
- **Twist:** time decay, memory bounds, merging partial results.

### 31. Load Balancer · [HLD](../../HLD/13-case-studies/31-load-balancer.md)
- **Sub-components:** `LoadBalancer`, `Backend` (health, weight, connections), `Balancer` strategies, `HealthChecker`, `StickySession`.
- **Interfaces:** `Balancer.pick(request)`, `HealthChecker.probe(backend)`.
- **Patterns:** **Strategy**, [Observer](../04-behavioral-patterns/02-observer.md) (health), [State](../04-behavioral-patterns/05-state.md) (backend up/draining/down), Proxy.
- **Related LLD:** [15 Elevator](../06-lld-problems/15-elevator-system.md) (car selection), [11 Call Center](../06-lld-problems/11-call-center.md); [LB snippet](01-roadmap-to-lld-map.md#8-load-balancers).
- **Twist:** weighted + least-connections hybrid, connection draining, sticky sessions via consistent hashing.

### 32. Content Delivery Network · [HLD](../../HLD/13-case-studies/32-content-delivery-network.md)
- **Sub-components:** `EdgeNode` (cache), `OriginClient`, `Router` (geo/latency), `PurgeService`, `TtlPolicy`.
- **Interfaces:** `Cache.get/put`, `Router.nearest(client)`, `Origin.fetch(path)`.
- **Patterns:** [Proxy](../03-structural-patterns/07-proxy.md), Strategy, [Chain of Responsibility](../04-behavioral-patterns/10-chain-of-responsibility.md) (edge → shield → origin), Observer (purge).
- **Related LLD:** [13 LRU Cache](../06-lld-problems/13-lru-cache.md).
- **Twist:** cache key normalisation, stale-while-revalidate, purge fan-out.

### 33. Object Storage (S3) · [HLD](../../HLD/13-case-studies/33-object-storage-s3.md)
- **Sub-components:** `Bucket`, `ObjectMetadata`, `BlobStore`, `Chunker`, `PlacementStrategy`, `ReplicationManager`, `Versioning`, `AccessPolicy`.
- **Interfaces:** `put_object/get_object/list(prefix)`, `Placement.nodes_for(key)`.
- **Patterns:** [Composite](../03-structural-patterns/03-composite.md) (prefix tree), Strategy (placement), Proxy (ACL), Memento (versions).
- **Related LLD:** [34 In-Memory FS](../06-lld-problems/34-in-memory-file-system.md).
- **Twist:** multipart upload, listing by prefix with pagination, versioned deletes.

### 34. Stock Exchange · [HLD](../../HLD/13-case-studies/34-stock-exchange.md)
- **Sub-components:** `Order` (limit/market), `OrderBook` (bids/asks heaps), `MatchingEngine`, `Trade`, `Portfolio`, `MarketDataPublisher`.
- **Interfaces:** `OrderBook.add(order) -> trades`, `MatchingStrategy` (price-time priority), `Subscriber.on_tick`.
- **Patterns:** [Command](../04-behavioral-patterns/04-command.md) (orders), [State](../04-behavioral-patterns/05-state.md) (order status), [Observer](../04-behavioral-patterns/02-observer.md) (market data), Strategy (matching), Event Sourcing.
- **Related LLD:** [30 Stock Brokerage](../06-lld-problems/30-stock-brokerage.md).
- **Twist:** partial fills, cancel/replace, single-threaded sequencer for determinism.

### 35. Video Conferencing (Zoom) · [HLD](../../HLD/13-case-studies/35-video-conferencing-zoom.md)
- **Sub-components:** `Meeting`, `Participant`, `MediaRouter` (SFU), `Signalling`, `ChatChannel`, `Recording`, `ParticipantState` (muted/hand raised).
- **Interfaces:** `Meeting.join/leave`, `MediaRouter.forward(stream, subscribers)`, `Signalling.send(msg)`.
- **Patterns:** [Mediator](../04-behavioral-patterns/08-mediator.md) (meeting), [Observer](../04-behavioral-patterns/02-observer.md), [State](../04-behavioral-patterns/05-state.md), Strategy (layout/quality).
- **Related LLD:** [17 Pub/Sub](../06-lld-problems/17-pub-sub-system.md), [32 Social Network](../06-lld-problems/32-social-network.md) (group/room).
- **Twist:** host controls, breakout rooms, bandwidth-adaptive streams.

### 36. Ad Click Aggregation · [HLD](../../HLD/13-case-studies/36-ad-click-aggregation.md)
- **Sub-components:** `ClickEvent`, `Deduplicator` (idempotency), `WindowAggregator` (tumbling/sliding), `Sink`, `LateEventHandler`.
- **Interfaces:** `Aggregator.add(event)`, `Window.assign(ts)`, `Dedup.seen(event_id)`.
- **Patterns:** Strategy (window type), [Observer](../04-behavioral-patterns/02-observer.md), Pipes & Filters, Idempotency store.
- **Related LLD:** [33 Cricinfo](../06-lld-problems/33-cricinfo.md) (live aggregation), [18 Rate Limiter](../06-lld-problems/18-rate-limiter.md) (windowed counters).
- **Twist:** late/out-of-order events, exactly-once counts, hot ad ids.

### 37. Code Deployment / CI-CD · [HLD](../../HLD/13-case-studies/37-code-deployment-cicd.md)
- **Sub-components:** `Pipeline` (stages DAG), `Stage`/`Step`, `Runner` (workers), `Artifact`, `DeploymentStrategy` (rolling/blue-green/canary), `ApprovalGate`, `RollbackCommand`.
- **Interfaces:** `Step.run(ctx)`, `DeploymentStrategy.deploy(release)`, `Gate.check()`.
- **Patterns:** [Template Method](../04-behavioral-patterns/06-template-method.md), [Command](../04-behavioral-patterns/04-command.md) (undo/rollback), Strategy (deployment), [Chain of Responsibility](../04-behavioral-patterns/10-chain-of-responsibility.md), [State](../04-behavioral-patterns/05-state.md).
- **Related LLD:** [36 Job Scheduler](../06-lld-problems/36-job-scheduler.md), [07 Task Management](../06-lld-problems/07-task-management-system.md) (dependencies).
- **Twist:** parallel stages, cancel running pipeline, rollback on failed health check.

## 6. Worked examples (HLD box → LLD code)

### 6.1 URL Shortener: HLD boxes become interfaces

```python
import threading
from abc import ABC, abstractmethod

class CodeGenerator(ABC):
    @abstractmethod
    def next_code(self, long_url: str) -> str: ...

class Base62Counter(CodeGenerator):                          # strategy 1: counter -> base62 (no collisions)
    ALPHABET = "0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ"
    def __init__(self, start=125): self.n, self.lock = start, threading.Lock()
    def next_code(self, long_url):
        with self.lock: self.n += 1; n = self.n
        s = ""
        while n: n, r = divmod(n, 62); s = self.ALPHABET[r] + s
        return s

class UrlRepository(ABC):
    @abstractmethod
    def save(self, code: str, url: str, expires_at: float | None) -> bool: ...
    @abstractmethod
    def find(self, code: str) -> tuple[str, float | None] | None: ...

class InMemoryRepo(UrlRepository):
    def __init__(self): self.d, self.lock = {}, threading.Lock()
    def save(self, code, url, exp):
        with self.lock:
            if code in self.d: return False                  # collision / duplicate alias
            self.d[code] = (url, exp); return True
    def find(self, code): return self.d.get(code)

class Shortener:
    def __init__(self, gen: CodeGenerator, repo: UrlRepository, clock=lambda: 0.0):
        self.gen, self.repo, self.clock = gen, repo, clock
    def shorten(self, url, alias=None, ttl=None):
        exp = self.clock() + ttl if ttl else None
        if alias:
            if not self.repo.save(alias, url, exp): raise ValueError("alias taken")
            return alias
        while True:                                          # retry on the (rare) collision
            code = self.gen.next_code(url)
            if self.repo.save(code, url, exp): return code
    def resolve(self, code):
        hit = self.repo.find(code)
        if not hit or (hit[1] is not None and hit[1] <= self.clock()): return None
        return hit[0]

if __name__ == "__main__":
    t = [0.0]; s = Shortener(Base62Counter(), InMemoryRepo(), clock=lambda: t[0])
    c = s.shorten("https://example.com/very/long"); print(c, "->", s.resolve(c))
    s.shorten("https://a.com", alias="promo", ttl=10); print(s.resolve("promo")); t[0] = 11; print(s.resolve("promo"))
```

The HLD discussion (counter vs hash, 301 vs 302, cache, sharding) maps to: `CodeGenerator` strategies, a caching [Proxy](../03-structural-patterns/07-proxy.md) over `UrlRepository`, and a sharded repository (`hash(code) % N`).

### 6.2 Unique ID Generator: Snowflake-style, thread-safe, clock-injected

```python
import threading, time

class Snowflake:
    """64-bit id = 41 bits ms since epoch | 10 bits worker | 12 bits sequence."""
    EPOCH_MS = 1_600_000_000_000
    def __init__(self, worker_id: int, clock_ms=lambda: int(time.time() * 1000)):
        assert 0 <= worker_id < 1024
        self.worker, self.clock = worker_id, clock_ms
        self.last_ms, self.seq, self.lock = -1, 0, threading.Lock()
    def next_id(self) -> int:
        with self.lock:
            now = self.clock()
            if now < self.last_ms: raise RuntimeError("clock moved backwards")   # or wait / use logical clock
            if now == self.last_ms:
                self.seq = (self.seq + 1) & 0xFFF
                if self.seq == 0:                                                # 4096 ids this ms: wait next ms
                    while now <= self.last_ms: now = self.clock()
            else: self.seq = 0
            self.last_ms = now
            return ((now - self.EPOCH_MS) << 22) | (self.worker << 12) | self.seq

if __name__ == "__main__":
    g = Snowflake(worker_id=7)
    ids = []
    ts = [threading.Thread(target=lambda: ids.extend(g.next_id() for _ in range(2000))) for _ in range(4)]
    [t.start() for t in ts]; [t.join() for t in ts]
    print(len(ids), "ids; unique:", len(set(ids)) == len(ids), "| sample:", ids[0])
    assert len(set(ids)) == 8000
```

Interview extras: [why Snowflake over UUID](../../HLD/12-distributed-systems-advanced/05-distributed-locking-and-id-generation.md) (sortable, compact), what happens on clock skew (reject/wait), worker-id assignment (config/ZooKeeper).

## 7. Interview Q&A

1. **The interviewer says "now implement the part you just drew". How do you pick which part?** — The one with the most business logic and concurrency risk (matching, seat holding, rate limiting, order book), not storage. State your choice and why.
2. **How do you derive interfaces from an HLD diagram?** — Each box that has behaviour becomes an interface with 1–3 methods; each arrow becomes a method call (sync) or an event (async); each datastore becomes a repository.
3. **Where do queues from the HLD show up in LLD?** — As producer/consumer boundaries: a `Command`/message class, a bounded queue, workers, ack/retry policy, and idempotent handlers ([queue snippets](01-roadmap-to-lld-map.md#12-asynchronism-and-idempotent-operations)).
4. **Where does sharding show up in LLD?** — A `Partitioner`/`Router` strategy that maps a key to a node, partition key as a first-class field on entities, and operations designed to be single-partition.
5. **How do you handle consistency decisions at class level?** — Strong consistency: single-writer aggregate, lock or compare-and-set on version; eventual: publish domain events and update read models. Name which operations need which.
6. **Which three HLD case studies give the best LLD practice?** — Rate limiter ([18](../06-lld-problems/18-rate-limiter.md)), notification system ([24](../06-lld-problems/24-notification-system.md)), ticket booking ([26](../06-lld-problems/26-movie-ticket-booking.md)): they combine Strategy, State, Observer and concurrency.
7. **How do you scale an LLD design verbally to HLD?** — Identify the stateful classes, state the partition key, make the services stateless, move in-memory maps behind interfaces to Redis/DB, add queues at async boundaries ([HLD bridge guide](../01-foundations/07-lld-vs-hld-and-api-design.md)).
8. **What should you *not* design at LLD level?** — Consensus protocols, replication internals, network topologies; give the interface (`LeaderElector`, `ReplicaSet`) and discuss trade-offs verbally.

**Interviewer's lens:** 🟢 moves cleanly between levels, keeps interfaces stable when scaling out, and calls out the partition key and idempotency early. 🔴 treats HLD and LLD as unrelated, or re-draws the whole system instead of zooming in.

## 8. Cheat sheet

- **Zoom target** = most logic + concurrency risk. **Interfaces first.** **Variants → Strategy/Adapter.** **Lifecycles → State.** **Async → Command + queue.**
- HLD cache → eviction Strategy + write policy; HLD LB → pool + selection Strategy; HLD queue → ack/retry/DLQ + idempotent consumers; HLD scheduler → heap + worker pool + leader.
- Booking/allocation problems = State + atomic check-and-set + hold expiry; payment problems = idempotency + ledger + saga.
- Always say the **partition key** and **what must be atomic**.

## 9. Further reading

- Repo: [HLD case studies index](../../HLD/13-case-studies/README.md), [LLD problems index](../06-lld-problems/README.md), [Roadmap → LLD map](01-roadmap-to-lld-map.md), [Pattern × problem matrix](03-pattern-to-problem-matrix.md).
- [awesome-low-level-design](https://github.com/ashishps1/awesome-low-level-design), [system-design-primer](https://github.com/donnemartin/system-design-primer).
