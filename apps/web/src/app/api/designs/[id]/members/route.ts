import { z } from 'zod';
import { designMembers, users, eq, and } from '@syssim/db';
import { db, appUrl } from '@/lib/server/db';
import { route, HttpError, limit } from '@/lib/server/http';
import { requireDesign } from '@/lib/server/designs';
import { ensureUser } from '@/lib/server/auth';
import { sendMail } from '@/lib/server/mail';

type P = { id: string };

export const GET = route<undefined, P>({ auth: true }, async ({ user, params }) => {
  const { design } = await requireDesign(params.id, user, 'viewer');
  const ms = await db()
    .select({ userId: users.id, name: users.name, handle: users.handle, avatarUrl: users.avatarUrl, role: designMembers.role })
    .from(designMembers)
    .innerJoin(users, eq(users.id, designMembers.userId))
    .where(eq(designMembers.designId, params.id));
  const [owner] = await db().select({ userId: users.id, name: users.name, handle: users.handle, avatarUrl: users.avatarUrl }).from(users).where(eq(users.id, design.ownerId));
  return { owner, members: ms, linkRole: design.linkRole, visibility: design.visibility };
});

const Invite = z.object({ email: z.email().max(254), role: z.enum(['viewer', 'commenter', 'editor']) });

/** Invites create the account if needed, so the link works the moment they sign in. */
export const POST = route<typeof Invite, P>({ auth: true, body: Invite }, async ({ user, params, body }) => {
  const { design } = await requireDesign(params.id, user, 'owner');
  await limit('invite:' + user!.id, 30, 60 * 60 * 1000);
  const invitee = await ensureUser(body.email);
  if (invitee.id === design.ownerId) throw new HttpError(400, 'That is the owner.');
  await db()
    .insert(designMembers)
    .values({ designId: params.id, userId: invitee.id, role: body.role })
    .onConflictDoUpdate({ target: [designMembers.designId, designMembers.userId], set: { role: body.role } });
  await sendMail(invitee.email, `${user!.name} shared a design with you`, `${user!.name} invited you to "${design.title}" as ${body.role}.\n\n${appUrl()}/d/${params.id}\n`);
  return { ok: true };
});

const Remove = z.object({ userId: z.string(), role: z.enum(['viewer', 'commenter', 'editor']).optional() });

export const PATCH = route<typeof Remove, P>({ auth: true, body: Remove }, async ({ user, params, body }) => {
  await requireDesign(params.id, user, 'owner');
  const where = and(eq(designMembers.designId, params.id), eq(designMembers.userId, body.userId));
  if (body.role) await db().update(designMembers).set({ role: body.role }).where(where);
  else await db().delete(designMembers).where(where);
  return { ok: true };
});
