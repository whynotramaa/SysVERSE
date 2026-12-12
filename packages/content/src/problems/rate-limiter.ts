import type { ProblemInput } from '@syssim/schema';
import { DesignBuilder, levelsOf, svc } from '../build';
import { steady, spike, daily, azLoss, cacheFlush, slowStore } from '../scenarios';

const LEVELS = levelsOf([
  [10_000, 10_000],
  [100_000, 60_000],
  [1_000_000, 600_000],
]);

// Every request reads its tenant's counter and bumps it: half reads, half writes, and the
// big tenants are the hot keys.
const traffic = { keyspace: { keys: 2_000_000, zipf: 0.8, valueKB: 0.1 }, geo: { 'us-east': 1 }, mix: { read: 0.5, write: 0.5 } } as const;

function ref(rps: number) {
  const b = new DesignBuilder();
  const r = b.region('r1', 'us-east');
  b.node('clients', 'client', 'API clients', { rps, readRatio: 0.5 });
  b.node('dns', 'dns', 'DNS');
  b.node('lb', 'lb', 'Load balancer', { healthCheckIntervalSec: 2 }, { in: r, col: 0 });
  b.node('limiter', 'service', 'Limiter', svc(rps, 0.4, { vcpu: 8, timeoutMs: 50, retries: 0, circuitBreaker: true }, { writeShare: 0.5 }), { in: r, col: 1 });
  b.node('counters', 'cache', 'Counter store', { memoryGB: 8, clusterNodes: Math.max(2, Math.ceil(rps / 50_000)), replicas: 2, eviction: 'lru', ttlSec: 120 }, { in: r, col: 2 });
  b.node('backend', 'service', 'Protected API', svc(rps * 0.97, 3, { vcpu: 8, timeoutMs: 500, retries: 1, circuitBreaker: true }, { writeShare: 0.5 }), { in: r, col: 2 });
  b.link('clients', 'dns').link('dns', 'lb').link('lb', 'limiter').link('limiter', 'counters').link('limiter', 'backend');
  return b.done();
}

export const rateLimiter: ProblemInput = {
  slug: 'rate-limiter',
  title: 'Distributed rate limiter',
  summary: 'Enforce per-tenant quotas in front of an API without becoming the outage.',
  prompt:
    'Design a rate limiter that sits in front of a public API and enforces per-tenant limits (for example 1,000 requests a minute per key). Every request checks and bumps a counter, so the limiter is on the hot path of all traffic. A few tenants send most of the requests. Decide what happens when the counter store is slow or empty: fail open, or fail closed.',
  functional: ['Per-key limits with a sliding or token-bucket window', 'Return 429 with a Retry-After header when over quota', 'Limits apply across all limiter instances', 'Config changes take effect within a minute'],
  slos: { p99Ms: 100, availability: 0.999 },
  levels: LEVELS,
  regions: ['us-east'],
  scenarios: [steady(traffic), spike(2, traffic), daily(traffic)],
  hiddenScenarios: [azLoss('us-east', traffic), cacheFlush(traffic), slowStore('cache', 30, traffic)],
  checks: [
    { id: 'shared', type: 'require_kind', kind: 'cache', message: 'Counters live in each instance’s memory, so a tenant gets N times its limit with N instances. Keep counters in a shared store.' },
    { id: 'spof', type: 'no_spof', class: 'read', message: 'One node failing takes the whole API down, since every request passes through the limiter.' },
    { id: 'az', type: 'multi_az', kinds: ['service'], message: 'The limiter runs in one availability zone.' },
  ],
  tags: ['rate-limiting', 'caching', 'load-balancing'],
  estimateTruth: { dau: 5_000_000, requestsPerUserPerDay: 170, writeShare: 0.5, objectKB: 0.1, peakFactor: 1.5, retentionYears: 0.01 },
  hints: [
    'A counter in each instance’s memory is fast, but how does it enforce a global limit?',
    'Counters only need to live for one window. What does that mean for memory and persistence?',
    'If the counter store goes away, is letting everything through or blocking everything the bigger risk?',
  ],
  referenceDesigns: Object.fromEntries(LEVELS.map((l) => [String(l.level), ref(l.baseRps)])),
  free: true,
};
