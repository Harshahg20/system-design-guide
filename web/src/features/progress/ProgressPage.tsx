import { Link } from 'react-router-dom';
import { Bookmark, LineChart, Trash2 } from 'lucide-react';
import { PageHeader } from '@/components/PageHeader';
import { Button, Empty, Panel, ProgressBar, ProgressRing, Stat } from '@/components/ui';
import { docPath, getDoc, manifest, modulePath } from '@/lib/content';
import { useProgress } from '@/lib/progress';
import { useCards, useLeitner, useLeitnerStats } from '@/lib/flashcards';
import { clearAllStores } from '@/lib/storage';
import s from './progress.module.css';

export default function ProgressPage() {
  const { totals, moduleStats, bookmarks, last, doneSet } = useProgress();
  const cards = useCards();
  const { state } = useLeitner();
  const fc = useLeitnerStats(cards, state);
  const lastDoc = last ? getDoc(last.id) : undefined;

  return (
    <div className="page-enter">
      <PageHeader eyebrow={<><LineChart size={14} aria-hidden />Progress</>} title="Your preparation" description="Stored only in this browser. Nothing is sent anywhere."
        actions={<Button variant="ghost" onClick={() => { if (confirm('Erase all reading progress, bookmarks and flashcard data?')) clearAllStores(); }}><Trash2 size={16} aria-hidden />Reset everything</Button>} />

      <div className={s.top}>
        <div className={s.ring}><ProgressRing value={totals.pct} size={120} stroke={10} label={`${totals.pct}% of the guidebook read`} /></div>
        <div className={s.stats}>
          <Stat label="Docs read" value={`${totals.completed}/${totals.total}`} accent />
          <Stat label="Flashcards seen" value={`${fc.seen}/${fc.total}`} sub={`${fc.due} due`} />
          <Stat label="Mastered cards" value={fc.mastered} />
          <Stat label="Saved" value={bookmarks.length} />
        </div>
      </div>

      {lastDoc && <p className={s.last}>Last opened: <Link to={docPath(lastDoc.id)}>{lastDoc.title}</Link></p>}

      <div className={s.cols}>
        <div className={s.tracks}>
          {manifest.tracks.map((t) => (
            <Panel key={t.id} title={t.title}>
              <ul className={s.mods}>
                {t.modules.map((mid) => {
                  const m = manifest.modules[mid];
                  const st = moduleStats(mid);
                  return (
                    <li key={mid} data-module={mid}>
                      <Link to={modulePath(mid)} className={s.modLink}><span className={s.dot} aria-hidden /><span className={s.modTitle}>{m.title}</span><span className={s.frac}>{st.completed}/{st.total}</span></Link>
                      <ProgressBar value={st.pct} label={`${m.title} progress`} />
                    </li>
                  );
                })}
              </ul>
            </Panel>
          ))}
        </div>
        <Panel title={<><Bookmark size={14} aria-hidden /> Saved</>}>
          {bookmarks.length === 0 ? <Empty>Use “Save” on any page to collect it here.</Empty> : (
            <ul className={s.saved}>
              {bookmarks.map((b) => { const d = getDoc(b); return d ? <li key={b}><Link to={docPath(b)}>{d.title}{doneSet.has(b) && <span className="sr-only"> (read)</span>}</Link></li> : null; })}
            </ul>
          )}
        </Panel>
      </div>
    </div>
  );
}
