# Visitor Pattern

> **Category:** Behavioral · **Level:** Advanced · **Read time:** ~15 min
> **Prerequisites:** [Composite](../03-structural-patterns/03-composite.md), [Iterator](01-iterator.md), [SOLID](../01-foundations/04-solid-principles.md)

## 1. Intent

Represent an **operation to be performed on the elements of an object structure** as a separate object (the *visitor*), letting you add new operations **without changing the element classes**. It uses **double dispatch**: the operation executed depends on both the visitor type *and* the element type.

## 2. Problem it solves (the "before")

A file-system tree needs several operations: total size, listing, search, export to JSON, virus scan... Each is stuffed into the node classes, or into a client with `isinstance` ladders.

```python
class File:
    def __init__(self, name, size): self.name, self.size = name, size

class Folder:
    def __init__(self, name, children): self.name, self.children = name, children

def total_size(node):
    if isinstance(node, File):                 # type-switch in every operation
        return node.size
    elif isinstance(node, Folder):
        return sum(total_size(c) for c in node.children)
    raise TypeError(node)

def count_files(node):
    if isinstance(node, File): return 1
    elif isinstance(node, Folder): return sum(count_files(c) for c in node.children)
    raise TypeError(node)

if __name__ == "__main__":
    t = Folder("root", [File("a", 10), Folder("d", [File("b", 5)])])
    print(total_size(t), count_files(t))
```

**Pain:** every operation re-implements the traversal and the `isinstance` ladder; adding a new element type (`Symlink`) silently breaks all of them at runtime; adding operations to the node classes bloats them with unrelated concerns (SRP) and forces edits each time (OCP).

## 3. Structure

```mermaid
classDiagram
    class Visitor {
        <<interface>>
        +visit_file(f)
        +visit_folder(d)
    }
    class Node {
        <<interface>>
        +accept(v: Visitor)
    }
    class File { +accept(v) }
    class Folder { +accept(v) }
    class SizeVisitor
    class SearchVisitor
    class JsonExportVisitor
    Node <|.. File
    Node <|.. Folder
    Visitor <|.. SizeVisitor
    Visitor <|.. SearchVisitor
    Visitor <|.. JsonExportVisitor
    Folder o--> Node : children
```

```mermaid
sequenceDiagram
    participant C as Client
    participant F as Folder
    participant V as SizeVisitor
    participant L as File
    C->>F: accept(V)
    F->>V: visit_folder(F)
    V->>L: accept(V)
    L->>V: visit_file(L)
```

**Double dispatch:** first call `node.accept(v)` (dispatch on node type), which calls `v.visit_<Type>(node)` (dispatch on visitor type).

## 4. Implementation (after)

```python
from __future__ import annotations
from abc import ABC, abstractmethod
import json


class Visitor(ABC):
    @abstractmethod
    def visit_file(self, f: "File"): ...
    @abstractmethod
    def visit_folder(self, d: "Folder"): ...


class Node(ABC):
    name: str
    @abstractmethod
    def accept(self, v: Visitor): ...


class File(Node):
    def __init__(self, name: str, size: int): self.name, self.size = name, size
    def accept(self, v: Visitor): return v.visit_file(self)


class Folder(Node):
    def __init__(self, name: str, *children: Node):
        self.name, self.children = name, list(children)
    def accept(self, v: Visitor): return v.visit_folder(self)


# ---- Operations live in visitors; element classes never change again ----------
class SizeVisitor(Visitor):
    def visit_file(self, f): return f.size
    def visit_folder(self, d): return sum(c.accept(self) for c in d.children)


class SearchVisitor(Visitor):
    def __init__(self, suffix: str): self.suffix, self.hits = suffix, []
    def visit_file(self, f):
        if f.name.endswith(self.suffix): self.hits.append(f.name)
    def visit_folder(self, d):
        for c in d.children: c.accept(self)
        return self.hits


class JsonExportVisitor(Visitor):
    def visit_file(self, f): return {"file": f.name, "size": f.size}
    def visit_folder(self, d): return {"folder": d.name, "items": [c.accept(self) for c in d.children]}


# ---- Pythonic alternative: singledispatch (no accept() boilerplate) -------------
from functools import singledispatch

@singledispatch
def depth(node) -> int: raise TypeError(type(node))

@depth.register
def _(node: File) -> int: return 1

@depth.register
def _(node: Folder) -> int: return 1 + max((depth(c) for c in node.children), default=0)


if __name__ == "__main__":
    tree = Folder("root",
                  File("a.txt", 10),
                  Folder("docs", File("b.md", 5), File("c.txt", 7)))
    print("size   :", tree.accept(SizeVisitor()))
    print("search :", tree.accept(SearchVisitor(".txt")))
    print("json   :", json.dumps(tree.accept(JsonExportVisitor())))
    print("depth  :", depth(tree))
```

**Design notes**

- **The trade-off axis:** Visitor makes *adding operations* easy and *adding element types* hard (every visitor must add `visit_new_type`). If element types change often, don't use it; if operations change often and the type set is stable (AST nodes, file system, tax rules per item type), it fits.
- Traversal can live in the visitor (above), in the element (`accept` iterates children) or in an external [Iterator](01-iterator.md). State (running total) lives in the visitor; one visitor instance per traversal unless it is stateless.
- Python alternatives: `functools.singledispatch` (shown), `match` statements on dataclasses, or `getattr(self, f"visit_{type(node).__name__}")` (reflective visitor; fewer interfaces but no compile-time check; used by `ast.NodeVisitor`).
- Return values: let `visit_*` return results (generic `Visitor[R]`) so you avoid mutable accumulators.

## 5. Real-world usage

| Where | Detail |
|---|---|
| Python | `ast.NodeVisitor` / `NodeTransformer`, `pathlib`-style tree walks, `functools.singledispatch` |
| Java | `javax.lang.model.element.ElementVisitor`, `FileVisitor` + `Files.walkFileTree`, ANTLR parse-tree visitors, `java.nio.file.SimpleFileVisitor` |
| Compilers | Type-checking, code-gen, optimisation passes over an AST (see [Interpreter](11-interpreter-and-null-object.md)) |
| Business | Tax/discount calculation per product type, report exporters over a document model, serialisation visitors |

**LLD interview problems that use it:** [Online Shopping Cart](../06-lld-problems/29-online-shopping-cart.md) (apply tax/discount per item type via visitor), [In-Memory File System](../06-lld-problems/34-in-memory-file-system.md) (size, find, du, export), [Text Editor](../06-lld-problems/35-text-editor-undo-redo.md) (render/export document nodes).

## 6. Pros and cons

| ✅ Pros | ❌ Cons |
|---|---|
| New operations without touching element classes (OCP) | Adding a new element type forces changes to **all** visitors |
| Related operation logic is in one class (SRP) | Elements must expose enough internals for visitors (encapsulation pressure) |
| Visitors can accumulate state across a traversal | Double dispatch is hard to read for newcomers |
| Works across unrelated classes in a hierarchy | Boilerplate `accept` in every element (unless using dispatch libs) |

## 7. Pattern vs look-alike

| | Visitor | Iterator | Strategy | Composite |
|---|---|---|---|---|
| Purpose | New **operation per type** over a structure | **Traverse** a structure | Swap an **algorithm** | **Structure** for part-whole trees |
| Type-aware? | Yes (one method per element type) | No | No | n/a |
| Often used with | Composite + Iterator | Composite | Context | Visitor / Iterator |

Visitor is "Strategy that switches on element type", and it needs a stable element hierarchy. If operations are *few* and types *many*, put the method on the elements (polymorphism) instead. See [Composite](../03-structural-patterns/03-composite.md) and the [cheat sheet](12-pattern-selection-cheatsheet.md).

## 8. Interview Q&A

1. **What is Visitor and what problem does it solve?** — Lets you add operations over a class hierarchy without modifying it, using double dispatch to pick behaviour by element type.
2. **Explain double dispatch.** — `element.accept(visitor)` selects by element's runtime class, which calls `visitor.visit_X(self)` selecting by visitor class; single-dispatch languages need this two-step to emulate multimethods.
3. **When should you not use Visitor?** — When element types change often (each new type forces edits in all visitors) or the hierarchy is small and unstable.
4. **Visitor vs polymorphic methods on the elements?** — Methods on elements: easy to add types, hard to add operations. Visitor: the inverse (the *expression problem*).
5. **How do you handle traversal?** — In the visitor, in the composite's `accept`, or an external iterator; choose by who needs to control order/pruning.
6. **How does Python avoid the boilerplate?** — `singledispatch`, `match`, or reflective dispatch like `ast.NodeVisitor`.
7. **What does the visitor return?** — Either accumulate in fields or return values through generic `Visitor[R]`; prefer returns for purity.
8. **How would you use it in a shopping cart?** — `TaxVisitor` with `visit_grocery`, `visit_electronics`, `visit_book`; adding a "coupon" operation = new visitor, no change to item classes ([problem 29](../06-lld-problems/29-online-shopping-cart.md)).
9. **How to implement `du`/`find` in a file system?** — SizeVisitor aggregates, FindVisitor collects matches with pruning; see [problem 34](../06-lld-problems/34-in-memory-file-system.md).
10. **Thread-safety?** — Stateful visitors are not shareable; create one per traversal; ensure the structure isn't mutated during the visit.

**Interviewer's lens:** can you state the expression-problem trade-off and say "I would *not* use Visitor here because types churn", not merely recite UML?

## 9. Common mistakes

- Adding Visitor to a hierarchy that keeps gaining new subclasses.
- Making `accept` call the wrong `visit` method (copy/paste) so dispatch silently misroutes.
- Sharing a stateful visitor across traversals/threads.
- Breaking encapsulation by making every field public just for visitors.
- Using `isinstance` inside a visitor (defeats the pattern).

## 10. Cheat sheet

- Visitor = operation-as-object over a stable class hierarchy.
- `accept(v)` → `v.visit_X(self)` = **double dispatch**.
- Easy: new operations. Hard: new element types.
- Python: `singledispatch` / `ast.NodeVisitor` reduce boilerplate.
- Pair with [Composite](../03-structural-patterns/03-composite.md) + [Iterator](01-iterator.md).
- Next: [Mediator](08-mediator.md) · [Selection cheat sheet](12-pattern-selection-cheatsheet.md).
