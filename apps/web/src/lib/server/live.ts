import 'server-only';
import { NextResponse } from 'next/server';
import { verifyToken } from '@syssim/db';
import { LiveError, type DocAccess } from '@syssim/live';
import { collabSecret } from './designs';
import { isSameOrigin } from '../origin';

/** Long-polls hold a request open at most this long, well inside the function's limit. */
export const WAIT_MS = 20_000;
export const POLL_EVERY_MS = 300;

export const sleep = (ms: number, signal?: AbortSignal) =>
  new Promise<void>((r) => {
    const t = setTimeout(r, ms);
    signal?.addEventListener('abort', () => (clearTimeout(t), r()), { once: true });
  });

export const b64 = (u: Uint8Array) => Buffer.from(u).toString('base64');
export const unb64 = (s: string) => new Uint8Array(Buffer.from(s, 'base64'));

/**
 * Doc sync authenticates with the signed token from /collab-token rather than the session, so a
 * busy editor's pushes cost no session lookups. The permission check happened when it was minted.
 */
export function docAccess(req: Request, name: string): DocAccess {
  const t = verifyToken<DocAccess & { name: string }>(req.headers.get('x-live-token') ?? '', collabSecret());
  if (!t || t.doc !== name) throw new LiveError(403, 'expired');
  return { uid: t.uid, doc: t.doc, role: t.role, room: t.room ?? null };
}

export function checkOrigin(req: Request) {
  if (!isSameOrigin(req, process.env.APP_ORIGINS?.split(',').map((x) => x.trim()).filter(Boolean))) throw new LiveError(403, 'Cross-site request blocked.');
}

export function liveError(e: unknown) {
  if (e instanceof LiveError) return NextResponse.json({ error: e.message, code: e.message === 'expired' ? 'expired' : undefined }, { status: e.message === 'expired' ? 401 : e.status });
  console.error(e);
  return NextResponse.json({ error: 'Something went wrong on our side.' }, { status: 500 });
}
