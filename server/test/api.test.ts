import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../src/app.js';
import { upsertUserForAccount } from '../src/auth.js';
import { loadConfig } from '../src/config.js';
import { openDb, type DB } from '../src/db/client.js';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { backupDb } from '../src/backup.js';
import { purgeTrash } from '../src/services/items.js';

let db: DB;
let app: FastifyInstance;

const snippet = {
  type: 'snippet',
  title: 'Docker cleanup',
  body: 'Free disk space on the build VM.',
  blocks: [{ id: 'b1', language: 'Shell', filename: 'weekly.sh', code: 'docker system df\ndocker image prune -f' }],
  tags: ['#Docker', 'bash'],
};

beforeEach(async () => {
  db = openDb(':memory:');
  app = await buildApp(db, loadConfig({ NODE_ENV: 'test', DATABASE_PATH: ':memory:', WEB_DIST: '/nonexistent' }));
});
afterEach(async () => {
  await app.close();
});

const api = (method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE', url: string, payload?: unknown, device?: string) =>
  app.inject({ method, url, payload: payload as never, headers: device ? { 'x-device-name': encodeURIComponent(device) } : {} });

describe('items', () => {
  it('creates a snippet, cleans its tags and remembers the device', async () => {
    const res = await api('POST', '/api/items', snippet, 'Work laptop');
    expect(res.statusCode).toBe(201);
    const item = res.json();
    expect(item.tags).toEqual(['bash', 'docker']);
    expect(item.version).toBe(1);
    expect(item.updatedDevice).toBe('Work laptop');

    const list = (await api('GET', '/api/items')).json();
    expect(list).toHaveLength(1);
    expect(list[0].preview).toBe('docker system df');
    expect(list[0].language).toBe('Shell');
  });

  it('refuses a save made on top of an older version', async () => {
    const item = (await api('POST', '/api/items', snippet)).json();
    const first = await api('PUT', `/api/items/${item.id}`, { ...snippet, title: 'From home', baseVersion: 1 }, 'Home PC');
    expect(first.statusCode).toBe(200);
    expect(first.json().version).toBe(2);

    const stale = await api('PUT', `/api/items/${item.id}`, { ...snippet, title: 'From work', baseVersion: 1 }, 'Work laptop');
    expect(stale.statusCode).toBe(409);
    expect(stale.json().current.title).toBe('From home');
    expect(stale.json().current.updatedDevice).toBe('Home PC');

    // "Keep mine": save again on top of the version the server has now.
    const keep = await api('PUT', `/api/items/${item.id}`, { ...snippet, title: 'From work', baseVersion: 2 });
    expect(keep.statusCode).toBe(200);
    expect(keep.json().title).toBe('From work');
  });

  it('pins without changing the version', async () => {
    const item = (await api('POST', '/api/items', snippet)).json();
    const pinned = (await api('PATCH', `/api/items/${item.id}`, { pinned: true })).json();
    expect(pinned.pinned).toBe(true);
    expect(pinned.version).toBe(1);
    expect((await api('GET', '/api/items?view=pinned')).json()).toHaveLength(1);
  });

  it('finds items by words in the title, the code and the tags, including unfinished words', async () => {
    await api('POST', '/api/items', snippet);
    await api('POST', '/api/items', { type: 'note', title: 'Migration plan', body: 'Move auth to the new cluster', tags: ['k8s'] });
    const q = async (s: string) => (await api('GET', `/api/items?q=${encodeURIComponent(s)}`)).json().map((i: { title: string }) => i.title);
    expect(await q('dock')).toEqual(['Docker cleanup']);
    expect(await q('prune')).toEqual(['Docker cleanup']);
    expect(await q('cluster')).toEqual(['Migration plan']);
    expect(await q('k8s')).toEqual(['Migration plan']);
    expect(await q('"); DROP TABLE items; --')).toEqual([]);
    expect(await q('nothing-like-this')).toEqual([]);
  });

  it('rejects bad input with a readable message', async () => {
    const res = await api('POST', '/api/items', { type: 'poem' });
    expect(res.statusCode).toBe(400);
    expect(res.json().error).toBe('bad_request');
  });
});

describe('folders', () => {
  it('counts items in subfolders and filters a folder with its subfolders', async () => {
    const work = (await api('POST', '/api/folders', { name: 'Work' })).json();
    const infra = (await api('POST', '/api/folders', { name: 'Infra', parentId: work.id })).json();
    await api('POST', '/api/items', { ...snippet, folderId: infra.id });
    await api('POST', '/api/items', { type: 'note', title: 'Top level' });

    const folders = (await api('GET', '/api/folders')).json();
    expect(folders.find((f: { id: string }) => f.id === work.id).count).toBe(1);
    expect((await api('GET', `/api/items?folder=${work.id}`)).json()).toHaveLength(1);
    expect((await api('GET', '/api/items')).json()[0].folderPath ?? null).toBeNull();
  });

  it('does not let a folder go inside itself', async () => {
    const a = (await api('POST', '/api/folders', { name: 'A' })).json();
    const b = (await api('POST', '/api/folders', { name: 'B', parentId: a.id })).json();
    const res = await api('PATCH', `/api/folders/${a.id}`, { parentId: b.id });
    expect(res.statusCode).toBe(400);
  });

  it('moves the items of a deleted folder to Trash, and restores them to All items', async () => {
    const work = (await api('POST', '/api/folders', { name: 'Work' })).json();
    const item = (await api('POST', '/api/items', { ...snippet, folderId: work.id })).json();
    expect((await api('DELETE', `/api/folders/${work.id}`)).json()).toEqual({ trashed: 1 });

    const trash = (await api('GET', '/api/items?view=trash')).json();
    expect(trash[0].folderPath).toBe('Work');
    const restored = (await api('POST', `/api/items/${item.id}/restore`)).json();
    expect(restored.folderId).toBeNull();
    expect(restored.deletedAt).toBeNull();
  });
});

describe('trash', () => {
  it('only deletes for good what is already in Trash', async () => {
    const item = (await api('POST', '/api/items', snippet)).json();
    expect((await api('DELETE', `/api/trash/${item.id}`)).statusCode).toBe(404);
    await api('DELETE', `/api/items/${item.id}`);
    expect((await api('GET', '/api/counts')).json()).toMatchObject({ all: 0, trash: 1 });
    expect((await api('DELETE', `/api/trash/${item.id}`)).statusCode).toBe(204);
    expect((await api('GET', '/api/counts')).json()).toMatchObject({ all: 0, trash: 0 });
    // Unused tags go away with the item.
    expect((await api('GET', '/api/tags')).json()).toEqual([]);
  });

  it('empties items older than 30 days on its own', async () => {
    const item = (await api('POST', '/api/items', snippet)).json();
    await api('DELETE', `/api/items/${item.id}`);
    expect(purgeTrash(db, new Date(Date.now() + 29 * 86400_000))).toBe(0);
    expect(purgeTrash(db, new Date(Date.now() + 31 * 86400_000))).toBe(1);
  });
});

describe('accounts (ready for more login providers)', () => {
  it('links several provider logins with the same email to one user', () => {
    const a = upsertUserForAccount(db, { providerId: 'cloudflare-access', accountId: 'sub-1', email: 'Me@Example.com' });
    const b = upsertUserForAccount(db, { providerId: 'github', accountId: '12345', email: 'me@example.com' });
    const again = upsertUserForAccount(db, { providerId: 'github', accountId: '12345', email: 'me@example.com' });
    expect(b.id).toBe(a.id);
    expect(again.id).toBe(a.id);
  });

  it('keeps each user to their own items', async () => {
    const other = upsertUserForAccount(db, { providerId: 'github', accountId: 'x', email: 'someone@else.dev' });
    const { createItem, listItems } = await import('../src/services/items.js');
    createItem(db, other.id, { type: 'note', title: 'Not yours' }, null);
    expect((await api('GET', '/api/items')).json()).toHaveLength(0);
    expect(listItems(db, other.id, { view: 'all' })).toHaveLength(1);
  });
});

describe('cloudflare mode', () => {
  it('turns away requests without a valid Access token', async () => {
    const cf = await buildApp(
      db,
      loadConfig({
        NODE_ENV: 'test',
        AUTH_MODE: 'cloudflare',
        CF_ACCESS_TEAM: 'example',
        CF_ACCESS_AUD: 'aud',
        ALLOWED_EMAILS: 'me@example.com',
        WEB_DIST: '/nonexistent',
      }),
    );
    expect((await cf.inject({ method: 'GET', url: '/api/items' })).statusCode).toBe(401);
    expect((await cf.inject({ method: 'GET', url: '/api/items', headers: { 'cf-access-jwt-assertion': 'not-a-jwt' } })).statusCode).toBe(401);
    expect((await cf.inject({ method: 'GET', url: '/api/health' })).statusCode).toBe(200);
    await cf.close();
  });

  it('will not start without its settings', () => {
    expect(() => loadConfig({ AUTH_MODE: 'cloudflare' })).toThrow(/CF_ACCESS_TEAM/);
  });
});

describe('backups', () => {
  it('writes a readable copy and keeps only the newest ones', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'notes-backup-'));
    const file = path.join(dir, 'live.db');
    const live = openDb(file);
    const { createItem } = await import('../src/services/items.js');
    const { upsertUserForAccount: up } = await import('../src/auth.js');
    const u = up(live, { providerId: 'dev', accountId: 'x', email: 'x@y.dev' });
    createItem(live, u.id, { type: 'note', title: 'Keep me' }, null);
    const out = path.join(dir, 'backups');
    for (let i = 0; i < 4; i++) await backupDb(live, out, 3, new Date(Date.UTC(2026, 0, i + 1)));
    const files = fs.readdirSync(out).sort();
    expect(files).toHaveLength(3);
    expect(files[0]).toBe('notes-2026-01-02-00-00-00.db');
    const copy = openDb(path.join(out, files[2]!));
    expect(copy.$client.prepare('SELECT title FROM items').get()).toEqual({ title: 'Keep me' });
    copy.$client.close();
    live.$client.close();
    fs.rmSync(dir, { recursive: true, force: true });
  });
});
