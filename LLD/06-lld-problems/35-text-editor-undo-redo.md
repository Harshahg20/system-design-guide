# Design a Text Editor with Undo/Redo (LLD)

> **Difficulty:** Medium–Hard · **Frequently reported at:** Amazon, Microsoft, Google, Adobe, Atlassian (undo/redo via Command is one of the most-asked pattern questions; the editor wrapper is common in OOD rounds) · **Time budget:** 45 min
> **Patterns used:** [Command](../04-behavioral-patterns/04-command.md) · [Memento](../04-behavioral-patterns/09-memento.md) · [Flyweight](../03-structural-patterns/06-flyweight.md) · [Composite](../03-structural-patterns/03-composite.md) (macro command) · data structure: **gap buffer** (vs piece table / rope)
> **Roadmap topic mapped:** [Roadmap → LLD map](../07-topic-mapping/01-roadmap-to-lld-map.md) · **Related HLD:** [Google Docs / collaborative editing](../../HLD/13-case-studies/18-google-docs-collaborative-editing.md)

## 1. Problem statement & clarifying questions

Design a single-user text editor core: insert/delete text at a cursor, **undo/redo** any number of steps, bulk "replace all" as one undoable action, save points ("revert to saved"), and character-level **styles** without blowing memory.

| Question | Why | Assumption |
|---|---|---|
| Single user or collaborative? | Collaboration = OT/CRDT, a different problem | Single user (discuss collaboration as a follow-up) |
| What does one undo step mean? | UX + command granularity | Typing a word, one delete, or one macro (replace-all) |
| History limit? | Memory | Bounded (default 100 steps) |
| Redo after a new edit? | Branching history | New edit clears redo |
| Rich text? | Flyweight motivation | Per-character style (font/size/bold) |
| File size? | Data-structure choice | Up to MBs; edits are mostly local to the cursor |
| Selection, clipboard, find? | Scope | Out of scope (hooks only) |

## 2. Requirements

**Functional:** insert at cursor; delete range/backspace; move cursor; undo/redo; replace-all as one step; save point + revert; per-character styles; consecutive typing coalesced; text rendering as a string.
**Non-functional:** edits near the cursor in `O(1)` amortised; undo/redo `O(size of change)`, not `O(document)`; bounded history; styles share memory; thread-safe API; commands testable in isolation.
**Out of scope:** multi-cursor, collaboration, file I/O, syntax highlighting, layout/rendering.

## 3. Actors & use cases

**Actors:** User, (optional) macro/plugin, auto-save service.
**Use cases:** type · delete · undo · redo · replace-all · save · revert · apply style.

```mermaid
sequenceDiagram
    participant U as User
    participant E as Editor (invoker)
    participant C as Command
    participant D as Document (receiver)
    U->>E: type("a")
    E->>C: new InsertCommand
    E->>D: execute -> buffer.insert
    E->>E: push on undo stack (coalesce if adjacent), clear redo
    U->>E: undo()
    E->>C: pop undo -> command.undo(doc)
    E->>E: push on redo stack
```

## 4. Core entities & relationships

```mermaid
classDiagram
    class Editor {
        -undo_stack
        -redo_stack
        +type() delete() backspace()
        +replace_all()
        +undo() redo()
        +save() revert()
    }
    class Command {
        <<interface>>
        +execute(doc)*
        +undo(doc)*
        +merge(newer) bool
    }
    class InsertCommand
    class DeleteCommand
    class MacroCommand {
        +commands
    }
    class Document {
        +buffer GapBuffer
        +cursor
        +text
    }
    class GapBuffer {
        +insert(pos, items)
        +delete(pos, n) items
        +items()
    }
    class Glyph { +ch +style }
    class CharStyle { +font +size +bold }
    class GlyphFactory { +get(ch, style) Glyph }
    class Snapshot {
        +items
        +cursor
    }
    Editor --> Document
    Editor o-- Command : undo/redo stacks
    Editor ..> Snapshot : memento
    Command <|.. InsertCommand
    Command <|.. DeleteCommand
    Command <|.. MacroCommand
    MacroCommand o-- Command
    Command ..> Document : receiver
    Document --> GapBuffer
    GapBuffer o-- Glyph
    Glyph --> CharStyle
    GlyphFactory ..> Glyph : shares
```

**SRP:** `GapBuffer` = storage; `Document` = text + cursor; `Command`s = reversible edits; `Editor` = invoker with history and API; `GlyphFactory` = sharing of immutable glyphs; `Snapshot` = state capture.

## 5. Design decisions & patterns

1. **Command for every edit** ([Command](../04-behavioral-patterns/04-command.md)). Each edit is an object with `execute` and `undo`. Undo stack holds executed commands; undoing pops and moves to the redo stack; **any new edit clears redo** (otherwise you'd redo edits on a document that no longer matches). A `DeleteCommand` captures the removed items *during execute* — that's the data `undo` needs.
2. **Compensating vs snapshot undo.** Commands store *inverse operations* (`O(change)` memory), not whole-document copies. That is the key scalability difference between **Command-undo** and naive **Memento-undo** (`O(document)` per step).
3. **Memento for save points** ([Memento](../04-behavioral-patterns/09-memento.md)). `Snapshot(items, cursor)` captures state for *revert-to-saved*; because glyphs are immutable flyweights, a shallow tuple is a safe, cheap memento. Command+Memento complement: commands for fine-grained history, mementos for coarse checkpoints/auto-save. `revert()` clears history because commands refer to offsets of the old document.
4. **Macro command (Composite)** ([Composite](../03-structural-patterns/03-composite.md)). `replace_all` creates many delete+insert pairs inside one `MacroCommand` → **one** undo step. Execution right-to-left keeps earlier offsets valid; undo reverses the order.
5. **Coalescing via `merge()`.** Undoing a million single-character commands is bad UX. When a new `InsertCommand` is adjacent to the previous one (and the previous text didn't end with whitespace) it is *folded into* it — typing a word is one step. Real editors also break on time gaps, cursor jumps, and newlines.
6. **Flyweight for characters** ([Flyweight](../03-structural-patterns/06-flyweight.md)). A `Glyph(ch, style)` is immutable, **intrinsic** state only (position lives in the buffer; that's **extrinsic**). `GlyphFactory` returns one shared object per `(char, style)`: 2,200 typed characters → 27 objects. Without it a 1 MB document would allocate 1 M objects.
7. **Gap buffer** (see table below). Chosen because the typical access pattern is *many edits around one location*.
8. **Bounded history** (`max_history`) drops the oldest command: undo depth is a memory/UX trade-off.

### Data-structure discussion: gap buffer vs piece table vs rope vs list

| Structure | Insert/delete at cursor | Random jump + edit | Memory | Undo support | Used by |
|---|---|---|---|---|---|
| `str` / Python list | `O(n)` copy | `O(n)` | 1× | Simple | toy editors |
| **Gap buffer** | `O(1)` amortised at the gap | `O(distance)` to move gap | ~1× + gap | Inverse ops | Emacs |
| **Piece table** | `O(#pieces)` (split a piece, append to "add" buffer) | `O(log p)` with a tree | original file untouched + append-only add buffer | **Natural**: the piece list *is* the history — undo = restore a previous piece list | VS Code (piece tree), Word (historically) |
| **Rope** (balanced tree) | `O(log n)` | `O(log n)` | extra node overhead | Persistent/immutable versions | Xi editor, many IDEs |

*Piece table in one paragraph:* keep the **original** text read-only plus an append-only **add** buffer; the document is a sequence of `(buffer, start, length)` pieces. Insert = split the piece at the cursor and add a piece pointing into the add buffer; delete = shrink/split pieces. Nothing is ever copied or destroyed, so undo is "swap back the old piece list", and memory for huge files stays low. Choose a **gap buffer** for simplicity and cache-friendly local edits; a **piece table/rope** for huge files, cheap snapshots, and multi-cursor/collab scenarios.

## 6. Implementation (Python)

```python
"""Text editor LLD: Command (+merge) for undo/redo, Memento for save points, Flyweight glyphs, gap buffer."""
from __future__ import annotations

import threading
from abc import ABC, abstractmethod
from dataclasses import dataclass
from typing import Optional


# ------------------------------------------------------------ Flyweight: glyphs
@dataclass(frozen=True)
class CharStyle:  # intrinsic, shareable state
    font: str = "mono"
    size: int = 12
    bold: bool = False


@dataclass(frozen=True)
class Glyph:
    ch: str
    style: CharStyle


class GlyphFactory:
    """One Glyph object per distinct (char, style), however many times it appears in documents."""

    def __init__(self) -> None:
        self._cache: dict[tuple[str, CharStyle], Glyph] = {}
        self.requests = 0
        self._lock = threading.Lock()

    def get(self, ch: str, style: CharStyle) -> Glyph:
        with self._lock:
            self.requests += 1
            return self._cache.setdefault((ch, style), Glyph(ch, style))

    @property
    def unique(self) -> int:
        return len(self._cache)


# ------------------------------------------------------------ gap buffer
class GapBuffer:
    """Array with a movable gap at the cursor: inserts/deletes at the gap are O(1) amortised,
    moving the gap costs O(distance). Ideal for the common 'type at one place' pattern."""

    def __init__(self, capacity: int = 8) -> None:
        self._buf: list = [None] * capacity
        self._gs, self._ge = 0, capacity  # gap = [gs, ge)
        self.gap_moves = 0

    def __len__(self) -> int:
        return len(self._buf) - (self._ge - self._gs)

    def _move_gap(self, pos: int) -> None:
        if pos < self._gs:
            n = self._gs - pos
            self._buf[self._ge - n:self._ge] = self._buf[pos:self._gs]
            self._gs, self._ge = pos, self._ge - n
            self.gap_moves += 1
        elif pos > self._gs:
            n = pos - self._gs
            self._buf[self._gs:self._gs + n] = self._buf[self._ge:self._ge + n]
            self._gs, self._ge = self._gs + n, self._ge + n
            self.gap_moves += 1

    def _ensure(self, extra: int) -> None:
        gap = self._ge - self._gs
        if gap < extra:
            grow = max(extra - gap, len(self._buf))  # double: amortised O(1)
            tail = self._buf[self._ge:]
            self._buf = self._buf[:self._gs] + [None] * (gap + grow) + tail
            self._ge += grow

    def insert(self, pos: int, items: list) -> None:
        if not 0 <= pos <= len(self):
            raise IndexError(pos)
        self._move_gap(pos)
        self._ensure(len(items))
        self._buf[self._gs:self._gs + len(items)] = items
        self._gs += len(items)

    def delete(self, pos: int, n: int) -> list:
        if pos < 0 or n < 0 or pos + n > len(self):
            raise IndexError((pos, n))
        self._move_gap(pos)
        removed = self._buf[self._ge:self._ge + n]
        self._ge += n
        return removed

    def items(self) -> list:
        return self._buf[:self._gs] + self._buf[self._ge:]


# ------------------------------------------------------------ document (the receiver)
class Document:
    def __init__(self, glyphs: GlyphFactory) -> None:
        self.buffer, self.glyphs, self.cursor = GapBuffer(), glyphs, 0

    @property
    def text(self) -> str:
        return "".join(g.ch for g in self.buffer.items())

    def make(self, text: str, style: CharStyle) -> list[Glyph]:
        return [self.glyphs.get(c, style) for c in text]


# ------------------------------------------------------------ Command
class Command(ABC):
    @abstractmethod
    def execute(self, doc: Document) -> None: ...
    @abstractmethod
    def undo(self, doc: Document) -> None: ...

    def merge(self, newer: "Command") -> bool:  # coalescing hook: fold `newer` into self?
        return False


class InsertCommand(Command):
    def __init__(self, pos: int, items: list[Glyph]) -> None:
        self.pos, self.items = pos, items

    def execute(self, doc):
        doc.buffer.insert(self.pos, self.items)
        doc.cursor = self.pos + len(self.items)

    def undo(self, doc):
        doc.buffer.delete(self.pos, len(self.items))
        doc.cursor = self.pos

    def merge(self, newer):
        text = "".join(g.ch for g in self.items)
        if isinstance(newer, InsertCommand) and newer.pos == self.pos + len(self.items) and not text.endswith((" ", "\n")):
            self.items = self.items + newer.items  # typing "hello" = ONE undo step, not five
            return True
        return False


class DeleteCommand(Command):
    def __init__(self, pos: int, length: int) -> None:
        self.pos, self.length, self.removed = pos, length, []

    def execute(self, doc):
        self.removed = doc.buffer.delete(self.pos, self.length)  # remember what we removed: needed for undo
        doc.cursor = self.pos

    def undo(self, doc):
        doc.buffer.insert(self.pos, self.removed)
        doc.cursor = self.pos + len(self.removed)


class MacroCommand(Command):  # Composite: several edits = one undo step
    def __init__(self, commands: list[Command]) -> None:
        self.commands = commands

    def execute(self, doc):
        for c in self.commands:
            c.execute(doc)

    def undo(self, doc):
        for c in reversed(self.commands):
            c.undo(doc)


# ------------------------------------------------------------ Memento
@dataclass(frozen=True)
class Snapshot:  # glyphs are immutable flyweights, so a shallow list copy is a safe, cheap snapshot
    items: tuple
    cursor: int


class Editor:
    def __init__(self, max_history: int = 100) -> None:
        self.glyphs = GlyphFactory()
        self.doc = Document(self.glyphs)
        self._undo: list[Command] = []
        self._redo: list[Command] = []
        self.max_history = max_history
        self._saved: Optional[Snapshot] = None
        self._lock = threading.RLock()
        self.style = CharStyle()

    def _run(self, cmd: Command, coalesce: bool = False) -> None:
        cmd.execute(self.doc)
        self._redo.clear()  # a new edit invalidates the redo branch
        if coalesce and self._undo and self._undo[-1].merge(cmd):
            return
        self._undo.append(cmd)
        if len(self._undo) > self.max_history:
            self._undo.pop(0)

    def type(self, text: str) -> None:
        with self._lock:
            self._run(InsertCommand(self.doc.cursor, self.doc.make(text, self.style)), coalesce=True)

    def delete(self, start: int, end: int) -> None:
        with self._lock:
            self._run(DeleteCommand(start, end - start))

    def backspace(self, n: int = 1) -> None:
        with self._lock:
            n = min(n, self.doc.cursor)
            if n:
                self._run(DeleteCommand(self.doc.cursor - n, n))

    def replace_all(self, old: str, new: str) -> int:
        with self._lock:
            text, cmds = self.doc.text, []
            hits = [j for j in range(len(text)) if text.startswith(old, j)]
            for j in reversed(hits):  # right-to-left so earlier offsets stay valid
                cmds += [DeleteCommand(j, len(old)), InsertCommand(j, self.doc.make(new, self.style))]
            if cmds:
                self._run(MacroCommand(cmds))
            return len(hits)

    def undo(self) -> bool:
        with self._lock:
            if not self._undo:
                return False
            cmd = self._undo.pop()
            cmd.undo(self.doc)
            self._redo.append(cmd)
            return True

    def redo(self) -> bool:
        with self._lock:
            if not self._redo:
                return False
            cmd = self._redo.pop()
            cmd.execute(self.doc)
            self._undo.append(cmd)
            return True

    def save(self) -> None:
        with self._lock:
            self._saved = Snapshot(tuple(self.doc.buffer.items()), self.doc.cursor)

    def revert(self) -> None:  # restore the memento; history is cleared because commands refer to old offsets
        with self._lock:
            if self._saved is None:
                raise RuntimeError("nothing saved")
            self.doc.buffer = GapBuffer()
            self.doc.buffer.insert(0, list(self._saved.items))
            self.doc.cursor = self._saved.cursor
            self._undo.clear(); self._redo.clear()


if __name__ == "__main__":
    ed = Editor()
    for ch in "Hello world":  # typed one key at a time
        ed.type(ch)
    print(f"typed 11 keys -> text={ed.doc.text!r}, undo steps={len(ed._undo)} (coalesced into words)")
    ed.undo(); print("undo     ->", repr(ed.doc.text))
    ed.undo(); print("undo     ->", repr(ed.doc.text))
    print("undo on empty history:", ed.undo())
    ed.redo(); ed.redo(); print("redo x2  ->", repr(ed.doc.text))
    ed.undo(); ed.type("there"); print("type after undo ->", repr(ed.doc.text), "| redo available:", ed.redo())

    ed.save()
    ed.delete(0, 6); print("delete(0,6) ->", repr(ed.doc.text))
    ed.undo(); print("undo     ->", repr(ed.doc.text), "| cursor:", ed.doc.cursor)
    n = ed.replace_all("l", "L"); print(f"replace_all('l','L') x{n} ->", repr(ed.doc.text))
    ed.undo(); print("ONE undo ->", repr(ed.doc.text))
    ed.backspace(3); print("backspace(3) ->", repr(ed.doc.text))
    ed.revert(); print("revert to saved ->", repr(ed.doc.text), "| undo steps:", len(ed._undo))

    para = Editor()
    for _ in range(50):
        para.type("the quick brown fox jumps over the lazy dog ")
    print(f"flyweights: {len(para.doc.buffer)} characters typed, {para.glyphs.requests} factory requests, "
          f"only {para.glyphs.unique} distinct Glyph objects")
    para.style = CharStyle(bold=True)
    para.type("BOLD")
    print("after typing a bold word:", para.glyphs.unique, "distinct Glyph objects (style is part of the key)")
    gb = GapBuffer()
    for i in range(1000):  # typing sequentially: the gap never has to move
        gb.insert(i, [i])
    print("1000 sequential inserts -> gap moves:", gb.gap_moves)
    for i in range(10):  # alternating far-apart edits force the gap to travel
        gb.insert(0, [i]); gb.insert(len(gb), [i])
    print("20 alternating head/tail inserts -> gap moves:", gb.gap_moves)
```

**Demo output (real run):**

```text
typed 11 keys -> text='Hello world', undo steps=2 (coalesced into words)
undo     -> 'Hello '
undo     -> ''
undo on empty history: False
redo x2  -> 'Hello world'
type after undo -> 'Hello there' | redo available: False
delete(0,6) -> 'there'
undo     -> 'Hello there' | cursor: 6
replace_all('l','L') x2 -> 'HeLLo there'
ONE undo -> 'Hello there'
backspace(3) -> 'Ho there'
revert to saved -> 'Hello there' | undo steps: 0
flyweights: 2200 characters typed, 2200 factory requests, only 27 distinct Glyph objects
after typing a bold word: 31 distinct Glyph objects (style is part of the key)
1000 sequential inserts -> gap moves: 0
20 alternating head/tail inserts -> gap moves: 20
```

Reading it: 11 keystrokes → 2 undo steps (`"Hello "`, `"world"`); typing after undo discards redo; `delete(0,6)` then `undo()` restores text **and** cursor; `replace_all` touching 2 places is **one** undo; `revert()` restores the memento and clears history; the flyweight factory shares 27 glyphs among 2,200 characters; sequential typing never moves the gap, alternating head/tail edits move it every time (the cost model of a gap buffer).

## 7. Concurrency & consistency considerations

- **UI editors are effectively single-threaded**, but auto-save, spell-check and plugins call in from other threads: every public `Editor` method holds an `RLock` so `undo()` can't interleave with `type()` (the undo/redo stacks and buffer must change together).
- **Background readers** (spell-check, autosave) should read a **snapshot** (`Snapshot`/immutable tuple) instead of holding the editor lock for long.
- **`GlyphFactory`** is shared across documents → protected by its own lock; immutable `Glyph`s are freely shareable between threads.
- **Collaborative editing** breaks the "inverse command" assumption because positions shift when others edit: you must **transform** operations (Operational Transformation) or use a CRDT with stable identifiers; undo becomes "undo *my* last operation" (selective undo). See [HLD: collaborative editing](../../HLD/13-case-studies/18-google-docs-collaborative-editing.md) and [CRDTs](../../HLD/12-distributed-systems-advanced/06-gossip-quorum-crdt-and-cdc.md).
- **Crash safety:** persist the command log (WAL) so history survives crashes and can be replayed — same idea as event sourcing.

## 8. Extensibility — "what if the interviewer adds…"

| Follow-up | How the design absorbs it |
|---|---|
| **Formatting commands (bold selection)** | `StyleCommand(range, new_style)` storing old styles per glyph for undo; flyweights make style swaps cheap. |
| **Cut/copy/paste** | Clipboard holds a glyph list; paste = `InsertCommand`; cut = `Macro(copy, DeleteCommand)`. |
| **Selection-aware delete/typing** | `type()` over a selection = `MacroCommand(DeleteCommand(sel), InsertCommand)`. |
| **Undo groups / time-based coalescing** | Extend `merge()` with timestamps and word-boundary rules; or an explicit `begin_group()/end_group()` returning a Macro. |
| **Multiple documents / tabs** | One `Editor` per document; shared `GlyphFactory`. |
| **Large files** | Swap `GapBuffer` for a piece table/rope behind a `TextBuffer` interface (Strategy); commands only call `insert/delete`. |
| **Collaboration** | Replace commands with OT/CRDT operations; keep `Editor` API; see §7. |
| **Persistent undo across sessions** | Serialise the command log; replay on open. |

## 9. Testing approach

| Test | Intent |
|---|---|
| `type → delete → undo → redo` round-trips text | Command correctness |
| Edit after undo clears redo | History semantics |
| Typing `"ab cd"` char-by-char → exactly 2 undo steps | Coalescing |
| `replace_all` → 1 undo step restoring text and stack depth | Macro command |
| Gap buffer vs a plain list model under 2,000 random inserts/deletes | Data-structure correctness (property-style test) |
| `max_history=3` after 10 edits → depth 3 | Bounded history |

```python
import random
import unittest

from text_editor import Editor, GapBuffer


class EditorTests(unittest.TestCase):
    def test_undo_redo_roundtrip(self):
        ed = Editor()
        ed.type("abc def")
        ed.delete(0, 4)
        self.assertEqual(ed.doc.text, "def")
        ed.undo(); self.assertEqual(ed.doc.text, "abc def")
        ed.redo(); self.assertEqual(ed.doc.text, "def")

    def test_new_edit_clears_redo(self):
        ed = Editor()
        ed.type("a b")
        ed.undo(); ed.type("z")
        self.assertFalse(ed.redo())

    def test_typing_coalesces_per_word(self):
        ed = Editor()
        for c in "ab cd":
            ed.type(c)
        self.assertEqual(len(ed._undo), 2)  # "ab " | "cd"

    def test_replace_all_is_single_undo_step(self):
        ed = Editor()
        ed.type("a-a-a")
        before = len(ed._undo)
        self.assertEqual(ed.replace_all("a", "XY"), 3)
        self.assertEqual(ed.doc.text, "XY-XY-XY")
        ed.undo()
        self.assertEqual((ed.doc.text, len(ed._undo)), ("a-a-a", before))

    def test_gap_buffer_matches_list_model_under_random_ops(self):
        rnd, gb, model = random.Random(1), GapBuffer(2), []
        for _ in range(2000):
            if model and rnd.random() < 0.4:
                pos = rnd.randint(0, len(model) - 1); n = rnd.randint(1, min(5, len(model) - pos))
                self.assertEqual(gb.delete(pos, n), model[pos:pos + n]); del model[pos:pos + n]
            else:
                pos = rnd.randint(0, len(model)); items = [rnd.randint(0, 9) for _ in range(rnd.randint(1, 4))]
                gb.insert(pos, items); model[pos:pos] = items
            self.assertEqual(gb.items(), model)

    def test_history_is_bounded(self):
        ed = Editor(max_history=3)
        for i in range(10):
            ed.type(f"{i} ")
        self.assertEqual(len(ed._undo), 3)


if __name__ == "__main__":
    unittest.main()
```

```text
Ran 6 tests in 0.005s
OK
```

## 10. Interview Q&A

**Q1. How do you implement undo/redo?** Two stacks of command objects. Execute → push on undo, clear redo. Undo → pop, call `undo`, push on redo. Redo → pop redo, call `execute`, push on undo. Each command stores whatever it needs to invert itself (removed text for deletes). `O(size of change)` per step.

**Q2. Command vs Memento for undo — when each?** Command stores *deltas* (small, fast, can be replayed/serialised) but each operation needs a correct inverse. Memento stores *state* (trivial to get right, `O(document)` per step unless you share structure). Use Command for fine-grained history, Memento for checkpoints, or **persistent data structures** (piece table/rope) where a snapshot is `O(1)` because it shares structure.

**Q3. Why a gap buffer? Complexity?** Editing is local: keep the free space (gap) at the cursor so insert/delete there is `O(1)` amortised (doubling growth). Moving the cursor far costs `O(distance)` to move the gap. Total for `k` clustered edits ≈ `O(k + distance)`. Weakness: far-apart edits (multi-cursor, global replace) and a huge file's gap move `O(n)`.

**Q4. Piece table vs gap buffer?** Piece table keeps the original immutable and appends edits → cheap undo/snapshots, great for huge files, `O(pieces)` cost grows with edits (needs a balanced tree / consolidation). Gap buffer is simpler, contiguous and fast for local typing, but undo comes from inverse commands.

**Q5. Where does Flyweight help here?** Character objects with style: intrinsic (char, style) shared; extrinsic (position) in the container. Memory drops from `O(characters)` objects to `O(distinct char×style)` — tens to a few hundred. Caveat: only worthwhile if you actually model per-character objects; storing runs `(start, end, style)` is the other classic answer.

**Q6. How do you make "replace all" one undo step?** `MacroCommand` (Composite of commands) executed as a unit; undo runs children in reverse. Apply edits right-to-left so earlier offsets stay valid.

**Q7. Why does a new edit clear the redo stack?** The redo commands were recorded against a document state that no longer exists; applying them would corrupt offsets. (Tree-shaped history like Vim's undo tree keeps branches — a possible extension.)

**Q8. How would you bound memory?** Cap history length or total bytes; coalesce small edits; for deletes store removed items by reference (immutable glyphs); spill old history to disk.

**Q9. How do you handle undo with multiple users?** Local inverse commands break because offsets change; use OT/CRDT where each op has an identity and "undo" produces a new inverse op transformed against concurrent ops.

**Q10. How do you test it?** Unit-test each command's `execute/undo` pair; property tests comparing against a simple list model; round-trip invariants (`undo` all → original, `redo` all → final); deterministic coalescing cases.

## 11. Common mistakes / red flags

- ❌ Undo by saving a full copy of the document after every keystroke.
- ❌ Commands that don't capture deleted content (can't undo).
- ❌ Forgetting to clear the redo stack on a new edit.
- ❌ One command per keystroke with no coalescing; or macros not undone atomically.
- ❌ Executing replace-all left-to-right with stale offsets.
- ❌ Editor calling `doc.buffer` directly, bypassing commands (silent history gaps).
- ❌ Ignoring the cursor in undo/redo (text restored but caret wrong).
- ❌ Choosing a plain string for a large document and hand-waving the `O(n)` insert.

## 12. Level calibration

| Level | Expected |
|---|---|
| **Mid** | Editor with insert/delete, two stacks of commands, undo/redo working, redo cleared on new edit. |
| **Senior** | Command objects with captured inverse data, macro commands, coalescing, Memento for save points, buffer data-structure trade-offs (gap vs piece table), Flyweight for styles, tests incl. property-style. |
| **Staff** | Persistent/immutable structures (piece tree/rope) for cheap snapshots, WAL for crash recovery, selective undo & OT/CRDT for collaboration, performance analysis (cache behaviour, gap sizing), memory budgets. |

---

**Sources / further reading (paraphrased):** [ashishps1/awesome-low-level-design](https://github.com/ashishps1/awesome-low-level-design) (text editor / undo-redo problem), [donnemartin/system-design-primer](https://github.com/donnemartin/system-design-primer); [VS Code: "Text Buffer Reimplementation"](https://code.visualstudio.com/blogs/2018/03/23/text-buffer-reimplementation) (piece tree); [Emacs Lisp manual — Buffer Gap](https://www.gnu.org/software/emacs/manual/html_node/elisp/Buffer-Gap.html).
