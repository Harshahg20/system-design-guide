# Design an Elevator System (LLD)

> **Difficulty:** Hard (classic) · **Frequently reported at:** Amazon, Uber, Microsoft, Adobe (one of the most-reported OOD prompts) · **Time budget:** 45–60 min
> **Patterns used:** [State](../04-behavioral-patterns/05-state.md) (per car), [Strategy](../04-behavioral-patterns/03-strategy.md) (SCAN/LOOK scheduling + dispatch), [Observer](../04-behavioral-patterns/02-observer.md) (door-open hook), [Facade](../03-structural-patterns/05-facade.md) (controller), [Command](../04-behavioral-patterns/04-command.md) (requests as objects, optional)
> **Roadmap topic mapped:** scheduling, state machines → [roadmap → LLD map](../07-topic-mapping/01-roadmap-to-lld-map.md) · see also [Traffic signal system](./06-traffic-signal-system.md)

## 1. Problem statement & clarifying questions

Design the control software for a building with **N elevators** and **M floors**. Passengers press hall buttons (up/down) on a floor and floor buttons inside a car. The system must decide **which elevator serves which request** and **in what order each elevator visits floors**.

| Question | Why it matters | Assumed answer |
|---|---|---|
| How many cars/floors? | Dispatch complexity | 3 cars, 10 floors (configurable) |
| Hall call has direction only, or destination too? | Classic vs *destination dispatch* | Direction only (classic); destination optional in the demo for riders |
| Capacity / weight limits? | Extra state | Out of scope; mention overload |
| Optimise for what? | Strategy choice | Average wait time, with fairness (no starvation) |
| Maintenance / emergency / fire mode? | States | Out-of-service state yes; fire mode as extension |
| Real time or simulation? | Testability | Tick-based simulation (deterministic) behind a controller |
| Express cars, VIP floors, access control? | Extensions | Out of scope |

## 2. Requirements

**Functional**
- Hall call: `request_pickup(floor, direction)` → assign an elevator.
- Car call: `select_floor(car, floor)`.
- Each car moves, opens doors at requested stops, closes, continues; idles when no work.
- Take a car out of service; dispatcher avoids it.

**Non-functional**
- **No starvation**: every request is eventually served (this is why SCAN/LOOK beat "nearest request first").
- **Efficient**: minimise direction reversals/travel; dispatch cost O(#cars).
- **Thread-safe** request intake (many buttons, one control loop).
- **Pluggable** algorithms (scheduling and dispatch) and testable without real time.

**Out of scope:** door sensors, weight sensors, motor control, voice announcements.

## 3. Actors & use cases

| Actor | Use cases |
|---|---|
| Passenger | Press hall up/down; press destination inside car |
| Controller (system) | Dispatch hall calls to cars; run the tick loop |
| Maintenance | Mark car out of service / back in service |

## 4. Core entities & relationships

```mermaid
classDiagram
    class ElevatorController {
        -list elevators
        -DispatchStrategy dispatch
        +request_pickup(floor, direction)
        +select_floor(car_id, floor)
        +tick()
    }
    class Elevator {
        -int current_floor
        -Direction direction
        -set stops
        -ElevatorState state
        -SchedulingStrategy strategy
        +add_stop(floor)
        +step(now)
        +set_out_of_service()
    }
    class ElevatorState {
        <<interface>>
        +step(elevator)
    }
    class IdleState
    class MovingState
    class DoorOpenState
    class OutOfServiceState
    class SchedulingStrategy {
        <<interface>>
        +next_direction(current, direction, stops, lo, hi) Direction
    }
    class LookStrategy
    class ScanStrategy
    class DispatchStrategy {
        <<interface>>
        +select(elevators, floor, direction) Elevator
    }
    class NearestCarStrategy
    class LeastLoadedStrategy
    ElevatorController o-- Elevator
    ElevatorController --> DispatchStrategy
    Elevator --> ElevatorState
    Elevator --> SchedulingStrategy
    ElevatorState <|.. IdleState
    ElevatorState <|.. MovingState
    ElevatorState <|.. DoorOpenState
    ElevatorState <|.. OutOfServiceState
    SchedulingStrategy <|.. LookStrategy
    SchedulingStrategy <|.. ScanStrategy
    DispatchStrategy <|.. NearestCarStrategy
    DispatchStrategy <|.. LeastLoadedStrategy
```

```mermaid
stateDiagram-v2
    [*] --> Idle
    Idle --> Moving : strategy picks a direction
    Idle --> DoorOpen : stop at current floor
    Moving --> Moving : floor reached, no stop here
    Moving --> DoorOpen : floor is a requested stop
    Moving --> Idle : nothing left to do
    DoorOpen --> Idle : doors close
    Idle --> OutOfService : maintenance
    Moving --> OutOfService : maintenance
    OutOfService --> Idle : returned to service
```

**Responsibilities (SRP):** `Elevator` = physical car model + stop set; states = per-tick behaviour; `SchedulingStrategy` = *order of visits for one car*; `DispatchStrategy` = *which car for a new call*; `ElevatorController` = facade, lock, tick loop.

## 5. Design decisions & patterns

There are **two independent algorithm questions** – interviewers love when you separate them:

1. **Scheduling (one car):** given the set of requested floors, which way do I go next? → `SchedulingStrategy`.
2. **Dispatch (many cars):** a hall call arrives – which car takes it? → `DispatchStrategy`.

| Algorithm | Idea | Pros | Cons |
|---|---|---|---|
| **FCFS** | Serve in arrival order | Simple, fair in time | Zig-zag travel, poor throughput |
| **SSTF** (nearest first) | Always nearest stop | Short trips | **Starvation** of far requests |
| **SCAN** ("elevator algorithm") | Sweep to one *end*, reverse | No starvation, predictable | Travels to extremes even if nobody is there |
| **LOOK** | SCAN, but reverse at the *last request* | SCAN's fairness with less travel | Slightly more logic |

The demo shows LOOK vs SCAN on the same stops – same service order, **LOOK travels 9 floors, SCAN 11**.

**Dispatch cost function** (`NearestCarStrategy`): distance, plus a big penalty if the car is heading away or the other way (it must finish its sweep first), plus queue length; ties broken by id for determinism. `LeastLoadedStrategy` balances by queued stops (good under bursts / lobby traffic).

| Pattern | Where | Why |
|---|---|---|
| [**State**](../04-behavioral-patterns/05-state.md) | `Idle/Moving/DoorOpen/OutOfService` | Each tick does something different per state; illegal combinations (moving with doors open) become impossible |
| [**Strategy**](../04-behavioral-patterns/03-strategy.md) ×2 | scheduling and dispatch | Algorithms vary independently of car mechanics; A/B test them in simulation |
| [**Observer**](../04-behavioral-patterns/02-observer.md) | `on_door_open` callbacks | Riders board/alight, displays update, metrics collect – without the car knowing about them |
| [**Facade**](../03-structural-patterns/05-facade.md) | `ElevatorController` | One entry point; owns the lock and clock |

**Why tick-based?** A discrete `step()` makes behaviour deterministic and unit-testable. Real systems drive `step` from a timer/hardware events; the logic is identical.

**Known simplification:** stops are a plain set, so a hall call's *direction* is used only for dispatch cost, not remembered per stop. A production design keeps `up_stops`/`down_stops` (two sorted sets) so a car going up doesn't pick up a down-passenger "on the way" and strand them. See extensibility.

## 6. Implementation (Python)

```python
"""Elevator system LLD: State pattern per car, SCAN/LOOK scheduling Strategy, dispatch Strategy.
Tick-based simulation = deterministic and testable (no sleeps, no real threads needed to reason)."""
from __future__ import annotations

import threading
from abc import ABC, abstractmethod
from enum import Enum
from typing import Callable, Optional


class Direction(Enum):
    UP = 1
    DOWN = -1
    IDLE = 0


# ------------------------------------------------------------- scheduling Strategy (single car)
class SchedulingStrategy(ABC):
    @abstractmethod
    def next_direction(self, current: int, direction: Direction, stops: set[int],
                       lo: int, hi: int) -> Direction: ...


def _ahead(current: int, direction: Direction, stops: set[int]) -> bool:
    return any((s - current) * direction.value > 0 for s in stops)


class LookStrategy(SchedulingStrategy):
    """LOOK: keep going while there is a stop ahead, else reverse, else idle."""

    def next_direction(self, current, direction, stops, lo, hi):
        if not stops:
            return Direction.IDLE
        if direction is not Direction.IDLE and _ahead(current, direction, stops):
            return direction
        for d in (Direction.UP, Direction.DOWN):  # (re)choose; prefer current heading
            if d is not direction and _ahead(current, d, stops):
                return d
        return Direction.IDLE  # only a stop at the current floor remains


class ScanStrategy(SchedulingStrategy):
    """SCAN ('classic elevator'): sweep to the physical end before reversing."""

    def next_direction(self, current, direction, stops, lo, hi):
        if not stops:
            return Direction.IDLE
        if direction is Direction.UP and current < hi:
            return Direction.UP
        if direction is Direction.DOWN and current > lo:
            return Direction.DOWN
        if direction is Direction.UP:  # hit the top
            return Direction.DOWN
        if direction is Direction.DOWN:  # hit the bottom
            return Direction.UP
        return Direction.UP if _ahead(current, Direction.UP, stops) else Direction.DOWN


# ------------------------------------------------------------- State pattern (per elevator)
class ElevatorState(ABC):
    name = "?"

    @abstractmethod
    def step(self, e: Elevator) -> None: ...


class IdleState(ElevatorState):
    name = "IDLE"

    def step(self, e: Elevator) -> None:
        if e.current_floor in e.stops:
            e.state = DoorOpenState()
            e.state.arrive(e)
            return
        d = e.strategy.next_direction(e.current_floor, e.direction, e.stops, e.min_floor, e.max_floor)
        e.direction = d
        if d is not Direction.IDLE:
            e.state = MovingState()
            e.state.step(e)  # start moving in the same tick


class MovingState(ElevatorState):
    name = "MOVING"

    def step(self, e: Elevator) -> None:
        d = e.strategy.next_direction(e.current_floor, e.direction, e.stops, e.min_floor, e.max_floor)
        e.direction = d  # re-evaluated every floor: SCAN must turn at the end, new calls can arrive
        if d is Direction.IDLE:
            e.state = IdleState()
            return
        e.current_floor += d.value
        if e.current_floor in e.stops:
            e.state = DoorOpenState()
            e.state.arrive(e)


class DoorOpenState(ElevatorState):
    name = "DOOR_OPEN"

    def arrive(self, e: Elevator) -> None:
        e.stops.discard(e.current_floor)
        e.log(f"opens doors at floor {e.current_floor}")
        for cb in e.on_door_open:  # Observer hook: riders board/alight here
            cb(e)

    def step(self, e: Elevator) -> None:  # one tick with doors open, then close
        e.state = IdleState()
        if not e.stops:
            e.direction = Direction.IDLE


class OutOfServiceState(ElevatorState):
    name = "OUT_OF_SERVICE"

    def step(self, e: Elevator) -> None:
        pass


class Elevator:
    def __init__(self, eid: str, strategy: SchedulingStrategy, min_floor: int = 0, max_floor: int = 9,
                 start: int = 0, logger: Optional[Callable[[str], None]] = None) -> None:
        self.id, self.strategy = eid, strategy
        self.min_floor, self.max_floor = min_floor, max_floor
        self.current_floor = start
        self.direction = Direction.IDLE
        self.state: ElevatorState = IdleState()
        self.stops: set[int] = set()
        self.on_door_open: list[Callable[[Elevator], None]] = []
        self._logger, self.clock = logger, 0

    def log(self, msg: str) -> None:
        if self._logger:
            self._logger(f"t={self.clock:<2} {self.id}: {msg}")

    def add_stop(self, floor: int) -> None:
        if not self.min_floor <= floor <= self.max_floor:
            raise ValueError(f"floor {floor} out of range")
        if isinstance(self.state, OutOfServiceState):
            raise RuntimeError(f"{self.id} is out of service")
        self.stops.add(floor)

    def step(self, now: int) -> None:
        self.clock = now
        self.state.step(self)

    def set_out_of_service(self) -> None:
        self.state, self.direction = OutOfServiceState(), Direction.IDLE

    @property
    def in_service(self) -> bool:
        return not isinstance(self.state, OutOfServiceState)


# ------------------------------------------------------------- dispatch Strategy (many cars)
class DispatchStrategy(ABC):
    @abstractmethod
    def select(self, elevators: list[Elevator], floor: int, direction: Direction) -> Elevator: ...


class NearestCarStrategy(DispatchStrategy):
    """Cost = distance, plus penalties when the car would have to finish/reverse first."""

    def select(self, elevators, floor, direction):
        def cost(e: Elevator) -> tuple[int, str]:
            dist = abs(e.current_floor - floor)
            if e.direction is Direction.IDLE:
                c = dist
            elif e.direction is direction and (floor - e.current_floor) * e.direction.value >= 0:
                c = dist  # on its way, same heading: nearly free
            else:
                c = dist + 2 * (e.max_floor - e.min_floor)  # must finish current sweep first
            return c + len(e.stops), e.id  # tie-break: fewer queued stops, then id

        return min((e for e in elevators if e.in_service), key=cost)


class LeastLoadedStrategy(DispatchStrategy):
    def select(self, elevators, floor, direction):
        return min((e for e in elevators if e.in_service),
                   key=lambda e: (len(e.stops), abs(e.current_floor - floor), e.id))


# ------------------------------------------------------------- controller (facade)
class ElevatorController:
    def __init__(self, elevators: list[Elevator], dispatch: DispatchStrategy) -> None:
        self.elevators, self.dispatch = elevators, dispatch
        self._boarding: dict[tuple[str, int], list[int]] = {}  # (car, floor) -> destinations
        self._lock = threading.RLock()  # requests arrive on many threads; tick() on one
        self.now = 0
        for e in elevators:
            e.on_door_open.append(self._riders_board)

    def request_pickup(self, floor: int, direction: Direction, destination: Optional[int] = None) -> str:
        """Hall call. `destination` models the rider who will press a car button after boarding."""
        with self._lock:
            car = self.dispatch.select(self.elevators, floor, direction)
            car.add_stop(floor)
            if destination is not None:
                self._boarding.setdefault((car.id, floor), []).append(destination)
            return car.id

    def select_floor(self, car_id: str, floor: int) -> None:  # car-panel button
        with self._lock:
            next(e for e in self.elevators if e.id == car_id).add_stop(floor)

    def _riders_board(self, car: Elevator) -> None:
        for dest in self._boarding.pop((car.id, car.current_floor), []):
            car.add_stop(dest)
            car.log(f"rider boards at {car.current_floor}, presses {dest}")

    def tick(self) -> None:
        with self._lock:
            self.now += 1
            for e in self.elevators:
                e.step(self.now)

    def run(self, ticks: int) -> None:
        for _ in range(ticks):
            self.tick()

    def idle(self) -> bool:
        return all(not e.stops and isinstance(e.state, IdleState) for e in self.elevators if e.in_service)


def travel_order(strategy: SchedulingStrategy, start: int, direction: Direction,
                 stops: list[int]) -> tuple[list[int], int]:
    """Single car, fixed stop set: (floors where doors open, total floors travelled)."""
    out: list[int] = []
    car = Elevator("X", strategy, 0, 9, start, logger=lambda m: out.append(int(m.rsplit(" ", 1)[1])))
    car.direction = direction
    for s in stops:
        car.add_stop(s)
    moved, prev = 0, start
    for t in range(1, 60):
        car.step(t)
        moved += abs(car.current_floor - prev)
        prev = car.current_floor
    return out, moved


if __name__ == "__main__":
    print("== A. LOOK vs SCAN on the same requests (car at floor 5 heading UP, stops 7, 2, 8, 3) ==")
    for strat in (LookStrategy(), ScanStrategy()):
        order, moved = travel_order(strat, 5, Direction.UP, [7, 2, 8, 3])
        print(f"{type(strat).__name__:<13} serves floors in order {order}, travels {moved} floors")

    print("\n== B. Three cars, ten floors, NearestCar dispatch ==")
    events: list[str] = []
    cars = [Elevator("E1", LookStrategy(), 0, 9, 0, events.append),
            Elevator("E2", LookStrategy(), 0, 9, 5, events.append),
            Elevator("E3", LookStrategy(), 0, 9, 9, events.append)]
    ctl = ElevatorController(cars, NearestCarStrategy())
    reqs = [(2, Direction.UP, 8), (6, Direction.DOWN, 1), (8, Direction.DOWN, 0)]
    for floor, d, dest in reqs:
        car = ctl.request_pickup(floor, d, dest)
        print(f"hall call floor {floor} {d.name:<4} (to {dest}) -> assigned {car}")
    ctl.run(20)
    print("\n".join(events))
    print("all idle:", ctl.idle(), "| positions:", {e.id: e.current_floor for e in cars})

    print("\n== C. Maintenance: E2 goes out of service, new call avoids it ==")
    cars[1].set_out_of_service()
    print("hall call floor 1 UP ->", ctl.request_pickup(1, Direction.UP), "(E2 sits on floor 1 but is out of service)")

    print("\n== D. Concurrent hall calls from 6 threads ==")
    cars2 = [Elevator(f"F{i}", LookStrategy(), 0, 9, 0) for i in range(2)]
    ctl2 = ElevatorController(cars2, LeastLoadedStrategy())
    ts = [threading.Thread(target=ctl2.request_pickup, args=(f, Direction.UP)) for f in (1, 2, 3, 4, 5, 6)]
    [t.start() for t in ts]; [t.join() for t in ts]
    print("stops per car:", {e.id: sorted(e.stops) for e in cars2}, "-> balanced by LeastLoaded")
    ctl2.run(30)
    print("all idle after 30 ticks:", ctl2.idle())
```

**Demo output (real run, Python 3.14):**

```text
== A. LOOK vs SCAN on the same requests (car at floor 5 heading UP, stops 7, 2, 8, 3) ==
LookStrategy  serves floors in order [7, 8, 3, 2], travels 9 floors
ScanStrategy  serves floors in order [7, 8, 3, 2], travels 11 floors

== B. Three cars, ten floors, NearestCar dispatch ==
hall call floor 2 UP   (to 8) -> assigned E1
hall call floor 6 DOWN (to 1) -> assigned E2
hall call floor 8 DOWN (to 0) -> assigned E3
t=1  E2: opens doors at floor 6
t=1  E2: rider boards at 6, presses 1
t=1  E3: opens doors at floor 8
t=1  E3: rider boards at 8, presses 0
t=2  E1: opens doors at floor 2
t=2  E1: rider boards at 2, presses 8
t=7  E2: opens doors at floor 1
t=9  E1: opens doors at floor 8
t=10 E3: opens doors at floor 0
all idle: True | positions: {'E1': 8, 'E2': 1, 'E3': 0}

== C. Maintenance: E2 goes out of service, new call avoids it ==
hall call floor 1 UP -> E3 (E2 sits on floor 1 but is out of service)

== D. Concurrent hall calls from 6 threads ==
stops per car: {'F0': [1, 3, 5], 'F1': [2, 4, 6]} -> balanced by LeastLoaded
all idle after 30 ticks: True
```

## 7. Concurrency & consistency considerations

- **Many producers, one consumer.** Button presses arrive on arbitrary threads; the control loop ticks on one. `ElevatorController` guards request intake and `tick` with an `RLock`; `Elevator.stops` is only touched under it. Demo D fires 6 simultaneous hall calls – no lost stops.
- **Alternative: actor/queue model.** Each car owns a thread and an inbox (`queue.Queue`); the controller only enqueues messages. No shared mutable state → fewer locks (see [concurrency patterns](../05-concurrency/02-concurrency-patterns.md)).
- **Dispatch races:** between `select` and `add_stop` the car may go out of service. Here both run under the controller lock; with per-car actors, `add_stop` can reply "rejected" and the controller re-dispatches.
- **Idempotency:** pressing the same button twice must not create two stops – a `set` gives that for free.
- **Starvation / liveness:** SCAN/LOOK guarantee every pending floor is reached within one sweep in each direction. SSTF would not.
- **Safety invariants** (never violated by design): doors open only in `DoorOpen`; the car moves only in `Moving`; out-of-service cars accept no stops.

## 8. Extensibility — "what if the interviewer adds…"

| Follow-up | How the design absorbs it |
|---|---|
| **Per-direction stops** (`up_stops`, `down_stops`) | Change `stops` into two sorted sets; `SchedulingStrategy` signature unchanged (pass both) |
| **Peak-hour policies** (morning: send idle cars to lobby) | Another `SchedulingStrategy`/`DispatchStrategy`, or an `IdleParkingStrategy` invoked by `IdleState` |
| **Destination dispatch** (passenger enters floor at the hall) | `request_pickup(floor, destination)` → dispatcher groups riders by destination, cost function includes both |
| **Weight/capacity limit** | `OverloadedState` (doors stay open, ignore stops) entered via sensor event; dispatch skips full cars |
| **Fire / emergency mode** | New state `EmergencyState` that clears stops and drives to ground; controller sets it on all cars |
| **Express / zoned cars** | Car has `served_floors`; dispatch filters on it |
| **VIP / access control floors** | Decorator on `add_stop` that checks permissions |
| **Metrics (avg wait)** | Observer subscribed to pickup-request and door-open events |

## 9. Testing approach

1. **Scheduling unit tests** (pure functions): table of `(current, direction, stops, lo, hi) → expected direction` for LOOK and SCAN, including *empty*, *stop at current floor*, *only behind*, *boundary floor*.
2. **Single-car simulation:** feed stops, run N ticks, assert the *order* doors open (demo A) and total floors travelled.
3. **State tests:** `DoorOpen` always returns to `Idle`; `OutOfService.step` is a no-op; `add_stop` on an out-of-service car raises.
4. **Dispatch tests:** idle car at the same floor wins; a car moving toward the caller in the same direction beats an idle car far away; out-of-service cars never chosen; deterministic tie-break.
5. **Starvation test:** keep adding near stops; verify a far stop is still served (LOOK) – and that SSTF would fail it.
6. **Concurrency test:** hammer `request_pickup` from many threads and assert every floor ends up in some car's stop set exactly once.
7. **Property test:** random requests, run to idle, assert all stops served and all cars `IDLE`.

## 10. Interview Q&A

| # | Question | Model answer |
|---|---|---|
| 1 | Why separate scheduling from dispatch? | Different problems: per-car visit order vs. fleet assignment. Separate strategies can be swapped/tested independently. |
| 2 | SCAN vs LOOK? | SCAN sweeps to the physical end; LOOK reverses at the last pending request – same fairness, less travel (demo: 9 vs 11 floors). |
| 3 | Why not nearest-request-first? | Starvation: a steady stream of near requests can postpone a far one forever. |
| 4 | Complexity of choosing the next stop? | O(#stops) with a set scan; O(log n) with sorted structures (`bisect`/`SortedSet`) – fine for a building. Dispatch is O(#cars). |
| 5 | How do you pick the best car for a hall call? | Cost = distance + penalties (moving away/opposite direction, queue length); choose min, deterministic tie-break. Consider idle-first and lobby parking. |
| 6 | How is the State pattern used here? | Car behaviour per tick is delegated to the current state object; transitions are explicit; adding `OutOfService`/`Emergency` is a new class. |
| 7 | What about a hall call while a car is already travelling past that floor in the right direction? | `NearestCar` cost treats "ahead, same heading" as nearly free; the stop is merged into the car's set. |
| 8 | How do you make it testable? | Tick-based simulation, no sleeps, injected strategies, observer hooks for assertions. |
| 9 | How do you handle concurrency? | Single lock in controller for intake/tick, or actor-per-car with inbox. Sets make duplicate button presses idempotent. |
| 10 | What happens with 100 floors / 20 cars? | Same design; use sorted sets per direction (O(log n)), zone cars, destination dispatch; dispatch can use a priority index or run per-zone. |
| 11 | How would you simulate and tune algorithms? | Drive the controller with synthetic traffic (up-peak, down-peak, interfloor), compare average/95th-percentile wait. |
| 12 | What if two cars are assigned the same call? | Assign exactly once under the lock; if re-dispatching on failure, cancel the earlier assignment (or make stops idempotent so the duplicate is harmless). |

## 11. Common mistakes / red flags

- ❌ One class with `if direction == UP … elif …` everywhere (no State/Strategy).
- ❌ Mixing scheduling with dispatch in one "algorithm".
- ❌ Starvation-prone logic (nearest request first) without acknowledging it.
- ❌ Moving past the top/bottom floor or letting a car move with doors "open".
- ❌ Real `time.sleep` in the core logic – untestable.
- ❌ No handling for out-of-service cars, duplicate requests, or requests at the current floor.
- ❌ Global mutable lists touched by many threads without a lock.
- ❌ Jumping to code before agreeing on classic vs destination dispatch.

## 12. Level calibration

| Level | What the answer looks like |
|---|---|
| **Mid (SDE-2)** | Entities (Elevator, Request, Controller), a working single-direction movement loop, basic nearest-car assignment, some states. |
| **Senior** | State + Strategy for both scheduling and dispatch, LOOK/SCAN explained with trade-offs, deterministic simulation, thread-safe intake, tests incl. starvation. |
| **Staff** | Quantifies (wait-time percentiles), compares destination dispatch / zoning / machine-learned traffic prediction, fault tolerance (a car fails mid-trip → reassign its stops), safety invariants, observability, and a simulation harness to tune policies. |

## Sources

- Problem framing: [ashishps1/awesome-low-level-design](https://github.com/ashishps1/awesome-low-level-design) and [donnemartin/system-design-primer](https://github.com/donnemartin/system-design-primer) (paraphrased; code and analysis original).
- Algorithms: [Elevator algorithm / SCAN (Wikipedia)](https://en.wikipedia.org/wiki/Elevator_algorithm).
