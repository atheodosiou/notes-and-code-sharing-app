import type { FastifyInstance } from 'fastify';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { ImportResult, Item, NotesExport } from '@notes/shared';
import { buildApp } from '../src/app.js';
import { upsertUserForAccount } from '../src/auth.js';
import { loadConfig } from '../src/config.js';
import { openDb, type DB } from '../src/db/client.js';
import { createItem } from '../src/services/items.js';
import { exportData, exportFiles, fromMarkdown, toMarkdown } from '../src/services/transfer.js';

let db: DB;
let app: FastifyInstance;

const start = async () => {
  db = openDb(':memory:');
  app = await buildApp(db, loadConfig({ NODE_ENV: 'test', DATABASE_PATH: ':memory:', WEB_DIST: '/nonexistent', AUTH_MODE: 'dev' }));
};
beforeEach(start);
afterEach(async () => {
  await app.close();
});

const api = (method: 'GET' | 'POST' | 'DELETE', url: string, payload?: unknown) => app.inject({ method, url, payload: payload as never });
const folder = async (name: string, parentId: string | null = null) => (await api('POST', '/api/folders', { name, parentId })).json() as { id: string };
const code = 'echo "```"\nls\n';

async function fill() {
  const work = await folder('Work');
  const infra = await folder('Infra', work.id);
  await api('POST', '/api/items', {
    type: 'snippet',
    title: 'Deploy: prod/web?',
    body: 'Run **this**.',
    blocks: [
      { id: 'a', language: 'Shell', filename: 'x.sh', code },
      { id: 'b', language: 'YAML', filename: '', code: 'a: 1' },
    ],
    tags: ['ops', 'ci'],
    folderId: infra.id,
    pinned: true,
  });
  await api('POST', '/api/items', { type: 'note', title: 'Plain', body: '# Heading\n\ntext' });
  const gone = (await api('POST', '/api/items', { type: 'note', title: 'In trash' })).json() as Item;
  await api('DELETE', `/api/items/${gone.id}`);
}

const content = (e: NotesExport) =>
  e.items.map(({ blocks, folderId, ...rest }) => ({
    ...rest,
    blocks: blocks.map(({ id: _id, ...b }) => b),
    folder: e.folders.find((f) => f.id === folderId)?.name ?? null,
  }));

describe('export and import', () => {
  it('exports JSON without Trash, as a download', async () => {
    await fill();
    const res = await api('GET', '/api/export?format=json');
    expect(res.headers['content-disposition']).toMatch(/attachment; filename="byteferry-\d{4}-\d\d-\d\d\.json"/);
    expect((res.json() as NotesExport).items.map((i) => i.title)).toEqual(['Deploy: prod/web?', 'Plain']);
  });

  it('puts a JSON export back as it was, and reuses folders', async () => {
    await fill();
    const dump = (await api('GET', '/api/export?format=json')).body;
    const before = JSON.parse(dump) as NotesExport;
    await app.close();
    await start();

    const first = (await api('POST', '/api/import', { files: [{ name: 'x.json', content: dump }] })).json() as ImportResult;
    expect(first).toEqual({ items: 2, folders: 2, skipped: [] });
    const after = (await api('GET', '/api/export?format=json')).json() as NotesExport;
    expect(content(after)).toEqual(content(before));

    const again = (await api('POST', '/api/import', { files: [{ name: 'x.json', content: dump }] })).json() as ImportResult;
    expect(again).toEqual({ items: 2, folders: 0, skipped: [] });
  });

  it('writes one safe .md file per item, in folder directories', async () => {
    await fill();
    const user = upsertUserForAccount(db, { providerId: 'dev', accountId: 'me@localhost.dev', email: 'me@localhost.dev' }).id;
    createItem(db, user, { type: 'note', title: 'plain' }, null);
    createItem(db, user, { type: 'note', title: '../..\\CON' }, null);
    const paths = exportFiles(exportData(db, user)).map((f) => f.path);
    expect(paths).toContain('Work/Infra/Deploy prod web.md');
    expect(paths).toContain('plain (2).md');
    for (const p of paths) expect(p).not.toMatch(/(^|\/)\.\.(\/|$)|\\/);
  });

  it('reads its own Markdown back exactly', async () => {
    await fill();
    const dump = (await api('GET', '/api/export?format=json')).json() as NotesExport;
    for (const item of dump.items) {
      const { input } = fromMarkdown('x.md', toMarkdown(item));
      expect(input).toMatchObject({ type: item.type, title: item.title, body: item.body, tags: item.tags, pinned: item.pinned });
      expect(input.blocks.map((b) => [b.language, b.filename, b.code])).toEqual(item.blocks.map((b) => [b.language, b.filename, b.code]));
    }
  });

  it('sends a zip', async () => {
    await fill();
    const res = await api('GET', '/api/export?format=zip');
    expect(res.headers['content-type']).toBe('application/zip');
    expect(res.rawPayload.subarray(0, 2).toString()).toBe('PK');
    expect(res.rawPayload.includes('Work/Infra/Deploy prod web.md')).toBe(true);
  });

  it('takes any .md file as a note, and says what it could not read', async () => {
    const res = (
      await api('POST', '/api/import', {
        files: [
          { name: 'Shopping.md', content: '---\ntags: [home, food]\n---\n- milk\r\n- eggs' },
          { name: 'photo.png', content: 'x' },
          { name: 'bad.json', content: '{"hello":1}' },
        ],
      })
    ).json() as ImportResult;
    expect(res.items).toBe(1);
    expect(res.skipped).toHaveLength(2);
    const [item] = (await api('GET', '/api/items')).json();
    expect(item).toMatchObject({ title: 'Shopping', type: 'note', tags: ['food', 'home'] });
  });

  it('answers 400 when nothing could be imported', async () => {
    expect((await api('POST', '/api/import', { files: [{ name: 'bad.json', content: 'no' }] })).statusCode).toBe(400);
    expect((await api('POST', '/api/import', {})).statusCode).toBe(400);
  });
});
