import { route } from '@/lib/server/http';
import { requireDesign, createDesign } from '@/lib/server/designs';

type P = { id: string };

export const POST = route<undefined, P>({ auth: true }, async ({ user, params }) => {
  const { design } = await requireDesign(params.id, user, 'viewer');
  const id = await createDesign(user!, {
    title: `${design.title} (fork)`,
    design: design.designJson ?? undefined,
    writeup: design.writeupJson ?? null,
    problemSlug: design.problemSlug,
    level: design.problemLevel,
    forkedFrom: design.id,
  });
  return { id };
});
