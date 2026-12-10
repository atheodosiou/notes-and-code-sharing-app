import { eq } from 'drizzle-orm';
import { DEFAULT_SETTINGS, settingsPatchSchema, settingsShape, type Settings } from '@notes/shared';
import type { DB } from '../db/client.js';
import { userSettings } from '../db/schema.js';

export function getSettings(db: DB, userId: string): Settings {
  const row = db.select({ data: userSettings.data }).from(userSettings).where(eq(userSettings.userId, userId)).get();
  let stored: Record<string, unknown> = {};
  try {
    stored = JSON.parse(row?.data ?? '{}') as Record<string, unknown>;
  } catch {
    /* a damaged row falls back to the defaults */
  }
  // Key by key, so one value an older or newer version wrote cannot reset the rest.
  const out: Record<string, unknown> = { ...DEFAULT_SETTINGS };
  for (const [key, schema] of Object.entries(settingsShape)) {
    const parsed = schema.safeParse(stored[key]);
    if (parsed.success) out[key] = parsed.data;
  }
  return out as Settings;
}

export function saveSettings(db: DB, userId: string, input: unknown): Settings {
  const patch = settingsPatchSchema.parse(input);
  const data = JSON.stringify({ ...getSettings(db, userId), ...patch });
  db.insert(userSettings)
    .values({ userId, data, updatedAt: new Date() })
    .onConflictDoUpdate({ target: userSettings.userId, set: { data, updatedAt: new Date() } })
    .run();
  return getSettings(db, userId);
}
