import type { ProblemInput } from '@syssim/schema';
import { DesignBuilder, levelsOf, svc, wrk } from '../build';
import { steady, writeBurst, azLoss, slowStore } from '../scenarios';

const LEVELS = levelsOf([
  [20_000, 12_000],
  [200_000, 90_000],
  [1_000_000, 400_000],
]);

// Agents push batches of points; dashboards read recent aggregates. Almost everything is a write,
// spread evenly across millions of series.
const traffic = { keyspace: { keys: 50_000_000, zipf: 0.4, valueKB: 2, writeZipf: 0 }, geo: { 'us-east': 1 }, mix: { read: 0.05, write: 0.95 } } as const;

function ref(rps: number) {
  const b = new DesignBuilder();
  const r = b.region('r1', 'us-east');
  const writes = rps * 0.95;
  b.node('agents', 'client', 'Agents + dashboards', { rps, readRatio: 0.05 });
  b.node('dns', 'dns', 'DNS');
  b.node('lb', 'lb', 'Load balancer', { healthCheckIntervalSec: 2 }, { in: r, col: 0 });
  b.node('ingest', 'service', 'Ingest API', svc(rps, 0.6, { vcpu: 8, timeoutMs: 200, retries: 1, circuitBreaker: true }, { writeShare: 0.95 }), { in: r, col: 1 });
  b.node('stream', 'queue', 'Points stream', { partitions: Math.max(8, Math.ceil((writes * 2) / 10_000)), retentionHours: 24 }, { in: r, col: 2 });
  b.node('rollup', 'worker', 'Rollup writers', wrk(writes, 2, 128, {}, 20), { in: r, col: 3 });
  b.node('tsdb', 'nosql', 'Time series store', { partitions: Math.max(8, Math.ceil(writes / 900) + 4), nodeSize: 'large', replicationFactor: 3, consistency: 'one' }, { in: r, col: 4 });
  b.node('hot', 'cache', 'Recent aggregates', { memoryGB: 32, clusterNodes: Math.max(2, Math.ceil(rps / 200_000)), replicas: 1, ttlSec: 30 }, { in: r, col: 2 });
  b.link('agents', 'dns').link('dns', 'lb').link('lb', 'ingest');
  b.link('ingest', 'stream', 'async').link('ingest', 'hot', 'sync', ['read']).link('ingest', 'tsdb', 'sync', ['read']);
  b.link('stream', 'rollup').link('rollup', 'tsdb');
  return b.done();
}

export const metricsIngestion: ProblemInput = {
  slug: 'metrics-ingestion',
  title: 'Metrics ingestion',
  summary: 'Take in a firehose of points from every server and keep dashboards a few seconds behind.',
  prompt:
    'Design the ingestion path for an internal metrics system. Agents on every host send a batch of points every ten seconds. Dashboards and alerts read the last few minutes of a series. Writes outnumber reads twenty to one, and a deploy or an incident makes every agent send at once. A point that is late is annoying; a point that is lost can hide an outage.',
  functional: ['Accept batches of points (series, timestamp, value)', 'Keep raw points for 24 hours and 1-minute rollups for a year', 'Serve the last 15 minutes of any series for dashboards', 'Alerts see a point within 30 seconds of it being sent'],
  slos: { p99Ms: 150, availability: 0.999, maxQueueLagSec: 30, maxDataLossRatio: 0.0001 },
  levels: LEVELS,
  regions: ['us-east'],
  scenarios: [steady(traffic), writeBurst(3, traffic)],
  hiddenScenarios: [slowStore('nosql', 150, traffic), azLoss('us-east', traffic)],
  checks: [
    { id: 'buffer', type: 'require_kind', kind: 'queue', message: 'Agents write straight into the database, so a slow store pushes back on every host. Put a durable buffer in between.' },
    { id: 'spof', type: 'no_spof', class: 'write', message: 'One node failing drops points from the whole fleet.' },
    { id: 'az', type: 'multi_az', kinds: ['service', 'nosql'], message: 'Ingest or storage lives in one availability zone.' },
  ],
  tags: ['async', 'backpressure', 'sharding'],
  estimateTruth: { dau: 200_000, requestsPerUserPerDay: 8640, writeShare: 0.95, objectKB: 2, peakFactor: 2, retentionYears: 1 },
  hints: [
    'What should the agent hear back: that the point is stored, or that it is safe?',
    'A write burst is a backlog problem before it is a capacity problem. Where does the backlog live?',
    'Dashboards ask for the same recent series over and over. Does that read need the database at all?',
  ],
  referenceDesigns: Object.fromEntries(LEVELS.map((l) => [String(l.level), ref(l.baseRps)])),
};
