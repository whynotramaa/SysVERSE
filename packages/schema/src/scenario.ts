import { z } from 'zod';
import { NodeKind, Region, Az } from './design';

/* ------------------------------------------------------------------ */
/*  Node selectors: chaos written by an author must hit a user's graph */
/*  whose ids they cannot know, so targets are described, not named.   */
/* ------------------------------------------------------------------ */

export const NodeSelector = z.object({
  nodeId: z.string().optional(),
  kind: NodeKind.optional(),
  region: Region.optional(),
  az: Az.optional(),
  /** Pick only the n-th match (in a stable order). Omit to hit every match. */
  nth: z.number().int().min(0).optional(),
  /** For sql: hit the primary of every shard ("primary") or one read replica ("replica"). */
  role: z.enum(['primary', 'replica']).optional(),
});
export type NodeSelector = z.infer<typeof NodeSelector>;

export const EdgeSelector = z.object({
  edgeId: z.string().optional(),
  fromKind: NodeKind.optional(),
  toKind: NodeKind.optional(),
});
export type EdgeSelector = z.infer<typeof EdgeSelector>;

const base = {
  atSec: z.number().min(0),
  /** Omit for "until the run ends". */
  durationSec: z.number().min(0).optional(),
  label: z.string().max(120).optional(),
};

export const ChaosEvent = z.discriminatedUnion('type', [
  z.object({ ...base, type: z.literal('kill_node'), target: NodeSelector }),
  z.object({ ...base, type: z.literal('kill_replica'), target: NodeSelector }),
  z.object({ ...base, type: z.literal('kill_az'), region: Region, az: Az }),
  z.object({ ...base, type: z.literal('kill_region'), region: Region }),
  z.object({ ...base, type: z.literal('edge_latency'), target: EdgeSelector, addMs: z.number().min(0).max(60_000) }),
  z.object({ ...base, type: z.literal('packet_loss'), target: EdgeSelector, rate: z.number().min(0).max(1) }),
  z.object({ ...base, type: z.literal('partition_regions'), a: Region, b: Region }),
  z.object({ ...base, type: z.literal('flush_cache'), target: NodeSelector }),
  z.object({ ...base, type: z.literal('db_failover'), target: NodeSelector }),
  z.object({ ...base, type: z.literal('external_5xx'), target: NodeSelector, rate: z.number().min(0).max(1) }),
]);
export type ChaosEvent = z.infer<typeof ChaosEvent>;
export type ChaosType = ChaosEvent['type'];

/* ------------------------------------------------------------------ */
/*  Traffic                                                            */
/* ------------------------------------------------------------------ */

export const TrafficShape = z.discriminatedUnion('type', [
  z.object({ type: z.literal('steady') }),
  z.object({ type: z.literal('sine'), periodSec: z.number().min(10), amplitude: z.number().min(0).max(1) }),
  z.object({
    type: z.literal('spike'),
    atSec: z.number().min(0),
    multiplier: z.number().min(1).max(1000),
    rampSec: z.number().min(0).default(5),
    holdSec: z.number().min(0).default(60),
  }),
  z.object({
    type: z.literal('ramp'),
    startSec: z.number().min(0),
    endSec: z.number().min(0),
    fromMult: z.number().min(0),
    toMult: z.number().min(0),
  }),
  z.object({
    type: z.literal('write_burst'),
    atSec: z.number().min(0),
    multiplier: z.number().min(1).max(1000),
    holdSec: z.number().min(0).default(60),
  }),
]);
export type TrafficShape = z.infer<typeof TrafficShape>;

export const Keyspace = z.object({
  /** Distinct keys requests touch. */
  keys: z.number().min(1).default(10_000_000),
  /** Zipf exponent of key popularity (0 = uniform, ~1 = typical web). */
  zipf: z.number().min(0).max(2).default(0.9),
  valueKB: z.number().min(0.01).default(1),
  /**
   * Popularity exponent for writes. Omit when writes follow reads (counters, profiles).
   * 0 means writes land on uniformly random keys (new ids, creates).
   */
  writeZipf: z.number().min(0).max(2).optional(),
  /** Celebrity event: one key takes this share of reads between the two times. */
  hotKeyShare: z.number().min(0).max(1).default(0),
  hotKeyStartSec: z.number().min(0).default(0),
  hotKeyEndSec: z.number().min(0).optional(),
});
export type Keyspace = z.infer<typeof Keyspace>;

export const Scenario = z.object({
  id: z.string().min(1).max(64),
  name: z.string().max(120),
  description: z.string().max(2000).default(''),
  durationSec: z.number().min(10).max(3600).default(600),
  seed: z.number().int().default(1),
  /**
   * Peak-free baseline requests/sec across all clients. Omit to use the clients' own rps.
   * Clients keep their relative weights.
   */
  baseRps: z.number().min(0).optional(),
  /** Where users are. Overrides every client's own geography (problems always set it). */
  geo: z.partialRecord(Region, z.number().min(0)).optional(),
  /** Override every client's mix. */
  mix: z
    .object({ read: z.number().min(0), write: z.number().min(0), static: z.number().min(0).default(0) })
    .optional(),
  shapes: z.array(TrafficShape).default([{ type: 'steady' }]),
  keyspace: Keyspace.default(Keyspace.parse({})),
  /** Relative random jitter on arrivals each second. */
  noise: z.number().min(0).max(0.5).default(0.03),
  coldCache: z.boolean().default(false),
  chaos: z.array(ChaosEvent).default([]),
});
export type Scenario = z.infer<typeof Scenario>;
export type ScenarioInput = z.input<typeof Scenario>;

export const BUILTIN_SCENARIOS: ScenarioInput[] = [
  {
    id: 'steady',
    name: 'Steady load',
    description: 'Flat traffic at the configured rate.',
    durationSec: 300,
    shapes: [{ type: 'steady' }],
  },
  {
    id: 'daily',
    name: 'Daily sine wave',
    description: 'A compressed day: traffic swings ±50% around the mean.',
    durationSec: 600,
    shapes: [{ type: 'sine', periodSec: 600, amplitude: 0.5 }],
  },
  {
    id: 'flash_spike',
    name: 'Flash spike (10x in 5s)',
    description: 'Traffic jumps tenfold in five seconds and holds for a minute.',
    durationSec: 300,
    shapes: [{ type: 'steady' }, { type: 'spike', atSec: 60, multiplier: 10, rampSec: 5, holdSec: 60 }],
  },
  {
    id: 'slow_ramp',
    name: 'Slow ramp',
    description: 'Traffic climbs from 0.5x to 3x over eight minutes.',
    durationSec: 600,
    shapes: [{ type: 'ramp', startSec: 0, endSec: 480, fromMult: 0.5, toMult: 3 }],
  },
  {
    id: 'celebrity',
    name: 'Celebrity event',
    description: 'One key takes 40% of all reads for three minutes.',
    durationSec: 300,
    keyspace: { keys: 10_000_000, zipf: 0.9, valueKB: 1, hotKeyShare: 0.4, hotKeyStartSec: 60, hotKeyEndSec: 240 },
  },
  {
    id: 'write_burst',
    name: 'Write burst (sale starts)',
    description: 'Writes go up 8x at t=60s for ninety seconds.',
    durationSec: 300,
    shapes: [{ type: 'steady' }, { type: 'write_burst', atSec: 60, multiplier: 8, holdSec: 90 }],
  },
];
