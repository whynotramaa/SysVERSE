import Link from 'next/link';
import { notFound } from 'next/navigation';
import { LESSONS, getLesson } from '@syssim/content/lessons';
import { getProblems } from '@/lib/server/problems';
import { getUser } from '@/lib/server/auth';
import { LessonClient } from './LessonClient';

export const dynamic = 'force-dynamic';

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }) {
  return { title: getLesson((await params).slug)?.title ?? 'Lesson' };
}

/** Renders `code` spans in lesson paragraphs; everything else is plain text. */
function Para({ text }: { text: string }) {
  const parts = text.split(/(`[^`]+`)/g);
  return <p>{parts.map((p, i) => (p.startsWith('`') ? <code key={i}>{p.slice(1, -1)}</code> : p))}</p>;
}

export default async function LessonPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const lesson = getLesson(slug);
  if (!lesson) notFound();
  const [problems, user] = await Promise.all([getProblems(), getUser()]);
  const practice = problems.filter((p) => lesson.practice.includes(p.slug));
  const i = LESSONS.findIndex((l) => l.slug === slug);
  const next = LESSONS[i + 1];
  return (
    <main>
      <div className="ss-page" style={{ paddingBottom: 24 }}>
        <Link href="/learn" className="ss-small">
          ← Learn
        </Link>
        <div className="ss-lesson-head">
          <div className="ss-stack" style={{ ['--gap' as string]: '12px' }}>
            <span className="ss-small ss-muted">
              {lesson.concept} · {lesson.minutes} min
            </span>
            <h1>{lesson.title}</h1>
            <p className="ss-lede">{lesson.summary}</p>
          </div>
          <div className="ss-prose ss-lesson-body">
            {lesson.body.map((b, k) => (
              <Para key={k} text={b} />
            ))}
          </div>
        </div>
      </div>
      <LessonClient lesson={lesson} signedIn={!!user} />
      <div className="ss-page" style={{ paddingTop: 32 }}>
        <div className="ss-lesson-foot">
          {practice.length > 0 && (
            <div className="ss-stack" style={{ ['--gap' as string]: '6px' }}>
              <div className="ss-section-title">Practice it</div>
              {practice.map((p) => (
                <Link key={p.slug} href={`/problems/${p.slug}`}>
                  {p.title}
                </Link>
              ))}
            </div>
          )}
          {next && (
            <Link href={`/learn/${next.slug}`} className="ss-stack" style={{ ['--gap' as string]: '4px', textAlign: 'right' }}>
              <span className="ss-section-title">Next lesson</span>
              <span>{next.title} →</span>
            </Link>
          )}
        </div>
      </div>
    </main>
  );
}
