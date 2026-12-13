import type { ProblemInput } from '@syssim/schema';
import { DesignBuilder, levelsOf, svc, wrk } from '../build';
import { steady, spike, celebrity, azLoss, cacheFlush } from '../scenarios';

const LEVELS = levelsOf([
  [20_000, 10_000],
  [250_000, 60_000],
  [1_000_000, 200_000],
]);

// Fans poll the score for a handful of live games; a final or a goal sends everyone to one key.
const traffic = { keyspace: { keys: 20_000, zipf: 1.1, valueKB: 2, writeZipf: 0.8 }, geo: { 'us-east': 0.5, 'us-west': 0.2, 'eu-west': 0.3 }, mix: { read: 0.999, write: 0.001 } } as const;

function ref(rps: number) {
  const b = new DesignBuilder();
  const r = b.region('r1', 'us-east');
  const writes = rps * 0.001;
  b.node('fans', 'client', 'Fans', { rps, readRatio: 0.999 });
  b.node('cdn', 'cdn', 'Edge cache', { cacheStatic: true, cacheApiReads: true, ttlSec: 2 });
  b.node('dns', 'dns', 'DNS');
  b.node('lb', 'lb', 'Load balancer', { healthCheckIntervalSec: 2 }, { in: r, col: 0 });
  b.node('api', 'service', 'Scores API', svc(rps * 0.1, 0.8, { vcpu: 8, timeoutMs: 150, retries: 0, circuitBreaker: true }, { writeShare: 0.01 }), { in: r, col: 1 });
  b.node('scores', 'cache', 'Live scores', { memoryGB: 8, clusterNodes: Math.max(2, Math.ceil(rps / 150_000)), replicas: rps >= 1_000_000 ? 5 : 3, ttlSec: 5 }, { in: r, col: 2 });
  b.node('feed', 'queue', 'Score updates', { partitions: 4, retentionHours: 24 }, { in: r, col: 2 });
  b.node('apply', 'worker', 'Update appliers', wrk(writes * 5, 5, 16, {}, 10), { in: r, col: 3 });
  b.node('games', 'sql', 'Games + events', { instanceSize: 'xlarge', readReplicas: 1, shards: Math.max(1, Math.ceil((writes * 5) / 2500)), shardKey: 'hash_id' }, { in: r, col: 3 });
  b.link('fans', 'cdn').link('fans', 'dns').link('cdn', 'lb', 'origin').link('dns', 'lb').link('lb', 'api');
  b.link('api', 'scores', 'sync', ['read']).link('api', 'feed', 'async');
  b.link('feed', 'apply').link('apply', 'games').link('apply', 'scores');
  return b.done();
}

export const liveScores: ProblemInput = {
  slug: 'live-scores',
  title: 'Live sports scores',
  summary: 'Push the score of the final to a hundred million phones within two seconds of the goal.',
  prompt:
    'Design the live scores service for a sports app. Data providers send play-by-play events; fans see the score and a short timeline for every live game. Most of the day is quiet. Then a final kicks off and almost everyone is asking about the same game, and a goal makes them all refresh at once. A score a second or two old is fine; a wrong score is not.',
  functional: ['Ingest play-by-play events from data providers', 'Show the current score and recent events per game', 'Scores visible to fans within two seconds', 'Hold up when one game takes most of the traffic'],
  slos: { p99Ms: 150, availability: 0.9995, maxStaleReadRatio: 0.5 },
  levels: LEVELS,
  regions: ['us-east'],
  scenarios: [steady(traffic), spike(3, { ...traffic, name: 'Goal (3x in 10s)', description: 'A goal in the final: traffic jumps 3x in ten seconds and holds for a minute.' }), celebrity(0.4, traffic)],
  hiddenScenarios: [cacheFlush(traffic), azLoss('us-east', traffic)],
  checks: [
    { id: 'edge', type: 'require_kind', kind: 'cdn', message: 'Every fan’s poll reaches your servers. A two-second edge cache turns a million identical requests into one.' },
    { id: 'reads', type: 'path_through', class: 'read', toKinds: ['sql', 'nosql'], throughAny: ['cache', 'cdn'], message: 'Score reads reach the database. One hot game would melt it.' },
    { id: 'spof', type: 'no_spof', class: 'read', message: 'One node failing blanks the score during the final.' },
  ],
  tags: ['caching', 'cdn', 'fanout', 'replication'],
  estimateTruth: { dau: 100_000_000, requestsPerUserPerDay: 40, writeShare: 0.001, objectKB: 2, peakFactor: 20, retentionYears: 5 },
  hints: [
    'If a score can be two seconds old, how many identical requests can one response answer?',
    'One game is one key. What happens to the single cache node that owns it?',
    'Polling versus pushing: which one survives a hundred million phones better, and what does each cost?',
  ],
  referenceDesigns: Object.fromEntries(LEVELS.map((l) => [String(l.level), ref(l.baseRps)])),
};
