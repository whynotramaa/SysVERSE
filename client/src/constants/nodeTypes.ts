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
      count: 1000,
      protocol: 'https'
    }
  },
  {
    type: 'cdn',
    label: 'CDN',
    category: 'Network',
    icon: CloudArrowDown,
    defaultConfig: {
      provider: 'cloudflare',
      cachePolicy: 'moderate',
      regions: []
    }
  },
  {
    type: 'load-balancer',
    label: 'Load Balancer',
    category: 'Network',
    icon: GitFork,
    defaultConfig: {
      algorithm: 'round-robin',
      layer: 'L7',
      instanceCount: 1
    }
  },
  {
    type: 'api-gateway',
    label: 'API Gateway',
    category: 'Network',
    icon: Funnel,
    defaultConfig: {
      auth: 'jwt',
      rateLimit: 1000,
      protocol: 'http'
    }
  },
  {
    type: 'service',
    label: 'Service',
    category: 'Compute',
    icon: Cube,
    defaultConfig: {
      name: 'service-a',
      language: 'node',
      instanceCount: 1,
      autoscaling: false
    }
  },
  {
    type: 'cache',
    label: 'Cache',
    category: 'Storage',
    icon: Lightning,
    defaultConfig: {
      engine: 'redis',
      strategy: 'cache-aside',
      ttl: 3600,
      sizeMb: 256
    }
  },
  {
    type: 'database',
    label: 'Database',
    category: 'Storage',
    icon: Database,
    defaultConfig: {
      engine: 'postgres',
      shards: 1,
      replicas: 0,
      replicationMode: 'async',
      type: 'relational'
    }
  },
  {
    type: 'object-storage',
    label: 'Object Storage',
    category: 'Storage',
    icon: HardDrive,
    defaultConfig: {
      provider: 's3',
      accessPattern: 'private',
      versioning: false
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
      triggerType: 'queue',
      concurrency: 1,
      language: 'node'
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
