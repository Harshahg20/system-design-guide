import { useEffect, useMemo, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { ArrowLeft, ArrowRight, Bookmark, BookmarkCheck, CheckCircle2, ChevronRight, Circle, Clock, EyeOff, Eye, Link2, Check } from 'lucide-react';
import { NotFound } from '@/app/NotFound';
import { Badge, Button } from '@/components/ui';
import { docPath, formatMinutes, getDoc, getModule, loadMarkdown, manifest, modulePath, siblings } from '@/lib/content';
import { diffLabel, kindLabel } from '@/lib/format';
import { useProgress } from '@/lib/progress';
import { useStore } from '@/lib/storage';
import { MarkdownView } from './MarkdownView';
import s from './DocPage.module.css';

function ReadingProgress() {
  const [p, setP] = useState(0);
  useEffect(() => {
    const on = () => {
      const h = document.documentElement;
      const max = h.scrollHeight - h.clientHeight;
      setP(max > 0 ? Math.min(1, h.scrollTop / max) : 0);
    };
    on();
    window.addEventListener('scroll', on, { passive: true });
    window.addEventListener('resize', on);
    return () => { window.removeEventListener('scroll', on); window.removeEventListener('resize', on); };
  }, []);
  return <div className={s.progress} aria-hidden><span style={{ transform: `scaleX(${p})` }} /></div>;
}

function Toc({ items }: { items: Array<{ depth: number; text: string; slug: string }> }) {
  const [active, setActive] = useState<string>('');
  useEffect(() => {
    /* headings exist only after markdown renders, so poll briefly */
    let io: IntersectionObserver | undefined;
    const attach = () => {
      const els = items.map((i) => document.getElementById(i.slug)).filter((e): e is HTMLElement => !!e);
      if (!els.length) return false;
      io = new IntersectionObserver((entries) => {
        const vis = entries.filter((e) => e.isIntersecting).sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top);
        if (vis[0]) setActive(vis[0].target.id);
      }, { rootMargin: '-72px 0px -70% 0px' });
      els.forEach((e) => io!.observe(e));
      return true;
    };
    let tries = 0;
    const timer = setInterval(() => { if (attach() || ++tries > 20) clearInterval(timer); }, 150);
    return () => { clearInterval(timer); io?.disconnect(); };
  }, [items]);
  if (items.length < 2) return null;
  return (
    <nav className={s.toc} aria-label="On this page">
      <h2 className={s.tocTitle}>On this page</h2>
      <ul className={s.tocList}>
        {items.map((i) => (
          <li key={i.slug}><a href={`#${i.slug}`} className={`${s.tocLink} ${i.depth === 3 ? s.d3 : ''}`} aria-current={active === i.slug ? 'location' : undefined}>{i.text}</a></li>
        ))}
      </ul>
    </nav>
  );
}

export default function DocPage() {
  const { pathname, hash } = useLocation();
  const id = decodeURIComponent(pathname.replace(/^\/doc\//, ''));
  const doc = getDoc(id);
  const { doneSet, toggleDone, bookmarks, toggleBookmark, visit } = useProgress();
  const [practiceMap, setPracticeMap] = useStore<Record<string, boolean>>('practice', {});
  const [src, setSrc] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const practiceAvail = !!doc && ['case-study', 'lld-problem', 'concept', 'qa', 'pattern'].includes(doc.kind);
  const practice = practiceAvail && !!practiceMap.global;

  useEffect(() => {
    if (!doc) return;
    let alive = true;
    setSrc(null); setErr(null);
    loadMarkdown(id).then((t) => { if (alive) setSrc(t); }).catch((e: Error) => { if (alive) setErr(e.message); });
    visit(id);
    document.title = `${doc.title} · System Design Studio`;
    return () => { alive = false; };
  }, [id, doc, visit]);

  useEffect(() => {
    if (!src || !hash) return;
    const t = setTimeout(() => document.getElementById(decodeURIComponent(hash.slice(1)))?.scrollIntoView(), 60);
    return () => clearTimeout(t);
  }, [src, hash]);

  const body = useMemo(() => (src ? src.replace(/^\s*#\s+.+\n/, '') : null), [src]);
  if (!doc) return <NotFound />;

  const mod = doc.module ? getModule(doc.module) : undefined;
  const track = manifest.tracks.find((t) => t.id === doc.track);
  const { prev, next } = siblings(id);
  const done = doneSet.has(id);
  const marked = bookmarks.includes(id);
  const toc = doc.headings.filter((h) => h.depth === 2 || h.depth === 3);

  return (
    <div className="page-enter">
      <ReadingProgress />
      <div className={s.layout}>
        <article className={s.article}>
          <nav className={s.crumbs} aria-label="Breadcrumb">
            {track && <Link to={`/track/${track.id}`}>{track.title}</Link>}
            {mod && <><ChevronRight size={14} aria-hidden /><Link to={modulePath(mod.id)}>{mod.title}</Link></>}
          </nav>
          <h1 className={s.title}>{doc.title}</h1>
          <div className={s.meta}>
            <Badge>{kindLabel[doc.kind]}</Badge>
            {doc.difficulty && <Badge tone="neutral">{diffLabel[doc.difficulty]}</Badge>}
            <span className={s.metaItem}><Clock size={14} aria-hidden />{formatMinutes(doc.minutes)}</span>
          </div>

          <div className={s.actions} role="group" aria-label="Document actions">
            <Button variant={done ? 'primary' : 'default'} onClick={() => toggleDone(id)} aria-pressed={done}>
              {done ? <CheckCircle2 size={16} aria-hidden /> : <Circle size={16} aria-hidden />}{done ? 'Read' : 'Mark as read'}
            </Button>
            <Button onClick={() => toggleBookmark(id)} aria-pressed={marked}>
              {marked ? <BookmarkCheck size={16} aria-hidden /> : <Bookmark size={16} aria-hidden />}{marked ? 'Saved' : 'Save'}
            </Button>
            {practiceAvail && (
              <Button className={s.toggle} aria-pressed={practice} onClick={() => setPracticeMap((p) => ({ ...p, global: !p.global }))} title="Hide answer sections until you reveal them">
                {practice ? <EyeOff size={16} aria-hidden /> : <Eye size={16} aria-hidden />}Practice mode
              </Button>
            )}
            <Button variant="ghost" onClick={async () => { try { await navigator.clipboard.writeText(location.href); setCopied(true); setTimeout(() => setCopied(false), 1600); } catch { /* noop */ } }}>
              {copied ? <Check size={16} aria-hidden /> : <Link2 size={16} aria-hidden />}{copied ? 'Link copied' : 'Copy link'}
            </Button>
          </div>

          {err ? <div className={s.error} role="alert">Couldn’t load this page. {err}</div>
            : body === null ? <div className={s.skel} aria-busy="true" aria-label="Loading"><i style={{ width: '90%' }} /><i style={{ width: '96%' }} /><i style={{ width: '70%' }} /><i style={{ width: '88%' }} /><i style={{ width: '60%' }} /></div>
            : <MarkdownView id={id} source={body} practice={practice} />}

          {body !== null && (
            <nav className={s.pager} aria-label="Previous and next">
              {prev ? <Link to={docPath(prev.id)} className={s.pagerLink}><small><ArrowLeft size={12} aria-hidden />Previous</small><strong>{prev.title}</strong></Link> : <span />}
              {next ? <Link to={docPath(next.id)} className={`${s.pagerLink} ${s.next}`} onClick={() => { if (!done) toggleDone(id); }}><small>Next<ArrowRight size={12} aria-hidden /></small><strong>{next.title}</strong></Link> : <span />}
            </nav>
          )}
        </article>
        <Toc items={toc} />
      </div>
    </div>
  );
}
