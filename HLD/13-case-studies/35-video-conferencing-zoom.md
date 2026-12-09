# Design a Video Conferencing System (Zoom / Google Meet)

> **Difficulty:** Hard · **Frequently reported at / Likely at:** Zoom, Google (Meet), Microsoft (Teams), Cisco (Webex), Meta (Messenger Rooms), Discord, Slack Huddles; a common "real-time media" question for senior roles · **Time budget:** 45 min
> **Roadmap topics exercised:** [Real-time communication (WebSocket, WebRTC)](../03-networking-dns-cdn/05-realtime-communication.md), [HTTP/TCP/UDP/TLS](../03-networking-dns-cdn/03-http-tcp-udp.md), [Load balancing](../04-load-balancing-and-app-layer/01-load-balancers.md), [Pub/sub](../07-asynchronism/06-publish-subscribe.md), [Service discovery](../04-load-balancing-and-app-layer/04-microservices-and-service-discovery.md), [Back pressure](../07-asynchronism/03-back-pressure.md), [Latency vs throughput](../01-foundations/04-latency-vs-throughput.md)

---

## 1. Problem statement & clarifying questions

Design a multi-party video conferencing platform: users create or join a meeting; participants exchange real-time **audio and video**, share their **screen**, chat, and optionally **record**. Latency must be conversational (< 200–400 ms mouth-to-ear), quality must adapt to varying networks, and meetings range from 1:1 calls to webinars with 10 000+ viewers.

| Area | Question | Assumption |
|---|---|---|
| Scale | DAU, concurrent meetings? | 300 M daily meeting participants; peak 30 M concurrent participants; avg meeting 6 people. |
| Meeting size | Max interactive participants? | 1:1 up to **100 interactive** (video), webinars up to 10 000+ view-only participants (via broadcast tier). |
| Media | Video + audio + screen share? | Yes; HD 720p default, 1080p optional; Opus audio. |
| Clients | Browser (WebRTC), desktop, mobile? | All; browser via WebRTC, native SDKs. |
| Features | Chat, recording, virtual backgrounds, captions, breakout rooms? | Chat + recording in scope; AI features mentioned. |
| Latency | Target? | One-way glass-to-glass ≤ 250 ms p95 (≤ 150 ms ideal). |
| Quality | Network adaptation? | Yes: bandwidth estimation, simulcast/SVC, FEC, retransmission. |
| Security | E2EE needed? | Transport-encrypted (DTLS-SRTP) by default; optional E2EE (MLS/Insertable Streams) with feature trade-offs. |
| Geography | Global? | Yes — multi-region media servers with cascading. |

## 2. Requirements

**Functional**
1. Create/schedule/join meetings by link/ID/passcode; waiting room; host controls (mute, remove).
2. Real-time audio and video among participants; active-speaker detection; gallery/speaker views.
3. Screen sharing (low fps, high resolution, text-sharp).
4. In-meeting chat, reactions, raise-hand (signaling channel).
5. Recording to cloud (mixed or per-track), transcripts.
6. Webinar/broadcast mode for large audiences.

**Non-functional**
| Property | Target |
|---|---|
| Latency | < 150 ms one-way ideal; hard ceiling ~400 ms |
| Jitter/loss resilience | Usable audio up to 20–30 % packet loss (FEC/PLC/RED); video degrades gracefully |
| Availability | 99.99 % for joining; running meetings survive a media-server failure with brief (≤ 5 s) glitch |
| Scalability | 30 M concurrent participants; horizontally scale media servers by meeting |
| Bandwidth efficiency | Minimise server egress cost (dominant cost) |
| Quality | Audio prioritised over video; adapt in < 2 s to bandwidth change |
| Security | Encrypted media and signaling, authN/Z for meeting access |

## 3. Capacity estimation

**Per-stream bitrates (typical)**
| Stream | Bitrate |
|---|---|
| Audio (Opus 32–48 kbps wideband, + overhead) | ~40–50 kbps |
| Video 180p / 360p / 720p (VP8/H.264/VP9/AV1, camera) | 150 kbps / 500 kbps / 1.5–2.5 Mbps |
| Screen share (1080p, 5–15 fps) | 0.5–2 Mbps (bursty) |

**Concurrent load**
- 30 M concurrent participants; avg meeting 6 → **5 M concurrent meetings**.
- Each participant uploads: audio (50 kbps) + simulcast video (3 layers: 180p + 360p + 720p ≈ 0.15 + 0.5 + 1.5 ≈ 2.2 Mbps; for many participants sending only 1–2 layers) → assume **1.5 Mbps** average upload. Total ingress to SFUs: 30 M × 1.5 Mbps = **45 Tbit/s** (!!).
- Egress (SFU model): each participant *receives* (N−1) streams but at chosen resolutions — in a 6-person gallery they receive 5 videos at ~360p (0.5 Mbps) + audio 5×50 kbps (mixed or forwarded top-3 speakers) ≈ 2.5 + 0.25 = **~2.75 Mbps**; with large meetings gallery shows 4–25 tiles at 180p. Assume 2 Mbps average → 60 Tbit/s egress. **Total ≈ 100+ Tbit/s** at peak globally. (Zoom reported hundreds of millions of participants/day in 2020; plan for regional distribution across many data centers.)

**Servers**
- A modern SFU server (e.g. 32 cores, 25–100 Gbps NIC) is bounded by packets/s and SRTP crypto; practical planning figure: **~25 Gbps of forwarded media per box** (≈ 7 000 participants at 3.5 Mbps each).
- 30 M participants × (1.5 up + 2 down = 3.5 Mbps) = 105 Tbit/s ÷ 25 Gbps = **~4 200 servers** at 100 % utilisation → provision at ~50 % utilisation plus N+1 per region ≈ **~10 000 SFU servers** across ~20 regions.
- Compare MCU: decoding+compositing 720p per participant costs ~1 CPU core per 2–5 participants → 30 M participants would need 6–15 M cores — impractical, and why MCU is rare. 

**Bandwidth cost (rough):** average load ≈ 40 % of peak → 40 Tbit/s × 86 400 s ≈ 3.5 × 10¹⁸ bits/day ≈ 430 PB/day. At a blended $0.005–0.02/GB (own backbone + peering) that is roughly **$2–9 M/day** — media egress dominates the bill, which is why simulcast layer selection, last-N forwarding, peering and codec efficiency matter so much.

**Signaling & control**
- Meeting joins: 300 M participants/day → 3.5 k joins/s average; peak ×10 at top-of-hour = 35 k/s. Each join ≈ 5–10 signaling messages: trivial (< 400 k msg/s).
- Chat: 1 msg/min per participant at 30 M concurrent = 500 k msg/s peak: low-bandwidth WebSocket fan-out.

**Recording storage:** assume 10 % of meetings are recorded → ~500 k concurrent recorded meetings. A 1080p composite at ~3 Mbps ≈ 1.35 GB/hour per meeting → 500 k × 1.35 GB ≈ **~675 TB written per hour** at peak, order of ~10 PB/day averaged; 30-day default retention ≈ 300+ PB. Use object storage ([S3 design](./33-object-storage-s3.md)) with lifecycle tiering.

## 4. API design

### 4.1 REST (control plane)
```http
POST /v1/meetings                { "topic":"Sprint review","start":"...","duration":60,"passcode":true,"waiting_room":true,"max_participants":100 }
-> 201 { "meeting_id":"812 3456 7890","join_url":"https://meet.example.com/j/8123456789?pwd=...","host_key":"..." }
GET  /v1/meetings/{id}
POST /v1/meetings/{id}/join      { "display_name":"Asha","device":"web","capabilities":{"codecs":["VP8","H264","AV1"],"simulcast":true} }
-> 200 { "participant_id":"p_7","signaling_url":"wss://sig-eu-3.example.com/ws","ice_servers":[{"urls":"stun:turn-eu.example.com:3478"},{"urls":"turns:turn-eu.example.com:443","username":"...","credential":"...(short-lived)"}],"region":"eu-west","token":"<JWT, 60s>" }
POST /v1/meetings/{id}/recording { "mode":"cloud" } ; POST /v1/meetings/{id}/end
```

### 4.2 Signaling (WebSocket, JSON; separate from media)
```json
// client → server
{"type":"offer","sdp":"v=0...","transaction":"t1"}                      // WebRTC SDP offer (publish)
{"type":"subscribe","tracks":[{"participant":"p_9","kind":"video","max_layer":"720p"}]}
{"type":"ice-candidate","candidate":"candidate:..."}
{"type":"mute","kind":"audio","value":true}  {"type":"chat","text":"hi"}  {"type":"raise_hand"}
// server → client
{"type":"answer","sdp":"..."} {"type":"participant_joined","id":"p_9","name":"Ravi"}
{"type":"active_speaker","participant":"p_9","level":0.8} {"type":"layer_change","track":"v7","layer":"360p"}
{"type":"bandwidth_estimate","kbps":1800}
```
- **Media** is *not* over REST/WebSocket: it uses **RTP/SRTP over UDP** (fallback TCP/TLS 443 via TURN), negotiated through ICE/DTLS.
- Auth: short-lived signed join tokens (JWT), TURN credentials time-limited (HMAC), meeting passcodes, per-role permissions.

## 5. Data model

**Control-plane data (relational/KV):**
```sql
user(user_id, email, org_id, plan, ...)
meeting(meeting_id PK, host_id, topic, scheduled_start, passcode_hash, settings JSONB, status, region_hint)
participant_session(session_id, meeting_id, user_id, joined_at, left_at, device, region, sfu_id)   -- partition by meeting_id/time
recording(recording_id, meeting_id, object_key, duration, status, size)
chat_message(meeting_id, ts, sender, text)    -- Cassandra/Dynamo: PK (meeting_id), CK (ts)
```
**Real-time/ephemeral state (in memory, replicated for HA):**
```
Room { meeting_id, sfu_node, participants{ id → {publisher tracks, subscriptions, bwe, last_active_speaker_ts} }, host perms, recording state }
SFU node registry: { node_id, region, load (streams, Mbps, CPU), health, capabilities }  → Redis/etcd with TTL heartbeats
Room → SFU mapping: meeting_id → sfu_node(s)   (consistent assignment; sticky for the meeting lifetime)
```
- **Partition key:** `meeting_id` — everything for a meeting lives on one signaling server and one (or a small cascade of) SFU(s). A meeting is the natural unit of sharding because participants must exchange media with each other. See [sharding](../05-databases/04-sharding-and-partitioning.md).
- **Why not SQL for real-time state:** microsecond-level routing decisions happen in SFU memory; DB only records session logs/analytics asynchronously (Kafka → warehouse).
- **Quality metrics (QoS):** per-participant time-series (RTT, jitter, loss, bitrate, freezes) streamed to a metrics pipeline ([metrics system](./26-metrics-logging-monitoring-system.md)) used for adaptation tuning and dashboards.

## 6. High-level architecture

```mermaid
flowchart TB
    subgraph Clients
        W["Browser (WebRTC)"]
        M["Mobile / Desktop SDK"]
    end
    GLB["Global LB / GeoDNS / Anycast: pick nearest region"]
    W --> GLB
    M --> GLB
    GLB --> API["Meeting API / Gateway (REST)"]
    API --> DB[("Meeting + user DB")]
    API --> SIG["Signaling servers (WebSocket, stateful per room)"]
    SIG <--> RDS[("Redis / etcd: room to SFU map, presence")]
    SIG --> ORCH["Room orchestrator / allocator (picks SFU by load + locality)"]
    ORCH --> SFU1["SFU 1 (media router)"]
    ORCH --> SFU2["SFU 2"]
    W <-->|"SRTP / UDP media (ICE, DTLS)"| SFU1
    M <-->|"SRTP / UDP"| SFU2
    W -.relay if UDP blocked.-> TURN["TURN / relay servers (UDP 3478, TCP/TLS 443)"]
    TURN --> SFU1
    SFU1 <-->|"cascade (SFU-to-SFU, region-to-region)"| SFU3["SFU in another region"]
    SFU1 --> REC["Recording / composer workers (headless RTC clients or RTP forwarders)"]
    REC --> OBJ[("Object storage")]
    OBJ --> TRANS["Transcoding / transcription (async)"]
    SFU1 --> BRD["Broadcast tier: transcoder to HLS/LL-HLS, CDN"]
    BRD --> CDN["CDN for webinar viewers"]
    SFU1 -.stats.-> MET[("QoS metrics pipeline")]
    SIG --> CHAT[("Chat store + pub/sub")]
```

### 6.1 Join flow
1. Client calls `POST /join` → API authenticates, checks the passcode/waiting room, picks a region (nearest to *most* participants or the host; GeoDNS/latency probes), returns a signaling URL, a join token, and ICE servers (STUN/TURN).
2. Client opens WebSocket to a **signaling server**; the room orchestrator allocates (or finds) the **SFU** hosting the room — the first joiner triggers allocation; subsequent joiners get the same SFU (or an edge SFU cascading to it).
3. **WebRTC negotiation:** SDP offer/answer + ICE candidates are exchanged over signaling; ICE tries host/srflx/relay candidates; DTLS handshake derives SRTP keys; media starts flowing within ~1 s.
4. Client **publishes** its audio + simulcast video layers to the SFU; **subscribes** to others' tracks, requesting layers appropriate to tile size/bandwidth.

### 6.2 Media flow (SFU forwarding)
```mermaid
sequenceDiagram
    participant A as Alice (sender)
    participant S as SFU
    participant B as Bob (good network)
    participant C as Carol (weak network)
    A->>S: RTP: audio + video layers L(180p) M(360p) H(720p)
    S->>B: forward H layer (Bob's tile is large)
    S->>C: forward L layer (Carol's downlink is poor)
    C-->>S: RTCP receiver reports / REMB / TWCC feedback
    S->>S: bandwidth estimation, switch Carol's layer at next keyframe
    S-->>A: RTCP: PLI/FIR (need keyframe), NACK handling, bitrate hints
```
The SFU **does not decode** video — it routes encrypted-at-hop RTP packets (rewriting headers/sequence numbers/timestamps), giving low latency (~tens of ms), low CPU, and per-receiver quality control.

## 7. Deep dives

### 7.1 Topology choices: P2P mesh vs MCU vs SFU

| | **P2P mesh** | **MCU** (Multipoint Control Unit) | **SFU** (Selective Forwarding Unit) |
|---|---|---|---|
| Server role | None (signaling + STUN/TURN only) | Decode all → mix/composite → re-encode one stream per receiver | Receive each sender's stream → forward (copy) to subscribers, no transcoding |
| Client upload | N−1 copies (O(N)) | 1 stream | 1 (+simulcast layers) |
| Client download | N−1 streams | 1 composite stream | N−1 streams (can pick layers) |
| Server CPU | ~0 | **Very high** (decode+encode every participant) | Low (packet forwarding) |
| Server bandwidth | ~0 (except TURN) | Medium (1 down per user) | High (N−1 per user) |
| Latency | Lowest (direct) | Highest (+transcode delay 50–150 ms) | Low (+5–30 ms) |
| Scalability | ≤ 4–5 participants | Poor (CPU) | Good — scale out per room |
| Flexibility | — | Any client; layout server-side; legacy SIP/H.323 | Per-receiver layout & quality; needs capable clients |
| Costs | Lowest | Highest | Medium (bandwidth) |
| Used by | 1:1 calls (WebRTC P2P), small groups | Legacy room systems, recording composites, SIP gateways | Zoom, Meet, Teams, Jitsi, LiveKit, mediasoup, Janus |

**Recommendation:** P2P for 1:1 when a direct path exists (saves server cost; fall back to SFU/TURN when NAT blocks or when a third joins), **SFU for group calls**, MCU-like **server-side composition only for recording, SIP/legacy interop, and very large view-only broadcasts** (webinars: composite to HLS and serve via CDN). Zoom's architecture uses a "multimedia router" (SFU-like) with proprietary transport and dedicated optimisations.

**Scaling beyond one SFU: cascading.** A single SFU handles maybe 100–500 simultaneous participant streams depending on layout. For big or geo-distributed meetings, **cascade** SFUs: each participant connects to the nearest edge SFU; edge SFUs exchange a *single copy* of each published track with the origin/other edge SFUs (instead of every client reaching one distant server) → lower latency, one cross-region copy per stream per region, and horizontal scaling. For 10 000-person webinars, only a handful (e.g. ≤ 25–100) speakers are real-time publishers; the rest receive via a CDN-like fan-out (WebRTC fan-out trees or LL-HLS with 2–5 s delay).

### 7.2 WebRTC stack: signaling, ICE/STUN/TURN, DTLS-SRTP

**Signaling** (not defined by WebRTC): WebSocket/HTTPS channel carrying SDP offers/answers, ICE candidates, meeting events. The signaling server is **stateful per room** (maintains the list of participants and subscriptions); scale by sharding rooms (`meeting_id → signaling node` through consistent hashing or an orchestrator) and persisting state in Redis so a replacement node can resume.

**NAT traversal (ICE):**
1. **Host candidates** — local IPs.
2. **Server-reflexive (srflx)** — public IP:port learned from a **STUN** server (STUN: "what is my public address?").
3. **Relay candidates** — **TURN** server relays media when direct/NAT-punching fails (symmetric NAT, corporate firewalls); ~10–20 % of sessions need TURN; offer **TURN over TCP/TLS 443** to traverse firewalls that block UDP.
4. ICE pairs candidates, runs connectivity checks, nominates the best path (prefers direct, then srflx, then relay), and **restarts ICE** on network change (Wi-Fi → LTE) keeping the call alive.

With an SFU on a public IP, the client→SFU path rarely needs a relay except for UDP-blocked networks — then TURN/TCP-443 is used. TURN bandwidth is costly → track % of relayed sessions.

**Security:** **DTLS** handshake authenticates peers (fingerprints in SDP) and derives keys for **SRTP** encryption of RTP. This gives hop-by-hop encryption between client and SFU; the SFU can read headers (and in non-E2EE mode, process media for recording/transcription). **E2EE** (WebRTC Insertable Streams/SFrame, MLS key agreement) encrypts payloads end-to-end so the SFU only sees headers, at the cost of disabling server features (cloud recording, captions, transcoding, some bandwidth adaptations that need keyframe info) and complicating key rotation when participants join/leave.

**Codecs & transport:** Opus (audio, in-band FEC, DTX silence suppression), VP8/VP9/H.264/AV1 (video; hardware encoders on mobile for battery). RTP over UDP: low latency, tolerant of loss; TCP would add head-of-line blocking delays (retransmitting stale frames) → avoid for live media except as last-resort fallback.

### 7.3 Adaptive quality: simulcast, SVC, bandwidth estimation, jitter buffers

**Problem:** receivers have different downlinks and display sizes; one sender can't make everyone happy by encoding a single stream.

**Simulcast:** the sender encodes **the same video at 2–3 resolutions/bitrates** (e.g. 180p/360p/720p) simultaneously, each as an independent RTP stream (own SSRC). The SFU picks which one to forward to each receiver based on (a) receiver's estimated bandwidth, (b) tile size in their UI, (c) whether the speaker is "active". Switching layers requires a **keyframe** (IDR) on the new layer → SFU requests it with RTCP **PLI/FIR**; hence quality switches take 0.5–2 s unless the sender produces periodic keyframes.
- Cost: sender uploads ~1.5–3× the bitrate and encodes thrice (CPU), but servers do no transcoding.

**SVC (Scalable Video Coding, e.g. VP9-SVC / AV1-SVC / H.264-SVC):** one layered bitstream (spatial, temporal, quality layers); SFU simply *drops* higher layers' packets per receiver. More efficient than simulcast (no redundant base layers), instant temporal-layer switching with no keyframe, but needs codec support/hardware decoder compatibility.

**Bandwidth estimation (BWE):** the sender-side congestion control (**Google Congestion Control (GCC)** with transport-wide congestion control (TWCC) feedback, or REMB/NADA/SCReAM) estimates available bandwidth from **delay gradients and loss**: increasing one-way delay → queue building → reduce rate before loss occurs. The SFU runs a similar estimator on each *downlink* and decides allowed layers; the sender adapts the *uplink* from receiver reports. Probing (padding packets) discovers headroom.

**Loss recovery toolkit:**
- **NACK** (retransmit specific lost packets) when RTT is low (< ~100 ms) — cheap; SFU may serve retransmits from its packet cache.
- **FEC** (forward error correction; ULPFEC/FlexFEC, Opus in-band FEC / RED redundant audio) when RTT is high or loss bursty; costs bandwidth overhead.
- **PLI/FIR** keyframe requests when frames are undecodable.
- **PLC** (packet loss concealment) for audio — the decoder synthesises missing frames.
- **Priorities:** audio ≫ screen share text ≫ video; under congestion degrade video resolution → fps → pause video, keep audio.

**Jitter buffer:** UDP packets arrive at variable delays and out of order. The receiver keeps an adaptive **jitter buffer** (audio: NetEQ in WebRTC; video: frame buffer) that delays playout just enough (e.g. 20–200 ms) to reorder and smooth jitter: too small → glitches/freezes; too large → latency. It adapts to measured jitter (target = mean + k × deviation) and uses **time-stretching** (accelerate/decelerate audio without pitch change) to shrink or grow the buffer inaudibly. Lip-sync is maintained via RTCP sender reports mapping RTP timestamps to NTP time per stream (A/V sync). Latency budget for end-to-end: capture 10–30 ms + encode 5–20 + network 20–150 + SFU 5–20 + jitter buffer 20–80 + decode 5–10 + render 10–20 ≈ 100–300 ms.

**Server-side quality features:** last-N / **dominant speaker** selection (forward video of the top 4–9 active speakers at high quality; thumbnails/paused for others) — vital for 50–100 participant meetings: a 100-person gallery would otherwise need 99 downstream video streams. Audio: forward top-3 loudest streams or server-mix audio (cheap) to cut N² audio flows.

### 7.4 Room placement, scaling, and failure handling

**Allocation:** orchestrator chooses an SFU for a new meeting using region proximity to participants (first joiner/host region or predicted from invitees), current load (streams, Mbps, CPU), and capacity reservations; stores `meeting_id → sfu` in Redis with a lease. Meetings are **pinned** to an SFU (state in memory) — no live migration; cascade extra SFUs for overflow or distant participants. Keep headroom since meetings grow unpredictably (a 10-person call can become 100).

**Load metric:** forwarded Mbps + packets/s + CPU (SRTP crypto is CPU-heavy: use AES-NI, batch syscalls, `recvmmsg`, io_uring/DPDK for extreme scale).

**SFU failure:** detection via heartbeat (1–3 s); orchestrator assigns a new SFU; clients receive "reconnect" via signaling, do an ICE restart/renegotiation to the new SFU; roster/subscriptions are rebuilt from signaling state (Redis) — a **2–5 s glitch** and recording continuity handled separately. Signaling server failure: client auto-reconnects WebSocket with the same session token; state in Redis.

**Graceful draining:** for deployments, mark SFU draining → no new rooms; existing meetings finish (wait up to hours) or are migrated at natural boundaries.

**Signaling scalability:** WebSocket connections are long-lived: a signaling server can hold ~50–100 k mostly idle sockets, so 30 M concurrent participants need only ~300–600 signaling servers (plus headroom), with pub/sub (Redis/NATS/Kafka) to fan out roster events across nodes ([pub/sub](../07-asynchronism/06-publish-subscribe.md)).

### 7.5 Recording, broadcast, and large meetings (brief)
- **Cloud recording:** a **recorder** joins the room as a hidden participant (headless Chrome/native client) or receives forwarded RTP from the SFU; composes layout (mixing audio, composing video) → H.264/AAC → chunks to object storage; stored then post-processed (transcode, transcript, thumbnails). Alternative: record **per-track** raw streams and compose offline (cheaper at runtime, flexible layouts).
- **Webinar/broadcast:** the SFU forwards active speakers' streams to an **ingest transcoder** → HLS/DASH ladder → CDN ([CDN](./32-content-delivery-network.md), [video streaming](./13-video-streaming-youtube-netflix.md)); latency 3–10 s (LL-HLS ~2–4 s); attendees' Q&A/polls through a separate signaling channel; promote an attendee to panelist = switch them to the WebRTC path.
- **Breakout rooms:** just new rooms (possibly on different SFUs) with the same signaling session moving participants between them.

## 8. Scaling, bottlenecks & failure modes

| Issue | Impact | Mitigation |
|---|---|---|
| Egress bandwidth dominates | Cost & saturation | Simulcast/SVC layer selection, last-N, cascading, peering/own backbone, codec efficiency (AV1) |
| **Join storm** at top of hour | Signaling/API overload | Autoscale, pre-warm SFU capacity, token bucket, jittered client retries, regional shards |
| SFU hot room (webinar, 1 000-person) | CPU/NIC saturated | Cascade/relay trees, broadcast tier via CDN, cap interactive publishers |
| UDP blocked / corporate proxy | Join failures | TURN over TCP/TLS 443, ICE-TCP, WebSocket media fallback (last resort) |
| Mobile network switch | Call drops | ICE restart, multi-path, keep tokens valid for resume |
| Packet loss/jitter | Frozen/robotic audio | FEC/RED, NACK, PLC, adaptive jitter buffer, reduce video first |
| Keyframe storms (many receivers request PLI) | Sender overload | Rate-limit PLI at SFU, aggregate requests, periodic keyframes |
| Clock/timestamp drift (A/V desync) | Lip-sync issues | RTCP SR mapping, jitter buffer sync |
| Region outage | Many meetings die | Meetings are region-local; failover reallocates new SFUs in neighbouring region (ICE restart); standby capacity ≥ 30 % |
| TURN abuse / credential leakage | Cost, security | Time-limited HMAC credentials, rate-limits, IP allow-lists |
| Participant spam/zoom-bombing | Safety | Passcodes, waiting room, auth-only, host controls, rate limiting ([rate limiter](./03-rate-limiter.md)) |
| Noisy neighbour on SFU | One meeting hogs CPU | Per-room limits, cgroup isolation, load shedding by lowering layers |
| Signaling split-brain | Two nodes think they own a room | Room lease (Redis/etcd with TTL + fencing), single-owner assignments |
| Recording backlog | Delayed deliverables | Queue + autoscaling workers ([queues](../07-asynchronism/01-message-queues.md)) |

**At 10×:** hierarchical cascading across regional PoPs, hardware offload for SRTP/crypto, AV1/SVC to shrink bitrate, edge SFUs inside ISP networks, more aggressive server-side selection (last-N), ML-based bandwidth prediction.

## 9. Trade-offs & alternatives

| Decision | Option A | Option B | Our choice |
|---|---|---|---|
| Topology | P2P mesh | SFU | SFU (P2P for 1:1) |
| Server composition | MCU | SFU | SFU; MCU only for recording/legacy |
| Adaptivity | Simulcast | SVC | Simulcast now (compat), SVC (AV1/VP9) where supported |
| Transport | UDP/SRTP | TCP/WebSocket | UDP; TCP as fallback only |
| Loss recovery | NACK retransmit | FEC | NACK for low RTT, FEC/RED for high RTT/audio |
| E2EE | Always | Optional | Optional, with feature trade-offs |
| Signaling | WebSocket + Redis state | gRPC streams / XMPP / SIP | WebSocket (browser-native); SIP gateway for telephony |
| Placement | Nearest-to-host | Centroid of participants | Start at host/first joiner; cascade distant users |
| Recording | Server composite | Per-track + offline compose | Per-track (flexible), composite for convenience |
| Buy vs build | Managed (Twilio, Agora, Chime SDK, LiveKit Cloud) | Self-host (LiveKit, Jitsi, mediasoup) | Build at scale only if egress economics justify it |
| Consistency | Eventual for roster, strong for room ownership | — | Lease-based ownership ([consensus/locks](../12-distributed-systems-advanced/05-distributed-locking-and-id-generation.md)) |

## 10. Follow-up questions (with answers)

1. **SFU vs MCU vs mesh — why SFU?** Mesh blows up client upload (N−1 copies). MCU needs decode/encode per participant (CPU-heavy, adds 100+ ms). SFU just forwards packets: low latency, scalable, per-receiver quality via simulcast/SVC; cost is higher server egress.
2. **How does WebRTC connect through NATs/firewalls?** ICE gathers host, STUN-derived reflexive, and TURN relay candidates, tests pairs, picks best; TURN over TCP/TLS 443 is last resort. DTLS-SRTP secures the media.
3. **What is simulcast and how does the SFU use it?** Sender publishes multiple resolutions; SFU selects a layer per receiver by bandwidth and UI size; switches at keyframes via PLI. It avoids transcoding at the cost of uplink bandwidth.
4. **How do you handle a receiver with poor bandwidth without hurting others?** Per-receiver downlink estimation at SFU and layer selection; others unaffected because the SFU forwards independent copies. Drop to audio-only in the extreme.
5. **How do you size the jitter buffer?** Adaptive: measure inter-arrival jitter, target playout delay = mean + k·σ (bounded 20–200 ms); time-stretch to adjust; trade latency vs glitches; audio prioritised with NetEQ.
6. **How do you scale a 10 000-person webinar?** Few publishers on SFU; broadcast tier transcodes to HLS/LL-HLS via CDN for viewers (seconds of latency); attendee promotion to WebRTC panelist when needed; chat via pub/sub with sampling/throttling.
7. **What if an SFU crashes mid-meeting?** Heartbeat detects within ~3 s; orchestrator picks a new SFU; clients ICE-restart/renegotiate; roster and subscriptions restored from Redis state; expect a 2–5 s freeze; recorder reconnects to produce a continuous recording with a gap marker.
8. **How would you do end-to-end encryption?** Insertable Streams/SFrame encrypts frames before packetisation; keys exchanged via MLS or signaling with per-epoch rotation on join/leave; SFU can't decode payloads, so server-side recording/transcription/ some bandwidth adaptation are limited.
9. **How do you pick which region/SFU hosts a meeting?** Based on host/first-joiner location, invitee distribution, SFU load, and cost; cascade extra edge SFUs for distant participants so each stream crosses the WAN once.
10. **Why UDP not TCP for media?** TCP's retransmission and in-order delivery add latency spikes (head-of-line blocking) for data that expires in tens of ms; real-time prefers to drop/conceal rather than wait. Use TCP only when UDP is blocked.
11. **How do you detect the active speaker?** RTP header extension carries audio level (RFC 6464) per packet; SFU computes smoothed loudness over ~1 s, picks dominant speaker(s), and notifies clients (and promotes their video layer).
12. **How do you keep audio and video in sync?** RTCP Sender Reports map each stream's RTP timestamp to a shared NTP clock; receiver aligns playout of audio and video via their jitter buffers.
13. **How do you reduce bandwidth cost?** Last-N forwarding, lower default resolution for small tiles, SVC/AV1, DTX for silence, cascading to avoid duplicate cross-region copies, regional peering, only decode what is displayed.
14. **How would you implement chat and reactions?** Over the signaling WebSocket via room-scoped pub/sub; persist to a wide-column store keyed by meeting; rate limit and moderate. Low volume compared to media.

## 11. Level calibration

| Level | Expectations |
|---|---|
| **Mid** | Client–server with signaling + media servers; explains WebRTC basics, STUN/TURN; picks SFU or MCU with rationale; handles join flow and meeting data model; simple scaling by sharding meetings. |
| **Senior** | Detailed topology comparison with numbers; simulcast and bandwidth adaptation; ICE/DTLS-SRTP; jitter buffer, NACK/FEC/PLI; room-to-SFU allocation, cascading, failure recovery; recording and webinar broadcast; bandwidth/capacity math; egress cost awareness. |
| **Staff** | End-to-end QoE engineering (BWE algorithms, SVC/AV1, ML-based adaptation, telemetry-driven tuning); cascade topology design and global cost optimisation (peering, regional PoPs); E2EE design implications; capacity planning with join storms; operational model (draining, canarying media servers, SLOs on freeze rate/MOS); privacy/compliance; build-vs-buy economics. |

## 12. Pitfalls / red flags

- 🔴 Streaming media over TCP/WebSocket/HTTP as the primary path for interactive calls.
- 🔴 Mesh topology for > 4–5 participants; or MCU as the default at scale without CPU math.
- 🔴 Ignoring NAT traversal (no STUN/TURN story).
- 🔴 No adaptation strategy (single fixed bitrate); no mention of congestion control.
- 🔴 Storing real-time room state only in a DB; routing media through app servers.
- 🔴 Treating signaling and media as the same scaling problem (signaling is small and stateful; media is massive).
- 🔴 No plan for SFU failure or region outage; no cascading for global meetings.
- 🔴 Forgetting audio priority and jitter buffering.
- ⚠️ Promising E2EE plus cloud transcription/recording without acknowledging the conflict.

## 13. Roadmap concepts used (cross-links) & sources

**In this repo**
- [Real-time communication: WebSockets, SSE, WebRTC overview](../03-networking-dns-cdn/05-realtime-communication.md) · [HTTP/TCP/UDP/TLS](../03-networking-dns-cdn/03-http-tcp-udp.md) · [DNS & GeoDNS](../03-networking-dns-cdn/01-domain-name-system.md) · [CDN](../03-networking-dns-cdn/02-content-delivery-networks.md)
- [Load balancers](../04-load-balancing-and-app-layer/01-load-balancers.md) · [Service discovery](../04-load-balancing-and-app-layer/04-microservices-and-service-discovery.md) · [Horizontal scaling](../04-load-balancing-and-app-layer/03-horizontal-scaling.md)
- [Pub/sub](../07-asynchronism/06-publish-subscribe.md) · [Message queues](../07-asynchronism/01-message-queues.md) · [Back pressure](../07-asynchronism/03-back-pressure.md) · [Redis](../06-caching/04-redis-and-distributed-caching.md)
- [Latency vs throughput](../01-foundations/04-latency-vs-throughput.md) · [Resiliency patterns](../11-reliability-resiliency-security/02-resiliency-patterns.md) · [Security patterns](../11-reliability-resiliency-security/03-security-patterns.md) · [Distributed locking (room leases)](../12-distributed-systems-advanced/05-distributed-locking-and-id-generation.md)
- Related cases: [Chat system](./11-chat-system-whatsapp.md) · [Video streaming](./13-video-streaming-youtube-netflix.md) · [Google Docs collaboration](./18-google-docs-collaborative-editing.md) · [CDN](./32-content-delivery-network.md) · [Metrics system](./26-metrics-logging-monitoring-system.md) · [Notification system](./09-notification-system.md)
- LLD: [Pub/sub system](../../LLD/06-lld-problems/17-pub-sub-system.md) · [Social network](../../LLD/06-lld-problems/32-social-network.md)

**External sources**
- WebRTC — [webrtc.org](https://webrtc.org/) · [MDN: WebRTC API](https://developer.mozilla.org/en-US/docs/Web/API/WebRTC_API) · [WebRTC for the Curious (free book)](https://webrtcforthecurious.com/)
- IETF — [RFC 8825: WebRTC Overview](https://www.rfc-editor.org/rfc/rfc8825) · [RFC 8445: ICE](https://www.rfc-editor.org/rfc/rfc8445) · [RFC 5389: STUN](https://www.rfc-editor.org/rfc/rfc5389) · [RFC 8656: TURN](https://www.rfc-editor.org/rfc/rfc8656) · [RFC 3550: RTP/RTCP](https://www.rfc-editor.org/rfc/rfc3550) · [RFC 6464: audio level header extension](https://www.rfc-editor.org/rfc/rfc6464)
- Google — [A Google Congestion Control Algorithm for Real-Time Communication (IETF draft)](https://datatracker.ietf.org/doc/html/draft-ietf-rmcat-gcc-02)
- LiveKit — [Docs](https://docs.livekit.io/) · Jitsi — [Videobridge (open-source SFU)](https://github.com/jitsi/jitsi-videobridge)
- mediasoup — [mediasoup.org](https://mediasoup.org/) · Janus — [janus.conf.meetecho.com](https://janus.conf.meetecho.com/)
- webrtcHacks — [webrtchacks.com](https://webrtchacks.com/) (deep-dive articles on simulcast, SVC, SFUs)
- [ByteByteGo system-design-101](https://github.com/ByteByteGoHq/system-design-101) · [system-design-primer](https://github.com/donnemartin/system-design-primer)
