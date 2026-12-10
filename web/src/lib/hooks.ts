import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import type { ListQuery } from '@notes/shared';

export function useOnline(): boolean {
  const [online, setOnline] = useState(() => navigator.onLine);
  useEffect(() => {
    const on = () => setOnline(true);
    const off = () => setOnline(false);
    window.addEventListener('online', on);
    window.addEventListener('offline', off);
    return () => {
      window.removeEventListener('online', on);
      window.removeEventListener('offline', off);
    };
  }, []);
  return online;
}

export function useIsMobile(): boolean {
  const query = '(max-width: 860px)';
  const [mobile, setMobile] = useState(() => window.matchMedia(query).matches);
  useEffect(() => {
    const m = window.matchMedia(query);
    const on = () => setMobile(m.matches);
    m.addEventListener('change', on);
    return () => m.removeEventListener('change', on);
  }, []);
  return mobile;
}

/** The list filter lives in the URL (?view=snippets&folder=..&tag=..&q=..), so links and Back work. */
export function useListQuery(): { query: Partial<ListQuery>; search: string } {
  const [params] = useSearchParams();
  return useMemo(() => {
    const view = params.get('view');
    const query: Partial<ListQuery> = {
      view: view === 'notes' || view === 'snippets' || view === 'pinned' ? view : 'all',
      folder: params.get('folder') ?? undefined,
      tag: params.get('tag') ?? undefined,
      q: params.get('q') ?? undefined,
    };
    return { query, search: params.toString() ? `?${params.toString()}` : '' };
  }, [params]);
}

export function useDebounced<T>(value: T, ms: number): T {
  const [v, setV] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setV(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return v;
}
