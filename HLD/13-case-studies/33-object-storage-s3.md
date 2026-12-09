# Design an Object Storage System (Amazon S3)

> **Difficulty:** Hard · **Frequently reported at / Likely at:** Amazon (S3/EBS), Google (GCS/Colossus), Microsoft (Azure Blob), Dropbox (Magic Pocket), Meta (Haystack/f4), Cloudflare (R2), Backblaze · **Time budget:** 45 min
> **Roadmap topics exercised:** [Replication](../05-databases/03-replication.md), [Sharding & partitioning](../05-databases/04-sharding-and-partitioning.md), [Consistency patterns](../02-cap-consistency-availability/03-consistency-patterns.md), [Availability in numbers](../02-cap-consistency-availability/05-availability-in-numbers.md), [Consensus](../12-distributed-systems-advanced/01-consensus-paxos-raft.md), [Gossip, quorum, anti-entropy](../12-distributed-systems-advanced/06-gossip-quorum-crdt-and-cdc.md), [Probabilistic structures (Merkle trees)](../12-distributed-systems-advanced/04-probabilistic-data-structures.md)

---

## 1. Problem statement & clarifying questions

Design a durable, highly-available, massively scalable **object store**: users create buckets, `PUT`/`GET`/`DELETE` immutable blobs (bytes to terabytes) addressed by `bucket/key`, with versioning, listing, access control, and lifecycle policies. Think Amazon S3, Google Cloud Storage, Azure Blob, MinIO/Ceph.

| Area | Question | Assumption |
|---|---|---|
| Workload | Small objects (KBs), large (GBs), or both? | Both; median ~ 1 MB, max 5 TB; heavy small-object share by count. |
| Scale | Objects and bytes? | Design target for one large region: **1 EB** logical, 10 trillion objects, ~1 M requests/s (derivation in §3). |
| Durability | Target? | **11 nines** (99.999999999 %) annual object durability. |
| Availability | Target? | 99.99 % for reads/writes (S3 Standard = 99.99 %). |
| Consistency | Strong or eventual? | Strong read-after-write for PUT/DELETE and strongly consistent LIST (S3 since Dec 2020). |
| API | S3-compatible REST? | Yes (PUT/GET/HEAD/DELETE/LIST, multipart upload, presigned URLs, versioning). |
| Mutability | Update in place? | **No** — objects are immutable; overwrite = new version. |
| Features | Versioning, lifecycle, replication across regions, encryption, ACLs/IAM, events? | Yes, at design level. |
| Storage classes | Hot/cold tiers? | Standard, Infrequent Access, Archive (brief). |
| Cost | Matters? | Yes — erasure coding exists to cut cost vs 3× replication. |

## 2. Requirements

**Functional**
1. Create/delete buckets (globally unique names, region-bound).
2. `PUT object` (single or multipart), `GET object` (full or byte-range), `HEAD`, `DELETE`.
3. `LIST` objects by prefix/delimiter with pagination (lexicographic order).
4. Versioning (keep prior versions, delete markers), lifecycle rules (expire/transition).
5. Access control: IAM policies, bucket policies, presigned URLs.
6. Server-side encryption (SSE-S3/KMS), checksums, cross-region replication, event notifications.

**Non-functional**
| Property | Target |
|---|---|
| Durability | 11 nines per object per year |
| Availability | 99.99 % (≈ 52 min downtime/yr) |
| Consistency | Strong read-after-write and list-after-write |
| Latency | First-byte p50 ≈ 20–50 ms (HDD fleet), p99 < 200 ms; not a database |
| Throughput | Aggregate scales linearly with nodes; per-prefix ≥ 3 500 PUT / 5 500 GET per s (S3 documents these per-prefix limits) |
| Scalability | Exabytes, trillions of objects, no practical bucket size limit |
| Cost | Minimise $/GB-month: storage overhead ≤ 1.5× |
| Security | Encryption at rest/in transit, tenant isolation |

## 3. Capacity estimation

**Scale target (one large region):** 1 EB (10¹⁸ B) logical stored, 10 T (10¹³) objects ⇒ mean size 100 KB (skewed: many tiny, few huge).

**Request rate**
- 1 M req/s average (GET:PUT:LIST ≈ 80:15:5), peak ×3 = 3 M/s. GET 800 k/s; PUT 150 k/s; LIST 50 k/s.
- Ingress: PUT 150 k/s × 1 MB avg-by-bytes ≈ 150 GB/s = 1.2 Tbit/s; egress GET bytes ≈ 5× → ~0.75 TB/s.

**Raw storage**
- 3× replication: 3 EB raw. With erasure coding **(k=8, m=4 → 12 shards; overhead 1.5×)**: 1.5 EB raw. Saves 1.5 EB ≈ 50 %. With 20 TB HDDs: 1.5 EB ÷ 20 TB = **75 000 drives** (+15 % spare/ failure margin ≈ 86 000), at 60–100 drives/chassis (≈ 1 000 storage nodes).
- Annual failure rate (AFR) 1.5 % → **~1 300 drive failures/year ≈ 3.5/day** → continuous repair is a *normal* operating mode.

**Metadata**
- 10 T objects × ~300 B metadata (key ≤ 1 KB avg 100 B, size, etag, version, shard map, ACL ref, timestamps) = **3 PB** of metadata (≈ 0.2 % of data). Sharded KV/LSM database across thousands of nodes; hot working set cached in RAM.
- Metadata write rate = PUT + DELETE + multipart commits ≈ 200 k/s; ≈ 60 MB/s of metadata — modest, but reads (HEAD/GET lookups 800 k/s) need caching.

**Network inside the region**
- Erasure-coded PUT of 1 MB: client → front-end → 12 shards of 128 KB = 1.5 MB written inside (1.5× amplification). Repair traffic: losing one 20 TB drive triggers reading k=8 shards per stripe to rebuild ⇒ **160 TB read to rebuild 20 TB** (8× amplification) — a key EC cost; with 3.5 failures/day = 560 TB/day repair reads ≈ 6.5 GB/s: small vs fabric capacity but must be rate-limited. Use **LRC** (local reconstruction codes) to cut repair reads.

## 4. API design

S3-style REST over HTTPS (virtual-hosted style `https://bucket.s3.example.com/key`).

```http
PUT /photos/2026/11/cat.jpg HTTP/1.1                 # Host: mybucket.s3.example.com
Authorization: AWS4-HMAC-SHA256 Credential=.../s3/aws4_request, SignedHeaders=..., Signature=...
Content-Length: 1048576  | Content-MD5 / x-amz-checksum-sha256: ...   | x-amz-server-side-encryption: aws:kms
Expect: 100-continue
-> 200 OK  ETag: "d41d8cd98f00b204e9800998ecf8427e"  x-amz-version-id: 3HL4kqtJlcpXroDTDmJ+rmSpXd3dIbrHY

GET /photos/2026/11/cat.jpg            Range: bytes=0-1023     -> 206 Partial Content
HEAD /photos/...                        -> metadata only
DELETE /photos/...  (versioned bucket)  -> 204 + delete marker; DELETE ?versionId=... removes a version
GET /?list-type=2&prefix=photos/2026/&delimiter=/&max-keys=1000&continuation-token=...   # LIST

# Multipart upload for big objects
POST /big.iso?uploads                         -> { "UploadId":"u-123" }
PUT  /big.iso?partNumber=7&uploadId=u-123     -> ETag of part (parts 5 MB–5 GB, up to 10 000 parts)
POST /big.iso?uploadId=u-123  (XML list of part ETags)  -> completes: object appears atomically
DELETE /big.iso?uploadId=u-123                -> abort (parts garbage-collected)

# Presigned URL: server signs (method, resource, expiry) → client uploads/downloads directly without credentials
GET https://bucket.../key?X-Amz-Algorithm=AWS4-HMAC-SHA256&X-Amz-Expires=900&X-Amz-Signature=...
```
- **Idempotency:** PUT of the same key is idempotent in effect (last-writer-wins by commit order). Multipart `CompleteMultipartUpload` is idempotent for the same part list.
- **Pagination:** `continuation-token` = opaque encoded last key; results are lexicographic; `delimiter=/` groups "folders" as CommonPrefixes — folders don't really exist.
- **Auth:** SigV4 (HMAC over canonical request), IAM policy evaluation, bucket policies, ACLs; presigned URLs for delegated access. Rate limit/503 SlowDown with exponential backoff.

## 5. Data model

Two completely different planes — **metadata** (small, indexable, transactional, key-ordered) and **data** (large, immutable, streamed):

```
BUCKET  : name -> {owner, region, versioning_state, policy, lifecycle, encryption config, creation_ts}
OBJECT  : (bucket_id, key, version_id) -> {
             size, content_type, etag, checksum, user_metadata, ACL ref, storage_class,
             created_ts, is_delete_marker,
             data_location: [ chunk_id ... ] or inline bytes (tiny objects)
          }
CHUNK   : chunk_id -> {placement_group_id, erasure_scheme (8+4), shard_locations[12] = (node,disk,extent), crc/sha per shard, state}
MULTIPART: (bucket, upload_id) -> {key, initiated_ts, parts: {n -> (etag, chunk_ids, size)}}
```
- **Metadata store:** a distributed, sharded, **ordered** key–value store (S3 uses a custom DynamoDB-like system; GCS uses Spanner/Bigtable; Azure uses range partitions over a stream layer). Row key = `bucket_id + key + inverted_version` so a LIST prefix scan is a contiguous range scan and the newest version comes first. **Partitioned by key range** (not hash) because LIST needs ordering; automatic **range splitting** on load/size (hot prefix → split). SQL not needed; ordered NoSQL/LSM with strong consistency per row, possibly via Paxos/Raft groups per range ([consensus](../12-distributed-systems-advanced/01-consensus-paxos-raft.md)).
- **Data store:** immutable *extents/blobs* appended to large log-structured files on disks (e.g. 1–64 GB extents, as in Facebook Haystack/Colossus/Azure Stream layer). **Small objects** are packed together in large files to avoid per-file inode/seek overhead (Haystack: one disk seek per read, in-memory index of needles).
- **Placement group (PG)/ volume:** shards are placed on a set of 12 disks in distinct failure domains (rack/AZ/power). Many objects share a PG, so metadata per object stays small and repair operates on PGs not objects (Ceph/RADOS idea).
- **Why separate:** the metadata path needs low latency, strong consistency, and ordered scans on a tiny dataset (0.2 % of bytes); the data path needs raw throughput on cheap HDDs. They scale independently.

## 6. High-level architecture

```mermaid
flowchart TB
    C["Clients / SDKs"] --> DNS["DNS + Load balancers (L4/L7)"]
    DNS --> FE1["Front-end / API gateway fleet (stateless): auth, throttling, TLS, request routing"]
    FE1 --> IAM["IAM / policy service"]
    FE1 --> MS["Metadata service (partitioned, strongly consistent KV)"]
    FE1 --> DS["Data service (storage coordinator)"]
    MS --> META[("Metadata store: ordered KV range partitions + Raft/Paxos groups")]
    DS --> PLC["Placement service (maps chunk to disk set, failure domains)"]
    DS --> SN1["Storage node 1 (JBOD HDD, extent files)"]
    DS --> SN2["Storage node 2"]
    DS --> SNN["Storage node N (12 shards of one stripe on distinct nodes/racks/AZs)"]
    subgraph Background["Background services"]
        REP["Repair / rebuild (re-protect after failures)"]
        SCR["Scrubber / checksum auditor"]
        GC["Garbage collector (deleted + multipart-abandoned + orphan chunks)"]
        LIFE["Lifecycle & tiering engine"]
        XRR["Cross-region replication"]
        EVT["Event notifications (SNS/SQS)"]
        BAL["Rebalancer / compaction"]
    end
    META --> LIFE
    META --> GC
    REP --> SN1
    SCR --> SN2
    GC --> SNN
    XRR --> OTHER["Remote region"]
    MS --> EVT
```

### 6.1 PUT (write path)
```mermaid
sequenceDiagram
    participant C as Client
    participant FE as Front-end
    participant DS as Data service
    participant SN as Storage nodes (12)
    participant MS as Metadata service
    C->>FE: PUT /bucket/key (body, checksum)
    FE->>FE: authN (SigV4), authZ (IAM), validate
    FE->>DS: stream object (chunk into 4-64 MB segments)
    DS->>DS: erasure-encode segment (8 data + 4 parity), compute per-shard checksums
    DS->>SN: write 12 shards in parallel to distinct failure domains
    SN-->>DS: acks (need all 12 or >= 10 with async repair of the rest)
    DS-->>FE: chunk ids + locations
    FE->>MS: commit metadata (bucket,key,new version) = chunk list, etag, size  (the atomic commit point)
    MS-->>FE: committed (replicated via quorum/Raft)
    FE-->>C: 200 OK + ETag + versionId
    Note over DS,SN: Data written before metadata. If metadata commit never happens, chunks are orphans reclaimed by GC.
```
**Atomic visibility rule:** an object exists **iff** its metadata row is committed. Data is written first (idempotent, immutable, content-addressed or UUID-addressed), then a single-row metadata commit flips visibility — all-or-nothing without 2PC.

### 6.2 GET (read path)
1. Front-end authenticates, looks up metadata (`bucket,key[,version]`) → chunk list + locations (cached in front-end memory with short TTL / version validation).
2. Data service reads from **any 8 of 12 shards** (fast path: the 8 *data* shards, no decode; if one is slow/unavailable, fetch a parity shard and decode); verifies checksums; streams to client. Range GETs read only the shards covering the requested bytes.
3. Optional **hedged reads**: request 9–10 shards and use the first 8 to arrive → cuts tail latency.

### 6.3 LIST
Metadata range scan on `(bucket_id, prefix…)`, filtered by version/delete markers, grouped by delimiter, paginated by continuation token. Strong consistency since reads go to the partition's leader (or use linearizable follower reads with leases).

## 7. Deep dives

### 7.1 Replication vs erasure coding, and the 11-nines math

**3× replication:** simple, fast reads (any replica), cheap repair (copy one replica = 1× read), cost 3× storage (200 % overhead). Survives 2 simultaneous losses.

**Reed–Solomon erasure coding RS(k, m):** split data into k data shards, compute m parity shards; **any k of the k+m shards reconstruct the object**. Overhead = (k+m)/k. Survives any m losses.

| Scheme | Overhead | Failures tolerated | Read repair cost | Notes |
|---|---|---|---|---|
| 3× replication | 3.0× | 2 | 1× | Best for hot/small objects, simplest |
| RS(6,3) | 1.5× | 3 | 6× | Common (HDFS EC default) |
| RS(8,4) | 1.5× | 4 | 8× | Our choice; spreads across 12 failure domains |
| RS(10,4) | 1.4× | 4 | 10× | Used by Facebook f4-like warm storage |
| LRC(12,2,2) | 1.33× | any 3 + many 4 | ~6× | Azure's local reconstruction codes: local parities reduce repair reads |
| RS(17,3)… | 1.18× | 3 | 17× | Archive tiers |

**Trade-offs of EC:** (1) CPU for encode/decode (mitigated by SIMD/ISA-L, ~GB/s per core); (2) **small objects**: striping 100 KB across 12 shards → 8 KB shards, inefficient (seek-bound) — pack small objects into larger segments or **replicate small objects, EC large ones**; (3) **repair amplification** (read k to rebuild 1); (4) write latency = slowest of 12 (use quorum acks ≥ k+1…); (5) reads need ≥ k nodes touched → higher fan-out than replication.

**Durability math (illustrative, not S3's actual internals):**
Model: each shard lives on a disk with AFR λ = 1.5 %/yr ⇒ per-hour failure prob p_h ≈ 0.015/8760 ≈ 1.7×10⁻⁶. After a failure, repair completes in time T_r (say 6 hours, thanks to parallel repair across many disks). An object is lost only if more than m shards fail within overlapping windows before repair.

For **3× replication (m=2 of 3):** probability that a given object loses all 3 copies within a repair window. P(one specific other copy dies during T_r) ≈ λ·T_r/8760 = 0.015 × 6/8760 ≈ 1.03×10⁻⁵. Both other copies die: ≈ (1.03×10⁻⁵)² ≈ 1.06×10⁻¹⁰. A given object's first failure occurs at rate 3λ per year = 0.045. So annual loss probability ≈ 0.045 × 1.06×10⁻¹⁰ ≈ **4.8×10⁻¹²** → ~11.3 nines. (Matches the "11 nines" ballpark — but note independent failures assumption and instantaneous 6 h repair.)

For **RS(8,4) (12 shards, lose when ≥ 5 fail before repair):** first failure rate 12λ = 0.18/yr; need 4 more failures among remaining 11 within the repair window: ≈ C(11,4) × q⁴ with q = 1.03×10⁻⁵ → 330 × 1.13×10⁻²⁰ = 3.7×10⁻¹⁸; annual loss ≈ 0.18 × 3.7×10⁻¹⁸ ≈ **6.7×10⁻¹⁹** → ~18 nines on paper, **better than 3× replication at half the cost** — because tolerating 4 failures beats tolerating 2. 

Reality check: real durability is dominated **not by random independent disk failures** but by **correlated** and **systemic** events: rack/power/AZ loss, firmware bug hitting a whole batch of drives, software bugs (bad EC code, GC deleting live data), operator error, bit rot (silent corruption). Hence:
- Spread shards across **racks and AZs** (placement honouring failure domains: 12 shards over 3 AZs = 4/AZ ⇒ survive an AZ loss with RS(8,4) since losing 4 is tolerable — but then no further failure tolerated during the outage).
- **Continuous integrity scrubbing:** checksum every shard on write, verify on read, background scrub re-reads all data every ~2–4 weeks; repair on mismatch. (Without scrubbing, latent sector errors accumulate silently.)
- **Fast repair** is the biggest lever (MTTR ↓ ⇒ failure probability ↓ quadratically/ polynomially in exponent). Prioritise repair of stripes with fewest remaining shards ("most at risk first").
- End-to-end checksums from client (`x-amz-checksum-sha256`) to disk and back; verify after encode.
- **Defence in depth**: versioning + delete protection (MFA delete, object lock) to guard against *human* error — the actual largest cause of data loss; cross-region replication for region-level disaster.
Say clearly: "11 nines" is a design target validated by modelling + operations, not a measured guarantee.

### 7.2 Metadata path vs data path, and partitioning for LIST

- **Metadata** needs: (a) point lookups by `(bucket,key)`, (b) ordered range scans (LIST), (c) atomic single-key commits, (d) strong consistency, (e) high availability.
- **Range-partitioned ordered store:** split the keyspace into ranges (e.g. 10 GB or a QPS threshold); each range is a Raft/Paxos group (3 replicas across AZs) with a leader that serves linearizable reads/writes. A **partition map** (meta-ranges, like Bigtable's METADATA tablets / Spanner directories) is cached by front-ends.
- **Hot prefixes:** keys like `logs/2026-11-29/…` (timestamp-prefixed, sequential) create **hot ranges** → one range serves all writes. S3 advises key-randomisation historically; modern S3 auto-splits and scales *per prefix* (3 500 PUT/s, 5 500 GET/s per prefix) and users spread over prefixes. The system must: detect hot ranges (load-based splitting), pre-split on bucket creation upon request, and throttle with 503 SlowDown while splitting.
- **LIST at scale:** `ListObjectsV2` reads ranges in order; with a delimiter it must skip over whole sub-trees ("seek past prefix") — implemented as a seek to `prefix + '\xFF'` after summarising each common prefix; versioned buckets need to skip delete markers and non-current versions.
- **Strong consistency (post-2020 S3):** achieved by making the metadata layer's reads authoritative — a replicated log per partition and a **witness/cache-coherence protocol**: caches in the front-end learn about writes through a "witness" component that tracks whether a cached entry may be stale (AWS Re:Invent description) — alternative simple design: all reads via leader with read leases.
- **Metadata scaling math:** 3 PB metadata / 10 GB per range = 300 000 ranges × 3 replicas = ~1 M range replicas on ~ 5 000 metadata nodes (SSD) — each holding 200 ranges.

### 7.3 Multipart upload, large objects, and uploads at scale

**Why:** objects up to 5 TB cannot go in one HTTP request reliably (network failure → restart from zero). Multipart gives **parallelism** (many connections), **resumability** (retry just a failed part), and **pipelining** (start uploading before the whole file exists).

**Mechanics**
1. `CreateMultipartUpload` → server returns `upload_id` and writes a *pending upload* metadata record.
2. Client uploads parts (5 MB–5 GB each, up to 10 000 parts; e.g. 64 MB parts × 16 in parallel). Each part is independently erasure-coded and stored as its own chunk(s); returns per-part ETag (MD5/checksum). Parts can arrive in any order and be re-uploaded (last write wins for that part number).
3. `CompleteMultipartUpload(list of (part#, etag))` → server validates ETags/sizes (all but the last part ≥ 5 MB), then **atomically commits a single metadata row** whose data_location is the ordered list of part chunks. **No data copying** — the "concatenation" is metadata-only. That's why complete is fast and atomic.
4. `Abort` or **lifecycle rule** (e.g. abort incomplete uploads after 7 days) triggers GC of orphan parts — a classic hidden cost source.
5. The object ETag for multipart isn't the MD5 of the whole content (it's MD5 of concatenated part MD5s + `-N`); use the additional checksum header for integrity.

**Client-side tuning:** adaptive part size (object_size / 10 000 ≥ part size), parallel connections ~ bandwidth-delay product, retry with exponential backoff and jitter, byte-range GET parallelisation for downloads, **Transfer Acceleration** / edge ingress for far clients ([CDN](./32-content-delivery-network.md) for downloads).

**Presigned/direct uploads:** app server mints presigned URLs; client uploads directly to storage — keeps big bytes off app servers (see [Dropbox](./17-dropbox-google-drive.md), [Instagram](./12-instagram-photo-sharing.md)).

**Deduplication & content-addressing (variant):** chunk by content hash (Dropbox/Backup systems) — not in plain S3; mention as a design option for backup stores with a global fingerprint index.

### 7.4 Consistency model and the failure matrix

- **Write commit point** = metadata row commit via consensus → **read-after-write** for new objects, overwrites, deletes, and LIST are all strongly consistent (S3: since Dec 2020; previously eventual for overwrite/delete/list). Concurrent writers to the same key: **last-writer-wins** by commit timestamp/order (no locks; use conditional writes `If-None-Match`/`If-Match` (S3 added conditional writes in 2024) or versioning for coordination).
- **No multi-key transactions.** Rename = copy + delete (O(size) — object stores aren't file systems; S3 "folders" are a UI illusion). Directory-heavy workloads should use a file-system layer (HDFS, S3 Express One Zone directory buckets, or table formats like Iceberg/Delta that commit via a single metadata pointer swap).
- **Failures:**

| Failure | Behavior |
|---|---|
| Storage node dies mid-PUT | DS retries to a replacement node within the PG (placement service picks another); or commits with ≥ k+m−1 shards and repair completes the rest |
| Front-end dies mid-PUT | Client retries; orphan chunks GC'd; no metadata → object invisible |
| Metadata leader dies | Raft election < 1–10 s; writes pause for that range only |
| AZ outage | RS(8,4) with 4 shards/AZ still serves reads (8 of 12); metadata quorum 2/3 survives |
| Bit rot | Checksum mismatch → read from other shards → repair-in-place |
| Network partition | Minority side can't commit metadata (CP for writes in that partition); reads may be served only if lease valid — consistent with strong consistency ([CAP](../02-cap-consistency-availability/01-cap-theorem.md)) |
| Accidental delete | Versioning + delete markers + Object Lock; lifecycle deletion delayed; backups of metadata |

### 7.5 Garbage collection, lifecycle, and storage classes (brief)
- **Deletes are logical first:** a DELETE writes a tombstone/delete marker; chunk reclamation happens later via **mark-and-sweep GC** (scan metadata for referenced chunk IDs; anything older than a safety window (e.g. 7–14 days) and unreferenced is deleted). The safety window protects against races (chunk written, metadata not yet committed) and metadata bugs.
- **Lifecycle engine:** scans metadata (it's a giant batch job over trillions of keys — shard by range, throttle) and applies transitions (Standard → IA → Glacier-type archive: more aggressive EC, tape/ cold HDD, retrieval delay) and expirations.
- **Compaction:** deleted bytes inside extents are reclaimed by rewriting live objects to new extents once an extent is > 50 % garbage (LSM-like compaction, background, rate-limited).

## 8. Scaling, bottlenecks & failure modes

| Area | Problem | Mitigation |
|---|---|---|
| Metadata hot partitions | Sequential key prefixes concentrate load | Range auto-splitting, per-prefix rate limits, 503 SlowDown + client backoff, hash-prefix guidance |
| LIST on huge buckets | Slow, expensive | Prefix+delimiter, pagination, S3 Inventory (daily manifest) instead of LIST for analytics |
| Small-object overhead | Seeks/inodes dominate | Pack into large extents; replicate tiny objects or inline in metadata (< 4–128 KB) |
| Repair storms | After rack loss, re-replicating TBs saturates network | Rate-limited, prioritised repair; LRC codes; spare capacity headroom (≥ 15 %); don't auto-repair on transient failures for first ~15 min (avoid flapping) |
| Correlated failures | Bad drive firmware batch | Diversify vendors/batches across stripes; staged firmware rollouts |
| Silent data corruption | Checksums fail later | End-to-end checksums, scrubbing, parity verify |
| Capacity imbalance | Full disks | Rebalancer, weighted placement by free space, avoid 100 % utilisation (80–85 % cap) |
| Front-end overload | Spikes | Throttling per account/bucket, load-shedding, autoscaling, request-class priority (GET over LIST) |
| Cross-region replication lag | Stale replicas | Async, monitored RPO (S3 RTC: 15 min SLA); ordering by version |
| GC bugs | Live data deleted (catastrophic) | Safety windows, soft-delete, two-phase confirm, audit & canary |
| Metadata loss | Objects unreachable even if data exists | Metadata replicated 3× with Raft + periodic snapshots + data-layer self-describing headers (chunk includes object key for disaster rebuild) |
| Auth/IAM outage | Everything fails | Cached policies, regional isolation |

**At 10×:** more partitions, more cells (independent "cells" of storage/metadata to limit blast radius), reduce HDD cost via denser EC and SMR drives, and rely more on automation for repair/capacity (humans can't hand-handle 10× failures/day).

## 9. Trade-offs & alternatives

| Decision | Choice | Alternative | Rationale |
|---|---|---|---|
| Redundancy | EC RS(8,4) for ≥ 1 MB objects; 3× replicas for tiny/hot | All replication | 50 % cheaper at higher durability, but more CPU and repair IO |
| Metadata partitioning | Range-partitioned ordered KV | Hash-partitioned | LIST/prefix scans need order; hash gives better load spread |
| Consistency | Strong (consensus on metadata) | Eventual (S3 pre-2020, Dynamo-style) | Simplifies apps (no stale reads); cost: availability for minority partitions |
| Data layout | Append-only extents + GC | In-place update | Immutability → easy replication/EC/caching |
| Commit protocol | Data first, then single-row metadata commit | 2PC across data and metadata | Atomic visibility with no distributed transaction |
| Dedup | None (per-object) | Global content-addressed dedup | Dedup helps backup workloads but costs index + privacy side-channels |
| Failure domains | Spread over 3 AZs | Single AZ (S3 One Zone) | Durability vs cost |
| File semantics | Flat namespace | Hierarchical FS | Flat scales; directories add rename/lock complexity |
| Tiering | Lifecycle rules | Always hot | Cost |

## 10. Follow-up questions (with answers)

1. **Erasure coding vs replication — when each?** Replication for small/hot/low-latency data where repair simplicity and read fan-out matter; EC for large, warm/cold objects to get 1.2–1.5× overhead with higher durability. Hybrid by size/age: replicate on ingest, transcode to EC in the background ("hot → warm").
2. **How do you compute durability?** Model failure rate per shard, repair time, number of tolerated losses; probability that > m shards fail within a repair window, times stripe count; then apply correlated-failure margins. Show the 3× vs RS(8,4) calc and emphasise MTTR and failure-domain placement.
3. **How is a PUT made atomic?** Data first to many shards (immutable, unreferenced), then one linearizable metadata commit. Readers only see objects with committed metadata. Crashes leave orphans that GC reclaims.
4. **How do you do multipart uploads and why?** Parts upload in parallel with independent retries; completion stitches a metadata-only manifest atomically. Handles 5 TB objects, flaky links; abort/lifecycle cleans abandoned parts.
5. **How is LIST consistent and fast?** Ordered range-partitioned metadata with prefix scans, cached partition map, delimiter-skipping seeks, leader reads (or leases) for strong consistency; huge buckets use inventory reports.
6. **What if two clients PUT the same key concurrently?** Last committed metadata wins (ordered by consensus log); both writes succeed individually; use versioning to retain both, or conditional writes (`If-None-Match: *`) for create-only/CAS semantics.
7. **How would you detect and fix bit rot?** Per-shard checksums verified on every read plus a scrubber that periodically re-reads everything; on mismatch reconstruct from other shards and rewrite to a new disk; alert on elevated rates (bad batch).
8. **How do you handle a hot object (viral file)?** Front-end/edge cache, CDN, replicate hot object shards or add a read-cache tier (SSD), request coalescing; GET fan-out spreads across multiple copies if we keep replicas of hot data.
9. **How do you delete safely?** Logical tombstone → time-delayed mark-and-sweep GC with safety window; versioning and Object Lock for protection; two-person rule for bulk deletions of customer data.
10. **How does cross-region replication work and what guarantees?** Change-feed from metadata (ordered per key), async copy of object + metadata to the destination region, retries with idempotent version IDs, replication-lag SLO; conflicts resolved by version/timestamp; not strongly consistent across regions ([consistency patterns](../02-cap-consistency-availability/03-consistency-patterns.md)).
11. **Why doesn't S3 support append or rename?** Immutable objects simplify EC/replication/caching; rename would require atomically updating many keys or moving data. Use copy+delete or a metadata layer (Iceberg) for atomic table commits. (Azure/GCS appends exist via different primitives.)
12. **How do you support presigned URLs securely?** HMAC signature over method+path+expiry+headers with the signer's secret; verified by front-end; short expiries; scoped to one object; revocation by rotating/disabling signing identity.
13. **How would you cut cost 30 %?** Denser EC (e.g. RS(12,4)/LRC), tiering with lifecycle, small-object packing, larger HDDs/SMR for cold, compress, lower replication for derived data, reduce repair amplification, better capacity utilisation.

## 11. Level calibration

| Level | Expectations |
|---|---|
| **Mid** | Front-end + metadata DB + blob servers; replicate 3×; PUT/GET flow; chunking big files; mentions checksums and presigned URLs; knows S3 is eventually/strongly consistent. |
| **Senior** | Separates metadata/data planes; range-partitioned metadata with split/hot-spot discussion; erasure coding with overhead and repair trade-offs; multipart upload semantics; durability math sketch; GC and orphan handling; failure-domain-aware placement; consensus for metadata; scrubbing. |
| **Staff** | Quantitative durability model incl. correlated failures and MTTR; LRC/EC engineering (small-object packing, repair bandwidth budgets); cell-based architecture for blast radius; strong consistency implementation details (witness/leader leases); storage-tier economics (HDD/SMR/tape); operational safety (GC safety windows, deletion protections, metadata disaster recovery); multi-region replication semantics and compliance. |

## 12. Pitfalls / red flags

- 🔴 Storing blobs in a relational DB or a single filesystem; no metadata/data separation.
- 🔴 Proposing update-in-place or POSIX semantics (rename/append) without acknowledging the trade-offs.
- 🔴 Hash-partitioned metadata with no plan for ordered LIST.
- 🔴 "3 replicas = 11 nines" without a reason, or ignoring correlated failures and bit rot.
- 🔴 Committing metadata before data is durable (dangling pointers) — wrong order.
- 🔴 2PC between data and metadata layers.
- 🔴 No GC / orphan handling; no safe-delete window.
- 🔴 Ignoring repair bandwidth and EC repair amplification.
- 🔴 Neglecting hot-prefix problems and request throttling.
- ⚠️ Treating "folders" as real structures.

## 13. Roadmap concepts used (cross-links) & sources

**In this repo**
- [Replication](../05-databases/03-replication.md) · [Sharding & partitioning](../05-databases/04-sharding-and-partitioning.md) · [NoSQL types](../05-databases/02-nosql-types.md) · [SQL tuning & LSM](../05-databases/06-sql-tuning-and-indexing.md)
- [CAP theorem](../02-cap-consistency-availability/01-cap-theorem.md) · [Consistency patterns](../02-cap-consistency-availability/03-consistency-patterns.md) · [Availability patterns](../02-cap-consistency-availability/04-availability-patterns.md) · [Availability in numbers](../02-cap-consistency-availability/05-availability-in-numbers.md)
- [Consensus (Paxos/Raft)](../12-distributed-systems-advanced/01-consensus-paxos-raft.md) · [Gossip, quorum, anti-entropy](../12-distributed-systems-advanced/06-gossip-quorum-crdt-and-cdc.md) · [Merkle trees & Bloom filters](../12-distributed-systems-advanced/04-probabilistic-data-structures.md) · [Time & clocks](../12-distributed-systems-advanced/03-time-clocks-and-ordering.md)
- [Security patterns (valet key)](../11-reliability-resiliency-security/03-security-patterns.md) · [Data management patterns (valet key, static content hosting)](../10-cloud-design-patterns/02-data-management-patterns.md) · [High-availability patterns](../11-reliability-resiliency-security/01-high-availability-patterns.md)
- Related cases: [Dropbox/Google Drive](./17-dropbox-google-drive.md) · [Distributed key-value store](./04-distributed-key-value-store.md) · [CDN](./32-content-delivery-network.md) · [Video streaming](./13-video-streaming-youtube-netflix.md) · [Instagram](./12-instagram-photo-sharing.md) · [Pastebin](./02-pastebin.md) · [Distributed message queue](./23-distributed-message-queue-kafka.md)
- LLD: [In-memory file system](../../LLD/06-lld-problems/34-in-memory-file-system.md) · [Hash map](../../LLD/06-lld-problems/12-hash-map.md)

**External sources**
- AWS — [Amazon S3 data consistency model](https://docs.aws.amazon.com/AmazonS3/latest/userguide/Welcome.html#ConsistencyModel) · [S3 User Guide](https://docs.aws.amazon.com/AmazonS3/latest/userguide/Welcome.html) · [Multipart upload overview](https://docs.aws.amazon.com/AmazonS3/latest/userguide/mpuoverview.html)
- AWS News — [Amazon S3 Update: Strong Read-After-Write Consistency](https://aws.amazon.com/blogs/aws/amazon-s3-update-strong-read-after-write-consistency/)
- Beaver et al. (Facebook) — [Finding a Needle in Haystack: Facebook's Photo Storage (OSDI 2010)](https://www.usenix.org/legacy/event/osdi10/tech/full_papers/Beaver.pdf)
- Muralidhar et al. — [f4: Facebook's Warm BLOB Storage System (OSDI 2014)](https://www.usenix.org/system/files/conference/osdi14/osdi14-paper-muralidhar.pdf)
- Huang et al. — [Erasure Coding in Windows Azure Storage (USENIX ATC 2012)](https://www.usenix.org/conference/atc12/technical-sessions/presentation/huang)
- Calder et al. — [Windows Azure Storage: A Highly Available Cloud Storage Service with Strong Consistency (SOSP 2011)](https://dl.acm.org/doi/10.1145/2043556.2043571)
- Weil et al. — [Ceph: A Scalable, High-Performance Distributed File System (OSDI 2006)](https://www.usenix.org/legacy/event/osdi06/tech/full_papers/weil/weil.pdf) · Ghemawat et al. — [The Google File System](https://research.google/pubs/the-google-file-system/)
- Dropbox — [Inside the Magic Pocket](https://dropbox.tech/infrastructure/inside-the-magic-pocket)
- [system-design-primer](https://github.com/donnemartin/system-design-primer) · [ByteByteGo system-design-101](https://github.com/ByteByteGoHq/system-design-101) · Alex Xu, *System Design Interview Vol. 2* — "S3-like Object Storage"
