export interface EstInputs {
  dau: number; reqPerUser: number; readPct: number; payloadKB: number; years: number;
  replication: number; peak: number; hotPct: number; perServerQps: number;
}
export interface EstResult {
  reqPerDay: number; avgQps: number; peakQps: number; readQps: number; writeQps: number;
  readPeakQps: number; writePeakQps: number;
  writesPerDay: number; readsPerDay: number;
  storageDay: number; storageYear: number; storageTotal: number; storageTotalRepl: number;
  bwInMbps: number; bwOutMbps: number; cacheBytes: number; servers: number;
}
export const SECONDS_PER_DAY = 86_400;

export function estimate(i: EstInputs): EstResult {
  const reqPerDay = i.dau * i.reqPerUser;
  const avgQps = reqPerDay / SECONDS_PER_DAY;
  const peakQps = avgQps * i.peak;
  const r = i.readPct / 100;
  const readQps = avgQps * r, writeQps = avgQps * (1 - r);
  const readsPerDay = reqPerDay * r, writesPerDay = reqPerDay * (1 - r);
  const bytes = i.payloadKB * 1000;
  const storageDay = writesPerDay * bytes;
  const storageYear = storageDay * 365;
  const storageTotal = storageYear * i.years;
  const storageTotalRepl = storageTotal * i.replication;
  const bwInMbps = (writeQps * i.peak * bytes * 8) / 1e6;
  const bwOutMbps = (readQps * i.peak * bytes * 8) / 1e6;
  const cacheBytes = readsPerDay * bytes * (i.hotPct / 100);
  const servers = Math.max(1, Math.ceil(peakQps / Math.max(1, i.perServerQps)));
  return { reqPerDay, avgQps, peakQps, readQps, writeQps, readPeakQps: readQps * i.peak, writePeakQps: writeQps * i.peak,
    readsPerDay, writesPerDay, storageDay, storageYear, storageTotal, storageTotalRepl, bwInMbps, bwOutMbps, cacheBytes, servers };
}

export function fmtCount(n: number): string {
  if (!Number.isFinite(n)) return '—';
  const a = Math.abs(n);
  const u: Array<[number, string]> = [[1e12, 'T'], [1e9, 'B'], [1e6, 'M'], [1e3, 'K']];
  for (const [v, s] of u) if (a >= v) return `${trim(n / v)}${s}`;
  return trim(n);
}
function trim(n: number): string {
  const a = Math.abs(n);
  const d = a >= 100 ? 0 : a >= 10 ? 1 : 2;
  return String(Number(n.toFixed(d)));
}
export function fmtBytes(b: number): string {
  if (!Number.isFinite(b)) return '—';
  const u = ['B', 'KB', 'MB', 'GB', 'TB', 'PB', 'EB'];
  let v = b, i = 0;
  while (Math.abs(v) >= 1000 && i < u.length - 1) { v /= 1000; i++; }
  return `${trim(v)} ${u[i]}`;
}
export function fmtMbps(m: number): string {
  if (!Number.isFinite(m)) return '—';
  if (m >= 1000) return `${trim(m / 1000)} Gbps`;
  return `${trim(m)} Mbps`;
}

export const PRESETS: Array<{ id: string; label: string; v: EstInputs }> = [
  { id: 'twitter', label: 'Twitter-like', v: { dau: 200e6, reqPerUser: 20, readPct: 95, payloadKB: 1, years: 5, replication: 3, peak: 2, hotPct: 20, perServerQps: 5000 } },
  { id: 'url', label: 'URL shortener', v: { dau: 10e6, reqPerUser: 10, readPct: 99, payloadKB: 0.5, years: 5, replication: 3, peak: 3, hotPct: 20, perServerQps: 10000 } },
  { id: 'whatsapp', label: 'WhatsApp-like', v: { dau: 500e6, reqPerUser: 40, readPct: 50, payloadKB: 0.1, years: 5, replication: 3, peak: 2, hotPct: 20, perServerQps: 20000 } },
  { id: 'youtube', label: 'YouTube-like', v: { dau: 100e6, reqPerUser: 5, readPct: 99, payloadKB: 2000, years: 5, replication: 3, peak: 2, hotPct: 20, perServerQps: 1000 } },
];
