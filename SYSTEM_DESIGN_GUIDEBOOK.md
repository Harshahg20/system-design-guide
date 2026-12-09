# The Complete System Design Guidebook
## From Beginner to Interview-Ready: HLD & LLD Mastery

---

> **Author's Note**: This guidebook is structured as a progressive learning path. Each chapter builds on the previous one. Follow the roadmap sequentially for best results. Every topic includes industry interview questions, solutions, thought processes, and companies known to ask them.
>
> **Companion Document:** For deep theory, internal mechanics, and the "why" behind every concept, read [SYSTEM_DESIGN_THEORY.md](./SYSTEM_DESIGN_THEORY.md) alongside this guide. That document explains HOW things work internally; this document teaches you WHAT to say in interviews.

---

# TABLE OF CONTENTS

- [Part I: Foundations & Interview Framework](#part-i-foundations--interview-framework)
  - [Chapter 1: What is System Design?](#chapter-1-what-is-system-design)
  - [Chapter 2: The Interview Framework (RESHADED)](#chapter-2-the-interview-framework-reshaded)
  - [Chapter 3: Back-of-the-Envelope Estimation](#chapter-3-back-of-the-envelope-estimation)
  - [Chapter 4: The Complete Learning Roadmap](#chapter-4-the-complete-learning-roadmap)
- [Part II: HLD Building Blocks](#part-ii-hld-building-blocks)
  - [Chapter 5: Networking Fundamentals](#chapter-5-networking-fundamentals)
  - [Chapter 6: Scalability & Load Balancing](#chapter-6-scalability--load-balancing)
  - [Chapter 7: Caching](#chapter-7-caching)
  - [Chapter 8: Databases & Storage](#chapter-8-databases--storage)
  - [Chapter 9: Message Queues & Asynchronous Processing](#chapter-9-message-queues--asynchronous-processing)
  - [Chapter 10: API Design](#chapter-10-api-design)
  - [Chapter 11: Microservices vs Monoliths](#chapter-11-microservices-vs-monoliths)
  - [Chapter 12: Consistent Hashing](#chapter-12-consistent-hashing)
  - [Chapter 13: CAP Theorem & PACELC](#chapter-13-cap-theorem--pacelc)
  - [Chapter 14: Rate Limiting](#chapter-14-rate-limiting)
  - [Chapter 15: CDNs & Proxies](#chapter-15-cdns--proxies)
  - [Chapter 16: Monitoring, Logging & Alerting](#chapter-16-monitoring-logging--alerting)
- [Part III: HLD Interview Problems with Solutions](#part-iii-hld-interview-problems-with-solutions)
  - [Problem 1: Design a URL Shortener (TinyURL)](#problem-1-design-a-url-shortener-tinyurl)
  - [Problem 2: Design a Social Media News Feed](#problem-2-design-a-social-media-news-feed)
  - [Problem 3: Design a Chat System (WhatsApp)](#problem-3-design-a-chat-system-whatsapp)
  - [Problem 4: Design a Video Streaming Platform (YouTube)](#problem-4-design-a-video-streaming-platform-youtube)
  - [Problem 5: Design a Ride-Sharing Service (Uber)](#problem-5-design-a-ride-sharing-service-uber)
  - [Problem 6: Design a Rate Limiter](#problem-6-design-a-rate-limiter)
  - [Problem 7: Design a Web Crawler](#problem-7-design-a-web-crawler)
  - [Problem 8: Design an Autocomplete System](#problem-8-design-an-autocomplete-system)
  - [Problem 9: Design a Notification System](#problem-9-design-a-notification-system)
  - [Problem 10: Design a Distributed Cache](#problem-10-design-a-distributed-cache)
- [Part IV: LLD Fundamentals](#part-iv-lld-fundamentals)
  - [Chapter 17: Object-Oriented Programming Deep Dive](#chapter-17-object-oriented-programming-deep-dive)
  - [Chapter 18: SOLID Principles](#chapter-18-solid-principles)
  - [Chapter 19: Design Patterns — Creational](#chapter-19-design-patterns--creational)
  - [Chapter 20: Design Patterns — Structural](#chapter-20-design-patterns--structural)
  - [Chapter 21: Design Patterns — Behavioral](#chapter-21-design-patterns--behavioral)
  - [Chapter 22: UML & Class Diagrams](#chapter-22-uml--class-diagrams)
- [Part V: LLD Interview Problems with Solutions](#part-v-lld-interview-problems-with-solutions)
  - [Problem 11: Design a Parking Lot System](#problem-11-design-a-parking-lot-system)
  - [Problem 12: Design an Elevator System](#problem-12-design-an-elevator-system)
  - [Problem 13: Design an LRU Cache](#problem-13-design-an-lru-cache)
  - [Problem 14: Design a Library Management System](#problem-14-design-a-library-management-system)
  - [Problem 15: Design a Chess Game](#problem-15-design-a-chess-game)
  - [Problem 16: Design a Movie Ticket Booking System](#problem-16-design-a-movie-ticket-booking-system)
  - [Problem 17: Design a Vending Machine](#problem-17-design-a-vending-machine)
  - [Problem 18: Design Snake & Ladder Game](#problem-18-design-snake--ladder-game)
- [Part VI: Advanced Topics](#part-vi-advanced-topics)
  - [Chapter 23: Consensus Algorithms (Paxos & Raft)](#chapter-23-consensus-algorithms-paxos--raft)
  - [Chapter 24: Distributed Transactions](#chapter-24-distributed-transactions)
  - [Chapter 25: Event-Driven Architecture & CQRS](#chapter-25-event-driven-architecture--cqrs)
  - [Chapter 26: Bloom Filters & Probabilistic Data Structures](#chapter-26-bloom-filters--probabilistic-data-structures)
  - [Chapter 27: Leader Election](#chapter-27-leader-election)
  - [Chapter 28: Designing for AI/ML Systems](#chapter-28-designing-for-aiml-systems)
- [Part VII: Interview Strategy & Resources](#part-vii-interview-strategy--resources)
  - [Chapter 29: The 45-Minute Interview Playbook](#chapter-29-the-45-minute-interview-playbook)
  - [Chapter 30: Common Mistakes & How to Avoid Them](#chapter-30-common-mistakes--how-to-avoid-them)
  - [Chapter 31: Study Plan (4-Week, 8-Week, 12-Week)](#chapter-31-study-plan-4-week-8-week-12-week)
  - [Appendix: References & Resources](#appendix-references--resources)

---

# PART I: FOUNDATIONS & INTERVIEW FRAMEWORK

---

## Chapter 1: What is System Design?

### 1.1 Definition

System Design is the process of defining the architecture, components, modules, interfaces, and data flow of a system to satisfy specified requirements. It bridges the gap between a problem statement ("build a chat app for 1 billion users") and a working solution.

System Design is divided into two major areas:

```
┌─────────────────────────────────────────────────────────┐
│                    SYSTEM DESIGN                         │
├────────────────────────┬────────────────────────────────┤
│   HIGH-LEVEL DESIGN    │     LOW-LEVEL DESIGN           │
│        (HLD)           │          (LLD)                  │
├────────────────────────┼────────────────────────────────┤
│ • Architecture         │ • Class diagrams               │
│ • Component interaction│ • Method signatures             │
│ • Data flow            │ • Design patterns               │
│ • Technology choices   │ • OOP principles                │
│ • Scalability strategy │ • Database schema               │
│ • Non-functional reqs  │ • API contracts                 │
│                        │ • Code-level decisions          │
├────────────────────────┼────────────────────────────────┤
│  "What components      │  "How does each component      │
│   do we need?"         │   work internally?"             │
└────────────────────────┴────────────────────────────────┘
```

### 1.2 Why System Design Matters

**In Interviews:**
- Required for SDE-2/Senior Engineer and above at all major companies
- Google added system design at L4 (mid-level) starting 2025
- Carries 30-50% weight in senior-level hiring decisions
- Differentiates "coders" from "engineers"

**In Practice:**
- Poor design leads to systems that can't scale, crash under load, or cost millions to maintain
- Good design enables teams to ship faster, systems to handle 10x growth, and engineers to sleep at night

### 1.3 What Interviewers Evaluate

| Dimension | Weight | What They Look For |
|-----------|--------|--------------------|
| Problem-Solving | ~30% | Asking right questions, scoping the problem, identifying constraints |
| Technical Design | ~30% | Correct use of building blocks, data modeling, API design |
| Trade-off Analysis | ~20% | Explaining WHY you chose X over Y, awareness of limitations |
| Communication | ~20% | Clarity, structure, collaboration, whiteboard/diagram skills |

### 1.4 HLD vs LLD in Interviews

```
┌─────────────────────────────────────────────────────────────────┐
│                     INTERVIEW ROUNDS                             │
├─────────────────────────────┬───────────────────────────────────┤
│     HLD Round               │        LLD / Machine Coding       │
├─────────────────────────────┼───────────────────────────────────┤
│ Duration: 45-60 minutes     │ Duration: 45-90 minutes           │
│ Medium: Whiteboard/Drawing  │ Medium: IDE / Code                │
│ Output: Architecture diagram│ Output: Working code + classes    │
│ Focus: Breadth              │ Focus: Depth                      │
│ Asked at: SDE-2+ levels     │ Asked at: SDE-1 to SDE-3          │
│                             │                                   │
│ Example: "Design Twitter"   │ Example: "Design a Parking Lot"   │
│ → Draw boxes + arrows       │ → Write classes + methods          │
│ → Discuss scaling           │ → Apply design patterns            │
│ → Talk trade-offs           │ → Handle edge cases                │
└─────────────────────────────┴───────────────────────────────────┘
```

---

## Chapter 2: The Interview Framework (RESHADED)

The RESHADED framework gives you a repeatable structure for every system design interview. Never walk into an interview without a framework.

### 2.1 The RESHADED Steps

```
R ─── Requirements         (3-5 min)   "What exactly are we building?"
E ─── Estimation            (3-5 min)   "How big is this system?"
S ─── Storage Schema        (3-5 min)   "What does the data look like?"
H ─── High-Level Design     (10-15 min) "What are the major components?"
A ─── API Design            (5 min)     "How do clients talk to our system?"
D ─── Detailed Design       (10-15 min) "Let's zoom into the hard parts"
E ─── Evaluation            (3-5 min)   "Does our design meet requirements?"
D ─── Distinctive Component (3-5 min)   "What's unique about this problem?"
```

### 2.2 Step-by-Step Breakdown

#### R — Requirements (The Most Important Step)

Always split into Functional and Non-Functional:

**Functional Requirements (FRs):** What the system DOES
- "Users can post tweets"
- "Users can follow other users"
- "Users see a personalized feed"

**Non-Functional Requirements (NFRs):** How the system BEHAVES
- Availability: 99.99% uptime
- Latency: < 200ms response time
- Consistency: Eventual vs Strong
- Scale: 500M users, 1B requests/day

**Pro Tip:** Always ask the interviewer: "Should I focus on reads or writes?" This single question reveals whether you think like a senior engineer.

#### E — Estimation (Back-of-the-Envelope)

See Chapter 3 for the complete estimation guide.

#### S — Storage Schema

Define your core entities and their relationships:
```
User:       { id, name, email, created_at }
Tweet:      { id, user_id, content, media_url, created_at }
Follow:     { follower_id, followee_id, created_at }
```

#### H — High-Level Design

Draw the architecture with major components:
```
Client → Load Balancer → API Gateway → Service Layer → Database
                                     → Cache Layer
                                     → Message Queue → Workers
```

#### A — API Design

Define the key endpoints:
```
POST   /api/v1/tweets          { content, media }
GET    /api/v1/feed?page=1     → list of tweets
POST   /api/v1/users/{id}/follow
DELETE /api/v1/users/{id}/unfollow
```

#### D — Detailed Design

Zoom into the hardest 1-2 components. This is where you show depth.

#### E — Evaluation

Check your design against each requirement:
- "Our caching layer ensures < 100ms reads ✓"
- "Redis cluster provides 99.99% availability ✓"
- "Sharding on user_id distributes load evenly ✓"

#### D — Distinctive Component

Every system has a unique challenge. Identify and solve it:
- URL Shortener → Unique ID generation at scale
- Chat System → Real-time delivery guarantees
- News Feed → Fan-out strategies

---

## Chapter 3: Back-of-the-Envelope Estimation

### 3.1 Numbers Every Engineer Must Memorize

#### Latency Reference Card

```
┌─────────────────────────────────────────────────────┐
│           LATENCY NUMBERS TO MEMORIZE                │
├─────────────────────────────────────┬───────────────┤
│ Operation                           │ Time          │
├─────────────────────────────────────┼───────────────┤
│ L1 cache reference                  │ 0.5 ns        │
│ L2 cache reference                  │ 7 ns          │
│ Main memory reference               │ 100 ns        │
│ Mutex lock/unlock                   │ 25 ns         │
│ Compress 1KB with Zippy             │ 3 μs          │
│ Send 1 KB over 1 Gbps network      │ 10 μs         │
│ Read 4 KB randomly from SSD         │ 150 μs        │
│ Read 1 MB sequentially from memory  │ 250 μs        │
│ Round trip within same datacenter   │ 500 μs        │
│ Read 1 MB sequentially from SSD     │ 1 ms          │
│ HDD disk seek                       │ 10 ms         │
│ Read 1 MB sequentially from HDD     │ 30 ms         │
│ Send packet CA → Netherlands → CA   │ 150 ms        │
├─────────────────────────────────────┴───────────────┤
│ KEY INSIGHT: Memory is 100x faster than SSD,        │
│ SSD is 30x faster than HDD, Network crosses are     │
│ extremely expensive.                                 │
└─────────────────────────────────────────────────────┘
```

#### Powers of Two (Storage)

```
┌────────┬──────────────┬────────────┐
│ Power  │ Approx Value │ Unit       │
├────────┼──────────────┼────────────┤
│ 2^10   │ 1 Thousand   │ 1 KB       │
│ 2^20   │ 1 Million    │ 1 MB       │
│ 2^30   │ 1 Billion    │ 1 GB       │
│ 2^40   │ 1 Trillion   │ 1 TB       │
│ 2^50   │ 1 Quadrillion│ 1 PB       │
└────────┴──────────────┴────────────┘
```

#### Time Conversions

```
1 day    = 86,400 seconds  ≈ 10^5 seconds
1 month  = 2.5 million seconds ≈ 2.5 × 10^6
1 year   = 30 million seconds ≈ 3 × 10^7
```

### 3.2 Estimation Framework: The 4-Step Method

**Step 1: Identify the scale**
- How many users? (DAU = Daily Active Users)
- How many requests per day?

**Step 2: Convert to per-second**
- QPS (Queries Per Second) = Daily requests / 86,400
- Peak QPS = QPS × 2 to 5 (depending on traffic pattern)

**Step 3: Estimate storage**
- Per-record size × records per day × retention period

**Step 4: Estimate bandwidth**
- QPS × average request/response size

### 3.3 Worked Example: Instagram Storage Estimation

```
Given:
- 500M DAU
- Each user uploads 1 photo every 3 days
- Average photo size: 2 MB

Photos per day:
  500M / 3 = ~167M photos/day

Daily storage:
  167M × 2 MB = 334 TB/day

Annual storage:
  334 TB × 365 = ~122 PB/year

QPS for uploads:
  167M / 86,400 ≈ 1,930 uploads/second

QPS for reads (assume 10:1 read:write):
  19,300 reads/second

Bandwidth for reads:
  19,300 × 2 MB = 38.6 GB/second
```

### 3.4 Common Interview Estimation Questions

| Question | Company | Key Calculation |
|----------|---------|-----------------|
| "How much storage does YouTube need per day?" | Google | 500 hrs video/min × 60 min × 24 hrs × avg file size |
| "How many servers for 1B daily requests?" | Amazon | QPS / server capacity (typically 10K-50K req/s) |
| "Estimate Twitter's tweet storage for 1 year" | Twitter/X | 500M tweets/day × 280 chars × 2 bytes × 365 |
| "How much bandwidth does Netflix need?" | Netflix | Concurrent streams × bitrate (5 Mbps avg) |

---

## Chapter 4: The Complete Learning Roadmap

### 4.1 Visual Roadmap

```
                    ┌──────────────────────┐
                    │   START HERE          │
                    │   (Week 1-2)          │
                    └──────────┬───────────┘
                               │
                    ┌──────────▼───────────┐
                    │  FOUNDATIONS          │
                    │  • Networking basics  │
                    │  • OS concepts        │
                    │  • Database basics    │
                    │  • Estimation skills  │
                    └──────────┬───────────┘
                               │
              ┌────────────────┼────────────────┐
              │                                  │
   ┌──────────▼───────────┐          ┌──────────▼───────────┐
   │  HLD BUILDING BLOCKS │          │  LLD FUNDAMENTALS    │
   │  (Week 3-6)          │          │  (Week 3-6)          │
   │                      │          │                      │
   │  • Load Balancing     │          │  • OOP Principles    │
   │  • Caching            │          │  • SOLID             │
   │  • Databases (deep)   │          │  • Design Patterns   │
   │  • Message Queues     │          │  • UML Diagrams      │
   │  • CAP Theorem        │          │  • Class Design      │
   │  • Consistent Hashing │          │                      │
   │  • API Design         │          │                      │
   │  • Microservices      │          │                      │
   └──────────┬───────────┘          └──────────┬───────────┘
              │                                  │
   ┌──────────▼───────────┐          ┌──────────▼───────────┐
   │  HLD PRACTICE        │          │  LLD PRACTICE        │
   │  (Week 7-10)         │          │  (Week 7-10)         │
   │                      │          │                      │
   │  • URL Shortener      │          │  • Parking Lot       │
   │  • Twitter/Feed       │          │  • Elevator System   │
   │  • Chat System        │          │  • LRU Cache         │
   │  • YouTube            │          │  • Chess Game        │
   │  • Uber               │          │  • Booking System    │
   │  • Rate Limiter       │          │  • Vending Machine   │
   └──────────┬───────────┘          └──────────┬───────────┘
              │                                  │
              └────────────────┬────────────────┘
                               │
                    ┌──────────▼───────────┐
                    │  ADVANCED TOPICS     │
                    │  (Week 11-12)        │
                    │                      │
                    │  • Consensus (Raft)   │
                    │  • Distributed Txns   │
                    │  • Event Sourcing     │
                    │  • CQRS              │
                    │  • Bloom Filters     │
                    │  • Leader Election   │
                    └──────────┬───────────┘
                               │
                    ┌──────────▼───────────┐
                    │  MOCK INTERVIEWS     │
                    │  (Ongoing)           │
                    │  Practice with peers │
                    │  Record yourself     │
                    │  Time yourself       │
                    └─────────────────────┘
```

### 4.2 HLD Roadmap (Detailed)

```
Level 1: Beginner (Weeks 1-3)
├── Networking: DNS, HTTP/HTTPS, TCP vs UDP, WebSockets
├── Client-Server Architecture
├── Vertical vs Horizontal Scaling
├── Load Balancers (Round-robin, Least Connections)
├── Databases: SQL vs NoSQL basics
└── Caching: What, Why, Where

Level 2: Intermediate (Weeks 4-6)
├── Database Deep Dive: Indexing, Replication, Sharding
├── CAP Theorem & Consistency Models
├── Consistent Hashing
├── Message Queues (Kafka, RabbitMQ)
├── API Design (REST, GraphQL, gRPC)
├── Microservices Architecture
├── CDNs & Edge Computing
└── Rate Limiting Algorithms

Level 3: Advanced (Weeks 7-10)
├── Practice 10+ HLD problems end-to-end
├── Distributed Caching (Redis Cluster)
├── Search Systems (Elasticsearch)
├── Stream Processing
├── Geo-spatial Systems
└── Real-time Systems (WebSocket, SSE, Long Polling)

Level 4: Expert (Weeks 11-12)
├── Consensus Algorithms (Paxos, Raft)
├── Distributed Transactions (2PC, Saga)
├── Event Sourcing & CQRS
├── Bloom Filters & HyperLogLog
├── Leader Election
└── AI/ML System Design
```

### 4.3 LLD Roadmap (Detailed)

```
Level 1: Beginner (Weeks 1-2)
├── OOP: Encapsulation, Inheritance, Polymorphism, Abstraction
├── Access Modifiers, Interfaces vs Abstract Classes
├── UML Class Diagrams (basic)
└── SOLID Principles (conceptual understanding)

Level 2: Intermediate (Weeks 3-5)
├── SOLID Principles (applied with code)
├── Creational Patterns: Singleton, Factory, Builder, Prototype
├── Structural Patterns: Adapter, Decorator, Facade, Proxy
├── Behavioral Patterns: Strategy, Observer, State, Command
└── Composition vs Inheritance

Level 3: Advanced (Weeks 6-8)
├── Practice 8+ LLD problems with code
├── Concurrency Patterns
├── Database Schema Design
├── API Contract Design
└── Testability & Dependency Injection

Level 4: Expert (Weeks 9-10)
├── Combine patterns in complex systems
├── Performance optimization at code level
├── Thread-safety and concurrent data structures
└── Event-driven design at code level
```

---

# PART II: HLD BUILDING BLOCKS

---

## Chapter 5: Networking Fundamentals

### 5.1 DNS (Domain Name System)

DNS is the "phonebook of the internet" — it translates human-readable domain names (google.com) into IP addresses (142.250.80.46).

```
┌──────────┐     ┌──────────┐     ┌──────────┐     ┌──────────┐
│  Browser  │────▶│  Local   │────▶│  Root    │────▶│  TLD     │
│           │     │  DNS     │     │  DNS     │     │  DNS     │
│           │     │  Resolver│     │  Server  │     │  (.com)  │
└──────────┘     └──────────┘     └──────────┘     └────┬─────┘
                                                         │
                                                   ┌─────▼─────┐
                                                   │Authoritative│
                                                   │DNS Server  │
                                                   │(google.com)│
                                                   └────────────┘

Resolution Flow:
1. Browser checks local cache
2. OS checks its cache
3. Local DNS resolver (ISP) checks cache
4. Root DNS → TLD DNS → Authoritative DNS
5. IP address returned, cached at each level
```

**Key Points for Interviews:**
- DNS uses UDP on port 53 (fast, stateless)
- DNS can be used for load balancing (DNS round-robin)
- TTL (Time-To-Live) controls how long results are cached
- DNS failures can take down entire services (2016 Dyn attack)

### 5.2 HTTP/HTTPS

```
HTTP Request Lifecycle:

Client                                  Server
  │                                       │
  │──── TCP Handshake (SYN/SYN-ACK/ACK) ──▶│
  │                                       │
  │──── TLS Handshake (if HTTPS) ─────────▶│
  │                                       │
  │──── HTTP Request ─────────────────────▶│
  │     GET /api/users HTTP/1.1            │
  │     Host: api.example.com              │
  │     Authorization: Bearer xxx          │
  │                                       │
  │◀──── HTTP Response ───────────────────│
  │      200 OK                            │
  │      Content-Type: application/json    │
  │      {"users": [...]}                  │
  │                                       │

HTTP Methods:
  GET    → Read (idempotent)
  POST   → Create
  PUT    → Full Update (idempotent)
  PATCH  → Partial Update
  DELETE → Remove (idempotent)

Status Codes to Know:
  200 OK           │ 400 Bad Request
  201 Created      │ 401 Unauthorized
  204 No Content   │ 403 Forbidden
  301 Moved Perm.  │ 404 Not Found
  302 Found (temp) │ 429 Too Many Requests
  304 Not Modified │ 500 Internal Server Error
                   │ 503 Service Unavailable
```

### 5.3 TCP vs UDP

```
┌─────────────────────────┬─────────────────────────┐
│         TCP             │          UDP             │
├─────────────────────────┼─────────────────────────┤
│ Connection-oriented     │ Connectionless           │
│ Reliable delivery       │ Best-effort delivery     │
│ Ordered packets         │ No ordering guarantee    │
│ Flow control            │ No flow control          │
│ Slower (handshake)      │ Faster (no handshake)    │
│ Higher overhead         │ Lower overhead           │
├─────────────────────────┼─────────────────────────┤
│ Use: HTTP, Email,       │ Use: Video streaming,    │
│ File transfer, Database │ Gaming, DNS, VoIP        │
└─────────────────────────┴─────────────────────────┘
```

### 5.4 WebSockets, Long Polling, and SSE

```
┌─────────────────────────────────────────────────────────┐
│          REAL-TIME COMMUNICATION PATTERNS                │
├──────────────┬──────────────┬───────────────────────────┤
│ Long Polling │     SSE      │      WebSockets           │
├──────────────┼──────────────┼───────────────────────────┤
│ Client sends │ Server pushes│ Full-duplex persistent    │
│ request,     │ events over  │ connection                │
│ server holds │ single HTTP  │                           │
│ until data   │ connection   │ Both sides can send       │
│ is available │              │ messages anytime          │
│              │ One-way:     │                           │
│ Reconnects   │ Server→Client│ Two-way:                  │
│ after each   │              │ Client↔Server             │
│ response     │              │                           │
├──────────────┼──────────────┼───────────────────────────┤
│ Simple       │ Good for     │ Best for chat, gaming,    │
│ compatibility│ notifications│ real-time collaboration   │
│              │ live feeds   │                           │
│ Wasteful     │ Not for      │ Complex connection mgmt   │
│ (many conns) │ bidirectional│ More server resources     │
└──────────────┴──────────────┴───────────────────────────┘
```

### Interview Question (Networking)

> **Q: "How does a browser load google.com? Walk me through every step."**
> **Asked at:** Google, Amazon, Microsoft
>
> **Solution & Thought Process:**
> 1. User types "google.com" → Browser checks HSTS list for HTTPS redirect
> 2. DNS Resolution: Browser cache → OS cache → Router cache → ISP DNS → Root → TLD → Authoritative
> 3. TCP connection: 3-way handshake (SYN, SYN-ACK, ACK)
> 4. TLS handshake: Client Hello, Server Hello + cert, Key exchange, Finished
> 5. HTTP GET / sent over encrypted channel
> 6. Server processes request, returns HTML
> 7. Browser parses HTML, discovers CSS/JS/image resources
> 8. Browser makes parallel requests for sub-resources (typically 6 connections per domain)
> 9. CSS parsed → CSSOM built, JS executed, DOM built
> 10. Render tree constructed → Layout → Paint → Composite
>
> **Key Insight:** This question tests breadth. Mention DNS, TCP, TLS, HTTP, rendering. Going deep on any one area shows senior thinking.

---

## Chapter 6: Scalability & Load Balancing

### 6.1 Vertical vs Horizontal Scaling

```
VERTICAL SCALING (Scale Up)              HORIZONTAL SCALING (Scale Out)
┌─────────────────────┐                  ┌───────┐ ┌───────┐ ┌───────┐
│                     │                  │Server │ │Server │ │Server │
│   BIGGER SERVER     │                  │  1    │ │  2    │ │  3    │
│                     │                  │ 8 CPU │ │ 8 CPU │ │ 8 CPU │
│   64 CPU            │                  │ 16 GB │ │ 16 GB │ │ 16 GB │
│   512 GB RAM        │                  └───────┘ └───────┘ └───────┘
│   10 TB SSD         │
│                     │                  Pros:
└─────────────────────┘                  ✓ Linear scalability
                                         ✓ No single point of failure
Pros:                                    ✓ Cost-effective (commodity hardware)
✓ Simple (no code changes)              ✓ Theoretically unlimited
✓ No distributed complexity
                                         Cons:
Cons:                                    ✗ Distributed system complexity
✗ Hardware limits (can't scale forever)  ✗ Data consistency challenges
✗ Single point of failure               ✗ Network latency between nodes
✗ Expensive at high end                  ✗ More complex deployment
✗ Downtime during upgrade
```

### 6.2 Load Balancing

A load balancer distributes incoming requests across multiple servers to ensure no single server is overwhelmed.

```
                    ┌─────────────────┐
    Clients ───────▶│  LOAD BALANCER  │
                    └────────┬────────┘
                             │
              ┌──────────────┼──────────────┐
              ▼              ▼              ▼
         ┌────────┐    ┌────────┐    ┌────────┐
         │Server 1│    │Server 2│    │Server 3│
         │ (25%)  │    │ (40%)  │    │ (35%)  │
         └────────┘    └────────┘    └────────┘

Load Balancing Algorithms:
┌────────────────────────────────────────────────────────┐
│ Algorithm          │ How it works      │ Best for      │
├────────────────────┼───────────────────┼───────────────┤
│ Round Robin        │ Rotate sequentially│ Equal servers │
│ Weighted RR        │ Proportional to   │ Mixed capacity│
│                    │ server weight     │               │
│ Least Connections  │ Send to server    │ Varying req   │
│                    │ with fewest conns │ durations     │
│ IP Hash            │ Hash client IP    │ Session       │
│                    │ to pick server    │ stickiness    │
│ Least Response Time│ Fastest server    │ Performance   │
│                    │ gets next request │ sensitive     │
│ Random             │ Random selection  │ Simple setups │
└────────────────────┴───────────────────┴───────────────┘
```

#### Layer 4 vs Layer 7 Load Balancing

```
┌─────────────────────────────────────────────────────────┐
│  LAYER 4 (Transport)         │  LAYER 7 (Application)  │
├──────────────────────────────┼─────────────────────────┤
│  Operates on TCP/UDP         │  Operates on HTTP       │
│  Faster (no payload inspect) │  Smarter (reads headers)│
│  Can't route by content      │  Can route by URL path  │
│  Can't do SSL termination    │  SSL termination        │
│  Simple NAT-based            │  Content-based routing  │
│                              │                         │
│  Example: AWS NLB            │  Example: AWS ALB,      │
│                              │  Nginx, HAProxy         │
└──────────────────────────────┴─────────────────────────┘

Layer 7 Routing Example:
  /api/*     → API servers
  /images/*  → Image servers
  /video/*   → Video servers
  /static/*  → CDN
```

#### Load Balancer Placement

```
┌────────┐     ┌─────┐     ┌─────────┐     ┌─────┐     ┌──────────┐
│Clients │────▶│ LB1 │────▶│ Web     │────▶│ LB2 │────▶│ App      │
│        │     │     │     │ Servers │     │     │     │ Servers  │
└────────┘     └─────┘     └─────────┘     └─────┘     └────┬─────┘
                                                             │
                                                        ┌────▼────┐
                                                        │   LB3   │
                                                        └────┬────┘
                                                    ┌────────┼────────┐
                                                    ▼        ▼        ▼
                                               ┌──────┐┌──────┐┌──────┐
                                               │ DB1  ││ DB2  ││ DB3  │
                                               │Master││Slave ││Slave │
                                               └──────┘└──────┘└──────┘
```

### Interview Question (Scalability)

> **Q: "Your application is getting 10x more traffic than expected. How do you handle it?"**
> **Asked at:** Amazon, Netflix, Uber, LinkedIn
>
> **Solution & Thought Process:**
>
> **Immediate (minutes):**
> 1. Auto-scale horizontally — add more application server instances
> 2. Enable CDN caching for static assets
> 3. Turn on database read replicas if not already active
>
> **Short-term (hours):**
> 4. Add Redis/Memcached caching for hot database queries
> 5. Implement rate limiting to protect the system
> 6. Set up a message queue to buffer non-critical writes
>
> **Medium-term (days):**
> 7. Database sharding for write-heavy tables
> 8. Denormalize frequently joined data
> 9. Move to microservices for independently scalable components
>
> **Long-term (weeks):**
> 10. Geo-distributed deployment with regional load balancing
> 11. Event-driven architecture for asynchronous processing
> 12. Performance profiling and code-level optimization
>
> **Key Insight:** The interviewer wants to see you think in layers — immediate vs long-term, and cost-effectiveness. Don't jump straight to "shard the database."

---

## Chapter 7: Caching

### 7.1 What is Caching?

Caching stores copies of frequently accessed data in a faster storage layer to reduce latency and database load.

```
WITHOUT CACHE:                           WITH CACHE:
Client → Server → Database               Client → Server → Cache (HIT!) → Return
         (every request hits DB)                            │
         Latency: 50-200ms                         Cache MISS ↓
                                                    Database → Store in Cache
                                                    Latency: 1-5ms (cache hit)
```

### 7.2 Caching Layers

```
┌──────────────────────────────────────────────────────────────┐
│                     CACHING LAYERS                            │
├──────────────────────────────────────────────────────────────┤
│                                                               │
│  ┌─────────┐   ┌─────────┐   ┌──────────┐   ┌─────────────┐│
│  │ Browser │──▶│   CDN   │──▶│ App-Level│──▶│  Database   ││
│  │ Cache   │   │ Cache   │   │  Cache   │   │  Query Cache││
│  │         │   │         │   │ (Redis)  │   │             ││
│  │ HTML,CSS│   │ Static  │   │          │   │ Query result││
│  │ JS, API │   │ assets, │   │ Session, │   │ caching     ││
│  │ responses│  │ images  │   │ API resp,│   │             ││
│  │         │   │         │   │ computed │   │             ││
│  └─────────┘   └─────────┘   └──────────┘   └─────────────┘│
│                                                               │
│  FASTEST ◄────────────────────────────────── SLOWEST         │
│  (local)                                    (database)       │
└──────────────────────────────────────────────────────────────┘
```

### 7.3 Cache Strategies

```
┌──────────────────────────────────────────────────────────────┐
│                  CACHE-ASIDE (Lazy Loading)                    │
├──────────────────────────────────────────────────────────────┤
│                                                               │
│  1. App checks cache                                         │
│  2. MISS → Query database                                    │
│  3. Store result in cache                                    │
│  4. Return to client                                         │
│                                                               │
│  App ──▶ Cache ──(miss)──▶ Database                          │
│   │         │                  │                              │
│   │    (hit) return            │                              │
│   │◀────────┘        store ◀──┘                              │
│                                                               │
│  Pros: Only caches what's needed                             │
│  Cons: Cache miss = 3 trips (cache + DB + write to cache)    │
│  Used by: Most web applications                              │
└──────────────────────────────────────────────────────────────┘

┌──────────────────────────────────────────────────────────────┐
│                  WRITE-THROUGH                                │
├──────────────────────────────────────────────────────────────┤
│                                                               │
│  1. App writes to cache AND database simultaneously          │
│  2. Read always from cache                                   │
│                                                               │
│  App ──write──▶ Cache ──write──▶ Database                    │
│   │◀──read─────┘                                             │
│                                                               │
│  Pros: Cache always consistent with DB                       │
│  Cons: Write latency (2 writes), caches data that may        │
│        never be read                                         │
│  Used by: DynamoDB Accelerator (DAX)                         │
└──────────────────────────────────────────────────────────────┘

┌──────────────────────────────────────────────────────────────┐
│                  WRITE-BEHIND (Write-Back)                    │
├──────────────────────────────────────────────────────────────┤
│                                                               │
│  1. App writes to cache only                                 │
│  2. Cache asynchronously writes to database                  │
│                                                               │
│  App ──write──▶ Cache ──(async)──▶ Database                  │
│                                                               │
│  Pros: Very fast writes                                      │
│  Cons: Risk of data loss if cache fails before DB write      │
│  Used by: Write-heavy systems, gaming leaderboards           │
└──────────────────────────────────────────────────────────────┘
```

### 7.4 Cache Eviction Policies

```
┌────────────────────────────────────────────────────────┐
│ Policy │ Description              │ Use Case           │
├────────┼──────────────────────────┼────────────────────┤
│ LRU    │ Least Recently Used      │ General purpose    │
│        │ Evict oldest accessed    │ (most common)      │
│ LFU    │ Least Frequently Used    │ Popularity-based   │
│        │ Evict least accessed     │ content            │
│ FIFO   │ First In First Out       │ Simple, predictable│
│ TTL    │ Time-To-Live             │ Time-sensitive data│
│        │ Expire after duration    │ sessions, tokens   │
│ Random │ Random eviction          │ When access pattern│
│        │                          │ is unpredictable   │
└────────┴──────────────────────────┴────────────────────┘
```

### 7.5 Cache Problems

```
CACHE STAMPEDE (Thundering Herd):
  Problem: Popular cache key expires → thousands of requests hit DB
  Solution: Mutex/lock on cache miss — only one thread refreshes
            OR use "early expiration" with jitter

CACHE PENETRATION:
  Problem: Requests for keys that DON'T exist → always miss cache → hit DB
  Solution: Cache empty results with short TTL
            OR use Bloom Filter to check existence first

CACHE AVALANCHE:
  Problem: Many cache keys expire at the same time → massive DB load
  Solution: Add random jitter to TTL values
            e.g., TTL = base_ttl + random(0, 300 seconds)
```

### Interview Question (Caching)

> **Q: "Design a caching strategy for an e-commerce product page that gets 100K views/second."**
> **Asked at:** Amazon, Flipkart, Walmart Labs
>
> **Solution & Thought Process:**
>
> **Layer 1 — CDN:** Cache static assets (images, CSS, JS) at edge locations. TTL: 24 hours.
>
> **Layer 2 — Application Cache (Redis):**
> - Product details (name, description, specs): TTL 1 hour
> - Price and availability: TTL 30 seconds (more volatile)
> - Reviews aggregate: TTL 5 minutes
>
> **Layer 3 — Local In-Memory Cache (per server):**
> - Top 1000 products cached locally using Caffeine/Guava
> - TTL: 60 seconds
> - Eliminates Redis network round-trip for hot items
>
> **Invalidation Strategy:**
> - Price changes → Pub/Sub notification → invalidate across all nodes
> - Product updates → Write-through to Redis
> - Use cache versioning (product:v2:12345) for atomic updates
>
> **Key Insight:** Layer your caching. Don't put everything in Redis. The fastest cache is the one closest to the user (browser > CDN > local memory > Redis > DB).

---

## Chapter 8: Databases & Storage

### 8.1 SQL vs NoSQL

```
┌────────────────────────────┬────────────────────────────────┐
│         SQL (Relational)   │       NoSQL (Non-Relational)   │
├────────────────────────────┼────────────────────────────────┤
│ Structured schema          │ Flexible/schemaless            │
│ ACID transactions          │ BASE (eventual consistency)    │
│ Joins supported            │ Denormalized data              │
│ Vertical scaling primarily │ Horizontal scaling built-in    │
│ Strong consistency         │ Tunable consistency            │
│                            │                                │
│ Examples:                  │ Types:                         │
│ • PostgreSQL               │ • Key-Value: Redis, DynamoDB   │
│ • MySQL                    │ • Document: MongoDB, CouchDB   │
│ • Oracle                   │ • Column: Cassandra, HBase     │
│ • SQL Server               │ • Graph: Neo4j, Amazon Neptune │
├────────────────────────────┼────────────────────────────────┤
│ Best for:                  │ Best for:                      │
│ • Financial transactions   │ • Social networks (graph)      │
│ • E-commerce orders        │ • Real-time analytics          │
│ • User accounts            │ • IoT sensor data              │
│ • Inventory management     │ • Content management           │
│ • Complex queries/joins    │ • Session storage              │
│ • Data integrity critical  │ • High write throughput        │
└────────────────────────────┴────────────────────────────────┘
```

### 8.2 ACID vs BASE

```
ACID (SQL Databases):
  A - Atomicity:    All or nothing. Transaction fully completes or fully rolls back.
  C - Consistency:  Database moves from one valid state to another.
  I - Isolation:    Concurrent transactions don't interfere with each other.
  D - Durability:   Committed data survives crashes (written to disk).

BASE (NoSQL Databases):
  BA - Basically Available: System guarantees availability (may serve stale data)
  S  - Soft state:          State may change over time even without input
  E  - Eventually consistent: System will become consistent given enough time

When to use ACID: Bank transfers, order processing, inventory management
When to use BASE: Social media feeds, analytics, recommendation engines
```

### 8.3 Database Replication

```
MASTER-SLAVE REPLICATION:

  ┌────────────┐    writes    ┌────────────┐
  │   Client   │─────────────▶│   Master   │
  │            │              │   (Write)  │
  └────────────┘              └─────┬──────┘
                                    │ replication
                          ┌─────────┼─────────┐
                          ▼         ▼         ▼
                     ┌────────┐┌────────┐┌────────┐
                     │ Slave 1││ Slave 2││ Slave 3│
                     │ (Read) ││ (Read) ││ (Read) │
                     └────────┘└────────┘└────────┘
                          ▲         ▲         ▲
                          └─────────┼─────────┘
                                    │
  ┌────────────┐     reads    ┌─────┴──────┐
  │   Client   │─────────────▶│ Read LB    │
  └────────────┘              └────────────┘

  Pros: Read scalability, redundancy
  Cons: Write bottleneck (single master), replication lag

MASTER-MASTER REPLICATION:

  ┌──────────┐ ◀─── replication ───▶ ┌──────────┐
  │ Master 1 │                        │ Master 2 │
  │ (R + W)  │                        │ (R + W)  │
  └──────────┘                        └──────────┘

  Pros: Write scalability, no single point of failure
  Cons: Conflict resolution complexity, eventual consistency
```

### 8.4 Database Sharding (Partitioning)

```
SHARDING: Splitting data across multiple database instances

HORIZONTAL SHARDING (most common):
  Rows are distributed across shards based on a shard key

  Shard Key: user_id
  ┌──────────────┐  ┌──────────────┐  ┌──────────────┐
  │   Shard 1    │  │   Shard 2    │  │   Shard 3    │
  │ user_id 1-1M │  │ user_id 1M-2M│  │ user_id 2M+  │
  └──────────────┘  └──────────────┘  └──────────────┘

Sharding Strategies:
┌─────────────────────────────────────────────────────────────┐
│ Strategy          │ Method              │ Trade-off         │
├───────────────────┼─────────────────────┼───────────────────┤
│ Range-based       │ user_id 1-1M → S1   │ Hot spots if      │
│                   │ user_id 1M-2M → S2  │ ranges are uneven │
│ Hash-based        │ hash(user_id) % N   │ Even distribution │
│                   │ → shard number      │ Hard to range query│
│ Geo-based         │ US users → S1       │ Data locality     │
│                   │ EU users → S2       │ Cross-region joins│
│ Directory-based   │ Lookup table maps   │ Flexible but      │
│                   │ key → shard         │ lookup overhead   │
└───────────────────┴─────────────────────┴───────────────────┘

Challenges:
  • Cross-shard queries (JOINs across shards are expensive)
  • Resharding when adding new shards
  • Hotspots (celebrity problem: one shard gets too much traffic)
  • Referential integrity across shards
```

### 8.5 Database Indexing

```
WITHOUT INDEX:                         WITH INDEX (B-Tree):
┌─────────────────────┐               ┌─────────────────────┐
│ Scan every row      │               │ Binary search tree  │
│ O(n) lookup         │               │ O(log n) lookup     │
│                     │               │                     │
│ 1M rows = 1M ops    │               │ 1M rows = 20 ops    │
└─────────────────────┘               └─────────────────────┘

Index Types:
  B-Tree Index:   Default. Good for range queries and equality. O(log n).
  Hash Index:     O(1) equality lookups. Cannot do range queries.
  Full-Text:      For text search (LIKE '%keyword%')
  Composite:      Multiple columns. Order matters! (a, b, c)
  Covering:       Index contains all columns needed — no table lookup

Trade-off: Indexes speed up reads but slow down writes
           (every INSERT/UPDATE must also update indexes)
```

### Interview Question (Databases)

> **Q: "You have a table with 500 million rows and queries are taking 30 seconds. How do you optimize?"**
> **Asked at:** Google, Amazon, Microsoft, Oracle, Uber
>
> **Solution & Thought Process:**
>
> **Step 1: Analyze** — Run EXPLAIN/EXPLAIN ANALYZE on slow queries to see if they're doing full table scans
>
> **Step 2: Indexing** — Add indexes on WHERE, JOIN, ORDER BY columns. Use composite indexes for multi-column filters
>
> **Step 3: Query Optimization** — Rewrite N+1 queries, avoid SELECT *, use pagination (LIMIT/OFFSET or cursor-based)
>
> **Step 4: Denormalization** — Pre-compute frequently joined data. Store computed aggregates
>
> **Step 5: Caching** — Cache hot query results in Redis. Invalidate on writes
>
> **Step 6: Read Replicas** — Route read queries to replicas to reduce master load
>
> **Step 7: Partitioning** — Partition by date (time-series data) or by region. Archive old data
>
> **Step 8: Sharding** — If single-machine limits reached, shard by a good partition key
>
> **Step 9: Materialized Views** — Pre-compute complex aggregations
>
> **Step 10: Consider different DB** — If access pattern is simple key-value, move to DynamoDB/Cassandra
>
> **Key Insight:** Always start with EXPLAIN before changing anything. 80% of slow queries are fixed by proper indexing.

---

## Chapter 9: Message Queues & Asynchronous Processing

### 9.1 Why Message Queues?

```
SYNCHRONOUS (without queue):
  Client → API → Process → Database → Return
  Problem: If processing takes 30 seconds, client waits 30 seconds

ASYNCHRONOUS (with queue):
  Client → API → Queue → Return immediately (202 Accepted)
                   │
                   └──▶ Worker → Process → Database
  Client can poll for status or receive webhook/notification
```

### 9.2 Message Queue Architecture

```
┌──────────┐     ┌─────────────────────┐     ┌──────────┐
│ Producer │────▶│    MESSAGE QUEUE     │────▶│ Consumer │
│ (Sender) │     │                     │     │ (Worker) │
└──────────┘     │  ┌───┬───┬───┬───┐  │     └──────────┘
                 │  │ M4│ M3│ M2│ M1│  │
                 │  └───┴───┴───┴───┘  │
                 │     FIFO order      │
                 └─────────────────────┘

Key Concepts:
  Topic:     Named channel for messages (e.g., "order-events")
  Partition: Subdivision of a topic for parallelism
  Offset:    Position of a message in a partition
  Consumer Group: Set of consumers that share work
```

### 9.3 Kafka vs RabbitMQ vs SQS

```
┌──────────────┬─────────────────┬─────────────────┬──────────────┐
│              │     Kafka       │   RabbitMQ      │   AWS SQS    │
├──────────────┼─────────────────┼─────────────────┼──────────────┤
│ Model        │ Distributed log │ Message broker  │ Managed queue│
│ Ordering     │ Per partition   │ Per queue       │ Best effort  │
│ Throughput   │ Millions/sec    │ Thousands/sec   │ Thousands/sec│
│ Retention    │ Configurable    │ Until consumed  │ 14 days max  │
│              │ (days/forever)  │                 │              │
│ Replay       │ Yes (re-read    │ No              │ No           │
│              │ from offset)    │                 │              │
│ Delivery     │ At-least-once   │ At-least-once   │ At-least-once│
│ Best for     │ Event streaming │ Task queues     │ Simple async │
│              │ data pipelines  │ RPC patterns    │ cloud-native │
│ Used by      │ LinkedIn, Uber  │ Many startups   │ AWS apps     │
│              │ Netflix         │                 │              │
└──────────────┴─────────────────┴─────────────────┴──────────────┘
```

### 9.4 Common Patterns

```
PUBLISH-SUBSCRIBE (Pub/Sub):
  One message → Multiple consumers
  ┌──────────┐     ┌───────┐     ┌──────────────┐
  │ Producer │────▶│ Topic │────▶│ Consumer A   │ (Email service)
  └──────────┘     │       │────▶│ Consumer B   │ (SMS service)
                   │       │────▶│ Consumer C   │ (Push notification)
                   └───────┘

WORK QUEUE (Competing Consumers):
  One message → One consumer (load distribution)
  ┌──────────┐     ┌───────┐     ┌──────────────┐
  │ Producer │────▶│ Queue │────▶│ Worker 1     │
  └──────────┘     │       │────▶│ Worker 2     │ (only one processes each msg)
                   │       │────▶│ Worker 3     │
                   └───────┘

DEAD LETTER QUEUE (DLQ):
  Failed messages → Separate queue for investigation
  ┌───────┐     ┌────────┐     ┌────────┐
  │ Queue │────▶│ Worker │──X──│  DLQ   │ (after N retries)
  └───────┘     └────────┘     └────────┘
```

### Interview Question (Message Queues)

> **Q: "How would you design a system that processes 10 million orders per day with guaranteed delivery?"**
> **Asked at:** Amazon, Uber, Stripe, Shopify
>
> **Solution & Thought Process:**
>
> QPS: 10M / 86400 ≈ 116 orders/second, peak ≈ 500/sec
>
> **Architecture:**
> 1. API Gateway receives order → validates → publishes to Kafka topic "orders"
> 2. Kafka partitioned by order_id (ensures ordering per order)
> 3. Order Processing consumers: validate inventory, charge payment, update DB
> 4. On success → publish to "order-confirmed" topic
> 5. Notification consumers → send email/SMS/push
> 6. Failed messages → retry with exponential backoff → DLQ after 3 attempts
>
> **Guarantees:**
> - At-least-once delivery (Kafka acks=all)
> - Idempotent processing (order_id as dedup key)
> - Transaction outbox pattern for DB + message atomicity
>
> **Key Insight:** "Guaranteed delivery" really means at-least-once + idempotent processing. True exactly-once is extremely hard in distributed systems.

---

## Chapter 10: API Design

### 10.1 REST vs GraphQL vs gRPC

```
┌──────────────┬─────────────────┬─────────────────┬──────────────────┐
│              │      REST       │    GraphQL      │     gRPC         │
├──────────────┼─────────────────┼─────────────────┼──────────────────┤
│ Protocol     │ HTTP            │ HTTP            │ HTTP/2           │
│ Format       │ JSON            │ JSON            │ Protocol Buffers │
│ Typing       │ Loose           │ Strong schema   │ Strong (proto)   │
│ Endpoints    │ Multiple        │ Single endpoint │ Service methods  │
│              │ /users, /posts  │ /graphql        │                  │
│ Over-fetch   │ Common problem  │ Client chooses  │ Not applicable   │
│              │                 │ exact fields    │                  │
│ Under-fetch  │ Multiple calls  │ Single query    │ Not applicable   │
│ Performance  │ Good            │ Variable        │ Excellent        │
│ Streaming    │ Limited         │ Subscriptions   │ Built-in         │
│ Best for     │ Public APIs     │ Complex UIs     │ Internal μsvc   │
│              │ Simple CRUD     │ Mobile apps     │ Low latency      │
│ Used by      │ Most companies  │ Facebook,       │ Google, Netflix  │
│              │                 │ GitHub, Shopify │                  │
└──────────────┴─────────────────┴─────────────────┴──────────────────┘
```

### 10.2 REST API Best Practices

```
GOOD REST API DESIGN:

  Resources (nouns, not verbs):
    GET    /api/v1/users              → List users
    GET    /api/v1/users/123          → Get user 123
    POST   /api/v1/users              → Create user
    PUT    /api/v1/users/123          → Update user 123
    DELETE /api/v1/users/123          → Delete user 123

  Nested resources:
    GET    /api/v1/users/123/orders   → Get orders for user 123
    POST   /api/v1/users/123/orders   → Create order for user 123

  Filtering, Sorting, Pagination:
    GET /api/v1/products?category=electronics&sort=-price&page=2&limit=20

  Versioning:
    /api/v1/...  (URL-based, most common)
    Accept: application/vnd.api.v1+json  (header-based)

  Error Responses:
    {
      "error": {
        "code": "VALIDATION_ERROR",
        "message": "Email is required",
        "details": [{"field": "email", "message": "cannot be empty"}]
      }
    }

BAD API DESIGN:
  GET /api/getUsers          ← verb in URL
  POST /api/deleteUser/123   ← wrong method
  GET /api/users?action=delete&id=123  ← side effects on GET
```

### 10.3 Pagination Strategies

```
OFFSET-BASED:
  GET /items?page=5&limit=20
  SQL: SELECT * FROM items LIMIT 20 OFFSET 80
  Problem: Slow for large offsets (DB scans and discards rows)

CURSOR-BASED (Recommended for large datasets):
  GET /items?cursor=eyJpZCI6MTAwfQ&limit=20
  SQL: SELECT * FROM items WHERE id > 100 LIMIT 20
  Cursor = encoded last_seen_id
  Pros: Consistent performance regardless of page number
  Cons: Can't jump to arbitrary page

KEYSET PAGINATION:
  GET /items?after_id=100&limit=20
  Similar to cursor but explicit
```

### Interview Question (API Design)

> **Q: "Design the API for a Twitter-like social media platform."**
> **Asked at:** Twitter/X, Meta, Google, LinkedIn
>
> **Solution:**
> ```
> # Authentication
> POST   /api/v1/auth/register       { email, password, username }
> POST   /api/v1/auth/login          { email, password } → { token }
>
> # Tweets
> POST   /api/v1/tweets              { content, media_ids[] }
> GET    /api/v1/tweets/:id
> DELETE /api/v1/tweets/:id
> POST   /api/v1/tweets/:id/retweet
> POST   /api/v1/tweets/:id/like
> DELETE /api/v1/tweets/:id/like
> GET    /api/v1/tweets/:id/replies?cursor=x&limit=20
>
> # Feed
> GET    /api/v1/feed?cursor=x&limit=20
> GET    /api/v1/users/:id/tweets?cursor=x&limit=20
>
> # Users
> GET    /api/v1/users/:id
> PUT    /api/v1/users/:id           { bio, avatar }
> POST   /api/v1/users/:id/follow
> DELETE /api/v1/users/:id/follow
> GET    /api/v1/users/:id/followers?cursor=x&limit=20
> GET    /api/v1/users/:id/following?cursor=x&limit=20
>
> # Search
> GET    /api/v1/search?q=keyword&type=tweets|users&cursor=x
> ```
>
> **Thought Process:** Use nouns for resources, cursor-based pagination for infinite scroll, idempotent operations where possible, and proper HTTP status codes. Rate limit all endpoints.

---

## Chapter 11: Microservices vs Monoliths

### 11.1 Architecture Comparison

```
MONOLITH:                              MICROSERVICES:
┌───────────────────────┐              ┌────────┐ ┌────────┐ ┌────────┐
│                       │              │ User   │ │ Order  │ │ Payment│
│    SINGLE             │              │Service │ │Service │ │Service │
│    APPLICATION        │              │        │ │        │ │        │
│                       │              │ Own DB │ │ Own DB │ │ Own DB │
│  Users + Orders +     │              └───┬────┘ └───┬────┘ └───┬────┘
│  Payments + Search +  │                  │          │          │
│  Notifications        │              ┌───▼──────────▼──────────▼────┐
│                       │              │       API Gateway / Mesh     │
│   SINGLE DATABASE     │              └──────────────────────────────┘
└───────────────────────┘

COMPARISON:
┌───────────────────┬──────────────────┬──────────────────────┐
│                   │    Monolith      │    Microservices     │
├───────────────────┼──────────────────┼──────────────────────┤
│ Deployment        │ All or nothing   │ Independent deploy   │
│ Scaling           │ Entire app       │ Per-service scaling  │
│ Tech Stack        │ Single           │ Polyglot possible    │
│ Team Structure    │ Single team      │ Team per service     │
│ Complexity        │ Simple initially │ Complex from start   │
│ Data Consistency  │ Easy (one DB)    │ Hard (distributed)   │
│ Testing           │ Straightforward  │ Integration testing  │
│ Failure Impact    │ Total outage     │ Partial degradation  │
│ Development Speed │ Fast initially   │ Fast at scale        │
│                   │ Slow at scale    │                      │
│ Best for          │ Startups, MVPs   │ Large orgs, complex  │
│                   │ Small teams      │ domains, >50 devs    │
└───────────────────┴──────────────────┴──────────────────────┘
```

### 11.2 Service Communication Patterns

```
SYNCHRONOUS:
  REST/gRPC calls between services
  Service A ──HTTP──▶ Service B ──HTTP──▶ Service C
  Risk: Cascading failures, tight coupling

ASYNCHRONOUS (Event-Driven):
  Services communicate via events
  Service A ──event──▶ Message Broker ──event──▶ Service B
                                      ──event──▶ Service C
  Benefits: Loose coupling, resilience, eventual consistency

SAGA PATTERN (Distributed Transactions):
  Order Service → Payment Service → Inventory Service
       │                │                  │
       │   If payment   │   If inventory   │
       │   fails ───────│── compensate ◀───│
       │                │                  │
  Choreography: Each service listens for events
  Orchestration: Central coordinator manages the flow
```

### Interview Question (Architecture)

> **Q: "When would you choose microservices over a monolith, and vice versa?"**
> **Asked at:** Netflix, Amazon, Google, Uber
>
> **Answer Framework:**
>
> **Choose Monolith when:**
> - Early stage startup (speed to market)
> - Small team (< 10 engineers)
> - Simple domain
> - Need strong data consistency
>
> **Choose Microservices when:**
> - Multiple independent teams
> - Different parts need different scaling (10x reads on search, 1x writes on orders)
> - Different parts need different tech stacks
> - Need independent deployment and failure isolation
>
> **Key Insight:** "Start with a monolith, extract microservices as you grow." — Martin Fowler. Netflix started as a monolith. Amazon started as a monolith. Premature microservices is a common anti-pattern.

---

## Chapter 12: Consistent Hashing

### 12.1 The Problem

```
NAIVE HASHING:
  server = hash(key) % N

  With 4 servers:
  hash("user:123") % 4 = 2  → Server 2
  hash("user:456") % 4 = 0  → Server 0

  PROBLEM: Adding or removing a server changes N
  hash("user:123") % 5 = 3  → Server 3 (MOVED!)
  hash("user:456") % 5 = 1  → Server 1 (MOVED!)

  Almost ALL keys get remapped → cache invalidation storm
```

### 12.2 How Consistent Hashing Works

```
CONSISTENT HASHING:
  Arrange hash space as a ring (0 to 2^32)

                    0
                    │
            S1 ─────┤
           /        │
          /         │        S3
         /          │       /
  270 ──┤           ├──── 90
         \          │     /
          \         │    /
           \        │   S2
            S4 ─────┤
                    │
                   180

  Rule: A key is assigned to the FIRST server encountered
        going CLOCKWISE from the key's position on the ring.

  Adding a server (S5):
  - Only keys between S4 and S5 get remapped
  - All other keys stay on the same server
  - Impact: ~K/N keys move (K=total keys, N=servers)

VIRTUAL NODES (Vnodes):
  Problem: With few servers, distribution can be uneven
  Solution: Each physical server gets multiple positions on the ring

                    0
              S1a ──┤── S3b
             /      │     \
   S2c ────┤        │      ├── S1b
            │       │      │
  270 ──────┤       ├──── 90
            │       │      │
   S3a ────┤        │      ├── S2a
             \      │     /
              S1c ──┤── S2b
                   180

  Typically 100-200 virtual nodes per physical server
  Results in very even distribution
```

### 12.3 Where It's Used

- **Distributed caches:** Redis Cluster, Memcached
- **Databases:** Amazon DynamoDB, Apache Cassandra
- **Load balancing:** Consistent hashing-based LB
- **CDNs:** Content distribution

### Interview Question (Consistent Hashing)

> **Q: "How does adding a new cache server affect your distributed cache? How do you minimize cache misses?"**
> **Asked at:** Amazon, Google, Facebook, Akamai
>
> **Solution:**
> Use consistent hashing with virtual nodes. When adding server S5:
> 1. Only ~1/N of keys are remapped (where N = number of servers)
> 2. Use 150-200 virtual nodes per physical server for even distribution
> 3. During migration, implement double-read: check new server first, fall back to old server
> 4. Gradually warm the new server's cache before routing full traffic
>
> **Key Insight:** Without consistent hashing, adding 1 server to a pool of 100 remaps ~99% of keys. With consistent hashing, it remaps only ~1%.

---

## Chapter 13: CAP Theorem & PACELC

### 13.1 CAP Theorem

```
                    CONSISTENCY
                        /\
                       /  \
                      /    \
                     / CP   \
                    /  systems\
                   /    MongoDB\
                  /   (single   \
                 /    master)    \
                /________________\
               /\                /\
              /  \              /  \
             / CA \            / AP \
            /systems\         /systems\
           / (not    \       / Cassandra\
          / possible  \     / DynamoDB  \
         / in dist.    \   / CouchDB    \
        / systems)      \ /              \
       /________________\/________________\
    AVAILABILITY                      PARTITION
                                     TOLERANCE

CP (Consistency + Partition Tolerance):
  When partition occurs → refuse to serve (return error)
  Examples: MongoDB (single master), HBase, Redis (single)
  Use: Financial systems, inventory

AP (Availability + Partition Tolerance):
  When partition occurs → serve potentially stale data
  Examples: Cassandra, DynamoDB, CouchDB
  Use: Social media, DNS, shopping carts

CA (Consistency + Availability):
  Only possible without network partitions (single node)
  Not realistic for distributed systems
  Examples: Single-node PostgreSQL/MySQL
```

### 13.2 PACELC

```
PACELC extends CAP: What happens when there is NO partition?

  If Partition → choose A or C
  Else         → choose L (Latency) or C (Consistency)

┌────────────────────┬──────────────────────────────────────────┐
│ System             │ PACELC Classification                    │
├────────────────────┼──────────────────────────────────────────┤
│ DynamoDB           │ PA/EL — Availability + Low Latency       │
│ Cassandra          │ PA/EL — Availability + Low Latency       │
│ MongoDB            │ PA/EC — Availability + Consistency       │
│ PostgreSQL (HA)    │ PC/EC — Consistency always               │
│ PNUTS (Yahoo!)     │ PC/EL — Consistency in partition,        │
│                    │         Low Latency normally              │
└────────────────────┴──────────────────────────────────────────┘
```

### 13.3 Consistency Models

```
STRONG CONSISTENCY:
  After a write completes, ALL subsequent reads see the new value
  Like a single-copy system
  Trade-off: Higher latency

EVENTUAL CONSISTENCY:
  After a write, reads MAY return old value temporarily
  Given enough time, all replicas converge
  Trade-off: May serve stale data

CAUSAL CONSISTENCY:
  If operation B was influenced by operation A,
  everyone sees A before B
  No guarantee on ordering of independent operations

READ-YOUR-WRITES:
  After YOUR write, YOUR subsequent reads see the new value
  Other users may still see old value
  Common in social media (you see your own post immediately)

Timeline:
  Write @T1 ───────────────────────────────────────────▶
  Strong:       New value visible immediately
  Eventual:     Old value ───── window ─── New value
  Read-yours:   Your reads: new │ Others: old → new
```

### Interview Question (CAP)

> **Q: "You're designing a global e-commerce platform. How do you handle consistency for inventory vs user profiles?"**
> **Asked at:** Amazon, Walmart, Alibaba
>
> **Solution:**
>
> **Inventory (Strong Consistency — CP):**
> - Cannot oversell → use ACID transactions
> - Single source of truth per item (master database)
> - Pessimistic locking for high-demand items (flash sales)
> - Accept higher latency for correctness
>
> **User Profiles (Eventual Consistency — AP):**
> - Profile photo update can take a few seconds to propagate
> - No business harm from briefly stale data
> - Replicate across regions for low latency
> - Use read-your-writes consistency for the editing user
>
> **Key Insight:** Don't apply one consistency model to the entire system. Different data has different consistency requirements. This is the hallmark of senior design thinking.

---

## Chapter 14: Rate Limiting

### 14.1 Why Rate Limit?

- Prevent abuse and DDoS attacks
- Protect backend services from overload
- Enforce API usage quotas (free vs paid tiers)
- Ensure fair resource sharing among users

### 14.2 Rate Limiting Algorithms

```
1. TOKEN BUCKET:
   ┌──────────────────────────────────┐
   │  Bucket (capacity: 10 tokens)    │
   │  ┌───┬───┬───┬───┬───┬───┐      │
   │  │ T │ T │ T │ T │ T │   │      │ ← Tokens added at fixed rate
   │  └───┴───┴───┴───┴───┴───┘      │   (e.g., 1 token/second)
   │                                   │
   │  Request arrives:                 │
   │    Token available? → Consume     │
   │    No token? → REJECT (429)       │
   └──────────────────────────────────┘
   Pros: Allows bursts, smooth rate over time
   Used by: Amazon API Gateway, Stripe

2. LEAKY BUCKET:
   ┌──────────────────────────────────┐
   │  Requests pour in at any rate    │
   │         ▼▼▼▼▼▼                   │
   │  ┌──────────────┐               │
   │  │   BUCKET     │               │
   │  │  (queue)     │               │
   │  └──────┬───────┘               │
   │         │ leaks at fixed rate    │
   │         ▼                        │
   │  Processed at constant rate      │
   └──────────────────────────────────┘
   Pros: Smooth output rate, no bursts
   Used by: Network traffic shaping

3. FIXED WINDOW COUNTER:
   ┌──────────────────────────────────┐
   │  Window: 1 minute, Limit: 100   │
   │                                   │
   │  12:00:00 ──── 12:01:00          │
   │  [count: 78]                     │
   │                                   │
   │  12:01:00 ──── 12:02:00          │
   │  [count: 0] (reset)              │
   └──────────────────────────────────┘
   Problem: Burst at window boundary
   (99 requests at 12:00:59 + 99 at 12:01:01 = 198 in 2 seconds)

4. SLIDING WINDOW LOG:
   ┌──────────────────────────────────┐
   │  Store timestamp of each request │
   │  Remove timestamps older than    │
   │  window size                     │
   │  Count remaining = current rate  │
   └──────────────────────────────────┘
   Pros: Accurate
   Cons: Memory-intensive (stores every timestamp)

5. SLIDING WINDOW COUNTER:
   ┌──────────────────────────────────┐
   │  Combines Fixed Window + Sliding │
   │                                   │
   │  Weighted count =                │
   │    prev_window_count × overlap%  │
   │    + current_window_count        │
   │                                   │
   │  Example (limit=100):            │
   │    Previous window: 84 requests  │
   │    Current window:  36 requests  │
   │    Overlap: 30% into current     │
   │    Rate = 84×0.7 + 36 = 94.8    │
   │    Under limit ✓                 │
   └──────────────────────────────────┘
   Pros: Memory-efficient, accurate
   Used by: Most production systems
```

### Interview Question (Rate Limiting)

> **Q: "Design a distributed rate limiter for an API gateway handling 1M requests/second."**
> **Asked at:** Google, Cloudflare, Stripe, Amazon
>
> See Problem 6 in Part III for the complete solution.

---

## Chapter 15: CDNs & Proxies

### 15.1 Content Delivery Network (CDN)

```
WITHOUT CDN:
  User in Tokyo ──────────────────▶ Server in Virginia
  Latency: ~200ms round trip

WITH CDN:
  User in Tokyo ──▶ CDN Edge (Tokyo) ──cache hit──▶ Return content
                         │                          Latency: ~20ms
                         │ cache miss
                         ▼
                    Origin Server (Virginia)

CDN ARCHITECTURE:
  ┌──────────┐     ┌────────────┐     ┌────────────┐
  │   User   │────▶│  CDN Edge  │────▶│  CDN Edge  │
  │ (Tokyo)  │     │  (Tokyo)   │     │  (Seoul)   │
  └──────────┘     └─────┬──────┘     └────────────┘
                         │ miss
                   ┌─────▼──────┐
                   │ CDN Shield │ (intermediate cache)
                   │ (Regional) │
                   └─────┬──────┘
                         │ miss
                   ┌─────▼──────┐
                   │   Origin   │
                   │  Server    │
                   └────────────┘

CDN Providers: Cloudflare, AWS CloudFront, Akamai, Fastly

PUSH vs PULL CDN:
  Push: You upload content to CDN proactively
        Good for: Static assets that change rarely
  Pull: CDN fetches from origin on first request, then caches
        Good for: Dynamic content, large catalogs
```

### 15.2 Proxy Types

```
FORWARD PROXY:
  Client ──▶ Forward Proxy ──▶ Internet ──▶ Server
  Purpose: Client anonymity, content filtering, caching
  Example: Corporate proxy, VPN

REVERSE PROXY:
  Client ──▶ Internet ──▶ Reverse Proxy ──▶ Server(s)
  Purpose: Load balancing, SSL termination, caching, security
  Example: Nginx, HAProxy, AWS ALB

API GATEWAY (specialized reverse proxy):
  Client ──▶ API Gateway ──▶ Service A
                           ──▶ Service B
                           ──▶ Service C
  Additional features: Auth, rate limiting, request routing,
                       request/response transformation,
                       API versioning, analytics
  Example: Kong, AWS API Gateway, Apigee
```

---

## Chapter 16: Monitoring, Logging & Alerting

### 16.1 The Three Pillars of Observability

```
┌───────────────────────────────────────────────────────────┐
│               THREE PILLARS OF OBSERVABILITY               │
├───────────────────┬───────────────────┬───────────────────┤
│      METRICS      │      LOGS         │     TRACES        │
├───────────────────┼───────────────────┼───────────────────┤
│ "What happened?"  │ "Why did it       │ "Where did time   │
│                   │  happen?"         │  go across        │
│ Numeric time-     │ Detailed event    │  services?"       │
│ series data       │ records           │                   │
│                   │                   │ Distributed       │
│ CPU: 85%          │ Error: "DB conn   │ request tracing   │
│ Latency P99: 2s   │ timeout at 14:32" │                   │
│ Error rate: 0.5%  │                   │ API→Auth→DB→Cache │
│ QPS: 10,000       │ Structured JSON   │ 200ms total       │
│                   │ logs              │                   │
│ Tools:            │ Tools:            │ Tools:            │
│ Prometheus        │ ELK Stack         │ Jaeger            │
│ Grafana           │ Splunk            │ Zipkin            │
│ DataDog           │ CloudWatch Logs   │ DataDog APM       │
│ New Relic         │ Fluentd           │ AWS X-Ray         │
└───────────────────┴───────────────────┴───────────────────┘
```

### 16.2 Key Metrics to Monitor

```
The Four Golden Signals (Google SRE):

  1. LATENCY:    Time to serve a request
                 Track: P50, P95, P99 (not just average!)
                 P99 = 99% of requests are faster than this

  2. TRAFFIC:    Requests per second (QPS)
                 Helps with capacity planning

  3. ERRORS:     Rate of failed requests
                 5xx errors, timeout errors, logic errors

  4. SATURATION: How "full" is each resource?
                 CPU %, Memory %, Disk I/O, Network bandwidth

Alerting Thresholds (Example):
  ┌──────────────────────────────────────────────────────┐
  │ Metric           │ Warning    │ Critical │ Page?     │
  ├──────────────────┼────────────┼──────────┼───────────┤
  │ Error rate       │ > 1%       │ > 5%     │ Critical  │
  │ P99 latency      │ > 1s       │ > 5s     │ Critical  │
  │ CPU utilization  │ > 70%      │ > 90%    │ Warning   │
  │ Disk usage       │ > 80%      │ > 95%    │ Critical  │
  │ Queue depth      │ > 10K      │ > 100K   │ Warning   │
  └──────────────────┴────────────┴──────────┴───────────┘
```

---

# PART III: HLD INTERVIEW PROBLEMS WITH SOLUTIONS

---

## Problem 1: Design a URL Shortener (TinyURL)

**Companies that ask this:** Google, Amazon, Microsoft, Meta, Bloomberg, Uber, Airbnb
**Difficulty:** Medium | **Frequency:** Very High (most common SD question)

### Requirements Gathering

**Functional Requirements:**
1. Given a long URL, generate a short unique URL
2. Given a short URL, redirect to the original long URL
3. Optional: custom aliases, expiration, analytics

**Non-Functional Requirements:**
- 100M URLs created per day
- 10:1 read-to-write ratio → 1B redirects per day
- Low latency: < 100ms for redirects
- High availability (99.99%)
- Short URLs should be as short as possible

### Back-of-the-Envelope Estimation

```
Write QPS:  100M / 86400 ≈ 1,160/sec
Read QPS:   1B / 86400 ≈ 11,600/sec (peak: ~50K/sec)
Storage:    100M URLs/day × 365 days × 5 years = 182.5B URLs
            Each record ≈ 500 bytes
            Total: 182.5B × 500B ≈ 91 TB
URL length: 7 characters using Base62 → 62^7 = 3.5 trillion combinations (sufficient)
```

### High-Level Architecture

```
┌────────┐     ┌──────────┐     ┌───────────────┐     ┌──────────┐
│ Client │────▶│   Load   │────▶│  API Servers  │────▶│  Cache   │
│        │     │ Balancer │     │               │     │ (Redis)  │
└────────┘     └──────────┘     └───────┬───────┘     └────┬─────┘
                                        │                   │
                                ┌───────▼───────┐    ┌─────▼──────┐
                                │ Key Generation │    │  Database  │
                                │   Service      │    │ (NoSQL)   │
                                └────────────────┘    └────────────┘

Write Flow:
  1. Client sends POST /api/v1/shorten { long_url }
  2. API server gets a pre-generated unique key from KGS
  3. Store mapping (short_code → long_url) in DB
  4. Return short URL to client

Read Flow:
  1. Client sends GET /{short_code}
  2. Check Redis cache → if HIT, redirect (HTTP 302)
  3. If MISS, query database
  4. Store in Redis cache for future requests
  5. Return HTTP 302 redirect
```

### Key Design Decisions

**ID Generation (the distinctive component):**

```
Option A: Pre-Generated Keys (Recommended)
  ┌─────────────────────────────────────────┐
  │  Key Generation Service (KGS)           │
  │                                         │
  │  Pre-generates millions of unique       │
  │  7-char Base62 strings                  │
  │                                         │
  │  ┌─────────────────────────────┐        │
  │  │ Unused Keys Table           │        │
  │  │ [aX7Kp2, bR3mN9, cQ8jL1...│        │
  │  └─────────────┬───────────────┘        │
  │                │ move to                │
  │  ┌─────────────▼───────────────┐        │
  │  │ Used Keys Table             │        │
  │  │ [zT4rW5, yP2sQ7, ...]      │        │
  │  └─────────────────────────────┘        │
  │                                         │
  │  KGS loads batch of keys into memory    │
  │  Eliminates collision risk entirely     │
  └─────────────────────────────────────────┘

Option B: Base62(auto_increment_id)
  DB auto-increment → encode to Base62
  ID 12345 → "dnh" (Base62)
  Simple but creates sequential/predictable URLs

Option C: MD5/SHA256 hash + take first 7 chars
  Risk of collision, need to check and retry
```

**Database Choice:**
- NoSQL (DynamoDB/Cassandra) — simple key-value access pattern, high throughput, easy to shard
- Partition key: short_code (even distribution via hash)

**Caching Strategy:**
- Cache top 20% of URLs (80/20 rule)
- Redis with LRU eviction
- TTL: 24 hours
- Cache should handle ~99% of read traffic

### Deep Dive: What Happens with 301 vs 302?

```
301 (Permanent Redirect):
  Browser caches the redirect
  Future requests go directly to long URL
  Pros: Less load on our servers
  Cons: Can't track analytics, can't update mappings

302 (Temporary Redirect):
  Browser always hits our server first
  Pros: Analytics tracking, can change target URL
  Cons: More load on our servers

Recommendation: Use 302 if analytics matter, 301 if reducing load matters
```

---

## Problem 2: Design a Social Media News Feed

**Companies that ask this:** Meta, Twitter/X, LinkedIn, Pinterest, Snapchat
**Difficulty:** Hard | **Frequency:** Very High

### Requirements

**Functional:** Users post content, users follow others, users see a personalized feed of posts from people they follow, likes/comments
**Non-Functional:** 500M DAU, feed loads in < 500ms, eventual consistency acceptable

### The Core Challenge: Fan-Out

```
THE FAN-OUT PROBLEM:
  When User A posts, how do we deliver it to all followers?

APPROACH 1: FAN-OUT ON WRITE (Push Model)
  ┌─────────┐     ┌────────────┐     ┌──────────────────┐
  │ User A  │────▶│ Fan-out    │────▶│ Write to each    │
  │ posts   │     │ Service    │     │ follower's feed  │
  └─────────┘     └────────────┘     │ cache/table      │
                                     └──────────────────┘

  User A has 1000 followers → 1000 writes happen immediately
  When follower opens app → read from pre-built feed (fast!)

  Pros: Fast reads (feed is pre-computed)
  Cons: Celebrity problem (user with 50M followers = 50M writes per post!)
        Wastes storage for inactive users

APPROACH 2: FAN-OUT ON READ (Pull Model)
  ┌─────────┐     ┌────────────┐     ┌──────────────────┐
  │ User B  │────▶│ Feed       │────▶│ Query all        │
  │ opens   │     │ Service    │     │ followees' posts │
  │ app     │     └────────────┘     │ Sort, merge      │
  └─────────┘                        └──────────────────┘

  When user opens app → query posts from all people they follow → merge + sort

  Pros: No wasted computation for inactive users
  Cons: Slow reads (must query many tables), high fan-in

APPROACH 3: HYBRID (What Facebook/Twitter Actually Uses)
  ┌─────────────────────────────────────────────────────┐
  │  Normal users (< 10K followers): Fan-out on WRITE   │
  │  Celebrities (> 10K followers):  Fan-out on READ    │
  │                                                     │
  │  When user opens feed:                              │
  │  1. Read pre-built feed from cache (push model)     │
  │  2. Fetch latest posts from celebrities they follow │
  │  3. Merge and rank                                  │
  └─────────────────────────────────────────────────────┘
```

### Architecture

```
┌──────────┐     ┌──────────┐     ┌───────────────────┐
│  Client  │────▶│   API    │────▶│  Post Service     │
│          │     │ Gateway  │     │  (write post)     │
└──────────┘     └──────────┘     └─────────┬─────────┘
                      │                      │
                      │            ┌─────────▼─────────┐
                      │            │  Message Queue     │
                      │            │  (Kafka)           │
                      │            └─────────┬─────────┘
                      │                      │
                      │            ┌─────────▼─────────┐
                 ┌────▼────┐      │  Fan-out Service   │
                 │  Feed   │      │  (push to feeds)   │
                 │ Service │      └─────────┬─────────┘
                 │ (read)  │                │
                 └────┬────┘      ┌─────────▼─────────┐
                      │           │  Feed Cache        │
                      └──────────▶│  (Redis sorted set)│
                                  └───────────────────┘

Feed Cache Structure (Redis Sorted Set per user):
  Key: feed:{user_id}
  Members: post_ids sorted by timestamp
  ZREVRANGE feed:user123 0 19 → latest 20 posts
```

### Feed Ranking

```
Modern feeds aren't just chronological. They use ML models:

Score = f(relevance, recency, engagement, relationship)

Factors:
  • Recency: How new is the post?
  • Engagement: Likes, comments, shares
  • Relationship: How close are you to the poster?
  • Content type: Photos > text for some users
  • Diversity: Don't show 10 posts from same person

Simplified ranking formula:
  score = (engagement_score × 0.3) +
          (recency_score × 0.3) +
          (relationship_score × 0.25) +
          (content_type_score × 0.15)
```

---

## Problem 3: Design a Chat System (WhatsApp)

**Companies that ask this:** Meta, WhatsApp, Slack, Discord, Microsoft
**Difficulty:** Hard | **Frequency:** High

### Requirements

**Functional:** 1:1 messaging, group chats (up to 500 members), online/offline status, read receipts, media sharing
**Non-Functional:** 2B users, 100B messages/day, real-time delivery (< 100ms), message ordering guaranteed per conversation

### Architecture

```
┌──────────┐     ┌──────────────┐     ┌──────────────────┐
│ Client A │◀───▶│  WebSocket   │◀───▶│  Chat Service    │
│          │     │  Gateway     │     │                  │
└──────────┘     └──────────────┘     └────────┬─────────┘
                                               │
                      ┌────────────────────────┼──────────────┐
                      ▼                        ▼              ▼
               ┌────────────┐          ┌────────────┐  ┌────────────┐
               │ Message    │          │ Presence   │  │ Group      │
               │ Store      │          │ Service    │  │ Service    │
               │ (Cassandra)│          │ (Redis)    │  │            │
               └────────────┘          └────────────┘  └────────────┘

Message Delivery Flow:
  1. User A sends message via WebSocket connection
  2. Chat Service receives message
  3. Store message in Cassandra (persistent)
  4. Look up User B's WebSocket gateway server
  5. Forward message to User B's gateway
  6. Gateway pushes to User B via WebSocket
  7. If User B is offline → store for later delivery
     + send push notification

  User A                           User B
    │                                │
    │──── msg via WebSocket ────▶    │
    │                    ┌───────┐   │
    │                    │ Chat  │   │
    │                    │Service│   │
    │                    └───┬───┘   │
    │                        │       │
    │                   Store in DB  │
    │                        │       │
    │                    ┌───▼───┐   │
    │                    │ User B│   │
    │                    │Gateway│   │
    │                    └───┬───┘   │
    │                        │       │
    │    ◀── push via WS ────┘       │
    │                                │
    │◀── delivery receipt ──────────▶│
    │                                │
```

### Key Design Decisions

**Message Ordering:**
```
Use server-assigned monotonically increasing sequence IDs per conversation
Each conversation has its own sequence counter
Message {id: uuid, conversation_id, sender_id, content, seq_num, timestamp}
Client renders messages sorted by seq_num within each conversation
```

**Offline Message Delivery:**
```
1. Message arrives for offline user
2. Store in "pending messages" queue
3. Send push notification
4. When user comes online → deliver all pending messages in order
5. Mark as delivered → send delivery receipt to sender
```

**End-to-End Encryption (E2EE):**
```
Signal Protocol (used by WhatsApp):
  - Each user has public/private key pair
  - Messages encrypted with recipient's public key
  - Server CANNOT read message content
  - Key exchange happens at connection setup
```

---

## Problem 4: Design a Video Streaming Platform (YouTube)

**Companies that ask this:** Google/YouTube, Netflix, Amazon Prime, TikTok
**Difficulty:** Hard | **Frequency:** High

### Requirements

**Functional:** Upload videos, stream videos, search, recommendations, likes/comments
**Non-Functional:** 2B monthly users, 500 hours video uploaded per minute, support multiple resolutions, low buffering

### Architecture

```
UPLOAD FLOW:
  ┌──────┐    ┌──────────┐    ┌─────────────────┐    ┌───────────┐
  │Client│───▶│  Upload  │───▶│  Object Storage │───▶│Transcoding│
  │      │    │  Service │    │  (S3/GCS)       │    │  Queue    │
  └──────┘    └──────────┘    │  (raw video)    │    └─────┬─────┘
                              └─────────────────┘          │
                                                    ┌──────▼──────┐
                                                    │ Transcoding │
                                                    │ Workers     │
                                                    │ (FFmpeg)    │
                                                    │             │
                                                    │ 240p, 360p, │
                                                    │ 480p, 720p, │
                                                    │ 1080p, 4K   │
                                                    └──────┬──────┘
                                                           │
                                                    ┌──────▼──────┐
                                                    │ CDN Upload  │
                                                    │ Processed   │
                                                    │ videos      │
                                                    └─────────────┘

STREAMING FLOW:
  ┌──────┐    ┌──────────┐    ┌──────────┐
  │Client│───▶│   CDN    │───▶│  Edge    │  ← Cache HIT (most requests)
  │      │    │  (Cache) │    │  Server  │
  └──────┘    └──────────┘    └──────────┘
                   │ miss
              ┌────▼─────┐
              │  Origin  │
              │  Storage │
              └──────────┘
```

### Key Design Decisions

**Adaptive Bitrate Streaming (ABR):**
```
Client monitors bandwidth in real-time:
  High bandwidth → Request 1080p/4K chunks
  Low bandwidth  → Switch to 480p/360p chunks

Protocols:
  HLS (HTTP Live Streaming) — Apple, most compatible
  DASH (Dynamic Adaptive Streaming over HTTP) — Open standard

Video split into 2-10 second chunks:
  video_123/
    ├── 240p/  chunk_001.ts, chunk_002.ts, ...
    ├── 480p/  chunk_001.ts, chunk_002.ts, ...
    ├── 720p/  chunk_001.ts, chunk_002.ts, ...
    └── 1080p/ chunk_001.ts, chunk_002.ts, ...

Client can switch quality mid-stream between chunks
```

**Storage Estimation:**
```
500 hours/min × 60 min × 24 hrs = 720,000 hours/day
Average video: 5 min duration
Total: 720K × 60 / 5 ≈ 8.6M videos/day

Storage per video (all resolutions): ~2 GB average
Daily storage: 8.6M × 2 GB = ~17 PB/day
```

---

## Problem 5: Design a Ride-Sharing Service (Uber)

**Companies that ask this:** Uber, Lyft, Grab, Ola, DiDi
**Difficulty:** Hard | **Frequency:** High

### Requirements

**Functional:** Riders request rides, drivers accept, real-time location tracking, ETA calculation, fare estimation, matching
**Non-Functional:** 20M rides/day, location updates every 4 seconds, match rider-driver in < 15 seconds, < 1 second ETA

### The Core Challenge: Geo-Spatial Matching

```
HOW TO FIND NEARBY DRIVERS?

Option 1: Brute Force
  For each ride request, calculate distance to ALL drivers
  Terrible: O(n) per request where n = millions of drivers

Option 2: GeoHash
  ┌──────────────────────────────────┐
  │ Divide the world into grid cells │
  │                                  │
  │  ┌────┬────┬────┬────┐          │
  │  │ 9x │ dx │ 3x │ 6x │          │
  │  ├────┼────┼────┼────┤          │
  │  │ 9p │ dp │ 3p │ 6p │          │
  │  ├────┼────╋════╋────┤          │
  │  │ 9n │ dn ║ 3n ║ 6n │          │
  │  ├────┼────╬════╬────┤          │
  │  │ 9q │ dq │ 3q │ 6q │          │
  │  └────┴────┴────┴────┘          │
  │                                  │
  │ Rider is in cell "3n"            │
  │ Search "3n" + 8 neighboring      │
  │ cells for available drivers      │
  │                                  │
  │ GeoHash precision:               │
  │   4 chars = ~39km × 20km         │
  │   5 chars = ~5km × 5km           │
  │   6 chars = ~1.2km × 600m        │
  │   7 chars = ~150m × 150m         │
  └──────────────────────────────────┘

Option 3: QuadTree
  Recursively divide space into 4 quadrants
  Stop dividing when a cell has < K drivers
  Efficient for non-uniform distribution (cities vs rural)
```

### Architecture

```
┌─────────┐    ┌──────────┐    ┌─────────────────┐
│ Rider   │───▶│   API    │───▶│  Ride Matching  │
│ App     │    │ Gateway  │    │  Service        │
└─────────┘    └──────────┘    └────────┬────────┘
                                        │
                    ┌───────────────────┼───────────────────┐
                    ▼                   ▼                   ▼
             ┌────────────┐     ┌────────────┐     ┌──────────────┐
             │  Location  │     │   Pricing  │     │  Trip        │
             │  Service   │     │   Service  │     │  Service     │
             │ (Redis +   │     │            │     │              │
             │  GeoHash)  │     │ Surge algo │     │ Status mgmt  │
             └────────────┘     └────────────┘     └──────────────┘
                    ▲
                    │ Location updates every 4s
             ┌─────┴─────┐
             │  Driver   │
             │  App      │
             └───────────┘

Matching Algorithm:
  1. Rider requests ride with pickup/dropoff
  2. Find available drivers within 3km radius using GeoHash
  3. Rank by distance, rating, ETA
  4. Send request to top driver
  5. If no acceptance in 10s → send to next driver
  6. If matched → start trip
```

---

## Problem 6: Design a Rate Limiter

**Companies that ask this:** Google, Cloudflare, Stripe, Amazon, Akamai
**Difficulty:** Medium | **Frequency:** High

### Requirements

**Functional:** Limit requests per user/IP, configurable rules (100 req/min for free, 1000/min for paid), return 429 Too Many Requests
**Non-Functional:** Low latency (< 1ms overhead), distributed across multiple servers, highly available

### Architecture

```
┌────────┐     ┌────────────────┐     ┌────────────┐     ┌─────────┐
│ Client │────▶│  Rate Limiter  │────▶│ API Server │────▶│   DB    │
│        │     │  Middleware    │     │            │     │         │
└────────┘     └───────┬────────┘     └────────────┘     └─────────┘
                       │
                ┌──────▼──────┐
                │ Redis       │
                │ (counters)  │
                │             │
                │ key: user:123│
                │ value: 45   │
                │ TTL: 60s    │
                └─────────────┘

Algorithm: Sliding Window Counter (using Redis)

  EVALSHA rate_limit_script 1 "user:123" 100 60
  -- key: user:123
  -- limit: 100 requests
  -- window: 60 seconds

  Redis Lua Script (atomic):
    1. MULTI
    2. ZREMRANGEBYSCORE key 0 (now - window)  -- remove old entries
    3. ZCARD key                               -- count current entries
    4. ZADD key now now                        -- add current request
    5. EXPIRE key window                       -- set TTL
    6. EXEC
    7. If count >= limit → REJECT (429)

Response Headers:
  X-RateLimit-Limit: 100
  X-RateLimit-Remaining: 55
  X-RateLimit-Reset: 1640000060
```

### Distributed Rate Limiting

```
Challenge: Multiple API servers, each with their own rate limiter

  Server 1: count = 40   ]
  Server 2: count = 35   ] Total = 105 (over limit!)
  Server 3: count = 30   ] But each server thinks it's under

Solution: Centralized counter in Redis
  All servers check the SAME Redis counter
  Redis is fast enough (< 1ms per operation)
  Use Redis Cluster for high availability

Race Condition:
  Thread 1: GET count → 99
  Thread 2: GET count → 99
  Thread 1: SET count → 100 (allow)
  Thread 2: SET count → 100 (allow — should have been rejected!)

  Fix: Use Redis Lua scripts (atomic) or INCR command
```

---

## Problem 7: Design a Web Crawler

**Companies that ask this:** Google, Microsoft (Bing), Amazon, Apple
**Difficulty:** Hard | **Frequency:** Medium

### Requirements

**Functional:** Crawl billions of web pages, extract content, follow links, respect robots.txt, handle duplicates
**Non-Functional:** Crawl 1B pages/day, politeness (don't overload sites), fault tolerance

### Architecture

```
┌────────────────────────────────────────────────────────────┐
│                       WEB CRAWLER                           │
│                                                             │
│  ┌──────────┐     ┌──────────┐     ┌────────────────┐     │
│  │  Seed    │────▶│  URL     │────▶│  URL Frontier  │     │
│  │  URLs    │     │ Filter   │     │  (Priority     │     │
│  └──────────┘     │(dedup,   │     │   Queue)       │     │
│                   │robots.txt)│     └───────┬────────┘     │
│                   └──────────┘             │               │
│                        ▲          ┌────────▼────────┐      │
│                        │          │    Fetcher       │      │
│                   ┌────┴────┐     │  (HTTP client)  │      │
│                   │  Link   │     │  Multi-threaded │      │
│                   │Extractor│     └────────┬────────┘      │
│                   └────┬────┘              │               │
│                        │          ┌────────▼────────┐      │
│                        │          │    Parser        │      │
│                        └──────────│  (Extract links, │      │
│                                   │   content)       │      │
│                                   └────────┬────────┘      │
│                                            │               │
│                                   ┌────────▼────────┐      │
│                                   │  Content Store  │      │
│                                   │  (S3/HDFS)      │      │
│                                   └─────────────────┘      │
└────────────────────────────────────────────────────────────┘

Deduplication:
  Use Bloom Filter to check if URL was already crawled
  False positive rate ~1% → acceptable (just skip the page)
  Memory: 10B URLs × 10 bits/entry ≈ 12 GB (fits in memory!)

URL Frontier (Politeness):
  ┌──────────────────────────────────────────┐
  │  Per-domain queues with delay:           │
  │                                          │
  │  google.com:  [url1, url2, url3]         │
  │  amazon.com:  [url4, url5]               │
  │  github.com:  [url6, url7, url8]         │
  │                                          │
  │  Each domain: max 1 request per second   │
  │  Respect Crawl-delay in robots.txt       │
  └──────────────────────────────────────────┘
```

---

## Problem 8: Design an Autocomplete System

**Companies that ask this:** Google, Amazon, LinkedIn, Microsoft, Uber
**Difficulty:** Medium | **Frequency:** High

### Requirements

**Functional:** As user types, show top 5-10 suggestions, suggestions ranked by popularity/relevance
**Non-Functional:** < 100ms response time, handle 100K QPS, update suggestions in near-real-time

### Data Structure: Trie

```
TRIE (Prefix Tree):

                    (root)
                   /  |  \
                  t   b   c
                 /    |    \
                r     e     a
               / \    |      \
              e   i   e       r
             /    |   |
            e     p   r     ← Each node stores: prefix, top-K results
           /
          (end: "tree")

Optimized: Compress trie + cache top-K at each node

  "tre" node → cached results: ["tree", "trend", "trek", "treat"]
  No need to traverse deeper — return cached results instantly!

ARCHITECTURE:
  ┌──────────┐     ┌──────────────┐     ┌──────────────┐
  │  Client  │────▶│  API Gateway │────▶│  Suggestion  │
  │  (types  │     │              │     │  Service     │
  │  "tre")  │     └──────────────┘     └──────┬───────┘
  └──────────┘                                  │
                                         ┌──────▼───────┐
                                         │  Trie Cache  │
                                         │  (in-memory) │
                                         └──────┬───────┘
                                                │ rebuild periodically
                                         ┌──────▼───────┐
                                         │  Analytics   │
                                         │  (query freq)│
                                         └──────────────┘

Updating the Trie:
  - Don't update in real-time (too expensive)
  - Collect query logs → batch process every 15 min
  - Rebuild top-K results per prefix
  - Swap new trie atomically
```

---

## Problem 9: Design a Notification System

**Companies that ask this:** Amazon, Meta, Google, Uber, Airbnb, Netflix
**Difficulty:** Medium | **Frequency:** High

### Requirements

**Functional:** Push notifications (iOS/Android), SMS, Email. Support scheduling, templates, user preferences
**Non-Functional:** 100M notifications/day, soft real-time (< 30s delivery), at-least-once delivery, user can opt out

### Architecture

```
┌─────────────┐     ┌──────────────┐     ┌──────────────────┐
│  Services   │────▶│ Notification │────▶│  Message Queue   │
│ (Order svc, │     │    API       │     │  (Kafka)         │
│  Auth svc)  │     └──────────────┘     └────────┬─────────┘
└─────────────┘                                    │
                                          ┌────────▼─────────┐
                                          │  Priority Router │
                                          └──┬──────┬──────┬─┘
                                             │      │      │
                                     ┌───────▼┐ ┌───▼───┐ ┌▼───────┐
                                     │  Push  │ │  SMS  │ │ Email  │
                                     │ Worker │ │Worker │ │ Worker │
                                     └───┬────┘ └───┬───┘ └───┬────┘
                                         │         │         │
                                     ┌───▼────┐┌───▼───┐┌───▼────┐
                                     │  APNs  ││Twilio ││SendGrid│
                                     │  FCM   ││       ││  SES   │
                                     └────────┘└───────┘└────────┘

Deduplication:
  Notification ID as idempotency key
  Check Redis set before sending: SADD sent:{notification_id} 1

User Preferences:
  ┌────────────────────────────────────┐
  │ user_id │ channel │ enabled │ quiet│
  │ 123     │ push    │ true    │ 22-8 │
  │ 123     │ sms     │ false   │ -    │
  │ 123     │ email   │ true    │ -    │
  └────────────────────────────────────┘
```

---

## Problem 10: Design a Distributed Cache

**Companies that ask this:** Amazon, Google, Meta, Twitter, Netflix
**Difficulty:** Hard | **Frequency:** Medium

### Requirements

**Functional:** GET/SET/DELETE operations, TTL support, eviction policies
**Non-Functional:** Sub-millisecond latency, 10M ops/sec, 99.99% availability, data partitioned across nodes

### Architecture

```
┌────────────┐      ┌─────────────────────────────────────┐
│   Client   │─────▶│         Cache Proxy / Router         │
│            │      │   (Consistent Hashing Ring)          │
└────────────┘      └──────┬──────────┬──────────┬────────┘
                           │          │          │
                    ┌──────▼───┐ ┌────▼─────┐ ┌──▼───────┐
                    │  Node 1  │ │  Node 2  │ │  Node 3  │
                    │ Shard A  │ │ Shard B  │ │ Shard C  │
                    │          │ │          │ │          │
                    │ Primary  │ │ Primary  │ │ Primary  │
                    │    +     │ │    +     │ │    +     │
                    │ Replica  │ │ Replica  │ │ Replica  │
                    └──────────┘ └──────────┘ └──────────┘

Data Partitioning:
  Use consistent hashing with virtual nodes
  hash(key) → position on ring → assigned to nearest node clockwise

Replication:
  Each key stored on N nodes (typically N=3)
  Primary + 2 replicas on different physical machines
  Write: quorum write (W=2 of 3 must acknowledge)
  Read: quorum read (R=2 of 3 must respond)
  W + R > N ensures consistency

Eviction (per node):
  LRU: Doubly linked list + HashMap → O(1) get/put/evict
  (See LLD Problem 13 for implementation details)

Failure Detection:
  Gossip protocol: nodes periodically exchange state
  If node doesn't respond for T seconds → mark as suspected
  After 2T → mark as dead → redistribute its keys to replicas
```

---

# PART IV: LLD FUNDAMENTALS

---

## Chapter 17: Object-Oriented Programming Deep Dive

### 17.1 The Four Pillars of OOP

```
┌─────────────────────────────────────────────────────────────┐
│                 FOUR PILLARS OF OOP                          │
├───────────────────┬─────────────────────────────────────────┤
│ ENCAPSULATION     │ Bundle data + methods together           │
│                   │ Hide internal state, expose via methods  │
│                   │ class BankAccount:                       │
│                   │   __balance = 0  (private)               │
│                   │   def deposit(amount): ...               │
│                   │   def get_balance(): return __balance     │
├───────────────────┼─────────────────────────────────────────┤
│ ABSTRACTION       │ Show only what's necessary               │
│                   │ Hide implementation complexity            │
│                   │ interface PaymentProcessor:               │
│                   │   def charge(amount, card): ...          │
│                   │ (user doesn't know if it's Stripe/PayPal)│
├───────────────────┼─────────────────────────────────────────┤
│ INHERITANCE       │ Create new classes from existing ones     │
│                   │ Child inherits parent's properties       │
│                   │ class ElectricCar(Car):                  │
│                   │   # inherits start(), stop()             │
│                   │   def charge_battery(): ...              │
├───────────────────┼─────────────────────────────────────────┤
│ POLYMORPHISM      │ Same interface, different behavior        │
│                   │ Method overriding / overloading           │
│                   │ shapes = [Circle(), Square(), Triangle()] │
│                   │ for s in shapes:                         │
│                   │   s.area()  ← each computes differently  │
└───────────────────┴─────────────────────────────────────────┘
```

### 17.2 Composition vs Inheritance

```
INHERITANCE ("IS-A"):
  class Dog(Animal):  # Dog IS AN Animal
    pass

COMPOSITION ("HAS-A"):
  class Car:
    def __init__(self):
      self.engine = Engine()     # Car HAS AN Engine
      self.wheels = [Wheel()] * 4

RULE OF THUMB:
  "Favor composition over inheritance" — Gang of Four

  Why?
  • Inheritance creates tight coupling
  • Deep hierarchies become fragile
  • Composition is more flexible (can swap components at runtime)
  • Multiple inheritance leads to diamond problem

  When to use inheritance:
  • True IS-A relationship
  • Shared behavior that won't change
  • Framework extension points (Template Method pattern)
```

### 17.3 Abstract Classes vs Interfaces

```
┌────────────────────────┬────────────────────────────┐
│    Abstract Class      │       Interface            │
├────────────────────────┼────────────────────────────┤
│ Can have state (fields)│ No state (constants only)  │
│ Can have constructor   │ No constructor             │
│ Partial implementation │ All methods abstract       │
│ Single inheritance     │ Multiple implementation    │
│                        │                            │
│ Use when:              │ Use when:                  │
│ • Shared code exists   │ • Defining a contract      │
│ • Related classes      │ • Unrelated classes share  │
│ • Default behavior     │   behavior                 │
│ • Template Method      │ • Multiple "types" needed  │
└────────────────────────┴────────────────────────────┘

Example:
  abstract class Shape {           interface Drawable {
    double x, y;                     void draw(Canvas c);
    void move(dx, dy) {...}        }
    abstract double area();
  }                                interface Resizable {
                                     void resize(factor);
  class Circle extends Shape       }
      implements Drawable,
                 Resizable {...}   // Circle IS-A Shape
                                   // Circle can be Drawn
                                   // Circle can be Resized
```

---

## Chapter 18: SOLID Principles

### 18.1 Single Responsibility Principle (SRP)

**"A class should have only one reason to change."**

```
BAD: One class doing everything
  class Employee:
    def calculate_pay()       # Payroll logic
    def save_to_database()    # Persistence logic
    def generate_report()     # Reporting logic

  If reporting format changes, you modify Employee class.
  If database changes, you modify Employee class.
  3 reasons to change!

GOOD: Each class has one responsibility
  class Employee:
    def __init__(self, name, salary): ...

  class PayrollCalculator:
    def calculate_pay(employee): ...

  class EmployeeRepository:
    def save(employee): ...

  class ReportGenerator:
    def generate(employee): ...

  Each class has exactly ONE reason to change.
```

### 18.2 Open/Closed Principle (OCP)

**"Open for extension, closed for modification."**

```
BAD: Modifying existing code for every new shape
  class AreaCalculator:
    def calculate(shape):
      if shape.type == "circle":
        return 3.14 * shape.radius ** 2
      elif shape.type == "square":          # Must modify this class
        return shape.side ** 2              # for every new shape!
      elif shape.type == "triangle":
        return 0.5 * shape.base * shape.height

GOOD: Extend without modifying
  from abc import ABC, abstractmethod

  class Shape(ABC):
    @abstractmethod
    def area(self) -> float: ...

  class Circle(Shape):
    def __init__(self, radius): self.radius = radius
    def area(self): return 3.14 * self.radius ** 2

  class Square(Shape):
    def __init__(self, side): self.side = side
    def area(self): return self.side ** 2

  # Adding a new shape? Just create a new class!
  class Hexagon(Shape):
    def area(self): return ...  # No existing code modified
```

### 18.3 Liskov Substitution Principle (LSP)

**"Subtypes must be substitutable for their base types without breaking the program."**

```
BAD: Rectangle/Square paradox
  class Rectangle:
    def set_width(self, w): self.width = w
    def set_height(self, h): self.height = h
    def area(self): return self.width * self.height

  class Square(Rectangle):
    def set_width(self, w):
      self.width = w
      self.height = w      # Forces height = width
    def set_height(self, h):
      self.width = h        # Forces width = height
      self.height = h

  # Client code breaks:
  def test_area(rect: Rectangle):
    rect.set_width(5)
    rect.set_height(4)
    assert rect.area() == 20  # FAILS for Square! (returns 16)

GOOD: Don't force Square to be a Rectangle
  class Shape(ABC):
    @abstractmethod
    def area(self): ...

  class Rectangle(Shape):
    def __init__(self, w, h): ...
    def area(self): return self.width * self.height

  class Square(Shape):
    def __init__(self, side): ...
    def area(self): return self.side ** 2
```

### 18.4 Interface Segregation Principle (ISP)

**"No client should be forced to depend on methods it doesn't use."**

```
BAD: Fat interface
  class Worker(ABC):
    @abstractmethod
    def work(self): ...
    @abstractmethod
    def eat(self): ...
    @abstractmethod
    def sleep(self): ...

  class Robot(Worker):
    def work(self): ...        # OK
    def eat(self): pass        # Robots don't eat!
    def sleep(self): pass      # Robots don't sleep!

GOOD: Segregated interfaces
  class Workable(ABC):
    @abstractmethod
    def work(self): ...

  class Feedable(ABC):
    @abstractmethod
    def eat(self): ...

  class Sleepable(ABC):
    @abstractmethod
    def sleep(self): ...

  class Human(Workable, Feedable, Sleepable):
    def work(self): ...
    def eat(self): ...
    def sleep(self): ...

  class Robot(Workable):      # Only implements what it needs
    def work(self): ...
```

### 18.5 Dependency Inversion Principle (DIP)

**"Depend on abstractions, not concretions."**

```
BAD: High-level module depends on low-level module
  class MySQLDatabase:
    def save(self, data): ...

  class UserService:
    def __init__(self):
      self.db = MySQLDatabase()   # Tightly coupled to MySQL!

    def create_user(self, user):
      self.db.save(user)

GOOD: Both depend on abstraction
  class Database(ABC):
    @abstractmethod
    def save(self, data): ...

  class MySQLDatabase(Database):
    def save(self, data): ...      # MySQL implementation

  class MongoDatabase(Database):
    def save(self, data): ...      # MongoDB implementation

  class UserService:
    def __init__(self, db: Database):    # Depends on abstraction!
      self.db = db

  # Can swap implementations:
  service = UserService(MySQLDatabase())
  # or
  service = UserService(MongoDatabase())
```

---

## Chapter 19: Design Patterns — Creational

### 19.1 Singleton Pattern

**Intent:** Ensure a class has only one instance with a global access point.

```
USE CASES: Database connection pool, Logger, Configuration manager, Thread pool

class DatabaseConnection:
    _instance = None

    def __new__(cls):
        if cls._instance is None:
            cls._instance = super().__new__(cls)
            cls._instance._connection = cls._create_connection()
        return cls._instance

    @staticmethod
    def _create_connection():
        return "DB Connection Object"

# Usage
db1 = DatabaseConnection()
db2 = DatabaseConnection()
assert db1 is db2  # Same instance!

Thread-Safe Singleton (with lock):
import threading

class ThreadSafeSingleton:
    _instance = None
    _lock = threading.Lock()

    def __new__(cls):
        if cls._instance is None:
            with cls._lock:
                if cls._instance is None:  # Double-checked locking
                    cls._instance = super().__new__(cls)
        return cls._instance
```

### 19.2 Factory Method Pattern

**Intent:** Define an interface for creating objects, but let subclasses decide which class to instantiate.

```
USE CASES: When exact types aren't known until runtime, plugin systems

from abc import ABC, abstractmethod

class Notification(ABC):
    @abstractmethod
    def send(self, message: str): ...

class EmailNotification(Notification):
    def send(self, message): print(f"Email: {message}")

class SMSNotification(Notification):
    def send(self, message): print(f"SMS: {message}")

class PushNotification(Notification):
    def send(self, message): print(f"Push: {message}")

class NotificationFactory:
    @staticmethod
    def create(channel: str) -> Notification:
        factories = {
            "email": EmailNotification,
            "sms": SMSNotification,
            "push": PushNotification,
        }
        if channel not in factories:
            raise ValueError(f"Unknown channel: {channel}")
        return factories[channel]()

# Usage
notification = NotificationFactory.create("email")
notification.send("Hello!")
```

### 19.3 Builder Pattern

**Intent:** Construct complex objects step by step. Separate construction from representation.

```
USE CASES: Complex object with many optional parameters, query builders, configuration

class QueryBuilder:
    def __init__(self):
        self._table = None
        self._columns = ["*"]
        self._conditions = []
        self._order_by = None
        self._limit = None

    def table(self, name):
        self._table = name
        return self

    def select(self, *columns):
        self._columns = list(columns)
        return self

    def where(self, condition):
        self._conditions.append(condition)
        return self

    def order_by(self, column, direction="ASC"):
        self._order_by = f"{column} {direction}"
        return self

    def limit(self, count):
        self._limit = count
        return self

    def build(self):
        query = f"SELECT {', '.join(self._columns)} FROM {self._table}"
        if self._conditions:
            query += " WHERE " + " AND ".join(self._conditions)
        if self._order_by:
            query += f" ORDER BY {self._order_by}"
        if self._limit:
            query += f" LIMIT {self._limit}"
        return query

# Usage (fluent interface)
query = (QueryBuilder()
    .table("users")
    .select("id", "name", "email")
    .where("age > 18")
    .where("status = 'active'")
    .order_by("name")
    .limit(10)
    .build())

# Result: SELECT id, name, email FROM users WHERE age > 18 AND status = 'active' ORDER BY name ASC LIMIT 10
```

### 19.4 Abstract Factory Pattern

**Intent:** Create families of related objects without specifying their concrete classes.

```
USE CASES: Cross-platform UI, database provider abstraction, themed UI components

class Button(ABC):
    @abstractmethod
    def render(self): ...

class TextField(ABC):
    @abstractmethod
    def render(self): ...

class WindowsButton(Button):
    def render(self): return "Windows Button"

class MacButton(Button):
    def render(self): return "Mac Button"

class WindowsTextField(TextField):
    def render(self): return "Windows TextField"

class MacTextField(TextField):
    def render(self): return "Mac TextField"

class UIFactory(ABC):
    @abstractmethod
    def create_button(self) -> Button: ...
    @abstractmethod
    def create_textfield(self) -> TextField: ...

class WindowsFactory(UIFactory):
    def create_button(self): return WindowsButton()
    def create_textfield(self): return WindowsTextField()

class MacFactory(UIFactory):
    def create_button(self): return MacButton()
    def create_textfield(self): return MacTextField()

# Usage
def create_ui(factory: UIFactory):
    button = factory.create_button()
    textfield = factory.create_textfield()
    return button.render(), textfield.render()

create_ui(MacFactory())  # All Mac-styled components
```

---

## Chapter 20: Design Patterns — Structural

### 20.1 Adapter Pattern

**Intent:** Convert the interface of a class into another interface clients expect.

```
USE CASES: Integrating legacy systems, third-party library wrappers

class OldPaymentSystem:
    def make_payment(self, amount_in_cents):
        print(f"Charged {amount_in_cents} cents")

class ModernPaymentInterface(ABC):
    @abstractmethod
    def pay(self, amount_in_dollars: float): ...

class PaymentAdapter(ModernPaymentInterface):
    def __init__(self, old_system: OldPaymentSystem):
        self.old_system = old_system

    def pay(self, amount_in_dollars: float):
        cents = int(amount_in_dollars * 100)
        self.old_system.make_payment(cents)

# Usage
adapter = PaymentAdapter(OldPaymentSystem())
adapter.pay(29.99)  # Converts to 2999 cents internally
```

### 20.2 Decorator Pattern

**Intent:** Attach additional responsibilities to an object dynamically.

```
USE CASES: Adding features to streams (Java I/O), middleware, logging, caching

class DataSource(ABC):
    @abstractmethod
    def write(self, data: str): ...
    @abstractmethod
    def read(self) -> str: ...

class FileDataSource(DataSource):
    def __init__(self, filename):
        self.filename = filename
    def write(self, data):
        print(f"Writing '{data}' to {self.filename}")
    def read(self):
        return f"data from {self.filename}"

class EncryptionDecorator(DataSource):
    def __init__(self, source: DataSource):
        self.source = source
    def write(self, data):
        encrypted = f"[encrypted:{data}]"
        self.source.write(encrypted)
    def read(self):
        return f"[decrypted:{self.source.read()}]"

class CompressionDecorator(DataSource):
    def __init__(self, source: DataSource):
        self.source = source
    def write(self, data):
        compressed = f"[compressed:{data}]"
        self.source.write(compressed)
    def read(self):
        return f"[decompressed:{self.source.read()}]"

# Stack decorators:
source = CompressionDecorator(EncryptionDecorator(FileDataSource("data.txt")))
source.write("hello")
# Output: Writing '[compressed:[encrypted:hello]]' to data.txt
```

### 20.3 Facade Pattern

**Intent:** Provide a simplified interface to a complex subsystem.

```
USE CASES: Complex library wrappers, system initialization, API simplification

class VideoDecoder:
    def decode(self, filename): print(f"Decoding {filename}")

class AudioMixer:
    def mix(self, audio_track): print(f"Mixing audio")

class SubtitleRenderer:
    def render(self, subtitle_file): print(f"Rendering subtitles")

class VideoPlayer:
    def play(self, video_data): print(f"Playing video")

# Facade
class MediaPlayerFacade:
    def __init__(self):
        self.decoder = VideoDecoder()
        self.mixer = AudioMixer()
        self.subtitles = SubtitleRenderer()
        self.player = VideoPlayer()

    def play(self, filename):
        video = self.decoder.decode(filename)
        self.mixer.mix("audio_track")
        self.subtitles.render("subs.srt")
        self.player.play(video)

# Client: simple one-line call
MediaPlayerFacade().play("movie.mp4")
```

### 20.4 Proxy Pattern

**Intent:** Provide a surrogate or placeholder for another object.

```
USE CASES: Lazy loading, access control, caching, logging

class DatabaseQuery(ABC):
    @abstractmethod
    def execute(self, sql: str): ...

class RealDatabaseQuery(DatabaseQuery):
    def execute(self, sql):
        print(f"Executing: {sql}")
        return f"Results for: {sql}"

class CachingProxy(DatabaseQuery):
    def __init__(self, real_db: RealDatabaseQuery):
        self.real_db = real_db
        self.cache = {}

    def execute(self, sql):
        if sql in self.cache:
            print(f"Cache hit for: {sql}")
            return self.cache[sql]
        result = self.real_db.execute(sql)
        self.cache[sql] = result
        return result

# Usage
db = CachingProxy(RealDatabaseQuery())
db.execute("SELECT * FROM users")  # Hits real DB
db.execute("SELECT * FROM users")  # Returns from cache
```

---

## Chapter 21: Design Patterns — Behavioral

### 21.1 Strategy Pattern

**Intent:** Define a family of algorithms, encapsulate each one, and make them interchangeable.

```
USE CASES: Sorting algorithms, pricing strategies, authentication methods, compression

class PricingStrategy(ABC):
    @abstractmethod
    def calculate(self, base_price: float) -> float: ...

class RegularPricing(PricingStrategy):
    def calculate(self, base_price):
        return base_price

class PremiumPricing(PricingStrategy):
    def calculate(self, base_price):
        return base_price * 0.8  # 20% discount

class SeasonalPricing(PricingStrategy):
    def calculate(self, base_price):
        return base_price * 1.25  # 25% markup

class ShoppingCart:
    def __init__(self, pricing: PricingStrategy):
        self.pricing = pricing
        self.items = []

    def add_item(self, name, price):
        self.items.append((name, price))

    def total(self):
        return sum(self.pricing.calculate(p) for _, p in self.items)

    def set_pricing(self, pricing: PricingStrategy):
        self.pricing = pricing  # Can change at runtime!

# Usage
cart = ShoppingCart(RegularPricing())
cart.add_item("Laptop", 1000)
print(cart.total())  # 1000

cart.set_pricing(PremiumPricing())
print(cart.total())  # 800
```

### 21.2 Observer Pattern

**Intent:** Define a one-to-many dependency so that when one object changes state, all its dependents are notified.

```
USE CASES: Event systems, UI updates, notification services, stock price monitoring

class EventEmitter:
    def __init__(self):
        self._listeners = {}

    def on(self, event: str, callback):
        if event not in self._listeners:
            self._listeners[event] = []
        self._listeners[event].append(callback)

    def emit(self, event: str, data=None):
        for callback in self._listeners.get(event, []):
            callback(data)

    def off(self, event: str, callback):
        if event in self._listeners:
            self._listeners[event].remove(callback)

# Usage
class OrderService:
    def __init__(self, events: EventEmitter):
        self.events = events

    def place_order(self, order):
        # Process order...
        self.events.emit("order_placed", order)

class EmailService:
    def send_confirmation(self, order):
        print(f"Email sent for order {order['id']}")

class InventoryService:
    def update_stock(self, order):
        print(f"Stock updated for order {order['id']}")

# Wire up
events = EventEmitter()
email_svc = EmailService()
inventory_svc = InventoryService()

events.on("order_placed", email_svc.send_confirmation)
events.on("order_placed", inventory_svc.update_stock)

order_svc = OrderService(events)
order_svc.place_order({"id": 123, "items": ["laptop"]})
# Both email and inventory are notified automatically
```

### 21.3 State Pattern

**Intent:** Allow an object to alter its behavior when its internal state changes.

```
USE CASES: Vending machines, order status, document workflows, game states

class OrderState(ABC):
    @abstractmethod
    def next(self, order): ...
    @abstractmethod
    def prev(self, order): ...
    @abstractmethod
    def status(self) -> str: ...

class PendingState(OrderState):
    def next(self, order):
        order.state = ConfirmedState()
    def prev(self, order):
        order.state = CancelledState()
    def status(self):
        return "PENDING"

class ConfirmedState(OrderState):
    def next(self, order):
        order.state = ShippedState()
    def prev(self, order):
        order.state = PendingState()
    def status(self):
        return "CONFIRMED"

class ShippedState(OrderState):
    def next(self, order):
        order.state = DeliveredState()
    def prev(self, order):
        print("Cannot un-ship!")
    def status(self):
        return "SHIPPED"

class DeliveredState(OrderState):
    def next(self, order):
        print("Already delivered!")
    def prev(self, order):
        print("Cannot un-deliver!")
    def status(self):
        return "DELIVERED"

class Order:
    def __init__(self):
        self.state = PendingState()

    def next_state(self):
        self.state.next(self)

    def prev_state(self):
        self.state.prev(self)

# Usage
order = Order()
print(order.state.status())  # PENDING
order.next_state()
print(order.state.status())  # CONFIRMED
order.next_state()
print(order.state.status())  # SHIPPED
```

### 21.4 Command Pattern

**Intent:** Encapsulate a request as an object, allowing parameterization, queuing, and undo.

```
USE CASES: Undo/redo, transaction logging, task queues, macro recording

class Command(ABC):
    @abstractmethod
    def execute(self): ...
    @abstractmethod
    def undo(self): ...

class AddTextCommand(Command):
    def __init__(self, document, text, position):
        self.document = document
        self.text = text
        self.position = position

    def execute(self):
        self.document.insert(self.position, self.text)

    def undo(self):
        self.document.delete(self.position, len(self.text))

class TextEditor:
    def __init__(self):
        self.content = ""
        self.history = []

    def insert(self, position, text):
        self.content = self.content[:position] + text + self.content[position:]

    def delete(self, position, length):
        self.content = self.content[:position] + self.content[position + length:]

    def execute(self, command: Command):
        command.execute()
        self.history.append(command)

    def undo(self):
        if self.history:
            command = self.history.pop()
            command.undo()
```

### Design Patterns Summary

```
┌─────────────────────────────────────────────────────────────────┐
│              DESIGN PATTERNS CHEAT SHEET                         │
├──────────┬──────────────────┬────────────────────────────────────┤
│ Category │ Pattern          │ When to Use                        │
├──────────┼──────────────────┼────────────────────────────────────┤
│CREATIONAL│ Singleton        │ Exactly one instance needed         │
│          │ Factory Method   │ Object type decided at runtime      │
│          │ Abstract Factory │ Families of related objects          │
│          │ Builder          │ Complex object, step-by-step        │
│          │ Prototype        │ Clone existing objects               │
├──────────┼──────────────────┼────────────────────────────────────┤
│STRUCTURAL│ Adapter          │ Incompatible interfaces             │
│          │ Decorator        │ Add behavior dynamically            │
│          │ Facade           │ Simplify complex subsystem          │
│          │ Proxy            │ Control access/add functionality    │
│          │ Composite        │ Tree structures (part-whole)        │
│          │ Bridge           │ Separate abstraction from impl.     │
├──────────┼──────────────────┼────────────────────────────────────┤
│BEHAVIORAL│ Strategy         │ Interchangeable algorithms          │
│          │ Observer         │ Event notification                  │
│          │ State            │ Behavior changes with state         │
│          │ Command          │ Encapsulate actions (undo/redo)     │
│          │ Template Method  │ Algorithm skeleton, steps vary      │
│          │ Chain of Resp.   │ Pass request along handlers         │
│          │ Iterator         │ Sequential access to collection     │
│          │ Mediator         │ Centralize complex communications   │
└──────────┴──────────────────┴────────────────────────────────────┘
```

---

## Chapter 22: UML & Class Diagrams

### 22.1 Relationships

```
ASSOCIATION: "uses" (general relationship)
  ┌──────────┐           ┌──────────┐
  │ Teacher  │──────────▶│ Student  │
  └──────────┘           └──────────┘
  Teacher teaches Student

AGGREGATION: "has-a" (weak ownership, can exist independently)
  ┌──────────┐    ◇      ┌──────────┐
  │Department│◇─────────▶│ Employee │
  └──────────┘           └──────────┘
  Department has Employees (employees exist without department)

COMPOSITION: "owns-a" (strong ownership, lifecycle dependent)
  ┌──────────┐    ◆      ┌──────────┐
  │  House   │◆─────────▶│   Room   │
  └──────────┘           └──────────┘
  House owns Rooms (rooms don't exist without house)

INHERITANCE: "is-a" (generalization)
  ┌──────────┐
  │  Animal  │
  └────▲─────┘
       │ (extends)
  ┌────┴─────┐
  │   Dog    │
  └──────────┘
  Dog IS-A Animal

IMPLEMENTATION: "can-do" (interface realization)
  ┌──────────────┐
  │ «interface»  │
  │  Flyable     │
  └──────▲───────┘
         │ (implements)
  ┌──────┴───────┐
  │    Bird      │
  └──────────────┘

MULTIPLICITY:
  1    → exactly one
  0..1 → zero or one
  *    → zero or more
  1..* → one or more
  3..5 → three to five
```

### 22.2 Class Diagram Notation

```
┌────────────────────────────────────┐
│           «abstract»               │
│            Vehicle                 │
├────────────────────────────────────┤
│ - id: String                       │  - private
│ # make: String                     │  # protected
│ # model: String                    │  + public
│ + year: int                        │
├────────────────────────────────────┤
│ + start(): void                    │
│ + stop(): void                     │
│ + getDetails(): String             │
│ + {abstract} fuelType(): String    │  italic = abstract
└────────────────────────────────────┘
              ▲
              │
    ┌─────────┴──────────┐
    │                    │
┌───┴────────────┐  ┌───┴────────────┐
│   ElectricCar  │  │   GasCar       │
├────────────────┤  ├────────────────┤
│ - batteryLevel │  │ - fuelLevel    │
├────────────────┤  ├────────────────┤
│ + charge()     │  │ + refuel()     │
│ + fuelType()   │  │ + fuelType()   │
└────────────────┘  └────────────────┘
```

---

# PART V: LLD INTERVIEW PROBLEMS WITH SOLUTIONS

---

## Problem 11: Design a Parking Lot System

**Companies that ask this:** Amazon, Google, Microsoft, Adobe, Uber, Grab, Goldman Sachs
**Difficulty:** Medium | **Frequency:** Very High (most common LLD question)

### Requirements

- Multi-floor parking lot with different spot sizes
- Vehicle types: Motorcycle, Car, Truck
- Spot types: Compact, Regular, Large
- Issue ticket on entry, calculate fee on exit
- Display available spots per floor
- Support multiple entry/exit points

### Class Design

```
ENTITIES AND RELATIONSHIPS:

┌────────────────────┐
│    ParkingLot       │ (Singleton)
│    ──────────       │
│    - name           │
│    - floors[]       │ ◆──── ParkingFloor (1..*)
│    - entryPanels[]  │
│    - exitPanels[]   │
│    ──────────       │
│    + getAvailable() │
│    + isFull()       │
└────────────────────┘
          │
          │ contains
          ▼
┌────────────────────┐
│   ParkingFloor     │
│   ─────────────    │
│   - floorNumber    │
│   - spots[]        │ ◆──── ParkingSpot (1..*)
│   - displayBoard   │
│   ─────────────    │
│   + assignSpot()   │
│   + freeSpot()     │
└────────────────────┘
          │
          │ contains
          ▼
┌────────────────────┐       ┌────────────────────┐
│   «abstract»       │       │   «abstract»       │
│   ParkingSpot      │       │   Vehicle           │
│   ──────────       │       │   ───────           │
│   - id             │       │   - licensePlate    │
│   - isOccupied     │       │   - type            │
│   - vehicle        │◀──────│   ───────           │
│   - spotType       │       │   + getType()       │
│   ──────────       │       └────────┬────────────┘
│   + assignVehicle()│                │
│   + removeVehicle()│       ┌────────┼────────┐
└───────┬────────────┘       │        │        │
        │              ┌─────┴──┐ ┌───┴───┐ ┌──┴─────┐
   ┌────┼────┐         │Motor-  │ │  Car  │ │ Truck  │
   │    │    │         │cycle   │ │       │ │        │
┌──┴─┐┌─┴──┐┌┴──┐     └────────┘ └───────┘ └────────┘
│Comp││Reg ││Lrg│
│Spot││Spot││Spt│
└────┘└────┘└───┘

┌────────────────────┐       ┌────────────────────┐
│   ParkingTicket    │       │  «interface»       │
│   ─────────────    │       │  PricingStrategy    │
│   - ticketId       │       │  ──────────────     │
│   - vehicle        │       │  + calculate(       │
│   - spot           │       │     entryTime,      │
│   - entryTime      │       │     exitTime,       │
│   - exitTime       │       │     vehicleType)    │
│   - amount         │       └────────┬────────────┘
│   ─────────────    │                │
│   + calculateFee() │       ┌────────┼──────────┐
└────────────────────┘       │        │          │
                         ┌───┴────┐┌──┴───┐┌────┴───┐
                         │Hourly  ││Flat  ││Dynamic │
                         │Pricing ││Rate  ││Pricing │
                         └────────┘└──────┘└────────┘
```

### Key Code (Python)

```python
from abc import ABC, abstractmethod
from enum import Enum
from datetime import datetime
import threading

class VehicleType(Enum):
    MOTORCYCLE = 1
    CAR = 2
    TRUCK = 3

class SpotType(Enum):
    COMPACT = 1
    REGULAR = 2
    LARGE = 3

VEHICLE_TO_SPOT = {
    VehicleType.MOTORCYCLE: [SpotType.COMPACT, SpotType.REGULAR, SpotType.LARGE],
    VehicleType.CAR: [SpotType.REGULAR, SpotType.LARGE],
    VehicleType.TRUCK: [SpotType.LARGE],
}

class Vehicle:
    def __init__(self, license_plate: str, vehicle_type: VehicleType):
        self.license_plate = license_plate
        self.vehicle_type = vehicle_type

class ParkingSpot:
    def __init__(self, spot_id: str, spot_type: SpotType, floor: int):
        self.spot_id = spot_id
        self.spot_type = spot_type
        self.floor = floor
        self.vehicle = None
        self.is_occupied = False

    def assign(self, vehicle: Vehicle):
        self.vehicle = vehicle
        self.is_occupied = True

    def release(self):
        self.vehicle = None
        self.is_occupied = False

class PricingStrategy(ABC):
    @abstractmethod
    def calculate(self, hours: float, vehicle_type: VehicleType) -> float: ...

class HourlyPricing(PricingStrategy):
    RATES = {
        VehicleType.MOTORCYCLE: 10,
        VehicleType.CAR: 20,
        VehicleType.TRUCK: 30,
    }
    def calculate(self, hours, vehicle_type):
        import math
        return math.ceil(hours) * self.RATES[vehicle_type]

class ParkingTicket:
    _counter = 0
    _lock = threading.Lock()

    def __init__(self, vehicle: Vehicle, spot: ParkingSpot):
        with ParkingTicket._lock:
            ParkingTicket._counter += 1
            self.ticket_id = f"T-{ParkingTicket._counter:06d}"
        self.vehicle = vehicle
        self.spot = spot
        self.entry_time = datetime.now()
        self.exit_time = None
        self.amount = 0.0

class ParkingLot:
    _instance = None
    _lock = threading.Lock()

    def __new__(cls, *args, **kwargs):
        if cls._instance is None:
            with cls._lock:
                if cls._instance is None:
                    cls._instance = super().__new__(cls)
        return cls._instance

    def __init__(self, name, num_floors, spots_per_floor):
        if hasattr(self, '_initialized'):
            return
        self._initialized = True
        self.name = name
        self.spots = []
        self.active_tickets = {}
        self.pricing = HourlyPricing()
        self._spot_lock = threading.Lock()
        self._init_spots(num_floors, spots_per_floor)

    def _init_spots(self, num_floors, spots_per_floor):
        for floor in range(1, num_floors + 1):
            for i in range(spots_per_floor):
                spot_type = SpotType.COMPACT if i < spots_per_floor // 3 \
                    else SpotType.REGULAR if i < 2 * spots_per_floor // 3 \
                    else SpotType.LARGE
                self.spots.append(ParkingSpot(f"F{floor}-S{i+1}", spot_type, floor))

    def park_vehicle(self, vehicle: Vehicle):
        with self._spot_lock:
            spot = self._find_spot(vehicle.vehicle_type)
            if not spot:
                raise Exception("No available spot")
            spot.assign(vehicle)
            ticket = ParkingTicket(vehicle, spot)
            self.active_tickets[ticket.ticket_id] = ticket
            return ticket

    def _find_spot(self, vehicle_type):
        allowed = VEHICLE_TO_SPOT[vehicle_type]
        for spot in self.spots:
            if not spot.is_occupied and spot.spot_type in allowed:
                return spot
        return None

    def unpark_vehicle(self, ticket_id: str):
        ticket = self.active_tickets.get(ticket_id)
        if not ticket:
            raise Exception("Invalid ticket")
        ticket.exit_time = datetime.now()
        hours = (ticket.exit_time - ticket.entry_time).total_seconds() / 3600
        ticket.amount = self.pricing.calculate(hours, ticket.vehicle.vehicle_type)
        ticket.spot.release()
        del self.active_tickets[ticket_id]
        return ticket

    def get_availability(self):
        available = {}
        for spot in self.spots:
            if not spot.is_occupied:
                key = (spot.floor, spot.spot_type.name)
                available[key] = available.get(key, 0) + 1
        return available
```

### Design Patterns Used
- **Singleton:** ParkingLot (only one instance)
- **Strategy:** PricingStrategy (interchangeable pricing)
- **Factory:** Could add VehicleFactory for creating vehicles
- **Observer:** Could add notification when spots become available

---

## Problem 12: Design an Elevator System

**Companies that ask this:** Amazon, Microsoft, Google, Oracle, Intuit
**Difficulty:** Hard | **Frequency:** Medium

### Requirements

- Multiple elevators in a building
- Passengers request from any floor, specify direction
- Optimize for minimum wait time
- Handle concurrent requests

### Key Classes

```
┌───────────────────────┐     ┌───────────────────────┐
│   ElevatorSystem       │     │   «enum» Direction    │
│   ────────────────     │     │   ─────────────       │
│   - elevators[]        │     │   UP                  │
│   - requestQueue       │     │   DOWN                │
│   ────────────────     │     │   IDLE                │
│   + requestElevator()  │     └───────────────────────┘
│   + assignElevator()   │
└──────────┬─────────────┘     ┌───────────────────────┐
           │                   │   «interface»         │
           │ contains          │   SchedulingStrategy  │
           ▼                   │   ──────────────────  │
┌───────────────────────┐     │   + selectElevator()  │
│   Elevator            │     └───────────┬───────────┘
│   ────────            │               │
│   - id                │     ┌─────────┼──────────┐
│   - currentFloor      │     │         │          │
│   - direction         │  ┌──┴───┐  ┌──┴───┐  ┌──┴───┐
│   - destinationFloors │  │SCAN  │  │LOOK  │  │Short │
│   - state             │  │(C-SCAN)│ │      │  │Seek  │
│   ────────            │  └──────┘  └──────┘  └──────┘
│   + moveToFloor()     │
│   + addDestination()  │
│   + openDoors()       │
│   + closeDoors()      │
└───────────────────────┘
```

### Scheduling Algorithm (SCAN / Elevator Algorithm)

```
SCAN Algorithm:
  1. Continue in current direction
  2. Stop at all requested floors along the way
  3. When no more requests in current direction → reverse

Example:
  Elevator at floor 5, going UP
  Requests: [2, 7, 3, 9, 1]

  Phase 1 (UP):   5 → 7 → 9
  Phase 2 (DOWN): 9 → 3 → 2 → 1

  This is like a disk arm scheduling algorithm!
```

```python
class Elevator:
    def __init__(self, elevator_id, total_floors):
        self.id = elevator_id
        self.current_floor = 0
        self.direction = Direction.IDLE
        self.up_stops = set()
        self.down_stops = set()

    def add_request(self, floor, direction):
        if direction == Direction.UP:
            self.up_stops.add(floor)
        else:
            self.down_stops.add(floor)
        if self.direction == Direction.IDLE:
            self.direction = direction

    def move(self):
        if self.direction == Direction.UP:
            if self.up_stops:
                next_floor = min(f for f in self.up_stops if f >= self.current_floor)
                self.current_floor = next_floor
                self.up_stops.discard(next_floor)
            if not self.up_stops:
                self.direction = Direction.DOWN if self.down_stops else Direction.IDLE
        elif self.direction == Direction.DOWN:
            if self.down_stops:
                next_floor = max(f for f in self.down_stops if f <= self.current_floor)
                self.current_floor = next_floor
                self.down_stops.discard(next_floor)
            if not self.down_stops:
                self.direction = Direction.UP if self.up_stops else Direction.IDLE

class ElevatorSystem:
    def __init__(self, num_elevators, num_floors):
        self.elevators = [Elevator(i, num_floors) for i in range(num_elevators)]

    def request(self, floor, direction):
        best = min(self.elevators,
                   key=lambda e: self._cost(e, floor, direction))
        best.add_request(floor, direction)

    def _cost(self, elevator, floor, direction):
        if elevator.direction == Direction.IDLE:
            return abs(elevator.current_floor - floor)
        if elevator.direction == direction:
            if direction == Direction.UP and elevator.current_floor <= floor:
                return floor - elevator.current_floor
            if direction == Direction.DOWN and elevator.current_floor >= floor:
                return elevator.current_floor - floor
        return float('inf')  # Penalize opposite direction
```

---

## Problem 13: Design an LRU Cache

**Companies that ask this:** Google, Amazon, Meta, Microsoft, Netflix, Adobe, Apple
**Difficulty:** Medium | **Frequency:** Very High

### Requirements

- O(1) GET and PUT operations
- Fixed capacity
- Evict least recently used item when full
- Thread-safe

### Data Structure: HashMap + Doubly Linked List

```
STRUCTURE:

  HashMap: key → Node (O(1) lookup)
  Doubly Linked List: maintains access order

  HEAD ↔ [Most Recent] ↔ ... ↔ [Least Recent] ↔ TAIL
         (newest)                  (oldest → evict)

  GET(key):
    1. Find node via HashMap → O(1)
    2. Move node to head (most recently used) → O(1)
    3. Return value

  PUT(key, value):
    1. If key exists → update value, move to head
    2. If key doesn't exist:
       a. If at capacity → remove TAIL node, delete from HashMap
       b. Create new node, add to HEAD, add to HashMap
```

### Implementation

```python
import threading

class Node:
    def __init__(self, key=0, value=0):
        self.key = key
        self.value = value
        self.prev = None
        self.next = None

class LRUCache:
    def __init__(self, capacity: int):
        self.capacity = capacity
        self.cache = {}
        self.head = Node()  # Sentinel head
        self.tail = Node()  # Sentinel tail
        self.head.next = self.tail
        self.tail.prev = self.head
        self.lock = threading.Lock()

    def get(self, key: int) -> int:
        with self.lock:
            if key not in self.cache:
                return -1
            node = self.cache[key]
            self._move_to_head(node)
            return node.value

    def put(self, key: int, value: int):
        with self.lock:
            if key in self.cache:
                node = self.cache[key]
                node.value = value
                self._move_to_head(node)
            else:
                if len(self.cache) >= self.capacity:
                    tail = self._pop_tail()
                    del self.cache[tail.key]
                new_node = Node(key, value)
                self.cache[key] = new_node
                self._add_to_head(new_node)

    def _add_to_head(self, node):
        node.prev = self.head
        node.next = self.head.next
        self.head.next.prev = node
        self.head.next = node

    def _remove_node(self, node):
        node.prev.next = node.next
        node.next.prev = node.prev

    def _move_to_head(self, node):
        self._remove_node(node)
        self._add_to_head(node)

    def _pop_tail(self):
        tail = self.tail.prev
        self._remove_node(tail)
        return tail

# Usage
cache = LRUCache(3)
cache.put(1, "A")
cache.put(2, "B")
cache.put(3, "C")
cache.get(1)        # Returns "A", moves 1 to front
cache.put(4, "D")   # Evicts key 2 (least recently used)
cache.get(2)        # Returns -1 (evicted)
```

---

## Problem 14: Design a Library Management System

**Companies that ask this:** Amazon, Google, Microsoft, Infosys, TCS
**Difficulty:** Easy-Medium | **Frequency:** Medium

### Key Classes

```python
from enum import Enum
from datetime import datetime, timedelta

class BookStatus(Enum):
    AVAILABLE = "available"
    CHECKED_OUT = "checked_out"
    RESERVED = "reserved"
    LOST = "lost"

class Book:
    def __init__(self, isbn, title, author, copies=1):
        self.isbn = isbn
        self.title = title
        self.author = author
        self.total_copies = copies
        self.available_copies = copies

class Member:
    MAX_BOOKS = 5
    LOAN_DAYS = 14
    FINE_PER_DAY = 1.0

    def __init__(self, member_id, name):
        self.member_id = member_id
        self.name = name
        self.checked_out = []
        self.fines = 0.0

    def can_checkout(self):
        return len(self.checked_out) < self.MAX_BOOKS and self.fines == 0

class Loan:
    def __init__(self, book, member):
        self.book = book
        self.member = member
        self.checkout_date = datetime.now()
        self.due_date = self.checkout_date + timedelta(days=Member.LOAN_DAYS)
        self.return_date = None

    def is_overdue(self):
        return datetime.now() > self.due_date and self.return_date is None

class Library:
    def __init__(self):
        self.books = {}
        self.members = {}
        self.active_loans = []

    def checkout(self, isbn, member_id):
        book = self.books.get(isbn)
        member = self.members.get(member_id)
        if not book or book.available_copies <= 0:
            raise Exception("Book not available")
        if not member or not member.can_checkout():
            raise Exception("Member cannot checkout")
        book.available_copies -= 1
        loan = Loan(book, member)
        member.checked_out.append(loan)
        self.active_loans.append(loan)
        return loan

    def return_book(self, isbn, member_id):
        loan = next((l for l in self.active_loans
                     if l.book.isbn == isbn and l.member.member_id == member_id), None)
        if not loan:
            raise Exception("No active loan found")
        loan.return_date = datetime.now()
        loan.book.available_copies += 1
        if loan.is_overdue():
            days_late = (loan.return_date - loan.due_date).days
            loan.member.fines += days_late * Member.FINE_PER_DAY
        loan.member.checked_out.remove(loan)
        self.active_loans.remove(loan)

    def search(self, query):
        results = []
        for book in self.books.values():
            if query.lower() in book.title.lower() or query.lower() in book.author.lower():
                results.append(book)
        return results
```

---

## Problem 15: Design a Chess Game

**Companies that ask this:** Amazon, Microsoft, Google, Goldman Sachs
**Difficulty:** Hard | **Frequency:** Medium

### Key Design

```
CLASSES:
┌─────────────┐     ┌──────────────┐     ┌──────────────┐
│    Game      │────▶│    Board     │────▶│    Square    │ (8×8)
│ ──────       │     │ ──────       │     │ ──────       │
│ - players[2] │     │ - squares[][] │     │ - row, col   │
│ - board      │     │ ──────       │     │ - piece      │
│ - currentTurn│     │ + movePiece()│     └──────────────┘
│ - status     │     │ + isCheck()  │           │
│ ──────       │     └──────────────┘           │ contains
│ + makeMove() │                          ┌─────▼─────┐
│ + isGameOver()│                         │ «abstract» │
└──────────────┘                          │   Piece    │
                                          │ ──────     │
                                          │ - color    │
                                          │ - position │
                                          │ ──────     │
                                          │+canMove()  │
                                          │+getValid   │
                                          │ Moves()    │
                                          └─────┬──────┘
                              ┌────────┬────────┼────────┬────────┐
                              │        │        │        │        │
                           ┌──┴──┐ ┌───┴──┐ ┌──┴───┐ ┌──┴──┐ ┌──┴───┐
                           │King │ │Queen │ │Bishop│ │Rook │ │Knight│
                           └─────┘ └──────┘ └──────┘ └─────┘ └──────┘

Key: Each piece overrides canMove() with its own movement rules
  - King: 1 square any direction + castling
  - Queen: Any number of squares in any direction
  - Bishop: Diagonal only
  - Rook: Horizontal/vertical only
  - Knight: L-shaped (2+1), can jump over pieces
  - Pawn: Forward 1 (2 from start), diagonal capture, en passant
```

### Movement Validation Pattern

```python
class Piece(ABC):
    def __init__(self, color, position):
        self.color = color
        self.position = position

    @abstractmethod
    def get_valid_moves(self, board) -> list:
        pass

    def can_move(self, board, target):
        return target in self.get_valid_moves(board)

class Rook(Piece):
    def get_valid_moves(self, board):
        moves = []
        directions = [(0,1), (0,-1), (1,0), (-1,0)]
        for dr, dc in directions:
            r, c = self.position
            while True:
                r, c = r + dr, c + dc
                if not board.in_bounds(r, c):
                    break
                target_piece = board.get_piece(r, c)
                if target_piece is None:
                    moves.append((r, c))
                elif target_piece.color != self.color:
                    moves.append((r, c))
                    break
                else:
                    break
        return moves

class Game:
    def __init__(self):
        self.board = Board()
        self.players = [Player("white"), Player("black")]
        self.current_turn = 0
        self.status = GameStatus.ACTIVE

    def make_move(self, from_pos, to_pos):
        piece = self.board.get_piece(*from_pos)
        if piece is None or piece.color != self.current_player().color:
            raise InvalidMoveError("Not your piece")
        if not piece.can_move(self.board, to_pos):
            raise InvalidMoveError("Invalid move")
        self.board.move_piece(from_pos, to_pos)
        if self.board.is_checkmate(self._opponent_color()):
            self.status = GameStatus.CHECKMATE
        elif self.board.is_stalemate(self._opponent_color()):
            self.status = GameStatus.STALEMATE
        self.current_turn = 1 - self.current_turn
```

---

## Problem 16: Design a Movie Ticket Booking System

**Companies that ask this:** Amazon, BookMyShow, Fandango, Uber
**Difficulty:** Medium | **Frequency:** Medium

### Core Challenge: Seat Locking (Preventing Double Booking)

```python
import threading
from datetime import datetime, timedelta

class SeatStatus(Enum):
    AVAILABLE = "available"
    LOCKED = "locked"        # Temporarily held during booking
    BOOKED = "booked"

class Seat:
    def __init__(self, seat_id, row, number, seat_type):
        self.seat_id = seat_id
        self.row = row
        self.number = number
        self.seat_type = seat_type  # REGULAR, PREMIUM, VIP

class ShowSeat:
    LOCK_DURATION = timedelta(minutes=10)

    def __init__(self, show, seat):
        self.show = show
        self.seat = seat
        self.status = SeatStatus.AVAILABLE
        self.locked_by = None
        self.locked_at = None
        self.lock = threading.Lock()

    def try_lock(self, user_id):
        with self.lock:
            if self.status == SeatStatus.LOCKED:
                if datetime.now() - self.locked_at > self.LOCK_DURATION:
                    self.status = SeatStatus.AVAILABLE  # Lock expired
            if self.status != SeatStatus.AVAILABLE:
                return False
            self.status = SeatStatus.LOCKED
            self.locked_by = user_id
            self.locked_at = datetime.now()
            return True

    def confirm(self, user_id):
        with self.lock:
            if self.status != SeatStatus.LOCKED or self.locked_by != user_id:
                return False
            self.status = SeatStatus.BOOKED
            return True

class BookingService:
    def book_seats(self, show_id, seat_ids, user_id):
        show_seats = self._get_show_seats(show_id, seat_ids)
        locked = []
        try:
            for ss in show_seats:
                if not ss.try_lock(user_id):
                    raise Exception(f"Seat {ss.seat.seat_id} unavailable")
                locked.append(ss)
            payment = self._process_payment(user_id, show_seats)
            for ss in locked:
                ss.confirm(user_id)
            return Booking(user_id, show_id, seat_ids, payment)
        except Exception as e:
            for ss in locked:
                ss.status = SeatStatus.AVAILABLE  # Rollback
            raise e
```

---

## Problem 17: Design a Vending Machine

**Companies that ask this:** Amazon, Microsoft, Oracle, VMware
**Difficulty:** Medium | **Frequency:** Medium

### Key Pattern: State Pattern

```python
class VendingMachineState(ABC):
    @abstractmethod
    def insert_coin(self, machine, amount): ...
    @abstractmethod
    def select_product(self, machine, product_code): ...
    @abstractmethod
    def dispense(self, machine): ...
    @abstractmethod
    def cancel(self, machine): ...

class IdleState(VendingMachineState):
    def insert_coin(self, machine, amount):
        machine.balance += amount
        machine.state = HasMoneyState()
        print(f"Inserted {amount}. Balance: {machine.balance}")
    def select_product(self, machine, code):
        print("Please insert coins first")
    def dispense(self, machine):
        print("Please insert coins and select a product")
    def cancel(self, machine):
        print("Nothing to cancel")

class HasMoneyState(VendingMachineState):
    def insert_coin(self, machine, amount):
        machine.balance += amount
        print(f"Balance: {machine.balance}")
    def select_product(self, machine, code):
        product = machine.inventory.get(code)
        if not product or product.quantity <= 0:
            print("Product unavailable")
            return
        if machine.balance < product.price:
            print(f"Need {product.price - machine.balance} more")
            return
        machine.selected_product = product
        machine.state = DispensingState()
        machine.state.dispense(machine)
    def dispense(self, machine):
        print("Please select a product first")
    def cancel(self, machine):
        print(f"Returning {machine.balance}")
        machine.balance = 0
        machine.state = IdleState()

class DispensingState(VendingMachineState):
    def insert_coin(self, machine, amount):
        print("Please wait, dispensing...")
    def select_product(self, machine, code):
        print("Please wait, dispensing...")
    def dispense(self, machine):
        product = machine.selected_product
        product.quantity -= 1
        change = machine.balance - product.price
        print(f"Dispensing {product.name}. Change: {change}")
        machine.balance = 0
        machine.selected_product = None
        machine.state = IdleState()
    def cancel(self, machine):
        print("Cannot cancel during dispensing")

class VendingMachine:
    def __init__(self):
        self.state = IdleState()
        self.balance = 0
        self.inventory = {}
        self.selected_product = None

    def insert_coin(self, amount):
        self.state.insert_coin(self, amount)

    def select_product(self, code):
        self.state.select_product(self, code)

    def cancel(self):
        self.state.cancel(self)
```

---

## Problem 18: Design Snake & Ladder Game

**Companies that ask this:** Amazon, Microsoft, Flipkart, Swiggy
**Difficulty:** Easy | **Frequency:** Medium

```python
import random

class Board:
    def __init__(self, size=100):
        self.size = size
        self.snakes = {}   # head -> tail (goes down)
        self.ladders = {}  # bottom -> top (goes up)

    def add_snake(self, head, tail):
        assert head > tail
        self.snakes[head] = tail

    def add_ladder(self, bottom, top):
        assert top > bottom
        self.ladders[bottom] = top

    def get_final_position(self, position):
        if position in self.snakes:
            print(f"  Snake! {position} -> {self.snakes[position]}")
            return self.snakes[position]
        if position in self.ladders:
            print(f"  Ladder! {position} -> {self.ladders[position]}")
            return self.ladders[position]
        return position

class Player:
    def __init__(self, name):
        self.name = name
        self.position = 0

class Dice:
    def __init__(self, num_dice=1, faces=6):
        self.num_dice = num_dice
        self.faces = faces

    def roll(self):
        return sum(random.randint(1, self.faces) for _ in range(self.num_dice))

class Game:
    def __init__(self, players, board, dice):
        self.players = players
        self.board = board
        self.dice = dice
        self.current_turn = 0
        self.winner = None

    def play_turn(self):
        player = self.players[self.current_turn]
        roll = self.dice.roll()
        new_pos = player.position + roll
        print(f"{player.name} rolled {roll}: {player.position} -> {new_pos}")

        if new_pos > self.board.size:
            print(f"  Over {self.board.size}, stays at {player.position}")
        elif new_pos == self.board.size:
            player.position = new_pos
            self.winner = player
            print(f"{player.name} WINS!")
        else:
            player.position = self.board.get_final_position(new_pos)

        self.current_turn = (self.current_turn + 1) % len(self.players)

    def play(self):
        while not self.winner:
            self.play_turn()
        return self.winner
```

---

# PART VI: ADVANCED TOPICS

---

## Chapter 23: Consensus Algorithms (Paxos & Raft)

### 23.1 Why Consensus?

In distributed systems, multiple nodes must agree on a single value (e.g., who is the leader, what is the committed data). Consensus algorithms solve this even when some nodes fail.

### 23.2 Raft (The Understandable Consensus Algorithm)

```
RAFT NODE STATES:

  ┌──────────┐    timeout     ┌───────────┐    wins election   ┌──────────┐
  │ FOLLOWER │──────────────▶│ CANDIDATE │──────────────────▶│  LEADER  │
  │          │◀──────────────│           │◀──────────────────│          │
  └──────────┘  discovers    └───────────┘   discovers       └──────────┘
                higher term    loses election  higher term
                leader                         leader

LEADER ELECTION:
  1. Followers expect regular heartbeats from leader
  2. If no heartbeat for election_timeout → become Candidate
  3. Candidate increments term, votes for itself
  4. Sends RequestVote RPC to all other nodes
  5. If majority votes → becomes Leader
  6. New Leader sends heartbeats to all followers

LOG REPLICATION:
  1. Client sends write to Leader
  2. Leader appends to its log
  3. Leader sends AppendEntries RPC to all followers
  4. Followers append to their logs and ACK
  5. Once majority ACK → Leader commits entry
  6. Leader notifies client of success
  7. Committed entries are applied to state machine

  Leader:   [1][2][3][4][5] ← committed up to 5
  Follower1:[1][2][3][4][5] ← in sync
  Follower2:[1][2][3][4]    ← slightly behind (OK)
  Follower3:[1][2][3]       ← more behind (will catch up)

SAFETY GUARANTEES:
  • Election Safety: At most one leader per term
  • Leader Append-Only: Never overwrites/deletes entries
  • Log Matching: If two logs have same index+term, all prior entries match
  • Leader Completeness: Committed entry exists in all future leaders' logs
```

### 23.3 Paxos (Brief Overview)

```
Three Roles:
  Proposer:  Proposes values
  Acceptor:  Votes on proposals
  Learner:   Learns the chosen value

Phase 1 (Prepare):
  Proposer → Acceptors: "Prepare(n)" (n = proposal number)
  Acceptors → Proposer: "Promise" (won't accept proposals < n)

Phase 2 (Accept):
  Proposer → Acceptors: "Accept(n, value)"
  Acceptors → Proposer: "Accepted"
  If majority accepts → value is chosen

Paxos vs Raft:
  Paxos: More theoretically general, harder to implement
  Raft: Designed for understandability, easier to implement
  Both: Equivalent in terms of safety guarantees
  Production: Raft is more commonly used (etcd, Consul, CockroachDB)
```

### Interview Question (Consensus)

> **Q: "How do you ensure data consistency across 5 replicas when the leader crashes?"**
> **Asked at:** Google, Amazon (DynamoDB team), CockroachDB, MongoDB
>
> **Answer:** Use Raft consensus. When the leader crashes:
> 1. Followers detect missing heartbeats after election_timeout
> 2. One becomes Candidate, starts election
> 3. Gets majority votes → becomes new Leader
> 4. New Leader has all committed entries (guaranteed by Raft safety)
> 5. Replicates any uncommitted entries from its log
> 6. Resumes normal operation
>
> No committed data is lost. Uncommitted entries may be lost (client should retry). Total failover time: election_timeout + election duration ≈ 1-5 seconds.

---

## Chapter 24: Distributed Transactions

### 24.1 Two-Phase Commit (2PC)

```
PHASE 1 (Prepare/Vote):
  Coordinator → All Participants: "Can you commit?"
  Each Participant: Write to WAL, lock resources, respond YES or NO

PHASE 2 (Commit/Abort):
  If ALL said YES:
    Coordinator → All Participants: "COMMIT"
  If ANY said NO:
    Coordinator → All Participants: "ABORT"

  Coordinator          Participant A      Participant B
      │──── Prepare ──────▶│                  │
      │──── Prepare ────────────────────────▶│
      │                    │                  │
      │◀──── YES ──────────│                  │
      │◀──── YES ────────────────────────────│
      │                    │                  │
      │──── COMMIT ───────▶│                  │
      │──── COMMIT ──────────────────────────▶│
      │                    │                  │
      │◀──── ACK ──────────│                  │
      │◀──── ACK ────────────────────────────│

  Problem: Coordinator crash between Phase 1 and 2 → participants blocked!
  This is the "blocking problem" of 2PC.
```

### 24.2 Saga Pattern

```
SAGA: Sequence of local transactions with compensating actions

  Order Saga:
  ┌──────────┐    ┌──────────┐    ┌──────────┐    ┌──────────┐
  │ Create   │───▶│ Reserve  │───▶│ Charge   │───▶│ Confirm  │
  │ Order    │    │ Inventory│    │ Payment  │    │ Shipping │
  └──────────┘    └──────────┘    └──────────┘    └──────────┘

  If Payment fails:
  ┌──────────┐    ┌──────────┐    ┌──────────┐
  │ Cancel   │◀───│ Release  │◀───│ Payment  │ ✗ FAILED
  │ Order    │    │ Inventory│    │ Failed   │
  └──────────┘    └──────────┘    └──────────┘
  (compensating)  (compensating)

  Two Approaches:
  CHOREOGRAPHY: Each service listens for events and acts
    + Simple, decoupled
    - Hard to track overall flow, circular dependencies

  ORCHESTRATION: Central saga coordinator manages the flow
    + Easy to understand, centralized logic
    - Single point of failure, tighter coupling
```

---

## Chapter 25: Event-Driven Architecture & CQRS

### 25.1 Event-Driven Architecture (EDA)

```
Traditional Request-Response:
  Service A ──request──▶ Service B ──response──▶ Service A
  Tight coupling: A must know about B

Event-Driven:
  Service A ──event──▶ Event Bus ──event──▶ Service B
                                  ──event──▶ Service C
                                  ──event──▶ Service D
  Loose coupling: A doesn't know who consumes events

EVENT SOURCING:
  Instead of storing current state, store all events:

  Traditional:  Account { balance: 750 }

  Event Sourced:
    Event 1: AccountCreated { initial_balance: 1000 }
    Event 2: MoneyWithdrawn { amount: 200 }
    Event 3: MoneyDeposited { amount: 50 }
    Event 4: MoneyWithdrawn { amount: 100 }

    Current state = replay all events: 1000 - 200 + 50 - 100 = 750

  Benefits:
  • Complete audit trail
  • Can rebuild state at any point in time
  • Can create new read models from historical events
  • Natural fit for event-driven microservices
```

### 25.2 CQRS (Command Query Responsibility Segregation)

```
Traditional: Same model for reads and writes

CQRS: Separate models optimized for each

  ┌──────────┐                              ┌──────────┐
  │  Client  │                              │  Client  │
  │  (Write) │                              │  (Read)  │
  └────┬─────┘                              └────┬─────┘
       │                                         │
  ┌────▼─────────┐                         ┌─────▼────────┐
  │  Command     │                         │  Query       │
  │  Handler     │                         │  Handler     │
  │  (validates, │                         │  (optimized  │
  │   writes)    │                         │   for reads) │
  └────┬─────────┘                         └─────┬────────┘
       │                                         │
  ┌────▼─────────┐    Event/Sync          ┌──────▼───────┐
  │  Write DB    │───────────────────────▶│  Read DB     │
  │  (normalized)│                        │(denormalized)│
  │  PostgreSQL  │                        │  Elasticsearch│
  └──────────────┘                        │  Redis        │
                                          └──────────────┘

  Benefits:
  • Write DB optimized for consistency (normalized, ACID)
  • Read DB optimized for speed (denormalized, cached)
  • Scale reads and writes independently
  • Different query patterns don't conflict

  Challenges:
  • Eventual consistency between write and read models
  • More complex to implement and maintain
```

---

## Chapter 26: Bloom Filters & Probabilistic Data Structures

### 26.1 Bloom Filter

```
PROBLEM: "Is this element in the set?" (membership test)
  With 10 billion URLs, HashSet uses ~300GB of memory

BLOOM FILTER:
  Probabilistic data structure
  • Can say "definitely NOT in the set" ← always correct
  • Can say "PROBABLY in the set" ← may be false positive
  • Cannot say "definitely in the set"
  • Cannot delete elements

HOW IT WORKS:
  Bit array of m bits, k hash functions

  INSERT("hello"):
    h1("hello") = 3   → set bit 3
    h2("hello") = 7   → set bit 7
    h3("hello") = 11  → set bit 11

  Bit array: [0,0,0,1,0,0,0,1,0,0,0,1,0,0,0]
                    ^           ^           ^

  CHECK("hello"):
    h1 = 3 → bit 3 is 1? YES
    h2 = 7 → bit 7 is 1? YES
    h3 = 11 → bit 11 is 1? YES
    Result: PROBABLY in set

  CHECK("world"):
    h1 = 5 → bit 5 is 0? NO!
    Result: DEFINITELY NOT in set (one zero = certain absence)

  False Positive Rate: ~(1 - e^(-kn/m))^k
    k=10, m=10n → ~1% false positive rate

USE CASES:
  • Web crawler: "Have I crawled this URL?" (avoid re-crawling)
  • Spell checker: "Is this word in the dictionary?"
  • CDN: "Is this content cached?"
  • Database: "Does this key exist?" (avoid disk I/O)
  • Used by: Google Chrome (malicious URL check), Medium, Bitcoin
```

### 26.2 Other Probabilistic Structures

```
HYPERLOGLOG:
  Estimates cardinality (count of unique elements)
  Uses ~12 KB memory to count billions of unique items
  Accuracy: ±2%
  Use: Count unique visitors, unique search queries
  Used by: Redis PFCOUNT, Google BigQuery

COUNT-MIN SKETCH:
  Estimates frequency of elements in a stream
  Use: Track trending topics, frequency counting
  Used by: AT&T, network traffic analysis
```

---

## Chapter 27: Leader Election

### 27.1 Why Leader Election?

In distributed systems, many tasks need a single coordinator:
- Database write master
- Distributed lock manager
- Task scheduler
- Cluster coordinator

### 27.2 Approaches

```
BULLY ALGORITHM:
  1. When current leader fails:
  2. Higher-ID nodes bully lower-ID nodes
  3. Highest available ID becomes leader
  Simple but generates lots of messages

RAFT-BASED ELECTION:
  (See Chapter 23)

ZOOKEEPER-BASED:
  1. Each node creates an ephemeral sequential znode
  2. Node with lowest sequence number is the leader
  3. Other nodes watch the next-lower node
  4. If leader dies → ephemeral node disappears → next node becomes leader

  /election/
    ├── node_0000001  ← Leader
    ├── node_0000002  ← watches 0000001
    ├── node_0000003  ← watches 0000002
    └── node_0000004  ← watches 0000003
```

---

## Chapter 28: Designing for AI/ML Systems

### 28.1 ML System Design (Emerging Interview Category)

```
COMMON ML SYSTEM DESIGN QUESTIONS (2025-2026):
  • Design a recommendation system (Netflix, Amazon, YouTube)
  • Design a spam detection system (Gmail)
  • Design a search ranking system (Google)
  • Design a fraud detection system (Stripe, PayPal)
  • Design an LLM-powered chatbot system (OpenAI, Google)

GENERAL ML SYSTEM ARCHITECTURE:

  ┌──────────┐    ┌──────────┐    ┌──────────────┐    ┌──────────┐
  │  Data    │───▶│ Feature  │───▶│   Model      │───▶│  Serving │
  │  Pipeline│    │  Store   │    │  Training     │    │  Layer   │
  │          │    │          │    │              │    │          │
  │ Kafka    │    │ Redis    │    │  GPU Cluster │    │  REST/   │
  │ Spark    │    │ Feature  │    │  TensorFlow  │    │  gRPC    │
  │ Airflow  │    │ DB       │    │  PyTorch     │    │  API     │
  └──────────┘    └──────────┘    └──────────────┘    └──────────┘
       │                               │                    │
       │          ┌────────────────────┐│                    │
       └─────────▶│ Model Registry    │◀┘                    │
                  │ (MLflow, Vertex)  │──────────────────────┘
                  └────────────────────┘

RECOMMENDATION SYSTEM (Simplified):
  Stage 1: Candidate Generation (narrow 10M items → 1000)
    - Collaborative filtering
    - Content-based filtering
    - ANN (Approximate Nearest Neighbors)

  Stage 2: Ranking (rank 1000 → top 50)
    - Deep learning model
    - Features: user history, item features, context

  Stage 3: Re-ranking (business rules, diversity)
    - Remove already-seen items
    - Ensure diversity
    - Apply business rules (promoted content)
```

---

# PART VII: INTERVIEW STRATEGY & RESOURCES

---

## Chapter 29: The 45-Minute Interview Playbook

### Minute-by-Minute Strategy

```
┌──────────────────────────────────────────────────────────────┐
│           45-MINUTE SYSTEM DESIGN INTERVIEW                   │
├────────┬─────────────────────────────────────────────────────┤
│  Time  │ Activity                                             │
├────────┼─────────────────────────────────────────────────────┤
│  0-5   │ REQUIREMENTS                                        │
│  min   │ • Ask 3-5 clarifying questions                      │
│        │ • Write down FRs and NFRs on whiteboard             │
│        │ • Confirm scope with interviewer                    │
│        │ • KEY: "Should I focus on X or Y?"                  │
├────────┼─────────────────────────────────────────────────────┤
│  5-10  │ ESTIMATION & API                                    │
│  min   │ • Quick back-of-envelope: QPS, storage, bandwidth  │
│        │ • Define 3-5 core API endpoints                     │
│        │ • Define data model / schema                        │
├────────┼─────────────────────────────────────────────────────┤
│ 10-25  │ HIGH-LEVEL DESIGN                                   │
│  min   │ • Draw the architecture (boxes + arrows)            │
│        │ • Explain each component's role                     │
│        │ • Show data flow for main use cases                 │
│        │ • This is the CORE of your interview                │
├────────┼─────────────────────────────────────────────────────┤
│ 25-40  │ DEEP DIVE                                           │
│  min   │ • Interviewer picks 1-2 components to zoom into    │
│        │ • Show depth: specific algorithms, trade-offs       │
│        │ • Discuss failure scenarios and how to handle them  │
│        │ • This is where senior vs junior separates          │
├────────┼─────────────────────────────────────────────────────┤
│ 40-45  │ WRAP UP                                             │
│  min   │ • Summarize how design meets requirements           │
│        │ • Discuss trade-offs you'd reconsider               │
│        │ • Mention things you'd add with more time           │
│        │ • Ask the interviewer a good question               │
└────────┴─────────────────────────────────────────────────────┘
```

### Magic Phrases That Impress Interviewers

```
SHOW TRADE-OFF THINKING:
  "I chose X over Y because in this context, [reason]."
  "The trade-off here is [A] vs [B]. Given our requirements, I lean toward [A]."

SHOW SCALABILITY AWARENESS:
  "This works at 10K QPS, but at 1M QPS we'd need to [change]."
  "If we're optimizing for reads, we should [approach]."

SHOW FAILURE AWARENESS:
  "What happens if this component goes down? We need [fallback]."
  "Single point of failure here — let's add redundancy."

SHOW EXPERIENCE:
  "In my experience, [X] works well because [reason]."
  "I've seen this pattern at [context], and it handles [scenario] well."

NAVIGATE AMBIGUITY:
  "Let me start with the simplest design and then add complexity."
  "There are a few approaches here. Let me walk through the trade-offs."
```

---

## Chapter 30: Common Mistakes & How to Avoid Them

### Top 10 Mistakes

```
1. DIVING INTO SOLUTION WITHOUT REQUIREMENTS
   Fix: Always spend first 5 minutes on requirements

2. NOT DOING BACK-OF-ENVELOPE MATH
   Fix: Even rough estimates show you think about scale

3. OVER-ENGINEERING FROM THE START
   Fix: Start simple, add complexity as needed

4. NOT DISCUSSING TRADE-OFFS
   Fix: For every decision, mention the alternative and why you didn't choose it

5. IGNORING FAILURE SCENARIOS
   Fix: Ask yourself "What if X dies?" for every component

6. MONOLOGUING (talking without checking in)
   Fix: Pause every 3-5 minutes: "Does this approach make sense?"

7. JUMPING TO SPECIFIC TECHNOLOGIES TOO EARLY
   Fix: Describe the component's role first, then suggest technologies

8. NOT DRAWING DIAGRAMS
   Fix: Always draw! Visual communication is 10x clearer

9. TRYING TO BE PERFECT
   Fix: There is no perfect answer. Show your thinking process.

10. IGNORING NON-FUNCTIONAL REQUIREMENTS
    Fix: Always address latency, availability, consistency, and scalability
```

---

## Chapter 31: Study Plan (4-Week, 8-Week, 12-Week)

### 4-Week Plan (Intensive)

```
Week 1: Foundations
  Day 1-2: Scalability, Load Balancing, Caching
  Day 3-4: Databases (SQL vs NoSQL, Sharding, Replication)
  Day 5:   CAP Theorem, Consistent Hashing
  Day 6-7: Practice: Design URL Shortener, Design Rate Limiter

Week 2: Building Blocks + LLD Basics
  Day 1-2: Message Queues, API Design, Microservices
  Day 3-4: OOP, SOLID Principles
  Day 5-6: Design Patterns (Singleton, Factory, Strategy, Observer)
  Day 7:   Practice: Design Parking Lot, Design LRU Cache

Week 3: HLD Practice
  Day 1:   Design Twitter / News Feed
  Day 2:   Design WhatsApp / Chat System
  Day 3:   Design YouTube / Video Streaming
  Day 4:   Design Uber / Ride-Sharing
  Day 5:   Design Notification System
  Day 6:   Design Web Crawler
  Day 7:   Design Autocomplete

Week 4: LLD Practice + Review
  Day 1:   Design Elevator System
  Day 2:   Design Chess Game
  Day 3:   Design Booking System
  Day 4:   Advanced: Consensus, Distributed Transactions
  Day 5-6: Mock interviews (practice with a friend)
  Day 7:   Review weak areas
```

### 8-Week Plan (Balanced)

```
Weeks 1-2:  Foundations (all building blocks)
Weeks 3-4:  LLD Fundamentals (OOP, SOLID, all design patterns)
Weeks 5-6:  HLD Practice (7-10 problems)
Weeks 7:    LLD Practice (5-8 problems)
Week 8:     Advanced topics + mock interviews
```

### 12-Week Plan (Thorough)

```
Weeks 1-3:   Foundations (deep dive into each building block)
Weeks 4-5:   LLD Fundamentals (extensive pattern practice)
Weeks 6-8:   HLD Practice (10-15 problems, 2 per week)
Weeks 9-10:  LLD Practice (8-10 problems)
Week 11:     Advanced topics (consensus, distributed txns, CQRS)
Week 12:     Mock interviews (3-4 mocks) + review
```

---

## Appendix: References & Resources

### Books
1. **"Designing Data-Intensive Applications"** by Martin Kleppmann — The bible of distributed systems
2. **"System Design Interview Volume 1 & 2"** by Alex Xu — Interview-focused, excellent problem walkthroughs
3. **"Head First Design Patterns"** by Eric Freeman — Best intro to design patterns
4. **"Clean Architecture"** by Robert C. Martin — Architecture principles
5. **"Building Microservices"** by Sam Newman — Microservices architecture

### Online Courses & Platforms
1. **Grokking the System Design Interview** (Educative.io) — Gold standard for interview prep
2. **Grokking the Low-Level Design Interview** (Educative.io) — LLD focused
3. **System Design Primer** (github.com/donnemartin) — Free, comprehensive GitHub repo
4. **ByteByteGo** (bytebytego.com) by Alex Xu — Visual system design content
5. **Design Gurus** (designgurus.io) — Courses and practice

### YouTube Channels
1. **Gaurav Sen** — Clear explanations of SD concepts
2. **Tech Dummies (Narendra L)** — Detailed HLD problems
3. **Tushar Roy** — Design patterns and LLD
4. **System Design Interview** — Alex Xu's channel
5. **Hussein Nasser** — Database and networking deep dives

### Practice Platforms
1. **LeetCode** — System design discuss section
2. **Pramp** — Free mock interviews
3. **Interviewing.io** — Practice with engineers from top companies
4. **Exponent** — System design mock interviews

### GitHub Repositories
1. **system-design-primer** (donnemartin) — 200K+ stars, comprehensive
2. **awesome-system-design** — Curated list of resources
3. **system-design-101** (ByteByteGo) — Visual guides

### Company-Specific Preparation

```
┌──────────────┬────────────────────────────────────────────────┐
│ Company      │ Focus Areas & Common Questions                 │
├──────────────┼────────────────────────────────────────────────┤
│ Google       │ Scalability, Distributed Systems               │
│              │ URL Shortener, Web Crawler, YouTube, Search    │
│              │ Emphasis on back-of-envelope math              │
├──────────────┼────────────────────────────────────────────────┤
│ Amazon       │ Microservices, Leadership Principles           │
│              │ Rate Limiter, Notification System, DynamoDB    │
│              │ Emphasis on trade-offs and customer impact     │
├──────────────┼────────────────────────────────────────────────┤
│ Meta         │ Social features, Scale                         │
│              │ News Feed, Chat System, Instagram, Live Video  │
│              │ Emphasis on real-time and fan-out problems      │
├──────────────┼────────────────────────────────────────────────┤
│ Microsoft    │ Enterprise systems, Azure services             │
│              │ File Storage, Search, Collaboration tools      │
│              │ Emphasis on reliability and enterprise scale    │
├──────────────┼────────────────────────────────────────────────┤
│ Netflix      │ Streaming, Recommendations, Resilience         │
│              │ Video Streaming, Recommendation Engine         │
│              │ Emphasis on availability and chaos engineering  │
├──────────────┼────────────────────────────────────────────────┤
│ Uber/Lyft    │ Geo-spatial, Real-time systems                 │
│              │ Ride Matching, Location Tracking, ETA          │
│              │ Emphasis on proximity search and real-time      │
├──────────────┼────────────────────────────────────────────────┤
│ Stripe       │ Payment systems, Consistency                   │
│              │ Payment Gateway, Rate Limiter, Idempotency     │
│              │ Emphasis on correctness and fault tolerance     │
└──────────────┴────────────────────────────────────────────────┘
```

---

## Quick Reference: System Design Cheat Sheet

```
┌──────────────────────────────────────────────────────────────────┐
│              SYSTEM DESIGN DECISION MATRIX                        │
├─────────────────────┬────────────────────────────────────────────┤
│ Need                │ Solution                                    │
├─────────────────────┼────────────────────────────────────────────┤
│ Handle more reads   │ Cache (Redis), Read replicas, CDN          │
│ Handle more writes  │ Message queue, Sharding, Write-behind cache│
│ Low latency         │ Cache, CDN, In-memory processing           │
│ High availability   │ Replication, Failover, Multi-region        │
│ Strong consistency  │ Single master, 2PC, Raft consensus         │
│ Search              │ Elasticsearch, Inverted index              │
│ Real-time updates   │ WebSockets, SSE, Pub/Sub                   │
│ File storage        │ S3, GCS, HDFS                              │
│ Analytics           │ Data warehouse, Columnar DB, OLAP          │
│ Unique IDs          │ UUID, Snowflake, DB sequences              │
│ Rate limiting       │ Token bucket + Redis                       │
│ Authentication      │ JWT, OAuth 2.0, Session tokens             │
│ Geo queries         │ GeoHash, QuadTree, R-Tree                  │
│ Autocomplete        │ Trie, Prefix search, Elasticsearch        │
│ Deduplication       │ Bloom filter, HashSet                      │
│ Time-series data    │ InfluxDB, TimescaleDB, partitioned by time│
│ Graph relationships │ Neo4j, Amazon Neptune, adjacency list      │
│ Job scheduling      │ Celery, Airflow, cron + message queue     │
│ Service discovery   │ Consul, Eureka, Kubernetes DNS             │
│ Configuration       │ etcd, Consul, AWS Parameter Store          │
│ Monitoring          │ Prometheus + Grafana, DataDog              │
│ Logging             │ ELK Stack, Splunk, CloudWatch              │
│ Tracing             │ Jaeger, Zipkin, AWS X-Ray                  │
└─────────────────────┴────────────────────────────────────────────┘
```

---

**Congratulations!** You've completed the System Design Guidebook. Remember: system design is a skill that improves with practice. The frameworks and patterns in this guide will serve you well, but the real learning happens when you practice explaining your designs out loud, draw diagrams, and do mock interviews.

**Final Advice from 15 Years of Interviewing:**
1. There is no single "right" answer — show your thinking
2. Trade-offs matter more than the solution itself
3. Start simple, add complexity when the interviewer probes
4. Communicate constantly — silence is your enemy
5. Practice explaining designs to non-engineers (if they understand, you're ready)

---

*This guidebook was compiled from industry experience, public resources, and real interview patterns observed across hundreds of system design interviews at top technology companies.*
