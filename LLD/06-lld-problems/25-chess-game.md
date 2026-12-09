# Design a Chess Game (LLD)

> **Difficulty:** Hard · **Frequently reported at:** Amazon, Microsoft, Adobe, Flipkart (a perennial "design a board game" favourite; also in Grokking-style OOD lists) · **Time budget:** 45–60 min
> **Patterns used:** [Template Method](../04-behavioral-patterns/06-template-method.md) · [Command](../04-behavioral-patterns/04-command.md) · [Memento](../04-behavioral-patterns/09-memento.md) · [Factory Method](../02-creational-patterns/02-factory-method.md) · [Strategy](../04-behavioral-patterns/03-strategy.md) (alternative) · [State](../04-behavioral-patterns/05-state.md) (game status)
> **Roadmap topic mapped:** [Roadmap → LLD map](../07-topic-mapping/01-roadmap-to-lld-map.md)

## 1. Problem statement & clarifying questions

Design a two-player, turn-based chess game: an 8×8 board, six kinds of pieces with different movement rules, legal-move validation, **check / checkmate / stalemate** detection, and **undo**.

Ask the interviewer:

| Question | Why it matters | Assumption used here |
|---|---|---|
| Two humans on one machine, or networked / vs engine? | Decides whether we need sessions, clocks, an AI interface | Two humans via an API; no networking |
| Do we need *all* rules — castling, en passant, promotion? | Special moves are where designs get messy | Yes, all three; **not** threefold repetition / 50-move rule |
| How is a move expressed? | Input parsing and validation boundary | `"e2" -> "e4"` plus optional promotion piece |
| Undo? Redo? Move history / replay? | Drives Command + Memento | Undo (multi-level); history exposed; redo noted as extension |

## 2. Requirements

**Functional**
- Standard initial setup; players alternate (white first).
- Each piece type generates its own moves; sliding pieces are blocked by pieces in the way; captures remove the enemy piece.
- A move is **legal** only if it does not leave the mover's own king in check.
- Special moves: castling (both sides), en passant, pawn promotion (default queen).
- After every move compute status: `ACTIVE`, `CHECK`, `CHECKMATE`, `STALEMATE`.
- Undo any number of moves back to the start.

**Non-functional**
- Rules live in the pieces/rules code, not in `if piece == "knight"` ladders (open/closed).
- Move validation for one move is trivially fast (≤ ~30 candidate moves × 1 simulation each).
- The `Game` API is thread-safe (one writer at a time).
- Easy to unit-test: board can be constructed from arbitrary positions.

**Out of scope:** clocks, repetition/50-move draws, networking, AI, UI.

## 3. Actors & use cases

**Actors:** White player, Black player, (optional) spectator.

Main use cases: **make move**, **list legal moves** (for UI highlighting), **undo**, **query status**.

## 4. Core entities & relationships

```mermaid
classDiagram
    class Game {
        -Board board
        -Color turn
        -GameStatus status
        -list~MoveCommand~ history
        +make_move(src, dst, promotion)
        +undo() bool
        +legal_moves(src) list~Position~
        +in_check(color) bool
    }
    class Board {
        -dict grid
        +en_passant_target Position
        +get(pos) Piece
        +place(pos, piece)
        +remove(pos) Piece
        +copy() Board
    }
    class Piece {
        <<abstract>>
        +Color color
        +bool has_moved
        +attacks(board, pos)* Iterator
        +pseudo_legal(board, pos) list
    }
    class PieceFactory {
        +create(type, color) Piece
    }
    class MoveCommand {
        +execute()
        +undo()
    }
    Game o-- Board
    Game o-- MoveCommand : history stack
    MoveCommand ..> Board : snapshots (Memento)
    Board o-- Piece
    Piece <|-- King
    Piece <|-- Queen
    Piece <|-- Rook
    Piece <|-- Bishop
    Piece <|-- Knight
    Piece <|-- Pawn
    PieceFactory ..> Piece : creates
```

**Responsibilities (SRP view)**

| Class | Single responsibility |
|---|---|
| `Position` | Immutable `(row, col)` value; parse/format `"e4"` |
| `Piece` subclasses | Know *geometry*: which squares they attack / can step to |
| `Board` | Hold the grid, en-passant target, copy/snapshot |
| `is_attacked`, `apply_move` | Stateless rule helpers (shared by real and simulated play) |
| `Game` | Turn order, legality filtering (king safety), status, history |
| `MoveCommand` + `Memento` | Make a move undoable |
| `PieceFactory` | Create pieces for setup and promotion |

## 5. Design decisions & patterns

1. **Template Method for piece movement** ([pattern](../04-behavioral-patterns/06-template-method.md)). `Piece.pseudo_legal()` is the fixed algorithm — "take the squares I attack, drop those holding my own pieces". Subclasses supply only the `attacks()` hook (sliders use direction vectors, knights/kings use offset tables). `Pawn` overrides the skeleton because pawns *move* differently from how they *attack*. This is also why check detection is cheap: **"is square X attacked?"** just asks every enemy piece for `attacks()` — no separate code path for pawns' forward pushes.
2. **Strategy as the alternative** ([pattern](../04-behavioral-patterns/03-strategy.md)). One could inject a `MovementStrategy` (`SlidingStrategy(dirs)`, `StepStrategy(offsets)`) into one concrete `Piece` class. That is better if pieces must change behaviour at runtime (variants, fairy chess) — pieces then become data. I chose inheritance + Template because standard chess has exactly six fixed behaviours and the hierarchy reads naturally in an interview. Say the trade-off out loud.
3. **Legal vs pseudo-legal moves.** Generate pseudo-legal moves per piece, then **simulate** each on a copy of the board and reject those leaving own king attacked. Simple, obviously correct, and handles pins, discovered checks, and "king moves into check" uniformly. Rejected: hand-coded pin tracking (fast but bug-prone).
4. **Checkmate / stalemate** = "side to move has no legal move" combined with "king currently attacked?" (mate) or not (stalemate).
5. **Command + Memento for undo** ([Command](../04-behavioral-patterns/04-command.md), [Memento](../04-behavioral-patterns/09-memento.md)). Every move is a `MoveCommand` with `execute()`/`undo()`. `undo()` restores a **memento** (deep-copied board + turn + status) taken just before execute. Rejected: reverse-applying moves — correct inverse of castling/en passant/promotion/`has_moved` flags is subtle. Snapshots cost ~32 small objects per move; trivial for chess. Mention the memory/time trade-off and the "store deltas" optimisation for engines.
6. **Factory** ([pattern](../02-creational-patterns/02-factory-method.md)) creates pieces for setup and promotion. **State** for game status is an enum recomputed after each move — a full State hierarchy is overkill until you add `Paused`/`DrawOffered`.

## 6. Implementation (Python)

Single file, Python 3.10+, standard library only.

```python
"""Chess LLD: Template Method (pieces), Factory (promotion), Command + Memento (undo)."""
from __future__ import annotations

import copy
import threading
from abc import ABC, abstractmethod
from dataclasses import dataclass
from enum import Enum
from typing import Iterator, Optional


# ----------------------------------------------------------------- basics
class Color(Enum):
    WHITE = "white"
    BLACK = "black"

    @property
    def opponent(self) -> "Color":
        return Color.BLACK if self is Color.WHITE else Color.WHITE


class PieceType(Enum):
    KING = "K"
    QUEEN = "Q"
    ROOK = "R"
    BISHOP = "B"
    KNIGHT = "N"
    PAWN = "P"


class GameStatus(Enum):
    ACTIVE = "active"
    CHECK = "check"
    CHECKMATE = "checkmate"
    STALEMATE = "stalemate"


class InvalidMoveError(Exception):
    pass


@dataclass(frozen=True)
class Position:
    row: int  # 0 = rank 1 (white's back rank)
    col: int  # 0 = file a

    def in_bounds(self) -> bool:
        return 0 <= self.row < 8 and 0 <= self.col < 8

    def offset(self, dr: int, dc: int) -> "Position":
        return Position(self.row + dr, self.col + dc)

    @staticmethod
    def parse(text: str) -> "Position":
        if len(text) != 2 or text[0] not in "abcdefgh" or text[1] not in "12345678":
            raise InvalidMoveError(f"bad square {text!r}")
        return Position(int(text[1]) - 1, ord(text[0]) - ord("a"))

    def __str__(self) -> str:
        return f"{chr(ord('a') + self.col)}{self.row + 1}"


# ----------------------------------------------------------------- pieces
class Piece(ABC):
    """Template Method: pseudo_legal() is the fixed skeleton, attacks() is the hook."""

    type: PieceType

    def __init__(self, color: Color) -> None:
        self.color = color
        self.has_moved = False

    @property
    def symbol(self) -> str:
        s = self.type.value
        return s if self.color is Color.WHITE else s.lower()

    @abstractmethod
    def attacks(self, board: "Board", pos: Position) -> Iterator[Position]:
        """Squares this piece attacks (first blocker included, own pieces included)."""

    def pseudo_legal(self, board: "Board", pos: Position) -> list[Position]:
        """Destinations ignoring whether our own king ends up in check."""
        result = []
        for target in self.attacks(board, pos):
            occupant = board.get(target)
            if occupant is None or occupant.color is not self.color:
                result.append(target)
        return result


class SlidingPiece(Piece):
    directions: list[tuple[int, int]]

    def attacks(self, board, pos):
        for dr, dc in self.directions:
            p = pos.offset(dr, dc)
            while p.in_bounds():
                yield p
                if board.get(p) is not None:  # blocked: stop after the first piece
                    break
                p = p.offset(dr, dc)


class SteppingPiece(Piece):
    offsets: list[tuple[int, int]]

    def attacks(self, board, pos):
        return (q for q in (pos.offset(dr, dc) for dr, dc in self.offsets) if q.in_bounds())


ORTHO = [(1, 0), (-1, 0), (0, 1), (0, -1)]
DIAG = [(1, 1), (1, -1), (-1, 1), (-1, -1)]


class Rook(SlidingPiece):
    type, directions = PieceType.ROOK, ORTHO


class Bishop(SlidingPiece):
    type, directions = PieceType.BISHOP, DIAG


class Queen(SlidingPiece):
    type, directions = PieceType.QUEEN, ORTHO + DIAG


class Knight(SteppingPiece):
    type = PieceType.KNIGHT
    offsets = [(2, 1), (2, -1), (-2, 1), (-2, -1), (1, 2), (1, -2), (-1, 2), (-1, -2)]


class King(SteppingPiece):
    type, offsets = PieceType.KING, ORTHO + DIAG


class Pawn(Piece):
    type = PieceType.PAWN

    @property
    def _dir(self) -> int:
        return 1 if self.color is Color.WHITE else -1

    def attacks(self, board, pos):  # pawns attack diagonally only
        return (q for q in (pos.offset(self._dir, dc) for dc in (-1, 1)) if q.in_bounds())

    def pseudo_legal(self, board, pos):  # override the skeleton: pawn moves differ from attacks
        moves = []
        one = pos.offset(self._dir, 0)
        if one.in_bounds() and board.get(one) is None:
            moves.append(one)
            two = pos.offset(2 * self._dir, 0)
            if not self.has_moved and board.get(two) is None:
                moves.append(two)
        for diag in self.attacks(board, pos):
            occupant = board.get(diag)
            if (occupant is not None and occupant.color is not self.color) or diag == board.en_passant_target:
                moves.append(diag)
        return moves


class PieceFactory:
    """Factory: used for initial setup and for promotion."""

    _registry = {
        PieceType.KING: King, PieceType.QUEEN: Queen, PieceType.ROOK: Rook,
        PieceType.BISHOP: Bishop, PieceType.KNIGHT: Knight, PieceType.PAWN: Pawn,
    }

    @classmethod
    def create(cls, ptype: PieceType, color: Color) -> Piece:
        return cls._registry[ptype](color)


# ----------------------------------------------------------------- board
class Board:
    def __init__(self) -> None:
        self._grid: dict[Position, Piece] = {}
        self.en_passant_target: Optional[Position] = None

    @classmethod
    def standard(cls) -> "Board":
        b = cls()
        back = [PieceType.ROOK, PieceType.KNIGHT, PieceType.BISHOP, PieceType.QUEEN,
                PieceType.KING, PieceType.BISHOP, PieceType.KNIGHT, PieceType.ROOK]
        for col, ptype in enumerate(back):
            b.place(Position(0, col), PieceFactory.create(ptype, Color.WHITE))
            b.place(Position(7, col), PieceFactory.create(ptype, Color.BLACK))
            b.place(Position(1, col), PieceFactory.create(PieceType.PAWN, Color.WHITE))
            b.place(Position(6, col), PieceFactory.create(PieceType.PAWN, Color.BLACK))
        return b

    def get(self, pos: Position) -> Optional[Piece]:
        return self._grid.get(pos)

    def place(self, pos: Position, piece: Piece) -> None:
        self._grid[pos] = piece

    def remove(self, pos: Position) -> Optional[Piece]:
        return self._grid.pop(pos, None)

    def pieces(self, color: Color) -> list[tuple[Position, Piece]]:
        return [(p, pc) for p, pc in self._grid.items() if pc.color is color]

    def find_king(self, color: Color) -> Position:
        for pos, pc in self._grid.items():
            if pc.color is color and pc.type is PieceType.KING:
                return pos
        raise RuntimeError("king missing")

    def copy(self) -> "Board":  # also the Memento snapshot
        return copy.deepcopy(self)

    def render(self) -> str:
        cell = lambda r, c: self.get(Position(r, c)).symbol if self.get(Position(r, c)) else "."
        rows = [f"{r + 1} " + " ".join(cell(r, c) for c in range(8)) for r in range(7, -1, -1)]
        return "\n".join(rows + ["  a b c d e f g h"])


# ------------------------------------------------------- rules (stateless)
def is_attacked(board: Board, pos: Position, by: Color) -> bool:
    return any(pos in piece.attacks(board, sq) for sq, piece in board.pieces(by))


def apply_move(board: Board, src: Position, dst: Position, promotion: Optional[PieceType]) -> Optional[Piece]:
    """Mutates board, handling castling / en passant / promotion. Returns captured piece."""
    piece = board.remove(src)
    captured = board.get(dst)
    was_pawn = piece.type is PieceType.PAWN
    if was_pawn and src.col != dst.col and captured is None:  # en passant
        captured = board.remove(Position(src.row, dst.col))
    if piece.type is PieceType.KING and abs(dst.col - src.col) == 2:  # castling: move the rook too
        kingside = dst.col > src.col
        rook = board.remove(Position(src.row, 7 if kingside else 0))
        rook.has_moved = True
        board.place(Position(src.row, 5 if kingside else 3), rook)
    if was_pawn and dst.row in (0, 7):  # promotion
        piece = PieceFactory.create(promotion or PieceType.QUEEN, piece.color)
    piece.has_moved = True
    board.place(dst, piece)
    board.en_passant_target = Position((src.row + dst.row) // 2, src.col) if was_pawn and abs(dst.row - src.row) == 2 else None
    return captured


# ----------------------------------------------------- Command + Memento
@dataclass
class Memento:
    board: Board
    turn: Color
    status: GameStatus


class MoveCommand:
    def __init__(self, game: "Game", src: Position, dst: Position, promotion: Optional[PieceType]) -> None:
        self.game, self.src, self.dst, self.promotion = game, src, dst, promotion
        self._memento: Optional[Memento] = None
        self.captured: Optional[Piece] = None

    def execute(self) -> None:
        g = self.game
        self._memento = Memento(g.board.copy(), g.turn, g.status)
        self.captured = apply_move(g.board, self.src, self.dst, self.promotion)
        g.turn = g.turn.opponent
        g._refresh_status()

    def undo(self) -> None:
        g = self.game
        g.board, g.turn, g.status = self._memento.board, self._memento.turn, self._memento.status


# ----------------------------------------------------------------- game
class Game:
    def __init__(self, white: str = "Alice", black: str = "Bob") -> None:
        self.players = {Color.WHITE: white, Color.BLACK: black}
        self.board = Board.standard()
        self.turn = Color.WHITE
        self.status = GameStatus.ACTIVE
        self._history: list[MoveCommand] = []
        self._lock = threading.RLock()

    def in_check(self, color: Color, board: Optional[Board] = None) -> bool:
        b = board or self.board
        return is_attacked(b, b.find_king(color), color.opponent)

    def legal_moves(self, src: Position) -> list[Position]:
        piece = self.board.get(src)
        if piece is None:
            return []
        candidates = piece.pseudo_legal(self.board, src)
        if piece.type is PieceType.KING:
            candidates += self._castling_targets(src, piece)
        return [d for d in candidates if not self._leaves_king_in_check(src, d, piece.color)]

    def _castling_targets(self, src: Position, king: Piece) -> list[Position]:
        if king.has_moved or self.in_check(king.color):
            return []
        targets = []
        for rook_col, between, path in ((7, [5, 6], [5, 6]), (0, [1, 2, 3], [3, 2])):
            rook = self.board.get(Position(src.row, rook_col))
            if rook is None or rook.type is not PieceType.ROOK or rook.has_moved:
                continue
            if any(self.board.get(Position(src.row, c)) for c in between):
                continue
            if any(is_attacked(self.board, Position(src.row, c), king.color.opponent) for c in path):
                continue
            targets.append(Position(src.row, 6 if rook_col == 7 else 2))
        return targets

    def _leaves_king_in_check(self, src: Position, dst: Position, color: Color) -> bool:
        sim = self.board.copy()
        apply_move(sim, src, dst, PieceType.QUEEN)
        return self.in_check(color, sim)

    def _has_any_legal_move(self, color: Color) -> bool:
        return any(self.legal_moves(pos) for pos, _ in self.board.pieces(color))

    def _refresh_status(self) -> None:
        checked = self.in_check(self.turn)
        can_move = self._has_any_legal_move(self.turn)
        if not can_move:
            self.status = GameStatus.CHECKMATE if checked else GameStatus.STALEMATE
        else:
            self.status = GameStatus.CHECK if checked else GameStatus.ACTIVE

    def make_move(self, src: str, dst: str, promotion: Optional[PieceType] = None) -> GameStatus:
        with self._lock:
            if self.status in (GameStatus.CHECKMATE, GameStatus.STALEMATE):
                raise InvalidMoveError("game is over")
            s, d = Position.parse(src), Position.parse(dst)
            piece = self.board.get(s)
            if piece is None or piece.color is not self.turn:
                raise InvalidMoveError(f"{src}: no {self.turn.value} piece to move")
            if d not in self.legal_moves(s):
                raise InvalidMoveError(f"{src}->{dst} is illegal")
            cmd = MoveCommand(self, s, d, promotion)
            cmd.execute()
            self._history.append(cmd)
            return self.status

    def undo(self) -> bool:
        with self._lock:
            if not self._history:
                return False
            self._history.pop().undo()
            return True


def _show(game: Game, label: str) -> None:
    print(f"--- {label} | turn={game.turn.value} status={game.status.value}\n{game.board.render()}")


if __name__ == "__main__":
    g = Game()
    print("Legal moves for knight b1:", sorted(str(p) for p in g.legal_moves(Position.parse("b1"))))
    for mv in [("f2", "f3"), ("e7", "e5"), ("g2", "g4")]:
        g.make_move(*mv)
    try:
        g.make_move("a2", "a5")
    except InvalidMoveError as exc:
        print("Rejected:", exc)
    print("Black plays Qh4#  ->", g.make_move("d8", "h4").value)
    _show(g, "Fool's mate")
    try:
        g.make_move("a2", "a3")
    except InvalidMoveError as exc:
        print("Rejected:", exc)
    g.undo()
    print(f"after undo: turn={g.turn.value} status={g.status.value}, queen back on d8:",
          g.board.get(Position.parse("d8")).symbol)
```

**Demo output (real run):**

```text
Legal moves for knight b1: ['a3', 'c3']
Rejected: a2: no black piece to move
Black plays Qh4#  -> checkmate
--- Fool's mate | turn=white status=checkmate
8 r n b . k b n r
7 p p p p . p p p
6 . . . . . . . .
5 . . . . p . . .
4 . . . . . . P q
3 . . . . . P . .
2 P P P P P . . P
1 R N B Q K B N R
  a b c d e f g h
Rejected: game is over
after undo: turn=black status=active, queen back on d8: q
```

**Walk-through:** the knight's legal moves from the start are `a3`/`c3` (own pawn blocks `d2`); `a2→a5` is rejected (Black's turn); `Qh4` after `f3`/`g4` is **checkmate** (Fool's Mate); `undo()` restores board, turn and status from the memento.

## 7. Concurrency & consistency considerations

- A `Game` is a small piece of **shared mutable state**: `board`, `turn`, `status`, `history`. `make_move` and `undo` are compound read-modify-write operations, so they take a single `threading.RLock` (re-entrant because validation calls helper methods). Two clients racing to move the same side get exactly one success and one `InvalidMoveError` ("not your turn").
- `legal_moves` is read-only but reads `board`; for a UI polling it while another thread moves, either take the lock too or return an immutable snapshot (`board.copy()`).
- Simulation uses `board.copy()` so it never mutates the live board — no "undo the simulation" bugs, no lock held across slow work beyond the board copy.
- In a **networked** version the server is the single source of truth; clients send `(game_id, move, expected_move_number)` and the server rejects stale moves (optimistic concurrency). See also [concurrency fundamentals](../05-concurrency/01-concurrency-fundamentals.md).

## 8. Extensibility — "what if the interviewer adds…"

| Follow-up | How the design absorbs it |
|---|---|
| **Redo** | Keep a second stack: `undo()` moves the command to `_redo`; `redo()` re-executes it (commands already carry src/dst/promotion). A new move clears `_redo`. |
| **Draw rules** (threefold repetition, 50-move, insufficient material) | Add a position hash (piece placement + turn + castling rights + en-passant) to the memento; `_refresh_status` consults a list of `DrawRule` objects (Strategy / Chain of Responsibility). |
| **AI opponent** | A `Player` interface with `choose_move(game)`; the AI uses `legal_moves` + `board.copy()` for search. Legal move generation is already isolated from I/O. |

## 9. Testing approach

| Test | Intent |
|---|---|
| Fool's Mate → `CHECKMATE`, then `undo()` → `ACTIVE`, turn restored | End-to-end + Memento |

Also add: castling through an attacked square is refused, stalemate (K+Q vs K, black to move), promotion defaults to queen, wrong-turn → `InvalidMoveError`.

Because `Board` is directly constructible, each test builds the exact position it needs.

```python
import unittest

from chess_game import Board, Color, Game, GameStatus, Position, King, Queen, Rook


def pos(s):
    return Position.parse(s)


class ChessTests(unittest.TestCase):
    def test_pinned_piece_cannot_move(self):
        g = Game()
        g.board = Board()
        g.board.place(pos("e1"), King(Color.WHITE))
        g.board.place(pos("e2"), Rook(Color.WHITE))          # pinned along the e-file...
        g.board.place(pos("e8"), Rook(Color.BLACK))
        g.board.place(pos("a8"), King(Color.BLACK))
        self.assertNotIn(pos("a2"), g.legal_moves(pos("e2")))  # ...so sideways moves are illegal
        self.assertIn(pos("e5"), g.legal_moves(pos("e2")))     # staying on the file is fine

    def test_fools_mate_and_undo(self):
        g = Game()
        for mv in [("f2", "f3"), ("e7", "e5"), ("g2", "g4"), ("d8", "h4")]:
            g.make_move(*mv)
        self.assertIs(g.status, GameStatus.CHECKMATE)
        self.assertTrue(g.undo())
        self.assertIs(g.status, GameStatus.ACTIVE)
        self.assertIs(g.turn, Color.BLACK)


if __name__ == "__main__":
    unittest.main()
```

```text
Ran 2 tests in 0.007s
OK
```

## 10. Interview Q&A

**Q1. How do you detect checkmate?**
After a move, switch to the opponent and check (a) is their king attacked, (b) do they have any legal move. Attacked + no legal move = checkmate; not attacked + no legal move = stalemate. Cost: up to ~16 pieces × ~28 moves × (board copy ≈ 32 objects + one attack scan ≈ 16 pieces) — roughly O(P·M·P) ≈ tens of thousands of cheap operations, fine for a human game. Engines use bitboards and incremental updates.

**Q2. Why generate pseudo-legal moves and then filter?**
It decouples *geometry* (per-piece, local) from *king safety* (global, needs the whole board). One filter handles pins, discovered checks and king-into-check. The alternative (pin maps) is faster but more code and more bugs.

**Q3. How would you add a new piece type?**
Subclass `Piece`, implement `attacks()`, register it in `PieceFactory`. Nothing else changes — open/closed. If it also moves differently from how it attacks, override `pseudo_legal` like `Pawn`.

**Q4. Template Method vs Strategy for movement — which and why?**
Template (inheritance) when the set of piece types is closed and behaviour is fixed; Strategy (composition) when behaviours must be swapped/combined at runtime or you want data-driven pieces (e.g. JSON-defined variants). Strategy costs an extra object per piece and slightly more indirection.

**Q5. How does undo work, and what is its complexity?**
Each `MoveCommand.execute()` stores a `Memento` (deep copy of the board) first. Undo is O(1) pointer swaps; execute pays O(32) to snapshot. Memory O(n·32) for n moves — fine. Alternative: store only the *delta* (moved piece, captured piece, old `has_moved` flags, old en-passant target) for O(1) space per move; more error-prone.

**Q6. How do you handle en passant and castling rights without extra flags?**
Castling rights = "king and that rook have `has_moved == False`". En passant = `Board.en_passant_target`, set only by a pawn double-step and cleared by every other move. Both are captured in the memento because they live on the board/pieces.

**Q7. Where do you put `is_attacked`: Board, Game or Piece?**
It needs the whole board and every enemy piece's `attacks()` — a stateless rule function over a `Board` keeps `Piece` ignorant of the board's global state and lets the simulation reuse it. Putting it on `Game` would tie simulation to the live game's state.

**Q8. How do you make it thread-safe?**
One `RLock` per `Game` around `make_move`/`undo`; simulation works on copies; multiple games don't contend. In a service, use optimistic `expected_move_number` so stale clients fail fast.

## 11. Common mistakes / red flags

- ❌ Forgetting that **pawns attack diagonally but move straight** → wrong check detection.
- ❌ Validating king safety by mutating the live board and "undoing" manually (leaves corrupted state on exceptions).
- ❌ Treating checkmate as "king is in check and can't move" — ignores blocking/capturing the checker.
- ❌ Undo that forgets turn, status, `has_moved`, or the en-passant target.

## 12. Level calibration

| Level | What the answer looks like |
|---|---|
| **Mid (SDE-2)** | Board/Piece/Player/Game classes, polymorphic `can_move`, basic turn handling, check detection by scanning; may skip castling/en passant. Correct class diagram. |
| **Senior** | Separates pseudo-legal from legal, simulates for king safety, handles all special moves, Command+Memento undo, thread-safety, tests with constructed positions; names Template vs Strategy trade-offs. |
| **Staff** | Discusses bitboards/incremental attack maps, delta-based undo, draw rules via pluggable strategies, server-authoritative networked play with optimistic concurrency, replay/persistence (FEN/PGN), AI interface boundaries. |

---

**Sources / further reading (paraphrased, not copied):** [ashishps1/awesome-low-level-design](https://github.com/ashishps1/awesome-low-level-design) (chess problem listing), [donnemartin/system-design-primer](https://github.com/donnemartin/system-design-primer) (OOD section), [Chess Programming Wiki](https://www.chessprogramming.org/) (attack/legality concepts).
