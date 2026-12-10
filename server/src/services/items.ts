import { and, desc, eq, inArray, isNotNull, isNull, lt, sql, type SQL } from 'drizzle-orm';
import { nanoid } from 'nanoid';
import {
  itemInputSchema,
  itemPatchSchema,
  itemUpdateSchema,
  type Block,
  type Counts,
  type Item,
  type ItemSummary,
  type ListQuery,
} from '@notes/shared';
import type { DB } from '../db/client.js';
import { itemTags, items, tags } from '../db/schema.js';
import { notFound } from './errors.js';
import { assertRoom, textBytes } from './quota.js';
import { assertFolder, descendantIds, folderPaths, folderRows } from './folders.js';
import { getSettings } from './settings.js';
import { revokeLinksForItems } from './shareRevoke.js';
import { indexItem, searchIds, unindexItems } from './search.js';

type Row = typeof items.$inferSelect;
type Tx = Parameters<Parameters<DB['transaction']>[0]>[0];

const iso = (d: Date | null) => (d ? d.toISOString() : null);

function parseBlocks(json: string): Block[] {
  try {
    const v = JSON.parse(json);
    return Array.isArray(v) ? (v as Block[]) : [];
  } catch {
    return [];
  }
}

function tagsFor(db: DB | Tx, ids: string[]): Map<string, string[]> {
  const out = new Map<string, string[]>();
  if (ids.length === 0) return out;
  const rows = db
    .select({ itemId: itemTags.itemId, name: tags.name })
    .from(itemTags)
    .innerJoin(tags, eq(tags.id, itemTags.tagId))
    .where(inArray(itemTags.itemId, ids))
    .all();
  for (const r of rows) {
    const list = out.get(r.itemId) ?? [];
    list.push(r.name);
    out.set(r.itemId, list);
  }
  for (const list of out.values()) list.sort();
  return out;
}

function toItem(row: Row, tagNames: string[]): Item {
  return {
    id: row.id,
    type: row.type,
    title: row.title,
    body: row.body,
    blocks: parseBlocks(row.blocks),
    tags: tagNames,
    folderId: row.folderId,
    pinned: row.pinned,
    version: row.version,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    updatedDevice: row.updatedDevice,
    deletedAt: iso(row.deletedAt),
  };
}

/** One line for the list: the first line of code, or of the text without Markdown marks. */
function previewOf(row: Row, blocks: Block[]): string {
  const firstLine = (s: string) =>
    s
      .split('\n')
      .map((l) => l.trim())
      .find((l) => l.length > 0) ?? '';
  if (row.type === 'snippet') {
    // Show the first real line of code; comments only if there is nothing else.
    const isComment = (l: string) => /^(#(?!!)|\/\/|--|\/\*|\*|;|<!--)/.test(l);
    const lines = blocks.flatMap((b) => b.code.split('\n').map((l) => l.trim()).filter(Boolean));
    const line = lines.find((l) => !isComment(l)) ?? lines[0];
    if (line) return line.slice(0, 160);
  }
  return firstLine(row.body)
    .replace(/^#+\s*|^[-*+]\s+(\[[ xX]\]\s*)?|^\d+\.\s+|^>\s*/g, '')
    .replace(/[*_`~]/g, '')
    .slice(0, 160);
}

function dropUnusedTags(raw: DB['$client'], userId: string): void {
  raw.prepare('DELETE FROM tags WHERE user_id = ? AND id NOT IN (SELECT tag_id FROM item_tags)').run(userId);
}

function setTags(tx: Tx, raw: DB['$client'], userId: string, itemId: string, names: string[]): string[] {
  const unique = [...new Set(names)].sort();
  tx.delete(itemTags).where(eq(itemTags.itemId, itemId)).run();
  for (const name of unique) {
    tx.insert(tags).values({ id: nanoid(12), userId, name }).onConflictDoNothing().run();
    const t = tx
      .select({ id: tags.id })
      .from(tags)
      .where(and(eq(tags.userId, userId), eq(tags.name, name)))
      .get();
    if (t) tx.insert(itemTags).values({ itemId, tagId: t.id }).onConflictDoNothing().run();
  }
  // Drop tags nothing uses any more.
  dropUnusedTags(raw, userId);
  return unique;
}

function getRow(db: DB | Tx, userId: string, id: string): Row | undefined {
  return db
    .select()
    .from(items)
    .where(and(eq(items.id, id), eq(items.userId, userId)))
    .get();
}

export function getItem(db: DB, userId: string, id: string): Item {
  const row = getRow(db, userId, id);
  if (!row) throw notFound('Item not found');
  return toItem(row, tagsFor(db, [id]).get(id) ?? []);
}

export function listItems(db: DB, userId: string, query: ListQuery): ItemSummary[] {
  const where: SQL[] = [eq(items.userId, userId)];
  where.push(query.view === 'trash' ? isNotNull(items.deletedAt) : isNull(items.deletedAt));
  if (query.view === 'notes') where.push(eq(items.type, 'note'));
  if (query.view === 'snippets') where.push(eq(items.type, 'snippet'));
  if (query.view === 'pinned') where.push(eq(items.pinned, true));

  const fRows = folderRows(db, userId);
  if (query.folder) where.push(inArray(items.folderId, descendantIds(fRows, query.folder)));
  if (query.tag) {
    where.push(
      sql`${items.id} IN (SELECT ${itemTags.itemId} FROM ${itemTags} JOIN ${tags} ON ${tags.id} = ${itemTags.tagId}
          WHERE ${tags.userId} = ${userId} AND ${tags.name} = ${query.tag.toLowerCase()})`,
    );
  }

  let rank: Map<string, number> | null = null;
  if (query.q?.trim()) {
    const ids = searchIds(db, userId, query.q);
    if (ids) {
      if (ids.length === 0) return [];
      rank = new Map(ids.map((id, i) => [id, i]));
      where.push(inArray(items.id, ids));
    }
  }

  const rows = db
    .select()
    .from(items)
    .where(and(...where))
    .orderBy(query.view === 'trash' ? desc(items.deletedAt) : desc(items.updatedAt))
    .limit(500)
    .all();
  if (rank) rows.sort((a, b) => (rank!.get(a.id) ?? 0) - (rank!.get(b.id) ?? 0));

  const tagMap = tagsFor(db, rows.map((r) => r.id));
  const paths = folderPaths(fRows);
  return rows.map((r) => {
    const blocks = parseBlocks(r.blocks);
    return {
      id: r.id,
      type: r.type,
      title: r.title,
      preview: previewOf(r, blocks),
      language: r.type === 'snippet' ? (blocks[0]?.language ?? null) : null,
      tags: tagMap.get(r.id) ?? [],
      folderId: r.folderId,
      pinned: r.pinned,
      updatedAt: r.updatedAt.toISOString(),
      updatedDevice: r.updatedDevice,
      deletedAt: iso(r.deletedAt),
      folderPath: r.deletedAt ? r.deletedFolderPath : r.folderId ? (paths.get(r.folderId) ?? null) : null,
    };
  });
}

export function createItem(db: DB, userId: string, input: unknown, device: string | null): Item {
  const data = itemInputSchema.parse(input);
  assertFolder(db, userId, data.folderId);
  assertRoom(db, userId, textBytes(data.title, data.body, JSON.stringify(data.blocks)));
  const id = nanoid(12);
  const now = new Date();
  return db.transaction((tx) => {
    tx.insert(items)
      .values({
        id,
        userId,
        type: data.type,
        title: data.title,
        body: data.body,
        blocks: JSON.stringify(data.blocks),
        folderId: data.folderId,
        pinned: data.pinned,
        version: 1,
        createdAt: now,
        updatedAt: now,
        updatedDevice: device,
      })
      .run();
    const tagNames = setTags(tx, db.$client, userId, id, data.tags);
    indexItem(db, { id, title: data.title, body: data.body, blocks: data.blocks }, tagNames);
    return toItem(getRow(tx, userId, id)!, tagNames);
  });
}

export type UpdateResult = { ok: true; item: Item } | { ok: false; current: Item };

/**
 * Saves a full edit only if nobody saved in between (same version).
 * Otherwise returns the current item so the app can show "Changed on Home PC".
 */
export function updateItem(db: DB, userId: string, id: string, input: unknown, device: string | null): UpdateResult {
  const data = itemUpdateSchema.parse(input);
  assertFolder(db, userId, data.folderId);
  return db.transaction((tx) => {
    const row = getRow(tx, userId, id);
    if (!row) throw notFound('Item not found');
    if (row.version !== data.baseVersion) {
      return { ok: false as const, current: toItem(row, tagsFor(tx, [id]).get(id) ?? []) };
    }
    assertRoom(db, userId, textBytes(data.title, data.body, JSON.stringify(data.blocks)) - textBytes(row.title, row.body, row.blocks));
    tx.update(items)
      .set({
        type: data.type,
        title: data.title,
        body: data.body,
        blocks: JSON.stringify(data.blocks),
        folderId: data.folderId,
        pinned: data.pinned,
        version: row.version + 1,
        updatedAt: new Date(),
        updatedDevice: device,
      })
      .where(eq(items.id, id))
      .run();
    const tagNames = setTags(tx, db.$client, userId, id, data.tags);
    indexItem(db, { id, title: data.title, body: data.body, blocks: data.blocks }, tagNames);
    return { ok: true as const, item: toItem(getRow(tx, userId, id)!, tagNames) };
  });
}

/** Pin or move. These never conflict, so the version stays the same. */
export function patchItem(db: DB, userId: string, id: string, input: unknown): Item {
  const data = itemPatchSchema.parse(input);
  if (data.folderId !== undefined) assertFolder(db, userId, data.folderId);
  const row = getRow(db, userId, id);
  if (!row) throw notFound('Item not found');
  db.update(items)
    .set({
      ...(data.pinned !== undefined ? { pinned: data.pinned } : {}),
      ...(data.folderId !== undefined ? { folderId: data.folderId } : {}),
    })
    .where(eq(items.id, id))
    .run();
  return getItem(db, userId, id);
}

export function trashItem(db: DB, userId: string, id: string): Item {
  const row = getRow(db, userId, id);
  if (!row) throw notFound('Item not found');
  if (!row.deletedAt) {
    const path = row.folderId ? (folderPaths(folderRows(db, userId)).get(row.folderId) ?? null) : null;
    db.transaction((tx) => {
      tx.update(items).set({ deletedAt: new Date(), deletedFolderPath: path }).where(eq(items.id, id)).run();
      revokeLinksForItems(tx, [id]);
    });
  }
  return getItem(db, userId, id);
}

/** Back to its folder, or to All items if the folder is gone. */
export function restoreItem(db: DB, userId: string, id: string): Item {
  const row = getRow(db, userId, id);
  if (!row) throw notFound('Item not found');
  db.update(items).set({ deletedAt: null, deletedFolderPath: null }).where(eq(items.id, id)).run();
  return getItem(db, userId, id);
}

/** Only for items already in Trash. */
export function deleteForever(db: DB, userId: string, id: string): void {
  const row = getRow(db, userId, id);
  if (!row || !row.deletedAt) throw notFound('Item not found in Trash');
  db.transaction((tx) => {
    tx.delete(items).where(eq(items.id, id)).run();
    unindexItems(db, [id]);
    dropUnusedTags(db.$client, userId);
  });
}

export function emptyTrash(db: DB, userId: string, olderThan?: Date): number {
  return db.transaction((tx) => {
    const cond = [eq(items.userId, userId), isNotNull(items.deletedAt)];
    if (olderThan) cond.push(lt(items.deletedAt, olderThan));
    const ids = tx
      .select({ id: items.id })
      .from(items)
      .where(and(...cond))
      .all()
      .map((r) => r.id);
    if (ids.length === 0) return 0;
    tx.delete(items).where(inArray(items.id, ids)).run();
    unindexItems(db, ids);
    dropUnusedTags(db.$client, userId);
    return ids.length;
  });
}

/** Removes items that have been in Trash longer than their owner keeps them. */
export function purgeTrash(db: DB, now = new Date()): number {
  const users = db.selectDistinct({ userId: items.userId }).from(items).where(isNotNull(items.deletedAt)).all();
  return users.reduce((n, { userId }) => {
    const cutoff = new Date(now.getTime() - getSettings(db, userId).trashDays * 24 * 60 * 60 * 1000);
    return n + emptyTrash(db, userId, cutoff);
  }, 0);
}

export function counts(db: DB, userId: string): Counts {
  const r = db.$client
    .prepare(
      `SELECT
         sum(deleted_at IS NULL) AS all_,
         sum(deleted_at IS NULL AND type = 'note') AS notes,
         sum(deleted_at IS NULL AND type = 'snippet') AS snippets,
         sum(deleted_at IS NULL AND pinned = 1) AS pinned,
         sum(deleted_at IS NOT NULL) AS trash
       FROM items WHERE user_id = ?`,
    )
    .get(userId) as Record<string, number | null>;
  return {
    all: r.all_ ?? 0,
    notes: r.notes ?? 0,
    snippets: r.snippets ?? 0,
    pinned: r.pinned ?? 0,
    trash: r.trash ?? 0,
  };
}

export function listTags(db: DB, userId: string): { name: string; count: number }[] {
  return db.$client
    .prepare(
      `SELECT t.name AS name, count(i.id) AS count
         FROM tags t
         JOIN item_tags it ON it.tag_id = t.id
         JOIN items i ON i.id = it.item_id AND i.deleted_at IS NULL
        WHERE t.user_id = ?
        GROUP BY t.id
        ORDER BY count DESC, t.name`,
    )
    .all(userId) as { name: string; count: number }[];
}
