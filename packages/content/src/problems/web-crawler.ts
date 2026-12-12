import type { ProblemInput } from '@syssim/schema';
import { DesignBuilder, levelsOf, svc, wrk } from '../build';
import { steady, spike, dependency5xx, slowStore, azLoss } from '../scenarios';

const LEVELS = levelsOf(
  [
    [1_000, 12_000],
    [10_000, 80_000],
    [50_000, 350_000],
  ],
  'pages/s',
);

// The "client" is the scheduler emitting fetch tasks (writes) and dedup checks (reads).
const traffic = { keyspace: { keys: 2_000_000_000, zipf: 0.5, valueKB: 0.2, writeZipf: 0 }, geo: { 'us-east': 1 }, mix: { read: 0.5, write: 0.5 } } as const;

function ref(rps: number) {
  const b = new DesignBuilder();
  const r = b.region('r1', 'us-east');
  const fetches = rps * 0.5;
  b.node('scheduler', 'client', 'URL scheduler', { rps, readRatio: 0.5, region: 'us-east' });
  b.node('lb', 'lb', 'Internal LB', { healthCheckIntervalSec: 2 }, { in: r, col: 0 });
  b.node('frontier', 'service', 'Frontier API', svc(rps, 1, { vcpu: 8, timeoutMs: 300, retries: 1, circuitBreaker: true, idempotencyKeys: true }, { writeShare: 0.5 }), { in: r, col: 1 });
  b.node('seen', 'cache', 'Seen-URL filter', { memoryGB: 32, clusterNodes: Math.max(2, Math.ceil(rps / 80_000)), replicas: 1, eviction: 'lru', ttlSec: 604_800 }, { in: r, col: 2 });
  b.node('urls', 'nosql', 'URL store', { partitions: Math.max(8, Math.ceil(fetches / 800) + Math.ceil((rps * 0.5 * 0.5) / 5000)), nodeSize: 'large', replicationFactor: 3, consistency: 'one' }, { in: r, col: 3 });
  b.node('fetch_q', 'queue', 'Fetch queue', { partitions: Math.max(4, Math.ceil((fetches * 4) / 15_000)), retentionHours: 72 }, { in: r, col: 2 });
  b.node('fetchers', 'worker', 'Fetchers', wrk(fetches, 900, 64, { timeoutMs: 10_000, retries: 2 }), { in: r, col: 3 });
  b.node('web', 'external_api', 'The web', { rateLimitRps: fetches * 10, latencyMs: 600, failureRate: 0.05 }, { col: 4 });
  b.node('pages', 'object_storage', 'Page archive', {}, { in: r, col: 4 });
  b.link('scheduler', 'lb').link('lb', 'frontier');
  b.link('frontier', 'seen').link('frontier', 'urls', 'sync', ['read']).link('frontier', 'fetch_q', 'async');
  b.link('fetch_q', 'fetchers').link('fetchers', 'web').link('fetchers', 'pages').link('fetchers', 'urls');
  return b.done();
}

export const webCrawler: ProblemInput = {
  slug: 'web-crawler',
  title: 'Web crawler',
  summary: 'Fetch billions of pages politely, without fetching any of them twice.',
  prompt:
    'Design a crawler that keeps a few billion web pages fresh. A scheduler decides what to fetch next. Fetchers download pages, store the raw HTML, and extract links that go back into the frontier. The web is slow and unreliable: about one fetch in twenty fails, and some sites slow to a crawl. Each site must be crawled politely, at most a few requests a second per host.',
  functional: ['Prioritised frontier of URLs', 'Per-host politeness limits', 'Deduplicate URLs and near-duplicate content', 'Store raw pages for the indexer', 'Recrawl based on change rate'],
  slos: { p99Ms: 150, availability: 0.999, maxQueueLagSec: 600 },
  levels: LEVELS,
  regions: ['us-east'],
  scenarios: [steady(traffic), spike(2, traffic)],
  hiddenScenarios: [slowStore('external_api', 5000, traffic), dependency5xx(0.5, traffic), azLoss('us-east', traffic)],
  checks: [
    { id: 'async', type: 'forbid_edge', from: 'service', to: 'external_api', message: 'The frontier fetches pages inline. One slow site then blocks scheduling for everything.' },
    { id: 'blobs', type: 'require_kind', kind: 'object_storage', message: 'Raw pages are stored in a database. Billions of 100 KB blobs belong in object storage.' },
    { id: 'dedupe', type: 'require_kind', kind: 'cache', severity: 'warning', message: 'Every new URL triggers a database lookup to check whether it was seen. A Bloom filter or cache in memory saves most of them.' },
  ],
  tags: ['async', 'backpressure', 'sharding'],
  estimateTruth: { dau: 1, requestsPerUserPerDay: 2_000_000_000, writeShare: 0.5, objectKB: 100, peakFactor: 1, retentionYears: 1 },
  hints: [
    'Fetching is I/O-bound. How many concurrent fetches can one machine hold?',
    'Partition the frontier by host so politeness is a local decision.',
    'What happens to the queue if the web gets ten times slower for a minute?',
  ],
  referenceDesigns: Object.fromEntries(LEVELS.map((l) => [String(l.level), ref(l.baseRps)])),
};
