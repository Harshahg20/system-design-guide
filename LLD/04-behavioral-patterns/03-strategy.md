# Strategy Pattern

> **Category:** Behavioral · **Level:** Beginner · **Read time:** ~13 min
> **Prerequisites:** [SOLID](../01-foundations/04-solid-principles.md) (OCP, DIP), [Class relationships](../01-foundations/03-class-relationships.md) (composition over inheritance)

## 1. Intent

Define a **family of interchangeable algorithms**, encapsulate each one behind a common interface, and let the client (the *context*) choose or swap them at runtime. The context delegates the "how" and keeps only the "what".

## 2. Problem it solves (the "before")

A parking lot computes fees. Every new pricing rule adds another `elif` to the same method.

```python
class ParkingFee:
    def compute(self, minutes: int, kind: str) -> float:
        if kind == "hourly":
            return (minutes // 60 + 1) * 20
        elif kind == "flat":
            return 100
        elif kind == "weekend":
            return (minutes // 60 + 1) * 30
        # elif kind == "ev_discount": ... (and the next, and the next)
        raise ValueError(kind)

if __name__ == "__main__":
    print(ParkingFee().compute(130, "hourly"))
```

**Pain:** one class knows every algorithm (SRP violation), editing it for each new rule risks regressions (OCP violation), `kind` strings are error-prone, algorithms can't be unit-tested in isolation, and you cannot pick an algorithm per customer at runtime without more conditionals.

## 3. Structure

```mermaid
classDiagram
    class PricingStrategy {
        <<interface>>
        +price(minutes) float
    }
    class HourlyPricing { +price(minutes) float }
    class FlatPricing { +price(minutes) float }
    class WeekendPricing { +price(minutes) float }
    class ParkingTicket {
        -strategy: PricingStrategy
        +set_strategy(s)
        +checkout(minutes) float
    }
    PricingStrategy <|.. HourlyPricing
    PricingStrategy <|.. FlatPricing
    PricingStrategy <|.. WeekendPricing
    ParkingTicket o--> PricingStrategy
```

## 4. Implementation (after)

Three equivalent Pythonic forms. In interviews show the class form first, then mention that a function is already a strategy.

```python
from __future__ import annotations
from abc import ABC, abstractmethod
from typing import Callable
import math


# ---- Form 1: classic interface + concrete strategies -------------------------
class PricingStrategy(ABC):
    @abstractmethod
    def price(self, minutes: int) -> float: ...


class HourlyPricing(PricingStrategy):
    def __init__(self, rate_per_hour: float = 20):
        self.rate = rate_per_hour
    def price(self, minutes: int) -> float:
        return math.ceil(minutes / 60) * self.rate


class FlatPricing(PricingStrategy):
    def __init__(self, amount: float = 100):
        self.amount = amount
    def price(self, minutes: int) -> float:
        return self.amount


class EvDiscount(PricingStrategy):
    """A strategy may wrap another one (Decorator-ish composition)."""
    def __init__(self, inner: PricingStrategy, pct: float = 0.5):
        self.inner, self.pct = inner, pct
    def price(self, minutes: int) -> float:
        return self.inner.price(minutes) * (1 - self.pct)


class ParkingTicket:                      # the Context
    def __init__(self, strategy: PricingStrategy):
        self._strategy = strategy         # injected (DIP)

    def set_strategy(self, s: PricingStrategy) -> None:
        self._strategy = s                # swap at runtime

    def checkout(self, minutes: int) -> float:
        return self._strategy.price(minutes)


# ---- Form 2: a function is already a strategy ---------------------------------
Pricing = Callable[[int], float]
def night_rate(minutes: int) -> float: return min(60, minutes * 0.5)

class FuncTicket:
    def __init__(self, pricing: Pricing): self.pricing = pricing
    def checkout(self, minutes: int) -> float: return self.pricing(minutes)


# ---- Form 3: registry keyed by name (config-driven selection) -----------------
REGISTRY: dict[str, PricingStrategy] = {
    "hourly": HourlyPricing(),
    "flat": FlatPricing(),
    "ev": EvDiscount(HourlyPricing()),
}

def strategy_for(name: str) -> PricingStrategy:
    try:
        return REGISTRY[name]
    except KeyError:
        raise ValueError(f"unknown pricing '{name}'") from None


if __name__ == "__main__":
    t = ParkingTicket(HourlyPricing())
    print("hourly 130m :", t.checkout(130))
    t.set_strategy(FlatPricing(80))
    print("flat        :", t.checkout(130))
    t.set_strategy(strategy_for("ev"))
    print("ev (50% off):", t.checkout(130))
    print("function    :", FuncTicket(night_rate).checkout(90))
    print("lambda      :", FuncTicket(lambda m: m * 0.1).checkout(90))
```

**Choosing the strategy:** the context can take it in the constructor (fixed per object), via a setter (changeable), or per call (`checkout(minutes, strategy)`), the last being the most stateless and thread-friendly. A small **factory** or registry maps config/user input to a strategy so the `if/elif` lives in exactly one place ([Factory Method](../02-creational-patterns/02-factory-method.md)).

## 5. Real-world usage

| Where | Detail |
|---|---|
| Python | `sorted(key=...)`, `functools.cmp_to_key`, `logging.Formatter`, `json.dumps(default=...)` |
| Java | `Comparator` passed to `Collections.sort`, `LayoutManager` in Swing, Spring `ResourceLoader`/`PasswordEncoder`, `ThreadPoolExecutor.RejectedExecutionHandler` |
| Infra | Load-balancing algorithms ([round robin, least-conn](../../HLD/04-load-balancing-and-app-layer/02-load-balancing-algorithms.md)), cache eviction (LRU/LFU), retry/backoff policies, compression codecs, auth schemes |
| ML | Pluggable loss functions, optimisers, tokenizers |

**LLD interview problems that use it:** [Parking Lot](../06-lld-problems/01-parking-lot.md) (pricing, spot allocation), [Snake & Ladder](../06-lld-problems/04-snake-and-ladder.md) (dice), [Blackjack](../06-lld-problems/09-deck-of-cards-blackjack.md) (dealer/player policy), [Coffee Machine](../06-lld-problems/10-coffee-vending-machine.md), [Call Center](../06-lld-problems/11-call-center.md) (call routing), [Hash Map](../06-lld-problems/12-hash-map.md) (hash/collision), [LRU Cache](../06-lld-problems/13-lru-cache.md) (eviction), [Elevator](../06-lld-problems/15-elevator-system.md) (scheduling), [Rate Limiter](../06-lld-problems/18-rate-limiter.md) (token bucket vs sliding window), [Car Rental](../06-lld-problems/19-car-rental-system.md) & [Hotel](../06-lld-problems/20-hotel-management.md) (pricing), [Auction](../06-lld-problems/21-online-auction.md), [Splitwise](../06-lld-problems/23-splitwise.md) (equal/exact/percent split), [Ride Sharing](../06-lld-problems/27-ride-sharing.md) (matching, fare), [Food Delivery](../06-lld-problems/28-food-delivery.md), [Shopping Cart](../06-lld-problems/29-online-shopping-cart.md) (discounts), [Brokerage](../06-lld-problems/30-stock-brokerage.md), [Music Streaming](../06-lld-problems/31-music-streaming.md) (recommendation), [Job Scheduler](../06-lld-problems/36-job-scheduler.md).

## 6. Pros and cons

| ✅ Pros | ❌ Cons |
|---|---|
| Removes conditional sprawl; OCP-friendly | More classes/objects than a simple `if` |
| Algorithms isolated, testable, reusable | Client must know the differences to pick one |
| Swap at runtime; composition over inheritance | Strategies may need data from the context (leaky interface or fat parameter list) |
| Lets teams add algorithms independently | Overkill if the algorithm never varies |

## 7. Pattern vs look-alike

| | Strategy | State | Command | Template Method |
|---|---|---|---|---|
| Intent | Pick **how** to do one thing | Behaviour **changes as object's state changes** | Package a **request** as an object | Fix skeleton, vary steps |
| Who switches? | **Client** (or config) | **State objects themselves** transition | Invoker queues/executes | Subclass fixed at compile time |
| Do variants know each other? | No, independent | Yes, states know successors | No | n/a |
| Typical API | `price(x)` | `handle(ctx)` + `next state` | `execute()/undo()` | `run()` calls hooks |
| Mechanism | Composition | Composition | Composition | **Inheritance** |

The class diagrams of Strategy and State are almost identical; the difference is *who changes the delegate and why*. Compare in depth: [State](05-state.md), [Command](04-command.md), [Template Method](06-template-method.md). Strategy + Decorator can be combined ([Decorator](../03-structural-patterns/04-decorator.md)) as `EvDiscount` shows.

## 8. Interview Q&A

1. **What problem does Strategy solve?** — Eliminates growing `if/else` over algorithm choice by moving each algorithm behind an interface so the context is closed for modification and open for extension.
2. **Strategy vs State?** — Strategy: client picks an interchangeable algorithm; strategies are unaware of each other. State: object changes behaviour as its state changes; states usually trigger the transitions.
3. **Strategy vs Template Method?** — Template Method varies steps via inheritance at compile time; Strategy varies the whole algorithm via composition at runtime.
4. **Does a lambda count as a Strategy?** — Yes in languages with first-class functions; use a class when the strategy has state, configuration, or multiple methods.
5. **How do you choose a strategy at runtime?** — Config/user input → registry or factory; or rule-based selection (e.g. weekend → `WeekendPricing`); keep the selection logic in one place.
6. **Where does shared data live?** — Pass needed data as arguments (`price(minutes, vehicle)`) or pass the context. Avoid giving strategies a back-pointer unless required.
7. **Are strategies stateless? Thread-safety?** — Prefer stateless so a single instance is shared safely (Flyweight-like); stateful ones (token bucket) need locks.
8. **How would you test it?** — Unit test each strategy in isolation; test the context with a fake/mocked strategy.
9. **Show it in the Rate Limiter problem.** — `RateLimitStrategy.allow(key)` with `TokenBucket`, `SlidingWindowLog`, `FixedWindow`; the limiter picks per API/tier ([problem 18](../06-lld-problems/18-rate-limiter.md)).
10. **What if strategies share a lot of code?** — Extract a base class or compose helper objects; or use Template Method inside a strategy family.

**Interviewer's lens:** do you reach for Strategy when you hear "different ways of doing X" and can you articulate why it beats `if/else` *and* when it's overkill (two stable branches)?

## 9. Common mistakes

- Strategy interface too narrow/wide so implementations ignore parameters.
- Putting selection `if/else` in many places instead of one factory.
- Strategies that mutate the context's internals (hidden coupling).
- Calling it Strategy when behaviour actually depends on object state (that's State).
- One class per trivial lambda in languages with first-class functions.

## 10. Cheat sheet

- Context **has-a** Strategy; delegates one operation.
- Add behaviour by adding a class, not an `elif`.
- Client chooses → Strategy; object chooses by its state → State.
- Functions/lambdas are strategies; registry maps names → strategies.
- Keep strategies stateless where possible.
- Next: [Command](04-command.md) · [State](05-state.md) · [Selection cheat sheet](12-pattern-selection-cheatsheet.md).
