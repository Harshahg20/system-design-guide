# HTTP, TCP, UDP, TLS & "What Happens When You Type a URL"

> **Roadmap node(s):** HTTP, TCP, UDP · **Level:** Beginner → Advanced · **Read time:** ~35 min
> **Prerequisites:** [Domain Name System](01-domain-name-system.md), [Latency vs throughput](../01-foundations/04-latency-vs-throughput.md)

## 1. TL;DR

- **TCP** = reliable, ordered byte stream with connection setup, flow control and congestion control. **UDP** = connectionless datagrams: no guarantees, minimal overhead — you build only what you need on top (QUIC, DNS, VoIP, games).
- **HTTP** is the request/response application protocol of the web. **HTTP/1.1** (text, one request per connection at a time, keep-alive) → **HTTP/2** (binary, multiplexed streams over one TCP connection, header compression) → **HTTP/3** (same semantics over **QUIC/UDP**, removing TCP head-of-line blocking and merging transport+TLS handshakes).
- **TLS 1.3** needs **1 RTT** for a new connection (0-RTT on resumption, with replay caveats). A fresh HTTPS/1.1 or /2 connection costs **TCP 1 RTT + TLS 1 RTT** before the first request byte; HTTP/3 needs **1 RTT** total.
- Latency of small requests is dominated by **round trips**, not bandwidth: reuse connections, multiplex, cache, and terminate close to users (CDN).
- Know the **HTTP semantics** well: methods (safe/idempotent), status codes, caching headers, cookies, CORS basics, keep-alive.
- Be ready to narrate **what happens when you type a URL** in 2–3 minutes with correct layering.

## 2. Why this matters in interviews

- Classic opener: *"What happens when you type google.com into a browser?"* Tests breadth: DNS, TCP, TLS, HTTP, CDN/LB, server, rendering.
- Underpins latency discussions in every case study (why is a mobile user slow? why choose WebSocket vs HTTP? why use gRPC/HTTP2?).
- Follow-ups: "TCP vs UDP for video calls?", "Why is HTTP/3 faster on lossy networks?", "How does a load balancer see TLS?", "What's a SYN flood?".

## 3. Core concepts (from first principles)

### 3.1 Layers (OSI vs TCP/IP) in one table

| OSI layer | TCP/IP layer | Examples | Unit | Typical interview hook |
|---|---|---|---|---|
| 7 Application | Application | HTTP, DNS, gRPC, SMTP, WebSocket | Message | L7 load balancing, API gateways |
| 6 Presentation | (Application) | TLS, encoding (JSON/Protobuf), compression | – | TLS termination |
| 5 Session | (Application) | Sessions, RPC sessions | – | rarely asked separately |
| 4 Transport | Transport | **TCP, UDP, QUIC** (over UDP) | Segment / datagram | L4 load balancing, ports, congestion control |
| 3 Network | Internet | **IP**, ICMP, routing/BGP | Packet | anycast, routing, NAT |
| 2 Data link | Link | Ethernet, Wi-Fi, ARP | Frame | MTU, switching |
| 1 Physical | Link | Fibre, copper, radio | Bits | – |

💡 "L4" and "L7" in load-balancer talk refer to these layers: **L4 = IP + port + TCP/UDP**; **L7 = the HTTP content** (path, headers, cookies). See [Load balancers](../04-load-balancing-and-app-layer/01-load-balancers.md).

### 3.2 TCP — what it gives you

| Feature | Mechanism |
|---|---|
| **Connection** | 3-way handshake (SYN, SYN-ACK, ACK) establishes sequence numbers |
| **Reliability** | Sequence numbers + ACKs + retransmission (timeout / fast retransmit on duplicate ACKs / SACK) |
| **Ordering** | Receiver reassembles by sequence number; delivers bytes in order |
| **Flow control** | Receiver advertises a **window** so a fast sender doesn't overrun a slow receiver |
| **Congestion control** | Sender maintains a **congestion window (cwnd)**: slow start (exponential growth) → congestion avoidance (additive increase, multiplicative decrease); algorithms: Reno, CUBIC, BBR |
| **Teardown** | FIN/ACK exchange (4-way), plus `TIME_WAIT` state on the closer (≈ 60 s on Linux) |

**Costs:** handshake RTT before data, **head-of-line blocking** (one lost packet stalls everything behind it, even independent streams), per-connection kernel state, slow start for short flows.

### 3.3 UDP — what it gives you

Source/destination port, length, checksum — that's it. No handshake, no retransmission, no ordering, no congestion control. Message boundaries are preserved (datagrams), packets may be lost, duplicated, or reordered.

**Use when:** latency matters more than completeness (live voice/video, gaming, telemetry), message is small & single-shot (DNS), you need custom transport semantics (QUIC, WebRTC data channels, game netcode), or multicast/broadcast.

### 3.4 TCP vs UDP

| Aspect | TCP | UDP |
|---|---|---|
| Connection | Connection-oriented | Connectionless |
| Reliability | Guaranteed delivery (retransmits) | Best-effort |
| Ordering | In-order | None |
| Boundaries | Byte stream (no message boundaries) | Datagrams (preserved) |
| Overhead | 20+ byte header, handshake, state | 8 byte header, none |
| Flow/congestion control | Yes | None (app must be a good citizen) |
| Typical uses | HTTP/1.1/2, SSH, DB protocols, email, file transfer | DNS, VoIP, video calls, games, QUIC/HTTP/3, DHCP, NTP |
| Broadcast / multicast | No | Yes |

### 3.5 HTTP semantics (version-independent)

**Request:** method + target + headers + optional body. **Response:** status + headers + optional body.

| Method | Safe (no side effects) | Idempotent | Typical use |
|---|---|---|---|
| GET | ✅ | ✅ | Read a resource |
| HEAD | ✅ | ✅ | Metadata only |
| OPTIONS | ✅ | ✅ | CORS preflight, capabilities |
| PUT | ❌ | ✅ | Replace resource |
| DELETE | ❌ | ✅ | Remove resource |
| POST | ❌ | ❌ (unless you add an idempotency key) | Create / actions |
| PATCH | ❌ | ❌ (can be made so) | Partial update |

| Status family | Meaning | Examples worth knowing |
|---|---|---|
| **1xx** | Informational | 101 Switching Protocols (WebSocket upgrade) |
| **2xx** | Success | 200 OK, 201 Created, 202 Accepted (async), 204 No Content, 206 Partial Content |
| **3xx** | Redirection | 301 Moved Permanently (cached), 302 Found, 304 Not Modified, 307/308 (method-preserving temp/perm) |
| **4xx** | Client error | 400, 401 Unauthenticated, 403 Forbidden, 404, 409 Conflict, 410 Gone, 413, 422, **429 Too Many Requests** |
| **5xx** | Server error | 500, 502 Bad Gateway, 503 Unavailable (+`Retry-After`), 504 Gateway Timeout |

**Important headers:** `Host`, `Content-Type`, `Content-Length`/`Transfer-Encoding: chunked`, `Accept`, `Authorization`, `Cookie`/`Set-Cookie`, `Cache-Control`/`ETag`/`If-None-Match`, `Connection: keep-alive`, `Upgrade`, `X-Forwarded-For`/`Forwarded`, `Origin` (CORS), `Strict-Transport-Security` (HSTS), `Content-Encoding` (gzip/br).

**Statelessness:** each HTTP request is independent; state is carried via cookies, tokens, or server-side session stores ([Horizontal scaling](../04-load-balancing-and-app-layer/03-horizontal-scaling.md)).

## 4. How it works

### 4.1 TCP three-way handshake and connection cost

```mermaid
sequenceDiagram
    participant C as Client
    participant S as Server
    C->>S: SYN (seq=x)
    S-->>C: SYN-ACK (seq=y, ack=x+1)
    C->>S: ACK (ack=y+1) + (can piggyback first data)
    Note over C,S: 1 RTT elapsed before application data is accepted
    C->>S: HTTP request
    S-->>C: HTTP response
```

- **SYN flood:** attacker sends SYNs and never completes → server's half-open queue fills. Mitigations: **SYN cookies**, larger backlog, rate limiting, upstream scrubbing/CDN.
- **TCP Fast Open (TFO)** can carry data in the SYN for repeat connections (limited adoption, middlebox issues).
- **Nagle's algorithm & delayed ACK:** can add ~40 ms stalls for small writes; set `TCP_NODELAY` for latency-sensitive RPC.
- **Slow start:** initial cwnd is typically 10 segments (~14 KB); a new connection can't send a big response in its first RTT — one reason **small pages, warm connections, and CDN-terminated connections** matter.

### 4.2 TLS handshake (TLS 1.2 vs 1.3)

**Goals:** confidentiality (encryption), integrity (MAC/AEAD), authentication (server certificate, optionally client cert for mTLS).

```mermaid
sequenceDiagram
    participant C as Client
    participant S as Server
    Note over C,S: TLS 1.3 full handshake (1 RTT)
    C->>S: ClientHello (supported ciphers, key_share (ECDHE public), SNI, ALPN)
    S-->>C: ServerHello (chosen cipher, key_share) + {Certificate, CertVerify, Finished} (already encrypted)
    C->>S: {Finished} + application data (HTTP request)
    S-->>C: application data
```

Step by step (TLS 1.3):

1. **ClientHello:** supported cipher suites, **key share** (client's ephemeral ECDHE public key), **SNI** (hostname — lets one IP host many certs), **ALPN** (e.g. `h2`, `http/1.1`, `h3`).
2. **ServerHello:** picks suite and sends its key share. Both sides now derive shared secrets (**forward secrecy** via ephemeral keys). Everything after ServerHello is encrypted.
3. **Server Certificate + CertificateVerify + Finished:** the server proves identity: certificate chain (leaf → intermediate → root CA in client trust store), signature over the handshake transcript.
4. **Client verifies** chain, validity period, hostname match (SAN), revocation (OCSP stapling/CRLite style mechanisms), then sends **Finished**; both switch to traffic keys.

| | TLS 1.2 | TLS 1.3 |
|---|---|---|
| Full handshake | 2 RTT | **1 RTT** |
| Resumption | Session IDs / tickets (1 RTT) | PSK tickets (1 RTT) or **0-RTT** early data |
| Key exchange | RSA or (EC)DHE | **(EC)DHE only → forward secrecy always** |
| Cipher suites | Many, includes weak legacy | Small set of AEAD ciphers only |
| Cert encrypted? | No (visible on the wire) | Yes (after ServerHello) |

⚠️ **0-RTT replay:** early data can be replayed by an attacker; only allow idempotent/safe requests with 0-RTT.

**TLS termination** can happen at the CDN/LB (decrypt, inspect L7, re-encrypt to backend or use plain HTTP inside a trusted network) or end-to-end (**TLS passthrough**, the LB works at L4 only). **mTLS** adds client certificates — standard for service-to-service auth in a mesh ([Security patterns](../11-reliability-resiliency-security/03-security-patterns.md)).

**Total setup before first byte of HTTP request (new connection):**

```
HTTP/1.1 or HTTP/2 over TCP + TLS 1.3 : TCP 1 RTT + TLS 1 RTT = 2 RTT  (+ DNS)
HTTP/1.1 or HTTP/2 over TCP + TLS 1.2 : 1 + 2                = 3 RTT  (+ DNS)
HTTP/3 (QUIC, TLS 1.3 integrated)      : 1 RTT                 (+ DNS) ; 0 RTT on resumption
```

At 100 ms RTT (mobile/intercontinental): 300 ms vs 200 ms vs 100 ms before the request is even sent. That's the performance case for TLS 1.3, QUIC, connection reuse and CDNs.

### 4.3 HTTP/1.1 vs HTTP/2 vs HTTP/3

```mermaid
flowchart LR
    subgraph H1["HTTP/1.1"]
      A1["TCP conn 1: req1 → resp1 → req2 → resp2"]
      A2["Browsers open ~6 parallel conns per host"]
    end
    subgraph H2["HTTP/2"]
      B1["ONE TCP conn: multiplexed streams 1,3,5..."]
      B2["HPACK header compression, server push (deprecated in practice)"]
    end
    subgraph H3["HTTP/3"]
      C1["QUIC over UDP: independent streams"]
      C2["TLS 1.3 built in, connection IDs"]
    end
```

| Feature | HTTP/1.1 (1997/99) | HTTP/2 (2015) | HTTP/3 (2022) |
|---|---|---|---|
| Wire format | Text | Binary frames | Binary frames (QPACK headers) |
| Transport | TCP | TCP (+TLS in practice) | **QUIC over UDP** (TLS 1.3 mandatory) |
| Concurrency | 1 outstanding request per connection (pipelining effectively unused) → ~6 conns/host | **Multiplexed streams** on one connection | Multiplexed streams, **independent loss recovery** |
| Head-of-line blocking | App-level (per connection) | Fixed at HTTP layer, **but TCP-level HOL remains** (one lost packet stalls all streams) | **Eliminated across streams** (loss affects only the stream with the lost packet) |
| Header compression | None (repeat cookies each request) | HPACK | QPACK |
| Handshake | TCP + (TLS) | TCP + TLS (2–3 RTT) | 1 RTT (0-RTT resumption) |
| Connection migration | No (IP/port tuple) | No | **Yes** (connection ID survives Wi-Fi→LTE switch) |
| Server push | – | Defined but largely removed from browsers | Defined; little use |
| Typical wins | Simple, universal | Fewer connections, faster page loads, great for gRPC | Better on lossy/mobile networks, faster connection setup |
| Gotchas | Domain sharding hacks, many conns | Single connection loss sensitivity; slow-start sharing | UDP blocked on some networks (fallback to h2); CPU cost; LB/observability tooling less mature |

Negotiation: TLS **ALPN** picks `h2` or `http/1.1`; servers advertise HTTP/3 via the **`Alt-Svc`** header (or HTTPS DNS records), and the browser tries QUIC on subsequent connections, falling back to TCP if needed.

**What HTTP/2 changed for engineers:** stop domain sharding and sprite/concatenation hacks; one connection per origin; **gRPC is built on HTTP/2**; LBs must be HTTP/2-aware because one long-lived connection carries many requests (L4 balancing then pins all traffic to one backend — see [Load balancers](../04-load-balancing-and-app-layer/01-load-balancers.md)).

### 4.4 Keep-alive, pooling, and timeouts

- **Keep-alive** reuses a TCP (and TLS) connection across requests, amortising setup cost; HTTP/1.1 default.
- **Connection pools** in clients (DB, HTTP clients) cap concurrency and avoid handshake storms.
- Set **timeouts everywhere**: connect timeout, read timeout, idle timeout (the backend's keep-alive timeout must be **greater** than the LB's idle timeout, otherwise the backend closes connections the LB is about to reuse and you see random 502s/resets), overall deadline.
- **Retries** must be **idempotent-safe** and use backoff + jitter ([Resiliency patterns](../11-reliability-resiliency-security/02-resiliency-patterns.md)).

### What happens when you type a URL

A strong answer is layered and quantitative. Walk it as a timeline:

```mermaid
sequenceDiagram
    autonumber
    participant B as Browser
    participant D as DNS (recursive → authoritative)
    participant E as CDN Edge / LB
    participant A as App servers
    participant DB as DB / Cache

    B->>B: Parse URL, check HSTS list, HTTP cache, service worker
    B->>D: DNS lookup (cache → resolver → root → TLD → authoritative)
    D-->>B: IP address(es) (A/AAAA, TTL)
    B->>E: TCP SYN / SYN-ACK / ACK (or QUIC Initial)
    B->>E: TLS ClientHello ... Finished (SNI, ALPN=h2/h3)
    B->>E: GET / (HTTP/2 stream)
    alt CDN cache HIT
        E-->>B: 200 (cached HTML/asset)
    else MISS / dynamic
        E->>A: Forward via L7 LB (route by host/path), add X-Forwarded-For
        A->>DB: Read cache / query DB
        DB-->>A: Data
        A-->>E: 200 + HTML/JSON + Cache-Control
        E-->>B: Response
    end
    B->>B: Parse HTML, build DOM, fetch CSS/JS/images (parallel on same h2 connection), CSSOM, layout, paint, run JS
    B->>E: Subsequent XHR/fetch calls (API), possibly WebSocket upgrade
```

1. **URL parsing & local checks.** Browser decides if input is a search or URL; applies **HSTS** (force HTTPS), checks **HTTP cache**, service worker, and maybe uses a preloaded connection.
2. **DNS resolution.** Browser cache → OS cache/hosts → recursive resolver → (root → TLD → authoritative) → IP. Can return multiple IPs / geo-steered IPs ([DNS](01-domain-name-system.md)).
3. **Connection setup.** TCP 3-way handshake (or QUIC). Anycast/GeoDNS probably lands you at a nearby CDN/edge or regional **load balancer**.
4. **TLS handshake** (SNI, ALPN, cert validation, key exchange). Edge terminates TLS.
5. **HTTP request.** `GET / HTTP/2` with Host, cookies, Accept headers. If the CDN has it → served from edge. Otherwise:
6. **Load balancer → app server.** L7 LB picks a healthy backend ([algorithms](../04-load-balancing-and-app-layer/02-load-balancing-algorithms.md)); [API gateway](../04-load-balancing-and-app-layer/05-api-gateway.md) may authenticate/rate-limit; app checks **cache** ([caching](../06-caching/01-caching-fundamentals-and-layers.md)), then **DB**; may call other microservices.
7. **Response.** Status, headers (caching, cookies), compressed body (br/gzip) streamed back; connection kept alive.
8. **Rendering.** Parse HTML → DOM; discover CSS/JS/images → more requests multiplexed over the same connection; build CSSOM → render tree → layout → paint → composite; JS execution may make API calls; **critical rendering path** optimisations (preload, defer, lazy-load) matter.
9. **Later:** keep-alive reuse, caching, WebSocket/SSE upgrade ([real-time](05-realtime-communication.md)), and TLS session resumption on the next visit.

**Typical latency budget (US→EU, RTT 100 ms, cold):** DNS ~100 ms + TCP 100 ms + TLS 100 ms + request/response TTFB 100 ms + server time 50 ms ≈ **450 ms to first byte** — with a CDN edge at 15 ms RTT: ≈ 15×4 + 50 ≈ **110 ms**.

## 5. Real-world examples

- **Google/QUIC → HTTP/3:** QUIC was developed at Google, deployed in Chrome and Google services, then standardised by the IETF ([RFC 9000](https://www.rfc-editor.org/rfc/rfc9000), HTTP/3 in [RFC 9114](https://www.rfc-editor.org/rfc/rfc9114)). Cloudflare, Fastly, Akamai and major browsers support it.
- **gRPC** runs on HTTP/2, using one multiplexed connection with bidirectional streaming (see [next file](04-rpc-grpc-rest-graphql.md)).
- **Slack/Discord/WhatsApp-style realtime:** long-lived TCP/WebSocket connections; mobile apps fight NAT timeouts with heartbeats ([real-time](05-realtime-communication.md)).
- **Zoom/Meet/WebRTC:** media over **UDP** (SRTP) to avoid TCP retransmission stalls; a late audio packet is worthless, so drop it.
- **DNS** uses UDP; **NTP**, **DHCP**, **syslog**, many **game servers** too.
- **Cloudflare/AWS Shield** mitigate SYN floods and amplification attacks (NTP/DNS/memcached reflection) at the edge.

## 6. Hands-on example

### 6.1 Observe each phase with `curl`

```bash
curl -o /dev/null -s -w '
dns:        %{time_namelookup}s
tcp:        %{time_connect}s
tls:        %{time_appconnect}s
ttfb:       %{time_starttransfer}s
total:      %{time_total}s
http:       %{http_version}
' https://example.com/
# try also: --http1.1, --http2, --http3 (if your curl build supports it)

curl -v --http2 https://example.com/ 2>&1 | egrep 'ALPN|TLSv|subject|issuer|HTTP/2'
openssl s_client -connect example.com:443 -servername example.com </dev/null 2>/dev/null | openssl x509 -noout -subject -issuer -dates
```

### 6.2 Minimal TCP vs UDP echo in Python

```python
import socket, threading, time

def tcp_server():
    s = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
    s.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
    s.bind(("127.0.0.1", 9001)); s.listen()
    conn, _ = s.accept()                 # 3-way handshake done by the kernel
    conn.sendall(conn.recv(1024).upper())
    conn.close(); s.close()

def udp_server():
    s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
    s.bind(("127.0.0.1", 9002))
    data, addr = s.recvfrom(1024)        # no connection: just a datagram + sender address
    s.sendto(data.upper(), addr); s.close()

for fn in (tcp_server, udp_server):
    threading.Thread(target=fn, daemon=True).start()
time.sleep(0.2)

c = socket.create_connection(("127.0.0.1", 9001)); c.sendall(b"hello tcp"); print(c.recv(1024)); c.close()
u = socket.socket(socket.AF_INET, socket.SOCK_DGRAM); u.sendto(b"hello udp", ("127.0.0.1", 9002)); print(u.recvfrom(1024)[0]); u.close()
```

### 6.3 Back-of-envelope: page load with different protocols

```
Page: 1 HTML + 40 small assets from one origin, RTT = 80 ms, bandwidth not a bottleneck.

HTTP/1.1, 6 connections:   setup (TCP+TLS1.3) 160 ms + HTML 80 ms
                           + ceil(40/6)=7 waves × 80 ms = 560 ms   ->  ~800 ms
HTTP/2, 1 connection:      160 ms setup + HTML 80 ms + assets multiplexed ~1–2 RTT (≈120 ms)  -> ~360 ms
HTTP/3:                    80 ms setup + 80 ms HTML + ~120 ms         -> ~280 ms
(With 2% packet loss, HTTP/2 over TCP suffers connection-wide stalls; HTTP/3 degrades more gracefully.)
```

### 6.4 NGINX: enabling HTTP/2/3 and keep-alive

```nginx
server {
    listen 443 ssl;
    listen 443 quic reuseport;           # HTTP/3 (nginx built with QUIC support)
    http2 on;
    ssl_protocols TLSv1.2 TLSv1.3;
    add_header Alt-Svc 'h3=":443"; ma=86400' always;
    add_header Strict-Transport-Security "max-age=31536000; includeSubDomains" always;
    keepalive_timeout 75s;
}
```

## 7. Trade-offs & decision guide

| Need | Choose | Why |
|---|---|---|
| Correctness over latency (payments, DB, file transfer) | **TCP** | Ordered reliable delivery built in |
| Real-time media/gaming where late = useless | **UDP** (RTP/WebRTC/custom) | No HOL blocking, app decides what to retransmit |
| Browser-facing web traffic today | **HTTP/2 with HTTP/3 enabled** | Multiplexing, compression; QUIC for lossy/mobile |
| Service-to-service RPC | **gRPC (HTTP/2)** or REST over HTTP/2 | Multiplexed, streaming, schema |
| Legacy clients / simplicity | HTTP/1.1 | Universal, easy to debug |
| Need low TTFB globally | CDN + TLS 1.3 + keep-alive + HTTP/3 | Fewer, shorter round trips |
| Server → client push | WebSocket/SSE | See [real-time](05-realtime-communication.md) |
| Strong service identity | mTLS | Mutual auth, encryption in transit |

## 8. Common pitfalls & anti-patterns

- ❌ **Assuming TCP delivers messages**: it's a **byte stream**; you must frame messages (length-prefix, delimiters, HTTP framing).
- ❌ **Opening a new connection per request** (no pooling) → handshake storms, `TIME_WAIT` exhaustion, ephemeral port exhaustion.
- ❌ **No timeouts** → thread/pool exhaustion cascade.
- ❌ **App keep-alive timeout shorter than the LB idle timeout** → backend closes connections the LB still reuses → intermittent 502/connection reset.
- ❌ **L4-balancing HTTP/2 / gRPC** → one long-lived connection pins all traffic to one backend; use L7 or client-side LB.
- ❌ **Using UDP without congestion control** at scale (you become the problem), or using TCP for real-time media over lossy links.
- ❌ **Ignoring MTU / fragmentation** (large UDP datagrams, PMTU black holes, QUIC uses ~1200 byte min packets).
- ❌ **Sending cookies on static domains**, huge headers (HTTP/1.1 repeats them every request).
- ⚠️ **Treating 301 as temporary** — browsers cache it aggressively. Use 302/307 for reversible redirects ([URL shortener](../13-case-studies/01-url-shortener.md) trade-off: 301 reduces load, 302 preserves analytics).
- ⚠️ **0-RTT on non-idempotent endpoints** → replay vulnerabilities.
- ⚠️ **Trusting `X-Forwarded-For`** from the internet; only trust the last proxy hop you control.

## 9. Interview question bank

| # | Question | Level | Where it shows up | What a strong answer covers |
|---|---|---|---|---|
| 1 | What happens when you type a URL in the browser? | Beginner | Universal opener | DNS → TCP → TLS → HTTP → LB/CDN → app → DB → render; caches at each step; latency numbers |
| 2 | TCP vs UDP — when would you use each? | Beginner | Realtime, streaming | Reliability/order vs latency; examples; QUIC is reliable over UDP |
| 3 | Explain the TCP 3-way handshake. Why 3? | Beginner | Fundamentals | SYN/SYN-ACK/ACK, sequence number sync both ways, half-open attacks |
| 4 | How does TCP handle congestion and flow control? | Intermediate | Throughput questions | Window vs cwnd, slow start, AIMD, CUBIC/BBR, fast retransmit |
| 5 | HTTP/1.1 vs HTTP/2 vs HTTP/3? | Intermediate | API/web perf | Multiplexing, HPACK, HOL blocking at HTTP vs TCP, QUIC, migration |
| 6 | What is head-of-line blocking, at each layer? | Advanced | Deep dive | HTTP/1.1 per-connection, TCP packet loss, how QUIC isolates streams |
| 7 | Walk through the TLS handshake and what each side proves. | Intermediate | Security | Key share, cert chain/SNI/ALPN, forward secrecy, 1-RTT vs 2-RTT, resumption |
| 8 | What's the difference between TLS termination and passthrough? | Intermediate | LB design | L7 visibility vs end-to-end encryption; certs at LB; re-encryption; mTLS |
| 9 | GET vs POST vs PUT vs PATCH; which are idempotent/safe? | Beginner | REST | Table of semantics; idempotency keys for POST |
| 10 | 301 vs 302 vs 307/308 and when would you use each? | Intermediate | URL shortener | Caching behaviour, method preservation, analytics trade-off |
| 11 | What are HTTP keep-alive and connection pooling? Why important? | Beginner | Performance | Handshake amortisation; idle timeouts; pool sizing |
| 12 | A SYN flood is hitting you; what do you do? | Advanced | Security/ops | SYN cookies, rate-limit, scrubbing/CDN, backlog tuning, anycast |
| 13 | Why is `TIME_WAIT` an issue and how do you handle it? | Advanced | Ops scenario | Ephemeral port exhaustion, connection reuse, `SO_REUSEADDR`, pools, avoid short-lived conns |
| 14 | Why do video calls use UDP? | Intermediate | Video conferencing | Late packets useless, jitter buffers, FEC, adaptive bitrate, RTP/SRTP |
| 15 | How does HTTP/3 achieve connection migration? | Advanced | Mobile | Connection IDs not tied to 4-tuple; path validation |
| 16 | How do cookies, sessions, and tokens work over stateless HTTP? | Intermediate | Auth | Set-Cookie, SameSite/HttpOnly/Secure, JWT vs server session |
| 17 | What do CORS and preflight requests do? | Intermediate | Web APIs | Same-origin policy, `Origin`, `Access-Control-*`, OPTIONS preflight cost and caching |
| 18 | Your p99 is high only for first requests of new users. Why? | Advanced | Debugging | DNS + TCP + TLS cold start, slow start, cold caches; mitigations: CDN, keep-alive, preconnect, TLS 1.3, resumption |
| 19 | Why does the LB see 502/504? Differences? | Intermediate | Ops | 502: bad/closed upstream response; 504: upstream timeout; keep-alive mismatch, health, timeouts |

## 10. Worked answers

### Q: What happens when you type `https://www.example.com` in the browser and press Enter?

**Model answer** — I'd structure by layer and give a latency budget:

1. **Browser:** parse URL, check **HSTS** preload (upgrade to HTTPS), local HTTP cache/service worker. If a fresh cached response exists → render with zero network.
2. **DNS** (~1 RTT to resolver if cached; ~3 RTT cold): browser/OS cache → recursive resolver → root → TLD → authoritative. Result may be GeoDNS/anycast-steered to the nearest edge ([DNS](01-domain-name-system.md)).
3. **TCP** (1 RTT) — or **QUIC** if `Alt-Svc`/HTTPS record says h3.
4. **TLS 1.3** (1 RTT; skipped for QUIC since integrated): SNI, ALPN `h2`, certificate chain validation, ECDHE → symmetric keys.
5. **HTTP request:** `GET /` over HTTP/2. CDN edge checks cache → hit returns immediately.
6. **On miss/dynamic:** edge → regional **L7 LB** (health-checked, algorithm) → **API gateway** (authN, rate limit) → app server → **cache** (Redis) → **DB**; responses compressed; `Cache-Control` set.
7. **Render:** HTML parse → DOM; CSS/JS/images discovered → fetched in parallel over the same multiplexed connection; JS executes, may fetch API data; paint. Critical-path optimisations: preconnect, preload, defer JS, lazy images, inline critical CSS.
8. **After:** connection stays alive; TLS ticket stored for 0/1-RTT resumption; assets cached.

*Numbers:* cold, 100 ms RTT to origin: DNS 100 + TCP 100 + TLS 100 + request 100 + server 50 ≈ 450 ms TTFB; with CDN edge at 15 ms: ~110 ms. Subsequent visits: DNS cached, connection reused → ~1 RTT.

**Follow-ups the interviewer will ask**
- *Where could this go wrong/slow?* DNS TTL/misconfig, packet loss + TCP HOL, cert chain too long (extra bytes/RTT, OCSP stalls), large uncompressed payloads, no keep-alive, cache misses stampeding the DB.
- *What changes for mobile?* Higher RTT/loss → HTTP/3, fewer origins, connection migration, radio wake-up latency, aggressive caching, offline-first.
- *What if the user is behind a corporate proxy?* CONNECT tunnelling, TLS interception, h3 blocked → fallback to h2.

### Q: Compare HTTP/1.1, HTTP/2 and HTTP/3. Why does HTTP/3 exist if HTTP/2 already multiplexes?

**Model answer**

- **HTTP/1.1:** one request at a time per connection; browsers open ~6 connections per host → handshake overhead, HOL blocking at HTTP level; text headers repeated verbatim.
- **HTTP/2:** same semantics, binary framing, **many concurrent streams over one TCP connection**, HPACK header compression, stream prioritisation. Fixes HTTP-level HOL blocking and cuts connection count.
- **Residual problem — TCP HOL blocking:** TCP guarantees one ordered byte stream. If packet #7 is lost, bytes of *all* streams after it sit in the kernel buffer until the retransmit arrives, even if they belong to unrelated streams. On 1–2% loss paths (mobile, Wi-Fi), a single connection can perform *worse* than six HTTP/1.1 connections.
- **HTTP/3 = HTTP semantics over QUIC (UDP):** QUIC implements streams, loss recovery and congestion control in user space with **per-stream ordering** → a lost packet only blocks its own stream. Also **integrates TLS 1.3** (1-RTT setup, 0-RTT resumption), uses **connection IDs** (survive IP change), makes transport headers mostly encrypted (resists ossification), and is easier to evolve since it lives in user space not kernel/middleboxes.
- **Costs:** higher CPU per byte (user-space UDP, encryption of every packet; UDP offload improving), UDP blocked/throttled on some networks (fallback to h2), less mature debugging tooling, and L4 LBs must route by connection ID.

*Recommendation:* serve **HTTP/2 + HTTP/3 together** (advertise `Alt-Svc`); fall back gracefully. Gains are largest for high-RTT, lossy, mobile users; data-centre east-west traffic over low-loss networks sees little benefit.

**Follow-ups**
- *Does HTTP/3 make connections faster or only more robust?* Both — one handshake RTT less than h2 and 0-RTT resumption, plus resilience to loss.
- *Why UDP rather than a new transport protocol?* Middleboxes/NATs only reliably pass TCP/UDP; user-space deployment avoids waiting for OS/middlebox upgrades.
- *Is server push worth using?* Practically no — removed/disabled in major browsers; use `103 Early Hints`/preload.

### Q: You run a global API. Users in Asia report 600 ms latency to first byte, but server time is 40 ms. Diagnose and fix.

**Model answer**

*Diagnose:* separate **network** from **server** time using `curl -w` or Real-User-Monitoring: DNS, connect, TLS, TTFB. 600 ms − 40 ms server = 560 ms of network time. If the user is ~140 ms RTT from the origin (plausible Asia → US-East), that is **4 sequential round trips**: TCP (1) + TLS 1.2 (2) + request (1), with DNS on top if cold.

*Fixes (ordered by payoff):*
1. **Terminate close to users:** CDN/edge or regional PoP terminates TCP+TLS at ~10–20 ms; edge keeps **warm persistent connections** to origin → user pays 4 × 15 ms ≈ 60 ms of handshakes plus one long-haul RTT on a miss.
2. **TLS 1.3 + session resumption + HTTP/3** to cut setup RTTs; enable OCSP stapling, shrink cert chain.
3. **Connection reuse:** keep-alive, client-side pooling, HTTP/2 multiplexing; `preconnect` hints for web.
4. **Cache** what you can at the edge (short TTL GETs), compress payloads.
5. **Multi-region deployment** (active-active) with GeoDNS/anycast for dynamic reads, if data replication and consistency allow ([CAP](../02-cap-consistency-availability/01-cap-theorem.md), [replication](../05-databases/03-replication.md)).
6. Reduce **round trips in the API itself:** batch endpoints, GraphQL/BFF aggregation ([API styles](04-rpc-grpc-rest-graphql.md)), avoid sequential dependent calls.

*Result estimate:* with an edge ~15 ms away, handshakes cost ≈ 3 × 15 = 45 ms; the request is ≈ 15 ms. A cached response ≈ 60–75 ms total. An uncached one adds one warm edge→origin round trip (~140 ms) + 40 ms server time ≈ 255 ms. A returning user with a warm connection ≈ 1 RTT (~15 ms) + server time.

**Follow-ups**
- *Why not simply buy a faster server?* The delay is the speed of light and RTT count.
- *What if all writes must go to the US?* Accept long-haul for writes, serve reads locally, acknowledge asynchronously where allowed, or place leader per region/geo-partition users.

### Q: When would you pick UDP over TCP? Make the case for video conferencing.

**Model answer**

Real-time media has a **deadline**: an audio packet that arrives 400 ms late is worse than lost, because the playout buffer has moved on. TCP's guarantees fight this: a lost packet blocks everything behind it (HOL), retransmission adds ≥1 RTT, and congestion control collapses throughput after loss. So WebRTC uses **RTP/SRTP over UDP**, adding only what it needs: sequence numbers/timestamps for ordering and jitter buffers, **FEC** and selective **NACK** retransmission for important frames (keyframes), **bandwidth estimation** (GCC) for congestion adaptation, and **simulcast/SVC** to adapt quality per receiver. Signalling (SDP offers, ICE candidates) goes over HTTPS/WebSocket (TCP). Where UDP is blocked (some firewalls), **TURN over TCP/TLS 443** is the fallback — at a quality cost.

**Follow-ups**
- *Then why is HTTP/3 over UDP?* QUIC re-implements reliability *per stream* in user space so it's reliable yet avoids cross-stream HOL.
- *How do you handle NAT?* STUN to discover public mapping, ICE to try candidate pairs, TURN relay as last resort.
- *Streaming (not conferencing) like Netflix?* HTTP over TCP/QUIC with buffers of seconds — it can afford retransmits.

## 11. Interviewer's perspective

- **Probing:** Do you reason in **round trips**? Can you place L4/L7, TLS and caches correctly in the path? Do you know *why* protocols evolved, not just buzzwords?
- 🟢 **Green flags:** quotes RTT counts and what they cost; distinguishes HOL blocking at HTTP vs TCP; knows ALPN/SNI/Alt-Svc; notes idempotency and retries; talks about timeouts and pooling; acknowledges trade-offs of 0-RTT and UDP blocking.
- 🔴 **Red flags:** "UDP is faster so use it for everything"; "HTTP/2 uses UDP"; can't explain handshake; no mention of DNS/TLS in "type a URL"; doesn't know what a load balancer does at L4 vs L7; thinks HTTPS only encrypts the body.
- **Typical follow-up chain:** *type a URL* → *why is the first load slow?* → *what does TLS 1.3 change?* → *HTTP/2 vs 3?* → *how do you load balance gRPC?* → *how do you handle a million idle connections?* ([real-time](05-realtime-communication.md)).

## 12. Cheat sheet

1. **TCP = reliable ordered stream** (handshake, ACKs, flow + congestion control). **UDP = datagrams, no guarantees.** QUIC = reliable streams over UDP.
2. New HTTPS connection cost: **TCP 1 RTT + TLS 1.3 1 RTT** (TLS 1.2: 2) ; **HTTP/3: 1 RTT**, 0-RTT resumption.
3. **HTTP/2** multiplexes streams on one TCP connection (but TCP HOL blocking remains); **HTTP/3** isolates stream loss.
4. **Safe**: GET/HEAD/OPTIONS. **Idempotent**: + PUT/DELETE. POST isn't (use idempotency keys).
5. 301 = cached permanent; 302/307 = temporary; 304 = use your cached copy; 429 = rate-limited; 502 vs 504 = bad vs slow upstream.
6. **Reuse connections**, set **timeouts**, **backend keep-alive > LB idle timeout**.
7. L4 LB sees IP/port; L7 LB sees HTTP. **L4 + HTTP/2/gRPC → connection pinning.**
8. Put TLS termination at the edge/CDN to cut RTTs; use **mTLS** between services.
9. Real-time media → **UDP**; correctness-critical data → **TCP**.
10. "Type a URL" = **DNS → TCP → TLS → HTTP → edge/LB → app → cache/DB → render**.

## 13. Further reading

- MDN — [HTTP overview](https://developer.mozilla.org/en-US/docs/Web/HTTP/Overview) and [HTTP caching](https://developer.mozilla.org/en-US/docs/Web/HTTP/Caching)
- [RFC 9110 — HTTP Semantics](https://www.rfc-editor.org/rfc/rfc9110), [RFC 9113 — HTTP/2](https://www.rfc-editor.org/rfc/rfc9113), [RFC 9114 — HTTP/3](https://www.rfc-editor.org/rfc/rfc9114), [RFC 9000 — QUIC](https://www.rfc-editor.org/rfc/rfc9000), [RFC 8446 — TLS 1.3](https://www.rfc-editor.org/rfc/rfc8446)
- Ilya Grigorik — [High Performance Browser Networking](https://hpbn.co/) (free online)
- Cloudflare — [What happens in a TLS handshake?](https://www.cloudflare.com/learning/ssl/what-happens-in-a-tls-handshake/)
- [System Design Primer — HTTP, TCP, UDP](https://github.com/donnemartin/system-design-primer#communication)
- Related: [DNS](01-domain-name-system.md) · [CDN](02-content-delivery-networks.md) · [RPC/gRPC/REST](04-rpc-grpc-rest-graphql.md) · [Real-time](05-realtime-communication.md) · [Load balancers](../04-load-balancing-and-app-layer/01-load-balancers.md)
