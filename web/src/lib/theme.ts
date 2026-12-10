import { useCallback, useSyncExternalStore } from 'react';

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

// One store for the whole app, so every theme button shows the same thing.
let pref = read();
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((fn) => fn());

media().addEventListener('change', () => {
  if (pref !== 'system') return;
  apply('system');
  emit();
});

const subscribe = (fn: () => void) => {
  listeners.add(fn);
  return () => listeners.delete(fn);
};
const isDark = () => document.documentElement.dataset.theme === 'dark';

/** Theme is kept per device, so work and home can differ. */
export function useTheme() {
  const current = useSyncExternalStore(subscribe, () => pref);
  const dark = useSyncExternalStore(subscribe, isDark);

  const set = useCallback((p: ThemePref) => {
    try {
      localStorage.setItem(KEY, p);
    } catch {
      /* ignore */
    }
    pref = p;
    apply(p);
    emit();
  }, []);

  /** One button: flips between light and dark. */
  const toggle = useCallback(() => set(isDark() ? 'light' : 'dark'), [set]);
  return { pref: current, dark, set, toggle };
}
