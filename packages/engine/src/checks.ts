import type { Check, CheckOutcome, Design, NodeConfigMap, NodeKind, RequestClass } from '@syssim/schema';
import { compile, eligibleSplit, CLS, NCLS, DATASTORE_KINDS, type CompiledGraph, type CNode } from './graph';
import { MODELS_V1, type ModelSet } from './models';

/**
 * Which edges a request of class `cls` can travel, following the same routing rules the
 * simulator uses (split nodes pick among eligible targets, callers call every eligible edge,
 * queues hand writes to their workers).
 */
function classEdges(g: CompiledGraph, cls: number): Set<number> {
  const out = new Set<number>();
  for (const n of g.nodes) {
    let list: number[];
    if (n.role === 'client' || n.role === 'split') list = eligibleSplit(g.nodes, g.edges, n, cls);
    else if (n.role === 'queue') list = n.out;
    else list = n.out.filter((ei) => g.edges[ei].mask & (1 << cls));
    for (const ei of list) {
      if (g.edges[ei].kind !== 'replication') out.add(ei);
    }
  }
  return out;
}

/** Async edges carry writes onward into the queue whatever the class. */
function follow(g: CompiledGraph, cls: number, start: number[], skip: (n: CNode) => boolean): Set<number> {
  const edgesC = classEdges(g, cls);
  const edgesW = cls === CLS.write ? edgesC : classEdges(g, CLS.write);
  const seen = new Set<number>(start);
  const stack = [...start];
  while (stack.length) {
    const ni = stack.pop()!;
    const n = g.nodes[ni];
    for (const ei of n.out) {
      const e = g.edges[ei];
      // Only writes travel async (publish, then a worker consumes); reads never pass a queue.
      const asyncOk = cls === CLS.write && ((e.kind === 'async' && edgesW.has(ei)) || (n.kind === 'queue' && edgesW.has(ei)));
      const ok = (edgesC.has(ei) && e.kind !== 'async' && n.kind !== 'queue') || asyncOk;
      if (!ok) continue;
      if (seen.has(e.dst)) continue;
      if (skip(g.nodes[e.dst])) continue;
      seen.add(e.dst);
      stack.push(e.dst);
    }
  }
  return seen;
}

/** Nodes that can still reach a node of `targets` (reverse BFS over the same edges). */
function canReach(g: CompiledGraph, cls: number, targets: Set<number>): Set<number> {
  const edgesC = classEdges(g, cls);
  const edgesW = classEdges(g, CLS.write);
  const seen = new Set<number>(targets);
  const stack = [...targets];
  while (stack.length) {
    const ni = stack.pop()!;
    for (const ei of g.nodes[ni].in) {
      const e = g.edges[ei];
      const viaQueue = e.kind === 'async' || g.nodes[e.src].kind === 'queue';
      if (!(viaQueue ? cls === CLS.write && edgesW.has(ei) : edgesC.has(ei))) continue;
      if (!seen.has(e.src)) {
        seen.add(e.src);
        stack.push(e.src);
      }
    }
  }
  return seen;
}

const clientsOf = (g: CompiledGraph) => g.nodes.filter((n) => n.kind === 'client').map((n) => n.index);

/** Whether a node survives losing one machine / AZ on its own. */
export function isRedundant(n: CNode): { ok: boolean; why: string } {
  switch (n.kind) {
    case 'service': {
      const c = n.config as NodeConfigMap['service'];
      const min = c.autoscale ? Math.max(c.minInstances, 1) : c.instances;
      return min >= 2 ? { ok: true, why: '' } : { ok: false, why: 'runs a single instance' };
    }
    case 'worker': {
      const c = n.config as NodeConfigMap['worker'];
      return c.instances >= 2 ? { ok: true, why: '' } : { ok: false, why: 'runs a single worker' };
    }
    case 'sql': {
      const c = n.config as NodeConfigMap['sql'];
      return c.readReplicas >= 1 ? { ok: true, why: '' } : { ok: false, why: 'has no replica to fail over to' };
    }
    case 'nosql': {
      const c = n.config as NodeConfigMap['nosql'];
      return c.replicationFactor >= 2 ? { ok: true, why: '' } : { ok: false, why: 'keeps one copy of each partition' };
    }
    case 'search': {
      const c = n.config as NodeConfigMap['search'];
      return c.replicas >= 1 ? { ok: true, why: '' } : { ok: false, why: 'has no replica shards' };
    }
    default:
      // Managed services (LB, DNS, CDN, gateway, queue, object storage) are redundant by construction;
      // caches fall back to the store; external APIs are outside your control.
      return { ok: true, why: '' };
  }
}

function compare(a: unknown, op: 'eq' | 'neq' | 'gte' | 'lte', b: number | string | boolean): boolean {
  switch (op) {
    case 'eq':
      return a === b;
    case 'neq':
      return a !== b;
    case 'gte':
      return typeof a === 'number' && typeof b === 'number' && a >= b;
    case 'lte':
      return typeof a === 'number' && typeof b === 'number' && a <= b;
  }
}

export function runChecks(design: Design, checks: Check[], models: ModelSet = MODELS_V1): CheckOutcome[] {
  const g = compile(design, models);
  const out: CheckOutcome[] = [];
  const kinds = (k: NodeKind[]) => g.nodes.filter((n) => k.includes(n.kind));
  for (const ch of checks) {
    let passed = true;
    let nodeIds: string[] = [];
    let message = ch.message;
    switch (ch.type) {
      case 'forbid_edge': {
        const bad = g.edges.filter((e) => g.nodes[e.src].kind === ch.from && g.nodes[e.dst].kind === ch.to);
        passed = bad.length === 0;
        nodeIds = bad.flatMap((e) => [g.nodes[e.src].origId, g.nodes[e.dst].origId]);
        break;
      }
      case 'require_kind': {
        const n = g.nodes.filter((x) => x.kind === ch.kind && x.kind !== 'client').length + (ch.kind === 'client' ? new Set(g.nodes.filter((x) => x.kind === 'client').map((x) => x.origId)).size : 0);
        passed = n >= ch.min;
        break;
      }
      case 'path_through': {
        const cls = CLS[ch.class as RequestClass];
        const through = new Set<NodeKind>(ch.throughAny);
        const reached = follow(g, cls, clientsOf(g), (n) => through.has(n.kind));
        // Cache-aside: a caller that also talks to one of the `through` kinds only reaches the
        // store on a miss, so that edge counts as guarded.
        const ce = classEdges(g, cls);
        const guards = (src: number) => g.nodes[src].out.some((ei) => ce.has(ei) && through.has(g.nodes[g.edges[ei].dst].kind));
        const hits = [...reached].filter(
          (i) => ch.toKinds.includes(g.nodes[i].kind) && g.nodes[i].in.some((ei) => ce.has(ei) && reached.has(g.edges[ei].src) && !guards(g.edges[ei].src)),
        );
        if (hits.length === 0) passed = true;
        else if (ch.orServiceFlag) {
          const onPath = canReach(g, cls, new Set(hits));
          const services = [...reached].filter((i) => onPath.has(i) && g.nodes[i].kind === 'service');
          const flagged = services.length > 0 && services.every((i) => (g.nodes[i].config as Record<string, unknown>)[ch.orServiceFlag!] === true);
          passed = flagged;
          if (!passed) nodeIds = services.filter((i) => (g.nodes[i].config as Record<string, unknown>)[ch.orServiceFlag!] !== true).map((i) => g.nodes[i].origId);
        } else {
          passed = false;
          nodeIds = hits.map((i) => g.nodes[i].origId);
        }
        break;
      }
      case 'no_spof': {
        const cls = CLS[ch.class as RequestClass];
        const reached = follow(g, cls, clientsOf(g), () => false);
        const stores = new Set([...reached].filter((i) => DATASTORE_KINDS.includes(g.nodes[i].kind)));
        // With no datastore (a stateless proxy), every node the request crosses is on the path.
        const onPath = stores.size > 0 ? canReach(g, cls, stores) : reached;
        const weak: string[] = [];
        for (const i of reached) {
          if (!onPath.has(i)) continue;
          const n = g.nodes[i];
          const r = isRedundant(n);
          if (!r.ok) {
            weak.push(`"${n.label}" ${r.why}`);
            nodeIds.push(n.origId);
          }
        }
        passed = weak.length === 0 && reached.size > 1;
        if (!passed && weak.length) message = `${ch.message} (${weak.slice(0, 3).join('; ')})`;
        break;
      }
      case 'multi_az': {
        for (const k of ch.kinds) {
          const list = kinds([k]);
          if (list.length === 0) continue;
          const spread = list.some((n) => n.az === 'spread');
          const azs = new Set(list.map((n) => `${n.region}-${n.az}`));
          if (!spread && azs.size < 2) {
            passed = false;
            nodeIds.push(...list.map((n) => n.origId));
          }
        }
        break;
      }
      case 'multi_region': {
        for (const k of ch.kinds) {
          const list = kinds([k]);
          const regions = new Set(list.map((n) => n.region));
          if (regions.size < ch.min) {
            passed = false;
            nodeIds.push(...list.map((n) => n.origId));
          }
        }
        break;
      }
      case 'config': {
        const list = kinds([ch.kind]);
        const ok = list.map((n) => compare((n.config as Record<string, unknown>)[ch.field], ch.op, ch.value));
        passed = list.length > 0 && (ch.scope === 'any' ? ok.some(Boolean) : ok.every(Boolean));
        nodeIds = list.filter((_, j) => !ok[j]).map((n) => n.origId);
        break;
      }
      case 'max_nodes': {
        passed = design.nodes.length <= ch.max;
        break;
      }
    }
    out.push({ id: ch.id, passed, severity: ch.severity, message, nodeIds: [...new Set(nodeIds)] });
  }
  return out;
}

export { NCLS };
