import 'server-only';
import { designs, designMembers, eq, and, type DesignRole } from '@syssim/db';
import { db } from './db';

const RANK: Record<DesignRole, number> = { viewer: 0, commenter: 1, editor: 2, owner: 3 };
export const atLeast = (r: DesignRole | null, need: DesignRole) => r !== null && RANK[r] >= RANK[need];

/** Owner, invited member, anyone with the link (link_role), or public read. */
export async function designAccess(designId: string, userId: string | null) {
  const [d] = await db().select().from(designs).where(eq(designs.id, designId));
  if (!d) return { design: null, role: null as DesignRole | null };
  if (userId && d.ownerId === userId) return { design: d, role: 'owner' as DesignRole };
  let role: DesignRole | null = null;
  if (userId) {
    const [m] = await db().select().from(designMembers).where(and(eq(designMembers.designId, designId), eq(designMembers.userId, userId)));
    if (m) role = m.role;
  }
  if (d.linkRole && (!role || RANK[d.linkRole] > RANK[role])) role = d.linkRole;
  if (!role && d.visibility !== 'private' && !d.hidden) role = 'viewer';
  return { design: d, role };
}
