# Performance Anti-patterns II: Compute & Resource

> **Roadmap node(s):** Busy Frontend · Improper Instantiation · Noisy Neighbor · Retry Storm · No Caching · **Level:** Intermediate–Advanced · **Read time:** ~30 min
> **Prerequisites:** [Data & I/O anti-patterns](01-data-and-io-antipatterns.md), [Caching fundamentals](../06-caching/01-caching-fundamentals-and-layers.md), [Back Pressure](../07-asynchronism/03-back-pressure.md)

## 1. TL;DR

- Second half of the Azure-style **performance anti-pattern** catalogue: problems about **how compute and shared resources are used** rather than how data is fetched.
- **Busy Frontend** — CPU/IO-intensive work done on the *frontend* request/UI/event-loop thread (image processing, PDF generation, large JSON transforms), starving other requests. Fix: **offload to background workers/queues**, separate pools, precompute.
- **Improper Instantiation** — repeatedly creating and destroying objects that are designed to be **created once and shared** (HTTP clients, DB connections, `HttpClient`, TLS sessions, serializers, regexes), causing socket exhaustion, handshake cost and GC churn. Fix: **singletons/pools/keep-alive**.
- **Noisy Neighbor** — one tenant/workload hogs shared resources (CPU, IO, DB connections, queue workers, cache memory), degrading others. Fix: **quotas, rate limits, bulkheads, fair scheduling, isolation, tenant sharding**.
- **Retry Storm** — clients retry failed calls aggressively and in lockstep, **amplifying load on an already-struggling service** and preventing recovery (metastable failure). Fix: **exponential backoff + jitter, retry budgets, circuit breakers, retry at one layer, idempotency, shed load**.
- **No Caching** — recomputing/refetching the same data every time. Fix: **layered caching** (client/CDN/app/DB), correct TTL/invalidation, stampede protection.
- **Common theme:** these fail *non-linearly under load or failure*. They look fine in dev, then produce outages at scale — so you must **detect them with load tests, saturation metrics and failure injection**.

## 2. Why this matters in interviews

"The service falls over when a dependency slows down" (Retry Storm), "one customer's batch job makes everyone slow" (Noisy Neighbor), "image uploads freeze the API" (Busy Frontend), "we run out of ports/sockets at peak" (Improper Instantiation), "why is the DB at 80% CPU for the same 100 hot rows?" (No Caching) — these are favourite senior-level scenario questions. Strong answers name the pattern, show how it appears in metrics, give a concrete fix with numbers, and discuss trade-offs (staleness, fairness vs utilisation, retry budgets). They connect to [resiliency patterns](../11-reliability-resiliency-security/02-resiliency-patterns.md), [caching](../06-caching/README.md), [rate limiting](../13-case-studies/03-rate-limiter.md) and [queues](../07-asynchronism/README.md).

## 3. Core concepts (from first principles)

### 3.1 Shared resources and non-linear behaviour

Any shared resource (CPU, threads, connections, memory, disk IOPS, queue workers) has a **saturation point**. Below it, latency is roughly flat; near it, queueing delay explodes (for an M/M/1 queue mean wait ∝ ρ/(1−ρ); at 90% utilisation waiting is ≈ 9× service time, at 99% ≈ 99×). Failures push systems over this cliff:

- A dependency slows → callers hold threads longer → pools exhaust → timeouts → **retries** → more load (positive feedback loop) → **cascading/metastable failure**: the system stays broken even after the original trigger is gone.
- One tenant surges → consumes the shared pool → other tenants queue behind them (**noisy neighbor**).
- Heavy per-request compute on a shared thread (event loop) → everyone else's latency includes your CPU time (**busy frontend**).

### 3.2 Quick comparison

| Anti-pattern | Shared resource abused | Signature in metrics | One-line fix |
|---|---|---|---|
| Busy Frontend | Request/UI/event-loop threads | Latency spikes for *unrelated* requests; high CPU on web tier; event-loop lag | Offload CPU/IO-heavy work to workers/queue; precompute |
| Improper Instantiation | Sockets, ports, memory, GC | `TIME_WAIT` sockets, `Too many open files`, handshake latency, GC churn | Reuse (singleton / pool / keep-alive) |
| Noisy Neighbor | CPU, IO, pools, quotas | One tenant's traffic correlates with others' latency | Quotas, bulkheads, fair queuing, isolation |
| Retry Storm | Capacity of the failing service | Request rate ≫ baseline during/after incident; amplification factor > 1.5× | Backoff + jitter, budgets, breakers, shed |
| No Caching | Backend DB / services | High read QPS on few hot keys; low cache hit rate (or no cache) | Cache-aside + TTL + stampede protection |

## 4. How it works — the five anti-patterns

Each: **Symptom → Cause → Bad code → Fixed code → Detection → Interview angle.**

---

### 4.1 Busy Frontend

**Symptom.** The web/API tier (or UI thread) shows high CPU or blocked threads; **latency of cheap endpoints rises when expensive ones run**; users experience freezes; autoscaling the frontend only partly helps (cost explodes). In single-threaded event loops (Node.js, Python asyncio) one CPU-heavy handler stalls *all* connections: *event-loop lag* spikes.

**Cause.** Doing heavy or slow work **synchronously on the request-serving thread**: image/video resizing, PDF/Excel generation, report aggregation, encryption/hashing of large payloads, large JSON/XML transformation, regex on huge inputs, calling slow third-party APIs, sending emails, server-side rendering with heavy data shaping. Because frontend capacity is shaped for *latency-sensitive, short* requests, long CPU tasks monopolise it.

**Bad code.**

```python
# FastAPI/Express-style: heavy work inline in the request handler
@app.post("/avatar")
async def upload_avatar(file: UploadFile):
    img = Image.open(file.file)                  # decode
    for size in (32, 64, 128, 512, 1024):
        img.resize((size, size)).save(f"/tmp/{size}.png")   # CPU-bound, blocks loop ~1.5 s
    upload_to_s3_sync(...)                       # blocking network I/O
    send_email_sync(...)                         # 1-3 s SMTP
    return {"ok": True}                          # user waited ~5 s; loop blocked for all others
```
```javascript
// Node.js: one CPU-heavy route freezes every connection on this process
app.get('/report', (req, res) => {
  const rows = loadAllRows();                    // 2M rows
  res.json(rows.map(expensiveTransform).sort(cmp));   // 3 s of synchronous CPU
});
```

**Fixed code.**

```python
@app.post("/avatar", status_code=202)
async def upload_avatar(file: UploadFile, user=Depends(auth)):
    key = f"raw/{user.id}/{uuid4()}"
    await s3.put_object(Bucket=B, Key=key, Body=await file.read())      # store original (or pre-signed direct upload)
    job_id = await queue.enqueue("make_avatars", {"user_id": user.id, "key": key})   # workers do CPU work
    return {"job_id": job_id, "status_url": f"/jobs/{job_id}"}          # fast: ~30 ms

# worker pool (separate processes/containers, scaled on queue age, can use GPUs/cheaper spot nodes)
@task(queue="images", max_retries=5)
def make_avatars(user_id, key): ...
```
```javascript
// Node: offload CPU to worker_threads / separate service; stream or precompute instead of buffering
const { Worker } = require('worker_threads');
app.get('/report', async (req, res) => {
  const id = await reportQueue.add({ params: req.query });   // BullMQ; worker builds report to S3
  res.status(202).json({ id, status: `/reports/${id}` });
});
```
Other remedies: **precompute/materialise** results (nightly/incremental), **direct-to-object-storage uploads** with pre-signed URLs (valet key), **CDN** image resizing, **separate pools/bulkheads** for heavy endpoints, **autoscale** workers on queue age, move to the **Task Queue** pattern ([task queues & background jobs](../07-asynchronism/02-task-queues-and-background-jobs.md)), and use `202 Accepted` + status polling. Trade-off: eventual completion, job management, UX for waiting.

**Detection.** Frontend CPU high while backends idle; per-endpoint latency correlation (cheap endpoint p99 follows expensive endpoint traffic); event-loop lag/GC metrics; CPU profiler flame graphs showing handler code (not I/O waits); load test mixed workloads; thread dumps with all workers in the same heavy function.

**Interview angle.** *"Uploading an image makes the API slow for everyone. Why and how to fix?"* → Busy Frontend; offload to queue + workers; direct-to-S3 upload; separate pools; return 202; autoscale on queue age; discuss idempotent jobs and result notification. Follow-up: *"Node.js single thread?"* → worker threads/child processes/clustering, but prefer separate services for heavy work.

---

### 4.2 Improper Instantiation

**Symptom.** Throughput is low and latency high even though servers are mostly idle; errors such as `Cannot assign requested address`, `Too many open files`, `SocketException`, connection timeouts; very many sockets in `TIME_WAIT`; the database rejects connections ("too many clients"); high GC activity and memory churn; TLS handshakes dominate CPU.

**Cause.** Creating and destroying **expensive, shareable objects** on every request: a new `HttpClient`/`requests.Session` per call, new DB connection per query, new `Random`/serializer/`Gson`/`ObjectMapper`/regex compile per call, new thread pool per request, new SDK client (AWS) per invocation. Each creation pays DNS + TCP + TLS handshake (tens of ms) and consumes ephemeral ports/sockets that linger in `TIME_WAIT` (~60 s); at 1,000 req/s you can exhaust the ~28k default ephemeral port range quickly. Classic .NET example: `using (var c = new HttpClient())` per request → socket exhaustion.

**Bad code.**

```python
import requests, re

def get_price(sku):
    s = requests.Session()                                  # new connection pool every call
    r = s.get(f"https://pricing.internal/prices/{sku}")     # new TCP + TLS handshake each time
    return r.json()

def valid_email(x):
    return re.compile(r"^[^@]+@[^@]+\.[a-z]+$").match(x)    # recompiled on every call (cache helps, but don't rely on it)

def query(sql):
    conn = psycopg2.connect(DSN)                            # ~20-50 ms handshake + auth + a Postgres backend process
    try:
        return conn.cursor().execute(sql)
    finally:
        conn.close()
```
```csharp
// .NET classic
foreach (var url in urls) { using var client = new HttpClient(); await client.GetAsync(url); } // SNAT/port exhaustion
```

**Fixed code.**

```python
import requests, re
from psycopg2.pool import ThreadedConnectionPool

SESSION = requests.Session()                                # module-level singleton: keep-alive + connection pooling
SESSION.mount("https://", requests.adapters.HTTPAdapter(pool_connections=20, pool_maxsize=100))
EMAIL_RE = re.compile(r"^[^@]+@[^@]+\.[a-z]+$")             # compile once
POOL = ThreadedConnectionPool(minconn=5, maxconn=20, dsn=DSN)   # bounded; or PgBouncer in front

def get_price(sku):
    return SESSION.get(f"https://pricing.internal/prices/{sku}", timeout=1.0).json()

def query(sql, *args):
    conn = POOL.getconn()
    try:
        with conn, conn.cursor() as cur:
            cur.execute(sql, args); return cur.fetchall()
    finally:
        POOL.putconn(conn)
```
```csharp
// .NET: single static HttpClient or IHttpClientFactory (manages handler lifetime and DNS refresh)
static readonly HttpClient Client = new HttpClient(new SocketsHttpHandler { PooledConnectionLifetime = TimeSpan.FromMinutes(2) });
```
Other remedies: HTTP **keep-alive**/HTTP/2 multiplexing, **connection poolers** (PgBouncer, ProxySQL, RDS Proxy), singleton/DI containers, **object pools** for truly expensive objects ([object pool pattern](../../LLD/02-creational-patterns/06-object-pool-and-dependency-injection.md)), reuse cloud SDK clients across serverless invocations (initialise outside the handler). Caveats: pooled objects must be **thread-safe** or checked out exclusively; bound pool sizes to what the backend can handle (`max_connections` ÷ app instances); recycle for DNS changes; avoid sharing mutable non-thread-safe objects (e.g. `SimpleDateFormat`, many parsers).

**Detection.** `ss -s` / `netstat` many `TIME_WAIT`; ephemeral port exhaustion; DB `pg_stat_activity` connection counts spiking; connection-establishment time in traces; heap/GC profiles showing high allocation rates of client objects; static analysis for "new Client in method scope"; Lambda cold-start profile.

**Interview angle.** *"Why create the HTTP client once?"* → handshake cost (DNS + TCP + TLS ≈ 3 RTTs, plus slow-start), ephemeral port exhaustion math (28k ports ÷ 60 s `TIME_WAIT` ≈ **~470 new connections/s ceiling per dest IP/port**), GC churn. *"How big should the DB pool be?"* → small: roughly `(cores × 2) + effective_spindles` as a starting point; the DB's max connections ÷ app instances; use a pooler; more connections ≠ more throughput.

---

### 4.3 Noisy Neighbor

**Symptom.** In a **multi-tenant** or shared-infrastructure system, performance for tenants/services A, B, C degrades when tenant X is busy: latency/error spikes correlated with one customer's batch job, one noisy VM on the same host, one service sharing a cluster, or one query saturating a shared DB/cache. Fairness complaints ("only happens at 2 am when X runs their export").

**Cause.** Shared resources without **isolation or admission control**: a single thread/connection/worker pool for all tenants; unbounded queues; a shared cache evicting everyone's keys; shared DB without per-tenant resource limits; cloud VMs on the same physical host contending for CPU cache / memory bandwidth / disk I/O / network; Kubernetes pods without CPU/memory requests+limits; a single Kafka partition receiving a hot tenant's traffic; a monolithic queue where one bulk campaign blocks transactional emails.

**Bad code / config.**

```text
# One global worker pool and FIFO queue for ALL tenants
executor = ThreadPoolExecutor(max_workers=50)
def handle(req):
    executor.submit(process, req)        # tenant X submits 1M jobs; everyone else waits behind them

# k8s pod without requests/limits: scheduled anywhere, can eat the node
containers:
  - name: api
    image: shop/api:1.4
```
```sql
-- Shared DB: tenant's unbounded analytical query on the OLTP primary
SELECT * FROM events WHERE tenant_id = 42;     -- 400M rows, no limit, no timeout, same pool as checkout
```

**Fixed code / config.**

```python
# Per-tenant concurrency + rate limits (bulkhead) and fair scheduling
class TenantLimiter:
    def __init__(self, per_tenant_concurrency=5, rate=100, burst=200): ...
    def admit(self, tenant): ...        # token bucket per tenant + semaphore per tenant

def handle(req):
    if not limiter.admit(req.tenant):
        return Response(429, headers={"Retry-After": "2"})      # shed the noisy tenant, protect others
    fair_queue.put(req.tenant, req)                               # weighted round-robin / deficit round robin across tenants
```
```yaml
# Kubernetes: guaranteed resources + ceilings; namespaces get quotas
resources:
  requests: { cpu: "500m", memory: "512Mi" }
  limits:   { cpu: "1",    memory: "512Mi" }          # memory limit = request avoids OOM-kill surprises on neighbours
---
apiVersion: v1
kind: ResourceQuota
metadata: { name: tenant-x }
spec: { hard: { requests.cpu: "20", requests.memory: 64Gi, pods: "100" } }
```
```sql
-- DB guardrails: per-role statement timeout + connection limit; heavy readers on replicas
ALTER ROLE tenant_x_analytics SET statement_timeout = '30s';
ALTER ROLE tenant_x_analytics CONNECTION LIMIT 5;
```
Other remedies: **bulkheads** (separate pools per tenant tier/dependency), **priority queues/classes** (transactional vs bulk), **cell-based architecture / shuffle sharding** (isolate blast radius; AWS uses shuffle sharding so a noisy customer affects only a small fraction of capacity), **dedicated resources for big tenants** (silo model) vs **pooled** for small ones, **per-tenant cache namespaces/quotas**, **dedicated or burstable instances** (avoid cloud "steal time"), **CPU pinning/cgroups**, and **rate limiting** at the API gateway ([API gateway](../04-load-balancing-and-app-layer/05-api-gateway.md), [Rate limiter](../13-case-studies/03-rate-limiter.md)). Trade-off: **utilisation vs isolation** — hard partitions waste capacity; soft limits with burst credit balance both.

**Detection.** Per-tenant metrics (requests, CPU-seconds, queue time, DB time) with correlation to others' latency; top-N tenants by resource use; **CPU steal %**, IOPS throttling, noisy-VM signals (`%st` in `top`/`iostat`); queue wait-time distribution per tenant; cache eviction rate per namespace; Kubernetes throttling (`container_cpu_cfs_throttled_seconds_total`); synthetic canaries per tier.

**Interview angle.** *"Design multi-tenant isolation"* → pooled vs silo vs bridge models, quotas/rate limits per tenant, fair queueing, bulkheads, per-tenant observability, shuffle sharding/cells, tiered SLAs, special handling for whales, and billing/usage metering ([usage monitoring](../09-monitoring/02-security-and-usage-monitoring.md)). Also be able to explain *cloud-level* noisy neighbor (shared host) and mitigations (dedicated hosts, bigger instance sizes, spread placement, SLO-based moves).

---

### 4.4 Retry Storm

**Symptom.** A brief fault in a service (deploy, GC pause, dependency blip) turns into a **prolonged outage**. Request rate to the failing service spikes to many times normal (often 3–10×), error rates stay high even after the original cause is fixed; logs show repeated retries; in traces you see requests with attempt=2,3,4…; load balancers show synchronised bursts at 1 s, 2 s, 4 s boundaries. This is a classic **metastable failure**: the retry load itself sustains the overload.

**Cause.** Clients (and middleware/SDKs/proxies/queues) retry **immediately, indefinitely, in lockstep, at every layer**:

- No backoff or no jitter → synchronised waves ("thundering herd").
- **Layered retries multiply**: 3 retries at each of 3 layers = 3³ = **27×** calls to the bottom.
- Retrying non-retriable/overload errors (e.g. 429/503 treated as "try again now").
- No **retry budget** or **circuit breaker**.
- Timeouts shorter than server work time → client gives up but server continues the work, then the retry duplicates it.
- Queue redelivery with immediate requeue; cron jobs all firing at :00.

**Bad code.**

```python
def call_with_retries(fn):
    while True:                                  # infinite, immediate, no jitter, retries everything
        try:
            return fn()
        except Exception:
            pass

# Layered: SDK retries 3x, service client retries 3x, gateway retries 3x => 27 downstream calls per user action
```

**Fixed code.**

```python
import random, time

class RetryBudget:
    """Allow retries only up to a fraction (e.g. 10%) of recent first attempts."""
    def __init__(self, ratio=0.1, burst=10):
        self.tokens, self.ratio, self.burst = burst, ratio, burst
    def on_request(self):
        self.tokens = min(self.burst, self.tokens + self.ratio)
    def can_retry(self):
        if self.tokens >= 1:
            self.tokens -= 1
            return True
        return False

RETRYABLE = (TimeoutError, ConnectionError)         # also HTTP 502/503/504/429 honoring Retry-After; NOT 4xx validation

def call(fn, budget, max_attempts=4, base=0.1, cap=5.0, deadline=10.0):
    start = time.monotonic()
    budget.on_request()
    for attempt in range(1, max_attempts + 1):
        try:
            return fn(timeout=min(1.0, deadline - (time.monotonic() - start)))
        except RETRYABLE:
            out_of_time = time.monotonic() - start >= deadline
            if attempt == max_attempts or out_of_time or not budget.can_retry():
                raise                                   # fail fast; let caller shed/degrade
            time.sleep(random.uniform(0, min(cap, base * 2 ** attempt)))   # exponential backoff + FULL JITTER
```
Companion defences: **circuit breaker** (stop calling when failing; probe periodically — see [resiliency patterns](../11-reliability-resiliency-security/02-resiliency-patterns.md)); **retry at one layer only** (usually the outermost that knows idempotency); **idempotent operations** so retries are safe ([idempotency](../07-asynchronism/04-idempotent-operations.md)); **server-side load shedding** and `Retry-After` hints ([back pressure](../07-asynchronism/03-back-pressure.md)); **deadline propagation** (don't retry when the caller's deadline is gone); **hedged requests** used sparingly (only for tail latency, with budgets); **queue consumers** back off via delayed redelivery + DLQ ([message queues](../07-asynchronism/01-message-queues.md)); spread scheduled jobs with jitter; **adaptive throttling** on the client (Google SRE: reject locally when recent accept ratio is low).

**Detection.** Retry/attempt counters in metrics and trace tags (`attempt>1` ratio); **amplification factor** = downstream requests ÷ upstream requests (alert if > ~1.3 sustained); request rate ≫ user traffic during incidents; error rates that stay high after the root cause fix; synchronised spikes; thread/connection pool saturation; chaos tests that inject latency/errors and check recovery time.

**Interview angle.** *"A dependency had a 30-second blip and we were down for an hour. Why?"* → retry storm/metastable failure; explain feedback loop; list fixes in order: **stop the bleeding** (shed load, disable retries, open breakers, scale/restart) then **prevent** (backoff+jitter, budgets, breakers, single-layer retries, idempotency, deadline propagation, load tests with failure injection). Mention that *jitter matters more than exponent* for desynchronising clients.

---

### 4.5 No Caching

**Symptom.** Backend (DB, API, compute) load is proportional to **user requests rather than distinct data**; the same rows/results are fetched thousands of times per minute; latency is dominated by repeated reads; DB CPU/IOPS high with a tiny set of hot keys; external API rate limits/bills hit; page loads slow for popular content; scale-out is expensive.

**Cause.** No caching layer, or caching only at one level; "premature fear" of staleness; every request recomputes (aggregations, rendered HTML, permission checks, config lookups); cache keys too specific (poor hit ratio); caching disabled for convenience; browsers/CDNs prevented by missing/incorrect `Cache-Control` headers; or the opposite mistake — a cache with **no TTL/invalidation** (stale data) or without **stampede protection** (when a hot key expires, thousands of requests hit the DB).

**Bad code.**

```python
@app.get("/products/{pid}")
def product(pid: int):
    p = db.query_one("SELECT * FROM products WHERE id=%s", pid)             # every view hits the DB
    p["rating"] = db.scalar("SELECT AVG(stars) FROM reviews WHERE product_id=%s", pid)   # recomputed each time
    p["recs"]   = recommender.call(pid)                                      # remote call each time
    return p        # no Cache-Control header => browsers/CDN can't cache either
```

**Fixed code.**

```python
import json, random
from threading import Lock

_locks = {}                                         # single-flight per key (use Redis lock / library for multi-node)

def cached(key, ttl, loader):
    val = redis.get(key)
    if val is not None:
        return json.loads(val)
    lock = _locks.setdefault(key, Lock())
    with lock:                                      # stampede protection: only one loader per key
        val = redis.get(key)
        if val is not None:
            return json.loads(val)
        data = loader()
        redis.setex(key, ttl + random.randint(0, ttl // 10), json.dumps(data))   # TTL jitter avoids synchronized expiry
        return data

@app.get("/products/{pid}")
def product(pid: int, response: Response):
    response.headers["Cache-Control"] = "public, max-age=60, stale-while-revalidate=300"   # CDN + browser layer
    return cached(f"product:{pid}", 300, lambda: load_product_with_rating_and_recs(pid))     # app/cache-aside layer

def update_product(pid, fields):                   # invalidate on write (or publish event for subscribers)
    db.update("products", pid, fields)
    redis.delete(f"product:{pid}")
```
Layers: **browser → CDN → reverse proxy → app/local → distributed cache (Redis) → DB buffer pool**. Choose [cache-aside / write-through / write-behind / refresh-ahead](../06-caching/02-caching-strategies.md), eviction (LRU/LFU) and invalidation ([eviction & invalidation](../06-caching/03-eviction-and-invalidation.md)). Cache **negative results** briefly (avoid cache penetration), add **bloom filter** for non-existent keys, use **request coalescing**, precompute/materialise expensive aggregates ([materialized view](../10-cloud-design-patterns/02-data-management-patterns.md)).

**Detection.** Cache hit ratio (target typically >80–95% for read-heavy hot data), DB QPS per distinct key, top-N repeated queries (`pg_stat_statements` with huge `calls` and identical params), CDN offload %, origin QPS vs edge QPS, p99 vs hit/miss latency, missing `Cache-Control` headers in responses, per-request recomputation in profiles.

**Interview angle.** *"Where would you add caching in this design?"* — go layer by layer (client, CDN, gateway, app, DB), define **what/where/how long/how invalidated**, quantify (hit ratio → DB load reduction: 90% hit ratio = **10×** less DB load; 99% = 100×), name risks: staleness, stampede, penetration, avalanche, hot key, memory cost; and note that *"No caching" can be correct* for highly personalised/real-time/financial data — justify. Also: don't cache to hide a bad query ([data & I/O](01-data-and-io-antipatterns.md)).

---

## 5. Real-world examples

- **Retry storms:** AWS's Builders' Library and the Dec-2021 us-east-1 post-mortem describe internal retry behaviour amplifying congestion; **Google SRE Book** ("Addressing Cascading Failures") and **Marc Brooker's** articles on retries/backoff/jitter cover budgets and metastable behaviour; **Facebook's** "Metastable Failures in the Wild" (OSDI '22) catalogues retry-driven metastable outages across companies.
- **Noisy neighbor:** **AWS shuffle sharding** (Route 53, Builders' Library) limits tenant blast radius; **Netflix** documented CPU steal/noisy-neighbor mitigation on shared instances and moved to bigger instance types and isolation; **Slack/Heroku/Shopify** discuss per-tenant limits and "pods/cells" for isolation.
- **Improper instantiation:** Microsoft guidance "You're using HttpClient wrong and it is destabilizing your software" (Aspnetmonsters) triggered `IHttpClientFactory`; PgBouncer/RDS Proxy exist largely because per-request DB connections kill Postgres.
- **Busy Frontend:** Node.js teams moved CPU work to worker threads/queues; image-heavy services (Instagram, Pinterest) resize asynchronously or at the CDN edge; Shopify/Stripe offload PDF/receipt/report generation to background jobs.
- **No caching:** Facebook's **Memcached** architecture ("Scaling Memcache at Facebook", NSDI '13) and Twitter's timeline caches show caching as foundational; CDNs (Cloudflare, Akamai, CloudFront) offload most static/media traffic.

## 6. Hands-on example

### 6.1 Runnable: retry storm simulation (immediate vs backoff + jitter vs budgeted retries)

A toy discrete-time model (1 step ≈ 100 ms): a server handles up to 100 requests/step; fresh traffic is 60 or 80 requests/step; for 20 steps (a "blip") capacity drops to 20. Failed requests retry. Crucially **overload wastes capacity** (timeouts, queues, context switches), so goodput falls as offered load rises — the positive feedback of a retry storm. Run `python3 retry_storm.py`.

```python
import random
from collections import defaultdict


def simulate(policy, steps=200, base_load=60, cap_normal=100, cap_degraded=20,
             outage=(20, 40), max_attempts=6, seed=1):
    rng = random.Random(seed)
    pending = defaultdict(list)          # step -> retry attempts scheduled for that step
    budget = 0.0                         # token bucket: retries allowed = 10% of fresh requests
    total_attempts = fresh = abandoned = peak = 0
    series = []
    for t in range(steps):
        batch = [1] * base_load + pending.pop(t, [])
        fresh += base_load
        budget = min(budget + 0.1 * base_load, 50)
        cap = cap_degraded if outage[0] <= t < outage[1] else cap_normal
        if len(batch) > cap:             # overload wastes capacity: goodput collapses
            cap = max(int(0.2 * cap), int(cap * min(1.0, 1.5 * cap / len(batch))))
        rng.shuffle(batch)
        served, failed = batch[:cap], batch[cap:]
        total_attempts += len(batch)
        peak = max(peak, len(batch))
        series.append(len(batch))
        for attempt in failed:
            if attempt >= max_attempts:
                abandoned += 1
                continue
            if policy == "immediate":
                delay = 1                                              # retry on the next step, no jitter
            elif policy == "backoff_jitter":
                delay = 1 + int(rng.uniform(0, min(60, 2 ** attempt)))  # exponential + full jitter
            elif policy == "backoff_jitter_budget":
                if budget < 1:
                    abandoned += 1                                     # budget exhausted: fail fast
                    continue
                budget -= 1
                delay = 1 + int(rng.uniform(0, min(60, 2 ** attempt)))
            pending[t + delay].append(attempt + 1)
    over = [t for t in range(steps) if series[t] > cap_normal]
    still_overloaded = bool(over) and over[-1] == steps - 1
    tail = "never (metastable)" if still_overloaded else (max(0, over[-1] + 1 - outage[1]) if over else 0)
    return dict(policy=policy, peak_offered=peak, amplification=round(total_attempts / fresh, 2),
                abandoned=abandoned, overload_steps_after_outage=tail)


if __name__ == "__main__":
    for load in (60, 80):
        print(f"capacity 100/step, fresh load {load}/step, outage in steps 20-40 (capacity 20/step)")
        for p in ("immediate", "backoff_jitter", "backoff_jitter_budget"):
            print("  ", simulate(p, base_load=load))
```

Sample output:

```text
capacity 100/step, fresh load 60/step, outage in steps 20-40 (capacity 20/step)
   {'policy': 'immediate', 'peak_offered': 352, 'amplification': 1.54, 'abandoned': 1030, 'overload_steps_after_outage': 9}
   {'policy': 'backoff_jitter', 'peak_offered': 281, 'amplification': 1.63, 'abandoned': 321, 'overload_steps_after_outage': 32}
   {'policy': 'backoff_jitter_budget', 'peak_offered': 87, 'amplification': 1.01, 'abandoned': 1022, 'overload_steps_after_outage': 0}
capacity 100/step, fresh load 80/step, outage in steps 20-40 (capacity 20/step)
   {'policy': 'immediate', 'peak_offered': 474, 'amplification': 4.28, 'abandoned': 7564, 'overload_steps_after_outage': 'never (metastable)'}
   {'policy': 'backoff_jitter', 'peak_offered': 401, 'amplification': 4.11, 'abandoned': 6191, 'overload_steps_after_outage': 'never (metastable)'}
   {'policy': 'backoff_jitter_budget', 'peak_offered': 109, 'amplification': 1.01, 'abandoned': 1463, 'overload_steps_after_outage': 0}
```

**Reading it:** at 60% utilisation, backoff + jitter reduces peak load and abandoned requests versus immediate retries, but retries still pile onto the recovering server. At 80% utilisation (little headroom) *both* unbudgeted policies stay overloaded for the rest of the run — the retry load sustains the failure (**metastable**). Only the **retry budget** (+ fail-fast) keeps amplification ≈ 1.0 and lets the service recover; the price is more requests *failed fast* during the incident — which would mostly have failed anyway. (This is a model with made-up constants, not a measurement of any real system.)

### 6.2 Runnable: improper instantiation, busy frontend, noisy neighbor, no caching

Run `python3 resource_antipatterns.py` (standard library only).

```python
import asyncio
import collections
import queue
import random
import time


# ---------- 1) Improper Instantiation: new connection per call vs shared pool ----------
class Connection:
    HANDSHAKE = 0.02                       # TCP + TLS + auth ~ 20 ms

    def __init__(self):
        time.sleep(self.HANDSHAKE)

    def query(self):
        time.sleep(0.001)                  # the real work: 1 ms


class Pool:
    def __init__(self, size=4):
        self._q = queue.Queue()
        for _ in range(size):
            self._q.put(Connection())      # pay the handshake once

    def query(self):
        conn = self._q.get()
        try:
            conn.query()
        finally:
            self._q.put(conn)


def improper_instantiation(n=50):
    t = time.perf_counter()
    for _ in range(n):
        Connection().query()               # BAD: new connection per request
    bad = time.perf_counter() - t
    pool = Pool()
    t = time.perf_counter()
    for _ in range(n):
        pool.query()                       # GOOD: reuse
    good = time.perf_counter() - t
    print(f"new connection per call: {bad * 1000:6.0f} ms | pooled: {good * 1000:5.0f} ms for {n} calls")


# ---------- 2) Busy Frontend: CPU work on the event loop vs offloaded ----------
def cpu_heavy(n=15_000_000):
    return sum(i * i for i in range(n))


async def measure_loop_lag(offload):
    lags = []

    async def heartbeat():                 # stands in for everybody else's light requests
        while True:
            t = time.perf_counter()
            await asyncio.sleep(0.01)
            lags.append(time.perf_counter() - t - 0.01)

    hb = asyncio.create_task(heartbeat())
    await asyncio.sleep(0.05)
    if offload:
        await asyncio.to_thread(cpu_heavy)  # off the loop (use processes for truly parallel CPU work)
    else:
        cpu_heavy()                         # BAD: blocks the loop for everyone
    await asyncio.sleep(0.05)
    hb.cancel()
    return max(lags) * 1000


# ---------- 3) Noisy Neighbor: shared FIFO workers vs per-tenant fair scheduling ----------
def noisy_neighbor(workers=4, a_jobs=1000, b_jobs=10, job_time=1.0):
    def run(fair):
        a = collections.deque(("A", i) for i in range(a_jobs))
        b = collections.deque(("B", i) for i in range(b_jobs))
        order = collections.deque()
        if not fair:                        # FIFO: tenant A's burst arrived first
            order.extend(a)
            order.extend(b)
        else:                               # round-robin across tenants
            while a or b:
                for q in (a, b):
                    if q:
                        order.append(q.popleft())
        slots, b_done = [0.0] * workers, 0.0
        for tenant, _ in order:
            i = min(range(workers), key=slots.__getitem__)
            slots[i] += job_time
            if tenant == "B":
                b_done = max(b_done, slots[i])
        return b_done

    print(f"tenant B's last job finishes at t={run(False):5.1f} (shared FIFO) vs t={run(True):4.1f} (fair per-tenant)")


# ---------- 4) No Caching: hit ratio and mean latency with Zipf-like popularity ----------
def no_caching(requests=50_000, keys=10_000, cache_size=500):
    rng = random.Random(42)
    weights = [1 / (i + 1) for i in range(keys)]          # a few hot keys, long tail
    stream = rng.choices(range(keys), weights=weights, k=requests)
    hit_ms, miss_ms = 0.3, 12.0                           # cache read vs DB read
    cache, hits = collections.OrderedDict(), 0            # LRU
    for k in stream:
        if k in cache:
            cache.move_to_end(k)
            hits += 1
        else:
            cache[k] = True
            if len(cache) > cache_size:
                cache.popitem(last=False)
    ratio = hits / requests
    mean = ratio * hit_ms + (1 - ratio) * miss_ms
    print(f"no cache: mean {miss_ms:.1f} ms, DB load x1.00 | LRU cache holding {cache_size / keys:.0%} of keys: "
          f"hit ratio {ratio:.1%}, mean {mean:.2f} ms, DB load x{1 - ratio:.2f}")


if __name__ == "__main__":
    improper_instantiation()
    print("max event-loop lag: inline CPU = %.0f ms | offloaded = %.0f ms"
          % (asyncio.run(measure_loop_lag(False)), asyncio.run(measure_loop_lag(True))))
    noisy_neighbor()
    no_caching()
```

Sample output from a real run:

```text
new connection per call:   1363 ms | pooled:    74 ms for 50 calls
max event-loop lag: inline CPU = 492 ms | offloaded = 17 ms
tenant B's last job finishes at t=253.0 (shared FIFO) vs t= 5.0 (fair per-tenant)
no cache: mean 12.0 ms, DB load x1.00 | LRU cache holding 5% of keys: hit ratio 58.2%, mean 5.20 ms, DB load x0.42
```

### 6.3 Back-of-envelope numbers worth knowing

- **Ephemeral ports:** default Linux range ≈ 32768–60999 ≈ 28k ports; `TIME_WAIT` ≈ 60 s ⇒ ≈ 470 new outbound connections/s to the same (dst IP, port) before exhaustion. Keep-alive removes the problem.
- **Retry amplification:** `(attempts per layer)^(layers)`; 3 attempts × 3 layers = 27×. With a 10% budget total amplification ≤ 1.1×.
- **Cache payoff:** DB load ∝ miss ratio. 90% hit → 10× fewer DB reads; 95% → 20×; 99% → 100×. Memory: 1M objects × 1 KB × ~1.5 overhead ≈ 1.5 GB.
- **Noisy neighbor fairness:** with *w* workers and a tenant burst of *J* jobs of duration *d*, a late tenant waits ≈ J·d / w under FIFO vs ≈ (#tenants)·d under fair scheduling.

### 6.4 Config snippets

```nginx
# Nginx: cache static/read endpoints at the edge, protect against stampedes
proxy_cache_path /var/cache/nginx keys_zone=api:100m max_size=2g inactive=10m;
location /products/ {
    proxy_cache api;
    proxy_cache_valid 200 60s;
    proxy_cache_lock on;                   # single-flight: one origin request per key
    proxy_cache_use_stale updating error timeout http_500 http_502 http_503;
    proxy_pass http://app;
}
```

```yaml
# Envoy-style retry policy: bounded retries with budgets, only for safe conditions
retry_policy:
  retry_on: connect-failure,refused-stream,5xx
  num_retries: 2
  per_try_timeout: 0.5s
  retry_back_off: { base_interval: 0.1s, max_interval: 2s }   # Envoy jitters the interval
retry_budget:
  budget_percent: { value: 10.0 }
  min_retry_concurrency: 3
```

## 7. Trade-offs & decision guide

| Concern | Option A | Option B | Guidance |
|---|---|---|---|
| Offload work | Sync inline (simple, consistent result) | Queue + workers (resilient, eventual) | Offload anything >~100–200 ms or CPU-heavy, or non-essential to the response |
| Object lifetime | New per use (isolated) | Shared/pool (fast, bounded) | Share anything with handshake/startup cost; ensure thread-safety and bounds |
| Tenant isolation | Pooled (cheap, noisy) | Siloed/cells (isolated, costly) | Pool small tenants with quotas; silo whales/regulated tenants |
| Retry | No retries (fail fast, brittle) | Aggressive (resilient to blips, storm risk) | Few retries, backoff+jitter, budget, breaker, one layer |
| Caching TTL | Short (fresh, more load) | Long (cheap, stale) | Per data class: static hours/days, catalogue minutes, balances ~never |
| Fairness | Strict partition (waste) | Shared + burst credits (efficient) | Guarantee a floor per tenant, allow bursting above |
| Local vs distributed cache | In-process (fastest, per-node copies, inconsistency) | Redis (shared, network hop) | Two-tier: tiny local L1 + Redis L2 for hot items |

**Fix ordering under pressure:** (1) shed load / protect the dependency, (2) stop amplification (retries), (3) restore capacity, (4) fix root cause, (5) add guardrails (limits, budgets, tests).

## 8. Common pitfalls & anti-patterns

- ❌ **Moving CPU work to a thread pool in a GIL-bound runtime** and expecting parallelism (use processes/native code/workers).
- ❌ **Unbounded pools** "to fix" improper instantiation → DB melts. Bound pool sizes by the backend's capacity.
- ❌ **Sharing non-thread-safe objects** (a single `Session`/parser used concurrently without guarantees).
- ❌ **Retrying non-idempotent operations** (double charges); retrying on 4xx; retrying at every layer; retrying without deadlines.
- ❌ **Jitter-less exponential backoff** — clients that failed together retry together.
- ❌ **Per-tenant limits only at the edge** while internal queues/DB remain shared → noise returns downstream.
- ❌ **Caching without invalidation or TTL** (stale forever) or **without stampede/penetration protection** (collapse on expiry).
- ❌ **Caching personalised data in shared keys** (data leaks) or using user-controlled input as unbounded key space (memory attack).
- ❌ **Cache as source of truth** with no rebuild path.
- ❌ **Treating autoscaling as a cure**: scales into the same bottleneck (DB), or amplifies a storm.
- ❌ **Tuning in dev only** — these patterns appear only under concurrency, failure and multi-tenancy; need load + chaos tests.

## 9. Interview question bank

| # | Question | Level | Where it shows up | What a strong answer covers |
|---|---|---|---|---|
| 1 | What is a retry storm and how do you prevent it? | Intermediate | Reliability, incident reviews | Feedback loop, layered multiplication, backoff+jitter, budgets, breakers, deadlines, idempotency, shedding |
| 2 | Why add jitter to exponential backoff? | Beginner | Retry design | Desynchronise clients; thundering herd; full vs equal jitter |
| 3 | How do you make retries safe? | Intermediate | Payments, APIs | Idempotency keys, retryable-error classification, retry at one layer |
| 4 | What is a noisy neighbor and how do you mitigate it? | Intermediate | Multi-tenant SaaS, cloud | Quotas, rate limits, bulkheads, fair queueing, cells/shuffle sharding, per-tenant metrics, steal time |
| 5 | Pooled vs siloed multi-tenancy? | Advanced | SaaS architecture | Cost vs isolation, whales, compliance, tiered SLAs, noisy-neighbor controls |
| 6 | Why should you reuse HTTP/DB clients? | Beginner | Backend basics | Handshake cost, port exhaustion, pooling, keep-alive, thread-safety, bounds |
| 7 | How big should a DB connection pool be? | Intermediate | DB scaling | Small; cores-based starting point; DB max_connections ÷ instances; PgBouncer; Little's law |
| 8 | Uploading images slows the API — why and fix? | Intermediate | Media apps | Busy frontend; direct-to-S3; queue + workers; 202; autoscale on queue age |
| 9 | Node.js is single-threaded; how handle CPU-heavy tasks? | Intermediate | Node interviews | Event-loop blocking, worker threads, child processes, separate service, streaming |
| 10 | Where would you add caching? Where not? | Intermediate | Any design | Layers, hit ratio maths, staleness, invalidation, stampede/penetration/avalanche, personalised data caveat |
| 11 | Cache stampede — what is it and how to prevent? | Intermediate | Caching | Single-flight, TTL jitter, stale-while-revalidate, early refresh, locks |
| 12 | A dependency hiccup caused an hour-long outage — explain | Advanced | Postmortem Q | Metastable failure; retries/queues sustain overload; mitigations and hard recovery steps (shed, disable retries, scale, drain queues) |
| 13 | How do you detect a noisy neighbor? | Intermediate | Observability | Per-tenant metrics, steal %, throttling, correlation, queue wait, canaries |
| 14 | What is a circuit breaker and how does it relate to retries? | Intermediate | Resiliency | States, thresholds, half-open probes, fallbacks, interplay with retry budgets |
| 15 | How would you test for these anti-patterns? | Advanced | SRE/quality | Load tests (mixed + soak), failure injection/chaos, per-tenant stress, amplification metric, profiling |
| 16 | How do hedged requests differ from retries? | Advanced | Tail latency | Parallel duplicate after p95, cancel loser, budget, idempotent reads only |
| 17 | Layered retries: client, gateway, service — what's the problem? | Intermediate | Microservices | Multiplicative amplification; single-layer policy; retry-after; deadline propagation |
| 18 | How do you design fair scheduling in a shared worker pool? | Advanced | Job systems | Per-tenant queues, weighted round-robin/DRR, concurrency caps, priority classes, preemption limits |

## 10. Worked answers

### Q: "A downstream pricing service had a 30-second blip. Our checkout was down for an hour. Explain what happened and fix it."

**Model answer.**
1. **What happened (metastable failure).** During the blip, requests timed out. The checkout service retried 3× immediately; the API gateway also retried 3×; the mobile app retried 3×; load on pricing became up to 27× normal. Pricing's threads/connections saturated, so even after the blip ended it couldn't catch up: request queues were full of *retries of requests whose clients had already given up* (zombie work). Pool exhaustion in checkout spread the failure upstream. Because the retry load (not the original fault) sustained the overload, the outage persisted.
2. **Immediate mitigation (during the incident).** Shed load at the edge (rate-limit/503 with `Retry-After`), **disable or reduce retries via config flag**, open circuit breakers, reduce concurrency to pricing, scale pricing out *only if its dependencies can take it*, restart to drop stale queues, serve **cached/stale prices** as a fallback.
3. **Prevention.**
   - **Retry policy:** one layer (outermost with idempotency knowledge), ≤2–3 attempts, **exponential backoff + full jitter**, **retry budget ≤ 10%** of requests, honour `Retry-After`, never retry 4xx.
   - **Deadlines:** propagate a total deadline; drop work whose deadline expired (server-side check at dequeue).
   - **Circuit breaker + bulkhead** around pricing; **fallback** to last-known price for browsing, fail checkout explicitly if price can't be validated.
   - **Server-side admission control:** bounded queue, adaptive concurrency limit, shed by priority ([back pressure](../07-asynchronism/03-back-pressure.md)).
   - **Caching** prices (short TTL, stale-if-error) reduces dependency on pricing in the first place.
   - **Game days:** inject latency/failures in staging and measure recovery time and amplification factor.
4. **Metrics/alerts:** attempts per request, downstream-to-upstream ratio, breaker state, queue age, saturation.

**Follow-ups.** *"Why not just scale pricing 10×?"* — Might help but retry load grows with every layer; downstream DB may not scale; costs and slow autoscaling. Treat as a mitigation, not a fix. *"Is any retry safe?"* — Yes with idempotency + budget + jitter; retries are valuable for transient single-request faults; the harm comes from correlated, unbounded retries during overload.

### Q: "Design isolation for a multi-tenant SaaS where one customer's batch import slowed everyone."

**Model answer.**
- **Diagnose:** per-tenant dashboards (requests, CPU-s, DB time, queue wait). Find the shared resource: global worker pool? DB connections? cache evictions? Kafka partition?
- **Admission control:** per-tenant **token-bucket rate limits** and **max concurrency** at the gateway; return `429` + `Retry-After`; SDKs back off. Different limits per plan.
- **Queue design:** separate queues by priority (`interactive`, `bulk`) and tenant-aware **fair scheduling** (deficit round robin) so bulk imports can't starve interactive traffic; cap per-tenant in-flight jobs.
- **Data tier:** per-role `statement_timeout`/connection limits; heavy reads to replicas; partition big tenants' data; consider tenant sharding so whales live on dedicated shards (silo) while the long tail shares (pool). Cache: per-tenant namespaces + memory quotas.
- **Isolation architecture:** **cells** (each cell serves a subset of tenants) and **shuffle sharding** so a misbehaving tenant only impacts a small fraction; dedicated cells for whales/regulated customers.
- **Compute:** Kubernetes requests/limits, namespace `ResourceQuota`, priority classes, node pools for batch.
- **Visibility & product:** usage metering, alerts to account managers, offering a "bulk import API" with scheduled windows and progress status.
- **Trade-offs:** hard isolation wastes capacity; use guaranteed floor + burst ceiling; complexity of routing tenants; operational overhead per cell.

**Follow-ups.** *"How to handle a customer that legitimately needs 10× capacity?"* — Upsell to a dedicated cell/silo; scale that cell independently. *"Noisy neighbour at the cloud-host level?"* — Check CPU steal/IO throttling; use dedicated/larger instances, spread placement groups, or move workloads; rely on SLO alerts to replace bad instances.

### Q: "Our product page makes 5 DB queries per view and the DB is at 80% CPU. How would you add caching, and what could go wrong?"

**Model answer.**
1. **Measure first:** product views ~5k/s but only ~200k distinct products with a Zipf-like popularity; top 1% of products ≈ 60% of views — great cache candidate. Baseline: 5k × 5 = **25k queries/s**.
2. **Layers:**
   - **CDN/browser:** `Cache-Control: public, max-age=60, stale-while-revalidate=300` for the anonymous HTML/JSON. 80% edge hit → origin 1k req/s.
   - **App cache (Redis, cache-aside):** key `product:{id}:v{schema}` holding the assembled DTO (product + rating + recs), TTL 5 min ± jitter. 95% hit on origin traffic → ~50 req/s × 5 = **250 queries/s** (100× reduction).
   - **Precompute** `avg_rating` into the product row via async updates rather than computing per view.
   - **Invalidation:** on product update delete key / publish event; on review change refresh rating asynchronously.
3. **Failure modes & mitigations:** **stampede** on hot product expiry (single-flight lock, early refresh, stale-while-revalidate); **penetration** (non-existent ids → cache negative results briefly, bloom filter); **avalanche** (TTL jitter, tiered caches); **hot key** (replicate hot keys, local L1 cache); **staleness** (price/stock must not be cached long — separate volatile fields: fetch price/stock with short TTL or live); **cache outage** (DB must survive cold cache: rate-limit, request coalescing, gradual warmup); **memory** (200k × 5 KB = 1 GB; eviction LRU/LFU).
4. **Observability:** hit ratio per layer, origin QPS, DB CPU, p99 hit vs miss.

**Follow-ups.** *"Write-through vs cache-aside here?"* — Cache-aside: reads dominate, invalidate on write, simpler; write-through if reads immediately follow writes and you want warm cache. *"What about logged-in, personalised pages?"* — Cache the shared parts (product DTO), personalise via small separate calls or edge-side includes; never put personalised content in shared keys.

## 11. Interviewer's perspective

- **Probing:** do you understand **feedback loops and shared-resource contention** — i.e. how things fail under load — not just happy-path design?
- 🟢 **Green flags:** names the amplification mechanism with numbers (27×); proposes budgets + jitter + breakers + deadlines + idempotency together; separates heavy work from request path; pools with bounds; per-tenant metrics and fair queueing; layered caching with hit-ratio maths and stampede protection; mentions testing via chaos/load; prioritises *mitigation first, root cause second* in incident questions.
- 🔴 **Red flags:** "just retry until it works"; "add more servers"; one global pool for all tenants; creating clients per request; caching everything forever (or nothing) without a staleness story; ignores retries at multiple layers; no failure-mode thinking.
- **Follow-up chain:** *What fails first at 10× load?* → *What happens when a dependency slows 10×?* → *Who retries, how often, at which layer?* → *How do you stop one tenant hurting others?* → *How do you know it's happening?* → *How do you test it before prod?*

## 12. Cheat sheet

- **Busy Frontend:** heavy work on request/event-loop thread → **queue + workers**, 202, direct-to-object-storage uploads.
- **Improper Instantiation:** per-request clients/connections → **singleton/pool/keep-alive**, bounded, thread-safe; ~470 new conns/s/dst ceiling from `TIME_WAIT`.
- **Noisy Neighbor:** shared resource, no isolation → **quotas, rate limits, bulkheads, fair queues, cells/shuffle shards, per-tenant metrics**.
- **Retry Storm:** correlated, layered retries amplify overload → **backoff + full jitter + budget (~10%) + breaker + single layer + deadlines + idempotency + shedding**.
- **No Caching:** repeat work → **layered cache** (CDN/app/DB), TTL + invalidation, **stampede protection**; hit ratio h ⇒ backend load × (1−h).
- Under incident: **shed → stop retries → restore capacity → fix root cause → add guardrails**.
- These fail **non-linearly**: test with load, soak, chaos and per-tenant stress.

## 13. Further reading

- [Azure Architecture Center — Performance antipatterns](https://learn.microsoft.com/en-us/azure/architecture/antipatterns/): [Busy Front End](https://learn.microsoft.com/en-us/azure/architecture/antipatterns/busy-front-end/), [Improper Instantiation](https://learn.microsoft.com/en-us/azure/architecture/antipatterns/improper-instantiation/), [Noisy Neighbor](https://learn.microsoft.com/en-us/azure/architecture/antipatterns/noisy-neighbor/noisy-neighbor), [Retry Storm](https://learn.microsoft.com/en-us/azure/architecture/antipatterns/retry-storm/), [No Caching](https://learn.microsoft.com/en-us/azure/architecture/antipatterns/no-caching/)
- [AWS Builders' Library — Timeouts, retries and backoff with jitter](https://aws.amazon.com/builders-library/timeouts-retries-and-backoff-with-jitter/) · [Workload isolation using shuffle-sharding](https://aws.amazon.com/builders-library/workload-isolation-using-shuffle-sharding/)
- [Google SRE Book — Addressing Cascading Failures](https://sre.google/sre-book/addressing-cascading-failures/) · [Handling Overload](https://sre.google/sre-book/handling-overload/)
- Bronson et al. — [Metastable Failures in Distributed Systems](https://sigops.org/s/conferences/hotos/2021/papers/hotos21-s11-bronson.pdf) (HotOS '21) and Huang et al., "Metastable Failures in the Wild" (OSDI '22)
- Nishtala et al. — [Scaling Memcache at Facebook](https://www.usenix.org/conference/nsdi13/technical-sessions/presentation/nishtala)
- Related: [Data & I/O anti-patterns](01-data-and-io-antipatterns.md) · [Resiliency patterns](../11-reliability-resiliency-security/02-resiliency-patterns.md) · [Caching strategies](../06-caching/02-caching-strategies.md) · [Back pressure](../07-asynchronism/03-back-pressure.md) · [Module README](README.md)
