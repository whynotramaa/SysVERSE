import { Problem } from '@syssim/schema';
import { simulate, levelScenarios } from '@syssim/engine';
import { PROBLEMS } from './index';
const [slug, lvArg, scId] = process.argv.slice(2);
const p = Problem.parse(PROBLEMS.find((x) => x.slug === slug));
const lv = Number(lvArg ?? 1);
for (const { scenario } of levelScenarios(p, lv, { hidden: true })) {
  if (scId && scenario.id !== scId) continue;
  const r = simulate({ design: p.referenceDesigns[String(lv)], scenario, sloP99Ms: p.slos.p99Ms });
  console.log('==', scenario.id, 'errMax', Math.max(...r.errorRate).toFixed(4));
  for (const [id, e] of Object.entries(r.edges)) {
    const m = Math.max(...e.err);
    if (m > 0.001) console.log('  edge', id, 'maxErr', m.toFixed(3), 'rps', Math.round(Math.max(...e.rps)));
  }
  for (const [id, n] of Object.entries(r.nodes) as any) {
    const u = n.util ? Math.max(...n.util) : 0;
    if (u > 0.85) console.log('  node', id, 'maxUtil', u.toFixed(2));
  }
  console.log('  bottlenecks', JSON.stringify(r.bottlenecks).slice(0, 400));
}
