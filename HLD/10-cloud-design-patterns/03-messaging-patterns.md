# Cloud Design Patterns — Messaging

> **Roadmap node(s):** Cloud Design Patterns (Asynchronous Request-Reply, Claim Check, Choreography, Competing Consumers, Pipes and Filters, Priority Queue, Queue-Based Load Leveling, Scheduler Agent Supervisor, Sequential Convoy, Publisher/Subscriber) · **Level:** Intermediate · **Read time:** ~45 min
> **Prerequisites:** [Message queues](../07-asynchronism/01-message-queues.md), [Publish/subscribe](../07-asynchronism/06-publish-subscribe.md), [Kafka & event streaming](../07-asynchronism/05-kafka-and-event-streaming.md), [Idempotent operations](../07-asynchronism/04-idempotent-operations.md)

## 1. TL;DR

- Messaging patterns let components communicate **asynchronously and loosely coupled** through queues/topics — absorbing bursts, isolating failures and scaling consumers independently.
- **Queue-Based Load Leveling** (QBLL) buffers spikes; **Competing Consumers** scales the processing; **Priority Queue** protects urgent work; **Sequential Convoy** keeps *per-key ordering* while still parallelising across keys.
- **Claim Check** keeps big payloads out of the broker; **Asynchronous Request-Reply** gives HTTP clients a result for long jobs (202 + status URL).
- **Pub/Sub** fans events out to many independent subscribers; **Choreography** builds workflows out of events with no central coordinator (vs. orchestration/Scheduler-Agent-Supervisor).
- **Pipes & Filters** (messaging view) chains small stages through queues; **Scheduler Agent Supervisor** coordinates multi-step distributed work and recovers from failures.
- Default assumptions: delivery is **at-least-once**, order is **not** global, consumers must be **idempotent**.

## 2. Why this matters in interviews

- Any "handle spikes", "process uploads", "send notifications", "order workflow" design leads here: [notification system](../13-case-studies/09-notification-system.md), [payment system](../13-case-studies/20-payment-system.md), [web crawler](../13-case-studies/07-web-crawler.md), [job scheduler](../13-case-studies/24-distributed-job-scheduler.md), [Kafka design](../13-case-studies/23-distributed-message-queue-kafka.md).
- Interviewers probe the **semantics**: ordering, duplicates, poison messages, back pressure, exactly-once myths — not product names.
- Frequently reported at: Amazon (SQS/SNS culture), Uber, LinkedIn, Stripe. *Implied by: asynchronism module.*

## 3. Core concepts (from first principles)

A **synchronous call** couples caller and callee in time (callee must be up *now*, fast enough) and in capacity (callee must handle the caller's peak). A **message broker** introduces a durable buffer in between.

| Term | Meaning |
|---|---|
| Queue | Point-to-point; each message processed by **one** consumer (of a group) |
| Topic | Pub/sub; each message delivered to **every** subscription |
| Consumer group | Set of consumers sharing a subscription → competing consumers |
| Visibility timeout / ack | Message hidden while processing; redelivered if not acked → at-least-once |
| DLQ | Dead-letter queue for poison messages after N attempts |
| Partition key | Determines ordering domain and parallelism (Kafka, Kinesis, SQS FIFO group id) |

```mermaid
flowchart LR
    P["Producers"] --> Q[["Queue / topic"]] --> C1["Consumer 1"] & C2["Consumer 2"] & C3["Consumer 3"]
    Q -. "after N failures" .-> DLQ[["Dead-letter queue"]]
```

Which pattern solves which problem:

| Problem | Pattern |
|---|---|
| Traffic spikes overwhelm backend | Queue-Based Load Leveling |
| One consumer too slow | Competing Consumers |
| Urgent work stuck behind bulk work | Priority Queue |
| Must process per-entity messages in order | Sequential Convoy |
| Messages are 50 MB | Claim Check |
| Client needs result of long-running job | Async Request-Reply |
| N systems react to one event | Publisher/Subscriber |
| Multi-service workflow without coordinator | Choreography |
| Multi-step workflow with recovery | Scheduler Agent Supervisor |
| Multi-stage processing | Pipes and Filters |

---

## Pattern 1: Asynchronous Request-Reply

**Problem.** A client (browser/mobile/partner) requests work that takes seconds-to-minutes (report generation, video transcode). Holding an HTTP connection open times out, wastes resources, and breaks on proxies/mobile networks. Backends are asynchronous, but the client still wants the result.

**Solution.** Decouple request and response: the API **accepts the request, enqueues the work, and immediately returns `202 Accepted`** with a **status endpoint** (`Location` header). The client **polls** it (or gets a webhook/WebSocket/SSE callback). When done, the status returns `200` with the result or a `303 See Other` to the result resource.

**How it works.**

```mermaid
sequenceDiagram
    participant C as Client
    participant API
    participant Q as Queue
    participant W as Worker
    participant S as Status store
    C->>API: POST /reports (Idempotency-Key)
    API->>S: create job 123 = PENDING
    API->>Q: enqueue job 123
    API-->>C: 202 Accepted, Location /jobs/123, Retry-After 2
    W->>Q: dequeue
    W->>W: process
    W->>S: job 123 = DONE (result URL)
    loop poll with backoff
      C->>API: GET /jobs/123
      API-->>C: 200 {status: RUNNING} ... then 303 /reports/987
    end
```

**When to use.** Operations > ~1–2 s; client behind proxies with timeouts; workloads that must be queued; third-party webhook-based flows.
**When NOT to use.** Fast operations (adds complexity); strict synchronous UX (checkout confirmation within 300 ms — do the critical step sync, async the rest); when you cannot store job state.

**Real-world example.** AWS S3 Glacier restores/Athena queries (`StartQueryExecution` → `GetQueryExecution`); Azure Resource Manager long-running operations (`Azure-AsyncOperation` header); Google long-running operations API; OpenAI/Stripe-like batch APIs; Temporal/Step Functions with callbacks.

**Code sketch** (runnable job API model with polling):

```python
import queue, threading, time, uuid

jobs, q = {}, queue.Queue()

def submit(payload):                                  # POST /reports -> 202 + job id
    jid = str(uuid.uuid4())[:8]; jobs[jid] = {"status": "PENDING", "result": None}
    q.put((jid, payload)); return {"http": 202, "location": f"/jobs/{jid}"}

def status(jid):                                      # GET /jobs/{id}
    j = jobs[jid]
    return {"http": 200, "status": j["status"]} if j["status"] != "DONE" else {"http": 303, "location": f"/results/{jid}"}

def worker():
    while True:
        jid, payload = q.get(); jobs[jid]["status"] = "RUNNING"
        time.sleep(0.2); jobs[jid].update(status="DONE", result=f"report({payload})"); q.task_done()

if __name__ == "__main__":
    threading.Thread(target=worker, daemon=True).start()
    r = submit("Q3"); jid = r["location"].split("/")[-1]; print(r)
    while (s := status(jid))["http"] == 200: print("poll:", s); time.sleep(0.1)
    print("final:", s, "->", jobs[jid]["result"])
```

**Interview questions.**
- *Polling vs webhook vs WebSocket?* Polling is simplest and firewall-friendly (use `Retry-After` + backoff); webhooks serve server-to-server; WebSockets/SSE for live UIs ([real-time](../03-networking-dns-cdn/05-realtime-communication.md)).
- *Idempotency?* Client sends an `Idempotency-Key`; server returns the same job for retries ([idempotent ops](../07-asynchronism/04-idempotent-operations.md)).
- *What if the worker dies mid-job?* Visibility timeout → redelivery; job record has attempt count + heartbeats; expired `RUNNING` jobs are re-queued (supervisor).

---

## Pattern 2: Claim Check

**Problem.** Messages carry large payloads (images, documents, 20 MB JSON). Brokers have size limits (SQS 256 KB, Kafka default ~1 MB, Service Bus 256 KB–100 MB), big messages slow the broker, bloat replication and storage, and risk exposing sensitive data to every consumer/log.

**Solution.** **Store the payload in external storage** (object store/DB) and send only a **claim check** — a small message with a reference (URL/key, size, checksum, content-type). The consumer redeems the check by fetching the payload. Add lifecycle/TTL cleanup of payloads.

**How it works.**

```mermaid
sequenceDiagram
    participant P as Producer
    participant S as Object store
    participant Q as Queue
    participant C as Consumer
    P->>S: PUT payload (s3://bucket/2025/uuid)
    P->>Q: send {ref: s3://..., sha256, size}
    Q-->>C: deliver claim check
    C->>S: GET payload (using ref)
    C->>C: process, then ack
    Note over S: lifecycle rule deletes after 7 days
```

**When to use.** Payloads above broker limits or above ~100s of KB; fan-out where only some consumers need the payload; sensitive payload needing separate access control/encryption.
**When NOT to use.** Small messages (extra hop and failure mode); when the payload store is not durable/available as the broker; when you need atomicity between payload and message (the two writes are not transactional — write payload **first**, then message; orphaned payloads cleaned by lifecycle).

**Real-world example.** AWS **SQS Extended Client Library** (S3 payloads), Azure Service Bus/Event Grid + Blob, Kafka + S3 (references in topics; Confluent guidance), Enterprise Integration Patterns "Claim Check", email attachments in transactional pipelines.

**Code sketch** (runnable):

```python
import hashlib, json, uuid
blob_store, queue_ = {}, []                          # stand-ins for S3 and SQS

def send_large(payload: bytes, meta: dict):
    key = f"payloads/{uuid.uuid4()}"; blob_store[key] = payload             # 1) store first
    queue_.append(json.dumps({"ref": key, "size": len(payload),
                              "sha256": hashlib.sha256(payload).hexdigest(), **meta}))  # 2) then send

def receive():
    msg = json.loads(queue_.pop(0)); data = blob_store[msg["ref"]]
    assert hashlib.sha256(data).hexdigest() == msg["sha256"], "corrupt payload"
    return msg, data

if __name__ == "__main__":
    send_large(b"x" * 5_000_000, {"type": "video.uploaded"})
    print("queue msg bytes:", len(queue_[0]))        # tiny
    m, d = receive(); print("redeemed", len(d), "bytes for", m["type"])
```

**Interview questions.**
- *Ordering of writes?* Payload first, message second; a failed message leaves an orphan payload (clean with TTL) — the reverse leaves a dangling reference (bad).
- *Security?* Pre-signed/scoped read URL (valet key) instead of exposing bucket creds; encrypt at rest; consumers' IAM scoped to the prefix.
- *Claim Check vs Valet Key?* Valet key = temporary credential to storage; claim check = message-level pointer. They combine well.

---

## Pattern 3: Choreography

**Problem.** A business process spans multiple services (order → payment → inventory → shipping). A central orchestrator becomes a coupling point/bottleneck and a "god service" that knows every other service's API.

**Solution.** **Each service reacts to events and emits its own events**; there is **no central controller**. The workflow emerges from subscriptions: `OrderPlaced` → Payment handles it → emits `PaymentCaptured` → Inventory reserves → emits `StockReserved` → Shipping ... Failures are handled by **compensating events** (`PaymentFailed` → Order cancels). Contrast with **orchestration** where a coordinator tells each step what to do ([saga](../12-distributed-systems-advanced/02-distributed-transactions-saga-2pc.md), [Scheduler Agent Supervisor](#pattern-8-scheduler-agent-supervisor)).

**How it works.**

```mermaid
flowchart LR
    O["Order svc"] -->|OrderPlaced| B[["Event bus / Kafka"]]
    B --> P["Payment svc"]
    P -->|PaymentCaptured| B
    B --> I["Inventory svc"]
    I -->|StockReserved| B
    B --> S["Shipping svc"]
    P -->|PaymentFailed| B
    B -->|"compensate"| O
```

| | Choreography | Orchestration |
|---|---|---|
| Coupling | Low (services know events, not each other) | Orchestrator knows all steps |
| Visibility | Hard — flow is implicit | Easy — one place defines it |
| Change | Add subscriber without touching others | Edit the orchestrator |
| Failure handling | Distributed compensations; cyclic dependencies risk | Centralised retries, timeouts, compensation |
| Best for | Few steps, independent teams, event-driven domains | Many steps, strict ordering/deadlines, complex rollback |

**When to use.** Simple workflows (≤3–4 steps); autonomous teams; adding consumers without changing producers; high decoupling.
**When NOT to use.** Complex flows with branches and timeouts (becomes spaghetti — "who emits what?"); need for end-to-end visibility/SLAs; risk of **cyclic event dependencies**; difficult debugging without distributed tracing and correlation IDs.

**Real-world example.** E-commerce order flows on Kafka/EventBridge; Uber's early microservice event flows; AWS EventBridge rules; Netflix's event-driven studio systems; vs. orchestration with **Temporal / AWS Step Functions / Netflix Conductor / Camunda**.

**Code sketch** (runnable mini event bus with choreographed saga + compensation):

```python
from collections import defaultdict
handlers = defaultdict(list)
def on(evt):                       # decorator subscribing a service handler
    def d(fn): handlers[evt].append(fn); return fn
    return d
def emit(evt, **p): print(f"  event {evt} {p}"); [h(**p) for h in handlers[evt]]

stock = {"book": 1}
@on("OrderPlaced")
def payment(order, item, ok=True):  emit("PaymentCaptured" if ok else "PaymentFailed", order=order, item=item)
@on("PaymentCaptured")
def inventory(order, item):
    if stock[item] > 0: stock[item] -= 1; emit("StockReserved", order=order, item=item)
    else: emit("OutOfStock", order=order, item=item)
@on("StockReserved")
def shipping(order, item): print(f"  shipping order {order}")
@on("OutOfStock")
def refund(order, item): print(f"  COMPENSATE: refund payment for {order}")   # compensating action

if __name__ == "__main__":
    print("order 1:"); emit("OrderPlaced", order=1, item="book")
    print("order 2 (no stock):"); emit("OrderPlaced", order=2, item="book")
```

**Interview questions.**
- *Choreography vs orchestration — which do you choose?* Choreography for simple, decoupled flows; orchestration (Temporal/Step Functions) when flows are long, have timeouts/branches, or need visibility. Hybrid is common: orchestrate within a bounded context, choreograph between them.
- *How do you debug a choreographed flow?* Correlation IDs on every event, distributed tracing, an event catalogue/schema registry, a read-only "process view" projection.
- *How avoid duplicate processing?* Idempotent handlers keyed by event id; outbox for publishing.

---

## Pattern 4: Competing Consumers

**Problem.** A single consumer cannot keep up with the message arrival rate; throughput and availability are limited by one process; if it crashes, processing stops.

**Solution.** Run **multiple consumer instances against the same queue** (or consumer group). The broker delivers each message to **one** of them; add instances to scale, remove to save cost; if one dies, its unacked messages become visible again for others. Requires **idempotent** processing and handling of **ordering** (messages may be processed out of order).

**How it works.**

```mermaid
flowchart LR
    P["Producers"] --> Q[["Work queue"]]
    Q --> C1["Consumer A"]
    Q --> C2["Consumer B"]
    Q --> C3["Consumer C"]
    C1 & C2 & C3 --> DB[("Store")]
```

In **Kafka**, parallelism is bounded by the **partition count** (one partition → one consumer in a group); in **SQS**, any number of pollers; messages hidden by the **visibility timeout** during processing.

**When to use.** Variable load; independent tasks; high availability; horizontally scalable workers.
**When NOT to use.** Strict global ordering required (use a single consumer, or [Sequential Convoy](#pattern-9-sequential-convoy)); tasks that need shared mutable state without coordination; poison messages that loop forever without DLQ; very small workloads.

**Real-world example.** SQS + Lambda/ECS workers (auto-scaling on queue depth); Kafka consumer groups; RabbitMQ work queues with `prefetch`; Celery workers; Google Pub/Sub pull subscriptions; KEDA scaling Kubernetes deployments on queue length.

**Code sketch** (runnable; competing workers with retry/DLQ semantics):

```python
import queue, threading, time, collections

work, done, dlq = queue.Queue(), collections.Counter(), []
lock = threading.Lock()

def consumer(name):
    while True:
        try: job = work.get(timeout=0.3)
        except queue.Empty: return
        try:
            if job["id"] == 7: raise RuntimeError("poison")
            time.sleep(0.01)
            with lock: done[name] += 1
        except Exception:
            job["attempts"] += 1
            (work.put(job) if job["attempts"] < 3 else dlq.append(job))   # retry then DLQ
        finally: work.task_done()

if __name__ == "__main__":
    for i in range(30): work.put({"id": i, "attempts": 0})
    ts = [threading.Thread(target=consumer, args=(f"w{i}",)) for i in range(3)]
    [t.start() for t in ts]; [t.join() for t in ts]
    print("processed per worker:", dict(done), "| total", sum(done.values()), "| DLQ:", [j["id"] for j in dlq])
```

**Interview questions.**
- *How many consumers can you have?* Queue (SQS): unbounded; Kafka: ≤ partitions per group (extra consumers idle) → size partitions for peak parallelism (can't easily reduce later).
- *What if processing is not idempotent?* Duplicates will happen (visibility-timeout expiry, rebalance). Add dedup table/idempotency key or transactional processing.
- *Autoscaling signal?* Queue depth / age of oldest message / consumer lag (not CPU).

---

## Pattern 5: Pipes and Filters (messaging view)

**Problem.** Complex processing (ingest → validate → transform → enrich → persist) as one component can't scale stages independently, can't be reused, and one slow/failing step blocks everything. *(Design-time view of the pattern is in [Design & implementation patterns](01-design-and-implementation-patterns.md#pattern-10-pipes-and-filters).)*

**Solution.** Implement each **filter as an independent consumer/producer** connected by **durable queues/topics (the pipes)**. Each stage scales independently with Competing Consumers, can be retried in isolation, has its own DLQ, and can be reused/reordered.

**How it works.**

```mermaid
flowchart LR
    S["Source"] --> Q1[["q.raw"]] --> F1["Filter: validate (x3)"] --> Q2[["q.valid"]] --> F2["Filter: transform (x10)"] --> Q3[["q.transformed"]] --> F3["Filter: enrich+store (x5)"]
    F1 -.-> D1[["DLQ"]]
    F2 -.-> D2[["DLQ"]]
```

**When to use.** Multi-stage processing with different resource profiles (CPU-heavy transform, IO-heavy enrich); media/ETL pipelines; stages reused by multiple pipelines.
**When NOT to use.** Latency-sensitive paths (each queue hop adds ms–s); steps needing one atomic transaction; stages so small the messaging overhead dominates (fuse them into one filter — or use in-process pipes); when correlation/tracing across stages is absent.

**Real-world example.** Netflix video encoding pipelines (chunked, many stages); AWS S3 → SQS → Lambda chains; Kafka Streams/Flink topologies; Logstash; Azure Functions durable chains; ML feature pipelines.

**Code sketch** (queue-connected stages with a shared sentinel to shut down; runnable):

```python
import queue, threading
STOP = object()

def stage(fn, qin, qout):
    def run():
        while (item := qin.get()) is not STOP:
            r = fn(item)
            if r is not None: qout.put(r)          # None = filtered out
        qout.put(STOP)
    t = threading.Thread(target=run); t.start(); return t

if __name__ == "__main__":
    q1, q2, q3, out = (queue.Queue() for _ in range(4))
    ts = [stage(lambda x: x if x % 2 == 0 else None, q1, q2),   # filter evens
          stage(lambda x: x * x, q2, q3),                       # transform
          stage(lambda x: f"result={x}", q3, out)]              # format
    for i in range(1, 9): q1.put(i)
    q1.put(STOP); [t.join() for t in ts]
    print([out.get() for _ in range(out.qsize() - 1)])
```

**Interview questions.**
- *How do you keep stages consistent after a partial failure?* Idempotent stages + at-least-once pipes; DLQ + replay; correlate by id; for compensation, saga.
- *Where do you put back pressure?* Bounded queues + autoscale slow stage + upstream throttling ([back pressure](../07-asynchronism/03-back-pressure.md)).
- *Many small queues vs one stream with multiple consumers?* Kafka topics per stage give replay and consumer lag metrics per stage; SQS gives simple per-stage scaling.

---

## Pattern 6: Priority Queue

**Problem.** Some messages are more important (premium customer, password reset, payment) than others (bulk email, analytics export). In a single FIFO queue, a flood of low-priority messages delays urgent ones.

**Solution.** Give urgent messages priority. Two implementations: (1) **broker-level priority** (RabbitMQ `x-max-priority`, ActiveMQ) — consumers get higher-priority messages first; (2) **separate queues per priority** with consumer pools sized differently and/or weighted polling (e.g. 70/20/10) — works with brokers without priorities (SQS, Kafka). Guard against **starvation** of low priority.

**How it works.**

```mermaid
flowchart LR
    P["Producers"] --> R{"Router by priority"}
    R -->|"high"| QH[["q.high"]]
    R -->|"normal"| QN[["q.normal"]]
    R -->|"low"| QL[["q.low"]]
    QH --> W1["Workers: 6"]
    QN --> W2["Workers: 3"]
    QL --> W3["Workers: 1 (scale-to-zero ok)"]
```

**When to use.** Mixed-criticality workloads; SLA tiers (paid vs free); protecting interactive actions from batch.
**When NOT to use.** All messages same importance; strict FIFO needed; risk of low-priority starvation without aging; a single shared queue of limited broker priority levels (RabbitMQ recommends ≤ ~10 levels; more costs CPU).

**Real-world example.** RabbitMQ priority queues; separate SQS queues (`jobs-high`, `jobs-low`) with different consumer fleets; Kafka with separate topics; Sidekiq/Celery named queues with weights; Linux CFS/packet QoS as analogy; Uber's multi-tier Kafka topics (retry/priority).

**Code sketch** (runnable; weighted polling with aging to prevent starvation):

```python
import heapq, itertools, time

class PQ:
    def __init__(self, age_boost=0.5):              # each second waiting gains 0.5 priority levels
        self.h, self.c, self.boost = [], itertools.count(), age_boost
    def put(self, prio, item, now=None): self.h.append((prio, now if now is not None else time.time(), next(self.c), item))
    def get(self, now=None):
        now = now if now is not None else time.time()
        best = min(self.h, key=lambda e: e[0] - self.boost * (now - e[1]))    # lower = more urgent
        self.h.remove(best); return best[3]

if __name__ == "__main__":
    q = PQ(); t0 = 0
    q.put(2, "bulk-email-1", t0); q.put(0, "password-reset", t0 + 1); q.put(1, "invoice", t0 + 1)
    print([q.get(now=t0 + 1) for _ in range(3)])    # urgent first
    q = PQ(); q.put(2, "old-low", 0); q.put(0, "new-high", 10)
    print("aging ->", q.get(now=10))                 # old low job eventually overtakes
```

**Interview questions.**
- *Starvation?* Use aging, reserved capacity (e.g. low queue always gets 10 %), or weighted fair queuing.
- *Priority within Kafka?* No native priority; use separate topics/partitions with dedicated consumer groups.
- *Priority vs rate limiting?* Priority decides **order**; rate limiting/[throttling](../11-reliability-resiliency-security/01-high-availability-patterns.md#pattern-6-throttling) decides **admission**. Often combined.

---

## Pattern 7: Queue-Based Load Leveling (QBLL)

**Problem.** A backend service (DB, payment API, legacy system) is sized for average load but receives **intermittent heavy bursts**. Directly calling it causes timeouts, failures, and cascading overload; sizing for peak is wasteful.

**Solution.** Insert a **queue as a buffer** between producers and the service. Producers enqueue at burst rate; the consumer drains at a **controlled, sustainable rate**. The service sees a smoothed load; latency during bursts increases (queueing delay) but requests aren't lost. *(Appears in both the availability and resiliency groupings: [HA](../11-reliability-resiliency-security/01-high-availability-patterns.md#pattern-4-queue-based-load-leveling), [resiliency](../11-reliability-resiliency-security/02-resiliency-patterns.md#pattern-6-queue-based-load-leveling-qbll).)*

**How it works.**

```mermaid
flowchart LR
    subgraph Producers
      A["Burst: 5000 req/s"]
    end
    A --> Q[["Durable queue (absorbs spike)"]]
    Q -->|"steady 500 msg/s"| W["Consumer(s) at controlled rate"] --> S[("Backend service/DB")]
    Q -. "depth/age alarm" .-> AS["Autoscaler / alert"]
```

Sizing: if a burst of 5,000/s lasts 60 s and the service drains 500/s, the backlog peaks at (5,000−500)×60 = **270,000 messages** and clears in ~9 minutes after the burst ends *(if average inflow is low)*. Choose retention and queue limits accordingly, and decide what the client sees (202 Accepted + later result).

**When to use.** Spiky write workloads; fragile downstreams; tasks where the user doesn't need the result immediately (email, thumbnails, analytics, order intake).
**When NOT to use.** Callers need a **synchronous low-latency** response (use cache/scale out instead, or combine with Async Request-Reply); continuously overloaded system (queue grows without bound — it only helps *transient* overload; need real capacity or load shedding); strict ordering plus parallelism conflicts.

**Real-world example.** SQS in front of RDS/payment processors (Black Friday order intake); Kafka as ingestion buffer for logs/metrics; Azure Service Bus / Storage Queue + Functions; Shopify/Stripe webhook delivery queues; Ticketing "virtual waiting rooms".

**Code sketch** (runnable; rate-limited drain with burst absorbed):

```python
import collections, time

class Backend:                                       # capacity: 5 requests per tick
    CAP = 5
    def handle(self, batch): return len(batch)

def simulate(arrivals):
    q, be, depth = collections.deque(), Backend(), []
    for tick, n in enumerate(arrivals):
        q.extend(range(n))                            # producers: bursty arrivals
        batch = [q.popleft() for _ in range(min(be.CAP, len(q)))]   # consumer drains at fixed rate
        be.handle(batch); depth.append(len(q))
    return depth

if __name__ == "__main__":
    arrivals = [1, 1, 30, 30, 1, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]   # burst of 60 over 2 ticks
    print("queue depth per tick:", simulate(arrivals))               # peaks, then drains; backend never > 5/tick
```

**Interview questions.**
- *What if the queue grows forever?* Sustained arrival > service rate → add consumers, scale backend, shed load, or reject with 429/503 using [back pressure](../07-asynchronism/03-back-pressure.md). QBLL only handles *bursts*.
- *What metrics?* Queue depth, **age of oldest message**, consumer lag, DLQ size, processing time. Alert on age (user impact), not only depth.
- *QBLL vs rate limiting?* QBLL delays work; rate limiting rejects/throttles it. QBLL smooths *internal* flows; rate limiting protects at the *edge*.

---

## Pattern 8: Scheduler Agent Supervisor

**Problem.** A business operation consists of **several steps across distributed services/agents** (book flight + hotel + car). Steps can fail, time out, or hang; the coordinator itself can crash. You need the whole operation to eventually complete or be undone — **fault-tolerant orchestration**.

**Solution.** Three roles: **Scheduler** drives the workflow and records state of each step in a **durable state store**; **Agents** perform the actual remote steps (call services, idempotently); **Supervisor** periodically scans the state store for steps that **failed or timed out** and asks the scheduler to retry or compensate (or fixes state itself). The state store makes the system **recoverable after any crash**. *(Full runnable implementation: [Resiliency patterns — Scheduler Agent Supervisor](../11-reliability-resiliency-security/02-resiliency-patterns.md#pattern-8-scheduler-agent-supervisor).)*

**How it works.**

```mermaid
flowchart TB
    SCH["Scheduler: advances workflow, writes step state"] -->|"dispatch step"| AG["Agent(s): call remote services"]
    AG -->|"result / failure"| ST[("State store: step, status, attempts, deadline")]
    SCH <--> ST
    SUP["Supervisor: scans for stuck/failed steps"] --> ST
    SUP -->|"retry / compensate / alert"| SCH
```

**When to use.** Multi-step distributed workflows that must be **recoverable**; calls to flaky external systems; long-running processes (minutes–days); you don't want a heavyweight engine.
**When NOT to use.** A workflow engine fits better (Temporal, Step Functions, Conductor — these *are* this pattern productised); simple two-step operations (just use retries and an outbox); steps not idempotent (retries will duplicate effects).

**Real-world example.** **Temporal/Cadence workflows**, AWS Step Functions (state machine + retries/catch), Netflix Conductor, Azure Durable Functions; Sagas implemented via orchestrators; Airflow (scheduler + workers + zombie detection = supervisor); Kubernetes controllers (reconcile loops) embody the supervisor idea.

**Code sketch** (state-store record and supervisor loop; the complete runnable version is in the resiliency file):

```python
# state store row per step
step = {"wf": "trip-17", "step": "book_hotel", "status": "RUNNING", "attempts": 1, "deadline": 1700000100}

def supervisor_tick(store, now, max_attempts=3):
    for s in store.find(status="RUNNING", deadline_lt=now):          # stuck: agent died or hung
        if s["attempts"] >= max_attempts: store.update(s, status="FAILED"); trigger_compensation(s["wf"])
        else: store.update(s, status="PENDING", attempts=s["attempts"] + 1)   # scheduler re-dispatches
```

**Interview questions.**
- *Why is a supervisor needed if the scheduler retries?* The scheduler itself can crash or lose in-memory timers; supervision based on **durable state + deadlines** works across restarts and covers "lost" steps nobody is retrying.
- *Compare to saga orchestration?* Same family: orchestrator + compensations. SAS emphasises monitoring/recovery of agents.
- *Idempotency?* Every agent call carries `workflow_id + step`; target services dedupe.

---

## Pattern 9: Sequential Convoy

**Problem.** You need **ordered processing of related messages** (all events for order #123, account #A) but still want **parallelism** across unrelated groups. A single FIFO consumer is a bottleneck; competing consumers destroy order.

**Solution.** **Group messages by a key** (session/entity id) and ensure that all messages with the same key are processed **sequentially by one consumer at a time**, while different keys are processed concurrently. Implement via **partitions keyed by hash(key)** or **message sessions** (a consumer locks a session). Often combined with a "convoy end" marker to release the session.

**How it works.**

```mermaid
flowchart LR
    P["Producers"] -->|"key=order-1"| PART0[["Partition 0 / session order-1"]]
    P -->|"key=order-2"| PART1[["Partition 1 / session order-2"]]
    P -->|"key=order-3"| PART0
    PART0 --> C1["Consumer A: strictly ordered per key"]
    PART1 --> C2["Consumer B"]
```

**When to use.** Per-entity state machines (order lifecycle: created → paid → shipped); event sourcing aggregates; CDC streams per row key; chat messages per conversation.
**When NOT to use.** Messages are independent (use plain competing consumers — higher throughput); head-of-line blocking is unacceptable (one poison/slow message blocks the entire key — needs DLQ/skip strategy); hot keys (one key = one consumer = max throughput cap).

**Real-world example.** **Kafka partition key** (ordering per key, consumer group parallelism across partitions); **SQS FIFO `MessageGroupId`**; **Azure Service Bus sessions**; **Kinesis shard partition key**; Google Pub/Sub ordering keys; Akka/Orleans actors (mailbox per entity).

**Code sketch** (runnable; per-key worker threads guarantee ordering, keys run in parallel):

```python
import queue, threading, collections, zlib

N = 3
lanes = [queue.Queue() for _ in range(N)]
processed = collections.defaultdict(list); lock = threading.Lock()

def lane_for(key): return lanes[zlib.crc32(key.encode()) % N]          # same key -> same lane -> ordered

def worker(q):
    while (m := q.get()) is not None:
        with lock: processed[m[0]].append(m[1])
        q.task_done()

if __name__ == "__main__":
    ts = [threading.Thread(target=worker, args=(q,)) for q in lanes]; [t.start() for t in ts]
    for i in range(5):
        for key in ("order-1", "order-2", "order-3"): lane_for(key).put((key, i))
    [q.put(None) for q in lanes]; [t.join() for t in ts]
    print({k: v for k, v in sorted(processed.items())})                  # each key strictly 0..4
```

**Interview questions.**
- *How do you scale if one key is hot?* Can't parallelise within a key without breaking order; shard the entity (sub-keys), batch messages, make processing faster, or relax ordering with versioning (drop stale updates by sequence number).
- *Poison message at head of a key?* Retry N times then park into DLQ **and** pause/skip that key — decide per business rule (blocking vs skipping changes semantics).
- *Rebalance risk?* During consumer group rebalance, in-flight messages may be reprocessed → idempotent + per-key sequence numbers.

---

## Pattern 10: Publisher/Subscriber

**Problem.** One component's events need to reach **many, evolving sets of consumers** (email, analytics, search index, fraud). Point-to-point calls make the publisher know and wait for every consumer; adding a consumer means changing the publisher.

**Solution.** Publisher sends messages to a **topic** (via an input channel); the broker **copies each message to every subscription** (output channels). Subscribers consume independently at their own pace, can be added without publisher changes, and failures are isolated. Variations: **push vs pull**, **filtered subscriptions**, **durable vs ephemeral**, **ordered/unordered**. See [Publish-Subscribe](../07-asynchronism/06-publish-subscribe.md) for fan-out mechanics.

**How it works.**

```mermaid
flowchart LR
    PUB["Order service"] -->|"OrderPlaced"| T[["Topic: orders"]]
    T --> S1[["Sub: email"]] --> C1["Email svc"]
    T --> S2[["Sub: analytics"]] --> C2["Analytics"]
    T --> S3[["Sub: search-index (filter: type=Product*)"]] --> C3["Indexer"]
    T --> S4[["Sub: fraud"]] --> C4["Fraud svc"]
```

**When to use.** Event notification and fan-out; decoupling bounded contexts; integrating many downstreams; broadcasting state changes (cache invalidation, CDC).
**When NOT to use.** You need a direct **reply** (use request/response or Async Request-Reply); strict transactional guarantees across subscribers; small systems with one consumer (a queue is simpler); subscribers need **ordering and exactly-once** without support; schema governance is absent (subscribers break on change).

**Real-world example.** **SNS → SQS fan-out** (topic with per-consumer queues); **Kafka topics with consumer groups** (each group = a subscription); Google Pub/Sub; Azure Service Bus topics/Event Grid; Redis Pub/Sub (ephemeral!); NATS; RabbitMQ fanout/topic exchanges.

**Config sketch** (SNS topic fan-out to two SQS queues, filter policy on one; Terraform-style):

```hcl
resource "aws_sns_topic" "orders" { name = "orders" }
resource "aws_sqs_queue" "email" { name = "orders-email" }
resource "aws_sqs_queue" "fraud" { name = "orders-fraud" }
resource "aws_sns_topic_subscription" "email" { topic_arn = aws_sns_topic.orders.arn, protocol = "sqs", endpoint = aws_sqs_queue.email.arn }
resource "aws_sns_topic_subscription" "fraud" {
  topic_arn = aws_sns_topic.orders.arn, protocol = "sqs", endpoint = aws_sqs_queue.fraud.arn
  filter_policy = jsonencode({ amount = [{ numeric = [">=", 1000] }] })     # only big orders
}
```

**Code sketch** (runnable; durable subscriptions each with own queue and independent pace):

```python
import queue

class Topic:
    def __init__(self): self.subs = {}
    def subscribe(self, name, flt=lambda m: True): self.subs[name] = (queue.Queue(), flt); return self.subs[name][0]
    def publish(self, msg):
        for q, flt in self.subs.values():
            if flt(msg): q.put(msg)                         # each subscription gets its own copy

if __name__ == "__main__":
    t = Topic(); email = t.subscribe("email"); fraud = t.subscribe("fraud", lambda m: m["amount"] >= 1000)
    for amt in (50, 2000): t.publish({"id": amt, "amount": amt})
    print("email got:", email.qsize(), "| fraud got:", fraud.qsize())    # 2 vs 1
```

**Interview questions.**
- *Pub/sub vs queue?* Queue: each message → one consumer (work distribution). Topic: each message → all subscriptions (fan-out). Kafka does both: consumer groups share a topic's partitions; separate groups each see all messages.
- *What if a subscriber is down?* Durable subscriptions buffer messages (SQS/Kafka retention); ephemeral ones (Redis Pub/Sub) **lose** them — know which you're using.
- *How do you evolve event schemas?* Schema registry, backward/forward compatibility, additive changes, versioned event types, consumer-driven contract tests.

---

## 7. Trade-offs & decision guide

| Requirement | Choose | Trade-off |
|---|---|---|
| Absorb bursts | QBLL | Added latency; unbounded growth if sustained overload |
| Scale processing | Competing consumers | Unordered, duplicates → idempotency |
| Order per entity | Sequential convoy | Hot keys, head-of-line blocking |
| Urgent first | Priority queue / multiple queues | Starvation, more queues to operate |
| Big payloads | Claim check | Extra store, non-atomic two-step write |
| Result of long job | Async request-reply | Polling cost, job-state store |
| Broadcast event | Pub/Sub | Schema governance, lag per subscriber |
| Workflow w/o coordinator | Choreography | Hard to see/debug flow |
| Recoverable workflow | Scheduler-Agent-Supervisor / Temporal | State store, idempotent steps |
| Staged processing | Pipes & filters | Per-hop latency, many queues |

**Broker selection (rule of thumb):** SQS/Service Bus/RabbitMQ — task queues, per-message ack, DLQ, priority; Kafka/Kinesis/Pulsar — ordered, replayable logs with consumer groups and huge throughput; SNS/EventBridge/Pub/Sub — fan-out and routing.

## 8. Common pitfalls & anti-patterns

- ❌ **Assuming exactly-once** — it's at-least-once + idempotent consumers ([exactly-once myth](../07-asynchronism/04-idempotent-operations.md)).
- ❌ **No DLQ / poison message loops** that block a convoy or burn CPU forever.
- ❌ **Unbounded queues** hiding a chronic capacity problem; no age-of-message alarm.
- ❌ **Autoscaling consumers on CPU** instead of lag/queue age.
- ❌ **Visibility timeout shorter than processing time** → duplicate processing storms.
- ❌ **Dual writes** (DB + publish) instead of transactional outbox.
- ❌ **Choreography spaghetti** with cyclic event dependencies and no tracing.
- ❌ **Giant messages** in the broker rather than claim checks.
- ❌ **Using Pub/Sub for commands** ("do this") — events say "this happened"; commands target a specific handler.

## 9. Interview question bank

| # | Question | Level | Where it shows up | What a strong answer covers |
|---|---|---|---|---|
| 1 | How do queues help handle traffic spikes? | Beginner | Any design | QBLL, sizing math, 202 UX, age alarms |
| 2 | Queue vs topic? | Beginner | Messaging | Point-to-point vs fan-out; Kafka groups |
| 3 | How do competing consumers scale? What limits it in Kafka? | Intermediate | Kafka | Partitions, rebalance, idempotency |
| 4 | Guarantee order while scaling consumers? | Intermediate | Orders, chat | Partition key/session, sequential convoy, hot keys |
| 5 | A poison message blocks the queue — handle? | Intermediate | Reliability | Retries with backoff, DLQ, alarms, replay tool |
| 6 | How do you return results of a 2-minute job over HTTP? | Intermediate | API design | 202 + status URL, polling vs webhook, idempotency |
| 7 | How do you send 100 MB files through SQS? | Intermediate | Pipelines | Claim check, ordering of writes, lifecycle |
| 8 | Choreography vs orchestration? | Advanced | Microservices | Visibility, coupling, Temporal/Step Functions |
| 9 | Design priority handling for free vs paid users | Intermediate | SaaS design | Separate queues, weights, aging, rate limits |
| 10 | Exactly-once delivery — possible? | Advanced | Distributed systems | At-least-once + idempotent; Kafka transactions scope |
| 11 | How do you publish an event atomically with a DB write? | Advanced | Outbox | Transactional outbox, CDC, dedupe |
| 12 | How do you monitor queue-based systems? | Intermediate | Ops | Depth, age, lag, DLQ, processing latency, autoscale |
| 13 | Design a multi-step booking with failure recovery | Advanced | Workflows | Scheduler-agent-supervisor, saga, idempotent agents |
| 14 | SNS+SQS fan-out vs Kafka? | Intermediate | AWS design | Per-consumer queues, replay, ordering, retention |
| 15 | How to deal with schema evolution of events? | Advanced | Event-driven | Registry, compatibility, versioning |
| 16 | When is a queue the wrong tool? | Intermediate | Judgement | Sync latency needs, sustained overload, tiny scale |

## 10. Worked answers

### Q: Design order intake for a flash sale: 50× normal traffic for 10 minutes, DB can do 2,000 writes/s.

**Model answer.**
1. **Estimate**: normal 400 orders/s → peak 20,000/s for 600 s = 12 M orders. DB capacity 2,000/s → drain would take 6,000 s (100 min) if all queued — too slow; so combine tactics.
2. **Admission control at edge**: rate limit/virtual waiting room to cap accepted orders to what stock and downstream can handle (e.g. admit ≤ 5,000/s). Stock is finite — reject early when sold out (Redis atomic decrement) so you don't queue orders you can't fulfil.
3. **QBLL**: API validates, writes order to a durable queue (SQS/Kafka, partitioned by `order_id`), returns **202 + order id**; UI polls/gets push notification (**Async Request-Reply**).
4. **Competing consumers** write to the DB at ≤ 2,000/s; scale DB via sharding by `order_id` if sustained; batch inserts.
5. **Idempotency** by client-supplied `Idempotency-Key`; DB unique constraint.
6. **Backlog math**: inflow 5,000/s vs drain 2,000/s for 600 s → 1.8 M backlog, drains in ~15 min after peak. Tell the business the expected confirmation delay; send email for status.
7. **Failure modes**: DLQ + alarm; consumer lag alarms (age of oldest > 5 min); degrade non-critical work (recommendations) first via priority queues.

**Follow-ups.** *Why not scale DB for peak?* Cost/complexity for 10-minute spikes; scale writes with shards only if the sustained rate needs it. *Oversell?* Inventory reservation is a separate atomic step (Redis/DB conditional update) — queue only handles persistence after reservation.

### Q: Process events per customer in order, at 100k events/s, with parallelism. How?

**Model answer.**
- **Kafka topic with key = customer_id**, e.g. 200 partitions; throughput per partition ~ 5–10 MB/s → 100k × 1 KB = 100 MB/s ⇒ ≥ ~20 partitions for bandwidth; choose 200 for consumer parallelism and headroom (can't shrink later).
- Consumer group of ≤200 consumers; per-key ordering from partition ordering. Producer: `enable.idempotence=true`, `acks=all`, `max.in.flight ≤ 5` to keep order across retries.
- **Idempotent processing**: store `(customer_id → last_seq)`; skip if `seq <= last`; commit offsets after processing (at-least-once).
- **Hot customers** (one key = one partition): rate-cap or shard entity into sub-streams for commutative operations; sequence numbers to drop stale updates.
- **Poison**: retry topic with backoff → DLQ topic; decide whether to block the key or skip.
- **Rebalances**: cooperative sticky assignor; process in-flight before commit; keep processing time < `max.poll.interval.ms`.

**Follow-ups.** *Add partitions later?* Breaks key→partition mapping → ordering across the change; plan capacity or re-key through a new topic. *Exactly-once?* Kafka transactions give EOS within Kafka (read-process-write); external side effects still need idempotency.

### Q: Compare choreography vs orchestration for an order saga — what would you choose and why?

**Model answer.** Steps: reserve stock → charge payment → create shipment; failure at any step requires compensations. **Choreography** (events) wins on decoupling: Inventory, Payment, Shipping publish/subscribe; fewer central dependencies; easy to add Fraud as a subscriber. Costs: the workflow is implicit; timeouts ("payment never answered") need timers spread across services; cyclical dependencies; debugging needs correlation IDs/tracing. **Orchestration** (Temporal/Step Functions) wins for >3–4 steps, explicit timeouts/retries, human approvals, and auditability; cost: the orchestrator is a critical component and couples to each participant's API. **My choice**: orchestrate the order saga inside the Order bounded context (clear state machine, compensations, deadlines) and use **pub/sub events between contexts** (Shipping, Notifications, Analytics) — hybrid. Each step is an idempotent command with a compensation; the orchestrator persists state (durable execution).

**Follow-ups.** *What if the orchestrator crashes?* Durable state/event history lets another worker resume (Temporal replay). *How to test?* Simulate failure at each step; assert compensations.

## 11. Interviewer's perspective

- **What they are probing:** Do you understand **delivery semantics** and **ordering** trade-offs, and operate queues responsibly (DLQ, lag, back pressure)? Can you size a buffer with real arithmetic?
- 🟢 **Green flags:** quantifies backlog and drain time; says "at-least-once + idempotent"; picks partition key from the ordering requirement; monitors queue **age**; knows when NOT to use a queue; mentions outbox.
- 🔴 **Red flags:** "Kafka guarantees exactly-once, so no duplicates"; unbounded retries; no DLQ; global ordering with scale-out; consumers scaled by CPU; Pub/Sub used for RPC.
- **Typical follow-up chain:** "Add a queue" → "Duplicates?" → "Ordering?" → "Poison messages?" → "Consumer slower than producer for hours?" → "How do you replay after a bug?" → "How do you know it's healthy?"

## 12. Cheat sheet

- **QBLL**: queue between spiky producers and steady consumer; watch **age of oldest message**.
- **Competing consumers**: scale by adding workers; Kafka limit = partitions; idempotency mandatory.
- **Priority queue**: separate queues + weighted consumers + aging; no starvation.
- **Sequential convoy**: key → single ordered lane; parallel across keys; beware hot key/poison head-of-line.
- **Claim check**: payload in blob store, reference in message; store first, send second.
- **Async request-reply**: 202 + `Location` + poll; idempotency key.
- **Pub/Sub**: topic → N independent subscriptions; durable vs ephemeral.
- **Choreography** (events, no boss) vs **orchestration** (coordinator); hybrid is common.
- **Pipes & filters**: stage per queue, scale each, DLQ each.
- **Scheduler-Agent-Supervisor**: durable state + agents + supervisor = Temporal/Step Functions.

## 13. Further reading

- Azure Architecture Center — [Messaging patterns](https://learn.microsoft.com/azure/architecture/patterns/category/messaging): [Async Request-Reply](https://learn.microsoft.com/azure/architecture/patterns/async-request-reply), [Claim Check](https://learn.microsoft.com/azure/architecture/patterns/claim-check), [Choreography](https://learn.microsoft.com/azure/architecture/patterns/choreography), [Competing Consumers](https://learn.microsoft.com/azure/architecture/patterns/competing-consumers), [Priority Queue](https://learn.microsoft.com/azure/architecture/patterns/priority-queue), [QBLL](https://learn.microsoft.com/azure/architecture/patterns/queue-based-load-leveling), [Sequential Convoy](https://learn.microsoft.com/azure/architecture/patterns/sequential-convoy), [Pub/Sub](https://learn.microsoft.com/azure/architecture/patterns/publisher-subscriber)
- Hohpe & Woolf — [Enterprise Integration Patterns](https://www.enterpriseintegrationpatterns.com/)
- Apache Kafka — [Documentation](https://kafka.apache.org/documentation/) · AWS — [SQS Developer Guide](https://docs.aws.amazon.com/AWSSimpleQueueService/latest/SQSDeveloperGuide/welcome.html)
- Temporal — [Documentation](https://docs.temporal.io/)
- Related: [Design & implementation patterns](01-design-and-implementation-patterns.md) · [Data management patterns](02-data-management-patterns.md) · [Module index](README.md)
