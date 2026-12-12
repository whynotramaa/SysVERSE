import { notFound } from 'next/navigation';
import { Design, Writeup } from '@syssim/schema';
import { getUser } from '@/lib/server/auth';
import { designAccess } from '@/lib/server/perms';
import { getClientProblem } from '@/lib/server/problems';
import { EmbedClient } from './EmbedClient';

export const dynamic = 'force-dynamic';

export default async function EmbedPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const user = await getUser();
  const { design, role } = await designAccess(id, user?.id ?? null);
  if (!design || !role) notFound();
  const problem = design.problemSlug ? await getClientProblem(design.problemSlug) : null;
  const staticDesign = Design.safeParse(design.designJson ?? {});
  const staticWriteup = Writeup.safeParse(design.writeupJson ?? {});
  return (
    <EmbedClient
      id={design.id}
      title={design.title}
      problem={problem}
      level={design.problemLevel ?? problem?.levels[0].level ?? 1}
      staticDesign={staticDesign.success ? staticDesign.data : null}
      staticWriteup={staticWriteup.success ? staticWriteup.data : null}
    />
  );
}
