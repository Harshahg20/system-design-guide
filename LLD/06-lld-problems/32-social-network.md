# Design a Social Network (LLD)

> **Difficulty:** Medium–Hard · **Frequently reported at:** Meta/Facebook, LinkedIn, Twitter/X, Snap, Amazon (friend graph + feed are staples) · **Time budget:** 45–60 min
> **Patterns used:** [Strategy](../04-behavioral-patterns/03-strategy.md) (feed generation) · [Observer](../04-behavioral-patterns/02-observer.md) (notifications, fan-out) · [Facade](../03-structural-patterns/05-facade.md) · graph algorithms (BFS, mutual-friend counting)
> **Roadmap topic mapped:** [Roadmap → LLD map](../07-topic-mapping/01-roadmap-to-lld-map.md) · **HLD companions:** [News feed (Twitter)](../../HLD/13-case-studies/10-news-feed-twitter.md), [Instagram](../../HLD/13-case-studies/12-instagram-photo-sharing.md), [Notification system](../../HLD/13-case-studies/09-notification-system.md)

## 1. Problem statement & clarifying questions

Design the core of a social network: users connect as **friends** (graph), publish **posts** with visibility rules, like/comment, see a **personalised feed**, and receive **notifications**.

| Question | Why | Assumption |
|---|---|---|
| Symmetric friendship (Facebook) or follow (Twitter)? | Graph direction | Symmetric, with request → accept |
| Feed ordering? | Strategy | Chronological, ranked, and precomputed (push); pluggable |
| Privacy? | Visibility filtering | `PUBLIC` / `FRIENDS` per post |
| Notifications? | Observer | Friend request/accepted, like, comment |
| Friend suggestions / degrees of separation? | Graph algorithms | Friends-of-friends by mutual count; BFS distance |
| Scale (celebrity users)? | Fan-out choice | Discuss push vs pull trade-offs; implement all three feed strategies |
| Media, search, groups, messaging? | Scope | Out of scope |

## 2. Requirements

**Functional:** register users; send/accept friend requests; create posts (visibility); like (idempotent) and comment; generate a feed for a viewer; friend suggestions; mutual friends; shortest connection path; notifications.
**Non-functional:** feed algorithm swappable at runtime/per-experiment; adding a notification channel does not touch core code; privacy is enforced at read time; thread-safe mutations; graph operations efficient for sparse graphs.
**Out of scope:** media upload, search, groups/pages, blocking/muting, ads, persistence, real-time push transport.

## 3. Actors & use cases

**Actors:** User, Notification subscriber(s), Feed generator (system).
**Use cases:** connect · post · like/comment · read feed · get suggestions · be notified.

```mermaid
sequenceDiagram
    participant U as Author
    participant N as SocialNetwork
    participant G as SocialGraph
    participant F as FeedFanout (listener)
    participant S as NotificationService (listener)
    U->>N: post("hello")
    N->>N: store post, index by author
    N-->>F: POST_CREATED
    F->>G: friends(author)
    F->>F: push post id to each friend's timeline
    Note over N,S: like/comment -> events -> notifications
```

## 4. Core entities & relationships

```mermaid
classDiagram
    class User { +id +name }
    class Post {
        +id +text +ts
        +visibility
        +likes set
        +comments list
    }
    class SocialGraph {
        -adj dict
        -pending dict
        +request() accept()
        +friends(u) mutual(a,b)
        +suggestions(u,k)
        +distance(a,b)
    }
    class SocialNetwork {
        +register() post() like() comment()
        +send_request() accept_request()
        +feed(viewer, strategy)
        +subscribe(listener)
    }
    class FeedStrategy {
        <<interface>>
        +build(net, viewer, limit)*
    }
    class EventListener {
        <<interface>>
        +on_event(e)*
    }
    SocialNetwork o-- SocialGraph
    SocialNetwork o-- Post
    SocialNetwork o-- User
    SocialNetwork --> FeedStrategy : per call
    SocialNetwork o-- EventListener
    Post --> User : author
    FeedStrategy <|-- PullChronological
    FeedStrategy <|-- PullRanked
    FeedStrategy <|-- PushFeed
    EventListener <|-- NotificationService
    EventListener <|-- FeedFanout
    PushFeed --> FeedFanout
    FeedFanout --> SocialGraph
```

**SRP:** `SocialGraph` = relationships only; `SocialNetwork` = coordination + invariants; strategies = ordering policy; listeners = side-effects (notifications, fan-out).

## 5. Design decisions & patterns

1. **Graph as adjacency sets.** `dict[user_id → set[user_id]]`: friendship test `O(1)`, neighbours `O(deg)`, memory `O(V+E)`. Adjacency matrix (`V²`) is wrong for sparse social graphs. Friend requests live in a separate pending map so the graph only contains *accepted* edges.
2. **Mutual friends / suggestions.** Intersect adjacency sets `O(min(deg a, deg b))`; suggestions = count friends-of-friends not already friends, take top-k with `heapq.nlargest` — `O(Σ deg(friend))`. **Degrees of separation** = BFS with a depth cap (here 6), `O(V+E)` worst case, typically tiny due to the cap. At Facebook scale you'd precompute/approximate and use bidirectional BFS.
3. **Strategy for feed generation** ([Strategy](../04-behavioral-patterns/03-strategy.md)). Three interchangeable algorithms behind `build(net, viewer, limit)`:
   - `PullChronological` — *fan-out on read*: gather friends' posts at request time. Simple, always fresh, `O(F·P)` per read.
   - `PullRanked` — score = `engagement × affinity × 0.5^(age/half_life)`; shows how ML/ranking slots in; `heapq.nlargest` gives `O(N log k)`.
   - `PushFeed` — *fan-out on write*: reads the precomputed timeline; `O(limit)` per read but writes cost `O(friends)`.
   Real systems use a **hybrid**: push for normal users, pull for celebrities (to avoid a million-write fan-out) — see [HLD news feed](../../HLD/13-case-studies/10-news-feed-twitter.md).
4. **Observer for side-effects** ([Observer](../04-behavioral-patterns/02-observer.md)). `SocialNetwork` publishes typed `Event`s; `NotificationService` and `FeedFanout` subscribe. Add email/push/analytics by adding listeners — the core is closed for modification. Rejected: calling `notify()` and `fanout()` inline inside `post()`.
5. **Privacy enforced on read** by `_visible()` in every strategy (and again in `PushFeed`): the precomputed timeline is a *hint*, not an authorisation decision — unfriending or visibility changes must take effect immediately.
6. **Idempotent likes** via a `set` of user ids: double clicks and retries don't inflate counts or spam notifications.
7. **Logical clock** instead of wall time: deterministic demo/tests; production uses a timestamp or Snowflake-style id ([ID generation](../../HLD/12-distributed-systems-advanced/05-distributed-locking-and-id-generation.md)).

## 6. Implementation (Python)

```python
"""Social network LLD: friend graph, feed generation Strategy (pull/ranked/push), Observer notifications."""
from __future__ import annotations

import heapq
import itertools
import threading
from abc import ABC, abstractmethod
from collections import defaultdict, deque
from dataclasses import dataclass, field
from enum import Enum


class Visibility(Enum):
    PUBLIC = "public"
    FRIENDS = "friends"


class EventType(Enum):
    FRIEND_REQUEST = "friend_request"
    FRIEND_ACCEPTED = "friend_accepted"
    POST_CREATED = "post_created"
    POST_LIKED = "post_liked"
    COMMENTED = "commented"


@dataclass(frozen=True)
class User:
    id: int
    name: str


@dataclass
class Post:
    id: int
    author: User
    text: str
    ts: int  # logical clock; production uses a timestamp
    visibility: Visibility = Visibility.FRIENDS
    likes: set[int] = field(default_factory=set)
    comments: list[tuple[int, str]] = field(default_factory=list)


@dataclass(frozen=True)
class Event:
    type: EventType
    actor: User
    target: User | None = None
    post: Post | None = None


# ---------------------------------------------------------------- graph
class SocialGraph:
    """Undirected friendship graph stored as adjacency sets: O(1) edge test, O(deg) neighbours."""

    def __init__(self) -> None:
        self._adj: dict[int, set[int]] = defaultdict(set)
        self._pending: dict[int, set[int]] = defaultdict(set)  # to_user -> {from_users}

    def request(self, a: int, b: int) -> None:
        if a == b or b in self._adj[a]:
            raise ValueError("invalid friend request")
        self._pending[b].add(a)

    def accept(self, b: int, a: int) -> None:
        if a not in self._pending[b]:
            raise ValueError("no such request")
        self._pending[b].discard(a)
        self._adj[a].add(b)
        self._adj[b].add(a)

    def friends(self, u: int) -> set[int]:
        return set(self._adj[u])

    def mutual(self, a: int, b: int) -> set[int]:
        return self._adj[a] & self._adj[b]

    def suggestions(self, u: int, k: int = 3) -> list[tuple[int, int]]:
        """Friends-of-friends ranked by number of mutual friends: O(sum of neighbours' degrees)."""
        counts: dict[int, int] = defaultdict(int)
        for f in self._adj[u]:
            for ff in self._adj[f]:
                if ff != u and ff not in self._adj[u]:
                    counts[ff] += 1
        return heapq.nlargest(k, counts.items(), key=lambda kv: (kv[1], -kv[0]))

    def distance(self, a: int, b: int, max_depth: int = 6) -> int | None:  # BFS shortest path
        seen, q = {a}, deque([(a, 0)])
        while q:
            node, d = q.popleft()
            if node == b:
                return d
            if d < max_depth:
                for n in self._adj[node]:
                    if n not in seen:
                        seen.add(n)
                        q.append((n, d + 1))
        return None


# ---------------------------------------------------------------- Observer
class EventListener(ABC):
    @abstractmethod
    def on_event(self, e: Event) -> None: ...


class NotificationService(EventListener):
    def __init__(self) -> None:
        self.inbox: dict[int, list[str]] = defaultdict(list)

    def on_event(self, e: Event) -> None:
        if e.type is EventType.FRIEND_REQUEST:
            self.inbox[e.target.id].append(f"{e.actor.name} sent you a friend request")
        elif e.type is EventType.FRIEND_ACCEPTED:
            self.inbox[e.target.id].append(f"{e.actor.name} accepted your friend request")
        elif e.type is EventType.POST_LIKED and e.post.author.id != e.actor.id:
            self.inbox[e.post.author.id].append(f"{e.actor.name} liked your post #{e.post.id}")
        elif e.type is EventType.COMMENTED and e.post.author.id != e.actor.id:
            self.inbox[e.post.author.id].append(f"{e.actor.name} commented on your post #{e.post.id}")


class FeedFanout(EventListener):
    """Fan-out on write: push post ids into each friend's precomputed inbox (bounded)."""

    def __init__(self, graph: SocialGraph, cap: int = 100) -> None:
        self.graph, self.cap = graph, cap
        self.timeline: dict[int, deque[int]] = defaultdict(lambda: deque(maxlen=cap))

    def on_event(self, e: Event) -> None:
        if e.type is EventType.POST_CREATED:
            for f in self.graph.friends(e.actor.id):
                self.timeline[f].appendleft(e.post.id)


# ---------------------------------------------------------------- Strategy: feed generation
class FeedStrategy(ABC):
    @abstractmethod
    def build(self, net: "SocialNetwork", viewer: User, limit: int) -> list[Post]: ...


def _visible(net: "SocialNetwork", viewer: User, p: Post) -> bool:
    return p.visibility is Visibility.PUBLIC or p.author.id == viewer.id or p.author.id in net.graph.friends(viewer.id)


class PullChronological(FeedStrategy):  # fan-out on read: O(friends x posts)
    def build(self, net, viewer, limit):
        posts = [p for f in net.graph.friends(viewer.id) for p in net.posts_by_author[f] if _visible(net, viewer, p)]
        return sorted(posts, key=lambda p: -p.ts)[:limit]


class PullRanked(FeedStrategy):
    def __init__(self, half_life: float = 5.0) -> None:
        self.half_life = half_life

    def score(self, net: "SocialNetwork", viewer: User, p: Post) -> float:
        age = net.now - p.ts
        engagement = 1 + len(p.likes) + 2 * len(p.comments)
        affinity = 1 + 0.5 * len(net.graph.mutual(viewer.id, p.author.id))
        return engagement * affinity * 0.5 ** (age / self.half_life)  # exponential time decay

    def build(self, net, viewer, limit):
        posts = [p for f in net.graph.friends(viewer.id) for p in net.posts_by_author[f] if _visible(net, viewer, p)]
        return heapq.nlargest(limit, posts, key=lambda p: self.score(net, viewer, p))


class PushFeed(FeedStrategy):  # read the precomputed timeline: O(limit)
    def __init__(self, fanout: FeedFanout) -> None:
        self.fanout = fanout

    def build(self, net, viewer, limit):
        ids = list(self.fanout.timeline[viewer.id])[:limit]
        return [net.posts[i] for i in ids if _visible(net, viewer, net.posts[i])]


# ---------------------------------------------------------------- facade
class SocialNetwork:
    def __init__(self) -> None:
        self.graph = SocialGraph()
        self.users: dict[int, User] = {}
        self.posts: dict[int, Post] = {}
        self.posts_by_author: dict[int, list[Post]] = defaultdict(list)
        self._listeners: list[EventListener] = []
        self._ids, self._clock = itertools.count(1), itertools.count(1)
        self.now = 0
        self._lock = threading.RLock()

    def subscribe(self, l: EventListener) -> None:
        self._listeners.append(l)

    def _tick(self) -> int:
        self.now = next(self._clock)
        return self.now

    def _publish(self, e: Event) -> None:
        for l in self._listeners:
            l.on_event(e)

    def register(self, name: str) -> User:
        with self._lock:
            u = User(next(self._ids), name)
            self.users[u.id] = u
            return u

    def send_request(self, a: User, b: User) -> None:
        with self._lock:
            self.graph.request(a.id, b.id)
            self._publish(Event(EventType.FRIEND_REQUEST, a, b))

    def accept_request(self, b: User, a: User) -> None:
        with self._lock:
            self.graph.accept(b.id, a.id)
            self._publish(Event(EventType.FRIEND_ACCEPTED, b, a))

    def post(self, author: User, text: str, vis: Visibility = Visibility.FRIENDS) -> Post:
        with self._lock:
            p = Post(next(self._ids), author, text, self._tick(), vis)
            self.posts[p.id] = p
            self.posts_by_author[author.id].append(p)
            self._publish(Event(EventType.POST_CREATED, author, post=p))
            return p

    def like(self, user: User, p: Post) -> None:
        with self._lock:
            if user.id not in p.likes:  # idempotent
                p.likes.add(user.id)
                self._publish(Event(EventType.POST_LIKED, user, post=p))

    def comment(self, user: User, p: Post, text: str) -> None:
        with self._lock:
            p.comments.append((user.id, text))
            self._publish(Event(EventType.COMMENTED, user, post=p))

    def feed(self, viewer: User, strategy: FeedStrategy, limit: int = 10) -> list[Post]:
        with self._lock:
            return strategy.build(self, viewer, limit)


def show(label: str, posts: list[Post]) -> None:
    print(f"{label:<14}", [f"{p.author.name}:{p.text}" for p in posts])


if __name__ == "__main__":
    net = SocialNetwork()
    notif, fanout = NotificationService(), FeedFanout(net.graph)
    net.subscribe(notif)
    net.subscribe(fanout)
    alice, bob, carol, dan, eve = (net.register(n) for n in ("alice", "bob", "carol", "dan", "eve"))
    for a, b in [(alice, bob), (alice, carol), (bob, dan), (carol, dan), (dan, eve)]:
        net.send_request(a, b)
        net.accept_request(b, a)

    print("alice's friends:", sorted(net.users[i].name for i in net.graph.friends(alice.id)))
    print("mutual(alice, dan):", sorted(net.users[i].name for i in net.graph.mutual(alice.id, dan.id)))
    print("suggestions for alice:", [(net.users[i].name, c) for i, c in net.graph.suggestions(alice.id)])
    print("degrees alice->eve:", net.graph.distance(alice.id, eve.id), "| alice->nobody:", net.graph.distance(alice.id, 999))

    p1 = net.post(bob, "hello")
    p2 = net.post(carol, "trip!", Visibility.PUBLIC)
    p3 = net.post(dan, "dan's post")      # not alice's friend -> never in her feed
    p4 = net.post(bob, "lunch")
    for u in (alice, dan, eve):
        net.like(u, p2)
    net.like(alice, p2)                    # duplicate like ignored
    net.comment(bob, p2, "wow")
    net.comment(alice, p1, "hi")

    show("chronological", net.feed(alice, PullChronological()))
    show("ranked", net.feed(alice, PullRanked()))
    show("push (fanout)", net.feed(alice, PushFeed(fanout)))
    print("carol's notifications:", notif.inbox[carol.id])
    print("bob's notifications:", notif.inbox[bob.id])
```

**Demo output (real run):**

```text
alice's friends: ['bob', 'carol']
mutual(alice, dan): ['bob', 'carol']
suggestions for alice: [('dan', 2)]
degrees alice->eve: 3 | alice->nobody: None
chronological  ['bob:lunch', 'carol:trip!', 'bob:hello']
ranked         ['carol:trip!', 'bob:hello', 'bob:lunch']
push (fanout)  ['bob:lunch', 'carol:trip!', 'bob:hello']
carol's notifications: ['alice sent you a friend request', 'dan accepted your friend request', 'alice liked your post #7', 'dan liked your post #7', 'eve liked your post #7', 'bob commented on your post #7']
bob's notifications: ['alice sent you a friend request', 'dan accepted your friend request', 'alice commented on your post #6']
```

Reading it: `dan` is a 2-mutual-friend suggestion for `alice` and `eve` is 3 hops away; `dan`'s own post never appears in alice's feed (not a friend); chronological and push feeds agree; the **ranked** feed floats carol's heavily-liked public post above the newer-but-unengaged "lunch" post; the duplicate like produced one notification; carol's inbox shows friend-request, accepted, 3 likes, and a comment.

## 7. Concurrency & consistency considerations

- **Graph edits and post creation** run under one `RLock` in `SocialNetwork`, giving atomic accept (both directions of the edge added together) and consistent reads. Finer-grained alternatives: per-user locks acquired in id order for `accept` (avoids deadlock), lock striping for posts.
- **Read-heavy workload.** Feeds are read orders of magnitude more than written. Options: reader–writer lock, copy-on-write adjacency snapshots, or serve feeds from a cache (timelines are naturally cacheable).
- **Fan-out consistency:** timelines are *eventually consistent* with posts/friendships. Late friend → backfill their recent posts; unfriend → filter on read (done) and lazily evict.
- **Listener ordering:** here synchronous and in registration order. In production publish to a log/queue; consumers are idempotent (event ids) and scaled independently ([pub/sub](../../HLD/07-asynchronism/06-publish-subscribe.md)).
- **Hot users (celebrities):** write amplification on push — switch to pull for users above a follower threshold.
- See [concurrency fundamentals](../05-concurrency/01-concurrency-fundamentals.md).

## 8. Extensibility — "what if the interviewer adds…"

| Follow-up | How the design absorbs it |
|---|---|
| **Follow (asymmetric) model** | Replace `_adj` with `following`/`followers` maps; strategies use `following(viewer)`; fan-out uses `followers(author)`. |
| **Block / mute** | A `PrivacyFilter` (Chain of Responsibility) consulted by `_visible`; no strategy changes. |
| **Hybrid push/pull feed** | `HybridFeed(FeedStrategy)` composes `PushFeed` and `PullChronological` for celebrity authors and merges by timestamp. |
| **Post types (photo, poll, share)** | `Post` subclasses or a `Content` component; feed code unchanged. |
| **Reactions beyond like** | `reactions: dict[user_id, ReactionType]`; event payload carries type. |
| **Notification channels/preferences** | More `EventListener`s + per-user preference check; dedupe/digest as a [Decorator](../03-structural-patterns/04-decorator.md) around a listener. |
| **Pagination / infinite scroll** | `build(..., cursor)` returning `(posts, next_cursor)`; cursor = `(ts, id)` keyset, not offset. |
| **Groups / pages** | Another source of posts: strategies gather from `SubscriptionSource`s rather than only friends. |

## 9. Testing approach

| Test | Intent |
|---|---|
| Distance 3 on a path graph; `None` beyond depth cap | BFS correctness & limits |
| Suggestions & mutual counts on a small graph | Graph algorithms |
| Friends-only post hidden from non-friends | Privacy |
| Push feed and pull-chronological produce the same ordering | Strategy equivalence |
| Strong decay outranks an old liked post | Ranking behaviour |
| Double like → one notification | Idempotency |

```python
import unittest

from social_network import (FeedFanout, NotificationService, PullChronological, PullRanked, PushFeed, SocialNetwork,
                            Visibility)


def build():
    net = SocialNetwork()
    notif, fan = NotificationService(), FeedFanout(net.graph)
    net.subscribe(notif); net.subscribe(fan)
    a, b, c, d = (net.register(n) for n in "abcd")
    for x, y in [(a, b), (b, c), (c, d)]:
        net.send_request(x, y); net.accept_request(y, x)
    return net, notif, fan, a, b, c, d


class SocialTests(unittest.TestCase):
    def test_graph_queries(self):
        net, _, _, a, b, c, d = build()
        self.assertEqual(net.graph.distance(a.id, d.id), 3)
        self.assertIsNone(net.graph.distance(a.id, d.id, max_depth=2))
        self.assertEqual(net.graph.suggestions(a.id), [(c.id, 1)])
        self.assertEqual(net.graph.mutual(a.id, c.id), {b.id})

    def test_friends_only_post_hidden_from_non_friends(self):
        net, _, fan, a, b, c, d = build()
        net.post(b, "secret")
        self.assertEqual([p.text for p in net.feed(a, PullChronological())], ["secret"])
        self.assertEqual(net.feed(d, PullChronological()), [])  # d is not b's friend

    def test_push_and_pull_agree(self):
        net, _, fan, a, b, c, d = build()
        for t in ("1", "2", "3"):
            net.post(b, t)
        self.assertEqual([p.id for p in net.feed(a, PushFeed(fan))], [p.id for p in net.feed(a, PullChronological())])

    def test_ranked_prefers_engaged_posts_and_decays(self):
        net, _, _, a, b, c, d = build()
        old_hit = net.post(b, "old-hit", Visibility.PUBLIC)
        for u in (a, c, d):
            net.like(u, old_hit)
        for i in range(30):
            net.post(b, f"filler{i}")
        newer = net.post(b, "fresh")
        top = net.feed(a, PullRanked(half_life=2.0), limit=1)[0]
        self.assertEqual(top.id, newer.id)  # heavy decay beats an old but liked post

    def test_like_is_idempotent_and_notifies_once(self):
        net, notif, _, a, b, *_ = build()
        p = net.post(b, "x")
        net.like(a, p); net.like(a, p)
        self.assertEqual(sum("liked" in m for m in notif.inbox[b.id]), 1)


if __name__ == "__main__":
    unittest.main()
```

```text
Ran 5 tests in 0.000s
OK
```

## 10. Interview Q&A

**Q1. Why adjacency lists/sets instead of a matrix?** Social graphs are sparse (V in millions, average degree ~100s); matrix is `O(V²)` memory. Sets give `O(1)` edge checks and `O(deg)` iteration.

**Q2. How do you compute friend suggestions?** Count friends-of-friends excluding existing friends/self, rank by mutual count (optionally weighted by recency, workplace, school) and take top-k with a heap: `O(Σ deg)` time, `O(candidates)` space. At scale precompute offline (e.g. MapReduce/Spark) and cache.

**Q3. Push vs pull feeds?** Pull: cheap writes, expensive reads (`O(F·P)`), always fresh, good for celebrities. Push: expensive writes (`O(followers)`), cheap reads, wasteful for inactive users. Hybrid is standard. The Strategy interface lets you A/B all of them.

**Q4. How would you rank a feed?** Score = predicted engagement × affinity × recency decay (here exponential half-life). In production, an ML model over features (author affinity, content type, recent interactions) with the same strategy interface; candidate generation (cheap) then ranking (expensive) on the top few hundred.

**Q5. Where does privacy get enforced and why on read?** At read time in every strategy; precomputed timelines can be stale (unfriend, deleted post, visibility edit). Never rely on write-time fan-out for authorisation.

**Q6. How do notifications avoid being coupled to the core?** Observer: core publishes events, services subscribe. In distributed form: event topic → notification workers → push/email providers with dedupe and rate-limits ([HLD notification system](../../HLD/13-case-studies/09-notification-system.md)).

**Q7. Complexity of shortest connection path?** BFS `O(V+E)` worst case; with depth cap 6 ("six degrees") bounded by the neighbourhood size. Bidirectional BFS roughly square-roots the explored frontier: `O(b^(d/2))` vs `O(b^d)`.

**Q8. How do you make `accept` atomic?** Add both edges and remove the pending request under one lock (or one DB transaction); with per-user locks acquire in ascending id order to prevent AB/BA deadlocks.

**Q9. How do you paginate the feed?** Keyset cursor `(ts, post_id)`; offset pagination duplicates/skips items as new posts arrive. Return `next_cursor`; keep the cursor opaque.

**Q10. What breaks at 100× scale?** Single process memory/locks → shard users (by id) with graph partitioning; timelines in Redis lists with capped length; async fan-out workers; celebrity pull path; cache post bodies; counters (likes) via sharded/approximate counters. See [HLD news feed](../../HLD/13-case-studies/10-news-feed-twitter.md).

## 11. Common mistakes / red flags

- ❌ Storing friendships as a list of pairs or matrix, scanning it for every query.
- ❌ A single `getFeed()` hard-coded to chronological with no extension point.
- ❌ Enforcing privacy only at fan-out time.
- ❌ Likes as an integer counter (double-likes, no per-user state) or non-idempotent notifications.
- ❌ Notification logic inside `post()`/`like()`.
- ❌ Mutating the graph from many threads without a consistent lock order.
- ❌ Offset pagination for feeds; unbounded timeline growth.
- ❌ Ignoring the celebrity/hot-key problem when proposing fan-out-on-write.

## 12. Level calibration

| Level | Expected |
|---|---|
| **Mid** | User/Post/Comment classes, friends as sets, feed = sort friends' posts, direct notification calls. |
| **Senior** | Graph algorithms with complexity, Strategy feeds incl. ranking, Observer events, privacy at read, idempotent likes, tests. |
| **Staff** | Hybrid push/pull with thresholds, timeline cache design, ranking pipeline (candidate gen + ML), sharded graph, eventual consistency/backfill, abuse controls, cursor pagination, metrics for feed quality. |

---

**Sources / further reading (paraphrased):** [ashishps1/awesome-low-level-design](https://github.com/ashishps1/awesome-low-level-design) (social network problem), [donnemartin/system-design-primer](https://github.com/donnemartin/system-design-primer) (social graph / feed discussions), HLD: [News feed](../../HLD/13-case-studies/10-news-feed-twitter.md).
