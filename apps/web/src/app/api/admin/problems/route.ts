import { z } from 'zod';
import { problems, eq, and, desc } from '@syssim/db';
import { db } from '@/lib/server/db';
import { route } from '@/lib/server/http';
import { requireAdmin } from '@/lib/server/admin';

export const GET = route({ auth: true }, async ({ user }) => {
  requireAdmin(user);
  const rows = await db().select({ slug: problems.slug, version: problems.version, published: problems.published, specJson: problems.specJson, harness: problems.harnessJson }).from(problems).orderBy(desc(problems.createdAt));
  return rows.map((r) => ({ slug: r.slug, version: r.version, published: r.published, title: (r.specJson as { title?: string }).title ?? r.slug, harness: r.harness ? ((r.harness as { ok?: boolean }).ok ?? null) : null }));
});

export const PATCH = route({ auth: true, body: z.object({ slug: z.string(), version: z.number().int(), published: z.boolean() }) }, async ({ user, body }) => {
  requireAdmin(user);
  await db().update(problems).set({ published: body.published }).where(and(eq(problems.slug, body.slug), eq(problems.version, body.version)));
  return { ok: true };
});
