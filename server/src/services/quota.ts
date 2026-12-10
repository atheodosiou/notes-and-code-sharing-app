import { LIMITS } from '@notes/shared';
import type { DB } from '../db/client.js';
import { HttpError } from './errors.js';

type Handle = Pick<DB, '$client'>;

/** Bytes of text one account keeps: items (trash included) and Quick paste. */
export function storageUsed(db: Handle, userId: string): number {
  const row = db.$client
    .prepare(
      `SELECT
         (SELECT COALESCE(SUM(length(CAST(body AS BLOB)) + length(CAST(blocks AS BLOB)) + length(CAST(title AS BLOB))), 0) FROM items WHERE user_id = @userId) +
         (SELECT COALESCE(SUM(length(CAST(body AS BLOB))), 0) FROM clips WHERE user_id = @userId) AS used`,
    )
    .get({ userId }) as { used: number };
  return row.used;
}

export const textBytes = (...parts: string[]) => parts.reduce((n, p) => n + Buffer.byteLength(p), 0);

/** Refuses a write that would take the account over its space. Shrinking is always fine. */
export function assertRoom(db: Handle, userId: string, extra: number): void {
  if (extra > 0 && storageUsed(db, userId) + extra > LIMITS.storage) {
    throw new HttpError(413, 'storage_full', 'Your storage is full. Empty the trash or delete something first.');
  }
}
