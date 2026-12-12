'use client';
import { useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import * as Y from 'yjs';
import { emptyDesign } from '@syssim/schema';
import { designFromDoc, writeupFromDoc, initDoc } from '@syssim/ydoc';
import { Button, Alert, Tag } from '@kitionstage/tessera/ui';
import { PlayIcon, PauseIcon } from '@kitionstage/tessera/icons/react';
import { Editor } from '@/components/editor/Editor';
import { clock } from '@/lib/client/room';
import '../room.css';
import type { ClientProblem } from '@/lib/types';

interface Op { seq: number; doc: string; kind: 'yjs' | 'event'; at: number; update: string | null; event: { type?: string; stage?: string; event?: { type?: string } } | null; userId: string | null }

const unb64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

const describe = (e: Op['event']) => {
  if (!e?.type) return null;
  if (e.type === 'room:stage') return `Stage: ${e.stage?.replace('_', ' ')}`;
  if (e.type === 'chaos:inject') return `Failure injected: ${e.event?.type?.replace(/_/g, ' ') ?? ''}`;
  if (e.type === 'chaos:clear') return 'Failures cleared';
  if (e.type === 'room:start') return 'Timer started';
  if (e.type === 'room:swap') return 'Roles swapped';
  if (e.type === 'competition:lock') return 'Round locked';
  if (e.type === 'sim:run') return 'Ran a simulation';
  return null;
};

export function ReplayClient({ id, title, problem, level }: { id: string; title: string; problem: ClientProblem | null; level: number }) {
  const [ops, setOps] = useState<Op[] | null>(null);
  const [startedAt, setStartedAt] = useState<number | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [step, setStep] = useState(0);
  const [shown, setShown] = useState(0);
  const [playing, setPlaying] = useState(false);

  useEffect(() => {
    fetch(`/api/rooms/${id}/replay`)
      .then(async (r) => {
        const j = await r.json();
        if (!r.ok) throw new Error(j.error ?? 'Could not load the replay');
        setOps(j.ops);
        setStartedAt(j.startedAt ? new Date(j.startedAt).getTime() : (j.ops[0]?.at ?? 0));
      })
      .catch((e) => setErr(e.message));
  }, [id]);

  const updates = useMemo(() => (ops ?? []).filter((o) => o.kind === 'yjs' && o.update), [ops]);
  const events = useMemo(() => (ops ?? []).filter((o) => o.kind === 'event').map((o) => ({ at: o.at, text: describe(o.event) })).filter((e) => e.text), [ops]);
  const t0 = startedAt ?? updates[0]?.at ?? 0;
  const tEnd = Math.max(updates.at(-1)?.at ?? t0, events.at(-1)?.at ?? t0);

  // Rebuild the design after the first `step` updates. Forward steps are cheap; going back replays from zero.
  const built = useRef<{ doc: Y.Doc; n: number } | null>(null);
  const snapshot = useMemo(() => {
    if (!updates.length) return { design: emptyDesign(), writeup: null };
    if (!built.current || step < built.current.n) {
      const doc = new Y.Doc();
      built.current = { doc, n: 0 };
    }
    const b = built.current;
    for (; b.n < step; b.n++) Y.applyUpdate(b.doc, unb64(updates[b.n].update!), 'replay');
    initDoc(b.doc);
    return { design: designFromDoc(b.doc), writeup: writeupFromDoc(b.doc) };
  }, [updates, step]);

  // The editor remounts per frame, so let the slider settle before showing it.
  useEffect(() => {
    const t = setTimeout(() => setShown(step), 150);
    return () => clearTimeout(t);
  }, [step]);

  useEffect(() => {
    if (!playing) return;
    const t = setInterval(() => setStep((s) => (s >= updates.length ? (setPlaying(false), s) : s + Math.max(1, Math.ceil(updates.length / 120)))), 250);
    return () => clearInterval(t);
  }, [playing, updates.length]);

  if (err) return <main className="ss-page"><Alert tone="warning" title={err} /></main>;
  if (!ops) return <main className="ss-page ss-muted">Loading the replay…</main>;
  if (!updates.length) return <main className="ss-page"><h1>{title}</h1><p className="ss-lede" style={{ marginTop: 12 }}>Nothing was recorded in this room.</p><Link href={`/rooms/${id}`}>Back to the room</Link></main>;

  const at = step > 0 ? updates[Math.min(step, updates.length) - 1].at : t0;
  const past = events.filter((e) => e.at <= at);
  return (
    <div className="ss-replay">
      <Editor
        key={shown}
        mode={{ kind: 'static', design: snapshot.design, writeup: snapshot.writeup }}
        problem={problem}
        level={level}
        readOnly
        compact
        title={<span className="ss-row" style={{ ['--gap' as string]: '10px' }}><span>{title}</span><Tag tone="neutral">Replay</Tag></span>}
        headerActions={() => <Link className="ss-small" href={`/rooms/${id}`}>Back to the room</Link>}
        tabs={[
          {
            key: 'timeline',
            label: 'Timeline',
            render: () => (
              <div className="ss-room-panel">
                <section className="ss-aside-section">
                  <h3>Events so far</h3>
                  {!past.length ? <p className="ss-small ss-muted">Nothing yet.</p> : (
                    <ul className="ss-chaos-list">
                      {past.map((e, i) => (
                        <li key={i}>
                          <span>{e.text}</span>
                          <span className="ss-small ss-muted mono">{clock(e.at - t0)}</span>
                        </li>
                      ))}
                    </ul>
                  )}
                </section>
              </div>
            ),
          },
        ]}
        defaultTab="timeline"
      />
      <div className="ss-replay-bar">
        <Button size="sm" variant="secondary" onClick={() => (step >= updates.length ? (setStep(0), setPlaying(true)) : setPlaying(!playing))} data-testid="replay-play">
          {playing ? <PauseIcon size={14} /> : <PlayIcon size={14} />} {playing ? 'Pause' : step >= updates.length ? 'Replay' : 'Play'}
        </Button>
        <input type="range" min={0} max={updates.length} value={step} onChange={(e) => { setPlaying(false); setStep(Number(e.target.value)); }} aria-label="Position in the session" className="ss-replay-range" data-testid="replay-range" />
        <span className="ss-small mono">{clock(at - t0)} / {clock(tEnd - t0)}</span>
      </div>
    </div>
  );
}
