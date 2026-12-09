import { Link } from 'react-router-dom';
import { ArrowUpRight } from 'lucide-react';
import { modulePath } from '@/lib/content';
import { useProgress } from '@/lib/progress';
import { formatMinutes } from '@/lib/content';
import type { ModuleMeta } from '@/types';
import { ProgressBar } from '@/components/ui';
import s from './ModuleCard.module.css';

export function ModuleCard({ m }: { m: ModuleMeta }) {
  const { moduleStats } = useProgress();
  const st = moduleStats(m.id);
  return (
    <Link to={modulePath(m.id)} className={s.card} data-module={m.id}>
      <div className={s.top}>
        <span className={s.num}>{String(m.number).padStart(2, '0')}</span>
        <ArrowUpRight size={16} className={s.arrow} aria-hidden />
      </div>
      <h3 className={s.title}>{m.title}</h3>
      <p className={s.desc}>{m.description}</p>
      <div className={s.foot}>
        <span>{m.docs.length} {m.docs.length === 1 ? 'doc' : 'docs'} · {formatMinutes(m.minutes)}</span>
        <span className={s.pct}>{st.completed}/{st.total}</span>
      </div>
      <ProgressBar value={st.pct} label={`${m.title} progress`} />
    </Link>
  );
}
