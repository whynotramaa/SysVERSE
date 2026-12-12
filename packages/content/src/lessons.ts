import { Lesson, type Design, type LessonInput, type ScenarioInput } from '@syssim/schema';
import { DesignBuilder } from './build';

/**
 * Learn mode. Every lesson is two or more runnable experiments that differ in one knob,
 * and its claim is asserted against the engine in test/content.test.ts.
 */

interface WebOpts {
  rps: number;
  readRatio?: number;
  instances?: number;
  cpuMs?: number;
  cache?: boolean;
  cacheReplicas?: number;
  cacheNodes?: number;
  dbSize?: 'small' | 'medium' | 'large' | 'xlarge';
  replicas?: number;
  replication?: 'async' | 'sync';
  readFromReplicas?: boolean;
  retries?: number;
  backoff?: 'none' | 'exponential';
  breaker?: boolean;
  autoscale?: boolean;
  minInstances?: number;
  timeoutMs?: number;
}

/** client -> LB -> API -> (cache) -> SQL, inside one region box. */
function web(o: WebOpts): Design {
  const b = new DesignBuilder();
  const r = b.region('r1', 'us-east');
  b.node('users', 'client', 'Users', { rps: o.rps, readRatio: o.readRatio ?? 0.9 });
  b.node('lb', 'lb', 'Load balancer', { healthCheckIntervalSec: 2 }, { in: r, col: 0 });
  b.node('api', 'service', 'API', {
    instances: o.instances ?? 6,
    vcpu: 4,
    cpuMsPerRequest: o.cpuMs ?? 4,
    retries: o.retries ?? 1,
    backoff: o.backoff ?? 'exponential',
    circuitBreaker: o.breaker ?? false,
    autoscale: o.autoscale ?? false,
    minInstances: o.minInstances ?? o.instances ?? 6,
    maxInstances: 60,
    timeoutMs: o.timeoutMs ?? 1000,
  }, { in: r, col: 1 });
  if (o.cache) b.node('cache', 'cache', 'Cache', { memoryGB: 16, clusterNodes: o.cacheNodes ?? 2, replicas: o.cacheReplicas ?? 0 }, { in: r, col: 2 });
  b.node('db', 'sql', 'Database', { instanceSize: o.dbSize ?? 'large', readReplicas: o.replicas ?? 1, replication: o.replication ?? 'async', readFromReplicas: o.readFromReplicas ?? true }, { in: r, col: 3 });
  b.link('users', 'lb').link('lb', 'api').link('api', 'db');
  if (o.cache) b.link('api', 'cache');
  return b.done();
}

const sc = (id: string, s: Partial<ScenarioInput> = {}): ScenarioInput => ({ id, name: id, durationSec: 180, ...s });

const LESSON_INPUTS: LessonInput[] = [
  {
    slug: 'caching',
    title: 'Why a cache in front of the database',
    concept: 'caching',
    minutes: 6,
    summary: 'A database that is fine at 8,000 reads a second falls over at 16,000. A cache that holds the popular keys takes most of that off it.',
    body: [
      'Read traffic is rarely uniform. A few keys get most of the reads, so a cache that holds only the top slice of keys absorbs most requests.',
      'Run the first experiment and watch the database: it sits above 100% and requests queue until they time out. Then run the second, which adds a cache, and watch its hit rate and the database load.',
      'The cost is staleness: a cached value can be up to its TTL old. Size the TTL to how stale your product can tolerate.',
    ],
    experiments: [
      { id: 'no_cache', title: 'No cache', watch: 'Database utilization and p99', design: web({ rps: 16_000, instances: 20, dbSize: 'medium', replicas: 1 }), scenario: sc('steady') },
      { id: 'cache', title: 'With a cache', watch: 'Cache hit rate; database utilization drops', design: web({ rps: 16_000, instances: 20, dbSize: 'medium', replicas: 1, cache: true }), scenario: sc('steady') },
    ],
    claim: { worse: 'no_cache', better: 'cache', metric: 'availability', text: 'The cached design serves more requests successfully.' },
    practice: ['url-shortener', 'news-feed'],
  },
  {
    slug: 'retry-storms',
    title: 'Retries, storms and circuit breakers',
    concept: 'backpressure',
    minutes: 8,
    summary: 'Retries turn a short overload into a long outage. A circuit breaker lets the dependency breathe and recover.',
    body: [
      'When a dependency slows down, callers time out and retry. Each retry is extra load on the thing that is already struggling.',
      'With three retries, a 15-second spike can push load to four times normal, and the system stays down long after the spike ends: a metastable failure.',
      'A circuit breaker stops calling a dependency that is mostly failing, then lets a trickle through to test it. Backoff spaces retries out. You usually want both.',
    ],
    experiments: [
      {
        id: 'storm',
        title: 'Three retries, no breaker',
        watch: 'Retry amplification on the API to database edge; errors after the spike ends',
        design: web({ rps: 1200, readRatio: 0.5, instances: 3, cpuMs: 2, dbSize: 'small', replicas: 0, retries: 3, breaker: false, timeoutMs: 300 }),
        scenario: sc('spike', { durationSec: 240, shapes: [{ type: 'steady' }, { type: 'spike', atSec: 30, multiplier: 1.6, rampSec: 2, holdSec: 15 }] }),
      },
      {
        id: 'breaker',
        title: 'Same, with a circuit breaker',
        watch: 'The breaker opens, the database recovers, then traffic returns',
        design: web({ rps: 1200, readRatio: 0.5, instances: 3, cpuMs: 2, dbSize: 'small', replicas: 0, retries: 3, breaker: true, timeoutMs: 300 }),
        scenario: sc('spike', { durationSec: 240, shapes: [{ type: 'steady' }, { type: 'spike', atSec: 30, multiplier: 1.6, rampSec: 2, holdSec: 15 }] }),
      },
    ],
    claim: { worse: 'storm', better: 'breaker', metric: 'availability', text: 'With a breaker the system recovers after the spike; without one it stays down.' },
    practice: ['payments-ledger', 'rate-limiter'],
  },
  {
    slug: 'hot-keys',
    title: 'Hot keys and read replicas',
    concept: 'sharding',
    minutes: 6,
    summary: 'Sharding spreads keys, not load. When one key takes 40% of reads, it lands on one node no matter how many you have.',
    body: [
      'A cache cluster hashes each key to one node. That spreads millions of keys evenly, but a single celebrity key still lives on one node.',
      'Adding cluster nodes does nothing for the hot key. Read replicas of each node do, because reads for that key can go to any copy.',
      'Other fixes: a small in-process cache in front of the shared one, or splitting the hot key into several copies with suffixes.',
    ],
    experiments: [
      { id: 'one_copy', title: 'Cache with no replicas', watch: 'Cache utilization during the celebrity window', design: web({ rps: 200_000, readRatio: 0.98, instances: 160, cpuMs: 1, cache: true, cacheNodes: 4, cacheReplicas: 0, dbSize: 'xlarge', replicas: 3 }), scenario: sc('celebrity', { keyspace: { keys: 10_000_000, zipf: 0.9, valueKB: 1, hotKeyShare: 0.6, hotKeyStartSec: 40, hotKeyEndSec: 140 } }) },
      { id: 'replicas', title: 'Cache with two read replicas', watch: 'The hot node’s load splits across copies', design: web({ rps: 200_000, readRatio: 0.98, instances: 160, cpuMs: 1, cache: true, cacheNodes: 4, cacheReplicas: 2, dbSize: 'xlarge', replicas: 3 }), scenario: sc('celebrity', { keyspace: { keys: 10_000_000, zipf: 0.9, valueKB: 1, hotKeyShare: 0.6, hotKeyStartSec: 40, hotKeyEndSec: 140 } }) },
    ],
    claim: { worse: 'one_copy', better: 'replicas', metric: 'availability', text: 'Replicas absorb the hot key; extra shards would not.' },
    practice: ['leaderboard', 'search-autocomplete'],
  },
  {
    slug: 'replication-lag',
    title: 'Replication lag and stale reads',
    concept: 'replication',
    minutes: 7,
    summary: 'Async replicas are cheap read capacity, but under write pressure they fall behind and serve old data.',
    body: [
      'An async replica applies the primary’s writes after the fact. Normally that takes milliseconds. Under a write burst it can be seconds.',
      'Any read served by a lagging replica may return a value that was already overwritten: a user saves a profile and reloads to see the old one.',
      'Options: read your own writes from the primary, sync replication for data that must never be stale (paying write latency), or accept staleness where it is harmless.',
    ],
    experiments: [
      { id: 'async', title: 'Async replicas serve reads', watch: 'Replica lag and the stale read ratio during the burst', design: web({ rps: 4000, readRatio: 0.7, instances: 10, dbSize: 'xlarge', replicas: 2, replication: 'async' }), scenario: sc('burst', { shapes: [{ type: 'steady' }, { type: 'write_burst', atSec: 40, multiplier: 4, holdSec: 60 }], keyspace: { keys: 200_000, zipf: 1, valueKB: 1 } }) },
      { id: 'primary', title: 'Reads from the primary', watch: 'No stale reads; the primary works harder', design: web({ rps: 4000, readRatio: 0.7, instances: 10, dbSize: 'xlarge', replicas: 2, replication: 'async', readFromReplicas: false }), scenario: sc('burst', { shapes: [{ type: 'steady' }, { type: 'write_burst', atSec: 40, multiplier: 4, holdSec: 60 }], keyspace: { keys: 200_000, zipf: 1, valueKB: 1 } }) },
    ],
    claim: { worse: 'async', better: 'primary', metric: 'staleReadRatio', text: 'Reading from the primary removes stale reads, at the cost of primary load.' },
    practice: ['ticket-booking', 'payments-ledger'],
  },
  {
    slug: 'queues',
    title: 'Queues: take the slow part off the request path',
    concept: 'async',
    minutes: 7,
    summary: 'If a request waits on a slow third party, that party’s bad minute is your outage. A queue turns it into a backlog instead.',
    body: [
      'A synchronous call to a third party inherits its latency and its failures. When it slows to two seconds, your threads fill up waiting and everything else queues behind them.',
      'Accept the request, write it to a queue, answer right away, and let workers do the slow part. Callers see fast responses; the slow part shows up as queue lag.',
      'Queues need limits too: retention, dead-letter handling, and a plan for when the backlog grows faster than you drain it.',
    ],
    experiments: [
      { id: 'sync', title: 'API calls the provider inline', watch: 'API latency and errors while the provider is slow', design: syncVsQueue(false), scenario: sc('slow', { chaos: [{ type: 'edge_latency', target: { toKind: 'external_api' }, addMs: 1500, atSec: 40, durationSec: 60 }] }) },
      { id: 'queue', title: 'API enqueues, workers call the provider', watch: 'API stays fast; queue lag grows, then drains', design: syncVsQueue(true), scenario: sc('slow', { chaos: [{ type: 'edge_latency', target: { toKind: 'external_api' }, addMs: 1500, atSec: 40, durationSec: 60 }] }) },
    ],
    claim: { worse: 'sync', better: 'queue', metric: 'p99Ms', text: 'The queued design keeps request latency flat while the provider is slow.' },
    practice: ['notification-fanout', 'chat', 'payments-ledger'],
  },
  {
    slug: 'cdn',
    title: 'CDNs: serve bytes from near the user',
    concept: 'cdn',
    minutes: 5,
    summary: 'Static files from one region cost a round trip across the world. A CDN serves them from an edge nearby.',
    body: [
      'Every request from Europe to a US origin pays about 76 ms of round trip before any work happens. For images, scripts and video segments that is pure waste.',
      'A CDN caches static objects at edges close to users. Most requests never reach your origin, so it is faster and usually cheaper than serving the bytes yourself.',
      'CDNs charge per request and per GB. At very high volume that bill matters too; check it in the cost panel.',
    ],
    experiments: [
      { id: 'origin', title: 'Static files from the origin', watch: 'p99 for European users', design: staticDesign(false), scenario: sc('steady', { geo: { 'us-east': 0.4, 'eu-west': 0.6 } }) },
      { id: 'edge', title: 'Static files from a CDN', watch: 'p99 drops; the origin sees only misses', design: staticDesign(true), scenario: sc('steady', { geo: { 'us-east': 0.4, 'eu-west': 0.6 } }) },
    ],
    claim: { worse: 'origin', better: 'edge', metric: 'p99Ms', text: 'The CDN cuts tail latency for far-away users.' },
    practice: ['video-upload'],
  },
  {
    slug: 'autoscaling-lag',
    title: 'Autoscaling is slower than a spike',
    concept: 'autoscaling',
    minutes: 6,
    summary: 'New instances take most of a minute to warm up. A spike that arrives in five seconds is over the line long before they help.',
    body: [
      'Autoscalers sample utilization every few seconds, decide, launch instances, and wait for them to boot and warm. In the simulator that is about 55 seconds end to end.',
      'A flash spike gets there in five. Until the new capacity is warm, the existing instances carry it, so you need headroom: run at 40% instead of 70%.',
      'Headroom costs money every hour. The trade-off between idle capacity and spike survival is a product decision; make it explicit.',
    ],
    experiments: [
      { id: 'tight', title: 'Autoscale from a tight floor', watch: 'Errors in the first minute of the spike', design: web({ rps: 4000, instances: 4, autoscale: true, minInstances: 4, cpuMs: 4, cache: true, dbSize: 'xlarge', replicas: 2 }), scenario: sc('spike', { shapes: [{ type: 'steady' }, { type: 'spike', atSec: 40, multiplier: 2.5, rampSec: 5, holdSec: 90 }] }) },
      { id: 'headroom', title: 'Autoscale with headroom', watch: 'The spike lands on idle capacity while new instances warm', design: web({ rps: 4000, instances: 12, autoscale: true, minInstances: 12, cpuMs: 4, cache: true, dbSize: 'xlarge', replicas: 2 }), scenario: sc('spike', { shapes: [{ type: 'steady' }, { type: 'spike', atSec: 40, multiplier: 2.5, rampSec: 5, holdSec: 90 }] }) },
    ],
    claim: { worse: 'tight', better: 'headroom', metric: 'availability', text: 'Headroom carries the spike while autoscaling catches up.' },
    practice: ['ticket-booking', 'url-shortener'],
  },
  {
    slug: 'consistency-levels',
    title: 'Quorums and losing a zone',
    concept: 'consistency',
    minutes: 7,
    summary: 'Writing to all replicas is the safest choice right up until one of them is gone. A quorum keeps working through the loss of one.',
    body: [
      'With three replicas, ALL needs every copy to answer, QUORUM needs two, ONE needs one. Reads and writes at QUORUM overlap, so a read always sees the last acknowledged write.',
      'Spread the replicas over three availability zones and lose one: ALL can no longer answer anything, QUORUM barely notices.',
      'ONE is fastest and most available but can read stale data. Pick per operation, not per database.',
    ],
    experiments: [
      { id: 'all', title: 'Consistency ALL', watch: 'Errors when AZ a goes down', design: nosqlDesign('all'), scenario: sc('az', { chaos: [{ type: 'kill_az', region: 'us-east', az: 'a', atSec: 40, durationSec: 60 }] }) },
      { id: 'quorum', title: 'Consistency QUORUM', watch: 'The loss of one copy goes almost unnoticed', design: nosqlDesign('quorum'), scenario: sc('az', { chaos: [{ type: 'kill_az', region: 'us-east', az: 'a', atSec: 40, durationSec: 60 }] }) },
    ],
    claim: { worse: 'all', better: 'quorum', metric: 'availability', text: 'Quorum survives a zone loss that ALL cannot.' },
    practice: ['chat', 'ride-matching'],
  },
  {
    slug: 'failover',
    title: 'Failover needs somewhere to fail over to',
    concept: 'failover',
    minutes: 5,
    summary: 'A primary without a replica restarts cold, which takes minutes. With a replica, promotion takes about thirty seconds.',
    body: [
      'When a database primary dies, writes stop until something takes its place. With a replica ready, the system promotes it in roughly thirty seconds.',
      'With no replica, the database has to restart and recover from disk, typically minutes, and every write in that window fails.',
      'Async replicas can be missing the last few writes at the moment of failover. Sync replication avoids that loss at the cost of write latency.',
    ],
    experiments: [
      { id: 'single', title: 'Primary only', watch: 'Write errors after the primary dies', design: web({ rps: 3000, readRatio: 0.7, instances: 8, replicas: 0, cache: true }), scenario: sc('failover', { durationSec: 300, chaos: [{ type: 'db_failover', target: { kind: 'sql' }, atSec: 40 }] }) },
      { id: 'replica', title: 'Primary plus a replica', watch: 'A short write outage, then recovery', design: web({ rps: 3000, readRatio: 0.7, instances: 8, replicas: 1, cache: true }), scenario: sc('failover', { durationSec: 300, chaos: [{ type: 'db_failover', target: { kind: 'sql' }, atSec: 40 }] }) },
    ],
    claim: { worse: 'single', better: 'replica', metric: 'availability', text: 'A replica turns a multi-minute outage into thirty seconds.' },
    practice: ['payments-ledger', 'ticket-booking'],
  },
];

function syncVsQueue(queued: boolean): Design {
  const b = new DesignBuilder();
  const r = b.region('r1', 'us-east');
  b.node('users', 'client', 'Producers', { rps: 2000, readRatio: 0 });
  b.node('lb', 'lb', 'Load balancer', {}, { in: r, col: 0 });
  b.node('api', 'service', 'API', { instances: 6, vcpu: 4, cpuMsPerRequest: 2, timeoutMs: 1000, retries: 1 }, { in: r, col: 1 });
  b.node('provider', 'external_api', 'Provider', { latencyMs: 120, rateLimitRps: 10_000 }, { col: 3 });
  b.link('users', 'lb').link('lb', 'api');
  if (queued) {
    b.node('q', 'queue', 'Queue', { partitions: 4 }, { in: r, col: 2 });
    b.node('w', 'worker', 'Workers', { instances: 8, concurrency: 64, processingMs: 5 }, { in: r, col: 2 });
    b.link('api', 'q', 'async').link('q', 'w').link('w', 'provider');
  } else {
    b.link('api', 'provider');
  }
  return b.done();
}

function staticDesign(cdn: boolean): Design {
  const b = new DesignBuilder();
  const r = b.region('r1', 'us-east');
  b.node('users', 'client', 'Browsers', { rps: 5000, readRatio: 1, staticRatio: 0.8 });
  b.node('lb', 'lb', 'Load balancer', {}, { in: r, col: 0 });
  b.node('web', 'service', 'Web', { instances: 8, vcpu: 4, cpuMsPerRequest: 3 }, { in: r, col: 1 });
  b.node('files', 'object_storage', 'Files', {}, { in: r, col: 2 });
  b.node('db', 'sql', 'Database', { instanceSize: 'large', readReplicas: 1 }, { in: r, col: 2 });
  b.link('users', 'lb').link('lb', 'web').link('web', 'db', 'sync', ['read', 'write']).link('web', 'files', 'sync', ['static']);
  if (cdn) {
    b.node('cdn', 'cdn', 'CDN', {});
    b.link('users', 'cdn').link('cdn', 'files', 'origin');
  }
  return b.done();
}

function nosqlDesign(consistency: 'one' | 'quorum' | 'all'): Design {
  const b = new DesignBuilder();
  const r = b.region('r1', 'us-east');
  b.node('users', 'client', 'Users', { rps: 3000, readRatio: 0.7 });
  b.node('lb', 'lb', 'Load balancer', { healthCheckIntervalSec: 2 }, { in: r, col: 0 });
  b.node('api', 'service', 'API', { instances: 9, vcpu: 4, cpuMsPerRequest: 3 }, { in: r, col: 1 });
  b.node('kv', 'nosql', 'Key-value store', { partitions: 12, replicationFactor: 3, consistency }, { in: r, col: 2 });
  b.link('users', 'lb').link('lb', 'api').link('api', 'kv');
  return b.done();
}

export const LESSONS: Lesson[] = LESSON_INPUTS.map((l) => Lesson.parse(l));
export const getLesson = (slug: string) => LESSONS.find((l) => l.slug === slug);
