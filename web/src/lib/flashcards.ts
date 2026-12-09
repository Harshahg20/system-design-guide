import { useCallback, useEffect, useMemo, useState } from 'react';
import type { Flashcard } from '@/types';
import { useStore } from './storage';

let promise: Promise<Flashcard[]> | null = null;
export const loadCards = (): Promise<Flashcard[]> => (promise ??= import('@/generated/flashcards.json').then((m) => m.default as unknown as Flashcard[]));

export function useCards(): Flashcard[] | null {
  const [cards, setCards] = useState<Flashcard[] | null>(null);
  useEffect(() => { loadCards().then(setCards); }, []);
  return cards;
}

export interface CardState { box: 1 | 2 | 3 | 4 | 5; due: number }
export type Rating = 'again' | 'good' | 'easy';
const DAY = 86_400_000;
const INTERVAL_DAYS = [0, 0, 1, 3, 7, 21];

/** Leitner boxes: Again resets to box 1, Good advances one box, Easy advances two. */
export function useLeitner() {
  const [state, setState] = useStore<Record<string, CardState>>('leitner', {});
  const rate = useCallback((id: string, r: Rating) => {
    setState((p) => {
      const cur = p[id]?.box ?? 1;
      const box = (r === 'again' ? 1 : Math.min(5, cur + (r === 'easy' ? 2 : 1))) as CardState['box'];
      return { ...p, [id]: { box, due: Date.now() + (r === 'again' ? 0 : INTERVAL_DAYS[box] * DAY) } };
    });
  }, [setState]);
  const reset = useCallback(() => setState({}), [setState]);
  return { state, rate, reset };
}

export function useLeitnerStats(cards: Flashcard[] | null, state: Record<string, CardState>) {
  return useMemo(() => {
    const boxes = [0, 0, 0, 0, 0];
    let seen = 0, due = 0;
    const now = Date.now();
    for (const c of cards ?? []) {
      const st = state[c.id];
      if (!st) continue;
      seen++; boxes[st.box - 1]++;
      if (st.due <= now) due++;
    }
    return { total: cards?.length ?? 0, seen, due, boxes, mastered: boxes[4] };
  }, [cards, state]);
}
