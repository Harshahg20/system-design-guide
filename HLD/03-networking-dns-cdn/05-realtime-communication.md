# Real-Time Communication: WebSockets, SSE, Long Polling, Webhooks & WebRTC

> **Roadmap node(s):** WebSockets, Server-Sent Events, Long Polling (Communication / realtime) · **Level:** Intermediate → Advanced · **Read time:** ~25 min
> **Prerequisites:** [HTTP, TCP, UDP](03-http-tcp-udp.md), [RPC/gRPC/REST/GraphQL](04-rpc-grpc-rest-graphql.md), [Load balancers](../04-load-balancing-and-app-layer/01-load-balancers.md)

## 1. TL;DR

- Plain HTTP is **client-initiated** request/response. To get server-to-client updates you pick one of: **short polling**, **long polling**, **Server-Sent Events (SSE)**, **WebSocket**, **webhooks** (server-to-server) or **WebRTC** (peer-to-peer media/data).
- **WebSocket:** one persistent, full-duplex TCP connection after an HTTP `Upgrade` handshake — best for **bidirectional low-latency** (chat, games, collaborative editing).
- **SSE:** one long-lived HTTP response streaming `text/event-stream` — **server → client only**, auto-reconnect with `Last-Event-ID`, works through ordinary HTTP infra — best for **feeds, notifications, live dashboards**.
- **Long polling:** the server holds a request open until data is ready (or timeout) — universal fallback with higher overhead.
- **Webhooks:** your server calls the *customer's* URL when an event happens — signed, retried, idempotent.
- **Scaling persistent connections** is a *stateful* problem: connection registry, pub/sub fan-out between gateway nodes, heartbeats, back-pressure, graceful reconnection storms.

## 2. Why this matters in interviews

- Appears in **chat**, **notifications**, **live comments/likes**, **stock tickers**, **ride tracking**, **collaborative docs**, **multiplayer games** ([chat](../13-case-studies/11-chat-system-whatsapp.md), [notifications](../13-case-studies/09-notification-system.md), [Google Docs](../13-case-studies/18-google-docs-collaborative-editing.md), [Uber](../13-case-studies/14-ride-sharing-uber.md)).
- Interviewers want: *why this mechanism, how many connections per box, how messages route to the right box, what happens on reconnect, how you guarantee ordering/delivery*.

## 3. Core concepts (from first principles)

**The core problem:** HTTP servers can only *respond*. If the server learns something new (a message arrived, a price changed), how does the client find out *quickly* without hammering the server?

**Analogy:** *Short polling* = calling the pizza shop every minute asking "ready yet?". *Long polling* = calling and staying on hold until they say ready. *SSE* = shop texts you updates on one open line (one-way). *WebSocket* = a walkie-talkie both can speak into anytime. *Webhook* = the shop calls *your* number when done. *WebRTC* = you and a friend connect directly, no operator in the middle.

### 3.1 Comparison table

| Technique | Direction | Transport | Latency | Overhead | Browser support | Auto-reconnect | Proxy/LB friendliness | Best for |
|---|---|---|---|---|---|---|---|---|
| **Short polling** | Client → server pull | Repeated HTTP | Up to poll interval | High (headers every request, mostly empty responses) | Universal | n/a | ✅ Excellent | Rare updates, simplicity, low scale |
| **Long polling** | Client pull, server holds | Repeated HTTP, held open | Near real-time | Medium (one request per event + re-request) | Universal | Manual | ✅ Good (watch timeouts) | Fallback; legacy; low-frequency events |
| **SSE** | Server → client | Single long-lived HTTP (HTTP/1.1 chunked or HTTP/2 stream) | Real-time | Low | All modern browsers (`EventSource`) | ✅ Built-in + `Last-Event-ID` | ✅ Good (needs no buffering, long idle timeouts) | Notifications, feeds, dashboards, LLM token streaming |
| **WebSocket** | **Full-duplex** | Upgraded TCP (`ws://`, `wss://`) | Real-time (sub-ms framing) | Very low per message (2–14 byte frame header) | All modern browsers | Manual (app-level) | ⚠️ Needs WS-aware LB/proxy, sticky/connection-aware routing | Chat, games, collaborative editing, trading UIs |
| **Webhook** | Server → server (HTTP POST callback) | HTTP | Seconds (retries) | Low | n/a (server-side) | Provider retries | ✅ | B2B integrations (payments, Git, SaaS events) |
| **WebRTC** | Peer ↔ peer | UDP (SRTP/SCTP) via ICE/STUN/TURN | Lowest | Low | All modern browsers | ICE restart | Needs signalling + TURN | Video/voice calls, P2P data |
| **gRPC streaming** | Uni/bidi | HTTP/2 | Real-time | Low | Not natively in browsers | Manual | Needs HTTP/2 L7 | Service-to-service, mobile native |

### 3.2 WebSocket in depth

**Handshake (RFC 6455):** starts as an HTTP/1.1 request, upgrades to a framed protocol on the same TCP connection.

```http
GET /chat HTTP/1.1
Host: ws.example.com
Upgrade: websocket
Connection: Upgrade
Sec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==
Sec-WebSocket-Version: 13
Origin: https://app.example.com

HTTP/1.1 101 Switching Protocols
Upgrade: websocket
Connection: Upgrade
Sec-WebSocket-Accept: s3pPLMBiTxaQ9kYGzzhZRbK+xOo=
```

After `101`, both sides exchange **frames** (text, binary, ping, pong, close) with tiny headers. Connection stays open until either side closes or the network breaks. Over HTTP/2 there's also an extended CONNECT mode (RFC 8441), and WebTransport (HTTP/3) is an emerging alternative.

**Key facts**
- **Stateful & long-lived:** each connection pins memory (typically ~10–50 KB per connection depending on buffers/runtime) and a file descriptor; a tuned server can hold **hundreds of thousands to ~1M idle connections** (e.g. WhatsApp's well-known Erlang servers reached ~1–2M per host in the early 2010s; Discord/Slack use Elixir/Go/Rust gateways).
- **No built-in reconnect, ordering across reconnects, or delivery acks** — the application protocol must add sequence numbers, acks, resume tokens.
- **Heartbeats:** ping/pong every ~20–60 s to detect dead peers and keep NAT/LB idle timers alive (NATs often drop idle TCP mappings after minutes; cloud LBs commonly 60 s–350 s defaults).
- **Security:** always `wss://`; validate `Origin`; authenticate on handshake (cookie or short-lived token in the first message — avoid long-lived secrets in query strings since they get logged); rate-limit per connection; cap message size.

### 3.3 SSE in depth

A normal HTTP `GET` whose response never ends and has `Content-Type: text/event-stream`.

```http
GET /stream HTTP/1.1
Accept: text/event-stream
Last-Event-ID: 41

HTTP/1.1 200 OK
Content-Type: text/event-stream
Cache-Control: no-cache

id: 42
event: price
data: {"sym":"ACME","px":101.25}

: heartbeat comment line keeps proxies from timing out

id: 43
event: price
data: {"sym":"ACME","px":101.30}
```

- Browser `EventSource` **reconnects automatically** and sends `Last-Event-ID` so the server can **replay missed events** (needs a short event log/buffer).
- **One-way** (server → client). Client-to-server messages are normal `POST`s.
- Text only (use JSON/base64); the **HTTP/1.1 6-connections-per-origin limit** is a problem across many tabs — **HTTP/2** multiplexing largely solves it.
- Plays well with HTTP auth, CDNs/proxies *if buffering is disabled* (`X-Accel-Buffering: no` for nginx) and idle timeouts are raised.
- Popular for **LLM token streaming**, notifications, live scores, progress bars, log tailing.

### 3.4 Long polling in depth

```
Client:  GET /events?since=118   ─────────────►  Server holds request open (up to ~30–60 s)
                                                 ... event 119 arrives ...
         ◄──────  200 [event 119]
Client:  immediately GET /events?since=119 ─────►  ...
```

- Server returns on **new data or timeout** (then `204`/empty); the client always re-issues the request immediately.
- Needs **cursor/sequence number** (`since=`) to avoid missing events between requests.
- Each event costs a full HTTP request/response (headers, possibly new TLS handshake without keep-alive); thundering reconnects when many requests time out simultaneously (add **jitter**).
- Works everywhere, passes through any proxy — the **fallback of choice** (Socket.IO falls back to it).

### Webhooks

**Server-to-server push** over plain HTTP: a producer POSTs an event to a **URL registered by the consumer** (Stripe → your `/webhooks/stripe`, GitHub → CI).

Reliable webhook delivery checklist:
1. **Sign** payloads (`HMAC-SHA256(secret, timestamp + "." + body)`), include timestamp to prevent replay; consumer verifies with constant-time compare.
2. **Retry with exponential backoff + jitter** for non-2xx/timeouts (e.g. over up to ~3 days), then dead-letter and disable the endpoint with notification.
3. Treat delivery as **at-least-once**: include a unique **event ID**; consumers **dedupe** ([Idempotent operations](../07-asynchronism/04-idempotent-operations.md)).
4. **Don't guarantee order** — include a version/sequence or have consumers re-fetch the resource (`GET /events/{id}`).
5. Consumers should **ack fast** (2xx within a few seconds) and process asynchronously via a [queue](../07-asynchronism/01-message-queues.md).
6. Provide a **delivery log + replay** UI/API and a **test event** button; protect against **SSRF** when users register arbitrary URLs (block private IP ranges, resolve & pin).

### 3.5 WebRTC overview

WebRTC enables **peer-to-peer** audio/video/data in browsers/mobile. Components:

| Piece | Purpose |
|---|---|
| **Signalling** (your own: WebSocket/HTTP) | Exchange **SDP** offers/answers and **ICE candidates** — WebRTC doesn't define it |
| **STUN** | Tell a peer its public IP:port (NAT discovery) |
| **TURN** | **Relay** media when direct P2P fails (symmetric NAT/firewalls); costs bandwidth — usually ~10–20% of sessions need it (varies) |
| **ICE** | Tries candidate pairs (host, server-reflexive, relay) to find a working path |
| **SRTP / DTLS** | Encrypted media / key exchange (mandatory encryption) |
| **SFU / MCU** | For group calls: **SFU** (Selective Forwarding Unit) forwards streams without decoding (scales best; Zoom/Meet/Discord-like); **MCU** mixes server-side (high CPU) — see [video conferencing](../13-case-studies/35-video-conferencing-zoom.md) |
| **Data channels** | SCTP over DTLS — unreliable/reliable P2P messaging |

## 4. How it works

### 4.1 Choosing the mechanism

```mermaid
flowchart TD
    A["Need server → client updates?"] -->|No| R["Plain request/response (REST/gRPC)"]
    A -->|Yes| B{"Client also sends frequent low-latency messages?"}
    B -->|Yes| WS["WebSocket"]
    B -->|No| C{"Browser/infra supports long-lived streaming?"}
    C -->|Yes| SSE["Server-Sent Events"]
    C -->|No / legacy| LP["Long polling"]
    A --> D{"Is the receiver another server?"}
    D -->|Yes| WH["Webhook (+ signature, retries)"]
    A --> E{"Audio/video or P2P data?"}
    E -->|Yes| RTC["WebRTC (+ SFU for groups)"]
```

### 4.2 Scaling WebSocket/SSE fan-out across many gateway nodes

The hard part isn't one connection; it's **delivering a message to a user whose connection lives on some *other* server**.

```mermaid
flowchart LR
    subgraph Clients
      U1["User A"]
      U2["User B"]
      U3["User C"]
    end
    LB["L4/L7 LB (WS-aware, idle timeout > heartbeat)"]
    U1 --> LB
    U2 --> LB
    U3 --> LB
    LB --> G1["WS Gateway 1<br/>holds A, B"]
    LB --> G2["WS Gateway 2<br/>holds C"]
    G1 <--> PS[("Pub/Sub bus<br/>(Redis / Kafka / NATS)")]
    G2 <--> PS
    G1 --> REG[("Presence / routing registry<br/>user → gateway")]
    G2 --> REG
    API["Chat service (stateless)"] --> PS
    API --> DB[("Message store")]
```

**Message flow (A → C):**
1. A sends over WS to Gateway 1 → forwarded to the stateless **chat service** (authN, validate, assign **sequence/ID**, persist to DB — *durability first*).
2. Chat service looks up C's gateway in the **registry** (e.g. Redis `user:C → gw2`, TTL refreshed by heartbeats) or publishes on **topic `user:C`**.
3. Gateway 2 (subscribed to C's topic when C connected) pushes the frame to C.
4. If C is offline: store in **inbox**, send **mobile push** (APNs/FCM) ([notification system](../13-case-studies/09-notification-system.md)); on reconnect C **syncs from last-seen sequence** (the app-level resume).

**Design rules**
- **Gateways are thin and stateful-in-memory only** (connection table); source of truth lives in DB/log. A gateway crash drops its connections; clients reconnect to another node and resume.
- **Sticky routing is unnecessary** if you use a pub/sub bus or registry; if you keep per-connection state locally, use consistent hashing on user/room ID ([algorithms](../04-load-balancing-and-app-layer/02-load-balancing-algorithms.md)).
- **Connection limits:** raise `ulimit -n`, ephemeral port range, kernel buffers; a single LB→backend pair is limited to ~64k ports per (src IP, dst IP:port) so scale LB IPs or use multiple backend ports; spread across nodes (e.g. 50k–200k conns/node planned for headroom).
- **Reconnect storms:** a gateway deploy/crash makes 100k clients reconnect at once → clients must use **exponential backoff + full jitter**; server-side connection admission control and **graceful drain** (send "reconnect in X s" with random delay before shutdown).
- **Back-pressure:** slow consumers (mobile on poor network) fill send buffers → bounded per-connection queues, drop/coalesce (e.g. only latest cursor position), or disconnect ([Back pressure](../07-asynchronism/03-back-pressure.md)).
- **Ordering & delivery:** per-conversation monotonic **sequence numbers**, client **acks**, server resends un-acked; clients dedupe by message ID → at-least-once + idempotent receive ⇒ effectively-once display.
- **Presence:** heartbeat → `SETEX presence:user 60`; fan-out presence only to interested contacts (and sample/batch for big rooms).
- **Large rooms/live events** (1M viewers): don't fan-out individually in the app tier — shard rooms across gateways, use hierarchical fan-out (pub/sub → gateway → sockets), and consider SSE through a CDN that supports streaming/pub-sub fan-out.

### 4.3 Reconnect/resume protocol sketch

```mermaid
sequenceDiagram
    participant C as Client
    participant G as Gateway
    participant S as Chat service / log
    C->>G: WS connect (token)
    G->>C: hello {session_id}
    C->>G: resume {last_seq: 118}
    G->>S: fetch events > 118 for this user
    S-->>G: [119, 120, 121]
    G-->>C: events 119..121
    Note over C,G: live push continues, heartbeats every 25 s
    C--xG: network drops
    C->>G: reconnect with backoff+jitter, resume {last_seq: 121}
```

## 5. Real-world examples

- **WhatsApp:** Erlang servers holding millions of long-lived connections per host ([High Scalability write-ups](https://highscalability.com/blog/2014/2/26/the-whatsapp-architecture-facebook-bought-for-19-billion.html)); XMPP-derived protocol over persistent TCP.
- **Slack:** WebSocket "Real Time Messaging"/Socket Mode with gateway servers and channel-sharded fan-out ([Slack engineering](https://slack.engineering/)).
- **Discord:** WebSocket gateway for events, sharded by guild; separate UDP-based voice servers (WebRTC-like) ([Discord blog](https://discord.com/blog/how-discord-scaled-elixir-to-5-000-000-persistent-sessions-using-elixir)).
- **Server-Sent Events:** used by many dashboards and by LLM APIs (OpenAI/Anthropic streaming responses use SSE).
- **Webhooks:** Stripe, GitHub, Shopify, Twilio — documented signing and retry behaviour ([Stripe webhooks](https://docs.stripe.com/webhooks), [GitHub webhooks](https://docs.github.com/en/webhooks)).
- **Live sports/stock tickers:** SSE/WebSocket fan-out tiers with conflation (send only the latest quote per instrument to slow clients).
- **Zoom/Google Meet/Discord voice:** WebRTC or WebRTC-like UDP with SFUs ([Google Meet/WebRTC](https://webrtc.org/)).
- **Google Docs / Figma:** WebSocket + operational transforms / CRDTs for collaborative edits ([collaborative editing case study](../13-case-studies/18-google-docs-collaborative-editing.md)).

## 6. Hands-on example

### 6.1 Minimal WebSocket broadcast server (Python `websockets`)

```python
# pip install websockets
import asyncio, json, websockets

CLIENTS: set = set()

async def handler(ws):
    CLIENTS.add(ws)
    try:
        async for raw in ws:                       # receive loop
            msg = json.loads(raw)
            payload = json.dumps({"from": msg.get("user", "anon"), "text": msg["text"]})
            # fan-out; gather() so one slow client doesn't block others
            await asyncio.gather(*(c.send(payload) for c in CLIENTS), return_exceptions=True)
    finally:
        CLIENTS.discard(ws)

async def main():
    # ping_interval = heartbeat; closes dead peers; keeps LB/NAT idle timers alive
    async with websockets.serve(handler, "0.0.0.0", 8765, ping_interval=20, ping_timeout=20, max_size=64_000):
        await asyncio.Future()

asyncio.run(main())
```

### 6.2 Minimal SSE endpoint (Python, FastAPI) and browser client

```python
# pip install fastapi uvicorn
import asyncio, json
from fastapi import FastAPI, Request, Header
from fastapi.responses import StreamingResponse

app = FastAPI()
EVENTS = []                                         # replay buffer (use Redis stream / Kafka in prod)

@app.get("/stream")
async def stream(request: Request, last_event_id: int | None = Header(default=None)):
    async def gen():
        cursor = last_event_id or 0
        while not await request.is_disconnected():
            new = [e for e in EVENTS if e["id"] > cursor]
            for e in new:
                cursor = e["id"]
                yield f"id: {e['id']}\nevent: tick\ndata: {json.dumps(e)}\n\n"
            yield ": hb\n\n"                         # heartbeat comment
            await asyncio.sleep(15)
    return StreamingResponse(gen(), media_type="text/event-stream",
                             headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"})
```

```javascript
const es = new EventSource("/stream");               // auto-reconnect + Last-Event-ID
es.addEventListener("tick", e => console.log(JSON.parse(e.data)));
es.onerror = () => console.log("reconnecting...");
```

### 6.3 Webhook signature verification

```python
import hmac, hashlib, time

def verify(secret: bytes, body: bytes, timestamp: str, signature: str, tolerance_s: int = 300) -> bool:
    if abs(time.time() - int(timestamp)) > tolerance_s:       # replay protection
        return False
    expected = hmac.new(secret, f"{timestamp}.".encode() + body, hashlib.sha256).hexdigest()
    return hmac.compare_digest(expected, signature)           # constant-time
```

### 6.4 Capacity math: how many gateways for 5 M concurrent users?

```
Concurrent connections:        5,000,000
Per-node target (headroom):      100,000  (kernel tuned; ~20 KB/conn ≈ 2 GB for buffers + app state)
Gateways needed:               5,000,000 / 100,000 = 50  -> provision ~65 (N+30% for deploys/AZ loss)

Heartbeat traffic:  5 M conns × 1 ping / 30 s = 166,667 pkts/s total (~3.3k/s per node) — trivial
Messages: each user receives 2 msgs/min -> 5M × 2/60 ≈ 167k deliveries/s -> ~3.3k/s/node
Reconnect storm (1 AZ of 3 lost): 1.67 M reconnects. With jitter over 60 s: ~28k conn/s;
  TLS handshakes at ~2–5k/s per core -> need dozens of cores of headroom or TLS-terminating LB tier.
```

### 6.5 Long polling client with backoff+jitter

```python
import random, time, requests

since, backoff = 0, 1
while True:
    try:
        r = requests.get("https://api.example.com/events", params={"since": since}, timeout=35)
        if r.status_code == 200:
            for ev in r.json():
                handle(ev); since = ev["id"]
        backoff = 1                                        # reset on success (204 = timeout, just loop)
    except requests.RequestException:
        time.sleep(random.uniform(0, backoff))             # full jitter
        backoff = min(backoff * 2, 60)
```

## 7. Trade-offs & decision guide

| Scenario | Recommended | Why |
|---|---|---|
| Chat, multiplayer game, collaborative editor | **WebSocket** | Bidirectional, low latency, high message rate |
| News/notification feed, live scores, dashboards, LLM streaming | **SSE** | One-way suffices; auto-reconnect; plain HTTP infra; simpler to scale |
| Rare events, restrictive networks, quick prototype | **Long polling** | Works everywhere; no special infra |
| Very low-frequency events (every few minutes) | **Short polling** (+ ETag/304) | Simplest; cacheable |
| Third-party/B2B integration | **Webhooks** (+ polling API for reconciliation) | Decoupled; provider can retry |
| Mobile app in background | **APNs/FCM push** (+ sync on open) | OS-managed connection saves battery |
| Voice/video | **WebRTC** (SFU for groups) | UDP, congestion adaptation, E2E-encrypted media |
| Service-to-service streaming | **gRPC streaming** / Kafka | Typed, HTTP/2 |

**WebSocket vs SSE (the classic question):**

| | WebSocket | SSE |
|---|---|---|
| Direction | Both | Server → client |
| Protocol | Own framing after upgrade | Plain HTTP |
| Binary | ✅ | ❌ (text; base64) |
| Reconnect/resume | DIY | Built in (`Last-Event-ID`) |
| Proxies/firewalls/CDN | Sometimes problematic | Generally friendly |
| HTTP/2 multiplexing | Separate connection (unless RFC 8441) | ✅ shares one connection |
| Auth | Handshake cookie/token; no custom headers from browser JS | Same-origin cookies; `EventSource` can't set headers (use polyfills/`fetch` streaming) |
| Complexity | Higher | Lower |

## 8. Common pitfalls & anti-patterns

- ❌ **Choosing WebSocket by default** when SSE or polling is enough — you inherit stateful scaling, reconnect logic, and LB headaches.
- ❌ **No heartbeat/idle-timeout alignment** → silent dead connections ("zombie sockets") or LB killing idle connections every 60 s.
- ❌ **Reconnect without jitter** → thundering herd after deploy/outage.
- ❌ **Storing state only in the gateway's memory** → message loss on crash. Persist first, push second; clients resume from a sequence number.
- ❌ **Broadcasting through a single node** or doing O(N) per-message loops on one thread.
- ❌ **Unbounded per-connection send queues** → OOM from slow clients.
- ❌ **Sticky sessions as the only routing mechanism** without a registry/bus — messages can't reach users on other nodes.
- ❌ **Secrets/JWTs in WebSocket URLs** that get logged; no `Origin` check (cross-site WebSocket hijacking).
- ❌ **Assuming webhook delivery is exactly-once or ordered**; no signature verification; no SSRF protection.
- ⚠️ **Proxy buffering** kills SSE (responses held until buffer fills); disable buffering and send heartbeats.
- ⚠️ **HTTP/1.1 six-connection limit** + many tabs with SSE → starvation; use HTTP/2.
- ⚠️ **Mobile:** radio wake-ups, background kill — use OS push for background delivery.

## 9. Interview question bank

| # | Question | Level | Where it shows up | What a strong answer covers |
|---|---|---|---|---|
| 1 | Explain short polling, long polling, SSE, WebSocket. | Beginner | Fundamentals | Direction, transport, overhead, latency, example use cases |
| 2 | WebSocket vs SSE — which and why? | Intermediate | Notifications, chat | Duplex vs one-way, reconnect, infra friendliness, HTTP/2, binary |
| 3 | How does a WebSocket handshake work? | Beginner | Protocol detail | HTTP Upgrade, `101`, `Sec-WebSocket-Key/Accept`, framing, ping/pong |
| 4 | Design a chat system's delivery path. | Advanced | Chat case study | Gateways, registry/pub-sub, persistence-first, acks, offline push, sync |
| 5 | How do you scale to 10 M concurrent WebSocket connections? | Advanced | Scale | Per-node limits, ulimit/memory, N gateways, LB, pub/sub fan-out, deploy drain |
| 6 | How do you route a message to a user connected to a different server? | Intermediate | Chat/notifications | Connection registry (Redis), per-user topics, consistent hashing, pub/sub |
| 7 | What happens when a gateway node crashes? | Advanced | Reliability | Clients reconnect w/ jitter, resume from last seq, no data loss, capacity headroom |
| 8 | How do you guarantee ordering and no duplicates? | Advanced | Chat/trading | Per-conversation sequence, acks, retransmit, idempotent client dedupe |
| 9 | How do you detect dead connections? | Intermediate | Reliability | App-level ping/pong, TCP keepalive limits, NAT/LB idle timeouts, presence TTL |
| 10 | What are webhooks and how do you make them reliable and secure? | Intermediate | Integrations | HMAC signing, timestamp, retries/backoff, DLQ, idempotency, SSRF, replay |
| 11 | When would you use long polling today? | Intermediate | Fallbacks | Restrictive proxies, legacy clients, low-frequency events, Socket.IO fallback |
| 12 | How does a reconnect storm happen and how do you prevent it? | Advanced | Ops | Exponential backoff + jitter, connection admission control, staged drains |
| 13 | How do you broadcast a live event to 1 M viewers? | Advanced | Live streaming/comments | Sharded rooms, hierarchical fan-out, SSE/CDN, conflation/sampling, rate shaping |
| 14 | How does WebRTC work and what are STUN/TURN/SFU? | Intermediate | Video calls | Signalling, ICE, NAT traversal, relay cost, SFU vs MCU |
| 15 | How would you secure a WebSocket endpoint? | Intermediate | Security | wss, Origin check, auth token, rate limits, message size caps, authorization per channel |
| 16 | How do you load balance WebSockets? | Intermediate | Infra | L4 vs L7, upgrade support, idle timeouts, least-conn, no stickiness needed with bus |
| 17 | How do you handle slow consumers? | Advanced | Back-pressure | Bounded queues, drop/coalesce, disconnect, per-client rate |
| 18 | Mobile apps in background: how do you deliver real-time messages? | Intermediate | Notifications | APNs/FCM push, sync on foreground, battery constraints |
| 19 | Presence ("online" indicator) at scale? | Advanced | Chat | Heartbeat TTL, lazy fan-out to relevant contacts, batching, approximations |

## 10. Worked answers

### Q: WebSocket vs SSE vs long polling — pick one for a live notifications bell and one for a collaborative document.

**Model answer**

**Notifications bell (server → client, a few events/minute/user, 5 M users):** use **SSE** (or WebSocket if the platform already runs a gateway). Reasoning:
- Traffic is one-way; client actions use normal REST.
- SSE runs over plain HTTP: works with existing auth cookies, HTTP/2 (all tabs share one connection), CDNs/proxies (if buffering disabled), and **built-in reconnect with `Last-Event-ID`** gives resumption almost for free.
- Cost model: 5 M connections; 50k–100k/node → ~50–100 nodes; heartbeat comment every ~25 s. Compare with polling every 30 s: 5 M / 30 = 167k req/s of mostly empty responses (each ~500+ bytes of headers) → ~1 Gbps wasted, plus latency up to 30 s.
- Fallback: long polling for clients behind hostile proxies.

**Collaborative document (high-rate bidirectional edits, cursors, presence):** **WebSocket**. Reasoning:
- Both directions at high frequency (keystrokes, cursor positions) — SSE+POST would need a new HTTP request per client message and loses ordering guarantees between the two channels.
- Binary frames for compact CRDT/OT operations; tiny per-message overhead; ping/pong for presence.
- Architecture: sticky-by-document routing (consistent hash on `doc_id`) so one node serializes ops per doc, persist ops to a log, broadcast to subscribers; periodic snapshots; on reconnect resume from last op sequence ([case study](../13-case-studies/18-google-docs-collaborative-editing.md)).

**Follow-ups**
- *What breaks SSE in production?* Proxy buffering, idle timeouts shorter than the heartbeat, HTTP/1.1 connection caps, no replay buffer.
- *Could you use WebSocket for the bell too?* Yes — costs more operational complexity; justified when you already have the gateway and need acks/bidirectional flows (e.g. mark-as-read).
- *What about mobile?* Foreground: socket/SSE; background: APNs/FCM push.

### Q: Design the real-time delivery layer for a chat app with 50 M DAU, ~5 M concurrent connections.

**Model answer**

1. **Requirements:** 1:1 and group chat; delivery in < 500 ms p99 when online; **never lose** a message; ordering per conversation; offline delivery; presence. Estimate: 5 M concurrent; each sends ~1 msg/min and receives ~2/min → ~83k writes/s and ~170k deliveries/s steady; peak 3× → ~500k deliveries/s.
2. **Connection tier:** WebSocket gateways (stateless w.r.t. durable data), ~100k conns each → ~50 nodes (provision ~65). L4 LB in front (TCP pass-through, least-connections, idle timeout 350+ s > heartbeat 30 s), TLS terminated at gateway or LB tier. Auth via short-lived token at handshake.
3. **Routing:** on connect, gateway writes `user → gateway_id` in Redis with TTL (refreshed by heartbeat) and subscribes to the user's topic on the bus (or registry lookup + direct RPC to the gateway).
4. **Send path:** client → gateway → **chat service**: validate, assign `(conversation_id, seq)` (per-conversation counter via partitioned log so ordering is natural — Kafka partition key = conversation id), **persist** to message store (Cassandra/DynamoDB-like, partitioned by conversation), then publish to recipients' gateways. Server **acks** the sender once persisted ("sent ✓").
5. **Receive path:** gateway pushes to the recipient socket; client acks → "delivered ✓✓" event routed back to sender. Unacked messages are retried on reconnect from `last_seq`.
6. **Offline:** inbox + APNs/FCM push with minimal payload; client syncs history on open.
7. **Groups:** fan-out on write for small groups (publish per member topic); for very large groups/channels use fan-out on read or hierarchical fan-out through room shards.
8. **Presence:** heartbeat sets `presence:{user}` TTL 60 s; notify only online contacts who have the chat open, batch updates.
9. **Failure/rollout:** gateway deploys drain gradually (tell clients to reconnect after random 0–60 s); clients backoff + jitter; spare capacity ≥ 1 AZ loss; message store replicated multi-AZ.
10. **Back-pressure:** per-socket bounded queue (e.g. 1000 msgs); on overflow disconnect → client resumes from seq.

**Follow-ups**
- *Exactly-once?* Not possible; at-least-once delivery + client dedupe by `(conversation, seq)/msg_id`.
- *Multi-region?* Region-local gateways, cross-region replication of messages, user "home region" for ordering, global registry or geo-DNS routing ([DNS](01-domain-name-system.md)).
- *E2E encryption impact?* Server can't read content → client-side fan-out of keys (Signal protocol); server still routes ciphertext.

### Q: You expose webhooks to customers. What guarantees do you offer and how do you implement delivery?

**Model answer**

*Guarantee:* **at-least-once**, **no ordering guarantee**, **authenticity** via signatures, **bounded retry window**.

*Pipeline:* domain event → **outbox** table / event log ([CDC & outbox](../12-distributed-systems-advanced/06-gossip-quorum-crdt-and-cdc.md)) → webhook dispatcher consumes → per-endpoint queue (isolate noisy/slow endpoints with **bulkheads** so one dead customer doesn't block others) → HTTP POST with 5–10 s timeout.

*Request:* JSON body with `id` (unique event ID), `type`, `created_at`, `data`; headers `X-Signature: t=<ts>,v1=<hmac>`; consumers verify HMAC with constant-time compare and reject stale timestamps.

*Retries:* treat any non-2xx or timeout as failure; exponential backoff with jitter (e.g. 1 min, 5 min, 30 min, 2 h … up to ~72 h); after the window → DLQ, mark endpoint failing, email the owner, auto-disable after N days; **manual replay** from dashboard/API.

*Consumer side:* respond `2xx` quickly after enqueueing; dedupe by event `id`; don't rely on order — fetch current state via API or compare `version`.

*Security:* SSRF defence on registration (resolve DNS, block RFC1918/link-local/metadata IPs, re-check at delivery, no redirects), secret rotation with overlapping secrets, TLS only, IP allow-list publication (static egress IPs).

*Scale:* rate-limit per endpoint (circuit-breaker when failing), concurrency caps, batch where acceptable.

**Follow-ups**
- *Why not just let customers poll?* Polling costs latency & load; offer both: webhooks for push, **list-events API** for reconciliation after outages.
- *How to handle a customer outage of 2 days?* Backoff retries + events stored; replay API once recovered.
- *Webhook vs message queue?* Webhooks cross trust boundaries over HTTP; queues are internal/subscribed with credentials and offer stronger semantics.

## 11. Interviewer's perspective

- **Probing:** Do you know the *spectrum* of push mechanisms and can you justify one? Do you see that persistent connections are **stateful** and think through routing, reconnects, back-pressure, and durability?
- 🟢 **Green flags:** distinguishes WebSocket vs SSE with reasons; "persist first, then push"; sequence numbers + acks + resume; heartbeats vs idle timeouts; jittered reconnect; connection-per-node math; registry/pub-sub routing; webhook signing/retries/idempotency.
- 🔴 **Red flags:** "just use WebSockets for everything"; no reconnect/resume story; relies on in-memory state for durability; no consideration of slow clients or reconnect storms; thinks webhooks are reliable without retries.
- **Typical follow-up chain:** *which protocol?* → *how many connections per server?* → *how do you reach a user on another node?* → *server crashes?* → *how do you deploy without a stampede?* → *offline users?* → *multi-region?*

## 12. Cheat sheet

1. **Polling** (simple, wasteful) → **long polling** (universal) → **SSE** (one-way, auto-reconnect) → **WebSocket** (full-duplex) → **WebRTC** (P2P media).
2. **WebSocket** = HTTP `Upgrade` → `101` → framed TCP; DIY reconnect/acks.
3. **SSE** = `text/event-stream` + `Last-Event-ID`; disable proxy buffering; use HTTP/2.
4. **Persist first, push second**; client resumes from `last_seq`.
5. Route cross-node with a **registry** (user→gateway) or **pub/sub topics**.
6. **Heartbeat < smallest idle timeout** (NAT/LB); reconnect with **exponential backoff + jitter**.
7. Bound per-connection queues; **drop/coalesce** for slow consumers.
8. **Webhooks:** HMAC-sign, retry with backoff, dedupe by event ID, no ordering promise, SSRF guard.
9. Connection capacity planning: **~50–200k conns/node**, N+30% headroom, plan for AZ-loss reconnect storms.

## 13. Further reading

- [RFC 6455 — The WebSocket Protocol](https://www.rfc-editor.org/rfc/rfc6455) · MDN — [WebSockets API](https://developer.mozilla.org/en-US/docs/Web/API/WebSockets_API)
- MDN — [Server-sent events](https://developer.mozilla.org/en-US/docs/Web/API/Server-sent_events/Using_server-sent_events) and the [WHATWG SSE spec](https://html.spec.whatwg.org/multipage/server-sent-events.html)
- [WebRTC for the Curious](https://webrtcforthecurious.com/) · [webrtc.org](https://webrtc.org/)
- Discord — [How Discord Scaled Elixir to 5,000,000 Persistent Sessions](https://discord.com/blog/how-discord-scaled-elixir-to-5-000-000-persistent-sessions-using-elixir)
- Stripe — [Webhooks best practices](https://docs.stripe.com/webhooks)
- [System Design Primer — Communication](https://github.com/donnemartin/system-design-primer#communication)
- Related: [HTTP/TCP/UDP](03-http-tcp-udp.md) · [RPC/gRPC/REST/GraphQL](04-rpc-grpc-rest-graphql.md) · [Pub/Sub](../07-asynchronism/06-publish-subscribe.md) · [Chat case study](../13-case-studies/11-chat-system-whatsapp.md) · [Load balancers](../04-load-balancing-and-app-layer/01-load-balancers.md)
