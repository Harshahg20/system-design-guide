# Observer Pattern

> **Category:** Behavioral · **Level:** Beginner → Intermediate · **Read time:** ~15 min
> **Prerequisites:** [OOP fundamentals](../01-foundations/02-oop-fundamentals.md), [SOLID](../01-foundations/04-solid-principles.md) (DIP, OCP)

## 1. Intent

Define a **one-to-many dependency** so that when one object (the *subject*, a.k.a. publisher/observable) changes state, all its dependents (*observers*, a.k.a. subscribers/listeners) are notified and updated automatically, without the subject knowing who they are or what they do.

## 2. Problem it solves (the "before")

A stock ticker must update a chart, trigger price alerts and write an audit log. The subject hard-codes every consumer.

```python
class StockTicker:
    def __init__(self):
        self.price = 0.0
        self.chart = Chart()
        self.alerts = AlertService()
        self.audit = AuditLog()

    def set_price(self, price):
        self.price = price
        self.chart.redraw(price)          # knows every consumer
        self.alerts.check(price)
        self.audit.write(price)
        # adding a mobile push means editing this class again

class Chart:
    def redraw(self, p): print("chart", p)
class AlertService:
    def check(self, p): print("alert?", p)
class AuditLog:
    def write(self, p): print("audit", p)

if __name__ == "__main__":
    StockTicker().set_price(101.5)
```

**Pain:** violates the Open/Closed Principle (new consumer ⇒ edit subject), tight coupling (subject imports every consumer), cannot add/remove consumers at runtime, impossible to test the subject without all the consumers, and one slow consumer blocks the rest.

## 3. Structure

```mermaid
classDiagram
    class Subject {
        <<interface>>
        +subscribe(observer)
        +unsubscribe(observer)
        +notify(event)
    }
    class Observer {
        <<interface>>
        +update(event)
    }
    class StockTicker {
        -observers: list
        -price: float
        +set_price(p)
    }
    class Chart
    class AlertService
    class AuditLog
    Subject <|.. StockTicker
    Observer <|.. Chart
    Observer <|.. AlertService
    Observer <|.. AuditLog
    StockTicker o--> Observer : notifies
```

```mermaid
sequenceDiagram
    participant C as Client
    participant S as StockTicker
    participant O1 as Chart
    participant O2 as AlertService
    C->>S: set_price(101.5)
    S->>O1: update(event)
    S->>O2: update(event)
```

## 4. Implementation (after)

A production-flavoured version: typed events, weak references so observers do not leak, exception isolation so one bad observer cannot break the others, and a **snapshot** of the list so observers may unsubscribe inside callbacks. It is thread-safe for subscribe/unsubscribe.

```python
from __future__ import annotations
import threading
import weakref
from abc import ABC, abstractmethod
from dataclasses import dataclass


@dataclass(frozen=True)
class PriceChanged:
    symbol: str
    old: float
    new: float


class Observer(ABC):
    @abstractmethod
    def update(self, event: PriceChanged) -> None: ...


class Subject:
    def __init__(self):
        self._observers: list[weakref.ref] = []
        self._lock = threading.Lock()

    def subscribe(self, obs: Observer) -> None:
        with self._lock:
            self._observers.append(weakref.ref(obs))

    def unsubscribe(self, obs: Observer) -> None:
        with self._lock:
            self._observers = [r for r in self._observers if r() not in (obs, None)]

    def notify(self, event) -> None:
        with self._lock:                      # snapshot: callbacks may (un)subscribe
            snapshot = [r() for r in self._observers]
        for obs in snapshot:
            if obs is None:
                continue                      # garbage-collected observer
            try:
                obs.update(event)
            except Exception as exc:          # isolate failures
                print(f"observer {type(obs).__name__} failed: {exc}")


class StockTicker(Subject):
    def __init__(self, symbol: str, price: float):
        super().__init__()
        self.symbol, self._price = symbol, price

    def set_price(self, new: float) -> None:
        old, self._price = self._price, new
        if old != new:                        # only notify on actual change
            self.notify(PriceChanged(self.symbol, old, new))


class Chart(Observer):
    def update(self, e): print(f"[chart] {e.symbol}: {e.old} -> {e.new}")

class PriceAlert(Observer):
    def __init__(self, threshold): self.threshold = threshold
    def update(self, e):
        if e.new >= self.threshold:
            print(f"[alert] {e.symbol} crossed {self.threshold}")

class Flaky(Observer):
    def update(self, e): raise RuntimeError("boom")


if __name__ == "__main__":
    t = StockTicker("ACME", 100.0)
    chart, alert, flaky = Chart(), PriceAlert(105), Flaky()
    for o in (chart, alert, flaky):
        t.subscribe(o)
    t.set_price(103.0)
    t.set_price(106.0)
    t.unsubscribe(chart)
    t.set_price(107.0)       # chart no longer notified
    del alert                # weakref: observer disappears silently
    t.set_price(108.0)
```

**Push vs pull:** here the event carries the data (*push*). In the *pull* variant observers receive just `subject` and call `subject.get_price()`, which couples them to the subject but avoids building event objects. Push with an immutable event is usually the better default.

**Variations you should mention:** callbacks/lambdas instead of an `Observer` class; topic-filtered subscriptions; async dispatch via a queue/thread pool so slow observers don't block; ordered vs unordered delivery; `Observable` + `Observer` from Java `java.util` (deprecated since 9) replaced by `PropertyChangeListener`, `Flow` and reactive libraries.

## 5. Real-world usage

| Where | Detail |
|---|---|
| UI frameworks | DOM `addEventListener`, Swing/Android listeners, MVC *model → view* updates |
| Java | `PropertyChangeSupport`, `java.util.concurrent.Flow`, Spring `ApplicationEventPublisher` / `@EventListener` |
| Python | `signal` in Django (`post_save`), `asyncio` callbacks, `logging.Handler`s observing a `Logger` |
| Reactive | RxJava / RxPY / Reactor `Observable`, spreadsheets recomputing dependent cells |
| Infra | Webhooks, Kubernetes watches, DB triggers (distributed cousins: see [Pub/Sub](../../HLD/07-asynchronism/06-publish-subscribe.md)) |

**LLD interview problems that use it:** [Logging Framework](../06-lld-problems/05-logging-framework.md), [Traffic Signal](../06-lld-problems/06-traffic-signal-system.md), [Task Management](../06-lld-problems/07-task-management-system.md), [Stack Overflow](../06-lld-problems/08-stack-overflow.md), [Pub/Sub System](../06-lld-problems/17-pub-sub-system.md), [Online Auction](../06-lld-problems/21-online-auction.md), [Splitwise](../06-lld-problems/23-splitwise.md), [Notification System](../06-lld-problems/24-notification-system.md), [Ride Sharing](../06-lld-problems/27-ride-sharing.md), [Food Delivery](../06-lld-problems/28-food-delivery.md), [Stock Brokerage](../06-lld-problems/30-stock-brokerage.md), [Social Network](../06-lld-problems/32-social-network.md), [Cricinfo](../06-lld-problems/33-cricinfo.md).

## 6. Pros and cons

| ✅ Pros | ❌ Cons |
|---|---|
| Loose coupling subject ↔ observers (DIP) | Notification order is usually unspecified |
| Open/Closed: add observers without touching the subject | Memory leaks ("lapsed listener") if observers aren't unsubscribed |
| Dynamic subscribe/unsubscribe at runtime | Cascading updates and cycles are hard to debug |
| Natural fit for event-driven designs | Synchronous notify lets a slow/failing observer hurt the subject |

## 7. Pattern vs look-alike

| | Observer | Pub/Sub | Mediator |
|---|---|---|---|
| Coupling | Subject holds observer refs directly | Publisher and subscriber only know the **broker/topic** | Colleagues know only the mediator |
| Direction | One-to-many, one subject | Many-to-many via topics | Many-to-many, **bidirectional** coordination |
| Process boundary | Same process | Often cross-process (Kafka, SNS) with persistence, retries | Same process |
| Delivery | Sync call usually | Async, at-least-once, filtering | Mediator contains *logic* about who talks to whom |
| Intent | Broadcast state change | Decouple producers/consumers in time & space | Centralise interaction rules |

Rule of thumb: observer = *"tell whoever cares"*; pub/sub = observer + a broker with topics (see the [Pub/Sub LLD problem](../06-lld-problems/17-pub-sub-system.md)); mediator = *"I decide who must hear what"*; see [Mediator](08-mediator.md). **Observer vs Strategy/State/Command** are different in intent: Observer fans out *events*, Strategy swaps an *algorithm*, State swaps *behaviour by state*, Command encapsulates a *request* ([compare](12-pattern-selection-cheatsheet.md)).

## 8. Interview Q&A

1. **Explain Observer with a real example.** — YouTube channel (subject) and subscribers: upload fires a notification to everyone subscribed; subscribers can leave anytime; the channel doesn't know what they do with it.
2. **Observer vs Pub/Sub?** — Observer: direct references, in-process, sync. Pub/Sub adds a broker so parties are decoupled in identity, time and often process; adds topics, filtering, persistence, retry.
3. **Push vs pull model?** — Push sends payload (simple, may send unneeded data); pull sends a reference and observers query (flexible, more coupling and race risk if state changed in between).
4. **How do you avoid memory leaks?** — Explicit unsubscribe in lifecycle hooks, weak references, or scoped subscriptions that auto-dispose (context managers).
5. **What if an observer throws?** — Catch per observer, log, continue; optionally dead-letter. Never let one observer block the rest.
6. **What if an observer unsubscribes during notification?** — Iterate over a snapshot (copy-on-write list) to avoid `ConcurrentModificationException`.
7. **How do you make it asynchronous/thread-safe?** — Guard the list with a lock or use `CopyOnWriteArrayList`; dispatch to an executor or per-observer queue; document ordering guarantees. See [Concurrency patterns](../05-concurrency/02-concurrency-patterns.md).
8. **How do you guarantee ordering?** — Single dispatch thread or per-observer FIFO queue; sequence numbers in events.
9. **Where does it fit in a notification system?** — Domain events (OrderPlaced) are observed by Email/SMS/Push channels; add a channel = add an observer ([problem 24](../06-lld-problems/24-notification-system.md)).
10. **Observer vs event bus?** — Event bus is a centralised, type-routed observer registry; more decoupled but harder to trace.

**Interviewer's lens:** do you jump to Observer whenever the words "notify" or "update" appear, and can you discuss lifecycle, failure isolation, and thread-safety rather than just drawing two boxes?

## 9. Common mistakes

- Subject depending on concrete observer classes (defeats the point).
- Iterating the live observer list while callbacks mutate it.
- Notifying on every setter call even when nothing changed.
- Synchronous long-running work inside `update()`.
- Forgetting to unsubscribe, leading to leaked listeners and duplicate notifications.
- Using Observer when a simple function call or Strategy would do.

## 10. Cheat sheet

- Subject keeps a list of observers; `notify` loops and calls `update`.
- Immutable event objects > passing mutable subject state.
- Snapshot before iterating; try/except per observer; weak refs avoid leaks.
- Observer is in-process; Pub/Sub adds a broker; Mediator adds coordination logic.
- Sync by default, async when observers are slow.
- Next: [Strategy](03-strategy.md) · [Mediator](08-mediator.md) · [Selection cheat sheet](12-pattern-selection-cheatsheet.md).
