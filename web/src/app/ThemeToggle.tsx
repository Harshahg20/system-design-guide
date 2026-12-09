import { Monitor, Moon, Sun } from 'lucide-react';
import { useTheme } from '@/lib/theme';
import s from './AppShell.module.css';

const META = { system: { Icon: Monitor, label: 'System' }, light: { Icon: Sun, label: 'Light' }, dark: { Icon: Moon, label: 'Dark' } } as const;

export function ThemeToggle() {
  const { pref, cycle } = useTheme();
  const { Icon, label } = META[pref];
  return (
    <button className={s.iconBtn} onClick={cycle} aria-label={`Theme: ${label}. Activate to change.`} title={`Theme: ${label}`}>
      <Icon size={18} aria-hidden />
    </button>
  );
}
