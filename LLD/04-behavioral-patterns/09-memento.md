# Memento Pattern

> **Category:** Behavioral · **Level:** Intermediate · **Read time:** ~12 min
> **Prerequisites:** [Command](04-command.md), [OOP fundamentals](../01-foundations/02-oop-fundamentals.md) (encapsulation)

## 1. Intent

Capture and externalise an object's **internal state** in an opaque snapshot (the *memento*) so the object can be **restored to that state later**, without violating encapsulation: nobody except the *originator* can read or modify the snapshot's contents.

## 2. Problem it solves (the "before")

A game or editor wants "save/undo". The caller digs into private fields to copy them, or hands out a mutable reference.

```python
class Editor:
    def __init__(self):
        self.text = ""
        self.cursor = 0
        self.selection = None

history = []

def save(editor):
    # caller copies internal fields: knows the representation, brittle
    history.append((editor.text, editor.cursor, editor.selection))

def restore(editor):
    editor.text, editor.cursor, editor.selection = history.pop()   # forgets new fields

if __name__ == "__main__":
    e = Editor(); e.text = "abc"; save(e)
    e.text = "abcdef"; restore(e)
    print(e.text)
```

**Pain:** callers depend on every field (add `font` and `save/restore` silently lose it), snapshots may alias mutable data (a shared list changes after saving), internals become public, and snapshot logic is duplicated.

## 3. Structure

```mermaid
classDiagram
    class Originator {
        -state
        +save() Memento
        +restore(m: Memento)
    }
    class Memento {
        -state
        +get_state()
    }
    class Caretaker {
        -history: list~Memento~
        +backup()
        +undo()
    }
    Originator ..> Memento : creates / reads
    Caretaker o--> Memento : stores (opaque)
    Caretaker --> Originator
```

Roles: **Originator** (creates & restores from snapshots), **Memento** (immutable state holder; narrow interface to everyone but the originator), **Caretaker** (keeps mementos, never inspects them).

## 4. Implementation (after)

Immutable memento via a frozen dataclass, a caretaker with bounded history and redo, and a deep-copy-based generic snapshot for complex state (a board). Compare with [Command](04-command.md) undo: here we restore *state*, not reverse an *operation*.

```python
from __future__ import annotations
import copy
from collections import deque
from dataclasses import dataclass, field


# ---------------- Editor: explicit, immutable memento ---------------------------
@dataclass(frozen=True)
class EditorMemento:
    _text: str
    _cursor: int


class Editor:                                   # Originator
    def __init__(self):
        self.text, self.cursor = "", 0

    def type(self, s: str):
        self.text = self.text[:self.cursor] + s + self.text[self.cursor:]
        self.cursor += len(s)

    def save(self) -> EditorMemento:
        return EditorMemento(self.text, self.cursor)       # strings are immutable: safe

    def restore(self, m: EditorMemento) -> None:
        self.text, self.cursor = m._text, m._cursor


class History:                                  # Caretaker
    def __init__(self, limit: int = 50):
        self._undo: deque[EditorMemento] = deque(maxlen=limit)   # bounded
        self._redo: list[EditorMemento] = []

    def backup(self, editor: Editor):
        self._undo.append(editor.save())
        self._redo.clear()

    def undo(self, editor: Editor) -> bool:
        if not self._undo: return False
        self._redo.append(editor.save())
        editor.restore(self._undo.pop()); return True

    def redo(self, editor: Editor) -> bool:
        if not self._redo: return False
        self._undo.append(editor.save())
        editor.restore(self._redo.pop()); return True


# ---------------- Board game: deep-copy snapshot for mutable state --------------
@dataclass
class Board:
    cells: list[list[str]] = field(default_factory=lambda: [["."] * 3 for _ in range(3)])
    turn: str = "X"

    def play(self, r, c):
        self.cells[r][c] = self.turn
        self.turn = "O" if self.turn == "X" else "X"

    def snapshot(self) -> "Board":
        return copy.deepcopy(self)               # MUST deep copy: nested lists!

    def restore(self, snap: "Board"):
        self.cells, self.turn = copy.deepcopy(snap.cells), snap.turn

    def __str__(self): return "\n".join("".join(r) for r in self.cells)


if __name__ == "__main__":
    ed, hist = Editor(), History()
    for word in ("Hello", " there", "!"):
        hist.backup(ed); ed.type(word)
    print(repr(ed.text))
    hist.undo(ed); print("undo :", repr(ed.text))
    hist.undo(ed); print("undo :", repr(ed.text))
    hist.redo(ed); print("redo :", repr(ed.text))

    b = Board(); b.play(0, 0); saved = b.snapshot()
    b.play(1, 1); b.play(2, 2)
    b.restore(saved)
    print(b, "| next:", b.turn)
```

**Design notes**

- **Immutability is critical.** If the memento holds mutable references (lists, dicts) it must `deepcopy` on save and on restore (shown in `Board`), or later changes corrupt old snapshots.
- **Cost control:** snapshots of large state are expensive. Options: bounded history, **incremental/delta mementos** (store diffs), copy-on-write / persistent data structures, periodic checkpoints + [Command](04-command.md) replay.
- **Encapsulation:** in Java use a private static nested class; in Python rely on the leading underscore convention and only the originator touching `_fields`.
- Serialise mementos (JSON/pickle) for durable save games or crash recovery, but version the format.

## 5. Real-world usage

| Where | Detail |
|---|---|
| Java | `java.io.Serializable` + `ObjectOutputStream` (snapshots), `javax.swing.undo.UndoManager` (`StateEdit`), Hibernate session snapshots for dirty checking |
| Python | `pickle` / `copy.deepcopy`, transactions that snapshot dict state, `dataclasses.replace` for cheap functional snapshots |
| Systems | DB snapshots/checkpoints, VM snapshots, Redis RDB, event-sourcing **snapshots** to avoid replaying the full log |
| Apps | Editors' undo, game save points, wizard "Back" buttons, form draft autosave |

**LLD interview problems that use it:** [Tic-Tac-Toe](../06-lld-problems/03-tic-tac-toe.md) (undo/replay), [Chess](../06-lld-problems/25-chess-game.md) (take back a move, simulate move for check detection), [Text Editor Undo/Redo](../06-lld-problems/35-text-editor-undo-redo.md).

## 6. Pros and cons

| ✅ Pros | ❌ Cons |
|---|---|
| Preserves encapsulation: state exported without exposing internals | Memory/CPU cost for big or frequent snapshots |
| Simple, robust undo/rollback; originator code stays clean | Caretaker must manage lifecycle (limits, eviction) |
| Snapshots are independent of later mutation (if immutable) | Deep copy of complex object graphs can be tricky (cycles, resources) |
| Works with Command for hybrid undo | Languages without good access control can't truly hide the memento |

## 7. Pattern vs look-alike

| | Memento | Command (undo) | Prototype |
|---|---|---|---|
| Stores | **State** (before image) | **Operation** + inverse info | A **clone template** to create new objects |
| Restore by | Overwriting state | Executing inverse operation | n/a (creates a new object) |
| Cost | Space ∝ state size | Space ∝ op size; needs invertible ops | Per clone |
| Best when | Ops are hard to invert, state is small/shareable | Ops are small and invertible; need history/audit/replay | Need cheap copies of complex objects |

Memento is often *used by* Command: the command stores a memento taken before `execute()`. Cloning logic can come from [Prototype](../02-creational-patterns/05-prototype.md). Compare in the [cheat sheet](12-pattern-selection-cheatsheet.md).

## 8. Interview Q&A

1. **What is Memento and why not just copy fields?** — It stores state in an opaque object created by the originator so callers don't depend on internals; protects encapsulation and survives refactoring.
2. **Memento vs Command for undo?** — Memento restores a before-image (simple, costly); Command applies an inverse operation (cheap, needs invertibility). Hybrid: command + memento, or snapshots every N commands.
3. **How do you handle large state?** — Deltas, copy-on-write, persistent structures, bounded history, compression.
4. **Shallow vs deep copy risk?** — Shallow keeps aliases to nested mutable objects so older snapshots change; deep copy (or immutable structures) fixes it.
5. **Who owns the history?** — The caretaker; it never looks inside mementos. Bound it and clear redo on a new action.
6. **How would you implement undo in chess?** — Store moves as commands (from, to, captured piece) for cheap undo; use board snapshots to simulate "would this leave my king in check?".
7. **How to persist mementos?** — Serialise to JSON/protobuf with a schema version; beware of non-serialisable fields (file handles, locks).
8. **How is it related to event sourcing snapshots?** — A snapshot every N events is a memento: replay from the last snapshot, not from event 0.
9. **Thread-safety?** — Immutable mementos are safe to share; guard the caretaker's stacks and ensure `save()` reads a consistent state (lock the originator).
10. **Drawbacks?** — Memory usage, serialisation complexity, restoring side effects outside the object (DB, files) isn't covered.

**Interviewer's lens:** do you call out immutability, deep copy and the memory/time trade-off, and can you compare it to Command-based undo?

## 9. Common mistakes

- Storing references to mutable internals (aliasing bug).
- Letting the caretaker read/modify memento contents.
- Unbounded history (memory leak).
- Forgetting to clear the redo stack after a new action.
- Snapshotting too often when a delta or Command would be cheaper.
- Restoring part of the state (forgetting a newly added field in the memento).

## 10. Cheat sheet

- Memento = opaque snapshot; originator saves/restores; caretaker stores.
- Make it immutable; deep copy nested mutables.
- Bound the history; consider deltas/checkpoints.
- Command = redo/undo by operation; Memento = by state; often combined.
- Event-sourcing snapshots are mementos at scale.
- Next: [Chain of Responsibility](10-chain-of-responsibility.md) · [Selection cheat sheet](12-pattern-selection-cheatsheet.md).
