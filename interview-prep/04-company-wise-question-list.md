# Company-Wise Question List & Interview Emphasis

> **Level:** All levels · **Read time:** ~30 min · **Use it for:** tailoring the last 1–2 weeks of prep to a target company
> **Prerequisites:** [Interview framework](01-interview-framework.md) · **Companions:** [HLD bank](02-hld-question-bank.md), [LLD bank](03-lld-question-bank.md), [Interviewer's perspective](07-interviewer-perspective.md)

> ## ⚠️ Important disclaimer
> **Everything in this file is compiled from publicly available reports and general industry knowledge, and is *indicative, not authoritative*.** Companies change their interview formats and question pools constantly, rotate questions, and customise by team, level and interviewer. Public sources (LeetCode Discuss, Glassdoor, Blind, blogs, courses such as Grokking/ByteByteGo/Hello Interview) are self-reported, may be outdated, and can be wrong. **Nothing here is confirmed insider information, and no list guarantees you'll be asked any given problem.**
> Use this file to decide *which building blocks and mindsets to practise* — not to memorise answers. Always verify the current process with your recruiter, who will usually describe the format of each round.
>
> **Labels used:** **Reported** = appears repeatedly in public candidate reports / prep resources (still not guaranteed). **Likely** = inferred from the company's product domain or engineering blog topics; treat as a *practice suggestion*, not a claim that it has been asked.

## 1. TL;DR

- Most large companies ask **the same 20–30 core designs** (feed, chat, storage, URL shortener, rate limiter, payments, video, ride-sharing, search…); what changes is the **emphasis** and the **follow-up style**.
- **Amazon** → Leadership Principles + operational excellence + customer obsession in every round, including design. **Meta** → scale + product sense + speed. **Google** → depth in data structures/algorithms for the system (Spanner/Bigtable-style thinking) and clean abstractions. **Stripe** → API design, idempotency, correctness. **Uber** → geo + real-time + marketplace dynamics. **Netflix** → streaming, resilience, senior judgment. **Indian product companies (Flipkart, Swiggy, PhonePe…)** → machine-coding LLD *and* HLD with peak-traffic realism.
- **Prep strategy:** (1) master the [framework](01-interview-framework.md); (2) practise the company's top 6–8 problems *plus variants*; (3) read the company's engineering blog; (4) prepare behavioural stories aligned to their values.

## 2. Why this matters in interviews

Candidates often fail not on raw ability but on **misreading the company's rubric** — e.g., giving a Meta-style product-driven answer to an Amazon round that wants operational depth (alarms, deployment safety, failure isolation), or skipping API/correctness detail at Stripe. Knowing the emphasis lets you front-load the right signals.

## 3. How to read this file

For each company: **typical emphasis** (as commonly described), **commonly reported problems** (with links to the matching case study / LLD write-up / bank entry), and **prep tips**. Format of tables: `Problem · Type · Label · Where to practise`.

Coverage index: [Google](#google) · [Meta](#meta) · [Amazon](#amazon) · [Microsoft](#microsoft) · [Apple](#apple) · [Netflix](#netflix) · [Uber](#uber) · [Airbnb](#airbnb) · [Stripe](#stripe) · [Atlassian](#atlassian) · [Flipkart](#flipkart) · [Swiggy / Zomato](#swiggy--zomato) · [PhonePe / Paytm / Razorpay](#phonepe--paytm--razorpay) · [Goldman / JPMorgan / fintech & banks](#goldman--jpmorgan--fintech--banks) · [Startups](#startups)

## 4. Cross-company emphasis matrix (indicative)

| Company group | HLD weight | LLD / machine-coding | Distinctive emphasis | Behavioural / values |
|---|---|---|---|---|
| Google | High (senior+), sometimes none for juniors | Occasional OOD; coding rounds dominate | Data-structure depth, scalability from first principles, consistency (Spanner-style), clean abstractions | "Googleyness", leadership (senior+) |
| Meta | High (E5+), "product architecture" | Rare | Scale, product sense, speed, trade-offs, ranking/feeds | Behavioural round (conflict, impact) |
| Amazon | High (SDE-2/3+) and LLD for SDE-1/2 | **Common** (OOD) | Leadership Principles, operational excellence, ownership, cost, failure isolation | **Heavy — in every round** |
| Microsoft | Medium–High | **Common** (OOD, design patterns) | Pragmatic design, APIs, cloud/Azure-flavoured, collaboration | Growth mindset-type behaviours |
| Apple | Medium; team-specific | Team-specific | Quality/privacy/performance, on-device + cloud, product focus | Team-fit conversations |
| Netflix | High (senior-heavy hiring) | Rare | Streaming at scale, resilience/chaos, judgment, "context not control" | Culture-memo alignment |
| Uber | High | Occasional | Geo/real-time marketplace, reliability, consistency under failure | Impact/ownership |
| Airbnb | High | Occasional | Search/booking/payments correctness, marketplace trust | Core-values interview |
| Stripe | High + unusual practical rounds | Integration/"bug squash" style | **API design, idempotency, correctness, money movement** | Rigorous written/communication culture |
| Atlassian | Medium–High | **Common** (OOD) + pair-programming style | Multi-tenant SaaS, extensibility, collaboration products | **Values interview is significant** |
| Flipkart / Indian e-commerce | High | **Machine coding (very common)** | Peak sales (BBD), inventory, search, order pipeline | Hiring-manager round |
| Swiggy / Zomato | High | Machine coding common | Geo, dispatch, ETA, demand spikes | Ownership/bias for action |
| PhonePe / Paytm / Razorpay | High | Machine coding common | Payments correctness, UPI rails, ledger, reconciliation, idempotency | Ownership |
| Goldman / JPMorgan / banks | Medium | **Heavy OOD + concurrency** | Correctness, low latency, risk, auditability | Behavioural/stakeholder |
| Startups | Varies — often practical | Often take-home/pairing | Shipping speed, pragmatism, breadth | Culture/ownership |

---

## Google

**Typical emphasis (as commonly described):** structured problem decomposition; **depth** — interviewers frequently dig into *how a component actually works* (indexing, replication, consistency, data structures); scalability reasoning from first principles; comfort with Google-style infrastructure ideas (distributed storage, Bigtable/Spanner/Colossus-like thinking, consensus, large-scale batch/stream processing). Algorithms/coding rounds dominate for most levels; HLD rounds appear mainly for mid-senior and above. Staff+ candidates are expected to discuss evolution, operability and trade-offs across teams.

| Problem (commonly phrased) | Type | Label | Where to practise |
|---|---|---|---|
| Design YouTube / video streaming | HLD | Reported | [Video streaming](../HLD/13-case-studies/13-video-streaming-youtube-netflix.md) |
| Design Google Docs (collaborative editing) | HLD | Reported | [Google Docs](../HLD/13-case-studies/18-google-docs-collaborative-editing.md) |
| Design Google Maps / navigation | HLD | Reported | [Google Maps](../HLD/13-case-studies/16-google-maps.md) |
| Design search autocomplete / typeahead | HLD | Reported | [Typeahead](../HLD/13-case-studies/08-autocomplete-typeahead.md) |
| Design a web crawler / search engine | HLD | Reported | [Web crawler](../HLD/13-case-studies/07-web-crawler.md), [Search engine](../HLD/13-case-studies/27-search-engine.md) |
| Design a distributed key-value store / cache | HLD | Reported | [KV store](../HLD/13-case-studies/04-distributed-key-value-store.md), [Distributed cache](../HLD/13-case-studies/05-distributed-cache.md) |
| Design a distributed file system / blob storage (GFS/Colossus-like) | HLD | Likely (Google papers) | [S3](../HLD/13-case-studies/33-object-storage-s3.md), [Bank #8](02-hld-question-bank.md#a-storage--data-infrastructure) |
| Design a Spanner-like globally consistent DB | HLD | Likely | [Bank #13](02-hld-question-bank.md#a-storage--data-infrastructure), [consensus](../HLD/12-distributed-systems-advanced/01-consensus-paxos-raft.md) |
| Design a distributed job scheduler / cron | HLD | Likely | [Job scheduler](../HLD/13-case-studies/24-distributed-job-scheduler.md) |
| Design a rate limiter | HLD | Reported (general) | [Rate limiter](../HLD/13-case-studies/03-rate-limiter.md) |
| Design Google Photos / Drive | HLD | Likely | [Dropbox/Drive](../HLD/13-case-studies/17-dropbox-google-drive.md), [Bank #68](02-hld-question-bank.md#d-media--streaming) |
| Design top-K / trending queries | HLD | Reported (general) | [Top-K](../HLD/13-case-studies/30-top-k-trending.md) |
| Design an LRU/LFU cache (code) | LLD/coding | Reported | [LRU cache](../LLD/06-lld-problems/13-lru-cache.md), [LFU bank #67](03-lld-question-bank.md) |

**Prep tips**
- Be ready to **go one level below** any component you draw: *"how does the inverted index shard?"*, *"how does Raft elect a leader?"*, *"what's the on-disk layout?"* See [Consensus](../HLD/12-distributed-systems-advanced/01-consensus-paxos-raft.md), [Sharding](../HLD/05-databases/04-sharding-and-partitioning.md), [LSM vs B-tree](../HLD/05-databases/06-sql-tuning-and-indexing.md).
- Read the classic papers: [GFS](https://static.googleusercontent.com/media/research.google.com/en//archive/gfs-sosp2003.pdf), [Bigtable](https://static.googleusercontent.com/media/research.google.com/en//archive/bigtable-osdi06.pdf), [Spanner](https://static.googleusercontent.com/media/research.google.com/en//archive/spanner-osdi2012.pdf), [MapReduce](https://research.google.com/archive/mapreduce-osdi04.pdf), [Chubby](https://static.googleusercontent.com/media/research.google.com/en//archive/chubby-osdi06.pdf). Also the [Google SRE book](https://sre.google/sre-book/table-of-contents/).
- Show **quantitative reasoning** (QPS, storage, latency budgets) without prompting.

## Meta

**Typical emphasis (as commonly described):** designs at huge scale for *products* — news feed, messaging, social graph, media; interviewers value **product sense** (what should the system optimise for?), **speed and clarity**, a clear data model, and ranking/relevance thinking. Time is tight, so a crisp framework and fast estimation matter. ML-adjacent roles may get "ML system design" or ranking-focused variants.

| Problem | Type | Label | Where to practise |
|---|---|---|---|
| Design News Feed (Facebook/Instagram) | HLD | Reported | [News feed](../HLD/13-case-studies/10-news-feed-twitter.md) |
| Design Instagram / photo sharing | HLD | Reported | [Instagram](../HLD/13-case-studies/12-instagram-photo-sharing.md) |
| Design Messenger / WhatsApp chat | HLD | Reported | [Chat system](../HLD/13-case-studies/11-chat-system-whatsapp.md) |
| Design typeahead / search suggestions | HLD | Reported | [Typeahead](../HLD/13-case-studies/08-autocomplete-typeahead.md) |
| Design "Nearby Friends" / Yelp-like proximity | HLD | Reported | [Bank #80](02-hld-question-bank.md#e-geo--location), [Proximity](../HLD/13-case-studies/15-proximity-service-yelp.md) |
| Design Facebook social graph / friends-of-friends | HLD | Reported | [Bank #29](02-hld-question-bank.md#b-social--content) |
| Design a live video / live comments system | HLD | Reported | [Bank #65](02-hld-question-bank.md#d-media--streaming), [#75](02-hld-question-bank.md#d-media--streaming) |
| Design a notification system | HLD | Likely | [Notifications](../HLD/13-case-studies/09-notification-system.md) |
| Design a rate limiter / ad click aggregation | HLD | Likely | [Rate limiter](../HLD/13-case-studies/03-rate-limiter.md), [Ad clicks](../HLD/13-case-studies/36-ad-click-aggregation.md) |
| Design content moderation / spam detection | HLD / ML | Likely | [Bank #43](02-hld-question-bank.md#b-social--content), [#205](02-hld-question-bank.md#k-ml--ai-systems) |
| Design a recommendation / ranking system | ML design | Likely (ML roles) | [Bank #197](02-hld-question-bank.md#k-ml--ai-systems) |

**Prep tips**
- Practise **spoken speed**: 45 minutes goes fast — requirements in 5 min, full design by minute 18.
- Develop opinions on **fan-out, ranking, caching layers, and graph storage**; read Meta's [TAO paper](https://cs.uwaterloo.ca/~brecht/courses/854-Emerging-2014/readings/data-store/tao-facebook-distributed-datastore-atc-2013.pdf), [Scaling Memcache at Facebook](https://cs.uwaterloo.ca/~brecht/courses/854-Emerging-2014/readings/key-value/fb-memcached-nsdi-2013.pdf) and the [Meta engineering blog](https://engineering.fb.com/).
- Always tie decisions back to **user experience** ("freshness vs latency of the feed").

## Amazon

**Typical emphasis (as commonly described):** [**Leadership Principles**](https://www.amazon.jobs/content/en/our-workplace/leadership-principles) are assessed in *every* round, including technical ones (e.g., *Customer Obsession, Ownership, Dive Deep, Bias for Action, Insist on the Highest Standards, Frugality*). In design rounds expect **operational excellence**: monitoring/alarms, deployment safety, graceful degradation, capacity planning, cost-awareness, blast radius/cell-based isolation, and ownership ("who gets paged and what do they do?"). LLD/OOD is common for SDE-1/2; HLD for SDE-2/3 and above. The "Bar Raiser" round adds an independent evaluator.

| Problem | Type | Label | Where to practise |
|---|---|---|---|
| Design Amazon e-commerce (catalog, cart, checkout, orders) | HLD | Reported | [E-commerce](../HLD/13-case-studies/22-ecommerce-amazon.md) |
| Design a "recently viewed / frequently bought together" feature | HLD | Reported (classic list item) | [Bank #225](02-hld-question-bank.md#l-classics--miscellaneous) |
| Design a notification / email-SMS service | HLD | Likely | [Notifications](../HLD/13-case-studies/09-notification-system.md) |
| Design a distributed rate limiter / API throttling | HLD | Reported | [Rate limiter](../HLD/13-case-studies/03-rate-limiter.md) |
| Design a key-value store (Dynamo-style) | HLD | Likely (Dynamo origin) | [KV store](../HLD/13-case-studies/04-distributed-key-value-store.md) |
| Design S3-like object storage | HLD | Likely | [Object storage](../HLD/13-case-studies/33-object-storage-s3.md) |
| Design a job scheduler / workflow | HLD | Likely | [Job scheduler](../HLD/13-case-studies/24-distributed-job-scheduler.md), [Bank #140](02-hld-question-bank.md#g-infra--platform) |
| Design a delivery-tracking / logistics system | HLD | Likely | [Bank #84](02-hld-question-bank.md#e-geo--location), [#89](02-hld-question-bank.md#e-geo--location) |
| Design an inventory / order management system | HLD | Likely | [Bank #101](02-hld-question-bank.md#f-e-commerce--fintech), [#103](02-hld-question-bank.md#f-e-commerce--fintech) |
| Design Parking Lot / Amazon Locker | LLD | Reported | [Parking lot](../LLD/06-lld-problems/01-parking-lot.md), [Locker bank #58](03-lld-question-bank.md) |
| Design Library Management / ATM / Elevator / Vending machine | LLD | Reported | [Library](../LLD/06-lld-problems/16-library-management.md), [ATM](../LLD/06-lld-problems/14-atm.md), [Elevator](../LLD/06-lld-problems/15-elevator-system.md), [Vending](../LLD/06-lld-problems/02-vending-machine.md) |
| Design an LRU cache / hash map / logger | LLD | Reported | [LRU](../LLD/06-lld-problems/13-lru-cache.md), [HashMap](../LLD/06-lld-problems/12-hash-map.md), [Logging](../LLD/06-lld-problems/05-logging-framework.md) |
| Design a shopping cart | LLD | Likely | [Shopping cart](../LLD/06-lld-problems/29-online-shopping-cart.md) |

**Prep tips**
- Prepare **8–10 behavioural stories** mapped to the Principles (STAR format, with metrics) and *weave Principles into design talk* ("Insisting on highest standards, I'd add a canary stage and automatic rollback").
- For every design, add a **"operations" section**: dashboards, alarms (what thresholds?), runbooks, deployment (one-box → regional waves), throttling, DLQs, retries with jitter. See [monitoring](../HLD/09-monitoring/03-instrumentation-visualization-alerts.md) and [resiliency patterns](../HLD/11-reliability-resiliency-security/02-resiliency-patterns.md).
- Read the [Amazon Builders' Library](https://aws.amazon.com/builders-library/) (timeouts/retries/jitter, avoiding fallback, static stability, cell-based architecture) and the [Dynamo paper](https://www.allthingsdistributed.com/files/amazon-dynamo-sosp2007.pdf).
- **Frugality**: mention cost drivers (egress, storage tiers, over-provisioning).

## Microsoft

**Typical emphasis (as commonly described):** pragmatic, well-structured designs; clear **APIs and abstractions**; OOD with design patterns is common (including for experienced hires); awareness of enterprise/cloud concerns (multi-tenancy, security, compliance, Azure services). Collaboration and "growth mindset" show up in feedback.

| Problem | Type | Label | Where to practise |
|---|---|---|---|
| Design a URL shortener | HLD | Reported (general) | [URL shortener](../HLD/13-case-studies/01-url-shortener.md) |
| Design a chat / Teams-like messaging & video system | HLD | Likely (product domain) | [Chat](../HLD/13-case-studies/11-chat-system-whatsapp.md), [Zoom](../HLD/13-case-studies/35-video-conferencing-zoom.md), [Bank #49](02-hld-question-bank.md#c-messaging--communication) |
| Design OneDrive / file sync | HLD | Likely | [Dropbox/Drive](../HLD/13-case-studies/17-dropbox-google-drive.md) |
| Design a collaborative document editor (Office Online) | HLD | Likely | [Google Docs](../HLD/13-case-studies/18-google-docs-collaborative-editing.md) |
| Design a notification / email service (Outlook-like) | HLD | Likely | [Notifications](../HLD/13-case-studies/09-notification-system.md), [Bank #51](02-hld-question-bank.md#c-messaging--communication) |
| Design a distributed cache / KV store | HLD | Reported (general) | [Distributed cache](../HLD/13-case-studies/05-distributed-cache.md) |
| Design a multi-tenant SaaS platform / API gateway | HLD | Likely | [Bank #137](02-hld-question-bank.md#g-infra--platform), [#128](02-hld-question-bank.md#g-infra--platform) |
| Design a code-deployment / CI-CD system (Azure DevOps-like) | HLD | Likely | [CI/CD](../HLD/13-case-studies/37-code-deployment-cicd.md) |
| Design a Parking Lot / Library / ATM / Elevator | LLD | Reported (OOD staples) | [Parking lot](../LLD/06-lld-problems/01-parking-lot.md), [Library](../LLD/06-lld-problems/16-library-management.md), [ATM](../LLD/06-lld-problems/14-atm.md) |
| Design a text editor with undo / file system / spreadsheet | LLD | Likely | [Text editor](../LLD/06-lld-problems/35-text-editor-undo-redo.md), [File system](../LLD/06-lld-problems/34-in-memory-file-system.md), [Spreadsheet bank #77](03-lld-question-bank.md) |

**Prep tips:** practise class diagrams + patterns narratively; know REST API design well; be able to discuss identity (OAuth/OIDC, tenants) — see [security patterns](../HLD/11-reliability-resiliency-security/03-security-patterns.md); skim the [Engineering@Microsoft blog](https://devblogs.microsoft.com/engineering-at-microsoft/) and [Azure Architecture Center](https://learn.microsoft.com/azure/architecture/) patterns (much of this repo's cloud-patterns module mirrors them).

## Apple

**Typical emphasis (as commonly described):** highly **team-specific** — formats vary a lot between orgs (services, devices, OS, ML, retail systems). Common themes in public write-ups: product quality, **privacy and security by design**, performance/battery on-device, client–server sync, and reliability for services like iCloud, notifications, and media. Public engineering content is limited, so rely on fundamentals.

| Problem | Type | Label | Where to practise |
|---|---|---|---|
| Design a push-notification service (APNs-like) | HLD | Likely | [Notifications](../HLD/13-case-studies/09-notification-system.md), [Bank #53](02-hld-question-bank.md#c-messaging--communication) |
| Design iCloud-style sync / photo backup | HLD | Likely | [Dropbox/Drive](../HLD/13-case-studies/17-dropbox-google-drive.md), [Bank #68](02-hld-question-bank.md#d-media--streaming) |
| Design iMessage-like E2E-encrypted chat | HLD | Likely | [Chat](../HLD/13-case-studies/11-chat-system-whatsapp.md), [Bank #57](02-hld-question-bank.md#c-messaging--communication) |
| Design a music/video streaming service | HLD | Likely | [Video streaming](../HLD/13-case-studies/13-video-streaming-youtube-netflix.md), [Bank #64](02-hld-question-bank.md#d-media--streaming) |
| Design an App Store (catalog, search, downloads, payments) | HLD | Likely | [E-commerce](../HLD/13-case-studies/22-ecommerce-amazon.md), [Bank #142](02-hld-question-bank.md#g-infra--platform) |
| Design Find My / location tracking with privacy | HLD | Likely | [Bank #90](02-hld-question-bank.md#e-geo--location) |
| Design an on-device cache / LRU / thread-safe component | LLD | Likely | [LRU](../LLD/06-lld-problems/13-lru-cache.md), [concurrency problems](../LLD/05-concurrency/03-concurrency-problems.md) |

**Prep tips:** ask the recruiter which team and what the round covers; prepare **privacy-first** reasoning (data minimisation, E2E encryption, differential-privacy-style aggregate analytics); discuss offline-first behaviour and battery/network cost. See Apple's [Machine Learning Research](https://machinelearning.apple.com/) for ML-adjacent roles.

## Netflix

**Typical emphasis (as commonly described):** senior-heavy hiring; interviewers value **judgment, ownership and communication** over memorised patterns. Technical topics commonly associated with Netflix content: **video delivery** (encoding, CDN/Open Connect), **resilience** (chaos engineering, circuit breakers, bulkheads, fallbacks), **microservices at scale**, personalisation/recommendations, experimentation (A/B testing), and data platforms. Culture-fit questions reference the public [Netflix Culture Memo](https://jobs.netflix.com/culture).

| Problem | Type | Label | Where to practise |
|---|---|---|---|
| Design Netflix / video streaming (upload, encode, CDN, playback) | HLD | Reported | [Video streaming](../HLD/13-case-studies/13-video-streaming-youtube-netflix.md), [CDN](../HLD/13-case-studies/32-content-delivery-network.md) |
| Design a recommendation / personalisation system | HLD/ML | Reported | [Bank #197](02-hld-question-bank.md#k-ml--ai-systems) |
| Design a resilient API gateway with fallbacks | HLD | Likely | [API gateway](../HLD/04-load-balancing-and-app-layer/05-api-gateway.md), [Resiliency](../HLD/11-reliability-resiliency-security/02-resiliency-patterns.md) |
| Design an A/B experimentation platform | HLD | Likely | [Bank #141](02-hld-question-bank.md#g-infra--platform) |
| Design a rate limiter / throttling system | HLD | Likely | [Rate limiter](../HLD/13-case-studies/03-rate-limiter.md) |
| Design a metrics/observability platform | HLD | Likely | [Metrics](../HLD/13-case-studies/26-metrics-logging-monitoring-system.md) |
| Design a distributed workflow/orchestration engine | HLD | Likely (Conductor is public) | [Bank #140](02-hld-question-bank.md#g-infra--platform) |
| Design offline downloads with DRM | HLD | Likely | [Bank #71](02-hld-question-bank.md#d-media--streaming) |

**Prep tips:** be ready to discuss **failure modes of every dependency** (what if the recommendation service is down? → fallback to popular titles); read the [Netflix Tech Blog](https://netflixtechblog.com/) (video encoding, Open Connect, Hystrix/resilience, Conductor); explain *why* with business context.

## Uber

**Typical emphasis (as commonly described):** **geospatial** indexing, **real-time** location ingestion, marketplace matching, ETA/pricing, state machines for trips, consistency and **reliability under partial failure** (payments, dispatch). Interviews also probe data pipelines and multi-region design.

| Problem | Type | Label | Where to practise |
|---|---|---|---|
| Design Uber / ride-hailing | HLD | Reported | [Ride-sharing](../HLD/13-case-studies/14-ride-sharing-uber.md) |
| Design a proximity/nearby-drivers service | HLD | Reported | [Proximity](../HLD/13-case-studies/15-proximity-service-yelp.md) |
| Design surge/dynamic pricing | HLD | Likely | [Bank #86](02-hld-question-bank.md#e-geo--location) |
| Design ETA service | HLD | Likely | [Bank #82](02-hld-question-bank.md#e-geo--location), [Maps](../HLD/13-case-studies/16-google-maps.md) |
| Design Uber Eats / food delivery | HLD | Likely | [Bank #79](02-hld-question-bank.md#e-geo--location) |
| Design a payment system / wallet | HLD | Likely | [Payments](../HLD/13-case-studies/20-payment-system.md), [Wallet](../HLD/13-case-studies/21-digital-wallet-upi.md) |
| Design a rate limiter / API gateway | HLD | Likely | [Rate limiter](../HLD/13-case-studies/03-rate-limiter.md) |
| Design a notification system | HLD | Likely | [Notifications](../HLD/13-case-studies/09-notification-system.md) |
| Design a distributed job scheduler / cron | HLD | Likely | [Job scheduler](../HLD/13-case-studies/24-distributed-job-scheduler.md) |
| Design Ride-sharing (LLD) / Elevator / Parking | LLD | Likely | [Ride sharing](../LLD/06-lld-problems/27-ride-sharing.md), [Elevator](../LLD/06-lld-problems/15-elevator-system.md) |

**Prep tips:** know **geohash vs quadtree vs S2/H3** trade-offs; separate "latest location" (KV, TTL) from "history" (stream → TSDB); design the **trip state machine** with idempotent transitions; discuss dispatch under driver cancellation and network partitions. Read the [Uber Engineering blog](https://www.uber.com/blog/engineering/) (H3, Ringpop, Cadence/dispatch, Schemaless).

## Airbnb

**Typical emphasis (as commonly described):** two-sided **marketplace** concerns — search & ranking with availability, **booking correctness (no double booking)**, payments (public posts on idempotent payments), trust & safety, and data/experimentation culture. Core-values conversations are a distinct round.

| Problem | Type | Label | Where to practise |
|---|---|---|---|
| Design Airbnb / hotel booking | HLD | Reported | [Hotel booking](../HLD/13-case-studies/29-hotel-booking-airbnb.md) |
| Design a payment system with no double-charges | HLD | Reported (Airbnb's public blog) | [Payments](../HLD/13-case-studies/20-payment-system.md) |
| Design search with filters, availability & ranking | HLD | Likely | [Bank #173](02-hld-question-bank.md#i-search), [Proximity](../HLD/13-case-studies/15-proximity-service-yelp.md) |
| Design a messaging system between host/guest | HLD | Likely | [Chat](../HLD/13-case-studies/11-chat-system-whatsapp.md) |
| Design reviews & ratings | HLD | Likely | [Bank #114](02-hld-question-bank.md#f-e-commerce--fintech) |
| Design a notification / email system | HLD | Likely | [Notifications](../HLD/13-case-studies/09-notification-system.md) |
| Design an experimentation platform | HLD | Likely | [Bank #141](02-hld-question-bank.md#g-infra--platform) |
| Design Airbnb booking (LLD) / Hotel mgmt | LLD | Likely | [Hotel management](../LLD/06-lld-problems/20-hotel-management.md), [Airbnb LLD bank #57](03-lld-question-bank.md) |

**Prep tips:** read [Avoiding Double Payments in a Distributed Payments System](https://medium.com/airbnb-engineering/avoiding-double-payments-in-a-distributed-payments-system-2981f6b070bb) and the [Airbnb Engineering blog](https://medium.com/airbnb-engineering); prepare a clear **availability-calendar data model** and discuss search index vs booking DB consistency.

## Stripe

**Typical emphasis (as commonly described):** **API design**, **idempotency**, **correctness** with money (ledgers, reconciliation, exactly-once *effects*), reliability of webhooks, and clear written/verbal communication. Stripe is widely reported to include **practical, code-oriented rounds** (e.g., integration/"bug squash"-style exercises) in addition to design; check the current process with your recruiter. Design prompts often touch **payments infrastructure**, rate limiting, and developer experience.

| Problem | Type | Label | Where to practise |
|---|---|---|---|
| Design a payment system / payment API | HLD | Reported | [Payment system](../HLD/13-case-studies/20-payment-system.md), [Bank #111](02-hld-question-bank.md#f-e-commerce--fintech) |
| Design an idempotent API (keys, retries) | HLD/API | Reported | [Idempotent operations](../HLD/07-asynchronism/04-idempotent-operations.md) |
| Design a rate limiter (incl. per-key tiers) | HLD | Reported | [Rate limiter](../HLD/13-case-studies/03-rate-limiter.md), [Bank #149](02-hld-question-bank.md#g-infra--platform) |
| Design a webhook delivery system | HLD | Likely | [Bank #55](02-hld-question-bank.md#c-messaging--communication) |
| Design a double-entry ledger | HLD | Likely | [Bank #106](02-hld-question-bank.md#f-e-commerce--fintech) |
| Design subscription billing | HLD | Likely | [Bank #108](02-hld-question-bank.md#f-e-commerce--fintech) |
| Design payment reconciliation | HLD | Likely | [Bank #110](02-hld-question-bank.md#f-e-commerce--fintech) |
| Design fraud detection | HLD/ML | Likely | [Bank #107](02-hld-question-bank.md#f-e-commerce--fintech) |
| Design a digital wallet / transfers | HLD | Likely | [Wallet/UPI](../HLD/13-case-studies/21-digital-wallet-upi.md) |

**Prep tips:** read Stripe's [Designing robust and predictable APIs with idempotency](https://stripe.com/blog/idempotency) and [Payments APIs — the first 10 years](https://stripe.com/blog/payment-api-design); practise defining **resources, error models, pagination, versioning** precisely; reason about *what happens on timeouts with unknown outcome*; use integers for money; talk about **auditability** and reconciliation.

## Atlassian

**Typical emphasis (as commonly described):** collaboration/SaaS products (Jira, Confluence, Trello, Bitbucket), **multi-tenancy**, extensibility (plugins/marketplace), and clean **OOD** with patterns; coding/pair-programming style rounds are commonly reported. A **values-based interview** carries real weight — see [Atlassian values](https://www.atlassian.com/company/values) — and engineering culture content on [Atlassian Engineering](https://www.atlassian.com/engineering).

| Problem | Type | Label | Where to practise |
|---|---|---|---|
| Design Jira/issue tracker or Trello board (LLD) | LLD | Likely | [Task management](../LLD/06-lld-problems/07-task-management-system.md), [Jira bank #104](03-lld-question-bank.md) |
| Design a collaborative editor (Confluence) | HLD | Likely | [Google Docs](../HLD/13-case-studies/18-google-docs-collaborative-editing.md) |
| Design a notification system | HLD | Likely | [Notifications](../HLD/13-case-studies/09-notification-system.md) |
| Design a multi-tenant SaaS platform | HLD | Likely | [Bank #137](02-hld-question-bank.md#g-infra--platform) |
| Design a search system for enterprise content | HLD | Likely | [Bank #176](02-hld-question-bank.md#i-search) |
| Design a rate limiter / API gateway | HLD | Likely | [Rate limiter](../HLD/13-case-studies/03-rate-limiter.md) |
| Design a CI/CD pipeline (Bitbucket Pipelines) | HLD | Likely | [CI/CD](../HLD/13-case-studies/37-code-deployment-cicd.md) |
| Design logger / rate-limiter / LRU / pub-sub (OOD) | LLD | Likely | [Logging](../LLD/06-lld-problems/05-logging-framework.md), [Pub-sub](../LLD/06-lld-problems/17-pub-sub-system.md), [Rate limiter](../LLD/06-lld-problems/18-rate-limiter.md) |

**Prep tips:** prepare **values stories** (e.g., "open company, no bullshit", "build with heart and balance", "be the change you seek"); in OOD, show **extensibility** (plugins, custom workflows) and write clean runnable code.

## Flipkart

**Typical emphasis (as commonly described by candidates):** a **machine-coding round** (often 60–120 min, working code in an IDE, evaluated on design cleanliness, extensibility, and tests) is widely reported in Indian product-company loops, followed by HLD and hiring-manager conversations. Domain focus: **e-commerce at peak** (sale events like the Big Billion Days), inventory consistency, search & catalogue, order pipelines, logistics.

| Problem | Type | Label | Where to practise |
|---|---|---|---|
| Machine coding: Parking lot / Splitwise / Snake & Ladder / Cab booking / Library / Vending | LLD | Reported (India market) | [Parking](../LLD/06-lld-problems/01-parking-lot.md), [Splitwise](../LLD/06-lld-problems/23-splitwise.md), [Snake & Ladder](../LLD/06-lld-problems/04-snake-and-ladder.md), [Ride sharing](../LLD/06-lld-problems/27-ride-sharing.md) |
| Machine coding: LRU cache / in-memory KV / rate limiter / logger | LLD | Reported | [LRU](../LLD/06-lld-problems/13-lru-cache.md), [Rate limiter](../LLD/06-lld-problems/18-rate-limiter.md) |
| Machine coding: shopping cart / coupon engine / inventory | LLD | Likely | [Shopping cart](../LLD/06-lld-problems/29-online-shopping-cart.md), [Coupon bank #66](03-lld-question-bank.md) |
| Design Flipkart / e-commerce platform | HLD | Reported | [E-commerce](../HLD/13-case-studies/22-ecommerce-amazon.md) |
| Design a flash-sale / Big Billion Days system | HLD | Likely | [Bank #100](02-hld-question-bank.md#f-e-commerce--fintech), [Ticket booking](../HLD/13-case-studies/19-ticket-booking-bookmyshow.md) |
| Design product search & autocomplete | HLD | Likely | [Bank #173](02-hld-question-bank.md#i-search), [Typeahead](../HLD/13-case-studies/08-autocomplete-typeahead.md) |
| Design an inventory / order management system | HLD | Likely | [Bank #101](02-hld-question-bank.md#f-e-commerce--fintech), [#103](02-hld-question-bank.md#f-e-commerce--fintech) |
| Design a notification system | HLD | Likely | [Notifications](../HLD/13-case-studies/09-notification-system.md) |

**Prep tips:** practise **timed machine coding** (see [LLD framework](01-interview-framework.md#9-the-lld--ood-framework)): runnable `main`, tests, extensibility; for HLD, emphasise **inventory reservation + idempotent order saga**, caching of catalogue pages, and degraded modes for peak events.

## Swiggy / Zomato

**Typical emphasis (as commonly described):** **three-sided marketplace** (customers, restaurants, delivery partners), **dispatch/assignment & batching**, **ETA prediction**, geo-search, menu/inventory freshness, spiky demand (lunch/dinner/IPL nights), notifications, and payments. Machine-coding/LLD rounds are commonly reported in Indian loops. Public blog: [Swiggy Bytes](https://bytes.swiggy.com/).

| Problem | Type | Label | Where to practise |
|---|---|---|---|
| Design a food-delivery system | HLD | Reported | [Bank #79](02-hld-question-bank.md#e-geo--location), [Uber design](../HLD/13-case-studies/14-ride-sharing-uber.md) |
| Design delivery-partner assignment / batching | HLD | Likely | [Bank #81](02-hld-question-bank.md#e-geo--location), [#89](02-hld-question-bank.md#e-geo--location) |
| Design restaurant search / ranking / discovery | HLD | Likely | [Proximity](../HLD/13-case-studies/15-proximity-service-yelp.md), [Bank #173](02-hld-question-bank.md#i-search) |
| Design ETA / order-tracking service | HLD | Likely | [Bank #82](02-hld-question-bank.md#e-geo--location), [#84](02-hld-question-bank.md#e-geo--location) |
| Design a notification system (order updates) | HLD | Likely | [Notifications](../HLD/13-case-studies/09-notification-system.md) |
| Design a payment/wallet & refunds system | HLD | Likely | [Payments](../HLD/13-case-studies/20-payment-system.md), [Bank #116](02-hld-question-bank.md#f-e-commerce--fintech) |
| Design a coupon/offers engine | HLD | Likely | [Bank #104](02-hld-question-bank.md#f-e-commerce--fintech) |
| Machine coding: Food delivery / Splitwise / Parking lot / Elevator | LLD | Reported (India market) | [Food delivery](../LLD/06-lld-problems/28-food-delivery.md), [Splitwise](../LLD/06-lld-problems/23-splitwise.md), [Parking](../LLD/06-lld-problems/01-parking-lot.md) |

**Prep tips:** model the **order lifecycle as a saga** with timeouts and compensation; discuss **hot cells** (many orders in one area), kitchen prep-time variance, rider supply/demand balancing; show you can degrade gracefully at peak.

## PhonePe / Paytm / Razorpay

**Typical emphasis (as commonly described):** **payments correctness** — idempotency, double-entry ledgers, reconciliation, timeouts-with-unknown-outcome, retries, exactly-once *effects*; **UPI rails** (PSP ↔ NPCI ↔ banks; see the public [NPCI UPI overview](https://www.npci.org.in/what-we-do/upi/product-overview)); high availability and success-rate obsession; fraud/risk; merchant onboarding and settlements. Machine-coding rounds are commonly reported for Indian fintech/product companies.

| Problem | Type | Label | Where to practise |
|---|---|---|---|
| Design a UPI / digital wallet system | HLD | Reported | [Wallet/UPI](../HLD/13-case-studies/21-digital-wallet-upi.md) |
| Design a payment gateway / payment system | HLD | Reported | [Payment system](../HLD/13-case-studies/20-payment-system.md), [Bank #111](02-hld-question-bank.md#f-e-commerce--fintech) |
| Design a double-entry ledger / balance service | HLD | Likely | [Bank #106](02-hld-question-bank.md#f-e-commerce--fintech) |
| Design reconciliation & settlement | HLD | Likely | [Bank #110](02-hld-question-bank.md#f-e-commerce--fintech) |
| Design a webhook / callback delivery system | HLD | Likely | [Bank #55](02-hld-question-bank.md#c-messaging--communication) |
| Design a rate limiter / API platform for merchants | HLD | Likely | [Rate limiter](../HLD/13-case-studies/03-rate-limiter.md), [Bank #149](02-hld-question-bank.md#g-infra--platform) |
| Design fraud / risk scoring | HLD/ML | Likely | [Bank #107](02-hld-question-bank.md#f-e-commerce--fintech) |
| Design notification / SMS-OTP gateway | HLD | Likely | [Bank #52](02-hld-question-bank.md#c-messaging--communication) |
| Design a bill-payment / recharge system | HLD | Likely | [Payments](../HLD/13-case-studies/20-payment-system.md), [Saga & 2PC](../HLD/12-distributed-systems-advanced/02-distributed-transactions-saga-2pc.md) |
| Machine coding: Digital wallet / Splitwise / Rate limiter / Stock brokerage | LLD | Reported | [Digital wallet](../LLD/06-lld-problems/22-digital-wallet.md), [Splitwise](../LLD/06-lld-problems/23-splitwise.md), [Rate limiter](../LLD/06-lld-problems/18-rate-limiter.md), [Stock brokerage](../LLD/06-lld-problems/30-stock-brokerage.md) |

**Prep tips:** be fluent in **"what if the bank times out after debit?"** (status check/reversal flows, pending states, reconciliation); [idempotency](../HLD/07-asynchronism/04-idempotent-operations.md); [saga vs 2PC](../HLD/12-distributed-systems-advanced/02-distributed-transactions-saga-2pc.md); use **minor units** for money; talk about success-rate metrics and per-bank health routing.

## Goldman / JPMorgan / fintech & banks

**Typical emphasis (as commonly described):** more **OOD, concurrency, and correctness** than internet-scale HLD in many engineering roles (e.g., "Strats"/core engineering); **low latency**, risk/limits, trade lifecycle, audit trails, batch/end-of-day processing, resilience and disaster recovery, regulatory constraints. HLD rounds (when present) revolve around trading, payments, risk and data platforms.

| Problem | Type | Label | Where to practise |
|---|---|---|---|
| Design an order-matching engine / stock exchange | HLD/LLD | Likely | [Stock exchange](../HLD/13-case-studies/34-stock-exchange.md), [Order book bank #62](03-lld-question-bank.md) |
| Design an online brokerage / trading platform | HLD/LLD | Likely | [Bank #105](02-hld-question-bank.md#f-e-commerce--fintech), [Stock brokerage](../LLD/06-lld-problems/30-stock-brokerage.md) |
| Design a payments / money-transfer system | HLD | Likely | [Payment system](../HLD/13-case-studies/20-payment-system.md), [Bank #118](02-hld-question-bank.md#f-e-commerce--fintech) |
| Design a banking core / ledger | HLD | Likely | [Bank #119](02-hld-question-bank.md#f-e-commerce--fintech), [#106](02-hld-question-bank.md#f-e-commerce--fintech) |
| Design a real-time market-data distribution system | HLD | Likely | [Bank #185](02-hld-question-bank.md#j-real-time-systems) |
| Design risk/limit checks (pre-trade) | HLD | Likely | [Bank #105](02-hld-question-bank.md#f-e-commerce--fintech) |
| Design a thread-safe cache / bounded queue / rate limiter | LLD/concurrency | Reported (OOD+concurrency staples) | [LRU](../LLD/06-lld-problems/13-lru-cache.md), [Concurrency Q&A](03-lld-question-bank.md#6-concurrency-interview-questions-with-answers-27) |
| Design ATM / banking system / ledger classes | LLD | Likely | [ATM](../LLD/06-lld-problems/14-atm.md), [Banking bank #59](03-lld-question-bank.md), [Wallet](../LLD/06-lld-problems/22-digital-wallet.md) |
| Design a job scheduler / pub-sub / task manager | LLD | Likely | [Job scheduler](../LLD/06-lld-problems/36-job-scheduler.md), [Pub-sub](../LLD/06-lld-problems/17-pub-sub-system.md) |

**Prep tips:** know concurrency deeply (locks, deadlocks, memory model); practise **BigDecimal/decimal money**, audit logs, idempotency; discuss **determinism, replay, and single-writer designs** for matching engines; DR/RPO/RTO — see [availability in numbers](../HLD/02-cap-consistency-availability/05-availability-in-numbers.md).

## Startups

**Typical emphasis (as commonly described):** shipping speed, **pragmatic choices** (managed services, boring tech), breadth ("full-stack" thinking), and ability to design *for the current scale with a path to 10×*. Formats vary: take-homes, pair programming, "design our product", architecture reviews. Interviewers often are founders/senior ICs probing ownership.

| Problem | Type | Label | Where to practise |
|---|---|---|---|
| Design a URL shortener / pastebin / small-scale SaaS feature | HLD | Likely | [URL shortener](../HLD/13-case-studies/01-url-shortener.md), [Pastebin](../HLD/13-case-studies/02-pastebin.md) |
| Design notifications / email pipeline | HLD | Likely | [Notifications](../HLD/13-case-studies/09-notification-system.md), [Bank #61](02-hld-question-bank.md#c-messaging--communication) |
| Design a multi-tenant B2B SaaS (auth, billing, usage) | HLD | Likely | [Bank #137](02-hld-question-bank.md#g-infra--platform), [#145](02-hld-question-bank.md#g-infra--platform), [#108](02-hld-question-bank.md#f-e-commerce--fintech) |
| Design a chat/collab feature for our app | HLD | Likely | [Chat](../HLD/13-case-studies/11-chat-system-whatsapp.md), [Docs](../HLD/13-case-studies/18-google-docs-collaborative-editing.md) |
| Design an analytics/event-tracking pipeline | HLD | Likely | [Bank #160](02-hld-question-bank.md#h-data--analytics) |
| Build a RAG chatbot / AI feature into our product | HLD/ML | Likely (AI startups) | [Bank #194](02-hld-question-bank.md#k-ml--ai-systems), [#196](02-hld-question-bank.md#k-ml--ai-systems) |
| "Add feature X to our existing system" | Existing-system | Likely | [Framework §10](01-interview-framework.md#10-the-design-a-feature-in-an-existing-system-framework) |
| Small OOD / machine-coding task (rate limiter, scheduler, cart) | LLD | Likely | [Rate limiter](../LLD/06-lld-problems/18-rate-limiter.md), [Job scheduler](../LLD/06-lld-problems/36-job-scheduler.md) |

**Prep tips:** lead with **"what's the simplest thing that works at our scale?"** (a monolith + Postgres + Redis + queue is a legitimate answer), then show the scaling path; weigh **build vs buy/managed**; mention cost, team size, on-call burden and observability from day one.

---

## 5. How to research a *specific* company (workflow)

1. **Ask the recruiter** for the round formats and duration (e.g., "system design 45 min, whiteboard/Excalidraw").
2. **Skim recent interview reports** on LeetCode Discuss ([interview-experience](https://leetcode.com/discuss/interview-experience)), Glassdoor and Blind — note *themes*, discard anything older than ~2 years unless repeated.
3. **Read 3–5 engineering-blog posts** about the company's core systems; extract components & vocabulary.
4. **Pick 6–8 problems** from the tables above + 2 wildcards; do each under timed conditions.
5. **Write down the company's values / principles** and prepare 6–10 stories (or trade-off statements) mapped to them.
6. **Do 2 mocks** with someone who has interviewed there or at a peer company ([mock scripts](08-mock-interview-scripts.md) for the format).

## 6. Interview question bank (company-prep meta)

| # | Question | Level | Where it shows up | What a strong answer covers |
|---|---|---|---|---|
| 1 | "Why do you want to join us / why this team?" | All | Intro/behavioural | Product & engineering understanding (cite blog/papers), personal alignment |
| 2 | "Tell me about a time you made a design trade-off that you later regretted." | Senior | Behavioural-in-design | Honest context, options, outcome, learning, how you'd decide today |
| 3 | "How would you design X to run safely in production?" | Senior (esp. Amazon) | Operational excellence | Metrics/alarms, deployments, rollbacks, runbooks, capacity, cost |
| 4 | "Design this API." | Mid–Senior (esp. Stripe) | API round | Resources, idempotency, errors, pagination, versioning, auth |
| 5 | "How would you handle a surge of 10× traffic during an event?" | Senior (Flipkart/Swiggy/Hotstar-like) | Peak scenarios | Pre-scaling, rate limiting, queueing, degradation, caching |
| 6 | "What happens when the downstream service times out after a payment debit?" | Mid–Senior (fintech) | Failure modes | Unknown outcome, idempotency, status-check, reconciliation |
| 7 | "Tell me how you'd extend your design to a new region." | Staff | Follow-up | Data residency, replication, failover, latency, conflict handling |

## 7. Worked answers

### Q: "How should my answer to the same question ('Design a notification system') differ at Amazon vs Stripe vs Meta?"

**Model answer:** *Same core:* API → queue → channel workers (email/SMS/push) → provider adapters, with preferences, templating, retries and dedupe (see [Notifications](../HLD/13-case-studies/09-notification-system.md)). *Emphasis shift:*
- **Amazon:** operational excellence and customer obsession — DLQs and alarms on queue age, per-tenant throttling and blast-radius isolation (cells), idempotent sends, cost per million messages, a rollout strategy; tie to Principles (Ownership, Dive Deep).
- **Stripe:** treat it like **webhooks** — signed payloads, at-least-once with idempotency keys, ordering semantics, replay tooling, API versioning for event schemas, strong audit logs.
- **Meta:** product sense and scale — relevance ranking and notification fatigue control, fan-out for popular events, real-time delivery vs batching, experimentation on send-time and content.

**Follow-up:** *"What would you cut to hit 45 minutes?"* — Cut analytics and template editors; keep the delivery guarantees and failure handling because they carry the signal.

### Q: "You're told 'Flipkart does machine coding first'. How do you adapt your prep?"

**Model answer:** Do **timed 90-minute drills**: parse requirements → entities/relationships → code with interfaces and in-memory repositories → write a driver `main` with scenarios and a few unit tests → leave 10 minutes for extension. Practise ~12 problems from the [LLD bank](03-lld-question-bank.md) across shapes (booking, game, cache, scheduler, finance). Keep code runnable, readable, and extensible; discuss concurrency only after the happy path works.

## 8. Interviewer's perspective

- **Probing:** whether your *emphasis* matches what the role needs (ops-minded at Amazon, correctness-minded at Stripe, scale/product at Meta, depth at Google).
- 🟢 **Green flags:** references the company's real constraints; uses the right vocabulary without parroting; adapts to the interviewer's steer; shows alignment with values through concrete examples.
- 🔴 **Red flags:** "I memorised this from a blog about your company" (and can't go off-script); ignoring behavioural components; generic answers with zero company context.
- **Typical follow-up chain:** *"Why that design?" → "What would you change for our scale/constraints?" → "How would you run it on-call?" → "Tell me about a time you faced a similar problem."*

## 9. Cheat sheet

1. **Amazon:** LPs everywhere + ops excellence + cost. **Meta:** scale + product sense + speed. **Google:** depth + data structures + first principles.
2. **Stripe:** API design + idempotency + correctness. **Uber:** geo + real-time + state machines. **Netflix:** streaming + resilience + judgment.
3. **Indian product/fintech:** machine coding + peak traffic + payments correctness.
4. **Banks/trading:** concurrency + correctness + latency + audit.
5. **Startups:** pragmatic, simple-first, ownership.
6. **Lists are indicative**, not guarantees — practise *building blocks*.
7. Read the **company's engineering blog** — it is the best public signal of what they care about.

## 10. Further reading

- Public candidate reports: [LeetCode Discuss interview experiences](https://leetcode.com/discuss/interview-experience), [Glassdoor interviews](https://www.glassdoor.com/Interview/index.htm); prep communities/courses such as [Hello Interview](https://www.hellointerview.com/), [ByteByteGo](https://bytebytego.com/), and [awesome-system-design-resources](https://github.com/ashishps1/awesome-system-design-resources).
- Company blogs: [Meta](https://engineering.fb.com/) · [Netflix](https://netflixtechblog.com/) · [Uber](https://www.uber.com/blog/engineering/) · [Airbnb](https://medium.com/airbnb-engineering) · [Stripe](https://stripe.com/blog/engineering) · [Atlassian](https://www.atlassian.com/engineering) · [Microsoft](https://devblogs.microsoft.com/engineering-at-microsoft/) · [AWS Builders' Library](https://aws.amazon.com/builders-library/) · [Swiggy Bytes](https://bytes.swiggy.com/).
- This module: [Interviewer's perspective](07-interviewer-perspective.md) · [Mock scripts](08-mock-interview-scripts.md) · [Trade-offs cheatsheet](06-tradeoffs-cheatsheet.md).
