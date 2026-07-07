import {
  Monitor,
  CloudArrowDown,
  GitFork,
  Funnel,
  Cube,
  Lightning,
  Database,
  HardDrive,
  Queue,
  Gear,
  Icon
} from 'phosphor-react';
import { NodeType, NodeConfig } from '../types';

export interface NodeTypeDefinition {
  type: NodeType;
  label: string;
  category: 'Frontend' | 'Network' | 'Compute' | 'Storage' | 'Async';
  icon: Icon;
  defaultConfig: NodeConfig;
}

export const NODE_TYPES_LIST: NodeTypeDefinition[] = [
  {
    type: 'client',
    label: 'Client',
    category: 'Frontend',
    icon: Monitor,
    defaultConfig: {
      protocol: 'https',
      mau: 50000,
      dau: 10000,
      avgSessionMin: 12,
      requestsPerUserPerDay: 50,
      avgPayloadKB: 2,
      staticAssetSizeKB: 800
    }
  },
  {
    type: 'cdn',
    label: 'CDN',
    category: 'Network',
    icon: CloudArrowDown,
    defaultConfig: {
      provider: 'cloudflare',
      monthlyBandwidthGB: 500,
      edgeRegions: 3,
      cacheHitRatioPct: 85,
      staticContentPct: 70,
      cachePolicy: 'moderate'
    }
  },
  {
    type: 'load-balancer',
    label: 'Load Balancer',
    category: 'Network',
    icon: GitFork,
    defaultConfig: {
      layer: 'L7',
      algorithm: 'round-robin',
      instanceCount: 1,
      requestsPerSec: 200,
      activeConnections: 5000,
      sslTermination: true,
      stickySessions: false,
      crossZone: false,
      region: 'us-east'
    }
  },
  {
    type: 'api-gateway',
    label: 'API Gateway',
    category: 'Network',
    icon: Funnel,
    defaultConfig: {
      auth: 'jwt',
      protocol: 'http',
      requestsPerMonthM: 10,
      rateLimit: 1000,
      caching: false,
      cacheSizeGB: 0.5,
      regions: 1
    }
  },
  {
    type: 'service',
    label: 'Service',
    category: 'Compute',
    icon: Cube,
    defaultConfig: {
      name: 'service-a',
      runtime: 'node',
      vcpu: 1,
      memoryGB: 2,
      instanceCount: 1,
      autoscaling: false,
      minInstances: 1,
      maxInstances: 4,
      avgRps: 100,
      expectedCpuPct: 50,
      expectedMemPct: 60,
      region: 'us-east',
      healthCheck: true,
      startupTimeSec: 15,
      environment: 'production'
    }
  },
  {
    type: 'cache',
    label: 'Cache',
    category: 'Storage',
    icon: Lightning,
    defaultConfig: {
      engine: 'redis',
      ramGB: 2,
      vcpu: 1,
      replicas: 0,
      evictionPolicy: 'lru',
      persistence: false,
      clusterMode: false,
      strategy: 'cache-aside',
      ttl: 3600
    }
  },
  {
    type: 'database',
    label: 'Database',
    category: 'Storage',
    icon: Database,
    defaultConfig: {
      engine: 'postgres',
      capacityPreset: '20',
      customCapacityGB: 200,
      computeSize: 'small',
      storageType: 'ssd',
      replicas: 0,
      shards: 1,
      multiRegion: false,
      replicationMode: 'async',
      backupFrequency: 'daily',
      backupRetentionDays: 7,
      encryption: true,
      autoScaling: false,
      expectedQps: 100,
      monthlyReadGB: 50,
      monthlyWriteGB: 10
    }
  },
  {
    type: 'object-storage',
    label: 'Object Storage',
    category: 'Storage',
    icon: HardDrive,
    defaultConfig: {
      provider: 's3',
      totalStorageGB: 100,
      monthlyUploadGB: 20,
      monthlyDownloadGB: 50,
      objectCountM: 1,
      versioning: false,
      lifecyclePolicy: false,
      multiRegion: false,
      accessPattern: 'private'
    }
  },
  {
    type: 'queue',
    label: 'Queue',
    category: 'Async',
    icon: Queue,
    defaultConfig: {
      engine: 'rabbitmq',
      pattern: 'pub-sub',
      messagesPerDayM: 1,
      avgMessageSizeKB: 4,
      fifo: false,
      dlq: false,
      retentionHours: 24,
      partitions: 1
    }
  },
  {
    type: 'worker',
    label: 'Worker',
    category: 'Async',
    icon: Gear,
    defaultConfig: {
      runtime: 'node',
      triggerType: 'queue',
      vcpu: 1,
      ramGB: 1,
      workerCount: 1,
      avgJobsPerMinute: 60,
      maxConcurrentJobs: 10
    }
  }
];

export const NODE_TYPES_MAP = NODE_TYPES_LIST.reduce<Record<NodeType, NodeTypeDefinition>>(
  (acc, def) => {
    acc[def.type] = def;
    return acc;
  },
  {} as Record<NodeType, NodeTypeDefinition>
);
