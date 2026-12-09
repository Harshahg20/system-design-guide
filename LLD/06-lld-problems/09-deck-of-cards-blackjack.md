# Design a Deck of Cards and Blackjack (LLD)

> **Difficulty:** Easy–Medium · **Frequently reported at:** Amazon, Microsoft, Goldman Sachs, Citadel-style OOD screens (the "Deck of cards / Blackjack" prompt is a classic from the Cracking-the-Coding-Interview OOD chapter and Grokking OOD lists) · **Time budget:** 45 min
> **Patterns used:** [Template Method](../04-behavioral-patterns/06-template-method.md) (round skeleton), [Strategy](../04-behavioral-patterns/03-strategy.md) (player/dealer decisions), [Factory Method](../02-creational-patterns/02-factory-method.md) (deck builders), [State](../04-behavioral-patterns/05-state.md) (round phases, light) · **Roadmap topic mapped:** [Roadmap → LLD map](../07-topic-mapping/01-roadmap-to-lld-map.md)

## 1. Problem statement & clarifying questions

> "Design a generic deck of cards, then build Blackjack on top of it."

| Group | Question | Assumption |
|---|---|---|
| Deck | Standard 52 cards? Jokers? Multiple decks (shoe)? | 52 cards; **N decks** supported; no jokers by default |
| Generality | Should the card model be reusable for Poker/Bridge? | **Yes** — `Card`, `Deck`, `Hand` know nothing about Blackjack |
| Shuffle | Fair shuffle? Testable? | Fisher–Yates (`random.shuffle`) with an **injectable RNG** |
| Blackjack rules | Dealer stands on all 17s or hits soft 17? | Pluggable (`StandOnAll17` default, `HitSoft17`) |
| Ace | 1 or 11? | Best total ≤ 21 (soft/hard hands) |
| Actions | Hit, stand, double down? Split/insurance/surrender? | Hit, stand, double; split/insurance are follow-ups |
| Players | One or many? Computer players? | Many; each has a **decision strategy** (human/bot) |
| Money | Betting and payouts? | Chips; blackjack pays **3:2**, win 1:1, push returns bet |
| Concurrency | Multiple tables sharing a shoe? | Dealing must be thread-safe |

## 2. Requirements (functional / non-functional / out of scope)

**Functional**
1. Model suits, ranks, cards, decks (1..N), shuffling, dealing; error when empty.
2. A `Hand` computes its Blackjack value with soft aces; detects bust and natural blackjack.
3. A round: bets → initial deal (player, dealer, player, dealer) → each player acts → dealer plays by rule → settle.
4. Player actions: hit, stand, double down (one card, double bet).
5. Payouts: blackjack 3:2, win 1:1, push refund, loss forfeits.
6. Dealer does not draw if every player has busted or has a natural.
7. Pluggable strategies for players and the dealer rule.

**Non-functional**
- Generic card model reused by other games.
- Deterministic tests via rigged decks (`parse("AS 10H ...")`) and seeded RNG.
- Thread-safe dealing from a shared shoe.

**Out of scope**: split pairs, insurance, surrender, side bets, networking/UI, card counting detection.

## 3. Actors & use cases

| Actor | Use cases |
|---|---|
| **Player (human/bot)** | Place bet · Hit · Stand · Double |

```mermaid
stateDiagram-v2
    [*] --> BETTING
    BETTING --> DEALING: bets placed
    DEALING --> PLAYER_TURNS: 2 cards each
    PLAYER_TURNS --> DEALER_TURN: all players stood / busted / doubled
    DEALER_TURN --> SETTLEMENT: dealer stands or busts
    PLAYER_TURNS --> SETTLEMENT: everyone bust or natural
    SETTLEMENT --> [*]
```

## 4. Core entities & relationships

```mermaid
classDiagram
    class Card {
        +Rank rank
        +Suit suit
    }
    class Deck {
        +shuffle()
        +deal() Card
        +remaining() int
    }
    class Hand {
        +cards
        +add(card) +total() tuple
        +is_bust
        +is_blackjack
    }
    class Player {
        +name
        +chips
        +bet
        +hand
        +strategy
    }
    class PlayerStrategy {
        <<interface>>
        +decide(hand, dealer_up, can_double) Action
    }
    class DealerRule {
        <<interface>>
        +should_hit(hand) bool
    }
    class CardGame {
        <<abstract>>
        +play_round()
        +place_bets()
        +deal_initial()
        +play_turns()
        +settle()
    }
    class Blackjack
    class Action {
        <<enumeration>>
        HIT
        STAND
        DOUBLE
    }
    class Outcome {
        <<enumeration>>
        BLACKJACK
        WIN
        PUSH
        LOSE
    }
    Card --> Suit
    Card --> Rank
    Deck "1" o-- "52 x N" Card
    Hand "1" o-- "many" Card
    Player *-- Hand
    Player o-- PlayerStrategy
    CardGame <|-- Blackjack
    Blackjack o-- Deck
    Blackjack o-- Player
    Blackjack o-- DealerRule
    Blackjack *-- Hand : dealer hand
    PlayerStrategy <|.. ScriptedStrategy
    PlayerStrategy <|.. ThresholdStrategy
    PlayerStrategy <|.. BasicStrategy
    DealerRule <|.. StandOnAll17
    DealerRule <|.. HitSoft17
```

| Class | Responsibility |
|---|---|
| `Card` | Immutable (rank, suit); no game values |
| `Deck` | Ordered pile; shuffle/deal; thread-safe cursor |
| `Hand` | Blackjack scoring (soft/hard ace logic) |
| `Player` | Chips, current bet, hand, decision strategy |
| `PlayerStrategy` / `DealerRule` | Decisions — human, scripted, basic strategy; dealer thresholds |
| `CardGame` | Template for any round-based card game |
| `Blackjack` | Rules and settlement |

## 5. Design decisions & patterns

| Decision | Choice | Why | Rejected |
|---|---|---|---|
| Card value | Computed in the **game/hand**, not in `Card` | An Ace is 11/1 in Blackjack, 14 in Poker, low in some games. Value is *game-specific* | `Card.value` baked-in |
| Round flow | **[Template Method](../04-behavioral-patterns/06-template-method.md)** (`CardGame.play_round`) | Poker/Baccarat share "bets → deal → turns → settle"; each overrides steps | Copy/paste game loops |
| Decisions | **[Strategy](../04-behavioral-patterns/03-strategy.md)** for players and dealer rule | Human, scripted test, "mimic dealer", basic strategy are interchangeable; soft-17 rule is a one-method variant | `if player.is_bot` / casino-rule flags |


## 6. Implementation (Python)

Save as `blackjack.py`, run `python3 blackjack.py`.

```python
"""Deck of Cards + Blackjack LLD - generic card model, Template Method round,
Strategy for player/dealer decisions, shoe with reshuffle, thread-safe dealing."""
from __future__ import annotations

import random
import threading
from abc import ABC, abstractmethod
from dataclasses import dataclass
from enum import Enum
from typing import Optional


class Suit(Enum):
    SPADES = "♠"
    HEARTS = "♥"
    DIAMONDS = "♦"
    CLUBS = "♣"


class Rank(Enum):
    TWO = "2"; THREE = "3"; FOUR = "4"; FIVE = "5"; SIX = "6"; SEVEN = "7"; EIGHT = "8"; NINE = "9"
    TEN = "10"; JACK = "J"; QUEEN = "Q"; KING = "K"; ACE = "A"


@dataclass(frozen=True)
class Card:
    rank: Rank
    suit: Suit

    def __str__(self) -> str:
        return f"{self.rank.value}{self.suit.value}"


def parse(spec: str) -> list[Card]:
    """'AS 10H' -> cards; handy for rigged decks in tests. Suits: S H D C."""
    m = {"S": Suit.SPADES, "H": Suit.HEARTS, "D": Suit.DIAMONDS, "C": Suit.CLUBS}
    return [Card(Rank(tok[:-1]), m[tok[-1]]) for tok in spec.split()]


class EmptyDeckError(Exception): ...


# ---------- Deck / Shoe ----------
class Deck:
    """Ordered pile; deal() is thread-safe. Generic: knows nothing about Blackjack."""
    def __init__(self, cards: list[Card], rng: Optional[random.Random] = None):
        self._cards, self._pos, self._rng = list(cards), 0, rng or random.Random()
        self._lock = threading.Lock()

    @staticmethod
    def standard(decks: int = 1, rng: Optional[random.Random] = None) -> "Deck":
        d = Deck([Card(r, s) for _ in range(decks) for s in Suit for r in Rank], rng)
        d.shuffle()
        return d

    def shuffle(self) -> None:
        with self._lock:
            self._rng.shuffle(self._cards)
            self._pos = 0

    def remaining(self) -> int:
        return len(self._cards) - self._pos

    def deal(self) -> Card:
        with self._lock:                                  # check-then-act on the cursor must be atomic
            if self._pos >= len(self._cards):
                raise EmptyDeckError("no cards left")
            c = self._cards[self._pos]
            self._pos += 1
            return c


# ---------- Hand ----------
class Hand:
    def __init__(self):
        self.cards: list[Card] = []

    def add(self, c: Card) -> None:
        self.cards.append(c)

    @staticmethod
    def card_value(c: Card) -> int:
        if c.rank is Rank.ACE:
            return 11
        return 10 if c.rank in (Rank.TEN, Rank.JACK, Rank.QUEEN, Rank.KING) else int(c.rank.value)

    def total(self) -> tuple[int, bool]:
        """Best total <= 21 if possible; second item = hand is 'soft' (an ace still counts 11)."""
        total = sum(self.card_value(c) for c in self.cards)
        aces = sum(1 for c in self.cards if c.rank is Rank.ACE)
        while total > 21 and aces:
            total -= 10                                   # demote one ace from 11 to 1
            aces -= 1
        return total, aces > 0

    @property
    def value(self) -> int: return self.total()[0]
    @property
    def is_bust(self) -> bool: return self.value > 21
    @property
    def is_blackjack(self) -> bool: return len(self.cards) == 2 and self.value == 21

    def __str__(self) -> str:
        return " ".join(map(str, self.cards)) + f" ({self.value})"


# ---------- Strategies ----------
class Action(Enum):
    HIT = 1
    STAND = 2
    DOUBLE = 3


class PlayerStrategy(ABC):
    @abstractmethod
    def decide(self, hand: Hand, dealer_up: Card, can_double: bool) -> Action: ...


class ScriptedStrategy(PlayerStrategy):
    def __init__(self, actions: list[Action]):
        self._actions = list(actions)

    def decide(self, hand, dealer_up, can_double):
        return self._actions.pop(0) if self._actions else Action.STAND


class ThresholdStrategy(PlayerStrategy):                 # "mimic the dealer"
    def __init__(self, stand_on: int = 17):
        self.stand_on = stand_on

    def decide(self, hand, dealer_up, can_double):
        return Action.STAND if hand.value >= self.stand_on else Action.HIT


class BasicStrategy(PlayerStrategy):
    """Compact (not exhaustive) basic-strategy approximation without splits."""
    def decide(self, hand, dealer_up, can_double):
        total, soft = hand.total()
        up = Hand.card_value(dealer_up)
        if soft:
            if total >= 19: return Action.STAND
            if total == 18: return Action.STAND if up <= 8 else Action.HIT
            return Action.DOUBLE if can_double and 5 <= up <= 6 and total >= 15 else Action.HIT
        if total >= 17: return Action.STAND
        if total >= 13: return Action.STAND if up <= 6 else Action.HIT
        if total == 12: return Action.STAND if 4 <= up <= 6 else Action.HIT
        if total == 11: return Action.DOUBLE if can_double else Action.HIT
        if total == 10: return Action.DOUBLE if can_double and up <= 9 else Action.HIT
        if total == 9: return Action.DOUBLE if can_double and 3 <= up <= 6 else Action.HIT
        return Action.HIT


class DealerRule(ABC):
    @abstractmethod
    def should_hit(self, hand: Hand) -> bool: ...


class StandOnAll17(DealerRule):
    def should_hit(self, hand): return hand.value < 17


class HitSoft17(DealerRule):
    def should_hit(self, hand):
        total, soft = hand.total()
        return total < 17 or (total == 17 and soft)


# ---------- Players ----------
class Outcome(Enum):
    BLACKJACK = "BLACKJACK (3:2)"
    WIN = "WIN"
    PUSH = "PUSH"
    LOSE = "LOSE"


class Player:
    def __init__(self, name: str, chips: int, strategy: PlayerStrategy):
        self.name, self.chips, self.strategy = name, chips, strategy
        self.hand, self.bet = Hand(), 0


# ---------- Template Method: a round of any card game ----------
class CardGame(ABC):
    def play_round(self) -> None:                          # the invariant skeleton
        self.place_bets()
        self.deal_initial()
        self.play_turns()
        self.settle()

    @abstractmethod
    def place_bets(self) -> None: ...
    @abstractmethod
    def deal_initial(self) -> None: ...
    @abstractmethod
    def play_turns(self) -> None: ...
    @abstractmethod
    def settle(self) -> None: ...


class Blackjack(CardGame):
    def __init__(self, players: list[Player], deck: Deck, bet: int = 10,
                 dealer_rule: DealerRule = StandOnAll17(), verbose: bool = True, reshuffle_below: int = 15):
        self.players, self.deck, self.bet = players, deck, bet
        self.dealer_rule, self.verbose = dealer_rule, verbose
        self.dealer = Hand()
        self.results: dict[str, Outcome] = {}
        self._reshuffle_below = reshuffle_below

    def _say(self, msg: str) -> None:
        if self.verbose:
            print(msg)

    def place_bets(self):
        if self.deck.remaining() < self._reshuffle_below:   # cut-card behaviour
            self.deck.shuffle()
        for p in self.players:
            p.hand, p.bet = Hand(), min(self.bet, p.chips)
            p.chips -= p.bet
        self.dealer = Hand()

    def deal_initial(self):
        for _ in range(2):
            for p in self.players:
                p.hand.add(self.deck.deal())
            self.dealer.add(self.deck.deal())
        self._say(f"  dealer shows {self.dealer.cards[0]}")

    def play_turns(self):
        up = self.dealer.cards[0]
        for p in self.players:
            first = True
            while not p.hand.is_bust and not p.hand.is_blackjack:
                can_double = first and p.chips >= p.bet
                act = p.strategy.decide(p.hand, up, can_double)
                first = False
                if act is Action.DOUBLE and can_double:
                    p.chips -= p.bet; p.bet *= 2
                    p.hand.add(self.deck.deal())
                    break                                    # one card only
                if act is Action.HIT or act is Action.DOUBLE:
                    p.hand.add(self.deck.deal())
                else:
                    break
            self._say(f"  {p.name}: {p.hand}")
        if any(not p.hand.is_bust and not p.hand.is_blackjack for p in self.players):
            while self.dealer_rule.should_hit(self.dealer):
                self.dealer.add(self.deck.deal())
        self._say(f"  dealer: {self.dealer}")

    def settle(self):
        d = self.dealer
        for p in self.players:
            h = p.hand
            if h.is_bust:
                out = Outcome.LOSE
            elif h.is_blackjack and not d.is_blackjack:
                out = Outcome.BLACKJACK
            elif d.is_bust or h.value > d.value:
                out = Outcome.WIN
            elif h.value == d.value and not (d.is_blackjack and not h.is_blackjack):
                out = Outcome.PUSH
            else:
                out = Outcome.LOSE
            payout = {Outcome.BLACKJACK: p.bet * 5 // 2, Outcome.WIN: p.bet * 2,
                      Outcome.PUSH: p.bet, Outcome.LOSE: 0}[out]
            p.chips += payout
            self.results[p.name] = out
            self._say(f"  -> {p.name}: {out.value}, bet {p.bet}, chips now {p.chips}")


def scenario(title: str, cards: str, actions: list[Action], rule: DealerRule = StandOnAll17()) -> None:
    print(f"* {title}")
    p = Player("Pat", 100, ScriptedStrategy(actions))
    Blackjack([p], Deck(parse(cards)), dealer_rule=rule, reshuffle_below=0).play_round()   # rigged: never reshuffle


if __name__ == "__main__":
    # deal order: player, dealer, player, dealer, then draws
    scenario("natural blackjack pays 3:2", "AS 9D KH 7C", [])
    scenario("player busts on a hit", "10S 6D 6H 10C KD", [Action.HIT])
    scenario("dealer busts", "10S 6D 9H 10C 8C", [Action.STAND])
    scenario("push at 18", "10S 10D 8H 8C", [Action.STAND])
    scenario("double down on 11", "5S 10D 6H 7C KD", [Action.DOUBLE])
    scenario("dealer A+6 with StandOnAll17: stands on 17", "10S AD 9H 6C 3S", [Action.STAND])
    scenario("same cards, HitSoft17: dealer draws to 20", "10S AD 9H 6C 3S", [Action.STAND], HitSoft17())

    d = Deck.standard(rng=random.Random(1))
    seen = [d.deal() for _ in range(52)]
    print(f"\ndeck check: 52 dealt, {len(set(seen))} unique; next deal -> ", end="")
    try:
        d.deal()
    except EmptyDeckError as e:
        print("EmptyDeckError:", e)

    # simulation: how much does strategy matter? (6-deck shoe, seeded, 20k rounds, flat bet 10)
    for name, strat in (("dealer-mimic (stand on 17)", ThresholdStrategy(17)),
                        ("stand on 12+ (timid)", ThresholdStrategy(12)),
                        ("basic strategy (approx.)", BasicStrategy())):
        pl = Player("bot", 10**9, strat)
        game = Blackjack([pl], Deck.standard(6, random.Random(42)), verbose=False)
        wagered = 0
        for _ in range(20_000):
            game.play_round()
            wagered += pl.bet
        print(f"{name:<28} net per 100 wagered: {100 * (pl.chips - 10**9) / wagered:+.1f}")

    # concurrency: 8 tables deal from ONE shared shoe at the same time; no card is dealt twice
    shared = Deck.standard(1, random.Random(3))
    got, lock = [], threading.Lock()
    def table():
        mine = []
        try:
            while True:
                mine.append(shared.deal())
        except EmptyDeckError:
            pass
        with lock:
            got.extend(mine)
    ts = [threading.Thread(target=table) for _ in range(8)]
    [t.start() for t in ts]; [t.join() for t in ts]
    print(f"8 threads drained the deck: {len(got)} cards total, {len(set(got))} unique")
```

**Demo output (real run):**

```text
* natural blackjack pays 3:2
  dealer shows 9♦
  Pat: A♠ K♥ (21)
  dealer: 9♦ 7♣ (16)
  -> Pat: BLACKJACK (3:2), bet 10, chips now 115
* player busts on a hit
  dealer shows 6♦
  Pat: 10♠ 6♥ K♦ (26)
  dealer: 6♦ 10♣ (16)
  -> Pat: LOSE, bet 10, chips now 90
* dealer busts
  dealer shows 6♦
  Pat: 10♠ 9♥ (19)
  dealer: 6♦ 10♣ 8♣ (24)
  -> Pat: WIN, bet 10, chips now 110
* push at 18
  dealer shows 10♦
  Pat: 10♠ 8♥ (18)
  dealer: 10♦ 8♣ (18)
  -> Pat: PUSH, bet 10, chips now 100
* double down on 11
  dealer shows 10♦
  Pat: 5♠ 6♥ K♦ (21)
  dealer: 10♦ 7♣ (17)
  -> Pat: WIN, bet 20, chips now 120
* dealer A+6 with StandOnAll17: stands on 17
  dealer shows A♦
  Pat: 10♠ 9♥ (19)
  dealer: A♦ 6♣ (17)
  -> Pat: WIN, bet 10, chips now 110
* same cards, HitSoft17: dealer draws to 20
  dealer shows A♦
  Pat: 10♠ 9♥ (19)
  dealer: A♦ 6♣ 3♠ (20)
  -> Pat: LOSE, bet 10, chips now 90

deck check: 52 dealt, 52 unique; next deal -> EmptyDeckError: no cards left
dealer-mimic (stand on 17)   net per 100 wagered: -6.1
stand on 12+ (timid)         net per 100 wagered: -8.3
basic strategy (approx.)     net per 100 wagered: -1.1
8 threads drained the deck: 52 cards total, 52 unique
```

Notes: each scenario uses a rigged deck (deal order = player, dealer, player, dealer, then draws). The same cards produce different results under `StandOnAll17` vs `HitSoft17` (dealer A+6 stands on 17 and loses to 19, or draws to 20 and wins). In the seeded 20 000-round simulation, flat betting with a dealer-mimic strategy loses roughly 6 per 100 wagered, a timid strategy more, and the approximate basic strategy (hits/stands/doubles by table, no splits) about 1 — consistent with the well-known ordering (the exact figure depends on rules and seed; the sample is small enough to carry a standard error of roughly ±1). The threaded test shows eight tables draining one deck never receive the same card twice.

## 7. Concurrency & consistency considerations

- **Shared shoe.** `Deck.deal()` reads `_pos`, returns the card, then increments. Without a lock two threads can read the same position and deal the *same card* — a duplicate in a real game. The lock makes check-then-increment atomic (see demo: 8 threads, 52 unique cards).
- **Shuffle vs deal.** `shuffle()` also takes the lock, so it can't interleave with a deal.
- **Per-table game state.** A `Blackjack` instance isn't thread-safe by itself — each table is meant to be driven by one thread/actor. Parallelism comes from many tables, each with its own state; they only contend on a shared shoe if you share one (casinos don't; each table has its own shoe).
- **Chips/wallet.** In a real system, bets debit a wallet *service* with idempotent transactions (`bet_id`) — see [digital wallet](./22-digital-wallet.md). The in-memory `chips` integer is only the table's view.
- See [Concurrency fundamentals](../05-concurrency/01-concurrency-fundamentals.md).

## 8. Extensibility — "what if the interviewer adds…"

| Follow-up | How the design absorbs it |
|---|---|
| **Other games (Poker, Baccarat, War)** | Reuse `Card`, `Deck`, `Hand` base; subclass `CardGame`. Poker needs a `HandEvaluator` strategy. Value logic moves into the game-specific hand subclass. |
| **Card counting detection / analytics** | **Observer** on dealt cards (`on_deal(card)`) feeding a running count. |

## 9. Testing approach

| # | Test | Expected |
|---|---|---|
| 1 | `Deck.standard()` | 52 unique cards; 53rd deal raises `EmptyDeckError` |
| 2 | Same seed → same order | Reproducible |
| 3 | `Hand` values: A+K, A+A+9, A+6+10, 10+7+5 | 21 (BJ), 21 (soft), 17 (hard), 22 (bust) |
| 4 | Natural blackjack vs dealer 16 | Pays 3:2 (bet 10 → +15) |
| 5 | Player 21 with 3 cards vs dealer natural | Player loses (natural beats 21) |
| 6 | All players bust | Dealer does **not** draw |

## 10. Interview Q&A

**1. Why isn't the Blackjack value stored in `Card`?**
Value is a property of the *game*, not the card (Ace = 1/11 in Blackjack, high in Poker). Keeping `Card` neutral allows reuse; `Hand.card_value` (or a `Scorer` strategy) lives with the game.

**2. How do you compute a hand with multiple aces?**
Count all aces as 11, then while total > 21 and an ace is still 11 subtract 10. O(cards). A hand is soft if an ace still counts as 11.

**3. How do you shuffle correctly?**
Fisher–Yates (what `random.shuffle` implements): iterate from the end, swap with a random index in `[0, i]` — O(n), unbiased. The common bug is swapping with a random index in `[0, n)` every time, which is biased. For real-money games use a CSPRNG (`secrets.SystemRandom`).

**4. Where does Template Method fit?**
`CardGame.play_round` fixes the skeleton (bets → deal → turns → settle) and subclasses implement each step. It prevents duplicating the flow in each game and makes the invariant order explicit.

**5. How do you add a new player type (e.g., ML bot)?**
Implement `PlayerStrategy.decide`. The engine doesn't change (OCP). A human strategy can block on a queue/UI.

**6. How would you support split?**
Each player owns a list of hands; splitting a pair removes one card into a new hand with a matching bet, and each hand is played independently. Rules: split aces get one card; re-splitting limits; payout 21 after a split isn't a natural.

**7. How do you test randomness-heavy code?**
Inject the RNG (seeded) or supply a rigged deck of exact cards. Assert statistical properties only in separate, tolerance-based simulations.

**8. What's the house edge, and how would you validate your implementation?**
With common rules and optimal basic strategy the house edge is under about 1% (it varies with rules like soft-17, deck count, blackjack payout). Run a large seeded Monte-Carlo simulation and compare orderings between strategies; compare with published numbers within sampling error.

**9. What if two threads draw from the same deck?**
Without synchronisation they can deal the same card; use a lock (or `itertools.count`/queue) around the cursor. Better: one deck per table and one thread per table.

## 11. Common mistakes / red flags

- ❌ Subclassing `Card` into `BlackjackCard` and baking rules into data.
- ❌ Treating an Ace as 1 *or* 11 at deal time instead of recomputing the best total.
- ❌ Dealer logic hard-coded as `while value < 17` with no way to vary rules.

## 12. Level calibration

| Level | Looks like |
|---|---|
| **Mid** | Suit/Rank enums, Card, Deck with shuffle/deal, Hand with Ace handling, a simple game loop. Dealer logic maybe hard-coded. |
| **Senior** | Neutral `Card`, Template Method for rounds, Strategy for players/dealer rule, correct soft/hard totals and naturals, injectable RNG and rigged decks for tests, lock on dealing, reasoned shuffle algorithm. |
| **Staff** | Treats it as a regulated gaming engine: auditable RNG and deal logs, wallet integration with idempotent bets, table actors/event sourcing, statistical validation (RTP) in CI, extensibility to other card games without touching shared model. |

## Sources

- Problem list: [ashishps1/awesome-low-level-design](https://github.com/ashishps1/awesome-low-level-design) (paraphrased; design and code are original).
- Background on OO design interviews (deck-of-cards is a standard example): [donnemartin/system-design-primer](https://github.com/donnemartin/system-design-primer).
- Shuffle algorithm: [Fisher–Yates shuffle (Wikipedia)](https://en.wikipedia.org/wiki/Fisher%E2%80%93Yates_shuffle).
- Related: [Template Method](../04-behavioral-patterns/06-template-method.md), [Strategy](../04-behavioral-patterns/03-strategy.md), [Chess game](./25-chess-game.md).
