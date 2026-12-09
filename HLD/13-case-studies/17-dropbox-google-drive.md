# Design Dropbox / Google Drive (File Sync & Storage)

> **Difficulty:** Hard · **Frequently reported at:** Dropbox, Google, Meta, Microsoft, Amazon (a classic in Grokking / ByteByteGo / Hello Interview lists) · **Time budget:** 45 min
> **Roadmap topics exercised:** [Object storage](./33-object-storage-s3.md), [Message queues](../07-asynchronism/01-message-queues.md), [Sharding](../05-databases/04-sharding-and-partitioning.md), [Consistency patterns](../02-cap-consistency-availability/03-consistency-patterns.md), [Caching](../06-caching/01-caching-fundamentals-and-layers.md), [Real-time communication](../03-networking-dns-cdn/05-realtime-communication.md)
> **LLD sibling:** [In-memory file system (LLD)](../../LLD/06-lld-problems/34-in-memory-file-system.md)

## 1. Problem statement & clarifying questions

Design a service where users store files in the cloud, **sync them across devices**, **share** with others, and keep **version history**.

**Ask:**
- *Scope:* upload/download, multi-device sync, sharing & permissions, versioning, offline edits? Real-time co-editing? (co-editing is a [separate problem](./18-google-docs-collaborative-editing.md); assume out of scope)
- *Scale:* 500M users, 100M DAU, avg files/user, avg file size, max file size (e.g. 50 GB)?
- *Sync latency:* a change on device A visible on B within a few seconds?
- *Conflicts:* two devices edit same file offline → what to do? (keep both: "conflicted copy")
- *Consistency:* metadata strong (listing a folder must be coherent); file content immutable blocks.
- *Security:* encryption at rest/in transit; client-side e2e optional?

## 2. Requirements

**Functional**
1. Upload / download files of any type (large files, resumable).
2. Automatic sync across user's devices (desktop client watching a folder + mobile).
3. Sharing files/folders with users/links with ACLs (viewer/editor).
4. File versions & restore (e.g. 30 days / 180 days).
5. Notifications of changes; offline mode with later reconciliation.

**Out of scope:** office-document collaborative editing, full-text search, team admin console, ransomware detection (mention).

**Non-functional**
| Property | Target |
|---|---|
| Durability | 11+ nines for blocks (data loss is existential) |
| Availability | 99.9–99.99%; sync clients tolerate outages via retry |
| Consistency | **Strong consistency for metadata** (no phantom/missing files in a listing, no lost updates); eventual propagation to devices |
| Efficiency | Minimise bandwidth: chunk-level dedup + delta sync; most edits touch a small part of the file |
| Latency | Small-file change visible on other device in < ~5 s; resumable large uploads |
| Scale | Billions of files; exabyte-class storage |

## 3. Capacity estimation

```
Users                        = 500M ; DAU = 100M
Files per user               = 200 avg → 100B files total
Avg file size                = 500 KB (many small docs, some huge)  → total logical = 100B × 500 KB = 50 PB
Dedup + compression factor   ≈ 2× (cross-user dedup of common files, block dedup across versions) → ~25 PB physical
With versions (×1.3) and replication/EC (×1.5) → ~50 PB provisioned
Block size                   = 4 MB (Dropbox uses 4 MB blocks) → 50 PB/4 MB ≈ 12.5B blocks → block metadata 12.5B × ~100 B ≈ 1.25 TB (sharded)

Upload activity              = 100M DAU × 2 file changes/day = 200M file-changes/day ≈ 2,300/s avg; peak 3× ≈ 7k/s
Bytes uploaded/day           = 200M × (avg changed bytes after delta ≈ 1 MB) = 200 TB/day ≈ 2.3 GB/s ≈ 19 Gbps avg
Metadata ops (list/stat/sync-poll) ≈ 10× writes → ~25k/s avg, 75k/s peak
Metadata size                = 100B file rows × 300 B = 30 TB (plus versions ×~5 = ~150 TB) → sharded SQL
Downloads                    = read:write ≈ 1:1 for sync apps → ≈ 20 Gbps
Notifications                = 100M DAU devices holding long-poll/WS: ~ 200M concurrent connections (2 per user) → massive but tiny messages
```
Key insight: **metadata is small and transactional; bytes are huge and immutable** → split into a *metadata plane* (sharded strongly-consistent DB) and a *block plane* (content-addressed object storage). Never mix them.

## 4. API design

```http
# --- Sync protocol (client <-> metadata server) ---
POST /v1/files/commit
Authorization: Bearer <token>
Idempotency-Key: <uuid>
{ "namespaceId": 91, "path": "/Docs/report.docx", "parentRev": 17,           # base revision for optimistic concurrency
  "blocks": ["sha256:a1..","sha256:b7..","sha256:cc.."], "size": 9437184, "mtime": 169..., "clientId":"laptop-3" }
→ 200 { "rev": 18, "needBlocks": ["sha256:b7.."] }          # blocks server doesn't have yet → client uploads them then re-commits
→ 409 { "conflict": true, "serverRev": 18 }                   # parentRev stale → client resolves (conflicted copy)

PUT  /v1/blocks/{sha256}          body: raw block (≤4 MB, optionally compressed)   → 200 | 409 exists (dedup hit)
HEAD /v1/blocks/{sha256}          → 200 exists / 404

# --- Changes feed (sync) ---
GET  /v1/namespaces/{id}/changes?cursor=abc&limit=500     → { "entries":[{path, rev, op:"add|edit|delete|move", blocks, size}], "cursor":"def", "hasMore":false }
GET  /v1/namespaces/{id}/longpoll?cursor=def&timeout=60   → { "changes": true }      # or WebSocket/push notification

# --- Download & sharing ---
GET  /v1/files/download?path=/Docs/report.docx&rev=18      → manifest { blocks:[{hash,url}] }   # client fetches blocks, reassembles
POST /v1/shares            { path, grantee: "user@x"|"link", role:"viewer|editor", expiresAt }
GET  /v1/files/versions?path=...   ;  POST /v1/files/restore { path, rev }
```
Large files are **never** sent in one request: client splits into blocks, uploads only missing ones (resumable by design because blocks are independent & content-addressed → upload is idempotent).

## 5. Data model

Two planes:

**Metadata plane (strongly consistent, sharded relational):**
```sql
-- Namespace = a user's root or a shared folder (unit of sharding and permission)
namespace(namespace_id BIGINT PK, owner_id, type ENUM('ROOT','SHARED'), created_at);

file_entry(                                   -- current state of each path
  namespace_id BIGINT, file_id BIGINT, parent_id BIGINT, name VARCHAR,
  is_dir BOOL, latest_rev BIGINT, size BIGINT, mtime TIMESTAMP, deleted BOOL,
  PRIMARY KEY (namespace_id, file_id)            -- shard key = namespace_id
);
CREATE UNIQUE INDEX ON file_entry(namespace_id, parent_id, name);   -- directory listing & uniqueness

file_revision(                                -- immutable version rows
  namespace_id BIGINT, file_id BIGINT, rev BIGINT, size BIGINT, block_list BLOB /* ordered hashes */,
  created_by_device VARCHAR, created_at TIMESTAMP,
  PRIMARY KEY (namespace_id, file_id, rev)
);

change_log(                                   -- per-namespace append-only journal; drives sync cursors
  namespace_id BIGINT, seq BIGINT, file_id BIGINT, rev BIGINT, op VARCHAR, ts TIMESTAMP,
  PRIMARY KEY (namespace_id, seq)               -- monotonically increasing per namespace = the "sync cursor"
);

acl(namespace_id, principal_id, role ENUM('VIEW','EDIT','OWNER'), PRIMARY KEY(namespace_id, principal_id));
device(device_id PK, user_id, last_cursor_per_namespace JSON, last_seen);
```
**Block plane (content-addressed, immutable):**
```text
block_index: sha256 → {storage_location, size, refcount, created_at}     -- sharded by hash prefix; KV store
block store: object storage / custom (Dropbox "Magic Pocket"), erasure-coded, multi-region
```
Why **namespace_id** as shard key: one user's files and a shared folder's files live in one shard → folder listing, rename, move and sync-cursor are single-shard ACID transactions. Cross-namespace operations (moving a file between a private folder and a shared folder) are the awkward case → distributed txn/saga ([2PC vs saga](../12-distributed-systems-advanced/02-distributed-transactions-saga-2pc.md)); Dropbox's solution is constraining such moves to copy+delete semantic.

## 6. High-level architecture

```mermaid
flowchart LR
  subgraph Client["Desktop / Mobile client"]
    W[File watcher] --> CH[Chunker + hasher]
    CH --> LDB[(Local metadata DB)]
    CH --> UP[Uploader / Downloader]
    SYNC[Sync engine]
  end
  UP -->|HEAD / PUT block| BS[Block Server]
  BS --> BIDX[(Block index - KV)]
  BS --> BSTORE[(Block store - object storage, EC)]
  SYNC -->|commit / changes| MS[Metadata Service]
  MS --> MDB[(Sharded Metadata DB by namespace)]
  MS --> OUTBOX[[Change events - Kafka]]
  OUTBOX --> NS[Notification Service - long-poll / WS / push]
  NS --> Client
  OUTBOX --> IDX[Search / thumbnails / virus scan / audit]
  MS --> ACL[Sharing / ACL Service]
  GC[Garbage collector / ref-count] --> BIDX
  GC --> BSTORE
```

**Upload path (edit file)**
1. File watcher detects change → chunker splits file into blocks (fixed 4 MB or content-defined), computes SHA-256 per block.
2. Client sends `commit` (path, parentRev, ordered block hashes) to Metadata Service.
3. Metadata Service checks which hashes are missing in block index → returns `needBlocks`.
4. Client uploads only missing blocks (parallel, compressed) to Block Servers → stored, index updated (`refcount++`).
5. Client re-sends `commit`; Metadata Service, in **one transaction** in the namespace shard: verifies `parentRev == latest_rev` (optimistic concurrency), inserts `file_revision`, updates `file_entry.latest_rev`, appends `change_log` row → returns new `rev`.
6. Change event is published; Notification Service pings other devices.

**Download / sync path:** device receives "changes available" → `GET changes?cursor` → for each entry, compare to local DB → fetch missing blocks (likely from nearest block cache/CDN for shared popular files) → assemble → update local DB → advance cursor.

## 7. Deep dives

### 7.1 Chunking, block dedup and delta sync

**Why chunk?** (1) Resumable & parallel uploads; (2) tiny edit to a 1 GB file only re-uploads the changed block(s); (3) **dedup** of identical blocks across files, versions and users; (4) integrity per block.

**Fixed-size vs content-defined chunking (CDC)**

| | Fixed-size (4 MB) | Content-defined (Rabin/Gear rolling hash) |
|---|---|---|
| Boundary | Every N bytes | Cut where rolling hash of a window `& mask == 0` (avg size ~4 MB, min/max bounds) |
| Insert 1 byte at start | **All** subsequent blocks shift → all re-uploaded | Only the affected chunk(s) change; boundaries re-synchronise |
| CPU | Trivial | Higher (rolling hash over every byte) |
| Dedup ratio | Lower for edited files | Higher |
| Use | Dropbox (4 MB fixed + block-level delta for hot files), simple designs | Backup tools (restic, Borg), LBFS, many modern syncers |

Interview answer: *fixed blocks are fine because most real edits (Office docs are zip, photos immutable) either rewrite the file or modify in place; add CDC if edit patterns are insertion-heavy.* Mention both.

**Block dedup:** block key = `SHA-256(content)`. Server-side `HEAD /blocks/{hash}` (or `commit` response `needBlocks`) → if exists, skip upload entirely ("**instant upload**"—a 10 GB movie someone already stored uploads in seconds). Reference counting `refcount` per block; GC deletes blocks at 0 after a grace period.
- ⚠️ **Security of cross-user dedup:** side channel — attacker can test whether a file exists in the service by observing "no upload needed" (confirmation-of-file attack). Mitigations: require proof-of-possession (server challenges with random byte-range hashes), per-user salting (loses cross-user dedup), or only dedup within account. Dropbox mitigated this historically; mention it, interviewers love it.
- Compress blocks before encrypt (gzip/zstd). With **client-side encryption**, dedup across users is impossible (convergent encryption partially recovers it but leaks equality).

**Delta sync (rsync-style)** for large files with small modifications where blocks shift: client keeps previous version's block signatures (weak rolling checksum Adler-32 + strong hash); server/client find matching regions at any offset and send only differing bytes (rsync algorithm). Cost/complexity trade-off vs CDC: CDC gives most of the benefit with simpler protocol and content-addressed storage.

**Bandwidth math:** editing a 100 MB file by 1 KB: fixed blocks → one 4 MB block re-uploaded (25× saved); CDC → ~1 chunk (similar); rsync binary delta → ~1–2 KB.

### 7.2 Sync protocol, conflict handling and metadata consistency

**State model:** every file has a monotonically increasing `rev` per file and every namespace a monotonic journal `seq`. A device's sync state = `cursor` (last applied `seq` per namespace) + local DB of `(path → rev, block list)`. Three trees (à la Dropbox *Nucleus*): **Remote** (server truth), **Local** (disk), **Synced** (last agreed state) — changes are classified by diffing Local vs Synced and Remote vs Synced; both changed ⇒ conflict.

**Commit = compare-and-swap:** `commit(path, parentRev, newBlocks)` succeeds only if `parentRev == latest_rev` (optimistic concurrency control, [transactions](../05-databases/07-transactions-and-isolation.md)). Otherwise 409 → client creates a **conflicted copy** (`report (Harsha's conflicted copy 2026-11-29).docx`) and uploads it as a new file; nothing silently lost. (Google Docs avoids conflicts via OT/CRDT instead; file-sync can't merge binary blobs.)

**Moves/renames/deletes:** treat as metadata-only ops (no blocks move): update `parent_id`/`name`, append journal entry. Directory move = O(1) (parent pointer change), unlike path-prefix schemes. Deletes are tombstones (`deleted=true`) retained for version history/undelete; GC later.

**Ordering & idempotency:** journal `seq` assigned inside the shard transaction → total order per namespace; commits carry `Idempotency-Key` (client retries after timeouts apply once); each device processes changes in `seq` order and persists its cursor atomically with applying them (crash-safe).

**Notification:** keep a long-poll/WebSocket per device (200M connections ⇒ dedicated connection-gateway tier, see [real-time communication](../03-networking-dns-cdn/05-realtime-communication.md)); message is only "namespace X changed" (no payload) → client pulls `changes?cursor`. This keeps push fan-out cheap & lossy-tolerant; missing a ping is repaired by periodic poll (every few min) — notifications are an optimisation, the cursor is the truth.

**Why metadata needs strong consistency:** if two devices could see different listings or the server accepted two commits against the same parentRev, you'd get silent overwrites/duplicates. Hence a single-leader-per-shard SQL (MySQL + Vitess-like, Spanner) rather than eventually consistent KV. Dropbox famously runs sharded MySQL for metadata ("Edgestore").

### 7.3 Storage layer: block store, durability, cost

- **Block store:** immutable blobs ≤ 4 MB → ideal for erasure coding (e.g. 6+3 or LRC) → ~1.5× overhead vs 3×; across ≥ 2–3 failure domains/regions → 11 nines. Dropbox moved from S3 to its own **Magic Pocket** to cut cost (exabyte scale) — cite as real example of "build when scale justifies".
- **Hot/warm/cold tiering:** recently written blocks on SSD/replicated; older blocks EC on HDD; very old versions to archive tier.
- **Block index:** `hash → location` in a sharded KV (hash prefix partition); with 12.5B+ entries. Bloom filters in front to answer "does block exist?" cheaply ([probabilistic structures](../12-distributed-systems-advanced/04-probabilistic-data-structures.md)).
- **Garbage collection:** a block is deletable when no revision references it **and** all versions expired. Ref-counting races with concurrent uploads (a dedup hit for a block being GC'd!) → use two-phase: mark as "pending delete" with TTL, check again, plus a *grace period* and background mark-and-sweep reconcile against metadata.
- **Verification:** scrubbing jobs recompute hashes continuously; repair from EC parity; checksum on every read.
- **Encryption:** TLS in transit; per-block data keys encrypted by KMS-managed key per user/namespace; optional client-held keys.

### 7.4 Sharing & permissions (brief)
Shared folder = its own `namespace`; each member's root contains a *mount pointer* to it. ACL checked at metadata service per request (cache permission set per `(user, namespace)`, short TTL, invalidate on change). Link shares: random 128-bit token → `(namespace, file, role, expiry, password hash)`; downloads via signed block URLs.

### 7.5 Worked example: content-defined chunking vs fixed chunking

```python
import hashlib, random

def fixed_chunks(data: bytes, size=64):
    return [data[i:i + size] for i in range(0, len(data), size)]

def cdc_chunks(data: bytes, mask=0x3F, min_size=16, max_size=256, window=8):
    """toy content-defined chunking: cut where a hash of the last `window` bytes has low bits == 0"""
    chunks, start = [], 0
    for i in range(len(data)):
        if i - start + 1 < min_size:
            continue
        h = int.from_bytes(hashlib.md5(data[i - window + 1:i + 1]).digest()[:4], "big")
        if (h & mask) == 0 or i - start + 1 >= max_size:
            chunks.append(data[start:i + 1]); start = i + 1
    if start < len(data):
        chunks.append(data[start:])
    return chunks

def sig(chunks):
    return {hashlib.sha256(c).hexdigest()[:8] for c in chunks}

random.seed(7)
orig = bytes(random.getrandbits(8) for _ in range(4096))
edited = b"INSERTED" + orig                      # insert 8 bytes at the very start
for name, fn in (("fixed", fixed_chunks), ("cdc", cdc_chunks)):
    a, b = sig(fn(orig)), sig(fn(edited))
    print(f"{name:5s}: chunks={len(fn(orig)):3d}  new chunks to upload after edit = {len(b - a)} of {len(fn(edited))}")
```
Output from running it (seed 7):
```text
fixed: chunks= 64  new chunks to upload after edit = 65 of 65
cdc  : chunks= 65  new chunks to upload after edit = 2 of 66
```
With **fixed** chunking *every* chunk after the insertion point changes (100% re-upload); with **CDC** only the chunk(s) around the edit change, because cut points are determined by content and re-synchronise right after the edit.

### 7.6 Client sync loop (pseudo-code) — the part interviewers want to see is the *ordering*

```python
def sync_forever():
    while True:
        wait_for(file_event() or server_ping() or timer(300))       # events are hints; the cursor is the truth
        # 1) pull remote changes first so we know what we are racing against
        resp = api.changes(cursor=db.cursor)
        for ch in resp.entries:                                       # ordered by seq
            apply_remote(ch)                                          # download missing blocks -> temp -> verify -> atomic rename
            db.advance_cursor(ch.seq, atomically_with=ch)             # crash-safe: cursor moves with the applied change
        # 2) push local changes (diff Local vs Synced)
        for path in db.dirty_paths():
            blocks = chunk_and_hash(path)
            need = api.commit(path, parent_rev=db.rev(path), blocks=blocks).need_blocks
            upload_blocks(need)                                       # parallel, resumable, content-addressed
            r = api.commit(path, parent_rev=db.rev(path), blocks=blocks)
            if r.conflict:
                make_conflicted_copy(path); db.mark_synced(path)      # never overwrite silently
            else:
                db.mark_synced(path, rev=r.rev)
```
Invariants: (1) remote-before-local ordering reduces avoidable conflicts; (2) every remote change is applied through a temp file + verify + rename so a crash never leaves a half-written file; (3) the cursor and local DB are updated in one local transaction; (4) uploads are idempotent because blocks are content-addressed and commits carry an idempotency key.

### 7.7 Large-scale concerns: hot files, small files, and cost

- **Small-file explosion:** 100B files at ~500 KB average is dominated by files < 100 KB. Each file = metadata row + block list + ≥1 storage object. Remedies: pack multiple small blocks into larger storage objects (log-structured packing with an index `hash → (object, offset, len)`), batch commits (one `commit_batch` RPC for hundreds of files during initial sync), and avoid per-file synchronous replication round trips.
- **Initial sync of 1M files:** don't `commit` one by one at 5 ms each (83 min); batch 200 per call and parallelise per namespace → minutes.
- **Hot downloads (viral shared link):** blocks are immutable and content-addressed → put a CDN/edge cache in front of the block read path; signed, expiring block URLs; per-link rate limit/bandwidth quota.
- **Cost levers:** erasure coding, cold tiers for old versions, de-duplication, compression, deleting unreferenced blocks promptly, smart-sync (placeholders on desktop that download on demand), version retention by plan.

## 8. Scaling, bottlenecks & failure modes

| Risk | Behaviour | Mitigation |
|---|---|---|
| Hot shared namespace (company-wide folder) | One shard hot for commits/list | Cache listings, read replicas for changes feed, per-namespace rate limit; large teams get dedicated shards |
| Large directory (1M files) | Slow listing | Paginated, keyset listing via `(parent_id, name)` index; client incremental sync only uses change log |
| Sync storm after outage / mass reconnect | Every client polls at once | Exponential backoff + jitter, cursor-based incremental pulls, 429 + Retry-After |
| Uploading same big file concurrently | Duplicate work | Dedup on `needBlocks`; in-flight block coalescing |
| Metadata DB shard failure | Namespaces on shard unavailable | Synchronous replica + automatic failover; clients queue offline changes |
| Block store AZ outage | Reads fail | EC across AZs, read from any k of n, cross-region replication |
| Orphan blocks (client died mid-upload) | Space leak | Blocks uploaded but not referenced within TTL → GC |
| Corruption / bit rot | Silent damage | End-to-end hashes, scrubbing, repair |
| Ransomware overwrites many files | Mass bad revisions | Versioning + rewind by time; anomaly detection on edit rates |
| Clock skew between devices | Wrong "latest" | Never use client mtime for ordering; use server `rev`/`seq` |

**10×:** metadata shards (add namespaces → consistent-hash namespace→shard, re-shard by copying a namespace), notification gateway connection count, block-store IOPS for small files → pack small files into larger objects.

## 9. Trade-offs & alternatives

| Decision | A | B | Pick |
|---|---|---|---|
| Chunking | Fixed 4 MB | Content-defined | Fixed + optional CDC/delta for hot types |
| Dedup scope | Global cross-user | Per-user | Global with proof-of-possession, or per-user if security-first |
| Metadata store | Eventually-consistent KV | Sharded SQL / Spanner | Strong SQL; ordering and uniqueness demand it |
| Conflict policy | LWW overwrite | Conflicted copy | Conflicted copy (never lose data) |
| Notify | Poll | Long-poll/WS + pull | Push "dirty" ping + cursor pull |
| Block store | Public cloud S3 | Custom (Magic Pocket) | S3-like first; custom at EB scale |
| Dedup timing | Inline (client) | Post-process | Inline (saves upload bandwidth) |

## 10. Follow-up questions (with answers)

1. **How do you upload a 50 GB file reliably?** Split into blocks, upload in parallel with per-block retry, commit block list at the end; session survives client restart because uploaded block hashes are known server-side.
2. **User edits the middle of a big file — what is transferred?** Only changed blocks (or bytes with rsync-style delta); metadata commit swaps the block list; old revision keeps old blocks.
3. **What if two devices edit offline?** Both commit with the same `parentRev`; first wins, second gets 409 and its version is saved as a conflicted copy; user merges manually.
4. **How do clients learn about changes with 200M connections?** Lightweight "something changed" push over long-poll/WebSocket via sharded gateway tier; client pulls `changes?cursor`; backoff poll as safety net.
5. **How do you implement versioning cheaply?** A revision is just an ordered list of block hashes; unchanged blocks are shared by reference → storage cost ≈ delta. Retention policy drops old revisions, GC reclaims unreferenced blocks.
6. **How do you shard metadata, and what breaks?** By `namespace_id`; cross-namespace moves/sharing mounts need distributed coordination; very large namespaces cause hot shards.
7. **How do you secure dedup?** Proof-of-possession challenge or per-user keyed hashing; encrypt blocks with keys; audit logs.
8. **How do you delete a file permanently (GDPR)?** Tombstone → revisions expire → refcount drops → GC after grace; shared blocks remain for other owners; crypto-shredding by deleting per-user keys.
9. **What consistency do you offer for a directory listing?** Strong within a namespace (single-shard transaction/linearizable read from leader); across namespaces eventual.
10. **How do you handle huge numbers of tiny files?** Small-file packing (batch many into one commit & one storage object), metadata batching in sync protocol, parallel commits.
11. **How would you add thumbnails/preview/search?** Consume the change-event stream (Kafka) asynchronously; derived data stored separately; never in the commit critical path.
12. **How do you ensure the client doesn't corrupt data on crash during download?** Download to temp file, verify block hashes, atomic rename; local DB updated only after success.

## 11. Level calibration

| Level | Signals |
|---|---|
| **Mid** | Metadata DB + blob store, upload/download, chunking idea, notification of other clients. |
| **Senior** | Block-level dedup with hashes, commit protocol with `needBlocks`, optimistic concurrency & conflicted copies, change-log cursor, separation of metadata/block planes, resumable uploads, shard by namespace, GC. |
| **Staff** | CDC vs fixed vs rsync trade-offs with numbers, dedup side-channel, three-tree sync correctness (Nucleus), refcount/GC race handling, erasure-coding economics and build-vs-buy storage (Magic Pocket), cross-namespace operations, thundering-herd reconnect, operational integrity (scrubbing, repair). |

## 12. Pitfalls / red flags

- ❌ Uploading whole files for each edit; storing files in a relational DB.
- ❌ Using client clocks/mtime to resolve conflicts.
- ❌ Eventually-consistent metadata with no concurrency control (lost updates).
- ❌ Forgetting garbage collection of blocks and its races.
- ❌ Pushing file contents through the notification channel.
- ❌ Ignoring the dedup privacy side-channel.
- ⚠️ Spending time on UI/auth rather than sync correctness.

## 13. Roadmap concepts used (cross-links) & sources

**In this repo:** [Object storage (S3)](./33-object-storage-s3.md) · [Consistency patterns](../02-cap-consistency-availability/03-consistency-patterns.md) · [Transactions & isolation](../05-databases/07-transactions-and-isolation.md) · [Sharding](../05-databases/04-sharding-and-partitioning.md) · [Idempotency](../07-asynchronism/04-idempotent-operations.md) · [Kafka](../07-asynchronism/05-kafka-and-event-streaming.md) · [Realtime comms](../03-networking-dns-cdn/05-realtime-communication.md) · [Probabilistic structures](../12-distributed-systems-advanced/04-probabilistic-data-structures.md) · [Google Docs case study](./18-google-docs-collaborative-editing.md) · [Pastebin](./02-pastebin.md) · LLD: [In-memory file system](../../LLD/06-lld-problems/34-in-memory-file-system.md)

**External sources**
- [Dropbox Tech: Inside the Magic Pocket](https://dropbox.tech/infrastructure/inside-the-magic-pocket)
- [Dropbox Tech: Rewriting the heart of our sync engine (Nucleus)](https://dropbox.tech/infrastructure/rewriting-the-heart-of-our-sync-engine)
- [Dropbox Tech: Streaming File Synchronization](https://dropbox.tech/infrastructure/streaming-file-synchronization)
- [The rsync algorithm (Tridgell & Mackerras)](https://rsync.samba.org/tech_report/)
- [ByteByteGo system-design-101](https://github.com/ByteByteGoHq/system-design-101) · [system-design-primer](https://github.com/donnemartin/system-design-primer)
