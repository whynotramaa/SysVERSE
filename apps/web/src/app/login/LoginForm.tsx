'use client';
import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Button, TextInput, Field, Alert } from '@kitionstage/tessera/ui';
import { MailIcon } from '@kitionstage/tessera/icons/react';

const post = async (url: string, json: unknown) => {
  const r = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(json) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error ?? `Request failed (${r.status})`);
  return j;
};

export function LoginForm({ next }: { next: string }) {
  const router = useRouter();
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [step, setStep] = useState<'email' | 'code'>('email');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [devCode, setDevCode] = useState<string | null>(null);
  const [cooldown, setCooldown] = useState(0);
  const codeRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (cooldown <= 0) return;
    const t = setTimeout(() => setCooldown((c) => c - 1), 1000);
    return () => clearTimeout(t);
  }, [cooldown]);
  useEffect(() => {
    if (step === 'code') codeRef.current?.focus();
  }, [step]);

  const sendCode = async () => {
    setBusy(true);
    setErr(null);
    try {
      const j = await post('/api/auth/code', { email });
      setDevCode(j.devCode ?? null);
      setCode('');
      setStep('code');
      setCooldown(30);
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const verify = async (value: string) => {
    setBusy(true);
    setErr(null);
    try {
      const j = await post('/api/auth/verify', { email, code: value, next });
      router.replace(j.next);
      router.refresh();
    } catch (e) {
      setErr((e as Error).message);
      setBusy(false);
    }
  };

  return (
    <div className="ss-stack" style={{ ['--gap' as string]: '24px' }}>
      <div className="ss-stack" style={{ ['--gap' as string]: '8px' }}>
        <h1 style={{ fontSize: 32 }}>{step === 'email' ? 'Sign in' : 'Check your email'}</h1>
        <p className="ss-muted">
          {step === 'email' ? 'Local runs need no account. Sign in to save designs, get graded and join rooms.' : `We sent a six digit code to ${email}. It works once and expires in 10 minutes.`}
        </p>
      </div>
      {err && <Alert tone="danger" title={err} />}
      {step === 'email' ? (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void sendCode();
          }}
          className="ss-stack"
          style={{ ['--gap' as string]: '16px' }}
        >
          <Field label="Email">
            {({ id }: { id: string }) => <TextInput id={id} type="email" required autoComplete="email" prefix={<MailIcon size={14} />} value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com" data-testid="login-email" />}
          </Field>
          <Button type="submit" variant="primary" loading={busy} data-testid="login-send">
            Email me a code
          </Button>
        </form>
      ) : (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void verify(code);
          }}
          className="ss-stack"
          style={{ ['--gap' as string]: '16px' }}
        >
          <Field label="Code">
            {({ id }: { id: string }) => (
              <TextInput
                id={id}
                ref={codeRef}
                inputMode="numeric"
                autoComplete="one-time-code"
                maxLength={6}
                pattern="\d{6}"
                value={code}
                onChange={(e) => {
                  const v = e.target.value.replace(/\D/g, '').slice(0, 6);
                  setCode(v);
                  if (v.length === 6 && !busy) void verify(v);
                }}
                placeholder="123456"
                className="mono"
                data-testid="login-code"
              />
            )}
          </Field>
          {devCode && (
            <p className="ss-small ss-muted">
              No email service is set up on this server, so here is your code (dev only): <span className="mono" data-testid="dev-code">{devCode}</span>
            </p>
          )}
          <Button type="submit" variant="primary" loading={busy} disabled={code.length !== 6} data-testid="login-verify">
            Sign in
          </Button>
          <div className="ss-row" style={{ justifyContent: 'space-between' }}>
            <Button type="button" variant="ghost" size="sm" onClick={() => { setStep('email'); setErr(null); }}>
              Use a different email
            </Button>
            <Button type="button" variant="ghost" size="sm" disabled={cooldown > 0 || busy} onClick={() => void sendCode()}>
              {cooldown > 0 ? `Resend in ${cooldown}s` : 'Resend code'}
            </Button>
          </div>
        </form>
      )}
    </div>
  );
}
