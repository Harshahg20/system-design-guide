# Design a Code Deployment System (CI/CD)

> **Difficulty:** Hard · **Frequently reported at / Likely at:** Google (Blaze/Borg/Spinnaker-like), Meta (Sandcastle/Tupperware), Netflix (Spinnaker), Uber, Amazon (Apollo/Pipelines), Algoexpert "Design a Code Deployment System", GitHub/GitLab/CircleCI-style platform interviews · **Time budget:** 45 min
> **Roadmap topics exercised:** [Message queues & task queues](../07-asynchronism/02-task-queues-and-background-jobs.md), [Health monitoring](../09-monitoring/01-health-availability-performance-monitoring.md), [Resiliency patterns](../11-reliability-resiliency-security/02-resiliency-patterns.md), [High availability patterns](../11-reliability-resiliency-security/01-high-availability-patterns.md), [Load balancers](../04-load-balancing-and-app-layer/01-load-balancers.md), [Cloud design patterns](../10-cloud-design-patterns/01-design-and-implementation-patterns.md), [Object storage](./33-object-storage-s3.md)

---

## 1. Problem statement & clarifying questions

Design a platform that takes source code commits, **builds** and **tests** them (CI), stores the resulting **artifacts**, and **deploys** them safely to thousands of servers across regions (CD) — with fast feedback, strong safety (canary, rollback), and good developer experience. Think GitHub Actions + Artifactory + Spinnaker/Argo CD, or Google's internal Blaze + Rapid, Meta's build/deploy stack.

| Area | Question | Assumption |
|---|---|---|
| Scope | CI only, CD only, or both? | Both: build → test → artifact → deploy → verify → rollback. |
| Scale | Developers, commits, deploys? | 5 000 engineers, 50 k commits/day (monorepo-ish), 100 k CI builds/day (incl. PR runs), 5 000 production deploys/day over 2 000 services. |
| Fleet | Number of target machines/pods? | 200 k hosts/containers across 10 regions. |
| Languages | Polyglot? | Yes: build via containerised sandboxes; hermetic builds (Bazel-like) optional. |
| Latency | Build/test feedback? | PR checks < 10 min p50; deploy to production < 30–60 min per service including canary. |
| Safety | Zero-downtime? Automatic rollback? | Yes: canary → progressive rollout, health-gated, auto-rollback < 5 min. |
| Artifacts | Binary format? | Container images (OCI) + packages/tarballs; immutable, content-addressed. |
| Config | Config/secrets deploys? | Config changes treated like code (versioned, gradually rolled out). Secrets in vault. |
| Multi-tenant | Many teams? | Yes: RBAC, quotas, per-team pipelines. |
| Compliance | Audit, approvals? | Yes: signed artifacts, change records, approvals for prod. |

## 2. Requirements

**Functional**
1. **Source integration:** webhooks from Git (push/PR/tag); status checks back on PRs.
2. **Pipeline definition** as code (YAML/DSL): stages, steps, dependencies, matrices, triggers, approvals.
3. **Build & test execution** on elastic worker pools: isolated, reproducible, cached, parallel/sharded tests.
4. **Artifact management:** versioned immutable artifacts + metadata (SBOM, provenance, signature), registry/storage with promotion between environments.
5. **Deployment orchestration:** environments (dev → staging → prod), strategies (rolling, blue-green, canary), regional waves, approvals, schedules/freezes.
6. **Verification & rollback:** health checks, automated canary analysis, one-click and automatic rollback.
7. **Feature flags** and config rollout, decoupled from deploy.
8. **Visibility:** pipeline status, logs, deployment history, audit, notifications.

**Non-functional**
| Property | Target |
|---|---|
| CI feedback | p50 < 10 min, p95 < 25 min; queue wait < 1 min |
| Deployment safety | Bad deploy detected & rolled back automatically within minutes; blast radius limited (≤ 1–5 % first) |
| Availability | Control plane 99.9 %+, **rollback path 99.99 %** (must work when everything else is broken) |
| Scalability | Burst to 10× builds at peak hours; thousands of concurrent deploy targets |
| Reproducibility | Same commit → same artifact digest (hermetic/pinned) |
| Security | Least privilege, signed artifacts, secrets never in logs, supply-chain integrity (SLSA) |
| Durability | Artifacts retained N versions/days; deploy history permanent |
| Consistency | Deploy state machine strongly consistent (single source of truth per deployment) |

## 3. Capacity estimation

**Builds & tests**
- 100 k CI runs/day ÷ 86 400 = 1.2/s average; **business-hours peak ×5–8 ≈ 8–10 runs/s**; each run lasts ~8 min of wall time and uses an average of 8 vCPUs (parallel build/test shards).
- Concurrent runs at peak = arrival × duration = 10/s × 480 s ≈ **4 800 concurrent runs** (Little's law) × 8 vCPU = **~38 000 vCPUs** at peak (spiky; autoscale from spot/preemptible: average ~1/3 → 13 k vCPUs). Cost at ~$0.03/vCPU-hour spot ≈ 13 k × 24 × 0.03 ≈ $9.4 k/day.
- Build cache hit rate matters: remote cache with 80 % hit rate cuts CPU 3–5×.

**Artifacts**
- Image size: avg 300 MB layered; 5 000 deploys/day + 100 k CI builds producing artifacts (most images only for main branch/PRs; assume 30 k artifacts/day stored) × 300 MB = 9 TB/day *naive*; layer dedup (content-addressed) typically 5–10× → **~1–2 TB/day** → ~500 TB/yr with retention policy (keep last N versions + releases; GC old PR builds after 14 days → steady state ~50–100 TB).
- Registry reads: each deploy to N hosts pulls images: 5 000 deploys/day × avg 40 hosts = 200 k pulls × 300 MB = 60 TB/day = 5.5 Gbit/s average, but bursts with a rollout to 200 k hosts: 200 k × 300 MB = **60 TB in 10 minutes = 800 Gbit/s** → needs **P2P distribution (Kraken/Dragonfly), regional registry mirrors, layer caching, and delta layers**; naive single registry would melt.

**Deploy orchestration**
- 5 000 deploys/day = 0.06/s → trivial for the control plane; but each deploy touches up to 10 k instances with health polling: 10 k × (probe every 10 s) = 1 k events/s per large deploy; with 100 concurrent deploys, 100 k events/s → needs event-driven/async design and agent push-based reporting (agents report status; controllers don't poll each host).
- State: deployment records 5 000/day × 10 KB = 50 MB/day — tiny.
- Logs: CI logs 100 k runs × 5 MB = 500 GB/day → object storage + search index with 30-day hot retention.

**Control plane queues**
- Job queue: ~10 jobs/s average per runs × ~20 jobs per pipeline = 200 jobs/s peak, 20 k queued at burst; scheduling latency target < 2 s → partitioned queues by pool/priority.

**Network:** artifact upload from builders: 30 k × 300 MB (pre-dedup) = 9 TB/day = 830 Mbit/s average; fine.

## 4. API design

```http
# --- Pipelines / CI ---
POST /v1/webhooks/git                                   # from GitHub/GitLab: push, pull_request, tag (HMAC-verified)
POST /v1/pipelines/{pipeline_id}/runs                   { "ref":"refs/heads/main","sha":"a1b2c3","params":{"env":"staging"} }   -> 202 {"run_id":"r_9f"}
GET  /v1/runs/{run_id}                                  -> { "status":"RUNNING","stages":[{"name":"build","status":"SUCCESS","jobs":[...]}, ...], "artifacts":[...] }
GET  /v1/runs/{run_id}/jobs/{job_id}/logs?follow=true   (SSE/WebSocket streaming; chunked from object store after completion)
POST /v1/runs/{run_id}:cancel | :retry

# --- Artifacts ---
PUT  /v2/{repo}/blobs/uploads/...                       # OCI Distribution API (docker push/pull) ; content-addressed by digest sha256:...
GET  /v1/artifacts/{name}/versions?tag=...              -> [{ "version":"1.42.3","digest":"sha256:...","sbom":"...","signature":"cosign:...","built_from":"a1b2c3" }]
POST /v1/artifacts/{digest}:promote                     { "to":"prod-candidate" }

# --- Deployments (CD) ---
POST /v1/deployments
{ "service":"checkout","artifact_digest":"sha256:ab12...","environment":"prod",
  "strategy":{"type":"canary","steps":[{"percent":1,"hold":"10m"},{"percent":10,"hold":"15m"},{"percent":50,"hold":"15m"},{"percent":100}],
              "analysis":{"metrics":["error_rate","p99_latency","cpu"],"thresholds":{"error_rate":"<= baseline*1.1"}},
              "regions":["us-east-1","eu-west-1","ap-south-1"],"waves":"serial","bake_time":"30m"},
  "rollback":{"auto":true}, "requires_approval":true }
-> 202 { "deployment_id":"d_551","status":"PENDING_APPROVAL" }
GET  /v1/deployments/{id}            -> { "status":"IN_PROGRESS","current_step":"canary-10%","regions":[...],"health":{...} }
POST /v1/deployments/{id}:approve | :pause | :resume | :abort | :rollback        # rollback → redeploy previous known-good digest
GET  /v1/services/{svc}/versions     -> currently deployed per env/region + history

# --- Feature flags ---
PUT  /v1/flags/{key}                 { "env":"prod","rules":[{"if":"user.pct < 5","then":true}],"default":false }
GET  /v1/flags/snapshot?env=prod&etag=...   -> client SDKs poll/stream (SSE) for changes
```
- **Idempotency:** `POST /deployments` with `Idempotency-Key` or natural key `(service, digest, environment, strategy_version)`. Controllers are **level-triggered/reconciling** (desired vs actual state) so repeated calls and retries are safe.
- **Auth:** SSO/OIDC for humans, short-lived workload identity (OIDC tokens) for pipelines to cloud, RBAC per team/service/environment, approvals audit-logged; webhook HMAC signatures.

## 5. Data model

| Entity | Store | Notes |
|---|---|---|
| Repo/pipeline definitions | Git (in repo) + parsed copy in DB | Pipeline as code; versioned with source |
| **Run / Stage / Job** | Relational (Postgres/MySQL), partition by `run_id`/time | State machine: QUEUED → RUNNING → SUCCESS/FAILED/CANCELLED; DAG edges (needs) |
| Job queue | Kafka/SQS/Redis streams or DB-backed queue (`SELECT … FOR UPDATE SKIP LOCKED`) per pool/priority | At-least-once; idempotent job claims with leases |
| **Artifact metadata** | Relational + object store for blobs | digest, size, built_from sha, SBOM, signatures, retention |
| **Artifact blobs** | Object storage (S3-like) behind OCI registry; layers by sha256 | Content-addressed, immutable, dedupe |
| Build cache (CAS + action cache) | Remote cache (object store + Redis index) | key = hash(inputs, toolchain, command) |
| Deployment & rollout state | Strongly consistent store (Postgres / etcd) | Single writer per deployment (lease); event-sourced history |
| Service catalog / inventory | DB/CMDB: service → hosts/regions/clusters/owners | Targets resolved via service discovery |
| Host/agent status | Time-series/in-memory + DB summary | Agents heartbeat; version, health |
| Feature flags | KV (Redis/DynamoDB) + CDN-distributed snapshots | Evaluated client-side/ in-process with local cache; audit log |
| Logs | Object storage (chunks) + search index (OpenSearch/Loki) | TTL by tier |
| Audit trail | Append-only (WORM) store | Who approved/deployed what, when |

```sql
deployment(deployment_id PK, service_id, artifact_digest, environment, strategy JSONB, status, created_by, approved_by, created_at, started_at, finished_at, previous_digest)
deployment_step(deployment_id, step_no, region, percent, status, started_at, finished_at, analysis_result JSONB, PRIMARY KEY(deployment_id, step_no, region))
target_instance(deployment_id, instance_id, status, old_version, new_version, health, updated_at)   -- partition by deployment
artifact(digest PK, name, version, size, built_from_sha, built_by_run_id, signature, sbom_ref, created_at, retention_class)
run(run_id PK, pipeline_id, repo, sha, trigger, status, queued_at, started_at, finished_at)
job(job_id PK, run_id, stage, needs[], pool, image, steps, status, attempt, lease_expires_at, worker_id, cache_hits)
```

## 6. High-level architecture

```mermaid
flowchart TB
    DEV["Developer"] -->|"git push / PR"| GIT["Source control (Git)"]
    GIT -->|"webhook"| TRG["Trigger service"]
    TRG --> ORCH["Pipeline orchestrator (DAG engine)"]
    ORCH --> Q[("Job queues: per pool / priority")]
    Q --> SCH["Scheduler / autoscaler"]
    SCH --> W1["Ephemeral build workers (containers / microVMs)"]
    SCH --> W2["Test workers (sharded)"]
    W1 <--> RC[("Remote build cache (CAS)")]
    W1 --> REG["Artifact registry (OCI) + metadata DB"]
    REG --> OBJ[("Object storage")]
    W2 --> RES[("Test results + logs store")]
    ORCH --> DB[("Run / pipeline DB")]
    REG --> SIGN["Signing + SBOM + vuln scan + policy"]
    ORCH --> DEPL["Deployment orchestrator (controller, state machine)"]
    SIGN --> DEPL
    DEPL --> APPR["Approvals / change management / freeze calendar"]
    DEPL --> INV[("Service catalog + inventory")]
    DEPL --> AG["Deploy agents on hosts / K8s controllers (Argo CD / Flux style)"]
    AG --> MIRROR["Regional registry mirrors + P2P distribution"]
    REG --> MIRROR
    AG --> APP["Running service instances"]
    DEPL --> LB["Traffic management: LB / service mesh weights"]
    APP --> MON["Monitoring / metrics / canary analysis"]
    MON --> DEPL
    DEPL -->|"auto-rollback"| AG
    FF["Feature flag service"] --> APP
    DEPL --> NOTIF["Notifications: Slack, PagerDuty, status checks"]
    DEPL --> AUD[("Audit log")]
```

### 6.1 CI flow
1. Webhook triggers pipeline for commit/PR; orchestrator parses definition, builds the **DAG** (stages, parallel jobs, matrix).
2. Jobs queued by pool/priority; **scheduler** assigns each job to an ephemeral worker (fresh container/microVM, e.g. Firecracker) with leases/heartbeats; autoscaler adds nodes based on queue depth.
3. Worker checks out source at exact SHA, restores caches, builds hermetically (**remote cache** keyed by input hash), runs unit tests (sharded across workers using historical timings), lint/security scans.
4. On success on `main`: builds immutable **artifact** (image digest), pushes to registry; signs (cosign/Sigstore), attaches SBOM + provenance (SLSA), vulnerability scan gate.
5. Status posted to PR; merge queue (serialised/batched merges) keeps `main` green.

### 6.2 CD flow
1. Merge to main → artifact promoted to *staging* → deploy → integration/smoke tests → eligible for prod ("**build once, deploy many**": the *same digest* moves through environments; only config changes).
2. **Deployment orchestrator** creates a deployment; checks policy (approvals, freeze calendar, error-budget, dependency order); resolves target set from inventory.
3. Executes the strategy **region by region** (waves) and **step by step** (canary → 10 % → 50 % → 100 %); at each step: apply change via agents/controllers, wait for health (readiness probes), **bake**, run **automated canary analysis** comparing canary vs baseline metrics; proceed or **roll back**.
4. Post-deploy: marks version as current; keeps previous artifact warm for fast rollback; emits events (audit, notifications).

## 7. Deep dives

### 7.1 Build system: dependency graph, caching, hermeticity, test sharding

**Build graph.** A monorepo with millions of files can't rebuild everything per commit. Model the build as a **DAG of actions** (inputs → command → outputs), where each target declares dependencies (Bazel/Buck/Pants). Given a commit's changed files, compute **affected targets** by reverse-dependency traversal; only build/test those (and their dependents). Pipeline-level DAG: `lint ∥ unit tests ∥ build → integration → package → publish`, parallelised wherever edges allow ([DAG scheduling](../07-asynchronism/02-task-queues-and-background-jobs.md)).

**Content-addressed remote cache.** Action key = hash(command + input file digests + toolchain/env digest). If a cache entry exists, download outputs instead of executing — often 80–95 % hit rates for incremental commits. Two stores: **CAS** (blobs by digest) + **action cache** (action key → output digests). Requires **hermetic builds** (no network, pinned toolchains, no timestamps/randomness) so identical inputs yield identical outputs → also gives **reproducible builds** (verify by two independent builders producing the same digest — SLSA level 3/4 goal).

**Remote execution.** Farm actions out to a large worker pool (REAPI — Remote Execution API) so a laptop/CI node orchestrates 10 000-way parallelism.

**Test strategy at scale:** test sharding by historical duration (bin-packing), selective test execution (impact analysis from coverage maps), flaky-test quarantine + auto-retry-once with flaky reporting, test-result caching (skip if inputs unchanged), tiering (fast pre-merge, slow post-merge/nightly). **Merge queue**: serialise or batch-test PRs against latest main to avoid "semantic merge conflicts" breaking main ([monorepo practices](https://trunkbaseddevelopment.com/)).

**Worker isolation & security:** untrusted PR code → ephemeral sandbox (gVisor/Firecracker), no secrets for forks, network egress controls, short-lived OIDC credentials (no long-lived keys), resource limits, cleaning between jobs (no cross-tenant leakage).

**Scheduling/autoscaling:** multi-queue priority (release builds > main > PR > nightly); fair-share per team (quotas); bin-packing jobs on workers; warm pools to hide boot time; spot/preemptible with retries (jobs idempotent, checkpoint outputs to cache); scale on queue depth × estimated duration. **Job leases:** a job claimed with `lease_expires_at`; worker heartbeats extend it; on expiry the job is requeued (at-least-once) — outputs must be idempotent/atomically published by digest ([idempotency](../07-asynchronism/04-idempotent-operations.md)).

### 7.2 Artifact store & distribution

- **Immutable, content-addressed** artifacts: `name@sha256:…`. Tags (`v1.42.3`, `prod`) are mutable pointers; **deploy by digest**, never by mutable tag (`latest`) — otherwise two hosts may pull different bits.
- **Storage:** registry service with metadata DB and layers in object storage ([S3 design](./33-object-storage-s3.md)); upload chunked/resumable; layer dedup via digest; cross-repo blob mounts.
- **Supply chain:** sign artifacts (Sigstore/cosign), attest provenance (what source/builder produced it — SLSA/in-toto), SBOM, vulnerability scanning, admission policy ("only signed images from our CI may run").
- **Promotion** between environments = metadata/tag change (no rebuild): `dev → staging → prod`. Retention: keep last N versions per service + anything deployed in last 90 days; GC the rest (mark-and-sweep with safety window).
- **Distribution at fleet scale** (the "thundering herd" of pulling a 300 MB image to 200 k hosts): 
  - **Regional pull-through mirrors/caches** (one per region/AZ) so cross-region traffic happens once.
  - **P2P distribution** (Uber Kraken, Dragonfly, BitTorrent-like): hosts share layers with peers within the rack/AZ; origin sees ~1 copy per cluster; deploy of 200 k hosts completes in minutes instead of hours.
  - **Lazy loading / image streaming** (eStargz/SOCI, Nydus): start the container before the full image is pulled.
  - **Pre-pull / pre-warm** images on target nodes before cutover; small images via multi-stage builds; layer ordering so rarely-changing layers (OS, deps) cache.
  - For binaries/packages (non-container): push to regional object storage + CDN; agents verify signatures/checksums.

### 7.3 Deployment strategies: rolling, blue-green, canary, and traffic control

| Strategy | How | Rollback speed | Resource cost | Risk/blast radius | Best for |
|---|---|---|---|---|---|
| **Recreate** | Stop old, start new | Slow (redeploy) | 1× | 100 % downtime during switch | Dev envs, singletons |
| **Rolling** | Replace instances in batches (maxUnavailable / maxSurge); LB drains each | Medium (roll forward/back batch by batch) | 1×–1.25× | Mixed versions during rollout; bad version reaches progressively more users unless gated | Default for stateless services |
| **Blue-green** | Stand up full new environment (green) next to old (blue); run checks; flip router/LB/DNS atomically; keep blue for fallback | **Instant** (flip back) | **2×** during cutover | All-at-once cutover (but pre-verified); DB schema must be compatible with both | Critical services, big-bang changes, when 2× capacity is affordable |
| **Canary** | Send small % of traffic (1 %) to new version, compare metrics vs baseline, ramp if healthy | Fast (set canary to 0) | 1×+ small | **Smallest blast radius**; needs good metrics & enough traffic | User-facing services at scale |
| **Shadow / dark launch** | Mirror production traffic to new version, discard responses | n/a | extra capacity | Zero user impact; tests perf & correctness | Major rewrites, migrations |
| **Feature-flag release** | Code deployed dark; behaviour enabled per user % later | Instant (flip flag) | 1× | Per-feature | Decouple deploy from release |
| **A/B / progressive delivery** | Targeted cohorts, experiments | Instant | 1× | Measured | Product experiments |

**Mechanics for safe rollouts**
- **Traffic shifting** by the LB/service mesh weights (Envoy/Istio/ALB weighted target groups) or by instance count (K8s ReplicaSets, Argo Rollouts) — see [load balancers](../04-load-balancing-and-app-layer/01-load-balancers.md) and [service discovery & mesh](../04-load-balancing-and-app-layer/04-microservices-and-service-discovery.md).
- **Connection draining / graceful shutdown** per instance; readiness probes gate traffic; **slow start** warm-up.
- **Waves:** ordering by risk — canary cluster → one AZ → one region → other regions (stagger over hours, follow-the-sun avoiding peak) → global. "**One region at a time**" prevents a global outage from a single bad push.
- **Bake time** between waves lets slow-burning bugs (memory leaks, cache issues) surface.
- **Automated canary analysis (ACA)** (Kayenta/Spinnaker, Flagger, Argo Rollouts analysis): compare canary vs *baseline* (fresh instances of the *old* version, to avoid skew from long-lived instances) over metrics (5xx rate, latency p50/p99, saturation, business KPIs like checkout conversions) using statistical tests (Mann–Whitney U) → pass/fail/inconclusive; fail ⇒ automatic rollback.
- **Database/schema changes** are the real rollback killer → **expand/contract (parallel change)**: (1) expand schema backward-compatibly (add nullable column, dual-write), (2) deploy code that reads/writes both, (3) migrate data, (4) switch reads, (5) contract (drop old) in a later release. Never ship code and breaking schema together; code N and N−1 must both work with the schema ([evolutionary DB patterns](../05-databases/05-federation-and-denormalization.md)).
- **Version skew:** during rolling/canary, old and new versions coexist → API/RPC contracts must be backward/forward compatible; **deploy order** across services (consumers vs producers) managed via compatibility rules and contract tests.
- **Immutable infrastructure:** replace instances (new AMI/image) rather than mutating in place → no config drift; **GitOps** (Argo CD/Flux): desired state in Git, controllers reconcile clusters to it — deployment = merge a commit; rollback = revert a commit.

### 7.4 Rollbacks, verification, and failure handling

**Rollback fundamentals**
- Rollback = **redeploy the previous known-good artifact digest** with the same engine and strategy (but "fast path": skip approvals/analysis, parallelise, pre-pulled image already on hosts, keep N−1 warm). Track `previous_digest` and "last known good" explicitly. Must be tested regularly (game days) — an untested rollback is a hope.
- **Roll forward vs roll back:** rollback is default for unknown failures; roll forward (hotfix) when the schema/data has moved on or the bug is small and the fix is ready. Decision criteria and runbooks.
- **Automatic rollback triggers:** canary analysis fails; health check failures above threshold (e.g. > 5 % unhealthy in a batch); SLO burn-rate alert fires during bake window ([burn-rate alerts](./26-metrics-logging-monitoring-system.md)); crash loop detection; manual abort button.
- **Rollback of what?** Code (artifact), config, feature flags, and (rarely) data. Config & flags must be versioned and independently revertible; "kill switch" flags are the fastest rollback (seconds) for risky features.
- **What can't be rolled back:** irreversible migrations, emitted external side-effects (emails sent, payments) → design for compensating actions, [saga](../12-distributed-systems-advanced/02-distributed-transactions-saga-2pc.md).

**Deployment controller design (reliability of the deployer itself)**
- **State machine + reconciliation loop:** controller stores desired state (`deployment d_551 → digest X, step 3/4`), repeatedly compares with observed state (instances running X, healthy) and takes the next idempotent action. Crash-safe: after restart, resume from the persisted state.
- **Single owner per deployment:** lease/leader election per deployment id (DB row lock/etcd lease) to prevent two controllers acting concurrently; fencing tokens on agent commands ([distributed locks](../12-distributed-systems-advanced/05-distributed-locking-and-id-generation.md)).
- **Agent protocol:** pull-based agents (long-poll/stream "what version should I run?") scale better than push-to-10 k-hosts and work through NAT/firewalls; push-based (SSH/API) simpler for small fleets. Agents report status asynchronously (events), controller aggregates; use **heartbeats** and timeouts to mark hosts "unknown".
- **Partial failures:** some hosts unreachable → policy: continue if ≥ X % healthy; mark stragglers "pending convergence"; never block the world on one dead host; **max concurrent unavailable** per service (respect PodDisruptionBudgets/capacity).
- **Concurrency control:** one active deployment per service/environment (queue or supersede others); global limits (max N concurrent deployments per region) to keep a **capacity floor**; deployment freeze windows (holidays, incidents) via policy engine.
- **Dependency ordering:** service graph; deploy providers before consumers for additive changes; avoid circular deploys.
- **Resilience of the deployer:** the control plane may be down when you need rollback → keep a **break-glass path** (CLI that talks directly to agents/clusters with cached artifacts), have the deploy system itself deployed via a *separate, simpler* mechanism, and avoid dependency cycles ("who deploys the deployer").

### 7.5 Feature flags and config rollout (decouple deploy from release)
- **Deploy = ship bits; Release = expose behaviour.** Wrap new code in flags; deploy dark; enable gradually (1 % → 100 %) by user/tenant/region; instantly disable on problems (kill switch) without redeploy.
- **Flag service design:** control plane (UI/API, audit, approvals) → compiled rules snapshot pushed to **CDN/edge + streaming (SSE)** → SDK in each service evaluates locally from an in-memory ruleset (no network on hot path; sub-µs evaluation; deterministic bucketing by `hash(flag_key + user_id) % 100`). Poll/stream updates within seconds; fallback to last-known/default if the flag service is down ("fail static"). 
- **Flag hygiene:** types (release, experiment, ops, permission); owners and expiry dates; remove stale flags (tech debt); test both paths; avoid flag-dependency spaghetti.
- **Config as code:** same pipeline: validate (schema), review, canary config rollouts per region/percent, **config version pinned and observable**, automatic rollback on health regression. Many major outages are bad config pushes — treat with equal rigor to code ([external config store pattern](../10-cloud-design-patterns/01-design-and-implementation-patterns.md)).
- **Secrets:** fetched at runtime from a vault/KMS with short TTL leases, not baked into artifacts or logs; rotation without redeploy.

## 8. Scaling, bottlenecks & failure modes

| Problem | Impact | Mitigation |
|---|---|---|
| **Queue backlog at peak** (Monday 10 am) | Slow CI feedback | Autoscale workers on queue depth, warm pools, spot with fallback to on-demand, priority lanes, shard/limit per team |
| **Flaky tests** | Retries, lost trust, blocked merges | Quarantine, flaky-rate dashboards, auto-retry once, ownership bots |
| **Cache poisoning / non-hermetic builds** | Wrong artifacts | Hermetic actions, cache keyed by full inputs, signed cache entries, isolated trust per branch (PR caches write-isolated) |
| **Registry meltdown on big rollout** | Slow/failed deploys | Mirrors, P2P, pre-pull, staggered waves, lazy loading |
| **Bad deploy reaches prod** | Outage | Canary + ACA, SLO gating, small blast radius, auto-rollback, kill-switch flags |
| **Rollback fails** (old version incompatible with new schema/data) | Extended outage | Expand/contract migrations, backward-compatible data, rehearse rollbacks |
| **Deployer crash mid-rollout** | Half-deployed fleet | Persisted state machine, idempotent steps, resume on restart; mixed-version compatibility |
| **Deployer down during incident** | Can't roll back | Break-glass tooling, separate control plane, HA across AZs, cached artifacts on hosts |
| **Config/flag push bug** | Global incident | Staged config rollout, validation, last-known-good, fail-static SDKs |
| **Host unreachable/stragglers** | Deployment hangs | Timeouts, % thresholds, mark & proceed, reconcile later |
| **Secrets leakage in logs/forks** | Security breach | Masking, no secrets on fork PRs, OIDC short-lived creds, secret scanning |
| **Supply-chain attack** (malicious dependency/compromised builder) | Compromised prod | Pinned deps + lockfiles, provenance/SLSA, signature verification at admission, isolated builders |
| **Thundering herd on deploy start** (all hosts restart simultaneously) | Capacity drop, cold caches | Batch size limits, jittered start, surge capacity, readiness gating, connection draining |
| **Region-wide deploy at once** | Correlated failure | Wave ordering, one region at a time, bake time, regional approvals |
| **Resource exhaustion on workers** | Failed builds | cgroups limits, disk cleanup, per-job quotas, ephemeral workers |
| **Orchestrator DB hot spots** | Slow control plane | Partition by tenant/time, archive finished runs, event-sourced append logs |

**At 10×:** 1 M CI runs/day, 50 k deploys/day → shard orchestrator by tenant/pipeline, independent regional control planes (cells), remote execution at scale, aggressive caching/affected-target analysis, and P2P image distribution; humans can't watch deployments — automation (ACA, auto-rollback) is mandatory.

## 9. Trade-offs & alternatives

| Decision | Choice | Alternative | Rationale |
|---|---|---|---|
| Strategy default | Canary w/ progressive waves | Blue-green / rolling | Smallest blast radius; blue-green when instant flip & 2× capacity are fine; rolling for simple stateless apps |
| Deploy model | Pull-based agents/GitOps reconcile | Push via SSH/API | Scale, resilience, drift correction; push is simpler for tiny fleets |
| Build | Hermetic DAG + remote cache | Per-job full builds | 3–10× less compute, faster feedback |
| Workers | Ephemeral sandboxed pools (spot) | Long-lived static agents (Jenkins) | Isolation, elasticity, security |
| Artifact addressing | Immutable digests; promote not rebuild | Rebuild per env | "Build once" avoids env-specific drift |
| Rollback | Redeploy previous digest (+ flags) | DB restore / in-place patch | Fast & safe if schema is backward compatible |
| Schema changes | Expand/contract | Big-bang migration with code | Allows rollback, zero-downtime |
| Release control | Feature flags | Branch-based release trains | Decouples deploy/release; needs flag hygiene |
| Control plane | Cell-based, regional | Single global controller | Blast-radius isolation, latency |
| Verification | Automated metric analysis | Manual watching | Humans don't scale and are slow at 3 a.m. |
| Build vs buy | Managed (GitHub Actions, Buildkite, Argo CD, Spinnaker, Harness) | Build own | Own platform only at Google/Meta scale or special needs |

## 10. Follow-up questions (with answers)

1. **Blue-green vs canary vs rolling?** Rolling = replace in batches (cheap, mixed versions); blue-green = parallel full env, atomic flip, instant rollback, 2× cost; canary = tiny traffic slice with metric comparison, best blast-radius control. Combine: canary first, then rolling for the rest, blue-green for stateful/critical cutovers.
2. **How do you roll back safely?** Redeploy previous digest via the same path with fast-path settings; ensure backward-compatible schema/data (expand/contract); flags and config revert independently; rollbacks rehearsed; break-glass if control plane is down.
3. **How do you detect a bad canary automatically?** Compare canary vs baseline (not vs whole fleet) on error rate, latency percentiles, saturation, and business metrics using statistical tests over a bake window; fail ⇒ auto-rollback; use multiple metrics to avoid single-metric false positives and a minimum traffic threshold.
4. **How do you make builds fast?** Affected-target analysis, hermetic actions with remote cache, remote execution, test sharding by history, incremental/ layered Docker builds, warm worker pools, avoiding network fetches (dependency proxies).
5. **How do you deploy to 100 k hosts without overloading the registry?** Regional mirrors + P2P distribution + pre-pulling + lazy image loading + wave-based rollout with batch size limits.
6. **How do you ensure the same artifact runs in staging and prod?** Build once, identify by content digest, sign and verify; environments differ only by config (separately versioned). Deploy by digest not tag.
7. **How do you handle DB migrations in continuous deployment?** Expand/contract: add backward-compatible schema → deploy code supporting both → backfill → switch → remove old later; migrations run as a separate, idempotent, reviewed step with locks/timeouts; never couple breaking schema + code.
8. **Where do feature flags fit?** They decouple deployment from release: ship code dark, enable gradually, kill-switch instantly; SDK evaluates locally from cached rules; flags have owners/expiry and are removed after rollout.
9. **What if the deployment system itself fails mid-rollout?** State machine persisted in a strongly consistent store; reconciliation loop resumes idempotently; leader/lease per deployment; instances remain on whichever version they have (versions must interoperate); manual abort/rollback available through break-glass.
10. **How do you prevent two deployments to the same service from conflicting?** Per-service deployment lock/queue, "superseding" policy, optimistic concurrency on desired-state version, and fencing tokens in agent commands.
11. **How would you secure the pipeline?** Sandboxed ephemeral builders, no secrets for untrusted PRs, short-lived OIDC credentials, least-privilege deploy roles, signed artifacts + provenance + admission control, dependency pinning/scanning, audit logs, approvals for prod, protected branches.
12. **How do you handle a monorepo with thousands of services?** Build graph with affected-target computation; service ownership map to decide which deployments to trigger; per-service pipelines generated from metadata; merge queue; shared remote cache; staged "train" for shared libs (library changes trigger rebuild/redeploy of dependents with canaries).
13. **How do you pick the batch size / pace of a rolling update?** Based on capacity headroom (maxUnavailable ≤ spare capacity), health-check latency, error budget, and blast radius (e.g. 1 → 5 → 25 → 100 %); smaller early steps, longer bakes for risky services; geometric progression.
14. **How would you measure the platform?** DORA metrics (lead time, deploy frequency, change failure rate, MTTR), CI queue time & success rate, cache hit rate, flaky-test rate, rollback frequency/time-to-rollback, % deployments auto-gated.

## 11. Level calibration

| Level | Expectations |
|---|---|
| **Mid** | Webhook → build → test → artifact → deploy to servers; queue + workers; store artifacts in blob storage; rolling deploy with health checks; mention rollback by redeploying the previous version; basic scale math. |
| **Senior** | DAG-based pipelines, hermetic builds + remote caching, sharded tests, immutable digest-addressed artifacts and promotion; canary/blue-green/rolling trade-offs; controller state machine with idempotency and leases; registry scaling via mirrors/P2P; schema expand/contract; automated canary analysis & rollback; flags; capacity numbers via Little's law. |
| **Staff** | Platform strategy: cellular control planes, break-glass rollback path & deployer-bootstrap problem, supply-chain security (SLSA, signing, admission policy), org-wide safety policies (waves, freezes, error budgets), DORA metrics and developer productivity, cost optimisation (spot, caching, affected-only testing), handling version skew & contract testing across hundreds of services, config/flag rollout as first-class citizens, incident-driven design (blast radius, regional isolation). |

## 12. Pitfalls / red flags

- 🔴 Deploying mutable tags (`latest`) or rebuilding per environment.
- 🔴 All-at-once, all-regions deploys with no canary or bake time.
- 🔴 No automatic rollback; rollback path untested or dependent on the thing that's broken.
- 🔴 Coupling breaking DB migrations with code deploys (rollback impossible).
- 🔴 Builds that aren't hermetic/cached; running every test on every change in a monorepo.
- 🔴 Long-lived shared build agents with persistent state and secrets; secrets exposed to PRs from forks.
- 🔴 Polling every host from a central server instead of agent-reported state; blocking on stragglers.
- 🔴 Single registry serving a 200 k-host rollout; no mirrors/P2P.
- 🔴 Ignoring version skew during partial rollouts.
- ⚠️ Feature flags with no ownership/expiry; flag service as a hard runtime dependency (no fail-static).
- ⚠️ Treating config/flag changes as less risky than code.

## 13. Roadmap concepts used (cross-links) & sources

**In this repo**
- [Task queues & background jobs](../07-asynchronism/02-task-queues-and-background-jobs.md) · [Message queues](../07-asynchronism/01-message-queues.md) · [Idempotent operations](../07-asynchronism/04-idempotent-operations.md) · [Back pressure](../07-asynchronism/03-back-pressure.md)
- [Load balancers](../04-load-balancing-and-app-layer/01-load-balancers.md) · [Horizontal scaling & autoscaling](../04-load-balancing-and-app-layer/03-horizontal-scaling.md) · [Service discovery & mesh](../04-load-balancing-and-app-layer/04-microservices-and-service-discovery.md) · [API gateway](../04-load-balancing-and-app-layer/05-api-gateway.md)
- [Health, availability & performance monitoring](../09-monitoring/01-health-availability-performance-monitoring.md) · [Instrumentation, visualization & alerts](../09-monitoring/03-instrumentation-visualization-alerts.md) · [Resiliency patterns](../11-reliability-resiliency-security/02-resiliency-patterns.md) · [High-availability patterns (deployment stamps, geodes)](../11-reliability-resiliency-security/01-high-availability-patterns.md) · [Security patterns](../11-reliability-resiliency-security/03-security-patterns.md)
- [Design & implementation patterns (sidecar, strangler fig, external config)](../10-cloud-design-patterns/01-design-and-implementation-patterns.md) · [Consensus (etcd/Raft)](../12-distributed-systems-advanced/01-consensus-paxos-raft.md) · [Distributed locks & fencing](../12-distributed-systems-advanced/05-distributed-locking-and-id-generation.md) · [Saga](../12-distributed-systems-advanced/02-distributed-transactions-saga-2pc.md)
- [Databases: federation/denormalization & schema evolution context](../05-databases/05-federation-and-denormalization.md) · [Replication](../05-databases/03-replication.md)
- Related cases: [Object storage](./33-object-storage-s3.md) · [Distributed job scheduler](./24-distributed-job-scheduler.md) · [Metrics & monitoring](./26-metrics-logging-monitoring-system.md) · [Load balancer](./31-load-balancer.md) · [CDN](./32-content-delivery-network.md) · [Distributed lock service](./25-distributed-lock-service.md) · [Rate limiter](./03-rate-limiter.md)
- LLD: [Job scheduler](../../LLD/06-lld-problems/36-job-scheduler.md) · [Task management system](../../LLD/06-lld-problems/07-task-management-system.md) · [Logging framework](../../LLD/06-lld-problems/05-logging-framework.md)

**External sources**
- Google SRE Book — [Release Engineering](https://sre.google/sre-book/release-engineering/) · SRE Workbook — [Canarying Releases](https://sre.google/workbook/canarying-releases/)
- Humble & Farley — *Continuous Delivery* · Martin Fowler — [BlueGreenDeployment](https://martinfowler.com/bliki/BlueGreenDeployment.html) · [CanaryRelease](https://martinfowler.com/bliki/CanaryRelease.html) · [FeatureToggle](https://martinfowler.com/articles/feature-toggles.html) · [ParallelChange (expand/contract)](https://martinfowler.com/bliki/ParallelChange.html)
- Netflix — [Spinnaker](https://spinnaker.io/docs/) and [Automated Canary Analysis (Kayenta)](https://netflixtechblog.com/automated-canary-analysis-at-netflix-with-kayenta-3260bc7acc69)
- Argo — [Argo CD](https://argo-cd.readthedocs.io/) · [Argo Rollouts](https://argo-rollouts.readthedocs.io/) · [Flux](https://fluxcd.io/)
- Bazel — [Remote caching](https://bazel.build/remote/caching) · [Remote Execution API](https://github.com/bazelbuild/remote-apis) · Google — [Software Engineering at Google, ch. 18 "Build Systems and Build Philosophy"](https://abseil.io/resources/swe-book/html/ch18.html)
- Uber — [Kraken: P2P Docker registry](https://github.com/uber/kraken) · Dragonfly — [d7y.io](https://d7y.io/)
- SLSA — [slsa.dev](https://slsa.dev/) · Sigstore — [sigstore.dev](https://www.sigstore.dev/) · DORA — [dora.dev](https://dora.dev/)
- Kubernetes — [Deployments (rolling update)](https://kubernetes.io/docs/concepts/workloads/controllers/deployment/)
- Facebook — [Rapid release at massive scale](https://engineering.fb.com/2017/08/31/web/rapid-release-at-massive-scale/)
- [system-design-primer](https://github.com/donnemartin/system-design-primer) · [ByteByteGo system-design-101](https://github.com/ByteByteGoHq/system-design-101) · AlgoExpert — "Design a Code Deployment System"
