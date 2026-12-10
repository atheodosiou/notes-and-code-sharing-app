import { useSyncExternalStore } from 'react';
import { DEFAULT_SETTINGS, settingsSchema, type Settings } from '@notes/shared';

/**
 * The user's settings as the screens use them. The server holds the real ones;
 * the copy in this browser is only there so the first paint already looks right.
 * Guest pages never load settings and simply get the defaults or this copy.
 */
const KEY = 'notes.settings';

function cached(): Settings {
  try {
    const parsed = settingsSchema.safeParse(JSON.parse(localStorage.getItem(KEY) ?? '{}'));
    return parsed.success ? parsed.data : DEFAULT_SETTINGS;
  } catch {
    return DEFAULT_SETTINGS;
  }
}

let prefs = cached();
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((fn) => fn());
const media = () => window.matchMedia('(prefers-color-scheme: dark)');

function paint() {
  const dark = prefs.theme === 'dark' || (prefs.theme === 'system' && media().matches);
  const root = document.documentElement;
  root.dataset.theme = dark ? 'dark' : 'light';
  root.dataset.textSize = prefs.textSize;
}

media().addEventListener('change', () => {
  paint();
  emit();
});
paint();

export function applyPrefs(next: Settings) {
  prefs = next;
  try {
    localStorage.setItem(KEY, JSON.stringify(next));
  } catch {
    /* ignore */
  }
  paint();
  emit();
}

export const getPrefs = () => prefs;
export const subscribePrefs = (fn: () => void) => {
  listeners.add(fn);
  return () => listeners.delete(fn);
};
export const usePrefs = () => useSyncExternalStore(subscribePrefs, getPrefs);
