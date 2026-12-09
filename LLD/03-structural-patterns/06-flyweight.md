# Flyweight Pattern

> **Category:** Structural · **Level:** Intermediate · **Read time:** ~13 min
> **Prerequisites:** [OOP fundamentals (immutability)](../01-foundations/02-oop-fundamentals.md), [Factory Method](../02-creational-patterns/02-factory-method.md), [Composite](03-composite.md)

## Intent
Use **sharing** to support large numbers of fine-grained objects efficiently, by splitting object state into **intrinsic** (shared, immutable, context-independent) and **extrinsic** (varies per use, supplied by the client at call time).

## Problem it solves
A text editor with 1 million characters, a forest with 100 000 trees, a map with millions of markers, a chess/board game with thousands of identical pieces: each logical element as its own heavyweight object (font data, bitmap, mesh, texture) exhausts memory even though most of that data is **identical across many instances**.

**Before** — every tree duplicates its heavy sprite/mesh data:

```python
import sys


class Tree:
    def __init__(self, x, y, species, texture_bytes):
        self.x, self.y = x, y                       # unique per tree
        self.species = species                      # same for thousands of trees
        self.texture = texture_bytes                # ❌ heavy, duplicated per tree


if __name__ == "__main__":
    texture = bytes(10_000)                         # 10 KB sprite
    forest = [Tree(i, i, "oak", bytes(texture)) for i in range(2_000)]   # each gets its OWN copy
    total = sum(sys.getsizeof(t.texture) for t in forest)
    print(f"2000 trees -> ~{total/1e6:.1f} MB just in textures (one distinct texture!)")
```

**Pain:** memory grows linearly with instances even though distinct *kinds* are few; GC pressure; cache misses.

## Structure

```mermaid
classDiagram
    class Flyweight {
        <<interface>>
        +operation(extrinsic_state)
    }
    class ConcreteFlyweight {
        -intrinsic_state
        +operation(extrinsic_state)
    }
    class FlyweightFactory {
        -pool: Map~Key_Flyweight~
        +get(key) Flyweight
    }
    class Context {
        -extrinsic_state
        -flyweight: Flyweight
        +draw()
    }
    class Client
    Flyweight <|.. ConcreteFlyweight
    FlyweightFactory o-- Flyweight : pool
    Context --> Flyweight : shares
    Client --> FlyweightFactory
    Client --> Context
```

- **Flyweight** — the shared object; stores only *intrinsic* state; **must be immutable**.
- **FlyweightFactory** — ensures sharing: returns existing instance for a key or creates & caches it.
- **Context** — lightweight per-use object holding *extrinsic* state (position, colour override…) and a reference to a flyweight (can be a tuple/array rows rather than objects).

## Implementation
A forest renderer (tree **kind** is the flyweight; position is extrinsic) with real memory measurement, a thread-safe factory, `__slots__`, and a text-editor glyph example plus Python's built-in interning.

```python
from __future__ import annotations
import sys
import threading
from dataclasses import dataclass


# ----------------------- Flyweight: intrinsic, immutable -------------------------
@dataclass(frozen=True)
class TreeType:
    name: str
    color: str
    texture: bytes                                   # heavy intrinsic state

    def draw(self, x: int, y: int) -> str:           # x, y are EXTRINSIC (passed in)
        return f"draw {self.name}({self.color}) at ({x},{y})"


# ----------------------- Factory: guarantees sharing --------------------------------
class TreeTypeFactory:
    def __init__(self):
        self._types: dict[tuple[str, str], TreeType] = {}
        self._lock = threading.Lock()

    def get(self, name: str, color: str) -> TreeType:
        key = (name, color)
        t = self._types.get(key)                      # fast path, no lock
        if t is None:
            with self._lock:
                t = self._types.get(key)              # re-check inside lock
                if t is None:
                    t = TreeType(name, color, bytes(10_000))
                    self._types[key] = t
        return t

    def __len__(self): return len(self._types)


# ----------------------- Context: tiny per-instance state ---------------------------
class Tree:
    __slots__ = ("x", "y", "type")                   # no per-instance __dict__

    def __init__(self, x: int, y: int, type_: TreeType):
        self.x, self.y, self.type = x, y, type_

    def draw(self) -> str:
        return self.type.draw(self.x, self.y)


class Forest:
    def __init__(self):
        self._factory = TreeTypeFactory()
        self.trees: list[Tree] = []

    def plant(self, x, y, name, color):
        self.trees.append(Tree(x, y, self._factory.get(name, color)))

    def kinds(self) -> int: return len(self._factory)


# ----------------------- Text-editor glyphs: tiny example ---------------------------
class Glyph:
    _cache: dict[tuple[str, str, int], "Glyph"] = {}

    def __new__(cls, char: str, font: str, size: int):    # flyweight via __new__
        key = (char, font, size)
        if key not in cls._cache:
            obj = super().__new__(cls)
            obj.char, obj.font, obj.size = char, font, size
            cls._cache[key] = obj
        return cls._cache[key]


if __name__ == "__main__":
    f = Forest()
    species = [("oak", "green"), ("pine", "dark-green"), ("birch", "white")]
    for i in range(30_000):
        n, c = species[i % 3]
        f.plant(i % 200, i // 200, n, c)

    print("trees:", len(f.trees), "| distinct heavy objects:", f.kinds())
    print(f.trees[0].draw())

    shared_mb = (sum(sys.getsizeof(t.type.texture) for t in {id(t.type): t for t in f.trees}.values())
                 + len(f.trees) * 56) / 1e6
    naive_mb = len(f.trees) * (10_033 + 56) / 1e6
    print(f"approx memory: flyweight {shared_mb:.1f} MB vs naive {naive_mb:.1f} MB")

    text = "hello world hello"
    glyphs = [Glyph(ch, "Arial", 12) for ch in text]
    print("chars:", len(glyphs), "| distinct Glyph objects:", len(Glyph._cache))

    a, b = "py" + "thon", "python"
    print("interned equality:", sys.intern(a) is sys.intern(b))
```

**Key discipline:** the flyweight is a **frozen** value; anything that varies per use (position) is passed in. If you need per-instance mutation, it is *not* intrinsic — keep it in the context.

## Real-world usage
- **Python:** **string interning** (`sys.intern`, identifier interning), the **small-integer cache** (-5…256), `None`/`True`/`False`, `enum` members (one instance per value), `re` compiled-pattern cache (`re.compile` caches), `functools.lru_cache`, `__slots__` (reduces per-instance cost), NumPy arrays of primitives instead of Python objects (the *columnar* version of flyweight).
- **Java:** `Integer.valueOf()` cache (-128…127), **String pool** (`String.intern()`), `Boolean.valueOf`, `Character.valueOf`, enum constants, JDBC connection/statement caches (cousin).
- **Other:** **fonts/glyph tables** in text rendering and PDF; **tile/sprite atlases** and particle systems in game engines; map markers; **database interning of repeated strings** (dictionary-encoded columns in Parquet/ClickHouse); browser style/`Atom` tables; **Git** object store (content-addressed blobs shared across commits).
- **Interview problems:** [Chess game](../06-lld-problems/25-chess-game.md) (piece types/moves shared; position extrinsic), [Text editor](../06-lld-problems/35-text-editor-undo-redo.md) (character styles), [Deck of cards](../06-lld-problems/09-deck-of-cards-blackjack.md) (52 immutable `Card` flyweights shared across decks/hands), [Tic-tac-toe](../06-lld-problems/03-tic-tac-toe.md) (shared X/O symbols), [Snake and ladder](../06-lld-problems/04-snake-and-ladder.md), [Parking lot](../06-lld-problems/01-parking-lot.md) (vehicle-type/rate descriptors), [Logging framework](../06-lld-problems/05-logging-framework.md) (`Level` objects, formatter instances), [In-memory file system](../06-lld-problems/34-in-memory-file-system.md) (interned path segments).

## Pros / cons

| ✅ Pros | ❌ Cons |
|---|---|
| Dramatic memory savings with huge numbers of similar objects | Complexity: splitting state into intrinsic/extrinsic |
| Fewer allocations/GC → better cache locality | CPU cost to compute/pass extrinsic state, factory lookups |
| Identity comparison for equal flyweights (`is`) | **Immutability is mandatory** — mutation corrupts all sharers |
| Centralised creation (factory) | Debugging: identical objects across contexts; memory leaks if cache is unbounded |
| | Premature optimisation if instance counts are small |

## Pattern vs look-alike patterns

| Pattern | Difference |
|---|---|
| **[Singleton](../02-creational-patterns/01-singleton.md)** | Exactly **one** instance of a class; Flyweight has **one per distinct intrinsic key** (many shared instances) |
| **[Object Pool](../02-creational-patterns/06-object-pool-and-dependency-injection.md)** | Pool objects are **mutable, exclusively borrowed**, returned; Flyweights are **immutable and shared concurrently** |
| **Cache / memoisation** | Cache stores *results* for speed (can evict, may be mutable); Flyweight stores *shared state* for memory and is part of the object model |
| **[Prototype](../02-creational-patterns/05-prototype.md)** | Prototype makes independent *copies*; Flyweight avoids copies by sharing |
| **[Composite](03-composite.md)** | Composite trees often use flyweight leaves (glyphs in a document) |
| **[Factory Method](../02-creational-patterns/02-factory-method.md)** | The FlyweightFactory is a factory with a cache keyed by intrinsic state |
| **[Proxy](07-proxy.md)** | Proxy stands in for a single object; Flyweight shares one among many users |
| **[State](../04-behavioral-patterns/05-state.md)/[Strategy](../04-behavioral-patterns/03-strategy.md)** | State/Strategy objects without instance data are naturally flyweights — share one instance across contexts |

## Thread-safety notes
- **Immutable flyweights are inherently thread-safe** to share — the main reason immutability is a hard requirement.
- The **factory's cache** is the shared mutable structure: guard creation with a lock (double-checked as above), use `dict.setdefault`/`ConcurrentHashMap.computeIfAbsent`, or `functools.lru_cache`/`@cache` (thread-safe cache integrity; the function may run twice for a key under races, so make construction cheap/idempotent or lock).
- Extrinsic state must be **owned by the caller/context**; passing a mutable object as extrinsic state shared by threads reintroduces races.
- **Memory:** unbounded flyweight caches leak; use weak references (`weakref.WeakValueDictionary`) or bounded LRU for open-ended key spaces. `WeakValueDictionary` iteration/resizing under threads needs care.
- `__slots__` instances: no dynamic attributes → safer against accidental per-instance mutation.

## Interview Q&A

**1. What is Flyweight and what problem does it solve?**
It reduces memory by sharing identical, immutable parts of many objects through a factory, keeping per-instance variable data (extrinsic) outside the shared object.

**2. Intrinsic vs extrinsic state?**
Intrinsic: shared, immutable, context-independent (glyph shape, tree texture, piece type). Extrinsic: depends on context and passed in or stored in the context object (coordinates, colour override, owner).

**3. Why must flyweights be immutable?**
Many contexts share the same instance; a change by one is visible to all (and races across threads). Immutability makes sharing safe.

**4. Flyweight vs Singleton?**
Singleton: one instance per class. Flyweight: one instance per *distinct state key*; many instances exist overall, but no duplicates.

**5. Flyweight vs Object Pool?**
Pool: reusable, exclusively checked-out, mutable objects to save creation cost. Flyweight: concurrently shared immutable objects to save memory.

**6. Where in a chess game?**
Piece *types* (rook, knight) with movement rules and sprite are flyweights; each board square (or piece placement) stores position/colour/owner as extrinsic state. In practice, pieces are often enum-like singletons plus a board array.

**7. Does Python already use Flyweights?**
Yes — small int cache, string interning, `enum` members, the `re` cache, `bool`/`None`. You can adopt `__slots__` for lighter per-instance objects.

**8. When is Flyweight *not* worth it?**
When instance count is small, the shared part is tiny, or extrinsic state is large/expensive to compute. Measure first; premature optimisation adds complexity.

**9. How do you prevent unbounded growth of the flyweight pool?**
Bound the key space, use LRU/weak-value maps, or intern only values that repeat. Beware attacker-controlled keys (memory DoS).

**10. How does Flyweight pair with Composite?**
In a document tree, leaf nodes (characters) share glyph flyweights while composites (lines, paragraphs) hold references with extrinsic position/format data.

## Common mistakes
- ❌ Making flyweights mutable ("just one setter").
- ❌ Storing extrinsic state inside the shared object.
- ❌ Creating flyweights with `new` outside the factory (breaks sharing).
- ❌ Comparing with `==` semantics when you expect identity (or vice versa) — document it.
- ❌ Unbounded factory cache (memory leak).
- ❌ Applying it with only a handful of objects.
- ❌ Not handling concurrent factory access.

## Cheat sheet
- **Intent:** share immutable intrinsic state across many objects to save memory.
- **Split:** intrinsic (shared, frozen) vs extrinsic (passed in/context).
- **Parts:** Flyweight, FlyweightFactory (cache), Context.
- **Thread-safe because immutable;** protect the factory cache.
- **Python:** `sys.intern`, `__slots__`, frozen dataclasses, `lru_cache`, `WeakValueDictionary`.
- **Use when:** 10⁴–10⁶ similar objects, memory-bound.
- **Related:** [Singleton](../02-creational-patterns/01-singleton.md) · [Object pool](../02-creational-patterns/06-object-pool-and-dependency-injection.md) · [Prototype](../02-creational-patterns/05-prototype.md) · [Composite](03-composite.md) · [Proxy](07-proxy.md)
