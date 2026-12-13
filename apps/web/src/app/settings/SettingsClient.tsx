'use client';
import { useEffect, useState } from 'react';
import { Button, TextInput, Textarea, Select, Field, Alert, useConfirm, toast } from '@kitionstage/tessera/ui';
import { useAction } from '@/lib/client/action';
import { UserAvatar } from '@/components/UserAvatar';

const api = async (url: string, method: string, json?: unknown) => {
  const r = await fetch(url, { method, headers: { 'content-type': 'application/json' }, body: json ? JSON.stringify(json) : undefined });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error ?? `Request failed (${r.status})`);
  return j;
};

const PROVIDER = { anthropic: 'Anthropic', gemini: 'Google Gemini', openai: 'OpenAI' } as const;
type P = keyof typeof PROVIDER;

export function SettingsClient({ user, plan, limits }: { user: { id: string; name: string; handle: string; email: string; bio: string }; plan: string; limits: Record<string, unknown> }) {
  const [name, setName] = useState(user.name);
  const [handle, setHandle] = useState(user.handle);
  const [bio, setBio] = useState(user.bio);
  const [msg, setMsg] = useState<{ tone: 'success' | 'danger'; text: string } | null>(null);
  const [keys, setKeys] = useState<{ provider: P; last4: string }[]>([]);
  const [provider, setProvider] = useState<P>('anthropic');
  const [key, setKey] = useState('');
  const [kmsg, setKmsg] = useState<{ tone: 'success' | 'danger'; text: string } | null>(null);

  const loadKeys = () => api('/api/keys', 'GET').then(setKeys).catch(() => {});
  useEffect(() => void loadKeys(), []);

  const confirm = useConfirm();
  const removeKey = async (p: P) => {
    if (!(await confirm({ title: `Remove your ${PROVIDER[p]} key?`, message: 'Writeup reviews fall back to the free model until you add another.', confirmLabel: 'Remove', variant: 'danger' }))) return;
    try {
      await api('/api/keys', 'DELETE', { provider: p });
      toast.success('Key removed');
      await loadKeys();
    } catch (e) {
      toast.error((e as Error).message);
    }
  };
  const profile = useAction();
  const keyAct = useAction();
  const saveProfile = () => profile.run(() => api('/api/me', 'PATCH', { name, handle, bio }), { success: 'Profile saved' }).then(() => setMsg(null));
  const saveKey = () =>
    keyAct.run(async () => {
      await api('/api/keys', 'PUT', { provider, key });
      setKey('');
      setKmsg({ tone: 'success', text: 'Key saved. It is encrypted and only the last four characters are shown.' });
      await loadKeys();
    }, { success: 'Key saved' });

  return (
    <main className="ss-page ss-page-narrow">
      <div className="ss-stack" style={{ ['--gap' as string]: '10px', marginBottom: 48 }}>
        <UserAvatar userId={user.id} name={user.name} size={72} />
        <h1>Settings</h1>
        <p className="ss-lede">{user.email}</p>
      </div>

      <section className="ss-stack" style={{ ['--gap' as string]: '16px', marginBottom: 64 }}>
        <h2>Profile</h2>
        <Field label="Name">{({ id }: { id: string }) => <TextInput id={id} value={name} onChange={(e) => setName(e.target.value)} />}</Field>
        <Field label="Handle">{({ id }: { id: string }) => <TextInput id={id} value={handle} onChange={(e) => setHandle(e.target.value)} />}</Field>
        <Field label="Bio">{({ id }: { id: string }) => <Textarea id={id} value={bio} onChange={(e) => setBio(e.target.value)} autoSize={{ minRows: 3, maxRows: 8 }} maxLength={400} />}</Field>
        <div>
          <Button variant="primary" onClick={saveProfile} {...profile.props}>{profile.state === 'success' ? 'Saved' : 'Save profile'}</Button>
        </div>
        {msg && <Alert tone={msg.tone} title={msg.text} />}
      </section>

      <section className="ss-stack" style={{ ['--gap' as string]: '16px', marginBottom: 64 }}>
        <h2>Your own model key</h2>
        <p className="ss-muted">Writeup reviews use your key when you add one, with no daily cap. Keys are encrypted at rest and bound to your account.</p>
        {keys.length > 0 && (
          <ul className="ss-list">
            {keys.map((k) => (
              <li key={k.provider} className="ss-list-row" style={{ gridTemplateColumns: '1fr auto' }}>
                <span>
                  {PROVIDER[k.provider]} <span className="mono ss-muted">…{k.last4}</span>
                </span>
                <Button size="sm" variant="ghost" onClick={() => removeKey(k.provider)}>
                  Remove
                </Button>
              </li>
            ))}
          </ul>
        )}
        <Field label="Provider">
          {({ id }: { id: string }) => (
            <Select id={id} value={provider} onChange={(e) => setProvider(e.target.value as P)}>
              {(Object.keys(PROVIDER) as P[]).map((p) => (
                <option key={p} value={p}>
                  {PROVIDER[p]}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <Field label="API key">{({ id }: { id: string }) => <TextInput id={id} type="password" autoComplete="off" value={key} onChange={(e) => setKey(e.target.value)} />}</Field>
        <div>
          <Button variant="secondary" onClick={saveKey} disabled={key.trim().length < 12} {...keyAct.props}>{keyAct.state === 'success' ? 'Saved' : 'Save key'}</Button>
        </div>
        {kmsg && <Alert tone={kmsg.tone} title={kmsg.text} />}
      </section>

      <section className="ss-stack" style={{ ['--gap' as string]: '12px' }}>
        <h2>Plan: {plan}</h2>
        <dl className="ss-dl" style={{ gridTemplateColumns: '1fr' }}>
          {Object.entries(limits).map(([k, v]) => (
            <div key={k}>
              <dt>{k.replace(/([A-Z])/g, ' $1').toLowerCase()}</dt>
              <dd>{typeof v === 'boolean' ? (v ? 'yes' : 'no') : String(v)}</dd>
            </div>
          ))}
        </dl>
      </section>
    </main>
  );
}
