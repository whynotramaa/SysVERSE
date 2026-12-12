import { z } from 'zod';

/* ------------------------------------------------------------------ */
/*  Placement                                                          */
/* ------------------------------------------------------------------ */

export const REGIONS = ['us-east', 'us-west', 'eu-west', 'ap-south'] as const;
export const Region = z.enum(REGIONS);
export type Region = z.infer<typeof Region>;

export const AZS = ['a', 'b', 'c'] as const;
export const Az = z.enum(AZS);
export type Az = z.infer<typeof Az>;

export const REQUEST_CLASSES = ['read', 'write', 'static'] as const;
export const RequestClass = z.enum(REQUEST_CLASSES);
export type RequestClass = z.infer<typeof RequestClass>;

/* ------------------------------------------------------------------ */
/*  Node kinds and their design settings (what the user picks)         */
/* ------------------------------------------------------------------ */

export const NODE_KINDS = [
  'client',
  'dns',
  'cdn',
  'lb',
  'gateway',
  'service',
  'cache',
  'sql',
  'nosql',
  'object_storage',
  'queue',
  'worker',
  'search',
  'external_api',
] as const;
export const NodeKind = z.enum(NODE_KINDS);
export type NodeKind = z.infer<typeof NodeKind>;

const int = (min: number, max: number) => z.number().int().min(min).max(max);
const num = (min: number, max: number) => z.number().min(min).max(max);

export const Backoff = z.enum(['none', 'exponential']);
export type Backoff = z.infer<typeof Backoff>;

export const GeoDistribution = z.partialRecord(Region, z.number().min(0));
export type GeoDistribution = z.infer<typeof GeoDistribution>;

export const ClientConfig = z.object({
  rps: num(0, 50_000_000).default(1000),
  readRatio: num(0, 1).default(0.8),
  staticRatio: num(0, 1).default(0),
  /** Where users are when no geography is given. */
  region: Region.default('us-east'),
  /** Share of this client's users per region (overrides region). */
  geo: GeoDistribution.optional(),
});

export const DnsConfig = z.object({
  policy: z.enum(['geo', 'round_robin', 'failover']).default('geo'),
  ttlSec: int(5, 3600).default(60),
});

export const CdnConfig = z.object({
  cacheStatic: z.boolean().default(true),
  cacheApiReads: z.boolean().default(false),
  ttlSec: int(0, 604_800).default(3600),
});

export const LbConfig = z.object({
  algorithm: z.enum(['round_robin', 'least_conn', 'hash']).default('round_robin'),
  healthCheckIntervalSec: int(1, 60).default(5),
  unhealthyThreshold: int(1, 10).default(2),
});

export const GatewayConfig = z.object({
  rateLimitRps: num(0, 50_000_000).default(0),
  auth: z.boolean().default(true),
});

export const VcpuSize = z.union([z.literal(1), z.literal(2), z.literal(4), z.literal(8), z.literal(16)]);

export const ServiceConfig = z.object({
  instances: int(1, 2000).default(2),
  vcpu: VcpuSize.default(2),
  cpuMsPerRequest: num(0.1, 5000).default(10),
  autoscale: z.boolean().default(false),
  minInstances: int(1, 2000).default(2),
  maxInstances: int(1, 2000).default(20),
  targetUtilization: num(0.2, 0.95).default(0.6),
  timeoutMs: int(10, 120_000).default(1000),
  retries: int(0, 5).default(2),
  backoff: Backoff.default('exponential'),
  circuitBreaker: z.boolean().default(false),
  dbPoolSize: int(1, 500).default(10),
  idempotencyKeys: z.boolean().default(false),
});

export const CacheConfig = z.object({
  memoryGB: num(0.5, 4096).default(8),
  eviction: z.enum(['lru', 'lfu', 'random']).default('lru'),
  ttlSec: int(0, 604_800).default(3600),
  clusterNodes: int(1, 256).default(1),
  replicas: int(0, 5).default(0),
});

export const DbSize = z.enum(['small', 'medium', 'large', 'xlarge']);
export type DbSize = z.infer<typeof DbSize>;

export const ShardKey = z.enum(['none', 'hash_id', 'user_id', 'tenant_id', 'country', 'created_at']);
export type ShardKey = z.infer<typeof ShardKey>;

export const SqlConfig = z.object({
  instanceSize: DbSize.default('medium'),
  readReplicas: int(0, 15).default(0),
  shards: int(1, 256).default(1),
  shardKey: ShardKey.default('none'),
  replication: z.enum(['async', 'sync']).default('async'),
  readFromReplicas: z.boolean().default(true),
  maxConnections: int(0, 100_000).default(0), // 0 = size default
});

export const NoSqlConfig = z.object({
  partitions: int(1, 4096).default(8),
  replicationFactor: int(1, 7).default(3),
  consistency: z.enum(['one', 'quorum', 'all']).default('quorum'),
  nodeSize: DbSize.default('medium'),
  partitionKey: ShardKey.default('hash_id'),
});

export const ObjectStorageConfig = z.object({});

export const QueueConfig = z.object({
  partitions: int(1, 1024).default(4),
  retentionHours: num(0.1, 720).default(24),
});

export const WorkerConfig = z.object({
  instances: int(1, 2000).default(2),
  processingMs: num(0.1, 600_000).default(50),
  concurrency: int(1, 1000).default(8),
  timeoutMs: int(10, 600_000).default(5000),
  retries: int(0, 5).default(2),
  backoff: Backoff.default('exponential'),
  autoscale: z.boolean().default(false),
  maxInstances: int(1, 2000).default(20),
});

export const SearchConfig = z.object({
  shards: int(1, 256).default(3),
  /** Copies of each shard beyond the primary. Read throughput scales with copies, not shards. */
  replicas: int(0, 20).default(1),
  nodeSize: DbSize.default('medium'),
});

export const ExternalApiConfig = z.object({
  rateLimitRps: num(0, 50_000_000).default(1000),
  latencyMs: num(1, 60_000).default(120),
  failureRate: num(0, 1).default(0.001),
  /** What the provider charges per thousand calls (push is free, SMS is not). */
  usdPer1k: num(0, 1000).default(0),
});

export const NODE_CONFIG_SCHEMAS = {
  client: ClientConfig,
  dns: DnsConfig,
  cdn: CdnConfig,
  lb: LbConfig,
  gateway: GatewayConfig,
  service: ServiceConfig,
  cache: CacheConfig,
  sql: SqlConfig,
  nosql: NoSqlConfig,
  object_storage: ObjectStorageConfig,
  queue: QueueConfig,
  worker: WorkerConfig,
  search: SearchConfig,
  external_api: ExternalApiConfig,
} as const;

export type NodeConfigMap = { [K in NodeKind]: z.infer<(typeof NODE_CONFIG_SCHEMAS)[K]> };
export type AnyNodeConfig = NodeConfigMap[NodeKind];

/** Fill a partial config with the kind's defaults (also drops unknown keys). */
export function withDefaults<K extends NodeKind>(kind: K, config: unknown): NodeConfigMap[K] {
  const schema = NODE_CONFIG_SCHEMAS[kind] as unknown as z.ZodType<NodeConfigMap[K]>;
  const parsed = schema.safeParse(config ?? {});
  if (parsed.success) return parsed.data;
  // Fall back key by key: keep valid fields, default the rest.
  const base = schema.parse({}) as Record<string, unknown>;
  const src = (config ?? {}) as Record<string, unknown>;
  const merged: Record<string, unknown> = { ...base };
  for (const key of Object.keys(base)) {
    if (!(key in src)) continue;
    const attempt = schema.safeParse({ ...base, [key]: src[key] });
    if (attempt.success) merged[key] = src[key];
  }
  return schema.parse(merged);
}

export function defaultConfig<K extends NodeKind>(kind: K): NodeConfigMap[K] {
  return withDefaults(kind, {});
}

/* ------------------------------------------------------------------ */
/*  Graph                                                              */
/* ------------------------------------------------------------------ */

export const GroupKind = z.enum(['region', 'az']);

export const Group = z.object({
  id: z.string().min(1).max(64),
  kind: GroupKind,
  label: z.string().max(80).default(''),
  region: Region,
  az: Az.optional(),
  parentId: z.string().optional(),
  x: z.number(),
  y: z.number(),
  w: z.number().min(40),
  h: z.number().min(40),
});
export type Group = z.infer<typeof Group>;

export const DesignNode = z.object({
  id: z.string().min(1).max(64),
  kind: NodeKind,
  label: z.string().max(80).default(''),
  x: z.number(),
  y: z.number(),
  /** Group the node sits in (an AZ or region box). Placement drives failures and latency. */
  parentId: z.string().optional(),
  config: z.record(z.string(), z.unknown()).default({}),
});
export type DesignNode = z.infer<typeof DesignNode>;

export const EdgeKind = z.enum(['sync', 'async', 'replication', 'origin']);
export type EdgeKind = z.infer<typeof EdgeKind>;

export const DesignEdge = z.object({
  id: z.string().min(1).max(64),
  source: z.string(),
  target: z.string(),
  kind: EdgeKind.default('sync'),
  protocol: z.enum(['http', 'grpc']).default('http'),
  /** Request classes this edge carries. Empty or missing means "whatever the routing rules send". */
  classes: z.array(RequestClass).optional(),
});
export type DesignEdge = z.infer<typeof DesignEdge>;

export const Design = z.object({
  schemaVersion: z.literal(1).default(1),
  nodes: z.array(DesignNode).max(1000).default([]),
  edges: z.array(DesignEdge).max(4000).default([]),
  groups: z.array(Group).max(200).default([]),
});
export type Design = z.infer<typeof Design>;

export function emptyDesign(): Design {
  return { schemaVersion: 1, nodes: [], edges: [], groups: [] };
}
