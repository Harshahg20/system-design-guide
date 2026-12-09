import { Link } from 'react-router-dom';
import { ArrowUpRight, FlaskConical } from 'lucide-react';
import { PageHeader } from '@/components/PageHeader';
import { Badge, Grid } from '@/components/ui';
import { labs } from './registry';
import s from './labs.module.css';

export default function LabsPage() {
  return (
    <div className="page-enter">
      <PageHeader eyebrow={<><FlaskConical size={14} aria-hidden />Interactive labs</>} title="Learn by moving the sliders" description="Small simulators for the numbers and mechanisms that come up in every interview. Change an input, watch the system respond, then explain why." />
      <Grid min={300}>
        {labs.map((l) => (
          <Link key={l.id} to={`/labs/${l.id}`} className={s.card} data-module={l.module}>
            <div className={s.top}><Badge>{l.tag}</Badge><ArrowUpRight size={16} className={s.arrow} aria-hidden /></div>
            <h2 className={s.title}>{l.title}</h2>
            <p className={s.desc}>{l.blurb}</p>
          </Link>
        ))}
      </Grid>
    </div>
  );
}
