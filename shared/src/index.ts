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
  authMode: 'dev' | 'cloudflare';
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
  lifetime: shareLifetimeSchema.default('7d'),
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
