# Distributed Locking & Unique ID Generation

> **Roadmap node(s):** Leader Election, Idempotent Operations, Key-Value Store (Redis), Sharding · **Level:** Advanced · **Read time:** ~35 min
> **Prerequisites:** [Consensus (Raft/ZooKeeper/etcd)](01-consensus-paxos-raft.md), [Time & clocks](03-time-clocks-and-ordering.md), [Redis & distributed caching](../06-caching/04-redis-and-distributed-caching.md), [Transactions & isolation](../05-databases/07-transactions-and-isolation.md)

## 1. TL;DR

**Locks**
- A distributed lock gives *mutual exclusion* across processes on different machines. Two very different goals: **efficiency** (avoid doing the same work twice — an occasional double run is OK) vs **correctness** (a double run corrupts data — the lock must be *safe*).
- A lock with a **TTL/lease** can expire while the holder is paused (GC, VM stall, slow network). Without **fencing tokens** checked by the protected resource, *no lease-based lock is safe*.
- **Redis `SET key token NX PX ttl`** is fine for efficiency locks. **Redlock** (N independent Redis masters) is contested: Kleppmann argues it is unsafe for correctness (timing assumptions, no fencing token); antirez argues it is safe enough under reasonable assumptions. For correctness use **ZooKeeper/etcd** (consensus) **+ fencing**, or avoid locks with **optimistic concurrency / idempotency**.

**IDs**
- Needs: **unique**, ideally **roughly time-sortable** (index-friendly), **compact**, generated **without a central bottleneck**.
- **UUIDv4** random (122 bits, no coordination, bad B-tree locality). **UUIDv7 / ULID** time-ordered. **Snowflake** = `timestamp(41) | worker(10) | sequence(12)` → 4 096 IDs/ms/worker, sortable, 64-bit. **DB ticket server** (Flickr), **range/hi-lo allocation**. **Base62** shortens an integer for URLs.
- The #1 Snowflake failure mode: **clock moving backwards** and **duplicate worker IDs**.

## 2. Why this matters in interviews

- Locks: [distributed lock service](../13-case-studies/25-distributed-lock-service.md) is a case study on its own; locks also appear in [ticket booking](../13-case-studies/19-ticket-booking-bookmyshow.md) (seat holds), [rate limiter](../13-case-studies/03-rate-limiter.md), [job scheduler](../13-case-studies/24-distributed-job-scheduler.md), [payment idempotency](../13-case-studies/20-payment-system.md), cache stampede protection.
- IDs: [unique ID generator](../13-case-studies/06-unique-id-generator.md), [URL shortener](../13-case-studies/01-url-shortener.md), [chat message IDs](../13-case-studies/11-chat-system-whatsapp.md), [news feed](../13-case-studies/10-news-feed-twitter.md) (sortable post IDs), any sharded DB primary key ([sharding](../05-databases/04-sharding-and-partitioning.md)).
- Interviewers use "just use Redis SETNX" as bait: they want to hear **TTL expiry, pauses, fencing tokens** and **"what does the resource do if two holders write?"**

## 3. Core concepts (from first principles)

### 3.1 What goes wrong with a naive lock

```text
Client 1: acquire(lock)  ──► holds lock (TTL 10 s)
Client 1: long GC pause / network stall for 30 s ...
Lock expires at t=10; Client 2: acquire(lock) ──► writes data at t=12
Client 1 wakes at t=30, still *believes* it holds the lock ──► writes data (stale!)  <-- BUG
```

Pauses can occur between "check lock still valid" and "write" no matter how careful the client is: GC stop-the-world (seconds), VM live migration, page faults, CPU starvation, packet delay up to the TTL. Hence: **a lock the holder can't be certain it still owns is only a hint.** The protected resource must be able to refuse stale holders → **fencing tokens**.

### 3.2 Fencing tokens

The lock service returns a **monotonically increasing number** with every grant (ZooKeeper `zxid`/sequence, etcd key `mod_revision`, Chubby *sequencer*, a DB sequence). The client passes it with every write; the storage layer remembers the highest token seen and **rejects any smaller one**. Result: even if a zombie client wakes up, its writes are refused. See the runnable demo in §6.1. Requirements: the **resource must participate** (store `max_token`, check atomically — e.g. `UPDATE ... WHERE fence < :token`, or a conditional write); and tokens must be monotonic across lock-service failovers — which is why they come from a consensus-based service.

### 3.3 Single-node Redis lock

```text
Acquire:  SET lock:{resource} {random_token} NX PX 30000     -- atomically set if absent, with TTL
Release:  Lua: if redis.call("get", KEYS[1]) == ARGV[1] then return redis.call("del", KEYS[1]) else return 0 end
```

- `NX` = only if absent; `PX` = expiry (so a crashed holder doesn't deadlock the system).
- **Random token + compare-and-delete** prevents releasing someone else's lock after your own lease expired.
- **Renewal ("watchdog"):** a background thread extends the TTL while work continues (Redisson does this). Doesn't fix pauses (the watchdog may be paused too).
- **Failure:** Redis primary crashes after granting the lock but before replicating to the replica; replica promoted → another client acquires the same lock → **two holders**. That is the gap Redlock tries to close.

### 3.4 Redlock and the Kleppmann–antirez debate

**Redlock algorithm** (N = 5 independent masters, no replication between them): (1) record start time; (2) try to acquire the lock on each node *sequentially* with the same key/random token and a **short per-node timeout** (≪ TTL); (3) the lock is acquired if a **majority (≥ 3)** granted *and* elapsed time < TTL; (4) validity time = TTL − elapsed − clock-drift allowance; (5) on failure, release on all nodes. ([Redis docs](https://redis.io/docs/latest/develop/use/patterns/distributed-locks/))

| | Martin Kleppmann (*How to do distributed locking*, 2016) | Salvatore Sanfilippo (antirez) (*Is Redlock safe?*) |
|---|---|---|
| Core claim | Redlock is **neither fish nor fowl**: too heavy for efficiency locks, not safe enough for correctness locks | Redlock is safe with reasonable timing assumptions; critique overstates the problem |
| Fencing | Redlock has **no fencing token**; random tokens are not ordered, so the resource can't reject stale writers; counter across nodes isn't consistent | Fencing is unnecessary if the resource itself is safe or if transaction check-and-set is used; unique tokens enable CAS |
| Timing | Relies on bounded **clock drift, network delay and process pauses**; GC pauses/clock jumps break it (e.g. a node's clock jumps forward → key expires early) | Assumes bounded drift like any lease system; clock *jumps* can be avoided operationally; pauses after lock validation are an issue for *every* lock |
| Recommendation | Efficiency: single Redis is enough. Correctness: use a consensus system (ZooKeeper) **with fencing tokens**, or a DB with transactions | Redlock is a good practical choice when you need stronger guarantees than a single instance |

**How to answer in an interview (balanced):** both agree a lease lock can't prevent a paused client from acting after expiry; they differ on whether that's Redlock's problem or inherent. The practical rule: *if a double-run is merely wasteful → Redis (single or Redlock). If a double-run corrupts money/inventory → don't rely on the lock alone: use fencing tokens, a conditional write (CAS/version column), or idempotent operations; for the lock service itself pick a consensus store (etcd/ZooKeeper).* ([Kleppmann](https://martin.kleppmann.com/2016/02/08/how-to-do-distributed-locking.html) · [antirez](http://antirez.com/news/101))

### 3.5 ZooKeeper and etcd locks

- **ZooKeeper lock recipe:** each contender creates an **ephemeral sequential** znode under `/locks/orders-123/`. The client owning the **lowest sequence number** holds the lock; every other client **watches only its immediate predecessor** (avoiding the herd effect). If the holder crashes/loses its session, its ephemeral node disappears → the next waiter is notified. The znode's `czxid`/sequence works as a fencing token. Session timeout (e.g. 6–30 s) plays the lease role; a paused client's session can expire *without it knowing* → still need fencing.
- **etcd lock:** attach a key to a **lease** (TTL kept alive by a heartbeat stream); contenders create keys under a prefix; the one with the lowest **create revision** holds the lock; the `mod_revision` is the fencing token. `etcdctl lock` and the `concurrency` package (Mutex/Election) implement it. Linearizable via Raft.
- **Chubby** (Google) pioneered coarse-grained locks with **sequencers** (a token the client passes to servers, who check validity) ([paper](https://static.googleusercontent.com/media/research.google.com/en//archive/chubby-osdi06.pdf)).
- **Database locks:** `SELECT ... FOR UPDATE`, Postgres **advisory locks**, MySQL `GET_LOCK` — easy, transactional, strong when the lock and the data live in the same DB. A row with `version` / **optimistic concurrency** (`UPDATE t SET ..., v=v+1 WHERE id=? AND v=?`) is often better than any external lock.

### 3.6 Alternatives to locking

| Technique | Idea |
|---|---|
| **Optimistic concurrency / CAS** | Read version, write with `WHERE version = ?`; retry on conflict |
| **Idempotency keys** | Make double execution harmless ([idempotent ops](../07-asynchronism/04-idempotent-operations.md)) |
| **Single-writer / partition by key** | Route all work for a key to one consumer (Kafka partition key) — a lock by construction |
| **Leases + fencing** | As above |
| **Queue serialisation** | One worker per queue/entity |

### 3.7 Unique ID generation — requirements and options

| Scheme | Bits | Sortable by time | Coordination | Notes |
|---|---|---|---|---|
| **Auto-increment (single DB)** | 64 | ✅ (strictly) | Central DB | Simple; bottleneck/SPOF; leaks volume; hard to shard |
| **UUID v4** | 128 (122 random) | ❌ | None | Collision probability negligible (50 % collision only after ~2.7×10¹⁸ IDs); random inserts fragment B-trees; 36-char string |
| **UUID v7** (RFC 9562) | 128 | ✅ (ms) | None | 48-bit unix ms + 74 random bits; index-friendly; standardised 2024 |
| **ULID** | 128 | ✅ (ms) | None | 48-bit ms + 80 random; 26-char Crockford base32; lexicographically sortable |
| **MongoDB ObjectId** | 96 | ✅ (s) | None | 4 B timestamp + 5 B random per process + 3 B counter |
| **Snowflake (Twitter)** | **64** | ✅ (ms) | Unique worker ID | `1 \| 41 ts \| 10 worker \| 12 seq`; 4 096/ms/worker |
| **Instagram** | 64 | ✅ | Per-shard in Postgres | 41 ts (ms) + 13 logical shard ID + 10 seq (PL/pgSQL, `% 1024` sequence) |
| **DB ticket server (Flickr)** | 64 | ≈ | 2 MySQL servers (odd/even) | `REPLACE INTO tickets (stub) VALUES ('a')` + `LAST_INSERT_ID()`; `auto_increment_increment=2`, offsets 1 and 2 |
| **Range / hi-lo allocation** | 64 | ≈ | Central allocator per block | App fetches a block of 1 000–100 000 IDs and hands them out locally; wasted IDs on crash |
| **Sonyflake** | 64 | ✅ (10 ms) | Machine ID from IP | 39 bits time(10 ms) + 8 seq + 16 machine → longer lifetime, lower rate |

**Snowflake math.** 41 bits of ms ≈ 2⁴¹ ms ≈ **69.7 years** from a custom epoch. 10 worker bits → **1 024** workers. 12 sequence bits → **4 096 IDs per ms per worker** = **4.096 M IDs/s/worker**; across 1 024 workers ≈ 4.2 B IDs/s. Fits in a signed 64-bit (`bigint`), sorts by time, no network hop.

**Snowflake hazards:** (1) **clock goes backwards** (NTP step) → duplicates → refuse/wait/fail over; (2) **duplicate worker IDs** (cloned VM/pod) → collisions → assign worker IDs via ZooKeeper/etcd lease, DB table, or Kubernetes StatefulSet ordinal; (3) **sequence exhaustion** within a ms → spin to next ms (back-pressure); (4) IDs only *k-sorted* across workers (skew of a few ms), not strictly ordered; (5) **predictability** (IDs leak creation time & rate) — fine for most, not for secrets.

**Base62 encoding.** Alphabet `0-9A-Za-z` (62 symbols). 62⁶ ≈ 56.8 B, 62⁷ ≈ 3.5 T, 62⁸ ≈ 218 T. A 7-char code covers ~3.5 trillion IDs → the standard URL-shortener design (counter or Snowflake → base62). Don't base62-encode a hash and truncate without collision handling.

## 4. How it works

### 4.1 Lock with fencing token (sequence)

```mermaid
sequenceDiagram
    participant C1 as Client 1
    participant C2 as Client 2
    participant L as Lock service (etcd/ZK)
    participant S as Storage (checks fence)
    C1->>L: acquire
    L-->>C1: granted, token=33
    Note over C1: long GC pause, lease expires
    C2->>L: acquire
    L-->>C2: granted, token=34
    C2->>S: write(token=34)
    S-->>C2: ok (max_token=34)
    Note over C1: wakes up, thinks it still holds the lock
    C1->>S: write(token=33)
    S-->>C1: REJECTED (33 < 34)
```

### 4.2 Choosing a lock backend

```mermaid
flowchart TD
    Q{"What happens if two holders run at once?"} -->|"Just wasted work"| E["Efficiency lock: Redis SET NX PX (single node)"]
    Q -->|"Data corruption / money"| C{"Can the resource check a version or token?"}
    C -->|"Yes (DB / conditional write)"| F["CAS / version column or fencing token + ZooKeeper/etcd"]
    C -->|"No"| R["Redesign: idempotent ops, single writer per key, or move data under one transactional store"]
```

### 4.3 Snowflake layout

```text
 0 | 00000000 00000000 00000000 00000000 00000000 0 | 0000000000 | 000000000000
sign        41 bits: ms since custom epoch            10 bits worker   12 bits sequence
```

`id = ((now_ms − EPOCH) << 22) | (worker << 12) | seq`. Decode by shifting/masking; `ORDER BY id` ≈ `ORDER BY created_at`.

### 4.4 Worker-ID assignment options

| Option | Notes |
|---|---|
| Static config / StatefulSet ordinal | Simple, no coordination; error-prone on cloning |
| etcd/ZooKeeper ephemeral key (lease) | Dynamic, unique, auto-released when node dies — but beware reuse before old IDs "age out" (wait a few seconds) |
| DB table with unique constraint + heartbeat | Cheap; adds DB dependency at startup only |
| Derive from IP/MAC (Sonyflake) | Collisions in private subnets/containers |

## 5. Real-world examples

- **Twitter Snowflake** — 64-bit time-ordered IDs for tweets ([announcement](https://blog.x.com/engineering/en_us/a/2010/announcing-snowflake)). Discord, Instagram and many others use Snowflake-like IDs; Discord documents its IDs as Snowflakes with an epoch of 2015.
- **Instagram** — IDs generated inside each Postgres logical shard using a PL/pgSQL function ([post](https://instagram-engineering.com/sharding-ids-at-instagram-1cf5a71e5a5c)).
- **Flickr** — "ticket servers": two MySQL servers hand out odd/even auto-increment IDs ([post](https://code.flickr.net/2010/02/08/ticket-servers-distributed-unique-primary-keys-on-the-cheap/)).
- **Kubernetes** — leader election using a `Lease` object and optimistic concurrency; controllers rely on etcd `resourceVersion` for CAS rather than locks.
- **HBase / Hadoop** — ZooKeeper for master election and region-server liveness; **Kafka** (legacy) used ZooKeeper ephemeral nodes for controller/broker liveness.
- **Google Chubby** — locks with sequencers used by GFS/Bigtable for master election.
- **Redis clients** (Redisson, redis-py `Lock`, node-redlock) implement the `SET NX PX` + Lua-release pattern with optional watchdogs.
- **UUIDv7** is now standard ([RFC 9562](https://www.rfc-editor.org/rfc/rfc9562)); Postgres, MySQL and others increasingly recommend time-ordered keys for insert locality (support/native functions vary by version).

## 6. Hands-on example

### 6.1 Fencing tokens vs lease-only (deterministic simulation)

A lock service issues an increasing token per grant; client 1 stalls past its lease; client 2 acquires; client 1 wakes and tries to write.

```python
"""Why a lease alone is unsafe, and how fencing tokens fix it (simulated time, deterministic)."""


class LockService:
    """Grants a lease and a monotonically increasing fencing token on every grant."""
    def __init__(self):
        self.token, self.holder, self.expires = 0, None, 0

    def acquire(self, client, now, ttl):
        if self.holder is None or now >= self.expires:
            self.token += 1
            self.holder, self.expires = client, now + ttl
            return self.token
        return None


class Storage:
    """The protected resource: rejects any write whose token is older than one it has already seen."""
    def __init__(self, check_fencing):
        self.max_token, self.data, self.check = 0, {}, check_fencing

    def write(self, token, key, value):
        if self.check and token < self.max_token:
            return f"REJECTED stale token {token} (< {self.max_token})"
        self.max_token = max(self.max_token, token)
        self.data[key] = value
        return "ok"


def scenario(check_fencing):
    locks, store = LockService(), Storage(check_fencing)
    t1 = locks.acquire("client-1", now=0, ttl=10)            # client-1 gets token 1
    # client-1 now suffers a 30 s GC pause / network stall -> its lease expires at t=10
    t2 = locks.acquire("client-2", now=11, ttl=10)           # client-2 gets token 2
    print(f"  client-2 writes (token {t2}):", store.write(t2, "balance", "from client-2"))
    # client-1 wakes up at t=40 and STILL BELIEVES it holds the lock:
    print(f"  client-1 writes (token {t1}):", store.write(t1, "balance", "from client-1 (stale!)"))
    print("  final value:", store.data["balance"])


if __name__ == "__main__":
    print("Without fencing (lease only):")
    scenario(check_fencing=False)
    print("With fencing tokens checked by the resource:")
    scenario(check_fencing=True)
```

Output:

```text
Without fencing (lease only):
  client-2 writes (token 2): ok
  client-1 writes (token 1): ok
  final value: from client-1 (stale!)
With fencing tokens checked by the resource:
  client-2 writes (token 2): ok
  client-1 writes (token 1): REJECTED stale token 1 (< 2)
  final value: from client-2
```

> In real systems the check must be **atomic with the write**: e.g. `UPDATE accounts SET balance=?, fence=? WHERE id=? AND fence <= ?`, a conditional PUT, or a transaction that reads and compares the stored token.

### 6.2 Snowflake (thread-safe, clock-regression safe), UUIDv7, ULID, base62

Runs a deterministic fake-clock demo (decode, ordering, clock-regression refusal), then a 4-thread uniqueness/throughput test.

```python
"""Snowflake, UUIDv7, ULID and base62 ID generators."""
import os
import secrets
import threading
import time

BASE62 = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz"


def base62(n: int) -> str:
    if n == 0:
        return BASE62[0]
    out = []
    while n:
        n, r = divmod(n, 62)
        out.append(BASE62[r])
    return "".join(reversed(out))


class Snowflake:
    """64-bit: 1 sign | 41 bits ms since custom epoch | 10 bits worker | 12 bits sequence."""
    EPOCH = 1_700_000_000_000                       # custom epoch (ms): 2023-11-14
    WORKER_BITS, SEQ_BITS = 10, 12
    MAX_SEQ = (1 << SEQ_BITS) - 1

    def __init__(self, worker_id, clock=lambda: int(time.time() * 1000)):
        assert 0 <= worker_id < (1 << self.WORKER_BITS)
        self.worker_id, self.clock = worker_id, clock
        self.last_ms, self.seq = -1, 0
        self.lock = threading.Lock()

    def next_id(self) -> int:
        with self.lock:
            now = self.clock()
            if now < self.last_ms:                  # clock moved backwards: NEVER emit (would risk duplicates)
                raise RuntimeError(f"clock moved backwards by {self.last_ms - now} ms; refusing to generate")
            if now == self.last_ms:
                self.seq = (self.seq + 1) & self.MAX_SEQ
                if self.seq == 0:                   # 4096 ids in this ms exhausted -> spin to next ms
                    while now <= self.last_ms:
                        now = self.clock()
            else:
                self.seq = 0
            self.last_ms = now
            return ((now - self.EPOCH) << (self.WORKER_BITS + self.SEQ_BITS)) \
                | (self.worker_id << self.SEQ_BITS) | self.seq

    @classmethod
    def decode(cls, i):
        return {"ms_since_epoch": i >> 22 , "unix_ms": (i >> 22) + cls.EPOCH,
                "worker": (i >> 12) & 0x3FF, "seq": i & cls.MAX_SEQ}


def uuid7() -> str:
    """UUIDv7 (RFC 9562): 48-bit unix ms | ver 7 | 12 rand | var 10 | 62 rand."""
    ms = int(time.time() * 1000)
    rand = int.from_bytes(os.urandom(10), "big")
    val = (ms << 80) | (0x7 << 76) | ((rand >> 68) << 64) | (0b10 << 62) | (rand & ((1 << 62) - 1))
    h = f"{val:032x}"
    return f"{h[:8]}-{h[8:12]}-{h[12:16]}-{h[16:20]}-{h[20:]}"


CROCKFORD = "0123456789ABCDEFGHJKMNPQRSTVWXYZ"


def ulid() -> str:
    """ULID: 48-bit ms timestamp + 80 random bits, Crockford base32, 26 chars, lexicographically sortable."""
    val = (int(time.time() * 1000) << 80) | secrets.randbits(80)
    out = []
    for _ in range(26):
        out.append(CROCKFORD[val & 31])
        val >>= 5
    return "".join(reversed(out))


if __name__ == "__main__":
    # --- Snowflake with a fake clock so the demo is deterministic
    t = [1_700_000_123_456]
    sf = Snowflake(worker_id=42, clock=lambda: t[0])
    ids = [sf.next_id() for _ in range(3)]
    print("snowflake ids:", ids)
    print("decoded first:", Snowflake.decode(ids[0]))
    t[0] += 1
    nxt = sf.next_id()
    assert ids == sorted(ids) and nxt > ids[-1] and len(set(ids + [nxt])) == 4
    print("base62 of a snowflake:", base62(nxt), f"({len(base62(nxt))} chars vs {len(str(nxt))} decimal digits)")

    # --- clock regression is refused
    t[0] -= 5
    try:
        sf.next_id()
    except RuntimeError as e:
        print("clock regression ->", e)
    t[0] += 5

    # --- throughput + uniqueness across threads
    real = Snowflake(worker_id=1)
    out, N, T = [], 20_000, 4

    def work():
        local = [real.next_id() for _ in range(N)]
        out.extend(local)
    threads = [threading.Thread(target=work) for _ in range(T)]
    start = time.perf_counter()
    [x.start() for x in threads]; [x.join() for x in threads]
    el = time.perf_counter() - start
    assert len(set(out)) == N * T
    print(f"{N*T:,} ids from {T} threads, all unique, {N*T/el:,.0f} ids/s (python; per-ms cap is 4096 => 4.096M/s/worker)")

    u = [uuid7() for _ in range(3)]
    time.sleep(0.002)
    u.append(uuid7())
    print("uuid7:", *u, sep="\n   ")
    # note: ids in the SAME millisecond are random-ordered; different ms are ordered (k-sortable)
    l = [ulid() for _ in range(2)]
    print("ulid :", *l, sep="\n   ")
```

Output (UUIDs/ULIDs and throughput differ per run):

```text
snowflake ids: [517812166656, 517812166657, 517812166658]
decoded first: {'ms_since_epoch': 123456, 'unix_ms': 1700000123456, 'worker': 42, 'seq': 0}
base62 of a snowflake: 97Dcg9g (7 chars vs 12 decimal digits)
clock regression -> clock moved backwards by 5 ms; refusing to generate
80,000 ids from 4 threads, all unique, 3,479,812 ids/s (python; per-ms cap is 4096 => 4.096M/s/worker)
uuid7:
   01a223ee-ce5e-7148-b57b-6138ff275ef8
   01a223ee-ce5e-7827-bed2-e3425cc2b391
   01a223ee-ce5e-758a-9070-bc5320580dad
   01a223ee-ce60-7d94-afd1-803062869331
ulid :
   01M8HYXKK086M0PEMT4FC92KYH
   01M8HYXKK1ASFXEBWWPBG23WGY
```

### 6.3 Back-of-envelope

- **Redis lock cost:** one `SET NX PX` ≈ 0.1–1 ms in-DC. A "lock per request" on a hot key serialises the work: if the critical section takes 5 ms, max throughput for that key ≈ 200 ops/s regardless of cluster size → shard the lock key or use CAS.
- **TTL choice:** TTL ≥ (p99.9 critical-section time) + (worst pause you tolerate) — e.g. 30 s with a watchdog renewing every 10 s. Shorter TTL → faster failover but more false expirations.
- **ID capacity:** 10 000 writes/s globally needs ≈ 10 workers × 1 000/s — far below the 4.096 M/s per-worker cap; 41-bit time lasts until ≈ epoch + 69.7 y.
- **Index locality:** random UUIDv4 primary keys on a 500 GB InnoDB table cause page splits and cache misses on every insert (working set = whole index); time-ordered IDs append to the "hot" rightmost pages.

## 7. Trade-offs & decision guide

| Need | Choose | Why |
|---|---|---|
| Dedupe cron/cache-rebuild work | Redis `SET NX PX` | Cheap; occasional duplicate fine |
| Leader election / critical section on shared data | etcd / ZooKeeper (+ fencing) | Consensus-backed, token ordering |
| Lock and data in the same DB | DB row lock / advisory lock / CAS | Transactional; no extra system |
| Per-entity serialisation at scale | Partitioned queue (Kafka key) | No lock needed |
| Need "mostly sorted" 64-bit PKs at scale | **Snowflake** | Compact, no coordination at runtime |
| No infra, globally unique, sortable | **UUIDv7 / ULID** | 128-bit, no worker IDs |
| No ordering needed, max simplicity | UUIDv4 | Zero coordination (index cost) |
| Strict monotonic gapless numbers (invoices) | Single DB sequence / ticket server | Gapless needs serialisation — pay the bottleneck |
| Short public codes | Counter/Snowflake → **base62** (or random + collision check) | 7 chars ≈ 3.5 T |

## 8. Common pitfalls & anti-patterns

- ❌ Lock **without TTL** (crash = permanent deadlock) or TTL with **no fencing** for correctness-critical work.
- ❌ Releasing with plain `DEL` (can delete a lock now owned by someone else). Use token + Lua compare-and-delete.
- ❌ Using wall-clock time **across machines** to decide lease validity.
- ❌ Locks held across **network calls to third parties**, or critical sections without a timeout.
- ❌ Redis lock on a **replicated** setup assuming failover safety.
- ❌ Reentrancy assumptions: the same client re-acquiring after a retry may deadlock itself (store owner token and counts if needed).
- ❌ Snowflake without clock-rollback handling; **duplicate worker IDs**; using the low bits (sequence) for sharding while a single worker generates all IDs in a ms (hot shard).
- ❌ Exposing sequential IDs publicly where enumeration matters (IDOR) — add authorisation, or use random/obfuscated IDs externally.
- ❌ Truncating a hash to 7 chars without collision handling for short URLs.
- ⚠️ JavaScript clients: 64-bit IDs exceed `Number.MAX_SAFE_INTEGER` (2⁵³) → serialise as **strings** in JSON.

## 9. Interview question bank

| # | Question | Level | Where it shows up | What a strong answer covers |
|---|---|---|---|---|
| 1 | Why do we need distributed locks? Give an example. | Beginner | Booking, schedulers | Mutual exclusion across nodes; efficiency vs correctness |
| 2 | Implement a lock with Redis. | Beginner | Caching | `SET NX PX` + random token + Lua release; TTL reasoning |
| 3 | What's wrong with that lock? | Intermediate | Follow-up | TTL expiry mid-work, failover loses lock, clock/pause issues |
| 4 | What is a fencing token and how does it work? | Intermediate | Locks deep dive | Monotonic token; resource rejects stale; must be atomic with write |
| 5 | Explain Redlock. Do you trust it? | Advanced | Redis deep dive | Algorithm, Kleppmann vs antirez, efficiency vs correctness |
| 6 | How does ZooKeeper implement a lock without a herd effect? | Intermediate | ZK/etcd | Ephemeral-sequential nodes, watch predecessor only |
| 7 | When would you avoid locks altogether? | Intermediate | Design judgment | CAS/versioning, idempotency, single-writer partitioning |
| 8 | Design a distributed lock service. | Advanced | Case study | Raft-backed store, leases, sessions, fencing, watch, fairness, API |
| 9 | UUID v4 vs v7 vs ULID vs Snowflake? | Intermediate | ID generation | Table of ordering, size, coordination, index effects |
| 10 | Design a unique ID generator for 10 k IDs/s across DCs. | Intermediate | ID case study | Snowflake bit layout, worker-ID assignment, clock handling, DC bits |
| 11 | What happens when the clock moves backwards in Snowflake? | Intermediate | Follow-up | Detect, wait/refuse, monotonic last_ts, monitoring, chrony slewing |
| 12 | How do you generate short URL codes? | Intermediate | URL shortener | Counter/Snowflake + base62 vs random vs hash+collision; 7 chars=3.5T |
| 13 | Why are random UUIDs bad as primary keys? | Intermediate | DB design | B-tree page splits, cache locality, size; time-ordered alternatives |
| 14 | How do you assign worker IDs safely? | Advanced | Operations | etcd/ZK lease, DB table, StatefulSet; avoid reuse races |
| 15 | Ticket booking: two users pick the same seat. How do you prevent double booking? | Intermediate | BookMyShow | Row lock/CAS with version, hold with TTL, unique constraint, not a naive Redis lock |
| 16 | A lock holder crashes. How does the system recover? | Beginner | Locks | TTL/lease/session expiry; ephemeral nodes; fencing for zombies |
| 17 | Can you build a lock with strict FIFO fairness? | Advanced | ZK | Sequential znodes give FIFO; Redis SETNX doesn't |
| 18 | Why must 64-bit IDs be strings in JSON for JS clients? | Beginner | API design | IEEE-754 doubles lose precision above 2⁵³ |

## 10. Worked answers

### Q: "Use Redis SETNX to ensure only one worker processes an invoice." Is that safe? How would you make it safe?

**Model answer.**
1. **First clarify the stakes:** if processing twice only wastes CPU → fine. If it double-charges a customer → not fine.
2. **Implement correctly:** `SET lock:invoice:42 <uuid> NX PX 30000`; release with Lua compare-and-delete; renew with a watchdog.
3. **Why it still isn't sufficient for correctness:**
   - *Lease expiry during a pause:* worker A stalls for 40 s, lock expires, worker B takes over, A resumes and also charges.
   - *Failover:* Redis primary acks the lock, dies before replicating; the new primary has no lock → two holders.
   - *Clock jumps* on the Redis host can expire keys early.
4. **Making it safe — don't trust the lock, protect the effect:**
   - **Idempotency key** on the charge: `charge(invoice_id=42)` is a unique key at the payment provider/DB → the second attempt is a no-op.
   - **State machine with CAS:** `UPDATE invoices SET status='PROCESSING', owner=:w, v=v+1 WHERE id=42 AND status='PENDING'`; only the worker whose update affected 1 row proceeds. This *is* a lock, stored with the data, transactional.
   - If a real lock is needed (e.g. exclusive file/segment access): etcd/ZooKeeper with a **fencing token** validated by the resource.
5. **Operational:** metrics for lock wait time & expirations; alert on "lock expired while held".

**Follow-ups.**
- *Redlock?* It improves resilience to a single-node failure, but Kleppmann's critique (no fencing, timing assumptions) still applies; for correctness the idempotent/CAS design is simpler.
- *What TTL?* Longer than p99.9 of the work + margin, with renewal; shorter = faster failover.
- *Can the worker check "do I still hold the lock?" before writing?* Not atomically — the pause can happen right after the check.

### Q: Design a Snowflake-style ID generator for a global system with ~50 k IDs/s peak, several data centres, and strict uniqueness.

**Model answer.**
- **Layout (64-bit):** `1 sign | 41 ms timestamp (custom epoch ⇒ ≈ 69.7 y) | 3 DC bits | 7 machine bits | 12 sequence`. That's 8 DCs × 128 machines = 1 024 workers; each worker can do 4.096 M/s ⇒ capacity vastly above 50 k/s — so even 3 workers would do; extra worker bits give headroom for horizontal scale of the *application*.
- **Worker ID assignment:** at startup claim `workerId` via an etcd/ZooKeeper lease (or DB row with heartbeat); release on shutdown; on reuse wait ≥ clock-skew + max-id-lifetime margin so a restarted machine never produces an ID with a timestamp/worker/seq combination already used.
- **Generation:** per worker, lock-protected (or atomic CAS) `last_ts` and `seq`; same ms → `seq+1`, on overflow wait for next ms; new ms → `seq=0`. (Optionally start `seq` at a random 0–9 to avoid shard skew when using `id % N`.)
- **Clock safety:** if `now < last_ts` → if gap ≤ ~5 ms wait; else fail health check/refuse. Persist `last_ts` periodically to survive restarts. Run chrony with slewing, alert on offset > a few ms.
- **Properties:** unique (worker+time+seq), roughly sortable (k-sorted; cross-worker skew ≈ NTP error), compact for indexes.
- **Alternatives I rejected:** UUIDv4 (poor index locality, 128-bit), DB auto-increment (SPOF), ticket servers (central hop; fine at this scale but two-DC survival is harder), UUIDv7 (viable if 128-bit keys are acceptable and no worker coordination is wanted — this is actually the simplest answer when 64-bit isn't required).
- **API/ops:** expose `GET /id` or embed as library; batch endpoint for bulk; metrics on seq exhaustion and rollback events.

**Follow-ups.** *Need strictly increasing across workers?* Not possible without coordination; use a single sequencer (e.g. Raft-backed TSO as in TiDB/Percolator) — trade latency/throughput. *Leap second?* Smear. *Shard by ID?* `hash(id)` rather than `id % N` if the low bits are sequence.

### Q: Compare ZooKeeper-based and Redis-based locking. Which would you pick for leader election of a billing scheduler?

**Model answer.** ZooKeeper (ZAB) gives linearizable operations, **ephemeral nodes** tied to sessions (auto-release on crash), **sequential nodes** (FIFO fairness, natural fencing tokens), and **watches** (no polling). Cost: operating a 3/5-node ensemble, session-timeout tuning, client library complexity (Curator helps). Redis `SET NX PX`: trivial and fast, but replication is async (lock can be lost on failover), no sequence/fencing token, expiry depends on server clock, and you must build renewal/watch yourself; Redlock mitigates node failure but not pauses. For a **billing scheduler** where two active leaders could double-bill, choose **etcd/ZooKeeper** with a **lease + fencing token** passed to the billing DB/provider, plus **idempotent billing keys** as a second line of defence. If the infrastructure already runs Kubernetes, use its **Lease**-based leader election (etcd-backed) via client-go.

**Follow-ups.** *What if ZK is down?* The leader should stop work when it can't renew (fail-safe), accepting temporary unavailability (CP). *Session timeout value?* 10–30 s balancing failover time vs false expirations during GC pauses.

## 11. Interviewer's perspective

- **What they probe:** can you separate "lock as optimisation" from "lock for correctness"? Do you know that **time is unreliable** and that the *resource* (not the client) must enforce exclusivity? For IDs: do you understand the bit-budget math and operational hazards?
- 🟢 **Green flags:** mentions TTL, token, Lua release; fencing tokens and why; the Redlock debate in two sentences with a recommendation; CAS/idempotency as alternatives; computes Snowflake capacity; handles clock rollback and worker-ID uniqueness; mentions UUIDv7.
- 🔴 **Red flags:** "Redis lock is safe because of TTL"; "check lock then write is atomic enough"; Snowflake with no clock discussion; UUIDv4 as clustered PK without noting the cost; claims IDs are strictly ordered across workers.
- **Typical follow-up chain:** *Implement a lock* → *holder dies?* → *holder is slow/paused?* → *how does storage defend itself?* → *Redis failover?* → *Redlock?* → *do you need a lock at all?*

## 12. Cheat sheet

- Lock = **lease + owner token**; release = compare-and-delete; renew with watchdog.
- **Lease alone is unsafe** (pauses, clock jumps, failover) → **fencing token** checked atomically by the resource.
- Redis `SET key tok NX PX ttl` for **efficiency**; ZooKeeper/etcd (+ fencing) for **correctness**; CAS/idempotency often removes the need.
- Kleppmann: Redlock has no fencing and leans on timing; antirez: assumptions are reasonable. Know both.
- ZK lock: ephemeral-sequential, **watch predecessor**; etcd: lease + lowest create revision.
- **Snowflake: 41 ts + 10 worker + 12 seq = 4 096/ms/worker, ≈ 69.7 y**; refuse on clock rollback; unique worker IDs.
- UUIDv4 random (index-unfriendly); **UUIDv7/ULID time-ordered**; ticket server = odd/even auto-increment.
- Base62: 62⁷ ≈ 3.5 T. JSON + 64-bit IDs ⇒ strings.

## 13. Further reading

- Kleppmann, [*How to do distributed locking*](https://martin.kleppmann.com/2016/02/08/how-to-do-distributed-locking.html) · antirez, [*Is Redlock safe?*](http://antirez.com/news/101) · [Redis: Distributed locks with Redis](https://redis.io/docs/latest/develop/use/patterns/distributed-locks/)
- Burrows, [*The Chubby lock service*](https://static.googleusercontent.com/media/research.google.com/en//archive/chubby-osdi06.pdf) · [ZooKeeper recipes](https://zookeeper.apache.org/doc/r3.9.2/recipes.html) · [etcd concurrency API](https://etcd.io/docs/)
- Twitter, [*Announcing Snowflake*](https://blog.x.com/engineering/en_us/a/2010/announcing-snowflake) · Instagram, [*Sharding & IDs at Instagram*](https://instagram-engineering.com/sharding-ids-at-instagram-1cf5a71e5a5c) · Flickr, [*Ticket Servers*](https://code.flickr.net/2010/02/08/ticket-servers-distributed-unique-primary-keys-on-the-cheap/)
- [RFC 9562 (UUID v6/v7/v8)](https://www.rfc-editor.org/rfc/rfc9562) · [ULID spec](https://github.com/ulid/spec)
- Kleppmann, [*Designing Data-Intensive Applications*](https://dataintensive.net/), ch. 8
- Next: [Gossip, quorum, CRDT & CDC](06-gossip-quorum-crdt-and-cdc.md) · Back: [Consensus](01-consensus-paxos-raft.md) · [Module index](README.md)
