import 'server-only';
import { Design, Writeup, emptyDesign } from '@syssim/schema';
import { designs, designMembers, users, eq, and, desc, signToken } from '@syssim/db';
import { db } from './db';
import { designAccess, atLeast } from './perms';
import { HttpError } from './http';
import type { SessionUser } from './auth';
import type { DesignRole } from '@syssim/db';

export async function requireDesign(id: string, user: SessionUser | null, need: DesignRole) {
  const { design, role } = await designAccess(id, user?.id ?? null);
  if (!design || !role) throw new HttpError(404, 'No such design, or you do not have access.', 'not_found');
  if (!atLeast(role, need)) throw new HttpError(user ? 403 : 401, user ? `You need ${need} access for that.` : 'Sign in first.', 'forbidden');
  return { design, role };
}

export async function createDesign(user: SessionUser, i: { title: string; design?: unknown; writeup?: unknown; problemSlug?: string | null; level?: number | null; forkedFrom?: string | null; yjsState?: Uint8Array | null }) {
  const design = i.design === undefined ? emptyDesign() : Design.parse(i.design);
  const writeup = i.writeup == null ? null : Writeup.parse(i.writeup);
  const [row] = await db()
    .insert(designs)
    .values({ ownerId: user.id, title: i.title.slice(0, 120) || 'Untitled design', problemSlug: i.problemSlug ?? null, problemLevel: i.level ?? null, forkedFrom: i.forkedFrom ?? null, designJson: design, writeupJson: writeup, yjsState: i.yjsState ? Buffer.from(i.yjsState) : null })
    .returning({ id: designs.id });
  return row.id;
}

export async function myDesigns(userId: string) {
  const own = await db()
    .select({ id: designs.id, title: designs.title, updatedAt: designs.updatedAt, visibility: designs.visibility, problemSlug: designs.problemSlug, problemLevel: designs.problemLevel, designJson: designs.designJson })
    .from(designs)
    .where(eq(designs.ownerId, userId))
    .orderBy(desc(designs.updatedAt))
    .limit(200);
  const shared = await db()
    .select({ id: designs.id, title: designs.title, updatedAt: designs.updatedAt, role: designMembers.role, owner: users.name })
    .from(designMembers)
    .innerJoin(designs, eq(designs.id, designMembers.designId))
    .innerJoin(users, eq(users.id, designs.ownerId))
    .where(eq(designMembers.userId, userId))
    .orderBy(desc(designs.updatedAt))
    .limit(100);
  return { own: own.map((d) => ({ ...d, nodes: (d.designJson as Design | null)?.nodes.length ?? 0, designJson: undefined })), shared };
}

export function collabUrl() {
  return process.env.NEXT_PUBLIC_COLLAB_URL ?? 'ws://localhost:4001';
}

export function collabSecret() {
  const s = process.env.COLLAB_SECRET;
  if (!s) throw new HttpError(503, 'Live collaboration is not configured on this server (COLLAB_SECRET).', 'unavailable');
  return s;
}

/** Five minutes is enough to finish a websocket handshake; the client refetches before reconnecting. */
export function docToken(user: SessionUser, designId: string, role: DesignRole, room?: string | null) {
  return signToken({ uid: user.id, name: user.name, doc: 'design:' + designId, role, room: room ?? null }, collabSecret(), 300);
}

export async function isMember(designId: string, userId: string) {
  const [m] = await db().select().from(designMembers).where(and(eq(designMembers.designId, designId), eq(designMembers.userId, userId)));
  return !!m;
}
