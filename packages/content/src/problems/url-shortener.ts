import type { ProblemInput } from '@syssim/schema';
import { DesignBuilder, instancesFor, levelsOf, svc } from '../build';
import { steady, spike, celebrity, azLoss, primaryFailover, cacheFlush } from '../scenarios';

const LEVELS = levelsOf([
  [10_000, 4_000],
  [100_000, 24_000],
  [1_000_000, 180_000],
]);

const traffic = { keyspace: { keys: 400_000_000, zipf: 1.05, valueKB: 0.4, writeZipf: 0 }, geo: { 'us-east': 1 }, mix: { read: 0.95, write: 0.05 } } as const;

function ref(rps: number) {
  const b = new DesignBuilder();
  const r = b.region('r1', 'us-east');
  b.node('users', 'client', 'Users', { rps, readRatio: 0.95 });
  b.node('dns', 'dns', 'DNS');
  b.node('lb', 'lb', 'Load balancer', { healthCheckIntervalSec: 2 }, { in: r, col: 0 });
  b.node('api', 'service', 'Redirect API', svc(rps, 1.5, { vcpu: 4, timeoutMs: 300, retries: 1, circuitBreaker: true }), { in: r, col: 1 });
  b.node('cache', 'cache', 'Link cache', { memoryGB: rps >= 500_000 ? 256 : rps >= 50_000 ? 96 : 32, clusterNodes: Math.max(2, Math.ceil(rps / 60_000)), replicas: rps >= 500_000 ? 2 : 1, eviction: 'lfu', ttlSec: 86_400 }, { in: r, col: 2 });
  b.node('db', 'sql', 'Links DB', { instanceSize: 'xlarge', shards: Math.max(1, Math.ceil((rps * 0.05) / 3000)), shardKey: 'hash_id', readReplicas: 2 }, { in: r, col: 3 });
  b.link('users', 'dns').link('dns', 'lb').link('lb', 'api').link('api', 'cache').link('api', 'db');
  return b.done();
}

export const urlShortener: ProblemInput = {
  slug: 'url-shortener',
  title: 'URL shortener',
  summary: 'Turn long links into short ones and redirect billions of clicks a day.',
  prompt:
    'Design a link shortener. Users create a short code for a long URL, and anyone who opens the short link gets redirected. Reads outnumber writes about twenty to one, and a small set of links get most of the clicks. Redirects sit in front of every click, so they have to be fast.',
  functional: ['Create a short code for a URL, optionally with a custom alias', 'Redirect a short code to its URL', 'Links never change once created', 'Expired links stop redirecting'],
  slos: { p99Ms: 120, availability: 0.999 },
  levels: LEVELS,
  regions: ['us-east'],
  scenarios: [steady(traffic), spike(2, traffic), celebrity(0.3, traffic)],
  hiddenScenarios: [azLoss('us-east', traffic), primaryFailover(traffic), cacheFlush(traffic)],
  checks: [
    { id: 'cache', type: 'path_through', class: 'read', toKinds: ['sql', 'nosql'], throughAny: ['cache', 'cdn'], severity: 'warning', message: 'Redirect reads reach the database with no cache in front. At 20:1 that is the database doing work a cache does for a tenth of the price.' },
    { id: 'spof', type: 'no_spof', class: 'read', message: 'One node failing takes redirects down.' },
    { id: 'az', type: 'multi_az', kinds: ['service', 'sql'], message: 'Everything sits in one availability zone.' },
  ],
  tags: ['caching', 'sharding', 'replication'],
  estimateTruth: { dau: 100_000_000, requestsPerUserPerDay: 8, writeShare: 0.05, objectKB: 0.4, peakFactor: 1.1, retentionYears: 5 },
  hints: [
    'Most clicks go to a few links. What does that say about how big the cache needs to be?',
    'A 301 is cached by browsers and a 302 is not. Which one do you want if you also count clicks?',
    'How do two writers avoid picking the same code?',
  ],
  referenceDesigns: Object.fromEntries(LEVELS.map((l) => [String(l.level), ref(l.baseRps)])),
  free: true,
};
