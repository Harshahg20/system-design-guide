# Design a Chat System (WhatsApp / Messenger / Slack-style)

> **Difficulty:** Hard · **Frequently reported at:** Meta, Google, Amazon, Microsoft, Uber, Discord, Slack, ByteDance, Apple (one of the top-3 most-asked HLD questions; asked as "WhatsApp", "Messenger", "Slack", "Discord") · **Time budget:** 45–60 min
> **Roadmap topics exercised:** [Real-time communication: WebSockets, SSE, long polling](../03-networking-dns-cdn/05-realtime-communication.md) · [Message queues & Pub/Sub](../07-asynchronism/06-publish-subscribe.md) · [Sharding](../05-databases/04-sharding-and-partitioning.md) · [NoSQL (wide-column)](../05-databases/02-nosql-types.md) · [Time, clocks & ordering](../12-distributed-systems-advanced/03-time-clocks-and-ordering.md) · [Consistency patterns](../02-cap-consistency-availability/03-consistency-patterns.md) · [Load balancing](../04-load-balancing-and-app-layer/01-load-balancers.md)
> **Related:** [Notification system](09-notification-system.md) (offline push) · [Unique ID generator](06-unique-id-generator.md) · [Video conferencing](35-video-conferencing-zoom.md) · [Instagram](12-instagram-photo-sharing.md) · LLD: [Pub/Sub system](../../LLD/06-lld-problems/17-pub-sub-system.md)

## 1. Problem statement & clarifying questions

> "Design a chat application supporting 1:1 and group messaging with delivery/read receipts, presence, media sharing, multi-device support and offline delivery."

Chat looks like "just WebSockets", but the difficulty is *stateful* infrastructure: **hundreds of millions of long-lived connections**, **routing a message to whichever server holds the recipient's socket**, **ordering and exactly-once-feeling delivery over an unreliable network**, **offline users**, **group fan-out**, and (for WhatsApp) **end-to-end encryption** where the server cannot read content.

| Group | Question | Assumption |
|---|---|---|
| Scope | 1:1, groups, channels (Slack/Discord)? | **1:1 + groups** (≤ 1 024 members, WhatsApp-like 1 024 / 256); large broadcast channels out of scope (mention) |
| Features | Text, media, voice notes, receipts (sent/delivered/read), typing, presence, reactions, edit/delete? | Text + media + receipts + typing + presence + delete-for-everyone; calls out of scope |
| Scale | DAU? messages/day? | **500 M DAU**, **40 messages sent/user/day** ⇒ **20 B messages/day** |
| Concurrency | Peak concurrent connections? | **~40 % of DAU online at peak ≈ 200 M** concurrent |
| Latency | Delivery to online recipient? | **p99 < 200 ms** (same region), < 500 ms cross-region |
| Reliability | Message loss? | **Never lose an acked message**; at-least-once transport + dedupe ⇒ exactly-once *effect* |
| Ordering | Per conversation? Global? | **Per-conversation total order** (same order for all participants); no global order |
| History | Server-side history? Multi-device? | Yes: sync across up to 4 linked devices; retention policy (e.g. server keeps undelivered 30 d; history for Slack-style forever) |
| Security | E2E encrypted? | **Yes (Signal protocol)** — server stores ciphertext only |
| Platforms | Mobile, web, desktop | All; mobile networks flaky (NAT timeouts, handovers) |
| Availability | Target? | 99.99 %; degrade gracefully (presence/typing are best-effort) |

## 2. Requirements

**Functional**
1. Send/receive 1:1 and group text messages in real time; media via attachments (URL to blob store).
2. Delivery receipts: **sent (✓) → delivered (✓✓) → read (blue ✓✓)**.
3. Presence (online/last seen) and typing indicators — best effort.
4. Offline delivery: messages queued until the recipient reconnects; push notification wake-up.
5. Multi-device sync; message history retrieval; search (optional); delete/edit.
6. Group management: create, add/remove, admin roles.

**Non-functional**
- **Low latency** real-time path; **high availability**; **durability** of acked messages.
- **Ordering** within a conversation; **idempotent** sends (client retries safe).
- **Scalability** to 10⁸–10⁹ connections: horizontally scalable stateless services + sharded stateful connection tier.
- **Efficiency** on mobile: battery/bandwidth-friendly protocol, compact binary framing, heartbeat tuning.
- **Privacy/security**: E2EE, minimal metadata retention, abuse controls.

## 3. Capacity estimation

**Messages**
- 20 B messages/day ÷ 86 400 ≈ **231 K msgs/s** average; peak ×2–3 ≈ **500–700 K msgs/s** (evenings/new year's eve spikes ×5+).
- Group fan-out: assume 30 % of messages are in groups with avg 15 members → average recipients per message ≈ 0.7 × 1 + 0.3 × 14 (excluding sender) = 4.9 ≈ **5**. Deliveries/s ≈ 231 K × 5 ≈ **1.15 M deliveries/s** (peak ~3 M). The *server-side fan-out* is the real write volume.

**Connections**
- 200 M concurrent connections at peak. A tuned server (Erlang/BEAM at WhatsApp; Netty/Go/C++ elsewhere) can hold ~ **0.5–2 M** idle sockets (WhatsApp famously reported 1–2 M per box); conservative real-world with TLS, app logic, memory 20–50 KB/conn: **250 K connections/server** ⇒ 200 M / 250 K = **800 gateway servers** (+ 30 % headroom ≈ **1 100**). Memory per node ≈ 250 K × 20 KB = 5 GB for buffers/state — OK on a 64 GB box.
- **Connection churn**: mobile clients reconnect often; say 5 reconnects/day → 500 M × 5 / 86 400 ≈ 29 K connects/s (TLS handshakes!) → need handshake offload/session resumption and rate limiting to avoid reconnect storms.
- **Heartbeats**: ping every 30–60 s per connection → 200 M / 45 s ≈ **4.4 M pings/s** cluster-wide (tiny frames; but significant CPU → adaptive keepalive, piggyback on traffic).

**Storage**
- Message record: msg_id 8 B + conv_id 8 B + sender 8 B + ts 8 B + ciphertext avg 100–200 B + metadata ~50 B ≈ **~300 B** (E2EE ciphertext overhead included).
- If the server keeps history (Messenger/Slack/Discord style): 20 B × 300 B = **6 TB/day ≈ 2.2 PB/year** (×3 replication ≈ 6.6 PB). WhatsApp style (device is the store; server holds only *undelivered* messages ≤ 30 d): if ~5 % undelivered at any time ≈ 1 B msgs ≈ **0.3 TB** hot queue — orders of magnitude cheaper. State this choice explicitly: it is a product/privacy decision with a 1000× cost impact.
- Media: assume 10 % of messages carry media avg 200 KB (compressed images/voice) → 2 B × 200 KB = **400 TB/day** → object storage + CDN (separate pipeline; E2E encrypted blob with key in the message).
- Per-user inbox metadata (cursor, devices, keys): 500 M × ~5 KB = 2.5 TB.

**Bandwidth**: messages 1.15 M deliveries/s × ~400 B (with framing) ≈ **460 MB/s ≈ 3.7 Gbit/s** egress from gateways (media dominates elsewhere via CDN).

**Presence**: 200 M online users; each has avg 200 contacts but only *interested watchers* subscribed — naive broadcast of every status change = 200 M × changes/day × 200 → explosive (see §7.3).

## 4. API design

**Transport**: persistent **WebSocket over TLS** (or MQTT / custom XMPP-derived binary protocol like WhatsApp's) for real-time; **HTTPS REST** for non-real-time (history, media upload URLs, group admin, key bundles). Binary framing (protobuf) not JSON for efficiency.

```text
# --- WebSocket frames (protobuf, shown as JSON) ---
C→S  {"t":"send","cid":"c_77","client_msg_id":"b6f1…(uuid)","to":{"conv":"conv_9"},"body":<ciphertext>,"ts_client":1732838400}
S→C  {"t":"ack","client_msg_id":"b6f1…","msg_id":"1796413948123750400","seq":10452,"status":"sent","ts_server":1732838400123}
S→C  {"t":"msg","conv":"conv_9","msg_id":"1796…","seq":10452,"from":"u_12","body":<ciphertext>,"ts":…}
C→S  {"t":"recv","conv":"conv_9","up_to_seq":10452}          # delivered receipt (batched)
C→S  {"t":"read","conv":"conv_9","up_to_seq":10452}          # read receipt (batched)
C→S  {"t":"typing","conv":"conv_9","state":"start"}          # ephemeral, not persisted, rate-limited
S→C  {"t":"presence","user":"u_12","state":"online|offline","last_seen":…}
C→S  {"t":"ping"} / S→C {"t":"pong"}
```

```http
# --- REST ---
GET  /v1/conversations/{id}/messages?before_seq=10452&limit=50     # history (cursor by seq)
GET  /v1/sync?since=<device_cursor>                                # offline catch-up (batched, resumable)
POST /v1/media/upload-url        -> { upload_url (pre-signed), media_id }       # then send message with media_id + key
POST /v1/groups                  { name, member_ids[] }  -> 201 { group_id }
PUT  /v1/groups/{id}/members     { add:[...], remove:[...] }
GET  /v1/keys/{user_id}/bundle   # E2EE prekey bundle (identity key, signed prekey, one-time prekey)
POST /v1/devices                 { push_token, platform, device_pubkeys } 
```

**Key semantics**
- **`client_msg_id` (UUID/ULID) is the idempotency key**: if the client retries after a timeout the server returns the *same* `msg_id/seq` (dedupe window ≥ 24 h per sender).
- Server assigns the authoritative **`msg_id`** (Snowflake, [ID generator](06-unique-id-generator.md)) and per-conversation **`seq`** (monotonic).
- Client acks (`recv`) are **cumulative** (`up_to_seq`) to cut ack traffic.

## 5. Data model

**Access patterns**: append message to conversation; read latest N of a conversation; read messages after cursor (sync); per-user list of conversations (inbox) ordered by last activity; membership of a group; receipts.

| Data | Store | Key / partition | Notes |
|---|---|---|---|
| **Messages** | Wide-column (Cassandra/ScyllaDB — Discord moved Cassandra→Scylla; HBase at Facebook Messenger) | PK `((conv_id, bucket), seq DESC)` where `bucket` = time window (e.g. 10 days) to bound partition size | Partition by conversation → one-partition reads for history; **bucketing** prevents unbounded partitions |
| **Inbox / undelivered queue** (per device) | Same store or Redis+disk | PK `(user_id, device_id)`, CK `seq` | What the server must deliver; deleted once acked (WhatsApp model) |
| **Conversation / group metadata** | Sharded SQL (MySQL/Postgres) or KV | `conv_id`; members table `(conv_id, user_id, role, joined_seq)` | Strong consistency for membership changes |
| **User ↔ conversations (inbox list)** | KV / wide-column | PK `user_id`, CK `last_activity DESC` | Updated on every message (write amplification!) → batch/denormalise |
| **Receipts** | Compact bitmap/cursor per (conv, user): `last_delivered_seq`, `last_read_seq` | PK `(conv_id, user_id)` | Cursors, not per-message rows (O(users) vs O(messages × users)) |
| **Presence / session routing** | **Redis** (in-memory, TTL) | `session:{user}:{device} → gateway_id` (TTL 2× heartbeat); `presence:{user}` | Ephemeral, rebuilt on reconnect |
| **Devices & push tokens** | KV | `user_id` | For offline wake-ups |
| **Key material (E2EE)** | KV (secure) | `user_id/device_id` → identity key, signed prekey, one-time prekeys | Server stores *public* keys only |
| **Media** | Object store + CDN | `media_id` | Encrypted blob; hash for dedupe is incompatible with E2EE unless convergent—usually skipped |
| **Search index** (optional) | Elasticsearch / on-device | | With E2EE, search must be on-device |

```text
messages(conv_id, bucket, seq, msg_id, sender_id, ts, type, ciphertext, reply_to, deleted)
  PRIMARY KEY ((conv_id, bucket), seq)  WITH CLUSTERING ORDER BY (seq DESC)
conversation_state(conv_id PK, next_seq counter-ish owned by a single sequencer, last_msg_ts)
receipts(conv_id, user_id, last_delivered_seq, last_read_seq)
```
**Why wide-column?** Append-heavy, time-ordered, partitioned by conversation, massive volume, tunable consistency, linear scale ([NoSQL types](../05-databases/02-nosql-types.md), [KV store design](04-distributed-key-value-store.md)). Discord's published migration (Cassandra → ScyllaDB, trillions of messages) used exactly the `(channel_id, bucket)` partitioning to cap partition sizes.

## 6. High-level architecture

```mermaid
flowchart TB
    subgraph Clients
        A["Alice (phone, WS)"]
        B["Bob (phone, WS)"]
        BW["Bob (web, WS)"]
    end
    A --> LB["L4 LB / GeoDNS (TLS passthrough or terminate)"]
    B --> LB
    BW --> LB
    LB --> G1["Chat Gateway 1 (WebSocket conn server)"]
    LB --> G2["Chat Gateway 2"]
    LB --> GN["Chat Gateway N"]
    G1 --> SR[("Session Registry (Redis): user,device -> gateway")]
    G1 -->|"gRPC / publish"| MS["Message Service (stateless): auth, validate, dedupe, assign seq/msg_id"]
    MS --> IDG["ID / Sequencer"]
    MS --> MDB[("Message store (Cassandra / Scylla)")]
    MS --> K[["Kafka: msg-events (partition by conv_id)"]]
    K --> DLV["Delivery workers: resolve recipients, find gateway(s), push"]
    DLV --> SR
    DLV -->|"route to gateway holding recipient socket"| G2
    DLV -->|"recipient offline"| INB[("Per-device inbox / pending queue")]
    DLV --> PN["Push Notification Service (APNs / FCM)"]
    G1 --> PRES["Presence Service"]
    PRES --> SR
    MS --> GRP["Group Service (membership)"]
    GRP --> GDB[("Group / user DB (sharded SQL)")]
    A -->|"upload"| OBJ[("Media Store (S3) + CDN")]
    K --> SRCH["Search indexer / analytics / moderation (metadata only)"]
```

**1:1 message flow (online recipient)**
```mermaid
sequenceDiagram
    participant A as Alice
    participant GA as Gateway A
    participant MS as Message Service
    participant DB as Message Store
    participant K as Kafka
    participant D as Delivery worker
    participant SR as Session Registry
    participant GB as Gateway B
    participant B as Bob
    A->>GA: send(client_msg_id, conv, ciphertext)
    GA->>MS: forward (authenticated)
    MS->>MS: dedupe(client_msg_id), authz, assign msg_id + seq
    MS->>DB: append message (quorum write)
    MS->>K: publish MessageCreated(conv, seq)
    MS-->>GA: ack(msg_id, seq)
    GA-->>A: ack status=sent (✓)
    K->>D: consume
    D->>SR: lookup Bob's sessions
    SR-->>D: gateway B (phone), gateway X (web)
    D->>GB: deliver msg
    GB->>B: msg frame
    B-->>GB: recv up_to_seq
    GB->>MS: delivered receipt
    MS-->>GA: receipt event -> Alice sees ✓✓
```

**Offline recipient**: delivery worker finds no session → append to `pending(user, device)` inbox → send push (via [notification system](09-notification-system.md)) with *minimal* payload (privacy: "New message") → on reconnect device calls sync with `since` cursor and receives backlog in order, then acks.

**Where state lives**: gateways hold only sockets (soft state, recoverable by reconnecting); everything durable is in Message store/Kafka; routing info in Redis with TTL. Any gateway can die; clients reconnect via LB to another within seconds.

## 7. Deep dives

### 7.1 Connection layer: WebSockets at 200 M scale

- **Why WebSocket (vs long polling/SSE)?** Bidirectional, low per-message overhead (2–14 B frame header), supports server push; long polling wastes handshakes and latency; SSE is server→client only. WhatsApp uses a custom XMPP-derived protocol over TCP+TLS (Noise-based handshake); Messenger used MQTT for battery-efficiency. See [real-time comms](../03-networking-dns-cdn/05-realtime-communication.md).
- **Stateful LB**: L4 load balancers (consistent hashing or least-connections) route new connections; no HTTP-style affinity per request needed. Use **connection draining** for deploys: tell clients to reconnect elsewhere gradually (jittered) to avoid herds.
- **Routing a message to the right gateway**: when a device connects the gateway writes `session:{user}:{device} = gateway_id` in Redis (TTL 90 s, refreshed by heartbeat) and removes it on clean disconnect. To deliver: look up all sessions of the recipient → send to each gateway via internal RPC or a **per-gateway Kafka/Redis Pub/Sub channel** (`gw:{id}`) the gateway subscribes to. Alternative: **consistent-hash users to gateways** (user→gateway by `hash(user_id)`) so routing needs no registry but connections must be proxied to the "home" node (extra hop; harder with multi-device).
- **Scaling sockets**: C10M techniques: epoll/kqueue, small per-connection memory (Erlang processes ~ 2–3 KB; Go goroutine 2–8 KB; avoid per-connection threads), kernel tuning (file descriptors, `tcp_mem`, ephemeral ports — needs multiple IPs/ports per server on the *client side of proxies*), TLS offload or session resumption (TLS 1.3 0-RTT carefully), keepalive tuning (NAT timeouts often 30–60 s on mobile carriers; ping every ~25–45 s or adapt).
- **Reconnect storms**: after a gateway/region failure 10 M clients reconnect at once → exponential backoff + jitter on the client, connection admission control (token bucket at LB), auth tokens cached, and capacity headroom (≥ 30 %). See [rate limiter](03-rate-limiter.md).
- **Protocol robustness**: sequence-numbered frames and `resume` tokens so a brief drop doesn't force full re-sync; compress (permessage-deflate selectively); backpressure per socket (bounded send queue; slow consumers get disconnected).
- **Gateways are thin**: parse frames, authenticate, rate limit (e.g. 20 msgs/s/user), forward to Message Service, and push outbound frames. Business logic lives in stateless services behind gRPC.

### 7.2 Message IDs, ordering, delivery guarantees and receipts

**Identity & idempotency**
- Client generates `client_msg_id` (UUIDv7/ULID) per message and retries until ack. Server stores `(sender, client_msg_id) → msg_id` for a window → duplicates return the original ack (idempotent). This yields **at-least-once delivery on the wire, exactly-once effect** ([idempotent operations](../07-asynchronism/04-idempotent-operations.md)).
- Server `msg_id`: Snowflake 64-bit, roughly time-sortable globally ([ID generator](06-unique-id-generator.md)).

**Ordering — what is needed?** All participants must see messages in the *same order within a conversation*. Global order is unnecessary and expensive.
- **Per-conversation sequence number `seq`**: assigned by a **single logical sequencer per conversation**: route all writes for `conv_id` to the same Message-Service shard (consistent hash on `conv_id`; Kafka partition by `conv_id` gives the same ordering guarantee) and atomically increment `next_seq` (Redis `INCR`, or in-memory counter persisted with the message append, fenced by shard epoch). 1:1 conversation id = `hash(sorted(userA,userB))`.
- Clients render by `seq`; gaps indicate missing messages → request range from server (**gap detection / fill**). Display timestamp is cosmetic.
- Why not client timestamps? Clock skew & forgery. Why not purely server wall-clock? Ties/skew between servers; `seq` is cleaner. Alternatives: Lamport/vector clocks for multi-master designs ([time & ordering](../12-distributed-systems-advanced/03-time-clocks-and-ordering.md)); *hybrid logical clock* if multi-region active-active per conversation.
- **Sequencer failure**: if the owner shard dies, a new owner must not reuse seqs → persist `next_seq` (in message store via conditional insert `IF NOT EXISTS (conv, seq)` / lightweight transaction) or use lease/epoch fencing; worst case leave gaps (clients tolerate holes marked as "skipped").

**Delivery semantics & receipts**
- **State machine per (message, recipient device)**: `created → sent(server-acked) → delivered(device ack) → read(user viewed)`; receipts are **monotonic cursors** (`last_delivered_seq`, `last_read_seq`) per `(conv, user)`, so storage is O(users) not O(messages) and merging is idempotent (take max).
- Client sends batched cumulative acks. Server updates cursor and forwards a receipt event to the original sender(s) (for groups: aggregated "delivered to 3/5", read-by lists per member are derived from cursors).
- **Retries**: server retries delivery to a connected device until acked or the socket drops; then message stays in the device inbox. Client retries sends with the same `client_msg_id` until `ack`.
- **At-least-once + dedupe** on client by `msg_id`: the client DB has unique(`msg_id`).
- **Edits/deletes/reactions** are *events* referencing `msg_id` (new messages in the same sequence) so they inherit ordering and sync semantics.

### 7.3 Groups (fan-out) and presence

**Group message fan-out**
| Strategy | How | When |
|---|---|---|
| **Fan-out on write (small groups ≤ ~256–1 024)** | One incoming message → Message Service stores **once** (by conv_id) → delivery workers iterate members → push to each online member's gateway / enqueue to each offline member's inbox (store *pointer* `(conv, seq)`, not copies) | WhatsApp-style groups; keeps reads cheap and delivery fast |
| **Fan-out on read (large channels/Slack/Discord 100 K+ members)** | Store once; clients (online) subscribe to channel topic and *pull* ranges by seq; no per-member inbox writes; only push unread *counters/mentions* | Large communities; avoids O(members) writes per message |
| **Hybrid** | Push to *active* members (recently online), pull for the rest | Typical for Discord/Slack: "presence-aware" fan-out |

- Cost: group of 1 024 × 100 msgs/s hot group = 100 K deliveries/s from one conversation — shard delivery workers by `(conv_id, member_hash)` so a hot group parallelises while per-recipient order is preserved by `seq`.
- **Membership consistency**: membership changes are messages in the group's sequence (e.g. `member_added@seq=900`); a user only receives messages with `seq >= joined_seq` (and keys rotated for E2EE).
- Delivery receipt aggregation in big groups is expensive → show "read by N" lazily, disable read receipts above threshold.

**Presence & typing (best-effort, ephemeral)**
- Presence = (online/offline, last_seen). Gateway marks `online` on connect and refreshes TTL on heartbeat; `offline` after TTL expiry (graceful disconnect = immediate). Store in Redis with TTL (no durable DB).
- **Don't broadcast every change to every contact** (200 contacts × 200 M users × flapping network). Instead: **subscribe/pull model** — a client only learns presence of users it's *currently viewing* (open chat / visible contact list page), via a presence-subscribe call with short-lived subscription; or lazy "last seen" fetched on demand; throttle (min 5–10 s between state flips; debounce flapping); privacy settings (hide last seen).
- Typing indicators: ephemeral events, rate-limited (≥ 3–5 s), not persisted, sent only to the other participants' live sockets, dropped if recipient offline.
- Scale: presence updates ≈ connects/disconnects (~29 K/s) + heartbeats (4.4 M/s as TTL refresh—make this cheap: refresh TTL **at the gateway in-process** and write to Redis only on state change/every N minutes with TTL ≫ ping, or use gateway-level aggregate "bulk heartbeat" listing user ids).

### 7.4 Offline delivery, sync and multi-device

- **Per-device pending queue**: for each recipient device keep `pending(user, device) = [seq refs…]`. On reconnect: client sends `sync(cursor = last_seq per conv or a device-level "global sync token")`; server streams backlog in order in batches (e.g. 500), client acks, server deletes (WhatsApp deletes from server after delivery; Messenger/Slack keep in history store).
- **Sync token approach** (robust): each device keeps an opaque monotonic token for its inbox; server returns events after that token (messages, receipts, membership changes, deletes) — a single ordered *event log per device/user*; idempotent apply on client. This is easier than per-conversation cursors when there are thousands of conversations.
- **Offline push**: the push payload should contain only a conversation hint/silent-wake (privacy, E2EE) — app wakes, connects, fetches. iOS: use notification service extension to decrypt content locally to show preview. Coalesce pushes; respect DND ([notification design](09-notification-system.md)).
- **Multi-device**: each device has its own identity keys (E2EE) and its own inbox; sender encrypts per recipient *device* (fan-out of ciphertexts, "pairwise sessions") or uses sender-keys for groups. Server stores `devices(user)`; adding a device triggers key distribution and history transfer (device-to-device via QR + encrypted backup).
- **Message retention**: undelivered messages TTL 30 days → then dropped; user notified. Media blobs referenced from messages have their own TTL; E2E-encrypted media key is inside the message.
- **Backfill & history**: for server-history products, `GET messages?before_seq` with LSM-friendly range reads; hot conversations cached (Redis list of last 100 messages) — [caching](../06-caching/02-caching-strategies.md).

### 7.5 End-to-end encryption (overview — what the interviewer expects)

Goal: only sender and recipient devices can read content; servers route ciphertext + minimal metadata.

- **Signal Protocol** (used by WhatsApp, Signal, Messenger secret chats): 
  1. **Key registration**: each device uploads *public* keys: long-term **identity key** (Curve25519), a **signed prekey**, and a batch of **one-time prekeys**. Server stores them (public only).
  2. **Session setup (X3DH)**: Alice fetches Bob's prekey bundle and does an asynchronous Diffie–Hellman key agreement (works even if Bob is offline), deriving a shared secret and mutual authentication (identity keys).
  3. **Double Ratchet**: derives a fresh message key per message; provides **forward secrecy** (past messages safe if a key leaks) and **post-compromise security** (future messages recover). Each message header carries a ratchet public key + counters, enabling out-of-order decryption.
  4. **Groups**: **Sender Keys** — each member generates a chain key and distributes it pairwise-encrypted to other members once; then a single ciphertext per message (fan-out friendly, O(1) encryption instead of O(members)). Rotate on membership changes.
  5. **Verification**: safety numbers / QR codes to detect MITM key substitution (trust-on-first-use otherwise).
- **Implications for system design**: server can't index/search/moderate content (use on-device search, report-flow with attached decrypted evidence, metadata/behavioural abuse signals); multi-device requires per-device sessions; backups must be separately encrypted (user-held key); media encrypted client-side with random key sent inside the message; link previews done client-side; spam control relies on metadata/rate limits.
- **What the server still sees**: sender/recipient ids, timestamps, sizes, IP — "metadata" — minimise retention; use sealed-sender-like techniques (Signal) for sender privacy.
- Transport security (TLS/Noise) is separate from E2EE: protects against network attackers; E2EE protects against the service provider.

## 8. Scaling, bottlenecks & failure modes

| Concern | What happens | Mitigation |
|---|---|---|
| **Gateway crash** | 250 K users disconnected | Fast client reconnect w/ backoff+jitter; session registry TTL cleans stale routes; pending messages remain in store |
| **Reconnect storm / thundering herd** | TLS handshake CPU spike, auth DB overload | Admission control, cached auth, TLS resumption, staggered drain on deploys, over-provision 30 % |
| **Session registry (Redis) loss** | Can't route | Rebuild from reconnects (clients re-register); fallback: deliver into inbox + push; replicated Redis cluster |
| **Hot conversation** (viral group) | One partition/sequencer overloaded | Shard delivery by member hash; fan-out on read for big groups; rate-limit senders; slow-mode |
| **Message store partition hot/large** | Latency, compaction pressure | Time-bucketed partitions; per-conv TTL; scale-out Scylla; caches for latest messages |
| **Kafka lag** | Delayed deliveries | Partition scaling, autoscale consumers, priority lane for 1:1, back-pressure |
| **Duplicate delivery** | Double-render | `msg_id` unique on client; idempotent apply; seq-based gap detection |
| **Out-of-order across devices/regions** | Confusing chat | Per-conversation sequencer; seq rendering; region affinity per conversation |
| **Network partitions between regions** | Split conversations | Home region per conversation; cross-region replication async; on partition, sender uses local region queue and reconcile by `seq` assignment at home region (accept delayed seq) |
| **Presence storms** (celebrity online) | Fan-out explosion | Pull/subscription-based presence, throttle, coalesce |
| **Abuse/spam** | Reputation, cost | Rate limits per user/device, anti-spam heuristics on metadata, report & block, phone-number verification, forwarding limits (WhatsApp) |
| **10× growth** (5 B DAU?) | 10× sockets & fan-out | More gateway tiers/regions, cell-based architecture (isolated "cells" of users, each a full stack ⇒ blast-radius control), shard registries by user hash |

**Cell-based architecture**: partition users into cells (e.g. 10 M users each) with their own gateways, Redis, Kafka, stores; global directory maps user→cell; cross-cell messaging via routers. Failures/deploys affect one cell.

**SLOs**: send→ack p99 < 150 ms; send→deliver (online) p99 < 300 ms; delivery success within 5 s ≥ 99.9 %; connection success rate ≥ 99.95 %. See [monitoring](../09-monitoring/03-instrumentation-visualization-alerts.md).

## 9. Trade-offs & alternatives

| Decision | Chosen | Alternative | Trade-off |
|---|---|---|---|
| Transport | WebSocket/custom binary over TLS | MQTT, long polling/SSE+POST | MQTT: battery-friendly with QoS levels; WS: ubiquitous; long poll: simplest fallback |
| History | Device is source of truth; server queue transient (WhatsApp) | Server-side full history (Slack/Discord/Messenger) | Server history enables search/web/multi-device easily but costs PB and weakens E2EE |
| Routing | Session registry (Redis) + per-gateway channel | Consistent hash user→gateway | Registry flexible for multi-device; hash needs proxy hop |
| Ordering | Per-conversation seq via sequencer | Client timestamps / CRDT sequences | Seq is simple & strict; CRDTs for offline-first collaborative edits |
| Store | Wide-column (Cassandra/Scylla) | MySQL sharded (Slack), HBase (FB) | Pick by ops expertise; wide-column fits append/time-series |
| Group fan-out | Write fan-out ≤ 1 K, read for huge | Always write fan-out | Large channels explode inboxes |
| Presence | Subscription/pull + TTL | Broadcast to all contacts | Broadcast is O(contacts); costs a lot for low value |
| E2EE | Signal (X3DH + double ratchet + sender keys) | TLS-only server-readable | Server features (search, moderation, ML) vs privacy |
| Receipts | Cursor-based | Per-message rows | Cursors: O(1) storage; per-message needed for fine-grained "read by" in tiny groups |

## 10. Follow-up questions (with answers)

1. **How does a message find the recipient's connection?** A session registry (Redis) maps `(user, device) → gateway`; the delivery worker looks it up and sends via an internal RPC/Pub/Sub channel to that gateway, which writes to the socket. If none/expired → store in inbox + push notification.
2. **How do you guarantee ordering?** Route all writes of a conversation to one sequencer shard (partition by `conv_id`), assign a monotonic `seq`, clients render and gap-fill by `seq`. No global order; timestamps are display only.
3. **How do you avoid duplicate messages on retries?** Client-generated `client_msg_id` as idempotency key; server dedupes within window and returns the original `msg_id/seq`; client dedupes by `msg_id`.
4. **What if the user is offline for a week?** Messages wait in the device inbox (30-day TTL), a push wakes the device when possible, and on reconnect a sync token drains backlog in order; older conversations catch up lazily with cursors.
5. **How are read receipts stored?** As per-(conversation,user) cursors (`last_delivered_seq`, `last_read_seq`), monotonic and merge-by-max; the sender derives per-message state by comparing seq with the cursors.
6. **Large group (100 K members) — how?** Don't fan out writes per member: store once, treat as a channel; online members subscribe to the channel topic and fetch by seq; offline users get unread counters and mention-only pushes; disable per-message receipts.
7. **How do you scale presence?** Ephemeral in Redis with TTL; subscribers fetch only for visible contacts; throttle/coalesce transitions; no broadcast to all contacts; privacy controls.
8. **How does E2EE work in groups and multi-device?** Pairwise Signal sessions per device and sender keys for groups (one ciphertext per message); keys rotate when membership changes; each device has own keys so linked devices decrypt independently.
9. **How do you handle a gateway fleet deploy without disconnecting everyone?** Rolling restarts with connection draining: server sends `reconnect_in_ms` (jittered) hints, LB stops new connections to draining nodes, clients resume with session tokens so unacked frames replay.
10. **How would you support multi-region?** Home region per user/conversation; gateways in all regions; cross-region message transport via Kafka mirrors/inter-region RPC; sequencer in the conversation's home region; user may be homed where they live; failover by re-homing with epoch fencing.
11. **Where do you store 6 TB/day?** Time-bucketed partitions in a wide-column store with RF=3, tiering old buckets to cheaper storage/compression; or avoid by not keeping server history (WhatsApp).
12. **How do you moderate content under E2EE?** Client-side reporting with message franking/attached ciphertext proofs, metadata analysis (frequency, forwarding chains), rate limits, hash-matching on shared media links where applicable; the server can't scan content in transit.
13. **Why not a single global Kafka topic?** No ordering/partition parallelism; use partition-by-`conv_id` for ordering with thousands of partitions; hot partitions mitigated by per-member sub-partitioning for fan-out stage only.

## 11. Level calibration

| Level | Expected |
|---|---|
| **Mid** | WebSocket gateway, message service, DB for messages, queue for offline users, push notifications, simple group fan-out, basic schema; rough numbers. May hand-wave ordering/dedupe. |
| **Senior** | Connection capacity maths (servers per 200 M), session registry routing, per-conversation seq + idempotent client_msg_id, delivery state machine/cursors, offline sync tokens, group fan-out trade-offs, wide-column schema with bucketing, presence design, reconnect storms, multi-device; mentions E2EE correctly at a high level. |
| **Staff** | Cell-based architecture and blast radius, multi-region homing with fencing, privacy/metadata minimisation, Signal protocol implications on features (search, backups, multi-device, moderation), cost model (server-history vs device-history), reliability SLOs and chaos testing, abuse-resistance, protocol evolution/versioning, capacity planning for events (NYE), build-vs-buy (Erlang/XMPP/MQTT). |

## 12. Pitfalls / red flags

- ❌ HTTP polling for real-time chat; or one thread per connection.
- ❌ Assuming a message goes straight from sender's socket to recipient's socket on the same server (ignoring routing across the fleet).
- ❌ Ordering by client/server timestamps only.
- ❌ Per-message receipt rows for every user in big groups (write explosion).
- ❌ Broadcasting presence to all contacts.
- ❌ No idempotency → duplicates on retry; or claiming "exactly-once" transport.
- ❌ Unbounded partitions (conversation as the only partition key without time bucket).
- ❌ Ignoring reconnect storms, NAT keepalives and mobile networks.
- ❌ Putting message content in push payloads (privacy) or claiming E2EE while the server stores plaintext.
- ❌ Hot single sequencer/Redis as global bottleneck.

## 13. Roadmap concepts used (cross-links) & sources

**In this repo**
- [Real-time communication](../03-networking-dns-cdn/05-realtime-communication.md) · [HTTP/TCP/UDP/TLS](../03-networking-dns-cdn/03-http-tcp-udp.md) · [Load balancers](../04-load-balancing-and-app-layer/01-load-balancers.md) · [Horizontal scaling & stateless services](../04-load-balancing-and-app-layer/03-horizontal-scaling.md)
- [Pub/Sub](../07-asynchronism/06-publish-subscribe.md) · [Kafka](../07-asynchronism/05-kafka-and-event-streaming.md) · [Message queues](../07-asynchronism/01-message-queues.md) · [Idempotent operations](../07-asynchronism/04-idempotent-operations.md) · [Back pressure](../07-asynchronism/03-back-pressure.md)
- [NoSQL types](../05-databases/02-nosql-types.md) · [Sharding](../05-databases/04-sharding-and-partitioning.md) · [Consistency patterns](../02-cap-consistency-availability/03-consistency-patterns.md) · [Time, clocks & ordering](../12-distributed-systems-advanced/03-time-clocks-and-ordering.md) · [Security patterns](../11-reliability-resiliency-security/03-security-patterns.md)
- Case studies: [Notification system](09-notification-system.md) · [Unique ID generator](06-unique-id-generator.md) · [Instagram](12-instagram-photo-sharing.md) · [Video conferencing](35-video-conferencing-zoom.md) · [Distributed KV store](04-distributed-key-value-store.md)
- **LLD:** [Pub/Sub system](../../LLD/06-lld-problems/17-pub-sub-system.md) · [Notification system](../../LLD/06-lld-problems/24-notification-system.md)

**External**
- [High Scalability — The WhatsApp Architecture Facebook Bought For $19 Billion](http://highscalability.com/blog/2014/2/26/the-whatsapp-architecture-facebook-bought-for-19-billion.html)
- [Discord Engineering — How Discord Stores Trillions of Messages](https://discord.com/blog/how-discord-stores-trillions-of-messages)
- [Slack Engineering — Real-time Messaging](https://slack.engineering/real-time-messaging/)
- [WhatsApp Security Whitepaper](https://www.whatsapp.com/security/WhatsApp-Security-Whitepaper.pdf)
- [Signal — Documentation: X3DH, Double Ratchet, Sesame](https://signal.org/docs/)
- [RFC 6455 — The WebSocket Protocol](https://www.rfc-editor.org/rfc/rfc6455)
- [MQTT specification (OASIS)](https://mqtt.org/mqtt-specification/)
- [ejabberd (Erlang XMPP server)](https://github.com/processone/ejabberd)
- [system-design-primer — Design a chat app like WhatsApp (links)](https://github.com/donnemartin/system-design-primer#system-design-interview-questions-with-solutions) · [ByteByteGo system-design-101](https://github.com/ByteByteGoHq/system-design-101)
