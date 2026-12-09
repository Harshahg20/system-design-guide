# Decorator Pattern

> **Category:** Structural · **Level:** Intermediate · **Read time:** ~14 min
> **Prerequisites:** [Class relationships (composition over inheritance)](../01-foundations/03-class-relationships.md), [SOLID (OCP, LSP)](../01-foundations/04-solid-principles.md)

## Intent
**Attach additional responsibilities to an object dynamically**, by wrapping it in objects that implement the *same interface*. A flexible alternative to subclassing for extending behaviour.

## Problem it solves
Features that can be **combined freely** (coffee + milk + sugar; stream + buffering + compression + encryption; endpoint + logging + auth + caching). Subclassing for each combination explodes: `MilkSugarCoffee`, `MilkCoffee`, `SugarCoffee`, … 2ⁿ classes; and subclassing is static (can't add/remove at runtime).

**Before** — a subclass per combination, or a God class full of flags:

```python
class Coffee:
    def cost(self): return 50
    def description(self): return "Coffee"


class MilkCoffee(Coffee):
    def cost(self): return 50 + 10
    def description(self): return "Coffee, milk"


class SugarCoffee(Coffee):
    def cost(self): return 50 + 5
    def description(self): return "Coffee, sugar"


class MilkSugarCoffee(Coffee):                       # ❌ combinatorial explosion
    def cost(self): return 50 + 10 + 5
    def description(self): return "Coffee, milk, sugar"


# ❌ ...or a flag-ridden God class
class FlagCoffee:
    def __init__(self, milk=False, sugar=False, mocha=False, whip=False):
        self.milk, self.sugar, self.mocha, self.whip = milk, sugar, mocha, whip

    def cost(self):
        return 50 + 10 * self.milk + 5 * self.sugar + 20 * self.mocha + 15 * self.whip
        # new topping => edit this class (OCP) ; "double milk"? needs ints; order lost


if __name__ == "__main__":
    print(MilkSugarCoffee().cost(), FlagCoffee(milk=True, sugar=True).cost())
```

## Structure

```mermaid
classDiagram
    class Component {
        <<interface>>
        +operation()
    }
    class ConcreteComponent {
        +operation()
    }
    class Decorator {
        <<abstract>>
        -wrapped: Component
        +operation()
    }
    class DecoratorA {
        +operation()
    }
    class DecoratorB {
        +operation()
    }
    Component <|.. ConcreteComponent
    Component <|.. Decorator
    Decorator o-- Component : wraps
    Decorator <|-- DecoratorA
    Decorator <|-- DecoratorB
```

Each decorator **is-a** Component and **has-a** Component; it forwards the call and adds behaviour before/after. Stacking order matters: `Gzip(Encrypt(file))` ≠ `Encrypt(Gzip(file))`.

## Implementation
Three flavours in one runnable file: the **object-wrapper decorator** (textbook), **Python function decorators** (`@wraps`, parameterised: retry, timing, caching), and **I/O stream decorators** where order matters.

```python
from __future__ import annotations
import functools
import time
from abc import ABC, abstractmethod


# ============== 1) Classic object decorator: beverages ========================
class Beverage(ABC):
    @abstractmethod
    def cost(self) -> float: ...
    @abstractmethod
    def description(self) -> str: ...


class Espresso(Beverage):
    def cost(self): return 50.0
    def description(self): return "Espresso"


class ToppingDecorator(Beverage):                    # base decorator
    def __init__(self, inner: Beverage):
        self._inner = inner

    def cost(self): return self._inner.cost()
    def description(self): return self._inner.description()


class Milk(ToppingDecorator):
    def cost(self): return self._inner.cost() + 10
    def description(self): return self._inner.description() + ", milk"


class Sugar(ToppingDecorator):
    def cost(self): return self._inner.cost() + 5
    def description(self): return self._inner.description() + ", sugar"


class Mocha(ToppingDecorator):
    def cost(self): return self._inner.cost() + 20
    def description(self): return self._inner.description() + ", mocha"


# ============== 2) Python function decorators =================================
def timed(fn):
    @functools.wraps(fn)                              # keep name/docstring
    def wrapper(*a, **kw):
        t0 = time.perf_counter()
        try:
            return fn(*a, **kw)
        finally:
            print(f"  [timed] {fn.__name__} took {(time.perf_counter()-t0)*1000:.1f}ms")
    return wrapper


def retry(times: int = 3, exceptions=(Exception,)):   # decorator factory (parameterised)
    def deco(fn):
        @functools.wraps(fn)
        def wrapper(*a, **kw):
            for attempt in range(1, times + 1):
                try:
                    return fn(*a, **kw)
                except exceptions as e:
                    print(f"  [retry] attempt {attempt} failed: {e}")
                    if attempt == times:
                        raise
        return wrapper
    return deco


_calls = {"n": 0}


@timed
@retry(times=3, exceptions=(ConnectionError,))        # order: timed(retry(fn))
def flaky_fetch(url: str) -> str:
    _calls["n"] += 1
    if _calls["n"] < 3:
        raise ConnectionError("temporary")
    return f"data from {url}"


# ============== 3) Stream decorators: order matters ============================
class DataSource(ABC):
    @abstractmethod
    def write(self, data: str) -> None: ...
    @abstractmethod
    def read(self) -> str: ...


class MemorySource(DataSource):
    def __init__(self): self._store = ""
    def write(self, data): self._store = data
    def read(self): return self._store


class SourceDecorator(DataSource):
    def __init__(self, inner: DataSource): self._inner = inner
    def write(self, data): self._inner.write(data)
    def read(self): return self._inner.read()


class Rot13Encryption(SourceDecorator):
    @staticmethod
    def _rot(s): return s.translate(str.maketrans(
        "ABCDEFGHIJKLMabcdefghijklmNOPQRSTUVWXYZnopqrstuvwxyz",
        "NOPQRSTUVWXYZnopqrstuvwxyzABCDEFGHIJKLMabcdefghijklm"))
    def write(self, data): self._inner.write(self._rot(data))
    def read(self): return self._rot(self._inner.read())


class RunLengthCompression(SourceDecorator):
    def write(self, data):
        out, i = [], 0
        while i < len(data):
            j = i
            while j < len(data) and data[j] == data[i]:
                j += 1
            out.append(f"{j-i}{data[i]}")
            i = j
        self._inner.write("".join(out))
    def read(self):
        import re
        return "".join(ch * int(n) for n, ch in re.findall(r"(\d+)(\D)", self._inner.read()))


if __name__ == "__main__":
    drink = Sugar(Milk(Mocha(Espresso())))
    print(drink.description(), "=", drink.cost())
    double_milk = Milk(Milk(Espresso()))               # impossible with flags, trivial here
    print(double_milk.description(), "=", double_milk.cost())

    print(flaky_fetch("https://x.com"), "| name preserved:", flaky_fetch.__name__)

    raw = MemorySource()
    stack = RunLengthCompression(Rot13Encryption(raw))  # compress, then encrypt on write
    stack.write("aaaabbbcc")
    print("stored:", raw.read(), "| read back:", stack.read())
```

**Python note:** `@decorator` syntax is *function* decoration and is conceptually the Decorator pattern (wrap a callable with the same signature), but the GoF pattern is about wrapping **objects** behind a shared interface.

## Real-world usage
- **Python stdlib:** `functools.wraps`, `functools.lru_cache`, `@property`, `@staticmethod`, `contextlib.contextmanager`, `io.BufferedReader(RawIOBase)`/`io.TextIOWrapper`, `gzip.GzipFile(fileobj=…)`, `codecs.StreamReader`, `unittest.mock.patch` (as decorator).
- **Java:** `java.io` streams (`new BufferedReader(new InputStreamReader(new FileInputStream(f)))`) — **the** canonical example, `Collections.synchronizedList/unmodifiableList` wrappers, Servlet `HttpServletRequestWrapper`, Spring AOP/`@Transactional` proxies, Spring Security filter wrappers.
- **Web frameworks:** Django view decorators (`@login_required`, `@cache_page`, `@require_POST`), Flask `@app.route`, middleware stacks (each middleware wraps the next: Django, Express, ASGI), HTTP client interceptors.
- **Interview problems:** [Coffee vending machine](../06-lld-problems/10-coffee-vending-machine.md) (toppings), [Logging framework](../06-lld-problems/05-logging-framework.md) (filters/formatters wrappers), [Online shopping cart](../06-lld-problems/29-online-shopping-cart.md) (stacked discounts/taxes), [Rate limiter](../06-lld-problems/18-rate-limiter.md) (wrapping handlers), [Notification system](../06-lld-problems/24-notification-system.md) (retry/rate-limit/logging around senders), [Pub-sub system](../06-lld-problems/17-pub-sub-system.md), [Food delivery](../06-lld-problems/28-food-delivery.md) (add-ons), [Text editor](../06-lld-problems/35-text-editor-undo-redo.md) (text styling wrappers).

## Pros / cons

| ✅ Pros | ❌ Cons |
|---|---|
| Extend behaviour **without subclassing** or modifying the class (OCP) | Many small objects; stack traces are deep and confusing |
| Combine behaviours **at runtime**, in any order, multiple times | Order-dependent semantics can surprise (encrypt vs compress) |
| Single-responsibility: each decorator does one thing | Decorators must preserve the **full interface** (wide interfaces = boilerplate) |
| Avoids feature-laden base classes / 2ⁿ subclasses | Identity checks break (`wrapper is original` false); `isinstance` on wrapped type fails |
| Works with composition & DI | Removing one decorator from the middle of a stack is awkward |

## Pattern vs look-alike patterns

| Pattern | Intent | Same interface as wrapped? | Typical lifetime/creation |
|---|---|---|---|
| **Decorator** | **Add responsibilities** dynamically | ✅ yes | Client composes stacks at runtime |
| **[Proxy](07-proxy.md)** | **Control access** (lazy load, auth, cache, remote) | ✅ yes | Proxy usually creates/manages the real subject itself |
| **[Adapter](01-adapter.md)** | **Convert** one interface to another | ❌ no — changes it | Wraps existing incompatible class |
| **[Composite](03-composite.md)** | Part-whole **tree**, many children | ✅ yes | Aggregates results |
| **[Chain of Responsibility](../04-behavioral-patterns/10-chain-of-responsibility.md)** | Pass request along until **one handler** handles it (may stop) | ✅ yes | Decorators *all* execute and always delegate |
| **[Strategy](../04-behavioral-patterns/03-strategy.md)** | Swap an **algorithm** inside an object ("change the guts") | n/a | Decorator "changes the skin" (wraps) |
| **[Facade](05-facade.md)** | Simplify many classes | ❌ new simpler interface | — |

**Decorator vs Proxy (the favourite question):** structurally identical (wrapper + same interface). *Intent* differs — Decorator adds *new* behaviour the client chooses to stack; Proxy mediates access to the *same* behaviour and typically controls the subject's lifecycle (virtual proxy creates it lazily). A caching wrapper is arguably either; justify by intent.

## Thread-safety notes
- A decorator is as thread-safe as the **weakest link** in the stack: a stateless decorator over a thread-safe component is safe; stateful decorators (counters, caches, buffers, retry state) need their own synchronisation.
- Function decorators with shared state (e.g., `lru_cache` is thread-safe for cache integrity but the wrapped function may execute more than once concurrently for the same key; memoisation decorators you write need a lock + "in-flight" tracking to avoid stampedes).
- **Ordering and locking:** a `Synchronized(Cache(Store))` stack locks around both layers; reverse ordering may leave inner state unprotected. Be explicit about where the lock lives (usually outermost).
- `@retry` + non-idempotent operations → duplicates; combine with idempotency keys (see [HLD idempotency](../../HLD/07-asynchronism/04-idempotent-operations.md)).
- Timing/logging decorators must not hold locks while doing I/O.

## Interview Q&A

**1. What is the Decorator pattern?**
A wrapper that implements the same interface as the object it wraps and adds behaviour before/after delegating, letting you layer responsibilities dynamically instead of subclassing.

**2. Why not just use inheritance?**
Inheritance is static, applies to the whole class, and explodes combinatorially for optional features. Decorators compose at runtime per object, in any order and multiplicity.

**3. Decorator vs Proxy?**
Same structure; different intent. Decorator enhances (adds features the client opts into); Proxy controls access (lazy init, auth, caching, remoting) and often manages the real object's lifecycle itself.

**4. Decorator vs Adapter?**
Adapter changes the interface; Decorator preserves it while adding behaviour.

**5. Decorator vs Chain of Responsibility?**
Both are chains of wrappers. In CoR each handler may *stop* the chain and only one typically handles the request; in Decorator every layer participates and delegates (usually) to the next.

**6. Does order matter? Example?**
Yes: compress-then-encrypt is effective; encrypt-then-compress isn't (ciphertext is incompressible). Likewise tax-then-discount ≠ discount-then-tax.

**7. How are Python function decorators related?**
They wrap a callable with extra behaviour while keeping the call signature — the same idea at function level. Use `functools.wraps` to preserve metadata; use a factory function for parameters.

**8. How would you implement discounts in a cart using Decorator?**
`PriceCalculator` interface; `BasePrice`; `CouponDiscount(inner)`, `LoyaltyDiscount(inner)`, `TaxDecorator(inner)`; compose per user/cart. Order configured explicitly; each is unit-testable alone.

**9. What are the drawbacks?**
Lots of small classes, hard-to-debug stacks, order sensitivity, and wide interfaces needing forwarding boilerplate. Mitigate with a base decorator class, `__getattr__` delegation (carefully), and clear docs on ordering.

**10. How does Decorator support OCP and SRP?**
New behaviours = new decorator classes with one responsibility each; no modification to the component or other decorators.

## Common mistakes
- ❌ Forgetting `functools.wraps` (breaks introspection, docs, pickling).
- ❌ Decorator that forgets to forward some interface methods (violates LSP).
- ❌ Relying on `isinstance(obj, Concrete)` after wrapping.
- ❌ Leaking state between wrapped objects via mutable defaults/class attributes.
- ❌ Order-sensitive stacks with no documentation or tests.
- ❌ Confusing Decorator with Proxy/Adapter/inheritance in an explanation.
- ❌ Excessive stacking where a small number of options suffices (KISS).

## Cheat sheet
- **Intent:** wrap + same interface + add behaviour, at runtime.
- **Beats:** subclass explosion (2ⁿ) and flag-laden classes.
- **Two forms:** object decorators (GoF) · function decorators (`@wraps`).
- **Order matters;** outermost executes first on the way in.
- **vs Proxy:** enhance vs control · **vs Adapter:** keep vs change interface · **vs CoR:** all participate vs one handles.
- **Examples:** Java I/O streams, Django view decorators, middleware, toppings/add-ons.
- **Related:** [Proxy](07-proxy.md) · [Adapter](01-adapter.md) · [Composite](03-composite.md) · [Strategy](../04-behavioral-patterns/03-strategy.md) · [Chain of Responsibility](../04-behavioral-patterns/10-chain-of-responsibility.md)
