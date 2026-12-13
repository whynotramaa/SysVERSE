'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Button, Select, TextInput, Alert, Segmented, Field, Tag } from '@kitionstage/tessera/ui';
import { PlusIcon, UsersIcon, SearchIcon } from '@kitionstage/tessera/icons/react';
import './rooms.css';

type Type = 'interview' | 'competition' | 'collab';
interface Mine {
  id: string;
  type: Type;
  title: string;
  problemSlug: string | null;
  role: string;
  team: string | null;
  createdAt: string;
  endedAt: string | null;
}

const api = async (url: string, init?: { method?: string; json?: unknown }) => {
  const r = await fetch(url, { method: init?.method, headers: { 'content-type': 'application/json' }, body: init?.json !== undefined ? JSON.stringify(init.json) : undefined });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error ?? `Request failed (${r.status})`);
  return j;
};

const TYPE_LABEL: Record<Type, string> = { interview: 'Interview', competition: 'Competition', collab: 'Collaboration' };
const TYPE_HELP: Record<Type, string> = {
  interview: 'You interview, one person is the candidate, others observe. Stages, timer, failures you inject and a scorecard.',
  competition: 'Teams race on the same problem, blind to each other. You lock, grade and reveal.',
  collab: 'A shared design for a study group or a team. Everyone edits.',
};

export function RoomsClient({ problems }: { problems: { slug: string; title: string }[] }) {
  const router = useRouter();
  const [mine, setMine] = useState<Mine[]>([]);
  const [type, setType] = useState<Type>('interview');
  const [title, setTitle] = useState('');
  const [slug, setSlug] = useState('');
  const [level, setLevel] = useState('1');
  const [priv, setPriv] = useState(false);
  const [code, setCode] = useState('');
  const [team, setTeam] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [waiting, setWaiting] = useState(false);
  const poll = useRef<ReturnType<typeof setInterval> | null>(null);

  const load = useCallback(() => api('/api/rooms').then(setMine).catch(() => {}), []);
  useEffect(() => {
    void load();
    // Someone may have matched us before this page loaded.
    api('/api/match').then((j) => (j.status === 'waiting' ? setWaiting(true) : j.status === 'matched' ? router.push(`/rooms/${j.roomId}`) : null)).catch(() => {});
    return () => {
      if (poll.current) clearInterval(poll.current);
    };
  }, [load, router]);

  useEffect(() => {
    if (!waiting) return;
    poll.current = setInterval(async () => {
      const j = await api('/api/match').catch(() => null);
      if (j?.status === 'matched') router.push(`/rooms/${j.roomId}`);
      if (j?.status === 'idle') setWaiting(false);
    }, 2500);
    return () => {
      if (poll.current) clearInterval(poll.current);
    };
  }, [waiting, router]);

  const run = async (key: string, fn: () => Promise<void>) => {
    setBusy(key);
    setErr(null);
    try {
      await fn();
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  const create = () =>
    run('create', async () => {
      const j = await api('/api/rooms', { method: 'POST', json: { type, title: title.trim() || `${TYPE_LABEL[type]} room`, problemSlug: slug || null, level: Number(level), isPrivate: type === 'interview' ? true : priv } });
      router.push(`/rooms/${j.id}`);
    });
  const join = () =>
    run('join', async () => {
      const j = await api('/api/rooms/join', { method: 'POST', json: { code, team: team.trim() || null } });
      router.push(`/rooms/${j.id}`);
    });
  const find = () =>
    run('find', async () => {
      const j = await api('/api/match', { method: 'POST', json: { problemSlug: slug || null } });
      if (j.status === 'matched') router.push(`/rooms/${j.roomId}`);
      else setWaiting(true);
    });
  const cancel = async () => {
    await api('/api/match', { method: 'DELETE' }).catch(() => {});
    setWaiting(false);
  };

  return (
    <main className="ss-page">
      <div className="ss-stack" style={{ ['--gap' as string]: '10px', marginBottom: 48 }}>
        <h1>Rooms</h1>
        <p className="ss-lede">Practise with other people. Run an interview with live failure injection, host a competition, or pair up with a stranger who wants the same problem.</p>
      </div>
      {err && <Alert tone="danger" title={err} />}

      <div className="ss-rooms-grid">
        <section className="ss-rooms-col">
          <h2>Start a room</h2>
          <Segmented<Type> label="Room type" value={type} onChange={setType} segments={(['interview', 'competition', 'collab'] as const).map((t) => ({ value: t, label: TYPE_LABEL[t] }))} testId="room-type" />
          <p className="ss-small ss-muted">{TYPE_HELP[type]}</p>
          <Field label="Title">{({ id }: { id: string }) => <TextInput id={id} value={title} onChange={(e) => setTitle(e.target.value)} placeholder={`${TYPE_LABEL[type]} room`} data-testid="room-title" />}</Field>
          <Field label={type === 'competition' ? 'Problem' : 'Problem (optional)'}>
            {({ id }: { id: string }) => (
              <Select id={id} value={slug} onChange={(e) => setSlug(e.target.value)} data-testid="room-problem">
                <option value="">{type === 'competition' ? 'Choose a problem' : 'Free build'}</option>
                {problems.map((p) => (
                  <option key={p.slug} value={p.slug}>
                    {p.title}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          {slug && (
            <Field label="Level">
              {({ id }: { id: string }) => (
                <Select id={id} value={level} onChange={(e) => setLevel(e.target.value)}>
                  {[1, 2, 3].map((l) => (
                    <option key={l} value={l}>
                      Level {l}
                    </option>
                  ))}
                </Select>
              )}
            </Field>
          )}
          {type !== 'interview' && (
            <Field label="Visibility">
              {({ id }: { id: string }) => (
                <Select id={id} value={priv ? 'private' : 'open'} onChange={(e) => setPriv(e.target.value === 'private')} data-testid="room-visibility">
                  <option value="open">Open: anyone with the code can join</option>
                  <option value="private">Private: hidden from listings (Pro, not on sale yet)</option>
                </Select>
              )}
            </Field>
          )}
          <div>
            <Button variant="primary" onClick={create} loading={busy === 'create'} disabled={type === 'competition' && !slug} data-testid="create-room">
              <PlusIcon size={14} /> Create room
            </Button>
          </div>
        </section>

        <div className="ss-rooms-col ss-rooms-right">
          <section className="ss-rooms-col">
            <h2>Join with a code</h2>
            <Field label="Code">{({ id }: { id: string }) => <TextInput id={id} value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} placeholder="ABCD2345" maxLength={16} className="mono" data-testid="join-code" />}</Field>
            <Field label="Team name (competitions)">{({ id }: { id: string }) => <TextInput id={id} value={team} onChange={(e) => setTeam(e.target.value)} placeholder="Optional" />}</Field>
            <div>
              <Button variant="secondary" onClick={join} loading={busy === 'join'} disabled={code.trim().length < 4} data-testid="join-room">
                <UsersIcon size={14} /> Join
              </Button>
            </div>
          </section>

          <section className="ss-rooms-col">
            <h2>Find a peer</h2>
            <p className="ss-small ss-muted">Pairs you with whoever has waited longest. One of you interviews first, and you swap at halftime. Uses the problem chosen on the left, or any.</p>
            {waiting ? (
              <div className="ss-row">
                <span className="ss-small" data-testid="waiting">Looking for a partner…</span>
                <Button size="sm" variant="ghost" onClick={cancel}>
                  Cancel
                </Button>
              </div>
            ) : (
              <div>
                <Button variant="secondary" onClick={find} loading={busy === 'find'} data-testid="find-peer">
                  <SearchIcon size={14} /> Find a peer
                </Button>
              </div>
            )}
          </section>
        </div>
      </div>

      <section style={{ marginTop: 64 }}>
        <h2 style={{ marginBottom: 16 }}>Your rooms</h2>
        {!mine.length ? (
          <p className="ss-muted">Nothing yet.</p>
        ) : (
          <ol className="ss-list" data-testid="my-rooms">
            {mine.map((r, i) => (
              <li key={r.id}>
                <Link className="ss-list-row" href={`/rooms/${r.id}`}>
                  <span className="ss-list-num">{String(i + 1).padStart(2, '0')}</span>
                  <div className="ss-stack" style={{ ['--gap' as string]: '4px' }}>
                    <h3>{r.title}</h3>
                    <span className="ss-small ss-muted">
                      {TYPE_LABEL[r.type]} · {r.role}
                      {r.team ? ` · ${r.team}` : ''} · {new Date(r.createdAt).toLocaleDateString()}
                    </span>
                  </div>
                  <div className="ss-list-meta">{r.endedAt ? <Tag tone="neutral">Ended</Tag> : <Tag tone="success">Open</Tag>}</div>
                </Link>
              </li>
            ))}
          </ol>
        )}
      </section>
    </main>
  );
}
