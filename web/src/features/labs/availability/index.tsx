import { useState } from 'react';
import { Badge, Button, NumberField, Panel, SelectField, Segmented, Slider, Stat } from '@/components/ui';
import { LabLayout } from '../LabLayout';
import { chainAvail, downtimeSeconds, fmtDuration, fmtPct, groupAvail, parallelAvail, PERIODS, PRESETS, TARGETS, yearlyDowntimeHours } from './logic';
import type { Group } from './logic';
import s from './availability.module.css';

const TYPES = ['Web', 'App', 'DB', 'Cache', 'Queue', 'Service'];
let uid = 0;
const mk = (name: string, avail: number, replicas: number): Group => ({ id: `g${++uid}`, replicas, comp: { id: `c${uid}`, name, avail } });
const fromPreset = (id: string): Group[] => (PRESETS.find((p) => p.id === id) ?? PRESETS[0]).groups.map(([n, a, r]) => mk(n, a, r));
const clampA = (x: number): number => (Number.isFinite(x) ? Math.min(99.99999, Math.max(0, x)) : 0);

export default function Lab() {
  const [target, setTarget] = useState<string>('99.9');
  const [groups, setGroups] = useState<Group[]>(() => fromPreset('web'));
  const [preset, setPreset] = useState('web');
  const [type, setType] = useState('Service');
  const [newA, setNewA] = useState(99.9);
  const [newR, setNewR] = useState(1);

  const update = (id: string, fn: (g: Group) => Group) => { setGroups((gs) => gs.map((g) => (g.id === id ? fn(g) : g))); setPreset(''); };
  const total = chainAvail(groups);
  const down = yearlyDowntimeHours(total);
  const tNum = Number(target);
  const meets = total >= tNum;
  const five = 0.999 ** 5 * 100;

  const controls = (
    <div className={s.controls}>
      <Segmented label="Target availability" value={target} onChange={setTarget} options={TARGETS.map((t) => ({ value: String(t), label: `${t}%` }))} />
      <div className={s.sep} />
      <div className={s.presets} role="group" aria-label="Topology presets">
        {PRESETS.map((p) => <Button key={p.id} size="sm" variant={preset === p.id ? 'primary' : 'default'} aria-pressed={preset === p.id} onClick={() => { setGroups(fromPreset(p.id)); setPreset(p.id); }}>{p.label}</Button>)}
      </div>
      <div className={s.sep} />
      <SelectField label="New component" value={type} onChange={setType} options={TYPES.map((t) => ({ value: t, label: t }))} />
      <NumberField label="Availability" suffix="%" value={newA} min={0} max={99.99999} step={0.01} onChange={setNewA} />
      <Slider label="Replicas in parallel" display={newR === 1 ? '1 (series only)' : String(newR)} value={newR} min={1} max={6} onChange={setNewR} />
      <Button variant="primary" disabled={groups.length >= 12} onClick={() => { setGroups((g) => [...g, mk(type, clampA(newA), newR)]); setPreset(''); }}>Add to chain</Button>
    </div>
  );

  const stats = (
    <>
      <Stat label="Total availability" value={`${fmtPct(total)}%`} accent sub={`Π of ${groups.length} group${groups.length === 1 ? '' : 's'}`} />
      <Stat label="Downtime / year" value={fmtDuration(down * 3600)} sub={`vs target ${target}%: ${meets ? 'meets' : 'misses'}`} />
    </>
  );

  return (
    <LabLayout
      controls={controls}
      stats={stats}
      tryThis={[
        'Load "Web → App → DB" and read the total: three 99.9% parts in series already fall below 99.7%.',
        'Switch to "Microservice chain of 10": a chain of 99.9% services lands near 99.0%, about 3.6 days of downtime a year.',
        'On the single-DB chain, set DB replicas to 2 or 3 and watch the weakest link stop dominating.',
      ]}
      insight="Availability multiplies in series and the weakest link dominates, so every extra hard dependency on the request path costs you nines. Redundancy buys them back: parallel replicas turn failure probabilities into products (0.001 squared is one in a million), but only if failures are independent and failover is fast. Quote the downtime budget, not the percentage."
    >
      <Panel title="Downtime budget by target">
        <div className={s.tableWrap}>
          <table className={s.table}>
            <caption className={s.sr}>Allowed downtime for each availability target</caption>
            <thead><tr><th scope="col">Target</th>{PERIODS.map((p) => <th key={p.id} scope="col">{p.label}</th>)}</tr></thead>
            <tbody>
              {TARGETS.map((t) => (
                <tr key={t} className={String(t) === target ? s.sel : undefined} aria-current={String(t) === target ? 'true' : undefined}>
                  <th scope="row">{t}%{String(t) === target && <span className={s.sr}> (selected)</span>}</th>
                  {PERIODS.map((p) => <td key={p.id}>{fmtDuration(downtimeSeconds(t, p.days))}</td>)}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Panel>

      <Panel title="Composition" actions={<Badge tone={meets ? 'accent' : 'neutral'} dot>{meets ? `Meets ${target}%` : `Below ${target}%`}</Badge>}>
        <Diagram groups={groups} total={total} />
        <ul className={s.groups}>
          {groups.map((g) => (
            <li key={g.id} className={s.group}>
              <div className={s.gHead}>
                <strong className={s.gName}>{g.comp.name}</strong>
                <span className={s.gEff}>effective {fmtPct(groupAvail(g) * 100)}%</span>
                <Button size="sm" variant="ghost" aria-label={`Remove ${g.comp.name}`} onClick={() => { setGroups((gs) => gs.filter((x) => x.id !== g.id)); setPreset(''); }}>Remove</Button>
              </div>
              <div className={s.gFields}>
                <NumberField label="Availability" suffix="%" value={g.comp.avail} min={0} max={99.99999} step={0.01} onChange={(x) => update(g.id, (o) => ({ ...o, comp: { ...o.comp, avail: clampA(x) } }))} />
                <SelectField label="Replicas (parallel)" value={String(g.replicas)} onChange={(x) => update(g.id, (o) => ({ ...o, replicas: Number(x) }))} options={[1, 2, 3, 4, 5, 6].map((n) => ({ value: String(n), label: n === 1 ? '1 (no redundancy)' : `${n} replicas` }))} />
              </div>
            </li>
          ))}
        </ul>
      </Panel>

      <Panel title="Series erodes nines">
        <p className={s.p}>
          Five services at 99.9% in series: 0.999<sup>5</sup> = <strong className={s.num}>{fmtPct(five)}%</strong>, about {fmtDuration(yearlyDowntimeHours(five) * 3600)} of downtime a year, versus {fmtDuration(yearlyDowntimeHours(99.9) * 3600)} for one.
          Make the weakest one a pair in parallel: 1 − (0.001)<sup>2</sup> = <strong className={s.num}>{fmtPct(parallelAvail(0.999, 2) * 100)}%</strong>.
        </p>
      </Panel>
    </LabLayout>
  );
}

function Diagram({ groups, total }: { groups: Group[]; total: number }) {
  const bw = 84, bh = 26, gx = 34, gy = 10, pad = 12;
  const maxR = Math.max(1, ...groups.map((g) => g.replicas));
  const colH = maxR * bh + (maxR - 1) * gy;
  const H = colH + pad * 2;
  const W = pad * 2 + groups.length * bw + Math.max(0, groups.length - 1) * gx + 56;
  const cy = H / 2;
  const label = `Topology: ${groups.map((g) => `${g.comp.name} x${g.replicas}`).join(', then ')}. Total availability ${fmtPct(total)} percent.`;
  return (
    <div className={s.diagram}>
      <svg role="img" aria-label={label} viewBox={`0 0 ${W} ${H}`} className={s.svg} style={{ minWidth: Math.min(W, 520) }}>
        {groups.map((g, i) => {
          const x = pad + i * (bw + gx);
          const top = cy - colH / 2;
          return (
            <g key={g.id}>
              {i > 0 && <line x1={x - gx} y1={cy} x2={x} y2={cy} stroke="var(--c-border-strong)" strokeWidth="1.5" />}
              {g.replicas > 1 && <rect x={x - 5} y={top - 5} width={bw + 10} height={colH + 10} rx="8" fill="none" stroke="var(--accent-line)" strokeDasharray="4 3" />}
              {Array.from({ length: g.replicas }, (_, k) => (
                <g key={k}>
                  <rect x={x} y={top + k * (bh + gy)} width={bw} height={bh} rx="6" fill="var(--accent-soft)" stroke="var(--accent-line)" />
                  <text x={x + bw / 2} y={top + k * (bh + gy) + bh / 2} textAnchor="middle" dominantBaseline="central" fontSize="10" fill="var(--c-text)" style={{ fontVariantNumeric: 'tabular-nums' }}>{g.comp.name} {fmtPct(g.comp.avail)}</text>
                </g>
              ))}
            </g>
          );
        })}
        {groups.length > 0 && <line x1={pad + (groups.length - 1) * (bw + gx) + bw} y1={cy} x2={W - 8} y2={cy} stroke="var(--c-border-strong)" strokeWidth="1.5" />}
        <text x={W - 10} y={cy - 8} textAnchor="end" fontSize="10" fontWeight="700" fill="var(--accent)">{fmtPct(total)}%</text>
      </svg>
      <p className={s.legend}>Left to right = series (all must work). Dashed box = parallel replicas (any one suffices).</p>
    </div>
  );
}
