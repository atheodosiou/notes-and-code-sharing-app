import { and, eq, inArray, isNull, sql } from 'drizzle-orm';
import { nanoid } from 'nanoid';
import type { Folder, FolderInput } from '@notes/shared';
import { folderInputSchema, folderPatchSchema } from '@notes/shared';
import type { DB } from '../db/client.js';
import { folders, items } from '../db/schema.js';
import { badRequest, notFound } from './errors.js';
import { revokeLinksForItems } from './shareRevoke.js';

type Row = typeof folders.$inferSelect;

export function folderRows(db: DB, userId: string): Row[] {
  return db.select().from(folders).where(eq(folders.userId, userId)).all();
}

/** "Work / Infra" for every folder id. */
export function folderPaths(rows: Row[]): Map<string, string> {
  const byId = new Map(rows.map((r) => [r.id, r]));
  const out = new Map<string, string>();
  const pathOf = (id: string, seen = new Set<string>()): string => {
    const cached = out.get(id);
    if (cached) return cached;
    const r = byId.get(id);
    if (!r || seen.has(id)) return '';
    seen.add(id);
    const parent = r.parentId ? pathOf(r.parentId, seen) : '';
    const p = parent ? `${parent} / ${r.name}` : r.name;
    out.set(id, p);
    return p;
  };
  for (const r of rows) pathOf(r.id);
  return out;
}

/** The folder and every folder inside it. */
export function descendantIds(rows: Row[], rootId: string): string[] {
  const children = new Map<string, string[]>();
  for (const r of rows) {
    if (!r.parentId) continue;
    const list = children.get(r.parentId) ?? [];
    list.push(r.id);
    children.set(r.parentId, list);
  }
  const out: string[] = [];
  const stack = [rootId];
  while (stack.length) {
    const id = stack.pop()!;
    if (out.includes(id)) continue;
    out.push(id);
    stack.push(...(children.get(id) ?? []));
  }
  return out;
}

export function assertFolder(db: DB, userId: string, folderId: string | null | undefined): void {
  if (!folderId) return;
  const f = db
    .select({ id: folders.id })
    .from(folders)
    .where(and(eq(folders.id, folderId), eq(folders.userId, userId)))
    .get();
  if (!f) throw badRequest('That folder does not exist');
}

export function listFolders(db: DB, userId: string): Folder[] {
  const rows = folderRows(db, userId);
  const counts = db
    .select({ folderId: items.folderId, n: sql<number>`count(*)` })
    .from(items)
    .where(and(eq(items.userId, userId), isNull(items.deletedAt)))
    .groupBy(items.folderId)
    .all();
  const direct = new Map(counts.map((c) => [c.folderId, Number(c.n)]));
  return rows
    .map((r) => ({
      id: r.id,
      name: r.name,
      parentId: r.parentId,
      position: r.position,
      // Count includes items in subfolders, like the sidebar in the design.
      count: descendantIds(rows, r.id).reduce((sum, id) => sum + (direct.get(id) ?? 0), 0),
    }))
    .sort((a, b) => a.position - b.position || a.name.localeCompare(b.name));
}

export function createFolder(db: DB, userId: string, input: FolderInput): Folder {
  const data = folderInputSchema.parse(input);
  assertFolder(db, userId, data.parentId);
  const id = nanoid(12);
  const position = folderRows(db, userId).filter((r) => r.parentId === data.parentId).length;
  db.insert(folders).values({ id, userId, name: data.name, parentId: data.parentId, position }).run();
  return { id, name: data.name, parentId: data.parentId, position, count: 0 };
}

export function updateFolder(db: DB, userId: string, id: string, input: unknown): Folder {
  const data = folderPatchSchema.parse(input);
  const rows = folderRows(db, userId);
  const current = rows.find((r) => r.id === id);
  if (!current) throw notFound('Folder not found');
  if (data.parentId !== undefined && data.parentId !== null) {
    assertFolder(db, userId, data.parentId);
    if (descendantIds(rows, id).includes(data.parentId)) throw badRequest('A folder cannot go inside itself');
  }
  db.update(folders)
    .set({
      ...(data.name !== undefined ? { name: data.name } : {}),
      ...(data.parentId !== undefined ? { parentId: data.parentId } : {}),
      updatedAt: new Date(),
    })
    .where(and(eq(folders.id, id), eq(folders.userId, userId)))
    .run();
  const updated = listFolders(db, userId).find((f) => f.id === id);
  if (!updated) throw notFound('Folder not found');
  return updated;
}

/**
 * Deletes a folder and its subfolders. Their items go to Trash and remember
 * where they were; restored, they land in All items.
 */
export function deleteFolder(db: DB, userId: string, id: string): { trashed: number } {
  const rows = folderRows(db, userId);
  if (!rows.some((r) => r.id === id)) throw notFound('Folder not found');
  const ids = descendantIds(rows, id);
  const paths = folderPaths(rows);
  return db.transaction((tx) => {
    const inside = tx
      .select({ id: items.id, folderId: items.folderId })
      .from(items)
      .where(and(eq(items.userId, userId), inArray(items.folderId, ids), isNull(items.deletedAt)))
      .all();
    const now = new Date();
    for (const it of inside) {
      tx.update(items)
        .set({ deletedAt: now, deletedFolderPath: it.folderId ? (paths.get(it.folderId) ?? null) : null })
        .where(eq(items.id, it.id))
        .run();
    }
    revokeLinksForItems(tx, inside.map((i) => i.id));
    // Items already in Trash keep their folder path; the folder link is cleared by the FK.
    tx.delete(folders).where(and(eq(folders.userId, userId), inArray(folders.id, ids))).run();
    return { trashed: inside.length };
  });
}
