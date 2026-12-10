import fs from 'node:fs';
import path from 'node:path';
import type { DB } from './db/client.js';

/**
 * Writes a consistent copy of the database (safe while the app is running)
 * and keeps the newest `keep` copies.
 */
export async function backupDb(db: DB, dir: string, keep = 14, now = new Date()): Promise<string> {
  fs.mkdirSync(dir, { recursive: true });
  const stamp = now.toISOString().slice(0, 19).replace(/[:T]/g, '-');
  const file = path.join(dir, `byteferry-${stamp}.db`);
  await db.$client.backup(file);
  const old = fs
    .readdirSync(dir)
    .filter((f) => /^byteferry-.*\.db$/.test(f))
    .sort()
    .reverse()
    .slice(keep);
  for (const f of old) fs.rmSync(path.join(dir, f), { force: true });
  return file;
}
