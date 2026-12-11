import { and, desc, eq, gt, lte, sql } from 'drizzle-orm';
import { nanoid } from 'nanoid';
import { clipInputSchema, type Clip, type ClipKind } from '@notes/shared';
import type { DB } from '../db/client.js';
import { clips } from '../db/schema.js';
import { notFound } from './errors.js';
import { assertRoom, textBytes } from './quota.js';
import { getSettings } from './settings.js';

type Row = typeof clips.$inferSelect;

/** How long this user keeps clips. */
const ttlFor = (db: DB, userId: string) => getSettings(db, userId).clipHours * 60 * 60 * 1000;

const SHELL_COMMAND =
  /^(\$ |(sudo|git|docker|kubectl|helm|npm|npx|pnpm|yarn|pip|apt|apt-get|brew|systemctl|journalctl|curl|wget|ssh|scp|rsync|cd|ls|cat|grep|chmod|chown|mkdir|rm|cp|mv|tar|export|echo|terraform|ansible-playbook)(\s|$))/;

/** A simple guess, good enough to pick the font and the highlighting. */
export function guessClip(body: string): { kind: ClipKind; language: string | null } {
  const text = body.trim();
  const code = (language: string) => ({ kind: 'code' as const, language });
  const lines = text.split('\n').map((l) => l.trimEnd()).filter((l) => l.trim());

  if (/^https?:\/\/\S+$/i.test(text)) return { kind: 'link', language: null };

  if (text.startsWith('#!')) return code(/python/.test(lines[0]!) ? 'Python' : 'Shell');

  if (/^[[{]/.test(text)) {
    try {
      JSON.parse(text);
      return code('JSON');
    } catch {
      /* not JSON */
    }
  }

  const sqlStart = /^(?:\s*--.*\n)*\s*(select\s[\s\S]+?\sfrom\s|insert\s+into\s|update\s+\S+\s+set\s|delete\s+from\s|create\s+(table|index|view)\s|alter\s+table\s)/i;
  // "Select one from the list" is a sentence, so SQL also needs a sign of SQL.
  if (sqlStart.test(text) && (/[;*=(]/.test(text) || /^[A-Z]{4,}\s/.test(text))) return code('SQL');

  if (/^\s*(def\s+\w+\s*\(.*|class\s+\w+.*):\s*$/m.test(text) || /^(from\s+[\w.]+\s+import\s+\w|import\s+[\w.]+\s*$)/m.test(text)) return code('Python');

  if (SHELL_COMMAND.test(lines[0] ?? '') || lines.filter((l) => SHELL_COMMAND.test(l)).length >= 2) return code('Shell');

  const content = lines.filter((l) => !l.trim().startsWith('#') && l.trim() !== '---');
  const keys = content.filter((l) => /^\s*(-\s+)?[\w.-]+:(\s|$)/.test(l)).length;
  const items = content.filter((l) => /^\s*-\s/.test(l) || /^\s{2,}\S/.test(l)).length;
  if (keys >= 2 && keys + items >= content.length) return code('YAML');

  return { kind: 'text', language: null };
}

const toClip = (r: Row, ttlMs: number): Clip => ({
  id: r.id,
  body: r.body,
  kind: r.kind,
  language: r.language,
  device: r.device,
  createdAt: r.createdAt.toISOString(),
  expiresAt: new Date(r.createdAt.getTime() + ttlMs).toISOString(),
});

/** Newest first. Old clips are hidden even before the purge job removes them. */
export function listClips(db: DB, userId: string, now = new Date()): Clip[] {
  const ttl = ttlFor(db, userId);
  return db
    .select()
    .from(clips)
    .where(and(eq(clips.userId, userId), gt(clips.createdAt, new Date(now.getTime() - ttl))))
    .orderBy(desc(clips.createdAt), desc(sql`rowid`))
    .limit(100)
    .all()
    .map((r) => toClip(r, ttl));
}

export function createClip(db: DB, userId: string, input: unknown, device: string | null): Clip {
  const { body } = clipInputSchema.parse(input);
  assertRoom(db, userId, textBytes(body));
  const row: Row = { id: nanoid(12), userId, body, ...guessClip(body), device, createdAt: new Date() };
  db.insert(clips).values(row).run();
  return toClip(row, ttlFor(db, userId));
}

export function clearClips(db: DB, userId: string): number {
  return db.delete(clips).where(eq(clips.userId, userId)).run().changes;
}

export function deleteClip(db: DB, userId: string, id: string): void {
  const gone = db.delete(clips).where(and(eq(clips.userId, userId), eq(clips.id, id))).run().changes;
  if (!gone) throw notFound('Clip not found');
}

/** Deletes clips past their time, for every user. */
export function purgeClips(db: DB, now = new Date()): number {
  return db
    .selectDistinct({ userId: clips.userId })
    .from(clips)
    .all()
    .reduce((n, { userId }) => {
      const cutoff = new Date(now.getTime() - ttlFor(db, userId));
      return n + db.delete(clips).where(and(eq(clips.userId, userId), lte(clips.createdAt, cutoff))).run().changes;
    }, 0);
}
