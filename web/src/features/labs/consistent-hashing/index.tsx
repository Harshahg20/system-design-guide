import { useMemo, useState } from 'react';
import { Button, Panel, Row, Slider, Stat } from '@/components/ui';
import { LabLayout } from '../LabLayout';
import {
  assignModulo,
  assignRing,
  buildRing,
  countMoved,
  countsPerNode,
  keyHashes,
  replicaPoints,
  RING_SIZE,
  stddev,
} from './logic';
import s from './consistent-hashing.module.css';

const CX = 200;
const CY = 200;
const R = 150;
const MAX_NODES = 12;
const INITIAL = [1, 2, 3, 4];

interface Change {
  kind: 'added' | 'removed';
  label: string;
  moved: number;
  naive: number;
  k: number;
}

const ang = (pos: number) => (pos / RING_SIZE) * Math.PI * 2 - Math.PI / 2;
const pt = (pos: number, r: number) => {
  const a = ang(pos);
  return { x: CX + r * Math.cos(a), y: CY + r * Math.sin(a) };
};
const light = (i: number) => 30 + (i % 4) * 20;

function Shape({ i, x, y, size, filled = true }: { i: number; x: number; y: number; size: number; filled?: boolean }) {
  const f = filled ? `color-mix(in srgb, var(--accent) ${light(i) + 30}%, var(--c-surface))` : 'var(--c-surface)';
  const common = { fill: f, stroke: 'var(--accent)', strokeWidth: 1 };
  switch (i % 5) {
    case 0:
      return <circle cx={x} cy={y} r={size} {...common} />;
    case 1:
      return <rect x={x - size} y={y - size} width={size * 2} height={size * 2} {...common} />;
    case 2:
      return <polygon points={`${x},${y - size * 1.2} ${x + size * 1.1},${y + size} ${x - size * 1.1},${y + size}`} {...common} />;
    case 3:
      return <polygon points={`${x},${y - size * 1.3} ${x + size * 1.3},${y} ${x},${y + size * 1.3} ${x - size * 1.3},${y}`} {...common} />;
    default:
      return <polygon points={`${x - size},${y - size * 0.6} ${x},${y - size * 1.1} ${x + size},${y - size * 0.6} ${x + size},${y + size * 0.6} ${x},${y + size * 1.1} ${x - size},${y + size * 0.6}`} {...common} />;
  }
}

export default function Lab() {
  const [nodes, setNodes] = useState<number[]>(INITIAL);
  const [nextId, setNextId] = useState(5);
  const [selected, setSelected] = useState<number>(1);
  const [vnodes, setVnodes] = useState(1);
  const [k, setK] = useState(1000);
  const [repl, setRepl] = useState(2);
  const [probe, setProbe] = useState(40);
  const [change, setChange] = useState<Change | null>(null);

  const hashes = useMemo(() => keyHashes(k), [k]);
  const ring = useMemo(() => buildRing(nodes, vnodes), [nodes, vnodes]);
  const owners = useMemo(() => assignRing(hashes, ring), [hashes, ring]);
  const counts = useMemo(() => countsPerNode(owners, nodes), [owners, nodes]);
  const sd = stddev(counts);
  const mean = k / nodes.length;
  const maxCount = Math.max(1, ...counts);

  const probePos = (probe / 360) * RING_SIZE;
  const reps = useMemo(() => replicaPoints(ring, probePos, repl, nodes.length), [ring, probePos, repl, nodes.length]);
  const label = (n: number) => `N${n}`;
  const idxOf = (n: number) => nodes.indexOf(n);

  const apply = (next: number[], kind: Change['kind'], who: number) => {
    const before = assignRing(hashes, ring);
    const after = assignRing(hashes, buildRing(next, vnodes));
    const nb = assignModulo(hashes, nodes);
    const na = assignModulo(hashes, next);
    setChange({ kind, label: label(who), moved: countMoved(before, after), naive: countMoved(nb, na), k });
    setNodes(next);
  };

  const add = () => {
    if (nodes.length >= MAX_NODES) return;
    const id = nextId;
    setNextId(id + 1);
    setSelected(id);
    apply([...nodes, id], 'added', id);
  };
  const remove = () => {
    if (nodes.length <= 1 || !nodes.includes(selected)) return;
    const next = nodes.filter((n) => n !== selected);
    apply(next, 'removed', selected);
    setSelected(next[0]);
  };
  const reset = () => {
    setNodes(INITIAL);
    setNextId(5);
    setSelected(1);
    setChange(null);
  };

  // tick paths grouped by node
  const tickPaths = useMemo(() => {
    const byNode = new Map<number, string[]>();
    const lanes = new Map<number, number>();
    nodes.forEach((n, i) => lanes.set(n, i));
    hashes.forEach((h, i) => {
      const o = owners[i];
      const lane = (lanes.get(o) ?? 0) % 3;
      const a = pt(h, R + 4);
      const b = pt(h, R + 8 + lane * 4);
      const arr = byNode.get(o) ?? [];
      arr.push(`M${a.x.toFixed(1)} ${a.y.toFixed(1)}L${b.x.toFixed(1)} ${b.y.toFixed(1)}`);
      byNode.set(o, arr);
    });
    return byNode;
  }, [hashes, owners, nodes]);

  const showShapes = ring.length <= 150;
  const pct = (x: number) => (change ? (x / change.k) * 100 : 0);
  const ideal = change ? 100 / (change.kind === 'added' ? nodes.length : nodes.length + 1) : 0;

  return (
    <LabLayout
      controls={
        <div className={s.controls}>
          <Slider label="Virtual nodes per node" value={vnodes} min={1} max={200} onChange={setVnodes} />
          <Slider label="Sample keys (K)" value={k} min={100} max={5000} step={100} onChange={setK} />
          <Slider label="Replication factor" value={repl} min={1} max={3} onChange={setRepl} />
          <Slider label="Probe key position" display={`${probe} deg`} value={probe} min={0} max={359} onChange={setProbe} hint="Shows where replicas of a key are placed" />
          <fieldset className={s.fieldset}>
            <legend className={s.legend}>Nodes (select one to remove)</legend>
            <div className={s.nodeList}>
              {nodes.map((n, i) => (
                <button key={n} type="button" className={s.nodeBtn} aria-pressed={n === selected} onClick={() => setSelected(n)}>
                  <svg width="16" height="16" viewBox="-8 -8 16 16" aria-hidden="true" focusable="false">
                    <Shape i={i} x={0} y={0} size={5} />
                  </svg>
                  <span>{label(n)}</span>
                </button>
              ))}
            </div>
          </fieldset>
          <Row>
            <Button variant="primary" onClick={add} disabled={nodes.length >= MAX_NODES}>
              Add node
            </Button>
            <Button onClick={remove} disabled={nodes.length <= 1}>
              Remove {label(selected)}
            </Button>
            <Button onClick={reset}>Reset</Button>
          </Row>
        </div>
      }
      stats={
        <>
          <Stat label="Physical nodes" value={nodes.length} sub={`${ring.length} ring points`} />
          <Stat
            label="Keys moved (ring)"
            value={change ? `${change.moved} of ${change.k}` : 'n/a'}
            sub={change ? `${pct(change.moved).toFixed(1)}% after ${change.label} ${change.kind}` : 'Add or remove a node'}
            accent
          />
          <Stat label="Keys moved (hash % N)" value={change ? `${change.naive} of ${change.k}` : 'n/a'} sub={change ? `${pct(change.naive).toFixed(1)}%` : undefined} />
          <Stat label="Load std dev" value={sd.toFixed(1)} sub={`ideal ${mean.toFixed(0)} keys per node`} />
        </>
      }
      tryThis={[
        'Leave virtual nodes at 1 and look at the distribution bars: counts are lopsided. Raise the slider to 100 and watch the standard deviation collapse.',
        'Press Add node a few times and compare the two moved percentages. The ring moves roughly 1/N of keys, while hash % N reshuffles most of them.',
        'Set replication factor to 3 and drag the probe position. Replicas are the next distinct physical nodes clockwise, so extra virtual nodes of the same machine are skipped.',
      ]}
      insight="Modulo hashing ties every key to the cluster size, so one added server remaps nearly everything and turns a scale-out into a cache stampede or a mass data migration. A hash ring ties keys to positions instead, so a membership change only moves the keys in the arc the new node takes over, about K/N. Raw rings are lumpy, so give each machine many virtual nodes to smooth load and to spread a failed node's keys across all survivors. Replicas go on the next distinct physical nodes clockwise."
    >
      <Panel title="Hash ring">
        <svg className={s.ring} viewBox="0 0 400 400" role="img" aria-label={`Hash ring with ${nodes.length} nodes, ${vnodes} virtual nodes each and ${k} sample keys`}>
          <title>{`Consistent hash ring: ${nodes.length} nodes, ${vnodes} virtual nodes each, ${k} keys`}</title>
          <circle cx={CX} cy={CY} r={R} fill="none" stroke="var(--c-border)" strokeWidth="2" />
          {nodes.map((n, i) => (
            <path key={n} d={(tickPaths.get(n) ?? []).join('')} stroke={`color-mix(in srgb, var(--accent) ${light(i) + 40}%, var(--c-surface))`} strokeWidth="1" fill="none" />
          ))}
          {ring.map((p, j) => {
            const i = idxOf(p.node);
            const c = pt(p.pos, R);
            if (!showShapes) return <circle key={j} cx={c.x} cy={c.y} r={p.node === selected ? 2.2 : 1.4} fill="var(--accent)" />;
            return <Shape key={j} i={i} x={c.x} y={c.y} size={p.node === selected ? 5 : 3.6} />;
          })}
          {/* probe */}
          {(() => {
            const a = pt(probePos, R - 14);
            const b = pt(probePos, R + 22);
            return <line x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke="var(--c-text)" strokeWidth="1.5" strokeDasharray="3 2" />;
          })()}
          {reps.map((p, j) => {
            const c = pt(p.pos, R - 28 - j * 0);
            const from = pt(p.pos, R);
            return (
              <g key={`${p.node}-${j}`}>
                <line x1={from.x} y1={from.y} x2={c.x} y2={c.y} stroke="var(--c-text)" strokeWidth="1" />
                <circle cx={c.x} cy={c.y} r="9" fill="var(--c-surface)" stroke="var(--c-text)" strokeWidth="1.5" />
                <text x={c.x} y={c.y} textAnchor="middle" dominantBaseline="central" fontSize="10" fontWeight="700" fill="var(--c-text)">
                  {j + 1}
                </text>
              </g>
            );
          })}
          <text x={CX} y={CY - 6} textAnchor="middle" fontSize="13" fontWeight="600" fill="var(--c-text)">
            {nodes.length} nodes
          </text>
          <text x={CX} y={CY + 12} textAnchor="middle" fontSize="11" fill="var(--c-muted)">
            {vnodes} vnode{vnodes === 1 ? '' : 's'} each
          </text>
        </svg>
        <p className={s.meta} aria-live="polite">
          Replicas for the probe key:{' '}
          {reps.map((p, j) => (
            <span key={p.node} className={s.mono}>
              {j + 1}={label(p.node)}
              {j < reps.length - 1 ? ', ' : ''}
            </span>
          ))}
          . Tick length also varies per node (three lengths) in addition to shade and marker shape.
        </p>
      </Panel>

      <Panel title="Keys per node">
        <ul className={s.dist} aria-label="Key count per node">
          {nodes.map((n, i) => (
            <li key={n} className={s.distRow}>
              <span className={s.distName}>
                <svg width="16" height="16" viewBox="-8 -8 16 16" aria-hidden="true" focusable="false">
                  <Shape i={i} x={0} y={0} size={5} />
                </svg>
                <span className={s.mono}>{label(n)}</span>
              </span>
              <div className={s.track}>
                <div className={s.fill} style={{ width: `${(counts[i] / maxCount) * 100}%`, background: `color-mix(in srgb, var(--accent) ${light(i) + 30}%, var(--c-surface))` }} />
                <div className={s.ideal} style={{ left: `${(mean / maxCount) * 100}%` }} aria-hidden="true" />
              </div>
              <span className={s.num}>{counts[i]}</span>
            </li>
          ))}
        </ul>
        <p className={s.meta}>
          Std dev <span className={s.mono}>{sd.toFixed(1)}</span> ({((sd / mean) * 100).toFixed(1)}% of the mean). Vertical line marks the ideal share of <span className={s.mono}>{mean.toFixed(0)}</span>.
        </p>
      </Panel>

      <Panel title="Keys moved by the last change">
        {change ? (
          <div className={s.cmp}>
            <div className={s.cmpRow}>
              <span className={s.cmpLabel}>Consistent ring</span>
              <div className={s.track}>
                <div className={s.fill} style={{ width: `${pct(change.moved)}%`, background: 'var(--accent-solid)' }} />
              </div>
              <span className={s.num}>{pct(change.moved).toFixed(1)}%</span>
            </div>
            <div className={s.cmpRow}>
              <span className={s.cmpLabel}>hash(key) % N</span>
              <div className={s.track}>
                <div className={`${s.fill} ${s.hatch}`} style={{ width: `${pct(change.naive)}%` }} />
              </div>
              <span className={s.num}>{pct(change.naive).toFixed(1)}%</span>
            </div>
            <p className={s.meta}>
              Keys moved: {change.moved} of {change.k} ({pct(change.moved).toFixed(1)}%) after {change.label} was {change.kind}. Theoretical minimum is about {ideal.toFixed(1)}%.
            </p>
          </div>
        ) : (
          <p className={s.meta}>Add or remove a node to compare the ring with naive modulo hashing.</p>
        )}
      </Panel>
    </LabLayout>
  );
}
