import { getClientProblem } from '@/lib/server/problems';
import { getUser } from '@/lib/server/auth';
import { getLesson } from '@syssim/content/lessons';
import { SandboxClient } from './SandboxClient';

export const metadata = { title: 'Sandbox' };
export const dynamic = 'force-dynamic';

export default async function Sandbox({ searchParams }: { searchParams: Promise<{ problem?: string; level?: string; lesson?: string; exp?: string }> }) {
  const sp = await searchParams;
  const [problem, user] = await Promise.all([sp.problem ? getClientProblem(sp.problem) : null, getUser()]);
  const level = Math.max(1, Number(sp.level) || 1);
  const lesson = sp.lesson ? getLesson(sp.lesson) : undefined;
  const exp = lesson?.experiments.find((e) => e.id === sp.exp) ?? lesson?.experiments[0];
  const from = lesson && exp ? { key: `lesson:${lesson.slug}:${exp.id}`, title: `${lesson.title}: ${exp.title}`, design: exp.design, scenario: exp.scenario } : null;
  return <SandboxClient from={problem ? null : from} problem={problem} level={problem?.levels.some((l) => l.level === level) ? level : (problem?.levels[0].level ?? 1)} signedIn={!!user} />;
}
