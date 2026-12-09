# Design an LRU Cache (LLD)

> **Difficulty:** Easy → Medium (grows with follow-ups) · **Frequently reported at:** Amazon, Meta, Google, Microsoft (LeetCode #146 is among the most-asked questions ever) · **Time budget:** 45 min
> **Patterns used:** [Strategy](../04-behavioral-patterns/03-strategy.md) (eviction policy), [Proxy](../03-structural-patterns/07-proxy.md) / [Decorator](../03-structural-patterns/04-decorator.md) (thread-safety, TTL layers), [Iterator](../04-behavioral-patterns/01-iterator.md)
> **Roadmap topic mapped:** Caching → eviction · see [roadmap → LLD map](../07-topic-mapping/01-roadmap-to-lld-map.md) · **HLD companion:** [Distributed Cache](../../HLD/13-case-studies/05-distributed-cache.md), [Eviction & invalidation](../../HLD/06-caching/03-eviction-and-invalidation.md)

## 1. Problem statement & clarifying questions

Design an in-memory cache with a **fixed capacity**. When it is full and a new entry arrives, evict the **least recently used** entry. `get` and `put` must be **O(1)**.

**Questions to ask the interviewer**

| Question | Why it matters | Assumed answer |
|---|---|---|
| Is this single-threaded or shared by many threads? | Decides locking strategy | Start single-threaded, then make thread-safe |
| Does a read count as a "use"? | Reads must reorder the structure | Yes, `get` refreshes recency |
| Do updates to an existing key refresh recency? | Subtle correctness point | Yes |
| Generic keys/values? Max capacity? | API shape, memory | Hashable keys, any value, capacity ≥ 1 |
| Need TTL / expiry? | Adds a clock and cleanup | Follow-up |
| Other eviction policies (LFU, FIFO)? | Drives the Strategy abstraction | Follow-up |
| What does `get` of a missing key return? | API contract | `None` / caller-supplied default |

## 2. Requirements

**Functional**
- `get(key)` → value or miss; marks key most-recently-used (MRU).
- `put(key, value)` → insert/update; if full, evict the LRU key first.
- `delete(key)`; `len(cache)`.
- *(Extension)* per-entry TTL, pluggable eviction (LRU / LFU / FIFO), hit/miss statistics, single-flight loading.

**Non-functional**
- **O(1)** `get`/`put`/`delete`; O(capacity) memory.
- Thread-safe version with no lost updates and an always-consistent index (map and recency structure agree).
- Testable time (inject a clock).

**Out of scope:** persistence, distribution/sharding (see the [HLD distributed cache](../../HLD/13-case-studies/05-distributed-cache.md)), memory-size-based eviction (count-based here).

## 3. Actors & use cases

| Actor | Use cases |
|---|---|
| Application code | `get`, `put`, `delete`, `get_or_load` (cache-aside) |
| Operator / monitoring | read `stats` (hit ratio, evictions), tune capacity |
| Background janitor (optional) | `purge_expired()` to reclaim TTL-dead entries |

## 4. Core entities & relationships

```mermaid
classDiagram
    class LRUCache {
        -int capacity
        -dict map
        -DoublyLinkedList list
        +get(key) Value
        +put(key, value)
        +delete(key) bool
    }
    class DoublyLinkedList {
        -Node head
        -Node tail
        +add_front(node)
        +remove(node)
        +move_to_front(node)
        +pop_back() Node
    }
    class Node {
        +key
        +value
        +prev
        +next
    }
    class Cache {
        -dict data
        -RLock lock
        -CacheStats stats
        +get(key) Value
        +put(key, value, ttl)
        +get_or_load(key, loader) Value
        +purge_expired() int
    }
    class EvictionPolicy {
        <<interface>>
        +on_insert(key)
        +on_access(key)
        +on_remove(key)
        +victim() Key
    }
    class LRUPolicy
    class LFUPolicy
    class FIFOPolicy
    LRUCache --> DoublyLinkedList
    DoublyLinkedList o-- Node
    Cache --> EvictionPolicy : delegates ordering
    EvictionPolicy <|.. LRUPolicy
    EvictionPolicy <|.. LFUPolicy
    EvictionPolicy <|.. FIFOPolicy
    LRUPolicy --> DoublyLinkedList
```

**Responsibilities (SRP)**
- `DoublyLinkedList` – O(1) splice operations only; knows nothing about keys or capacity.
- `LRUCache` – the classic answer: map + list + capacity rule.
- `EvictionPolicy` – decides *who dies*; sees only keys, never values.
- `Cache` – storage, TTL, locking, stats; asks the policy for a victim.

## 5. Design decisions & patterns

**The data-structure insight.** You need two things in O(1): *find an entry by key* and *reorder/remove by recency*. A hash map gives the first; a **doubly linked list** gives the second (given a node pointer, unlinking is O(1) because you hold both neighbours). The map stores `key → node`, so a hit costs: dict lookup + unlink + relink at head.

| Alternative | Why rejected |
|---|---|
| Array/list ordered by recency | Move-to-front is O(n) |
| Singly linked list | Removing a node needs its predecessor → O(n) |
| Map + timestamp, scan for min on evict | Evict is O(n) |
| `OrderedDict` (Python) | Perfectly fine in production (`move_to_end`, `popitem(last=False)`); **interviewers usually ban it** because it hides the idea. Mention it as the "real world" answer |

| Pattern | Where | Why |
|---|---|---|
| [**Strategy**](../04-behavioral-patterns/03-strategy.md) | `EvictionPolicy` (LRU/LFU/FIFO) | Eviction order is the part that varies; storage, TTL and locking don't |
| [**Proxy / Decorator**](../03-structural-patterns/07-proxy.md) | Lock + TTL wrapped around the policy | Cross-cutting concerns layered without touching the core structure |
| **Sentinel nodes** (idiom) | head/tail dummy nodes | Removes every `if node is None` edge case in link/unlink |
| **Injected clock** (DI) | `clock=` parameter | Deterministic TTL tests, no `sleep` |

**Why policies track only keys.** The cache owns the values dict; the policy owns ordering metadata. That keeps policies tiny, reusable and unit-testable in isolation.

**LFU in O(1)** (follow-up): keep `key → freq` and `freq → OrderedDict(keys)` plus a `min_freq` pointer. On access move the key from bucket *f* to *f+1*; if bucket *f* empties and `min_freq == f`, bump `min_freq`. A new key resets `min_freq = 1`. Ties inside a bucket break by LRU (oldest first). **Caveat:** pure LFU never forgets old popularity — add ageing/decay in real systems (e.g. TinyLFU, Redis's decaying LFU counter).

**TTL.** Lazy expiry on `get` (cheap, exact) plus an optional janitor that calls `purge_expired()`. On a full `put`, purge dead entries *before* evicting a live one.

## 6. Implementation (Python)

One file; run with `python3 lru_cache.py`.

```python
"""LRU cache LLD: classic O(1) LRU, pluggable eviction (LRU/LFU/FIFO), TTL, thread safety."""
from __future__ import annotations

import threading
import time
from abc import ABC, abstractmethod
from collections import OrderedDict, defaultdict
from dataclasses import dataclass
from typing import Any, Callable, Generic, Hashable, Optional, TypeVar

K = TypeVar("K", bound=Hashable)
V = TypeVar("V")


# --------------------------------------------------------------------------
# 1. The interview classic: HashMap + doubly linked list, all ops O(1)
# --------------------------------------------------------------------------
class _Node:
    __slots__ = ("key", "value", "prev", "next")

    def __init__(self, key: Any = None, value: Any = None) -> None:
        self.key, self.value = key, value
        self.prev: Optional[_Node] = None
        self.next: Optional[_Node] = None


class DoublyLinkedList:
    """Head side = most recently used, tail side = least recently used."""

    def __init__(self) -> None:
        self._head, self._tail = _Node(), _Node()  # sentinels remove edge cases
        self._head.next, self._tail.prev = self._tail, self._head

    def add_front(self, node: _Node) -> None:
        node.prev, node.next = self._head, self._head.next
        self._head.next.prev = node  # type: ignore[union-attr]
        self._head.next = node

    def remove(self, node: _Node) -> None:
        node.prev.next, node.next.prev = node.next, node.prev  # type: ignore[union-attr]
        node.prev = node.next = None

    def move_to_front(self, node: _Node) -> None:
        self.remove(node)
        self.add_front(node)

    def pop_back(self) -> Optional[_Node]:
        node = self._tail.prev
        if node is self._head:
            return None
        self.remove(node)  # type: ignore[arg-type]
        return node


class LRUCache(Generic[K, V]):
    """Not thread-safe. get/put/delete are O(1) time, O(capacity) space."""

    def __init__(self, capacity: int) -> None:
        if capacity <= 0:
            raise ValueError("capacity must be > 0")
        self.capacity = capacity
        self._map: dict[K, _Node] = {}
        self._list = DoublyLinkedList()

    def get(self, key: K, default: Optional[V] = None) -> Optional[V]:
        node = self._map.get(key)
        if node is None:
            return default
        self._list.move_to_front(node)  # a read is a "use"
        return node.value

    def put(self, key: K, value: V) -> None:
        node = self._map.get(key)
        if node is not None:  # update in place, refresh recency
            node.value = value
            self._list.move_to_front(node)
            return
        if len(self._map) >= self.capacity:  # evict LRU *before* inserting
            victim = self._list.pop_back()
            del self._map[victim.key]  # type: ignore[union-attr]
        node = _Node(key, value)
        self._map[key] = node
        self._list.add_front(node)

    def delete(self, key: K) -> bool:
        node = self._map.pop(key, None)
        if node is None:
            return False
        self._list.remove(node)
        return True

    def __len__(self) -> int:
        return len(self._map)

    def keys_mru_to_lru(self) -> list[K]:
        out, n = [], self._list._head.next
        while n is not self._list._tail:
            out.append(n.key)  # type: ignore[union-attr]
            n = n.next  # type: ignore[union-attr]
        return out


# --------------------------------------------------------------------------
# 2. Pluggable eviction: Strategy pattern. Policies only track *keys*.
# --------------------------------------------------------------------------
class EvictionPolicy(ABC, Generic[K]):
    @abstractmethod
    def on_insert(self, key: K) -> None: ...
    @abstractmethod
    def on_access(self, key: K) -> None: ...
    @abstractmethod
    def on_remove(self, key: K) -> None: ...
    @abstractmethod
    def victim(self) -> K: ...


class LRUPolicy(EvictionPolicy[K]):
    def __init__(self) -> None:
        self._nodes: dict[K, _Node] = {}
        self._list = DoublyLinkedList()

    def on_insert(self, key: K) -> None:
        node = _Node(key)
        self._nodes[key] = node
        self._list.add_front(node)

    def on_access(self, key: K) -> None:
        self._list.move_to_front(self._nodes[key])

    def on_remove(self, key: K) -> None:
        self._list.remove(self._nodes.pop(key))

    def victim(self) -> K:
        return self._list._tail.prev.key  # type: ignore[union-attr]


class FIFOPolicy(EvictionPolicy[K]):
    def __init__(self) -> None:
        self._order: OrderedDict[K, None] = OrderedDict()

    def on_insert(self, key: K) -> None:
        self._order[key] = None

    def on_access(self, key: K) -> None:
        pass  # reads never change FIFO order

    def on_remove(self, key: K) -> None:
        del self._order[key]

    def victim(self) -> K:
        return next(iter(self._order))


class LFUPolicy(EvictionPolicy[K]):
    """O(1) LFU: freq -> OrderedDict of keys (oldest first) + min_freq pointer.
    Ties on frequency are broken by LRU within that frequency bucket."""

    def __init__(self) -> None:
        self._freq: dict[K, int] = {}
        self._buckets: defaultdict[int, OrderedDict[K, None]] = defaultdict(OrderedDict)
        self._min = 0

    def on_insert(self, key: K) -> None:
        self._freq[key] = 1
        self._buckets[1][key] = None
        self._min = 1  # a brand-new key always has the lowest frequency

    def on_access(self, key: K) -> None:
        f = self._freq[key]
        del self._buckets[f][key]
        if not self._buckets[f]:
            del self._buckets[f]
            if self._min == f:
                self._min = f + 1
        self._freq[key] = f + 1
        self._buckets[f + 1][key] = None

    def on_remove(self, key: K) -> None:
        f = self._freq.pop(key)
        del self._buckets[f][key]
        if not self._buckets[f]:
            del self._buckets[f]
            if self._min == f and self._freq:
                self._min = min(self._buckets)  # rare path (explicit delete/expiry)

    def victim(self) -> K:
        return next(iter(self._buckets[self._min]))


# --------------------------------------------------------------------------
# 3. Full cache: policy + TTL + lock + stats + single-flight loader
# --------------------------------------------------------------------------
@dataclass
class CacheStats:
    hits: int = 0
    misses: int = 0
    evictions: int = 0
    expirations: int = 0

    @property
    def hit_ratio(self) -> float:
        total = self.hits + self.misses
        return self.hits / total if total else 0.0


class Cache(Generic[K, V]):
    def __init__(self, capacity: int, policy: EvictionPolicy[K],
                 default_ttl: Optional[float] = None,
                 clock: Callable[[], float] = time.monotonic) -> None:
        self.capacity, self._policy, self._ttl, self._clock = capacity, policy, default_ttl, clock
        self._data: dict[K, tuple[V, Optional[float]]] = {}
        self._lock = threading.RLock()  # one lock: policy bookkeeping mutates on reads
        self._key_locks: dict[K, threading.Lock] = {}
        self.stats = CacheStats()

    def get(self, key: K, default: Optional[V] = None) -> Optional[V]:
        with self._lock:
            entry = self._data.get(key)
            if entry is not None and self._expired(entry):
                self._remove(key)  # lazy expiry on read
                self.stats.expirations += 1
                entry = None
            if entry is None:
                self.stats.misses += 1
                return default
            self._policy.on_access(key)
            self.stats.hits += 1
            return entry[0]

    def put(self, key: K, value: V, ttl: Optional[float] = None) -> None:
        ttl = self._ttl if ttl is None else ttl
        expires = None if ttl is None else self._clock() + ttl
        with self._lock:
            if key in self._data:
                self._data[key] = (value, expires)
                self._policy.on_access(key)
                return
            if len(self._data) >= self.capacity:
                self._purge_expired_locked()  # prefer dropping dead entries over live ones
            if len(self._data) >= self.capacity:
                self._remove(self._policy.victim())
                self.stats.evictions += 1
            self._data[key] = (value, expires)
            self._policy.on_insert(key)

    def delete(self, key: K) -> bool:
        with self._lock:
            if key not in self._data:
                return False
            self._remove(key)
            return True

    def get_or_load(self, key: K, loader: Callable[[K], V]) -> V:
        """Single-flight: concurrent misses for one key trigger ONE loader call."""
        sentinel: Any = object()
        value = self.get(key, sentinel)
        if value is not sentinel:
            return value  # type: ignore[return-value]
        with self._lock:
            klock = self._key_locks.setdefault(key, threading.Lock())
        with klock:  # loaders for different keys still run in parallel
            value = self.get(key, sentinel)  # double-check after waiting
            if value is sentinel:
                value = loader(key)
                self.put(key, value)
            return value  # type: ignore[return-value]

    def purge_expired(self) -> int:
        with self._lock:
            return self._purge_expired_locked()

    def __len__(self) -> int:
        with self._lock:
            return len(self._data)

    def keys(self) -> list[K]:
        with self._lock:
            return list(self._data)

    # -- helpers (callers hold the lock) --
    def _expired(self, entry: tuple[V, Optional[float]]) -> bool:
        return entry[1] is not None and self._clock() >= entry[1]

    def _remove(self, key: K) -> None:
        del self._data[key]
        self._policy.on_remove(key)

    def _purge_expired_locked(self) -> int:
        dead = [k for k, e in self._data.items() if self._expired(e)]
        for k in dead:
            self._remove(k)
        self.stats.expirations += len(dead)
        return len(dead)


class FakeClock:
    def __init__(self) -> None:
        self.t = 0.0

    def __call__(self) -> float:
        return self.t

    def advance(self, s: float) -> None:
        self.t += s


if __name__ == "__main__":
    print("== 1. Classic LRU (capacity 3) ==")
    c: LRUCache[str, int] = LRUCache(3)
    for k, v in [("a", 1), ("b", 2), ("c", 3)]:
        c.put(k, v)
    print("after a,b,c        :", c.keys_mru_to_lru())
    c.get("a")
    print("after get(a)       :", c.keys_mru_to_lru())
    c.put("d", 4)  # evicts b, the LRU
    print("after put(d)       :", c.keys_mru_to_lru(), "| get(b) ->", c.get("b"))

    print("\n== 2. Same workload, three eviction policies (capacity 3) ==")
    for name, pol in [("LRU", LRUPolicy()), ("LFU", LFUPolicy()), ("FIFO", FIFOPolicy())]:
        cache: Cache[str, int] = Cache(3, pol)
        for k in "abc":
            cache.put(k, ord(k))
        for k in ["a", "a", "a", "b", "c"]:  # a is hot but its last use is the oldest
            cache.get(k)
        cache.put("d", 100)
        print(f"{name:<4} keeps {sorted(cache.keys())}  evictions={cache.stats.evictions}")

    print("\n== 3. TTL with a fake clock ==")
    clock = FakeClock()
    t: Cache[str, str] = Cache(2, LRUPolicy(), default_ttl=10, clock=clock)
    t.put("session", "alice")
    t.put("other", "bob", ttl=3)
    clock.advance(5)
    print("t=5  other  ->", t.get("other"), "| session ->", t.get("session"))
    clock.advance(6)
    print("t=11 session->", t.get("session"), "| expirations =", t.stats.expirations)

    print("\n== 4. Thread safety: 8 threads x 5000 ops, capacity 50 ==")
    shared: Cache[int, int] = Cache(50, LRUPolicy())

    def worker(seed: int) -> None:
        for i in range(5000):
            k = (i * 7 + seed) % 120
            if i % 3 == 0:
                shared.put(k, i)
            else:
                shared.get(k)

    threads = [threading.Thread(target=worker, args=(s,)) for s in range(8)]
    [th.start() for th in threads]
    [th.join() for th in threads]
    print("size <= capacity   :", len(shared) <= 50, f"(size={len(shared)})")
    print("policy/data in sync:", len(shared._policy._nodes) == len(shared))  # type: ignore[attr-defined]
    gets = 8 * sum(1 for i in range(5000) if i % 3 != 0)
    print("no lost counter ups:", shared.stats.hits + shared.stats.misses == gets, f"(gets={gets})")

    print("\n== 5. Single-flight loader: 10 threads, same cold key ==")
    calls = []
    sf: Cache[str, str] = Cache(10, LRUPolicy())

    def slow_loader(key: str) -> str:
        calls.append(key)
        time.sleep(0.05)
        return key.upper()

    res: list[str] = []
    ts = [threading.Thread(target=lambda: res.append(sf.get_or_load("user:1", slow_loader))) for _ in range(10)]
    [x.start() for x in ts]
    [x.join() for x in ts]
    print("loader calls =", len(calls), "| all results equal:", set(res))
```

**Demo output (real run, Python 3.14):**

```text
== 1. Classic LRU (capacity 3) ==
after a,b,c        : ['c', 'b', 'a']
after get(a)       : ['a', 'c', 'b']
after put(d)       : ['d', 'a', 'c'] | get(b) -> None

== 2. Same workload, three eviction policies (capacity 3) ==
LRU  keeps ['b', 'c', 'd']  evictions=1
LFU  keeps ['a', 'c', 'd']  evictions=1
FIFO keeps ['b', 'c', 'd']  evictions=1

== 3. TTL with a fake clock ==
t=5  other  -> None | session -> alice
t=11 session-> None | expirations = 2

== 4. Thread safety: 8 threads x 5000 ops, capacity 50 ==
size <= capacity   : True (size=50)
policy/data in sync: True
no lost counter ups: True (gets=26664)

== 5. Single-flight loader: 10 threads, same cold key ==
loader calls = 1 | all results equal: {'USER:1'}
```

## 7. Concurrency & consistency considerations

- **Reads mutate state.** Even `get` relinks the node, so a classic *reader/writer lock does not help* – every operation needs exclusive access. A single `RLock` around each public method is correct and simple.
- **Invariants to protect** (all must hold when the lock is released): `len(map) == len(list)`, `len ≤ capacity`, every map value is in the list. The thread-safety demo asserts policy/data agreement and no lost stat increments.
- **Contention:** a single lock caps throughput. Options: **lock striping / sharding** (N independent caches, `hash(key) % N`; LRU becomes approximate per shard – what Caffeine/Guava segment caches do), or **buffering reads** (record accesses in a lock-free ring buffer and apply them lazily – Caffeine's approach).
- **Cache stampede:** many threads missing the same key all call the slow loader. `get_or_load` uses a **per-key lock + double check** so exactly one loader runs while others wait (demo shows `loader calls = 1`). Different keys still load in parallel.
- **Don't hold the global lock during `loader()`** – a slow DB call would freeze the whole cache (the code takes only the per-key lock).
- More background: [concurrency fundamentals](../05-concurrency/01-concurrency-fundamentals.md), [thread-safe cache with TTL](../05-concurrency/03-concurrency-problems.md).

## 8. Extensibility — "what if the interviewer adds…"

| Follow-up | How the design absorbs it |
|---|---|
| **LFU / FIFO / random / MRU** | Implement `EvictionPolicy`; zero change to `Cache` (shown above) |
| **TTL / refresh-on-read ("sliding" TTL)** | Per-entry `expires_at`; on access recompute it. Already lazy + purge based |
| **Write-through / write-behind to a DB** | Add a `Store` interface; `put` calls `store.write`, `get_or_load` is the read-through. See [caching strategies](../../HLD/06-caching/02-caching-strategies.md) |
| **Weight-based capacity (bytes, not entries)** | Entry carries `weight`; evict in a loop until `used + weight ≤ capacity` |
| **Eviction listener** (flush dirty entries, metrics) | [Observer](../04-behavioral-patterns/02-observer.md): `on_evict(key, value, reason)` |
| **Distributed cache** | Consistent hashing in front of N of these nodes → [HLD distributed cache](../../HLD/13-case-studies/05-distributed-cache.md) |
| **Scan resistance** (a one-off full scan evicts hot data) | 2Q / ARC / segmented LRU (probation + protected segments) or TinyLFU admission |

## 9. Testing approach

1. **Order test:** put a,b,c (cap 3), `get(a)`, put d → `b` evicted, order is `d,a,c`.
2. **Update refreshes recency:** `put(a, 99)` then fill; `a` survives.
3. **Capacity 1:** put x, put y → x gone. **Capacity 0 / negative** → `ValueError`.
4. **Policy contract tests:** run the same tiny workload over LRU/LFU/FIFO and assert *different* survivors (the demo does this).
5. **TTL with `FakeClock`:** advance past TTL → miss; expired entries are purged before live ones are evicted.
6. **Concurrency stress:** N threads × random ops, then assert size ≤ capacity, policy keys == data keys, and counters add up. Run it repeatedly (a race may show 1 time in 1000).
7. **Single-flight:** 10 threads on one cold key → loader count is exactly 1.

## 10. Interview Q&A

| # | Question | Model answer |
|---|---|---|
| 1 | Why a *doubly* linked list? | To unlink a node given only the node, you need its `prev`. Singly linked forces an O(n) search for the predecessor. |
| 2 | Why store the key inside the node? | On eviction you pop the tail node and must delete its entry from the map; the node has to know its key. |
| 3 | Complexity? | `get`/`put`/`delete` O(1) average (hash map); space O(capacity). |
| 4 | Why sentinel head/tail? | Uniform code: no special cases for empty list, single element, or removing the head/tail. |
| 5 | Make it thread-safe. | One lock per cache around each method (reads mutate order). If it's a hotspot: shard into N caches by key hash, or batch read-recordings. Never hold the lock during slow loads. |
| 6 | Implement LFU in O(1). | `key→freq`, `freq→ordered keys`, `min_freq`. Move between buckets on access; fix `min_freq` when a bucket empties. Evict from `min_freq` bucket, oldest first. |
| 7 | LRU vs LFU – when each? | LRU adapts quickly to shifting working sets but a scan pollutes it; LFU protects stable hot items but is slow to adapt and needs decay. Real systems blend (TinyLFU + LRU window). |
| 8 | How do you add TTL without a timer thread per key? | Store `expires_at`; check lazily on read; sweep periodically (or sampled sweep like Redis). One janitor, not N timers. |
| 9 | What is a cache stampede and how do you prevent it? | Many concurrent misses hammer the backend. Per-key single-flight, plus jittered TTLs, request coalescing, stale-while-revalidate. |
| 10 | Can you use `OrderedDict`? | Yes in production (`move_to_end` / `popitem(last=False)`), same big-O. In an interview, show the manual structure first, then mention it. |
| 11 | How would LRU behave on a sequential scan larger than the cache? | It evicts everything useful (0% hit rate afterwards). Fix with scan-resistant policies (2Q, ARC, SLRU) or admission control. |

## 11. Common mistakes / red flags

- ❌ `get` doesn't update recency (it's then FIFO, not LRU).
- ❌ Inserting the new node *before* evicting (cache briefly exceeds capacity; or evicts the new key when capacity is 1).
- ❌ Updating an existing key's value without moving it to front, or evicting when the key already exists.
- ❌ Forgetting to delete the evicted key from the map (memory leak / stale hits).
- ❌ Reader-writer lock on `get` (reads mutate order → data race).
- ❌ Calling a slow loader while holding the cache's global lock.

## 12. Level calibration

| Level | What the answer looks like |
|---|---|
| **Mid (SDE-2)** | Correct map + DLL with sentinels, O(1) ops, clean API, handles update/evict edge cases, writes basic tests. Knows a lock is needed. |
| **Senior** | Adds Strategy for eviction, LFU in O(1), TTL (lazy + sweep), thread-safety with reasoning about invariants and contention, single-flight, injected clock, stats. Discusses sharding and scan resistance. |
| **Staff** | Frames it as a system: admission policies (TinyLFU), read-buffer designs (Caffeine), memory-weighted capacity, hit-ratio simulation to choose policy, observability, distributed variants (consistent hashing, hot keys, invalidation) and when *not* to cache. |

## Sources

- Problem list and framing: [ashishps1/awesome-low-level-design](https://github.com/ashishps1/awesome-low-level-design) and [donnemartin/system-design-primer](https://github.com/donnemartin/system-design-primer) (paraphrased; code and explanations are original).
- Background: [Cache replacement policies (Wikipedia)](https://en.wikipedia.org/wiki/Cache_replacement_policies); Shah, Mitra & Matani, *An O(1) algorithm for implementing the LFU cache eviction scheme* (2010).
