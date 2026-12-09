# Probabilistic & Specialised Data Structures: Bloom, HyperLogLog, Count-Min, Skip List, Merkle Tree, Trie

> **Roadmap node(s):** Caching, Key-Value Store / Wide Column Store (internals), Replication (anti-entropy), Sharding · **Level:** Advanced · **Read time:** ~35 min
> **Prerequisites:** [NoSQL types](../05-databases/02-nosql-types.md), [SQL tuning & indexing (B-tree, LSM)](../05-databases/06-sql-tuning-and-indexing.md), [Caching fundamentals](../06-caching/01-caching-fundamentals-and-layers.md)

## 1. TL;DR

- **Probabilistic structures trade a small, quantifiable error for orders-of-magnitude less memory/time.** Pick them when the data is huge and "approximately right, fast" beats "exactly right, slow".
- **Bloom filter** — set membership: "definitely not in set" or "*probably* in set". **No false negatives**, tunable false positives. ~9.6 bits/key for 1% FP; ~14.4 bits/key for 0.1%.
- **Counting Bloom / Cuckoo filter** — like Bloom but support **deletes**.
- **HyperLogLog (HLL)** — count **distinct** elements with ~1–2% error in ~12 KB (Redis `PFADD/PFCOUNT`), mergeable.
- **Count-Min Sketch (CMS)** — approximate **frequency** of each item (never under-counts) → heavy hitters / Top-K.
- **Skip list** — a randomized, simple, concurrent-friendly *ordered* structure with expected `O(log n)` operations (Redis sorted sets, LSM memtables).
- **Merkle tree** — hash tree to compare/verify large datasets by exchanging only a few hashes (Dynamo/Cassandra anti-entropy, Git, blockchains).
- **Trie / radix tree** — prefix lookups in `O(length)` (autocomplete, routing tables, Lucene FST).

## 2. Why this matters in interviews

These show up as **"how would you do this at scale cheaply?"** follow-ups: *"Check 1 B URLs for already-crawled"* ([web crawler](../13-case-studies/07-web-crawler.md) → Bloom filter), *"Unique visitors per day"* (HLL), *"Top-K trending hashtags"* ([Top-K](../13-case-studies/30-top-k-trending.md), [ad-click aggregation](../13-case-studies/36-ad-click-aggregation.md) → CMS + heap), *"Autocomplete"* ([typeahead](../13-case-studies/08-autocomplete-typeahead.md) → trie), *"Leaderboard"* ([Redis sorted set = skip list](../06-caching/04-redis-and-distributed-caching.md)), *"How do replicas sync efficiently?"* (Merkle tree; [replication](../05-databases/03-replication.md), [KV store](../13-case-studies/04-distributed-key-value-store.md)), *"Avoid cache penetration"* (Bloom in front of cache/DB — see [eviction & invalidation](../06-caching/03-eviction-and-invalidation.md)), *"URL shortener: is this key taken?"* ([URL shortener](../13-case-studies/01-url-shortener.md)). Quoting the **formula and the memory number** (e.g. "1 B keys at 1% FP ≈ 1.2 GB") is what separates a strong answer from "use a Bloom filter".

## 3. Core concepts (from first principles)

### 3.1 Bloom filter

A **bit array of m bits** and **k independent hash functions**. `add(x)`: set bits `h1(x)…hk(x)`. `contains(x)`: check all k bits — if any is 0, **definitely absent**; if all 1, **probably present** (other items may have set those bits).

- **False positive rate** after inserting n items: `p ≈ (1 − e^(−kn/m))^k`.
- **Optimal k** = `(m/n)·ln 2` ≈ 0.693·m/n. Then `p ≈ 0.6185^(m/n)`.
- **Sizing for target p:** `m = −n·ln p / (ln 2)²` ≈ `1.44·n·log2(1/p)` bits.

| Target FP | Bits per key | Optimal k | Memory for 1 B keys |
|---|---|---|---|
| 10 % | 4.8 | 3 | 0.6 GB |
| 1 % | 9.6 | 7 | **1.2 GB** |
| 0.1 % | 14.4 | 10 | 1.8 GB |
| 0.01 % | 19.2 | 13 | 2.4 GB |

- Doesn't store keys, can't enumerate, can't **delete** (clearing a bit could erase other keys), can't resize (rebuild or use **scalable Bloom filters**: stack of filters with tightening p).
- **Cheap hashing trick:** compute two hashes and derive k via `h1 + i·h2` (Kirsch–Mitzenmacher) — what the demo does.
- **Counting Bloom filter:** replace each bit with a small counter (3–4 bits) → deletes work; ~3–4× memory; counter overflow possible.
- **Cuckoo filter:** stores fingerprints in a cuckoo hash table → supports deletes, often better space at p < ~3 %, but inserts can fail when full.

### 3.2 HyperLogLog

Problem: count distinct items in a stream without storing them. Intuition: hash each item to a uniform bit string. In a random bit string the probability that it starts with `r` zeros is `2^−r`; so if the longest run of leading zeros you've seen is `R`, you've probably seen about `2^R` distinct items. One register is noisy → use **m = 2^b registers** (first `b` bits choose the register, the rest give the rank), then take a **harmonic mean** (stability against outliers).

- **Standard error ≈ 1.04 / √m.** m = 16 384 (Redis) ⇒ **0.81 %** using 6 bits per register ≈ **12 KB** max, regardless of whether you count 1 000 or 10 billion items.
- **Mergeable:** union of two HLLs = register-wise `max` → per-day sketches can be merged into weekly/monthly unique counts, and sharded counters combine across nodes (the same idempotent/commutative merge as a CRDT).
- Cannot list members or compute intersections accurately (use inclusion–exclusion with care, or theta sketches).
- **HLL++** (Google) adds 64-bit hashes, bias correction and a sparse representation for small cardinalities.

### 3.3 Count-Min Sketch

A `d × w` matrix of counters and d hash functions. `add(x)`: increment `T[i][h_i(x)]` for each row. `estimate(x)` = **min** over rows. Collisions only *add*, so estimates are **≥ true count** (never under-count); the minimum over independent rows suppresses collision noise.

- Choose `w = ⌈e/ε⌉`, `d = ⌈ln(1/δ)⌉` ⇒ with probability ≥ 1−δ, `estimate ≤ true + ε·N` (N = total stream count).
- Example: ε = 0.1 %, δ = 1 % → w = 2 719, d = 5 → 13.6 k counters (~54 KB with 4-byte counters) to track frequencies in a stream of billions.
- **Heavy hitters / Top-K:** keep a CMS plus a small min-heap of the K largest estimates; each event updates the sketch, queries the estimate, and updates the heap. Error is relative to total volume, so it's accurate for *heavy* items, useless for rare ones.
- Variants: Count-Sketch (can under/over-count, unbiased), Space-Saving / Misra–Gries (deterministic top-k), t-digest/HDR-histogram (quantiles), MinHash/SimHash (set/text similarity).

### 3.4 Skip list

A sorted linked list with extra "express lanes". Each node gets a random height (promote to the next level with probability *p*, typically ½ or ¼). Search starts at the top level, moves right while next ≤ target, drops down otherwise.

```text
L3:  head ───────────────────────────► 50 ─────────────► nil
L2:  head ───────────► 17 ───────────► 50 ───► 72 ─────► nil
L1:  head ──► 9 ─────► 17 ──► 31 ────► 50 ───► 72 ─────► nil
L0:  head ─► 3 ─► 9 ─► 17 ─► 25 ─► 31 ► 40 ─► 50 ─► 66 ─► 72 ─► nil
```

- Expected `O(log n)` search/insert/delete, `O(n)` space (≈ 1/(1−p) pointers per node), **range scans are trivial** (walk level 0).
- **Why not a balanced tree?** Skip lists need no rebalancing/rotations → much simpler **lock-free/concurrent** implementations (local pointer changes only). Cache-unfriendly versus B-trees though.
- **Where:** **Redis sorted sets** (`ZSET` = hash table + skip list; `ZRANGE`, `ZRANK` in `O(log n)`), **memtables** in LevelDB/RocksDB and (historically) Cassandra/HBase (`ConcurrentSkipListMap`), Java's `ConcurrentSkipListMap`, Lucene postings skip data.

### 3.5 Merkle tree (hash tree)

Leaves = hashes of data blocks/key ranges; each internal node = hash of its children; the root summarises everything. Two replicas compare **roots**: equal ⇒ identical; different ⇒ compare children, and **descend only into mismatching subtrees**, finding the k differing blocks in `O(k·log n)` hash exchanges instead of transferring all data.

- **Dynamo / Cassandra / Riak anti-entropy:** each replica builds a Merkle tree per key range (token range); `nodetool repair` exchanges trees and streams only differing partitions. Cassandra builds the tree over a fixed depth (~15 levels ⇒ 32 K leaf ranges), so granularity is limited — a differing leaf range may stream many rows.
- **Git** (commit → tree → blob hashes), **Bitcoin/Ethereum** (transaction/state roots, SPV proofs `O(log n)`), **IPFS**, **ZFS/Btrfs** checksums, **certificate transparency** logs, **S3/Dynamo-style integrity checks**.
- Updates cost `O(log n)` hash recomputations; in dynamic systems trees are rebuilt periodically or incrementally maintained.

### 3.6 Trie / radix tree

A tree keyed by characters; each root-to-node path spells a prefix. Lookup/insert `O(L)` (key length) independent of the number of keys; supports **prefix queries** and **lexicographic order**. A **radix/Patricia tree** compresses single-child chains; a **DAWG/FST** (Lucene) shares suffixes too.

- **Autocomplete:** store top-K completions per node (or per prefix in a cache) so a query is `O(L + K)`. See [typeahead case study](../13-case-studies/08-autocomplete-typeahead.md).
- **IP routing:** longest-prefix match in routers (binary/compressed tries); **HTTP routers** (radix trees in Go's httprouter/Gin), **Redis** keys → radix tree for streams/cluster slots, **Linux kernel** (LC-trie).
- **Memory trade-off:** naive trie nodes with 26–256 child pointers are huge → use hash-map children, compressed radix, or double-array tries.

## 4. How it works

### 4.1 Where each structure sits in a real stack

```mermaid
flowchart LR
    Client --> Edge["CDN / API"]
    Edge --> BF{"Bloom filter: key exists?"}
    BF -- "definitely no" --> Reject["return 404 (no DB hit)"]
    BF -- "maybe" --> Cache[("Redis cache")]
    Cache -- "miss" --> DB[("DB / LSM store")]
    DB --> SST["SSTable files, each with a Bloom filter"]
    Events["Event stream"] --> HLL["HLL: unique users"]
    Events --> CMS["CMS + heap: Top-K"]
    DB --> MT["Memtable = skip list"]
    DB <--> Rep["Replica B"]
    DB -. "Merkle tree compare (anti-entropy)" .-> Rep
```

### 4.2 Bloom filters inside an LSM-tree read

An LSM store (Cassandra, HBase, RocksDB, [Bigtable](https://research.google/pubs/bigtable-a-distributed-storage-system-for-structured-data/)) holds a key's versions across the memtable and many immutable SSTables. A point read would touch each SSTable (disk seek each). Each SSTable keeps an **in-memory Bloom filter**; the read consults the filters and only opens SSTables that answer "maybe". With 1 % FP and 10 SSTables, an absent-key lookup costs ≈ 0.1 disk reads instead of 10 — the reason LSM point reads are viable. Cassandra exposes this as `bloom_filter_fp_chance` (commonly ~0.01 default, higher for leveled compaction, trading memory vs disk reads) ([docs](https://cassandra.apache.org/doc/latest/cassandra/managing/operating/bloom_filters.html)). Bigtable's paper highlights Bloom filters per locality group to avoid disk accesses for non-existent rows/columns.

### 4.3 Dynamo-style anti-entropy with Merkle trees

```mermaid
sequenceDiagram
    participant A as Replica A
    participant B as Replica B
    A->>B: root hash for token range R
    B-->>A: different
    A->>B: hashes of children (level 1)
    B-->>A: left same, right differs
    A->>B: descend into right subtree ...
    B-->>A: leaf ranges 7 and 900 differ
    A->>B: stream rows for those ranges only
```

## 5. Real-world examples

- **Redis:** `PFADD/PFCOUNT/PFMERGE` (HLL, 12 KB, 0.81 % error — [docs](https://redis.io/docs/latest/develop/data-types/probabilistic/hyperloglogs/)); sorted sets implemented with skip lists + dict ([docs](https://redis.io/docs/latest/develop/data-types/sorted-sets/)); Bloom/Cuckoo/CMS/Top-K via the RedisBloom module (now part of Redis's probabilistic data types).
- **Cassandra / HBase / Bigtable / RocksDB:** per-SSTable Bloom filters; Cassandra repair via Merkle trees; memtables on skip lists (implementation varies by version).
- **Dynamo:** Merkle trees for anti-entropy between replicas ([paper §4.7](https://www.allthingsdistributed.com/files/amazon-dynamo-sosp2007.pdf)).
- **Google:** HyperLogLog++ in BigQuery `APPROX_COUNT_DISTINCT` ([HLL++ paper](https://research.google/pubs/hyperloglog-in-practice-algorithmic-engineering-of-a-state-of-the-art-cardinality-estimation-algorithm/)); Chrome historically used a Bloom filter for malicious-URL pre-checks (since replaced by other prefix-set mechanisms).
- **Web crawlers, recommendation "already seen" filters, spell checkers, CDNs:** Bloom filters skip already-seen items; Akamai's engineers have described using them to avoid caching *one-hit wonders* (cache an object only on its second request).
- **Streaming analytics:** Apache DataSketches (HLL, theta, quantiles, CMS-like structures) in Druid/Pinot/Spark ([datasketches.apache.org](https://datasketches.apache.org/)).
- **Git / Bitcoin / IPFS:** Merkle DAGs/trees for content addressing and verification.

## 6. Hands-on example

All code below is runnable Python 3.10+ (stdlib only).

### 6.1 Bloom filter with false-positive math verified empirically

```python
"""Bloom filter + counting Bloom filter with false-positive math checked empirically."""
import hashlib
import math


class BloomFilter:
    def __init__(self, n_expected, fp_rate=0.01):
        # optimal sizing: m = -n ln p / (ln 2)^2 ; k = (m/n) ln 2
        self.m = math.ceil(-n_expected * math.log(fp_rate) / (math.log(2) ** 2))
        self.k = max(1, round(self.m / n_expected * math.log(2)))
        self.bits = bytearray((self.m + 7) // 8)
        self.n = 0

    def _positions(self, item):
        d = hashlib.blake2b(str(item).encode(), digest_size=16).digest()
        h1, h2 = int.from_bytes(d[:8], "big"), int.from_bytes(d[8:], "big") | 1
        return [(h1 + i * h2) % self.m for i in range(self.k)]   # Kirsch-Mitzenmacher double hashing

    def add(self, item):
        for p in self._positions(item):
            self.bits[p >> 3] |= 1 << (p & 7)
        self.n += 1

    def __contains__(self, item):
        return all(self.bits[p >> 3] & (1 << (p & 7)) for p in self._positions(item))

    def expected_fp(self):                 # (1 - e^{-kn/m})^k
        return (1 - math.exp(-self.k * self.n / self.m)) ** self.k


class CountingBloomFilter(BloomFilter):
    """4-bit-ish counters (we use a list of ints) so deletions are possible."""
    def __init__(self, n_expected, fp_rate=0.01):
        super().__init__(n_expected, fp_rate)
        self.counts = [0] * self.m

    def add(self, item):
        for p in self._positions(item):
            self.counts[p] += 1
        self.n += 1

    def remove(self, item):
        if item in self:
            for p in self._positions(item):
                self.counts[p] -= 1
            self.n -= 1

    def __contains__(self, item):
        return all(self.counts[p] > 0 for p in self._positions(item))


if __name__ == "__main__":
    N, P = 100_000, 0.01
    bf = BloomFilter(N, P)
    print(f"n={N:,} target p={P}: m={bf.m:,} bits ({bf.m/8/1024:.0f} KiB, {bf.m/N:.2f} bits/key), k={bf.k}")
    for i in range(N):
        bf.add(f"user:{i}")
    assert all(f"user:{i}" in bf for i in range(0, N, 97)), "no false negatives, ever"
    trials = 200_000
    fp = sum(f"absent:{i}" in bf for i in range(trials))
    print(f"measured FP rate = {fp/trials:.4f}   theory (1-e^(-kn/m))^k = {bf.expected_fp():.4f}")
    print(f"cost of exact set of 100k 10-byte keys ~ {N*10/1024:.0f} KiB (plus overhead) vs {bf.m/8/1024:.0f} KiB")

    cb = CountingBloomFilter(1000, 0.01)
    cb.add("a"); cb.add("b")
    cb.remove("a")
    print("\ncounting bloom: 'a' after remove ->", "a" in cb, "| 'b' ->", "b" in cb)
```

Output:

```text
n=100,000 target p=0.01: m=958,506 bits (117 KiB, 9.59 bits/key), k=7
measured FP rate = 0.0103   theory (1-e^(-kn/m))^k = 0.0100
cost of exact set of 100k 10-byte keys ~ 977 KiB (plus overhead) vs 117 KiB

counting bloom: 'a' after remove -> False | 'b' -> True
```

The measured FP rate (≈ 1.03 %) matches the formula (1.00 %); 100 k keys cost ~117 KiB versus ~1 MB for storing the keys.

### 6.2 HyperLogLog, Count-Min Sketch and a Trie

```python
"""HyperLogLog, Count-Min Sketch and a Trie in pure Python."""
import hashlib
import math


def h64(x, salt=b""):
    return int.from_bytes(hashlib.blake2b(salt + str(x).encode(), digest_size=8).digest(), "big")


class HyperLogLog:
    def __init__(self, p=12):                          # m = 2^p registers
        self.p, self.m = p, 1 << p
        self.reg = [0] * self.m
        self.alpha = 0.7213 / (1 + 1.079 / self.m)

    def add(self, x):
        h = h64(x)
        idx = h >> (64 - self.p)                       # first p bits pick the register
        rest = (h << self.p) & ((1 << 64) - 1)         # remaining bits
        rank = (64 - self.p) + 1 if rest == 0 else (64 - rest.bit_length()) + 1   # leading zeros + 1
        self.reg[idx] = max(self.reg[idx], rank)

    def count(self):
        est = self.alpha * self.m ** 2 / sum(2.0 ** -r for r in self.reg)
        zeros = self.reg.count(0)
        if est <= 2.5 * self.m and zeros:              # small-range correction (linear counting)
            est = self.m * math.log(self.m / zeros)
        return int(est)

    def merge(self, other):                            # union = register-wise max (HLLs are CRDT-like)
        self.reg = [max(a, b) for a, b in zip(self.reg, other.reg)]


class CountMinSketch:
    def __init__(self, eps=0.001, delta=0.01):
        self.w = math.ceil(math.e / eps)               # width  -> error <= eps * N
        self.d = math.ceil(math.log(1 / delta))        # depth  -> holds w.p. >= 1 - delta
        self.t = [[0] * self.w for _ in range(self.d)]

    def add(self, x, c=1):
        for r in range(self.d):
            self.t[r][h64(x, bytes([r])) % self.w] += c

    def estimate(self, x):                             # never under-counts
        return min(self.t[r][h64(x, bytes([r])) % self.w] for r in range(self.d))


class Trie:
    def __init__(self):
        self.root = {}

    def insert(self, word):
        node = self.root
        for ch in word:
            node = node.setdefault(ch, {})
        node["$"] = True

    def with_prefix(self, prefix):
        node = self.root
        for ch in prefix:
            if ch not in node:
                return []
            node = node[ch]
        out, stack = [], [(node, prefix)]
        while stack:
            n, s = stack.pop()
            for ch, child in n.items():
                if ch == "$":
                    out.append(s)
                else:
                    stack.append((child, s + ch))
        return sorted(out)


if __name__ == "__main__":
    hll = HyperLogLog(p=12)
    for i in range(1_000_000):
        hll.add(f"visitor-{i % 250_000}")              # 1M events, 250k distinct
    est = hll.count()
    print(f"HLL: true=250000 est={est} err={abs(est-250000)/250000:.2%} "
          f"(std error ~{1.04/math.sqrt(hll.m):.2%}; 2 sigma is normal) memory={hll.m} registers (~{hll.m*6/8/1024:.1f} KiB at 6 bits)")

    cms = CountMinSketch(eps=0.001, delta=0.01)
    for i in range(100_000):
        cms.add(f"cold-{i}")
    cms.add("hot", 50_000)
    print(f"CMS: width={cms.w} depth={cms.d} est(hot)={cms.estimate('hot')} true=50000 "
          f"est(cold-7)={cms.estimate('cold-7')} true=1  (overestimates only; bound is eps*N = 150)")

    t = Trie()
    for w in ["car", "card", "care", "cat", "dog"]:
        t.insert(w)
    print("Trie prefix 'car':", t.with_prefix("car"))
```

Output:

```text
HLL: true=250000 est=244579 err=2.17% (std error ~1.62%; 2 sigma is normal) memory=4096 registers (~3.0 KiB at 6 bits)
CMS: width=2719 depth=5 est(hot)=50035 true=50000 est(cold-7)=39 true=1  (overestimates only; bound is eps*N = 150)
Trie prefix 'car': ['car', 'card', 'care']
```

(HLL error is within the expected ~±2σ band; CMS never underestimates and its error is bounded by `ε·N` — here N≈150 k so ≤ 150.)

### 6.3 Merkle-tree anti-entropy

```python
"""Merkle tree anti-entropy: find differing keys between two replicas by descending only mismatched subtrees."""
import hashlib


def H(b):
    return hashlib.sha256(b).digest()


class MerkleTree:
    def __init__(self, items):                 # items: dict key -> value; sorted so replicas agree on layout
        self.keys = sorted(items)
        leaves = [H(f"{k}={items[k]}".encode()) for k in self.keys]
        self.levels = [leaves or [H(b"")]]
        while len(self.levels[-1]) > 1:
            lvl = self.levels[-1]
            if len(lvl) % 2:
                lvl = lvl + [lvl[-1]]          # duplicate last node when odd
            self.levels.append([H(lvl[i] + lvl[i + 1]) for i in range(0, len(lvl), 2)])

    @property
    def root(self):
        return self.levels[-1][0]


def diff(a: MerkleTree, b: MerkleTree):
    """Return (differing leaf indexes, number of hash comparisons). Assumes same key set/layout."""
    compared, bad = 0, []

    def walk(level, idx):
        nonlocal compared
        compared += 1
        if a.levels[level][idx] == b.levels[level][idx]:
            return                             # whole subtree identical -> skip it
        if level == 0:
            bad.append(idx)
            return
        for child in (2 * idx, 2 * idx + 1):
            if child < len(a.levels[level - 1]):
                walk(level - 1, child)

    walk(len(a.levels) - 1, 0)
    return bad, compared


if __name__ == "__main__":
    n = 1024
    replica_a = {f"key{i:04d}": f"v{i}" for i in range(n)}
    replica_b = dict(replica_a)
    replica_b["key0007"] = "STALE"
    replica_b["key0900"] = "STALE"
    ta, tb = MerkleTree(replica_a), MerkleTree(replica_b)
    print("roots equal?", ta.root == tb.root)
    bad, cmps = diff(ta, tb)
    print("differing keys:", [ta.keys[i] for i in bad])
    print(f"hash comparisons: {cmps} (vs {n} for a naive key-by-key scan)")
    assert ta.root == MerkleTree(replica_a).root
```

Output:

```text
roots equal? False
differing keys: ['key0007', 'key0900']
hash comparisons: 39 (vs 1024 for a naive key-by-key scan)
```

39 hash comparisons found 2 stale keys among 1 024 versus 1 024 comparisons for a naive scan; the advantage grows with size (`O(k log n)` vs `O(n)`).

## 7. Trade-offs & decision guide

| Need | Structure | Error type | Memory | Notes |
|---|---|---|---|---|
| "Have I seen X?" at huge scale | **Bloom** | False positives only | ~10 bits/key | No delete; protect DB from absent-key lookups |
| …and deletes needed | **Counting Bloom / Cuckoo** | FP | 3–4× Bloom / ~Bloom | Cuckoo insert can fail near full |
| Count distinct | **HyperLogLog** | ±0.8–2 % (both directions) | ~12 KB | Mergeable; no membership |
| Frequency / heavy hitters | **Count-Min Sketch** (+ heap) | Over-estimates ≤ εN | KBs–MBs | Accurate for heavy items only |
| Exact top-K, small-ish cardinality | Hash map + heap | None | O(distinct) | Use when memory fits |
| Ordered in-memory map, concurrent | **Skip list** | None (randomized perf) | ~1.3–2 pointers/node | vs balanced tree: simpler, lock-free friendly |
| Compare/sync big replicas | **Merkle tree** | None (hash collisions negligible) | O(leaves) | Cost: tree maintenance, granularity |
| Prefix search / longest prefix match | **Trie / radix** | None | Can be large | Compress; cache top-K per prefix |
| Percentiles | t-digest / HDR histogram | Small rank error | KBs | Mergeable |

**Decision rule:** if the *cost of a wrong answer* is a wasted lookup (Bloom, cache) or a ±1 % dashboard number (HLL), use a sketch. If the cost is money or correctness (billing counts, uniqueness constraints), use exact structures (maybe Bloom as a pre-filter in front of the exact check).

## 8. Common pitfalls & anti-patterns

- ❌ Using a Bloom filter as the **source of truth** (it only ever says "maybe present").
- ❌ Sizing it for n items then inserting 10 n → FP rate explodes (it degrades smoothly, then catastrophically). Track fill ratio; rebuild or use scalable Bloom.
- ❌ **Deleting** from a plain Bloom filter.
- ❌ Poor/correlated hash functions (e.g. same seed) → worse FP than theory. Use good 64-bit/128-bit hashes (Murmur3, xxHash, BLAKE) with double hashing.
- ❌ Expecting CMS to be accurate for **low-frequency** items; or forgetting the error scales with total count N.
- ❌ HLL for **intersections** or small exact counts (use exact set when n is small — Redis HLL switches to sparse encoding for that reason).
- ❌ Putting a Merkle tree over a constantly mutating dataset without batching/versioning.
- ❌ Unbounded-height or `p = 0.5` skip lists without a max level and random seed discipline; using `Random` shared across threads (contention).
- ⚠️ Memory blow-up in naive tries (Unicode, large alphabets).

## 9. Interview question bank

| # | Question | Level | Where it shows up | What a strong answer covers |
|---|---|---|---|---|
| 1 | What is a Bloom filter? Can it give false negatives? | Beginner | Caching, crawler | Bits + k hashes; FP only; no FN |
| 2 | How do you size a Bloom filter for 100 M items at 1 % FP? | Intermediate | Capacity planning | `m=−n ln p/(ln2)²` ≈ 958 M bits ≈ 120 MB; k≈7 |
| 3 | Why can't you delete from a Bloom filter? How do you fix it? | Intermediate | Follow-up | Shared bits; counting Bloom, cuckoo filter, rebuild |
| 4 | Where are Bloom filters used in LSM databases? | Intermediate | Cassandra/RocksDB | Per-SSTable filters avoid disk seeks; fp_chance trade-off |
| 5 | Use Bloom filters to stop cache penetration. | Intermediate | Caching | Pre-load valid keys; "no" ⇒ reject; maintenance on inserts; negative-cache alternative |
| 6 | How would you count unique visitors per day for 1 B events? | Intermediate | Analytics | HLL, 12 KB, 0.8 % error, merge per-shard/day; vs exact set cost |
| 7 | How does HyperLogLog work (intuition)? | Advanced | Deep dive | Leading zeros → 2^R, buckets, harmonic mean, error 1.04/√m |
| 8 | Find the Top-K trending items in a stream. | Intermediate | Top-K | CMS + min-heap, windowing, merge across shards, vs exact counting |
| 9 | Count-Min Sketch error guarantees? | Advanced | Deep dive | `w=e/ε`, `d=ln(1/δ)`, over-estimate only, εN bound |
| 10 | What's a skip list and why does Redis use it for sorted sets? | Intermediate | Leaderboard | Expected log n, range queries, simpler than balanced tree, rank via spans |
| 11 | How do Cassandra/Dynamo replicas find differences efficiently? | Intermediate | Replication | Merkle trees, hash descent, repair granularity |
| 12 | Merkle tree in Git/blockchain — what does it provide? | Intermediate | General | Tamper-evidence, `O(log n)` inclusion proofs, dedupe |
| 13 | Design autocomplete: data structure and scaling. | Intermediate | Typeahead | Trie + top-K per node, offline build, sharding by prefix, caching, update strategy |
| 14 | Trie vs hash map for prefix search? | Beginner | Typeahead | Prefix enumeration, memory, compressed radix |
| 15 | How would you check if a URL was crawled among 10 B URLs? | Intermediate | Crawler | Bloom (≈ 12 GB at 1 %) sharded + DB confirm; or exact with hash store; cost analysis |
| 16 | Compare Bloom, cuckoo and quotient filters. | Advanced | Deep dive | Deletes, space, locality, insertion failure |
| 17 | When would you NOT use a probabilistic structure? | Intermediate | Judgment | Money/uniqueness constraints; small n; need for enumeration |
| 18 | How do you merge sketches across data centres? | Advanced | Global analytics | HLL max, CMS add, Bloom OR; same params/hash seeds required |

## 10. Worked answers

### Q: Design the "has this URL been crawled?" check for 10 billion URLs.

**Model answer.**
1. **Exact baseline:** store a 8–16 byte hash per URL: 10 B × 8 B = **80 GB** (+ index overhead) — needs a distributed KV store and a network hop per check.
2. **Bloom filter:** at 1 % FP, 9.6 bits/URL ⇒ 10 B × 9.6 / 8 ≈ **12 GB** — fits in RAM on one big box or sharded across a few nodes (shard by URL hash so each shard's filter is ~1.5 GB across 8 nodes). At 0.1 % FP: 18 GB.
3. **Semantics:** "no" ⇒ definitely new → enqueue (correct). "yes" ⇒ *probably crawled*; with 1 % FP we'd **skip 1 % of genuinely new URLs** — usually acceptable for a crawler (they'll be found via other links) or we confirm "yes" against the exact store (only 1 % + true-positive traffic hits it).
4. **Operations:** the filter is **append-only** (URLs are only added), perfect fit; persist snapshots to disk/S3 and rebuild from the crawl log; for growth use **scalable Bloom filters** or partition by crawl epoch/domain.
5. **Complement:** URL canonicalisation first (normalise scheme/host/trailing slash/params) — dedupe quality depends on it far more than on FP rate; also SimHash for near-duplicate *content*.
6. **Failure mode:** an under-sized filter silently degrades — monitor fill ratio (bits set / m); alert past ~50 % (optimal fill).

**Follow-ups.** *What if the same URL must be recrawled periodically?* Use a *time-bucketed* filter (one per week; query the last few) or an exact store with last-crawled timestamp. *Can we do deletes?* Counting filter, but crawlers rarely need to.

### Q: How would you compute the top 100 hashtags per hour from 1 M events/second?

**Model answer.**
1. **Exact approach cost:** distinct hashtags may be tens of millions per hour → a hash map of counters per window is GBs, and must be merged across nodes: expensive but feasible; you must also shuffle by key.
2. **Sketch approach:** each ingestion node keeps a **CMS** (e.g. ε = 0.01 %, δ = 1 %: w ≈ 27 k, d = 5 ⇒ 136 k counters ≈ 0.5 MB) + a **min-heap of size K′ = 1 000** of candidate heavy hitters. On each event: increment CMS, `est = estimate(tag)`, update heap if `est` > heap min.
3. **Merge:** sketches with identical dimensions and hash seeds merge by **cell-wise addition**; candidate sets are unioned and re-queried against the merged CMS; take the top 100. Total error ≤ ε·N where N = hourly events (3.6 B × 0.01 % = 360,000 — a hashtag appearing fewer than ~360 k times may be confused; trending ones appear far more often).
4. **Windowing:** keep **1-minute sketches**, sum the last 60 for a sliding hour (CMS is additive; subtract is *not* safe for min-estimates unless you keep per-bucket sketches).
5. **Exactness pass (optional):** for the final ~1 000 candidates run an exact count over the logs (Lambda-style) to rank precisely.
6. **Pipeline:** Kafka partitions by hashtag hash → stream processors (Flink) → periodic top-K snapshots into Redis → API. See [top-K](../13-case-studies/30-top-k-trending.md).

**Follow-ups.** *Why overestimate only?* Collisions only add; min over rows picks the least-polluted cell. *Hot hashtag skews partition?* Pre-aggregate locally ("combiner") before the keyed shuffle.

### Q: Explain, with numbers, how Bloom filters make LSM reads fast, and what you'd tune.

**Model answer.** A leveled/size-tiered LSM may have S SSTables that could contain a key. Without filters, a point lookup for a key at most in one table costs up to S random disk reads (S ≈ 5–10 in size-tiered; ≈ number of levels in leveled). With a per-SSTable Bloom at FP = p: expected wasted reads for absent keys ≈ `S·p` ( = 0.1 for S=10, p=1 %). Memory: 9.6 bits/key. For a node with 2 B keys: 2 B × 9.6/8 ≈ **2.4 GB** of filters — significant! Tuning knobs: `bloom_filter_fp_chance` (Cassandra), `bits_per_key` (RocksDB: 10 ≈ 1 %), **partitioned/ribbon filters** (RocksDB) for less memory, skip filters on the **last level** for workloads where nearly every lookup hits (RocksDB `optimize_filters_for_hits`). Range scans can't use Bloom filters (prefix Bloom filters help); read-heavy "key-exists" workloads benefit most; write-heavy with few reads may use a higher p to save RAM.

**Follow-ups.** *Why not a B-tree?* Writes become random IO; LSM + Bloom is a write-optimized design that fixes the read side. *What when a compaction merges tables?* New filter built at compaction time.

## 11. Interviewer's perspective

- **What they probe:** do you know a toolbox beyond "put it in Redis"? Can you quote **sizes and error rates** and describe the failure mode (FP vs FN, over-estimate vs unbiased)?
- 🟢 **Green flags:** states "no false negatives" and the FP formula; sizes the filter; knows HLL is mergeable and ~12 KB; says CMS *over*counts; explains *why* Redis ZSET uses a skip list; links Merkle trees to anti-entropy; combines a Bloom filter *with* an exact store.
- 🔴 **Red flags:** claims Bloom filters can delete or never give wrong answers; uses HLL for money; proposes a trie for everything without memory discussion; cannot say what happens when the filter is overfull.
- **Typical follow-up chain:** *Check membership cheaply* → *How big?* → *What if it fills up?* → *Need deletes?* → *Distributed across nodes — how do you merge/shard?* → *What's the alternative exact design and its cost?*

## 12. Cheat sheet

- **Bloom:** no FN; `p≈(1−e^(−kn/m))^k`; `m=−n ln p/(ln 2)²`; `k=(m/n) ln 2`; **1 % ⇒ 9.6 bits/key, k=7**; no deletes (use counting/cuckoo).
- **HLL:** distinct count; `err≈1.04/√m`; Redis = 12 KB, 0.81 %; union = register-wise **max**.
- **CMS:** frequency; `w=e/ε`, `d=ln(1/δ)`; over-estimates ≤ εN; merge by **sum**; Top-K = CMS + heap.
- **Skip list:** expected O(log n); randomized levels; easy concurrency; Redis ZSET, memtables.
- **Merkle tree:** root compare, descend only on mismatch, **O(k log n)**; Dynamo/Cassandra repair, Git, blockchains.
- **Trie:** O(L) lookup, prefix queries; compress (radix) or cache top-K per node for autocomplete.
- **Bloom in front of cache/DB** blocks cache penetration; **Bloom per SSTable** speeds LSM reads.
- Sketches need identical parameters and hash seeds to merge across nodes.

## 13. Further reading

- Bloom, *Space/Time Trade-offs in Hash Coding with Allowable Errors* (CACM 1970) · [Cassandra Bloom filter docs](https://cassandra.apache.org/doc/latest/cassandra/managing/operating/bloom_filters.html)
- Flajolet et al., [*HyperLogLog: the analysis of a near-optimal cardinality estimation algorithm*](https://algo.inria.fr/flajolet/Publications/FlFuGaMe07.pdf) · Heule et al., [*HyperLogLog in Practice (HLL++)*](https://research.google/pubs/hyperloglog-in-practice-algorithmic-engineering-of-a-state-of-the-art-cardinality-estimation-algorithm/)
- Cormode & Muthukrishnan, [*An Improved Data Stream Summary: The Count-Min Sketch*](https://sites.google.com/site/countminsketch/)
- Pugh, [*Skip Lists: A Probabilistic Alternative to Balanced Trees*](https://15721.courses.cs.cmu.edu/spring2018/papers/08-oltpindexes1/pugh-skiplists-cacm1990.pdf)
- Chang et al., [*Bigtable*](https://research.google/pubs/bigtable-a-distributed-storage-system-for-structured-data/) · DeCandia et al., [*Dynamo*](https://www.allthingsdistributed.com/files/amazon-dynamo-sosp2007.pdf) · [Apache DataSketches](https://datasketches.apache.org/)
- [Redis HyperLogLog](https://redis.io/docs/latest/develop/data-types/probabilistic/hyperloglogs/) · [Redis sorted sets](https://redis.io/docs/latest/develop/data-types/sorted-sets/)
- Next: [Distributed locking & ID generation](05-distributed-locking-and-id-generation.md) · [Gossip, quorum, CRDT & CDC](06-gossip-quorum-crdt-and-cdc.md) · [Module index](README.md)
