# Iterator Pattern

> **Category:** Behavioral · **Level:** Beginner · **Read time:** ~12 min
> **Prerequisites:** [OOP fundamentals](../01-foundations/02-oop-fundamentals.md), [Composite](../03-structural-patterns/03-composite.md) (iterating trees)

## 1. Intent

Provide a way to access the elements of an aggregate **sequentially without exposing its underlying representation**. The client asks the collection for an *iterator* and calls `next()`; it never learns whether the data lives in an array, a linked list, a tree, a database cursor or a network stream.

## 2. Problem it solves (the "before")

A `Playlist` stores songs in a list. Every caller reaches into the internals. When the storage changes (say to a linked structure so that "shuffle" and "insert in the middle" get cheaper) every caller breaks.

```python
class Playlist:
    def __init__(self):
        self.songs = []            # internal detail leaked as a public attribute

class Player:
    def play_all(self, playlist):
        i = 0
        while i < len(playlist.songs):          # client knows it's a list
            print("playing", playlist.songs[i])
            i += 1

class ShuffledPlayer:
    def play_all(self, playlist):
        import random
        order = list(range(len(playlist.songs)))  # duplicated traversal logic
        random.shuffle(order)
        for idx in order:
            print("playing", playlist.songs[idx])

if __name__ == "__main__":
    p = Playlist(); p.songs += ["a", "b", "c"]
    Player().play_all(p)
```

**Pain:** traversal logic is duplicated in every client, clients are coupled to the storage type, two traversals at once (e.g. a UI preview and the player) need manual index bookkeeping, and you cannot add a new traversal order (reverse, shuffle, skip-explicit) without touching the collection.

## 3. Structure

```mermaid
classDiagram
    class Iterable {
        <<interface>>
        +__iter__() Iterator
    }
    class Iterator {
        <<interface>>
        +__next__() T
    }
    class Playlist {
        -_songs: list
        +__iter__() Iterator
        +reversed() Iterator
        +shuffled(seed) Iterator
    }
    class ReverseIterator {
        -_items
        -_pos
        +__next__() T
    }
    class ShuffleIterator {
        -_order
        +__next__() T
    }
    Iterable <|.. Playlist
    Iterator <|.. ReverseIterator
    Iterator <|.. ShuffleIterator
    Playlist ..> ReverseIterator : creates
    Playlist ..> ShuffleIterator : creates
```

Participants: **Iterator** (traversal contract), **ConcreteIterator** (holds the cursor), **Aggregate/Iterable** (factory for iterators), **Client** (depends only on the two interfaces).

## 4. Implementation (after)

Python bakes the pattern into the language: any object with `__iter__` returning an object with `__next__` is iterable, and generators are "free" iterators. Below: explicit iterator classes (what interviewers expect to *see*), a generator version, and a tree iterator that hides recursion.

```python
from __future__ import annotations
import random
from collections import deque
from typing import Iterator, Iterable, Generic, TypeVar

T = TypeVar("T")


class ReverseIterator(Generic[T]):
    """Explicit iterator object: owns its own cursor, so many can run at once."""
    def __init__(self, items: list[T]):
        self._items = items
        self._pos = len(items)

    def __iter__(self):
        return self

    def __next__(self) -> T:
        if self._pos == 0:
            raise StopIteration
        self._pos -= 1
        return self._items[self._pos]


class Playlist(Iterable[str]):
    def __init__(self, *songs: str):
        self._songs = list(songs)      # representation is now private

    def add(self, song: str) -> None:
        self._songs.append(song)

    def __iter__(self) -> Iterator[str]:          # default order: generator
        yield from self._songs

    def reversed(self) -> Iterator[str]:          # explicit iterator class
        return ReverseIterator(self._songs)

    def shuffled(self, seed: int = 0) -> Iterator[str]:   # another strategy
        order = self._songs[:]
        random.Random(seed).shuffle(order)
        return iter(order)


# ---- Iterating a Composite (tree) hides recursion from the client -------------
class Node:
    def __init__(self, name: str, *children: "Node"):
        self.name, self.children = name, list(children)

    def dfs(self) -> Iterator["Node"]:
        yield self
        for c in self.children:
            yield from c.dfs()

    def bfs(self) -> Iterator["Node"]:
        q = deque([self])
        while q:
            n = q.popleft()
            yield n
            q.extend(n.children)


if __name__ == "__main__":
    pl = Playlist("intro", "verse", "chorus", "outro")
    print("forward :", list(pl))
    print("reverse :", list(pl.reversed()))
    print("shuffle :", list(pl.shuffled(seed=1)))

    # two independent cursors on the same collection
    a, b = iter(pl), iter(pl)
    print("a:", next(a), "| b:", next(b), next(b), "| a:", next(a))

    tree = Node("root", Node("a", Node("a1"), Node("a2")), Node("b"))
    print("dfs:", [n.name for n in tree.dfs()])
    print("bfs:", [n.name for n in tree.bfs()])
```

**Design notes**

- The iterator holds *traversal state*; the collection holds *data*. That split is what allows concurrent traversals.
- Prefer generators (`yield`) in Python; write an explicit class only when you need extra methods (`peek()`, `has_next()`, `remove()`) or are demonstrating the pattern in an interview.
- **External iterator** (client pulls with `next`) vs **internal iterator** (collection pushes via `for_each(callback)`). Python's `for` loop and Java's `Iterator` are external; Java streams / `list.forEach` are internal.

## 5. Real-world usage

| Where | Detail |
|---|---|
| Python | `iter()/next()`, generators, `itertools`, file objects, `dict.items()`, `os.scandir` |
| Java | `java.util.Iterator`, `Iterable` in enhanced `for`, `ListIterator`, fail-fast `ConcurrentModificationException` via `modCount` |
| DB drivers | Cursors (`cursor.fetchmany`), paginated APIs wrapped as lazy iterators |
| Frameworks | Django `QuerySet` lazy iteration, Spring Data `Page`/`Slice`, Kafka consumer poll loop |

**LLD interview problems that use it:** [Deck of Cards / Blackjack](../06-lld-problems/09-deck-of-cards-blackjack.md) (deal from a deck), [Hash Map](../06-lld-problems/12-hash-map.md) (iterate keys/values/items), [Music Streaming](../06-lld-problems/31-music-streaming.md) (playlist order: sequential/shuffle/repeat), [Social Network](../06-lld-problems/32-social-network.md) (feed pagination), [In-Memory File System](../06-lld-problems/34-in-memory-file-system.md) (walk a directory tree).

## 6. Pros and cons

| ✅ Pros | ❌ Cons |
|---|---|
| Hides representation; storage can change freely | Overkill for a simple array in a single-use loop |
| Multiple simultaneous, independent traversals | Iterator can be invalidated if the collection mutates (fail-fast vs undefined behaviour) |
| SRP: traversal separated from the collection | Slightly slower than index-based access for plain arrays |
| Lazy evaluation: infinite or huge sequences are fine | Iterators are usually single-pass; re-iteration needs a new iterator |

## 7. Pattern vs look-alike

| | Iterator | Visitor | Composite |
|---|---|---|---|
| Question answered | *How do I walk the elements?* | *What do I do to each element type?* | *How do I treat tree and leaf uniformly?* |
| Knows element types? | No | Yes (double dispatch) | Via common interface |
| Combine? | Iterate a Composite, apply a Visitor to each item. | | |

- **Iterator vs Generator:** a generator *is* an iterator written as a function; the pattern is the contract, the generator is a syntactic shortcut.
- **Iterator vs Stream/Observable:** pull (iterator) vs push (observer); see [Observer](02-observer.md).

## 8. Interview Q&A

1. **What is the Iterator pattern and why use it?** — Sequential access to an aggregate without exposing its internals; decouples algorithms from containers, supports multiple traversals and lazy sequences.
2. **How does Python implement it?** — The iterator protocol: `__iter__` returns an iterator; `__next__` returns the next item or raises `StopIteration`. Generators implement the protocol automatically.
3. **Iterable vs Iterator?** — Iterable produces iterators (`__iter__`); iterator is the stateful cursor (`__next__`). An iterator is usually also iterable (returns itself) so it works in `for`.
4. **What happens if the collection is modified during iteration?** — Python lists tolerate it but skip/repeat items; dicts raise `RuntimeError`; Java throws `ConcurrentModificationException` (fail-fast) unless using `CopyOnWriteArrayList`/concurrent collections (weakly consistent). Fixes: iterate a snapshot, collect changes then apply, or use the iterator's own `remove()`.
5. **How would you iterate a tree without recursion?** — Explicit stack for DFS or a queue for BFS inside the iterator (see `bfs` above); gives O(h)/O(w) memory and avoids recursion-depth limits.
6. **Is `for i in range(len(x))` an Iterator pattern?** — No; it exposes indexing. Using `for item in x` does.
7. **How do you make an iterator thread-safe?** — Don't share one iterator across threads; give each thread its own, or guard `__next__` with a lock, or hand out chunks from a locked queue.
8. **Internal vs external iterator trade-off?** — External gives the client control (pause, early exit, zip two iterators); internal is simpler and lets the collection optimise (parallel streams) but is less flexible.
9. **Where would you use it in a Parking Lot design?** — `ParkingFloor.available_spots(type)` returns a lazy iterator, so the allocation strategy can stop at the first match without building a list.
10. **Complexity?** — `next()` is typically O(1) amortised; tree iterators O(1) amortised per node with O(h) extra space.

**Interviewer's lens:** can you spot when exposing internals leaks (`playlist.songs[i]`), and do you know the language-native idiom rather than reinventing a Java-style `hasNext()` class unnecessarily?

## 9. Common mistakes

- Returning the internal list (`return self._items`) instead of an iterator, so callers can mutate it.
- Putting the cursor on the collection (`self._pos`), which breaks concurrent traversals.
- Forgetting `StopIteration` semantics or swallowing it inside a generator (PEP 479 converts it to `RuntimeError`).
- Eagerly building giant lists when a generator would do.
- Iterating while mutating without a snapshot.

## 10. Cheat sheet

- **Iterable** makes iterators; **iterator** holds the cursor.
- Iterator = traversal state outside the collection ⇒ many walks at once.
- Python: `__iter__` + `__next__`, or just `yield`.
- Trees: hide DFS/BFS behind `__iter__`; pair with [Composite](../03-structural-patterns/03-composite.md).
- Mutation during iteration = bug; snapshot or fail fast.
- Next: [Observer](02-observer.md) · Selection guide: [cheat sheet](12-pattern-selection-cheatsheet.md).
