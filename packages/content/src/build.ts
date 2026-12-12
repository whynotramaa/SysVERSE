import type { Design, NodeKind, Region, NodeConfigMap } from '@syssim/schema';

type Cfg<K extends NodeKind> = Partial<NodeConfigMap[K]>;

/**
 * Small fluent builder so reference designs read like the diagram they describe.
 * Positions are laid out on a grid per region so the design opens tidy in the editor.
 */
export class DesignBuilder {
  private d: Design = { schemaVersion: 1, nodes: [], edges: [], groups: [] };
  private col = new Map<string, number>();
  private edgeN = 0;
  private regionX = new Map<string, number>();

  region(id: string, region: Region): string {
    const x = 380 + this.regionX.size * 1200;
    this.regionX.set(id, x);
    this.d.groups.push({ id, kind: 'region', label: region, region, x, y: -60, w: 1100, h: 760 });
    return id;
  }

  /** Add a node. `col` is the left-to-right stage, which drives layout. */
  node<K extends NodeKind>(id: string, kind: K, label: string, config: Cfg<K> = {}, opts: { in?: string; col?: number } = {}): string {
    const col = opts.col ?? 0;
    const key = `${opts.in ?? 'global'}:${col}`;
    const row = this.col.get(key) ?? 0;
    this.col.set(key, row + 1);
    const ox = opts.in ? (this.regionX.get(opts.in) ?? 0) + 40 : 0;
    this.d.nodes.push({ id, kind, label, x: ox + col * 210, y: row * 130, parentId: opts.in, config: config as Record<string, unknown> });
    return id;
  }

  link(source: string, target: string, kind: 'sync' | 'async' | 'replication' | 'origin' = 'sync', classes?: ('read' | 'write' | 'static')[]): this {
    this.d.edges.push({ id: `e${++this.edgeN}`, source, target, kind, protocol: 'http', classes });
    return this;
  }

  done(): Design {
    return structuredClone(this.d);
  }
}

/** Instances needed so a service sits near `util` at `rps` (keeps reference designs honest). */
export function instancesFor(rps: number, cpuMs: number, vcpu: number, util = 0.55): number {
  return Math.max(2, Math.ceil((rps * cpuMs) / (1000 * vcpu * util)));
}

/** Levels from [baseRps, budget, referenceCost] rows. */
export function levelsOf(rows: [number, number, number?][], unit = 'rps') {
  const fmt = (n: number) => (n >= 1_000_000 ? `${n / 1_000_000}M` : n >= 1000 ? `${n / 1000}k` : String(n)) + ' ' + unit;
  return rows.map(([baseRps, budgetUsdMonth, referenceCostUsd], i) => ({ level: i + 1, label: fmt(baseRps), baseRps, budgetUsdMonth, referenceCostUsd, hiddenScenarios: true }));
}

/** An autoscaling service sized for `rps` with headroom for a 2x surge. */
export function svc(rps: number, cpuMs: number, extra: Partial<NodeConfigMap['service']> = {}, opts: { writeShare?: number; baseUtil?: number } = {}): Partial<NodeConfigMap['service']> {
  const vcpu = extra.vcpu ?? 4;
  // Writes cost 1.5x the CPU of a read in the engine's service model.
  const eff = cpuMs * (1 + 0.5 * (opts.writeShare ?? 0.1));
  // Floor at 40% so a 2x surge lands near 80% while autoscaling warms up.
  const base = instancesFor(rps, eff, vcpu, opts.baseUtil ?? 0.4);
  return {
    vcpu,
    cpuMsPerRequest: cpuMs,
    instances: base,
    autoscale: true,
    minInstances: base,
    maxInstances: Math.min(2000, instancesFor(rps * 4, eff, vcpu, 0.6)),
    targetUtilization: 0.6,
    ...extra,
  };
}

/** Workers sized so `msgRate` uses about half their slots, counting time spent waiting downstream. */
export function wrk(msgRate: number, processingMs: number, concurrency: number, extra: Partial<NodeConfigMap['worker']> = {}, downstreamMs = 0): Partial<NodeConfigMap['worker']> {
  // A message holds a slot for its processing plus every downstream call it makes.
  const perInstance = (concurrency * 1000) / (processingMs + 0.5 + downstreamMs);
  const instances = Math.max(2, Math.ceil(msgRate / (perInstance * 0.5)));
  return { instances, processingMs, concurrency, autoscale: true, maxInstances: Math.min(2000, instances * 4), timeoutMs: Math.max(1000, processingMs * 5), retries: 3, backoff: 'exponential', ...extra };
}
