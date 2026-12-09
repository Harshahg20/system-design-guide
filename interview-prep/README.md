# Interview Prep Hub

Everything about **performing** in the interview, as opposed to learning the content (which lives in [`../HLD`](../HLD/README.md) and [`../LLD`](../LLD/README.md)).

| # | File | Use it to… |
|---|---|---|
| 01 | [Interview framework](./01-interview-framework.md) | Run a 45/60-min HLD, LLD, or feature-design interview with a repeatable structure |
| 02 | [HLD question bank](./02-hld-question-bank.md) | Find 200+ HLD questions by category with links/sketches |
| 03 | [LLD question bank](./03-lld-question-bank.md) | 100+ LLD questions + pattern-identification + concurrency Qs |
| 04 | [Company-wise list](./04-company-wise-question-list.md) | Prepare for a specific company's style and commonly reported problems |
| 05 | [Numbers & formulas](./05-numbers-and-formulas-cheatsheet.md) | Estimation numbers you must memorise |
| 06 | [Trade-offs cheat-sheet](./06-tradeoffs-cheatsheet.md) | 40 "A vs B" decision tables with a default answer |
| 07 | [Interviewer's perspective](./07-interviewer-perspective.md) | See the rubric, levels, red/green flags, 50 probing follow-ups |
| 08 | [Mock interview scripts](./08-mock-interview-scripts.md) | Practice with full narrated dialogues + scoring debriefs |
| 09 | [Study plans](./09-study-plans.md) | 2 / 4 / 8 / 12-week schedules + readiness checklist |
| 10 | [Sources & reading](./10-sources-and-reading.md) | GitHub repos, books, papers, blogs behind this guide |
| — | [Rapid-fire Q&A](./rapid-fire-qa/README.md) | ~400 flashcard-style questions across all modules |

## Suggested usage

1. **Learn** a module (HLD/LLD) → 2. **Flashcards** in [`rapid-fire-qa`](./rapid-fire-qa/README.md) → 3. **Solve** the case study on a blank page →
4. **Self-score** with [07](./07-interviewer-perspective.md) → 5. **Mock** with [08](./08-mock-interview-scripts.md) or a human partner.

## Interview-day one-pager

- **First 5 min:** clarify; write functional + non-functional requirements; confirm scope. *Never* start drawing before this.
- **Next 5 min:** estimation (QPS, storage, bandwidth) — it tells you whether you need sharding/caching at all.
- **Next 5 min:** API + data model.
- **Next 10 min:** high-level diagram + write/read path.
- **Next 15 min:** deep-dive 2–3 hardest areas the interviewer cares about; discuss trade-offs aloud.
- **Last 5 min:** bottlenecks, failure modes, monitoring, extensions.
- Always say **"the trade-off is…"**, **"an alternative would be…"**, and **"what breaks first at 10×?"**.
