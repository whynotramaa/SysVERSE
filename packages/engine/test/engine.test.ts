import { describe, expect, it } from 'vitest';
import type { Design } from '@syssim/schema';
import {
  dexp,
  dlog,
  dsin,
  dpow,
  dsqrt,
  sha256Hex,
  canonicalJson,
  hashOf,
  Rng,
  erlangC,
  zipfBins,
  cacheHitRatio,
  hottestShardShare,
  simulate,
  compile,
  MODELS_V1,
  runChecks,
  SimError,
} from '../src/index';
import { basicDesign } from './fixtures';

const sec = (arr: number[], from: number, to: number) => arr.slice(from, to);
const avg = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / Math.max(1, xs.length);
const max = (xs: number[]) => xs.reduce((a, b) => Math.max(a, b), -Infinity);

describe('deterministic math', () => {
  it('matches the platform to ~1e-14 across a wide range', () => {
    for (let x = -700; x < 700; x += 0.731) expect(Math.abs(dexp(x) - Math.exp(x)) / Math.exp(x)).toBeLessThan(5e-15);
    for (let x = 1e-300; x < 1e300; x *= 7.3) expect(Math.abs(dlog(x) - Math.log(x))).toBeLessThan(1e-12 * Math.max(1, Math.abs(Math.log(x))));
    for (let x = -50; x < 50; x += 0.37) expect(Math.abs(dsin(x) - Math.sin(x))).toBeLessThan(1e-12);
    for (let x = 1e-6; x < 1e12; x *= 3.7) expect(Math.abs(dsqrt(x) - Math.sqrt(x)) / Math.sqrt(x)).toBeLessThan(1e-15);
    expect(dpow(2, 10)).toBeCloseTo(1024, 9);
    expect(dexp(0)).toBe(1);
    expect(dlog(1)).toBe(0);
  });

  it('is bit-stable (golden canary: changes here mean results shift across versions)', () => {
    const parts: string[] = [];
    for (let x = -20; x < 20; x += 0.913) parts.push(dexp(x).toString(), dlog(Math.abs(x) + 0.1).toString(), dsin(x).toString());
    expect(sha256Hex(parts.join(','))).toMatchSnapshot();
  });
});

describe('hashing and randomness', () => {
  it('computes SHA-256 test vectors', () => {
    expect(sha256Hex('abc')).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
    expect(sha256Hex('')).toBe('e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855');
    expect(sha256Hex('a'.repeat(1000))).toBe('41edece42d63e8d9bf515a9ba6932e1c20cbc9f5a5d134645adb5db1b9737ea3');
  });

  it('canonical JSON ignores key order', () => {
    expect(canonicalJson({ b: 1, a: [2, { d: 1, c: 2 }] })).toBe('{"a":[2,{"c":2,"d":1}],"b":1}');
    expect(hashOf({ x: 1, y: 2 })).toBe(hashOf({ y: 2, x: 1 }));
  });

  it('seeded streams repeat exactly and differ by seed', () => {
    const a = new Rng(42);
    const b = new Rng(42);
    const c = new Rng(43);
    const sa = Array.from({ length: 50 }, () => a.u32());
    const sb = Array.from({ length: 50 }, () => b.u32());
    const sc = Array.from({ length: 50 }, () => c.u32());
    expect(sa).toEqual(sb);
    expect(sa).not.toEqual(sc);
    const r = new Rng(7);
    const m = avg(Array.from({ length: 20000 }, () => r.exp(2)));
    expect(m).toBeGreaterThan(0.48);
    expect(m).toBeLessThan(0.52);
  });
});

describe('queueing and caching formulas', () => {
  it('Erlang C matches known values', () => {
    expect(erlangC(1, 0.5)).toBeCloseTo(0.5, 12); // M/M/1: P(wait) = ρ
    expect(erlangC(2, 1)).toBeCloseTo(1 / 3, 12);
    expect(erlangC(10, 8)).toBeCloseTo(0.4092, 3);
    expect(erlangC(4, 4.2)).toBe(1);
  });

  it("doubling a cache doesn't double the hit rate (Che's approximation over Zipf)", () => {
    const keys = zipfBins(10_000_000, 0.9);
    const h1 = cacheHitRatio(keys, 100_000, 'lru', 10_000, 0);
    const h2 = cacheHitRatio(keys, 200_000, 'lru', 10_000, 0);
    expect(h1).toBeGreaterThan(0.2);
    expect(h2).toBeGreaterThan(h1);
    expect(h2).toBeLessThan(h1 * 1.5);
    const lfu = cacheHitRatio(keys, 100_000, 'lfu', 10_000, 0);
    const rnd = cacheHitRatio(keys, 100_000, 'random', 10_000, 0);
    expect(lfu).toBeGreaterThan(h1);
    expect(rnd).toBeLessThan(h1);
    expect(cacheHitRatio(keys, 20_000_000, 'lru', 10_000, 0)).toBe(1);
  });

  it('a short TTL caps the hit rate even when memory is plentiful', () => {
    const keys = zipfBins(10_000_000, 0.9);
    const big = cacheHitRatio(keys, 20_000_000, 'lru', 1000, 0);
    const ttl = cacheHitRatio(keys, 20_000_000, 'lru', 1000, 10);
    expect(big).toBe(1);
    expect(ttl).toBeLessThan(0.6);
  });

  it('country shard keys are hot, hashed ids are not', () => {
    const keys = zipfBins(10_000_000, 0.9);
    expect(hottestShardShare('country', 8, keys, 0, 'write')).toBeGreaterThan(0.3);
    expect(hottestShardShare('hash_id', 8, keys, 0, 'write')).toBeLessThan(0.16);
    expect(hottestShardShare('created_at', 8, keys, 0, 'write')).toBe(1);
    expect(hottestShardShare('hash_id', 8, keys, 0.4, 'read')).toBeGreaterThan(0.45);
  });
});

describe('simulation determinism', () => {
  const scenario = { id: 'd', name: 'd', durationSec: 60, chaos: [{ type: 'flush_cache' as const, atSec: 20, target: { kind: 'cache' as const } }] };

  it('same inputs give byte-identical output', () => {
    const a = simulate({ design: basicDesign({ instances: 6 }), scenario });
    const b = simulate({ design: basicDesign({ instances: 6 }), scenario });
    expect(JSON.stringify(a)).toBe(JSON.stringify(b));
  });

  it('array order and node positions do not change the result', () => {
    const d1 = basicDesign({ instances: 6 });
    const d2: Design = { ...d1, nodes: [...d1.nodes].reverse().map((n) => ({ ...n, x: n.x + 37 })), edges: [...d1.edges].reverse() };
    const a = simulate({ design: d1, scenario });
    const b = simulate({ design: d2, scenario });
    expect(a.key).toBe(b.key);
    expect(JSON.stringify(a.summary)).toBe(JSON.stringify(b.summary));
  });

  it('a different seed gives a different (but close) run', () => {
    const a = simulate({ design: basicDesign({ instances: 6 }), scenario, seed: 1 });
    const b = simulate({ design: basicDesign({ instances: 6 }), scenario, seed: 2 });
    expect(a.key).not.toBe(b.key);
    expect(Math.abs(a.summary.p99Ms - b.summary.p99Ms) / a.summary.p99Ms).toBeLessThan(0.25);
  });

  it('golden result canary', () => {
    const r = simulate({ design: basicDesign({ instances: 6 }), scenario });
    expect(hashOf(r)).toMatchSnapshot();
  });
});

describe('modeled behaviors', () => {
  it('latency explodes as load nears capacity (the queueing cliff)', () => {
    const p99 = (rps: number) => simulate({ design: basicDesign({ rps, instances: 4, cpuMs: 5 }), scenario: { id: 'q', name: 'q', durationSec: 60 } }).summary.p99Ms;
    const light = p99(400);
    const busy = p99(1300);
    const over = p99(1900);
    expect(busy).toBeGreaterThan(light);
    expect(over).toBeGreaterThan(busy * 5);
  });

  it('retries turn a short spike into a storm that outlives it; a breaker recovers', () => {
    const d = (retries: number, breaker: boolean): Design => ({
      schemaVersion: 1,
      groups: [],
      nodes: [
        { id: 'c', kind: 'client', label: 'c', x: 0, y: 0, config: { rps: 1200, readRatio: 0.5 } },
        { id: 'api', kind: 'service', label: 'api', x: 0, y: 0, config: { instances: 6, vcpu: 2, cpuMsPerRequest: 2, retries, backoff: 'exponential', circuitBreaker: breaker, timeoutMs: 300 } },
        { id: 'db', kind: 'sql', label: 'db', x: 0, y: 0, config: { instanceSize: 'small', readReplicas: 0 } },
      ],
      edges: [
        { id: 'e1', source: 'c', target: 'api', kind: 'sync', protocol: 'http' },
        { id: 'e2', source: 'api', target: 'db', kind: 'sync', protocol: 'http' },
      ],
    });
    const sc = { id: 's', name: 's', durationSec: 240, shapes: [{ type: 'steady' as const }, { type: 'spike' as const, atSec: 30, multiplier: 1.6, rampSec: 2, holdSec: 15 }] };
    const none = simulate({ design: d(0, false), scenario: sc });
    const storm = simulate({ design: d(3, false), scenario: sc });
    const fixed = simulate({ design: d(3, true), scenario: sc });
    // Long after the spike: no-retry has recovered, the storm hasn't.
    expect(avg(sec(none.errorRate, 200, 240))).toBeLessThan(0.02);
    expect(avg(sec(storm.errorRate, 200, 240))).toBeGreaterThan(0.9);
    expect(avg(sec(storm.nodes.db.util, 200, 240))).toBeGreaterThan(2);
    expect(storm.summary.retryAmplification).toBeGreaterThan(1.8);
    expect(fixed.summary.availability).toBeGreaterThan(0.85);
    expect(fixed.events.some((e) => e.kind === 'breaker')).toBe(true);
    expect(storm.bottlenecks.some((b) => b.reason.startsWith('Retry storm'))).toBe(true);
  });

  it('flushing the cache sends a spike to the database', () => {
    const r = simulate({ design: basicDesign({ instances: 8 }), scenario: { id: 'f', name: 'f', durationSec: 90, chaos: [{ type: 'flush_cache', atSec: 30, target: { kind: 'cache' } }] } });
    const before = avg(sec(r.nodes.db.rps, 20, 29));
    const after = avg(sec(r.nodes.db.rps, 31, 35));
    expect(after).toBeGreaterThan(before * 1.5);
    expect(r.nodes.cache.hit![31]).toBeLessThan(r.nodes.cache.hit![25] * 0.5);
    expect(r.bottlenecks.some((b) => b.nodeId === 'cache')).toBe(true);
  });

  it('a primary failover fails writes until a replica takes over; no replica means a long outage', () => {
    const sc = { id: 'f', name: 'f', durationSec: 300, chaos: [{ type: 'db_failover' as const, atSec: 30, target: { kind: 'sql' as const } }] };
    const withReplica = simulate({ design: basicDesign({ instances: 8, replicas: 1 }), scenario: sc });
    const without = simulate({ design: basicDesign({ instances: 8, replicas: 0 }), scenario: sc });
    const wr = withReplica.classes.write;
    const wAv = (r: typeof wr, j: number) => r.good[j] / r.offered[j];
    expect(wAv(wr, 40)).toBeLessThan(0.05);
    expect(wAv(wr, 70)).toBeGreaterThan(0.95);
    expect(wAv(without.classes.write, 150)).toBeLessThan(0.05);
    expect(without.summary.availability).toBeLessThan(withReplica.summary.availability);
  });

  it('a country shard key creates a hot shard that hash(id) avoids', () => {
    const d = (shardKey: 'country' | 'hash_id'): Design => {
      const b = basicDesign({ instances: 40, rps: 6000 });
      const db = b.nodes.find((n) => n.id === 'db')!;
      db.config = { instanceSize: 'medium', readReplicas: 2, shards: 8, shardKey };
      const c = b.nodes.find((n) => n.id === 'client')!;
      c.config = { rps: 6000, readRatio: 0.3 };
      return b;
    };
    const hot = simulate({ design: d('country'), scenario: { id: 'h', name: 'h', durationSec: 60 } });
    const ok = simulate({ design: d('hash_id'), scenario: { id: 'h', name: 'h', durationSec: 60 } });
    expect(avg(hot.nodes.db.util)).toBeGreaterThan(avg(ok.nodes.db.util) * 2);
    expect(hot.summary.p99Ms).toBeGreaterThan(ok.summary.p99Ms);
    expect(hot.bottlenecks.some((b) => b.reason.includes('hot shard'))).toBe(true);
  });

  it('async replicas lag under write pressure and serve stale reads; sync replicas do not', () => {
    const d = (replication: 'async' | 'sync'): Design => {
      const b = basicDesign({ instances: 10, rps: 3000, cache: false });
      b.nodes.find((n) => n.id === 'client')!.config = { rps: 3000, readRatio: 0.6 };
      b.nodes.find((n) => n.id === 'db')!.config = { instanceSize: 'medium', readReplicas: 2, replication };
      return b;
    };
    const sc = { id: 'w', name: 'w', durationSec: 120, keyspace: { keys: 100_000, zipf: 1.1, valueKB: 1, hotKeyShare: 0, hotKeyStartSec: 0 }, shapes: [{ type: 'steady' as const }, { type: 'write_burst' as const, atSec: 20, multiplier: 1.6, holdSec: 60 }] };
    const a = simulate({ design: d('async'), scenario: sc });
    const s = simulate({ design: d('sync'), scenario: sc });
    expect(max(a.nodes.db.lag!)).toBeGreaterThan(1);
    expect(a.summary.staleReadRatio).toBeGreaterThan(0.01);
    expect(s.summary.staleReadRatio).toBe(0);
  });

  it('too many service instances exhaust database connections', () => {
    const b = basicDesign({ instances: 200, rps: 2000 });
    b.nodes.find((n) => n.id === 'db')!.config = { instanceSize: 'small', readReplicas: 0 };
    const r = simulate({ design: b, scenario: { id: 'p', name: 'p', durationSec: 30 } });
    expect(r.summary.availability).toBeLessThan(0.9);
    expect(r.bottlenecks.some((x) => x.reason.includes('connection pool'))).toBe(true);
  });

  it('autoscaling lags a flash spike: it hurts first, then recovers', () => {
    const b = basicDesign({ instances: 4, rps: 1000 });
    b.nodes.find((n) => n.id === 'api')!.config = { instances: 4, vcpu: 2, cpuMsPerRequest: 5, autoscale: true, minInstances: 4, maxInstances: 60, targetUtilization: 0.6, retries: 1 };
    const r = simulate({ design: b, scenario: { id: 'a', name: 'a', durationSec: 240, shapes: [{ type: 'steady' }, { type: 'spike', atSec: 30, multiplier: 5, rampSec: 5, holdSec: 180 }] } });
    expect(r.events.some((e) => e.kind === 'autoscale')).toBe(true);
    expect(max(sec(r.overall.p99, 35, 60))).toBeGreaterThan(1000);
    expect(avg(sec(r.overall.p99, 180, 210))).toBeLessThan(300);
    expect(max(r.nodes.api.instances)).toBeGreaterThan(12);
  });

  it('geo DNS sends users to the nearest healthy region and fails over after the TTL', () => {
    const region = (r: 'us-east' | 'eu-west', id: string) => [
      { id: `lb-${id}`, kind: 'lb' as const, label: `lb ${r}`, x: 0, y: 0, parentId: `g-${id}`, config: {} },
      { id: `api-${id}`, kind: 'service' as const, label: `api ${r}`, x: 0, y: 0, parentId: `g-${id}`, config: { instances: 12, cpuMsPerRequest: 4 } },
      { id: `db-${id}`, kind: 'nosql' as const, label: `db ${r}`, x: 0, y: 0, parentId: `g-${id}`, config: { partitions: 32 } },
    ];
    const d: Design = {
      schemaVersion: 1,
      groups: [
        { id: 'g-a', kind: 'region', label: 'us-east', region: 'us-east', x: 0, y: 0, w: 100, h: 100 },
        { id: 'g-b', kind: 'region', label: 'eu-west', region: 'eu-west', x: 0, y: 0, w: 100, h: 100 },
      ],
      nodes: [{ id: 'users', kind: 'client', label: 'Users', x: 0, y: 0, config: { rps: 3000, readRatio: 0.9 } }, { id: 'dns', kind: 'dns', label: 'DNS', x: 0, y: 0, config: { policy: 'geo', ttlSec: 30 } }, ...region('us-east', 'a'), ...region('eu-west', 'b')],
      edges: [
        { id: 'u-d', source: 'users', target: 'dns', kind: 'sync', protocol: 'http' },
        { id: 'd-a', source: 'dns', target: 'lb-a', kind: 'sync', protocol: 'http' },
        { id: 'd-b', source: 'dns', target: 'lb-b', kind: 'sync', protocol: 'http' },
        { id: 'la', source: 'lb-a', target: 'api-a', kind: 'sync', protocol: 'http' },
        { id: 'lb', source: 'lb-b', target: 'api-b', kind: 'sync', protocol: 'http' },
        { id: 'aa', source: 'api-a', target: 'db-a', kind: 'sync', protocol: 'http' },
        { id: 'ab', source: 'api-b', target: 'db-b', kind: 'sync', protocol: 'http' },
      ],
    };
    const r = simulate({ design: d, scenario: { id: 'g', name: 'g', durationSec: 150, geo: { 'us-east': 0.5, 'eu-west': 0.5 }, chaos: [{ type: 'kill_region', atSec: 30, region: 'us-east' }] } });
    // Before: both regions serve local users.
    expect(r.nodes['api-a'].rps[20]).toBeGreaterThan(1000);
    expect(r.nodes['api-b'].rps[20]).toBeGreaterThan(1000);
    // During the TTL window US users hit a dead region.
    expect(r.errorRate[40]).toBeGreaterThan(0.3);
    // After the TTL, everyone lands in eu-west (cross-Atlantic latency for US users).
    expect(r.errorRate[90]).toBeLessThan(0.02);
    expect(r.nodes['api-b'].rps[90]).toBeGreaterThan(2500);
    expect(r.overall.p50[90]).toBeGreaterThan(r.overall.p50[20]);
  });

  it('queues buffer bursts; consumers that are too slow let depth grow', () => {
    const d = (workers: number): Design => ({
      schemaVersion: 1,
      groups: [],
      nodes: [
        { id: 'c', kind: 'client', label: 'c', x: 0, y: 0, config: { rps: 2000, readRatio: 0 } },
        { id: 'api', kind: 'service', label: 'api', x: 0, y: 0, config: { instances: 6, cpuMsPerRequest: 2 } },
        { id: 'q', kind: 'queue', label: 'q', x: 0, y: 0, config: { partitions: 4 } },
        { id: 'w', kind: 'worker', label: 'w', x: 0, y: 0, config: { instances: workers, processingMs: 40, concurrency: 8 } },
        { id: 'db', kind: 'nosql', label: 'db', x: 0, y: 0, config: { partitions: 16 } },
      ],
      edges: [
        { id: 'e1', source: 'c', target: 'api', kind: 'sync', protocol: 'http' },
        { id: 'e2', source: 'api', target: 'q', kind: 'async', protocol: 'http' },
        { id: 'e3', source: 'q', target: 'w', kind: 'sync', protocol: 'http' },
        { id: 'e4', source: 'w', target: 'db', kind: 'sync', protocol: 'http' },
      ],
    });
    const slow = simulate({ design: d(4), scenario: { id: 'q', name: 'q', durationSec: 60 } });
    const fast = simulate({ design: d(20), scenario: { id: 'q', name: 'q', durationSec: 60 } });
    expect(slow.nodes.q.queue[59]).toBeGreaterThan(slow.nodes.q.queue[10] * 3);
    expect(slow.summary.maxQueueLagSec).toBeGreaterThan(10);
    expect(fast.summary.maxQueueLagSec).toBeLessThan(1);
    // Producers stay fast either way: the queue decouples them.
    expect(slow.summary.p99Ms).toBeLessThan(200);
    expect(slow.summary.availability).toBeGreaterThan(0.999);
  });

  it('cross-region calls add their round trip', () => {
    const d = (dbRegion: 'us-east' | 'ap-south'): Design => {
      const b = basicDesign({ instances: 8, cache: false });
      b.groups.push({ id: 'r2', kind: 'region', label: 'r2', region: dbRegion, x: 0, y: 0, w: 100, h: 100 });
      b.nodes.find((n) => n.id === 'db')!.parentId = 'r2';
      return b;
    };
    const near = simulate({ design: d('us-east'), scenario: { id: 'x', name: 'x', durationSec: 30 } });
    const far = simulate({ design: d('ap-south'), scenario: { id: 'x', name: 'x', durationSec: 30 } });
    expect(far.summary.p50Ms - near.summary.p50Ms).toBeGreaterThan(150);
  });

  it('a gateway rate limit rejects the excess with 429s', () => {
    const b = basicDesign({ instances: 8 });
    b.nodes.push({ id: 'gw', kind: 'gateway', label: 'gw', x: 0, y: 0, config: { rateLimitRps: 1000 } });
    b.edges = b.edges.filter((e) => e.id !== 'e1');
    b.edges.push({ id: 'g1', source: 'client', target: 'gw', kind: 'sync', protocol: 'http' }, { id: 'g2', source: 'gw', target: 'lb', kind: 'sync', protocol: 'http' });
    const r = simulate({ design: b, scenario: { id: 'g', name: 'g', durationSec: 30 } });
    expect(r.summary.availability).toBeGreaterThan(0.45);
    expect(r.summary.availability).toBeLessThan(0.55);
    expect(r.bottlenecks.some((x) => x.reason.includes('429'))).toBe(true);
  });

  it('quorum reads survive an AZ loss with RF=3; ALL does not', () => {
    const d = (consistency: 'quorum' | 'all'): Design => ({
      schemaVersion: 1,
      groups: [{ id: 'r', kind: 'region', label: 'r', region: 'us-east', x: 0, y: 0, w: 100, h: 100 }],
      nodes: [
        { id: 'c', kind: 'client', label: 'c', x: 0, y: 0, config: { rps: 1000, readRatio: 0.9 } },
        { id: 'api', kind: 'service', label: 'api', x: 0, y: 0, parentId: 'r', config: { instances: 6, cpuMsPerRequest: 2 } },
        { id: 'kv', kind: 'nosql', label: 'kv', x: 0, y: 0, parentId: 'r', config: { partitions: 8, replicationFactor: 3, consistency } },
      ],
      edges: [
        { id: 'e1', source: 'c', target: 'api', kind: 'sync', protocol: 'http' },
        { id: 'e2', source: 'api', target: 'kv', kind: 'sync', protocol: 'http' },
      ],
    });
    const sc = { id: 'z', name: 'z', durationSec: 90, chaos: [{ type: 'kill_az' as const, atSec: 30, durationSec: 30, region: 'us-east' as const, az: 'b' as const }] };
    const q = simulate({ design: d('quorum'), scenario: sc });
    const all = simulate({ design: d('all'), scenario: sc });
    expect(q.errorRate[50]).toBeLessThan(0.05);
    expect(all.errorRate[50]).toBeGreaterThan(0.9);
  });

  it('a service in one AZ dies with the AZ; one spread across AZs keeps serving', () => {
    const d = (spread: boolean): Design => {
      const b = basicDesign({ instances: 9 });
      b.groups = [
        { id: 'r1', kind: 'region', label: 'us-east', region: 'us-east', x: 0, y: 0, w: 100, h: 100 },
        { id: 'aza', kind: 'az', label: 'a', region: 'us-east', az: 'a', parentId: 'r1', x: 0, y: 0, w: 50, h: 50 },
      ];
      b.nodes.find((n) => n.id === 'api')!.parentId = spread ? 'r1' : 'aza';
      return b;
    };
    const sc = { id: 'z', name: 'z', durationSec: 90, chaos: [{ type: 'kill_az' as const, atSec: 30, durationSec: 40, region: 'us-east' as const, az: 'a' as const }] };
    const single = simulate({ design: d(false), scenario: sc });
    const spread = simulate({ design: d(true), scenario: sc });
    expect(single.errorRate[50]).toBeGreaterThan(0.9);
    // The spread service keeps serving; only writes blip while the DB primary (AZ a) fails over.
    expect(spread.errorRate[50]).toBeLessThan(0.15);
    expect(spread.errorRate[65]).toBeLessThan(0.02);
    expect(single.errorRate[65]).toBeGreaterThan(0.9);
  });

  it('marks unroutable designs as errors before the run, not mid-run', () => {
    const d: Design = {
      schemaVersion: 1,
      groups: [],
      nodes: [
        { id: 'c', kind: 'client', label: 'c', x: 0, y: 0, config: { rps: 10, readRatio: 1, staticRatio: 0.5 } },
        { id: 'lb', kind: 'lb', label: 'lb', x: 0, y: 0, config: {} },
      ],
      edges: [{ id: 'e', source: 'c', target: 'lb', kind: 'sync', protocol: 'http' }],
    };
    const g = compile(d, MODELS_V1);
    expect(g.issues.some((i) => i.severity === 'error' && i.nodeIds.includes('lb'))).toBe(true);
    expect(() => simulate({ design: d, scenario: { id: 'x', name: 'x', durationSec: 10 } })).toThrow(SimError);
    const bad: Design = { ...d, edges: [{ id: 'x', source: 'c', target: 'c', kind: 'sync', protocol: 'http' }] };
    expect(compile(bad, MODELS_V1).hasErrors).toBe(true);
  });

  it('cycles run with a warning instead of hanging, bounded by capacity', () => {
    const d: Design = {
      schemaVersion: 1,
      groups: [],
      nodes: [
        { id: 'c', kind: 'client', label: 'c', x: 0, y: 0, config: { rps: 100, readRatio: 0 } },
        { id: 'a', kind: 'service', label: 'a', x: 0, y: 0, config: { instances: 2 } },
        { id: 'q', kind: 'queue', label: 'q', x: 0, y: 0, config: {} },
        { id: 'w', kind: 'worker', label: 'w', x: 0, y: 0, config: { instances: 2 } },
        { id: 'db', kind: 'sql', label: 'db', x: 0, y: 0, config: {} },
      ],
      edges: [
        { id: 'e1', source: 'c', target: 'a', kind: 'sync', protocol: 'http' },
        { id: 'e2', source: 'a', target: 'q', kind: 'async', protocol: 'http' },
        { id: 'e3', source: 'q', target: 'w', kind: 'sync', protocol: 'http' },
        { id: 'e4', source: 'w', target: 'q', kind: 'async', protocol: 'http', classes: ['write'] },
        { id: 'e5', source: 'a', target: 'db', kind: 'sync', protocol: 'http' },
      ],
    };
    const g = compile(d, MODELS_V1);
    expect(g.issues.some((i) => i.id === 'cycle')).toBe(true);
    const r = simulate({ design: d, scenario: { id: 'x', name: 'x', durationSec: 30 } });
    // Every processed message republishes itself, so depth only grows, but rates stay bounded.
    expect(r.nodes.q.queue[29]).toBeGreaterThan(r.nodes.q.queue[5]);
    expect(max(r.nodes.w.rps)).toBeLessThan(1e6);
  });
});

describe('graph checks', () => {
  it('finds a single point of failure in the write path', () => {
    const weak = basicDesign({ instances: 1, replicas: 0 });
    const strong = basicDesign({ instances: 3, replicas: 1 });
    const check = [{ id: 'spof', type: 'no_spof' as const, class: 'write' as const, message: 'No single point of failure in the write path', severity: 'error' as const }];
    const a = runChecks(weak, check);
    const b = runChecks(strong, check);
    expect(a[0].passed).toBe(false);
    expect(a[0].nodeIds.sort()).toEqual(['api', 'db']);
    expect(b[0].passed).toBe(true);
  });

  it('requires writes to pass through a queue or idempotent services', () => {
    const check = [{ id: 'q', type: 'path_through' as const, class: 'write' as const, toKinds: ['sql' as const], throughAny: ['queue' as const], orServiceFlag: 'idempotencyKeys' as const, message: 'Writes go through a queue or use idempotency keys', severity: 'error' as const }];
    const plain = basicDesign();
    expect(runChecks(plain, check)[0].passed).toBe(false);
    const idem = basicDesign();
    idem.nodes.find((n) => n.id === 'api')!.config.idempotencyKeys = true;
    expect(runChecks(idem, check)[0].passed).toBe(true);
  });
});
