/* Pure load-balancer simulation. No React, no imports. */

export type Algo = 'rr' | 'wrr' | 'random' | 'lc' | 'iphash' | 'p2c';
export const ALGOS: Algo[] = ['rr', 'wrr', 'random', 'lc', 'iphash', 'p2c'];
export const ALGO_LABEL: Record<Algo, string> = {
  rr: 'Round robin',
  wrr: 'Weighted RR',
  random: 'Random',
  lc: 'Least connections',
  iphash: 'IP hash',
  p2c: 'Power of two',
};

export type CostMode = 'uniform' | 'pareto';
export type Fleet = 'equal' | 'mixed';

export interface Config {
  servers: number;
  fleet: Fleet;
  slowServer: boolean;
  rate: number; // mean requests per tick
  cost: CostMode;
  clients: number;
  hotClient: boolean;
  algo: Algo;
  seed: number;
}

export const BASE_CAPACITY = 10; // work units per tick at weight 1
export const MEAN_COST = 4;
export const SLOW_FACTOR = 0.25;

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

export function fnv1a(str: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}

/** Nominal weights (what the balancer is configured with). */
export function nominalWeights(n: number, fleet: Fleet): number[] {
  const pattern = [1, 1, 2, 3];
  return Array.from({ length: n }, (_, i) => (fleet === 'equal' ? 1 : pattern[i % pattern.length]));
}

/** Effective capacity in work units per tick (slow server runs at a fraction, but weights do not know). */
export function capacities(cfg: Pick<Config, 'servers' | 'fleet' | 'slowServer'>): number[] {
  const w = nominalWeights(cfg.servers, cfg.fleet);
  return w.map((x, i) => x * BASE_CAPACITY * (cfg.slowServer && i === cfg.servers - 1 ? SLOW_FACTOR : 1));
}

interface Req {
  arrived: number;
  remaining: number;
  cost: number;
}

export interface ServerState {
  queue: Req[];
  handled: number;
  assigned: number;
  assignedWork: number;
  maxQueue: number;
}

export class Sim {
  readonly cfg: Config;
  readonly weights: number[];
  readonly caps: number[];
  readonly servers: ServerState[];
  tick = 0;
  latencies: number[] = [];
  completed = 0;
  private wl: () => number; // workload rng
  private ar: () => number; // algorithm rng
  private rrIdx = 0;
  private swrr: number[];
  private clientHash: number[];

  constructor(cfg: Config) {
    this.cfg = cfg;
    this.weights = nominalWeights(cfg.servers, cfg.fleet);
    this.caps = capacities(cfg);
    this.servers = Array.from({ length: cfg.servers }, () => ({ queue: [], handled: 0, assigned: 0, assignedWork: 0, maxQueue: 0 }));
    this.wl = mulberry32(cfg.seed);
    this.ar = mulberry32(cfg.seed ^ 0x9e3779b9);
    this.swrr = new Array<number>(cfg.servers).fill(0);
    this.clientHash = Array.from({ length: cfg.clients }, (_, i) => fnv1a(`client-${i}`));
  }

  private drawCost(): number {
    const u = this.wl();
    if (this.cfg.cost === 'uniform') return 2 + u * 4; // mean 4
    const alpha = 1.5;
    const xm = (MEAN_COST * (alpha - 1)) / alpha;
    return Math.min(60, xm / Math.pow(1 - u, 1 / alpha));
  }

  private load(i: number): number {
    return this.servers[i].queue.length / this.weights[i];
  }

  pick(client: number): number {
    const n = this.cfg.servers;
    switch (this.cfg.algo) {
      case 'rr': {
        const i = this.rrIdx % n;
        this.rrIdx++;
        return i;
      }
      case 'wrr': {
        // nginx smooth weighted round robin
        const total = this.weights.reduce((a, b) => a + b, 0);
        let best = 0;
        for (let i = 0; i < n; i++) {
          this.swrr[i] += this.weights[i];
          if (this.swrr[i] > this.swrr[best]) best = i;
        }
        this.swrr[best] -= total;
        return best;
      }
      case 'random':
        return Math.floor(this.ar() * n);
      case 'lc': {
        let best = 0;
        for (let i = 1; i < n; i++) if (this.load(i) < this.load(best)) best = i;
        return best;
      }
      case 'iphash':
        return this.clientHash[client] % n;
      case 'p2c': {
        const a = Math.floor(this.ar() * n);
        let b = Math.floor(this.ar() * (n - 1));
        if (b >= a) b++;
        return this.load(a) <= this.load(b) ? a : b;
      }
    }
  }

  step(): void {
    const { rate, clients, hotClient } = this.cfg;
    const whole = Math.floor(rate);
    const arrivals = whole + (this.wl() < rate - whole ? 1 : 0);
    for (let k = 0; k < arrivals; k++) {
      const cost = this.drawCost();
      const client = hotClient && this.wl() < 0.3 ? 0 : Math.floor(this.wl() * clients);
      const i = this.pick(client);
      const sv = this.servers[i];
      sv.queue.push({ arrived: this.tick, remaining: cost, cost });
      sv.assigned++;
      sv.assignedWork += cost;
      if (sv.queue.length > sv.maxQueue) sv.maxQueue = sv.queue.length;
    }
    for (let i = 0; i < this.servers.length; i++) {
      const sv = this.servers[i];
      let budget = this.caps[i];
      while (budget > 1e-9 && sv.queue.length > 0) {
        const r = sv.queue[0];
        const used = Math.min(budget, r.remaining);
        r.remaining -= used;
        budget -= used;
        if (r.remaining <= 1e-9) {
          sv.queue.shift();
          sv.handled++;
          this.completed++;
          this.latencies.push(this.tick - r.arrived + 1);
        }
      }
    }
    this.tick++;
  }

  /** Normalised load: work assigned divided by capacity (time to drain). */
  loads(): number[] {
    return this.servers.map((s, i) => s.assignedWork / this.caps[i]);
  }

  metrics(): Metrics {
    return computeMetrics(this.loads(), this.latencies, this.servers.map((s) => s.maxQueue), this.servers.map((s) => s.queue.length));
  }
}

export interface Metrics {
  maxOverMean: number;
  cv: number;
  p50: number;
  p95: number;
  maxQueue: number;
  active: number;
}

export function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil(p * sorted.length) - 1));
  return sorted[idx];
}

export function computeMetrics(loads: number[], latencies: number[], maxQueues: number[], active: number[]): Metrics {
  const n = loads.length;
  const mean = loads.reduce((a, b) => a + b, 0) / n;
  const max = Math.max(...loads);
  const varr = loads.reduce((a, b) => a + (b - mean) * (b - mean), 0) / n;
  const sorted = [...latencies].sort((a, b) => a - b);
  return {
    maxOverMean: mean > 0 ? max / mean : 1,
    cv: mean > 0 ? Math.sqrt(varr) / mean : 0,
    p50: percentile(sorted, 0.5),
    p95: percentile(sorted, 0.95),
    maxQueue: Math.max(...maxQueues),
    active: active.reduce((a, b) => a + b, 0),
  };
}

export interface CompareRow extends Metrics {
  algo: Algo;
}

/** Runs every algorithm on the same seeded workload. */
export function compareAll(cfg: Config, ticks = 600): CompareRow[] {
  return ALGOS.map((algo) => {
    const sim = new Sim({ ...cfg, algo });
    for (let t = 0; t < ticks; t++) sim.step();
    return { algo, ...sim.metrics() };
  });
}
