# Load-Balancing Algorithms (with Runnable Code)

> **Roadmap node(s):** Load Balancers → algorithms: Round Robin, Weighted Round Robin, Least Connections, IP Hash, Consistent Hashing, Power of Two Choices · **Level:** Intermediate · **Read time:** ~35 min
> **Prerequisites:** [Load balancers](01-load-balancers.md), [Performance vs scalability](../01-foundations/03-performance-vs-scalability.md)

## 1. TL;DR

- **Round robin (RR):** rotate through servers — simplest, great when requests are similar and servers identical. **Weighted RR:** give bigger servers proportionally more.
- **Least connections / least request:** send to the server with the fewest in-flight requests — adapts to **uneven request durations** and heterogeneous servers.
- **IP / key hash:** `hash(key) % N` gives **affinity** (same client → same server) but **reshuffles almost every key when N changes**.
- **Consistent hashing (with virtual nodes):** affinity **and** minimal remapping (~1/N of keys move when a node is added/removed). The backbone of caches, sharded stores, CDNs and Maglev-style LBs.
- **Power of two choices (P2C):** sample 2 random servers, pick the less loaded — near-optimal balance with **O(1) work and no global state**; the default in Envoy ("least request"), Finagle, many gRPC clients.
- Choose by workload: **stateless & uniform → RR; variable duration → least-conn/P2C; cache locality/state → consistent hash; heterogeneous fleet → weights.**

## 2. Why this matters in interviews

- "Which load-balancing algorithm would you use?" is asked in nearly every design; the *reason* matters more than the name.
- **Consistent hashing** is a staple deep-dive ([distributed cache](../13-case-studies/05-distributed-cache.md), [key-value store](../13-case-studies/04-distributed-key-value-store.md), [sharding](../05-databases/04-sharding-and-partitioning.md), [CDN](../13-case-studies/32-content-delivery-network.md)); expect "implement it" or "why virtual nodes?".
- **P2C** is a favourite "senior-level" detail: it shows you know the herd effect of least-connections with stale information.

## 3. Core concepts (from first principles)

**What makes balancing hard?**
1. **Heterogeneous servers** (different CPU, warm vs cold JVM).
2. **Variable request cost** (a cache hit takes 1 ms, a report takes 5 s) — equal *counts* ≠ equal *load*.
3. **Statelessness vs locality:** if servers cache per-key data or keep sessions, you want the same key to hit the same server.
4. **Membership churn:** servers are added, removed, crash — mapping must adapt cheaply.
5. **Distributed LBs / stale information:** many balancers act simultaneously without coordinating, so "send to the least loaded" can mean *everyone* picks the same node (herding).

### 3.1 Static vs dynamic algorithms

| Class | Uses runtime load info? | Examples | Pros | Cons |
|---|---|---|---|---|
| **Static / oblivious** | No | Round robin, weighted RR, random, hash-based | Cheap, stateless, simple | Can't react to uneven load or slow nodes |
| **Dynamic / load-aware** | Yes (connections, latency, CPU) | Least connections, least response time, P2C, EWMA latency | Adapts | Needs counters/state, risk of herding with stale data |
| **Key-affinity** | Uses request key | IP hash, consistent hashing, rendezvous (HRW) hashing | Cache locality, session affinity | Possible hotspots; imbalance with skewed keys |

## 4. How it works

### 4.1 Round robin and weighted round robin

**RR:** `server[i++ % N]`. Equivalent in the long run to uniform random for similar requests, with *lower variance*.

**Weighted RR (WRR):** a server with weight 5 gets 5 requests for each 1 sent to a weight-1 server. Naive WRR sends 5 in a burst to the heavy server (A,A,A,A,A,B,C). **Smooth WRR** (nginx's algorithm) interleaves: each round, add each server's weight to its *current* counter, pick the max, subtract the total weight from the winner → `A A B A C A A`, spreading bursts.

```
weights A=5, B=1, C=1 (total 7)
round  current (after adding weights)  → pick → current (after subtracting total)
1      A5 B1 C1          A      A-2 B1 C1
2      A3 B2 C2          A      A-4 B2 C2
3      A1 B3 C3          B      A1  B-4 C3
4      A6 B-3 C4         A      A-1 B-3 C4
5      A4 B-2 C5         C      A4  B-2 C-2
6      A9 B-1 C-1        A      A2  B-1 C-1   ... pattern repeats every 7
```

When to use: stateless services behind a LB, similar request cost, mixed instance sizes (weights = capacity) or canary (weight 1 vs 99).

### 4.2 Least connections / least request

Choose the backend with the fewest **active** connections (L4) or in-flight requests (L7). **Weighted least connections:** minimise `active / weight`. Variants: **least response time** (active × latency EWMA), **peak EWMA** (Finagle/Linkerd).

- Good for **long, variable-length** requests, WebSockets, uploads, streaming.
- Needs per-backend counters, updated atomically (or approximately across LB instances).
- ⚠️ **Cold-start problem:** a freshly started server has 0 connections → everyone sends to it → overload. Fix with **slow start** ramp.
- ⚠️ **Herding across multiple LBs:** each LB sees a stale or local-only view.

### 4.3 IP hash / key hash — and why `% N` is fragile

`server = servers[hash(client_ip) % N]` — stateless affinity with no table. The problem is **membership change**: going from N to N+1 servers changes the result for ~**N/(N+1)** of keys (e.g. 80% when adding a 5th). For a cache fleet that means a **mass cache miss storm** hitting the DB; for sticky sessions it logs users out. Also NAT/corporate proxies concentrate many users on one IP (hot server).

### 4.4 Consistent hashing (with virtual nodes)

Place both **servers** and **keys** on a circular hash space (0 … 2⁶⁴−1). A key belongs to the **first server clockwise** from its hash position.

```mermaid
flowchart LR
    subgraph Ring["Hash ring (clockwise →)"]
      direction LR
      A1(("A#1")) --> B1(("B#1")) --> A2(("A#2")) --> C1(("C#1")) --> B2(("B#2")) --> C2(("C#2")) --> A1
    end
    K["key k hashes between A#2 and C#1"] -. "owner = next clockwise = C" .-> C1
```

- **Add a node:** it takes over only the key ranges between itself and its predecessor on the ring ⇒ about **K/N keys move** (K keys, N nodes), all *to* the new node.
- **Remove/crash a node:** its keys move to the next node(s) clockwise; others untouched.
- **Virtual nodes (vnodes):** each physical server is placed at **many (e.g. 100–256) pseudo-random points** (`hash("A#0")…hash("A#199")`). Benefits: (1) **even distribution** — with 1 point per node load imbalance is O(log N) × average (some node can own a very large arc), with ~100–200 vnodes std-dev drops to about 1/√vnodes of the mean (~7–10%); (2) when a node dies its load spreads over *many* nodes instead of doubling its neighbour (avoids cascading overload); (3) **weights** by giving big servers more vnodes.
- **Alternatives:** **Rendezvous (HRW) hashing** (score = hash(key, server) → pick max; O(N) per lookup, trivial, perfectly minimal disruption), **Jump consistent hash** (Google; O(ln N), no memory, but buckets must be numbered 0…N−1 and only supports append/remove-last), **Maglev hashing** (lookup table, near-perfect balance, fast), **bounded-load consistent hashing** (Google/Vimeo: cap each server at `c × average` load, spill to next — prevents hot nodes while keeping locality).
- **Replication:** to store k replicas, take the next k *distinct physical* nodes clockwise (Dynamo/Cassandra style, [sharding](../05-databases/04-sharding-and-partitioning.md)).
- **Hot keys** are not fixed by consistent hashing (one key = one location): replicate hot keys, add a local cache, or add random suffixes.

### 4.5 Power of two (random) choices — P2C

**Algorithm:** pick **2 servers uniformly at random**, send the request to the one with **fewer active requests**. That is all.

**Why it works (balls-into-bins):** throwing n balls into n bins uniformly at random gives a max load of ~ln n / ln ln n. Choosing the *lesser of two* random bins improves this *exponentially* to ~ln ln n / ln 2 + O(1) (Mitzenmacher, "The Power of Two Choices in Randomized Load Balancing", 2001). Going to 3 or more choices only improves by a constant factor. Practical consequences:
- **O(1)** per decision; no global sort/min-scan over thousands of backends.
- **No herding:** because each balancer samples *different random pairs*, they don't all dogpile the single globally-least-loaded node (the weakness of pure least-connections with delayed information).
- Works with **partial/stale** data (client-side balancers).

Variants: weight by capacity, use **EWMA latency** as load signal (Finagle "p2c-peak-ewma"), or **subset** pools so each client only knows a few hundred servers ([subsetting](../04-load-balancing-and-app-layer/04-microservices-and-service-discovery.md)).

### 4.6 Other algorithms to name-drop

| Algorithm | Idea | Use |
|---|---|---|
| **Random** | Uniform random | Simple, stateless; variance higher than RR |
| **Least response time / EWMA** | Prefer low latency × few connections | Heterogeneous or noisy backends |
| **Resource-based (adaptive)** | Backends report CPU/memory (agent) | Compute-heavy workloads |
| **URL / header / cookie hash** | Hash path or session ID | Cache locality, session affinity |
| **Geographic / latency-based** | Choose nearest region | Global LB, [DNS](../03-networking-dns-cdn/01-domain-name-system.md) |
| **Maglev** | Pre-computed permutation lookup table (consistent, balanced) | L4 LBs at Google |
| **Rendezvous / HRW** | max(hash(key,node)) | Small node sets, ownership election |
| **Weighted random / deterministic subsetting** | Cap connections per client | Huge fleets (Google SRE book) |

### 4.7 Choosing an algorithm

```mermaid
flowchart TD
    Q1{"Need same key → same server? (cache, state, sessions)"} -->|Yes| CH["Consistent hashing (+ vnodes, bounded load)"]
    Q1 -->|No| Q2{"Request cost uniform & servers identical?"}
    Q2 -->|Yes| RR["Round robin (or weighted RR if sizes differ)"]
    Q2 -->|No| Q3{"Many LB instances / huge backend set / stale info?"}
    Q3 -->|Yes| P2C["Power of two choices (EWMA latency or least request)"]
    Q3 -->|No| LC["(Weighted) least connections / least request"]
```

## 5. Real-world examples

- **NGINX:** `round_robin` (default, smooth weighted), `least_conn`, `ip_hash`, generic `hash $key consistent;` (ketama), and `random two least_conn` = P2C ([docs](https://nginx.org/en/docs/http/ngx_http_upstream_module.html)).
- **HAProxy:** `roundrobin`, `leastconn`, `source`, `uri`, `hdr()`, `random(2)` (P2C), consistent hashing via `hash-type consistent`.
- **Envoy:** `ROUND_ROBIN`, `LEAST_REQUEST` (P2C by default with choice_count=2), `RING_HASH`, `MAGLEV`, `RANDOM` ([docs](https://www.envoyproxy.io/docs/envoy/latest/intro/arch_overview/upstream/load_balancing/load_balancers)).
- **Amazon Dynamo / Cassandra / Riak:** consistent hashing with vnodes for partitioning data ([Dynamo paper](https://www.allthingsdistributed.com/2007/10/amazons_dynamo.html)). **Memcached clients** use ketama consistent hashing.
- **Google Maglev:** consistent hashing variant for L4 ([paper](https://research.google/pubs/maglev-a-fast-and-reliable-software-network-load-balancer/)); **Vimeo** wrote about bounded-load consistent hashing ([Vimeo engineering blog](https://arxiv.org/abs/1608.01350); [paper: Consistent Hashing with Bounded Loads](https://arxiv.org/abs/1608.01350)).
- **Twitter Finagle / Linkerd:** P2C + peak EWMA latency.
- **Akamai** originated consistent hashing for CDNs ([Karger et al., 1997](https://dl.acm.org/doi/10.1145/258533.258660)).

## 6. Hands-on example

Single file, Python 3.10+. Contains round robin, smooth weighted RR, least connections, power-of-two-choices, naive hash-mod-N and a **consistent-hash ring with virtual nodes**, with a demo that measures key movement and load balance. Save as `lb_algos.py` and run `python3 lb_algos.py`.

```python
"""Load-balancing algorithms: runnable reference implementations (Python 3.10+)."""
from __future__ import annotations

import bisect
import hashlib
import itertools
import random
import threading
from collections import Counter


class Backend:
    def __init__(self, name: str, weight: int = 1):
        self.name = name
        self.weight = weight
        self.active = 0          # in-flight connections (for least-conn / P2C)
        self.healthy = True

    def __repr__(self) -> str:
        return f"Backend({self.name}, w={self.weight}, active={self.active})"


class RoundRobin:
    def __init__(self, backends: list[Backend]):
        self.backends = backends
        self._i = 0
        self._lock = threading.Lock()

    def pick(self, _key: str | None = None) -> Backend:
        with self._lock:
            for _ in range(len(self.backends)):       # skip unhealthy nodes
                b = self.backends[self._i % len(self.backends)]
                self._i += 1
                if b.healthy:
                    return b
        raise RuntimeError("no healthy backends")


class SmoothWeightedRoundRobin:
    """nginx-style smooth WRR: spreads heavy nodes instead of bursting them."""

    def __init__(self, backends: list[Backend]):
        self.backends = backends
        self.current = {b.name: 0 for b in backends}
        self._lock = threading.Lock()

    def pick(self, _key: str | None = None) -> Backend:
        with self._lock:
            healthy = [b for b in self.backends if b.healthy]
            if not healthy:
                raise RuntimeError("no healthy backends")
            total = sum(b.weight for b in healthy)
            for b in healthy:
                self.current[b.name] += b.weight
            best = max(healthy, key=lambda b: self.current[b.name])
            self.current[best.name] -= total
            return best


class LeastConnections:
    def __init__(self, backends: list[Backend]):
        self.backends = backends
        self._lock = threading.Lock()

    def acquire(self, _key: str | None = None) -> Backend:
        with self._lock:
            healthy = [b for b in self.backends if b.healthy]
            if not healthy:
                raise RuntimeError("no healthy backends")
            # weighted variant: compare active / weight
            b = min(healthy, key=lambda x: x.active / x.weight)
            b.active += 1
            return b

    def release(self, b: Backend) -> None:
        with self._lock:
            b.active -= 1


class PowerOfTwoChoices:
    """Sample 2 random backends, send to the less loaded one. O(1), no global scan."""

    def __init__(self, backends: list[Backend], rng: random.Random | None = None):
        self.backends = backends
        self.rng = rng or random.Random()
        self._lock = threading.Lock()

    def acquire(self, _key: str | None = None) -> Backend:
        with self._lock:
            healthy = [b for b in self.backends if b.healthy]
            if len(healthy) == 1:
                b = healthy[0]
            else:
                a, c = self.rng.sample(healthy, 2)
                b = a if a.active <= c.active else c
            b.active += 1
            return b

    def release(self, b: Backend) -> None:
        with self._lock:
            b.active -= 1


def _h(s: str) -> int:
    # md5 is fine here: we need uniformity, not cryptographic strength
    return int.from_bytes(hashlib.md5(s.encode()).digest()[:8], "big")


class IPHash:
    """Naive hash(key) % N: simple but remaps ~everything when N changes."""

    def __init__(self, backends: list[Backend]):
        self.backends = backends

    def pick(self, key: str) -> Backend:
        return self.backends[_h(key) % len(self.backends)]


class ConsistentHashRing:
    """Consistent hashing with virtual nodes (vnodes)."""

    def __init__(self, vnodes: int = 100):
        self.vnodes = vnodes
        self._ring: list[int] = []           # sorted hash positions
        self._owner: dict[int, str] = {}     # position -> node name

    def add_node(self, name: str, weight: int = 1) -> None:
        for i in range(self.vnodes * weight):
            pos = _h(f"{name}#{i}")
            bisect.insort(self._ring, pos)
            self._owner[pos] = name

    def remove_node(self, name: str) -> None:
        dead = [p for p, n in self._owner.items() if n == name]
        for p in dead:
            del self._owner[p]
            self._ring.pop(bisect.bisect_left(self._ring, p))

    def get(self, key: str) -> str:
        if not self._ring:
            raise RuntimeError("empty ring")
        i = bisect.bisect(self._ring, _h(key)) % len(self._ring)   # first pos clockwise
        return self._owner[self._ring[i]]


# ----------------------------------------------------------------- demo
def demo() -> None:
    print("== Round robin ==")
    rr = RoundRobin([Backend("A"), Backend("B"), Backend("C")])
    print([rr.pick().name for _ in range(7)])

    print("\n== Smooth weighted RR (A=5, B=1, C=1) ==")
    w = SmoothWeightedRoundRobin([Backend("A", 5), Backend("B", 1), Backend("C", 1)])
    seq = [w.pick().name for _ in range(7)]
    print(seq, Counter(seq))

    print("\n== Least connections ==")
    bs = [Backend("A"), Backend("B"), Backend("C")]
    lc = LeastConnections(bs)
    held = [lc.acquire() for _ in range(4)]       # A,B,C,A  (requests still open)
    lc.release(held[1])                           # B finishes
    print("next pick:", lc.acquire().name, "| active:", {b.name: b.active for b in bs})

    print("\n== Power of two choices vs random (100 nodes, 100k long-lived requests) ==")
    for label in ("random", "p2c"):
        rng = random.Random(42)
        nodes = [Backend(f"n{i}") for i in range(100)]
        p2c = PowerOfTwoChoices(nodes, rng)
        for _ in range(100_000):
            if label == "p2c":
                p2c.acquire()
            else:
                rng.choice(nodes).active += 1
        loads = [n.active for n in nodes]
        print(f"{label:6s} max={max(loads)} min={min(loads)} (ideal=1000)")

    print("\n== Naive hash%N vs consistent hashing: keys moved when adding a 5th node ==")
    keys = [f"user{i}" for i in range(20_000)]
    nodes4 = [Backend(f"S{i}") for i in range(4)]
    nodes5 = nodes4 + [Backend("S4")]
    before = {k: IPHash(nodes4).pick(k).name for k in keys}
    after = {k: IPHash(nodes5).pick(k).name for k in keys}
    print(f"hash % N : {sum(before[k] != after[k] for k in keys) / len(keys):.1%} moved (ideal 20%)")

    ring = ConsistentHashRing(vnodes=150)
    for n in nodes4:
        ring.add_node(n.name)
    before = {k: ring.get(k) for k in keys}
    ring.add_node("S4")
    after = {k: ring.get(k) for k in keys}
    print(f"ring+vnode: {sum(before[k] != after[k] for k in keys) / len(keys):.1%} moved (ideal 20%)")
    dist = Counter(after.values())
    print("distribution:", dict(sorted(dist.items())))

    ring.remove_node("S4")
    restored = {k: ring.get(k) for k in keys}
    print("after removing S4, mapping fully restored:",
          all(restored[k] == before[k] for k in keys))


if __name__ == "__main__":
    demo()
```

**Real output from running the file above:**

```text
== Round robin ==
['A', 'B', 'C', 'A', 'B', 'C', 'A']

== Smooth weighted RR (A=5, B=1, C=1) ==
['A', 'A', 'B', 'A', 'C', 'A', 'A'] Counter({'A': 5, 'B': 1, 'C': 1})

== Least connections ==
next pick: B | active: {'A': 2, 'B': 1, 'C': 1}

== Power of two choices vs random (100 nodes, 100k long-lived requests) ==
random max=1096 min=920 (ideal=1000)
p2c    max=1002 min=998 (ideal=1000)

== Naive hash%N vs consistent hashing: keys moved when adding a 5th node ==
hash % N : 80.3% moved (ideal 20%)
ring+vnode: 21.9% moved (ideal 20%)
distribution: {'S0': 4162, 'S1': 4258, 'S2': 3830, 'S3': 3378, 'S4': 4372}
after removing S4, mapping fully restored: True
```

**Reading the output**

- **Round robin** cycles A,B,C.  **Smooth WRR** with weights 5:1:1 emits A 5 times out of 7 but interleaves (`A A B A C A A`) instead of `AAAAABC`.
- **Least connections:** after B completes its request, B (1 active) ties C (1) and is picked first; A has 2 active.
- **P2C vs random:** with 100 nodes and 100 k long-lived requests, uniform random leaves a spread of roughly 920–1100 (≈ ±10%) while P2C stays within **998–1002** — nearly perfect — using only two random probes per request.
- **hash % N:** adding the 5th server moves **~80%** of keys (ideal is 20% = 1/5).
- **Consistent hash ring with 150 vnodes:** only **~22%** move, all of them to the new node; removing the node restores the *exact* previous mapping. Distribution across the 5 nodes ranges from about −16% to +9% of the mean — add more vnodes (or use bounded loads) to tighten.

### 6.1 Complexity cheat table

| Algorithm | Pick cost | Memory | Notes |
|---|---|---|---|
| Round robin | O(1) | O(N) | counter under lock/atomic |
| Smooth WRR | O(N) (can be O(log N) with heap for big N) | O(N) | per-pick scan |
| Least connections | O(N) scan or O(log N) heap | O(N) | counters |
| P2C | **O(1)** | O(N) counters | no global scan |
| Hash % N | O(1) | O(1) | breaks on resize |
| Consistent hash (ring) | O(log(N·V)) binary search | O(N·V) | V = vnodes; add/remove O(V log(NV)) |
| Rendezvous | O(N) | O(1) | simplest to reason about |
| Jump hash | O(ln N) | O(1) | numeric bucket IDs only |

### 6.2 Back-of-envelope: why vnodes matter

```
10 nodes, 1 point each:   largest arc ≈ H(N)/N ≈ 29% of the ring vs ideal 10% (typically ~2–3× the mean)
10 nodes × 200 vnodes:    std-dev of per-node share ≈ 1/√200 ≈ 7% of the mean -> worst node ≈ +20%
Node dies (1 point each): its whole arc lands on ONE neighbour: that node load jumps up to ~2× (cascade risk)
Node dies (200 vnodes):   its share is spread across all 9 others: each gains ≈ +11%
```

## 7. Trade-offs & decision guide

| Algorithm | Best for | Weakness | Needs state? | Handles scale-out? | Affinity? |
|---|---|---|---|---|---|
| Round robin | Uniform stateless requests | Ignores load/cost differences | Counter | ✅ | ❌ |
| Weighted RR | Mixed instance sizes, canary | Static weights; manual tuning | Counters | ✅ | ❌ |
| Random | Very simple, many LB instances | Higher variance | None | ✅ | ❌ |
| Least connections | Long/variable requests, WebSockets | Cold-start surge; herding; needs counters | Per-backend counters | ⚠️ with slow start | ❌ |
| **P2C** | Large fleets, distributed/client-side LBs | Slight randomness; needs a load signal | Counters (approx. OK) | ✅ | ❌ |
| IP/URL hash `% N` | Simple affinity, fixed fleet | Remaps ~all on resize; hot IPs | None | ❌ | ✅ |
| **Consistent hash + vnodes** | Caches, sharded state, session affinity, CDNs | Hot keys; needs ring state; imbalance without vnodes/bounded load | Ring | ✅ (~1/N moves) | ✅ |
| Bounded-load CH | Affinity + protection from hot spots | Complexity; some locality loss under load | Ring + load | ✅ | ✅ (soft) |

**Rules of thumb**
- Stateless web/API tier → **least request / P2C** (or RR if homogeneous).
- Cache tier / stateful shards → **consistent hashing** (+ replication, + bounded loads).
- Long-lived connections (WebSocket, gRPC streams) → **least connections / P2C** based on connection count.
- Heterogeneous fleet → **weights** (static) or **EWMA latency** (dynamic).
- Anything with distributed LBs → avoid pure global-min least-connections; use **P2C**.

## 8. Common pitfalls & anti-patterns

- ❌ **`hash(key) % N` for caches/shards** → cache stampede/rehash storm on any resize. Use consistent hashing (or rendezvous/jump).
- ❌ **Consistent hashing without vnodes** → highly uneven load, cascade on failure.
- ❌ **Round robin with highly variable request cost** → hotspots; one slow request type fills a node.
- ❌ **Least connections without slow start** → new nodes get crushed.
- ❌ **Sticky sessions via IP hash behind NAT/CGNAT** → one server gets a whole office/ISP.
- ❌ **Ignoring hot keys** — popular key remains on one node regardless of the hash.
- ❌ **Weights never updated** after instance type changes.
- ❌ **Balancing on connection count for HTTP/2/gRPC with L4** → counts mean nothing (multiplexed).
- ⚠️ **Hash function quality:** use a well-mixed hash (murmur3/xxhash/md5) — not `hashCode()` on sequential ints; use the same hash/ring parameters across all clients or they'll disagree on ownership.
- ⚠️ **Thread safety/atomic counters** in your LB; stale counters in distributed LBs.
- ⚠️ **Failed-node handling:** skip unhealthy nodes (and for consistent hashing, don't remove from ring on a transient blip — you will cause remapping churn; use health-based skip + successor failover with a timeout).

## 9. Interview question bank

| # | Question | Level | Where it shows up | What a strong answer covers |
|---|---|---|---|---|
| 1 | Name common LB algorithms and when you'd use each. | Beginner | Any design | RR, WRR, least-conn, IP hash, consistent hash, P2C — with workload reasons |
| 2 | Round robin vs least connections? | Beginner | Core | Request-duration variance, WebSockets, counters, slow start |
| 3 | What is weighted round robin and how can it be "smooth"? | Intermediate | Algorithms | Capacity weights, nginx smooth WRR counters, avoids bursts |
| 4 | Why is `hash(key) % N` bad for a cache cluster? | Beginner | Caching/sharding | ~N/(N+1) keys move; miss storm; DB overload |
| 5 | Explain consistent hashing. | Intermediate | Cache/KV store | Ring, clockwise successor, ~K/N keys move on change |
| 6 | Why virtual nodes? | Intermediate | Follow-up | Balance (variance ~1/√v), failure spreading, weights, heterogeneity |
| 7 | How do you handle hot keys with consistent hashing? | Advanced | Cache design | Replication of hot key, local cache, key splitting, bounded loads |
| 8 | What is the power of two choices and why does it work? | Advanced | Senior-level | Random 2, pick less loaded, exponential improvement over random, no herding, O(1) |
| 9 | What's the herd/thundering effect with least connections across several LBs? | Advanced | Distributed LB | Stale info → all pick same node; P2C/randomisation/slow start |
| 10 | Implement consistent hashing (sketch the code). | Advanced | Coding round | Sorted array + bisect, vnodes, add/remove, lookup wrap-around |
| 11 | How would you route sticky sessions without server-side tables? | Intermediate | Sessions | Cookie, consistent hash on session ID, vs external session store |
| 12 | Which algorithm for WebSockets? For gRPC? For a cache tier? | Intermediate | Scenario | Least-conn/P2C; L7 per-request/P2C; consistent hashing |
| 13 | How does rendezvous hashing differ from ring hashing? | Advanced | Alternatives | Highest random weight, O(N) lookup, no ring, minimal disruption |
| 14 | What is bounded-load consistent hashing? | Advanced | Hot spots | Cap = c × average; spill to next clockwise node |
| 15 | How do you add a new node to a consistent hash cluster safely? | Advanced | Ops | Gradual vnode ramp, data migration/warm-up, dual-read, replicas |
| 16 | How do you deal with a slow (not dead) backend? | Intermediate | Reliability | Latency-aware (EWMA), outlier ejection, timeouts, hedged requests |
| 17 | How should an LB treat heterogeneous instances? | Beginner | Capacity | Weights/vnodes by capacity; weighted least-conn; autoscaling groups |
| 18 | Jump hash vs ring hash? | Advanced | Trade-offs | O(ln N)/no memory vs arbitrary node IDs, removals only at end |

## 10. Worked answers

### Q: Explain consistent hashing, why virtual nodes are needed, and quantify the benefit over `hash % N` when going from 4 to 5 cache servers.

**Model answer**

*Problem with modulo:* `server = hash(key) % N`. A key stays put only if `hash % 4 == hash % 5`, i.e. for roughly 1/5 of keys (those where the remainders coincide); **~80% of keys move** when N goes from 4 to 5. For a cache with 100 M hot keys at 95% hit rate, 80% of them suddenly miss; if the cache absorbed 100k rps, the DB sees ~76k rps of extra reads — a classic outage trigger. (Our demo above measured 80.3%.)

*Consistent hashing:* map **nodes and keys onto the same circular space**. Each key is owned by the next node clockwise. Adding node E claims only the arcs it now precedes; **only keys in E's arcs move (~K/N = 20%)**, and *only to E*. Removing a node moves only that node's keys, to its successors. (Demo: 21.9% moved with 150 vnodes; removing the node restored the exact mapping.)

*Why vnodes:* With one point per node, arcs are exponentially distributed lengths → the largest node owns O(ln N) times the average and a node failure dumps its whole arc on one neighbour (potentially doubling it → cascade). With V vnodes per node: per-node share has relative std-dev ~1/√V; failures spread across all survivors; **heterogeneous hardware** is handled by giving bigger nodes more vnodes.

*Implementation sketch:* sorted list of hash positions + dict position→node; `bisect` for lookup (O(log NV)); wrap around with modulo; add/remove insert/delete V entries. (Full code in §6.)

*Practicalities:* replicate to the next R **distinct physical** nodes; use bounded loads for hot nodes; stable hash (not Python's randomised `hash()`); all clients must share ring parameters (or put the ring in a coordinator/service-discovery system); clients retry on successor when owner is down; data migration on membership change should be throttled and verified (cache: just let it warm; store: stream ranges).

**Follow-ups**
- *How many vnodes?* ~100–256 per node common; Cassandra defaults historically 256, recommended lower (e.g. 16) in newer versions with token allocation algorithms; trade-off = memory/metadata & rebalancing granularity vs balance.
- *A single key is hotter than any node can handle?* Consistent hashing can't split one key — replicate the key across several nodes and read from a random replica, or shard the key with suffixes, or add an L1 cache in front.
- *Rendezvous instead?* Simpler and perfectly minimal movement, but O(N) per lookup — fine for ≤ a few hundred nodes.

### Q: Why is "power of two choices" so effective, and when would you prefer it to least-connections?

**Model answer**

*Mechanism:* sample two servers uniformly at random and choose the one with fewer in-flight requests.

*Why it's so strong:* In the balls-into-bins model with n balls and n bins, purely random placement yields maximum load Θ(ln n / ln ln n). Picking the lesser of **two** random bins yields Θ(ln ln n) — an *exponential* improvement — because for a bin to reach load k, two random probes must *both* land on bins already at load k−1, so the probability of an overloaded bin shrinks doubly-exponentially with k. A third choice only gives constant-factor gains, so 2 is the sweet spot. Our demo (100 nodes, 100k requests) had random at 920–1096 (±10%) and P2C at 998–1002.

*Versus least-connections:*
| | Least connections (global min) | P2C |
|---|---|---|
| Work per request | O(N) scan or maintained heap with contention | O(1) |
| Information needed | Fresh, global | Just 2 counters; tolerates stale data |
| With many independent LBs/clients | **Herding**: everyone picks the same "least loaded" node simultaneously → it's overloaded next instant | Different random pairs → load spreads naturally |
| Scale | Hurts at thousands of backends | Scales to huge fleets (client-side) |
| Quality | Best-possible instantaneous | Nearly as good in practice |

*Prefer P2C* when you have **many balancer instances** (client-side or sidecar LBs), **large backend pools**, or **imperfect load data**. Prefer plain least-connections for a **single** L4/L7 LB in front of a modest pool where it has an exact view. Combine P2C with **EWMA latency** as the "load" signal to also avoid *slow-but-not-failed* nodes, and use **subsetting** so each client tracks only a bounded set of backends.

**Follow-ups**
- *What does "load" mean for P2C?* In-flight requests (best), or EWMA latency × in-flight, or CPU feedback from servers (e.g. Google's "Prequal"/ORCA-style load reports).
- *Does P2C ensure affinity?* No — for locality use consistent hashing; there's "consistent hashing with two choices" to blend them.
- *Ties?* Break randomly or by weight.

### Q: You run a fleet of 20 in-memory cache nodes. Design the key→node routing so that scaling to 25 nodes and one node crashing cause minimal cache misses.

**Model answer**

1. **Routing:** client-side or proxy-side **consistent hashing** with **~200 vnodes/node**, hash = murmur3/xxhash (stable across languages), ring built from membership info delivered by service discovery ([04](04-microservices-and-service-discovery.md)). Lookup = binary search, ~µs.
2. **Scale 20→25:** each new node claims ~1/25 = 4% of keyspace, taken proportionally from existing nodes ⇒ total ≈ 20% of keys move (vs ~80% with modulo ⇒ 4× fewer cold misses). To soften: add nodes **one at a time**, **ramp vnodes** (e.g. 25%→100% over minutes) so warm-up is gradual; optionally **dual-read** (try new owner, fall back to old owner for N minutes, populate on hit — "lazy migration").
3. **Node crash:** its vnodes' keys fall to next clockwise nodes; since vnodes are scattered, **each of 19 survivors absorbs ~5%** extra load — no single neighbour doubles. Keep **replication factor 2** for hot data (write to owner + successor) if misses are very expensive, or accept misses with DB protection (request coalescing/[stampede protection](../06-caching/03-eviction-and-invalidation.md), rate-limiting the DB).
4. **Failure detection:** don't remove a node from the ring on a single failed request (flapping causes mass remaps); mark it **suspect** → temporarily route to the successor; remove after sustained failure; re-add gradually.
5. **Hot keys:** monitor top-K keys; replicate those to several nodes or an in-process L1 cache; consider bounded-load CH.
6. **Capacity:** keep each node ≤ ~65% memory/CPU so absorbing 1/19 extra is safe.
7. **Rollout consistency:** all clients must converge on the same ring version — version the ring and gossip/push updates; brief disagreement just causes extra misses, not data loss, for a cache.

**Follow-ups**
- *Redis Cluster does it differently?* Fixed **16384 hash slots** assigned to nodes (a precomputed form of consistent partitioning), reshard by moving slots ([Redis caching](../06-caching/04-redis-and-distributed-caching.md)).
- *What if keys are not uniform in size/popularity?* Weighted vnodes, bounded loads, or explicit key-range splitting/rebalancing.

## 11. Interviewer's perspective

- **Probing:** Do you pick algorithms from workload properties (variance, state, scale, number of balancers) rather than memorising names? Can you reason about **what changes when N changes**?
- 🟢 **Green flags:** immediately ties algorithm to request duration/locality; knows modulo hashing's resize problem; explains vnodes with the balance/failure benefits; mentions P2C and why (herding); mentions slow start, hot keys, replication; can code the ring.
- 🔴 **Red flags:** "just use round robin" for everything; consistent hashing without vnodes; thinks consistent hashing balances hot keys; "least connections is always best"; hash % N for sharded cache.
- **Typical follow-up chain:** *which algorithm?* → *what if requests vary 100×?* → *what if I add a server?* → *what if a server dies?* → *what about hot keys?* → *how do you code the ring?* → *many LB instances?* (P2C).

## 12. Cheat sheet

1. **RR** simple; **WRR** for capacity differences (use *smooth* WRR); **least-conn** for variable durations; **P2C** for large/distributed fleets.
2. **`hash % N`** moves ~N/(N+1) keys on resize; **consistent hashing** moves ~1/(N+1).
3. **Vnodes** (100–256/node) → even load, spread failure, weighting.
4. **P2C**: pick 2 random, take the less loaded → ln ln n max load, O(1), no herding.
5. **Least-conn needs slow start**; with many LBs use P2C.
6. Consistent hashing doesn't fix **hot keys** — replicate or use bounded loads.
7. **Rendezvous** = max hash(key,node); **Jump hash** = O(ln N), no memory, numeric buckets.
8. L4 + HTTP/2 = connection-count balancing is misleading → L7 / client-side per-request.
9. Use a **stable, well-mixed hash** and share ring parameters across clients.

## 13. Further reading

- Karger et al. — [Consistent Hashing and Random Trees (1997)](https://dl.acm.org/doi/10.1145/258533.258660)
- Mitzenmacher — [The Power of Two Choices in Randomized Load Balancing](https://www.eecs.harvard.edu/~michaelm/postscripts/tpds2001.pdf)
- Mirrokni, Thorup, Zadimoghaddam — [Consistent Hashing with Bounded Loads](https://arxiv.org/abs/1608.01350)
- Lamping & Veach — [A Fast, Minimal Memory, Consistent Hash Algorithm (Jump Hash)](https://arxiv.org/abs/1406.2294)
- Google — [Maglev paper](https://research.google/pubs/maglev-a-fast-and-reliable-software-network-load-balancer/)
- DeCandia et al. — [Dynamo: Amazon's Highly Available Key-value Store](https://www.allthingsdistributed.com/2007/10/amazons_dynamo.html)
- [Envoy load balancers](https://www.envoyproxy.io/docs/envoy/latest/intro/arch_overview/upstream/load_balancing/load_balancers) · [NGINX upstream module](https://nginx.org/en/docs/http/ngx_http_upstream_module.html)
- [System Design Primer — Load balancer](https://github.com/donnemartin/system-design-primer#load-balancer)
- Related: [Load balancers](01-load-balancers.md) · [Horizontal scaling](03-horizontal-scaling.md) · [Sharding](../05-databases/04-sharding-and-partitioning.md) · [Distributed cache case study](../13-case-studies/05-distributed-cache.md) · [Redis & distributed caching](../06-caching/04-redis-and-distributed-caching.md)
