# Design a Distributed Unique ID Generator (Snowflake)

> **Difficulty:** Medium · **Frequently reported at:** Twitter/X, Meta, Uber, Amazon, Stripe, Discord, ByteDance (classic chapter in *System Design Interview Vol. 1*; also the hidden sub-problem of URL shorteners, chat, feeds and payments) · **Time budget:** 30–45 min
> **Roadmap topics exercised:** [ID generation & distributed locks](../12-distributed-systems-advanced/05-distributed-locking-and-id-generation.md) · [Time, clocks & ordering](../12-distributed-systems-advanced/03-time-clocks-and-ordering.md) · [Sharding](../05-databases/04-sharding-and-partitioning.md) · [SQL tuning & indexing (B-tree locality)](../05-databases/06-sql-tuning-and-indexing.md) · [Idempotent operations](../07-asynchronism/04-idempotent-operations.md)
> **Related:** [URL shortener](01-url-shortener.md) · [Chat system (message IDs)](11-chat-system-whatsapp.md) · [News feed](10-news-feed-twitter.md) · [Payment system](20-payment-system.md) · [Distributed lock service](25-distributed-lock-service.md)

## 1. Problem statement & clarifying questions

> "Design a service that generates globally unique IDs for rows/events across many machines, at very high throughput, with minimal coordination."

On one machine `AUTO_INCREMENT` solves it. Once you shard the database, run multi-region, or need IDs *before* the row reaches the database (events, messages, idempotency keys), you need IDs generated **without a central bottleneck** that are still **unique**, and often **roughly time-sortable**.

| Group | Question | Assumption |
|---|---|---|
| Format | Numeric? Max length? 64-bit? | **64-bit unsigned/signed integers** (fits `BIGINT`, JS safe-int caveat noted) |
| Ordering | Must IDs be strictly monotonic? k-sortable by time? | **Roughly sortable by creation time** (k-sortable); strict global order not required |
| Scale | IDs/s? | **1 M IDs/s** globally (peak 10 M/s); each ID-issuing node ≥ 10 K/s |
| Latency | Per-ID latency? | **< 1 ms**, ideally in-process (zero network) |
| Availability | Can the ID service be down? | No: the write path depends on it. ≥ 99.99 %, **no SPOF** |
| Uniqueness | Strictly unique? Gaps OK? | **Strictly unique**; gaps are fine |
| Predictability | Should IDs leak volume/rate? | Prefer opaque for public IDs (can map/obfuscate) |
| Lifetime | How long must they last? | ≥ 69 years from a custom epoch |
| Topology | Multi-datacentre? | Yes; DC id embedded |
| Security | Guessable IDs a problem? | For public resources, yes → don't expose raw sequential IDs |

## 2. Requirements

**Functional**
1. `next_id()` returns a unique 64-bit integer.
2. IDs are **k-sortable by time** (`id1 < id2` when generated ≥ k ms apart) — makes B-tree inserts append-like and enables "time-range by ID" queries and cursor pagination.
3. Generation works with **no coordination on the hot path**.
4. Optional: batch API `next_ids(n)`, parse ID → (timestamp, DC, worker, seq) for debugging.

**Non-functional**
- **Throughput**: ≥ 10 K IDs/s per generator; horizontally scalable.
- **Latency**: microseconds in-process.
- **Availability**: tolerates node, AZ, DC loss; no SPOF.
- **Correctness**: never issue duplicates, even across restarts and clock anomalies.
- **Size**: 64-bit (smaller than UUID's 128-bit → smaller indexes, faster joins, half the memory).

## 3. Capacity estimation

- **Rate**: 1 M IDs/s average, 10 M/s peak.
- **Per-node capacity** (Snowflake layout, 12-bit sequence): 2¹² = **4 096 IDs per ms per worker = 4.096 M IDs/s per worker**. Even a single worker covers 10 M/s peak *if the CPU allows*; for fault-tolerance & locality run e.g. 64 workers → average load per worker 15.6 K/s (0.4 % of capacity).
- **Lifetime**: 41 bits of milliseconds = 2⁴¹ ms = 2.199 × 10¹² ms ≈ **69.7 years** from a custom epoch (e.g. 2024-01-01 → good until ~2093).
- **Worker space**: 10 bits = **1 024 workers** (e.g. 5 bits DC × 5 bits machine = 32 × 32).
- **Storage of IDs**: 8 B/ID vs 16 B UUID. For a 20 B-row table with 3 secondary indexes, that's (16 − 8) × 20 B × 4 = **640 GB saved** just in key bytes, before B-tree fan-out gains (more keys per page).
- **Cache/Index locality**: random UUIDv4 primary keys scatter inserts across the whole B-tree (page splits, cache misses, 2–5× slower insert at scale); time-ordered IDs append to the rightmost leaf.
- **Ticket-server alternative**: 1 M IDs/s via a central DB `INSERT … ON DUPLICATE KEY` = impossible on one node; batching 1 000 IDs/trip → 1 000 trips/s — feasible but requires a service tier (§7.1).
- **Clock arithmetic**: NTP typically keeps clocks within ~1–10 ms (datacentre, chrony ≪ 1 ms); if a clock steps back by 5 ms we must refuse/wait to avoid reusing a timestamp (§7.3).

## 4. API design

Prefer a **library/embedded generator** (zero network hop). Where a service is needed (polyglot orgs, centrally-managed worker ids):

```http
GET /v1/ids?count=1000                       -> 200 { "ids": ["1796413948123750400", ...] }   # strings! (JS loses precision > 2^53)
GET /v1/ids/{id}/parse                       -> { "timestamp": "2026-11-29T00:00:00.123Z", "datacenter": 3, "worker": 17, "sequence": 5 }
GET /healthz                                 -> 200/503 (503 if clock skew > threshold or worker id lease lost)
```

```python
class IdGenerator:
    def next_id(self) -> int: ...
    def next_ids(self, n: int) -> list[int]: ...
```
- **Return IDs as strings in JSON**: JavaScript numbers are IEEE-754 doubles (53-bit integer precision) — a 64-bit Snowflake silently corrupts (Twitter returns both `id` and `id_str` for this reason).
- gRPC for internal callers; client-side batching/prefetch to amortise.
- **Idempotency**: IDs are *not* idempotency keys by themselves; clients that retry `next_id` get different IDs — fine. If the ID is used as an idempotency key for a payment, the client must generate it **once** and reuse it across retries ([idempotent ops](../07-asynchronism/04-idempotent-operations.md)).

## 5. Data model

The generator is essentially **stateless**; its only durable/coordinated state is the *worker identity*.

```text
Worker registry (ZooKeeper / etcd / DB table / Kubernetes StatefulSet ordinal):
  /idgen/workers/{dc}/{worker_id} -> { host, lease_expiry, last_ts_ms }     # ephemeral node or lease

ID layout (64 bits):
  0 | 41-bit timestamp (ms since custom epoch) | 5-bit DC | 5-bit worker | 12-bit sequence
  ^ sign bit kept 0 so ids are positive in signed BIGINT

In-memory state per worker:
  last_timestamp_ms, sequence (0..4095)
Optional: persist last_timestamp_ms every few seconds to survive restarts without clock regression
```

- Why this shape? Timestamp in the **most significant bits** ⇒ numeric order ≈ time order ⇒ index-friendly. DC/worker bits guarantee two nodes can never mint the same ID in the same ms. Sequence distinguishes IDs minted within the same ms by the same worker.
- **Partition key use**: because the low bits are not random, sharding on `id % N` works if worker/seq bits are well distributed; sharding by `id >> k` (time) would hot-spot the newest shard. Instagram instead embeds the **logical shard id** in the ID (13 bits) so the shard is known from the ID itself.

## 6. High-level architecture

```mermaid
flowchart LR
    subgraph DC1["Datacentre 1"]
        A1["App server + embedded Snowflake lib (worker 1..k)"]
        A2["App server + embedded lib"]
    end
    subgraph DC2["Datacentre 2"]
        B1["App server + embedded lib"]
    end
    ZK[("ZooKeeper / etcd: worker-id leases, config")]
    NTP["NTP / chrony / PTP time sync"]
    A1 -->|"on startup: acquire worker id (lease)"| ZK
    A2 --> ZK
    B1 --> ZK
    NTP -.->|"sync clocks"| A1
    NTP -.-> A2
    NTP -.-> B1
    A1 -->|"next_id(): purely local"| DB[("Sharded DB / queues / logs")]
    SVC["Optional central ID service (gRPC) for polyglot clients"] --> ZK
    CL["Client"] --> SVC
```

**Id generation path (in-process)**
1. `ts = current_ms()`.
2. If `ts < last_ts`: clock went backwards → wait/refuse (§7.3).
3. If `ts == last_ts`: `seq = (seq + 1) & 0xFFF`; if `seq == 0` (overflow) spin until next ms.
   Else `seq = 0` (or random start to avoid even-ID skew in `% 2` shards).
4. `last_ts = ts`; return `((ts − EPOCH) << 22) | (dc << 17) | (worker << 12) | seq`.

**Startup path**: acquire a **unique worker id** (lease in ZK/etcd; or derive from pod ordinal / hostname hash / IP+port with collision check) → verify clock sync health → start serving. On lease loss → stop serving (fence) so two processes never share a worker id.

## 7. Deep dives

### 7.1 The design space (compare, then choose)

| # | Approach | Unique? | Sortable? | Size | Coordination | Weakness |
|---|---|---|---|---|---|---|
| 1 | **DB auto-increment, single node** | ✅ | ✅ strict | 64 b | Central DB | SPOF + throughput cap (~10 K/s), breaks on sharding |
| 2 | **Multi-master auto-increment** (step = number of servers: S1 gives 1,3,5…; S2 gives 2,4,6…) | ✅ | ❌ across servers | 64 b | None at issue time | Hard to scale (re-stepping), not time-ordered, IDs across DCs not monotonic, adding servers needs renumbering |
| 3 | **Ticket server** (Flickr: `REPLACE INTO tickets (stub) VALUES ('a'); SELECT LAST_INSERT_ID()` on two servers with odd/even offsets) | ✅ | ~ | 64 b | Network trip per ID (batch to fix) | Central-ish, ordering approximate, ticket servers become critical infra |
| 4 | **UUID v4** (random 122 bits) | ✅ (prob.) | ❌ | 128 b | None | 2× storage; random inserts fragment B-trees; not human-friendly |
| 5 | **UUID v7 / ULID** (48-bit ms timestamp + random) | ✅ (prob.) | ✅ k-sortable | 128 b | None | Still 128-bit (index size); same-ms ordering is random unless monotonic mode; no worker bits |
| 6 | **Snowflake** (41 ts + 10 worker + 12 seq) | ✅ | ✅ k-sortable | 64 b | Only worker-id assignment at startup | **Depends on clocks**; worker-id management |
| 7 | **Range/segment allocation** ("Leaf-segment", Meituan; Redis `INCRBY 1000`) | ✅ | Per-range | 64 b | One central call per batch | Central store dependency (cache the next segment); IDs not time-correlated across nodes |
| 8 | **Hybrid logical clock IDs** (HLC + node + counter) | ✅ | ✅ causal | 64–128 b | None | More complex; used in distributed DBs |
| 9 | **Instagram-style: Postgres function** (41 ts + 13 shard id + 10 per-shard sequence) | ✅ | ✅ | 64 b | None extra (uses each shard's sequence) | Tied to Postgres; shard id embedded (nice, but fixed at 8 192 shards) |

**Chosen**: **Snowflake** embedded as a library (6), with worker ids from etcd/ZooKeeper leases; fall back to **UUIDv7** for systems that can't tolerate any clock dependency or need 128-bit uniqueness proofs; **range allocation** where strict per-table sequential numbers are needed (invoice numbers).

**Why not UUID everywhere?** It's a perfectly valid answer when ordering doesn't matter (opaque object IDs) — mention it and why you still prefer 64-bit k-sortable for hot OLTP tables (index size, locality, `ORDER BY id` as `ORDER BY created_at`).

### 7.2 Snowflake bit layout, arithmetic and reference implementation

```
 63    62                      22 21        17 16       12 11            0
+----+--------------------------+------------+-----------+---------------+
| 0  | timestamp (ms, 41 bits)  | DC (5 bits)| worker (5)| sequence (12) |
+----+--------------------------+------------+-----------+---------------+
```
- Timestamp 41 bits → 69.7 years; sequence 12 bits → 4 096/ms/worker; workers 10 bits → 1 024.
- **Trade-off knob** (what to say when the interviewer changes requirements): fewer worker bits ⇒ more sequence/time; e.g. 39-bit timestamp in 10 ms units gives 174 years; 16 bits sequence for bursty single-node generators; adding a DC bit for global deployments.

```python
import threading, time

class Snowflake:
    EPOCH_MS = 1_704_067_200_000          # 2024-01-01T00:00:00Z custom epoch
    DC_BITS, WORKER_BITS, SEQ_BITS = 5, 5, 12
    MAX_SEQ = (1 << SEQ_BITS) - 1
    WORKER_SHIFT = SEQ_BITS
    DC_SHIFT = SEQ_BITS + WORKER_BITS
    TS_SHIFT = SEQ_BITS + WORKER_BITS + DC_BITS
    MAX_BACKWARD_MS = 5                    # tolerate tiny drift by waiting; beyond -> fail

    def __init__(self, dc: int, worker: int):
        assert 0 <= dc < (1 << self.DC_BITS) and 0 <= worker < (1 << self.WORKER_BITS)
        self.dc, self.worker = dc, worker
        self.last_ts = -1
        self.seq = 0
        self.lock = threading.Lock()

    @staticmethod
    def _now_ms() -> int:
        return time.time_ns() // 1_000_000

    def next_id(self) -> int:
        with self.lock:
            ts = self._now_ms()
            if ts < self.last_ts:                         # clock moved backwards
                drift = self.last_ts - ts
                if drift > self.MAX_BACKWARD_MS:
                    raise RuntimeError(f"clock moved backwards by {drift} ms; refusing to issue ids")
                while ts < self.last_ts:                  # small drift: wait it out
                    time.sleep((self.last_ts - ts) / 1000)
                    ts = self._now_ms()
            if ts == self.last_ts:
                self.seq = (self.seq + 1) & self.MAX_SEQ
                if self.seq == 0:                         # exhausted this ms -> spin to next
                    while ts <= self.last_ts:
                        ts = self._now_ms()
            else:
                self.seq = 0
            self.last_ts = ts
            return ((ts - self.EPOCH_MS) << self.TS_SHIFT) | (self.dc << self.DC_SHIFT) \
                   | (self.worker << self.WORKER_SHIFT) | self.seq

if __name__ == "__main__":
    g = Snowflake(dc=1, worker=7)
    ids = [g.next_id() for _ in range(100_000)]
    assert len(set(ids)) == len(ids) and ids == sorted(ids)
    print(ids[:3])
```
Use `time.monotonic_ns()` to detect *local* backwards movement and anchor it to a wall-clock base at startup for robustness against NTP steps (wall-clock for the embedded timestamp, monotonic to guard ordering).

### 7.3 Clock problems — the real hard part

| Hazard | Consequence | Defence |
|---|---|---|
| **NTP step backwards** / leap second smear | Same ms re-used with sequence restarting ⇒ **duplicate IDs** | Track `last_ts`; if `now < last_ts` wait (small) or reject & alert (large); use `chrony` with slewing (never step); leap-second smearing (Google/AWS) |
| **VM pause / live migration / restore from snapshot** | Clock jumps back | Persist `last_ts` periodically (every ~1 s) in local disk/etcd; on restart wait until `now > persisted_last_ts + guard`; refuse to start otherwise |
| **Duplicate worker id** (two pods share an id) | Collisions in same ms | Lease-based allocation with **fencing**; worker id unique per live process; stop serving if lease lost; ID in config must not be copied between replicas |
| **Clock skew across workers** (10 ms) | IDs only roughly ordered; not an error | Document k-sortability: ordering guaranteed *per worker*, approximate globally (k ≈ skew) |
| **Far-future clock** | Burns timestamp space/ID ordering broken | Sanity check vs. reference time; refuse if `now > cluster_time + δ` |
| **Sequence overflow in a ms** | Throttle | Spin-wait to next ms (≤ 1 ms delay); or allocate a second worker id |
| **Time bits exhausted (~2093)** | Wraparound | Plan epoch rollover/extension (e.g. migrating to new ID format) |

Time sync options: NTP (ms), chrony (sub-ms), PTP/GPS/atomic clocks with bounded error (Google **TrueTime** exposes uncertainty ε; Spanner waits out ε to get external consistency; AWS Time Sync Service gives sub-ms). See [time, clocks & ordering](../12-distributed-systems-advanced/03-time-clocks-and-ordering.md). If you *cannot* trust clocks, use **Lamport/HLC** or central sequencing.

### 7.4 Worker-id assignment strategies

| Strategy | How | Pros | Cons |
|---|---|---|---|
| **ZooKeeper/etcd ephemeral sequential nodes** | On startup create `/workers/id-` sequential node; use sequence mod 1024; lease tied to session | Guaranteed unique among live nodes; auto-release on death | ZK dependency at *startup only* |
| **Static config** (ansible/k8s StatefulSet ordinal) | Pod `idgen-7` → worker 7 | Simple, no runtime dep | Manual capacity mgmt; must guarantee at most 1 pod per ordinal (StatefulSet does) |
| **DB lease table** | `UPDATE workers SET owner=?, lease=now()+30s WHERE id=? AND (lease<now() OR owner=?)` | Easy | Needs periodic renewal and fencing |
| **Hash of IP/MAC** | Hash into 10 bits | Zero infra | Collisions probable (birthday: 1 024 slots → ~39 nodes have 50 % collision chance!) ⚠️ |
| **Random + verify via CAS** | Pick random free id, claim with CAS | Simple | Needs the store anyway |

### 7.5 Alternatives in depth: UUIDv7/ULID and segment ("Leaf") allocation

**UUIDv7 (RFC 9562)**: 48-bit Unix ms timestamp + 74 random/counter bits in a 128-bit UUID. Standardised time-ordered UUID; ULID (26-char Crockford base32) is the community precursor. Good when: no worker registry wanted; IDs generated in untrusted clients; collisions practically impossible (2⁻⁷⁴ per ms-pair). Cost: 16 B keys; within-ms order random unless the library implements monotonic counters.

**Segment allocation (Meituan Leaf-segment / Flickr batch tickets)**: a DB row `(biz_tag, max_id, step)`. Service does `UPDATE … SET max_id = max_id + step` and receives a range `[old_max, old_max+step)`; serves locally; **double-buffers** – asynchronously fetches the next segment when ~10 % remains so DB hiccups never block issuing. Pros: strictly increasing per node, dense, no clock dependency. Cons: central DB dependency (but only 1 call per `step` IDs, e.g. 1/1 000), IDs not time-sortable globally and reveal volume; restart wastes the unused portion.

**Sharding-aware IDs (Instagram)**: `id = (ts_ms − epoch) << 23 | shard_id << 10 | (seq % 1024)`, where seq is the shard-local Postgres sequence → the shard that owns a row is derivable from the ID with no lookup service ([sharding](../05-databases/04-sharding-and-partitioning.md)).

**Obfuscation**: when exposing IDs publicly, apply a keyed bijection (Feistel/`hashids`) so counts/rates aren't leaked and IDs aren't enumerable, while internally using the sortable form.

## 8. Scaling, bottlenecks & failure modes

| Concern | What happens | Mitigation |
|---|---|---|
| Worker-id exhaustion (> 1 024 live workers) | Can't mint unique IDs | Reallocate bits (e.g. 12-bit workers/10-bit seq); or lease ids with TTL & reuse after expiry+guard; or multiple generator pools (per-tenant epoch/namespace) |
| Clock regression | Duplicate/ordering violation | §7.3 guards; fail closed (reject) rather than risk dupes; alert |
| ZK/etcd outage | New workers can't start | Already-running workers unaffected (ids are local) → run ZK across 3 AZs; cache last-known worker id for restarts only when safe (lease not stolen) |
| Hot generator | 4 M/s limit per worker rarely binds | Add workers, client-side load spreading |
| Sequence skew | `id % 2` shard hot spots if seq starts at 0 each ms with low traffic (all IDs even/zero seq) | Random start sequence per ms / use hash of id for shard routing |
| Cross-DC ordering | IDs from DC-A and DC-B are not strictly causally ordered | Use HLC or accept k-sortability; for causality use explicit version/vector metadata |
| Service-based generator down | Writes blocked | Embed library; client-side fallback to local UUIDv7; multiple instances behind LB |
| 10× throughput | 10 M–100 M IDs/s | Embedded library scales linearly with app nodes; bits: re-balance sequence vs worker bits |
| Security/guessability | Enumeration attacks | Opaque public IDs; authorization on every access |

## 9. Trade-offs & alternatives

| Need | Best fit | Why |
|---|---|---|
| Time-sortable 64-bit, high throughput, no per-ID coordination | **Snowflake** | Local generation, B-tree friendly |
| No coordination at all, can accept 128 bits | **UUIDv7/ULID** | Standardised; no worker-id management |
| Strictly increasing dense numbers (invoice/order numbers) | **Segment allocation / DB sequence** | Gap-free is impossible in distributed anyway; near-dense OK |
| Opaque, unguessable public IDs | Random 128-bit or encrypted Snowflake | Prevent enumeration |
| Known shard from ID | **Instagram style** | Routing without lookup |
| Causal ordering across nodes | **HLC / Lamport / vector clocks** | Clock-skew-proof causal order ([time & ordering](../12-distributed-systems-advanced/03-time-clocks-and-ordering.md)) |
| Strong global order of events | **Single log sequencer (Kafka partition, consensus)** | Total order requires serialisation |

## 10. Follow-up questions (with answers)

1. **Why not just use UUIDs?** They work for uniqueness but are 128-bit, not sortable (v4), and random primary keys hurt B-tree insert locality and cache hit rate. If ordering and index size don't matter, UUID is the pragmatic choice; UUIDv7 closes the ordering gap.
2. **What happens if the clock goes backwards?** The generator must never reuse a (timestamp, worker, seq) triple. Wait out small drifts, reject large ones, persist `last_ts` across restarts, and use slewing NTP. Alert on any regression.
3. **How do you assign worker IDs safely?** Lease-based registry (ZK/etcd/DB) with fencing; or StatefulSet ordinals; avoid IP-hash collisions. A worker that loses its lease stops issuing.
4. **How many IDs per second can one node make?** 4 096 per ms ⇒ 4.096 M/s per worker with the 12-bit sequence; if exhausted within a ms, wait for the next ms.
5. **Are Snowflake IDs strictly ordered?** Only per worker. Globally they're k-sortable: bounded by clock skew (ms). Don't use them as a total order for causality (e.g. "did A happen before B?").
6. **How would you make IDs unguessable?** Don't expose them raw: encrypt with a Feistel network or use random public IDs mapped to internal IDs; enforce authz regardless.
7. **How does this interact with sharding?** Embed the shard id (Instagram) or use a consistent hash of the ID; avoid sharding by the timestamp prefix (hot shard). For hash shards, scramble low bits.
8. **How would you generate IDs for a multi-region active-active system?** Region/DC bits in the ID, per-region worker leases (no cross-region coordination), accept cross-region ordering approximations; use HLC if causal ordering is needed.
9. **What if I need gap-free sequential numbers (invoices)?** Use a transactional counter row/sequence per tenant (serialises writes), or a single-writer service; accept lower throughput; understand gap-free is at odds with high availability.
10. **How do you handle 69-year expiry or changing the bit layout?** Version the ID format (reserve a bit or use a distinct epoch/prefix); dual-read/dual-write during migration; plan decades ahead (custom epoch maximises runway).
11. **Why return strings in JSON?** JS numbers are doubles with 53-bit integer precision; 64-bit IDs lose low bits and may collide silently in browsers.
12. **How do you test a distributed ID generator?** Property tests (uniqueness across N threads, monotonic per worker), chaos tests with injected clock jumps, soak tests with simulated leases lost, and a verifier job that scans a day of IDs for duplicates.

## 11. Level calibration

| Level | Expected |
|---|---|
| **Mid** | Lists UUID, auto-increment, multi-master step, Snowflake; draws the 64-bit layout; explains why central auto-increment doesn't scale. |
| **Senior** | Derives capacity (4 096/ms, 69 years), worker-id assignment with ZK, clock-skew and regression handling, sortability vs. uniqueness, index locality effects, JS precision pitfall, alternatives like UUIDv7/segment allocation with justified choice. |
| **Staff** | Frames requirements first (ordering semantics: causal vs approximate), designs for multi-region with HLC/TrueTime discussion, ID format evolution/migration, security (enumeration, information leak), operational runbook (clock alarms, lease fencing, duplicate-ID detection pipeline), and cost/benefit of building vs adopting UUIDv7/DB sequences. |

## 12. Pitfalls / red flags

- ❌ Single DB auto-increment as the "distributed" solution (SPOF, throughput cap).
- ❌ Assuming clocks are perfect/monotonic — no mention of NTP, leap seconds, VM pauses.
- ❌ Worker id by IP/MAC hash without collision analysis.
- ❌ Claiming Snowflake IDs are *globally strictly ordered*.
- ❌ Sharding on high bits (time) → hot shard; or on low bits with sequential patterns without scrambling.
- ❌ Returning 64-bit IDs as JSON numbers to browsers.
- ❌ Putting a network hop and a SPOF (central service) on every write when an embedded library suffices.
- ❌ Ignoring what happens at sequence overflow or on restart (reusing a ms window).
- ❌ Exposing sequential IDs for sensitive resources.

## 13. Roadmap concepts used (cross-links) & sources

**In this repo**
- [Distributed locking & ID generation](../12-distributed-systems-advanced/05-distributed-locking-and-id-generation.md) · [Time, clocks & ordering](../12-distributed-systems-advanced/03-time-clocks-and-ordering.md) · [Consensus](../12-distributed-systems-advanced/01-consensus-paxos-raft.md)
- [Sharding & partitioning](../05-databases/04-sharding-and-partitioning.md) · [SQL tuning & indexing](../05-databases/06-sql-tuning-and-indexing.md) · [Idempotent operations](../07-asynchronism/04-idempotent-operations.md)
- Users of IDs: [URL shortener](01-url-shortener.md) · [Chat message IDs](11-chat-system-whatsapp.md) · [News feed](10-news-feed-twitter.md) · [Payments](20-payment-system.md) · [Distributed lock service](25-distributed-lock-service.md)

**External**
- [twitter-archive/snowflake](https://github.com/twitter-archive/snowflake)
- [Instagram Engineering — Sharding & IDs at Instagram](https://instagram-engineering.com/sharding-ids-at-instagram-1cf5a71e5a5c)
- [Flickr — Ticket Servers: Distributed Unique Primary Keys on the Cheap](https://code.flickr.net/2010/02/08/ticket-servers-distributed-unique-primary-keys-on-the-cheap/)
- [RFC 9562 — UUIDs (including UUIDv7)](https://www.rfc-editor.org/rfc/rfc9562) · [ULID spec](https://github.com/ulid/spec)
- [Meituan Leaf — distributed ID generation service](https://github.com/Meituan-Dianping/Leaf)
- [Google Spanner — TrueTime and external consistency](https://research.google/pubs/spanner-googles-globally-distributed-database-2/)
- [Kulkarni et al. — Logical Physical Clocks (HLC)](https://cse.buffalo.edu/tech-reports/2014-04.pdf)
- [Google Public NTP — Leap Smear](https://developers.google.com/time/smear)
- [ByteByteGo system-design-101](https://github.com/ByteByteGoHq/system-design-101) · [system-design-primer](https://github.com/donnemartin/system-design-primer)
