import type { ProblemInput } from '@syssim/schema';
import { DesignBuilder, levelsOf, svc, wrk } from '../build';
import { steady, daily, spike, azLoss, cacheFlush, slowStore, dependency5xx } from '../scenarios';

const LEVELS = levelsOf([
  [10_000, 14_000],
  [100_000, 110_000],
  [400_000, 450_000],
]);

// Sends are writes, history loads are reads. Conversations are the keys; group chats are hot.
const traffic = { keyspace: { keys: 200_000_000, zipf: 0.7, valueKB: 1, writeZipf: 0.7 }, geo: { 'us-east': 0.6, 'eu-west': 0.4 }, mix: { read: 0.6, write: 0.4 } } as const;

function ref(rps: number) {
  const b = new DesignBuilder();
  const r = b.region('r1', 'us-east');
  const writes = rps * 0.4;
  b.node('users', 'client', 'Chat clients', { rps, readRatio: 0.6 });
  b.node('dns', 'dns', 'DNS');
  b.node('lb', 'lb', 'Load balancer', { healthCheckIntervalSec: 2, algorithm: 'least_conn' }, { in: r, col: 0 });
  b.node('chat', 'service', 'Chat service', svc(rps, 2, { vcpu: 8, timeoutMs: 400, retries: 1, circuitBreaker: true, idempotencyKeys: true }, { writeShare: 0.4 }), { in: r, col: 1 });
  b.node('recent', 'cache', 'Recent messages', { memoryGB: rps >= 200_000 ? 256 : 64, clusterNodes: Math.max(3, Math.ceil(rps / 50_000)), replicas: 1, ttlSec: 900 }, { in: r, col: 2 });
  b.node('msgs', 'nosql', 'Messages', { partitions: Math.max(12, Math.ceil(writes / 900) + Math.ceil((rps * 0.6 * 0.4) / 5000)), nodeSize: 'large', replicationFactor: 3, consistency: 'quorum', partitionKey: 'hash_id' }, { in: r, col: 3 });
  b.node('deliver_q', 'queue', 'Delivery queue', { partitions: Math.max(4, Math.ceil(writes / 10_000)), retentionHours: 72 }, { in: r, col: 2 });
  b.node('push', 'worker', 'Push workers', wrk(writes, 25, 32, {}, 80), { in: r, col: 3 });
  b.node('apns', 'external_api', 'Push providers', { rateLimitRps: writes * 3, latencyMs: 80, failureRate: 0.002 }, { col: 4 });
  b.link('users', 'dns').link('dns', 'lb').link('lb', 'chat');
  b.link('chat', 'recent').link('chat', 'msgs').link('chat', 'deliver_q', 'async');
  b.link('deliver_q', 'push').link('push', 'apns');
  return b.done();
}

export const chat: ProblemInput = {
  slug: 'chat',
  title: 'Chat messaging',
  summary: 'One-to-one and group messages with delivery receipts and offline push.',
  prompt:
    'Design the backend for a chat app with one-to-one and group conversations. Messages must never be lost once the sender sees a tick, must arrive in order within a conversation, and should reach online users in well under a second. Offline users get a push notification through a third-party provider that sometimes errors. Users are in the US and Europe.',
  functional: ['Send a message to a person or a group (up to 500 members)', 'Load conversation history, newest first', 'Delivered and read receipts', 'Push notification for offline recipients', 'Ordering within a conversation'],
  slos: { p99Ms: 220, availability: 0.999, maxDataLossRatio: 0, maxQueueLagSec: 90 },
  levels: LEVELS,
  regions: ['us-east', 'eu-west'],
  scenarios: [steady(traffic), daily(traffic), spike(2, traffic)],
  hiddenScenarios: [azLoss('us-east', traffic), dependency5xx(0.5, traffic), slowStore('nosql', 120, traffic), cacheFlush(traffic)],
  checks: [
    { id: 'durable', type: 'path_through', class: 'write', toKinds: ['sql', 'nosql'], throughAny: [], orServiceFlag: 'idempotencyKeys', message: 'Clients resend on a flaky network. Without idempotency keys a retried send shows up twice.' },
    { id: 'push_async', type: 'forbid_edge', from: 'service', to: 'external_api', message: 'The send path calls the push provider directly, so its outages become your outages. Put a queue in between.' },
    { id: 'spof', type: 'no_spof', class: 'write', message: 'One node failing stops message sends.' },
    { id: 'az', type: 'multi_az', kinds: ['service', 'nosql'], message: 'Messages live in one availability zone.' },
  ],
  tags: ['async', 'replication', 'idempotency', 'consistency'],
  estimateTruth: { dau: 300_000_000, requestsPerUserPerDay: 60, writeShare: 0.4, objectKB: 1, peakFactor: 1.8, retentionYears: 5 },
  hints: [
    'What does the sender’s tick promise, and which write has to finish before you show it?',
    'Ordering per conversation is cheap if one partition owns a conversation. What breaks with huge groups?',
    'The push provider will fail. Where do those messages wait?',
  ],
  referenceDesigns: Object.fromEntries(LEVELS.map((l) => [String(l.level), ref(l.baseRps)])),
};
