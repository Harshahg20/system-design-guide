# Time, Clocks & Ordering in Distributed Systems

> **Roadmap node(s):** Consistency, Replication (conflict detection), Leader Election (lease timing) · **Level:** Advanced · **Read time:** ~30 min
> **Prerequisites:** [Consistency patterns](../02-cap-consistency-availability/03-consistency-patterns.md), [Replication](../05-databases/03-replication.md), [Consensus](01-consensus-paxos-raft.md)

## 1. TL;DR

- **Physical clocks lie.** Each machine's clock drifts (typically tens of ppm — a few ms per few minutes without correction), NTP syncs to within roughly a few ms on a good LAN and tens of ms or worse across the internet, and clocks can **jump backwards** (NTP step, VM migration, leap second). Never use wall-clock timestamps to order events across machines unless you've accounted for the error bound.
- **Logical clocks** capture *causality* instead of time. **Lamport clocks** give a consistent total order (`a → b ⇒ L(a) < L(b)`, but not the reverse). **Vector clocks** also detect **concurrency** (`V(a) < V(b)` iff `a → b`).
- **Happened-before (→)** (Lamport, 1978) is the real definition of "before" in a distributed system; events not related by → are **concurrent**.
- **Hybrid Logical Clocks (HLC)** combine a physical timestamp and a logical counter: close to wall time, monotonic, causality-preserving, constant size — used by CockroachDB, MongoDB (cluster time), YugabyteDB.
- **TrueTime (Spanner)** exposes clock *uncertainty* `[earliest, latest]` (GPS + atomic clocks, ε typically ≈ 1–7 ms) and makes transactions wait out the uncertainty (**commit-wait**) to achieve **external consistency**.
- **Last-write-wins (LWW)** based on wall-clock time silently loses writes under skew — a classic bug in Cassandra-style stores unless you design for it.

## 2. Why this matters in interviews

"How do you order events / resolve conflicting writes across replicas?" appears in: [distributed KV stores](../13-case-studies/04-distributed-key-value-store.md) (Dynamo-style versioning), [chat](../13-case-studies/11-chat-system-whatsapp.md) (message ordering), [collaborative editing](../13-case-studies/18-google-docs-collaborative-editing.md), [unique ID generation](../13-case-studies/06-unique-id-generator.md) (Snowflake timestamps and clock rollback), [rate limiters](../13-case-studies/03-rate-limiter.md) (window boundaries), [distributed locks](05-distributed-locking-and-id-generation.md) (lease expiry), and [log/metrics pipelines](../13-case-studies/26-metrics-logging-monitoring-system.md) (event time vs processing time). Strong candidates say *"I wouldn't trust wall-clock time here; I'd use a monotonic sequence from a single leader / a logical clock / HLC, and fencing"* and can explain **why**.

## 3. Core concepts (from first principles)

### 3.1 Physical clocks

| Clock | What it is | Properties |
|---|---|---|
| **Time-of-day / wall clock** (`System.currentTimeMillis`, `time.time()`) | Seconds since epoch, set by NTP | Can jump forward/back; **not monotonic**; fine for logs/display |
| **Monotonic clock** (`System.nanoTime`, `time.monotonic()`) | Counter since boot | Never goes backwards; **only meaningful on one machine**; use for timeouts/durations |
| **NTP-disciplined** | Periodic sync with stratum servers | Error ≈ ms (LAN) to 10s–100s of ms (WAN); can step on large offsets |
| **PTP / GPS / atomic** | Hardware time sources | Sub-µs to µs, used by exchanges, telecom, TrueTime |

**Sources of error:** crystal drift (~10–200 ppm; 100 ppm ≈ 8.6 s/day uncorrected), asymmetric network delay in NTP, leap seconds (smeared by Google/AWS over ~24 h), VM pause/migration, humans changing the clock.

**Rule of thumb:** use the monotonic clock to *measure* durations and expire local timers; use wall-clock only for human-facing timestamps and *loosely* ordered data; for correctness across machines use logical time or bounded-uncertainty time.

### 3.2 Happened-before and Lamport clocks

Lamport (1978) defined `a → b` ("a happened before b") as the smallest relation satisfying: (1) if `a` and `b` are on the same process and `a` is first, `a → b`; (2) if `a` is a send and `b` is its receive, `a → b`; (3) transitivity. Events with neither `a → b` nor `b → a` are **concurrent** (`a ∥ b`) — no information could have flowed between them.

**Lamport clock rules:** each process keeps counter `C`. Before each event `C += 1`. On send, attach `C`. On receive of timestamp `T`: `C = max(C, T) + 1`.

- Guarantee (clock condition): `a → b ⇒ C(a) < C(b)`.
- **Not** the converse: `C(a) < C(b)` doesn't mean `a → b`. So Lamport timestamps can't tell concurrent from ordered events.
- Break ties with process id → a **total order** consistent with causality (used in e.g. mutual exclusion and total-order broadcast).

### 3.3 Vector clocks

Each node keeps a vector `V[1..N]`. On local event: `V[i] += 1`. On send: attach `V`. On receive of `W`: `V[j] = max(V[j], W[j])` for all j, then `V[i] += 1`.

Comparison: `V ≤ W` if every component ≤. `V < W` (strictly) iff `a → b`. If neither `V ≤ W` nor `W ≤ V` → **concurrent**: a genuine conflict for the application (or a CRDT) to resolve.

| | Lamport | Vector clock |
|---|---|---|
| Size | O(1) | O(N) (N = writers); prune or use **dotted version vectors**, or per-client/per-key-replica IDs |
| Detects concurrency | ❌ | ✅ |
| Gives total order | ✅ (with tie-break) | ❌ (partial order) |
| Used for | Total order broadcast, logical timestamps | Conflict detection in Dynamo, Riak |

Scaling note: vector clocks grow with the number of nodes that ever wrote. Dynamo truncates old entries (accepting the small risk of false conflicts); Riak moved to *dotted version vectors* to avoid sibling explosion; many systems avoid them by routing all writes for a key through a **single leader** or by using LWW/CRDTs.

### 3.4 Hybrid Logical Clocks (HLC)

HLC (Kulkarni et al., 2014) gives each event `(l, c)`: `l` = max physical time observed (ms), `c` = a small counter. Properties: monotonic; `a → b ⇒ hlc(a) < hlc(b)`; `l` stays within the clock-sync bound ε of true physical time; fixed 64–128-bit size. Used by **CockroachDB** (uncertainty windows + HLC timestamps for MVCC), **YugabyteDB**, **MongoDB** (cluster time), **Couchbase**. You get "roughly real time" for debugging and TTLs *and* causal consistency, without vector-clock size. The runnable example below implements the send/receive rules.

### 3.5 TrueTime and Spanner external consistency

Spanner's **TrueTime API** returns an interval `TT.now() = [earliest, latest]` guaranteed to contain absolute time. Each datacenter has GPS receivers and atomic clocks (**time masters**); servers poll multiple masters, so uncertainty ε stays typically within a few ms (~1–7 ms reported in the paper, sawtooth between syncs).

**Commit wait:** pick commit timestamp `s = TT.now().latest`; then **wait until `TT.after(s)` is true** (≈ 2ε) before making the commit visible/acknowledging. Any transaction that starts after this one completes will get a later timestamp ⇒ **external consistency** (linearizability for transactions: if T1 commits before T2 starts in real time, `ts(T1) < ts(T2)`). Cost: latency ≈ 2ε per read-write transaction — they buy correctness with *waiting*, not messaging. Read-only transactions at a timestamp read a consistent snapshot without locks. Open-source analogue: CockroachDB has no atomic clocks, so it uses HLC + a configured **max clock offset** (default 500 ms in many versions) and **read-uncertainty restarts**, and nodes that drift beyond the bound shut themselves down ([blog](https://www.cockroachlabs.com/blog/living-without-atomic-clocks/)). AWS provides **Time Sync Service**/microsecond-accurate clocks on some instances; Meta/Google publish PTP-based infrastructure.

### 3.6 Why LWW with wall clocks is dangerous

Node A (clock 5 s ahead) writes `x=1` at 12:00:05 (real 12:00:00). Node B at real 12:00:02 writes `x=2` stamped 12:00:02. LWW keeps `x=1` — the *older* write — and discards the user's later update, **silently**. Cassandra uses LWW with client/coordinator timestamps by default; mitigations: NTP/chrony everywhere, **monitoring offset**, using `USING TIMESTAMP` carefully, lightweight transactions (Paxos) for read-modify-write, or choosing CRDTs/version vectors ([see CRDTs](06-gossip-quorum-crdt-and-cdc.md#43-crdts)).

## 4. How it works

### 4.1 Lamport vs vector clocks — message flow

```mermaid
sequenceDiagram
    participant A as Node A
    participant B as Node B
    participant C as Node C
    Note over A: write v1 → V=[1,0,0]
    A->>B: replicate v1 [1,0,0]
    A->>C: replicate v1 [1,0,0]
    Note over B: write v2 → V=[1,1,0]
    Note over C: write v3 → V=[1,0,1]
    B->>C: replicate v2 [1,1,0]
    Note over C: [1,1,0] vs [1,0,1] → CONCURRENT → keep both (siblings) / merge
```

### 4.2 Comparing timestamps — quick decision table

| Compare | Result |
|---|---|
| `[2,1,0]` vs `[3,1,0]` | first **before** second |
| `[2,1,0]` vs `[2,1,0]` | **equal** (same version) |
| `[2,1,0]` vs `[1,2,0]` | **concurrent** → conflict |
| `[2,2,1]` vs `[2,1,0]` | first **after** (descends) |

### 4.3 Event time vs processing time (stream processing)

Events carry **event time** (when they occurred, per device clock) but arrive in **processing time** out of order. Frameworks (Flink, Beam, Kafka Streams) use **watermarks** ("no more events older than T expected") and **allowed lateness** to close windows. Device clocks are untrusted — stamp server-side too, and keep both. See [ad-click aggregation](../13-case-studies/36-ad-click-aggregation.md).

### 4.4 Leases and clock assumptions

A **lease** ("you are leader until T") needs the holder and the granter to agree on duration, not on absolute time: the holder should count down with its **monotonic** clock and stop acting *before* the granter's expiry (account for drift: stop at `T − δ`). Pauses still break it → [fencing tokens](05-distributed-locking-and-id-generation.md).

## 5. Real-world examples

- **Google Spanner** — TrueTime + commit wait ([OSDI '12 paper](https://static.googleusercontent.com/media/research.google.com/en//archive/spanner-osdi2012.pdf)).
- **Amazon Dynamo / Riak** — vector clocks to detect concurrent updates, returning **siblings** to the application to reconcile (the shopping-cart example) ([Dynamo paper](https://www.allthingsdistributed.com/files/amazon-dynamo-sosp2007.pdf)). Later Amazon systems (DynamoDB) hide this behind leader-per-partition writes.
- **CockroachDB** — HLC with bounded max offset; refuses to serve if the node's clock drifts too far ([Living without atomic clocks](https://www.cockroachlabs.com/blog/living-without-atomic-clocks/)).
- **Cassandra** — LWW by timestamp per cell; clock skew is a documented operational risk.
- **Twitter Snowflake / Instagram IDs** — embed a millisecond timestamp; refuse to issue IDs if the clock goes backwards ([Snowflake announcement](https://blog.x.com/engineering/en_us/a/2010/announcing-snowflake)).
- **Cloud time services** — Google/AWS **leap-second smearing** to avoid a 61st second.
- **Kafka** — message timestamps are either producer `CreateTime` or broker `LogAppendTime`, a deliberate choice between event time and ingest time.

## 6. Hands-on example

Runnable (Python 3.10+): Lamport clock, vector clocks with a `compare` function (detecting the Dynamo shopping-cart conflict), and an **HLC** that survives a 5-second clock skew while keeping timestamps totally ordered and causal.

```python
"""Lamport clock, vector clock, and Hybrid Logical Clock (HLC)."""
from dataclasses import dataclass


class LamportClock:
    def __init__(self):
        self.t = 0

    def tick(self):                       # local event or send
        self.t += 1
        return self.t

    def receive(self, remote_t):          # merge on receive
        self.t = max(self.t, remote_t) + 1
        return self.t


class VectorClock:
    def __init__(self, node, nodes):
        self.node, self.v = node, {n: 0 for n in nodes}

    def tick(self):
        self.v[self.node] += 1
        return dict(self.v)

    def receive(self, remote):
        for n, c in remote.items():
            self.v[n] = max(self.v[n], c)
        self.v[self.node] += 1
        return dict(self.v)


def compare(a, b):
    """Return 'before', 'after', 'equal' or 'concurrent' for vector timestamps a vs b."""
    le = all(a[n] <= b[n] for n in a)
    ge = all(a[n] >= b[n] for n in a)
    if le and ge:
        return "equal"
    if le:
        return "before"
    if ge:
        return "after"
    return "concurrent"


@dataclass(order=True)
class HLCTs:
    l: int      # max physical time seen (ms)
    c: int      # logical counter to order events within the same l


class HLC:
    """Hybrid Logical Clock (Kulkarni et al. 2014). `pt` is an injectable physical clock."""
    def __init__(self, pt):
        self.pt, self.l, self.c = pt, 0, 0

    def now(self):                        # local event / send
        old, p = self.l, self.pt()
        self.l = max(old, p)
        self.c = self.c + 1 if self.l == old else 0
        return HLCTs(self.l, self.c)

    def receive(self, m):
        old, p = self.l, self.pt()
        self.l = max(old, m.l, p)
        if self.l == old and self.l == m.l:
            self.c = max(self.c, m.c) + 1
        elif self.l == old:
            self.c += 1
        elif self.l == m.l:
            self.c = m.c + 1
        else:
            self.c = 0
        return HLCTs(self.l, self.c)


if __name__ == "__main__":
    print("--- Lamport: a smaller timestamp does NOT imply happened-before")
    a, b = LamportClock(), LamportClock()
    e1 = a.tick(); e2 = a.tick(); e3 = b.tick()
    print(f"A events: {e1}, {e2}   B event: {e3}   (B's 1 < A's 2 says nothing about causality)")
    m = a.tick(); r = b.receive(m)
    print(f"A sends at {m}; B receives -> {r} (> {m}, causality respected)")

    print("\n--- Vector clocks: detect concurrent writes (Dynamo-style cart)")
    nodes = ["A", "B", "C"]
    A, B, C = (VectorClock(n, nodes) for n in nodes)
    w1 = A.tick()                         # A writes cart v1
    B.receive(w1); w2 = B.tick()          # B reads v1, then writes v2 (after v1)
    C.receive(w1); w3 = C.tick()          # C ALSO read v1, writes v3 concurrently with v2
    print("v1", w1, "\nv2", w2, "\nv3", w3)
    print("v1 vs v2:", compare(w1, w2))
    print("v2 vs v3:", compare(w2, w3), "-> conflict! client must merge (siblings)")
    merged = A.receive(w2); merged = A.receive(w3)
    print("A merges both ->", merged, "| vs v2:", compare(w2, merged), "| vs v3:", compare(w3, merged))

    print("\n--- HLC survives a 5-second clock skew while staying close to wall time")
    t = {"x": 1_000, "y": 6_000}          # y's physical clock is 5 s ahead
    hx, hy = HLC(lambda: t["x"]), HLC(lambda: t["y"])
    m1 = hy.now(); print("y sends", m1)
    r1 = hx.receive(m1); print("x receives ->", r1, "(l jumps to y's time, c bumps; still > m1)")
    assert r1 > m1
    t["x"] += 10
    r2 = hx.now(); print("x next local event ->", r2, "(l stays at max, c increments)")
    assert r2 > r1
    print("HLC timestamps are totally ordered tuples (l, c), consistent with causality")
```

Actual output:

```text
--- Lamport: a smaller timestamp does NOT imply happened-before
A events: 1, 2   B event: 1   (B's 1 < A's 2 says nothing about causality)
A sends at 3; B receives -> 4 (> 3, causality respected)

--- Vector clocks: detect concurrent writes (Dynamo-style cart)
v1 {'A': 1, 'B': 0, 'C': 0} 
v2 {'A': 1, 'B': 2, 'C': 0} 
v3 {'A': 1, 'B': 0, 'C': 2}
v1 vs v2: before
v2 vs v3: concurrent -> conflict! client must merge (siblings)
A merges both -> {'A': 3, 'B': 2, 'C': 2} | vs v2: before | vs v3: before

--- HLC survives a 5-second clock skew while staying close to wall time
y sends HLCTs(l=6000, c=0)
x receives -> HLCTs(l=6000, c=1) (l jumps to y's time, c bumps; still > m1)
x next local event -> HLCTs(l=6000, c=2) (l stays at max, c increments)
HLC timestamps are totally ordered tuples (l, c), consistent with causality
```

**Read the output:** `v2` and `v3` were both derived from `v1` on different nodes without seeing each other, so their vectors are incomparable → *concurrent*. After A merges both, the merged version dominates both (it "descends from" them) — that is exactly how Dynamo clients reconcile siblings and write back. The HLC demo shows `l` jumping to the fast peer's time while the counter keeps causal order.

### Back-of-envelope: how long is commit-wait?

If ε ≈ 4 ms average, commit-wait ≈ 2ε ≈ 8 ms. Because it overlaps with Paxos replication latency (several ms to tens of ms), the *added* latency is often small; throughput is unaffected because waiting is concurrent per transaction. If clocks were ε ≈ 200 ms (plain NTP over WAN), every write would need ≈ 400 ms of wait — which is why Spanner needs special hardware.

## 7. Trade-offs & decision guide

| Need | Use | Cost |
|---|---|---|
| Order events from **one** node/log | Monotonic sequence number / log offset | None; single writer |
| Order events across nodes, causality only | **Lamport clock** | Can't detect concurrency |
| Detect conflicting concurrent writes | **Vector / dotted version vectors** | O(N) metadata, app-level merge |
| Near-real-time causal timestamps, small | **HLC** | Needs bounded skew (NTP), still no global real-time order |
| Externally consistent global transactions | **TrueTime-like** (GPS/atomic) | Hardware, commit wait |
| Simple conflict resolution, OK to lose writes | **LWW** (with monitored clocks) | Silent data loss under skew |
| Conflict-free merging | **CRDTs** | Restricted data types, metadata growth |
| Strict order for a key | **Single leader per partition** ([sharding](../05-databases/04-sharding-and-partitioning.md)) | Leader bottleneck/failover |

## 8. Common pitfalls & anti-patterns

- ❌ Using `time.time()` / `System.currentTimeMillis()` to measure elapsed time or timeouts (use monotonic).
- ❌ LWW with client-supplied timestamps (a client with a wrong clock can "win forever" with a far-future timestamp).
- ❌ Assuming NTP-synced means "accurate to the ms". Measure and alert on offset (`chronyc tracking`).
- ❌ Ordering messages by arrival time at different servers.
- ❌ Distributed lock/lease expiry judged by wall clocks on different machines.
- ❌ Snowflake generators that ignore clock rollback → duplicate IDs.
- ❌ Unbounded vector clocks with per-client entries and no pruning.
- ⚠️ Treating "Lamport timestamp A < B" as "A happened before B".
- ⚠️ Forgetting daylight-saving/timezone problems: store **UTC**, convert at the edge.

## 9. Interview question bank

| # | Question | Level | Where it shows up | What a strong answer covers |
|---|---|---|---|---|
| 1 | Why can't we just use timestamps to order events across servers? | Beginner | Any multi-node design | Drift, NTP error, jumps, concurrency has no "real" order |
| 2 | Wall clock vs monotonic clock? | Beginner | Timeouts, leases | Not monotonic vs monotonic; per-machine only; usage rules |
| 3 | What is the happened-before relation? | Intermediate | Theory | Three rules, concurrency definition, Lamport 1978 |
| 4 | Explain Lamport timestamps. What can't they do? | Intermediate | Ordering follow-up | Clock condition, no converse, total order with tie-break |
| 5 | Explain vector clocks with an example. | Intermediate | Dynamo, KV store | Update rules, comparison, concurrent detection, siblings |
| 6 | How does Dynamo/Riak resolve conflicts? | Intermediate | Distributed KV | Vector clocks → siblings → semantic merge (cart union) or LWW |
| 7 | Vector clocks scale badly — what do you do? | Advanced | Scaling | Prune, dotted version vectors, server-side IDs, single leader, CRDTs |
| 8 | What is a Hybrid Logical Clock and why use it? | Advanced | Modern DBs | `(l,c)`, rules, bounded skew, small size, CockroachDB |
| 9 | How does Spanner achieve external consistency? | Advanced | Global DB | TrueTime interval, commit wait, 2PC + Paxos |
| 10 | Why does LWW lose data? Give a concrete case. | Intermediate | Cassandra, caches | Skew example; client timestamps; mitigations |
| 11 | How would you order chat messages in a group? | Intermediate | Chat design | Per-conversation sequence from a leader/shard, server timestamps, client-side reorder |
| 12 | What happens if your Snowflake server's clock goes backwards? | Intermediate | ID generation | Refuse/wait, persisted last timestamp, monitoring, worker-id reuse |
| 13 | Event time vs processing time; what are watermarks? | Advanced | Streaming | Late data, windows, allowed lateness |
| 14 | A lease holder's clock runs fast. What breaks? | Advanced | Locks/leases | Holder stops early (safe) vs slow clock → acts after expiry (unsafe); use monotonic + margin + fencing |
| 15 | Causal consistency vs linearizability? | Advanced | Consistency | Causal = respects →; weaker, available under partition; linearizable needs real-time order & coordination |
| 16 | How do you detect clock skew in a fleet? | Intermediate | SRE | NTP offset metrics, alerts, comparing timestamps across heartbeats, auto-evict |
| 17 | Can Lamport clocks give a total order of all events? | Intermediate | Theory | Yes with tie-break; but the order is arbitrary among concurrent events |

## 10. Worked answers

### Q: Two replicas accept writes to the same key during a partition. How do you detect and resolve the conflict?

**Model answer.**
1. **Detection:** attach a **version vector** `{replicaId: counter}` to each value. When replicating, compare: if `V1 < V2` take V2 (it descends from V1); if incomparable → **concurrent siblings**. With wall-clock LWW you can't distinguish "later" from "concurrent with a skewed clock".
2. **Resolution strategies** (pick by data semantics):
   - *Semantic merge in the app* — shopping cart: union of items (Dynamo's choice; deletions may resurrect — see OR-Set in [CRDTs](06-gossip-quorum-crdt-and-cdc.md#43-crdts)).
   - *CRDT type* — counters (PN-Counter), sets (OR-Set), registers (LWW or multi-value).
   - *LWW with HLC timestamps* for data where losing an update is OK (last-seen location).
   - *Ask the user* (Git/Docs style) for rich documents.
3. **Write-back:** the merged value gets a vector that dominates both siblings (increment merger's counter after taking the pointwise max), so the conflict disappears on all replicas.
4. **Operational:** pruning (cap vector length to e.g. 10 entries with timestamps), **read repair** and **anti-entropy** to converge, metrics on sibling count.
5. **Alternative:** avoid conflicts by electing a **single leader per key range** — conflicts become impossible at the cost of availability during failover.

**Follow-ups.** *Why not timestamps?* Skew can reorder; concurrent isn't "earlier". *Can vector clocks detect all conflicts?* Yes for causality they track; they don't know business-level conflicts (two different users each add *the last* seat) — that needs constraints/serialization.

### Q: Explain how Spanner can claim external consistency, and what would happen with clocks that are off by 100 ms.

**Model answer.**
- **Goal:** if T1 commits (acknowledged) before T2 starts in real time, then `ts(T1) < ts(T2)` — so snapshots by timestamp reflect real-time order.
- **Mechanism:** TrueTime returns `[earliest, latest]`; the leader assigns commit timestamp `s ≥ TT.now().latest` at the time of commit request and then **waits until `TT.now().earliest > s`** before committing/releasing locks. After the wait, absolute time has definitely passed `s`, so any transaction starting later takes a timestamp `> s`.
- **Within a transaction:** multi-shard writes go through 2PC across Paxos groups; the coordinator chooses the max of the prepare timestamps and its own.
- **Cost model:** commit wait ≈ 2ε. With ε ≈ 4 ms → ~8 ms (overlaps replication). With ε = 100 ms → ~200 ms per write: still *correct*, just slow — correctness comes from honest uncertainty, not from small uncertainty. If the error bound is *wrong* (underestimated) correctness breaks, hence Spanner **evicts** servers with clock drift beyond the bound.
- **Reads:** read-only transactions pick a timestamp (`TT.now().latest`, or a safe/stale timestamp) and read snapshots lock-free.

**Follow-ups.** *Why GPS **and** atomic clocks?* Different failure modes (antenna/GPS spoofing vs oscillator drift). *Could we do this with NTP?* ε is tens of ms, so wait is high and bounds are less guaranteed. *What's the HLC equivalent?* CockroachDB retries reads that fall in a node's *uncertainty window* instead of waiting.

### Q: Your Snowflake-style ID generator's host clock jumps back 2 seconds after an NTP correction. What do you do?

**Model answer.**
1. **Danger:** IDs = timestamp | worker | sequence; going back re-enters timestamps already used → **duplicate IDs** if the sequence restarts at 0.
2. **Policy by gap size:** small (≤ ~5 ms) → *wait/spin* until the clock catches up; larger → **refuse and fail** (health check fails, instance drained) or keep issuing from `last_timestamp` with an incrementing logical counter (HLC-style) — monotonicity > accuracy.
3. **Prevention:** `chrony` configured to *slew* not step, monitor offset, persist `last_timestamp` across restarts, and ensure worker-id uniqueness (ZooKeeper/etcd lease or DB ticket) so a restarted/cloned instance doesn't reuse an ID space.
4. **Verification:** the demo in [file 05](05-distributed-locking-and-id-generation.md#6-hands-on-example) raises on regression.

**Follow-ups.** *Leap seconds?* Smear. *Multiple data centres?* Include DC bits in the worker field.

## 11. Interviewer's perspective

- **What they probe:** whether you distrust wall clocks *for the right reasons*, and whether you know the menu (Lamport / vector / HLC / TrueTime / single leader) and the cost of each.
- 🟢 **Green flags:** distinguishes causality from time; states "concurrent" explicitly; can run a vector-clock example by hand; mentions monotonic clocks for timeouts; cites Spanner's commit-wait or HLC in CockroachDB; knows LWW's silent data loss.
- 🔴 **Red flags:** "just sync clocks with NTP"; ordering by `created_at` across services; thinking Lamport clocks detect concurrency; vector clock per *client* with no pruning discussion.
- **Typical follow-up chain:** *How to order messages?* → *Clock skew?* → *Detect conflicts?* → *Resolve them?* → *How does Spanner do it?* → *What does that cost?*

## 12. Cheat sheet

- Wall clock = display; monotonic clock = durations; neither orders cross-node events.
- `a → b` iff causal path; otherwise **concurrent**.
- **Lamport:** `C = max(C, T) + 1`; `a→b ⇒ C(a)<C(b)`; not iff.
- **Vector clock:** pointwise max on receive; `V<W ⇔ a→b`; incomparable = conflict.
- **HLC:** `(max physical time, counter)`; monotonic, causal, ≈ wall time, 64-bit-ish.
- **TrueTime:** interval `[earliest, latest]`; commit-wait ≈ 2ε ⇒ external consistency.
- LWW + wall clocks = silent lost writes under skew.
- Leases: holder uses monotonic clock, expires early; add fencing.
- Easiest ordering: **one leader/log per key** — a sequence number beats any clock.

## 13. Further reading

- Lamport, [*Time, Clocks, and the Ordering of Events in a Distributed System* (1978)](https://lamport.azurewebsites.net/pubs/time-clocks.pdf)
- DeCandia et al., [*Dynamo: Amazon's Highly Available Key-value Store*](https://www.allthingsdistributed.com/files/amazon-dynamo-sosp2007.pdf)
- Corbett et al., [*Spanner: Google's Globally-Distributed Database*](https://static.googleusercontent.com/media/research.google.com/en//archive/spanner-osdi2012.pdf) ([PDF](https://static.googleusercontent.com/media/research.google.com/en//archive/spanner-osdi2012.pdf))
- Kulkarni et al., [*Logical Physical Clocks (HLC)*](https://cse.buffalo.edu/tech-reports/2014-04.pdf)
- Cockroach Labs, [*Living without atomic clocks*](https://www.cockroachlabs.com/blog/living-without-atomic-clocks/)
- Kleppmann, [*Designing Data-Intensive Applications*](https://dataintensive.net/), ch. 8 ("The Trouble with Distributed Systems")
- Next: [Probabilistic data structures](04-probabilistic-data-structures.md) · [Gossip, quorum, CRDT & CDC](06-gossip-quorum-crdt-and-cdc.md) · [Module index](README.md)
