import { useEffect, useId, useRef, useState } from 'react';
import { Maximize2, Minus, Plus, X } from 'lucide-react';
import { Button } from '@/components/ui';
import { currentTheme } from '@/lib/theme';
import s from './Mermaid.module.css';

let queue: Promise<unknown> = Promise.resolve();

function useThemeName() {
  const [t, setT] = useState(currentTheme());
  useEffect(() => {
    const on = () => setT(currentTheme());
    document.addEventListener('themechange', on);
    return () => document.removeEventListener('themechange', on);
  }, []);
  return t;
}

async function renderChart(id: string, chart: string, host: HTMLElement): Promise<string> {
  const cs = getComputedStyle(host);
  const v = (n: string) => cs.getPropertyValue(n).trim();
  const mermaid = (await import('mermaid')).default;
  mermaid.initialize({
    startOnLoad: false, securityLevel: 'strict', theme: 'base', fontFamily: v('--font-sans') || 'sans-serif', fontSize: 14,
    themeVariables: {
      background: v('--c-surface'), primaryColor: v('--accent-soft'), primaryTextColor: v('--c-text'), primaryBorderColor: v('--accent'),
      lineColor: v('--c-muted'), secondaryColor: v('--c-surface2'), tertiaryColor: v('--c-surface'), textColor: v('--c-text'),
      noteBkgColor: v('--c-warn-soft'), noteTextColor: v('--c-text'), noteBorderColor: v('--c-warn'),
      actorBkg: v('--accent-soft'), actorBorder: v('--accent'), actorTextColor: v('--c-text'), signalColor: v('--c-muted'), signalTextColor: v('--c-text'),
      labelBoxBkgColor: v('--c-surface2'), labelBoxBorderColor: v('--c-border-strong'), labelTextColor: v('--c-text'), loopTextColor: v('--c-text'),
      edgeLabelBackground: v('--c-surface'), clusterBkg: v('--c-surface2'), clusterBorder: v('--c-border-strong'), nodeBorder: v('--accent'),
      mainBkg: v('--accent-soft'), titleColor: v('--c-text'), classText: v('--c-text'),
    },
    flowchart: { htmlLabels: true, curve: 'basis' },
  });
  const { svg } = await mermaid.render(id, chart);
  return svg;
}

export function Mermaid({ chart }: { chart: string }) {
  const uid = 'mmd' + useId().replace(/[^a-zA-Z0-9]/g, '');
  const host = useRef<HTMLDivElement>(null);
  const theme = useThemeName();
  const [svg, setSvg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [big, setBig] = useState(false);

  useEffect(() => {
    let alive = true;
    const el = host.current;
    if (!el) return;
    queue = queue.then(() => renderChart(uid + theme, chart, el).then((out) => { if (alive) { setSvg(out); setErr(null); } }).catch((e: unknown) => { if (alive) setErr(String((e as Error)?.message ?? e)); }));
    return () => { alive = false; };
  }, [chart, theme, uid]);

  return (
    <figure className={s.fig} ref={host} style={{ margin: 'var(--s-6) 0' }}>
      <div className={s.bar}><span>Diagram</span>{svg && <Button variant="ghost" size="sm" onClick={() => setBig(true)} aria-label="Expand diagram"><Maximize2 size={14} aria-hidden />Expand</Button>}</div>
      {err ? <pre className={s.err}>Could not render diagram.{'\n'}{err}</pre>
        : <div className={s.body} role="img" aria-label="Diagram" {...(svg ? { dangerouslySetInnerHTML: { __html: svg } } : { children: <div className={s.skeleton} aria-hidden /> })} />}
      {big && svg && <Viewer svg={svg} onClose={() => setBig(false)} />}
    </figure>
  );
}

function Viewer({ svg, onClose }: { svg: string; onClose: () => void }) {
  const [z, setZ] = useState(1);
  useEffect(() => {
    const on = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', on);
    return () => window.removeEventListener('keydown', on);
  }, [onClose]);
  return (
    <div className={s.overlay} onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className={s.dialog} role="dialog" aria-modal="true" aria-label="Diagram viewer">
        <div className={s.tools}>
          <span className={s.zoom}>{Math.round(z * 100)}%</span>
          <Button size="sm" icon aria-label="Zoom out" onClick={() => setZ((v) => Math.max(0.4, +(v - 0.2).toFixed(1)))}><Minus size={14} /></Button>
          <Button size="sm" icon aria-label="Zoom in" onClick={() => setZ((v) => Math.min(3, +(v + 0.2).toFixed(1)))}><Plus size={14} /></Button>
          <Button size="sm" onClick={() => setZ(1)}>Reset</Button>
          <Button size="sm" icon variant="ghost" aria-label="Close" onClick={onClose}><X size={16} /></Button>
        </div>
        <div className={s.canvas}><div style={{ transform: `scale(${z})` }} dangerouslySetInnerHTML={{ __html: svg }} /></div>
      </div>
    </div>
  );
}
