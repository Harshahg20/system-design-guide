# Design a Logging Framework (LLD)

> **Difficulty:** Medium · **Frequently reported at:** Amazon, Microsoft, Atlassian, Oracle (a well-known OOD/machine-coding prompt, modelled on Log4j / `java.util.logging`) · **Time budget:** 45 min
> **Patterns used:** [Singleton](../02-creational-patterns/01-singleton.md) (manager), [Chain of Responsibility](../04-behavioral-patterns/10-chain-of-responsibility.md) (handlers), [Strategy](../04-behavioral-patterns/03-strategy.md) (formatter, appender), [Decorator](../03-structural-patterns/04-decorator.md) (async appender), [Observer](../04-behavioral-patterns/02-observer.md) (appenders as subscribers) · **Roadmap topic mapped:** [Roadmap → LLD map](../07-topic-mapping/01-roadmap-to-lld-map.md)

## 1. Problem statement & clarifying questions

> "Design a logging library that applications can use to record messages at different severities and send them to different destinations."

| Group | Question | Assumption |
|---|---|---|
| Levels | Which severities? Ordered? | DEBUG < INFO < WARN < ERROR < FATAL, ordered ints |
| Destinations | Console, file, DB, remote? | Console, file, in-memory, plus an **async wrapper**; new sinks pluggable |
| Format | Plain text, JSON, custom pattern? | Pluggable `Formatter` |
| Config | Per-class loggers? Hierarchy? Runtime changes? | **Named, hierarchical loggers** (`app.db` inherits from `app`); level changeable at runtime |
| Routing | Different levels to different sinks? | Yes — via a **handler chain** (e.g. errors also page on-call) |
| Concurrency | Multi-threaded callers? Blocking I/O acceptable? | Yes. Callers must not block on disk → async appender |
| Overhead | Disabled levels must be cheap? | Yes — check level **before** building the message |
| Rotation/retention | Size/time rotation? | Mentioned in follow-ups |

## 2. Requirements (functional / non-functional / out of scope)

**Functional**
1. Log at 5 levels through a `Logger` obtained by name.
2. A logger has a threshold level; messages below it are dropped.
3. Loggers form a hierarchy: effective level and handlers are inherited from the parent.
4. Records flow through a **chain of handlers**; each handler selects levels, formats and writes to an appender.
5. Multiple formatters and appenders; add new ones without modifying existing code.
6. Runtime reconfiguration (change level, swap handlers).

**Non-functional**
- **Thread-safe**: lines from different threads must never be interleaved or lost.
- **Low overhead** when disabled: no string formatting, no allocations of a record.
- **Non-blocking** for the caller (async option) with bounded memory (back-pressure).
- Singleton registry must be safe to initialise from multiple threads.

**Out of scope**: log rotation/compression, network shipping, structured context (MDC), sampling (see §8).

## 3. Actors & use cases

| Actor | Use cases |
|---|---|
| **Application code** | Get logger · log message · check `is_enabled` |
| **Ops / SRE** | Change level at runtime · route errors to an alert sink |
| **Framework admin** | Register appenders/handlers/formatters |
| **Log consumer** (file, console, pager) | Receive formatted records |

## 4. Core entities & relationships

```mermaid
classDiagram
    class LogManager {
        <<singleton>>
        -dict loggers
        -Logger root
        +get_logger(name) Logger
    }
    class Logger {
        +name; +level; +parent; +propagate
        +log(level, msg, args)
        +is_enabled(level) bool
    }
    class LogRecord {
        +time
        +level
        +logger
        +message
        +thread
    }
    class LogHandler {
        +min_level; +max_level; +consume
        +handle(record)
        +set_next(handler)
    }
    class Formatter {
        <<interface>>
        +format(record) str
    }
    class SimpleFormatter
    class JsonFormatter
    class Appender {
        <<interface>>
        +append(line)
        +close()
    }
    class ConsoleAppender
    class FileAppender
    class MemoryAppender
    class AsyncAppender
    class Level {
        <<enumeration>>
        DEBUG
        INFO
        WARN
        ERROR
        FATAL
    }
    LogManager "1" o-- "many" Logger
    Logger --> Logger : parent
    Logger o-- LogHandler : head of chain
    LogHandler --> LogHandler : next
    LogHandler o-- Formatter
    LogHandler o-- Appender
    Logger ..> LogRecord : creates
    Formatter <|.. SimpleFormatter
    Formatter <|.. JsonFormatter
    Appender <|.. ConsoleAppender
    Appender <|.. FileAppender
    Appender <|.. MemoryAppender
    Appender <|.. AsyncAppender
    AsyncAppender o-- Appender : wraps
```

| Class | Responsibility |
|---|---|
| `LogManager` (**Singleton**) | Registry of named loggers; owns the root logger and the clock |
| `Logger` | Level gate + record creation + hierarchy propagation |
| `LogRecord` | Immutable event: time, level, logger, message, thread |
| `LogHandler` | One link in the chain: level range, formatter, appender, "consume or pass on" |
| `Formatter` | Record → string |
| `Appender` | String → destination (console/file/memory/async) |

> 💡 **Separate *what to write* (Formatter), *where to write* (Appender), and *whether to write* (Handler/level).** These three change independently — a classic SRP split that mirrors Log4j (Layout/Appender/Filter).

## 5. Design decisions & patterns

| Decision | Choice | Why | Rejected |
|---|---|---|---|
| Registry | **[Singleton](../02-creational-patterns/01-singleton.md)** `LogManager` with double-checked locking | Logging is the textbook global service: one registry so `get_logger("app")` returns the same object everywhere | Static methods only (can't inject clock/test), or passing loggers everywhere |
| Routing | **[Chain of Responsibility](../04-behavioral-patterns/10-chain-of-responsibility.md)** | Each handler decides "mine?" and "continue?". Add an `ERROR → pager` link without editing others | One big `if level == ...` in the logger |
| Formatting | **[Strategy](../04-behavioral-patterns/03-strategy.md)** | Text vs JSON vs custom pattern, switchable at runtime | Subclassing handlers per format |
| Output | **Strategy** `Appender` | File/console/network are interchangeable sinks | Logger writing directly to files |
| Async | **[Decorator](../03-structural-patterns/04-decorator.md)** `AsyncAppender(inner)` | Adds queueing to *any* appender; callers pay only `queue.put` | `AsyncFileAppender`, `AsyncConsoleAppender`… subclass explosion |
| Hierarchy | Dotted names → parent pointers; effective level = nearest ancestor with a level | Matches Log4j/`logging`; configure `app` once, `app.db` inherits | Flat map of loggers |
| Overhead | `is_enabled()` gate first, `%`-style lazy formatting | Disabled `debug()` costs one int comparison | f-strings at call sites (evaluated even when disabled) |
| Time | Clock owned by manager, replaceable | Deterministic tests | `datetime.now()` in `Logger` |

**Chain of Responsibility, but not the "pure" version.** GoF CoR stops at the first handler that handles the request. Logging often needs *both* "write to the file" and "also page on ERROR", so `LogHandler` has a `consume` flag: default is *handle and pass on*; set `consume=True` for the exclusive style (e.g. "DEBUG goes only to console").

**Observer vs CoR.** Appenders could be viewed as observers of a logger (publish record → N sinks). Here the *ordered, conditional* flow (level ranges, consume) is what the chain captures. If sinks are independent and unconditional, a plain list of observers is simpler.

## 6. Implementation (Python)

Save as `logging_framework.py`, run `python3 logging_framework.py`.

```python
"""Logging framework LLD - Singleton manager, hierarchical loggers, Chain of Responsibility
handlers, Strategy formatters/appenders, async appender (producer/consumer)."""
from __future__ import annotations

import json
import os
import queue
import sys
import tempfile
import threading
from abc import ABC, abstractmethod
from dataclasses import dataclass
from datetime import datetime, timedelta
from enum import IntEnum
from typing import Callable, Optional, TextIO


class Level(IntEnum):
    DEBUG = 10
    INFO = 20
    WARN = 30
    ERROR = 40
    FATAL = 50


@dataclass(frozen=True)
class LogRecord:
    time: datetime
    level: Level
    logger: str
    message: str
    thread: str


# ---------- Strategy: Formatter ----------
class Formatter(ABC):
    @abstractmethod
    def format(self, r: LogRecord) -> str: ...


class SimpleFormatter(Formatter):
    def format(self, r):
        return f"{r.time:%H:%M:%S} [{r.level.name:<5}] {r.logger}: {r.message}"


class JsonFormatter(Formatter):
    def format(self, r):
        return json.dumps({"ts": r.time.isoformat(), "level": r.level.name,
                           "logger": r.logger, "msg": r.message})


# ---------- Strategy: Appender (where bytes go) ----------
class Appender(ABC):
    @abstractmethod
    def append(self, line: str) -> None: ...
    def close(self) -> None: ...


class ConsoleAppender(Appender):
    def __init__(self, stream: Optional[TextIO] = None):
        self._stream, self._lock = stream, threading.Lock()

    def append(self, line):
        with self._lock:                         # lines from many threads never interleave
            print(line, file=self._stream or sys.stdout)


class FileAppender(Appender):
    def __init__(self, path: str):
        self._f, self._lock = open(path, "a", encoding="utf-8"), threading.Lock()

    def append(self, line):
        with self._lock:
            self._f.write(line + "\n")
            self._f.flush()

    def close(self):
        self._f.close()


class MemoryAppender(Appender):
    def __init__(self):
        self.lines: list[str] = []
        self._lock = threading.Lock()

    def append(self, line):
        with self._lock:
            self.lines.append(line)


class AsyncAppender(Appender):
    """Decorator: callers enqueue (cheap); one worker thread does the slow I/O."""
    _STOP = object()

    def __init__(self, inner: Appender, capacity: int = 10_000):
        self.inner = inner
        self._q: queue.Queue = queue.Queue(maxsize=capacity)       # bounded => back-pressure
        self._t = threading.Thread(target=self._run, daemon=True)
        self._t.start()

    def append(self, line):
        self._q.put(line)                                           # blocks if the queue is full

    def _run(self):
        while (item := self._q.get()) is not self._STOP:
            self.inner.append(item)

    def close(self):
        self._q.put(self._STOP)
        self._t.join()
        self.inner.close()


# ---------- Chain of Responsibility: handlers ----------
class LogHandler:
    """Each link writes records in [min_level, max_level] and may pass the record on."""
    def __init__(self, appender: Appender, formatter: Formatter = SimpleFormatter(),
                 min_level: Level = Level.DEBUG, max_level: Level = Level.FATAL,
                 consume: bool = False):
        self.appender, self.formatter = appender, formatter
        self.min_level, self.max_level, self.consume = min_level, max_level, consume
        self.next: Optional[LogHandler] = None

    def set_next(self, nxt: "LogHandler") -> "LogHandler":
        self.next = nxt
        return nxt                                                   # allows a.set_next(b).set_next(c)

    def handle(self, r: LogRecord) -> None:
        matched = self.min_level <= r.level <= self.max_level
        if matched:
            self.appender.append(self.formatter.format(r))
        if self.next and not (matched and self.consume):
            self.next.handle(r)


# ---------- Logger ----------
class Logger:
    def __init__(self, name: str, manager: "LogManager", parent: Optional["Logger"]):
        self.name, self._manager, self.parent = name, manager, parent
        self.level: Optional[Level] = None                           # None => inherit
        self.head: Optional[LogHandler] = None
        self.propagate = True

    def add_handler_chain(self, head: LogHandler) -> None:
        self.head = head

    @property
    def effective_level(self) -> Level:
        lg: Optional[Logger] = self
        while lg is not None:
            if lg.level is not None:
                return lg.level
            lg = lg.parent
        return Level.INFO

    def is_enabled(self, lvl: Level) -> bool:
        return lvl >= self.effective_level

    def log(self, lvl: Level, msg, *args) -> None:
        if not self.is_enabled(lvl):                                 # cheap early exit, before formatting
            return
        text = msg % args if args else str(msg)
        rec = LogRecord(self._manager.clock(), lvl, self.name, text, threading.current_thread().name)
        lg: Optional[Logger] = self
        while lg is not None:                                        # bubble up like java.util.logging
            if lg.head:
                lg.head.handle(rec)
            if not lg.propagate:
                break
            lg = lg.parent

    def debug(self, m, *a): self.log(Level.DEBUG, m, *a)
    def info(self, m, *a): self.log(Level.INFO, m, *a)
    def warn(self, m, *a): self.log(Level.WARN, m, *a)
    def error(self, m, *a): self.log(Level.ERROR, m, *a)
    def fatal(self, m, *a): self.log(Level.FATAL, m, *a)


# ---------- Singleton registry ----------
class LogManager:
    _instance: Optional["LogManager"] = None
    _guard = threading.Lock()

    def __new__(cls):
        if cls._instance is None:                                    # double-checked locking
            with cls._guard:
                if cls._instance is None:
                    inst = super().__new__(cls)
                    inst._loggers = {}
                    inst._lock = threading.Lock()
                    inst.clock = datetime.now
                    inst.root = Logger("root", inst, None)
                    inst._loggers["root"] = inst.root
                    cls._instance = inst
        return cls._instance

    def get_logger(self, name: str) -> Logger:
        with self._lock:
            if name in self._loggers:
                return self._loggers[name]
            parent_name = name.rsplit(".", 1)[0] if "." in name else "root"
            parent = self._loggers.get(parent_name) or self._create_parents(parent_name)
            lg = self._loggers[name] = Logger(name, self, parent)
            return lg

    def _create_parents(self, name: str) -> Logger:                  # lock already held
        if name in self._loggers:
            return self._loggers[name]
        parent_name = name.rsplit(".", 1)[0] if "." in name else "root"
        lg = self._loggers[name] = Logger(name, self, self._create_parents(parent_name))
        return lg


class StepClock:
    """Deterministic clock: each call advances 1 second."""
    def __init__(self):
        self.t = datetime(2026, 3, 1, 12, 0, 0)
        self._lock = threading.Lock()

    def __call__(self):
        with self._lock:
            self.t += timedelta(seconds=1)
            return self.t


if __name__ == "__main__":
    mgr = LogManager()
    assert mgr is LogManager(), "singleton"
    mgr.clock = StepClock()

    tmpdir = tempfile.mkdtemp()
    log_path = os.path.join(tmpdir, "app.log")
    alerts = MemoryAppender()

    # chain: console(DEBUG..WARN) -> file(>=WARN) -> alerts(>=ERROR, JSON)
    console = LogHandler(ConsoleAppender(), min_level=Level.DEBUG, max_level=Level.WARN)
    filelog = LogHandler(FileAppender(log_path), min_level=Level.WARN)
    pager = LogHandler(alerts, JsonFormatter(), min_level=Level.ERROR)
    console.set_next(filelog).set_next(pager)
    mgr.root.level = Level.INFO
    mgr.root.add_handler_chain(console)

    app, db = mgr.get_logger("app"), mgr.get_logger("app.db")
    app.debug("hidden: below INFO")
    app.info("service starting on port %d", 8080)
    db.info("connected to %s", "postgres://db1")
    app.warn("disk at %d%%", 91)
    db.error("query failed: %s", "timeout")
    db.level = Level.DEBUG                                  # per-logger override
    db.debug("now visible (db overrides level to DEBUG)")
    app.fatal("shutting down")

    print("--- file (>= WARN) ---")
    print(open(log_path).read().rstrip())
    print("--- pager (>= ERROR, JSON) ---")
    print(*alerts.lines, sep="\n")

    # lazy formatting: the expensive argument is never built when the level is disabled
    calls = []
    class Expensive:
        def __str__(self):
            calls.append(1); return "big-object"
    app.debug("dump: %s", Expensive())                      # root=INFO but app inherits INFO -> disabled
    # NOTE: args are evaluated lazily by %-formatting only when enabled
    print("expensive __str__ calls while disabled:", len(calls))

    # async appender under contention: 8 threads x 500 lines
    mem = MemoryAppender()
    asyncapp = AsyncAppender(mem)
    mgr.get_logger("bulk").add_handler_chain(LogHandler(asyncapp))
    bulk = mgr.get_logger("bulk")
    bulk.propagate = False                                  # don't also write to the root's console

    def spam(i):
        for j in range(500):
            bulk.info("worker %d line %d", i, j)
    ts = [threading.Thread(target=spam, args=(i,), name=f"w{i}") for i in range(8)]
    [t.start() for t in ts]; [t.join() for t in ts]
    asyncapp.close()                                        # flush
    ok = all(" bulk: worker " in l for l in mem.lines)
    print(f"async appender: {len(mem.lines)} lines written (expected 4000), all intact: {ok}")

    filelog.appender.close()
```

**Demo output (real run):**

```text
12:00:01 [INFO ] app: service starting on port 8080
12:00:02 [INFO ] app.db: connected to postgres://db1
12:00:03 [WARN ] app: disk at 91%
12:00:05 [DEBUG] app.db: now visible (db overrides level to DEBUG)
--- file (>= WARN) ---
12:00:03 [WARN ] app: disk at 91%
12:00:04 [ERROR] app.db: query failed: timeout
12:00:06 [FATAL] app: shutting down
--- pager (>= ERROR, JSON) ---
{"ts": "2026-03-01T12:00:04", "level": "ERROR", "logger": "app.db", "msg": "query failed: timeout"}
{"ts": "2026-03-01T12:00:06", "level": "FATAL", "logger": "app", "msg": "shutting down"}
expensive __str__ calls while disabled: 0
async appender: 4000 lines written (expected 4000), all intact: True
```

Notes: the first four lines come from the console handler (DEBUG..WARN); the last of them is the debug line that became visible after `db.level = DEBUG` (ERROR/FATAL skip the console because its range ends at WARN). The file receives WARN and above because the file handler is the next link. The pager (JSON) only gets ERROR and FATAL. `app.debug("hidden: ...")` never reached any handler because the logger gate dropped it. The lazy-formatting probe shows `__str__` was **not** called for a disabled level. The async run — 8 threads × 500 lines — wrote exactly 4000 intact lines.

## 7. Concurrency & consistency considerations

- **Singleton creation race.** Two threads calling `LogManager()` simultaneously could create two registries. Double-checked locking (`if None → lock → if None`) makes creation safe; in CPython the first check is a cheap read. In Python you can also simply create the instance at module import.
- **Registry map.** `get_logger` guards the dict with a lock (create-if-absent is check-then-act). After creation, loggers are read-mostly; per-call lookups by applications should cache the logger in a module variable.
- **Appender atomicity.** Each appender holds a lock around `write + flush`, so lines are never interleaved. File handles are *not* safe to write concurrently otherwise.
- **Async appender = producer/consumer.** Many producers call `put`, one consumer drains. A bounded queue gives **back-pressure** (producers block when full). Alternatives: drop oldest/newest with a counter, which is what many production libraries offer for non-critical logs. See [producer–consumer](../05-concurrency/02-concurrency-patterns.md) and [back pressure](../../HLD/07-asynchronism/03-back-pressure.md).
- **Flush on shutdown.** `close()` enqueues a sentinel and joins the worker; otherwise buffered logs are lost on exit. Production libraries also flush on `FATAL`.
- **Ordering.** With a single consumer, per-producer order is preserved and global order is the enqueue order.
- **Timestamp ordering.** Timestamps are taken in the caller thread at log time — not when written — so async logging still shows true event time.
- **Reconfiguration at runtime.** Swapping `logger.head` is a single reference assignment (atomic in CPython); for complex reconfiguration build a new chain, then swap.

## 8. Extensibility — "what if the interviewer adds…"

| Follow-up | How the design absorbs it |
|---|---|
| **Log rotation (size/time)** | `RollingFileAppender` implementing `Appender`: check size/time inside the lock, close + rename + reopen. Nothing else changes. |
| **Database / HTTP / Kafka sink** | New `Appender`; wrap in `AsyncAppender` plus batching and retry (see [retry](../../HLD/11-reliability-resiliency-security/02-resiliency-patterns.md)). |
| **Structured logging / context (MDC)** | Add `extra: dict` to `LogRecord`; a `ContextVar`-based "mapped diagnostic context" merged by the logger. `JsonFormatter` already suits this. |
| **Filters (e.g. sampling, redact PII)** | A `Filter` interface (`accept(record) -> bool`) in `LogHandler`, or a [Decorator](../03-structural-patterns/04-decorator.md) around `Formatter` that masks emails/credit cards. |
| **Dynamic config reload** | `LogConfigWatcher` observer on a config file; rebuilds chains and swaps heads atomically. |
| **Different level per sink** | Already supported through `min_level`/`max_level` per handler. |
| **Drop vs block when queue is full** | `OverflowPolicy` strategy: `BLOCK`, `DROP_NEWEST`, `DROP_OLDEST`. |
| **Distributed tracing correlation** | Inject `trace_id` into every record from a `ContextVar`; formatter emits it. See [instrumentation](../../HLD/09-monitoring/03-instrumentation-visualization-alerts.md). |

## 9. Testing approach

| # | Test | Expected |
|---|---|---|
| 1 | `info` with logger level WARN | Nothing written |
| 2 | Child logger without level | Inherits parent's effective level; overriding child level wins |
| 3 | Chain with `consume=True` on a matching link | Later handlers don't receive it |
| 4 | Two formatters, same record | Text vs JSON outputs exactly as specified (fixed clock) |
| 5 | Lazy formatting | Disabled call never invokes `__str__` |
| 6 | `get_logger("x")` from 50 threads | All get the same instance |
| 7 | 8 threads × N lines into `MemoryAppender` | N×8 lines, none corrupted |
| 8 | `AsyncAppender.close()` | All queued lines flushed before returning |
| 9 | Full queue, `put` blocks | Producer resumes after the consumer drains |
| 10 | File appender after `close()` | Writes are rejected / file closed cleanly |

```python
def test_level_inheritance():
    m = LogManager(); m.clock = StepClock()
    mem = MemoryAppender()
    m.root.level, m.root.head = Level.WARN, LogHandler(mem)
    child = m.get_logger("svc.api")
    child.info("dropped"); child.error("kept")
    assert [l.split(": ")[-1] for l in mem.lines] == ["kept"]
```

## 10. Interview Q&A

**1. Why a Singleton here, and what are the downsides?**
There must be one registry per process so that `get_logger("x")` is consistent. Downsides: global mutable state hurts testing and hides dependencies. Mitigate by making the clock/handlers replaceable and offering `reset()` for tests.

**2. Why Chain of Responsibility for handlers?**
Handlers have conditional, ordered logic ("console for INFO-WARN, file for WARN+, pager for ERROR+"). The chain lets you add/remove links without altering the logger. With `consume=False` it behaves like a pipeline; with `True` like classic CoR.

**3. Where does Strategy appear?**
`Formatter` and `Appender`: each is a one-method interface with interchangeable implementations. The same record can be formatted as text for the console and JSON for the pager.

**4. How do you keep disabled logging nearly free?**
`is_enabled(level)` runs first; message formatting (`msg % args`) and record creation happen afterwards. In Python's own `logging`, arguments are also lazily applied. Never build expensive strings at the call site (or guard with `if logger.is_enabled(DEBUG)`).

**5. How do you avoid slowing the application with disk I/O?**
`AsyncAppender`: callers `put` into a bounded queue; one daemon thread writes. Trade-offs: possible loss on crash (buffered messages), ordering only per queue, and a policy is needed for a full queue (block, drop).

**6. What if the queue fills up?**
Choose by criticality: block (safe, slows producers), drop newest/oldest and count drops (keeps app fast), or spill to disk. Audit logs: block or persist synchronously. Debug logs: drop.

**7. How do thread-safety and ordering interplay?**
Appender locks guarantee atomic lines. With one async consumer, order is enqueue order. With multiple consumers you gain throughput but lose global order; add sequence numbers if needed.

**8. How does logger hierarchy work?**
Name `a.b.c` has parent `a.b`, whose parent is `a`, then `root`. Effective level = first non-null level walking up. Handlers on ancestors also receive the record if `propagate` is true.

**9. How would you implement log rotation safely?**
`RollingFileAppender`: inside the appender lock check size/time; flush, close, rename `app.log → app.log.1` (shifting older ones), open a new file. Do it in the single async consumer to avoid contention.

**10. How would you make this work across services?**
Libraries write structured JSON with `trace_id`/`service`; an agent (Filebeat/Fluent Bit) ships to a central store. LLD hands over to HLD: see [metrics, logging & monitoring system](../../HLD/13-case-studies/26-metrics-logging-monitoring-system.md).

**11. What's the complexity of `log()`?**
O(depth of logger hierarchy + length of handler chain) — both tiny, constant in practice. Level check is O(depth) too; cache effective level and invalidate on config change if hot.

**12. How do you test a Singleton?**
Provide `reset()`/injection seam for tests, or avoid Singleton access in the code under test by passing a `Logger` in. Replace the clock (`StepClock`) to make output deterministic.

## 11. Common mistakes / red flags

- ❌ Formatting the message before checking the level.
- ❌ One god `Logger` class with `if destination == "file"` branches.
- ❌ Non-thread-safe singleton (`if _instance is None: _instance = X()` with no lock) or non-thread-safe file writes.
- ❌ No story for flush on shutdown or for queue overflow.
- ❌ Hard-coding the formatter inside the appender.
- ❌ Making every `Logger` a singleton (the *manager* is the singleton, not each logger).
- ❌ Using an unbounded queue — memory blow-up under a log storm.
- ⚠️ Logging secrets/PII with no redaction hook.

## 12. Level calibration

| Level | Looks like |
|---|---|
| **Mid** | `Logger`, `Level`, a few appenders, a formatter; may use `if/else` for routing; Singleton for the logger with a lock when prompted. |
| **Senior** | Clean Formatter/Appender/Handler separation, CoR routing, hierarchical loggers, lazy formatting, async appender with bounded queue and flush, thread-safe singleton, deterministic tests. |
| **Staff** | Reasons about loss vs latency trade-offs (overflow policies, crash durability), structured logging & context propagation, config hot-reload, rotation under contention, and how logs flow into an observability pipeline (sampling, cost, PII). |

## Sources

- Problem list: [ashishps1/awesome-low-level-design](https://github.com/ashishps1/awesome-low-level-design) (paraphrased; design and code are original).
- Design inspiration: Python [`logging` docs](https://docs.python.org/3/library/logging.html) and [Apache Log4j 2 architecture](https://logging.apache.org/log4j/2.x/manual/architecture.html).
- Background: [donnemartin/system-design-primer](https://github.com/donnemartin/system-design-primer).
- Related: [Singleton](../02-creational-patterns/01-singleton.md), [Chain of Responsibility](../04-behavioral-patterns/10-chain-of-responsibility.md), [Call center](./11-call-center.md).
