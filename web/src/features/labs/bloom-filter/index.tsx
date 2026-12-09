import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import type { KeyboardEvent } from 'react';
import { Badge, Button, NumberField, Panel, Row, Segmented, Slider, Stat } from '@/components/ui';
import { LabLayout } from '../LabLayout';
import { BloomFilter, COUNTER_MAX, mulberry32, optimalK, sizeFor, theoreticalFpr } from './logic';
import s from './bloom-filter.module.css';

type Mode = 'standard' | 'counting';
interface Probe { positions: number[]; set: boolean[]; kind: 'insert' | 'query' }
interface Measured { fpr: number; fp: number; tested: number; n: number }

const fmtPct = (p: number) => `${(p * 100).toFixed(p === 0 ? 0 : p < 0.0001 ? 5 : p < 0.001 ? 4 : p < 0.01 ? 3 : 2)}%`;
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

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

export default function Lab() {
  const [m, setM] = useState(1024);
  const [k, setK] = useState(5);
  const [mode, setMode] = useState<Mode>('standard');
  const [text, setText] = useState('alice@example.com');
  const [bulk, setBulk] = useState(100);
  const [epoch, setEpoch] = useState(0);
  const [probe, setProbe] = useState<Probe | null>(null);
  const [message, setMessage] = useState('Insert a key, then query it. Query a key you never inserted to look for a false positive.');
  const [measured, setMeasured] = useState<Measured | null>(null);
  const [focusIdx, setFocusIdx] = useState(0);
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const [calcN, setCalcN] = useState(1000);
  const [calcP, setCalcP] = useState(1);
  const [calcNote, setCalcNote] = useState('');
  const [version, bump] = useReducer((x: number) => x + 1, 0);
  const [chartRef, cw] = useWidth();
  const gridRef = useRef<HTMLDivElement>(null);
  const rng = useRef(mulberry32(2024));
  const testRuns = useRef(0);

  const filter = useMemo(
    () => new BloomFilter(m, k, mode === 'counting'),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [m, k, mode, epoch],
  );
  useEffect(() => {
    rng.current = mulberry32(2024 + epoch);
    testRuns.current = 0;
    setProbe(null); setMeasured(null); setHoverIdx(null); setFocusIdx(0);
    setMessage('Filter reset. Insert a key, then query it.');
  }, [filter, epoch]);

  const n = filter.n;
  const theo = theoreticalFpr(m, k, n);
  const kOpt = optimalK(m, n);
  const bitsSet = filter.bitsSet;
  const cellPx = m <= 128 ? 22 : m <= 512 ? 16 : m <= 1024 ? 13 : 10;

  const key = text.trim();
  const insert = () => {
    if (!key) { setMessage('Type a key first.'); return; }
    const isNew = filter.insert(key);
    const q = filter.query(key);
    setProbe({ positions: q.positions, set: q.set, kind: 'insert' });
    setMessage(isNew ? `Inserted "${key}": set ${k} bit${k > 1 ? 's' : ''} (${[...new Set(q.positions)].sort((a, b) => a - b).join(', ')}).` : `"${key}" was already inserted; nothing changed.`);
    bump();
  };
  const query = () => {
    if (!key) { setMessage('Type a key first.'); return; }
    const q = filter.query(key);
    setProbe({ positions: q.positions, set: q.set, kind: 'query' });
    const unset = q.set.filter((x) => !x).length;
    if (!q.present) setMessage(`"${key}": definitely not present. ${unset} of ${k} probed bit${k > 1 ? 's are' : ' is'} 0, so it can never have been inserted.`);
    else if (filter.has(key)) setMessage(`"${key}": possibly present. All ${k} probed bits are set, and it was in fact inserted (true positive).`);
    else setMessage(`"${key}": possibly present. All ${k} probed bits are set, but this key was never inserted: a false positive.`);
    bump();
  };
  const remove = () => {
    if (!key) { setMessage('Type a key first.'); return; }
    if (mode !== 'counting') return;
    const ok = filter.remove(key);
    const q = filter.query(key);
    setProbe({ positions: q.positions, set: q.set, kind: 'query' });
    setMessage(ok ? `Removed "${key}": decremented its ${k} counters.` : `"${key}" is not in the filter's insert list, so it was not removed (removing a key that was never inserted would corrupt other keys).`);
    bump();
  };
  const insertRandom = () => {
    const count = clamp(Math.round(Number.isFinite(bulk) ? bulk : 0), 1, 1000);
    let added = 0;
    for (let guard = 0; added < count && guard < count * 5; guard++) {
      if (filter.insert(`rnd-${Math.floor(rng.current() * 0xffffffff).toString(36)}`)) added++;
    }
    setProbe(null);
    setMessage(`Inserted ${added} random keys. n is now ${filter.n}.`);
    bump();
  };
  const testAbsent = () => {
    testRuns.current++;
    const tested = 1000;
    const fpr = filter.measureFpr(tested, `absent-${testRuns.current}-`);
    setMeasured({ fpr, fp: Math.round(fpr * tested), tested, n: filter.n });
    setMessage(`Tested ${tested} absent keys: ${Math.round(fpr * tested)} reported "possibly present" (${fmtPct(fpr)}); theory predicts ${fmtPct(theo)}.`);
    bump();
  };
  const applyCalc = () => {
    if (!Number.isFinite(calcN) || !Number.isFinite(calcP)) return;
    const r = sizeFor(calcN, calcP / 100);
    const mm = clamp(Math.round(r.m / 32) * 32, 32, 2048), kk = clamp(r.k, 1, 10);
    setM(mm); setK(kk);
    setCalcNote(mm !== r.m || kk !== r.k ? `Applied m=${mm}, k=${kk} (clamped to the lab's ranges; ideal was m=${r.m}, k=${r.k}).` : `Applied m=${mm}, k=${kk}.`);
  };

  // ── bit grid ──
  const onGridKey = useCallback((e: KeyboardEvent<HTMLDivElement>) => {
    const el = gridRef.current;
    if (!el) return;
    let cols = 1;
    const first = el.children[0] as HTMLElement | undefined;
    if (first) { cols = 0; for (const c of Array.from(el.children) as HTMLElement[]) { if (c.offsetTop === first.offsetTop) cols++; else break; } }
    const delta: Record<string, number> = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: cols, ArrowUp: -cols, PageDown: cols * 5, PageUp: -cols * 5 };
    let next = focusIdx;
    if (e.key in delta) next = clamp(focusIdx + delta[e.key], 0, m - 1);
    else if (e.key === 'Home') next = 0;
    else if (e.key === 'End') next = m - 1;
    else return;
    e.preventDefault();
    setFocusIdx(next);
    setHoverIdx(next);
    (el.querySelector(`[data-i="${next}"]`) as HTMLElement | null)?.focus();
  }, [focusIdx, m]);

  const probeMap = useMemo(() => {
    const map = new Map<number, boolean>();
    probe?.positions.forEach((p, i) => map.set(p, probe.set[i]));
    return map;
  }, [probe]);

  const cells = useMemo(() => {
    const out = [];
    for (let i = 0; i < m; i++) {
      const v = filter.cells[i];
      const pr = probeMap.get(i);
      out.push(
        <span key={i} data-i={i} data-on={v > 0} data-probe={pr === undefined ? undefined : pr ? 'set' : 'unset'} className={s.cell} role="img" tabIndex={i === focusIdx ? 0 : -1}
          aria-label={`Bit ${i}: ${mode === 'counting' ? `counter ${v}` : v ? 'set' : 'not set'}${pr === undefined ? '' : pr ? ', probed, set' : ', probed, not set'}`} />,
      );
    }
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filter, version, probeMap, focusIdx, m, mode]);

  const hov = hoverIdx ?? focusIdx;
  const hovVal = filter.cells[hov] ?? 0;

  // ── FPR vs n chart ──
  const padL = 48, padR = 12, padT = 12, plotH = 150, H = padT + plotH + 34;
  const plotW = cw - padL - padR;
  const xMax = Math.max(20, Math.ceil(Math.max(n * 1.5, (m / k) * 1.2) / 10) * 10);
  const FLOOR = 1e-5;
  const cx = (v: number) => padL + (v / xMax) * plotW;
  const cy = (p: number) => padT + (-Math.log10(clamp(p, FLOOR, 1)) / 5) * plotH;
  const curve = useMemo(() => {
    const pts: string[] = [];
    for (let i = 0; i <= 60; i++) { const v = (i / 60) * xMax; pts.push(`${i ? 'L' : 'M'}${cx(v).toFixed(1)},${cy(theoreticalFpr(m, k, v)).toFixed(1)}`); }
    return pts.join(' ');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [m, k, xMax, cw]);
  const yTicks = [1, 0.1, 0.01, 0.001, 0.0001, 0.00001];
  const xTicks = [0, 0.25, 0.5, 0.75, 1].map((f) => Math.round(f * xMax));
  const sz = sizeFor(Number.isFinite(calcN) ? calcN : 1, Number.isFinite(calcP) ? calcP / 100 : 0.01);
  const chartLabel = `False-positive rate versus number of inserted keys for m=${m} bits and k=${k} hashes. At n=${n} the theoretical rate is ${fmtPct(theo)}.`;
  const counting = mode === 'counting';

  return (
    <LabLayout
      controls={
        <div className={s.controls}>
          <div className={s.group}>
            <span className={s.groupLabel}>Filter type (changing size, k or type resets)</span>
            <Segmented<Mode> label="Filter type" value={mode} onChange={setMode} options={[{ value: 'standard', label: 'Standard' }, { value: 'counting', label: 'Counting (4-bit)' }]} />
          </div>
          <Slider label="Bit array size m" display={`${m} bits`} value={m} min={32} max={2048} step={32} onChange={setM} />
          <Slider label="Hash functions k" display={`${k}`} value={k} min={1} max={10} onChange={setK} hint="Probes (h1 + i x h2) mod m, FNV-1a and murmur3 mix." />
          <div className={s.group}>
            <label className={s.groupLabel} htmlFor="bf-key">Key</label>
            <input id="bf-key" className={s.input} value={text} onChange={(e) => setText(e.target.value)} autoComplete="off" spellCheck={false}
              onKeyDown={(e) => { if (e.key === 'Enter') insert(); }} />
            <Row>
              <Button variant="primary" onClick={insert}>Insert</Button>
              <Button onClick={query}>Query</Button>
              <Button onClick={remove} disabled={!counting} aria-describedby="bf-del">Remove</Button>
            </Row>
            <span id="bf-del" className={s.hint}>{counting ? 'Counting filter: Remove decrements the k counters.' : 'Standard filters cannot delete. Switch to Counting to enable Remove.'}</span>
          </div>
          <div className={s.group}>
            <NumberField label="Random keys to insert" value={bulk} onChange={setBulk} min={1} max={1000} step={10} />
            <Button onClick={insertRandom}>{`Insert ${Number.isFinite(bulk) ? clamp(Math.round(bulk), 1, 1000) : '...'} random keys`}</Button>
            <Button onClick={testAbsent}>Test with 1,000 absent keys</Button>
            <Button variant="ghost" onClick={() => setEpoch((e) => e + 1)}>Clear filter</Button>
          </div>
        </div>
      }
      stats={
        <>
          <Stat label="Keys inserted (n)" value={n} sub={counting ? `memory ${m * 4} bits (4x)` : `memory ${m} bits (${(m / 8).toFixed(0)} B)`} accent />
          <Stat label="Fill ratio" value={fmtPct(filter.fillRatio)} sub={`${bitsSet} of ${m} ${counting ? 'counters' : 'bits'} set`} />
          <Stat label="Theoretical FPR" value={fmtPct(theo)} sub="(1 - e^(-kn/m))^k" />
          <Stat label="Measured FPR" value={measured ? fmtPct(measured.fpr) : '-'} sub={measured ? `${measured.fp} of ${measured.tested} absent keys, n=${measured.n}${measured.n !== n ? ' (stale)' : ''}` : 'run the absent-key test'} />
          <Stat label="Optimal k" value={n > 0 ? kOpt : '-'} sub={n > 0 ? `(m/n) ln 2; you use k=${k}` : 'needs n > 0'} />
          <Stat label="Bits per element" value={n > 0 ? (m / n).toFixed(1) : '-'} sub="m / n" />
        </>
      }
      tryThis={[
        'Insert 100 random keys at m=1024, k=5, then run the absent-key test. The measured FPR lands close to the theoretical curve (about 0.9%).',
        'Keep n at 100 and slide k from 1 to 10: the theoretical FPR bottoms out near the optimal k = (m/n) ln 2 and rises again when k is too large, because the array fills faster.',
        'Switch to Counting, insert a key, query it, Remove it and query again: it is gone. In Standard mode there is no Remove, because clearing a bit could erase other keys that share it.',
      ]}
      insight="A Bloom filter answers 'definitely not present' or 'possibly present': never a false negative, a tunable false-positive rate, and about 10 bits per key for 1%. Use it in front of something expensive, such as an LSM-tree SSTable read, a cache or a database lookup, so that most misses never touch the slow path. State the sizing rule (m = -n ln p / (ln 2)^2, k = (m/n) ln 2), that it cannot delete without moving to a counting variant at roughly 4x the memory, and that it must be sized for the expected n because accuracy collapses once the array saturates."
    >
      <Panel title="Bit array" actions={<Badge tone="neutral">{counting ? 'Counting filter' : 'Standard filter'}</Badge>}>
        <p className={s.status} role="status">{message}</p>
        <div
          ref={gridRef} className={s.grid} role="group" style={{ ['--cell' as string]: `${cellPx}px` }}
          aria-label={`Bit array of ${m} ${counting ? 'counters' : 'bits'}. Use arrow keys to move between cells.`}
          onKeyDown={onGridKey}
          onMouseOver={(e) => { const i = (e.target as HTMLElement).dataset.i; if (i !== undefined) setHoverIdx(Number(i)); }}
          onFocus={(e) => { const i = (e.target as HTMLElement).dataset.i; if (i !== undefined) { setHoverIdx(Number(i)); setFocusIdx(Number(i)); } }}
        >{cells}</div>
        <p className={s.readout} aria-hidden>
          Bit <b>{hov}</b>: {counting ? `counter ${hovVal} of ${COUNTER_MAX}` : hovVal ? 'set (1)' : 'not set (0)'}
        </p>
        <ul className={s.legend} aria-label="Legend">
          <li><span className={s.sw} data-on="false" /> Bit not set</li>
          <li><span className={s.sw} data-on="true" /> Bit set</li>
          <li><span className={s.sw} data-on="true" data-probe="set" /> Probed, set</li>
          <li><span className={s.sw} data-on="false" data-probe="unset" /> Probed, not set (x)</li>
        </ul>
        {probe && (
          <p className={s.note}>
            Last {probe.kind === 'insert' ? 'insert' : 'query'} probed positions: {probe.positions.map((p, i) => `${p} (${probe.set[i] ? 'set' : 'not set'})`).join(', ')}
          </p>
        )}
      </Panel>

      <Panel title="False-positive rate versus n (log scale)">
        <div ref={chartRef} className={s.chartBox}>
          <svg width={cw} height={H} viewBox={`0 0 ${cw} ${H}`} role="img" aria-label={chartLabel} className={s.svg}>
            <title>{chartLabel}</title>
            {yTicks.map((p) => (
              <g key={p}>
                <line x1={padL} x2={padL + plotW} y1={cy(p)} y2={cy(p)} className={s.gridLine} />
                <text x={padL - 6} y={cy(p) + 4} textAnchor="end" className={s.axis}>{p >= 0.01 ? `${p * 100}%` : `${+(p * 100).toFixed(3)}%`}</text>
              </g>
            ))}
            {xTicks.map((t) => <text key={t} x={cx(t)} y={H - 16} textAnchor="middle" className={s.axis}>{t}</text>)}
            <text x={padL + plotW / 2} y={H - 2} textAnchor="middle" className={s.axis}>keys inserted (n)</text>
            <rect x={padL} y={padT} width={plotW} height={plotH} className={s.frame} />
            <path d={curve} fill="none" stroke="var(--accent)" strokeWidth={2} />
            {n <= xMax && (
              <g>
                <line x1={cx(n)} x2={cx(n)} y1={padT} y2={padT + plotH} className={s.nLine} />
                <circle cx={cx(n)} cy={cy(theo)} r={5} fill="var(--accent-solid)" stroke="var(--c-surface)" strokeWidth={2} />
                <text x={cx(n) + (cx(n) > padL + plotW * 0.7 ? -8 : 8)} y={cy(theo) - 8} textAnchor={cx(n) > padL + plotW * 0.7 ? 'end' : 'start'} className={s.axisStrong}>n={n}: {fmtPct(theo)}</text>
              </g>
            )}
            {measured && measured.fpr > 0 && measured.n <= xMax && (
              <path transform={`translate(${cx(measured.n)},${cy(measured.fpr)})`} d="M0,-6L6,0L0,6L-6,0Z" fill="var(--c-surface)" stroke="var(--c-text)" strokeWidth={1.75} />
            )}
          </svg>
        </div>
        <ul className={s.legend} aria-label="Legend">
          <li><svg width="24" height="10" aria-hidden><line x1="0" x2="24" y1="5" y2="5" stroke="var(--accent)" strokeWidth="2" /></svg> Theoretical curve for m={m}, k={k}</li>
          <li><svg width="12" height="12" aria-hidden><circle cx="6" cy="6" r="4" fill="var(--accent-solid)" /></svg> Current n</li>
          <li><svg width="14" height="14" aria-hidden><path d="M7,1L13,7L7,13L1,7Z" fill="var(--c-surface)" stroke="var(--c-text)" strokeWidth="1.5" /></svg> Last measured FPR</li>
        </ul>
      </Panel>

      <Panel title="Sizing calculator">
        <div className={s.calc}>
          <NumberField label="Expected keys n" value={calcN} onChange={setCalcN} min={1} step={100} />
          <NumberField label="Target false-positive rate" suffix="%" value={calcP} onChange={setCalcP} min={0.0001} max={50} step={0.1} />
        </div>
        <dl className={s.result}>
          <div><dt>Bits required m</dt><dd>{sz.m.toLocaleString()}</dd></div>
          <div><dt>Hash functions k</dt><dd>{sz.k}</dd></div>
          <div><dt>Bits per element</dt><dd>{sz.bitsPerElement.toFixed(2)}</dd></div>
          <div><dt>Memory</dt><dd>{sz.m >= 8e6 ? `${(sz.m / 8e6).toFixed(2)} MB` : `${Math.ceil(sz.m / 8).toLocaleString()} B`}</dd></div>
        </dl>
        <Row>
          <Button onClick={applyCalc}>Apply to this filter</Button>
          <span className={s.hint} role="status">{calcNote}</span>
        </Row>
      </Panel>

      <Panel title="Caveat: you cannot delete">
        <p className={s.note0}>
          In a standard Bloom filter several keys can share a bit, so clearing a key's bits could make other keys read as "definitely not present", a false negative. The filter therefore only grows, and its false-positive rate only rises. A counting Bloom filter replaces each bit with a 4-bit counter: insert increments, remove decrements, so deletion works at 4x the memory, and counters that saturate at {COUNTER_MAX} are never decremented.
        </p>
      </Panel>
    </LabLayout>
  );
}
