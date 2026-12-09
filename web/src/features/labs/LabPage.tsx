import { Suspense } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft, BookOpen } from 'lucide-react';
import { NotFound } from '@/app/NotFound';
import { PageHeader } from '@/components/PageHeader';
import { Badge } from '@/components/ui';
import { docPath, getDoc } from '@/lib/content';
import { getLab } from './registry';
import s from './labs.module.css';

export default function LabPage() {
  const { id = '' } = useParams();
  const lab = getLab(id);
  if (!lab) return <NotFound />;
  return (
    <div className="page-enter">
      <Link to="/labs" className={s.back}><ArrowLeft size={14} aria-hidden />All labs</Link>
      <PageHeader eyebrow={<Badge>{lab.tag}</Badge>} title={lab.title} description={lab.blurb}
        actions={lab.related.map((r) => getDoc(r)).filter(Boolean).map((d) => (
          <Link key={d!.id} to={docPath(d!.id)} className={s.related}><BookOpen size={14} aria-hidden />Read: {d!.title}</Link>
        ))} />
      <Suspense fallback={<div className={s.loading} aria-busy="true">Loading lab…</div>}>
        <lab.Component />
      </Suspense>
    </div>
  );
}
