import type { ProblemInput } from '@syssim/schema';
import { DesignBuilder, levelsOf, svc, wrk } from '../build';
import { steady, writeBurst, celebrity, azLoss, primaryFailover, cacheFlush } from '../scenarios';

const LEVELS = levelsOf([
  [2_000, 6_000],
  [20_000, 30_000],
  [100_000, 120_000],
]);

// Reads are seat maps and event pages; writes are holds and purchases. Sales open with a burst.
const traffic = { keyspace: { keys: 5_000_000, zipf: 1.0, valueKB: 2, writeZipf: 0.3 }, geo: { 'us-east': 0.7, 'us-west': 0.3 }, mix: { read: 0.9, write: 0.1 } } as const;

function ref(rps: number) {
  const b = new DesignBuilder();
  const r = b.region('r1', 'us-east');
  const writes = rps * 0.1;
  b.node('fans', 'client', 'Fans', { rps, readRatio: 0.9 });
  b.node('dns', 'dns', 'DNS');
  b.node('lb', 'lb', 'Load balancer', { healthCheckIntervalSec: 2 }, { in: r, col: 0 });
  b.node('api', 'service', 'Booking API', svc(rps, 4, { vcpu: 8, timeoutMs: 800, retries: 1, circuitBreaker: true, idempotencyKeys: true, dbPoolSize: 40 }), { in: r, col: 1 });
  b.node('seatmap', 'cache', 'Seat map cache', { memoryGB: 32, clusterNodes: Math.max(2, Math.ceil(rps / 60_000)), replicas: 2, ttlSec: 5 }, { in: r, col: 2 });
  b.node('holds', 'queue', 'Purchase queue', { partitions: Math.max(4, Math.ceil((writes * 8) / 10_000)), retentionHours: 6 }, { in: r, col: 2 });
  b.node('booker', 'worker', 'Booking workers', wrk(writes * 2, 20, 16), { in: r, col: 3 });
  b.node('db', 'sql', 'Inventory DB', { instanceSize: 'xlarge', shards: Math.max(1, Math.ceil((writes * 2) / 2500)), shardKey: 'tenant_id', readReplicas: 2, replication: 'sync', readFromReplicas: false }, { in: r, col: 4 });
  b.link('fans', 'dns').link('dns', 'lb').link('lb', 'api');
  b.link('api', 'seatmap').link('api', 'db', 'sync', ['read']).link('api', 'holds', 'async');
  b.link('holds', 'booker').link('booker', 'db').link('booker', 'seatmap');
  return b.done();
}

export const ticketBooking: ProblemInput = {
  slug: 'ticket-booking',
  title: 'Ticket booking',
  summary: 'Sell a fixed number of seats to a crowd that all arrives the second sales open.',
  prompt:
    'Design ticketing for concerts and games. Each event has a fixed seat map. When a big sale opens, a crowd several times normal traffic tries to buy at once, mostly for the same few events. Two people must never get the same seat, and a confirmed purchase must survive any single failure. Fans will refresh and resubmit when things are slow.',
  functional: ['Browse events and see live seat availability', 'Hold seats for ten minutes while paying', 'Confirm a purchase exactly once', 'Release expired holds'],
  slos: { p99Ms: 450, availability: 0.999, maxDataLossRatio: 0, maxQueueLagSec: 420 },
  levels: LEVELS,
  regions: ['us-east'],
  scenarios: [steady(traffic), writeBurst(8, traffic), celebrity(0.5, traffic)],
  hiddenScenarios: [primaryFailover(traffic), azLoss('us-east', traffic), cacheFlush(traffic)],
  checks: [
    { id: 'idem', type: 'path_through', class: 'write', toKinds: ['sql', 'nosql'], throughAny: [], orServiceFlag: 'idempotencyKeys', message: 'A fan who double-clicks “buy” pays twice. Purchases need idempotency keys.' },
    { id: 'sync', type: 'config', kind: 'sql', field: 'replication', op: 'eq', value: 'sync', message: 'Async replication can lose a confirmed purchase on failover, and the seat gets sold again.' },
    { id: 'spof', type: 'no_spof', class: 'write', message: 'One node failing stops sales.' },
  ],
  tags: ['consistency', 'idempotency', 'backpressure', 'async'],
  estimateTruth: { dau: 2_000_000, requestsPerUserPerDay: 80, writeShare: 0.1, objectKB: 2, peakFactor: 8, retentionYears: 7 },
  hints: [
    'Which read must be strongly consistent, and which can be a few seconds old?',
    'A queue in front of purchases turns a stampede into a line. What do you show people while they wait?',
    'Holds expire. What happens to a seat if the server holding it dies?',
  ],
  referenceDesigns: Object.fromEntries(LEVELS.map((l) => [String(l.level), ref(l.baseRps)])),
};
