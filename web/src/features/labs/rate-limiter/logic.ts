/* Pure rate-limiter algorithms + deterministic simulator. No imports, no React. All times are integer ms. */

export type Algo = 'token' | 'leaky' | 'fixed' | 'log' | 'counter';
export type Profile = 'steady' | 'bursty' | 'boundary' | 'poisson';

export const TICK_MS = 100;
export const ALGOS: Algo[] = ['token', 'leaky', 'fixed', 'log', 'counter'];

export interface LimiterConfig {
  /** requests allowed per window (also sets the refill / leak rate = limit / window) */
  limit: number;
  /** bucket capacity (burst) for token / leaky bucket */
  capacity: number;
  /** window length in ms */
  windowMs: number;
}

export interface Limiter {
  allow(t: number): boolean;
  /** token level (token bucket) or fill level (leaky bucket); NaN when not applicable */
  level(t: number): number;
  /** number of stored items (timestamps / counters / scalars) */
  memory(): number;
}

export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** tokens = min(B, tokens + dt*R); allow when tokens >= 1 (lazy refill). */
export class TokenBucket implements Limiter {
  private tokens: number;
  private last = 0;
  private readonly ratePerMs: number;
  private readonly cap: number;
  constructor(cap: number, ratePerSec: number) {
    this.cap = cap;
    this.tokens = cap;
    this.ratePerMs = ratePerSec / 1000;
  }
  private refill(t: number) {
    this.tokens = Math.min(this.cap, this.tokens + (t - this.last) * this.ratePerMs);
    this.last = t;
  }
  allow(t: number) {
    this.refill(t);
    if (this.tokens >= 1) { this.tokens -= 1; return true; }
    return false;
  }
  level(t: number) { this.refill(t); return this.tokens; }
  memory() { return 2; }
}

/** Leaky bucket as a meter: level drains at R; a request adds 1 and is rejected if it would overflow B. */
export class LeakyBucket implements Limiter {
  private fill = 0;
  private last = 0;
  private readonly ratePerMs: number;
  private readonly cap: number;
  constructor(cap: number, ratePerSec: number) { this.cap = cap; this.ratePerMs = ratePerSec / 1000; }
  private drain(t: number) {
    this.fill = Math.max(0, this.fill - (t - this.last) * this.ratePerMs);
    this.last = t;
  }
  allow(t: number) {
    this.drain(t);
    if (this.fill + 1 <= this.cap) { this.fill += 1; return true; }
    return false;
  }
  level(t: number) { this.drain(t); return this.fill; }
  memory() { return 2; }
}

/** One counter per aligned window [kW, (k+1)W). */
export class FixedWindow implements Limiter {
  private start = 0;
  private count = 0;
  private readonly limit: number;
  private readonly w: number;
  constructor(limit: number, w: number) { this.limit = limit; this.w = w; }
  allow(t: number) {
    const s = Math.floor(t / this.w) * this.w;
    if (s !== this.start) { this.start = s; this.count = 0; }
    if (this.count < this.limit) { this.count++; return true; }
    return false;
  }
  level() { return NaN; }
  memory() { return 2; }
}

/** Keeps a timestamp per allowed request; exact. Allowed iff fewer than `limit` timestamps in (t-W, t]. */
export class SlidingWindowLog implements Limiter {
  private log: number[] = [];
  private head = 0;
  private readonly limit: number;
  private readonly w: number;
  constructor(limit: number, w: number) { this.limit = limit; this.w = w; }
  allow(t: number) {
    while (this.head < this.log.length && this.log[this.head] <= t - this.w) this.head++;
    if (this.head > 1024) { this.log = this.log.slice(this.head); this.head = 0; }
    if (this.log.length - this.head < this.limit) { this.log.push(t); return true; }
    return false;
  }
  level() { return NaN; }
  memory() { return this.log.length - this.head; }
}

/** est = prev * (1 - elapsed/W) + curr  (Cloudflare-style approximation). */
export class SlidingWindowCounter implements Limiter {
  private start = 0;
  private prev = 0;
  private curr = 0;
  private readonly limit: number;
  private readonly w: number;
  constructor(limit: number, w: number) { this.limit = limit; this.w = w; }
  allow(t: number) {
    const s = Math.floor(t / this.w) * this.w;
    if (s !== this.start) {
      this.prev = s - this.start === this.w ? this.curr : 0;
      this.curr = 0;
      this.start = s;
    }
    const est = this.prev * (1 - (t - s) / this.w) + this.curr;
    if (est + 1 <= this.limit) { this.curr++; return true; }
    return false;
  }
  level() { return NaN; }
  memory() { return 2; }
}

export function makeLimiter(algo: Algo, c: LimiterConfig): Limiter {
  const rate = c.limit / (c.windowMs / 1000);
  switch (algo) {
    case 'token': return new TokenBucket(c.capacity, rate);
    case 'leaky': return new LeakyBucket(c.capacity, rate);
    case 'fixed': return new FixedWindow(c.limit, c.windowMs);
    case 'log': return new SlidingWindowLog(c.limit, c.windowMs);
    case 'counter': return new SlidingWindowCounter(c.limit, c.windowMs);
  }
}

export interface TrafficConfig {
  profile: Profile;
  /** average requests per second (steady, bursty baseline, poisson) */
  rate: number;
  burstEveryMs: number;
  burstSize: number;
}

function poisson(lambda: number, rnd: () => number): number {
  const l = Math.exp(-lambda);
  let k = 0, p = 1;
  do { k++; p *= rnd(); } while (p > l && k < 1000);
  return k - 1;
}

/** Deterministic request generator: returns request timestamps for the tick starting at `tickStart`. */
export class TrafficGen {
  private carry = 0;
  private readonly rnd: () => number;
  private readonly tc: TrafficConfig;
  private readonly lc: LimiterConfig;
  constructor(tc: TrafficConfig, lc: LimiterConfig, seed: number) {
    this.tc = tc;
    this.lc = lc;
    this.rnd = mulberry32(seed);
  }
  tick(tickStart: number): number[] {
    const { profile, rate, burstEveryMs, burstSize } = this.tc;
    let n = 0;
    if (profile === 'steady' || profile === 'bursty') {
      this.carry += (rate * TICK_MS) / 1000;
      n = Math.floor(this.carry);
      this.carry -= n;
      if (profile === 'bursty' && tickStart > 0 && tickStart % burstEveryMs === 0) n += burstSize;
    } else if (profile === 'poisson') {
      n = poisson((rate * TICK_MS) / 1000, this.rnd);
    } else {
      // boundary attack: `limit` requests in the last tick before and the first tick after each window boundary
      const w = this.lc.windowMs;
      const toBoundary = (w - (tickStart % w)) % w;
      if (tickStart >= w - TICK_MS && (toBoundary === TICK_MS || toBoundary === 0)) n = this.lc.limit;
    }
    const out: number[] = [];
    for (let i = 0; i < n; i++) out.push(tickStart + Math.floor((i * TICK_MS) / n));
    return out;
  }
}

export interface Ev { t: number; ok: boolean }

export interface Summary {
  allowed: number;
  rejected: number;
  /** max allowed requests in any interval (t-W, t] */
  maxInWindow: number;
  peakMemory: number;
}

/** Replay request timestamps through a fresh limiter. */
export function replay(algo: Algo, c: LimiterConfig, trace: readonly number[]): Summary {
  const lim = makeLimiter(algo, c);
  const times: number[] = [];
  let lo = 0, max = 0, rej = 0, mem = 0;
  for (const t of trace) {
    if (lim.allow(t)) {
      times.push(t);
      while (times[lo] <= t - c.windowMs) lo++;
      max = Math.max(max, times.length - lo);
    } else rej++;
    mem = Math.max(mem, lim.memory());
  }
  return { allowed: times.length, rejected: rej, maxInWindow: max, peakMemory: mem };
}

export interface Sample { t: number; windowAllowed: number; level: number }

/** Live simulation holding the event history. */
export class RateSim {
  now = 0;
  events: Ev[] = [];
  trace: number[] = [];
  samples: Sample[] = [];
  allowed = 0;
  rejected = 0;
  maxInWindow = 0;
  private lim: Limiter;
  private gen: TrafficGen;
  private allowedTimes: number[] = [];
  private lo = 0;
  readonly algo: Algo;
  readonly lc: LimiterConfig;
  readonly tc: TrafficConfig;
  constructor(algo: Algo, lc: LimiterConfig, tc: TrafficConfig, seed: number) {
    this.algo = algo;
    this.lc = lc;
    this.tc = tc;
    this.lim = makeLimiter(algo, lc);
    this.gen = new TrafficGen(tc, lc, seed);
  }
  get memory() { return this.lim.memory(); }
  private handle(t: number) {
    const ok = this.lim.allow(t);
    this.trace.push(t);
    this.events.push({ t, ok });
    if (ok) {
      this.allowed++;
      this.allowedTimes.push(t);
      this.windowCount(t);
      this.maxInWindow = Math.max(this.maxInWindow, this.allowedTimes.length - this.lo);
    } else this.rejected++;
    return ok;
  }
  private windowCount(t: number) {
    while (this.lo < this.allowedTimes.length && this.allowedTimes[this.lo] <= t - this.lc.windowMs) this.lo++;
    return this.allowedTimes.length - this.lo;
  }
  /** advance one 100 ms tick */
  step() {
    for (const t of this.gen.tick(this.now)) this.handle(t);
    this.now += TICK_MS;
    this.samples.push({ t: this.now, windowAllowed: this.windowCount(this.now), level: this.lim.level(this.now) });
  }
  /** a manual request at the current simulated time */
  manual(): boolean { return this.handle(this.now); }
}
