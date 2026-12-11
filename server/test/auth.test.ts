import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { LIMITS } from '@notes/shared';
import { purgeUnverified } from '../src/accounts.js';
import { buildApp, hideToken } from '../src/app.js';
import { loadConfig } from '../src/config.js';
import { openDb, type DB } from '../src/db/client.js';
import type { Mail } from '../src/mail.js';

const APP = 'http://localhost:5173';
const PASSWORD = 'a long enough password';

let db: DB;
let app: FastifyInstance;
let mail: Mail[];

beforeEach(async () => {
  db = openDb(':memory:');
  mail = [];
  app = await buildApp(db, loadConfig({ NODE_ENV: 'test', DATABASE_PATH: ':memory:', WEB_DIST: '/nonexistent' }), async (m) => {
    mail.push(m);
  });
});
afterEach(async () => {
  await app.close();
});

const call = (method: 'GET' | 'POST', url: string, payload?: unknown, cookie = '', origin = APP) =>
  app.inject({ method, url, payload: payload as never, headers: { origin, ...(cookie ? { cookie } : {}) } });

const cookiesOf = (res: { cookies: { name: string; value: string }[] }) =>
  res.cookies.filter((c) => c.value).map((c) => `${c.name}=${c.value}`).join('; ');

/** Opens the link of the last email, as the person would. */
const follow = (cookie = '') => {
  const url = new URL(mail.at(-1)!.action.url);
  return call('GET', url.pathname + url.search, undefined, cookie);
};

const signUp = (email: string, name = 'Maria Papadopoulou', password = PASSWORD) =>
  call('POST', '/api/auth/sign-up/email', { email, name, password, callbackURL: '/' });
const signIn = (email: string, password = PASSWORD) => call('POST', '/api/auth/sign-in/email', { email, password, callbackURL: '/' });

/** A new, activated account, signed in. */
async function member(email: string): Promise<string> {
  await signUp(email);
  await follow();
  return cookiesOf(await signIn(email));
}

describe('accounts', () => {
  it('keeps everything closed until you are signed in', async () => {
    expect((await call('GET', '/api/items')).statusCode).toBe(401);
    expect((await call('GET', '/api/me')).statusCode).toBe(401);
    expect((await call('GET', '/api/auth-config')).json()).toEqual({ mode: 'accounts', github: false });
  });

  it('needs the emailed link before the first sign-in', async () => {
    expect((await signUp('maria@example.com')).statusCode).toBe(200);
    expect(mail.at(-1)).toMatchObject({ to: 'maria@example.com', subject: 'Activate your Byteferry account' });
    const early = await signIn('maria@example.com');
    expect(early.statusCode).toBe(403);
    expect(early.json().code).toBe('EMAIL_NOT_VERIFIED');

    const activated = await follow();
    expect(activated.statusCode).toBe(302);
    const me = await call('GET', '/api/me', undefined, cookiesOf(activated));
    expect(me.json()).toMatchObject({ email: 'maria@example.com', name: 'Maria Papadopoulou', image: null, authMode: 'accounts' });
  });

  it('refuses short passwords and does not say who has an account', async () => {
    expect((await signUp('x@example.com', 'X', 'short')).statusCode).toBe(400);
    await member('maria@example.com');
    const again = await signUp('maria@example.com', 'Somebody else', 'another long password');
    expect(again.statusCode).toBe(200);
    expect(mail.at(-1)!.subject).toBe('You already have a Byteferry account');
    expect((await signIn('maria@example.com', 'another long password')).statusCode).toBe(401);
  });

  it('gives each person only their own data', async () => {
    const a = await member('a@example.com');
    const b = await member('b@example.com');
    const made = await call('POST', '/api/items', { type: 'note', title: 'secret recipe' }, a);
    expect(made.statusCode).toBe(201);
    expect((await call('GET', '/api/items', undefined, b)).json()).toEqual([]);
    expect((await call('GET', '/api/items?q=secret', undefined, b)).json()).toEqual([]);
    expect((await call('GET', '/api/items?q=secret', undefined, a)).json()).toHaveLength(1);
    expect((await call('GET', `/api/items/${made.json().id}`, undefined, b)).statusCode).toBe(404);
  });

  it('resets a forgotten password and signs every device out', async () => {
    const old = await member('maria@example.com');
    await call('POST', '/api/auth/request-password-reset', { email: 'maria@example.com', redirectTo: '/reset-password' });
    expect(mail.at(-1)!.subject).toBe('Reset your Byteferry password');
    const link = await follow();
    const token = new URL(link.headers.location as string, APP).searchParams.get('token');
    expect((await call('POST', '/api/auth/reset-password', { token, newPassword: 'the new long password' })).statusCode).toBe(200);
    expect((await call('GET', '/api/me', undefined, old)).statusCode).toBe(401);
    expect((await signIn('maria@example.com')).statusCode).toBe(401);
    expect((await signIn('maria@example.com', 'the new long password')).statusCode).toBe(200);
  });

  it('signs out', async () => {
    const cookie = await member('maria@example.com');
    expect((await call('POST', '/api/auth/sign-out', {}, cookie)).statusCode).toBe(200);
    expect((await call('GET', '/api/me', undefined, cookie)).statusCode).toBe(401);
  });

  it('ignores changes sent by another site', async () => {
    const cookie = await member('maria@example.com');
    const res = await call('POST', '/api/items', { type: 'note', title: 'x' }, cookie, 'https://evil.example');
    expect(res.statusCode).toBe(403);
    expect((await call('GET', '/api/items', undefined, cookie)).json()).toEqual([]);
  });

  it('stores only a picture it copied itself', async () => {
    const cookie = await member('maria@example.com');
    await call('POST', '/api/auth/update-user', { name: '  New Name  ', image: 'https://evil.example/pixel.png' }, cookie);
    expect((await call('GET', '/api/me', undefined, cookie)).json()).toMatchObject({ name: 'New Name', image: null });
  });

  it('deletes the account with everything in it', async () => {
    const cookie = await member('maria@example.com');
    await call('POST', '/api/items', { type: 'note', title: 'gone soon' }, cookie);
    expect((await call('POST', '/api/auth/delete-user', { password: 'wrong password!' }, cookie)).statusCode).toBe(400);
    expect((await call('POST', '/api/auth/delete-user', { password: PASSWORD }, cookie)).statusCode).toBe(200);
    for (const table of ['user', 'account', 'session', 'items', 'items_fts']) {
      expect(db.$client.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get(), table).toEqual({ n: 0 });
    }
  });

  it('stops saving when the storage is full', async () => {
    const cookie = await member('maria@example.com');
    await call('POST', '/api/items', { type: 'note', title: 'big' }, cookie);
    db.$client.prepare('UPDATE items SET body = hex(zeroblob(?))').run(LIMITS.storage / 2);
    const res = await call('POST', '/api/items', { type: 'note', title: 'one more' }, cookie);
    expect(res.statusCode).toBe(413);
    expect(res.json().error).toBe('storage_full');
    expect((await call('GET', '/api/account/usage', undefined, cookie)).json().limit).toBe(LIMITS.storage);
  });

  it('frees addresses that were never activated', async () => {
    await signUp('nobody@example.com');
    await member('maria@example.com');
    expect(purgeUnverified(db)).toBe(0);
    expect(purgeUnverified(db, new Date(Date.now() + 8 * 86_400_000))).toBe(1);
  });

  it('will not start in production without a way to send email', () => {
    expect(() => loadConfig({ NODE_ENV: 'production' })).toThrow(/RESEND_API_KEY/);
  });
});

describe('log', () => {
  it('never holds the secrets that travel in an address', () => {
    expect(hideToken('/s/abc123')).toBe('/s/[hidden]');
    expect(hideToken('/api/public/s/abc123')).toBe('/api/public/s/[hidden]');
    expect(hideToken('/api/auth/verify-email?token=abc.def&callbackURL=%2F')).toBe('/api/auth/verify-email?token=[hidden]&callbackURL=%2F');
    expect(hideToken('/api/auth/reset-password/abc123?callbackURL=%2F')).toBe('/api/auth/reset-password/[hidden]?callbackURL=%2F');
    expect(hideToken('/reset-password?token=abc123')).toBe('/reset-password?token=[hidden]');
    expect(hideToken('/api/auth/callback/github?code=abc&state=def')).toBe('/api/auth/callback/github?code=[hidden]&state=[hidden]');
    expect(hideToken('/api/items?q=docker')).toBe('/api/items?q=docker');
  });
});
