import type { ProblemInput } from '@syssim/schema';
import { DesignBuilder, levelsOf, svc, wrk } from '../build';
import { steady, spike, azLoss, primaryFailover, dependency5xx, slowStore } from '../scenarios';

const LEVELS = levelsOf([
  [1_000, 8_000],
  [10_000, 30_000],
  [50_000, 120_000],
]);

// Writes are payment intents and ledger postings; reads are balance and status checks.
const traffic = { keyspace: { keys: 50_000_000, zipf: 0.8, valueKB: 1, writeZipf: 0.6 }, geo: { 'us-east': 0.8, 'us-west': 0.2 }, mix: { read: 0.6, write: 0.4 } } as const;

function ref(rps: number) {
  const b = new DesignBuilder();
  const r = b.region('r1', 'us-east');
  const writes = rps * 0.4;
  b.node('merchants', 'client', 'Merchants + apps', { rps, readRatio: 0.6 });
  b.node('dns', 'dns', 'DNS');
  b.node('gw', 'gateway', 'API gateway', { auth: true }, { col: 1 });
  b.node('lb', 'lb', 'Load balancer', { healthCheckIntervalSec: 2 }, { in: r, col: 0 });
  b.node('pay', 'service', 'Payments API', svc(rps, 5, { vcpu: 8, timeoutMs: 3000, retries: 2, backoff: 'exponential', circuitBreaker: true, idempotencyKeys: true, dbPoolSize: 60 }, { writeShare: 0.4 }), { in: r, col: 1 });
  b.node('ledger', 'sql', 'Ledger', { instanceSize: 'xlarge', shards: Math.max(1, Math.ceil(writes / 2000)), shardKey: 'user_id', readReplicas: 2, replication: 'sync', readFromReplicas: true }, { in: r, col: 2 });
  b.node('psp_q', 'queue', 'Settlement queue', { partitions: Math.max(4, Math.ceil(writes / 10_000)), retentionHours: 168 }, { in: r, col: 2 });
  b.node('settle', 'worker', 'Settlement workers', wrk(writes, 300, 32, { retries: 4 }), { in: r, col: 3 });
  b.node('psp', 'external_api', 'Card processor', { rateLimitRps: writes * 4, latencyMs: 250, failureRate: 0.003 }, { col: 4 });
  b.link('merchants', 'dns').link('dns', 'gw').link('gw', 'lb').link('lb', 'pay');
  b.link('pay', 'ledger').link('pay', 'psp_q', 'async');
  b.link('psp_q', 'settle').link('settle', 'psp').link('settle', 'ledger');
  return b.done();
}

export const paymentsLedger: ProblemInput = {
  slug: 'payments-ledger',
  title: 'Payments ledger',
  summary: 'Move money exactly once through a flaky card processor, with books that always balance.',
  prompt:
    'Design the payments backend for a marketplace. A buyer’s payment creates ledger entries (debit buyer, credit seller, credit fees) that must always balance, then gets authorised and captured with an external card processor that is slow and sometimes fails. Clients retry on timeouts. No payment may be applied twice, and no confirmed entry may ever be lost.',
  functional: ['Create a payment with an idempotency key', 'Double-entry postings that always sum to zero', 'Authorise and capture with an external processor', 'Balance and payment status reads', 'Daily reconciliation against processor reports'],
  slos: { p99Ms: 600, availability: 0.9995, maxDataLossRatio: 0, maxQueueLagSec: 120 },
  levels: LEVELS,
  regions: ['us-east'],
  scenarios: [steady(traffic), spike(2, traffic)],
  hiddenScenarios: [dependency5xx(0.4, traffic), primaryFailover(traffic), azLoss('us-east', traffic), slowStore('external_api', 2000, traffic)],
  checks: [
    { id: 'idem', type: 'path_through', class: 'write', toKinds: ['sql', 'nosql', 'external_api'], throughAny: [], orServiceFlag: 'idempotencyKeys', message: 'Retried requests can charge a card twice. Every write path needs idempotency keys.' },
    { id: 'sync', type: 'config', kind: 'sql', field: 'replication', op: 'eq', value: 'sync', message: 'Async replication can lose committed ledger entries on failover.' },
    { id: 'psp', type: 'forbid_edge', from: 'service', to: 'external_api', message: 'The request path waits on the card processor. Its bad minutes become your outage; settle through a queue.' },
    { id: 'spof', type: 'no_spof', class: 'write', message: 'One node failing stops payments.' },
  ],
  tags: ['idempotency', 'consistency', 'async', 'failover'],
  estimateTruth: { dau: 3_000_000, requestsPerUserPerDay: 12, writeShare: 0.4, objectKB: 1, peakFactor: 3, retentionYears: 10 },
  hints: [
    'What do you store before you call the processor, so a crash in between can be recovered?',
    'An idempotency key needs its own unique index, and the answer to a retry is the stored first response.',
    'Sync replication costs write latency. Where does that matter, and where doesn’t it?',
  ],
  referenceDesigns: Object.fromEntries(LEVELS.map((l) => [String(l.level), ref(l.baseRps)])),
};
