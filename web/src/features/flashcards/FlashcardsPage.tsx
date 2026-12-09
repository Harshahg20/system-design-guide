import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { BookOpen, Layers, RotateCcw, Trophy } from 'lucide-react';
import { PageHeader } from '@/components/PageHeader';
import { Badge, Button, Kbd, Segmented, SelectField, Stat, Empty } from '@/components/ui';
import { docPath, getDoc } from '@/lib/content';
import { useCards, useLeitner, useLeitnerStats, type Rating } from '@/lib/flashcards';
import type { Flashcard } from '@/types';
import s from './flashcards.module.css';

type Level = 'all' | '1' | '2' | '3';
type Queue = 'due' | 'all';
const levelName = { 1: 'Warm-up', 2: 'Core', 3: 'Deep' } as const;

export default function FlashcardsPage() {
  const cards = useCards();
  const { state, rate, reset } = useLeitner();
  const stats = useLeitnerStats(cards, state);
  const [topic, setTopic] = useState('all');
  const [level, setLevel] = useState<Level>('all');
  const [queueMode, setQueueMode] = useState<Queue>('due');
  const [session, setSession] = useState(0);
  const [queue, setQueue] = useState<string[]>([]);
  const [i, setI] = useState(0);
  const [shown, setShown] = useState(false);

  const topics = useMemo(() => {
    const ids = [...new Set((cards ?? []).map((c) => c.doc))];
    return ids.map((d) => ({ value: d, label: getDoc(d)?.title ?? d }));
  }, [cards]);

  useEffect(() => {
    if (!cards) return;
    const now = Date.now();
    const pool = cards.filter((c) => (topic === 'all' || c.doc === topic) && (level === 'all' || c.level === Number(level)));
    const sel = queueMode === 'all' ? pool : pool.filter((c) => !state[c.id] || state[c.id].due <= now);
    const ordered = [...sel].sort((a, b) => (state[a.id]?.due ?? Infinity) - (state[b.id]?.due ?? Infinity));
    setQueue(ordered.map((c) => c.id));
    setI(0); setShown(false);
    // state intentionally excluded: queue is a snapshot per session
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cards, topic, level, queueMode, session]);

  const byId = useMemo(() => new Map((cards ?? []).map((c) => [c.id, c])), [cards]);
  const card: Flashcard | undefined = byId.get(queue[i]);

  const answer = useCallback((r: Rating) => {
    if (!card) return;
    rate(card.id, r);
    setShown(false);
    setI((n) => n + 1);
  }, [card, rate]);

  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (['INPUT', 'SELECT', 'TEXTAREA'].includes(t.tagName) || e.metaKey || e.ctrlKey || e.altKey) return;
      if (!card) return;
      if ((e.key === ' ' || e.key === 'Enter') && !['BUTTON', 'A'].includes(t.tagName)) { e.preventDefault(); setShown(true); }
      else if (shown && e.key === '1') answer('again');
      else if (shown && e.key === '2') answer('good');
      else if (shown && e.key === '3') answer('easy');
    };
    window.addEventListener('keydown', on);
    return () => window.removeEventListener('keydown', on);
  }, [card, shown, answer]);

  const done = queue.length > 0 && i >= queue.length;
  const deep = card?.deep ? getDoc(card.deep) : undefined;

  return (
    <div className="page-enter">
      <PageHeader eyebrow={<><Layers size={14} aria-hidden />Flashcards</>} title="Rapid-fire recall" description="Interview questions with concise model answers. Answer out loud first, reveal, then rate yourself. Cards you miss come back sooner (Leitner boxes)."
        actions={<Button variant="ghost" onClick={() => { if (confirm('Reset all flashcard progress?')) reset(); }}><RotateCcw size={16} aria-hidden />Reset progress</Button>} />

      <div className={s.stats}>
        <Stat label="Due now" value={stats.due} sub="seen cards ready for review" accent />
        <Stat label="Seen" value={`${stats.seen}/${stats.total}`} sub="cards started" />
        <Stat label="Mastered" value={stats.mastered} sub="in the top box" />
        <div className={s.boxes} aria-label="Cards per Leitner box">
          {stats.boxes.map((n, b) => (
            <div key={b} className={s.box}><div className={s.boxBar}><span style={{ height: `${stats.seen ? Math.max(4, (n / stats.seen) * 100) : 4}%` }} /></div><small>Box {b + 1}</small><b>{n}</b></div>
          ))}
        </div>
      </div>

      <div className={s.filters}>
        <SelectField label="Topic" value={topic} onChange={setTopic} options={[{ value: 'all', label: 'All topics' }, ...topics]} />
        <div className={s.filterGroup}>
          <Segmented<Level> label="Level" value={level} onChange={setLevel} options={[{ value: 'all', label: 'All' }, { value: '1', label: 'Warm-up' }, { value: '2', label: 'Core' }, { value: '3', label: 'Deep' }]} />
          <Segmented<Queue> label="Queue" value={queueMode} onChange={setQueueMode} options={[{ value: 'due', label: 'Due + new' }, { value: 'all', label: 'Everything' }]} />
        </div>
      </div>

      {!cards ? <Empty>Loading cards…</Empty>
        : queue.length === 0 ? <Empty>Nothing due for these filters. Switch the queue to “Everything” to review anyway.</Empty>
        : done ? (
          <div className={s.finish}>
            <Trophy size={32} aria-hidden />
            <h2>Session complete</h2>
            <p>You reviewed {queue.length} cards. Missed cards return first next time.</p>
            <Button variant="primary" onClick={() => setSession((n) => n + 1)}><RotateCcw size={16} aria-hidden />Start another session</Button>
          </div>
        ) : card && (
          <section className={s.study} aria-label="Study card">
            <div className={s.progress}><span>Card {i + 1} of {queue.length}</span><div className={s.pbar}><span style={{ width: `${(i / queue.length) * 100}%` }} /></div></div>
            <article className={s.card} data-shown={shown}>
              <div className={s.cardMeta}><Badge>{levelName[card.level]}</Badge><span>{card.section}</span></div>
              <h2 className={s.q}>{card.q}</h2>
              {shown ? (
                <div className={`prose ${s.a}`} aria-live="polite">
                  <ReactMarkdown remarkPlugins={[remarkGfm]}>{card.a}</ReactMarkdown>
                  {deep && <p><Link to={docPath(deep.id)}><BookOpen size={14} aria-hidden /> Deep dive: {deep.title}</Link></p>}
                </div>
              ) : (
                <div className={s.reveal}>
                  <Button variant="primary" onClick={() => setShown(true)}>Show answer</Button>
                  <span className={s.hint}>or press <Kbd>Space</Kbd></span>
                </div>
              )}
            </article>
            {shown && (
              <div className={s.rate} role="group" aria-label="How well did you know it?">
                <Button onClick={() => answer('again')} className={s.again}>Again <Kbd>1</Kbd></Button>
                <Button onClick={() => answer('good')}>Good <Kbd>2</Kbd></Button>
                <Button onClick={() => answer('easy')} className={s.easy}>Easy <Kbd>3</Kbd></Button>
              </div>
            )}
          </section>
        )}
    </div>
  );
}
