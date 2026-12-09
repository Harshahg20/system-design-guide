import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import { Badge, Button, Panel, Row, Segmented, Slider, Stat } from '@/components/ui';
import { LabLayout } from '../LabLayout';
import { BreakerSim, MAX_RETRIES, TICK_MS, TIMEOUT_MS, p95 } from './logic';
import type { BreakerState, Outcome } from './logic';
import s from './circuit-breaker.module.css';

const SEED = 7;
const MAX_SIM_MS = 300_000;
const SPEEDS = ['1', '2', '5'] as const;
type Speed = (typeof SPEEDS)[number];
type OnOff = 'off' | 'on';

const STATE_LABEL: Record<BreakerState, string> = { closed: 'Closed', open: 'Open', 'half-open': 'Half-Open' };
const KIND: Record<Outcome, string> = {
  success: 'Success', failure: 'Failure', fastfail: 'Fast-fail (short-circuited)', 'probe-success': 'Probe succeeded', 'probe-fail': 'Probe failed',
};
const KIND_ORDER: Outcome[] = ['success', 'failure', 'fastfail', 'probe-success', 'probe-fail'];

function useWidth() {
  const ref = useRef<HTMLDivElement>(null);
  const [w, setW] = useState(560);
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

/** Marker shape per outcome: shape + fill style, never colour alone. */
function Glyph({ kind, size = 14 }: { kind: Outcome; size?: number }) {
  const c = size / 2;
  switch (kind) {
    case 'success': return <svg width={size} height={size} aria-hidden><circle cx={c} cy={c} r={c - 2.5} fill="var(--accent-solid)" /></svg>;
    case 'failure': return <svg width={size} height={size} aria-hidden><path d={`M3,3L${size - 3},${size - 3}M${size - 3},3L3,${size - 3}`} stroke="var(--c-danger)" strokeWidth={1.75} /></svg>;
    case 'fastfail': return <svg width={size} height={size} aria-hidden><rect x={2.5} y={2.5} width={size - 5} height={size - 5} fill="var(--c-warn-soft)" stroke="var(--c-warn)" strokeWidth={1.5} /><line x1={4.5} x2={size - 4.5} y1={c} y2={c} stroke="var(--c-warn)" strokeWidth={1.5} /></svg>;
    case 'probe-success': return <svg width={size} height={size} aria-hidden><path d={`M${c},1.5L${size - 1.5},${c}L${c},${size - 1.5}L1.5,${c}Z`} fill="var(--accent-solid)" /></svg>;
    case 'probe-fail': return <svg width={size} height={size} aria-hidden><path d={`M${c},1.5L${size - 1.5},${c}L${c},${size - 1.5}L1.5,${c}Z`} fill="none" stroke="var(--c-danger)" strokeWidth={1.5} /></svg>;
  }
}

function StateIcon({ state, x, y }: { state: BreakerState; x: number; y: number }) {
  return (
    <g transform={`translate(${x},${y})`} aria-hidden fill="none" stroke="currentColor" strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round">
      {state === 'closed' && <><circle cx={8} cy={8} r={7} /><path d="M4.5 8.2L7 10.6L11.5 5.6" /></>}
      {state === 'open' && <><circle cx={8} cy={8} r={7} /><path d="M5.2 5.2L10.8 10.8M10.8 5.2L5.2 10.8" /></>}
      {state === 'half-open' && <><circle cx={8} cy={8} r={7} /><path d="M8 1V15" /><path d="M8 1A7 7 0 0 0 8 15Z" fill="currentColor" stroke="none" /></>}
    </g>
  );
}

export default function Lab() {
  const [failurePct, setFailurePct] = useState(20);
  const [latencyMs, setLatencyMs] = useState(120);
  const [rate, setRate] = useState(10);
  const [retryStorm, setRetryStorm] = useState<OnOff>('off');
  const [thresholdPct, setThresholdPct] = useState(50);
  const [windowSize, setWindowSize] = useState(20);
  const [minCalls, setMinCalls] = useState(10);
  const [waitSec, setWaitSec] = useState(5);
  const [probeCount, setProbeCount] = useState(3);
  const [animate, setAnimate] = useState<OnOff>('on');
  const [speed, setSpeed] = useState<Speed>('1');
  const [epoch, setEpoch] = useState(0);
  const [running, setRunning] = useState(() => !window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  const [, bump] = useReducer((x: number) => x + 1, 0);
  const [diagRef, dw] = useWidth();
  const [loadRef, lw] = useWidth();

  const effMin = Math.min(minCalls, windowSize);
  const dep = useMemo(() => ({ failurePct, latencyMs, retryStorm: retryStorm === 'on', rate }), [failurePct, latencyMs, retryStorm, rate]);
  const sim = useMemo(
    () => new BreakerSim(dep, { thresholdPct, minCalls: effMin, windowSize, waitMs: waitSec * 1000, probeCount }, SEED),
    // dependency settings are applied live below; breaker settings restart the run
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [thresholdPct, effMin, windowSize, waitSec, probeCount, epoch],
  );
  useEffect(() => { sim.dep = dep; }, [sim, dep]);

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

  const b = sim.breaker;
  const st = sim.stats;
  const outageLeft = Math.max(0, sim.outageUntil - sim.now);
  const pWith = p95(sim.latWith), pWithout = p95(sim.latWithout);
  const pctOk = (n: number) => (st.requests ? `${((n / st.requests) * 100).toFixed(1)}%` : '-');
  const amp = (h: number) => (st.requests ? `${(h / st.requests).toFixed(2)}x` : '-');
  const saved = st.depHitsWithout - st.depHitsWith;

  const recent = sim.log.slice(-60);
  const counts = KIND_ORDER.map((k) => `${recent.filter((e) => e.kind === k).length} ${KIND[k].toLowerCase()}`).join(', ');

  // ── state diagram geometry ──
  const nodeW = dw < 420 ? 96 : 124, nodeH = 58, dh = 236;
  const C = { x: Math.max(nodeW / 2 + 4, dw * 0.2), y: 56 };
  const O = { x: Math.min(dw - nodeW / 2 - 4, dw * 0.8), y: 56 };
  const H = { x: dw / 2, y: 180 };
  const node = (state: BreakerState, p: { x: number; y: number }, sub: string) => {
    const cur = b.state === state;
    return (
      <g key={state} className={animate === 'on' && cur ? s.pop : undefined} aria-hidden>
        <rect x={p.x - nodeW / 2} y={p.y - nodeH / 2} width={nodeW} height={nodeH} rx={10}
          fill={cur ? 'var(--accent-soft)' : 'var(--c-surface)'} stroke={cur ? 'var(--accent)' : 'var(--c-border-strong)'} strokeWidth={cur ? 3 : 1} />
        <g color={cur ? 'var(--accent)' : 'var(--c-muted)'}><StateIcon state={state} x={p.x - nodeW / 2 + 10} y={p.y - 19} /></g>
        <text x={p.x - nodeW / 2 + 32} y={p.y - 6} className={cur ? s.nodeNameCur : s.nodeName}>{STATE_LABEL[state]}</text>
        <text x={p.x - nodeW / 2 + 10} y={p.y + 15} className={s.nodeSub}>{cur ? sub : 'inactive'}</text>
        {cur && <text x={p.x} y={p.y - nodeH / 2 - 6} textAnchor="middle" className={s.nodeTag}>CURRENT</text>}
      </g>
    );
  };
  const subOf: Record<BreakerState, string> = {
    closed: `fail rate ${b.failureRate().toFixed(0)}%`,
    open: `retry in ${Math.max(0, (b.openedAt + waitSec * 1000 - sim.now) / 1000).toFixed(1)}s`,
    'half-open': `probing ${probeCount}`,
  };
  const label = (n: string, x: number, y: number) => (
    <g aria-hidden><circle cx={x} cy={y} r={9} fill="var(--c-surface)" stroke="var(--c-border-strong)" /><text x={x} y={y + 4} textAnchor="middle" className={s.edgeNum}>{n}</text></g>
  );
  const diagramLabel = `Circuit breaker state machine. Current state: ${STATE_LABEL[b.state]}. Closed opens when the failure rate reaches ${thresholdPct} percent; open moves to half-open after ${waitSec} seconds; half-open closes after ${probeCount} successful probes or re-opens on any failed probe.`;

  // ── dependency load chart (hits per second, last 30 s) ──
  const perSec = useMemo(() => {
    const out: Array<{ t: number; w: number; wo: number }> = [];
    for (let i = sim.load.length - 1, acc = { w: 0, wo: 0, n: 0 }; i >= 0 && out.length < 30; i--) {
      acc.w += sim.load[i].with; acc.wo += sim.load[i].without; acc.n++;
      if (acc.n === 10) { out.unshift({ t: sim.load[i].t, w: acc.w, wo: acc.wo }); acc = { w: 0, wo: 0, n: 0 }; }
    }
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sim, sim.load.length]);
  const lpL = 36, lpR = 8, lpH = 110;
  const lMax = Math.max(10, ...perSec.map((p) => Math.max(p.w, p.wo)));
  const lx = (i: number) => lpL + (perSec.length > 1 ? (i / (perSec.length - 1)) * (lw - lpL - lpR) : 0);
  const ly = (v: number) => 8 + (lpH - 16) - (v / lMax) * (lpH - 16);
  const line = (k: 'w' | 'wo') => perSec.map((p, i) => `${i ? 'L' : 'M'}${lx(i).toFixed(1)},${ly(p[k]).toFixed(1)}`).join(' ');
  const loadLabel = `Dependency calls per second over the last ${perSec.length} seconds. Peak without breaker ${Math.max(0, ...perSec.map((p) => p.wo))}, with breaker ${Math.max(0, ...perSec.map((p) => p.w))}.`;

  const recentT = b.transitions.slice(-5).reverse();

  return (
    <LabLayout
      controls={
        <div className={s.controls}>
          <div className={s.group}>
            <span className={s.groupLabel}>Dependency</span>
            <Slider label="Failure rate" display={`${failurePct}%`} value={failurePct} min={0} max={100} onChange={setFailurePct} />
            <Slider label="Latency" display={`${latencyMs} ms`} value={latencyMs} min={10} max={600} step={10} onChange={setLatencyMs} hint={`A downed dependency times out after ${TIMEOUT_MS} ms.`} />
            <Button onClick={() => { sim.startOutage(10_000); bump(); }} aria-describedby="cb-outage">Dependency down for next 10 s</Button>
            <span id="cb-outage" className={s.hint}>{outageLeft > 0 ? `Outage active: ${(outageLeft / 1000).toFixed(1)} s left` : 'No outage active'}</span>
          </div>
          <div className={s.group}>
            <span className={s.groupLabel}>Client</span>
            <Slider label="Request rate" display={`${rate} req/s`} value={rate} min={1} max={50} onChange={setRate} />
            <span className={s.groupLabel}>Retry storm</span>
            <Segmented<OnOff> label="Retry storm" value={retryStorm} onChange={setRetryStorm} options={[{ value: 'off', label: 'Off' }, { value: 'on', label: `On: ${MAX_RETRIES} immediate retries` }]} />
          </div>
          <div className={s.group}>
            <span className={s.groupLabel}>Breaker (changing restarts the run)</span>
            <Slider label="Failure-rate threshold" display={`${thresholdPct}%`} value={thresholdPct} min={5} max={100} step={5} onChange={setThresholdPct} />
            <Slider label="Sliding window size" display={`${windowSize} calls`} value={windowSize} min={5} max={100} onChange={setWindowSize} />
            <Slider label="Minimum calls" display={`${effMin} calls`} value={effMin} min={1} max={windowSize} onChange={setMinCalls} hint="No evaluation until the window holds this many calls." />
            <Slider label="Open-state wait" display={`${waitSec} s`} value={waitSec} min={1} max={30} onChange={setWaitSec} />
            <Slider label="Half-open probe calls" display={`${probeCount}`} value={probeCount} min={1} max={10} onChange={setProbeCount} />
          </div>
          <div className={s.group}>
            <span className={s.groupLabel}>Simulation</span>
            <Row>
              <Button variant="primary" onClick={() => setRunning((r) => !r)} aria-pressed={running}>{running ? 'Pause' : 'Run'}</Button>
              <Button onClick={advance} disabled={running}>Step 100 ms</Button>
              <Button variant="ghost" onClick={() => setEpoch((e) => e + 1)}>Reset</Button>
            </Row>
            <Segmented<Speed> label="Speed" value={speed} onChange={setSpeed} options={SPEEDS.map((v) => ({ value: v, label: `${v}x` }))} />
            <span className={s.groupLabel}>Animate state changes</span>
            <Segmented<OnOff> label="Animate state changes" value={animate} onChange={setAnimate} options={[{ value: 'on', label: 'On' }, { value: 'off', label: 'Off' }]} />
          </div>
        </div>
      }
      stats={
        <>
          <Stat label="Success rate" value={pctOk(st.succeeded)} sub={`without breaker: ${pctOk(st.succeededWithout)}`} accent />
          <Stat label="Failed requests" value={st.failed} sub="reached the dependency and failed" />
          <Stat label="Fast-failed calls" value={st.fastFailed} sub="rejected in about 1 ms" />
          <Stat label="Calls saved" value={saved} sub={`dependency hits ${st.depHitsWith} vs ${st.depHitsWithout}`} />
          <Stat label="p95 latency" value={`${pWith} ms`} sub={`without breaker: ${pWithout} ms`} />
          <Stat label="Load amplification" value={amp(st.depHitsWith)} sub={`without breaker: ${amp(st.depHitsWithout)}`} />
        </>
      }
      tryThis={[
        `Press "Dependency down for next 10 s" with Retry storm Off: watch Closed turn Open, the log fill with fast-fail squares, and p95 stay near 1 ms with the breaker versus ${TIMEOUT_MS} ms without.`,
        'Turn Retry storm On and trigger the outage: without a breaker the dependency sees up to 4x the client rate; with it, load collapses to a handful of probes. Compare Load amplification.',
        'Raise the failure rate to 100%, pause, then Step through the cooldown: the breaker goes Half-Open, the first failed probe re-opens it, and it only closes once all probes succeed after you lower the rate.',
      ]}
      insight="A circuit breaker does two jobs: it fails fast so callers stop burning threads and latency budget on a dependency that is down, and it gives that dependency room to recover by cutting off traffic, especially retries, which can multiply load several times over. Say how it decides (failure-rate threshold over a sliding window with a minimum call count), how it recovers (cooldown, then a few half-open probes), and pair it with timeouts, bounded retries with jittered backoff, and a fallback so the fast failure still returns something useful."
    >
      <Panel title="State machine" actions={<Badge tone="neutral">{(sim.now / 1000).toFixed(1)} s simulated</Badge>}>
        <p className={s.srOnly} aria-live="polite">Circuit breaker is {STATE_LABEL[b.state]}</p>
        <div ref={diagRef} className={s.chartBox}>
          <svg width={dw} height={dh} viewBox={`0 0 ${dw} ${dh}`} role="img" aria-label={diagramLabel} className={s.svg}>
            <title>{diagramLabel}</title>
            <defs>
              <marker id="cb-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
                <path d="M0,0L10,5L0,10Z" fill="var(--c-muted)" />
              </marker>
            </defs>
            <g fill="none" stroke="var(--c-muted)" strokeWidth={1.5} markerEnd="url(#cb-arrow)" aria-hidden>
              <path d={`M${C.x + nodeW / 2},${C.y} L${O.x - nodeW / 2 - 2},${O.y}`} />
              <path d={`M${O.x - 18},${O.y + nodeH / 2} Q${O.x - 18},${H.y - 10} ${H.x + nodeW / 2 + 2},${H.y - 12}`} />
              <path d={`M${H.x - nodeW / 2 - 2},${H.y - 12} Q${C.x + 18},${H.y - 10} ${C.x + 18},${C.y + nodeH / 2 + 2}`} />
              <path d={`M${H.x + nodeW / 2 + 2},${H.y + 12} Q${O.x + 18},${H.y + 14} ${O.x + 18},${O.y + nodeH / 2 + 2}`} />
            </g>
            {label('1', (C.x + O.x) / 2, C.y - 12)}
            {label('2', O.x - 18, (O.y + H.y) / 2 + 8)}
            {label('3', C.x + 18, (C.y + H.y) / 2 + 8)}
            {label('4', O.x + 18, (O.y + H.y) / 2 + 24)}
            {node('closed', C, subOf.closed)}
            {node('open', O, subOf.open)}
            {node('half-open', H, subOf['half-open'])}
          </svg>
        </div>
        <ol className={s.edges}>
          <li><b>1</b> Closed to Open: failure rate at least {thresholdPct}% once the window holds {effMin}+ calls (window of {windowSize}).</li>
          <li><b>2</b> Open to Half-Open: after {waitSec} s of fast-failing every call.</li>
          <li><b>3</b> Half-Open to Closed: all {probeCount} probe calls succeed.</li>
          <li><b>4</b> Half-Open to Open: any probe fails.</li>
        </ol>
        {recentT.length > 0 && (
          <p className={s.note}>Recent transitions: {recentT.map((t) => `${(t.t / 1000).toFixed(1)} s ${STATE_LABEL[t.from]} to ${STATE_LABEL[t.to]}`).join('; ')}</p>
        )}
      </Panel>

      <Panel title="Request log (latest 60, newest on the right)">
        <div role="img" aria-label={`Latest ${recent.length} requests: ${counts}`} className={s.strip}>
          {recent.length === 0 && <span className={s.hint}>No requests yet. Press Run or Step.</span>}
          {recent.map((e, i) => <span key={`${e.t}-${i}`} className={s.cell} title={`${(e.t / 1000).toFixed(1)} s: ${KIND[e.kind]}, ${e.latency} ms`}><Glyph kind={e.kind} /></span>)}
        </div>
        <ul className={s.legend} aria-label="Legend">
          {KIND_ORDER.map((k) => <li key={k}><Glyph kind={k} size={14} /> {KIND[k]}</li>)}
        </ul>
      </Panel>

      <Panel title="Dependency load: calls per second">
        <div ref={loadRef} className={s.chartBox}>
          <svg width={lw} height={lpH + 22} viewBox={`0 0 ${lw} ${lpH + 22}`} role="img" aria-label={loadLabel} className={s.svg}>
            <title>{loadLabel}</title>
            <rect x={lpL} y={8} width={lw - lpL - lpR} height={lpH - 16} className={s.frame} />
            <text x={lpL - 6} y={14} textAnchor="end" className={s.axis}>{lMax}</text>
            <text x={lpL - 6} y={lpH - 4} textAnchor="end" className={s.axis}>0</text>
            {perSec.length > 1 && <path d={line('wo')} fill="none" stroke="var(--c-danger)" strokeWidth={2} strokeDasharray="6 3" />}
            {perSec.length > 1 && <path d={line('w')} fill="none" stroke="var(--accent)" strokeWidth={2} />}
            <text x={lpL} y={lpH + 16} className={s.axis}>last {perSec.length} s</text>
          </svg>
        </div>
        <ul className={s.legend} aria-label="Legend">
          <li><svg width="24" height="10" aria-hidden><line x1="0" x2="24" y1="5" y2="5" stroke="var(--accent)" strokeWidth="2" /></svg> With breaker</li>
          <li><svg width="24" height="10" aria-hidden><line x1="0" x2="24" y1="5" y2="5" stroke="var(--c-danger)" strokeWidth="2" strokeDasharray="6 3" /></svg> Without breaker (dashed)</li>
        </ul>
      </Panel>
    </LabLayout>
  );
}
