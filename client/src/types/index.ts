import type { Node, Edge } from 'reactflow';

export type NodeType =
  | 'client'
  | 'cdn'
  | 'load-balancer'
  | 'api-gateway'
  | 'service'
  | 'cache'
  | 'database'
  | 'object-storage'
  | 'queue'
  | 'worker';

export type ComputeSize = 'shared' | 'small' | 'medium' | 'large' | 'xl';
export type StorageType = 'hdd' | 'ssd' | 'nvme';
export type Region = 'us-east' | 'us-west' | 'eu-west' | 'ap-south';
export type Environment = 'production' | 'staging' | 'development';

export interface ClientConfig {
  protocol: 'http' | 'https' | 'ws';
  mau: number;
  dau: number;
  avgSessionMin: number;
  requestsPerUserPerDay: number;
  avgPayloadKB: number;
  staticAssetSizeKB: number;
}

export interface CdnConfig {
  provider: 'cloudflare' | 'cloudfront' | 'fastly' | 'custom';
  monthlyBandwidthGB: number;
  edgeRegions: number;
  cacheHitRatioPct: number;
  staticContentPct: number;
  cachePolicy: 'aggressive' | 'moderate' | 'none';
}

export interface LoadBalancerConfig {
  layer: 'L4' | 'L7';
  algorithm: 'round-robin' | 'least-conn' | 'ip-hash';
  instanceCount: number;
  requestsPerSec: number;
  activeConnections: number;
  sslTermination: boolean;
  stickySessions: boolean;
  crossZone: boolean;
  region: Region;
}

export interface ApiGatewayConfig {
  auth: 'jwt' | 'api-key' | 'oauth' | 'none';
  protocol: 'http' | 'grpc' | 'graphql';
  requestsPerMonthM: number;
  rateLimit: number;
  caching: boolean;
  cacheSizeGB: number;
  regions: number;
}

export interface ServiceConfig {
  name: string;
  runtime: 'node' | 'python' | 'go' | 'java' | 'rust' | 'custom';
  vcpu: number;
  memoryGB: number;
  instanceCount: number;
  autoscaling: boolean;
  minInstances: number;
  maxInstances: number;
  avgRps: number;
  expectedCpuPct: number;
  expectedMemPct: number;
  region: Region;
  healthCheck: boolean;
  startupTimeSec: number;
  environment: Environment;
}

export interface CacheConfig {
  engine: 'redis' | 'memcached';
  ramGB: number;
  vcpu: number;
  replicas: number;
  evictionPolicy: 'lru' | 'lfu' | 'ttl' | 'random';
  persistence: boolean;
  clusterMode: boolean;
  strategy: 'write-through' | 'write-back' | 'cache-aside';
  ttl: number;
}

export type DbCapacityPreset = '1' | '5' | '10' | '20' | '50' | '100' | 'custom';

export interface DatabaseConfig {
  engine: 'postgres' | 'mysql' | 'mongo' | 'redis' | 'cassandra' | 'dynamodb';
  capacityPreset: DbCapacityPreset;
  customCapacityGB: number;
  computeSize: ComputeSize;
  storageType: StorageType;
  replicas: number;
  shards: number;
  multiRegion: boolean;
  replicationMode: 'sync' | 'async';
  backupFrequency: 'none' | 'daily' | 'hourly' | 'continuous';
  backupRetentionDays: number;
  encryption: boolean;
  autoScaling: boolean;
  expectedQps: number;
  monthlyReadGB: number;
  monthlyWriteGB: number;
}

export interface ObjectStorageConfig {
  provider: 's3' | 'gcs' | 'r2' | 'custom';
  totalStorageGB: number;
  monthlyUploadGB: number;
  monthlyDownloadGB: number;
  objectCountM: number;
  versioning: boolean;
  lifecyclePolicy: boolean;
  multiRegion: boolean;
  accessPattern: 'public' | 'private' | 'signed-url';
}

export interface QueueConfig {
  engine: 'kafka' | 'rabbitmq' | 'sqs' | 'pubsub' | 'custom';
  pattern: 'pub-sub' | 'point-to-point';
  messagesPerDayM: number;
  avgMessageSizeKB: number;
  fifo: boolean;
  dlq: boolean;
  retentionHours: number;
  partitions: number;
}

export interface WorkerConfig {
  runtime: 'node' | 'python' | 'go' | 'custom';
  triggerType: 'queue' | 'cron' | 'event';
  vcpu: number;
  ramGB: number;
  workerCount: number;
  avgJobsPerMinute: number;
  maxConcurrentJobs: number;
}

export interface NodeConfigMap {
  client: ClientConfig;
  cdn: CdnConfig;
  'load-balancer': LoadBalancerConfig;
  'api-gateway': ApiGatewayConfig;
  service: ServiceConfig;
  cache: CacheConfig;
  database: DatabaseConfig;
  'object-storage': ObjectStorageConfig;
  queue: QueueConfig;
  worker: WorkerConfig;
}

export type NodeConfig = NodeConfigMap[NodeType];

export interface SystemNodeData {
  nodeType: NodeType;
  label: string;
  config: NodeConfig;
}

export type EdgeProtocol = 'http' | 'https' | 'grpc' | 'graphql' | 'ws' | 'tcp' | 'pub-sub' | 'amqp';
export type EdgePattern = 'sync' | 'async' | 'pub-sub' | 'queue-push';

export interface SystemEdgeData {
  protocol: EdgeProtocol | null;
  pattern: EdgePattern | null;
  animated: boolean;
}

export type SystemNode = Node<SystemNodeData>;
export type SystemEdge = Edge<SystemEdgeData>;

export interface User {
  _id: string;
  email: string;
  name: string;
  createdAt: string;
}

export interface ArchitectureSummary {
  _id: string;
  title: string;
  createdAt: string;
  updatedAt: string;
}

export interface Architecture extends ArchitectureSummary {
  userId: string;
  nodes: SystemNode[];
  edges: SystemEdge[];
}
