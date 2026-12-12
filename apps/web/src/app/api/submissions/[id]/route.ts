import { route } from '@/lib/server/http';
import { loadSubmission, publicSubmission } from '@/lib/server/submissions';

type P = { id: string };

export const GET = route<undefined, P>({}, async ({ user, params }) => publicSubmission(await loadSubmission(params.id, user)));
