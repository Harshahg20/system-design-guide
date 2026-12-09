# Command Pattern

> **Category:** Behavioral · **Level:** Intermediate · **Read time:** ~14 min
> **Prerequisites:** [Strategy](03-strategy.md), [SOLID](../01-foundations/04-solid-principles.md)

## 1. Intent

Encapsulate a **request as an object**, so you can parameterise clients with different requests, **queue, log, schedule, undo/redo** them, and decouple the object that *invokes* an operation from the object that *knows how to perform* it.

## 2. Problem it solves (the "before")

A text editor wires buttons straight to the document. Undo is impossible because nothing remembers *what* was done, and every new action edits the UI class.

```python
class Document:
    def __init__(self): self.text = ""

class Toolbar:
    def __init__(self, doc): self.doc = doc
    def on_click(self, action, arg=None):
        if action == "type":
            self.doc.text += arg                 # UI knows the business logic
        elif action == "delete_last":
            self.doc.text = self.doc.text[:-1]   # lost info: what was deleted?
        # undo? we never stored the previous state or the operation
        # macro/replay/queue? not possible

if __name__ == "__main__":
    d = Document(); tb = Toolbar(d)
    tb.on_click("type", "hi"); tb.on_click("delete_last")
    print(repr(d.text))
```

**Pain:** invoker coupled to receiver, no undo/redo, no history or audit trail, can't queue or retry actions, can't compose macros, and each action is a branch in the UI.

## 3. Structure

```mermaid
classDiagram
    class Command {
        <<interface>>
        +execute()
        +undo()
    }
    class InsertText {
        -doc: Document
        -text: str
        -pos: int
        +execute()
        +undo()
    }
    class DeleteRange {
        -deleted: str
        +execute()
        +undo()
    }
    class MacroCommand {
        -cmds: list
        +execute()
        +undo()
    }
    class Document {
        +insert(pos, s)
        +delete(pos, n)
    }
    class Editor {
        -undo_stack
        -redo_stack
        +run(cmd)
        +undo()
        +redo()
    }
    Command <|.. InsertText
    Command <|.. DeleteRange
    Command <|.. MacroCommand
    MacroCommand o--> Command
    InsertText --> Document : receiver
    Editor o--> Command : invoker
```

Roles: **Command** (interface), **ConcreteCommand** (binds receiver + parameters), **Receiver** (does the real work), **Invoker** (stores/executes commands), **Client** (builds commands).

## 4. Implementation (after)

Undo/redo stacks, a macro (composite) command, a command queue worker, and a "redo is cleared by new action" rule, the classic interview checklist. This is the core of the [Text Editor Undo/Redo problem](../06-lld-problems/35-text-editor-undo-redo.md).

```python
from __future__ import annotations
from abc import ABC, abstractmethod
from collections import deque


class Document:                                   # Receiver
    def __init__(self): self.text = ""
    def insert(self, pos: int, s: str): self.text = self.text[:pos] + s + self.text[pos:]
    def delete(self, pos: int, n: int) -> str:
        removed = self.text[pos:pos + n]
        self.text = self.text[:pos] + self.text[pos + n:]
        return removed


class Command(ABC):
    @abstractmethod
    def execute(self) -> None: ...
    @abstractmethod
    def undo(self) -> None: ...


class InsertText(Command):
    def __init__(self, doc: Document, pos: int, s: str):
        self.doc, self.pos, self.s = doc, pos, s
    def execute(self): self.doc.insert(self.pos, self.s)
    def undo(self): self.doc.delete(self.pos, len(self.s))


class DeleteRange(Command):
    def __init__(self, doc: Document, pos: int, n: int):
        self.doc, self.pos, self.n = doc, pos, n
        self._deleted = ""                        # state captured for undo
    def execute(self): self._deleted = self.doc.delete(self.pos, self.n)
    def undo(self): self.doc.insert(self.pos, self._deleted)


class MacroCommand(Command):                      # Composite of commands
    def __init__(self, *cmds: Command): self.cmds = list(cmds)
    def execute(self):
        for c in self.cmds: c.execute()
    def undo(self):
        for c in reversed(self.cmds): c.undo()    # reverse order!


class Editor:                                     # Invoker
    def __init__(self):
        self._undo: list[Command] = []
        self._redo: list[Command] = []

    def run(self, cmd: Command) -> None:
        cmd.execute()
        self._undo.append(cmd)
        self._redo.clear()                        # new action invalidates redo branch

    def undo(self) -> bool:
        if not self._undo: return False
        cmd = self._undo.pop(); cmd.undo(); self._redo.append(cmd); return True

    def redo(self) -> bool:
        if not self._redo: return False
        cmd = self._redo.pop(); cmd.execute(); self._undo.append(cmd); return True


class CommandQueue:                               # same objects, different invoker
    """Deferred execution: producers enqueue, a worker executes (see HLD queues)."""
    def __init__(self): self._q: deque[Command] = deque()
    def submit(self, c: Command): self._q.append(c)
    def drain(self):
        while self._q: self._q.popleft().execute()


if __name__ == "__main__":
    doc, ed = Document(), Editor()
    ed.run(InsertText(doc, 0, "Hello"))
    ed.run(InsertText(doc, 5, " World"))
    ed.run(DeleteRange(doc, 0, 6))
    print(repr(doc.text))                         # 'World'
    ed.undo(); print(repr(doc.text))              # 'Hello World'
    ed.undo(); print(repr(doc.text))              # 'Hello'
    ed.redo(); print(repr(doc.text))              # 'Hello World'
    ed.run(MacroCommand(InsertText(doc, 0, ">> "), InsertText(doc, 14, "!")))
    print(repr(doc.text), "redo available:", bool(ed._redo))
    ed.undo(); print(repr(doc.text))              # macro undone atomically

    q, d2 = CommandQueue(), Document()
    q.submit(InsertText(d2, 0, "queued")); q.drain(); print(d2.text)
```

**Design notes**

- A command must capture enough **state to reverse itself** (`_deleted`) or you store a [Memento](09-memento.md) snapshot instead; choose by cost (inverse operation = small; snapshot = simple but memory-heavy).
- Bound the history (`collections.deque(maxlen=N)`) and merge consecutive keystrokes (command coalescing) in real editors.
- Commands should be **serialisable** to persist a journal, ship across a queue or replay (the seed of [event sourcing](../../HLD/10-cloud-design-patterns/02-data-management-patterns.md)).
- For ATM/payment commands add an **idempotency key** and make `execute` safe to retry.

## 5. Real-world usage

| Where | Detail |
|---|---|
| Java | `Runnable`/`Callable` submitted to an `Executor`, `javax.swing.Action`, `Command` in Spring Batch/Spring Shell |
| Python | `functools.partial` as a lightweight command, Celery task signatures, `argparse` subcommands |
| Apps | Editor undo/redo, DB transactions with undo/redo logs, Git commits as inverse-able commands, macro recorders |
| Distributed | Job queues, [task queues](../../HLD/07-asynchronism/02-task-queues-and-background-jobs.md), CQRS "commands", write-ahead logs |

**LLD interview problems that use it:** [Tic-Tac-Toe](../06-lld-problems/03-tic-tac-toe.md) (undo move), [Task Management](../06-lld-problems/07-task-management-system.md), [ATM](../06-lld-problems/14-atm.md) (Withdraw/Deposit/Transfer commands), [Elevator](../06-lld-problems/15-elevator-system.md) (request objects), [Chess](../06-lld-problems/25-chess-game.md) (Move with undo), [Stock Brokerage](../06-lld-problems/30-stock-brokerage.md) (Order commands), [Text Editor Undo/Redo](../06-lld-problems/35-text-editor-undo-redo.md), [Job Scheduler](../06-lld-problems/36-job-scheduler.md) (Job = command).

## 6. Pros and cons

| ✅ Pros | ❌ Cons |
|---|---|
| Decouples invoker from receiver | One class per action → class explosion (mitigate with lambdas) |
| Undo/redo, history, audit, replay | Undo correctness is hard when side effects are external (emails, payments need compensation) |
| Queueing, scheduling, retry, remote execution | Extra indirection for simple calls |
| Macros via composition; OCP for new actions | Memory growth of history |

## 7. Pattern vs look-alike

| | Command | Strategy | State | Memento |
|---|---|---|---|---|
| Models | A **request/action** (verb + args) | An **algorithm** | A **mode** of the object | A **snapshot** of data |
| Lifetime | Often stored, queued, replayed | Usually long-lived, reused | Lives while object is in that state | Stored for restore |
| Key methods | `execute()`, `undo()` | `compute(x)` | `handle()` | `save()/restore()` |
| Answers | *What to do, and can I undo it?* | *How to do it?* | *What can I do now?* | *What was it before?* |

Command and Strategy both wrap behaviour, but a command carries **bound arguments + receiver** and has identity/history; a strategy is a stateless algorithm slot. Command ↔ Memento are frequent partners for undo ([compare](12-pattern-selection-cheatsheet.md)). See also [Chain of Responsibility](10-chain-of-responsibility.md) (pass a request along handlers) and [Decorator](../03-structural-patterns/04-decorator.md).

## 8. Interview Q&A

1. **What is Command and where would you use it?** — Turns an action into an object so it can be queued, logged, undone. Use for undo/redo, job queues, macros, transactional UIs.
2. **How do you implement undo?** — Each command stores the info required to revert (inverse operation or prior state); invoker keeps an undo stack, pushes on execute, pops on undo; redo stack cleared on new command.
3. **Command vs Strategy?** — Command = specific request with receiver & parameters, often stored and replayed; Strategy = interchangeable algorithm used immediately.
4. **How to implement macros/batching?** — `MacroCommand` composite; undo in reverse order; consider atomicity (all-or-nothing rollback on failure).
5. **How would you limit memory for history?** — Bounded deque; coalesce commands; checkpoint snapshots every N commands (Memento) and replay from there.
6. **How do you undo non-reversible actions (sending email)?** — Compensating command (retract/apology) or don't offer undo; relates to [Saga/compensating transactions](../../HLD/11-reliability-resiliency-security/02-resiliency-patterns.md).
7. **How would you make commands durable/remote?** — Make them serialisable data (type + params), put in a queue/log, ensure idempotent handlers. This is a task queue.
8. **Is a callback a Command?** — A closure is a minimal command without undo/metadata; promote it to a class when you need undo, naming, or persistence.
9. **How do you handle failure mid-macro?** — Undo the already-executed prefix in reverse, or continue and report; document the choice.
10. **Thread-safety?** — Guard the undo/redo stacks with a lock or confine the editor to one thread/actor; commands should be immutable once built.

**Interviewer's lens:** can you explain the undo stack/redo-stack invariants and where the undo state lives (command vs memento), not just name the pattern?

## 9. Common mistakes

- Forgetting to clear the redo stack on a new command.
- Undoing a macro in forward (not reverse) order.
- Commands that keep references to mutable shared state and drift out of sync.
- Putting business logic in the command instead of the receiver ("fat command").
- Unbounded history.
- Executing a command twice because retries aren't idempotent.

## 10. Cheat sheet

- Command = request as object: `execute()` (+ `undo()`).
- Invoker doesn't know the receiver; command binds them.
- Undo stack + redo stack; new action clears redo; macro undo is reversed.
- Undo state: inverse op (cheap) or [Memento](09-memento.md) snapshot (simple).
- Same objects power queues, schedulers and audit logs.
- Next: [State](05-state.md) · [Memento](09-memento.md) · [Selection cheat sheet](12-pattern-selection-cheatsheet.md).
