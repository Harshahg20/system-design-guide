# Chain of Responsibility Pattern

> **Category:** Behavioral · **Level:** Intermediate · **Read time:** ~14 min
> **Prerequisites:** [Decorator](../03-structural-patterns/04-decorator.md), [Command](04-command.md), [SOLID](../01-foundations/04-solid-principles.md)

## 1. Intent

Avoid coupling the sender of a request to its receiver by giving **more than one object a chance to handle it**. Link the handlers into a chain and pass the request along until one handles it (or, in the *pipeline* variant, until every handler has processed it).

## 2. Problem it solves (the "before")

An ATM cash dispenser decides which notes to give with a hard-coded ladder, and an API gateway runs auth, rate-limit and validation checks inline.

```python
def dispense(amount):
    notes = {}
    if amount >= 100:
        notes[100], amount = amount // 100, amount % 100
    if amount >= 50:
        notes[50], amount = amount // 50, amount % 50
    if amount >= 20:
        notes[20], amount = amount // 20, amount % 20
    # adding a 10-note or a coin dispenser edits this function again
    return notes, amount

def handle_request(req):
    if not req.get("token"):                       # auth
        return "401"
    if req.get("calls", 0) > 100:                  # rate limit
        return "429"
    if not req.get("body"):                        # validation
        return "400"
    return "200"                                   # fixed order, no reuse

if __name__ == "__main__":
    print(dispense(270), handle_request({"token": "t", "body": "x"}))
```

**Pain:** order and membership of steps are hard-coded, can't reconfigure per route/tenant, steps aren't reusable or independently testable, and adding a step modifies working code.

## 3. Structure

```mermaid
classDiagram
    class Handler {
        <<abstract>>
        -next: Handler
        +set_next(h) Handler
        +handle(request)
        #process(request) bool
    }
    class AuthHandler
    class RateLimitHandler
    class ValidationHandler
    Handler <|-- AuthHandler
    Handler <|-- RateLimitHandler
    Handler <|-- ValidationHandler
    Handler o--> Handler : next
```

```mermaid
flowchart LR
    R([Request]) --> A[Auth]
    A -- ok --> L[Rate limit]
    L -- ok --> V[Validation]
    V -- ok --> H[[Business handler]]
    A -- reject --> X1([401])
    L -- reject --> X2([429])
    V -- reject --> X3([400])
```

## 4. Implementation (after)

Three flavours you should recognise: **(1)** first-handler-wins (support escalation / ATM notes), **(2)** pipeline where each handler may short-circuit (middleware, logging levels), and **(3)** a functional chain.

```python
from __future__ import annotations
from abc import ABC, abstractmethod
from typing import Callable, Optional


# ------------- 1. First handler that can handle wins (ATM note dispenser) -------
class NoteHandler(ABC):
    def __init__(self, denom: int):
        self.denom, self._next = denom, None

    def set_next(self, nxt: "NoteHandler") -> "NoteHandler":
        self._next = nxt
        return nxt                                   # fluent: a.set_next(b).set_next(c)

    def dispense(self, amount: int, out: dict | None = None) -> dict:
        out = {} if out is None else out
        count = amount // self.denom
        if count:
            out[self.denom] = count
            amount -= count * self.denom
        if amount and self._next:
            return self._next.dispense(amount, out)
        if amount:
            raise ValueError(f"cannot dispense remaining {amount}")
        return out


# ------------- 2. Middleware pipeline (may short-circuit) -----------------------
class Middleware(ABC):
    def __init__(self): self._next: Optional[Middleware] = None
    def set_next(self, n: "Middleware") -> "Middleware": self._next = n; return n
    def handle(self, req: dict) -> str:
        err = self.check(req)
        if err:
            return err                                # short-circuit
        return self._next.handle(req) if self._next else "200 OK"
    @abstractmethod
    def check(self, req: dict) -> Optional[str]: ...


class Auth(Middleware):
    def check(self, req): return None if req.get("token") == "secret" else "401 Unauthorized"

class RateLimit(Middleware):
    def __init__(self, limit: int): super().__init__(); self.limit, self.seen = limit, {}
    def check(self, req):
        user = req.get("user", "anon")
        self.seen[user] = self.seen.get(user, 0) + 1
        return "429 Too Many Requests" if self.seen[user] > self.limit else None

class Validate(Middleware):
    def check(self, req): return None if req.get("body") else "400 Bad Request"


# ------------- 3. Functional chain (compose callables) --------------------------
Handler = Callable[[dict], Optional[str]]

def chain(*handlers: Handler) -> Callable[[dict], str]:
    def run(req: dict) -> str:
        for h in handlers:
            res = h(req)
            if res is not None:
                return res
        return "200 OK"
    return run


if __name__ == "__main__":
    h100 = NoteHandler(100)
    h100.set_next(NoteHandler(50)).set_next(NoteHandler(20)).set_next(NoteHandler(10))
    print("270 ->", h100.dispense(270))
    try:
        h100.dispense(275)
    except ValueError as e:
        print("error:", e)

    auth = Auth()
    auth.set_next(RateLimit(2)).set_next(Validate())
    req = {"token": "secret", "user": "u1", "body": "x"}
    print([auth.handle(req) for _ in range(3)])            # 3rd hits the rate limit
    print(auth.handle({"token": "bad"}), "|", auth.handle({"token": "secret", "user": "u2"}))

    fn = chain(lambda r: None if r.get("ok") else "403 Forbidden")
    print(fn({"ok": True}), fn({}))
```

**Design notes**

- **Decide the semantics up front:** *stop at first handler* (exception handlers, escalation) vs *all handlers run* (servlet filters, logging) vs *each may modify then pass on* (middleware).
- Guarantee termination: either a default/terminal handler or explicit "unhandled" behaviour (error, not silent drop).
- Chains can be **built from config** (list of names → handler instances) to change order per route without code edits.
- Prefer an **iterative loop over a list of handlers** (functional version) when you don't need handlers to control `next` themselves: simpler, no deep recursion, easy to reorder.
- Async/web analogues pass `next` as an argument (`def handle(req, next)`), as in Express/ASGI/Spring `HandlerInterceptor`.

## 5. Real-world usage

| Where | Detail |
|---|---|
| Java | Servlet `Filter`/`FilterChain`, Spring Security filter chain, `java.util.logging.Logger` parent propagation, exception `catch` blocks, Netty `ChannelPipeline` |
| Python | WSGI/ASGI/Django/Flask middleware, `logging` handler hierarchy, `contextlib.ExitStack` |
| UI | DOM event bubbling, Swing mouse events |
| Systems | API gateway request pipeline (auth → throttle → route), HTTP proxies, support escalation (L1 → L2 → manager), approval workflows, [gateway offloading](../../HLD/10-cloud-design-patterns/01-design-and-implementation-patterns.md) |

**LLD interview problems that use it:** [Vending Machine](../06-lld-problems/02-vending-machine.md) (change-making by denomination), [Logging Framework](../06-lld-problems/05-logging-framework.md) (level → appender chain), [Call Center](../06-lld-problems/11-call-center.md) (respondent → manager → director), [ATM](../06-lld-problems/14-atm.md) (note dispensers), [Rate Limiter](../06-lld-problems/18-rate-limiter.md) (stacked limiter rules/filters).

## 6. Pros and cons

| ✅ Pros | ❌ Cons |
|---|---|
| Decouples sender from receivers | Request may fall off the chain unhandled |
| Add/reorder/remove handlers without touching others (OCP) | Hard to debug long chains; flow is implicit |
| Each handler has one responsibility (SRP) | Performance overhead for long chains |
| Chain can be configured at runtime | Order dependencies can create subtle bugs |

## 7. Pattern vs look-alike (Chain of Responsibility vs Decorator, and friends)

| | Chain of Responsibility | Decorator | Command | Mediator |
|---|---|---|---|---|
| Purpose | **Route** a request to a capable handler / run checks | **Add behaviour** to an object | Package a request | Coordinate peers |
| Same interface? | Yes (`handle`) | Yes (wraps the component) | n/a | n/a |
| Can stop the flow? | **Yes** (handler may not call next) | **No**: always delegates to the wrapped object (typically) | n/a | n/a |
| Outcome | Request handled by one (or several) | Enhanced behaviour result | Executed request | Interaction result |
| Structure | Linear chain of **peers** | Nested **wrappers** around a core object | Object per request | Hub-and-spoke |
| Wrapped core exists? | No core required | **Yes**, a concrete component at the centre | n/a | n/a |

Both are linked lists of same-interface objects. Ask: *"Is there a core object whose behaviour I'm enriching?"* → Decorator ([Decorator](../03-structural-patterns/04-decorator.md)). *"Is the question who should handle/allow this request?"* → Chain of Responsibility. Middleware stacks blur the two (they wrap the final handler *and* may reject). **CoR vs Command:** CoR is about *who* handles; Command is about *what* the request is ([Command](04-command.md)). **CoR vs Mediator:** CoR has no global knowledge, each handler only knows `next`; the mediator knows all colleagues ([Mediator](08-mediator.md)). **CoR vs Strategy:** Strategy chooses one algorithm up front; CoR discovers the handler dynamically. See the [cheat sheet](12-pattern-selection-cheatsheet.md).

## 8. Interview Q&A

1. **What is CoR?** — A chain of handlers; each decides to process the request, pass it on, or both. Sender is unaware of which handler responds.
2. **CoR vs Decorator?** — Both chain same-interface objects; Decorator always delegates to the wrapped core to *augment* it, CoR may *stop* the chain and exists to choose/validate a handler.
3. **What if no handler handles the request?** — Define a terminal default handler or return an explicit error; silent failure is a bug.
4. **Should one or all handlers process the request?** — Depends: escalation/exception → first match; middleware/filters → all (each may veto).
5. **How do you build the chain?** — Fluent `set_next`, constructor injection of `next`, list of handlers folded into a chain, or from config.
6. **How would you design a logging framework with levels?** — Loggers/appenders chain by level threshold; each handler checks `level >= threshold`, writes, and may or may not propagate ([problem 5](../06-lld-problems/05-logging-framework.md)).
7. **How would you apply it to an ATM?** — Dispenser chain 100 → 50 → 20 → 10 each takes as many notes as it can; leftover passed on; leftover at end = cannot dispense ([problem 14](../06-lld-problems/14-atm.md)).
8. **How to avoid deep recursion/stack overflow?** — Iterate over a handler list or loop with `while h: h = h.next`.
9. **How do you test it?** — Test each handler alone with a fake `next`; test composition order separately.
10. **Thread-safety and real systems?** — Build chains immutably once; keep handlers stateless or lock their state (rate-limit counters). Production examples: servlet filters, Express/Koa middleware, Netty pipelines, gateway filters ([HLD: API gateway](../../HLD/04-load-balancing-and-app-layer/05-api-gateway.md)).

**Interviewer's lens:** can you articulate chain semantics (first-wins vs all-run), termination and ordering, and distinguish it crisply from Decorator?

## 9. Common mistakes

- Forgetting to call `next` (accidentally breaking the chain) or calling it twice.
- No terminal handler, so requests vanish.
- Handlers with hidden ordering dependencies and no documentation.
- Mutating the request in ways later handlers don't expect.
- Using CoR where a simple `dict` lookup (strategy registry) suffices.
- Shared mutable state in handlers without locking.

## 10. Cheat sheet

- Chain of handlers; each: handle / pass / veto.
- Choose semantics: first-wins, all-run, or transform-pipeline.
- Always have a terminal case.
- Decorator = always delegate to a core; CoR = may stop, no core.
- Middleware/filters/gateways are production CoR.
- Next: [Interpreter & Null Object](11-interpreter-and-null-object.md) · [Selection cheat sheet](12-pattern-selection-cheatsheet.md).
