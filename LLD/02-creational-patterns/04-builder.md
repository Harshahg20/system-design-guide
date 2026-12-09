# Builder Pattern

> **Category:** Creational · **Level:** Beginner → Intermediate · **Read time:** ~15 min
> **Prerequisites:** [OOP fundamentals](../01-foundations/02-oop-fundamentals.md), [API design & immutability](../01-foundations/07-lld-vs-hld-and-api-design.md)

## Intent
Separate the **construction** of a complex object from its representation so the same step-by-step process can create different results — and so callers can build objects with many optional parts readably and safely.

## Problem it solves
Objects with many parameters, several optional, with validation rules across fields, produce **telescoping constructors** (`Pizza(size, cheese, pepperoni, mushrooms, ...)`) or **half-built mutable objects** (setters called in any order). Callers can't tell what `Request("GET", url, None, None, 30, True, False)` means.

**Before** — telescoping constructor + positional booleans + invalid combinations:

```python
class HttpRequest:
    def __init__(self, method, url, headers=None, body=None, timeout=30,
                 follow_redirects=True, verify_ssl=True, retries=0):
        self.method, self.url = method, url
        self.headers = headers or {}
        self.body = body
        self.timeout = timeout
        self.follow_redirects = follow_redirects
        self.verify_ssl = verify_ssl
        self.retries = retries


if __name__ == "__main__":
    # ❌ What do the last three arguments mean? Order-dependent, unreadable
    r = HttpRequest("POST", "https://api.x.com/pay", None, '{"amt":5}', 10, False, True, 3)
    print(r.timeout, r.retries)

    # ❌ Invalid state allowed: GET with a body, negative timeout
    bad = HttpRequest("GET", "https://x.com", body="oops", timeout=-1)
    print("bad object created:", bad.method, bad.body, bad.timeout)
```

**Pain:** unreadable call sites, invalid objects can be constructed, adding a field breaks positional callers.

## Structure

```mermaid
classDiagram
    class Product {
        +fields...
    }
    class Builder {
        <<interface>>
        +reset()
        +set_part_a()
        +set_part_b()
        +build() Product
    }
    class ConcreteBuilder {
        -product: Product
        +set_part_a() Builder
        +build() Product
    }
    class Director {
        -builder: Builder
        +make_standard()
        +make_minimal()
    }
    Builder <|.. ConcreteBuilder
    ConcreteBuilder ..> Product : creates
    Director --> Builder : drives
```

- **Builder**: collects parts via (usually fluent) setters, validates, and `build()`s an **immutable** product.
- **Director** (optional): encapsulates *recipes* (e.g., "standard request", "Margherita pizza").
- In modern code the "fluent builder" without a Director is the most common form.

## Implementation
A fluent builder producing an **immutable** product with **validation in `build()`**, plus a Director with named recipes, and Python-native alternatives (`dataclass` with defaults + keyword-only args).

```python
from __future__ import annotations
from dataclasses import dataclass, field, replace
from types import MappingProxyType


# ---------------- Product: immutable, always valid -----------------------------
@dataclass(frozen=True)
class HttpRequest:
    method: str
    url: str
    headers: MappingProxyType = field(default_factory=lambda: MappingProxyType({}))
    body: str | None = None
    timeout: float = 30.0
    follow_redirects: bool = True
    verify_ssl: bool = True
    retries: int = 0

    def __post_init__(self):                     # invariants live with the product
        if self.method == "GET" and self.body is not None:
            raise ValueError("GET cannot have a body")
        if self.timeout <= 0:
            raise ValueError("timeout must be > 0")
        if not self.url.startswith(("http://", "https://")):
            raise ValueError("url must be http(s)")


# ---------------- Fluent builder -----------------------------------------------
class HttpRequestBuilder:
    def __init__(self, url: str):
        self._url = url
        self._method = "GET"
        self._headers: dict[str, str] = {}
        self._body: str | None = None
        self._timeout = 30.0
        self._follow = True
        self._verify = True
        self._retries = 0

    def method(self, m: str) -> HttpRequestBuilder:
        self._method = m.upper(); return self

    def header(self, k: str, v: str) -> HttpRequestBuilder:
        self._headers[k] = v; return self

    def json_body(self, body: str) -> HttpRequestBuilder:
        self._body = body
        return self.header("Content-Type", "application/json")

    def timeout(self, seconds: float) -> HttpRequestBuilder:
        self._timeout = seconds; return self

    def no_redirects(self) -> HttpRequestBuilder:
        self._follow = False; return self

    def insecure(self) -> HttpRequestBuilder:
        self._verify = False; return self

    def retries(self, n: int) -> HttpRequestBuilder:
        self._retries = n; return self

    def build(self) -> HttpRequest:
        return HttpRequest(self._method, self._url, MappingProxyType(dict(self._headers)),
                           self._body, self._timeout, self._follow, self._verify, self._retries)


# ---------------- Director: reusable recipes -------------------------------------
class RequestDirector:
    @staticmethod
    def json_post(url: str, payload: str) -> HttpRequest:
        return (HttpRequestBuilder(url).method("POST").json_body(payload)
                .timeout(10).retries(3).build())

    @staticmethod
    def health_check(url: str) -> HttpRequest:
        return HttpRequestBuilder(url).timeout(2).no_redirects().build()


# ---------------- Python-native alternative: kw-only dataclass + replace() ------
@dataclass(frozen=True, kw_only=True)
class PizzaOrder:
    size: str = "medium"
    crust: str = "thin"
    toppings: tuple[str, ...] = ()
    extra_cheese: bool = False


if __name__ == "__main__":
    r = (HttpRequestBuilder("https://api.x.com/pay")
         .method("post").json_body('{"amt":5}').timeout(10).retries(3).build())
    print(r.method, r.timeout, dict(r.headers))

    print(RequestDirector.health_check("https://x.com/health").follow_redirects)
    print(RequestDirector.json_post("https://x.com/p", "{}").retries)

    try:
        HttpRequestBuilder("https://x.com").method("GET").json_body("{}").build()
    except ValueError as e:
        print("rejected:", e)

    p = PizzaOrder(size="large", toppings=("olives",))
    p2 = replace(p, extra_cheese=True)                 # "copy with changes"
    print(p, "->", p2.extra_cheese)
```

**Notes on the code:** (1) The product validates *itself*, so even direct construction can't create an invalid object; (2) `build()` snapshots the builder's state (copy of the dict), so reusing a builder doesn't mutate earlier products; (3) `kw_only` dataclasses + `replace` are often enough in Python — reach for a full Builder when construction is multi-step, order-dependent, or needs cross-field validation.

## Real-world usage
- **Python stdlib:** `argparse.ArgumentParser` setup, `subprocess.run(...)` kwargs, `dataclasses.replace`, `email.message.EmailMessage` (incremental construction), `logging.config.dictConfig`; SQLAlchemy `select(...).where(...).order_by(...)` (fluent query builder), `pathlib` operations returning new objects; `pandas` method chaining.
- **Java:** `StringBuilder`, `Stream.builder()`, `HttpRequest.newBuilder()` (java.net.http), `Locale.Builder`, `Calendar.Builder`, Lombok `@Builder`, Protobuf message builders, OkHttp `Request.Builder`, Spring `UriComponentsBuilder`, `ProcessBuilder`.
- **Django:** `QuerySet` chaining (`.filter().exclude().order_by()`) is a lazy fluent builder whose `build()` is evaluation (`list(qs)`).
- **Interview problems:** [Online shopping cart](../06-lld-problems/29-online-shopping-cart.md) (order/checkout builder), [Task management system](../06-lld-problems/07-task-management-system.md) (task with many optional fields), [Notification system](../06-lld-problems/24-notification-system.md) (message builder), [Logging framework](../06-lld-problems/05-logging-framework.md) (logger/appender config), [Food delivery](../06-lld-problems/28-food-delivery.md) (order with options), [Hotel management](../06-lld-problems/20-hotel-management.md) (reservation), [Car rental system](../06-lld-problems/19-car-rental-system.md), [Coffee vending machine](../06-lld-problems/10-coffee-vending-machine.md) (drink customisation).

## Pros / cons

| ✅ Pros | ❌ Cons |
|---|---|
| Readable, self-documenting construction (named steps) | More code: a parallel builder class per product |
| Avoids telescoping constructors and boolean soup | Mutable builder state — not thread-safe by default |
| Validates once, in `build()`; yields **immutable, valid** products | Overkill for objects with ≤ 3–4 params (use kwargs/dataclass) |
| Same process → different representations (Director + several builders) | Fluent chains can hide required-parameter requirements |
| Easy to add optional fields without breaking callers | Debugging chained calls is slightly harder |

## Pattern vs look-alike patterns

| Pattern | Difference |
|---|---|
| **[Factory Method](02-factory-method.md) / [Abstract Factory](03-abstract-factory.md)** | Factories choose *which class*/family, returning the product in **one call**; Builder assembles **one complex object over multiple steps** |
| **[Prototype](05-prototype.md)** | Clone-and-tweak vs build-from-scratch; Prototype + `replace()` can replace a builder for simple objects |
| **[Composite](../03-structural-patterns/03-composite.md)** | Builders often *construct* composite trees (HTML/DOM/AST builders) |
| **[Decorator](../03-structural-patterns/04-decorator.md)** | Decorator adds behaviour at runtime in layers; Builder configures state before creation |
| **Fluent interface / method chaining** | A *style*; Builder is a *pattern* that uses it (not every fluent API is a builder — e.g., `QuerySet` is immutable-chaining) |
| **Telescoping / JavaBean setters** | The anti-patterns Builder replaces (verbose / allows invalid intermediate state) |

## Thread-safety notes
- **The builder is a mutable, single-use scratchpad — do not share it across threads.** Create one per construction (they're cheap).
- **The product should be immutable** (frozen dataclass, `MappingProxyType`, tuples) — then it can be shared freely without locks. Copy mutable inputs (`dict(self._headers)`) inside `build()`.
- If a *reusable* builder/recipe must be shared, make the builder **immutable-chaining** (each method returns a new builder via `dataclasses.replace`) so concurrent use is safe.
- Java: builders' fields are non-final/unsynchronised; safe publication of the built object (final fields in the product) matters.

## Interview Q&A

**1. What problem does Builder solve?**
Constructing objects that have many optional parameters or multi-step assembly without telescoping constructors or inconsistent half-initialised states; it also centralises validation and enables immutable products.

**2. Builder vs Factory?**
Factory: *which* concrete product (returns immediately). Builder: *how* to assemble one complex product step-by-step. They combine well: a factory can return a pre-configured builder.

**3. What is the Director for? Is it required?**
Director packages common construction sequences (recipes) so clients don't repeat them. It's optional; most modern code uses only the fluent builder.

**4. How do you enforce required parameters?**
Put them in the builder's constructor (`HttpRequestBuilder(url)`), or use step builders / typed staging interfaces so `build()` is only reachable after required steps; also validate in `build()`.

**5. Why return `self` from setters?**
Enables method chaining (fluent interface), improving readability. Product methods that return *new* objects (immutable chaining) are a different but related style.

**6. How would you make the builder reusable and thread-safe?**
Make it an immutable object where each setter returns a modified copy (`replace`), or snapshot state in `build()`; never share a mutable builder between threads.

**7. When would you not use Builder?**
Few parameters, all required → plain constructor. Python with keyword-only dataclass defaults often suffices.

**8. How does Builder relate to immutability?**
Builder lets you gather mutable state during construction, then emit an immutable valid object. This is the standard way to get immutability with many fields.

**9. Where in a coffee-machine design?**
`DrinkBuilder().base("espresso").milk("oat").sugar(2).size("L").build()` returning an immutable `Drink` that a `PricingStrategy` can price; validation prevents "iced espresso with steamed foam" rules from being violated.

**10. Builder vs Python `**kwargs`?**
`**kwargs` loses type safety and discoverability and can't express multi-step flows or cross-field validation. Use explicit keyword-only args or a builder for anything non-trivial.

## Common mistakes
- ❌ Builder that returns the **same mutable product** each `build()` call.
- ❌ Missing validation — `build()` can return invalid objects.
- ❌ Using Builder for objects with 2–3 parameters.
- ❌ Reusing/sharing a builder across threads or requests.
- ❌ Exposing product setters, defeating the purpose.
- ❌ Making the Director do business logic.
- ❌ Confusing Builder with Factory in explanation.

## Cheat sheet
- **Intent:** step-by-step construction of complex (often immutable) objects; readable, validated.
- **Parts:** Builder (fluent setters + `build()`), Product, optional Director (recipes).
- **Use when:** many optional params, multi-step creation, cross-field validation.
- **Python:** `@dataclass(frozen=True, kw_only=True)` + `replace()` is often enough.
- **Validate in `build()` / product `__post_init__`.**
- **Builder = per-use & not thread-safe; product = immutable & shareable.**
- **Related:** [Factory Method](02-factory-method.md) · [Abstract Factory](03-abstract-factory.md) · [Prototype](05-prototype.md) · [Composite](../03-structural-patterns/03-composite.md)
