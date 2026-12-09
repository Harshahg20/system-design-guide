export type DocKind = 'readme' | 'concept' | 'case-study' | 'lld-problem' | 'pattern' | 'qa' | 'guide';
export type Difficulty = 'easy' | 'medium' | 'hard';

export interface Heading { depth: number; text: string; slug: string }

export interface DocMeta {
  id: string;
  title: string;
  kind: DocKind;
  track: string | null;
  module: string | null;
  order: number;
  minutes: number;
  words: number;
  difficulty: Difficulty | null;
  reportedAt: string | null;
  summary: string;
  headings: Heading[];
}

export interface ModuleMeta {
  id: string;
  track: string;
  number: number;
  title: string;
  description: string;
  docs: string[];
  readme: string | null;
  minutes: number;
}

export interface TrackMeta { id: string; title: string; tagline: string; modules: string[] }

export interface Manifest {
  generatedAt: string;
  tracks: TrackMeta[];
  modules: Record<string, ModuleMeta>;
  docs: Record<string, DocMeta>;
}

export interface SearchRecord { id: string; doc: string; title: string; heading: string; text: string }

export interface Flashcard {
  id: string; doc: string; section: string; level: 1 | 2 | 3; q: string; a: string; deep: string | null;
}
