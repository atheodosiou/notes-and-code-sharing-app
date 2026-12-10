import type { FastifyInstance } from 'fastify';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS } from '@notes/shared';
import { buildApp } from '../src/app.js';
import { upsertUserForAccount } from '../src/auth.js';
import { loadConfig } from '../src/config.js';
import { openDb, type DB } from '../src/db/client.js';
import { createClip, listClips, purgeClips } from '../src/services/clips.js';
import { createItem, getItem, purgeTrash, trashItem } from '../src/services/items.js';
import { getSettings, saveSettings } from '../src/services/settings.js';

let db: DB;
let app: FastifyInstance;

beforeEach(async () => {
  db = openDb(':memory:');
  app = await buildApp(db, loadConfig({ NODE_ENV: 'test', DATABASE_PATH: ':memory:', WEB_DIST: '/nonexistent', AUTH_MODE: 'dev' }));
});
afterEach(async () => {
  await app.close();
});

const api = (method: 'GET' | 'POST' | 'PATCH', url: string, payload?: unknown) => app.inject({ method, url, payload: payload as never });
const person = (name: string) => upsertUserForAccount(db, { providerId: 'test', accountId: name, email: `${name}@x.y` }).id;
const days = (n: number) => new Date(Date.now() + n * 86_400_000);

describe('settings', () => {
  it('starts with the defaults and keeps what you change', async () => {
    expect((await api('GET', '/api/settings')).json()).toEqual(DEFAULT_SETTINGS);
    await api('PATCH', '/api/settings', { theme: 'dark', tabSize: 2 });
    await api('PATCH', '/api/settings', { wrap: true });
    expect((await api('GET', '/api/settings')).json()).toEqual({ ...DEFAULT_SETTINGS, theme: 'dark', tabSize: 2, wrap: true });
  });

  it('refuses unknown keys and values', async () => {
    for (const body of [{ tabSize: 3 }, { trashDays: 1 }, { theme: 'blue' }, { admin: true }]) {
      expect((await api('PATCH', '/api/settings', body)).statusCode, JSON.stringify(body)).toBe(400);
    }
    expect((await api('GET', '/api/settings')).json()).toEqual(DEFAULT_SETTINGS);
  });

  it('is kept per user', () => {
    const a = person('a');
    saveSettings(db, a, { theme: 'dark' });
    expect(getSettings(db, person('b')).theme).toBe('system');
  });

  it('uses your default expiry for a new share link', async () => {
    const item = (await api('POST', '/api/items', { type: 'note', title: 'n' })).json();
    await api('PATCH', '/api/settings', { shareLifetime: '1h' });
    const link = (await api('POST', `/api/items/${item.id}/share`, {})).json();
    expect(link.lifetime).toBe('1h');
  });

  it('keeps clips as long as each user chose', () => {
    const short = person('short');
    const long = person('long');
    saveSettings(db, short, { clipHours: 1 });
    saveSettings(db, long, { clipHours: 168 });
    createClip(db, short, { body: 'a' }, null);
    createClip(db, long, { body: 'b' }, null);
    expect(listClips(db, short, days(2))).toEqual([]);
    expect(listClips(db, long, days(2))).toHaveLength(1);
    expect(purgeClips(db, days(2))).toBe(1);
  });

  it('empties Trash after the time each user chose', () => {
    const short = person('short');
    const long = person('long');
    saveSettings(db, short, { trashDays: 7 });
    saveSettings(db, long, { trashDays: 90 });
    const a = createItem(db, short, { type: 'note' }, null);
    const b = createItem(db, long, { type: 'note' }, null);
    trashItem(db, short, a.id);
    trashItem(db, long, b.id);
    expect(purgeTrash(db, days(40))).toBe(1);
    expect(getItem(db, long, b.id).id).toBe(b.id);
    expect(() => getItem(db, short, a.id)).toThrow();
  });
});
