import { z } from 'zod';
import { problems, eq, and, desc } from '@syssim/db';
import { PROBLEMS } from '@syssim/content';
import { db } from '@/lib/server/db';
import { route } from '@/lib/server/http';
import { requireAdmin } from '@/lib/server/admin';

export const GET = route({ auth: true }, async ({ user }) => {
  requireAdmin(user);
  const rows = await db().select({ slug: problems.slug, version: problems.version, published: problems.published, specJson: problems.specJson, harness: problems.harnessJson }).from(problems).orderBy(desc(problems.createdAt));
  const edited = rows.map((r) => ({ slug: r.slug, version: r.version, published: r.published, builtIn: false, title: (r.specJson as { title?: string }).title ?? r.slug, harness: r.harness ? ((r.harness as { ok?: boolean }).ok ?? null) : null }));
  // Built-ins ship in code and are always live until an edited, published version overrides them.
  const builtIns = PROBLEMS.map((p) => ({ slug: p.slug, version: p.version, published: true, builtIn: true, title: p.title, harness: null as boolean | null }));
  return [...edited, ...builtIns.filter((b) => !edited.some((e) => e.slug === b.slug && e.version >= b.version))];
});

export const PATCH = route({ auth: true, body: z.object({ slug: z.string(), version: z.number().int(), published: z.boolean() }) }, async ({ user, body }) => {
  requireAdmin(user);
  await db().update(problems).set({ published: body.published }).where(and(eq(problems.slug, body.slug), eq(problems.version, body.version)));
  return { ok: true };
});
