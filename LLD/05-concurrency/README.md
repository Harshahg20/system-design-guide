# Concurrency for LLD

Almost every low-level design interview ends with *"now make it thread-safe"*. This module gives you the vocabulary (threads, locks, semaphores, condition variables, atomics, deadlock), the reusable patterns (producer-consumer, thread pool, reader-writer, actors, futures, fork-join) and nine runnable problems that interviewers love (FooBar, Zero-Even-Odd, H₂O, FizzBuzz, blocking queue, TTL cache, striped hash map, dining philosophers, rate limiter). All code is Python 3.10+, single-file runnable and self-checking, with Java equivalents noted so you can answer in either language.

## Learning path

| Order | File | Roadmap node(s) | Time | Why it matters |
|---|---|---|---|---|
| 1 | [01-concurrency-fundamentals.md](01-concurrency-fundamentals.md) | Horizontal scaling, application layer, performance | 35 min | Races, locks, semaphores, condvars, CAS, deadlock, GIL, memory visibility |
| 2 | [02-concurrency-patterns.md](02-concurrency-patterns.md) | Asynchronism, message/task queues, back pressure | 35 min | Producer-consumer, pools, RW lock, actors, futures, fork-join |
| 3 | [03-concurrency-problems.md](03-concurrency-problems.md) | Caching, rate limiting, queues | 50 min | Nine runnable interview problems with follow-ups and a question bank |

## Interview hot-spots

- **"Make it thread-safe"**: identify shared mutable state and invariants, choose lock granularity, avoid I/O under locks ([fundamentals](01-concurrency-fundamentals.md)).
- **Deadlock**: four conditions and prevention by global lock ordering / try-lock ([fundamentals §3.8](01-concurrency-fundamentals.md), [dining philosophers](03-concurrency-problems.md)).
- **Blocking queue** and **producer-consumer** with shutdown and back-pressure ([patterns](02-concurrency-patterns.md), [problems](03-concurrency-problems.md)).
- **Thread-safe LRU/TTL cache** and cache stampede protection ([problems](03-concurrency-problems.md)).
- **GIL**: what it does and does not guarantee; threads vs processes vs asyncio.
- **Thread pool sizing**, rejection policies, graceful shutdown.
- **Lock striping vs a global lock**; read-write locks and starvation.

## Practice problems (LLD links)

- [LRU Cache](../06-lld-problems/13-lru-cache.md), [Hash Map](../06-lld-problems/12-hash-map.md), [Rate Limiter](../06-lld-problems/18-rate-limiter.md)
- [Pub/Sub System](../06-lld-problems/17-pub-sub-system.md), [Job Scheduler](../06-lld-problems/36-job-scheduler.md), [Logging Framework](../06-lld-problems/05-logging-framework.md) (async appenders)
- [Parking Lot](../06-lld-problems/01-parking-lot.md) and [Movie Ticket Booking](../06-lld-problems/26-movie-ticket-booking.md) (concurrent allocation / double-booking)
- [Elevator System](../06-lld-problems/15-elevator-system.md) (shared request queue)

Related: [behavioral patterns](../04-behavioral-patterns/README.md) (Observer, Command, State are thread-safety follow-ups), [creational patterns](../02-creational-patterns/README.md) (thread-safe Singleton, Object Pool), HLD counterparts in [asynchronism](../../HLD/07-asynchronism/README.md) and [distributed locking](../../HLD/12-distributed-systems-advanced/05-distributed-locking-and-id-generation.md).
