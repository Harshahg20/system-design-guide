# Prototype Pattern

> **Category:** Creational · **Level:** Intermediate · **Read time:** ~12 min
> **Prerequisites:** [OOP fundamentals (shallow vs deep copy)](../01-foundations/02-oop-fundamentals.md), [Factory Method](02-factory-method.md)

## Intent
Create new objects by **copying (cloning) an existing instance** — the *prototype* — instead of constructing from scratch, so the client doesn't depend on concrete classes or expensive initialisation.

## Problem it solves
Building an object may be **expensive** (parse a 50 MB config, run a DB query, load a model, compute a heavy default board) or **complex** (hundreds of fields configured, only a few differ per variant). Re-running the full construction for every variant wastes time; and if you only hold a reference to an *interface*, you can't call the concrete constructor at all.

**Before** — every new document re-runs the expensive setup, and naive "copying" by assignment shares state:

```python
import time


class Template:
    builds = 0

    def __init__(self):
        Template.builds += 1
        time.sleep(0.05)                      # expensive: fetch fonts, parse styles...
        self.styles = {"font": "Arial", "size": 11}
        self.sections = ["header", "body", "footer"]


if __name__ == "__main__":
    t0 = time.perf_counter()
    docs = [Template() for _ in range(10)]    # ❌ pays the cost 10 times
    print(f"built {Template.builds} templates in {time.perf_counter()-t0:.2f}s")

    a = Template()
    b = a                                      # ❌ alias, not a copy
    b.styles["font"] = "Courier"
    print("a changed too:", a.styles["font"])  # surprise: shared state
```

**Pain:** repeated expensive initialisation; aliasing bugs when copying carelessly; clients tied to concrete classes.

## Structure

```mermaid
classDiagram
    class Prototype {
        <<interface>>
        +clone() Prototype
    }
    class ConcretePrototypeA {
        -state
        +clone() Prototype
    }
    class ConcretePrototypeB {
        -state
        +clone() Prototype
    }
    class PrototypeRegistry {
        -prototypes: dict
        +register(key, proto)
        +create(key) Prototype
    }
    class Client
    Prototype <|.. ConcretePrototypeA
    Prototype <|.. ConcretePrototypeB
    PrototypeRegistry o-- Prototype : holds
    Client --> PrototypeRegistry
    Client ..> Prototype : clone()
```

Participants: **Prototype** (declares `clone`), **ConcretePrototype** (implements copying, deciding shallow vs deep), **Registry/Manager** (optional catalogue of ready-made prototypes), **Client** (asks a prototype to clone itself).

## Implementation
Demonstrates: shallow vs deep copy pitfalls, a custom `clone()` using `copy`, `__copy__`/`__deepcopy__` for control (e.g., not copying a heavy cache or a lock), and a **prototype registry**.

```python
from __future__ import annotations
import copy
import threading
import time
from abc import ABC, abstractmethod


# ---------- Shallow vs deep: the classic trap ---------------------------------
class Doc:
    def __init__(self, title: str, tags: list[str]):
        self.title, self.tags = title, tags


a = Doc("spec", ["draft"])
shallow = copy.copy(a)
deep = copy.deepcopy(a)
shallow.tags.append("shared!")               # mutates a.tags too (same list object)
print("shallow shares list:", a.tags is shallow.tags, a.tags)
print("deep independent   :", a.tags is deep.tags, deep.tags)


# ---------- Prototype interface + custom clone semantics ----------------------
class Shape(ABC):
    @abstractmethod
    def clone(self) -> "Shape": ...


class Style:
    def __init__(self, color: str, font: str):
        self.color, self.font = color, font


class Template(Shape):
    builds = 0

    def __init__(self, name: str):
        Template.builds += 1
        time.sleep(0.02)                      # pretend this is expensive
        self.name = name
        self.style = Style("black", "Arial")
        self.sections = ["header", "body", "footer"]
        self._lock = threading.Lock()         # not copyable! (see __deepcopy__)
        self._expensive_cache = {"fonts": "loaded"}

    def clone(self) -> "Template":
        return copy.deepcopy(self)            # independent graph, no re-init cost

    # control deep-copy: skip the lock, share read-only cache
    def __deepcopy__(self, memo):
        new = Template.__new__(Template)      # bypass __init__ (no expensive work)
        memo[id(self)] = new
        new.name = self.name
        new.style = copy.deepcopy(self.style, memo)
        new.sections = list(self.sections)
        new._lock = threading.Lock()          # fresh lock per clone
        new._expensive_cache = self._expensive_cache   # shared on purpose (read-only)
        return new


# ---------- Registry of ready-made prototypes ---------------------------------
class PrototypeRegistry:
    def __init__(self):
        self._protos: dict[str, Shape] = {}
        self._lock = threading.Lock()

    def register(self, key: str, proto: Shape) -> None:
        with self._lock:
            self._protos[key] = proto

    def create(self, key: str) -> Shape:
        with self._lock:
            proto = self._protos[key]
        return proto.clone()                  # never hand out the original


if __name__ == "__main__":
    base = Template("report")                 # pay the cost once
    registry = PrototypeRegistry()
    registry.register("report", base)

    t0 = time.perf_counter()
    docs = [registry.create("report") for _ in range(100)]
    print(f"100 clones in {time.perf_counter()-t0:.3f}s | constructor ran {Template.builds}x")

    docs[0].style.color = "red"
    docs[0].sections.append("appendix")
    print("clone edited      :", docs[0].style.color, docs[0].sections)
    print("prototype intact  :", base.style.color, base.sections)
    print("independent locks :", docs[0]._lock is not docs[1]._lock)
    print("shared read-only cache:", docs[0]._expensive_cache is docs[1]._expensive_cache)
```

**Design choices to state aloud:** *clone depth* (shallow is cheaper but aliases mutable members; deep is safe but costs), *what not to copy* (locks, sockets, file handles, caches, IDs — generate a new ID), and *immutability* (immutable members can be shared safely, shrinking the deep-copy problem — see [Flyweight](../03-structural-patterns/06-flyweight.md)).

## Real-world usage
- **Python:** `copy.copy` / `copy.deepcopy` and the `__copy__`/`__deepcopy__` protocol *are* the language-level Prototype; `dataclasses.replace(obj, **changes)` (clone-with-edits); `dict.copy()`; `list(xs)`; `pickle` round-trip as a deep clone.
- **Java:** `Object.clone()` + `Cloneable` (widely criticised — shallow by default, awkward); copy constructors and `Arrays.copyOf` are preferred; `ArrayList.clone()`; serialisation-based deep copy.
- **JavaScript:** *prototypal inheritance* (`Object.create(proto)`), `structuredClone`, object spread.
- **Spring:** `@Scope("prototype")` beans — a new instance per injection/lookup (a related but different sense of the word: "factory-like", not cloning).
- **Games/graphics:** spawn many enemies/particles from a configured template; **document editors** (copy-paste of shapes), **Photoshop layer duplication**, **Kubernetes** manifests/Helm "values overrides" (clone-and-tweak).
- **Interview problems:** [Chess game](../06-lld-problems/25-chess-game.md) (clone the board to test "does this move leave my king in check?"), [Tic-tac-toe](../06-lld-problems/03-tic-tac-toe.md) (board copy for minimax/AI), [Text editor undo/redo](../06-lld-problems/35-text-editor-undo-redo.md) (snapshots; cf. [Memento](../04-behavioral-patterns/09-memento.md)), [Task management system](../06-lld-problems/07-task-management-system.md) (duplicate task/template), [Deck of cards](../06-lld-problems/09-deck-of-cards-blackjack.md) (cloning a deck), [In-memory file system](../06-lld-problems/34-in-memory-file-system.md) (copy a directory tree).

## Pros / cons

| ✅ Pros | ❌ Cons |
|---|---|
| Avoids expensive re-initialisation | **Deep-copy correctness** is hard: cycles, shared references, non-copyable resources |
| Clients depend on interface, not concrete classes | Cloning an object whose class has complex invariants (IDs, counters) can break them |
| Easy variants: clone a configured base then tweak | Each class must implement `clone()` (extra maintenance) |
| Runtime-configurable catalogue (registry) | Hidden costs — deep copies of big graphs are slow and memory-hungry |
| Alternative to subclass explosion of factories | Java's `Cloneable` is error-prone; prefer copy constructors |

## Pattern vs look-alike patterns

| Pattern | Difference |
|---|---|
| **[Factory Method](02-factory-method.md)** | Creates via subclass/registry of *constructors*; Prototype creates via *copying an instance* — no parallel creator hierarchy |
| **[Abstract Factory](03-abstract-factory.md)** | A concrete factory can store prototypes and clone them to build a family |
| **[Builder](04-builder.md)** | Builds *from parts* step-by-step; Prototype starts from a *complete* object and modifies it |
| **[Memento](../04-behavioral-patterns/09-memento.md)** | Memento saves state *for restoration* (undo); Prototype produces a *new independent object* |
| **[Flyweight](../03-structural-patterns/06-flyweight.md)** | Flyweight *shares* one immutable instance; Prototype creates *separate* copies |
| **[Singleton](01-singleton.md)** | Opposite goal: one instance vs many cheap copies |
| **Copy constructor** | Language-level technique that can implement Prototype without a `clone()` interface |

## Thread-safety notes
- Cloning reads the source: if another thread **mutates the prototype during `deepcopy`**, you may copy a torn state. Treat registered prototypes as **immutable after registration**, or hold a lock while cloning (as the registry above guards its dict; protect the prototype's state similarly if it can change).
- `copy.deepcopy` on objects holding **locks, threads, sockets, DB connections** raises or produces broken copies — override `__deepcopy__` to create fresh resources.
- A prototype registry that is read at runtime and mutated rarely: use copy-on-write dict or a lock.
- Deep-cloned objects are independent, so after cloning they can be used by different threads without sharing — a legitimate way to **avoid locking** (give each thread/request its own copy).
- Be careful that `memo` handling prevents infinite recursion on cyclic graphs (the default `deepcopy` does; hand-written `clone()` may not).

## Interview Q&A

**1. What is the Prototype pattern?**
Creating objects by cloning a pre-configured instance through a `clone()` operation, which avoids costly construction and decouples clients from concrete classes.

**2. Shallow vs deep copy — why does it matter here?**
Shallow copies share nested mutable objects: editing the clone's list changes the original. Deep copy duplicates the whole object graph so clones are independent, at higher cost. Choose per field: share immutables, copy mutables.

**3. When would you choose Prototype over a factory?**
When construction is costly (I/O, computation), when variants differ by small tweaks from a configured base, or when the concrete class isn't known at compile time (only a prototype instance is available, e.g., user-defined templates).

**4. What is a prototype registry?**
A map from keys to ready-made prototypes; clients ask the registry for a clone by name — gives a runtime-extensible catalogue (e.g., shape palettes).

**5. What shouldn't you copy?**
Identity (IDs, timestamps — regenerate), resources (locks, file handles, connections), caches (share read-only or rebuild), and unique-constraint fields.

**6. How does Python support Prototype natively?**
`copy.copy`, `copy.deepcopy`, `__copy__`/`__deepcopy__` hooks, `dataclasses.replace`, and `pickle`. Often you don't need a custom `clone()` interface.

**7. Why is Java's `Cloneable` considered flawed?**
`clone()` is protected on `Object`, `Cloneable` has no methods, default is shallow, it bypasses constructors (final fields), and checked-exception noise. Use copy constructors/factories (Effective Java Item 13).

**8. How would you use Prototype in a chess engine?**
To evaluate hypothetical moves without undoing: clone the `Board`, apply the move, check king safety, discard. Cloning needs to be cheap, so keep pieces immutable and share them; copy only the board grid (structural sharing).

**9. Prototype vs Memento?**
Both copy state. Memento captures a snapshot to *restore the same originator later* (undo). Prototype yields an *independent new object* that lives on its own.

**10. How do you handle circular references when cloning?**
Use a memo/identity map (`deepcopy` does this) so each node is copied once and links are rewired to the clones.

## Common mistakes
- ❌ Assigning (`b = a`) and calling it a copy.
- ❌ Shallow-copying objects with mutable members, then editing the clone.
- ❌ Deep-copying objects with locks/sockets/DB handles without `__deepcopy__`.
- ❌ Returning the registered prototype itself instead of a clone.
- ❌ Copying IDs/timestamps (two entities with the same primary key).
- ❌ Using deep copy on huge graphs in hot loops without measuring (consider structural sharing/immutability).
- ❌ Forgetting that `__init__` is not called by `copy` — invariants relying on it must be preserved via `__copy__`/`__deepcopy__`.

## Cheat sheet
- **Intent:** new object = clone of a configured prototype.
- **Key decision:** shallow vs deep (per field); what *not* to copy.
- **Python:** `copy.copy/deepcopy`, `__deepcopy__`, `dataclasses.replace`.
- **Registry** of named prototypes → runtime catalogue.
- **Great for:** expensive init, game entities, templates, board-state simulation.
- **Pitfalls:** aliasing, cycles, non-copyable resources, mutating prototype concurrently.
- **Related:** [Factory Method](02-factory-method.md) · [Abstract Factory](03-abstract-factory.md) · [Builder](04-builder.md) · [Flyweight](../03-structural-patterns/06-flyweight.md) · [Memento](../04-behavioral-patterns/09-memento.md)
