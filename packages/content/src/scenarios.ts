import type { ScenarioInput, Region } from '@syssim/schema';

/**
 * Scenario factories. Problems compose these so the same failure reads the same way
 * everywhere, and the harness can reason about them by id.
 */
type Opt = Partial<ScenarioInput>;

export const steady = (o: Opt = {}): ScenarioInput => ({ id: 'steady', name: 'Steady peak hour', description: 'Flat traffic at the level’s rate.', durationSec: 150, shapes: [{ type: 'steady' }], ...o });

export const daily = (o: Opt = {}): ScenarioInput => ({
  id: 'daily',
  name: 'Compressed day',
  description: 'Traffic swings ±40% around the mean over a compressed day. Autoscaling has to keep up without paying for the peak all day.',
  durationSec: 300,
  shapes: [{ type: 'sine', periodSec: 300, amplitude: 0.4 }],
  ...o,
});

export const spike = (mult: number, o: Opt = {}): ScenarioInput => ({
  id: 'spike',
  name: `Spike (${mult}x in 10s)`,
  description: `Traffic climbs to ${mult}x in ten seconds and holds for a minute.`,
  durationSec: 200,
  shapes: [{ type: 'steady' }, { type: 'spike', atSec: 40, multiplier: mult, rampSec: 10, holdSec: 60 }],
  ...o,
});

export const writeBurst = (mult: number, o: Opt = {}): ScenarioInput => ({
  id: 'write_burst',
  name: `Write burst (${mult}x)`,
  description: `Writes jump ${mult}x for ninety seconds while reads stay flat.`,
  durationSec: 200,
  shapes: [{ type: 'steady' }, { type: 'write_burst', atSec: 40, multiplier: mult, holdSec: 90 }],
  ...o,
});

export const celebrity = (share: number, o: Opt = {}): ScenarioInput => ({
  id: 'celebrity',
  name: 'Celebrity key',
  description: `One key takes ${Math.round(share * 100)}% of reads for two minutes.`,
  durationSec: 200,
  ...o,
  keyspace: { keys: 10_000_000, zipf: 0.9, valueKB: 1, ...(o.keyspace ?? {}), hotKeyShare: share, hotKeyStartSec: 40, hotKeyEndSec: 160 },
});

/* ---- hidden chaos: graded on resilience, never shown before submit ---- */

export const azLoss = (region: Region = 'us-east', o: Opt = {}): ScenarioInput => ({
  id: 'h_az_loss',
  name: 'Availability zone outage',
  description: `${region} AZ a goes dark for ninety seconds.`,
  durationSec: 200,
  chaos: [{ type: 'kill_az', region, az: 'a', atSec: 40, durationSec: 90, label: 'AZ a down' }],
  ...o,
});

export const primaryFailover = (o: Opt = {}): ScenarioInput => ({
  id: 'h_db_failover',
  name: 'Primary database failover',
  description: 'The primary database dies; a replica has to take over.',
  durationSec: 200,
  chaos: [{ type: 'db_failover', target: { kind: 'sql' }, atSec: 40, label: 'Primary lost' }],
  ...o,
});

export const cacheFlush = (o: Opt = {}): ScenarioInput => ({
  id: 'h_cache_flush',
  name: 'Cache flush',
  description: 'Every cache node restarts empty during peak.',
  durationSec: 200,
  chaos: [{ type: 'flush_cache', target: { kind: 'cache' }, atSec: 40, label: 'Cache flushed' }],
  ...o,
});

export const slowStore = (to: 'sql' | 'nosql' | 'search' | 'external_api' | 'cache', addMs: number, o: Opt = {}): ScenarioInput => ({
  id: `h_slow_${to}`,
  name: `Slow ${to === 'external_api' ? 'dependency' : to === 'cache' ? 'cache' : 'datastore'}`,
  description: `Calls into ${to} pick up ${addMs} ms of extra latency for a minute. Retries without backoff turn this into an outage.`,
  durationSec: 200,
  chaos: [{ type: 'edge_latency', target: { toKind: to }, addMs, atSec: 40, durationSec: 60, label: `+${addMs} ms to ${to}` }],
  ...o,
});

export const dependency5xx = (rate: number, o: Opt = {}): ScenarioInput => ({
  id: 'h_dep_5xx',
  name: 'Dependency returns errors',
  description: `A third-party API fails ${Math.round(rate * 100)}% of calls for a minute.`,
  durationSec: 200,
  chaos: [{ type: 'external_5xx', target: { kind: 'external_api' }, rate, atSec: 40, durationSec: 60, label: `${Math.round(rate * 100)}% 5xx` }],
  ...o,
});

export const regionLoss = (region: Region, o: Opt = {}): ScenarioInput => ({
  id: 'h_region_loss',
  name: 'Region outage',
  description: `All of ${region} goes away for two minutes.`,
  durationSec: 240,
  chaos: [{ type: 'kill_region', region, atSec: 40, durationSec: 120, label: `${region} down` }],
  ...o,
});
