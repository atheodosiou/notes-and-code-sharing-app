import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { ItemPatch, ListQuery } from '@notes/shared';
import { api } from './api';

export const keys = {
  me: ['me'] as const,
  counts: ['counts'] as const,
  tags: ['tags'] as const,
  folders: ['folders'] as const,
  items: (q: Partial<ListQuery>) => ['items', q] as const,
  item: (id: string) => ['item', id] as const,
  clips: ['clips'] as const,
  settings: ['settings'] as const,
  liveSessions: ['live'] as const,
  liveSession: (id: string) => ['live', id] as const,
  shares: (itemId?: string) => ['shares', itemId ?? 'all'] as const,
};

export const useMe = () => useQuery({ queryKey: keys.me, queryFn: api.me, staleTime: Infinity });
export const useCounts = () => useQuery({ queryKey: keys.counts, queryFn: api.counts });
export const useTags = () => useQuery({ queryKey: keys.tags, queryFn: api.tags });
export const useFolders = () => useQuery({ queryKey: keys.folders, queryFn: api.folders });
export const useItems = (q: Partial<ListQuery>) =>
  useQuery({ queryKey: keys.items(q), queryFn: () => api.items(q), placeholderData: (prev) => prev });
export const useItem = (id: string | undefined) =>
  useQuery({ queryKey: keys.item(id ?? ''), queryFn: () => api.item(id!), enabled: !!id, retry: (n, e) => (e as { status?: number }).status !== 404 && n < 2 });

/** Quick paste: every 10s while the page is visible, and when you come back to it. */
export const useClips = () => useQuery({ queryKey: keys.clips, queryFn: api.clips, refetchInterval: 10_000, refetchOnWindowFocus: 'always' });

export const useShares = (itemId?: string) => useQuery({ queryKey: keys.shares(itemId), queryFn: () => api.shares(itemId), staleTime: 0 });

/** Everything a change can affect: lists, counts, folders, tags, share links. */
export function useRefreshAll() {
  const qc = useQueryClient();
  return () => {
    void qc.invalidateQueries({ queryKey: ['items'] });
    void qc.invalidateQueries({ queryKey: keys.counts });
    void qc.invalidateQueries({ queryKey: keys.folders });
    void qc.invalidateQueries({ queryKey: keys.tags });
    void qc.invalidateQueries({ queryKey: ['shares'] });
  };
}

export function usePatchItem() {
  const qc = useQueryClient();
  const refresh = useRefreshAll();
  return useMutation({
    mutationFn: ({ id, patch }: { id: string; patch: ItemPatch }) => api.patchItem(id, patch),
    onSuccess: (item) => {
      qc.setQueryData(keys.item(item.id), item);
      refresh();
    },
  });
}
