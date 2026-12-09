# Database Replication

> **Roadmap node(s):** Replication (Master-Slave / Master-Master) · **Level:** Intermediate · **Read time:** ~25 min
> **Prerequisites:** [SQL vs NoSQL](01-sql-vs-nosql.md), [Consistency patterns](../02-cap-consistency-availability/03-consistency-patterns.md), [Availability patterns](../02-cap-consistency-availability/04-availability-patterns.md)

## 1. TL;DR
- **Replication** = keeping copies of the same data on multiple nodes for **availability, read scale, locality (latency) and durability**. It does **not** scale writes (every replica still applies every write) — that's [sharding](04-sharding-and-partitioning.md).
- Three topologies: **single-leader** (primary/replica), **multi-leader** (multi-primary, usually one per region), **leaderless** (Dynamo/Cassandra quorums).
- **Sync** replication = no data loss on failover but slower, less available. **Async** = fast, but replicas lag and the last writes can be lost on failover. **Semi-sync** = wait for ≥ 1 replica.
- Async lag creates anomalies: **stale reads, read-your-writes violations, monotonic-read violations, causality violations**. Each has a standard fix.
- **Failover** is the dangerous part: detection, election, promotion, repointing clients, fencing the old leader (split brain).
- Multi-leader/leaderless → **write conflicts**; resolve with LWW, version vectors, CRDTs, or app logic.

## 2. Why this matters in interviews
Every "make it highly available" or "scale reads 100×" answer ends in replication. Interviewers then ask: *"A user posts a comment and refreshes — it's gone. Why? Fix it."* or *"The primary dies — walk me through failover and what data you lose."* Shows up in [URL shortener](../13-case-studies/01-url-shortener.md), [news feed](../13-case-studies/10-news-feed-twitter.md), [payment system](../13-case-studies/20-payment-system.md), [distributed KV store](../13-case-studies/04-distributed-key-value-store.md).

## 3. Core concepts (from first principles)

### 3.1 Why replicate
| Goal | How replication helps | Caveat |
|---|---|---|
| High availability | Promote a replica when primary dies | Failover time + possible data loss |
| Read scalability | Spread reads over N replicas | Stale reads; writes unchanged |
| Latency | Replica in each region serves local reads | Writes still go to leader region (single-leader) |
| Durability | Copy survives disk/AZ loss | Needs sync (or quorum) to be *guaranteed* |
| Operational | Backups, analytics on a replica | Replica load can increase lag |

### 3.2 What is shipped? (replication log formats)
- **Statement-based:** replay SQL. Breaks on `NOW()`, `RAND()`, auto-increment ordering, triggers. (Old MySQL default.)
- **WAL shipping (physical):** ship the storage engine's byte-level log (Postgres streaming replication). Exact, but tied to storage format/version.
- **Logical / row-based:** ship row changes (`INSERT row`, `UPDATE old→new`). Version-independent, usable for CDC and heterogenous consumers (MySQL binlog ROW, Postgres logical decoding). 
- **Trigger/application-based:** flexible, slow, error-prone.

### 3.3 Sync vs async vs semi-sync
```mermaid
sequenceDiagram
  participant C as Client
  participant P as Primary
  participant R1 as Replica 1 (sync)
  participant R2 as Replica 2 (async)
  C->>P: COMMIT
  P->>P: write WAL
  P->>R1: ship WAL
  P-->>R2: ship WAL (fire & forget)
  R1-->>P: ack (durable)
  P-->>C: committed
  Note over R2: applies later → lag
```
- **Fully sync (all replicas):** one slow/dead replica blocks writes → bad availability. Rare.
- **Semi-sync:** exactly one (or a quorum of) replicas is sync, the rest async; if the sync one stalls another is promoted to sync. Typical production setting (MySQL semi-sync, Postgres `synchronous_standby_names`).
- **Async:** best latency; **RPO > 0** — writes acknowledged but unshipped are lost if the primary dies before shipping.

### 3.4 Topologies
```mermaid
flowchart TB
  subgraph SL["Single-leader"]
    L1["Leader (writes)"] --> F1["Follower"]
    L1 --> F2["Follower"]
  end
  subgraph ML["Multi-leader"]
    A["Leader (US)"] <--> B["Leader (EU)"]
    B <--> C["Leader (APAC)"]
    A <--> C
  end
  subgraph LL["Leaderless"]
    N1["Node"] --- N2["Node"]
    N2 --- N3["Node"]
    N3 --- N1
  end
```
| | Single-leader | Multi-leader | Leaderless |
|---|---|---|---|
| Write path | One node | One per DC | Any node (quorum W) |
| Conflicts | None (serial order) | Yes | Yes |
| Failover | Needed (election) | Per-DC leader election | None (quorum tolerates failures) |
| Examples | Postgres, MySQL, MongoDB replica set, Redis | MySQL group repl in multi-primary, CouchDB, Active Directory, collaborative editing | Dynamo, Cassandra, Riak, Voldemort |
| Consistency | Strong on leader, eventual on followers | Eventual + conflict resolution | Tunable (R+W>N) |

### 3.5 Master-slave vs master-master (roadmap/primer terms)
- **Master-slave (primary-replica):** writes to master; slaves read-only. If master fails, a slave is promoted. Downside: possible data loss on async; promotion logic needed.
- **Master-master (multi-primary):** both accept writes and sync to each other. Higher write availability; need a load balancer or app logic to choose; **conflicts** and weaker consistency (or higher write latency if synchronous), and usually violate ACID across the pair.

### 3.6 Replication lag & its anomalies
Concrete timelines (user writes at T, followers lag ~1 s):

1. **Read-your-writes violation.** `T0` user posts comment → primary. `T0+100ms` user refreshes → routed to follower → comment missing → user posts again (duplicate).
2. **Monotonic-reads violation.** `T1` read from fast follower F1 sees comment; `T2` next request hits slow F2 → comment *disappears*. Time moves backwards.
3. **Consistent-prefix (causality) violation.** Alice asks "How far can you see?" (shard 1), Bob answers "About 5 miles" (shard 2); an observer's replica of shard 2 is faster and shows the answer before the question.

**Fixes**
| Anomaly | Fix |
|---|---|
| Read-your-writes | (a) read from leader for data user may have modified (own profile); (b) read from leader for N seconds after a write; (c) track **last write LSN/timestamp per session**, serve from a replica that has applied ≥ that position (code below); (d) sticky routing to one replica + fallback; (e) client-side cache of own writes |
| Monotonic reads | Pin a user/session to the **same replica** (hash of user id) |
| Consistent prefix | Write causally related data to the **same partition**, or use causal ordering metadata (version vectors, hybrid logical clocks — [time & ordering](../12-distributed-systems-advanced/03-time-clocks-and-ordering.md)) |
| Cross-device RYW | Store "last write timestamp" centrally (server-side), not per-device; route multi-region users to the same DC |

## 4. How it works

### 4.1 Failover (single-leader), step by step
```mermaid
sequenceDiagram
  participant M as Monitor / Orchestrator
  participant P as Old Primary
  participant R as Best Replica
  participant App
  M->>P: heartbeat (timeout, e.g. 10-30s)
  P--xM: no response
  M->>M: confirm via quorum of monitors (avoid false positive)
  M->>R: promote (choose highest applied LSN)
  M->>App: update endpoint (DNS / VIP / proxy / service discovery)
  M->>P: fence off (STONITH, revoke lease) if it returns
  P->>P: rejoin as follower, discard/rewind divergent writes
```
Hazards:
- **Data loss:** with async, unshipped writes on the old leader are lost (or must be reconciled). GitHub's 2012 incident: a lagging promoted MySQL replica reused auto-increment IDs → cache/DB inconsistencies leaked data between users — a canonical lesson.
- **Split brain:** old leader recovers and still thinks it is leader → two writers. Mitigate with **fencing tokens/epochs**, leases, STONITH, quorum-based consensus (Raft in etcd/Patroni; see [consensus](../12-distributed-systems-advanced/01-consensus-paxos-raft.md)).
- **Timeout tuning:** too short → needless failovers under load; too long → long outage.
- **Clients:** connection pool must re-resolve; in-flight transactions fail and need idempotent retries ([idempotency](../07-asynchronism/04-idempotent-operations.md)).

### 4.2 Leaderless quorums (Dynamo-style)
N replicas, write acked by W, read consults R. If **R + W > N**, read and write sets overlap, so a read sees ≥ 1 up-to-date replica.
- N=3, W=2, R=2 → tolerates 1 node down, reads fresh (modulo edge cases: sloppy quorums, concurrent writes, failed partial writes).
- N=3, W=1, R=1 → fast, eventually consistent.
- Repair: **read repair** (fix stale replica during read), **hinted handoff** (buffer writes for a down node), **anti-entropy** with Merkle trees. See [gossip, quorum, CRDTs](../12-distributed-systems-advanced/06-gossip-quorum-crdt-and-cdc.md).
- ⚠️ R+W>N is **not linearizability** — concurrent writes, clock skew with LWW, and sloppy quorums can still return stale data.

### 4.3 Conflict resolution (multi-leader/leaderless)
| Strategy | How | Risk |
|---|---|---|
| Avoid | Route all writes for a record to one leader (home region per user) | Complexity of routing; failover |
| LWW (last-write-wins) | Highest timestamp wins | **Silent data loss**, clock skew |
| Version vectors | Detect concurrent writes; keep siblings, app/user merges | Merge logic |
| CRDTs | Data types with commutative merge (counters, sets, text) | Limited types, metadata growth |
| Operational transform / app merge | Collaborative editing ([Google Docs](../13-case-studies/18-google-docs-collaborative-editing.md)) | Complex |

## 5. Real-world examples
- **PostgreSQL / MySQL:** async streaming replicas by default; semi-sync available. AWS **Aurora** replicates storage across 6 copies / 3 AZs with quorum writes (4/6) and reads (3/6) — replication at the storage layer, replicas share volume so lag is typically tens of ms.
- **MongoDB replica sets:** primary elected via Raft-like protocol; `w:"majority"` + `readConcern:"majority"` avoids rollbacks of acknowledged writes.
- **Cassandra / DynamoDB:** leaderless; per-request consistency; multi-DC with `LOCAL_QUORUM`.
- **Redis:** async primary→replica; Sentinel/Cluster handle failover — acknowledged writes can be lost ([Redis](../06-caching/04-redis-and-distributed-caching.md)).
- **Spanner / CockroachDB:** Paxos/Raft group per data range, synchronous to a majority, so replication is strongly consistent.
- **GitHub (2012)** and **GitLab (2017)** postmortems on failover and replication hazards are widely cited; search "GitHub October 21 2018 incident" for a split-brain-after-failover write-up from GitHub's engineering blog.

## 6. Hands-on example

### 6.1 PostgreSQL streaming replication (essentials)
```ini
# primary: postgresql.conf
wal_level = replica
max_wal_senders = 10
synchronous_commit = on                 # or remote_write / remote_apply / local / off
synchronous_standby_names = 'ANY 1 (replica_a, replica_b)'   # quorum sync
```
```bash
# replica: clone & start in standby mode
pg_basebackup -h primary -D /var/lib/postgresql/data -U replicator -R
```
```sql
-- measure lag (on primary)
SELECT client_addr, state, sync_state,
       pg_wal_lsn_diff(pg_current_wal_lsn(), replay_lsn) AS bytes_behind,
       replay_lag
FROM pg_stat_replication;
```

### 6.2 Read-your-writes router (runnable Python simulation)
Tracks the last-write LSN per session and only reads from a replica that has applied it; otherwise falls back to the primary.
```python
class Primary:
    def __init__(self):
        self.data, self.lsn, self.log = {}, 0, []
    def write(self, k, v):
        self.lsn += 1
        self.data[k] = (v, self.lsn)
        self.log.append((self.lsn, k, v))
        return self.lsn

class Replica:
    def __init__(self, name, lag_entries):
        self.name, self.lag, self.data, self.applied = name, lag_entries, {}, 0
    def pull(self, primary):                      # apply all but the last `lag` log entries
        upto = max(0, len(primary.log) - self.lag)
        for lsn, k, v in primary.log[self.applied:upto]:
            self.data[k] = (v, lsn); self.applied = lsn
    def read(self, k):
        return self.data.get(k)

class Router:
    def __init__(self, primary, replicas):
        self.p, self.rs, self.session_lsn = primary, replicas, {}
    def write(self, sess, k, v):
        self.session_lsn[sess] = self.p.write(k, v)
    def read(self, sess, k):
        need = self.session_lsn.get(sess, 0)
        for r in self.rs:
            r.pull(self.p)
            if r.applied >= need:
                return ("replica:" + r.name, r.read(k))
        return ("primary", self.p.data.get(k))

if __name__ == "__main__":
    p = Primary(); r1 = Replica("r1", lag_entries=2)
    rt = Router(p, [r1])
    rt.write("alice", "profile", "v1")
    print("alice reads own write ->", rt.read("alice", "profile"))
    print("bob (no writes) reads  ->", rt.read("bob", "profile"))
    for i in range(3): rt.write("carol", f"k{i}", i)
    print("alice after more writes->", rt.read("alice", "profile"))
```
Output (actually run):
```
alice reads own write -> ('primary', ('v1', 1))
bob (no writes) reads  -> ('replica:r1', None)
alice after more writes-> ('replica:r1', ('v1', 1))
```
Alice never sees a missing own write (falls back to primary); Bob (no recent write) happily gets a stale `None` from the replica — acceptable for him.

### 6.3 Capacity maths
Read:write = 20:1, 20k read QPS, 1k write QPS. One replica sustains ~8k reads/s. Replicas needed = ⌈20k / 8k⌉ = 3, + 1 spare for failure = 4. Each replica also applies 1k writes/s, so replica read capacity is lower than a standalone node — **measure after applying write load**.
Lag budget: if p99 lag must be < 1 s and a write burst is 5k/s while replicas apply 4k/s, lag grows 1k rows/s → budget exceeded in a few seconds; need parallel apply or throttle.

## 7. Trade-offs & decision guide
| Need | Choose |
|---|---|
| Strong durability, can't lose a commit | Sync or semi-sync to a *different AZ* (or quorum DB: Aurora, Spanner, Raft-based) |
| Max write latency / throughput | Async, accept RPO > 0 |
| Read scale-out with tolerable staleness | Async replicas + RYW routing |
| Multi-region writes | Multi-leader w/ conflict strategy, or per-user home region, or Spanner-style global consensus |
| Always-writable, tolerate stale | Leaderless (Dynamo) |
| Simplicity | Single-leader + managed failover (RDS Multi-AZ, Cloud SQL HA) |

## 8. Common pitfalls & anti-patterns
- ❌ Reading from async replicas for "just wrote" flows (checkout confirmation, profile save).
- ❌ Assuming replicas are backups — a `DROP TABLE` replicates instantly. Keep PITR backups.
- ❌ Automatic failover without fencing → split brain.
- ❌ LWW on wall-clock timestamps across nodes with skew → lost updates.
- ❌ No lag monitoring/alerting; replicas silently minutes behind.
- ❌ Long-running queries on a replica cancelled by replication conflicts (Postgres `hot_standby_feedback` trade-offs).
- ❌ Promoting a replica that isn't the most up to date.
- ⚠️ Auto-increment IDs + failover → ID reuse (see GitHub 2012 above); prefer [unique ID generation](../12-distributed-systems-advanced/05-distributed-locking-and-id-generation.md).
- ⚠️ Thundering herd on cache + replica after failover — see [cache stampede](../06-caching/03-eviction-and-invalidation.md).

## 9. Interview question bank
| # | Question | Level | Where it shows up | What a strong answer covers |
|---|---|---|---|---|
| 1 | Why replicate a database? | Beginner | Any HA design | HA, read scale, latency, durability; not write scale |
| 2 | Sync vs async vs semi-sync replication? | Intermediate | Payments, durability | RPO, latency, availability trade-off |
| 3 | Master-slave vs master-master? | Beginner | Roadmap/primer | Roles, failover, conflicts, consistency |
| 4 | User posts then refreshes and sees nothing. Why/fix? | Intermediate | Feed, social | Async lag; RYW via leader reads/LSN tracking |
| 5 | What is monotonic read consistency and how to get it? | Advanced | Consistency follow-up | Sticky replica per user |
| 6 | Walk through failover when the primary dies | Intermediate | HA design | Detect, elect, promote, redirect, fence |
| 7 | What is split brain and how do you prevent it? | Advanced | HA | Quorum, fencing token, STONITH, leases |
| 8 | How much data can you lose on async failover? | Intermediate | DR/RPO | Un-shipped log tail; RPO = lag |
| 9 | Explain quorum R + W > N | Intermediate | Dynamo/Cassandra | Overlap; edge cases (sloppy quorum) |
| 10 | Multi-region active-active — how do you handle conflicts? | Advanced | Global apps | Avoid via home region; LWW/CRDT/vectors |
| 11 | Statement vs row-based replication | Advanced | MySQL ops | Non-determinism, binlog formats, CDC |
| 12 | Replica is falling behind. Diagnose | Advanced | Ops | Single-threaded apply, long txns, I/O, network, bursts |
| 13 | Are replicas a backup? | Beginner | Ops gotcha | No — logical errors replicate; PITR |
| 14 | How many replicas do you need for X read QPS? | Intermediate | Capacity | Divide, account for write apply load, headroom |
| 15 | Why can't replication scale writes? | Beginner | Scale follow-up | Every node applies every write |
| 16 | Aurora vs classic replication | Advanced | Cloud DBs | Storage-level quorum, shared volume, low lag |
| 17 | How do you replicate to a cache/search index? | Intermediate | Polyglot | CDC from WAL/binlog, outbox |

## 10. Worked answers

### Q4: A user posts a comment and refreshes; it's missing. Diagnose and fix.
**Model answer.**
*Diagnosis:* writes go to the primary; reads are load-balanced across async replicas lagging by tens of ms to seconds → read-your-writes violation.

*Fix options (in order of simplicity):*
1. **Route by freshness need:** profile/own-content reads → primary; others → replicas. Cheap, but increases primary load.
2. **Time-window pinning:** after any write, pin that user's reads to the primary for e.g. 5 s (store `last_write_ts` in a cookie/session/Redis). Choose window > p99 lag.
3. **Position-based (LSN/GTID) routing:** on write, return commit LSN; client or proxy sends it with next read; proxy picks a replica with `replay_lsn ≥ LSN` or waits briefly / falls back to primary. (Postgres `pg_last_wal_replay_lsn()`, MySQL `WAIT_FOR_EXECUTED_GTID_SET`, proxies like ProxySQL/Vitess/RDS Proxy).
4. **Client-side optimistic UI:** show the comment locally immediately; reconcile later.
5. **Cross-device:** per-session tracking fails if the user switches devices; store last-write marker server-side keyed by user id.

Quantify: with 5% of traffic being "just wrote" reads, the primary absorbs 5% extra reads — trivial versus all reads.

**Follow-ups**
- *"Multi-region?"* → route that user's reads to the region holding their leader, or home-region pinning.
- *"What if replica lag spikes to 30 s?"* → proxy falls back to primary; circuit-break replicas with lag > threshold; shed load.

### Q6/7: Primary dies. Walk me through failover; how do you avoid split brain?
**Model answer.**
1. **Detect:** monitors (≥3, different failure domains) heartbeat; declare failure only if a quorum agrees and N consecutive checks fail (10–30 s typical) to avoid flapping.
2. **Elect:** choose the replica with the highest replayed LSN (fewest lost transactions); with semi-sync, one replica is guaranteed to have all acked commits → zero loss for acked writes.
3. **Promote:** `pg_promote()` / `STOP SLAVE; RESET SLAVE ALL` etc.; bump the **epoch/term/timeline**.
4. **Redirect:** update VIP/DNS/proxy/service discovery; DNS TTL matters (use a proxy or low TTL). Clients retry with idempotency keys.
5. **Fence the old primary:** revoke its lease, power-off (STONITH), or make storage reject stale-epoch writes (fencing token). Without that, if it returns it accepts writes → split brain.
6. **Reintegrate:** old primary rewinds (`pg_rewind`) and rejoins as replica; any writes it had that weren't replicated are reviewed/discarded (this is the data-loss window for async).
7. **Recompute:** reconfigure other replicas to follow the new leader; warm caches; throttle to avoid [stampede](../06-caching/03-eviction-and-invalidation.md).

Use a consensus-backed orchestrator (Patroni + etcd, MongoDB's Raft-ish election, Orchestrator for MySQL) rather than hand-rolled scripts. RTO ≈ detection + promotion + redirect ≈ 30–60 s typical; RPO = 0 with sync quorum, = lag with async.

**Follow-ups**
- *"What if the network partitions rather than the node dying?"* → majority side elects; minority leader steps down on lease expiry (no quorum). Availability sacrificed on minority side — CAP choice CP.
- *"Why not just make everything sync?"* → one slow replica or cross-region RTT (~70 ms+) caps commit latency and availability.

### Q9: Explain quorums with N=5. What W/R do you choose?
**Model answer.** Overlap condition R+W>N. For N=5:
- W=3,R=3 → balanced; tolerates 2 failures for both ops.
- W=5,R=1 → fast reads, writes block if any node is down.
- W=1,R=5 → fast writes, slow expensive reads.
- W=1,R=1 → eventual; fastest.
Latency is set by the *slowest of the required acks*, so p99 rises with W/R. In multi-DC use `LOCAL_QUORUM` to avoid WAN RTT. Caveats: sloppy quorum + hinted handoff weakens guarantees; a write that fails with 1 of 3 acks may still be visible later; LWW clocks. For real linearizability you need consensus (Raft), not just quorum overlap.

**Follow-ups**
- *"How does a stale replica get fixed?"* → read repair, hinted handoff, anti-entropy/Merkle.

### Q10: Multi-region active-active — what conflicts occur and how do you resolve them?
**Model answer.** Conflict: the same row edited in US and EU within the replication window (~100 ms+). Strategy by data type:
- **Avoid:** assign each entity a home region (user's data lives in the region nearest them); other regions read replicas/forward writes. Eliminates most conflicts; trade-off is write latency for roaming users and failover rehoming.
- **Commutative data:** counters/sets with CRDTs (likes, carts).
- **Mergeable documents:** version vectors and app merge (shopping cart union).
- **LWW:** only for data where overwrite loss is tolerable (last-seen, presence).
- **Strong need (balances, inventory):** don't do active-active; use a single-writer region per entity or Spanner-style consensus.
Add monitoring of conflict rate and a deterministic tiebreaker (region id) so all replicas converge to the same result.

**Follow-ups**
- *"Clock skew with LWW?"* → use hybrid logical clocks; still lossy.

## 11. Interviewer's perspective
- **Probing:** Do you understand replication solves reads/HA, not writes? Do you know what *breaks* (lag, failover, conflicts)?
- 🟢 **Green flags:** names RPO/RTO; explains RYW fix concretely; fencing/quorum for failover; says "replicas aren't backups"; distinguishes quorum from linearizability; monitors lag.
- 🔴 **Red flags:** "just add replicas" for write scaling; auto-failover with no split-brain story; LWW as a free lunch; reading confirmation pages from async replicas; assuming sync everywhere is fine.
- **Chain:** "Add replicas" → "Stale reads?" → "RYW fix?" → "Primary fails?" → "Lost writes?" → "Active-active across regions?" → "Conflicts?"

## 12. Cheat sheet
- Replication → **HA + read scale + locality**. Not write scale.
- Sync = RPO 0, slower; async = fast, RPO = lag; semi-sync = pragmatic middle.
- RYW: **pin to leader after write**, or **LSN-aware replica choice**.
- Monotonic reads: **sticky replica per user**.
- Failover: **detect → elect (highest LSN) → promote → redirect → fence → rejoin**.
- Split brain cure: **quorum + epoch/fencing token**.
- Quorum: **R+W>N** overlap; still ≠ linearizable.
- Replicas ≠ backups.
- LWW silently loses writes; prefer avoid-conflict via home region.

## 13. Further reading
- Kleppmann, *Designing Data-Intensive Applications*, ch. 5 (Replication)
- [PostgreSQL high availability / replication docs](https://www.postgresql.org/docs/current/high-availability.html)
- [MySQL replication docs](https://dev.mysql.com/doc/refman/8.0/en/replication.html)
- [Dynamo paper](https://www.allthingsdistributed.com/files/amazon-dynamo-sosp2007.pdf)
- [System Design Primer — Replication](https://github.com/donnemartin/system-design-primer#replication)
- [GitHub engineering: October 21 post-incident analysis](https://github.blog/news-insights/company-news/oct21-post-incident-analysis/)
- Next: [Sharding & partitioning](04-sharding-and-partitioning.md) · Index: [README](README.md)
