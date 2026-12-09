# Study Plans (2 / 4 / 8 / 12 weeks)

Pick the plan that matches your interview date. Every plan interleaves **learn → apply → recall**:
read a concept module, solve a case study that uses it, then test yourself with the rapid-fire Q&A.

Legend: 📘 read · 🛠 build/solve · 🗣 speak aloud (mock) · 🧠 flashcards ([`rapid-fire-qa`](./rapid-fire-qa/README.md))

Daily budget assumed: **1.5–2 hours weekdays, 3–4 hours weekends**. Halve scope if you have less time — drop the 🔴 questions first.

---

## 0. Before you start (30 min)

1. Read [`01-interview-framework.md`](./01-interview-framework.md).
2. Skim the [roadmap coverage matrix](../ROADMAP_COVERAGE.md) so you know where everything lives.
3. Pick your target level (mid / senior / staff) and read the matching rows in [`07-interviewer-perspective.md`](./07-interviewer-perspective.md).
4. Decide your LLD language (the repo's code is Python; the concepts transfer 1:1 to Java/C++/Go).

---

## Plan A — 2 weeks (crash course, you already build backends)

| Day | Focus | Do |
|---|---|---|
| 1 | Framework + estimation | 📘 [HLD/01-foundations](../HLD/01-foundations/README.md) all 5 files · 🛠 estimate Twitter/YouTube QPS+storage cold |
| 2 | CAP, consistency, availability | 📘 [HLD/02](../HLD/02-cap-consistency-availability/README.md) · 🧠 Q&A file 01 |
| 3 | LB, CDN, DNS, API | 📘 [HLD/03](../HLD/03-networking-dns-cdn/README.md) + [HLD/04](../HLD/04-load-balancing-and-app-layer/README.md) |
| 4 | Databases | 📘 [HLD/05](../HLD/05-databases/README.md) · 🧠 Q&A file 02 |
| 5 | Caching + async | 📘 [HLD/06](../HLD/06-caching/README.md) + [HLD/07](../HLD/07-asynchronism/README.md) |
| 6 | 🛠 Case studies | [URL shortener](../HLD/13-case-studies/01-url-shortener.md), [rate limiter](../HLD/13-case-studies/03-rate-limiter.md) |
| 7 | 🛠 Case studies | [News feed](../HLD/13-case-studies/10-news-feed-twitter.md), [chat](../HLD/13-case-studies/11-chat-system-whatsapp.md) |
| 8 | Resiliency + distributed | 📘 [HLD/11](../HLD/11-reliability-resiliency-security/README.md) + skim [HLD/12](../HLD/12-distributed-systems-advanced/README.md) |
| 9 | LLD foundations | 📘 [LLD/01](../LLD/01-foundations/README.md) (SOLID + framework) · patterns cheat-sheet [LLD/04/12](../LLD/04-behavioral-patterns/12-pattern-selection-cheatsheet.md) |
| 10 | LLD problems | 🛠 [Parking lot](../LLD/06-lld-problems/01-parking-lot.md), [LRU](../LLD/06-lld-problems/13-lru-cache.md), [Elevator](../LLD/06-lld-problems/15-elevator-system.md) |
| 11 | HLD 3 more | 🛠 [Uber](../HLD/13-case-studies/14-ride-sharing-uber.md), [Payment](../HLD/13-case-studies/20-payment-system.md), [Ticket booking](../HLD/13-case-studies/19-ticket-booking-bookmyshow.md) |
| 12 | Trade-offs & numbers | 📘 [06-tradeoffs](./06-tradeoffs-cheatsheet.md), [05-numbers](./05-numbers-and-formulas-cheatsheet.md) |
| 13 | 🗣 2 mocks | Use [08-mock-interview-scripts](./08-mock-interview-scripts.md) with a partner |
| 14 | Review weak spots | 🧠 Redo wrong flashcards; one more mock |

---

## Plan B — 4 weeks (recommended for most; senior-level target)

### Week 1 — Foundations & the building blocks
- 📘 [HLD/01 Foundations](../HLD/01-foundations/README.md), [HLD/02 CAP & consistency](../HLD/02-cap-consistency-availability/README.md)
- 📘 [HLD/03 Networking/DNS/CDN](../HLD/03-networking-dns-cdn/README.md), [HLD/04 Load balancing](../HLD/04-load-balancing-and-app-layer/README.md)
- 🛠 Build: a toy round-robin + consistent-hash LB from [HLD/04/02](../HLD/04-load-balancing-and-app-layer/02-load-balancing-algorithms.md).
- 🧠 Rapid-fire files 01 and 04.
- Weekend 🗣: explain "what happens when you type a URL" for 5 minutes without notes.

### Week 2 — Data layer & async
- 📘 [HLD/05 Databases](../HLD/05-databases/README.md), [HLD/06 Caching](../HLD/06-caching/README.md), [HLD/07 Asynchronism](../HLD/07-asynchronism/README.md)
- 🛠 Case studies: [URL shortener](../HLD/13-case-studies/01-url-shortener.md), [Pastebin](../HLD/13-case-studies/02-pastebin.md), [Rate limiter](../HLD/13-case-studies/03-rate-limiter.md), [KV store](../HLD/13-case-studies/04-distributed-key-value-store.md), [Distributed cache](../HLD/13-case-studies/05-distributed-cache.md)
- 🧠 Rapid-fire files 02 and 03 (async half).

### Week 3 — Patterns, resiliency, distributed systems + LLD basics
- 📘 [HLD/08 Antipatterns](../HLD/08-performance-antipatterns/README.md), [HLD/09 Monitoring](../HLD/09-monitoring/README.md), [HLD/10 Cloud patterns](../HLD/10-cloud-design-patterns/README.md), [HLD/11 Resiliency](../HLD/11-reliability-resiliency-security/README.md), [HLD/12 Advanced](../HLD/12-distributed-systems-advanced/README.md)
- 📘 [LLD/01 Foundations](../LLD/01-foundations/README.md) + all patterns ([creational](../LLD/02-creational-patterns/README.md), [structural](../LLD/03-structural-patterns/README.md), [behavioral](../LLD/04-behavioral-patterns/README.md))
- 🛠 LLD: [Parking lot](../LLD/06-lld-problems/01-parking-lot.md), [Vending machine](../LLD/06-lld-problems/02-vending-machine.md), [LRU](../LLD/06-lld-problems/13-lru-cache.md)
- 🧠 Rapid-fire files 03 and 05.

### Week 4 — Case-study marathon + mocks
- 🛠 HLD: [News feed](../HLD/13-case-studies/10-news-feed-twitter.md), [Chat](../HLD/13-case-studies/11-chat-system-whatsapp.md), [YouTube/Netflix](../HLD/13-case-studies/13-video-streaming-youtube-netflix.md), [Uber](../HLD/13-case-studies/14-ride-sharing-uber.md), [Dropbox](../HLD/13-case-studies/17-dropbox-google-drive.md), [Payments](../HLD/13-case-studies/20-payment-system.md), [Ticket booking](../HLD/13-case-studies/19-ticket-booking-bookmyshow.md), [Notification](../HLD/13-case-studies/09-notification-system.md)
- 🛠 LLD: [Elevator](../LLD/06-lld-problems/15-elevator-system.md), [Splitwise](../LLD/06-lld-problems/23-splitwise.md), [Movie booking](../LLD/06-lld-problems/26-movie-ticket-booking.md), [Chess](../LLD/06-lld-problems/25-chess-game.md)
- 🗣 4 full mocks (2 HLD, 1 LLD, 1 deep-dive on weakest area). Use [07-interviewer-perspective](./07-interviewer-perspective.md) to self-score.

---

## Plan C — 8 weeks (thorough; staff-level or career switch)

| Week | HLD track | LLD track | Recall / practice |
|---|---|---|---|
| 1 | [01 Foundations](../HLD/01-foundations/README.md), [02 CAP](../HLD/02-cap-consistency-availability/README.md) | [01 Foundations](../LLD/01-foundations/README.md) (OOP, relationships, SOLID) | Q&A 01 |
| 2 | [03 Networking](../HLD/03-networking-dns-cdn/README.md), [04 LB & app layer](../HLD/04-load-balancing-and-app-layer/README.md) | [Creational](../LLD/02-creational-patterns/README.md) + 3 easy problems (01–03) | Q&A 04 |
| 3 | [05 Databases](../HLD/05-databases/README.md) | [Structural](../LLD/03-structural-patterns/README.md) + problems 04–08 | Q&A 02 |
| 4 | [06 Caching](../HLD/06-caching/README.md), [07 Async](../HLD/07-asynchronism/README.md) | [Behavioral](../LLD/04-behavioral-patterns/README.md) + problems 09–13 | Q&A 03 |
| 5 | [08 Antipatterns](../HLD/08-performance-antipatterns/README.md), [09 Monitoring](../HLD/09-monitoring/README.md), [10 Cloud patterns](../HLD/10-cloud-design-patterns/README.md) | [Concurrency](../LLD/05-concurrency/README.md) + problems 14–20 | Q&A 05 |
| 6 | [11 Resiliency/security](../HLD/11-reliability-resiliency-security/README.md), [12 Advanced](../HLD/12-distributed-systems-advanced/README.md) | Problems 21–28 | Re-do wrong cards |
| 7 | Case studies 01–20 (2–3 per day, blank page first) | Problems 29–36 | 2 mocks |
| 8 | Case studies 21–37 selected by target company ([04-company-wise](./04-company-wise-question-list.md)) | [Topic mapping](../LLD/07-topic-mapping/README.md) | 4 mocks + final cheat-sheet review |

---

## Plan D — 12 weeks (beginner → interview-ready)

1. **Weeks 1–2** — Prerequisites you may be missing: OSI/TCP/HTTP ([HLD/03/03](../HLD/03-networking-dns-cdn/03-http-tcp-udp.md)), SQL basics ([HLD/05/06](../HLD/05-databases/06-sql-tuning-and-indexing.md)), OOP ([LLD/01/02](../LLD/01-foundations/02-oop-fundamentals.md)). Read *DDIA* ch. 1–3 in parallel.
2. **Weeks 3–6** — Follow Plan C weeks 1–4, but spend 2× time: implement every code sample yourself from scratch.
3. **Weeks 7–10** — Follow Plan C weeks 5–8 and add DDIA ch. 5–9 (replication, partitioning, transactions, trouble, consensus).
4. **Weeks 11–12** — Mocks only: 3 per week (alternate HLD/LLD), one weekly retrospective using the rubric in [07-interviewer-perspective](./07-interviewer-perspective.md).

---

## Weekly rituals (all plans)

- **Monday:** 20-min estimation drill — pick a random product, compute QPS / storage / bandwidth / cache size.
- **Wednesday:** *Whiteboard from memory* — pick last week's case study; draw the architecture in 10 minutes.
- **Friday:** 🧠 spaced-repetition: redo the flashcards you missed (use the 🟢🟡🔴 tags to prioritise).
- **Sunday:** 🗣 one full 45-minute mock; record yourself and count filler words + silent gaps > 10 s.

## Readiness checklist (you're ready when you can…)

- [ ] Run the 45-minute framework without notes and finish with trade-offs, not just boxes.
- [ ] Estimate QPS/storage/bandwidth for any product in < 5 minutes.
- [ ] Explain CAP/PACELC, quorum math, and idempotency with a real example each.
- [ ] Choose between SQL/NoSQL, cache strategy, queue vs stream, REST vs gRPC *with reasons*.
- [ ] Name 3 failure modes for any component you draw and how you'd mitigate each.
- [ ] Code a clean LLD (entities, interfaces, 1–2 patterns, thread-safety) in 45 minutes.
- [ ] Recite the SOLID principles with a violation example for each.
- [ ] Handle "what if it needs to scale 100×?" and "what if the DC fails?" for 10+ systems.
