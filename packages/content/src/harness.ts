import { Problem, type Writeup } from '@syssim/schema';
import { simulate, grade, levelScenarios } from '@syssim/engine';

export interface HarnessRow {
  slug: string;
  level: number;
  passed: boolean;
  total: number;
  costUsd: number;
  budgetUsd: number;
  refCostUsd?: number;
  ms: number;
  scenarios: { id: string; hidden: boolean; p99: number; avail: number; stale: number; loss: number; lag: number; ok: boolean; score: number }[];
  failedChecks: string[];
}

/** Run a problem's reference design for each level through every scenario, hidden ones included. */
export function runHarness(input: unknown, opts: { levels?: number[]; writeup?: Writeup } = {}): HarnessRow[] {
  const problem = Problem.parse(input);
  const rows: HarnessRow[] = [];
  for (const lv of problem.levels) {
    if (opts.levels && !opts.levels.includes(lv.level)) continue;
    const design = problem.referenceDesigns[String(lv.level)];
    if (!design) throw new Error(`${problem.slug}: no reference design for level ${lv.level}`);
    const t0 = performance.now();
    const runs = levelScenarios(problem, lv.level, { hidden: true }).map(({ scenario, hidden }) => ({
      scenario,
      hidden,
      result: simulate({ design, scenario, sloP99Ms: problem.slos.p99Ms }),
    }));
    const report = grade({ problem, level: lv.level, design, writeup: opts.writeup ?? null, runs, llmWriteupScore: null } as Parameters<typeof grade>[0]);
    rows.push({
      slug: problem.slug,
      level: lv.level,
      passed: report.scores.passed,
      total: report.scores.total,
      costUsd: Math.max(...runs.filter((r) => !r.hidden).map((r) => r.result.summary.monthlyCostUsd)),
      budgetUsd: lv.budgetUsdMonth,
      refCostUsd: lv.referenceCostUsd,
      ms: performance.now() - t0,
      scenarios: report.verdicts.map((v) => ({
        id: v.scenarioId,
        hidden: v.hidden,
        p99: Math.round(v.p99Ms),
        avail: v.availability,
        stale: v.staleReadRatio,
        loss: v.dataLossRatio,
        lag: v.maxQueueLagSec,
        ok: v.meetsAvailability && v.meetsLatency && v.meetsConsistency,
        score: v.score,
      })),
      failedChecks: report.checks.filter((c) => !c.passed).map((c) => `${c.severity}:${c.id}`),
    });
  }
  return rows;
}

export function formatRows(rows: HarnessRow[]): string {
  const out: string[] = [];
  for (const r of rows) {
    out.push(
      `${r.passed ? 'PASS' : 'FAIL'} ${r.slug} L${r.level}  total=${r.total}  cost=$${Math.round(r.costUsd)} ref=${r.refCostUsd ?? '?'} budget=${r.budgetUsd}  ${Math.round(r.ms)}ms ${r.failedChecks.length ? 'checks:' + r.failedChecks.join(',') : ''}`,
    );
    for (const s of r.scenarios)
      out.push(
        `   ${s.ok ? ' ' : 'x'} ${s.hidden ? 'H' : 'V'} ${s.id.padEnd(16)} p99=${s.p99}ms avail=${s.avail.toFixed(5)} stale=${s.stale.toFixed(4)} loss=${s.loss.toExponential(1)} lag=${s.lag.toFixed(1)}s score=${s.score.toFixed(2)}`,
      );
  }
  return out.join('\n');
}
