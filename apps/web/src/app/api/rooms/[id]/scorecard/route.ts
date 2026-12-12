import { z } from 'zod';
import { scorecards, users, rooms, eq } from '@syssim/db';
import { SCORECARD_DIMENSIONS } from '@/lib/rooms-shared';
import { db } from '@/lib/server/db';
import { route, HttpError } from '@/lib/server/http';
import { getRoom, roomMember, roomMembersOf } from '@/lib/server/rooms';

type P = { id: string };


/** Interviewers see what they wrote; the candidate sees scorecards about them once the room has ended. */
export const GET = route<undefined, P>({ auth: true }, async ({ user, params }) => {
  const room = await getRoom(params.id);
  const me = room ? await roomMember(room.id, user!.id) : null;
  if (!room || !me) throw new HttpError(404, 'No such room.');
  const rows = await db()
    .select({ id: scorecards.id, interviewer: users.name, interviewerId: scorecards.interviewerId, candidateId: scorecards.candidateId, dimensions: scorecards.dimensionsJson, notes: scorecards.notes, recommendation: scorecards.recommendation, createdAt: scorecards.createdAt })
    .from(scorecards)
    .innerJoin(users, eq(users.id, scorecards.interviewerId))
    .where(eq(scorecards.roomId, room.id));
  return rows.filter((r) => r.interviewerId === user!.id || (r.candidateId === user!.id && !!room.endedAt));
});

const Body = z.object({
  candidateId: z.string(),
  dimensions: z.record(z.enum(SCORECARD_DIMENSIONS), z.number().int().min(1).max(4)),
  notes: z.string().max(10_000).default(''),
  recommendation: z.enum(['strong_no', 'no', 'yes', 'strong_yes']).nullable().default(null),
  end: z.boolean().default(false),
});

export const POST = route<typeof Body, P>({ auth: true, body: Body }, async ({ user, params, body }) => {
  const room = await getRoom(params.id);
  const me = room ? await roomMember(room.id, user!.id) : null;
  if (!room || !me || room.type !== 'interview') throw new HttpError(404, 'No such interview.');
  const members = await roomMembersOf(room.id);
  // Peer practice swaps roles; whoever interviewed the candidate at some point may score them.
  if (body.candidateId === user!.id || !members.some((m) => m.userId === body.candidateId)) throw new HttpError(400, 'Pick the candidate you interviewed.');
  if (me.role !== 'interviewer' && !(me.role === 'candidate' && members.length === 2)) throw new HttpError(403, 'Only interviewers write scorecards.');
  await db()
    .insert(scorecards)
    .values({ roomId: room.id, interviewerId: user!.id, candidateId: body.candidateId, dimensionsJson: body.dimensions, notes: body.notes, recommendation: body.recommendation })
    .onConflictDoUpdate({ target: [scorecards.roomId, scorecards.interviewerId, scorecards.candidateId], set: { dimensionsJson: body.dimensions, notes: body.notes, recommendation: body.recommendation } });
  if (body.end && room.hostId === user!.id) {
    await db().update(rooms).set({ endedAt: new Date() }).where(eq(rooms.id, room.id));
  }
  return { ok: true };
});
