import type { ProblemInput } from '@syssim/schema';
import { DesignBuilder, levelsOf, svc, wrk } from '../build';
import { steady, writeBurst, azLoss, dependency5xx, slowStore } from '../scenarios';

const LEVELS = levelsOf([
  [5_000, 9_000],
  [50_000, 60_000],
  [250_000, 280_000],
]);

// Writes are "send" requests from product teams; reads are preference and status lookups.
const traffic = { keyspace: { keys: 300_000_000, zipf: 0.6, valueKB: 0.5, writeZipf: 0 }, geo: { 'us-east': 1 }, mix: { read: 0.3, write: 0.7 } } as const;

function ref(rps: number) {
  const b = new DesignBuilder();
  const r = b.region('r1', 'us-east');
  const sends = rps * 0.7;
  b.node('producers', 'client', 'Product services', { rps, readRatio: 0.3 });
  b.node('lb', 'lb', 'Internal LB', { healthCheckIntervalSec: 2 }, { in: r, col: 0 });
  b.node('notify', 'service', 'Notify API', svc(rps, 1.5, { vcpu: 8, timeoutMs: 200, retries: 1, circuitBreaker: true, idempotencyKeys: true }, { writeShare: 0.7 }), { in: r, col: 1 });
  b.node('prefs', 'cache', 'Preferences cache', { memoryGB: 64, clusterNodes: Math.max(2, Math.ceil(rps / 80_000)), replicas: 1, ttlSec: 600 }, { in: r, col: 2 });
  b.node('prefs_db', 'nosql', 'Preferences + status', { partitions: Math.max(8, Math.ceil((sends * 0.2) / 900) + 4), nodeSize: 'large', replicationFactor: 3, consistency: 'one' }, { in: r, col: 3 });
  b.node('outbox', 'queue', 'Outbox', { partitions: Math.max(4, Math.ceil((sends * 8) / 15_000)), retentionHours: 48 }, { in: r, col: 2 });
  b.node('senders', 'worker', 'Senders', wrk(sends, 90, 64, { retries: 4 }), { in: r, col: 3 });
  b.node('providers', 'external_api', 'APNs / FCM / SMS', { rateLimitRps: sends * 3, latencyMs: 90, failureRate: 0.004 }, { col: 4 });
  b.link('producers', 'lb').link('lb', 'notify');
  b.link('notify', 'prefs', 'sync', ['read']).link('notify', 'prefs_db', 'sync', ['read']).link('notify', 'outbox', 'async');
  b.link('outbox', 'senders').link('senders', 'providers').link('senders', 'prefs_db');
  return b.done();
}

export const notificationFanout: ProblemInput = {
  slug: 'notification-fanout',
  title: 'Notification service',
  summary: 'Accept notifications from every team and deliver them through rate-limited providers.',
  prompt:
    'Design a shared notification service. Other teams call it to send push, email or SMS to users. The API must accept requests fast and never lose one. Delivery goes through third-party providers that enforce rate limits and have bad hours. Marketing occasionally sends to everyone at once. Users can mute channels, and nobody should get the same notification twice.',
  functional: ['Accept a notification for a user and channel', 'Respect user preferences and quiet hours', 'Deliver through APNs, FCM, email and SMS', 'Track delivery status', 'Deduplicate retried sends'],
  slos: { p99Ms: 120, availability: 0.9995, maxQueueLagSec: 120, maxDataLossRatio: 0 },
  levels: LEVELS,
  regions: ['us-east'],
  scenarios: [steady(traffic), writeBurst(4, traffic)],
  hiddenScenarios: [dependency5xx(0.6, traffic), slowStore('external_api', 1500, traffic), azLoss('us-east', traffic)],
  checks: [
    { id: 'async', type: 'forbid_edge', from: 'service', to: 'external_api', message: 'The API waits on the provider, so a provider’s bad hour is your outage. Accept, enqueue, deliver later.' },
    { id: 'idem', type: 'path_through', class: 'write', toKinds: ['nosql', 'sql', 'queue'], throughAny: [], orServiceFlag: 'idempotencyKeys', message: 'Producers retry. Without idempotency keys users get duplicates.' },
    { id: 'spof', type: 'no_spof', class: 'write', message: 'One node failing stops notifications.' },
  ],
  tags: ['async', 'backpressure', 'idempotency', 'fanout'],
  estimateTruth: { dau: 100_000_000, requestsPerUserPerDay: 6, writeShare: 0.7, objectKB: 0.5, peakFactor: 4, retentionYears: 0.25 },
  hints: [
    'What does the caller need to know right away, and what can it learn later?',
    'Provider limits are the real throughput ceiling. What do you do with a backlog bigger than an hour of capacity?',
    'Retry with backoff to the provider, but bound it: a notification that arrives a day late is worse than none.',
  ],
  referenceDesigns: Object.fromEntries(LEVELS.map((l) => [String(l.level), ref(l.baseRps)])),
};
