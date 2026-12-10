import { and, desc, eq, isNull, lt } from 'drizzle-orm';
import { nanoid } from 'nanoid';
import * as Y from 'yjs';
import {
  LIMITS,
  LIVE_IDLE_DAYS,
  LIVE_TEXT,
  liveInputSchema,
  livePatchSchema,
  liveSaveSchema,
  untitled,
  type Item,
  type LiveSession,
} from '@notes/shared';
import type { DB } from '../db/client.js';
import { items, liveSessions } from '../db/schema.js';
import { badRequest, HttpError, notFound } from './errors.js';
import { createItem, getItem, updateItem } from './items.js';

export type LiveRow = typeof liveSessions.$inferSelect;

/** One user cannot pile up sessions without end. */
const MAX_SESSIONS = 20;

function stateFor(text: string): Buffer {
  const doc = new Y.Doc();
  doc.getText(LIVE_TEXT).insert(0, text);
  return Buffer.from(Y.encodeStateAsUpdate(doc));
}

export function textOf(state: Uint8Array): string {
  const doc = new Y.Doc();
  Y.applyUpdate(doc, state);
  return doc.getText(LIVE_TEXT).toString();
}

function toSession(db: DB, row: LiveRow): LiveSession {
  const source = row.sourceItemId
    ? db
        .select({ id: items.id, title: items.title, type: items.type })
        .from(items)
        .where(and(eq(items.id, row.sourceItemId), eq(items.userId, row.userId), isNull(items.deletedAt)))
        .get()
    : undefined;
  return {
    id: row.id,
    title: row.title,
    language: row.language,
    guestsCanEdit: row.guestsCanEdit,
    source: source ? { itemId: source.id, title: untitled(source) } : null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

/** Looked up without a user: for the public side, which only learns what it is allowed to. */
export function findLiveRow(db: DB, id: string): LiveRow | undefined {
  return db.select().from(liveSessions).where(eq(liveSessions.id, id)).get();
}

export function ownLiveRow(db: DB, userId: string, id: string): LiveRow {
  const row = findLiveRow(db, id);
  if (!row || row.userId !== userId) throw notFound('This live session has ended');
  return row;
}

export const getLive = (db: DB, userId: string, id: string) => toSession(db, ownLiveRow(db, userId, id));

export function listLive(db: DB, userId: string): LiveSession[] {
  return db
    .select()
    .from(liveSessions)
    .where(eq(liveSessions.userId, userId))
    .orderBy(desc(liveSessions.updatedAt))
    .all()
    .map((r) => toSession(db, r));
}

export function createLive(db: DB, userId: string, input: unknown): LiveSession {
  const data = liveInputSchema.parse(input ?? {});
  if (listLive(db, userId).length >= MAX_SESSIONS) throw badRequest('End a live session before starting another');

  let title = '';
  let language = 'Plain text';
  let text = '';
  let source: { itemId: string; blockId: string | null; version: number } | null = null;

  if (data.itemId) {
    const item = getItem(db, userId, data.itemId);
    if (item.deletedAt) throw notFound('Item not found');
    title = item.title;
    const block = data.blockId ? item.blocks.find((b) => b.id === data.blockId) : item.type === 'snippet' ? item.blocks[0] : undefined;
    if (data.blockId && !block) throw notFound('Code block not found');
    language = block ? block.language : 'Markdown';
    text = block ? block.code : item.body;
    source = { itemId: item.id, blockId: block?.id ?? null, version: item.version };
  }

  const id = nanoid(24);
  const now = new Date();
  db.insert(liveSessions)
    .values({
      id,
      userId,
      title,
      language,
      sourceItemId: source?.itemId ?? null,
      sourceBlockId: source?.blockId ?? null,
      sourceVersion: source?.version ?? null,
      state: stateFor(text),
      createdAt: now,
      updatedAt: now,
    })
    .run();
  return getLive(db, userId, id);
}

export function updateLive(db: DB, userId: string, id: string, input: unknown): LiveSession {
  const patch = livePatchSchema.parse(input);
  ownLiveRow(db, userId, id);
  db.update(liveSessions)
    .set({ ...patch, updatedAt: new Date() })
    .where(eq(liveSessions.id, id))
    .run();
  return getLive(db, userId, id);
}

export function storeLiveState(db: DB, id: string, state: Uint8Array): void {
  db.update(liveSessions)
    .set({ state: Buffer.from(state), updatedAt: new Date() })
    .where(eq(liveSessions.id, id))
    .run();
}

export function deleteLive(db: DB, userId: string, id: string): void {
  ownLiveRow(db, userId, id);
  db.delete(liveSessions).where(eq(liveSessions.id, id)).run();
}

/** Removes sessions nobody touched for a week. */
export function purgeLive(db: DB, now = new Date()): number {
  const before = new Date(now.getTime() - LIVE_IDLE_DAYS * 24 * 60 * 60 * 1000);
  return db.delete(liveSessions).where(lt(liveSessions.updatedAt, before)).run().changes;
}

/** Writes the session's text into a new snippet, or back into the item it came from. */
export function saveLive(db: DB, userId: string, id: string, text: string, input: unknown, device: string | null): Item {
  const { to, force } = liveSaveSchema.parse(input);
  const row = ownLiveRow(db, userId, id);
  if (text.length > LIMITS.code) throw badRequest('The text is too long to save');

  if (to === 'new') {
    return createItem(
      db,
      userId,
      { type: 'snippet', title: row.title || 'Live session', blocks: [{ id: nanoid(10), language: row.language, filename: '', code: text }] },
      device,
    );
  }

  const item = row.sourceItemId ? getItem(db, userId, row.sourceItemId) : null;
  if (!item || item.deletedAt) throw new HttpError(409, 'source_gone', 'The original is gone. Save as a new snippet.');
  if (item.version !== row.sourceVersion && !force) {
    throw new HttpError(409, 'source_changed', 'The original changed after this session started.');
  }

  let { body, blocks } = item;
  if (row.sourceBlockId) {
    if (!blocks.some((b) => b.id === row.sourceBlockId)) {
      throw new HttpError(409, 'source_gone', 'That code block is no longer in the original. Save as a new snippet.');
    }
    blocks = blocks.map((b) => (b.id === row.sourceBlockId ? { ...b, code: text, language: row.language } : b));
  } else {
    body = text;
  }
  const result = updateItem(
    db,
    userId,
    item.id,
    { type: item.type, title: item.title, body, blocks, tags: item.tags, folderId: item.folderId, pinned: item.pinned, baseVersion: item.version },
    device,
  );
  if (!result.ok) throw new HttpError(409, 'source_changed', 'The original changed while saving.');
  db.update(liveSessions).set({ sourceVersion: result.item.version }).where(eq(liveSessions.id, id)).run();
  return result.item;
}
