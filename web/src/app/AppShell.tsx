import { useEffect, useState, type ReactNode } from 'react';
import { Link, NavLink, useLocation } from 'react-router-dom';
import { FlaskConical, Layers, LineChart, Menu, Search, X } from 'lucide-react';
import { Sidebar } from './Sidebar';
import { ThemeToggle } from './ThemeToggle';
import { CommandPalette } from './CommandPalette';
import { useAccent } from './useAccent';
import { Kbd } from '@/components/ui';
import s from './AppShell.module.css';

function Logo() {
  return (
    <svg className={s.logo} viewBox="0 0 32 32" aria-hidden>
      <rect width="32" height="32" rx="8" fill="var(--accent-solid)" />
      <g fill="none" stroke="#fff" strokeWidth="2" strokeLinecap="round">
        <rect x="7" y="7" width="7" height="7" rx="1.5" /><rect x="18" y="7" width="7" height="7" rx="1.5" /><rect x="12.5" y="18" width="7" height="7" rx="1.5" />
        <path d="M10.5 14v2.5h11V14M16 16.5V18" />
      </g>
    </svg>
  );
}

export function AppShell({ children }: { children: ReactNode }) {
  const [drawer, setDrawer] = useState(false);
  const [palette, setPalette] = useState(false);
  const accent = useAccent();
  const { pathname } = useLocation();

  useEffect(() => { setDrawer(false); }, [pathname]);
  useEffect(() => { window.scrollTo({ top: 0 }); }, [pathname]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      const typing = t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable);
      if ((e.key === 'k' && (e.metaKey || e.ctrlKey)) || (e.key === '/' && !typing)) { e.preventDefault(); setPalette(true); }
      if (e.key === 'Escape') setDrawer(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  return (
    <div className={s.shell} data-module={accent}>
      <a className="skip-link" href="#main">Skip to content</a>
      <header className={s.topbar} role="banner">
        <button className={`${s.iconBtn} ${s.menuBtn}`} aria-label={drawer ? 'Close navigation' : 'Open navigation'} aria-expanded={drawer} aria-controls="sidebar" onClick={() => setDrawer((d) => !d)}>
          {drawer ? <X size={20} /> : <Menu size={20} />}
        </button>
        <Link to="/" className={s.brand} aria-label="System Design Studio, home"><Logo /><span>System Design <span className={s.brandSub}>Studio</span></span></Link>
        <button className={s.searchBtn} onClick={() => setPalette(true)} aria-label="Search the guidebook" aria-keyshortcuts="Control+K Meta+K /">
          <Search size={16} aria-hidden /><span>Search topics, questions, patterns…</span><Kbd>/</Kbd>
        </button>
        <div className={s.spacer} />
        <nav className={s.nav} aria-label="Primary">
          <NavLink to="/labs" className={s.navLink}><FlaskConical size={16} aria-hidden />Labs</NavLink>
          <NavLink to="/flashcards" className={s.navLink}><Layers size={16} aria-hidden />Flashcards</NavLink>
          <NavLink to="/progress" className={s.navLink}><LineChart size={16} aria-hidden />Progress</NavLink>
        </nav>
        <ThemeToggle />
      </header>

      <div className={s.scrim} data-open={drawer} onClick={() => setDrawer(false)} aria-hidden />
      <aside id="sidebar" className={s.sidebar} data-open={drawer} aria-label="Guidebook navigation">
        <Sidebar />
      </aside>

      <main id="main" className={s.main} tabIndex={-1}>
        <div className={s.page}>{children}</div>
      </main>

      {palette && <CommandPalette onClose={() => setPalette(false)} />}
    </div>
  );
}
