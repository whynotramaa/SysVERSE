import { z } from 'zod';
import { Problem } from '@syssim/schema';
import { PROBLEMS } from '@syssim/content';
import { problems, eq, desc } from '@syssim/db';
import { db } from '@/lib/server/db';
import { route, HttpError } from '@/lib/server/http';
import { requireAdmin } from '@/lib/server/admin';

type P = { slug: string };

/** The full spec, reference designs and hidden scenarios included. Admins only. */
export const GET = route<undefined, P>({ auth: true }, async ({ user, params }) => {
  requireAdmin(user);
  const [row] = await db().select().from(problems).where(eq(problems.slug, params.slug)).orderBy(desc(problems.version)).limit(1);
  const builtIn = PROBLEMS.find((p) => p.slug === params.slug);
  const spec = row && (!builtIn || row.version >= builtIn.version) ? row.specJson : builtIn;
  if (!spec) throw new HttpError(404, 'No such problem.');
  return { spec };
});

/** Saves a new unpublished version. Publishing is a separate step so a draft can't go live by accident. */
export const POST = route<z.ZodObject<{ spec: z.ZodUnknown }>, P>({ auth: true, body: z.object({ spec: z.unknown() }) }, async ({ user, params, body }) => {
  requireAdmin(user);
  const parsed = Problem.safeParse(body.spec);
  if (!parsed.success) {
    const issues = parsed.error.issues.slice(0, 8).map((i) => `${i.path.join('.') || '(root)'}: ${i.message}`);
    throw new HttpError(400, `The spec is invalid. ${issues.join('; ')}`);
  }
  if (parsed.data.slug !== params.slug) throw new HttpError(400, 'The slug cannot change. Create a new problem instead.');
  const [top] = await db().select({ v: problems.version }).from(problems).where(eq(problems.slug, params.slug)).orderBy(desc(problems.version)).limit(1);
  const builtIn = PROBLEMS.find((p) => p.slug === params.slug);
  const version = Math.max(top?.v ?? 0, builtIn?.version ?? 0) + 1;
  const spec = { ...parsed.data, version };
  await db().insert(problems).values({ slug: params.slug, version, specJson: spec, published: false, authorId: user!.id });
  return { ok: true, version };
});
