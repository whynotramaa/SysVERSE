import {
  SystemNode,
  SystemEdge,
  NodeType,
  ComputeSize,
  CdnConfig,
  LoadBalancerConfig,
  ApiGatewayConfig,
  ServiceConfig,
  CacheConfig,
  DatabaseConfig,
  ObjectStorageConfig,
  QueueConfig,
  WorkerConfig,
} from '../types';
import { NODE_TYPES_MAP } from './nodeTypes';

// ---------------------------------------------------------------------------
// Pricing primitives (internally consistent, loosely modeled on AWS/GCP rates)
// ---------------------------------------------------------------------------

export const HOURS_PER_MONTH = 730;
export const SECONDS_PER_MONTH = 2_628_000;

export const PRICING = {
  vcpuPerMonth: 15.5, // ~$0.0212 per vCPU-hour
  ramPerGBMonth: 3.4, // ~$0.0047 per GB-hour
  storagePerGBMonth: { hdd: 0.045, ssd: 0.115, nvme: 0.19 } as Record<string, number>,
  backupPerGBMonth: 0.021,
  egressPerGB: 0.09,
  interZonePerGB: 0.01,
  cdnPerGB: 0.085,
  cdnOriginFetchPerGB: 0.02,
  gatewayPerMillionReq: 3.5,
  gatewayCachePerGBMonth: 14.6, // $0.02 per GB-hour
  lbHourly: { L4: 0.0225, L7: 0.0252 } as Record<string, number>,
  lbPerLCUHour: 0.008,
  cacheRamPerGBMonth: 9.1,
  queuePerMillionMsg: 0.4,
  queueBrokerPerPartitionMonth: 7.3,
  objectStoragePerGBMonth: 0.023,
  objectRequestsPerMillion: 0.4,
  dynamoReadPerMillion: 0.25,
  dynamoWritePerMillion: 1.25,
  dynamoStoragePerGB: 0.25,
};

export const COMPUTE_SIZES: Record<ComputeSize, { label: string; vcpu: number; ramGB: number }> = {
  shared: { label: 'Shared', vcpu: 0.5, ramGB: 1 },
  small: { label: 'Small', vcpu: 1, ramGB: 2 },
  medium: { label: 'Medium', vcpu: 2, ramGB: 4 },
  large: { label: 'Large', vcpu: 4, ramGB: 8 },
  xl: { label: 'XL', vcpu: 8, ramGB: 16 },
};

const DB_ENGINE_MULTIPLIER: Record<string, number> = {
  postgres: 1.0,
  mysql: 0.95,
  mongo: 1.1,
  redis: 1.15,
  cassandra: 1.2,
  dynamodb: 1.0,
};

const ENVIRONMENT_HOURS_FACTOR: Record<string, number> = {
  production: 1.0, // 730 h/month
  staging: 0.5,
  development: 0.25,
};

// ---------------------------------------------------------------------------
// Cost report types
// ---------------------------------------------------------------------------

export interface CostLineItem {
  label: string;
  cost: number;
}

export interface NodeCostBreakdown {
  nodeId: string;
  nodeType: NodeType;
  label: string;
  items: CostLineItem[];
  total: number;
}

export interface ArchitectureCostReport {
  nodes: NodeCostBreakdown[];
  network: CostLineItem[];
  networkTotal: number;
  categoryTotals: CostLineItem[];
  grandTotal: number;
}

export interface EdgeMetrics {
  rps: number;
  monthlyGB: number;
  latencyMs: number;
  monthlyRequestsM: number;
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/** Merge saved config over the node type's defaults so legacy nodes keep working. */
export function getNodeConfig(node: SystemNode): any {
  const def = NODE_TYPES_MAP[node.data.nodeType];
  return { ...(def ? (def.defaultConfig as any) : {}), ...((node.data.config as any) || {}) };
}

export function effectiveDbCapacityGB(cfg: DatabaseConfig): number {
  if (cfg.capacityPreset === 'custom') return Math.max(1, cfg.customCapacityGB || 1);
  return parseInt(cfg.capacityPreset, 10) || 20;
}

const round2 = (n: number) => Math.round(n * 100) / 100;

function item(label: string, cost: number): CostLineItem {
  return { label, cost: round2(cost) };
}

// ---------------------------------------------------------------------------
// Per-node cost calculators
// ---------------------------------------------------------------------------

function databaseCost(cfg: DatabaseConfig): CostLineItem[] {
  const items: CostLineItem[] = [];
  const capacity = effectiveDbCapacityGB(cfg);
  const shards = Math.max(1, cfg.shards || 1);
  const replicas = Math.max(0, cfg.replicas || 0);
  const engineMult = DB_ENGINE_MULTIPLIER[cfg.engine] ?? 1;

  if (cfg.engine === 'dynamodb') {
    // Serverless: priced per request unit + storage, no provisioned compute
    const monthlyReqM = ((cfg.expectedQps || 0) * SECONDS_PER_MONTH) / 1_000_000;
    const readM = monthlyReqM * 0.8;
    const writeM = monthlyReqM * 0.2;
    items.push(item(`On-Demand Reads (${readM.toFixed(1)}M)`, readM * PRICING.dynamoReadPerMillion));
    items.push(item(`On-Demand Writes (${writeM.toFixed(1)}M)`, writeM * PRICING.dynamoWritePerMillion));
    items.push(item(`Storage (${capacity} GB)`, capacity * PRICING.dynamoStoragePerGB));
    if (cfg.backupFrequency !== 'none') {
      items.push(item('Point-in-Time Recovery', capacity * 0.2));
    }
  } else {
    const size = COMPUTE_SIZES[cfg.computeSize] || COMPUTE_SIZES.small;
    const computeUnit =
      (size.vcpu * PRICING.vcpuPerMonth + size.ramGB * PRICING.ramPerGBMonth) * engineMult;
    const storageRate = PRICING.storagePerGBMonth[cfg.storageType] ?? PRICING.storagePerGBMonth.ssd;
    const storageNodes = shards * (1 + replicas);

    items.push(
      item(
        `Compute ${size.label} (${size.vcpu} vCPU, ${size.ramGB} GB)${shards > 1 ? ` × ${shards} shards` : ''}`,
        computeUnit * shards
      )
    );
    if (replicas > 0) {
      items.push(item(`Read Replicas × ${replicas}`, computeUnit * shards * replicas));
    }
    items.push(
      item(
        `Storage (${capacity} GB ${cfg.storageType.toUpperCase()}${storageNodes > 1 ? ` × ${storageNodes} nodes` : ''})`,
        capacity * storageRate * storageNodes
      )
    );

    if (cfg.backupFrequency !== 'none') {
      const retention = Math.max(1, cfg.backupRetentionDays || 7);
      const backupGB =
        cfg.backupFrequency === 'continuous'
          ? capacity * shards * 3
          : capacity * shards * retention * (cfg.backupFrequency === 'hourly' ? 0.5 : 0.12);
      const freqLabel =
        cfg.backupFrequency === 'continuous'
          ? 'PITR'
          : `${cfg.backupFrequency}, ${retention}d retention`;
      items.push(item(`Backups (${freqLabel})`, backupGB * PRICING.backupPerGBMonth));
    }
  }

  const transferGB = (cfg.monthlyReadGB || 0) + (cfg.monthlyWriteGB || 0);
  if (transferGB > 0) {
    const crossRegion = cfg.multiRegion ? (cfg.monthlyWriteGB || 0) * PRICING.egressPerGB : 0;
    items.push(item(`Data Transfer (${transferGB} GB)`, transferGB * PRICING.interZonePerGB + crossRegion));
  }

  const subtotal = items.reduce((s, i) => s + i.cost, 0);
  if (cfg.multiRegion && cfg.engine !== 'dynamodb') {
    items.push(item('Multi-Region Standby', subtotal * 0.8));
  }
  if (cfg.autoScaling) {
    items.push(item('Auto-Scaling Headroom (10%)', subtotal * 0.1));
  }
  return items;
}

function serviceCost(cfg: ServiceConfig): CostLineItem[] {
  const items: CostLineItem[] = [];
  const count = Math.max(1, cfg.instanceCount || 1);
  const vcpu = cfg.vcpu || 1;
  const mem = cfg.memoryGB || 1;
  const hoursFactor = ENVIRONMENT_HOURS_FACTOR[cfg.environment] ?? 1;
  const suffix = count > 1 ? ` × ${count} inst` : '';

  items.push(item(`CPU (${vcpu} vCPU${suffix})`, vcpu * PRICING.vcpuPerMonth * count * hoursFactor));
  items.push(item(`Memory (${mem} GB${suffix})`, mem * PRICING.ramPerGBMonth * count * hoursFactor));

  if (cfg.autoscaling) {
    const headroom = Math.max(0, (cfg.maxInstances || count) - count);
    if (headroom > 0) {
      const perInstance = vcpu * PRICING.vcpuPerMonth + mem * PRICING.ramPerGBMonth;
      items.push(item(`Auto-Scaling Reserve (up to ${cfg.maxInstances})`, perInstance * headroom * 0.15 * hoursFactor));
    }
  }
  if (cfg.healthCheck) {
    items.push(item('Health Checks', 0.75 * count));
  }
  if (hoursFactor < 1) {
    items.push(item(`Runtime: ${Math.round(HOURS_PER_MONTH * hoursFactor)} h/mo (${cfg.environment})`, 0));
  }
  return items;
}

function loadBalancerCost(cfg: LoadBalancerConfig): CostLineItem[] {
  const items: CostLineItem[] = [];
  const count = Math.max(1, cfg.instanceCount || 1);
  const hourly = PRICING.lbHourly[cfg.layer] ?? PRICING.lbHourly.L7;
  items.push(item(`Base (${cfg.layer}${count > 1 ? ` × ${count}` : ''})`, hourly * HOURS_PER_MONTH * count));

  const rps = cfg.requestsPerSec || 0;
  const conns = cfg.activeConnections || 0;
  const lcus = Math.max(rps / 100, conns / 3000, 1);
  items.push(item(`Capacity Units (${rps} rps, ${conns} conns)`, lcus * PRICING.lbPerLCUHour * HOURS_PER_MONTH));

  if (cfg.sslTermination) {
    const subtotal = items.reduce((s, i) => s + i.cost, 0);
    items.push(item('SSL Termination (5%)', subtotal * 0.05));
  }
  if (cfg.crossZone) {
    const monthlyGB = (rps * 2 * SECONDS_PER_MONTH) / 1_048_576; // ~2 KB per request
    items.push(item('Cross-Zone Transfer', monthlyGB * PRICING.interZonePerGB));
  }
  return items;
}

function cdnCost(cfg: CdnConfig): CostLineItem[] {
  const items: CostLineItem[] = [];
  const bw = cfg.monthlyBandwidthGB || 0;
  const regions = Math.max(1, cfg.edgeRegions || 1);
  const hitRatio = Math.min(100, Math.max(0, cfg.cacheHitRatioPct ?? 85)) / 100;
  const regionMult = 1 + 0.04 * (regions - 1);

  items.push(item(`Data Transfer (${bw} GB × ${regions} regions)`, bw * PRICING.cdnPerGB * regionMult));
  const originGB = bw * (1 - hitRatio);
  if (originGB > 0) {
    items.push(item(`Origin Fetch (${Math.round((1 - hitRatio) * 100)}% miss)`, originGB * PRICING.cdnOriginFetchPerGB));
  }
  return items;
}

function apiGatewayCost(cfg: ApiGatewayConfig): CostLineItem[] {
  const items: CostLineItem[] = [];
  const reqM = cfg.requestsPerMonthM || 0;
  // Tiered: first 300M at full rate, remainder at 80%
  const tier1 = Math.min(reqM, 300);
  const tier2 = Math.max(0, reqM - 300);
  const requestCost = tier1 * PRICING.gatewayPerMillionReq + tier2 * PRICING.gatewayPerMillionReq * 0.8;
  items.push(item(`API Requests (${reqM}M/mo)`, requestCost));

  if (cfg.caching) {
    const cacheGB = cfg.cacheSizeGB || 0.5;
    items.push(item(`Response Cache (${cacheGB} GB)`, cacheGB * PRICING.gatewayCachePerGBMonth));
  }
  const regions = Math.max(1, cfg.regions || 1);
  if (regions > 1) {
    items.push(item(`Multi-Region Deployments × ${regions - 1}`, requestCost * 0.9 * (regions - 1)));
  }
  return items;
}

function cacheCost(cfg: CacheConfig): CostLineItem[] {
  const items: CostLineItem[] = [];
  const ram = cfg.ramGB || 1;
  const replicas = Math.max(0, cfg.replicas || 0);
  items.push(item(`Memory (${ram} GB ${cfg.engine})`, ram * PRICING.cacheRamPerGBMonth));
  if (replicas > 0) {
    items.push(item(`Replicas × ${replicas}`, ram * PRICING.cacheRamPerGBMonth * replicas));
  }
  if (cfg.persistence && cfg.engine === 'redis') {
    items.push(item('Persistence (AOF)', ram * PRICING.cacheRamPerGBMonth * 0.2));
  }
  if (cfg.clusterMode) {
    const subtotal = items.reduce((s, i) => s + i.cost, 0);
    items.push(item('Cluster Mode (10%)', subtotal * 0.1));
  }
  return items;
}

function objectStorageCost(cfg: ObjectStorageConfig): CostLineItem[] {
  const items: CostLineItem[] = [];
  const storage = cfg.totalStorageGB || 0;
  const versionMult = cfg.versioning ? 1.4 : 1;
  const lifecycleMult = cfg.lifecyclePolicy ? 0.8 : 1;
  const tags = [
    cfg.versioning ? 'versioned' : '',
    cfg.lifecyclePolicy ? 'lifecycle' : '',
  ].filter(Boolean);
  items.push(
    item(
      `Storage (${storage} GB${tags.length ? `, ${tags.join(' + ')}` : ''})`,
      storage * PRICING.objectStoragePerGBMonth * versionMult * lifecycleMult
    )
  );
  const download = cfg.monthlyDownloadGB || 0;
  if (download > 0) {
    items.push(item(`Egress (${download} GB)`, download * PRICING.egressPerGB));
  }
  const objM = cfg.objectCountM || 0;
  if (objM > 0) {
    items.push(item(`Requests (~${objM}M objects)`, objM * PRICING.objectRequestsPerMillion));
  }
  if (cfg.multiRegion) {
    const upload = cfg.monthlyUploadGB || 0;
    items.push(
      item(
        'Cross-Region Replication',
        storage * PRICING.objectStoragePerGBMonth + upload * PRICING.interZonePerGB * 2
      )
    );
  }
  return items;
}

function queueCost(cfg: QueueConfig): CostLineItem[] {
  const items: CostLineItem[] = [];
  const monthlyM = (cfg.messagesPerDayM || 0) * 30;
  const fifoMult = cfg.fifo ? 1.25 : 1;
  const isBrokered = cfg.engine === 'kafka' || cfg.engine === 'rabbitmq';

  if (isBrokered) {
    const partitions = Math.max(1, cfg.partitions || 1);
    items.push(item(`Brokers (${partitions} partitions)`, partitions * PRICING.queueBrokerPerPartitionMonth));
    items.push(item(`Throughput (${monthlyM.toFixed(0)}M msgs)`, monthlyM * PRICING.queuePerMillionMsg * 0.25 * fifoMult));
  } else {
    items.push(item(`Messages (${monthlyM.toFixed(0)}M${cfg.fifo ? ', FIFO' : ''})`, monthlyM * PRICING.queuePerMillionMsg * fifoMult));
  }

  const bandwidthGB = (monthlyM * 1_000_000 * (cfg.avgMessageSizeKB || 1)) / 1_048_576;
  if (bandwidthGB > 0.5) {
    items.push(item(`Payload Transfer (${bandwidthGB.toFixed(1)} GB)`, bandwidthGB * PRICING.interZonePerGB));
  }
  if (cfg.dlq) {
    const subtotal = items.reduce((s, i) => s + i.cost, 0);
    items.push(item('Dead-Letter Queue (10%)', subtotal * 0.1));
  }
  return items;
}

function workerCost(cfg: WorkerConfig): CostLineItem[] {
  const items: CostLineItem[] = [];
  const count = Math.max(1, cfg.workerCount || 1);
  const vcpu = cfg.vcpu || 1;
  const ram = cfg.ramGB || 1;
  // Utilization estimate: assume ~10s jobs, capacity = maxConcurrent × 6 jobs/min
  const capacity = Math.max(1, (cfg.maxConcurrentJobs || 1) * 6);
  const utilization = Math.min(1, Math.max(0.15, (cfg.avgJobsPerMinute || 0) / capacity));
  const billedHours = Math.round(HOURS_PER_MONTH * utilization);
  const perWorker = vcpu * PRICING.vcpuPerMonth + ram * PRICING.ramPerGBMonth;
  items.push(
    item(
      `Compute (${vcpu} vCPU, ${ram} GB × ${count} workers, ~${billedHours} h)`,
      perWorker * count * utilization
    )
  );
  return items;
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

export function calculateNodeCost(node: SystemNode): NodeCostBreakdown {
  const cfg = getNodeConfig(node);
  let items: CostLineItem[] = [];

  switch (node.data.nodeType) {
    case 'database': items = databaseCost(cfg); break;
    case 'service': items = serviceCost(cfg); break;
    case 'load-balancer': items = loadBalancerCost(cfg); break;
    case 'cdn': items = cdnCost(cfg); break;
    case 'api-gateway': items = apiGatewayCost(cfg); break;
    case 'cache': items = cacheCost(cfg); break;
    case 'object-storage': items = objectStorageCost(cfg); break;
    case 'queue': items = queueCost(cfg); break;
    case 'worker': items = workerCost(cfg); break;
    case 'client': items = []; break; // users, not billed infrastructure
  }

  return {
    nodeId: node.id,
    nodeType: node.data.nodeType,
    label: node.data.label,
    items,
    total: round2(items.reduce((s, i) => s + i.cost, 0)),
  };
}

const CATEGORY_LABELS: Record<NodeType, string> = {
  client: 'Clients',
  cdn: 'CDN',
  'load-balancer': 'Load Balancers',
  'api-gateway': 'API Gateways',
  service: 'Services',
  cache: 'Caches',
  database: 'Databases',
  'object-storage': 'Object Storage',
  queue: 'Queues',
  worker: 'Workers',
};

export function calculateArchitectureCost(
  nodes: SystemNode[],
  edges: SystemEdge[]
): ArchitectureCostReport {
  const nodeBreakdowns = nodes.map(calculateNodeCost).filter((b) => b.items.length > 0);

  // Network transfer between connected components
  const metrics = computeEdgeMetrics(nodes, edges);
  let totalEdgeGB = 0;
  metrics.forEach((m) => { totalEdgeGB += m.monthlyGB; });
  const network: CostLineItem[] = [];
  if (totalEdgeGB > 0.01) {
    network.push(item(`Inter-Service Transfer (${totalEdgeGB.toFixed(1)} GB)`, totalEdgeGB * PRICING.interZonePerGB));
  }
  const networkTotal = round2(network.reduce((s, i) => s + i.cost, 0));

  const byCategory = new Map<NodeType, number>();
  nodeBreakdowns.forEach((b) => {
    byCategory.set(b.nodeType, (byCategory.get(b.nodeType) || 0) + b.total);
  });
  const categoryTotals: CostLineItem[] = [...byCategory.entries()]
    .map(([type, total]) => item(CATEGORY_LABELS[type], total))
    .sort((a, b) => b.cost - a.cost);
  if (networkTotal > 0) {
    categoryTotals.push(item('Network', networkTotal));
  }

  const grandTotal = round2(nodeBreakdowns.reduce((s, b) => s + b.total, 0) + networkTotal);
  return { nodes: nodeBreakdowns, network, networkTotal, categoryTotals, grandTotal };
}

// ---------------------------------------------------------------------------
// Edge / network traffic estimation
// ---------------------------------------------------------------------------

/** Router-like nodes split traffic across out-edges; others fan out to every dependency. */
const SPLITS_TRAFFIC = new Set<NodeType>(['client', 'cdn', 'load-balancer', 'api-gateway']);

const PROTOCOL_LATENCY_MS: Record<string, number> = {
  ws: 2, tcp: 3, grpc: 4, 'pub-sub': 5, amqp: 6, http: 8, https: 10, graphql: 12,
};

const TARGET_PROCESSING_MS: Record<NodeType, number> = {
  client: 0, cdn: 5, 'load-balancer': 2, 'api-gateway': 4, service: 12,
  cache: 1, database: 6, 'object-storage': 15, queue: 3, worker: 10,
};

/** RPS a node generates on its own when nothing upstream feeds it. */
function declaredRps(nodeType: NodeType, cfg: any): number {
  switch (nodeType) {
    case 'client': return ((cfg.dau || 0) * (cfg.requestsPerUserPerDay || 0)) / 86_400;
    case 'load-balancer': return cfg.requestsPerSec || 0;
    case 'api-gateway': return ((cfg.requestsPerMonthM || 0) * 1_000_000) / SECONDS_PER_MONTH;
    case 'service': return cfg.avgRps || 0;
    case 'queue': return ((cfg.messagesPerDayM || 0) * 1_000_000) / 86_400;
    default: return 0;
  }
}

/** Fraction of inbound traffic a node passes downstream. */
function passFactor(nodeType: NodeType, cfg: any): number {
  if (nodeType === 'cdn') return 1 - Math.min(100, Math.max(0, cfg.cacheHitRatioPct ?? 85)) / 100;
  if (nodeType === 'cache') return 0.1;
  return 1;
}

export function computeEdgeMetrics(
  nodes: SystemNode[],
  edges: SystemEdge[]
): Map<string, EdgeMetrics> {
  const result = new Map<string, EdgeMetrics>();
  const nodeMap = new Map(nodes.map((n) => [n.id, n]));
  const outEdges = new Map<string, SystemEdge[]>();
  const indegree = new Map<string, number>();

  nodes.forEach((n) => { outEdges.set(n.id, []); indegree.set(n.id, 0); });
  edges.forEach((e) => {
    if (!nodeMap.has(e.source) || !nodeMap.has(e.target)) return;
    outEdges.get(e.source)!.push(e);
    indegree.set(e.target, (indegree.get(e.target) || 0) + 1);
  });

  // Average request payload comes from client nodes (default 2 KB)
  const clientCfgs = nodes.filter((n) => n.data.nodeType === 'client').map(getNodeConfig);
  const payloadKB = clientCfgs.length
    ? clientCfgs.reduce((s, c) => s + (c.avgPayloadKB || 2), 0) / clientCfgs.length
    : 2;

  const inboundRps = new Map<string, number>();
  const queue = nodes.filter((n) => (indegree.get(n.id) || 0) === 0).map((n) => n.id);
  const processed = new Set<string>();

  while (queue.length > 0) {
    const id = queue.shift()!;
    if (processed.has(id)) continue;
    processed.add(id);

    const node = nodeMap.get(id)!;
    const cfg = getNodeConfig(node);
    const inbound = inboundRps.get(id) || 0;
    const outbound = inbound > 0
      ? inbound * passFactor(node.data.nodeType, cfg)
      : declaredRps(node.data.nodeType, cfg);

    const outs = outEdges.get(id) || [];
    const share = SPLITS_TRAFFIC.has(node.data.nodeType) && outs.length > 0
      ? outbound / outs.length
      : outbound;

    for (const edge of outs) {
      const target = nodeMap.get(edge.target)!;
      const edgePayloadKB = node.data.nodeType === 'queue' ? (cfg.avgMessageSizeKB || 1) : payloadKB;
      const monthlyGB = (share * edgePayloadKB * SECONDS_PER_MONTH) / 1_048_576;
      const protocol = edge.data?.protocol || 'http';
      const latencyMs =
        (PROTOCOL_LATENCY_MS[protocol] ?? 8) + (TARGET_PROCESSING_MS[target.data.nodeType] ?? 5);

      result.set(edge.id, {
        rps: Math.round(share * 100) / 100,
        monthlyGB: Math.round(monthlyGB * 100) / 100,
        latencyMs,
        monthlyRequestsM: Math.round(share * 2.628 * 100) / 100,
      });

      inboundRps.set(edge.target, (inboundRps.get(edge.target) || 0) + share);
      indegree.set(edge.target, (indegree.get(edge.target) || 0) - 1);
      if ((indegree.get(edge.target) || 0) <= 0) queue.push(edge.target);
    }
  }

  // Edges in cycles or from unprocessed nodes: report zeros
  edges.forEach((e) => {
    if (!result.has(e.id)) {
      result.set(e.id, { rps: 0, monthlyGB: 0, latencyMs: 0, monthlyRequestsM: 0 });
    }
  });

  return result;
}

export function formatMoney(n: number): string {
  return `$${n.toFixed(2)}`;
}
