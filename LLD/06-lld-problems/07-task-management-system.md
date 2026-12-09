# Design a Task Management System (LLD)

> **Difficulty:** Medium · **Frequently reported at:** Atlassian, Microsoft, Amazon, Uber, Swiggy (Jira/Trello/Asana-style prompt, popular in machine-coding rounds) · **Time budget:** 45 min
> **Patterns used:** [Observer](../04-behavioral-patterns/02-observer.md) (notifications), [Command](../04-behavioral-patterns/04-command.md) (undo), [Strategy](../04-behavioral-patterns/03-strategy.md) (sorting/filtering — Specification flavour), [State](../04-behavioral-patterns/05-state.md) (workflow, as a transition table), [Composite](../03-structural-patterns/03-composite.md) (subtasks) · **Roadmap topic mapped:** [Roadmap → LLD map](../07-topic-mapping/01-roadmap-to-lld-map.md)

## 1. Problem statement & clarifying questions

> "Design a task management system (like Trello/Jira) where users create tasks, assign them, and track progress."

| Group | Question | Assumption |
|---|---|---|
| Entities | Projects, boards, sprints, or a flat task list? | **Flat task list** with tags; projects/boards are follow-ups |
| Task | Which attributes? | Title, priority, due date, status, assignee, tags, comments, parent (subtask) |
| Workflow | Free-form status changes or a workflow? | **Strict workflow**: TODO → IN_PROGRESS → IN_REVIEW → DONE (with reopen) |
| Assignment | One assignee? | Exactly one (nullable) |
| Search | By what? Combined? Sorting? | Composable filters (status, assignee, priority, due date, tag); sort by priority or due date |
| Notifications | Which events? Channels? | Created/assigned/status/commented → pluggable listeners |
| History | Audit trail? Undo? | Per-task history + **undo** of last change |
| Concurrency | Many users editing the same task? | Yes → atomic operations, no lost updates |

## 2. Requirements (functional / non-functional / out of scope)

**Functional**
1. Create tasks (optionally as subtasks), set priority and due date, add tags.
2. Assign/reassign tasks; users can *claim* an unassigned task.
3. Move tasks through a validated workflow; reject illegal transitions.
4. A parent cannot be completed while any subtask is not DONE.
5. Add comments; maintain an audit history per task.
6. Search with composable filters (AND/OR/NOT) and sort strategies.
7. Notify subscribers on key events.
8. Undo the most recent change.

**Non-functional**
- **Atomic** updates (`claim` by 12 users → exactly one wins).
- **Extensible**: new filter, new event channel, new workflow with minimal change.
- **Testable**: injectable clock, no I/O in the domain.
- Search is O(n) in-memory for an interview; mention indexes for scale.

**Out of scope**: authentication/authorization, attachments, recurring tasks, real email/Slack delivery, persistence, UI.

## 3. Actors & use cases

| Actor | Use cases |
|---|---|
| **Member** | Create task · Assign/claim · Change status · Comment · Search · Undo |
| **Manager** | Reprioritise · View team workload · Filter overdue |
| **Watcher** (listener) | Receive notifications |

```mermaid
stateDiagram-v2
    [*] --> TODO
    TODO --> IN_PROGRESS
    IN_PROGRESS --> TODO: back to backlog
    IN_PROGRESS --> IN_REVIEW
    IN_REVIEW --> IN_PROGRESS: changes requested
    IN_REVIEW --> DONE
    DONE --> IN_PROGRESS: reopen
```

## 4. Core entities & relationships

```mermaid
classDiagram
    class TaskService {
        -dict tasks
        -List~Command~ undo_stack
        +create() Task
        +assign() +claim() bool
        +change_status() +comment()
        +search(spec, sort) List
        +undo()
    }
    class Task {
        +id
        +title
        +priority
        +status
        +assignee
        +due
        +tags
        +parent_id
        +version
    }
    class User {
        +id
        +name
    }
    class Status {
        <<enumeration>>
        TODO
        IN_PROGRESS
        IN_REVIEW
        DONE
    }
    class Priority {
        <<enumeration>>
        LOW
        MEDIUM
        HIGH
        CRITICAL
    }
    class Spec {
        <<abstract>>
        +matches(task) bool
    }
    class Command {
        <<interface>>
        +execute()
        +undo()
    }
    class ChangeStatus
    class Assign
    class Listener {
        <<interface>>
        +on_event(event)
    }
    class TaskEvent {
        +type
        +task_id
        +detail
    }
    TaskService "1" o-- "many" Task
    TaskService o-- User
    TaskService o-- Listener
    TaskService o-- Command : undo stack
    Task --> Status
    Task --> Priority
    Task --> User : assignee
    Task --> Task : parent
    Spec <|-- ByStatus
    Spec <|-- ByAssignee
    Command <|.. ChangeStatus
    Command <|.. Assign
    Listener <|.. NotificationCenter
    TaskService ..> TaskEvent
```

| Class | Responsibility |
|---|---|
| `Task` | Data + version counter; no business rules |
| `Status` | Knows its legal next statuses (workflow as data) |
| `TaskService` | Facade/orchestrator: validation, atomicity, history, events, undo |
| `Spec` hierarchy | Composable predicates for search |
| `Command` hierarchy | One undoable mutation each |
| `Listener` | Reaction to events (email, Slack, in-app) |

## 5. Design decisions & patterns

| Decision | Choice | Why | Rejected |
|---|---|---|---|
| Workflow | **Transition table** on the `Status` enum | Three-line change to alter workflow; a pure FSM with no per-state behaviour doesn't need State classes. If states gained behaviour (auto-notify, SLAs), upgrade to [State](../04-behavioral-patterns/05-state.md) | `if status == ... and new == ...` scattered |
| Filters | **Specification** (Strategy for predicates) with `&`, `\|`, `~` | Arbitrary combinations without class explosion (`OpenAndHighPriority`…) | Method per filter combo; a giant `search(status=None, assignee=None, ...)` signature |
| Sorting | Key-function **Strategy** | Python's `sorted(key=...)` *is* the Strategy pattern | `SortByX` class hierarchy for a single method |
| Undo | **[Command](../04-behavioral-patterns/04-command.md)** objects (`execute`/`undo`) with a stack | Each mutation knows how to reverse itself; stack gives multi-level undo | Snapshotting entire tasks ([Memento](../04-behavioral-patterns/09-memento.md) — fine too, heavier) |
| Notifications | **[Observer](../04-behavioral-patterns/02-observer.md)** | The service doesn't know about email/Slack; add channels by subscribing | `send_email()` calls inside `change_status` |
| Concurrency | One `RLock` in service | Domain is in-memory; correct and simple. See §7 for scaling | Per-task locks without a global ordering → deadlocks |


## 6. Implementation (Python)

Save as `task_manager.py`, run `python3 task_manager.py`.

```python
"""Task Management System LLD - workflow state machine, Specification filters,
Observer notifications, Command-based undo, thread-safe service."""
from __future__ import annotations

import itertools
import threading
from abc import ABC, abstractmethod
from dataclasses import dataclass, field
from datetime import datetime, timedelta
from enum import Enum, IntEnum
from typing import Callable, Optional


class Priority(IntEnum):
    LOW = 1
    MEDIUM = 2
    HIGH = 3
    CRITICAL = 4


class Status(Enum):
    TODO = "TODO"
    IN_PROGRESS = "IN_PROGRESS"
    IN_REVIEW = "IN_REVIEW"
    DONE = "DONE"

    def can_move_to(self, nxt: "Status") -> bool:
        return nxt in _TRANSITIONS[self]


_TRANSITIONS = {                                    # the workflow, as data
    Status.TODO: {Status.IN_PROGRESS},
    Status.IN_PROGRESS: {Status.TODO, Status.IN_REVIEW},
    Status.IN_REVIEW: {Status.IN_PROGRESS, Status.DONE},
    Status.DONE: {Status.IN_PROGRESS},              # reopen
}


class TaskError(Exception): ...
class NotFoundError(TaskError): ...
class InvalidTransitionError(TaskError): ...
class RuleViolationError(TaskError): ...


@dataclass(frozen=True)
class User:
    id: str
    name: str


@dataclass
class Task:
    id: int
    title: str
    priority: Priority
    created_at: datetime
    due: Optional[datetime] = None
    status: Status = Status.TODO
    assignee: Optional[str] = None
    tags: set = field(default_factory=set)
    parent_id: Optional[int] = None
    comments: list = field(default_factory=list)
    history: list = field(default_factory=list)
    version: int = 0                                # bumps on every change (optimistic locking)


# ---------- Observer ----------
class EventType(Enum):
    CREATED = 1
    ASSIGNED = 2
    STATUS_CHANGED = 3
    COMMENTED = 4


@dataclass(frozen=True)
class TaskEvent:
    type: EventType
    task_id: int
    detail: str


class Listener(ABC):
    @abstractmethod
    def on_event(self, e: TaskEvent) -> None: ...


class NotificationCenter(Listener):
    def __init__(self):
        self.sent: list[str] = []

    def on_event(self, e):
        self.sent.append(f"#{e.task_id} {e.type.name}: {e.detail}")


# ---------- Specification pattern: composable filters ----------
class Spec(ABC):
    @abstractmethod
    def matches(self, t: Task) -> bool: ...
    def __and__(self, o: "Spec") -> "Spec": return _And(self, o)
    def __or__(self, o: "Spec") -> "Spec": return _Or(self, o)
    def __invert__(self) -> "Spec": return _Not(self)


class _And(Spec):
    def __init__(self, a, b): self.a, self.b = a, b
    def matches(self, t): return self.a.matches(t) and self.b.matches(t)


class _Or(Spec):
    def __init__(self, a, b): self.a, self.b = a, b
    def matches(self, t): return self.a.matches(t) or self.b.matches(t)


class _Not(Spec):
    def __init__(self, a): self.a = a
    def matches(self, t): return not self.a.matches(t)


class ByStatus(Spec):
    def __init__(self, s: Status): self.s = s
    def matches(self, t): return t.status is self.s


class ByAssignee(Spec):
    def __init__(self, uid: Optional[str]): self.uid = uid
    def matches(self, t): return t.assignee == self.uid


class PriorityAtLeast(Spec):
    def __init__(self, p: Priority): self.p = p
    def matches(self, t): return t.priority >= self.p


class DueBefore(Spec):
    def __init__(self, when: datetime): self.when = when
    def matches(self, t): return t.due is not None and t.due < self.when


class HasTag(Spec):
    def __init__(self, tag: str): self.tag = tag
    def matches(self, t): return self.tag in t.tags


# sort strategies are just key functions
SORT_BY_PRIORITY = lambda t: (-t.priority, t.due or datetime.max)
SORT_BY_DUE = lambda t: (t.due or datetime.max, -t.priority)


# ---------- Command pattern: undoable mutations ----------
class Command(ABC):
    @abstractmethod
    def execute(self) -> None: ...
    @abstractmethod
    def undo(self) -> None: ...


class ChangeStatus(Command):
    def __init__(self, svc: "TaskService", task: Task, new: Status):
        self.svc, self.task, self.new, self.old = svc, task, new, task.status

    def execute(self):
        if not self.old.can_move_to(self.new):
            raise InvalidTransitionError(f"{self.old.name} -> {self.new.name} not allowed")
        if self.new is Status.DONE:
            open_children = [c.id for c in self.svc._tasks.values()
                             if c.parent_id == self.task.id and c.status is not Status.DONE]
            if open_children:
                raise RuleViolationError(f"subtasks still open: {open_children}")
        self.task.status = self.new
        self.svc._touch(self.task, f"status {self.old.name} -> {self.new.name}")
        self.svc._publish(TaskEvent(EventType.STATUS_CHANGED, self.task.id,
                                    f"{self.old.name} -> {self.new.name}"))

    def undo(self):
        self.task.status = self.old
        self.svc._touch(self.task, f"undo: status back to {self.old.name}")


class Assign(Command):
    def __init__(self, svc: "TaskService", task: Task, uid: Optional[str]):
        self.svc, self.task, self.uid, self.old = svc, task, uid, task.assignee

    def execute(self):
        self.task.assignee = self.uid
        self.svc._touch(self.task, f"assignee {self.old} -> {self.uid}")
        self.svc._publish(TaskEvent(EventType.ASSIGNED, self.task.id, f"assigned to {self.uid}"))

    def undo(self):
        self.task.assignee = self.old
        self.svc._touch(self.task, f"undo: assignee back to {self.old}")


# ---------- Service (facade, owns the lock) ----------
class TaskService:
    def __init__(self, clock: Callable[[], datetime] = datetime.now):
        self._tasks: dict[int, Task] = {}
        self._users: dict[str, User] = {}
        self._ids = itertools.count(1)
        self._undo: list[Command] = []
        self._listeners: list[Listener] = []
        self._clock = clock
        self._lock = threading.RLock()

    def subscribe(self, l: Listener) -> None: self._listeners.append(l)
    def add_user(self, u: User) -> None: self._users[u.id] = u

    def _publish(self, e: TaskEvent) -> None:
        for l in self._listeners:
            l.on_event(e)

    def _touch(self, t: Task, note: str) -> None:
        t.version += 1
        t.history.append(f"{self._clock():%m-%d %H:%M} {note}")

    def _get(self, tid: int) -> Task:
        t = self._tasks.get(tid)
        if t is None:
            raise NotFoundError(f"task {tid}")
        return t

    def create(self, title: str, priority: Priority = Priority.MEDIUM, due: Optional[datetime] = None,
               tags: tuple = (), parent_id: Optional[int] = None) -> Task:
        with self._lock:
            if parent_id is not None:
                self._get(parent_id)
            t = Task(next(self._ids), title, priority, self._clock(), due, tags=set(tags), parent_id=parent_id)
            self._tasks[t.id] = t
            self._touch(t, "created")
            self._publish(TaskEvent(EventType.CREATED, t.id, title))
            return t

    def _run(self, cmd: Command) -> None:
        cmd.execute()
        self._undo.append(cmd)

    def assign(self, tid: int, uid: Optional[str]) -> None:
        with self._lock:
            if uid is not None and uid not in self._users:
                raise NotFoundError(f"user {uid}")
            self._run(Assign(self, self._get(tid), uid))

    def claim(self, tid: int, uid: str) -> bool:
        """Atomic 'take it if nobody has it' -- the classic check-then-act."""
        with self._lock:
            t = self._get(tid)
            if t.assignee is not None:
                return False
            self._run(Assign(self, t, uid))
            return True

    def change_status(self, tid: int, new: Status) -> None:
        with self._lock:
            self._run(ChangeStatus(self, self._get(tid), new))

    def comment(self, tid: int, uid: str, text: str) -> None:
        with self._lock:
            t = self._get(tid)
            t.comments.append((uid, text))
            self._touch(t, f"comment by {uid}")
            self._publish(TaskEvent(EventType.COMMENTED, tid, f"{uid}: {text}"))

    def undo(self) -> None:
        with self._lock:
            if not self._undo:
                raise TaskError("nothing to undo")
            self._undo.pop().undo()

    def search(self, spec: Spec, sort=SORT_BY_PRIORITY) -> list[Task]:
        with self._lock:
            return sorted((t for t in self._tasks.values() if spec.matches(t)), key=sort)


def show(ts: list[Task]) -> str:
    return ", ".join(f"#{t.id}[{t.priority.name[0]}/{t.status.name}/{t.assignee}]" for t in ts) or "(none)"


if __name__ == "__main__":
    now = datetime(2026, 4, 6, 9, 0)
    svc = TaskService(clock=lambda: now)
    for u in (User("u1", "Asha"), User("u2", "Ben")):
        svc.add_user(u)
    nc = NotificationCenter(); svc.subscribe(nc)

    epic = svc.create("Launch v2", Priority.HIGH, now + timedelta(days=7), tags=("release",))
    api = svc.create("Build API", Priority.CRITICAL, now + timedelta(days=2), tags=("backend",), parent_id=epic.id)
    ui = svc.create("Polish UI", Priority.LOW, now + timedelta(days=5), tags=("frontend",), parent_id=epic.id)
    docs = svc.create("Write docs", Priority.MEDIUM, now + timedelta(days=1), tags=("docs", "release"))
    svc.assign(api.id, "u1"); svc.assign(ui.id, "u2")

    svc.change_status(api.id, Status.IN_PROGRESS)
    try:
        svc.change_status(api.id, Status.DONE)
    except InvalidTransitionError as e:
        print("invalid:", e)
    svc.change_status(api.id, Status.IN_REVIEW); svc.change_status(api.id, Status.DONE)
    try:
        svc.change_status(epic.id, Status.IN_PROGRESS); svc.change_status(epic.id, Status.IN_REVIEW)
        svc.change_status(epic.id, Status.DONE)
    except RuleViolationError as e:
        print("rule:", e)

    print("\nopen & priority>=HIGH :", show(svc.search(~ByStatus(Status.DONE) & PriorityAtLeast(Priority.HIGH))))
    print("u2's work, by due date:", show(svc.search(ByAssignee("u2"), SORT_BY_DUE)))
    print("due in 3 days or tagged release:",
          show(svc.search(DueBefore(now + timedelta(days=3)) | HasTag("release"), SORT_BY_DUE)))
    print("unassigned:", show(svc.search(ByAssignee(None))))

    # the failed "epic -> DONE" was never recorded, so undo reverts the last *successful* command:
    svc.undo()                                           # epic: IN_REVIEW -> IN_PROGRESS
    print(f"\nafter undo: epic={epic.status.name} (failed command not on undo stack), api={api.status.name}")
    svc.comment(api.id, "u2", "needs rate limiting")

    print("\nhistory of #2:", *api.history, sep="\n  ")
    print("\nnotifications:", *nc.sent, sep="\n  ")

    # concurrency: 12 users race to claim the same task; exactly one wins
    svc2 = TaskService(clock=lambda: now)
    for i in range(12):
        svc2.add_user(User(f"x{i}", f"X{i}"))
    hot = svc2.create("Fix prod outage", Priority.CRITICAL)
    wins = []
    def grab(i):
        if svc2.claim(hot.id, f"x{i}"):
            wins.append(i)
    ts = [threading.Thread(target=grab, args=(i,)) for i in range(12)]
    [t.start() for t in ts]; [t.join() for t in ts]
    print(f"\nclaim race: winners={len(wins)}, assignee set={hot.assignee is not None}, "
          f"history entries={len(hot.history)}")
```

**Demo output (real run):**

```text
invalid: IN_PROGRESS -> DONE not allowed
rule: subtasks still open: [3]

open & priority>=HIGH : #1[H/IN_REVIEW/None]
u2's work, by due date: #3[L/TODO/u2]
due in 3 days or tagged release: #4[M/TODO/None], #2[C/DONE/u1], #1[H/IN_REVIEW/None]
unassigned: #1[H/IN_REVIEW/None], #4[M/TODO/None]

after undo: epic=IN_PROGRESS (failed command not on undo stack), api=DONE

history of #2:
  04-06 09:00 created
  04-06 09:00 assignee None -> u1
  04-06 09:00 status TODO -> IN_PROGRESS
  04-06 09:00 status IN_PROGRESS -> IN_REVIEW
  04-06 09:00 status IN_REVIEW -> DONE
  04-06 09:00 comment by u2

notifications:
  #1 CREATED: Launch v2
  #2 CREATED: Build API
  #3 CREATED: Polish UI
  #4 CREATED: Write docs
  #2 ASSIGNED: assigned to u1
  #3 ASSIGNED: assigned to u2
  #2 STATUS_CHANGED: TODO -> IN_PROGRESS
  #2 STATUS_CHANGED: IN_PROGRESS -> IN_REVIEW
  #2 STATUS_CHANGED: IN_REVIEW -> DONE
  #1 STATUS_CHANGED: TODO -> IN_PROGRESS
  #1 STATUS_CHANGED: IN_PROGRESS -> IN_REVIEW
  #2 COMMENTED: u2: needs rate limiting

claim race: winners=1, assignee set=True, history entries=2
```

Notes: `IN_PROGRESS → DONE` is rejected by the workflow table; completing the epic is rejected while subtask #3 is open (the failed attempt is **not** pushed to the undo stack, so `undo` reverses the last *successful* command). The composed search `~DONE & priority ≥ HIGH` returns only the epic. The claim race shows exactly one winner out of 12 threads.

## 7. Concurrency & consistency considerations

- **Check-then-act.** `claim()` reads `assignee` then writes it; without the lock two users both "win". The lock covers the read-modify-write, and history/event publication stay consistent with it.
- **Undo stack is global in the demo.** In a multi-user system undo should be **per user and per task** (and may conflict with others' later changes). Fix: store the *expected version* in the command; `undo()` fails with a conflict if `task.version` changed since.
- **Optimistic concurrency.** `Task.version` enables `update(task_id, expected_version, ...)`; on mismatch return HTTP 409/412 and let the client refresh. In a DB: `UPDATE ... WHERE id=? AND version=?`. See [transactions & isolation](../../HLD/05-databases/07-transactions-and-isolation.md).
- See [Concurrency fundamentals](../05-concurrency/01-concurrency-fundamentals.md).

## 8. Extensibility — "what if the interviewer adds…"

| Follow-up | How the design absorbs it |
|---|---|
| **Custom workflows per project** | Replace the global `_TRANSITIONS` by a `Workflow` object injected into `ChangeStatus`; with per-state behaviour, upgrade to full [State](../04-behavioral-patterns/05-state.md) classes. |
## 9. Testing approach

| # | Test | Expected |
|---|---|---|
| 1 | Walk a task TODO → … → DONE | Each legal transition succeeds, history lengthens |
| 2 | Complete parent with open subtask | `RuleViolationError`; succeeds after children DONE |
| 3 | `search(~DONE & High+)` | Matches the expected ids; sorted by priority then due |
| 4 | Spec algebra: `A or B`, `A and not B` | Truth table over a small fixture |
| 5 | 12 threads `claim` | Exactly 1 True |


## 10. Interview Q&A

**1. How do you enforce a valid workflow?**
Encode legal transitions as data (`dict[Status, set[Status]]`) and validate in one place (`ChangeStatus.execute`). Adding a status or changing rules is a data change. For per-state behaviour switch to State classes.

**2. Why not a State pattern with classes here?**
The states carry no behaviour yet — only "which transitions are legal". A table is simpler and equally testable. I'd migrate when states gain behaviour (SLA timers, auto-assignment, different permissions per state).

**3. How does the Specification pattern help?**
It turns filters into composable objects (`&`, `|`, `~`), so combinations don't need new methods, and the same objects can later be translated into SQL/Elasticsearch queries. Cost: O(n) evaluation per search unless backed by indexes.

**4. How do you implement undo, and what are its pitfalls?**
Command objects store old/new values and a stack holds executed commands. Pitfalls: undo across users (conflicts), undoing after other edits (check `version`), side effects (notifications already sent — emit a compensating event), and failed commands must not be pushed.

**5. Explain the notification design and its failure modes.**
Observer: service publishes events to listeners. Failure modes: slow/broken listener blocks writers or throws — isolate with try/except and async delivery (queue + worker), retry with back-off, and dead-letter. Use an outbox for guaranteed delivery across a DB transaction.

**6. How would you handle two users editing the same task simultaneously?**
Optimistic concurrency: each update carries the `version` it was based on; the store applies it only if unchanged, else returns a conflict. For field-level merges (title vs assignee) apply field-wise patches. Pessimistic locks for long edits are rarely worth it.

**7. Where does validation of "assignee exists" belong?**
In the service (it owns the user registry and the transaction). The `Task` entity shouldn't know about the registry — keep it a dumb record; use IDs, not object references, between aggregates.

**8. How do you avoid a god `TaskService`?**
Split by capability: `TaskService` (commands), `TaskQueryService` (search), `NotificationService`, `PermissionPolicy`; a facade composes them.

## 11. Common mistakes / red flags

- ❌ Undo that pushes failed operations or ignores concurrent edits.
- ❌ `claim` implemented as `if t.assignee is None: t.assignee = x` with no lock.
## 12. Level calibration

| Level | Looks like |
|---|---|
| **Mid** | Task/User/Status classes, create/assign/update, simple filter methods, maybe an enum workflow. Notifications as a method call. |
| **Senior** | Validated workflow, composable filters (Specification), Observer for events, Command-based undo, atomic claim with lock, injectable clock, clear aggregate boundaries (IDs not refs), subtask rule. |
| **Staff** | Optimistic concurrency/versioning end-to-end, per-project workflows, permission model, event-sourced audit log + outbox for notifications, search indexing strategy, multi-tenant considerations and migration paths from in-memory to a DB. |

## Sources

- Problem list: [ashishps1/awesome-low-level-design](https://github.com/ashishps1/awesome-low-level-design) (paraphrased; design and code are original).
- Background on OO design interviews: [donnemartin/system-design-primer](https://github.com/donnemartin/system-design-primer).
- Specification pattern: Eric Evans & Martin Fowler, [Specifications](https://martinfowler.com/apsupp/spec.pdf).
- Related: [Command](../04-behavioral-patterns/04-command.md), [Observer](../04-behavioral-patterns/02-observer.md), [Job scheduler](./36-job-scheduler.md).
