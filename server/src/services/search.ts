import type { Block } from '@notes/shared';
import type { DB } from '../db/client.js';

type Tx = Pick<DB, '$client'>;

/**
 * Lower case without accents, for both the index and the query. SQLite only strips
 * Latin ones, so Greek words would need the exact tonos to be found.
 */
export function fold(text: string): string {
  return text
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .normalize('NFC')
    .toLowerCase()
    .replace(/ς/g, 'σ');
}

/** Replaces the search entry of one item. */
export function indexItem(
  db: Tx,
  item: { id: string; title: string; body: string; blocks: Block[] },
  tags: string[],
): void {
  const code = item.blocks.map((b) => `${b.filename}\n${b.code}`).join('\n');
  const c = db.$client;
  c.prepare('DELETE FROM items_fts WHERE item_id = ?').run(item.id);
  c.prepare('INSERT INTO items_fts (item_id, title, body, code, tags) VALUES (?, ?, ?, ?, ?)').run(
    item.id,
    fold(item.title),
    fold(item.body),
    fold(code),
    fold(tags.join(' ')),
  );
}

export function unindexItems(db: Tx, ids: string[]): void {
  if (ids.length === 0) return;
  const stmt = db.$client.prepare('DELETE FROM items_fts WHERE item_id = ?');
  for (const id of ids) stmt.run(id);
}

/**
 * Turns what the user typed into a safe FTS5 query: every word must match,
 * the last part of each word may be unfinished ("dock" finds "docker").
 * Returns null when there is nothing to search for.
 */
export function toFtsQuery(q: string): string | null {
  const words = fold(q)
    .split(/[^\p{L}\p{N}_]+/u)
    .filter(Boolean)
    .slice(0, 12);
  if (words.length === 0) return null;
  return words.map((w) => `"${w}"*`).join(' ');
}

/** Bumped whenever the way text is indexed changes. */
const INDEX_VERSION = 1;

/** Rewrites the whole index once after such a change. */
export function upgradeIndex(db: Tx): void {
  const c = db.$client;
  if ((c.pragma('user_version', { simple: true }) as number) >= INDEX_VERSION) return;
  c.transaction(() => {
    const rows = c.prepare('SELECT id, title, body, blocks FROM items').all() as { id: string; title: string; body: string; blocks: string }[];
    const tags = c.prepare('SELECT t.name FROM item_tags it JOIN tags t ON t.id = it.tag_id WHERE it.item_id = ?').pluck();
    for (const row of rows) indexItem(db, { ...row, blocks: JSON.parse(row.blocks) as Block[] }, tags.all(row.id) as string[]);
    c.pragma(`user_version = ${INDEX_VERSION}`);
  })();
}

/** Item ids that match, best match first. */
export function searchIds(db: Tx, userId: string, q: string, limit = 300): string[] | null {
  const fts = toFtsQuery(q);
  if (!fts) return null;
  const rows = db.$client
    .prepare(
      // Only your own items count towards the limit.
      'SELECT f.item_id FROM items_fts f JOIN items i ON i.id = f.item_id WHERE items_fts MATCH ? AND i.user_id = ? ORDER BY f.rank LIMIT ?',
    )
    .all(fts, userId, limit) as { item_id: string }[];
  return rows.map((r) => r.item_id);
}
