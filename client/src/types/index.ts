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

export interface ClientConfig {
  count: number;
  protocol: 'http' | 'https' | 'ws';
}

export interface CdnConfig {
  provider: 'cloudflare' | 'cloudfront' | 'fastly' | 'custom';
  cachePolicy: 'aggressive' | 'moderate' | 'none';
  regions: string[];
}

export interface LoadBalancerConfig {
  algorithm: 'round-robin' | 'least-conn' | 'ip-hash';
  layer: 'L4' | 'L7';
  instanceCount: number;
}

export interface ApiGatewayConfig {
  auth: 'jwt' | 'api-key' | 'oauth' | 'none';
  rateLimit: number;
  protocol: 'http' | 'grpc' | 'graphql';
}

export interface ServiceConfig {
  name: string;
  language: 'node' | 'python' | 'go' | 'java' | 'custom';
  instanceCount: number;
  autoscaling: boolean;
}

export interface CacheConfig {
  engine: 'redis' | 'memcached' | 'custom';
  strategy: 'write-through' | 'write-back' | 'cache-aside';
  ttl: number;
  sizeMb: number;
}

export interface DatabaseConfig {
  engine: 'postgres' | 'mysql' | 'mongo' | 'cassandra' | 'dynamodb';
  shards: number;
  replicas: number;
  replicationMode: 'sync' | 'async';
  type: 'relational' | 'document' | 'wide-column' | 'kv';
}

export interface ObjectStorageConfig {
  provider: 's3' | 'gcs' | 'r2' | 'custom';
  accessPattern: 'public' | 'private' | 'signed-url';
  versioning: boolean;
}

export interface QueueConfig {
  engine: 'kafka' | 'rabbitmq' | 'sqs' | 'custom';
  pattern: 'pub-sub' | 'point-to-point';
  retentionHours: number;
  partitions: number;
}

export interface WorkerConfig {
  triggerType: 'queue' | 'cron' | 'event';
  concurrency: number;
  language: 'node' | 'python' | 'go' | 'custom';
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

export interface SystemEdgeData {
  protocol: null;
  pattern: null;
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
