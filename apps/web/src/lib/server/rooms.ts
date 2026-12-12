import 'server-only';
import { rooms, roomMembers, eq, and } from '@syssim/db';
import { db } from './db';

/** The room id to tag a doc connection with, if this design belongs to a room the user is in. Tagged ops go to the replay log. */
export async function roomForDesign(roomId: string, designId: string, userId: string) {
  const ms = await db().select().from(roomMembers).where(eq(roomMembers.roomId, roomId));
  if (!ms.some((m) => m.userId === userId)) return null;
  if (!ms.some((m) => m.designId === designId)) return null;
  const [r] = await db().select({ endedAt: rooms.endedAt }).from(rooms).where(eq(rooms.id, roomId));
  return r && !r.endedAt ? roomId : null;
}

export async function roomMember(roomId: string, userId: string) {
  const [m] = await db().select().from(roomMembers).where(and(eq(roomMembers.roomId, roomId), eq(roomMembers.userId, userId)));
  return m ?? null;
}
