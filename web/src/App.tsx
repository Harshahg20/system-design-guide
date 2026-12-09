import { lazy, Suspense } from 'react';
import { Route, Routes } from 'react-router-dom';
import { AppShell } from '@/app/AppShell';
import { HomePage } from '@/features/home/HomePage';
import { NotFound } from '@/app/NotFound';

const DocPage = lazy(() => import('@/features/docs/DocPage'));
const ModulePage = lazy(() => import('@/features/module/ModulePage'));
const TrackPage = lazy(() => import('@/features/module/TrackPage'));
const LabsPage = lazy(() => import('@/features/labs/LabsPage'));
const LabPage = lazy(() => import('@/features/labs/LabPage'));
const FlashcardsPage = lazy(() => import('@/features/flashcards/FlashcardsPage'));
const ProgressPage = lazy(() => import('@/features/progress/ProgressPage'));

export default function App() {
  return (
    <AppShell>
      <Suspense fallback={<div className="page-enter" aria-busy="true" style={{ padding: 'var(--s-12) 0', color: 'var(--c-muted)' }}>Loading…</div>}>
        <Routes>
          <Route path="/" element={<HomePage />} />
          <Route path="/track/:track" element={<TrackPage />} />
          <Route path="/module/*" element={<ModulePage />} />
          <Route path="/doc/*" element={<DocPage />} />
          <Route path="/labs" element={<LabsPage />} />
          <Route path="/labs/:id" element={<LabPage />} />
          <Route path="/flashcards" element={<FlashcardsPage />} />
          <Route path="/progress" element={<ProgressPage />} />
          <Route path="*" element={<NotFound />} />
        </Routes>
      </Suspense>
    </AppShell>
  );
}
