# Design a Music Streaming Service (LLD)

> **Difficulty:** Medium · **Frequently reported at:** Spotify, Amazon (Music), Apple, Gaana/JioSaavn, Microsoft (common "design Spotify's player" question) · **Time budget:** 45 min
> **Patterns used:** [Iterator](../04-behavioral-patterns/01-iterator.md) · [Strategy](../04-behavioral-patterns/03-strategy.md) (shuffle, repeat) · [Observer](../04-behavioral-patterns/02-observer.md) (now playing) · [Proxy](../03-structural-patterns/07-proxy.md) (premium gate) · [Memento-style snapshots](../04-behavioral-patterns/09-memento.md) for playlists
> **Roadmap topic mapped:** [Roadmap → LLD map](../07-topic-mapping/01-roadmap-to-lld-map.md) · **HLD companion:** [Video streaming (YouTube/Netflix)](../../HLD/13-case-studies/13-video-streaming-youtube-netflix.md), [CDN](../../HLD/13-case-studies/32-content-delivery-network.md)

## 1. Problem statement & clarifying questions

Design the object model of a music streaming app: a library of songs, user playlists, a **player** with play/pause/next/previous, **shuffle** and **repeat**, "now playing" updates for other components, and **free vs premium** capabilities.

| Question | Why | Assumption |
|---|---|---|
| Do we model audio bytes/CDN/DRM? | Scope | No — the streamer returns a handle string; focus on object design |
| Shuffle semantics? | Strategy / correctness | Each song exactly once per cycle (uniform permutation) |
| Repeat modes? | Strategy | Off, repeat-all, repeat-one |
| Free vs premium differences? | Proxy | Free: 128 kbps, ad every 2nd stream, 2 skips, no downloads; Premium: everything |
| Who needs "now playing"? | Observer | UI, friends' activity feed, scrobbling, analytics |
| Can a playlist be edited while playing? | Iterator safety | Yes; running queue is unaffected |
| Multi-device sessions, social features, recommendations? | Scope | Out of scope |

## 2. Requirements

**Functional:** search library; create/edit playlists; load a playlist into a player; play/pause/next/prev; shuffle on/off; repeat off/one/all; publish now-playing events; premium-only downloads; free-tier skip limit, ads and lower quality.
**Non-functional:** playback ordering rules are swappable; edits don't break active playback; entitlement logic isn't scattered through the player; thread-safe player; easy to test (seeded shuffle).
**Out of scope:** audio decoding, buffering/CDN, DRM, recommendation, social graph, payments.

## 3. Actors & use cases

**Actors:** Listener (free/premium), System (entitlement), Subscribers (UI, analytics, activity feed).
**Use cases:** search · manage playlists · play/pause · next/prev · shuffle/repeat · download (premium) · observe now playing.

## 4. Core entities & relationships

```mermaid
classDiagram
    class Song { +id +title +artist +seconds }
    class Playlist {
        +add() remove()
        +snapshot() list
    }
    class PlayQueue {
        -items
        -pos
        +current Song
        +next(manual) Song
        +prev() Song
        +__iter__()
    }
    class OrderStrategy {
        <<interface>>
        +order(songs)*
    }
    class RepeatPolicy {
        <<interface>>
        +next_pos()*
        +prev_pos()*
    }
    class Player {
        +state PlayerState
        +load() play() pause() next() prev()
        +subscribe(listener)
    }
    class Streamer {
        <<interface>>
        +stream() download() skip()
    }
    class CdnStreamer
    class PremiumAccessProxy
    class NowPlayingListener {
        <<interface>>
        +on_event()*
    }
    Playlist o-- Song
    PlayQueue ..> Playlist : copy of snapshot
    PlayQueue --> OrderStrategy
    PlayQueue --> RepeatPolicy
    OrderStrategy <|-- SequentialOrder
    OrderStrategy <|-- ShuffleOrder
    RepeatPolicy <|-- NoRepeat
    RepeatPolicy <|-- RepeatAll
    RepeatPolicy <|-- RepeatOne
    Player --> PlayQueue
    Player --> Streamer
    Player o-- NowPlayingListener
    Streamer <|.. CdnStreamer
    Streamer <|.. PremiumAccessProxy
    PremiumAccessProxy --> Streamer : wraps real
```

**SRP:** `Playlist` stores songs; `PlayQueue` knows *position and traversal*; strategies decide *ordering* and *what happens at the end*; `Player` owns state & events; the proxy owns entitlements.

## 5. Design decisions & patterns

1. **Iterator for the play queue** ([Iterator](../04-behavioral-patterns/01-iterator.md)). `PlayQueue` is a bidirectional cursor over a **snapshot** of the playlist (`next`, `prev`, `has_next`, `__iter__`). Clients never touch the list or index. Because it iterates a copy, add/remove during playback cannot cause skipped/duplicated songs (the classic "concurrent modification" bug).
2. **Strategy for shuffle** ([Strategy](../04-behavioral-patterns/03-strategy.md)): `OrderStrategy.order(songs)` returns the traversal order. `ShuffleOrder` is a uniform Fisher–Yates permutation — **not** `random.choice` per step, which repeats songs. A seed makes it testable. Smarter shuffles (avoid same artist back-to-back, weighted by taste) are just new strategies.
3. **Strategy for repeat.** `RepeatPolicy.next_pos(pos, n, manual)` returns the next index or `None` (end). `RepeatOne` replays on auto-advance but honours a manual *next* — the `manual` flag captures a real product subtlety. Rejected: `if repeat == ONE ... elif ALL ...` inside the player.
4. **Two orthogonal strategies** (order × repeat) give 2×3 behaviours with 5 small classes — composition instead of 6 subclasses.
5. **Observer for now playing** ([Observer](../04-behavioral-patterns/02-observer.md)): `Player._emit` publishes `(user, state, song)`; UI, activity feed, scrobbler subscribe independently. Rejected: the player calling each consumer.
6. **Proxy for premium** ([Proxy](../03-structural-patterns/07-proxy.md)): `PremiumAccessProxy` implements the same `Streamer` interface and *wraps* `CdnStreamer`. It enforces entitlements (download denied, skip limit, ads, quality cap) so `Player` code is identical for free and premium users. Rejected: `if user.premium` sprinkled through `Player`. It is a *protection proxy* (access control) with a bit of *smart reference* behaviour (counters).
7. **Snapshot semantics for playlists:** `Playlist.snapshot()` under a lock hands out a copy; playlist editing and playback evolve independently.

## 6. Implementation (Python)

```python
"""Music streaming LLD: Iterator (queue), Strategy (shuffle/repeat), Observer (now playing), Proxy (premium)."""
from __future__ import annotations

import random
import threading
from abc import ABC, abstractmethod
from dataclasses import dataclass, field
from enum import Enum
from typing import Iterator, Optional


class PlayerState(Enum):
    STOPPED = "stopped"
    PLAYING = "playing"
    PAUSED = "paused"


class PremiumRequiredError(Exception): ...
class SkipLimitError(Exception): ...


@dataclass(frozen=True)
class Song:
    id: int
    title: str
    artist: str
    seconds: int = 180


@dataclass
class User:
    name: str
    premium: bool = False


class Playlist:
    def __init__(self, name: str, songs: list[Song] | None = None) -> None:
        self.name, self._songs = name, list(songs or [])
        self._lock = threading.Lock()

    def add(self, s: Song) -> None:
        with self._lock:
            self._songs.append(s)

    def remove(self, song_id: int) -> None:
        with self._lock:
            self._songs = [s for s in self._songs if s.id != song_id]

    def snapshot(self) -> list[Song]:  # iterators work on a copy: edits mid-playback never corrupt them
        with self._lock:
            return list(self._songs)

    def __iter__(self) -> Iterator[Song]:
        return iter(self.snapshot())


class MusicLibrary:
    def __init__(self) -> None:
        self._songs: dict[int, Song] = {}

    def add(self, s: Song) -> None:
        self._songs[s.id] = s

    def search(self, text: str) -> list[Song]:
        t = text.lower()
        return [s for s in self._songs.values() if t in s.title.lower() or t in s.artist.lower()]


# ------------------------------------------------------------ Strategy: ordering (shuffle)
class OrderStrategy(ABC):
    @abstractmethod
    def order(self, songs: list[Song]) -> list[Song]: ...


class SequentialOrder(OrderStrategy):
    def order(self, songs):
        return list(songs)


class ShuffleOrder(OrderStrategy):
    def __init__(self, seed: int | None = None) -> None:
        self._rng = random.Random(seed)

    def order(self, songs):  # Fisher-Yates via random.shuffle: uniform, O(n), each song once per cycle
        out = list(songs)
        self._rng.shuffle(out)
        return out


# ------------------------------------------------------------ Strategy: repeat
class RepeatPolicy(ABC):
    @abstractmethod
    def next_pos(self, pos: int, n: int, manual: bool) -> Optional[int]: ...

    @abstractmethod
    def prev_pos(self, pos: int, n: int) -> int: ...


class NoRepeat(RepeatPolicy):
    def next_pos(self, pos, n, manual):
        return pos + 1 if pos + 1 < n else None

    def prev_pos(self, pos, n):
        return max(pos - 1, 0)


class RepeatAll(NoRepeat):
    def next_pos(self, pos, n, manual):
        return (pos + 1) % n

    def prev_pos(self, pos, n):
        return (pos - 1) % n


class RepeatOne(RepeatAll):
    def next_pos(self, pos, n, manual):
        return (pos + 1) % n if manual else pos  # auto-advance replays; pressing "next" still skips


# ------------------------------------------------------------ Iterator: bidirectional play queue
class PlayQueue:
    def __init__(self, songs: list[Song], order: OrderStrategy, repeat: RepeatPolicy) -> None:
        self.order_strategy, self.repeat = order, repeat
        self._items = order.order(songs)
        self._pos = 0

    @property
    def current(self) -> Optional[Song]:
        return self._items[self._pos] if self._items else None

    def has_next(self, manual: bool = False) -> bool:
        return bool(self._items) and self.repeat.next_pos(self._pos, len(self._items), manual) is not None

    def next(self, manual: bool = False) -> Optional[Song]:
        nxt = self.repeat.next_pos(self._pos, len(self._items), manual) if self._items else None
        if nxt is None:
            return None
        self._pos = nxt
        return self.current

    def prev(self) -> Optional[Song]:
        if self._items:
            self._pos = self.repeat.prev_pos(self._pos, len(self._items))
        return self.current

    def __iter__(self) -> Iterator[Song]:  # one pass of auto-advance, honours the repeat policy until it ends
        yield from ([self.current] if self.current else [])
        while (s := self.next()) is not None:
            yield s


# ------------------------------------------------------------ Proxy: premium gate
class Streamer(ABC):
    @abstractmethod
    def stream(self, user: User, song: Song) -> str: ...
    @abstractmethod
    def download(self, user: User, song: Song) -> str: ...
    @abstractmethod
    def skip(self, user: User) -> None: ...


class CdnStreamer(Streamer):  # the "real subject"
    def stream(self, user, song):
        return f"{song.title} @320kbps"

    def download(self, user, song):
        return f"offline copy of {song.title}"

    def skip(self, user):
        pass


class PremiumAccessProxy(Streamer):
    FREE_SKIPS = 2
    AD_EVERY = 2

    def __init__(self, real: Streamer) -> None:
        self._real = real
        self._skips: dict[str, int] = {}
        self._plays: dict[str, int] = {}
        self._lock = threading.Lock()

    def stream(self, user, song):
        out = self._real.stream(user, song)
        if user.premium:
            return out
        with self._lock:
            n = self._plays[user.name] = self._plays.get(user.name, 0) + 1
        out = out.replace("320kbps", "128kbps")  # quality cap for free tier
        return ("[AD] " + out) if n % self.AD_EVERY == 0 else out

    def download(self, user, song):
        if not user.premium:
            raise PremiumRequiredError("downloads need Premium")
        return self._real.download(user, song)

    def skip(self, user):
        if not user.premium:
            with self._lock:
                if self._skips.get(user.name, 0) >= self.FREE_SKIPS:
                    raise SkipLimitError(f"{user.name}: free skip limit ({self.FREE_SKIPS}) reached")
                self._skips[user.name] = self._skips.get(user.name, 0) + 1
        self._real.skip(user)


# ------------------------------------------------------------ Observer + player
class NowPlayingListener(ABC):
    @abstractmethod
    def on_event(self, user: User, state: PlayerState, song: Optional[Song]) -> None: ...


class ConsoleNowPlaying(NowPlayingListener):
    def __init__(self, label: str) -> None:
        self.label = label

    def on_event(self, user, state, song):
        print(f"   [{self.label}] {user.name} {state.value}: {song.title if song else '-'}")


class Player:
    def __init__(self, user: User, streamer: Streamer) -> None:
        self.user, self.streamer = user, streamer
        self.state = PlayerState.STOPPED
        self.queue: Optional[PlayQueue] = None
        self._listeners: list[NowPlayingListener] = []
        self._lock = threading.RLock()

    def subscribe(self, l: NowPlayingListener) -> None:
        self._listeners.append(l)

    def _emit(self) -> None:
        for l in list(self._listeners):
            l.on_event(self.user, self.state, self.queue.current if self.queue else None)

    def load(self, playlist: Playlist, order: OrderStrategy, repeat: RepeatPolicy) -> None:
        with self._lock:
            self.queue = PlayQueue(playlist.snapshot(), order, repeat)
            self.state = PlayerState.STOPPED

    def play(self) -> str:
        with self._lock:
            self.state = PlayerState.PLAYING
            handle = self.streamer.stream(self.user, self.queue.current)
            self._emit()
            return handle

    def pause(self) -> None:
        with self._lock:
            self.state = PlayerState.PAUSED
            self._emit()

    def next(self) -> Optional[str]:
        with self._lock:
            self.streamer.skip(self.user)  # may raise SkipLimitError for free users
            return self.play() if self.queue.next(manual=True) else None

    def prev(self) -> str:
        with self._lock:
            self.queue.prev()
            return self.play()

    def song_ended(self) -> Optional[str]:  # auto-advance honours repeat policy
        with self._lock:
            nxt = self.queue.next(manual=False)
            if nxt is None:
                self.state = PlayerState.STOPPED
                self._emit()
                return None
            return self.play()


if __name__ == "__main__":
    songs = [Song(i, t, a) for i, (t, a) in enumerate(
        [("Blue", "Ana"), ("Green", "Ben"), ("Red", "Ana"), ("Gold", "Cy"), ("Gray", "Ben")], start=1)]
    lib = MusicLibrary()
    for s in songs:
        lib.add(s)
    print("search 'ana':", [s.title for s in lib.search("ana")])
    pl = Playlist("Colours", songs[:4])

    proxy = PremiumAccessProxy(CdnStreamer())
    free, pro = User("free_fred"), User("pro_pia", premium=True)
    p = Player(pro, proxy)
    p.subscribe(ConsoleNowPlaying("now-playing"))

    print("\n== sequential, no repeat: iterate the queue once")
    q = PlayQueue(pl.snapshot(), SequentialOrder(), NoRepeat())
    print([s.title for s in q])

    print("\n== shuffle (seed=1) + repeat-all: every song once per cycle")
    p.load(pl, ShuffleOrder(seed=1), RepeatAll())
    print(p.play())
    seen = [p.queue.current.title]
    for _ in range(6):
        p.song_ended()
        seen.append(p.queue.current.title)
    print("order over 7 plays:", seen)

    print("\n== repeat-one: auto-advance replays, 'next' skips")
    p.load(pl, SequentialOrder(), RepeatOne())
    p.play(); p.song_ended(); print("after song_ended ->", p.queue.current.title)
    p.next(); print("after next() ->", p.queue.current.title)
    p.prev(); print("after prev() ->", p.queue.current.title)

    print("\n== free vs premium (Proxy)")
    f = Player(free, proxy)
    f.load(pl, SequentialOrder(), NoRepeat())
    print(f.play(), "|", f.next(), "(ad on every 2nd stream) |", f.next())
    try:
        f.next()
    except SkipLimitError as e:
        print("skip blocked:", e)
    for u in (free, pro):
        try:
            print(u.name, "download:", proxy.download(u, songs[0]))
        except PremiumRequiredError as e:
            print(u.name, "download denied:", e)

    print("\n== editing the playlist during playback does not disturb the running queue")
    pl.remove(songs[0].id)
    print("queue still has", len(p.queue._items), "songs; playlist now has", len(pl.snapshot()))
```

**Demo output (real run):**

```text
search 'ana': ['Blue', 'Red']

== sequential, no repeat: iterate the queue once
['Blue', 'Green', 'Red', 'Gold']

== shuffle (seed=1) + repeat-all: every song once per cycle
   [now-playing] pro_pia playing: Gold
Gold @320kbps
   [now-playing] pro_pia playing: Blue
   [now-playing] pro_pia playing: Red
   [now-playing] pro_pia playing: Green
   [now-playing] pro_pia playing: Gold
   [now-playing] pro_pia playing: Blue
   [now-playing] pro_pia playing: Red
order over 7 plays: ['Gold', 'Blue', 'Red', 'Green', 'Gold', 'Blue', 'Red']

== repeat-one: auto-advance replays, 'next' skips
   [now-playing] pro_pia playing: Blue
   [now-playing] pro_pia playing: Blue
after song_ended -> Blue
   [now-playing] pro_pia playing: Green
after next() -> Green
   [now-playing] pro_pia playing: Blue
after prev() -> Blue

== free vs premium (Proxy)
Blue @128kbps | [AD] Green @128kbps (ad on every 2nd stream) | Red @128kbps
skip blocked: free_fred: free skip limit (2) reached
free_fred download denied: downloads need Premium
pro_pia download: offline copy of Blue

== editing the playlist during playback does not disturb the running queue
queue still has 4 songs; playlist now has 3
```

Reading it: the iterator walks 4 songs once (no repeat); the shuffled order is a permutation that wraps under repeat-all; repeat-one replays on `song_ended` but `next()` advances; the proxy inserts an ad on the free user's 2nd stream, caps bitrate, blocks the 3rd skip and denies download, while premium succeeds; removing a song from the playlist does not alter the running queue.

## 7. Concurrency & consistency considerations

- **Player state** (`state`, queue position) is mutated by UI thread, a timer ("song ended"), and remote-control commands; every public method takes the player's `RLock` so `next()` racing `song_ended()` can't advance twice or emit events out of order.
- **Playlist edits** use a lock and snapshots → readers never see a half-updated list.
- **Proxy counters** (skips/plays per user) are protected by a lock; in a real service they live in a shared store (Redis `INCR` with TTL) keyed by user and window.
- **Events inside the lock:** simple here; for slow subscribers use a queue to avoid blocking playback.
- **Distributed concerns:** multi-device "one stream per account" is a distributed lease/session problem; the audio path (chunked HTTP/HLS from a CDN) is covered in the [HLD video streaming case study](../../HLD/13-case-studies/13-video-streaming-youtube-netflix.md). See [concurrency fundamentals](../05-concurrency/01-concurrency-fundamentals.md).

## 8. Extensibility — "what if the interviewer adds…"

| Follow-up | How the design absorbs it |
|---|---|
| **Reshuffle on each repeat-all cycle / smart shuffle** | `OrderStrategy` gets a hook `reorder_on_wrap`, or `PlayQueue` re-calls `order()` when wrapping; new strategy classes only. |
| **"Play next" / queue (separate from playlist)** | Add a small `UpNext` deque consulted before the main cursor (Decorator over the iterator). |
| **Crossfade / gapless** | `Player` asks the queue for `peek_next()` and pre-buffers — add one method on the iterator. |
| **Collaborative playlists** | Playlist edits become operations with versions (CRDT/OT); see [collaborative editing HLD](../../HLD/13-case-studies/18-google-docs-collaborative-editing.md). |
| **Recommendations / radio mode** | An infinite `OrderStrategy` (generator) feeding the queue lazily. |
| **Multiple tiers (Family, Student)** | Entitlement object (`Plan`) injected into the proxy; or stack proxies (Chain of Responsibility). |
| **Offline mode** | Proxy caches downloaded handles; `Streamer` resolves local-first (Caching proxy). |
| **Social "friend activity"** | One more `NowPlayingListener`. |

## 9. Testing approach

| Test | Intent |
|---|---|
| Shuffle is a permutation; same seed → same order | Strategy correctness / determinism |
| No-repeat ends; repeat-all wraps | Repeat policies |
| Repeat-one: auto replays, manual next advances | The `manual` subtlety |
| `prev` at index 0 stays put (no repeat) | Boundary |
| Proxy: download denied, skip limit, bitrate cap | Entitlements |

```python
import unittest

from music_streaming import (CdnStreamer, NoRepeat, PlayQueue, PremiumAccessProxy, PremiumRequiredError, RepeatAll,
                             RepeatOne, SequentialOrder, ShuffleOrder, SkipLimitError, Song, User)

SONGS = [Song(i, f"s{i}", "a") for i in range(5)]


class MusicTests(unittest.TestCase):
    def test_shuffle_is_a_permutation_and_seed_is_repeatable(self):
        a = ShuffleOrder(seed=3).order(SONGS)
        self.assertEqual(sorted(s.id for s in a), [0, 1, 2, 3, 4])
        self.assertEqual(a, ShuffleOrder(seed=3).order(SONGS))

    def test_no_repeat_ends_repeat_all_wraps(self):
        q = PlayQueue(SONGS, SequentialOrder(), NoRepeat())
        self.assertEqual(len(list(q)), 5)
        q2 = PlayQueue(SONGS, SequentialOrder(), RepeatAll())
        for _ in range(5):
            q2.next()
        self.assertEqual(q2.current.id, 0)

    def test_repeat_one_replays_on_auto_but_skips_on_manual(self):
        q = PlayQueue(SONGS, SequentialOrder(), RepeatOne())
        self.assertEqual(q.next(manual=False).id, 0)
        self.assertEqual(q.next(manual=True).id, 1)

    def test_prev_at_start_stays_without_repeat(self):
        q = PlayQueue(SONGS, SequentialOrder(), NoRepeat())
        self.assertEqual(q.prev().id, 0)

    def test_proxy_enforces_premium_rules(self):
        proxy, free = PremiumAccessProxy(CdnStreamer()), User("f")
        with self.assertRaises(PremiumRequiredError):
            proxy.download(free, SONGS[0])
        proxy.skip(free); proxy.skip(free)
        with self.assertRaises(SkipLimitError):
            proxy.skip(free)
        self.assertIn("128kbps", proxy.stream(free, SONGS[0]))
        self.assertIn("320kbps", proxy.stream(User("p", True), SONGS[0]))


if __name__ == "__main__":
    unittest.main()
```

```text
Ran 5 tests in 0.000s
OK
```

## 10. Interview Q&A

**Q1. How do you implement shuffle correctly?** Generate a random permutation once (Fisher–Yates, `O(n)`, uniform) and traverse it; do not pick random songs independently (repeats, no cycle guarantee). Keep original order available so toggling shuffle off restores position relative to the current song.

**Q2. Why Iterator here rather than exposing a list + index?** It encapsulates traversal rules (repeat, shuffle) behind `next/prev/has_next`, supports multiple independent cursors, and the snapshot makes it safe against concurrent playlist edits. The cost is copying `O(n)` on load.

**Q3. Why model repeat as a Strategy?** Behaviour at the boundaries differs per mode (stop / wrap / stay) and will grow (repeat-N, repeat-section). A strategy isolates it; combined with an order strategy you get the matrix without a combinatorial class explosion.

**Q4. Proxy vs Decorator vs `if premium`?** Same interface, wrapped real object: the proxy *controls access* (intent differs from a Decorator, which adds behaviour). The player stays unaware; adding a Family plan changes one class. A scattered `if` couples every feature to billing logic.

**Q5. How do you notify "now playing" to many consumers?** Observer; synchronous callbacks here. At scale publish `PlaybackStarted` events to a topic ([pub/sub](../../HLD/07-asynchronism/06-publish-subscribe.md)) and let consumers (feed, analytics, scrobbler) subscribe independently; use event ids for dedupe.

**Q6. Complexities?** `next/prev`: `O(1)`. Load/shuffle: `O(n)`. Search: `O(n)` scan here; production uses an inverted index (e.g. Elasticsearch) — `O(matches)`. Playlist add `O(1)`, remove `O(n)`.

**Q7. How would you support "previous" in shuffle?** Because we pre-compute the permutation the queue has a deterministic history; with an on-the-fly infinite shuffle keep a played-history stack.

**Q8. How do you enforce the free-tier skip limit across servers?** Counter in a shared store (Redis `INCR` + `EXPIRE` per user/hour window) — the proxy's lock becomes an atomic store operation; decisions are server-side, never trust the client.

**Q9. What happens if a song is removed from the playlist while it plays?** The queue holds a snapshot, so the current song finishes and traversal continues; the *next load* reflects the edit. Alternative: live view with a version check that invalidates the cursor (more complex, needed for collaborative playlists).

**Q10. How would you test the player deterministically?** Inject seeded `ShuffleOrder`, fake `Streamer`, recording `NowPlayingListener`; assert event sequences instead of sleeping on real timers.

## 11. Common mistakes / red flags

- ❌ `random.choice` per next-song call (duplicates, no full cycle).
- ❌ Player contains `if repeat == ...` / `if user.premium ...` ladders.
- ❌ Iterating the live playlist while it is edited (index drift, skipped songs).
- ❌ Repeat-one that makes the **Next** button useless.
- ❌ Player directly calling UI/analytics classes (no Observer).
- ❌ Mixing the audio pipeline with domain modelling in the interview; spending time on codecs.
- ❌ Client-side only entitlement checks.

## 12. Level calibration

| Level | Expected |
|---|---|
| **Mid** | Song/Playlist/User/Player classes, next/prev with index, enum for repeat, simple `random.shuffle`. |
| **Senior** | Iterator + Strategies for order and repeat, Observer for events, Proxy for entitlements, snapshot safety, seeded tests, thread-safe player. |
| **Staff** | Event-driven now-playing at scale, distributed entitlement counters, one-stream-per-account leases, prefetch/gapless design, CDN/HLS path, recommendation hooks via infinite iterators. |

---

**Sources / further reading (paraphrased):** [ashishps1/awesome-low-level-design](https://github.com/ashishps1/awesome-low-level-design) (music streaming problem), [donnemartin/system-design-primer](https://github.com/donnemartin/system-design-primer); Fisher–Yates shuffle (Knuth, *TAOCP* vol. 2).
