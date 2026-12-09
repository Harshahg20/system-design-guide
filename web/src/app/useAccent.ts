import { useLocation } from 'react-router-dom';
import { accentKey } from '@/lib/content';
import { getLab } from '@/features/labs/registry';

/** Palette scope for the current route (drives --accent* via [data-module]). */
export function useAccent(): string {
  const { pathname } = useLocation();
  if (pathname.startsWith('/doc/')) return accentKey(decodeURIComponent(pathname.slice(5)));
  if (pathname.startsWith('/module/')) return accentKey(decodeURIComponent(pathname.slice(8)));
  if (pathname.startsWith('/track/')) return accentKey(pathname.slice(7));
  if (pathname.startsWith('/labs/')) return getLab(pathname.slice(6))?.module ?? 'labs';
  if (pathname.startsWith('/labs')) return 'labs';
  if (pathname.startsWith('/flashcards')) return 'flashcards';
  if (pathname.startsWith('/progress')) return 'progress';
  return 'home';
}
