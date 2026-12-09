# Design Google Docs (Real-Time Collaborative Editing)

> **Difficulty:** Hard · **Frequently reported at:** Google, Microsoft, Atlassian, Notion, Figma, Dropbox (a staple in Hello Interview / ByteByteGo-style lists; commonly asked for "staff" loops) · **Time budget:** 45 min
> **Roadmap topics exercised:** [Real-time communication](../03-networking-dns-cdn/05-realtime-communication.md), [Time, clocks & ordering](../12-distributed-systems-advanced/03-time-clocks-and-ordering.md), [CRDTs](../12-distributed-systems-advanced/06-gossip-quorum-crdt-and-cdc.md), [Consistency patterns](../02-cap-consistency-availability/03-consistency-patterns.md), [Event sourcing](../10-cloud-design-patterns/02-data-management-patterns.md), [Sharding](../05-databases/04-sharding-and-partitioning.md)
> **LLD sibling:** [Text editor with undo/redo (LLD)](../../LLD/06-lld-problems/35-text-editor-undo-redo.md)

## 1. Problem statement & clarifying questions

Design a document editor where **multiple users edit the same document simultaneously** and see each other's changes in near real time, with cursors/presence, version history, sharing, and offline tolerance.

**Ask:**
- *Rich text or plain text?* (assume rich text but model it as a sequence with attributes; plain-text model first)
- *Concurrent editors per doc?* (typical 2–10, max ~100 active; viewers up to thousands)
- *Latency expectations?* local edits immediate; remote edits visible < 200–500 ms.
- *Offline editing?* yes with later merge (affects algorithm choice).
- *Conflict semantics?* all edits preserved, converge to the same text everywhere, preserve intent.
- *History?* version history, named versions, restore.
- *Out of scope:* spreadsheets/slides specifics, comments (mention), spell-check, import/export.

## 2. Requirements

**Functional**
1. Create/open/edit documents; **real-time multi-user editing** with convergence.
2. Presence: see collaborators' cursors, selections, names.
3. Sharing & permissions (owner/editor/commenter/viewer); link sharing.
4. Version history & restore; autosave (no "save" button).
5. Offline editing and sync.

**Non-functional**
| Property | Target |
|---|---|
| Convergence | **All replicas converge to identical state** (strong eventual consistency) |
| Intent preservation | A user's insert lands where they meant it, even after concurrent edits |
| Latency | Local echo 0 ms; remote propagation p95 < 300 ms same region |
| Availability | Editing never blocked by network; server outage = work offline |
| Durability | An acknowledged edit is never lost (persist op before ack) |
| Scale | Millions of docs, 10s of millions of concurrent sessions overall; *per-doc* concurrency small |

## 3. Capacity estimation

```
Users                       = 1B MAU, 100M DAU ; docs/user = 50 → ~50B docs (mostly cold)
Concurrent active docs (peak) = 10M docs with ≥1 open session ; avg 1.5 editors, some 2–10
Concurrent connections      = 25M WebSockets (editors+viewers) → at 50k conns/server ≈ 500 servers
Edit rate                   = active typist ≈ 3–5 chars/s; batch to ops every ~100–200 ms → ~5–10 ops/s per active editor
Of the 25M connections maybe 8M are *editors* (the rest are viewers), and only ~10% are typing at any instant:
Typing editors              = 8M × 10% = 800k
Ops/s                       = 800k × 5 = 4M ops/s (peak order), avg ~1M/s
Op size                     ≈ 50–100 B on wire → 4M × 100 B = 400 MB/s ≈ 3.2 Gbps (fine)
Fan-out                     = avg 2 recipients/op (small groups) → ~8M messages/s outbound
Storage: op log             = 1M ops/s × 86,400 × 100 B = ~8.6 TB/day raw (avg) → compact: snapshot + truncate older ops after N ops/T hours
Document size               = avg 50 KB, p99 5 MB → 50B docs × 50 KB = 2.5 PB (blob store) ; snapshots dominate
```
Key point: the **fan-out per document is tiny** (unlike chat in huge groups), so sharding by `doc_id` onto a single "owner" process is feasible and is what makes OT's central serialization viable.

## 4. API design

Control plane REST; data plane WebSocket.
```http
POST   /v1/docs                        → {docId}
GET    /v1/docs/{id}                   → {title, perms, snapshot: {rev: 4812, content: ...}, wsEndpoint}
POST   /v1/docs/{id}/share             {principal, role}
GET    /v1/docs/{id}/history?cursor=   → [{rev, author, ts, summary}]
POST   /v1/docs/{id}/restore           {rev}
```
```text
WS /v1/docs/{id}/session?token=...
 client → server:  { "type":"op",   "clientId":"c-7", "baseRev":4812, "seq":93, "ops":[{"insert":"Hi","at":5}] }
                   { "type":"cursor", "pos":18, "sel":[18,24] }          # ephemeral presence
                   { "type":"ping" }
 server → client:  { "type":"ack",  "seq":93, "rev":4813 }               # own op accepted/transformed
                   { "type":"op",   "rev":4814, "author":"u9", "ops":[...] }   # others' ops, already ordered
                   { "type":"presence", "users":[{"id":"u9","pos":31,"color":"#e91"}] }
                   { "type":"resync" , "snapshotRev": 4900 }              # if client too far behind
```
`clientId + seq` makes op submission **idempotent** (retry-safe on reconnect): server remembers last `seq` per client. Auth: short-lived session token scoped to `docId` + role (viewer sockets rejected for ops).

## 5. Data model

| Data | Store | Notes |
|---|---|---|
| Document metadata (title, owner, ACL) | Sharded SQL / Spanner; key `doc_id` | Small, transactional |
| **Operation log** (append-only per doc) | Append-optimized store: Cassandra/Bigtable/Kafka-per-doc-partition/DynamoDB; PK `(doc_id, rev)` | Source of truth for history; needs ordered per-doc writes |
| **Snapshots** | Object store keyed `(doc_id, rev)` | Periodic compaction: snapshot every N ops (e.g. 500) or T min; load = latest snapshot + replay tail |
| Presence / cursors | In-memory on the session server (+ Redis pub/sub if cross-node) | Ephemeral; TTL |
| Session routing | Consistent hash `doc_id → session server` (+ ZooKeeper/etcd or Redis for ownership lease) | See deep dive |

```sql
doc(doc_id BIGINT PK, owner_id, title, created_at, latest_rev BIGINT, latest_snapshot_rev BIGINT);
doc_acl(doc_id, principal_id, role, PRIMARY KEY(doc_id, principal_id));

-- op log (wide-column style)
doc_ops(doc_id BIGINT, rev BIGINT, client_id VARCHAR, client_seq BIGINT, author_id BIGINT,
        op BLOB /* serialized op or CRDT delta */, ts TIMESTAMP,
        PRIMARY KEY ((doc_id), rev))              -- partition key doc_id; clustering rev ASC
-- uniqueness (doc_id, client_id, client_seq) guards duplicate submit (lightweight txn or in-memory dedupe table)

doc_snapshot(doc_id, rev, blob_key, created_at, PRIMARY KEY(doc_id, rev DESC));
```
Partition key = `doc_id`: all operations for one document are co-located and ordered; documents are independent so shards scale linearly.

## 6. High-level architecture

```mermaid
flowchart LR
  C1[Client A: local model + pending queue] <-->|WebSocket| GW1[Connection Gateway]
  C2[Client B] <-->|WebSocket| GW2[Connection Gateway]
  GW1 --> RT[Router: consistent hash doc_id]
  GW2 --> RT
  RT --> S1["Doc Session Server (owner of doc X)"]
  S1 --> OPL[(Op log: partition doc_id)]
  S1 --> SNAP[(Snapshot store)]
  S1 --> MD[(Metadata / ACL DB)]
  S1 --> PUB[[Pub/Sub: doc-events]]
  PUB --> IDX[Search indexer]
  PUB --> NOTIF[Notifications / comments]
  PUB --> COMP[Compactor: snapshot + truncate]
  COMP --> SNAP
  S1 --> PRES[(Presence in-memory / Redis)]
```

**Write path (OT-style, central server):**
1. Client A types → applies op locally **immediately** (optimistic), appends to `pending`, sends `op(baseRev=R)`.
2. Doc Session Server (single owner for doc → natural serialization point) receives op based on rev R while head is H>R: **transforms** it against ops R+1..H, assigns rev H+1, **persists to op log (durable)**, then acks A and broadcasts transformed op to others.
3. Client B receives op, transforms against its own unacked local ops, applies to view.
4. Compactor periodically writes snapshot.

**Open doc:** load latest snapshot + replay tail of op log → serve state at head `rev`; client joins with that rev.

**Reconnect:** client sends last known `rev` + unacked ops; server catches it up from the op log (or forces snapshot resync if too old).

## 7. Deep dives

### 7.1 OT vs CRDT (the core algorithmic choice)

**The problem.** Doc = "ABC". User 1 inserts `X` at 1 (→ "AXBC"); concurrently User 2 deletes position 2 ('C'→ the index of 'C' is 2) . Naïvely applying each other's ops in different orders yields divergent states or deletes the wrong char. We need **convergence** (same final text) and **intention preservation**.

**Operational Transformation (OT)** — Ellis & Gibbs 1989; Google Docs (Jupiter-derived, centralized server), Google Wave, Etherpad, ShareDB.
- Ops are positional: `insert(pos, text)`, `delete(pos, len)`.
- A `transform(a, b)` function rewrites `a` assuming `b` already applied: e.g. `insert(5,"x")` vs concurrent `insert(2,"yy")` → `insert(7,"x")`.
- With a **central server imposing a total order** (client-server OT, "Jupiter"), you only need the simpler TP1 property: `apply(apply(S,a), t(b,a)) == apply(apply(S,b), t(a,b))`. Each client keeps a state machine: `synced`, `awaiting ack`, `awaiting ack + buffer`; server transforms incoming op against ops it already applied after the client's base revision. This is dramatically simpler than peer-to-peer OT (which needs TP2 and is notoriously buggy).
- Pros: compact ops, small memory (no per-character metadata), mature; easy to enforce permissions/ordering centrally; history = linear op log.
- Cons: needs the central sequencer (availability/latency dependent; offline merges are harder because long divergent histories must be transformed pairwise: O(n·m)); transform functions for rich text (formatting, tables, nested structures) are intricate and error-prone.

**CRDT (Conflict-free Replicated Data Type)** — Logoot, LSEQ, RGA, Treedoc, **Yjs**, **Automerge**, Figma-ish designs.
- Every character gets a **unique, immutable identity** and a position defined *relative to identities*, not indices: e.g. RGA: `insert(afterId=a7, id=(clientId, counter), char)`; deletes are **tombstones** (mark deleted).
- Ops are **commutative / idempotent** (apply in any order, duplicates harmless) → no central server required, naturally offline/peer-to-peer.
- Concurrent inserts at the same position are ordered deterministically by `(lamport timestamp, clientId)`.
- Pros: works offline/P2P, merge is trivial and provably convergent, can use any relay (even dumb server), great for edge/local-first apps.
- Cons: metadata overhead (id per char; mitigated by run-length-encoding runs — Yjs/Automerge compress to a few bytes/char or less), tombstone growth (needs GC with causal stability), interleaving anomalies for some designs (concurrent typing at the same spot can interleave characters), harder "undo" semantic and permission enforcement, memory for big docs.

| Dimension | OT (central) | CRDT |
|---|---|---|
| Server role | Required sequencer/transformer | Optional relay/persistence |
| Offline / P2P | Hard | Natural |
| Per-op size | Small | Larger (ids), compressible |
| Memory per doc | Low | Higher (ids + tombstones) |
| Complexity | Transform functions are the hard part; proofs are tricky | Data structure is the hard part; merge trivial |
| Rich text | Mature (Google Docs) | Good (Yjs, Automerge, Peritext) |
| Undo | Inverse + transform | Per-user undo manager over ops |
| History/audit | Linear op log | Op set/causal graph |
| Examples | Google Docs, Etherpad, ShareDB | Yjs (Notion-like editors, Tiptap), Automerge, Figma (CRDT-inspired, central server) |

**What to say in the interview:** *"Given a managed backend with a central server per document and small group sizes, I'd choose client–server OT (Google Docs approach) or a server-authoritative CRDT like Yjs; if offline and local-first matter, CRDT. Both converge; trade-off is server dependence vs per-char metadata."* Show a concrete example, then name TP1/ordering for OT and identities/tombstones for CRDT.

**Mini-example (OT):** doc "ABC"; Alice `ins(1,'X')`, Bob `del(2)` (deletes 'C') from rev 0. Server applies Alice first → "AXBC" (rev 1). Bob's op (based on rev 0) is transformed against `ins(1,'X')`: position 2 ≥ 1 → shift to 3 → `del(3)` → "AXB". Alice receives `del(2)`, transforms against her own applied insert → `del(3)` → "AXB". Converged.

```python
# Minimal OT for insert/delete on a plain string (client-server, position-based)
def transform(op, against):
    """Rewrite `op` so it applies after `against` has been applied."""
    if against["t"] == "ins":
        shift = op["pos"] > against["pos"]                    # strictly after the insert point
        if op["pos"] == against["pos"]:
            # tie: deletes must move past the inserted text; two inserts break the tie by site id
            shift = op["t"] == "del" or op["site"] > against["site"]
        if shift:
            op = {**op, "pos": op["pos"] + len(against["text"])}
    else:  # against is delete
        if op["pos"] > against["pos"]:
            op = {**op, "pos": max(against["pos"], op["pos"] - against["len"])}
    return op
```

### 7.2 Ordering, server architecture and scaling the session layer

- **Single writer per document:** route all clients of doc X to the same **Doc Session Server** (consistent hashing on `doc_id`, ownership lease in etcd/ZooKeeper — see [leader election](../10-cloud-design-patterns/01-design-and-implementation-patterns.md) and [consensus](../12-distributed-systems-advanced/01-consensus-paxos-raft.md)). It serializes ops into a total order (rev numbers) → trivial correctness. Throughput per doc is tiny (≤ ~100 ops/s), so one process easily handles 10–50k docs concurrently in memory.
- **Durability before ack:** append the transformed op to the op log (replicated, quorum write) *before* acknowledging/broadcasting. Otherwise a crash after broadcast loses an op that others have already seen (divergence).
- **Failover:** owner dies → lease expires → another server takes ownership, loads latest snapshot + log tail, clients reconnect (they re-send unacked ops with `clientId+seq`; dedupe by max seq per client). Because clients keep their pending ops, nothing is lost.
- **Routing:** stateless Connection Gateways terminate WebSockets (can be 50k+ per node) and forward by `doc_id`; or clients are redirected directly to the owner node. Sticky sessions via consistent hash; rebalance on scale-out by migrating docs lazily (when idle).
- **Ordering semantics:** use per-doc monotonically increasing `rev` (not wall clocks, see [time & ordering](../12-distributed-systems-advanced/03-time-clocks-and-ordering.md)). For CRDTs, use Lamport/HLC + `clientId` as tie-breaker for deterministic order.
- **Batching/compression:** client coalesces keystrokes into ops (~100–200 ms or on pause); server batches broadcast; operation composition (`compose(a,b)`) shrinks logs.
- **Compaction:** every N ops snapshot the document; keep old log segments for history for a retention window, then compress ("named versions" keep chosen snapshots). Version history UI = replay ops up to a rev, grouped by session/author time.
- **Large docs / viewers:** thousands of viewers → fan-out via pub/sub tier (viewers read from replicas; only editors are on the owner's socket set). Throttle viewer updates (e.g. 1–2 Hz batch).

### 7.3 Presence, cursors and ephemeral state

- **Not persisted, not ordered with document ops** (lossy OK): cursor position, selection, "is typing", user color, viewport. Sent over the same socket as separate message type at ≤ 10 Hz throttled; server broadcasts the latest per-user (coalescing).
- **Cursor transformation:** a collaborator's cursor index must be transformed by every incoming op (an insert before it shifts it) — with CRDT, anchor cursors to **character ids** (relative positions) so they naturally survive concurrent edits.
- **Lifecycle:** presence entry TTL (e.g., 30 s without heartbeat) → removes ghost cursors on disconnects; heartbeat pings keep alive. Stored in server memory; if the doc is served across nodes, use Redis pub/sub channel `presence:{docId}`.
- **Scale:** presence is O(editors²) updates in a doc → cap displayed collaborators (e.g., 100), sample for large audiences.

### 7.4 Offline editing and reconnect (brief)
Client stores doc state + pending ops in IndexedDB/local DB. On reconnect: OT → send pending ops with the last server `baseRev`; server transforms against all intervening ops (could be many; cap and fall back to "merge as new revision" / ask user). CRDT → exchange state vectors (what each side has) and send missing ops — a clean incremental sync (Yjs "sync step 1/2").

### 7.5 Worked example: a tiny CRDT (RGA-style) that converges without a server

```python
# Each character has a globally unique id (counter, site); inserts say "after <id>".
# Deletes are tombstones. Concurrent inserts after the same id are ordered by id (higher first).
class RGA:
    def __init__(self, site):
        self.site, self.clock = site, 0
        self.items = [("root", None, True)]          # (id, char, visible) ; id = (counter, site) or "root"

    def _index(self, id_):
        return next(i for i, it in enumerate(self.items) if it[0] == id_)

    def local_insert(self, after_id, ch):
        self.clock += 1
        op = ("ins", (self.clock, self.site), after_id, ch)
        self.apply(op); return op

    def local_delete(self, id_):
        op = ("del", id_); self.apply(op); return op

    def apply(self, op):
        if op[0] == "ins":
            _, id_, after, ch = op
            if any(it[0] == id_ for it in self.items): return          # idempotent
            self.clock = max(self.clock, id_[0])                       # Lamport clock merge
            i = self._index(after) + 1
            while i < len(self.items) and self.items[i][0] != "root" and self.items[i][0] > id_:
                i += 1                                                 # skip siblings with greater ids
            self.items.insert(i, (id_, ch, True))
        else:
            i = self._index(op[1]); id_, ch, _ = self.items[i]
            self.items[i] = (id_, ch, False)                           # tombstone

    def text(self):
        return "".join(ch for _, ch, vis in self.items if vis and ch)

a, b = RGA("A"), RGA("B")
o1 = a.local_insert("root", "H"); b.apply(o1)
o2 = a.local_insert(o1[1], "i");  b.apply(o2)          # both now show "Hi"
x = a.local_insert(o2[1], "!")                          # A types "!" at the end ...
y = b.local_insert(o2[1], "?")                          # ... while B concurrently types "?" at the same spot
a.apply(y); b.apply(x)                                  # exchange ops in different orders
print(a.text(), b.text(), a.text() == b.text())
```
Run output (real): `Hi?! Hi?! True`. Both replicas converge although each applied the two concurrent inserts in a different order, because the position is defined by **identity ("after id (2,A)")** and ties are broken by the total order on ids — no index shifting, no server, and duplicates are harmless (`apply` is idempotent). The price: every character carries an id, deletes leave tombstones.

### 7.6 Persistence pipeline and snapshot/compaction detail

- **Write-ahead ordering:** `append(op) → fsync/quorum commit → ack client → broadcast`. A crash between append and ack makes the client resend; `(clientId, seq)` dedupe makes it harmless.
- **Snapshot trigger:** every 500 ops *or* 5 minutes of activity *or* when the tail exceeds 256 KB — whichever first. Snapshot = serialized document model at `rev N` written to object storage, then pointer `doc.latest_snapshot_rev = N` updated (single row, CAS on previous value). The op log below `N − retention` can be truncated.
- **Cold open latency:** load = fetch snapshot (50 KB avg → ~10 ms from cache) + replay ≤ 500 ops (≈ 1–2 ms in memory) → well under 100 ms; the owner keeps the doc model in memory while ≥ 1 session is open and evicts after an idle timeout (e.g. 10 min) *after* flushing a final snapshot.
- **Version history UI:** lists session-grouped changes (merge ops within 5 minutes by the same author into one "edit") by scanning op-log metadata only; opening a specific version replays from the nearest snapshot ≤ target rev; "Restore this version" is itself a **new op batch** that transforms current content into the old (history is never rewritten).
- **Export/search/AI features** consume `doc-events` from the pub/sub topic (asynchronous, never in the edit path); the search indexer debounces per document (index at most once per 30 s of quiet).

### 7.7 Rich text, structured content and comments

- **Model:** a document is a tree of blocks (paragraph, list item, table cell, image) whose text content is a sequence with **attribute spans** (bold, link, comment-anchor). Two common designs: (a) **flat sequence with embedded formatting markers** (simple OT on one string; formatting ops are `retain/insert/delete` with attributes, as in Quill's Delta format); (b) **tree + sequence hybrid** (block structure as a CRDT tree/map, text per block as a sequence CRDT; Yjs `Y.XmlFragment`, ProseMirror collab).
- **Formatting conflicts:** Alice bolds "hello", Bob concurrently deletes "ell" → the format op's range must be transformed (OT) or anchored to character ids with start/end *stickiness* (CRDT; see Peritext for rules about whether typing at a span's boundary extends the format).
- **Comments/suggestions:** stored outside the text stream with anchors `(startId, endId)` so they survive edits; deleted-anchor comments become "orphaned" and surface in a sidebar rather than being silently dropped.
- **Tables/images:** treat each cell as its own text sequence; structural ops (insert row) are ops on the block tree with their own transform/merge rules — the area where real implementations accumulate edge cases.

## 8. Scaling, bottlenecks & failure modes

| Risk | Behaviour | Mitigation |
|---|---|---|
| Owner server crash | Doc unavailable for seconds | Lease expiry + fast takeover; clients buffer and retry; ops re-sent idempotently |
| Split-brain (two owners) | Divergent revs | Fencing tokens on op-log writes (log rejects writes from stale owner epoch) — see [distributed locking](../12-distributed-systems-advanced/05-distributed-locking-and-id-generation.md) |
| Hot doc (company all-hands doc with 5k viewers) | One server saturated | Separate read/broadcast tier; throttle presence; cap active editors |
| Huge doc (1M chars) | Slow transform, big snapshots | Chunk document into blocks/paragraph subtrees; piecewise OT; lazy loading |
| Thundering reconnect after gateway failure | All clients reconnect at once | Jittered exponential backoff; gateway capacity headroom; snapshot-cache |
| Op log growth | Storage/time to load | Periodic snapshots + truncate; TTL for fine-grained history |
| Malicious/buggy client sends invalid ops | Corrupts doc | Server-side validation (bounds, schema, permission); reject, never trust client ops |
| Clock skew | Bad ordering | Never rely on wall clock—logical revs/Lamport |
| Multi-region | Cross-region RTT for far-away editors | Home-region per doc (placement by creator/most editors), others pay RTT; or CRDT with multi-region relays |
| Permissions revoked mid-session | User keeps editing | Server checks ACL per op and on ACL-change event; close socket |

**10×:** more session servers via consistent hashing (state is per-doc, easy to shard), op-log write throughput (partition by doc_id), connection count (gateway tier). Cost driver: memory per active doc and sockets.

## 9. Trade-offs & alternatives

| Decision | A | B | Pick |
|---|---|---|---|
| Convergence | OT (central) | CRDT | OT if central server fits and doc is rich text; CRDT for offline/P2P/local-first |
| Locking | Pessimistic (lock paragraph) | Lock-free merge | Merge — locking kills UX |
| Transport | Polling | WebSocket | WebSocket (fallback long-poll) |
| Ordering | Server revs | Wall clocks | Server revs/Lamport |
| Storage | Store full doc each time | Op log + snapshots | Op log + periodic snapshots |
| Presence | Persistent | Ephemeral in-memory | Ephemeral |
| Doc placement | Any server | Single owner per doc | Single owner + lease |
| Granularity | Char ops | Block-level (paragraph) LWW | Char ops in text; LWW per attribute/field for structured parts |

## 10. Follow-up questions (with answers)

1. **Why not just last-write-wins on the whole document?** It silently discards concurrent edits; users lose work. Need merging at the operation level.
2. **Why not locking sections?** Poor UX, deadlocks with abandoned locks, doesn't scale across offline users. OT/CRDT provide lock-free concurrency.
3. **How do two concurrent inserts at the same position get ordered?** OT: tie-break by site/client id deterministically in `transform`. CRDT: by `(Lamport timestamp, clientId)` of the new character ids.
4. **What guarantees convergence in OT?** With a central ordering, TP1 holds for the transform functions and every client applies ops in the same server order with transformations against its local pending ops → states match.
5. **What about undo?** Local undo must undo *my* last op, not the last op globally: generate the inverse of my op and transform it against all subsequent ops (OT), or use per-origin undo stacks over CRDT items (Yjs UndoManager).
6. **How do you store version history efficiently?** Op log + periodic snapshots; replay from nearest snapshot to requested revision; group fine-grained ops by author/time for UI.
7. **How does the client handle its own ops arriving back?** The ack identifies own op (`clientId+seq`) — drop from `pending`, don't re-apply; others' ops are transformed against remaining pending ops.
8. **What if the WebSocket drops mid-typing?** Client keeps local edits and pending queue; shows "offline"; on reconnect resend with `baseRev`; server dedupes by seq and transforms.
9. **How do you scale to 100M DAU?** Shard by doc_id (independent docs → linear scaling), many session servers with consistent hashing; cold docs live only in storage; hot path in memory; gateways for sockets.
10. **How do you support comments/suggestions?** Anchor to ranges (via character ids in CRDT or transformed ranges in OT); store separately keyed by doc; sync via same session channel but different message types.
11. **How do you enforce permissions?** At connect and per op on the server; viewers cannot send ops; ACL change events force reauthorization; link-sharing tokens scoped and revocable.
12. **How do you prevent CRDT memory blowup?** Run-length compress sequential inserts (item runs), garbage-collect tombstones when all replicas have seen the delete (causal stability) or via periodic snapshot rebase; store binary-encoded updates.

## 11. Level calibration

| Level | Signals |
|---|---|
| **Mid** | WebSocket broadcast of edits, store doc in DB, mentions conflicts and maybe OT/CRDT by name; polling or last-write-wins is a common weakness. |
| **Senior** | Explains OT or CRDT concretely with a worked example; central sequencer per doc, op log + snapshots, ack/pending client state machine, reconnect, presence as ephemeral, idempotent ops, sharding by doc_id. |
| **Staff** | Weighs OT vs CRDT with real products (Docs/Jupiter vs Yjs/Automerge) incl. memory/tombstone/offline/undo implications; ownership leases & fencing for split-brain; durability-before-ack; cursor anchoring; rich-text model (tree/blocks, attributes); multi-region placement; operational concerns (hot docs, giant docs, compaction); security of server validating ops. |

## 12. Pitfalls / red flags

- ❌ "Lock the document while someone edits" or "last write wins".
- ❌ Using wall-clock timestamps to order edits.
- ❌ Sending the full document on every keystroke.
- ❌ No story for reconnect/offline/duplicate ops (no idempotency).
- ❌ Acknowledging an op before it's durable.
- ❌ Using index positions in CRDT-like thinking (without identities) or ignoring tombstone growth.
- ❌ Persisting cursors/presence in the main database.
- ⚠️ Claiming "just use CRDT, it's simple" without discussing metadata and server needs (permissions, history).

## 13. Roadmap concepts used (cross-links) & sources

**In this repo:** [Realtime communication](../03-networking-dns-cdn/05-realtime-communication.md) · [Time, clocks and ordering](../12-distributed-systems-advanced/03-time-clocks-and-ordering.md) · [CRDTs & CDC](../12-distributed-systems-advanced/06-gossip-quorum-crdt-and-cdc.md) · [Consensus](../12-distributed-systems-advanced/01-consensus-paxos-raft.md) · [Distributed locking & fencing](../12-distributed-systems-advanced/05-distributed-locking-and-id-generation.md) · [Event sourcing](../10-cloud-design-patterns/02-data-management-patterns.md) · [Consistency patterns](../02-cap-consistency-availability/03-consistency-patterns.md) · [Sharding](../05-databases/04-sharding-and-partitioning.md) · [Idempotency](../07-asynchronism/04-idempotent-operations.md) · [Dropbox / Drive](./17-dropbox-google-drive.md) · [Chat system](./11-chat-system-whatsapp.md) · LLD: [Text editor undo/redo](../../LLD/06-lld-problems/35-text-editor-undo-redo.md)

**External sources**
- Ellis & Gibbs, "Concurrency Control in Groupware Systems" (SIGMOD 1989) — original OT
- Nichols et al., "High-Latency, Low-Bandwidth Windowing in the Jupiter Collaboration System" (UIST 1995)
- Shapiro et al., [A comprehensive study of CRDTs](https://inria.hal.science/inria-00555588) (INRIA, 2011)
- [Yjs](https://github.com/yjs/yjs) · [Automerge](https://automerge.org/)
- [Figma: How Figma's multiplayer technology works](https://www.figma.com/blog/how-figmas-multiplayer-technology-works/)
- [ByteByteGo system-design-101](https://github.com/ByteByteGoHq/system-design-101) · [system-design-primer](https://github.com/donnemartin/system-design-primer)
