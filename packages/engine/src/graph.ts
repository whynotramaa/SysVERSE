import {
  type Design,
  type DesignEdge,
  type DesignNode,
  type EdgeKind,
  type Issue,
  type NodeConfigMap,
  type NodeKind,
  type Region,
  type RequestClass,
  REQUEST_CLASSES,
  withDefaults,
} from '@syssim/schema';
import { type ModelSet, regionRtt } from './models';

export const CLS = { read: 0, write: 1, static: 2 } as const;
export const NCLS = 3;
export const CLASS_NAMES: RequestClass[] = [...REQUEST_CLASSES];
export const ALL_MASK = 0b111;

export type Role = 'client' | 'split' | 'call' | 'sink' | 'queue';

export const ROLE: Record<NodeKind, Role> = {
  client: 'client',
  dns: 'split',
  cdn: 'split',
  lb: 'split',
  gateway: 'split',
  service: 'call',
  worker: 'call',
  cache: 'sink',
  sql: 'sink',
  nosql: 'sink',
  object_storage: 'sink',
  search: 'sink',
  external_api: 'sink',
  queue: 'queue',
};

export const DATASTORE_KINDS: NodeKind[] = ['sql', 'nosql', 'object_storage', 'search'];

/** Global, provider-run services: no region or AZ of yours can take them down. */
export const GLOBAL_KINDS: NodeKind[] = ['client', 'dns', 'cdn', 'external_api'];

/** Which edges each kind may have (source → allowed targets). */
const ALLOWED_TARGETS: Record<NodeKind, NodeKind[]> = {
  client: ['dns', 'cdn', 'lb', 'gateway', 'service', 'object_storage'],
  dns: ['cdn', 'lb', 'gateway', 'service'],
  cdn: ['lb', 'gateway', 'service', 'object_storage'],
  lb: ['lb', 'gateway', 'service'],
  gateway: ['lb', 'service'],
  service: ['lb', 'gateway', 'service', 'cache', 'sql', 'nosql', 'object_storage', 'queue', 'search', 'external_api'],
  worker: ['lb', 'service', 'cache', 'sql', 'nosql', 'object_storage', 'queue', 'search', 'external_api'],
  cache: [],
  sql: ['sql'],
  nosql: [],
  object_storage: [],
  queue: ['worker'],
  search: [],
  external_api: [],
};

export interface CNode {
  index: number;
  id: string;
  /** The design node this came from (clients fan out into one node per user region). */
  origId: string;
  /** Share of the original client's traffic (1 for everything else). */
  share: number;
  kind: NodeKind;
  label: string;
  role: Role;
  config: NodeConfigMap[NodeKind];
  region: Region;
  /** 'a' | 'b' | 'c', or 'spread' when the node sits in a region box (multi-AZ). */
  az: string;
  out: number[];
  in: number[];
}

export interface CEdge {
  index: number;
  id: string;
  origId: string;
  src: number;
  dst: number;
  kind: EdgeKind;
  protocol: 'http' | 'grpc';
  /** Bit mask of classes this edge carries (after defaults). */
  mask: number;
  /** One-way-and-back network time for a call over this edge, ms (client edges include the last mile). */
  netMs: number;
  crossRegion: boolean;
  /** Edge goes backwards in the evaluation order (cycle) and reads last tick's values. */
  lagged: boolean;
  /** The user picked the classes; no fallback routing may add more. */
  explicit: boolean;
}

export interface CompiledGraph {
  nodes: CNode[];
  edges: CEdge[];
  order: number[];
  byId: Map<string, number>;
  edgeById: Map<string, number>;
  issues: Issue[];
  hasErrors: boolean;
  /** sql follower index → leader index (from replication edges). */
  leaderOf: Int32Array;
  defaultRegion: Region;
}

const clsMask = (classes: readonly RequestClass[]) => classes.reduce((m, c) => m | (1 << CLS[c]), 0);

/** Classes an edge carries when the user did not say. */
function defaultMask(src: NodeKind, dst: NodeKind, kind: EdgeKind): number {
  if (kind === 'replication') return 0;
  if (kind === 'async' || dst === 'queue') return clsMask(['write']);
  switch (dst) {
    case 'cdn':
      return clsMask(['static']);
    case 'object_storage':
      return src === 'client' || src === 'cdn' ? clsMask(['static']) : clsMask(['static', 'write']);
    case 'search':
      return src === 'worker' ? clsMask(['write']) : clsMask(['read']);
    case 'cache':
    case 'sql':
    case 'nosql':
    case 'external_api':
      return clsMask(['read', 'write']);
    case 'worker':
      return ALL_MASK;
    default:
      return ALL_MASK;
  }
}

/** Preference of a split node's target for a class (higher wins). */
export function splitPreference(dst: NodeKind, cls: number): number {
  if (cls === CLS.static) return dst === 'cdn' || dst === 'object_storage' ? 2 : 1;
  return dst === 'cdn' || dst === 'object_storage' ? 0 : 2;
}

const MANAGED_REGIONAL: NodeKind[] = ['lb', 'gateway', 'queue', 'object_storage'];

function placement(
  node: DesignNode,
  groups: Map<string, Design['groups'][number]>,
  defaultRegion: Region,
): { region: Region; az: string; placed: boolean } {
  const g = node.parentId ? groups.get(node.parentId) : undefined;
  // Managed regional services (load balancers, gateways, queues, object storage) are
  // multi-AZ by construction, even outside a region box. Your own compute and stores
  // outside a box land in one AZ.
  if (!g) return { region: defaultRegion, az: MANAGED_REGIONAL.includes(node.kind) ? 'spread' : 'a', placed: false };
  if (g.kind === 'az') return { region: g.region, az: g.az ?? 'a', placed: true };
  return { region: g.region, az: 'spread', placed: true };
}

export function edgeNetMs(models: ModelSet, a: CNode, b: CNode, protocol: 'http' | 'grpc'): number {
  const n = models.network;
  const overhead = protocol === 'grpc' ? n.grpcOverheadMs : n.httpOverheadMs;
  if (a.kind === 'client') {
    if (b.kind === 'cdn') return n.cdnEdgeMs + n.clientLastMileMs * 0.5;
    if (b.kind === 'dns') return 0;
    return n.clientLastMileMs + regionRtt(models, a.region, b.region) + overhead;
  }
  if (a.kind === 'dns') return 0; // filled per origin at run time
  if (a.region !== b.region) return regionRtt(models, a.region, b.region) + overhead;
  if (a.az !== 'spread' && b.az !== 'spread' && a.az === b.az) return n.sameAzMs + overhead;
  return n.crossAzMs + overhead;
}

export interface CompileOptions {
  defaultRegion?: Region;
  maxNodes?: number;
  /** User geography that overrides every client's own (problems set this). */
  geo?: Partial<Record<Region, number>>;
}

export function compile(design: Design, models: ModelSet, opts: CompileOptions = {}): CompiledGraph {
  const issues: Issue[] = [];
  const defaultRegion = opts.defaultRegion ?? 'us-east';
  const groups = new Map(design.groups.map((g) => [g.id, g]));

  // Stable order: sort by id so equal designs with shuffled arrays compile identically.
  const srcNodes = [...design.nodes].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const srcEdges = [...design.edges].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));

  const byId = new Map<string, number>();
  const clones = new Map<string, number[]>();
  const nodes: CNode[] = [];
  let unplaced = 0;
  for (const n of srcNodes) {
    if (byId.has(n.id)) {
      issues.push({ id: `dup-node-${n.id}`, severity: 'error', message: `Two nodes share the id "${n.id}".`, nodeIds: [n.id], edgeIds: [] });
      continue;
    }
    const p = placement(n, groups, defaultRegion);
    if (!p.placed && !GLOBAL_KINDS.includes(n.kind)) unplaced++;
    const config = withDefaults(n.kind, n.config);
    if (n.kind === 'client') {
      const cc = config as NodeConfigMap['client'];
      const dist = opts.geo ?? cc.geo ?? { [cc.region]: 1 };
      const regions = (Object.keys(dist) as Region[]).filter((r) => (dist[r] ?? 0) > 0).sort();
      const total = regions.reduce((acc, r) => acc + (dist[r] ?? 0), 0);
      const list: number[] = [];
      for (const r of regions.length ? regions : [cc.region]) {
        const node: CNode = {
          index: nodes.length,
          id: regions.length > 1 ? `${n.id}@${r}` : n.id,
          origId: n.id,
          share: regions.length ? (dist[r] ?? 0) / total : 1,
          kind: 'client',
          label: regions.length > 1 ? `${n.label || 'Client'} (${r})` : n.label || 'Client',
          role: 'client',
          config,
          region: r,
          az: 'spread',
          out: [],
          in: [],
        };
        list.push(node.index);
        nodes.push(node);
      }
      clones.set(n.id, list);
      byId.set(n.id, list[0]);
      continue;
    }
    const node: CNode = {
      index: nodes.length,
      id: n.id,
      origId: n.id,
      share: 1,
      kind: n.kind,
      label: n.label || n.kind,
      role: ROLE[n.kind],
      config,
      region: p.region,
      az: GLOBAL_KINDS.includes(n.kind) ? 'spread' : p.az,
      out: [],
      in: [],
    };
    byId.set(n.id, node.index);
    nodes.push(node);
  }
  if (unplaced > 0) {
    issues.push({
      id: 'unplaced',
      severity: 'info',
      message: `${unplaced} node${unplaced === 1 ? ' is' : 's are'} outside any region or AZ box, so ${unplaced === 1 ? 'it is' : 'they are'} assumed to run in ${defaultRegion}, AZ a. An AZ failure there takes ${unplaced === 1 ? 'it' : 'them'} down.`,
      nodeIds: [],
      edgeIds: [],
    });
  }
  if (opts.maxNodes && nodes.length > opts.maxNodes) {
    issues.push({ id: 'too-many-nodes', severity: 'error', message: `This problem allows at most ${opts.maxNodes} nodes; the design has ${nodes.length}.`, nodeIds: [], edgeIds: [] });
  }

  const edges: CEdge[] = [];
  const edgeById = new Map<string, number>();
  const seenPair = new Set<string>();
  for (const e0 of srcEdges) {
   const sources = clones.get(e0.source) ?? [byId.get(e0.source)];
   for (const s of sources) {
    const e = sources.length > 1 ? { ...e0, id: `${e0.id}@${nodes[s ?? 0].region}` } : e0;
    const t = byId.get(e.target);
    if (s === undefined || t === undefined) {
      issues.push({ id: `dangling-${e.id}`, severity: 'error', message: 'A connection points at a node that no longer exists.', nodeIds: [], edgeIds: [e.id] });
      continue;
    }
    const a = nodes[s];
    const b = nodes[t];
    if (s === t) {
      issues.push({ id: `self-${e.id}`, severity: 'error', message: `"${a.label}" is connected to itself.`, nodeIds: [a.id], edgeIds: [e.id] });
      continue;
    }
    const pair = `${s}>${t}`;
    if (seenPair.has(pair)) {
      issues.push({ id: `dup-edge-${e.id}`, severity: 'warning', message: `"${a.label}" → "${b.label}" is connected twice; the extra edge is ignored.`, nodeIds: [a.id, b.id], edgeIds: [e.id] });
      continue;
    }
    seenPair.add(pair);
    let kind: EdgeKind = e.kind ?? 'sync';
    if (!ALLOWED_TARGETS[a.kind].includes(b.kind)) {
      issues.push({
        id: `bad-edge-${e.id}`,
        severity: 'error',
        message: `${KIND_LABEL[a.kind]} "${a.label}" can't send requests to ${KIND_LABEL[b.kind]} "${b.label}".${hintFor(a.kind, b.kind)}`,
        nodeIds: [a.id, b.id],
        edgeIds: [e.id],
      });
      continue;
    }
    if (a.kind === 'sql' && b.kind === 'sql') kind = 'replication';
    if (kind === 'replication' && !(a.kind === 'sql' && b.kind === 'sql')) {
      issues.push({ id: `repl-${e.id}`, severity: 'error', message: 'Replication edges connect one SQL database to another.', nodeIds: [a.id, b.id], edgeIds: [e.id] });
      continue;
    }
    if (kind === 'async' && b.kind !== 'queue') {
      issues.push({ id: `async-${e.id}`, severity: 'error', message: `An async publish needs a queue at the other end, not ${KIND_LABEL[b.kind]} "${b.label}".`, nodeIds: [a.id, b.id], edgeIds: [e.id] });
      continue;
    }
    if (b.kind === 'queue') kind = 'async';
    if (a.kind === 'cdn') kind = 'origin';
    const mask = e.classes && e.classes.length > 0 ? clsMask(e.classes) : defaultMask(a.kind, b.kind, kind);
    const edge: CEdge = {
      index: edges.length,
      id: e.id,
      origId: e0.id,
      src: s,
      dst: t,
      kind,
      protocol: e.protocol ?? 'http',
      mask,
      netMs: edgeNetMs(models, a, b, e.protocol ?? 'http'),
      crossRegion: a.kind !== 'client' && a.kind !== 'dns' && a.region !== b.region,
      lagged: false,
      explicit: !!(e.classes && e.classes.length > 0),
    };
    edgeById.set(e.id, edge.index);
    if (!edgeById.has(e0.id)) edgeById.set(e0.id, edge.index);
    edges.push(edge);
    a.out.push(edge.index);
    b.in.push(edge.index);
   }
  }

  // Replication: follower → leader.
  const leaderOf = new Int32Array(nodes.length).fill(-1);
  for (const e of edges) {
    if (e.kind === 'replication') {
      if (leaderOf[e.dst] !== -1) {
        issues.push({ id: `two-leaders-${nodes[e.dst].id}`, severity: 'error', message: `"${nodes[e.dst].label}" replicates from two leaders.`, nodeIds: [nodes[e.dst].id], edgeIds: [e.id] });
      }
      leaderOf[e.dst] = e.src;
    }
  }

  // Evaluation order: DFS topological sort; back edges (cycles) read last tick's values.
  const order: number[] = [];
  const state = new Uint8Array(nodes.length); // 0 new, 1 on stack, 2 done
  let cycleEdges = 0;
  const visit = (n: number) => {
    state[n] = 1;
    for (const ei of nodes[n].out) {
      const e = edges[ei];
      if (e.kind === 'replication') continue;
      if (state[e.dst] === 1) {
        e.lagged = true;
        cycleEdges++;
      } else if (state[e.dst] === 0) visit(e.dst);
    }
    state[n] = 2;
    order.push(n);
  };
  // Start from sources (no inbound), then anything left over.
  for (const n of nodes) if (n.in.filter((ei) => edges[ei].kind !== 'replication').length === 0 && state[n.index] === 0) visit(n.index);
  for (const n of nodes) if (state[n.index] === 0) visit(n.index);
  order.reverse();
  // Followers before leaders so forwarded writes are seen (lag one tick otherwise is fine too).
  if (cycleEdges > 0) {
    issues.push({
      id: 'cycle',
      severity: 'warning',
      message: `The graph has ${cycleEdges} loop${cycleEdges === 1 ? '' : 's'}. Traffic around a loop is fed back one tick (100 ms) late, and a loop that amplifies traffic stops the run.`,
      nodeIds: [],
      edgeIds: edges.filter((e) => e.lagged).map((e) => e.id),
    });
  }

  validateRouting(nodes, edges, issues);
  return {
    nodes,
    edges,
    order,
    byId,
    edgeById,
    issues,
    hasErrors: issues.some((i) => i.severity === 'error'),
    leaderOf,
    defaultRegion,
  };
}

export const KIND_LABEL: Record<NodeKind, string> = {
  client: 'Client',
  dns: 'DNS',
  cdn: 'CDN',
  lb: 'Load balancer',
  gateway: 'API gateway',
  service: 'Service',
  cache: 'Cache',
  sql: 'SQL database',
  nosql: 'NoSQL store',
  object_storage: 'Object storage',
  queue: 'Queue',
  worker: 'Worker',
  search: 'Search index',
  external_api: 'External API',
};

function hintFor(a: NodeKind, b: NodeKind): string {
  if (a === 'client' && DATASTORE_KINDS.concat(['cache']).includes(b)) return ' Put a service in front of it.';
  if (b === 'worker') return ' Workers consume from a queue.';
  if (a === 'queue') return ' A queue feeds workers.';
  if (b === 'client') return ' Clients only send traffic.';
  return '';
}

/** Split-node eligible edges for a class, honouring preference (static → CDN etc). */
export function eligibleSplit(nodes: CNode[], edges: CEdge[], n: CNode, cls: number): number[] {
  let best = -1;
  const out: number[] = [];
  for (const ei of n.out) {
    const e = edges[ei];
    if (!(e.mask & (1 << cls))) continue;
    const pref = splitPreference(nodes[e.dst].kind, cls);
    if (pref > best) {
      best = pref;
      out.length = 0;
    }
    if (pref === best) out.push(ei);
  }
  if (out.length > 0 && best > 0) return out;
  // Fallback: a CDN proxies classes nothing else carries (unless the user restricted the edge).
  if (out.length === 0) {
    for (const ei of n.out) {
      const e = edges[ei];
      if (e.kind === 'replication' || e.explicit) continue;
      if (n.kind === 'cdn' || nodes[e.dst].kind === 'cdn') out.push(ei);
    }
  }
  return out.length > 0 ? out : [];
}

function validateRouting(nodes: CNode[], edges: CEdge[], issues: Issue[]) {
  const hasClient = nodes.some((n) => n.kind === 'client');
  if (nodes.length > 0 && !hasClient) {
    issues.push({ id: 'no-client', severity: 'error', message: 'Nothing generates traffic. Add a Client node.', nodeIds: [], edgeIds: [] });
  }

  // Which classes reach each node (propagate from clients through eligible routing).
  const reach = new Uint8Array(nodes.length);
  for (const n of nodes) {
    if (n.kind !== 'client') continue;
    const cfg = n.config as NodeConfigMap['client'];
    let m = 0;
    if (cfg.readRatio > 0 && cfg.staticRatio < 1) m |= 1 << CLS.read;
    if (cfg.readRatio < 1 && cfg.staticRatio < 1) m |= 1 << CLS.write;
    if (cfg.staticRatio > 0) m |= 1 << CLS.static;
    reach[n.index] = m;
  }
  let changed = true;
  let guard = 0;
  while (changed && guard++ < nodes.length + 2) {
    changed = false;
    for (const n of nodes) {
      const m = reach[n.index];
      if (!m) continue;
      for (let c = 0; c < NCLS; c++) {
        if (!(m & (1 << c))) continue;
        const targets =
          n.role === 'split' || n.role === 'client'
            ? eligibleSplit(nodes, edges, n, c)
            : n.out.filter((ei) => edges[ei].mask & (1 << c));
        for (const ei of targets) {
          const d = edges[ei].dst;
          const before = reach[d];
          const add = edges[ei].kind === 'async' ? 1 << CLS.write : 1 << c;
          reach[d] |= add;
          if (nodes[d].kind === 'queue') {
            // Consumers see what the queue holds.
            for (const qe of nodes[d].out) {
              const wb = reach[edges[qe].dst];
              reach[edges[qe].dst] |= add;
              if (reach[edges[qe].dst] !== wb) changed = true;
            }
          }
          if (reach[d] !== before) changed = true;
        }
      }
    }
  }

  for (const n of nodes) {
    const m = reach[n.index];
    if (n.kind !== 'client' && m === 0 && n.in.length === 0) {
      issues.push({ id: `orphan-${n.id}`, severity: 'warning', message: `"${n.label}" isn't connected to anything that sends it traffic.`, nodeIds: [n.id], edgeIds: [] });
      continue;
    }
    if (n.role === 'client' || n.role === 'split') {
      for (let c = 0; c < NCLS; c++) {
        if (!(m & (1 << c))) continue;
        if (eligibleSplit(nodes, edges, n, c).length === 0) {
          issues.push({
            id: `noroute-${n.id}-${c}`,
            severity: 'error',
            message: `"${n.label}" receives ${CLASS_NAMES[c]} requests but has no connection that carries them.`,
            nodeIds: [n.id],
            edgeIds: [],
          });
        }
      }
    }
    if (n.kind === 'queue' && n.out.length === 0 && m !== 0) {
      issues.push({ id: `noconsumer-${n.id}`, severity: 'error', message: `Queue "${n.label}" has no worker consuming it, so messages pile up forever.`, nodeIds: [n.id], edgeIds: [] });
    }
    if (n.kind === 'service' && m & (1 << CLS.write)) {
      const writesSomewhere = n.out.some((ei) => {
        const e = edges[ei];
        const dk = nodes[e.dst].kind;
        return e.mask & (1 << CLS.write) && dk !== 'cache' && dk !== 'external_api';
      });
      if (!writesSomewhere) {
        issues.push({ id: `nowrite-${n.id}`, severity: 'warning', message: `"${n.label}" accepts writes but nothing downstream stores them.`, nodeIds: [n.id], edgeIds: [] });
      }
    }
    if (n.kind === 'sql') {
      const cfg = n.config as NodeConfigMap['sql'];
      if (cfg.shards > 1 && cfg.shardKey === 'none') {
        issues.push({ id: `noshardkey-${n.id}`, severity: 'warning', message: `"${n.label}" has ${cfg.shards} shards but no shard key; it's treated as hash(id).`, nodeIds: [n.id], edgeIds: [] });
      }
    }
    if (n.kind === 'service') {
      const cfg = n.config as NodeConfigMap['service'];
      if (cfg.autoscale && cfg.minInstances > cfg.maxInstances) {
        issues.push({ id: `minmax-${n.id}`, severity: 'error', message: `"${n.label}" has min instances above max.`, nodeIds: [n.id], edgeIds: [] });
      }
    }
  }
}

/** Design-only validation (no models needed for callers that only want issues). */
export function designIssues(design: Design, models: ModelSet, opts?: { maxNodes?: number; defaultRegion?: Region }): Issue[] {
  return compile(design, models, opts).issues;
}

export type { DesignEdge, DesignNode };
