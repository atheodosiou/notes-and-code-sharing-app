import type { FastifyInstance, FastifyRequest } from 'fastify';
import { and, eq } from 'drizzle-orm';
import { nanoid } from 'nanoid';
import type { Accounts } from './accounts.js';
import type { Config } from './config.js';
import type { DB } from './db/client.js';
import { account, user } from './db/schema.js';

export interface AuthUser {
  id: string;
  email: string;
  name: string | null;
  image?: string | null;
}

declare module 'fastify' {
  interface FastifyRequest {
    user: AuthUser | null;
  }
}

/** Finds or creates the user for one provider login. Used by dev mode and tests. */
export function upsertUserForAccount(
  db: DB,
  input: { providerId: string; accountId: string; email: string; name?: string | null },
): AuthUser {
  const email = input.email.toLowerCase();
  return db.transaction((tx) => {
    const linked = tx
      .select({ id: user.id, email: user.email, name: user.name })
      .from(account)
      .innerJoin(user, eq(user.id, account.userId))
      .where(and(eq(account.providerId, input.providerId), eq(account.accountId, input.accountId)))
      .get();
    if (linked) return { ...linked, name: linked.name || null };

    let found = tx.select({ id: user.id, email: user.email, name: user.name }).from(user).where(eq(user.email, email)).get();
    if (!found) {
      const id = nanoid();
      tx.insert(user).values({ id, email, name: input.name ?? '', emailVerified: true }).run();
      found = { id, email, name: input.name ?? '' };
    }
    tx.insert(account).values({ id: nanoid(), userId: found.id, providerId: input.providerId, accountId: input.accountId }).run();
    return { ...found, name: found.name || null };
  });
}

/** The only API routes that answer without a login. */
const OPEN_ROUTES = ['/api/health', '/api/auth-config', '/api/auth/*', '/api/public/s/:token', '/api/public/live/:id/join', '/api/public/live/:id/me'];

/** The request as the web standard Request that Better Auth expects. */
export function headersOf(req: FastifyRequest): Headers {
  const headers = new Headers();
  for (const [k, v] of Object.entries(req.headers)) if (v !== undefined) headers.set(k, Array.isArray(v) ? v.join(', ') : v);
  // Never what the browser claims: this is what the rate limits count by.
  headers.set('x-client-ip', req.ip);
  return headers;
}

export function registerAuth(app: FastifyInstance, db: DB, config: Config, accounts: Accounts | null) {
  app.decorateRequest('user', null);
  let owner: AuthUser | undefined;
  const origin = new URL(config.APP_URL).origin;

  async function resolve(req: FastifyRequest): Promise<AuthUser | null> {
    if (!accounts) {
      owner ??= upsertUserForAccount(db, { providerId: 'dev', accountId: config.OWNER_EMAIL, email: config.OWNER_EMAIL, name: 'Owner' });
      return owner;
    }
    const found = await accounts.api.getSession({ headers: headersOf(req) });
    if (!found) return null;
    const { id, email, name, image } = found.user;
    return { id, email, name: name || null, image: image ?? null };
  }

  app.addHook('onRequest', async (req, reply) => {
    // Judge by the route that matched, not the raw address: "/%61pi/items" also reaches /api/items.
    const url = req.url.split('?')[0] ?? '';
    const route = req.routeOptions.url ?? '';
    if (!url.startsWith('/api/') && !route.startsWith('/api/')) return;
    if (OPEN_ROUTES.includes(route)) return;
    // A cookie alone is not proof that our own page sent the request.
    if (accounts && req.method !== 'GET' && req.method !== 'HEAD' && req.headers.origin && req.headers.origin !== origin) {
      return reply.code(403).send({ error: 'bad_origin' });
    }
    const result = await resolve(req);
    if (!result) return reply.code(401).send({ error: 'unauthorized' });
    req.user = result;
  });
}

/** Hands /api/auth/* over to Better Auth. */
export function registerAccountRoutes(app: FastifyInstance, config: Config, accounts: Accounts) {
  app.route({
    method: ['GET', 'POST'],
    url: '/api/auth/*',
    handler: async (req, reply) => {
      const headers = headersOf(req);
      headers.delete('content-length');
      const res = await accounts.handler(
        new Request(new URL(req.url, config.APP_URL), {
          method: req.method,
          headers,
          body: req.method === 'POST' && req.body !== undefined ? JSON.stringify(req.body) : undefined,
        }),
      );
      reply.code(res.status);
      res.headers.forEach((value, key) => {
        if (key !== 'set-cookie') reply.header(key, value);
      });
      const cookies = res.headers.getSetCookie();
      if (cookies.length) reply.header('set-cookie', cookies);
      reply.header('Cache-Control', 'no-store');
      return reply.send(res.body ? Buffer.from(await res.arrayBuffer()) : null);
    },
  });
}
