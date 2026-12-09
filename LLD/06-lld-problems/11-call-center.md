# Design a Call Center (LLD)

> **Difficulty:** Medium · **Frequently reported at:** Amazon, Microsoft, Salesforce, Oracle, Goldman Sachs (the call-center dispatcher is a classic from Cracking-the-Coding-Interview's OOD chapter and appears in Grokking-style OOD lists) · **Time budget:** 45 min
> **Patterns used:** [Chain of Responsibility](../04-behavioral-patterns/10-chain-of-responsibility.md) (level escalation), [Strategy](../04-behavioral-patterns/03-strategy.md) (assignment), [Observer](../04-behavioral-patterns/02-observer.md) (call events), [State](../04-behavioral-patterns/05-state.md) (call lifecycle, light), [Singleton](../02-creational-patterns/01-singleton.md) (optional dispatcher) · **Roadmap topic mapped:** [Roadmap → LLD map](../07-topic-mapping/01-roadmap-to-lld-map.md)

## 1. Problem statement & clarifying questions

> "A call center has three levels of employees: respondents, managers and directors. An incoming call goes to a free respondent; if the respondent can't handle it, it escalates to a manager, then a director. Design the system."

| Group | Question | Assumption |
|---|---|---|
| Staff | Levels and counts? | Respondent < Manager < Director; any number each |
| Routing | Which free employee gets a call? | Lowest eligible level first; among equals, **longest idle** (pluggable) |
| Escalation | Who decides? | The current employee calls `escalate`; the call needs at least the next level |
| Queueing | What if nobody is free? | Call waits in a queue; **VIP first**, then FIFO; escalated calls jump the line |
| Capacity | One call per employee? | Yes |
| Abandon | Callers hang up while waiting? | Follow-up (timeout/abandon) |
| Skills | Language/product skills? | Follow-up (skill-based routing) |
| Observability | Logs/metrics? | Events via Observer |
| Concurrency | Many calls arriving simultaneously? | Yes, thread-safe dispatcher |

## 2. Requirements (functional / non-functional / out of scope)

**Functional**
1. Maintain employees with a level and availability.
2. Dispatch a new call to a free employee, preferring the lowest qualified level.
3. Escalate a call to the next level; if nobody is free there, queue it **at the front**.
4. If nobody is free at all, queue the call (VIP before normal, then arrival order).
5. When an employee finishes, assign the next eligible waiting call automatically.
6. Emit events for assignment, queueing, escalation and completion.

**Non-functional**
- **Never double-book** an employee; never lose a call.
- **Fair**: pluggable strategy (longest idle by default).
- **Extensible**: add levels/skills/strategies without rewriting dispatch.
- Dispatch is O(#employees) for the demo — fine at call-centre scale (hundreds).

**Out of scope**: telephony/IVR, recording, shift schedules, real-time voice, billing.

## 3. Actors & use cases

| Actor | Use cases |
|---|---|
| **Caller** | Place call · wait · be served |
| **Respondent / Manager / Director** | Take call · resolve · escalate |
| **Dispatcher** (system) | Route, queue, drain |
| **Supervisor** | Monitor queue, view reports |

```mermaid
stateDiagram-v2
    [*] --> QUEUED: no free employee
    [*] --> IN_PROGRESS: assigned immediately
    QUEUED --> IN_PROGRESS: employee frees up
    IN_PROGRESS --> ESCALATED: employee escalates
    ESCALATED --> IN_PROGRESS: higher-level employee takes it
    ESCALATED --> ESCALATED: waiting for higher level (front of queue)
    IN_PROGRESS --> COMPLETED
    COMPLETED --> [*]
```

## 4. Core entities & relationships

```mermaid
classDiagram
    class Dispatcher {
        -LevelHandler head
        -List~Call~ queue
        +submit(caller, issue, priority) Call
        +complete(call_id)
        +escalate(call_id)
        +subscribe(listener)
    }
    class LevelHandler {
        +level; +employees; +next
        +assign(call) Employee
    }
    class Employee {
        +name
        +level
        +current
        +handled
        +available
    }
    class Call {
        +id
        +caller
        +priority
        +min_level
        +status
        +handled_by
    }
    class Level {
        <<enumeration>>
        RESPONDENT
        MANAGER
        DIRECTOR
    }
    class CallStatus {
        <<enumeration>>
        QUEUED
        IN_PROGRESS
        ESCALATED
        COMPLETED
    }
    class AssignmentStrategy {
        <<interface>>
        +choose(candidates) Employee
    }
    class LongestIdleStrategy
    class FewestHandledStrategy
    class CallListener {
        <<interface>>
        +on_event(kind, text, call)
    }
    Dispatcher *-- LevelHandler
    LevelHandler --> LevelHandler : next
    LevelHandler o-- Employee
    LevelHandler o-- AssignmentStrategy
    Dispatcher o-- Call : queue
    Dispatcher o-- CallListener
    Employee --> Call : current
    Employee --> Level
    AssignmentStrategy <|.. LongestIdleStrategy
    AssignmentStrategy <|.. FewestHandledStrategy
```

| Class | Responsibility |
|---|---|
| `Employee` | Identity, level, current call, fairness counters. Knows how to take/release a call |
| `LevelHandler` | One link of the chain: free & qualified at *my* level? take it : pass on |
| `AssignmentStrategy` | Choose among free candidates |
| `Call` | Data + status + `min_level` (raised by escalation) + route history |
| `Dispatcher` | Entry point, owns queue and lock, drains queue when someone frees up, emits events |

## 5. Design decisions & patterns

| Decision | Choice | Why | Rejected |
|---|---|---|---|
| Routing | **[Chain of Responsibility](../04-behavioral-patterns/10-chain-of-responsibility.md)** respondent → manager → director | Mirrors the business rule; add a "VP" level by linking another handler | `if/elif` per level in the dispatcher |
| Two kinds of "passing up" | **Capacity overflow** (no free respondent → try manager) and **capability escalation** (respondent can't solve → `min_level` raised) | The same chain handles both: `assign` skips handlers below `call.min_level` | Separate code paths that drift |
| Employee choice | **[Strategy](../04-behavioral-patterns/03-strategy.md)** (longest idle / fewest handled / skill match) | Fairness policy changes often | Hard-coded "first in list" (starves the same person) |
| Waiting calls | One priority-aware list + `_drain()` after every release | Simple, correct; VIP first, escalated ahead of everyone | Per-level queues (more complex; needed only at scale) |
| Events | **[Observer](../04-behavioral-patterns/02-observer.md)** with a `kind` | Dashboards, metrics, auto-complete simulators plug in | Prints/logging inside dispatch logic |
| Concurrency | Single `RLock` in `Dispatcher` | State (employees + queue + call status) changes together | Per-employee locks without a global ordering → deadlocks/lost calls |
| Employee as subclasses | Single `Employee` with a `Level` enum | Levels differ by data, not behaviour. Subclassing `Respondent/Manager/Director` is the textbook answer but adds no behaviour here | Class per level (justified only if behaviour differs, e.g. `can_approve_refund()`) |

> 💡 **Interview tip:** call out that Chain of Responsibility here is *not* a pure "first handler that can handle it, stops": the call is offered upward only when lower levels are **busy or unqualified**. Saying this precisely shows you understand the pattern's variants.

## 6. Implementation (Python)

Save as `call_center.py`, run `python3 call_center.py`.

```python
"""Call Center LLD - employee levels, Chain of Responsibility escalation, waiting queue with
priority, assignment Strategy, Observer events, thread-safe dispatcher."""
from __future__ import annotations

import itertools
import threading
from abc import ABC, abstractmethod
from dataclasses import dataclass, field
from enum import Enum, IntEnum
from typing import Callable, Optional


class Level(IntEnum):
    RESPONDENT = 1
    MANAGER = 2
    DIRECTOR = 3


class CallStatus(Enum):
    QUEUED = 1
    IN_PROGRESS = 2
    ESCALATED = 3
    COMPLETED = 4


class CallCenterError(Exception): ...
class CannotEscalateError(CallCenterError): ...
class NotFoundError(CallCenterError): ...


@dataclass
class Call:
    id: int
    caller: str
    issue: str
    priority: int = 0                       # 0 normal, 1 VIP
    min_level: Level = Level.RESPONDENT     # raised on escalation
    status: CallStatus = CallStatus.QUEUED
    handled_by: list = field(default_factory=list)


class Employee:
    def __init__(self, name: str, level: Level):
        self.name, self.level = name, level
        self.current: Optional[Call] = None
        self.handled = 0
        self.idle_since = 0                  # logical time of last release (for fairness)

    @property
    def available(self) -> bool:
        return self.current is None

    def take(self, call: Call) -> None:
        if self.current is not None:         # defensive: must never happen
            raise CallCenterError(f"{self.name} already on a call")
        self.current = call
        call.status = CallStatus.IN_PROGRESS
        call.handled_by.append(self.name)

    def release(self, tick: int) -> Call:
        call, self.current = self.current, None
        self.handled += 1
        self.idle_since = tick
        return call


# ---------- Strategy: choose among free, qualified employees ----------
class AssignmentStrategy(ABC):
    @abstractmethod
    def choose(self, candidates: list[Employee]) -> Employee: ...


class LongestIdleStrategy(AssignmentStrategy):
    def choose(self, candidates):
        return min(candidates, key=lambda e: (e.idle_since, e.name))


class FewestHandledStrategy(AssignmentStrategy):
    def choose(self, candidates):
        return min(candidates, key=lambda e: (e.handled, e.name))


# ---------- Observer ----------
class CallListener(ABC):
    @abstractmethod
    def on_event(self, kind: str, text: str, call: Call) -> None: ...


class EventLog(CallListener):
    def __init__(self):
        self.lines: list[str] = []

    def on_event(self, kind, text, call):
        self.lines.append(text)


# ---------- Chain of Responsibility: level pools ----------
class LevelHandler:
    """One link per level; offers a call to its own free employees, else passes it up the chain."""
    def __init__(self, level: Level, employees: list[Employee], strategy: AssignmentStrategy):
        self.level, self.employees, self.strategy = level, employees, strategy
        self.next: Optional[LevelHandler] = None

    def set_next(self, n: "LevelHandler") -> "LevelHandler":
        self.next = n
        return n

    def assign(self, call: Call) -> Optional[Employee]:
        if self.level >= call.min_level:
            free = [e for e in self.employees if e.available]
            if free:
                chosen = self.strategy.choose(free)
                chosen.take(call)
                return chosen
        return self.next.assign(call) if self.next else None


class Dispatcher:
    def __init__(self, employees: list[Employee], strategy: AssignmentStrategy = LongestIdleStrategy()):
        by_level = {lv: [e for e in employees if e.level == lv] for lv in Level}
        handlers = [LevelHandler(lv, by_level[lv], strategy) for lv in Level]
        for a, b in zip(handlers, handlers[1:]):
            a.set_next(b)
        self.head = handlers[0]
        self._employees = {e.name: e for e in employees}
        self._queue: list[Call] = []                         # waiting calls
        self._calls: dict[int, Call] = {}
        self._ids = itertools.count(1)
        self._tick = 0
        self._lock = threading.RLock()
        self._listeners: list[CallListener] = []

    def subscribe(self, l: CallListener) -> None:
        self._listeners.append(l)

    def _emit(self, kind: str, text: str, call: Call) -> None:
        for l in self._listeners:
            l.on_event(kind, text, call)

    def _try_assign(self, call: Call) -> bool:
        emp = self.head.assign(call)
        if emp:
            self._emit("assigned", f"call {call.id} ({call.caller}, {call.issue}) -> {emp.name} [{emp.level.name}]", call)
            return True
        return False

    def submit(self, caller: str, issue: str, priority: int = 0) -> Call:
        with self._lock:
            call = Call(next(self._ids), caller, issue, priority)
            self._calls[call.id] = call
            if not self._try_assign(call):
                self._queue.append(call)
                self._emit("queued", f"call {call.id} ({caller}) queued (position {len(self._queue)})", call)
            return call

    def _get(self, call_id: int) -> Call:
        if call_id not in self._calls:
            raise NotFoundError(f"call {call_id}")
        return self._calls[call_id]

    def _employee_of(self, call: Call) -> Employee:
        for e in self._employees.values():
            if e.current is call:
                return e
        raise NotFoundError(f"call {call.id} not in progress")

    def complete(self, call_id: int) -> None:
        with self._lock:
            call = self._get(call_id)
            emp = self._employee_of(call)
            self._tick += 1
            emp.release(self._tick)
            call.status = CallStatus.COMPLETED
            self._emit("completed", f"call {call.id} completed by {emp.name}", call)
            self._drain()

    def escalate(self, call_id: int) -> None:
        with self._lock:
            call = self._get(call_id)
            emp = self._employee_of(call)
            if emp.level is Level.DIRECTOR:
                raise CannotEscalateError("director is the last level")
            call.min_level = Level(emp.level + 1)
            self._tick += 1
            emp.release(self._tick)
            emp.handled -= 1                               # didn't resolve it
            call.status = CallStatus.ESCALATED
            self._emit("escalated", f"call {call.id} escalated by {emp.name} to {call.min_level.name}+", call)
            if not self._try_assign(call):
                self._queue.insert(0, call)                # escalated calls jump the queue
                self._emit("waiting", f"call {call.id} waiting for a {call.min_level.name}", call)
            self._drain()

    def _drain(self) -> None:
        """Hand waiting calls (VIP first, then oldest) to anyone who is now free and qualified."""
        progressed = True
        while progressed and self._queue:
            progressed = False
            for call in sorted(self._queue, key=lambda c: (c.status is not CallStatus.ESCALATED, -c.priority, c.id)):
                if self._try_assign(call):
                    self._queue.remove(call)
                    progressed = True
                    break

    def waiting(self) -> list[int]:
        with self._lock:
            return [c.id for c in self._queue]


if __name__ == "__main__":
    staff = [Employee("Rita", Level.RESPONDENT), Employee("Raj", Level.RESPONDENT),
             Employee("Mona", Level.MANAGER), Employee("Dev", Level.DIRECTOR)]
    d = Dispatcher(staff)
    log = EventLog(); d.subscribe(log)

    c1 = d.submit("alice", "password reset")
    c2 = d.submit("bob", "billing dispute")
    c3 = d.submit("carol", "outage", priority=1)         # respondents busy -> goes to the manager
    c4 = d.submit("dan", "refund")                       # manager busy -> director
    c5 = d.submit("erin", "how-to question")             # everyone busy -> queued
    c6 = d.submit("vip-frank", "contract renewal", priority=1)   # queued, but ahead of erin
    print("waiting queue:", d.waiting(), "(VIP 6 will be served before 5)")

    d.escalate(c2.id)                                    # Rita can't solve bob's issue -> needs a manager; Rita frees up
    d.complete(c1.id)                                    # Raj frees up -> next waiting call (erin)
    d.complete(c3.id)                                    # Mona frees up -> bob's escalated call jumps the queue
    d.complete(c4.id)                                    # Dev frees up (nothing left in queue)
    d.escalate(c2.id)                                    # Mona can't solve it either -> director
    try:
        d.escalate(c2.id)                                # director is the end of the chain
    except CallCenterError as e:
        print("error:", type(e).__name__, "-", e)
    print("\n".join(log.lines))
    print("bob's call route:", " -> ".join(c2.handled_by))

    # concurrency: 12 staff, 300 calls from 10 threads; each call finishes shortly after assignment
    staff2 = ([Employee(f"R{i}", Level.RESPONDENT) for i in range(8)] +
              [Employee(f"M{i}", Level.MANAGER) for i in range(3)] + [Employee("D0", Level.DIRECTOR)])
    d2 = Dispatcher(staff2)
    total = 300
    done = threading.Semaphore(0)
    in_flight, peak, stat_lock = [0], [0], threading.Lock()

    class AutoFinish(CallListener):                        # simulates agents completing calls
        def on_event(self, kind, text, call):
            if kind == "assigned":
                with stat_lock:
                    in_flight[0] += 1
                    peak[0] = max(peak[0], in_flight[0])
                threading.Timer(0.002, finish, args=(call.id,)).start()

    def finish(cid):
        with stat_lock:
            in_flight[0] -= 1
        d2.complete(cid)
        done.release()

    d2.subscribe(AutoFinish())

    def caller(n):
        for k in range(30):
            d2.submit(f"c{n}-{k}", "issue", priority=k % 2)
    ts = [threading.Thread(target=caller, args=(n,)) for n in range(10)]
    [t.start() for t in ts]; [t.join() for t in ts]
    for _ in range(total):
        done.acquire()
    print(f"\n{total} concurrent calls: handled={sum(e.handled for e in staff2)}, "
          f"still waiting={len(d2.waiting())}, peak simultaneous calls={peak[0]} (staff={len(staff2)})")
```

**Demo output (real run):**

```text
waiting queue: [5, 6] (VIP 6 will be served before 5)
error: CannotEscalateError - director is the last level
call 1 (alice, password reset) -> Raj [RESPONDENT]
call 2 (bob, billing dispute) -> Rita [RESPONDENT]
call 3 (carol, outage) -> Mona [MANAGER]
call 4 (dan, refund) -> Dev [DIRECTOR]
call 5 (erin) queued (position 1)
call 6 (vip-frank) queued (position 2)
call 2 escalated by Rita to MANAGER+
call 2 waiting for a MANAGER
call 6 (vip-frank, contract renewal) -> Rita [RESPONDENT]
call 1 completed by Raj
call 5 (erin, how-to question) -> Raj [RESPONDENT]
call 3 completed by Mona
call 2 (bob, billing dispute) -> Mona [MANAGER]
call 4 completed by Dev
call 2 escalated by Mona to DIRECTOR+
call 2 (bob, billing dispute) -> Dev [DIRECTOR]
bob's call route: Rita -> Mona -> Dev

300 concurrent calls: handled=300, still waiting=0, peak simultaneous calls=12 (staff=12)
```

Notes: Carol's call skipped the busy respondents and went to the manager; Dan's reached the director (overflow). Erin queued; VIP Frank queued behind her but was assigned first once Rita freed up (priority). Bob's escalation from Rita jumped the queue and later ran Rita → Mona → Dev. Escalating beyond the director raised `CannotEscalateError`. The stress test (300 calls from 10 threads, 12 staff) handled every call with exactly 12 simultaneous calls at peak and none left waiting.

## 7. Concurrency & consistency considerations

- **Shared state.** Employees' `current`, the waiting list and each call's `status` must change together. One `RLock` around `submit`, `complete`, `escalate` (re-entrant because `escalate → _drain → _try_assign`) keeps this atomic.
- **Invariants.** (1) an employee has ≤ 1 call; (2) a call is in exactly one place: waiting list, an employee, or completed; (3) when someone is free and a qualified call is waiting, it's assigned (no *lost wake-ups*, because `_drain()` runs under the same lock on every release). `Employee.take` defends invariant 1 by raising.
- **Event callbacks.** Listeners run under the lock. They must not block or call back synchronously in ways that can deadlock; the demo's auto-complete listener only schedules a timer thread (`threading.Timer`) that calls `complete` later. Production: publish to a queue.
- **Fairness vs throughput.** One lock serialises dispatch, which is fine at call-centre rates (hundreds of calls/s at most). For huge scale partition by queue/skill and use one dispatcher thread per partition (actor model) — see [concurrency patterns](../05-concurrency/02-concurrency-patterns.md).
- **Starvation.** VIP-first can starve normal calls; add aging (priority increases with wait time) if needed.
- **Blocking alternative.** A `Condition`-based worker design: each employee is a thread waiting on a priority queue (`queue.PriorityQueue`) — natural but harder to enforce level rules.
- See [Concurrency fundamentals](../05-concurrency/01-concurrency-fundamentals.md).

## 8. Extensibility — "what if the interviewer adds…"

| Follow-up | How the design absorbs it |
|---|---|
| **Skill-based routing (language, product)** | `Call.required_skills`, `Employee.skills`; `LevelHandler.assign` filters on skills. Or a `SkillMatchStrategy`. |
| **More levels (VP, tier-0 bot)** | Add a `Level` member and a handler in the chain; no change elsewhere. |
| **Caller abandonment / max wait** | Each waiting `Call` has `enqueued_at`; a timer/`_drain` pass removes calls past max wait and emits `ABANDONED`; or offers callback. |
| **Callbacks & IVR menus** | IVR assigns `issue_type` → routes to a skill group; callback creates an outbound `Call` at off-peak. |
| **Shifts / availability (BREAK, OFFLINE)** | `Employee.status` enum (`AVAILABLE`, `BUSY`, `BREAK`, `OFFLINE`); `available` becomes a property of status; [State](../04-behavioral-patterns/05-state.md) pattern for transitions. |
| **Real-time dashboards & metrics** | `MetricsListener` computing queue length, wait time, abandon rate; see [monitoring](../../HLD/09-monitoring/03-instrumentation-visualization-alerts.md). |
| **Multi-site / distributed center** | Dispatcher per site + a router (HLD concern): see [load balancer](../../HLD/13-case-studies/31-load-balancer.md) and [message queues](../../HLD/07-asynchronism/01-message-queues.md). |
| **Different fairness policies per team** | Inject different `AssignmentStrategy` into each `LevelHandler`. |
| **Call transfer between peers** | `transfer(call_id, to_employee)` as another command on the dispatcher; keep route history. |

## 9. Testing approach

| # | Test | Expected |
|---|---|---|
| 1 | One free respondent | Gets the call |
| 2 | All respondents busy, manager free | Manager gets it |
| 3 | Everyone busy | Call queued with correct position |
| 4 | Employee completes | Next waiting call assigned immediately |
| 5 | VIP vs normal in queue | VIP assigned first; equals in FIFO order |
| 6 | Escalate respondent → manager | Manager gets it; if none free the call jumps to queue front |
| 7 | Escalate director | `CannotEscalateError` |
| 8 | Complete unknown / not-in-progress call | `NotFoundError` |
| 9 | Strategy: longest idle | Rotates evenly among respondents |
| 10 | 300 calls, 12 staff, 10 threads | All handled; peak = 12; none waiting |

```python
def test_vip_beats_normal():
    staff = [Employee("r1", Level.RESPONDENT)]
    d = Dispatcher(staff)
    first = d.submit("a", "x")
    normal = d.submit("b", "x")
    vip = d.submit("c", "x", priority=1)
    d.complete(first.id)
    assert vip.status is CallStatus.IN_PROGRESS and normal.status is CallStatus.QUEUED
```

## 10. Interview Q&A

**1. Why Chain of Responsibility, and how is this version different from the textbook one?**
Each level either takes the call or passes it on — the chain encodes the escalation order without conditionals. Here a handler passes on both when it has nobody *free* and when the call needs a *higher level*. The classic version stops at the first handler that "can handle"; ours is a routing variant.

**2. Why is `Employee` not subclassed into `Respondent`/`Manager`/`Director`?**
They differ in rank, not behaviour. A `Level` enum plus data keeps the model flat. Subclass only when behaviour diverges (e.g. different `approve_refund` limits).

**3. What happens when no employee is free?**
The call is added to the waiting list; every release triggers `_drain()`, which orders waiting calls (escalated first, VIP next, then arrival) and gives each to a qualified free employee.

**4. How do you avoid a lost wake-up (call waiting while an employee is idle)?**
Assignment and queueing happen inside the same critical section as release+drain. There's no moment where a call is queued after a release has already "checked" the queue.

**5. How would you route by skills?**
Add skill sets and have `assign` filter candidates; a skill-match `AssignmentStrategy` can score candidates. For scale, maintain per-skill queues and employee pools indexed by skill.

**6. What's the time complexity of dispatch and drain?**
`assign`: O(E) to find free employees (E = employees). `_drain`: sorts the queue O(Q log Q) and tries each call. Fine for hundreds; use per-level heaps and idle-employee sets (`deque`) for O(log Q)/O(1) at scale.

**7. How do you prevent starvation of normal calls by VIPs?**
Priority aging: effective priority = base + wait_time / T; or a max wait after which a call jumps ahead; or reserve a fraction of capacity for normal calls.

**8. Where's the Singleton?**
Perhaps `Dispatcher` for a single-site centre, but injecting it is better for tests and multi-site deployments. If asked, use a thread-safe lazily-initialised instance and discuss global state trade-offs ([Singleton](../02-creational-patterns/01-singleton.md)).

**9. How would you simulate calls end-to-end in tests?**
A listener that completes calls after a delay, as in the demo, or a fake clock + explicit `complete` calls for determinism. Assert invariants at the end (no waiting, no busy staff).

**10. How do you handle an employee going offline mid-call?**
Mark the employee `OFFLINE`; treat the in-flight call as escalated back to the queue (front) with `min_level` unchanged; emit an event.

**11. How would you scale across many call centres?**
Partition by region/skill with one dispatcher each; a global router chooses a site (load-balancing, locality). Dispatch state lives in memory per partition with periodic persistence; see [load balancing algorithms](../../HLD/04-load-balancing-and-app-layer/02-load-balancing-algorithms.md).

**12. What metrics matter?**
Average speed of answer, wait time percentiles, abandon rate, escalation rate, occupancy per employee, calls per level; exposed via an observer.

## 11. Common mistakes / red flags

- ❌ Class hierarchy `Respondent/Manager/Director` with identical code and a giant `if` dispatcher.
- ❌ Dispatch loops over employees without a lock → double-booking.
- ❌ No waiting queue, or a queue that is checked only on new arrivals (calls wait forever while staff idle).
- ❌ Escalation that forgets to free the previous employee, or frees them without counting.
- ❌ Escalated calls queued at the back (the customer waits twice).
- ❌ Confusing overflow (everyone busy) with escalation (needs expertise) and handling only one.
- ❌ Printing instead of emitting events; untestable code.
- ⚠️ Not defining what happens after the director can't resolve the call.

## 12. Level calibration

| Level | Looks like |
|---|---|
| **Mid** | Employee/Call classes, subclasses per level, dispatcher with `getFirstAvailable`, basic escalation, maybe a queue. |
| **Senior** | Chain of Responsibility cleanly separated from assignment Strategy, priority queue + drain on release, escalation semantics (front of queue), thread-safe invariants, events, deterministic tests. |
| **Staff** | Skill-based and multi-site routing, abandonment/aging policies, SLAs and metrics, failure handling (agent drop, call transfer), partitioned dispatch with actors/queues, capacity planning (Erlang-C style reasoning). |

## Sources

- Problem list: [ashishps1/awesome-low-level-design](https://github.com/ashishps1/awesome-low-level-design) (paraphrased; design and code are original).
- Classic OOD prompt: Gayle Laakmann McDowell, *Cracking the Coding Interview* (OOD chapter) — referenced as the origin of the prompt; solution here is original.
- Background on OO design interviews: [donnemartin/system-design-primer](https://github.com/donnemartin/system-design-primer).
- Related: [Chain of Responsibility](../04-behavioral-patterns/10-chain-of-responsibility.md), [Logging framework](./05-logging-framework.md), [Elevator system](./15-elevator-system.md).
