import { NodeType } from '../types';
import { COMPUTE_SIZES } from './pricing';

export type FieldType = 'select' | 'number' | 'boolean' | 'text';

export interface FieldOption {
  label: string;
  value: string | number;
}

export interface FieldDef {
  key: string;
  label: string;
  type: FieldType;
  options?: FieldOption[];
  min?: number;
  max?: number;
  step?: number;
  showIf?: (cfg: any) => boolean;
}

export interface SectionDef {
  title: string;
  defaultOpen?: boolean;
  fields: FieldDef[];
}

const REGION_OPTIONS: FieldOption[] = [
  { label: 'US East', value: 'us-east' },
  { label: 'US West', value: 'us-west' },
  { label: 'EU West', value: 'eu-west' },
  { label: 'AP South', value: 'ap-south' },
];

const VCPU_OPTIONS: FieldOption[] = [
  { label: '0.25 vCPU', value: 0.25 },
  { label: '0.5 vCPU', value: 0.5 },
  { label: '1 vCPU', value: 1 },
  { label: '2 vCPU', value: 2 },
  { label: '4 vCPU', value: 4 },
  { label: '8 vCPU', value: 8 },
];

const MEMORY_OPTIONS: FieldOption[] = [
  { label: '0.5 GB', value: 0.5 },
  { label: '1 GB', value: 1 },
  { label: '2 GB', value: 2 },
  { label: '4 GB', value: 4 },
  { label: '8 GB', value: 8 },
  { label: '16 GB', value: 16 },
];

const COMPUTE_SIZE_OPTIONS: FieldOption[] = (
  Object.entries(COMPUTE_SIZES) as [string, { label: string; vcpu: number; ramGB: number }][]
).map(([value, spec]) => ({
  value,
  label: `${spec.label} — ${spec.vcpu} vCPU / ${spec.ramGB} GB RAM`,
}));

export const CONFIG_SCHEMAS: Record<NodeType, SectionDef[]> = {
  client: [
    {
      title: 'Traffic',
      defaultOpen: true,
      fields: [
        { key: 'mau', label: 'Monthly Active Users', type: 'number', min: 0 },
        { key: 'dau', label: 'Daily Active Users', type: 'number', min: 0 },
        { key: 'requestsPerUserPerDay', label: 'Requests / User / Day', type: 'number', min: 0 },
      ],
    },
    {
      title: 'Advanced',
      fields: [
        { key: 'avgSessionMin', label: 'Avg Session (minutes)', type: 'number', min: 0 },
        { key: 'avgPayloadKB', label: 'Avg Payload (KB)', type: 'number', min: 0.1, step: 0.5 },
        { key: 'staticAssetSizeKB', label: 'Static Asset Size (KB)', type: 'number', min: 0 },
        {
          key: 'protocol', label: 'Protocol', type: 'select',
          options: [
            { label: 'HTTPS (Secure)', value: 'https' },
            { label: 'HTTP', value: 'http' },
            { label: 'WebSocket', value: 'ws' },
          ],
        },
      ],
    },
  ],

  cdn: [
    {
      title: 'Delivery',
      defaultOpen: true,
      fields: [
        {
          key: 'provider', label: 'Provider', type: 'select',
          options: [
            { label: 'Cloudflare', value: 'cloudflare' },
            { label: 'AWS CloudFront', value: 'cloudfront' },
            { label: 'Fastly', value: 'fastly' },
            { label: 'Custom', value: 'custom' },
          ],
        },
        { key: 'monthlyBandwidthGB', label: 'Monthly Bandwidth (GB)', type: 'number', min: 0 },
        { key: 'edgeRegions', label: 'Edge Regions', type: 'number', min: 1, max: 30 },
      ],
    },
    {
      title: 'Caching',
      fields: [
        { key: 'cacheHitRatioPct', label: 'Cache Hit Ratio (%)', type: 'number', min: 0, max: 100 },
        { key: 'staticContentPct', label: 'Static Content (%)', type: 'number', min: 0, max: 100 },
        {
          key: 'cachePolicy', label: 'Cache Policy', type: 'select',
          options: [
            { label: 'Aggressive', value: 'aggressive' },
            { label: 'Moderate', value: 'moderate' },
            { label: 'None', value: 'none' },
          ],
        },
      ],
    },
  ],

  'load-balancer': [
    {
      title: 'Basics',
      defaultOpen: true,
      fields: [
        {
          key: 'layer', label: 'Type', type: 'select',
          options: [
            { label: 'L7 (Application / HTTP)', value: 'L7' },
            { label: 'L4 (Network / TCP)', value: 'L4' },
          ],
        },
        {
          key: 'algorithm', label: 'Routing Algorithm', type: 'select',
          options: [
            { label: 'Round Robin', value: 'round-robin' },
            { label: 'Least Connections', value: 'least-conn' },
            { label: 'IP Hash', value: 'ip-hash' },
          ],
        },
        { key: 'instanceCount', label: 'Instances', type: 'number', min: 1 },
      ],
    },
    {
      title: 'Traffic',
      fields: [
        { key: 'requestsPerSec', label: 'Requests / Second', type: 'number', min: 0 },
        { key: 'activeConnections', label: 'Active Connections', type: 'number', min: 0 },
      ],
    },
    {
      title: 'Advanced',
      fields: [
        { key: 'sslTermination', label: 'SSL Termination', type: 'boolean' },
        { key: 'stickySessions', label: 'Sticky Sessions', type: 'boolean' },
        { key: 'crossZone', label: 'Cross-Zone Balancing', type: 'boolean' },
        { key: 'region', label: 'Region', type: 'select', options: REGION_OPTIONS },
      ],
    },
  ],

  'api-gateway': [
    {
      title: 'Basics',
      defaultOpen: true,
      fields: [
        { key: 'requestsPerMonthM', label: 'Requests / Month (millions)', type: 'number', min: 0 },
        {
          key: 'auth', label: 'Authentication', type: 'select',
          options: [
            { label: 'JWT Tokens', value: 'jwt' },
            { label: 'API Keys', value: 'api-key' },
            { label: 'OAuth 2.0', value: 'oauth' },
            { label: 'None (Public)', value: 'none' },
          ],
        },
        {
          key: 'protocol', label: 'Downstream Protocol', type: 'select',
          options: [
            { label: 'HTTP / JSON', value: 'http' },
            { label: 'gRPC / Protobuf', value: 'grpc' },
            { label: 'GraphQL', value: 'graphql' },
          ],
        },
      ],
    },
    {
      title: 'Advanced',
      fields: [
        { key: 'rateLimit', label: 'Rate Limit (req/sec)', type: 'number', min: 0 },
        { key: 'caching', label: 'Response Caching', type: 'boolean' },
        {
          key: 'cacheSizeGB', label: 'Cache Size (GB)', type: 'number', min: 0.5, step: 0.5,
          showIf: (cfg) => !!cfg.caching,
        },
        { key: 'regions', label: 'Deployed Regions', type: 'number', min: 1, max: 10 },
      ],
    },
  ],

  service: [
    {
      title: 'Compute',
      defaultOpen: true,
      fields: [
        {
          key: 'runtime', label: 'Runtime', type: 'select',
          options: [
            { label: 'Node.js', value: 'node' },
            { label: 'Python', value: 'python' },
            { label: 'Go', value: 'go' },
            { label: 'Java', value: 'java' },
            { label: 'Rust', value: 'rust' },
            { label: 'Custom Binary', value: 'custom' },
          ],
        },
        { key: 'vcpu', label: 'CPU', type: 'select', options: VCPU_OPTIONS },
        { key: 'memoryGB', label: 'Memory', type: 'select', options: MEMORY_OPTIONS },
        { key: 'instanceCount', label: 'Instances', type: 'number', min: 1 },
      ],
    },
    {
      title: 'Scaling & Load',
      fields: [
        { key: 'autoscaling', label: 'Auto Scaling', type: 'boolean' },
        {
          key: 'minInstances', label: 'Min Instances', type: 'number', min: 1,
          showIf: (cfg) => !!cfg.autoscaling,
        },
        {
          key: 'maxInstances', label: 'Max Instances', type: 'number', min: 1,
          showIf: (cfg) => !!cfg.autoscaling,
        },
        { key: 'avgRps', label: 'Avg Requests / Second', type: 'number', min: 0 },
        { key: 'expectedCpuPct', label: 'Expected CPU Usage (%)', type: 'number', min: 0, max: 100 },
        { key: 'expectedMemPct', label: 'Expected Memory Usage (%)', type: 'number', min: 0, max: 100 },
      ],
    },
    {
      title: 'Advanced',
      fields: [
        { key: 'name', label: 'Service Endpoint', type: 'text' },
        { key: 'region', label: 'Region', type: 'select', options: REGION_OPTIONS },
        {
          key: 'environment', label: 'Environment', type: 'select',
          options: [
            { label: 'Production (24/7)', value: 'production' },
            { label: 'Staging (~50% uptime)', value: 'staging' },
            { label: 'Development (~25% uptime)', value: 'development' },
          ],
        },
        { key: 'healthCheck', label: 'Health Checks', type: 'boolean' },
        { key: 'startupTimeSec', label: 'Startup Time (sec)', type: 'number', min: 0 },
      ],
    },
  ],

  cache: [
    {
      title: 'Basics',
      defaultOpen: true,
      fields: [
        {
          key: 'engine', label: 'Engine', type: 'select',
          options: [
            { label: 'Redis', value: 'redis' },
            { label: 'Memcached', value: 'memcached' },
          ],
        },
        {
          key: 'ramGB', label: 'RAM', type: 'select',
          options: [1, 2, 4, 8, 16, 32].map((v) => ({ label: `${v} GB`, value: v })),
        },
        { key: 'vcpu', label: 'CPU', type: 'select', options: VCPU_OPTIONS },
        { key: 'replicas', label: 'Replicas', type: 'number', min: 0, max: 5 },
      ],
    },
    {
      title: 'Behavior',
      fields: [
        {
          key: 'evictionPolicy', label: 'Eviction Policy', type: 'select',
          options: [
            { label: 'LRU (Least Recently Used)', value: 'lru' },
            { label: 'LFU (Least Frequently Used)', value: 'lfu' },
            { label: 'TTL-Based', value: 'ttl' },
            { label: 'Random', value: 'random' },
          ],
        },
        {
          key: 'persistence', label: 'Persistence (AOF)', type: 'boolean',
          showIf: (cfg) => cfg.engine === 'redis',
        },
        { key: 'clusterMode', label: 'Cluster Mode', type: 'boolean' },
        {
          key: 'strategy', label: 'Caching Strategy', type: 'select',
          options: [
            { label: 'Cache Aside', value: 'cache-aside' },
            { label: 'Write Through', value: 'write-through' },
            { label: 'Write Back', value: 'write-back' },
          ],
        },
        { key: 'ttl', label: 'Default TTL (seconds)', type: 'number', min: 0 },
      ],
    },
  ],

  database: [
    {
      title: 'Engine & Capacity',
      defaultOpen: true,
      fields: [
        {
          key: 'engine', label: 'Database Engine', type: 'select',
          options: [
            { label: 'PostgreSQL', value: 'postgres' },
            { label: 'MySQL', value: 'mysql' },
            { label: 'MongoDB', value: 'mongo' },
            { label: 'Redis', value: 'redis' },
            { label: 'Cassandra', value: 'cassandra' },
            { label: 'DynamoDB (serverless)', value: 'dynamodb' },
          ],
        },
        {
          key: 'capacityPreset', label: 'Capacity', type: 'select',
          options: [
            { label: '1 GB', value: '1' },
            { label: '5 GB', value: '5' },
            { label: '10 GB', value: '10' },
            { label: '20 GB', value: '20' },
            { label: '50 GB', value: '50' },
            { label: '100 GB', value: '100' },
            { label: 'Custom…', value: 'custom' },
          ],
        },
        {
          key: 'customCapacityGB', label: 'Custom Capacity (GB)', type: 'number', min: 1,
          showIf: (cfg) => cfg.capacityPreset === 'custom',
        },
        {
          key: 'computeSize', label: 'Compute Size', type: 'select', options: COMPUTE_SIZE_OPTIONS,
          showIf: (cfg) => cfg.engine !== 'dynamodb',
        },
        {
          key: 'storageType', label: 'Storage Type', type: 'select',
          options: [
            { label: 'HDD (magnetic)', value: 'hdd' },
            { label: 'SSD (general purpose)', value: 'ssd' },
            { label: 'NVMe (high performance)', value: 'nvme' },
          ],
          showIf: (cfg) => cfg.engine !== 'dynamodb',
        },
      ],
    },
    {
      title: 'Scaling & HA',
      fields: [
        { key: 'replicas', label: 'Read Replicas', type: 'number', min: 0, max: 10 },
        { key: 'shards', label: 'Shards', type: 'number', min: 1, max: 64 },
        { key: 'multiRegion', label: 'Multi-Region', type: 'boolean' },
        {
          key: 'replicationMode', label: 'Replication Mode', type: 'select',
          options: [
            { label: 'Asynchronous', value: 'async' },
            { label: 'Synchronous', value: 'sync' },
          ],
        },
        { key: 'autoScaling', label: 'Auto Scaling', type: 'boolean' },
      ],
    },
    {
      title: 'Backups & Security',
      fields: [
        {
          key: 'backupFrequency', label: 'Backup Frequency', type: 'select',
          options: [
            { label: 'None', value: 'none' },
            { label: 'Daily', value: 'daily' },
            { label: 'Hourly', value: 'hourly' },
            { label: 'Continuous (PITR)', value: 'continuous' },
          ],
        },
        {
          key: 'backupRetentionDays', label: 'Backup Retention (days)', type: 'number', min: 1, max: 365,
          showIf: (cfg) => cfg.backupFrequency === 'daily' || cfg.backupFrequency === 'hourly',
        },
        { key: 'encryption', label: 'Encryption at Rest', type: 'boolean' },
      ],
    },
    {
      title: 'Workload',
      fields: [
        { key: 'expectedQps', label: 'Expected Queries / Second', type: 'number', min: 0 },
        { key: 'monthlyReadGB', label: 'Monthly Data Read (GB)', type: 'number', min: 0 },
        { key: 'monthlyWriteGB', label: 'Monthly Data Write (GB)', type: 'number', min: 0 },
      ],
    },
  ],

  'object-storage': [
    {
      title: 'Storage',
      defaultOpen: true,
      fields: [
        {
          key: 'provider', label: 'Provider', type: 'select',
          options: [
            { label: 'AWS S3', value: 's3' },
            { label: 'Google Cloud Storage', value: 'gcs' },
            { label: 'Cloudflare R2', value: 'r2' },
            { label: 'Custom / MinIO', value: 'custom' },
          ],
        },
        { key: 'totalStorageGB', label: 'Total Storage (GB)', type: 'number', min: 0 },
        { key: 'objectCountM', label: 'Objects (millions)', type: 'number', min: 0, step: 0.1 },
      ],
    },
    {
      title: 'Transfer',
      fields: [
        { key: 'monthlyUploadGB', label: 'Monthly Upload (GB)', type: 'number', min: 0 },
        { key: 'monthlyDownloadGB', label: 'Monthly Download (GB)', type: 'number', min: 0 },
      ],
    },
    {
      title: 'Advanced',
      fields: [
        { key: 'versioning', label: 'Versioning', type: 'boolean' },
        { key: 'lifecyclePolicy', label: 'Lifecycle Policy', type: 'boolean' },
        { key: 'multiRegion', label: 'Multi-Region', type: 'boolean' },
        {
          key: 'accessPattern', label: 'Access Pattern', type: 'select',
          options: [
            { label: 'Private (Internal)', value: 'private' },
            { label: 'Public Read', value: 'public' },
            { label: 'Signed URLs', value: 'signed-url' },
          ],
        },
      ],
    },
  ],

  queue: [
    {
      title: 'Basics',
      defaultOpen: true,
      fields: [
        {
          key: 'engine', label: 'Queue Type', type: 'select',
          options: [
            { label: 'RabbitMQ', value: 'rabbitmq' },
            { label: 'Apache Kafka', value: 'kafka' },
            { label: 'AWS SQS', value: 'sqs' },
            { label: 'GCP Pub/Sub', value: 'pubsub' },
            { label: 'Custom Broker', value: 'custom' },
          ],
        },
        { key: 'messagesPerDayM', label: 'Messages / Day (millions)', type: 'number', min: 0, step: 0.1 },
        { key: 'avgMessageSizeKB', label: 'Avg Message Size (KB)', type: 'number', min: 0.1, step: 0.5 },
      ],
    },
    {
      title: 'Advanced',
      fields: [
        { key: 'fifo', label: 'FIFO Ordering', type: 'boolean' },
        { key: 'dlq', label: 'Dead-Letter Queue', type: 'boolean' },
        {
          key: 'pattern', label: 'Messaging Pattern', type: 'select',
          options: [
            { label: 'Publish / Subscribe', value: 'pub-sub' },
            { label: 'Point-to-Point', value: 'point-to-point' },
          ],
        },
        { key: 'retentionHours', label: 'Retention (hours)', type: 'number', min: 1 },
        { key: 'partitions', label: 'Partitions / Queues', type: 'number', min: 1 },
      ],
    },
  ],

  worker: [
    {
      title: 'Compute',
      defaultOpen: true,
      fields: [
        {
          key: 'runtime', label: 'Runtime', type: 'select',
          options: [
            { label: 'Node.js', value: 'node' },
            { label: 'Python', value: 'python' },
            { label: 'Go', value: 'go' },
            { label: 'Custom Binary', value: 'custom' },
          ],
        },
        { key: 'vcpu', label: 'CPU', type: 'select', options: VCPU_OPTIONS },
        { key: 'ramGB', label: 'RAM', type: 'select', options: MEMORY_OPTIONS },
        { key: 'workerCount', label: 'Number of Workers', type: 'number', min: 1 },
      ],
    },
    {
      title: 'Workload',
      fields: [
        {
          key: 'triggerType', label: 'Trigger Type', type: 'select',
          options: [
            { label: 'Message Queue', value: 'queue' },
            { label: 'Cron Schedule', value: 'cron' },
            { label: 'Event Bridge', value: 'event' },
          ],
        },
        { key: 'avgJobsPerMinute', label: 'Avg Jobs / Minute', type: 'number', min: 0 },
        { key: 'maxConcurrentJobs', label: 'Max Concurrent Jobs', type: 'number', min: 1 },
      ],
    },
  ],
};
