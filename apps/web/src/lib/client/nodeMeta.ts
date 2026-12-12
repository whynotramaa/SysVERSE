import type { NodeKind } from '@syssim/schema';
import type { IconComponent } from '@kitionstage/tessera/ui';
import {
  UsersIcon,
  GlobeIcon,
  EarthIcon,
  SplitIcon,
  ShieldCheckIcon,
  BoxesIcon,
  ZapIcon,
  DatabaseIcon,
  LayersIcon,
  HardDriveIcon,
  InboxIcon,
  CpuIcon,
  SearchIcon,
  CableIcon,
} from '@kitionstage/tessera/icons/react';

export type Field =
  | { key: string; label: string; type: 'number'; min: number; max: number; step?: number; unit?: string; help?: string; log?: boolean }
  | { key: string; label: string; type: 'select'; options: { value: string | number; label: string }[]; help?: string }
  | { key: string; label: string; type: 'bool'; help?: string }
  | { key: string; label: string; type: 'percent'; help?: string }
  | { key: string; label: string; type: 'geo'; help?: string };

export interface KindMeta {
  label: string;
  short: string;
  icon: IconComponent;
  hue: number;
  group: 'Traffic' | 'Edge' | 'Compute' | 'Data' | 'Async' | 'External';
  blurb: string;
  fields: Field[];
}

const SIZES = [
  { value: 'small', label: 'Small (2 vCPU)' },
  { value: 'medium', label: 'Medium (4 vCPU)' },
  { value: 'large', label: 'Large (8 vCPU)' },
  { value: 'xlarge', label: 'X-large (16 vCPU)' },
];
const SHARD_KEYS = ['none', 'hash_id', 'user_id', 'tenant_id', 'country', 'created_at'].map((v) => ({ value: v, label: v === 'none' ? 'None' : v }));
const REGIONS = ['us-east', 'us-west', 'eu-west', 'ap-south'].map((v) => ({ value: v, label: v }));
const BACKOFF = [
  { value: 'exponential', label: 'Exponential with jitter' },
  { value: 'none', label: 'None (retry at once)' },
];
const retryFields: Field[] = [
  { key: 'timeoutMs', label: 'Timeout', type: 'number', min: 10, max: 120_000, step: 10, unit: 'ms', help: 'How long this caller waits on each downstream call before giving up.' },
  { key: 'retries', label: 'Retries', type: 'number', min: 0, max: 5, help: 'Extra attempts after a failure or timeout. Each one is more load on a dependency that may already be struggling.' },
  { key: 'backoff', label: 'Backoff', type: 'select', options: BACKOFF },
];

export const KIND_META: Record<NodeKind, KindMeta> = {
  client: {
    label: 'Users',
    short: 'Users',
    icon: UsersIcon,
    hue: 210,
    group: 'Traffic',
    blurb: 'Where traffic comes from. The scenario scales this rate over time.',
    fields: [
      { key: 'rps', label: 'Requests per second', type: 'number', min: 0, max: 50_000_000, step: 100, unit: 'rps', log: true },
      { key: 'readRatio', label: 'Reads', type: 'percent', help: 'Share of non-static requests that are reads.' },
      { key: 'staticRatio', label: 'Static files', type: 'percent', help: 'Share of all requests for images, scripts and video segments.' },
      { key: 'region', label: 'Region', type: 'select', options: REGIONS },
      { key: 'geo', label: 'Users by region', type: 'geo', help: 'Overrides the region above.' },
    ],
  },
  dns: {
    label: 'DNS',
    short: 'DNS',
    icon: GlobeIcon,
    hue: 190,
    group: 'Edge',
    blurb: 'Routes users to a region: nearest, round robin, or failover.',
    fields: [
      {
        key: 'policy',
        label: 'Routing',
        type: 'select',
        options: [
          { value: 'geo', label: 'Geo (nearest healthy)' },
          { value: 'round_robin', label: 'Round robin' },
          { value: 'failover', label: 'Failover (primary first)' },
        ],
      },
      { key: 'ttlSec', label: 'TTL', type: 'number', min: 5, max: 3600, unit: 's', help: 'Clients keep a stale answer this long after a region fails.' },
    ],
  },
  cdn: {
    label: 'CDN',
    short: 'CDN',
    icon: EarthIcon,
    hue: 170,
    group: 'Edge',
    blurb: 'Serves cached bytes from an edge near the user.',
    fields: [
      { key: 'cacheStatic', label: 'Cache static files', type: 'bool' },
      { key: 'cacheApiReads', label: 'Cache API reads', type: 'bool', help: 'Fast, but users may see data up to one TTL old.' },
      { key: 'ttlSec', label: 'TTL', type: 'number', min: 0, max: 604_800, unit: 's' },
    ],
  },
  lb: {
    label: 'Load balancer',
    short: 'LB',
    icon: SplitIcon,
    hue: 250,
    group: 'Edge',
    blurb: 'Spreads requests across instances and pulls dead ones out of rotation.',
    fields: [
      {
        key: 'algorithm',
        label: 'Algorithm',
        type: 'select',
        options: [
          { value: 'round_robin', label: 'Round robin' },
          { value: 'least_conn', label: 'Least connections' },
          { value: 'hash', label: 'Consistent hash' },
        ],
      },
      { key: 'healthCheckIntervalSec', label: 'Health check every', type: 'number', min: 1, max: 60, unit: 's' },
      { key: 'unhealthyThreshold', label: 'Failures before removal', type: 'number', min: 1, max: 10, help: 'Detection takes interval times this. Until then, requests still go to dead instances.' },
    ],
  },
  gateway: {
    label: 'API gateway',
    short: 'Gateway',
    icon: ShieldCheckIcon,
    hue: 280,
    group: 'Edge',
    blurb: 'Auth, routing and rate limiting in front of services. Billed per request.',
    fields: [
      { key: 'rateLimitRps', label: 'Rate limit', type: 'number', min: 0, max: 50_000_000, step: 100, unit: 'rps', help: '0 means no limit. Excess requests get a 429.', log: true },
      { key: 'auth', label: 'Authenticate requests', type: 'bool' },
    ],
  },
  service: {
    label: 'Service',
    short: 'Service',
    icon: BoxesIcon,
    hue: 230,
    group: 'Compute',
    blurb: 'Stateless application servers. CPU per request sets how much each instance handles.',
    fields: [
      { key: 'instances', label: 'Instances', type: 'number', min: 1, max: 2000 },
      {
        key: 'vcpu',
        label: 'vCPU each',
        type: 'select',
        options: [1, 2, 4, 8, 16].map((v) => ({ value: v, label: `${v} vCPU` })),
      },
      { key: 'cpuMsPerRequest', label: 'CPU per request', type: 'number', min: 0.1, max: 5000, step: 0.5, unit: 'ms' },
      { key: 'autoscale', label: 'Autoscale', type: 'bool', help: 'New instances take about a minute to boot and warm up.' },
      { key: 'minInstances', label: 'Min instances', type: 'number', min: 1, max: 2000 },
      { key: 'maxInstances', label: 'Max instances', type: 'number', min: 1, max: 2000 },
      { key: 'targetUtilization', label: 'Target utilization', type: 'percent' },
      ...retryFields,
      { key: 'circuitBreaker', label: 'Circuit breaker', type: 'bool', help: 'Stops calling a dependency that mostly fails, then probes it.' },
      { key: 'dbPoolSize', label: 'DB pool per instance', type: 'number', min: 1, max: 500 },
      { key: 'idempotencyKeys', label: 'Idempotency keys on writes', type: 'bool', help: 'Retried writes are applied once.' },
    ],
  },
  cache: {
    label: 'Cache',
    short: 'Cache',
    icon: ZapIcon,
    hue: 30,
    group: 'Data',
    blurb: 'In-memory key-value store. Hit rate depends on memory, key popularity and TTL.',
    fields: [
      { key: 'memoryGB', label: 'Memory per node', type: 'number', min: 0.5, max: 4096, step: 0.5, unit: 'GB' },
      { key: 'clusterNodes', label: 'Cluster nodes', type: 'number', min: 1, max: 256, help: 'Keys are hashed across nodes. More nodes do nothing for one hot key.' },
      { key: 'replicas', label: 'Read replicas per node', type: 'number', min: 0, max: 5, help: 'Copies that share read load, including a hot key.' },
      {
        key: 'eviction',
        label: 'Eviction',
        type: 'select',
        options: [
          { value: 'lru', label: 'LRU' },
          { value: 'lfu', label: 'LFU' },
          { value: 'random', label: 'Random' },
        ],
      },
      { key: 'ttlSec', label: 'TTL', type: 'number', min: 0, max: 604_800, unit: 's' },
    ],
  },
  sql: {
    label: 'SQL database',
    short: 'SQL',
    icon: DatabaseIcon,
    hue: 200,
    group: 'Data',
    blurb: 'A primary that takes writes, optional read replicas and shards.',
    fields: [
      { key: 'instanceSize', label: 'Instance size', type: 'select', options: SIZES },
      { key: 'readReplicas', label: 'Read replicas', type: 'number', min: 0, max: 15, help: 'Also the failover target. With none, losing the primary means a cold restart.' },
      { key: 'readFromReplicas', label: 'Serve reads from replicas', type: 'bool', help: 'More read capacity, but replicas lag behind the primary.' },
      {
        key: 'replication',
        label: 'Replication',
        type: 'select',
        options: [
          { value: 'async', label: 'Async (fast writes, may lose the last ones)' },
          { value: 'sync', label: 'Sync (slower writes, no loss)' },
        ],
      },
      { key: 'shards', label: 'Shards', type: 'number', min: 1, max: 256 },
      { key: 'shardKey', label: 'Shard key', type: 'select', options: SHARD_KEYS, help: 'A skewed key (country, created_at) puts most load on one shard.' },
      { key: 'maxConnections', label: 'Max connections', type: 'number', min: 0, max: 100_000, help: '0 uses the instance size default.' },
    ],
  },
  nosql: {
    label: 'NoSQL store',
    short: 'NoSQL',
    icon: LayersIcon,
    hue: 140,
    group: 'Data',
    blurb: 'Partitioned key-value or wide-column store with tunable consistency.',
    fields: [
      { key: 'partitions', label: 'Partitions', type: 'number', min: 1, max: 4096 },
      { key: 'replicationFactor', label: 'Replication factor', type: 'number', min: 1, max: 7 },
      {
        key: 'consistency',
        label: 'Consistency',
        type: 'select',
        options: [
          { value: 'one', label: 'ONE (fast, may read stale)' },
          { value: 'quorum', label: 'QUORUM' },
          { value: 'all', label: 'ALL (fails if any replica is down)' },
        ],
      },
      { key: 'nodeSize', label: 'Node size', type: 'select', options: SIZES },
      { key: 'partitionKey', label: 'Partition key', type: 'select', options: SHARD_KEYS },
    ],
  },
  object_storage: {
    label: 'Object storage',
    short: 'Objects',
    icon: HardDriveIcon,
    hue: 50,
    group: 'Data',
    blurb: 'Blobs: images, video, backups. Managed, regional, effectively unlimited.',
    fields: [],
  },
  queue: {
    label: 'Queue',
    short: 'Queue',
    icon: InboxIcon,
    hue: 320,
    group: 'Async',
    blurb: 'Buffers messages so producers do not wait on consumers.',
    fields: [
      { key: 'partitions', label: 'Partitions', type: 'number', min: 1, max: 1024 },
      { key: 'retentionHours', label: 'Retention', type: 'number', min: 0.1, max: 720, step: 0.5, unit: 'h', help: 'Messages older than this are dropped: data loss if consumers fall far behind.' },
    ],
  },
  worker: {
    label: 'Workers',
    short: 'Workers',
    icon: CpuIcon,
    hue: 300,
    group: 'Async',
    blurb: 'Consume messages from a queue and do the slow work.',
    fields: [
      { key: 'instances', label: 'Instances', type: 'number', min: 1, max: 2000 },
      { key: 'concurrency', label: 'Concurrency each', type: 'number', min: 1, max: 1000 },
      { key: 'processingMs', label: 'Processing time', type: 'number', min: 0.1, max: 600_000, unit: 'ms' },
      { key: 'autoscale', label: 'Autoscale on lag', type: 'bool' },
      { key: 'maxInstances', label: 'Max instances', type: 'number', min: 1, max: 2000 },
      ...retryFields,
    ],
  },
  search: {
    label: 'Search index',
    short: 'Search',
    icon: SearchIcon,
    hue: 90,
    group: 'Data',
    blurb: 'Full-text or prefix search. Read throughput scales with copies, not shards.',
    fields: [
      { key: 'shards', label: 'Shards', type: 'number', min: 1, max: 256 },
      { key: 'replicas', label: 'Replicas per shard', type: 'number', min: 0, max: 20 },
      { key: 'nodeSize', label: 'Node size', type: 'select', options: SIZES },
    ],
  },
  external_api: {
    label: 'External API',
    short: 'External',
    icon: CableIcon,
    hue: 0,
    group: 'External',
    blurb: 'A third party: payments, SMS, push. Its limits and bad days are yours.',
    fields: [
      { key: 'rateLimitRps', label: 'Their rate limit', type: 'number', min: 0, max: 50_000_000, unit: 'rps', log: true },
      { key: 'latencyMs', label: 'Latency', type: 'number', min: 1, max: 60_000, unit: 'ms' },
      { key: 'failureRate', label: 'Failure rate', type: 'percent' },
      { key: 'usdPer1k', label: 'Price per 1,000 calls', type: 'number', min: 0, max: 1000, step: 0.01, unit: '$' },
    ],
  },
};

export const PALETTE_GROUPS: KindMeta['group'][] = ['Traffic', 'Edge', 'Compute', 'Data', 'Async', 'External'];

export const fmt = {
  n(v: number) {
    if (!Number.isFinite(v)) return '-';
    const a = Math.abs(v);
    if (a >= 1e9) return (v / 1e9).toFixed(a >= 1e10 ? 0 : 1) + 'B';
    if (a >= 1e6) return (v / 1e6).toFixed(a >= 1e7 ? 0 : 1) + 'M';
    if (a >= 1e4) return (v / 1e3).toFixed(0) + 'k';
    if (a >= 1e3) return (v / 1e3).toFixed(1) + 'k';
    if (a >= 100) return v.toFixed(0);
    if (a >= 10) return v.toFixed(1);
    return v.toFixed(2).replace(/\.?0+$/, '') || '0';
  },
  pct(v: number, d = 1) {
    return (v * 100).toFixed(d) + '%';
  },
  avail(v: number) {
    if (v >= 0.99995) return '100%';
    return (v * 100).toFixed(v > 0.99 ? 3 : 2) + '%';
  },
  ms(v: number) {
    if (!Number.isFinite(v)) return '-';
    return v >= 10_000 ? (v / 1000).toFixed(1) + ' s' : Math.round(v) + ' ms';
  },
  usd(v: number) {
    return '$' + Math.round(v).toLocaleString('en-US');
  },
  t(sec: number) {
    const s = Math.max(0, Math.floor(sec));
    return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
  },
};

/** Utilization bands, each with a colour, a label and a pattern so state never relies on colour alone. */
export function utilBand(u: number | undefined, down?: boolean, err?: number) {
  if (down) return { key: 'down', label: 'down', color: 'var(--ss-bad)', pattern: 'cross' } as const;
  if (err !== undefined && err > 0.05) return { key: 'err', label: 'failing', color: 'var(--ss-bad)', pattern: 'cross' } as const;
  if (u === undefined) return { key: 'idle', label: '', color: 'var(--kit-border)', pattern: 'none' } as const;
  if (u >= 1) return { key: 'sat', label: 'saturated', color: 'var(--ss-bad)', pattern: 'stripes' } as const;
  if (u >= 0.8) return { key: 'hot', label: 'hot', color: 'var(--ss-warn)', pattern: 'dots' } as const;
  return { key: 'ok', label: 'ok', color: 'var(--ss-ok)', pattern: 'none' } as const;
}
