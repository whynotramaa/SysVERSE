import type { ProblemInput } from '@syssim/schema';
import { DesignBuilder, levelsOf, svc, wrk } from '../build';
import { steady, spike, celebrity, azLoss, cacheFlush, slowStore } from '../scenarios';

const LEVELS = levelsOf([
  [10_000, 12_000],
  [100_000, 70_000],
  [1_000_000, 600_000],
]);

// Keys are prefixes. A handful of prefixes ("a", "th", "new") take a big share of keystrokes.
const traffic = { keyspace: { keys: 20_000_000, zipf: 1.15, valueKB: 1.5, writeZipf: 0.5 }, geo: { 'us-east': 1 }, mix: { read: 0.995, write: 0.005 } } as const;

function ref(rps: number) {
  const b = new DesignBuilder();
  const r = b.region('r1', 'us-east');
  b.node('typists', 'client', 'Search box', { rps, readRatio: 0.995 });
  b.node('dns', 'dns', 'DNS');
  b.node('lb', 'lb', 'Load balancer', { healthCheckIntervalSec: 2 }, { in: r, col: 0 });
  b.node('suggest', 'service', 'Suggest API', svc(rps, 0.8, { vcpu: 8, timeoutMs: 150, retries: 0, circuitBreaker: true }, { writeShare: 0 }), { in: r, col: 1 });
  b.node('prefix', 'cache', 'Prefix cache', { memoryGB: rps >= 500_000 ? 128 : 48, clusterNodes: Math.max(2, Math.ceil(rps / 80_000)), replicas: rps >= 500_000 ? 3 : 1, eviction: 'lfu', ttlSec: 600 }, { in: r, col: 2 });
  b.node('index', 'search', 'Suggestion index', { shards: 2, replicas: Math.max(1, Math.min(5, Math.ceil((rps * 0.1) / 2000) - 1)), nodeSize: 'xlarge' }, { in: r, col: 3 });
  b.node('updates', 'queue', 'Query log', { partitions: 4, retentionHours: 24 }, { in: r, col: 2 });
  b.node('indexer', 'worker', 'Aggregators', wrk(rps * 0.005, 20, 16), { in: r, col: 3 });
  b.node('counts', 'nosql', 'Query counts', { partitions: Math.max(4, Math.ceil((rps * 0.005) / 900)), nodeSize: 'medium', replicationFactor: 3, consistency: 'one' }, { in: r, col: 4 });
  b.link('typists', 'dns').link('dns', 'lb').link('lb', 'suggest');
  b.link('suggest', 'prefix').link('suggest', 'index', 'sync', ['read']).link('suggest', 'updates', 'async');
  // Rankings are rebuilt offline from the counts and swapped into the index, so the live
  // index only serves reads.
  b.link('updates', 'indexer').link('indexer', 'counts');
  return b.done();
}

export const searchAutocomplete: ProblemInput = {
  slug: 'search-autocomplete',
  title: 'Search autocomplete',
  summary: 'Suggest completions on every keystroke, in under a frame or two of latency.',
  prompt:
    'Design typeahead suggestions for a large search box. Every keystroke sends a request with the current prefix and expects the top ten completions back fast enough to feel instant. Suggestions are ranked by popularity and refreshed from the query log, and it is fine if a trending query takes a few minutes to show up. A handful of short prefixes get most of the traffic.',
  functional: ['Top 10 completions for a prefix', 'Ranking by recent popularity', 'Filter blocked terms', 'New trending queries show up within 10 minutes'],
  slos: { p99Ms: 90, availability: 0.999, maxQueueLagSec: 120 },
  levels: LEVELS,
  regions: ['us-east'],
  scenarios: [steady(traffic), spike(2, traffic), celebrity(0.15, traffic)],
  hiddenScenarios: [azLoss('us-east', traffic), cacheFlush(traffic), slowStore('search', 80, traffic)],
  checks: [
    { id: 'cache', type: 'path_through', class: 'read', toKinds: ['search', 'sql', 'nosql'], throughAny: ['cache', 'cdn'], message: 'Every keystroke hits the search index. Popular prefixes repeat constantly; cache them.' },
    { id: 'sql', type: 'path_through', class: 'read', toKinds: ['sql'], throughAny: [], severity: 'warning', message: 'Prefix queries run against a relational database. A LIKE scan does not survive this load.' },
    { id: 'spof', type: 'no_spof', class: 'read', message: 'One node failing breaks the search box.' },
  ],
  tags: ['caching', 'search', 'async'],
  estimateTruth: { dau: 150_000_000, requestsPerUserPerDay: 40, writeShare: 0.005, objectKB: 1.5, peakFactor: 1.8, retentionYears: 1 },
  hints: [
    'How many distinct prefixes of length one to three exist? Could they all live in memory?',
    'A short timeout with no retries is a feature here: a late suggestion is worthless.',
    'Rebuild rankings offline and swap them in; don’t update the index on the read path.',
  ],
  referenceDesigns: Object.fromEntries(LEVELS.map((l) => [String(l.level), ref(l.baseRps)])),
};
