# Design a Notification System (LLD)

> **Difficulty:** Medium–Hard · **Frequently reported at:** Amazon, Uber, Atlassian, Swiggy/Zomato-style machine-coding rounds (and a very common HLD question) · **Time budget:** 60 min
> **Patterns used:** [Strategy](../04-behavioral-patterns/03-strategy.md) (channels, retry), [Observer](../04-behavioral-patterns/02-observer.md) (delivery status), [Chain of Responsibility](../04-behavioral-patterns/10-chain-of-responsibility.md) (channel fallback), [Template Method](../04-behavioral-patterns/06-template-method.md) (rendering), [Factory](../02-creational-patterns/02-factory-method.md) (channel lookup)
> **Roadmap topic mapped:** message queues, retries, idempotency → [roadmap → LLD map](../07-topic-mapping/01-roadmap-to-lld-map.md) · **HLD companion:** [Design a Notification System](../../HLD/13-case-studies/09-notification-system.md) · related: [Pub-sub](./17-pub-sub-system.md)

## 1. Problem statement & clarifying questions

Design the **service layer** that sends notifications (OTP, order updates, promos) to users over **email, SMS and push**, honouring user preferences, rendering templates, retrying transient failures and never spamming duplicates.

| Question | Why it matters | Assumed answer |
|---|---|---|
| Channels? | Strategy set | Email, SMS, push (extensible: Slack, WhatsApp) |
| Who triggers? | API shape | Other services call `notify(user, event, params)` |
| Templates & i18n? | Rendering | Per `(event, channel)` templates with `$placeholders` |
| User preferences / opt-out? | Compliance | Per event-type channel preferences; opt-out of everything allowed |
| Priorities? | Latency | OTP (critical) must overtake marketing (bulk) |
| Failure handling? | Reliability | Retry transient errors with backoff; fall back to another channel; DLQ at the end |
| Deduplication? | Idempotency | Same `dedupe_key` sent once |
| Delivery tracking? | Observability | Status events: queued/sent/retrying/failed |
| Scale? | Concurrency | Worker pool; in-process queue here, message broker in production |

## 2. Requirements

**Functional**
- `notify(user, event, params, priority, dedupe_key)` → fan out to the user's enabled channels.
- Render per-channel templates; fail fast on missing parameters.
- Priority-aware async delivery with a worker pool.
- Retry transient failures (exponential backoff); permanent failure → **fallback channel** → dead-letter queue.
- Honour preferences; suppress duplicates; emit status events.

**Non-functional**
- **Producer latency independent of providers** (enqueue and return).
- **At-least-once** delivery with dedupe at the edges; no unbounded retry storms.
- **Priority isolation:** bulk traffic must not delay critical messages.
- Provider adapters are swappable and testable (fakes with scripted failures).

**Out of scope:** real provider SDKs, scheduling/quiet hours, analytics (open/click tracking), template editor UI, rate limiting per provider (see extensions).

## 3. Actors & use cases

| Actor | Use cases |
|---|---|
| Upstream service | Trigger a notification for an event |
| End user | Set channel preferences; receive messages |
| Marketing/product | Define templates, send bulk campaigns |
| On-call engineer | Inspect DLQ, replay, watch delivery metrics |

## 4. Core entities & relationships

```mermaid
classDiagram
    class NotificationService {
        -PriorityQueue queue
        -dict channels
        -TemplateRegistry templates
        -RetryPolicy retry
        +notify(user, event, params, priority, dedupe_key) list
        +flush()
    }
    class Channel {
        <<interface>>
        +send(notification)
    }
    class EmailChannel
    class SmsChannel
    class PushChannel
    class TemplateRegistry {
        +register(event, channel, text)
        +render(event, channel, params) str
    }
    class RetryPolicy {
        +max_attempts
        +delay(attempt) float
    }
    class StatusListener {
        <<interface>>
        +on_status(notification, detail)
    }
    class User {
        +preferences
    }
    class Notification {
        +channel
        +body
        +priority
        +status
        +attempts
    }
    NotificationService --> Channel
    Channel <|.. EmailChannel
    Channel <|.. SmsChannel
    Channel <|.. PushChannel
    NotificationService --> TemplateRegistry
    NotificationService --> RetryPolicy
    NotificationService --> StatusListener : emits
    NotificationService ..> Notification : creates
    Notification --> User
```

```mermaid
flowchart LR
    A["notify(user, event)"] --> B{"dedupe_key seen?"}
    B -- yes --> S["SKIPPED"]
    B -- no --> C{"user prefs allow channels?"}
    C -- none --> S
    C -- yes --> D["render template per channel"]
    D --> E["priority queue"]
    E --> F["worker: channel.send"]
    F -- ok --> G["SENT"]
    F -- transient error --> H["backoff + retry"] --> F
    F -- permanent or retries exhausted --> I{"fallback channel?"}
    I -- yes --> E
    I -- no --> J["dead-letter queue"]
```

**Responsibilities (SRP):** `Channel` = talk to one provider; `TemplateRegistry` = text; `RetryPolicy` = timing; `NotificationService` = orchestration (preferences, dedupe, queue, workers); listeners = observability.

## 5. Design decisions & patterns

| Pattern | Where | Why | Rejected |
|---|---|---|---|
| [**Strategy**](../04-behavioral-patterns/03-strategy.md) | `Channel` implementations; `RetryPolicy` | Provider-specific code isolated; adding WhatsApp = one class + registration | `if channel == "sms"` in the service |
| [**Observer**](../04-behavioral-patterns/02-observer.md) | `StatusListener` | Metrics, audit logs, user-visible history subscribe independently | Service writing logs/metrics inline |
| [**Chain of Responsibility**](../04-behavioral-patterns/10-chain-of-responsibility.md) | `FALLBACK` map PUSH → SMS → EMAIL | If a channel fails permanently, the next one handles it | Hard-coded retry sequences |
| **Template registry** | `string.Template.substitute` | Missing placeholders **raise** instead of silently sending "Hi $name" | f-strings in code; concatenation |
| **Priority queue + FIFO tiebreak** | `PriorityQueue((priority, seq, n))` | OTPs overtake bulk; equal priorities stay FIFO | Separate queues per priority are *better* at scale (isolation + starvation control), mentioned below |
| **Worker pool** | N daemon threads | Concurrency independent of producers | Sending inline in `notify` |

### Retry semantics
- **Transient** (timeout, 5xx, throttled) → retry with `base × factor^(attempt−1)` (here 0.5s, 1s). Add **jitter** in production to avoid synchronised retry storms ([retry pattern](../../HLD/11-reliability-resiliency-security/02-resiliency-patterns.md)).
- **Permanent** (invalid token, unsubscribed) → no retry; go straight to fallback/DLQ.
- A real worker **must not sleep** while holding a worker slot; it re-enqueues the notification with a *not-before* time (delay queue / scheduled message). The demo injects `sleep` (no-op) and records the delays so tests are instant.

### Priorities in production
A single priority queue can still starve BULK. Typical designs: **separate topics/queues per priority** with weighted consumption (e.g. 8:2:1), dedicated worker pools for CRITICAL, and per-provider rate limits so bulk campaigns can't exhaust SMS quotas ([rate limiter](./18-rate-limiter.md)).

### Dedupe
`dedupe_key` (e.g. `order-123:shipped`) is remembered; repeats become `SKIPPED`. In production store it in Redis/DB with a TTL, and check it atomically (`SET NX`) → [idempotent operations](../../HLD/07-asynchronism/04-idempotent-operations.md).

## 6. Implementation (Python)

```python
"""Notification system LLD: channel Strategy, templates, user preferences, priority queue + worker pool,
retry with backoff, channel fallback, dedupe/idempotency, Observer for delivery status."""
from __future__ import annotations

import itertools
import queue
import threading
from abc import ABC, abstractmethod
from dataclasses import dataclass, field
from enum import Enum, IntEnum, auto
from string import Template
from typing import Callable, Optional


class ChannelType(Enum):
    EMAIL = auto()
    SMS = auto()
    PUSH = auto()


class Priority(IntEnum):  # lower number = served first by PriorityQueue
    CRITICAL = 0  # OTP, fraud alert
    NORMAL = 1
    BULK = 2      # marketing


class Status(Enum):
    QUEUED = auto()
    SENT = auto()
    RETRYING = auto()
    FAILED = auto()
    SKIPPED = auto()  # blocked by user preference / duplicate


class TransientError(Exception): ...  # worth retrying (timeout, 503)
class PermanentError(Exception): ...  # not worth retrying (bad address, unsubscribed)


@dataclass
class User:
    id: str
    name: str
    email: str = ""
    phone: str = ""
    device_token: str = ""
    # event_type -> enabled channels (opt-in/opt-out per category). Missing => defaults.
    preferences: dict[str, set[ChannelType]] = field(default_factory=dict)


@dataclass
class Notification:
    id: int
    user: User
    event: str
    channel: ChannelType
    body: str
    priority: Priority
    dedupe_key: Optional[str]
    attempts: int = 0
    status: Status = Status.QUEUED
    params: dict = field(default_factory=dict)  # kept so a fallback channel can re-render its own template


# ------------------------------------------------------------------ Strategy: one class per channel
class Channel(ABC):
    type: ChannelType

    @abstractmethod
    def send(self, n: Notification) -> None:
        """Raise TransientError / PermanentError. Real impls wrap SES, Twilio, FCM/APNs."""


class FakeProvider(Channel):
    """Test double: scripted failures per notification id make retries deterministic."""

    def __init__(self, ctype: ChannelType, failures: Optional[dict[int, list[Exception]]] = None) -> None:
        self.type, self.failures, self.sent = ctype, failures or {}, []
        self._lock = threading.Lock()

    def send(self, n: Notification) -> None:
        with self._lock:
            script = self.failures.get(n.id)
            if script:
                raise script.pop(0)
            self.sent.append(n.id)


# ------------------------------------------------------------------ templates
class TemplateRegistry:
    def __init__(self) -> None:
        self._t: dict[tuple[str, ChannelType], Template] = {}

    def register(self, event: str, channel: ChannelType, text: str) -> None:
        self._t[(event, channel)] = Template(text)

    def render(self, event: str, channel: ChannelType, params: dict[str, str]) -> str:
        t = self._t.get((event, channel)) or self._t.get((event, ChannelType.EMAIL))
        if t is None:
            raise KeyError(f"no template for {event}/{channel.name}")
        return t.substitute(params)  # substitute() raises on missing params: fail loudly, not "Hi $name"


# ------------------------------------------------------------------ Observer: delivery status
class StatusListener(ABC):
    @abstractmethod
    def on_status(self, n: Notification, detail: str) -> None: ...


class RetryPolicy:
    def __init__(self, max_attempts: int = 3, base_delay: float = 0.5, factor: float = 2.0) -> None:
        self.max_attempts, self.base, self.factor = max_attempts, base_delay, factor

    def delay(self, attempt: int) -> float:
        return self.base * self.factor ** (attempt - 1)  # real systems also add random jitter


class NotificationService:
    DEFAULT_CHANNELS = {ChannelType.EMAIL, ChannelType.PUSH}
    FALLBACK = {ChannelType.PUSH: ChannelType.SMS, ChannelType.SMS: ChannelType.EMAIL}

    def __init__(self, channels: list[Channel], templates: TemplateRegistry, retry: RetryPolicy = RetryPolicy(),
                 workers: int = 2, sleep: Callable[[float], None] = lambda s: None) -> None:
        self.channels = {c.type: c for c in channels}
        self.templates, self.retry, self._sleep = templates, retry, sleep
        self.listeners: list[StatusListener] = []
        self._q: queue.PriorityQueue = queue.PriorityQueue()
        self._ids, self._tie = itertools.count(1), itertools.count()  # tie-break keeps FIFO within a priority
        self._seen: set[str] = set()
        self._lock = threading.Lock()
        self.dead_letters: list[Notification] = []
        self.delays: list[float] = []  # recorded backoff delays (demo/test visibility)
        self._threads = [threading.Thread(target=self._worker, daemon=True) for _ in range(workers)]
        for t in self._threads:
            t.start()

    # -- producer side
    def notify(self, user: User, event: str, params: dict[str, str], priority: Priority = Priority.NORMAL,
               dedupe_key: Optional[str] = None, force_channels: Optional[set[ChannelType]] = None) -> list[Notification]:
        if dedupe_key:
            with self._lock:
                if dedupe_key in self._seen:  # same business event twice (producer retry) => send once
                    skipped = Notification(next(self._ids), user, event, ChannelType.EMAIL, "", priority, dedupe_key,
                                           status=Status.SKIPPED)
                    self._emit(skipped, "duplicate dedupe_key")
                    return [skipped]
                self._seen.add(dedupe_key)
        chans = force_channels or user.preferences.get(event, self.DEFAULT_CHANNELS)
        out: list[Notification] = []
        for ch in sorted(chans, key=lambda c: c.value):
            n = Notification(next(self._ids), user, event, ch, self.templates.render(event, ch, {"name": user.name, **params}),
                             priority, dedupe_key, params={"name": user.name, **params})
            out.append(n)
            self._emit(n, "queued")
            self._q.put((priority, next(self._tie), n))
        if not chans:
            self._emit(Notification(next(self._ids), user, event, ChannelType.EMAIL, "", priority, dedupe_key,
                                    status=Status.SKIPPED), "user opted out of all channels")
        return out

    # -- consumer side
    def _worker(self) -> None:
        while True:
            _, _, n = self._q.get()
            try:
                self._deliver(n)
            finally:
                self._q.task_done()

    def _deliver(self, n: Notification) -> None:
        while True:
            n.attempts += 1
            try:
                self.channels[n.channel].send(n)
                n.status = Status.SENT
                self._emit(n, f"sent via {n.channel.name} (attempt {n.attempts})")
                return
            except PermanentError as e:
                self._fail_over(n, f"permanent: {e}")
                return
            except TransientError as e:
                if n.attempts >= self.retry.max_attempts:
                    self._fail_over(n, f"gave up after {n.attempts} attempts: {e}")
                    return
                n.status = Status.RETRYING
                d = self.retry.delay(n.attempts)
                with self._lock:
                    self.delays.append(d)
                self._emit(n, f"retry in {d}s ({e})")
                self._sleep(d)  # a real system re-enqueues with a delay instead of blocking a worker

    def _fail_over(self, n: Notification, why: str) -> None:
        nxt = self.FALLBACK.get(n.channel)
        if nxt and nxt in self.channels and self._has_address(n.user, nxt):
            n.status = Status.FAILED
            self._emit(n, f"{why}; falling back to {nxt.name}")
            fb = Notification(next(self._ids), n.user, n.event, nxt, self.templates.render(n.event, nxt, n.params),
                              n.priority, n.dedupe_key, params=n.params)
            self._q.put((n.priority, next(self._tie), fb))
            return
        n.status = Status.FAILED
        self.dead_letters.append(n)
        self._emit(n, f"{why}; sent to dead-letter queue")

    @staticmethod
    def _has_address(u: User, c: ChannelType) -> bool:
        return bool({ChannelType.EMAIL: u.email, ChannelType.SMS: u.phone, ChannelType.PUSH: u.device_token}[c])

    def _emit(self, n: Notification, detail: str) -> None:
        for l in self.listeners:
            l.on_status(n, detail)

    def flush(self) -> None:
        self._q.join()


class CollectingListener(StatusListener):
    def __init__(self) -> None:
        self.lines: list[tuple[int, str]] = []
        self._lock = threading.Lock()

    def on_status(self, n, detail):
        with self._lock:
            self.lines.append((n.id, f"#{n.id:<2} {n.user.name:<5} {n.event:<12} {n.channel.name:<5} {n.status.name:<8} {detail}"))

    def dump(self) -> None:
        for _, line in sorted(self.lines, key=lambda x: x[0]):  # per-notification order is preserved by sort stability
            print("  " + line)


if __name__ == "__main__":
    tpl = TemplateRegistry()
    tpl.register("otp", ChannelType.SMS, "Your code is $code. Valid for 5 min.")
    tpl.register("otp", ChannelType.EMAIL, "Hi $name, your verification code is $code.")
    tpl.register("otp", ChannelType.PUSH, "$code is your code")
    tpl.register("promo", ChannelType.EMAIL, "Hi $name! $offer this week only.")
    tpl.register("promo", ChannelType.PUSH, "$offer")

    email = FakeProvider(ChannelType.EMAIL)
    sms = FakeProvider(ChannelType.SMS, failures={2: [TransientError("gateway 503"), TransientError("timeout")]})
    push = FakeProvider(ChannelType.PUSH, failures={3: [PermanentError("device token expired")]})
    obs = CollectingListener()
    svc = NotificationService([email, sms, push], tpl, RetryPolicy(3, 0.5, 2.0), workers=1)
    svc.listeners.append(obs)

    ann = User("u1", "Ann", "ann@x.com", "+911", "tok-ann", {"otp": {ChannelType.SMS}, "promo": {ChannelType.PUSH}})
    ben = User("u2", "Ben", "ben@x.com", "+912", "tok-ben", {"promo": set()})   # opted out of promos entirely
    cat = User("u3", "Cat", "cat@x.com", "+913", "tok-cat")                      # defaults: email + push

    print("== 1. Templates, preferences, retry with exponential backoff ==")
    n = svc.notify(ann, "otp", {"code": "493021"}, Priority.CRITICAL)[0]       # ids are sequential, so the scripted failures above target ids 2 and 3
    svc.flush()
    print("  rendered body:", repr(n.body))

    print("\n== 2. SMS provider flaky: 2 transient failures, success on attempt 3 ==")
    svc.notify(ann, "otp", {"code": "882014"}, Priority.CRITICAL, force_channels={ChannelType.SMS})
    svc.flush()
    print("  backoff delays used:", svc.delays)

    print("\n== 3. Permanent failure on push -> fallback channel (SMS) ==")
    svc.notify(cat, "otp", {"code": "111222"}, Priority.CRITICAL, force_channels={ChannelType.PUSH})
    svc.flush()

    print("\n== 4. Opt-out and deduplication ==")
    svc.notify(ben, "promo", {"offer": "20% off"}, Priority.BULK)
    svc.notify(cat, "promo", {"offer": "Free shipping"}, Priority.BULK, dedupe_key="promo:2026-w1:u3")
    svc.notify(cat, "promo", {"offer": "Free shipping"}, Priority.BULK, dedupe_key="promo:2026-w1:u3")  # producer retried
    svc.flush()

    print("\n== 5. Missing template parameter fails loudly (at enqueue time, not in the worker) ==")
    try:
        svc.notify(ann, "otp", {}, Priority.CRITICAL)
    except KeyError as e:
        print("  KeyError: missing template parameter", e)

    print("\n== Delivery log (Observer) ==")
    obs.dump()
    print("\nprovider send counts -> email:", len(email.sent), "sms:", len(sms.sent), "push:", len(push.sent))
    print("dead letters:", [d.id for d in svc.dead_letters])

    print("\n== 6. Priority: a CRITICAL OTP overtakes 50 queued BULK promos ==")
    order: list[str] = []
    gate = threading.Event()

    class Recorder(FakeProvider):
        def send(self, n: Notification) -> None:
            gate.wait()
            order.append(n.priority.name)

    svc2 = NotificationService([Recorder(ChannelType.EMAIL)], tpl, workers=1)
    for i in range(50):
        svc2.notify(cat, "promo", {"offer": str(i)}, Priority.BULK, force_channels={ChannelType.EMAIL})
    svc2.notify(ann, "otp", {"code": "1"}, Priority.CRITICAL, force_channels={ChannelType.EMAIL})
    gate.set()
    svc2.flush()
    print("  CRITICAL handled within the first 2 of", len(order), "deliveries:", order.index("CRITICAL") < 2,
          "(at most one BULK was already in flight)")
```

**Demo output (real run, Python 3.14):**

```text
== 1. Templates, preferences, retry with exponential backoff ==
  rendered body: 'Your code is 493021. Valid for 5 min.'

== 2. SMS provider flaky: 2 transient failures, success on attempt 3 ==
  backoff delays used: [0.5, 1.0]

== 3. Permanent failure on push -> fallback channel (SMS) ==

== 4. Opt-out and deduplication ==

== 5. Missing template parameter fails loudly (at enqueue time, not in the worker) ==
  KeyError: missing template parameter 'code'

== Delivery log (Observer) ==
  #1  Ann   otp          SMS   QUEUED   queued
  #1  Ann   otp          SMS   SENT     sent via SMS (attempt 1)
  #2  Ann   otp          SMS   QUEUED   queued
  #2  Ann   otp          SMS   RETRYING retry in 0.5s (gateway 503)
  #2  Ann   otp          SMS   RETRYING retry in 1.0s (timeout)
  #2  Ann   otp          SMS   SENT     sent via SMS (attempt 3)
  #3  Cat   otp          PUSH  QUEUED   queued
  #3  Cat   otp          PUSH  FAILED   permanent: device token expired; falling back to SMS
  #4  Cat   otp          SMS   SENT     sent via SMS (attempt 1)
  #5  Ben   promo        EMAIL SKIPPED  user opted out of all channels
  #6  Cat   promo        EMAIL QUEUED   queued
  #6  Cat   promo        EMAIL SENT     sent via EMAIL (attempt 1)
  #7  Cat   promo        PUSH  QUEUED   queued
  #7  Cat   promo        PUSH  SENT     sent via PUSH (attempt 1)
  #8  Cat   promo        EMAIL SKIPPED  duplicate dedupe_key

provider send counts -> email: 1 sms: 3 push: 1
dead letters: []

== 6. Priority: a CRITICAL OTP overtakes 50 queued BULK promos ==
  CRITICAL handled within the first 2 of 51 deliveries: True (at most one BULK was already in flight)
```

## 7. Concurrency & consistency considerations

- **Producer/consumer:** `queue.PriorityQueue` is thread-safe; `notify` only renders + enqueues. Workers run `_deliver` independently. `flush()` uses `task_done/join` to wait – for tests and graceful shutdown.
- **Shared state:** `_seen` (dedupe) and `delays` are guarded by a lock; the dedupe *check-and-add* is atomic (otherwise two concurrent producers both send).
- **Ordering:** FIFO within a priority (tie-break counter). With multiple workers, per-user ordering is **not** guaranteed; if it matters (e.g. "paid" before "shipped"), partition by `user_id` so one worker owns a user, as in Kafka partitions ([Kafka & streaming](../../HLD/07-asynchronism/05-kafka-and-event-streaming.md)).
- **At-least-once:** a crash after the provider accepted the message but before we recorded `SENT` causes a duplicate on restart. Mitigate with provider-side idempotency keys (many APIs support one) and dedupe on the receiver where possible.
- **Retries and back-pressure:** bound the queue and attempts; if a provider is down, open a **circuit breaker** so workers don't pile up on timeouts ([resiliency patterns](../../HLD/11-reliability-resiliency-security/02-resiliency-patterns.md)).
- **Observer callbacks run on worker threads;** listeners must be fast and thread-safe (the demo's collector uses a lock).
- **Outbox:** to make "business change + notification" atomic, write the notification request to an outbox table in the same DB transaction and let a relay publish it.
- Building blocks: [producer-consumer & thread pools](../05-concurrency/02-concurrency-patterns.md).

## 8. Extensibility — "what if the interviewer adds…"

| Follow-up | How the design absorbs it |
|---|---|
| **New channel (WhatsApp, Slack, in-app)** | Implement `Channel`, register it, add templates; add to the fallback map if wanted |
| **Scheduled / delayed notifications** | Delay queue (min-heap on `not_before`); retries use the same mechanism |
| **Quiet hours / timezones** | `DeliveryWindow` check before enqueue; defer to the next window unless CRITICAL |
| **Per-provider rate limiting** | Wrap `Channel` in a rate-limiting [Decorator](../03-structural-patterns/04-decorator.md) → [rate limiter](./18-rate-limiter.md) |
| **Digest / batching** ("5 new comments") | Aggregator keyed by `(user, event)` with a time window before rendering |
| **Localisation** | Template key includes locale; fallback chain `fr-CA → fr → en` |
| **Multiple providers per channel with failover** (SES → SendGrid) | A composite `Channel` that tries providers in order (another Chain of Responsibility) |
| **Delivery receipts / webhooks** | Provider callbacks update status; listeners react |
| **Scale-out** | Replace the in-memory queue by Kafka/SQS topics per priority; workers become consumer groups ([HLD notification](../../HLD/13-case-studies/09-notification-system.md)) |
| **Unsubscribe / compliance (GDPR)** | Preference service consulted at send time (not enqueue time) to honour late opt-outs |

## 9. Testing approach

1. **Template rendering:** each channel gets its own text; missing param → error at enqueue; unknown event/channel → clear error.
2. **Preferences:** opted-out user → `SKIPPED`, nothing sent; `force_channels` only for critical flows.
3. **Retry:** scripted `[Transient, Transient]` then success → exactly 3 attempts, delays `[0.5, 1.0]`; `max_attempts` exhausted → fallback/DLQ.
4. **Permanent error** skips retries and triggers fallback; no fallback → DLQ entry.
5. **Dedupe:** same key twice → one send; concurrent duplicates (threads) → one send.
6. **Priority:** with the worker blocked, queue 50 BULK + 1 CRITICAL → CRITICAL handled next.
7. **Isolation:** one failing provider doesn't block others.
8. **Listener contract:** every notification emits `queued` then a terminal event.
9. **Graceful shutdown:** `flush()` returns only after all work done.
10. Use fake providers and a no-op `sleep`; no network and no real time in unit tests.

## 10. Interview Q&A

| # | Question | Model answer |
|---|---|---|
| 1 | Why Strategy for channels? | Each provider has different APIs/limits/errors; hiding them behind one `send()` keeps the orchestrator closed to modification and makes new channels a plug-in. |
| 2 | How do you prevent duplicate sends? | Dedupe key checked atomically at enqueue; provider idempotency keys; idempotent consumers. Accept at-least-once; dedupe makes it effectively-once for users. |
| 3 | Retry design? | Classify errors; transient → exponential backoff with jitter and a max; permanent → fallback/DLQ. Never retry forever; add a circuit breaker per provider. |
| 4 | Why not send synchronously inside `notify`? | Producer latency and availability would depend on third-party providers; a queue decouples and absorbs spikes. |
| 5 | How do you ensure OTP isn't stuck behind a marketing blast? | Priority queues or, better, separate queues/worker pools per priority, plus per-provider rate limits for bulk. |
| 6 | Complexity? | `notify` O(c log q) for c channels and queue size q (heap push); worker O(1) per attempt. Memory O(q). |
| 7 | What guarantees do you provide? | At-least-once delivery attempt per enabled channel, ordered FIFO within priority (not across workers), terminal status or DLQ for every notification. |
| 8 | Where do preferences get checked? | Ideally at send time (late opt-outs) and at enqueue time (avoid queueing junk); the demo checks at enqueue. |
| 9 | How do you test retries without sleeping? | Inject `sleep` and record delays; scripted failing fakes; assert attempts and delays. |
| 10 | How would you scale to 10M notifications/hour? | Kafka/SQS per priority, autoscaled consumer groups, batching to providers, per-provider rate limiting, DLQ with replay, idempotent workers. See [HLD](../../HLD/13-case-studies/09-notification-system.md). |
| 11 | Template injection risks? | Use `substitute` with explicit params (no `eval`), HTML-escape for email, validate user-supplied values, limit template authors. |
| 12 | How is this related to pub/sub? | Upstream services publish domain events (OrderShipped); a subscriber translates events to `notify()` calls → [Pub-sub](./17-pub-sub-system.md). |

## 11. Common mistakes / red flags

- ❌ One giant `send_notification(type)` with `if email … elif sms …`.
- ❌ Sending inline in the request path; no queue.
- ❌ Retrying permanent errors, or retrying forever without backoff/jitter (retry storm).
- ❌ Sleeping inside the worker for backoff (wastes workers) in production code.
- ❌ Ignoring user preferences/opt-outs; no dedupe → users get 3 OTPs.
- ❌ Plain f-string templates that silently produce wrong text when a param is missing.
- ❌ One queue for everything (OTP starves behind promos).
- ❌ No terminal status/DLQ: failures vanish silently.

## 12. Level calibration

| Level | What the answer looks like |
|---|---|
| **Mid (SDE-2)** | Channel interface with implementations, templates, user preferences, basic async queue and retry count. |
| **Senior** | Strategy + Observer, priority handling, error classification with backoff, fallback chain, dedupe, DLQ, deterministic tests with scripted failures, concurrency reasoning. |
| **Staff** | Treats it as a platform: per-priority queues, provider failover and rate limits, outbox for transactional triggers, delivery receipts, compliance (opt-outs, quiet hours, GDPR), cost controls, SLOs and observability (delivery latency, DLQ depth), multi-region design. |

## Sources

- Problem framing: [ashishps1/awesome-low-level-design](https://github.com/ashishps1/awesome-low-level-design) and [donnemartin/system-design-primer](https://github.com/donnemartin/system-design-primer) (asynchronism and retry sections; paraphrased; code and analysis original).
