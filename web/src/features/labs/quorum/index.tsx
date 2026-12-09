import { useRef, useState } from 'react';
import { Badge, Button, Panel, Row, Slider, Stat } from '@/components/ui';
import { LabLayout } from '../LabLayout';
import { canRead, canWrite, doRead, doWrite, makeRng, overlaps, PRESETS, upIndices } from './logic';
import type { Outcome } from './logic';
import s from './quorum.module.css';

interface Entry { kind: 'write' | 'read'; out: Outcome }

export default function Lab() {
  const [n, setN] = useState(5);
  const [r, setR] = useState(3);
  const [w, setW] = useState(3);
  const [versions, setVersions] = useState<number[]>(() => Array(5).fill(1));
  const [up, setUp] = useState<boolean[]>(() => Array(5).fill(true));
  const [seed, setSeed] = useState(1);
  const [log, setLog] = useState<Entry[]>([]);
  const [last, setLast] = useState<Entry | null>(null);
  const rng = useRef(makeRng(1));

  const reset = (nn: number, sd: number) => {
    rng.current = makeRng(sd);
    setVersions(Array(nn).fill(1)); setUp(Array(nn).fill(true)); setLog([]); setLast(null);
  };
  const changeN = (nn: number) => { setN(nn); setR((x) => Math.min(x, nn)); setW((x) => Math.min(x, nn)); reset(nn, seed); };
  const reroll = () => { const sd = (seed * 7919 + 13) % 100000; setSeed(sd); reset(n, sd); };
  const push = (e: Entry) => { setLast(e); setLog((l) => [e, ...l].slice(0, 6)); };

  const write = () => {
    const res = doWrite(versions, up, w, rng.current);
    setVersions(res.versions); push({ kind: 'write', out: res.out });
  };
  const read = () => push({ kind: 'read', out: doRead(versions, up, r, rng.current) });
  const toggle = (i: number) => setUp((u) => u.map((x, k) => (k === i ? !x : x)));

  const ov = overlaps(n, r, w);
  const cw = canWrite(up, w), cr = canRead(up, r);
  const nUp = upIndices(up).length;
  const latest = Math.max(...versions);
  const contacted = new Set(last?.out.contacted ?? []);

  const controls = (
    <div className={s.controls}>
      <Slider label="Replicas (N)" value={n} min={3} max={9} onChange={changeN} />
      <Slider label="Read quorum (R)" value={r} min={1} max={n} onChange={setR} />
      <Slider label="Write quorum (W)" value={w} min={1} max={n} onChange={setW} />
      <div className={s.presets} role="group" aria-label="Quorum presets">
        {PRESETS(n).map((p) => <Button key={p.id} size="sm" variant={p.r === r && p.w === w ? 'primary' : 'default'} aria-pressed={p.r === r && p.w === w} onClick={() => { setR(p.r); setW(p.w); }}>{p.label}</Button>)}
      </div>
      <div className={s.sep} />
      <Row>
        <Button variant="primary" onClick={write}>Write value</Button>
        <Button onClick={read}>Read</Button>
      </Row>
      <Row>
        <Button size="sm" variant="ghost" onClick={reroll}>Re-roll (seed {seed})</Button>
        <Button size="sm" variant="ghost" onClick={() => reset(n, seed)}>Reset</Button>
      </Row>
    </div>
  );

  const stats = (
    <>
      <Stat label="Overlap" value={ov ? 'Guaranteed' : 'Not guaranteed'} accent={ov} sub={`R + W = ${r + w} ${ov ? '>' : '≤'} N = ${n}`} />
      <Stat label="Write availability" value={cw ? 'Available' : 'Unavailable'} sub={`${nUp} up, need W = ${w}`} />
      <Stat label="Read availability" value={cr ? 'Available' : 'Unavailable'} sub={`${nUp} up, need R = ${r}`} />
    </>
  );

  return (
    <LabLayout
      controls={controls}
      stats={stats}
      tryThis={[
        'Set R=1, W=1 on N=5, write once, then read a few times. Re-roll until you catch a STALE result.',
        'Click "Majority" and read after every write: R + W > N, so no read is ever stale. Then take 3 of 5 replicas down and see which operations still work.',
        'Choose R=1, W=N: reads are cheap and fresh, but one down replica makes writes unavailable.',
      ]}
      insight="If R + W > N, every read quorum shares at least one replica with the latest write quorum, so the highest version seen is the latest. You pay for that guarantee in availability: with majority quorums you tolerate floor((N-1)/2) failures; with W=N a single outage blocks writes. Tune R and W to the workload's read/write ratio, and remember that overlap alone does not give linearizability without handling concurrent writes and sloppy quorums."
    >
      <Panel title="Quorum rule" actions={<Badge tone={ov ? 'accent' : 'neutral'} dot>{ov ? 'Strong overlap' : 'Stale possible'}</Badge>}>
        <p className={s.banner} role="status">
          <strong>{ov ? 'R + W > N' : 'R + W ≤ N'}</strong>
          {ov ? ' → reads always overlap the latest write.' : ' → stale reads possible.'}
          {' '}Writes {cw ? 'can' : 'cannot'} reach W = {w}; reads {cr ? 'can' : 'cannot'} reach R = {r} with {nUp} of {n} replicas up.
        </p>
      </Panel>

      <Panel title={`Replicas (latest version v${latest})`}>
        <ul className={s.nodes}>
          {versions.map((v, i) => {
            const isUp = up[i];
            const isStale = v < latest;
            const hit = contacted.has(i);
            return (
              <li key={i} className={`${s.node} ${!isUp ? s.down : ''} ${hit ? s.hit : ''}`}>
                <div className={s.nHead}><span className={s.nName}>Replica {i + 1}</span><span className={s.state}>{isUp ? 'Up' : 'Down'}</span></div>
                <div className={s.ver}>v{v}</div>
                <div className={s.tags}>
                  {isStale && <span className={s.tag}>Behind</span>}
                  {hit && <span className={s.tagHit}>{last?.kind === 'write' ? 'Written' : 'Read'}</span>}
                </div>
                <Button size="sm" aria-pressed={!isUp} onClick={() => toggle(i)} aria-label={`${isUp ? 'Take down' : 'Bring up'} replica ${i + 1}`}>{isUp ? 'Take down' : 'Bring up'}</Button>
              </li>
            );
          })}
        </ul>
      </Panel>

      <Panel title="Last operations">
        {last && (
          <p className={`${s.result} ${last.out.stale || !last.out.ok ? s.bad : ''}`} role="status">
            <strong>{last.out.stale ? 'STALE · ' : !last.out.ok ? 'FAILED · ' : 'OK · '}</strong>
            {last.kind === 'write' ? 'Write' : 'Read'}: {last.out.msg}
            {last.out.ok && <> Contacted replica{last.out.contacted.length > 1 ? 's' : ''} {last.out.contacted.map((c) => c + 1).join(', ')}.</>}
          </p>
        )}
        {log.length === 0 ? <p className={s.empty}>No operations yet. Use Write value and Read.</p> : (
          <ol className={s.log}>
            {log.map((e, i) => (
              <li key={i}><span className={s.kind}>{e.kind === 'write' ? 'WRITE' : 'READ'}</span> {e.out.msg}</li>
            ))}
          </ol>
        )}
      </Panel>
    </LabLayout>
  );
}
