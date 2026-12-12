import { describe, expect, it } from 'vitest';
import type { Design } from '@syssim/schema';
import { simulate, runChecks } from '../src/index';
import { basicDesign } from './fixtures';

/**
 * Regressions found while calibrating the problem library's reference designs.
 * Each one was a wrong answer a user would have been graded on.
 */
const avg = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / Math.max(1, xs.length);

describe('calibration regressions', () => {
  it('a cache that also takes writes still reports its read hit ratio', () => {
    const d = basicDesign({ rps: 2000, instances: 6 });
    d.nodes.find((n) => n.id === 'client')!.config.readRatio = 0.6;
    const r = simulate({ design: d, scenario: { id: 's', name: 's', durationSec: 60, keyspace: { keys: 100_000, zipf: 0.9, valueKB: 1 } } });
    // 100k keys of 1 KB fit in 16 GB: reads should almost all hit, however many writes flow.
    expect(avg(r.nodes.cache.hit!.slice(20))).toBeGreaterThan(0.95);
  });

  it('a store behind a cache does not inherit the key skew the cache absorbed', () => {
    const mk = (cache: boolean): Design => {
      const d = basicDesign({ rps: 20_000, instances: 40, cache, replicas: 2 });
      const db = d.nodes.find((n) => n.id === 'db')!;
      db.config = { ...db.config, shards: 8, shardKey: 'hash_id', instanceSize: 'xlarge' };
      return d;
    };
    const sc = { id: 's', name: 's', durationSec: 60, mix: { read: 1, write: 0 }, keyspace: { keys: 1_000_000, zipf: 1.2, valueKB: 1 } };
    const cached = simulate({ design: mk(true), scenario: sc });
    const raw = simulate({ design: mk(false), scenario: sc });
    // Utilization per request that reaches the store: the hottest shard's share of traffic.
    const perReq = (r: typeof raw) => avg(r.nodes.db.util.slice(10)) / avg(r.nodes.db.rps.slice(10));
    expect(perReq(raw)).toBeGreaterThan(perReq(cached) * 1.5);
  });

  it('managed load balancers outside a region box survive an AZ loss', () => {
    const d = basicDesign({ rps: 1000, instances: 6 });
    d.nodes.find((n) => n.id === 'lb')!.parentId = undefined;
    const r = simulate({ design: d, scenario: { id: 's', name: 's', durationSec: 120, chaos: [{ type: 'kill_az', region: 'us-east', az: 'a', atSec: 30, durationSec: 60 }] } });
    expect(r.summary.availability).toBeGreaterThan(0.9);
  });

  it('faster LB health checks shorten the error window after an AZ loss', () => {
    const run = (interval: number) => {
      const d = basicDesign({ rps: 1000, instances: 6, replicas: 2 });
      d.nodes.find((n) => n.id === 'lb')!.config = { healthCheckIntervalSec: interval, unhealthyThreshold: 2 };
      return simulate({ design: d, scenario: { id: 's', name: 's', durationSec: 120, mix: { read: 1, write: 0 }, chaos: [{ type: 'kill_az', region: 'us-east', az: 'a', atSec: 30, durationSec: 60 }] } });
    };
    const slow = run(10);
    const fast = run(1);
    expect(fast.summary.availability).toBeGreaterThan(slow.summary.availability);
    expect(fast.errorRate.slice(35, 60).every((e) => e < 0.01)).toBe(true);
  });

  it('a stateless proxy with no datastore can still pass no_spof', () => {
    const d: Design = {
      schemaVersion: 1,
      groups: [{ id: 'r', kind: 'region', label: 'r', region: 'us-east', x: 0, y: 0, w: 100, h: 100 }],
      nodes: [
        { id: 'c', kind: 'client', label: 'c', x: 0, y: 0, config: {} },
        { id: 'lb', kind: 'lb', label: 'lb', x: 0, y: 0, parentId: 'r', config: {} },
        { id: 'p', kind: 'service', label: 'proxy', x: 0, y: 0, parentId: 'r', config: { instances: 3 } },
      ],
      edges: [
        { id: 'e1', source: 'c', target: 'lb', kind: 'sync', protocol: 'http' },
        { id: 'e2', source: 'lb', target: 'p', kind: 'sync', protocol: 'http' },
      ],
    };
    const [res] = runChecks(d, [{ id: 'x', type: 'no_spof', class: 'read', message: 'spof', severity: 'error' }]);
    expect(res.passed).toBe(true);
  });

  it('cache-aside counts as going through the cache', () => {
    const d = basicDesign({});
    const [res] = runChecks(d, [{ id: 'x', type: 'path_through', class: 'read', toKinds: ['sql'], throughAny: ['cache'], message: 'm', severity: 'error' }]);
    expect(res.passed).toBe(true);
    const bare = basicDesign({ cache: false });
    const [res2] = runChecks(bare, [{ id: 'x', type: 'path_through', class: 'read', toKinds: ['sql'], throughAny: ['cache'], message: 'm', severity: 'error' }]);
    expect(res2.passed).toBe(false);
  });

  it('a warm cache is warm on the first tick (no phantom stampede, no breaker trip)', () => {
    const d = basicDesign({ rps: 3000, instances: 8, breaker: true });
    const r = simulate({ design: d, scenario: { id: 's', name: 's', durationSec: 30 } });
    expect(r.events.filter((e) => e.kind === 'breaker')).toHaveLength(0);
    expect(r.errorRate[0]).toBeLessThan(0.01);
  });

  it('workers count downstream wait against their slots (Little’s law)', () => {
    const d: Design = {
      schemaVersion: 1,
      groups: [],
      nodes: [
        { id: 'c', kind: 'client', label: 'c', x: 0, y: 0, config: { rps: 400, readRatio: 0 } },
        { id: 's', kind: 'service', label: 's', x: 0, y: 0, config: { instances: 4 } },
        { id: 'q', kind: 'queue', label: 'q', x: 0, y: 0, config: {} },
        { id: 'w', kind: 'worker', label: 'w', x: 0, y: 0, config: { instances: 2, concurrency: 10, processingMs: 10 } },
        { id: 'x', kind: 'external_api', label: 'x', x: 0, y: 0, config: { latencyMs: 200 } },
      ],
      edges: [
        { id: 'e1', source: 'c', target: 's', kind: 'sync', protocol: 'http' },
        { id: 'e2', source: 's', target: 'q', kind: 'async', protocol: 'http' },
        { id: 'e3', source: 'q', target: 'w', kind: 'sync', protocol: 'http' },
        { id: 'e4', source: 'w', target: 'x', kind: 'sync', protocol: 'http' },
      ],
    };
    // 20 slots / ~0.21 s per message = ~95 msg/s, far below 400: the queue must grow.
    const r = simulate({ design: d, scenario: { id: 's', name: 's', durationSec: 60 } });
    expect(r.nodes.q.queue[59]).toBeGreaterThan(r.nodes.q.queue[10] * 2);
    expect(r.summary.maxQueueLagSec).toBeGreaterThan(10);
  });
});
