# Singleton Pattern

> **Category:** Creational · **Level:** Beginner → Intermediate · **Read time:** ~15 min
> **Prerequisites:** [OOP fundamentals](../01-foundations/02-oop-fundamentals.md), [SOLID](../01-foundations/04-solid-principles.md), [Concurrency fundamentals](../05-concurrency/01-concurrency-fundamentals.md)

## Intent
Ensure a class has **exactly one instance** and provide a **global access point** to it.

## Problem it solves
Some resources are conceptually unique within a process: a configuration registry, a connection-pool manager, a logger registry, a hardware-device handle. If every caller does `Config()` they each load the file again, diverge in state, or fight over the device.

**Before** — each caller builds its own copy; state diverges and work is duplicated:

```python
class Config:
    loads = 0

    def __init__(self):
        Config.loads += 1                   # imagine parsing a 5 MB file here
        self.values = {"env": "prod", "timeout": 30}


class PaymentService:
    def __init__(self):
        self.cfg = Config()                 # own copy


class ReportService:
    def __init__(self):
        self.cfg = Config()                 # another copy


if __name__ == "__main__":
    p, r = PaymentService(), ReportService()
    p.cfg.values["timeout"] = 5             # change in one place...
    print("same object?", p.cfg is r.cfg)           # False
    print("report sees timeout:", r.cfg.values["timeout"])   # 30 -> inconsistent
    print("config loaded", Config.loads, "times")
```

**Pain:** duplicated expensive work, inconsistent state, no single owner.

## Structure

```mermaid
classDiagram
    class Singleton {
        -instance: Singleton$
        -lock: Lock$
        -Singleton()
        +get_instance() Singleton$
        +operation()
    }
    class Client
    Client ..> Singleton : get_instance()
    Singleton --> Singleton : holds the one instance
```

Key elements: a **private constructor** (or construction guard), a **static slot** holding the instance, and a **static accessor** that creates lazily or returns the existing instance.

## Implementation
Python offers several idioms. All runnable below — the demo proves "same object" and hammers creation from 50 threads.

```python
import threading
from functools import lru_cache


# ---------- 1) Module-level singleton (most Pythonic) -------------------------
# A module is imported once per process; `settings = Settings()` at module level
# *is* a singleton. (Shown as a class + instance here.)
class _Settings:
    def __init__(self):
        self.values = {"env": "prod"}

settings = _Settings()


# ---------- 2) __new__ with double-checked locking ----------------------------
class Config:
    _instance = None
    _lock = threading.Lock()
    created = 0

    def __new__(cls, *args, **kwargs):
        if cls._instance is None:                  # 1st check (no lock, fast path)
            with cls._lock:
                if cls._instance is None:          # 2nd check (inside lock)
                    inst = super().__new__(cls)
                    inst._init_once()
                    cls._instance = inst           # publish AFTER fully built
        return cls._instance

    def _init_once(self):
        Config.created += 1
        self.values = {"env": "prod", "timeout": 30}


# ---------- 3) Metaclass: reusable for many classes ---------------------------
class SingletonMeta(type):
    _instances: dict = {}
    _lock = threading.Lock()

    def __call__(cls, *args, **kwargs):
        if cls not in cls._instances:
            with cls._lock:
                if cls not in cls._instances:
                    cls._instances[cls] = super().__call__(*args, **kwargs)
        return cls._instances[cls]


class Registry(metaclass=SingletonMeta):
    def __init__(self):
        self.items = []


# ---------- 4) Decorator / functools: lazy, simple ----------------------------
@lru_cache(maxsize=None)
def get_logger_registry():
    return {"root": "INFO"}


# ---------- 5) Enum singleton (serialization-safe in Java; fine here too) -----
from enum import Enum

class AppClock(Enum):
    INSTANCE = 1

    def now_label(self):
        return "tick"


if __name__ == "__main__":
    a, b = Config(), Config()
    print("same Config:", a is b, "| created:", Config.created)

    print("same Registry:", Registry() is Registry())
    print("module singleton:", settings is settings, get_logger_registry() is get_logger_registry())
    print("enum:", AppClock.INSTANCE is AppClock.INSTANCE, AppClock.INSTANCE.now_label())

    # concurrency check: 50 threads race to create the instance
    Config._instance = None
    Config.created = 0
    seen = set()

    def worker():
        seen.add(id(Config()))

    threads = [threading.Thread(target=worker) for _ in range(50)]
    [t.start() for t in threads]
    [t.join() for t in threads]
    print("distinct instances across 50 threads:", len(seen), "| created:", Config.created)
```

**Eager vs lazy:** eager (`instance = X()` at import) is simplest and inherently thread-safe; lazy saves startup cost but needs the locking above.

## Real-world usage
- **Python stdlib:** `logging.getLogger()` registry (`logging.root`), modules in `sys.modules`, `None`/`True` (language-level singletons), `decimal.getcontext()` per-thread context.
- **Java:** `Runtime.getRuntime()`, `java.awt.Desktop`, enum singletons (Effective Java Item 3). Spring beans are **singleton-scoped by default** — one per container, created by the container instead of a static accessor (the healthy version of the pattern).
- **Django:** `django.conf.settings` (lazy settings object), `django.db.connections` registry.
- **Interview problems:** [Logging framework](../06-lld-problems/05-logging-framework.md) (logger manager), [Parking lot](../06-lld-problems/01-parking-lot.md) (the lot itself — often over-used), [ATM](../06-lld-problems/14-atm.md) (cash dispenser inventory), [Elevator system](../06-lld-problems/15-elevator-system.md) (controller), [Vending machine](../06-lld-problems/02-vending-machine.md), [Rate limiter](../06-lld-problems/18-rate-limiter.md) (shared registry), [Pub-sub system](../06-lld-problems/17-pub-sub-system.md) (broker).

## Pros / cons

| ✅ Pros | ❌ Cons |
|---|---|
| Controlled single access point; saves memory/work | **Global mutable state** — hidden dependencies |
| Lazy initialisation possible | Hard to unit-test (state leaks between tests; can't substitute) |
| Natural for truly unique resources | Violates SRP (manages own lifecycle + business logic) |
| | Concurrency pitfalls; breaks with multiple processes/class-loaders |
| | Subclassing and parallel test execution become awkward |

**Modern advice:** prefer **one instance created at the composition root and injected** (DI container "singleton scope"). You still get a single instance, without the global. See [Object pool & dependency injection](06-object-pool-and-dependency-injection.md).

## Pattern vs look-alike patterns

| Pattern | Difference |
|---|---|
| **Static class / module of functions** | No instance, can't implement interfaces or be swapped; Singleton is an object that can polymorphically implement an interface |
| **Monostate (Borg)** | Many instances sharing one state dict; identity differs, state is shared |
| **Flyweight** ([Flyweight](../03-structural-patterns/06-flyweight.md)) | Many shared immutable *instances* keyed by value; Singleton = exactly one |
| **Object Pool** ([Pool](06-object-pool-and-dependency-injection.md)) | Limited *set* of reusable instances; Singleton = set of size 1 |
| **Factory / Registry** | Often *hold* a singleton; the Factory decides *what* to create, Singleton restricts *how many* |
| **Service Locator / DI singleton scope** | Container manages lifecycle; class itself is an ordinary class |

## Thread-safety notes
- **Naive lazy init** (`if inst is None: inst = X()`) is a **check-then-act race** → two instances.
- **Double-checked locking (DCL):** first check without lock (performance), second inside lock (correctness). In **Java** the field must be `volatile` (pre-JDK 5 broken; without `volatile`, another thread may see a partially constructed object due to instruction reordering). In **Python**, the GIL makes reference assignment atomic, but you still need the lock around the *check-and-construct* so construction happens once; publish the instance only after full construction (as above).
- **Safer Java idioms:** *initialization-on-demand holder* (static nested class — JVM guarantees lazy, thread-safe class init) and *enum singleton* (also serialization/reflection-safe).
- **Serialization/pickle/reflection** can create extra instances — implement `__reduce__`/`readResolve` or use an enum.
- **Multi-process / multi-JVM / multi-server:** a singleton is per *process* (or per class loader). "Exactly one globally" requires an external coordinator — leader election or a DB/Redis lock ([distributed locking](../../HLD/12-distributed-systems-advanced/05-distributed-locking-and-id-generation.md)).
- **Testing:** expose a reset hook or, better, inject the instance so tests build fresh ones.

## Interview Q&A

**1. What is Singleton and when would you use it?**
One instance per process with global access. Use for genuinely unique, shared resources — config, registry, hardware handle — when creating multiples would be wasteful or incorrect. Even then, I'd create it once and inject it.

**2. How do you make it thread-safe?**
Options: eager initialisation (module import), lazy with a lock, double-checked locking (volatile in Java), holder idiom (Java), enum singleton. In Python I'd use a module-level instance or DCL with a lock if lazy construction is required.

**3. Explain double-checked locking and why `volatile` is needed in Java.**
Check null without lock for speed, lock, check again, then create. Without `volatile`, the JMM allows publishing the reference before the constructor finishes (reordering), so another thread can read a half-built object. `volatile` forbids that reordering.

**4. Why is Singleton considered an anti-pattern by many?**
Hidden global state, tight coupling to the concrete class, poor testability, order-of-initialisation bugs, and it mixes lifecycle control into the class (SRP). DI "singleton scope" delivers the benefit without these costs.

**5. How would you test code that uses a Singleton?**
Avoid reaching for the global: pass it as a parameter/constructor argument and substitute a fake. If legacy code forces the global, add a `reset()` for tests or wrap access behind an interface.

**6. Singleton vs static class?**
A singleton is a real object: can implement interfaces, be passed around, lazily initialised, replaced in tests, and hold instance state. A static class cannot be polymorphic.

**7. Can Singleton be broken?**
Yes — reflection, serialization/pickling, cloning, multiple class loaders, multiple processes, and subclasses with public constructors. Mitigate: guard constructors, enum singleton, `__reduce__`, and acknowledge per-process scope.

**8. Singleton in a distributed system?**
One per process is trivial; one cluster-wide requires leader election (ZooKeeper/etcd/Raft) or a lease in a database/Redis, with fencing tokens to prevent two "leaders" acting after a pause.

**9. Which classes in your parking-lot design should be singletons?**
Arguably none by pattern; `ParkingLot` is created once in `main` and injected. A `PricingConfig` or `IdGenerator` may be single-instance via DI. Using static singletons would block testing multiple lots.

**10. Singleton vs Monostate/Borg?**
Borg lets many instances share state (`__dict__` shared); identity checks differ but behaviour is single. It avoids `__new__` tricks yet doesn't prevent construction.

## Common mistakes
- ❌ Lazy init with **no lock** (race creates two instances).
- ❌ Publishing the instance **before** it is fully initialised.
- ❌ Making everything a singleton ("Manager", "Service", "Utils") — usually a missing DI container.
- ❌ Storing request- or user-specific mutable state in a singleton (shared across threads).
- ❌ Forgetting that **pickle/deepcopy/multiprocessing** create new instances.
- ❌ Singletons that depend on other singletons in import-time cycles.
- ❌ Not mentioning testability and DI alternative in the interview.

## Cheat sheet
- **Intent:** one instance + global access.
- **Python idioms:** module-level object (preferred) · `__new__`/metaclass with lock · `lru_cache` factory.
- **Java idioms:** enum singleton · holder class · DCL with `volatile`.
- **Thread-safe lazy ⇒** lock around check-and-create; publish after construction.
- **Prefer:** DI container singleton scope over static `get_instance()`.
- **Per process only;** cluster-wide needs leader election/locks.
- **Related:** [Factory Method](02-factory-method.md) · [Abstract Factory](03-abstract-factory.md) · [Object pool & DI](06-object-pool-and-dependency-injection.md) · [Flyweight](../03-structural-patterns/06-flyweight.md) · [Pattern-to-problem matrix](../07-topic-mapping/03-pattern-to-problem-matrix.md)
