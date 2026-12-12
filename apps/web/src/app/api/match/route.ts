import { z } from 'zod';
import { matchQueue, roomMembers, rooms, eq, and, desc, sql } from '@syssim/db';
import { db } from '@/lib/server/db';
import { route } from '@/lib/server/http';
import { createRoom, joinRoom } from '@/lib/server/rooms';
import { getProblems } from '@/lib/server/problems';
import { userById } from '@/lib/server/auth';

const Body = z.object({ problemSlug: z.string().max(80).nullable().default(null) });

/**
 * Peer practice: pair with whoever has waited longest for the same problem (or any problem).
 * The waiting person interviews first; the room swaps roles at halftime.
 */
export const POST = route({ auth: true, body: Body }, async ({ user, body }) => {
  const me = user!;
  const partner = await db().transaction(async (tx) => {
    const [p] = await tx.execute<{ user_id: string; problem_slug: string | null }>(sql`
      delete from match_queue
      where user_id = (
        select user_id from match_queue
        where user_id <> ${me.id} and created_at > now() - interval '10 minutes'
          and (${body.problemSlug}::text is null or problem_slug is null or problem_slug = ${body.problemSlug})
        order by created_at
        limit 1
        for update skip locked
      )
      returning user_id, problem_slug`);
    if (!p) {
      await tx.insert(matchQueue).values({ userId: me.id, problemSlug: body.problemSlug }).onConflictDoUpdate({ target: matchQueue.userId, set: { problemSlug: body.problemSlug, createdAt: new Date() } });
    }
    return p ?? null;
  });
  if (!partner) return { status: 'waiting' };

  const slug = body.problemSlug ?? partner.problem_slug ?? (await getProblems()).find((p) => p.free)?.slug ?? null;
  const host = await userById(partner.user_id);
  if (!host) return { status: 'waiting' };
  const room = await createRoom({ ...host, limits: { ...host.limits, maxRoomsPerMonth: Number.MAX_SAFE_INTEGER } }, { type: 'interview', title: 'Peer practice', problemSlug: slug, level: 1, isPrivate: true });
  await joinRoom(me, room.inviteCode);
  return { status: 'matched', roomId: room.id };
});

/** Poll while waiting: has someone matched me? Leaves the queue on DELETE. */
export const GET = route({ auth: true }, async ({ user }) => {
  const [r] = await db()
    .select({ id: rooms.id })
    .from(roomMembers)
    .innerJoin(rooms, eq(rooms.id, roomMembers.roomId))
    .where(and(eq(roomMembers.userId, user!.id), eq(rooms.title, 'Peer practice'), sql`${rooms.createdAt} > now() - interval '10 minutes'`, sql`${rooms.endedAt} is null`))
    .orderBy(desc(rooms.createdAt))
    .limit(1);
  if (r) return { status: 'matched', roomId: r.id };
  const [q] = await db().select().from(matchQueue).where(eq(matchQueue.userId, user!.id));
  return { status: q ? 'waiting' : 'idle' };
});

export const DELETE = route({ auth: true }, async ({ user }) => {
  await db().delete(matchQueue).where(eq(matchQueue.userId, user!.id));
  return { ok: true };
});
