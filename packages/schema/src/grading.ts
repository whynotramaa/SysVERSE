import { z } from 'zod';

/* ------------------------------------------------------------------ */
/*  Writeup: the interview-shaped text that lives next to the canvas   */
/* ------------------------------------------------------------------ */

export const Estimates = z.object({
  dau: z.number().min(0).default(0),
  requestsPerUserPerDay: z.number().min(0).default(0),
  writeShare: z.number().min(0).max(1).default(0.1),
  peakFactor: z.number().min(1).default(3),
  objectKB: z.number().min(0).default(1),
  retentionYears: z.number().min(0).default(1),
});
export type Estimates = z.infer<typeof Estimates>;

export const ApiEndpoint = z.object({
  method: z.enum(['GET', 'POST', 'PUT', 'PATCH', 'DELETE']),
  path: z.string().max(200),
  description: z.string().max(500).default(''),
});
export type ApiEndpoint = z.infer<typeof ApiEndpoint>;

export const Writeup = z.object({
  requirements: z.string().max(20_000).default(''),
  estimatesNotes: z.string().max(20_000).default(''),
  estimates: Estimates.default(Estimates.parse({})),
  api: z.array(ApiEndpoint).max(60).default([]),
  dataModel: z.string().max(20_000).default(''),
  shardKeyReasoning: z.string().max(10_000).default(''),
  tradeoffs: z.string().max(20_000).default(''),
});
export type Writeup = z.infer<typeof Writeup>;

/** Derived numbers from an estimate (also what the calculator shows). */
export function deriveEstimates(e: Estimates) {
  const reqPerDay = e.dau * e.requestsPerUserPerDay;
  const avgRps = reqPerDay / 86_400;
  const peakRps = avgRps * e.peakFactor;
  const writeRps = avgRps * e.writeShare;
  const storageGBPerYear = (writeRps * 86_400 * 365 * e.objectKB) / 1_000_000;
  const bandwidthMbps = (avgRps * e.objectKB * 8) / 1000;
  return { avgRps, peakRps, writeRps, storageGBPerYear, bandwidthMbps, totalStorageGB: storageGBPerYear * e.retentionYears };
}
export type DerivedEstimates = ReturnType<typeof deriveEstimates>;

/* ------------------------------------------------------------------ */
/*  Grades                                                             */
/* ------------------------------------------------------------------ */

export const CheckOutcome = z.object({
  id: z.string(),
  passed: z.boolean(),
  severity: z.enum(['error', 'warning']),
  message: z.string(),
  nodeIds: z.array(z.string()).default([]),
});
export type CheckOutcome = z.infer<typeof CheckOutcome>;

export const Finding = z.object({
  severity: z.enum(['fail', 'warn', 'pass', 'info']),
  dimension: z.enum(['checks', 'slo', 'resilience', 'cost', 'estimates', 'writeup']),
  text: z.string(),
  scenarioId: z.string().optional(),
  t: z.number().optional(),
  nodeId: z.string().optional(),
});
export type Finding = z.infer<typeof Finding>;

export const ScenarioVerdict = z.object({
  scenarioId: z.string(),
  name: z.string(),
  hidden: z.boolean(),
  resultKey: z.string(),
  p99Ms: z.number(),
  p99WorstMs: z.number(),
  availability: z.number(),
  staleReadRatio: z.number(),
  dataLossRatio: z.number(),
  maxQueueLagSec: z.number(),
  monthlyCostUsd: z.number(),
  meetsLatency: z.boolean(),
  meetsAvailability: z.boolean(),
  meetsConsistency: z.boolean(),
  score: z.number(),
});
export type ScenarioVerdict = z.infer<typeof ScenarioVerdict>;

export const Scores = z.object({
  checks: z.number(),
  slo: z.number(),
  resilience: z.number(),
  cost: z.number(),
  estimates: z.number(),
  /** Null until the LLM review lands. */
  writeup: z.number().nullable(),
  total: z.number(),
  maxTotal: z.number(),
  passed: z.boolean(),
});
export type Scores = z.infer<typeof Scores>;

export const GradeReport = z.object({
  problemSlug: z.string(),
  problemVersion: z.number(),
  level: z.number(),
  engineVersion: z.string(),
  designHash: z.string(),
  checks: z.array(CheckOutcome),
  verdicts: z.array(ScenarioVerdict),
  scores: Scores,
  findings: z.array(Finding),
  estimate: z
    .object({
      claimed: z.record(z.string(), z.number()),
      measured: z.record(z.string(), z.number()),
      ratios: z.record(z.string(), z.number()),
    })
    .nullable(),
  costUsdMonth: z.number(),
  budgetUsdMonth: z.number(),
});
export type GradeReport = z.infer<typeof GradeReport>;

export const LlmReview = z.object({
  status: z.enum(['pending', 'done', 'skipped', 'failed']),
  provider: z.string().optional(),
  writeupScore: z.number().min(0).max(10).optional(),
  summary: z.string().optional(),
  failureExplanations: z.array(z.object({ ref: z.string(), text: z.string() })).default([]),
  tradeoffCritique: z.string().optional(),
  error: z.string().optional(),
});
export type LlmReview = z.infer<typeof LlmReview>;
