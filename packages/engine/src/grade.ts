import {
  type CheckOutcome,
  type Design,
  type Finding,
  type GradeReport,
  type Problem,
  type Scenario,
  type ScenarioVerdict,
  type SimResult,
  type Writeup,
  deriveEstimates,
  Scenario as ScenarioSchema,
} from '@syssim/schema';
import { runChecks } from './checks';
import { dlog10, clamp, roundTo, dlog2 } from './dmath';
import { ENGINE_VERSION } from './models';
import { designHashOf } from './sim';

export function fmtT(sec: number): string {
  const s = Math.max(0, Math.round(sec));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

const pct = (x: number, digits = 1) => `${roundTo(x * 100, digits)}%`;

/** The scenarios a level runs, with the level's traffic applied. */
export function levelScenarios(problem: Problem, level: number, opts: { hidden: boolean }): { scenario: Scenario; hidden: boolean }[] {
  const lv = problem.levels.find((l) => l.level === level) ?? problem.levels[0];
  const list: { scenario: Scenario; hidden: boolean }[] = problem.scenarios.map((s) => ({ scenario: ScenarioSchema.parse({ ...s, baseRps: s.baseRps ?? lv.baseRps }), hidden: false }));
  if (opts.hidden && lv.hiddenScenarios) {
    for (const s of problem.hiddenScenarios) list.push({ scenario: ScenarioSchema.parse({ ...s, baseRps: s.baseRps ?? lv.baseRps }), hidden: true });
  }
  return list;
}

export function problemLevel(problem: Problem, level: number) {
  return problem.levels.find((l) => l.level === level) ?? problem.levels[0];
}

function scenarioScore(problem: Problem, r: SimResult): { score: number; lat: number; av: number; cons: number } {
  const slo = problem.slos;
  const s = r.summary;
  const lat = s.p99Ms <= slo.p99Ms ? 1 : clamp(1 - dlog2(s.p99Ms / slo.p99Ms) / 2, 0, 1);
  const budget = Math.max(1e-6, 1 - slo.availability);
  const err = 1 - s.availability;
  const av = err <= budget ? 1 : clamp(1 - dlog10(err / budget) / 1.5, 0, 1);
  let cons = 1;
  if (slo.maxStaleReadRatio !== undefined && s.staleReadRatio > slo.maxStaleReadRatio) cons = Math.min(cons, clamp(1 - dlog10(s.staleReadRatio / Math.max(1e-6, slo.maxStaleReadRatio)), 0, 1));
  if (slo.maxDataLossRatio !== undefined && s.dataLossRatio > slo.maxDataLossRatio) cons = Math.min(cons, clamp(1 - dlog10(s.dataLossRatio / Math.max(1e-7, slo.maxDataLossRatio)), 0, 1));
  if (slo.maxQueueLagSec !== undefined && s.maxQueueLagSec > slo.maxQueueLagSec) cons = Math.min(cons, clamp(1 - dlog2(s.maxQueueLagSec / Math.max(1e-3, slo.maxQueueLagSec)) / 3, 0, 1));
  return { score: 0.5 * av + 0.35 * lat + 0.15 * cons, lat, av, cons };
}

/** The second where a run looked worst, and why. */
function worstMoment(r: SimResult, sloP99: number): { t: number; kind: 'errors' | 'latency'; value: number; writeAv: number | null } | null {
  let tErr = -1;
  let maxErr = 0;
  let tLat = -1;
  let maxLat = 0;
  for (let j = 0; j < r.t.length; j++) {
    if (r.errorRate[j] > maxErr) {
      maxErr = r.errorRate[j];
      tErr = r.t[j];
    }
    if (r.overall.p99[j] > maxLat) {
      maxLat = r.overall.p99[j];
      tLat = r.t[j];
    }
  }
  const w = r.classes.write;
  const at = (t: number) => {
    const j = r.t.indexOf(t);
    if (j < 0 || !w || w.offered[j] <= 0) return null;
    return w.good[j] / w.offered[j];
  };
  if (maxErr > 0.01 && tErr >= 0) return { t: tErr, kind: 'errors', value: maxErr, writeAv: at(tErr) };
  if (maxLat > sloP99 && tLat >= 0) return { t: tLat, kind: 'latency', value: maxLat, writeAv: at(tLat) };
  return null;
}

function bottleneckNear(r: SimResult, t: number): { t: number; nodeId: string; reason: string } | null {
  let best: { t: number; nodeId: string; reason: string } | null = null;
  let dist = Infinity;
  for (const b of r.bottlenecks) {
    const d = Math.abs(b.t - t);
    if (d < dist) {
      dist = d;
      best = b;
    }
  }
  return dist <= 5 ? best : null;
}

export interface GradeInput {
  problem: Problem;
  level: number;
  design: Design;
  writeup: Writeup | null;
  runs: { scenario: Scenario; hidden: boolean; result: SimResult }[];
  /** 0..10 from the LLM review, null while pending or when skipped. */
  llmWriteupScore: number | null;
  /** Measured cost of the reference design at this level (from the harness). */
  referenceCostUsd?: number;
}

export function grade(input: GradeInput): GradeReport {
  const { problem, level, design, writeup, runs } = input;
  const lv = problemLevel(problem, level);
  const rubric = problem.rubric;
  const findings: Finding[] = [];

  /* ---- 1. deterministic checks ---- */
  const checks: CheckOutcome[] = runChecks(design, problem.checks);
  const failedErrors = checks.filter((c) => !c.passed && c.severity === 'error');
  for (const c of checks) {
    findings.push({ severity: c.passed ? 'pass' : c.severity === 'error' ? 'fail' : 'warn', dimension: 'checks', text: c.passed ? `Check passed: ${c.message}` : c.message, nodeId: c.nodeIds[0] });
  }
  const checksScore = checks.length ? checks.filter((c) => c.passed).length / checks.length : 1;

  /* ---- 2. simulation verdicts ---- */
  const verdicts: ScenarioVerdict[] = runs.map(({ scenario, hidden, result }) => {
    const s = result.summary;
    const sc = scenarioScore(problem, result);
    const slo = problem.slos;
    const meetsConsistency =
      (slo.maxStaleReadRatio === undefined || s.staleReadRatio <= slo.maxStaleReadRatio) &&
      (slo.maxDataLossRatio === undefined || s.dataLossRatio <= slo.maxDataLossRatio) &&
      (slo.maxQueueLagSec === undefined || s.maxQueueLagSec <= slo.maxQueueLagSec);
    return {
      scenarioId: scenario.id,
      name: scenario.name,
      hidden,
      resultKey: result.key,
      p99Ms: s.p99Ms,
      p99WorstMs: s.p99WorstMs,
      availability: s.availability,
      staleReadRatio: s.staleReadRatio,
      dataLossRatio: s.dataLossRatio,
      maxQueueLagSec: s.maxQueueLagSec,
      monthlyCostUsd: s.monthlyCostUsd,
      meetsLatency: s.p99Ms <= slo.p99Ms,
      meetsAvailability: s.availability >= slo.availability,
      meetsConsistency,
      score: roundTo(sc.score, 4),
    };
  });

  for (const { scenario, hidden, result } of runs) {
    const v = verdicts.find((x) => x.scenarioId === scenario.id)!;
    const dim = hidden ? 'resilience' : 'slo';
    const label = `${hidden ? 'hidden scenario ' : ''}"${scenario.name}"`;
    if (v.meetsLatency && v.meetsAvailability && v.meetsConsistency) {
      findings.push({ severity: 'pass', dimension: dim, scenarioId: scenario.id, text: `${label}: p99 ${roundTo(v.p99Ms, 0)} ms, availability ${pct(v.availability, 3)}. Meets the SLOs.` });
      continue;
    }
    const wm = worstMoment(result, problem.slos.p99Ms);
    const b = wm ? bottleneckNear(result, wm.t) : null;
    if (!v.meetsAvailability) {
      const writeNote = wm && wm.writeAv !== null && wm.writeAv < 0.99 ? `, write availability ${pct(wm.writeAv)}` : '';
      findings.push({
        severity: 'fail',
        dimension: dim,
        scenarioId: scenario.id,
        t: wm?.t,
        nodeId: b?.nodeId,
        text: `${label}: availability ${pct(v.availability, 3)} against a ${pct(problem.slos.availability, 2)} target.${wm ? ` Worst at t=${fmtT(wm.t)}: ${pct(wm.kind === 'errors' ? wm.value : 0)} of requests failing${writeNote}.` : ''}${b ? ` ${b.reason}.` : ''}`,
      });
    }
    if (!v.meetsLatency) {
      const lb = bottleneckNear(result, wm?.t ?? 0) ?? result.summary.topBottleneck;
      findings.push({
        severity: 'fail',
        dimension: dim,
        scenarioId: scenario.id,
        t: wm?.t ?? lb?.t,
        nodeId: lb?.nodeId,
        text: `${label}: p99 ${roundTo(v.p99Ms, 0)} ms over the run (target ${problem.slos.p99Ms} ms), worst second ${roundTo(v.p99WorstMs, 0)} ms.${lb ? ` ${lb.reason}.` : ''}`,
      });
    }
    if (!v.meetsConsistency) {
      const s = result.summary;
      const parts: string[] = [];
      if (problem.slos.maxStaleReadRatio !== undefined && s.staleReadRatio > problem.slos.maxStaleReadRatio) parts.push(`${pct(s.staleReadRatio, 2)} of reads were stale (limit ${pct(problem.slos.maxStaleReadRatio, 2)})`);
      if (problem.slos.maxDataLossRatio !== undefined && s.dataLossRatio > problem.slos.maxDataLossRatio) parts.push(`${pct(s.dataLossRatio, 3)} of acknowledged writes were lost`);
      if (problem.slos.maxQueueLagSec !== undefined && s.maxQueueLagSec > problem.slos.maxQueueLagSec) parts.push(`async work fell ${roundTo(s.maxQueueLagSec, 0)}s behind (limit ${problem.slos.maxQueueLagSec}s)`);
      findings.push({ severity: 'fail', dimension: dim, scenarioId: scenario.id, text: `${label}: ${parts.join('; ')}.` });
    }
  }

  const vis = verdicts.filter((v) => !v.hidden);
  const hid = verdicts.filter((v) => v.hidden);
  const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);
  const sloScore = mean(vis.map((v) => v.score));
  const resilienceScore = hid.length ? mean(hid.map((v) => v.score)) : null;

  /* ---- cost ---- */
  const costUsd = vis.length ? Math.max(...runs.filter((r) => !r.hidden).map((r) => r.result.summary.monthlyCostUsd)) : 0;
  const budget = lv.budgetUsdMonth;
  const ref = input.referenceCostUsd ?? lv.referenceCostUsd ?? budget * 0.6;
  let costScore: number;
  if (costUsd > budget) {
    costScore = 0;
    findings.push({ severity: 'fail', dimension: 'cost', text: `Costs about $${Math.round(costUsd).toLocaleString('en-US')}/month, over the $${budget.toLocaleString('en-US')} budget. A design that holds up only by overspending fails.` });
  } else {
    costScore = costUsd <= ref ? 1 : clamp(1 - (0.6 * (costUsd - ref)) / Math.max(1, budget - ref), 0.4, 1);
    findings.push({ severity: costScore >= 0.8 ? 'pass' : 'warn', dimension: 'cost', text: `About $${Math.round(costUsd).toLocaleString('en-US')}/month against a $${budget.toLocaleString('en-US')} budget (the reference design runs near $${Math.round(ref).toLocaleString('en-US')}).` });
  }

  /* ---- 3. estimates ---- */
  let estimateScore = 0;
  let estimate: GradeReport['estimate'] = null;
  const steady = runs.find((r) => !r.hidden);
  if (writeup && steady && writeup.estimates.dau > 0) {
    const d = deriveEstimates(writeup.estimates);
    const peakMeasured = Math.max(...runs.filter((r) => !r.hidden).map((r) => r.result.summary.offeredPeakRps));
    const measured = {
      avgRps: steady.result.summary.offeredMeanRps,
      peakRps: peakMeasured,
      writeRps: steady.result.summary.writeRpsMean,
      storageGBPerYear: steady.result.summary.storageGBPerYear,
      bandwidthMbps: steady.result.summary.egressMbpsMean,
    };
    const claimed = { avgRps: d.avgRps, peakRps: d.peakRps, writeRps: d.writeRps, storageGBPerYear: d.storageGBPerYear, bandwidthMbps: d.bandwidthMbps };
    const ratios: Record<string, number> = {};
    const scores: number[] = [];
    for (const k of Object.keys(measured) as (keyof typeof measured)[]) {
      const m = measured[k];
      const c = claimed[k];
      if (!(m > 0) || !(c > 0)) {
        ratios[k] = 0;
        scores.push(0);
        continue;
      }
      const r = c / m;
      ratios[k] = roundTo(r, 3);
      scores.push(clamp(1 - Math.abs(dlog10(r)), 0, 1));
    }
    estimateScore = mean(scores);
    estimate = {
      claimed: Object.fromEntries(Object.entries(claimed).map(([k, v]) => [k, roundTo(v, 1)])),
      measured: Object.fromEntries(Object.entries(measured).map(([k, v]) => [k, roundTo(v, 1)])),
      ratios,
    };
    const off = Object.entries(ratios).filter(([, r]) => r > 0 && (r > 2 || r < 0.5));
    if (off.length === 0) findings.push({ severity: 'pass', dimension: 'estimates', text: 'Back-of-envelope numbers land within 2x of what the simulation measured.' });
    for (const [k, r] of off) {
      findings.push({ severity: 'warn', dimension: 'estimates', text: `Estimated ${LABEL[k] ?? k} is ${r > 1 ? `${roundTo(r, 1)}x too high` : `${roundTo(1 / r, 1)}x too low`}: you said ${fmtNum(estimate.claimed[k])}, the run measured ${fmtNum(estimate.measured[k])}.` });
    }
  } else {
    findings.push({ severity: 'warn', dimension: 'estimates', text: 'No estimates filled in. Fill the calculator in the writeup panel; the numbers are checked against the run.' });
  }

  /* ---- 4. writeup (LLM) ---- */
  const writeupScore = input.llmWriteupScore === null ? null : clamp(input.llmWriteupScore / 10, 0, 1);

  /* ---- totals ---- */
  let wSlo = rubric.slo;
  let wRes = rubric.resilience;
  if (resilienceScore === null) {
    wSlo += wRes;
    wRes = 0;
  }
  const parts: [number, number][] = [
    [wSlo, sloScore],
    [wRes, resilienceScore ?? 0],
    [rubric.cost, costScore],
    [rubric.estimates, estimateScore],
  ];
  if (writeupScore !== null) parts.push([rubric.writeup, writeupScore]);
  const maxTotal = parts.reduce((a, [w]) => a + w, 0);
  let total = parts.reduce((a, [w, s]) => a + w * s, 0);
  // Failed hard checks cost 10% each (at most 40%).
  total *= 1 - Math.min(0.4, 0.1 * failedErrors.length);

  const passed =
    failedErrors.length === 0 &&
    vis.every((v) => v.meetsLatency && v.meetsAvailability && v.meetsConsistency) &&
    costUsd <= budget &&
    (resilienceScore === null || resilienceScore >= 0.6);

  return {
    problemSlug: problem.slug,
    problemVersion: problem.version,
    level: lv.level,
    engineVersion: runs[0]?.result.engineVersion ?? ENGINE_VERSION,
    designHash: designHashOf(design),
    checks,
    verdicts,
    scores: {
      checks: roundTo(checksScore, 4),
      slo: roundTo(sloScore, 4),
      resilience: roundTo(resilienceScore ?? 0, 4),
      cost: roundTo(costScore, 4),
      estimates: roundTo(estimateScore, 4),
      writeup: writeupScore === null ? null : roundTo(writeupScore, 4),
      total: roundTo(total, 2),
      maxTotal: roundTo(maxTotal, 2),
      passed,
    },
    findings,
    estimate,
    costUsdMonth: Math.round(costUsd),
    budgetUsdMonth: budget,
  };
}

const LABEL: Record<string, string> = {
  avgRps: 'average rps',
  peakRps: 'peak rps',
  writeRps: 'write rps',
  storageGBPerYear: 'storage per year (GB)',
  bandwidthMbps: 'bandwidth (Mbps)',
};

function fmtNum(x: number): string {
  if (x >= 1e6) return `${roundTo(x / 1e6, 2)}M`;
  if (x >= 1e3) return `${roundTo(x / 1e3, 1)}k`;
  return `${roundTo(x, 1)}`;
}

/**
 * Fold a late LLM writeup score into an existing report without re-simulating.
 * Same arithmetic as grade(); the score only adds the writeup dimension's weight.
 */
export function withWriteupScore(report: GradeReport, problem: Problem, llmWriteupScore: number): GradeReport {
  const r = problem.rubric;
  const s = report.scores;
  const failedErrors = report.checks.filter((c) => !c.passed && c.severity === 'error').length;
  const resilienceNull = !report.verdicts.some((v) => v.hidden);
  let wSlo = r.slo;
  let wRes = r.resilience;
  if (resilienceNull) {
    wSlo += wRes;
    wRes = 0;
  }
  const w = clamp(llmWriteupScore / 10, 0, 1);
  const parts: [number, number][] = [
    [wSlo, s.slo],
    [wRes, s.resilience],
    [r.cost, s.cost],
    [r.estimates, s.estimates],
    [r.writeup, w],
  ];
  const maxTotal = parts.reduce((a, [x]) => a + x, 0);
  const total = parts.reduce((a, [x, y]) => a + x * y, 0) * (1 - Math.min(0.4, 0.1 * failedErrors));
  return { ...report, scores: { ...s, writeup: roundTo(w, 4), total: roundTo(total, 2), maxTotal: roundTo(maxTotal, 2) } };
}
