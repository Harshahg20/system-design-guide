import { useParams } from 'react-router-dom';
import { NotFound } from '@/app/NotFound';
import { PageHeader } from '@/components/PageHeader';
import { ModuleCard } from '@/components/ModuleCard';
import { DocRow } from '@/components/DocRow';
import { Grid } from '@/components/ui';
import { allDocs, manifest } from '@/lib/content';
import { useProgress } from '@/lib/progress';
import s from './module.module.css';

export default function TrackPage() {
  const { track: id } = useParams();
  const t = manifest.tracks.find((x) => x.id === id);
  const { doneSet } = useProgress();
  if (!t) return <NotFound />;
  const loose = allDocs().filter((d) => d.track === t.id && !d.module && d.kind !== 'readme').sort((a, b) => a.order - b.order);
  return (
    <div className="page-enter">
      <PageHeader eyebrow="Track" title={t.title} description={t.tagline} />
      <div className={s.tracks}>
        {t.modules.length > 0 && (
          <section className={s.section} aria-labelledby="mods">
            <div className={s.sectionHead}><h2 id="mods">Modules</h2><p>{t.modules.length} modules</p></div>
            <Grid min={300}>{t.modules.map((mid) => <ModuleCard key={mid} m={manifest.modules[mid]} />)}</Grid>
          </section>
        )}
        {loose.length > 0 && (
          <section className={s.section} aria-labelledby="guides">
            <div className={s.sectionHead}><h2 id="guides">Guides</h2><p>{loose.length} documents</p></div>
            <ul className={s.list} style={{ listStyle: 'none', padding: 0, margin: 0 }}>{loose.map((d, i) => <li key={d.id} data-module={t.id}><DocRow doc={d} index={i + 1} done={doneSet.has(d.id)} /></li>)}</ul>
          </section>
        )}
      </div>
    </div>
  );
}
