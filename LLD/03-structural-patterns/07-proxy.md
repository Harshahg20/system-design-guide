# Proxy Pattern

> **Category:** Structural · **Level:** Intermediate · **Read time:** ~15 min
> **Prerequisites:** [Adapter](01-adapter.md), [Decorator](04-decorator.md), [SOLID (LSP, DIP)](../01-foundations/04-solid-principles.md)

## Intent
Provide a **surrogate or placeholder** for another object (the *real subject*) that implements the **same interface** and **controls access** to it — adding laziness, protection, caching, logging, or remoting without the client noticing.

## Problem it solves
You need to intercept access to an object for reasons *orthogonal* to its job: it is expensive to create (load a 200 MB image/model), lives in another process/machine, requires permission checks, needs caching, rate limiting, or access auditing. Baking these concerns into the real class violates SRP; putting them in every caller duplicates code.

**Before** — the real object is created eagerly and callers do auth/caching themselves:

```python
import time


class HighResImage:
    def __init__(self, path):
        print(f"  (loading {path} ... expensive)")
        time.sleep(0.05)
        self.path = path

    def display(self):
        return f"showing {self.path}"


class Gallery:
    def __init__(self, paths):
        self.images = [HighResImage(p) for p in paths]    # ❌ loads ALL images eagerly

    def show_first(self):
        return self.images[0].display()


class ReportService:
    def __init__(self): self.db_hits = 0
    def report(self, user_role, month):
        if user_role != "admin":                           # ❌ auth scattered in business code
            raise PermissionError("admin only")
        self.db_hits += 1                                  # ❌ no caching, callers repeat queries
        return f"report-{month}"


if __name__ == "__main__":
    t0 = time.perf_counter()
    g = Gallery([f"img{i}.png" for i in range(5)])
    print(g.show_first(), f"| startup {time.perf_counter()-t0:.2f}s for 1 image shown")
```

**Pain:** slow startup/wasted memory, scattered cross-cutting concerns, impossible to add remote/caching transparently.

## Structure

```mermaid
classDiagram
    class Subject {
        <<interface>>
        +request()
    }
    class RealSubject {
        +request()
    }
    class Proxy {
        -real: RealSubject
        +request()
    }
    class Client
    Subject <|.. RealSubject
    Subject <|.. Proxy
    Proxy --> RealSubject : controls access
    Client --> Subject
```

```mermaid
sequenceDiagram
    participant C as Client
    participant P as Proxy
    participant R as RealSubject
    C->>P: request()
    P->>P: pre-check (auth / cache lookup / lazy init)
    alt allowed & needed
        P->>R: request()
        R-->>P: result
        P->>P: post-process (cache store / log)
    end
    P-->>C: result
```

**Proxy types (know all five):**
| Type | Purpose |
|---|---|
| **Virtual proxy** | Lazy creation of an expensive object on first use |
| **Protection (access) proxy** | Authorisation / role checks |
| **Caching (smart) proxy** | Memoise results, reference counting, rate limiting, logging |
| **Remote proxy** | Local representative of an object in another address space (RPC stub) |
| **Smart reference / logging proxy** | Count usage, lock, audit on access |

## Implementation
One runnable file with: **virtual**, **protection**, **caching with TTL**, a **remote-proxy simulation** (stub that "marshals" calls), and a **dynamic proxy** using `__getattr__` that wraps any object (like Java's `java.lang.reflect.Proxy`).

```python
from __future__ import annotations
import threading
import time
from abc import ABC, abstractmethod


# -------------------------- Subject interfaces ---------------------------------
class Image(ABC):
    @abstractmethod
    def display(self) -> str: ...


class RealImage(Image):
    loads = 0

    def __init__(self, path: str):
        RealImage.loads += 1
        time.sleep(0.02)                              # expensive load
        self.path = path

    def display(self): return f"showing {self.path}"


# ---------------------------- 1) Virtual proxy ----------------------------------
class LazyImage(Image):
    def __init__(self, path: str):
        self._path = path
        self._real: RealImage | None = None
        self._lock = threading.Lock()

    def display(self) -> str:
        if self._real is None:                        # create on first use only
            with self._lock:
                if self._real is None:
                    self._real = RealImage(self._path)
        return self._real.display()


# ------------------- 2) Protection proxy + 3) Caching proxy ----------------------
class ReportService(ABC):
    @abstractmethod
    def report(self, month: str) -> str: ...


class RealReportService(ReportService):
    def __init__(self): self.db_hits = 0
    def report(self, month):
        self.db_hits += 1
        return f"report-{month}"


class ProtectionProxy(ReportService):
    def __init__(self, real: ReportService, role: str):
        self._real, self._role = real, role

    def report(self, month):
        if self._role != "admin":
            raise PermissionError(f"role '{self._role}' may not read reports")
        return self._real.report(month)


class CachingProxy(ReportService):
    def __init__(self, real: ReportService, ttl: float = 60.0, clock=time.monotonic):
        self._real, self._ttl, self._clock = real, ttl, clock
        self._cache: dict[str, tuple[float, str]] = {}
        self._lock = threading.Lock()
        self.hits = self.misses = 0

    def report(self, month):
        now = self._clock()
        with self._lock:
            entry = self._cache.get(month)
            if entry and now - entry[0] < self._ttl:
                self.hits += 1
                return entry[1]
        value = self._real.report(month)              # call outside lock (no blocking others)
        with self._lock:
            self.misses += 1
            self._cache[month] = (now, value)
        return value


# ---------------------------- 4) Remote proxy (simulated) -------------------------
class UserService(ABC):
    @abstractmethod
    def get_name(self, user_id: int) -> str: ...


class _Server:                                        # "other machine"
    def handle(self, method: str, args: tuple) -> str:
        if method == "get_name":
            return {1: "Asha", 2: "Ravi"}.get(args[0], "unknown")
        raise ValueError(method)


class UserServiceStub(UserService):                   # client-side proxy
    def __init__(self, server: _Server): self._server = server
    def get_name(self, user_id):
        # marshal -> network -> unmarshal (simulated); add timeout/retry here in real life
        return self._server.handle("get_name", (user_id,))


# ------------------ 5) Dynamic proxy: wrap ANY object via __getattr__ -------------
class LoggingProxy:
    def __init__(self, target):
        self._target = target
        self.log: list[str] = []

    def __getattr__(self, name):
        attr = getattr(self._target, name)
        if not callable(attr):
            return attr
        def wrapper(*a, **kw):
            self.log.append(f"{name}{a}")
            return attr(*a, **kw)
        return wrapper


if __name__ == "__main__":
    # virtual
    gallery = [LazyImage(f"img{i}.png") for i in range(5)]       # instant
    print("created gallery, loads so far:", RealImage.loads)
    print(gallery[0].display(), gallery[0].display(), "| loads:", RealImage.loads)

    # protection + caching, stacked (proxies are Decorator-like and compose)
    real = RealReportService()
    cached = CachingProxy(real, ttl=0.2)
    admin = ProtectionProxy(cached, "admin")
    guest = ProtectionProxy(cached, "guest")
    print(admin.report("jan"), admin.report("jan"), "| db hits:", real.db_hits,
          "| cache hits/misses:", cached.hits, cached.misses)
    try:
        guest.report("jan")
    except PermissionError as e:
        print("blocked:", e)
    time.sleep(0.25)
    admin.report("jan")
    print("after TTL expiry db hits:", real.db_hits)

    # remote
    print(UserServiceStub(_Server()).get_name(2))

    # dynamic
    lp = LoggingProxy([3, 1, 2])
    lp.append(0); lp.sort()
    print(lp.log, "->", lp._target)
```

## Real-world usage
- **Python:** `unittest.mock.Mock/MagicMock` (dynamic proxies), `weakref.proxy`, `functools.lru_cache`'s wrapper (caching), **Django lazy objects** (`SimpleLazyObject`, `lazy()`, `settings`, `reverse_lazy`, QuerySet lazy evaluation), **descriptors** and `@property` (access control), `multiprocessing.managers.BaseProxy`, **XML-RPC/gRPC stubs** (remote proxies), SQLAlchemy lazy-loaded relationships and `scoped_session` registry proxy.
- **Java:** `java.lang.reflect.Proxy` and CGLIB (Spring AOP `@Transactional`, `@Cacheable`, `@Async`, security annotations all use proxies), Hibernate lazy-loading proxies, RMI stubs, `Collections.unmodifiableList` (protection), `java.lang.ref`.
- **Infrastructure:** **reverse proxies/CDNs/API gateways** (Nginx, Envoy) are architectural proxies — caching, auth, rate-limit ([load balancers & reverse proxy](../../HLD/04-load-balancing-and-app-layer/01-load-balancers.md), [API gateway](../../HLD/04-load-balancing-and-app-layer/05-api-gateway.md), [CDN](../../HLD/03-networking-dns-cdn/02-content-delivery-networks.md)); **service-mesh sidecars** ([sidecar](../../HLD/10-cloud-design-patterns/01-design-and-implementation-patterns.md)); ORMs' lazy-loading; JS `Proxy` objects (Vue reactivity).
- **Interview problems:** [Rate limiter](../06-lld-problems/18-rate-limiter.md) (rate-limiting proxy), [Library management](../06-lld-problems/16-library-management.md) / [ATM](../06-lld-problems/14-atm.md) (protection checks), [Online shopping cart](../06-lld-problems/29-online-shopping-cart.md) (cached catalogue), [Music streaming](../06-lld-problems/31-music-streaming.md) (lazy/prefetch media loading), [Social network](../06-lld-problems/32-social-network.md) (privacy proxy), [Stack Overflow](../06-lld-problems/08-stack-overflow.md) (reputation-gated actions), [LRU cache](../06-lld-problems/13-lru-cache.md) (caching layer in front of a loader), [Logging framework](../06-lld-problems/05-logging-framework.md), [Stock brokerage](../06-lld-problems/30-stock-brokerage.md) (remote market-data stub).

## Pros / cons

| ✅ Pros | ❌ Cons |
|---|---|
| Control access without modifying the real class (OCP, SRP) | More classes/indirection; extra latency per call |
| Client unaware (same interface) — transparent laziness, caching, remoting | Behaviour can be surprising (hidden network calls, stale cache) |
| Manages lifecycle of the real subject (virtual/smart references) | Response may be delayed (first lazy call); error modes multiply |
| Can add cross-cutting concerns centrally (auth, audit, metrics) | Hard to debug with deep proxy stacks; identity/`isinstance`/`==` pitfalls |
| Enables remote transparency | "Transparency" over a network is a leaky abstraction (partial failure!) |

## Pattern vs look-alike patterns

| Pattern | Intent | Interface vs wrapped | Who creates the wrapped object? |
|---|---|---|---|
| **Proxy** | **Control access** to it | **Same** | Often the proxy itself (lazy) or a factory; client usually doesn't know |
| **[Decorator](04-decorator.md)** | **Add responsibilities** (stackable by the client) | **Same** | Client composes at runtime |
| **[Adapter](01-adapter.md)** | **Convert** one interface to another | **Different** | Wraps an existing incompatible object |
| **[Facade](05-facade.md)** | **Simplify** a subsystem | **New, simpler** | Facade owns/uses many objects |
| **[Flyweight](06-flyweight.md)** | Share instances | Same | Factory |
| **[Chain of Responsibility](../04-behavioral-patterns/10-chain-of-responsibility.md)** | First capable handler handles | Same | Handlers linked |
| **[Mediator](../04-behavioral-patterns/08-mediator.md)** | Coordinate peers | Peer-specific | — |

**Adapter vs Facade vs Proxy (one-liner):** Adapter *changes* the interface · Facade *simplifies* a subsystem · Proxy *keeps* the interface and *guards* the object.
**Decorator vs Proxy:** structurally the same; ask "does the wrapper **add a feature** the client opts into (Decorator) or **mediate access** to the object (Proxy)?" A proxy usually manages the subject's lifecycle; a decorator is handed an existing component.

## Thread-safety notes
- **Virtual proxy lazy init** is a classic check-then-act race → double-checked locking (as above) or eager init. In Java, mark the field `volatile`; in Python the lock around construction is enough.
- **Caching proxy:** protect the cache with a lock or use a thread-safe map; avoid holding the lock while calling the real subject (it serialises everything) — but then two threads may compute the same key concurrently (**cache stampede**). Fix with per-key locks/futures ("single-flight") — see [cache eviction & stampede](../../HLD/06-caching/03-eviction-and-invalidation.md).
- **Protection proxy:** authorisation checks must be on the *only* path to the subject; beware **TOCTOU** (permissions change between check and use), and leaking a reference to the real subject bypasses the proxy.
- **Remote proxy:** thread-safety of the stub/connection (pool it), timeouts, idempotent retries ([idempotency](../../HLD/07-asynchronism/04-idempotent-operations.md)), circuit breaking ([resiliency patterns](../../HLD/11-reliability-resiliency-security/02-resiliency-patterns.md)).
- **Reference counting/smart proxies:** use atomic counters or locks.
- `weakref.proxy` raises `ReferenceError` if the referent is collected — design for it.

## Interview Q&A

**1. What is the Proxy pattern and what are its types?**
A stand-in implementing the subject's interface to control access. Types: virtual (lazy), protection (auth), caching/smart, remote (RPC stub), logging/counting.

**2. Proxy vs Decorator?**
Both wrap same-interface objects. Decorator adds responsibilities that the client composes; Proxy controls access and generally owns/creates the real subject. Intent decides the name.

**3. Proxy vs Adapter vs Facade?**
Proxy: same interface, guards one object. Adapter: converts interface of one object. Facade: simpler interface over many objects.

**4. How does Spring `@Transactional` work?**
Spring wraps the bean in a dynamic proxy (JDK/CGLIB). The proxy begins a transaction, invokes the real method, then commits or rolls back. Consequence: **self-invocation** (calling another `@Transactional` method on `this`) bypasses the proxy, so the annotation isn't applied.

**5. How would you implement lazy loading of images in a gallery?**
`LazyImage` proxy implements `Image`; it constructs `RealImage` on first `display()`. The gallery holds proxies, so startup is instant and unviewed images never load. Use double-checked locking for thread-safety.

**6. How do you implement a rate-limiting proxy?**
Proxy wraps the service; before delegating it consults a [token bucket](../06-lld-problems/18-rate-limiter.md) keyed by caller; if no token → raise/return 429; else delegate. Combine with the [rate limiter problem](../06-lld-problems/18-rate-limiter.md).

**7. What are the risks of remote proxies?**
Pretending remote calls are local hides latency and partial failure (timeouts, duplicates). Expose async/timeouts, make operations idempotent, and surface network errors explicitly (the "fallacies of distributed computing").

**8. How does a caching proxy differ from a normal cache?**
It *is* the cache layer fronting the same interface — callers don't change; it handles key derivation, TTL, invalidation, and stampede protection. A "normal cache" may be an explicit dependency that callers consult.

**9. How do you make a proxy transparent in Python?**
Implement the same ABC/Protocol, or use `__getattr__` forwarding for dynamic delegation; be mindful that special methods (`__len__`, `__iter__`) aren't looked up via `__getattr__` on the instance, and `isinstance`/`==` won't match the real object.

**10. Pitfalls when stacking proxies?**
Order matters. If the cache sits *outside* the protection proxy, a cached response can be served to a caller who was never authorised. Put protection outermost and caching inside (as in the demo); place logging outermost if you want to audit denied calls too.

## Common mistakes
- ❌ Leaking the real subject reference (bypassing protection/caching).
- ❌ Forgetting thread-safety on lazy init and cache maps.
- ❌ Caching authorised responses and serving them to unauthorised users (wrong stack order).
- ❌ Proxy changes semantics (different exceptions, different return types) → violates LSP.
- ❌ Hiding network calls so callers don't handle timeouts/failures.
- ❌ Using a proxy where a simple Decorator/Strategy would do; or confusing the two in explanation.
- ❌ Not invalidating caches; unbounded cache growth.

## Cheat sheet
- **Intent:** same interface, controlled access.
- **Types:** virtual · protection · caching/smart · remote · logging.
- **vs Decorator:** guard/mediate vs enhance · **vs Adapter:** keep vs change interface · **vs Facade:** one object vs subsystem.
- **Auth outermost, cache inside;** lazy init needs double-checked locking.
- **Remote proxies lie about latency/failures** → timeouts, retries, idempotency.
- **Examples:** Spring AOP, Hibernate lazy, Django lazy objects, reverse proxy/CDN, gRPC stubs, `Mock`.
- **Related:** [Decorator](04-decorator.md) · [Adapter](01-adapter.md) · [Facade](05-facade.md) · [Flyweight](06-flyweight.md) · [Singleton](../02-creational-patterns/01-singleton.md)
