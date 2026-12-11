import fs from 'node:fs';
import path from 'node:path';
import Fastify, { type FastifyInstance, type FastifyRequest } from 'fastify';
import helmet from '@fastify/helmet';
import rateLimit from '@fastify/rate-limit';
import fastifyStatic from '@fastify/static';
import { ZodError } from 'zod';
import {
  IMPORT_MAX_BYTES,
  LIMITS,
  listQuerySchema,
  liveGuestActionSchema,
  liveJoinSchema,
  type ConflictBody,
  type LiveSessionDetail,
  type Me,
} from '@notes/shared';
import { createLiveHub } from './live/hub.js';
import { createLive, deleteLive, getLive, listLive, ownLiveRow, saveLive, updateLive } from './services/live.js';
import { createAccounts } from './accounts.js';
import { registerAccountRoutes, registerAuth } from './auth.js';
import { createMailer, type Mailer } from './mail.js';
import type { Config } from './config.js';
import type { DB } from './db/client.js';
import { clearClips, deleteClip, createClip, listClips } from './services/clips.js';
import { HttpError } from './services/errors.js';
import {
  createShare,
  listShares,
  loadShareKey,
  renewShare,
  revokeAllShares,
  revokeShare,
  updateShare,
  viewShare,
} from './services/shares.js';
import { storageUsed } from './services/quota.js';
import { getSettings, saveSettings } from './services/settings.js';
import { exportData, exportZip, importFiles } from './services/transfer.js';
import { createFolder, deleteFolder, listFolders, updateFolder } from './services/folders.js';
import {
  counts,
  createItem,
  deleteForever,
  emptyTrash,
  getItem,
  listItems,
  listTags,
  patchItem,
  restoreItem,
  trashItem,
  updateItem,
} from './services/items.js';

/** The name each browser gives itself ("Work laptop"), sent with every save. */
function deviceOf(req: FastifyRequest): string | null {
  const raw = req.headers['x-device-name'];
  if (typeof raw !== 'string' || !raw) return null;
  try {
    return decodeURIComponent(raw).trim().slice(0, LIMITS.deviceName) || null;
  } catch {
    return null;
  }
}

function uid(req: FastifyRequest): string {
  if (!req.user) throw new HttpError(401, 'unauthorized');
  return req.user.id;
}

/** A share link in a log would be a working link for whoever reads the log. */
/** Share, activation, password and GitHub secrets never reach the log. */
export const hideToken = (url: string) =>
  url
    .replace(/\/(s|reset-password)\/[^/?#]+/, '/$1/[hidden]')
    .replace(/([?&](?:token|code|state)=)[^&#]*/g, '$1[hidden]');

type IdParams = { Params: { id: string } };

export async function buildApp(db: DB, config: Config, mailer: Mailer = createMailer(config)): Promise<FastifyInstance> {
  const app = Fastify({
    logger:
      config.NODE_ENV === 'test'
        ? false
        : {
            level: config.NODE_ENV === 'production' ? 'info' : 'debug',
            serializers: {
              req: (req) => ({ method: req.method, url: hideToken(req.url), remoteAddress: req.ip }),
            },
          },
    // Only the proxies we know of may say who the visitor is.
    trustProxy: (_address: string, hop: number) => hop < config.TRUST_PROXY,
    bodyLimit: 2 * 1024 * 1024,
  });

  await app.register(helmet, {
    contentSecurityPolicy: {
      useDefaults: true,
      directives: {
        'script-src': ["'self'"],
        // CodeMirror injects its own small style sheets.
        'style-src': ["'self'", "'unsafe-inline'"],
        'img-src': ["'self'", 'data:'],
        'font-src': ["'self'"],
        'connect-src': ["'self'"],
        'upgrade-insecure-requests': config.NODE_ENV === 'production' ? [] : null,
      },
    },
  });

  await app.register(rateLimit, {
    // Without a login there is one trusted user, and the browser tests send a lot at once.
    max: config.AUTH_MODE === 'dev' ? 10_000 : 600,
    timeWindow: '1 minute',
  });

  // Filled in further down, once the live sessions exist.
  let endSessionsOf = (_userId: string) => {};
  const accounts =
    config.AUTH_MODE === 'accounts' ? createAccounts(db, config, mailer, (id) => endSessionsOf(id), (err) => app.log.error(err, 'Could not send email')) : null;
  registerAuth(app, db, config, accounts);
  if (accounts) registerAccountRoutes(app, config, accounts);
  app.get('/api/auth-config', async () => ({ mode: config.AUTH_MODE, github: !!(config.GITHUB_CLIENT_ID && config.GITHUB_CLIENT_SECRET) }));
  const shareKey = loadShareKey(config.DATABASE_PATH);

  // Proxies such as Cloudflare must not add their own scripts to our pages.
  app.addHook('onSend', async (_req, reply) => {
    if (String(reply.getHeader('content-type') ?? '').startsWith('text/html')) reply.header('Cache-Control', 'no-cache, no-transform');
  });

  // Shared pages are not for search engines, and must not leak their address.
  app.addHook('onSend', async (req, reply) => {
    const route = req.routeOptions.url ?? '';
    if (req.url.startsWith('/s/') || req.url.startsWith('/live/') || route.startsWith('/api/public/')) {
      reply.header('X-Robots-Tag', 'noindex');
      reply.header('Referrer-Policy', 'no-referrer');
    }
    if (route.startsWith('/api/public/')) reply.header('Cache-Control', 'no-store');
  });

  app.setErrorHandler((err, req, reply) => {
    if (err instanceof ZodError) {
      return reply.code(400).send({ error: 'bad_request', message: err.issues[0]?.message ?? 'Invalid input', issues: err.issues });
    }
    if (err instanceof HttpError) return reply.code(err.status).send({ error: err.code, message: err.message });
    const status = (err as { statusCode?: number }).statusCode;
    if (status && status < 500) return reply.code(status).send({ error: 'bad_request', message: (err as Error).message });
    req.log.error(err);
    return reply.code(500).send({ error: 'server_error', message: 'Something went wrong' });
  });

  /* ---------------- meta ---------------- */
  app.get('/api/health', async () => ({ ok: true }));

  app.get('/api/me', async (req): Promise<Me> => {
    const u = req.user!;
    return { id: u.id, email: u.email, name: u.name, image: u.image ?? null, authMode: config.AUTH_MODE };
  });

  app.get('/api/counts', async (req) => counts(db, uid(req)));
  app.get('/api/tags', async (req) => listTags(db, uid(req)));

  app.get('/api/account/usage', async (req) => ({ used: storageUsed(db, uid(req)), limit: LIMITS.storage }));
  app.get('/api/settings', async (req) => getSettings(db, uid(req)));
  app.patch('/api/settings', async (req) => saveSettings(db, uid(req), req.body));

  /* ---------------- export and import ---------------- */
  app.get<{ Querystring: { format?: string } }>('/api/export', async (req, reply) => {
    const data = exportData(db, uid(req));
    const zip = req.query.format === 'zip';
    reply.header('Content-Disposition', `attachment; filename="byteferry-${data.exportedAt.slice(0, 10)}.${zip ? 'zip' : 'json'}"`);
    reply.header('Cache-Control', 'no-store');
    return zip ? reply.type('application/zip').send(exportZip(data)) : data;
  });
  app.post('/api/import', { bodyLimit: IMPORT_MAX_BYTES }, async (req) => importFiles(db, uid(req), req.body, deviceOf(req)));

  /* ---------------- folders ---------------- */
  app.get('/api/folders', async (req) => listFolders(db, uid(req)));
  app.post('/api/folders', async (req, reply) => reply.code(201).send(createFolder(db, uid(req), req.body as never)));
  app.patch<IdParams>('/api/folders/:id', async (req) => updateFolder(db, uid(req), req.params.id, req.body));
  app.delete<IdParams>('/api/folders/:id', async (req) => deleteFolder(db, uid(req), req.params.id));

  /* ---------------- items ---------------- */
  app.get('/api/items', async (req) => listItems(db, uid(req), listQuerySchema.parse(req.query)));
  app.post('/api/items', async (req, reply) => reply.code(201).send(createItem(db, uid(req), req.body, deviceOf(req))));
  app.get<IdParams>('/api/items/:id', async (req) => getItem(db, uid(req), req.params.id));

  app.put<IdParams>('/api/items/:id', async (req, reply) => {
    const result = updateItem(db, uid(req), req.params.id, req.body, deviceOf(req));
    if (!result.ok) {
      const body: ConflictBody = { error: 'conflict', current: result.current };
      return reply.code(409).send(body);
    }
    return result.item;
  });

  app.patch<IdParams>('/api/items/:id', async (req) => patchItem(db, uid(req), req.params.id, req.body));
  app.delete<IdParams>('/api/items/:id', async (req) => trashItem(db, uid(req), req.params.id));
  app.post<IdParams>('/api/items/:id/restore', async (req) => restoreItem(db, uid(req), req.params.id));

  /* ---------------- trash ---------------- */
  app.delete<IdParams>('/api/trash/:id', async (req, reply) => {
    deleteForever(db, uid(req), req.params.id);
    return reply.code(204).send();
  });
  app.delete('/api/trash', async (req) => ({ deleted: emptyTrash(db, uid(req)) }));

  /* ---------------- quick paste ---------------- */
  app.get('/api/clips', async (req) => listClips(db, uid(req)));
  app.post('/api/clips', async (req, reply) => reply.code(201).send(createClip(db, uid(req), req.body, deviceOf(req))));
  app.delete('/api/clips', async (req) => ({ deleted: clearClips(db, uid(req)) }));
  app.delete<IdParams>('/api/clips/:id', async (req, reply) => {
    deleteClip(db, uid(req), req.params.id);
    return reply.code(204).send();
  });

  /* ---------------- share links ---------------- */
  app.get<{ Querystring: { item?: string } }>('/api/shares', async (req) => listShares(db, shareKey, uid(req), req.query.item));
  app.post<IdParams>('/api/items/:id/share', async (req, reply) => reply.code(201).send(createShare(db, shareKey, uid(req), req.params.id, req.body)));
  app.patch<IdParams>('/api/shares/:id', async (req) => updateShare(db, shareKey, uid(req), req.params.id, req.body));
  app.post<IdParams>('/api/shares/:id/renew', async (req, reply) => reply.code(201).send(renewShare(db, shareKey, uid(req), req.params.id)));
  app.delete<IdParams>('/api/shares/:id', async (req, reply) => {
    revokeShare(db, uid(req), req.params.id);
    return reply.code(204).send();
  });
  app.delete('/api/shares', async (req) => ({ stopped: revokeAllShares(db, uid(req)) }));

  /* ---------------- live sessions ---------------- */
  const live = createLiveHub(app, db);
  endSessionsOf = (userId) => listLive(db, userId).forEach((s) => live.end(s.id));
  const detail = (userId: string, id: string): LiveSessionDetail => ({ ...getLive(db, userId, id), guests: live.guests(id) });

  app.get('/api/live', async (req) => listLive(db, uid(req)));
  app.post('/api/live', async (req, reply) => reply.code(201).send(createLive(db, uid(req), req.body)));
  app.get<IdParams>('/api/live/:id', async (req) => detail(uid(req), req.params.id));
  app.patch<IdParams>('/api/live/:id', async (req) => {
    const session = updateLive(db, uid(req), req.params.id, req.body);
    live.changed(session);
    return session;
  });
  app.post<IdParams>('/api/live/:id/ticket', async (req) => {
    ownLiveRow(db, uid(req), req.params.id);
    return { token: live.hostTicket(req.params.id) };
  });
  app.post<{ Params: { id: string; guest: string } }>('/api/live/:id/guests/:guest', async (req) => {
    const { action } = liveGuestActionSchema.parse(req.body);
    ownLiveRow(db, uid(req), req.params.id);
    live.act(req.params.id, req.params.guest, action);
    return detail(uid(req), req.params.id);
  });
  app.post<IdParams>('/api/live/:id/save', async (req) => {
    const row = ownLiveRow(db, uid(req), req.params.id);
    return saveLive(db, uid(req), req.params.id, live.text(row), req.body, deviceOf(req));
  });
  app.delete<IdParams>('/api/live/:id', async (req, reply) => {
    deleteLive(db, uid(req), req.params.id);
    live.end(req.params.id);
    return reply.code(204).send();
  });

  /* ---------------- public: no login ---------------- */
  app.post<IdParams>('/api/public/live/:id/join', { config: { rateLimit: { max: 10, timeWindow: '1 minute' } } }, async (req, reply) => {
    const { name } = liveJoinSchema.parse(req.body);
    return reply.code(201).send(live.join(req.params.id, name));
  });
  // Waiting guests ask every two seconds.
  app.get<IdParams>('/api/public/live/:id/me', { config: { rateLimit: { max: 120, timeWindow: '1 minute' } } }, async (req) => {
    const token = req.headers['x-guest-token'];
    return live.guestView(req.params.id, typeof token === 'string' ? token : '');
  });
  app.get<{ Params: { token: string } }>('/api/public/s/:token', { config: { rateLimit: { max: 30, timeWindow: '1 minute' } } }, async (req) =>
    viewShare(db, req.params.token),
  );

  /* ---------------- web app ---------------- */
  const dist = path.resolve(config.WEB_DIST);
  const hasWeb = fs.existsSync(path.join(dist, 'index.html'));
  if (hasWeb) {
    await app.register(fastifyStatic, {
      root: dist,
      setHeaders: (res, file) => {
        // Hashed build files never change; index.html always must be fresh.
        res.setHeader('Cache-Control', file.includes(`${path.sep}assets${path.sep}`) ? 'public, max-age=31536000, immutable' : 'no-cache');
      },
    });
  }

  app.setNotFoundHandler((req, reply) => {
    const url = req.url.split('?')[0] ?? '';
    // A missing file (old /assets/x.js after an update) is a real 404, not the app page.
    const isFile = url.startsWith('/assets/') || /\.[a-z0-9]{2,5}$/i.test(url);
    if (url.startsWith('/api/') || !hasWeb || req.method !== 'GET' || isFile) {
      return reply.code(404).send({ error: 'not_found', message: 'Not found' });
    }
    // Every app route (/i/abc, /trash, ...) is handled by the web app.
    return reply.header('Cache-Control', 'no-cache').sendFile('index.html');
  });

  return app;
}
