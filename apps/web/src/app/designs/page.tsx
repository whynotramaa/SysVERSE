import Link from 'next/link';
import { redirect } from 'next/navigation';
import { Tag } from '@/components/kit';
import { getUser } from '@/lib/server/auth';
import { myDesigns } from '@/lib/server/designs';

export const metadata = { title: 'Your designs' };
export const dynamic = 'force-dynamic';

function day(d: Date | string) {
  return new Date(d).toISOString().slice(0, 10);
}

export default async function Designs() {
  const user = await getUser();
  if (!user) redirect('/login?next=/designs');
  const { own, shared } = await myDesigns(user.id);
  const rows = [
    ...own.map((d) => ({ key: `own-${d.id}`, id: d.id, title: d.title, problemSlug: d.problemSlug, updatedAt: d.updatedAt, tag: d.visibility })),
    ...shared.map((d) => ({ key: `shared-${d.id}`, id: d.id, title: d.title, problemSlug: null, updatedAt: d.updatedAt, tag: `${d.role} · shared by ${d.owner}` })),
  ];
  return (
    <main className="ss-page">
      <div className="ss-stack" style={{ ['--gap' as string]: '10px', marginBottom: 32 }}>
        <h1>Your designs</h1>
        <p className="ss-lede">Every system you have designed, and the ones other people have shared with you. Open a design to keep editing it, run it against a problem, or share it.</p>
      </div>
      {rows.length === 0 ? (
        <p className="ss-muted">
          No designs yet. Start from a <Link href="/problems">problem</Link>.
        </p>
      ) : (
        <ol className="ss-list" data-testid="design-list">
          {rows.map((r, i) => (
            <li key={r.key}>
              <Link href={`/d/${r.id}`} className="ss-list-row">
                <span className="ss-list-num">{String(i + 1).padStart(2, '0')}</span>
                <div className="ss-stack" style={{ ['--gap' as string]: '6px', minWidth: 0 }}>
                  <h3>{r.title}</h3>
                  <p className="ss-small ss-muted">
                    {r.problemSlug ? `${r.problemSlug} · ` : ''}Updated {day(r.updatedAt)}
                  </p>
                </div>
                <div className="ss-list-meta">
                  <Tag tone="neutral">{r.tag}</Tag>
                </div>
              </Link>
            </li>
          ))}
        </ol>
      )}
    </main>
  );
}
