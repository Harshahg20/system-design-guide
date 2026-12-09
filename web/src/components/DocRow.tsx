import { Link } from 'react-router-dom';
import { Check, Clock } from 'lucide-react';
import { docPath, formatMinutes } from '@/lib/content';
import { diffLabel, kindLabel } from '@/lib/format';
import { Badge } from '@/components/ui';
import type { DocMeta } from '@/types';
import s from './DocRow.module.css';

export function DocRow({ doc, index, done, showKind = true }: { doc: DocMeta; index?: number; done: boolean; showKind?: boolean }) {
  return (
    <Link to={docPath(doc.id)} className={s.row} data-module={undefined}>
      <span className={s.idx} data-done={done} aria-hidden>{done ? <Check size={14} strokeWidth={3} /> : index !== undefined ? index : ''}</span>
      <span className={s.main}>
        <span className={s.title}>{doc.title}{done && <span className="sr-only"> (read)</span>}</span>
        {doc.summary && <span className={s.sum}>{doc.summary}</span>}
      </span>
      <span className={s.meta}>
        {showKind && <Badge tone="neutral">{kindLabel[doc.kind]}</Badge>}
        {doc.difficulty && <Badge dot>{diffLabel[doc.difficulty]}</Badge>}
        <span className={s.time}><Clock size={13} aria-hidden />{formatMinutes(doc.minutes)}</span>
      </span>
    </Link>
  );
}
