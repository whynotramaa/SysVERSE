import { z } from 'zod';
import { Design, Writeup } from '@syssim/schema';
import { designSnapshots, users, eq, desc } from '@syssim/db';
import { snapshot } from '@syssim/jobs';
import { db } from '@/lib/server/db';
import { route } from '@/lib/server/http';
import { requireDesign } from '@/lib/server/designs';

type P = { id: string };

export const GET = route<undefined, P>({}, async ({ user, params }) => {
  await requireDesign(params.id, user, 'viewer');
  const rows = await db()
    .select({ id: designSnapshots.id, label: designSnapshots.label, hash: designSnapshots.hash, createdAt: designSnapshots.createdAt, author: users.name, design: designSnapshots.designJson })
    .from(designSnapshots)
    .leftJoin(users, eq(users.id, designSnapshots.authorId))
    .where(eq(designSnapshots.designId, params.id))
    .orderBy(desc(designSnapshots.createdAt))
    .limit(100);
  return rows.map(({ design, ...r }) => ({ ...r, nodes: (design as Design).nodes?.length ?? 0, edges: (design as Design).edges?.length ?? 0 }));
});

const Body = z.object({ label: z.string().min(1).max(80), design: Design, writeup: Writeup.nullable() });

/** A named checkpoint of what the client has now (the client holds the live doc). */
export const POST = route<typeof Body, P>({ auth: true, body: Body }, async ({ user, params, body }) => {
  await requireDesign(params.id, user, 'editor');
  const s = await snapshot(db(), params.id, body.design, body.writeup, { label: body.label, authorId: user!.id });
  return { id: s.id };
});
