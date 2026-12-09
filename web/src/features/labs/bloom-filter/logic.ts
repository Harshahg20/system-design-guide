/* Pure Bloom filter (plain + counting) with double hashing. No imports, no React. */

/** FNV-1a, 32-bit, with a seed folded into the offset basis. */
export function fnv1a(str: string, seed = 0): number {
  let h = (0x811c9dc5 ^ seed) >>> 0;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}

/** murmur3 32-bit finaliser (fmix32): strong avalanche, used to derive an independent second hash. */
export function fmix32(h: number): number {
  h ^= h >>> 16; h = Math.imul(h, 0x85ebca6b);
  h ^= h >>> 13; h = Math.imul(h, 0xc2b2ae35);
  h ^= h >>> 16;
  return h >>> 0;
}

export function hashPair(key: string): [number, number] {
  const h1 = fnv1a(key, 0);
  const h2 = fmix32(fnv1a(key, 0x9e3779b9) ^ 0x5bd1e995);
  return [h1, h2];
}

/** The k bit positions for a key: (h1 + i*h2) mod m. */
export function positions(key: string, m: number, k: number): number[] {
  const [h1, h2] = hashPair(key);
  const a = h1 % m;
  const b = (h2 % m) || 1; // never a zero stride, so the k probes do not collapse onto one bit
  const out: number[] = [];
  for (let i = 0; i < k; i++) out.push((a + i * b) % m);
  return out;
}

export const COUNTER_MAX = 15; // 4-bit counters

export interface QueryResult {
  present: boolean;
  positions: number[];
  /** per probed position: was the bit / counter non-zero */
  set: boolean[];
}

export class BloomFilter {
  readonly m: number;
  readonly k: number;
  readonly counting: boolean;
  /** bit (0/1) for plain filters, 4-bit counter (0..15) for counting filters */
  readonly cells: Uint8Array;
  private readonly keys = new Set<string>();
  constructor(m: number, k: number, counting = false) {
    this.m = m; this.k = k; this.counting = counting;
    this.cells = new Uint8Array(m);
  }
  get n() { return this.keys.size; }
  has(key: string) { return this.keys.has(key); }
  get bitsSet() { let c = 0; for (let i = 0; i < this.m; i++) if (this.cells[i] > 0) c++; return c; }
  get fillRatio() { return this.bitsSet / this.m; }

  /** returns false if the key was already inserted (n unchanged) */
  insert(key: string): boolean {
    const isNew = !this.keys.has(key);
    if (isNew) {
      this.keys.add(key);
      for (const p of positions(key, this.m, this.k)) {
        if (this.counting) { if (this.cells[p] < COUNTER_MAX) this.cells[p]++; } else this.cells[p] = 1;
      }
    }
    return isNew;
  }

  query(key: string): QueryResult {
    const ps = positions(key, this.m, this.k);
    const set = ps.map((p) => this.cells[p] > 0);
    return { present: set.every(Boolean), positions: ps, set };
  }

  /** Counting filters only. Saturated counters are never decremented (standard rule). Returns false if not removable. */
  remove(key: string): boolean {
    if (!this.counting || !this.keys.has(key)) return false;
    this.keys.delete(key);
    for (const p of positions(key, this.m, this.k)) if (this.cells[p] > 0 && this.cells[p] < COUNTER_MAX) this.cells[p]--;
    return true;
  }

  /** Query `count` keys that were never inserted and return the fraction reported "possibly present". */
  measureFpr(count: number, prefix = 'absent-'): number {
    let fp = 0, tested = 0;
    for (let i = 0; tested < count; i++) {
      const key = `${prefix}${i}`;
      if (this.keys.has(key)) continue;
      tested++;
      if (this.query(key).present) fp++;
    }
    return fp / count;
  }
}

/** (1 - e^(-kn/m))^k */
export function theoreticalFpr(m: number, k: number, n: number): number {
  if (n <= 0) return 0;
  return Math.pow(1 - Math.exp((-k * n) / m), k);
}

/** k = (m/n) ln 2, at least 1 */
export function optimalK(m: number, n: number): number {
  if (n <= 0) return 1;
  return Math.max(1, Math.round((m / n) * Math.LN2));
}

/** Required bits m = -n ln p / (ln 2)^2 and k for a target false-positive rate p. */
export function sizeFor(n: number, p: number): { m: number; k: number; bitsPerElement: number } {
  const nn = Math.max(1, n);
  const pp = Math.min(0.999999, Math.max(1e-12, p));
  const m = Math.ceil((-nn * Math.log(pp)) / (Math.LN2 * Math.LN2));
  return { m, k: Math.max(1, Math.round((m / nn) * Math.LN2)), bitsPerElement: m / nn };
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
