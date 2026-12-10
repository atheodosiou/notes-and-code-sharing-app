import { useCallback, useEffect } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { Settings, SettingsPatch } from '@notes/shared';
import { useToast } from '../components/Toaster';
import { api } from './api';
import { applyPrefs, getPrefs } from './prefs';
import { keys } from './queries';

/** Loads the settings and applies them; picks up changes made on another device. */
export function useSettingsSync() {
  const { data } = useQuery({ queryKey: keys.settings, queryFn: api.settings, refetchOnWindowFocus: 'always' });
  useEffect(() => {
    if (data) applyPrefs(data);
  }, [data]);
  return data;
}

/** Changes show at once; the server is told in the background. */
export function useSaveSettings() {
  const qc = useQueryClient();
  const toast = useToast();
  return useCallback(
    (patch: SettingsPatch) => {
      const next = { ...getPrefs(), ...patch } as Settings;
      void qc.cancelQueries({ queryKey: keys.settings });
      qc.setQueryData(keys.settings, next);
      applyPrefs(next);
      api.saveSettings(patch).then(
        () => {
          // Lists whose contents depend on how long things are kept.
          if (patch.clipHours !== undefined) void qc.invalidateQueries({ queryKey: keys.clips });
        },
        () => {
          toast('Could not save the setting', { icon: 'none' });
          void qc.invalidateQueries({ queryKey: keys.settings });
        },
      );
    },
    [qc, toast],
  );
}
