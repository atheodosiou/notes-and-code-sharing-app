import { HocuspocusProvider } from '@hocuspocus/provider';
import type { FastifyInstance } from 'fastify';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import { LIVE_TEXT, LIVE_WS_PATH, type Item, type LiveMessage } from '@notes/shared';
import { buildApp } from '../src/app.js';
import { upsertUserForAccount } from '../src/auth.js';
import { loadConfig } from '../src/config.js';
import { openDb, type DB } from '../src/db/client.js';
import { createLive, findLiveRow, listLive, purgeLive, textOf } from '../src/services/live.js';

let db: DB;
let app: FastifyInstance;
let url: string;
const open: HocuspocusProvider[] = [];

beforeEach(async () => {
  db = openDb(':memory:');
  app = await buildApp(db, loadConfig({ NODE_ENV: 'test', DATABASE_PATH: ':memory:', WEB_DIST: '/nonexistent', AUTH_MODE: 'dev' }));
  const address = await app.listen({ port: 0, host: '127.0.0.1' });
  url = address.replace('http', 'ws') + LIVE_WS_PATH;
});
afterEach(async () => {
  for (const p of open.splice(0)) p.destroy();
  await app.close();
});

const api = (method: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE', path: string, payload?: unknown, headers?: Record<string, string>) =>
  app.inject({ method, url: path, payload: payload as never, headers });

const snippet = async (code = 'echo one'): Promise<Item> =>
  (await api('POST', '/api/items', { type: 'snippet', title: 'Deploy', body: 'private notes', blocks: [{ id: 'b1', language: 'Shell', filename: 'a.sh', code }] })).json();

const start = async (itemId?: string) => (await api('POST', '/api/live', itemId ? { itemId } : {})).json() as { id: string; title: string; language: string };

const until = async (check: () => boolean | Promise<boolean>, what = 'condition') => {
  for (let i = 0; i < 200; i++) {
    if (await check()) return;
    await new Promise((r) => setTimeout(r, 20));
  }
  throw new Error(`Timed out waiting for ${what}`);
};

/** A browser tab: connects and reports whether the server let it in. */
function connect(session: string, token: string) {
  const messages: LiveMessage[] = [];
  const doc = new Y.Doc();
  let refused = false;
  const provider = new HocuspocusProvider({
    url,
    name: session,
    document: doc,
    token,
    onAuthenticationFailed: () => {
      refused = true;
    },
    onStateless: ({ payload }) => messages.push(JSON.parse(payload)),
  });
  open.push(provider);
  return { provider, doc, text: doc.getText(LIVE_TEXT), messages, refused: () => refused };
}

const host = async (session: string) => {
  const { token } = (await api('POST', `/api/live/${session}/ticket`)).json();
  const c = connect(session, token);
  await until(() => c.provider.isSynced, 'host sync');
  return c;
};

const join = async (session: string, name = 'Sam') => (await api('POST', `/api/public/live/${session}/join`, { name })).json() as { guestId: string; token: string };
const me = (session: string, token: string) => api('GET', `/api/public/live/${session}/me`, undefined, { 'x-guest-token': token });
const act = (session: string, guestId: string, action: string) => api('POST', `/api/live/${session}/guests/${guestId}`, { action });

const letIn = async (session: string, name = 'Sam') => {
  const g = await join(session, name);
  await act(session, g.guestId, 'approve');
  const c = connect(session, g.token);
  await until(() => c.provider.isSynced, 'guest sync');
  return { ...g, ...c };
};

describe('live sessions', () => {
  it('starts from a snippet block with its language and text', async () => {
    const item = await snippet('echo hello');
    const s = await start(item.id);
    expect(s).toMatchObject({ title: 'Deploy', language: 'Shell' });
    expect(textOf(findLiveRow(db, s.id)!.state)).toBe('echo hello');
    expect(s.id.length).toBeGreaterThanOrEqual(22);
  });

  it('keeps guests out until the host approves them', async () => {
    const s = await start((await snippet()).id);
    const g = await join(s.id);

    // Waiting: no title, no text, no way into the socket.
    expect((await me(s.id, g.token)).json()).toEqual({ status: 'pending' });
    const early = connect(s.id, g.token);
    await until(early.refused, 'refusal');
    expect(early.text.toString()).toBe('');

    expect((await api('GET', `/api/live/${s.id}`)).json().guests).toMatchObject([{ name: 'Sam', status: 'pending' }]);
    await act(s.id, g.guestId, 'approve');
    expect((await me(s.id, g.token)).json()).toEqual({ status: 'approved', title: 'Deploy', language: 'Shell', canEdit: true });
    const c = connect(s.id, g.token);
    await until(() => c.provider.isSynced && c.text.toString() === 'echo one', 'text');
  });

  it('sends nothing to a denied guest or a made-up token', async () => {
    const s = await start((await snippet()).id);
    const g = await join(s.id);
    await act(s.id, g.guestId, 'deny');
    expect((await me(s.id, g.token)).json()).toEqual({ status: 'denied' });
    for (const token of [g.token, 'made-up']) {
      const c = connect(s.id, token);
      await until(c.refused, 'refusal');
      expect(c.text.toString()).toBe('');
    }
    expect((await me(s.id, 'made-up')).statusCode).toBe(401);
  });

  it('does not let a guest of one session into another', async () => {
    const a = await start((await snippet('first')).id);
    const b = await start((await snippet('second')).id);
    const g = await letIn(a.id);
    const c = connect(b.id, g.token);
    await until(c.refused, 'refusal');
    expect(c.text.toString()).toBe('');
  });

  it('uses a host ticket only once', async () => {
    const s = await start();
    const { token } = (await api('POST', `/api/live/${s.id}/ticket`)).json();
    const first = connect(s.id, token);
    await until(() => first.provider.isSynced, 'sync');
    const second = connect(s.id, token);
    await until(second.refused, 'refusal');
  });

  it('shares edits both ways and writes them to the database', async () => {
    const s = await start((await snippet()).id);
    const h = await host(s.id);
    const g = await letIn(s.id);
    h.text.insert(0, '# host\n');
    await until(() => g.text.toString() === '# host\necho one', 'host edit');
    g.text.insert(g.text.length, '\n# guest');
    await until(() => h.text.toString() === '# host\necho one\n# guest', 'guest edit');
    await until(() => textOf(findLiveRow(db, s.id)!.state) === '# host\necho one\n# guest', 'stored');
  });

  it('ignores edits from a view-only guest, also one already connected', async () => {
    const s = await start((await snippet()).id);
    const h = await host(s.id);
    const g = await letIn(s.id);
    await api('PATCH', `/api/live/${s.id}`, { guestsCanEdit: false });
    await until(() => g.messages.some((m) => m.type === 'meta' && !m.canEdit), 'meta');

    g.text.insert(0, 'nope ');
    h.text.insert(h.text.length, '!');
    await until(() => g.text.toString().endsWith('!'), 'host edit');
    expect(h.text.toString()).toBe('echo one!');

    // The host can still write, and a guest joining now starts read-only.
    const late = await letIn(s.id, 'Late');
    late.text.insert(0, 'nope ');
    h.text.insert(h.text.length, '?');
    await until(() => late.text.toString().endsWith('?'), 'host edit');
    expect(h.text.toString()).toBe('echo one!?');
  });

  it('names cursors with the approved name, whatever the browser claims', async () => {
    const s = await start();
    const h = await host(s.id);
    const g = await letIn(s.id, 'Sam');
    g.provider.awareness!.setLocalStateField('user', { name: 'The Boss', color: 'red' });
    const names = () => [...h.provider.awareness!.getStates().values()].map((v) => v.user?.name);
    await until(() => names().includes('Sam'), 'awareness');
    expect(names()).not.toContain('The Boss');
  });

  it('cuts off a removed guest', async () => {
    const s = await start();
    const h = await host(s.id);
    const g = await letIn(s.id);
    await act(s.id, g.guestId, 'remove');
    await until(() => !g.provider.isSynced, 'disconnect');
    h.text.insert(0, 'secret');
    await new Promise((r) => setTimeout(r, 150));
    expect(g.text.toString()).toBe('');
  });

  it('tells everyone when it ends, and is gone afterwards', async () => {
    const s = await start((await snippet()).id);
    const g = await letIn(s.id);
    expect((await api('DELETE', `/api/live/${s.id}`)).statusCode).toBe(204);
    await until(() => g.messages.some((m) => m.type === 'ended'), 'ended');
    expect((await me(s.id, g.token)).statusCode).toBe(404);
    expect((await api('POST', `/api/public/live/${s.id}/join`, { name: 'x' })).statusCode).toBe(404);
  });

  it('saves as a new snippet, with what is on screen now', async () => {
    const item = await snippet();
    const s = await start(item.id);
    const h = await host(s.id);
    h.text.insert(h.text.length, ' two');
    await until(async () => (await api('POST', `/api/live/${s.id}/save`, { to: 'new' })).json().blocks[0].code === 'echo one two', 'save');
    expect((await api('GET', `/api/items/${item.id}`)).json().blocks[0].code).toBe('echo one');
  });

  it('saves back into the original, and asks before overwriting a newer one', async () => {
    const item = await snippet();
    const s = await start(item.id);
    const first = await api('POST', `/api/live/${s.id}/save`, { to: 'original' });
    expect(first.statusCode).toBe(200);
    expect(first.json()).toMatchObject({ id: item.id, body: 'private notes', version: 2 });

    await api('PUT', `/api/items/${item.id}`, { type: 'snippet', title: 'Deploy', blocks: [{ id: 'b1', code: 'changed elsewhere' }], baseVersion: 2 });
    const clash = await api('POST', `/api/live/${s.id}/save`, { to: 'original' });
    expect(clash.statusCode).toBe(409);
    expect(clash.json().error).toBe('source_changed');
    expect((await api('POST', `/api/live/${s.id}/save`, { to: 'original', force: true })).json().blocks[0].code).toBe('echo one');

    await api('DELETE', `/api/items/${item.id}`);
    expect((await api('POST', `/api/live/${s.id}/save`, { to: 'original' })).json().error).toBe('source_gone');
  });

  it('keeps one user out of another user’s sessions', async () => {
    const other = upsertUserForAccount(db, { providerId: 'test', accountId: 'o', email: 'o@x.y' });
    const theirs = createLive(db, other.id, {});
    for (const [method, path, body] of [
      ['GET', `/api/live/${theirs.id}`],
      ['PATCH', `/api/live/${theirs.id}`, { title: 'mine' }],
      ['POST', `/api/live/${theirs.id}/ticket`],
      ['POST', `/api/live/${theirs.id}/save`, { to: 'new' }],
      ['DELETE', `/api/live/${theirs.id}`],
    ] as const) {
      expect((await api(method, path, body)).statusCode, `${method} ${path}`).toBe(404);
    }
    expect((await api('GET', '/api/live')).json()).toEqual([]);
  });

  it('removes sessions idle for a week', async () => {
    const s = await start();
    expect(purgeLive(db, new Date(Date.now() + 6 * 86_400_000))).toBe(0);
    expect(purgeLive(db, new Date(Date.now() + 8 * 86_400_000))).toBe(1);
    expect(findLiveRow(db, s.id)).toBeUndefined();
    expect(listLive(db, 'anyone')).toEqual([]);
  });
});
