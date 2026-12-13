import { z } from 'zod';
import { users, plans, eq, desc, sql } from '@syssim/db';
import { db } from '@/lib/server/db';
import { route, HttpError } from '@/lib/server/http';
import { requireAdmin } from '@/lib/server/admin';

/** Find people by email or handle. Pro is granted by hand while nothing is for sale. */
export const GET = route({ auth: true }, async ({ user, req }) => {
  requireAdmin(user);
  const q = (new URL(req.url).searchParams.get('q') ?? '').trim().toLowerCase();
  const like = `%${q.replace(/[%_\\]/g, (c) => '\\' + c)}%`;
  return db()
    .select({ id: users.id, name: users.name, email: users.email, handle: users.handle, planId: users.planId, createdAt: users.createdAt })
    .from(users)
    .where(q ? sql`(lower(${users.email}) like ${like} or lower(${users.handle}) like ${like})` : sql`true`)
    .orderBy(desc(users.createdAt))
    .limit(25);
});

export const PATCH = route({ auth: true, body: z.object({ userId: z.string(), planId: z.enum(['free', 'pro']) }) }, async ({ user, body }) => {
  requireAdmin(user);
  const [p] = await db().select({ id: plans.id }).from(plans).where(eq(plans.id, body.planId));
  if (!p) throw new HttpError(400, 'No such plan.');
  const r = await db().update(users).set({ planId: body.planId }).where(eq(users.id, body.userId)).returning({ id: users.id });
  if (!r.length) throw new HttpError(404, 'No such user.');
  return { ok: true };
});
