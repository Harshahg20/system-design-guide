import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import { Badge, Button, Panel, Row, SelectField, Segmented, Slider, Stat } from '@/components/ui';
import { LabLayout } from '../LabLayout';
import { ALGOS, RateSim, TICK_MS, replay } from './logic';
import type { Algo, Profile } from './logic';
import s from './rate-limiter.module.css';

const ALGO_LABEL: Record<Algo, string> = {
  token: 'Token Bucket', leaky: 'Leaky Bucket', fixed: 'Fixed Window', log: 'Sliding Log', counter: 'Sliding Counter',
};
const ALGO_NOTE: Record<Algo, string> = {
  token: 'Refills limit/window tokens per second up to the capacity; each request spends one. Allows bursts up to the capacity.',
  leaky: 'A meter that drains at limit/window per second; a request that would overflow the capacity is rejected. Smooths output.',
  fixed: 'One counter per aligned window, reset at each boundary. Cheap, but a burst straddling a boundary can pass twice the limit.',
  log: 'Stores a timestamp per allowed request and counts those in the last window. Exact, but memory grows with the limit.',
  counter: 'Weighted blend of the previous and current window counters: prev x (1 - elapsed/W) + curr. O(1) and close to exact.',
};
const MEMORY_NOTE: Record<Algo, string> = {
  token: 'O(1): tokens + last refill time',
  leaky: 'O(1): level + last drain time',
  fixed: 'O(1): one counter + window start',
  log: 'O(n): one timestamp per allowed request',
  counter: 'O(1): two counters',
};
const PROFILES: Array<{ value: Profile; label: string }> = [
  { value: 'steady', label: 'Steady' },
  { value: 'bursty', label: 'Bursty (spike every N s)' },
  { value: 'boundary', label: 'Boundary attack' },
  { value: 'poisson', label: 'Random (Poisson)' },
];
const SPEEDS = ['0.5', '1', '2', '5'] as const;
type Speed = (typeof SPEEDS)[number];
const MAX_SIM_MS = 300_000;
const VIEW_MS = 30_000;
const SEED = 42;

function useWidth() {
  const ref = useRef<HTMLDivElement>(null);
  const [w, setW] = useState(640);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setW(Math.max(280, Math.floor(el.clientWidth))));
    ro.observe(el);
    setW(Math.max(280, Math.floor(el.clientWidth)));
    return () => ro.disconnect();
  }, []);
  return [ref, w] as const;
}

const fmtSec = (ms: number) => `${(ms / 1000).toFixed(1)} s`;

export default function Lab() {
  const [algo, setAlgo] = useState<Algo>('fixed');
  const [limit, setLimit] = useState(10);
  const [capacity, setCapacity] = useState(10);
  const [windowSec, setWindowSec] = useState(5);
  const [profile, setProfile] = useState<Profile>('boundary');
  const [rate, setRate] = useState(3);
  const [burstEvery, setBurstEvery] = useState(8);
  const [burstSize, setBurstSize] = useState(20);
  const [speed, setSpeed] = useState<Speed>('1');
  const [epoch, setEpoch] = useState(0);
  const [running, setRunning] = useState(() => !window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  const [manualMsg, setManualMsg] = useState('');
  const [, bump] = useReducer((x: number) => x + 1, 0);
  const [chartRef, width] = useWidth();

  const sim = useMemo(
    () => new RateSim(algo, { limit, capacity, windowMs: windowSec * 1000 }, { profile, rate, burstEveryMs: burstEvery * 1000, burstSize }, SEED),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [algo, limit, capacity, windowSec, profile, rate, burstEvery, burstSize, epoch],
  );
  useEffect(() => { setManualMsg(''); }, [sim]);

  const advance = useCallback(() => {
    if (sim.now >= MAX_SIM_MS) { setRunning(false); return; }
    sim.step();
    bump();
  }, [sim]);

  useEffect(() => {
    if (!running) return;
    const id = window.setInterval(() => { if (!document.hidden) advance(); }, TICK_MS / Number(speed));
    return () => window.clearInterval(id);
  }, [running, speed, advance]);

  const manual = () => {
    const ok = sim.manual();
    setManualMsg(`Manual request at ${fmtSec(sim.now)}: ${ok ? 'allowed' : 'rejected (429)'}`);
    bump();
  };

  const lc = sim.lc;
  const compare = useMemo(
    () => ALGOS.map((a) => ({ a, r: replay(a, lc, sim.trace) })),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [sim, sim.trace.length],
  );

  const total = sim.allowed + sim.rejected;
  const hasLevel = algo === 'token' || algo === 'leaky';
  const exceeds = sim.maxInWindow > limit;

  // ── chart geometry ──
  const padL = 40, padR = 12;
  const plotW = width - padL - padR;
  const t1 = Math.max(VIEW_MS, sim.now);
  const t0 = t1 - VIEW_MS;
  const x = (t: number) => padL + ((t - t0) / VIEW_MS) * plotW;
  const laneH = 78, lineH = 92, lvlH = hasLevel ? 70 : 0, gap = 26;
  const yEv0 = 8;
  const yLine0 = yEv0 + laneH + gap;
  const yLvl0 = yLine0 + lineH + gap;
  const H = yLvl0 + (hasLevel ? lvlH : -gap) + 24;

  const markers = useMemo(() => {
    const out: Array<{ t: number; ok: boolean; row: number }> = [];
    let lastBucket = -1, row = 0;
    for (let i = sim.events.length - 1; i >= 0 && out.length < 500; i--) {
      const e = sim.events[i];
      if (e.t < t0) break;
      const b = Math.floor(e.t / TICK_MS);
      row = b === lastBucket ? row + 1 : 0;
      lastBucket = b;
      out.push({ t: e.t, ok: e.ok, row });
    }
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sim, sim.events.length, t0]);

  const visible = sim.samples.filter((p) => p.t >= t0);
  const yMax = Math.max(limit * 1.5, sim.maxInWindow * 1.15, 4);
  const yLine = (v: number) => yLine0 + lineH - (Math.min(v, yMax) / yMax) * lineH;
  const stepPath = visible.map((p, i) => `${i ? 'L' : 'M'}${x(p.t).toFixed(1)},${yLine(p.windowAllowed).toFixed(1)}`).join(' ');
  const lvlMax = Math.max(capacity, 1);
  const yLvl = (v: number) => yLvl0 + lvlH - (Math.max(0, Math.min(v, lvlMax)) / lvlMax) * lvlH;
  const lvlLine = visible.map((p, i) => `${i ? 'L' : 'M'}${x(p.t).toFixed(1)},${yLvl(p.level).toFixed(1)}`).join(' ');
  const lvlArea = visible.length > 1 ? `${lvlLine} L${x(visible[visible.length - 1].t).toFixed(1)},${yLvl(0)} L${x(visible[0].t).toFixed(1)},${yLvl(0)} Z` : '';

  const ticks: number[] = [];
  for (let t = Math.ceil(t0 / 5000) * 5000; t <= t1; t += 5000) ticks.push(t);
  const bounds: number[] = [];
  if (algo === 'fixed' || algo === 'counter') {
    const w = windowSec * 1000;
    for (let t = Math.ceil(t0 / w) * w; t <= t1; t += w) bounds.push(t);
  }

  const chartLabel = `Timeline of the last ${VIEW_MS / 1000} seconds for ${ALGO_LABEL[algo]}: ${sim.allowed} requests allowed, ${sim.rejected} rejected, peak ${sim.maxInWindow} allowed in any ${windowSec} second window against a limit of ${limit}.`;

  return (
    <LabLayout
      controls={
        <div className={s.controls}>
          <div className={s.group}>
            <span className={s.groupLabel} id="rl-algo">Algorithm</span>
            <div className={s.seg}><Segmented<Algo> label="Algorithm" value={algo} onChange={setAlgo} options={ALGOS.map((a) => ({ value: a, label: ALGO_LABEL[a] }))} /></div>
            <p className={s.note}>{ALGO_NOTE[algo]}</p>
          </div>
          <Slider label="Limit" display={`${limit} req / window`} value={limit} min={1} max={50} onChange={setLimit} />
          <Slider label="Window length" display={`${windowSec} s`} value={windowSec} min={1} max={30} onChange={setWindowSec} />
          {hasLevel && <Slider label="Bucket capacity (burst)" display={`${capacity}`} value={capacity} min={1} max={60} onChange={setCapacity}
            hint={`Refill / leak rate = ${(limit / windowSec).toFixed(2)} per second`} />}
          <SelectField<Profile> label="Traffic profile" value={profile} onChange={setProfile} options={PROFILES} />
          {profile !== 'boundary' && <Slider label={profile === 'bursty' ? 'Baseline rate' : 'Average rate'} display={`${rate} req/s`} value={rate} min={1} max={30} onChange={setRate} />}
          {profile === 'bursty' && (
            <>
              <Slider label="Spike every" display={`${burstEvery} s`} value={burstEvery} min={2} max={20} onChange={setBurstEvery} />
              <Slider label="Spike size" display={`${burstSize} req`} value={burstSize} min={1} max={100} onChange={setBurstSize} />
            </>
          )}
          {profile === 'boundary' && <p className={s.note}>Sends {limit} requests in the 100 ms before and {limit} in the 100 ms after every window boundary.</p>}
          <div className={s.group}>
            <span className={s.groupLabel}>Simulation</span>
            <Row>
              <Button variant="primary" onClick={() => setRunning((r) => !r)} aria-pressed={running}>{running ? 'Pause' : 'Run'}</Button>
              <Button onClick={advance} disabled={running}>Step 100 ms</Button>
              <Button variant="ghost" onClick={() => { setEpoch((e) => e + 1); }}>Reset</Button>
            </Row>
            <div className={s.seg}><Segmented<Speed> label="Speed" value={speed} onChange={setSpeed} options={SPEEDS.map((v) => ({ value: v, label: `${v}x` }))} /></div>
            <span className={s.hint}>Changing any setting restarts the trace (seed {SEED}). Stops at {MAX_SIM_MS / 1000} s.</span>
          </div>
          <div className={s.group}>
            <Button onClick={manual}>Send a request now</Button>
            <p className={s.status} role="status">{manualMsg}</p>
          </div>
        </div>
      }
      stats={
        <>
          <Stat label="Allowed" value={sim.allowed} sub={`${total ? Math.round((sim.allowed / total) * 100) : 0}% of ${total}`} accent />
          <Stat label="Rejected" value={sim.rejected} sub="HTTP 429" />
          <Stat label={`Max allowed in any ${windowSec} s`} value={sim.maxInWindow} sub={exceeds ? `${(sim.maxInWindow / limit).toFixed(1)}x the limit of ${limit}` : `limit ${limit}, not exceeded`} />
          <Stat label="Memory per key" value={algo === 'log' ? `${sim.memory} ts` : 'O(1)'} sub={MEMORY_NOTE[algo]} />
        </>
      }
      tryThis={[
        'Choose Fixed Window with the Boundary attack profile: max allowed in a window reaches 2x the limit. Switch to Sliding Log and it never exceeds the limit.',
        'Pick Token Bucket, Bursty traffic, and raise capacity: spikes pass up to the capacity, then the token chart drains. Compare with Leaky Bucket at the same settings.',
        'Use Random (Poisson) traffic at a rate near the limit, then read the Compare table: Sliding Counter tracks Sliding Log closely while storing 2 numbers, not every timestamp.',
      ]}
      insight="No single limiter is best: fixed window is cheapest but lets 2x the limit through at a boundary, sliding log is exact but costs O(n) memory per client, sliding counter is the pragmatic O(1) approximation, and token bucket is the one to pick when you want to allow short bursts on top of a sustained rate. In an interview, name the burst behaviour you want, state the memory per key, and mention that the counters live in Redis, updated atomically with a Lua script."
    >
      <Panel title="Timeline" actions={<Badge tone="neutral">{fmtSec(sim.now)} simulated</Badge>}>
        <div ref={chartRef} className={s.chartBox}>
          <svg width={width} height={H} viewBox={`0 0 ${width} ${H}`} role="img" aria-label={chartLabel} className={s.svg}>
            <title>{chartLabel}</title>
            {/* request lanes */}
            <text x={padL - 6} y={yEv0 + 4} textAnchor="end" className={s.axis}>Requests</text>
            <rect x={padL} y={yEv0} width={plotW} height={laneH} className={s.lane} />
            <line x1={padL} x2={padL + plotW} y1={yEv0 + laneH / 2} y2={yEv0 + laneH / 2} className={s.grid} />
            <text x={padL + 6} y={yEv0 + 12} className={s.axis}>allowed</text>
            <text x={padL + 6} y={yEv0 + laneH - 5} className={s.axis}>rejected</text>
            {bounds.map((t) => <line key={`b${t}`} x1={x(t)} x2={x(t)} y1={yEv0} y2={yLine0 + lineH} className={s.bound} />)}
            {markers.map((m, i) => m.ok
              ? <circle key={i} cx={x(m.t)} cy={yEv0 + 22 + (m.row % 4) * 7} r={3} fill="var(--accent-solid)" />
              : <path key={i} transform={`translate(${x(m.t)},${yEv0 + laneH / 2 + 16 + (m.row % 4) * 7})`} d="M-3,-3L3,3M3,-3L-3,3" stroke="var(--c-danger)" strokeWidth={1.5} fill="none" />)}

            {/* sliding window overlay */}
            <text x={padL - 6} y={yLine0 + 4} textAnchor="end" className={s.axis}>{Math.round(yMax)}</text>
            <text x={padL - 6} y={yLine0 + lineH + 4} textAnchor="end" className={s.axis}>0</text>
            <rect x={padL} y={yLine0} width={plotW} height={Math.max(0, yLine(limit) - yLine0)} fill="var(--c-danger-soft)" />
            <rect x={padL} y={yLine0} width={plotW} height={lineH} className={s.frame} />
            <line x1={padL} x2={padL + plotW} y1={yLine(limit)} y2={yLine(limit)} stroke="var(--c-danger)" strokeWidth={1.5} strokeDasharray="5 3" />
            <text x={padL + plotW - 4} y={yLine(limit) - 4} textAnchor="end" className={s.axisStrong}>limit {limit}</text>
            <text x={padL + 6} y={yLine0 + 12} className={s.axis}>allowed in trailing {windowSec} s{exceeds ? ' (above the line = over limit)' : ''}</text>
            {stepPath && <path d={stepPath} fill="none" stroke="var(--accent)" strokeWidth={2} strokeLinejoin="round" />}

            {/* token level */}
            {hasLevel && (
              <g>
                <text x={padL - 6} y={yLvl0 + 4} textAnchor="end" className={s.axis}>{capacity}</text>
                <text x={padL - 6} y={yLvl0 + lvlH + 4} textAnchor="end" className={s.axis}>0</text>
                <rect x={padL} y={yLvl0} width={plotW} height={lvlH} className={s.frame} />
                {lvlArea && <path d={lvlArea} fill="var(--accent-soft)" />}
                {lvlLine && <path d={lvlLine} fill="none" stroke="var(--accent)" strokeWidth={1.5} />}
                <text x={padL + 6} y={yLvl0 + 12} className={s.axis}>{algo === 'token' ? `tokens now: ${(sim.samples.length ? sim.samples[sim.samples.length - 1].level : capacity).toFixed(1)} of ${capacity}` : `bucket level now: ${(sim.samples.length ? sim.samples[sim.samples.length - 1].level : 0).toFixed(1)} of ${capacity}`}</text>
              </g>
            )}

            {/* time axis */}
            {ticks.map((t) => (
              <g key={t}>
                <line x1={x(t)} x2={x(t)} y1={H - 24} y2={H - 19} className={s.tick} />
                <text x={x(t)} y={H - 6} textAnchor="middle" className={s.axis}>{t / 1000}s</text>
              </g>
            ))}
          </svg>
        </div>
        <ul className={s.legend} aria-label="Legend">
          <li><svg width="12" height="12" aria-hidden><circle cx="6" cy="6" r="3.5" fill="var(--accent-solid)" /></svg> Allowed request</li>
          <li><svg width="12" height="12" aria-hidden><path d="M2,2L10,10M10,2L2,10" stroke="var(--c-danger)" strokeWidth="1.5" /></svg> Rejected (429)</li>
          <li><svg width="22" height="12" aria-hidden><line x1="0" x2="22" y1="6" y2="6" stroke="var(--c-danger)" strokeWidth="1.5" strokeDasharray="5 3" /></svg> Limit</li>
          {(algo === 'fixed' || algo === 'counter') && <li><svg width="12" height="12" aria-hidden><line x1="6" x2="6" y1="0" y2="12" className={s.bound} /></svg> Window boundary</li>}
        </ul>
      </Panel>

      <Panel title="Compare all algorithms on this trace">
        <div className={s.tableWrap}>
          <table className={s.table}>
            <caption className={s.srOnly}>Every algorithm replayed over the same {sim.trace.length} requests</caption>
            <thead>
              <tr><th scope="col">Algorithm</th><th scope="col">Allowed</th><th scope="col">Rejected</th><th scope="col">{`Max in ${windowSec} s`}</th><th scope="col">Memory</th></tr>
            </thead>
            <tbody>
              {compare.map(({ a, r }) => (
                <tr key={a} data-current={a === algo}>
                  <th scope="row">{ALGO_LABEL[a]}{a === algo && <span className={s.cur}> (selected)</span>}</th>
                  <td>{r.allowed}</td>
                  <td>{r.rejected}</td>
                  <td>{r.maxInWindow}{r.maxInWindow > limit ? ` (${(r.maxInWindow / limit).toFixed(1)}x limit)` : ''}</td>
                  <td>{a === 'log' ? `O(n), peak ${r.peakMemory}` : 'O(1)'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className={s.note}>Token and leaky bucket use capacity {capacity} and rate {(limit / windowSec).toFixed(2)}/s; the window algorithms use {limit} per {windowSec} s. Manual requests are included.</p>
      </Panel>
    </LabLayout>
  );
}
