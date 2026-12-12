import { createServer, type IncomingMessage, type Server } from 'node:http';
import { WebSocketServer, type WebSocket } from 'ws';
import { verifyToken, type Db } from '@syssim/db';
import { parseDocName } from '@syssim/ydoc';
import type { RoomRole } from '@syssim/schema';
import { DocHub, type DocHubOptions } from './docs';
import { RoomHub } from './rooms';

/** Minted by the web app after it checks permissions. Short TTL: it only has to survive the handshake. */
export interface DocToken {
  uid: string;
  name: string;
  doc: string;
  role: 'owner' | 'editor' | 'commenter' | 'viewer';
  room?: string | null;
}
export interface RoomToken {
  uid: string;
  name: string;
  room: string;
  role: RoomRole;
  team: string | null;
}

export interface CollabOptions {
  db: Db;
  secret: string;
  allowedOrigins?: string[];
  docs?: DocHubOptions;
  now?: () => number;
  maxConnsPerUser?: number;
}

export function createCollab(o: CollabOptions) {
  const docs = new DocHub(o.db, o.docs);
  const roomHub = new RoomHub(o.db, o.now, undefined, (room, exempt) => docs.lockRoom(room, exempt));
  const perUser = new Map<string, number>();
  const wss = new WebSocketServer({ noServer: true, maxPayload: 4 * 1024 * 1024 });

  const server: Server = createServer((req, res) => {
    if (req.url === '/healthz') {
      res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ ok: true, docs: docs.docs.size, rooms: roomHub.rooms.size }));
      return;
    }
    res.writeHead(404).end();
  });

  const reject = (sock: import('node:stream').Duplex, code: number, msg: string) => {
    sock.write(`HTTP/1.1 ${code} ${msg}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`);
    sock.destroy();
  };

  server.on('upgrade', (req: IncomingMessage, sock, head) => {
    const url = new URL(req.url ?? '/', 'http://x');
    const origin = req.headers.origin;
    if (o.allowedOrigins?.length && origin && !o.allowedOrigins.includes(origin)) return reject(sock, 403, 'Forbidden');
    const token = url.searchParams.get('token') ?? '';
    const parts = url.pathname.split('/').filter(Boolean).map(decodeURIComponent);

    if (parts[0] === 'doc' && parts.length === 2) {
      const name = parts[1];
      const t = verifyToken<DocToken>(token, o.secret);
      if (!t || t.doc !== name || !parseDocName(name)) return reject(sock, 401, 'Unauthorized');
      const n = perUser.get(t.uid) ?? 0;
      if (n >= (o.maxConnsPerUser ?? 40)) return reject(sock, 429, 'Too Many Connections');
      wss.handleUpgrade(req, sock, head, (ws: WebSocket) => {
        perUser.set(t.uid, n + 1);
        ws.on('close', () => perUser.set(t.uid, (perUser.get(t.uid) ?? 1) - 1));
        void docs.get(name).add({ ws, uid: t.uid, readOnly: t.role === 'viewer' || t.role === 'commenter', roomId: t.room ?? null, clientIds: new Set() });
      });
      return;
    }
    if (parts[0] === 'room' && parts.length === 2) {
      const t = verifyToken<RoomToken>(token, o.secret);
      if (!t || t.room !== parts[1]) return reject(sock, 401, 'Unauthorized');
      wss.handleUpgrade(req, sock, head, (ws: WebSocket) => {
        void roomHub.get(t.room).add({ ws, uid: t.uid, name: t.name, role: t.role, team: t.team });
      });
      return;
    }
    reject(sock, 404, 'Not Found');
  });

  // Dead connection sweep.
  const alive = new WeakSet<WebSocket>();
  wss.on('connection', (ws) => {
    alive.add(ws);
    ws.on('pong', () => alive.add(ws));
  });
  const sweep = setInterval(() => {
    for (const ws of wss.clients) {
      if (!alive.has(ws)) {
        ws.terminate();
        continue;
      }
      alive.delete(ws);
      ws.ping();
    }
  }, 30_000);
  sweep.unref();

  return {
    server,
    docs,
    rooms: roomHub,
    async close() {
      clearInterval(sweep);
      roomHub.closeAll();
      for (const ws of wss.clients) ws.close(1001, 'server shutting down');
      await docs.closeAll();
      await new Promise<void>((r) => server.close(() => r()));
    },
  };
}
