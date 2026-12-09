# Concurrency Fundamentals for LLD Interviews

> **Level:** Intermediate · **Read time:** ~35 min · **Language:** Python 3.10+ (with Java equivalents noted)
> **Prerequisites:** [OOP fundamentals](../01-foundations/02-oop-fundamentals.md), [LLD vs HLD](../01-foundations/07-lld-vs-hld-and-api-design.md)
> **Next:** [Concurrency patterns](02-concurrency-patterns.md) → [Concurrency problems](03-concurrency-problems.md)

## 1. TL;DR

- **Concurrency** = dealing with many things at once (interleaving); **parallelism** = doing many things at the same instant (multiple cores).
- A **race condition** is a bug where the result depends on thread timing; the cure is **mutual exclusion**, **atomic operations**, or **immutability**.
- Tools: **mutex/lock**, **semaphore**, **condition variable**, **atomics/CAS**, **read-write lock**, thread-safe **queues**.
- **Deadlock** needs four conditions (mutual exclusion, hold-and-wait, no preemption, circular wait). Break any one: usually **global lock ordering** or **timeouts**.
- CPython's **GIL** lets only one thread run Python bytecode at a time: it does **not** make compound operations (`x += 1`) safe, and it does not give parallelism for CPU-bound code (use `multiprocessing`).
- Visibility and ordering matter too: without synchronisation one thread may not see another's writes (Java memory model: `volatile`, `happens-before`).

## 2. Why this matters in interviews

Almost every LLD problem ends with *"How would you make this thread-safe?"* (parking lot allocation, LRU cache, rate limiter, booking seats, bounded queue). Interviewers want to hear: **what is the shared mutable state, what invariant must hold, what is the critical section, what lock granularity, and how do you avoid deadlock**. Dedicated concurrency questions (FooBar, H2O, blocking queue, dining philosophers) are in [03-concurrency-problems.md](03-concurrency-problems.md).

## 3. Core concepts

### 3.1 Process vs thread

| | Process | Thread |
|---|---|---|
| Memory | Own address space (isolated) | Shared heap with siblings, own stack |
| Creation cost | Heavy (ms) | Light (~100 µs, MBs of stack reserved) |
| Communication | IPC: pipes, sockets, shared memory, queues | Direct shared variables (needs sync) |
| Failure isolation | A crash doesn't kill others | A crash can take down the process |
| Python | `multiprocessing`, `concurrent.futures.ProcessPoolExecutor` | `threading`, `ThreadPoolExecutor` |
| Use for | CPU-bound work, isolation | I/O-bound work, shared state |

Also: **coroutines/async** (`asyncio`): single thread, cooperative switching at `await`; excellent for tens of thousands of I/O waits, no data races between awaits (but logical races still occur across `await` points).

### 3.2 GIL notes (CPython) and Java equivalents

- The **Global Interpreter Lock** serialises bytecode execution: CPU-bound threads don't speed up; I/O-bound threads do (GIL is released during blocking I/O and in many C extensions such as NumPy).
- The GIL protects interpreter internals, **not your invariants**: `counter += 1` is load → add → store and the interpreter may switch threads between bytecodes. You still need locks.
- Python 3.13+ ships an experimental **free-threaded** build (PEP 703) without the GIL: correct locking becomes even more important.
- **Java**: no GIL; true parallel threads. Equivalents: `synchronized` / `ReentrantLock` (mutex), `Semaphore`, `Condition`/`wait-notify`, `AtomicInteger` (CAS), `ReentrantReadWriteLock`, `ConcurrentHashMap`, `BlockingQueue`, `ExecutorService`, `CompletableFuture`, `volatile`.

| Concept | Python | Java |
|---|---|---|
| Mutex | `threading.Lock` | `synchronized`, `ReentrantLock` |
| Reentrant lock | `threading.RLock` | `ReentrantLock`, `synchronized` (reentrant) |
| Semaphore | `threading.Semaphore` | `java.util.concurrent.Semaphore` |
| Condition variable | `threading.Condition` | `Condition` / `Object.wait/notify` |
| One-shot signal | `threading.Event` | `CountDownLatch` |
| Barrier | `threading.Barrier` | `CyclicBarrier` |
| Atomic int | lock-wrapped int (no stdlib atomics) | `AtomicInteger`, `LongAdder` |
| Thread-safe queue | `queue.Queue` | `LinkedBlockingQueue`, `ArrayBlockingQueue` |
| Thread-local | `threading.local()` | `ThreadLocal` |
| Executor | `ThreadPoolExecutor` | `ExecutorService` |

### 3.3 Race conditions

A **race condition** occurs when correctness depends on the relative timing of operations on **shared mutable state**. A **data race** is the low-level version (unsynchronised conflicting accesses). Typical shapes:

1. **Read-modify-write** (`count += 1`).
2. **Check-then-act** (`if key not in cache: cache[key] = load()`), the cause of double-booking and duplicated work.
3. **Publish-before-ready** (object visible to another thread before fully constructed).

```python
import threading, sys

sys.setswitchinterval(1e-6)          # make thread switches likely so the bug shows up

class Counter:
    def __init__(self): self.value = 0
    def unsafe_inc(self):
        v = self.value               # read
        v += 1                       # modify  <- switch can happen here
        self.value = v               # write

class SafeCounter:
    def __init__(self): self.value, self._lock = 0, threading.Lock()
    def inc(self):
        with self._lock:             # critical section
            self.value += 1

def hammer(fn, n_threads=4, n=50_000):
    ts = [threading.Thread(target=lambda: [fn() for _ in range(n)]) for _ in range(n_threads)]
    [t.start() for t in ts]; [t.join() for t in ts]

if __name__ == "__main__":
    c, s = Counter(), SafeCounter()
    hammer(c.unsafe_inc); hammer(s.inc)
    print("expected      :", 4 * 50_000)
    print("unsafe result :", c.value, "(usually less: lost updates)")
    print("locked result :", s.value)
    assert s.value == 200_000
```

**Fix strategies, in order of preference:** (1) **avoid sharing** (confine to one thread, message passing, thread-locals); (2) **immutability** (share read-only data); (3) **atomic primitives / concurrent collections**; (4) **locks** with minimal critical sections.

### 3.4 Mutex (lock) and critical sections

A **mutex** allows one thread at a time into a critical section. Rules: always use `with lock:` (releases on exception), keep sections tiny, **never call unknown/foreign code or do I/O while holding it**, protect each invariant with *one* lock consistently, and choose granularity deliberately:

| Granularity | Pros | Cons |
|---|---|---|
| Coarse (one lock for everything) | Simple, hard to deadlock | Contention, serialises unrelated work |
| Fine (per object/bucket) | Higher parallelism | Deadlock risk, complexity |
| Striped / sharded | Balance of both | Needs good hash; see [lock striping hash map](03-concurrency-problems.md) |

### 3.5 Semaphore

A **counting semaphore** holds N permits: `acquire()` blocks when 0, `release()` returns one. A semaphore with N=1 acts as a mutex (but *any* thread can release it, a mutex has an owner). Uses: **limit concurrency** (connection pool, N parallel downloads), **signalling** between threads (initial 0), **bounded buffer** counters.

```python
import threading, time

active, peak, lock = 0, 0, threading.Lock()
pool = threading.BoundedSemaphore(3)         # at most 3 concurrent "connections"

def use_connection(i):
    global active, peak
    with pool:                                # acquire/release
        with lock:
            active += 1; peak = max(peak, active)
        time.sleep(0.02)
        with lock:
            active -= 1

if __name__ == "__main__":
    ts = [threading.Thread(target=use_connection, args=(i,)) for i in range(10)]
    [t.start() for t in ts]; [t.join() for t in ts]
    print("peak concurrent:", peak)
    assert peak <= 3
```

`BoundedSemaphore` raises if released more than acquired, catching bugs; prefer it over `Semaphore` for resource-limiting.

### 3.6 Condition variables

A **condition variable** lets a thread **wait until a predicate becomes true** while releasing the associated lock atomically, and be woken by another thread. Golden rules:

1. Always wait inside a **`while predicate`** loop (spurious wakeups; another consumer may have taken the item first), never `if`.
2. Hold the lock when changing the predicate state and when calling `notify`.
3. Prefer `notify_all()` unless you can prove one waiter suffices for any predicate.

```python
import threading
from collections import deque

class BoundedBuffer:
    def __init__(self, cap):
        self.cap, self.q = cap, deque()
        self.lock = threading.Lock()
        self.not_full = threading.Condition(self.lock)      # two conditions, one lock
        self.not_empty = threading.Condition(self.lock)

    def put(self, x):
        with self.lock:
            while len(self.q) == self.cap:          # while, not if
                self.not_full.wait()
            self.q.append(x)
            self.not_empty.notify()

    def get(self):
        with self.lock:
            while not self.q:
                self.not_empty.wait()
            x = self.q.popleft()
            self.not_full.notify()
            return x

if __name__ == "__main__":
    buf, out = BoundedBuffer(2), []
    prod = threading.Thread(target=lambda: [buf.put(i) for i in range(10)])
    cons = threading.Thread(target=lambda: [out.append(buf.get()) for _ in range(10)])
    prod.start(); cons.start(); prod.join(); cons.join()
    print(out)
    assert out == list(range(10))
```

### 3.7 CAS and atomics (lock-free)

**Compare-and-swap**: atomically "if `var == expected` set `var = new`, return success". Hardware instruction (`CMPXCHG`); loops of CAS build lock-free counters, stacks, queues. Pros: no blocking, no deadlock, scalable under low contention. Cons: **ABA problem** (value changes A→B→A and CAS wrongly succeeds; fix with version stamps), retry storms under heavy contention, hard to compose.

Python has no public hardware CAS, so we model it with a tiny lock (the *semantics* are the point; in Java use `AtomicInteger.compareAndSet`).

```python
import threading

class AtomicInt:
    def __init__(self, v=0): self._v, self._l = v, threading.Lock()
    def get(self): return self._v
    def compare_and_set(self, expected, new) -> bool:
        with self._l:
            if self._v == expected:
                self._v = new
                return True
            return False
    def increment_and_get(self):                 # classic CAS retry loop
        while True:
            cur = self.get()
            if self.compare_and_set(cur, cur + 1):
                return cur + 1

if __name__ == "__main__":
    a = AtomicInt()
    ts = [threading.Thread(target=lambda: [a.increment_and_get() for _ in range(20_000)]) for _ in range(4)]
    [t.start() for t in ts]; [t.join() for t in ts]
    print(a.get()); assert a.get() == 80_000
    print("CAS fails when stale:", a.compare_and_set(0, 1))
```

**Optimistic concurrency** in databases uses the same idea (`UPDATE ... SET v=v+1, version=version+1 WHERE id=? AND version=?`), see [transactions and isolation](../../HLD/05-databases/07-transactions-and-isolation.md).

### 3.8 Deadlock, livelock, starvation

**Deadlock**: threads wait forever for each other. Requires all **four Coffman conditions**:

| Condition | Meaning | Break it by |
|---|---|---|
| Mutual exclusion | Resource held exclusively | Use lock-free/immutable/shareable resources |
| Hold and wait | Hold one resource while requesting another | Acquire all at once (atomically), or release before waiting |
| No preemption | Can't forcibly take a resource | `tryLock` with timeout; back off & release |
| Circular wait | Cycle in wait-for graph | **Global lock ordering** (e.g. by id/address) |

**Livelock**: threads keep reacting to each other and make no progress (two people stepping aside in a corridor); fix with randomised backoff. **Starvation**: a thread never gets the resource (unfair locks, writer starvation behind many readers, low-priority threads); fix with fair locks/queues, aging.

```python
import threading, time

class Account:
    def __init__(self, id_, bal): self.id, self.bal, self.lock = id_, bal, threading.Lock()

def transfer(src: Account, dst: Account, amt: int):
    # deadlock-free: always lock in a global order (by id), regardless of direction
    first, second = sorted((src, dst), key=lambda a: a.id)
    with first.lock, second.lock:
        if src.bal >= amt:
            src.bal -= amt; dst.bal += amt

def transfer_try(src, dst, amt, timeout=0.05) -> bool:
    # alternative: break "no preemption" with timeouts + retry
    if src.lock.acquire(timeout=timeout):
        try:
            if dst.lock.acquire(timeout=timeout):
                try:
                    if src.bal >= amt:
                        src.bal -= amt; dst.bal += amt
                    return True
                finally: dst.lock.release()
        finally: src.lock.release()
    return False

if __name__ == "__main__":
    a, b = Account(1, 1000), Account(2, 1000)
    ts = []
    for _ in range(200):                          # opposite directions: classic deadlock setup
        ts.append(threading.Thread(target=transfer, args=(a, b, 1)))
        ts.append(threading.Thread(target=transfer, args=(b, a, 1)))
    [t.start() for t in ts]; [t.join(5) for t in ts]
    print("alive threads:", sum(t.is_alive() for t in ts), "| total:", a.bal + b.bal)
    assert a.bal + b.bal == 2000
    print("try-lock transfer:", transfer_try(a, b, 5))
```

### 3.9 Reentrant and read-write locks

- **Reentrant lock (`RLock`)**: the owning thread may acquire it again without deadlocking itself (counts acquisitions). Needed when a locked method calls another locked method of the same object. A plain `Lock` self-deadlocks. Don't use RLock to paper over a bad design.
- **Read-write lock**: many concurrent readers **or** one writer. Wins when reads ≫ writes and critical sections are long enough to matter. Policy issues: reader-preference (writer starvation) vs writer-preference vs fair. Python's stdlib has none; build with a condition variable (see [reader-writer pattern](02-concurrency-patterns.md)). Java: `ReentrantReadWriteLock`, `StampedLock` (optimistic reads).

```python
import threading

lock, plain = threading.RLock(), threading.Lock()

def inner():
    with lock: return "inner ok"

def outer():
    with lock:                      # same thread re-acquires: OK with RLock
        return inner()

if __name__ == "__main__":
    print(outer())
    plain.acquire()
    print("plain Lock re-acquire (non-blocking):", plain.acquire(blocking=False), "-> would deadlock if blocking")
```

### 3.10 Memory visibility and ordering

Each CPU core has caches and compilers/CPUs reorder instructions; without **synchronisation** a thread may **never see** another thread's write or see writes **out of order**.

- **Java Memory Model**: `volatile` guarantees visibility and ordering of that variable; `synchronized`/`Lock` release → acquire establishes **happens-before**; `final` fields are safely published after construction; **double-checked locking** needs `volatile` on the instance (see [Singleton](../02-creational-patterns/01-singleton.md)).
- **Python**: the GIL plus lock operations give you sequentially consistent behaviour in practice on CPython, but the *language* only promises it via synchronisation primitives (`Lock`, `Event`, `Queue`). In free-threaded builds assume nothing without them. Always communicate via `Queue`/`Event`/locks.
- Safe publication tools: pass objects through a `queue.Queue`, set them before starting the thread, use immutable objects, or guard with the same lock on both sides.

```python
import threading, time

class Worker:
    def __init__(self): self._stop = threading.Event()   # Event = safe cross-thread flag
    def run(self):
        n = 0
        while not self._stop.is_set():                    # plain bool flag may be cached in other runtimes
            n += 1; time.sleep(0.001)
        return n
    def stop(self): self._stop.set()

if __name__ == "__main__":
    w = Worker(); t = threading.Thread(target=w.run); t.start()
    time.sleep(0.02); w.stop(); t.join(1)
    print("stopped cleanly:", not t.is_alive())
```

## 4. Choosing a primitive

| Need | Use |
|---|---|
| Protect a few fields | Mutex (`with lock`) |
| Limit N concurrent users of a resource | Semaphore |
| Wait until a condition on shared state | Condition variable (or higher-level queue) |
| One thread tells another "go" (once) | `Event` / latch |
| Pass work between threads | `queue.Queue` (blocking queue) |
| Counters/flags with high contention | Atomics (`AtomicInteger`/`LongAdder`) |
| Read-mostly shared data | RW lock, copy-on-write, immutable snapshot |
| CPU-bound parallelism in Python | `multiprocessing` / process pool |
| Massive I/O concurrency | `asyncio` |

## 5. Real-world examples

- **Java `ConcurrentHashMap`**: CAS on empty bins + `synchronized` on bin heads (Java 8+), previously segment locking.
- **Linux futex**: user-space fast path with atomics, kernel only on contention, the basis of `pthread_mutex`.
- **Database row locks and MVCC** are the same ideas at storage level ([transactions & isolation](../../HLD/05-databases/07-transactions-and-isolation.md)).
- **Distributed locks** extend these (and their pitfalls: fencing tokens): [distributed locking](../../HLD/12-distributed-systems-advanced/05-distributed-locking-and-id-generation.md).

## 6. Pitfalls & anti-patterns

- Locking only the writers, not the readers.
- Check-then-act outside a lock (`if x not in d: d[x] = ...`) even on thread-safe collections: the *compound* action isn't atomic; use `setdefault`, `computeIfAbsent`, or lock.
- Holding a lock while calling callbacks/doing I/O (deadlock + latency).
- Inconsistent lock order; locking in `__del__`; `sleep()` instead of waiting on a condition (busy waiting).
- `if` instead of `while` around `condition.wait()`.
- Unbounded thread creation; unbounded queues (no back-pressure, see [back pressure](../../HLD/07-asynchronism/03-back-pressure.md)).
- Believing "the GIL makes it safe".
- Swallowing exceptions in worker threads (they die silently; use futures to propagate).

## 7. Interview Q&A

1. **Concurrency vs parallelism?** — Concurrency is structuring a program as independently progressing tasks (possible on one core by interleaving); parallelism is simultaneous execution on multiple cores. Concurrency is about design, parallelism about hardware.
2. **Process vs thread; when to use each in Python?** — Processes isolate memory and bypass the GIL (CPU-bound); threads share memory and suit I/O-bound work; asyncio suits massive I/O concurrency.
3. **Does the GIL make Python thread-safe?** — Only the interpreter internals. `x += 1` is multiple bytecodes; check-then-act sequences are still racy, so use locks/queues.
4. **What is a race condition? Give an example and a fix.** — Result depends on interleaving: two threads doing `balance -= amt` after both checked `balance >= amt`. Fix: make check+update atomic with a lock (or atomic CAS/DB conditional update).
5. **Mutex vs semaphore?** — Mutex: binary, **owned** by the locking thread, for mutual exclusion. Semaphore: counting, no owner, for resource counting/signalling.
6. **Why `while` around `wait()`?** — Spurious wakeups and multiple waiters: the condition may be false again when you resume, so re-check.
7. **What are the four deadlock conditions and how do you prevent it?** — Mutual exclusion, hold-and-wait, no preemption, circular wait. Prevent with lock ordering, try-lock with timeout, acquiring all locks at once, or avoiding nested locks.
8. **Deadlock vs livelock vs starvation?** — Deadlock: nobody progresses, all blocked. Livelock: all active but no progress (add randomised backoff). Starvation: some threads never get resources (fair locks).
9. **What is CAS and the ABA problem?** — Atomic conditional update used for lock-free algorithms; ABA = value changes A→B→A so CAS succeeds despite interim changes; use version-tagged references (`AtomicStampedReference`).
10. **Reentrant lock: why needed?** — A thread re-enters locks it holds (method calling another synchronized method); plain mutex would self-deadlock.
11. **When would you choose a read-write lock?** — Read-heavy workloads with non-trivial read critical sections; beware writer starvation and the overhead making it slower than a plain mutex for short sections.
12. **What is memory visibility?** — Whether writes by one thread are observable by others and in what order; guaranteed only via synchronisation (volatile, locks, atomics, queues).

**Interviewer's lens:** 🟢 identifies shared state and invariants first, picks the *simplest* correct primitive, discusses lock granularity and deadlock prevention unprompted. 🔴 sprinkles `synchronized` everywhere, believes the GIL saves them, uses `sleep` for coordination, can't explain `while` around `wait`.

## 8. Cheat sheet

- **Shared + mutable + concurrent = needs synchronisation.** Remove any one of the three if you can.
- Lock **invariants**, not variables; keep critical sections tiny; never do I/O under a lock.
- Always `with lock:`; always `while` around `wait()`.
- Deadlock = 4 conditions; break circular wait with **global ordering**.
- Semaphore = permits; mutex = ownership; condition = wait for predicate; event = one-shot signal.
- CAS loops give lock-free updates; beware ABA.
- GIL ≠ thread safety; use processes for CPU-bound Python.
- Prefer `queue.Queue`/message passing over hand-rolled locking.

## 9. Further reading

- Python docs: [`threading`](https://docs.python.org/3/library/threading.html), [`queue`](https://docs.python.org/3/library/queue.html), [`concurrent.futures`](https://docs.python.org/3/library/concurrent.futures.html), [GIL glossary entry](https://docs.python.org/3/glossary.html#term-global-interpreter-lock), [PEP 703](https://peps.python.org/pep-0703/)
- Brian Goetz et al., *Java Concurrency in Practice*
- Oracle: [Java `java.util.concurrent` package](https://docs.oracle.com/en/java/javase/21/docs/api/java.base/java/util/concurrent/package-summary.html)
- Related here: [patterns](02-concurrency-patterns.md), [problems](03-concurrency-problems.md), [Singleton thread-safety](../02-creational-patterns/01-singleton.md), [Object pool](../02-creational-patterns/06-object-pool-and-dependency-injection.md)
