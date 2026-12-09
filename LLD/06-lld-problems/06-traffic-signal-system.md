# Design a Traffic Signal System (LLD)

> **Difficulty:** Medium · **Frequently reported at:** Amazon, Flipkart, Walmart Labs, Uber (a common state-machine OOD prompt in awesome-LLD style lists) · **Time budget:** 45 min
> **Patterns used:** [State](../04-behavioral-patterns/05-state.md) (light colours), [Strategy](../04-behavioral-patterns/03-strategy.md) (timing), [Observer](../04-behavioral-patterns/02-observer.md) (change events), [Singleton](../02-creational-patterns/01-singleton.md) (optional city-wide controller) · **Roadmap topic mapped:** [Roadmap → LLD map](../07-topic-mapping/01-roadmap-to-lld-map.md)

## 1. Problem statement & clarifying questions

> "Design a traffic signal system for a road intersection."

| Group | Question | Assumption |
|---|---|---|
| Topology | One 4-way intersection or a network of junctions? | **One 4-way intersection**; multi-junction coordination as follow-up |
| Phases | Which movements are allowed together? Turn arrows? | Two phases: **North–South** and **East–West**; no turn arrows |
| Timing | Fixed or sensor-based durations? | Pluggable: fixed (default) or adaptive by queue length |
| Safety | What must never happen? | Conflicting directions must **never** both be green/yellow |
| Transitions | Yellow? All-red clearance? | Green → Yellow → Red, then a short **all-red** clearance |
| Emergency | Ambulance / fire-truck priority? | Yes — preemption holds green for the emergency direction |
| Pedestrians | Walk signals? | Follow-up |
| Failure | Power failure or fault behaviour? | **Fail safe**: flashing red/all-red — follow-up |
| Time | Real time or simulated? | **Discrete ticks** (1 tick = 1 s) so tests need no `sleep` |

## 2. Requirements (functional / non-functional / out of scope)

**Functional**
1. Each approach (N/S/E/W) has a light: RED, GREEN, YELLOW.
2. Controller cycles through phases with a configurable timing per phase.
3. Light transitions must be `RED → GREEN → YELLOW → RED`.
4. Safety interlock rejects any state in which conflicting approaches are non-red simultaneously.
5. Emergency preemption: serve the emergency vehicle's approach as soon as safely possible and hold until cleared.
6. Observers receive every change (for dashboards, logs, cameras).

**Non-functional**
- **Safety first**: invariants are checked on every change, not only in tests.
- **Deterministic & testable**: time is a counter, not wall-clock.
- **Thread-safe**: a ticker, sensors and an operator console may call into the controller simultaneously.
- Extensible timing and phase plans.

**Out of scope**: vehicle detection hardware, GPS integration, green-wave coordination between junctions, pedestrian crossings.

## 3. Actors & use cases

| Actor | Use cases |
|---|---|
| **Controller (timer)** | Advance time; switch phases |
| **Vehicle sensors** | Report queue lengths |
| **Emergency vehicle** | Request preemption; clear it |
| **Traffic engineer** | Change timing plan; inspect log |
| **Dashboard** | Subscribe to changes |

```mermaid
stateDiagram-v2
    [*] --> ALL_RED
    ALL_RED --> GREEN: next phase starts
    GREEN --> YELLOW: green time elapsed
    YELLOW --> ALL_RED: yellow time elapsed
    GREEN --> GREEN: emergency hold on this phase
```

```mermaid
stateDiagram-v2
    direction LR
    [*] --> Red
    Red --> Green: advance
    Green --> Yellow: advance
    Yellow --> Red: advance
```

The first diagram is the *intersection stage machine*; the second is each *light's* `LightState`.

## 4. Core entities & relationships

```mermaid
classDiagram
    class Intersection {
        -dict lights
        -List~Phase~ phases
        -TimingStrategy timing_strategy
        -Stage stage
        +tick()
        +preempt(direction)
        +clear_emergency()
        +set_queue(direction, n)
        +subscribe(listener)
    }
    class TrafficLight {
        +direction
        +state
        +advance()
    }
    class LightState {
        <<interface>>
        +color
        +next_state()
    }
    class RedState
    class GreenState
    class YellowState
    class Phase {
        +name
        +directions
    }
    class TimingStrategy {
        <<interface>>
        +timing(phase, queues) Timing
    }
    class FixedTiming
    class AdaptiveTiming
    class Timing {
        +green
        +yellow
        +all_red
    }
    class SignalListener {
        <<interface>>
        +on_change(t, text, snapshot)
    }
    Intersection "1" *-- "4" TrafficLight
    Intersection o-- Phase
    Intersection o-- TimingStrategy
    Intersection o-- SignalListener
    TrafficLight o-- LightState
    LightState <|.. RedState
    LightState <|.. GreenState
    LightState <|.. YellowState
    TimingStrategy <|.. FixedTiming
    TimingStrategy <|.. AdaptiveTiming
    TimingStrategy ..> Timing
```

| Class | Responsibility |
|---|---|
| `TrafficLight` | One approach's colour; delegates transitions to its `LightState` |
| `LightState` hierarchy | Knows the legal next colour (R→G→Y→R) |
| `Phase` | A set of mutually compatible approaches |
| `TimingStrategy` | Decides green/yellow/all-red durations |
| `Intersection` | Stage machine (GREEN/YELLOW/ALL_RED), safety interlock, emergency override, notifications |
| `SignalListener` | Reacts to changes |

## 5. Design decisions & patterns

| Decision | Choice | Why | Rejected |
|---|---|---|---|
| Light colour | **[State](../04-behavioral-patterns/05-state.md)** (`RedState`, `GreenState`, `YellowState`) | Each state owns the legal transition → impossible to jump R→Y. Adding "flashing red" or "arrow" = new state class | Colour strings and `if color == "G"` chains |
| Cycle logic | One `Intersection` stage machine over *phases* | A phase is data (`NS`, `EW`), so adding "protected left turn" is a new phase, not new code | One timer thread per light (impossible to keep safe) |
| Timing | **[Strategy](../04-behavioral-patterns/03-strategy.md)** | Fixed vs adaptive vs time-of-day plans swap in without touching the controller | Hard-coded 30/5/2 seconds |
| Safety | **Interlock** checked in `_emit` before observers see a change | Defence in depth: even a buggy strategy can't show conflicting greens | Trusting the phase plan alone |
| Emergency | `preempt()` sets `_emergency`; stage machine consults it | Preserves yellow + all-red even for ambulances (never jump from green to conflicting green) | Immediately flipping lights |
| Events | **[Observer](../04-behavioral-patterns/02-observer.md)** | Logging/dashboards decoupled | Controller printing |
| Time | Tick counter | Tests run instantly, deterministic; a real-time runner just calls `tick()` every second | `time.sleep` inside the model |

> 💡 **State vs table-driven:** with three trivial colours, a dictionary `{RED: GREEN, GREEN: YELLOW, YELLOW: RED}` is just as valid. Use State classes when states carry behaviour (e.g. durations, blink logic, power-fault handling). Say that trade-off out loud.

**State vs Strategy here.** `LightState` objects *change over time and know their successor* → State. `TimingStrategy` is *chosen by configuration and constant while running* → Strategy.

## 6. Implementation (Python)

Save as `traffic_signal.py`, run `python3 traffic_signal.py`.

```python
"""Traffic Signal System LLD - State per light, phase controller, timing Strategy,
emergency preemption (override), safety interlock, Observer for events."""
from __future__ import annotations

import threading
from abc import ABC, abstractmethod
from dataclasses import dataclass
from enum import Enum
from typing import Optional


class Direction(Enum):
    NORTH = "N"
    SOUTH = "S"
    EAST = "E"
    WEST = "W"


class SafetyViolation(Exception): ...


# ---------- State pattern: one light ----------
class LightState(ABC):
    color = "?"
    @abstractmethod
    def next_state(self) -> "LightState": ...


class RedState(LightState):
    color = "R"
    def next_state(self): return GreenState()


class GreenState(LightState):
    color = "G"
    def next_state(self): return YellowState()


class YellowState(LightState):
    color = "Y"
    def next_state(self): return RedState()


class TrafficLight:
    def __init__(self, direction: Direction):
        self.direction = direction
        self.state: LightState = RedState()                  # fail-safe default: RED

    @property
    def color(self) -> str:
        return self.state.color

    def advance(self) -> None:
        self.state = self.state.next_state()                 # R->G->Y->R

    def set_red(self) -> None:
        self.state = RedState()


# ---------- Phases (which directions may move together) ----------
@dataclass(frozen=True)
class Phase:
    name: str
    directions: frozenset


NS = Phase("NS", frozenset({Direction.NORTH, Direction.SOUTH}))
EW = Phase("EW", frozenset({Direction.EAST, Direction.WEST}))


# ---------- Strategy: how long is each stage ----------
@dataclass(frozen=True)
class Timing:
    green: int
    yellow: int
    all_red: int


class TimingStrategy(ABC):
    @abstractmethod
    def timing(self, phase: Phase, queues: dict[Direction, int]) -> Timing: ...


class FixedTiming(TimingStrategy):
    def __init__(self, green=10, yellow=3, all_red=1):
        self._t = Timing(green, yellow, all_red)

    def timing(self, phase, queues):
        return self._t


class AdaptiveTiming(TimingStrategy):
    """Green time proportional to waiting cars (clamped); yellow / all-red fixed for safety."""
    def __init__(self, min_green=5, max_green=30, per_car=1, yellow=3, all_red=1):
        self.mn, self.mx, self.per_car, self.y, self.ar = min_green, max_green, per_car, yellow, all_red

    def timing(self, phase, queues):
        waiting = sum(queues.get(d, 0) for d in phase.directions)
        return Timing(max(self.mn, min(self.mx, waiting * self.per_car)), self.y, self.ar)


# ---------- Observer ----------
class SignalListener(ABC):
    @abstractmethod
    def on_change(self, t: int, text: str, snapshot: dict[str, str]) -> None: ...


class EventLog(SignalListener):
    def __init__(self):
        self.events: list[str] = []

    def on_change(self, t, text, snapshot):
        self.events.append(f"t={t:>3}  {text:<26} N={snapshot['N']} S={snapshot['S']} E={snapshot['E']} W={snapshot['W']}")


class Stage(Enum):
    GREEN = "GREEN"
    YELLOW = "YELLOW"
    ALL_RED = "ALL_RED"


# ---------- Controller (context for the whole intersection) ----------
class Intersection:
    def __init__(self, phases: list[Phase], timing: TimingStrategy):
        self.lights = {d: TrafficLight(d) for d in Direction}
        self.phases, self.timing_strategy = phases, timing
        self.queues: dict[Direction, int] = {d: 0 for d in Direction}
        self.t = 0
        self._idx = 0
        self._stage = Stage.ALL_RED
        self._remaining = 1                                   # start with 1s all-red, then phase 0
        self._current_timing: Optional[Timing] = None
        self._emergency: Optional[Phase] = None
        self._listeners: list[SignalListener] = []
        self._lock = threading.RLock()

    def subscribe(self, l: SignalListener) -> None:
        self._listeners.append(l)

    def snapshot(self) -> dict[str, str]:
        return {d.value: self.lights[d].color for d in Direction}

    # --- safety interlock: two conflicting approaches must never both be non-red ---
    def _check_safety(self) -> None:
        active = [p for p in (NS, EW) if any(self.lights[d].color != "R" for d in p.directions)]
        if len(active) > 1:
            raise SafetyViolation(f"conflicting phases active: {self.snapshot()}")

    def _emit(self, text: str) -> None:
        self._check_safety()
        for l in self._listeners:
            l.on_change(self.t, text, self.snapshot())

    @property
    def phase(self) -> Phase:
        return self.phases[self._idx]

    def set_queue(self, d: Direction, n: int) -> None:
        with self._lock:
            self.queues[d] = n

    # --- emergency vehicle preemption ---
    def preempt(self, direction: Direction) -> None:
        with self._lock:
            target = next(p for p in self.phases if direction in p.directions)
            self._emergency = target
            if self._stage is Stage.GREEN and self.phase is not target:
                self._remaining = min(self._remaining, 1)     # cut green short; yellow still shown

    def clear_emergency(self) -> None:
        with self._lock:
            self._emergency = None

    # --- time advances one second per tick ---
    def tick(self) -> None:
        with self._lock:
            self.t += 1
            if self._stage is Stage.GREEN and self._emergency is self.phase:
                return                                         # hold green for the emergency vehicle
            self._remaining -= 1
            if self._remaining > 0:
                return
            if self._stage is Stage.GREEN:
                for d in self.phase.directions:
                    self.lights[d].advance()                   # G -> Y
                self._stage, self._remaining = Stage.YELLOW, self._current_timing.yellow
                self._emit(f"{self.phase.name} YELLOW")
            elif self._stage is Stage.YELLOW:
                for d in self.phase.directions:
                    self.lights[d].advance()                   # Y -> R
                self._stage, self._remaining = Stage.ALL_RED, self._current_timing.all_red
                self._emit(f"{self.phase.name} RED (all-red clearance)")
            else:                                              # ALL_RED -> next phase GREEN
                if self._emergency is not None:
                    self._idx = self.phases.index(self._emergency)
                else:
                    self._idx = (self._idx + 1) % len(self.phases) if self._current_timing else 0
                self._current_timing = self.timing_strategy.timing(self.phase, self.queues)
                for d in self.phase.directions:
                    self.lights[d].advance()                   # R -> G
                self._stage, self._remaining = Stage.GREEN, self._current_timing.green
                tag = " [EMERGENCY]" if self._emergency else ""
                self._emit(f"{self.phase.name} GREEN{tag} ({self._current_timing.green}s)")

    def run(self, seconds: int) -> None:
        for _ in range(seconds):
            self.tick()


if __name__ == "__main__":
    print("== fixed timing: one full cycle (green 10, yellow 3, all-red 1) ==")
    x = Intersection([NS, EW], FixedTiming(10, 3, 1))
    log = EventLog(); x.subscribe(log)
    x.run(30)
    print(*log.events, sep="\n")

    print("\n== adaptive timing: NS has 25 waiting cars, EW only 3 ==")
    a = Intersection([NS, EW], AdaptiveTiming())
    a.set_queue(Direction.NORTH, 15); a.set_queue(Direction.SOUTH, 10)
    a.set_queue(Direction.EAST, 2); a.set_queue(Direction.WEST, 1)
    alog = EventLog(); a.subscribe(alog)
    a.run(50)
    print(*[e for e in alog.events if "GREEN" in e], sep="\n")

    print("\n== emergency vehicle approaching from EAST while NS is green ==")
    e = Intersection([NS, EW], FixedTiming(20, 3, 1))
    elog = EventLog(); e.subscribe(elog)
    e.run(4)                                   # NS green, 3s in
    e.preempt(Direction.EAST)
    e.run(8)
    e.run(40)                                  # EW green is HELD while the emergency is active
    print(f"t={e.t}: emergency still active, EAST light held green:", e.lights[Direction.EAST].color == "G")
    e.clear_emergency()
    e.run(25)
    print(*elog.events, sep="\n")

    print("\n== safety interlock ==")
    s = Intersection([NS, EW], FixedTiming())
    s.lights[Direction.NORTH].advance(); s.lights[Direction.EAST].advance()   # force N and E green
    try:
        s._emit("manual override")
    except SafetyViolation as ex:
        print("blocked:", ex)

    print("\n== concurrency: ticker thread + preempt/clear from another thread + invariant checker ==")
    c = Intersection([NS, EW], FixedTiming(5, 2, 1))
    violations = []
    class Checker(SignalListener):
        def on_change(self, t, text, snap):
            if any(snap[a] != "R" for a in "NS") and any(snap[b] != "R" for b in "EW"):
                violations.append(snap)
    c.subscribe(Checker())
    def ticker():
        for _ in range(5000):
            c.tick()
    def poker():
        for i in range(200):
            c.preempt(Direction.EAST if i % 2 else Direction.NORTH)
            c.clear_emergency()
    ts = [threading.Thread(target=ticker), threading.Thread(target=poker)]
    [t.start() for t in ts]; [t.join() for t in ts]
    print(f"ticks={c.t}, conflicting-green violations={len(violations)}")
```

**Demo output (real run):**

```text
== fixed timing: one full cycle (green 10, yellow 3, all-red 1) ==
t=  1  NS GREEN (10s)             N=G S=G E=R W=R
t= 11  NS YELLOW                  N=Y S=Y E=R W=R
t= 14  NS RED (all-red clearance) N=R S=R E=R W=R
t= 15  EW GREEN (10s)             N=R S=R E=G W=G
t= 25  EW YELLOW                  N=R S=R E=Y W=Y
t= 28  EW RED (all-red clearance) N=R S=R E=R W=R
t= 29  NS GREEN (10s)             N=G S=G E=R W=R

== adaptive timing: NS has 25 waiting cars, EW only 3 ==
t=  1  NS GREEN (25s)             N=G S=G E=R W=R
t= 30  EW GREEN (5s)              N=R S=R E=G W=G
t= 39  NS GREEN (25s)             N=G S=G E=R W=R

== emergency vehicle approaching from EAST while NS is green ==
t=52: emergency still active, EAST light held green: True
t=  1  NS GREEN (20s)             N=G S=G E=R W=R
t=  5  NS YELLOW                  N=Y S=Y E=R W=R
t=  8  NS RED (all-red clearance) N=R S=R E=R W=R
t=  9  EW GREEN [EMERGENCY] (20s) N=R S=R E=G W=G
t= 72  EW YELLOW                  N=R S=R E=Y W=Y
t= 75  EW RED (all-red clearance) N=R S=R E=R W=R
t= 76  NS GREEN (20s)             N=G S=G E=R W=R

== safety interlock ==
blocked: conflicting phases active: {'N': 'G', 'S': 'R', 'E': 'G', 'W': 'R'}

== concurrency: ticker thread + preempt/clear from another thread + invariant checker ==
ticks=5000, conflicting-green violations=0
```

Notes: the fixed plan shows the cycle `NS green → yellow → all-red → EW green …`. Adaptive timing gave NS 25 s and EW the 5 s minimum. During the emergency, NS green was cut short (yellow + all-red still happen) and EW was **held** green until `clear_emergency()`, after which the normal cycle resumed with NS. The interlock rejects a forced N+E green. The concurrency test (5,000 ticks racing with 200 preempt/clear calls) produced zero conflicting-green snapshots.

## 7. Concurrency & consistency considerations

- **Shared state.** The ticker (timer thread), sensors updating `queues`, and operators calling `preempt` all touch the stage machine. One `RLock` guards `tick`, `preempt`, `clear_emergency`, `set_queue` so each is atomic.
- **Invariant checking in the critical section.** `_check_safety` runs inside `tick()` before listeners are called — listeners can never observe an unsafe snapshot.
- **Observers under the lock.** Simple and consistent but a slow observer delays `tick()`. For production, copy the snapshot and hand it to a queue/thread; keep the safety-critical path free of I/O ([Observer](../04-behavioral-patterns/02-observer.md)).
- **Time source.** Real controllers use a monotonic clock, not wall-clock, to avoid DST/NTP jumps. A `Runner` thread: `while running: tick(); sleep(1 - drift)`.
- **Multiple intersections.** Each `Intersection` is an independent aggregate with its own lock; a `CityController` (optionally a [Singleton](../02-creational-patterns/01-singleton.md)) maps `id → Intersection`. Green-wave coordination = a shared schedule/offset, not shared locks.
- **Failure semantics.** On any exception or watchdog timeout, the *physical* controller falls back to a hardware conflict monitor (flashing red). In software, mirror this: catch `SafetyViolation`, set all lights RED/flashing, raise an alarm.
- See [Concurrency fundamentals](../05-concurrency/01-concurrency-fundamentals.md).

## 8. Extensibility — "what if the interviewer adds…"

| Follow-up | How the design absorbs it |
|---|---|
| **Pedestrian crossing** | Add `PedestrianSignal` (WALK/DONT_WALK) as another light attached to a phase, and a `PEDESTRIAN_CLEARANCE` stage. Request button = event stored in a flag consumed at the next cycle. |
| **Left-turn arrows / more phases** | Add `Phase("N_LEFT", {NORTH_LEFT, SOUTH_LEFT})`; introduce a conflict matrix (`conflicts(a, b)`) instead of the hard-coded NS/EW pairing in `_check_safety`. |
| **Sensor-based adaptive timing** | Already has `AdaptiveTiming`; feed `set_queue()` from loop-detector adapters. Add `max_wait` fairness so a starved approach isn't ignored. |
| **Time-of-day plans (rush hour, night flashing)** | `TimeOfDayTiming` strategy delegating to different strategies by clock; a composite of strategies. |
| **Emergency vehicles (multiple, priority)** | Make `_emergency` a priority queue of requests; hold until all cleared; log. |
| **Green wave across junctions** | A `CorridorCoordinator` computes offsets; each `Intersection` receives a `start_offset`. |
| **Fault / blackout** | Add `FlashingRedState`/`OutOfServiceState`; a `FaultMonitor` observer triggers it. |
| **Remote monitoring** | A `MetricsListener` publishes events to a broker; see [message queues](../../HLD/07-asynchronism/01-message-queues.md). |

## 9. Testing approach

| # | Test | Expected |
|---|---|---|
| 1 | Run 30 ticks with `FixedTiming(10,3,1)` | Event timeline exactly as in the demo (golden test) |
| 2 | At every event: assert ≤ 1 phase non-red | Always true (property test over 10 000 ticks) |
| 3 | `AdaptiveTiming` with 0 cars / 100 cars | Clamped to `min_green` / `max_green` |
| 4 | `preempt` during other phase's green | Yellow + all-red still occur before emergency green |
| 5 | `preempt` for the currently green phase | Green is held; released after `clear_emergency` |
| 6 | Force N and E green | `SafetyViolation` |
| 7 | Light state transitions R→G→Y→R | Exact sequence; no direct R→Y |
| 8 | Ticker + preempt thread stress | Zero conflicting snapshots |
| 9 | Strategy returning `green=0` (bad config) | Validate in `Timing.__post_init__` (add) — rejects |
| 10 | Starting state | All RED (fail-safe default) |

```python
def test_never_two_phases_green():
    x = Intersection([NS, EW], FixedTiming(5, 2, 1))
    seen = []
    class L(SignalListener):
        def on_change(self, t, text, s):
            seen.append(any(s[a] != "R" for a in "NS") and any(s[b] != "R" for b in "EW"))
    x.subscribe(L()); x.run(1000)
    assert not any(seen)
```

## 10. Interview Q&A

**1. Why State pattern for a traffic light — isn't it just three colours?**
Honest answer: for three states with only a successor relation, a lookup table also works. State classes pay off when states have behaviour (durations, blinking, emergency, maintenance) — and they make illegal transitions unrepresentable. Show you know both.

**2. How do you guarantee two conflicting directions are never green together?**
Layers: (a) phases group compatible approaches, (b) a stage machine switches *phases*, never single lights, (c) `_check_safety` interlock before notifying anyone, (d) all-red clearance interval, (e) in hardware, an independent conflict monitor. Never rely on only one.

**3. Why an all-red interval?**
Vehicles that entered during yellow still need time to clear the intersection; it also covers red-light runners. Typically 1–2 s in practice (values vary by jurisdiction/road geometry).

**4. How would you implement the timer?**
A single scheduler thread calling `tick()` each second (or a `ScheduledExecutorService`/`threading.Timer` rescheduled with drift correction). Never one thread per light. Model time as ticks so the logic is unit-testable.

**5. How does adaptive timing work and how do you avoid starvation?**
Green ∝ waiting vehicles, clamped between `min_green` and `max_green`. To avoid starvation add a maximum wait (e.g. force a phase when it has waited > N seconds) or weight by waiting time. The clamp gives bounded cycle time.

**6. How do you handle an ambulance?**
Preemption: cut the current green short, still show yellow/all-red, give green to the emergency phase, hold while active, then resume. Authenticate/validate requests (spoofing risk) and rate-limit them.

**7. What if two emergency vehicles request conflicting phases?**
Use a priority queue keyed by priority and arrival time; serve one, then the other; never grant both. Document the policy.

**8. What are the concurrency hazards?**
Ticker vs preempt vs queue updates racing on stage/remaining. Fixed with a single lock; invariants checked inside it. Avoid I/O in the critical section.

**9. How do you scale to a city of 10,000 intersections?**
Each junction runs autonomously (fail-safe locally); a central system sends *plans* (timing offsets), not tick-by-tick commands, and receives telemetry asynchronously. Coordination data flows through a message bus. LLD → HLD: see [pub/sub](../../HLD/07-asynchronism/06-publish-subscribe.md).

**10. Why discrete ticks instead of real time?**
Determinism and fast tests; a thin adapter maps wall-clock to ticks. It also makes replaying a scenario trivial.

**11. Where is the Singleton?**
Not needed per intersection. A `CityController`/registry might be one, but prefer dependency injection for testing.

**12. What would you log/monitor?**
Every transition (observer), safety violations, preemption requests, cycle time, per-approach wait. Alert on any `SafetyViolation` or a watchdog timeout (no tick for > N seconds).

## 11. Common mistakes / red flags

- ❌ A thread/timer per light with `sleep`, causing drift and unsafe overlaps.
- ❌ No concept of **phases**; lights changed independently.
- ❌ Missing yellow/all-red intervals.
- ❌ Safety enforced only by "the schedule is correct" — no interlock.
- ❌ Emergency override that flips lights instantly (green→green for conflicting roads).
- ❌ Real time in the model, making tests slow and flaky.
- ❌ State pattern with states that all mutate a shared enum (reinventing a switch).
- ⚠️ Not stating the fail-safe default (all red / flashing red) on start or fault.

## 12. Level calibration

| Level | Looks like |
|---|---|
| **Mid** | `TrafficLight`, `Intersection`, a loop alternating NS/EW with durations; maybe enum states. Mentions yellow. |
| **Senior** | Phases, State classes (or justified table), timing Strategy, safety interlock, all-red clearance, preemption, tick-based testability, a lock around shared state, Observer for monitoring. |
| **Staff** | Treats it as a safety-critical embedded system: independent hardware conflict monitor, watchdogs, deterministic replay, formal-ish invariants/property testing, plan distribution to thousands of controllers, degraded modes (blackout, detector failure), and cybersecurity of preemption. |

## Sources

- Problem list: [ashishps1/awesome-low-level-design](https://github.com/ashishps1/awesome-low-level-design) (paraphrased; design and code are original).
- Background on OO design interviews: [donnemartin/system-design-primer](https://github.com/donnemartin/system-design-primer).
- Related: [State](../04-behavioral-patterns/05-state.md), [Strategy](../04-behavioral-patterns/03-strategy.md), [Elevator system](./15-elevator-system.md), [Vending machine](./02-vending-machine.md).
