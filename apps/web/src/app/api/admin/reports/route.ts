import { z } from 'zod';
import { reports, designs, comments, users, eq, desc } from '@syssim/db';
import { db } from '@/lib/server/db';
import { route, HttpError } from '@/lib/server/http';
import { requireAdmin } from '@/lib/server/admin';

export const GET = route({ auth: true }, async ({ user }) => {
  requireAdmin(user);
  return db()
    .select({ id: reports.id, kind: reports.targetKind, targetId: reports.targetId, reason: reports.reason, status: reports.status, createdAt: reports.createdAt, reporter: users.name })
    .from(reports)
    .leftJoin(users, eq(users.id, reports.reporterId))
    .orderBy(desc(reports.createdAt))
    .limit(100);
});

const Body = z.object({ id: z.string(), action: z.enum(['hide', 'dismiss']) });

/** Hiding removes the design or comment from everyone but its owner and closes the report. */
export const PATCH = route({ auth: true, body: Body }, async ({ user, body }) => {
  requireAdmin(user);
  const [r] = await db().select().from(reports).where(eq(reports.id, body.id));
  if (!r) throw new HttpError(404, 'No such report.');
  if (body.action === 'hide') {
    if (r.targetKind === 'design') await db().update(designs).set({ hidden: true }).where(eq(designs.id, r.targetId));
    else await db().update(comments).set({ hidden: true }).where(eq(comments.id, r.targetId));
  }
  await db().update(reports).set({ status: body.action === 'hide' ? 'actioned' : 'dismissed' }).where(eq(reports.id, body.id));
  return { ok: true };
});
