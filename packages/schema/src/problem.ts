import { z } from 'zod';
import { Design, NodeKind, Region, RequestClass } from './design';
import { Scenario } from './scenario';

export const CONCEPTS = [
  'caching',
  'sharding',
  'replication',
  'consistency',
  'async',
  'fanout',
  'rate-limiting',
  'load-balancing',
  'cdn',
  'autoscaling',
  'failover',
  'multi-region',
  'idempotency',
  'search',
  'backpressure',
] as const;
export const Concept = z.enum(CONCEPTS);
export type Concept = z.infer<typeof Concept>;

/* ------------------------------------------------------------------ */
/*  Deterministic graph checks                                         */
/* ------------------------------------------------------------------ */

const msg = { id: z.string().min(1), message: z.string().min(1), severity: z.enum(['error', 'warning']).default('error') };

export const Check = z.discriminatedUnion('type', [
  z.object({ ...msg, type: z.literal('forbid_edge'), from: NodeKind, to: NodeKind }),
  z.object({ ...msg, type: z.literal('require_kind'), kind: NodeKind, min: z.number().int().min(1).default(1) }),
  z.object({
    ...msg,
    type: z.literal('path_through'),
    class: RequestClass,
    toKinds: z.array(NodeKind).min(1),
    throughAny: z.array(NodeKind).default([]),
    /** Alternatively satisfied when every service on the path has this boolean config on. */
    orServiceFlag: z.enum(['idempotencyKeys', 'circuitBreaker']).optional(),
  }),
  z.object({ ...msg, type: z.literal('no_spof'), class: RequestClass }),
  z.object({ ...msg, type: z.literal('multi_az'), kinds: z.array(NodeKind).min(1) }),
  z.object({ ...msg, type: z.literal('multi_region'), kinds: z.array(NodeKind).min(1), min: z.number().int().min(2).default(2) }),
  z.object({
    ...msg,
    type: z.literal('config'),
    kind: NodeKind,
    field: z.string(),
    op: z.enum(['eq', 'neq', 'gte', 'lte']),
    value: z.union([z.number(), z.string(), z.boolean()]),
    scope: z.enum(['all', 'any']).default('all'),
  }),
  z.object({ ...msg, type: z.literal('max_nodes'), max: z.number().int().min(1) }),
]);
export type Check = z.infer<typeof Check>;
export type CheckInput = z.input<typeof Check>;

/* ------------------------------------------------------------------ */
/*  Problem                                                            */
/* ------------------------------------------------------------------ */

export const Slos = z.object({
  p99Ms: z.number().min(1),
  availability: z.number().min(0).max(1),
  /** Upper bound on reads served stale by async replicas. */
  maxStaleReadRatio: z.number().min(0).max(1).optional(),
  /** Upper bound on acknowledged writes lost. */
  maxDataLossRatio: z.number().min(0).max(1).optional(),
  /** Upper bound on async processing lag (queue depth / drain rate). */
  maxQueueLagSec: z.number().min(0).optional(),
});
export type Slos = z.infer<typeof Slos>;

export const Level = z.object({
  level: z.number().int().min(1),
  label: z.string(),
  baseRps: z.number().min(1),
  budgetUsdMonth: z.number().min(1),
  /** Measured monthly cost of the reference design (the harness keeps this honest). */
  referenceCostUsd: z.number().min(0).optional(),
  /** Chaos and hidden scenarios turn on from this level. */
  hiddenScenarios: z.boolean().default(true),
});
export type Level = z.infer<typeof Level>;

export const Rubric = z.object({
  slo: z.number().min(0).default(40),
  resilience: z.number().min(0).default(25),
  cost: z.number().min(0).default(15),
  estimates: z.number().min(0).default(10),
  writeup: z.number().min(0).default(10),
});
export type Rubric = z.infer<typeof Rubric>;

export const EstimateTruth = z.object({
  dau: z.number(),
  requestsPerUserPerDay: z.number(),
  writeShare: z.number(),
  objectKB: z.number(),
  peakFactor: z.number(),
  retentionYears: z.number(),
});
export type EstimateTruth = z.infer<typeof EstimateTruth>;

export const Problem = z.object({
  slug: z.string().regex(/^[a-z0-9-]+$/),
  version: z.number().int().min(1).default(1),
  title: z.string(),
  summary: z.string(),
  prompt: z.string(),
  functional: z.array(z.string()).default([]),
  slos: Slos,
  levels: z.array(Level).min(1),
  regions: z.array(Region).min(1).default(['us-east']),
  allowedKinds: z.array(NodeKind).optional(),
  maxNodes: z.number().int().min(1).default(80),
  scenarios: z.array(Scenario).min(1),
  hiddenScenarios: z.array(Scenario).default([]),
  checks: z.array(Check).default([]),
  rubric: Rubric.default(Rubric.parse({})),
  tags: z.array(Concept).default([]),
  /** The numbers a good back-of-envelope estimate should land near. */
  estimateTruth: EstimateTruth,
  hints: z.array(z.string()).default([]),
  /** The author's solution; scaled to each level by the harness. */
  referenceDesigns: z.record(z.string(), Design),
  free: z.boolean().default(false),
});
export type Problem = z.infer<typeof Problem>;
export type ProblemInput = z.input<typeof Problem>;
