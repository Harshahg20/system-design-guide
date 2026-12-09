/** mulberry32 seeded PRNG */
export function makeRng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
/** Pick k distinct items from list using rng (Fisher-Yates partial). */
export function pickK(list: number[], k: number, rng: () => number): number[] {
  const a = list.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a.slice(0, k).sort((x, y) => x - y);
}
export const overlaps = (n: number, r: number, w: number): boolean => r + w > n;
export const upIndices = (up: boolean[]): number[] => up.flatMap((u, i) => (u ? [i] : []));
export const canWrite = (up: boolean[], w: number): boolean => upIndices(up).length >= w;
export const canRead = (up: boolean[], r: number): boolean => upIndices(up).length >= r;

export interface Outcome { ok: boolean; contacted: number[]; returned?: number; latest?: number; stale?: boolean; msg: string }
export function doWrite(versions: number[], up: boolean[], w: number, rng: () => number): { versions: number[]; out: Outcome } {
  const latest = Math.max(...versions) + 1;
  if (!canWrite(up, w)) return { versions, out: { ok: false, contacted: [], msg: `Write failed: only ${upIndices(up).length} replicas up, W=${w}.` } };
  const targets = pickK(upIndices(up), w, rng);
  const next = versions.slice();
  targets.forEach((i) => { next[i] = latest; });
  return { versions: next, out: { ok: true, contacted: targets, latest, msg: `Wrote v${latest} to ${w} replica${w > 1 ? 's' : ''}.` } };
}
export function doRead(versions: number[], up: boolean[], r: number, rng: () => number): Outcome {
  const latest = Math.max(...versions);
  if (!canRead(up, r)) return { ok: false, contacted: [], msg: `Read failed: only ${upIndices(up).length} replicas up, R=${r}.` };
  const t = pickK(upIndices(up), r, rng);
  const returned = Math.max(...t.map((i) => versions[i]));
  const stale = returned < latest;
  return { ok: true, contacted: t, returned, latest, stale, msg: stale ? `Returned v${returned}, but latest is v${latest}: STALE.` : `Returned v${returned}: current.` };
}
export const PRESETS = (n: number): Array<{ id: string; label: string; r: number; w: number }> => {
  const m = Math.floor(n / 2) + 1;
  return [
    { id: 'r1', label: 'R=1, W=N', r: 1, w: n },
    { id: 'w1', label: 'R=N, W=1', r: n, w: 1 },
    { id: 'maj', label: `Majority (${m}/${m})`, r: m, w: m },
  ];
};
