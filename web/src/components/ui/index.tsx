import { forwardRef, useId } from 'react';
import type { ButtonHTMLAttributes, ReactNode, InputHTMLAttributes, SelectHTMLAttributes } from 'react';
import s from './ui.module.css';
import { cx } from '@/lib/format';

/* ── Button ─────────────────────────────────────────────── */
type BtnProps = ButtonHTMLAttributes<HTMLButtonElement> & { variant?: 'default' | 'primary' | 'ghost'; size?: 'md' | 'sm'; icon?: boolean };
export const Button = forwardRef<HTMLButtonElement, BtnProps>(function Button({ variant = 'default', size = 'md', icon, className, type = 'button', ...p }, ref) {
  return <button ref={ref} type={type} className={cx(s.btn, variant === 'primary' && s.primary, variant === 'ghost' && s.ghost, size === 'sm' && s.sm, icon && s.icon, className)} {...p} />;
});
export const btnClass = (variant: 'default' | 'primary' | 'ghost' = 'default', size: 'md' | 'sm' = 'md') => cx(s.btn, variant === 'primary' && s.primary, variant === 'ghost' && s.ghost, size === 'sm' && s.sm);

/* ── Badge ──────────────────────────────────────────────── */
export const Badge = ({ children, tone = 'accent', dot, className }: { children: ReactNode; tone?: 'accent' | 'neutral'; dot?: boolean; className?: string }) => (
  <span className={cx(s.badge, tone === 'neutral' && s.neutral, className)}>{dot && <span className={s.dot} aria-hidden />}{children}</span>
);

/* ── Card / Panel ───────────────────────────────────────── */
export const Card = ({ children, interactive, pad = true, className }: { children: ReactNode; interactive?: boolean; pad?: boolean; className?: string }) => (
  <div className={cx(s.card, interactive && s.interactive, pad && s.pad, className)}>{children}</div>
);
export const Panel = ({ title, actions, children, className }: { title?: ReactNode; actions?: ReactNode; children: ReactNode; className?: string }) => (
  <section className={cx(s.panel, className)}>
    {(title || actions) && <header className={s.panelHead}><h3 className={s.panelTitle}>{title}</h3>{actions && <div className={s.row}>{actions}</div>}</header>}
    <div className={s.panelBody}>{children}</div>
  </section>
);

/* ── Segmented control (radiogroup) ─────────────────────── */
export function Segmented<T extends string>({ value, onChange, options, label }: { value: T; onChange: (v: T) => void; options: Array<{ value: T; label: ReactNode }>; label: string }) {
  return (
    <div className={s.segmented} role="radiogroup" aria-label={label}>
      {options.map((o) => (
        <button key={o.value} type="button" role="radio" aria-checked={o.value === value} className={s.segBtn} onClick={() => onChange(o.value)}>{o.label}</button>
      ))}
    </div>
  );
}

/* ── Fields ─────────────────────────────────────────────── */
interface FieldShell { label: string; hint?: string; display?: ReactNode }
export function Slider({ label, hint, display, value, min, max, step = 1, onChange, ...rest }: FieldShell & { value: number; min: number; max: number; step?: number; onChange: (v: number) => void } & Omit<InputHTMLAttributes<HTMLInputElement>, 'onChange' | 'value' | 'min' | 'max' | 'step'>) {
  const id = useId();
  return (
    <div className={s.field}>
      <label htmlFor={id} className={s.label}><span>{label}</span><span className={s.value}>{display ?? value}</span></label>
      <input id={id} type="range" className={s.range} min={min} max={max} step={step} value={value} onChange={(e) => onChange(Number(e.target.value))} {...rest} />
      {hint && <span className={s.hint}>{hint}</span>}
    </div>
  );
}
export function NumberField({ label, hint, value, onChange, min, max, step, suffix }: FieldShell & { value: number; onChange: (v: number) => void; min?: number; max?: number; step?: number; suffix?: string }) {
  const id = useId();
  return (
    <div className={s.field}>
      <label htmlFor={id} className={s.label}><span>{label}</span>{suffix && <span className={s.hint}>{suffix}</span>}</label>
      <input id={id} className={s.input} type="number" inputMode="decimal" value={Number.isFinite(value) ? value : ''} min={min} max={max} step={step}
        onChange={(e) => onChange(e.target.value === '' ? NaN : Number(e.target.value))} />
      {hint && <span className={s.hint}>{hint}</span>}
    </div>
  );
}
export function SelectField<T extends string>({ label, hint, value, onChange, options, ...rest }: FieldShell & { value: T; onChange: (v: T) => void; options: Array<{ value: T; label: string }> } & Omit<SelectHTMLAttributes<HTMLSelectElement>, 'onChange' | 'value'>) {
  const id = useId();
  return (
    <div className={s.field}>
      <label htmlFor={id} className={s.label}><span>{label}</span></label>
      <select id={id} className={s.input} value={value} onChange={(e) => onChange(e.target.value as T)} {...rest}>
        {options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
      </select>
      {hint && <span className={s.hint}>{hint}</span>}
    </div>
  );
}

/* ── Stat ───────────────────────────────────────────────── */
export const Stat = ({ label, value, sub, accent }: { label: string; value: ReactNode; sub?: ReactNode; accent?: boolean }) => (
  <div className={s.stat}><span className={s.statLabel}>{label}</span><span className={cx(s.statValue, accent && s.accentVal)}>{value}</span>{sub && <span className={s.statSub}>{sub}</span>}</div>
);

/* ── Progress ───────────────────────────────────────────── */
export const ProgressBar = ({ value, label }: { value: number; label?: string }) => (
  <div className={s.bar} role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(value)} aria-label={label}>
    <div className={s.barFill} style={{ width: `${Math.max(0, Math.min(100, value))}%` }} />
  </div>
);
export function ProgressRing({ value, size = 64, stroke = 6, label }: { value: number; size?: number; stroke?: number; label?: string }) {
  const r = (size - stroke) / 2, c = 2 * Math.PI * r;
  return (
    <svg width={size} height={size} role="img" aria-label={label ?? `${Math.round(value)}% complete`}>
      <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--c-border)" strokeWidth={stroke} />
      <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--accent-solid)" strokeWidth={stroke} strokeLinecap="round"
        strokeDasharray={c} strokeDashoffset={c * (1 - value / 100)} transform={`rotate(-90 ${size / 2} ${size / 2})`} style={{ transition: 'stroke-dashoffset 320ms var(--ease)' }} />
      <text x="50%" y="50%" dominantBaseline="central" textAnchor="middle" fontSize={size * 0.26} fontWeight={700} fill="var(--c-text)" style={{ fontVariantNumeric: 'tabular-nums' }}>{Math.round(value)}%</text>
    </svg>
  );
}

export const Kbd = ({ children }: { children: ReactNode }) => <kbd className={s.kbd}>{children}</kbd>;
export const Grid = ({ children, min = 240, className }: { children: ReactNode; min?: number; className?: string }) => (
  <div className={cx(s.grid, className)} style={{ gridTemplateColumns: `repeat(auto-fill, minmax(min(100%, ${min}px), 1fr))` }}>{children}</div>
);
export const Row = ({ children, className }: { children: ReactNode; className?: string }) => <div className={cx(s.row, className)}>{children}</div>;
export const Empty = ({ children }: { children: ReactNode }) => <div className={s.empty}>{children}</div>;
