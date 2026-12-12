import { getStorage, enqueueExport } from '@syssim/jobs';
import { route, HttpError } from '@/lib/server/http';
import { loadSubmission } from '@/lib/server/submissions';

type P = { id: string };

/** The PDF if the grader has rendered it, otherwise ask for it and say so (202). */
export const GET = route<undefined, P>({}, async ({ user, params }) => {
  const r = await loadSubmission(params.id, user);
  if (r.sub.status !== 'graded') throw new HttpError(409, 'The submission is not graded yet.');
  const bytes = await getStorage().get(`reports/${r.sub.id}.pdf`);
  if (bytes)
    return new Response(Buffer.from(bytes), {
      headers: { 'content-type': 'application/pdf', 'content-disposition': `attachment; filename="syssim-${r.sub.problemSlug}-l${r.sub.level}-${r.sub.id.slice(0, 8)}.pdf"`, 'cache-control': 'private, max-age=300' },
    });
  await enqueueExport(r.sub.id);
  return Response.json({ status: 'rendering' }, { status: 202 });
});
