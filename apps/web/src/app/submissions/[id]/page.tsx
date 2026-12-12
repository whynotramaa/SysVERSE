import { notFound, redirect } from 'next/navigation';
import { Design, Writeup } from '@syssim/schema';
import { designSnapshots, eq } from '@syssim/db';
import { getUser } from '@/lib/server/auth';
import { db } from '@/lib/server/db';
import { HttpError } from '@/lib/server/http';
import { loadSubmission, publicSubmission } from '@/lib/server/submissions';
import { getClientProblem } from '@/lib/server/problems';
import { SubmissionClient } from './SubmissionClient';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Submission' };

export default async function SubmissionPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const user = await getUser();
  let row;
  try {
    row = await loadSubmission(id, user);
  } catch (e) {
    if (e instanceof HttpError && !user) redirect(`/login?next=/submissions/${id}`);
    notFound();
  }
  const [snap] = row.sub.snapshotId ? await db().select().from(designSnapshots).where(eq(designSnapshots.id, row.sub.snapshotId)) : [];
  const problem = await getClientProblem(row.sub.problemSlug);
  return (
    <SubmissionClient
      initial={publicSubmission(row)}
      problem={problem}
      design={snap ? Design.parse(snap.designJson) : null}
      writeup={snap?.writeupJson ? (Writeup.safeParse(snap.writeupJson).data ?? null) : null}
    />
  );
}
