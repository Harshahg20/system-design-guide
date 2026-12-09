# Design a Stock Exchange

> **Difficulty:** Hard · **Frequently reported at / Likely at:** Jane Street, Citadel, Two Sigma, Hudson River Trading, Robinhood, Coinbase, Bloomberg, Nasdaq, Goldman Sachs; covered in Alex Xu's *System Design Interview Vol. 2* ("Stock Exchange") · **Time budget:** 45–60 min
> **Roadmap topics exercised:** [Latency vs throughput](../01-foundations/04-latency-vs-throughput.md), [Consensus (Raft)](../12-distributed-systems-advanced/01-consensus-paxos-raft.md), [Time & ordering](../12-distributed-systems-advanced/03-time-clocks-and-ordering.md), [Event sourcing / CQRS](../10-cloud-design-patterns/02-data-management-patterns.md), [Replication & failover](../02-cap-consistency-availability/04-availability-patterns.md), [Pub/sub](../07-asynchronism/06-publish-subscribe.md), [Performance anti-patterns](../08-performance-antipatterns/01-data-and-io-antipatterns.md)

---

## 1. Problem statement & clarifying questions

Design an electronic **stock exchange**: brokers/clients submit buy and sell orders for listed symbols; the exchange **matches** them by price-time priority, publishes executions and **market data**, and must be fast, fair, deterministic, auditable and highly available. (Think Nasdaq, NYSE, LSE, a crypto exchange's spot market.)

| Area | Question | Assumption |
|---|---|---|
| Scope | Matching engine only, or also clearing/settlement, risk, brokerage app? | Exchange core: gateway, risk checks, sequencer, matching, market data, drop copy. Clearing/settlement as a downstream (T+1) integration. |
| Instruments | How many symbols? | ~5 000 listed symbols; top 1 % generate most volume. |
| Order types | Market, limit, IOC, FOK, stop, cancel/replace? | Limit + market + IOC/FOK + cancel + replace. Stops/iceberg/auctions as extensions. |
| Matching rule | Price-time priority (FIFO)? | Yes. Pro-rata is an alternative (futures). |
| Volume | Orders/sec, peak? | 1 M orders/s system-wide at peak (incl. cancels ~ 90 % of messages), 100 k orders/s for the busiest symbol. |
| Latency | End-to-end? | Order-to-ack < 100 µs median inside the matching core (single-digit µs for the engine itself), p99.9 < 1 ms. |
| Fairness | Do all participants get equal access? | Yes: equal-length cables, deterministic ordering, no preferential gateways. |
| Availability | RTO / RPO? | RPO = 0 (no accepted order lost); RTO of seconds with hot standby. |
| Regulation | Audit trail, clock sync (MiFID II: 100 µs UTC accuracy)? | Yes. Every event timestamped & retained 5–7 yrs. |
| Market data | Levels? | L1 (best bid/offer), L2 (aggregated depth), L3 (order-by-order). |

## 2. Requirements

**Functional**
1. **Place order** (new, with symbol, side, qty, price/type, TIF) → ack/reject.
2. **Cancel / replace** an open order.
3. **Match** orders by price-time priority; produce **fills** (executions) for both sides.
4. **Market data** dissemination: trades, top-of-book, depth, to many subscribers in real time.
5. **Order status & reports**: execution reports to the submitting participant, drop-copy to risk/compliance.
6. Pre-trade **risk checks** (credit limits, fat-finger price bands, position limits, kill switch).
7. End-of-day: reference data, opening/closing auctions, reconciliation, clearing handoff.

**Non-functional**
| Property | Target |
|---|---|
| Latency | µs-level tick-to-trade for the matching path; deterministic jitter-free (no GC pauses!) |
| Throughput | ≥ 1 M messages/s aggregate; ≥ 100 k/s per symbol-partition |
| Availability | 99.999 % during trading hours (6.5 h/day) |
| Durability | Zero loss of acknowledged orders/trades (RPO 0) |
| Determinism | Same input sequence ⇒ identical outputs, on every replica |
| Fairness | FIFO by sequencer timestamp; no reordering |
| Auditability | Complete immutable event log |
| Consistency | **Strong** (single total order per symbol) — correctness over availability in a partition |

## 3. Capacity estimation

**Message rates**
- Peak 1 M order-flow messages/s (new + cancel + replace; the **cancel-to-trade ratio** is ~ 20:1 – 100:1 in modern markets, so most messages never trade).
- Trades: 1 M × ~3 % = **30 k trades/s** peak across the market; busiest symbol 2–5 k trades/s.
- Daily: 6.5 trading hours × 3 600 = 23 400 s; at an average 30 % of peak = 300 k/s → **7 B messages/day**.

**Message size**
- Binary protocol (FIX is text and slow; native exchanges use binary like ITCH/OUCH/SBE/FAST): new order ~ 64 B, execution ~ 80 B, market-data update ~ 40 B.
- Inbound order flow 1 M × 64 B = 64 MB/s = ~0.5 Gbit/s (trivial bandwidth; **latency**, not bandwidth, is the hard part).
- Outbound market data fan-out: 1 M updates/s × 40 B × (say) 2 000 subscribers = 80 GB/s → must use **multicast/UDP** (one send, switch replicates) rather than TCP per subscriber; ~0.3 Gbit/s on the wire per multicast feed.

**Storage**
- Event log: 7 B msgs/day × 64 B = 450 GB/day raw; compressed 3× ≈ 150 GB/day; **~38 TB/yr**; keep hot 30 days on NVMe, rest in object storage for regulators (7 yrs ≈ 270 TB compressed).
- In-memory order book per symbol: peak 100 k resting orders × 64 B = 6.4 MB — fits in L2/L3 cache! 5 000 symbols × ~1 MB average = 5 GB: the whole market's book fits in RAM of a single server.

**Compute / Cores**
- One matching thread can process **~1–5 M simple messages/s** (200–1000 ns each) when book structures are cache-friendly and no locks/syscalls/GC are involved. So a *single core per symbol shard* is enough: shard 5 000 symbols into e.g. 50–100 matching engine instances (each pinned to a core, one writer per book). **Throughput is not the issue; tail latency, determinism and failover are.**

**Latency budget (target ≈ 50 µs end-to-end gateway-in to ack-out)**
| Stage | Budget |
|---|---|
| NIC + kernel-bypass receive (DPDK/Solarflare Onload) | ~2–5 µs |
| Gateway decode + session checks | ~3–5 µs |
| Pre-trade risk (in-memory limits) | ~3–10 µs |
| Sequencer stamp + replicate to journal/backup | ~10–20 µs (same-rack RDMA/10–100 GbE) |
| Matching | ~1–5 µs |
| Response encode + send | ~5 µs |

Compare: a cross-AZ cloud network hop is ~500 µs – 1 ms — i.e. **public-cloud + typical microservices stack cannot meet this**; exchanges colocate in one datacenter with bare metal and kernel bypass.

## 4. API design

Participants connect through **gateways** with persistent sessions (TCP + binary protocol; FIX 4.4/5.0 for compatibility, native binary like OUCH/SBE for speed). Not REST. (A REST/WebSocket facade exists for retail brokers/crypto exchanges.)

```text
# Order entry (client → exchange), binary/FIX-like, fields shown logically
NewOrderSingle:  { cl_ord_id: "A91", session_id, symbol: "AAPL", side: BUY|SELL, type: LIMIT|MARKET,
                   price: 18934 (integer ticks/ fixed-point!), qty: 100, tif: DAY|IOC|FOK|GTC, account, ts_client }
OrderCancelRequest:   { cl_ord_id, orig_cl_ord_id, symbol }
OrderCancelReplace:   { cl_ord_id, orig_cl_ord_id, price?, qty? }      # loses time priority if price↑ or qty↑

# Exchange → client (Execution Reports)
ExecutionReport: { order_id (exchange-assigned, monotonic), cl_ord_id, exec_type: NEW|PARTIAL_FILL|FILL|CANCELED|REJECTED|REPLACED,
                   last_px, last_qty, leaves_qty, cum_qty, ts_exchange_ns, seq_no, reject_reason? }

# Market data (exchange → all, UDP multicast, sequence-numbered with snapshot channel)
L1: { symbol, bid_px, bid_qty, ask_px, ask_qty, last_px, last_qty, seq }
L2/L3 incremental: { type: ADD|MODIFY|DELETE|TRADE, order_id, side, px, qty, symbol, seq, ts }
Snapshot channel: full book + last seq, for late joiners / gap recovery (TCP replay server)
```
- **Prices are integers** (price × 10⁴ ticks) — never floating point.
- **Idempotency:** `cl_ord_id` unique per session/day; duplicates are rejected, and sessions use **sequence numbers + resend requests** (FIX session layer) for exactly-once at the session level.
- **Auth:** mTLS/VPN cross-connects, per-participant credentials, session-level IP allow-listing; **rate limits** (message throttles per session) protect the engine; kill-switch ("cancel on disconnect").

## 5. Data model

Everything in the hot path is **in-memory structures + an append-only event log**; databases are used downstream.

**Order (in-memory struct, 48–64 B, cache-line aligned):**
```
Order { order_id u64, participant_id u32, symbol_id u16, side u8, type u8, tif u8,
        price i64 (ticks), qty_remaining u32, qty_orig u32, ts_seq u64 (priority), prev/next pointers (intrusive list) }
```

**Order book per symbol** (see §7.2):
```
bids: price levels sorted DESC  → each level = FIFO queue of orders (time priority)
asks: price levels sorted ASC   → same
order_index: hash map order_id → (Order*, level*) for O(1) cancel
```

**Persistent (derived, async):**
| Store | Purpose | Tech |
|---|---|---|
| **Sequenced event journal** (source of truth) | Every inbound command + engine output in total order | Append-only memory-mapped/replicated log (Aeron Archive, Chronicle Queue, Kafka as secondary), NVMe; replicated to hot standbys |
| Snapshots | Periodic book/state checkpoints for fast recovery | Binary dump every N minutes to disk/object store |
| Trade/order history | Queries by participants, compliance, surveillance | Relational/columnar (Postgres, ClickHouse, Kafka→warehouse), partition by `trade_date, symbol` |
| Reference data | Symbols, tick sizes, lot sizes, calendars, price bands | SQL, cached in memory at start of day |
| Participant/risk state | Credit limits, positions | In-memory in risk component; persisted via event stream |
| Market data archive | Tick history | Time-series / columnar files (kdb+, Parquet) |

The architecture is **event sourcing** by nature: state = deterministic fold over the sequenced input log ([event sourcing & CQRS](../10-cloud-design-patterns/02-data-management-patterns.md)).

## 6. High-level architecture

```mermaid
flowchart LR
    subgraph Participants["Participants / brokers"]
        P1["Client A"]
        P2["Client B"]
    end
    subgraph GW["Gateway tier (stateless-ish, N instances)"]
        G1["Order gateway 1: session, auth, validation, rate limit"]
        G2["Order gateway 2"]
    end
    RISK["Pre-trade risk (in-memory, per participant)"]
    SEQ["Sequencer (single writer per partition) - assigns seq_no + timestamp"]
    JRN[("Replicated event journal")]
    subgraph ME["Matching engines (sharded by symbol; one thread/core per shard)"]
        M1["ME shard 1 (primary)"]
        M1B["ME shard 1 (hot standby, replays same stream)"]
        M2["ME shard 2 ..."]
    end
    MDP["Market data publisher"]
    DC["Drop copy / execution report router"]
    SURV["Surveillance / compliance"]
    CLR["Clearing and settlement (T+1)"]
    DB[("Trade DB / warehouse")]
    ARCH[("Archive / audit store")]

    P1 --> G1
    P2 --> G2
    G1 --> RISK
    G2 --> RISK
    RISK --> SEQ
    SEQ --> JRN
    SEQ --> M1
    SEQ --> M1B
    SEQ --> M2
    M1 --> MDP
    M1 --> DC
    M2 --> MDP
    MDP -->|"UDP multicast"| MDS["Market data subscribers"]
    DC --> G1
    DC --> G2
    DC --> SURV
    JRN --> DB
    JRN --> ARCH
    DB --> CLR
```

### 6.1 Order flow (happy path)
1. Client → **gateway** (TCP/binary): authenticate session, validate fields (symbol exists, tick size, lot size, price band), per-session throttle. Gateway assigns nothing global.
2. **Risk check** (pre-trade): lookup participant's limits in an in-memory table (balance/margin/position, max order size, fat-finger collar vs last price). Deterministic and sub-10 µs; reject on failure. For retail brokers this check (buying power) sits at the broker; the exchange applies its own market-wide risk controls.
3. **Sequencer**: single logical writer that stamps each accepted command with `(partition_id, seq_no, timestamp_ns)`; this defines the **total order** (and thus time priority). Persists to the **journal** and replicates to standby sequencers/engines (before the engine acts) so nothing acknowledged can be lost.
4. **Matching engine** (single-threaded, deterministic) consumes commands in sequence order: validates, matches against the opposite book side, emits events: `Accepted`, `Trade(s)`, `Cancelled`, `Rejected`.
5. Events flow to: **execution report** router (to the participants' gateways), **market data publisher** (L1/L2/L3 incrementals and trade prints), **drop copy**, **journal/DB**.
6. End of day: engine snapshot; trades go to **clearing** (CCP) for netting and settlement.

### 6.2 Why this shape: LMAX-style "single writer, event-sourced, in-memory"
- **One thread owns each order book** → no locks, no cache-coherence traffic, no races; the sequence of events *is* the ordering ([LMAX Disruptor architecture](https://martinfowler.com/articles/lmax.html)).
- The thread never blocks on I/O: input from a **ring buffer** (Disruptor/Aeron), output to other ring buffers consumed by separate threads (journaling, publishing, replies).
- State is in memory; the journal + snapshots give durability and recoverability.

## 7. Deep dives

### 7.1 Sequencer, determinism, and fault tolerance

**Sequencer:** the single most critical component: *"What happened first?"* Options:
1. **Single sequencer per partition** (hot-standby for HA): all inbound messages for a set of symbols go through one process that assigns monotonically increasing `seq_no` and a hardware timestamp (PTP-synced NIC). Throughput of 1–5 M msgs/s per thread. For global fairness across gateways, each gateway forwards to the sequencer over equal-latency links; arrival order at the sequencer = priority.
2. **Sequencer = consensus log (Raft/Paxos):** the total order is the replicated log; a command is "accepted" when a quorum has persisted it. Adds ~20–100 µs per op in-rack (RDMA/DPDK Raft implementations are lower) but gives automatic failover without split brain ([Raft](../12-distributed-systems-advanced/01-consensus-paxos-raft.md)). Used by modern designs (e.g. Aeron Cluster, which replicates the input stream across a Raft group).
3. **Gateway-side stamping** (not safe — clocks differ). Use a *single* ordering point.

**Determinism:** the matching engine is a **pure state machine**: `(state, command) → (state', events)`. Requirements: no wall-clock reads (use sequencer timestamp carried in the command), no randomness, no hash-map iteration order dependence, no floating point, no multithreading in the logic, no dependence on external services/I/O. Same input log ⇒ **bit-identical** output on any replica. This enables:
- **Hot standby** running the identical engine on the replicated stream (**state machine replication**); on primary failure the standby already has the exact state; switch over in sub-second via leader election (heartbeat, lease, fencing token so the old primary can't publish).
- **Recovery:** load last snapshot + replay journal from snapshot's seq_no.
- **Testing/audit:** replay a production day in staging and diff outputs; regulators can reproduce disputes.
- **No duplicate outputs:** downstream consumers dedupe by `(partition, seq_no, event_idx)`.

**Exactly-once effects:** outputs are derived events carrying sequence numbers; consumers track last seq; gaps trigger retransmission. No distributed transaction across order books (an order touches **one** symbol → one engine) — multi-leg/spread orders require special handling by co-locating the legs on one engine.

**Durability vs latency:** acking after replicating to **memory of a standby** (and async flush to disk) gives RPO 0 against single-node failure at ~10 µs; fsync-per-order (≥ 50 µs on NVMe, ms on SATA) is avoided; battery/persistent memory or replicated journal across racks gives safety. Correlated failure of the whole replicated set is covered by the synchronous cross-rack replica plus async DR site (RPO of a few ms there — an explicit, regulated trade-off).

**Failover process:**
1. Heartbeat loss (e.g. 3 × 100 µs–1 ms intervals; or lease expiry) → standby promoted by a coordinator (ZooKeeper/etcd/Raft) with a **fencing epoch**.
2. Standby verifies it has applied up to the last committed seq (it must, since the primary only acked after replication).
3. Gateways reconnect (or are re-pointed via VIP/multicast group), sessions use sequence-number resync to retransmit unacked messages; participants' open orders remain intact because state was replicated.
4. Old primary, if alive, is fenced (STONITH/ epoch check on journal writes).

### 7.2 Order book data structures and matching algorithm

**Requirements** per operation:
- Add limit order at a price (must insert into level queue — O(1) ideally).
- Cancel by order_id (O(1)).
- Find best bid/offer (O(1)).
- Match: walk the best price levels, consuming FIFO (O(#fills)).
- Iterate depth for market data (best N levels).

**Structure:**
```
Book:
  bids: ordered map price → PriceLevel   (best = highest)     asks: ordered map price → PriceLevel (best = lowest)
  PriceLevel: { price, total_qty, doubly-linked FIFO list of Orders }   # intrusive list: O(1) append at tail, O(1) unlink on cancel
  orders: hash map  order_id → Order* (which holds its level pointer)
  best_bid / best_ask: cached pointers
```
Choices for the ordered price index:
| Structure | Insert level | Best | Notes |
|---|---|---|---|
| Balanced tree (`std::map`, red-black) | O(log L) | O(1) cached | Simple; pointer chasing is cache-unfriendly; L = number of distinct levels (small, ~100s) |
| **Array indexed by price tick** (price − min_tick) → level pointer | **O(1)** | O(1) w/ bitmap/`__builtin_clz` to find next non-empty | **Fastest** when price range is bounded (within ±X % of last trade; ticks are discrete); wasteful for wide ranges → use a window + overflow tree |
| Skip list / B-tree / sorted vector | O(log L) / O(L) | O(1) | Sorted vector with few levels is cache-friendly; binary search over contiguous array wins for small L |
| Heap (priority queue) | O(log n) | O(1) | **Not enough**: cancel by id in the middle is O(n) without an index; breaking FIFO within a price is awkward → avoid |

**Matching pseudo-code (price-time priority, limit order):**
```python
def on_limit_order(o):
    book = books[o.symbol]
    opposite = book.asks if o.side == BUY else book.bids
    while o.qty > 0 and opposite and crosses(o, opposite.best_level.price):
        level = opposite.best_level
        resting = level.head
        fill_qty = min(o.qty, resting.qty)
        emit(Trade(price=level.price, qty=fill_qty, buyer=..., seller=..., aggressor=o))   # trades at RESTING order's price
        o.qty -= fill_qty; resting.qty -= fill_qty; level.total_qty -= fill_qty
        if resting.qty == 0: level.pop_head(); orders.pop(resting.id)
        if level.empty(): opposite.remove(level)
    if o.qty > 0:
        if o.tif == IOC or o.tif == FOK: cancel_remainder(o)        # FOK must be pre-checked to avoid partial fills
        else: book.add_resting(o)                                     # joins tail of its price level (time priority)
```
Details to mention: **trade price = resting order price**; **market orders** match until filled or the book is empty (with price-protection collars); **FOK** pre-checks total liquidity at crossing prices before executing; **replace** that increases size or changes price = cancel + new (loses priority); decreasing quantity keeps priority; **self-trade prevention** (cancel oldest/newest/both); **odd lots, tick-size, lot-size** validation; **opening/closing auctions** compute the single price maximising executable volume (uncross) then match — a batch algorithm instead of continuous matching; **circuit breakers** (limit-up/limit-down, halts).

**Performance engineering:** objects in **pre-allocated pools/arenas** (no malloc in the hot path), contiguous arrays, intrusive lists, integer prices, branch-predictable code, CPU pinning, huge pages, NUMA-aware memory, avoid false sharing (cache-line padding), JVM variants use off-heap memory/Agrona/Disruptor with GC-free steady state (or run C++/Rust/FPGA). Measurement: record HdrHistogram of per-message latency; tail matters more than mean.

### 7.3 Low-latency architecture and network

- **Colocation & cross-connects:** participants place servers in the exchange datacenter; **equal-length fiber** to the matching engine's switch to ensure fairness; exchange itself runs on bare metal, no hypervisor, no cloud noisy neighbours.
- **Kernel bypass** (DPDK, Solarflare/OpenOnload, RDMA/RoCE): bypass TCP/IP stack and syscalls → µs latency, no context switches; **busy-poll** (spin) threads pinned to isolated cores (`isolcpus`, `nohz_full`, IRQ affinity); disable power-saving C-states, hyperthreading often off.
- **Single-writer principle & mechanical sympathy:** avoid locks and shared mutable state; communicate by lock-free ring buffers (Disruptor) with sequence numbers; batch where it doesn't increase tail.
- **Protocols:** binary fixed-layout (SBE, ITCH/OUCH), no JSON/XML/protobuf parsing (varint decoding), zero-copy; avoid allocations/GC (preallocate; or use languages without GC).
- **Timing:** **PTP/GPS-disciplined clocks** with hardware NIC timestamps; every event stamped at ingress/egress for audit and latency analysis; regulations (MiFID II) require ≤ 100 µs divergence from UTC for high-frequency trading.
- **FPGA/ASIC** tiers (market data decoding, order entry risk checks, even matching) push to sub-µs; mention but don't design.
- **Fairness mechanisms:** equal cable lengths; **randomised/"speed bump" delays** (IEX's 350 µs coil) to mitigate latency arbitrage; batching by sequence (frequent batch auctions as research alternative); identical gateway hardware.

### 7.4 Market data dissemination

Goal: broadcast every book change to thousands of consumers with minimal and *equal* delay.

- **Publisher** consumes the engine's event stream, builds incremental messages, assigns a per-channel **sequence number**, and sends via **UDP multicast** (A/B feeds on separate networks for redundancy — consumers arbitrate by sequence, taking whichever arrives first, so a drop on one feed is covered by the other).
- Tiers: **L1** (top of book, public & cheap), **L2** (aggregated price-level depth, N levels), **L3/market-by-order** (every order add/modify/cancel — premium; consumers rebuild the full book). **Consolidated tape** (SIP) aggregates across venues.
- **Gap handling:** UDP loses packets → consumers detect seq gaps → request retransmit from a **TCP replay server**, or resync from a periodic **snapshot channel** (full book + last seq, then apply increments > seq).
- **Slow consumers** can't block publishers: multicast is fire-and-forget; for TCP/WebSocket retail feeds, use per-subscriber queues with **conflation** (send only latest quote for a symbol when the client is slow — OK for L1, not for trades) and disconnect on overflow ([back pressure](../07-asynchronism/03-back-pressure.md)).
- **Fan-out for retail/websocket:** a separate distribution tier ([pub/sub](../07-asynchronism/06-publish-subscribe.md)) fans out from the multicast feed to web/mobile via WebSocket gateways, throttled (e.g. 1–4 updates/s per symbol for retail), delayed 15 min for free tiers; CDN-style caching for snapshots/candles ([CDN](./32-content-delivery-network.md)).
- **OHLC candles/aggregates:** computed by a downstream consumer (stream processing) into a time-series store, not by the engine (keep the matching thread pure).
- **Latency parity:** all subscribers on the same multicast group see the packet at (nearly) the same time because the switch replicates it — impossible with per-subscriber unicast writes, which would serialise sends and advantage early recipients.

### 7.5 Scaling the exchange: sharding and hot symbols
- **Partition by symbol:** each symbol's book is owned by exactly one engine (a total order per symbol is all that's required) → shard symbols across engines/cores; ~100 shards cover 5 000 symbols with room. A **routing table** (symbol → shard) is static per trading day (changed only at start-of-day), kept in gateways.
- **Hot symbols** (a meme-stock day; one symbol = 20 % of flow): one symbol can't be split across engines without breaking time priority. Instead give it a **dedicated core/machine**, trim per-message work (move risk/logging off-thread), and use faster hardware (higher clock, FPGA). A single book thread at 1–5 M msg/s handles >> realistic per-symbol peaks (~100 k/s).
- **Cross-symbol operations** (ETF baskets, spread/combo orders): co-locate related symbols on the same shard; or route through an orchestrator with all-or-none semantics (rare).
- **Capacity beyond one site:** more exchanges/venues rather than one global book; regulation requires national best bid/offer routing across venues (smart order routers at brokers).

## 8. Scaling, bottlenecks & failure modes

| Failure / bottleneck | Impact | Mitigation |
|---|---|---|
| Matching engine crash | Trading halt for the symbols | Hot standby on identical stream (sub-second failover), snapshot + journal replay, fencing |
| Sequencer failure | No new orders | Replicated sequencer (Raft/active-passive with fencing); gateways buffer & retry briefly |
| **Split-brain** (two primaries) | Duplicate/conflicting trades | Epoch fencing tokens, quorum-based leader election, STONITH, journal accepts writes only from current epoch |
| Gateway overload / bad client | Floods order entry | Per-session token bucket, message throttles, kill-switch, "cancel on disconnect" |
| **GC pause / jitter** | Latency spikes → unfair | No-GC language or off-heap & pre-allocation; isolated cores; no allocations on hot path |
| Network packet loss (multicast) | Missing market data | A/B feeds, sequence gap detection, replay + snapshot |
| **Clock drift** | Audit violations, wrong priority | GPS/PTP with hardware timestamps; monitor offsets; order uses sequence not time |
| Fat-finger / runaway algo | Market disruption | Pre-trade price collars, max order size, order-rate limits, kill switch, circuit breakers |
| Journal disk slow | Back pressure on sequencer | NVMe/persistent memory, async flush after replica ack, dedicated journaling thread |
| Data-center loss | Total outage | DR site with async replication; failover is a *business* decision with reconciliation (RPO > 0 → participants reconcile via drop copy) |
| Reconciliation break | Participants and exchange disagree | Drop copy, end-of-day recon on sequence numbers, immutable log as truth |
| Order-book memory growth | Millions of stale resting orders | Day orders expire at close; GTC persisted & reloaded; per-participant open-order caps |
| Software deploys | Risk of regression | Run new version in shadow on live stream, diff outputs; deploy outside trading hours; canary on a few low-volume symbols |

**What breaks first at 10× load:** the **single sequencer/gateway fan-in** and **market data fan-out** (not the book); solution: multiple sequencer partitions by symbol-group, more gateways, hierarchical multicast, and trimmed message formats.

## 9. Trade-offs & alternatives

| Decision | Choice | Alternative | Rationale |
|---|---|---|---|
| Concurrency | Single-threaded per symbol, event-sourced | Multi-threaded with locks | Determinism + no contention; one core is fast enough |
| Replication | State-machine replication of input stream | DB replication of state | Replaying commands yields identical state; much cheaper |
| Ordering | Sequencer (+ Raft for HA) | Timestamps from clients | Clocks can't give a fair total order |
| Persistence | Journal in-memory replicated + async disk | Sync DB write per order | µs vs ms |
| Transport | Multicast UDP w/ A/B feeds | TCP per subscriber | Equal latency + scale |
| Languages | C++/Rust/Java (off-heap) | Typical microservice stack | Predictable latency, zero-alloc |
| Matching rule | Price-time (FIFO) | Pro-rata / size-priority / frequent batch auctions | FIFO is standard for equities; pro-rata for rate futures; FBA reduces speed races |
| Deployment | Bare-metal colocated | Public cloud | µs vs ms; though crypto exchanges and some brokers do run in cloud (ms-level) |
| Consistency | Strong, single ordering point (CP) | Eventual | An exchange must never double-fill; halts are preferable to incorrect state |
| Availability model | Active-passive replicated state | Active-active matching on same symbol | Active-active would require consensus per order or deterministic parallel replay — only passive replicas execute |

## 10. Follow-up questions (with answers)

1. **How do you guarantee price-time priority across multiple gateways?** All gateways forward to a single sequencer per partition; its sequence number defines priority. Gateways don't stamp; network paths to the sequencer are equalised for fairness.
2. **How do you make failover lossless?** Replicate the sequenced input stream to a hot standby before acknowledging; since the engine is deterministic, the standby reproduces the exact book. Fence the old primary with an epoch/term; sessions resync via sequence numbers.
3. **Why not use a database for the order book?** Per-order DB round-trips (hundreds of µs–ms, locking, fsync) can't reach µs latencies; the book is small and fits in cache; durability comes from the event journal + snapshots instead; DBs are downstream for queries/audit.
4. **Which data structure for the order book?** Hash map for order_id → node (O(1) cancel); per price a FIFO intrusive linked list; price levels in an array-indexed-by-tick (or sorted container) with cached best bid/ask; a plain heap fails because cancel-by-id and FIFO within a price need more than a min/max extract.
5. **How do you handle a cancel racing a fill?** Both are sequenced commands; whichever has the lower sequence number wins. The cancel of an already-filled order returns a "too late to cancel" reject; clients must treat fills as authoritative.
6. **How do you scale beyond a single machine?** Shard by symbol; each symbol has exactly one engine so no cross-shard coordination. Add shards for more symbols; dedicate hardware to hot symbols; scale gateways horizontally; multicast for market data.
7. **How do you handle market data for millions of retail users?** A tiered fan-out: the exchange publishes multicast to institutional subscribers; a distribution tier consumes it and serves WebSocket/REST to retail with conflation, throttling and caching (snapshots, OHLC). Slow consumers conflated or dropped.
8. **How do you ensure fairness among participants?** Equal-length cross-connects, identical gateway hardware/paths, FIFO sequencing, hardware timestamps, no privileged APIs; optional speed bumps; audit trail to verify.
9. **How would you test the matching engine?** Deterministic replay of recorded days comparing outputs byte-for-byte; property-based tests (conservation of quantity, no crossed book after matching, price-time priority invariants); fuzzing; shadow-run new versions on live traffic; latency regression tests with HdrHistogram.
10. **What happens during a partition between the primary and standby?** The primary can't get replication acks, so it stops acknowledging new orders (CP) rather than diverge; the coordinator fences it and promotes the standby only if a quorum agrees; consistency over availability.
11. **How do you support opening/closing auctions?** In auction phase, orders accumulate without matching; at the cross time the engine computes the equilibrium price maximising matched volume (min imbalance, reference price tie-break), executes all at that price in time priority, then switches to continuous matching.
12. **How are trades settled?** Matched trades are sent to a clearing house/CCP (novation), netted per participant, and settled T+1 in custody systems (securities vs cash, DvP). Not in the hot path; reconcile with sequence-numbered trade reports.
13. **How do you protect against a runaway algorithm?** Pre-trade risk: max order size/notional, price collars, per-second message limits, position limits, automated kill switch, exchange-wide circuit breakers and halts.
14. **Could you build this on the cloud?** For equities exchanges, no — latency and jitter. For crypto/regional venues with ms-level targets, yes on dedicated/bare-metal instances in one AZ with placement groups, the same single-writer/sequencer design, and Raft replication across AZs at added latency (~1 ms).

## 11. Level calibration

| Level | Expectations |
|---|---|
| **Mid** | Gateway → order service → matching → DB; buy/sell books with priority queues; sharding by symbol; message queue for trades; basic WebSocket market data. May use a DB per order (flag latency) but should recognise price-time priority. |
| **Senior** | In-memory single-threaded matching per symbol; correct book structures (hash + FIFO lists + ordered levels); sequencer & event log; hot standby/replay; deterministic design; risk checks; multicast market data; numbers showing throughput is easy but latency/jitter is hard; failure handling. |
| **Staff** | Full determinism & state-machine replication with fencing/consensus choices; latency budget engineering (kernel bypass, core pinning, no-GC, PTP); fairness & regulatory design (audit, clock sync, circuit breakers, auctions); DR/RPO decisions and reconciliation; hot-symbol strategy; testing via replay/shadow; cost and operational model; extending to multi-asset, cross-venue routing and clearing integration. |

## 12. Pitfalls / red flags

- 🔴 Using floating-point for prices/quantities.
- 🔴 REST + microservices + relational DB in the order path; or Kafka between gateway and matching as the critical path without justification.
- 🔴 Multi-threaded matching with locks / non-deterministic logic; using wall-clock time inside the engine.
- 🔴 Using a plain heap/priority queue and ignoring cancels by id and FIFO within price.
- 🔴 No total-order mechanism (sequencer) → ambiguous priority.
- 🔴 Active-active matching on the same symbol "for availability" without addressing ordering.
- 🔴 Per-subscriber TCP unicast market data fan-out at exchange level.
- 🔴 Forgetting audit trails, risk checks, circuit breakers, and clock sync.
- ⚠️ Over-scaling: designing 100 shards "for throughput" while ignoring that one core handles millions of msgs/s.

## 13. Roadmap concepts used (cross-links) & sources

**In this repo**
- [Latency vs throughput](../01-foundations/04-latency-vs-throughput.md) · [Back-of-envelope estimation](../01-foundations/05-back-of-envelope-estimation.md) · [Performance vs scalability](../01-foundations/03-performance-vs-scalability.md)
- [Consensus (Raft)](../12-distributed-systems-advanced/01-consensus-paxos-raft.md) · [Time, clocks & ordering](../12-distributed-systems-advanced/03-time-clocks-and-ordering.md) · [Distributed transactions](../12-distributed-systems-advanced/02-distributed-transactions-saga-2pc.md) · [CDC & outbox](../12-distributed-systems-advanced/06-gossip-quorum-crdt-and-cdc.md)
- [Availability patterns (failover)](../02-cap-consistency-availability/04-availability-patterns.md) · [CAP theorem](../02-cap-consistency-availability/01-cap-theorem.md) · [Consistency patterns](../02-cap-consistency-availability/03-consistency-patterns.md)
- [Event sourcing/CQRS](../10-cloud-design-patterns/02-data-management-patterns.md) · [Pub/sub](../07-asynchronism/06-publish-subscribe.md) · [Kafka](../07-asynchronism/05-kafka-and-event-streaming.md) · [Back pressure](../07-asynchronism/03-back-pressure.md) · [Data & I/O anti-patterns](../08-performance-antipatterns/01-data-and-io-antipatterns.md)
- [Real-time communication (WebSocket)](../03-networking-dns-cdn/05-realtime-communication.md) · [Health monitoring](../09-monitoring/01-health-availability-performance-monitoring.md)
- Related cases: [Payment system](./20-payment-system.md) · [Digital wallet](./21-digital-wallet-upi.md) · [Distributed message queue](./23-distributed-message-queue-kafka.md) · [Ad click aggregation](./36-ad-click-aggregation.md) · [Leaderboard](./28-leaderboard.md)
- LLD: [Stock brokerage](../../LLD/06-lld-problems/30-stock-brokerage.md) · [Online auction](../../LLD/06-lld-problems/21-online-auction.md)

**External sources**
- Martin Fowler — [The LMAX Architecture](https://martinfowler.com/articles/lmax.html) · LMAX — [Disruptor](https://lmax-exchange.github.io/disruptor/)
- Real Logic — [Aeron (messaging) & Aeron Cluster](https://github.com/real-logic/aeron)
- FIX Trading Community — [FIX Protocol](https://www.fixtrading.org/) (Nasdaq publishes its ITCH/OUCH binary protocol specs on nasdaqtrader.com)
- Budish, Cramton, Shim — [The High-Frequency Trading Arms Race: Frequent Batch Auctions (QJE 2015)](https://academic.oup.com/qje/article/130/4/1547/1916146)
- Alex Xu & Sahn Lam — *System Design Interview Vol. 2*, "Stock Exchange" chapter · [ByteByteGo system-design-101](https://github.com/ByteByteGoHq/system-design-101) · [system-design-primer](https://github.com/donnemartin/system-design-primer)
