# Concurrency Problems (Runnable Python)

> **Level:** Intermediate → Advanced · **Read time:** ~50 min · **Language:** Python 3.10+
> **Prerequisites:** [Concurrency fundamentals](01-concurrency-fundamentals.md), [Concurrency patterns](02-concurrency-patterns.md)
> **Frequently reported at:** Amazon, Google, Meta, Microsoft, Uber (LeetCode 1114–1117, 1195, 1226 "Print in Order/FooBar/Zero-Even-Odd/H2O/Fizz Buzz Multithreaded/Dining Philosophers"; blocking queue & LRU-with-TTL are standard LLD follow-ups)

## 1. TL;DR

- Classic concurrency interview problems reduce to **three coordination shapes**: *alternation/turn-taking* (semaphores or condition + turn variable), *rendezvous/grouping* (barrier), and *shared-resource safety* (locks, ordering, striping).
- Prefer the **simplest primitive** that expresses the protocol: a pair of semaphores for strict alternation, a condition variable + predicate when "whose turn" is computed.
- Every solution below is self-checking (`assert`) and runs as a single file.
- Production-flavoured designs (blocking queue, TTL cache, striped map, rate limiter) connect straight to LLD problems: [LRU Cache](../06-lld-problems/13-lru-cache.md), [Hash Map](../06-lld-problems/12-hash-map.md), [Rate Limiter](../06-lld-problems/18-rate-limiter.md), [Pub/Sub](../06-lld-problems/17-pub-sub-system.md), [Job Scheduler](../06-lld-problems/36-job-scheduler.md).

## 2. Why this matters in interviews

Interviewers use these to test: (1) can you reason about interleavings, (2) can you pick correct primitives, (3) do you avoid busy-waiting and deadlock, (4) can you demonstrate it with a test. Quote the **invariant** before the code ("`foo` and `bar` strictly alternate, `foo` first").

## 3. Problems

### 3.1 Print FooBar alternately (LeetCode 1115)

Two threads: one prints `foo`, one prints `bar`, `n` times, output must be `foobarfoobar...`.

**Idea:** two semaphores form a **baton**: `foo_turn` starts at 1, `bar_turn` at 0. Each thread acquires its own, prints, releases the other.

```python
import threading

class FooBar:
    def __init__(self, n: int):
        self.n = n
        self._foo = threading.Semaphore(1)     # foo may go first
        self._bar = threading.Semaphore(0)

    def foo(self, print_foo):
        for _ in range(self.n):
            self._foo.acquire()
            print_foo()
            self._bar.release()

    def bar(self, print_bar):
        for _ in range(self.n):
            self._bar.acquire()
            print_bar()
            self._foo.release()

if __name__ == "__main__":
    out, fb = [], FooBar(5)
    t1 = threading.Thread(target=fb.foo, args=(lambda: out.append("foo"),))
    t2 = threading.Thread(target=fb.bar, args=(lambda: out.append("bar"),))
    t2.start(); t1.start(); t1.join(); t2.join()      # start order must not matter
    print("".join(out))
    assert out == ["foo", "bar"] * 5
```

**Follow-ups:** *Why not a single lock?* A lock has an owner and no turn order; you'd busy-wait on a flag. *Condition-variable version?* `while turn != me: cond.wait()` with `turn` toggled and `notify_all`. *Generalise to K threads?* Ring of K semaphores (thread *i* releases *i+1 mod K*).

### 3.2 Zero-Even-Odd (LeetCode 1116)

Three threads print `0`, even numbers and odd numbers so output is `0102030405...` for `n`.

**Idea:** zero thread always goes first for each number; it then releases odd or even depending on `i`; odd/even threads release zero again.

```python
import threading

class ZeroEvenOdd:
    def __init__(self, n: int):
        self.n = n
        self._zero = threading.Semaphore(1)
        self._odd = threading.Semaphore(0)
        self._even = threading.Semaphore(0)

    def zero(self, print_number):
        for i in range(1, self.n + 1):
            self._zero.acquire()
            print_number(0)
            (self._odd if i % 2 else self._even).release()

    def odd(self, print_number):
        for i in range(1, self.n + 1, 2):
            self._odd.acquire()
            print_number(i)
            self._zero.release()

    def even(self, print_number):
        for i in range(2, self.n + 1, 2):
            self._even.acquire()
            print_number(i)
            self._zero.release()

if __name__ == "__main__":
    out, z = [], ZeroEvenOdd(7)
    ts = [threading.Thread(target=z.even, args=(out.append,)),
          threading.Thread(target=z.odd, args=(out.append,)),
          threading.Thread(target=z.zero, args=(out.append,))]
    [t.start() for t in ts]; [t.join() for t in ts]
    print(out)
    assert out == [0, 1, 0, 2, 0, 3, 0, 4, 0, 5, 0, 6, 0, 7]
```

**Follow-ups:** *Why no deadlock when `n` is odd/even?* Each thread's loop count matches exactly the number of releases it will receive. *Mutual exclusion on output?* Guaranteed by the baton: only one semaphore is ever held at a time.

### 3.3 Building H₂O (LeetCode 1117)

Threads call `hydrogen()` or `oxygen()`; every group of three must be 2 H + 1 O released together before the next molecule starts.

**Idea:** admit at most **2 H and 1 O** per round with semaphores; a **barrier(3)** forms the molecule; a second barrier ensures the molecule is fully emitted before the next round is admitted.

```python
import threading, random

class H2O:
    def __init__(self):
        self._h = threading.Semaphore(2)
        self._o = threading.Semaphore(1)
        self._form = threading.Barrier(3)       # 2H + 1O gather
        self._done = threading.Barrier(3)       # all emitted before next round

    def hydrogen(self, release_hydrogen):
        self._h.acquire()
        self._form.wait()
        release_hydrogen()
        self._done.wait()
        self._h.release()

    def oxygen(self, release_oxygen):
        self._o.acquire()
        self._form.wait()
        release_oxygen()
        self._done.wait()
        self._o.release()

if __name__ == "__main__":
    out, lock, h2o = [], threading.Lock(), H2O()
    def emit(c):
        with lock: out.append(c)
    atoms = ["H"] * 20 + ["O"] * 10
    random.Random(1).shuffle(atoms)             # arbitrary arrival order
    ts = [threading.Thread(target=(h2o.hydrogen if a == "H" else h2o.oxygen), args=(lambda a=a: emit(a),))
          for a in atoms]
    [t.start() for t in ts]; [t.join() for t in ts]
    mols = ["".join(sorted(out[i:i + 3])) for i in range(0, len(out), 3)]
    print("".join(out)); assert all(m == "HHO" for m in mols) and len(mols) == 10
```

**Follow-ups:** *Why the second barrier?* Without it a thread from the next molecule could emit before a slower thread from the previous one, interleaving molecules. *Fairness?* Semaphores don't promise FIFO; use a ticket queue if needed. *Barrier broken?* Handle `BrokenBarrierError` on timeouts/shutdown.

### 3.4 FizzBuzz multithreaded (LeetCode 1195)

Four threads: `fizz` (÷3 not ÷5), `buzz` (÷5 not ÷3), `fizzbuzz` (÷15) and `number`; together they must print 1..n in order.

**Idea:** a shared counter `i` guarded by a **condition variable**; each thread waits until `i` is "its" kind, prints, increments, `notify_all`. Here the next owner is *computed*, so a condition fits better than semaphores.

```python
import threading

class FizzBuzz:
    def __init__(self, n: int):
        self.n, self.i = n, 1
        self.cv = threading.Condition()

    def _run(self, mine, emit):
        while True:
            with self.cv:
                while self.i <= self.n and not mine(self.i):
                    self.cv.wait()
                if self.i > self.n:
                    self.cv.notify_all()
                    return
                emit(self.i)
                self.i += 1
                self.cv.notify_all()

    def fizz(self, f):      self._run(lambda i: i % 3 == 0 and i % 5 != 0, lambda i: f())
    def buzz(self, f):      self._run(lambda i: i % 5 == 0 and i % 3 != 0, lambda i: f())
    def fizzbuzz(self, f):  self._run(lambda i: i % 15 == 0, lambda i: f())
    def number(self, f):    self._run(lambda i: i % 3 != 0 and i % 5 != 0, f)

if __name__ == "__main__":
    out, fb = [], FizzBuzz(15)
    ts = [threading.Thread(target=fb.fizz, args=(lambda: out.append("fizz"),)),
          threading.Thread(target=fb.buzz, args=(lambda: out.append("buzz"),)),
          threading.Thread(target=fb.fizzbuzz, args=(lambda: out.append("fizzbuzz"),)),
          threading.Thread(target=fb.number, args=(out.append,))]
    [t.start() for t in ts]; [t.join() for t in ts]
    print(out)
    expect = [("fizzbuzz" if i % 15 == 0 else "fizz" if i % 3 == 0 else "buzz" if i % 5 == 0 else i) for i in range(1, 16)]
    assert out == expect
```

**Follow-ups:** *Thundering herd with `notify_all`?* Acceptable for 4 threads; with many, use one semaphore per thread and have the thread that finishes compute and release the *next* owner. *Termination?* Final `notify_all` when `i > n` so waiting threads exit.

### 3.5 Thread-safe blocking queue (bounded)

Implement `put` (blocks when full) and `get` (blocks when empty), with timeouts and `close()` for shutdown.

**Idea:** one lock, two conditions (`not_full`, `not_empty`) sharing it; `while` loops around waits; `close()` wakes everyone.

```python
import threading, time
from collections import deque

class QueueClosed(Exception): pass

class BoundedBlockingQueue:
    def __init__(self, capacity: int):
        assert capacity > 0
        self._cap, self._q, self._closed = capacity, deque(), False
        lock = threading.Lock()
        self._not_full = threading.Condition(lock)
        self._not_empty = threading.Condition(lock)

    def put(self, item, timeout=None) -> bool:
        deadline = None if timeout is None else time.monotonic() + timeout
        with self._not_full:
            while len(self._q) >= self._cap and not self._closed:
                remaining = None if deadline is None else deadline - time.monotonic()
                if remaining is not None and remaining <= 0:
                    return False                      # timed out
                self._not_full.wait(remaining)
            if self._closed:
                raise QueueClosed()
            self._q.append(item)
            self._not_empty.notify()
            return True

    def get(self, timeout=None):
        deadline = None if timeout is None else time.monotonic() + timeout
        with self._not_empty:
            while not self._q:
                if self._closed:
                    raise QueueClosed()               # drained and closed
                remaining = None if deadline is None else deadline - time.monotonic()
                if remaining is not None and remaining <= 0:
                    raise TimeoutError()
                self._not_empty.wait(remaining)
            item = self._q.popleft()
            self._not_full.notify()
            return item

    def close(self):
        with self._not_full:                          # same underlying lock
            self._closed = True
            self._not_full.notify_all(); self._not_empty.notify_all()

    def __len__(self):
        with self._not_full: return len(self._q)

if __name__ == "__main__":
    q, got, lock = BoundedBlockingQueue(3), [], threading.Lock()
    def producer(k):
        for i in range(100): q.put((k, i))
    def consumer():
        while True:
            try: item = q.get()
            except QueueClosed: return
            with lock: got.append(item)
    ps = [threading.Thread(target=producer, args=(k,)) for k in range(3)]
    cs = [threading.Thread(target=consumer) for _ in range(2)]
    [t.start() for t in ps + cs]; [t.join() for t in ps]
    q.close(); [t.join() for t in cs]
    print("consumed:", len(got))
    assert len(got) == 300 and len(set(got)) == 300
    per_producer = {k: [i for kk, i in got if kk == k] for k in range(3)}
    assert all(sorted(v) == list(range(100)) for v in per_producer.values())
    q2 = BoundedBlockingQueue(1); q2.put(1)
    assert q2.put(2, timeout=0.05) is False            # full: times out
    try: BoundedBlockingQueue(1).get(timeout=0.05)
    except TimeoutError: print("get timed out on empty queue")
```

**Follow-ups:** *Why two conditions?* Targeted wake-ups (producers wake only consumers and vice-versa); a single condition would need `notify_all`. *FIFO fairness among waiting threads?* Not guaranteed; a ticket/linked waiter list gives it. *Lock-free alternative?* Ring buffer with CAS for MPMC (Disruptor, `ArrayBlockingQueue` is lock-based, `ConcurrentLinkedQueue` lock-free).

### 3.6 Thread-safe LRU cache with TTL (and single-flight loading)

Requirements: `get/put` O(1), capacity eviction (LRU), per-entry TTL, thread-safe, and `get_or_load` that prevents the **cache stampede** (many threads computing the same missing key).

**Idea:** `OrderedDict` (hash + doubly linked order) guarded by one lock; injected clock for tests; per-key in-flight futures for single-flight. Do the slow `loader()` **outside** the cache lock. (Design walkthrough for the interview version: [LRU Cache](../06-lld-problems/13-lru-cache.md); stampede theory: [eviction & invalidation](../../HLD/06-caching/03-eviction-and-invalidation.md).)

```python
import threading, time
from collections import OrderedDict
from concurrent.futures import Future

class TTLLRUCache:
    def __init__(self, capacity: int, ttl: float, clock=time.monotonic):
        self.cap, self.ttl, self.clock = capacity, ttl, clock
        self._d: OrderedDict = OrderedDict()          # key -> (value, expires_at); order = recency
        self._lock = threading.Lock()
        self._inflight: dict = {}                      # key -> Future (single flight)
        self.hits = self.misses = 0

    def _get_locked(self, key):
        item = self._d.get(key)
        if item is None: return None
        value, exp = item
        if exp <= self.clock():                        # lazy expiry
            del self._d[key]; return None
        self._d.move_to_end(key)                       # mark most-recently used
        return (value,)

    def get(self, key, default=None):
        with self._lock:
            hit = self._get_locked(key)
            if hit is None: self.misses += 1; return default
            self.hits += 1; return hit[0]

    def put(self, key, value):
        with self._lock:
            self._d[key] = (value, self.clock() + self.ttl)
            self._d.move_to_end(key)
            while len(self._d) > self.cap:
                self._d.popitem(last=False)            # evict LRU (front)

    def get_or_load(self, key, loader):
        with self._lock:
            hit = self._get_locked(key)
            if hit is not None: self.hits += 1; return hit[0]
            self.misses += 1
            fut = self._inflight.get(key)
            leader = fut is None
            if leader:
                fut = self._inflight[key] = Future()
        if not leader:
            return fut.result()                        # followers wait for the leader
        try:
            value = loader()                           # slow work OUTSIDE the lock
            self.put(key, value)
            fut.set_result(value)
            return value
        except BaseException as e:
            fut.set_exception(e); raise
        finally:
            with self._lock: self._inflight.pop(key, None)

    def __len__(self):
        with self._lock: return len(self._d)

if __name__ == "__main__":
    now = [0.0]
    c = TTLLRUCache(capacity=2, ttl=10, clock=lambda: now[0])
    c.put("a", 1); c.put("b", 2); c.get("a"); c.put("c", 3)       # evicts b (LRU)
    assert c.get("b") is None and c.get("a") == 1 and c.get("c") == 3
    now[0] = 11; assert c.get("a") is None                        # TTL expired
    print("LRU + TTL ok; hits/misses:", c.hits, c.misses)

    calls, calls_lock = [0], threading.Lock()
    def slow_load():
        with calls_lock: calls[0] += 1
        time.sleep(0.05); return "value"
    cache = TTLLRUCache(10, 60)
    results = []
    ts = [threading.Thread(target=lambda: results.append(cache.get_or_load("k", slow_load))) for _ in range(20)]
    [t.start() for t in ts]; [t.join() for t in ts]
    print("loader calls for 20 concurrent requests:", calls[0])
    assert calls[0] == 1 and results == ["value"] * 20
```

**Follow-ups:** *Active vs lazy expiry?* Lazy (on access) is O(1); add a background sweeper or a min-heap of expirations to reclaim memory of never-read keys. *Read-heavy contention?* Shard the cache into N independent caches by `hash(key) % N` (lock striping, below); note `get` mutates recency so a read lock isn't enough. *Why a loader outside the lock?* Slow I/O under the lock serialises the whole cache.

### 3.7 Concurrent hash map with lock striping

A single global lock serialises everything. **Lock striping** partitions the key space into `S` segments, each with its own lock and dict; operations on different segments run in parallel. (Java's pre-8 `ConcurrentHashMap` used exactly this; Java 8+ uses CAS + per-bin `synchronized`.)

```python
import threading

class StripedHashMap:
    def __init__(self, stripes: int = 16):
        self._n = stripes
        self._locks = [threading.RLock() for _ in range(stripes)]
        self._maps = [dict() for _ in range(stripes)]

    def _idx(self, key) -> int:
        return hash(key) % self._n

    def get(self, key, default=None):
        i = self._idx(key)
        with self._locks[i]: return self._maps[i].get(key, default)

    def put(self, key, value):
        i = self._idx(key)
        with self._locks[i]:
            old = self._maps[i].get(key); self._maps[i][key] = value; return old

    def put_if_absent(self, key, value):
        i = self._idx(key)
        with self._locks[i]: return self._maps[i].setdefault(key, value)

    def remove(self, key):
        i = self._idx(key)
        with self._locks[i]: return self._maps[i].pop(key, None)

    def compute(self, key, fn):
        """Atomic read-modify-write on one key (like Java's compute/merge)."""
        i = self._idx(key)
        with self._locks[i]:
            new = fn(self._maps[i].get(key))
            self._maps[i][key] = new
            return new

    def size(self) -> int:
        # weakly consistent: sums segments one at a time, never holds all locks
        total = 0
        for lock, m in zip(self._locks, self._maps):
            with lock: total += len(m)
        return total

    def snapshot(self) -> dict:
        # consistent snapshot: lock ALL stripes in index order (global order => no deadlock)
        for l in self._locks: l.acquire()
        try:
            out = {}
            for m in self._maps: out.update(m)
            return out
        finally:
            for l in reversed(self._locks): l.release()

if __name__ == "__main__":
    m = StripedHashMap(8)
    words = ["a", "b", "c", "d", "e", "f"] * 5000
    def count(chunk):
        for w in chunk: m.compute(w, lambda v: (v or 0) + 1)
    ts = [threading.Thread(target=count, args=(words[i::4],)) for i in range(4)]
    [t.start() for t in ts]; [t.join() for t in ts]
    snap = m.snapshot()
    print(snap, "size:", m.size())
    assert all(v == 5000 for v in snap.values()) and m.size() == 6
    assert m.put_if_absent("a", 0) == 5000 and m.remove("a") == 5000 and m.get("a") is None
```

**Follow-ups:** *How many stripes?* ≥ number of concurrently active threads (commonly 16–64); powers of two to use bit masks. *Resize?* Per-segment resize avoids stop-the-world (the reason segments existed); a global resize needs all locks in order. *Why is `size()` weakly consistent?* Taking all locks would block everything; document it. *Related:* [Hash Map LLD](../06-lld-problems/12-hash-map.md), [consistent hashing / sharding](../../HLD/05-databases/04-sharding-and-partitioning.md) (same idea across machines).

### 3.8 Dining philosophers (LeetCode 1226)

Five philosophers sit around a table with five forks; each needs both adjacent forks to eat. Naive "pick left then right" deadlocks when everyone holds their left fork.

**Two classic fixes:** (1) **resource ordering**, always pick the lower-numbered fork first (breaks circular wait); (2) **waiter / semaphore(N-1)**, at most 4 philosophers may try to eat (breaks hold-and-wait cycle).

```python
import threading, time

class Table:
    def __init__(self, n=5):
        self.n = n
        self.forks = [threading.Lock() for _ in range(n)]
        self.seats = threading.Semaphore(n - 1)          # the "waiter"
        self.meals = [0] * n
        self.eating = set(); self._lock = threading.Lock()

    def _eat(self, i):
        with self._lock:
            # neighbours must not be eating simultaneously
            assert ((i - 1) % self.n) not in self.eating and ((i + 1) % self.n) not in self.eating
            self.eating.add(i)
        time.sleep(0.0005)
        with self._lock:
            self.eating.discard(i); self.meals[i] += 1

    def dine_ordered(self, i, rounds):
        first, second = sorted((i, (i + 1) % self.n))     # global order of forks
        for _ in range(rounds):
            with self.forks[first], self.forks[second]:
                self._eat(i)

    def dine_waiter(self, i, rounds):
        left, right = i, (i + 1) % self.n
        for _ in range(rounds):
            with self.seats:                              # at most n-1 contenders
                with self.forks[left], self.forks[right]:
                    self._eat(i)

def run(method_name, rounds=40):
    t = Table()
    ts = [threading.Thread(target=getattr(t, method_name), args=(i, rounds)) for i in range(t.n)]
    [x.start() for x in ts]; [x.join(10) for x in ts]
    assert not any(x.is_alive() for x in ts), "deadlock!"
    assert t.meals == [rounds] * t.n
    return t.meals

if __name__ == "__main__":
    print("ordered:", run("dine_ordered"))
    print("waiter :", run("dine_waiter"))
```

**Follow-ups:** *Starvation?* Neither solution guarantees fairness; use fair locks or a ticket queue. *Chandy–Misra* (message passing with clean/dirty forks) is the distributed variant. *Link to real life:* nested row/table locks in databases need a global lock order for the same reason ([transactions & isolation](../../HLD/05-databases/07-transactions-and-isolation.md)).

### 3.9 Bounded rate limiter (token bucket + in-flight bound)

"Bounded" here has two meanings that interviewers often combine: a **rate bound** (≤ R requests/second with burst B) and a **concurrency bound** (≤ K requests in flight). Implement both thread-safely. (Full design with multiple algorithms: [Rate Limiter LLD](../06-lld-problems/18-rate-limiter.md); distributed version: [HLD rate limiter](../../HLD/13-case-studies/03-rate-limiter.md).)

```python
import threading, time

class TokenBucket:
    def __init__(self, rate: float, burst: int, clock=time.monotonic):
        self.rate, self.burst, self.clock = rate, burst, clock
        self._tokens, self._last = float(burst), clock()
        self._lock = threading.Lock()

    def _refill(self):
        now = self.clock()
        self._tokens = min(self.burst, self._tokens + (now - self._last) * self.rate)
        self._last = now

    def try_acquire(self, n: int = 1) -> bool:
        with self._lock:
            self._refill()
            if self._tokens >= n:
                self._tokens -= n; return True
            return False

    def acquire(self, n: int = 1, timeout: float = 5.0) -> bool:
        """Blocking: sleep exactly as long as needed for the next token."""
        deadline = self.clock() + timeout
        while True:
            with self._lock:
                self._refill()
                if self._tokens >= n:
                    self._tokens -= n; return True
                wait = (n - self._tokens) / self.rate
            if self.clock() + wait > deadline: return False
            time.sleep(wait)                                # sleep OUTSIDE the lock

class BoundedLimiter:
    """Rate bound (token bucket) AND concurrency bound (semaphore)."""
    def __init__(self, rate, burst, max_in_flight):
        self.bucket, self.slots = TokenBucket(rate, burst), threading.BoundedSemaphore(max_in_flight)

    def run(self, fn, *args, timeout=5.0):
        if not self.slots.acquire(timeout=timeout): raise TimeoutError("too many in flight")
        try:
            if not self.bucket.acquire(timeout=timeout): raise TimeoutError("rate limited")
            return fn(*args)
        finally:
            self.slots.release()

if __name__ == "__main__":
    t = [0.0]
    tb = TokenBucket(rate=2, burst=3, clock=lambda: t[0])          # deterministic fake clock
    assert [tb.try_acquire() for _ in range(4)] == [True, True, True, False]
    t[0] += 1.0; assert [tb.try_acquire() for _ in range(3)] == [True, True, False]   # 2 refilled
    t[0] += 100; assert tb.try_acquire(3) and not tb.try_acquire()                    # capped at burst
    print("token bucket semantics ok")

    lim, active, peak, lk = BoundedLimiter(rate=500, burst=10, max_in_flight=3), [0], [0], threading.Lock()
    def work():
        with lk: active[0] += 1; peak[0] = max(peak[0], active[0])
        time.sleep(0.01)
        with lk: active[0] -= 1
    start = time.monotonic()
    ts = [threading.Thread(target=lim.run, args=(work,)) for _ in range(30)]
    [x.start() for x in ts]; [x.join() for x in ts]
    print(f"30 calls, peak in-flight={peak[0]}, {time.monotonic() - start:.2f}s")
    assert peak[0] <= 3
```

**Follow-ups:** *Token bucket vs leaky bucket vs sliding window?* Bucket allows bursts up to B and then smooths to R; leaky bucket enforces a constant outflow; sliding-window-log is exact but O(requests) memory; sliding-window-counter approximates. *Many keys?* One bucket per key in a striped map with idle eviction. *Distributed?* Redis Lua script/`INCR`+`EXPIRE` ([Redis patterns](../../HLD/06-caching/04-redis-and-distributed-caching.md)).

## 4. Choosing a solution shape

| Problem family | Primitive | Why |
|---|---|---|
| Strict alternation (FooBar, ZeroEvenOdd) | Semaphore per "turn" (baton passing) | Release the next owner explicitly |
| Computed turn (FizzBuzz) | Condition + shared counter | Next owner depends on data |
| Grouping (H₂O) | Semaphores to admit + Barrier to group | Exactly *k* participants per round |
| Producer/consumer buffer | Lock + 2 Conditions | Targeted wake-ups |
| Cache / map throughput | Striped locks, per-key single flight | Reduce contention |
| Resource cycles (philosophers) | Global ordering or limit contenders | Break a Coffman condition |
| Rate / concurrency bounds | Token bucket + semaphore | Time-based vs count-based limits |

## 5. Real-world examples

- Java `ArrayBlockingQueue`/`LinkedBlockingQueue` (blocking queue), `Caffeine`/Guava caches (loading caches with single-flight), `ConcurrentHashMap` (striping → CAS), Resilience4j/Guava `RateLimiter` (token bucket), `Phaser`/`CyclicBarrier` (grouping).
- Go's `singleflight`, Nginx `limit_req` (leaky bucket), Linux kernel lock ordering rules (`lockdep`), Memcached/Redis item locks.

## 6. Interview question bank

1. **FooBar: what primitives and why not a mutex?** — Two semaphores (baton); a mutex lacks ordering semantics and would force busy-waiting on a flag.
2. **How do you make the FooBar solution work for 3+ threads?** — Ring of N semaphores; thread *i* waits on `sem[i]`, releases `sem[(i+1)%N]`.
3. **How do you prove your semaphore solution has no deadlock?** — Show each acquire is matched by exactly one release by another thread in the cycle, and loop counts agree with the number of releases each thread receives.
4. **H₂O: why do you need two barriers?** — One forms the molecule, the other prevents a new molecule from starting before the previous one is fully emitted.
5. **When condition variable over semaphores?** — When the next runnable thread is determined by shared data (FizzBuzz), or when waiting on a compound predicate.
6. **Design a bounded blocking queue; what could go wrong?** — Using `if` instead of `while`, lost notifications (notify without lock/state change), no shutdown path, and deadlock if put/get hold other locks. Use two conditions, timeouts and `close()`.
7. **LRU cache: why can't a read-write lock protect `get`?** — `get` mutates recency order, so it's a write. Use a mutex, shard the cache, or approximate LRU (CLOCK, sampled).
8. **How do you avoid a cache stampede?** — Single-flight per key, soft TTL with background refresh, jittered TTLs, request coalescing, negative caching.
9. **Lock striping: what are the trade-offs?** — Higher concurrency vs memory for locks, hash skew, complexity for whole-map operations (`size`, resize, snapshot need ordered all-lock acquisition).
10. **How does Java's `ConcurrentHashMap` differ from `Collections.synchronizedMap`?** — Fine-grained locking/CAS vs a single mutex; weakly consistent iterators vs fail-fast; atomic `compute/merge`.
11. **Dining philosophers: list three solutions and their downsides.** — Resource ordering (no fairness guarantee), waiter/semaphore N-1 (central bottleneck), Chandy–Misra (message complexity); also try-lock with randomised backoff (livelock risk).
12. **Token bucket vs sliding window?** — Bucket: O(1) memory, bursty by design; sliding log: exact, O(n); sliding counter: approximate, O(1).
13. **How do you test concurrent code?** — Assert invariants after stress runs, run many iterations with randomised sleeps/`sys.setswitchinterval`, use deterministic clocks, join with timeouts to detect deadlocks, and use tools such as ThreadSanitizer (Java: jcstress).

**Interviewer's lens:** 🟢 states the invariant, picks a primitive that makes the protocol obvious, tests with asserts and timeouts, and mentions fairness/shutdown. 🔴 uses `sleep()`-based sequencing, global `time.sleep(1)` hacks, or a lock around everything without reasoning.

## 7. Common mistakes

- Busy-waiting (`while not flag: pass`) or `sleep` polling instead of blocking primitives.
- Missing wake-ups: changing state without holding the lock, or `notify` before the waiter waits (no state predicate).
- Not releasing in `finally`/`with`.
- Holding a lock while sleeping or doing I/O.
- Unbounded queues/caches, no shutdown (threads stuck forever on `get`).
- Assuming thread start order = execution order.

## 8. Cheat sheet

- **Alternation** → semaphores as batons. **Computed turn** → condition + counter. **Grouping** → barrier.
- Blocking queue = lock + `not_full` + `not_empty`; `while` around wait; `close()` wakes all.
- Cache: lock only around the map ops; load outside the lock; single-flight per key.
- Striping: index = `hash(key) % S`; all-stripe operations lock in index order.
- Philosophers: order the forks (or limit to N-1 diners).
- Rate bound ≠ concurrency bound: token bucket + semaphore.

## 9. Further reading

- LeetCode Concurrency set: [1114 Print in Order](https://leetcode.com/problems/print-in-order/), [1115 Print FooBar Alternately](https://leetcode.com/problems/print-foobar-alternately/), [1116 Zero Even Odd](https://leetcode.com/problems/print-zero-even-odd/), [1117 Building H2O](https://leetcode.com/problems/building-h2o/), [1195 Fizz Buzz Multithreaded](https://leetcode.com/problems/fizz-buzz-multithreaded/), [1226 The Dining Philosophers](https://leetcode.com/problems/the-dining-philosophers/)
- Python [`threading`](https://docs.python.org/3/library/threading.html) docs; Java Concurrency in Practice (Goetz)
- Related: [fundamentals](01-concurrency-fundamentals.md), [patterns](02-concurrency-patterns.md), [LRU Cache](../06-lld-problems/13-lru-cache.md), [Rate Limiter](../06-lld-problems/18-rate-limiter.md), [Hash Map](../06-lld-problems/12-hash-map.md)
