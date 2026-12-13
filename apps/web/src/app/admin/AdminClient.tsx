'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { Button, Segmented, Tag, Alert, Textarea, TextInput } from '@kitionstage/tessera/ui';

const api = async (url: string, method = 'GET', json?: unknown) => {
  const r = await fetch(url, { method, headers: { 'content-type': 'application/json' }, body: json ? JSON.stringify(json) : undefined });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error ?? `Request failed (${r.status})`);
  return j;
};

type Tab = 'reports' | 'problems' | 'models' | 'users';
interface Person { id: string; name: string; email: string; handle: string; planId: string }
interface Report { id: string; kind: 'design' | 'comment'; targetId: string; reason: string; status: 'open' | 'actioned' | 'dismissed'; createdAt: string; reporter: string | null }
interface Prob { slug: string; version: number; published: boolean; builtIn: boolean; title: string; harness: boolean | null }
interface Model { version: string; active: boolean; note: string; createdAt: string }

export function AdminClient() {
  const [tab, setTab] = useState<Tab>('reports');
  const [reports, setReports] = useState<Report[]>([]);
  const [probs, setProbs] = useState<Prob[]>([]);
  const [models, setModels] = useState<Model[]>([]);
  const [people, setPeople] = useState<Person[]>([]);
  const [q, setQ] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const [editing, setEditing] = useState<{ slug: string; text: string } | null>(null);
  const [saved, setSaved] = useState<string | null>(null);

  // Each load gets a number; a response that arrives after a newer request started is dropped.
  const seq = useRef(0);
  const load = useCallback(() => {
    const n = ++seq.current;
    const url = { reports: '/api/admin/reports', problems: '/api/admin/problems', models: '/api/admin/models', users: `/api/admin/users?q=${encodeURIComponent(q)}` }[tab];
    return api(url).then(
      (d) => {
        if (n !== seq.current) return;
        if (tab === 'reports') setReports(d);
        if (tab === 'problems') setProbs(d);
        if (tab === 'models') setModels(d);
        if (tab === 'users') setPeople(d);
      },
      (e: Error) => n === seq.current && setErr(e.message),
    );
  }, [tab, q]);
  // Search is debounced so typing a handle doesn't fire a request per keystroke.
  useEffect(() => {
    const t = setTimeout(() => void load(), tab === 'users' ? 250 : 0);
    return () => clearTimeout(t);
  }, [load, tab]);
  const act = async (fn: () => Promise<unknown>) => {
    setErr(null);
    try {
      await fn();
      await load();
    } catch (e) {
      setErr((e as Error).message);
    }
  };

  return (
    <main className="ss-page">
      <div className="ss-stack" style={{ ['--gap' as string]: '16px', marginBottom: 40 }}>
        <h1>Admin</h1>
        <Segmented<Tab> label="Section" value={tab} onChange={setTab} segments={[{ value: 'reports', label: 'Reports' }, { value: 'problems', label: 'Problems' }, { value: 'models', label: 'Models' }, { value: 'users', label: 'People' }]} />
      </div>
      {err && <Alert tone="danger" title={err} />}

      {tab === 'reports' && (
        <ul className="ss-list" data-testid="reports">
          {!reports.length && <li className="ss-muted" style={{ padding: 16 }}>No reports.</li>}
          {reports.map((r) => (
            <li key={r.id} className="ss-list-row" style={{ gridTemplateColumns: '1fr auto' }}>
              <div className="ss-stack" style={{ ['--gap' as string]: '4px' }}>
                <h3>{r.reason}</h3>
                <span className="ss-small ss-muted">
                  {r.kind} · by {r.reporter ?? 'deleted user'} · {new Date(r.createdAt).toLocaleDateString()}
                  {r.kind === 'design' && (
                    <>
                      {' · '}
                      <Link href={`/d/${r.targetId}`} target="_blank">open</Link>
                    </>
                  )}
                </span>
              </div>
              {r.status === 'open' ? (
                <div className="ss-row">
                  <Button size="sm" variant="secondary" onClick={() => act(() => api('/api/admin/reports', 'PATCH', { id: r.id, action: 'hide' }))}>Hide it</Button>
                  <Button size="sm" variant="ghost" onClick={() => act(() => api('/api/admin/reports', 'PATCH', { id: r.id, action: 'dismiss' }))}>Dismiss</Button>
                </div>
              ) : (
                <Tag tone="neutral">{r.status}</Tag>
              )}
            </li>
          ))}
        </ul>
      )}

      {tab === 'problems' && (
        <>
          {saved && <Alert tone="success" title={saved} />}
          <ul className="ss-list">
            {probs.map((p) => (
              <li key={`${p.slug}@${p.version}`}>
                <div className="ss-list-row" style={{ gridTemplateColumns: '1fr auto' }}>
                  <div className="ss-stack" style={{ ['--gap' as string]: '4px' }}>
                    <h3>{p.title}</h3>
                    <span className="ss-small ss-muted">
                      {p.slug} · v{p.version}
                      {p.builtIn ? ' · built in' : p.published ? ' · published' : ' · draft'}
                    </span>
                  </div>
                  <div className="ss-row">
                    <Button size="sm" variant="ghost" onClick={() => act(async () => { const j = await api(`/api/admin/problems/${p.slug}`); setSaved(null); setEditing({ slug: p.slug, text: JSON.stringify(j.spec, null, 2) }); })}>
                      Edit
                    </Button>
                    {!p.builtIn && (
                      <Button size="sm" variant={p.published ? 'secondary' : 'primary'} onClick={() => act(() => api('/api/admin/problems', 'PATCH', { slug: p.slug, version: p.version, published: !p.published }))}>
                        {p.published ? 'Unpublish' : 'Publish'}
                      </Button>
                    )}
                  </div>
                </div>
                {editing?.slug === p.slug && (
                  <div className="ss-stack" style={{ ['--gap' as string]: '12px', padding: '0 8px 28px' }}>
                    <p className="ss-small ss-muted">Saving creates a new draft version. It goes live only when you publish it, and grades already given stay pinned to the version that produced them.</p>
                    <Textarea value={editing.text} onChange={(e) => setEditing({ slug: p.slug, text: e.target.value })} rows={24} className="mono" spellCheck={false} data-testid="spec-editor" />
                    <div className="ss-row">
                      <Button
                        size="sm"
                        variant="primary"
                        onClick={() =>
                          act(async () => {
                            let spec: unknown;
                            try {
                              spec = JSON.parse(editing.text);
                            } catch {
                              throw new Error('That is not valid JSON.');
                            }
                            const j = await api(`/api/admin/problems/${p.slug}`, 'POST', { spec });
                            setEditing(null);
                            setSaved(`Saved ${p.slug} as draft v${j.version}. Publish it from the list when you are ready.`);
                          })
                        }
                      >
                        Save as draft
                      </Button>
                      <Button size="sm" variant="ghost" onClick={() => setEditing(null)}>Cancel</Button>
                    </div>
                  </div>
                )}
              </li>
            ))}
          </ul>
        </>
      )}

      {tab === 'models' && (
        <ul className="ss-list">
          {!models.length && <li className="ss-muted" style={{ padding: 16 }}>No model sets stored. The built-in defaults are in use.</li>}
          {models.map((m) => (
            <li key={m.version} className="ss-list-row" style={{ gridTemplateColumns: '1fr auto' }}>
              <div className="ss-stack" style={{ ['--gap' as string]: '4px' }}>
                <h3 className="mono">{m.version}</h3>
                <span className="ss-small ss-muted">{m.note || 'No note'} · {new Date(m.createdAt).toLocaleDateString()}</span>
              </div>
              {m.active ? <Tag tone="success">Active</Tag> : <Button size="sm" variant="secondary" onClick={() => act(() => api('/api/admin/models', 'PATCH', { version: m.version }))}>Make active</Button>}
            </li>
          ))}
        </ul>
      )}

      {tab === 'users' && (
        <>
          <p className="ss-small ss-muted" style={{ marginBottom: 12 }}>Nothing is for sale yet, so Pro is granted here by hand.</p>
          <TextInput aria-label="Search people" placeholder="Search by email or handle" value={q} onChange={(e) => setQ(e.target.value)} data-testid="user-search" />
          <ul className="ss-list" style={{ marginTop: 16 }}>
            {people.map((u) => (
              <li key={u.id} className="ss-list-row" style={{ gridTemplateColumns: '1fr auto' }}>
                <div className="ss-stack" style={{ ['--gap' as string]: '4px' }}>
                  <h3>{u.name}</h3>
                  <span className="ss-small ss-muted">{u.email} · @{u.handle}</span>
                </div>
                <div className="ss-row">
                  <Tag tone={u.planId === 'pro' ? 'info' : 'neutral'}>{u.planId}</Tag>
                  <Button size="sm" variant="secondary" onClick={() => act(() => api('/api/admin/users', 'PATCH', { userId: u.id, planId: u.planId === 'pro' ? 'free' : 'pro' }))}>
                    {u.planId === 'pro' ? 'Make free' : 'Make Pro'}
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        </>
      )}
    </main>
  );
}
