# Design a Notification System (Push, SMS, Email, In-App)

> **Difficulty:** Medium · **Frequently reported at:** Amazon, Uber, Airbnb, Meta, LinkedIn, Pinterest, Microsoft, Atlassian (very common in product-company loops; *System Design Interview Vol. 1* chapter; often combined with "design a scheduler") · **Time budget:** 45 min
> **Roadmap topics exercised:** [Message queues](../07-asynchronism/01-message-queues.md) · [Pub/Sub](../07-asynchronism/06-publish-subscribe.md) · [Task queues & background jobs](../07-asynchronism/02-task-queues-and-background-jobs.md) · [Idempotent operations](../07-asynchronism/04-idempotent-operations.md) · [Back pressure](../07-asynchronism/03-back-pressure.md) · [Retry / circuit breaker](../11-reliability-resiliency-security/02-resiliency-patterns.md) · [Rate limiting](03-rate-limiter.md)
> **LLD companion:** [Notification System (class design: Strategy, Observer, Factory)](../../LLD/06-lld-problems/24-notification-system.md) · related: [Pub/Sub LLD](../../LLD/06-lld-problems/17-pub-sub-system.md) · [Distributed job scheduler](24-distributed-job-scheduler.md)

## 1. Problem statement & clarifying questions

> "Design a service that lets internal teams send notifications (mobile push, SMS, email, in-app/web push) to users, reliably and at scale, honouring user preferences."

This is a **platform** problem: dozens of product teams call it; users get annoyed (or sue) if notifications duplicate, arrive at 3 a.m., ignore opt-outs, or arrive late (an OTP 5 minutes late is a failure). The hard parts are **reliability with unreliable third parties** (APNs, FCM, carriers, ESPs), **fan-out** for campaigns, **idempotency/dedupe**, **priority isolation** (a promo blast must not delay OTPs), and **throttling** to protect both users and providers.

| Group | Question | Assumption |
|---|---|---|
| Channels | Which? | **Mobile push (iOS APNs / Android FCM), SMS, email, in-app (WebSocket/inbox)**; web push as extension |
| Types | Transactional (OTP, receipts), engagement (likes, messages), marketing/bulk? | All three, with different SLAs |
| Scale | Notifications/day? Peak? | **500 M/day** average (≈ 5.8 K/s); **campaign bursts of 50 M in 10 min ≈ 83 K/s** |
| Latency | Targets? | OTP/critical: p99 **< 5 s** end to end; engagement: < 30 s; marketing: minutes–hours |
| Delivery | Guarantee? | **At-least-once** to the provider with **dedupe** → effectively-once for users; best-effort final delivery (device offline) |
| Preferences | Opt-out, quiet hours, frequency caps? | Yes: per user, per channel, per category; legal opt-out (STOP, unsubscribe) must be honoured |
| Personalisation | Templates + localisation? | Yes: templates with variables, locales, A/B variants |
| Scheduling | Send later, recurring, timezone-aware? | Yes (scheduled & "local 9 a.m." sends) |
| Analytics | Delivery/open/click tracking? | Yes: status per notification; aggregated dashboards |
| Tenancy | Multi-team, multi-app? | Yes: API keys, quotas per tenant |
| Compliance | GDPR/CAN-SPAM/TCPA/DLT (India)? | Yes — consent log, unsubscribe link, sender registration |

## 2. Requirements

**Functional**
1. Send a notification to a user/segment via one or more channels using a template.
2. Respect preferences, quiet hours, frequency caps, channel fallback (push → SMS for OTP).
3. Priority classes; scheduled/delayed sends; cancellation.
4. Track status: `queued → sent → delivered → opened/clicked | failed | suppressed`.
5. Device/token management (register, rotate, expire invalid tokens).
6. Bulk campaigns to segments (millions of users).
7. Webhooks/callbacks and a delivery-status API.

**Non-functional**
- **Availability** 99.99 % for ingestion (accept and durably queue) — never lose a notification once acked.
- **Latency isolation**: critical class unaffected by bulk traffic.
- **Scalability**: 100 K+/s bursts; horizontal workers; elastic.
- **Reliability**: retries with backoff, DLQ, provider failover; idempotent sends.
- **Fairness / protection**: per-tenant quotas, per-user caps, per-provider rate limits.
- **Observability**: end-to-end tracing, delivery funnels, alerting on provider degradation.
- **Security/privacy**: tokens/PII encrypted; consent audit; no sensitive payloads in push preview unless allowed.

## 3. Capacity estimation

**Traffic**
- 500 M/day ÷ 86 400 ≈ **5 800/s** average; peak (organic evening) ×3 ≈ **17 K/s**; **campaign burst 83 K/s** for 10 min.
- Channel mix (assume): push 60 % (300 M), email 25 % (125 M), in-app 10 % (50 M), SMS 5 % (25 M).
- **Provider throughput check**: 83 K/s pushes → FCM/APNs support high rates over many HTTP/2 connections (APNs ~ thousands of concurrent streams per connection; FCM HTTP v1 up to ~ hundreds of thousands/min per project by default, quotas adjustable) → need **a pool of connections & workers**: if each worker sustains 500–1 000 sends/s, 83 K/s needs ~100–170 push workers during peak (autoscale).
- **SMS**: 25 M/day ≈ 290/s; carriers/aggregators (Twilio, Infobip) enforce per-sender throughput (e.g. 1–100 msg/s per long code/short code/sender ID; higher with registered routes) → need many senders & multi-vendor. At ~$0.005–0.08/SMS (varies a lot by country) 25 M/day = **$125 K–2 M/day** — cost, not QPS, is the SMS bottleneck → route OTP/critical to SMS, everything else to push/email.
- **Email**: 125 M/day ≈ 1 450/s; ESP (SES/SendGrid) limits + IP warm-up and reputation; ≈ 10–50 KB each ≈ 25–70 MB/s at peak ... fine.

**Storage**
- Notification record (id, tenant, user, template, channel, status timeline, provider id, timestamps) ≈ **500 B**. 500 M/day × 500 B = **250 GB/day** ≈ **91 TB/year**; keep hot 30 days (7.5 TB) in a wide-column store, archive older in object storage (Parquet) for analytics/compliance (e.g. 1–7 years by regulation).
- **Device-token table**: 300 M users × avg 2.5 devices × 300 B (token 160 B + metadata) ≈ **225 GB** — fits in a sharded KV store.
- **Preference table**: 300 M users × ~200 B = 60 GB (cacheable in Redis in part).
- **Template store**: thousands, tiny; cached in memory.
- **Dedupe/idempotency keys**: 500 M/day × 24–72 h × ~50 B = 25–75 GB in Redis/Dynamo TTL.
- **Event log (Kafka)**: 500 M × ~1 KB × 3 stages ≈ 1.5 TB/day; retain 3–7 days → ~10 TB across brokers with RF 3 = 30 TB.

**Queues sizing** — burst 50 M messages queued if workers are throttled by providers: 50 M × 1 KB = 50 GB — trivial for Kafka; the *drain time* is what matters (50 M ÷ 20 K/s sustained to provider ≈ **42 min** — so a campaign "at 9:00 sharp" to 50 M users is physically impossible without provider capacity planning → spread over a window (§7.4)).

## 4. API design

```http
POST /v1/notifications
Authorization: Bearer <tenant-api-key>
Idempotency-Key: 9c1f4d52-...                  # REQUIRED for safe client retries (stored 24–72 h)
Content-Type: application/json

{
  "recipient": { "user_id": "u_123" },           # or { "segment_id": "seg_abc" } / { "email": "...", "phone": "+91..." }
  "category": "order_update",                    # drives preference & compliance rules
  "priority": "high",                            # critical | high | normal | bulk
  "channels": ["push", "sms"],                   # ordered preference / fallback chain
  "template_id": "order_shipped_v3",
  "data": { "order_id": "O-991", "eta": "2026-12-01" },
  "locale": "en-IN",
  "schedule_at": null,                           # or ISO timestamp; "respect_quiet_hours": true
  "ttl_seconds": 3600,                           # drop if not deliverable by then (OTP: 120)
  "dedupe_key": "order_shipped:O-991"           # business-level dedupe (same event twice => one notification)
}

202 Accepted   { "notification_id": "n_01HV...", "status": "queued" }
400 invalid template/data | 401/403 | 409 duplicate idempotency key with different body | 429 tenant quota exceeded
```

```http
POST /v1/campaigns                     { name, segment_id, template_id, channels, window: {start,end,tz}, throttle_per_sec }  -> 202 {campaign_id}
POST /v1/campaigns/{id}/pause|resume|cancel
GET  /v1/notifications/{id}            -> { status, channel_attempts: [{channel, provider, state, error, ts}], ... }
GET  /v1/users/{id}/inbox?cursor=...   # in-app notification center
PUT  /v1/users/{id}/preferences        { channels: {push:true,sms:false,email:true}, categories: {marketing:false}, quiet_hours: {start:"22:00",end:"08:00",tz:"Asia/Kolkata"} }
POST /v1/devices                       { user_id, platform: "ios|android|web", token, app_version, locale }   # upsert; DELETE on logout
POST /v1/webhooks/provider/{name}      # inbound delivery receipts/bounces/complaints (SES SNS, Twilio status callback)
```

- **202 Accepted** semantics: we durably enqueued; delivery is asynchronous. Never block callers on provider latency.
- **Callbacks** to tenants via signed webhooks with retries.

## 5. Data model

| Entity | Store | Partition / key | Notes |
|---|---|---|---|
| `notification` + `attempt` log | Cassandra/DynamoDB (wide-column) | PK `(user_id, bucket_month)`, CK `created_at DESC, notification_id` — plus lookup by `notification_id` via GSI/secondary table | Per-user history & inbox; TTL 30–90 d hot |
| `idempotency_keys` | Redis/DynamoDB w/ TTL | `(tenant, idempotency_key)` | SETNX semantic; stores response + body hash |
| `device_token` | KV store (DynamoDB/Cassandra) | `user_id` → list of `(device_id, platform, token, last_seen, app_version, status)`; reverse index `token → user_id` | Token hygiene: remove on APNs `410 Unregistered`/FCM `UNREGISTERED` |
| `user_preference` | SQL/KV + Redis cache | `user_id` | Channels, categories, quiet hours, timezone, locale, frequency caps |
| `consent_log` | Append-only (SQL/Kafka→lake) | `user_id` | Legal evidence: opt-in/out timestamp, source, IP |
| `template` | SQL (versioned) + cache | `template_id, version, locale` | Variables schema; approval workflow; i18n |
| `campaign` | SQL | `campaign_id` | State machine (draft/scheduled/running/paused/done) + counters |
| `suppression_list` | KV / Bloom + store | `(channel, address_hash)` | Hard bounces, spam complaints, STOP replies |
| Analytics events | Kafka → lake (Parquet) / ClickHouse | `tenant, day` | Funnels, opens/clicks, latency, provider SLA |

```text
notification(
  user_id, bucket, created_at, notification_id PK,
  tenant_id, category, priority, template_id, locale, payload_json,
  state ENUM(queued, scheduled, rendering, sent, delivered, opened, clicked, failed, suppressed, expired),
  channel_attempts LIST<{channel, provider, attempt_no, provider_msg_id, state, error_code, ts}>,
  ttl_at, dedupe_key
)
```
SQL vs NoSQL: access patterns are key-based and write-heavy with huge volume and TTL → wide-column/KV; keep **preferences/templates/campaigns** in SQL (relational, low volume, transactional edits). See [SQL vs NoSQL](../05-databases/01-sql-vs-nosql.md).

## 6. High-level architecture

```mermaid
flowchart LR
    SVC["Producer services / Campaign UI"] -->|"POST /notifications (idempotent)"| GW["API Gateway + auth + tenant rate limit"]
    GW --> ING["Ingestion service (validate, dedupe, persist)"]
    ING --> IDEM[("Idempotency store (Redis/Dynamo TTL)")]
    ING --> K1[["Kafka: notifications.raw (partition by user_id)"]]
    K1 --> ORCH["Orchestrator: expand recipients, check prefs, caps, quiet hours, choose channels"]
    ORCH --> PREF[("Preference + suppression + consent store (Redis cache + DB)")]
    ORCH --> TPL["Template renderer (i18n, variables)"]
    ORCH --> SCHED[("Delay scheduler: timing wheel / DB / SQS delay")]
    SCHED --> ORCH
    ORCH --> QC[["Queue: critical"]]
    ORCH --> QH[["Queue: high"]]
    ORCH --> QB[["Queue: bulk"]]
    QC --> PW["Push workers (APNs / FCM)"]
    QH --> PW
    QB --> PW
    QC --> SW["SMS workers (multi-vendor)"]
    QH --> EW["Email workers (ESPs)"]
    QB --> EW
    ORCH --> IA["In-app writer + WebSocket gateway"]
    PW --> APNS(("APNs")) 
    PW --> FCM(("FCM"))
    SW --> TW(("Twilio / carriers"))
    EW --> SES(("SES / SendGrid"))
    APNS -.->|"receipts / feedback"| CB["Provider callback handler"]
    TW -.-> CB
    SES -.-> CB
    CB --> STAT[("Status store (Cassandra)")]
    PW --> STAT
    PW -->|"fail / retry w/ backoff"| RQ[["Retry queues (delayed)"]]
    RQ --> PW
    RQ -->|"max attempts"| DLQ[["DLQ + alerts"]]
    STAT --> AN["Analytics pipeline (Kafka → lake/ClickHouse)"]
```

**Send path (transactional example)**
1. Producer calls API with `Idempotency-Key`; gateway authenticates, enforces tenant quota ([rate limiter](03-rate-limiter.md)).
2. Ingestion validates payload against template schema, `SETNX idempotency_key` (if exists → return the original response), writes a `queued` record, publishes to Kafka (`notifications.raw` partitioned by `user_id` for per-user ordering) and returns **202**.
3. Orchestrator consumes: loads preferences/suppression/consent (cached), applies **category rules** (critical bypasses marketing opt-out but never legal opt-out of SMS STOP), **quiet hours**, **frequency caps** (e.g. max 3 marketing/day), **dedupe** by `dedupe_key`; picks channels/fallback chain; renders the template (locale) into a channel payload.
4. Publishes channel-specific tasks to **priority-isolated queues** (critical/high/normal/bulk) per channel.
5. Channel workers fetch device tokens / email / phone, call the provider with timeouts & circuit breakers, record the attempt, and ack the queue message only after the attempt is recorded (at-least-once).
6. Provider callbacks (delivery receipts, bounces, token invalidation) update the status store and suppression lists; open/click events flow in via tracking pixel/redirect endpoints and app SDK events.

**Campaign path**: campaign service resolves a *segment* (query over user store/warehouse), streams user ids in chunks (e.g. 10 K) to Kafka at the configured throttle, orchestrator handles each as a normal notification with `priority=bulk`; supports pause/resume/cancel via a campaign state flag checked per chunk.

## 7. Deep dives

### 7.1 Reliability: at-least-once, idempotency and dedupe — "never lose, rarely duplicate"

- **Two kinds of dedupe**
  1. **Request idempotency** (`Idempotency-Key`): the *caller* retried the API → same notification id returned. Store `(tenant, key) → (request_hash, notification_id, response)` for 24–72 h; reject (409) if the same key arrives with a different body. See [idempotent operations](../07-asynchronism/04-idempotent-operations.md).
  2. **Business dedupe** (`dedupe_key`): the *event source* emitted twice (at-least-once producers, replays). Window (e.g. 24 h) per `(user, dedupe_key)`; implemented with Redis `SET key NX EX` or a conditional write.
- **At-least-once pipeline**: ack to queue only after durable state is written; on worker crash the message is redelivered. Each stage must be **idempotent**: before sending, `compare-and-set` the attempt record `(notification_id, channel, attempt_no) → SENDING` so a duplicate delivery of the same task is a no-op or resolved by provider-side idempotency headers (SES `Message-ID`, Twilio idempotency, FCM collapse keys / `apns-collapse-id`).
- **The unavoidable gap**: worker calls provider (success) then crashes before recording → redelivery → a second send. Mitigations: provider idempotency tokens where available; collapse keys so the device shows one; short window "sent-intent" record written *before* the call with a state machine; accept rare duplicates for non-critical, *prevent* for critical (e.g. payment alerts, use provider idempotency + dedupe on reconcile). True exactly-once to a third party is impossible — say so.
- **Outbox pattern** between the DB write and Kafka publish at ingestion (or write to Kafka as the source of truth) to avoid "saved but not enqueued" — see [CDC/outbox](../12-distributed-systems-advanced/06-gossip-quorum-crdt-and-cdc.md).
- **Retries**: exponential backoff + jitter, per-channel policy (push: 3 attempts over 5 min; SMS: provider failover after 2 attempts; email: up to 72 h for soft bounces), bounded by `ttl_seconds` (an OTP retried after 10 min is garbage — **expire** instead). Distinguish **retryable** (5xx, timeouts, 429 with `Retry-After`) from **permanent** (invalid token, hard bounce, unsubscribed) failures. Permanent → update token/suppression list, don't retry.
- **DLQ**: after max attempts or poison messages → dead-letter queue + alert + replay tooling; keep payload & failure reason ([message queues](../07-asynchronism/01-message-queues.md)).
- **Provider failover**: circuit breaker per provider/route (SMS Vendor A → B; email SES → SendGrid); health-based routing weights; shadow-test the secondary so it's warm. See [resiliency patterns](../11-reliability-resiliency-security/02-resiliency-patterns.md).

### 7.2 Priority isolation, throttling and back pressure

- **Separate queues (and worker pools) per priority** (critical / high / normal / bulk) and per channel. Workers consume critical first with *reserved capacity* (e.g. 30 % of workers are critical-only) so a 50 M-message campaign cannot starve OTPs (**head-of-line blocking** is the #1 failure of naive designs that use one queue).
- **Weighted fair consumption** among tenants (per-tenant sub-queues or token buckets) so one noisy team can't monopolise bulk capacity.
- **Outbound rate limiting** matching provider limits: per-APNs-connection concurrency, per-FCM project quota, per-SMS-sender TPS, per-ESP-IP warm-up schedule. Use token buckets in the worker layer (central Redis or local share) — [rate limiter design](03-rate-limiter.md).
- **Per-user protection** ("notification fatigue"): frequency caps (e.g. ≤ 5 pushes/day non-critical, ≤ 1 marketing email/day), batching/digesting ("5 new likes" instead of 5 pushes), **collapsing** with replaceable notification ids, and quiet hours in the user's timezone.
- **Back pressure**: bounded in-flight per worker; when downstream queue depth/latency exceeds thresholds, orchestrator slows campaign chunk emission (pull-based), API returns 429 for bulk class or applies **load shedding of the lowest priority** ([back pressure](../07-asynchronism/03-back-pressure.md)). Autoscale workers on *queue lag per priority*, not CPU.
- **Capacity maths for campaigns**: 50 M pushes at 20 K/s = 42 min; to hit "within 10 min" you need ~83 K/s — requires pre-agreed provider quotas, many connections and enough workers. Schedule by **time-zone waves** (9 a.m. local) to flatten the load naturally.

### 7.3 Channel-specific integration details

| Channel | How | Gotchas |
|---|---|---|
| **iOS push (APNs)** | HTTP/2 to `api.push.apple.com`; token-based (JWT, `.p8` key) auth; payload ≤ 4 KB; headers `apns-priority` (10 immediate / 5 power-saving), `apns-expiration`, `apns-collapse-id`, `apns-topic` | Persistent multiplexed connections (don't reconnect per send); `410 Unregistered` → delete token; rate-limited per connection; silent pushes throttled |
| **Android push (FCM)** | FCM HTTP v1 API with OAuth2 service-account tokens; message types: notification vs data; `priority: high/normal`, `ttl`, `collapse_key` | Quotas per project; token refresh/invalidations (`UNREGISTERED`); doze mode defers normal priority; topic sends for broadcast |
| **Web push** | VAPID + Push API via browser push services | Encryption required (RFC 8291); user permission; 404/410 → remove subscription |
| **SMS** | Aggregator APIs (Twilio, Vonage, MSG91…) or direct SMPP to carriers; sender ID/short code/10DLC registration; DLR callbacks | Costs; regulatory registration (TRAI DLT in India, 10DLC in US); 160 GSM-7 / 70 UCS-2 chars per segment; STOP handling; route quality varies → multi-vendor with fallback; **never** SMS marketing without consent |
| **Email** | ESP API/SMTP (SES, SendGrid, Mailgun); DKIM/SPF/DMARC; dedicated IPs with warm-up; bounce/complaint webhooks; `List-Unsubscribe` header (one-click) | Reputation is shared state: high complaint rate ( > 0.1 %) → blocked; separate transactional vs marketing IP pools/subdomains; render HTML+text parts |
| **In-app / WebSocket** | Persist to inbox store; if user online push over WS/SSE; else badge counts on next open | Ordering, unread counts, mark-as-read, sync across devices ([real-time comms](../03-networking-dns-cdn/05-realtime-communication.md)) |

**Device-token hygiene**: tokens rotate/expire; on each app launch the SDK upserts the token; on provider "unregistered" feedback, delete; keep `last_seen` and prune > 60 days; one user → many devices: send to all active (or only the most recent for noisy categories).

### 7.4 Scheduling, templating, preferences & compliance

- **Scheduling / delayed sends**: options — (a) a **delay queue** (SQS delay ≤ 15 min; RabbitMQ TTL+DLX; Redis ZSET scored by `due_ts` polled by a leader), (b) a **timing wheel/hashed hierarchical wheel** in memory backed by DB partition scan (`WHERE due_ts < now+1m` on a time-bucketed table), (c) workflow engine (Temporal/Cadence/Step Functions) for per-user journeys. For millions of future sends use time-bucketed partitions `(due_minute)` and a scheduler per shard that moves due items to the live queue (see [distributed job scheduler](24-distributed-job-scheduler.md)).
- **Timezone-aware** ("9 a.m. local"): store user tz; compute `due_ts` per user; campaign service releases waves per timezone.
- **Quiet hours & frequency caps**: at orchestrator, *defer* (re-schedule to window start) rather than drop, unless category is critical or ttl expires.
- **Templates**: versioned, parameterised (Handlebars/Jinja), localised by `locale`, validated against a **data schema** at API time (fail fast with 400), pre-rendered per channel; approvals for marketing content; A/B variants by experiment bucket. Rendering is CPU-cheap → render in orchestrator or at the worker just-in-time (keeps queue payload small, allows late data binding).
- **Preferences/consent**: central service with Redis cache (TTL + invalidation on change). Rules precedence: *legal suppression > user preference > category defaults > tenant default*. Keep immutable **consent log** for audits. One-click unsubscribe must be effective immediately (propagate through cache invalidation + suppression list).
- **Segment targeting at scale**: precomputed segments materialised in the warehouse/feature store; stream user ids to Kafka in chunks; avoid loading 50 M ids in memory.

### 7.5 Tracking, observability and data stores at scale

- **Funnel**: `accepted → rendered → handed to provider → provider-accepted → delivered (device ack/DLR) → opened → clicked`. Push "delivered" is not always available (APNs gives no delivery receipts; FCM has limited delivery data) → rely on SDK-reported `received/opened` events; email opens via tracking pixel (privacy changes: Apple MPP inflates opens) and clicks via redirect links (`/r/{token}`) that log then 302 to target ([URL shortener](01-url-shortener.md) mechanics).
- **Metrics/SLOs**: enqueue-to-handoff latency by priority (p50/p99), provider error rates, queue lag, retry rate, DLQ depth, invalid-token ratio, unsubscribe/complaint rates, cost per channel. Alert on SLO burn ([monitoring](../09-monitoring/03-instrumentation-visualization-alerts.md)).
- **Tracing**: propagate `notification_id`/`trace_id` through queues; sampling; status API reads from the status store for support teams ("why didn't I get my OTP?").
- **Storage scaling**: status store partitioned by `user_id` (even), TTL for retention; large analytics offloaded to the lake via Kafka so the OLTP store isn't queried for reports.
- **Reconciliation job**: sweep for notifications stuck in `queued/sending` longer than SLA and re-drive or fail them (protects against lost messages).

## 8. Scaling, bottlenecks & failure modes

| Concern | What breaks | Mitigation |
|---|---|---|
| **Campaign burst** (50 M) | Queue grows, providers throttle, OTPs delayed | Priority queues + reserved capacity, throttled chunk emission, provider quota planning, time-zone waves |
| **Provider outage** (FCM/Twilio/SES down) | Failures/timeouts, retry storms | Circuit breaker, backoff + jitter, multi-vendor failover (SMS/email), park messages in delayed queue within TTL, status page integration |
| **Poison messages** | Worker crash loop | Per-message attempt cap, DLQ, schema validation at ingest |
| **Hot user** (celebrity group chat) | One partition hot | Partition by `notification_id` for sends (not by user) once ordering isn't needed; dedupe/caps per user; digesting |
| **Duplicate sends** | User annoyance, double charges | Idempotency keys, dedupe window, collapse keys, state machine claims |
| **Stale tokens** | Wasted calls, provider penalties | Process feedback, prune; validate on app open |
| **Timezone/DST bugs** | Messages at 3 a.m. | Store IANA tz; test DST transitions; quiet hours enforced at send time not schedule time |
| **Preference cache stale** | Sending after opt-out (legal risk) | Write-through invalidation, short TTL (≤ 60 s), final suppression check at worker for marketing |
| **Kafka/queue outage** | Ingestion stalls | Multi-AZ clusters; API falls back to a local durable spool/secondary queue; clients retry with idempotency |
| **Template errors** | Wrong content broadcast | Preview/test sends, staged rollout (1 % → 100 %), kill switch per campaign/template |
| **10× scale** (5 B/day) | Fan-out & storage | More Kafka partitions, sharded stores, regional deployments (APNs/FCM latency), push providers connection pooling, move analytics fully async |

**Regional deployment**: ingest in the nearest region, route to the region where the user's data resides (GDPR data residency), replicate suppression/consent globally (they are compliance-critical, small, and must be read-your-writes).

## 9. Trade-offs & alternatives

| Decision | Chosen | Alternative | When alternative is better |
|---|---|---|---|
| Queue | Kafka (durable log, partition ordering, replay) for core + per-priority work queues | SQS/RabbitMQ only | Smaller scale; need delay queues/per-message ack simplicity |
| Delivery semantic | At-least-once + dedupe | At-most-once | Marketing where duplicates are worse than loss |
| Rendering | At orchestrator (late binding) | At producer | Producer owns copy fully (rare) |
| Fan-out | Orchestrator expands segments in chunks | Provider topics/broadcast (FCM topics) | Same message to a huge audience, no personalisation, no per-user rules |
| Scheduler | DB buckets + workers / Temporal | Cron/Quartz | Small scale |
| Status store | Cassandra/Dynamo | SQL | < 50 M/day; need ad-hoc joins |
| Build vs buy | Build core orchestration, buy delivery (APNs/FCM/Twilio/SES) | Buy platform (OneSignal, Braze, Courier, SNS) | Small teams; lacking compliance/ops capacity |
| Single vs per-channel services | Per-channel workers behind common contract | Monolith sender | Early stage |

## 10. Follow-up questions (with answers)

1. **How do you guarantee an OTP isn't delayed behind a marketing blast?** Separate priority queues with reserved worker capacity, separate provider routes/IP pools/sender IDs, weighted consumption, and TTL on OTPs; bulk is throttled at emission. Monitor critical-queue lag with a tight alert.
2. **How do you prevent duplicate notifications?** `Idempotency-Key` on the API, business `dedupe_key` windows, idempotent state transitions per `(notification, channel, attempt)`, provider collapse keys, and reconciliation. Be honest that exactly-once to third parties is impossible; minimise windows and prefer dedupe on the receiving side.
3. **What happens when APNs/FCM/Twilio is down?** Circuit breaker opens; retries with backoff+jitter within TTL; fallback to another vendor/channel (push → SMS for critical); messages parked in delay queue; alerts; once healthy, drain by priority respecting quotas.
4. **How do you handle opt-outs and quiet hours?** Central preference/consent/suppression service evaluated in the orchestrator and re-checked at send for marketing; quiet hours defer to the next window in user timezone; legal opt-outs (unsubscribe/STOP) override everything and propagate immediately.
5. **How do you send to 50 M users?** Campaign service streams user ids from a precomputed segment in chunks into Kafka with a throttle, handling pause/resume; workers autoscale on lag; waves by timezone; provider quotas pre-arranged; per-tenant fairness.
6. **How do you store and update device tokens?** Upsert on app start; reverse index token→user to dedupe tokens moving between accounts; delete on provider-unregistered signals; prune stale; per-platform metadata (app version) for capability targeting.
7. **At-least-once vs exactly-once?** Queues are at-least-once; make consumers idempotent. Business-level dedupe + provider idempotency gets "effectively once"; remaining duplicate window is tiny and documented.
8. **How do you design for scheduled notifications?** Time-bucketed schedule table + scheduler shards moving due entries into queues; or delay queues for short delays; leader election/locking so each bucket is processed once; idempotent enqueue.
9. **How do you track delivery and opens?** Provider callbacks (DLR, bounces), SDK events for push receipt/open, tracking pixel and redirect links for email, all into Kafka → status store + analytics; note platform privacy limits (no APNs delivery receipts, Apple MPP).
10. **How do you ensure ordering?** Usually unnecessary across notifications; where needed (chat messages) partition by `user_id`/conversation, or attach sequence numbers and let client reorder; collapse keys keep only the latest state.
11. **How would you rate-limit per user?** Frequency caps in Redis counters per `(user, category, window)` checked by orchestrator; digest/batch; priority bypass for critical.
12. **Pull vs push for in-app?** WebSocket/SSE push for online users, with an inbox API for sync; offline → mobile push → inbox on open. Unread counters stored per user; idempotent mark-read.
13. **What would you cache?** Preferences, templates, device tokens for hot users, suppression Bloom filter in front of DB; always with invalidation hooks for compliance-critical data.

## 11. Level calibration

| Level | Expected |
|---|---|
| **Mid** | Producer → queue → workers → third-party providers; separate channels; retries; stores preferences & templates; mentions at-least-once & dedupe; rough QPS. |
| **Senior** | Priority-isolated queues, idempotency design, provider rate limits & failover, device-token lifecycle, delayed/scheduled sends, DLQ & retries with TTL, preference/consent compliance, campaign fan-out with throttling, capacity maths for bursts, metrics/SLOs. |
| **Staff** | Platform thinking: multi-tenant quotas/fairness, regional/data-residency architecture, cost modelling by channel (SMS economics), deliverability/reputation management (IP warm-up, DMARC), regulatory (TCPA, DLT, GDPR) built into the pipeline, experimentation/journeys (Temporal), reconciliation and "lost notification" detection, kill switches and change management, build-vs-buy analysis. |

## 12. Pitfalls / red flags

- ❌ Calling providers synchronously in the request path (latency, failure coupling).
- ❌ One shared queue for all priorities (OTP stuck behind promos).
- ❌ Infinite or aggressive retries → retry storms and duplicates; no TTL on time-sensitive messages.
- ❌ Ignoring idempotency ("the queue is exactly once") or claiming exactly-once delivery.
- ❌ No preference/consent model, or caches that keep sending after unsubscribe.
- ❌ Forgetting token cleanup and provider feedback loops.
- ❌ Sending campaign at a single instant to everyone; no quota/throttle plan.
- ❌ Single-vendor SMS/email with no failover; single region ingestion.
- ❌ Treating notifications as fire-and-forget with no status tracking/reconciliation.
- ❌ Putting PII/sensitive data in push payloads or logs.

## 13. Roadmap concepts used (cross-links) & sources

**In this repo**
- [Message queues](../07-asynchronism/01-message-queues.md) · [Task queues](../07-asynchronism/02-task-queues-and-background-jobs.md) · [Back pressure](../07-asynchronism/03-back-pressure.md) · [Idempotent operations](../07-asynchronism/04-idempotent-operations.md) · [Kafka](../07-asynchronism/05-kafka-and-event-streaming.md) · [Pub/Sub](../07-asynchronism/06-publish-subscribe.md)
- [Messaging patterns (competing consumers, priority queue, QBLL)](../10-cloud-design-patterns/03-messaging-patterns.md) · [Resiliency patterns](../11-reliability-resiliency-security/02-resiliency-patterns.md) · [Security patterns](../11-reliability-resiliency-security/03-security-patterns.md)
- [Real-time communication (WebSocket, SSE, webhooks)](../03-networking-dns-cdn/05-realtime-communication.md) · [SQL vs NoSQL](../05-databases/01-sql-vs-nosql.md) · [Redis & caching](../06-caching/04-redis-and-distributed-caching.md)
- Case studies: [Rate limiter](03-rate-limiter.md) · [Distributed job scheduler](24-distributed-job-scheduler.md) · [Chat system](11-chat-system-whatsapp.md) · [News feed](10-news-feed-twitter.md)
- **LLD:** [Notification System](../../LLD/06-lld-problems/24-notification-system.md) · [Pub/Sub](../../LLD/06-lld-problems/17-pub-sub-system.md)

**External**
- [Apple — Sending notification requests to APNs](https://developer.apple.com/documentation/usernotifications/sending-notification-requests-to-apns)
- [Firebase Cloud Messaging — documentation (HTTP v1, message priority, TTL)](https://firebase.google.com/docs/cloud-messaging)
- [Amazon SES — Developer Guide (sending, bounces & complaints, reputation)](https://docs.aws.amazon.com/ses/latest/dg/Welcome.html)
- [Twilio — Programmable Messaging docs (delivery callbacks, throughput)](https://www.twilio.com/docs/messaging)
- [RFC 8030 — Generic Event Delivery Using HTTP Push (Web Push)](https://www.rfc-editor.org/rfc/rfc8030) · [RFC 8058 — One-Click Unsubscribe](https://www.rfc-editor.org/rfc/rfc8058)
- [Slack Engineering — Scaling Slack's Job Queue](https://slack.engineering/scaling-slacks-job-queue/)
- [Temporal documentation — durable workflows for scheduled journeys](https://docs.temporal.io/)
- [ByteByteGo system-design-101](https://github.com/ByteByteGoHq/system-design-101) · [system-design-primer](https://github.com/donnemartin/system-design-primer)
