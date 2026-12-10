import { and, inArray, isNull } from 'drizzle-orm';
import type { DB } from '../db/client.js';
import { shareLinks } from '../db/schema.js';

/** Items going to Trash stop being shared, for good: restoring does not bring links back. */
export function revokeLinksForItems(db: Pick<DB, 'update'>, itemIds: string[]): void {
  if (itemIds.length === 0) return;
  db.update(shareLinks)
    .set({ revokedAt: new Date() })
    .where(and(inArray(shareLinks.itemId, itemIds), isNull(shareLinks.revokedAt)))
    .run();
}
