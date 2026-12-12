import { designSnapshots, eq, and } from '@syssim/db';
import { db } from '@/lib/server/db';
import { route, HttpError } from '@/lib/server/http';
import { requireDesign } from '@/lib/server/designs';

type P = { id: string; sid: string };

/** The snapshot's content. Restoring is a normal (undoable, collaborative) edit the client applies. */
export const GET = route<undefined, P>({}, async ({ user, params }) => {
  await requireDesign(params.id, user, 'viewer');
  const [s] = await db()
    .select()
    .from(designSnapshots)
    .where(and(eq(designSnapshots.id, params.sid), eq(designSnapshots.designId, params.id)));
  if (!s) throw new HttpError(404, 'No such version.');
  return { id: s.id, label: s.label, createdAt: s.createdAt, design: s.designJson, writeup: s.writeupJson };
});
