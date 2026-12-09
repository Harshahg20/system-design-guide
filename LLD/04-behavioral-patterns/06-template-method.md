# Template Method Pattern

> **Category:** Behavioral · **Level:** Beginner · **Read time:** ~11 min
> **Prerequisites:** [OOP fundamentals](../01-foundations/02-oop-fundamentals.md) (inheritance, abstract classes), [Strategy](03-strategy.md)

## 1. Intent

Define the **skeleton of an algorithm** in a base-class method, deferring some steps to subclasses. Subclasses redefine *specific steps* without changing the algorithm's overall structure or order. ("Don't call us, we'll call you", the *Hollywood principle*: the base class calls the subclass, not the reverse.)

## 2. Problem it solves (the "before")

Two board games share the same loop (init → play turns → check winner → announce) but each copy-pastes it.

```python
class TicTacToe:
    def play(self):
        print("setup 3x3")
        turn = 0
        while turn < 9:
            print("tictactoe move", turn)
            if turn == 4:                   # pretend someone won
                print("winner found"); break
            turn += 1
        print("tictactoe over")

class SnakeAndLadder:
    def play(self):
        print("setup 100 squares")
        turn = 0
        while turn < 20:
            print("snake move", turn)
            if turn == 6:
                print("winner found"); break
            turn += 1
        print("snake over")

if __name__ == "__main__":
    TicTacToe().play(); SnakeAndLadder().play()
```

**Pain:** duplicated control flow; a bug fix (e.g. logging, ordering of "announce winner") must be applied in every copy; nothing guarantees new games follow the same sequence; invariants of the flow are unenforced.

## 3. Structure

```mermaid
classDiagram
    class Game {
        <<abstract>>
        +play() final
        #setup()*
        #take_turn(n)*
        #has_winner() bool*
        #on_finish()
    }
    class TicTacToe {
        #setup()
        #take_turn(n)
        #has_winner() bool
    }
    class SnakeAndLadder {
        #setup()
        #take_turn(n)
        #has_winner() bool
        #on_finish()
    }
    Game <|-- TicTacToe
    Game <|-- SnakeAndLadder
```

Elements: **AbstractClass** (template method + abstract *primitive operations* + optional **hooks** with defaults), **ConcreteClass** (fills in steps).

## 4. Implementation (after)

```python
from __future__ import annotations
from abc import ABC, abstractmethod
import random


class Game(ABC):
    def play(self) -> str:
        """Template method: the invariant sequence. Subclasses must not override it."""
        self.setup()
        turn = 0
        while turn < self.max_turns():
            self.take_turn(turn)
            if self.has_winner():
                break
            turn += 1
        self.on_finish()                  # hook (optional)
        return self.announce()

    # ---- primitive operations (must implement) ----
    @abstractmethod
    def setup(self) -> None: ...
    @abstractmethod
    def take_turn(self, n: int) -> None: ...
    @abstractmethod
    def has_winner(self) -> bool: ...
    @abstractmethod
    def announce(self) -> str: ...

    # ---- hooks (may override; sensible defaults) ----
    def max_turns(self) -> int: return 100
    def on_finish(self) -> None: pass


class TicTacToe(Game):
    def setup(self): self.board, self.winner = [None] * 9, None
    def max_turns(self): return 9
    def take_turn(self, n):
        player = "X" if n % 2 == 0 else "O"
        cell = self.board.index(None)           # naive move: first free cell
        self.board[cell] = player
        if self.board[0:3] == [player] * 3:     # simplified win check: top row
            self.winner = player
    def has_winner(self): return self.winner is not None
    def announce(self): return f"TicTacToe winner: {self.winner or 'draw'}"


class SnakeAndLadder(Game):
    def setup(self): self.pos, self.rng, self.turns = 0, random.Random(7), 0
    def take_turn(self, n):
        self.turns += 1
        self.pos = min(100, self.pos + self.rng.randint(1, 6) * 4)
    def has_winner(self): return self.pos >= 100
    def on_finish(self): print(f"  (hook) finished in {self.turns} turns")
    def announce(self): return f"S&L: reached {self.pos}"


# ---- Template Method in a data pipeline: same idea, different domain -----------
class Report(ABC):
    def generate(self, rows: list[dict]) -> str:
        data = self.filter(rows)
        return "\n".join([self.header(), *map(self.format_row, data), self.footer(len(data))])
    def filter(self, rows): return rows                      # hook
    @abstractmethod
    def header(self) -> str: ...
    @abstractmethod
    def format_row(self, row: dict) -> str: ...
    def footer(self, n: int) -> str: return f"-- {n} rows --"

class CsvReport(Report):
    def header(self): return "name,qty"
    def format_row(self, r): return f"{r['name']},{r['qty']}"

class InStockReport(CsvReport):
    def filter(self, rows): return [r for r in rows if r["qty"] > 0]


if __name__ == "__main__":
    for g in (TicTacToe(), SnakeAndLadder()):
        print(g.play())
    rows = [{"name": "pen", "qty": 3}, {"name": "ink", "qty": 0}]
    print(CsvReport().generate(rows))
    print(InStockReport().generate(rows))
```

**Design notes**

- Python has no `final`; document the template method or use `typing.final` (`@final def play`) so linters flag overrides.
- Distinguish **abstract steps** (mandatory) from **hooks** (optional, empty/default behaviour).
- Keep the base class's public surface small; make the steps `protected` (single underscore) by convention.
- If you find many hooks and subclasses overriding half of them, switch to [Strategy](03-strategy.md) and compose.

## 5. Real-world usage

| Where | Detail |
|---|---|
| Java | `AbstractList`/`AbstractMap` (implement `get/size`), `HttpServlet.service()` calling `doGet/doPost`, `InputStream.read(byte[])` over abstract `read()`, `JdbcTemplate`/`RestTemplate` callbacks |
| Python | `unittest.TestCase` (`setUp` → test → `tearDown`), `collections.abc` mixins (implement `__getitem__`/`__len__`, get the rest), `threading.Thread.run`, Django class-based views (`dispatch` → `get/post`) |
| Frameworks | Spring Batch `AbstractItemReader`, JUnit lifecycle, build tools (compile → test → package) |

**LLD interview problems that use it:** [Tic-Tac-Toe](../06-lld-problems/03-tic-tac-toe.md), [Snake & Ladder](../06-lld-problems/04-snake-and-ladder.md), [Blackjack](../06-lld-problems/09-deck-of-cards-blackjack.md) (round flow: deal → play → settle), [ATM](../06-lld-problems/14-atm.md) (authenticate → validate → execute → print receipt), [Digital Wallet](../06-lld-problems/22-digital-wallet.md) (validate → debit → credit → record), [Chess](../06-lld-problems/25-chess-game.md) (turn flow; piece `is_valid_move` hooks), [Job Scheduler](../06-lld-problems/36-job-scheduler.md) (before/run/after hooks).

## 6. Pros and cons

| ✅ Pros | ❌ Cons |
|---|---|
| Removes duplication of shared flow | Inheritance: tight coupling to the base class |
| Enforces invariant ordering/validation | Hard to change structure at runtime |
| Open for extension via steps/hooks | Violates Liskov if subclasses break assumed contracts |
| Frameworks can control the lifecycle | Many steps ⇒ "fragile base class" and hard-to-follow control flow |

## 7. Pattern vs look-alike

| | Template Method | Strategy | Factory Method |
|---|---|---|---|
| Mechanism | **Inheritance** | **Composition** | Inheritance |
| Varies | Steps of an algorithm | Whole algorithm | Which object gets created |
| Bound at | Compile/class-definition time | Runtime | Compile time |
| Who controls flow? | Base class | Context delegates | Creator calls factory step |

*Factory Method is a specialised Template Method whose varying step is object creation* ([Factory Method](../02-creational-patterns/02-factory-method.md)). Prefer Strategy when the variation must change at runtime or you want to avoid deep hierarchies ("favour composition over inheritance", see [other design principles](../01-foundations/05-other-design-principles.md)). Hooks are also reminiscent of [Observer](02-observer.md) callbacks. Full comparison in the [cheat sheet](12-pattern-selection-cheatsheet.md).

## 8. Interview Q&A

1. **What is Template Method?** — A base-class method fixes the algorithm skeleton; subclasses implement individual steps. Controls the flow, varies the details.
2. **Template Method vs Strategy?** — Inheritance vs composition; compile-time vs runtime; Template varies *parts*, Strategy varies the *whole* algorithm.
3. **What is a hook?** — An optional step with a default (usually no-op) body that subclasses may override to add behaviour at specific points.
4. **What is the Hollywood Principle?** — High-level components call low-level ones, not the reverse: the base class invokes subclass steps.
5. **How do you stop subclasses from overriding the template method?** — `final` in Java/C++; `typing.final` and convention in Python; keep it non-virtual.
6. **When does it break Liskov?** — If subclass steps violate preconditions/postconditions the template assumes (e.g. `take_turn` forgetting to update state).
7. **Where does it appear in testing frameworks?** — `setUp → test → tearDown` in unittest/JUnit.
8. **How to refactor a Template Method that grew too many hooks?** — Extract varying steps into collaborator objects (Strategies) injected into one concrete class.
9. **Show in ATM.** — `Transaction.process()`: authenticate → `validate()` (abstract) → `perform()` (abstract) → `log()` (hook) → `receipt()`; Withdraw/Deposit/Transfer only fill steps.
10. **Thread-safety?** — Template itself is stateless; concurrency issues come from subclass state, so document whether instances may be shared.

**Interviewer's lens:** do you recognise the duplicated *flow* with varying *steps* and then discuss its inheritance downsides and the Strategy alternative?

## 9. Common mistakes

- Making the template method overridable and then being surprised when subclasses reorder steps.
- Too many abstract steps (every subclass must implement 10 methods).
- Calling overridable methods from the constructor (subclass state not yet initialised).
- Using inheritance for code reuse only, where composition fits.
- No documented contract for steps (what must be true before/after).

## 10. Cheat sheet

- Base class owns the **order**; subclasses own the **steps**.
- Abstract step = must implement; hook = may implement.
- Inheritance-based; if you need runtime swapping use [Strategy](03-strategy.md).
- Factory Method is a Template Method whose step creates an object.
- Frameworks love it: servlets, unittest, Django views.
- Next: [Visitor](07-visitor.md) · [Selection cheat sheet](12-pattern-selection-cheatsheet.md).
