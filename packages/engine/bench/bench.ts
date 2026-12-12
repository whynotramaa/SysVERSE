/**
 * Budget check: a 60-node design over a 600 s scenario must simulate in under 2 s.
 * Run: pnpm --filter @syssim/engine bench
 */
import type { Design } from '@syssim/schema';
import { BUILTIN_SCENARIOS } from '@syssim/schema';
import { simulate } from '../src/index.js';

export function bigDesign(target = 60): Design {
  const nodes: Design['nodes'] = [];
  const edges: Design['edges'] = [];
  const groups: Design['groups'] = [];
  let e = 0;
  const edge = (source: string, target: string, kind: 'sync' | 'async' = 'sync') =>
    edges.push({ id: `e${e++}`, source, target, kind, protocol: 'http' });
  nodes.push({ id: 'client', kind: 'client', label: 'Users', x: 0, y: 0, config: { rps: 40000, readRatio: 0.85, staticRatio: 0.2, geo: { 'us-east': 0.5, 'eu-west': 0.3, 'ap-south': 0.2 } } });
  nodes.push({ id: 'dns', kind: 'dns', label: 'DNS', x: 100, y: 0, config: { policy: 'geo' } });
  nodes.push({ id: 'cdn', kind: 'cdn', label: 'CDN', x: 100, y: 100, config: {} });
  edge('client', 'dns');
  edge('client', 'cdn');
  const regions = ['us-east', 'eu-west', 'ap-south'] as const;
  let r = 0;
  const perRegion = Math.floor((target - 3) / 3) - 7;
  while (r < 3) {
    const reg = regions[r % regions.length]!;
    const g = `g${r}`;
    groups.push({ id: g, kind: 'region', label: reg, region: reg, x: r * 900, y: 300, w: 800, h: 600 });
    const p = `r${r}`;
    nodes.push({ id: `${p}lb`, kind: 'lb', label: 'LB', x: 0, y: 0, parentId: g, config: {} });
    nodes.push({ id: `${p}gw`, kind: 'gateway', label: 'Gateway', x: 0, y: 0, parentId: g, config: {} });
    edge('dns', `${p}lb`);
    edge(`${p}lb`, `${p}gw`);
    const store = `${p}db`;
    nodes.push({ id: store, kind: 'sql', label: 'DB', x: 0, y: 0, parentId: g, config: { instanceSize: 'xlarge', readReplicas: 2, shards: 4 } });
    nodes.push({ id: `${p}cache`, kind: 'cache', label: 'Cache', x: 0, y: 0, parentId: g, config: { memoryGB: 32 } });
    nodes.push({ id: `${p}q`, kind: 'queue', label: 'Queue', x: 0, y: 0, parentId: g, config: {} });
    nodes.push({ id: `${p}w`, kind: 'worker', label: 'Worker', x: 0, y: 0, parentId: g, config: {} });
    nodes.push({ id: `${p}search`, kind: 'search', label: 'Search', x: 0, y: 0, parentId: g, config: {} });
    edge(`${p}q`, `${p}w`);
    edge(`${p}w`, store);
    for (let s = 0; s < perRegion; s++) {
      const id = `${p}svc${s}`;
      nodes.push({ id, kind: 'service', label: `svc${s}`, x: 0, y: 0, parentId: g, config: { instances: 12, vcpu: 4, cpuMsPerRequest: 3, autoscale: true, circuitBreaker: true } });
      edge(`${p}gw`, id);
      edge(id, `${p}cache`);
      edge(id, store);
      if (s % 2 === 0) edge(id, `${p}q`, 'async');
      if (s === 1) edge(id, `${p}search`);
    }
    if (r === 0) edge('cdn', `${p}lb`);
    r++;
  }
  const kept = new Set(nodes.slice(0, target).map((n) => n.id));
  return { schemaVersion: 1, nodes: nodes.slice(0, target), edges: edges.filter((x) => kept.has(x.source) && kept.has(x.target)), groups };
}

const isMain = process.argv[1]?.includes('bench');
if (isMain) {
  const design = bigDesign(60);
  const base = BUILTIN_SCENARIOS.find((s) => s.id === 'flash_spike')!;
  const scenario = { ...base, durationSec: 600, chaos: [{ type: 'kill_az' as const, region: 'us-east' as const, az: 'a' as const, atSec: 200, durationSec: 60 }] };
  simulate({ design, scenario, seed: 1 }); // warm JIT
  const runs = 3;
  const t0 = performance.now();
  let res;
  for (let i = 0; i < runs; i++) res = simulate({ design, scenario, seed: i + 1 });
  const ms = (performance.now() - t0) / runs;
  console.log(`nodes=${design.nodes.length} edges=${design.edges.length} duration=600s  ${ms.toFixed(0)} ms/run  avail=${res!.summary.availability.toFixed(4)} p99=${res!.summary.p99Ms.toFixed(1)}ms`);
  if (ms > 2000) {
    console.error('FAIL: over the 2 s budget');
    process.exit(1);
  }
}
