# Bridge Pattern

> **Category:** Structural · **Level:** Intermediate · **Read time:** ~13 min
> **Prerequisites:** [Class relationships (composition over inheritance)](../01-foundations/03-class-relationships.md), [Adapter](01-adapter.md), [SOLID](../01-foundations/04-solid-principles.md)

## Intent
**Decouple an abstraction from its implementation** so the two can vary independently. Replace a combinatorial inheritance hierarchy with two small hierarchies connected by composition (the "bridge").

## Problem it solves
Two independent dimensions of variation, modelled by inheritance, create a **class explosion**: shapes (Circle, Square) × renderers (Vector, Raster) → `VectorCircle`, `RasterCircle`, `VectorSquare`, `RasterSquare` … Adding one shape means adding one class *per renderer*; adding one renderer means one *per shape* — M × N classes.

**Before** — inheritance across two dimensions:

```python
class Circle:
    def draw(self): raise NotImplementedError

class VectorCircle(Circle):
    def draw(self): return "vector circle"

class RasterCircle(Circle):
    def draw(self): return "raster circle"

class Square:
    def draw(self): raise NotImplementedError

class VectorSquare(Square):
    def draw(self): return "vector square"

class RasterSquare(Square):
    def draw(self): return "raster square"

# Add Triangle  -> +2 classes. Add OpenGL renderer -> +3 classes (one per shape).
# 3 shapes x 3 renderers = 9 classes of duplicated glue.

if __name__ == "__main__":
    for s in (VectorCircle(), RasterSquare()):
        print(s.draw())
```

**Pain:** M×N classes; duplicated code; any change to a dimension touches every combination.

## Structure

```mermaid
classDiagram
    class Abstraction {
        #impl: Implementor
        +operation()
    }
    class RefinedAbstraction {
        +operation()
    }
    class Implementor {
        <<interface>>
        +operation_impl()
    }
    class ConcreteImplementorA {
        +operation_impl()
    }
    class ConcreteImplementorB {
        +operation_impl()
    }
    Abstraction <|-- RefinedAbstraction
    Abstraction o-- Implementor : bridge
    Implementor <|.. ConcreteImplementorA
    Implementor <|.. ConcreteImplementorB
```

- **Abstraction** — high-level control layer (what the client talks to); holds a reference to an Implementor.
- **Implementor** — low-level interface (primitive operations); *need not mirror* the abstraction's interface.
- Two hierarchies, one composition link → M + N classes instead of M × N.

## Implementation
Two examples: **Shape × Renderer** (the textbook one), and a more realistic **Notification (urgent / digest) × Channel (email / SMS / Slack)** where each dimension grows independently.

```python
from __future__ import annotations
from abc import ABC, abstractmethod


# ======================= Example 1: Shape x Renderer =========================
class Renderer(ABC):                              # Implementor
    @abstractmethod
    def render_circle(self, r: float) -> str: ...
    @abstractmethod
    def render_rect(self, w: float, h: float) -> str: ...


class VectorRenderer(Renderer):
    def render_circle(self, r): return f"<circle r={r}/>"
    def render_rect(self, w, h): return f"<rect w={w} h={h}/>"


class RasterRenderer(Renderer):
    def render_circle(self, r): return f"pixels for circle radius {r}"
    def render_rect(self, w, h): return f"pixels for {w}x{h} rect"


class Shape(ABC):                                 # Abstraction
    def __init__(self, renderer: Renderer):
        self._renderer = renderer                  # the bridge

    @abstractmethod
    def draw(self) -> str: ...


class Circle(Shape):                              # Refined abstractions
    def __init__(self, renderer, r): super().__init__(renderer); self.r = r
    def draw(self): return self._renderer.render_circle(self.r)


class Rect(Shape):
    def __init__(self, renderer, w, h): super().__init__(renderer); self.w, self.h = w, h
    def draw(self): return self._renderer.render_rect(self.w, self.h)


# ============ Example 2: Notification (what) x Channel (how) =================
class Channel(ABC):                               # Implementor
    @abstractmethod
    def deliver(self, to: str, subject: str, body: str) -> str: ...


class EmailChannel(Channel):
    def deliver(self, to, subject, body): return f"EMAIL to={to} subj='{subject}' body='{body}'"

class SmsChannel(Channel):
    def deliver(self, to, subject, body): return f"SMS to={to}: {subject} - {body[:30]}"

class SlackChannel(Channel):
    def deliver(self, to, subject, body): return f"SLACK #{to}: *{subject}* {body}"


class Notification(ABC):                          # Abstraction
    def __init__(self, channel: Channel):
        self.channel = channel

    def switch_channel(self, channel: Channel) -> None:       # change implementation at runtime
        self.channel = channel

    @abstractmethod
    def send(self, to: str, message: str) -> str: ...


class UrgentNotification(Notification):
    def send(self, to, message):
        return self.channel.deliver(to, "URGENT", message.upper())


class DigestNotification(Notification):
    def __init__(self, channel, items: list[str]):
        super().__init__(channel)
        self.items = items

    def send(self, to, message=""):
        return self.channel.deliver(to, f"Digest ({len(self.items)} items)", "; ".join(self.items))


if __name__ == "__main__":
    for r in (VectorRenderer(), RasterRenderer()):
        print(Circle(r, 2).draw(), "|", Rect(r, 3, 4).draw())

    n = UrgentNotification(EmailChannel())
    print(n.send("ops@x.com", "disk almost full"))
    n.switch_channel(SlackChannel())                       # runtime swap, same abstraction
    print(n.send("alerts", "disk almost full"))
    print(DigestNotification(SmsChannel(), ["PR merged", "Build ok"]).send("+9199"))
```

3 shapes × 3 renderers is now **3 + 3 = 6** classes; adding `Triangle` or `OpenGLRenderer` is **one** class.

## Real-world usage
- **Java:** **JDBC** (`java.sql.Connection` abstraction vs vendor `Driver` implementations), **AWT/Swing peers** (original GoF example: `Window` vs `WindowImp`), **SLF4J** (logging façade API bridged to Logback/Log4j implementations), `java.util.logging` Handlers, Spring `PlatformTransactionManager` (abstraction vs JPA/JDBC/JMS implementors).
- **Python:** `logging.Logger` (abstraction) vs `Handler`s (implementors: file, stream, syslog); `io.TextIOWrapper` over binary buffers; SQLAlchemy `Engine` (abstraction) vs `Dialect`; Django `Storage` API + backends; `matplotlib` figure API vs backends (Agg, SVG, PDF); `pickle` vs reducers; `requests.Session` vs transport adapters; Remote-control (`Remote` × `Device`) is the classic textbook demo.
- **Interview problems:** [Notification system](../06-lld-problems/24-notification-system.md) (message type × channel), [Logging framework](../06-lld-problems/05-logging-framework.md) (logger × appender/sink), [Music streaming](../06-lld-problems/31-music-streaming.md) (player × codec/output device), [Text editor](../06-lld-problems/35-text-editor-undo-redo.md) (editor × renderer), [Food delivery](../06-lld-problems/28-food-delivery.md) (order type × payment provider), [Digital wallet](../06-lld-problems/22-digital-wallet.md) (wallet operations × bank rails), [Online shopping cart](../06-lld-problems/29-online-shopping-cart.md) (cart × payment).

## Pros / cons

| ✅ Pros | ❌ Cons |
|---|---|
| Avoids M×N class explosion → M+N | Extra indirection; more upfront design |
| Both dimensions evolve independently (OCP) | Requires recognising the two orthogonal axes early |
| Implementation swappable at runtime (like Strategy) | Over-engineering if only one dimension varies |
| Hides platform details from client code (DIP) | Choosing the right Implementor interface granularity is hard |
| Better testability: mock the implementor | Abstraction/implementor split can confuse newcomers |

## Pattern vs look-alike patterns

| Pattern | Difference |
|---|---|
| **[Adapter](01-adapter.md)** | Makes **existing** incompatible interfaces work together (after the fact, retrofit). Bridge is **designed up-front** to let abstraction and implementation vary |
| **[Strategy](../04-behavioral-patterns/03-strategy.md)** | Same structure (composition + interface), different intent: Strategy swaps an *algorithm* in one class; Bridge splits an *entire abstraction hierarchy* from its implementation hierarchy (structural, bigger scope) |
| **[State](../04-behavioral-patterns/05-state.md)** | State is also composition + interface, but the delegate changes by itself as the object's state evolves |
| **[Abstract Factory](../02-creational-patterns/03-abstract-factory.md)** | Can create the *right implementor* for a Bridge (e.g., pick all Windows peers) |
| **[Decorator](04-decorator.md)** | Decorator stacks behaviours with the *same* interface; Bridge connects two *different* interfaces |
| **[Composite](03-composite.md)** | Tree structure of same-type nodes; unrelated to Bridge's two-axis split |
| **[Facade](05-facade.md)** | Simplifies a subsystem; Bridge isolates variation |

**Heuristic:** if you see class names like `{Dim1}{Dim2}Thing` in an inheritance tree, you need Bridge. If you only see one dimension, use Strategy.

## Thread-safety notes
- The bridge is a **reference to a shared implementor**. If one implementor instance is shared across many abstractions/threads (e.g., one `SmtpChannel`), it must be **thread-safe or stateless**; otherwise create per-use instances or guard with locks.
- **Switching the implementor at runtime** (`switch_channel`) is a *check-then-act race* if other threads are mid-`send`. Make the reference assignment atomic (rebind a single attribute — atomic in CPython), read it **once into a local** at the start of an operation, or make abstractions immutable and create new ones.
- Implementors that hold connections/resources need their own lifecycle management (close, pooling — see [object pool](../02-creational-patterns/06-object-pool-and-dependency-injection.md)).
- Refined abstractions with mutable state (e.g., `DigestNotification.items`) need protection or immutability if shared.

## Interview Q&A

**1. What does "decouple abstraction from implementation" mean?**
Not interfaces vs classes in the Java sense; "abstraction" is the high-level API clients use (Shape, Notification), "implementation" is the low-level capability behind it (Renderer, Channel). Bridge lets each hierarchy extend independently.

**2. Give a scenario where Bridge beats inheritance.**
Notifications: `Urgent`/`Digest`/`Marketing` × `Email`/`SMS`/`Slack`/`Push`. Inheritance → 12 classes; Bridge → 3 + 4 = 7 and adding WhatsApp is one class.

**3. Bridge vs Strategy?**
Structurally near-identical. Strategy: one object delegates one algorithm to a swappable strategy. Bridge: a whole abstraction *hierarchy* (with refined variants) delegates to an implementor hierarchy, aimed at platform/vendor independence. Intent and scale differ.

**4. Bridge vs Adapter?**
Adapter retrofits compatibility between existing, unrelated interfaces. Bridge is a forward-looking design that keeps two hierarchies independent. You can use an Adapter to make an existing class a ConcreteImplementor.

**5. Does the Implementor interface have to match the Abstraction's methods?**
No. Implementor exposes *primitive* operations (`render_circle`, `deliver`); the abstraction builds higher-level behaviour on top (`draw`, `send urgent`).

**6. How would Bridge help a cross-platform app?**
Abstraction: `Window`, `Dialog`. Implementors: `WindowsWindowImpl`, `MacWindowImpl`. App code uses `Window` only; an Abstract Factory chooses the implementor at startup.

**7. How do you decide whether to apply Bridge?**
Look for two orthogonal axes of change that both are expected to grow. If one axis is fixed, a Strategy or plain polymorphism suffices (YAGNI).

**8. How does it support the Open/Closed Principle?**
New abstractions and implementors are added as new classes without modifying existing ones, in both hierarchies.

**9. How does Bridge relate to dependency inversion?**
The abstraction depends on the implementor *interface* (an abstraction), and concrete implementors depend on that interface as well — high-level and low-level modules both depend on abstractions.

**10. Show Bridge in the logging problem.**
`Logger` (levels, formatting rules, filters) is the abstraction; `Appender`s (Console, File, Kafka) are implementors. Adding a Kafka appender touches nothing in `Logger`; adding `AuditLogger` reuses all appenders.

## Common mistakes
- ❌ Applying Bridge when only one dimension varies (it's just Strategy then — or nothing).
- ❌ Implementor interface that mirrors every abstraction method (no real decoupling).
- ❌ Leaking concrete implementor types into the abstraction (`isinstance(self.impl, ...)`).
- ❌ Confusing it with Adapter ("they both wrap").
- ❌ Switching implementors at runtime with no thread-safety consideration.
- ❌ Choosing the dimensions wrongly so one hierarchy still needs a class per other-hierarchy member.

## Cheat sheet
- **Intent:** two hierarchies (abstraction + implementation) joined by composition → vary independently.
- **Symptom:** `Dim1Dim2Class` explosion (M×N).
- **Fix:** M + N classes; abstraction holds an implementor reference.
- **vs Strategy:** same shape, bigger scope (hierarchies, platform independence).
- **vs Adapter:** designed up front vs retrofitted.
- **Examples:** JDBC, SLF4J, GUI peers, Logger × Handler, Notification × Channel.
- **Related:** [Adapter](01-adapter.md) · [Strategy](../04-behavioral-patterns/03-strategy.md) · [State](../04-behavioral-patterns/05-state.md) · [Abstract Factory](../02-creational-patterns/03-abstract-factory.md) · [Decorator](04-decorator.md)
