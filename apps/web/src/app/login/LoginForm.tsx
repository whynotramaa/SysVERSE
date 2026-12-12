'use client';
import { useState } from 'react';
import { Button, TextInput, Field, Alert, Divider } from '@kitionstage/tessera/ui';
import { MailIcon } from '@kitionstage/tessera/icons/react';

export function LoginForm({ next, providers, error }: { next: string; providers: string[]; error: string | null }) {
  const [email, setEmail] = useState('');
  const [state, setState] = useState<'idle' | 'sending' | 'sent'>('idle');
  const [err, setErr] = useState<string | null>(error);
  const [devLink, setDevLink] = useState<string | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setState('sending');
    setErr(null);
    const r = await fetch('/api/auth/magic', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, next }) });
    const j = await r.json();
    if (!r.ok) {
      setErr(j.error);
      setState('idle');
      return;
    }
    setDevLink(j.devLink ?? null);
    setState('sent');
  }

  return (
    <div className="ss-card ss-stack" style={{ padding: 28, ['--gap' as string]: '16px' }}>
      <div className="ss-stack" style={{ ['--gap' as string]: '4px' }}>
        <h1 style={{ fontSize: 22 }}>Sign in to SysSim</h1>
        <p className="ss-muted">Local runs need no account. Sign in to save designs, get graded and join rooms.</p>
      </div>
      {err && <Alert tone="danger" title={err} />}
      {state === 'sent' ? (
        <div className="ss-stack">
          <Alert tone="success" title="Check your email" description={`We sent a sign-in link to ${email}. It works once and expires in 15 minutes.`} />
          {devLink && (
            <p className="ss-small ss-muted">
              No mail server is configured, so here is the link (dev only): <a href={devLink} data-testid="dev-magic-link">sign in</a>
            </p>
          )}
        </div>
      ) : (
        <form onSubmit={submit} className="ss-stack">
          <Field label="Email">
            {({ id }) => <TextInput id={id} type="email" required autoComplete="email" prefix={<MailIcon size={14} />} value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com" />}
          </Field>
          <Button type="submit" variant="primary" loading={state === 'sending'}>
            Email me a sign-in link
          </Button>
        </form>
      )}
      {providers.length > 0 && (
        <>
          <Divider />
          <div className="ss-stack" style={{ ['--gap' as string]: '8px' }}>
            {providers.map((p) => (
              <a key={p} href={`/api/auth/oauth/${p}?next=${encodeURIComponent(next)}`} style={{ textDecoration: 'none' }}>
                <Button variant="secondary" style={{ width: '100%' }}>
                  Continue with {p === 'github' ? 'GitHub' : 'Google'}
                </Button>
              </a>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
