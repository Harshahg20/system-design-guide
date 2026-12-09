# Design a Pub-Sub System (LLD)

> **Difficulty:** Medium–Hard · **Frequently reported at:** Amazon, Uber, Atlassian, PhonePe-style machine-coding rounds (in-memory pub/sub, event bus and message-queue variants are common) · **Time budget:** 60 min
> **Patterns used:** [Observer](../04-behavioral-patterns/02-observer.md) (subscribers), [Strategy](../04-behavioral-patterns/03-strategy.md) (overflow policy), [Mediator](../04-behavioral-patterns/08-mediator.md) (the broker decouples publishers/subscribers), [Command](../04-behavioral-patterns/04-command.md) (messages as objects)
> **Roadmap topic mapped:** Publish/Subscribe, Message Queues, Back Pressure → [roadmap → LLD map](../07-topic-mapping/01-roadmap-to-lld-map.md) · **HLD companions:** [Pub/Sub](../../HLD/07-asynchronism/06-publish-subscribe.md), [Distributed message queue](../../HLD/13-case-studies/23-distributed-message-queue-kafka.md), [Back pressure](../../HLD/07-asynchronism/03-back-pressure.md)

## 1. Problem statement & clarifying questions

Build an **in-process message broker**. Publishers send messages to named **topics**; every subscriber registered for a topic receives each message **asynchronously**, without publishers knowing who they are.

| Question | Why it matters | Assumed answer |
|---|---|---|
| In-process or distributed? | Scope | In-process (single JVM-like process); distributed is a follow-up |
| Delivery guarantee? | Retries, duplicates | At-least-once with retry + DLQ; subscribers should be idempotent |
| Ordering? | Queue design | FIFO **per subscriber** (per topic), none across subscribers |
| Slow subscriber behaviour? | Back-pressure | Bounded queue with a configurable overflow policy |
| Wildcards / filters? | Matching | `orders.*` patterns + optional content filter |
| Persistence / replay? | Log vs queue | Out of scope (mention Kafka-style log) |
| Message size, throughput? | Data structures | Small messages, thousands/s |
| Subscribe/unsubscribe at runtime? | Concurrency | Yes, thread-safe |

## 2. Requirements

**Functional**
- `subscribe(topic_pattern, subscriber)`, `unsubscribe`, `publish(topic, payload)`.
- Fan-out: every matching subscriber gets every message.
- Async delivery: `publish` returns quickly regardless of subscriber speed.
- Failed handler → retry N times → **dead-letter queue** (DLQ).
- Graceful shutdown: drain in-flight messages.

**Non-functional**
- **Isolation:** one slow/crashing subscriber must not delay or kill others.
- **Per-subscriber FIFO** ordering.
- **Bounded memory** → back-pressure policy (block / drop / dead-letter).
- Thread-safe subscribe/publish concurrently.

**Out of scope:** persistence, partitioning, consumer groups across processes, exactly-once.

## 3. Actors & use cases

| Actor | Use cases |
|---|---|
| Publisher | Publish to a topic; optionally add headers |
| Subscriber | Register interest (exact/wildcard, filter), handle messages, unsubscribe |
| Operator | Inspect DLQ, replay, drain/stop the broker |

## 4. Core entities & relationships

```mermaid
classDiagram
    class Broker {
        -list subscriptions
        -list dead_letters
        +subscribe(pattern, subscriber, options) Subscription
        +unsubscribe(subscription)
        +publish(topic, payload) int
        +drain()
        +close()
    }
    class Subscription {
        -Queue q
        -Thread worker
        -OverflowPolicy overflow
        +offer(msg)
    }
    class Subscriber {
        <<interface>>
        +on_message(msg)
    }
    class Message {
        +id
        +topic
        +payload
        +headers
    }
    class OverflowPolicy {
        <<enumeration>>
        BLOCK
        DROP_NEWEST
        DEAD_LETTER
    }
    Broker o-- Subscription
    Subscription --> Subscriber : delivers to
    Subscription --> OverflowPolicy
    Broker ..> Message : creates
    Subscription ..> Message : queues
```

```mermaid
sequenceDiagram
    participant P as Publisher
    participant B as Broker
    participant Q1 as Sub A queue
    participant Q2 as Sub B queue
    P->>B: publish("orders.created", payload)
    B->>B: snapshot matching subscriptions
    B->>Q1: offer(msg)
    B->>Q2: offer(msg)
    B-->>P: returns fan-out count
    Q1-->>Q1: worker thread: on_message (retry x3)
    Q2-->>Q2: worker thread: on_message (slow, independent)
```

**Responsibilities (SRP):** `Broker` = registry + routing; `Subscription` = *one subscriber's* queue, worker, retry and overflow handling; `Subscriber` = user code; `Message` = immutable envelope.

## 5. Design decisions & patterns

**One queue + one worker per subscription** is the core decision:

| Design | Isolation | Ordering | Cost | Verdict |
|---|---|---|---|---|
| Publisher calls subscribers synchronously | ❌ slow sub blocks publisher | ✅ | none | Fine for UI events, not a broker |
| Single shared queue + thread pool | ❌ head-of-line blocking; ordering lost | ❌ | cheap | No |
| **Queue + worker per subscription** | ✅ | ✅ per subscriber | one thread each | ✅ chosen |
| Asyncio tasks per subscriber | ✅ | ✅ | very cheap | Best at high subscriber counts; same shape |

| Pattern | Where | Why |
|---|---|---|
| [**Observer**](../04-behavioral-patterns/02-observer.md) | `Subscriber.on_message` | Classic publish/subscribe contract. Difference from textbook Observer: here the subject is a **topic** and delivery is **asynchronous** through a broker |
| [**Mediator**](../04-behavioral-patterns/08-mediator.md) | `Broker` | Publishers and subscribers never reference each other |
| [**Strategy**](../04-behavioral-patterns/03-strategy.md) | `OverflowPolicy`, per-subscription retry | Different consumers need different loss/latency trade-offs |
| **Sentinel / poison pill** | `_STOP` | Clean worker shutdown through the same queue |
| **Snapshot under lock** | `publish` | Never block on a full queue while holding the registry lock |

**Delivery semantics:** a handler exception triggers up to `max_attempts` retries with exponential backoff; after that the message lands in the **DLQ** with the reason. That's *at-least-once* – a handler that crashed after side effects may see the message again, so handlers should be idempotent ([idempotent operations](../../HLD/07-asynchronism/04-idempotent-operations.md)).

**Back-pressure choices:** `BLOCK` (publisher slows down – lossless but couples publisher to the slowest consumer), `DROP_NEWEST` (protect publisher; lossy), `DEAD_LETTER` (divert overflow for later replay).

**Topic matching:** `fnmatch` patterns (`orders.*`, `*`). At scale use a **trie keyed by topic segments** (like MQTT/AMQP topic exchanges) to avoid scanning every subscription on each publish.

## 6. Implementation (Python)

```python
"""In-memory Pub/Sub broker: topics, Observer-style subscribers, async per-subscriber delivery,
retries with a dead-letter queue, bounded queues (back-pressure), graceful shutdown."""
from __future__ import annotations

import itertools
import queue
import threading
import time
from abc import ABC, abstractmethod
from dataclasses import dataclass, field
from enum import Enum, auto
from fnmatch import fnmatchcase
from typing import Any, Callable, Optional


@dataclass(frozen=True)
class Message:
    topic: str
    payload: Any
    id: int
    headers: dict = field(default_factory=dict, compare=False)


class Subscriber(ABC):
    """The Observer. Implementations should be idempotent: delivery is at-least-once."""
    name: str

    @abstractmethod
    def on_message(self, msg: Message) -> None: ...


class FunctionSubscriber(Subscriber):
    def __init__(self, name: str, fn: Callable[[Message], None]) -> None:
        self.name, self._fn = name, fn

    def on_message(self, msg: Message) -> None:
        self._fn(msg)


class OverflowPolicy(Enum):
    BLOCK = auto()        # slow consumer slows the publisher (back-pressure)
    DROP_NEWEST = auto()  # protect the publisher; lossy for this subscriber
    DEAD_LETTER = auto()  # divert overflow to the DLQ for later replay


_STOP = object()


class _Subscription:
    """One subscriber on one topic pattern = one bounded queue + one worker thread.
    Per-subscriber queues give: isolation (a slow subscriber never blocks others) and
    per-subscriber FIFO ordering."""

    def __init__(self, pattern: str, sub: Subscriber, broker: "Broker", capacity: int, overflow: OverflowPolicy,
                 max_attempts: int, flt: Optional[Callable[[Message], bool]]) -> None:
        self.pattern, self.sub, self.broker = pattern, sub, broker
        self.overflow, self.max_attempts, self.filter = overflow, max_attempts, flt
        self.q: queue.Queue = queue.Queue(maxsize=capacity)
        self.delivered = self.failed = 0
        self.thread = threading.Thread(target=self._run, name=f"sub-{sub.name}", daemon=True)
        self.thread.start()

    def matches(self, topic: str) -> bool:
        return fnmatchcase(topic, self.pattern)  # "orders.*" style wildcards

    def offer(self, msg: Message) -> None:
        if self.filter and not self.filter(msg):
            return
        if self.overflow is OverflowPolicy.BLOCK:
            self.q.put(msg)
            return
        try:
            self.q.put_nowait(msg)
        except queue.Full:
            if self.overflow is OverflowPolicy.DEAD_LETTER:
                self.broker.dead_letters.append((self.sub.name, msg, "queue full"))

    def _run(self) -> None:
        while True:
            msg = self.q.get()
            try:
                if msg is _STOP:
                    return
                self._deliver(msg)
            finally:
                self.q.task_done()

    def _deliver(self, msg: Message) -> None:
        for attempt in range(1, self.max_attempts + 1):
            try:
                self.sub.on_message(msg)  # exceptions must never kill the worker
                self.delivered += 1
                return
            except Exception as exc:  # noqa: BLE001
                err = repr(exc)
                time.sleep(0.001 * 2 ** attempt)  # tiny exponential backoff for the demo
        self.failed += 1
        self.broker.dead_letters.append((self.sub.name, msg, f"gave up after {self.max_attempts}: {err}"))


class Broker:
    def __init__(self) -> None:
        self._subs: list[_Subscription] = []
        self._lock = threading.RLock()
        self._ids = itertools.count(1)
        self.dead_letters: list[tuple[str, Message, str]] = []  # list.append is atomic in CPython
        self._closed = False

    def subscribe(self, pattern: str, sub: Subscriber, *, capacity: int = 100,
                  overflow: OverflowPolicy = OverflowPolicy.BLOCK, max_attempts: int = 3,
                  flt: Optional[Callable[[Message], bool]] = None) -> _Subscription:
        with self._lock:
            s = _Subscription(pattern, sub, self, capacity, overflow, max_attempts, flt)
            self._subs.append(s)
            return s

    def unsubscribe(self, subscription: _Subscription) -> None:
        with self._lock:
            self._subs.remove(subscription)
        subscription.q.put(_STOP)

    def publish(self, topic: str, payload: Any, **headers: Any) -> int:
        """Returns number of subscriptions the message was fanned out to."""
        if self._closed:
            raise RuntimeError("broker closed")
        msg = Message(topic, payload, next(self._ids), headers)
        with self._lock:  # snapshot targets; never hold the lock while blocking on a full queue
            targets = [s for s in self._subs if s.matches(topic)]
        for s in targets:
            s.offer(msg)
        return len(targets)

    def drain(self) -> None:
        """Wait until every queued message has been handled (tests + graceful shutdown)."""
        with self._lock:
            subs = list(self._subs)
        for s in subs:
            s.q.join()

    def close(self) -> None:
        self._closed = True
        self.drain()
        with self._lock:
            subs, self._subs = list(self._subs), []
        for s in subs:
            s.q.put(_STOP)
        for s in subs:
            s.thread.join(timeout=2)


if __name__ == "__main__":
    broker = Broker()
    log_lock = threading.Lock()
    got: dict[str, list] = {"email": [], "analytics": [], "audit": [], "flaky": [], "slow": []}

    def collector(name: str, delay: float = 0.0, fail_first: int = 0):
        attempts: dict[int, int] = {}

        def fn(m: Message) -> None:
            attempts[m.id] = attempts.get(m.id, 0) + 1
            if attempts[m.id] <= fail_first:
                raise IOError("transient failure")
            if delay:
                time.sleep(delay)
            with log_lock:
                got[name].append(m.payload)
        return FunctionSubscriber(name, fn)

    broker.subscribe("orders.created", collector("email"))
    broker.subscribe("orders.*", collector("analytics"))                      # wildcard
    broker.subscribe("*", collector("audit"))                                  # everything
    broker.subscribe("orders.created", collector("flaky", fail_first=2))       # succeeds on 3rd try
    big = broker.subscribe("orders.created", collector("slow", delay=0.01),
                           flt=lambda m: m.payload["total"] >= 100)            # content filter

    print("== 1. Fan-out, wildcard topics, filter ==")
    n1 = broker.publish("orders.created", {"order": 1, "total": 250})
    n2 = broker.publish("orders.cancelled", {"order": 2, "total": 40})
    n3 = broker.publish("payments.settled", {"order": 1, "total": 250})
    n4 = broker.publish("orders.created", {"order": 3, "total": 20})
    print("fan-out counts per publish:", [n1, n2, n3, n4])
    broker.drain()
    for k, v in got.items():
        print(f"  {k:<9}: {[p['order'] for p in v]}")

    print("\n== 2. Retry then success, and a poison message to the DLQ ==")
    always_fail = FunctionSubscriber("poison", lambda m: (_ for _ in ()).throw(ValueError("bad payload")))
    broker.subscribe("billing.*", always_fail, max_attempts=3)
    broker.publish("billing.invoice", {"order": 99, "total": 1})
    broker.drain()
    for who, msg, why in broker.dead_letters:
        print(f"  DLQ <- {who}: msg#{msg.id} {msg.payload} ({why})")
    print("  flaky subscriber still got its messages:", [p["order"] for p in got["flaky"]])

    print("\n== 3. Slow consumer isolation + ordering ==")
    order_seen: list[int] = []
    broker.subscribe("ticks", FunctionSubscriber("ordered", lambda m: order_seen.append(m.payload)))
    broker.subscribe("ticks", collector("slow", delay=0.003), capacity=1000)  # ~0.6 s of work queued up
    t0 = time.perf_counter()
    for i in range(200):
        broker.publish("ticks", i)
    publish_ms = (time.perf_counter() - t0) * 1000
    broker.drain()
    print(f"  200 publishes returned in {'<100' if publish_ms < 100 else '>=100'} ms although 'slow' needs ~600 ms to consume them")
    print("  per-subscriber FIFO preserved:", order_seen == list(range(200)))

    print("\n== 4. Overflow policy: capacity 2, consumer stalled, 6 messages ==")
    gate = threading.Event()
    held: list[int] = []
    stalled = FunctionSubscriber("stalled", lambda m: (gate.wait(), held.append(m.payload)))
    dl = broker.subscribe("burst", stalled, capacity=2, overflow=OverflowPolicy.DEAD_LETTER)
    before = len(broker.dead_letters)
    for i in range(6):
        broker.publish("burst", i)
        time.sleep(0.005)
    gate.set()
    broker.drain()
    print(f"  delivered={held}  dead-lettered={[m.payload for _, m, w in broker.dead_letters[before:] if w == 'queue full']}")

    print("\n== 5. Unsubscribe and graceful close ==")
    sub_obj = [s for s in broker._subs if s.sub.name == "email"][0]
    broker.unsubscribe(sub_obj)
    print("  fan-out after unsubscribing email:", broker.publish("orders.created", {"order": 4, "total": 500}))
    broker.close()
    try:
        broker.publish("x", 1)
    except RuntimeError as e:
        print("  publish after close ->", e)
```

**Demo output (real run, Python 3.14):**

```text
== 1. Fan-out, wildcard topics, filter ==
fan-out counts per publish: [5, 2, 1, 5]
  email    : [1, 3]
  analytics: [1, 2, 3]
  audit    : [1, 2, 1, 3]
  flaky    : [1, 3]
  slow     : [1]

== 2. Retry then success, and a poison message to the DLQ ==
  DLQ <- poison: msg#5 {'order': 99, 'total': 1} (gave up after 3: ValueError('bad payload'))
  flaky subscriber still got its messages: [1, 3]

== 3. Slow consumer isolation + ordering ==
  200 publishes returned in <100 ms although 'slow' needs ~600 ms to consume them
  per-subscriber FIFO preserved: True

== 4. Overflow policy: capacity 2, consumer stalled, 6 messages ==
  delivered=[0, 1, 2]  dead-lettered=[3, 4, 5]

== 5. Unsubscribe and graceful close ==
  fan-out after unsubscribing email: 4
  publish after close -> broker closed
```

## 7. Concurrency & consistency considerations

- **Registry lock** (`RLock`) guards the subscription list. `publish` copies the matching list under the lock and offers messages *outside* it – a `BLOCK` policy therefore can't deadlock subscribe/unsubscribe.
- **Per-subscription `queue.Queue`** is already thread-safe; `maxsize` gives bounded memory; `task_done()/join()` implements `drain()`.
- **Ordering:** publishers on a *single thread* see FIFO per subscriber (demo 3). With concurrent publishers, order is the order in which `put` happens – define "ordered" per publisher or use a sequence number.
- **Exceptions must never kill the worker:** the `try/except` in `_deliver` isolates failures; otherwise one bad message silences a subscriber forever.
- **Shutdown:** `close()` stops accepting publishes, drains queues, then posts a poison pill. Daemon threads avoid hanging interpreters, but graceful drain is what prevents message loss.
- **DLQ list** uses `list.append` (atomic in CPython); a lock is cleaner for portable code.
- **Fan-out cost:** O(S_matching) per publish. Memory O(S × queue capacity).
- **Slow-consumer risks** (see [back-pressure](../../HLD/07-asynchronism/03-back-pressure.md)): unbounded queues just move the outage to OOM.
- See [producer-consumer & thread pools](../05-concurrency/02-concurrency-patterns.md) for the building blocks.

## 8. Extensibility — "what if the interviewer adds…"

| Follow-up | How the design absorbs it |
|---|---|
| **Persistence & replay (Kafka-style)** | Replace the in-memory queue with an append-only log + per-subscriber *offset*; delivery = read from offset, commit after success. Subscription API unchanged |
| **Consumer groups** (load-balance across workers of one service) | Subscription gets a `group`; broker delivers each message to *one* member per group, to all groups |
| **Priority topics/messages** | `PriorityQueue` in `Subscription` |
| **Delayed / scheduled messages** | Min-heap by deliver-at time + timer thread feeding `offer` |
| **Exactly-once-ish** | Message ids + subscriber-side dedupe table (idempotency key) |
| **Distributed broker** | Partition topics by key, replicate (see [Kafka case study](../../HLD/13-case-studies/23-distributed-message-queue-kafka.md)); the in-process API becomes the client library |
| **Message TTL / retention** | Drop messages older than TTL at dequeue; log compaction in the persistent variant |
| **Request/reply** | `reply_to` header + temporary topic |
| **Metrics & tracing** | [Decorator](../03-structural-patterns/04-decorator.md) around `Subscriber`, or listeners on delivery events |

## 9. Testing approach

1. **Fan-out:** 3 subscribers → each receives every message once; counts match `publish` return values.
2. **Wildcards & filters:** `orders.*` matches `orders.created` but not `payments.settled`; filter drops non-matching payloads.
3. **Retry:** handler fails twice then succeeds → delivered once, no DLQ. Always failing → exactly one DLQ entry with reason.
4. **Isolation:** one subscriber `sleep`s; others' latency unaffected; publish latency bounded.
5. **Ordering:** 1000 messages from one publisher arrive in order per subscriber.
6. **Overflow:** stalled consumer + capacity 2 + 6 messages → 3 delivered (1 in flight + 2 queued), 3 dead-lettered (demo section 4).
7. **Shutdown:** `close()` drains; publishing afterwards raises.
8. **Unsubscribe during publish storm:** no exception, no delivery after the unsubscribe returns (modulo in-flight).
9. Prefer `drain()`/events over `sleep` in tests to avoid flakiness.

## 10. Interview Q&A

| # | Question | Model answer |
|---|---|---|
| 1 | Pub/sub vs plain Observer? | Observer is typically in-process, synchronous, and subject-centric. Pub/sub adds a **broker**, **topics**, usually **async** delivery and decouples in time and identity. |
| 2 | Why a queue per subscriber? | Isolation (a slow consumer can't block others), per-consumer ordering, and per-consumer back-pressure. |
| 3 | Complexity of publish? | O(S) scan with patterns (O(depth) with a topic trie) + O(1) per enqueue. Memory O(S·capacity). |
| 4 | At-least-once vs at-most-once vs exactly-once? | At-least-once = retry until ack (duplicates possible). At-most-once = no retry (loss possible). Exactly-once = at-least-once + idempotent consumer / transactional offsets. |
| 5 | What if a subscriber is slow forever? | Bounded queue + policy: block (couples), drop, or dead-letter; also circuit-break/disable the subscriber and alert. |
| 6 | How do you guarantee ordering? | One FIFO queue and one worker per subscriber per topic. Parallel workers break order unless you partition by key. |
| 7 | How do you add replay? | Durable log with offsets; the queue becomes a cursor. That's the difference between a **queue** and a **log** ([Kafka](../../HLD/07-asynchronism/05-kafka-and-event-streaming.md)). |
| 8 | What happens on `unsubscribe` with queued messages? | Policy decision: drop them, or drain first. Demo posts a poison pill after pending messages (drains). |
| 9 | How do retries avoid hammering a failing handler? | Exponential backoff + jitter, max attempts, DLQ; for sustained failure add a circuit breaker. |
| 10 | How do you make handlers idempotent? | Dedupe on `message.id` (store processed ids with TTL) or make the operation naturally idempotent (upsert). |
| 11 | Threads vs asyncio? | Threads are simple for blocking handlers; asyncio scales to many subscribers with cheap tasks but needs async handlers. |
| 12 | How does this relate to a notification system? | Notifications are a consumer of pub/sub events → [Notification system](./24-notification-system.md). |

## 11. Common mistakes / red flags

- ❌ Calling subscribers synchronously from `publish` (a slow/crashing subscriber breaks publishers) and calling it "async".
- ❌ One shared queue for all subscribers (head-of-line blocking, lost ordering).
- ❌ Unbounded queues (silent memory growth).
- ❌ Holding the registry lock while delivering or blocking on `put`.
- ❌ Worker thread dies on the first exception.
- ❌ No unsubscribe, or unsubscribe that leaks the worker thread.
- ❌ Claiming "exactly-once" without idempotency.
- ❌ Race between `publish` and `unsubscribe` (iterating the live list).

## 12. Level calibration

| Level | What the answer looks like |
|---|---|
| **Mid (SDE-2)** | Topic → subscriber map, `publish` iterating subscribers, an interface for subscribers, basic thread-safety. Might still call handlers synchronously. |
| **Senior** | Per-subscriber queue + worker, retries/DLQ, bounded queues with an overflow policy, wildcard matching, graceful shutdown, deterministic tests. |
| **Staff** | Contrasts queue vs log, offsets/consumer groups, partitioning and ordering keys, delivery semantics end-to-end, backpressure across the system, observability (lag, DLQ depth), and how this API evolves into a distributed broker. |

## Sources

- Problem framing: [ashishps1/awesome-low-level-design](https://github.com/ashishps1/awesome-low-level-design) and [donnemartin/system-design-primer](https://github.com/donnemartin/system-design-primer) (asynchronism / message queues sections; paraphrased, code and analysis original).
