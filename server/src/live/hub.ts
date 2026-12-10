import { createHash, randomBytes } from 'node:crypto';
import type { IncomingMessage } from 'node:http';
import type { Duplex } from 'node:stream';
import { Hocuspocus, type Connection } from '@hocuspocus/server';
import type { FastifyInstance } from 'fastify';
import { nanoid } from 'nanoid';
import { WebSocketServer } from 'ws';
import * as Y from 'yjs';
import {
  LIMITS,
  LIVE_MAX_GUESTS,
  LIVE_TEXT,
  LIVE_WS_PATH,
  type LiveGuest,
  type LiveGuestAction,
  type LiveGuestStatus,
  type LiveGuestView,
  type LiveMessage,
} from '@notes/shared';
import type { DB } from '../db/client.js';
import { HttpError, notFound } from '../services/errors.js';
import { findLiveRow, storeLiveState, textOf, type LiveRow } from '../services/live.js';

interface Guest {
  id: string;
  name: string;
  /** SHA-256 of the guest's secret. */
  key: string;
  status: LiveGuestStatus;
  color: number;
}

type Context = { role: 'host' } | { role: 'guest'; guestId: string };

const TICKET_MS = 60_000;
const COLORS = 6;
/** Past this the document stops taking changes: far more than the text limit needs. */
const MAX_STATE_BYTES = 4 * 1024 * 1024;

const hashOf = (s: string) => createHash('sha256').update(s).digest('hex');
const secret = () => randomBytes(24).toString('base64url');

/**
 * Everything about live sessions that only matters while the server runs: who
 * asked to join, who was let in, and the open WebSocket connections. The text
 * itself is kept in the database. After a restart guests ask to join again.
 */
export function createLiveHub(app: FastifyInstance, db: DB) {
  const guests = new Map<string, Map<string, Guest>>();
  const tickets = new Map<string, { sessionId: string; expires: number }>();
  const full = new Set<string>();

  const guestsOf = (sessionId: string) => {
    let m = guests.get(sessionId);
    if (!m) guests.set(sessionId, (m = new Map()));
    return m;
  };

  const hocuspocus = new Hocuspocus<Context>({
    quiet: true,
    debounce: 1000,
    maxDebounce: 5000,
    async onAuthenticate({ token, documentName, connectionConfig }) {
      const row = findLiveRow(db, documentName);
      if (!row) throw new Error('ended');
      const ticket = tickets.get(hashOf(token));
      if (ticket) {
        tickets.delete(hashOf(token));
        if (ticket.sessionId === documentName && ticket.expires > Date.now()) return { role: 'host' };
      }
      const key = hashOf(token);
      const guest = [...(guests.get(documentName)?.values() ?? [])].find((g) => g.key === key && g.status === 'approved');
      if (!guest) throw new Error('not allowed');
      connectionConfig.readOnly = !row.guestsCanEdit;
      return { role: 'guest', guestId: guest.id };
    },
    async onLoadDocument({ document, documentName }) {
      const row = findLiveRow(db, documentName);
      if (row) Y.applyUpdate(document, row.state);
    },
    async onStoreDocument({ document, documentName }) {
      const state = Y.encodeStateAsUpdate(document);
      if (state.byteLength > MAX_STATE_BYTES) full.add(documentName);
      storeLiveState(db, documentName, state);
    },
    async beforeHandleMessage({ documentName, connection }) {
      if (full.has(documentName)) connection.readOnly = true;
    },
    // The name next to a cursor is the one the host approved, not whatever the browser sends.
    async beforeHandleAwareness({ states, context, documentName }) {
      if (!context) return;
      const guest = context.role === 'guest' ? guests.get(documentName)?.get(context.guestId) : null;
      for (const state of states.values()) {
        if (!state || typeof state !== 'object') continue;
        const color = guest ? guest.color : 0;
        state.user = { name: guest ? guest.name : 'Host', color: `var(--peer-${color})`, colorLight: `var(--peer-${color}-soft)` };
      }
    },
  });

  const connectionsOf = (sessionId: string): Connection<Context>[] =>
    (hocuspocus.documents.get(sessionId)?.getConnections() ?? []) as Connection<Context>[];

  const broadcast = (sessionId: string, message: LiveMessage) => {
    hocuspocus.documents.get(sessionId)?.broadcastStateless(JSON.stringify(message));
  };

  /* ---------------- the WebSocket itself ---------------- */

  const wss = new WebSocketServer({ noServer: true, maxPayload: 2 * LIMITS.code });
  const upgrade = (req: IncomingMessage, socket: Duplex, head: Buffer) => {
    if ((req.url ?? '').split('?')[0] !== LIVE_WS_PATH) return socket.destroy();
    wss.handleUpgrade(req, socket, head, (ws) => {
      const headers = new Headers();
      for (const [k, v] of Object.entries(req.headers)) if (typeof v === 'string') headers.set(k, v);
      const client = hocuspocus.handleConnection(ws, new Request(new URL(req.url ?? '/', 'http://localhost'), { headers }));
      ws.on('message', (data) => client.handleMessage(new Uint8Array(data as Buffer)));
      ws.on('pong', () => client.touch());
      ws.on('close', (code, reason) => client.handleClose({ code, reason: reason.toString() }));
      ws.on('error', (err) => app.log.warn({ err }, 'Live connection error'));
    });
  };
  app.server.on('upgrade', upgrade);
  // Keeps quiet connections open through Cloudflare, which drops them after 100 seconds.
  const heartbeat = setInterval(() => wss.clients.forEach((ws) => ws.ping()), 30_000);
  heartbeat.unref();

  app.addHook('preClose', async () => {
    clearInterval(heartbeat);
    // Save what is in memory before the database is closed.
    for (const [id, doc] of hocuspocus.documents) storeLiveState(db, id, Y.encodeStateAsUpdate(doc));
    hocuspocus.isShuttingDown = true;
    app.server.off('upgrade', upgrade);
    wss.clients.forEach((ws) => ws.terminate());
    wss.close();
  });

  /* ---------------- what the API calls ---------------- */

  return {
    /** One-time pass for the signed-in owner to open the WebSocket. */
    hostTicket(sessionId: string): string {
      const now = Date.now();
      for (const [k, t] of tickets) if (t.expires <= now) tickets.delete(k);
      const token = secret();
      tickets.set(hashOf(token), { sessionId, expires: now + TICKET_MS });
      return token;
    },

    join(sessionId: string, name: string): { guestId: string; token: string } {
      if (!findLiveRow(db, sessionId)) throw notFound('This live session has ended');
      const list = guestsOf(sessionId);
      const waiting = [...list.values()].filter((g) => g.status !== 'denied').length;
      // Denied requests are kept so their page can say so, but not without end.
      if (waiting >= LIVE_MAX_GUESTS || list.size >= LIVE_MAX_GUESTS * 3) {
        throw new HttpError(429, 'full', 'This session cannot take more guests');
      }
      const token = secret();
      const id = nanoid(10);
      list.set(id, { id, name, key: hashOf(token), status: 'pending', color: 1 + (list.size % (COLORS - 1)) });
      return { guestId: id, token };
    },

    guestView(sessionId: string, token: string): LiveGuestView {
      const row = findLiveRow(db, sessionId);
      const key = hashOf(token);
      const guest = [...(guests.get(sessionId)?.values() ?? [])].find((g) => g.key === key);
      if (!row) throw notFound('This live session has ended');
      // The session is there but we don't know this browser (the server restarted): ask again.
      if (!guest) throw new HttpError(401, 'rejoin', 'Ask to join again');
      if (guest.status !== 'approved') return { status: guest.status };
      return { status: 'approved', title: row.title, language: row.language, canEdit: row.guestsCanEdit };
    },

    guests(sessionId: string): LiveGuest[] {
      const online = new Set(connectionsOf(sessionId).map((c) => (c.context.role === 'guest' ? c.context.guestId : null)));
      return [...(guests.get(sessionId)?.values() ?? [])]
        .filter((g) => g.status !== 'denied')
        .map((g) => ({ id: g.id, name: g.name, status: g.status, online: online.has(g.id) }));
    },

    act(sessionId: string, guestId: string, action: LiveGuestAction): void {
      const guest = guests.get(sessionId)?.get(guestId);
      if (!guest) throw notFound('That guest is gone');
      if (action === 'approve') {
        guest.status = 'approved';
        return;
      }
      guest.status = 'denied';
      for (const c of connectionsOf(sessionId)) if (c.context.role === 'guest' && c.context.guestId === guestId) c.close();
    },

    /** Applies a new title, language or edit right to everyone already connected. */
    changed(row: Pick<LiveRow, 'id' | 'title' | 'language' | 'guestsCanEdit'>): void {
      for (const c of connectionsOf(row.id)) if (c.context.role === 'guest') c.readOnly = !row.guestsCanEdit;
      broadcast(row.id, { type: 'meta', title: row.title, language: row.language, canEdit: row.guestsCanEdit });
    },

    /** The text as it is right now, including what is not yet written to the database. */
    text(row: LiveRow): string {
      const doc = hocuspocus.documents.get(row.id);
      return doc ? doc.getText(LIVE_TEXT).toString() : textOf(row.state);
    },

    end(sessionId: string): void {
      broadcast(sessionId, { type: 'ended' });
      guests.delete(sessionId);
      full.delete(sessionId);
      // A moment for the message to arrive before the connections go.
      setTimeout(() => hocuspocus.closeConnections(sessionId), 250).unref();
    },
  };
}

export type LiveHub = ReturnType<typeof createLiveHub>;
