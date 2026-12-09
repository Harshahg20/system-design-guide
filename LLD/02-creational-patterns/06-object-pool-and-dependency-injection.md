# Object Pool Pattern & Dependency Injection

> **Category:** Creational (Object Pool) + Design technique (DI / IoC) · **Level:** Intermediate · **Read time:** ~20 min
> **Prerequisites:** [Singleton](01-singleton.md), [Factory Method](02-factory-method.md), [SOLID (DIP)](../01-foundations/04-solid-principles.md), [Concurrency fundamentals](../05-concurrency/01-concurrency-fundamentals.md)

This file covers two related ideas that finish the creational toolbox: **how objects are reused** (Object Pool) and **how objects get their collaborators** (Dependency Injection — the modern replacement for most Singletons and many factories).

---

# Part A — Object Pool

## Intent
Keep a set of **pre-created, reusable objects** that clients *borrow* and *return*, instead of creating and destroying them on each use. A bounded pool also **limits concurrency** on a scarce resource.

## Problem it solves
Some objects are **expensive to create** (DB connections: TCP + TLS + auth; threads; large buffers; GPU contexts) or **scarce** (licences, ports). Creating one per request is slow and can exhaust the resource.

**Before** — a connection per query: setup cost every time, and no cap on total connections:

```python
import time


class Connection:
    opened = 0

    def __init__(self):
        time.sleep(0.02)                    # TCP + TLS + auth handshake
        Connection.opened += 1

    def query(self, sql): return f"result({sql})"

    def close(self): pass


def handle_request(i):
    conn = Connection()                     # ❌ pay handshake each time
    try:
        return conn.query(f"SELECT {i}")
    finally:
        conn.close()


if __name__ == "__main__":
    t0 = time.perf_counter()
    for i in range(20):
        handle_request(i)
    print(f"20 requests, {Connection.opened} connections opened, {time.perf_counter()-t0:.2f}s")
```

## Structure

```mermaid
classDiagram
    class ObjectPool~T~ {
        -idle: Queue~T~
        -max_size: int
        -created: int
        +acquire(timeout) T
        +release(obj)
        +close()
    }
    class PooledObject {
        <<interface>>
        +reset()
        +is_healthy() bool
    }
    class Client
    ObjectPool o-- PooledObject : manages
    Client --> ObjectPool : acquire / release
```

## Implementation
A thread-safe bounded pool with **blocking acquire + timeout**, **lazy creation up to max**, **health check on borrow**, **reset on return**, and a **context manager** so objects are always returned (even on exceptions).

```python
from __future__ import annotations
import queue
import threading
import time
from contextlib import contextmanager
from typing import Callable, Generic, TypeVar

T = TypeVar("T")


class PoolExhausted(Exception):
    pass


class ObjectPool(Generic[T]):
    def __init__(self, factory: Callable[[], T], max_size: int = 3,
                 reset: Callable[[T], None] = lambda o: None,
                 healthy: Callable[[T], bool] = lambda o: True):
        self._factory, self._reset, self._healthy = factory, reset, healthy
        self._idle: queue.LifoQueue[T] = queue.LifoQueue()   # LIFO keeps hot objects hot
        self._max = max_size
        self._created = 0
        self._lock = threading.Lock()

    def acquire(self, timeout: float = 1.0) -> T:
        while True:
            try:
                obj = self._idle.get_nowait()
            except queue.Empty:
                with self._lock:
                    if self._created < self._max:           # lazily grow
                        self._created += 1
                        grow = True
                    else:
                        grow = False
                if grow:
                    try:
                        return self._factory()
                    except Exception:
                        with self._lock:
                            self._created -= 1
                        raise
                try:                                        # at capacity: wait
                    obj = self._idle.get(timeout=timeout)
                except queue.Empty:
                    raise PoolExhausted(f"no object available within {timeout}s")
            if self._healthy(obj):
                return obj
            with self._lock:                                # discard broken object
                self._created -= 1

    def release(self, obj: T) -> None:
        self._reset(obj)                                    # scrub state before reuse
        self._idle.put(obj)

    @contextmanager
    def borrow(self, timeout: float = 1.0):
        obj = self.acquire(timeout)
        try:
            yield obj
        finally:
            self.release(obj)

    @property
    def created(self) -> int:
        return self._created


class Connection:
    opened = 0

    def __init__(self):
        time.sleep(0.02)
        Connection.opened += 1
        self.in_tx = False

    def query(self, sql): return f"result({sql})"


if __name__ == "__main__":
    pool = ObjectPool(Connection, max_size=3, reset=lambda c: setattr(c, "in_tx", False))

    t0 = time.perf_counter()
    results = []

    def request(i):
        with pool.borrow(timeout=2) as conn:
            time.sleep(0.01)                               # simulate work
            results.append(conn.query(f"SELECT {i}"))

    threads = [threading.Thread(target=request, args=(i,)) for i in range(20)]
    [t.start() for t in threads]
    [t.join() for t in threads]
    print(f"20 requests, only {Connection.opened} connections opened (max 3), "
          f"{time.perf_counter()-t0:.2f}s, results={len(results)}")

    # exhaustion behaviour
    a, b, c = pool.acquire(), pool.acquire(), pool.acquire()
    try:
        pool.acquire(timeout=0.1)
    except PoolExhausted as e:
        print("exhausted:", e)
    for o in (a, b, c):
        pool.release(o)
```

**Real-world usage of pooling**
- **Python:** `concurrent.futures.ThreadPoolExecutor` / `ProcessPoolExecutor`, `multiprocessing.Pool`, SQLAlchemy `QueuePool`, `psycopg_pool`, `urllib3`/`requests.Session` connection pools (`HTTPAdapter(pool_maxsize=…)`), `asyncio` semaphore-bounded clients, **string interning / small-int cache** (flyweight-like).
- **Java:** HikariCP/c3p0/DBCP connection pools, `ExecutorService` thread pools, Apache Commons Pool, Netty `ByteBuf` pooling, `ThreadLocal` caches.
- **Others:** Django `CONN_MAX_AGE` (persistent connections) and pgBouncer, gRPC channel reuse, game-engine bullet/particle pools to avoid GC pauses.
- **Interview problems:** [Parking lot](../06-lld-problems/01-parking-lot.md) (spots as a pool of reusable resources), [Job scheduler](../06-lld-problems/36-job-scheduler.md) (worker pool), [Call center](../06-lld-problems/11-call-center.md) (agent pool), [Hash map](../06-lld-problems/12-hash-map.md) / [Rate limiter](../06-lld-problems/18-rate-limiter.md) (bounded resources), [Elevator system](../06-lld-problems/15-elevator-system.md) (a pool of cars).

**Pool pros/cons:** ✅ amortises creation cost, caps resource usage, predictable latency · ❌ stale/leaked objects, state leakage between borrowers (must reset), complexity (sizing, timeouts), memory held while idle, and with modern cheap allocators/GC often **not worth it** for lightweight objects.

---

# Part B — Dependency Injection (DI) & Inversion of Control (IoC)

## Intent
A class should **receive** its collaborators from the outside instead of creating or looking them up itself. A **composition root** (or DI container) wires the object graph. This is the practical implementation of the **Dependency Inversion Principle** ([SOLID](../01-foundations/04-solid-principles.md)).

## Problem it solves
Classes that `new` their dependencies or call `Singleton.getInstance()` are **tightly coupled and untestable**; swapping implementations means editing the class.

**Before:**

```python
class SmtpClient:
    def send(self, to, body):
        raise ConnectionError("no network in tests")      # real I/O


class SignupService:
    def __init__(self):
        self.mailer = SmtpClient()                         # ❌ hard-wired

    def signup(self, email):
        self.mailer.send(email, "welcome")                 # untestable without network
        return "ok"


if __name__ == "__main__":
    try:
        SignupService().signup("a@x.com")
    except ConnectionError as e:
        print("cannot test:", e)
```

## Structure

```mermaid
flowchart LR
    Main["Composition root (main / container)"] -->|creates| Repo["SqlUserRepo"]
    Main -->|creates| Mail["SmtpMailer"]
    Main -->|"injects"| SVC["SignupService"]
    SVC -->|depends on| IRepo["UserRepository (abstraction)"]
    SVC -->|depends on| IMail["Mailer (abstraction)"]
    Repo -.->|implements| IRepo
    Mail -.->|implements| IMail
```

## Implementation
Constructor injection, a fake for tests, and a **tiny DI container** (register providers, singleton vs transient scope, auto-wiring through type hints) so you can discuss containers without a framework.

```python
from __future__ import annotations
import inspect
from typing import Callable, Protocol, TypeVar, get_type_hints

T = TypeVar("T")


# --------- abstractions (ports) -----------------------------------------------
class Mailer(Protocol):
    def send(self, to: str, body: str) -> None: ...


class UserRepository(Protocol):
    def add(self, email: str) -> None: ...
    def exists(self, email: str) -> bool: ...


# --------- the service: pure constructor injection -----------------------------
class SignupService:
    def __init__(self, repo: UserRepository, mailer: Mailer):
        self._repo, self._mailer = repo, mailer

    def signup(self, email: str) -> str:
        if self._repo.exists(email):
            return "duplicate"
        self._repo.add(email)
        self._mailer.send(email, "welcome")
        return "ok"


# --------- implementations -------------------------------------------------------
class InMemoryUserRepo:
    def __init__(self): self._users: set[str] = set()
    def add(self, email): self._users.add(email)
    def exists(self, email): return email in self._users


class ConsoleMailer:
    def send(self, to, body): print(f"mail -> {to}: {body}")


class FakeMailer:                                  # test double
    def __init__(self): self.sent: list[tuple[str, str]] = []
    def send(self, to, body): self.sent.append((to, body))


# --------- a minimal DI container -------------------------------------------------
class Container:
    def __init__(self):
        self._providers: dict[type, tuple[Callable[[], object], bool]] = {}
        self._singletons: dict[type, object] = {}

    def register(self, abstraction: type, impl: Callable[..., object], singleton: bool = True):
        self._providers[abstraction] = (impl, singleton)

    def resolve(self, abstraction: type[T]) -> T:
        if abstraction in self._singletons:
            return self._singletons[abstraction]        # type: ignore[return-value]
        impl, singleton = self._providers.get(abstraction, (abstraction, False))
        hints = get_type_hints(impl.__init__) if inspect.isclass(impl) else get_type_hints(impl)
        hints.pop("return", None)
        deps = {name: self.resolve(tp) for name, tp in hints.items()}   # auto-wire
        obj = impl(**deps)
        if singleton:
            self._singletons[abstraction] = obj
        return obj                                      # type: ignore[return-value]


if __name__ == "__main__":
    # Production wiring (composition root)
    c = Container()
    c.register(UserRepository, InMemoryUserRepo, singleton=True)
    c.register(Mailer, ConsoleMailer, singleton=True)
    svc = c.resolve(SignupService)
    print(svc.signup("a@x.com"), svc.signup("a@x.com"))

    # Test wiring: no container needed, just pass fakes
    fake = FakeMailer()
    test_svc = SignupService(InMemoryUserRepo(), fake)
    assert test_svc.signup("b@x.com") == "ok" and fake.sent == [("b@x.com", "welcome")]
    print("unit test passed; mail captured:", fake.sent)
```

**Injection styles:** **constructor** (preferred — required deps explicit, object always valid, immutable), **setter/property** (optional deps), **method/parameter** (per-call dependency), **interface/field injection** (frameworks; hides dependencies, harder to test). **Scopes:** singleton (one per container), transient (new each time), request/session scoped.

**Service Locator** (`registry.get(Mailer)` inside business code) is a *different, weaker* idea: the class still reaches out for dependencies, hiding them from its signature.

## Real-world usage
- **Spring Framework / Spring Boot** (`@Autowired`, constructor injection, scopes `singleton`/`prototype`/`request`), **Google Guice / Dagger** (compile-time), **ASP.NET Core** built-in DI, **Angular** injector, **NestJS**.
- **Python:** FastAPI `Depends(...)`, `dependency-injector`, `injector`, pytest **fixtures** (DI for tests), Django `settings`-driven backends, simply passing arguments in `main()` (often enough — "pure DI").
- **Interview problems:** every design that says "swap pricing/notification/storage": [Parking lot](../06-lld-problems/01-parking-lot.md), [Notification system](../06-lld-problems/24-notification-system.md), [Rate limiter](../06-lld-problems/18-rate-limiter.md), [Logging framework](../06-lld-problems/05-logging-framework.md), [Digital wallet](../06-lld-problems/22-digital-wallet.md), [Pub-sub system](../06-lld-problems/17-pub-sub-system.md).

## Pros / cons (DI)

| ✅ Pros | ❌ Cons |
|---|---|
| Testability: inject fakes/mocks | Indirection; "where does this come from?" |
| Loose coupling; swap implementations/config per environment | Container "magic" (reflection, annotations) can obscure wiring and fail at runtime |
| Explicit dependencies (constructor signature documents them) | Many constructor params signal an SRP violation (a feature, not a bug) |
| Singleton lifetime without global state | Overkill for tiny scripts; pure manual DI is often enough |

## Pattern vs look-alike patterns

| Concept | Difference |
|---|---|
| **DI vs [Factory](02-factory-method.md)** | DI hands you ready objects at construction; a factory is something you *call* at runtime to make new ones (inject a factory when you need many/just-in-time) |
| **DI vs Service Locator** | Locator is pulled from inside the class (hidden dependency); DI pushes from outside (visible) |
| **DI vs [Singleton](01-singleton.md)** | DI container's singleton *scope* = single instance without static access or global state |
| **DIP vs DI vs IoC** | DIP = principle (depend on abstractions); DI = technique (inject); IoC = framework calls your code / container controls creation (Hollywood Principle) |
| **Object Pool vs Singleton vs [Flyweight](../03-structural-patterns/06-flyweight.md)** | Pool = N reusable *mutable* resources borrowed exclusively; Singleton = 1; Flyweight = many references to *shared immutable* instances |
| **Pool vs cache** | Pool objects are *exclusively* checked out and must be reset; cache entries are shared read-mostly data |

## Thread-safety notes
**Pool**
- Borrow/return must be **atomic**: use thread-safe queues (`queue.Queue`) and a lock around the `created` counter (as above) — otherwise you can exceed `max_size` or leak.
- **Always return in `finally`** / context manager; leaked objects permanently shrink the pool. Add acquire **timeouts** and optionally max-lifetime/idle eviction and leak detection.
- **Reset state** on release; don't hand out an object still referenced by the previous borrower (use-after-release bug).
- Avoid **deadlock**: a thread holding a pooled object while waiting for another from the same pool (nested borrows with small pools) can starve itself.
- Prefer LIFO for cache locality; FIFO for even wear.

**DI**
- Singleton-scoped objects are **shared across threads → must be stateless or thread-safe**. Request-scoped objects must not leak into singletons ("captive dependency").
- Container resolution itself: make `resolve` thread-safe (lock/`setdefault`) if resolving lazily at runtime; commonly everything is wired at startup, then read-only.

## Interview Q&A

**1. What is dependency injection and why use it?**
Supplying a class's collaborators from outside (constructor, setter, parameter). It decouples classes from concrete implementations, makes dependencies explicit, and enables unit testing with fakes — it's how you implement DIP.

**2. DIP vs DI vs IoC?**
DIP: high-level modules depend on abstractions. DI: a technique to provide those dependencies. IoC: control of object creation/flow is inverted to a framework/container.

**3. Constructor vs setter injection?**
Constructor: mandatory dependencies, immutability, object is never half-built — preferred. Setter: optional dependencies or cyclic graphs (a smell). Avoid field injection for testability.

**4. Service Locator vs DI?**
Locator hides dependencies inside class code and couples it to the locator; DI exposes them in the constructor. Locator can be OK at framework edges, not inside domain logic.

**5. How does DI replace Singleton?**
Create the single instance at the composition root and inject it. You keep one instance but remove the global access, so tests can inject alternatives.

**6. What is a captive dependency?**
A longer-lived object (singleton) holding a shorter-lived one (request-scoped), leaking per-request state across requests/threads. Fix scope mismatch or inject a factory/provider.

**7. When use an object pool?**
When creation is costly or the resource is scarce/limited (DB/HTTP connections, threads, big buffers). Don't pool cheap objects — allocation+GC is faster than pool synchronisation.

**8. How do you size a connection pool?**
Start from concurrency × DB capacity: roughly `connections ≈ (core_count × 2) + effective_spindles` for the DB (HikariCP's guidance) and cap per-app instance so *total across instances* ≤ DB `max_connections`; measure latency under load. Too large = DB thrash; too small = queueing.

**9. What goes wrong with pooled objects?**
Leaks (not returned), stale/broken connections (need validation/eviction), state leakage across borrowers (reset!), deadlocks from nested acquires, and thundering herd on exhaustion (timeouts + back-pressure; see [back pressure](../../HLD/07-asynchronism/03-back-pressure.md)).

**10. Pool vs thread-per-request?**
Thread pool bounds concurrency and amortises thread creation; unbounded thread-per-request risks resource exhaustion. In Python, threads for I/O, processes for CPU due to the GIL, or async I/O.

## Common mistakes
- ❌ **Pool:** forgetting to release on exceptions; unbounded growth; no timeout; no health check; not resetting state.
- ❌ **DI:** injecting the container itself everywhere (service locator in disguise); too many constructor params; circular dependencies; injecting concrete classes instead of abstractions; hiding I/O/time/randomness inside classes.
- ❌ Using a container for a 3-class interview solution — just pass objects in `main`.
- ❌ Confusing Spring's "prototype scope" with the Prototype pattern.
- ❌ Mutable state in singleton-scoped services.

## Cheat sheet
- **Pool:** borrow → use → return (`with pool.borrow()`); bounded, timeout, reset, health-check.
- **Pool when:** expensive/scarce; **not** for cheap objects.
- **DI:** constructor injection of abstractions; wire at **composition root**.
- **DIP** = principle · **DI** = technique · **IoC** = control inverted to container.
- **Locator ≠ DI**; avoid hidden dependencies.
- **Singleton scope** (DI) > static singleton.
- **Inject:** clock, ID generator, I/O, network → deterministic tests.
- **Related:** [Singleton](01-singleton.md) · [Factory Method](02-factory-method.md) · [Abstract Factory](03-abstract-factory.md) · [Flyweight](../03-structural-patterns/06-flyweight.md) · [Proxy](../03-structural-patterns/07-proxy.md) · [LLD vs HLD & API design](../01-foundations/07-lld-vs-hld-and-api-design.md)
