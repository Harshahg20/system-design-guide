export const cx = (...a: Array<string | false | null | undefined>) => a.filter(Boolean).join(' ');
export const pct = (n: number, d: number) => (d ? Math.round((n / d) * 100) : 0);
export const kindLabel: Record<string, string> = {
  readme: 'Overview', concept: 'Concept', 'case-study': 'Case study', 'lld-problem': 'LLD problem', pattern: 'Pattern', qa: 'Q&A', guide: 'Guide',
};
export const diffLabel: Record<string, string> = { easy: 'Easy', medium: 'Medium', hard: 'Hard' };
