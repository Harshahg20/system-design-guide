import { useCallback, useMemo } from 'react';
import { useStore } from './storage';
import { allDocs, countable, getModule, manifest } from './content';

/** Reading progress: set of completed doc ids. */
export function useProgress() {
  const [done, setDone] = useStore<string[]>('done', []);
  const [last, setLast] = useStore<{ id: string; at: number } | null>('last', null);
  const [bookmarks, setBookmarks] = useStore<string[]>('bookmarks', []);
  const doneSet = useMemo(() => new Set(done), [done]);
  const toggleDone = useCallback((id: string) => setDone((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id])), [setDone]);
  const toggleBookmark = useCallback((id: string) => setBookmarks((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id])), [setBookmarks]);
  const visit = useCallback((id: string) => setLast({ id, at: Date.now() }), [setLast]);

  const moduleStats = useCallback((moduleId: string) => {
    const m = getModule(moduleId);
    const total = m?.docs.length ?? 0;
    const completed = m ? m.docs.filter((d) => doneSet.has(d)).length : 0;
    return { total, completed, pct: total ? Math.round((completed / total) * 100) : 0 };
  }, [doneSet]);

  const totals = useMemo(() => {
    const docs = allDocs().filter(countable);
    const completed = docs.filter((d) => doneSet.has(d.id)).length;
    return { total: docs.length, completed, pct: docs.length ? Math.round((completed / docs.length) * 100) : 0 };
  }, [doneSet]);

  return { doneSet, toggleDone, last, visit, bookmarks, toggleBookmark, moduleStats, totals, manifest };
}
