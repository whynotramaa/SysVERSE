import type { Design, Keyspace, NodeConfigMap, NodeKind } from '@syssim/schema';
import { withDefaults } from '@syssim/schema';
import type { ModelSet } from './models';
import { MODELS_V1 } from './models';
import type { CNode } from './graph';

const SEC_PER_MONTH = 2_628_000;
const perMonth = (rps: number) => rps * SEC_PER_MONTH;

export interface CostLine {
  label: string;
  usd: number;
}

/** Monthly cost of one node at its current scale and traffic (USD, approximate public-cloud rates). */
export function nodeMonthlyCost(
  n: Pick<CNode, 'kind' | 'config'>,
  instances: number,
  readRps: number,
  writeRps: number,
  staticRps: number,
  models: ModelSet,
  keyspace: Pick<Keyspace, 'keys' | 'valueKB'>,
  staticKB: number,
): number {
  return nodeCostLines(n, instances, readRps, writeRps, staticRps, models, keyspace, staticKB).reduce((s, l) => s + l.usd, 0);
}

export function nodeCostLines(
  n: Pick<CNode, 'kind' | 'config'>,
  instances: number,
  readRps: number,
  writeRps: number,
  staticRps: number,
  models: ModelSet,
  keyspace: Pick<Keyspace, 'keys' | 'valueKB'>,
  staticKB: number,
): CostLine[] {
  const r = models.cost;
  const total = readRps + writeRps + staticRps;
  const dataGB = (keyspace.keys * keyspace.valueKB) / 1_000_000;
  switch (n.kind as NodeKind) {
    case 'client':
      return [];
    case 'service': {
      const c = n.config as NodeConfigMap['service'];
      const per = c.vcpu * r.vcpuMonth + c.vcpu * r.ramGBPerVcpu * r.ramGBMonth;
      return [{ label: `${instances} × ${c.vcpu} vCPU instances`, usd: instances * per }];
    }
    case 'worker': {
      const per = 2 * r.vcpuMonth + 2 * r.ramGBPerVcpu * r.ramGBMonth;
      return [{ label: `${instances} × 2 vCPU workers`, usd: instances * per }];
    }
    case 'lb':
      return [
        { label: 'Load balancer hours', usd: r.lbMonth },
        { label: 'Capacity units', usd: (total / 1000) * r.lbPer1kRps },
      ];
    case 'gateway':
      return [{ label: 'API requests', usd: (perMonth(total) / 1e6) * r.gatewayPerMillion }];
    case 'dns':
      return [
        { label: 'Hosted zone', usd: r.dnsZoneMonth },
        { label: 'Queries (resolver-cached)', usd: (perMonth(total / 100) / 1e6) * r.dnsPerMillion },
      ];
    case 'cdn': {
      const gb = (perMonth(staticRps) * staticKB + perMonth(readRps) * keyspace.valueKB) / 1e6;
      return [
        { label: 'Edge egress', usd: gb * r.cdnPerGB },
        { label: 'Edge requests', usd: (perMonth(total) / 1e4) * r.cdnPer10kReq },
      ];
    }
    case 'cache': {
      const c = n.config as NodeConfigMap['cache'];
      return [{ label: `${c.memoryGB} GB × ${c.clusterNodes} node${c.clusterNodes === 1 ? '' : 's'}${c.replicas ? ` × ${1 + c.replicas} copies` : ''}`, usd: c.memoryGB * c.clusterNodes * (1 + c.replicas) * r.cacheGBMonth }];
    }
    case 'sql': {
      const c = n.config as NodeConfigMap['sql'];
      const inst = c.shards * (1 + c.readReplicas);
      return [
        { label: `${inst} × ${c.instanceSize} instances`, usd: inst * r.sqlInstanceMonth[c.instanceSize] },
        { label: 'Storage', usd: dataGB * (1 + c.readReplicas) * r.sqlStorageGBMonth },
      ];
    }
    case 'nosql': {
      const c = n.config as NodeConfigMap['nosql'];
      return [{ label: `${c.partitions} partitions × RF ${c.replicationFactor}`, usd: c.partitions * (c.replicationFactor / 3) * r.nosqlPartitionMonth[c.nodeSize] }];
    }
    case 'object_storage': {
      const storedGB = dataGB + (models.cdn.staticObjects * staticKB) / 1e6;
      return [
        { label: 'Stored GB', usd: storedGB * r.objectGBMonth },
        { label: 'GET requests', usd: (perMonth(readRps + staticRps) / 1e6) * r.objectPerMillionGet },
        { label: 'PUT requests', usd: (perMonth(writeRps) / 1e6) * r.objectPerMillionPut },
      ];
    }
    case 'queue': {
      const c = n.config as NodeConfigMap['queue'];
      return [
        { label: `${c.partitions} partitions`, usd: c.partitions * r.queuePartitionMonth },
        { label: 'Messages', usd: (perMonth(total) / 1e6) * r.queuePerMillion },
      ];
    }
    case 'search': {
      const c = n.config as NodeConfigMap['search'];
      const nodes = c.shards * (1 + c.replicas);
      return [{ label: `${nodes} × ${c.nodeSize} search nodes`, usd: nodes * r.searchNodeMonth[c.nodeSize] }];
    }
    case 'external_api': {
      const c = n.config as NodeConfigMap['external_api'];
      return [{ label: 'Third-party calls', usd: (perMonth(total) / 1000) * c.usdPer1k }];
    }
  }
}

export function egressMonthlyCost(internetKBps: number, crossRegionKBps: number, models: ModelSet): number {
  return (perMonth(internetKBps) / 1e6) * models.cost.egressInternetGB + (perMonth(crossRegionKBps) / 1e6) * models.cost.egressCrossRegionGB;
}

/**
 * Static estimate shown live while designing (before a run): every node at its configured
 * scale, traffic as the clients declare it, spread evenly. A run's measured cost replaces it.
 */
export function staticDesignCost(design: Design, models: ModelSet = MODELS_V1, keyspace: Pick<Keyspace, 'keys' | 'valueKB'> = { keys: 10_000_000, valueKB: 1 }) {
  let rps = 0;
  let readShare = 0;
  let writeShare = 0;
  let staticShare = 0;
  for (const n of design.nodes) {
    if (n.kind !== 'client') continue;
    const c = withDefaults('client', n.config);
    rps += c.rps;
    staticShare += c.rps * c.staticRatio;
    readShare += c.rps * (1 - c.staticRatio) * c.readRatio;
    writeShare += c.rps * (1 - c.staticRatio) * (1 - c.readRatio);
  }
  const lines: { nodeId: string; label: string; kind: NodeKind; usd: number; lines: CostLine[] }[] = [];
  for (const n of design.nodes) {
    const cfg = withDefaults(n.kind, n.config);
    const inst = typeof (cfg as { instances?: number }).instances === 'number' ? (cfg as { instances: number }).instances : 1;
    const ls = nodeCostLines({ kind: n.kind, config: cfg }, inst, readShare, writeShare, staticShare, models, keyspace, 40);
    lines.push({ nodeId: n.id, label: n.label || n.kind, kind: n.kind, usd: ls.reduce((s, l) => s + l.usd, 0), lines: ls });
  }
  const egress = egressMonthlyCost(readShare * keyspace.valueKB, 0, models);
  const total = lines.reduce((s, l) => s + l.usd, 0) + egress;
  return { total, egress, lines, rps };
}
