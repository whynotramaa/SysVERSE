import Link from 'next/link';
import { LESSONS } from '@syssim/content/lessons';
import { lessonProgress, eq } from '@syssim/db';
import { Tag } from '@/components/kit';
import { getUser } from '@/lib/server/auth';
import { db } from '@/lib/server/db';

export const metadata = { title: 'Learn' };
export const dynamic = 'force-dynamic';

export default async function Learn() {
  const user = await getUser();
  const done = new Set(user ? (await db().select().from(lessonProgress).where(eq(lessonProgress.userId, user.id))).map((r) => r.lessonSlug) : []);
  return (
    <main className="ss-page">
      <div className="ss-stack" style={{ ['--gap' as string]: '10px', marginBottom: 32 }}>
        <h1>Learn</h1>
        <p className="ss-lede">Short lessons, each built around two designs that differ in one thing. Run both and watch the difference happen, then try the idea on a problem.</p>
        {user && (
          <p className="ss-small ss-muted ss-num">
            {done.size} of {LESSONS.length} done
          </p>
        )}
      </div>
      <ol className="ss-list" data-testid="lesson-list">
        {LESSONS.map((l, i) => (
          <li key={l.slug}>
            <Link href={`/learn/${l.slug}`} className="ss-list-row">
              <span className="ss-list-num">{String(i + 1).padStart(2, '0')}</span>
              <div className="ss-stack" style={{ ['--gap' as string]: '6px', minWidth: 0 }}>
                <h3>{l.title}</h3>
                <p className="ss-muted">{l.summary}</p>
              </div>
              <div className="ss-list-meta">
                {done.has(l.slug) ? <Tag tone="success">Done</Tag> : <span className="ss-pill">{l.concept}</span>}
                <span className="ss-small ss-muted ss-num">{l.minutes} min</span>
              </div>
            </Link>
          </li>
        ))}
      </ol>
    </main>
  );
}
