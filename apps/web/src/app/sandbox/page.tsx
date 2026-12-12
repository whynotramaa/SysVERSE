import { getClientProblem } from '@/lib/server/problems';
import { getUser } from '@/lib/server/auth';
import { SandboxClient } from './SandboxClient';

export const metadata = { title: 'Sandbox' };
export const dynamic = 'force-dynamic';

export default async function Sandbox({ searchParams }: { searchParams: Promise<{ problem?: string; level?: string }> }) {
  const sp = await searchParams;
  const [problem, user] = await Promise.all([sp.problem ? getClientProblem(sp.problem) : null, getUser()]);
  const level = Math.max(1, Number(sp.level) || 1);
  return <SandboxClient problem={problem} level={problem?.levels.some((l) => l.level === level) ? level : (problem?.levels[0].level ?? 1)} signedIn={!!user} />;
}
