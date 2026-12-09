import { useMemo, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { BookOpen } from 'lucide-react';
import { NotFound } from '@/app/NotFound';
import { PageHeader } from '@/components/PageHeader';
import { DocRow } from '@/components/DocRow';
import { Badge, ProgressRing, Segmented, btnClass } from '@/components/ui';
import { docPath, formatMinutes, getDoc, getModule, manifest } from '@/lib/content';
import { useProgress } from '@/lib/progress';
import s from './module.module.css';

type Filter = 'all' | 'easy' | 'medium' | 'hard';

export default function ModulePage() {
  const { pathname } = useLocation();
  const id = decodeURIComponent(pathname.replace(/^\/module\//, ''));
  const m = getModule(id);
  const { doneSet, moduleStats } = useProgress();
  const [filter, setFilter] = useState<Filter>('all');
  const docs = useMemo(() => (m ? m.docs.map((d) => getDoc(d)!).filter(Boolean) : []), [m]);
  if (!m) return <NotFound />;

  const hasDiff = docs.some((d) => d.difficulty);
  const shown = filter === 'all' ? docs : docs.filter((d) => d.difficulty === filter);
  const st = moduleStats(m.id);
  const track = manifest.tracks.find((t) => t.id === m.track);

  return (
    <div className="page-enter">
      <PageHeader
        eyebrow={<>{track && <Link to={`/track/${track.id}`} className={s.eyebrowLink}>{track.title}</Link>}<span aria-hidden>/</span><span>Module {String(m.number).padStart(2, '0')}</span></>}
        title={m.title}
        description={m.description}
        actions={m.readme ? <Link to={docPath(m.readme)} className={btnClass('default')}><BookOpen size={16} aria-hidden />Module overview</Link> : undefined}
      />
      <div className={s.summary}>
        <ProgressRing value={st.pct} size={72} stroke={7} label={`${st.pct}% of ${m.title} read`} />
        <dl className={s.facts}>
          <div><dt>Documents</dt><dd>{m.docs.length}</dd></div>
          <div><dt>Read</dt><dd>{st.completed}</dd></div>
          <div><dt>Total time</dt><dd>{formatMinutes(m.minutes)}</dd></div>
        </dl>
        {hasDiff && (
          <div className={s.filter}>
            <Segmented<Filter> label="Filter by difficulty" value={filter} onChange={setFilter} options={[{ value: 'all', label: 'All' }, { value: 'easy', label: 'Easy' }, { value: 'medium', label: 'Medium' }, { value: 'hard', label: 'Hard' }]} />
          </div>
        )}
      </div>
      <ol className={s.list} aria-label={`${m.title} documents`}>
        {shown.map((d) => <li key={d.id}><DocRow doc={d} index={docs.indexOf(d) + 1} done={doneSet.has(d.id)} showKind={false} /></li>)}
      </ol>
      {shown.length === 0 && <p className={s.none}><Badge tone="neutral">No matches</Badge> Nothing at this difficulty in this module.</p>}
    </div>
  );
}
