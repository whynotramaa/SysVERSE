import { z } from 'zod';
import { modelSets, eq, desc } from '@syssim/db';
import { db } from '@/lib/server/db';
import { route, HttpError } from '@/lib/server/http';
import { requireAdmin } from '@/lib/server/admin';

export const GET = route({ auth: true }, async ({ user }) => {
  requireAdmin(user);
  return db().select({ version: modelSets.version, active: modelSets.active, note: modelSets.note, createdAt: modelSets.createdAt }).from(modelSets).orderBy(desc(modelSets.createdAt));
});

/** Exactly one model set is active. Past results keep the version that graded them. */
export const PATCH = route({ auth: true, body: z.object({ version: z.string() }) }, async ({ user, body }) => {
  requireAdmin(user);
  const [m] = await db().select().from(modelSets).where(eq(modelSets.version, body.version));
  if (!m) throw new HttpError(404, 'No such model set.');
  await db().transaction(async (tx) => {
    await tx.update(modelSets).set({ active: false });
    await tx.update(modelSets).set({ active: true }).where(eq(modelSets.version, body.version));
  });
  return { ok: true };
});
