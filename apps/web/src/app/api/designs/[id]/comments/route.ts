import { z } from 'zod';
import { comments, users, eq, and, asc } from '@syssim/db';
import { db } from '@/lib/server/db';
import { route, HttpError, limit } from '@/lib/server/http';
import { requireDesign } from '@/lib/server/designs';

type P = { id: string };

export const GET = route<undefined, P>({}, async ({ user, params }) => {
  await requireDesign(params.id, user, 'viewer');
  return db()
    .select({ id: comments.id, anchorKind: comments.anchorKind, anchorId: comments.anchorId, threadId: comments.threadId, body: comments.body, resolved: comments.resolved, createdAt: comments.createdAt, authorId: comments.authorId, author: users.name, avatarUrl: users.avatarUrl })
    .from(comments)
    .innerJoin(users, eq(users.id, comments.authorId))
    .where(and(eq(comments.designId, params.id), eq(comments.hidden, false)))
    .orderBy(asc(comments.createdAt))
    .limit(1000);
});

const Body = z.object({
  body: z.string().trim().min(1).max(4000),
  anchorKind: z.enum(['node', 'edge', 'design']).default('design'),
  anchorId: z.string().max(64).nullable().optional(),
  threadId: z.string().max(64).nullable().optional(),
});

export const POST = route<typeof Body, P>({ auth: true, body: Body }, async ({ user, params, body }) => {
  await requireDesign(params.id, user, 'commenter');
  await limit('comment:' + user!.id, 60, 60_000);
  if (body.threadId) {
    const [root] = await db().select({ designId: comments.designId }).from(comments).where(eq(comments.id, body.threadId));
    if (!root || root.designId !== params.id) throw new HttpError(400, 'No such thread.');
  }
  const [c] = await db()
    .insert(comments)
    .values({ designId: params.id, authorId: user!.id, body: body.body, anchorKind: body.anchorKind, anchorId: body.anchorId ?? null, threadId: body.threadId ?? null })
    .returning({ id: comments.id });
  return { id: c.id };
});

const Patch = z.object({ commentId: z.string(), resolved: z.boolean().optional(), delete: z.boolean().optional() });

export const PATCH = route<typeof Patch, P>({ auth: true, body: Patch }, async ({ user, params, body }) => {
  const { role } = await requireDesign(params.id, user, 'commenter');
  const [c] = await db().select().from(comments).where(and(eq(comments.id, body.commentId), eq(comments.designId, params.id)));
  if (!c) throw new HttpError(404, 'No such comment.');
  if (body.delete) {
    if (c.authorId !== user!.id && role !== 'owner') throw new HttpError(403, 'Only the author or the owner can delete a comment.');
    await db().delete(comments).where(eq(comments.id, c.id));
  } else if (body.resolved !== undefined) {
    await db().update(comments).set({ resolved: body.resolved }).where(eq(comments.id, c.id));
  }
  return { ok: true };
});
