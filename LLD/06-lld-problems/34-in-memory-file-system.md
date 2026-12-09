# Design an In-Memory File System (LLD)

> **Difficulty:** Medium · **Frequently reported at:** Amazon, Google, Microsoft, Dropbox, Databricks (LeetCode 588 "Design In-Memory File System" and the OOD variant are both common) · **Time budget:** 45 min
> **Patterns used:** [Composite](../03-structural-patterns/03-composite.md) · [Visitor](../04-behavioral-patterns/07-visitor.md) · [Facade](../03-structural-patterns/05-facade.md) · (alternatives: [Proxy](../03-structural-patterns/07-proxy.md) for access control, [Iterator](../04-behavioral-patterns/01-iterator.md) for traversal)
> **Roadmap topic mapped:** [Roadmap → LLD map](../07-topic-mapping/01-roadmap-to-lld-map.md) · **Related HLD:** [Dropbox / Google Drive](../../HLD/13-case-studies/17-dropbox-google-drive.md), [Object storage](../../HLD/13-case-studies/33-object-storage-s3.md)

## 1. Problem statement & clarifying questions

Design an in-memory, Unix-like file system with files and directories, **path resolution** (absolute/relative, `.`, `..`), basic commands (`mkdir`, `ls`, `read/write`, `mv`, `rm`, `chmod`), **permissions**, and tree-wide queries (**size**, **search**).

| Question | Why | Assumption |
|---|---|---|
| Symlinks / hard links? | Cycles, path semantics | Out of scope (discuss) |
| Permission model? | Security design | Unix owner/group/other with `rwx` bits; `root` bypasses |
| File content representation? | Memory & size | `str` content; size = UTF-8 bytes |
| Concurrent clients? | Locking | Yes — operations must be atomic |
| `mv` semantics? | Edge cases | Rename or move *into* a directory; cannot move a directory into itself |
| Persistence / disk blocks? | Scope | None — pure in-memory tree |
| Quotas, timestamps, journaling? | Scope | Out of scope |

## 2. Requirements

**Functional:** create directories (incl. `-p`), create/overwrite/append files, read, list, remove (recursive flag), move/rename, change mode, compute disk usage, find by name pattern/size, render a tree; every path may be absolute or relative to a working directory; `.`/`..`/repeated `/` are normalised.
**Non-functional:** path resolution `O(depth)`; `mv` of a subtree `O(1)`; atomic operations under concurrency; permission checks on every traversal and access; adding new tree-wide operations must not modify node classes.
**Out of scope:** symlinks, mounts, file descriptors, locks (flock), extended attributes, binary data, disk persistence.

## 3. Actors & use cases

**Actors:** User (owner/group/other), Root, Admin tools (du/find run with admin view).
**Use cases:** mkdir · write/append · read · ls · rm · mv · chmod · du · find · tree.

## 4. Core entities & relationships

```mermaid
classDiagram
    class FSNode {
        <<abstract>>
        +name +owner +group +mode
        +parent Directory
        +path
        +allows(user, perm) bool
        +size()* int
        +accept(visitor)*
    }
    class File { +content }
    class Directory {
        +children dict
        +add(node)
    }
    class NodeVisitor {
        <<interface>>
        +visit_file(f)*
        +visit_directory(d)*
    }
    class FileSystem {
        +mkdir() write() read() ls()
        +rm() mv() chmod()
        +du() find() tree()
        -resolve(user, path, cwd)
    }
    class User { +name +groups }
    FSNode <|-- File
    FSNode <|-- Directory
    Directory o-- FSNode : children
    NodeVisitor <|.. DiskUsageVisitor
    NodeVisitor <|.. FindVisitor
    NodeVisitor <|.. TreeVisitor
    FileSystem --> Directory : root
    FileSystem ..> NodeVisitor
    FileSystem ..> User
```

**SRP:** nodes hold structure and permissions; `FileSystem` implements operations and the lock; visitors implement read-only tree algorithms; `User` is just identity.

## 5. Design decisions & patterns

1. **Composite** ([Composite](../03-structural-patterns/03-composite.md)). `File` (leaf) and `Directory` (composite) share `FSNode`, so `size()` and `accept()` work uniformly: a directory's size is the sum over children, recursively. The caller never branches on file vs directory for those operations.
2. **Visitor for tree-wide operations** ([Visitor](../04-behavioral-patterns/07-visitor.md)). `du`, `find`, and `tree` are *algorithms over the structure*. Visitors add new ones (e.g. `ChecksumVisitor`, `ExtensionHistogramVisitor`) without touching `File`/`Directory`. Trade-off: adding a **new node type** (e.g. `Symlink`) forces every visitor to change — acceptable because node types are stable while operations grow. (The alternative `size()` as a polymorphic method is fine for a single operation; Visitor pays off at 3+.)
3. **Path resolution as one function.** `_resolve` walks components left to right: skip `""`/`.`, `..` goes to parent (root's parent is root), otherwise look up `children[name]`. It also enforces the **execute (search) bit on every directory traversed**, as Unix does. All commands share it, so normalisation and permission logic exist once. Complexity `O(depth)` with `O(1)` dict lookups.
4. **Unix-style permissions.** Node stores `(owner, group, mode)`. `allows()` selects owner/group/other bits (first match wins, like Unix) and tests `R/W/X` with `IntFlag`. Directory semantic: `r` = list, `w` = create/delete/rename entries, `x` = traverse. `root` bypasses. Rejected: ACL lists (more flexible, more code); mention as the extension.
5. **Parent pointers** give `path` generation, `..` resolution and `O(1)` `mv` (re-parent the subtree). They create an invariant to maintain: `child.parent is directory` iff `directory.children[child.name] is child`. `add`/`rm`/`mv` are the only places that touch it.
6. **Cycle prevention in `mv`:** walk up from the destination; if we meet the source, reject (`mv /a /a/b/c` would detach the tree).
7. **Facade** — `FileSystem` is the only public surface; clients never see `Directory.children`.
8. **Coarse `RLock`** around every operation — correct and simple; see §7 for finer options.

## 6. Implementation (Python)

```python
"""In-memory file system: Composite (nodes), Visitor (du/find/tree), path resolution, Unix-style permissions."""
from __future__ import annotations

import fnmatch
import threading
from abc import ABC, abstractmethod
from enum import IntFlag
from typing import Callable, Optional


class Perm(IntFlag):
    X = 1
    W = 2
    R = 4


class FsError(Exception): ...
class NotFoundError(FsError): ...
class ExistsError(FsError): ...
class NotADirectoryError_(FsError): ...
class IsADirectoryError_(FsError): ...
class PermissionDeniedError(FsError): ...


class User:
    def __init__(self, name: str, groups: set[str] | None = None) -> None:
        self.name, self.groups = name, groups or set()


ROOT = User("root")


# ------------------------------------------------------------ Composite
class FSNode(ABC):
    def __init__(self, name: str, owner: User, group: str, mode: int) -> None:
        self.name, self.owner, self.group, self.mode = name, owner.name, group, mode
        self.parent: Optional["Directory"] = None

    @property
    def path(self) -> str:
        return "/" if self.parent is None else (self.parent.path.rstrip("/") + "/" + self.name)

    def allows(self, user: User, perm: Perm) -> bool:  # owner bits, else group bits, else other bits; root bypasses
        if user.name == "root":
            return True
        shift = 6 if user.name == self.owner else 3 if self.group in user.groups else 0
        return bool(Perm((self.mode >> shift) & 7) & perm)

    @abstractmethod
    def size(self) -> int: ...

    @abstractmethod
    def accept(self, v: "NodeVisitor"): ...


class File(FSNode):
    def __init__(self, name, owner, group, mode=0o644, content: str = "") -> None:
        super().__init__(name, owner, group, mode)
        self.content = content

    def size(self) -> int:
        return len(self.content.encode())

    def accept(self, v):
        return v.visit_file(self)


class Directory(FSNode):
    def __init__(self, name, owner, group, mode=0o755) -> None:
        super().__init__(name, owner, group, mode)
        self.children: dict[str, FSNode] = {}

    def size(self) -> int:
        return sum(c.size() for c in self.children.values())

    def add(self, node: FSNode) -> None:
        node.parent = self
        self.children[node.name] = node

    def accept(self, v):
        return v.visit_directory(self)


# ------------------------------------------------------------ Visitor
class NodeVisitor(ABC):
    @abstractmethod
    def visit_file(self, f: File): ...
    @abstractmethod
    def visit_directory(self, d: Directory): ...


class DiskUsageVisitor(NodeVisitor):
    def __init__(self) -> None:
        self.total = self.files = self.dirs = 0

    def visit_file(self, f):
        self.total += f.size()
        self.files += 1

    def visit_directory(self, d):
        self.dirs += 1
        for c in d.children.values():
            c.accept(self)


class FindVisitor(NodeVisitor):
    def __init__(self, predicate: Callable[[FSNode], bool]) -> None:
        self.predicate, self.matches = predicate, []

    def visit_file(self, f):
        if self.predicate(f):
            self.matches.append(f.path)

    def visit_directory(self, d):
        if self.predicate(d):
            self.matches.append(d.path)
        for name in sorted(d.children):
            d.children[name].accept(self)


class TreeVisitor(NodeVisitor):
    def __init__(self) -> None:
        self.lines, self._depth = [], 0

    def visit_file(self, f):
        self.lines.append("  " * self._depth + f"{f.name} ({f.size()}B)")

    def visit_directory(self, d):
        self.lines.append("  " * self._depth + (d.name or "/") + "/")
        self._depth += 1
        for name in sorted(d.children):
            d.children[name].accept(self)
        self._depth -= 1


# ------------------------------------------------------------ file system
class FileSystem:
    def __init__(self) -> None:
        self.root = Directory("", ROOT, "root", 0o755)
        self._lock = threading.RLock()  # coarse lock: simple and correct; see notes for finer-grained options

    # --- path resolution
    def _resolve(self, user: User, path: str, cwd: str = "/") -> FSNode:
        if not path:
            raise NotFoundError("empty path")
        node: FSNode = self.root if path.startswith("/") else self._resolve(user, cwd)
        for part in path.split("/"):
            if part in ("", "."):
                continue
            if not isinstance(node, Directory):
                raise NotADirectoryError_(node.path)
            if not node.allows(user, Perm.X):  # need search (x) permission to traverse a directory
                raise PermissionDeniedError(f"traverse {node.path}")
            if part == "..":
                node = node.parent or node  # '/..' stays at '/'
            elif part in node.children:
                node = node.children[part]
            else:
                raise NotFoundError(f"{node.path.rstrip('/')}/{part}")
        return node

    def _parent_and_name(self, user: User, path: str, cwd: str) -> tuple[Directory, str]:
        head, _, name = path.rstrip("/").rpartition("/")
        if name in ("", ".", ".."):
            raise FsError(f"invalid name in {path!r}")
        parent = self._resolve(user, head or ("/" if path.startswith("/") else "."), cwd)
        if not isinstance(parent, Directory):
            raise NotADirectoryError_(parent.path)
        return parent, name

    # --- operations
    def mkdir(self, user: User, path: str, cwd: str = "/", parents: bool = False) -> Directory:
        with self._lock:
            if parents:
                node = self.root if path.startswith("/") else self._resolve(user, cwd)
                for part in filter(lambda p: p not in ("", "."), path.split("/")):
                    child = node.children.get(part) if part != ".." else node.parent
                    if child is None:
                        child = Directory(part, user, user.name)
                        self._require(user, node, Perm.W)
                        node.add(child)
                    node = child
                return node
            parent, name = self._parent_and_name(user, path, cwd)
            self._require(user, parent, Perm.W)
            if name in parent.children:
                raise ExistsError(path)
            d = Directory(name, user, user.name)
            parent.add(d)
            return d

    def write(self, user: User, path: str, text: str, cwd: str = "/", append: bool = False) -> File:
        with self._lock:
            parent, name = self._parent_and_name(user, path, cwd)
            existing = parent.children.get(name)
            if isinstance(existing, Directory):
                raise IsADirectoryError_(path)
            if existing is None:
                self._require(user, parent, Perm.W)
                existing = File(name, user, user.name)
                parent.add(existing)
            self._require(user, existing, Perm.W)
            existing.content = existing.content + text if append else text
            return existing

    def read(self, user: User, path: str, cwd: str = "/") -> str:
        with self._lock:
            node = self._resolve(user, path, cwd)
            if isinstance(node, Directory):
                raise IsADirectoryError_(path)
            self._require(user, node, Perm.R)
            return node.content

    def ls(self, user: User, path: str = ".", cwd: str = "/") -> list[str]:
        with self._lock:
            node = self._resolve(user, path, cwd)
            if not isinstance(node, Directory):
                return [node.name]
            self._require(user, node, Perm.R)
            return [n + "/" if isinstance(c, Directory) else n for n, c in sorted(node.children.items())]

    def rm(self, user: User, path: str, cwd: str = "/", recursive: bool = False) -> None:
        with self._lock:
            node = self._resolve(user, path, cwd)
            if node.parent is None:
                raise FsError("cannot remove /")
            self._require(user, node.parent, Perm.W)
            if isinstance(node, Directory) and node.children and not recursive:
                raise FsError(f"{path}: directory not empty")
            del node.parent.children[node.name]
            node.parent = None

    def mv(self, user: User, src: str, dst: str, cwd: str = "/") -> None:
        with self._lock:
            node = self._resolve(user, src, cwd)
            parent, name = self._parent_and_name(user, dst, cwd)
            target = parent.children.get(name)
            if isinstance(target, Directory):  # mv a /dir  => move *into* dir
                parent, name = target, node.name
            anc: Optional[FSNode] = parent
            while anc is not None:  # forbid moving a directory into itself
                if anc is node:
                    raise FsError("cannot move a directory into itself")
                anc = anc.parent
            self._require(user, node.parent, Perm.W)
            self._require(user, parent, Perm.W)
            if name in parent.children:
                raise ExistsError(name)
            del node.parent.children[node.name]
            node.name = name
            parent.add(node)  # O(1): re-parent the whole subtree

    def chmod(self, user: User, path: str, mode: int, cwd: str = "/") -> None:
        with self._lock:
            node = self._resolve(user, path, cwd)
            if user.name not in ("root", node.owner):
                raise PermissionDeniedError("only the owner can chmod")
            node.mode = mode

    def du(self, path: str = "/") -> DiskUsageVisitor:
        with self._lock:
            v = DiskUsageVisitor()
            self._resolve(ROOT, path).accept(v)
            return v

    def find(self, path: str, pattern: str = "*", min_size: int = 0) -> list[str]:
        with self._lock:
            v = FindVisitor(lambda n: fnmatch.fnmatch(n.name, pattern) and n.size() >= min_size and isinstance(n, File))
            self._resolve(ROOT, path).accept(v)
            return v.matches

    def tree(self, path: str = "/") -> str:
        with self._lock:
            v = TreeVisitor()
            self._resolve(ROOT, path).accept(v)
            return "\n".join(v.lines)

    @staticmethod
    def _require(user: User, node: FSNode, perm: Perm) -> None:
        if not node.allows(user, perm):
            raise PermissionDeniedError(f"{user.name}: need {perm.name} on {node.path or '/'}")


if __name__ == "__main__":
    fs = FileSystem()
    alice, bob = User("alice", {"staff"}), User("bob", {"staff"})
    fs.mkdir(ROOT, "/home")
    fs.chmod(ROOT, "/home", 0o777)
    fs.mkdir(alice, "/home/alice/docs/2026", parents=True)
    fs.write(alice, "/home/alice/docs/notes.txt", "hello world")
    fs.write(alice, "docs/2026/report.txt", "Q1 numbers" * 10, cwd="/home/alice")  # relative path
    fs.write(alice, "../docs/./2026/../../todo.md", "- buy milk", cwd="/home/alice/docs")  # . and .. normalised
    print("ls /home/alice:", fs.ls(alice, "/home/alice"))
    print("read via ..:", fs.read(alice, "../todo.md", cwd="/home/alice/docs"))
    print(fs.tree("/home"))

    for label, action in [
        ("bob writes into alice's dir", lambda: fs.write(bob, "/home/alice/x.txt", "hi")),
        ("bob reads todo.md (others have r--)", lambda: fs.read(bob, "/home/alice/todo.md")),
        ("path through a file", lambda: fs.read(alice, "/home/alice/todo.md/oops")),
        ("missing file", lambda: fs.read(alice, "/nope")),
        ("cat a directory", lambda: fs.read(alice, "/home/alice")),
    ]:
        try:
            print(f"{label}:", action())
        except FsError as e:
            print(f"{label}: {type(e).__name__}: {e}")

    fs.chmod(alice, "/home/alice/docs", 0o700)  # lock the directory down
    try:
        fs.read(bob, "/home/alice/docs/notes.txt")
    except FsError as e:
        print("after chmod 700 ->", type(e).__name__, e)

    du = fs.du("/home")
    print(f"du /home: {du.total} bytes in {du.files} files / {du.dirs} dirs")
    print("find *.txt:", fs.find("/", "*.txt"), "| find >=50B:", fs.find("/", "*", min_size=50))
    fs.mv(alice, "/home/alice/todo.md", "/home/alice/docs/2026")  # move into directory
    fs.mv(alice, "/home/alice/docs", "/home/alice/archive")  # rename directory (whole subtree)
    print("after mv:", fs.find("/", "*"))
    try:
        fs.mv(alice, "/home/alice", "/home/alice/archive/inside")
    except FsError as e:
        print("mv into itself:", e)
    try:
        fs.rm(alice, "/home/alice/archive")
    except FsError as e:
        print("rm non-recursive:", e)
    fs.rm(alice, "/home/alice/archive", recursive=True)
    print("after rm -r:", fs.ls(alice, "/home/alice"))

    fs.write(alice, "/home/alice/log.txt", "")
    ts = [threading.Thread(target=lambda: [fs.write(alice, "/home/alice/log.txt", "x", append=True) for _ in range(500)]) for _ in range(8)]
    [t.start() for t in ts]; [t.join() for t in ts]
    print("8 threads x 500 appends ->", len(fs.read(alice, "/home/alice/log.txt")), "chars (expected 4000)")
```

**Demo output (real run):**

```text
ls /home/alice: ['docs/', 'todo.md']
read via ..: - buy milk
home/
  alice/
    docs/
      2026/
        report.txt (100B)
      notes.txt (11B)
    todo.md (10B)
bob writes into alice's dir: PermissionDeniedError: bob: need W on /home/alice
bob reads todo.md (others have r--): - buy milk
path through a file: NotADirectoryError_: /home/alice/todo.md
missing file: NotFoundError: /nope
cat a directory: IsADirectoryError_: /home/alice
after chmod 700 -> PermissionDeniedError traverse /home/alice/docs
du /home: 121 bytes in 3 files / 4 dirs
find *.txt: ['/home/alice/docs/2026/report.txt', '/home/alice/docs/notes.txt'] | find >=50B: ['/home/alice/docs/2026/report.txt']
after mv: ['/home/alice/archive/2026/report.txt', '/home/alice/archive/2026/todo.md', '/home/alice/archive/notes.txt']
mv into itself: cannot move a directory into itself
rm non-recursive: /home/alice/archive: directory not empty
after rm -r: []
8 threads x 500 appends -> 4000 chars (expected 4000)
```

Reading it: relative paths with `.`/`..` normalise correctly; Bob can read alice's `todo.md` (others have `r--`) but not write into her directory (`w` missing); after `chmod 700` on `docs` Bob can't even **traverse** it; `du`/`find` use visitors; `mv` renames a whole subtree and refuses to move a directory into itself; 8 threads × 500 appends yield exactly 4000 characters.

## 7. Concurrency & consistency considerations

- **Why a lock at all?** `write(append=True)` is read-modify-write on `content`; `mv` touches two directories and a parent pointer; `mkdir -p` is check-then-create. Interleavings corrupt the tree or lose appends.
- **Coarse-grained (chosen):** one `RLock` → trivially correct, no deadlock; throughput serialised. Fine for an interview and for small in-process use.
- **Reader–writer lock:** `ls/read/du/find/tree` share; `mkdir/write/rm/mv/chmod` exclude (see [concurrency patterns](../05-concurrency/02-concurrency-patterns.md)). Python has no stdlib RW lock; build one with a condition variable.
- **Fine-grained:** per-directory locks with **lock coupling** (hand-over-hand while descending) and **ordered locking** (by path or node id) for `mv` between two directories to avoid AB/BA deadlock. Per-file locks for content.
- **Atomic replace for readers:** write new content to a temp object and swap the reference so readers never see partial writes (what real FSes approximate with rename).
- **Visitors under the lock** see a consistent snapshot; with fine-grained locking use copy-on-write snapshots or accept "weakly consistent" traversal like `find` on a live disk.
- **Persisting** this design would add a journal/WAL; see [object storage HLD](../../HLD/13-case-studies/33-object-storage-s3.md) and [Dropbox](../../HLD/13-case-studies/17-dropbox-google-drive.md) for the distributed metadata problem.

## 8. Extensibility — "what if the interviewer adds…"

| Follow-up | How the design absorbs it |
|---|---|
| **Symlinks** | `Symlink(FSNode)` with a target path; `_resolve` follows it with a hop limit (e.g. 40) to detect loops (`ELOOP`); visitors get `visit_symlink`. |
| **Hard links** | Multiple directory entries → same `File` object; need reference counts and a different parent model (inode abstraction separating names from data). |
| **Quotas / size limits** | `Directory`/user quota tracked on `write`; check before append; propagate size deltas up parent pointers in `O(depth)`. |
| **Timestamps (mtime/ctime)** | Fields on `FSNode` updated in the mutators; `FindVisitor` predicates can filter by time. |
| **Trash / undo** | `rm` → move to `/.trash` ([Command](../04-behavioral-patterns/04-command.md) + [Memento](../04-behavioral-patterns/09-memento.md) for undo, like the [text editor](35-text-editor-undo-redo.md)). |
| **Glob / regex search, content grep** | New visitor or predicate; no node changes. |
| **Large files / streaming** | Replace `content: str` with a chunk list or `Blob` strategy (in memory vs spill to disk). |
| **Watchers (inotify)** | [Observer](../04-behavioral-patterns/02-observer.md) on directories publishing create/modify/delete events. |
| **Distributed (Dropbox)** | Metadata service + block store; path → node id table sharded by user. |

## 9. Testing approach

| Test | Intent |
|---|---|
| `//a///b/./c/../d`, relative from cwd, `/..` at root | Path normalisation |
| `0o600` file unreadable by others; non-owner `chmod` rejected; root bypass | Permission model |
| Directory without `x` blocks traversal even if readable | Traversal semantics |
| `mv` into directory vs rename; `mv /a /a/b/x` rejected; old path gone | Tree invariants |
| `du` totals; `find` pattern; duplicate `mkdir` raises | Visitors & errors |
| Concurrent appends (in the demo) | Atomicity |

```python
import unittest

from file_system import (ROOT, ExistsError, FileSystem, FsError, NotFoundError, PermissionDeniedError, User)


class FsTests(unittest.TestCase):
    def setUp(self):
        self.fs = FileSystem()
        self.alice, self.bob = User("alice", {"staff"}), User("bob")
        self.fs.mkdir(ROOT, "/home"); self.fs.chmod(ROOT, "/home", 0o777)
        self.fs.mkdir(self.alice, "/home/alice/a/b", parents=True)

    def test_path_normalisation(self):
        self.fs.write(self.alice, "/home/alice/a/b/f.txt", "x")
        self.assertEqual(self.fs.read(self.alice, "../../a/./b/f.txt", cwd="/home/alice/a/b"), "x")
        self.assertEqual(self.fs.read(self.alice, "//home///alice/a/b/f.txt"), "x")
        self.assertEqual(self.fs.ls(self.alice, "/../.."), ["home/"])  # '..' at root stays at root

    def test_permissions(self):
        self.fs.write(self.alice, "/home/alice/s.txt", "secret")
        self.fs.chmod(self.alice, "/home/alice/s.txt", 0o600)
        with self.assertRaises(PermissionDeniedError):
            self.fs.read(self.bob, "/home/alice/s.txt")
        with self.assertRaises(PermissionDeniedError):
            self.fs.chmod(self.bob, "/home/alice/s.txt", 0o777)
        self.assertEqual(self.fs.read(ROOT, "/home/alice/s.txt"), "secret")  # root bypasses

    def test_directory_needs_execute_bit_to_traverse(self):
        self.fs.write(self.alice, "/home/alice/a/f", "1")
        self.fs.chmod(self.alice, "/home/alice/a", 0o644)  # r-- but no x
        with self.assertRaises(PermissionDeniedError):
            self.fs.read(self.bob, "/home/alice/a/f")

    def test_mv_semantics(self):
        with self.assertRaises(FsError):
            self.fs.mv(self.alice, "/home/alice", "/home/alice/a/b/x")  # into itself
        self.fs.write(self.alice, "/home/alice/f", "1"); self.fs.mkdir(self.alice, "/home/alice/d")
        self.fs.mv(self.alice, "/home/alice/f", "/home/alice/d")
        self.assertEqual(self.fs.read(self.alice, "/home/alice/d/f"), "1")
        with self.assertRaises(NotFoundError):
            self.fs.read(self.alice, "/home/alice/f")

    def test_du_find_and_duplicate_mkdir(self):
        self.fs.write(self.alice, "/home/alice/a/x.txt", "12345")
        self.fs.write(self.alice, "/home/alice/a/b/y.log", "123")
        self.assertEqual(self.fs.du("/home").total, 8)
        self.assertEqual(self.fs.find("/", "*.txt"), ["/home/alice/a/x.txt"])
        with self.assertRaises(ExistsError):
            self.fs.mkdir(self.alice, "/home/alice/a")


if __name__ == "__main__":
    unittest.main()
```

```text
Ran 5 tests in 0.000s
OK
```

## 10. Interview Q&A

**Q1. How do you resolve a path?** Split on `/`, start at root (absolute) or the working directory (relative), then for each component: ignore `""` and `.`, `..` → parent (root stays), else child lookup; fail with `NotFound`/`NotADirectory`. `O(depth)` time with hash-map children. Permission `x` checked per directory.

**Q2. Why Composite?** The tree has leaves and containers that clients should treat uniformly (`size`, `accept`). It removes `isinstance` ladders in client code and makes recursion natural. Downside: leaf types inherit/expose container-ish methods — here `FSNode` only declares what both support; `children`/`add` live only on `Directory`.

**Q3. Why Visitor and not methods on nodes?** Operations like `du`, `find`, `tree` vary independently of the node hierarchy. Visitor makes adding operations open (new class) at the cost of making new node types closed (all visitors change). Since the node set (file, dir, maybe symlink) is stable and operations proliferate, Visitor wins; for one or two operations plain polymorphic methods are simpler.

**Q4. Complexity of each operation?** `mkdir/read/write/rm(file)`: `O(depth)`; `ls`: `O(k log k)` (sort `k` entries); `mv`: `O(depth)` + `O(1)` re-parent; `rm -r`: `O(1)` to detach (GC frees), `O(subtree)` if you must release resources; `du/find/tree`: `O(N)` subtree; `cp -r`: `O(N)`.

**Q5. How do permissions work for directories?** `r` lists names, `w` allows creating/removing/renaming entries (even if you can't write the files), `x` allows traversal/lookup. Interviewers like candidates who know that deleting a file needs `w` on the **parent**, not on the file.

**Q6. How do you prevent `mv` from creating a cycle?** Before re-parenting, climb parents from the destination directory to the root; if any ancestor is the source node, reject. `O(depth)`.

**Q7. How do you make it thread-safe and fast?** Start with a coarse lock for correctness; then RW lock; then per-directory locks with lock-coupling and a global lock order for multi-directory ops (`mv`). Explain deadlock risk (two concurrent `mv a→b` and `mv b→a`).

**Q8. How would you implement symlinks without infinite loops?** Add a hop counter during resolution (limit ~40) and return `ELOOP`; `..` after a symlink is *physical* vs *logical* — define it. Visitors must not follow symlinks by default (otherwise cycles).

**Q9. How do you keep `size()` fast for huge trees?** Cache subtree sizes in directories and update deltas up the parent chain on writes (`O(depth)`), invalidating on `mv`/`rm`. Trade-off: write amplification vs read speed — same trade-off as quotas.

**Q10. How would this scale to a distributed file system?** Separate metadata (tree, permissions) from data blocks; shard metadata by path prefix or inode id with a consensus-backed leader; content-addressed chunk store. See [Dropbox / Drive](../../HLD/13-case-studies/17-dropbox-google-drive.md).

## 11. Common mistakes / red flags

- ❌ Modelling `File` and `Directory` as unrelated classes with `if isinstance` everywhere.
- ❌ Storing full path strings as keys (rename of a directory then costs `O(subtree)`).
- ❌ Hand-rolled string splitting that mishandles `//`, trailing `/`, `.` and `..` (and `..` above root).
- ❌ Checking permission on the target only, not on the traversed directories.
- ❌ Allowing `mv` of a directory into its own subtree; forgetting to update `parent`/`name`.
- ❌ Deleting a non-empty directory without a recursive flag.
- ❌ No concurrency story (lost appends, torn directory updates).
- ❌ Letting commands (`ls`, `mv`) own the path logic instead of a shared resolver.

## 12. Level calibration

| Level | Expected |
|---|---|
| **Mid** | `File`/`Directory` classes, children map, `mkdir`, `ls`, `read/write` with absolute paths, recursive size. |
| **Senior** | Composite + shared path resolver (relative, `.`/`..`), permissions incl. directory semantics, `mv`/`rm` edge cases, Visitor for operations, locking story, tests. |
| **Staff** | Inode abstraction (hard links, link counts), symlink loop handling, fine-grained locking/lock-ordering, size caching, journaling/persistence, watchers, and how it maps to distributed metadata services. |

---

**Sources / further reading (paraphrased):** [ashishps1/awesome-low-level-design](https://github.com/ashishps1/awesome-low-level-design) (file system problem), [donnemartin/system-design-primer](https://github.com/donnemartin/system-design-primer), POSIX semantics: [`path_resolution(7)`](https://man7.org/linux/man-pages/man7/path_resolution.7.html) and [`chmod(2)`](https://man7.org/linux/man-pages/man2/chmod.2.html).
