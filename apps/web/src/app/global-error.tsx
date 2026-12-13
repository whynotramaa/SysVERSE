'use client';

export default function GlobalError({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <html lang="en">
      <body style={{ fontFamily: 'system-ui, sans-serif', display: 'grid', placeItems: 'center', minHeight: '100vh', margin: 0 }}>
        <div style={{ maxWidth: 420, padding: 32 }}>
          <h1 style={{ fontSize: 28, margin: '0 0 12px' }}>SysSim hit a fatal error</h1>
          <p style={{ color: '#666', lineHeight: 1.5 }}>Reload to start fresh. Saved designs are not affected.</p>
          <button onClick={reset} style={{ height: 40, padding: '0 18px', borderRadius: 8, border: '1px solid #1d1c1a', background: '#1d1c1a', color: '#fbfaf8', cursor: 'pointer' }}>Reload</button>
        </div>
      </body>
    </html>
  );
}
