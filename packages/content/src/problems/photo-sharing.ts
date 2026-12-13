import type { ProblemInput } from '@syssim/schema';
import { DesignBuilder, levelsOf, svc, wrk } from '../build';
import { steady, spike, daily, azLoss, cacheFlush } from '../scenarios';

const LEVELS = levelsOf([
  [10_000, 12_000],
  [100_000, 80_000],
  [600_000, 400_000],
]);

// Mostly image bytes (static) plus feed and metadata reads; uploads are rare but heavy.
const traffic = { keyspace: { keys: 2_000_000_000, zipf: 1.05, valueKB: 120, writeZipf: 0 }, geo: { 'us-east': 0.5, 'us-west': 0.3, 'eu-west': 0.2 }, mix: { read: 0.295, write: 0.005, static: 0.7 } } as const;

function ref(rps: number) {
  const b = new DesignBuilder();
  const r = b.region('r1', 'us-east');
  const uploads = rps * 0.005;
  b.node('users', 'client', 'App users', { rps, readRatio: 0.995, staticRatio: 0.7 });
  b.node('cdn', 'cdn', 'Image CDN', { cacheStatic: true, ttlSec: 604_800 });
  b.node('dns', 'dns', 'DNS');
  b.node('lb', 'lb', 'Load balancer', { healthCheckIntervalSec: 2 }, { in: r, col: 0 });
  b.node('api', 'service', 'Photo API', svc(rps * 0.3, 2.5, { vcpu: 8, timeoutMs: 1000, retries: 1, circuitBreaker: true, idempotencyKeys: true }, { writeShare: 0.02 }), { in: r, col: 1 });
  b.node('meta_cache', 'cache', 'Metadata cache', { memoryGB: 64, clusterNodes: Math.max(2, Math.ceil(rps / 150_000)), replicas: rps >= 300_000 ? 3 : 1, ttlSec: 3600 }, { in: r, col: 2 });
  b.node('meta', 'nosql', 'Photo metadata', { partitions: Math.max(8, Math.ceil((rps * 0.06) / 900) + 4), nodeSize: rps >= 300_000 ? 'xlarge' : 'large', replicationFactor: 3, consistency: 'one' }, { in: r, col: 3 });
  b.node('blobs', 'object_storage', 'Originals + sizes', {}, { in: r, col: 3 });
  b.node('resize_q', 'queue', 'Resize jobs', { partitions: 4, retentionHours: 24 }, { in: r, col: 2 });
  b.node('resizers', 'worker', 'Resizers', wrk(uploads, 400, 16, { timeoutMs: 10_000, retries: 2 }), { in: r, col: 4 });
  b.link('users', 'cdn').link('users', 'dns').link('cdn', 'blobs', 'origin').link('dns', 'lb').link('lb', 'api');
  b.link('api', 'meta_cache', 'sync', ['read']).link('api', 'meta').link('api', 'blobs', 'sync', ['write']).link('api', 'resize_q', 'async');
  b.link('resize_q', 'resizers').link('resizers', 'blobs').link('resizers', 'meta');
  return b.done();
}

export const photoSharing: ProblemInput = {
  slug: 'photo-sharing',
  title: 'Photo sharing',
  summary: 'Store billions of photos and serve them fast to people on every continent.',
  prompt:
    'Design the photo backend for a social app. People upload photos from their phones and expect to see them in their profile right away. Every photo is shown in several sizes, and a popular post is viewed millions of times in an hour. Most traffic is image bytes, not API calls. Storage grows forever, so cost per photo matters as much as latency.',
  functional: ['Upload a photo and see it on your profile within seconds', 'Serve thumbnail, feed and full sizes', 'Show likes and captions with each photo', 'Photos are never lost once the upload succeeds'],
  slos: { p99Ms: 250, availability: 0.999, maxDataLossRatio: 0 },
  levels: LEVELS,
  regions: ['us-east'],
  scenarios: [steady(traffic), spike(3, traffic), daily(traffic)],
  hiddenScenarios: [cacheFlush(traffic), azLoss('us-east', traffic)],
  checks: [
    { id: 'cdn', type: 'require_kind', kind: 'cdn', message: 'Image bytes come from your own servers, so every view costs egress and every viewer far away waits.' },
    { id: 'blobs', type: 'require_kind', kind: 'object_storage', message: 'Photos sit in a database. Blobs belong in object storage; the database keeps the metadata.' },
    { id: 'static', type: 'path_through', class: 'static', toKinds: ['sql', 'nosql'], throughAny: [], message: 'Image requests reach the metadata database.' },
    { id: 'spof', type: 'no_spof', class: 'read', message: 'One node failing blanks every feed.' },
  ],
  tags: ['cdn', 'async', 'caching'],
  estimateTruth: { dau: 300_000_000, requestsPerUserPerDay: 120, writeShare: 0.005, objectKB: 300, peakFactor: 2, retentionYears: 10 },
  hints: [
    'Which requests carry bytes and which carry facts about the bytes? Should they take the same path?',
    'Resizing takes hundreds of milliseconds. Does the uploader have to wait for every size?',
    'A viral photo is the same few URLs for everyone. Who should answer those requests?',
  ],
  referenceDesigns: Object.fromEntries(LEVELS.map((l) => [String(l.level), ref(l.baseRps)])),
};
