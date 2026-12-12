import type { ProblemInput } from '@syssim/schema';
import { DesignBuilder, levelsOf, svc, wrk } from '../build';
import { steady, daily, spike, azLoss, slowStore, cacheFlush } from '../scenarios';

const LEVELS = levelsOf([
  [10_000, 40_000],
  [100_000, 300_000],
  [500_000, 1_400_000],
]);

// Static = video segments and thumbnails (CDN); reads = metadata; writes = uploads (rare, heavy).
const traffic = { keyspace: { keys: 100_000_000, zipf: 1.0, valueKB: 2 }, geo: { 'us-east': 0.5, 'us-west': 0.3, 'eu-west': 0.2 }, mix: { read: 0.248, write: 0.002, static: 0.75 } } as const;

function ref(rps: number) {
  const b = new DesignBuilder();
  const r = b.region('r1', 'us-east');
  const uploads = rps * 0.002;
  b.node('viewers', 'client', 'Viewers + creators', { rps, readRatio: 0.99, staticRatio: 0.75 });
  b.node('cdn', 'cdn', 'CDN', { cacheStatic: true, ttlSec: 86_400 });
  b.node('dns', 'dns', 'DNS');
  b.node('lb', 'lb', 'Load balancer', { healthCheckIntervalSec: 2 }, { in: r, col: 0 });
  b.node('api', 'service', 'Video API', svc(rps * 0.25, 3, { vcpu: 8, timeoutMs: 1500, retries: 1, circuitBreaker: true }, { writeShare: 0.01 }), { in: r, col: 1 });
  b.node('meta_cache', 'cache', 'Metadata cache', { memoryGB: 64, clusterNodes: Math.max(2, Math.ceil(rps / 200_000)), replicas: 1, ttlSec: 600 }, { in: r, col: 2 });
  b.node('meta', 'sql', 'Video metadata', { instanceSize: 'large', readReplicas: 2, shards: 1, maxConnections: 30_000 }, { in: r, col: 3 });
  b.node('blobs', 'object_storage', 'Video storage', {}, { in: r, col: 3 });
  b.node('transcode_q', 'queue', 'Transcode jobs', { partitions: 4, retentionHours: 72 }, { in: r, col: 2 });
  b.node('transcode', 'worker', 'Transcoders', wrk(uploads, 6000, 8, { timeoutMs: 60_000, retries: 2 }), { in: r, col: 4 });
  b.link('viewers', 'cdn').link('viewers', 'dns').link('cdn', 'blobs', 'origin').link('dns', 'lb').link('lb', 'api');
  b.link('api', 'meta_cache', 'sync', ['read']).link('api', 'meta').link('api', 'blobs', 'sync', ['write']).link('api', 'transcode_q', 'async');
  b.link('transcode_q', 'transcode').link('transcode', 'blobs').link('transcode', 'meta');
  return b.done();
}

export const videoUpload: ProblemInput = {
  slug: 'video-upload',
  title: 'Video upload and playback',
  summary: 'Accept uploads, transcode them in the background, and stream to viewers worldwide.',
  prompt:
    'Design a video platform. Creators upload files of up to a few GB, which get transcoded into several resolutions before they can be watched. Viewers stream short segments, so almost all traffic is static bytes. Uploads are rare but each one costs minutes of CPU. Bandwidth is the biggest bill, and a slow transcode queue just means a video goes live a little later.',
  functional: ['Resumable upload of large files', 'Transcode into 4 renditions plus thumbnails', 'Adaptive bitrate playback', 'View counts, eventually consistent'],
  slos: { p99Ms: 400, availability: 0.999, maxQueueLagSec: 300 },
  levels: LEVELS,
  regions: ['us-east'],
  scenarios: [steady(traffic), daily(traffic), spike(2, traffic)],
  hiddenScenarios: [azLoss('us-east', traffic), slowStore('sql', 200, traffic), cacheFlush(traffic)],
  checks: [
    { id: 'cdn', type: 'require_kind', kind: 'cdn', message: 'Video bytes come from your servers. At this volume a CDN is both faster and several times cheaper.' },
    { id: 'blobs', type: 'path_through', class: 'static', toKinds: ['sql', 'nosql'], throughAny: [], message: 'Video bytes are stored in a database. Use object storage.' },
    { id: 'async', type: 'require_kind', kind: 'queue', message: 'Transcoding runs inside the upload request, which then times out on any real file.' },
  ],
  tags: ['cdn', 'async', 'backpressure', 'autoscaling'],
  estimateTruth: { dau: 50_000_000, requestsPerUserPerDay: 300, writeShare: 0.002, objectKB: 2, peakFactor: 2, retentionYears: 10 },
  hints: [
    'Which bytes never need to touch your servers on the way to a viewer?',
    'Transcoding is embarrassingly parallel. What should drive how many workers you run?',
    'Upload straight to object storage with a signed URL, so the API never carries the file.',
  ],
  referenceDesigns: Object.fromEntries(LEVELS.map((l) => [String(l.level), ref(l.baseRps)])),
};
