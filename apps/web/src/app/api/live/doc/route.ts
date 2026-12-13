import { z } from 'zod';
import { pull, peek, push, pushAwareness, maybeCompact } from '@syssim/live';
import { db } from '@/lib/server/db';
import { docAccess, checkOrigin, liveError, sleep, b64, unb64, WAIT_MS, POLL_EVERY_MS } from '@/lib/server/live';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

/**
 * Long-poll. Answers at once on first load or when something is newer than the caller's cursors,
 * otherwise waits up to 20 s for a change. Never holds a database connection while waiting.
 */
export async function GET(req: Request) {
  try {
    const u = new URL(req.url);
    const name = u.searchParams.get('name') ?? '';
    const a = docAccess(req, name);
    const since = Number(u.searchParams.get('since') ?? 0) || 0;
    const aw = Number(u.searchParams.get('aw') ?? 0) || 0;
    const me = Number(u.searchParams.get('me') ?? NaN);
    const wait = u.searchParams.get('wait') === '1' && since > 0;
    const deadline = Date.now() + WAIT_MS;
    if (wait) {
      while (Date.now() < deadline && !req.signal.aborted) {
        const p = await peek(db(), a.doc, Number.isFinite(me) ? me : -1);
        if (p.maxId > since || p.maxAt > aw) break;
        await sleep(POLL_EVERY_MS, req.signal);
      }
    }
    const r = await pull(db(), a.doc, since, aw, Number.isFinite(me) ? me : undefined);
    // Quiet docs still get folded: the last edits of a session shouldn't wait for the next writer.
    if (!r.updates.length && !r.state) void maybeCompact(db(), a.doc).catch(() => {});
    return Response.json(
      { state: r.state ? b64(r.state) : null, updates: r.updates.map(b64), cursor: r.cursor, awareness: r.awareness.map(b64), aw: r.awarenessAt, now: Date.now() },
      { headers: { 'cache-control': 'no-store' } },
    );
  } catch (e) {
    return liveError(e);
  }
}

const Body = z.object({
  name: z.string().max(120),
  update: z.string().max(3_000_000).optional(),
  awareness: z.object({ clientId: z.number().int().nonnegative(), update: z.string().max(90_000) }).optional(),
});

export async function POST(req: Request) {
  try {
    checkOrigin(req);
    const body = Body.safeParse(await req.json().catch(() => null));
    if (!body.success) return Response.json({ error: 'bad request' }, { status: 400 });
    const a = docAccess(req, body.data.name);
    let id: number | null = null;
    if (body.data.update) id = (await push(db(), a, unb64(body.data.update))).id;
    if (body.data.awareness) await pushAwareness(db(), a, body.data.awareness.clientId, unb64(body.data.awareness.update));
    return Response.json({ ok: true, id });
  } catch (e) {
    return liveError(e);
  }
}
