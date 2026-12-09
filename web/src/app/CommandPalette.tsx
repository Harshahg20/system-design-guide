import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { CornerDownLeft, FlaskConical, Layers, LineChart, Search } from 'lucide-react';
import { accentKey, docPath, manifest } from '@/lib/content';
import { getSearch } from '@/lib/search';
import { labs } from '@/features/labs/registry';
import { Kbd } from '@/components/ui';
import { kindLabel } from '@/lib/format';
import s from './CommandPalette.module.css';

interface Item { key: string; group: string; title: string; sub: string; to: string; accent: string }

const PAGES: Item[] = [
  { key: 'p-labs', group: 'Go to', title: 'Interactive labs', sub: 'Simulators for estimation, caching, sharding…', to: '/labs', accent: 'labs' },
  { key: 'p-cards', group: 'Go to', title: 'Flashcards', sub: '500 spaced-repetition questions', to: '/flashcards', accent: 'flashcards' },
  { key: 'p-prog', group: 'Go to', title: 'Progress', sub: 'Reading and flashcard stats', to: '/progress', accent: 'progress' },
];

export function CommandPalette({ onClose }: { onClose: () => void }) {
  const [q, setQ] = useState('');
  const [hits, setHits] = useState<Item[]>([]);
  const [sel, setSel] = useState(0);
  const nav = useNavigate();
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const trigger = useRef<Element | null>(document.activeElement);

  useEffect(() => { inputRef.current?.focus(); return () => { (trigger.current as HTMLElement | null)?.focus?.(); }; }, []);

  const base = useMemo<Item[]>(() => [
    ...PAGES,
    ...labs.map((l) => ({ key: `lab-${l.id}`, group: 'Labs', title: l.title, sub: l.blurb, to: `/labs/${l.id}`, accent: l.module })),
    ...Object.values(manifest.docs).filter((d) => d.kind !== 'readme').slice(0, 8).map((d) => ({ key: `d-${d.id}`, group: 'Suggested', title: d.title, sub: kindLabel[d.kind], to: docPath(d.id), accent: accentKey(d.id) })),
  ], []);

  useEffect(() => {
    let alive = true;
    if (!q.trim()) { setHits([]); setSel(0); return; }
    getSearch().then((ms) => {
      if (!alive) return;
      const res = ms.search(q).slice(0, 40);
      const seen = new Set<string>();
      const items: Item[] = [];
      for (const r of res) {
        const doc = manifest.docs[r.doc as string];
        if (!doc) continue;
        const id = r.id as string;
        const hash = id.split('#')[1];
        const k = r.heading ? `${r.doc}#${hash}` : (r.doc as string);
        if (seen.has(k)) continue;
        seen.add(k);
        items.push({ key: k, group: items.length < 1 || !r.heading ? 'Best match' : 'Sections', title: r.heading ? `${r.heading}` : doc.title, sub: r.heading ? `${doc.title}` : kindLabel[doc.kind], to: docPath(doc.id, r.heading ? hash : undefined), accent: accentKey(doc.id) });
        if (items.length >= 12) break;
      }
      const pageHits = [...PAGES, ...labs.map((l) => ({ key: `lab-${l.id}`, group: 'Go to', title: l.title, sub: l.blurb, to: `/labs/${l.id}`, accent: l.module }))].filter((p) => (p.title + p.sub).toLowerCase().includes(q.toLowerCase()));
      setHits([...pageHits, ...items]);
      setSel(0);
    });
    return () => { alive = false; };
  }, [q]);

  const items = q.trim() ? hits : base;
  useEffect(() => { listRef.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' }); }, [sel]);

  const go = (it: Item) => { nav(it.to); onClose(); };
  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') { e.preventDefault(); onClose(); }
    else if (e.key === 'ArrowDown') { e.preventDefault(); setSel((i) => Math.min(items.length - 1, i + 1)); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setSel((i) => Math.max(0, i - 1)); }
    else if (e.key === 'Enter' && items[sel]) { e.preventDefault(); go(items[sel]); }
    else if (e.key === 'Tab') { e.preventDefault(); }
  };

  let lastGroup = '';
  return (
    <div className={s.overlay} onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className={s.dialog} role="dialog" aria-modal="true" aria-label="Search" onKeyDown={onKey}>
        <div className={s.inputRow}>
          <Search size={18} aria-hidden />
          <input ref={inputRef} className={s.input} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search topics, questions, patterns…" role="combobox" aria-expanded aria-controls="cmd-list" aria-activedescendant={items[sel] ? `cmd-${sel}` : undefined} aria-autocomplete="list" />
          <Kbd>Esc</Kbd>
        </div>
        <div id="cmd-list" ref={listRef} className={s.list} role="listbox" aria-label="Results">
          {items.length === 0 && <div className={s.empty}>No results for “{q}”. Try a broader term like “cache”, “shard” or “saga”.</div>}
          {items.map((it, i) => {
            const header = it.group !== lastGroup ? (lastGroup = it.group) : null;
            return (
              <div key={it.key + i}>
                {header && <div className={s.group} aria-hidden>{header}</div>}
                <button id={`cmd-${i}`} role="option" aria-selected={i === sel} className={s.item} data-module={it.accent} onMouseMove={() => setSel(i)} onClick={() => go(it)}>
                  <span className={s.swatch} aria-hidden />
                  <span className={s.itemMain}><span className={s.itemTitle}>{it.title}</span><span className={s.itemSub}>{it.sub}</span></span>
                  {i === sel && <CornerDownLeft size={14} aria-hidden />}
                </button>
              </div>
            );
          })}
        </div>
        <div className={s.foot}><span><Kbd>↑</Kbd><Kbd>↓</Kbd> navigate</span><span><Kbd>↵</Kbd> open</span><span><Layers size={12} aria-hidden /> docs <FlaskConical size={12} aria-hidden /> labs <LineChart size={12} aria-hidden /> pages</span></div>
      </div>
    </div>
  );
}
