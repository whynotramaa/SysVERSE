import { z } from 'zod';
import { designs, eq } from '@syssim/db';
import { db } from '@/lib/server/db';
import { route, HttpError } from '@/lib/server/http';
import { requireDesign } from '@/lib/server/designs';

type P = { id: string };

export const GET = route<undefined, P>({}, async ({ user, params }) => {
  const { design, role } = await requireDesign(params.id, user, 'viewer');
  return {
    id: design.id,
    title: design.title,
    description: design.description,
    visibility: design.visibility,
    linkRole: design.linkRole,
    problemSlug: design.problemSlug,
    problemLevel: design.problemLevel,
    design: design.designJson,
    writeup: design.writeupJson,
    role,
    updatedAt: design.updatedAt,
  };
});

const Patch = z.object({
  title: z.string().min(1).max(120).optional(),
  description: z.string().max(2000).optional(),
  visibility: z.enum(['private', 'unlisted', 'public']).optional(),
  linkRole: z.enum(['viewer', 'commenter', 'editor']).nullable().optional(),
  problemLevel: z.number().int().min(1).max(10).optional(),
});

export const PATCH = route<typeof Patch, P>({ auth: true, body: Patch }, async ({ user, params, body }) => {
  const { role } = await requireDesign(params.id, user, 'editor');
  if ((body.visibility !== undefined || body.linkRole !== undefined) && role !== 'owner') throw new HttpError(403, 'Only the owner changes sharing.', 'forbidden');
  await db()
    .update(designs)
    .set({ ...body, updatedAt: new Date() })
    .where(eq(designs.id, params.id));
  return { ok: true };
});

export const DELETE = route<undefined, P>({ auth: true }, async ({ user, params }) => {
  const { role } = await requireDesign(params.id, user, 'owner');
  if (role !== 'owner') throw new HttpError(403, 'Only the owner can delete a design.');
  await db().delete(designs).where(eq(designs.id, params.id));
  return { ok: true };
});
