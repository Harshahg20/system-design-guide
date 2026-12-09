import { useState } from 'react';
import { Link, NavLink, useLocation } from 'react-router-dom';
import { ChevronRight, Check, Home } from 'lucide-react';
import { allDocs, getDoc, manifest, modulePath, docPath } from '@/lib/content';
import { useProgress } from '@/lib/progress';
import s from './Sidebar.module.css';

export function Sidebar() {
  const { pathname } = useLocation();
  const { doneSet } = useProgress();
  const activeDoc = pathname.startsWith('/doc/') ? getDoc(decodeURIComponent(pathname.slice(5))) : undefined;
  const activeModule = activeDoc?.module ?? (pathname.startsWith('/module/') ? decodeURIComponent(pathname.slice(8)) : null);
  const [open, setOpen] = useState<Record<string, boolean>>({});
  const isOpen = (id: string) => open[id] ?? id === activeModule;

  return (
    <nav className={s.nav} aria-label="Guidebook">
      <div className={s.group}>
        <NavLink to="/" end className={s.link}><Home size={16} aria-hidden />Overview</NavLink>
      </div>

      {manifest.tracks.map((t) => {
        const loose = allDocs().filter((d) => d.track === t.id && !d.module && d.kind !== 'readme').sort((a, b) => a.order - b.order);
        return (
          <div className={s.group} key={t.id}>
            <div className={s.groupTitle}><Link to={`/track/${t.id}`}>{t.title}</Link></div>
            {t.modules.map((mid) => {
              const m = manifest.modules[mid];
              const done = m.docs.filter((d) => doneSet.has(d)).length;
              const expanded = isOpen(mid);
              return (
                <div className={s.mod} key={mid} data-module={mid}>
                  <div className={s.modHead}>
                    <NavLink to={modulePath(mid)} className={s.modLink}>
                      <span className={s.dot} aria-hidden />
                      <span className={s.num} aria-hidden>{String(m.number).padStart(2, '0')}</span>
                      <span className={s.title}>{m.title}</span>
                      <span className={s.frac} aria-label={`${done} of ${m.docs.length} read`}>{done}/{m.docs.length}</span>
                    </NavLink>
                    <button className={s.chev} aria-expanded={expanded} aria-label={`${expanded ? 'Collapse' : 'Expand'} ${m.title}`} onClick={() => setOpen((p) => ({ ...p, [mid]: !expanded }))}>
                      <ChevronRight size={16} aria-hidden />
                    </button>
                  </div>
                  {expanded && (
                    <div className={s.docs}>
                      {m.docs.map((did) => {
                        const d = manifest.docs[did];
                        return (
                          <NavLink key={did} to={docPath(did)} className={s.doc}>
                            <span className={s.tick} data-done={doneSet.has(did)} aria-hidden>{doneSet.has(did) && <Check size={10} strokeWidth={3} />}</span>
                            <span>{d.title.replace(/\s*\(.*\)\s*$/, '')}</span>
                            {doneSet.has(did) && <span className="sr-only">(read)</span>}
                          </NavLink>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })}
            {loose.length > 0 && (
              <div data-module={t.id}>
                {loose.map((d) => (
                  <NavLink key={d.id} to={docPath(d.id)} className={s.link} data-module={t.id}>
                    <span className={s.tick} data-done={doneSet.has(d.id)} aria-hidden>{doneSet.has(d.id) && <Check size={10} strokeWidth={3} />}</span>
                    <span className={s.title}>{d.title.replace(/^\d+\s*[—-]\s*/, '')}</span>
                  </NavLink>
                ))}
              </div>
            )}
          </div>
        );
      })}
    </nav>
  );
}
