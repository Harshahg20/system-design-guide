# 🏗️ The Complete System Design Interview Guidebook (HLD + LLD)

A modular, beginner-friendly-but-interview-grade guide that follows the
[roadmap.sh System Design roadmap](https://roadmap.sh/system-design) topic-by-topic, adds a full
**Low-Level Design (LLD)** track, and wraps both in interview preparation material written from the
perspective of **both the candidate and the interviewer**.

> Every topic file ends with: an interview-question table · deeply worked model answers ·
> the interviewer's lens (what they probe, green/red flags) · a cheat sheet · further reading.

---

## 🖥️ System Design Studio (interactive UI)

The `web/` folder turns this guidebook into a study app: searchable reader, practice mode that hides answers
until you reveal them, 9 interactive labs, 500 spaced-repetition flashcards, progress tracking, light/dark themes.

```bash
cd web
npm install
npm run dev        # http://localhost:5173
```

Details: [`web/README.md`](./web/README.md) · recipes: [`web/docs/COOKBOOK.md`](./web/docs/COOKBOOK.md) · operations: [`web/docs/RUNBOOK.md`](./web/docs/RUNBOOK.md).
The app reads the Markdown in `HLD/`, `LLD/` and `interview-prep/`, so editing a doc updates the UI on the next `npm run dev`.

---

## 🧭 How to navigate

```
system_design/
├── README.md                       ← you are here
├── ROADMAP_COVERAGE.md             ← every roadmap.sh node → the file that covers it
├── HLD/                            ← High-Level Design (architecture, scale, distributed systems)
│   ├── 01-foundations/             performance vs scalability, latency vs throughput, estimation
│   ├── 02-cap-consistency-availability/
│   ├── 03-networking-dns-cdn/      DNS, CDN, HTTP/TCP/UDP, REST/gRPC/GraphQL, WebSockets
│   ├── 04-load-balancing-and-app-layer/  LBs, algorithms, scaling, microservices, gateway
│   ├── 05-databases/               SQL/NoSQL, replication, sharding, tuning, transactions
│   ├── 06-caching/                 layers, strategies, eviction, Redis
│   ├── 07-asynchronism/            queues, back pressure, idempotency, Kafka, pub/sub
│   ├── 08-performance-antipatterns/
│   ├── 09-monitoring/
│   ├── 10-cloud-design-patterns/   ~30 patterns (design, data, messaging)
│   ├── 11-reliability-resiliency-security/
│   ├── 12-distributed-systems-advanced/  Raft, sagas, clocks, bloom filters, locks, CRDTs
│   └── 13-case-studies/            37 full HLD interview problems with solutions
├── LLD/                            ← Low-Level Design (OOD, patterns, code)
│   ├── 01-foundations/             framework, OOP, SOLID, UML, principles
│   ├── 02-creational-patterns/
│   ├── 03-structural-patterns/
│   ├── 04-behavioral-patterns/
│   ├── 05-concurrency/
│   ├── 06-lld-problems/            36 runnable LLD problems (Parking Lot → Job Scheduler)
│   └── 07-topic-mapping/           roadmap → LLD map · HLD → LLD bridge · pattern × problem matrix
├── web/                            ← System Design Studio: interactive reader, labs, flashcards (React + Vite)
├── interview-prep/                 ← frameworks, question banks, rubrics, mocks, study plans
│   └── rapid-fire-qa/              ~400 flashcard-style Q&As
└── _meta/STYLE_GUIDE.md            ← conventions used to author this repo
```

Start with **[`HLD/README.md`](./HLD/README.md)** for architecture, **[`LLD/README.md`](./LLD/README.md)** for object design,
and **[`interview-prep/README.md`](./interview-prep/README.md)** for the strategy side.

> The two older monolithic notes (`SYSTEM_DESIGN_GUIDEBOOK.md`, `SYSTEM_DESIGN_THEORY.md`) are kept untouched.
> This modular repo supersedes them with deeper, better-organised content.

---

## 🚀 Pick your path

| You have… | Do this |
|---|---|
| **Never studied system design** | [HLD/01](./HLD/01-foundations/README.md) → [HLD/02](./HLD/02-cap-consistency-availability/README.md) → follow the numbered modules in order; use the 12-week plan |
| **2–4 weeks** | [Study plans](./interview-prep/09-study-plans.md) Plan A or B |
| **An interview next week** | [Framework](./interview-prep/01-interview-framework.md) → [Trade-offs cheat-sheet](./interview-prep/06-tradeoffs-cheatsheet.md) → top 8 case studies ([list](./interview-prep/09-study-plans.md)) → [mock scripts](./interview-prep/08-mock-interview-scripts.md) |
| **A specific company** | [Company-wise list](./interview-prep/04-company-wise-question-list.md) |
| **An LLD / machine-coding round** | [LLD/01 framework](./LLD/01-foundations/01-how-to-answer-an-lld-interview.md) → [patterns cheat-sheet](./LLD/04-behavioral-patterns/12-pattern-selection-cheatsheet.md) → [problems](./LLD/06-lld-problems/README.md) |
| **A weak spot** | Search [`rapid-fire-qa`](./interview-prep/rapid-fire-qa/README.md) and the module's question table |

## 🧱 How a module file is structured (HLD)

1. TL;DR → 2. Why it matters in interviews → 3. Core concepts → 4. How it works (diagrams) →
5. Real-world examples → 6. Hands-on example → 7. Trade-offs → 8. Pitfalls →
9. **Interview question bank** → 10. **Worked answers** → 11. **Interviewer's perspective** → 12. Cheat sheet → 13. Further reading

## 🎯 What's inside, by the numbers

| Area | Content |
|---|---|
| Roadmap coverage | ~200 roadmap.sh nodes, every one mapped ([matrix](./ROADMAP_COVERAGE.md)) |
| HLD concept modules | 12 modules, 50+ files |
| HLD case studies | 37 end-to-end designs (estimation → API → schema → diagram → deep dives → follow-ups) |
| LLD | OOP + SOLID + UML + 23 GoF patterns + concurrency + 36 runnable problems |
| Interview prep | HLD/LLD question banks (300+ questions), ~400 rapid-fire Q&As, company-wise lists, rubrics, mock interview scripts |
| Sources | [Curated list](./interview-prep/10-sources-and-reading.md): system-design-primer, awesome-system-design-resources, awesome-low-level-design, karanpratapsingh/system-design, ByteByteGo, DDIA, papers, engineering blogs |

## 🧪 Code

LLD problems and many HLD hands-on snippets are **Python 3.10+ and runnable** (`python3 file.py` after
copying the code block). Each LLD file includes real demo output captured when the code was run.

## 📝 Conventions

Diagrams use [Mermaid](https://mermaid.js.org/) (renders on GitHub, Cursor/VS Code with a Markdown-Mermaid extension).
"Frequently reported at" lines for companies are compiled from public interview reports and are indicative, not authoritative.
