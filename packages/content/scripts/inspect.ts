import { simulate, levelScenarios, nodeCostLines, MODELS_V1 } from '@syssim/engine';
import { withDefaults } from '@syssim/schema';
import { PROBLEMS } from '../src/index';

const [slug, lvS, scId, nodesArg] = process.argv.slice(2);
const p = PROBLEMS.find((x) => x.slug === slug)!;
const lv = Number(lvS);
const design = p.referenceDesigns[lvS]!;
const sc = levelScenarios(p, lv, { hidden: true }).find((s) => s.scenario.id === scId)!.scenario;
const r = simulate({ design, scenario: sc, sloP99Ms: p.slos.p99Ms });
console.log('summary', JSON.stringify(r.summary).slice(0, 900));
const ids = nodesArg ? nodesArg.split(',') : Object.keys(r.nodes);
for (let j = 0; j < r.t.length; j += 10) {
  const parts = ids.map((id) => {
    const n = r.nodes[id];
    if (!n) return `${id}:?`;
    return `${id} u${n.util[j].toFixed(2)} i${n.instances[j]} e${n.err[j].toFixed(3)} q${Math.round(n.queue[j])}${n.lag ? ' lag' + n.lag[j].toFixed(1) : ''}${n.hit ? ' h' + n.hit[j].toFixed(2) : ''}`;
  });
  console.log(`t=${r.t[j]} err=${r.errorRate[j].toFixed(4)} p99=${Math.round(r.overall.p99[j])} | ${parts.join(' | ')}`);
}
console.log('events', r.events.slice(0, 12).map((e) => `${e.t}:${e.kind}:${e.label}`).join('\n'));
console.log('bottlenecks', JSON.stringify(r.bottlenecks.slice(0, 4)));
for (const [k, v] of Object.entries(r.summary.costByNode).sort((a, b) => b[1] - a[1])) console.log(`cost ${k}: $${v}`);
for (const j of [40, 41, 42, 45, 50, 55, 60, 65, 70]) {
  const c = (k: string) => { const s = r.classes[k]; return s ? `${k} ${(s.good[j] / Math.max(1e-9, s.offered[j])).toFixed(3)} (${Math.round(s.offered[j])})` : ''; };
  console.log('t', j, c('read'), c('write'), c('static'));
}
console.log(r.events.slice(0, 5));
for (const [id, e] of Object.entries(r.edges)) console.log('edge', id, design.edges.find((x) => x.id === id)?.source, '->', design.edges.find((x) => x.id === id)?.target, 'rps', e.rps[2], 'err', e.err[2], 'err10', e.err[12]);
