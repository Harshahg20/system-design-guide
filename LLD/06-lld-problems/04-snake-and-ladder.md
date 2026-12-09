# Design Snake and Ladder (LLD)

> **Difficulty:** Easy · **Frequently reported at:** Flipkart, Swiggy, Uber, Amazon (very common machine-coding round question in India-based loops; also a staple of OOD lists) · **Time budget:** 45 min
> **Patterns used:** [Builder](../02-creational-patterns/04-builder.md) (validated board), [Strategy](../04-behavioral-patterns/03-strategy.md) (dice, movement rule), [Observer](../04-behavioral-patterns/02-observer.md) (turn log) · **Roadmap topic mapped:** [Roadmap → LLD map](../07-topic-mapping/01-roadmap-to-lld-map.md)

## 1. Problem statement & clarifying questions

> "Design the Snake and Ladder board game for N players."

| Group | Question | Assumption |
|---|---|---|
| Board | Size? Who places snakes/ladders? | 100 cells by default; **configurable**; jumps supplied by a builder and validated |
| Dice | One or two dice? Fair? | Pluggable `Dice`: 1 die (default), 2 dice, or deterministic for tests |
| Rules | Must you land exactly on 100? | **Strategy**: exact finish (overshoot = stay) or bounce-back |
| Rules | Extra turn on a 6? Three 6s penalty? | Extra turn on max roll (toggle). Three-6 penalty is a follow-up |
| Rules | Start: enter board on any roll? | Yes — position 0 is "off board" and any roll enters |
| Players | How many? Teams? | 2+ individual players |
| Winner | First to 100 only, or ranking? | **First to reach 100**; ranking is a follow-up |
| Edge | Snake head at 100, ladder at 1, chained jumps? | Invalid — rejected at build time |

## 2. Requirements (functional / non-functional / out of scope)

**Functional**
1. Board with N cells containing snakes (head → lower tail) and ladders (bottom → higher top).
2. Players take turns: roll → move → apply snake/ladder if the landing cell has one.
3. First player to land exactly on the last cell wins (rule is configurable).
4. Optional extra turn on max roll.
5. Validate the board: no jump starts on cell 1 or the last cell, no two jumps on one cell, no chained jumps/cycles.
6. Emit a readable turn log.

**Non-functional**
- Deterministic testing: inject dice with a seed or a fixed sequence.
- Open for new rules without editing `Game`.
- Turn processing is atomic (thread-safe).

**Out of scope**: GUI, networking, animations, persistence.

## 3. Actors & use cases

| Actor | Use cases |
|---|---|
| **Player** | Roll dice · See position · Win |
| **Game master/Admin** | Configure board, dice, rules; start game |
| **Observer** (UI/log) | Receive turn descriptions |

```mermaid
sequenceDiagram
    participant G as Game
    participant D as Dice
    participant R as MovementRule
    participant B as Board
    participant L as Listener
    G->>D: roll()
    D-->>G: 4
    G->>R: target(pos, 4, size)
    R-->>G: 52
    G->>B: resolve(52)
    B-->>G: (67, Ladder)
    G->>L: on_turn: Ann moves 48 to 52, LADDER to 67
```

## 4. Core entities & relationships

```mermaid
classDiagram
    class Game {
        -Board board
        -deque~Player~ queue
        -Dice dice
        -MovementRule rule
        +play_turn() str
        +run() Player
    }
    class Board {
        +size
        +jumps
        +resolve(pos)
    }
    class BoardBuilder {
        +snake(head, tail)
        +ladder(bottom, top)
        +build() Board
    }
    class Jump {
        +start
        +end
        +kind
    }
    class Player {
        +name
        +position
    }
    class Dice {
        <<interface>>
        +roll() int
    }
    class RandomDice
    class FixedDice
    class MovementRule {
        <<interface>>
        +target(pos, roll, size) int
    }
    class ExactFinishRule
    class BounceBackRule
    class GameListener {
        <<interface>>
        +on_turn(text)
    }
    Game *-- Board
    Game o-- Player
    Game o-- Dice
    Game o-- MovementRule
    Game o-- GameListener
    Board *-- Jump
    BoardBuilder ..> Board : creates
    Dice <|.. RandomDice
    Dice <|.. FixedDice
    MovementRule <|.. ExactFinishRule
    MovementRule <|.. BounceBackRule
```

| Class | Responsibility |
|---|---|
| `Board` | Immutable map `cell → Jump`; resolves landing cells |
| `BoardBuilder` | Fluent construction + validation of a legal board |
| `Jump` | One value type for snake *and* ladder (direction decides the kind) |
| `Player` | Name + current position |
| `Dice` | Source of rolls |
| `MovementRule` | End-of-board policy |
| `Game` | Turn queue, rule application, winner detection, event publishing |

## 5. Design decisions & patterns

| Decision | Choice | Why | Rejected |
|---|---|---|---|
| Snake vs ladder | One `Jump(start, end)`; `kind` derived from direction | They differ only by sign; identical processing. Fewer classes, no `isinstance` | `Snake`/`Ladder` subclasses with duplicated logic (inheritance with no behavioural difference) |
| Board creation | **[Builder](../02-creational-patterns/04-builder.md)** with `build()` validation | Invalid boards (cycles, jump on 100) are rejected *once*, so `Game` can assume a valid board | Validate during play, or trust the caller |
| Dice | **[Strategy](../04-behavioral-patterns/03-strategy.md)** | Two dice, loaded dice for tests, fixed sequences for demos | `random.randint` buried in `Game` — untestable |
| End-of-board | **Strategy** (`MovementRule`) | Exact-finish vs bounce-back are algorithms; swap per game | Boolean flag with branches; a third rule would add yet another branch |
| Turn order | `collections.deque` + `rotate(-1)` | O(1) rotation; extra-turn = skip the rotate | Index modulo with special-casing |
| Events | **[Observer](../04-behavioral-patterns/02-observer.md)** | UI/log decoupled from rules | `print` inside `Game` |
| Chained jumps | Forbidden by validation | A chain `A→B→C` could cycle forever; simple rule = "no jump may end on another jump's start" | Resolve repeatedly with cycle detection (allowed as follow-up) |

> 💡 **Interview tip:** the core insight is that *snakes and ladders are the same thing*. Saying "I model them as a `Jump` with a direction" is a strong signal.

## 6. Implementation (Python)

Save as `snake_and_ladder.py`, run `python3 snake_and_ladder.py`.

```python
"""Snake & Ladder LLD - validated board (Builder), dice + movement rule (Strategy), observers."""
from __future__ import annotations

import random
import threading
from abc import ABC, abstractmethod
from collections import deque
from dataclasses import dataclass, field
from enum import Enum
from typing import Optional


class GameState(Enum):
    NOT_STARTED = 0
    IN_PROGRESS = 1
    FINISHED = 2


class GameError(Exception): ...
class InvalidBoardError(GameError): ...


# ---------- Board ----------
@dataclass(frozen=True)
class Jump:
    start: int
    end: int

    @property
    def kind(self) -> str:
        return "LADDER" if self.end > self.start else "SNAKE"


class Board:
    def __init__(self, size: int, jumps: list[Jump]):
        self.size = size
        self.jumps = {j.start: j for j in jumps}

    def resolve(self, pos: int) -> tuple[int, Optional[Jump]]:
        j = self.jumps.get(pos)
        return (j.end, j) if j else (pos, None)


class BoardBuilder:
    """Builder: collects snakes/ladders and validates before creating an immutable Board."""
    def __init__(self, size: int = 100):
        self.size, self._jumps = size, []

    def snake(self, head: int, tail: int) -> "BoardBuilder":
        if head <= tail:
            raise InvalidBoardError(f"snake head {head} must be above tail {tail}")
        self._jumps.append(Jump(head, tail)); return self

    def ladder(self, bottom: int, top: int) -> "BoardBuilder":
        if bottom >= top:
            raise InvalidBoardError(f"ladder bottom {bottom} must be below top {top}")
        self._jumps.append(Jump(bottom, top)); return self

    def build(self) -> Board:
        starts = [j.start for j in self._jumps]
        ends = {j.end for j in self._jumps}
        for j in self._jumps:
            if not (1 < j.start < self.size) or not (1 <= j.end <= self.size):
                raise InvalidBoardError(f"jump {j} out of range / starts on first or last cell")
        if len(starts) != len(set(starts)):
            raise InvalidBoardError("two jumps start on the same cell")
        if ends & set(starts):                           # chain A->B->C would also allow cycles
            raise InvalidBoardError("a jump ends where another jump starts")
        return Board(self.size, self._jumps)


# ---------- Strategy: dice ----------
class Dice(ABC):
    @abstractmethod
    def roll(self) -> int: ...

    max_roll = 6


class RandomDice(Dice):
    def __init__(self, count: int = 1, seed: Optional[int] = None):
        self._rng, self._count = random.Random(seed), count
        self.max_roll = 6 * count

    def roll(self) -> int:
        return sum(self._rng.randint(1, 6) for _ in range(self._count))


class FixedDice(Dice):                                  # deterministic, for tests/demo
    def __init__(self, rolls: list[int]):
        self._rolls = deque(rolls)

    def roll(self) -> int:
        return self._rolls.popleft()


# ---------- Strategy: what happens near the end ----------
class MovementRule(ABC):
    @abstractmethod
    def target(self, pos: int, roll: int, size: int) -> int: ...


class ExactFinishRule(MovementRule):                    # overshoot => stay put
    def target(self, pos, roll, size):
        return pos + roll if pos + roll <= size else pos


class BounceBackRule(MovementRule):                     # overshoot => reflect off last cell
    def target(self, pos, roll, size):
        t = pos + roll
        return t if t <= size else size - (t - size)


# ---------- Observer ----------
class GameListener(ABC):
    @abstractmethod
    def on_turn(self, text: str) -> None: ...


class Recorder(GameListener):
    def __init__(self):
        self.lines: list[str] = []

    def on_turn(self, text):
        self.lines.append(text)


@dataclass
class Player:
    name: str
    position: int = 0                                   # 0 = off the board


# ---------- Game ----------
class Game:
    def __init__(self, board: Board, players: list[Player], dice: Dice,
                 rule: MovementRule = ExactFinishRule(), extra_turn_on_max: bool = True):
        if len(players) < 2:
            raise GameError("need at least two players")
        self.board, self.dice, self.rule = board, dice, rule
        self.extra_turn_on_max = extra_turn_on_max
        self._queue = deque(players)
        self.state = GameState.IN_PROGRESS
        self.winner: Optional[Player] = None
        self.turns = 0
        self._listeners: list[GameListener] = []
        self._lock = threading.Lock()

    def subscribe(self, l: GameListener) -> None:
        self._listeners.append(l)

    def play_turn(self) -> str:
        with self._lock:                                # one turn at a time, consistent state
            if self.state is GameState.FINISHED:
                raise GameError("game already finished")
            p = self._queue[0]
            roll = self.dice.roll()
            self.turns += 1
            before = p.position
            moved = self.rule.target(before, roll, self.board.size)
            final, jump = self.board.resolve(moved)
            p.position = final
            text = f"{p.name}: {before} +{roll} -> {moved}"
            if jump:
                text += f" ({jump.kind} to {final})"
            if final == self.board.size:
                self.state, self.winner = GameState.FINISHED, p
                text += f"  *** {p.name} WINS ***"
            elif not (self.extra_turn_on_max and roll == self.dice.max_roll):
                self._queue.rotate(-1)                  # next player's turn
            else:
                text += "  (rolled max: extra turn)"
            for l in self._listeners:
                l.on_turn(text)
            return text

    def run(self, max_turns: int = 10_000) -> Optional[Player]:
        while self.state is not GameState.FINISHED and self.turns < max_turns:
            self.play_turn()
        return self.winner


def classic_board() -> Board:
    b = BoardBuilder(100)
    for bottom, top in {2: 38, 7: 14, 8: 31, 15: 26, 21: 42, 28: 84, 36: 44, 51: 67, 71: 91, 78: 98}.items():
        b.ladder(bottom, top)
    for head, tail in {16: 6, 46: 25, 49: 11, 62: 19, 64: 60, 87: 24, 93: 73, 95: 75, 99: 80}.items():
        b.snake(head, tail)
    return b.build()


if __name__ == "__main__":
    # 1) scripted opening: shows ladder, snake, extra turn on a 6
    g = Game(classic_board(), [Player("Ann"), Player("Bob")],
             FixedDice([2, 3, 6, 4, 5, 3, 6, 6, 1, 5, 5, 3]))
    for _ in range(9):
        print(g.play_turn())

    # 2) full seeded games under two different end-of-board rules
    for rule in (ExactFinishRule(), BounceBackRule()):
        game = Game(classic_board(), [Player("Ann"), Player("Bob"), Player("Cy")],
                    RandomDice(seed=7), rule)
        rec = Recorder(); game.subscribe(rec)
        w = game.run()
        print(f"{type(rule).__name__}: winner={w.name} after {game.turns} turns; last: {rec.lines[-1]}")

    # 3) board validation
    for bad in (lambda: BoardBuilder().snake(10, 20),
                lambda: BoardBuilder().ladder(2, 50).snake(50, 3).build(),
                lambda: BoardBuilder().ladder(99, 100).ladder(99, 100).build()):
        try:
            bad()
        except InvalidBoardError as e:
            print("invalid board:", e)

    # 4) concurrency: 4 threads hammer play_turn on one game; no lost updates / double turns
    g2 = Game(classic_board(), [Player("A"), Player("B")], RandomDice(seed=1))
    done = []
    def hammer():
        n = 0
        while True:
            try:
                g2.play_turn(); n += 1
            except GameError:
                break
        done.append(n)
    ts = [threading.Thread(target=hammer) for _ in range(4)]
    [t.start() for t in ts]; [t.join() for t in ts]
    print(f"threads played {sum(done)} turns, game recorded {g2.turns}; winner at 100: "
          f"{g2.winner.position == 100}")
```

**Demo output (real run):**

```text
Ann: 0 +2 -> 2 (LADDER to 38)
Bob: 0 +3 -> 3
Ann: 38 +6 -> 44  (rolled max: extra turn)
Ann: 44 +4 -> 48
Bob: 3 +5 -> 8 (LADDER to 31)
Ann: 48 +3 -> 51 (LADDER to 67)
Bob: 31 +6 -> 37  (rolled max: extra turn)
Bob: 37 +6 -> 43  (rolled max: extra turn)
Bob: 43 +1 -> 44
ExactFinishRule: winner=Ann after 74 turns; last: Ann: 98 +2 -> 100  *** Ann WINS ***
BounceBackRule: winner=Bob after 158 turns; last: Bob: 94 +6 -> 100  *** Bob WINS ***
invalid board: snake head 10 must be above tail 20
invalid board: a jump ends where another jump starts
invalid board: two jumps start on the same cell
threads played 84 turns, game recorded 84; winner at 100: True
```

Notes: Ann's opening shows the ladder `2 → 38` and the extra turn after a 6; Bob gets a ladder `8 → 31`, then two consecutive 6s. Under the two end rules the same seeded dice produce different winners/lengths (bounce-back is slower). The three validation failures show the builder rejecting illegal boards. The 4-thread hammer test proves `play_turn` is atomic: total turns executed equals the game's recorded turn count.

## 7. Concurrency & consistency considerations

- **Why a lock at all?** A board game is naturally turn-based, but a server hosting the game may receive "roll" requests from multiple clients (or a double-tap). Without a lock two threads can read the same `queue[0]`, both move the same player and corrupt `turns`.
- **Lock granularity.** One `Lock` per `Game`: roll + move + rotate + winner detection are a single critical section. Different games are independent.
- **Dice thread-safety.** `random.Random` is not guaranteed atomic across calls; it is only used inside the lock here. A shared dice across games would need its own lock.
- **Turn ownership.** For a networked game, `play_turn(player_id)` should validate that the caller is the current player; otherwise a client could roll for others.
- **Exactly-once.** Retried requests (client timeout) must not roll twice: include a `turn_number` and reject stale ones (see [idempotent operations](../../HLD/07-asynchronism/04-idempotent-operations.md)).
- See [Concurrency fundamentals](../05-concurrency/01-concurrency-fundamentals.md).

## 8. Extensibility — "what if the interviewer adds…"

| Follow-up | How the design absorbs it |
|---|---|
| **Two dice / crooked dice** | New `Dice` implementation (`RandomDice(count=2)` already exists). A "crooked" dice that returns only even numbers is another subclass. |
| **Three 6s in a row = lose turn** | Track `consecutive_max` per player in `Game`; or wrap rules in a `TurnRule` strategy (`ExtraTurnRule`, `ThreeSixPenaltyRule`) returning "extra turn / skip". |
| **Ranking for all players** | Keep `finished: list[Player]`; remove a finished player from the queue; end when one remains. |
| **Bigger/odd boards (e.g. 10×10 grid display)** | `Board(size)`; a `BoardRenderer` converts cell → (row, col) with boustrophedon ordering. |
| **Random board generation** | `RandomBoardFactory` ([Factory Method](../02-creational-patterns/02-factory-method.md)) that uses the builder and retries on invalid placements. |
| **Teams / bots** | `Player` gets a `PlayerController` strategy (human vs bot); `Game` unchanged. |
| **Power-ups / special squares** | Generalise `Jump` into `Square` with `on_land(player, game)` ([Template Method](../04-behavioral-patterns/06-template-method.md) or Strategy per square). |
| **Undo / replay** | Record `(player, roll)` events; replay with `FixedDice`. This is why dice are injectable. |

## 9. Testing approach

| # | Test | Expected |
|---|---|---|
| 1 | Roll lands on ladder bottom | Player ends on the ladder top |
| 2 | Roll lands on snake head | Player ends on the tail |
| 3 | Overshoot with `ExactFinishRule` | Position unchanged |
| 4 | Overshoot with `BounceBackRule` | Position = `size − overflow` |
| 5 | Roll the maximum | Same player moves again (when enabled) |
| 6 | Land exactly on 100 | `FINISHED`, winner set; further turns raise |
| 7 | Builder: jump from 1/100, duplicates, chains, head ≤ tail | `InvalidBoardError` |
| 8 | Seeded random game | Same winner and turn count each run |
| 9 | Fewer than 2 players | `GameError` |
| 10 | Concurrent `play_turn` hammering | Recorded turns equal executed turns |

```python
def test_ladder_then_snake():
    b = BoardBuilder(100).ladder(2, 38).snake(40, 5).build()
    g = Game(b, [Player("A"), Player("B")], FixedDice([2, 1, 2]))
    g.play_turn()                      # A: 0 -> 2 -> 38
    g.play_turn()                      # B: 0 -> 1
    g.play_turn()                      # A: 38 -> 40 -> snake to 5
    assert g._queue[1].position == 5   # A was rotated to the back
```

## 10. Interview Q&A

**1. How did you model snakes and ladders?**
As one `Jump(start, end)` value type; `end > start` is a ladder, else a snake. Both are processed identically by `Board.resolve`, which is an O(1) dictionary lookup.

**2. What is the time complexity of a turn?**
O(1): one dice roll, one rule call, one dict lookup, deque rotation O(1). A full game is O(total turns); expected length is about tens of turns for the classic board (it varies by layout).

**3. How do you validate the board?**
At `build()`: bounds, jump not on the first/last cell, unique starts, and no jump ending on another jump's start (prevents chains and cycles). Alternatively allow chains and detect cycles via DFS on the jump graph.

**4. How would you test a game that depends on randomness?**
Inject the dice: a seeded `RandomDice` for reproducible runs, `FixedDice` for exact scenarios (e.g. "roll 6, then land on a snake").

**5. Why Strategy for end-of-board behaviour?**
Rules vary (exact roll, bounce, overshoot allowed), and tomorrow's variant shouldn't edit `Game`. Strategy isolates a one-method algorithm; OCP is preserved.

**6. How would you add "three 6s lose the turn"?**
Add per-player counters and a `TurnRule` strategy that returns a `TurnOutcome` (`NEXT`, `EXTRA`, `SKIP`). `Game` consults the strategy instead of hard-coding the extra-turn check.

**7. What changes for ranking all players?**
Maintain `finished` order; when a player reaches the end, remove them from the queue and continue. Terminate when `len(queue) == 1`. Be careful with `rotate` after removing the head.

**8. Is the game thread-safe? Does it need to be?**
Each `play_turn` is guarded by a lock. Needed when requests arrive from different threads (server-side). Local single-threaded games don't need it, but the cost is negligible.

**9. Can the game loop forever?**
Yes in theory: with exact-finish, a player might never roll the exact number (probability falls geometrically, but isn't zero), and a board full of snakes could make progress hard. The `max_turns` guard in `run` protects tests. Also validate that a path to the end exists (BFS from 1 over dice moves and jumps) if you want to *guarantee* completability.

**10. How would you compute the minimum turns to win (BFS)?**
Treat cells as graph nodes, edges `pos → resolve(pos+d)` for `d=1..6` (jumps are zero-cost). BFS from 0 → O(size·6). Good bonus question — it's also LeetCode 909.

**11. Singleton for Dice?**
No. A shared global dice complicates tests and concurrency. Inject a `Dice` per game.

**12. How would you let players join late or leave?**
`Game.add_player` / `remove_player` under the same lock; if the leaver is `queue[0]`, advance the turn before removing.

## 11. Common mistakes / red flags

- ❌ `Snake` and `Ladder` classes that duplicate each other's logic.
- ❌ `random.randint` inside `Game` — nobody can test it.
- ❌ No board validation (a ladder ending on a snake head → infinite loops).
- ❌ Using `list.pop(0)` for the queue (O(n)) or forgetting that an *extra turn* shouldn't rotate.
- ❌ Not handling overshoot at the end of the board.
- ❌ Off-by-one: confusing "start off-board" (0) with cell 1, or treating cell 100 as a normal cell.
- ❌ `print` statements mixed with game logic.
- ⚠️ Over-engineering with abstract factories for a tiny domain.

## 12. Level calibration

| Level | Looks like |
|---|---|
| **Mid** | `Board`, `Player`, `Dice`, `Game`; separate `Snake`/`Ladder` or a jump map; correct turn loop and overshoot. May hard-code dice. |
| **Senior** | Unifies jumps, injects dice, validates the board in a builder, Strategy for movement rules, deque turn queue, deterministic tests, lock for turns, discusses termination guarantees and BFS for min turns. |
| **Staff** | Designs a rule engine (`TurnRule`, special squares), event-sourced game log for replay/anti-cheat, server-authoritative randomness (verifiable dice), and horizontal scaling of many concurrent games. |

## Sources

- Problem list: [ashishps1/awesome-low-level-design](https://github.com/ashishps1/awesome-low-level-design) (paraphrased; design and code are original).
- OO-design interview practice background: [donnemartin/system-design-primer](https://github.com/donnemartin/system-design-primer).
- Related: [Tic-tac-toe](./03-tic-tac-toe.md), [Builder](../02-creational-patterns/04-builder.md), [Strategy](../04-behavioral-patterns/03-strategy.md).
