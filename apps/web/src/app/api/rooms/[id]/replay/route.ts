import { roomOps, eq, asc } from '@syssim/db';
import { db } from '@/lib/server/db';
import { route, HttpError } from '@/lib/server/http';
import { getRoom, roomMember } from '@/lib/server/rooms';

type P = { id: string };

/**
 * The room's op log for replay: Yjs updates and room events with server timestamps.
 * Members only, once the room has ended (or to its runner at any time).
 */
export const GET = route<undefined, P>({ auth: true }, async ({ user, params }) => {
  const room = await getRoom(params.id);
  const me = room ? await roomMember(room.id, user!.id) : null;
  if (!room || !me) throw new HttpError(404, 'No such room.');
  if (!room.endedAt && room.hostId !== user!.id) throw new HttpError(409, 'The replay opens when the room ends.');
  const retentionDays = user!.limits.replayStorageDays;
  if (retentionDays === 0 && room.hostId !== user!.id) throw new HttpError(402, 'Replays need Pro.', 'plan_required');
  const ops = await db().select().from(roomOps).where(eq(roomOps.roomId, room.id)).orderBy(asc(roomOps.seq)).limit(50_000);
  return {
    startedAt: room.startedAt,
    endedAt: room.endedAt,
    ops: ops.map((o) => ({ seq: o.seq, doc: o.docName, kind: o.kind, at: o.at.getTime(), update: o.update ? Buffer.from(o.update).toString('base64') : null, event: o.event, userId: o.userId })),
  };
});
