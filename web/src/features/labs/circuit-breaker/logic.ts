/* Pure circuit-breaker model + deterministic simulator. No imports, no React. Times are integer ms. */

export type BreakerState = 'closed' | 'open' | 'half-open';
export type Outcome = 'success' | 'failure' | 'fastfail' | 'probe-success' | 'probe-fail';

export const TICK_MS = 100;
export const TIMEOUT_MS = 1000; // latency of a call to a dependency that is down
export const FAST_FAIL_MS = 1;
export const MAX_RETRIES = 3;

export interface BreakerConfig {
  /** open when failure rate (%) over the window >= this */
  thresholdPct: number;
  /** do not evaluate until the window holds at least this many calls */
  minCalls: number;
  /** count-based sliding window size (last N calls) */
  windowSize: number;
  /** how long the breaker stays open before probing */
  waitMs: number;
  /** number of trial calls allowed in half-open */
  probeCount: number;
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

export type Permit = 'allowed' | 'probe' | 'rejected';

/**
 * Count-based sliding-window breaker (Resilience4j semantics):
 *  CLOSED    - record every call in a ring of the last `windowSize`; open when calls >= minCalls and failure% >= threshold.
 *  OPEN      - reject everything (fast-fail) until `waitMs` has elapsed, then go HALF_OPEN.
 *  HALF_OPEN - permit `probeCount` trial calls; any failure re-opens; all succeeding closes (window cleared).
 */
export class CircuitBreaker {
  state: BreakerState = 'closed';
  openedAt = 0;
  private ring: boolean[] = []; // true = failure
  private probesIssued = 0;
  private probesOk = 0;
  readonly cfg: BreakerConfig;
  /** state transitions: [time, from, to] */
  transitions: Array<{ t: number; from: BreakerState; to: BreakerState }> = [];
  constructor(cfg: BreakerConfig) { this.cfg = cfg; }

  private go(t: number, to: BreakerState) {
    this.transitions.push({ t, from: this.state, to });
    this.state = to;
    if (to === 'open') this.openedAt = t;
    if (to === 'half-open') { this.probesIssued = 0; this.probesOk = 0; }
    if (to === 'closed') this.ring = [];
  }

  /** time-driven transition (open -> half-open after the cooldown) */
  tick(t: number) {
    if (this.state === 'open' && t - this.openedAt >= this.cfg.waitMs) this.go(t, 'half-open');
  }

  failureRate(): number {
    if (!this.ring.length) return 0;
    return (this.ring.filter(Boolean).length / this.ring.length) * 100;
  }
  callsInWindow() { return this.ring.length; }

  acquire(t: number): Permit {
    this.tick(t);
    if (this.state === 'open') return 'rejected';
    if (this.state === 'half-open') {
      if (this.probesIssued >= this.cfg.probeCount) return 'rejected';
      this.probesIssued++;
      return 'probe';
    }
    return 'allowed';
  }

  record(t: number, permit: Permit, failed: boolean) {
    if (permit === 'probe') {
      if (failed) this.go(t, 'open');
      else if (++this.probesOk >= this.cfg.probeCount) this.go(t, 'closed');
      return;
    }
    if (this.state !== 'closed') return;
    this.ring.push(failed);
    if (this.ring.length > this.cfg.windowSize) this.ring.shift();
    if (this.ring.length >= this.cfg.minCalls && this.failureRate() >= this.cfg.thresholdPct) this.go(t, 'open');
  }
}

export interface DepConfig {
  failurePct: number;
  latencyMs: number;
  retryStorm: boolean;
  /** client requests per second */
  rate: number;
}

export interface LogEntry { t: number; kind: Outcome; latency: number }

export interface Stats {
  requests: number;
  succeeded: number;
  failed: number;
  fastFailed: number;
  depHitsWith: number;
  depHitsWithout: number;
  succeededWithout: number;
}

export function p95(xs: readonly number[]): number {
  if (!xs.length) return 0;
  const a = [...xs].sort((x, y) => x - y);
  return a[Math.min(a.length - 1, Math.ceil(0.95 * a.length) - 1)];
}

/**
 * Runs a client against a dependency twice in lock-step: with the breaker and without. Every request draws the
 * same random numbers for both paths, so differences are due to the breaker only.
 */
export class BreakerSim {
  now = 0;
  breaker: CircuitBreaker;
  outageUntil = 0;
  log: LogEntry[] = [];
  latWith: number[] = [];
  latWithout: number[] = [];
  stats: Stats = { requests: 0, succeeded: 0, failed: 0, fastFailed: 0, depHitsWith: 0, depHitsWithout: 0, succeededWithout: 0 };
  /** per-tick dependency hits (for the load chart) */
  load: Array<{ t: number; with: number; without: number }> = [];
  dep: DepConfig;
  private rnd: () => number;
  private carry = 0;
  constructor(dep: DepConfig, cfg: BreakerConfig, seed: number) {
    this.dep = dep;
    this.breaker = new CircuitBreaker(cfg);
    this.rnd = mulberry32(seed);
  }
  get inOutage() { return this.now < this.outageUntil; }
  startOutage(ms = 10_000) { this.outageUntil = this.now + ms; }

  private attempt(u: number, v: number, t: number): { failed: boolean; latency: number } {
    if (t < this.outageUntil) return { failed: true, latency: TIMEOUT_MS };
    return { failed: u < this.dep.failurePct / 100, latency: Math.round(this.dep.latencyMs * (0.7 + 0.6 * v)) };
  }

  /** one client request at time t (draws shared randomness for both paths) */
  request(t: number): { with: number; without: number } {
    const maxAttempts = this.dep.retryStorm ? 1 + MAX_RETRIES : 1;
    const us: number[] = [], vs: number[] = [];
    for (let i = 0; i < maxAttempts; i++) { us.push(this.rnd()); vs.push(this.rnd()); }
    this.stats.requests++;

    // without breaker: retry until success or attempts exhausted
    let hitsWithout = 0, latWithout = 0, okWithout = false;
    for (let i = 0; i < maxAttempts && !okWithout; i++) {
      const r = this.attempt(us[i], vs[i], t);
      hitsWithout++; latWithout += r.latency; okWithout = !r.failed;
    }
    this.stats.depHitsWithout += hitsWithout;
    if (okWithout) this.stats.succeededWithout++;
    this.latWithout.push(latWithout);

    // with breaker: every attempt must pass the breaker; short-circuit ends the request
    let hitsWith = 0, latWith = 0, okWith = false, fast = false, probed = false;
    for (let i = 0; i < maxAttempts && !okWith; i++) {
      const permit = this.breaker.acquire(t);
      if (permit === 'rejected') { fast = true; latWith += FAST_FAIL_MS; break; }
      const r = this.attempt(us[i], vs[i], t);
      hitsWith++; latWith += r.latency; okWith = !r.failed;
      if (permit === 'probe') probed = true;
      this.breaker.record(t, permit, r.failed);
    }
    this.stats.depHitsWith += hitsWith;
    this.latWith.push(latWith);
    let kind: Outcome;
    if (okWith) { kind = probed ? 'probe-success' : 'success'; this.stats.succeeded++; }
    else if (fast) { kind = 'fastfail'; this.stats.fastFailed++; }
    else { kind = probed ? 'probe-fail' : 'failure'; this.stats.failed++; }
    this.log.push({ t, kind, latency: latWith });
    if (this.log.length > 400) this.log.shift();
    return { with: hitsWith, without: hitsWithout };
  }

  step() {
    this.breaker.tick(this.now);
    this.carry += (this.dep.rate * TICK_MS) / 1000;
    const n = Math.floor(this.carry);
    this.carry -= n;
    let w = 0, wo = 0;
    for (let i = 0; i < n; i++) {
      const r = this.request(this.now + Math.floor((i * TICK_MS) / Math.max(1, n)));
      w += r.with; wo += r.without;
    }
    this.now += TICK_MS;
    this.breaker.tick(this.now);
    this.load.push({ t: this.now, with: w, without: wo });
    if (this.load.length > 600) this.load.shift();
  }
}
