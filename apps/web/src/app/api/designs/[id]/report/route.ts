import { z } from 'zod';
import { reports } from '@syssim/db';
import { db } from '@/lib/server/db';
import { route, limit } from '@/lib/server/http';
import { requireDesign } from '@/lib/server/designs';

type P = { id: string };
const Body = z.object({ reason: z.string().trim().min(3).max(1000), commentId: z.string().optional() });

export const POST = route<typeof Body, P>({ auth: true, body: Body }, async ({ user, params, body }) => {
  await requireDesign(params.id, user, 'viewer');
  await limit('report:' + user!.id, 10, 60 * 60 * 1000);
  await db()
    .insert(reports)
    .values({ reporterId: user!.id, targetKind: body.commentId ? 'comment' : 'design', targetId: body.commentId ?? params.id, reason: body.reason });
  return { ok: true };
});
