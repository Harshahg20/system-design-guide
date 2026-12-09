# Availability in Numbers: Nines, Serial/Parallel Maths, SLA/SLO/SLI, RTO/RPO

> **Roadmap node(s):** Availability in Numbers · **Level:** Intermediate · **Read time:** ~35 min
> **Prerequisites:** [Availability Patterns](04-availability-patterns.md) · [Back-of-envelope estimation](../01-foundations/05-back-of-envelope-estimation.md)

## 1. TL;DR
- **Availability = uptime / (uptime + downtime)**, usually quoted in **"nines"**: 99.9% ("three nines") ≈ **8.76 h/yr**; 99.99% ≈ **52.6 min/yr**; 99.999% ≈ **5.26 min/yr**. Each extra nine = **10× less downtime** and typically **~10× more cost/effort**.
- **Serial (dependency chain): multiply** availabilities → the chain is *worse than its weakest link*. **Parallel (redundant): multiply the *failure* probabilities** → redundancy raises availability sharply (if failures are independent).
- `A = MTBF / (MTBF + MTTR)`. You can improve availability by **failing less (↑MTBF)** or **recovering faster (↓MTTR)** — at scale, cutting **MTTR** is usually the cheaper lever.
- **SLI** (what you measure) → **SLO** (internal target) → **SLA** (external contract with penalties). Use an **error budget** (1 − SLO) to balance reliability vs feature velocity; alert on **burn rate**.
- **RTO** (how long to recover) and **RPO** (how much data you can lose) drive replication and DR choices ([availability patterns](04-availability-patterns.md)).
- Your achievable availability is **capped by your dependencies** (cloud provider SLAs, third-party APIs) and by **correlated failures** (bad deploys, shared config), which the simple formulas ignore.

## 2. Why this matters in interviews
"What availability do you need?" is a requirement-gathering staple, and "how do you get to four nines?" is a classic follow-up. Interviewers want arithmetic fluency (nines → minutes), the ability to explain why a **chain of 10 microservices at 99.9% is only ~99.0%**, and an understanding of redundancy limits, SLOs/error budgets, and DR targets. Appears in [payments](../13-case-studies/20-payment-system.md), [notification system](../13-case-studies/09-notification-system.md), [load balancer](../13-case-studies/31-load-balancer.md), [metrics/monitoring](../13-case-studies/26-metrics-logging-monitoring-system.md), and every NFR section. Companion: [High-availability patterns](../11-reliability-resiliency-security/01-high-availability-patterns.md), [monitoring & SLOs](../09-monitoring/03-instrumentation-visualization-alerts.md).

## 3. Core concepts (from first principles)

### 3.1 Definitions

| Term | Meaning |
|---|---|
| **Availability (A)** | Proportion of time (or requests) the service is working/usable. `A = uptime / total time` |
| **Unavailability (U)** | `1 − A` = downtime fraction |
| **MTBF** | Mean Time Between Failures — average operating time between failures |
| **MTTR** | Mean Time To Recover/Repair — average time to restore service (detect + diagnose + fix + verify) |
| **MTTD / MTTA / MTTF** | Time to detect / acknowledge / (mean time to failure for non-repairable) |
| **Reliability** | Probability of failure-free operation over a period (correctness included) |
| **Durability** | Probability that stored data is not lost (S3: 99.999999999%) |
| **SLI** | Service Level *Indicator*: a measured quantity (e.g., % requests with HTTP < 500 and latency < 300 ms) |
| **SLO** | Service Level *Objective*: target for an SLI over a window (e.g., 99.9% over 30 days) |
| **SLA** | Service Level *Agreement*: contractual commitment with consequences (credits/penalties) |
| **Error budget** | `1 − SLO` — the allowed unreliability |
| **RTO** | Recovery Time Objective: max tolerable time to restore after a disaster |
| **RPO** | Recovery Point Objective: max tolerable data loss measured in time |

> **Analogy — a train service.** *SLI:* % of trains within 5 min of schedule. *SLO:* "98% on time each month" (internal goal). *SLA:* "refund if below 95%." *Error budget:* the 2% of trains you may run late before you must stop adding new timetable changes and fix punctuality. *RTO:* after a derailment, track reopened within 4 h. *RPO* (for bookings): no more than 1 min of bookings lost.

### 3.2 The nines table (memorise the bold ones)

Using 365 d/yr, 30 d/month: *downtime allowed* by availability.

| Availability | "Nines" | Per year | Per 30-day month | Per week | Per day |
|---|---|---|---|---|---|
| 90% | one nine | 36.5 days | 72 h | 16.8 h | 2.4 h |
| 99% | two nines | **3.65 days (87.6 h)** | **7.2 h** | 1.68 h | 14.4 min |
| 99.5% | — | 1.83 days (43.8 h) | 3.6 h | 50.4 min | 7.2 min |
| **99.9%** | three nines | **8.76 h** | **43.2 min** | 10.1 min | 1.44 min |
| 99.95% | — | 4.38 h | 21.6 min | 5.04 min | 43.2 s |
| **99.99%** | four nines | **52.6 min** | **4.32 min** | 1.01 min | 8.64 s |
| **99.999%** | five nines | **5.26 min** | **25.9 s** | 6.05 s | 0.86 s |
| 99.9999% | six nines | 31.5 s | 2.59 s | 0.6 s | 0.09 s |

**Mental shortcut:** `downtime/yr ≈ (1 − A) × 525,600 min`. For 99.99%: 0.0001 × 525,600 ≈ 52.6 min. Each nine divides by 10.

**What the nines imply operationally**
- **99% (2 nines):** manual recovery acceptable; a day-long outage per quarter.
- **99.9%:** you can't rely on humans noticing and fixing within minutes — need monitoring, on-call, automated restarts, multi-AZ.
- **99.99%:** each incident must be recovered in **< ~4 min** on average (month budget) — requires **automated failover**, no manual steps, safe deployments (canary/rollback), no planned-downtime maintenance windows.
- **99.999%:** typically needs active-active multi-AZ/region, n-modular redundancy, extreme change discipline, and you are likely bounded by the **availability of the internet/clients** themselves. Few services genuinely meet it end to end.

### 3.3 Measuring availability: time-based vs request-based
| Method | Formula | Pros | Cons |
|---|---|---|---|
| **Time-based** | `1 − (minutes of "down" / total minutes)` | Simple, used in many SLAs | Ignores partial outages; "what counts as down?" |
| **Request-based (preferred)** | `successful requests / valid requests` | Reflects user experience; weights by traffic | Needs good SLIs; excludes client errors (4xx) |
| **Synthetic probes** | % of successful probe checks | Detects total outages even at low traffic | Not representative of real paths |
| **Client-side/RUM** | Real user success rates | Includes network, CDN, DNS | Noisy; privacy |

Define **"good"** (HTTP < 500, latency < X ms, correct payload) and **"valid"** (excluding malformed/unauthorised requests) explicitly in the SLI.

### 3.4 Series (serial) availability — dependencies in a chain
If a request **requires** components 1…n to all work, with independent availabilities Aᵢ:

```
A_serial = A₁ × A₂ × … × Aₙ
```
The product is **always lower than the lowest component**.

```mermaid
flowchart LR
    U["User"] --> LB["LB 99.99%"] --> APP["App 99.95%"] --> CACHE["Cache 99.9%"] --> DB["DB 99.95%"]
```
- Without cache as a hard dependency: 0.9999 × 0.9995 × 0.9995 = **0.99890** → **99.89%** → ≈ **9.6 h/yr** downtime.
- With cache as a hard dependency: × 0.999 → **99.79%** → ≈ **18.4 h/yr**. A "soft" dependency (graceful fallback to DB on cache failure) is therefore valuable — it *removes* a term from the product.

**The microservice tax:** *n* hard dependencies at 99.9% each:

| n services (serial) | Composite availability | Downtime/yr |
|---|---|---|
| 1 | 99.9% | 8.8 h |
| 5 | 99.50% | 1.8 days |
| 10 | 99.00% | 3.65 days |
| 20 | 98.02% | **7.2 days** |
| 50 | 95.12% | 17.8 days |

⇒ To keep a user-facing request at 99.99% across 10 serial services, each must be ≈ **99.999%** (since 0.99999¹⁰ ≈ 0.9999). This is why designs minimise **synchronous call-chain depth**, add **fallbacks**, use **async** where possible, and mark dependencies as **critical vs non-critical**.

### 3.5 Parallel (redundant) availability
If a request succeeds when **at least one** of *n* independent redundant components works:

```
A_parallel = 1 − (1 − A₁)(1 − A₂)…(1 − Aₙ)
```
```mermaid
flowchart LR
    LB["LB"] --> S1["Server 1: 99%"]
    LB --> S2["Server 2: 99%"]
    LB --> S3["Server 3: 99%"]
```
| Copies (each 99%) | Parallel availability | Downtime/yr |
|---|---|---|
| 1 | 99% | 3.65 days |
| 2 | 1 − 0.01² = **99.99%** | 52.6 min |
| 3 | 1 − 0.01³ = **99.9999%** | 31.5 s |
| 4 | 1 − 0.01⁴ = 99.999999% | 0.3 s |

**But — the redundancy ceiling:** the LB (a serial element in front) is now the limit: 0.9999 (LB) × 0.999999 (3 servers) ≈ **99.99%**. Redundancy at one tier just moves the bottleneck to the next (still-single) tier — hence **"remove SPOFs at every tier."**

### 3.6 Combined (series-parallel) systems — worked
Architecture: DNS (99.99%) → 2 LBs in parallel (each 99.9%) → 3 app servers in parallel (each 99%) → DB cluster: primary+standby in parallel (each 99.5%, with failover mechanism 99.9% reliable).

- LB tier: 1 − 0.001² = **99.9999%**.
- App tier: **99.9999%** (3 servers) — but need ≥ 2 of 3 to carry peak load, not 1 of 3 → k-of-n: `P(≥2 up) = 3p²(1−p) + p³` with p = 0.99 → 3(0.9801)(0.01) + 0.970299 = **99.9702%** (more honest!).
- DB tier: parallel 1 − 0.005² = 99.9975%; multiplied by failover success 0.999 ⇒ **≈ 99.8975%** (the failover mechanism is a serial element!).
- DNS: 99.99%.
- **Total (serial of tiers):** 0.9999 × 0.999999 × 0.999702 × 0.998975 ≈ **99.858%** → ≈ **12.4 h/yr**.

Observations: (1) the **DB tier and its failover** dominate; (2) honest **k-of-n capacity** math matters; (3) the *control-plane / mechanism* (failover, DNS) must be counted; (4) real systems also suffer **correlated** failures and **deploy bugs**, which dominate in practice.

### 3.7 k-of-n (capacity-aware redundancy)
If you need **at least k of n** instances to serve the load, `A = Σ_{i=k}^{n} C(n,i) pⁱ (1−p)ⁿ⁻ⁱ`.

| n | k needed | p | Availability |
|---|---|---|---|
| 2 | 1 | 99% | 99.99% |
| 3 | 2 | 99% | 99.9702% |
| 5 | 3 | 99% | 99.9990% |
| 10 | 8 | 99% | 99.9886% |
Capacity headroom (N+1, N+2) is the practical expression of k-of-n.

### 3.8 MTBF / MTTR
```
A = MTBF / (MTBF + MTTR)
```
| MTBF | MTTR | Availability |
|---|---|---|
| 1,000 h | 10 h | 99.01% |
| 1,000 h | 1 h | 99.90% |
| 1,000 h | 6 min (0.1 h) | 99.99% |
| 10,000 h | 1 h | 99.99% |

**Key insight:** 10× faster recovery ≡ 10× fewer failures. At scale, failures are *inevitable* (a fleet of 10,000 disks/servers always has failures), so **investing in automated detection and recovery (MTTR)** gives more availability per dollar than trying to prevent every failure. This is why chaos engineering and fast rollbacks are core practices.

Break down MTTR: **detect (MTTD)** + **respond/triage** + **mitigate** (rollback/failover) + **verify**. Alerting quality and one-click rollback often shave the most.

### 3.9 Sharded systems and "blast radius"
If data is split into *S* shards, each 99.9% available, and a request touches **one** shard: overall availability for a *random user* ≈ 99.9%, but each outage hits only **1/S of users** (smaller blast radius). A request that must touch **all S** shards (scatter-gather) has availability `0.999^S` (S=50 → 95.1%). **Cell-based architecture** (e.g. AWS) limits blast radius: an incident affects one cell (a few % of customers), not all.

### 3.10 SLA, SLO, SLI and error budgets in practice

```mermaid
flowchart LR
    SLI["SLI: measured<br/>e.g. good requests / valid requests"] --> SLO["SLO: internal target<br/>e.g. 99.95% / 30 days"]
    SLO --> SLA["SLA: external promise<br/>e.g. 99.9% + credits"]
    SLO --> EB["Error budget = 1 - SLO<br/>= 21.6 min / 30 days"]
    EB --> POL["Policy: budget healthy -> ship features<br/>budget burned -> freeze, fix reliability"]
```

- **SLO < 100% by design:** 100% is the wrong target — it's infinitely expensive, and users' own networks fail more often than that.
- **SLA ≤ SLO:** set the contractual SLA *looser* than the internal SLO to leave a safety margin. Example: SLO 99.95%, SLA 99.9%.
- **Composite SLAs from cloud providers:** your app's ceiling is the product of the SLAs of the services you hard-depend on. E.g. a regional compute SLA 99.95% × managed DB SLA 99.99% × load balancer 99.99% ≈ 99.93% — *you cannot promise 99.99%* without multi-region/redundant design or fallback paths. (Check current provider SLA pages; numbers change.)
- **Error budget policy:** when the budget for the window is exhausted, release freezes; feature work yields to reliability work. Aligns product and SRE incentives ([Google SRE book](https://sre.google/sre-book/embracing-risk/)).
- **Multi-window, multi-burn-rate alerting** (SRE Workbook): *burn rate* = observed error rate ÷ allowed error rate. For a 30-day, 99.9% SLO (budget = 0.1%):

| Alert | Burn rate | Window | Budget consumed | Action |
|---|---|---|---|---|
| Fast burn | 14.4× (error rate 1.44%) | 1 h (+5 min confirmation) | 2% | Page |
| Medium burn | 6× | 6 h | 5% | Page |
| Slow burn | 1× | 3 days | 10% | Ticket |

At 14.4× burn the whole 30-day budget would be gone in ~50 h (720 h / 14.4) — so page immediately.

### 3.11 RTO and RPO
```mermaid
flowchart LR
    LB["Last good backup / replicated state"] -- "RPO: data lost (time)" --> D["Disaster"]
    D -- "RTO: time to restore service" --> R["Service restored"]
```
| Target | Meaning | Drives |
|---|---|---|
| **RPO = 0** | no acknowledged write may be lost | Synchronous replication / consensus; cross-AZ sync |
| **RPO = 5 min** | lose ≤ 5 min of data | Async replication with monitored lag; frequent log shipping |
| **RPO = 24 h** | nightly backup acceptable | Daily snapshots |
| **RTO = 30 s** | near-instant | Hot standby + automated failover |
| **RTO = 1 h** | warm standby/pilot light + runbook | |
| **RTO = 24 h** | restore from backup | |

Tiering example: payments ledger RPO 0 / RTO < 1 min; user-profile service RPO 5 min / RTO 15 min; analytics warehouse RPO 24 h / RTO 24 h. Cost rises steeply as both approach zero. **Backups are not DR until you have tested a restore.**

### 3.12 The cost of each nine

| Target | Typical architecture | Relative cost | Operational demands |
|---|---|---|---|
| 99% | Single server, manual recovery | $ | Basic monitoring |
| 99.9% | Multi-AZ, LB, managed DB, auto-restart | $$ | On-call, runbooks |
| 99.99% | Multi-AZ N+1, auto-failover, blue/green or canary deploys, deep monitoring | $$$–$$$$ | Automation, game days, SRE practice |
| 99.999% | Multi-region active-active, cell-based, formal change management | $$$$$+ | Dedicated reliability org, extreme rigor |

Ask the business: **cost of downtime per hour** (revenue lost, SLA penalties, reputation) vs **cost of the next nine**. If downtime costs $10K/hour, going from 99.9% (8.76 h ≈ $87.6K/yr) to 99.99% (0.88 h ≈ $8.8K/yr) saves ~$79K/yr — only worth it if the extra infrastructure and people cost less.

## 4. How it works — a repeatable availability budgeting method

1. **Set the target from the business** (cost of downtime, user expectation, competitors) → choose SLO (e.g., 99.95%).
2. **Draw the request path** and list every **hard dependency** (serial) vs **soft** (has fallback).
3. **Assign each component's availability** (provider SLA, measured history, or design estimate).
4. **Compute serial product; add redundancy where the product is below target** (parallel/k-of-n).
5. **Include mechanisms & shared fate**: failover controllers, DNS, config/secret stores, deploy pipeline, common AZ/region.
6. **Apply a correlation haircut:** in practice, shared failures (bad deploy, bad config, certificate expiry) cause more downtime than independent hardware faults. Add explicit mitigations: canaries, feature flags, rollbacks, config validation, cert monitoring.
7. **Compare to SLO; iterate.** Convert into an **error-budget table**: where would the 21.6 min/month go (deploys 5 min, dependencies 8 min, incidents 8 min)?
8. **Define alerts (burn rate), runbooks, and an RTO/RPO per component**; test them.

```mermaid
flowchart TD
    T["Target SLO"] --> P["Map request path: hard vs soft deps"]
    P --> C["Compute serial product"]
    C --> Q{"Meets target?"}
    Q -- "No" --> R["Add redundancy / remove hard deps / add fallbacks / cut MTTR"]
    R --> C
    Q -- "Yes" --> H["Apply correlated-failure haircut + deploy risk"]
    H --> V["Verify with SLIs, burn-rate alerts, game days"]
```

## 5. Real-world examples
- **Amazon S3:** advertises **99.999999999% (11 nines) durability** (annual expected object loss ≈ 1 in 10 billion) while its *availability* design target for Standard is lower (**99.99%** design; the SLA commits a lower figure — check the [S3 SLA](https://aws.amazon.com/s3/sla/)). Durability and availability are separate numbers.
- **Cloud SLAs:** e.g., multi-AZ compute and database services commonly publish SLAs in the 99.95–99.99% range; single-instance services are often lower. Composite SLAs multiply — read the exclusions and credit schedules (service credits are small vs real outage cost).
- **Google SRE & error budgets:** Google's SRE practice popularised SLO-driven error budgets and burn-rate alerting ([SRE Workbook – Implementing SLOs](https://sre.google/workbook/implementing-slos/), [Alerting on SLOs](https://sre.google/workbook/alerting-on-slos/)).
- **Major outages show correlation:** the 2017 S3 us-east-1 outage (a mistyped command removed too many servers) and various cloud-region/control-plane incidents took down many dependent services at once, showing hidden **shared dependencies** that parallel-availability formulas ignore (AWS post-event summaries are public).
- **Netflix & chaos engineering:** deliberately kill instances/regions (Chaos Monkey, Chaos Kong) to drive **MTTR down** and force fallbacks — "practice failure so recovery is routine."
- **Telecom "five nines"** (≈ 5 min/yr) was historically a target for carrier-grade equipment using hardware redundancy, hot-swappable components, and strict change windows.
- **Stack Overflow, Wikipedia:** public uptime pages and post-mortems demonstrate how a few well-engineered redundant tiers reach 99.9–99.99% without extreme architecture.

## 6. Hands-on example

### 6.1 Availability calculator (runnable)
```python
# avail.py  -  python3 avail.py
from math import comb, prod

YEAR_MIN, MONTH_MIN = 365 * 24 * 60, 30 * 24 * 60

def downtime(a: float):
    u = 1 - a
    return {"min/yr": round(u * YEAR_MIN, 2), "min/month": round(u * MONTH_MIN, 2), "s/day": round(u * 86400, 2)}

def serial(*avail):           return prod(avail)
def parallel(*avail):         return 1 - prod(1 - a for a in avail)
def k_of_n(k, n, p):          return sum(comb(n, i) * p**i * (1 - p)**(n - i) for i in range(k, n + 1))
def mtbf_mttr(mtbf_h, mttr_h): return mtbf_h / (mtbf_h + mttr_h)

if __name__ == "__main__":
    print("99.9%  :", downtime(0.999))
    print("99.99% :", downtime(0.9999))
    print("99.999%:", downtime(0.99999))

    chain = serial(0.9999, 0.9995, 0.9995)
    print("\nLB->App->DB serial        :", f"{chain:.5%}", downtime(chain))
    print("with hard cache dep (99.9):", f"{serial(chain, 0.999):.5%}")

    for n in (1, 5, 10, 20, 50):
        print(f"{n:>2} microservices @99.9% serial -> {0.999**n:.3%}")

    print("\n2 x 99% parallel          :", f"{parallel(0.99, 0.99):.4%}")
    print("3 x 99% parallel          :", f"{parallel(0.99, 0.99, 0.99):.6%}")
    print("needs >=2 of 3 @99%       :", f"{k_of_n(2, 3, 0.99):.4%}")

    # combined: DNS -> 2 LBs -> (2 of 3) app -> DB pair with failover mechanism
    lb   = parallel(0.999, 0.999)
    app  = k_of_n(2, 3, 0.99)
    db   = parallel(0.995, 0.995) * 0.999
    total = serial(0.9999, lb, app, db)
    print("\ncombined system           :", f"{total:.4%}", downtime(total))

    print("\nMTBF 1000h, MTTR 10h  :", f"{mtbf_mttr(1000, 10):.3%}")
    print("MTBF 1000h, MTTR 1h   :", f"{mtbf_mttr(1000, 1):.3%}")
    print("MTBF 1000h, MTTR 0.1h :", f"{mtbf_mttr(1000, 0.1):.3%}")

    # error budget + burn rate
    slo, window_h = 0.999, 30 * 24
    budget_min = (1 - slo) * window_h * 60
    print(f"\nSLO {slo:.1%}: budget = {budget_min:.1f} min per 30 days")
    for burn, win_h in ((14.4, 1), (6, 6), (1, 72)):
        print(f"burn {burn:>4}x over {win_h:>2}h consumes {burn * win_h / window_h:.1%} of the budget")
```

Actual output:
```text
99.9%  : {'min/yr': 525.6, 'min/month': 43.2, 's/day': 86.4}
99.99% : {'min/yr': 52.56, 'min/month': 4.32, 's/day': 8.64}
99.999%: {'min/yr': 5.26, 'min/month': 0.43, 's/day': 0.86}

LB->App->DB serial        : 99.89003% {'min/yr': 577.98, 'min/month': 47.5, 's/day': 95.01}
with hard cache dep (99.9): 99.79014%
 1 microservices @99.9% serial -> 99.900%
 5 microservices @99.9% serial -> 99.501%
10 microservices @99.9% serial -> 99.004%
20 microservices @99.9% serial -> 98.019%
50 microservices @99.9% serial -> 95.121%

2 x 99% parallel          : 99.9900%
3 x 99% parallel          : 99.999900%
needs >=2 of 3 @99%       : 99.9702%

combined system           : 99.8576% {'min/yr': 748.21, 'min/month': 61.5, 's/day': 122.99}

MTBF 1000h, MTTR 10h  : 99.010%
MTBF 1000h, MTTR 1h   : 99.900%
MTBF 1000h, MTTR 0.1h : 99.990%

SLO 99.9%: budget = 43.2 min per 30 days
burn 14.4x over  1h consumes 2.0% of the budget
burn    6x over  6h consumes 5.0% of the budget
burn    1x over 72h consumes 10.0% of the budget
```

### 6.2 Estimating the error-budget spend (illustrative)
SLO 99.95% / 30 d → **21.6 min** budget.
| Source | Expected minutes/month |
|---|---|
| Bad deploys (1 per month, 5 min to detect+rollback) | 5 |
| Dependency incidents (cloud provider, 3rd party) | 6 |
| Self-inflicted incidents (config, DB) | 7 |
| Planned maintenance (should be 0 for zero-downtime ops) | 0 |
| **Total** | **18** (≈ 83% of budget) → little room for risky launches |

### 6.3 Quick mental recipes
- "How many nines do I get with 3 independent 99.9% hard dependencies?" → 0.999³ ≈ 0.997 → **99.7%**.
- "Two independent 99.9% copies?" → 1 − 10⁻⁶ = **99.9999%** (ignoring the LB/failover).
- "Allowed downtime at 99.95%?" → 0.0005 × 525,600 ≈ **263 min/yr ≈ 4.4 h**.

## 7. Trade-offs & decision guide

| Question | Guidance |
|---|---|
| Which nines do I promise? | Derive from business impact and your dependencies' ceilings; **SLA looser than SLO**; never promise more than your weakest hard dependency |
| Reduce failures or recovery time? | Both; start with **MTTR** (alerting, automation, rollbacks) — cheaper per nine |
| More redundancy or fewer dependencies? | **Remove hard dependencies** (async, fallbacks, caching) before adding replicas |
| Multi-AZ vs multi-region? | Multi-AZ for 99.9–99.99%; multi-region for >99.99%, region-level DR, regulatory, latency (cost: consistency & complexity) |
| Sync vs async replication for RPO? | RPO 0 → sync (in-region); cross-region async with RPO of seconds–minutes; or accept sync latency |
| Time-based or request-based SLI? | Request-based reflects users; add synthetic probes for low-traffic services |
| Alert on thresholds or burn rates? | **Burn rates** (multi-window) — fewer false pages, faster on real incidents |
| Planned maintenance windows? | Count them as downtime unless excluded in the SLA; aim for zero-downtime deploys at ≥ 99.99% |

## 8. Common pitfalls & anti-patterns
- ❌ **Assuming independence.** Replicas sharing the same deploy, config, AZ, DNS, or library bug fail *together* — real availability is lower than `1 − (1−A)ⁿ` suggests.
- ❌ **Forgetting the serial elements** (LB, DNS, failover controller, auth service, secrets, CI/CD) in front of redundant tiers.
- ❌ **Promising a 99.99% SLA on top of 99.9% dependencies.**
- ❌ **Ignoring the call-chain depth** — synchronous chains of many services erode availability.
- ❌ **Counting "up" as "process running"** instead of "serving correct responses within latency".
- ❌ **Averaging availability across customers/regions** and hiding a bad segment; track per-tenant/per-region SLIs.
- ❌ **Designing for 100%** — infinite cost; define the error budget instead.
- ❌ **Untested DR** — RTO/RPO on paper only; nobody has restored a backup.
- ❌ **Alerting on symptoms with static thresholds** (CPU > 80%) rather than SLO burn.
- ❌ **Treating durability (11 nines) as availability** — data safe ≠ service up.
- ⚠️ **Planned downtime:** excluded in some SLAs but real users still suffer.

## 9. Interview question bank

| # | Question | Level | Where it shows up | What a strong answer covers |
|---|---|---|---|---|
| 1 | What does 99.9% availability mean in downtime per year/month? | Beginner | Warm-up | 8.76 h/yr, 43.2 min/month; mental shortcut |
| 2 | Downtime for 99.99% and 99.999%? | Beginner | Warm-up | 52.6 min/yr; 5.26 min/yr; 10× per nine |
| 3 | Availability of components in series vs parallel? | Beginner | Fundamentals | Multiply A vs multiply (1−A); example numbers |
| 4 | 10 microservices each 99.9% in a request path — overall availability? | Intermediate | Microservices debate | ≈ 99.0%; remedies (async, fallback, fewer hard deps) |
| 5 | Two servers 99% each behind a 99.99% LB — overall? | Intermediate | HA design | 99.99% × 99.99% ≈ 99.98%; LB is serial |
| 6 | Explain MTBF, MTTR and how they relate to availability. | Intermediate | SRE | Formula; MTTR leverage |
| 7 | SLI vs SLO vs SLA — differences and examples? | Beginner | Reliability culture | Measure/target/contract; SLA looser than SLO |
| 8 | What is an error budget and how is it used? | Intermediate | SRE | 1−SLO; release policy; burn rate |
| 9 | How do RTO and RPO influence design? | Intermediate | DR | Standby type, replication mode, backups |
| 10 | How would you design for 99.99% availability? | Advanced | Senior design | Remove SPOF, multi-AZ, automation, deploy safety, error budget table, dependency math |
| 11 | Is 100% availability achievable/desirable? | Intermediate | Product judgement | No; cost vs benefit; client networks; error budgets |
| 12 | Why can adding replicas fail to improve availability? | Advanced | Deep HA | Correlated failures, shared dependencies, serial LB/DB, failover bugs |
| 13 | How do you set an SLO for a new service? | Intermediate | SRE | Measure baseline, user journeys, critical SLIs, negotiate, iterate |
| 14 | How do you alert on SLO burn? | Advanced | Monitoring | Multi-window multi-burn-rate; page vs ticket |
| 15 | Availability for a sharded database where a query touches all shards? | Advanced | Sharding | `A^S`; avoid scatter-gather; blast radius |
| 16 | Difference between durability and availability? Give S3 as example. | Intermediate | Storage | 11 nines durability vs ~99.99% availability |
| 17 | How do cloud SLAs compose? Can you promise 99.99% on one region? | Advanced | Cloud architecture | Product of hard deps; multi-region/fallback; credits ≠ protection |
| 18 | Your service hits 99.9% but customers complain. What's wrong? | Advanced | SLI design | SLI doesn't match user experience (latency, partial failures, per-tenant, per-region) |

## 10. Worked answers

### Q: You have 10 microservices, each 99.9% available, all required for a user request. What is the overall availability and how do you improve it?

**Model answer.**
- **Math (series):** 0.999¹⁰ = **0.99004 → ≈ 99.0%**, i.e. ≈ **3.65 days/yr** (87 h) vs ~8.8 h for a single service. At 20 services: 98.0% (7.2 days/yr).
- **Why it hurts:** every hard dependency multiplies its unavailability into the user path; retries and timeouts also amplify load during partial failures.
- **Improvements, in order of leverage:**
  1. **Shorten the synchronous chain:** merge chatty services, or move non-essential calls **async** (events/queues) so they don't sit on the critical path.
  2. **Turn hard into soft dependencies:** cached/stale fallbacks, default responses, feature flags, circuit breakers — e.g. recommendations down ⇒ show popular items. This *removes* the factor from the product.
  3. **Raise each critical service's own availability:** multi-AZ N+1, health-checked LB, fast rollback → push critical ones to 99.99%+. To reach 99.99% over 10 hard serial services each needs ≈ 99.999%.
  4. **Reduce MTTR:** SLO burn alerts, automated rollback/canary, on-call automation.
  5. **Bulkheads/timeouts/retry budgets** to stop failures cascading ([resiliency patterns](../11-reliability-resiliency-security/02-resiliency-patterns.md)).
  6. **Cell-based isolation** to reduce blast radius.
- **Result illustration:** if 6 of the 10 become soft dependencies, the hard chain is 4 services: 0.999⁴ ≈ 99.6%; if those 4 are upgraded to 99.99%: 0.9999⁴ ≈ 99.96%.

**Follow-ups.**
- *Are failures really independent?* No — a common deploy/config/AZ/DNS dependency correlates failures; treat the computed number as an *upper bound*.
- *What do you instrument?* Per-dependency success rate/latency, critical-path tracing, "availability via critical path" dashboards.
- *Would a monolith be more available?* In-process calls have near-zero network failure, so fewer failure points; but a single bug/deploy affects everything — trade blast radius vs call-chain failures.

### Q: Design the architecture and budget for a 99.99% (four nines) API. What do you need and how do you verify it?

**Model answer.**
- **Budget:** 99.99% ⇒ **4.32 min/month**, 52.6 min/yr. That's the *total* of incidents + deploys + dependencies, so **manual recovery is out**; an average incident must be mitigated in a couple of minutes.
- **Dependency ceiling:** list hard dependencies and their SLAs. If you rely on one region of a cloud service at 99.95%, you're capped at 99.95% unless you add redundancy or fallbacks.
- **Architecture:**
  - DNS with health-checked failover (or anycast) + **multi-AZ LB** (managed).
  - Stateless app tier across ≥ 3 AZs, **N+1 per AZ** (any 2 AZs carry 100%), autoscaling with headroom and fast warm-up.
  - Data: primary + **sync standby** in another AZ (RPO≈0, auto-promotion ≤ 60 s) or a consensus-based DB; read replicas; connection proxy to ride through failover; backups + tested restore.
  - **Caches as soft dependencies** (fallback to DB with rate limiting to avoid stampede).
  - **Async** for non-critical work (queues); **circuit breakers/bulkheads/timeouts/retry budgets**.
  - **Safe change:** canary + automated rollback on SLO regression, feature flags, config validation, zero-downtime schema migrations (expand/contract).
  - **Optionally multi-region** (pilot light/warm standby) to cover region failure with RTO of minutes.
- **Budget table:** deploy-related 1 min, dependency incidents 1.5 min, own incidents 1.5 min = 4 min → shows tightness.
- **Verification:** request-based SLI from the load balancer/edge; synthetic probes from multiple regions; **multi-window burn-rate alerts**; monthly **game days** (kill an AZ, DB primary, DNS provider degrade); post-mortems with action items; track MTTD/MTTR trends.
- **Cost realism:** ≈ 150% compute (N+1 across AZs) + standby DB + monitoring + engineering time. Confirm business value of 99.99% vs 99.9% (≈ 8 h/yr difference).

**Follow-ups.**
- *What would push you to five nines?* Regulatory/life-safety or very high downtime cost → active-active multi-region, cell architecture, formal change control; expect a large cost multiple and bounded by client networks.
- *What if a key third-party API is 99.5%?* Isolate behind a queue/circuit breaker, degrade the feature, or switch providers; never put it on the critical path of the 99.99% flow.

### Q: Two servers at 99% behind a 99.99% load balancer — what's the availability, and what if the LB is also duplicated?

**Model answer.**
- Servers in parallel: 1 − (0.01)² = **99.99%**.
- LB in series: 0.9999 × 0.9999 = **99.98%** (≈ 105 min/yr). The single LB now contributes as much unavailability as the whole server tier.
- Duplicate the LB (2 × 99.99% parallel): 1 − (10⁻⁴)² = 99.999999%. Total ≈ 0.99999999 × 0.9999 ≈ **99.99%** (≈ 52 min/yr) — now the server tier dominates; add a third server: 99.9999% ⇒ total ≈ **99.9999%**, bounded in practice by **shared fate** (same AZ, same deploy, DNS, health-check logic).
- **Caveats:** (1) a duplicate LB needs its own failover mechanism (VRRP/anycast/DNS) with its own reliability — count it; (2) capacity: if one server must handle 100% of peak, "1-of-2" is fine, otherwise k-of-n math applies; (3) correlation.

**Follow-ups.**
- *How do you make DNS not the next SPOF?* Multiple DNS providers/NS records, anycast DNS ([DNS](../03-networking-dns-cdn/01-domain-name-system.md)).
- *What's the next bottleneck?* The data tier & the deployment pipeline.

### Q: Your service reports 99.95% availability but customers complain about outages. What might be wrong?

**Model answer.** The **SLI doesn't match the user experience.** Investigate:
1. **Definition of "up":** HTTP 200 from a health endpoint vs real user journeys (login → search → checkout). Switch to journey-based, request-level SLIs including latency (e.g., good = 2xx AND < 800 ms).
2. **Exclusions:** 4xx treated as "valid" errors although caused by bugs (e.g., 401s from a broken token service); maintenance windows excluded; **retries masking** failures in server metrics while clients see timeouts.
3. **Aggregation hides segments:** global 99.95% but one region/tenant/ISP/mobile-app version at 98%; compute SLIs **per segment** and for top customers.
4. **Measurement location:** server-side metrics miss failures *before* the server (DNS, CDN, TLS, load balancer drops); add edge/synthetic/RUM measurements.
5. **Partial/degraded failures:** correct response but stale/incomplete data (missing search results) — add correctness SLIs (data freshness, result-quality probes).
6. **Time granularity:** 5-minute averages smooth 30-second brownouts; use per-minute or finer SLIs.
Fix: redefine SLIs with product/support input, add per-segment dashboards, tie to burn-rate alerts, correlate with support tickets and client telemetry.

**Follow-ups.**
- *How do you choose the latency threshold?* From user research/UX thresholds (e.g. conversion drop-off) and p95/p99 baselines.
- *Who owns the SLO?* Product + engineering jointly; reviewed quarterly.

## 11. Interviewer's perspective
- **What they probe:** arithmetic fluency, understanding of series vs parallel and shared fate, realism about SLAs, and an SRE mindset (SLO, error budget, MTTR).
- 🟢 **Green flags:** converts nines to minutes quickly; computes serial/parallel on the whiteboard; notices the LB/failover as serial elements; knows correlated failures; talks MTTR over MTBF; proposes request-based SLIs and burn-rate alerts; distinguishes SLA/SLO; maps RTO/RPO to architecture; asks about business cost of downtime.
- 🔴 **Red flags:** "five nines" casually with no architecture; treats redundancy as multiplying to infinity; ignores dependencies' SLAs; confuses durability with availability; sets SLA = SLO; 100% targets; never mentions testing/DR drills.
- **Typical follow-up chain:** "What availability do you need and why?" → "What does that mean in minutes?" → "What's your weakest link?" → "How do you recover automatically?" → "How do you know you're meeting it?" → "What happens when you burn the budget?"

## 12. Cheat sheet
- **99.9% = 8.76 h/yr · 99.99% = 52.6 min/yr · 99.999% = 5.26 min/yr** (÷10 per nine).
- **Serial: A₁×A₂×…** (worse than the weakest). **Parallel: 1−Π(1−Aᵢ)**.
- 10 × 99.9% serial ≈ **99.0%** · 2 × 99% parallel = **99.99%**.
- **A = MTBF/(MTBF+MTTR)** — reduce MTTR for the cheapest nines.
- **SLI → SLO → SLA**; SLA looser than SLO; **error budget = 1 − SLO**.
- **Burn-rate alerts:** 14.4× / 1 h and 6× / 6 h page; 1× / 3 d ticket (for 30-day SLO).
- **RPO = data loss window; RTO = recovery time.** Sync ⇒ RPO 0; backups ⇒ hours.
- Redundancy assumes independence; **shared fate** and **deploys** dominate real outages.
- Durability (11 nines) ≠ availability.

## 13. Further reading
- [System Design Primer – Availability in numbers](https://github.com/donnemartin/system-design-primer#availability-in-numbers)
- Google SRE Book: [Embracing Risk](https://sre.google/sre-book/embracing-risk/) · [Service Level Objectives](https://sre.google/sre-book/service-level-objectives/)
- Google SRE Workbook: [Implementing SLOs](https://sre.google/workbook/implementing-slos/) · [Alerting on SLOs](https://sre.google/workbook/alerting-on-slos/)
- AWS Well-Architected, [Reliability Pillar](https://docs.aws.amazon.com/wellarchitected/latest/reliability-pillar/welcome.html) — availability math & DR.
- AWS, [Disaster Recovery of Workloads on AWS](https://docs.aws.amazon.com/whitepapers/latest/disaster-recovery-workloads-on-aws/disaster-recovery-workloads-on-aws.html) (backup/restore, pilot light, warm standby, multi-site).
- Microsoft Azure Architecture Center, [Composite SLAs & availability targets](https://learn.microsoft.com/azure/well-architected/reliability/metrics).
- Related: [Availability patterns](04-availability-patterns.md) · [CAP theorem](01-cap-theorem.md) · [High-availability patterns](../11-reliability-resiliency-security/01-high-availability-patterns.md) · [Monitoring, SLOs & alerts](../09-monitoring/03-instrumentation-visualization-alerts.md)
