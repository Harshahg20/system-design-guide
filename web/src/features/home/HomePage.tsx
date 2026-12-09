import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, Layers, FlaskConical, PlayCircle } from 'lucide-react';
import { ModuleCard } from '@/components/ModuleCard';
import { Badge, Grid, ProgressRing, btnClass } from '@/components/ui';
import { allDocs, docPath, formatMinutes, getDoc, manifest } from '@/lib/content';
import { useProgress } from '@/lib/progress';
import { labs } from '@/features/labs/registry';
import { loadCards } from '@/lib/flashcards';
import s from './home.module.css';

export function HomePage() {
  const { last, totals } = useProgress();
  const [cardCount, setCardCount] = useState<number | null>(null);
  useEffect(() => { loadCards().then((c) => setCardCount(c.length)); document.title = 'System Design Studio'; }, []);
  const lastDoc = last ? getDoc(last.id) : undefined;
  const docs = allDocs();
  const count = (k: string) => docs.filter((d) => d.kind === k).length;
  const minutes = docs.reduce((a, d) => a + d.minutes, 0);

  return (
    <div className="page-enter">
      <section className={s.hero}>
        <div className={s.heroText}>
          <Badge dot>HLD · LLD · Interview prep</Badge>
          <h1 className={s.h1}>Prepare for system design interviews, end to end.</h1>
          <p className={s.lead}>A structured guidebook with worked case studies, low-level design problems, rapid-fire questions and interactive labs. Read, practice, then recall.</p>
          <div className={s.cta}>
            <Link to={docPath('HLD/01-foundations/01-what-is-system-design')} className={btnClass('primary')}>Start learning<ArrowRight size={16} aria-hidden /></Link>
            <Link to="/labs" className={btnClass('default')}><FlaskConical size={16} aria-hidden />Try a lab</Link>
          </div>
        </div>
        <dl className={s.facts}>
          <div><dt>Documents</dt><dd>{docs.filter((d) => d.kind !== 'readme').length}</dd></div>
          <div><dt>HLD case studies</dt><dd>{count('case-study')}</dd></div>
          <div><dt>LLD problems</dt><dd>{count('lld-problem')}</dd></div>
          <div><dt>Flashcards</dt><dd>{cardCount ?? '—'}</dd></div>
          <div><dt>Interactive labs</dt><dd>{labs.length}</dd></div>
          <div><dt>Reading time</dt><dd>{Math.round(minutes / 60)}h</dd></div>
        </dl>
      </section>

      {(lastDoc || totals.completed > 0) && (
        <section className={s.resume} aria-label="Continue">
          <ProgressRing value={totals.pct} size={64} stroke={6} label={`${totals.pct}% complete`} />
          <div className={s.resumeText}>
            <span className={s.kicker}>Your progress · {totals.completed} of {totals.total} read</span>
            {lastDoc ? <strong>{lastDoc.title}</strong> : <strong>Pick up where you left off</strong>}
          </div>
          {lastDoc && <Link to={docPath(lastDoc.id)} className={btnClass('primary')}><PlayCircle size={16} aria-hidden />Continue · {formatMinutes(lastDoc.minutes)}</Link>}
        </section>
      )}

      {manifest.tracks.map((t) => (
        <section key={t.id} className={s.section} aria-labelledby={`t-${t.id}`}>
          <div className={s.sectionHead}>
            <div><h2 id={`t-${t.id}`}>{t.title}</h2><p>{t.tagline}</p></div>
            <Link to={`/track/${t.id}`} className={s.more}>View track<ArrowRight size={14} aria-hidden /></Link>
          </div>
          {t.modules.length > 1 ? <Grid min={280}>{t.modules.map((mid) => <ModuleCard key={mid} m={manifest.modules[mid]} />)}</Grid>
            : <Grid min={280}>{t.modules.map((mid) => <ModuleCard key={mid} m={manifest.modules[mid]} />)}</Grid>}
        </section>
      ))}

      <section className={s.section} aria-labelledby="t-labs">
        <div className={s.sectionHead}>
          <div><h2 id="t-labs">Interactive labs</h2><p>Build intuition for the numbers and mechanisms behind the designs.</p></div>
          <Link to="/labs" className={s.more}>All labs<ArrowRight size={14} aria-hidden /></Link>
        </div>
        <Grid min={280}>
          {labs.slice(0, 6).map((l) => (
            <Link key={l.id} to={`/labs/${l.id}`} className={s.lab} data-module={l.module}>
              <Badge>{l.tag}</Badge><strong>{l.title}</strong><span>{l.blurb}</span>
            </Link>
          ))}
        </Grid>
      </section>

      <section className={s.flash} data-module="flashcards">
        <Layers size={24} aria-hidden />
        <div><h2>Flashcards</h2><p>Spaced repetition over {cardCount ?? 500} interview questions, with links back to the deep dives.</p></div>
        <Link to="/flashcards" className={btnClass('primary')}>Start a session</Link>
      </section>
    </div>
  );
}
