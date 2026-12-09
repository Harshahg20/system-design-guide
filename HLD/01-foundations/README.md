# HLD Module 01 — Foundations

This module is the on-ramp to everything else in the guidebook. It answers four questions every system designer must be able to answer fluently: **What is system design? How do I approach an open-ended problem? What do "performance", "scalability", "latency" and "throughput" really mean? And how do I size a system with numbers on the back of an envelope?** Master these and every later module (caching, databases, queues, case studies) becomes an application of the same vocabulary and the same thinking loop: *requirements → estimates → simplest design → bottleneck → pattern → trade-off*.

## Learning path

| Order | File | Roadmap node(s) | Time | Why it matters |
|---|---|---|---|---|
| 1 | [01 – What is System Design?](01-what-is-system-design.md) | What is System Design?, Introduction | ~20 min | Shared vocabulary (scalability, availability, reliability, durability), HLD vs LLD, building blocks, design loop |
| 2 | [02 – How to Approach System Design](02-how-to-approach-system-design.md) | How to approach System Design? | ~25 min | The 9-step framework, 45-minute time-box and a fully narrated mini example — reused in every case study |
| 3 | [03 – Performance vs Scalability](03-performance-vs-scalability.md) | Performance vs Scalability | ~25 min | Vertical vs horizontal, stateless vs stateful, the Scale Cube, Amdahl/USL — the "how would you scale this?" toolkit |
| 4 | [04 – Latency vs Throughput](04-latency-vs-throughput.md) | Latency vs Throughput | ~25 min | Percentiles, bandwidth, Little's Law, queueing and tail latency — how to talk about speed rigorously |
| 5 | [05 – Back-of-the-Envelope Estimation](05-back-of-envelope-estimation.md) | Capacity estimation (supporting skill) | ~35 min | Powers of two, latency numbers, reusable recipe, and worked Twitter / YouTube / WhatsApp estimates |

**Suggested reading order:** 1 → 2 → 3 → 4 → 5. Revisit file 5 before any case study, and file 2 before any mock interview.

## Interview hot-spots
- "**Walk me through how you would approach this problem**" — clarify, scope, estimate, API, data, HLD, deep dive, failures (file 02).
- "**What's the difference between performance and scalability?**" and "**vertical vs horizontal scaling?**" (file 03).
- "**Why p99 instead of average?**", "**Explain Little's Law**", "**how do you reduce tail latency with fan-out?**" (file 04).
- "**Estimate QPS / storage / bandwidth for X**" and "**how many servers / shards do we need?**" (file 05).
- "**Stateless services and why they matter**" — a gateway to load balancing and autoscaling.
- "**When would you *not* add a cache / shard / microservice?**" — over-engineering detection.

## Prerequisites & what comes next
- No prerequisites. Comfort with basic networking and databases helps but is covered later.
- Next module: [02 – CAP, Consistency & Availability](../02-cap-consistency-availability/README.md) — the trade-offs that bound every distributed design.
- Then: [Networking, DNS & CDN](../03-networking-dns-cdn/README.md) and [Load balancing & app layer](../04-load-balancing-and-app-layer/README.md).

## Practice problems
Apply the framework and estimation recipe to these case studies (start with the easier ones):
- [URL Shortener](../13-case-studies/01-url-shortener.md) — the canonical first estimation exercise.
- [Pastebin](../13-case-studies/02-pastebin.md) · [Rate Limiter](../13-case-studies/03-rate-limiter.md)
- [News Feed (Twitter)](../13-case-studies/10-news-feed-twitter.md) — read-heavy, fan-out estimation.
- [Chat System (WhatsApp)](../13-case-studies/11-chat-system-whatsapp.md) — connections and message-rate estimation.
- [Video Streaming (YouTube/Netflix)](../13-case-studies/13-video-streaming-youtube-netflix.md) — bandwidth and storage at scale.

## Related interview-prep material
- [Interview framework](../../interview-prep/01-interview-framework.md) · [Numbers & formulas cheatsheet](../../interview-prep/05-numbers-and-formulas-cheatsheet.md) · [Rapid-fire: fundamentals & scaling](../../interview-prep/rapid-fire-qa/01-fundamentals-and-scaling.md)
