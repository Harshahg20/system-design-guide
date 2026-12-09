# Roadmap → LLD Map: every roadmap.sh System Design node as a class-design problem

> **Roadmap:** [roadmap.sh/system-design](https://roadmap.sh/system-design) (every topic and subtopic node parsed and mapped) · **Level:** Intermediate · **Read time:** ~60 min (reference file; skim by section)
> **Prerequisites:** [How to answer an LLD interview](../01-foundations/01-how-to-answer-an-lld-interview.md), [LLD vs HLD & API design](../01-foundations/07-lld-vs-hld-and-api-design.md)
> **Companions:** [HLD → LLD bridge (37 case studies)](02-hld-to-lld-bridge.md) · [Pattern × problem matrix](03-pattern-to-problem-matrix.md) · [Pattern selection cheat sheet](../04-behavioral-patterns/12-pattern-selection-cheatsheet.md)

## 1. How to use this file

Every concept on the System Design roadmap is a *distributed-systems idea*. In a **low-level design (LLD)** interview the same idea is asked as: *"Design the class(es)/interface(s) that implement it."* This file translates each roadmap node into:

| Column | Meaning |
|---|---|
| **Roadmap node** | Exact label from roadmap.sh |
| **LLD angle** | What class design / interface the concept implies |
| **Primary pattern(s)** | GoF or architectural pattern that models it ([catalogue](../04-behavioral-patterns/12-pattern-selection-cheatsheet.md)) |
| **LLD interview problem(s)** | Where it shows up in [`../06-lld-problems/`](../06-lld-problems/README.md) |
| **One-line interview question** | A realistic way an interviewer will ask it |

After each section's table you will find **runnable mini-designs** (interface + a 10–25 line class sketch + tiny demo) for the ~30 most LLD-relevant nodes. Every Python block in this file was executed.

**Reading tips:** (1) pick the section that matches the HLD topic you are revising, (2) read the table to see the *LLD angle*, (3) copy the mini-design into your head as a template answer, (4) jump to the linked problem for the full 45-minute walkthrough. Nodes that are pure infrastructure (DNS, CDN, TCP) still have a small LLD angle (resolver/cache classes, client abstractions); where the honest answer is *"no class design, discuss the HLD instead"* the row says so and links to the HLD file.

### Roadmap coverage index

| Roadmap section | Section here | HLD module |
|---|---|---|
| Introduction, How to approach | [§2](#2-introduction--how-to-approach) | [foundations](../../HLD/01-foundations/README.md) |
| Performance vs Scalability; Latency vs Throughput | [§3](#3-performance-vs-scalability-and-latency-vs-throughput) | [foundations](../../HLD/01-foundations/03-performance-vs-scalability.md) |
| Availability vs Consistency (CAP, weak/eventual/strong) | [§4](#4-availability-vs-consistency-and-consistency-patterns) | [CAP & consistency](../../HLD/02-cap-consistency-availability/README.md) |
| Availability Patterns (fail-over, replication, numbers) | [§5](#5-availability-patterns) | [availability patterns](../../HLD/02-cap-consistency-availability/04-availability-patterns.md) |
| Background Jobs | [§6](#6-background-jobs) | [task queues](../../HLD/07-asynchronism/02-task-queues-and-background-jobs.md) |
| DNS, CDN | [§7](#7-dns-and-cdn) | [networking](../../HLD/03-networking-dns-cdn/README.md) |
| Load Balancers | [§8](#8-load-balancers) | [load balancing](../../HLD/04-load-balancing-and-app-layer/README.md) |
| Application Layer | [§9](#9-application-layer) | [microservices](../../HLD/04-load-balancing-and-app-layer/04-microservices-and-service-discovery.md) |
| Databases | [§10](#10-databases) | [databases](../../HLD/05-databases/README.md) |
| Caching | [§11](#11-caching) | [caching](../../HLD/06-caching/README.md) |
| Asynchronism, Idempotent Operations | [§12](#12-asynchronism-and-idempotent-operations) | [asynchronism](../../HLD/07-asynchronism/README.md) |
| Communication | [§13](#13-communication) | [networking](../../HLD/03-networking-dns-cdn/03-http-tcp-udp.md) |
| Performance Antipatterns | [§14](#14-performance-antipatterns) | [antipatterns](../../HLD/08-performance-antipatterns/README.md) |
| Monitoring | [§15](#15-monitoring) | [monitoring](../../HLD/09-monitoring/README.md) |
| Cloud Design Patterns (design & implementation, data management, messaging) | [§16](#16-cloud-design-patterns-design--implementation) – [§18](#18-cloud-design-patterns-messaging) | [cloud patterns](../../HLD/10-cloud-design-patterns/README.md) |
| Reliability Patterns (availability, resiliency, security) | [§19](#19-reliability-patterns-availability) – [§21](#21-reliability-patterns-security) | [reliability](../../HLD/11-reliability-resiliency-security/README.md) |

Problem numbers used below: **01** Parking Lot · **02** Vending Machine · **03** Tic-Tac-Toe · **04** Snake & Ladder · **05** Logging Framework · **06** Traffic Signal · **07** Task Management · **08** Stack Overflow · **09** Blackjack · **10** Coffee Machine · **11** Call Center · **12** Hash Map · **13** LRU Cache · **14** ATM · **15** Elevator · **16** Library · **17** Pub/Sub · **18** Rate Limiter · **19** Car Rental · **20** Hotel · **21** Auction · **22** Digital Wallet · **23** Splitwise · **24** Notification System · **25** Chess · **26** Movie Booking · **27** Ride Sharing · **28** Food Delivery · **29** Shopping Cart · **30** Stock Brokerage · **31** Music Streaming · **32** Social Network · **33** Cricinfo · **34** In-Memory FS · **35** Text Editor Undo/Redo · **36** Job Scheduler.

---

## 2. Introduction / How to approach

| Roadmap node | LLD angle | Primary pattern(s) | LLD interview problem(s) | One-line interview question |
|---|---|---|---|---|
| What is System Design? | LLD is the *class-level* slice of a system: entities, interfaces, relationships, extension points, behind a Facade | [Facade](../03-structural-patterns/05-facade.md), layered architecture | All, start with [01 Parking Lot](../06-lld-problems/01-parking-lot.md) | "Where does HLD end and LLD begin for this system?" |
| Introduction | Vocabulary → code: component = module/class, interface = API contract, scale = concurrency + extensibility | Interface segregation, DIP ([SOLID](../01-foundations/04-solid-principles.md)) | [02 Vending Machine](../06-lld-problems/02-vending-machine.md) | "What does a clean module boundary look like in code?" |
| How to approach System Design? | The LLD framework: clarify → requirements → actors/use cases → entities → patterns → code → concurrency → extensions | Any; show 2–4 justified patterns | All 36; see [framework](../01-foundations/01-how-to-answer-an-lld-interview.md) | "You have 45 minutes: how do you structure your answer?" |

## 3. Performance vs Scalability and Latency vs Throughput

HLD: [performance vs scalability](../../HLD/01-foundations/03-performance-vs-scalability.md), [latency vs throughput](../../HLD/01-foundations/04-latency-vs-throughput.md).

| Roadmap node | LLD angle | Primary pattern(s) | LLD interview problem(s) | One-line interview question |
|---|---|---|---|---|
| Performance vs Scalability | Stateless service objects (state in a store), thread-safe shared components, O(1) data structures on hot paths | Strategy (swap algorithm), Flyweight, [Object Pool](../02-creational-patterns/06-object-pool-and-dependency-injection.md) | [13 LRU Cache](../06-lld-problems/13-lru-cache.md), [12 Hash Map](../06-lld-problems/12-hash-map.md) | "Your LRU is fast on one thread; how does it scale to 64 threads?" |
| Latency vs Throughput | Batching/queueing trade-off in code (batch size, flush interval); sync vs async API surface | [Command](../04-behavioral-patterns/04-command.md) queue, Producer-Consumer ([concurrency](../05-concurrency/02-concurrency-patterns.md)) | [05 Logging Framework](../06-lld-problems/05-logging-framework.md) (async appender), [36 Job Scheduler](../06-lld-problems/36-job-scheduler.md) | "Make the logger non-blocking: what do you trade away?" |

**Mini-design: batching appender (latency vs throughput knob)**

```python
import threading, time
from abc import ABC, abstractmethod

class Sink(ABC):
    @abstractmethod
    def write_batch(self, items: list[str]) -> None: ...

class ConsoleSink(Sink):
    def write_batch(self, items): print(f"flush {len(items)}: {items}")

class BatchingAppender:
    """Higher batch_size/interval => higher throughput, higher latency per item."""
    def __init__(self, sink: Sink, batch_size=3):
        self.sink, self.batch_size, self.buf, self.lock = sink, batch_size, [], threading.Lock()
    def append(self, item):
        with self.lock:
            self.buf.append(item)
            if len(self.buf) >= self.batch_size: self._flush_locked()
    def flush(self):
        with self.lock: self._flush_locked()
    def _flush_locked(self):
        if self.buf: self.sink.write_batch(self.buf); self.buf = []

if __name__ == "__main__":
    a = BatchingAppender(ConsoleSink())
    for i in range(7): a.append(f"log{i}")
    a.flush()
```

---

## 4. Availability vs Consistency and Consistency Patterns

HLD: [CAP](../../HLD/02-cap-consistency-availability/01-cap-theorem.md), [availability vs consistency](../../HLD/02-cap-consistency-availability/02-availability-vs-consistency.md), [consistency patterns](../../HLD/02-cap-consistency-availability/03-consistency-patterns.md).

| Roadmap node | LLD angle | Primary pattern(s) | LLD interview problem(s) | One-line interview question |
|---|---|---|---|---|
| Availability vs Consistency | Choosing per-operation guarantees in an API (`read(consistency=STRONG\|EVENTUAL)`), what to do when a dependency is down (fail closed vs degrade) | Strategy (consistency level), Null Object (degraded default) | [22 Digital Wallet](../06-lld-problems/22-digital-wallet.md) (strong), [32 Social Network](../06-lld-problems/32-social-network.md) (eventual feed) | "Wallet balance vs like-count: which consistency, and how does the code differ?" |
| CAP Theorem | Replica set interface with pluggable read/write quorum; partition-aware behaviour | Strategy, State (`NORMAL`/`PARTITIONED`) | [13 LRU Cache](../06-lld-problems/13-lru-cache.md) → distributed variants, [17 Pub/Sub](../06-lld-problems/17-pub-sub-system.md) | "During a partition, does your `put` fail or accept the write? Show the code path." |
| Weak Consistency | Fire-and-forget writes, best-effort reads (cache, counters, metrics) | Write-behind cache, Observer | [33 Cricinfo](../06-lld-problems/33-cricinfo.md) (live score fan-out), [31 Music Streaming](../06-lld-problems/31-music-streaming.md) (play counts) | "Where in your design is stale data acceptable?" |
| Eventual Consistency | Event propagation to read models/replicas; conflict resolution (last-write-wins, versions) | Observer/Pub-Sub, [Command](../04-behavioral-patterns/04-command.md), versioned entities | [32 Social Network](../06-lld-problems/32-social-network.md), [24 Notification System](../06-lld-problems/24-notification-system.md) | "User posts, follower doesn't see it for 2 s: how do you model/guarantee convergence?" |
| Strong Consistency | Single-writer aggregates, locks/transactions around invariants, optimistic version check | [State](../04-behavioral-patterns/05-state.md), locks ([concurrency](../05-concurrency/01-concurrency-fundamentals.md)), Unit of Work | [22 Digital Wallet](../06-lld-problems/22-digital-wallet.md), [26 Movie Booking](../06-lld-problems/26-movie-ticket-booking.md), [14 ATM](../06-lld-problems/14-atm.md) | "Two users book the last seat concurrently. Make it correct." |

**Mini-design: replica with tunable consistency (quorum read/write)**

```python
from abc import ABC, abstractmethod

class Replica:
    def __init__(self): self.data, self.up = {}, True          # key -> (version, value)

class Consistency(ABC):
    @abstractmethod
    def quorum(self, n: int) -> int: ...
class One(Consistency):
    def quorum(self, n): return 1
class Quorum(Consistency):
    def quorum(self, n): return n // 2 + 1
class All(Consistency):
    def quorum(self, n): return n

class ReplicatedStore:
    def __init__(self, n=3): self.replicas, self.version = [Replica() for _ in range(n)], 0
    def put(self, k, v, level: Consistency) -> bool:
        self.version += 1
        acks = 0
        for r in self.replicas:
            if r.up: r.data[k] = (self.version, v); acks += 1
        return acks >= level.quorum(len(self.replicas))          # else: reject => CP behaviour
    def get(self, k, level: Consistency):
        live = [r for r in self.replicas if r.up]
        if len(live) < level.quorum(len(self.replicas)): raise RuntimeError("not enough replicas")
        return max((r.data[k] for r in live[: level.quorum(len(self.replicas))] if k in r.data), default=None)

if __name__ == "__main__":
    s = ReplicatedStore()
    print(s.put("x", 1, Quorum()))
    s.replicas[1].up = s.replicas[2].up = False
    print("write ALL during partition:", s.put("x", 2, All()), "| write ONE:", s.put("x", 3, One()))
    print("read ONE:", s.get("x", One()))
```

---

## 5. Availability Patterns

HLD: [availability patterns](../../HLD/02-cap-consistency-availability/04-availability-patterns.md), [availability in numbers](../../HLD/02-cap-consistency-availability/05-availability-in-numbers.md).

| Roadmap node | LLD angle | Primary pattern(s) | LLD interview problem(s) | One-line interview question |
|---|---|---|---|---|
| Availability Patterns | Redundant component interface (`primary`, `standby`) + health-driven selection | Strategy, Proxy, State | [15 Elevator](../06-lld-problems/15-elevator-system.md) (car out of service), [11 Call Center](../06-lld-problems/11-call-center.md) (agent unavailable → escalate) | "What happens in your design when one worker/car/agent dies?" |
| Fail-Over | Heartbeat monitor + promote standby; active-passive vs active-active; fencing | State, Observer (health events), Proxy | [15 Elevator](../06-lld-problems/15-elevator-system.md), [36 Job Scheduler](../06-lld-problems/36-job-scheduler.md) (worker crash → requeue) | "Detect a dead primary and promote a standby without two primaries." |
| Replication (availability) | Write path to leader, async propagation to followers, read routing | Observer/Pub-Sub, Proxy (router), Strategy | [13 LRU Cache](../06-lld-problems/13-lru-cache.md) (extension), [17 Pub/Sub](../06-lld-problems/17-pub-sub-system.md) | "Design a read-replica-aware repository." |
| Availability in Numbers | SLA budget as code: retries/timeouts/fallbacks per call; composing serial vs parallel dependencies | [Decorator](../03-structural-patterns/04-decorator.md) (resilience wrappers) | [18 Rate Limiter](../06-lld-problems/18-rate-limiter.md), [24 Notification System](../06-lld-problems/24-notification-system.md) (fallback channels) | "Three 99.9% services in series: what's the availability, and what do you add in code?" (≈99.7%) |

**Mini-design: failover monitor (heartbeat → promote standby)**

```python
import time

class Node:
    def __init__(self, name): self.name, self.last_beat = name, 0.0
    def heartbeat(self, now): self.last_beat = now

class FailoverGroup:
    def __init__(self, primary: Node, standby: Node, timeout=3.0, clock=time.monotonic):
        self.primary, self.standby, self.timeout, self.clock, self.epoch = primary, standby, timeout, clock, 1
    def check(self):
        if self.clock() - self.primary.last_beat > self.timeout:       # primary silent too long
            self.primary, self.standby = self.standby, self.primary    # promote
            self.epoch += 1                                            # fencing token: old primary's writes rejected
            return True
        return False
    def accept_write(self, node: Node, epoch: int) -> bool:
        return node is self.primary and epoch == self.epoch

if __name__ == "__main__":
    t = [0.0]; a, b = Node("A"), Node("B")
    g = FailoverGroup(a, b, clock=lambda: t[0]); a.heartbeat(0)
    t[0] = 2; print("failover?", g.check())
    t[0] = 5; print("failover?", g.check(), "-> primary", g.primary.name, "epoch", g.epoch)
    print("old primary write accepted?", g.accept_write(a, 1))
```

---

## 6. Background Jobs

HLD: [task queues & background jobs](../../HLD/07-asynchronism/02-task-queues-and-background-jobs.md).

| Roadmap node | LLD angle | Primary pattern(s) | LLD interview problem(s) | One-line interview question |
|---|---|---|---|---|
| Background Jobs | `Job` abstraction with `run()`, retries, status; worker loop | [Command](../04-behavioral-patterns/04-command.md), [State](../04-behavioral-patterns/05-state.md), Template Method | [36 Job Scheduler](../06-lld-problems/36-job-scheduler.md), [07 Task Management](../06-lld-problems/07-task-management-system.md) | "Model a job with retries and status transitions." |
| Event-Driven | Jobs triggered by domain events through a handler registry | Observer / Pub-Sub, [Mediator](../04-behavioral-patterns/08-mediator.md) | [24 Notification System](../06-lld-problems/24-notification-system.md), [17 Pub/Sub](../06-lld-problems/17-pub-sub-system.md) | "On `OrderPlaced`, send email and update stats: how do handlers register?" |
| Schedule Driven | Cron-like triggers, delay queue (min-heap on next-run), recurring job re-enqueue | Strategy (trigger types), [Command](../04-behavioral-patterns/04-command.md), priority queue | [36 Job Scheduler](../06-lld-problems/36-job-scheduler.md), [06 Traffic Signal](../06-lld-problems/06-traffic-signal-system.md) (timed phases) | "Design `schedule(job, delay)` and `schedule_every(job, period)`." |
| Returning Results | Future/promise, status endpoint, callback/webhook; result store with TTL | Future ([concurrency](../05-concurrency/02-concurrency-patterns.md)), Observer, State | [36 Job Scheduler](../06-lld-problems/36-job-scheduler.md) | "Client submits a long job; how does it get the result later?" |

**Mini-design: scheduler (delay queue) with recurring jobs**

```python
import heapq, itertools

class Scheduler:
    def __init__(self): self._h, self._seq, self.now = [], itertools.count(), 0.0
    def schedule(self, delay, fn, every=None):
        heapq.heappush(self._h, (self.now + delay, next(self._seq), fn, every))
    def advance(self, to):                       # in production: a worker thread waits on the heap top
        while self._h and self._h[0][0] <= to:
            when, _, fn, every = heapq.heappop(self._h)
            self.now = when; fn()
            if every: heapq.heappush(self._h, (when + every, next(self._seq), fn, every))
        self.now = to

if __name__ == "__main__":
    s, log = Scheduler(), []
    s.schedule(5, lambda: log.append("once@5"))
    s.schedule(2, lambda: log.append(f"tick@{s.now}"), every=3)
    s.advance(10); print(log)
```

---

## 7. DNS and CDN

HLD: [DNS](../../HLD/03-networking-dns-cdn/01-domain-name-system.md), [CDN](../../HLD/03-networking-dns-cdn/02-content-delivery-networks.md).

| Roadmap node | LLD angle | Primary pattern(s) | LLD interview problem(s) | One-line interview question |
|---|---|---|---|---|
| Domain Name System | Resolver with TTL cache, iterative lookup chain (root → TLD → authoritative) | [Chain of Responsibility](../04-behavioral-patterns/10-chain-of-responsibility.md), Proxy (caching resolver), Null Object (NXDOMAIN) | [34 In-Memory FS](../06-lld-problems/34-in-memory-file-system.md) (path resolution is the same tree walk), [13 LRU Cache](../06-lld-problems/13-lru-cache.md) | "Implement a caching DNS resolver with TTLs." |
| Content Delivery Networks | Edge cache in front of origin with the same interface; geo-routing | [Proxy](../03-structural-patterns/07-proxy.md), Decorator, Strategy (routing) | [13 LRU Cache](../06-lld-problems/13-lru-cache.md), [31 Music Streaming](../06-lld-problems/31-music-streaming.md) (media/segment cache) | "Add an edge cache with TTL in front of a content store without changing clients." |
| Push CDNs | Publisher pushes content to all edges on update (publish/subscribe fan-out) | Observer / Pub-Sub | [17 Pub/Sub](../06-lld-problems/17-pub-sub-system.md) | "On content update, how do you notify and update N edge caches?" |
| Pull CDNs | Edge fetches on miss (cache-aside / read-through), TTL expiry, origin shield | Proxy, cache-aside, [Chain of Responsibility](../04-behavioral-patterns/10-chain-of-responsibility.md) (edge → shield → origin) | [13 LRU Cache](../06-lld-problems/13-lru-cache.md) | "Cache miss at the edge: describe the lookup chain in code." |

**Mini-design: caching resolver as a chain (cache → authoritative)**

```python
from abc import ABC, abstractmethod

class Resolver(ABC):
    @abstractmethod
    def resolve(self, name: str) -> str | None: ...

class Authoritative(Resolver):
    def __init__(self, zone): self.zone, self.queries = zone, 0
    def resolve(self, name): self.queries += 1; return self.zone.get(name)

class CachingResolver(Resolver):              # Proxy + TTL cache, same interface as the real thing
    def __init__(self, upstream: Resolver, ttl=60, clock=lambda: 0):
        self.up, self.ttl, self.clock, self.cache = upstream, ttl, clock, {}
    def resolve(self, name):
        hit = self.cache.get(name)
        if hit and hit[1] > self.clock(): return hit[0]
        ip = self.up.resolve(name)
        if ip: self.cache[name] = (ip, self.clock() + self.ttl)
        return ip

if __name__ == "__main__":
    now = [0]; auth = Authoritative({"a.com": "1.2.3.4"})
    r = CachingResolver(auth, ttl=60, clock=lambda: now[0])
    r.resolve("a.com"); r.resolve("a.com"); now[0] = 61; r.resolve("a.com")
    print("upstream queries:", auth.queries, "| unknown:", r.resolve("nope.com"))
```

---

## 8. Load Balancers

HLD: [load balancers](../../HLD/04-load-balancing-and-app-layer/01-load-balancers.md), [algorithms](../../HLD/04-load-balancing-and-app-layer/02-load-balancing-algorithms.md), [horizontal scaling](../../HLD/04-load-balancing-and-app-layer/03-horizontal-scaling.md). Full HLD case study: [31 Load Balancer](../../HLD/13-case-studies/31-load-balancer.md).

| Roadmap node | LLD angle | Primary pattern(s) | LLD interview problem(s) | One-line interview question |
|---|---|---|---|---|
| Load Balancers | `LoadBalancer` holding a server pool, health state and a pluggable selection policy | Strategy, Proxy, Observer (health changes) | [15 Elevator](../06-lld-problems/15-elevator-system.md) (car selection), [11 Call Center](../06-lld-problems/11-call-center.md), [27 Ride Sharing](../06-lld-problems/27-ride-sharing.md) (driver matching) | "Design a load balancer class that can swap algorithms at runtime." |
| Layer 4 Load Balancing | Decision on connection metadata only (IP/port); no payload parsing | Strategy (IP-hash/least-conn) | n/a (infra); the *selection policy* is [15 Elevator](../06-lld-problems/15-elevator-system.md) | "What information can an L4 balancer use to choose a backend?" |
| Layer 7 Load Balancing | Routing on request content (path/header/cookie): rule list evaluated in order | [Chain of Responsibility](../04-behavioral-patterns/10-chain-of-responsibility.md), Strategy, Interpreter (rules) | [18 Rate Limiter](../06-lld-problems/18-rate-limiter.md), [05 Logging Framework](../06-lld-problems/05-logging-framework.md) (rule chain analogue) | "Route `/api/*` to service A and `/static/*` to B: model the rules." |
| Load Balancing Algorithms | `Balancer.pick(request)` with RR, weighted RR, least-connections, IP-hash, consistent hash, power-of-two-choices | **Strategy** | [15 Elevator](../06-lld-problems/15-elevator-system.md), [27 Ride Sharing](../06-lld-problems/27-ride-sharing.md), [11 Call Center](../06-lld-problems/11-call-center.md), [36 Job Scheduler](../06-lld-problems/36-job-scheduler.md) | "Implement weighted round-robin; why smooth WRR?" |
| LB vs Reverse Proxy | Same `Server` interface; a reverse proxy adds TLS, caching, compression, auth in front of one or many backends | [Proxy](../03-structural-patterns/07-proxy.md), [Decorator](../03-structural-patterns/04-decorator.md), Facade | [13 LRU Cache](../06-lld-problems/13-lru-cache.md) (caching proxy), [18 Rate Limiter](../06-lld-problems/18-rate-limiter.md) | "Show a caching reverse proxy that is transparent to the client." |
| Horizontal Scaling | Stateless handlers; externalised session/state store; idempotent, thread-safe components; partition key in the domain model | Strategy (partitioning), Repository, DI | [13 LRU Cache](../06-lld-problems/13-lru-cache.md), [17 Pub/Sub](../06-lld-problems/17-pub-sub-system.md), [12 Hash Map](../06-lld-problems/12-hash-map.md) (sharded map) | "Which fields on this class make it impossible to run two instances?" |

**Mini-design: load-balancing algorithms as Strategies**

```python
import hashlib, itertools
from abc import ABC, abstractmethod

class Server:
    def __init__(self, name, weight=1):
        self.name, self.weight, self.active, self.healthy = name, weight, 0, True

class Balancer(ABC):
    def __init__(self, servers): self.servers = servers
    def healthy(self): return [s for s in self.servers if s.healthy]
    @abstractmethod
    def pick(self, client_ip: str = "") -> Server: ...

class RoundRobin(Balancer):
    def __init__(self, servers): super().__init__(servers); self._i = itertools.count()
    def pick(self, ip=""):
        h = self.healthy(); return h[next(self._i) % len(h)]

class WeightedRoundRobin(Balancer):                 # "smooth" WRR as used by nginx
    def __init__(self, servers): super().__init__(servers); self.cur = {s.name: 0 for s in servers}
    def pick(self, ip=""):
        h = self.healthy(); total = sum(s.weight for s in h)
        for s in h: self.cur[s.name] += s.weight
        best = max(h, key=lambda s: self.cur[s.name]); self.cur[best.name] -= total
        return best

class LeastConnections(Balancer):
    def pick(self, ip=""): return min(self.healthy(), key=lambda s: s.active)

class IPHash(Balancer):                             # sticky by client
    def pick(self, ip=""):
        h = self.healthy(); return h[int(hashlib.md5(ip.encode()).hexdigest(), 16) % len(h)]

if __name__ == "__main__":
    pool = [Server("A", 5), Server("B", 1), Server("C", 1)]
    w = WeightedRoundRobin(pool); print("WRR :", [w.pick().name for _ in range(7)])
    r = RoundRobin(pool); print("RR  :", [r.pick().name for _ in range(4)])
    pool[0].active = 9; print("LC  :", LeastConnections(pool).pick().name)
    ih = IPHash(pool); print("hash sticky:", ih.pick("10.0.0.7").name == ih.pick("10.0.0.7").name)
    pool[1].healthy = False; print("RR skips unhealthy:", {RoundRobin(pool).pick().name for _ in range(1)})
```

**Mini-design: consistent hashing ring (LB stickiness, cache and DB sharding)**

```python
import bisect, hashlib

class HashRing:
    def __init__(self, nodes=(), vnodes=100):
        self.vnodes, self._keys, self._ring = vnodes, [], {}
        for n in nodes: self.add(n)
    @staticmethod
    def _h(s: str) -> int: return int(hashlib.md5(s.encode()).hexdigest(), 16)
    def add(self, node):
        for i in range(self.vnodes):
            h = self._h(f"{node}#{i}"); self._ring[h] = node; bisect.insort(self._keys, h)
    def remove(self, node):
        for i in range(self.vnodes):
            h = self._h(f"{node}#{i}"); del self._ring[h]; self._keys.remove(h)
    def get(self, key: str):
        i = bisect.bisect(self._keys, self._h(key)) % len(self._keys)     # first node clockwise
        return self._ring[self._keys[i]]

if __name__ == "__main__":
    ring = HashRing(["n1", "n2", "n3"])
    before = {k: ring.get(k) for k in map(str, range(1000))}
    ring.add("n4")
    moved = sum(before[k] != ring.get(k) for k in before)
    print(f"keys moved after adding 4th node: {moved/10:.0f}% (ideal 25%; mod-N hashing would move ~75%)")
```

---

## 9. Application Layer

HLD: [microservices & service discovery](../../HLD/04-load-balancing-and-app-layer/04-microservices-and-service-discovery.md), [API gateway](../../HLD/04-load-balancing-and-app-layer/05-api-gateway.md).

| Roadmap node | LLD angle | Primary pattern(s) | LLD interview problem(s) | One-line interview question |
|---|---|---|---|---|
| Application Layer | Separate web/API layer from business logic and data access: controller → service → repository | Facade, Repository, DI, layered architecture | All service-style problems, e.g. [28 Food Delivery](../06-lld-problems/28-food-delivery.md), [26 Movie Booking](../06-lld-problems/26-movie-ticket-booking.md) | "Where does validation live: controller, service or domain object?" |
| Microservices | Bounded contexts = packages with interface-only dependencies; each service owns its data; anti-corruption layer at the boundary | Facade, Adapter (ACL), Mediator/Saga for cross-service flows | [28 Food Delivery](../06-lld-problems/28-food-delivery.md), [29 Shopping Cart](../06-lld-problems/29-online-shopping-cart.md), [27 Ride Sharing](../06-lld-problems/27-ride-sharing.md) | "Split this monolith class diagram into services: where are the seams?" |
| Service Discovery | `ServiceRegistry` (register, heartbeat, deregister, lookup) + client-side balancing | Observer (membership changes), Strategy (LB), Proxy | [17 Pub/Sub](../06-lld-problems/17-pub-sub-system.md), [36 Job Scheduler](../06-lld-problems/36-job-scheduler.md) (worker registry) | "How does a client find healthy instances of `payments`?" |

**Mini-design: service registry with heartbeats and TTL**

```python
import itertools

class ServiceRegistry:
    def __init__(self, ttl=10.0, clock=lambda: 0.0):
        self.ttl, self.clock, self._svc = ttl, clock, {}      # name -> {addr: expires_at}
    def register(self, name, addr):                           # also used as heartbeat
        self._svc.setdefault(name, {})[addr] = self.clock() + self.ttl
    heartbeat = register
    def deregister(self, name, addr): self._svc.get(name, {}).pop(addr, None)
    def instances(self, name):
        now = self.clock()
        return sorted(a for a, exp in self._svc.get(name, {}).items() if exp > now)   # lazy eviction of dead ones

class DiscoveryClient:                                         # client-side load balancing
    def __init__(self, registry): self.reg, self._rr = registry, itertools.count()
    def resolve(self, name):
        inst = self.reg.instances(name)
        if not inst: raise LookupError(f"no healthy instance of {name}")
        return inst[next(self._rr) % len(inst)]

if __name__ == "__main__":
    t = [0.0]; reg = ServiceRegistry(ttl=10, clock=lambda: t[0])
    reg.register("pay", "10.0.0.1:80"); reg.register("pay", "10.0.0.2:80")
    c = DiscoveryClient(reg); print([c.resolve("pay") for _ in range(3)])
    t[0] = 8; reg.heartbeat("pay", "10.0.0.1:80")             # .2 stops heartbeating
    t[0] = 12; print("after .2 expired:", reg.instances("pay"))
```

---

## 10. Databases

HLD: [SQL vs NoSQL](../../HLD/05-databases/01-sql-vs-nosql.md), [NoSQL types](../../HLD/05-databases/02-nosql-types.md), [replication](../../HLD/05-databases/03-replication.md), [sharding](../../HLD/05-databases/04-sharding-and-partitioning.md), [federation & denormalization](../../HLD/05-databases/05-federation-and-denormalization.md), [SQL tuning](../../HLD/05-databases/06-sql-tuning-and-indexing.md).

| Roadmap node | LLD angle | Primary pattern(s) | LLD interview problem(s) | One-line interview question |
|---|---|---|---|---|
| Databases | Persistence behind `Repository`/DAO interfaces so domain classes don't know the store | Repository, Adapter, Unit of Work, DI | [16 Library](../06-lld-problems/16-library-management.md), [20 Hotel](../06-lld-problems/20-hotel-management.md), [19 Car Rental](../06-lld-problems/19-car-rental-system.md) | "How do you keep the domain model independent of the database?" |
| Key-Value Store | `put/get/delete` (+TTL) interface; hash-table internals | Strategy (hashing), Adapter | [12 Hash Map](../06-lld-problems/12-hash-map.md), [13 LRU Cache](../06-lld-problems/13-lru-cache.md) | "Implement a KV store with TTL; which structure holds expirations?" |
| Document Store | Aggregate stored as one nested document; schema-on-read; query by field | Repository, Builder (document construction), Composite (nested docs) | [07 Task Management](../06-lld-problems/07-task-management-system.md), [32 Social Network](../06-lld-problems/32-social-network.md) | "Model a post with comments as a document vs relational tables." |
| Wide Column Store | `row_key → {column: (value, timestamp)}`; sparse rows, versioned cells | Adapter, Flyweight (shared column names) | [34 In-Memory FS](../06-lld-problems/34-in-memory-file-system.md) (sparse metadata), [12 Hash Map](../06-lld-problems/12-hash-map.md) | "Design the in-memory structure for a Bigtable-like row." |
| Graph Databases | Node/edge classes, adjacency list, traversal (BFS/DFS) behind an Iterator | [Iterator](../04-behavioral-patterns/01-iterator.md), [Visitor](../04-behavioral-patterns/07-visitor.md), Composite | [32 Social Network](../06-lld-problems/32-social-network.md) (friends-of-friends), [31 Music Streaming](../06-lld-problems/31-music-streaming.md) (recommendations) | "Find mutual friends / suggest connections: data structure and complexity?" |
| SQL vs NoSQL | Choose per aggregate: transactions & joins vs flexible schema & scale; hide behind repository | Repository, Strategy | [22 Digital Wallet](../06-lld-problems/22-digital-wallet.md) (SQL), [32 Social Network](../06-lld-problems/32-social-network.md) | "Which of your entities need ACID transactions?" |
| Replication | Leader/follower objects, replication log, read-routing policy, lag handling | Observer (log shipping), Proxy (router), Strategy | [17 Pub/Sub](../06-lld-problems/17-pub-sub-system.md), [13 LRU Cache](../06-lld-problems/13-lru-cache.md) | "Route reads to followers but keep read-your-writes." |
| Sharding | Shard key in the model, `ShardRouter` strategy (hash/range/consistent), cross-shard query | Strategy, Proxy, consistent hashing | [12 Hash Map](../06-lld-problems/12-hash-map.md), [17 Pub/Sub](../06-lld-problems/17-pub-sub-system.md) (partitioned topics), [36 Job Scheduler](../06-lld-problems/36-job-scheduler.md) | "How does your repository pick a shard, and what breaks on resharding?" |
| Federation | Split by domain (users DB, orders DB); joins move into the application service | Facade, Mediator, Repository per domain | [29 Shopping Cart](../06-lld-problems/29-online-shopping-cart.md), [28 Food Delivery](../06-lld-problems/28-food-delivery.md) | "Orders and users live in different DBs: how do you render an order page?" |
| Denormalization | Duplicate read-optimised fields; keep copies in sync via events (materialized view) | Observer, CQRS projection | [08 Stack Overflow](../06-lld-problems/08-stack-overflow.md) (vote counts), [32 Social Network](../06-lld-problems/32-social-network.md) (feed) | "Store `comment_count` on the post: how do you keep it correct?" |
| SQL Tuning | Access paths in code: index structures (hash/sorted map), avoid N+1 (batch load), pagination | Iterator (cursor), Repository (batch APIs), Flyweight | [12 Hash Map](../06-lld-problems/12-hash-map.md), [16 Library](../06-lld-problems/16-library-management.md) (search by title/author) | "Searching books by author is O(n): add secondary indexes cleanly." |

**Mini-design: replica-aware database (leader writes, follower reads, lag)**

```python
import itertools

class ReplicatedDB:
    def __init__(self, n_followers=2):
        self.leader, self.followers = {}, [{} for _ in range(n_followers)]
        self.log, self._rr = [], itertools.count()
    def write(self, k, v):
        self.leader[k] = v; self.log.append((k, v))              # replicate asynchronously
    def replicate(self):                                         # ship the log (a background thread in real life)
        for f in self.followers:
            for k, v in self.log: f[k] = v
        self.log.clear()
    def read(self, k, strong=False):
        if strong: return self.leader.get(k)                     # read-your-writes path
        return self.followers[next(self._rr) % len(self.followers)].get(k)

if __name__ == "__main__":
    db = ReplicatedDB(); db.write("x", 1)
    print("follower (stale):", db.read("x"), "| leader:", db.read("x", strong=True))
    db.replicate(); print("follower after replication:", db.read("x"))
```

**Mini-design: one `Repository` interface, three store styles (KV / document / wide-column)**

```python
import json
from abc import ABC, abstractmethod

class UserRepository(ABC):
    @abstractmethod
    def save(self, user: dict) -> None: ...
    @abstractmethod
    def get(self, uid: str) -> dict | None: ...

class KVUserRepo(UserRepository):                     # opaque blob under a key
    def __init__(self): self.kv = {}
    def save(self, u): self.kv[f"user:{u['id']}"] = json.dumps(u)
    def get(self, uid):
        raw = self.kv.get(f"user:{uid}"); return json.loads(raw) if raw else None

class DocUserRepo(UserRepository):                    # query by any field
    def __init__(self): self.docs = {}
    def save(self, u): self.docs[u["id"]] = dict(u)
    def get(self, uid): return self.docs.get(uid)
    def find_by(self, field, value): return [d for d in self.docs.values() if d.get(field) == value]

class WideColumnUserRepo(UserRepository):            # row key -> {column: (value, ts)}
    def __init__(self, clock=lambda: 0): self.rows, self.clock = {}, clock
    def save(self, u):
        row = self.rows.setdefault(u["id"], {})
        for col, val in u.items(): row[col] = (val, self.clock())
    def get(self, uid):
        row = self.rows.get(uid); return {c: v for c, (v, _) in row.items()} if row else None

if __name__ == "__main__":
    u = {"id": "7", "name": "Asha", "city": "Pune"}
    for repo in (KVUserRepo(), DocUserRepo(), WideColumnUserRepo()):
        repo.save(u); print(type(repo).__name__, "->", repo.get("7"))
```

---

## 11. Caching

HLD: [caching fundamentals & layers](../../HLD/06-caching/01-caching-fundamentals-and-layers.md), [caching strategies](../../HLD/06-caching/02-caching-strategies.md), [eviction & invalidation](../../HLD/06-caching/03-eviction-and-invalidation.md), [Redis](../../HLD/06-caching/04-redis-and-distributed-caching.md). Case study: [05 Distributed Cache](../../HLD/13-case-studies/05-distributed-cache.md).

| Roadmap node | LLD angle | Primary pattern(s) | LLD interview problem(s) | One-line interview question |
|---|---|---|---|---|
| Caching | `Cache` interface (`get/put/invalidate`), eviction policy, TTL, thread-safety, metrics | Strategy (eviction), Decorator/Proxy (caching layer), Singleton/DI | [13 LRU Cache](../06-lld-problems/13-lru-cache.md), [12 Hash Map](../06-lld-problems/12-hash-map.md) | "Design a generic cache with pluggable eviction." |
| Client Caching | Browser/app cache: HTTP validators (`ETag`, `Cache-Control`), local memoisation | Proxy (client-side cache), Memento (snapshot) | [35 Text Editor](../06-lld-problems/35-text-editor-undo-redo.md) (local state), [31 Music Streaming](../06-lld-problems/31-music-streaming.md) (offline cache) | "How does a client decide a cached response is still fresh?" |
| CDN Caching | Edge `Cache` wrapping origin with TTL and invalidation/purge API | Proxy, Observer (purge events) | [13 LRU Cache](../06-lld-problems/13-lru-cache.md), [31 Music Streaming](../06-lld-problems/31-music-streaming.md) | "Add `purge(path)` to an edge cache and fan it out." |
| Web Server Caching | Reverse-proxy/response cache keyed by (method, URL, vary headers) | Proxy, Decorator, Builder (cache key) | [18 Rate Limiter](../06-lld-problems/18-rate-limiter.md), [13 LRU Cache](../06-lld-problems/13-lru-cache.md) | "What goes into the cache key for a personalised page?" |
| Database Caching | Query/result cache, buffer pool, materialised results; invalidation on write | Proxy (caching repository), Observer | [16 Library](../06-lld-problems/16-library-management.md), [20 Hotel](../06-lld-problems/20-hotel-management.md) (availability cache) | "Wrap a repository with a cache without touching callers." |
| Application Caching | In-process/memoisation or distributed cache (Redis/Memcached) behind an interface | Decorator, Proxy, Flyweight, DI | [13 LRU Cache](../06-lld-problems/13-lru-cache.md), [29 Shopping Cart](../06-lld-problems/29-online-shopping-cart.md) (price cache) | "Where would `@cached` live and how do you invalidate it?" |
| Cache Aside | App reads cache, on miss loads DB and populates; writes update DB then invalidate | Template Method, Repository decorator | [13 LRU Cache](../06-lld-problems/13-lru-cache.md) | "Write the `get_user` path with cache-aside and name the race it has." |
| Write-through | Write goes to cache and DB synchronously; cache always fresh | Decorator/Proxy | [22 Digital Wallet](../06-lld-problems/22-digital-wallet.md) (balance cache) | "When is write-through better than cache-aside?" |
| Write-behind | Write to cache, queue dirty entries, flush async (batching); risk of loss | [Command](../04-behavioral-patterns/04-command.md) queue, Observer, Producer-Consumer | [05 Logging Framework](../06-lld-problems/05-logging-framework.md), [31 Music Streaming](../06-lld-problems/31-music-streaming.md) (play counts) | "How do you not lose dirty entries on crash, and in what order do you flush?" |
| Refresh Ahead | Proactively reload entries nearing expiry; background refresher | Observer (access), Scheduler, Strategy | [13 LRU Cache](../06-lld-problems/13-lru-cache.md), [36 Job Scheduler](../06-lld-problems/36-job-scheduler.md) | "Avoid latency spikes at expiry without a stampede." |

**Mini-design: eviction policy as a Strategy (LRU vs LFU)**

```python
from abc import ABC, abstractmethod
from collections import OrderedDict

class EvictionPolicy(ABC):
    @abstractmethod
    def on_access(self, k): ...
    @abstractmethod
    def on_insert(self, k): ...
    @abstractmethod
    def on_remove(self, k): ...
    @abstractmethod
    def victim(self): ...

class LRU(EvictionPolicy):
    def __init__(self): self.order = OrderedDict()
    def on_access(self, k): self.order.move_to_end(k)
    def on_insert(self, k): self.order[k] = None
    def on_remove(self, k): self.order.pop(k, None)
    def victim(self): return next(iter(self.order))

class LFU(EvictionPolicy):
    def __init__(self): self.freq = {}
    def on_access(self, k): self.freq[k] += 1
    def on_insert(self, k): self.freq[k] = 1
    def on_remove(self, k): self.freq.pop(k, None)
    def victim(self): return min(self.freq, key=self.freq.get)      # O(n): use freq buckets for O(1)

class Cache:
    def __init__(self, cap: int, policy: EvictionPolicy): self.cap, self.p, self.d = cap, policy, {}
    def get(self, k):
        if k in self.d: self.p.on_access(k); return self.d[k]
    def put(self, k, v):
        if k in self.d: self.p.on_access(k)
        else:
            if len(self.d) >= self.cap:
                vk = self.p.victim(); del self.d[vk]; self.p.on_remove(vk)
            self.p.on_insert(k)
        self.d[k] = v

if __name__ == "__main__":
    for pol in (LRU(), LFU()):
        c = Cache(2, pol); c.put("a", 1); c.put("b", 2); c.get("a"); c.get("a"); c.get("b"); c.put("c", 3)
        print(type(pol).__name__, "keeps:", sorted(c.d))
```

**Mini-design: the four cache write/read strategies**

```python
class Db:
    def __init__(self): self.data, self.reads, self.writes = {"a": 1}, 0, 0
    def read(self, k): self.reads += 1; return self.data.get(k)
    def write(self, k, v): self.writes += 1; self.data[k] = v

class CacheAside:                                   # app orchestrates cache + db
    def __init__(self, db): self.db, self.c = db, {}
    def get(self, k):
        if k not in self.c: self.c[k] = self.db.read(k)          # miss: load and populate
        return self.c[k]
    def put(self, k, v): self.db.write(k, v); self.c.pop(k, None)   # write DB, invalidate

class WriteThrough(CacheAside):                     # cache and db updated together
    def put(self, k, v): self.db.write(k, v); self.c[k] = v

class WriteBehind(CacheAside):                      # db updated later, in batch
    def __init__(self, db): super().__init__(db); self.dirty = {}
    def put(self, k, v): self.c[k] = v; self.dirty[k] = v
    def flush(self):
        for k, v in self.dirty.items(): self.db.write(k, v)
        self.dirty.clear()

class RefreshAhead(CacheAside):                     # reload entries close to expiry
    def __init__(self, db, ttl=10, factor=0.8, clock=lambda: 0):
        super().__init__(db); self.ttl, self.factor, self.clock, self.loaded = ttl, factor, clock, {}
    def get(self, k):
        if k not in self.c or self.clock() - self.loaded[k] > self.ttl * self.factor:
            self.c[k] = self.db.read(k); self.loaded[k] = self.clock()   # async refresher in production
        return self.c[k]

if __name__ == "__main__":
    db = Db(); ca = CacheAside(db); ca.get("a"); ca.get("a"); print("aside reads:", db.reads)
    wt = WriteThrough(Db()); wt.put("k", 1); wt.put("k", 2); print("through db writes:", wt.db.writes)
    wb = WriteBehind(Db()); [wb.put("k", i) for i in range(100)]; wb.flush(); print("behind db writes:", wb.db.writes)
    t = [0]; ra = RefreshAhead(Db(), ttl=10, clock=lambda: t[0]); ra.get("a"); t[0] = 9; ra.get("a"); print("refresh reads:", ra.db.reads)
```

---

## 12. Asynchronism and Idempotent Operations

HLD: [message queues](../../HLD/07-asynchronism/01-message-queues.md), [task queues](../../HLD/07-asynchronism/02-task-queues-and-background-jobs.md), [back pressure](../../HLD/07-asynchronism/03-back-pressure.md), [idempotent operations](../../HLD/07-asynchronism/04-idempotent-operations.md), [Kafka](../../HLD/07-asynchronism/05-kafka-and-event-streaming.md), [pub/sub](../../HLD/07-asynchronism/06-publish-subscribe.md).

| Roadmap node | LLD angle | Primary pattern(s) | LLD interview problem(s) | One-line interview question |
|---|---|---|---|---|
| Asynchronism | Split "accept request" from "do work": enqueue a message/command, return a handle | [Command](../04-behavioral-patterns/04-command.md), Observer, Future | [24 Notification System](../06-lld-problems/24-notification-system.md), [36 Job Scheduler](../06-lld-problems/36-job-scheduler.md) | "Make `send_email` asynchronous without losing messages." |
| Message Queues | `Queue` with `send/receive/ack/nack`, visibility timeout, retries, DLQ, ordering | Producer-Consumer, [Command](../04-behavioral-patterns/04-command.md), State (message lifecycle) | [17 Pub/Sub](../06-lld-problems/17-pub-sub-system.md), [24 Notification System](../06-lld-problems/24-notification-system.md) | "Design an in-memory message queue with at-least-once delivery." |
| Task Queues | Priority queue + worker pool, task = Command with retry policy and result future | Command, Strategy (retry/priority), Object Pool (workers) | [36 Job Scheduler](../06-lld-problems/36-job-scheduler.md), [07 Task Management](../06-lld-problems/07-task-management-system.md) | "Workers must run high-priority tasks first without starving low ones." |
| Back Pressure | Bounded queues, reject/drop/shed policies, blocking `put`, credit-based flow | Strategy (overflow policy), Producer-Consumer | [05 Logging Framework](../06-lld-problems/05-logging-framework.md), [17 Pub/Sub](../06-lld-problems/17-pub-sub-system.md) (slow subscriber), [18 Rate Limiter](../06-lld-problems/18-rate-limiter.md) | "A subscriber is slow: do you block, buffer, or drop? Implement the policy." |
| Idempotent Operations | Request ids/idempotency keys, dedupe store with TTL, natural idempotency (`PUT`, set vs increment) | Decorator (idempotent handler), State, Memento (cached result) | [22 Digital Wallet](../06-lld-problems/22-digital-wallet.md), [14 ATM](../06-lld-problems/14-atm.md), [26 Movie Booking](../06-lld-problems/26-movie-ticket-booking.md) | "Client retries `transfer`; guarantee money moves once." |

**Mini-design: message queue with ack, visibility timeout and dead-letter queue**

```python
import collections, itertools

class MessageQueue:
    def __init__(self, visibility=30, max_attempts=3, clock=lambda: 0):
        self.vis, self.max, self.clock = visibility, max_attempts, clock
        self.ready, self.inflight, self.dlq = collections.deque(), {}, []
        self._ids = itertools.count(1)
    def send(self, body): self.ready.append({"id": next(self._ids), "body": body, "attempts": 0})
    def receive(self):
        self._requeue_expired()
        if not self.ready: return None
        m = self.ready.popleft(); m["attempts"] += 1
        self.inflight[m["id"]] = (m, self.clock() + self.vis)       # invisible until ack or timeout
        return m
    def ack(self, mid): self.inflight.pop(mid, None)
    def nack(self, mid): self._retry_or_dead(self.inflight.pop(mid)[0])
    def _requeue_expired(self):                                      # consumer crashed => redeliver
        for mid, (m, deadline) in list(self.inflight.items()):
            if deadline <= self.clock(): del self.inflight[mid]; self._retry_or_dead(m)
    def _retry_or_dead(self, m): (self.dlq if m["attempts"] >= self.max else self.ready).append(m)

if __name__ == "__main__":
    t = [0]; q = MessageQueue(visibility=10, max_attempts=3, clock=lambda: t[0])
    q.send("good"); q.send("poison")
    q.ack(q.receive()["id"])                                         # good message processed
    for _ in range(3): m = q.receive(); q.nack(m["id"])              # poison keeps failing
    print("ready:", len(q.ready), "| DLQ:", [m["body"] for m in q.dlq], "| attempts:", q.dlq[0]["attempts"])
```

**Mini-design: priority task queue with competing consumers**

```python
import heapq, itertools

class PriorityTaskQueue:
    def __init__(self): self._h, self._c = [], itertools.count()
    def submit(self, name, fn, priority=5):                          # lower number = more urgent
        heapq.heappush(self._h, (priority, next(self._c), name, fn))  # counter => FIFO among equals
    def take(self):
        return heapq.heappop(self._h) if self._h else None

class Worker:
    def __init__(self, name, q): self.name, self.q, self.done = name, q, []
    def step(self):                                                  # a thread loops on this in production
        item = self.q.take()
        if item: _, _, task, fn = item; fn(); self.done.append(task)
        return bool(item)

if __name__ == "__main__":
    q = PriorityTaskQueue()
    for name, p in [("report", 9), ("payment", 1), ("email", 5), ("refund", 1)]:
        q.submit(name, lambda: None, p)
    w1, w2 = Worker("w1", q), Worker("w2", q)
    while w1.step() | w2.step(): pass
    print({w.name: w.done for w in (w1, w2)})
```

**Mini-design: back-pressure policies for a bounded intake**

```python
import queue

class BoundedIntake:
    def __init__(self, capacity, policy="reject"):
        self.q, self.policy, self.shed = queue.Queue(capacity), policy, 0
    def offer(self, item) -> bool:
        try:
            self.q.put_nowait(item); return True
        except queue.Full:
            self.shed += 1
            if self.policy == "drop_oldest":                         # freshness over completeness
                self.q.get_nowait(); self.q.put_nowait(item); return True
            return False                                             # "reject": caller maps to HTTP 429/503

if __name__ == "__main__":
    for policy in ("reject", "drop_oldest"):
        b = BoundedIntake(3, policy); accepted = [b.offer(i) for i in range(5)]
        print(policy, accepted, "queue:", list(b.q.queue), "shed:", b.shed)
```

**Mini-design: idempotency-key store (exactly-once *effect*)**

```python
import json, threading

class IdempotencyStore:
    def __init__(self): self._d, self._lock = {}, threading.Lock()   # key -> (state, fingerprint, response)
    def execute(self, key: str, request: dict, handler):
        fp = json.dumps(request, sort_keys=True)
        with self._lock:
            entry = self._d.get(key)
            if entry is None:
                self._d[key] = ("IN_PROGRESS", fp, None)
            else:
                state, old_fp, resp = entry
                if old_fp != fp: raise ValueError("idempotency key reused with a different payload")
                if state == "IN_PROGRESS": raise RuntimeError("request still in progress")
                return resp                                          # replay the stored response
        try:
            resp = handler(request)
        except Exception:
            with self._lock: del self._d[key]                        # allow a clean retry after failure
            raise
        with self._lock: self._d[key] = ("DONE", fp, resp)
        return resp

if __name__ == "__main__":
    balance, store = [100], IdempotencyStore()
    def transfer(req): balance[0] -= req["amount"]; return {"ok": True, "balance": balance[0]}
    r1 = store.execute("k-1", {"amount": 30}, transfer)
    r2 = store.execute("k-1", {"amount": 30}, transfer)              # client retry
    print(r1, r2, "balance:", balance[0])
```

---

## 13. Communication

HLD: [HTTP/TCP/UDP](../../HLD/03-networking-dns-cdn/03-http-tcp-udp.md), [RPC/gRPC/REST/GraphQL](../../HLD/03-networking-dns-cdn/04-rpc-grpc-rest-graphql.md), [real-time communication](../../HLD/03-networking-dns-cdn/05-realtime-communication.md).

| Roadmap node | LLD angle | Primary pattern(s) | LLD interview problem(s) | One-line interview question |
|---|---|---|---|---|
| Communication | Hide the wire behind interfaces so business code is transport-agnostic | Adapter, Proxy, Facade, DI | [24 Notification System](../06-lld-problems/24-notification-system.md), [28 Food Delivery](../06-lld-problems/28-food-delivery.md) | "How do you swap HTTP for gRPC without changing domain code?" |
| HTTP | Request/response objects, middleware chain, status codes, idempotent verbs, retry rules | [Chain of Responsibility](../04-behavioral-patterns/10-chain-of-responsibility.md), Builder (request), Command | [18 Rate Limiter](../06-lld-problems/18-rate-limiter.md), [05 Logging Framework](../06-lld-problems/05-logging-framework.md) | "Model an HTTP middleware pipeline." |
| TCP | Reliable ordered stream: connection state machine (SYN/ESTABLISHED/FIN), connection pool | [State](../04-behavioral-patterns/05-state.md), [Object Pool](../02-creational-patterns/06-object-pool-and-dependency-injection.md) | [02 Vending Machine](../06-lld-problems/02-vending-machine.md) (state-machine drill), [36 Job Scheduler](../06-lld-problems/36-job-scheduler.md) | "Draw the TCP connection state machine as classes." |
| UDP | Unreliable datagrams: app-level sequence numbers/acks if needed; fire-and-forget metrics | Strategy (reliability policy), Observer | [33 Cricinfo](../06-lld-problems/33-cricinfo.md) (live updates tolerate loss) | "Which of your messages can be lost, and which need acks?" |
| RPC | Client **stub** (Proxy) marshals call → transport → server **skeleton** dispatches to implementation | [Proxy](../03-structural-patterns/07-proxy.md), Command, Adapter | [17 Pub/Sub](../06-lld-problems/17-pub-sub-system.md) (remote subscriber), [36 Job Scheduler](../06-lld-problems/36-job-scheduler.md) (remote workers) | "Implement a minimal RPC client that looks like a local object." |
| gRPC | Schema-first contracts (protobuf), generated stubs, streaming, deadlines/retries as interceptors | Proxy, Decorator (interceptors), Builder | [17 Pub/Sub](../06-lld-problems/17-pub-sub-system.md), [24 Notification System](../06-lld-problems/24-notification-system.md) | "Where do deadlines, retries and auth live in a gRPC client?" (interceptor chain) |
| REST | Resource-oriented handlers (`GET /orders/{id}`), DTO ↔ entity mapping, pagination, versioning | Facade (controller), Builder (DTO), Repository | [26 Movie Booking](../06-lld-problems/26-movie-ticket-booking.md), [29 Shopping Cart](../06-lld-problems/29-online-shopping-cart.md), [28 Food Delivery](../06-lld-problems/28-food-delivery.md) | "Sketch the REST resources and the service class behind each." |
| GraphQL | Resolver per field, client-selected shape, batching to avoid N+1 (DataLoader) | Composite (query tree), [Visitor](../04-behavioral-patterns/07-visitor.md), Interpreter | [32 Social Network](../06-lld-problems/32-social-network.md), [08 Stack Overflow](../06-lld-problems/08-stack-overflow.md) | "How do you avoid N+1 when each post resolves its author?" |

**Mini-design: RPC stub (client Proxy) and server skeleton over a pluggable transport**

```python
import json
from abc import ABC, abstractmethod

class Transport(ABC):
    @abstractmethod
    def send(self, payload: bytes) -> bytes: ...

class Skeleton:                                              # server side: dispatch to the real object
    def __init__(self, impl): self.impl = impl
    def handle(self, payload: bytes) -> bytes:
        req = json.loads(payload)
        try: res = {"result": getattr(self.impl, req["method"])(*req["args"])}
        except Exception as e: res = {"error": f"{type(e).__name__}: {e}"}
        return json.dumps(res).encode()

class InProcessTransport(Transport):                         # swap for HTTP/gRPC/TCP without touching callers
    def __init__(self, skeleton): self.skel = skeleton
    def send(self, payload): return self.skel.handle(payload)

class RpcStub:                                               # client side: looks like the local object
    def __init__(self, transport: Transport): self._t = transport
    def __getattr__(self, method):
        def call(*args):
            raw = self._t.send(json.dumps({"method": method, "args": list(args)}).encode())
            res = json.loads(raw)
            if "error" in res: raise RuntimeError(res["error"])
            return res["result"]
        return call

class Calculator:
    def add(self, a, b): return a + b
    def div(self, a, b): return a / b

if __name__ == "__main__":
    calc = RpcStub(InProcessTransport(Skeleton(Calculator())))
    print(calc.add(2, 3))
    try: calc.div(1, 0)
    except RuntimeError as e: print("remote error:", e)
```

---

## 14. Performance Antipatterns

HLD: [data & I/O antipatterns](../../HLD/08-performance-antipatterns/01-data-and-io-antipatterns.md), [compute & resource antipatterns](../../HLD/08-performance-antipatterns/02-compute-and-resource-antipatterns.md).

| Roadmap node | LLD angle (the code smell and the fix) | Primary pattern(s) | LLD interview problem(s) | One-line interview question |
|---|---|---|---|---|
| Performance Antipatterns | Spot them in a class design review: per-request object creation, N+1, sync calls in loops | Refactoring toward Flyweight/Pool/Batching | [12 Hash Map](../06-lld-problems/12-hash-map.md), [13 LRU Cache](../06-lld-problems/13-lru-cache.md) | "Review this class: what will hurt at 10k RPS?" |
| Busy Database | Business logic/aggregations pushed into DB; fix with caching, read replicas, precomputation | Proxy (cache), CQRS read model | [08 Stack Overflow](../06-lld-problems/08-stack-overflow.md) (vote/score), [16 Library](../06-lld-problems/16-library-management.md) | "Your leaderboard query scans the table per request: redesign." |
| Busy Frontend | CPU-heavy work on request threads; move to background workers | Command + task queue, Producer-Consumer | [36 Job Scheduler](../06-lld-problems/36-job-scheduler.md), [24 Notification System](../06-lld-problems/24-notification-system.md) | "PDF generation blocks the API thread: restructure." |
| Chatty I/O | Many small remote calls; fix with batching, Facade/aggregate APIs | [Facade](../03-structural-patterns/05-facade.md), Proxy (batching), Composite command | [29 Shopping Cart](../06-lld-problems/29-online-shopping-cart.md), [05 Logging Framework](../06-lld-problems/05-logging-framework.md) | "One DB call per cart item: how do you batch without changing callers?" |
| Retry Storm | Unbounded/immediate retries amplify outages; fix with capped exponential backoff + jitter, budgets, circuit breaker | Decorator (retry), State (breaker), Strategy (backoff) | [24 Notification System](../06-lld-problems/24-notification-system.md), [36 Job Scheduler](../06-lld-problems/36-job-scheduler.md) | "Implement retries that cannot take the dependency down." |
| No Caching | Repeated expensive reads; add caching decorator with TTL/invalidation | Proxy/Decorator, Flyweight | [13 LRU Cache](../06-lld-problems/13-lru-cache.md), [29 Shopping Cart](../06-lld-problems/29-online-shopping-cart.md) | "Where would you cache in this design and how do you invalidate?" |
| Improper Instantiation | Creating clients/connections/regex per request; fix with Singleton/DI-scoped instance or pool | [Singleton](../02-creational-patterns/01-singleton.md), [Object Pool](../02-creational-patterns/06-object-pool-and-dependency-injection.md), Flyweight | [05 Logging Framework](../06-lld-problems/05-logging-framework.md), [01 Parking Lot](../06-lld-problems/01-parking-lot.md) | "`new HttpClient()` per call: what's wrong and what do you do instead?" |
| Monolithic Persistence | One store for all access patterns; split by workload (OLTP vs analytics vs cache vs search) | Repository per aggregate, CQRS, Federation | [32 Social Network](../06-lld-problems/32-social-network.md), [31 Music Streaming](../06-lld-problems/31-music-streaming.md) | "Which data in this design deserves a different store?" |
| Noisy Neighbor | One tenant/workload starves others; fix with quotas, per-tenant pools, bulkheads, rate limits | Bulkhead, Strategy (quota), [Proxy](../03-structural-patterns/07-proxy.md) | [18 Rate Limiter](../06-lld-problems/18-rate-limiter.md), [36 Job Scheduler](../06-lld-problems/36-job-scheduler.md) | "One customer's jobs fill the queue: ensure fairness." |
| Synchronous I/O | Blocking calls on hot path; use async/non-blocking, futures, queues | Future, Observer, Command | [24 Notification System](../06-lld-problems/24-notification-system.md), [05 Logging Framework](../06-lld-problems/05-logging-framework.md) | "Make the logging call not block the request thread." |
| Extraneous Fetching | Fetching more than needed (`SELECT *`, whole aggregates); use projections, pagination, lazy loading | Proxy (lazy loading), Iterator (paging), Builder (projection) | [16 Library](../06-lld-problems/16-library-management.md), [32 Social Network](../06-lld-problems/32-social-network.md) | "Feed API returns whole user objects: what do you change?" |

**Mini-design: retry decorator with capped exponential backoff and full jitter**

```python
import random, functools

def retry(max_attempts=4, base=0.1, cap=2.0, retry_on=(ConnectionError,), sleep=lambda s: None, rng=random.Random(0)):
    def deco(fn):
        @functools.wraps(fn)
        def wrapper(*a, **kw):
            for attempt in range(1, max_attempts + 1):
                try: return fn(*a, **kw)
                except retry_on as e:
                    if attempt == max_attempts: raise
                    delay = rng.uniform(0, min(cap, base * 2 ** attempt))   # full jitter: decorrelates clients
                    print(f"  attempt {attempt} failed ({e}); sleeping {delay:.2f}s"); sleep(delay)
        return wrapper
    return deco

calls = {"n": 0}

@retry(max_attempts=4)
def flaky():
    calls["n"] += 1
    if calls["n"] < 3: raise ConnectionError("upstream down")
    return "ok"

if __name__ == "__main__":
    print(flaky(), "after", calls["n"], "calls")
```

---

## 15. Monitoring

HLD: [health, availability & performance monitoring](../../HLD/09-monitoring/01-health-availability-performance-monitoring.md), [security & usage monitoring](../../HLD/09-monitoring/02-security-and-usage-monitoring.md), [instrumentation, visualization & alerts](../../HLD/09-monitoring/03-instrumentation-visualization-alerts.md). Case study: [26 Metrics, Logging & Monitoring](../../HLD/13-case-studies/26-metrics-logging-monitoring-system.md).

| Roadmap node | LLD angle | Primary pattern(s) | LLD interview problem(s) | One-line interview question |
|---|---|---|---|---|
| Monitoring | Cross-cutting concern: metrics registry + log/trace hooks injected, never hard-wired | Observer, Decorator, AOP/interceptors, Singleton (registry) | [05 Logging Framework](../06-lld-problems/05-logging-framework.md) | "Add metrics to every service method without touching each one." |
| Health Monitoring | `HealthCheck` interface (liveness/readiness), aggregate status, dependency checks with timeouts | Composite (aggregate), Strategy, Null Object | [15 Elevator](../06-lld-problems/15-elevator-system.md), [36 Job Scheduler](../06-lld-problems/36-job-scheduler.md) | "Design `/health` for a service with DB, cache and queue dependencies." |
| Availability Monitoring | Probe scheduler, success-rate computation over sliding windows, SLO tracker | Observer, Scheduler, Strategy (window) | [18 Rate Limiter](../06-lld-problems/18-rate-limiter.md) (sliding window), [36 Job Scheduler](../06-lld-problems/36-job-scheduler.md) | "Compute availability of the last 5 minutes efficiently." |
| Performance Monitoring | Timers/histograms around calls (decorator), percentile calculation, sampling | Decorator, Proxy, Observer | [13 LRU Cache](../06-lld-problems/13-lru-cache.md) (hit ratio), [05 Logging Framework](../06-lld-problems/05-logging-framework.md) | "Record p99 latency per endpoint with bounded memory." |
| Security Monitoring | Audit trail of sensitive actions, anomaly rules (failed logins), alert hooks | Observer, [Chain of Responsibility](../04-behavioral-patterns/10-chain-of-responsibility.md), Command log | [14 ATM](../06-lld-problems/14-atm.md), [22 Digital Wallet](../06-lld-problems/22-digital-wallet.md) | "Lock the card after 3 failed PINs and notify the owner." |
| Usage Monitoring | Counters per tenant/feature/API key; quotas and billing metering | Observer, Strategy (quota), Flyweight | [18 Rate Limiter](../06-lld-problems/18-rate-limiter.md), [31 Music Streaming](../06-lld-problems/31-music-streaming.md) | "Track API usage per customer and enforce plan limits." |
| Instrumentation | `Counter/Gauge/Histogram/Timer` types, labels, registry; logging with correlation ids | Builder, Singleton/DI registry, Decorator | [05 Logging Framework](../06-lld-problems/05-logging-framework.md) | "Design a tiny metrics library (counter, gauge, histogram)." |
| Visualization & Alerts | Alert rules (threshold, duration, severity), notification channels, dedup/silence | [Observer](../04-behavioral-patterns/02-observer.md), Strategy, Chain (escalation), State (firing/resolved) | [24 Notification System](../06-lld-problems/24-notification-system.md), [11 Call Center](../06-lld-problems/11-call-center.md) (escalation) | "Fire an alert when error rate > 5% for 3 minutes; avoid flapping." |

**Mini-design: metrics registry as an Observable with alert-rule Observers**

```python
from abc import ABC, abstractmethod

class MetricListener(ABC):
    @abstractmethod
    def on_metric(self, name: str, value: float) -> None: ...

class Metrics:                                       # subject
    def __init__(self): self.counters, self.listeners = {}, []
    def subscribe(self, l: MetricListener): self.listeners.append(l)
    def inc(self, name, n=1):
        self.counters[name] = self.counters.get(name, 0) + n
        for l in list(self.listeners): l.on_metric(name, self.counters[name])

class ThresholdAlert(MetricListener):                # observer with hysteresis (no flapping)
    def __init__(self, metric, limit, notify):
        self.metric, self.limit, self.notify, self.firing = metric, limit, notify, False
    def on_metric(self, name, value):
        if name != self.metric: return
        if value > self.limit and not self.firing: self.firing = True; self.notify(f"FIRING {name}={value}")

if __name__ == "__main__":
    m, sent = Metrics(), []
    m.subscribe(ThresholdAlert("errors", 2, sent.append))
    for _ in range(5): m.inc("errors")
    print(sent)                                      # one alert, not three
```

**Mini-design: health-check aggregator (liveness vs readiness, critical vs optional)**

```python
from abc import ABC, abstractmethod

class HealthCheck(ABC):
    critical = True
    name = "check"
    @abstractmethod
    def check(self) -> bool: ...

class DbCheck(HealthCheck):
    name = "db"
    def __init__(self, up=True): self.up = up
    def check(self): return self.up

class CacheCheck(HealthCheck):
    name, critical = "cache", False                   # degrade, don't fail, if the cache is down
    def __init__(self, up=True): self.up = up
    def check(self): return self.up

class HealthEndpoint:
    def __init__(self, checks): self.checks = checks
    def status(self):
        results = {}
        for c in self.checks:
            try: results[c.name] = c.check()
            except Exception: results[c.name] = False
        if any(not ok for c, ok in zip(self.checks, results.values()) if c.critical): overall = "DOWN"
        elif not all(results.values()): overall = "DEGRADED"
        else: overall = "UP"
        return overall, results

if __name__ == "__main__":
    print(HealthEndpoint([DbCheck(), CacheCheck()]).status())
    print(HealthEndpoint([DbCheck(), CacheCheck(up=False)]).status())
    print(HealthEndpoint([DbCheck(up=False), CacheCheck()]).status())
```

---

## 16. Cloud Design Patterns: Design & Implementation

HLD: [design & implementation patterns](../../HLD/10-cloud-design-patterns/01-design-and-implementation-patterns.md). The roadmap note says these patterns are "of varying importance: get an overview of each", and in LLD terms most of them are *named, well-known compositions of the GoF patterns you already know*.

| Roadmap node | LLD angle | Primary pattern(s) | LLD interview problem(s) | One-line interview question |
|---|---|---|---|---|
| Cloud Design Patterns | Architecture-level patterns that decompose into classic OO patterns | See rows below | n/a, use as vocabulary in [HLD→LLD bridge](02-hld-to-lld-bridge.md) | "Name the GoF pattern hiding inside each cloud pattern." |
| Design & Implementation | Structure of components and their cross-cutting concerns | Proxy, Facade, Adapter, Decorator | see rows | "Which cross-cutting concerns would you extract from this service?" |
| Ambassador | Out-of-process helper acting as the client's proxy to a remote service (retry, TLS, logging) | [Proxy](../03-structural-patterns/07-proxy.md), [Decorator](../03-structural-patterns/04-decorator.md) | [24 Notification System](../06-lld-problems/24-notification-system.md) (provider calls) | "Add retries/metrics to every outbound call without touching callers." |
| Anti-Corruption Layer | Translate between legacy/third-party model and your domain model at the boundary | [Adapter](../03-structural-patterns/01-adapter.md), [Facade](../03-structural-patterns/05-facade.md) | [22 Digital Wallet](../06-lld-problems/22-digital-wallet.md) (payment gateway), [24 Notification System](../06-lld-problems/24-notification-system.md) | "Integrate a vendor's awkward API without leaking its types." |
| Backends for Frontend | One facade/API per client type (mobile, web) tailoring payloads | [Facade](../03-structural-patterns/05-facade.md), Adapter, Builder (response shape) | [28 Food Delivery](../06-lld-problems/28-food-delivery.md), [29 Shopping Cart](../06-lld-problems/29-online-shopping-cart.md) | "Mobile needs a slimmer order payload than web: where does that code go?" |
| Compute Resource Consolidation | Host several tasks in one process/pool; shared executor with isolation | [Object Pool](../02-creational-patterns/06-object-pool-and-dependency-injection.md), Bulkhead, Strategy | [36 Job Scheduler](../06-lld-problems/36-job-scheduler.md) | "Run many small job types in one worker pool without starving each other." |
| External Config Store | `ConfigProvider` interface, typed settings, change notifications, caching | Observer, Singleton/DI, Proxy (cache) | [05 Logging Framework](../06-lld-problems/05-logging-framework.md) (dynamic log level), [18 Rate Limiter](../06-lld-problems/18-rate-limiter.md) (dynamic limits) | "Change log levels at runtime without redeploying." |
| Gateway Aggregation | One request fans out to several services; merge responses | [Facade](../03-structural-patterns/05-facade.md), Mediator, Futures | [29 Shopping Cart](../06-lld-problems/29-online-shopping-cart.md), [28 Food Delivery](../06-lld-problems/28-food-delivery.md) | "Order page needs user, items and delivery status: orchestrate the calls." |
| Gateway Offloading | Cross-cutting features (auth, TLS, rate limit, logging) done once at the edge | [Chain of Responsibility](../04-behavioral-patterns/10-chain-of-responsibility.md), Decorator | [18 Rate Limiter](../06-lld-problems/18-rate-limiter.md), [05 Logging Framework](../06-lld-problems/05-logging-framework.md) | "Model the filter chain of an API gateway." |
| Gateway Routing | Rule table maps path/host/header → backend service | Strategy, CoR, Interpreter (rules) | [18 Rate Limiter](../06-lld-problems/18-rate-limiter.md), [17 Pub/Sub](../06-lld-problems/17-pub-sub-system.md) (topic routing) | "Add a route without redeploying the gateway." |
| Leader Election | `LeaderElector` interface over a lease/lock store; fencing tokens; callbacks on role change | State, Observer, Strategy (backend: ZooKeeper/etcd/DB) | [36 Job Scheduler](../06-lld-problems/36-job-scheduler.md) (only one scheduler fires cron jobs) | "Ensure exactly one instance runs the daily job." |
| Pipes & Filters | Chain of single-purpose stages over a stream; each stage independently testable/reorderable | [Chain of Responsibility](../04-behavioral-patterns/10-chain-of-responsibility.md) (pipeline flavour), Decorator, generators | [05 Logging Framework](../06-lld-problems/05-logging-framework.md), [24 Notification System](../06-lld-problems/24-notification-system.md) | "Process a log line: parse → filter → enrich → write." |
| Sidecar | Helper process co-located with the app, sharing lifecycle (proxy, config, logging agent) | Proxy, Decorator, Adapter | [05 Logging Framework](../06-lld-problems/05-logging-framework.md), [24 Notification System](../06-lld-problems/24-notification-system.md) | "Add TLS/metrics/retries to a legacy service without changing its code." |
| Strangler Fig | Route by feature to legacy or new implementation, migrate incrementally | [Proxy](../03-structural-patterns/07-proxy.md) (router), Facade, Strategy | [29 Shopping Cart](../06-lld-problems/29-online-shopping-cart.md), [28 Food Delivery](../06-lld-problems/28-food-delivery.md) | "Replace the legacy pricing module gradually and roll back instantly." |
| Static Content Hosting | Serve immutable assets from cheap storage/CDN, not app servers | Proxy, Flyweight | [31 Music Streaming](../06-lld-problems/31-music-streaming.md) (media), [34 In-Memory FS](../06-lld-problems/34-in-memory-file-system.md) | "Where are media bytes stored vs metadata in your design?" |

**Mini-design: API gateway as a chain (offloading → routing) plus aggregation**

```python
from abc import ABC, abstractmethod

class Handler(ABC):
    def __init__(self): self.next = None
    def then(self, nxt): self.next = nxt; return nxt           # fluent chain building
    def forward(self, req): return self.next.handle(req)
    @abstractmethod
    def handle(self, req: dict): ...

class Authenticate(Handler):                                   # gateway offloading: auth once at the edge
    def __init__(self, tokens): super().__init__(); self.tokens = tokens
    def handle(self, req):
        user = self.tokens.get(req.get("token"))
        return (401, "unauthorized") if not user else self.forward({**req, "user": user})

class Throttle(Handler):
    def __init__(self, limit): super().__init__(); self.limit, self.count = limit, {}
    def handle(self, req):
        n = self.count[req["user"]] = self.count.get(req["user"], 0) + 1
        return (429, "slow down") if n > self.limit else self.forward(req)

class Router(Handler):                                         # gateway routing: prefix -> backend
    def __init__(self, routes): super().__init__(); self.routes = routes
    def handle(self, req):
        for prefix, svc in self.routes.items():
            if req["path"].startswith(prefix): return 200, svc(req)
        return 404, "no route"

def aggregate(req, calls):                                     # gateway aggregation: fan-out and merge
    return {name: fn(req) for name, fn in calls.items()}

if __name__ == "__main__":
    gw = Authenticate({"t1": "ann"}); gw.then(Throttle(2)).then(Router({
        "/orders": lambda r: f"orders of {r['user']}",
        "/page": lambda r: aggregate(r, {"user": lambda q: q["user"], "cart": lambda q: ["pen"]})}))
    print(gw.handle({"token": "bad", "path": "/orders"}))
    print([gw.handle({"token": "t1", "path": "/orders"})[0] for _ in range(3)])
    print(gw.handle({"token": "t1", "path": "/nope"})[0])
```

**Mini-design: ambassador / sidecar: add retries and metrics around a remote client, transparently**

```python
from abc import ABC, abstractmethod

class InventoryClient(ABC):
    @abstractmethod
    def stock(self, sku: str) -> int: ...

class RemoteInventory(InventoryClient):                        # unreliable remote dependency
    def __init__(self): self.calls = 0
    def stock(self, sku):
        self.calls += 1
        if self.calls % 3 != 0: raise ConnectionError("timeout")
        return 42

class Ambassador(InventoryClient):                             # same interface => callers unchanged
    def __init__(self, target: InventoryClient, retries=3):
        self.target, self.retries, self.metrics = target, retries, {"ok": 0, "retry": 0, "fail": 0}
    def stock(self, sku):
        for attempt in range(self.retries):
            try:
                v = self.target.stock(sku); self.metrics["ok"] += 1; return v
            except ConnectionError:
                self.metrics["retry"] += 1
        self.metrics["fail"] += 1; raise ConnectionError("gave up")

if __name__ == "__main__":
    client = Ambassador(RemoteInventory())
    print(client.stock("sku-1"), client.metrics)
```

**Mini-design: leader election with leases and fencing tokens**

```python
from abc import ABC, abstractmethod

class LeaseStore:                                              # in production: etcd/ZooKeeper/DB row with TTL
    def __init__(self, ttl=10, clock=lambda: 0):
        self.ttl, self.clock, self.holder, self.expires, self.token = ttl, clock, None, 0, 0
    def try_acquire(self, node):
        now = self.clock()
        if self.holder == node or self.holder is None or self.expires <= now:
            if self.holder != node: self.token += 1            # new leader => new fencing token
            self.holder, self.expires = node, now + self.ttl
            return self.token
        return None

class LeaderElector(ABC):
    @abstractmethod
    def tick(self) -> bool: ...                                # call periodically; True if leader now

class LeaseElector(LeaderElector):
    def __init__(self, node, store, on_change=lambda leader: None):
        self.node, self.store, self.on_change, self.token = node, store, on_change, None
    def tick(self):
        tok = self.store.try_acquire(self.node)
        was, self.token = self.token is not None, tok
        if was != (tok is not None): self.on_change(tok is not None)
        return tok is not None

class Resource:                                                # rejects stale leaders via fencing token
    def __init__(self): self.max_token = 0
    def write(self, token): 
        if token < self.max_token: return False
        self.max_token = token; return True

if __name__ == "__main__":
    t = [0]; store, res = LeaseStore(ttl=10, clock=lambda: t[0]), Resource()
    a, b = LeaseElector("A", store), LeaseElector("B", store, lambda l: print("B leader:", l))
    print("A", a.tick(), "B", b.tick()); a_tok = a.token
    t[0] = 15                                                  # A paused (GC/partition) and its lease expired
    print("B", b.tick(), "A tick", a.tick())
    print("B write:", res.write(b.token) if b.token else None, "| stale A write:", res.write(a_tok))
```

**Mini-design: pipes & filters (lazy pipeline of independent stages)**

```python
def parse(lines):
    for l in lines: yield l.strip().split(",")

def only_errors(rows):
    for r in rows:
        if r[1] == "ERROR": yield r

def enrich(rows, service="api"):
    for ts, lvl, msg in rows: yield {"ts": ts, "level": lvl, "msg": msg, "service": service}

def pipeline(source, *stages):
    for stage in stages: source = stage(source)
    return source

if __name__ == "__main__":
    logs = ["1,INFO,ok", "2,ERROR,db down", " 3,ERROR,timeout "]
    print(list(pipeline(logs, parse, only_errors, enrich)))
```

**Mini-design: strangler fig router (percentage rollout per route)**

```python
import hashlib

class StranglerRouter:
    def __init__(self, legacy, modern, rollout: dict[str, int]):   # prefix -> % of users on new code
        self.legacy, self.modern, self.rollout = legacy, modern, rollout
    def handle(self, path: str, user_id: str):
        for prefix, pct in self.rollout.items():
            bucket = int(hashlib.md5(user_id.encode()).hexdigest(), 16) % 100   # sticky per user
            if path.startswith(prefix) and bucket < pct:
                return self.modern(path)
        return self.legacy(path)

if __name__ == "__main__":
    r = StranglerRouter(lambda p: "legacy", lambda p: "modern", {"/pricing": 50, "/cart": 100})
    users = [f"u{i}" for i in range(1000)]
    new = sum(r.handle("/pricing", u) == "modern" for u in users)
    print(f"/pricing on new code: {new/10:.0f}% | /cart:", r.handle("/cart", "u1"), "| /other:", r.handle("/other", "u1"))
```

**Mini-design: external config store with change watchers**

```python
class ConfigStore:
    def __init__(self, initial=None): self._d, self._watchers = dict(initial or {}), {}
    def get(self, key, default=None): return self._d.get(key, default)
    def watch(self, key, callback): self._watchers.setdefault(key, []).append(callback)
    def set(self, key, value):
        old, self._d[key] = self._d.get(key), value
        if old != value:
            for cb in self._watchers.get(key, []): cb(old, value)    # Observer

if __name__ == "__main__":
    cfg = ConfigStore({"log.level": "INFO"})
    cfg.watch("log.level", lambda old, new: print(f"logger level {old} -> {new}"))
    cfg.set("log.level", "DEBUG"); cfg.set("log.level", "DEBUG")     # second set: no notification
```

---

## 17. Cloud Design Patterns: Data Management

HLD: [data management patterns](../../HLD/10-cloud-design-patterns/02-data-management-patterns.md), [event streaming](../../HLD/07-asynchronism/05-kafka-and-event-streaming.md). Related: [distributed transactions](../../HLD/12-distributed-systems-advanced/02-distributed-transactions-saga-2pc.md).

| Roadmap node | LLD angle | Primary pattern(s) | LLD interview problem(s) | One-line interview question |
|---|---|---|---|---|
| Data Management | Persistence/read-model design behind domain interfaces | Repository, CQRS, Observer | [22 Digital Wallet](../06-lld-problems/22-digital-wallet.md), [32 Social Network](../06-lld-problems/32-social-network.md) | "Separate the write model from the read model: how?" |
| Cache-Aside | See [§11](#11-caching) | Proxy/Decorator | [13 LRU Cache](../06-lld-problems/13-lru-cache.md) | "Write the cache-aside `get`." |
| CQRS | Command side (validated mutations) and query side (denormalised read models) with separate interfaces | [Command](../04-behavioral-patterns/04-command.md), Observer (projections), Facade | [08 Stack Overflow](../06-lld-problems/08-stack-overflow.md), [22 Digital Wallet](../06-lld-problems/22-digital-wallet.md), [32 Social Network](../06-lld-problems/32-social-network.md) | "Why separate the models and what is the cost?" (eventual consistency, two models) |
| Event Sourcing | State = fold(events); append-only store with optimistic concurrency; replay & snapshots | [Command](../04-behavioral-patterns/04-command.md), [Memento](../04-behavioral-patterns/09-memento.md) (snapshots), Observer | [22 Digital Wallet](../06-lld-problems/22-digital-wallet.md) (ledger), [35 Text Editor](../06-lld-problems/35-text-editor-undo-redo.md) (op log), [30 Stock Brokerage](../06-lld-problems/30-stock-brokerage.md) (order events) | "Design an account whose balance is derived from events." |
| Index Table | Secondary index structure over a store keyed differently (hash/sorted/inverted) | Repository, Observer (keep index updated), Iterator | [16 Library](../06-lld-problems/16-library-management.md), [08 Stack Overflow](../06-lld-problems/08-stack-overflow.md) (search by tag) | "Search books by author in O(1): how do you keep the index in sync?" |
| Materialized View | Precomputed read model refreshed by events/schedule (counts, feeds, leaderboards) | Observer, CQRS projection, Template Method (refresh) | [08 Stack Overflow](../06-lld-problems/08-stack-overflow.md), [32 Social Network](../06-lld-problems/32-social-network.md), [33 Cricinfo](../06-lld-problems/33-cricinfo.md) | "Keep a live scoreboard without recomputing from raw events each time." |
| Sharding | See [§10](#10-databases) | Strategy, consistent hashing | [12 Hash Map](../06-lld-problems/12-hash-map.md) | "Choose a shard key." |
| Static Content Hosting | See [§16](#16-cloud-design-patterns-design--implementation) | Proxy | [31 Music Streaming](../06-lld-problems/31-music-streaming.md) | "Where do bytes live vs metadata?" |
| Valet Key | Short-lived, scoped, signed token granting direct access to one resource | Proxy (token-checking), Factory (token issuer), Builder (claims) | [34 In-Memory FS](../06-lld-problems/34-in-memory-file-system.md) (shared links), [31 Music Streaming](../06-lld-problems/31-music-streaming.md) | "Let a client upload directly to storage without exposing credentials." (code in [§21](#21-reliability-patterns-security)) |

**Mini-design: CQRS + event sourcing (event store, aggregate, projection)**

```python
from dataclasses import dataclass

@dataclass(frozen=True)
class Deposited: amount: int
@dataclass(frozen=True)
class Withdrawn: amount: int

class ConcurrencyError(Exception): pass

class EventStore:
    def __init__(self): self.streams, self.subscribers = {}, []
    def append(self, stream, events, expected_version):
        cur = self.streams.setdefault(stream, [])
        if len(cur) != expected_version: raise ConcurrencyError("stream moved")   # optimistic concurrency
        cur.extend(events)
        for e in events:
            for s in self.subscribers: s(stream, e)              # feed read models
    def load(self, stream): return list(self.streams.get(stream, []))

class Account:                                                   # write model: decide + apply
    def __init__(self, history): 
        self.balance, self.version = 0, 0
        for e in history: self.apply(e)
    def apply(self, e):
        self.balance += e.amount if isinstance(e, Deposited) else -e.amount; self.version += 1
    def withdraw(self, n):                                       # command handler returns events
        if n > self.balance: raise ValueError("insufficient funds")
        return [Withdrawn(n)]

class BalanceView:                                               # read model (materialized view)
    def __init__(self): self.balances = {}
    def on_event(self, stream, e):
        self.balances[stream] = self.balances.get(stream, 0) + (e.amount if isinstance(e, Deposited) else -e.amount)

if __name__ == "__main__":
    store, view = EventStore(), BalanceView(); store.subscribers.append(view.on_event)
    store.append("acc1", [Deposited(100)], 0)
    acc = Account(store.load("acc1")); store.append("acc1", acc.withdraw(30), acc.version)
    print("rebuilt from events:", Account(store.load("acc1")).balance, "| read model:", view.balances)
    try: store.append("acc1", [Deposited(1)], 1)                 # stale writer
    except ConcurrencyError as e: print("conflict:", e)
```

---

## 18. Cloud Design Patterns: Messaging

HLD: [messaging patterns](../../HLD/10-cloud-design-patterns/03-messaging-patterns.md), [publish-subscribe](../../HLD/07-asynchronism/06-publish-subscribe.md), [message queues](../../HLD/07-asynchronism/01-message-queues.md).

| Roadmap node | LLD angle | Primary pattern(s) | LLD interview problem(s) | One-line interview question |
|---|---|---|---|---|
| Messaging | Messages as immutable value objects; broker/queue abstractions; handlers | [Command](../04-behavioral-patterns/04-command.md), Observer, [Mediator](../04-behavioral-patterns/08-mediator.md) | [17 Pub/Sub](../06-lld-problems/17-pub-sub-system.md), [24 Notification System](../06-lld-problems/24-notification-system.md) | "Define the `Message`, `Publisher`, `Subscriber` and `Broker` types." |
| Async Request Reply | `202 Accepted` + status resource; job state machine (accepted → running → done/failed); correlation id | [State](../04-behavioral-patterns/05-state.md), Command, Future | [36 Job Scheduler](../06-lld-problems/36-job-scheduler.md), [28 Food Delivery](../06-lld-problems/28-food-delivery.md) (order status) | "Report progress and result of a long task over HTTP." |
| Claim Check | Store the large payload in a blob store, pass a token through the queue | Proxy (lazy fetch), Factory | [05 Logging Framework](../06-lld-problems/05-logging-framework.md), [24 Notification System](../06-lld-problems/24-notification-system.md) (attachments) | "Messages are limited to 256 KB; the payload is 10 MB: design it." |
| Choreography | Services react to each other's events (no central coordinator) | Observer / Pub-Sub | [28 Food Delivery](../06-lld-problems/28-food-delivery.md), [26 Movie Booking](../06-lld-problems/26-movie-ticket-booking.md) (payment → ticket) | "Order placed → payment → inventory → shipping, with no orchestrator." |
| Competing Consumers | Multiple workers pull from one queue; idempotent handlers; ack semantics | Producer-Consumer, Object Pool (workers) | [36 Job Scheduler](../06-lld-problems/36-job-scheduler.md), [24 Notification System](../06-lld-problems/24-notification-system.md) | "Scale consumers horizontally without double-processing." |
| Pipes and Filters | See [§16](#16-cloud-design-patterns-design--implementation) | CoR, Decorator | [05 Logging Framework](../06-lld-problems/05-logging-framework.md) | "Build the processing pipeline." |
| Priority Queue | Heap with FIFO tie-break; priority aging to avoid starvation; separate queues per class | Strategy, Command | [36 Job Scheduler](../06-lld-problems/36-job-scheduler.md), [11 Call Center](../06-lld-problems/11-call-center.md), [15 Elevator](../06-lld-problems/15-elevator-system.md) | "Premium jobs first, but never starve free-tier ones." |
| Queue-Based Load Leveling | Buffer between bursty producers and a rate-limited consumer | Producer-Consumer, Bounded queue | [05 Logging Framework](../06-lld-problems/05-logging-framework.md), [24 Notification System](../06-lld-problems/24-notification-system.md) | "Flash-sale traffic spikes: how does the queue protect the DB?" |
| Scheduling Agent Supervisor | Scheduler dispatches steps, agents execute, supervisor detects stuck/failed steps and retries/compensates | State, Observer, Command | [36 Job Scheduler](../06-lld-problems/36-job-scheduler.md) | "A worker dies mid-job: who notices and what happens?" |
| Sequential Convoy | Preserve order per key (session/entity) while processing different keys in parallel | Strategy (partitioner), Producer-Consumer, Actor | [17 Pub/Sub](../06-lld-problems/17-pub-sub-system.md), [26 Movie Booking](../06-lld-problems/26-movie-ticket-booking.md) (per-show ordering) | "Process messages in order per user but in parallel across users." |
| Publisher/Subscriber | `Broker.subscribe(topic)`, `publish(topic, msg)`; fan-out, filtering, isolation of slow/failing subscribers | **Observer**, Mediator | [17 Pub/Sub](../06-lld-problems/17-pub-sub-system.md), [24 Notification System](../06-lld-problems/24-notification-system.md), [33 Cricinfo](../06-lld-problems/33-cricinfo.md) | "Design an in-memory pub/sub: what happens when a subscriber is slow?" |

**Mini-design: publish/subscribe broker with failure isolation**

```python
from collections import defaultdict

class Broker:
    def __init__(self): self.subs = defaultdict(list); self.errors = []
    def subscribe(self, topic, handler):
        self.subs[topic].append(handler)
        return lambda: self.subs[topic].remove(handler)                  # unsubscribe handle
    def publish(self, topic, msg) -> int:
        delivered = 0
        for h in list(self.subs[topic]):                                 # snapshot
            try: h(msg); delivered += 1
            except Exception as e: self.errors.append((topic, repr(e)))  # isolate failures (or DLQ)
        return delivered

if __name__ == "__main__":
    b, got = Broker(), []
    unsub = b.subscribe("orders", got.append)
    b.subscribe("orders", lambda m: 1 / 0)
    print("delivered:", b.publish("orders", "o1"), "| errors:", b.errors)
    unsub(); b.publish("orders", "o2"); print(got)
```

**Mini-design: async request-reply (job state machine with status endpoint)**

```python
import itertools
from enum import Enum

class Status(Enum):
    ACCEPTED = "accepted"; RUNNING = "running"; SUCCEEDED = "succeeded"; FAILED = "failed"

LEGAL = {Status.ACCEPTED: {Status.RUNNING}, Status.RUNNING: {Status.SUCCEEDED, Status.FAILED}}

class Job:
    def __init__(self, jid, fn): self.id, self.fn, self.status, self.result = jid, fn, Status.ACCEPTED, None
    def move(self, to):
        if to not in LEGAL.get(self.status, set()): raise ValueError(f"{self.status.name}->{to.name}")
        self.status = to

class AsyncApi:
    def __init__(self): self.jobs, self._ids = {}, itertools.count(1)
    def submit(self, fn):                                   # POST /jobs -> 202 + Location
        j = Job(next(self._ids), fn); self.jobs[j.id] = j; return 202, f"/jobs/{j.id}"
    def work_once(self):                                    # background worker
        for j in self.jobs.values():
            if j.status is Status.ACCEPTED:
                j.move(Status.RUNNING)
                try: j.result = j.fn(); j.move(Status.SUCCEEDED)
                except Exception as e: j.result = str(e); j.move(Status.FAILED)
    def status(self, jid):                                  # GET /jobs/{id}
        j = self.jobs[jid]
        return (200, {"status": j.status.value, "retry_after": 1}) if j.status in (Status.ACCEPTED, Status.RUNNING) \
            else (200, {"status": j.status.value, "result": j.result})

if __name__ == "__main__":
    api = AsyncApi(); print(api.submit(lambda: "report-ready")); print(api.status(1)); api.work_once(); print(api.status(1))
```

**Mini-design: claim check (payload by reference)**

```python
import uuid

class BlobStore:
    def __init__(self): self.blobs = {}
    def put(self, data: bytes) -> str: k = uuid.uuid4().hex; self.blobs[k] = data; return k
    def get(self, k): return self.blobs[k]

class ClaimCheckBus:
    def __init__(self, store, limit=1024): self.store, self.limit, self.queue = store, limit, []
    def send(self, payload: bytes):
        msg = {"inline": payload} if len(payload) <= self.limit else {"claim": self.store.put(payload)}
        self.queue.append(msg)
    def receive(self):
        msg = self.queue.pop(0)
        return msg["inline"] if "inline" in msg else self.store.get(msg["claim"])   # redeem the claim check

if __name__ == "__main__":
    bus = ClaimCheckBus(BlobStore(), limit=10)
    bus.send(b"tiny"); bus.send(b"x" * 5000)
    print([e for e in bus.queue][0], "|", list(bus.queue[1]), "| redeemed sizes:", len(bus.receive()), len(bus.receive()))
```

**Mini-design: sequential convoy (ordered per key, parallel across keys) and queue-based load leveling**

```python
import collections, zlib

class ConvoyProcessor:
    """Messages with the same key always land in the same lane => processed in order;
    lanes are independent => run in parallel (one worker thread per lane in production)."""
    def __init__(self, lanes=3): self.lanes = [collections.deque() for _ in range(lanes)]
    def submit(self, key, msg): self.lanes[zlib.crc32(key.encode()) % len(self.lanes)].append((key, msg))
    def drain_lane(self, i):
        out = []
        while self.lanes[i]: out.append(self.lanes[i].popleft())
        return out

class LoadLeveler:                                       # consumer capacity is fixed; the queue absorbs the burst
    def __init__(self, per_tick): self.q, self.per_tick = collections.deque(), per_tick
    def enqueue(self, items): self.q.extend(items)
    def tick(self): return [self.q.popleft() for _ in range(min(self.per_tick, len(self.q)))]

if __name__ == "__main__":
    c = ConvoyProcessor()
    for i in range(3): c.submit("alice", f"a{i}"); c.submit("bob", f"b{i}")
    print([(k, m) for lane in range(3) for (k, m) in c.drain_lane(lane)])
    ll = LoadLeveler(3); ll.enqueue(range(8))
    print([ll.tick() for _ in range(3)])
```

---

## 19. Reliability Patterns: Availability

HLD: [high availability patterns](../../HLD/11-reliability-resiliency-security/01-high-availability-patterns.md). The roadmap lists *Reliability Patterns* with three sub-groups: **Availability**, **Resiliency**, **Security**.

| Roadmap node | LLD angle | Primary pattern(s) | LLD interview problem(s) | One-line interview question |
|---|---|---|---|---|
| Reliability Patterns | Defensive wrappers around every unreliable call: timeout, retry, breaker, bulkhead, fallback | Decorator, Proxy, State | [24 Notification System](../06-lld-problems/24-notification-system.md), [22 Digital Wallet](../06-lld-problems/22-digital-wallet.md) | "How do you compose resilience policies around one client?" |
| Availability | Redundancy and health-driven routing in code | Strategy, State, Observer | [15 Elevator](../06-lld-problems/15-elevator-system.md), [11 Call Center](../06-lld-problems/11-call-center.md) | "What is your fallback when the primary component is unavailable?" |
| High Availability | Stateless replicas + failover + health checks; no single point of failure in the object model | Proxy, Strategy | [15 Elevator](../06-lld-problems/15-elevator-system.md) (multi-car), [36 Job Scheduler](../06-lld-problems/36-job-scheduler.md) (multiple workers) | "Where is the single point of failure in your class diagram?" |
| Deployment Stamps | Self-contained unit (compute + data) replicated per tenant group/region; a router maps tenant → stamp | Strategy (tenant routing), Factory (stamp provisioning), consistent hashing | [27 Ride Sharing](../06-lld-problems/27-ride-sharing.md) (city-level cells), [20 Hotel](../06-lld-problems/20-hotel-management.md) | "Route a tenant's requests to its stamp and add a new stamp without moving others." |
| Geodes | Any region can serve any request; data replicated globally; geo-routing | Proxy/Router, Strategy | [32 Social Network](../06-lld-problems/32-social-network.md), [31 Music Streaming](../06-lld-problems/31-music-streaming.md) | "Which operations in your design tolerate multi-region writes?" |
| Health Endpoint Monitoring | `/health` endpoint probed by LB/orchestrator; deep vs shallow checks | Composite (aggregate), Strategy; see [§15 snippet](#15-monitoring) | [36 Job Scheduler](../06-lld-problems/36-job-scheduler.md), [15 Elevator](../06-lld-problems/15-elevator-system.md) | "Liveness vs readiness: what does each check?" |
| Queue-Based Load Leveling | See [§18](#18-cloud-design-patterns-messaging) | Producer-Consumer | [24 Notification System](../06-lld-problems/24-notification-system.md) | "Absorb spikes with a queue." |
| Throttling | Limit consumption per client/tenant/system: token bucket, sliding window, priority shedding | **Strategy**, Decorator, Proxy | [18 Rate Limiter](../06-lld-problems/18-rate-limiter.md) | "Implement a rate limiter with two algorithms behind one interface." |

**Mini-design: throttling: `RateLimiter` Strategy with token bucket and sliding-window log**

```python
from abc import ABC, abstractmethod
from collections import deque

class RateLimiter(ABC):
    @abstractmethod
    def allow(self, key: str) -> bool: ...

class TokenBucket(RateLimiter):
    def __init__(self, rate, burst, clock):
        self.rate, self.burst, self.clock, self.state = rate, burst, clock, {}   # key -> (tokens, last)
    def allow(self, key):
        now = self.clock(); tokens, last = self.state.get(key, (self.burst, now))
        tokens = min(self.burst, tokens + (now - last) * self.rate)
        ok = tokens >= 1; self.state[key] = (tokens - 1 if ok else tokens, now); return ok

class SlidingWindowLog(RateLimiter):
    def __init__(self, limit, window, clock): self.limit, self.window, self.clock, self.log = limit, window, clock, {}
    def allow(self, key):
        now, q = self.clock(), self.log.setdefault(key, deque())
        while q and q[0] <= now - self.window: q.popleft()
        if len(q) < self.limit: q.append(now); return True
        return False

if __name__ == "__main__":
    t = [0.0]; clock = lambda: t[0]
    for rl in (TokenBucket(rate=1, burst=2, clock=clock), SlidingWindowLog(limit=2, window=1, clock=clock)):
        t[0] = 0; a = [rl.allow("u") for _ in range(3)]; t[0] = 1.0; b = rl.allow("u")
        print(type(rl).__name__, a, "after 1s:", b)
```

---

## 20. Reliability Patterns: Resiliency

HLD: [resiliency patterns](../../HLD/11-reliability-resiliency-security/02-resiliency-patterns.md), [distributed transactions & saga](../../HLD/12-distributed-systems-advanced/02-distributed-transactions-saga-2pc.md).

| Roadmap node | LLD angle | Primary pattern(s) | LLD interview problem(s) | One-line interview question |
|---|---|---|---|---|
| Resiliency | Policies composed as decorators: timeout → retry → breaker → bulkhead → fallback | Decorator, Chain | [24 Notification System](../06-lld-problems/24-notification-system.md) | "Order the resilience decorators and justify." |
| Bulkhead | Separate bounded pools/semaphores per dependency or tenant so one cannot exhaust shared resources | Object Pool, Proxy, Strategy | [36 Job Scheduler](../06-lld-problems/36-job-scheduler.md), [24 Notification System](../06-lld-problems/24-notification-system.md) (per-channel pools) | "SMS provider hangs: how do you keep email flowing?" |
| Circuit Breaker | State machine closed → open → half-open wrapping a call; failure threshold, cool-down, trial calls | **State**, Proxy/Decorator | [24 Notification System](../06-lld-problems/24-notification-system.md), [22 Digital Wallet](../06-lld-problems/22-digital-wallet.md) | "Implement a circuit breaker; what happens in half-open?" |
| Compensating Transaction | Each step has an undo action; run undos in reverse on failure (saga) | [Command](../04-behavioral-patterns/04-command.md) (execute/undo), Memento | [22 Digital Wallet](../06-lld-problems/22-digital-wallet.md), [26 Movie Booking](../06-lld-problems/26-movie-ticket-booking.md), [28 Food Delivery](../06-lld-problems/28-food-delivery.md) | "Payment succeeded but seat allocation failed: roll back." |
| Health Endpoint Monitoring | See [§19](#19-reliability-patterns-availability) | Composite | [36 Job Scheduler](../06-lld-problems/36-job-scheduler.md) | "Deep vs shallow health check?" |
| Leader Election | See [§16](#16-cloud-design-patterns-design--implementation) | State, Observer | [36 Job Scheduler](../06-lld-problems/36-job-scheduler.md) | "One leader fires the cron jobs." |
| Queue-Based Load Leveling | See [§18](#18-cloud-design-patterns-messaging) | Producer-Consumer | [24 Notification System](../06-lld-problems/24-notification-system.md) | "Buffer bursts." |
| Retry | Retry policy object (max attempts, backoff, jitter, retryable exceptions), idempotency requirement | Decorator, Strategy | [24 Notification System](../06-lld-problems/24-notification-system.md), [36 Job Scheduler](../06-lld-problems/36-job-scheduler.md) | "Which errors are retryable and what must be true of the operation?" |
| Scheduler Agent Supervisor | Coordinator + workers + supervisor that recovers stuck steps | State, Observer, Command | [36 Job Scheduler](../06-lld-problems/36-job-scheduler.md) | "Detect and recover a job stuck in RUNNING." |

**Mini-design: circuit breaker (State pattern as a small FSM)**

```python
from enum import Enum

class State(Enum): CLOSED = "closed"; OPEN = "open"; HALF_OPEN = "half-open"

class CircuitOpen(Exception): pass

class CircuitBreaker:
    def __init__(self, failure_threshold=3, recovery_timeout=30, clock=lambda: 0):
        self.threshold, self.timeout, self.clock = failure_threshold, recovery_timeout, clock
        self.state, self.failures, self.opened_at = State.CLOSED, 0, 0
    def call(self, fn, *args):
        if self.state is State.OPEN:
            if self.clock() - self.opened_at >= self.timeout: self.state = State.HALF_OPEN   # allow one trial
            else: raise CircuitOpen("failing fast")
        try:
            result = fn(*args)
        except Exception:
            self.failures += 1
            if self.state is State.HALF_OPEN or self.failures >= self.threshold:
                self.state, self.opened_at = State.OPEN, self.clock()
            raise
        self.state, self.failures = State.CLOSED, 0                                          # success closes it
        return result

if __name__ == "__main__":
    t, up = [0], [False]; cb = CircuitBreaker(2, 10, clock=lambda: t[0])
    def api():
        if not up[0]: raise ConnectionError("down")
        return "ok"
    for _ in range(3):
        try: cb.call(api)
        except Exception as e: print(type(e).__name__, cb.state.value)
    t[0] = 11; up[0] = True; print(cb.call(api), cb.state.value)
```

**Mini-design: bulkhead (isolated concurrency budget per dependency)**

```python
import threading

class BulkheadFull(Exception): pass

class Bulkhead:
    def __init__(self, name, max_concurrent):
        self.name, self._sem = name, threading.BoundedSemaphore(max_concurrent)
    def call(self, fn, *args):
        if not self._sem.acquire(blocking=False): raise BulkheadFull(self.name)    # fail fast, don't queue forever
        try: return fn(*args)
        finally: self._sem.release()

if __name__ == "__main__":
    sms, email = Bulkhead("sms", 1), Bulkhead("email", 2)
    sms._sem.acquire()                                    # simulate one hung SMS call holding the only slot
    try: sms.call(lambda: "sent")
    except BulkheadFull as e: print("sms rejected:", e)
    print("email still works:", email.call(lambda: "sent"))
```

**Mini-design: saga with compensating transactions**

```python
class Step:
    def __init__(self, name, action, compensate): self.name, self.action, self.compensate = name, action, compensate

class Saga:
    def __init__(self, steps): self.steps = steps
    def run(self, ctx) -> bool:
        done = []
        for s in self.steps:
            try:
                s.action(ctx); done.append(s)
            except Exception as e:
                print(f"  {s.name} failed ({e}); compensating {[d.name for d in reversed(done)]}")
                for d in reversed(done): d.compensate(ctx)           # undo in reverse order
                return False
        return True

if __name__ == "__main__":
    state = {"stock": 5, "charged": 0}
    def charge(ctx): raise RuntimeError("card declined")
    saga = Saga([
        Step("reserve", lambda c: state.update(stock=state["stock"] - 1), lambda c: state.update(stock=state["stock"] + 1)),
        Step("charge", charge, lambda c: None),
        Step("ship", lambda c: None, lambda c: None)])
    print("saga ok?", saga.run({}), state)
```

---

## 21. Reliability Patterns: Security

HLD: [security patterns](../../HLD/11-reliability-resiliency-security/03-security-patterns.md).

| Roadmap node | LLD angle | Primary pattern(s) | LLD interview problem(s) | One-line interview question |
|---|---|---|---|---|
| Security | AuthN/AuthZ as separate interfaces; least privilege; secrets never in domain objects; audit | Proxy (protection), CoR, Decorator | [14 ATM](../06-lld-problems/14-atm.md), [22 Digital Wallet](../06-lld-problems/22-digital-wallet.md) | "Where does authorisation live: in the entity, the service or a proxy?" |
| Federated Identity | Delegate authentication to an external IdP (OIDC/SAML); normalise claims into one `Identity` | [Adapter](../03-structural-patterns/01-adapter.md), Strategy, Factory | [32 Social Network](../06-lld-problems/32-social-network.md) (social login), [08 Stack Overflow](../06-lld-problems/08-stack-overflow.md) | "Support Google and corporate SSO login behind one interface." |
| Gatekeeper | Dedicated front component validating/sanitising requests before trusted backends | [Proxy](../03-structural-patterns/07-proxy.md), [Chain of Responsibility](../04-behavioral-patterns/10-chain-of-responsibility.md), Facade | [14 ATM](../06-lld-problems/14-atm.md) (card/PIN gate), [18 Rate Limiter](../06-lld-problems/18-rate-limiter.md) | "Add input validation + authN in one choke point." (see [§16 gateway snippet](#16-cloud-design-patterns-design--implementation)) |
| Valet Key | Scoped, expiring, signed capability token for direct resource access | Proxy, Factory/Builder (token), Strategy (signing) | [34 In-Memory FS](../06-lld-problems/34-in-memory-file-system.md), [31 Music Streaming](../06-lld-problems/31-music-streaming.md) | "Generate a 5-minute read-only link to one file." |

**Mini-design: valet key (HMAC-signed, scoped, expiring token)**

```python
import base64, hashlib, hmac, json

class ValetKeyService:
    def __init__(self, secret: bytes, clock=lambda: 0): self.secret, self.clock = secret, clock
    def issue(self, resource: str, perms: set[str], ttl: int) -> str:
        body = base64.urlsafe_b64encode(json.dumps(
            {"r": resource, "p": sorted(perms), "exp": self.clock() + ttl}).encode()).decode()
        sig = hmac.new(self.secret, body.encode(), hashlib.sha256).hexdigest()
        return f"{body}.{sig}"
    def verify(self, token: str, resource: str, perm: str) -> bool:
        body, _, sig = token.partition(".")
        if not hmac.compare_digest(sig, hmac.new(self.secret, body.encode(), hashlib.sha256).hexdigest()): return False
        claims = json.loads(base64.urlsafe_b64decode(body))
        return claims["r"] == resource and perm in claims["p"] and claims["exp"] > self.clock()

if __name__ == "__main__":
    t = [0]; svc = ValetKeyService(b"s3cret", clock=lambda: t[0])
    tok = svc.issue("/files/report.pdf", {"read"}, ttl=300)
    print(svc.verify(tok, "/files/report.pdf", "read"), svc.verify(tok, "/files/report.pdf", "write"),
          svc.verify(tok, "/files/other.pdf", "read"), svc.verify(tok + "x", "/files/report.pdf", "read"))
    t[0] = 301; print("expired:", svc.verify(tok, "/files/report.pdf", "read"))
```

**Mini-design: federated identity (Adapters normalise IdP-specific claims)**

```python
from abc import ABC, abstractmethod
from dataclasses import dataclass

@dataclass(frozen=True)
class Identity:
    user_id: str
    email: str
    provider: str

class IdentityProvider(ABC):
    @abstractmethod
    def authenticate(self, assertion: dict) -> Identity: ...

class OidcProvider(IdentityProvider):                      # JWT-style claims
    def authenticate(self, a): return Identity(a["sub"], a["email"], "oidc")

class SamlProvider(IdentityProvider):                      # different attribute names, same output
    def authenticate(self, a): return Identity(a["NameID"], a["Attributes"]["mail"], "saml")

class LoginService:
    def __init__(self, providers: dict[str, IdentityProvider]): self.providers = providers
    def login(self, provider: str, assertion: dict) -> Identity:
        if provider not in self.providers: raise ValueError("unknown identity provider")
        return self.providers[provider].authenticate(assertion)

if __name__ == "__main__":
    svc = LoginService({"google": OidcProvider(), "corp": SamlProvider()})
    print(svc.login("google", {"sub": "123", "email": "a@gmail.com"}))
    print(svc.login("corp", {"NameID": "emp-9", "Attributes": {"mail": "a@corp.com"}}))
```

---

## 22. Index of mini-designs

All snippets above are runnable single files. Use this table to jump to the one you need in an interview.

| # | Mini-design | Roadmap node(s) | Section |
|---|---|---|---|
| 1 | Batching appender | Latency vs Throughput | [§3](#3-performance-vs-scalability-and-latency-vs-throughput) |
| 2 | Tunable-consistency replicated store (quorum) | CAP, Strong/Eventual Consistency | [§4](#4-availability-vs-consistency-and-consistency-patterns) |
| 3 | Failover monitor with fencing epoch | Fail-Over | [§5](#5-availability-patterns) |
| 4 | Scheduler (delay queue, recurring) | Schedule Driven, Background Jobs | [§6](#6-background-jobs) |
| 5 | Caching DNS resolver (Proxy + TTL) | DNS, CDN, Pull CDN | [§7](#7-dns-and-cdn) |
| 6 | Load-balancing algorithms (Strategy) | Load Balancing Algorithms, L4/L7 | [§8](#8-load-balancers) |
| 7 | Consistent hashing ring | Sharding, LB, Distributed cache | [§8](#8-load-balancers) |
| 8 | Service registry + discovery client | Service Discovery | [§9](#9-application-layer) |
| 9 | Replica-aware database router | Replication | [§10](#10-databases) |
| 10 | Repository over KV / document / wide-column | KV, Document, Wide Column, SQL vs NoSQL | [§10](#10-databases) |
| 11 | Eviction policy Strategy (LRU/LFU) | Caching, Application Caching | [§11](#11-caching) |
| 12 | Cache-aside / write-through / write-behind / refresh-ahead | the four strategies | [§11](#11-caching) |
| 13 | Message queue with ack, visibility timeout, DLQ | Message Queues | [§12](#12-asynchronism-and-idempotent-operations) |
| 14 | Priority task queue + competing consumers | Task Queues, Priority Queue | [§12](#12-asynchronism-and-idempotent-operations) |
| 15 | Back-pressure policies | Back Pressure | [§12](#12-asynchronism-and-idempotent-operations) |
| 16 | Idempotency-key store | Idempotent Operations | [§12](#12-asynchronism-and-idempotent-operations) |
| 17 | RPC stub / skeleton | RPC, gRPC | [§13](#13-communication) |
| 18 | Retry with backoff + jitter | Retry, Retry Storm | [§14](#14-performance-antipatterns) |
| 19 | Metrics Observable + alert rule | Monitoring, Visualization & Alerts | [§15](#15-monitoring) |
| 20 | Health-check aggregator | Health Monitoring, Health Endpoint Monitoring | [§15](#15-monitoring) |
| 21 | API gateway chain + aggregation | Gateway Offloading/Routing/Aggregation, Gatekeeper | [§16](#16-cloud-design-patterns-design--implementation) |
| 22 | Ambassador / sidecar proxy | Ambassador, Sidecar | [§16](#16-cloud-design-patterns-design--implementation) |
| 23 | Leader election with lease + fencing | Leader Election | [§16](#16-cloud-design-patterns-design--implementation) |
| 24 | Pipes & filters | Pipes & Filters | [§16](#16-cloud-design-patterns-design--implementation) |
| 25 | Strangler fig router | Strangler Fig | [§16](#16-cloud-design-patterns-design--implementation) |
| 26 | External config store with watchers | External Config Store | [§16](#16-cloud-design-patterns-design--implementation) |
| 27 | CQRS + event sourcing + projection | CQRS, Event Sourcing, Materialized View | [§17](#17-cloud-design-patterns-data-management) |
| 28 | Pub/Sub broker | Publisher/Subscriber | [§18](#18-cloud-design-patterns-messaging) |
| 29 | Async request-reply job state machine | Async Request Reply | [§18](#18-cloud-design-patterns-messaging) |
| 30 | Claim check | Claim Check | [§18](#18-cloud-design-patterns-messaging) |
| 31 | Sequential convoy + load leveling | Sequential Convoy, QBLL | [§18](#18-cloud-design-patterns-messaging) |
| 32 | Throttling (token bucket / sliding window) | Throttling | [§19](#19-reliability-patterns-availability) |
| 33 | Circuit breaker | Circuit Breaker | [§20](#20-reliability-patterns-resiliency) |
| 34 | Bulkhead | Bulkhead | [§20](#20-reliability-patterns-resiliency) |
| 35 | Saga with compensations | Compensating Transaction | [§20](#20-reliability-patterns-resiliency) |
| 36 | Valet key | Valet Key | [§21](#21-reliability-patterns-security) |
| 37 | Federated identity adapters | Federated Identity | [§21](#21-reliability-patterns-security) |

## 23. Which nodes have only a thin LLD angle?

Honest note for interviews: if an LLD interviewer asks about these, answer with the *class-level slice* and then redirect to the HLD file.

| Node | Thin because | What to say | HLD |
|---|---|---|---|
| TCP, UDP, DNS (protocol internals) | Protocol specs, not class design | Describe the client abstraction (resolver, connection pool, state machine) | [HTTP/TCP/UDP](../../HLD/03-networking-dns-cdn/03-http-tcp-udp.md), [DNS](../../HLD/03-networking-dns-cdn/01-domain-name-system.md) |
| SQL Tuning, Wide Column internals | Storage-engine details | Show the in-memory index/repository design | [SQL tuning](../../HLD/05-databases/06-sql-tuning-and-indexing.md) |
| Availability in Numbers, Geodes, Deployment Stamps | Capacity/topology arithmetic | Router/strategy classes; compose retries/timeouts to meet an SLA | [availability numbers](../../HLD/02-cap-consistency-availability/05-availability-in-numbers.md) |
| Compute Resource Consolidation, Static Content Hosting | Deployment/hosting decisions | Shared executor with bulkheads; storage abstraction for media | [cloud patterns](../../HLD/10-cloud-design-patterns/01-design-and-implementation-patterns.md) |

## 24. Interview Q&A

1. **How do you turn an HLD concept into an LLD answer?** — Identify the *responsibility* (e.g. "route requests", "limit rate", "buffer messages"), define an **interface** for it, list the **variants** (algorithms/backends) that become strategies/adapters, identify **state** (lifecycle → State, history → Command/Memento), then address **concurrency** and **extensibility**. The tables above give the first step for every roadmap node.
2. **Which patterns show up most when mapping roadmap topics to code?** — Strategy (LB algorithms, eviction, throttling, consistency level), Observer/Pub-Sub (events, monitoring, replication), State (circuit breaker, job lifecycle, connection), Proxy/Decorator (caching, retry, rate limiting, ambassador), Command (queues, jobs, undo), Chain of Responsibility (gateway, middleware, escalation). See the [matrix](03-pattern-to-problem-matrix.md).
3. **"Design a rate limiter class." What do you say about the roadmap?** — Throttling (reliability/availability) + Idempotency + Back-pressure; algorithms as Strategy (token bucket, sliding window); per-key state in a striped map; clock injection for testing; distribute with Redis if needed. ([§19](#19-reliability-patterns-availability), [problem 18](../06-lld-problems/18-rate-limiter.md))
4. **How do circuit breaker, retry and bulkhead differ and compose?** — Retry handles *transient* faults (needs idempotency, backoff, jitter); circuit breaker stops calling a *persistently failing* dependency (State machine); bulkhead *isolates resources* so one slow dependency can't exhaust threads. Typical order (outer→inner): bulkhead → circuit breaker → retry → timeout → call; fallback outermost.
5. **How do you make an operation safe to retry?** — Make it idempotent: natural idempotency (`PUT`, "set" not "increment"), or idempotency keys with a dedupe store and stored responses ([§12 snippet](#12-asynchronism-and-idempotent-operations)).
6. **Cache-aside vs write-through vs write-behind, in code terms?** — Where the orchestration lives and when the DB is written: aside = app invalidates; through = cache layer writes DB synchronously; behind = dirty set flushed asynchronously (risk of loss, needs batching/ordering). ([§11 snippet](#11-caching))
7. **Observer vs Pub/Sub vs queue?** — Observer: in-process direct callbacks; Pub/Sub: broker with topics, fan-out to all subscribers; queue: each message processed by *one* of competing consumers. ([§18](#18-cloud-design-patterns-messaging), [Observer file](../04-behavioral-patterns/02-observer.md))
8. **How would you evolve a legacy service safely?** — Strangler fig: a routing facade chooses legacy vs new per route/percentage, ACL (adapter) translates models, feature flags allow instant rollback. ([§16](#16-cloud-design-patterns-design--implementation))
9. **Which roadmap topics need concurrency discussion in LLD?** — Caches (stampede, locking), queues (blocking, shutdown), rate limiters (atomic refill), registries (heartbeats), schedulers (single leader), idempotency stores (in-progress state). See [concurrency](../05-concurrency/README.md).

**Interviewer's lens:** 🟢 candidate translates the system concept into interfaces + patterns quickly, names the failure modes and the state that must be protected, and points out what they'd rather *not* build in LLD (leave to infra). 🔴 recites HLD boxes without a single class, or over-patterns trivial cases.

## 25. Cheat sheet

- **Every roadmap concept → one interface + 2–3 variants.** Variants → Strategy/Adapter; lifecycle → State; async work → Command + queue; fan-out → Observer/Pub-Sub; wrappers → Decorator/Proxy; pipelines → CoR.
- Cache = interface + eviction Strategy + write policy; LB = pool + selection Strategy + health; rate limit = Strategy + per-key state.
- Resilience stack: **timeout → retry (idempotent, jittered) → circuit breaker → bulkhead → fallback**.
- Eventual consistency in code = events + projections; strong = single writer or locks + version checks.
- Gateway = CoR (auth → throttle → route) + aggregation Facade.
- Thin node? Give the class-level slice, then name the HLD trade-off.

## 26. Further reading

- [roadmap.sh System Design](https://roadmap.sh/system-design), the source graph for this map.
- Microsoft Azure Architecture Center: [Cloud design patterns](https://learn.microsoft.com/en-us/azure/architecture/patterns/), the origin of most pattern names in §16–21.
- [system-design-primer](https://github.com/donnemartin/system-design-primer) (the roadmap's source ideas), [awesome-low-level-design](https://github.com/ashishps1/awesome-low-level-design).
- Michael Nygard, *Release It!* (circuit breaker, bulkhead, timeouts); Martin Fowler on [CQRS](https://martinfowler.com/bliki/CQRS.html) and [Event Sourcing](https://martinfowler.com/eaaDev/EventSourcing.html).
- Within this repo: [pattern cheat sheet](../04-behavioral-patterns/12-pattern-selection-cheatsheet.md), [concurrency problems](../05-concurrency/03-concurrency-problems.md), [HLD→LLD bridge](02-hld-to-lld-bridge.md), [pattern × problem matrix](03-pattern-to-problem-matrix.md).
