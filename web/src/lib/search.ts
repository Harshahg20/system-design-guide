import MiniSearch from 'minisearch';
import type { SearchRecord } from '@/types';

let ready: Promise<MiniSearch<SearchRecord>> | null = null;

/** Lazily loads the (≈3 MB) section index only when search is first opened. */
export function getSearch(): Promise<MiniSearch<SearchRecord>> {
  ready ??= import('@/generated/search.json').then((m) => {
    const ms = new MiniSearch<SearchRecord>({
      fields: ['title', 'heading', 'text'],
      storeFields: ['doc', 'title', 'heading'],
      searchOptions: { boost: { title: 3, heading: 2 }, prefix: true, fuzzy: 0.15, combineWith: 'AND' },
    });
    ms.addAll(m.default as SearchRecord[]);
    return ms;
  });
  return ready;
}
