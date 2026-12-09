import { useCallback, useEffect, useSyncExternalStore } from 'react';

const NS = 'sds:';
const listeners = new Map<string, Set<() => void>>();

function read<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(NS + key);
    return raw == null ? fallback : (JSON.parse(raw) as T);
  } catch {
    return fallback;
  }
}

const snapshots = new Map<string, { raw: string | null; value: unknown }>();
function getSnapshot<T>(key: string, fallback: T): T {
  const raw = (() => { try { return localStorage.getItem(NS + key); } catch { return null; } })();
  const prev = snapshots.get(key);
  if (prev && prev.raw === raw) return prev.value as T;
  const value = raw == null ? fallback : read<T>(key, fallback);
  snapshots.set(key, { raw, value });
  return value;
}

function emit(key: string) { listeners.get(key)?.forEach((l) => l()); }

export function writeStore<T>(key: string, value: T) {
  try { localStorage.setItem(NS + key, JSON.stringify(value)); } catch { /* quota / private mode */ }
  emit(key);
}

/** Persistent, cross-tab synchronised state backed by localStorage. */
export function useStore<T>(key: string, fallback: T): [T, (v: T | ((p: T) => T)) => void] {
  const subscribe = useCallback((cb: () => void) => {
    if (!listeners.has(key)) listeners.set(key, new Set());
    listeners.get(key)!.add(cb);
    return () => listeners.get(key)!.delete(cb);
  }, [key]);
  const value = useSyncExternalStore(subscribe, () => getSnapshot(key, fallback), () => fallback);
  useEffect(() => {
    const onStorage = (e: StorageEvent) => { if (e.key === NS + key) emit(key); };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, [key]);
  const set = useCallback((v: T | ((p: T) => T)) => {
    const next = typeof v === 'function' ? (v as (p: T) => T)(getSnapshot(key, fallback)) : v;
    writeStore(key, next);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return [value, set];
}

export const clearAllStores = () => {
  Object.keys(localStorage).filter((k) => k.startsWith(NS)).forEach((k) => localStorage.removeItem(k));
  snapshots.clear();
  listeners.forEach((_, k) => emit(k));
};
