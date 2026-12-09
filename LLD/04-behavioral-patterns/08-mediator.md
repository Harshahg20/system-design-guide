# Mediator Pattern

> **Category:** Behavioral · **Level:** Intermediate · **Read time:** ~13 min
> **Prerequisites:** [Observer](02-observer.md), [SOLID](../01-foundations/04-solid-principles.md), [Facade](../03-structural-patterns/05-facade.md)

## 1. Intent

Define an object that **encapsulates how a set of objects interact**. Colleagues no longer refer to one another directly; they talk only to the mediator, which holds the coordination logic. This turns a many-to-many web of dependencies into a many-to-one star.

## 2. Problem it solves (the "before")

A chat room where each user keeps references to every other user. Adding a user means updating everyone, and rules (muting, ban lists) are scattered.

```python
class User:
    def __init__(self, name):
        self.name = name
        self.peers = []          # every user knows every other user

    def send(self, text):
        for p in self.peers:     # broadcast logic duplicated in each user
            if p is not self:
                p.receive(self.name, text)

    def receive(self, sender, text):
        print(f"{self.name} got '{text}' from {sender}")

if __name__ == "__main__":
    a, b, c = User("a"), User("b"), User("c")
    for u in (a, b, c):
        u.peers = [x for x in (a, b, c)]     # O(n^2) references to maintain
    a.send("hi")
```

**Pain:** N² references, tight coupling (can't reuse `User` elsewhere), interaction rules are spread across all classes, adding policy (rate limits, moderation, private messages) means changing every colleague.

## 3. Structure

```mermaid
classDiagram
    class Mediator {
        <<interface>>
        +notify(sender, event, data)
    }
    class ChatRoom {
        -users: dict
        +join(user)
        +notify(sender, event, data)
    }
    class Colleague {
        <<abstract>>
        #mediator: Mediator
    }
    class User {
        +send(text, to)
        +receive(sender, text)
    }
    Mediator <|.. ChatRoom
    Colleague <|-- User
    Colleague --> Mediator
    ChatRoom o--> User
```

```mermaid
flowchart LR
    subgraph before["Before: mesh"]
        A1((A)) --- B1((B)); A1 --- C1((C)); B1 --- C1
    end
    subgraph after["After: star"]
        M{{Mediator}} --- A2((A)); M --- B2((B)); M --- C2((C))
    end
```

## 4. Implementation (after)

Two examples: a chat room (classic) and an **elevator/dispatcher** controller where the mediator contains real decision logic. The second is closer to what LLD interviews ask.

```python
from __future__ import annotations
from abc import ABC, abstractmethod


# ---------------- Example 1: chat room -------------------------------------------
class ChatMediator(ABC):
    @abstractmethod
    def broadcast(self, sender: "User", text: str) -> None: ...
    @abstractmethod
    def direct(self, sender: "User", to: str, text: str) -> None: ...


class User:
    def __init__(self, name: str, room: ChatMediator):
        self.name, self._room = name, room
        self.inbox: list[str] = []
    def say(self, text): self._room.broadcast(self, text)
    def whisper(self, to, text): self._room.direct(self, to, text)
    def receive(self, sender, text):
        self.inbox.append(f"{sender}: {text}")


class ChatRoom(ChatMediator):
    def __init__(self):
        self._users: dict[str, User] = {}
        self._muted: set[str] = set()
    def join(self, name) -> User:
        u = User(name, self); self._users[name] = u; return u
    def mute(self, name): self._muted.add(name)          # policy lives here only
    def broadcast(self, sender, text):
        if sender.name in self._muted: return
        for u in self._users.values():
            if u is not sender: u.receive(sender.name, text)
    def direct(self, sender, to, text):
        if to in self._users and sender.name not in self._muted:
            self._users[to].receive(sender.name, f"(private) {text}")


# ---------------- Example 2: elevator dispatcher (mediator with logic) ---------
class Elevator:
    def __init__(self, eid: int):
        self.eid, self.floor, self.queue = eid, 0, []
    def assign(self, floor: int): self.queue.append(floor)
    def run(self):
        while self.queue:
            self.floor = self.queue.pop(0)
            print(f"  elevator {self.eid} arrives at {self.floor}")


class Dispatcher:
    """Floors/panels never pick elevators; they just call the mediator."""
    def __init__(self, elevators: list[Elevator]): self.elevators = elevators
    def request(self, floor: int) -> int:
        best = min(self.elevators, key=lambda e: (abs(e.floor - floor) + len(e.queue)))
        best.assign(floor)
        return best.eid
    def run_all(self):
        for e in self.elevators: e.run()


if __name__ == "__main__":
    room = ChatRoom()
    a, b, c = room.join("alice"), room.join("bob"), room.join("carol")
    a.say("hello all")
    b.whisper("carol", "psst")
    room.mute("carol"); c.say("can anyone hear me?")
    print("bob   :", b.inbox)
    print("carol :", c.inbox)
    print("alice :", a.inbox)

    d = Dispatcher([Elevator(1), Elevator(2)])
    print("floor 5 ->", d.request(5), "| floor 7 ->", d.request(7), "| floor 1 ->", d.request(1))
    d.run_all()
```

**Design notes**

- The mediator can become a **God object**. Keep it focused: only *interaction* logic, not business rules of the colleagues. Split into several mediators (e.g. per room, per bounded context) when it grows.
- Colleagues should depend on the **Mediator interface**, so you can swap implementations (in-memory vs networked) or test with a fake.
- A mediator often uses [Observer](02-observer.md) internally to learn about colleague events; Mediator-as-observer is how many UI dialogs are written.
- Distinguish from a [Facade](../03-structural-patterns/05-facade.md): a facade is a **one-way** simplified API into a subsystem, whereas a mediator is **two-way**: colleagues call it and it calls them back.

## 5. Real-world usage

| Where | Detail |
|---|---|
| Java | `java.util.Timer` coordinating tasks, `ExecutorService` submitting between producers/consumers, Spring `ApplicationContext`, MVC `Controller`, `javax.swing` dialog controllers |
| Python | Django signals dispatcher, `asyncio` event loop coordinating tasks, `queue.Queue` between threads, Redux-style stores |
| Systems | Air-traffic control tower, message brokers/ESBs (distributed mediator), orchestrators (saga orchestration vs choreography: see [messaging patterns](../../HLD/10-cloud-design-patterns/03-messaging-patterns.md)) |
| UI | Form widgets enabling/disabling each other via a form controller |

**LLD interview problems that use it:** [Traffic Signal](../06-lld-problems/06-traffic-signal-system.md) (intersection controller coordinating lights), [Call Center](../06-lld-problems/11-call-center.md) (dispatcher between callers and employees), [Elevator System](../06-lld-problems/15-elevator-system.md) (controller/dispatcher), [Pub/Sub System](../06-lld-problems/17-pub-sub-system.md) (broker), [Ride Sharing](../06-lld-problems/27-ride-sharing.md) (matching service between riders and drivers), [Social Network](../06-lld-problems/32-social-network.md) (chat room/group).

## 6. Pros and cons

| ✅ Pros | ❌ Cons |
|---|---|
| Fewer dependencies; colleagues reusable | Mediator can turn into a monolithic "god" class |
| Interaction rules centralised, easy to change | Central point of failure/bottleneck (esp. distributed) |
| Easier to add new colleagues | Hides the real flow; harder to trace |
| Simplifies object protocols (many-to-many → one-to-many) | Colleague-to-mediator contract must be well designed |

## 7. Pattern vs look-alike (Observer vs Pub/Sub vs Mediator)

| | Observer | Pub/Sub | Mediator |
|---|---|---|---|
| Who knows whom | Subject knows observers | Nobody knows each other, broker routes by topic | Colleagues know mediator; mediator knows colleagues |
| Direction | Subject → observers (one-way) | Publishers → subscribers (one-way) | **Two-way** coordination |
| Logic location | In each observer | In subscribers/broker config | **In mediator** (routing, rules, orchestration) |
| Scope | In-process | Often distributed + durable | In-process (distributed analog = orchestrator) |
| Typical question | "Who wants to hear about my change?" | "Who subscribes to topic X?" | "Given event E from A, who should do what?" |

**Mediator vs Facade:** facade = one-way simplification for *clients*; mediator = two-way coordination among *peers*. **Mediator vs Chain of Responsibility:** the mediator picks the receivers using global knowledge; a chain passes the request along until someone handles it ([CoR](10-chain-of-responsibility.md)). Overview in the [cheat sheet](12-pattern-selection-cheatsheet.md).

## 8. Interview Q&A

1. **What is Mediator?** — A central coordinator through which colleagues communicate, replacing many direct references with a star topology.
2. **Mediator vs Observer?** — Observer is one-way broadcast with no coordination logic; Mediator is two-way and contains rules on who interacts with whom.
3. **Mediator vs Facade?** — Facade simplifies access to a subsystem (subsystem unaware of it); Mediator mediates between components that all know it.
4. **Mediator vs Pub/Sub?** — Pub/Sub routes by topic without logic about participants; a mediator often applies business rules/orchestration. A broker is the distributed cousin of both.
5. **How do you stop the mediator becoming a god class?** — Keep it to interaction logic, split by context, delegate rules to strategies/handlers.
6. **How would you design an elevator controller?** — Elevators, panels are colleagues; `Dispatcher` receives requests, uses a scheduling [Strategy](03-strategy.md) (nearest, SCAN) and assigns; elevators report status back ([problem 15](../06-lld-problems/15-elevator-system.md)).
7. **How do colleagues stay decoupled from the concrete mediator?** — Depend on an interface; inject it (DI).
8. **Is a message broker a Mediator?** — It plays the role at system scale but adds durability, partitioning and delivery semantics.
9. **Thread-safety?** — Mediator holds shared state (users, assignments); protect with locks or run it as a single-threaded actor/event loop.
10. **Downsides?** — Single point of failure/bottleneck, can obscure flow; mitigate with narrow responsibilities and tracing.

**Interviewer's lens:** do you identify a coordinator with real decisions (dispatcher, controller) and keep the colleagues dumb, while acknowledging the god-object risk?

## 9. Common mistakes

- Mediator with no logic (just forwarding), which is an unnecessary indirection or really a Facade.
- Putting domain logic of colleagues into the mediator.
- Colleagues still keeping direct references to each other "just in case".
- Concrete mediator type hard-wired into colleagues (can't test).
- Ignoring concurrency in a shared dispatcher.

## 10. Cheat sheet

- Mediator = hub that owns *how* objects interact; spokes stay simple.
- Turns N² dependencies into N.
- Observer broadcasts; Pub/Sub routes by topic; Mediator coordinates with logic.
- Facade is one-way; Mediator is two-way.
- Beware the god object: split mediators per context.
- Next: [Memento](09-memento.md) · [Selection cheat sheet](12-pattern-selection-cheatsheet.md).
