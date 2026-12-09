# CAP Theorem (and PACELC)

> **Roadmap node(s):** CAP Theorem · **Level:** Intermediate · **Read time:** ~30 min
> **Prerequisites:** [Performance vs Scalability](../01-foundations/03-performance-vs-scalability.md) · Next: [Availability vs Consistency](02-availability-vs-consistency.md)

## 1. TL;DR
- **CAP** (Brewer's conjecture 2000, proved by Gilbert & Lynch 2002): in a distributed data store, during a **network partition (P)** you must choose between **Consistency (C)** and **Availability (A)**. You cannot have both *while partitioned*.
- **P is not optional.** Networks and nodes fail; you can't "give up" partition tolerance on a real multi-node system. So the real choice is **CP vs AP *when a partition happens*.**
- **C** in CAP means **linearizability** (every read sees the latest completed write — as if one copy), *not* the "C" in ACID. **A** means *every request to a non-failed node gets a non-error response* (not "high availability" in the SLA sense).
- **CP:** reject/stall some requests during a partition to avoid returning stale/divergent data (ZooKeeper, etcd, HBase, Spanner). **AP:** keep answering on both sides, reconcile later (Cassandra, DynamoDB, Riak, DNS).
- **PACELC** fixes CAP's blind spot: *if Partitioned, A vs C; Else (normal operation), Latency vs Consistency.* Even without partitions, stronger consistency costs latency.
- CAP is a **per-operation, per-feature** choice, not a global label for a product.

## 2. Why this matters in interviews
CAP is the most-name-dropped theorem in system design — and the most commonly *mis*-explained. Interviewers use it to check whether you (a) understand it precisely, (b) can map it to concrete products and *features* (payments vs likes), and (c) know its limits (PACELC, tunable consistency). It shows up in [distributed KV store](../13-case-studies/04-distributed-key-value-store.md), [payment systems](../13-case-studies/20-payment-system.md), [ticket booking](../13-case-studies/19-ticket-booking-bookmyshow.md), [chat](../13-case-studies/11-chat-system-whatsapp.md), and anywhere you pick SQL vs NoSQL ([SQL vs NoSQL](../05-databases/01-sql-vs-nosql.md)). Strong candidates say *"I'd pick CP for balances and AP for the feed"* — and explain what users see in each case.

## 3. Core concepts (from first principles)

### 3.1 The three properties — precisely

| Letter | Property | Precise meaning (Gilbert–Lynch) | Common misunderstanding |
|---|---|---|---|
| **C** | **Consistency** | **Linearizability**: all operations appear to execute atomically in some single global order consistent with real time; a read returns the most recent completed write | *Not* ACID consistency (invariants/constraints), and not "eventually consistent" |
| **A** | **Availability** | **Every request received by a non-failing node must eventually return a (non-error) response** — no matter how many nodes are partitioned away | Not "99.99% uptime"; it's about the *protocol's guarantee* during failures |
| **P** | **Partition tolerance** | System continues to operate despite arbitrary message loss/delay between nodes (network split) | Not a feature you "choose" — it's a *fact of life* |

> **Analogy — two bank branches and a cut phone line.** Branch A and Branch B share one customer ledger and talk by phone. The line is cut (partition). A customer at Branch A asks for money. (**CP**) Branch A refuses until the line returns: no wrong balance, but the customer is turned away (not available). (**AP**) Branch A pays out based on what it knows; Branch B might do the same for the customer's spouse — the account can be overdrawn and must be reconciled later (inconsistent, but both customers got service).

### 3.2 Why you can't have all three — the intuition
Take two replicas, `N1` and `N2`, both holding `x = 0`. A partition separates them. A client writes `x = 1` to `N1`; another client then reads `x` from `N2`.
- If `N2` **responds** (available), it must return `0` — stale → violates **C**.
- If `N2` **refuses/waits** for `N1`, it isn't answering → violates **A**.
- It can't consult `N1` — the partition blocks communication. Hence **C or A**, not both.

```mermaid
sequenceDiagram
    participant W as Writer
    participant N1 as Node N1
    participant N2 as Node N2
    participant R as Reader
    Note over N1,N2: x = 0 on both
    Note over N1,N2: PARTITION - N1 and N2 cannot talk
    W->>N1: write x = 1
    N1-->>W: ack (N1 has x = 1)
    R->>N2: read x
    alt CP choice
        N2-->>R: error / timeout (refuses stale answer)
    else AP choice
        N2-->>R: x = 0 (stale but available)
    end
```

### 3.3 "CA" systems — a myth in a distributed setting
A "CA" system would be consistent *and* available *but not partition tolerant* — i.e. it works only if the network never fails. A **single-node RDBMS** is "CA" trivially (there is no network between replicas). The moment you add a second node over a real network, partitions are possible, so you are CP or AP. As Brewer later noted (2012, "CAP Twelve Years Later"), the "2 of 3" framing is misleading: partitions are rare, the choice is only forced *during* them, and the choice is **per-operation and graded**, not binary.

### 3.4 What each side does during a partition

| | **CP** (consistency over availability) | **AP** (availability over consistency) |
|---|---|---|
| Minority partition | Stops serving (or serves reads-only/with errors) | Keeps serving reads **and writes** |
| Majority partition | Continues (has quorum) | Continues |
| Write acceptance | Only with quorum / leader | Anywhere (sloppy quorum, hinted handoff) |
| After heal | Nothing to reconcile (never diverged) | **Reconcile**: last-write-wins, vector clocks, CRDTs, app-level merge |
| User experience | Errors/timeouts for some users | Possibly stale or conflicting data |
| Example products | ZooKeeper, etcd, Consul (default), HBase, MongoDB (majority write concern), Spanner, CockroachDB | Cassandra, DynamoDB (default), Riak, Couchbase, DNS, CouchDB |

### 3.5 Beyond CAP: PACELC (Daniel Abadi, 2010/2012)
CAP says nothing about the **normal, no-partition case** — which is 99.9%+ of the time. PACELC adds:

> **If Partition → choose Availability or Consistency; Else → choose Latency or Consistency.**

Even without a partition, replication forces a choice: wait for replicas to acknowledge (consistent, slower) or return after the local write (fast, replicas may lag).

| System | If Partition (PAC) | Else (ELC) | Class | Note |
|---|---|---|---|---|
| Dynamo (paper), Cassandra, Riak | A | L | **PA/EL** | Fast & available; tunable via quorum levels |
| MongoDB (default config, historically) | A | C | PA/EC | Primary reads consistent; failover can lose acked writes with weak write concern (version/config dependent) |
| HBase / Bigtable, VoltDB, H-Store | C | C | **PC/EC** | Prioritise correctness |
| Google Spanner, CockroachDB, FaunaDB | C | C | **PC/EC** | Pays latency for TrueTime/consensus ([consensus](../12-distributed-systems-advanced/01-consensus-paxos-raft.md), [clocks](../12-distributed-systems-advanced/03-time-clocks-and-ordering.md)) |
| Yahoo PNUTS | C | L | PC/EL | Per-record timeline consistency |
| Cosmos DB, DynamoDB (consistent reads), Cassandra (QUORUM) | tunable | tunable | tunable | Choose per request |

*Classifications vary with configuration and version; treat as guides, not facts about a product.*

## 4. How it works

### 4.1 Quorum-based tuning (the dial between AP and CP)
With replication factor **N**, a write waits for **W** acks and a read contacts **R** replicas. If **R + W > N**, read and write quorums overlap by at least one replica ⇒ reads see the latest write (strong-ish consistency; subject to caveats like sloppy quorums, clock-skew/LWW, concurrent writes). Details in [consistency patterns](03-consistency-patterns.md).

| N | W | R | R+W>N? | Behaviour |
|---|---|---|---|---|
| 3 | 1 | 1 | ❌ (2) | Fastest, weakest — AP/eventual |
| 3 | 2 | 2 | ✅ (4) | Quorum — tolerates 1 node failure, consistent reads |
| 3 | 3 | 1 | ✅ (4) | Strong writes, fast reads; one down node blocks writes |
| 3 | 1 | 3 | ✅ (4) | Fast writes, slow reads; one down node blocks reads |

### 4.2 Partition behaviour in a quorum system (N=3, W=2, R=2)

```mermaid
flowchart LR
    subgraph Majority["Majority side (2 replicas)"]
      A1["Replica A"]
      A2["Replica B"]
    end
    subgraph Minority["Minority side (1 replica)"]
      A3["Replica C"]
    end
    Cl1["Client 1"] --> A1
    Cl2["Client 2"] --> A3
    A1 -. "network partition" .- A3
    A2 -. "network partition" .- A3
```
- Client 1 can reach 2 replicas ⇒ W=2/R=2 satisfied ⇒ **serves reads and writes** (CP behaviour preserved).
- Client 2 reaches 1 replica ⇒ cannot meet W=2/R=2 ⇒ **gets an error** (sacrifices A).
- If config were W=1/R=1 (AP): Client 2 would succeed locally, divergence possible, resolved after heal ([conflict resolution](../12-distributed-systems-advanced/06-gossip-quorum-crdt-and-cdc.md)).

### 4.3 Partition lifecycle (Brewer's 3-step view)
```mermaid
flowchart LR
    D["1. Detect partition (timeouts, failure detector)"] --> M["2. Enter partition mode: limit operations OR accept divergence"]
    M --> R["3. Recover: merge state, compensate, fix invariants"]
```
Real designs choose *per operation*: during partition, allow reads (maybe stale) but block risky writes; allow "add to cart" (merge later) but block "charge card".

## 5. Real-world examples
- **Amazon Dynamo (2007 paper) & the shopping cart:** designed AP — the cart must always accept "add item", even during failures. Conflicts (two divergent carts) are merged by union (an "add wins" policy), occasionally resurrecting a deleted item — a conscious business trade-off. ([Dynamo paper](https://www.allthingsdistributed.com/files/amazon-dynamo-sosp2007.pdf))
- **Google Spanner:** CP at the core (Paxos groups + TrueTime for external consistency). Eric Brewer's follow-up argued Spanner is "effectively CA" in *practice*: Google's private global network makes partitions so rare that availability is >5 nines, while formally it is CP ([Spanner, TrueTime & the CAP Theorem](https://research.google/pubs/spanner-truetime-and-the-cap-theorem/)).
- **ZooKeeper / etcd:** CP coordination services — they refuse writes without a quorum because leader election, locks and config require correctness over availability ([consensus](../12-distributed-systems-advanced/01-consensus-paxos-raft.md)).
- **Cassandra:** AP by default (`ONE`/`LOCAL_QUORUM`), tunable to CP-like with `QUORUM`/`ALL` for reads+writes; uses hinted handoff, read repair, anti-entropy to converge.
- **DNS:** AP at global scale — caches serve stale records until TTL expiry; updates propagate eventually ([DNS](../03-networking-dns-cdn/01-domain-name-system.md)).
- **Banking/ATMs:** an ATM that loses connectivity to the core bank may still dispense a limited amount (AP with a *bounded risk* policy) and reconcile later — "apology-based" computing; compare with an inventory system that must not oversell.
- **Kubernetes control plane:** uses etcd (CP) — if etcd loses quorum, the cluster can't change state (running pods continue, no new scheduling).
- **Jepsen** (Kyle Kingsbury) tests real databases against their claimed consistency under partitions and has exposed many violations — a reminder that marketing labels ≠ guarantees ([jepsen.io](https://jepsen.io/)).

## 6. Hands-on example — simulating CP vs AP during a partition

```python
# cap_sim.py  -  run: python3 cap_sim.py
from dataclasses import dataclass, field

@dataclass
class Replica:
    name: str
    value: int = 0
    version: int = 0
    reachable_peers: set = field(default_factory=set)

class Cluster:
    def __init__(self, mode: str):            # mode: "CP" or "AP"
        self.mode = mode
        self.nodes = {n: Replica(n) for n in ("A", "B", "C")}
        self.heal()

    def heal(self):
        for n in self.nodes.values():
            n.reachable_peers = set(self.nodes) - {n.name}

    def partition(self, minority: str):
        for name, node in self.nodes.items():
            if name == minority:
                node.reachable_peers = set()
            else:
                node.reachable_peers = set(self.nodes) - {name, minority}

    def _quorum_reachable(self, node: Replica) -> bool:
        return 1 + len(node.reachable_peers) >= 2         # majority of 3

    def write(self, via: str, value: int):
        n = self.nodes[via]
        if self.mode == "CP" and not self._quorum_reachable(n):
            return f"WRITE via {via}: REJECTED (no quorum) -> unavailable, but consistent"
        n.value, n.version = value, n.version + 1
        for p in n.reachable_peers:                        # replicate to reachable peers only
            self.nodes[p].value, self.nodes[p].version = value, n.version
        return f"WRITE via {via}: OK value={value}"

    def read(self, via: str):
        n = self.nodes[via]
        if self.mode == "CP" and not self._quorum_reachable(n):
            return f"READ  via {via}: REJECTED (no quorum)"
        return f"READ  via {via}: value={n.value} (v{n.version})"

for mode in ("CP", "AP"):
    print(f"\n=== {mode} ===")
    c = Cluster(mode)
    print(c.write("A", 1))
    c.partition(minority="C")                    # C is cut off from A and B
    print(c.write("A", 2))                       # majority side
    print(c.read("C"))                           # minority side
    print(c.write("C", 99))                      # minority side write
    print(c.read("A"), "|", c.read("C"))         # AP: divergent values!
```

Actual output:

```text
=== CP ===
WRITE via A: OK value=1
WRITE via A: OK value=2
READ  via C: REJECTED (no quorum)
WRITE via C: REJECTED (no quorum) -> unavailable, but consistent
READ  via A: value=2 (v2) | READ  via C: REJECTED (no quorum)

=== AP ===
WRITE via A: OK value=1
WRITE via A: OK value=2
READ  via C: value=1 (v1)          <- stale read
WRITE via C: OK value=99
READ  via A: value=2 (v2) | READ  via C: value=99 (v2)   <- divergence!
```

In **CP** mode the minority node `C` rejects reads and writes; in **AP** mode it serves a stale read, accepts a conflicting write, and the replicas diverge (`2` vs `99` at the same version) — to be reconciled after healing (last-write-wins, vector clocks, CRDT merge).

## 7. Trade-offs & decision guide

| Requirement / data | Lean | Rationale |
|---|---|---|
| Money movement, ledgers, inventory counts, seat/ticket allocation | **CP** | Wrong answer is costlier than "try again" |
| Leader election, locks, config, service discovery | **CP** (consensus) | Split-brain is catastrophic |
| Social feeds, likes, view counts, recommendations | **AP** | Staleness is invisible; downtime is visible |
| Shopping cart, user session, presence | **AP** (+ merge) | Always accept writes; reconcile |
| Search index, analytics, caches | **AP** | Eventual freshness is fine |
| User profile edit | AP with **read-your-writes** | Users must see their own change ([consistency patterns](03-consistency-patterns.md)) |
| Multi-region, latency critical | **PA/EL** with local reads; strong only where required | Cross-region sync = 100+ ms per write |

**Heuristic:** *CP when "wrong" is expensive; AP when "down" is expensive.* Decide **per feature**, document the user-visible anomaly, and provide a **reconciliation** plan.

## 8. Common pitfalls & anti-patterns
- ❌ **"Pick any two of three."** You don't choose P; you choose C or A *during a partition*.
- ❌ **Calling a system "CA"** in a multi-node deployment.
- ❌ **Confusing CAP-C with ACID-C** (linearizability vs invariant preservation) — and ACID-I (isolation) is different again ([transactions](../05-databases/07-transactions-and-isolation.md)).
- ❌ **Labeling a whole database "AP" or "CP"** — most are tunable per request; e.g. Cassandra `QUORUM`, DynamoDB `ConsistentRead`.
- ❌ **Ignoring the no-partition trade-off (PACELC):** you still pay latency for strong consistency.
- ❌ **AP without a conflict-resolution strategy** — "eventually consistent" with last-write-wins silently loses data when clocks skew.
- ❌ **Treating partition as only "network cable cut"**: also includes GC pauses, overloaded nodes, asymmetric routing, slow disks — anything that makes a node *look* dead.
- ❌ **Assuming CP means "never wrong"** — bugs, clock assumptions and misconfigured quorums (see Jepsen reports) still violate guarantees.
- ⚠️ **Availability in CAP ≠ SLA uptime** — a CP system can still show 99.99% measured availability because partitions are rare.

## 9. Interview question bank

| # | Question | Level | Where it shows up | What a strong answer covers |
|---|---|---|---|---|
| 1 | State the CAP theorem. | Beginner | Any NoSQL discussion | C, A, P definitions; "during a partition choose C or A" |
| 2 | Why can't a distributed system be CA? | Beginner | Follow-up | Partitions are unavoidable; CA = single node |
| 3 | What does "C" mean in CAP vs in ACID? | Intermediate | Gotcha question | Linearizability vs constraint/invariant preservation |
| 4 | Give examples of CP and AP systems and justify. | Beginner | Database selection | ZooKeeper/HBase/Spanner vs Cassandra/Dynamo/DNS; reason by behaviour |
| 5 | Which would you choose for a banking ledger? A social feed? | Beginner | Scenario | CP vs AP; user-visible consequences |
| 6 | What is PACELC and why does it matter? | Intermediate | Senior screens | Normal-operation latency vs consistency; PA/EL, PC/EC examples |
| 7 | How do quorums (R+W>N) relate to CAP? | Intermediate | KV store design | Overlap guarantee; tuning; sloppy quorum caveat |
| 8 | What happens in Cassandra during a partition with `QUORUM` vs `ONE`? | Advanced | Cassandra/Dynamo | Minority loses availability w/ QUORUM; ONE keeps serving, diverges, read repair |
| 9 | Is Spanner "CA"? | Advanced | Deep-dive | CP formally; Brewer's "effectively CA"; private network + TrueTime |
| 10 | How would you design the system so different features have different CAP trade-offs? | Advanced | Architecture | Per-operation consistency; separate stores; read-your-writes; sagas |
| 11 | How do AP systems reconcile conflicting writes after a partition heals? | Intermediate | Dynamo-style | LWW, vector clocks, CRDTs, app merge, anti-entropy/Merkle trees |
| 12 | What is split-brain and how do you prevent it? | Intermediate | HA/failover | Two leaders; quorum, fencing tokens, STONITH, consensus |
| 13 | What is a network partition in practice? Give non-obvious causes. | Intermediate | Reliability | GC pauses, switch failures, misconfig, overloaded nodes, asymmetric partitions |
| 14 | Can you have strong consistency and high availability in practice? | Advanced | Debate | Multi-AZ consensus, 5 nines possible because P is rare; cost = latency |
| 15 | Your multi-region DB must stay writable if a region is isolated. What do you do? | Advanced | Multi-region | Active-active w/ CRDT/LWW, region ownership, conflict policy; or accept CP unavailability for minority |
| 16 | How does a CP system behave from a client's perspective during a partition? | Intermediate | Client design | Errors/timeouts; retries with backoff; idempotency; fall back to read-only |
| 17 | Is eventual consistency acceptable for inventory? | Advanced | E-commerce | Overselling risk; reservation + strong consistency at commit; compensation |
| 18 | Critique CAP: what does it not tell you? | Advanced | Staff-level | Latency, partial failures, degrees of consistency/availability, durability, PACELC |

## 10. Worked answers

### Q: Explain CAP and then classify a system you would build — a payments ledger *and* a social feed.

**Model answer.**
1. **CAP:** in a replicated store, when the network partitions, I can either keep *consistency* (every read sees the latest write — linearizability) by refusing some requests, or keep *availability* (every non-failed node answers) by risking stale/divergent data. Partitions are inevitable, so the real decision is C vs A *during* a partition.
2. **Ledger → CP.** Double-spend or a wrong balance is unacceptable. Use a consensus-backed or single-leader store with synchronous replication (e.g. Postgres with sync standby, Spanner/CockroachDB). During a partition the minority side rejects transactions; clients see errors/timeouts and retry with an **idempotency key** ([idempotent ops](../07-asynchronism/04-idempotent-operations.md)). Cost: some unavailability and higher write latency (cross-AZ quorum 1–3 ms; cross-region 50–150 ms).
3. **Feed → AP.** A like count that's 3 s stale harms nobody; a feed that is down harms everyone. Use replicated, eventually consistent stores/caches (Cassandra/DynamoDB/Redis replicas), accept writes anywhere, converge via anti-entropy. Cost: temporary anomalies (a post appears late, duplicate counts to be reconciled).
4. **Both in one product:** separate stores per bounded context; keep the CP footprint small. Provide **read-your-writes** for the user's own actions so staleness is invisible to them ([consistency patterns](03-consistency-patterns.md)).
5. **PACELC:** even without partitions the ledger pays latency (sync replication) while the feed chooses low latency (async replicas).

**Follow-ups.**
- *What exactly do users of the CP ledger see?* Failure of some requests (503/timeout); money doesn't move; retry is safe due to idempotency.
- *How would the feed reconcile conflicts?* For counters use CRDT G-counters or summation of per-region increments; for edits use LWW with hybrid logical clocks ([clocks](../12-distributed-systems-advanced/03-time-clocks-and-ordering.md)).

### Q: "Why can't a distributed system be CA?" and "Is Spanner CA?"

**Model answer.** "CA" would require that the network never partitions. On a real network, messages are delayed/lost, nodes pause (GC), switches fail. If the system is replicated across nodes, a partition *will* eventually happen, and then it must either refuse (lose A) or diverge (lose C). So any distributed system is effectively CP or AP; a single-node database is trivially "CA" because there's no replication over a network.
**Spanner** is *formally CP*: it uses Paxos replication per split and TrueTime-based commit-wait to give external consistency; if the majority of a Paxos group is unreachable it stops accepting writes. Brewer's argument is that Google's private, redundantly-routed network makes partitions rare enough that Spanner's *measured* availability (>99.999%) behaves like "CA" for users — so the practical lesson is: **CAP constrains the behaviour *during* a partition, not the average uptime.**

**Follow-ups.**
- *So can I buy consistency and availability by owning the network?* You reduce the *frequency* of partitions, not eliminate the need to choose. Plus, you still pay latency (commit wait ~ 7 ms in TrueTime era; cross-region RTT).
- *What can other companies do?* Multi-AZ consensus clusters in one region give high availability with strong consistency; cross-region strong consistency costs round-trip time.

### Q: What is PACELC, and how would you use it to choose between DynamoDB-style and Spanner-style stores?

**Model answer.** PACELC = *if Partition: Availability vs Consistency; Else: Latency vs Consistency.* CAP only speaks about partitions; PACELC notes that **replication always forces a latency–consistency trade-off, even in healthy operation** — waiting for replica acks costs time.
- **Dynamo-style (PA/EL):** writes ack after W replicas (often 1–2) and reads can hit any replica ⇒ single-digit-ms latency, always writable, eventual consistency; conflicts resolved by LWW/vector clocks. Good for carts, sessions, feeds, IoT, high-write workloads, multi-region active-active.
- **Spanner-style (PC/EC):** every write goes through Paxos majority and commit-wait ⇒ tens of ms for multi-region, but linearizable multi-row/multi-shard transactions and no conflict handling in the app. Good for financial, inventory, metadata systems where invariants matter.
Choose by **feature requirements**: if invariants cross rows (balance ≥ 0) ⇒ PC/EC; if latency/availability dominate and conflicts are mergeable ⇒ PA/EL. Many systems use both.

**Follow-ups.**
- *Can DynamoDB be strongly consistent?* Yes per-read (`ConsistentRead=true`) in a single region; global tables are eventually consistent across regions (LWW) — configuration changes the PACELC label.
- *Cost angle?* Strong consistency uses leader/quorum paths ⇒ fewer reads per second per $; eventual reads are cheaper (DynamoDB charges half for eventually consistent reads).

### Q: A multi-region app must keep accepting writes if one region is isolated. What do you design?

**Model answer.** That's an **AP requirement** for at least some data. Steps: (1) classify data by invariants; (2) for *mergeable* data use active-active replication with conflict-free types — CRDT counters/sets, "add-wins" carts, or LWW with HLC timestamps; (3) for *invariant* data (balances, unique usernames) assign a **home region per entity** (single-writer ownership); the isolated region may only *read* or queue intents for it (e.g., "pending" status), then apply after heal; (4) use **sagas/compensations** to reverse operations that violated invariants post-hoc ([saga](../12-distributed-systems-advanced/02-distributed-transactions-saga-2pc.md)); (5) detect partitions via health checks + consensus on a small control plane; (6) test with fault injection (Jepsen, chaos).

**Follow-ups.**
- *What about unique constraints (usernames)?* They need coordination; route to a home region or use a globally consistent store for that tiny dataset; accept latency on signup only.
- *How do users perceive it?* Pending states, "we'll confirm shortly", occasionally an apology/refund — design the UX for it.

## 11. Interviewer's perspective
- **What they probe:** precision about definitions, ability to map to real products and features, knowledge of PACELC/tunable consistency, and honesty about CAP's limits.
- 🟢 **Green flags:** "P isn't optional — it's CP vs AP during a partition"; distinguishes C in CAP vs ACID; decides **per feature**; mentions PACELC/latency; explains what users experience; names reconciliation tools (vector clocks, CRDT, LWW pitfalls); knows R+W>N.
- 🔴 **Red flags:** "pick two of three"; "MongoDB is CP, full stop"; no mention of what users see; "CA" for a replicated system; confusing availability with uptime; no conflict-resolution story for AP.
- **Typical follow-up chain:** "Which side do you pick for this feature?" → "What do users see?" → "How do you reconcile after heal?" → "What if no partition — any trade-off?" (PACELC) → "How do you test it?" (fault injection).

## 12. Cheat sheet
- **CAP:** during a partition, choose **C** (linearizable, may reject) or **A** (always answer, may be stale). **P is a given.**
- CAP-C = **linearizability**; ACID-C = constraints/invariants.
- **CP:** ZooKeeper, etcd, HBase, Spanner. **AP:** Cassandra, Dynamo, Riak, DNS.
- **PACELC:** Partition → A/C; Else → **L**atency/**C**onsistency.
- **R + W > N** ⇒ quorum overlap ⇒ read sees latest write (with caveats).
- Choose **per feature**: money/inventory = CP; feeds/likes/carts = AP.
- AP needs a **merge strategy**: LWW (lossy), vector clocks, CRDTs.
- Partitions are rare but real (GC pauses, switch bugs, misconfig, cloud AZ issues).

## 13. Further reading
- Eric Brewer, [CAP Twelve Years Later: How the "Rules" Have Changed](https://www.infoq.com/articles/cap-twelve-years-later-how-the-rules-have-changed/) (IEEE Computer, 2012).
- Gilbert & Lynch, *Brewer's Conjecture and the Feasibility of Consistent, Available, Partition-Tolerant Web Services* (2002).
- Daniel Abadi, [Consistency Tradeoffs in Modern Distributed Database System Design (PACELC)](https://www.cs.umd.edu/~abadi/papers/abadi-pacelc.pdf).
- Martin Kleppmann, [*Please stop calling databases CP or AP*](https://martin.kleppmann.com/2015/05/11/please-stop-calling-databases-cp-or-ap.html).
- DeCandia et al., [Dynamo: Amazon's Highly Available Key-value Store](https://www.allthingsdistributed.com/files/amazon-dynamo-sosp2007.pdf).
- [System Design Primer – CAP theorem](https://github.com/donnemartin/system-design-primer#cap-theorem) · [Karan Pratap Singh – CAP](https://github.com/karanpratapsingh/system-design)
- [Jepsen analyses](https://jepsen.io/analyses)
- Next in this module: [Availability vs Consistency](02-availability-vs-consistency.md) · [Consistency patterns](03-consistency-patterns.md)
