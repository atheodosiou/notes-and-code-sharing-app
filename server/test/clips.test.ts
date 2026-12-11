import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../src/app.js';
import { upsertUserForAccount } from '../src/auth.js';
import { loadConfig } from '../src/config.js';
import { openDb, type DB } from '../src/db/client.js';
import { createClip, guessClip, listClips, purgeClips } from '../src/services/clips.js';

let db: DB;
let app: FastifyInstance;

beforeEach(async () => {
  db = openDb(':memory:');
  app = await buildApp(db, loadConfig({ NODE_ENV: 'test', DATABASE_PATH: ':memory:', WEB_DIST: '/nonexistent', AUTH_MODE: 'dev' }));
});
afterEach(async () => {
  await app.close();
});

const send = (body: string, device = 'Work laptop') =>
  app.inject({ method: 'POST', url: '/api/clips', payload: { body }, headers: { 'x-device-name': encodeURIComponent(device) } });
const list = async () => (await app.inject({ method: 'GET', url: '/api/clips' })).json();

describe('quick paste', () => {
  it('keeps clips newest first, with the device and a delete time 24 hours later', async () => {
    expect((await send('first')).statusCode).toBe(201);
    await send('  indented\nkept as typed\n', 'Home PC');
    const clips = await list();
    expect(clips.map((c: { body: string }) => c.body)).toEqual(['  indented\nkept as typed\n', 'first']);
    expect(clips[0].device).toBe('Home PC');
    expect(new Date(clips[0].expiresAt).getTime() - new Date(clips[0].createdAt).getTime()).toBe(24 * 3600_000);
  });

  it('refuses an empty clip', async () => {
    expect((await send('   \n ')).statusCode).toBe(400);
    expect(await list()).toEqual([]);
  });

  it('clears all of your clips and nobody else’s', async () => {
    const other = upsertUserForAccount(db, { providerId: 'github', accountId: 'x', email: 'someone@else.dev' });
    createClip(db, other.id, { body: 'not yours' }, null);
    await send('mine');
    expect(await list()).toHaveLength(1);
    expect((await app.inject({ method: 'DELETE', url: '/api/clips' })).json()).toEqual({ deleted: 1 });
    expect(await list()).toEqual([]);
    expect(listClips(db, other.id)).toHaveLength(1);
  });

  it('hides and then deletes clips older than 24 hours', async () => {
    await send('soon gone');
    const userId = (db.$client.prepare('SELECT user_id AS id FROM clips').get() as { id: string }).id;
    const later = (hours: number) => new Date(Date.now() + hours * 3600_000);
    expect(listClips(db, userId, later(23))).toHaveLength(1);
    expect(listClips(db, userId, later(25))).toHaveLength(0);
    expect(purgeClips(db, later(23))).toBe(0);
    expect(purgeClips(db, later(25))).toBe(1);
  });

  it.each([
    ['https://example.com/a?b=1', 'link', null],
    ['{"name":"notes","ok":true}', 'code', 'JSON'],
    ['apiVersion: v1\nkind: Pod\nmetadata:\n  name: web\n  labels:\n    - app', 'code', 'YAML'],
    ['SELECT * FROM users WHERE id = 1;', 'code', 'SQL'],
    ['docker system prune -af', 'code', 'Shell'],
    ['#!/usr/bin/env python3\nprint(1)', 'code', 'Python'],
    ['def add(a, b):\n    return a + b', 'code', 'Python'],
    ['Remember to call the bank tomorrow.', 'text', null],
    ['Select one from the list and send it to me', 'text', null],
    ['Note: bring the charger', 'text', null],
  ])('guesses %j', (body, kind, language) => {
    expect(guessClip(body)).toEqual({ kind, language });
  });
});

describe('one clip', () => {
  it('can be removed on its own, and only once', async () => {
    const send = async (body: string) => (await app.inject({ method: 'POST', url: '/api/clips', payload: { body } })).json();
    const first = await send('one');
    await send('two');
    expect((await app.inject({ method: 'DELETE', url: `/api/clips/${first.id}` })).statusCode).toBe(204);
    expect((await app.inject({ method: 'DELETE', url: `/api/clips/${first.id}` })).statusCode).toBe(404);
    const left = (await app.inject({ method: 'GET', url: '/api/clips' })).json();
    expect(left.map((c: { body: string }) => c.body)).toEqual(['two']);
  });
});
