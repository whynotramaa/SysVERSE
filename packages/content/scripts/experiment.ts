import { simulate, levelScenarios } from '@syssim/engine';
import { PROBLEMS } from '../src/index';

// Experiment: tweak one node config of a reference design and compare.
const [slug, lvS, scId, nodeId, json] = process.argv.slice(2);
const p = PROBLEMS.find((x) => x.slug === slug)!;
const design = structuredClone(p.referenceDesigns[lvS]!);
if (nodeId) {
  const n = design.nodes.find((x) => x.id === nodeId)!;
  Object.assign(n.config, JSON.parse(json));
}
const sc = levelScenarios(p, Number(lvS), { hidden: true }).find((s) => s.scenario.id === scId)!.scenario;
const r = simulate({ design, scenario: sc, sloP99Ms: p.slos.p99Ms });
const s = r.summary;
console.log(`avail=${s.availability} p50=${s.p50Ms} p99=${s.p99Ms} cost=${Math.round(s.monthlyCostUsd)} lag=${s.maxQueueLagSec} stale=${s.staleReadRatio}`);
console.log(r.events.slice(0, 6).map((e) => `${e.t}: ${e.label}`).join('\n'));
for (const [id, n] of Object.entries(r.nodes)) console.log(id.padEnd(12), 'util', n.util[20], 'err', n.err[20], 'lat', (n as { latencyMs?: number[] }).latencyMs?.[20]);
