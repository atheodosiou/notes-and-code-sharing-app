import type {
  Clip,
  ConflictBody,
  Counts,
  Folder,
  FolderInput,
  Item,
  ItemInput,
  ItemPatch,
  ItemSummary,
  ItemUpdate,
  ListQuery,
  Me,
  PublicShare,
  ShareInput,
  ShareLink,
  SharePatch,
} from '@notes/shared';
import { getDeviceName } from './device';

export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
  ) {
    super(message);
  }
}

/** The item changed somewhere else since this edit started. */
export class ConflictError extends Error {
  constructor(public current: Item) {
    super('conflict');
  }
}

async function request<T>(method: string, url: string, body?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(url, {
      method,
      headers: {
        ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        'X-Device-Name': encodeURIComponent(getDeviceName()),
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
      credentials: 'same-origin',
    });
  } catch {
    throw new ApiError(0, 'offline', 'Could not reach the server');
  }
  if (res.status === 204) return undefined as T;
  const data = await res.json().catch(() => ({}));
  if (res.status === 409 && (data as ConflictBody).error === 'conflict') throw new ConflictError((data as ConflictBody).current);
  if (!res.ok) throw new ApiError(res.status, data.error ?? 'error', data.message ?? res.statusText);
  return data as T;
}

const qs = (q: Partial<ListQuery>) => {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(q)) if (v) p.set(k, String(v));
  const s = p.toString();
  return s ? `?${s}` : '';
};

export const api = {
  me: () => request<Me>('GET', '/api/me'),
  counts: () => request<Counts>('GET', '/api/counts'),
  tags: () => request<{ name: string; count: number }[]>('GET', '/api/tags'),

  folders: () => request<Folder[]>('GET', '/api/folders'),
  createFolder: (input: FolderInput) => request<Folder>('POST', '/api/folders', input),
  updateFolder: (id: string, input: Partial<FolderInput>) => request<Folder>('PATCH', `/api/folders/${id}`, input),
  deleteFolder: (id: string) => request<{ trashed: number }>('DELETE', `/api/folders/${id}`),

  items: (q: Partial<ListQuery>) => request<ItemSummary[]>('GET', `/api/items${qs(q)}`),
  item: (id: string) => request<Item>('GET', `/api/items/${id}`),
  createItem: (input: ItemInput) => request<Item>('POST', '/api/items', input),
  updateItem: (id: string, input: ItemUpdate) => request<Item>('PUT', `/api/items/${id}`, input),
  patchItem: (id: string, input: ItemPatch) => request<Item>('PATCH', `/api/items/${id}`, input),
  trashItem: (id: string) => request<Item>('DELETE', `/api/items/${id}`),
  restoreItem: (id: string) => request<Item>('POST', `/api/items/${id}/restore`),
  deleteForever: (id: string) => request<void>('DELETE', `/api/trash/${id}`),
  clips: () => request<Clip[]>('GET', '/api/clips'),
  createClip: (body: string) => request<Clip>('POST', '/api/clips', { body }),
  clearClips: () => request<{ deleted: number }>('DELETE', '/api/clips'),

  shares: (itemId?: string) => request<ShareLink[]>('GET', itemId ? `/api/shares?item=${encodeURIComponent(itemId)}` : '/api/shares'),
  createShare: (itemId: string, input: ShareInput) => request<ShareLink>('POST', `/api/items/${itemId}/share`, input),
  updateShare: (id: string, input: SharePatch) => request<ShareLink>('PATCH', `/api/shares/${id}`, input),
  renewShare: (id: string) => request<ShareLink>('POST', `/api/shares/${id}/renew`),
  removeShare: (id: string) => request<void>('DELETE', `/api/shares/${id}`),
  stopAllShares: () => request<{ stopped: number }>('DELETE', '/api/shares'),
  publicShare: (token: string) => request<PublicShare>('GET', `/api/public/s/${encodeURIComponent(token)}`),

  emptyTrash: () => request<{ deleted: number }>('DELETE', '/api/trash'),
};
