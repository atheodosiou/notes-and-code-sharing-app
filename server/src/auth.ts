import type { FastifyInstance, FastifyRequest } from 'fastify';
import { and, eq } from 'drizzle-orm';
import { createRemoteJWKSet, jwtVerify } from 'jose';
import { nanoid } from 'nanoid';
import type { Config } from './config.js';
import type { DB } from './db/client.js';
import { account, user } from './db/schema.js';

export interface AuthUser {
  id: string;
  email: string;
  name: string | null;
}

declare module 'fastify' {
  interface FastifyRequest {
    user: AuthUser | null;
  }
}

/**
 * Finds or creates the user for one provider login.
 * One user can have many accounts (one per provider). Phase 2 logins
 * (Google, GitHub, ...) end up here too, linked by verified email.
 */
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
const OPEN_ROUTES = ['/api/health', '/api/public/s/:token', '/api/public/live/:id/join', '/api/public/live/:id/me'];

export function registerAuth(app: FastifyInstance, db: DB, config: Config) {
  app.decorateRequest('user', null);
  const cache = new Map<string, AuthUser>();

  const jwks =
    config.AUTH_MODE === 'cloudflare'
      ? createRemoteJWKSet(new URL(`https://${config.CF_ACCESS_TEAM}.cloudflareaccess.com/cdn-cgi/access/certs`))
      : null;

  async function resolve(req: FastifyRequest): Promise<AuthUser | 'not_allowed' | null> {
    if (config.AUTH_MODE === 'dev') {
      const key = `dev:${config.OWNER_EMAIL}`;
      let u = cache.get(key);
      if (!u) {
        u = upsertUserForAccount(db, { providerId: 'dev', accountId: config.OWNER_EMAIL, email: config.OWNER_EMAIL, name: 'Owner' });
        cache.set(key, u);
      }
      return u;
    }

    const token = req.headers['cf-access-jwt-assertion'];
    if (typeof token !== 'string' || !jwks) return null;
    try {
      const { payload } = await jwtVerify(token, jwks, {
        issuer: `https://${config.CF_ACCESS_TEAM}.cloudflareaccess.com`,
        audience: config.CF_ACCESS_AUD,
      });
      const email = typeof payload.email === 'string' ? payload.email.toLowerCase() : '';
      if (!email || !payload.sub) return null;
      if (!config.ALLOWED_EMAILS.includes(email)) return 'not_allowed';
      const key = `cf:${payload.sub}`;
      let u = cache.get(key);
      if (!u) {
        u = upsertUserForAccount(db, { providerId: 'cloudflare-access', accountId: payload.sub, email });
        cache.set(key, u);
      }
      return u;
    } catch {
      return null;
    }
  }

  app.addHook('onRequest', async (req, reply) => {
    // Judge by the route that matched, not the raw address: "/%61pi/items" also reaches /api/items.
    const url = req.url.split('?')[0] ?? '';
    const route = req.routeOptions.url ?? '';
    if (!url.startsWith('/api/') && !route.startsWith('/api/')) return;
    if (OPEN_ROUTES.includes(route)) return;
    const result = await resolve(req);
    if (result === 'not_allowed') return reply.code(403).send({ error: 'not_allowed' });
    if (!result) return reply.code(401).send({ error: 'unauthorized' });
    req.user = result;
  });
}
