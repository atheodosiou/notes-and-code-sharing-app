import { z } from 'zod';

/** Limits shared by the API and the UI. */
export const LIMITS = {
  title: 200,
  body: 200_000,
  code: 200_000,
  blocks: 20,
  tags: 20,
  tagName: 40,
  folderName: 80,
  deviceName: 60,
  clip: 200_000,
  userName: 60,
  /** Everything one account may store: text and code, in bytes. */
  storage: 100 * 1024 * 1024,
} as const;

/** How long deleted items stay in Trash before they are removed for good. */
export const TRASH_DAYS = 30;

export const itemTypeSchema = z.enum(['note', 'snippet']);
export type ItemType = z.infer<typeof itemTypeSchema>;

export const blockSchema = z.object({
  id: z.string().min(1).max(32),
  language: z.string().max(40).default('Plain text'),
  filename: z.string().max(120).default(''),
  code: z.string().max(LIMITS.code).default(''),
});
export type Block = z.infer<typeof blockSchema>;

/** Tags are stored lower case, without the leading #. */
export const tagNameSchema = z
  .string()
  .trim()
  .transform((s) => s.replace(/^#+/, '').toLowerCase())
  .pipe(
    z
      .string()
      .min(1)
      .max(LIMITS.tagName)
      .regex(/^[\p{L}\p{N}_.+-]+$/u, 'Tags can use letters, numbers and - _ . +'),
  );

export const itemInputSchema = z.object({
  type: itemTypeSchema,
  title: z.string().trim().max(LIMITS.title).default(''),
  body: z.string().max(LIMITS.body).default(''),
  blocks: z.array(blockSchema).max(LIMITS.blocks).default([]),
  tags: z.array(tagNameSchema).max(LIMITS.tags).default([]),
  folderId: z.string().nullable().default(null),
  pinned: z.boolean().default(false),
});
export type ItemInput = z.input<typeof itemInputSchema>;

/** Full update. baseVersion is the version the client started editing from. */
export const itemUpdateSchema = itemInputSchema.extend({
  baseVersion: z.number().int().nonnegative(),
});
export type ItemUpdate = z.input<typeof itemUpdateSchema>;

/** Small changes that never conflict: pin and move. */
export const itemPatchSchema = z
  .object({
    pinned: z.boolean().optional(),
    folderId: z.string().nullable().optional(),
  })
  .refine((v) => v.pinned !== undefined || v.folderId !== undefined, 'Nothing to change');
export type ItemPatch = z.infer<typeof itemPatchSchema>;

export const folderInputSchema = z.object({
  name: z.string().trim().min(1).max(LIMITS.folderName),
  parentId: z.string().nullable().default(null),
});
export type FolderInput = z.input<typeof folderInputSchema>;

export const folderPatchSchema = z.object({
  name: z.string().trim().min(1).max(LIMITS.folderName).optional(),
  parentId: z.string().nullable().optional(),
});

export const listQuerySchema = z.object({
  view: z.enum(['all', 'notes', 'snippets', 'pinned', 'trash']).default('all'),
  folder: z.string().optional(),
  tag: z.string().optional(),
  q: z.string().max(200).optional(),
});
export type ListQuery = z.infer<typeof listQuerySchema>;

export interface Item {
  id: string;
  type: ItemType;
  title: string;
  body: string;
  blocks: Block[];
  tags: string[];
  folderId: string | null;
  pinned: boolean;
  version: number;
  createdAt: string;
  updatedAt: string;
  updatedDevice: string | null;
  deletedAt: string | null;
}

export interface ItemSummary {
  id: string;
  type: ItemType;
  title: string;
  preview: string;
  language: string | null;
  tags: string[];
  folderId: string | null;
  pinned: boolean;
  updatedAt: string;
  updatedDevice: string | null;
  deletedAt: string | null;
  /** Previous folder path, shown in Trash. */
  folderPath: string | null;
}

export interface Folder {
  id: string;
  name: string;
  parentId: string | null;
  position: number;
  count: number;
}

export interface Counts {
  all: number;
  notes: number;
  snippets: number;
  pinned: number;
  trash: number;
}

export interface Me {
  id: string;
  name: string | null;
  email: string;
  image: string | null;
  authMode: 'accounts' | 'dev';
}

/** Body of a 409 response when the item changed somewhere else. */
export interface ConflictBody {
  error: 'conflict';
  current: Item;
}

/** How long a clip stays in Quick paste. A setting in a later phase. */
export const CLIP_TTL_HOURS = 24;

export const clipInputSchema = z.object({
  body: z
    .string()
    .max(LIMITS.clip)
    .refine((s) => s.trim().length > 0, 'There is nothing to send'),
});
export type ClipInput = z.infer<typeof clipInputSchema>;

export type ClipKind = 'text' | 'code' | 'link';

export interface Clip {
  id: string;
  body: string;
  kind: ClipKind;
  /** An editor language name ("YAML", "Shell"), for code clips only. */
  language: string | null;
  device: string | null;
  createdAt: string;
  expiresAt: string;
}

export const shareLifetimeSchema = z.enum(['1h', '1d', '7d', 'never']);
export type ShareLifetime = z.infer<typeof shareLifetimeSchema>;

export const shareInputSchema = z.object({
  lifetime: shareLifetimeSchema.optional(),
  oneTime: z.boolean().default(false),
});
export type ShareInput = z.input<typeof shareInputSchema>;

export const sharePatchSchema = z
  .object({ lifetime: shareLifetimeSchema.optional(), oneTime: z.boolean().optional() })
  .refine((v) => v.lifetime !== undefined || v.oneTime !== undefined, 'Nothing to change');
export type SharePatch = z.infer<typeof sharePatchSchema>;

/** A share link as its owner sees it. */
export interface ShareLink {
  id: string;
  itemId: string;
  itemTitle: string;
  itemType: ItemType;
  folderPath: string | null;
  /** "/s/<token>". Null if this server can no longer rebuild it (its key file changed). */
  path: string | null;
  lifetime: ShareLifetime;
  oneTime: boolean;
  /** Past its time, or a one-time link that was opened. */
  expired: boolean;
  expiresAt: string | null;
  viewCount: number;
  lastViewedAt: string | null;
  createdAt: string;
}

/** Everything a guest gets. No ids, folder, device or account details. */
export interface PublicShare {
  title: string;
  type: ItemType;
  body: string;
  blocks: { language: string; filename: string; code: string }[];
  tags: string[];
  updatedAt: string;
  expiresAt: string | null;
  oneTime: boolean;
  /** The owner's display name, if one is set. */
  sharedBy: string | null;
}

export function untitled(item: { title: string; type: ItemType }): string {
  return item.title.trim() || (item.type === 'snippet' ? 'Untitled snippet' : 'Untitled note');
}

/* ---------------- live sessions ---------------- */

/** A session nobody touched for this long is removed. */
export const LIVE_IDLE_DAYS = 7;
export const LIVE_MAX_GUESTS = 20;
/** The WebSocket address. Under /api/public so guests can reach it. */
export const LIVE_WS_PATH = '/api/public/live/ws';
/** Name of the shared text inside the Yjs document. */
export const LIVE_TEXT = 'code';

export const liveInputSchema = z.object({
  /** Start from this item; without it the session starts empty. */
  itemId: z.string().max(40).optional(),
  /** Which code block of a snippet; the first one when left out. */
  blockId: z.string().max(32).optional(),
});
export type LiveInput = z.input<typeof liveInputSchema>;

export const livePatchSchema = z.object({
  title: z.string().trim().max(LIMITS.title).optional(),
  language: z.string().max(40).optional(),
  guestsCanEdit: z.boolean().optional(),
});
export type LivePatch = z.input<typeof livePatchSchema>;

export const liveGuestActionSchema = z.object({ action: z.enum(['approve', 'deny', 'remove']) });
export type LiveGuestAction = z.infer<typeof liveGuestActionSchema>['action'];

export const liveJoinSchema = z.object({ name: z.string().trim().min(1, 'Type your name').max(40) });

export const liveSaveSchema = z.object({
  to: z.enum(['new', 'original']),
  /** Overwrite the original although it changed after the session started. */
  force: z.boolean().default(false),
});
export type LiveSave = z.input<typeof liveSaveSchema>;

export type LiveGuestStatus = 'pending' | 'approved' | 'denied';

export interface LiveGuest {
  id: string;
  name: string;
  status: LiveGuestStatus;
  online: boolean;
}

export interface LiveSession {
  id: string;
  title: string;
  language: string;
  guestsCanEdit: boolean;
  /** The item it started from, while that item still exists. */
  source: { itemId: string; title: string } | null;
  createdAt: string;
  updatedAt: string;
}

export interface LiveSessionDetail extends LiveSession {
  guests: LiveGuest[];
}

/** What a guest may know about their own request. */
export interface LiveGuestView {
  status: LiveGuestStatus;
  /** Filled in only once the host lets the guest in. */
  title?: string;
  language?: string;
  canEdit?: boolean;
}

/** Sent by the server to everyone in a session. */
export type LiveMessage = { type: 'meta'; title: string; language: string; canEdit: boolean } | { type: 'ended' };

/* ---------------- settings ---------------- */

export const CLIP_HOUR_CHOICES = [1, 24, 72, 168] as const;
export const TRASH_DAY_CHOICES = [7, 30, 90] as const;
export const TAB_SIZE_CHOICES = [2, 4, 8] as const;

const oneOf = <T extends number>(choices: readonly T[]) => z.number().refine((n): n is T => (choices as readonly number[]).includes(n), 'Not one of the choices');

/** Everything on the Settings page. Kept per user, the same on every device. */
export const settingsShape = {
  theme: z.enum(['light', 'dark', 'system']).default('system'),
  textSize: z.enum(['small', 'default', 'large']).default('default'),
  newType: itemTypeSchema.default('snippet'),
  /** Empty means the language you used last. */
  language: z.string().max(40).default(''),
  tabSize: oneOf(TAB_SIZE_CHOICES).default(4),
  wrap: z.boolean().default(false),
  lineNumbers: z.boolean().default(true),
  shareLifetime: z.enum(['1h', '1d', '7d', 'never']).default('7d'),
  clipHours: oneOf(CLIP_HOUR_CHOICES).default(CLIP_TTL_HOURS),
  trashDays: oneOf(TRASH_DAY_CHOICES).default(TRASH_DAYS),
};
export const settingsSchema = z.object(settingsShape);
export type Settings = z.infer<typeof settingsSchema>;
export const settingsPatchSchema = settingsSchema.partial().strict();
export type SettingsPatch = z.input<typeof settingsPatchSchema>;
export const DEFAULT_SETTINGS: Settings = settingsSchema.parse({});

/** "1 hour", "24 hours", "7 days". */
export const clipHoursLabel = (hours: number) => (hours === 1 ? '1 hour' : hours <= 24 ? `${hours} hours` : `${hours / 24} days`);

/* ---------------- export and import ---------------- */

export interface NotesExport {
  app: 'byteferry';
  version: 1;
  exportedAt: string;
  folders: { id: string; name: string; parentId: string | null }[];
  items: Pick<Item, 'type' | 'title' | 'body' | 'blocks' | 'tags' | 'folderId' | 'pinned' | 'createdAt' | 'updatedAt'>[];
}

export interface ImportResult {
  items: number;
  folders: number;
  /** One line for each thing that was left out, with the reason. */
  skipped: string[];
}

/** The largest import request, and so the largest set of files chosen at once. */
export const IMPORT_MAX_BYTES = 50 * 1024 * 1024;

export const PASSWORD_MIN = 10;

export interface AuthConfig {
  mode: 'accounts' | 'dev';
  github: boolean;
}
