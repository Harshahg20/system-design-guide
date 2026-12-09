import { Link } from 'react-router-dom';
import { btnClass } from '@/components/ui';

export function NotFound() {
  return (
    <div className="page-enter" style={{ padding: 'var(--s-16) 0', display: 'grid', gap: 'var(--s-4)', justifyItems: 'start' }}>
      <h1 style={{ fontSize: 'var(--fs-3xl)' }}>Page not found</h1>
      <p style={{ color: 'var(--c-muted)', maxWidth: '48ch' }}>That page does not exist in the guidebook. Use search (press <kbd>/</kbd>) or head back to the start.</p>
      <Link to="/" className={btnClass('primary')}>Back to home</Link>
    </div>
  );
}
