# Design Stack Overflow (LLD)

> **Difficulty:** Medium · **Frequently reported at:** Amazon, Microsoft, Atlassian, Walmart Labs (a staple in "Grokking OOD"-style and awesome-LLD lists) · **Time budget:** 45 min
> **Patterns used:** [Strategy](../04-behavioral-patterns/03-strategy.md) (reputation rules, search), [Observer](../04-behavioral-patterns/02-observer.md) (notifications), [Composite-ish](../03-structural-patterns/03-composite.md) post hierarchy, [Facade](../03-structural-patterns/05-facade.md) (service) · **Roadmap topic mapped:** [Roadmap → LLD map](../07-topic-mapping/01-roadmap-to-lld-map.md)

## 1. Problem statement & clarifying questions

> "Design a Q&A site like Stack Overflow where users ask questions, answer them, comment and vote."

| Group | Question | Assumption |
|---|---|---|
| Content | Questions, answers, comments — anything else? | Those three; tags on questions; edits/bounties are follow-ups |
| Voting | Who can vote? Change a vote? Own posts? | One vote per user per post, changeable/retractable; **no self-voting** |
| Reputation | How is it earned? | Policy-driven: upvote on question +5, on answer +10, accepted answer +15 (asker +2), downvote −2 for author and −1 for voter; floor of 1 |
| Privileges | Are there reputation gates? | Comment ≥ 50, downvote ≥ 125, close question ≥ 3000 |
| Accepting | Who can accept? How many? | Only the asker; one accepted answer, switchable |
| Search | By what? | Tag (indexed) and keyword; sorted by score |
| Notifications | Which? | New answer → asker; accepted → answerer |
| Moderation | Closing, flags, deletions? | Closing only; rest out of scope |
| Scale | Concurrent voting? | Yes — votes and reputation must stay consistent |

## 2. Requirements (functional / non-functional / out of scope)

**Functional**
1. Register users; ask questions with tags; answer; comment.
2. Vote up/down; change or retract a vote. A user has at most one vote per post.
3. Reputation changes follow a configurable policy and stay consistent when votes change.
4. Privileges depend on reputation.
5. Asker can accept one answer (and later switch it).
6. Search by tag and keyword; rank by score.
7. Notify on new answers and acceptance.

**Non-functional**
- **Consistency**: `score` and author reputation must always agree with the set of active votes — even under concurrency.
- **Extensible**: new reputation rules, privileges, notification channels, search criteria.
- **Testable**: pure in-memory domain, no I/O.

**Out of scope**: authentication, persistence, rich-text, edit revisions, flags/review queues, badges (hook shown in §8), full-text ranking.

## 3. Actors & use cases

| Actor | Use cases |
|---|---|
| **Member** | Ask · Answer · Comment · Vote · Accept (own question) |
| **System** | Compute reputation, send notifications |

```mermaid
flowchart LR
    M([Member]) --> A[Ask question]
    M --> B[Answer]
    M --> C[Comment]
    M --> V[Vote]
    M --> AC[Accept answer]
    G([Guest]) --> S[Search]
    MOD([Moderator]) --> CL[Close question]
    V -.-> R[(Update reputation)]
    B -.-> N[(Notify asker)]
```

## 4. Core entities & relationships

```mermaid
classDiagram
    class StackOverflow {
        +ask() +answer() +comment()
        +vote(user, post, value)
        +accept(user, answer)
        +close() +by_tag() +by_keyword()
    }
    class User {
        +id
        +name
        +reputation
    }
    class Post {
        <<abstract>>
        +id
        +author_id
        +body
        +votes
        +comments
        +score
    }
    class Question {
        +title
        +tags
        +answers
        +accepted
        +status
    }
    class Answer {
        +question_id
    }
    class Comment {
        +author_id
        +text
    }
    class ReputationPolicy {
        <<interface>>
        +author_delta()
        +voter_delta()
        +accepted_bonus()
    }
    class DefaultReputationPolicy
    class Privilege {
        <<enumeration>>
        COMMENT
        DOWNVOTE
        CLOSE_QUESTION
    }
    class Listener {
        <<interface>>
        +on_event(event)
    }
    StackOverflow o-- User
    StackOverflow o-- Question
    StackOverflow o-- ReputationPolicy
    StackOverflow o-- Listener
    Post <|-- Question
    Post <|-- Answer
    Post "1" *-- "many" Comment
    Question "1" *-- "many" Answer
    Question --> Answer : accepted
    ReputationPolicy <|.. DefaultReputationPolicy
    Post --> User : author (id)
```

| Class | Responsibility |
|---|---|
| `Post` | Shared state/behaviour for votable, commentable content (votes map, score, comments) |
| `Question` / `Answer` | Type-specific data (title/tags/answers vs parent id) |
| `ReputationPolicy` | *How much* each event is worth — pure functions |
| `Privilege` | Reputation thresholds |
| `StackOverflow` | Facade: validates rules, mutates posts/users atomically, emits events |
| `Listener` | Reaction to events (inbox, email, badges) |

## 5. Design decisions & patterns

| Decision | Choice | Why | Rejected |
|---|---|---|---|
| Question/Answer/Comment | `Post` base for question & answer (votes + comments); `Comment` separate lightweight value | Voting and commenting code written once for both post types — this inheritance is justified because they share **behaviour** | Duplicate vote logic in two classes |
| Votes | `votes: dict[user_id → ±1]` on the post | One vote per user *by construction*; score = sum; retract = delete key | Counter only (can't prevent duplicates or change votes) |
| Reputation | **[Strategy](../04-behavioral-patterns/03-strategy.md)** `ReputationPolicy` | Rules change (beta vs prod, per-site); policy is pure and testable | Magic numbers inside `vote()` |
| Reputation consistency | On vote change: **reverse old effect, apply new**; store **raw** reputation and display `max(1, raw)` | Deterministic: reputation equals the sum over *current* votes (plus bonuses). Flooring the *stored* value breaks reversibility (a retracted downvote would over-credit) — a bug found while testing this code | Delta-only updates that drift when votes flip; clamping on every write |
| Privileges | `Privilege` enum with thresholds + `_require()` | One enforcement point; trivial to add privileges | `if rep > 125` scattered |
| Notifications | **[Observer](../04-behavioral-patterns/02-observer.md)** | Email/in-app/badges subscribe without service knowing | Direct `send_email()` calls |
| Search | Tag → ids inverted index + keyword scan | O(1) tag lookup; keyword scan is O(n), replaceable by a search engine | Scan everything for tags |
| References | Posts store `author_id`, not `User` objects | Avoids object graphs; ready for persistence | `post.author.reputation += ...` with aliasing bugs |

> 💡 **Interview tip:** the subtle part is **vote changes**. Show that upvote → downvote reverses the previous reputation effect *then* applies the new one, and that retraction is the same with a value of 0.

## 6. Implementation (Python)

Save as `stack_overflow.py`, run `python3 stack_overflow.py`.

```python
"""Stack Overflow LLD - posts, voting, reputation policy (Strategy), privileges,
accepted answers, search with tag index, Observer notifications. Thread-safe service."""
from __future__ import annotations

import itertools
import threading
from abc import ABC, abstractmethod
from dataclasses import dataclass, field
from datetime import datetime
from enum import Enum
from typing import Callable, Optional


class SOError(Exception): ...
class NotFoundError(SOError): ...
class PermissionDeniedError(SOError): ...
class RuleError(SOError): ...


class QuestionStatus(Enum):
    OPEN = 1
    CLOSED = 2


class Privilege(Enum):
    COMMENT = 50
    DOWNVOTE = 125
    CLOSE_QUESTION = 3000


class User:
    """Stores *raw* reputation (can go below 1) and exposes the floored value.
    Flooring the stored number would make vote reversal asymmetric (retracting a downvote could over-credit)."""
    def __init__(self, id: str, name: str, reputation: int = 1):
        self.id, self.name, self.raw_reputation = id, name, reputation

    @property
    def reputation(self) -> int:
        return max(1, self.raw_reputation)


@dataclass
class Comment:
    author_id: str
    text: str


class Post(ABC):
    _ids = itertools.count(1)

    def __init__(self, author_id: str, body: str):
        self.id = next(Post._ids)
        self.author_id, self.body = author_id, body
        self.votes: dict[str, int] = {}                 # user_id -> +1 / -1  (one vote per user)
        self.comments: list[Comment] = []

    @property
    def score(self) -> int:
        return sum(self.votes.values())

    @property
    @abstractmethod
    def kind(self) -> str: ...


class Question(Post):
    kind = "question"

    def __init__(self, author_id, title, body, tags):
        super().__init__(author_id, body)
        self.title, self.tags = title, {t.lower() for t in tags}
        self.answers: list["Answer"] = []
        self.accepted: Optional["Answer"] = None
        self.status = QuestionStatus.OPEN


class Answer(Post):
    kind = "answer"

    def __init__(self, author_id, question_id, body):
        super().__init__(author_id, body)
        self.question_id = question_id


# ---------- Strategy: reputation rules ----------
class ReputationPolicy(ABC):
    @abstractmethod
    def author_delta(self, post_kind: str, vote: int) -> int: ...
    @abstractmethod
    def voter_delta(self, vote: int) -> int: ...
    @abstractmethod
    def accepted_bonus(self) -> tuple[int, int]: ...     # (to answer author, to asker)


class DefaultReputationPolicy(ReputationPolicy):
    def author_delta(self, post_kind, vote):
        if vote > 0:
            return 5 if post_kind == "question" else 10
        return -2

    def voter_delta(self, vote):
        return -1 if vote < 0 else 0                     # downvoting costs the voter 1

    def accepted_bonus(self):
        return 15, 2


# ---------- Observer ----------
@dataclass(frozen=True)
class Event:
    kind: str
    user_id: str
    text: str


class Listener(ABC):
    @abstractmethod
    def on_event(self, e: Event) -> None: ...


class Inbox(Listener):
    def __init__(self):
        self.messages: list[str] = []

    def on_event(self, e):
        self.messages.append(f"-> {e.user_id}: {e.text}")


# ---------- Service (facade) ----------
class StackOverflow:
    def __init__(self, policy: ReputationPolicy = DefaultReputationPolicy()):
        self.policy = policy
        self.users: dict[str, User] = {}
        self.questions: dict[int, Question] = {}
        self.posts: dict[int, Post] = {}
        self._tag_index: dict[str, set[int]] = {}
        self._listeners: list[Listener] = []
        self._lock = threading.RLock()

    def subscribe(self, l: Listener) -> None: self._listeners.append(l)

    def _emit(self, kind: str, uid: str, text: str) -> None:
        for l in self._listeners:
            l.on_event(Event(kind, uid, text))

    def register(self, uid: str, name: str, reputation: int = 1) -> User:
        with self._lock:
            u = self.users[uid] = User(uid, name, reputation)
            return u

    def _user(self, uid: str) -> User:
        if uid not in self.users:
            raise NotFoundError(f"user {uid}")
        return self.users[uid]

    def _require(self, uid: str, p: Privilege) -> None:
        if self._user(uid).reputation < p.value:
            raise PermissionDeniedError(f"{uid} needs {p.value} reputation to {p.name} (has {self.users[uid].reputation})")

    def _rep(self, uid: str, delta: int) -> None:
        self._user(uid).raw_reputation += delta           # displayed reputation = max(1, raw)

    # --- content ---
    def ask(self, uid: str, title: str, body: str, tags: list[str]) -> Question:
        with self._lock:
            self._user(uid)
            q = Question(uid, title, body, tags)
            self.questions[q.id] = self.posts[q.id] = q
            for t in q.tags:
                self._tag_index.setdefault(t, set()).add(q.id)
            return q

    def answer(self, uid: str, qid: int, body: str) -> Answer:
        with self._lock:
            q = self._question(qid)
            if q.status is QuestionStatus.CLOSED:
                raise RuleError("question is closed")
            self._user(uid)
            a = Answer(uid, qid, body)
            q.answers.append(a)
            self.posts[a.id] = a
            self._emit("answer", q.author_id, f"new answer by {uid} on '{q.title}'")
            return a

    def comment(self, uid: str, post_id: int, text: str) -> None:
        with self._lock:
            self._require(uid, Privilege.COMMENT)
            self._post(post_id).comments.append(Comment(uid, text))

    def _question(self, qid: int) -> Question:
        if qid not in self.questions:
            raise NotFoundError(f"question {qid}")
        return self.questions[qid]

    def _post(self, pid: int) -> Post:
        if pid not in self.posts:
            raise NotFoundError(f"post {pid}")
        return self.posts[pid]

    # --- voting: one vote per user, changeable/retractable, reputation stays consistent ---
    def vote(self, uid: str, post_id: int, value: int) -> int:
        """value: +1, -1, or 0 (retract). Returns new score."""
        if value not in (-1, 0, 1):
            raise RuleError("vote must be -1, 0 or +1")
        with self._lock:
            post = self._post(post_id)
            if post.author_id == uid:
                raise RuleError("cannot vote on your own post")
            if value < 0:
                self._require(uid, Privilege.DOWNVOTE)
            old = post.votes.get(uid, 0)
            if old == value:
                return post.score
            if old:                                       # undo previous vote's reputation effect
                self._rep(post.author_id, -self.policy.author_delta(post.kind, old))
                self._rep(uid, -self.policy.voter_delta(old))
            if value:
                post.votes[uid] = value
                self._rep(post.author_id, self.policy.author_delta(post.kind, value))
                self._rep(uid, self.policy.voter_delta(value))
            else:
                post.votes.pop(uid, None)
            return post.score

    def accept(self, uid: str, answer_id: int) -> None:
        with self._lock:
            a = self._post(answer_id)
            if not isinstance(a, Answer):
                raise RuleError("only answers can be accepted")
            q = self._question(a.question_id)
            if q.author_id != uid:
                raise PermissionDeniedError("only the asker can accept an answer")
            to_ans, to_asker = self.policy.accepted_bonus()
            if q.accepted is a:
                return
            if q.accepted is not None:                    # switching: take the bonus from the previous answer
                self._rep(q.accepted.author_id, -to_ans)
            else:
                self._rep(q.author_id, to_asker)
            q.accepted = a
            self._rep(a.author_id, to_ans)
            self._emit("accepted", a.author_id, f"your answer was accepted on '{q.title}'")

    def close(self, uid: str, qid: int, reason: str) -> None:
        with self._lock:
            self._require(uid, Privilege.CLOSE_QUESTION)
            self._question(qid).status = QuestionStatus.CLOSED

    # --- search ---
    def by_tag(self, tag: str) -> list[Question]:
        with self._lock:
            ids = self._tag_index.get(tag.lower(), set())
            return sorted((self.questions[i] for i in ids), key=lambda q: -q.score)

    def by_keyword(self, text: str) -> list[Question]:
        text = text.lower()
        with self._lock:
            hits = [q for q in self.questions.values() if text in q.title.lower() or text in q.body.lower()]
            return sorted(hits, key=lambda q: -q.score)


if __name__ == "__main__":
    so = StackOverflow()
    inbox = Inbox(); so.subscribe(inbox)
    so.register("ann", "Ann")
    so.register("bob", "Bob", reputation=200)             # established user
    so.register("cy", "Cy", reputation=60)
    so.register("mod", "Mod", reputation=5000)

    q1 = so.ask("ann", "How to reverse a list in Python?", "Looking for idiomatic ways", ["python", "list"])
    q2 = so.ask("cy", "Python GIL and threads", "Does GIL block I/O threads?", ["python", "concurrency"])
    a1 = so.answer("bob", q1.id, "Use reversed() or slicing [::-1]")
    a2 = so.answer("cy", q1.id, "list.reverse() works in place")

    print("score after +1 from ann:", so.vote("ann", a1.id, +1), "| bob rep:", so.users["bob"].reputation)
    so.vote("cy", q1.id, +1)
    print("ann rep (question upvoted):", so.users["ann"].reputation)
    print("bob downvotes a2:", so.vote("bob", a2.id, -1), "| bob rep:", so.users["bob"].reputation,
          "| cy rep:", so.users["cy"].reputation)
    print("bob changes his mind -> +1:", so.vote("bob", a2.id, +1), "| cy rep:", so.users["cy"].reputation)

    for label, fn in [("new user downvote", lambda: so.vote("ann", a1.id, -1) and so.vote("ann", a2.id, -1)),
                      ("self vote", lambda: so.vote("bob", a1.id, +1)),
                      ("non-asker accepts", lambda: so.accept("bob", a1.id)),
                      ("comment w/o rep", lambda: so.comment("ann", a1.id, "nice"))]:
        try:
            fn()
        except SOError as e:
            print(f"{label}: {type(e).__name__}: {e}")

    so.accept("ann", a1.id)
    print("accepted a1 -> bob rep:", so.users["bob"].reputation, "| ann rep:", so.users["ann"].reputation)
    so.accept("ann", a2.id)                               # asker switches acceptance
    print("switched to a2 -> bob rep:", so.users["bob"].reputation, "| cy rep:", so.users["cy"].reputation)

    so.comment("bob", q1.id, "Which Python version?")
    so.close("mod", q2.id, "duplicate")
    try:
        so.answer("bob", q2.id, "too late")
    except RuleError as e:
        print("closed question:", e)

    print("tag 'python':", [q.title for q in so.by_tag("python")])
    print("keyword 'gil':", [q.title for q in so.by_keyword("gil")])
    print("inbox:", *inbox.messages, sep="\n  ")

    # concurrency: 100 users upvote the same answer, plus one user spams 50 duplicate votes
    so2 = StackOverflow()
    so2.register("author", "Author")
    qq = so2.ask("author", "Q", "body", ["x"])
    aa = so2.answer("author", qq.id, "A")
    for i in range(100):
        so2.register(f"u{i}", f"U{i}")
    def voter(i):
        so2.vote(f"u{i}", aa.id, +1)
    def spammer():
        for _ in range(50):
            so2.vote("u0", aa.id, +1)
    ts = [threading.Thread(target=voter, args=(i,)) for i in range(100)] + [threading.Thread(target=spammer)]
    [t.start() for t in ts]; [t.join() for t in ts]
    print(f"\nconcurrent votes: score={aa.score} (expected 100), author rep={so2.users['author'].reputation} "
          f"(expected 1+100*10=1001)")
```

**Demo output (real run):**

```text
score after +1 from ann: 1 | bob rep: 210
ann rep (question upvoted): 6
bob downvotes a2: -1 | bob rep: 209 | cy rep: 58
bob changes his mind -> +1: 1 | cy rep: 70
new user downvote: PermissionDeniedError: ann needs 125 reputation to DOWNVOTE (has 6)
self vote: RuleError: cannot vote on your own post
non-asker accepts: PermissionDeniedError: only the asker can accept an answer
comment w/o rep: PermissionDeniedError: ann needs 50 reputation to COMMENT (has 6)
accepted a1 -> bob rep: 225 | ann rep: 8
switched to a2 -> bob rep: 210 | cy rep: 85
closed question: question is closed
tag 'python': ['How to reverse a list in Python?', 'Python GIL and threads']
keyword 'gil': ['Python GIL and threads']
inbox:
  -> ann: new answer by bob on 'How to reverse a list in Python?'
  -> ann: new answer by cy on 'How to reverse a list in Python?'
  -> bob: your answer was accepted on 'How to reverse a list in Python?'
  -> cy: your answer was accepted on 'How to reverse a list in Python?'

concurrent votes: score=100 (expected 100), author rep=1001 (expected 1+100*10=1001)
```

Notes: Bob's downvote cost him 1 and cost Cy 2; flipping to an upvote *reversed* both and then applied +10 to Cy. Switching the accepted answer moved the +15 bonus from Bob to Cy (the asker's +2 is paid once). The final line shows 100 distinct voters plus a user spamming 50 duplicate votes yield exactly score 100 and reputation 1001.

## 7. Concurrency & consistency considerations

- **Invariant:** `score(post) == sum(votes)` and `reputation(author) == base + Σ rep effect of active votes + bonuses`. Any code path changing a vote must update both atomically — hence one `RLock` around `vote()`.
- **Duplicate votes.** The map key (`user_id`) guarantees one vote; the lock makes "read old vote → reverse → apply" atomic. Without it two concurrent requests from the same user could both read `old = 0` and award reputation twice.
- **Hot posts.** A viral question causes lock contention on a global lock. Options: lock per post and per user (acquire in id order to avoid deadlock), or make votes **append-only events** processed by a single consumer per post (partition by `post_id`) with reputation derived asynchronously — a classic [event-sourcing/CQRS](../../HLD/10-cloud-design-patterns/02-data-management-patterns.md) setup.
- **In a real system** (DB): `INSERT ... ON CONFLICT (post_id, user_id) DO UPDATE` for votes with a unique key, and reputation updated in the same transaction or via an outbox event. Counters (`score`) are often denormalised and updated with `score = score + delta` (atomic in SQL). See [transactions & isolation](../../HLD/05-databases/07-transactions-and-isolation.md).
- See [Concurrency fundamentals](../05-concurrency/01-concurrency-fundamentals.md).

## 8. Extensibility — "what if the interviewer adds…"

| Follow-up | How the design absorbs it |
|---|---|
| **Badges** | A `BadgeAwarder(Listener)` consuming `vote`/`accepted` events and granting badges at thresholds. Add `Event` kinds; the service stays unchanged. |
| **Bounties** | `Bounty(amount, expires)` on `Question`; policy gets `bounty_award()`. Asker's reputation is held in escrow until awarded/expired (scheduled job). |
| **Better search** | `SearchStrategy` interface (`TagSearch`, `KeywordSearch`, `RankedSearch`); eventually an inverted index/Elasticsearch ([search engine](../../HLD/13-case-studies/27-search-engine.md)). |
| **Per-site reputation policies** | Inject different `ReputationPolicy` per site instance. |

## 9. Testing approach

| # | Test | Expected |
|---|---|---|
| 1 | Upvote answer / question | Author rep +10 / +5; score 1 |
| 2 | Upvote → downvote by same user | Rep reflects *only* the downvote (−2 author, −1 voter) |
| 3 | Retract (`value=0`) | Rep & score return to original |
| 4 | Self vote | `RuleError` |
| 5 | Downvote with rep < 125 | `PermissionDeniedError` |
| 6 | Non-asker accepts | `PermissionDeniedError` |
| 7 | Accept A, then B | Bonus moves A → B; asker bonus paid once |
| 8 | Answer a closed question | `RuleError` |
| 9 | Reputation floor | Many downvotes never push rep below 1 |

```python
def test_vote_flip_is_reversible():
    so = StackOverflow()
    so.register("a", "A"); so.register("b", "B", reputation=200)
    q = so.ask("a", "t", "b", ["x"]); ans = so.answer("a", q.id, "x")
    so.vote("b", ans.id, +1); so.vote("b", ans.id, -1); so.vote("b", ans.id, 0)
    assert so.users["a"].reputation == 1 and so.users["b"].reputation == 200
```

## 10. Interview Q&A

**1. How do you prevent duplicate votes?**
Store votes as a map keyed by user id inside the post. The key enforces uniqueness; the lock/transaction makes read-modify-write atomic. In SQL: a unique constraint `(post_id, user_id)`.

**2. How do you keep reputation consistent when a user changes their vote?**
Reverse the effect of the previous vote, then apply the new one, inside the same critical section. Retraction = reverse only. This makes reputation a pure function of the current votes.

**3. Why is Strategy used for reputation?**
Rules vary by site/time and are pure functions of the event; isolating them removes magic numbers from the service and allows A/B experiments.

**4. Why do `Question` and `Answer` share a base class while `Comment` doesn't?**
Both are votable *and* commentable with identical behaviour. Comments here are simple records. If comments become votable, make them a `Post` (or extract a `Votable` mixin) — don't copy the vote code.

**5. How would you scale votes for a viral post?**
Shard/partition by `post_id`; write votes as events to a log; one consumer per partition applies them in order and updates denormalised counters and reputation. Reads use cached scores. Accept eventual consistency for score display (seconds) but strong consistency for "one vote per user".

**6. Search design?**
Tag index (inverted map) for exact tags; for text use an inverted index with tokenisation/ranking (BM25). In an interview: start with the in-memory inverted index; mention Elasticsearch for production.

**7. How do you handle accepting a different answer?**
Take the previous bonus away, give it to the new one, update `q.accepted`, emit events. The asker's bonus is paid only the first time.

**8. Privileges—where do they live?**
In `Privilege` thresholds plus one `_require()` check at the service boundary. An alternative is a `PermissionPolicy` strategy (role + reputation + context) when rules become richer.

**9. What are the consistency issues between `score` and reputation?**
They are updated together in one lock; in a DB use one transaction or outbox events plus idempotent consumers so replays can't double-award. Add a nightly reconciliation job that recomputes reputation from the vote log.

**10. Time complexity of key ops?**
`vote`, `accept`, `comment`: O(1). `by_tag`: O(k log k) for k tagged questions (sorting) — O(k) to fetch. `by_keyword`: O(N·L) scan without an index.

## 11. Common mistakes / red flags

- ❌ A `votes` counter without per-user tracking (duplicate or unretractable votes).
- ❌ Reputation computed ad hoc in several places; flipping a vote leaves stale reputation.
- ❌ Allowing self-votes or accepts by non-askers.
- ❌ Modelling `Comment` as a full `Post` when not needed (over-engineering) — or the opposite, ignoring that it may need votes later.

## 12. Level calibration

| Level | Looks like |
|---|---|
| **Mid** | User/Question/Answer/Comment/Tag classes, vote counters, simple search. May miss duplicate-vote prevention or reputation consistency. |
| **Senior** | Votes keyed by user, reputation via policy with reverse-then-apply semantics, privileges, accept rules, tag index, Observer notifications, lock around mutations, clean IDs-not-references. |
| **Staff** | Event-sourced vote log with derived reputation, partitioned processing for hot posts, reconciliation jobs, abuse detection, search architecture, permission model and moderation workflows, and migration of denormalised counters. |

## Sources

- Problem list: [ashishps1/awesome-low-level-design](https://github.com/ashishps1/awesome-low-level-design) (paraphrased; design and code are original).
- Reputation/privilege concepts (paraphrased from the public site's help centre): [stackoverflow.com/help/whats-reputation](https://stackoverflow.com/help/privileges). Numbers in this file are a simplified, configurable policy, not an exact copy of the live site.
- Background on OO design interviews: [donnemartin/system-design-primer](https://github.com/donnemartin/system-design-primer).
- Related: [Strategy](../04-behavioral-patterns/03-strategy.md), [Observer](../04-behavioral-patterns/02-observer.md), [Pub/sub system](./17-pub-sub-system.md).
