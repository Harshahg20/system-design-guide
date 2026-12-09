export const HOURS_PER_YEAR = 8760;
export const TARGETS = [99, 99.9, 99.95, 99.99, 99.999] as const;

/** Allowed downtime in seconds for a period of `days` days. */
export function downtimeSeconds(availPct: number, days: number): number {
  return (1 - availPct / 100) * days * 86_400;
}
export const PERIODS: Array<{ id: string; label: string; days: number }> = [
  { id: 'year', label: 'Per year', days: 365 },
  { id: 'month', label: 'Per month', days: 365 / 12 },
  { id: 'week', label: 'Per week', days: 7 },
  { id: 'day', label: 'Per day', days: 1 },
];
export function fmtDuration(sec: number): string {
  if (!Number.isFinite(sec)) return '—';
  if (sec >= 86_400) return `${(sec / 86_400).toFixed(2)} d`;
  if (sec >= 3600) return `${(sec / 3600).toFixed(2)} h`;
  if (sec >= 60) return `${(sec / 60).toFixed(2)} min`;
  if (sec >= 1) return `${sec.toFixed(1)} s`;
  return `${(sec * 1000).toFixed(0)} ms`;
}
export function fmtPct(p: number): string {
  if (!Number.isFinite(p)) return '—';
  const s = p.toFixed(5);
  return s.replace(/0+$/, '').replace(/\.$/, '.0');
}

export interface Comp { id: string; name: string; avail: number }
export interface Group { id: string; replicas: number; comp: Comp }

/** Parallel group of n independent replicas, each with availability a (0..1). */
export function parallelAvail(a: number, n: number): number { return 1 - Math.pow(1 - a, n); }
/** Series chain of group availabilities (fractions). */
export function seriesAvail(list: number[]): number { return list.reduce((p, x) => p * x, 1); }
export function groupAvail(g: Group): number { return parallelAvail(g.comp.avail / 100, g.replicas); }
export function chainAvail(groups: Group[]): number { return seriesAvail(groups.map(groupAvail)) * 100; }
export function yearlyDowntimeHours(availPct: number): number { return (1 - availPct / 100) * HOURS_PER_YEAR; }

export const PRESETS: Array<{ id: string; label: string; groups: Array<[string, number, number]> }> = [
  { id: 'web', label: 'Web → App → DB', groups: [['Web', 99.9, 1], ['App', 99.9, 1], ['DB', 99.9, 1]] },
  { id: 'maz', label: 'Multi-AZ DB', groups: [['Web', 99.9, 2], ['App', 99.9, 2], ['DB', 99.9, 3]] },
  { id: 'micro', label: 'Microservice chain of 10', groups: Array.from({ length: 10 }, (_, i): [string, number, number] => [`Svc ${i + 1}`, 99.9, 1]) },
];
