import { needsWork } from '@syssim/jobs';
import { route } from '@/lib/server/http';
import { loadSubmission, publicSubmission } from '@/lib/server/submissions';
import { kick } from '@/lib/server/work';

export const maxDuration = 300;

type P = { id: string };

/** The page polls this while grading runs, so it doubles as the retry for anything that got stuck. */
export const GET = route<undefined, P>({}, async ({ user, params }) => {
  const r = await loadSubmission(params.id, user);
  if (needsWork(r.sub)) kick(r.sub.id);
  return publicSubmission(r);
});
