import { createHash, createHmac, randomBytes } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { and, desc, eq, gt, isNull, or, sql } from 'drizzle-orm';
import { nanoid } from 'nanoid';
import {
  shareInputSchema,
  sharePatchSchema,
  type Block,
  type PublicShare,
  type ShareLifetime,
  type ShareLink,
} from '@notes/shared';
import type { DB } from '../db/client.js';
import { items, shareLinks, user } from '../db/schema.js';
import { badRequest, notFound } from './errors.js';
import { folderPaths, folderRows } from './folders.js';
import { getItem } from './items.js';
import { getSettings } from './settings.js';

type Row = typeof shareLinks.$inferSelect;

const HOUR = 60 * 60 * 1000;
const LIFETIME_MS: Record<ShareLifetime, number | null> = { '1h': HOUR, '1d': 24 * HOUR, '7d': 7 * 24 * HOUR, never: null };

const expiryFor = (lifetime: ShareLifetime, now: Date) => {
  const ms = LIFETIME_MS[lifetime];
  return ms === null ? null : new Date(now.getTime() + ms);
};

/**
 * The secret behind link tokens, in a file next to the database and not inside
 * it. A token is HMAC(key, link id): the owner can copy a link again later,
 * while a copy of the database alone (a backup, a leak) opens nothing.
 */
export function loadShareKey(databasePath: string): Buffer {
  if (databasePath === ':memory:') return randomBytes(32);
  const file = path.join(path.dirname(path.resolve(databasePath)), 'share.key');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  try {
    fs.writeFileSync(file, randomBytes(32).toString('hex'), { flag: 'wx', mode: 0o600 });
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== 'EEXIST') throw err;
  }
  const key = Buffer.from(fs.readFileSync(file, 'utf8').trim(), 'hex');
  if (key.length !== 32) throw new Error(`${file} is damaged. Delete it to make a new key (existing links keep working).`);
  return key;
}

const tokenFor = (key: Buffer, id: string) => createHmac('sha256', key).update(id).digest('base64url').slice(0, 32);
const hashOf = (token: string) => createHash('sha256').update(token).digest('hex');
const isExpired = (r: Row, now: Date) => !!r.expiresAt && r.expiresAt.getTime() <= now.getTime();

/** The user's links that were not stopped, newest first; expired ones included. */
export function listShares(db: DB, key: Buffer, userId: string, itemId?: string, now = new Date()): ShareLink[] {
  const where = [eq(shareLinks.userId, userId), isNull(shareLinks.revokedAt)];
  if (itemId) where.push(eq(shareLinks.itemId, itemId));
  const rows = db
    .select({ link: shareLinks, title: items.title, type: items.type, folderId: items.folderId })
    .from(shareLinks)
    .innerJoin(items, eq(items.id, shareLinks.itemId))
    .where(and(...where))
    .orderBy(desc(shareLinks.createdAt), desc(sql`share_links.rowid`))
    .all();
  const paths = folderPaths(folderRows(db, userId));
  return rows.map(({ link, title, type, folderId }) => {
    const token = tokenFor(key, link.id);
    return {
      id: link.id,
      itemId: link.itemId,
      itemTitle: title,
      itemType: type,
      folderPath: folderId ? (paths.get(folderId) ?? null) : null,
      path: hashOf(token) === link.token ? `/s/${token}` : null,
      lifetime: link.lifetime,
      oneTime: link.oneTime,
      expired: isExpired(link, now),
      expiresAt: link.expiresAt?.toISOString() ?? null,
      viewCount: link.viewCount,
      lastViewedAt: link.lastViewedAt?.toISOString() ?? null,
      createdAt: link.createdAt.toISOString(),
    };
  });
}

function ownLink(db: DB, userId: string, id: string): Row {
  const row = db
    .select()
    .from(shareLinks)
    .where(and(eq(shareLinks.id, id), eq(shareLinks.userId, userId), isNull(shareLinks.revokedAt)))
    .get();
  if (!row) throw notFound('Link not found');
  return row;
}

const one = (db: DB, key: Buffer, userId: string, itemId: string, id: string) => listShares(db, key, userId, itemId).find((l) => l.id === id)!;

/** A new link for an item. A link that was still working for it is stopped. */
export function createShare(db: DB, key: Buffer, userId: string, itemId: string, input: unknown): ShareLink {
  const data = shareInputSchema.parse(input ?? {});
  const item = getItem(db, userId, itemId);
  if (item.deletedAt) throw badRequest('Restore the item before sharing it');
  const lifetime = data.lifetime ?? getSettings(db, userId).shareLifetime;
  const id = nanoid();
  const now = new Date();
  db.transaction((tx) => {
    tx.update(shareLinks)
      .set({ revokedAt: now })
      .where(and(eq(shareLinks.itemId, itemId), isNull(shareLinks.revokedAt), or(isNull(shareLinks.expiresAt), gt(shareLinks.expiresAt, now))))
      .run();
    tx.insert(shareLinks)
      .values({
        id,
        userId,
        itemId,
        token: hashOf(tokenFor(key, id)),
        lifetime,
        expiresAt: expiryFor(lifetime, now),
        oneTime: data.oneTime,
        createdAt: now,
      })
      .run();
  });
  return one(db, key, userId, itemId, id);
}

/** Changes a working link and keeps its address. A new lifetime counts from now. */
export function updateShare(db: DB, key: Buffer, userId: string, id: string, input: unknown): ShareLink {
  const data = sharePatchSchema.parse(input);
  const row = ownLink(db, userId, id);
  const now = new Date();
  // An expired link stays dead; renewing makes a new one.
  if (isExpired(row, now)) throw badRequest('This link has expired');
  db.update(shareLinks)
    .set({
      ...(data.lifetime !== undefined ? { lifetime: data.lifetime, expiresAt: expiryFor(data.lifetime, now) } : {}),
      ...(data.oneTime !== undefined ? { oneTime: data.oneTime } : {}),
    })
    .where(eq(shareLinks.id, id))
    .run();
  return one(db, key, userId, row.itemId, id);
}

/** A new address with the same settings, in place of an old link. */
export function renewShare(db: DB, key: Buffer, userId: string, id: string): ShareLink {
  const row = ownLink(db, userId, id);
  const link = createShare(db, key, userId, row.itemId, { lifetime: row.lifetime, oneTime: row.oneTime });
  revokeShare(db, userId, id);
  return link;
}

export function revokeShare(db: DB, userId: string, id: string): void {
  ownLink(db, userId, id);
  db.update(shareLinks).set({ revokedAt: new Date() }).where(eq(shareLinks.id, id)).run();
}

export function revokeAllShares(db: DB, userId: string): number {
  return db
    .update(shareLinks)
    .set({ revokedAt: new Date() })
    .where(and(eq(shareLinks.userId, userId), isNull(shareLinks.revokedAt)))
    .run().changes;
}

/**
 * What a guest sees, and counts the view. Unknown, expired, stopped and trashed
 * all answer the same way, so a guest learns nothing from the difference.
 */
export function viewShare(db: DB, token: string, shareName: string, now = new Date()): PublicShare {
  return db.transaction((tx) => {
    const found = tx
      .select({ link: shareLinks, item: items, name: user.name })
      .from(shareLinks)
      .innerJoin(items, and(eq(items.id, shareLinks.itemId), eq(items.userId, shareLinks.userId)))
      .innerJoin(user, eq(user.id, shareLinks.userId))
      .where(and(eq(shareLinks.token, hashOf(token)), isNull(shareLinks.revokedAt), isNull(items.deletedAt)))
      .get();
    if (!found || isExpired(found.link, now)) throw notFound();
    const { link, item } = found;
    tx.update(shareLinks)
      .set({
        viewCount: link.viewCount + 1,
        lastViewedAt: now,
        // A one-time link ends with this view.
        ...(link.oneTime ? { expiresAt: now } : {}),
      })
      .where(eq(shareLinks.id, link.id))
      .run();
    const full = getItem(db, link.userId, item.id);
    return {
      title: full.title,
      type: full.type,
      body: full.body,
      blocks: full.blocks.map((b: Block) => ({ language: b.language, filename: b.filename, code: b.code })),
      tags: full.tags,
      updatedAt: full.updatedAt,
      expiresAt: link.oneTime ? null : (link.expiresAt?.toISOString() ?? null),
      oneTime: link.oneTime,
      sharedBy: shareName || found.name || null,
    };
  });
}
