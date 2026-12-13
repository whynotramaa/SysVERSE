import Link from 'next/link';

export default function NotFound() {
  return (
    <main className="ss-page ss-state">
      <p className="ss-eyebrow">404</p>
      <h1>That page does not exist</h1>
      <p className="ss-muted">It may have moved, or the design is private to someone else.</p>
      <div className="ss-row">
        <Link className="ss-btn ss-btn-primary" href="/problems">Browse problems</Link>
        <Link className="ss-btn" href="/">Home</Link>
      </div>
    </main>
  );
}
