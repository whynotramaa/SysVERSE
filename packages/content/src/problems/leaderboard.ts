import type { ProblemInput } from '@syssim/schema';
import { DesignBuilder, levelsOf, svc, wrk } from '../build';
import { steady, writeBurst, celebrity, azLoss, cacheFlush, slowStore } from '../scenarios';

const LEVELS = levelsOf([
  [10_000, 8_000],
  [100_000, 50_000],
  [1_000_000, 420_000],
]);

// Writes are score submissions; reads are "top 100" and "my rank". The global board is one hot key.
const traffic = { keyspace: { keys: 10_000_000, zipf: 1.1, valueKB: 0.5, writeZipf: 0.3 }, geo: { 'us-east': 0.5, 'us-west': 0.5 }, mix: { read: 0.7, write: 0.3 } } as const;

function ref(rps: number) {
  const b = new DesignBuilder();
  const r = b.region('r1', 'us-east');
  const writes = rps * 0.3;
  b.node('players', 'client', 'Game clients', { rps, readRatio: 0.7 });
  b.node('dns', 'dns', 'DNS');
  b.node('lb', 'lb', 'Load balancer', { healthCheckIntervalSec: 2 }, { in: r, col: 0 });
  b.node('board', 'service', 'Leaderboard API', svc(rps, 1, { vcpu: 8, timeoutMs: 150, retries: 1, circuitBreaker: true }, { writeShare: 0.3 }), { in: r, col: 1 });
  b.node('zset', 'cache', 'Sorted sets', { memoryGB: 64, clusterNodes: Math.max(3, Math.ceil(rps / 40_000)), replicas: rps >= 500_000 ? 4 : 2, eviction: 'lfu', ttlSec: 604_800 }, { in: r, col: 2 });
  b.node('scores_q', 'queue', 'Score log', { partitions: Math.max(4, Math.ceil((writes * 3) / 15_000)), retentionHours: 72 }, { in: r, col: 2 });
  b.node('persist', 'worker', 'Persisters', wrk(writes, 10, 32), { in: r, col: 3 });
  b.node('scores', 'nosql', 'Score history', { partitions: Math.max(8, Math.ceil(writes / 900) + 2), nodeSize: 'large', replicationFactor: 3, consistency: 'one' }, { in: r, col: 4 });
  b.link('players', 'dns').link('dns', 'lb').link('lb', 'board');
  b.link('board', 'zset').link('board', 'scores', 'sync', ['read']).link('board', 'scores_q', 'async');
  b.link('scores_q', 'persist').link('persist', 'scores');
  return b.done();
}

export const leaderboard: ProblemInput = {
  slug: 'leaderboard',
  title: 'Real-time leaderboard',
  summary: 'Rank millions of players live while a tournament hammers one board.',
  prompt:
    'Design leaderboards for an online game: a global board, weekly boards and friends boards. Players submit scores after each match and expect to see their new rank right away. During a tournament the top-100 of a single board is the most requested thing in the system. Scores must be kept for history, but a rank can be a second stale.',
  functional: ['Submit a score', 'Top N of a board', 'A player’s rank and the players around them', 'Weekly reset', 'Friends board'],
  slos: { p99Ms: 120, availability: 0.999, maxQueueLagSec: 60 },
  levels: LEVELS,
  regions: ['us-east'],
  scenarios: [steady(traffic), writeBurst(3, traffic), celebrity(0.35, traffic)],
  hiddenScenarios: [azLoss('us-east', traffic), cacheFlush(traffic), slowStore('nosql', 150, traffic)],
  checks: [
    { id: 'zset', type: 'require_kind', kind: 'cache', message: 'Ranks are computed with ORDER BY on every read. Keep boards in an in-memory sorted structure.' },
    { id: 'hot', type: 'config', kind: 'cache', field: 'replicas', op: 'gte', value: 1, message: 'The tournament board is one key on one cache node. Read replicas spread it.' },
    { id: 'spof', type: 'no_spof', class: 'read', message: 'One node failing takes boards down.' },
  ],
  tags: ['caching', 'sharding', 'async'],
  estimateTruth: { dau: 30_000_000, requestsPerUserPerDay: 30, writeShare: 0.3, objectKB: 0.5, peakFactor: 3, retentionYears: 2 },
  hints: [
    'A sorted set gives rank in O(log n). How many entries fit in one node’s memory?',
    'The top 100 changes less often than it is read. Could you serve a copy that is a second old?',
    'If the in-memory board is lost, where do you rebuild it from?',
  ],
  referenceDesigns: Object.fromEntries(LEVELS.map((l) => [String(l.level), ref(l.baseRps)])),
};
