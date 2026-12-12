import type { ProblemInput } from '@syssim/schema';
import { DesignBuilder, levelsOf, svc, wrk } from '../build';
import { steady, daily, celebrity, azLoss, cacheFlush, slowStore } from '../scenarios';

const LEVELS = levelsOf([
  [10_000, 12_000],
  [100_000, 90_000],
  [500_000, 450_000],
]);

const traffic = { keyspace: { keys: 50_000_000, zipf: 0.95, valueKB: 4, writeZipf: 0.3 }, geo: { 'us-east': 0.7, 'us-west': 0.3 }, mix: { read: 0.9, write: 0.1 } } as const;

function ref(rps: number) {
  const b = new DesignBuilder();
  const r = b.region('r1', 'us-east');
  const writes = rps * 0.1;
  b.node('users', 'client', 'App users', { rps, readRatio: 0.9 });
  b.node('dns', 'dns', 'DNS');
  b.node('lb', 'lb', 'Load balancer', { healthCheckIntervalSec: 2 }, { in: r, col: 0 });
  b.node('feed', 'service', 'Feed API', svc(rps, 3, { vcpu: 8, timeoutMs: 400, retries: 1, circuitBreaker: true }), { in: r, col: 1 });
  b.node('tl', 'cache', 'Timeline cache', { memoryGB: rps >= 300_000 ? 512 : rps >= 50_000 ? 256 : 64, clusterNodes: Math.max(3, Math.ceil(rps / 60_000)), replicas: 1, eviction: 'lru', ttlSec: 3600 }, { in: r, col: 2 });
  b.node('posts', 'nosql', 'Posts + timelines', { partitions: Math.max(8, Math.ceil(writes / 1500) + Math.ceil((rps * 0.9 * 0.2) / 5000)), nodeSize: 'large', replicationFactor: 3, consistency: 'one' }, { in: r, col: 3 });
  b.node('fanout_q', 'queue', 'Fan-out queue', { partitions: Math.max(4, Math.ceil(writes / 10_000)), retentionHours: 24 }, { in: r, col: 2 });
  b.node('fanout', 'worker', 'Fan-out workers', wrk(writes, 30, 16), { in: r, col: 3 });
  b.link('users', 'dns').link('dns', 'lb').link('lb', 'feed');
  b.link('feed', 'tl', 'sync', ['read']).link('feed', 'posts', 'sync', ['read']).link('feed', 'fanout_q', 'async');
  b.link('fanout_q', 'fanout').link('fanout', 'posts').link('fanout', 'tl');
  return b.done();
}

export const newsFeed: ProblemInput = {
  slug: 'news-feed',
  title: 'News feed',
  summary: 'Build home timelines for a social app where some accounts have millions of followers.',
  prompt:
    'Design the home feed for a social app. Users post short updates, follow other users, and open the app to see a timeline of recent posts from the people they follow. Opening the feed must feel instant. Some accounts have millions of followers, so pushing every post to every follower’s timeline costs a lot for them. A post can take a few seconds to show up in feeds.',
  functional: ['Publish a post', 'Read a home timeline, newest first, paginated', 'Follow and unfollow', 'A new post appears in followers’ feeds within 30 seconds'],
  slos: { p99Ms: 250, availability: 0.999, maxQueueLagSec: 30 },
  levels: LEVELS,
  regions: ['us-east'],
  scenarios: [steady(traffic), daily(traffic), celebrity(0.2, traffic)],
  hiddenScenarios: [azLoss('us-east', traffic), cacheFlush(traffic), slowStore('nosql', 150, traffic)],
  checks: [
    { id: 'async', type: 'require_kind', kind: 'queue', message: 'Fan-out runs inside the post request, so a post by a big account blocks until millions of timelines are written.' },
    { id: 'cache', type: 'path_through', class: 'read', toKinds: ['sql', 'nosql'], throughAny: ['cache'], severity: 'warning', message: 'Timeline reads go straight to the database.' },
    { id: 'spof', type: 'no_spof', class: 'read', message: 'One node failing takes the feed down.' },
  ],
  tags: ['fanout', 'caching', 'async', 'backpressure'],
  estimateTruth: { dau: 200_000_000, requestsPerUserPerDay: 4, writeShare: 0.1, objectKB: 4, peakFactor: 2, retentionYears: 3 },
  hints: [
    'Fan-out on write makes reads cheap. What does it cost when the author has ten million followers?',
    'A hybrid: push for most accounts, pull for the few huge ones at read time.',
    'How stale can a feed be before anyone notices?',
  ],
  referenceDesigns: Object.fromEntries(LEVELS.map((l) => [String(l.level), ref(l.baseRps)])),
  free: true,
};
