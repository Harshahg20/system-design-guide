# Design Tic-Tac-Toe (LLD)

> **Difficulty:** Easy · **Frequently reported at:** Amazon, Microsoft, Google (as a warm-up OOD / machine-coding round; extremely common on LeetCode Discuss lists) · **Time budget:** 45 min
> **Patterns used:** [Strategy](../04-behavioral-patterns/03-strategy.md) (player move selection), [Observer](../04-behavioral-patterns/02-observer.md) (game events), [Command](../04-behavioral-patterns/04-command.md) (move history/undo), [State](../04-behavioral-patterns/05-state.md) (game status, light) · **Roadmap topic mapped:** [Roadmap → LLD map](../07-topic-mapping/01-roadmap-to-lld-map.md)

## 1. Problem statement & clarifying questions

> "Design a Tic-Tac-Toe game."

| Group | Question | Assumption |
|---|---|---|
| Board | Fixed 3×3 or N×N? | **N×N** (default 3); win = fill a full row/column/diagonal |
| Players | Two humans, or human vs computer? | Two players, each is a `Player` strategy — human, random, or perfect AI |
| Rules | Who starts? Any undo? | First player = X; **undo** supported |
| Interface | Console, GUI, API? | UI-agnostic game engine; console only in the demo |
| Win rule | K-in-a-row (Gomoku-like)? | Full-line only; generalising is a follow-up |
| Multi-game | Many concurrent games? | Each `Game` is independent; thread-safe individually |
| Output | Scoreboard, history? | Move history kept (needed for undo); scoreboard optional |

## 2. Requirements (functional / non-functional / out of scope)

**Functional**
1. Two players alternate placing their symbol on an empty cell.
2. Reject moves on occupied/out-of-range cells and moves out of turn.
3. Detect a win (row, column, either diagonal) and a draw (board full with no winner).
4. Support `undo()` of the last move.
5. Players can be human or computer (pluggable AI).
6. Publish events (move played, win, draw) to subscribers.

**Non-functional**
- **O(1) win check** per move (not O(N²) rescan).
- Engine separated from UI (testable without a console).
- Thread-safe `play()` so two clients can't both move on the same turn.

**Out of scope**: networking, rendering, persistent leaderboards, ranking (Elo).

## 3. Actors & use cases

| Actor | Use cases |
|---|---|
| **Player** | Make a move · Undo · View board |
| **AI player** | Choose a move given the board |
| **Spectator/UI** | Subscribe to game events |

```mermaid
stateDiagram-v2
    [*] --> IN_PROGRESS
    IN_PROGRESS --> IN_PROGRESS: valid move (not final)
    IN_PROGRESS --> WON: move completes a line
    IN_PROGRESS --> DRAW: board full
    WON --> IN_PROGRESS: undo
    DRAW --> IN_PROGRESS: undo
```

## 4. Core entities & relationships

```mermaid
classDiagram
    class Game {
        -Board board
        -List~Player~ players
        -Status status
        -List~Move~ history
        +play(row, col) Status
        +undo()
        +run() Status
    }
    class Board {
        -grid
        -rows, cols, diag, anti
        +place(r, c, symbol) bool
        +remove(r, c)
        +free_cells()
    }
    class Player {
        <<abstract>>
        +name
        +symbol
        +next_move(board) tuple
    }
    class ScriptedPlayer
    class RandomPlayer
    class MinimaxPlayer
    class GameListener {
        <<interface>>
        +on_event(event, game)
    }
    class Move {
        +row
        +col
        +symbol
    }
    class Symbol {
        <<enumeration>>
        X
        O
    }
    class Status {
        <<enumeration>>
        IN_PROGRESS
        WON
        DRAW
    }
    Game *-- Board
    Game o-- Player
    Game o-- GameListener
    Game --> Move : history
    Player <|-- ScriptedPlayer
    Player <|-- RandomPlayer
    Player <|-- MinimaxPlayer
    Player --> Symbol
    Game --> Status
```

| Class | Responsibility |
|---|---|
| `Board` | Grid + O(1) bookkeeping of line sums; knows nothing about turns or players |
| `Game` | Turn order, rules, status, history/undo, publishing events |
| `Player` (+ subclasses) | *How* a move is chosen (strategy) |
| `Move` | Immutable record for history |
| `GameListener` | Reaction to events (UI, logging, analytics) |

## 5. Design decisions & patterns

| Decision | Choice | Why | Rejected |
|---|---|---|---|
| Win detection | **Signed counters** per row/col/diag (+1 for X, −1 for O). A line is won when its sum is ±N | **O(1)** per move, O(N) memory | Scanning the whole grid after every move: O(N²) — fine for 3×3 but bad for N=1000 |
| Player behaviour | **[Strategy](../04-behavioral-patterns/03-strategy.md)** (`Player.next_move`) | Human/random/minimax are interchangeable; `Game` never checks "is this a bot?" | `if player.is_ai:` inside `Game` |
| Undo | **[Command](../04-behavioral-patterns/04-command.md)-style `Move` history**, `Board.remove` reverses counters | Undo is cheap because counters are reversible | Snapshot entire board each move (works; O(N²) memory per move) |
| Events | **[Observer](../04-behavioral-patterns/02-observer.md)** | UI and logging plug in without `Game` knowing them | Game printing directly (can't be tested or reused) |
| Game status | `Status` enum + simple transitions | Only three states; a full State pattern is overkill | `State` classes (see [Vending machine](./02-vending-machine.md) for when they pay off) |
| Symbol values | `Symbol.X=+1`, `Symbol.O=-1` | Makes counters trivial | Separate counters per symbol (twice the code) |
| Players vs symbols | Player *has* a symbol | Symbol is data; avoids `XPlayer`/`OPlayer` subclasses | Subclassing by symbol |

> 💡 **Interview tip:** mention complexity explicitly — "naive win check is O(N), counters make it O(1)". Interviewers often move to *"now make it N×N"* precisely to test this.

**Why the counter trick works.** For a row to be fully X, its sum must equal +N; fully O, −N. A mix of X and O can never reach |N|, because they cancel. The same holds for columns and the two diagonals. We only need to check the row, column and (if the cell lies on one) diagonal(s) of the *last move* — at most 4 comparisons.

## 6. Implementation (Python)

Save as `tic_tac_toe.py`, run `python3 tic_tac_toe.py`.

```python
"""Tic-Tac-Toe LLD - NxN board, O(1) win detection, pluggable players, undo, observers."""
from __future__ import annotations

import random
import threading
from abc import ABC, abstractmethod
from dataclasses import dataclass
from enum import Enum
from typing import Optional


class Symbol(Enum):
    X = 1
    O = -1          # +1 / -1 lets us keep signed line sums for O(1) win detection


class Status(Enum):
    IN_PROGRESS = "IN_PROGRESS"
    WON = "WON"
    DRAW = "DRAW"


class GameError(Exception): ...
class InvalidMoveError(GameError): ...


@dataclass(frozen=True)
class Move:
    row: int
    col: int
    symbol: Symbol


# ---------- Board: owns the grid and the win bookkeeping ----------
class Board:
    def __init__(self, n: int = 3):
        self.n = n
        self.grid: list[list[Optional[Symbol]]] = [[None] * n for _ in range(n)]
        self.rows, self.cols = [0] * n, [0] * n
        self.diag = self.anti = 0
        self.filled = 0

    def _apply(self, r: int, c: int, sign: int) -> None:
        self.rows[r] += sign
        self.cols[c] += sign
        if r == c:
            self.diag += sign
        if r + c == self.n - 1:
            self.anti += sign

    def is_empty(self, r: int, c: int) -> bool:
        return 0 <= r < self.n and 0 <= c < self.n and self.grid[r][c] is None

    def place(self, r: int, c: int, s: Symbol) -> bool:
        """Place a symbol; return True if it completes a line. O(1)."""
        if not self.is_empty(r, c):
            raise InvalidMoveError(f"cell ({r},{c}) is out of range or taken")
        self.grid[r][c] = s
        self.filled += 1
        self._apply(r, c, s.value)
        t = self.n * s.value
        return t in (self.rows[r], self.cols[c]) or \
            (r == c and self.diag == t) or (r + c == self.n - 1 and self.anti == t)

    def remove(self, r: int, c: int) -> None:                 # used by undo and minimax
        s = self.grid[r][c]
        self.grid[r][c] = None
        self.filled -= 1
        self._apply(r, c, -s.value)

    def free_cells(self) -> list[tuple[int, int]]:
        return [(r, c) for r in range(self.n) for c in range(self.n) if self.grid[r][c] is None]

    def is_full(self) -> bool:
        return self.filled == self.n * self.n

    def render(self) -> str:
        return "\n".join(" ".join(x.name if x else "." for x in row) for row in self.grid)


# ---------- Strategy: how a player chooses a move ----------
class Player(ABC):
    def __init__(self, name: str, symbol: Symbol):
        self.name, self.symbol = name, symbol

    @abstractmethod
    def next_move(self, board: Board) -> tuple[int, int]: ...


class ScriptedPlayer(Player):                 # "human" input without stdin, great for tests/demos
    def __init__(self, name, symbol, moves: list[tuple[int, int]]):
        super().__init__(name, symbol)
        self._moves = list(moves)

    def next_move(self, board):
        return self._moves.pop(0)


class RandomPlayer(Player):
    def __init__(self, name, symbol, seed: Optional[int] = None):
        super().__init__(name, symbol)
        self._rng = random.Random(seed)

    def next_move(self, board):
        return self._rng.choice(board.free_cells())


class MinimaxPlayer(Player):
    """Perfect play for 3x3 using negamax + alpha-beta over the real Board (place/remove)."""
    def next_move(self, board):
        best, best_score = None, -10**9
        for (r, c) in board.free_cells():
            won = board.place(r, c, self.symbol)
            score = 100 if won else (0 if board.is_full() else
                                     -self._negamax(board, self._other(), -10**9, 10**9, 1))
            board.remove(r, c)
            if score > best_score:
                best, best_score = (r, c), score
        return best

    def _other(self) -> Symbol:
        return Symbol.O if self.symbol is Symbol.X else Symbol.X

    def _negamax(self, board, to_move: Symbol, alpha, beta, depth) -> int:
        best = -10**9
        for (r, c) in board.free_cells():
            won = board.place(r, c, to_move)
            if won:
                score = 100 - depth                     # faster wins score higher
            elif board.is_full():
                score = 0
            else:
                other = Symbol.O if to_move is Symbol.X else Symbol.X
                score = -self._negamax(board, other, -beta, -alpha, depth + 1)
            board.remove(r, c)
            best = max(best, score)
            alpha = max(alpha, score)
            if alpha >= beta:
                break
        return best


# ---------- Observer ----------
class GameListener(ABC):
    @abstractmethod
    def on_event(self, event: str, game: "Game") -> None: ...


class ConsoleLogger(GameListener):
    def __init__(self):
        self.events: list[str] = []

    def on_event(self, event, game):
        self.events.append(event)


# ---------- Game (controller) ----------
class Game:
    def __init__(self, p1: Player, p2: Player, board: Optional[Board] = None):
        if p1.symbol == p2.symbol:
            raise ValueError("players need different symbols")
        self.board = board or Board()
        self.players = [p1, p2]
        self.turn = 0
        self.status = Status.IN_PROGRESS
        self.winner: Optional[Player] = None
        self._history: list[Move] = []                       # Command-style log -> enables undo
        self._listeners: list[GameListener] = []
        self._lock = threading.RLock()

    def subscribe(self, l: GameListener) -> None:
        self._listeners.append(l)

    def _emit(self, ev: str) -> None:
        for l in self._listeners:
            l.on_event(ev, self)

    @property
    def current(self) -> Player:
        return self.players[self.turn]

    def play(self, row: int, col: int, player: Optional[Player] = None) -> Status:
        with self._lock:
            if self.status is not Status.IN_PROGRESS:
                raise GameError("game is over")
            p = self.current
            if player is not None and player is not p:
                raise InvalidMoveError(f"not {player.name}'s turn")
            won = self.board.place(row, col, p.symbol)       # raises on invalid cell
            self._history.append(Move(row, col, p.symbol))
            self._emit(f"{p.name} -> ({row},{col})")
            if won:
                self.status, self.winner = Status.WON, p
                self._emit(f"{p.name} wins")
            elif self.board.is_full():
                self.status = Status.DRAW
                self._emit("draw")
            else:
                self.turn = 1 - self.turn
            return self.status

    def undo(self) -> None:
        with self._lock:
            if not self._history:
                raise GameError("nothing to undo")
            m = self._history.pop()
            self.board.remove(m.row, m.col)
            self.status, self.winner = Status.IN_PROGRESS, None
            self.turn = 0 if m.symbol is self.players[0].symbol else 1
            self._emit(f"undo ({m.row},{m.col})")

    def run(self) -> Status:                                # let players drive themselves
        while self.status is Status.IN_PROGRESS:
            r, c = self.current.next_move(self.board)
            self.play(r, c)
        return self.status


if __name__ == "__main__":
    # 1) scripted game: X wins on the main diagonal
    x = ScriptedPlayer("Alice", Symbol.X, [(0, 0), (1, 1), (2, 2)])
    o = ScriptedPlayer("Bob", Symbol.O, [(0, 1), (0, 2)])
    g = Game(x, o)
    log = ConsoleLogger()
    g.subscribe(log)
    g.run()
    print(g.board.render())
    print("status:", g.status.name, "| winner:", g.winner.name)
    print("events:", log.events)

    # 2) invalid move + undo
    g2 = Game(ScriptedPlayer("A", Symbol.X, []), ScriptedPlayer("B", Symbol.O, []))
    g2.play(1, 1)
    try:
        g2.play(1, 1)
    except InvalidMoveError as e:
        print("invalid:", e)
    g2.undo()
    print("after undo, turn:", g2.current.name, "| free cells:", len(g2.board.free_cells()))

    # 3) 4x4 board: column win detected by counters
    g3 = Game(ScriptedPlayer("A", Symbol.X, [(0, 3), (1, 3), (2, 3), (3, 3)]),
              ScriptedPlayer("B", Symbol.O, [(0, 0), (1, 1), (2, 2)]), Board(4))
    print("4x4:", g3.run().name, "winner", g3.winner.name)

    # 4) perfect vs perfect must draw; perfect vs random must never lose
    gm = Game(MinimaxPlayer("MM-X", Symbol.X), MinimaxPlayer("MM-O", Symbol.O))
    print("minimax vs minimax:", gm.run().name)
    losses = 0
    for seed in range(30):
        gr = Game(RandomPlayer("rnd", Symbol.X, seed), MinimaxPlayer("MM", Symbol.O))
        gr.run()
        if gr.winner is not None and gr.winner.name == "rnd":
            losses += 1
    print("minimax losses vs 30 random games:", losses)
```

**Demo output (real run):**

```text
X O O
. X .
. . X
status: WON | winner: Alice
events: ['Alice -> (0,0)', 'Bob -> (0,1)', 'Alice -> (1,1)', 'Bob -> (0,2)', 'Alice -> (2,2)', 'Alice wins']
invalid: cell (1,1) is out of range or taken
after undo, turn: A | free cells: 9
4x4: WON winner A
minimax vs minimax: DRAW
minimax losses vs 30 random games: 0
```

Notes: the 4×4 game proves the counters generalise. `MinimaxPlayer` vs itself always draws (theoretical result of tic-tac-toe), and against random players it never loses in 30 seeded games. `undo` restores the turn to the player who made the undone move.

## 7. Concurrency & consistency considerations

- **Turn atomicity.** `play()` runs under an `RLock`: validate turn → place → update status → flip turn is one critical section. Without it two network clients could both pass "is it my turn?" and both place a piece.
- **Player identity check.** `play(row, col, player)` rejects a move by the player who isn't up; in a networked version this is the main anti-cheat check.
- **Events fire inside the lock** so subscribers see consistent snapshots. For slow subscribers, enqueue events and publish outside the lock — see [Observer](../04-behavioral-patterns/02-observer.md).
- **Many games.** Each `Game` has its own lock → games scale independently. A `GameManager` (dict `game_id → Game`) needs its own lock or a concurrent map for create/remove.
- **Idempotency in a client/server setting.** A retried HTTP request ("place at (1,1)") would fail with "cell taken" — attach a `move_number` to make retries idempotent.
- See [Concurrency fundamentals](../05-concurrency/01-concurrency-fundamentals.md).

## 8. Extensibility — "what if the interviewer adds…"

| Follow-up | How the design absorbs it |
|---|---|
| **N×N board** | Already supported: `Board(n)`; counters sized by `n`. |
| **K-in-a-row (e.g. Connect-4, Gomoku)** | Counters no longer suffice. Replace `Board.place`'s win check with a `WinCondition` strategy that scans 4 directions from the last move (count consecutive same symbols both ways, O(K)). |
| **Computer opponent with difficulty levels** | New `Player` subclasses: `RandomPlayer` (easy), `HeuristicPlayer` (win-if-possible, block-if-needed), `MinimaxPlayer` (hard). Add a `PlayerFactory.create(level)`. For large boards use depth-limited minimax + heuristic evaluation, or MCTS. |
| **More than two players** | Make symbols a list; replace ±1 counters with per-symbol counters `dict[symbol → int]` per line. `Game` already holds a list of players (turn `= (turn+1) % len`). |
| **Undo / redo** | Undo exists. Redo = second stack; clear it on a fresh move. Use the real [Command pattern](../04-behavioral-patterns/04-command.md) with `execute()`/`undo()` if you add other action types (e.g. resign). |
| **Persistence / replay** | `Move` history is already serialisable. Replay = fold moves over an empty board. |
| **Time limit per move** | A `Clock` observer ends the game on timeout, or `Game.play` receives a timestamp (injectable, as in [Parking lot](./01-parking-lot.md)). |
| **Online multiplayer** | `Game` stays the same; add `GameService` + WebSocket layer. This is where LLD hands over to HLD ([real-time communication](../../HLD/03-networking-dns-cdn/05-realtime-communication.md)). |

## 9. Testing approach

| # | Test | Expected |
|---|---|---|
| 1 | Row win: X plays (0,0),(0,1),(0,2) | `WON`, winner X |
| 2 | Column win, main diagonal, anti-diagonal | Each detected exactly at the completing move |
| 3 | Full board, no line | `DRAW` |
| 4 | Move on occupied cell | `InvalidMoveError`, turn unchanged |
| 5 | Move after the game ended | `GameError` |
| 6 | Out-of-range coordinates (−1, N) | `InvalidMoveError` |
| 7 | `undo` after a winning move | Status back to `IN_PROGRESS`, counters restored (replaying wins again) |
| 8 | Wrong player moves | `InvalidMoveError` |
| 9 | Minimax (X) vs Minimax (O) | Always `DRAW` |
| 10 | Property test: random legal games; compare O(1) result with brute-force scan | Always equal |

```python
def test_undo_restores_counters():
    g = Game(ScriptedPlayer("A", Symbol.X, []), ScriptedPlayer("B", Symbol.O, []))
    for rc in [(0, 0), (1, 0), (0, 1)]:
        g.play(*rc)
    g.undo()
    g.play(0, 1); g.play(2, 2)            # O elsewhere
    assert g.play(0, 2) is Status.WON      # X completes row 0 -> counters were consistent
```

## 10. Interview Q&A

**1. How do you detect a win efficiently?**
Keep `rows[N]`, `cols[N]`, `diag`, `anti` with +1/−1 per symbol; after a move check only the touched row/col (and diagonals). O(1) time, O(N) space vs O(N) per move for scanning a row/col or O(N²) for a full scan.

**2. How do you detect a draw?**
`filled == N²` after checking for a win (win has priority — the last cell can win).

**3. What patterns did you use and why?**
Strategy for players, Observer for events, Command-like history for undo. I did *not* use State classes — only three statuses, no per-state behaviour.

**4. How would you implement undo?**
Pop the last `Move`, call `Board.remove` (reverses counters), reset `status`, set the turn to the mover. O(1). Redo uses a second stack.

**5. Explain minimax and its cost.**
Recursively assume both sides play optimally: maximise own score, minimise opponent's. Tic-tac-toe has ≤ 9! = 362,880 leaf sequences (≈ 550k nodes) — trivial; alpha-beta prunes most. For larger boards use depth limits + heuristics.

**6. How would the design change for Connect Four?**
Add gravity (`drop(column)` finds the lowest empty row), a K=4 `WinCondition` scanning four directions from the last move, and a different board shape. `Game`, `Player`, and `Observer` code is unchanged.

**7. Where would you put the "is it a valid move?" logic?**
Cell validity in `Board` (it owns the grid); turn validity in `Game` (it owns the turn). Keeps SRP.

**8. How do you make `Game` testable?**
No I/O inside it. Players are injected; `ScriptedPlayer` replaces stdin; `RandomPlayer` takes a seed. Events go to listeners, not `print`.

**9. How would you let two web clients play?**
`GameService` maps `game_id → Game`; each endpoint calls `game.play(row, col, player)`. Optimistic concurrency via `move_number`. State stored in Redis/DB if servers are stateless. See [WebSockets](../../HLD/03-networking-dns-cdn/05-realtime-communication.md).

**10. Why is `Symbol.O = -1` a good idea (and when is it not)?**
It makes line sums unambiguous. It fails for ≥3 players; use per-player counters.

**11. Singleton `Game`?**
No — many concurrent games; global singleton blocks that and harms tests.

**12. What if `next_move` returns an invalid cell (buggy AI)?**
`Game.play` validates through `Board.place` and raises `InvalidMoveError`; a `Game.run` loop can catch it and forfeit the bot or retry. Never trust a player strategy.

## 11. Common mistakes / red flags

- ❌ Rescanning the entire board for every win check with no mention of complexity.
- ❌ UI and rules mixed (`input()`/`print()` in the `Game` class).
- ❌ Hard-coding 3×3 (`range(3)`) and `XPlayer`/`OPlayer` subclasses.
- ❌ Checking for a draw *before* a win on the final move.
- ❌ Forgetting to flip the turn, or flipping on an invalid move.
- ❌ `undo` that doesn't revert the win counters (leads to phantom wins).
- ⚠️ Over-engineering: a full State pattern or abstract factories for a two-state game.

## 12. Level calibration

| Level | Looks like |
|---|---|
| **Mid** | Board, Player, Game classes; correct rule handling; O(N) win check by scanning; clean separation from the UI. |
| **Senior** | O(1) counter-based detection with explanation, Strategy for human/AI, undo via history, thoughtful validation errors, N×N generality, lock for `play()`, minimax with alpha-beta when asked. |
| **Staff** | Also generalises the rules (`WinCondition`, K-in-a-row, N players), reasons about client/server consistency (move numbers, idempotency), replay/event-sourcing of games, and testing strategy (property tests vs brute force). |

## Sources

- Problem list: [ashishps1/awesome-low-level-design](https://github.com/ashishps1/awesome-low-level-design) (paraphrased; design and code are original).
- OO-design interview practice background: [donnemartin/system-design-primer](https://github.com/donnemartin/system-design-primer).
- Related: [Snake and ladder](./04-snake-and-ladder.md), [Strategy](../04-behavioral-patterns/03-strategy.md), [Command](../04-behavioral-patterns/04-command.md).
