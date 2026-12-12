'use client';
import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { Button, Segmented, Tag, Alert } from '@kitionstage/tessera/ui';

const api = async (url: string, method = 'GET', json?: unknown) => {
  const r = await fetch(url, { method, headers: { 'content-type': 'application/json' }, body: json ? JSON.stringify(json) : undefined });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error ?? `Request failed (${r.status})`);
  return j;
};

type Tab = 'reports' | 'problems' | 'models';
interface Report { id: string; kind: 'design' | 'comment'; targetId: string; reason: string; status: 'open' | 'actioned' | 'dismissed'; createdAt: string; reporter: string | null }
interface Prob { slug: string; version: number; published: boolean; builtIn: boolean; title: string; harness: boolean | null }
interface Model { version: string; active: boolean; note: string; createdAt: string }

export function AdminClient() {
  const [tab, setTab] = useState<Tab>('reports');
  const [reports, setReports] = useState<Report[]>([]);
  const [probs, setProbs] = useState<Prob[]>([]);
  const [models, setModels] = useState<Model[]>([]);
  const [err, setErr] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      if (tab === 'reports') setReports(await api('/api/admin/reports'));
      if (tab === 'problems') setProbs(await api('/api/admin/problems'));
      if (tab === 'models') setModels(await api('/api/admin/models'));
    } catch (e) {
      setErr((e as Error).message);
    }
  }, [tab]);
  useEffect(() => void load(), [load]);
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
        <Segmented<Tab> label="Section" value={tab} onChange={setTab} segments={[{ value: 'reports', label: 'Reports' }, { value: 'problems', label: 'Problems' }, { value: 'models', label: 'Models' }]} />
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
        <ul className="ss-list">
          {probs.map((p) => (
            <li key={`${p.slug}@${p.version}`} className="ss-list-row" style={{ gridTemplateColumns: '1fr auto' }}>
              <div className="ss-stack" style={{ ['--gap' as string]: '4px' }}>
                <h3>{p.title}</h3>
                <span className="ss-small ss-muted">
                  {p.slug} · v{p.version}
                  {p.harness === null ? ' · harness not run' : p.harness ? ' · harness passed' : ' · harness failed'}
                </span>
              </div>
              {p.builtIn ? <Tag tone="neutral">Built in</Tag> : <Button size="sm" variant={p.published ? 'secondary' : 'primary'} onClick={() => act(() => api('/api/admin/problems', 'PATCH', { slug: p.slug, version: p.version, published: !p.published }))}>
                {p.published ? 'Unpublish' : 'Publish'}
              </Button>}
            </li>
          ))}
        </ul>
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
    </main>
  );
}
