# Consensus: Paxos, Raft, ZooKeeper/etcd, Split-Brain & Fencing

> **Roadmap node(s):** Leader Election, Replication, Consistency (deep dive) · **Level:** Advanced · **Read time:** ~35 min
> **Prerequisites:** [CAP theorem](../02-cap-consistency-availability/01-cap-theorem.md), [Consistency patterns](../02-cap-consistency-availability/03-consistency-patterns.md), [DB replication](../05-databases/03-replication.md), [Availability patterns](../02-cap-consistency-availability/04-availability-patterns.md)

## 1. TL;DR

- **Consensus** = getting a group of unreliable machines to agree on *one value* (or one ordered log of values), even when some crash and the network drops/delays/reorders messages.
- It needs a **majority quorum**: a cluster of `2f+1` nodes tolerates `f` crash failures (3 → 1, 5 → 2, 7 → 3). Any two majorities overlap in at least one node — that single overlap is what makes every consensus algorithm safe.
- **Paxos** is the original (single-decree: *prepare/promise* then *accept/accepted*); **Multi-Paxos** repeats it for a log. **Raft** is an equivalent but *understandable* design: strong leader, terms, randomized election timeouts, log replication, safety via the *election restriction*.
- You almost never implement consensus yourself — you **use** it through **etcd / ZooKeeper / Consul** (for config, leader election, locks, metadata) or databases built on it (Spanner, CockroachDB, TiKV, Kafka KRaft).
- **Split-brain** (two nodes both believe they are leader) is the failure consensus exists to prevent. Where you can't use consensus end to end, use **fencing tokens** so a stale leader's writes are rejected.
- **FLP impossibility**: in a purely asynchronous network, no deterministic algorithm guarantees termination if even one node can crash. Practical systems keep *safety* always and get *liveness* via timeouts/randomization.

## 2. Why this matters in interviews

Consensus is the "hidden floor" under many designs. Interviewers rarely ask "implement Raft" — they ask *"what happens when your primary dies?"*, *"how do you avoid two leaders?"*, *"how does your lock service stay correct?"* A senior answer names the mechanism (term/epoch, majority vote, fencing) instead of saying "we use ZooKeeper".

Typical entry points:

- [Distributed key-value store](../13-case-studies/04-distributed-key-value-store.md) — strong-consistency mode, per-shard Raft groups.
- [Distributed lock service](../13-case-studies/25-distributed-lock-service.md) and [distributed message queue](../13-case-studies/23-distributed-message-queue-kafka.md) — controller / metadata election.
- [Payment system](../13-case-studies/20-payment-system.md) and [stock exchange](../13-case-studies/34-stock-exchange.md) — replicated state machines for the sequencer / ledger.
- Any "database failover" follow-up from [replication](../05-databases/03-replication.md).

What interviewers want to hear: *quorum overlap*, *terms/epochs*, *why a minority partition cannot make progress*, *why the leader must also check it is still leader*, and *the trade-off: consensus costs a network round-trip to a majority on every write*.

## 3. Core concepts (from first principles)

### 3.1 The problem

Three servers each hold a copy of an account balance. A client says "set balance = 50", another says "set balance = 70" at the same time. Servers can crash and messages can be delayed. We want: **(a) agreement** — every server that decides, decides the same value; **(b) validity** — the decided value was actually proposed; **(c) termination** — eventually they decide (liveness). A **replicated state machine** applies the same deterministic commands in the same order on every replica, so they stay identical. Consensus is the tool that agrees on that *order* — the replicated **log**.

### 3.2 Failure model

| Assumption | Meaning |
|---|---|
| Crash-recovery | Nodes can stop and restart (keeping *persistent* state on disk). |
| Asynchronous / partially synchronous network | Messages can be lost, duplicated, delayed, reordered. Eventually "well-behaved enough". |
| **Non-Byzantine** | Nodes don't lie. (Byzantine tolerance — PBFT, blockchains — needs `3f+1` nodes and is a different topic.) |

### 3.3 Why a majority?

Any two sets of size > N/2 intersect. If a value was **chosen** by a majority, then any *later* majority (e.g. for the next election) contains at least one node that knows about it — so the new leader can discover it. This is the same logic as `R + W > N` in [quorum systems](06-gossip-quorum-crdt-and-cdc.md), except consensus also fixes a **single total order** and prevents two competing decisions.

### 3.4 Paxos intuition (Lamport, *Paxos Made Simple*)

Roles: **proposers**, **acceptors**, **learners** (one process can play all three). Single-decree Paxos picks *one* value:

1. **Phase 1a – Prepare(n):** a proposer picks a unique, increasing proposal number `n` and asks a majority of acceptors: *"promise not to accept anything numbered < n, and tell me what you've already accepted."*
2. **Phase 1b – Promise:** an acceptor that hasn't promised a higher number promises, and returns the highest-numbered proposal it has already **accepted** (if any).
3. **Phase 2a – Accept(n, v):** if the proposer got promises from a majority, it must propose **the value of the highest-numbered accepted proposal reported**, or its own value if none was reported. *(This rule is the entire safety argument: a value that may already be chosen can't be overwritten.)*
4. **Phase 2b – Accepted:** acceptors accept unless they've promised a higher `n`. When a majority accepts `(n, v)`, `v` is **chosen**.

Two proposers can keep pre-empting each other (**dueling proposers** → livelock), which is why real systems elect a *distinguished proposer* (a leader) — **Multi-Paxos** skips phase 1 for subsequent log slots while the leader is stable. Paxos is notoriously hard to turn into a full system (log gaps, membership, snapshots — see Google's [*Paxos Made Live*](https://research.google.com/archive/paxos_made_live.html)). Raft is essentially "Multi-Paxos with all the missing engineering decided and written down".

### 3.5 Raft in one page

Raft decomposes consensus into three sub-problems: **leader election**, **log replication**, **safety**. Every node is a *follower*, *candidate* or *leader*. Time is divided into **terms** (monotonically increasing integers — a logical clock for leadership). At most one leader per term.

```mermaid
stateDiagram-v2
    [*] --> Follower
    Follower --> Candidate: election timeout, no heartbeat
    Candidate --> Candidate: split vote, timeout, new term
    Candidate --> Leader: votes from majority
    Candidate --> Follower: sees higher term or current leader
    Leader --> Follower: sees higher term
```

**Leader election.**
- Followers expect heartbeats (empty `AppendEntries`). With none for a randomized **election timeout** (e.g. 150–300 ms), a follower increments its term, votes for itself, and sends `RequestVote` to all.
- A node grants **at most one vote per term** (first come, first served, persisted to disk) and only if the candidate's log is **at least as up to date** as its own (compare last log term, then last log index). This **election restriction** guarantees the winner holds every committed entry.
- A candidate wins with a majority → becomes leader and immediately sends heartbeats. Split votes → everyone times out again with *different* random timeouts; one usually wins next time.

**Log replication.**
- Clients talk to the leader. The leader appends the command to its log, sends `AppendEntries(prevLogIndex, prevLogTerm, entries, leaderCommit)` to followers.
- A follower accepts only if its log contains an entry at `prevLogIndex` with term `prevLogTerm` (the **log matching property**); otherwise it rejects and the leader backs up `nextIndex` for that follower until logs match, then overwrites the follower's conflicting suffix.
- An entry is **committed** once stored on a majority; the leader then advances `commitIndex`, applies it to its state machine, replies to the client, and tells followers the new commit index in later `AppendEntries`.
- **Subtle rule (§5.4.2):** a leader never commits entries from *previous* terms by counting replicas; it commits a current-term entry and the earlier ones become committed indirectly. Otherwise an old entry on a majority can still be overwritten (the famous Figure 8 scenario).

**Safety properties** (all proven in the paper): *Election Safety* (≤ 1 leader per term), *Leader Append-Only*, *Log Matching*, *Leader Completeness* (a committed entry is in every later leader's log), *State Machine Safety*.

**Membership change.** Switching directly from the old config to a new one can create two disjoint majorities (split-brain). Raft offers **joint consensus** (a transitional config `C_old,new` requiring majorities from both) and the simpler, widely implemented **single-server change** (add/remove one node at a time, so majorities always overlap). **Snapshots/log compaction** keep the log bounded; slow followers get an `InstallSnapshot`.

**Reads.** Reading from the leader's local state can return stale data if it was just deposed. Linearizable reads use **ReadIndex** (leader confirms leadership with a heartbeat round, then serves at its commit index) or **leader leases** (relies on bounded clock drift — see [time & clocks](03-time-clocks-and-ordering.md)). Follower reads are faster but only sequentially/eventually consistent unless they ask the leader for the read index.

### 3.6 Raft vs Paxos vs ZAB

| | Paxos / Multi-Paxos | Raft | ZAB (ZooKeeper) |
|---|---|---|---|
| Leader | Optional optimization | **Mandatory, strong** | Mandatory (primary-backup flavour) |
| Epoch | Proposal number | Term | Epoch (`zxid` high bits) |
| Log gaps | Allowed | **Not allowed** (contiguous) | Not allowed |
| Understandability | Low | High (design goal) | Medium |
| Used in | Chubby, Spanner (Paxos groups), Megastore | etcd, Consul, CockroachDB, TiKV, Kafka KRaft, RethinkDB | ZooKeeper |

## 4. How it works

### 4.1 A write through Raft (5 nodes)

```mermaid
sequenceDiagram
    participant C as Client
    participant L as Leader (n3)
    participant F1 as Follower n1
    participant F2 as Follower n2
    participant F3 as Follower n4
    C->>L: set x=3
    L->>L: append to local log (index 3, term 1) + fsync
    par replicate
        L->>F1: AppendEntries(prev=2, entries=[x=3])
        L->>F2: AppendEntries(prev=2, entries=[x=3])
        L->>F3: AppendEntries(prev=2, entries=[x=3])
    end
    F1-->>L: success
    F2-->>L: success
    Note over L: 3 of 5 (self + 2) = majority, entry committed
    L->>L: apply to state machine
    L-->>C: OK
    L->>F1: next heartbeat carries leaderCommit=3
```

Latency of a write ≈ **1 disk fsync on the leader + 1 round trip to the *fastest majority*** (the slowest minority doesn't matter). In a 5-node cluster spanning three regions, that is at least the RTT to the second-nearest region — which is why cross-region consensus is expensive and Spanner/Cockroach let you pin leaders near users.

### 4.2 Split-brain, partitions and why a minority cannot lead

```mermaid
flowchart LR
    subgraph P1["Partition A: 2 nodes (minority)"]
      A1["n1 (old leader, term 4)"]
      A2["n2"]
    end
    subgraph P2["Partition B: 3 nodes (majority)"]
      B1["n3"]
      B2["n4"]
      B3["n5"]
    end
    P2 -->|"elects new leader, term 5"| B1
    A1 -.->|"cannot reach quorum: writes never commit"| P1
```

The old leader may *believe* it is leader for a while, but it can never reach a majority, so nothing it accepts commits. When the partition heals it sees term 5 > 4 and steps down; its uncommitted entries are overwritten. **Clients** that were talking to the stale leader get timeouts — which is why the client must treat a timeout as "unknown outcome" and use idempotent retries ([idempotent operations](../07-asynchronism/04-idempotent-operations.md)).

### 4.3 Fencing when consensus isn't in the data path

The leader elected by ZooKeeper/etcd is a *claim*; the actual storage (a database, S3, a file server) may not take part in the consensus. A leader that is paused (GC, VM freeze) can wake up believing it is still leader and write after its successor already did. Fix: every election returns a **monotonically increasing token** (Raft term, ZooKeeper `zxid`/`czxid`, etcd `mod_revision`, or a lock-service counter); the *resource* remembers the highest token it has seen and **rejects lower ones**. A runnable demo is in [05-distributed-locking-and-id-generation](05-distributed-locking-and-id-generation.md#6-hands-on-example). Related fencing: **STONITH** ("shoot the other node in the head") — power off or revoke storage access of the old primary before promoting a new one.

### 4.4 ZooKeeper and etcd in practice

| Capability | ZooKeeper | etcd |
|---|---|---|
| Consensus | ZAB | Raft |
| Data model | Hierarchical znodes (persistent, **ephemeral**, sequential) | Flat key-value with revisions, **leases** |
| Change notification | One-shot watches (re-register) | Streaming watch from a revision |
| Leader election recipe | Create ephemeral-sequential znode; lowest sequence is leader; others watch their predecessor (avoids herd) | `Campaign` via lease-attached key with lowest create revision |
| Typical users | Kafka (legacy controller/metadata), HBase, Hadoop, Solr, older Storm | **Kubernetes** (all cluster state), CoreDNS, Cloud Foundry; Consul is a Raft-based sibling |
| Sweet spot | Small (~MBs) coordination metadata, **not** a general database | Same; recommended ≤ ~8 GB data, 3 or 5 members |

Use them for: service discovery, config, leader election, distributed locks/barriers, cluster membership, partition-to-node assignment. Don't use them for: high-throughput data, large blobs, hot counters. Run **3 or 5** nodes (odd; 7 only for extreme durability needs — more nodes make writes *slower*, not faster).

## 5. Real-world examples

- **Kubernetes** stores all cluster state in etcd; the API server is the only client. Controller managers and the scheduler use **leader election through a Lease object** so only one instance acts. ([etcd docs](https://etcd.io/docs/))
- **Kafka** historically used ZooKeeper for controller election and metadata; **KRaft mode** replaces it with a Raft quorum among controller nodes ([KIP-500](https://cwiki.apache.org/confluence/display/KAFKA/KIP-500%3A+Replace+ZooKeeper+with+a+Self-Managed+Metadata+Quorum)). Per-partition replication uses an ISR protocol, not Raft — see [Kafka](../07-asynchronism/05-kafka-and-event-streaming.md).
- **Google Chubby / Spanner** use Paxos (Chubby for coarse locks and naming; Spanner runs a Paxos group per tablet with a leader holding time-based leases). ([Chubby](https://static.googleusercontent.com/media/research.google.com/en//archive/chubby-osdi06.pdf), [Spanner](https://static.googleusercontent.com/media/research.google.com/en//archive/spanner-osdi2012.pdf))
- **CockroachDB / TiKV / YugabyteDB** shard data into ranges/regions, each a small **Raft group** (typically 3 replicas) — thousands of independent Raft groups per cluster ("multi-Raft").
- **GitHub, Oct 2018 incident:** a 43-second network partition between data centres caused MySQL orchestrator to promote a primary in the other site while the old one had unreplicated writes — a textbook split-brain/consistency incident that took over a day to fully recover from ([post-incident analysis](https://github.blog/news-insights/company-news/oct21-post-incident-analysis/)).

## 6. Hands-on example

A **toy Raft** (election + replication + commit rule) on a deterministic discrete-time simulator with random network latency (5–30 ms), node crash/recovery and the real election restriction. It is *not* production Raft (no persistence, snapshots or membership change) but it exhibits the real behaviours: randomized timeouts, terms, step-down on a higher term, log catch-up of a rejoining leader, and the "at most one leader per term" invariant. Verified with Python 3.10+.

```python
"""Toy Raft: leader election + log replication in a discrete-time simulator.
Not production code: no persistence, no snapshots, no membership change."""
import heapq
import random


class Node:
    def __init__(self, nid, cluster):
        self.id, self.c = nid, cluster
        self.term, self.voted_for, self.role = 0, None, "follower"
        self.log = []                      # list of (term, command); index = position+1
        self.commit = 0
        self.votes = 0
        self.next_index, self.match_index = {}, {}
        self.next_hb = 0
        self.reset_timer()

    def reset_timer(self):                 # randomized timeout breaks symmetry
        self.deadline = self.c.now + self.c.rng.randint(150, 300)

    def last(self):                        # (last_log_index, last_log_term)
        return len(self.log), (self.log[-1][0] if self.log else 0)

    def step_down(self, term):
        if term > self.term:
            self.term, self.voted_for = term, None
        self.role = "follower"

    def tick(self):
        if self.role == "leader":
            if self.c.now >= self.next_hb:
                self.broadcast_append()
        elif self.c.now >= self.deadline:
            self.start_election()

    def start_election(self):
        self.role, self.voted_for, self.votes = "candidate", self.id, 1
        self.term += 1
        self.reset_timer()
        idx, term = self.last()
        for p in self.c.peers(self.id):
            self.c.send(self.id, p, ("RV", self.term, idx, term))

    def broadcast_append(self):
        self.next_hb = self.c.now + 50
        for p in self.c.peers(self.id):
            prev = self.next_index[p] - 1
            prev_term = self.log[prev - 1][0] if prev > 0 else 0
            self.c.send(self.id, p, ("AE", self.term, prev, prev_term,
                                     self.log[prev:], self.commit))

    def on_message(self, src, m):
        kind, term = m[0], m[1]
        if term > self.term:               # any higher term => revert to follower
            self.step_down(term)
        if kind == "RV":
            _, _, c_idx, c_term = m
            my_idx, my_term = self.last()
            up_to_date = (c_term, c_idx) >= (my_term, my_idx)   # election restriction
            grant = (term == self.term and self.voted_for in (None, src) and up_to_date)
            if grant:
                self.voted_for = src
                self.reset_timer()
            self.c.send(self.id, src, ("RVR", self.term, grant))
        elif kind == "RVR":
            if self.role == "candidate" and term == self.term and m[2]:
                self.votes += 1
                if self.votes > self.c.n // 2:
                    self.become_leader()
        elif kind == "AE":
            _, _, prev, prev_term, entries, leader_commit = m
            if term < self.term:
                self.c.send(self.id, src, ("AER", self.term, False, 0))
                return
            self.role = "follower"
            self.reset_timer()
            ok = prev == 0 or (len(self.log) >= prev and self.log[prev - 1][0] == prev_term)
            if not ok:
                self.c.send(self.id, src, ("AER", self.term, False, 0))
                return
            for i, e in enumerate(entries):
                pos = prev + i
                if pos < len(self.log) and self.log[pos][0] != e[0]:
                    del self.log[pos:]     # conflicting suffix is overwritten
                if pos >= len(self.log):
                    self.log.append(e)
            self.commit = max(self.commit, min(leader_commit, prev + len(entries)))
            self.c.send(self.id, src, ("AER", self.term, True, prev + len(entries)))
        elif kind == "AER":
            if self.role != "leader" or term != self.term:
                return
            if m[2]:
                self.match_index[src] = max(self.match_index[src], m[3])
                self.next_index[src] = self.match_index[src] + 1
                for n in range(len(self.log), self.commit, -1):
                    replicas = 1 + sum(1 for p in self.c.peers(self.id)
                                       if self.match_index[p] >= n)
                    # only commit entries from the CURRENT term by counting (Raft §5.4.2)
                    if self.log[n - 1][0] == self.term and replicas > self.c.n // 2:
                        self.commit = n
                        break
            else:
                self.next_index[src] = max(1, self.next_index[src] - 1)

    def become_leader(self):
        self.role = "leader"
        for p in self.c.peers(self.id):
            self.next_index[p], self.match_index[p] = len(self.log) + 1, 0
        self.c.leaders.setdefault(self.term, set()).add(self.id)
        self.broadcast_append()


class Cluster:
    def __init__(self, n=5, seed=7):
        self.n, self.rng, self.now, self.q, self.seq = n, random.Random(seed), 0, [], 0
        self.down, self.leaders = set(), {}
        self.nodes = [Node(i, self) for i in range(n)]

    def peers(self, i):
        return [j for j in range(self.n) if j != i]

    def send(self, a, b, msg):
        if a in self.down or b in self.down:
            return
        self.seq += 1
        heapq.heappush(self.q, (self.now + self.rng.randint(5, 30), self.seq, a, b, msg))

    def run(self, ms):
        end = self.now + ms
        while self.now < end:
            self.now += 1
            while self.q and self.q[0][0] <= self.now:
                _, _, a, b, msg = heapq.heappop(self.q)
                if b not in self.down:
                    self.nodes[b].on_message(a, msg)
            for node in self.nodes:
                if node.id not in self.down:
                    node.tick()

    def leader(self):
        ls = [x for x in self.nodes if x.role == "leader" and x.id not in self.down]
        return max(ls, key=lambda x: x.term) if ls else None

    def propose(self, cmd):
        ld = self.leader()
        ld.log.append((ld.term, cmd))
        return ld

    def status(self, label):
        print(f"[t={self.now:5d}ms] {label}")
        for x in self.nodes:
            st = "DOWN" if x.id in self.down else x.role
            print(f"    n{x.id}: {st:9s} term={x.term} log={[c for _, c in x.log]} commit={x.commit}")


if __name__ == "__main__":
    c = Cluster(n=5, seed=7)
    c.run(1000)
    c.status("after initial election")
    ld = c.leader()
    for cmd in ("x=1", "y=2", "x=3"):
        c.propose(cmd)
    c.run(300)
    c.status("after 3 client commands")

    print(f"\n-- crashing leader n{ld.id}")
    c.down.add(ld.id)
    c.run(1000)
    c.status("after leader crash (new leader elected)")
    c.propose("z=9")
    c.run(300)

    print(f"\n-- recovering n{ld.id} (stale term, must step down)")
    c.down.discard(ld.id)
    ld.role = "follower"; ld.reset_timer()
    c.run(500)
    c.status("after old leader rejoined")

    # Election safety: at most one leader per term
    assert all(len(s) == 1 for s in c.leaders.values()), c.leaders
    print("\nleaders per term:", {t: sorted(s) for t, s in c.leaders.items()})
    print("election safety holds: at most one leader per term")
```

Actual output:

```text
[t= 1000ms] after initial election
    n0: follower  term=1 log=[] commit=0
    n1: follower  term=1 log=[] commit=0
    n2: follower  term=1 log=[] commit=0
    n3: leader    term=1 log=[] commit=0
    n4: follower  term=1 log=[] commit=0
[t= 1300ms] after 3 client commands
    n0: follower  term=1 log=['x=1', 'y=2', 'x=3'] commit=3
    n1: follower  term=1 log=['x=1', 'y=2', 'x=3'] commit=3
    n2: follower  term=1 log=['x=1', 'y=2', 'x=3'] commit=3
    n3: leader    term=1 log=['x=1', 'y=2', 'x=3'] commit=3
    n4: follower  term=1 log=['x=1', 'y=2', 'x=3'] commit=3

-- crashing leader n3
[t= 2300ms] after leader crash (new leader elected)
    n0: follower  term=2 log=['x=1', 'y=2', 'x=3'] commit=3
    n1: follower  term=2 log=['x=1', 'y=2', 'x=3'] commit=3
    n2: follower  term=2 log=['x=1', 'y=2', 'x=3'] commit=3
    n3: DOWN      term=1 log=['x=1', 'y=2', 'x=3'] commit=3
    n4: leader    term=2 log=['x=1', 'y=2', 'x=3'] commit=3

-- recovering n3 (stale term, must step down)
[t= 3100ms] after old leader rejoined
    n0: follower  term=2 log=['x=1', 'y=2', 'x=3', 'z=9'] commit=4
    n1: follower  term=2 log=['x=1', 'y=2', 'x=3', 'z=9'] commit=4
    n2: follower  term=2 log=['x=1', 'y=2', 'x=3', 'z=9'] commit=4
    n3: follower  term=2 log=['x=1', 'y=2', 'x=3', 'z=9'] commit=4
    n4: leader    term=2 log=['x=1', 'y=2', 'x=3', 'z=9'] commit=4

leaders per term: {1: [3], 2: [4]}
election safety holds: at most one leader per term
```

Things to notice: (1) after the crash, n4 wins term 2 — a node with a complete log; (2) the old leader n3 comes back at term 1, immediately learns term 2 and becomes a follower; (3) it **catches up** the entry `z=9` it missed; (4) the assertion proves election safety held on this run. Try changing `seed`, the latency range or crashing two nodes (3 of 5 left still works; with 3 of 5 *down* no leader can be elected).

## 7. Trade-offs & decision guide

| Need | Choose | Why / cost |
|---|---|---|
| Coordination metadata, leader election, locks | **etcd / ZooKeeper / Consul** | Battle-tested; small data; every write = majority round trip |
| Strongly consistent replicated database | **Raft/Paxos-based DB** (Spanner, CockroachDB, TiKV) | Linearizable; higher write latency, needs ≥ 3 replicas and majority alive |
| High availability, tolerate partitions, accept stale reads | **Leaderless / eventual** ([Dynamo-style](06-gossip-quorum-crdt-and-cdc.md)) | No leader bottleneck; conflicts must be resolved |
| Async failover with fast writes | **Primary + async replicas** ([replication](../05-databases/03-replication.md)) | Possible data loss at failover; needs fencing to avoid split-brain |
| Adversarial/untrusted nodes | **BFT** (PBFT, Tendermint) | `3f+1` nodes, much costlier |
| Two data centres only | Avoid "2-node consensus" | No majority survives a DC loss; add a third witness/tie-breaker site |

**Cluster sizing:** `N=3` tolerates 1 failure (quorum 2), `N=5` tolerates 2 (quorum 3), `N=7` tolerates 3 (quorum 4). Even sizes add cost without adding fault tolerance (4 nodes still tolerate only 1).

## 8. Common pitfalls & anti-patterns

- ❌ **Two-node "HA pairs" with auto-failover and no tie-breaker** → split-brain. Use 3 voters or a witness.
- ❌ **Trusting a lease/lock without fencing** — pauses and clock skew make "I think I'm leader" unreliable.
- ❌ Using ZooKeeper/etcd as a **general datastore** or putting hot, high-churn keys in it.
- ❌ **Even number** of voters, or spreading 3 voters across only 2 failure domains (losing the domain with 2 kills quorum).
- ❌ Serving **reads from any replica** and calling it linearizable.
- ❌ Setting election timeouts **below** typical GC pause / network jitter → leader flapping. Rule of thumb: broadcast time ≪ election timeout ≪ MTBF.
- ❌ Forgetting that a client **timeout ≠ failure**: the write may have committed. Make operations idempotent.
- ❌ Unbounded logs — no snapshotting/compaction.
- ⚠️ Changing membership by editing several nodes' configs at once instead of a one-at-a-time / joint-consensus change.

## 9. Interview question bank

| # | Question | Level | Where it shows up | What a strong answer covers |
|---|---|---|---|---|
| 1 | What is consensus and why is it hard? | Beginner | Any HA design | Agreement/validity/termination; async network + crashes; FLP |
| 2 | Why do we need an odd number of nodes / a majority? | Beginner | Cluster sizing | Quorum overlap; even N adds no tolerance; `2f+1` |
| 3 | Explain Raft leader election. | Intermediate | KV store, DB failover | Terms, randomized timeouts, one vote per term, majority, step-down |
| 4 | How does Raft replicate a log and when is an entry committed? | Intermediate | Replicated log | AppendEntries, prevLogIndex/term, majority, commitIndex, repair of followers |
| 5 | What is split-brain and how do you prevent it? | Intermediate | Failover, locks | Quorum, terms/epochs, fencing tokens, STONITH, witness node |
| 6 | Paxos vs Raft — differences? | Intermediate | Deep dive | Leader strength, log gaps, understandability, Multi-Paxos |
| 7 | What is the Raft election restriction? Why is it needed? | Advanced | Safety discussion | Up-to-date log check; leader completeness; committed entries never lost |
| 8 | Why can't a Raft leader commit old-term entries by counting replicas? | Advanced | Raft nuance | Figure 8 scenario; commit via current-term entry |
| 9 | How do you do linearizable reads in Raft/etcd? | Advanced | Consistency | ReadIndex, leader lease, cost vs follower reads, clock assumptions |
| 10 | How do you safely add/remove nodes? | Advanced | Operations | Joint consensus, single-server change, overlapping majorities |
| 11 | What do ZooKeeper/etcd give you and when would you NOT use them? | Intermediate | Platform design | Watches, ephemeral nodes/leases, small data, throughput limits |
| 12 | Design leader election for a pool of cron workers. | Intermediate | Schedulers | Lease in etcd/ZK/DB with TTL + heartbeat, fencing token, idempotent jobs |
| 13 | A 5-node cluster splits 2/3. What happens on each side? | Intermediate | Partition scenario | Majority side elects/continues; minority read-only/unavailable; CAP choice = CP |
| 14 | What is FLP and does it mean consensus is impossible? | Advanced | Theory | Async + 1 crash ⇒ no guaranteed termination; practical algorithms keep safety, use timeouts/randomness for liveness |
| 15 | How does cross-region consensus affect latency? How do you mitigate? | Advanced | Global DB | RTT to nearest majority; leader placement, follower reads, regional quorums, Spanner leader leases |
| 16 | A leader pauses 30 s for GC, then writes. How do you stop damage? | Advanced | Locks, HA | Fencing tokens checked by the resource; lease expiry; term check |
| 17 | Why does Kafka move from ZooKeeper to KRaft? | Intermediate | Kafka design | Scalability of metadata, one system to operate, faster controller failover |
| 18 | Walk through single-decree Paxos. | Advanced | Theory interview | Prepare/promise, accept/accepted, highest-accepted-value rule, dueling proposers |

## 10. Worked answers

### Q: A 5-node Raft cluster has leader n1 in term 4. A partition isolates {n1, n2} from {n3, n4, n5}. Walk through what happens, including client behaviour and healing.

**Model answer.**
1. **Minority side {n1, n2}:** n1 still believes it is leader (it hasn't seen a higher term). It can append client commands to its log but they only reach 2 of 5 nodes — never a majority — so they **never commit**; clients get timeouts or stalled requests. Nothing it acknowledged as committed was *actually* committed, so no promise is broken *as long as the server only acks after commit*.
2. **Majority side {n3, n4, n5}:** followers stop hearing heartbeats; the first timeout (say n4) increments to term 5, votes for itself, and gets votes from n3 and n5 (their logs are at least as up to date as everything that was committed; n1's un-replicated tail doesn't count). n4 becomes leader and serves clients: availability continues for the majority — a **CP** choice.
3. **Writes on both sides:** minority writes are lost on heal — Raft says they were never committed; clients must have retried with **idempotency keys**.
4. **Healing:** n1 receives an `AppendEntries`/`RequestVote` with term 5 > 4 → steps down to follower. Its log conflicts with n4's at the divergence index: n4 decrements `nextIndex` for n1 until `prevLogIndex/term` match, then **overwrites** n1's uncommitted suffix. n2 does the same.
5. **Numbers:** election typically completes in ~1–2 election timeouts (e.g. 200–600 ms with 150–300 ms timeouts) plus a heartbeat round.

**Follow-ups.**
- *What if the partition were 1/4?* Same story: 4-node side elects a leader; the isolated node can't. A single flaky node causing repeated elections is mitigated by **PreVote** (a node first checks it *could* win before bumping its term).
- *Could the stale leader serve a read?* Only if it ignores ReadIndex/lease; with ReadIndex it must confirm a majority heartbeat first and will fail. With leases, correctness depends on bounded clock drift.
- *What if it were a 2/2/1 three-way split?* Nobody has 3 votes → **no leader**, cluster unavailable until the network heals. Safety > liveness.

### Q: Explain why Raft's election restriction and "commit only current-term entries" rules are needed.

**Model answer.** Safety means: once a client was told an entry is committed, no future leader can lose it.

- **Election restriction.** A committed entry exists on a majority M₁. Any candidate needs votes from a majority M₂. M₁ ∩ M₂ ≠ ∅, so at least one voter has the entry. A voter denies its vote to a candidate whose log is *less up to date* (compare last term first, then length). Hence the winner's log contains every committed entry (**Leader Completeness**). Without the rule, a node with a short log could win and then overwrite committed entries.
- **Current-term-only commit counting.** Scenario (Raft paper Fig. 8): S1 leader in term 2 replicates entry index 2 to S2 only, crashes. S5 wins term 3 (votes from S3, S4, S5), appends its own entry at index 2, crashes. S1 returns, wins term 4, and continues replicating its *term-2* entry to S3 — now on a majority (S1, S2, S3). If S1 treated it as committed and then crashed, S5 (whose last term is 3 > 2) could still win term 5 and overwrite index 2 on everyone. So Raft says: a leader only advances `commitIndex` by counting replicas for an entry **from its own term**; once such an entry is committed, all earlier entries are committed by the Log Matching property.
- Practical consequence: a new leader appends a **no-op entry** at the start of its term so it can commit (and thus finalize older entries) promptly.

**Follow-ups.** *What does "up to date" compare?* Last log term, then last log index. *Why a no-op on election?* To learn the true commit point and unblock ReadIndex. *Does Paxos have this?* Multi-Paxos handles it by re-proposing (with the highest accepted value rule) for uncommitted slots during phase 1.

### Q: Design leader election for 10 worker instances so exactly one runs a daily billing job. What can go wrong?

**Model answer.**
1. **Mechanism:** each worker tries to acquire a **lease** (key with TTL) in etcd/ZooKeeper (ephemeral znode). The holder renews it every `TTL/3`. Others watch the key and race to acquire on expiry. (Alternatives: DB row with `UPDATE ... WHERE lease_expires < now()` — OK for low stakes; a plain Redis lock — see [locking](05-distributed-locking-and-id-generation.md) for why it's weaker.)
2. **Failure modes:**
   - *Leader pauses beyond TTL* (GC, VM migration) → another becomes leader, then the first resumes → **two active leaders**.
   - *Clock skew* if expiry is judged by local clocks.
   - *Network partition* between the leader and the coordination service: leader must **stop work** when it can't renew (self-fencing), the new leader starts only after the TTL (so the old one has stopped).
3. **Defences:** (a) **fencing token** (etcd revision / ZK `zxid`) sent with every side effect and checked by the DB or downstream API; (b) make the job **idempotent** (unique key `billing:2026-11-29`) so a duplicate run is harmless; (c) tune TTL (e.g. 10–15 s) > p99 pause but short enough for failover; (d) alert on leader flapping.
4. **Why not "just use cron on one host"?** Single point of failure — with one box, a failure means a missed billing run.

**Follow-ups.** *Why TTL/3 renewals?* Tolerate a couple of lost heartbeats without false failover. *How does Kubernetes do it?* A `Lease` object updated by the leader (`renewTime`); followers compare it to `leaseDuration`; update via optimistic concurrency on `resourceVersion`.

## 11. Interviewer's perspective

- **What they probe:** whether you understand *why* majority + terms prevents split-brain; whether you know consensus is a **cost** (latency, availability under partition) not a free lunch; and whether you can reason about failure sequences instead of reciting names.
- 🟢 **Green flags:** mentions quorum overlap; talks about terms/epochs and fencing; distinguishes *safety vs liveness*; sizes clusters `2f+1`; mentions that reads need ReadIndex/leases; treats client timeouts as ambiguous and uses idempotency.
- 🔴 **Red flags:** "ZooKeeper solves it" without mechanism; two-node failover claimed safe; "the lock has a TTL so it's fine"; equating Raft with "Paxos but newer"; believing consensus gives exactly-once for external side effects.
- **Typical follow-up chain:** *How do you elect a leader?* → *What if it's paused, not dead?* → *How does the resource protect itself?* (fencing) → *What if the network partitions?* (CP vs AP, minority behaviour) → *How do you scale writes?* (shard into many Raft groups; don't scale a single group).

## 12. Cheat sheet

- Consensus = agree on an **ordered log** despite crashes/delays; tolerate `f` failures with `2f+1` nodes.
- **Any two majorities overlap** — the root of every safety argument.
- Raft: **terms** (logical leader clock), **randomized timeouts**, **one vote per term**, **log-up-to-date** check, commit = on **majority** + **current term**.
- Paxos: prepare/promise → accept/accepted; adopt the highest-accepted value; Multi-Paxos = stable leader skips phase 1.
- Minority partition → can't commit; old leader steps down on a higher term.
- Leader ≠ safe writer: use **fencing tokens** (term/zxid/revision) validated by the resource.
- Linearizable read = **ReadIndex** or **leader lease**; follower reads are stale.
- etcd (Raft) / ZooKeeper (ZAB): small, critical metadata — not a database. 3 or 5 voters, never 2.
- FLP: safety always, liveness by timeouts/randomness.

## 13. Further reading

- Ongaro & Ousterhout, [*In Search of an Understandable Consensus Algorithm (Raft)*](https://raft.github.io/raft.pdf) · [Raft site & visualizations](https://raft.github.io/) · [The Secret Lives of Data (animated Raft)](https://thesecretlivesofdata.com/raft/) · [Ongaro's PhD thesis](https://github.com/ongardie/dissertation)
- Lamport, [*Paxos Made Simple*](https://lamport.azurewebsites.net/pubs/paxos-simple.pdf) · [*The Part-Time Parliament*](https://lamport.azurewebsites.net/pubs/lamport-paxos.pdf)
- Chandra et al., [*Paxos Made Live*](https://research.google.com/archive/paxos_made_live.html)
- Fischer, Lynch, Paterson, [*Impossibility of Distributed Consensus with One Faulty Process (FLP)*](https://groups.csail.mit.edu/tds/papers/Lynch/jacm85.pdf)
- Burrows, [*The Chubby Lock Service*](https://static.googleusercontent.com/media/research.google.com/en//archive/chubby-osdi06.pdf) · [Apache ZooKeeper docs](https://zookeeper.apache.org/doc/current/) · [etcd docs](https://etcd.io/docs/) · [etcd Raft library](https://github.com/etcd-io/raft)
- Kleppmann, [*Designing Data-Intensive Applications*](https://dataintensive.net/), ch. 8–9 · [Jepsen analyses](https://jepsen.io/)
- Next in this module: [Distributed transactions](02-distributed-transactions-saga-2pc.md) · [Locking & IDs](05-distributed-locking-and-id-generation.md) · [Module index](README.md)
