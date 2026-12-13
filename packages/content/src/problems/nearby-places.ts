import type { ProblemInput } from '@syssim/schema';
import { DesignBuilder, levelsOf, svc, wrk } from '../build';
import { steady, spike, daily, azLoss, slowStore, cacheFlush } from '../scenarios';

const LEVELS = levelsOf([
  [10_000, 12_000],
  [80_000, 70_000],
  [400_000, 320_000],
]);

// "Coffee near me" queries keyed by map tile; city centres are the hot tiles. Writes are reviews and
// business edits.
const traffic = { keyspace: { keys: 10_000_000, zipf: 1.1, valueKB: 3, writeZipf: 0.3 }, geo: { 'us-east': 0.6, 'us-west': 0.4 }, mix: { read: 0.995, write: 0.005 } } as const;

function ref(rps: number) {
  const b = new DesignBuilder();
  const r = b.region('r1', 'us-east');
  const writes = rps * 0.005;
  b.node('people', 'client', 'Map + search users', { rps, readRatio: 0.995 });
  b.node('dns', 'dns', 'DNS');
  b.node('lb', 'lb', 'Load balancer', { healthCheckIntervalSec: 2 }, { in: r, col: 0 });
  b.node('api', 'service', 'Places API', svc(rps, 2, { vcpu: 8, timeoutMs: 300, retries: 1, circuitBreaker: true }, { writeShare: 0.005 }), { in: r, col: 1 });
  b.node('tiles', 'cache', 'Tile results cache', { memoryGB: 128, clusterNodes: Math.max(2, Math.ceil(rps / 100_000)), replicas: 1, eviction: 'lfu', ttlSec: 1800 }, { in: r, col: 2 });
  b.node('geo', 'search', 'Geo index', { shards: Math.max(2, Math.ceil((writes * 10) / (2000 * 0.2))), replicas: Math.max(1, Math.min(5, Math.ceil((rps * 0.3) / 3000) - 1)), nodeSize: 'xlarge' }, { in: r, col: 3 });
  b.node('places', 'sql', 'Places + reviews', { instanceSize: 'large', readReplicas: 2, shards: Math.max(1, Math.ceil(writes / 2000)), shardKey: 'tenant_id' }, { in: r, col: 3 });
  b.node('changes', 'queue', 'Place changes', { partitions: 4, retentionHours: 24 }, { in: r, col: 2 });
  b.node('indexer', 'worker', 'Indexers', wrk(writes, 15, 16, {}, 20), { in: r, col: 4 });
  b.link('people', 'dns').link('dns', 'lb').link('lb', 'api');
  b.link('api', 'tiles', 'sync', ['read']).link('api', 'geo', 'sync', ['read']).link('api', 'places', 'sync', ['write']).link('api', 'changes', 'async');
  b.link('changes', 'indexer').link('indexer', 'geo');
  return b.done();
}

export const nearbyPlaces: ProblemInput = {
  slug: 'nearby-places',
  title: 'Nearby places',
  summary: 'Answer “what’s open near me” for millions of phones in under a quarter second.',
  prompt:
    'Design the search behind a local discovery app. A user opens the map and the app asks for places within a radius, filtered by category and open now, ranked by distance and rating. Requests cluster on a few dense city centres. Businesses edit their hours and people leave reviews, and those changes should show up within a few minutes, not instantly.',
  functional: ['Find places within a radius of a point', 'Filter by category, price and open now', 'Rank by distance, rating and popularity', 'Business edits and new reviews visible within five minutes'],
  slos: { p99Ms: 250, availability: 0.999, maxStaleReadRatio: 0.2 },
  levels: LEVELS,
  regions: ['us-east'],
  scenarios: [steady(traffic), spike(3, traffic), daily(traffic)],
  hiddenScenarios: [slowStore('search', 300, traffic), cacheFlush(traffic), azLoss('us-east', traffic)],
  checks: [
    { id: 'index', type: 'require_kind', kind: 'search', message: 'Radius queries scan a SQL table. A geo index (geohash, quadtree or S2 cells) turns them into a handful of lookups.' },
    { id: 'reads', type: 'path_through', class: 'read', toKinds: ['sql'], throughAny: [], severity: 'warning', message: 'Map reads hit the primary database. They tolerate minutes of staleness; serve them from the index and a cache.' },
    { id: 'spof', type: 'no_spof', class: 'read', message: 'One node failing empties every map.' },
  ],
  tags: ['search', 'caching', 'sharding'],
  estimateTruth: { dau: 50_000_000, requestsPerUserPerDay: 30, writeShare: 0.005, objectKB: 3, peakFactor: 2.5, retentionYears: 5 },
  hints: [
    'How would you name a small square of the map so nearby squares share a prefix?',
    'Thousands of people in Times Square send almost the same query. Can they share an answer?',
    'Does a new review have to reach the index before the reviewer’s request returns?',
  ],
  referenceDesigns: Object.fromEntries(LEVELS.map((l) => [String(l.level), ref(l.baseRps)])),
};
