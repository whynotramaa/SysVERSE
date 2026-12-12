import type { Design, NodeConfigMap, Problem } from '@syssim/schema';
import { withDefaults } from '@syssim/schema';
import { simulate, levelScenarios } from '@syssim/engine';

/**
 * Capacity autosizer for reference designs (and the admin "size it for me" button).
 *
 * Topology stays the author's; only capacity knobs move. Each pass runs the visible
 * scenarios, reads every node's utilization, and scales capacity so the steady median
 * sits near `target` and the worst second of any visible scenario stays under `peakCap`.
 * Deterministic: same design, problem and level always give the same answer.
 */
export interface AutosizeOptions {
  target?: number;
  peakCap?: number;
  passes?: number;
}

const median = (xs: number[]) => {
  const s = xs.filter((x) => Number.isFinite(x)).sort((a, b) => a - b);
  return s.length ? s[Math.floor(s.length / 2)] : 0;
};

/** Utilization of a node per scenario: [steady median, worst p95 over the run]. */
function utilStats(design: Design, problem: Problem, level: number) {
  const out = new Map<string, { steady: number; peak: number }>();
  let healthy = true;
  // Measure demand with breakers off: an open breaker hides the load behind it, and
  // capacity planning should not depend on breaker timing. Health is judged as designed.
  const open = structuredClone(design);
  for (const n of open.nodes) if (n.kind === 'service') n.config = { ...n.config, circuitBreaker: false };
  for (const { scenario } of levelScenarios(problem, level, { hidden: false })) {
    const asIs = simulate({ design, scenario, sloP99Ms: problem.slos.p99Ms });
    if (asIs.summary.availability < problem.slos.availability) healthy = false;
    const r = simulate({ design: open, scenario, sloP99Ms: problem.slos.p99Ms });
    const failing = r.summary.availability < problem.slos.availability;
    for (const [id, n] of Object.entries(r.nodes)) {
      const u = n.util;
      const sorted = [...u].sort((a, b) => a - b);
      // A failing run starves whatever sits behind an open breaker, so its p95 reads low;
      // the worst second (usually just before the breaker tripped) shows the real demand.
      const p95 = failing ? (sorted[sorted.length - 1] ?? 0) : (sorted[Math.floor(sorted.length * 0.95)] ?? 0);
      const cur = out.get(id) ?? { steady: 0, peak: 0 };
      if (scenario.id === 'steady') cur.steady = median(u);
      cur.peak = Math.max(cur.peak, p95);
      out.set(id, cur);
    }
  }
  return { stats: out, healthy };
}

const scaleInt = (cur: number, f: number, min: number, max: number) => Math.max(min, Math.min(max, Math.ceil(cur * f - 1e-9)));

export function autosize(design: Design, problem: Problem, level: number, opts: AutosizeOptions = {}): { design: Design; log: string[] } {
  const target = opts.target ?? 0.45;
  const peakCap = opts.peakCap ?? 0.85;
  const passes = opts.passes ?? 6;
  const d = structuredClone(design);
  const log: string[] = [];
  for (let pass = 0; pass < passes; pass++) {
    // While anything is failing, breakers and timeouts starve downstream nodes, so their
    // low utilization means nothing: only scale up until the design is healthy.
    const { stats, healthy } = utilStats(d, problem, level);
    let changed = false;
    for (const n of d.nodes) {
      const st = stats.get(n.id);
      if (!st) continue;
      // Scale up for whichever bound binds harder; scale down only from a quiet steady state.
      const up = Math.max(st.steady / target, st.peak / peakCap);
      const f = up > 1.05 ? up : healthy && st.steady < target * 0.5 && st.peak < peakCap * 0.5 ? Math.max(0.6, Math.max(st.steady / target, st.peak / peakCap)) : 1;
      if (f === 1) continue;
      const before = JSON.stringify(n.config);
      switch (n.kind) {
        case 'service': {
          const c = withDefaults('service', n.config) as NodeConfigMap['service'];
          const base = scaleInt(c.autoscale ? c.minInstances : c.instances, f, 2, 2000);
          n.config = { ...n.config, instances: base, minInstances: base, maxInstances: Math.max(c.maxInstances, Math.min(2000, base * 4)) };
          break;
        }
        case 'worker': {
          const c = withDefaults('worker', n.config) as NodeConfigMap['worker'];
          const inst = scaleInt(c.instances, f, 2, 2000);
          n.config = { ...n.config, instances: inst, maxInstances: Math.max(c.maxInstances, Math.min(2000, inst * 4)) };
          break;
        }
        case 'nosql': {
          const c = withDefaults('nosql', n.config) as NodeConfigMap['nosql'];
          n.config = { ...n.config, partitions: scaleInt(c.partitions, f, 4, 4096) };
          break;
        }
        case 'sql': {
          const c = withDefaults('sql', n.config) as NodeConfigMap['sql'];
          // Grow shards for write pressure; replicas carry reads.
          n.config = { ...n.config, shards: scaleInt(c.shards, f, 1, 256) };
          break;
        }
        case 'cache': {
          const c = withDefaults('cache', n.config) as NodeConfigMap['cache'];
          // Peak driven by a hot key needs replicas; steady load needs nodes.
          if (st.peak / peakCap > st.steady / target && f > 1) n.config = { ...n.config, replicas: Math.min(5, c.replicas + Math.ceil(f - 0.5)) };
          else n.config = { ...n.config, clusterNodes: scaleInt(c.clusterNodes, f, 1, 256) };
          break;
        }
        case 'search': {
          const c = withDefaults('search', n.config) as NodeConfigMap['search'];
          // Every query fans out to every shard, so more shards make the tail worse. Grow
          // copies first; only add shards once copies are maxed out.
          // Read throughput is copies x per-node qps; shards only split the data (and writes).
          const want = Math.ceil((c.replicas + 1) * f - 1e-9) - 1;
          n.config = { ...n.config, replicas: Math.max(1, Math.min(20, want)) };
          break;
        }
        case 'queue': {
          const c = withDefaults('queue', n.config) as NodeConfigMap['queue'];
          n.config = { ...n.config, partitions: scaleInt(c.partitions, f, 2, 1024) };
          break;
        }
        default:
          break;
      }
      if (JSON.stringify(n.config) !== before) {
        changed = true;
        log.push(`pass ${pass}: ${n.id} steady ${st.steady.toFixed(2)} peak ${st.peak.toFixed(2)} x${f.toFixed(2)}`);
      }
    }
    if (!changed) break;
  }
  return { design: d, log };
}
