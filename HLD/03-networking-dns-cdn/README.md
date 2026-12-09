# Module 03 — Networking: DNS, CDN, Protocols, APIs & Real-Time

Every system-design answer starts with a request leaving a client and ending at a server. This module covers everything that happens **between** those two points: how a name becomes an IP (DNS), how bytes get close to the user (CDN), how they travel (TCP/UDP/TLS/HTTP), how services talk to each other (REST/gRPC/GraphQL), and how servers push data back (WebSockets/SSE/webhooks). Interviewers use these topics both as stand-alone questions ("what happens when you type a URL?") and as the *glue* inside case studies (chat, video, notifications, maps).

## Learning path

| Order | File | Roadmap node(s) | Time | Why it matters |
|---|---|---|---|---|
| 1 | [01-domain-name-system.md](01-domain-name-system.md) | DNS | ~25 min | First hop of every request; DNS load balancing, GeoDNS and TTL appear in global-scale designs and outage post-mortems |
| 2 | [02-content-delivery-networks.md](02-content-delivery-networks.md) | CDN, Push CDNs, Pull CDNs | ~25 min | The cheapest way to cut latency and origin load; essential for video, image and static-heavy designs |
| 3 | [03-http-tcp-udp.md](03-http-tcp-udp.md) | HTTP, TCP, UDP | ~35 min | Handshakes, TLS, HTTP/1.1 vs 2 vs 3, head-of-line blocking — the "why is it slow?" toolbox |
| 4 | [04-rpc-grpc-rest-graphql.md](04-rpc-grpc-rest-graphql.md) | RPC, gRPC, REST, GraphQL | ~35 min | API style choice, idempotency, pagination, versioning, error models — asked in nearly every design |
| 5 | [05-realtime-communication.md](05-realtime-communication.md) | WebSockets, SSE, long polling, webhooks | ~25 min | Chat, notifications, live dashboards, collaborative editing |

## Interview hot-spots

- **"What happens when you type a URL in the browser?"** — end-to-end walk through DNS → TCP → TLS → HTTP → render ([03](03-http-tcp-udp.md#what-happens-when-you-type-a-url)).
- **DNS TTL trade-offs and failover** — why "just change the DNS record" is a slow failover ([01](01-domain-name-system.md)).
- **Push vs pull CDN, cache invalidation, signed URLs** ([02](02-content-delivery-networks.md)).
- **HTTP/2 vs HTTP/3, head-of-line blocking, QUIC** ([03](03-http-tcp-udp.md)).
- **REST vs gRPC vs GraphQL decision table; offset vs cursor pagination; idempotency keys** ([04](04-rpc-grpc-rest-graphql.md)).
- **WebSocket vs SSE vs long polling, and how to scale a million persistent connections** ([05](05-realtime-communication.md)).

## How this module connects to the rest

- Traffic distribution after DNS: [Module 04 — Load balancing](../04-load-balancing-and-app-layer/README.md).
- Edge caching in depth: [06 — Caching fundamentals and layers](../06-caching/01-caching-fundamentals-and-layers.md).
- Async delivery that replaces polling: [07 — Message queues](../07-asynchronism/01-message-queues.md) and [06 — Pub/Sub](../07-asynchronism/06-publish-subscribe.md).
- Authentication and TLS at the edge: [11 — Security patterns](../11-reliability-resiliency-security/03-security-patterns.md).
- Latency fundamentals: [01 — Latency vs throughput](../01-foundations/04-latency-vs-throughput.md).

## Practice problems

- [URL shortener](../13-case-studies/01-url-shortener.md) — redirect codes (301 vs 302), CDN/DNS in front.
- [Chat system](../13-case-studies/11-chat-system-whatsapp.md) — WebSockets, presence, fan-out.
- [Notification system](../13-case-studies/09-notification-system.md) — push, webhooks, retries.
- [Video streaming](../13-case-studies/13-video-streaming-youtube-netflix.md) — CDN, adaptive bitrate.
- [Content delivery network](../13-case-studies/32-content-delivery-network.md) — design the CDN itself.
- [Google Maps](../13-case-studies/16-google-maps.md) — tile CDN, API design.
