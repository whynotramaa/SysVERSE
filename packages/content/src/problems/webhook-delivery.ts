import type { ProblemInput } from '@syssim/schema';
import { DesignBuilder, levelsOf, svc, wrk } from '../build';
import { steady, writeBurst, azLoss, dependency5xx, slowStore } from '../scenarios';

const LEVELS = levelsOf([
  [5_000, 8_000],
  [40_000, 50_000],
  [200_000, 220_000],
]);

// Internal events come in as writes; reads are customers checking delivery logs.
const traffic = { keyspace: { keys: 100_000_000, zipf: 0.7, valueKB: 4, writeZipf: 0.2 }, geo: { 'us-east': 1 }, mix: { read: 0.15, write: 0.85 } } as const;

function ref(rps: number) {
  const b = new DesignBuilder();
  const r = b.region('r1', 'us-east');
  const events = rps * 0.85;
  b.node('emitters', 'client', 'Product events + log readers', { rps, readRatio: 0.15 });
  b.node('lb', 'lb', 'Internal LB', { healthCheckIntervalSec: 2 }, { in: r, col: 0 });
  b.node('events', 'service', 'Events API', svc(rps, 1.2, { vcpu: 8, timeoutMs: 200, retries: 1, circuitBreaker: true, idempotencyKeys: true }, { writeShare: 0.85 }), { in: r, col: 1 });
  b.node('log', 'nosql', 'Delivery log', { partitions: Math.max(8, Math.ceil((events * 2) / 900) + 4), nodeSize: 'large', replicationFactor: 3, consistency: 'one' }, { in: r, col: 3 });
  b.node('outbox', 'queue', 'Delivery queue', { partitions: Math.max(4, Math.ceil((events * 6) / 15_000)), retentionHours: 72 }, { in: r, col: 2 });
  b.node('deliver', 'worker', 'Deliverers', wrk(events, 250, 128, { retries: 5, timeoutMs: 5000 }), { in: r, col: 3 });
  b.node('endpoints', 'external_api', 'Customer endpoints', { rateLimitRps: events * 4, latencyMs: 250, failureRate: 0.02 }, { col: 4 });
  b.link('emitters', 'lb').link('lb', 'events');
  b.link('events', 'log').link('events', 'outbox', 'async');
  b.link('outbox', 'deliver').link('deliver', 'endpoints').link('deliver', 'log');
  return b.done();
}

export const webhookDelivery: ProblemInput = {
  slug: 'webhook-delivery',
  title: 'Webhook delivery',
  summary: 'Deliver every event to thousands of customer endpoints, some of them slow or down.',
  prompt:
    'Design the webhook system for a developer platform. When something happens in a customer’s account, POST it to the URL they registered. Customer endpoints are the weakest part: some answer in 50 ms, some take ten seconds, some are down for a day. One bad endpoint must not delay anyone else’s events. Customers can read a log of every attempt.',
  functional: ['Deliver each event at least once, signed', 'Retry with backoff for up to three days', 'Isolate slow or failing endpoints', 'Expose a delivery log with every attempt and response', 'Let customers replay a failed event'],
  slos: { p99Ms: 150, availability: 0.9995, maxQueueLagSec: 300, maxDataLossRatio: 0 },
  levels: LEVELS,
  regions: ['us-east'],
  scenarios: [steady(traffic), writeBurst(3, traffic)],
  hiddenScenarios: [dependency5xx(0.5, traffic), slowStore('external_api', 4000, traffic), azLoss('us-east', traffic)],
  checks: [
    { id: 'async', type: 'forbid_edge', from: 'service', to: 'external_api', message: 'The events API calls customer endpoints inline, so one slow customer slows every product that emits events.' },
    { id: 'queue', type: 'require_kind', kind: 'queue', message: 'Retries for three days need somewhere durable to wait.' },
    { id: 'idem', type: 'path_through', class: 'write', toKinds: ['nosql', 'sql', 'queue'], throughAny: [], orServiceFlag: 'idempotencyKeys', message: 'Emitters retry. Without idempotency keys customers get the same event twice with different IDs.' },
    { id: 'spof', type: 'no_spof', class: 'write', message: 'One node failing stops all deliveries.' },
  ],
  tags: ['async', 'idempotency', 'backpressure'],
  estimateTruth: { dau: 2_000_000, requestsPerUserPerDay: 400, writeShare: 0.85, objectKB: 4, peakFactor: 3, retentionYears: 0.1 },
  hints: [
    'A worker waiting ten seconds on one endpoint is a worker not delivering anyone else’s event. How many can wait at once?',
    'Retrying a down endpoint every second is a denial of service you run against your own customer.',
    'At-least-once means duplicates. What do you give the receiver so it can drop them?',
  ],
  referenceDesigns: Object.fromEntries(LEVELS.map((l) => [String(l.level), ref(l.baseRps)])),
};
