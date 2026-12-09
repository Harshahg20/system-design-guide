import { useEffect, useMemo, useReducer, useState } from 'react';
import { Badge, Button, NumberField, Panel, Row, Segmented, SelectField, Slider, Stat } from '@/components/ui';
import { LabLayout } from '../LabLayout';
import {
  ALGOS,
  ALGO_LABEL,
  compareAll,
  Sim,
  type Algo,
  type CompareRow,
  type Config,
  type CostMode,
  type Fleet,
} from './logic';
import s from './load-balancer.module.css';

const SEED = 20240611;
type Speed = '1' | '5' | '20';

function Marker({ i }: { i: number }) {
  const common = { fill: 'var(--accent)', stroke: 'var(--accent)' };
  const shape = i % 5;
  return (
    <svg className={s.marker} width="14" height="14" viewBox="0 0 14 14" aria-hidden="true" focusable="false">
      {shape === 0 && <circle cx="7" cy="7" r="5.5" {...common} />}
      {shape === 1 && <rect x="1.5" y="1.5" width="11" height="11" {...common} />}
      {shape === 2 && <polygon points="7,1 13,13 1,13" {...common} />}
      {shape === 3 && <polygon points="7,0.5 13.5,7 7,13.5 0.5,7" {...common} />}
      {shape === 4 && <circle cx="7" cy="7" r="5" fill="var(--c-surface)" stroke="var(--accent)" strokeWidth="2" />}
    </svg>
  );
}

const fmt = (n: number, d = 2) => n.toFixed(d);

export default function Lab() {
  const [servers, setServers] = useState(4);
  const [fleet, setFleet] = useState<Fleet>('equal');
  const [slow, setSlow] = useState(false);
  const [rate, setRate] = useState(7);
  const [cost, setCost] = useState<CostMode>('uniform');
  const [clients, setClients] = useState(50);
  const [hot, setHot] = useState(false);
  const [algo, setAlgo] = useState<Algo>('rr');
  const [speed, setSpeed] = useState<Speed>('5');
  const [running, setRunning] = useState(false);
  const [resets, setResets] = useState(0);
  const [, bump] = useReducer((x: number) => x + 1, 0);
  const [cmp, setCmp] = useState<{ key: string; rows: CompareRow[] } | null>(null);

  const cfg: Config = useMemo(
    () => ({ servers, fleet, slowServer: slow, rate, cost, clients: Math.max(1, clients || 1), hotClient: hot, algo, seed: SEED }),
    [servers, fleet, slow, rate, cost, clients, hot, algo],
  );
  const cfgKey = JSON.stringify({ ...cfg, algo: '' });
  const sim = useMemo(() => {
    void resets;
    return new Sim(cfg);
  }, [cfg, resets]);

  useEffect(() => setRunning(false), [sim]);

  useEffect(() => {
    if (!running) return;
    const n = Number(speed);
    const id = window.setInterval(() => {
      if (document.hidden) return;
      for (let k = 0; k < n; k++) sim.step();
      bump();
    }, 100);
    const onVis = () => {
      if (document.hidden) setRunning(false);
    };
    document.addEventListener('visibilitychange', onVis);
    return () => {
      window.clearInterval(id);
      document.removeEventListener('visibilitychange', onVis);
    };
  }, [running, speed, sim]);

  const m = sim.metrics();
  const maxQ = Math.max(1, ...sim.servers.map((x) => x.queue.length));
  const totalHandled = Math.max(1, sim.completed);
  const maxHandled = Math.max(1, ...sim.servers.map((x) => x.handled));

  const doStep = () => {
    sim.step();
    bump();
  };
  const compareRows = cmp && cmp.key === cfgKey ? cmp.rows : null;
  const bestCv = compareRows ? Math.min(...compareRows.map((r) => r.cv)) : 0;

  return (
    <LabLayout
      controls={
        <div className={s.controls}>
          <Slider label="Servers" value={servers} min={2} max={10} onChange={setServers} />
          <SelectField<Fleet>
            label="Server capacity"
            value={fleet}
            onChange={setFleet}
            options={[
              { value: 'equal', label: 'Equal (all 1x)' },
              { value: 'mixed', label: 'Mixed (1x, 1x, 2x, 3x repeating)' },
            ]}
          />
          <label className={s.check}>
            <input type="checkbox" checked={slow} onChange={(e) => setSlow(e.target.checked)} />
            <span>Slow server (last one at 25% speed)</span>
          </label>
          <SelectField<Algo> label="Algorithm" value={algo} onChange={setAlgo} options={ALGOS.map((a) => ({ value: a, label: ALGO_LABEL[a] }))} />
          <Slider label="Request rate" display={`${rate} / tick`} value={rate} min={1} max={30} onChange={setRate} />
          <div className={s.field}>
            <span className={s.fieldLabel}>Request cost</span>
            <Segmented<CostMode>
              label="Request cost distribution"
              value={cost}
              onChange={setCost}
              options={[
                { value: 'uniform', label: 'Uniform' },
                { value: 'pareto', label: 'Heavy-tailed' },
              ]}
            />
          </div>
          <NumberField label="Distinct clients" value={clients} min={1} max={10000} step={1} onChange={setClients} hint="Used by IP hash" />
          <label className={s.check}>
            <input type="checkbox" checked={hot} onChange={(e) => setHot(e.target.checked)} />
            <span>Add a hot client (30% of traffic)</span>
          </label>
          <div className={s.field}>
            <span className={s.fieldLabel}>Speed</span>
            <Segmented<Speed>
              label="Simulation speed"
              value={speed}
              onChange={setSpeed}
              options={[
                { value: '1', label: '1x' },
                { value: '5', label: '5x' },
                { value: '20', label: '20x' },
              ]}
            />
          </div>
          <Row>
            <Button variant="primary" onClick={() => setRunning((r) => !r)} aria-pressed={running}>
              {running ? 'Pause' : 'Run'}
            </Button>
            <Button onClick={doStep} disabled={running}>
              Step
            </Button>
            <Button
              onClick={() => {
                setRunning(false);
                setResets((r) => r + 1);
              }}
            >
              Reset
            </Button>
          </Row>
          <Button onClick={() => setCmp({ key: cfgKey, rows: compareAll(cfg) })}>Compare all</Button>
        </div>
      }
      stats={
        <>
          <Stat label="Tick" value={sim.tick} sub={`${sim.completed} completed`} />
          <Stat label="Imbalance (max/mean)" value={fmt(m.maxOverMean)} sub="1.00 is perfect" accent />
          <Stat label="Imbalance (CV)" value={fmt(m.cv)} sub="std dev / mean load" />
          <Stat label="Latency p50 / p95" value={`${m.p50} / ${m.p95}`} sub="ticks" />
        </>
      }
      tryThis={[
        'Pick Round robin, set Server capacity to Mixed, and press Run. Equal counts hit unequal servers, so the 1x servers queue up. Switch to Weighted RR to fix it.',
        'Choose IP hash, then tick "Add a hot client". One server absorbs 30% of all traffic regardless of how many servers you add. Compare with Power of two.',
        'Set Request cost to Heavy-tailed and Request rate near 8 with Round robin. A few huge requests pile up behind one server. Least connections and Power of two adapt, and then Compare all shows the p95 gap.',
      ]}
      insight="Static algorithms (round robin, hash) balance request counts, not work. They are fine when requests and servers are uniform, and they break the moment either is not. Load-aware choices fix that: least connections is optimal but needs global state, while power of two choices gets nearly the same balance from two random samples and no coordination. Reach for hashing only when you need affinity, and expect to handle hot keys separately."
    >
      <Panel title={`Servers: ${ALGO_LABEL[algo]}`} actions={<Badge tone="neutral">{running ? 'Running' : 'Paused'}</Badge>}>
        <ul className={s.servers} aria-label="Per-server load">
          {sim.servers.map((sv, i) => {
            const isSlow = slow && i === servers - 1;
            const light = 35 + (i % 4) * 15;
            return (
              <li key={i} className={s.srv}>
                <div className={s.srvName}>
                  <Marker i={i} />
                  <span className={s.mono}>S{i + 1}</span>
                  <span className={s.cap}>
                    {sim.caps[i] / 10}x{isSlow ? ' slow' : ''}
                  </span>
                </div>
                <div className={s.bars}>
                  <div className={s.barRow}>
                    <span className={s.barLabel}>Active</span>
                    <div className={s.track}>
                      <div className={s.fill} style={{ width: `${(sv.queue.length / maxQ) * 100}%`, background: `color-mix(in srgb, var(--accent) ${light + 20}%, var(--c-surface))` }} />
                    </div>
                    <span className={s.num}>{sv.queue.length}</span>
                  </div>
                  <div className={s.barRow}>
                    <span className={s.barLabel}>Handled</span>
                    <div className={s.track}>
                      <div className={s.fill} style={{ width: `${(sv.handled / maxHandled) * 100}%`, background: `color-mix(in srgb, var(--accent) ${light}%, var(--c-surface))` }} />
                    </div>
                    <span className={s.num}>
                      {sv.handled} ({Math.round((sv.handled / totalHandled) * 100)}%)
                    </span>
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
        <p className={s.meta}>
          Max queue so far: <span className={s.mono}>{m.maxQueue}</span> · In flight: <span className={s.mono}>{m.active}</span>
        </p>
      </Panel>

      <Panel title="Compare all algorithms" actions={<span className={s.meta}>600 ticks, same seeded workload</span>}>
        {compareRows ? (
          <div className={s.tableWrap}>
            <table className={s.table}>
              <caption className={s.srOnly}>Results per algorithm on identical workload</caption>
              <thead>
                <tr>
                  <th scope="col">Algorithm</th>
                  <th scope="col">CV</th>
                  <th scope="col">p95 (ticks)</th>
                  <th scope="col">Max queue</th>
                </tr>
              </thead>
              <tbody>
                {compareRows.map((r) => (
                  <tr key={r.algo} aria-current={r.algo === algo ? 'true' : undefined} className={r.algo === algo ? s.current : undefined}>
                    <th scope="row">
                      {ALGO_LABEL[r.algo]}
                      {r.algo === algo ? ' (selected)' : ''}
                    </th>
                    <td>
                      {fmt(r.cv)}
                      {r.cv === bestCv ? ' (best)' : ''}
                    </td>
                    <td>{r.p95}</td>
                    <td>{r.maxQueue}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className={s.meta}>Press "Compare all" to run every algorithm offline using the current servers, rate, cost, clients and hot-client settings.</p>
        )}
      </Panel>
    </LabLayout>
  );
}
