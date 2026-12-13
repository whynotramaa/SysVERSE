'use client';
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type * as Y from 'yjs';
import { BUILTIN_SCENARIOS, REGIONS, type Group, Scenario as ScenarioSchema, type ChaosEvent, type Design, type GradeReport, type NodeKind, type Scenario, type SimResult, type Writeup, type Finding } from '@syssim/schema';
import { designIssues, levelScenarios, MODELS_V1 } from '@syssim/engine';
import { UserAvatar } from '@/components/UserAvatar';
import { Button, IconButton, Tabs, Tag, Alert, Tooltip, TooltipContent, TooltipTrigger } from '@kitionstage/tessera/ui';
import { Undo2Icon, Redo2Icon, CloudIcon, CloudOffIcon, ClipboardCheckIcon } from '@kitionstage/tessera/icons/react';
import { useDesignDoc, useDesign, useWriteup, usePresence, edit, type DocMode, type DesignDoc } from '@/lib/client/doc';
import { sim, SimRunError } from '@/lib/client/sim';
import { asGradable, type ClientProblem } from '@/lib/types';
import { Canvas, type Selection } from './Canvas';
import { Palette } from './Palette';
import { Inspector } from './Inspector';
import { RunPanel, type RunState } from './RunPanel';
import { WriteupPanel } from './WriteupPanel';
import { ReportView } from '../ReportView';
import './editor.css';

export interface EditorCtx {
  doc: Y.Doc;
  dd: DesignDoc;
  design: Design;
  writeup: Writeup;
  readOnly: boolean;
  run: RunState;
  seek: (scenarioId: string, t: number) => void;
  focusNode: (id: string) => void;
  selection: Selection;
}

export interface EditorTab {
  key: string;
  label: string;
  render: (ctx: EditorCtx) => ReactNode;
}

interface Props {
  mode: DocMode;
  title: ReactNode;
  problem?: ClientProblem | null;
  level?: number;
  /** Extra scenarios (interviewers see hidden ones). Defaults to the problem's visible set. */
  scenarios?: { scenario: Scenario; hidden?: boolean }[];
  extraChaos?: ChaosEvent[];
  headerActions?: (ctx: EditorCtx) => ReactNode;
  tabs?: EditorTab[];
  defaultTab?: string;
  readOnly?: boolean;
  /** `requested` is true when the run came from `runRequest` (someone else started it), not a local click. */
  onRunResult?: (scenarioId: string, r: SimResult, meta: { requested: boolean }) => void;
  /** Replay a stored result instead of running. */
  initialResult?: { scenarioId: string; result: SimResult; t?: number } | null;
  compact?: boolean;
  /** Replays: fetch a stored run instead of simulating (hidden scenarios never reach the browser). */
  loadRun?: (scenarioId: string) => Promise<SimResult>;
  /** Start a run from outside (a shared run in a room). Bump `n` to repeat. */
  runRequest?: { scenarioId: string; n: number | string } | null;
  /** Extra controls in the run bar. */
  runActions?: ReactNode;
}

const defaultScenarios = () => BUILTIN_SCENARIOS.map((s) => ({ scenario: ScenarioSchema.parse(s), hidden: false }));

export function Editor(props: Props) {
  const dd = useDesignDoc(props.mode);
  const { doc, undo, awareness } = dd;
  const design = useDesign(doc);
  const writeup = useWriteup(doc);
  const presence = usePresence(awareness);
  const readOnly = !!props.readOnly || dd.role === 'viewer' || dd.role === 'commenter' || props.mode.kind === 'static';
  const problem = props.problem ?? null;
  const level = props.level ?? problem?.levels[0]?.level ?? 1;

  const scenarios = useMemo(() => {
    if (props.scenarios) return props.scenarios;
    if (problem) return levelScenarios(asGradable(problem), level, { hidden: false });
    return defaultScenarios();
  }, [props.scenarios, problem, level]);

  const [selection, setSelection] = useState<Selection>({ nodes: [], edges: [], groups: [] });
  const [focus, setFocus] = useState<{ id: string; n: number } | null>(null);
  const [tab, setTab] = useState(props.defaultTab ?? (problem ? 'brief' : 'inspect'));
  const [run, setRun] = useState<RunState>(() => ({
    scenarioId: props.initialResult?.scenarioId ?? scenarios[0]?.scenario.id ?? 'steady',
    result: props.initialResult?.result ?? null,
    t: props.initialResult?.t ?? 0,
    playing: false,
    speed: 1,
    running: false,
    progress: 0,
    error: null,
  }));
  const [practice, setPractice] = useState<{ report: GradeReport; runs: { scenarioId: string; result: SimResult }[] } | null>(null);
  const [grading, setGrading] = useState(false);
  const runsRef = useRef(new Map<string, SimResult>());
  const [runOpen, setRunOpen] = useState(!!props.initialResult);
  useEffect(() => {
    if (run.result || run.running || run.error) setRunOpen(true);
  }, [run.result, run.running, run.error]);

  useEffect(() => {
    if (!scenarios.some((s) => s.scenario.id === run.scenarioId) && scenarios[0]) setRun((r) => ({ ...r, scenarioId: scenarios[0].scenario.id }));
  }, [scenarios, run.scenarioId]);

  const issues = useMemo(() => designIssues(design, MODELS_V1, { maxNodes: problem?.maxNodes, defaultRegion: problem?.regions[0] }), [design, problem]);
  const errors = issues.filter((i) => i.severity === 'error');

  const edited = useRef(false);
  const isEdited = useCallback(() => edited.current, []);
  const markEdited = useCallback(() => {
    edited.current = true;
  }, []);
  const focusNode = useCallback((id: string) => setFocus((f) => ({ id, n: (f?.n ?? 0) + 1 })), []);

  const doRun = useCallback(
    async (scenarioId: string, requested = false) => {
      const sc = scenarios.find((s) => s.scenario.id === scenarioId)?.scenario;
      if (!sc) return;
      setRun((r) => ({ ...r, running: true, progress: 0, error: null, playing: false }));
      const t0 = performance.now();
      try {
        const result = props.loadRun
          ? await props.loadRun(scenarioId)
          : await sim().simulate({ design, scenario: sc, extraChaos: props.extraChaos, sloP99Ms: problem?.slos.p99Ms }, (f) => setRun((r) => ({ ...r, progress: f })));
        runsRef.current.set(scenarioId, result);
        setRun((r) => ({ ...r, result, t: 0, playing: true, running: false, progress: 1, ms: performance.now() - t0 }));
        props.onRunResult?.(scenarioId, result, { requested });
      } catch (e) {
        const err = e instanceof SimRunError ? { message: e.message, issues: e.issues } : { message: (e as Error).message };
        setRun((r) => ({ ...r, running: false, error: err }));
      }
    },
    [scenarios, design, props.extraChaos, problem, props.onRunResult, props.loadRun], // eslint-disable-line react-hooks/exhaustive-deps
  );

  useEffect(() => {
    if (props.runRequest) {
      setRun((r) => ({ ...r, scenarioId: props.runRequest!.scenarioId }));
      void doRun(props.runRequest.scenarioId, true);
    }
  }, [props.runRequest?.n]); // eslint-disable-line react-hooks/exhaustive-deps

  const seek = useCallback(
    (scenarioId: string, t: number) => {
      const cached = runsRef.current.get(scenarioId) ?? practice?.runs.find((r) => r.scenarioId === scenarioId)?.result;
      if (cached) setRun((r) => ({ ...r, scenarioId, result: cached, t: Math.max(0, Math.min(cached.t.length - 1, Math.round(t / (cached.t[1] - cached.t[0] || 1)))), playing: false, error: null }));
      else {
        setRun((r) => ({ ...r, scenarioId }));
        void doRun(scenarioId).then(() =>
          setRun((r) => (r.result && r.scenarioId === scenarioId ? { ...r, t: Math.max(0, Math.min(r.result.t.length - 1, Math.round(t / (r.result.t[1] - r.result.t[0] || 1)))), playing: false } : r)),
        );
      }
    },
    [practice, doRun],
  );

  const onFinding = (f: Finding) => {
    if (f.nodeId) focusNode(f.nodeId);
    if (f.scenarioId && f.t !== undefined) seek(f.scenarioId, f.t);
  };

  const practiceGrade = async () => {
    if (!problem) return;
    setGrading(true);
    try {
      const out = await sim().grade({ problem: asGradable(problem), level, design, writeup });
      for (const r of out.runs) runsRef.current.set(r.scenarioId, r.result);
      setPractice(out);
      setTab('grade');
    } catch (e) {
      setRun((r) => ({ ...r, error: e instanceof SimRunError ? { message: e.message, issues: e.issues } : { message: (e as Error).message } }));
    } finally {
      setGrading(false);
    }
  };

  // Keyboard: undo/redo. Delete is handled by the canvas.
  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement;
      if (el.closest('input, textarea, select, [contenteditable="true"]')) return;
      const mod = e.metaKey || e.ctrlKey;
      if (mod && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (readOnly) return;
        if (e.shiftKey) undo.redo();
        else undo.undo();
      } else if (mod && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        if (!readOnly) undo.redo();
      } else if (mod && e.key === 'Enter') {
        e.preventDefault();
        void doRun(run.scenarioId);
      } else if (e.key === ' ' && run.result) {
        e.preventDefault();
        setRun((r) => ({ ...r, playing: !r.playing }));
      }
    };
    window.addEventListener('keydown', on);
    return () => window.removeEventListener('keydown', on);
  }, [undo, readOnly, doRun, run.scenarioId, run.result]);

  // Selection to awareness.
  useEffect(() => {
    awareness?.setLocalStateField('selected', selection.nodes);
  }, [awareness, selection.nodes]);
  const onCursor = useCallback((p: { x: number; y: number } | null) => awareness?.setLocalStateField('cursor', p), [awareness]);

  const addAtCenter = (kind: NodeKind) => {
    edited.current = true;
    const n = design.nodes.length;
    const id = edit.addNode(doc, kind, 120 + (n % 5) * 260, 120 + Math.floor(n / 5) * 150);
    setSelection({ nodes: [id], edges: [], groups: [] });
    setTab('inspect');
  };
  const addGroup = (kind: 'region' | 'az') => {
    edited.current = true;
    const regions = design.groups.filter((g) => g.kind === 'region');
    let id: string;
    if (kind === 'region') {
      const right = Math.max(0, ...design.nodes.map((n) => n.x + 184), ...design.groups.map((g) => g.x + g.w));
      const used = new Set(regions.map((g) => g.region));
      const region = ((problem?.regions ?? REGIONS).find((r) => !used.has(r)) ?? 'us-east') as Group['region'];
      id = edit.addGroup(doc, { kind, label: '', region, x: design.groups.length || design.nodes.length ? right + 80 : 40, y: 40, w: 900, h: 640 });
    } else {
      const parent = regions[0];
      const taken = design.groups.filter((g) => g.kind === 'az' && g.parentId === parent?.id);
      const az = (['a', 'b', 'c'] as const).find((a) => !taken.some((g) => g.az === a)) ?? 'a';
      const x = parent ? parent.x + 20 + taken.length * 290 : 40;
      const y = parent ? parent.y + 50 : 40;
      id = edit.addGroup(doc, { kind, label: '', region: (parent?.region ?? problem?.regions[0] ?? 'us-east') as Group['region'], az, parentId: parent?.id, x, y, w: 270, h: 560 });
    }
    setSelection({ nodes: [], edges: [], groups: [id] });
    setTab('inspect');
  };

  const ctx: EditorCtx = { doc, dd, design, writeup, readOnly, run, seek, focusNode, selection };
  const nodeLabel = (id: string) => design.nodes.find((n) => n.id === id)?.label ?? id;
  const highlight = useMemo(() => {
    const ids = new Set<string>();
    for (const p of presence) for (const s of p.selected ?? []) ids.add(s);
    return [...ids];
  }, [presence]);

  const tabItems = [
    ...(problem ? [{ key: 'brief', label: 'Brief' }] : []),
    { key: 'inspect', label: 'Inspect' },
    { key: 'writeup', label: 'Writeup' },
    ...(problem && !props.loadRun ? [{ key: 'grade', label: 'Grade' }] : []),
    ...(props.tabs ?? []).map((t) => ({ key: t.key, label: t.label })),
  ];

  return (
    <div className={`ss-editor ${props.compact ? 'is-compact' : ''}`}>
      <header className="ss-editor-head">
        <div className="ss-editor-title">{props.title}</div>
        <span className="ss-status-slot">
          <StatusPill status={dd.status} />
        </span>
        {issues.length > 0 && (
          <Tooltip>
            <TooltipTrigger asChild>
              <button className="ss-issue-pill" onClick={() => issues[0].nodeIds[0] && focusNode(issues[0].nodeIds[0])} data-testid="issue-pill">
                <Tag tone={errors.length ? 'danger' : 'warning'}>
                  {errors.length ? `${errors.length} error${errors.length > 1 ? 's' : ''}` : `${issues.length} warning${issues.length > 1 ? 's' : ''}`}
                </Tag>
              </button>
            </TooltipTrigger>
            <TooltipContent>
              <ul className="ss-issue-list">
                {issues.slice(0, 6).map((i) => (
                  <li key={i.id}>{i.message}</li>
                ))}
              </ul>
            </TooltipContent>
          </Tooltip>
        )}
        <div className="ss-presence" aria-label="People here">
          {dd.me && (
            <span className="ss-avatar-ring" style={{ ['--c' as string]: dd.me.color }} title={dd.me.name + ' (you)'}>
              <UserAvatar userId={dd.me.uid} name={dd.me.name} size={24} />
            </span>
          )}
          {presence.slice(0, 6).map((p) => (
            <span key={p.clientId} className="ss-avatar-ring" style={{ ['--c' as string]: p.color }} title={p.name}>
              <UserAvatar userId={p.uid ?? p.name} name={p.name} size={24} />
            </span>
          ))}
          {presence.length > 6 && <span className="ss-small ss-muted">+{presence.length - 6}</span>}
        </div>
        <div className="ss-spacer" />
        {!readOnly && (
          <>
            <IconButton icon={Undo2Icon} label="Undo (Ctrl+Z)" size="sm" onClick={() => undo.undo()} />
            <IconButton icon={Redo2Icon} label="Redo (Ctrl+Shift+Z)" size="sm" onClick={() => undo.redo()} />
          </>
        )}
        {problem && !props.loadRun && (
          <Button size="sm" variant="secondary" onClick={practiceGrade} loading={grading} disabled={errors.length > 0} data-testid="practice-grade">
            <ClipboardCheckIcon size={14} /> <span className="ss-only-wide">Practice grade</span>
            <span className="ss-only-narrow">Grade</span>
          </Button>
        )}
        {props.headerActions?.(ctx)}
      </header>
      {dd.error && (
        <div style={{ padding: '8px 12px' }}>
          <Alert tone="danger" title={dd.error} />
        </div>
      )}
      <div className="ss-editor-body">
        <div className="ss-editor-main">
          <div className="ss-editor-canvas">
            {!readOnly && <Palette allowed={problem?.allowedKinds} onAdd={addAtCenter} onAddGroup={addGroup} />}
            <Canvas
              doc={doc}
              design={design}
              readOnly={readOnly}
              overlay={run.result ? { result: run.result, t: run.t, playing: run.playing } : null}
              issues={issues}
              presence={presence}
              onSelection={(s) => {
                setSelection(s);
                if (s.nodes.length + s.edges.length + s.groups.length > 0 && tab !== 'inspect' && tab !== 'writeup' && tab !== 'comments') setTab('inspect');
              }}
              onCursor={onCursor}
              focusNodeId={focus ? focus.id + ':' + focus.n : null}
              isEdited={isEdited}
              onEdit={markEdited}
              highlight={highlight}
            />
            {design.nodes.length === 0 && !readOnly && (
              <div className="ss-canvas-empty">
                <p>
                  <strong>Start with a client.</strong> <span className="ss-only-wide">Drag components from the left, or click one to drop it here.</span><span className="ss-only-narrow">Tap a component below to drop it here.</span> Connect them by dragging from a node’s right edge to another node.
                </p>
              </div>
            )}
          </div>
          <RunPanel
            collapsed={!runOpen}
            onToggle={() => setRunOpen((o) => !o)}
            scenarios={scenarios}
            state={run}
            setState={setRun}
            onRun={doRun}
            slos={problem?.slos}
            onFocusNode={focusNode}
            nodeLabel={nodeLabel}
            canRun={design.nodes.length > 0}
            runLabel={props.loadRun ? 'Load replay' : undefined}
            extraActions={props.runActions}
            liveChaosCount={props.extraChaos?.length ?? 0}
          />
        </div>
        <aside className="ss-side">
          <Tabs items={tabItems} activeKey={tab} onChange={(k: string) => setTab(k)} />
          <div className="ss-side-body">
            {tab === 'brief' && problem && <Brief problem={problem} level={level} />}
            {tab === 'inspect' && <Inspector doc={doc} design={design} selection={selection} readOnly={readOnly} result={run.result} t={run.t} />}
            {tab === 'writeup' && <WriteupPanel doc={doc} writeup={writeup} readOnly={readOnly} />}
            {tab === 'grade' && problem && (practice ? <ReportView report={practice.report} rubric={problem.rubric} practice onFinding={onFinding} /> : <p className="ss-muted ss-small" style={{ padding: 12 }}>Run a practice grade to score this design against the visible scenarios. It runs in your browser.</p>)}
            {props.tabs?.map((t) => (t.key === tab ? <div key={t.key}>{t.render(ctx)}</div> : null))}
          </div>
        </aside>
      </div>
    </div>
  );
}

function StatusPill({ status }: { status: DesignDoc['status'] }) {
  if (status === 'static') return <Tag tone="neutral">Read only</Tag>;
  if (status === 'local') return <Tag tone="neutral">Saved in this browser</Tag>;
  if (status === 'online')
    return (
      <Tag tone="success">
        <CloudIcon size={12} /> Live
      </Tag>
    );
  if (status === 'connecting') return <Tag tone="neutral">Connecting</Tag>;
  return (
    <Tag tone="warning">
      <CloudOffIcon size={12} /> Offline, edits queue
    </Tag>
  );
}

export function Brief({ problem, level }: { problem: ClientProblem; level: number }) {
  const lv = problem.levels.find((l) => l.level === level) ?? problem.levels[0];
  return (
    <div className="ss-brief">
      <h2>{problem.title}</h2>
      <p>{problem.prompt}</p>
      {problem.functional.length > 0 && (
        <>
          <div className="ss-section-title">Must do</div>
          <ul>
            {problem.functional.map((f) => (
              <li key={f}>{f}</li>
            ))}
          </ul>
        </>
      )}
      <div className="ss-section-title">Targets at level {lv.level} ({lv.label})</div>
      <dl className="ss-kv">
        <dt>Traffic</dt>
        <dd className="ss-num">{lv.baseRps.toLocaleString()} rps</dd>
        <dt>p99</dt>
        <dd className="ss-num">≤ {problem.slos.p99Ms} ms</dd>
        <dt>Availability</dt>
        <dd className="ss-num">≥ {(problem.slos.availability * 100).toFixed(2)}%</dd>
        {problem.slos.maxStaleReadRatio !== undefined && (
          <>
            <dt>Stale reads</dt>
            <dd className="ss-num">≤ {(problem.slos.maxStaleReadRatio * 100).toFixed(1)}%</dd>
          </>
        )}
        {problem.slos.maxDataLossRatio !== undefined && (
          <>
            <dt>Data loss</dt>
            <dd className="ss-num">≤ {(problem.slos.maxDataLossRatio * 100).toFixed(3)}%</dd>
          </>
        )}
        {problem.slos.maxQueueLagSec !== undefined && (
          <>
            <dt>Queue lag</dt>
            <dd className="ss-num">≤ {problem.slos.maxQueueLagSec} s</dd>
          </>
        )}
        <dt>Budget</dt>
        <dd className="ss-num">${lv.budgetUsdMonth.toLocaleString()}/mo</dd>
        <dt>Regions</dt>
        <dd>{problem.regions.join(', ')}</dd>
      </dl>
      {problem.hiddenScenarioCount > 0 && lv.hiddenScenarios && <p className="ss-small ss-muted">Submissions also face {problem.hiddenScenarioCount} hidden scenario{problem.hiddenScenarioCount > 1 ? 's' : ''}. Their names and replays appear in your report after you submit.</p>}
      {problem.hints.length > 0 && (
        <details>
          <summary>Hints ({problem.hints.length})</summary>
          <ol>
            {problem.hints.map((h) => (
              <li key={h}>{h}</li>
            ))}
          </ol>
        </details>
      )}
    </div>
  );
}
