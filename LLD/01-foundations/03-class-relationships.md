# Class Relationships: Association, Aggregation, Composition, Dependency, Inheritance

> **Roadmap node(s):** Object relationships (LLD foundation) · **Level:** Beginner · **Read time:** ~20 min
> **Prerequisites:** [OOP fundamentals](02-oop-fundamentals.md)

## 1. TL;DR
- Relationships say **how classes know about each other** and **who owns whose lifetime**.
- Strength, weakest → strongest: **Dependency (uses) → Association (knows) → Aggregation (has-a, shared) → Composition (owns-a, lifecycle bound) → Inheritance/Realization (is-a / implements)**.
- **Composition** = child cannot outlive parent (Order → OrderLine). **Aggregation** = child can exist independently (Team → Player).
- Prefer **composition + interfaces** over inheritance; keep dependencies pointing at **abstractions**.
- Cardinality (1, 0..1, 0..*, 1..*) and **navigability** (who holds the reference) must be explicit in a good diagram.

## 2. Why this matters in interviews
Step 3 of the [LLD framework](01-how-to-answer-an-lld-interview.md) is "relationships". Interviewers look at your class diagram to judge ownership and lifecycle decisions: *Does `ParkingLot` own `Floor`s? Does a `Ticket` reference a `Spot` or the other way round? Who creates whom?* Wrong ownership leads to memory leaks, dangling references, and untestable code. It is also the usual follow-up: *"Aggregation vs composition?"*

## 3. Core concepts (from first principles)

| Relationship | Meaning | Lifetime | Code smell | UML (mermaid) |
|---|---|---|---|---|
| **Dependency** | A *uses* B temporarily (param, local var, return type) | None | method arg | `A ..> B` |
| **Association** | A *knows* B (holds a reference); peers | Independent | field set via setter/ctor | `A --> B` |
| **Aggregation** | A *has* B, B is a shared "part" | Independent | list injected from outside | `A o-- B` |
| **Composition** | A *owns* B; B has no life without A | Bound | A constructs B internally | `A *-- B` |
| **Inheritance** | A *is a* B (specialisation) | n/a | `class A(B)` | `B <|-- A` |
| **Realization** | A implements interface B | n/a | `class A(B)` with ABC/Protocol | `B <|.. A` |

**Analogies**
- Dependency: a chef *uses* a knife for one task.
- Association: a teacher *teaches* students (both exist independently, know each other).
- Aggregation: a department *has* professors; close the department, professors still exist.
- Composition: a house *has* rooms; demolish the house and the rooms are gone.
- Inheritance: a `Dog` *is an* `Animal`.

**Cardinality**: `1`, `0..1`, `*` (0..n), `1..*`. **Navigability**: arrows show which side holds the reference (unidirectional is simpler than bidirectional — bidirectional needs sync code to keep both ends consistent).

### Inheritance vs composition (decision test)
1. Is it truly **is-a** *in the problem domain* and substitutable (LSP)? → Inheritance is acceptable.
2. Do you want to **reuse** behaviour only? → Composition.
3. Will the behaviour **vary at runtime**? → Composition (Strategy/State).
4. Do you need **many** capabilities? → Compose several interfaces.

## 4. How it works

```mermaid
classDiagram
    direction LR
    class University
    class Department
    class Professor
    class Student
    class Course
    class Grader {
        <<interface>>
        +grade(score) str
    }
    class LetterGrader
    class Transcript

    University "1" *-- "1..*" Department : composition
    Department "1" o-- "0..*" Professor : aggregation
    Professor "1" --> "0..*" Course : association (teaches)
    Student "*" --> "*" Course : enrolled in
    Transcript ..> Grader : dependency (uses)
    Grader <|.. LetterGrader : realization
```

How each shows up in code:

| Relationship | Python shape |
|---|---|
| Dependency | `def print(self, grader: Grader)` — param only; not stored |
| Association | `self.course = course` set after construction; both live separately |
| Aggregation | `Department(professors=[...])` — list given from outside; department doesn't create/destroy them |
| Composition | `self._rooms = [Room() for _ in range(n)]` created inside; not exposed for outside retention |
| Inheritance | `class Car(Vehicle)` |
| Realization | `class LetterGrader(Grader)` or structural `Protocol` match |

**Garbage collection note.** In Python/Java the lifetime distinction is *conceptual*: GC doesn't delete children when a parent dies unless nothing else references them. Composition is enforced by **not leaking references** and by **creating children inside the parent**. In C++ it is literal (member objects destroyed with the owner).

## 5. Real-world examples
- **Composition**: `Order` → `OrderLine`s; `Car` → `Engine`; `Board` → `Cell`s in [Chess](../06-lld-problems/25-chess-game.md) / [Snake & Ladder](../06-lld-problems/04-snake-and-ladder.md).
- **Aggregation**: `Library` → `Book`s (a book can exist without that library), `Team` → `Player`s, `Playlist` → `Song`s ([Music streaming](../06-lld-problems/31-music-streaming.md)).
- **Association**: `Doctor` ↔ `Patient`, `Passenger` ↔ `Ride` ([Ride sharing](../06-lld-problems/27-ride-sharing.md)).
- **Dependency**: Controller → Service interface; `Logger` used inside methods.
- **Frameworks**: Django `ForeignKey(on_delete=CASCADE)` = composition semantics at DB level; `on_delete=SET_NULL` = aggregation/association. JPA `@OneToMany(cascade = ALL, orphanRemoval = true)` = composition.

## 6. Hands-on example
Same domain modelled with each relationship; run to see lifecycle effects.

```python
from __future__ import annotations
from abc import ABC, abstractmethod


# ---------- Realization + dependency -----------------------------------------
class Grader(ABC):
    @abstractmethod
    def grade(self, score: int) -> str: ...


class LetterGrader(Grader):
    def grade(self, score: int) -> str:
        return "A" if score >= 90 else "B" if score >= 75 else "C"


class Transcript:
    # Dependency: Grader is only *used* in this call, never stored
    def render(self, name: str, score: int, grader: Grader) -> str:
        return f"{name}: {grader.grade(score)}"


# ---------- Composition: Order OWNS its lines ---------------------------------
class OrderLine:
    def __init__(self, sku: str, qty: int, price: float):
        self.sku, self.qty, self.price = sku, qty, price


class Order:
    def __init__(self, order_id: int):
        self.id = order_id
        self._lines: list[OrderLine] = []     # created and owned internally

    def add(self, sku: str, qty: int, price: float) -> None:
        self._lines.append(OrderLine(sku, qty, price))   # parent creates child

    @property
    def lines(self) -> tuple[OrderLine, ...]:             # don't leak the list
        return tuple(self._lines)

    def total(self) -> float:
        return sum(l.qty * l.price for l in self._lines)


# ---------- Aggregation: Department HAS professors (they exist alone) --------
class Professor:
    def __init__(self, name: str):
        self.name = name


class Department:
    def __init__(self, name: str, professors: list[Professor]):
        self.name = name
        self.professors = professors           # passed in, shared

    def close(self) -> None:
        self.professors = []                    # professors still exist elsewhere


# ---------- Association: bidirectional, kept consistent in ONE place ---------
class Course:
    def __init__(self, title: str):
        self.title = title
        self.students: list[Student] = []


class Student:
    def __init__(self, name: str):
        self.name = name
        self.courses: list[Course] = []

    def enroll(self, course: Course) -> None:   # single method syncs both ends
        if course not in self.courses:
            self.courses.append(course)
            course.students.append(self)


# ---------- Inheritance vs composition: the Stack example --------------------
class BadStack(list):                            # inheritance for reuse -> leaky
    def push(self, x): self.append(x)


class Stack:                                     # composition -> tight interface
    def __init__(self):
        self._items: list = []

    def push(self, x) -> None: self._items.append(x)
    def pop(self): return self._items.pop()
    def __len__(self): return len(self._items)


if __name__ == "__main__":
    print(Transcript().render("Asha", 92, LetterGrader()))

    o = Order(1)
    o.add("pen", 3, 10.0)
    o.add("book", 1, 250.0)
    print("order total:", o.total(), "lines:", len(o.lines))

    p = Professor("Dr. Rao")
    d = Department("CS", [p])
    d.close()
    print("professor survives:", p.name, "| dept professors:", d.professors)

    s, c = Student("Ravi"), Course("OOD")
    s.enroll(c); s.enroll(c)                    # idempotent
    print(c.students[0].name, "->", s.courses[0].title, len(c.students))

    bs = BadStack(); bs.push(1); bs.insert(0, 99)   # leaks list API!
    st = Stack(); st.push(1)
    print("BadStack allows insert:", list(bs), "| Stack has insert?", hasattr(st, "insert"))
```

## 7. Trade-offs & decision guide

| Choice | Gains | Costs | Pick when |
|---|---|---|---|
| Composition | Flexible, testable, runtime swap | More classes/delegation boilerplate | Default |
| Inheritance | Reuse, polymorphism, less code | Tight coupling, fragile base | True is-a, framework hooks |
| Aggregation | Shared objects, clear independence | Lifecycle management by caller | Parts reused elsewhere |
| Bidirectional association | Easy navigation | Sync bugs, cycles in serialisation/GC | Rare; keep one owner side |
| Dependency only | Lowest coupling | Callers must supply collaborator | Utility/stateless collaborators |

**Heuristic:** *Who creates it? Who destroys it? Who else may reference it?* Answers map directly to composition vs aggregation vs association.

## 8. Common pitfalls & anti-patterns
- ❌ Drawing everything as inheritance ("`Car` extends `Engine`").
- ❌ **Composition that leaks**: returning the internal list so outsiders mutate children.
- ❌ **Bidirectional associations** updated in two places (inconsistent state).
- ❌ **Circular dependencies** between packages/classes (A needs B needs A) — introduce an interface or event.
- ❌ **Law-of-Demeter violations**: `order.customer.address.city.name`.
- ❌ Confusing aggregation vs composition in diagrams and not being able to justify it.
- ⚠️ **Inheritance for code reuse** between unrelated concepts (`Employee extends Thread`).
- ⚠️ **Deep hierarchies** (>3 levels) — flatten with composition.

## 9. Interview question bank

| # | Question | Level | Where it shows up | What a strong answer covers |
|---|---|---|---|---|
| 1 | Aggregation vs composition? | Beginner | Warm-up | Lifecycle ownership + example |
| 2 | Association vs dependency? | Beginner | UML | Stored reference vs transient use |
| 3 | Is-a vs has-a — how do you decide? | Beginner | Modelling | Substitutability test |
| 4 | Why prefer composition over inheritance? | Intermediate | SOLID follow-up | Coupling, runtime flexibility |
| 5 | How do you represent a many-to-many relationship in code? | Intermediate | Library, Courses | Association class (Enrollment) vs two lists |
| 6 | How to avoid circular dependencies? | Intermediate | Design review | DIP, events, mediator |
| 7 | Who should own `Ticket` — `Spot` or `ParkingLot`? | Intermediate | [Parking lot](../06-lld-problems/01-parking-lot.md) | Ownership/lifecycle reasoning |
| 8 | How does cascade delete relate to composition? | Intermediate | ORM design | DB semantics vs object semantics |
| 9 | Show a LSP-violating inheritance and fix it with composition | Senior | SOLID | Square/Rectangle, Bird/Penguin |
| 10 | How would you model a relationship with attributes (e.g., enrollment date)? | Intermediate | Modelling | Association class |

## 10. Worked answers

### Q: Aggregation vs composition?
**Model answer.** "Both are has-a. In composition the whole *owns* the part: the part is created by and dies with the whole, and no one else should hold it — `Order` and `OrderLine`. In aggregation the part has an independent lifecycle and can be shared — `Department` and `Professor`. In code the tell is who constructs it and whether references escape. UML: filled diamond vs hollow diamond. In GC languages the difference is a design contract, not enforced by the runtime."
**Follow-ups:** *Can you give an ambiguous example?* → `Car`–`Engine`: composition if the engine is bound to the car, aggregation if engines are swappable inventory. *Does it matter in an interview?* → Yes, it drives who creates objects and who cleans up.

### Q: How do you model "a student enrolls in a course with a date and grade"?
**Model answer.** "A many-to-many with attributes becomes its own class — `Enrollment(student, course, date, grade)`. `Student` and `Course` each hold a collection of `Enrollment`s (or a repository does). This avoids duplicated lists that drift out of sync and gives a natural home for behaviour like `assign_grade()`."
**Follow-ups:** *Who owns Enrollment?* → Composition from `Course` or a separate registry. *Query by student?* → Index/dict keyed by id.

### Q: Show how inheritance can be replaced by composition.
**Model answer.** "`Stack(list)` exposes `insert`, `sort`, breaking stack discipline and coupling to list's API. Instead, `Stack` *has* a private list and exposes `push/pop/peek`. I could later switch the backing store to a deque or linked list with no caller change. Same idea scales: replace `class FlyingDuck(Duck)` with a `Duck` that holds a `FlyBehavior`."
**Follow-ups:** *Cost?* → Delegation boilerplate; mitigated by `__getattr__` forwarding or dataclass fields. *When is inheritance still right?* → Template Method frameworks, exception hierarchies.

## 11. Interviewer's perspective
- **Probing:** can you reason about **ownership and lifecycle**, not just draw arrows?
- 🟢 Green flags: cardinalities on diagrams; unidirectional by default; association classes for attributes; no leaked internals; DI for collaborators.
- 🔴 Red flags: everything inherits; bidirectional references with no sync; arrows with no justification; public mutable lists.
- **Typical follow-up chain:** aggregation vs composition → "who creates this object?" → "what happens if it's deleted?" → "how would you persist it?" (cascades).

## 12. Cheat sheet
- **Dependency** ⇢ uses; **Association** → knows; **Aggregation** ◇ has (shared); **Composition** ◆ owns; **Inheritance** ▷ is-a.
- Composition: parent **creates & destroys** children; no escaping references.
- Aggregation: children passed in; can outlive parent.
- Attributes on a relationship ⇒ **association class**.
- Prefer unidirectional; if bidirectional, sync through **one** method.
- Depend on **abstractions**; hierarchy depth ≤ 3.
- Test inheritance with *"is-a AND substitutable"*.

## 13. Further reading
- UML spec overview: [uml.org](https://www.uml.org/) · [Martin Fowler, *UML Distilled*](https://martinfowler.com/books/uml.html)
- [Refactoring.Guru: Design patterns catalogue](https://refactoring.guru/design-patterns) (see also our [Composite pattern](../03-structural-patterns/03-composite.md))
- Next: [SOLID principles](04-solid-principles.md) · [UML diagrams](06-uml-diagrams.md)
