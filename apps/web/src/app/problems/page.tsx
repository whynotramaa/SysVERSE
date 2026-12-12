import Link from 'next/link';
import { Tag } from '@/components/kit';
import { submissions, eq, sql } from '@syssim/db';
import { getProblems } from '@/lib/server/problems';
import { getUser } from '@/lib/server/auth';
import { db } from '@/lib/server/db';

export const metadata = { title: 'Problems' };
export const dynamic = 'force-dynamic';

export default async function Problems() {
  const [problems, user] = await Promise.all([getProblems(), getUser()]);
  const best = new Map<string, { score: number; passed: boolean; level: number }>();
  if (user) {
    const rows = await db()
      .select({ slug: submissions.problemSlug, level: sql<number>`max(${submissions.level}) filter (where ${submissions.passed})`, score: sql<number>`max(${submissions.totalScore})`, passed: sql<boolean>`bool_or(coalesce(${submissions.passed}, false))` })
      .from(submissions)
      .where(eq(submissions.userId, user.id))
      .groupBy(submissions.problemSlug);
    for (const r of rows) best.set(r.slug, { score: r.score ?? 0, passed: !!r.passed, level: r.level ?? 0 });
  }
  return (
    <main className="ss-page">
      <div className="ss-stack" style={{ ['--gap' as string]: '10px', marginBottom: 32 }}>
        <h1>Problems</h1>
        <p className="ss-lede">
          Each problem has levels that raise the traffic and tighten the budget. Build and run any of them in the browser as often as you like. Graded submissions add hidden failure scenarios and a writeup review.
        </p>
      </div>
      <ol className="ss-list" data-testid="problem-list">
        {problems.map((p, i) => {
          const b = best.get(p.slug);
          return (
            <li key={p.slug}>
              <Link href={`/problems/${p.slug}`} className="ss-list-row">
                <span className="ss-list-num">{String(i + 1).padStart(2, '0')}</span>
                <div className="ss-stack" style={{ ['--gap' as string]: '6px', minWidth: 0 }}>
                  <h3>{p.title}</h3>
                  <p className="ss-muted">{p.summary}</p>
                  <div className="ss-row" style={{ ['--gap' as string]: '4px' }}>
                    {p.tags.slice(0, 4).map((t) => (
                      <span key={t} className="ss-pill">
                        {t}
                      </span>
                    ))}
                  </div>
                </div>
                <div className="ss-list-meta">
                  <div className="ss-row" style={{ ['--gap' as string]: '4px' }}>
                    {b?.passed && <Tag tone="success">Passed L{b.level}</Tag>}
                    {!b?.passed && b && <Tag tone="warning">Best {Math.round(b.score)}</Tag>}
                    {p.free ? <Tag tone="neutral">Free</Tag> : <Tag tone="info">Pro grading</Tag>}
                  </div>
                  <span className="ss-small ss-muted ss-num">
                    {p.levels.length} levels · p99 ≤ {p.slos.p99Ms} ms · {(p.slos.availability * 100).toFixed(p.slos.availability >= 0.999 ? 2 : 1)}%
                  </span>
                </div>
              </Link>
            </li>
          );
        })}
      </ol>
    </main>
  );
}
