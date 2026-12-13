'use client';
import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ReactFlow,
  ReactFlowProvider,
  Background,
  Controls,
  MiniMap,
  Handle,
  Position,
  BaseEdge,
  EdgeLabelRenderer,
  getBezierPath,
  useReactFlow,
  useViewport,
  NodeResizer,
  type Node,
  type Edge,
  type NodeProps,
  type EdgeProps,
  type NodeChange,
  type EdgeChange,
  type Connection,
  type OnSelectionChangeParams,
  type FitViewOptions,
} from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import type * as Y from 'yjs';
import type { Design, DesignNode, Group, NodeKind, SimResult, EdgeKind } from '@syssim/schema';
import { KIND_META, fmt, utilBand } from '@/lib/client/nodeMeta';
import { edit, type PresenceUser } from '@/lib/client/doc';
import './canvas.css';

export interface Overlay {
  result: SimResult;
  t: number;
  playing: boolean;
}

export interface Selection {
  nodes: string[];
  edges: string[];
  groups: string[];
}

interface Props {
  doc: Y.Doc;
  design: Design;
  readOnly: boolean;
  overlay: Overlay | null;
  issues?: { nodeIds: string[]; severity: string }[];
  presence?: PresenceUser[];
  onSelection?: (s: Selection) => void;
  onCursor?: (p: { x: number; y: number } | null) => void;
  focusNodeId?: string | null;
  /** Whether the person has added something themselves; the view then never jumps to fit. */
  isEdited?: () => boolean;
  onEdit?: () => void;
  highlight?: string[];
}

type NodeData = {
  node: DesignNode;
  stats: { util?: number; rps?: number; err?: number; down?: boolean; hit?: number; lag?: number; queue?: number; instances?: number } | null;
  issue: 'error' | 'warning' | null;
  remote: { name: string; color: string }[];
  highlighted: boolean;
};
type GroupData = { group: Group; remote: { name: string; color: string }[]; readOnly: boolean };
type EdgeData = { kind: EdgeKind; rps?: number; err?: number; playing: boolean; classes?: string[] };

function summary(n: DesignNode): string {
  const c = n.config as Record<string, number | string | boolean>;
  switch (n.kind) {
    case 'client':
      return `${fmt.n(Number(c.rps ?? 0))} rps · ${Math.round(Number(c.readRatio ?? 0.8) * 100)}% reads`;
    case 'service':
      return `${c.autoscale ? `${c.minInstances}–${c.maxInstances}` : c.instances ?? 2} × ${c.vcpu ?? 2} vCPU${c.circuitBreaker ? ' · breaker' : ''}`;
    case 'worker':
      return `${c.instances ?? 2} × ${c.concurrency ?? 8} · ${c.processingMs ?? 50} ms`;
    case 'cache':
      return `${c.clusterNodes ?? 1} × ${c.memoryGB ?? 8} GB${Number(c.replicas) ? ` · ${c.replicas} replicas` : ''}`;
    case 'sql':
      return `${c.instanceSize ?? 'medium'} · ${c.readReplicas ?? 0} replicas${Number(c.shards) > 1 ? ` · ${c.shards} shards` : ''}`;
    case 'nosql':
      return `${c.partitions ?? 8} partitions · RF ${c.replicationFactor ?? 3} · ${String(c.consistency ?? 'quorum').toUpperCase()}`;
    case 'queue':
      return `${c.partitions ?? 4} partitions`;
    case 'search':
      return `${c.shards ?? 3} shards × ${Number(c.replicas ?? 1) + 1} copies`;
    case 'external_api':
      return `${c.latencyMs ?? 120} ms · limit ${fmt.n(Number(c.rateLimitRps ?? 1000))}/s`;
    case 'lb':
      return `health check ${c.healthCheckIntervalSec ?? 5}s`;
    case 'dns':
      return String(c.policy ?? 'geo');
    case 'cdn':
      return `${c.cacheStatic === false ? '' : 'static'}${c.cacheApiReads ? ' + API reads' : ''} · TTL ${c.ttlSec ?? 3600}s`;
    case 'gateway':
      return Number(c.rateLimitRps) > 0 ? `limit ${fmt.n(Number(c.rateLimitRps))}/s` : 'no rate limit';
    default:
      return '';
  }
}

const SysNode = memo(function SysNode({ data, selected }: NodeProps<Node<NodeData>>) {
  const { node, stats, issue, remote, highlighted } = data;
  const meta = KIND_META[node.kind];
  const Icon = meta.icon;
  const band = stats ? utilBand(stats.util, stats.down, stats.err) : null;
  const util = stats?.util;
  return (
    <div
      className={`ss-node ${selected ? 'is-selected' : ''} ${highlighted ? 'is-highlighted' : ''} ${band ? `band-${band.key}` : ''} ${issue ? `has-${issue}` : ''}`}
      style={remote[0] ? { ['--remote' as string]: remote[0].color } : undefined}
      data-testid={`node-${node.id}`}
    >
      <Handle type="target" position={Position.Left} className="ss-handle" />
      <div className="ss-node-head">
        <span className="ss-node-icon" aria-hidden>
          <Icon size={14} />
        </span>
        <span className="ss-node-label">{node.label || meta.label}</span>
        {issue && (
          <span className={`ss-node-issue ss-${issue === 'error' ? 'bad' : 'warn'}`} title={issue === 'error' ? 'Design error' : 'Warning'}>
            !
          </span>
        )}
      </div>
      <div className="ss-node-sub">{summary(node)}</div>
      {stats && (
        <div className="ss-node-stats">
          <div className={`ss-meter pattern-${band?.pattern}`} role="meter" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round((util ?? 0) * 100)} aria-label="Utilization">
            <div className="ss-meter-fill" style={{ width: `${Math.min(100, (util ?? 0) * 100)}%`, background: band?.color }} />
          </div>
          <div className="ss-node-nums ss-num">
            <span title="Utilization">{stats.down ? 'DOWN' : util !== undefined ? fmt.pct(util, 0) : ''}</span>
            <span title="Requests per second">{fmt.n(stats.rps ?? 0)}/s</span>
            {stats.err !== undefined && stats.err > 0.001 && <span className="ss-bad" title="Error rate">{fmt.pct(stats.err, stats.err < 0.1 ? 1 : 0)} err</span>}
            {stats.hit !== undefined && <span title="Hit rate">hit {fmt.pct(stats.hit, 0)}</span>}
            {stats.lag !== undefined && stats.lag > 0.05 && <span className="ss-warn" title="Replica lag">lag {stats.lag.toFixed(1)}s</span>}
            {stats.queue !== undefined && stats.queue > 0.5 && (node.kind === 'queue' || node.kind === 'worker') && <span title="Backlog">q {fmt.n(stats.queue)}</span>}
            {stats.instances !== undefined && (node.kind === 'service' || node.kind === 'worker') && <span title="Healthy instances">×{Math.round(stats.instances)}</span>}
          </div>
        </div>
      )}
      {remote.length > 0 && (
        <div className="ss-node-remote" style={{ background: remote[0].color }}>
          {remote.map((r) => r.name).join(', ')}
        </div>
      )}
      <Handle type="source" position={Position.Right} className="ss-handle" />
    </div>
  );
});

const GroupBox = memo(function GroupBox({ data, selected }: NodeProps<Node<GroupData>>) {
  const g = data.group;
  return (
    <div className={`ss-group ss-group-${g.kind} ${selected ? 'is-selected' : ''}`} data-testid={`group-${g.id}`}>
      <NodeResizer isVisible={selected && !data.readOnly} minWidth={160} minHeight={100} lineClassName="ss-resize-line" handleClassName="ss-resize-handle" />
      <div className="ss-group-label">
        {g.kind === 'region' ? `Region · ${g.region}` : `AZ ${g.az ?? '?'} · ${g.region}`}
        {g.label && g.label !== g.region ? ` · ${g.label}` : ''}
      </div>
    </div>
  );
});

const FlowEdge = memo(function FlowEdge(p: EdgeProps<Edge<EdgeData>>) {
  const [path, lx, ly] = getBezierPath({ sourceX: p.sourceX, sourceY: p.sourceY, targetX: p.targetX, targetY: p.targetY, sourcePosition: p.sourcePosition, targetPosition: p.targetPosition });
  const d = p.data!;
  const rps = d.rps ?? 0;
  const err = d.err ?? 0;
  const running = d.rps !== undefined;
  const width = running ? Math.min(6, 1.2 + Math.log10(1 + rps) * 0.8) : 1.5;
  const color = running && err > 0.05 ? 'var(--ss-bad)' : running && err > 0.005 ? 'var(--ss-warn)' : p.selected ? 'var(--kit-primary)' : 'var(--ss-edge)';
  const dash = d.kind === 'async' ? '6 4' : d.kind === 'replication' ? '2 4' : undefined;
  const count = running && rps > 0.5 ? Math.max(1, Math.min(5, Math.round(Math.log10(rps)))) : 0;
  const dur = d.kind === 'async' ? 2.4 : 1.4;
  return (
    <>
      <BaseEdge id={p.id} path={path} markerEnd={p.markerEnd} style={{ stroke: color, strokeWidth: width, strokeDasharray: dash }} interactionWidth={18} />
      {d.playing &&
        Array.from({ length: count }, (_, i) => (
          <circle key={i} r={2.6} className="ss-particle" fill={err > 0.05 ? 'var(--ss-bad)' : 'var(--kit-primary)'}>
            <animateMotion dur={`${dur}s`} repeatCount="indefinite" path={path} begin={`${-(i * dur) / count}s`} />
          </circle>
        ))}
      {(running || d.kind !== 'sync' || d.classes?.length) && (
        <EdgeLabelRenderer>
          <div className={`ss-edge-label ${err > 0.05 ? 'is-bad' : ''}`} style={{ transform: `translate(-50%, -50%) translate(${lx}px, ${ly}px)` }}>
            {d.kind !== 'sync' && <span className="ss-edge-kind">{d.kind}</span>}
            {d.classes?.length ? <span className="ss-edge-kind">{d.classes.join('+')}</span> : null}
            {running && <span className="ss-num">{fmt.n(rps)}/s{err > 0.001 ? ` · ${fmt.pct(err, 0)} err` : ''}</span>}
          </div>
        </EdgeLabelRenderer>
      )}
    </>
  );
});

const nodeTypes = { sys: SysNode, group: GroupBox };
const edgeTypes = { flow: FlowEdge };
const FIT: FitViewOptions = {
  padding: typeof window !== 'undefined' && window.innerWidth > 900 ? { top: '40px', right: '40px', bottom: '40px', left: '200px' } : { top: '40px', right: '24px', bottom: '90px', left: '24px' },
  maxZoom: 1,
};
const NODE_W = 196;
const NODE_H = 86;

function inferEdgeKind(design: Design, source: string, target: string): EdgeKind {
  const a = design.nodes.find((n) => n.id === source)?.kind;
  const b = design.nodes.find((n) => n.id === target)?.kind;
  if (b === 'queue') return 'async';
  if (a === 'sql' && b === 'sql') return 'replication';
  if (a === 'cdn') return 'origin';
  return 'sync';
}

/** The innermost box containing a point: drops a node into its region or AZ. */
function containerAt(groups: Group[], x: number, y: number, exclude?: string): Group | undefined {
  let best: Group | undefined;
  for (const g of groups) {
    if (g.id === exclude) continue;
    if (x >= g.x && x <= g.x + g.w && y >= g.y && y <= g.y + g.h) if (!best || g.w * g.h < best.w * best.h) best = g;
  }
  return best;
}

function CanvasInner(props: Props) {
  const { doc, design, readOnly, overlay, presence = [], issues = [], highlight = [] } = props;
  const rf = useReactFlow();
  const [drag, setDrag] = useState<Record<string, { x: number; y: number }>>({});
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const wrap = useRef<HTMLDivElement>(null);

  const t = overlay ? Math.min(overlay.t, overlay.result.t.length - 1) : 0;
  const issueBy = useMemo(() => {
    const m = new Map<string, 'error' | 'warning'>();
    for (const i of issues) for (const id of i.nodeIds) if (i.severity === 'error' || !m.has(id)) m.set(id, i.severity === 'error' ? 'error' : 'warning');
    return m;
  }, [issues]);
  const remoteBy = useMemo(() => {
    const m = new Map<string, { name: string; color: string }[]>();
    for (const u of presence) for (const id of u.selected ?? []) m.set(id, [...(m.get(id) ?? []), { name: u.name, color: u.color }]);
    return m;
  }, [presence]);
  const hl = useMemo(() => new Set(highlight), [highlight]);
  // Nodes are rebuilt from the doc on every change (presence, playback frames). Handing React Flow
  // the size it already measured keeps it from hiding and re-measuring each node on every rebuild.
  const [measured, setMeasured] = useState<Record<string, { width: number; height: number }>>({});

  const nodes: Node[] = useMemo(() => {
    const out: Node[] = [];
    // Biggest boxes first so smaller ones (AZs) draw above regions.
    const groups = [...design.groups].sort((a, b) => b.w * b.h - a.w * a.h);
    for (const g of groups) {
      const pos = drag[g.id] ?? { x: g.x, y: g.y };
      out.push({
        id: g.id,
        type: 'group',
        position: pos,
        data: { group: g, remote: remoteBy.get(g.id) ?? [], readOnly },
        style: { width: g.w, height: g.h },
        measured: measured[g.id],
        zIndex: g.kind === 'region' ? -2 : -1,
        selected: selected.has(g.id),
        draggable: !readOnly,
        selectable: true,
        ariaLabel: `${g.kind === 'region' ? 'Region' : 'Availability zone'} ${g.region}${g.az ? ' ' + g.az : ''}`,
      });
    }
    for (const n of design.nodes) {
      const s = overlay?.result.nodes[n.id];
      const stats = s
        ? { util: s.util[t], rps: s.rps[t], err: s.err[t], down: s.down[t] > 0.5, hit: s.hit?.[t], lag: s.lag?.[t], queue: s.queue[t], instances: s.instances[t] }
        : null;
      out.push({
        id: n.id,
        type: 'sys',
        position: drag[n.id] ?? { x: n.x, y: n.y },
        data: { node: n, stats, issue: issueBy.get(n.id) ?? null, remote: remoteBy.get(n.id) ?? [], highlighted: hl.has(n.id) } satisfies NodeData,
        selected: selected.has(n.id),
        draggable: !readOnly,
        connectable: !readOnly,
        width: NODE_W,
        measured: measured[n.id],
        ariaLabel: `${KIND_META[n.kind].label} ${n.label}${stats?.util !== undefined ? `, ${Math.round(stats.util * 100)}% utilized` : ''}${stats?.down ? ', down' : ''}`,
      });
    }
    return out;
  }, [design, drag, selected, overlay, t, issueBy, remoteBy, hl, readOnly, measured]);

  const edges: Edge[] = useMemo(
    () =>
      design.edges.map((e) => {
        const s = overlay?.result.edges[e.id];
        return {
          id: e.id,
          source: e.source,
          target: e.target,
          type: 'flow',
          selected: selected.has(e.id),
          data: { kind: e.kind, rps: s?.rps[t], err: s?.err[t], playing: !!overlay?.playing, classes: e.classes } satisfies EdgeData,
          markerEnd: { type: 'arrowclosed' as never, width: 16, height: 16, color: 'var(--ss-edge)' },
          ariaLabel: `${e.kind} call from ${e.source} to ${e.target}`,
        };
      }),
    [design.edges, overlay, t, selected],
  );

  const descendants = useCallback(
    (gid: string) => {
      const ids = new Set<string>();
      const walk = (id: string) => {
        for (const g of design.groups)
          if (g.parentId === id && !ids.has(g.id)) {
            ids.add(g.id);
            walk(g.id);
          }
        for (const n of design.nodes) if (n.parentId === id) ids.add(n.id);
      };
      walk(gid);
      return ids;
    },
    [design],
  );

  const dragStart = useRef<Map<string, { x: number; y: number }>>(new Map());

  const onNodesChange = useCallback(
    (changes: NodeChange[]) => {
      const nextSel = new Set(selected);
      let selChanged = false;
      const moves: Record<string, { x: number; y: number }> = {};
      for (const c of changes) {
        if (c.type === 'dimensions' && c.dimensions) {
          const d = c.dimensions;
          setMeasured((m) => (m[c.id]?.width === d.width && m[c.id]?.height === d.height ? m : { ...m, [c.id]: d }));
        } else if (c.type === 'select') {
          selChanged = true;
          if (c.selected) nextSel.add(c.id);
          else nextSel.delete(c.id);
        } else if (c.type === 'position' && c.position && !readOnly) {
          moves[c.id] = c.position;
          const g = design.groups.find((x) => x.id === c.id);
          if (g) {
            // Boxes carry their contents.
            if (!dragStart.current.has(c.id)) {
              dragStart.current.set(c.id, { x: g.x, y: g.y });
              for (const id of descendants(c.id)) {
                const o = design.nodes.find((n) => n.id === id) ?? design.groups.find((x) => x.id === id);
                if (o) dragStart.current.set(id, { x: o.x, y: o.y });
              }
            }
            const st = dragStart.current.get(c.id)!;
            const dx = c.position.x - st.x;
            const dy = c.position.y - st.y;
            for (const id of descendants(c.id)) {
              const o = dragStart.current.get(id);
              if (o) moves[id] = { x: o.x + dx, y: o.y + dy };
            }
          }
          if (c.dragging === false) {
            // Drop: write the final positions and the containing box.
            const all = { ...drag, ...moves };
            const list = Object.entries(all).map(([id, p]) => ({ id, ...p, kind: design.groups.some((g) => g.id === id) ? ('group' as const) : ('node' as const) }));
            edit.move(doc, list);
            for (const m of list) {
              if (m.kind === 'node') {
                const box = containerAt(design.groups, m.x + NODE_W / 2, m.y + NODE_H / 2);
                const cur = design.nodes.find((n) => n.id === m.id)?.parentId;
                if ((box?.id ?? undefined) !== cur && !dragStart.current.has(m.id)) edit.setNodeField(doc, m.id, 'parentId', box?.id);
              } else if (!dragStart.current.has(m.id) || m.id === c.id) {
                const g = design.groups.find((x) => x.id === m.id)!;
                const box = containerAt(design.groups, m.x + g.w / 2, m.y + 20, m.id);
                const ok = box && box.kind === 'region' && g.kind === 'az';
                if ((ok ? box.id : undefined) !== g.parentId) edit.setGroup(doc, g.id, { parentId: ok ? box.id : undefined });
              }
            }
            dragStart.current.clear();
            setDrag({});
            return;
          }
        } else if (c.type === 'dimensions' && c.resizing && c.dimensions && !readOnly) {
          const g = design.groups.find((x) => x.id === c.id);
          if (g) edit.setGroup(doc, g.id, { w: Math.max(120, Math.round(c.dimensions.width)), h: Math.max(80, Math.round(c.dimensions.height)) });
        } else if (c.type === 'remove' && !readOnly) {
          const isGroup = design.groups.some((g) => g.id === c.id);
          edit.remove(doc, isGroup ? { groups: [c.id] } : { nodes: [c.id] });
        }
      }
      if (Object.keys(moves).length) setDrag((d) => ({ ...d, ...moves }));
      if (selChanged) setSelected(nextSel);
    },
    [selected, readOnly, design, doc, drag, descendants],
  );

  const onEdgesChange = useCallback(
    (changes: EdgeChange[]) => {
      const next = new Set(selected);
      let ch = false;
      for (const c of changes) {
        if (c.type === 'select') {
          ch = true;
          if (c.selected) next.add(c.id);
          else next.delete(c.id);
        } else if (c.type === 'remove' && !readOnly) edit.remove(doc, { edges: [c.id] });
      }
      if (ch) setSelected(next);
    },
    [selected, readOnly, doc],
  );

  const onConnect = useCallback(
    (c: Connection) => {
      if (readOnly || !c.source || !c.target || c.source === c.target) return;
      edit.addEdge(doc, c.source, c.target, inferEdgeKind(design, c.source, c.target));
    },
    [doc, design, readOnly],
  );

  useEffect(() => {
    const groups = new Set(design.groups.map((g) => g.id));
    const nodeIds = new Set(design.nodes.map((n) => n.id));
    const edgeIds = new Set(design.edges.map((e) => e.id));
    props.onSelection?.({ nodes: [...selected].filter((x) => nodeIds.has(x)), edges: [...selected].filter((x) => edgeIds.has(x)), groups: [...selected].filter((x) => groups.has(x)) });
  }, [selected, design]); // eslint-disable-line react-hooks/exhaustive-deps

  // Selecting the focused node is state, so it happens during render; panning the view is the effect.
  const [focused, setFocused] = useState(props.focusNodeId);
  if (focused !== props.focusNodeId) {
    setFocused(props.focusNodeId);
    const fid = props.focusNodeId?.split(':')[0];
    if (fid && design.nodes.some((x) => x.id === fid)) setSelected(new Set([fid]));
  }
  useEffect(() => {
    if (!props.focusNodeId) return;
    const fid = props.focusNodeId.split(':')[0];
    const n = design.nodes.find((x) => x.id === fid);
    if (n) rf.setCenter(n.x + NODE_W / 2, n.y + NODE_H / 2, { zoom: Math.max(rf.getZoom(), 0.9), duration: 350 });
  }, [props.focusNodeId]); // eslint-disable-line react-hooks/exhaustive-deps

  // Fit the view once, when a design's existing content first shows up (it can arrive after mount
  // in live mode). Not when the person builds from an empty canvas: the view would slide out from
  // under their pointer mid-drag.
  const { onEdit, isEdited } = props;
  const fitted = useRef(false);
  const hasNodes = design.nodes.length > 0 || design.groups.length > 0;
  useEffect(() => {
    if (fitted.current || !hasNodes) return;
    fitted.current = true;
    if (isEdited?.()) return;
    const id = requestAnimationFrame(() => void rf.fitView(FIT));
    return () => cancelAnimationFrame(id);
  }, [hasNodes]); // eslint-disable-line react-hooks/exhaustive-deps

  const onDrop = useCallback(
    (ev: React.DragEvent) => {
      onEdit?.();
      const kind = ev.dataTransfer.getData('application/x-syssim-kind') as NodeKind;
      const box = ev.dataTransfer.getData('application/x-syssim-group');
      if (readOnly || (!kind && !box)) return;
      ev.preventDefault();
      const p = rf.screenToFlowPosition({ x: ev.clientX, y: ev.clientY });
      if (box) {
        const [gk, region] = box.split(':');
        const parent = gk === 'az' ? containerAt(design.groups.filter((g) => g.kind === 'region'), p.x, p.y) : undefined;
        const az = gk === 'az' ? (['a', 'b', 'c'] as const).find((a) => !design.groups.some((g) => g.parentId === parent?.id && g.az === a)) ?? 'a' : undefined;
        edit.addGroup(doc, { kind: gk as 'region' | 'az', label: '', region: (parent?.region ?? region) as Group['region'], az, parentId: parent?.id, x: Math.round(p.x - 40), y: Math.round(p.y - 20), w: gk === 'az' ? 460 : 900, h: gk === 'az' ? 520 : 640 });
        return;
      }
      const x = p.x - NODE_W / 2;
      const y = p.y - NODE_H / 2;
      const container = containerAt(design.groups, p.x, p.y);
      const id = edit.addNode(doc, kind, Math.round(x), Math.round(y), container?.id);
      setSelected(new Set([id]));
    },
    [doc, design.groups, readOnly, rf, onEdit],
  );

  const onMove = useCallback(
    (ev: React.PointerEvent) => {
      if (!props.onCursor) return;
      const p = rf.screenToFlowPosition({ x: ev.clientX, y: ev.clientY });
      props.onCursor({ x: Math.round(p.x), y: Math.round(p.y) });
    },
    [props, rf],
  );

  return (
    <div ref={wrap} className="ss-canvas" onDragOver={(e) => e.preventDefault()} onDrop={onDrop} onPointerMove={onMove} onPointerLeave={() => props.onCursor?.(null)}>
      <ReactFlow
        nodes={nodes}
        edges={edges}
        nodeTypes={nodeTypes}
        edgeTypes={edgeTypes}
        onNodesChange={onNodesChange}
        onEdgesChange={onEdgesChange}
        onConnect={onConnect}
        onSelectionChange={(_: OnSelectionChangeParams) => {}}
        minZoom={0.1}
        maxZoom={2}
        deleteKeyCode={readOnly ? null : ['Backspace', 'Delete']}
        multiSelectionKeyCode={['Meta', 'Control', 'Shift']}
        nodesFocusable
        edgesFocusable
        elevateNodesOnSelect={false}
        proOptions={{ hideAttribution: true }}
        snapToGrid
        snapGrid={[10, 10]}
        nodesDraggable={!readOnly}
        nodesConnectable={!readOnly}
        onlyRenderVisibleElements={design.nodes.length > 150}
      >
        <Background gap={20} size={1} color="var(--ss-grid)" />
        <Controls showInteractive={false} position="bottom-left" />
        {design.nodes.length > 10 && <MiniMap pannable zoomable position="bottom-right" className="ss-minimap" style={{ width: 150, height: 96 }} nodeColor={(n) => (n.type === 'group' ? 'transparent' : 'var(--kit-text-muted)')} nodeStrokeColor={(n) => (n.type === 'group' ? 'var(--kit-border)' : 'transparent')} />}
        <RemoteCursors presence={presence} />
      </ReactFlow>
    </div>
  );
}

function RemoteCursors({ presence }: { presence: PresenceUser[] }) {
  const vp = useViewport();
  return (
    <div className="ss-cursors" aria-hidden>
      {presence
        .filter((p) => p.cursor)
        .map((p) => (
          <div key={p.clientId} className="ss-cursor" style={{ transform: `translate(${p.cursor!.x * vp.zoom + vp.x}px, ${p.cursor!.y * vp.zoom + vp.y}px)`, ['--c' as string]: p.color }}>
            <svg width="16" height="16" viewBox="0 0 16 16">
              <path d="M1 1 L6 15 L8 9 L14 7 Z" style={{ fill: p.color }} stroke="white" strokeWidth="1" />
            </svg>
            <span>{p.name}</span>
          </div>
        ))}
    </div>
  );
}

export function Canvas(props: Props) {
  return (
    <ReactFlowProvider>
      <CanvasInner {...props} />
    </ReactFlowProvider>
  );
}

export { NODE_W, NODE_H };
