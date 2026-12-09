# Sources & Further Reading

This guidebook is original writing, but the **topic list, question lists and problem catalogues** were compiled from
the sources below (open-source GitHub repositories, engineering blogs, papers, books). Use them to go deeper,
cross-check answers, and find more practice problems.

> Rule of thumb: for every case study in this repo, read **one** primary source (engineering blog / paper) and
> **one** community solution, then re-derive the design yourself without notes.

---

## 1. The roadmap this repo follows

| Source | What it gives you |
|---|---|
| [roadmap.sh — System Design](https://roadmap.sh/system-design) | The ~200-node topic map this repo is organised around (see [`ROADMAP_COVERAGE.md`](../ROADMAP_COVERAGE.md)) |
| [kamranahmedse/developer-roadmap (source)](https://github.com/kamranahmedse/developer-roadmap) | Roadmap content files (descriptions + links per node) |

## 2. Open-source GitHub repositories (HLD)

| Repo | Best for |
|---|---|
| [donnemartin/system-design-primer](https://github.com/donnemartin/system-design-primer) | The classic. Concepts + worked solutions: Pastebin/Bit.ly, Twitter timeline, web crawler, Mint, social graph, query cache, Amazon sales rank, scaling on AWS. Anki decks. |
| [ashishps1/awesome-system-design-resources](https://github.com/ashishps1/awesome-system-design-resources) | Curated concept list + ~45 problems graded Easy/Medium/Hard, must-read articles and papers |
| [karanpratapsingh/system-design](https://github.com/karanpratapsingh/system-design) | Free course-style handbook: networking → DBs → caching → microservices → case studies (WhatsApp, Twitter, Netflix, Uber, TinyURL) |
| [ByteByteGoHq/system-design-101](https://github.com/ByteByteGoHq/system-design-101) | Visual one-page explainers for hundreds of topics |
| [binhnguyennus/awesome-scalability](https://github.com/binhnguyennus/awesome-scalability) | Giant index of real-world architecture write-ups by company |
| [checkcheckzz/system-design-interview](https://github.com/checkcheckzz/system-design-interview) | Older but broad reading list and "hot questions" |
| [shashank88/system_design](https://github.com/shashank88/system_design) | Short checklist-style notes + links |
| [InterviewReady/system-design-resources](https://github.com/InterviewReady/system-design-resources) | Deep topic-wise engineering-article index (video processing, rate limiting, Redis, consensus, CDN…) |
| [mmcgrana/services-engineering](https://github.com/mmcgrana/services-engineering) | Reading list on running production services |
| [Developer-Y/cs-video-courses](https://github.com/Developer-Y/cs-video-courses) | University-level distributed-systems courses |

## 3. Open-source GitHub repositories (LLD / OOD)

| Repo | Best for |
|---|---|
| [ashishps1/awesome-low-level-design](https://github.com/ashishps1/awesome-low-level-design) | LLD problem list (Parking Lot → CricInfo) with solutions in several languages; OOP, patterns, UML, concurrency problems |
| [prasadgujar/low-level-design-primer](https://github.com/prasadgujar/low-level-design-primer) | LLD primer with solved problems |
| [tssovi/grokking-the-object-oriented-design-interview](https://github.com/tssovi/grokking-the-object-oriented-design-interview) | Community notes of the Grokking OOD course (Parking lot, Library, ATM, Chess, Amazon, Airline…) |
| [kamranahmedse/design-patterns-for-humans](https://github.com/kamranahmedse/design-patterns-for-humans) | Friendly GoF explanations |
| [faif/python-patterns](https://github.com/faif/python-patterns) | GoF patterns in idiomatic Python |
| [iluwatar/java-design-patterns](https://github.com/iluwatar/java-design-patterns) | Huge catalogue of patterns in Java with context |
| [donnemartin/system-design-primer — OO design section](https://github.com/donnemartin/system-design-primer#object-oriented-design-interview-questions-with-solutions) | Hash map, LRU cache, call center, deck of cards, parking lot, chat server |

## 4. Books (read in this order)

1. **Designing Data-Intensive Applications** — Martin Kleppmann. The single best book for HLD depth (replication, partitioning, transactions, consensus, streams).
2. **System Design Interview Vol. 1 & 2** — Alex Xu (+ Sahn Lam). Step-by-step interview walkthroughs.
3. **Head First Design Patterns** — Freeman & Robson. Most approachable GoF book.
4. **Clean Code** and **Clean Architecture** — Robert C. Martin. SOLID and layering.
5. **Refactoring** — Martin Fowler. Recognise smells that patterns remove.
6. **Building Microservices** — Sam Newman. Service boundaries, resiliency, deployment.
7. **Site Reliability Engineering** (free: [sre.google/books](https://sre.google/books/)) — SLOs, monitoring, alerting, incident response.
8. **Database Internals** — Alex Petrov. Storage engines + distributed protocols.
9. **Release It!** — Michael Nygard. Circuit breaker, bulkhead, timeouts: the origin of resiliency patterns.
10. **Cloud Design Patterns** — [Azure Architecture Center catalogue](https://learn.microsoft.com/en-us/azure/architecture/patterns/) (the roadmap's pattern section is based on this).

## 5. Foundational papers (read the abstract + figures; skim the rest)

| Topic | Paper |
|---|---|
| Consistent hashing / Dynamo | [Dynamo: Amazon's Highly Available Key-value Store](https://www.allthingsdistributed.com/files/amazon-dynamo-sosp2007.pdf) |
| Wide-column | [Bigtable](https://static.googleusercontent.com/media/research.google.com/en//archive/bigtable-osdi06.pdf) |
| Distributed FS | [The Google File System](https://static.googleusercontent.com/media/research.google.com/en//archive/gfs-sosp2003.pdf) |
| Batch compute | [MapReduce](https://research.google.com/archive/mapreduce-osdi04.pdf) |
| Global SQL | [Spanner](https://static.googleusercontent.com/media/research.google.com/en//archive/spanner-osdi2012.pdf) |
| Messaging / logs | [Kafka: a Distributed Messaging System for Log Processing](https://notes.stephenholiday.com/Kafka.pdf) |
| Coordination | [ZooKeeper](https://www.usenix.org/legacy/event/usenix10/tech/full_papers/Hunt.pdf), [Chubby](https://static.googleusercontent.com/media/research.google.com/en//archive/chubby-osdi06.pdf) |
| Consensus | [Paxos Made Simple](https://lamport.azurewebsites.net/pubs/paxos-simple.pdf), [Raft](https://raft.github.io/raft.pdf) |
| Storage engines | [The Log-Structured Merge-Tree](https://www.cs.umb.edu/~poneil/lsmtree.pdf) |
| Time & ordering | [Time, Clocks, and the Ordering of Events (Lamport 1978)](https://lamport.azurewebsites.net/pubs/time-clocks.pdf) |
| Caching at scale | [Scaling Memcache at Facebook](https://www.usenix.org/system/files/conference/nsdi13/nsdi13-final170_update.pdf) |
| Social graph | [TAO: Facebook's Distributed Data Store for the Social Graph](https://www.usenix.org/system/files/conference/atc13/atc13-bronson.pdf) |
| Fallacies | [Fallacies of Distributed Computing Explained](https://en.wikipedia.org/wiki/Fallacies_of_distributed_computing) |

## 6. Engineering blogs worth reading for case studies

| Case study | Reads |
|---|---|
| Messaging | [How Discord stores trillions of messages](https://discord.com/blog/how-discord-stores-trillions-of-messages) · [Real-time messaging at Slack](https://slack.engineering/real-time-messaging/) |
| Payments | [Airbnb: Avoiding double payments](https://medium.com/airbnb-engineering/avoiding-double-payments-in-a-distributed-payments-system-2981f6b070bb) · [Stripe: Designing robust and predictable APIs with idempotency](https://stripe.com/blog/idempotency) · [Stripe's payments APIs — the first 10 years](https://stripe.com/blog/payment-api-design) |
| Rate limiting | [Stripe: Scaling your API with rate limiters](https://stripe.com/blog/rate-limiters) |
| Video | [Netflix: High quality video encoding at scale](https://netflixtechblog.com/high-quality-video-encoding-at-scale-d159db052746) · [Facebook: Broadcasting live video to millions](https://engineering.fb.com/ios/under-the-hood-broadcasting-live-video-to-millions/) |
| IDs | [Twitter Snowflake announcement](https://blog.twitter.com/engineering/en_us/a/2010/announcing-snowflake) |
| Media at scale | [Canva: from zero to 50M uploads per day](https://www.canva.dev/blog/engineering/from-zero-to-50-million-uploads-per-day-scaling-media-at-canva/) |
| Async compute | [Meta: Asynchronous computing](https://engineering.fb.com/2023/01/31/production-engineering/meta-asynchronous-computing/) |
| Workflow | [Netflix Conductor](https://netflixtechblog.com/netflix-conductor-a-microservices-orchestrator-2e8d4771bf40) |
| Distributed locking | [Kleppmann: How to do distributed locking](https://martin.kleppmann.com/2016/02/08/how-to-do-distributed-locking.html) |
| Company architectures | [High Scalability](http://highscalability.com/) · [awesome-scalability index](https://github.com/binhnguyennus/awesome-scalability) |

## 7. YouTube channels / courses

- [ByteByteGo](https://www.youtube.com/@ByteByteGo) · [Gaurav Sen](https://www.youtube.com/@gkcs) · [Tech Dummies (Narendra L)](https://www.youtube.com/@TechDummiesNarendraL) · [codeKarle](https://www.youtube.com/@codeKarle) · [System Design Interview](https://www.youtube.com/@SystemDesignInterview) · [sudoCODE](https://www.youtube.com/@sudocode) · [Success in Tech](https://www.youtube.com/@SuccessinTech/videos)
- [AlgoMaster — System Design](https://algomaster.io/learn/system-design/course-introduction) and [LLD course](https://algomaster.io/learn/lld/course-introduction) (free articles referenced by the awesome-* repos)
- [MIT 6.824 Distributed Systems](https://pdos.csail.mit.edu/6.824/) — the gold standard for consensus and replication.

## 8. Mock-interview practice

- Pramp / interviewing.io / Exponent / Hello Interview style peer mocks (use [`08-mock-interview-scripts.md`](./08-mock-interview-scripts.md) as scripts for a partner).
- Re-do every case study in [`../HLD/13-case-studies/`](../HLD/13-case-studies/README.md) on a blank page in 45 minutes, then diff against the file.

---

> **Licensing note:** the linked repositories carry their own licences (mostly CC-BY-SA / MIT / Apache-2.0).
> This repo paraphrases their *ideas and problem lists* and links back rather than copying text.
