# Design CricInfo — Live Cricket Scoring (LLD)

> **Difficulty:** Medium–Hard · **Frequently reported at:** Amazon, Flipkart, Dream11/ESPN-style companies, Microsoft (CricInfo/Cricbuzz appears in Grokking-style OOD lists) · **Time budget:** 45–60 min
> **Patterns used:** [Observer](../04-behavioral-patterns/02-observer.md) (live score) · [Composite](../03-structural-patterns/03-composite.md) (scorecard) · [State](../04-behavioral-patterns/05-state.md) (match lifecycle) · [Facade](../03-structural-patterns/05-facade.md)
> **Roadmap topic mapped:** [Roadmap → LLD map](../07-topic-mapping/01-roadmap-to-lld-map.md) · **Related HLD:** [Real-time communication](../../HLD/03-networking-dns-cdn/05-realtime-communication.md), [Notification system](../../HLD/13-case-studies/09-notification-system.md)

## 1. Problem statement & clarifying questions

Design a system that records a cricket match **ball by ball**, maintains the live score and a structured **scorecard**, and pushes updates to many subscribers (apps, tickers, alerts).

| Question | Why | Assumption |
|---|---|---|
| Formats (Test/ODI/T20)? | Overs, innings count | Limited-overs, two innings, configurable overs |
| Who enters data? | Concurrency, authorisation | One official scorer per match; many readers |
| How detailed are rules? | Scope control | Runs, boundaries, wides/no-balls (extra ball), byes/leg-byes, wickets, strike rotation, chase target |
| What do subscribers get? | Observer events | Ball, boundary, wicket, milestone, innings end, result |
| Scorecard structure? | Composite | Match → innings → batting/bowling → lines |

## 2. Requirements

**Functional:** create teams/match; start; record each delivery (`runs`, optional extra, optional wicket); update batter/bowler/team figures; rotate strike (odd runs, end of over); end innings (overs done, all out, target reached); second innings with target; compute result; render scorecard; notify subscribers.
**Non-functional:** reads vastly outnumber writes (millions of viewers/one scorer) → publishing must be decoupled; state transitions validated; subscriber failure must not stop scoring; new notification types without touching scoring logic.
**Out of scope:** persistence, DLS, fantasy scoring, auth.

## 3. Actors & use cases

**Actors:** Scorer (writes), Viewer / mobile app / ticker (reads), Notification service, Admin.
**Use cases:** start match · record ball · view live score & commentary · view scorecard · receive wicket/milestone alerts · see result.

## 4. Core entities & relationships

```mermaid
classDiagram
    class Match {
        +state MatchState
        +innings list
        +result
        +start()
        +record_ball(ev)
        +start_second_innings()
        +scorecard() ScoreComponent
        +subscribe(listener)
    }
    class Innings {
        +runs +wickets +legal_balls
        +striker non_striker
        +record(BallEvent) notes
    }
    class MatchState {
        <<abstract>>
        +start() ball() start_second_innings()
    }
    class ScoreListener {
        <<interface>>
        +on_update(match, kind, text)*
    }
    class ScoreComponent {
        <<abstract>>
        +render(depth)*
        +team_runs()
    }
    class CardSection {
        +children
        +add()
    }
    Match o-- Innings
    Match --> MatchState
    Match o-- ScoreListener
    MatchState <|-- Scheduled
    MatchState <|-- Live
    MatchState <|-- InningsBreak
    MatchState <|-- Completed
    ScoreComponent <|-- BatterLine
    ScoreComponent <|-- BowlerLine
    ScoreComponent <|-- ExtrasLine
    ScoreComponent <|-- CardSection
    CardSection o-- ScoreComponent : children
    ScoreListener <|-- CommentaryFeed
    ScoreListener <|-- LiveScoreboard
    ScoreListener <|-- AlertSubscriber
```

```mermaid
stateDiagram-v2
    [*] --> SCHEDULED
    SCHEDULED --> LIVE : start()
    LIVE --> INNINGS_BREAK : 1st innings done
    INNINGS_BREAK --> LIVE : start_second_innings()
    LIVE --> COMPLETED : 2nd innings done (result computed)
```

**SRP:** `Innings` owns cricket arithmetic; `Match` owns lifecycle + publication; `ScoreComponent` tree owns presentation; listeners own delivery channels.

## 5. Design decisions & patterns

1. **Observer for live score** ([Observer](../04-behavioral-patterns/02-observer.md)). `Match` publishes typed updates (`BALL`, `BOUNDARY`, `WICKET`, `MILESTONE`, `INNINGS_END`, `RESULT`). Commentary feed, scoreboard and push-alert subscribers register independently; `AlertSubscriber` filters by kind so a "wickets only" user gets just those. At scale this is a topic fan-out ([pub/sub](../../HLD/07-asynchronism/06-publish-subscribe.md)) with WebSockets/SSE to clients ([real-time comms](../../HLD/03-networking-dns-cdn/05-realtime-communication.md)).
2. **Composite for the scorecard** ([Composite](../03-structural-patterns/03-composite.md)). Leaves (`BatterLine`, `BowlerLine`, `ExtrasLine`) and nodes (`CardSection`) share one interface: `render()` walks the tree uniformly; `team_runs()` aggregates recursively (bowler lines contribute 0 to the batting total — the demo asserts the tree total equals the innings total). Adding "fall of wickets" or "partnerships" = new nodes, no change to rendering code.
3. **State for the match lifecycle** ([State](../04-behavioral-patterns/05-state.md)). Valid actions depend on state: you cannot record a ball while `SCHEDULED`, start twice, or open a second innings during play. Each state class implements only what's legal; everything else raises `IllegalActionError`.
4. **Ball as an immutable event** (`BallEvent`) → the match is effectively an **event log**: replaying events reproduces the scorecard (audit, corrections, late joiners).
5. **Cricket rules as small, explicit branches in `Innings.record`:** wide/no-ball add a penalty run and do **not** consume a legal ball; byes/leg-byes credit the team, not the batter, and not the bowler; run-outs aren't credited to the bowler; odd runs and over-end rotate strike; a wicket brings in the next batter. Keep this logic in one class so it is unit-testable without any observers.
6. **Derive, don't store** overs, bowler and score line from counters — nothing to drift. **Rejected:** one giant `updateScore()`, polling subscribers, scorecard-as-strings.

## 6. Implementation (Python)

```python
"""CricInfo LLD: Observer (live score), Composite (scorecard), State (match lifecycle)."""
from __future__ import annotations

import threading
from abc import ABC, abstractmethod
from dataclasses import dataclass, field
from enum import Enum
from typing import Optional


class ExtraType(Enum):
    WIDE = "wd"
    NO_BALL = "nb"
    BYE = "b"
    LEG_BYE = "lb"


class WicketType(Enum):
    BOWLED = "bowled"
    CAUGHT = "caught"
    LBW = "lbw"
    RUN_OUT = "run out"


class UpdateKind(Enum):
    BALL = "ball"
    BOUNDARY = "boundary"
    WICKET = "wicket"
    MILESTONE = "milestone"
    INNINGS_END = "innings_end"
    RESULT = "result"


class IllegalActionError(Exception): ...


@dataclass(frozen=True)
class BallEvent:
    runs: int = 0  # off the bat (or byes/leg-byes when extra is BYE/LEG_BYE)
    extra: Optional[ExtraType] = None
    wicket: Optional[WicketType] = None


@dataclass
class Team:
    name: str
    players: list[str]


# ------------------------------------------------------------ Composite: scorecard
class ScoreComponent(ABC):
    @abstractmethod
    def render(self, depth: int = 0) -> list[str]: ...

    def team_runs(self) -> int:  # contribution to the batting side's total
        return 0


class BatterLine(ScoreComponent):
    def __init__(self, name: str) -> None:
        self.name, self.runs, self.balls, self.fours, self.sixes, self.out = name, 0, 0, 0, 0, ""

    def team_runs(self):
        return self.runs

    def render(self, depth=0):
        status = self.out or "not out"
        return ["  " * depth + f"{self.name:<8} {status:<16} {self.runs:>3} ({self.balls}b, {self.fours}x4, {self.sixes}x6)"]


class ExtrasLine(ScoreComponent):
    def __init__(self) -> None:
        self.extras = 0

    def team_runs(self):
        return self.extras

    def render(self, depth=0):
        return ["  " * depth + f"Extras   {'':<16} {self.extras:>3}"]


class BowlerLine(ScoreComponent):  # does not add to the batting total, so team_runs() stays 0
    def __init__(self, name: str) -> None:
        self.name, self.balls, self.conceded, self.wickets = name, 0, 0, 0

    def render(self, depth=0):
        return ["  " * depth + f"{self.name:<8} {self.balls // 6}.{self.balls % 6} ov  {self.conceded} runs  {self.wickets} wkts"]


class CardSection(ScoreComponent):  # composite node
    def __init__(self, title: str, children: list[ScoreComponent] | None = None) -> None:
        self.title, self.children = title, children or []

    def team_runs(self):
        return sum(c.team_runs() for c in self.children)

    def render(self, depth=0):
        lines = ["  " * depth + self.title]
        for c in self.children:
            lines += c.render(depth + 1)
        return lines


# ------------------------------------------------------------ innings logic
class Innings:
    def __init__(self, batting: Team, bowling: Team, max_overs: int, target: Optional[int] = None) -> None:
        self.batting, self.bowling, self.max_overs, self.target = batting, bowling, max_overs, target
        self.bat = {p: BatterLine(p) for p in batting.players}
        self.bowl = {p: BowlerLine(p) for p in bowling.players}
        self.extras = ExtrasLine()
        self.runs = self.wickets = self.legal_balls = 0
        self.striker, self.non_striker, self._next = batting.players[0], batting.players[1], 2
        self.done = False

    @property
    def overs(self) -> str:
        return f"{self.legal_balls // 6}.{self.legal_balls % 6}"

    @property
    def bowler(self) -> str:
        names = self.bowling.players
        return names[(self.legal_balls // 6) % len(names)]

    def score_line(self) -> str:
        return f"{self.batting.name} {self.runs}/{self.wickets} ({self.overs} ov)"

    def record(self, ev: BallEvent) -> list[tuple[UpdateKind, str]]:
        notes: list[tuple[UpdateKind, str]] = []
        bat, bowl = self.bat[self.striker], self.bowl[self.bowler]
        legal = ev.extra not in (ExtraType.WIDE, ExtraType.NO_BALL)
        credited_to_bat = ev.extra in (None, ExtraType.NO_BALL)
        penalty = 1 if ev.extra in (ExtraType.WIDE, ExtraType.NO_BALL) else 0
        total = ev.runs + penalty
        self.runs += total
        if ev.extra in (ExtraType.WIDE,):
            self.extras.extras += total
        elif ev.extra is ExtraType.NO_BALL:
            self.extras.extras += 1
        elif ev.extra in (ExtraType.BYE, ExtraType.LEG_BYE):
            self.extras.extras += ev.runs
        if ev.extra is not ExtraType.WIDE:
            bat.balls += 1
        if credited_to_bat:
            before = bat.runs
            bat.runs += ev.runs
            bat.fours += ev.runs == 4
            bat.sixes += ev.runs == 6
            if ev.runs in (4, 6):
                notes.append((UpdateKind.BOUNDARY, f"{bat.name} hits {'FOUR' if ev.runs == 4 else 'SIX'} off {bowl.name}"))
            for mark in (50, 100):
                if before < mark <= bat.runs:
                    notes.append((UpdateKind.MILESTONE, f"{bat.name} reaches {mark}!"))
        bowl.conceded += total if ev.extra in (None, ExtraType.WIDE, ExtraType.NO_BALL) else 0
        if legal:
            self.legal_balls += 1
            bowl.balls += 1
        if ev.wicket:
            self.wickets += 1
            bat.out = f"{ev.wicket.value} b {bowl.name}" if ev.wicket is not WicketType.RUN_OUT else "run out"
            bowl.wickets += ev.wicket is not WicketType.RUN_OUT
            notes.append((UpdateKind.WICKET, f"WICKET! {bat.name} {bat.out} ({self.score_line()})"))
            if self._next < len(self.batting.players) and self.wickets < len(self.batting.players) - 1:
                self.striker, self._next = self.batting.players[self._next], self._next + 1
        elif ev.runs % 2 == 1 and ev.extra not in (ExtraType.WIDE,):
            self.striker, self.non_striker = self.non_striker, self.striker
        if legal and self.legal_balls % 6 == 0:
            self.striker, self.non_striker = self.non_striker, self.striker
        if (self.wickets >= len(self.batting.players) - 1 or self.legal_balls >= self.max_overs * 6
                or (self.target is not None and self.runs >= self.target)):
            self.done = True
        return notes

    def scorecard(self) -> CardSection:
        batting = CardSection(f"{self.batting.name} batting", [*self.bat.values(), self.extras])
        bowling = CardSection(f"{self.bowling.name} bowling", list(self.bowl.values()))
        return CardSection(f"== {self.score_line()} ==", [batting, bowling])


# ------------------------------------------------------------ Observer
class ScoreListener(ABC):
    @abstractmethod
    def on_update(self, match: "Match", kind: UpdateKind, text: str) -> None: ...


class CommentaryFeed(ScoreListener):
    def __init__(self) -> None:
        self.lines: list[str] = []

    def on_update(self, match, kind, text):
        self.lines.append(f"{match.current.overs if match.current else ''} {text}")


class AlertSubscriber(ScoreListener):  # prints only the big moments, like a push notification
    def __init__(self, name: str, kinds: set[UpdateKind]) -> None:
        self.name, self.kinds = name, kinds

    def on_update(self, match, kind, text):
        if kind in self.kinds:
            print(f"   [{self.name}] {text}")


class LiveScoreboard(ScoreListener):
    headline = ""

    def on_update(self, match, kind, text):
        self.headline = match.current.score_line()


# ------------------------------------------------------------ State: match lifecycle
class MatchState(ABC):
    name = "?"

    def start(self, m: "Match"): raise IllegalActionError(f"cannot start in {self.name}")
    def ball(self, m: "Match", ev: BallEvent): raise IllegalActionError(f"cannot record ball in {self.name}")
    def start_second_innings(self, m: "Match"): raise IllegalActionError(f"cannot start innings in {self.name}")


class Scheduled(MatchState):
    name = "SCHEDULED"

    def start(self, m):
        m._begin_innings()
        m.state = Live()


class Live(MatchState):
    name = "LIVE"

    def ball(self, m, ev):
        m._apply(ev)


class InningsBreak(MatchState):
    name = "INNINGS_BREAK"

    def start_second_innings(self, m):
        m._begin_innings()
        m.state = Live()


class Completed(MatchState):
    name = "COMPLETED"


class Match:
    def __init__(self, a: Team, b: Team, max_overs: int) -> None:
        self.teams, self.max_overs = (a, b), max_overs
        self.innings: list[Innings] = []
        self.state: MatchState = Scheduled()
        self.result = ""
        self._listeners: list[ScoreListener] = []
        self._lock = threading.RLock()

    @property
    def current(self) -> Optional[Innings]:
        return self.innings[-1] if self.innings else None

    def subscribe(self, l: ScoreListener) -> None:
        self._listeners.append(l)

    def _publish(self, kind: UpdateKind, text: str) -> None:
        for l in list(self._listeners):
            l.on_update(self, kind, text)

    def _begin_innings(self) -> None:
        bat, bowl = (self.teams if not self.innings else self.teams[::-1])
        target = self.innings[0].runs + 1 if self.innings else None
        self.innings.append(Innings(bat, bowl, self.max_overs, target))

    # public API (each guarded by the lock)
    def start(self) -> None:
        with self._lock:
            self.state.start(self)

    def record_ball(self, ev: BallEvent) -> None:
        with self._lock:
            self.state.ball(self, ev)

    def start_second_innings(self) -> None:
        with self._lock:
            self.state.start_second_innings(self)

    def _apply(self, ev: BallEvent) -> None:
        inn = self.current
        desc = f"{inn.bowler} to {inn.striker}: " + (f"{ev.runs} run(s)" if not ev.extra else f"{ev.extra.name} +{ev.runs}")
        notes = inn.record(ev)
        self._publish(UpdateKind.BALL, desc)
        for kind, text in notes:
            self._publish(kind, text)
        if inn.done:
            self._publish(UpdateKind.INNINGS_END, f"Innings over: {inn.score_line()}")
            if len(self.innings) == 1:
                self.state = InningsBreak()
            else:
                self._finish()

    def _finish(self) -> None:
        first, second = self.innings
        if second.runs >= second.target:
            left = len(second.batting.players) - 1 - second.wickets
            self.result = f"{second.batting.name} won by {left} wickets"
        elif second.runs == second.target - 1:
            self.result = "Match tied"
        else:
            self.result = f"{first.batting.name} won by {first.runs - second.runs} runs"
        self.state = Completed()
        self._publish(UpdateKind.RESULT, self.result)

    def scorecard(self) -> CardSection:
        with self._lock:
            return CardSection(f"{self.teams[0].name} v {self.teams[1].name} [{self.state.name}]",
                               [i.scorecard() for i in self.innings])


def parse(token: str) -> BallEvent:
    """'1' runs | 'W' bowled | 'wd' wide | 'nb4' no-ball + 4 off the bat | 'b1'/'lb2' byes | 'RO' run-out."""
    if token == "W":
        return BallEvent(wicket=WicketType.BOWLED)
    if token == "RO":
        return BallEvent(runs=1, wicket=WicketType.RUN_OUT)
    for ex in (ExtraType.NO_BALL, ExtraType.LEG_BYE, ExtraType.WIDE, ExtraType.BYE):
        if token.startswith(ex.value):
            return BallEvent(runs=int(token[len(ex.value):] or 0), extra=ex)
    return BallEvent(runs=int(token))


if __name__ == "__main__":
    ind = Team("India", ["Rohit", "Gill", "Kohli", "Pant"])
    aus = Team("Aus", ["Warner", "Smith", "Head", "Cummins"])
    m = Match(ind, aus, max_overs=2)
    feed, board = CommentaryFeed(), LiveScoreboard()
    for l in (feed, board, AlertSubscriber("push", {UpdateKind.WICKET, UpdateKind.MILESTONE, UpdateKind.INNINGS_END, UpdateKind.RESULT}),
              AlertSubscriber("boundary", {UpdateKind.BOUNDARY})):
        m.subscribe(l)
    try:
        m.record_ball(parse("1"))
    except IllegalActionError as e:
        print("illegal:", e)
    m.start()
    for t in "1 4 wd 6 W 0 nb4 b1 2 RO 1 0 1 0".split():  # innings ends after 12 legal balls (2 overs)
        m.record_ball(parse(t))
    print("headline:", board.headline, "| state:", m.state.name)
    m.start_second_innings()
    for t in "6 4 1 0 4 2 6 4 4 0 1 1".split():  # chase: stops as soon as the target is reached
        if m.state.name == "LIVE":
            m.record_ball(parse(t))
    print("result:", m.result, "| state:", m.state.name)
    print("\n".join(m.innings[0].scorecard().render()))
    print("composite total, innings 1:", m.innings[0].scorecard().children[0].team_runs(), "== innings runs", m.innings[0].runs)
```

**Demo output (real run):**

```text
illegal: cannot record ball in SCHEDULED
   [boundary] Gill hits FOUR off Warner
   [boundary] Gill hits SIX off Warner
   [push] WICKET! Gill bowled b Warner (India 12/1 (0.4 ov))
   [boundary] Kohli hits FOUR off Warner
   [push] WICKET! Kohli run out (India 21/2 (1.2 ov))
   [push] Innings over: India 23/2 (2.0 ov)
headline: India 23/2 (2.0 ov) | state: INNINGS_BREAK
   [boundary] Warner hits SIX off Rohit
   [boundary] Warner hits FOUR off Rohit
   [boundary] Smith hits FOUR off Rohit
   [boundary] Warner hits SIX off Gill
   [boundary] Warner hits FOUR off Gill
   [push] Innings over: Aus 27/0 (1.2 ov)
   [push] Aus won by 3 wickets
result: Aus won by 3 wickets | state: COMPLETED
== India 23/2 (2.0 ov) ==
  India batting
    Rohit    not out            2 (3b, 0x4, 0x6)
    Gill     bowled b Warner   10 (3b, 1x4, 1x6)
    Kohli    run out            7 (5b, 1x4, 0x6)
    Pant     not out            1 (2b, 0x4, 0x6)
    Extras                      3
  Aus bowling
    Warner   1.0 ov  17 runs  1 wkts
    Smith    1.0 ov  5 runs  0 wkts
    Head     0.0 ov  0 runs  0 wkts
    Cummins  0.0 ov  0 runs  0 wkts
composite total, innings 1: 23 == innings runs 23
```

Reading it: before `start()` a ball is rejected by the State; push/boundary subscribers each see only their kinds; the **no-ball and wide** don't count as legal balls (innings 1 reaches 2.0 overs after 12 legal deliveries, not 14 tokens); India's composite batting total (23) equals the innings runs; the chase ends immediately when the target is passed ("Aus won by 3 wickets" = wickets in hand).

## 7. Concurrency & consistency considerations

- **Single writer, many readers.** The official scorer thread calls `record_ball`; viewers only read. `Match._lock` serialises writers (e.g. a scorer app and a correction tool) so state/transition/publish occur atomically in order.
- **Ordering of events matters** (a wicket must not arrive before the ball that caused it). Publishing inside the lock guarantees order here; across the network use per-match sequence numbers and a partitioned log keyed by `match_id`, with clients discarding out-of-order/duplicate events (idempotent consumers).
- **Slow subscribers:** calling listeners under the lock couples scoring latency to subscriber latency. Production: write to an in-memory/Kafka topic and let fan-out workers push to clients ([Kafka & streaming](../../HLD/07-asynchronism/05-kafka-and-event-streaming.md)).
- **Read scaling:** snapshots of the scorecard are immutable-ish and cacheable per `(match_id, version)`; CDN/edge cache with short TTL absorbs peak (final-over) traffic.
- See [concurrency fundamentals](../05-concurrency/01-concurrency-fundamentals.md).

## 8. Extensibility — "what if the interviewer adds…"

| Follow-up | How the design absorbs it |
|---|---|
| **Test matches (2 innings each, no overs limit)** | `MatchFormat` Strategy supplying innings count, overs limit, follow-on rule; new states `DAY_END`/`FOLLOW_ON`. |
| **DLS / rain-reduced targets** | `TargetStrategy` consulted when the second innings begins or is interrupted. |
| **Fall-of-wickets / partnerships / worm chart** | New Composite nodes computed from the event log. |
| **Undo last ball** | Keep events in a list; rebuild innings by replay, or snapshot via Memento. |

## 9. Testing approach

| Test | Intent |
|---|---|
| Wide and no-ball don't consume legal balls; runs counted correctly | Core rule accuracy |
| Defending side wins by runs; chasing side wins by wickets | Result computation |
| Ball recording before start / double start → `IllegalActionError` | State machine |

```python
import unittest

from cricinfo import (BallEvent, IllegalActionError, Match, Team, parse)


def teams():
    return Team("A", ["a1", "a2", "a3", "a4"]), Team("B", ["b1", "b2", "b3", "b4"])


class CricketTests(unittest.TestCase):
    def play(self, tokens, overs=2):
        m = Match(*teams(), max_overs=overs)
        m.start()
        for t in tokens.split():
            m.record_ball(parse(t))
        return m

    def test_wide_and_noball_do_not_consume_legal_balls(self):
        m = self.play("wd nb2 1")
        inn = m.current
        self.assertEqual(inn.legal_balls, 1)
        self.assertEqual(inn.runs, 1 + 3 + 1)  # wide 1, no-ball 1+2, single 1

    def test_defending_side_wins_when_chase_falls_short(self):
        m = self.play("1 1 1 1 1 1 1 1 1 1 1 1")  # 12 runs in 2 overs
        m.start_second_innings()
        for _ in range(12):
            m.record_ball(parse("0"))
        self.assertEqual(m.result, "A won by 12 runs")
        self.assertEqual(m.state.name, "COMPLETED")

    def test_actions_rejected_in_wrong_state(self):
        m = Match(*teams(), max_overs=1)
        with self.assertRaises(IllegalActionError):
            m.record_ball(BallEvent(runs=1))
        m.start()
        with self.assertRaises(IllegalActionError):
            m.start()


if __name__ == "__main__":
    unittest.main()
```

```text
Ran 3 tests in 0.000s
OK
```

## 10. Interview Q&A

**Q1. Why Observer for live score and not polling?** Polling wastes work (`O(viewers × polls)`) and adds latency; Observer pushes only changes (`O(subscribers)` per event) and lets each subscriber filter. Cost: lifecycle management of subscriptions and fan-out at scale.

**Q2. Why Composite for the scorecard?** The scorecard is a tree (match → innings → sections → lines) where we want uniform operations (`render`, totals). Composite lets clients treat leaf and group the same and makes new sections additive. The caution: operations must make sense for every node (hence `team_runs()` returning 0 for bowler lines).

**Q3. How do you model the match lifecycle?** State pattern with 4 states; each action is valid in exactly one or two states, so illegal calls fail fast. Alternative: enum + guard clauses in `Match` — fine for a tiny machine but behaviour spreads around.

**Q4. How are extras handled?** Wide: +1 run, no legal ball, no ball faced by the batter. No-ball: +1 and the batter may score off it, no legal ball. Byes/leg-byes: runs to team extras, legal ball, not to bowler. This is the classic "where do the runs go" trap; unit tests pin it down.

**Q5. How do you implement strike rotation?** Swap striker/non-striker on odd completed runs and again at the end of every legal over; on a wicket the incoming batter takes the striker's end. Edge: run-outs while running (crossing) — handle via a `crossed` flag in the event if required.

**Q6. How do you scale to 50 M concurrent viewers?** Don't push from the match object: publish events to a partitioned log; stateless WebSocket/SSE gateways subscribe per `match_id` and fan out; clients fall back to polling an edge-cached snapshot endpoint. Coalesce rapid updates (e.g. one push per second).

**Q7. How do you handle correcting a mistake (e.g. a wrongly recorded four)?** Treat the log as source of truth: append a `Correction` event or rebuild from the log without the bad ball; subscribers receive a `SCORECARD_RESET` and re-sync via snapshot + sequence number.

**Q8. Complexity?** `record_ball` is `O(1)` plus `O(S)` notifications for `S` subscribers; scorecard render and composite totals are `O(P)` over players.

## 11. Common mistakes / red flags

- ❌ Counting wides/no-balls as legal deliveries (overs wrong).
- ❌ Scorecard as a flat list of strings — no structure for stats or new sections.

## 12. Level calibration

| Level | Expected |
|---|---|
| **Mid** | Team/Player/Match/Innings/Ball classes, score updating, basic overs and wickets, maybe a notifier. |
| **Senior** | Observer with typed events, Composite scorecard, State machine, correct extras/strike logic, tests, thread-safety rationale. |
| **Staff** | Event-sourced log with corrections, ordered/idempotent fan-out to millions via log + gateways, snapshot + delta sync, caching strategy, format/DLS strategies, operational concerns (scorer failover, double-scorer reconciliation). |

---

**Sources / further reading (paraphrased):** [ashishps1/awesome-low-level-design](https://github.com/ashishps1/awesome-low-level-design) (CricInfo problem), [donnemartin/system-design-primer](https://github.com/donnemartin/system-design-primer); Laws of Cricket (MCC) for the extras/over rules: [lords.org/mcc/the-laws-of-cricket](https://www.lords.org/mcc/the-laws-of-cricket).
