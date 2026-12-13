import { createSubmission } from '@syssim/jobs';
import { designs, rooms, roomMembers, eq, inArray } from '@syssim/db';
import { db } from '@/lib/server/db';
import { route, HttpError } from '@/lib/server/http';
import { getRoom, roomState } from '@/lib/server/rooms';
import { kick } from '@/lib/server/work';

export const maxDuration = 300;

type P = { id: string };

/**
 * Host only, after the lock: grade every team's design as stored on the server, hidden scenarios included.
 * The submitter of record is the host, so participants' plans and daily counts don't matter.
 */
export const POST = route<undefined, P>({ auth: true }, async ({ user, params }) => {
  const room = await getRoom(params.id);
  if (!room || room.type !== 'competition') throw new HttpError(404, 'No such competition.');
  if (room.hostId !== user!.id) throw new HttpError(403, 'Only the host grades a competition.');
  if (!roomState(room).competition.locked) throw new HttpError(409, 'Lock the competition first.');
  if (!room.problemSlug) throw new HttpError(400, 'This room has no problem.');
  const ms = await db().select().from(roomMembers).where(eq(roomMembers.roomId, room.id));
  const teams = new Map<string, string>();
  for (const m of ms) if (m.team && m.designId) teams.set(m.team, m.designId);
  if (!teams.size) throw new HttpError(409, 'No teams have joined.');
  const rows = await db().select({ id: designs.id, designJson: designs.designJson, writeupJson: designs.writeupJson }).from(designs).where(inArray(designs.id, [...teams.values()]));
  const out: { team: string; submissionId: string }[] = [];
  for (const [team, designId] of teams) {
    const d = rows.find((r) => r.id === designId);
    const sub = await createSubmission(db(), {
      userId: user!.id,
      problemSlug: room.problemSlug,
      level: room.problemLevel,
      design: d?.designJson ?? { schemaVersion: 1, nodes: [], edges: [], groups: [] },
      writeup: d?.writeupJson ?? null,
      designId,
      competitionRoomId: room.id,
      teamId: team,
    });
    kick(sub.id);
    out.push({ team, submissionId: sub.id });
  }
  await db().update(rooms).set({ endedAt: new Date() }).where(eq(rooms.id, room.id));
  return { graded: out };
});
