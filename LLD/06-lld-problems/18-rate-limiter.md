# Design a Rate Limiter (LLD)

> **Difficulty:** Medium · **Frequently reported at:** Stripe, Uber, Amazon, Atlassian, Google (LLD/machine-coding and HLD variants are both very common) · **Time budget:** 45 min
> **Patterns used:** [Strategy](../04-behavioral-patterns/03-strategy.md) (algorithms), [Decorator](../03-structural-patterns/04-decorator.md) (`@rate_limited` / composite), [Factory](../02-creational-patterns/02-factory-method.md) (registry by tier), [Proxy](../03-structural-patterns/07-proxy.md) (guarding handlers)
> **Roadmap topic mapped:** API gateway rate limiting, throttling → [roadmap → LLD map](../07-topic-mapping/01-roadmap-to-lld-map.md) · **HLD companion:** [Design a Rate Limiter](../../HLD/13-case-studies/03-rate-limiter.md) (distributed, Redis, multi-region)

## 1. Problem statement & clarifying questions

Design the **library-level** rate limiter used inside a service or API gateway: given a client key (user id, API key, IP) decide whether a request is **allowed** right now, under a configurable policy such as "100 requests per minute".

| Question | Why it matters | Assumed answer |
|---|---|---|
| Per what? User, IP, API key, endpoint? | Key design | Arbitrary string key; callers compose `user:route` |
| Which algorithm? | Strategy | Support several: token bucket, fixed/sliding window |
| Allow bursts? | Token bucket vs windows | Configurable (token bucket allows bursts) |
| Hard or soft limit? | Behaviour | Hard: reject with `retry_after` |
| Single process or distributed? | Scope | In-process here; HLD file covers Redis/cluster |
| Multiple limits at once? | Composition | Yes (e.g. burst *and* hourly) |
| Cost per request? | Weighted limits | Optional `cost` parameter |
| What to return on reject? | API shape | `Decision(allowed, remaining, retry_after)` (maps to HTTP 429 + `Retry-After`) |

## 2. Requirements

**Functional**
- `allow(key, cost=1) → Decision` atomically.
- Pluggable algorithms behind one interface; per-key independent state.
- Composite limits (all must pass); tier-based configuration; decorator for handlers.
- Decision includes remaining quota and when to retry.

**Non-functional**
- **Thread-safe & exact** under concurrency (never admit more than the limit).
- **Low latency:** O(1) (or O(limit)) per call, no background timers required.
- **Memory-bounded** per key (note: unbounded *number of keys* needs eviction).
- Deterministic tests via injectable clock.

**Out of scope:** distributed coordination (see [HLD](../../HLD/13-case-studies/03-rate-limiter.md)), persistence, dynamic config push, per-key TTL eviction (listed as extension).

## 3. Actors & use cases

| Actor | Use cases |
|---|---|
| Service/API handler | `allow(user)` before doing work; map reject → 429 |
| Platform engineer | Configure limits per tier/route; choose algorithm |
| On-call/SRE | Observe rejects, adjust limits |

## 4. Core entities & relationships

```mermaid
classDiagram
    class RateLimiter {
        <<abstract>>
        -clock
        -dict locks
        +allow(key, cost) Decision
        #_allow(key, cost, now) Decision
    }
    class TokenBucket {
        -capacity
        -refill_rate
    }
    class FixedWindow
    class SlidingWindowLog
    class SlidingWindowCounter
    class CompositeLimiter {
        -list limiters
    }
    class Decision {
        +allowed bool
        +remaining float
        +retry_after float
    }
    class RateLimiterRegistry {
        +register(tier, limiter)
        +check(tier, key) Decision
    }
    RateLimiter <|-- TokenBucket
    RateLimiter <|-- FixedWindow
    RateLimiter <|-- SlidingWindowLog
    RateLimiter <|-- SlidingWindowCounter
    RateLimiter <|-- CompositeLimiter
    CompositeLimiter o-- RateLimiter
    RateLimiter ..> Decision
    RateLimiterRegistry o-- RateLimiter
```

**Responsibilities (SRP):** `RateLimiter` base = per-key locking + clock; each subclass = *only* the algorithm and its per-key state; `Decision` = result value; registry = config lookup; decorator = integration.

## 5. Design decisions & patterns

### Algorithm comparison (the heart of the interview)

| Algorithm | Per-key state | Accuracy | Bursts | Weakness |
|---|---|---|---|---|
| **Token bucket** | `(tokens, last_refill)` – O(1) | Exact average rate | Allows bursts up to `capacity` | Burst may surprise downstream |
| **Leaky bucket** | queue or level counter | Smooths output to constant rate | No (smooths) | Latency from queuing; stale requests |
| **Fixed window counter** | `(window_idx, count)` – O(1) | Poor at boundaries | – | Up to **2× limit** in a short span across a boundary |
| **Sliding window log** | deque of timestamps – O(limit) | **Exact** | Strict | Memory = limit per key |
| **Sliding window counter** | `(cur, prev)` – O(1) | Approximate (assumes uniform previous window) | Smooth | ~few % error; fine for most APIs |

Demo section 2 shows the boundary problem: 5 requests at t=9.9 and 5 at t=10.1 with a 5-per-10s limit → fixed window admits **10**, both sliding variants admit **5**.

**Token bucket refill is lazy**: no timer thread – on each call compute `tokens += elapsed × rate`, clamp to capacity. Same trick gives `retry_after = (cost − tokens) / rate`.

| Pattern | Where | Why |
|---|---|---|
| [**Strategy**](../04-behavioral-patterns/03-strategy.md) | `RateLimiter` subclasses | Algorithm swap with identical call-site; choose per route/tier |
| [**Template Method**](../04-behavioral-patterns/06-template-method.md) | `allow` = lock + clock, `_allow` = algorithm | Locking/time-keeping written once; hard to forget the lock in a new algorithm |
| **Composite** | `CompositeLimiter` | Treat several limits as one |
| [**Decorator**](../03-structural-patterns/04-decorator.md) | `@rate_limited` | Add limiting to any function without editing business code |
| [**Factory/Registry**](../02-creational-patterns/02-factory-method.md) | `RateLimiterRegistry` | Build limiters from config by tier |

## 6. Implementation (Python)

```python
"""Rate limiter LLD: Strategy over Token Bucket / Fixed Window / Sliding Window Log / Sliding Window Counter.
Per-key state, per-key locks, injectable clock, composite limits, decorator integration."""
from __future__ import annotations

import functools
import threading
import time
from abc import ABC, abstractmethod
from collections import deque
from dataclasses import dataclass
from typing import Callable, Optional


@dataclass(frozen=True)
class Decision:
    allowed: bool
    remaining: float
    retry_after: float = 0.0  # seconds; 0 when allowed

    def __bool__(self) -> bool:
        return self.allowed


class RateLimiter(ABC):
    """allow(key) is atomic per key. Keys = user id, API key, IP, 'user:route', ..."""

    def __init__(self, clock: Callable[[], float] = time.monotonic) -> None:
        self._clock = clock
        self._locks: dict[str, threading.Lock] = {}
        self._guard = threading.Lock()  # protects the lock table only (brief)

    def _lock_for(self, key: str) -> threading.Lock:
        lock = self._locks.get(key)
        if lock is None:
            with self._guard:
                lock = self._locks.setdefault(key, threading.Lock())
        return lock

    def allow(self, key: str, cost: int = 1) -> Decision:
        with self._lock_for(key):  # per-key lock: different users never contend
            return self._allow(key, cost, self._clock())

    @abstractmethod
    def _allow(self, key: str, cost: int, now: float) -> Decision: ...


class TokenBucket(RateLimiter):
    """Allows bursts up to `capacity`; sustained rate = `refill_rate` tokens/second. O(1) time and space per key."""

    def __init__(self, capacity: float, refill_rate: float, clock=time.monotonic) -> None:
        super().__init__(clock)
        self.capacity, self.rate = capacity, refill_rate
        self._state: dict[str, tuple[float, float]] = {}  # key -> (tokens, last_refill)

    def _allow(self, key, cost, now):
        tokens, last = self._state.get(key, (self.capacity, now))
        tokens = min(self.capacity, tokens + (now - last) * self.rate)  # lazy refill, no timer thread
        if tokens >= cost:
            self._state[key] = (tokens - cost, now)
            return Decision(True, tokens - cost)
        self._state[key] = (tokens, now)
        return Decision(False, tokens, (cost - tokens) / self.rate)


class FixedWindow(RateLimiter):
    """Cheapest (one counter). Flaw: up to 2x limit around a window boundary."""

    def __init__(self, limit: int, window: float, clock=time.monotonic) -> None:
        super().__init__(clock)
        self.limit, self.window = limit, window
        self._state: dict[str, tuple[int, int]] = {}  # key -> (window_index, count)

    def _allow(self, key, cost, now):
        idx = int(now // self.window)
        w, count = self._state.get(key, (idx, 0))
        if w != idx:
            count = 0
        if count + cost <= self.limit:
            self._state[key] = (idx, count + cost)
            return Decision(True, self.limit - count - cost)
        return Decision(False, self.limit - count, (idx + 1) * self.window - now)


class SlidingWindowLog(RateLimiter):
    """Exact. O(limit) memory per key (stores timestamps); O(1) amortised time."""

    def __init__(self, limit: int, window: float, clock=time.monotonic) -> None:
        super().__init__(clock)
        self.limit, self.window = limit, window
        self._log: dict[str, deque[float]] = {}

    def _allow(self, key, cost, now):
        q = self._log.setdefault(key, deque())
        while q and q[0] <= now - self.window:
            q.popleft()
        if len(q) + cost <= self.limit:
            q.extend([now] * cost)
            return Decision(True, self.limit - len(q))
        retry = q[len(q) + cost - self.limit - 1] + self.window - now
        return Decision(False, self.limit - len(q), max(0.0, retry))


class SlidingWindowCounter(RateLimiter):
    """Approximation: weight the previous window by how much of it still overlaps. O(1) memory per key."""

    def __init__(self, limit: int, window: float, clock=time.monotonic) -> None:
        super().__init__(clock)
        self.limit, self.window = limit, window
        self._state: dict[str, tuple[int, int, int]] = {}  # key -> (idx, current, previous)

    def _allow(self, key, cost, now):
        idx = int(now // self.window)
        i, cur, prev = self._state.get(key, (idx, 0, 0))
        if idx != i:  # roll forward; if more than one window passed the previous count is 0
            prev, cur = (cur if idx == i + 1 else 0), 0
        elapsed = (now % self.window) / self.window
        estimate = prev * (1 - elapsed) + cur
        if estimate + cost <= self.limit:
            self._state[key] = (idx, cur + cost, prev)
            return Decision(True, self.limit - estimate - cost)
        self._state[key] = (idx, cur, prev)
        return Decision(False, max(0.0, self.limit - estimate), (1 - elapsed) * self.window)


class CompositeLimiter(RateLimiter):
    """All limits must pass (e.g. 10/s burst AND 1000/hour). Checks in order, so put the
    cheapest/most-likely-to-reject first. NOTE: tokens already taken by earlier limiters
    are not refunded when a later one rejects -- see Concurrency section."""

    def __init__(self, limiters: list[RateLimiter]) -> None:
        super().__init__()
        self.limiters = limiters

    def allow(self, key: str, cost: int = 1) -> Decision:
        worst: Optional[Decision] = None
        for lim in self.limiters:
            d = lim.allow(key, cost)
            if not d:
                return d
            worst = d if worst is None or d.remaining < worst.remaining else worst
        return worst  # type: ignore[return-value]

    def _allow(self, key, cost, now):  # pragma: no cover - unused, allow() is overridden
        raise NotImplementedError


class RateLimitExceeded(Exception):
    def __init__(self, decision: Decision) -> None:
        super().__init__(f"rate limit exceeded; retry in {decision.retry_after:.2f}s")
        self.decision = decision


def rate_limited(limiter: RateLimiter, key_fn: Callable[..., str]):
    """Decorator = how the limiter plugs into handlers/middleware without touching business code."""
    def deco(fn):
        @functools.wraps(fn)
        def wrapper(*a, **kw):
            d = limiter.allow(key_fn(*a, **kw))
            if not d:
                raise RateLimitExceeded(d)
            return fn(*a, **kw)
        return wrapper
    return deco


class RateLimiterRegistry:
    """Rules per tier/route, resolved at runtime (config-driven; Factory-ish)."""

    def __init__(self) -> None:
        self._by_tier: dict[str, RateLimiter] = {}

    def register(self, tier: str, limiter: RateLimiter) -> None:
        self._by_tier[tier] = limiter

    def check(self, tier: str, key: str) -> Decision:
        return self._by_tier[tier].allow(key)


class FakeClock:
    def __init__(self, t: float = 0.0) -> None:
        self.t = t

    def __call__(self) -> float:
        return self.t


def run(label: str, limiter: RateLimiter, clock: FakeClock, schedule: list[float], key: str = "u1") -> None:
    marks = []
    for t in schedule:
        clock.t = t
        marks.append("Y" if limiter.allow(key) else "n")
    print(f"{label:<22} {''.join(marks)}  allowed={marks.count('Y')}")


if __name__ == "__main__":
    print("== 1. Token bucket: capacity 5, refill 1/s. 8 requests at t=0, then 1 per second ==")
    clk = FakeClock()
    tb = TokenBucket(5, 1, clk)
    print("burst of 8 at t=0     :", "".join("Y" if tb.allow("u1") else "n" for _ in range(8)))
    clk.t = 1.0
    d = tb.allow("u1")
    print(f"t=1.0 -> allowed={d.allowed} (1 token refilled)")
    clk.t = 1.0
    d = tb.allow("u1")
    print(f"t=1.0 again -> allowed={d.allowed}, retry_after={d.retry_after:.1f}s")

    print("\n== 2. Boundary burst: limit 5 per 10s, 5 requests at t=9.9 and 5 at t=10.1 ==")
    schedule = [9.9] * 5 + [10.1] * 5
    for name, make in [("FixedWindow", lambda c: FixedWindow(5, 10, c)),
                       ("SlidingWindowLog", lambda c: SlidingWindowLog(5, 10, c)),
                       ("SlidingWindowCounter", lambda c: SlidingWindowCounter(5, 10, c))]:
        c = FakeClock()
        run(name, make(c), c, schedule)
    print("  -> fixed window lets 10 through in 0.2s (2x limit); the sliding variants do not")

    print("\n== 3. Independent keys ==")
    c = FakeClock()
    sw = SlidingWindowLog(2, 60, c)
    print("alice x3:", [bool(sw.allow("alice")) for _ in range(3)], "| bob x1:", bool(sw.allow("bob")))

    print("\n== 4. Composite: burst 3 per second AND 5 per minute ==")
    c = FakeClock()
    comp = CompositeLimiter([SlidingWindowLog(3, 1, c), SlidingWindowLog(5, 60, c)])
    out = []
    for t in [0, 0, 0, 0, 1.5, 1.5, 1.5, 3, 4]:
        c.t = t
        out.append("Y" if comp.allow("u") else "n")
    print("requests at t=0,0,0,0,1.5,1.5,1.5,3,4:", "".join(out))

    print("\n== 5. Decorator + registry ==")
    reg = RateLimiterRegistry()
    c = FakeClock()
    reg.register("free", SlidingWindowLog(2, 60, c))
    reg.register("pro", TokenBucket(100, 10, c))
    print("free tier :", [bool(reg.check("free", "k1")) for _ in range(3)])
    print("pro tier  :", [bool(reg.check("pro", "k2")) for _ in range(3)])

    @rate_limited(TokenBucket(1, 0.0001), key_fn=lambda user: user)
    def get_profile(user: str) -> str:
        return f"profile of {user}"

    print(get_profile("zed"))
    try:
        get_profile("zed")
    except RateLimitExceeded as e:
        print("second call ->", e)

    print("\n== 6. Thread safety: 16 threads x 50 calls vs limit 100 (same key, real clock) ==")
    real = SlidingWindowLog(100, 3600)
    allowed = []
    lk = threading.Lock()

    def hammer() -> None:
        n = sum(1 for _ in range(50) if real.allow("hot"))
        with lk:
            allowed.append(n)

    ts = [threading.Thread(target=hammer) for _ in range(16)]
    [t.start() for t in ts]; [t.join() for t in ts]
    print("total allowed =", sum(allowed), "(must be exactly 100 out of 800)")
```

**Demo output (real run, Python 3.14):**

```text
== 1. Token bucket: capacity 5, refill 1/s. 8 requests at t=0, then 1 per second ==
burst of 8 at t=0     : YYYYYnnn
t=1.0 -> allowed=True (1 token refilled)
t=1.0 again -> allowed=False, retry_after=1.0s

== 2. Boundary burst: limit 5 per 10s, 5 requests at t=9.9 and 5 at t=10.1 ==
FixedWindow            YYYYYYYYYY  allowed=10
SlidingWindowLog       YYYYYnnnnn  allowed=5
SlidingWindowCounter   YYYYYnnnnn  allowed=5
  -> fixed window lets 10 through in 0.2s (2x limit); the sliding variants do not

== 3. Independent keys ==
alice x3: [True, True, False] | bob x1: True

== 4. Composite: burst 3 per second AND 5 per minute ==
requests at t=0,0,0,0,1.5,1.5,1.5,3,4: YYYnYYnnn

== 5. Decorator + registry ==
free tier : [True, True, False]
pro tier  : [True, True, True]
profile of zed
second call -> rate limit exceeded; retry in 10000.00s

== 6. Thread safety: 16 threads x 50 calls vs limit 100 (same key, real clock) ==
total allowed = 100 (must be exactly 100 out of 800)
```

## 7. Concurrency & consistency considerations

- **Check-then-act must be atomic.** `allow` reads state, decides, writes state. Two threads interleaving would both admit the 100th request. We use a **per-key lock** (striping): different users never contend, the same hot key serialises (demo 6: 16 threads × 50 calls vs limit 100 → exactly **100** admitted).
- **Lock table creation** is itself racy – hence the tiny `_guard` lock with `setdefault`. (Alternative: a fixed array of N locks indexed by `hash(key) % N`, which also bounds memory.)
- **Lock-free options:** atomic CAS on `(tokens, timestamp)` packed in one word (Java `AtomicLong`), or `redis EVAL` Lua scripts for atomicity across processes (see [HLD](../../HLD/13-case-studies/03-rate-limiter.md)).
- **Composite limits and refunds:** `CompositeLimiter` checks limiters in order; if limiter 2 rejects, limiter 1 has *already consumed* a token (visible in demo 4). Fix options: check-then-commit two-phase API (`peek` then `consume`), refund on failure, or accept slight over-counting (usually fine).
- **Clock:** use a **monotonic** clock locally (wall-clock jumps break windows); in distributed setups use the store's time (e.g. Redis `TIME`) to avoid clock skew between nodes.
- **Memory growth:** state per key never expires here; add a janitor/LRU ([LRU cache](./13-lru-cache.md)) or TTL = window length.
- **Fail-open vs fail-closed:** if the limiter's backing store is down, most APIs *fail open* (allow) to keep availability; auth endpoints may fail closed.

## 8. Extensibility — "what if the interviewer adds…"

| Follow-up | How the design absorbs it |
|---|---|
| **Distributed limiting** | Same `allow` interface backed by Redis (INCR+EXPIRE or Lua token bucket) – or local token buckets plus periodic sync for approximate global limits |
| **Different limits per tier/route** | `RateLimiterRegistry` keyed by tier/route; rules loaded from config |
| **Weighted requests** | `cost` parameter already exists (e.g. batch endpoints cost 10) |
| **Response headers** (`X-RateLimit-Remaining`, `Retry-After`) | Derived directly from `Decision` |
| **Dynamic config reload** | Registry swaps limiter instances atomically; old state discarded or migrated |
| **Shadow mode / dry-run** | Wrapper that logs rejects but always returns allowed |
| **Quotas (monthly) alongside rates** | Another limiter in the composite with a long window and persistent store |
| **Adaptive throttling** (shed load when server is hot) | Strategy that scales `capacity` by CPU/queue length |
| **Eviction of idle keys** | Last-seen timestamp + janitor, or back the state map with an LRU/TTL cache |

## 9. Testing approach

1. **Token bucket:** burst up to capacity, then reject; advance fake clock by 1/rate → exactly one more allowed; never exceeds capacity after long idle.
2. **Boundary test:** the 9.9 s / 10.1 s scenario for every algorithm (documents fixed-window flaw, proves sliding ones).
3. **`retry_after` accuracy:** advance the clock by exactly `retry_after` → next call allowed.
4. **Key isolation:** exhausting `alice` doesn't affect `bob`.
5. **Cost > 1** and cost > capacity (always rejected, `retry_after` must not be negative or infinite).
6. **Concurrency:** N threads × M calls with a long window; assert admitted == limit exactly.
7. **Composite:** order of limiters, which rejection is reported, token leakage behaviour.
8. **Decorator:** raises `RateLimitExceeded`, preserves function metadata.
9. **Property test:** over any sequence, sliding-log never admits more than `limit` in any window of length `window`.

## 10. Interview Q&A

| # | Question | Model answer |
|---|---|---|
| 1 | Compare token bucket and sliding window. | Token bucket: O(1) state, controls average rate, allows bounded bursts. Sliding log: exact, strict, O(limit) memory. Sliding counter: O(1), approximate. Pick by burst tolerance and memory. |
| 2 | Why is fixed window flawed? | Counters reset at boundaries, so a client can send `limit` at the end of one window and `limit` at the start of the next → 2× in a short interval. |
| 3 | How do you refill a token bucket without a timer? | Lazy: `tokens = min(cap, tokens + elapsed × rate)` at each request. O(1), no threads. |
| 4 | Complexity per call? | Token bucket / fixed / sliding counter: O(1). Sliding log: amortised O(1), O(limit) memory (pruning pops old timestamps). |
| 5 | How do you make it thread-safe without a global lock? | Per-key locks (or striped locks); or atomic CAS on packed state; or single-writer per key via sharded executors. |
| 6 | What does the client see when limited? | HTTP 429 with `Retry-After` and remaining/limit headers, derived from `Decision`. |
| 7 | How would you scale to many servers? | Central store (Redis) with atomic Lua; or sticky routing so a key's limiter lives on one node; or local limits + sync with accepted error. Details in the [HLD case study](../../HLD/13-case-studies/03-rate-limiter.md). |
| 8 | What if the limiter store is down? | Decide fail-open (availability) vs fail-closed (protection) per endpoint; add local fallback limits. |
| 9 | How do you rate limit by multiple dimensions? | Composite limiter; key = `dimension:value`; beware token consumption on partial failure. |
| 10 | Token bucket vs leaky bucket? | Token bucket permits bursts and measures *input*; leaky bucket enforces a constant *output* rate (queue), trading latency. |
| 11 | How to avoid unbounded key growth? | TTL ≥ window, LRU eviction, or bounded striped table with hashing (collisions = shared limit; acceptable only if sized well). |
| 12 | How do you test time-based logic? | Inject the clock (`FakeClock`), no sleeps; assert exact boundaries. |

## 11. Common mistakes / red flags

- ❌ Check-then-act without a lock (admits more than the limit under load).
- ❌ A global lock for all keys (limiter becomes the bottleneck).
- ❌ Fixed window presented as exact; not mentioning the boundary burst.
- ❌ Using wall-clock `time.time()` (jumps backwards) for local windows.
- ❌ Starting a timer thread per key or per bucket.
- ❌ Storing a timestamp list per user *forever* (memory leak) / never pruning.
- ❌ No `retry_after` – clients can only guess and retry-storm.
- ❌ Conflating rate limiting (per-client fairness) with load shedding/back-pressure (protecting the server).

## 12. Level calibration

| Level | What the answer looks like |
|---|---|
| **Mid (SDE-2)** | One algorithm (token bucket or fixed window) per key behind an interface, a lock, basic tests. |
| **Senior** | Strategy over multiple algorithms with correct trade-offs, boundary-burst reasoning, per-key locking, injectable clock, composite limits, `retry_after`, decorator integration, extension to Redis. |
| **Staff** | Discusses distributed accuracy vs latency, hot keys, clock skew, fail-open policy, abuse patterns (rotating keys), tiered quotas, observability, and how the limiter fits with gateway, load shedding and back-pressure. |

## Sources

- Problem framing: [ashishps1/awesome-low-level-design](https://github.com/ashishps1/awesome-low-level-design) and [donnemartin/system-design-primer](https://github.com/donnemartin/system-design-primer) (paraphrased; code and analysis original).
- Algorithms: [Token bucket (Wikipedia)](https://en.wikipedia.org/wiki/Token_bucket), [Leaky bucket (Wikipedia)](https://en.wikipedia.org/wiki/Leaky_bucket).
