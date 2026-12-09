/* Pure cache-eviction logic and workload generators. No React, no imports. */

export type Policy = 'lru' | 'lfu' | 'fifo' | 'opt';
export const POLICIES: Policy[] = ['lru', 'lfu', 'fifo', 'opt'];
export const POLICY_LABEL: Record<Policy, string> = { lru: 'LRU', lfu: 'LFU', fifo: 'FIFO', opt: "OPT (Belady)" };

export type Workload = 'zipf' | 'uniform' | 'loop' | 'scan' | 'burst';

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

export const UNIVERSE = 200;

export function genTrace(kind: Workload, n: number, cap: number, alpha: number, seed: number): number[] {
  const rnd = mulberry32(seed);
  const out: number[] = [];
  switch (kind) {
    case 'zipf': {
      const cdf: number[] = [];
      let sum = 0;
      for (let i = 1; i <= UNIVERSE; i++) {
        sum += 1 / Math.pow(i, alpha);
        cdf.push(sum);
      }
      for (let t = 0; t < n; t++) {
        const u = rnd() * sum;
        let lo = 0;
        let hi = UNIVERSE - 1;
        while (lo < hi) {
          const mid = (lo + hi) >> 1;
          if (cdf[mid] < u) lo = mid + 1;
          else hi = mid;
        }
        out.push(lo);
      }
      break;
    }
    case 'uniform':
      for (let t = 0; t < n; t++) out.push(Math.floor(rnd() * UNIVERSE));
      break;
    case 'loop': {
      const ws = cap + Math.max(2, Math.ceil(cap / 4));
      for (let t = 0; t < n; t++) out.push(t % ws);
      break;
    }
    case 'scan': {
      const hot = Math.max(2, Math.floor(cap / 2));
      let scanLeft = 0;
      let scanKey = 1000;
      for (let t = 0; t < n; t++) {
        if (scanLeft === 0 && rnd() < 0.008) scanLeft = cap * 2;
        if (scanLeft > 0) {
          out.push(scanKey++);
          scanLeft--;
        } else out.push(Math.floor(rnd() * hot));
      }
      break;
    }
    case 'burst': {
      const recent: number[] = [];
      for (let t = 0; t < n; t++) {
        let key: number;
        if (recent.length > 0 && rnd() < 0.75) key = recent[Math.floor(rnd() * recent.length)];
        else key = Math.floor(rnd() * 500);
        out.push(key);
        recent.push(key);
        if (recent.length > Math.max(3, Math.floor(cap / 2))) recent.shift();
      }
      break;
    }
  }
  return out;
}

export interface SimResult {
  hits: boolean[];
  evicted: number[]; // key evicted at step t, or -1
  slots: Int32Array[]; // snapshot of slot contents after each step (-1 empty); empty when snapshots disabled
  hitCount: number;
  evictions: number;
  hitRatio: number;
}

export function simulate(policy: Policy, trace: number[], cap: number, snapshots = false): SimResult {
  const n = trace.length;
  const hits: boolean[] = new Array<boolean>(n);
  const evicted: number[] = new Array<number>(n).fill(-1);
  const snaps: Int32Array[] = [];
  const slots = new Int32Array(cap).fill(-1);
  const slotOf = new Map<number, number>();
  const freeSlots: number[] = Array.from({ length: cap }, (_, i) => cap - 1 - i);

  // policy state
  const order = new Map<number, true>(); // LRU / FIFO ordering (oldest first)
  const freq = new Map<number, number>();
  const last = new Map<number, number>();
  const nextUse = new Map<number, number>();
  let nextIdx: Float64Array | null = null;
  if (policy === 'opt') {
    nextIdx = new Float64Array(n);
    const seen = new Map<number, number>();
    for (let t = n - 1; t >= 0; t--) {
      nextIdx[t] = seen.get(trace[t]) ?? Number.MAX_SAFE_INTEGER;
      seen.set(trace[t], t);
    }
  }

  let hitCount = 0;
  let evictions = 0;

  for (let t = 0; t < n; t++) {
    const key = trace[t];
    const hit = slotOf.has(key);
    hits[t] = hit;
    if (hit) {
      hitCount++;
      if (policy === 'lru') {
        order.delete(key);
        order.set(key, true);
      }
    } else {
      if (slotOf.size >= cap) {
        let victim = -1;
        if (policy === 'lru' || policy === 'fifo') {
          victim = order.keys().next().value as number;
        } else if (policy === 'lfu') {
          let bf = Infinity;
          let bl = Infinity;
          for (const k of slotOf.keys()) {
            const f = freq.get(k) ?? 0;
            const l = last.get(k) ?? 0;
            if (f < bf || (f === bf && l < bl)) {
              bf = f;
              bl = l;
              victim = k;
            }
          }
        } else {
          let far = -1;
          for (const k of slotOf.keys()) {
            const nu = nextUse.get(k) ?? Number.MAX_SAFE_INTEGER;
            if (nu > far) {
              far = nu;
              victim = k;
            }
          }
        }
        const vs = slotOf.get(victim) as number;
        slotOf.delete(victim);
        order.delete(victim);
        freq.delete(victim);
        last.delete(victim);
        nextUse.delete(victim);
        slots[vs] = -1;
        freeSlots.push(vs);
        evicted[t] = victim;
        evictions++;
      }
      const slot = freeSlots.pop() as number;
      slotOf.set(key, slot);
      slots[slot] = key;
      if (policy === 'lru' || policy === 'fifo') order.set(key, true);
      if (policy === 'lfu') freq.set(key, 0);
    }
    if (policy === 'lfu') {
      freq.set(key, (freq.get(key) ?? 0) + 1);
      last.set(key, t);
    }
    if (nextIdx) nextUse.set(key, nextIdx[t]);
    if (snapshots) snaps.push(slots.slice());
  }
  return { hits, evicted, slots: snaps, hitCount, evictions, hitRatio: n > 0 ? hitCount / n : 0 };
}
