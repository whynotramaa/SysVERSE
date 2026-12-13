import { getStorage, processExport } from '@syssim/jobs';
import { route, HttpError } from '@/lib/server/http';
import { loadSubmission } from '@/lib/server/submissions';
import { db } from '@/lib/server/db';

export const maxDuration = 60;

type P = { id: string };

/** Renders the report on first request (about a second) and keeps it for later downloads. */
export const GET = route<undefined, P>({}, async ({ user, params }) => {
  const r = await loadSubmission(params.id, user);
  if (r.sub.status !== 'graded') throw new HttpError(409, 'The submission is not graded yet.');
  const key = `reports/${r.sub.id}.pdf`;
  let bytes = await getStorage().get(key);
  if (!bytes) {
    await processExport(db(), r.sub.id);
    bytes = await getStorage().get(key);
  }
  if (!bytes) throw new HttpError(500, 'The report could not be rendered.');
  return new Response(Buffer.from(bytes), {
    headers: { 'content-type': 'application/pdf', 'content-disposition': `attachment; filename="syssim-${r.sub.problemSlug}-l${r.sub.level}-${r.sub.id.slice(0, 8)}.pdf"`, 'cache-control': 'private, max-age=300' },
  });
});
