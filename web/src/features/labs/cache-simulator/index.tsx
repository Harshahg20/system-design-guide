import { useEffect, useMemo, useReducer, useState } from 'react';
import { Badge, Button, Panel, Row, Segmented, SelectField, Slider, Stat } from '@/components/ui';
import { LabLayout } from '../LabLayout';
import { genTrace, POLICIES, POLICY_LABEL, simulate, type Policy, type Workload } from './logic';
import s from './cache-simulator.module.css';

type Speed = '1' | '10' | '50';
const WORKLOADS: Array<{ value: Workload; label: string }> = [
  { value: 'zipf', label: 'Zipf (skewed popularity)' },
  { value: 'uniform', label: 'Uniform random' },
  { value: 'loop', label: 'Looping set larger than cache' },
  { value: 'scan', label: 'Scan pollution (hot set + big scans)' },
  { value: 'burst', label: 'Temporal-locality bursts' },
];
const STRIP = 40;
const pct = (x: number) => `${(x * 100).toFixed(1)}%`;

export default function Lab() {
  const [cap, setCap] = useState(16);
  const [policy, setPolicy] = useState<Policy>('lru');
  const [workload, setWorkload] = useState<Workload>('zipf');
  const [alpha, setAlpha] = useState(1);
  const [n, setN] = useState(2000);
  const [seed, setSeed] = useState(7);
  const [speed, setSpeed] = useState<Speed>('10');
  const [t, setT] = useState(0); // requests processed
  const [running, setRunning] = useState(false);
  const [, bump] = useReducer((x: number) => x + 1, 0);
  void bump;

  const trace = useMemo(() => genTrace(workload, n, cap, alpha, seed), [workload, n, cap, alpha, seed]);
  const run = useMemo(() => simulate(policy, trace, cap, true), [policy, trace, cap]);
  const compare = useMemo(() => POLICIES.map((p) => ({ p, r: simulate(p, trace, cap) })), [trace, cap]);
  const bestRatio = Math.max(...compare.map((c) => c.r.hitRatio));

  useEffect(() => {
    setT(0);
    setRunning(false);
  }, [trace, policy]);

  useEffect(() => {
    if (!running) return;
    const k = Number(speed);
    const id = window.setInterval(() => {
      if (document.hidden) return;
      setT((x) => Math.min(n, x + k));
    }, 80);
    const onVis = () => {
      if (document.hidden) setRunning(false);
    };
    document.addEventListener('visibilitychange', onVis);
    return () => {
      window.clearInterval(id);
      document.removeEventListener('visibilitychange', onVis);
    };
  }, [running, speed, n]);

  useEffect(() => {
    if (running && t >= n) setRunning(false);
  }, [running, t, n]);

  // prefix stats
  const { hitsSoFar, evSoFar } = useMemo(() => {
    let h = 0;
    let e = 0;
    for (let i = 0; i < t; i++) {
      if (run.hits[i]) h++;
      if (run.evicted[i] >= 0) e++;
    }
    return { hitsSoFar: h, evSoFar: e };
  }, [run, t]);

  const slots = t > 0 ? run.slots[t - 1] : new Int32Array(cap).fill(-1);
  const curKey = t > 0 ? trace[t - 1] : -1;
  const curHit = t > 0 ? run.hits[t - 1] : false;
  const stripStart = Math.max(0, t - STRIP);
  const strip = Array.from({ length: t - stripStart }, (_, i) => stripStart + i);

  // sparkline (cumulative hit ratio), downsampled
  const spark = useMemo(() => {
    const pts: string[] = [];
    let h = 0;
    const stride = Math.max(1, Math.floor(t / 200));
    for (let i = 0; i < t; i++) {
      if (run.hits[i]) h++;
      if (i % stride === 0 || i === t - 1) {
        const x = 30 + (i / Math.max(1, n - 1)) * 330;
        const y = 10 + (1 - h / (i + 1)) * 80;
        pts.push(`${x.toFixed(1)},${y.toFixed(1)}`);
      }
    }
    return pts.join(' ');
  }, [run, t, n]);

  const ratio = t > 0 ? hitsSoFar / t : 0;
  const finalRatio = run.hitRatio;

  return (
    <LabLayout
      controls={
        <div className={s.controls}>
          <Slider label="Cache capacity" display={`${cap} slots`} value={cap} min={4} max={64} onChange={setCap} />
          <div className={s.field}>
            <span className={s.fieldLabel}>Policy</span>
            <Segmented<Policy> label="Eviction policy" value={policy} onChange={setPolicy} options={POLICIES.map((p) => ({ value: p, label: p === 'opt' ? 'OPT' : POLICY_LABEL[p] }))} />
          </div>
          <SelectField<Workload> label="Workload" value={workload} onChange={setWorkload} options={WORKLOADS} />
          {workload === 'zipf' && <Slider label="Zipf skew (alpha)" value={alpha} min={0.2} max={1.6} step={0.1} display={alpha.toFixed(1)} onChange={setAlpha} />}
          <Slider label="Requests (N)" value={n} min={500} max={5000} step={500} onChange={setN} />
          <div className={s.field}>
            <span className={s.fieldLabel}>Speed</span>
            <Segmented<Speed>
              label="Simulation speed"
              value={speed}
              onChange={setSpeed}
              options={[
                { value: '1', label: '1x' },
                { value: '10', label: '10x' },
                { value: '50', label: '50x' },
              ]}
            />
          </div>
          <Row>
            <Button variant="primary" onClick={() => setRunning((r) => !r)} disabled={t >= n && !running} aria-pressed={running}>
              {running ? 'Pause' : 'Run'}
            </Button>
            <Button onClick={() => setT((x) => Math.min(n, x + 1))} disabled={running || t >= n}>
              Step
            </Button>
            <Button
              onClick={() => {
                setRunning(false);
                setT(0);
              }}
            >
              Reset
            </Button>
          </Row>
          <Button onClick={() => setSeed((x) => x + 1)}>Re-roll trace</Button>
        </div>
      }
      stats={
        <>
          <Stat label="Request" value={`${t} / ${n}`} sub={t > 0 ? `key ${curKey}: ${curHit ? 'hit' : 'miss'}` : 'not started'} />
          <Stat label={`${POLICY_LABEL[policy]} hit ratio`} value={pct(ratio)} sub={`${hitsSoFar} hits, ${t - hitsSoFar} misses`} accent />
          <Stat label="Evictions" value={evSoFar} sub={`of ${run.evictions} for full trace`} />
          <Stat label="Final ratio (full trace)" value={pct(finalRatio)} sub={`OPT bound ${pct(compare[3].r.hitRatio)}`} />
        </>
      }
      tryThis={[
        'Choose "Looping set larger than cache" and compare LRU and FIFO with OPT. Both score 0% because each key is evicted just before it is reused, while OPT keeps most of the loop.',
        'Choose "Scan pollution" and compare LRU with LFU. Scans flush a recency-ordered cache, but frequency counts protect the hot set.',
        'Choose Zipf and drag alpha from 0.2 to 1.6. The more skewed the popularity, the higher every policy climbs and the smaller the gap to OPT.',
      ]}
      insight="No eviction policy wins everywhere. LRU assumes recency predicts reuse, which fails on large loops and scans; LFU protects stable hot keys but is slow to adapt when popularity shifts; FIFO is cheap and ignores usage entirely. Belady's OPT needs the future so you cannot build it, but it is the ceiling to measure against. In an interview, name the access pattern first, then pick the policy, and mention that real systems use variants such as segmented LRU, TinyLFU or CLOCK to resist scans at low cost."
    >
      <Panel title={`Cache contents: ${POLICY_LABEL[policy]}`} actions={<Badge tone="neutral">{running ? 'Running' : 'Paused'}</Badge>}>
        <ul className={s.grid} aria-label="Cache slots">
          {Array.from(slots).map((key, i) => {
            const empty = key < 0;
            const recent = !empty && key === curKey;
            return (
              <li key={i} className={`${s.tile} ${empty ? s.empty : ''} ${recent ? s.recent : ''}`}>
                <span className={s.slotNo}>{i + 1}</span>
                <span className={s.key}>{empty ? '-' : key}</span>
                {recent && <span className={s.tag}>{curHit ? 'HIT' : 'NEW'}</span>}
              </li>
            );
          })}
        </ul>
        <p className={s.meta}>Tiles show the key stored in each slot. The outlined tile with a tag is the key requested most recently.</p>
      </Panel>

      <Panel title={`Last ${STRIP} requests`}>
        {strip.length === 0 ? (
          <p className={s.meta}>Press Step or Run to start.</p>
        ) : (
          <ol className={s.strip} aria-label="Recent hits and misses">
            {strip.map((i) => (
              <li key={i} className={`${s.cell} ${run.hits[i] ? s.hit : s.miss}`} title={`Request ${i + 1}: key ${trace[i]} ${run.hits[i] ? 'hit' : 'miss'}`}>
                <span className={s.cellMark} aria-hidden="true">
                  {run.hits[i] ? 'H' : 'M'}
                </span>
                <span className={s.cellKey}>{trace[i]}</span>
                <span className={s.srOnly}>{run.hits[i] ? 'hit' : 'miss'}</span>
              </li>
            ))}
          </ol>
        )}
        <p className={s.meta}>H (solid) is a hit; M (dashed) is a miss. The number is the requested key.</p>
      </Panel>

      <Panel title="Running hit ratio">
        <svg className={s.spark} viewBox="0 0 380 110" role="img" aria-label={`Cumulative hit ratio is ${pct(ratio)} after ${t} of ${n} requests`}>
          <title>{`Cumulative hit ratio ${pct(ratio)}`}</title>
          {[0, 0.5, 1].map((g) => (
            <g key={g}>
              <line x1="30" x2="365" y1={10 + (1 - g) * 80} y2={10 + (1 - g) * 80} stroke="var(--c-border)" strokeWidth="1" />
              <text x="26" y={10 + (1 - g) * 80} textAnchor="end" dominantBaseline="central" fontSize="9" fill="var(--c-muted)">
                {g * 100}%
              </text>
            </g>
          ))}
          <line x1="30" x2="365" y1={10 + (1 - compare[3].r.hitRatio) * 80} y2={10 + (1 - compare[3].r.hitRatio) * 80} stroke="var(--c-muted)" strokeWidth="1" strokeDasharray="4 3" />
          <text x="365" y={8 + (1 - compare[3].r.hitRatio) * 80} textAnchor="end" fontSize="9" fill="var(--c-muted)">
            OPT final
          </text>
          {spark && <polyline points={spark} fill="none" stroke="var(--accent-solid)" strokeWidth="2" strokeLinejoin="round" />}
          <text x="30" y="106" fontSize="9" fill="var(--c-muted)">
            request 0
          </text>
          <text x="365" y="106" textAnchor="end" fontSize="9" fill="var(--c-muted)">
            {n}
          </text>
        </svg>
      </Panel>

      <Panel title="Compare policies" actions={<span className={s.meta0}>same trace, full {n} requests</span>}>
        <div className={s.tableWrap}>
          <table className={s.table}>
            <caption className={s.srOnly}>Hit ratio and evictions per policy on the current trace</caption>
            <thead>
              <tr>
                <th scope="col">Policy</th>
                <th scope="col">Hit ratio</th>
                <th scope="col">Evictions</th>
              </tr>
            </thead>
            <tbody>
              {compare.map(({ p, r }) => (
                <tr key={p} className={p === policy ? s.current : undefined} aria-current={p === policy ? 'true' : undefined}>
                  <th scope="row">
                    {POLICY_LABEL[p]}
                    {p === policy ? ' (selected)' : ''}
                  </th>
                  <td>
                    {pct(r.hitRatio)}
                    {r.hitRatio === bestRatio && p !== 'opt' ? ' (best real)' : ''}
                  </td>
                  <td>{r.evictions}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Panel>
    </LabLayout>
  );
}
