import { notFound, redirect } from 'next/navigation';
import { Design, Writeup } from '@syssim/schema';
import { getUser } from '@/lib/server/auth';
import { designAccess } from '@/lib/server/perms';
import { getClientProblem } from '@/lib/server/problems';
import { DesignClient } from './DesignClient';

export const dynamic = 'force-dynamic';

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }) {
  const user = await getUser();
  const { design, role } = await designAccess((await params).id, user?.id ?? null);
  return { title: design && role ? design.title : 'Design' };
}

export default async function DesignPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const user = await getUser();
  const { design, role } = await designAccess(id, user?.id ?? null);
  if (!design || !role) {
    if (!user) redirect(`/login?next=/d/${id}`);
    notFound();
  }
  const problem = design.problemSlug ? await getClientProblem(design.problemSlug) : null;
  const initial = Design.safeParse(design.designJson ?? {});
  const writeup = Writeup.safeParse(design.writeupJson ?? {});
  return (
    <DesignClient
      id={design.id}
      title={design.title}
      role={role}
      live={!!user}
      problem={problem}
      level={design.problemLevel ?? problem?.levels[0].level ?? 1}
      visibility={design.visibility}
      linkRole={design.linkRole === 'owner' ? null : design.linkRole}
      staticDesign={initial.success ? initial.data : null}
      staticWriteup={writeup.success ? writeup.data : null}
      me={user ? { id: user.id, name: user.name } : null}
    />
  );
}
