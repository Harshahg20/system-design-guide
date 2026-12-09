/* Pure consistent-hashing helpers. No React, no imports. */

/** FNV-1a followed by murmur3's fmix32 finaliser for good avalanche on short, similar strings. */
export function hash32(str: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35);
  h ^= h >>> 16;
  return h >>> 0;
}

export const RING_SIZE = 4294967296;

export interface RingPoint {
  pos: number;
  node: number;
}

export function buildRing(nodes: number[], vnodes: number): RingPoint[] {
  const pts: RingPoint[] = [];
  for (const n of nodes) {
    for (let j = 0; j < vnodes; j++) pts.push({ pos: hash32(`node-${n}#${j}`), node: n });
  }
  pts.sort((a, b) => a.pos - b.pos || a.node - b.node);
  return pts;
}

/** Index of first ring point with pos >= h (wraps to 0). */
export function successorIndex(ring: RingPoint[], h: number): number {
  let lo = 0;
  let hi = ring.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (ring[mid].pos < h) lo = mid + 1;
    else hi = mid;
  }
  return lo === ring.length ? 0 : lo;
}

export function ownerOf(ring: RingPoint[], h: number): number {
  return ring[successorIndex(ring, h)].node;
}

/** Walk clockwise from h collecting the first `r` distinct physical nodes. Returns ring points used. */
export function replicaPoints(ring: RingPoint[], h: number, r: number, nodeCount: number): RingPoint[] {
  const out: RingPoint[] = [];
  const seen = new Set<number>();
  const want = Math.min(r, nodeCount);
  let i = successorIndex(ring, h);
  for (let step = 0; step < ring.length && out.length < want; step++) {
    const p = ring[(i + step) % ring.length];
    if (!seen.has(p.node)) {
      seen.add(p.node);
      out.push(p);
    }
  }
  return out;
}

export function keyHashes(k: number): number[] {
  return Array.from({ length: k }, (_, i) => hash32(`key-${i}`));
}

export function assignRing(hashes: number[], ring: RingPoint[]): number[] {
  return hashes.map((h) => ownerOf(ring, h));
}

/** Naive modulo placement: owner is nodes[hash % N]. */
export function assignModulo(hashes: number[], nodes: number[]): number[] {
  return hashes.map((h) => nodes[h % nodes.length]);
}

export function countMoved(before: number[], after: number[]): number {
  let m = 0;
  for (let i = 0; i < before.length; i++) if (before[i] !== after[i]) m++;
  return m;
}

export function countsPerNode(owners: number[], nodes: number[]): number[] {
  const idx = new Map<number, number>();
  nodes.forEach((n, i) => idx.set(n, i));
  const c = new Array<number>(nodes.length).fill(0);
  for (const o of owners) {
    const i = idx.get(o);
    if (i !== undefined) c[i]++;
  }
  return c;
}

export function stddev(xs: number[]): number {
  if (xs.length === 0) return 0;
  const mean = xs.reduce((a, b) => a + b, 0) / xs.length;
  return Math.sqrt(xs.reduce((a, b) => a + (b - mean) * (b - mean), 0) / xs.length);
}
