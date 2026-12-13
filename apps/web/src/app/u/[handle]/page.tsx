import Link from 'next/link';
import { notFound } from 'next/navigation';
import { Tag } from '@/components/kit';
import { users, submissions, designs, eq, and, desc, sql } from '@syssim/db';
import { UserAvatar } from '@/components/UserAvatar';
import { db } from '@/lib/server/db';

export const dynamic = 'force-dynamic';

async function findUser(handle: string) {
  const [u] = await db()
    .select({ id: users.id, name: users.name, handle: users.handle, bio: users.bio })
    .from(users)
    .where(eq(users.handle, handle))
    .limit(1);
  return u ?? null;
}

export async function generateMetadata({ params }: { params: Promise<{ handle: string }> }) {
  const { handle } = await params;
  const user = await findUser(handle);
  return { title: user ? user.name : 'Profile' };
}

export default async function PublicProfile({ params }: { params: Promise<{ handle: string }> }) {
  const { handle } = await params;
  const user = await findUser(handle);
  if (!user) notFound();

  const best = await db()
    .select({
      slug: submissions.problemSlug,
      score: sql<number>`max(${submissions.totalScore})`,
      passed: sql<boolean>`bool_or(coalesce(${submissions.passed}, false))`,
    })
    .from(submissions)
    .where(
      and(
        eq(submissions.userId, user.id),
        eq(submissions.status, 'graded'),
        sql`${submissions.totalScore} is not null`,
      ),
    )
    .groupBy(submissions.problemSlug)
    .orderBy(sql`max(${submissions.totalScore}) desc`);

  const publicDesigns = await db()
    .select({ id: designs.id, title: designs.title })
    .from(designs)
    .where(and(eq(designs.ownerId, user.id), eq(designs.visibility, 'public'), eq(designs.hidden, false)))
    .orderBy(desc(designs.updatedAt))
    .limit(20);

  return (
    <main className="ss-page">
      <div className="ss-stack" style={{ ['--gap' as string]: '10px', marginBottom: 32 }}>
        <UserAvatar userId={user.id} name={user.name} size={72} />
        <h1>{user.name}</h1>
        <p className="ss-muted ss-num">@{user.handle}</p>
        {user.bio.trim() && <p className="ss-lede">{user.bio}</p>}
      </div>

      <section className="ss-stack" style={{ ['--gap' as string]: '12px', marginBottom: 40 }}>
        <h2>Best results</h2>
        {best.length === 0 ? (
          <p className="ss-muted">Nothing public yet.</p>
        ) : (
          <ol className="ss-list">
            {best.map((r, i) => {
              const score = Math.round(Number(r.score ?? 0));
              return (
                <li key={r.slug}>
                  <Link href={`/problems/${r.slug}`} className="ss-list-row">
                    <span className="ss-list-num">{String(i + 1).padStart(2, '0')}</span>
                    <div className="ss-stack" style={{ ['--gap' as string]: '6px', minWidth: 0 }}>
                      <h3>{r.slug}</h3>
                    </div>
                    <div className="ss-list-meta">
                      <Tag tone={r.passed ? 'success' : 'neutral'}>{`${score} / 100`}</Tag>
                    </div>
                  </Link>
                </li>
              );
            })}
          </ol>
        )}
      </section>

      <section className="ss-stack" style={{ ['--gap' as string]: '12px' }}>
        <h2>Public designs</h2>
        {publicDesigns.length === 0 ? (
          <p className="ss-muted">Nothing public yet.</p>
        ) : (
          <ol className="ss-list">
            {publicDesigns.map((d, i) => (
              <li key={d.id}>
                <Link href={`/d/${d.id}`} className="ss-list-row">
                  <span className="ss-list-num">{String(i + 1).padStart(2, '0')}</span>
                  <div className="ss-stack" style={{ ['--gap' as string]: '6px', minWidth: 0 }}>
                    <h3>{d.title}</h3>
                  </div>
                </Link>
              </li>
            ))}
          </ol>
        )}
      </section>
    </main>
  );
}
