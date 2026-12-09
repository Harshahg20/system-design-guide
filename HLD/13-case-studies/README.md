# HLD Case Studies

Thirty-seven end-to-end **high-level design** walkthroughs, each following the same 13-section template: clarifying questions → requirements → capacity maths → API → data model → architecture (Mermaid) → 2–4 deep dives → failure modes → trade-offs → 8–14 follow-ups **with answers** → level calibration (mid / senior / staff) → pitfalls → cross-links and real sources. Read them after the concept modules ([foundations](../01-foundations/README.md) through [distributed systems](../12-distributed-systems-advanced/README.md)); every case study links back to the concept files it exercises.

> **How to use a case study:** read §1–3 first, close the file and try to design for 30 minutes on paper, then compare your design with §6–7, finally drill §10 (follow-ups) and §11 (calibration) aloud as if the interviewer were in the room.

## 1. All case studies

Difficulty: 🟢 Easy–Medium · 🟡 Medium–Hard · 🔴 Hard. Time = realistic interview budget.

| # | Case study | Difficulty | Key concepts exercised | Time |
|---|---|---|---|---|
| 01 | [URL Shortener](./01-url-shortener.md) | 🟢 Easy–Medium | ID generation (base62, counters), read-heavy caching, 301 vs 302, sharding, analytics | 45 min |
| 02 | [Pastebin](./02-pastebin.md) | 🟢 Easy–Medium | Object storage + metadata split, key generation service, TTL/expiry, CDN | 45 min |
| 03 | [Rate Limiter](./03-rate-limiter.md) | 🟡 Medium | Token bucket / sliding window, Redis Lua atomicity, distributed counters, fail-open vs fail-closed | 45 min |
| 04 | [Distributed Key-Value Store](./04-distributed-key-value-store.md) | 🔴 Hard | Consistent hashing, quorum, vector clocks, hinted handoff, gossip, LSM | 45–60 min |
| 05 | [Distributed Cache](./05-distributed-cache.md) | 🟡 Medium–Hard | Eviction, consistent hashing, hot keys, stampede, replication, invalidation | 45 min |
| 06 | [Unique ID Generator](./06-unique-id-generator.md) | 🟡 Medium | Snowflake, clock skew, ticket servers, UUID/ULID, k-sortable IDs | 30–45 min |
| 07 | [Web Crawler](./07-web-crawler.md) | 🟡 Medium–Hard | URL frontier, politeness, dedupe (Bloom, SimHash), DNS cache, distributed crawling | 45–60 min |
| 08 | [Autocomplete / Typeahead](./08-autocomplete-typeahead.md) | 🟡 Medium | Trie, top-K per prefix, offline build vs online update, caching, sharding by prefix | 45 min |
| 09 | [Notification System](./09-notification-system.md) | 🟡 Medium | Queues, fan-out, retries/DLQ, idempotency, templating, rate limits, provider failover | 45 min |
| 10 | [News Feed / Twitter](./10-news-feed-twitter.md) | 🔴 Hard | Fan-out on write vs read, hybrid for celebrities, timeline cache, ranking | 45–60 min |
| 11 | [Chat System (WhatsApp)](./11-chat-system-whatsapp.md) | 🔴 Hard | WebSockets, message ordering, delivery receipts, presence, offline sync, group fan-out | 45–60 min |
| 12 | [Instagram](./12-instagram-photo-sharing.md) | 🟡 Medium–Hard | Media pipeline, object store + CDN, feed generation, sharding by user | 45–60 min |
| 13 | [Video Streaming (YouTube/Netflix)](./13-video-streaming-youtube-netflix.md) | 🔴 Hard | Transcoding DAG, adaptive bitrate (HLS/DASH), CDN, upload pipeline, recommendations | 45 min |
| 14 | [Ride Sharing (Uber)](./14-ride-sharing-uber.md) | 🔴 Hard | Geospatial index (geohash/S2/H3), matching, location streams, ETA, surge | 45 min |
| 15 | [Proximity Service (Yelp)](./15-proximity-service-yelp.md) | 🟡 Medium | Geohash vs quadtree vs S2, read-heavy index, sharding by geography | 45 min |
| 16 | [Google Maps](./16-google-maps.md) | 🔴 Hard | Map tiles, graph routing (Dijkstra/A\*/contraction hierarchies), ETA, traffic ingestion | 45 min |
| 17 | [Dropbox / Google Drive](./17-dropbox-google-drive.md) | 🔴 Hard | Chunking, dedupe, delta sync, metadata service, conflict resolution, notifications | 45 min |
| 18 | [Google Docs (Collaborative Editing)](./18-google-docs-collaborative-editing.md) | 🔴 Hard | OT vs CRDT, WebSockets, operation log, presence, snapshots | 45 min |
| 19 | [Ticket Booking (BookMyShow)](./19-ticket-booking-bookmyshow.md) | 🔴 Hard | Seat holds, double-booking prevention, locking, waiting room, payments | 45 min |
| 20 | [Payment System](./20-payment-system.md) | 🔴 Hard | Idempotency, double-entry ledger, PSP integration, reconciliation, saga | 45 min |
| 21 | [Digital Wallet / UPI](./21-digital-wallet-upi.md) | 🔴 Hard | Ledger, atomic transfers, 2PC vs saga, fraud checks, regulatory/audit | 45 min |
| 22 | [E-Commerce (Amazon)](./22-ecommerce-amazon.md) | 🔴 Hard | Catalog + search, cart, inventory reservation, checkout saga, order state machine | 45 min |
| 23 | [Distributed Message Queue (Kafka)](./23-distributed-message-queue-kafka.md) | 🔴 Hard | Partitioned log, replication/ISR, consumer groups, offsets, delivery semantics | 45 min |
| 24 | [Distributed Job Scheduler](./24-distributed-job-scheduler.md) | 🔴 Hard | Timing wheels, leases, leader election, at-least-once execution, retries, DAGs | 45 min |
| 25 | [Distributed Lock Service](./25-distributed-lock-service.md) | 🔴 Hard | Consensus (Raft/ZAB), leases, fencing tokens, sessions, watches | 45 min |
| 26 | [Metrics, Logging & Monitoring](./26-metrics-logging-monitoring-system.md) | 🔴 Hard | TSDB internals, ingestion pipeline, downsampling, cardinality, alerting, burn rates | 45 min |
| 27 | [Search Engine](./27-search-engine.md) | 🔴 Hard | Inverted index, doc-vs-term sharding, BM25/PageRank, multi-stage ranking, tail latency | 45 min |
| 28 | [Leaderboard](./28-leaderboard.md) | 🟡 Medium | Redis sorted sets, sharded/approximate rank, time-window boards, hot keys | 45 min |
| 29 | [Hotel Booking (Airbnb)](./29-hotel-booking-airbnb.md) | 🔴 Hard | Per-date inventory, locking/overbooking, search with availability, payment saga | 45 min |
| 30 | [Top-K / Trending](./30-top-k-trending.md) | 🟡 Medium–Hard | Count-Min Sketch + heap, sliding windows, Flink, Lambda vs Kappa | 45 min |
| 31 | [Load Balancer](./31-load-balancer.md) | 🟡 Medium–Hard | L4 vs L7, consistent hashing/Maglev, health checks, draining, VRRP/ECMP/anycast | 45 min |
| 32 | [Content Delivery Network](./32-content-delivery-network.md) | 🔴 Hard | PoPs, anycast/GeoDNS, cache hierarchy, purge, TLS at the edge | 45 min |
| 33 | [Object Storage (S3)](./33-object-storage-s3.md) | 🔴 Hard | Erasure coding vs replication, metadata vs data path, 11-nines math, multipart, consistency | 45 min |
| 34 | [Stock Exchange](./34-stock-exchange.md) | 🔴 Hard | Matching engine, order-book structures, sequencer, determinism, low latency, market data | 45–60 min |
| 35 | [Video Conferencing (Zoom)](./35-video-conferencing-zoom.md) | 🔴 Hard | SFU vs MCU vs P2P, WebRTC/ICE, simulcast, jitter buffers, cascading | 45 min |
| 36 | [Ad Click Aggregation](./36-ad-click-aggregation.md) | 🔴 Hard | Exactly-once stream aggregation, windowing, late events, Lambda/Kappa, fraud/dedupe | 45–60 min |
| 37 | [Code Deployment (CI/CD)](./37-code-deployment-cicd.md) | 🔴 Hard | Build DAG & caches, artifact store, canary/blue-green/rolling, rollback, feature flags | 45 min |

## 2. Which problems to do first (suggested order)

Work in **layers**: each tier introduces building blocks reused by the next.

| Tier | Goal | Do these (in order) | Why this order |
|---|---|---|---|
| **0. Warm-up** | Learn the template, estimation and the read-heavy playbook | [01 URL shortener](./01-url-shortener.md) → [02 Pastebin](./02-pastebin.md) → [06 Unique IDs](./06-unique-id-generator.md) → [03 Rate limiter](./03-rate-limiter.md) | Small scope; teaches caching, ID generation, sharding, Redis atomics |
| **1. Core building blocks** | Learn the infrastructure primitives interviewers assume | [05 Distributed cache](./05-distributed-cache.md) → [04 Key-value store](./04-distributed-key-value-store.md) → [23 Message queue](./23-distributed-message-queue-kafka.md) → [31 Load balancer](./31-load-balancer.md) → [32 CDN](./32-content-delivery-network.md) → [33 Object storage](./33-object-storage-s3.md) | Everything later composes these |
| **2. Classic product designs** | The "FAANG staples" | [10 News feed](./10-news-feed-twitter.md) → [11 Chat](./11-chat-system-whatsapp.md) → [09 Notifications](./09-notification-system.md) → [12 Instagram](./12-instagram-photo-sharing.md) → [13 Video streaming](./13-video-streaming-youtube-netflix.md) → [08 Autocomplete](./08-autocomplete-typeahead.md) | Fan-out, real-time delivery, media pipelines |
| **3. Geo & data-heavy** | Specialised indexes and pipelines | [15 Proximity](./15-proximity-service-yelp.md) → [14 Ride sharing](./14-ride-sharing-uber.md) → [16 Google Maps](./16-google-maps.md) → [07 Web crawler](./07-web-crawler.md) → [27 Search engine](./27-search-engine.md) → [28 Leaderboard](./28-leaderboard.md) → [30 Top-K](./30-top-k-trending.md) | Geo-indexing, inverted indexes, sketches, ranking |
| **4. Transactions & money** | Correctness under concurrency and failure | [19 Ticket booking](./19-ticket-booking-bookmyshow.md) → [29 Hotel booking](./29-hotel-booking-airbnb.md) → [20 Payment system](./20-payment-system.md) → [21 Wallet / UPI](./21-digital-wallet-upi.md) → [22 E-commerce](./22-ecommerce-amazon.md) | Idempotency, sagas, locking, ledgers |
| **5. Collaboration & sync** | Conflict resolution and real-time sync | [17 Dropbox](./17-dropbox-google-drive.md) → [18 Google Docs](./18-google-docs-collaborative-editing.md) → [35 Video conferencing](./35-video-conferencing-zoom.md) | CRDT/OT, chunking, WebRTC |
| **6. Streaming, infra & platform (senior/staff)** | Depth topics | [26 Metrics & monitoring](./26-metrics-logging-monitoring-system.md) → [36 Ad click aggregation](./36-ad-click-aggregation.md) → [24 Job scheduler](./24-distributed-job-scheduler.md) → [25 Lock service](./25-distributed-lock-service.md) → [37 CI/CD](./37-code-deployment-cicd.md) → [34 Stock exchange](./34-stock-exchange.md) | Exactly-once, consensus, deployment safety, ultra-low latency |

**Time-boxed paths**
- **One week before an interview (7 problems):** 01, 03, 10, 11, 13 or 14, 20, 23 (+ 04 for senior roles).
- **Infra/platform roles:** 04, 05, 23, 24, 25, 26, 31, 32, 33, 37.
- **Data/streaming roles:** 23, 26, 30, 36, 27, 07.
- **Fintech roles:** 20, 21, 29, 34, 19.

See also the repo-wide [interview prep](../../interview-prep/README.md) section for study plans and question banks.

## 3. Concept → case studies (reverse index)

Find where a concept is exercised **in depth** (bold = primary deep dive). Concept file links are to the module that teaches it.

| Concept (module file) | Case studies |
|---|---|
| **Back-of-envelope estimation** ([estimation](../01-foundations/05-back-of-envelope-estimation.md)) | All; especially **[01](./01-url-shortener.md)**, **[33](./33-object-storage-s3.md)**, **[35](./35-video-conferencing-zoom.md)**, [26](./26-metrics-logging-monitoring-system.md) |
| **Latency vs throughput** ([doc](../01-foundations/04-latency-vs-throughput.md)) | **[34](./34-stock-exchange.md)**, [27](./27-search-engine.md), [35](./35-video-conferencing-zoom.md), [31](./31-load-balancer.md) |
| **CAP / consistency / availability** ([CAP](../02-cap-consistency-availability/01-cap-theorem.md), [patterns](../02-cap-consistency-availability/03-consistency-patterns.md)) | **[04](./04-distributed-key-value-store.md)**, **[33](./33-object-storage-s3.md)**, [25](./25-distributed-lock-service.md), [34](./34-stock-exchange.md), [29](./29-hotel-booking-airbnb.md) |
| **Availability maths, failover** ([nines](../02-cap-consistency-availability/05-availability-in-numbers.md), [patterns](../02-cap-consistency-availability/04-availability-patterns.md)) | **[31](./31-load-balancer.md)**, **[33](./33-object-storage-s3.md)**, [34](./34-stock-exchange.md), [32](./32-content-delivery-network.md) |
| **DNS / GeoDNS / anycast** ([DNS](../03-networking-dns-cdn/01-domain-name-system.md)) | **[32](./32-content-delivery-network.md)**, [31](./31-load-balancer.md), [13](./13-video-streaming-youtube-netflix.md), [35](./35-video-conferencing-zoom.md) |
| **CDN** ([CDN](../03-networking-dns-cdn/02-content-delivery-networks.md)) | **[32](./32-content-delivery-network.md)**, [13](./13-video-streaming-youtube-netflix.md), [12](./12-instagram-photo-sharing.md), [02](./02-pastebin.md), [29](./29-hotel-booking-airbnb.md) |
| **HTTP/TCP/UDP/TLS** ([doc](../03-networking-dns-cdn/03-http-tcp-udp.md)) | **[31](./31-load-balancer.md)**, **[35](./35-video-conferencing-zoom.md)**, [32](./32-content-delivery-network.md) |
| **WebSockets / real-time / WebRTC** ([doc](../03-networking-dns-cdn/05-realtime-communication.md)) | **[11](./11-chat-system-whatsapp.md)**, **[35](./35-video-conferencing-zoom.md)**, [18](./18-google-docs-collaborative-editing.md), [14](./14-ride-sharing-uber.md), [34](./34-stock-exchange.md) |
| **Load balancing / algorithms / consistent hashing** ([LB](../04-load-balancing-and-app-layer/01-load-balancers.md), [algorithms](../04-load-balancing-and-app-layer/02-load-balancing-algorithms.md)) | **[31](./31-load-balancer.md)**, [04](./04-distributed-key-value-store.md), [05](./05-distributed-cache.md), [32](./32-content-delivery-network.md), [35](./35-video-conferencing-zoom.md) |
| **Service discovery / mesh / API gateway** ([discovery](../04-load-balancing-and-app-layer/04-microservices-and-service-discovery.md), [gateway](../04-load-balancing-and-app-layer/05-api-gateway.md)) | [31](./31-load-balancer.md), [37](./37-code-deployment-cicd.md), [22](./22-ecommerce-amazon.md), [09](./09-notification-system.md) |
| **SQL vs NoSQL / schema design** ([doc](../05-databases/01-sql-vs-nosql.md)) | **[29](./29-hotel-booking-airbnb.md)**, [19](./19-ticket-booking-bookmyshow.md), [20](./20-payment-system.md), [01](./01-url-shortener.md), [22](./22-ecommerce-amazon.md) |
| **NoSQL types, time-series, wide-column** ([doc](../05-databases/02-nosql-types.md)) | **[26](./26-metrics-logging-monitoring-system.md)**, [36](./36-ad-click-aggregation.md), [04](./04-distributed-key-value-store.md), [11](./11-chat-system-whatsapp.md) |
| **Replication** ([doc](../05-databases/03-replication.md)) | **[33](./33-object-storage-s3.md)**, [04](./04-distributed-key-value-store.md), [23](./23-distributed-message-queue-kafka.md), [34](./34-stock-exchange.md), [29](./29-hotel-booking-airbnb.md) |
| **Sharding / partitioning / hot shards** ([doc](../05-databases/04-sharding-and-partitioning.md)) | **[27](./27-search-engine.md)**, **[28](./28-leaderboard.md)**, **[33](./33-object-storage-s3.md)**, [26](./26-metrics-logging-monitoring-system.md), [01](./01-url-shortener.md), [10](./10-news-feed-twitter.md), [36](./36-ad-click-aggregation.md) |
| **Indexing / LSM / B-tree** ([doc](../05-databases/06-sql-tuning-and-indexing.md)) | **[27](./27-search-engine.md)**, [26](./26-metrics-logging-monitoring-system.md), [04](./04-distributed-key-value-store.md), [33](./33-object-storage-s3.md) |
| **Transactions, isolation, locking** ([doc](../05-databases/07-transactions-and-isolation.md)) | **[29](./29-hotel-booking-airbnb.md)**, **[19](./19-ticket-booking-bookmyshow.md)**, [20](./20-payment-system.md), [21](./21-digital-wallet-upi.md), [22](./22-ecommerce-amazon.md) |
| **Caching strategies / layers** ([layers](../06-caching/01-caching-fundamentals-and-layers.md), [strategies](../06-caching/02-caching-strategies.md)) | **[05](./05-distributed-cache.md)**, **[32](./32-content-delivery-network.md)**, [01](./01-url-shortener.md), [10](./10-news-feed-twitter.md), [27](./27-search-engine.md) |
| **Eviction, stampede, hot keys** ([doc](../06-caching/03-eviction-and-invalidation.md)) | **[05](./05-distributed-cache.md)**, **[32](./32-content-delivery-network.md)**, [28](./28-leaderboard.md), [26](./26-metrics-logging-monitoring-system.md) |
| **Redis (sorted sets, locks, rate limits)** ([doc](../06-caching/04-redis-and-distributed-caching.md)) | **[28](./28-leaderboard.md)**, **[03](./03-rate-limiter.md)**, [25](./25-distributed-lock-service.md), [30](./30-top-k-trending.md) |
| **Message queues / task queues** ([queues](../07-asynchronism/01-message-queues.md), [tasks](../07-asynchronism/02-task-queues-and-background-jobs.md)) | **[09](./09-notification-system.md)**, **[24](./24-distributed-job-scheduler.md)**, **[37](./37-code-deployment-cicd.md)**, [23](./23-distributed-message-queue-kafka.md) |
| **Kafka / event streaming** ([doc](../07-asynchronism/05-kafka-and-event-streaming.md)) | **[23](./23-distributed-message-queue-kafka.md)**, **[36](./36-ad-click-aggregation.md)**, **[30](./30-top-k-trending.md)**, [26](./26-metrics-logging-monitoring-system.md), [10](./10-news-feed-twitter.md) |
| **Back pressure / load shedding** ([doc](../07-asynchronism/03-back-pressure.md)) | **[26](./26-metrics-logging-monitoring-system.md)**, [30](./30-top-k-trending.md), [36](./36-ad-click-aggregation.md), [09](./09-notification-system.md) |
| **Idempotency / dedupe** ([doc](../07-asynchronism/04-idempotent-operations.md)) | **[20](./20-payment-system.md)**, **[29](./29-hotel-booking-airbnb.md)**, **[36](./36-ad-click-aggregation.md)**, [21](./21-digital-wallet-upi.md), [09](./09-notification-system.md), [28](./28-leaderboard.md) |
| **Pub/sub & fan-out** ([doc](../07-asynchronism/06-publish-subscribe.md)) | **[10](./10-news-feed-twitter.md)**, **[11](./11-chat-system-whatsapp.md)**, [34](./34-stock-exchange.md), [35](./35-video-conferencing-zoom.md) |
| **Performance anti-patterns** ([data/IO](../08-performance-antipatterns/01-data-and-io-antipatterns.md), [compute](../08-performance-antipatterns/02-compute-and-resource-antipatterns.md)) | [34](./34-stock-exchange.md), [31](./31-load-balancer.md) (retry storms), [37](./37-code-deployment-cicd.md) |
| **Monitoring, SLOs, alerting** ([monitoring](../09-monitoring/01-health-availability-performance-monitoring.md), [alerts](../09-monitoring/03-instrumentation-visualization-alerts.md)) | **[26](./26-metrics-logging-monitoring-system.md)**, **[37](./37-code-deployment-cicd.md)**, [31](./31-load-balancer.md) |
| **Cloud design patterns (CQRS, event sourcing, valet key, sidecar)** ([data](../10-cloud-design-patterns/02-data-management-patterns.md), [design](../10-cloud-design-patterns/01-design-and-implementation-patterns.md)) | **[34](./34-stock-exchange.md)**, [37](./37-code-deployment-cicd.md), [32](./32-content-delivery-network.md), [17](./17-dropbox-google-drive.md) |
| **Resiliency (retry, circuit breaker, bulkhead)** ([doc](../11-reliability-resiliency-security/02-resiliency-patterns.md)) | **[31](./31-load-balancer.md)**, [37](./37-code-deployment-cicd.md), [20](./20-payment-system.md), [22](./22-ecommerce-amazon.md) |
| **High availability / multi-region** ([doc](../11-reliability-resiliency-security/01-high-availability-patterns.md)) | **[32](./32-content-delivery-network.md)**, **[33](./33-object-storage-s3.md)**, [31](./31-load-balancer.md), [37](./37-code-deployment-cicd.md), [34](./34-stock-exchange.md) |
| **Security (authn/z, signed URLs, TLS)** ([doc](../11-reliability-resiliency-security/03-security-patterns.md)) | [32](./32-content-delivery-network.md), [33](./33-object-storage-s3.md), [37](./37-code-deployment-cicd.md), [20](./20-payment-system.md) |
| **Consensus (Paxos/Raft)** ([doc](../12-distributed-systems-advanced/01-consensus-paxos-raft.md)) | **[25](./25-distributed-lock-service.md)**, **[34](./34-stock-exchange.md)**, [33](./33-object-storage-s3.md), [24](./24-distributed-job-scheduler.md), [23](./23-distributed-message-queue-kafka.md) |
| **Sagas / 2PC / distributed transactions** ([doc](../12-distributed-systems-advanced/02-distributed-transactions-saga-2pc.md)) | **[20](./20-payment-system.md)**, **[21](./21-digital-wallet-upi.md)**, **[22](./22-ecommerce-amazon.md)**, **[29](./29-hotel-booking-airbnb.md)**, [19](./19-ticket-booking-bookmyshow.md) |
| **Time, clocks, ordering, event time** ([doc](../12-distributed-systems-advanced/03-time-clocks-and-ordering.md)) | **[36](./36-ad-click-aggregation.md)**, **[34](./34-stock-exchange.md)**, [06](./06-unique-id-generator.md), [18](./18-google-docs-collaborative-editing.md), [30](./30-top-k-trending.md) |
| **Probabilistic structures (Bloom, HLL, Count-Min, skip list, trie)** ([doc](../12-distributed-systems-advanced/04-probabilistic-data-structures.md)) | **[30](./30-top-k-trending.md)**, **[28](./28-leaderboard.md)**, [07](./07-web-crawler.md), [08](./08-autocomplete-typeahead.md), [36](./36-ad-click-aggregation.md), [27](./27-search-engine.md) |
| **Distributed locks & ID generation** ([doc](../12-distributed-systems-advanced/05-distributed-locking-and-id-generation.md)) | **[25](./25-distributed-lock-service.md)**, **[06](./06-unique-id-generator.md)**, [29](./29-hotel-booking-airbnb.md), [19](./19-ticket-booking-bookmyshow.md), [37](./37-code-deployment-cicd.md) |
| **Gossip, quorum, CRDT, CDC/outbox** ([doc](../12-distributed-systems-advanced/06-gossip-quorum-crdt-and-cdc.md)) | **[04](./04-distributed-key-value-store.md)**, **[18](./18-google-docs-collaborative-editing.md)**, [33](./33-object-storage-s3.md), [29](./29-hotel-booking-airbnb.md) |
| **Geospatial indexing** | **[15](./15-proximity-service-yelp.md)**, **[14](./14-ride-sharing-uber.md)**, **[16](./16-google-maps.md)**, [29](./29-hotel-booking-airbnb.md) |
| **Stream processing: windows, watermarks, Lambda/Kappa** | **[36](./36-ad-click-aggregation.md)**, **[30](./30-top-k-trending.md)**, [26](./26-metrics-logging-monitoring-system.md) |
| **Erasure coding / durability** | **[33](./33-object-storage-s3.md)**, [17](./17-dropbox-google-drive.md) |
| **Deployment strategies / rollback / feature flags** | **[37](./37-code-deployment-cicd.md)**, [31](./31-load-balancer.md) |
| **Media pipelines (transcoding, ABR, WebRTC)** | **[13](./13-video-streaming-youtube-netflix.md)**, **[35](./35-video-conferencing-zoom.md)**, [12](./12-instagram-photo-sharing.md) |
| **Search & ranking (inverted index, BM25, PageRank)** | **[27](./27-search-engine.md)**, [08](./08-autocomplete-typeahead.md), [07](./07-web-crawler.md), [29](./29-hotel-booking-airbnb.md) |

## 4. Interview "hot-spots" across the set

- **Estimation first:** every file shows arithmetic (QPS, peak, storage per year, bandwidth, cache size). Practise showing the *derivation*, not just the numbers.
- **Separate planes:** metadata vs data ([S3](./33-object-storage-s3.md), [Dropbox](./17-dropbox-google-drive.md)), control vs data plane ([load balancer](./31-load-balancer.md), [CI/CD](./37-code-deployment-cicd.md)), signaling vs media ([Zoom](./35-video-conferencing-zoom.md)).
- **Correctness under concurrency:** a single atomic conditional update or an event-sourced single writer beats distributed locks ([hotel](./29-hotel-booking-airbnb.md), [ticketing](./19-ticket-booking-bookmyshow.md), [exchange](./34-stock-exchange.md)).
- **Exactly-once is a lie you earn:** at-least-once delivery + idempotent effect ([ad clicks](./36-ad-click-aggregation.md), [payments](./20-payment-system.md), [notifications](./09-notification-system.md)).
- **Approximate beats exact when the product allows:** sketches, histograms, sampling ([top-K](./30-top-k-trending.md), [leaderboard](./28-leaderboard.md)).
- **Say how it fails:** every strong answer ends with failure modes, back pressure, and what breaks first at 10×.

## 5. Practice problems from the LLD side

Many HLD problems have an LLD counterpart that practises the class-level design of one component: [Rate limiter](../../LLD/06-lld-problems/18-rate-limiter.md) (↔ 03), [LRU cache](../../LLD/06-lld-problems/13-lru-cache.md) (↔ 05, 32), [Pub/sub](../../LLD/06-lld-problems/17-pub-sub-system.md) (↔ 09, 23), [Job scheduler](../../LLD/06-lld-problems/36-job-scheduler.md) (↔ 24, 37), [Notification system](../../LLD/06-lld-problems/24-notification-system.md) (↔ 09), [Hotel management](../../LLD/06-lld-problems/20-hotel-management.md) (↔ 29), [Movie ticket booking](../../LLD/06-lld-problems/26-movie-ticket-booking.md) (↔ 19), [Digital wallet](../../LLD/06-lld-problems/22-digital-wallet.md) (↔ 21), [Stock brokerage](../../LLD/06-lld-problems/30-stock-brokerage.md) (↔ 34), [In-memory file system](../../LLD/06-lld-problems/34-in-memory-file-system.md) (↔ 17, 33). The full mapping lives in [HLD → LLD bridge](../../LLD/07-topic-mapping/02-hld-to-lld-bridge.md).
