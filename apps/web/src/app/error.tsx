'use client';
import { useEffect } from 'react';
import Link from 'next/link';
import { Button } from '@kitionstage/tessera/ui';

export default function Error({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    console.error(error);
  }, [error]);
  return (
    <main className="ss-page ss-state">
      <h1>Something broke on our side</h1>
      <p className="ss-muted">The page hit an error and could not finish loading. Your designs are saved. Trying again usually works.</p>
      {error.digest && <code className="ss-small ss-muted">ref {error.digest}</code>}
      <div className="ss-row">
        <Button variant="primary" onClick={reset}>Try again</Button>
        <Link className="ss-btn" href="/">Go home</Link>
      </div>
    </main>
  );
}
