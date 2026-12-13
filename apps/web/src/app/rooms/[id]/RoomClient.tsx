'use client';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { INTERVIEW_STAGES, Scenario as ScenarioSchema, type ChaosEvent, type RoomRole, type StageId } from '@syssim/schema';
import { designHashOf } from '@syssim/engine';
import { UserAvatar } from '@/components/UserAvatar';
import { Button, Select, Alert, Tag, Segmented, Textarea, Field, useConfirm, toast } from '@kitionstage/tessera/ui';
import { PlayIcon, PauseIcon, CopyIcon, ZapIcon, TrashIcon, ArrowLeftRightIcon, LockIcon, EyeIcon, ClipboardCheckIcon, ExternalLinkIcon } from '@kitionstage/tessera/icons/react';
import { Editor, type EditorCtx } from '@/components/editor/Editor';
import { CallPanel } from '@/components/rooms/CallPanel';
import { useRoom, useNow, clock, type RoomLive } from '@/lib/client/room';
import { SCORECARD_DIMENSIONS, DIMENSION_LABEL } from '@/lib/rooms-shared';
import type { ClientProblem } from '@/lib/types';
import './room.css';

type RoomType = 'interview' | 'competition' | 'collab';

interface Props {
  id: string;
  type: RoomType;
  title: string;
  hostId: string;
  ended: boolean;
  problem: ClientProblem | null;
  level: number;
  me: { id: string; name: string };
  livekit: boolean;
}

interface Info {
  inviteCode: string | null;
  me: { role: RoomRole; team: string | null; designId: string | null };
  members: { userId: string; role: RoomRole; team: string | null; designId: string | null; name: string; handle: string | null }[];
  board: { team: string | null; totalScore: number | null; passed: boolean | null; status: string; designId: string | null; costUsdMonth: number | null; submissionId: string }[];
  endedAt: string | null;
}

const api = async (url: string, init?: RequestInit & { json?: unknown }) => {
  const r = await fetch(url, { ...init, headers: { 'content-type': 'application/json' }, body: init?.json !== undefined ? JSON.stringify(init.json) : init?.body });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error ?? `Request failed (${r.status})`);
  return j;
};

const ROLE_LABEL: Record<RoomRole, string> = { interviewer: 'Interviewer', candidate: 'Candidate', member: 'Member', host: 'Host', observer: 'Observer' };
const isRunner = (r?: RoomRole | null) => r === 'interviewer' || r === 'host';

export function RoomClient(p: Props) {
  const router = useRouter();
  const live = useRoom(p.id);
  const [info, setInfo] = useState<Info | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const load = useCallback(() => api(`/api/rooms/${p.id}`).then(setInfo).catch((e) => setErr(e.message)), [p.id]);
  useEffect(() => {
    void load();
  }, [load, live.state?.competition.locked, live.state?.competition.revealed]);
  // A swap changes who may see hidden scenarios, which the server decides: reload the page data.
  const swapsSeen = useRef(0);
  useEffect(() => {
    if (live.swaps > swapsSeen.current) {
      swapsSeen.current = live.swaps;
      router.refresh();
      void load();
    }
  }, [live.swaps, router, load]);

  const role = live.you?.role ?? info?.me.role ?? null;
  const designId = info?.me.designId ?? null;

  if (err && !info) return <main className="ss-page"><Alert tone="danger" title={err} /></main>;
  if (!info) return <main className="ss-page ss-muted">Joining the room…</main>;
  if (!designId) return <HostConsole {...p} info={info} live={live} reload={load} />;
  return <RoomEditor {...p} info={info} live={live} role={role} designId={designId} />;
}

/* ------------------------------------------------------------------ */
/*  The room with a shared design: interviews, collab, a team's view   */
/* ------------------------------------------------------------------ */

function RoomEditor(p: Props & { info: Info; live: RoomLive; role: RoomRole | null; designId: string }) {
  const { live, info } = p;
  const runner = isRunner(p.role);
  const state = live.state;
  const locked = p.type === 'competition' && !!state?.competition.locked;

  const scenarios = useMemo(() => {
    if (!p.problem) return undefined;
    const lv = p.problem.levels.find((l) => l.level === p.level) ?? p.problem.levels[0];
    const parse = (s: unknown, hidden: boolean) => ({ scenario: ScenarioSchema.parse({ ...(s as object), baseRps: (s as { baseRps?: number }).baseRps ?? lv.baseRps }), hidden });
    return [...p.problem.scenarios.map((s) => parse(s, false)), ...((p.problem as { hiddenScenarios?: unknown[] }).hiddenScenarios ?? []).map((s) => parse(s, true))];
  }, [p.problem, p.level]);

  const extraChaos = useMemo<ChaosEvent[]>(() => (state?.activeChaos ?? []).map(({ id: _id, injectedAt: _at, ...e }) => e as ChaosEvent), [state?.activeChaos]);

  // Runs are shared as inputs: everyone re-simulates the same design and scenario locally.
  const designRef = useRef<EditorCtx['design'] | null>(null);
  // Someone else's run replays here; each shared run has its own id, so it fires once.
  const lastRun = live.lastRun;
  const myId = live.you?.userId;
  const runRequest = useMemo(() => (lastRun && lastRun.by !== myId ? { scenarioId: lastRun.scenarioId, n: lastRun.runId } : null), [lastRun, myId]);
  const onRunResult = useCallback(
    (scenarioId: string, _r: unknown, meta: { requested: boolean }) => {
      if (meta.requested) return;
      if (p.role === 'observer' || !designRef.current) return;
      live.send({ type: 'sim:run', scenarioId, seed: 1, designHash: designHashOf(designRef.current) });
    },
    [live, p.role],
  );
  const runBy = live.lastRun && live.lastRun.by !== live.you?.userId ? live.members.find((m) => m.userId === live.lastRun!.by)?.name : null;

  return (
    <Editor
      mode={{ kind: 'live', designId: p.designId, roomId: p.id }}
      problem={p.problem}
      level={p.level}
      scenarios={scenarios}
      extraChaos={extraChaos}
      readOnly={p.role === 'observer' || locked || p.ended}
      onRunResult={onRunResult}
      runRequest={runRequest}
      runActions={runBy ? <span className="ss-small ss-muted">Shared run from {runBy}</span> : null}
      defaultTab="room"
      title={
        <span className="ss-row" style={{ ['--gap' as string]: '10px' }}>
          <span>{p.title}</span>
          {p.role && <Tag tone={runner ? 'info' : 'neutral'}>{ROLE_LABEL[p.role]}{info.me.team ? ` · ${info.me.team}` : ''}</Tag>}
          {locked && <Tag tone="warning">Locked</Tag>}
          {p.ended && <Tag tone="neutral">Ended</Tag>}
        </span>
      }
      headerActions={(ctx) => {
        designRef.current = ctx.design;
        return <RoomHeader {...p} runner={runner} />;
      }}
      tabs={[
        { key: 'room', label: 'Room', render: (ctx) => <RoomPanel {...p} runner={runner} ctx={ctx} /> },
        ...(p.type === 'interview' && p.role !== 'observer' ? [{ key: 'scorecard', label: 'Scorecard', render: () => <Scorecard roomId={p.id} me={p.me} info={info} live={live} hostId={p.hostId} ended={p.ended} /> }] : []),
        ...(p.type === 'competition' ? [{ key: 'board', label: 'Board', render: () => <Board info={info} revealed={!!state?.competition.revealed} /> }] : []),
      ]}
    />
  );
}

function RoomHeader(p: Props & { info: Info; live: RoomLive; runner: boolean }) {
  const [copied, setCopied] = useState(false);
  return (
    <>
      {p.live.error && <span className="ss-small ss-bad" role="alert">{p.live.error}</span>}
      <Countdown live={p.live} />
      {p.type === 'interview' && <Link className="ss-small" href={`/rooms/${p.id}/replay`}>Replay</Link>}
      {p.info.inviteCode && (
        <Button
          size="sm"
          variant="ghost"
          onClick={async () => {
            await navigator.clipboard.writeText(p.info.inviteCode!);
            setCopied(true);
            setTimeout(() => setCopied(false), 1500);
          }}
          data-testid="invite-code"
        >
          <CopyIcon size={14} /> <span className="mono">{copied ? 'Copied' : p.info.inviteCode}</span>
        </Button>
      )}
    </>
  );
}

function Countdown({ live }: { live: RoomLive }) {
  const now = useNow(live.skew);
  const s = live.state;
  // The server pauses by pushing endsAt out on resume; freeze the display while paused.
  const [frozen, setFrozen] = useState<number | null>(null);
  if (s?.endsAt && s.paused && frozen === null) setFrozen(s.endsAt - now);
  if (!s?.paused && frozen !== null) setFrozen(null);
  if (!s?.endsAt) return null;
  const left = s.paused ? (frozen ?? s.endsAt - now) : s.endsAt - now;
  return (
    <span className={`ss-countdown${left < 5 * 60_000 ? ' is-low' : ''}${s.paused ? ' is-paused' : ''}`} data-testid="countdown" aria-live="off">
      {s.paused ? 'Paused · ' : ''}
      {clock(left)}
    </span>
  );
}

/* ------------------------------------------------------------------ */

function RoomPanel(p: Props & { info: Info; live: RoomLive; role: RoomRole | null; runner: boolean; ctx: EditorCtx }) {
  const { live } = p;
  const s = live.state;
  const [minutes, setMinutes] = useState(p.type === 'competition' ? 60 : 45);
  const now = useNow(live.skew);
  const peer = p.type === 'interview' && live.members.filter((m) => m.role === 'interviewer' || m.role === 'candidate').length === 2 && !live.members.some((m) => m.role === 'observer');

  return (
    <div className="ss-room-panel" data-testid="room-panel">
      <section className="ss-aside-section">
        <div className="ss-room-status">
          <span className={`ss-dot is-${live.status}`} aria-hidden />
          <span className="ss-small ss-muted">{live.status === 'online' ? 'Connected' : live.status === 'connecting' ? 'Connecting…' : 'Reconnecting…'}</span>
        </div>
        {p.runner && !p.ended && (
          <div className="ss-row" style={{ ['--gap' as string]: '8px' }}>
            {!s?.endsAt ? (
              <>
                <Select aria-label="Length" value={String(minutes)} onChange={(e) => setMinutes(Number(e.target.value))} size="sm">
                  {[30, 45, 60, 90, 120].map((m) => (
                    <option key={m} value={m}>
                      {m} minutes
                    </option>
                  ))}
                </Select>
                <Button size="sm" variant="primary" onClick={() => live.send({ type: 'room:start', durationMin: minutes })} data-testid="start-timer">
                  <PlayIcon size={14} /> Start
                </Button>
              </>
            ) : (
              <Button size="sm" variant="secondary" onClick={() => live.send({ type: 'room:pause', paused: !s.paused })} data-testid="pause-timer">
                {s.paused ? <PlayIcon size={14} /> : <PauseIcon size={14} />} {s.paused ? 'Resume' : 'Pause'}
              </Button>
            )}
          </div>
        )}
        {peer && s?.endsAt && !s.swapped && (
          <p className="ss-small ss-muted">
            Peer practice: you swap roles at halftime{s.swapAt ? ` (in ${clock(s.swapAt - now)})` : ''}.{' '}
            <button className="ss-linkbtn" onClick={() => live.send({ type: 'room:swap' })}>
              <ArrowLeftRightIcon size={12} /> Swap now
            </button>
          </p>
        )}
      </section>

      {p.type === 'interview' && s && <Stages stage={s.stage} stageStartedAt={s.stageStartedAt} now={now} canSet={p.runner && !p.ended} onSet={(stage) => live.send({ type: 'room:stage', stage })} />}

      {p.runner && p.type !== 'collab' && <Chaos live={live} ctx={p.ctx} />}
      {!p.runner && !!s?.activeChaos.length && (
        <section className="ss-aside-section">
          <h3>Failures in play</h3>
          <p className="ss-small ss-muted">Your interviewer has injected these. Every run includes them.</p>
          <ul className="ss-chaos-list">
            {s.activeChaos.map((c) => (
              <li key={c.id}>{chaosLabel(c)}</li>
            ))}
          </ul>
        </section>
      )}

      {p.type === 'competition' && <CompetitionNote live={live} />}

      <section className="ss-aside-section">
        <h3>People</h3>
        <ul className="ss-people">
          {(live.members.length ? live.members : p.info.members.map((m) => ({ ...m, online: false }))).map((m) => (
            <li key={m.userId}>
              <UserAvatar userId={m.userId} name={m.name} size={24} />
              <span className="ss-people-name">
                {m.name}
                {m.userId === p.me.id ? ' (you)' : ''}
              </span>
              <span className="ss-small ss-muted">{ROLE_LABEL[m.role]}{m.team ? ` · ${m.team}` : ''}</span>
              <span className={`ss-dot is-${m.online ? 'online' : 'away'}`} aria-label={m.online ? 'online' : 'away'} />
            </li>
          ))}
        </ul>
      </section>

      {p.type !== 'competition' && (
        <section className="ss-aside-section">
          <h3>Call</h3>
          {p.livekit ? <CallPanel roomId={p.id} /> : <p className="ss-small ss-muted">Voice and video are off on this server. Use any call app alongside; everything else here is live.</p>}
        </section>
      )}
    </div>
  );
}

function Stages({ stage, stageStartedAt, now, canSet, onSet }: { stage: StageId; stageStartedAt: number | null; now: number; canSet: boolean; onSet: (s: StageId) => void }) {
  const idx = INTERVIEW_STAGES.findIndex((x) => x.id === stage);
  return (
    <section className="ss-aside-section">
      <h3>Stage</h3>
      <ol className="ss-stages" data-testid="stages">
        {INTERVIEW_STAGES.map((st, i) => {
          const cur = i === idx;
          const over = cur && stageStartedAt ? now - stageStartedAt > st.minutes * 60_000 : false;
          return (
            <li key={st.id} className={`${cur ? 'is-current' : ''}${i < idx ? ' is-done' : ''}`}>
              <button disabled={!canSet} onClick={() => onSet(st.id)} aria-current={cur ? 'step' : undefined}>
                <span className="ss-stage-n">{i + 1}</span>
                <span className="ss-stage-label">{st.label}</span>
                <span className={`ss-small ${over ? 'ss-warn' : 'ss-muted'}`}>{cur && stageStartedAt ? `${clock(now - stageStartedAt)} / ${st.minutes}:00` : `${st.minutes} min`}</span>
              </button>
            </li>
          );
        })}
      </ol>
    </section>
  );
}

/* ------------------------------------------------------------------ */
/*  Chaos: the interviewer breaks things mid-interview                 */
/* ------------------------------------------------------------------ */

const AT = 30;
type Preset = { key: string; label: string; needs?: 'node' | 'edge'; make: (ctx: EditorCtx) => ChaosEvent | null };
const PRESETS: Preset[] = [
  { key: 'kill', label: 'Kill the selected node', needs: 'node', make: (c) => (c.selection.nodes[0] ? { type: 'kill_node', atSec: AT, target: { nodeId: c.selection.nodes[0] } } : null) },
  { key: 'replica', label: 'Kill one replica of the selected node', needs: 'node', make: (c) => (c.selection.nodes[0] ? { type: 'kill_replica', atSec: AT, target: { nodeId: c.selection.nodes[0] } } : null) },
  { key: 'slow', label: 'Add 300 ms to the selected link', needs: 'edge', make: (c) => (c.selection.edges[0] ? { type: 'edge_latency', atSec: AT, target: { edgeId: c.selection.edges[0] }, addMs: 300 } : null) },
  { key: 'loss', label: 'Drop 5% of packets on the selected link', needs: 'edge', make: (c) => (c.selection.edges[0] ? { type: 'packet_loss', atSec: AT, target: { edgeId: c.selection.edges[0] }, rate: 0.05 } : null) },
  { key: 'flush', label: 'Flush every cache', make: () => ({ type: 'flush_cache', atSec: AT, target: { kind: 'cache' } }) },
  { key: 'failover', label: 'Fail over the primary database', make: () => ({ type: 'db_failover', atSec: AT, target: { kind: 'sql' } }) },
  { key: 'ext', label: 'Third-party API returns 30% errors', make: () => ({ type: 'external_5xx', atSec: AT, target: { kind: 'external_api' }, rate: 0.3 }) },
  { key: 'az', label: 'Lose us-east zone a', make: () => ({ type: 'kill_az', atSec: AT, region: 'us-east', az: 'a' }) },
  { key: 'region', label: 'Lose all of us-east', make: () => ({ type: 'kill_region', atSec: AT, region: 'us-east' }) },
  { key: 'split', label: 'Partition us-east from eu-west', make: () => ({ type: 'partition_regions', atSec: AT, a: 'us-east', b: 'eu-west' }) },
];

function chaosLabel(e: ChaosEvent & { id?: string }): string {
  const t = (e as { target?: { nodeId?: string; edgeId?: string; kind?: string } }).target;
  const what = t?.nodeId ? `node ${t.nodeId}` : t?.edgeId ? 'a link' : t?.kind ? `every ${t.kind.replace('_', ' ')}` : '';
  const map: Record<ChaosEvent['type'], string> = {
    kill_node: `Kill ${what}`,
    kill_replica: `Kill a replica of ${what}`,
    kill_az: `Lose ${'region' in e ? e.region : ''} zone ${'az' in e ? e.az : ''}`,
    kill_region: `Lose ${'region' in e ? e.region : ''}`,
    edge_latency: `+${'addMs' in e ? e.addMs : 0} ms on ${what}`,
    packet_loss: `${'rate' in e ? Math.round(e.rate * 100) : 0}% packet loss on ${what}`,
    partition_regions: `Partition ${'a' in e ? e.a : ''} from ${'b' in e ? e.b : ''}`,
    flush_cache: `Flush ${what}`,
    db_failover: `Fail over ${what}`,
    external_5xx: `${'rate' in e ? Math.round(e.rate * 100) : 0}% errors from ${what}`,
  };
  return `${map[e.type]} at 0:${String(e.atSec).padStart(2, '0')}`;
}

function Chaos({ live, ctx }: { live: RoomLive; ctx: EditorCtx }) {
  const [key, setKey] = useState('flush');
  const preset = PRESETS.find((x) => x.key === key)!;
  const ev = preset.make(ctx);
  const nodeLabel = (id?: string) => ctx.design.nodes.find((n) => n.id === id)?.label || id;
  const active = live.state?.activeChaos ?? [];
  return (
    <section className="ss-aside-section" data-testid="chaos">
      <h3>Break something</h3>
      <p className="ss-small ss-muted">Applies to every run from 0:{AT} until you clear it, for everyone in the room.</p>
      <Select aria-label="Failure" size="sm" value={key} onChange={(e) => setKey(e.target.value)} data-testid="chaos-select">
        {PRESETS.map((x) => (
          <option key={x.key} value={x.key}>
            {x.label}
          </option>
        ))}
      </Select>
      {preset.needs && !ev && <p className="ss-small ss-warn">Select a {preset.needs === 'node' ? 'component' : 'connection'} on the canvas first.</p>}
      <div>
        <Button size="sm" variant="secondary" disabled={!ev} onClick={() => ev && live.send({ type: 'chaos:inject', event: ev })} data-testid="chaos-inject">
          <ZapIcon size={14} /> Inject
        </Button>
      </div>
      {!!active.length && (
        <ul className="ss-chaos-list">
          {active.map((c) => {
            const t = (c as { target?: { nodeId?: string } }).target;
            return (
              <li key={c.id}>
                <span>{t?.nodeId ? chaosLabel(c).replace(`node ${t.nodeId}`, `${nodeLabel(t.nodeId)}`) : chaosLabel(c)}</span>
                <button className="ss-linkbtn" aria-label="Clear" onClick={() => live.send({ type: 'chaos:clear', id: c.id })}>
                  <TrashIcon size={13} />
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

function CompetitionNote({ live }: { live: RoomLive }) {
  const c = live.state?.competition;
  if (!c) return null;
  return (
    <section className="ss-aside-section">
      <h3>Round</h3>
      <p className="ss-small ss-muted">
        {c.revealed
          ? 'Results are out. Open the Board tab to compare designs.'
          : c.locked
            ? 'The round is locked. Designs are read only while the host grades them against hidden scenarios.'
            : 'Build with your team. Other teams can’t see your design until the host reveals results. The round locks when the timer ends.'}
      </p>
    </section>
  );
}

/* ------------------------------------------------------------------ */
/*  Scorecard                                                          */
/* ------------------------------------------------------------------ */

type Dim = (typeof SCORECARD_DIMENSIONS)[number];
type Rec = 'strong_no' | 'no' | 'yes' | 'strong_yes';
interface CardRow {
  id: string;
  interviewer: string;
  interviewerId: string;
  candidateId: string;
  dimensions: Record<Dim, number>;
  notes: string;
  recommendation: Rec | null;
}

function Scorecard({ roomId, me, info, live, hostId, ended }: { roomId: string; me: { id: string }; info: Info; live: RoomLive; hostId: string; ended: boolean }) {
  const confirm = useConfirm();
  const router = useRouter();
  const others = info.members.filter((m) => m.userId !== me.id && m.role !== 'observer');
  const [candidate, setCandidate] = useState<string>(others.find((m) => m.role === 'candidate')?.userId ?? others[0]?.userId ?? '');
  const [dims, setDims] = useState<Partial<Record<Dim, number>>>({});
  const [notes, setNotes] = useState('');
  const [rec, setRec] = useState<Rec | null>(null);
  const [rows, setRows] = useState<CardRow[]>([]);
  const [msg, setMsg] = useState<{ tone: 'success' | 'danger'; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api(`/api/rooms/${roomId}/scorecard`)
      .then((r: CardRow[]) => {
        setRows(r);
        const mine = r.find((x) => x.interviewerId === me.id && x.candidateId === candidate);
        if (mine) {
          setDims(mine.dimensions);
          setNotes(mine.notes);
          setRec(mine.recommendation);
        }
      })
      .catch(() => {});
  }, [roomId, me.id, candidate, live.swaps]);

  const about = rows.filter((r) => r.candidateId === me.id);
  const canWrite = !ended && others.length > 0;
  const save = async (end: boolean) => {
    if (end && !(await confirm({ title: 'End the interview?', message: 'The room closes for everyone and the candidate can read your scorecard.', confirmLabel: 'End interview', variant: 'danger' }))) return;
    setBusy(true);
    setMsg(null);
    try {
      await api(`/api/rooms/${roomId}/scorecard`, { method: 'POST', json: { candidateId: candidate, dimensions: dims, notes, recommendation: rec, end } });
      setMsg({ tone: 'success', text: end ? 'Saved. The interview has ended.' : 'Saved.' });
      toast.success(end ? 'Scorecard saved, interview ended' : 'Scorecard saved');
      if (end) router.refresh();
    } catch (e) {
      setMsg({ tone: 'danger', text: (e as Error).message });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="ss-room-panel" data-testid="scorecard">
      {canWrite && (isRunner(live.you?.role) || others.length === 1) ? (
        <section className="ss-aside-section">
          <h3>Your scorecard</h3>
          {others.length > 1 && (
            <Select aria-label="Candidate" size="sm" value={candidate} onChange={(e) => setCandidate(e.target.value)}>
              {others.map((m) => (
                <option key={m.userId} value={m.userId}>
                  {m.name}
                </option>
              ))}
            </Select>
          )}
          <p className="ss-small ss-muted">1 is well below the bar, 4 is well above it.</p>
          <div className="ss-dims">
            {SCORECARD_DIMENSIONS.map((d) => (
              <div key={d} className="ss-dim">
                <span>{DIMENSION_LABEL[d]}</span>
                <Segmented<'1' | '2' | '3' | '4'> label={DIMENSION_LABEL[d]} value={dims[d] ? (String(dims[d]) as '1') : null} segments={(['1', '2', '3', '4'] as const).map((v) => ({ value: v, label: v }))} onChange={(v) => setDims((x) => ({ ...x, [d]: Number(v) }))} testId={`dim-${d}`} />
              </div>
            ))}
          </div>
          <Field label="Notes">{({ id }: { id: string }) => <Textarea id={id} value={notes} onChange={(e) => setNotes(e.target.value)} autoSize={{ minRows: 4, maxRows: 14 }} placeholder="What they did well, where they got stuck, what you'd probe next time." />}</Field>
          <div className="ss-stack" style={{ ['--gap' as string]: '6px' }}>
            <span className="ss-small ss-muted">Recommendation</span>
            <Segmented<Rec> label="Recommendation" value={rec} onChange={setRec} segments={[{ value: 'strong_no', label: 'Strong no' }, { value: 'no', label: 'No' }, { value: 'yes', label: 'Yes' }, { value: 'strong_yes', label: 'Strong yes' }]} />
          </div>
          <div className="ss-row">
            <Button size="sm" variant="secondary" onClick={() => save(false)} loading={busy} disabled={!candidate || SCORECARD_DIMENSIONS.some((d) => !dims[d])} data-testid="scorecard-save">
              <ClipboardCheckIcon size={14} /> Save
            </Button>
            {hostId === me.id && (
              <Button size="sm" variant="primary" onClick={() => save(true)} disabled={busy || !candidate || SCORECARD_DIMENSIONS.some((d) => !dims[d])}>
                Save and end interview
              </Button>
            )}
          </div>
          {msg && <Alert tone={msg.tone} title={msg.text} />}
        </section>
      ) : null}

      <section className="ss-aside-section">
        <h3>About you</h3>
        {!ended ? (
          <p className="ss-small ss-muted">Scorecards written about you show up here once the interview ends.</p>
        ) : about.length ? (
          about.map((r) => (
            <div key={r.id} className="ss-stack" style={{ ['--gap' as string]: '8px' }}>
              <span className="ss-small ss-muted">From {r.interviewer}</span>
              <dl className="ss-dl">
                {SCORECARD_DIMENSIONS.map((d) => (
                  <div key={d}>
                    <dt>{DIMENSION_LABEL[d]}</dt>
                    <dd>{r.dimensions[d]} / 4</dd>
                  </div>
                ))}
              </dl>
              {r.recommendation && <Tag tone={r.recommendation.endsWith('yes') ? 'success' : 'danger'}>{r.recommendation.replace('_', ' ')}</Tag>}
              {r.notes && <p className="ss-prewrap">{r.notes}</p>}
            </div>
          ))
        ) : (
          <p className="ss-small ss-muted">No scorecards about you in this room.</p>
        )}
      </section>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/*  Competition                                                        */
/* ------------------------------------------------------------------ */

function Board({ info, revealed }: { info: Info; revealed: boolean }) {
  if (!info.board.length) return <div className="ss-room-panel ss-small ss-muted">No grades yet. The host grades every team after the round locks.</div>;
  return (
    <div className="ss-room-panel" data-testid="board">
      {!revealed && <p className="ss-small ss-muted">Only your team’s result shows until the host reveals the board.</p>}
      <table className="ss-table">
        <thead>
          <tr>
            <th>#</th>
            <th>Team</th>
            <th>Score</th>
            <th>Cost</th>
          </tr>
        </thead>
        <tbody>
          {info.board.map((b, i) => (
            <tr key={b.submissionId}>
              <td>{i + 1}</td>
              <td>
                <Link href={`/submissions/${b.submissionId}`}>{b.team}</Link>
              </td>
              <td>{b.status === 'graded' ? <>{b.totalScore}{b.passed ? ' ✓' : ''}</> : <span className="ss-muted">{b.status}</span>}</td>
              <td>{b.costUsdMonth != null ? `$${Math.round(b.costUsdMonth).toLocaleString()}` : '–'}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function HostConsole(p: Props & { info: Info; live: RoomLive; reload: () => Promise<unknown> }) {
  const { live, info } = p;
  const s = live.state;
  const confirm = useConfirm();
  const [minutes, setMinutes] = useState(60);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [cmp, setCmp] = useState<[string | null, string | null]>([null, null]);
  const teams = useMemo(() => {
    const m = new Map<string, { team: string; designId: string | null; people: string[] }>();
    for (const x of live.members.length ? live.members.map((mm) => ({ ...mm, designId: info.members.find((i) => i.userId === mm.userId)?.designId ?? null })) : info.members) {
      if (!x.team) continue;
      const t = m.get(x.team) ?? { team: x.team, designId: x.designId, people: [] };
      t.people.push(x.name);
      m.set(x.team, t);
    }
    return [...m.values()];
  }, [live.members, info.members]);

  // Results arrive from the grader; poll the board while any team is still being graded.
  useEffect(() => {
    if (!info.board.some((b) => b.status !== 'graded' && b.status !== 'failed')) return;
    const t = setInterval(() => void p.reload(), 3000);
    return () => clearInterval(t);
  }, [info.board, p]);

  const grade = async () => {
    setBusy(true);
    setMsg(null);
    try {
      const j = await api(`/api/rooms/${p.id}/grade`, { method: 'POST' });
      setMsg(`Grading ${j.count ?? teams.length} designs. Scores appear below as they finish.`);
      await p.reload();
    } catch (e) {
      setMsg((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="ss-page" data-testid="host-console">
      <div className="ss-room-hero">
        <div className="ss-stack" style={{ ['--gap' as string]: '10px' }}>
          <span className="ss-eyebrow">Competition · {p.problem?.title ?? 'Free build'}</span>
          <h1>{p.title}</h1>
          <p className="ss-lede">Teams join with the code, build in parallel, and can’t see each other until you reveal. Locking freezes every design; grading runs them all against hidden scenarios.</p>
        </div>
        <div className="ss-room-hero-side">
          {info.inviteCode && (
            <div className="ss-code" data-testid="invite-code">
              <span className="ss-small ss-muted">Join code</span>
              <span className="mono">{info.inviteCode}</span>
            </div>
          )}
          <Countdown live={live} />
        </div>
      </div>

      <div className="ss-row ss-host-actions">
        {!s?.endsAt ? (
          <>
            <Select aria-label="Length" size="sm" value={String(minutes)} onChange={(e) => setMinutes(Number(e.target.value))}>
              {[30, 45, 60, 90, 120, 180].map((m) => (
                <option key={m} value={m}>
                  {m} minutes
                </option>
              ))}
            </Select>
            <Button size="sm" variant="primary" onClick={() => live.send({ type: 'room:start', durationMin: minutes })} data-testid="start-timer">
              <PlayIcon size={14} /> Start the round
            </Button>
          </>
        ) : (
          !s.competition.locked && (
            <Button size="sm" variant="secondary" onClick={() => live.send({ type: 'room:pause', paused: !s.paused })}>
              {s.paused ? <PlayIcon size={14} /> : <PauseIcon size={14} />} {s.paused ? 'Resume' : 'Pause'}
            </Button>
          )
        )}
        <Button
          size="sm"
          variant="secondary"
          disabled={!!s?.competition.locked}
          onClick={async () => (await confirm({ title: 'Lock the round?', message: 'Every team’s design becomes read only.', confirmLabel: 'Lock', variant: 'danger' })) && live.send({ type: 'competition:lock' })}
          data-testid="lock"
        >
          <LockIcon size={14} /> {s?.competition.locked ? 'Locked' : 'Lock now'}
        </Button>
        <Button size="sm" variant="primary" disabled={!s?.competition.locked || busy || !teams.length} loading={busy} onClick={grade} data-testid="grade">
          <ClipboardCheckIcon size={14} /> Grade all teams
        </Button>
        <Button size="sm" variant="secondary" disabled={!s?.competition.locked || !!s?.competition.revealed} onClick={() => live.send({ type: 'competition:reveal' })} data-testid="reveal">
          <EyeIcon size={14} /> {s?.competition.revealed ? 'Revealed' : 'Reveal to everyone'}
        </Button>
        {live.error && <span className="ss-small ss-bad">{live.error}</span>}
      </div>
      {msg && <Alert tone="info" title={msg} />}

      <div className="ss-host-grid">
        <section>
          <h2>Teams</h2>
          {!teams.length ? (
            <p className="ss-muted" style={{ marginTop: 12 }}>Nobody has joined yet. Share the code above.</p>
          ) : (
            <ul className="ss-list">
              {teams.map((t, i) => {
                const b = info.board.find((x) => x.team === t.team);
                return (
                  <li key={t.team} className="ss-list-row">
                    <span className="ss-list-num">{String(i + 1).padStart(2, '0')}</span>
                    <div className="ss-stack" style={{ ['--gap' as string]: '4px' }}>
                      <h3>{t.team}</h3>
                      <span className="ss-small ss-muted">{t.people.join(', ')}</span>
                    </div>
                    <div className="ss-list-meta">
                      {b ? b.status === 'graded' ? <Tag tone={b.passed ? 'success' : 'neutral'}>{b.totalScore} / 100</Tag> : <Tag tone="info">{b.status}</Tag> : null}
                      <div className="ss-row" style={{ ['--gap' as string]: '4px' }}>
                        {t.designId && (
                          <Link className="ss-small" href={`/d/${t.designId}`} target="_blank">
                            Open design <ExternalLinkIcon size={11} />
                          </Link>
                        )}
                        {t.designId && (
                          <button className="ss-linkbtn ss-small" onClick={() => setCmp(([a, b2]) => (a === t.designId ? [null, b2] : b2 === t.designId ? [a, null] : !a ? [t.designId, b2] : [a, t.designId]))} aria-pressed={cmp.includes(t.designId)}>
                            {cmp.includes(t.designId) ? 'Comparing' : 'Compare'}
                          </button>
                        )}
                      </div>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      </div>

      {cmp[0] && cmp[1] && (
        <section className="ss-compare-embed" data-testid="compare">
          <h2>Side by side</h2>
          <div className="ss-compare-two">
            {cmp.map((d) => (
              <iframe key={d} src={`/embed/${d}`} title="Team design" loading="lazy" />
            ))}
          </div>
        </section>
      )}
    </main>
  );
}
