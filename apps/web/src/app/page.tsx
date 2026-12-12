import Link from 'next/link';
import { getProblems } from '@/lib/server/problems';
import './landing.css';

export const dynamic = 'force-dynamic';

const STEPS = [
  { n: '01', title: 'Draw it', body: 'Drop load balancers, caches, databases, queues and regions on a canvas. Place things in zones so failures mean something.' },
  { n: '02', title: 'Run it', body: 'A deterministic simulator pushes real traffic through your design and shows where it saturates, how latency climbs and what it costs per month.' },
  { n: '03', title: 'Break it', body: 'Kill a zone, flush the cache, fail over the database. Interviewers inject failures live; graded runs include hidden ones.' },
  { n: '04', title: 'Get graded', body: 'Pass rules are explicit: no failed checks, SLOs met, under budget, resilient. Your writeup gets a review against the numbers.' },
];

const FEATURES = [
  ['Same result every time', 'The simulator is seeded, so a run is reproducible. Share a run and everyone sees the same thing.'],
  ['Hidden scenarios', 'Graded submissions face failures you have not seen, run on a server you cannot edit.'],
  ['Live interviews', 'Stages, a timer, failures injected mid-design, voice and video, and a structured scorecard.'],
  ['Competitions', 'Teams build blind on one problem. The host locks, grades everyone and reveals the board.'],
  ['Peer practice', 'Get paired with someone on the same problem. You swap interviewer and candidate at halftime.'],
  ['Real design tools', 'Live cursors, comments, versions, Mermaid import, export and embeds.'],
] as const;

export default async function Home() {
  const problems = await getProblems();
  return (
    <main className="ss-landing">
      <section className="ss-hero">
        <span className="ss-eyebrow">System design, practised properly</span>
        <h1 className="ss-hero-title">Build it. Run it. Watch it break.</h1>
        <p className="ss-hero-lede">
          Interview prep for system design usually means a whiteboard and someone else’s opinion. Here the design runs: real traffic, real failures, real numbers.
        </p>
        <div className="ss-row" style={{ ['--gap' as string]: '12px' }}>
          <Link className="ss-btn ss-btn-primary" href="/problems">Pick a problem</Link>
          <Link className="ss-btn" href="/sandbox">Open the sandbox</Link>
        </div>
      </section>

      <section className="ss-land-section">
        <h2>How it works</h2>
        <ol className="ss-steps">
          {STEPS.map((s) => (
            <li key={s.n}>
              <span className="ss-list-num">{s.n}</span>
              <h3>{s.title}</h3>
              <p className="ss-muted">{s.body}</p>
            </li>
          ))}
        </ol>
      </section>

      <section className="ss-land-section">
        <h2>What you get</h2>
        <dl className="ss-features">
          {FEATURES.map(([t, b]) => (
            <div key={t}>
              <dt>{t}</dt>
              <dd className="ss-muted">{b}</dd>
            </div>
          ))}
        </dl>
      </section>

      <section className="ss-land-section">
        <div className="ss-row" style={{ justifyContent: 'space-between', marginBottom: 8 }}>
          <h2>Problems</h2>
          <Link href="/problems">All problems</Link>
        </div>
        <ul className="ss-list">
          {problems.slice(0, 5).map((p, i) => (
            <li key={p.slug}>
              <Link className="ss-list-row" href={`/problems/${p.slug}`}>
                <span className="ss-list-num">{String(i + 1).padStart(2, '0')}</span>
                <div className="ss-stack" style={{ ['--gap' as string]: '4px' }}>
                  <h3>{p.title}</h3>
                  <span className="ss-small ss-muted">{p.summary}</span>
                </div>
                <span />
              </Link>
            </li>
          ))}
        </ul>
      </section>
    </main>
  );
}
