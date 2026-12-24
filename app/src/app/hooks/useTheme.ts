import { useEffect, useState } from 'react';

export type Theme = 'auto' | 'light' | 'dark';
const KEY = 'madame-theme-choice';

/** Light by default; "auto" (follow the system) and "dark" are chosen with the theme button and remembered. */
export function useTheme() {
  const [theme, setTheme] = useState<Theme>(() => { try { return (localStorage.getItem(KEY) as Theme) || 'light'; } catch { return 'light'; } });
  useEffect(() => {
    if (theme === 'auto') document.documentElement.removeAttribute('data-theme');
    else document.documentElement.setAttribute('data-theme', theme);
    try { localStorage.setItem(KEY, theme); } catch { /* private mode */ }
  }, [theme]);
  const next = () => setTheme((t) => (t === 'light' ? 'dark' : t === 'dark' ? 'auto' : 'light'));
  return { theme, next };
}
