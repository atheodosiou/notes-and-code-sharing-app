import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp, hideToken } from '../src/app.js';
import { upsertUserForAccount } from '../src/auth.js';
import { loadConfig } from '../src/config.js';
import { openDb, type DB } from '../src/db/client.js';
import { createItem } from '../src/services/items.js';

let db: DB;
let app: FastifyInstance;

const config = (extra: Record<string, string> = {}) =>
  loadConfig({ NODE_ENV: 'test', DATABASE_PATH: ':memory:', WEB_DIST: '/nonexistent', SHARE_NAME: 'Alex', ...extra });

beforeEach(async () => {
  db = openDb(':memory:');
  app = await buildApp(db, config());
});
afterEach(async () => {
  await app.close();
});

const api = (method: 'GET' | 'POST' | 'PATCH' | 'DELETE', url: string, payload?: unknown) =>
  app.inject({ method, url, payload: payload as never });

const make = async (title = 'Shared one', extra: Record<string, unknown> = {}) =>
  (
    await api('POST', '/api/items', {
      type: 'snippet',
      title,
      body: `about ${title}`,
      blocks: [{ id: 'secret-block-id', language: 'Shell', filename: 'a.sh', code: `echo ${title}` }],
      tags: ['ops'],
      ...extra,
    })
  ).json() as { id: string };

const share = async (itemId: string, input: Record<string, unknown> = {}) =>
  (await api('POST', `/api/items/${itemId}/share`, input)).json() as { id: string; path: string; expiresAt: string | null };
const open = (path: string) => api('GET', `/api/public${path}`);
const listed = async () => (await api('GET', '/api/shares')).json();

describe('share links', () => {
  it('shows the one shared item, with no private fields', async () => {
    const folder = (await api('POST', '/api/folders', { name: 'Secret folder' })).json();
    const item = await make('Shared one', { folderId: folder.id });
    await make('Other private item');
    const link = await share(item.id);
    expect(link.path).toMatch(/^\/s\/[\w-]{22,}$/);

    const res = await open(link.path);
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(Object.keys(body).sort()).toEqual(['blocks', 'body', 'expiresAt', 'oneTime', 'sharedBy', 'tags', 'title', 'type', 'updatedAt']);
    expect(body.title).toBe('Shared one');
    expect(body.blocks).toEqual([{ language: 'Shell', filename: 'a.sh', code: 'echo Shared one' }]);
    expect(body.sharedBy).toBe('Alex');
    for (const secret of ['Other private item', 'Secret folder', item.id, folder.id, 'secret-block-id', 'localhost.dev']) {
      expect(res.body).not.toContain(secret);
    }
    expect(res.headers['x-robots-tag']).toBe('noindex');
    expect(res.headers['referrer-policy']).toBe('no-referrer');
    expect(res.headers['cache-control']).toBe('no-store');
  });

  it('opens only its own item, and nothing else without the exact token', async () => {
    const a = await make('First');
    const b = await make('Second');
    const linkA = await share(a.id);
    const linkB = await share(b.id);
    expect((await open(linkA.path)).json().title).toBe('First');
    expect((await open(linkB.path)).json().title).toBe('Second');
    for (const bad of [`/s/${a.id}`, `/s/${linkA.id}`, `${linkA.path}x`, linkA.path.slice(0, -1), '/s/%25']) {
      expect((await open(bad)).statusCode).toBe(404);
    }
  });

  it('never stores the token itself', async () => {
    const link = await share((await make()).id);
    const token = link.path.slice('/s/'.length);
    const dump = JSON.stringify(db.$client.prepare('SELECT * FROM share_links').all());
    expect(dump).not.toContain(token);
  });

  it('answers the same 404 for unknown, expired, stopped and trashed', async () => {
    const unknown = (await open('/s/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa')).body;

    const expired = await share((await make('E')).id);
    db.$client.prepare('UPDATE share_links SET expires_at = ? WHERE id = ?').run(Date.now() - 1000, expired.id);

    const stopped = await share((await make('S')).id);
    expect((await api('DELETE', `/api/shares/${stopped.id}`)).statusCode).toBe(204);

    const gone = await make('T');
    const trashed = await share(gone.id);
    await api('DELETE', `/api/items/${gone.id}`);

    for (const link of [expired, stopped, trashed]) {
      const res = await open(link.path);
      expect(res.statusCode).toBe(404);
      expect(res.body).toBe(unknown);
    }
    // Restoring the item does not bring its link back.
    await api('POST', `/api/items/${gone.id}/restore`);
    expect((await open(trashed.path)).statusCode).toBe(404);
  });

  it('stops links when a folder is deleted', async () => {
    const folder = (await api('POST', '/api/folders', { name: 'F' })).json();
    const link = await share((await make('In folder', { folderId: folder.id })).id);
    await api('DELETE', `/api/folders/${folder.id}`);
    expect((await open(link.path)).statusCode).toBe(404);
    expect(await listed()).toEqual([]);
  });

  it('lets a one-time link be opened once', async () => {
    const link = await share((await make()).id, { oneTime: true });
    const first = await open(link.path);
    expect(first.statusCode).toBe(200);
    expect(first.json().oneTime).toBe(true);
    expect((await open(link.path)).statusCode).toBe(404);
    expect((await listed())[0]).toMatchObject({ expired: true, viewCount: 1 });
  });

  it('counts views, and sets the expiry from the chosen lifetime', async () => {
    const item = await make();
    const link = await share(item.id);
    const days = (iso: string) => (new Date(iso).getTime() - Date.now()) / 86400_000;
    expect(days(link.expiresAt!)).toBeCloseTo(7, 2);
    await open(link.path);
    await open(link.path);
    expect((await listed())[0]).toMatchObject({ viewCount: 2, expired: false, itemTitle: 'Shared one' });

    const shorter = (await api('PATCH', `/api/shares/${link.id}`, { lifetime: '1h' })).json();
    expect(shorter.path).toBe(link.path);
    expect(days(shorter.expiresAt) * 24).toBeCloseTo(1, 2);
    const never = (await api('PATCH', `/api/shares/${link.id}`, { lifetime: 'never' })).json();
    expect(never.expiresAt).toBeNull();
  });

  it('keeps one working link per item, and renews an expired one at a new address', async () => {
    const item = await make();
    const first = await share(item.id);
    const second = await share(item.id);
    expect((await open(first.path)).statusCode).toBe(404);
    db.$client.prepare('UPDATE share_links SET expires_at = ? WHERE id = ?').run(Date.now() - 1000, second.id);
    expect((await api('PATCH', `/api/shares/${second.id}`, { lifetime: '7d' })).statusCode).toBe(400);

    const renewed = (await api('POST', `/api/shares/${second.id}/renew`)).json();
    expect(renewed.path).not.toBe(second.path);
    expect((await open(second.path)).statusCode).toBe(404);
    expect((await open(renewed.path)).statusCode).toBe(200);
    expect(await listed()).toHaveLength(1);
  });

  it('stops all links at once, and deleting for good removes them', async () => {
    const item = await make('A');
    const a = await share(item.id);
    const b = await share((await make('B')).id);
    expect((await api('DELETE', '/api/shares')).json()).toEqual({ stopped: 2 });
    expect((await open(a.path)).statusCode).toBe(404);
    expect((await open(b.path)).statusCode).toBe(404);
    await api('DELETE', `/api/items/${item.id}`);
    await api('DELETE', `/api/trash/${item.id}`);
    expect(db.$client.prepare('SELECT count(*) AS n FROM share_links').get()).toEqual({ n: 1 });
  });

  it('cannot touch another user’s items or links', async () => {
    const other = upsertUserForAccount(db, { providerId: 'github', accountId: 'x', email: 'someone@else.dev' });
    const theirs = createItem(db, other.id, { type: 'note', title: 'Theirs' }, null);
    expect((await api('POST', `/api/items/${theirs.id}/share`, {})).statusCode).toBe(404);
  });

  it('keeps tokens out of the log', () => {
    expect(hideToken('/s/abc_DEF-123')).toBe('/s/[hidden]');
    expect(hideToken('/api/public/s/abc_DEF-123?x=1')).toBe('/api/public/s/[hidden]?x=1');
    expect(hideToken('/api/shares/abc')).toBe('/api/shares/abc');
  });

  it('allows only 30 opens a minute from one address', async () => {
    const statuses: number[] = [];
    for (let i = 0; i < 31; i++) statuses.push((await open('/s/nope')).statusCode);
    expect(statuses.filter((s) => s === 404)).toHaveLength(30);
    expect(statuses.at(-1)).toBe(429);
  });

  it('works without a login in cloudflare mode, while everything else stays closed', async () => {
    const link = await share((await make()).id);
    // The same database and key file stand in for the running server.
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'notes-share-'));
    const cf = await buildApp(
      db,
      config({
        DATABASE_PATH: path.join(dir, 'x.db'),
        AUTH_MODE: 'cloudflare',
        CF_ACCESS_TEAM: 'example',
        CF_ACCESS_AUD: 'aud',
        ALLOWED_EMAILS: 'me@example.com',
      }),
    );
    expect((await cf.inject({ method: 'GET', url: `/api/public${link.path}` })).statusCode).toBe(200);
    for (const url of ['/api/items', '/api/shares', '/api/me', '/%61pi/items', '/api/public/s/../../items', '/api/public/other']) {
      expect((await cf.inject({ method: 'GET', url })).statusCode, url).toBeGreaterThanOrEqual(401);
    }
    expect((await cf.inject({ method: 'GET', url: '/%61pi/me' })).statusCode).toBe(401);
    await cf.close();
    fs.rmSync(dir, { recursive: true, force: true });
  });
});
