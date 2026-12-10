import { useCallback, useEffect, useState } from 'react';

export type ThemePref = 'light' | 'dark' | 'system';
const KEY = 'notes.theme';

function read(): ThemePref {
  try {
    const v = localStorage.getItem(KEY);
    return v === 'light' || v === 'dark' ? v : 'system';
  } catch {
    return 'system';
  }
}

const media = () => window.matchMedia('(prefers-color-scheme: dark)');
const apply = (pref: ThemePref) => {
  const dark = pref === 'dark' || (pref === 'system' && media().matches);
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
};

/** Theme is kept per device, so work and home can differ. */
export function useTheme() {
  const [pref, setPref] = useState<ThemePref>(read);
  const [dark, setDark] = useState(() => document.documentElement.dataset.theme === 'dark');

  useEffect(() => {
    apply(pref);
    setDark(document.documentElement.dataset.theme === 'dark');
    const m = media();
    const onChange = () => {
      if (pref === 'system') {
        apply('system');
        setDark(m.matches);
      }
    };
    m.addEventListener('change', onChange);
    return () => m.removeEventListener('change', onChange);
  }, [pref]);

  const set = useCallback((p: ThemePref) => {
    try {
      localStorage.setItem(KEY, p);
    } catch {
      /* ignore */
    }
    setPref(p);
  }, []);

  /** One button: flips between light and dark. */
  const toggle = useCallback(() => set(dark ? 'light' : 'dark'), [dark, set]);
  return { pref, dark, set, toggle };
}
