import { useEffect, useSyncExternalStore } from 'react';
import type { Clip } from '@notes/shared';
import { useClips } from './queries';

/** When the newest clip you have looked at on this device was sent (server time). */
const KEY = 'notes.clipsSeen';
const listeners = new Set<() => void>();

const read = (): string => {
  try {
    return localStorage.getItem(KEY) ?? '';
  } catch {
    return '';
  }
};

const subscribe = (fn: () => void) => {
  listeners.add(fn);
  window.addEventListener('storage', fn);
  return () => {
    listeners.delete(fn);
    window.removeEventListener('storage', fn);
  };
};

/**
 * Clips that arrived since you last had Quick paste open here. Clips you send
 * from this device are sent from that page, so they count as already seen.
 */
export function useNewClips(): number {
  const seen = useSyncExternalStore(subscribe, read);
  const { data = [] } = useClips();
  return data.filter((c) => c.createdAt > seen).length;
}

/** Quick paste calls this: what is on screen has been seen. */
export function useMarkClipsSeen(clips: Clip[] | undefined): void {
  const newest = clips?.[0]?.createdAt;
  useEffect(() => {
    const mark = () => {
      if (!newest || document.visibilityState !== 'visible' || newest <= read()) return;
      try {
        localStorage.setItem(KEY, newest);
      } catch {
        return;
      }
      listeners.forEach((fn) => fn());
    };
    mark();
    document.addEventListener('visibilitychange', mark);
    return () => document.removeEventListener('visibilitychange', mark);
  }, [newest]);
}
