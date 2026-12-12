import type { Design, GradeReport, Problem, SimResult, Writeup } from '@syssim/schema';
import { simulate, grade, levelScenarios, type ModelSet } from '@syssim/engine';

export interface GradeDesignInput {
  problem: Problem;
  level: number;
  design: Design;
  writeup: Writeup | null;
  /** Include hidden scenarios. Only the grader (server side) sets this. */
  hidden: boolean;
  models?: ModelSet;
  llmWriteupScore?: number | null;
  seed?: number;
  onScenario?: (done: number, total: number) => void;
}

export interface GradeDesignOutput {
  report: GradeReport;
  runs: { scenarioId: string; hidden: boolean; result: SimResult }[];
}

/** The one grading pipeline: same code in the browser (visible scenarios) and the grader (all of them). */
export function gradeDesign(i: GradeDesignInput): GradeDesignOutput {
  const sc = levelScenarios(i.problem, i.level, { hidden: i.hidden });
  const runs = sc.map(({ scenario, hidden }, k) => {
    const result = simulate({ design: i.design, scenario, seed: i.seed, models: i.models, sloP99Ms: i.problem.slos.p99Ms });
    i.onScenario?.(k + 1, sc.length);
    return { scenario, hidden, result };
  });
  const report = grade({ problem: i.problem, level: i.level, design: i.design, writeup: i.writeup, runs, llmWriteupScore: i.llmWriteupScore ?? null });
  return { report, runs: runs.map((r) => ({ scenarioId: r.scenario.id, hidden: r.hidden, result: r.result })) };
}
