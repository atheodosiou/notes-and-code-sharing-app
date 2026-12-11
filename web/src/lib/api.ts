import type {
  Clip,
  ConflictBody,
  Counts,
  Folder,
  FolderInput,
  Item,
  ImportResult,
  ItemInput,
  ItemPatch,
  ItemSummary,
  ItemUpdate,
  ListQuery,
  LiveGuestAction,
  LiveGuestView,
  LiveInput,
  LivePatch,
  LiveSave,
  LiveSession,
  LiveSessionDetail,
  Me,
  PublicShare,
  ShareInput,
  Settings,
  SettingsPatch,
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

async function request<T>(method: string, url: string, body?: unknown, extra?: Record<string, string>): Promise<T> {
  let res: Response;
  try {
    res = await fetch(url, {
      method,
      headers: {
        ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        'X-Device-Name': encodeURIComponent(getDeviceName()),
        ...extra,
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
  usage: () => request<{ used: number; limit: number }>('GET', '/api/account/usage'),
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
  deleteClip: (id: string) => request<void>('DELETE', `/api/clips/${id}`),
  clearClips: () => request<{ deleted: number }>('DELETE', '/api/clips'),

  shares: (itemId?: string) => request<ShareLink[]>('GET', itemId ? `/api/shares?item=${encodeURIComponent(itemId)}` : '/api/shares'),
  createShare: (itemId: string, input: ShareInput) => request<ShareLink>('POST', `/api/items/${itemId}/share`, input),
  updateShare: (id: string, input: SharePatch) => request<ShareLink>('PATCH', `/api/shares/${id}`, input),
  renewShare: (id: string) => request<ShareLink>('POST', `/api/shares/${id}/renew`),
  removeShare: (id: string) => request<void>('DELETE', `/api/shares/${id}`),
  stopAllShares: () => request<{ stopped: number }>('DELETE', '/api/shares'),
  publicShare: (token: string) => request<PublicShare>('GET', `/api/public/s/${encodeURIComponent(token)}`),

  settings: () => request<Settings>('GET', '/api/settings'),
  saveSettings: (patch: SettingsPatch) => request<Settings>('PATCH', '/api/settings', patch),

  importFiles: (files: { name: string; content: string }[]) => request<ImportResult>('POST', '/api/import', { files }),

  liveSessions: () => request<LiveSession[]>('GET', '/api/live'),
  liveSession: (id: string) => request<LiveSessionDetail>('GET', `/api/live/${id}`),
  startLive: (input: LiveInput) => request<LiveSession>('POST', '/api/live', input),
  updateLive: (id: string, input: LivePatch) => request<LiveSession>('PATCH', `/api/live/${id}`, input),
  liveTicket: (id: string) => request<{ token: string }>('POST', `/api/live/${id}/ticket`),
  liveGuest: (id: string, guest: string, action: LiveGuestAction) => request<LiveSessionDetail>('POST', `/api/live/${id}/guests/${guest}`, { action }),
  saveLive: (id: string, input: LiveSave) => request<Item>('POST', `/api/live/${id}/save`, input),
  endLive: (id: string) => request<void>('DELETE', `/api/live/${id}`),
  liveJoin: (id: string, name: string) => request<{ guestId: string; token: string }>('POST', `/api/public/live/${encodeURIComponent(id)}/join`, { name }),
  liveMe: (id: string, token: string) => request<LiveGuestView>('GET', `/api/public/live/${encodeURIComponent(id)}/me`, undefined, { 'X-Guest-Token': token }),

  emptyTrash: () => request<{ deleted: number }>('DELETE', '/api/trash'),
};
