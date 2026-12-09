# LLD vs HLD and Clean API Design (Interfaces, Errors, Immutability, Testability, DI)

> **Roadmap node(s):** How to approach System Design? (bridge to LLD) · **Level:** Intermediate · **Read time:** ~30 min
> **Prerequisites:** [SOLID](04-solid-principles.md), [Other design principles](05-other-design-principles.md), [HLD: how to approach system design](../../HLD/01-foundations/02-how-to-approach-system-design.md)

## 1. TL;DR
- **HLD** decides *which components exist and how they talk* (services, databases, queues, scale). **LLD** decides *how one component is built* (classes, interfaces, algorithms, concurrency).
- The seam between them is the **API / interface**: HLD defines boundaries and contracts; LLD implements them behind clean abstractions.
- A good class API is **small, intention-revealing, hard to misuse**, with explicit **error semantics**, **immutable values**, and **injectable dependencies** (DI) for testability.
- Bridge both worlds in interviews: *"In LLD I model X; if this became a service, the same interface becomes an HTTP/gRPC contract and the in-memory repo becomes a DB."*
- Design errors deliberately: **exceptions for exceptional/programmer errors**, **result types** for expected domain failures, **idempotency** for retries.

## 2. Why this matters in interviews
Senior LLD rounds often start with "Design X" and end with "How would this scale to multiple machines?" Candidates who can say what stays (interfaces, domain model) and what changes (persistence, locking, idempotency) show **end-to-end thinking**. Conversely, HLD interviewers probe *"what does the service interface look like?"* — an LLD question. See [HLD topic mapping to LLD](../07-topic-mapping/02-hld-to-lld-bridge.md) and [roadmap → LLD map](../07-topic-mapping/01-roadmap-to-lld-map.md).

## 3. Core concepts (from first principles)

### 3.1 LLD vs HLD

| Dimension | HLD | LLD |
|---|---|---|
| Question | *What boxes and arrows?* | *What classes and methods?* |
| Unit | Services, DBs, queues, caches, CDNs | Classes, interfaces, functions, modules |
| Concerns | Scale, availability, consistency, latency, cost | Correctness, extensibility, readability, testability, thread-safety |
| Artifacts | Architecture diagram, capacity maths, API list, data model | Class/sequence/state diagrams, runnable code |
| Failure view | Node/zone/region failures | Invalid input, race conditions, invariants |
| Patterns | Sharding, CQRS, saga, circuit breaker | GoF patterns, SOLID |
| Typical prompt | "Design Twitter" | "Design a parking lot" |
| Overlap | Rate limiter, notification system, pub/sub, key-value store, cache — appear in **both** rounds with different depth |

Same problem, two lenses — **Rate limiter**: HLD → distributed counters in Redis, sliding window, per-region quotas ([HLD rate limiter](../../HLD/13-case-studies/03-rate-limiter.md)). LLD → `RateLimiter` interface, `TokenBucket`/`SlidingWindow` strategies, thread safety ([LLD rate limiter](../06-lld-problems/18-rate-limiter.md)).

### 3.2 The seam: interfaces & APIs
An **API** is the set of promises a module makes. Inside a process it's a class interface; across processes it's REST/gRPC ([RPC, gRPC, REST](../../HLD/03-networking-dns-cdn/04-rpc-grpc-rest-graphql.md)). Principles for both:
1. **Minimal surface** – every public method is a promise you must keep.
2. **Intention-revealing names** – `reserve_seat`, not `process`.
3. **Hard to misuse** – make illegal states unrepresentable (types, enums, constructors that validate).
4. **Consistent** – same naming, argument order, error style.
5. **Evolvable** – add optional params/new methods; avoid breaking changes (versioning, defaults).
6. **Explicit about side effects, ownership and failure.**

### 3.3 Error handling strategies
| Strategy | Use for | Example |
|---|---|---|
| **Exceptions** | Programmer errors, truly exceptional conditions, can't proceed | `ValueError`, `IllegalStateException` |
| **Domain exceptions** | Expected business failures where the caller must decide | `InsufficientFunds`, `SeatAlreadyBooked` |
| **Result / Either type** | Expected failures in hot paths or pipelines | `Ok(value) / Err(reason)` |
| **Optional / None** | "Absent is normal" | `find_by_id()` returning `None` |
| **Error codes** | Process/network boundaries (HTTP 4xx/5xx, gRPC status) | `409 Conflict` for double booking |
Principles: **fail fast**, **don't swallow**, **don't leak internals** (translate DB errors to domain errors), **keep exceptions typed**, **document them**, make operations **idempotent** when retried ([idempotency](../../HLD/07-asynchronism/04-idempotent-operations.md)).

### 3.4 Immutability
Value objects (`Money`, `TimeRange`, `Coordinate`) should be **immutable**: safe to share across threads, usable as dict keys, trivially cacheable, no aliasing bugs. Entities with identity (Order, Account) can be mutable but through **intention-revealing methods** that guard invariants. In Python: `@dataclass(frozen=True)`, `tuple`, `frozenset`, `NamedTuple`.

### 3.5 Testability & DI
- Depend on **abstractions** for anything non-deterministic or slow: **clock**, **random/ID generator**, **network**, **DB**, **file system**.
- **Constructor injection** is the default (explicit, immutable, no hidden globals). Setter/field injection hides dependencies; service locators hide them worse.
- Test pyramid: many unit tests over pure domain logic with fakes; few integration tests over real adapters.
- A **composition root** (usually `main`) wires the object graph once. See [Object pool & dependency injection](../02-creational-patterns/06-object-pool-and-dependency-injection.md).

## 4. How it works

```mermaid
flowchart LR
    subgraph HLD["HLD view"]
        C["Client"] --> GW["API Gateway"] --> BS["Booking Service"] --> DB[("DB")]
        BS --> Q[["Queue"]] --> NS["Notification Service"]
    end
    subgraph LLD["LLD view of Booking Service"]
        API["BookingController"] --> UC["BookingService<br/>(use-case)"]
        UC --> Repo["SeatRepository (port)"]
        UC --> Pay["PaymentGateway (port)"]
        UC --> Pub["EventPublisher (port)"]
        Repo -.-> SQL["SqlSeatRepository (adapter)"]
        Repo -.-> Mem["InMemorySeatRepository (test)"]
    end
    BS -. "zoom in" .-> API
```
This is the **ports-and-adapters (hexagonal)** shape: the domain/use-case code depends on *ports* (interfaces); infrastructure supplies *adapters* ([Adapter pattern](../03-structural-patterns/01-adapter.md)). Swapping SQL for in-memory in tests, or in-process calls for HTTP, doesn't touch the domain.

**Translating LLD to HLD ("what changes at scale?")**
| LLD construct | Distributed equivalent |
|---|---|
| In-memory `dict` repository | DB table / key-value store ([sharding](../../HLD/05-databases/04-sharding-and-partitioning.md)) |
| `threading.Lock` | DB row lock / optimistic version / [distributed lock](../../HLD/12-distributed-systems-advanced/05-distributed-locking-and-id-generation.md) |
| Observer / event bus | Message broker / [pub-sub](../../HLD/07-asynchronism/06-publish-subscribe.md) |
| Method call | RPC with timeouts, retries, idempotency keys |
| `Singleton` cache | [Distributed cache](../../HLD/06-caching/04-redis-and-distributed-caching.md) |
| Exception | Error code + retry policy + circuit breaker |

## 5. Real-world examples
- **Spring Boot**: `@RestController` → `@Service` → `@Repository` interface; Spring Data supplies adapters. Same layering in Django (views → services → managers/ORM) when teams adopt "service layer".
- **Stripe API**: idempotency keys on POST, typed errors, versioned dates — an API-design reference ([Stripe API docs](https://stripe.com/docs/api/idempotent_requests)).
- **Python stdlib**: `pathlib.Path` (immutable value), `datetime` (immutable), `logging` (injectable handlers), `unittest.mock`.
- **Java**: `java.time` immutable types replaced mutable `Date`/`Calendar` after years of bugs.
- Interview problems where the bridge shines: [Rate limiter](../06-lld-problems/18-rate-limiter.md), [Pub-sub system](../06-lld-problems/17-pub-sub-system.md), [Notification system](../06-lld-problems/24-notification-system.md), [Job scheduler](../06-lld-problems/36-job-scheduler.md), [Digital wallet](../06-lld-problems/22-digital-wallet.md).

## 6. Hands-on example
A **seat-booking service** designed with ports, immutable values, typed errors, an idempotency key, an injectable clock, and a fake-based test. Swapping the in-memory repository for SQL (or the call for HTTP) would not change `BookingService`.

```python
from __future__ import annotations
import threading
from dataclasses import dataclass
from datetime import datetime, timedelta
from enum import Enum
from typing import Callable, Protocol


# ---------- Immutable value objects ------------------------------------------
@dataclass(frozen=True)
class SeatId:
    row: str
    number: int

    def __post_init__(self):                                  # fail fast
        if not self.row or self.number <= 0:
            raise ValueError("invalid seat")


@dataclass(frozen=True)
class Booking:
    id: str
    seat: SeatId
    user: str
    expires_at: datetime


# ---------- Domain errors (typed, expected) ----------------------------------
class BookingError(Exception): ...
class SeatUnavailable(BookingError): ...


# ---------- Ports (abstractions owned by the domain) --------------------------
Clock = Callable[[], datetime]


class SeatRepository(Protocol):
    def try_hold(self, seat: SeatId, booking: Booking) -> bool: ...   # atomic CAS
    def get(self, booking_id: str) -> Booking | None: ...


class IdGenerator(Protocol):
    def next(self) -> str: ...


# ---------- Use-case / service ------------------------------------------------
class BookingService:
    HOLD = timedelta(minutes=5)

    def __init__(self, repo: SeatRepository, ids: IdGenerator, clock: Clock):
        self._repo, self._ids, self._clock = repo, ids, clock
        self._idem: dict[str, Booking] = {}                   # idempotency cache
        self._lock = threading.Lock()

    def hold(self, seat: SeatId, user: str, idempotency_key: str) -> Booking:
        with self._lock:                                      # key lookup + create atomic
            if idempotency_key in self._idem:                 # safe retry -> same result
                return self._idem[idempotency_key]
            b = Booking(self._ids.next(), seat, user, self._clock() + self.HOLD)
            if not self._repo.try_hold(seat, b):
                raise SeatUnavailable(f"{seat} already held")
            self._idem[idempotency_key] = b
            return b


# ---------- Adapters (infra) --------------------------------------------------
class InMemorySeatRepository:
    def __init__(self, clock: Clock):
        self._holds: dict[SeatId, Booking] = {}
        self._clock = clock
        self._lock = threading.Lock()

    def try_hold(self, seat: SeatId, booking: Booking) -> bool:
        with self._lock:
            cur = self._holds.get(seat)
            if cur and cur.expires_at > self._clock():         # still held
                return False
            self._holds[seat] = booking
            return True

    def get(self, booking_id: str) -> Booking | None:
        return next((b for b in self._holds.values() if b.id == booking_id), None)


class SeqIds:
    def __init__(self): self._n = 0
    def next(self) -> str:
        self._n += 1
        return f"B{self._n}"


class FakeClock:                                               # test double
    def __init__(self, now: datetime): self.now = now
    def __call__(self) -> datetime: return self.now
    def advance(self, **kw): self.now += timedelta(**kw)


if __name__ == "__main__":
    clock = FakeClock(datetime(2026, 1, 1, 12, 0))
    svc = BookingService(InMemorySeatRepository(clock), SeqIds(), clock)
    s = SeatId("A", 7)

    b1 = svc.hold(s, "asha", idempotency_key="req-1")
    b1_retry = svc.hold(s, "asha", idempotency_key="req-1")   # network retry
    assert b1 is b1_retry
    print("held:", b1.id, "until", b1.expires_at.time())

    try:
        svc.hold(s, "ravi", idempotency_key="req-2")
    except SeatUnavailable as e:
        print("expected:", e)

    clock.advance(minutes=6)                                  # hold expires deterministically
    b2 = svc.hold(s, "ravi", idempotency_key="req-3")
    print("after expiry ravi got:", b2.id)

    try:
        SeatId("", 0)
    except ValueError as e:
        print("invalid:", e)
```

**What to point out in an interview:** (1) no `datetime.now()` inside — time is injected; (2) domain depends only on `SeatRepository`/`IdGenerator` ports; (3) `try_hold` is an atomic compare-and-set — maps to `UPDATE ... WHERE status='FREE'` or Redis `SET NX` later; (4) idempotency key makes retries safe; (5) value objects are frozen.

## 7. Trade-offs & decision guide

| Decision | Option A | Option B | Choose A when |
|---|---|---|---|
| Errors | Exceptions | Result types | Failures are rare/unrecoverable locally |
| Dependencies | Constructor DI | Global singleton/service locator | Always A for testability |
| Interfaces | Many small ports | One big `Service` | Boundaries cross I/O |
| Mutability | Frozen values | Mutable objects | Value-like data, shared across threads |
| Layering | Hexagonal/ports | Direct framework calls | Non-trivial domain; small CRUD → keep simple |
| IDs/time | Injected | Inline `uuid4()/now()` | Needs deterministic tests |
| Sync vs async API | Blocking call | Future/callback/event | Latency-bound I/O; see [concurrency patterns](../05-concurrency/02-concurrency-patterns.md) |

## 8. Common pitfalls & anti-patterns
- ❌ Designing HLD boxes in an LLD round (or the reverse): answer at the **requested altitude** and offer to zoom.
- ❌ Leaking infrastructure types (`sqlalchemy.Row`, `HttpResponse`) through domain interfaces.
- ❌ **Boolean/flag arguments** (`save(x, True, False)`), long parameter lists → parameter objects / [Builder](../02-creational-patterns/04-builder.md).
- ❌ Returning `None` for errors and expecting callers to check; swallowing exceptions (`except: pass`).
- ❌ **Exceptions for control flow** in hot paths.
- ❌ Public setters on entities; exposing internal collections.
- ❌ Hidden global state/singletons, `datetime.now()` and `random()` inside logic.
- ❌ Non-idempotent operations in flows that retry.
- ⚠️ Over-layering a tiny problem with 5 interfaces (KISS/YAGNI).
- ⚠️ Breaking API compatibility silently (renaming params, changing semantics).

## 9. Interview question bank

| # | Question | Level | Where it shows up | What a strong answer covers |
|---|---|---|---|---|
| 1 | LLD vs HLD — difference with an example | Beginner | Opening | Altitude, artifacts, concerns; rate limiter both ways |
| 2 | How would your LLD design change if distributed? | Senior | Final follow-up | Persistence, locks→CAS, idempotency, events |
| 3 | What makes an API/class interface good? | Intermediate | Design critique | Minimal, intention-revealing, hard to misuse |
| 4 | Exceptions vs error codes vs Result types | Intermediate | Error handling | Context-dependent; boundary translation |
| 5 | Why inject the clock? | Beginner | Testing | Determinism, expiry/TTL tests |
| 6 | What is idempotency and how do you implement it at an API? | Senior | Payments/booking | Keys, dedupe store, safe retries |
| 7 | Constructor vs setter injection | Beginner | DI | Required deps, immutability |
| 8 | Why immutable value objects? | Intermediate | Concurrency | Thread-safety, hashing, no aliasing |
| 9 | Hexagonal architecture in one minute | Senior | Architecture | Ports/adapters, dependency direction |
| 10 | How do you keep your service interface evolvable? | Senior | API design | Additive changes, versioning, defaults |
| 11 | How do you test a class that calls an external payment gateway? | Intermediate | Testability | Port + fake/mock; contract tests |

## 10. Worked answers

### Q: "You've designed this in-memory. How would it work across multiple servers?"
**Model answer.** "The class interfaces stay; infrastructure behind them changes. (1) State: the in-memory repo becomes a database table; the atomic `try_hold` becomes a conditional update (`UPDATE seats SET status='HELD' WHERE id=? AND status='FREE'`) or Redis `SET NX EX` so only one request wins across nodes. (2) Locks: the process-local `threading.Lock` is replaced by those atomic DB/Redis operations, or optimistic versioning — no long-held distributed lock. (3) Retries: clients and gateways retry, so each mutating call takes an idempotency key stored with TTL. (4) Time: use the DB/server clock or fencing tokens, not client clocks. (5) Events: the in-process observer becomes a broker topic with at-least-once delivery and idempotent consumers. (6) Failure: wrap network calls in timeouts, retries with backoff and a circuit breaker."
**Follow-ups:** *Why not a distributed lock?* → Adds failure modes; atomic conditional writes are simpler and safer. *What did not change?* → Domain objects, use-case code, test suite (fakes still work).

### Q: How do you decide between exceptions and Result types?
**Model answer.** "Exceptions for invariants and conditions the caller can't reasonably handle (invalid arguments, corrupted state) — they unwind to a boundary handler. For expected business outcomes in the normal flow — 'seat taken', 'insufficient funds' — I either use dedicated domain exceptions the caller catches deliberately or a `Result` type if there are many such outcomes in a pipeline and I want the compiler/linters to force handling. At service boundaries I translate to protocol-level codes (409, 422). Whatever I pick I keep it consistent and I never swallow errors."
**Follow-ups:** *Checked vs unchecked?* → Checked forces handling but leaks through layers; most modern code prefers unchecked + clear docs. *Performance?* → Exceptions are costly if used as routine control flow.

### Q: What does "hard to misuse" mean for a class API?
**Model answer.** "Callers should find the right use obvious and the wrong use impossible or loud. Examples: constructors that validate (`SeatId('',0)` fails), enums instead of strings, immutable values, builders for objects with many optionals, methods named for intent (`hold` then `confirm` rather than `setStatus`), no temporal coupling (`init()` must be called first) — pass required collaborators to the constructor. If a method requires a particular call order, a [State](../04-behavioral-patterns/05-state.md)/[Builder](../02-creational-patterns/04-builder.md) can enforce it in the type system."
**Follow-ups:** *Temporal coupling example?* → `conn.open(); conn.send()`; fix: a context manager. *Boolean flags?* → Replace with separate methods or enums.

## 11. Interviewer's perspective
- **Probing:** can you operate at the right altitude and *move between altitudes* when asked? Do you think about contracts, failure, and testability?
- 🟢 Green flags: states assumptions about distribution; interfaces owned by the domain; typed errors; idempotency mentioned for retried writes; injectable time/ID; knows what changes when scaling out.
- 🔴 Red flags: answers an LLD prompt with Kafka and sharding; or an HLD prompt with class diagrams; global singletons; swallow-all `except`; mutable shared state without protection.
- **Typical follow-up chain:** "Make it thread-safe" → "Now run it on 10 servers" → "Client retries on timeout — what happens?" → "How do you test the expiry logic?"

## 12. Cheat sheet
- HLD = boxes & scale; LLD = classes & correctness; **interfaces are the seam**.
- Ports (interfaces) owned by the domain; adapters implement them.
- Inject **clock, IDs, I/O**; constructor injection by default.
- Immutable values; mutate entities only via intention-revealing methods.
- Domain errors typed; translate at boundaries; never swallow.
- Retried writes need **idempotency keys**.
- Lock → atomic conditional write when distributing.
- "Hard to misuse": validate early, enums over strings, no temporal coupling.

## 13. Further reading
- Alistair Cockburn, [*Hexagonal architecture*](https://alistair.cockburn.us/hexagonal-architecture/).
- Joshua Bloch, [*How to Design a Good API and Why it Matters*](https://www.youtube.com/watch?v=aAb7hSCtvGw) (Google Tech Talk).
- [Stripe: idempotent requests](https://stripe.com/docs/api/idempotent_requests) · [Google API Design Guide](https://cloud.google.com/apis/design).
- Martin Fowler, [*Dependency Injection patterns*](https://martinfowler.com/articles/injection.html).
- HLD companions: [How to approach system design](../../HLD/01-foundations/02-how-to-approach-system-design.md), [Message queues](../../HLD/07-asynchronism/01-message-queues.md).
- Next: [Creational patterns](../02-creational-patterns/README.md) · Module index: [README](README.md)
