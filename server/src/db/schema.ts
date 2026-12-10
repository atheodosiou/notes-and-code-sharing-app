import { sql } from 'drizzle-orm';
import { blob, index, integer, primaryKey, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core';

const now = sql`(cast(unixepoch('subsecond') * 1000 as integer))`;
const ts = (name: string) => integer(name, { mode: 'timestamp_ms' });

/* ------------------------------------------------------------------ */
/* Auth tables.                                                         */
/* Shaped like Better Auth's core schema, so phase 2 can add Google,    */
/* GitHub or any other provider: each provider login is one `account`   */
/* row pointing at the same `user`.                                      */
/* ------------------------------------------------------------------ */

export const user = sqliteTable('user', {
  id: text('id').primaryKey(),
  name: text('name').notNull().default(''),
  email: text('email').notNull().unique(),
  emailVerified: integer('email_verified', { mode: 'boolean' }).notNull().default(false),
  image: text('image'),
  createdAt: ts('created_at').notNull().default(now),
  updatedAt: ts('updated_at').notNull().default(now),
});

export const account = sqliteTable(
  'account',
  {
    id: text('id').primaryKey(),
    /** The user's id at the provider (GitHub user id, Google sub, Access sub). */
    accountId: text('account_id').notNull(),
    /** 'credential' (email and password) or 'github'; 'dev' without a login. */
    providerId: text('provider_id').notNull(),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    accessToken: text('access_token'),
    refreshToken: text('refresh_token'),
    idToken: text('id_token'),
    accessTokenExpiresAt: ts('access_token_expires_at'),
    refreshTokenExpiresAt: ts('refresh_token_expires_at'),
    scope: text('scope'),
    password: text('password'),
    createdAt: ts('created_at').notNull().default(now),
    updatedAt: ts('updated_at').notNull().default(now),
  },
  (t) => [uniqueIndex('account_provider_uq').on(t.providerId, t.accountId), index('account_user_idx').on(t.userId)],
);

export const session = sqliteTable(
  'session',
  {
    id: text('id').primaryKey(),
    token: text('token').notNull().unique(),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    expiresAt: ts('expires_at').notNull(),
    ipAddress: text('ip_address'),
    userAgent: text('user_agent'),
    createdAt: ts('created_at').notNull().default(now),
    updatedAt: ts('updated_at').notNull().default(now),
  },
  (t) => [index('session_user_idx').on(t.userId)],
);

export const verification = sqliteTable('verification', {
  id: text('id').primaryKey(),
  identifier: text('identifier').notNull(),
  value: text('value').notNull(),
  expiresAt: ts('expires_at').notNull(),
  createdAt: ts('created_at').notNull().default(now),
  updatedAt: ts('updated_at').notNull().default(now),
});

/* ------------------------------------------------------------------ */
/* App tables. Every row belongs to a user.                             */
/* ------------------------------------------------------------------ */

export const folders = sqliteTable(
  'folders',
  {
    id: text('id').primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    parentId: text('parent_id'),
    name: text('name').notNull(),
    position: integer('position').notNull().default(0),
    createdAt: ts('created_at').notNull().default(now),
    updatedAt: ts('updated_at').notNull().default(now),
  },
  (t) => [index('folders_user_idx').on(t.userId, t.parentId)],
);

export const items = sqliteTable(
  'items',
  {
    id: text('id').primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    folderId: text('folder_id').references(() => folders.id, { onDelete: 'set null' }),
    type: text('type', { enum: ['note', 'snippet'] }).notNull(),
    title: text('title').notNull().default(''),
    /** Markdown: the whole note, or a snippet's description. */
    body: text('body').notNull().default(''),
    /** JSON array of code blocks: [{ id, language, filename, code }]. */
    blocks: text('blocks').notNull().default('[]'),
    pinned: integer('pinned', { mode: 'boolean' }).notNull().default(false),
    /** Goes up by one on every full save. Used to catch edits from two places. */
    version: integer('version').notNull().default(1),
    createdAt: ts('created_at').notNull().default(now),
    updatedAt: ts('updated_at').notNull().default(now),
    updatedDevice: text('updated_device'),
    deletedAt: ts('deleted_at'),
    /** Folder path at the time of deletion, shown in Trash. */
    deletedFolderPath: text('deleted_folder_path'),
  },
  (t) => [
    index('items_user_updated_idx').on(t.userId, t.deletedAt, t.updatedAt),
    index('items_folder_idx').on(t.folderId),
  ],
);

export const tags = sqliteTable(
  'tags',
  {
    id: text('id').primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
  },
  (t) => [uniqueIndex('tags_user_name_uq').on(t.userId, t.name)],
);

export const itemTags = sqliteTable(
  'item_tags',
  {
    itemId: text('item_id')
      .notNull()
      .references(() => items.id, { onDelete: 'cascade' }),
    tagId: text('tag_id')
      .notNull()
      .references(() => tags.id, { onDelete: 'cascade' }),
  },
  (t) => [primaryKey({ columns: [t.itemId, t.tagId] }), index('item_tags_tag_idx').on(t.tagId)],
);

/** Quick paste: short-lived clips passed between your devices. */
export const clips = sqliteTable(
  'clips',
  {
    id: text('id').primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    body: text('body').notNull(),
    kind: text('kind', { enum: ['text', 'code', 'link'] }).notNull(),
    /** Guessed language of a code clip. */
    language: text('language'),
    device: text('device'),
    createdAt: ts('created_at').notNull().default(now),
  },
  (t) => [index('clips_user_idx').on(t.userId, t.createdAt)],
);

/** Read-only links to one item. */
export const shareLinks = sqliteTable(
  'share_links',
  {
    id: text('id').primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    itemId: text('item_id')
      .notNull()
      .references(() => items.id, { onDelete: 'cascade' }),
    /** SHA-256 of the token in the URL. The token itself is never stored. */
    token: text('token').notNull().unique(),
    lifetime: text('lifetime', { enum: ['1h', '1d', '7d', 'never'] }).notNull(),
    expiresAt: ts('expires_at'),
    oneTime: integer('one_time', { mode: 'boolean' }).notNull().default(false),
    viewCount: integer('view_count').notNull().default(0),
    lastViewedAt: ts('last_viewed_at'),
    createdAt: ts('created_at').notNull().default(now),
    revokedAt: ts('revoked_at'),
  },
  (t) => [index('share_links_user_idx').on(t.userId, t.createdAt), index('share_links_item_idx').on(t.itemId)],
);

/** Live sessions: one shared piece of code that several people edit at once. */
export const liveSessions = sqliteTable(
  'live_sessions',
  {
    /** Long and random: it is the address guests are given. */
    id: text('id').primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    title: text('title').notNull().default(''),
    language: text('language').notNull().default('Plain text'),
    guestsCanEdit: integer('guests_can_edit', { mode: 'boolean' }).notNull().default(true),
    sourceItemId: text('source_item_id').references(() => items.id, { onDelete: 'set null' }),
    /** The code block it came from; null means the item's text. */
    sourceBlockId: text('source_block_id'),
    /** The item's version when the session started, to spot changes before saving back. */
    sourceVersion: integer('source_version'),
    /** The Yjs document. */
    state: blob('state', { mode: 'buffer' }).notNull(),
    createdAt: ts('created_at').notNull().default(now),
    updatedAt: ts('updated_at').notNull().default(now),
  },
  (t) => [index('live_sessions_user_idx').on(t.userId, t.updatedAt)],
);

/** One row per user: the Settings page, as JSON. */
export const userSettings = sqliteTable('user_settings', {
  userId: text('user_id')
    .primaryKey()
    .references(() => user.id, { onDelete: 'cascade' }),
  data: text('data').notNull().default('{}'),
  updatedAt: ts('updated_at').notNull().default(now),
});
