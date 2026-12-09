# Composite Pattern

> **Category:** Structural · **Level:** Intermediate · **Read time:** ~14 min
> **Prerequisites:** [Class relationships (composition)](../01-foundations/03-class-relationships.md), [OOP fundamentals (polymorphism)](../01-foundations/02-oop-fundamentals.md)

## Intent
Compose objects into **tree structures** to represent part-whole hierarchies, and let clients treat **individual objects (leaves) and compositions (nodes) uniformly** through a common interface.

## Problem it solves
File systems, org charts, UI widget trees, menus, expression trees, bills of materials: containers hold other containers *and* simple items. Without a uniform interface, client code needs `isinstance` checks and recursion everywhere to compute things like "total size" or "total price".

**Before** — clients distinguish files from folders and re-implement the traversal each time:

```python
class File:
    def __init__(self, name, size): self.name, self.size = name, size


class Folder:
    def __init__(self, name): self.name, self.children = name, []


def total_size(node) -> int:
    # ❌ type switch + recursion hand-written in every operation
    if isinstance(node, File):
        return node.size
    return sum(total_size(c) for c in node.children)


def print_tree(node, indent=0):
    if isinstance(node, File):                       # ❌ again
        print(" " * indent + f"{node.name} ({node.size})")
    else:
        print(" " * indent + node.name + "/")
        for c in node.children:
            print_tree(c, indent + 2)


if __name__ == "__main__":
    root = Folder("root")
    docs = Folder("docs"); docs.children += [File("a.txt", 10), File("b.txt", 20)]
    root.children += [docs, File("c.bin", 100)]
    print(total_size(root))
    print_tree(root)
    # New node type (Symlink) => edit every function with isinstance ladders
```

**Pain:** `isinstance` ladders, duplicated traversal, adding node types or operations touches many functions.

## Structure

```mermaid
classDiagram
    class Component {
        <<abstract>>
        +name: str
        +size() int
        +render(indent) str
    }
    class Leaf {
        +size() int
        +render(indent) str
    }
    class Composite {
        -children: List~Component~
        +add(c: Component)
        +remove(c: Component)
        +size() int
        +render(indent) str
    }
    class Client
    Component <|-- Leaf
    Component <|-- Composite
    Composite o-- Component : children (0..*)
    Client --> Component
```

- **Component** declares the common operations (and optionally child-management).
- **Leaf** has no children; does the real work.
- **Composite** stores children and **delegates** to them, aggregating results.
- *Transparency vs safety:* putting `add/remove` on `Component` (**transparent**, uniform but leaves throw `NotSupported`) vs only on `Composite` (**safe**, clients must know the type). Choose per context; interviews usually accept the safe version with a note.

## Implementation
A file-system tree with size, search and rendering (recursion lives in the composite), plus a second domain — **menu pricing / bundles** — and an **iterator** for traversal so clients don't recurse manually.

```python
from __future__ import annotations
from abc import ABC, abstractmethod
from typing import Iterator


# ====================== Example 1: file system ===============================
class FsNode(ABC):                                    # Component
    def __init__(self, name: str):
        self.name = name
        self.parent: Folder | None = None

    @abstractmethod
    def size(self) -> int: ...

    @abstractmethod
    def render(self, indent: int = 0) -> str: ...

    def path(self) -> str:
        return (self.parent.path() if self.parent else "") + "/" + self.name

    def walk(self) -> Iterator[FsNode]:               # uniform traversal
        yield self


class File(FsNode):                                   # Leaf
    def __init__(self, name: str, size: int):
        super().__init__(name)
        self._size = size

    def size(self) -> int:
        return self._size

    def render(self, indent=0) -> str:
        return " " * indent + f"{self.name} ({self._size}B)"


class Folder(FsNode):                                 # Composite
    def __init__(self, name: str):
        super().__init__(name)
        self._children: list[FsNode] = []

    def add(self, *nodes: FsNode) -> Folder:
        for n in nodes:
            n.parent = self
            self._children.append(n)
        return self

    def remove(self, node: FsNode) -> None:
        self._children.remove(node)
        node.parent = None

    def size(self) -> int:                            # delegates + aggregates
        return sum(c.size() for c in self._children)

    def render(self, indent=0) -> str:
        lines = [" " * indent + f"{self.name}/ ({self.size()}B)"]
        lines += [c.render(indent + 2) for c in self._children]
        return "\n".join(lines)

    def walk(self) -> Iterator[FsNode]:
        yield self
        for c in self._children:
            yield from c.walk()

    def find(self, pred) -> list[FsNode]:
        return [n for n in self.walk() if pred(n)]


# ================= Example 2: product bundles (price) ========================
class Sellable(ABC):
    @abstractmethod
    def price(self) -> float: ...


class Item(Sellable):
    def __init__(self, name, price): self.name, self._price = name, price
    def price(self): return self._price


class Bundle(Sellable):
    def __init__(self, name, items: list[Sellable], discount: float = 0.0):
        self.name, self.items, self.discount = name, items, discount

    def price(self):
        return round(sum(i.price() for i in self.items) * (1 - self.discount), 2)


if __name__ == "__main__":
    root = Folder("root")
    docs = Folder("docs").add(File("a.txt", 10), File("b.txt", 20))
    img = Folder("img").add(File("x.png", 500))
    root.add(docs, img, File("c.bin", 100))
    docs.add(Folder("old").add(File("z.txt", 5)))

    print(root.render())
    print("total:", root.size(), "| docs:", docs.size())
    print("big files:", [n.path() for n in root.find(lambda n: isinstance(n, File) and n.size() >= 100)])
    print("count nodes:", sum(1 for _ in root.walk()))

    combo = Bundle("combo", [Item("burger", 120), Item("fries", 60),
                             Bundle("drinks", [Item("cola", 40), Item("shake", 90)], 0.1)], 0.05)
    print("combo price:", combo.price())               # bundles nest arbitrarily
```

Operations (`size`, `render`, `find`) work on *any* node without `isinstance`; adding `Symlink(FsNode)` requires implementing the abstract methods once — existing client code is untouched. For **new operations** across a fixed tree structure consider the [Visitor](../04-behavioral-patterns/07-visitor.md).

## Real-world usage
- **Python/GUI:** `tkinter` widget tree (`Frame` containing `Button`s), `xml.etree.ElementTree` (`Element` is a node with children), `ast` nodes, `pathlib` (conceptually), `unittest.TestSuite` (a suite contains tests or other suites; `run()` works on both), Django **form/field**, template **node lists** and Django `Q` objects (`Q(a) & (Q(b) | Q(c))` builds a composite expression tree).
- **Java:** AWT/Swing `Container` + `Component`, JavaFX `Node`/`Parent`, DOM `Node`, JUnit `TestSuite`, Jackson `JsonNode`, `java.nio.file` conceptual file tree, Spring Security's composite `AuthenticationProvider` (`ProviderManager`), `CompositeMessageConverter`.
- **Web/UI:** React/HTML component trees; CSS rule nesting; game scene graphs.
- **Interview problems:** [In-memory file system](../06-lld-problems/34-in-memory-file-system.md) (the canonical Composite problem), [Task management system](../06-lld-problems/07-task-management-system.md) (task → subtasks), [Online shopping cart](../06-lld-problems/29-online-shopping-cart.md) (bundles/categories), [Social network](../06-lld-problems/32-social-network.md) (threaded comments), [Stack Overflow](../06-lld-problems/08-stack-overflow.md) (comments on comments), [Food delivery](../06-lld-problems/28-food-delivery.md) (menu → sections → items), [Hotel management](../06-lld-problems/20-hotel-management.md) (hotel → floor → room), [Chess game](../06-lld-problems/25-chess-game.md) (rarely), [Text editor](../06-lld-problems/35-text-editor-undo-redo.md) (document → paragraph → character), [Call center](../06-lld-problems/11-call-center.md) (escalation hierarchy).

## Pros / cons

| ✅ Pros | ❌ Cons |
|---|---|
| Uniform treatment of parts and wholes — less `isinstance` | Common interface can be *too general*; hard to restrict composition (e.g., "folders only contain files of type X") |
| Easy to add new node types (OCP) | Transparent-style interfaces force leaves to implement meaningless `add/remove` |
| Recursion encapsulated in the composite | Deep trees: recursion limits, performance (cache aggregates) |
| Natural fit for hierarchical domain models | Parent pointers + shared children → consistency/cycle bugs |
| Clients simple: call one method on the root | Operations spanning the whole tree are hard to add without Visitor |

## Pattern vs look-alike patterns

| Pattern | Difference |
|---|---|
| **[Decorator](04-decorator.md)** | Same recursive composition shape but **one** child; adds responsibilities. Composite has **many** children and *aggregates* results (a decorator could be seen as a degenerate composite with one component) |
| **[Visitor](../04-behavioral-patterns/07-visitor.md)** | Adds new operations over a Composite structure without modifying nodes |
| **[Iterator](../04-behavioral-patterns/01-iterator.md)** | Traverses composite structures (`walk()` above) |
| **[Chain of Responsibility](../04-behavioral-patterns/10-chain-of-responsibility.md)** | Often implemented through parent links in a composite (events bubbling up the tree) |
| **[Flyweight](06-flyweight.md)** | Used to share leaf nodes in huge composites (glyphs in a document) |
| **[Builder](../02-creational-patterns/04-builder.md)** | Assembles composite trees step-by-step (HTML/DOM, AST) |
| **[Interpreter](../04-behavioral-patterns/11-interpreter-and-null-object.md)** | Expression ASTs *are* composites (terminal vs non-terminal expressions) |

## Thread-safety notes
- Trees are **mutable shared structures**: concurrent `add/remove` while another thread is traversing → `RuntimeError`/inconsistent sums. Options: a **read-write lock** at root, **copy-on-write** children lists (iterate over a snapshot), or **immutable/persistent trees** (structural sharing; updates return a new root).
- **Cached aggregates** (`size`) must be invalidated up the parent chain on mutation — a classic race/consistency hotspot. Prefer computing on demand or locking the path to root (take locks root→leaf in a fixed order to avoid deadlock).
- **Moving a node** between parents is two operations (remove + add) — do it under a lock to avoid a window where the node is in two parents or none.
- **Cycles** (adding an ancestor as its own descendant) cause infinite recursion — validate on `add`.
- In an in-memory file system interview: say "a coarse tree lock first; fine-grained per-directory locks if asked".

## Interview Q&A

**1. What is the Composite pattern?**
A tree of objects where leaves and composites implement the same interface, so clients treat single items and groups identically, and operations recurse through the structure.

**2. Where have you seen it?**
File systems, GUI widget hierarchies, org charts, menus, DOM, expression trees, shopping bundles, JUnit suites.

**3. Transparent vs safe composite?**
Transparent: `add/remove` declared on Component — uniformity, but leaves must reject them. Safe: only on Composite — type safety, but clients must know which they hold. Pick based on whether clients ever need to manipulate children generically.

**4. How do you compute the size of a folder?**
Folder's `size()` sums its children's `size()` (leaves return their own). Recursion lives in the composite; clients just call `root.size()`. For large trees, cache with invalidation or compute incrementally.

**5. How would you prevent cycles?**
On `add(node)`, walk up from `self` through parents to ensure `node` isn't an ancestor (or self). Throw if so.

**6. How do you add a new operation (e.g., export to JSON) without editing all nodes?**
Visitor pattern: nodes implement `accept(visitor)`; new operations are new visitors. Or add an abstract method on Component if operations are few and stable.

**7. Composite vs Decorator?**
Both rely on recursive composition with a shared interface. Decorator wraps *one* component to enhance behaviour; Composite holds *many* to represent part-whole hierarchies and aggregate.

**8. How do you make traversal clean?**
Provide an iterator/generator (`walk()`), or `accept(visitor)`. Avoid exposing child lists; return read-only views.

**9. Model "task with subtasks": what is leaf/composite?**
`Task` is the component with `progress()`; `SimpleTask` leaf returns done/not; `TaskGroup` composite averages/sums children. Both can be assigned, prioritised, and due-dated uniformly.

**10. What are the performance concerns?**
Recursion depth (Python's default ~1000 — use iteration for deep trees), repeated aggregate computation (cache + invalidate), large fan-out memory (use [Flyweight](06-flyweight.md) for shared leaf state).

## Common mistakes
- ❌ `isinstance` checks in client code (defeats uniformity).
- ❌ Exposing the mutable child list.
- ❌ Forgetting `parent` pointer maintenance when moving/removing.
- ❌ Allowing cycles; unbounded recursion.
- ❌ Putting domain restrictions (e.g., files can't contain files) only in documentation — enforce in `Composite.add`/types.
- ❌ Caching aggregates without invalidation.
- ❌ Using Composite where the data is flat (YAGNI).

## Cheat sheet
- **Intent:** part-whole trees treated uniformly via one interface.
- **Roles:** Component, Leaf, Composite (holds children, delegates & aggregates).
- **Operations recurse in composite;** clients never `isinstance`.
- **Mind:** parent links, cycles, cache invalidation, concurrent mutation.
- **New operations:** [Visitor](../04-behavioral-patterns/07-visitor.md); **traversal:** [Iterator](../04-behavioral-patterns/01-iterator.md).
- **Canonical problem:** [In-memory file system](../06-lld-problems/34-in-memory-file-system.md).
- **Related:** [Decorator](04-decorator.md) · [Flyweight](06-flyweight.md) · [Builder](../02-creational-patterns/04-builder.md) · [Facade](05-facade.md)
