import { useCallback, useSyncExternalStore } from 'react';
import { subscribePrefs } from './prefs';
import { useSaveSettings } from './settings';

const isDark = () => document.documentElement.dataset.theme === 'dark';

/** The one-button theme switch. The choice is saved with the user's settings. */
export function useTheme() {
  const dark = useSyncExternalStore(subscribePrefs, isDark);
  const save = useSaveSettings();
  /** Flips between light and dark. */
  const toggle = useCallback(() => save({ theme: isDark() ? 'light' : 'dark' }), [save]);
  return { dark, toggle };
}
