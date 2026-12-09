# Design a Hash Map (LLD)

> **Difficulty:** Medium · **Frequently reported at:** Amazon, Google, Meta, Microsoft, Bloomberg (implementing `HashMap` is a perennial coding-round and OOD question; LeetCode "Design HashMap" #706 is the warm-up version) · **Time budget:** 45 min
> **Patterns used:** [Iterator](../04-behavioral-patterns/01-iterator.md) (fail-fast iteration), [Template Method](../04-behavioral-patterns/06-template-method.md) (`MutableMapping` mixins), [Strategy](../04-behavioral-patterns/03-strategy.md) (collision resolution), [Proxy](../03-structural-patterns/07-proxy.md)/Decorator-style synchronised wrappers · **Roadmap topic mapped:** [Roadmap → LLD map](../07-topic-mapping/01-roadmap-to-lld-map.md)

## 1. Problem statement & clarifying questions

> "Implement a hash map without using the language's built-in dict/map."

| Group | Question | Assumption |
|---|---|---|
| API | Which operations? | `put/get/remove/contains/size/iterate` — exposed via Python's `MutableMapping` protocol (`m[k]`, `del`, `in`, `len`, `for`) |
| Keys | Any hashable type? `None`? Custom objects? | Any object with consistent `__hash__`/`__eq__`; `None` allowed |
| Collisions | How to resolve? | **Separate chaining** (primary) + **open addressing** (comparison) |
| Growth | Fixed or dynamic capacity? | Dynamic: double when `size > 0.75 × capacity` |
| Complexity | Targets? | Average O(1) get/put/remove; amortised O(1) with resize |
| Ordering | Insertion order? | Not guaranteed (follow-up: `LinkedHashMap`) |
| Concurrency | Thread-safe? | Single-threaded core + **lock-striped** concurrent variant |
| Iteration | Modification during iteration? | Fail-fast (`RuntimeError`) |
| Memory | Shrink on delete? | Not required (mention) |

## 2. Requirements (functional / non-functional / out of scope)

**Functional**
1. `put(k, v)` inserts or overwrites; `get(k)` returns value or raises/returns default; `remove(k)`; `contains(k)`; `size()`.
2. Iterate keys/values/items.
3. Automatic resizing keeps the load factor bounded.
4. Handle `None` keys, equal-but-distinct key objects, and heavy collisions correctly.
5. A thread-safe variant with atomic compound operations (`put_if_absent`, `merge`).

**Non-functional**
- Average O(1) operations; worst case O(n) for pathological hashes (state mitigation: tree buckets).
- Memory O(n); load factor 0.75 for chaining, ≤ 0.5 for linear probing.
- Correctness verified by **differential testing** against the built-in `dict`.

**Out of scope**: weak references, persistence, shrinking, ordered maps, cryptographic hashing, true lock-free algorithms.

## 3. Actors & use cases

| Actor | Use cases |
|---|---|
| **Client code** | `put`, `get`, `remove`, iterate |
| **Concurrent clients** | Atomic `merge`/`put_if_absent` counters, caches |
| **Maintainer** | Tune load factor, capacity, hash spreading |

```mermaid
flowchart LR
    K[key] --> H["hash(key)"]
    H --> S["spread: h ^ (h >> 16)"]
    S --> I["index = h & (capacity - 1)"]
    I --> B["bucket i"]
    B --> C{"walk chain: hash equal and key equal?"}
    C -- yes --> R[return / update node]
    C -- no --> N[insert at head]
    N --> L{"size > 0.75 x capacity?"}
    L -- yes --> G["resize x2 and relink nodes"]
```

## 4. Core entities & relationships

```mermaid
classDiagram
    class MutableMapping {
        <<abc>>
        +__getitem__
        +__setitem__
        +__delitem__
        +__iter__
        +__len__
        +get()
        +pop()
        +items()
        +update()
    }
    class ChainedHashMap {
        -List buckets
        -int size
        -int mod
        +__setitem__() +_resize() +stats()
    }
    class OpenAddressingHashMap {
        -List keys
        -List vals
        +_probe(key)
        +_rehash()
    }
    class StripedHashMap {
        -List~ChainedHashMap~ segments
        -List~Lock~ locks
        +put() +get() +put_if_absent() +merge()
    }
    class Node {
        +hash
        +key
        +value
        +next
    }
    MutableMapping <|-- ChainedHashMap
    MutableMapping <|-- OpenAddressingHashMap
    ChainedHashMap "1" o-- "many" Node
    StripedHashMap "1" *-- "N" ChainedHashMap
```

| Class | Responsibility |
|---|---|
| `Node` | One entry in a bucket chain; caches the key's (spread) hash |
| `ChainedHashMap` | Buckets array, chaining, resizing, fail-fast iteration, stats |
| `OpenAddressingHashMap` | Same API with linear probing, tombstones, rehash |
| `StripedHashMap` | N segments, each with its own lock; atomic compound ops |
| `MutableMapping` (stdlib) | Supplies `get`, `pop`, `setdefault`, `update`, `items`, `__contains__`, `__eq__`… from the 5 abstract methods (Template Method) |

## 5. Design decisions & patterns

| Decision | Choice | Why | Rejected |
|---|---|---|---|
| Collision handling | **Separate chaining** (head insertion) | Simple, deletion trivial, performs gracefully beyond load 1.0; used by Java's `HashMap` | Open addressing as the main design (less forgiving to bad hashes and deletions) — implemented separately for comparison |
| Capacity | Power of two, `index = h & (cap-1)` | Bit-mask is faster than modulo; resizing = bit split | Prime sizes (good distribution, slower modulo) |
| Hash spreading | `h ^ (h >> 16)` | Brings high bits into the mask so keys that differ only in high bits don't collide | Using `hash()` directly |
| Resize | Double when `size > 0.75·cap`; reuse cached node hashes | Amortised O(1) inserts; no `hash()` recomputation | Resize every insert; fixed size |
| Node hash caching | Store `hash` in node; compare hash before `==` | Cheap rejection of non-matches (avoids expensive `__eq__`) | Always call `==` |
| API shape | Subclass `collections.abc.MutableMapping` | Implement 5 methods, get a complete mapping API (**[Template Method](../04-behavioral-patterns/06-template-method.md)**) | Hand-rolling each convenience method |
| Iteration | Generator + `mod` counter (**[Iterator](../04-behavioral-patterns/01-iterator.md)**, fail-fast) | Detects structural modification instead of silently skipping/duplicating | Snapshot copy (O(n) memory) or undefined behaviour |
| Concurrency | **Lock striping** (N segments × own lock) | Operations on different segments proceed in parallel; compound ops atomic per key | One global lock (simple, but serialises everything); fully lock-free (very hard) |
| Collision strategy as abstraction | Two separate classes sharing the mapping protocol (**[Strategy](../04-behavioral-patterns/03-strategy.md)**-like) | Clients choose chaining vs probing without code changes | Boolean flag in one class |

> 💡 **Interview tip:** state the *contract* first: if `a == b` then `hash(a) == hash(b)`; keys must be effectively immutable while stored. Most real-world hash-map bugs violate this.

## 6. Implementation (Python)

Save as `hash_map.py`, run `python3 hash_map.py`.

```python
"""HashMap from scratch - separate chaining + resize, open addressing, lock-striped concurrent map."""
from __future__ import annotations

import random
import threading
from collections.abc import MutableMapping
from typing import Any, Callable, Generic, Iterator, Optional, TypeVar

K = TypeVar("K")
V = TypeVar("V")


class _Node(Generic[K, V]):
    __slots__ = ("hash", "key", "value", "next")

    def __init__(self, h: int, key: K, value: V, nxt: Optional["_Node[K, V]"]):
        self.hash, self.key, self.value, self.next = h, key, value, nxt


def _spread(h: int) -> int:
    """Mix high bits into low bits (as Java's HashMap does) so power-of-two masking isn't weak."""
    return h ^ (h >> 16)


# =============================================================================
# 1) Separate chaining
# =============================================================================
class ChainedHashMap(MutableMapping, Generic[K, V]):
    INITIAL_CAPACITY = 8                     # always a power of two -> index = hash & (cap - 1)
    LOAD_FACTOR = 0.75

    def __init__(self, capacity: int = INITIAL_CAPACITY):
        cap = 1
        while cap < capacity:
            cap <<= 1
        self._buckets: list[Optional[_Node]] = [None] * cap
        self._size = 0
        self._mod = 0                         # modification counter -> fail-fast iterators
        self.resizes = 0

    # --- helpers ---
    def _find(self, key: K) -> Optional[_Node]:
        h = _spread(hash(key))
        node = self._buckets[h & (len(self._buckets) - 1)]
        while node:
            if node.hash == h and (node.key is key or node.key == key):   # compare hash first: cheap reject
                return node
            node = node.next
        return None

    def _resize(self) -> None:
        old = self._buckets
        self._buckets = [None] * (len(old) * 2)
        mask = len(self._buckets) - 1
        for head in old:                                     # rehash using the cached hash: no recomputation
            node = head
            while node:
                nxt = node.next
                i = node.hash & mask
                node.next = self._buckets[i]
                self._buckets[i] = node
                node = nxt
        self.resizes += 1

    # --- MutableMapping API ---
    def __getitem__(self, key: K) -> V:
        node = self._find(key)
        if node is None:
            raise KeyError(key)
        return node.value

    def __setitem__(self, key: K, value: V) -> None:
        node = self._find(key)
        if node:
            node.value = value                               # update in place (not a structural change)
            return
        h = _spread(hash(key))
        i = h & (len(self._buckets) - 1)
        self._buckets[i] = _Node(h, key, value, self._buckets[i])   # insert at head: O(1)
        self._size += 1
        self._mod += 1
        if self._size > len(self._buckets) * self.LOAD_FACTOR:
            self._resize()

    def __delitem__(self, key: K) -> None:
        h = _spread(hash(key))
        i = h & (len(self._buckets) - 1)
        prev, node = None, self._buckets[i]
        while node:
            if node.hash == h and (node.key is key or node.key == key):
                if prev:
                    prev.next = node.next
                else:
                    self._buckets[i] = node.next
                self._size -= 1
                self._mod += 1
                return
            prev, node = node, node.next
        raise KeyError(key)

    def __len__(self) -> int:
        return self._size

    def __iter__(self) -> Iterator[K]:
        expected = self._mod
        for head in self._buckets:
            node = head
            while node:
                if self._mod != expected:
                    raise RuntimeError("map changed during iteration")
                yield node.key
                node = node.next

    def stats(self) -> dict:
        chains = []
        for head in self._buckets:
            n, node = 0, head
            while node:
                n, node = n + 1, node.next
            chains.append(n)
        return {"size": self._size, "capacity": len(self._buckets), "max_chain": max(chains),
                "load": round(self._size / len(self._buckets), 2), "resizes": self.resizes}


# =============================================================================
# 2) Open addressing (linear probing + tombstones)
# =============================================================================
_EMPTY, _TOMB = object(), object()


class OpenAddressingHashMap(MutableMapping, Generic[K, V]):
    MAX_LOAD = 0.5                            # probing degrades fast above ~0.7; keep it low

    def __init__(self, capacity: int = 8):
        self._cap = capacity
        self._keys: list[Any] = [_EMPTY] * capacity
        self._vals: list[Any] = [None] * capacity
        self._size = 0                        # live entries
        self._used = 0                        # live + tombstones (drives resizing)

    def _probe(self, key: K) -> tuple[int, int]:
        """Return (index_of_key or -1, first_free_slot_for_insert)."""
        i, first_free = _spread(hash(key)) % self._cap, -1
        for _ in range(self._cap):
            k = self._keys[i]
            if k is _EMPTY:
                return -1, (first_free if first_free >= 0 else i)
            if k is _TOMB:
                if first_free < 0:
                    first_free = i
            elif k is key or k == key:
                return i, -1
            i = (i + 1) % self._cap
        return -1, first_free

    def __getitem__(self, key):
        i, _ = self._probe(key)
        if i < 0:
            raise KeyError(key)
        return self._vals[i]

    def __setitem__(self, key, value):
        i, free = self._probe(key)
        if i >= 0:
            self._vals[i] = value
            return
        if self._keys[free] is _EMPTY:
            self._used += 1
        self._keys[free], self._vals[free] = key, value
        self._size += 1
        if self._used > self._cap * self.MAX_LOAD:
            self._rehash(self._cap * 2)

    def __delitem__(self, key):
        i, _ = self._probe(key)
        if i < 0:
            raise KeyError(key)
        self._keys[i], self._vals[i] = _TOMB, None        # tombstone keeps later probe chains intact
        self._size -= 1

    def _rehash(self, new_cap: int) -> None:
        items = [(k, v) for k, v in zip(self._keys, self._vals) if k is not _EMPTY and k is not _TOMB]
        self._cap, self._keys, self._vals = new_cap, [_EMPTY] * new_cap, [None] * new_cap
        self._size = self._used = 0
        for k, v in items:
            self[k] = v

    def __len__(self): return self._size

    def __iter__(self):
        for k in list(self._keys):
            if k is not _EMPTY and k is not _TOMB:
                yield k


# =============================================================================
# 3) Thread-safe variants
# =============================================================================
class StripedHashMap(Generic[K, V]):
    """Concurrent map: N independent segments, each guarded by its own lock (lock striping)."""
    def __init__(self, stripes: int = 16):
        self._segs = [ChainedHashMap() for _ in range(stripes)]
        self._locks = [threading.Lock() for _ in range(stripes)]

    def _s(self, key: K) -> int:
        return _spread(hash(key)) % len(self._segs)

    def get(self, key: K, default=None):
        i = self._s(key)
        with self._locks[i]:
            return self._segs[i].get(key, default)

    def put(self, key: K, value: V) -> None:
        i = self._s(key)
        with self._locks[i]:
            self._segs[i][key] = value

    def put_if_absent(self, key: K, value: V) -> V:
        i = self._s(key)
        with self._locks[i]:                               # atomic check-then-act
            return self._segs[i].setdefault(key, value)

    def merge(self, key: K, value: V, fn: Callable[[V, V], V]) -> V:
        i = self._s(key)
        with self._locks[i]:                               # atomic read-modify-write
            seg = self._segs[i]
            seg[key] = fn(seg[key], value) if key in seg else value
            return seg[key]

    def size(self) -> int:
        for lock in self._locks:                           # fixed order => no deadlock between size() calls
            lock.acquire()
        try:
            return sum(len(s) for s in self._segs)
        finally:
            for lock in reversed(self._locks):
                lock.release()


class BadKey:
    """All instances collide on purpose."""
    def __init__(self, n): self.n = n
    def __hash__(self): return 42
    def __eq__(self, o): return isinstance(o, BadKey) and o.n == self.n


if __name__ == "__main__":
    m: ChainedHashMap = ChainedHashMap()
    m["apple"], m["banana"], m["cherry"] = 1, 2, 3
    m["apple"] = 10                                        # overwrite
    m[None] = "none-key"                                   # None is a legal key here
    print("get:", m["apple"], m.get("zzz", "default"), m[None], "| len:", len(m), "| in:", "banana" in m)
    del m["banana"]
    print("after delete ->", sorted(map(str, m.keys())))

    big: ChainedHashMap = ChainedHashMap()
    for i in range(1000):
        big[i] = i                                         # int hashes are deterministic across runs
    print("1000 sequential int keys ->", big.stats())

    patterned: ChainedHashMap = ChainedHashMap()
    for i in range(1000):
        patterned[i * 64] = i                              # multiples of 64 all land in few buckets after masking
    print("1000 keys that are multiples of 64 ->", patterned.stats())

    bad: ChainedHashMap = ChainedHashMap()
    for i in range(200):
        bad[BadKey(i)] = i
    print("200 colliding keys -> max chain:", bad.stats()["max_chain"], "(O(n) lookups; Java treeifies at 8)")

    try:
        for k in big:
            big[k + 100_000] = 0                           # structural change while iterating
    except RuntimeError as e:
        print("fail-fast iterator:", e)

    # differential test against Python's dict
    for cls in (ChainedHashMap, OpenAddressingHashMap):
        rng, ref, mine = random.Random(7), {}, cls()
        for _ in range(20_000):
            k = rng.randrange(500)
            op = rng.random()
            if op < 0.5:
                ref[k] = mine_v = rng.random(); mine[k] = mine_v
            elif op < 0.8:
                ref.pop(k, None); mine.pop(k, None)
            else:
                assert ref.get(k) == mine.get(k)
        assert dict(mine.items()) == ref and len(mine) == len(ref)
        print(f"{cls.__name__}: 20,000 random ops match dict (final size {len(ref)})")

    # concurrency: 8 threads x 5,000 merges onto 100 shared counters (atomic read-modify-write)
    sm: StripedHashMap = StripedHashMap(stripes=16)
    def worker():
        for i in range(5000):
            sm.merge(f"ctr{i % 100}", 1, lambda a, b: a + b)
    ts = [threading.Thread(target=worker) for _ in range(8)]
    [t.start() for t in ts]; [t.join() for t in ts]
    total = sum(sm.get(f"ctr{i}") for i in range(100))
    print(f"striped map: {sm.size()} keys, total count = {total} (expected {8 * 5000})")

    first = [None] * 20
    def racer(i): first[i] = sm.put_if_absent("leader", i)
    ts = [threading.Thread(target=racer, args=(i,)) for i in range(20)]
    [t.start() for t in ts]; [t.join() for t in ts]
    print("put_if_absent race: all 20 threads agree on the same winner ->", len(set(first)) == 1)
```

**Demo output (real run):**

```text
get: 10 default none-key | len: 4 | in: True
after delete -> ['None', 'apple', 'cherry']
1000 sequential int keys -> {'size': 1000, 'capacity': 2048, 'max_chain': 1, 'load': 0.49, 'resizes': 8}
1000 keys that are multiples of 64 -> {'size': 1000, 'capacity': 2048, 'max_chain': 32, 'load': 0.49, 'resizes': 8}
200 colliding keys -> max chain: 200 (O(n) lookups; Java treeifies at 8)
fail-fast iterator: map changed during iteration
ChainedHashMap: 20,000 random ops match dict (final size 310)
OpenAddressingHashMap: 20,000 random ops match dict (final size 310)
striped map: 100 keys, total count = 40000 (expected 40000)
put_if_absent race: all 20 threads agree on the same winner -> True
```

Notes: sequential integer keys spread perfectly (max chain 1) and resize 8 times from 8 → 2048 buckets (capacity doubles when size exceeds 0.75 × capacity). Keys that are multiples of 64 land in only 32 buckets (the low 6 bits are zero and the spread step doesn't help), producing chains of 32 — the reason **hash quality matters** and why some implementations use primes or stronger mixers. Deliberately colliding keys give a single chain of length 200 (O(n) lookup — Java 8 converts such buckets to balanced trees). The differential test shows both maps agree with `dict` across 20 000 random operations, and the striped map's atomic `merge` produced the exact total of 40 000 across 8 threads. (String hashes are randomised per process in Python, so the demo uses integer keys to keep the output reproducible.)

## 7. Concurrency & consistency considerations

- **The plain maps are not thread-safe.** Two concurrent `put`s can corrupt a chain (lost node on head insertion) or race with `_resize`, and an unsynchronised "`get` then `put`" counter loses updates. Document it; the standard library's `dict` is only atomic per bytecode-level operation under the GIL, never for compound operations.
- **Coarse lock.** Wrapping every method in one `RLock` is correct and simple — but serialises all readers/writers (a [Proxy](../03-structural-patterns/07-proxy.md)/decorator over the map).
- **Lock striping.** Keys hash to one of N segments; each segment has its own lock, so threads touching different segments don't contend. This is how Java 7's `ConcurrentHashMap` worked (segments); Java 8+ uses per-bin CAS/synchronised heads instead. Trade-offs: `size()` needs all locks (acquire in a fixed order → no deadlock) or becomes approximate; resize is per segment (no global stop-the-world).
- **Atomic compound operations.** `put_if_absent` and `merge` run entirely inside the segment lock, so they are linearizable per key. Exposing only `get` + `put` forces callers into check-then-act races.
- **Read-write locks / lock-free reads.** Read-mostly workloads can use copy-on-write buckets or versioned nodes so readers take no locks; hard to get right (memory model, visibility). See [concurrency fundamentals](../05-concurrency/01-concurrency-fundamentals.md) and [thread-safe cache with TTL / concurrent hashmap](../05-concurrency/03-concurrency-problems.md).
- **Fail-fast iteration** is best-effort detection, not a thread-safety mechanism.
- **Resize cost under concurrency.** A resize is O(n) while holding the lock → tail-latency spike. Incremental resizing (move a few buckets per operation) smooths it (Redis dict does this; see [Redis internals](../../HLD/06-caching/04-redis-and-distributed-caching.md)).

## 8. Extensibility — "what if the interviewer adds…"

| Follow-up | How the design absorbs it |
|---|---|
| **LRU / insertion-ordered map** | Add a doubly linked list through nodes (`before`/`after`) — `LinkedHashMap`; LRU = move node to tail on access, evict head. See [LRU cache](./13-lru-cache.md). |
| **Treeify long chains** | When a chain exceeds 8 and capacity ≥ 64, replace it with a balanced tree (needs comparable keys or a tie-breaker). Converts worst case O(n) → O(log n). |
| **Incremental resize** | Keep `old` and `new` tables; each op migrates k buckets; lookups check both. Avoids long pauses. |
| **Shrink on delete** | Halve capacity when `size < 0.25 × cap` with hysteresis to avoid thrashing. |
| **Different hash functions / DoS resistance** | Inject a `Hasher` strategy (SipHash with random seed). Python randomises string hashes for this reason. |
| **TTL / expiry** | Node gets `expires_at`; lazy deletion on access + background sweeper ([cache eviction](../../HLD/06-caching/03-eviction-and-invalidation.md)). |
| **Persistence / snapshots** | Iterate under a consistent snapshot (copy-on-write or `version` check) and serialise. |
| **Typed/generic API** | Already `Generic[K, V]`; add `TypedDict`-like wrappers. |
| **Distributed hash map** | Replace buckets by nodes on a ring: [consistent hashing](../../HLD/05-databases/04-sharding-and-partitioning.md) and [distributed KV store](../../HLD/13-case-studies/04-distributed-key-value-store.md). |

## 9. Testing approach

| # | Test | Expected |
|---|---|---|
| 1 | Insert/get/overwrite/delete basics | Size and values consistent; overwrite doesn't change size |
| 2 | Missing key | `KeyError` (or default with `get`) |
| 3 | `None` key; equal-but-distinct keys (`"a"+"b"` vs `"ab"`) | Same entry |
| 4 | Force collisions (`BadKey`) | Correct results; chain length = n |
| 5 | Resize boundary at exactly 0.75 × capacity | Resize triggers once; all keys retrievable afterwards |
| 6 | Delete head/middle/tail of a chain | Chain integrity preserved |
| 7 | Open addressing: delete then lookup a key that probed past it | Found (tombstone) |
| 8 | Fail-fast iteration | `RuntimeError` on structural change; value updates allowed |
| 9 | **Differential/property test** vs `dict` (random ops, 20k) | Always equal |
| 10 | 8 threads `merge` on shared counters | Exact totals |
| 11 | Mutable key mutated after insert | Documented undefined behaviour (can't find the entry) |

```python
def test_tombstone_keeps_probe_chain():
    m = OpenAddressingHashMap(capacity=8)
    a, b = BadKey(1), BadKey(2)          # same hash -> b probes past a
    m[a], m[b] = "A", "B"
    del m[a]
    assert m[b] == "B"                   # without a tombstone, lookup of b would stop at a's empty slot
```

## 10. Interview Q&A

**1. How does a hash map achieve O(1)?**
Hash the key to an index in an array; with a good hash and bounded load factor chains stay short (expected constant length), so lookup/insert/delete are O(1) average. Worst case O(n) when all keys collide.

**2. Chaining vs open addressing?**
Chaining: simple deletes, tolerates load > 1, extra pointers/allocations and poor cache locality. Open addressing: contiguous memory (cache-friendly), no per-entry nodes, but needs tombstones for deletes, clusters under linear probing, and requires load ≤ ~0.5–0.7. Python's `dict` uses open addressing with a compact layout; Java's `HashMap` uses chaining (trees for long chains).

**3. Why a load factor of 0.75?**
A time/space compromise: lower → more memory, fewer collisions; higher → less memory, longer chains. For chaining with a uniform hash, expected chain length equals the load factor, so 0.75 keeps lookups ~1–2 steps.

**4. How does resizing work and what's its cost?**
Allocate 2× buckets and relink each node using its cached hash (new index = old index or old index + oldCap — one extra bit). O(n) per resize but amortised O(1) per insert since capacities double (total work < 2n).

**5. Why power-of-two capacity and spreading?**
`& (cap-1)` is cheaper than `%`. But it only uses low bits, so hashes differing in high bits collide; `h ^ (h >> 16)` mixes high bits down.

**6. What are the `hashCode`/`equals` contracts?**
Equal keys must have equal hashes; hash must be stable while the key is in the map. If you mutate a key's fields used in hashing, the entry becomes unreachable (lives in the wrong bucket).

**7. How would you make it thread-safe?**
Options: global lock (simple), lock striping (per-segment), per-bucket CAS (Java 8 `ConcurrentHashMap`), or copy-on-write for read-heavy. Provide atomic compound ops (`putIfAbsent`, `compute`, `merge`) — otherwise check-then-act races remain.

**8. What does fail-fast iteration do and why?**
It records a modification counter; if it changes during iteration, the iterator throws. It prevents undefined results (skipped/duplicated entries) but is only best-effort for concurrency.

**9. How would you defend against hash-flooding DoS?**
Randomised/seeded hash functions (SipHash), tree bins for long chains, and request-level limits. Python randomises `str`/`bytes` hashes per process.

**10. How do you delete in open addressing without breaking lookups?**
Mark the slot as a tombstone (deleted but not empty) so probe sequences continue past it; reuse tombstones on insert; count them toward the load for resizing; purge at rehash. Alternative: backward-shift deletion for linear probing.

**11. How would you implement `LinkedHashMap`/LRU on top?**
Thread a doubly linked list through the nodes; on `get` move the node to the tail; evict from the head when over capacity. All operations stay O(1). See [LRU cache](./13-lru-cache.md).

**12. How would you test it?**
Unit tests for edge cases (collisions, resize boundaries, deletion positions), and a differential/property test against the built-in `dict` with random operation sequences and seeds, plus concurrency stress tests for the thread-safe variant.

## 11. Common mistakes / red flags

- ❌ Using `hash(key) % capacity` with negative hashes (negative index in some languages) — or forgetting to mask.
- ❌ Not storing/comparing both hash and key (comparing only hashes produces wrong results on collisions).
- ❌ Forgetting to rehash existing entries after growing (using the old index).
- ❌ Never resizing (long chains) or resizing on every insert.
- ❌ Deleting in open addressing by setting the slot empty (breaks probe chains).
- ❌ Unsynchronised compound operations in a "thread-safe" map; or taking multiple locks in inconsistent order (deadlock).
- ❌ Ignoring `None`/duplicate-key/overwrite semantics (size incremented on overwrite).
- ⚠️ Claiming O(1) worst case — it is average-case (amortised) O(1).

## 12. Level calibration

| Level | Looks like |
|---|---|
| **Mid** | Array of buckets with linked lists, `put/get/remove`, fixed capacity or naive resize; correct overwrites and collisions. |
| **Senior** | Dynamic resizing with amortised analysis, hash spreading/power-of-two reasoning, cached hashes, `equals/hashCode` contract, fail-fast iterator, open-addressing trade-offs with tombstones, differential testing, lock striping with atomic compound operations. |
| **Staff** | Treeified bins, incremental resize, DoS resistance, memory layout/cache-line considerations, lock-free or read-optimised designs, extension to `LinkedHashMap`/TTL caches and to distributed consistent-hashing maps with rebalancing. |

## Sources

- Problem list: [ashishps1/awesome-low-level-design](https://github.com/ashishps1/awesome-low-level-design) (paraphrased; design and code are original).
- Background on hash tables in interviews: [donnemartin/system-design-primer](https://github.com/donnemartin/system-design-primer) (hash table section).
- Implementation references: [OpenJDK `HashMap` source](https://github.com/openjdk/jdk/blob/master/src/java.base/share/classes/java/util/HashMap.java) and [CPython `dict` internals notes](https://github.com/python/cpython/blob/main/Objects/dictobject.c).
- Related: [LRU cache](./13-lru-cache.md), [Concurrency problems](../05-concurrency/03-concurrency-problems.md), [Iterator](../04-behavioral-patterns/01-iterator.md).
