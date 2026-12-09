import type { ReactNode } from 'react';
import { Panel } from '@/components/ui';
import s from './LabLayout.module.css';

/**
 * Standard lab frame. Every lab uses this so alignment, spacing and responsive behaviour are identical.
 *  controls : inputs (rendered in a sticky left column, collapses above the viz on mobile)
 *  stats    : row of <Stat/> tiles (optional)
 *  children : the visualisation panel(s)
 *  tryThis  : 2–4 guided experiments, each a short sentence
 *  insight  : "why this matters in interviews" note
 */
export function LabLayout({ controls, stats, children, tryThis, insight }: { controls: ReactNode; stats?: ReactNode; children: ReactNode; tryThis?: string[]; insight?: ReactNode }) {
  return (
    <div className={s.wrap}>
      <div className={s.main}>
        <aside className={s.controls} aria-label="Controls">
          <Panel title="Controls">{controls}</Panel>
          {tryThis && tryThis.length > 0 && (
            <Panel title="Try this">
              <ol className={s.try}>{tryThis.map((t, i) => <li key={i} data-n={i + 1}>{t}</li>)}</ol>
            </Panel>
          )}
        </aside>
        <div className={s.viz}>
          {stats && <div className={s.stats} aria-live="polite">{stats}</div>}
          {children}
          {insight && <Panel title="Interview takeaway"><p className={s.note}>{insight}</p></Panel>}
        </div>
      </div>
    </div>
  );
}
