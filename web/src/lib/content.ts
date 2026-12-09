import manifestJson from '@/generated/manifest.json';
import hues from '@/generated/module-hues.json';
import type { DocMeta, Manifest, ModuleMeta } from '@/types';

export const manifest = manifestJson as unknown as Manifest;
const BASE = import.meta.env.BASE_URL;

export const getDoc = (id: string): DocMeta | undefined => manifest.docs[id];
export const getModule = (id: string): ModuleMeta | undefined => manifest.modules[id];
export const allDocs = (): DocMeta[] => Object.values(manifest.docs);
export const countable = (d: DocMeta) => d.kind !== 'readme';
export const trackDocs = (track: string) => allDocs().filter((d) => d.track === track && countable(d));

/** Accent key (palette scope) for a doc / module / page id. */
export function accentKey(id: string | null | undefined): string {
  if (!id) return 'home';
  const map = hues as Record<string, string>;
  const parts = id.split('/');
  for (let n = Math.min(parts.length, 3); n >= 1; n--) {
    const k = parts.slice(0, n).join('/');
    if (map[k]) return k;
  }
  return 'home';
}

const cache = new Map<string, Promise<string>>();
export function loadMarkdown(id: string): Promise<string> {
  if (!cache.has(id)) {
    cache.set(
      id,
      fetch(`${BASE}content/${id}.md`).then((r) => {
        if (!r.ok) throw new Error(`Failed to load ${id} (${r.status})`);
        return r.text();
      }),
    );
  }
  return cache.get(id)!;
}

/** Ordered list of reading docs for prev/next navigation inside a module. */
export function siblings(id: string): { prev?: DocMeta; next?: DocMeta } {
  const d = getDoc(id);
  if (!d?.module) return {};
  const m = getModule(d.module)!;
  const i = m.docs.indexOf(id);
  if (i < 0) return {};
  return { prev: m.docs[i - 1] ? getDoc(m.docs[i - 1]) : undefined, next: m.docs[i + 1] ? getDoc(m.docs[i + 1]) : undefined };
}

export const docPath = (id: string, hash?: string) => `/doc/${id}${hash ? `#${hash}` : ''}`;
export const modulePath = (id: string) => `/module/${id}`;

/**
 * Resolve a Markdown link found in `fromId` to an in-app route (or external URL).
 * Returns { to, external }.
 */
export function resolveHref(fromId: string, href: string): { to: string; external: boolean } {
  if (/^[a-z]+:\/\//i.test(href) || href.startsWith('mailto:')) return { to: href, external: true };
  if (href.startsWith('#')) return { to: `#${href.slice(1)}`, external: false };
  const [pathPart, hash] = href.split('#');
  const base = fromId.split('/').slice(0, -1);
  const stack = pathPart.startsWith('/') ? [] : [...base];
  for (const seg of pathPart.split('/')) {
    if (!seg || seg === '.') continue;
    if (seg === '..') stack.pop();
    else stack.push(seg);
  }
  const joined = stack.join('/');
  const id = joined.replace(/\.md$/, '');
  if (manifest.docs[id]) {
    // module README → module landing page
    const d = manifest.docs[id];
    if (d.kind === 'readme' && d.module) return { to: `/module/${d.module}${hash ? `#${hash}` : ''}`, external: false };
    if (d.kind === 'readme' && d.track && id === `${d.track}/README`) return { to: `/track/${d.track}`, external: false };
    return { to: docPath(id, hash), external: false };
  }
  if (manifest.modules[joined.replace(/\/$/, '')]) return { to: modulePath(joined.replace(/\/$/, '')), external: false };
  return { to: '/', external: false };
}

export function formatMinutes(m: number): string {
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60);
  const r = m % 60;
  return r ? `${h} h ${r} min` : `${h} h`;
}
