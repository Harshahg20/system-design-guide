# LLD Foundations

This module is the toolkit you need before touching any pattern or problem: **how to run an LLD interview**, the **OOP building blocks**, how classes **relate**, the **SOLID** and other design principles that decide whether a design is good, how to **draw it** (UML), and how LLD **connects to HLD** and API design. Read it in order the first time; revisit file 01 (framework) and 04 (SOLID) before every mock interview.

## Learning path

| Order | File | Roadmap node(s) | Time | Why it matters |
|---|---|---|---|---|
| 1 | [How to answer an LLD interview](01-how-to-answer-an-lld-interview.md) | How to approach System Design? (LLD flavour) | 25 min | The 7-step framework, time-boxing, narrated example, interviewer rubric |
| 2 | [OOP fundamentals](02-oop-fundamentals.md) | OOD basics | 25 min | Encapsulation, abstraction, inheritance, polymorphism, interfaces, enums |
| 3 | [Class relationships](03-class-relationships.md) | OOD modelling | 20 min | Association/aggregation/composition/dependency; composition over inheritance |
| 4 | [SOLID principles](04-solid-principles.md) | Design principles | 35 min | Violation → fix with runnable code; the most-asked follow-up topic |
| 5 | [Other design principles](05-other-design-principles.md) | Design principles | 25 min | DRY, KISS, YAGNI, Demeter, Tell-Don't-Ask, GRASP |
| 6 | [UML diagrams](06-uml-diagrams.md) | Modelling | 25 min | Class, use-case, sequence, activity, state diagrams in Mermaid |
| 7 | [LLD vs HLD & API design](07-lld-vs-hld-and-api-design.md) | How to approach System Design? | 30 min | Interfaces, errors, immutability, DI, scaling an LLD to distributed |

**Total:** ~3 hours of reading + coding along.

## Interview hot-spots
- "Walk me through how you'd approach this design" → file 01.
- Aggregation vs composition; inheritance vs composition → file 03.
- Violate-and-fix SOLID, especially **OCP** and **LSP** (Square/Rectangle) → file 04.
- "Where should this method live?" (Information Expert, Tell-Don't-Ask) → file 05.
- "Draw the state machine / sequence for X" → file 06.
- "Now make it thread-safe / distributed / testable" → files 01 and 07.

## Practice problems
After this module, move to patterns: [Creational](../02-creational-patterns/README.md) → [Structural](../03-structural-patterns/README.md) → [Behavioral](../04-behavioral-patterns/README.md), then [Concurrency](../05-concurrency/README.md). Good first problems to apply the framework:
- [Parking lot](../06-lld-problems/01-parking-lot.md)
- [Vending machine](../06-lld-problems/02-vending-machine.md)
- [Tic-tac-toe](../06-lld-problems/03-tic-tac-toe.md)
- [Library management](../06-lld-problems/16-library-management.md)

Bridge to system design: [HLD: how to approach system design](../../HLD/01-foundations/02-how-to-approach-system-design.md) · [Roadmap → LLD map](../07-topic-mapping/01-roadmap-to-lld-map.md).
