import { route, HttpError } from '@/lib/server/http';
import { loadSubmission } from '@/lib/server/submissions';
import { loadResult } from '@/lib/server/results';

type P = { id: string };

/** One scenario's full series for replay. ?scenario=<id> */
export const GET = route<undefined, P>({}, async ({ user, params, req }) => {
  const r = await loadSubmission(params.id, user);
  const scenarioId = new URL(req.url).searchParams.get('scenario');
  const entry = r.sub.resultKeys?.find((k) => k.scenarioId === scenarioId);
  if (!entry) throw new HttpError(404, 'No stored run for that scenario.');
  const result = await loadResult(entry.key);
  if (!result) throw new HttpError(410, 'The stored run has expired. Re-run it from the design.');
  return new Response(JSON.stringify(result), { headers: { 'content-type': 'application/json', 'cache-control': 'private, max-age=86400, immutable' } });
});
