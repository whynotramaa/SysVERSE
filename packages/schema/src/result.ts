import { z } from 'zod';

/* ------------------------------------------------------------------ */
/*  A simulation result is derived state, keyed by                     */
/*  (design hash, scenario hash, seed, engine version).                */
/* ------------------------------------------------------------------ */

export const NodeSeries = z.object({
  /** Utilization 0..n (above 1 means saturated). */
  util: z.array(z.number()),
  /** Healthy, warm instances (or partitions/shards for data stores). */
  instances: z.array(z.number()),
  /** Requests/sec arriving. */
  rps: z.array(z.number()),
  /** Fraction of arriving requests that fail here. */
  err: z.array(z.number()),
  /** Queue depth or backlog (requests or messages). */
  queue: z.array(z.number()),
  /** Cache hit ratio, 0..1 (caches, CDNs). */
  hit: z.array(z.number()).optional(),
  /** Replica lag in seconds (sql). */
  lag: z.array(z.number()).optional(),
  /** Mean time spent in this node, ms. */
  latencyMs: z.array(z.number()),
  /** 1 when the node is down that second. */
  down: z.array(z.number()),
});
export type NodeSeries = z.infer<typeof NodeSeries>;

export const Bottleneck = z.object({
  t: z.number(),
  nodeId: z.string(),
  reason: z.string(),
});
export type Bottleneck = z.infer<typeof Bottleneck>;

export const TimelineEvent = z.object({
  t: z.number(),
  endT: z.number().optional(),
  kind: z.enum(['chaos', 'autoscale', 'breaker', 'failover', 'note']),
  label: z.string(),
  nodeId: z.string().optional(),
});
export type TimelineEvent = z.infer<typeof TimelineEvent>;

export const ClassSeries = z.object({
  offered: z.array(z.number()),
  good: z.array(z.number()),
  p50: z.array(z.number()),
  p95: z.array(z.number()),
  p99: z.array(z.number()),
});
export type ClassSeries = z.infer<typeof ClassSeries>;

export const ResultSummary = z.object({
  durationSec: z.number(),
  offeredPeakRps: z.number(),
  offeredMeanRps: z.number(),
  goodputMeanRps: z.number(),
  availability: z.number(),
  errorRate: z.number(),
  p50Ms: z.number(),
  p95Ms: z.number(),
  p99Ms: z.number(),
  /** Worst one-second p99 over the run. */
  p99WorstMs: z.number(),
  /** Seconds where the one-second p99 exceeded the SLO given to the run, if any. */
  sloBreachSec: z.number(),
  staleReadRatio: z.number(),
  dataLossRatio: z.number(),
  maxQueueLagSec: z.number(),
  monthlyCostUsd: z.number(),
  /** Mean monthly cost per node over the run (origIds), plus "egress" for bandwidth. */
  costByNode: z.record(z.string(), z.number()).default({}),
  peakMonthlyCostUsd: z.number(),
  writeRpsMean: z.number(),
  egressMbpsMean: z.number(),
  storageGBPerYear: z.number(),
  topBottleneck: Bottleneck.nullable(),
  retryAmplification: z.number(),
});
export type ResultSummary = z.infer<typeof ResultSummary>;

export const SimResult = z.object({
  key: z.string(),
  engineVersion: z.string(),
  designHash: z.string(),
  scenarioId: z.string(),
  seed: z.number(),
  durationSec: z.number(),
  t: z.array(z.number()),
  overall: ClassSeries,
  classes: z.record(z.string(), ClassSeries),
  errorRate: z.array(z.number()),
  costPerMonth: z.array(z.number()),
  staleRatio: z.array(z.number()),
  nodes: z.record(z.string(), NodeSeries),
  edges: z.record(z.string(), z.object({ rps: z.array(z.number()), err: z.array(z.number()) })),
  bottlenecks: z.array(Bottleneck),
  events: z.array(TimelineEvent),
  summary: ResultSummary,
  warnings: z.array(z.string()),
});
export type SimResult = z.infer<typeof SimResult>;

/* ------------------------------------------------------------------ */
/*  Design-time issues                                                 */
/* ------------------------------------------------------------------ */

export const Issue = z.object({
  id: z.string(),
  severity: z.enum(['error', 'warning', 'info']),
  message: z.string(),
  nodeIds: z.array(z.string()).default([]),
  edgeIds: z.array(z.string()).default([]),
});
export type Issue = z.infer<typeof Issue>;
