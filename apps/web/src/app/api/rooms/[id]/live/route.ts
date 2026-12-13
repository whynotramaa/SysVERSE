import { z } from 'zod';
import { act, eventsFor, latestEventId, leave, nextDue, settle, stateFor, touch, viewerOf } from '@syssim/live';
import { RoomState } from '@syssim/schema';
import { rooms, eq } from '@syssim/db';
import { route, HttpError } from '@/lib/server/http';
import { db } from '@/lib/server/db';
import { sleep, WAIT_MS } from '@/lib/server/live';

type P = { id: string };
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

const POLL_MS = 500;

/**
 * Long-poll for one room. Answers at once when the caller is behind, otherwise waits for a new
 * event or for the clock to make something due (auto-lock, halftime swap), up to 20 s.
 */
export const GET = route<undefined, P>({ auth: true }, async ({ req, user, params }) => {
  const v = await viewerOf(db(), params.id, user!.id);
  if (!v) throw new HttpError(403, 'You are not in this room.', 'forbidden');
  const since = Number(new URL(req.url).searchParams.get('since') ?? 0) || 0;
  await touch(db(), params.id, user!.id);
  await settle(db(), params.id);
  if (since > 0) {
    const deadline = Date.now() + WAIT_MS;
    const [row] = await db().select({ state: rooms.state }).from(rooms).where(eq(rooms.id, params.id));
    const due = row ? nextDue(v.type, RoomState.parse(row.state ?? {})) : null;
    while (Date.now() < deadline && !req.signal.aborted) {
      if (due !== null && Date.now() >= due) {
        await settle(db(), params.id);
        break;
      }
      if ((await latestEventId(db(), params.id)) > since) break;
      await sleep(POLL_MS, req.signal);
    }
  }
  // Cursor first, state second: anything that lands in between shows up again next poll, never lost.
  if (since === 0) {
    const cursor = await latestEventId(db(), params.id);
    return { cursor, events: [], state: await stateFor(db(), params.id, v), now: Date.now() };
  }
  const ev = await eventsFor(db(), params.id, v, since);
  return { cursor: ev.cursor, events: ev.events, state: ev.changed ? await stateFor(db(), params.id, v) : null, now: Date.now() };
});

const Body = z.object({ message: z.unknown().optional(), leave: z.boolean().optional() });

export const POST = route({ auth: true, body: Body }, async ({ user, body, params }) => {
  const { id } = params as P;
  if (body.leave) {
    await leave(db(), id, user!.id);
    return { ok: true };
  }
  const r = await act(db(), id, user!.id, body.message);
  return r.error ? { ok: false, error: r.error } : { ok: true };
});
