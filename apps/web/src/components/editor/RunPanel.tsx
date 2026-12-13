'use client';
import { useEffect, useMemo } from 'react';
import type { Scenario, SimResult, Slos, TimelineEvent } from '@syssim/schema';
import { Button, IconButton, Select, Slider, Segmented, Alert, Tag } from '@kitionstage/tessera/ui';
import { PlayIcon, PauseIcon, SkipBackIcon, RotateCcwIcon, GaugeIcon, ChevronUpIcon, ChevronDownIcon } from '@kitionstage/tessera/icons/react';
import { fmt } from '@/lib/client/nodeMeta';
import { TimeChart } from './TimeChart';
import './run.css';

export interface RunState {
  scenarioId: string;
  result: SimResult | null;
  t: number;
  playing: boolean;
  speed: number;
  running: boolean;
  progress: number;
  error: { message: string; issues?: { message: string; nodeIds?: string[] }[] } | null;
  ms?: number;
}

interface Props {
  scenarios: { scenario: Scenario; hidden?: boolean }[];
  state: RunState;
  setState: (u: (s: RunState) => RunState) => void;
  onRun?: (scenarioId: string) => void;
  slos?: Slos | null;
  extraActions?: React.ReactNode;
  onFocusNode?: (id: string) => void;
  nodeLabel: (id: string) => string;
  canRun: boolean;
  liveChaosCount?: number;
  runLabel?: string;
  collapsed?: boolean;
  onToggle?: () => void;
}

export function RunPanel({ scenarios, state, setState, onRun, slos, extraActions, onFocusNode, nodeLabel, canRun, liveChaosCount = 0, runLabel = 'Run', collapsed = false, onToggle }: Props) {
  const r = state.result;
  const n = r?.t.length ?? 0;
  const scenario = scenarios.find((s) => s.scenario.id === state.scenarioId)?.scenario;

  // Playback: ten simulated seconds per real second at 1x.
  useEffect(() => {
    if (!state.playing || !r) return;
    const id = setInterval(() => {
      setState((s) => {
        const next = s.t + 1;
        if (next >= n) return { ...s, t: n - 1, playing: false };
        return { ...s, t: next };
      });
    }, 100 / state.speed);
    return () => clearInterval(id);
  }, [state.playing, state.speed, r, n, setState]);

  const charts = useMemo(() => {
    if (!r) return null;
    const avail = r.overall.offered.map((o, i) => (o > 0 ? r.overall.good[i] / o : 1));
    const minAvail = Math.min(...avail);
    return { avail, minAvail };
  }, [r]);

  const s = r?.summary;
  const okAvail = s && slos ? s.availability >= slos.availability : null;
  const okP99 = s && slos ? s.p99Ms <= slos.p99Ms : null;
  const okStale = s && slos?.maxStaleReadRatio !== undefined ? s.staleReadRatio <= slos.maxStaleReadRatio : null;
  const okLoss = s && slos?.maxDataLossRatio !== undefined ? s.dataLossRatio <= slos.maxDataLossRatio : null;
  const okLag = s && slos?.maxQueueLagSec !== undefined ? s.maxQueueLagSec <= slos.maxQueueLagSec : null;
  const seek = (i: number) => setState((st) => ({ ...st, t: Math.max(0, Math.min(n - 1, i)), playing: false }));
  const events: TimelineEvent[] = r?.events ?? [];

  return (
    <section className={`ss-run ${collapsed ? 'is-collapsed' : ''}`} aria-label="Simulation">
      <div className="ss-run-bar">
        {onToggle && <IconButton icon={collapsed ? ChevronUpIcon : ChevronDownIcon} label={collapsed ? 'Show results' : 'Hide results'} size="sm" onClick={onToggle} data-testid="run-toggle" />}
        <Select size="sm" aria-label="Scenario" value={state.scenarioId} onChange={(e) => setState((st) => ({ ...st, scenarioId: e.target.value }))} style={{ minWidth: 220 }} data-testid="scenario-select">
          {scenarios.map(({ scenario: sc, hidden }) => (
            <option key={sc.id} value={sc.id}>
              {sc.name}
              {hidden ? ' (hidden)' : ''}
            </option>
          ))}
        </Select>
        {onRun && (
          <Button variant="primary" size="sm" onClick={() => onRun(state.scenarioId)} loading={state.running} disabled={!canRun || state.running} data-testid="run-button" data-run={state.running ? 'running' : state.error ? 'failed' : r ? (okAvail === false || okP99 === false || okStale === false || okLoss === false || okLag === false ? 'missed' : 'met') : undefined} style={{ ['--p' as string]: `${Math.round(state.progress * 100)}%` }}>
            <PlayIcon size={14} /> {state.running ? `Running ${Math.round(state.progress * 100)}%` : runLabel}
          </Button>
        )}
        {liveChaosCount > 0 && <Tag tone="danger">{liveChaosCount} live chaos event{liveChaosCount > 1 ? 's' : ''} injected</Tag>}
        {r && (
          <>
            <div className="ss-run-transport">
              <IconButton icon={SkipBackIcon} label="Back to start" size="sm" onClick={() => seek(0)} />
              <IconButton icon={state.playing ? PauseIcon : PlayIcon} label={state.playing ? 'Pause' : 'Play'} size="sm" onClick={() => setState((st) => ({ ...st, playing: !st.playing, t: !st.playing && st.t >= n - 1 ? 0 : st.t }))} data-testid="play-button" />
              <span className="ss-num ss-run-time" aria-live="off">
                {fmt.t(r.t[state.t] ?? 0)} / {fmt.t(r.t[n - 1] ?? 0)}
              </span>
              <Slider aria-label="Time" min={0} max={Math.max(0, n - 1)} step={1} value={state.t} onChange={(v: number) => seek(v)} style={{ width: 220 }} data-testid="scrubber" />
              <Segmented
                label="Playback speed"
                value={String(state.speed)}
                onChange={(v) => setState((st) => ({ ...st, speed: Number(v) }))}
                segments={[
                  { value: '0.5', label: '½×' },
                  { value: '1', label: '1×' },
                  { value: '3', label: '3×' },
                ]}
              />
            </div>
            {state.ms !== undefined && (
              <span className="ss-small ss-muted ss-num" title="Simulation time in this browser">
                <GaugeIcon size={12} /> {Math.round(state.ms)} ms
              </span>
            )}
          </>
        )}
        <div className="ss-spacer" />
        {extraActions}
      </div>
      {scenario?.description && !r && <p className="ss-small ss-muted" style={{ padding: '0 12px 8px' }}>{scenario.description}</p>}

      {state.error && (
        <div style={{ padding: '0 12px 12px' }}>
          <Alert
            tone="danger"
            title={state.error.message}
            description={
              state.error.issues?.length ? (
                <ul className="ss-issue-list">
                  {state.error.issues.slice(0, 8).map((i, k) => (
                    <li key={k}>
                      {i.message}{' '}
                      {i.nodeIds?.[0] && onFocusNode && (
                        <button className="ss-linkbtn" onClick={() => onFocusNode(i.nodeIds![0])}>
                          show
                        </button>
                      )}
                    </li>
                  ))}
                </ul>
              ) : undefined
            }
          />
        </div>
      )}

      {r && s && charts && (
        <div className="ss-run-body">
          <div className="ss-run-summary" data-testid="run-summary">
            <Stat label="Availability" value={fmt.avail(s.availability)} ok={okAvail} target={slos ? `≥ ${fmt.avail(slos.availability)}` : undefined} />
            <Stat label="p99" value={fmt.ms(s.p99Ms)} ok={okP99} target={slos ? `≤ ${fmt.ms(slos.p99Ms)}` : undefined} />
            <Stat label="Worst second p99" value={fmt.ms(s.p99WorstMs)} />
            <Stat label="Stale reads" value={fmt.pct(s.staleReadRatio, 2)} ok={okStale} target={slos?.maxStaleReadRatio !== undefined ? `≤ ${fmt.pct(slos.maxStaleReadRatio, 1)}` : undefined} />
            <Stat label="Writes lost" value={fmt.pct(s.dataLossRatio, 3)} ok={okLoss} target={slos?.maxDataLossRatio !== undefined ? `≤ ${fmt.pct(slos.maxDataLossRatio, 2)}` : undefined} />
            <Stat label="Queue lag" value={`${s.maxQueueLagSec.toFixed(1)} s`} ok={okLag} target={slos?.maxQueueLagSec !== undefined ? `≤ ${slos.maxQueueLagSec} s` : undefined} />
            <Stat label="Cost" value={`${fmt.usd(s.monthlyCostUsd)}/mo`} />
            <Stat label="Retry amplification" value={`${s.retryAmplification.toFixed(2)}×`} ok={s.retryAmplification > 1.5 ? false : null} />
          </div>
          <div className="ss-run-charts">
            <TimeChart
              title="Throughput"
              testId="chart-throughput"
              xs={r.t}
              t={state.t}
              onSeek={seek}
              yFmt={fmt.n}
              events={events}
              series={[
                { label: 'offered', values: r.overall.offered, color: 'var(--ss-subtle)', dashed: true },
                { label: 'served', values: r.overall.good, color: 'var(--kui-chart-1)', fill: true },
              ]}
            />
            <TimeChart
              title="Latency"
              testId="chart-latency"
              xs={r.t}
              t={state.t}
              onSeek={seek}
              yFmt={fmt.ms}
              events={events}
              threshold={slos ? { value: slos.p99Ms, label: `SLO ${fmt.ms(slos.p99Ms)}` } : undefined}
              series={[
                { label: 'p50', values: r.overall.p50, color: 'var(--kui-chart-2)' },
                { label: 'p99', values: r.overall.p99, color: 'var(--kui-chart-1)' },
              ]}
            />
            <TimeChart
              title="Success rate"
              testId="chart-availability"
              xs={r.t}
              t={state.t}
              onSeek={seek}
              yFmt={(v) => fmt.pct(v, v > 0.999 ? 2 : 1)}
              events={events}
              min={Math.min(0.9, Math.floor(charts.minAvail * 20) / 20)}
              max={1}
              threshold={slos ? { value: slos.availability, label: `SLO ${fmt.avail(slos.availability)}` } : undefined}
              series={[{ label: 'success', values: charts.avail, color: 'var(--kui-chart-3)', fill: true }]}
            />
            <TimeChart title="Cost rate" xs={r.t} t={state.t} onSeek={seek} yFmt={(v) => fmt.usd(v)} events={events} series={[{ label: 'cost', values: r.costPerMonth, color: 'var(--kui-chart-4)' }]} />
          </div>
          <div className="ss-run-side">
            <div className="ss-section-title">What happened</div>
            <ul className="ss-timeline" data-testid="timeline">
              {events.length === 0 && r.bottlenecks.length === 0 && <li className="ss-muted ss-small">Nothing notable. Everything held.</li>}
              {[...events.map((e) => ({ t: e.t, text: e.label, kind: e.kind, nodeId: e.nodeId })), ...bottleneckSpans(r.bottlenecks).map((b) => ({ t: b.t0, text: `${nodeLabel(b.nodeId)}: ${b.reason}${b.t1 > b.t0 + 1 ? ` (until ${fmt.t(b.t1)})` : ''}`, kind: 'bottleneck', nodeId: b.nodeId }))]
                .sort((a, b) => a.t - b.t)
                .slice(0, 40)
                .map((e, i) => (
                  <li key={i} className={`ss-tl-${e.kind}`}>
                    <button
                      className="ss-tl-btn"
                      onClick={() => {
                        const idx = r.t.findIndex((x) => x >= e.t);
                        seek(idx < 0 ? 0 : idx);
                        if (e.nodeId) onFocusNode?.(e.nodeId);
                      }}
                    >
                      <span className="ss-num ss-tl-t">{fmt.t(e.t)}</span>
                      <span className="ss-tl-kind">{e.kind}</span>
                      <span className="ss-tl-text">{e.text}</span>
                    </button>
                  </li>
                ))}
            </ul>
            {r.warnings.length > 0 && (
              <div className="ss-stack ss-small" style={{ ['--gap' as string]: '4px', marginTop: 10 }}>
                <div className="ss-section-title">Warnings</div>
                {r.warnings.map((w) => (
                  <span key={w} className="ss-warn">
                    {w}
                  </span>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
      {!r && !state.error && (
        <div className="ss-run-empty ss-muted">
          <RotateCcwIcon size={16} />
          <span>Pick a scenario and press Run. The engine is deterministic: the same design, scenario and seed always give the same numbers, here and on the grader.</span>
        </div>
      )}
    </section>
  );
}

function Stat({ label, value, ok, target }: { label: string; value: string; ok?: boolean | null; target?: string }) {
  return (
    <div className={`ss-stat ${ok === false ? 'is-bad' : ok === true ? 'is-ok' : ''}`}>
      <span className="ss-stat-label">{label}</span>
      <span className="ss-stat-value ss-num">
        {ok === false && <span aria-label="misses the target">✕ </span>}
        {ok === true && <span aria-label="meets the target">✓ </span>}
        {value}
      </span>
      {target && <span className="ss-stat-target ss-num">{target}</span>}
    </div>
  );
}

/** One row per stretch of trouble on a node, not one per second. */
function bottleneckSpans(bs: SimResult['bottlenecks']) {
  const sorted = [...bs].sort((a, b) => (a.nodeId === b.nodeId ? a.t - b.t : a.nodeId < b.nodeId ? -1 : 1));
  const spans: { nodeId: string; t0: number; t1: number; reason: string }[] = [];
  for (const b of sorted) {
    const last = spans[spans.length - 1];
    if (last && last.nodeId === b.nodeId && b.t - last.t1 <= 3) last.t1 = b.t;
    else spans.push({ nodeId: b.nodeId, t0: b.t, t1: b.t, reason: b.reason });
  }
  return spans.sort((a, b) => a.t0 - b.t0).slice(0, 16);
}
