import 'server-only';
import { randomInt } from 'node:crypto';
import { RoomState, type RoomRole } from '@syssim/schema';
import { rooms, roomMembers, designs, designMembers, users, eq, and, gte, sql, signToken } from '@syssim/db';
import { db } from './db';
import { HttpError } from './http';
import { createDesign, collabSecret, collabUrl } from './designs';
import type { SessionUser } from './auth';

export type RoomRow = typeof rooms.$inferSelect;
export const isRunner = (r: RoomRole) => r === 'interviewer' || r === 'host';

export async function getRoom(id: string) {
  const [r] = await db().select().from(rooms).where(eq(rooms.id, id));
  return r ?? null;
}

export async function roomMember(roomId: string, userId: string) {
  const [m] = await db().select().from(roomMembers).where(and(eq(roomMembers.roomId, roomId), eq(roomMembers.userId, userId)));
  return m ?? null;
}

export async function roomMembersOf(roomId: string) {
  return db()
    .select({ userId: roomMembers.userId, role: roomMembers.role, team: roomMembers.team, designId: roomMembers.designId, name: users.name, handle: users.handle })
    .from(roomMembers)
    .innerJoin(users, eq(users.id, roomMembers.userId))
    .where(eq(roomMembers.roomId, roomId));
}

export function roomState(r: RoomRow) {
  return RoomState.parse(r.state ?? {});
}

/** The room id to tag a doc connection with, so its ops land in the replay log. Null if the design isn't this room's. */
export async function roomForDesign(roomId: string, designId: string, userId: string) {
  const ms = await db().select().from(roomMembers).where(eq(roomMembers.roomId, roomId));
  if (!ms.some((m) => m.userId === userId) || !ms.some((m) => m.designId === designId)) return null;
  const r = await getRoom(roomId);
  return r && !r.endedAt ? roomId : null;
}

/** After a competition locks, team designs are read only for everyone but the host. */
export async function lockedRole(designId: string, userId: string, role: 'owner' | 'editor' | 'commenter' | 'viewer') {
  if (role === 'viewer' || role === 'commenter') return role;
  const rows = await db()
    .select({ state: rooms.state, type: rooms.type, hostId: rooms.hostId })
    .from(roomMembers)
    .innerJoin(rooms, eq(rooms.id, roomMembers.roomId))
    .where(eq(roomMembers.designId, designId));
  for (const r of rows) {
    if (r.type !== 'competition' || r.hostId === userId) continue;
    if (RoomState.safeParse(r.state ?? {}).data?.competition.locked) return 'viewer' as const;
  }
  return role;
}

export async function createRoom(user: SessionUser, i: { type: 'interview' | 'competition' | 'collab'; title: string; problemSlug: string | null; level: number; isPrivate: boolean }) {
  if (i.isPrivate && !user.limits.privateRooms && i.type !== 'interview') throw new HttpError(402, 'Private competitions need Pro.', 'plan_required');
  const monthStart = new Date(Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth(), 1));
  const [{ n }] = await db()
    .select({ n: sql<number>`count(*)::int` })
    .from(rooms)
    .where(and(eq(rooms.hostId, user.id), gte(rooms.createdAt, monthStart)));
  if (n >= user.limits.maxRoomsPerMonth) throw new HttpError(429, `Your plan allows ${user.limits.maxRoomsPerMonth} rooms a month.`, 'rate_limited');

  const [room] = await db()
    .insert(rooms)
    .values({ type: i.type, title: i.title.slice(0, 120), hostId: user.id, problemSlug: i.problemSlug, problemLevel: i.level, inviteCode: inviteCode(), isPrivate: i.isPrivate, state: RoomState.parse({}) })
    .returning();
  if (i.type === 'interview' || i.type === 'collab') {
    const designId = await createDesign(user, { title: `${i.title} (room)`, problemSlug: i.problemSlug, level: i.level });
    await db().insert(roomMembers).values({ roomId: room.id, userId: user.id, role: i.type === 'interview' ? 'interviewer' : 'member', designId });
  } else {
    await db().insert(roomMembers).values({ roomId: room.id, userId: user.id, role: 'host' });
  }
  return room;
}

/** Interviews: the first joiner is the candidate, later ones observe. Competitions: join a team by name. */
export async function joinRoom(user: SessionUser, code: string, team?: string | null) {
  const [room] = await db().select().from(rooms).where(eq(rooms.inviteCode, code.trim().toUpperCase()));
  if (!room || room.endedAt) throw new HttpError(404, 'No open room with that code.');
  const existing = await roomMember(room.id, user.id);
  if (existing) return room;
  const members = await db().select().from(roomMembers).where(eq(roomMembers.roomId, room.id));
  const host = members.find((m) => m.userId === room.hostId);
  if (room.type === 'interview') {
    const hasCandidate = members.some((m) => m.role === 'candidate');
    const role: RoomRole = hasCandidate ? 'observer' : 'candidate';
    const designId = host?.designId ?? null;
    await db().insert(roomMembers).values({ roomId: room.id, userId: user.id, role, designId });
    if (designId) await grant(designId, user.id, role === 'candidate' ? 'editor' : 'viewer');
  } else if (room.type === 'collab') {
    await db().insert(roomMembers).values({ roomId: room.id, userId: user.id, role: 'member', designId: host?.designId ?? null });
    if (host?.designId) await grant(host.designId, user.id, 'editor');
  } else {
    if (roomState(room).competition.locked) throw new HttpError(409, 'This competition is locked.');
    const name = (team ?? '').trim().slice(0, 40) || `Team ${user.name.split(' ')[0]}`;
    const mate = members.find((m) => m.team?.toLowerCase() === name.toLowerCase());
    let designId = mate?.designId ?? null;
    if (!designId) {
      const [hostUser] = await db().select().from(users).where(eq(users.id, room.hostId));
      const [d] = await db()
        .insert(designs)
        .values({ ownerId: hostUser.id, title: `${room.title}: ${name}`, problemSlug: room.problemSlug, problemLevel: room.problemLevel })
        .returning({ id: designs.id });
      designId = d.id;
    }
    await db().insert(roomMembers).values({ roomId: room.id, userId: user.id, role: 'member', team: mate?.team ?? name, designId });
    await grant(designId, user.id, 'editor');
  }
  return room;
}

async function grant(designId: string, userId: string, role: 'editor' | 'viewer') {
  await db().insert(designMembers).values({ designId, userId, role }).onConflictDoUpdate({ target: [designMembers.designId, designMembers.userId], set: { role } });
}

export function roomToken(user: SessionUser, roomId: string, role: RoomRole, team: string | null) {
  return { token: signToken({ uid: user.id, name: user.name, room: roomId, role, team }, collabSecret(), 300), url: collabUrl() };
}

const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
/** Eight characters, no 0/O or 1/I: about 40 bits, read aloud easily. */
const inviteCode = () => Array.from({ length: 8 }, () => ALPHABET[randomInt(ALPHABET.length)]).join('');
