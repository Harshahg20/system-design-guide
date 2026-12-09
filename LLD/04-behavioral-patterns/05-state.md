# State Pattern

> **Category:** Behavioral · **Level:** Intermediate · **Read time:** ~15 min
> **Prerequisites:** [Strategy](03-strategy.md), [UML state diagrams](../01-foundations/06-uml-diagrams.md)

## 1. Intent

Allow an object to **alter its behaviour when its internal state changes**, so it appears to change its class. Each state is a separate object that encapsulates the behaviour (and the legal transitions) for that state; the context delegates to the current state object.

## 2. Problem it solves (the "before")

A vending machine tracks state in a string/enum and every method is a wall of `if state == ...` checks.

```python
class VendingMachine:
    def __init__(self):
        self.state = "IDLE"          # IDLE, HAS_MONEY, DISPENSING
        self.balance = 0

    def insert_coin(self, amount):
        if self.state == "IDLE":
            self.balance += amount; self.state = "HAS_MONEY"
        elif self.state == "HAS_MONEY":
            self.balance += amount
        elif self.state == "DISPENSING":
            print("wait, dispensing")

    def select(self, price):
        if self.state == "IDLE":
            print("insert coin first")
        elif self.state == "HAS_MONEY":
            if self.balance >= price:
                self.state = "DISPENSING"
            else:
                print("insufficient")
        elif self.state == "DISPENSING":
            print("busy")
    # ... eject(), dispense() each with the same state ladder

if __name__ == "__main__":
    vm = VendingMachine(); vm.select(50); vm.insert_coin(60); vm.select(50)
    print(vm.state)
```

**Pain:** every operation repeats the same conditional ladder (N states × M operations), adding a state edits every method (OCP), illegal transitions hide in the cracks, and tests need to enumerate state combinations by hand.

## 3. Structure

```mermaid
classDiagram
    class State {
        <<interface>>
        +insert_coin(m, amount)
        +select(m, price)
        +dispense(m)
        +cancel(m)
    }
    class IdleState
    class HasMoneyState
    class DispensingState
    class VendingMachine {
        -state: State
        -balance
        +set_state(s)
        +insert_coin(amount)
        +select(price)
    }
    State <|.. IdleState
    State <|.. HasMoneyState
    State <|.. DispensingState
    VendingMachine o--> State
```

```mermaid
stateDiagram-v2
    [*] --> Idle
    Idle --> HasMoney : insert_coin
    HasMoney --> HasMoney : insert_coin
    HasMoney --> Dispensing : select (enough money)
    HasMoney --> Idle : cancel (refund)
    Dispensing --> Idle : dispense / change
```

## 4. Implementation (after)

Two flavours: (A) classic State objects (behaviour in classes) and (B) a **table-driven state machine** (transitions as data), which is often easier to validate and extend.

```python
from __future__ import annotations
from abc import ABC, abstractmethod
from enum import Enum, auto


# ---------- A. State objects ---------------------------------------------------
class State(ABC):
    def insert_coin(self, m: "VendingMachine", amount: int): print("  ✗ not allowed now")
    def select(self, m: "VendingMachine", price: int): print("  ✗ not allowed now")
    def dispense(self, m: "VendingMachine"): print("  ✗ not allowed now")
    def cancel(self, m: "VendingMachine"): print("  ✗ not allowed now")


class Idle(State):
    def insert_coin(self, m, amount):
        m.balance += amount
        m.set_state(HasMoney())
    def select(self, m, price): print("  insert coin first")


class HasMoney(State):
    def insert_coin(self, m, amount): m.balance += amount
    def select(self, m, price):
        if m.balance < price:
            print(f"  need {price - m.balance} more")
            return
        m.pending_price = price
        m.set_state(Dispensing())
        m.dispense()                       # automatic transition
    def cancel(self, m):
        print(f"  refund {m.balance}")
        m.balance = 0
        m.set_state(Idle())


class Dispensing(State):
    def dispense(self, m):
        change = m.balance - m.pending_price
        print(f"  dispensed item, change {change}")
        m.balance = 0
        m.set_state(Idle())


class VendingMachine:                       # Context: delegates everything
    def __init__(self):
        self.balance = 0
        self.pending_price = 0
        self._state: State = Idle()
    def set_state(self, s: State):
        print(f"  [{type(self._state).__name__} -> {type(s).__name__}]")
        self._state = s
    def insert_coin(self, a): self._state.insert_coin(self, a)
    def select(self, p): self._state.select(self, p)
    def dispense(self): self._state.dispense(self)
    def cancel(self): self._state.cancel(self)


# ---------- B. Table-driven state machine (transitions as data) ---------------
class S(Enum):
    DRAFT = auto(); SUBMITTED = auto(); APPROVED = auto(); REJECTED = auto()

class E(Enum):
    SUBMIT = auto(); APPROVE = auto(); REJECT = auto(); REOPEN = auto()

TRANSITIONS = {
    (S.DRAFT, E.SUBMIT): S.SUBMITTED,
    (S.SUBMITTED, E.APPROVE): S.APPROVED,
    (S.SUBMITTED, E.REJECT): S.REJECTED,
    (S.REJECTED, E.REOPEN): S.DRAFT,
}

class Order:
    def __init__(self): self.state = S.DRAFT
    def fire(self, event: E) -> S:
        try:
            self.state = TRANSITIONS[(self.state, event)]
        except KeyError:
            raise ValueError(f"illegal: {event.name} in {self.state.name}") from None
        return self.state


if __name__ == "__main__":
    vm = VendingMachine()
    print("select first:");        vm.select(50)
    print("insert 30:");           vm.insert_coin(30)
    print("select 50 (short):");   vm.select(50)
    print("insert 40, select:");   vm.insert_coin(40); vm.select(50)
    print("dispense when idle:");  vm.dispense()

    o = Order()
    print(o.fire(E.SUBMIT), o.fire(E.REJECT), o.fire(E.REOPEN))
    try:
        o.fire(E.APPROVE)
    except ValueError as e:
        print("error:", e)
```

**Design notes**

- Default methods on the base `State` give "illegal operation" behaviour once; each state only overrides what is legal.
- **Stateless states** can be singletons/flyweights (shared, no per-context fields). Keep data (`balance`) in the context.
- Who owns transitions? *States* (decentralised, here) or the *context/table* (centralised). Tables win when you need to render a diagram, validate completeness, or load rules from config; State objects win when behaviour per state is large.
- Add **entry/exit actions** (`on_enter`, `on_exit`) and **guards** (conditions on a transition) when states get complex.
- Persist the state as an enum/string; rebuild the state object on load. For concurrent access guard `fire()` with a lock or compare-and-swap on a version column ([Concurrency fundamentals](../05-concurrency/01-concurrency-fundamentals.md)).

## 5. Real-world usage

| Where | Detail |
|---|---|
| Java / libs | `Thread.State`, Spring StateMachine, `javax.faces` lifecycle, TCP connection states (LISTEN/ESTABLISHED/…) |
| Python | `transitions` library, `asyncio.Future` (pending/done/cancelled), Django-FSM |
| Domain | Order lifecycle (placed→paid→shipped→delivered), payment (created→authorised→captured→refunded), documents (draft→review→published), CI job states |
| Infra | Circuit breaker (closed/open/half-open): see [resiliency patterns](../../HLD/11-reliability-resiliency-security/02-resiliency-patterns.md), async request-reply status |

**LLD interview problems that use it:** [Vending Machine](../06-lld-problems/02-vending-machine.md), [Tic-Tac-Toe](../06-lld-problems/03-tic-tac-toe.md) (game status), [Traffic Signal](../06-lld-problems/06-traffic-signal-system.md), [Task Management](../06-lld-problems/07-task-management-system.md), [Coffee Machine](../06-lld-problems/10-coffee-vending-machine.md), [ATM](../06-lld-problems/14-atm.md), [Elevator](../06-lld-problems/15-elevator-system.md), [Library](../06-lld-problems/16-library-management.md) (copy: available/loaned/reserved), [Car Rental](../06-lld-problems/19-car-rental-system.md), [Hotel](../06-lld-problems/20-hotel-management.md), [Auction](../06-lld-problems/21-online-auction.md), [Digital Wallet](../06-lld-problems/22-digital-wallet.md) (txn), [Movie Booking](../06-lld-problems/26-movie-ticket-booking.md) (seat: available/held/booked), [Ride Sharing](../06-lld-problems/27-ride-sharing.md), [Food Delivery](../06-lld-problems/28-food-delivery.md), [Shopping Cart](../06-lld-problems/29-online-shopping-cart.md) (order), [Brokerage](../06-lld-problems/30-stock-brokerage.md), [Job Scheduler](../06-lld-problems/36-job-scheduler.md), [Call Center](../06-lld-problems/11-call-center.md), [Chess](../06-lld-problems/25-chess-game.md).

## 6. Pros and cons

| ✅ Pros | ❌ Cons |
|---|---|
| Removes giant conditionals; one class per state (SRP) | More classes; transitions spread over many files |
| Add states without touching others (OCP) | Overkill for 2 states / 1 transition |
| Illegal transitions are explicit and testable | States may need access to context internals |
| Easy to visualise as a state diagram | Shared mutable context needs care under concurrency |

## 7. Pattern vs look-alike (Strategy vs State vs Command)

| Aspect | State | Strategy | Command |
|---|---|---|---|
| Trigger to change | Events / internal conditions | Client's choice or config | Client creates each one |
| Aware of siblings | **Yes** (knows next state) | No | No |
| Changes how often | Constantly during the object's life | Rarely (usually set once) | Each request is new |
| Holds | Behaviour + transitions | Algorithm | Action + receiver + args |
| Example | Order: Placed → Shipped | `HourlyPricing` vs `FlatPricing` | `Withdraw(100)` |

Same UML shape as [Strategy](03-strategy.md); different **intent and ownership of the switch**. Use a table (or `Enum` + `match`) instead of State objects when states differ only in *transitions*, not behaviour. See also [Command](04-command.md) and the [cheat sheet](12-pattern-selection-cheatsheet.md).

## 8. Interview Q&A

1. **Explain State with an example.** — Vending machine: behaviour of `insert_coin`/`select` depends on Idle/HasMoney/Dispensing; each is a class and the machine delegates, changing the current state object on events.
2. **State vs Strategy?** — Strategy is chosen externally and independent; State changes itself/its context as a result of events and states know transitions.
3. **Who should own transitions?** — Either states (distributed, extensible per state) or a central table (easy to validate/visualise); choose by complexity and need for tooling.
4. **How to avoid creating state objects each time?** — Make them stateless singletons (Flyweight) and keep data in the context.
5. **How to handle illegal operations?** — Default implementation in the base class raising or logging; or return a result type. Don't silently ignore.
6. **How do you persist and restore state?** — Store the enum/name; map back to the state object on load; keep transitions idempotent for retried events.
7. **How do you make state transitions thread-safe?** — Lock per entity, or optimistic concurrency (`UPDATE ... WHERE state='X' AND version=n`), or serialise events through an actor/queue.
8. **How does this relate to FSM/Statecharts?** — State pattern is an OO implementation of a finite state machine; hierarchical states and guards extend it.
9. **How would you model a seat in movie booking?** — `Available → Held (TTL) → Booked`, with `Held → Available` on expiry; a scheduler or lazy check releases expired holds ([problem 26](../06-lld-problems/26-movie-ticket-booking.md)).
10. **When is State overkill?** — Few states, simple transitions, no per-state behaviour: use an `Enum` and a transition map.

**Interviewer's lens:** do you draw the state diagram first, enumerate (state, event) pairs including the illegal ones, and decide who owns transitions deliberately?

## 9. Common mistakes

- `if state == ...` ladders surviving inside "State" classes.
- States that hold per-request data, making them non-shareable.
- Missing transitions (stuck states) or no handling of illegal events.
- Context exposing `set_state` publicly so anyone can break the machine.
- Calling it State when it is really Strategy (client picks, no transitions).

## 10. Cheat sheet

- State = behaviour switches with state; context delegates to the current state object.
- Draw the state diagram → list (state, event) → implement.
- Base class default = illegal; override only legal operations.
- Stateless states ⇒ share instances; keep data in the context.
- Table-driven FSM for config/validation; State objects for rich behaviour.
- Next: [Template Method](06-template-method.md) · [Strategy](03-strategy.md) · [Selection cheat sheet](12-pattern-selection-cheatsheet.md).
