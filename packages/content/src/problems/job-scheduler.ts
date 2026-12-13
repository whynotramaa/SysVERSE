import type { ProblemInput } from '@syssim/schema';
import { DesignBuilder, levelsOf, svc, wrk } from '../build';
import { steady, writeBurst, azLoss, primaryFailover } from '../scenarios';

const LEVELS = levelsOf([
  [2_000, 6_000],
  [20_000, 40_000],
  [100_000, 160_000],
]);

// Writes schedule or complete jobs; reads poll job status. Top of the hour is a time spike, not
// a hot key: job ids hash evenly.
const traffic = { keyspace: { keys: 50_000_000, zipf: 0.8, valueKB: 1, writeZipf: 0.1 }, geo: { 'us-east': 1 }, mix: { read: 0.4, write: 0.6 } } as const;

function ref(rps: number) {
  const b = new DesignBuilder();
  const r = b.region('r1', 'us-east');
  const writes = rps * 0.6;
  b.node('teams', 'client', 'Internal teams', { rps, readRatio: 0.4 });
  b.node('lb', 'lb', 'Internal LB', { healthCheckIntervalSec: 2 }, { in: r, col: 0 });
  b.node('api', 'service', 'Scheduler API', svc(rps, 2, { vcpu: 8, timeoutMs: 400, retries: 1, circuitBreaker: true, idempotencyKeys: true, dbPoolSize: 40 }, { writeShare: 0.6 }), { in: r, col: 1 });
  b.node('status', 'cache', 'Job status cache', { memoryGB: 16, clusterNodes: Math.max(2, Math.ceil(rps / 80_000)), replicas: 1, ttlSec: 10 }, { in: r, col: 2 });
  b.node('jobs', 'sql', 'Jobs DB', { instanceSize: 'xlarge', shards: Math.max(1, Math.ceil(writes / 2500)), shardKey: 'hash_id', readReplicas: 2, replication: 'sync', readFromReplicas: false }, { in: r, col: 3 });
  b.node('due', 'queue', 'Due jobs', { partitions: Math.max(4, Math.ceil((writes * 4) / 10_000)), retentionHours: 24 }, { in: r, col: 2 });
  b.node('runners', 'worker', 'Runners', wrk(writes, 50, 32, { retries: 3 }, 15), { in: r, col: 4 });
  b.link('teams', 'lb').link('lb', 'api');
  b.link('api', 'status', 'sync', ['read']).link('api', 'jobs', 'sync', ['read']).link('api', 'due', 'async');
  b.link('due', 'runners').link('runners', 'jobs');
  return b.done();
}

export const jobScheduler: ProblemInput = {
  slug: 'job-scheduler',
  title: 'Distributed job scheduler',
  summary: 'Run millions of scheduled jobs on time, once, even while machines die.',
  prompt:
    'Design a shared job scheduler, like cron for a whole company. Teams register jobs that run once at a time or on a schedule, often at the top of the hour. A job must start within a few seconds of when it is due and should not run twice, even if a runner dies halfway or the database fails over. Teams poll for status and want a history of every run.',
  functional: ['Schedule one-off and recurring jobs', 'Start each job within five seconds of its due time', 'Avoid running the same occurrence twice', 'Retry failed runs with backoff', 'Keep a history of runs per job'],
  slos: { p99Ms: 200, availability: 0.9995, maxQueueLagSec: 5, maxDataLossRatio: 0 },
  levels: LEVELS,
  regions: ['us-east'],
  scenarios: [steady(traffic), writeBurst(5, { ...traffic, name: 'Top of the hour (5x)', description: 'Every hourly job comes due in the same second and writes jump 5x for ninety seconds.' })],
  hiddenScenarios: [primaryFailover(traffic), azLoss('us-east', traffic)],
  checks: [
    { id: 'durable', type: 'require_kind', kind: 'sql', message: 'Schedules live only in memory or a cache. A restart forgets every job.' },
    { id: 'idem', type: 'path_through', class: 'write', toKinds: ['sql', 'nosql', 'queue'], throughAny: [], orServiceFlag: 'idempotencyKeys', message: 'Clients retry schedule calls. Without idempotency keys a retried call creates a second job.' },
    { id: 'spof', type: 'no_spof', class: 'write', message: 'One node failing stops every job in the company.' },
    { id: 'az', type: 'multi_az', kinds: ['service', 'sql'], message: 'The scheduler or its database lives in one availability zone.' },
  ],
  tags: ['async', 'consistency', 'failover', 'idempotency'],
  estimateTruth: { dau: 20_000, requestsPerUserPerDay: 3000, writeShare: 0.6, objectKB: 1, peakFactor: 5, retentionYears: 1 },
  hints: [
    'Polling a table for due jobs works until a thousand runners poll it. What can hand out work instead?',
    'If a runner dies holding a job, how long until someone else picks it up, and how do you stop both finishing it?',
    'Everyone schedules at :00. What does that do to one second of your week?',
  ],
  referenceDesigns: Object.fromEntries(LEVELS.map((l) => [String(l.level), ref(l.baseRps)])),
};
