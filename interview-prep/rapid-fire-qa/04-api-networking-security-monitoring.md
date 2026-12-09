# Rapid-Fire Q&A 04 — API, Networking, Security, Monitoring & Cloud Patterns

> **Roadmap nodes:** HTTP · TCP · UDP · RPC · gRPC · REST · GraphQL · Realtime · Performance Antipatterns (Busy Database … No Caching) · Monitoring (Health, Availability, Performance, Security, Usage, Instrumentation, Visualization & Alerts) · Cloud Design Patterns · Security patterns (Federated Identity, Gatekeeper, Valet Key)
> **How to use:** cover the answer, say it aloud, then check. 🟢 basic · 🟡 intermediate · 🔴 advanced. Back to [index](./README.md).

---

## 1. HTTP, TCP, UDP

**Q1. 🟢 What happens when you type a URL and press Enter?**
Browser cache/HSTS check → DNS resolution → TCP handshake → TLS handshake → HTTP request (via CDN/LB/reverse proxy) → app + DB/cache → response → browser parses HTML, fetches sub-resources (render pipeline). Mention caching and connection reuse at each step.
Deep-dive: [../../HLD/03-networking-dns-cdn/03-http-tcp-udp.md](../../HLD/03-networking-dns-cdn/03-http-tcp-udp.md)

**Q2. 🟢 TCP vs UDP?**
TCP: connection-oriented, reliable, ordered, congestion/flow-controlled — web, DBs, file transfer. UDP: connectionless, no delivery/ordering guarantees, low overhead — DNS, VoIP, gaming, video streaming, QUIC runs on it.

**Q3. 🟢 Describe the TCP three-way handshake.**
SYN → SYN-ACK → ACK, costing one RTT before data. Teardown uses FIN/ACK (four-way). Reuse connections (keep-alive/pooling) to avoid paying this repeatedly.

**Q4. 🟡 What are flow control and congestion control in TCP?**
Flow control: receiver advertises a window so the sender doesn't overrun it. Congestion control: sender adapts its window (slow start, AIMD, CUBIC/BBR) based on loss/RTT to avoid collapsing the network.

**Q5. 🟡 What is head-of-line blocking?**
One lost/slow item stalls those behind it. HTTP/1.1: sequential requests per connection. HTTP/2 fixed it at HTTP layer but still suffers at TCP layer (one lost packet stalls all streams). HTTP/3 (QUIC) removes it with independent streams.

**Q6. 🟡 HTTP/1.1 vs HTTP/2 vs HTTP/3?**
1.1: text, keep-alive, 6 conns per host workaround. 2: binary framing, multiplexing, header compression (HPACK), server push (deprecated). 3: over QUIC/UDP, per-stream loss recovery, faster handshakes (0/1-RTT), connection migration.

**Q7. 🟢 Important HTTP status code classes?**
2xx success (200, 201, 202, 204), 3xx redirect (301/302/304), 4xx client errors (400, 401, 403, 404, 409, 429), 5xx server errors (500, 502, 503, 504).

**Q8. 🟡 401 vs 403? 502 vs 503 vs 504?**
401: unauthenticated; 403: authenticated but not permitted. 502: bad gateway (invalid upstream response); 503: unavailable/overloaded; 504: upstream timeout.

**Q9. 🟡 Cookies vs sessions vs tokens?**
Cookie = browser storage mechanism. Session = server-held state referenced by an ID cookie. Token (JWT/opaque) = client-presented credential, validated statelessly (JWT) or via introspection. Use `HttpOnly; Secure; SameSite` for cookies.

**Q10. 🟡 What does TLS give you and how does the handshake work (TLS 1.3)?**
Confidentiality, integrity, server authentication (certs). 1.3: ClientHello with key share → ServerHello + cert + finished (1-RTT), symmetric session keys via ephemeral Diffie-Hellman (forward secrecy); 0-RTT resumption (replay risk).

**Q11. 🟡 What is HSTS / certificate pinning / OCSP stapling?**
HSTS forces HTTPS in browsers. Pinning restricts accepted certs (brittle). OCSP stapling serves cert revocation proof from server for fast, private checks.

**Q12. 🟡 When to choose UDP-based protocols for a design?**
Latency-sensitive, loss-tolerant, real-time: voice/video, multiplayer game state, telemetry, DNS. You build (or buy via QUIC/RTP) the reliability you need.

**Q13. 🔴 Many TIME_WAIT sockets / connection resets under load. Why?**
Short-lived connections without keep-alive exhaust ephemeral ports (TIME_WAIT ~60 s); fix with connection pooling/keep-alive, widen port range, `SO_REUSEADDR`. Resets from idle timeouts mismatched between LB/proxy and server.

**Q14. 🟡 What are persistent connections and why do they matter?**
Reusing one TCP/TLS connection for many requests avoids repeated handshakes (1–3 RTTs). Essential for service-to-service calls; ensure idle timeout alignment through LB hops.

## 2. REST, RPC, gRPC, GraphQL

**Q15. 🟢 What makes an API RESTful?**
Resources identified by URIs, uniform interface via HTTP verbs, stateless requests, representations (JSON), cacheability, hypermedia (HATEOAS, rarely used fully). Example: `GET /users/42/orders`.
Deep-dive: [../../HLD/03-networking-dns-cdn/04-rpc-grpc-rest-graphql.md](../../HLD/03-networking-dns-cdn/04-rpc-grpc-rest-graphql.md)

**Q16. 🟢 REST vs RPC style?**
REST: noun-centric resources, standard verbs, cache-friendly, public APIs. RPC: verb-centric function calls (`POST /sendMessage`), tight client/server coupling, efficient for internal services.

**Q17. 🟡 What is gRPC and when would you pick it over REST?**
RPC framework using HTTP/2 + Protocol Buffers: binary compact payloads, strongly typed IDL, streaming (unary/server/client/bidi), codegen, deadlines. Best for internal service-to-service; weaker browser support (gRPC-web) and human-debuggability.

**Q18. 🟡 REST vs GraphQL?**
GraphQL: client specifies exact fields in one request (avoids over/under-fetching), single endpoint, strong schema, great for varied clients. Costs: harder HTTP caching, N+1 resolver problem (DataLoader), query complexity/DoS (depth/cost limits), authorization per field.

**Q19. 🟡 What problem does a BFF solve?**
Backend-for-Frontend: a tailored API layer per client type (mobile/web) that aggregates and shapes data, so clients make fewer calls and teams iterate independently.
Deep-dive: [../../HLD/10-cloud-design-patterns/01-design-and-implementation-patterns.md](../../HLD/10-cloud-design-patterns/01-design-and-implementation-patterns.md)

**Q20. 🟡 How do you version a REST API?**
URL (`/v2/...`), header/media-type, or query param. Prefer additive, backward-compatible changes; deprecate with `Sunset` headers; support N-1 versions; contract tests.

**Q21. 🟢 PUT vs PATCH vs POST?**
POST create/non-idempotent action; PUT full replacement (idempotent); PATCH partial update (can be idempotent depending on semantics, e.g. JSON Merge Patch).

**Q22. 🟡 Pagination approaches?**
Offset/limit (simple, slow for deep pages, unstable), page number, keyset/cursor (efficient, stable), time-based. Return `next_cursor`, cap page size, and include total only if cheap.

**Q23. 🟡 How do you design idempotent, retry-safe POST endpoints?**
Accept `Idempotency-Key` header; store key → response atomically; return the original response on repeats. See async module.
Deep-dive: [../../HLD/07-asynchronism/04-idempotent-operations.md](../../HLD/07-asynchronism/04-idempotent-operations.md)

**Q24. 🟡 Protobuf vs JSON?**
Protobuf: smaller (3–10×), faster parse, schema evolution via field numbers, not human-readable. JSON: ubiquitous, debuggable, larger. Use Protobuf/Avro internally, JSON at public edges.

**Q25. 🟡 Schema evolution rules for Protobuf/Avro?**
Never reuse/renumber fields; add optional fields with defaults; remove by reserving; keep readers tolerant of unknown fields. Use a schema registry with compatibility modes (backward/forward/full).

**Q26. 🟡 How do you handle partial failure and error format in APIs?**
Consistent error body (`code`, `message`, `details`, `request_id`), correct status codes, `Retry-After`, 207/per-item results for batch, and idempotent retries. Never leak internals.

**Q27. 🔴 GraphQL query takes the DB down. Why and fix?**
Deeply nested or wide queries trigger N+1 or huge joins. Fix with DataLoader batching, depth/complexity limits, persisted queries/allow-lists, timeouts, pagination caps, caching at resolver level.

**Q28. 🟡 Rate limiting algorithms?**
Fixed window (simple, boundary bursts), sliding window log/counter (accurate), token bucket (bursts allowed), leaky bucket (smooth). Return `429` with `Retry-After`; limit per user/API key/IP.
Deep-dive: [../../HLD/13-case-studies/03-rate-limiter.md](../../HLD/13-case-studies/03-rate-limiter.md)

**Q29. 🟡 API gateway responsibilities and risks?**
Routing, auth, rate limiting, TLS termination, request/response transformation, aggregation, observability. Risks: single point of failure/bottleneck, business logic creep ("smart gateway"), extra latency.
Deep-dive: [../../HLD/04-load-balancing-and-app-layer/05-api-gateway.md](../../HLD/04-load-balancing-and-app-layer/05-api-gateway.md)

**Q30. 🟡 Webhooks — design concerns?**
Signed payloads (HMAC), retries with backoff, idempotency (event IDs), ordering not guaranteed, timeouts, replay endpoint, secrets rotation, DLQ for failing endpoints.

## 3. Real-time communication

**Q31. 🟢 Polling vs long polling vs SSE vs WebSockets?**
Polling: repeated requests (wasteful). Long polling: server holds request until data (simple, higher overhead). SSE: one-way server→client over HTTP, auto-reconnect. WebSocket: full-duplex persistent TCP; best for chat/games/collab.
Deep-dive: [../../HLD/03-networking-dns-cdn/05-realtime-communication.md](../../HLD/03-networking-dns-cdn/05-realtime-communication.md)

**Q32. 🟡 Scaling WebSockets to millions of connections?**
Connections are stateful: use L4 LBs, many gateway nodes (each ~100k+ conns with tuned FDs/memory), a connection registry (user→node in Redis), and pub/sub fan-out between nodes. Handle reconnection storms with jittered backoff.

**Q33. 🟡 When is SSE better than WebSocket?**
One-directional updates (notifications, live scores, progress), works over plain HTTP/2, proxies, auto-reconnect with `Last-Event-ID`. Simpler operationally.

**Q34. 🟡 WebRTC in one line?**
Peer-to-peer media/data via ICE (STUN/TURN for NAT traversal) with signalling through your server; TURN relays when P2P fails; SFU/MCU for multi-party.
Deep-dive: [../../HLD/13-case-studies/35-video-conferencing-zoom.md](../../HLD/13-case-studies/35-video-conferencing-zoom.md)

**Q35. 🟡 Mobile client lost connection mid-chat. How do you avoid losing/duplicating messages?**
Client-generated message IDs, server dedupe, ack/sequence numbers per conversation, resume from last seen sequence on reconnect, offline outbox.
Deep-dive: [../../HLD/13-case-studies/11-chat-system-whatsapp.md](../../HLD/13-case-studies/11-chat-system-whatsapp.md)

## 4. Security

**Q36. 🟢 Authentication vs authorization?**
AuthN: who are you (password, MFA, SSO). AuthZ: what can you do (RBAC, ABAC, ACLs, scopes). Do both at every layer; deny by default.
Deep-dive: [../../HLD/11-reliability-resiliency-security/03-security-patterns.md](../../HLD/11-reliability-resiliency-security/03-security-patterns.md)

**Q37. 🟡 Explain OAuth 2.0 authorization-code flow (with PKCE).**
App redirects user to the auth server → user consents → redirect back with a code → app exchanges code (+ PKCE verifier) for access/refresh tokens at the token endpoint → calls APIs with the bearer token. OIDC adds an ID token for authentication.

**Q38. 🟡 JWT: benefits, pitfalls?**
Self-contained signed claims validated without lookups (scales). Pitfalls: hard revocation, size, token theft (use short TTL + refresh rotation), `alg=none`/key confusion, storing secrets in payload (it's only base64). Validate `iss`, `aud`, `exp`.

**Q39. 🟡 Federated identity pattern?**
Delegate authentication to an external identity provider (Google, Okta, Entra ID) via OIDC/SAML so users have SSO and you don't store credentials.

**Q40. 🟡 Gatekeeper pattern?**
A dedicated hardened front-end component validates/sanitises requests and forwards only legitimate ones to trusted back-end hosts, limiting attack surface (API gateway/WAF).

**Q41. 🟡 Valet key pattern?**
Hand clients a short-lived, scope-limited token (S3 presigned URL, SAS token) to access a resource directly, offloading data transfer from your servers while limiting privilege.

**Q42. 🟡 Symmetric vs asymmetric encryption; where used?**
Symmetric (AES): fast, shared key, bulk data. Asymmetric (RSA/ECC): key exchange, signatures. TLS uses asymmetric/DH to agree on symmetric keys.

**Q43. 🟡 How should passwords be stored?**
Salted, slow, memory-hard hash (argon2id, bcrypt, scrypt) — never plain/MD5/SHA-1. Add pepper in a KMS/HSM, rate-limit logins, MFA.

**Q44. 🟡 Name OWASP Top 10 items an architect should address.**
Broken access control, cryptographic failures, injection (SQL/XSS), insecure design, security misconfiguration, vulnerable components, authentication failures, integrity failures, logging/monitoring gaps, SSRF.

**Q45. 🟡 CSRF vs XSS?**
XSS: attacker's script runs in your page (sanitise/encode output, CSP, HttpOnly cookies). CSRF: a browser is tricked into sending an authenticated request (SameSite cookies, CSRF tokens, check Origin).

**Q46. 🟡 How to prevent SQL injection?**
Parameterised queries/prepared statements, ORM bind params, least-privilege DB users, input validation; never concatenate strings.

**Q47. 🟡 mTLS and zero trust?**
mTLS: both sides present certificates — service identity inside the network. Zero trust: never trust based on network location; authenticate/authorise every request; least privilege; short-lived credentials.

**Q48. 🟡 Secrets management?**
Vault/KMS/Secrets Manager, no secrets in code/images/env logs, rotate automatically, short-lived dynamic creds, audit access, envelope encryption.

**Q49. 🟡 Encryption at rest vs in transit vs in use?**
At rest: disk/DB/object encryption with KMS keys. In transit: TLS/mTLS. In use: confidential computing/enclaves (rare). Mention key rotation and field-level encryption for PII.

**Q50. 🟡 How do you mitigate DDoS?**
CDN/anycast absorption, WAF rules, rate limiting, SYN cookies, autoscaling, geo/IP reputation blocks, hide origin, graceful degradation, bot detection/CAPTCHA.

**Q51. 🔴 A leaked access token is used from another country. Response?**
Revoke/rotate (token blacklist or key rotation), force re-auth, detect via anomaly alerts (geo-velocity), shorten TTL, bind tokens (DPoP/mTLS), audit logs, notify user. Design to limit blast radius with scopes.

**Q52. 🟡 RBAC vs ABAC?**
RBAC: permissions via roles (simple, role explosion). ABAC: policies on attributes (user, resource, context) — flexible, harder to audit. Policy engines (OPA, Cedar).

**Q53. 🟡 How do you secure internal service-to-service calls?**
mTLS/SPIFFE identities, short-lived JWTs (service tokens), network policies, least-privilege scopes, no implicit trust of caller-supplied user IDs.

## 5. Performance antipatterns

**Q54. 🟢 Name the ten performance antipatterns (Azure catalogue).**
Busy Database, Busy Front End, Chatty I/O, Extraneous Fetching, Improper Instantiation, Monolithic Persistence, No Caching, Noisy Neighbor, Retry Storm, Synchronous I/O.
Deep-dive: [../../HLD/08-performance-antipatterns/01-data-and-io-antipatterns.md](../../HLD/08-performance-antipatterns/01-data-and-io-antipatterns.md)

**Q55. 🟡 Busy Database antipattern?**
Offloading too much computation (stored procs, complex formatting, business logic) onto the DB so it becomes the bottleneck. Move logic to the app tier, cache results, keep DB for data access.

**Q56. 🟡 Chatty I/O?**
Many small network/DB requests where one batched call would do (e.g. N+1, per-item API calls). Fix with batching, bulk APIs, caching, fewer round trips, GraphQL/aggregation.

**Q57. 🟡 Extraneous Fetching?**
Retrieving more data than needed (`SELECT *`, loading whole entities then filtering in memory, unbounded lists). Fix with projections, server-side filtering, pagination.

**Q58. 🟡 Monolithic Persistence?**
Using one data store for all data with different needs (transactions, search, blobs, cache). Use polyglot persistence matched to access patterns.

**Q59. 🟡 Synchronous I/O antipattern?**
Blocking threads while waiting for I/O, limiting concurrency. Use async/non-blocking I/O, event loops, or move slow work to queues.

**Q60. 🟡 Busy Front End?**
Heavy CPU work (image resizing, report generation) on the web tier/UI thread starving request handling. Offload to background workers.

**Q61. 🟡 Improper Instantiation?**
Repeatedly creating expensive shared objects (HttpClient, DB connections, SDK clients) per request → socket exhaustion, latency. Use singletons/pools.

**Q62. 🟡 Noisy Neighbor?**
A tenant/workload consuming disproportionate shared resources and degrading others. Mitigate: quotas, rate limits, bulkheads, resource isolation (cgroups, dedicated pools), fair queuing.

**Q63. 🟡 No Caching antipattern signs?**
Repeated identical expensive reads, high DB CPU on stable data, uniform latency under load. Add layered caching with sensible TTL.
Deep-dive: [../../HLD/08-performance-antipatterns/02-compute-and-resource-antipatterns.md](../../HLD/08-performance-antipatterns/02-compute-and-resource-antipatterns.md)

**Q64. 🔴 Your page makes 200 DB queries. Diagnose and fix.**
Trace/ORM logs reveal N+1 or lazy loading loops. Fix with joins/eager loading, batch `IN` queries, DataLoader, caching of reference data, denormalised read model, or a single aggregate endpoint.

**Q65. 🟡 How do you find which antipattern is hurting?**
Load-test with realistic data, profile (flame graphs), distributed tracing, DB slow-query log, APM, resource metrics (CPU, I/O wait, connections, GC), compare against baselines.

## 6. Monitoring & observability

**Q66. 🟢 Monitoring vs observability?**
Monitoring tracks known signals against known failure modes (dashboards/alerts). Observability lets you ask new questions of a running system from its telemetry (logs, metrics, traces, high-cardinality events).
Deep-dive: [../../HLD/09-monitoring/03-instrumentation-visualization-alerts.md](../../HLD/09-monitoring/03-instrumentation-visualization-alerts.md)

**Q67. 🟢 Three pillars of observability?**
Metrics (aggregated numbers over time), logs (discrete events), traces (request journeys across services). Add profiles and events.

**Q68. 🟡 RED vs USE vs the Four Golden Signals?**
RED (services): Rate, Errors, Duration. USE (resources): Utilization, Saturation, Errors. Golden signals (Google SRE): latency, traffic, errors, saturation.

**Q69. 🟡 What is health monitoring vs availability monitoring vs performance monitoring?**
Health: is each component functioning (probes, heartbeats). Availability: can users actually reach/use the service (synthetic checks, uptime/SLO). Performance: how well it works (latency, throughput, resource use, trends).
Deep-dive: [../../HLD/09-monitoring/01-health-availability-performance-monitoring.md](../../HLD/09-monitoring/01-health-availability-performance-monitoring.md)

**Q70. 🟡 What is security monitoring vs usage monitoring?**
Security: detect auth failures, anomalies, privilege escalations, WAF hits, audit trails (SIEM). Usage: track feature/API/tenant consumption for capacity planning, billing, quotas, product analytics.
Deep-dive: [../../HLD/09-monitoring/02-security-and-usage-monitoring.md](../../HLD/09-monitoring/02-security-and-usage-monitoring.md)

**Q71. 🟡 Synthetic vs real-user monitoring?**
Synthetic: scripted probes from many locations (catch outages when no traffic). RUM: real browser/app telemetry (true UX, device variety). Use both.

**Q72. 🟡 What is distributed tracing and how does it work?**
Each request gets a trace ID propagated via headers (W3C `traceparent`); every hop creates spans with timing/attributes; a collector (Jaeger/Tempo/Zipkin/OpenTelemetry) assembles the waterfall. Use sampling (head/tail) to control cost.

**Q73. 🟡 Metric cardinality problem?**
Labels with unbounded values (user_id, URL with IDs) create millions of time series, exploding memory/cost in Prometheus-like systems. Keep labels low-cardinality; use logs/traces for high-cardinality data.

**Q74. 🟡 Good alerting principles?**
Alert on symptoms (user impact: error rate, latency SLO burn) not causes; each alert actionable with a runbook; page only for urgent issues; avoid noise and duplication; review regularly.

**Q75. 🔴 What's multi-window multi-burn-rate alerting?**
Alert on how fast the error budget is consumed: e.g. 14.4× burn over 1 h (and 5 min) pages; 6× over 6 h pages; 1× over 3 days tickets. Balances detection time and false positives.

**Q76. 🟡 What is an error budget policy?**
When the SLO budget is exhausted, freeze risky launches and prioritise reliability work; if plenty remains, ship faster.

**Q77. 🟡 Structured logging & correlation IDs?**
JSON logs with fields (timestamp, level, service, trace_id, user, request_id) allow querying and joining across services. Avoid PII, set levels, sample verbose logs.

**Q78. 🟡 Design a metrics pipeline at scale.**
Agents/SDK → Kafka → stream aggregation → TSDB (with rollups/downsampling and retention tiers) → query layer → dashboards/alerts. Pull (Prometheus) vs push (StatsD/OTel) trade-offs.
Deep-dive: [../../HLD/13-case-studies/26-metrics-logging-monitoring-system.md](../../HLD/13-case-studies/26-metrics-logging-monitoring-system.md)

**Q79. 🟡 Prometheus pull vs push model?**
Pull: central control, easy up/down detection, service discovery; struggles with short-lived jobs (use Pushgateway). Push: fits ephemeral/batch/firewalled, but needs back-pressure and can't infer "down".

**Q80. 🟡 Latency alert fires but CPU/DB look fine. Next steps?**
Check dependencies via traces, network (packet loss, DNS), GC pauses, thread-pool/connection-pool saturation, queue wait times, recent deploys/config, noisy neighbours, one bad AZ/host.

**Q81. 🟡 On-call and incident best practices?**
Clear severity levels, runbooks, incident commander, mitigate before root-cause (rollback/feature-flag), blameless postmortems with action items, track MTTD/MTTR.

**Q82. 🟡 Instrumentation approaches?**
Auto-instrumentation (agents/OTel libraries) for baseline, manual spans/metrics for business events, sidecars/eBPF for no-code visibility. Standardise on OpenTelemetry to avoid vendor lock-in.

## 7. Cloud design patterns

**Q83. 🟡 Ambassador vs Sidecar?**
Sidecar: helper process co-deployed with the app extending it (logging, proxy, config). Ambassador is a specialised sidecar acting as an out-of-process proxy for outbound calls (retry, TLS, routing, monitoring) on behalf of the client.
Deep-dive: [../../HLD/10-cloud-design-patterns/01-design-and-implementation-patterns.md](../../HLD/10-cloud-design-patterns/01-design-and-implementation-patterns.md)

**Q84. 🟡 Anti-Corruption Layer?**
A translation layer between a new system and a legacy/foreign domain so the legacy model doesn't leak into your design.

**Q85. 🟡 Strangler Fig pattern?**
Incrementally replace a legacy system by routing slices of functionality to new services behind a facade/proxy until the old one can be retired — low-risk migration.

**Q86. 🟡 Gateway Routing / Aggregation / Offloading?**
Routing: single endpoint dispatching to many services. Aggregation: combine multiple backend calls into one response. Offloading: centralise cross-cutting concerns (TLS, auth, rate limit, compression).

**Q87. 🟡 Pipes and Filters?**
Decompose complex processing into independent stages (filters) connected by channels (pipes/queues), enabling reuse and independent scaling of stages.
Deep-dive: [../../HLD/10-cloud-design-patterns/03-messaging-patterns.md](../../HLD/10-cloud-design-patterns/03-messaging-patterns.md)

**Q88. 🟡 External Configuration Store?**
Move configuration out of deployables into a central store (Consul, AWS AppConfig, K8s ConfigMaps) with versioning and dynamic reload.

**Q89. 🟡 Compute Resource Consolidation?**
Combine multiple tasks into a single compute unit to cut cost/overhead, at the price of isolation and independent scaling.

**Q90. 🟡 CQRS — when worth it?**
When read and write workloads/models differ greatly (complex domain writes, high-scale denormalised reads). Not for simple CRUD — it adds eventual consistency and operational overhead.
Deep-dive: [../../HLD/10-cloud-design-patterns/02-data-management-patterns.md](../../HLD/10-cloud-design-patterns/02-data-management-patterns.md)

**Q91. 🟡 Index Table pattern?**
Maintain additional lookup tables over fields that aren't the primary/shard key, enabling efficient queries in NoSQL stores (like GSI).

**Q92. 🟡 Static Content Hosting pattern?**
Serve static assets from object storage + CDN instead of app servers — cheaper, scalable, offloads compute.

**Q93. 🟡 Leader Election pattern — where would you use it?**
Coordinate a set of identical nodes so exactly one owns a task (scheduler, compaction, shard master). Use a consensus store lease, handle leader loss with timeouts.

**Q94. 🟡 Sequential Convoy pattern?**
Process related messages in order (per session/entity) while still processing unrelated groups concurrently — e.g. SQS FIFO message groups, Service Bus sessions.

**Q95. 🟡 Publisher/Subscriber vs Choreography?**
Pub/Sub is the messaging mechanism (decouple senders from receivers). Choreography is an architectural style where services coordinate a workflow by reacting to events — typically built on pub/sub.

**Q96. 🟡 Priority Queue / Competing Consumers / Queue-Based Load Leveling — pick for a flash-sale checkout spike.**
QBLL to buffer orders, Competing Consumers to scale workers, Priority Queue to favour premium/payment confirmations; plus idempotency and inventory reservation.

**Q97. 🟡 Deployment Stamps vs Geodes vs Throttling in HA?**
Stamps: isolated scale units. Geodes: any-region-serves-any-request with replicated data. Throttling: protects capacity. Combine for HA.
Deep-dive: [../../HLD/11-reliability-resiliency-security/01-high-availability-patterns.md](../../HLD/11-reliability-resiliency-security/01-high-availability-patterns.md)

**Q98. 🟡 Event Sourcing — pros, cons, and when to avoid?**
Pros: full audit, time-travel, rebuild projections, natural integration. Cons: learning curve, event schema evolution, snapshotting, eventual-consistent reads. Avoid for simple CRUD or when GDPR deletion is hard to reconcile with immutability (crypto-shredding helps).

**Q99. 🟡 Asynchronous Request-Reply vs webhooks vs polling for long-running jobs?**
Return 202 with status URL (polling) for simple clients, webhook callback for server-to-server, WebSocket/SSE for UI. Choose by client capabilities and cost.

**Q100. 🟡 Which cloud patterns would you reach for to migrate a monolith with a nightly batch and flaky third-party API?**
Strangler Fig for migration, Anti-Corruption Layer around the third party, Circuit Breaker + Retry + Bulkhead for calls, Queue-Based Load Leveling for batch, Scheduler Agent Supervisor for orchestration, External Config for flags.
Deep-dive: [../../HLD/10-cloud-design-patterns/01-design-and-implementation-patterns.md](../../HLD/10-cloud-design-patterns/01-design-and-implementation-patterns.md)
