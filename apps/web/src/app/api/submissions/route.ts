import { z } from 'zod';
import { createSubmission } from '@syssim/jobs';
import { submissions, eq, desc } from '@syssim/db';
import { db } from '@/lib/server/db';
import { route } from '@/lib/server/http';
import { requireDesign } from '@/lib/server/designs';
import { kick } from '@/lib/server/work';

export const maxDuration = 300;

export const GET = route({ auth: true }, async ({ user }) =>
  db()
    .select({ id: submissions.id, problemSlug: submissions.problemSlug, level: submissions.level, status: submissions.status, totalScore: submissions.totalScore, passed: submissions.passed, createdAt: submissions.createdAt, designId: submissions.designId })
    .from(submissions)
    .where(eq(submissions.userId, user!.id))
    .orderBy(desc(submissions.createdAt))
    .limit(200),
);

const Body = z.object({
  problemSlug: z.string().max(80),
  level: z.number().int().min(1).max(10),
  design: z.unknown(),
  writeup: z.unknown().nullable(),
  designId: z.string().max(64).nullable().optional(),
});

export const POST = route({ auth: true, body: Body }, async ({ user, body }) => {
  const designId = body.designId ?? null;
  if (designId) await requireDesign(designId, user, 'editor');
  const sub = await createSubmission(db(), { userId: user!.id, problemSlug: body.problemSlug, level: body.level, design: body.design, writeup: body.writeup, designId });
  kick(sub.id);
  return { id: sub.id, designId: sub.designId };
});
