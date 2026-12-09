import { useState } from 'react';
import { Button, NumberField, Panel, Row, Slider, Stat } from '@/components/ui';
import { LabLayout } from '../LabLayout';
import { estimate, fmtBytes, fmtCount, fmtMbps, PRESETS, SECONDS_PER_DAY } from './logic';
import type { EstInputs } from './logic';
import s from './estimation.module.css';

const num = (v: number, fb: number): number => (Number.isFinite(v) && v >= 0 ? v : fb);

export default function Lab() {
  const [v, setV] = useState<EstInputs>(PRESETS[0].v);
  const [active, setActive] = useState<string>(PRESETS[0].id);
  const set = <K extends keyof EstInputs>(k: K, x: number) => { setV((p) => ({ ...p, [k]: x })); setActive(''); };
  const safe: EstInputs = { ...v, dau: num(v.dau, 0), reqPerUser: num(v.reqPerUser, 0), payloadKB: num(v.payloadKB, 0), perServerQps: num(v.perServerQps, 1) };
  const r = estimate(safe);
  const f = fmtCount;
  const kb = safe.payloadKB;

  const controls = (
    <div className={s.controls}>
      <div className={s.presets} role="group" aria-label="Presets">
        {PRESETS.map((p) => (
          <Button key={p.id} size="sm" variant={active === p.id ? 'primary' : 'default'} aria-pressed={active === p.id} onClick={() => { setV(p.v); setActive(p.id); }}>{p.label}</Button>
        ))}
      </div>
      <NumberField label="Daily active users" value={v.dau} min={0} step={1000000} onChange={(x) => set('dau', x)} hint={`= ${f(safe.dau)}`} />
      <NumberField label="Requests / user / day" value={v.reqPerUser} min={0} onChange={(x) => set('reqPerUser', x)} />
      <Slider label="Read share" display={`${v.readPct}:${100 - v.readPct}`} value={v.readPct} min={0} max={100} onChange={(x) => set('readPct', x)} hint="reads : writes (%)" />
      <NumberField label="Avg payload" suffix="KB" value={v.payloadKB} min={0} step={0.1} onChange={(x) => set('payloadKB', x)} />
      <Slider label="Retention" display={`${v.years} yr`} value={v.years} min={1} max={10} onChange={(x) => set('years', x)} />
      <Slider label="Replication factor" display={`${v.replication}×`} value={v.replication} min={1} max={5} onChange={(x) => set('replication', x)} />
      <Slider label="Peak multiplier" display={`${v.peak}×`} value={v.peak} min={1} max={10} step={0.5} onChange={(x) => set('peak', x)} />
      <Slider label="Hot data cached" display={`${v.hotPct}%`} value={v.hotPct} min={1} max={50} onChange={(x) => set('hotPct', x)} hint="80/20 rule: 20% of data serves 80% of reads" />
      <NumberField label="Per-server capacity" suffix="QPS" value={v.perServerQps} min={1} step={500} onChange={(x) => set('perServerQps', x)} />
    </div>
  );

  const stats = (
    <>
      <Stat label="Average QPS" value={f(r.avgQps)} sub={`${f(safe.dau)} × ${f(safe.reqPerUser)} / ${SECONDS_PER_DAY.toLocaleString('en-US')} ≈ ${f(r.avgQps)}`} accent />
      <Stat label="Peak QPS" value={f(r.peakQps)} sub={`${f(r.avgQps)} × ${v.peak} ≈ ${f(r.peakQps)}`} />
      <Stat label="Servers" value={r.servers.toLocaleString('en-US')} sub={`⌈${f(r.peakQps)} / ${f(safe.perServerQps)}⌉ = ${r.servers.toLocaleString('en-US')}`} />
    </>
  );

  return (
    <LabLayout
      controls={controls}
      stats={stats}
      tryThis={[
        'Load the YouTube-like preset: payload is 2 MB, so bandwidth and storage dwarf QPS. Which resource is the bottleneck?',
        'On Twitter-like, raise replication from 3 to 5 and note total storage grow exactly 5/3×, with QPS unchanged.',
        'Move peak from 2× to 10× and watch only peak QPS, bandwidth and servers move; storage stays put.',
      ]}
      insight="State your assumptions out loud, round aggressively (86,400 s is about 100K), and derive QPS first, then storage, then bandwidth. Interviewers care less about the exact number than about spotting which dimension dominates: reads usually drive QPS and cache size, writes drive storage, and payload size drives bandwidth."
    >
      <div className={s.cols}>
        <Panel title="Traffic">
          <dl className={s.list}>
            <Item k="Read QPS (avg)" v={f(r.readQps)} w={`${f(r.avgQps)} × ${v.readPct}% ≈ ${f(r.readQps)}`} />
            <Item k="Write QPS (avg)" v={f(r.writeQps)} w={`${f(r.avgQps)} × ${100 - v.readPct}% ≈ ${f(r.writeQps)}`} />
            <Item k="Read QPS (peak)" v={f(r.readPeakQps)} w={`${f(r.readQps)} × ${v.peak} ≈ ${f(r.readPeakQps)}`} />
            <Item k="Write QPS (peak)" v={f(r.writePeakQps)} w={`${f(r.writeQps)} × ${v.peak} ≈ ${f(r.writePeakQps)}`} />
          </dl>
        </Panel>
        <Panel title="Storage">
          <dl className={s.list}>
            <Item k="Per day" v={fmtBytes(r.storageDay)} w={`${f(r.writesPerDay)} writes × ${f(kb)} KB ≈ ${fmtBytes(r.storageDay)}`} />
            <Item k="Per year" v={fmtBytes(r.storageYear)} w={`${fmtBytes(r.storageDay)} × 365 ≈ ${fmtBytes(r.storageYear)}`} />
            <Item k={`Total, ${v.years} yr`} v={fmtBytes(r.storageTotal)} w={`${fmtBytes(r.storageYear)} × ${v.years} ≈ ${fmtBytes(r.storageTotal)}`} />
            <Item k={`With ${v.replication}× replication`} v={fmtBytes(r.storageTotalRepl)} w={`${fmtBytes(r.storageTotal)} × ${v.replication} ≈ ${fmtBytes(r.storageTotalRepl)}`} strong />
          </dl>
        </Panel>
        <Panel title="Bandwidth and cache">
          <dl className={s.list}>
            <Item k="Ingress (peak)" v={fmtMbps(r.bwInMbps)} w={`${f(r.writePeakQps)} × ${f(kb)} KB × 8 ≈ ${fmtMbps(r.bwInMbps)}`} />
            <Item k="Egress (peak)" v={fmtMbps(r.bwOutMbps)} w={`${f(r.readPeakQps)} × ${f(kb)} KB × 8 ≈ ${fmtMbps(r.bwOutMbps)}`} />
            <Item k={`Cache (hot ${v.hotPct}%)`} v={fmtBytes(r.cacheBytes)} w={`${f(r.readsPerDay)} reads × ${f(kb)} KB × ${v.hotPct}% ≈ ${fmtBytes(r.cacheBytes)}`} />
          </dl>
          <Row><span className={s.note}>Decimal units: 1 KB = 1,000 B. Cache sized from one day of reads.</span></Row>
        </Panel>
      </div>
    </LabLayout>
  );
}

function Item({ k, v, w, strong }: { k: string; v: string; w: string; strong?: boolean }) {
  return (
    <div className={s.item}>
      <dt className={s.k}>{k}</dt>
      <dd className={strong ? s.vStrong : s.v}>{v}</dd>
      <dd className={s.work}>{w}</dd>
    </div>
  );
}
