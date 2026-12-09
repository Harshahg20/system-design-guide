# RPC, gRPC, REST & GraphQL (API Design)

> **Roadmap node(s):** RPC, gRPC, REST, GraphQL (Communication) · **Level:** Intermediate · **Read time:** ~35 min
> **Prerequisites:** [HTTP, TCP, UDP](03-http-tcp-udp.md), [Latency vs throughput](../01-foundations/04-latency-vs-throughput.md)

## 1. TL;DR

- **REST** models *resources* over HTTP verbs; cacheable, ubiquitous, human-debuggable — the default for **public/external** APIs.
- **gRPC** is schema-first **RPC over HTTP/2 with Protobuf**: compact, fast, typed, streaming — the default for **internal service-to-service** calls.
- **GraphQL** lets the client **ask for exactly the fields it needs** in one round trip from one endpoint — ideal for **diverse clients (mobile/web) over many backends**, at the cost of caching, N+1 and query-cost complexity.
- Good API design is mostly the same across styles: **idempotency, pagination (cursor over offset at scale), versioning/evolution rules, consistent error model, auth, rate limits, timeouts/deadlines**.
- **Idempotency keys** make `POST` safe to retry; every network call can time out *after* succeeding, so assume at-least-once delivery.
- Evolve APIs **backward-compatibly** (additive changes, never reuse field numbers/names); version only when you must.

## 2. Why this matters in interviews

- The "API design" step appears in every case study (e.g. the [URL shortener](../13-case-studies/01-url-shortener.md)): endpoints, request/response, pagination, idempotency, auth.
- Interviewers ask: *"Why gRPC internally but REST externally?"*, *"How do you paginate a feed?"*, *"How do you make payments retry-safe?"*, *"How do you version an API with a million mobile clients?"*
- Strong answers connect style → **performance, coupling, caching, tooling, team ergonomics**.

## 3. Core concepts (from first principles)

### 3.1 RPC (Remote Procedure Call)

**Idea:** call a function on another machine as if it were local: `user = userService.GetUser(id)`. A generated **stub** serialises arguments, sends them over the network, a **skeleton** on the server deserialises, runs the function and returns the result.

```mermaid
sequenceDiagram
    participant Client as Client code
    participant Stub as Client stub (generated)
    participant Net as Network
    participant Skel as Server stub
    participant Impl as Service impl
    Client->>Stub: GetUser(42)
    Stub->>Net: serialize + send (HTTP/2 frame)
    Net->>Skel: bytes
    Skel->>Impl: GetUser(42)
    Impl-->>Skel: User
    Skel-->>Net: serialize
    Net-->>Stub: bytes
    Stub-->>Client: User
```

**The caveat ("fallacies of distributed computing"):** a remote call is *not* a local call — it can be slow, fail partially, time out *after* executing, return duplicates, and break across versions. Good RPC frameworks force you to think about **deadlines, retries, idempotency, and schema evolution**.

Examples: gRPC, Apache Thrift, Apache Avro RPC, Cap'n Proto, JSON-RPC, Java RMI (legacy), SOAP/XML-RPC (legacy), Twirp, tRPC.

### 3.2 REST (Representational State Transfer)

Architectural style (Roy Fielding, 2000) built on HTTP. Core constraints: **client-server, stateless, cacheable, uniform interface, layered system** (and optionally code-on-demand).

- **Resources** are nouns identified by URIs: `/users/42`, `/users/42/orders`.
- **Representations** (JSON typically) are transferred; verbs are HTTP methods ([semantics table](03-http-tcp-udp.md#35-http-semantics-version-independent)).
- **HATEOAS** (links in responses driving client state) is part of "true" REST but rarely used in practice; most "REST" APIs are really *resource-oriented HTTP/JSON APIs* (Richardson Maturity Level 2).

| Operation | Request | Success | Notes |
|---|---|---|---|
| List | `GET /orders?status=open&limit=50` | 200 | Paginated, filterable |
| Read | `GET /orders/123` | 200 / 404 | Cacheable with ETag |
| Create | `POST /orders` | 201 + `Location` | Use `Idempotency-Key` |
| Replace | `PUT /orders/123` | 200/204 | Idempotent |
| Partial update | `PATCH /orders/123` | 200/204 | JSON Merge Patch / JSON Patch; use `If-Match` for concurrency |
| Delete | `DELETE /orders/123` | 204 | Idempotent (second call 404 or 204) |
| Action | `POST /orders/123/cancel` | 202/200 | Pragmatic verb-as-sub-resource for non-CRUD operations |

### 3.3 gRPC

Open-source RPC framework from Google. Contract defined in **Protocol Buffers (`.proto`)**; code generated for ~10+ languages; transport is **HTTP/2** (multiplexed, binary, header compression); payload is **binary Protobuf** (typically 3–10× smaller and faster to (de)serialise than JSON).

**Four call types:**

| Type | Shape | Example |
|---|---|---|
| **Unary** | 1 request → 1 response | `GetUser` |
| **Server streaming** | 1 request → stream of responses | Live price feed, large result sets |
| **Client streaming** | stream of requests → 1 response | Upload chunks, telemetry batch |
| **Bidirectional streaming** | both sides stream independently | Chat, collaborative sessions |

Features: **deadlines/timeouts** propagated across hops, **cancellation**, **metadata** (headers), **interceptors** (auth/logging/tracing), **status codes** (OK, INVALID_ARGUMENT, NOT_FOUND, DEADLINE_EXCEEDED, UNAVAILABLE, …), **health checking protocol**, **reflection**, **client-side load balancing** (pick_first / round_robin policies, xDS), **gRPC-Web** for browsers (needs a proxy such as Envoy because browsers can't speak full HTTP/2 framing), **grpc-gateway** to expose REST/JSON from the same proto.

```proto
syntax = "proto3";
package shop.v1;

service OrderService {
  rpc GetOrder (GetOrderRequest) returns (Order);
  rpc ListOrders (ListOrdersRequest) returns (ListOrdersResponse);
  rpc WatchOrder (GetOrderRequest) returns (stream OrderEvent);   // server streaming
}

message GetOrderRequest { string order_id = 1; }
message Order {
  string order_id = 1;
  string user_id  = 2;
  repeated LineItem items = 3;
  int64 total_cents = 4;
  reserved 5, 6;                 // never reuse removed field numbers
  reserved "legacy_status";
}
message LineItem { string sku = 1; int32 qty = 2; int64 price_cents = 3; }
message ListOrdersRequest  { string user_id = 1; int32 page_size = 2; string page_token = 3; }
message ListOrdersResponse { repeated Order orders = 1; string next_page_token = 2; }
message OrderEvent { string order_id = 1; string state = 2; }
```

**Protobuf evolution rules:** add new fields with new numbers (old readers ignore them); never change a field's number/type; mark deleted fields `reserved`; make new fields optional with sane defaults; don't rely on required fields (removed in proto3).

### 3.4 GraphQL

Query language + runtime (Meta, open-sourced 2015). A **single endpoint** (`POST /graphql`) with a **typed schema**; the client sends a query specifying exactly the fields (and nested relations) it wants; the server's **resolvers** fetch them.

```graphql
query {
  user(id: "42") {
    name
    avatarUrl
    orders(first: 3) { id total items { sku qty } }
  }
}
```

- **Operations:** `query` (read), `mutation` (write), `subscription` (push, usually over WebSocket).
- **Solves:** **over-fetching** (REST returns fields you don't need), **under-fetching** (needing 5 REST calls to render a screen), and tight client–server coupling for rapid UI iteration.
- **Costs:** HTTP caching is hard (all POST to one URL → use persisted queries/GET + CDN, or client normalised caches like Apollo), **N+1 resolver problem** (fix with **DataLoader** batching), **query-cost/ depth attacks** (limit depth, complexity analysis, timeouts, allow-lists/persisted queries), more complex rate limiting (cost-based), error handling (HTTP 200 with `errors` array), file upload awkwardness, and operational complexity.
- **Federation** (Apollo Federation / schema stitching) composes multiple domain graphs into one supergraph — used as an API gateway/BFF ([API gateway](../04-load-balancing-and-app-layer/05-api-gateway.md)).

### 3.5 Other styles worth naming

| Style | Notes |
|---|---|
| **SOAP** | XML + WSDL, heavy; legacy enterprise/banking |
| **JSON-RPC** | Simple JSON method-call envelope over HTTP/WebSocket (Ethereum nodes, LSP) |
| **WebSocket / SSE** | Persistent push channels ([real-time](05-realtime-communication.md)) |
| **Webhooks** | Server-to-server callbacks ([real-time](05-realtime-communication.md#webhooks)) |
| **Thrift / Avro** | Alternatives to Protobuf; schema + RPC (Facebook/Hadoop heritage) |
| **OData / JSON:API** | Standardised REST conventions for filtering, includes, paging |

## 4. How it works

### 4.1 Decision table: REST vs gRPC vs GraphQL

| Dimension | **REST (JSON/HTTP)** | **gRPC (Protobuf/HTTP2)** | **GraphQL** |
|---|---|---|---|
| Primary audience | Public/third-party APIs, simple CRUD | Internal microservices, low latency, streaming | Rich client apps with varied data needs |
| Contract | OpenAPI (optional) | `.proto` (mandatory, codegen) | SDL schema (mandatory, introspection) |
| Payload | JSON text (human readable) | Binary (compact, fast) | JSON, shaped by query |
| Transport | HTTP/1.1, /2, /3 | HTTP/2 (mandatory) | HTTP (usually POST), WS for subscriptions |
| Streaming | Limited (SSE, chunked) | ✅ first-class (4 modes) | Subscriptions (WS), `@defer/@stream` |
| Browser support | ✅ native | ⚠️ needs gRPC-Web + proxy | ✅ native |
| HTTP caching / CDN | ✅ excellent (GET, ETag) | ❌ not by default | ⚠️ hard (persisted GET queries help) |
| Over/under-fetching | Common problem | Fixed messages (can use field masks) | ✅ solved by design |
| Versioning | URL/header, additive evolution | Additive evolution via field numbers | Schema evolution via deprecation, no versions |
| Error model | HTTP status + body (RFC 9457) | gRPC status codes + details | 200 + `errors[]` (partial data possible) |
| Tooling/debuggability | curl, Postman, browsers | grpcurl, reflection; binary harder | GraphiQL/Playground; introspection |
| Performance | Good | **Best** (often 2–10× smaller payloads/CPU vs JSON) | Overhead of resolvers; can be heavy |
| Coupling | Loose, resource-oriented | Tighter (generated stubs, shared protos) | Client-driven; server must defend itself |
| Risks | Chatty clients, version sprawl | LB pinning of long-lived conns (needs L7/client LB), browser gap | N+1, expensive queries, caching, security (introspection, depth) |
| Pick when | Public API, partner integrations, cacheable reads | Polyglot microservices, internal hot paths, streaming | Many frontends, nested data, rapid UI iteration, BFF layer |

**Typical real-world architecture:** browser/mobile → **GraphQL or REST BFF** at the [API gateway](../04-load-balancing-and-app-layer/05-api-gateway.md) → **gRPC** between internal services → async events on [Kafka/queues](../07-asynchronism/01-message-queues.md).

### 4.2 REST API design best practices

**Resource modelling & naming**
- Plural nouns, lowercase, hyphenated: `/users/{id}/orders`; avoid verbs in paths (except for actions as sub-resources).
- Limit nesting to 1–2 levels; allow filtering via query params: `/orders?user_id=42&status=open`.
- Use **UUID/opaque IDs** (not sequential integers) when IDs shouldn't be guessable; see [ID generation](../12-distributed-systems-advanced/05-distributed-locking-and-id-generation.md).
- Return `201 Created` + `Location` header on create; `202 Accepted` + status URL for long-running work ([async request-reply](../10-cloud-design-patterns/03-messaging-patterns.md)).
- Use **ISO-8601 UTC timestamps**, money as **integer minor units** (cents) + currency code, never floats.

**Idempotency** — a repeated request has the same effect as one. Critical because clients retry after timeouts, and networks duplicate.

| Method | Natural idempotency | How to make it safe |
|---|---|---|
| GET/PUT/DELETE | ✅ | – |
| POST | ❌ | **`Idempotency-Key: <uuid>`** header (Stripe-style) |
| PATCH | Depends (set vs increment) | Prefer absolute values; or idempotency keys / `If-Match` ETag |

How the **idempotency key** works: client generates a unique key per *logical operation* and reuses it on retries. Server stores `(key → request fingerprint, status, response)` atomically with the side effect (unique constraint on key). On a duplicate: return the **stored response** (or `409` if the same key is reused with a different payload; or `425/409` while the first is still in flight). Keys expire after ~24 h. Deep dive: [Idempotent operations](../07-asynchronism/04-idempotent-operations.md).

**Pagination** — never return unbounded lists.

| | **Offset / limit** (`?offset=100&limit=20`) | **Page number** (`?page=6`) | **Cursor / keyset** (`?after=eyJpZCI6MTIzfQ&limit=20`) |
|---|---|---|---|
| How | `OFFSET n LIMIT m` | Same, page×size | `WHERE (created_at,id) < (:ts,:id) ORDER BY created_at DESC, id DESC LIMIT m` |
| Random access (jump to page 50) | ✅ | ✅ | ❌ (only next/prev) |
| Performance at depth | ❌ O(offset): DB scans and discards skipped rows | ❌ same | ✅ O(log n) via index seek, constant per page |
| Stability under inserts/deletes | ❌ rows shift → duplicates/skips | ❌ | ✅ stable relative to the cursor position |
| Total count | Easy (but `COUNT(*)` is expensive) | Easy | Not natural; offer approximate counts |
| Complexity | Trivial | Trivial | Needs a deterministic, unique sort key + opaque cursor |
| Best for | Small admin tables, back-office UIs | Same | **Feeds, timelines, logs, large/changing datasets, public APIs** |

Cursor details: cursor = opaque (base64 or encrypted) encoding of the last-seen sort key(s) — include a unique tiebreaker (`id`); response shape `{ "items": [...], "next_cursor": "..." | null }`; support `limit` with a max cap. For `ORDER BY` columns that aren't unique you *must* add the tiebreaker or you'll skip rows. See [SQL tuning & indexing](../05-databases/06-sql-tuning-and-indexing.md) for why `OFFSET 1,000,000` is slow.

**Filtering/sorting/field selection:** `?fields=id,name`, `?sort=-created_at`, `?q=`; whitelist sortable/filterable fields (indexes!).

**Caching & concurrency:** `ETag` + `If-None-Match` → `304`; `If-Match` on PUT/PATCH for **optimistic concurrency** (`412 Precondition Failed` on mismatch); `Cache-Control` for public GETs ([CDN](02-content-delivery-networks.md#45-cache-keys-headers-and-invalidation)).

### API versioning

**Principle: evolve, don't version, whenever you can.** Backward-compatible changes (adding optional fields/endpoints, adding enum values *if clients tolerate unknowns*) need no version. Breaking changes (removing/renaming fields, changing types/semantics, tightening validation) do.

| Strategy | Example | Pros | Cons |
|---|---|---|---|
| **URI path** | `/v1/users` | Simple, visible, cacheable, routable at gateway | URL "pollution"; resource identity changes per version |
| **Header / media type** | `Accept: application/vnd.acme.v2+json` | Clean URIs; fine-grained | Hidden, harder to test/cache (needs `Vary: Accept`) |
| **Query param** | `/users?version=2` | Easy to try | Cache fragmentation; easy to forget |
| **Date-based version** (Stripe) | `Stripe-Version: 2024-06-20`, pinned per account | Granular, gradual migration | Needs infrastructure for version transforms |
| **GraphQL** | Add fields; `@deprecated`; monitor field usage | No versions; precise deprecation | Needs usage analytics; breaking changes still possible |
| **gRPC/Protobuf** | New package `shop.v2` only for breaking; otherwise additive | Strong compatibility rules | Must follow field-number discipline |

Operational practices: **Tolerant Reader** on clients (ignore unknown fields); **Postel's law** with care; publish **deprecation policy** (`Deprecation`/`Sunset` headers, ≥6–12 months for public APIs), track per-version/client traffic, **contract tests / consumer-driven contracts**, mobile clients live for years → server must support N-2 versions, feature-flag server behaviour, and prefer **expand → migrate → contract** change sequences.

**Error model** — be consistent, machine-readable and safe.

```json
HTTP/1.1 422 Unprocessable Content
Content-Type: application/problem+json

{
  "type": "https://api.example.com/errors/validation-failed",
  "title": "Request validation failed",
  "status": 422,
  "detail": "2 fields are invalid",
  "instance": "/orders",
  "trace_id": "4bf92f3577b34da6a3ce929d0e0e4736",
  "errors": [
    { "field": "items[0].qty", "code": "must_be_positive", "message": "qty must be > 0" },
    { "field": "currency",     "code": "unsupported",      "message": "Use one of USD, EUR, INR" }
  ]
}
```

- Follow **RFC 9457 Problem Details** (obsoletes RFC 7807): `type`, `title`, `status`, `detail`, `instance` + extensions.
- Right status codes: **400** malformed, **401** unauthenticated, **403** forbidden, **404**, **409** conflict (duplicate/version), **422** semantically invalid, **429** rate-limited (+`Retry-After`), **5xx** server (+`Retry-After` on 503). Never return 200 with an error body (except GraphQL by spec).
- Provide **stable error codes** for programmatic handling; **correlation/trace ID** for support; don't leak stack traces/internals.
- Mark errors **retryable or not** (clients: retry 429/503/504 and network errors with exponential backoff + jitter; don't retry 4xx validation).
- gRPC equivalents: `INVALID_ARGUMENT`, `NOT_FOUND`, `ALREADY_EXISTS`, `FAILED_PRECONDITION`, `RESOURCE_EXHAUSTED`, `UNAVAILABLE` (retryable), `DEADLINE_EXCEEDED`, plus rich details via `google.rpc.Status`.

**Rate limiting & quotas:** return `429` with `Retry-After`; expose `RateLimit-Limit/Remaining/Reset` headers; see [rate limiter case study](../13-case-studies/03-rate-limiter.md) and [API gateway](../04-load-balancing-and-app-layer/05-api-gateway.md).

**Security basics:** TLS everywhere; OAuth2/OIDC bearer tokens or API keys; scopes; input validation; authorisation per object (avoid BOLA/IDOR); CORS policy; don't put secrets in URLs ([Security patterns](../11-reliability-resiliency-security/03-security-patterns.md)).

### 4.3 gRPC in a microservice call chain

```mermaid
flowchart LR
    Mobile["Mobile / Web"] -->|"HTTPS REST or GraphQL"| GW["API Gateway / BFF"]
    GW -->|"gRPC (HTTP/2, deadline 300ms)"| Orders["Order Service"]
    GW -->|"gRPC"| Users["User Service"]
    Orders -->|"gRPC deadline 200ms"| Inv["Inventory Service"]
    Orders -->|"async event"| Kafka[("Kafka")]
    Kafka --> Ship["Shipping Service"]
```

**Deadline propagation:** the gateway sets a total deadline (say 300 ms); each hop passes the *remaining* time. When it expires, work is cancelled all the way down — preventing wasted work and retry storms ([Back pressure](../07-asynchronism/03-back-pressure.md)).

## 5. Real-world examples

- **Google** uses Protobuf/Stubby internally (gRPC's ancestor); **Netflix** uses gRPC for internal services and GraphQL federation ("DGS") for client-facing graphs; **Square, Dropbox, Uber** are well-known gRPC adopters (see [gRPC case studies](https://grpc.io/about/)).
- **Stripe** popularised the `Idempotency-Key` header and **date-based API versioning**, pinning each account to the version it was created against ([Stripe API versioning](https://stripe.com/blog/api-versioning); [idempotent requests](https://docs.stripe.com/api/idempotent_requests)).
- **GitHub** offers both REST and GraphQL APIs; GraphQL was introduced for precise fetching and fewer round trips ([GitHub GraphQL API](https://docs.github.com/en/graphql)).
- **Facebook** created GraphQL (2012 internally, open-sourced 2015) to fix mobile over-fetching in the News Feed.
- **Slack, Twitter/X, Twilio, AWS** expose REST/JSON public APIs for ubiquity; **AWS** services mostly use signed HTTP APIs with versioned endpoints.
- **Kubernetes** API server: REST/JSON + Protobuf with `resourceVersion` for optimistic concurrency and **watch** streaming — a great design reference.

## 6. Hands-on example

### 6.1 Idempotent `POST` handler (Python, SQLite for demo; same pattern with Postgres unique index)

```python
import json, sqlite3, uuid

db = sqlite3.connect(":memory:", isolation_level=None)
db.executescript("""
CREATE TABLE idempotency (key TEXT PRIMARY KEY, fingerprint TEXT, status INT, response TEXT);
CREATE TABLE payments (id TEXT PRIMARY KEY, amount_cents INT, currency TEXT);
""")

def create_payment(idem_key: str, body: dict):
    fp = json.dumps(body, sort_keys=True)
    db.execute("BEGIN IMMEDIATE")
    row = db.execute("SELECT fingerprint, status, response FROM idempotency WHERE key=?", (idem_key,)).fetchone()
    if row:
        db.execute("COMMIT")
        if row[0] != fp:
            return 409, {"error": "idempotency_key_reused_with_different_payload"}
        return row[1], json.loads(row[2])                  # replay stored response
    pid = str(uuid.uuid4())
    db.execute("INSERT INTO payments VALUES (?,?,?)", (pid, body["amount_cents"], body["currency"]))
    resp = {"id": pid, "status": "succeeded"}
    db.execute("INSERT INTO idempotency VALUES (?,?,?,?)", (idem_key, fp, 201, json.dumps(resp)))
    db.execute("COMMIT")                                   # side effect + key stored atomically
    return 201, resp

k = "order-991-attempt"
print(create_payment(k, {"amount_cents": 500, "currency": "USD"}))
print(create_payment(k, {"amount_cents": 500, "currency": "USD"}))   # retry -> same id, no double charge
print(create_payment(k, {"amount_cents": 900, "currency": "USD"}))   # misuse -> 409
print(db.execute("SELECT COUNT(*) FROM payments").fetchone())        # (1,)
```

### 6.2 Keyset (cursor) pagination SQL

```sql
-- Page 1
SELECT id, created_at, body FROM posts
WHERE user_id = :u
ORDER BY created_at DESC, id DESC
LIMIT 21;                       -- fetch limit+1 to know if there's a next page

-- Next page: cursor = (created_at, id) of the last item returned
SELECT id, created_at, body FROM posts
WHERE user_id = :u
  AND (created_at, id) < (:c_created_at, :c_id)
ORDER BY created_at DESC, id DESC
LIMIT 21;
-- supporting index: CREATE INDEX ON posts (user_id, created_at DESC, id DESC);
```

Cursor encode/decode: `base64url(json({"t": "2026-11-29T01:00:00Z", "id": 981}))` (sign or encrypt if tampering matters).

### 6.3 Back-of-envelope: JSON vs Protobuf

```
Order with 10 line items:
  JSON  ≈ 1.2 KB  (field names repeated; text numbers)
  Proto ≈ 0.3 KB  (field numbers, varints)  -> ~4× smaller
At 20k internal calls/s: JSON 24 MB/s  vs  Proto 6 MB/s per hop, plus lower serialise CPU.
HTTP/2 header compression (HPACK) removes most repeated header bytes on long-lived connections.
```

(Illustrative ratios; measure your own payloads.)

### 6.4 GraphQL N+1 and DataLoader idea

```python
# N+1: 1 query for 50 posts, then 50 queries for authors
posts = db.query("SELECT * FROM posts LIMIT 50")
for p in posts: p.author = db.query("SELECT * FROM users WHERE id = ?", p.author_id)   # ❌ 50 queries

# DataLoader: collect all author_ids in the same tick, one batched query
author_ids = {p.author_id for p in posts}
authors = {u.id: u for u in db.query("SELECT * FROM users WHERE id IN (...)", author_ids)}  # ✅ 1 query
```

### 6.5 Calling gRPC from the CLI

```bash
grpcurl -plaintext -d '{"order_id":"o-123"}' localhost:50051 shop.v1.OrderService/GetOrder
grpcurl -plaintext localhost:50051 list        # needs server reflection
```

## 7. Trade-offs & decision guide

| Situation | Recommendation | Reason |
|---|---|---|
| Public API for third-party developers | **REST/JSON** (+ OpenAPI) | Ubiquity, cacheable, easy tooling, low barrier |
| Internal microservice calls, polyglot, strict latency | **gRPC** | Binary, HTTP/2 multiplexing, codegen, deadlines |
| Mobile app hitting many services, varied screens | **GraphQL or BFF** | One round trip, tailored payloads |
| Streaming (telemetry, chat, long-lived feeds) | **gRPC streaming**, WebSocket, SSE | Push semantics ([real-time](05-realtime-communication.md)) |
| Heavy cacheable reads for the world (catalog, maps) | **REST + CDN** | HTTP caching just works |
| Need browser-direct + typed contract | REST/OpenAPI or GraphQL | gRPC-Web adds proxy |
| Event-driven integration | **Async messaging** ([queues](../07-asynchronism/01-message-queues.md), webhooks) | Decouples availability |
| Large lists | **Cursor pagination** | Stable, O(log n) |
| Retried writes | **Idempotency keys** | Safe at-least-once |
| Breaking change unavoidable | New version + deprecation window | Predictable migration |

## 8. Common pitfalls & anti-patterns

- ❌ **Treating RPC like a local call:** no timeouts/deadlines, unbounded retries, chatty fine-grained calls (N+1 across the network). Use batching and coarse-grained APIs.
- ❌ **Verbs in REST URLs everywhere** (`/getUser`, `/createOrder`), or `POST` for everything.
- ❌ **Offset pagination on huge/mutating datasets** → slow and inconsistent. Use cursors.
- ❌ **Retrying non-idempotent POSTs blindly** → duplicate charges/orders.
- ❌ **200 OK with error payloads**; inconsistent error shapes per endpoint.
- ❌ **Breaking changes in place** (renaming a field) → mobile clients crash. Use additive evolution.
- ❌ **Exposing DB schema** 1:1 as the API; leaking internal IDs/enums.
- ❌ **Unbounded GraphQL queries** (depth/complexity attacks), introspection exposed on private schemas, N+1 resolvers.
- ❌ **L4 load-balancing gRPC** → connection pinning, uneven load. Use L7/xDS/client-side LB.
- ❌ **Reusing/renumbering protobuf fields** → silent data corruption.
- ⚠️ **Floats for money; local-time timestamps; `limit` without max cap.**
- ⚠️ **gRPC through proxies that downgrade HTTP/2** or terminate idle connections (keep-alive pings tuned).
- ⚠️ **Over-engineering:** GraphQL or gRPC for a two-endpoint CRUD service.

## 9. Interview question bank

| # | Question | Level | Where it shows up | What a strong answer covers |
|---|---|---|---|---|
| 1 | What is RPC and how does it differ from REST? | Beginner | Fundamentals | Action/procedure vs resource-oriented; stubs; coupling; examples |
| 2 | Explain REST constraints. Is your API really RESTful? | Intermediate | API design | Stateless, uniform interface, cacheability, HATEOAS reality, Richardson levels |
| 3 | When would you use gRPC over REST? | Intermediate | Microservices | HTTP/2, Protobuf, streaming, codegen, deadlines; internal vs public; browser limits |
| 4 | When is GraphQL a good or bad choice? | Intermediate | BFF/gateway | Over/under-fetching, N+1, caching, cost limiting, federation; avoid for simple CRUD |
| 5 | Build a decision table: REST vs gRPC vs GraphQL. | Intermediate | Any | Audience, perf, caching, streaming, tooling, coupling |
| 6 | What does idempotent mean? Which HTTP methods are? | Beginner | REST | Same effect when repeated; GET/PUT/DELETE; POST not |
| 7 | How do you make a payment `POST` safe to retry? | Intermediate | Payments/orders | Idempotency key, atomic store with side-effect, replay response, 409 on mismatch, TTL |
| 8 | Offset vs cursor pagination? | Intermediate | Feeds | O(offset) scan, instability, keyset with tiebreaker, opaque cursor, trade-offs |
| 9 | How would you paginate a feed with real-time inserts? | Advanced | News feed | Cursor on (timestamp,id) or monotonically increasing ID; stable ordering; "new items" polling |
| 10 | How do you version an API with mobile clients you can't force-upgrade? | Advanced | API evolution | Additive changes, N-2 support, version pinning, deprecation headers, feature flags, telemetry |
| 11 | Design the error model for a public API. | Intermediate | API design | RFC 9457, stable codes, status mapping, trace id, retry guidance, no leaks |
| 12 | Which HTTP status for: duplicate create / validation error / rate limit / downstream down? | Beginner | REST | 409 / 422 (or 400) / 429+Retry-After / 503 or 502/504 |
| 13 | How does gRPC deadline propagation work and why does it matter? | Advanced | Resilience | Remaining time passed downstream, cancellation, avoids retry storms |
| 14 | How do you load-balance gRPC traffic? | Advanced | Infra | HTTP/2 long-lived connections; L7 proxy (Envoy), client-side LB/xDS, per-request balancing |
| 15 | How does Protobuf support backward/forward compatibility? | Intermediate | Schemas | Field numbers, unknown field handling, reserved, optional defaults, no type changes |
| 16 | How do you secure a GraphQL API against expensive queries? | Advanced | Security | Depth/complexity limits, persisted queries, timeouts, cost-based rate limit, pagination caps |
| 17 | Webhooks vs polling vs streaming for notifying clients? | Intermediate | Integrations | See [real-time](05-realtime-communication.md); signed webhooks, retries, idempotency |
| 18 | How would you design an API to upload a 5 GB file? | Advanced | Storage designs | Resumable/multipart upload, pre-signed URLs (valet key), chunk checksums, 202 + status, CDN |
| 19 | How do you do optimistic concurrency over REST? | Intermediate | Collaborative edits | ETag/If-Match → 412, version field, vs pessimistic locks |
| 20 | How do you handle long-running operations in an API? | Intermediate | Async jobs | 202 Accepted + operation resource/poll URL, callbacks, progress, cancellation |

## 10. Worked answers

### Q: Design the API for creating payments so that client retries never double-charge. Include the failure cases.

**Model answer**

*Problem:* the client sends `POST /v1/payments`; the server charges the card; the response is lost (timeout, mobile drop). The client doesn't know if it succeeded → retries → risk of double charge. We need **exactly-once *effect*** on top of at-least-once delivery.

*Design:*
1. Client generates a **UUID `Idempotency-Key`** per *logical* payment (stored with the checkout attempt) and sends it on every retry.
2. Server, in **one DB transaction**: insert into `idempotency(key PK, request_hash, status='in_progress')`. If the insert violates the unique key → duplicate path.
3. **Duplicate path:** read the row.
   - `status='completed'` → return the **stored response** (same status code/body).
   - `status='in_progress'` → return `409 Conflict` (or wait briefly) — the first request is still running.
   - `request_hash` differs → `422/409` "key reused with different parameters".
4. **First path:** call the payment processor *passing the same key downstream* (processors like Stripe support it), persist the payment row + final response + mark key `completed` — ideally in the same transaction as our own state change (or use the **outbox** pattern for events).
5. **Crash recovery:** if the server dies after charging but before commit, the key stays `in_progress`; a reaper/retry re-calls the processor with the *same downstream key*, which returns the original result rather than recharging.
6. **TTL** on keys (e.g. 24–48 h), index on key, scoped per customer/merchant to avoid cross-tenant collisions.
7. Respond `201` with `Location: /v1/payments/{id}`; `GET` is naturally idempotent for status polling.

*Why not dedupe by payload hash alone?* Two legitimate identical purchases (same amount, same card, one minute apart) would be wrongly merged; the key expresses *intent*.

*Why not exactly-once delivery?* It doesn't exist across a network; we build idempotent consumers ([Idempotent operations](../07-asynchronism/04-idempotent-operations.md)).

**Follow-ups**
- *Two concurrent requests with the same key?* Unique constraint ensures one wins; the other sees `in_progress`.
- *What if the idempotency store is down?* Fail closed for money (503) — don't charge without dedupe.
- *Async confirmation?* Return `202` + payment id; final status via webhook/polling; webhook consumers also idempotent.

### Q: Offset vs cursor pagination — explain with numbers, and design the pagination for an infinite-scroll feed.

**Model answer**

*Offset:* `SELECT … ORDER BY created_at DESC LIMIT 20 OFFSET 100000`. The DB must produce and discard 100,000 rows before returning 20 → **O(offset + limit)**; page 5,000 costs ~5,000× page 1. At concurrent inserts, rows shift: the same item shows twice (new post pushed everything down) or items are skipped on deletion. `COUNT(*)` for "page X of Y" is also costly.

*Cursor (keyset):* remember the sort key of the last item and ask for items "after" it: `WHERE (created_at, id) < (:t, :id) ORDER BY created_at DESC, id DESC LIMIT 20`. With a composite index `(created_at DESC, id DESC)` this is an **index seek + 20-row range scan**, O(log n + limit) regardless of depth, and **stable**: new inserts at the head don't disturb the position. Tiebreaker `id` is mandatory because timestamps collide.

*Infinite-scroll feed design:*
- `GET /feed?limit=20&after=<cursor>` → `{items, next_cursor, has_more}`; cap `limit` ≤ 100.
- Cursor is **opaque** (base64 of `{t,id}`, optionally HMAC-signed) so we can change internals without breaking clients.
- For a **fan-out-on-write** feed stored in Redis sorted sets: cursor = last score/member; `ZREVRANGEBYSCORE feed:{u} (score -inf LIMIT 0 20` — same principle ([news feed case study](../13-case-studies/10-news-feed-twitter.md)).
- "New posts" banner: client polls `GET /feed?since=<top_cursor>` (or pushes via [SSE/WebSocket](05-realtime-communication.md)) instead of re-fetching page 1 and shifting the list.
- Deleted-item edge case: cursor refers to position, not row, so deleting the last-seen item doesn't break paging.
- Limits: no jumping to page N, no cheap exact totals → provide approximate count or omit.

*When offset is fine:* small, rarely-changing admin tables (< ~10k rows) where "go to page 7" matters.

**Follow-ups**
- *Sorting by non-unique/mutable fields (e.g. score)?* Use `(score, id)`; mutable sort keys can cause items to move between pages → snapshot/"as of" timestamp or accept eventual jitter.
- *Backwards paging?* Provide `before` cursor, reverse the comparison and sort, then reverse results.
- *Distributed DB/sharded?* Scatter-gather with per-shard cursors and a merge; or sort by a globally monotonic ID (Snowflake) so the cursor is a single value.

### Q: Your company has 40 microservices and 3 client apps. Choose protocols for each hop and justify, including how you'd roll out a breaking change.

**Model answer**

*Edge (clients → platform):* **GraphQL BFF** (or REST per client BFF) behind the [API gateway](../04-load-balancing-and-app-layer/05-api-gateway.md). Rationale: mobile screens need data from 4–6 services; one round trip over a 150 ms RTT link beats 6. Use **persisted queries** (allow-list; GET-able + CDN-cacheable), depth/complexity limits, DataLoader to batch per request. If the team is small or APIs are simple CRUD → plain REST + good pagination suffices (don't pay GraphQL's tax unnecessarily). **Partner/public API:** REST + OpenAPI, versioned, rate-limited, with webhooks.

*Internal sync calls:* **gRPC** with shared `.proto` repo (buf for lint/breaking-change detection), deadlines propagated, retries only for `UNAVAILABLE` with idempotency, **mesh/Envoy** for mTLS, load balancing, retries/circuit breaking ([Resiliency patterns](../11-reliability-resiliency-security/02-resiliency-patterns.md)). Rationale: lower latency/CPU, typed contracts across languages, streaming for a couple of services.

*Internal async:* events on Kafka/queue for anything that doesn't need an immediate answer (order placed → inventory, email, analytics) → decoupled availability, backpressure ([Kafka](../07-asynchronism/05-kafka-and-event-streaming.md)).

*Breaking change rollout (expand → migrate → contract):*
1. **Expand:** add new field/RPC/endpoint alongside old; server accepts both, writes both.
2. **Migrate:** update clients/consumers gradually; track usage per client/version (metrics on field/RPC use; GraphQL field usage analytics).
3. **Deprecate:** `Deprecation`/`Sunset` headers or `@deprecated`, notify owners.
4. **Contract:** remove old path only when telemetry shows zero (or acceptable) usage; for mobile keep N-2 releases.
5. Guardrails: **contract tests** (Pact), `buf breaking` in CI, canary deploys, feature flags.

*Trade-off summary:* gRPC speed vs debuggability (mitigate with reflection, tracing, logging); GraphQL flexibility vs operational risk; REST ubiquity vs chattiness.

**Follow-ups**
- *Why not GraphQL between internal services?* Over-flexible for service-to-service; gRPC contracts are tighter and cheaper; GraphQL is best at the edge where client diversity lives.
- *How do you handle partial failures in the BFF?* Per-service timeouts, return partial data with `errors`, fallbacks/cached data, circuit breakers.

## 11. Interviewer's perspective

- **Probing:** Can you choose an API style with reasons rather than fashion? Do you instinctively think about retries, idempotency, pagination at scale, evolution, and failure modes of remote calls?
- 🟢 **Green flags:** idempotency keys unprompted; cursor pagination with tiebreaker; versioning strategy with deprecation + telemetry; deadlines/retries/backoff; mentions HTTP caching for REST and DataLoader/complexity limits for GraphQL; notes gRPC LB pinning.
- 🔴 **Red flags:** "GraphQL replaces REST", "gRPC is always faster so use it everywhere (including browsers)"; offset pagination for a feed; POST retries without idempotency; breaking API changes in place; floats for money; no error-model thinking.
- **Typical follow-up chain:** *design the API* → *how do clients paginate?* → *what if the request is retried?* → *how do you evolve it?* → *rate limiting & auth?* → *how do you protect the backend from abusive clients?*

## 12. Cheat sheet

1. **REST** = resources + HTTP semantics + caching → public APIs. **gRPC** = Protobuf + HTTP/2 + streaming → internal. **GraphQL** = client-shaped queries → diverse clients/BFF.
2. **Idempotent**: GET/PUT/DELETE. For POST use **`Idempotency-Key`** stored atomically with the effect; replay stored response.
3. **Cursor (keyset) pagination** with `(sort_key, id)` + composite index; offset only for small/static data.
4. **Evolve additively**; version only for breaking changes; deprecate with telemetry + sunset dates; Protobuf: never reuse field numbers.
5. **Errors:** RFC 9457 problem+json, stable codes, trace ID, correct statuses (409/422/429/503), retry guidance.
6. **Deadlines propagate**; retry only idempotent + retryable errors with exponential backoff + jitter.
7. **GraphQL risks:** N+1 (DataLoader), query cost, caching → persisted queries.
8. **gRPC + L4 LB = pinned connections** → use L7/Envoy or client-side LB.
9. Money = integer minor units; time = UTC ISO-8601; IDs = opaque.

## 13. Further reading

- [gRPC documentation](https://grpc.io/docs/) and [Protocol Buffers language guide](https://protobuf.dev/programming-guides/proto3/)
- [GraphQL learn](https://graphql.org/learn/) and [GraphQL best practices](https://graphql.org/learn/best-practices/)
- Roy Fielding — [REST dissertation, ch. 5](https://www.ics.uci.edu/~fielding/pubs/dissertation/rest_arch_style.htm)
- [RFC 9457 — Problem Details for HTTP APIs](https://www.rfc-editor.org/rfc/rfc9457)
- Stripe — [Idempotent requests](https://docs.stripe.com/api/idempotent_requests), [API versioning](https://stripe.com/blog/api-versioning)
- Microsoft — [RESTful web API design guidance](https://learn.microsoft.com/en-us/azure/architecture/best-practices/api-design)
- Use The Index, Luke — [Paging through results (keyset)](https://use-the-index-luke.com/no-offset)
- [System Design Primer — RPC and REST](https://github.com/donnemartin/system-design-primer#remote-procedure-call-rpc)
- Related: [HTTP/TCP/UDP](03-http-tcp-udp.md) · [Real-time](05-realtime-communication.md) · [API gateway](../04-load-balancing-and-app-layer/05-api-gateway.md) · [Idempotent operations](../07-asynchronism/04-idempotent-operations.md) · [Microservices](../04-load-balancing-and-app-layer/04-microservices-and-service-discovery.md)
