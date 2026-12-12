import Link from 'next/link';
import { redirect } from 'next/navigation';
import { Tag } from '@/components/kit';
import { submissions, eq, desc } from '@syssim/db';
import { getUser } from '@/lib/server/auth';
import { db } from '@/lib/server/db';

export const metadata = { title: 'Submissions' };
export const dynamic = 'force-dynamic';

function day(d: Date | string) {
  return new Date(d).toISOString().slice(0, 10);
}

export default async function Submissions() {
  const user = await getUser();
  if (!user) redirect('/login?next=/submissions');
  const rows = await db()
    .select({
      id: submissions.id,
      problemSlug: submissions.problemSlug,
      level: submissions.level,
      totalScore: submissions.totalScore,
      passed: submissions.passed,
      status: submissions.status,
      createdAt: submissions.createdAt,
    })
    .from(submissions)
    .where(eq(submissions.userId, user.id))
    .orderBy(desc(submissions.createdAt))
    .limit(100);
  return (
    <main className="ss-page">
      <div className="ss-stack" style={{ ['--gap' as string]: '10px', marginBottom: 32 }}>
        <h1>Submissions</h1>
        <p className="ss-lede">Your graded runs. Each one is scored against hidden failure scenarios and the writeup review, and links back to its full report.</p>
      </div>
      {rows.length === 0 ? (
        <p className="ss-muted">
          No submissions yet. Grade a design from any <Link href="/problems">problem</Link>.
        </p>
      ) : (
        <ol className="ss-list" data-testid="submission-list">
          {rows.map((r, i) => {
            const tone = r.passed ? 'success' : r.status === 'failed' ? 'danger' : 'neutral';
            const label = r.status === 'graded' &&r.totalScore != null ? `${r.totalScore} / 100` : r.status;
            return (
              <li key={r.id}>
                <Link href={`/submissions/${r.id}`} className="ss-list-row">
                  <span className="ss-list-num">{String(i + 1).padStart(2, '0')}</span>
                  <div className="ss-stack" style={{ ['--gap' as string]: '6px', minWidth: 0 }}>
                    <h3>{r.problemSlug}</h3>
                    <p className="ss-small ss-muted">
                      Level {r.level}, {day(r.createdAt)}
                    </p>
                  </div>
                  <div className="ss-list-meta">
                    <Tag tone={tone}>{label}</Tag>
                  </div>
                </Link>
              </li>
            );
          })}
        </ol>
      )}
    </main>
  );
}
