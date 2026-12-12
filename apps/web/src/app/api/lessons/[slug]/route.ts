import { getLesson } from '@syssim/content/lessons';
import { lessonProgress } from '@syssim/db';
import { db } from '@/lib/server/db';
import { route, HttpError } from '@/lib/server/http';

type P = { slug: string };

/** Marks a lesson done. Idempotent. */
export const POST = route<undefined, P>({ auth: true }, async ({ user, params }) => {
  if (!getLesson(params.slug)) throw new HttpError(404, 'No such lesson.');
  await db().insert(lessonProgress).values({ userId: user!.id, lessonSlug: params.slug }).onConflictDoNothing();
  return { ok: true };
});
