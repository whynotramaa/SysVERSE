import { z } from 'zod';
import { rooms, roomMembers, eq, desc } from '@syssim/db';
import { db } from '@/lib/server/db';
import { route, HttpError } from '@/lib/server/http';
import { createRoom } from '@/lib/server/rooms';
import { getClientProblem } from '@/lib/server/problems';

export const GET = route({ auth: true }, async ({ user }) =>
  db()
    .select({ id: rooms.id, type: rooms.type, title: rooms.title, problemSlug: rooms.problemSlug, role: roomMembers.role, team: roomMembers.team, createdAt: rooms.createdAt, endedAt: rooms.endedAt, startedAt: rooms.startedAt })
    .from(roomMembers)
    .innerJoin(rooms, eq(rooms.id, roomMembers.roomId))
    .where(eq(roomMembers.userId, user!.id))
    .orderBy(desc(rooms.createdAt))
    .limit(50),
);

const Body = z.object({
  type: z.enum(['interview', 'competition', 'collab']),
  title: z.string().trim().min(1).max(120),
  problemSlug: z.string().max(80).nullable(),
  level: z.number().int().min(1).max(10).default(1),
  isPrivate: z.boolean().default(true),
});

export const POST = route({ auth: true, body: Body }, async ({ user, body }) => {
  if (body.type === 'competition' && !body.problemSlug) throw new HttpError(400, 'A competition needs a problem.');
  if (body.problemSlug && !(await getClientProblem(body.problemSlug))) throw new HttpError(400, 'No such problem.');
  const room = await createRoom(user!, body);
  return { id: room.id, inviteCode: room.inviteCode };
});
