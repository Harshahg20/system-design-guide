import { useCallback, useEffect } from 'react';
import { useStore } from './storage';

export type ThemePref = 'system' | 'light' | 'dark';

const apply = (pref: ThemePref) => {
  const dark = pref === 'dark' || (pref === 'system' && matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.setAttribute('data-theme', dark ? 'dark' : 'light');
  document.dispatchEvent(new CustomEvent('themechange', { detail: dark ? 'dark' : 'light' }));
};

export function useTheme() {
  const [pref, setPref] = useStore<ThemePref>('theme', 'system');
  useEffect(() => {
    apply(pref);
    if (pref !== 'system') return;
    const mq = matchMedia('(prefers-color-scheme: dark)');
    const on = () => apply('system');
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, [pref]);
  const cycle = useCallback(() => setPref((p) => (p === 'system' ? 'light' : p === 'light' ? 'dark' : 'system')), [setPref]);
  return { pref, setPref, cycle };
}

export const currentTheme = (): 'light' | 'dark' => (document.documentElement.getAttribute('data-theme') === 'dark' ? 'dark' : 'light');
