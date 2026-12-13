import Link from 'next/link';
import { notFound } from 'next/navigation';
import { Tag, Alert } from '@/components/kit';
import { LESSONS } from '@syssim/content/lessons';
import { submissions, designs, eq, and, desc } from '@syssim/db';
import { getClientProblem } from '@/lib/server/problems';
import { getUser } from '@/lib/server/auth';
import { db } from '@/lib/server/db';
import { StartButtons } from './StartButtons';

export const dynamic = 'force-dynamic';

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }) {
  const p = await getClientProblem((await params).slug);
  return { title: p?.title ?? 'Problem' };
}

export default async function ProblemPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const [p, user] = await Promise.all([getClientProblem(slug), getUser()]);
  if (!p) notFound();
  const canGrade = p.free || !!user?.limits.allProblems;
  const subs = user
    ? await db()
        .select({ id: submissions.id, level: submissions.level, status: submissions.status, totalScore: submissions.totalScore, passed: submissions.passed, createdAt: submissions.createdAt })
        .from(submissions)
        .where(and(eq(submissions.userId, user.id), eq(submissions.problemSlug, slug)))
        .orderBy(desc(submissions.createdAt))
        .limit(10)
    : [];
  const drafts = user
    ? await db()
        .select({ id: designs.id, title: designs.title, level: designs.problemLevel, updatedAt: designs.updatedAt })
        .from(designs)
        .where(and(eq(designs.ownerId, user.id), eq(designs.problemSlug, slug)))
        .orderBy(desc(designs.updatedAt))
        .limit(5)
    : [];
  const lessons = LESSONS.filter((l) => l.practice.includes(slug) || p.tags.includes(l.concept));

  return (
    <main className="ss-page">
      <div className="ss-row" style={{ marginBottom: 8 }}>
        <Link href="/problems" className="ss-small">
          ← Problems
        </Link>
      </div>
      <div className="ss-problem">
        <div className="ss-stack" style={{ ['--gap' as string]: '36px' }}>
          <div className="ss-stack" style={{ ['--gap' as string]: '8px' }}>
            <div className="ss-row">
              <h1>{p.title}</h1>
              {p.free ? <Tag tone="neutral">Free</Tag> : <Tag tone="info">Pro grading</Tag>}
            </div>
            <p className="ss-lede">{p.summary}</p>
          </div>
          <p className="ss-prose">{p.prompt}</p>
          {p.functional.length > 0 && (
            <section className="ss-section">
              <h3>Functional requirements</h3>
              <ul className="ss-prose ss-reqs" style={{ margin: 0, paddingLeft: 20 }}>
                {p.functional.map((f) => (
                  <li key={f}>{f}</li>
                ))}
              </ul>
            </section>
          )}
          <section className="ss-section">
            <h3>Service-level objectives</h3>
            <dl className="ss-kv">
              <dt>p99 latency</dt>
              <dd>≤ {p.slos.p99Ms} ms</dd>
              <dt>Availability</dt>
              <dd>≥ {(p.slos.availability * 100).toFixed(2)}%</dd>
              {p.slos.maxStaleReadRatio !== undefined && (
                <>
                  <dt>Stale reads</dt>
                  <dd>≤ {(p.slos.maxStaleReadRatio * 100).toFixed(1)}%</dd>
                </>
              )}
              {p.slos.maxDataLossRatio !== undefined && (
                <>
                  <dt>Acknowledged writes lost</dt>
                  <dd>≤ {(p.slos.maxDataLossRatio * 100).toFixed(3)}%</dd>
                </>
              )}
              {p.slos.maxQueueLagSec !== undefined && (
                <>
                  <dt>Async lag</dt>
                  <dd>≤ {p.slos.maxQueueLagSec} s</dd>
                </>
              )}
              <dt>Regions</dt>
              <dd>{p.regions.join(', ')}</dd>
            </dl>
          </section>
          <section className="ss-section">
            <h3>Levels</h3>
            <div className="ss-table-frame">
              <table className="ss-table" aria-label="Levels">
                <thead>
                  <tr>
                    <th>Level</th>
                    <th className="ss-num">Peak traffic</th>
                    <th className="ss-num">Budget / mo</th>
                    <th className="ss-num" title="Hidden failure scenarios added when you submit">Hidden tests</th>
                  </tr>
                </thead>
                <tbody>
                  {p.levels.map((l) => (
                    <tr key={l.level}>
                      <td>Level {l.level}</td>
                      <td className="ss-num">{l.baseRps.toLocaleString('en-US')} rps</td>
                      <td className="ss-num">${l.budgetUsdMonth.toLocaleString('en-US')}</td>
                      <td className="ss-num">{l.hiddenScenarios && p.hiddenScenarioCount ? p.hiddenScenarioCount : 'None'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
          <section className="ss-section">
            <h3>Visible scenarios</h3>
            <ul className="ss-stack" style={{ listStyle: 'none', padding: 0, margin: 0, ['--gap' as string]: '10px' }}>
              {p.scenarios.map((s) => (
                <li key={s.id}>
                  <strong>{s.name}.</strong> <span className="ss-muted">{s.description}</span>
                </li>
              ))}
            </ul>
          </section>
          <section className="ss-section">
            <h3>Scoring</h3>
            <p className="ss-small ss-muted">
              SLOs {p.rubric.slo} · resilience {p.rubric.resilience} · cost {p.rubric.cost} · estimates {p.rubric.estimates} · writeup {p.rubric.writeup}. To pass, every visible scenario meets the SLOs, the design stays within budget, no error-level check fails, and hidden scenarios score at least 60%.
            </p>
          </section>
        </div>
        <aside className="ss-stack" style={{ ['--gap' as string]: '12px' }}>
          <div className="ss-card ss-stack">
            <h3>Start</h3>
            <StartButtons slug={p.slug} title={p.title} levels={p.levels.map((l) => ({ level: l.level, label: l.label }))} signedIn={!!user} />
            {!canGrade && (
              <Alert
                tone="info"
                title="Graded submissions need Pro"
                description={
                  <>
                    Pro is not on sale yet. Building and running it in the browser is free and unlimited. <Link href="/pricing">See plans</Link>
                  </>
                }
              />
            )}
          </div>
          {drafts.length > 0 && (
            <div className="ss-aside-section">
              <h3>Your designs</h3>
              {drafts.map((d) => (
                <Link key={d.id} href={`/d/${d.id}`} className="ss-small">
                  {d.title}
                </Link>
              ))}
            </div>
          )}
          {subs.length > 0 && (
            <div className="ss-aside-section">
              <h3>Your submissions</h3>
              {subs.map((s) => (
                <Link key={s.id} href={`/submissions/${s.id}`} className="ss-row ss-small" style={{ justifyContent: 'space-between' }}>
                  <span>
                    Level {s.level} · {s.createdAt.toISOString().slice(0, 10)}
                  </span>
                  <span className="ss-num">{s.status === 'graded' ? `${Math.round(s.totalScore ?? 0)}${s.passed ? ' ✓' : ''}` : s.status}</span>
                </Link>
              ))}
            </div>
          )}
          {lessons.length > 0 && (
            <div className="ss-aside-section">
              <h3>Lessons that help</h3>
              {lessons.slice(0, 4).map((l) => (
                <Link key={l.slug} href={`/learn/${l.slug}`} className="ss-small">
                  {l.title}
                </Link>
              ))}
            </div>
          )}
        </aside>
      </div>
    </main>
  );
}
