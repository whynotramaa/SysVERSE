import type { DbSize, Region } from '@syssim/schema';

/**
 * The simulation's hidden physics. Authors tune these (admin node-model tuner); learners never
 * see them as settings. Any change ships under a new ENGINE_VERSION so old results keep the
 * numbers they were graded on.
 */
export interface ModelSet {
  version: string;
  network: {
    sameAzMs: number;
    crossAzMs: number;
    /** Round-trip ms between regions. */
    regionRttMs: Record<string, number>;
    clientLastMileMs: number;
    cdnEdgeMs: number;
    httpOverheadMs: number;
    grpcOverheadMs: number;
    fastFailMs: number;
  };
  service: { fixedMs: number; writeCpuFactor: number; staticCpuFactor: number; warmupSec: number; scaleIntervalSec: number; scaleInCooldownSec: number; maxBacklogSec: number; detectDeadSec: number; maxInFlightPerVcpu: number };
  lb: { fixedMs: number };
  dns: { fixedMs: number };
  gateway: { fixedMs: number; authMs: number };
  cdn: { fixedMs: number; staticObjects: number; staticZipf: number };
  cache: { opsPerSecPerNode: number; serviceMs: number; keyOverheadBytes: number; warmTauMin: number };
  sql: {
    vcpu: Record<DbSize, number>;
    readMsPerVcpu: number;
    writeMsPerVcpu: number;
    fixedMs: number;
    connectionsPerVcpu: number;
    failoverSec: number;
    coldRestartSec: number;
    applyFactor: number;
    baseLagSec: number;
    maxBacklogSec: number;
  };
  nosql: { readsPerPartition: number; writesPerPartition: number; sizeFactor: Record<DbSize, number>; fixedMs: number; serviceMs: number; replicationLagSec: number };
  objectStorage: { firstByteMs: number; writeMs: number };
  queue: { msgsPerSecPerPartition: number; publishMs: number };
  worker: { fixedMs: number; warmupSec: number };
  search: { qpsPerNode: Record<DbSize, number>; serviceMs: number; indexCostFactor: number };
  external: { jitterFraction: number };
  breaker: { openThreshold: number; openSec: number; halfOpenFraction: number; minRps: number };
  retry: { baseBackoffMs: number };
  cost: CostRates;
}

export interface CostRates {
  vcpuMonth: number;
  ramGBMonth: number;
  ramGBPerVcpu: number;
  lbMonth: number;
  lbPer1kRps: number;
  gatewayPerMillion: number;
  dnsZoneMonth: number;
  dnsPerMillion: number;
  cdnPerGB: number;
  cdnPer10kReq: number;
  cacheGBMonth: number;
  sqlInstanceMonth: Record<DbSize, number>;
  sqlStorageGBMonth: number;
  nosqlPartitionMonth: Record<DbSize, number>;
  objectGBMonth: number;
  objectPerMillionGet: number;
  objectPerMillionPut: number;
  queuePartitionMonth: number;
  queuePerMillion: number;
  searchNodeMonth: Record<DbSize, number>;
  egressInternetGB: number;
  egressCrossRegionGB: number;
}

const rtt = (a: Region, b: Region) => [a, b].sort().join('|');

export const MODELS_V1: ModelSet = {
  version: '3',
  network: {
    sameAzMs: 0.3,
    crossAzMs: 1.2,
    regionRttMs: {
      [rtt('us-east', 'us-west')]: 64,
      [rtt('us-east', 'eu-west')]: 76,
      [rtt('us-east', 'ap-south')]: 190,
      [rtt('us-west', 'eu-west')]: 138,
      [rtt('us-west', 'ap-south')]: 220,
      [rtt('eu-west', 'ap-south')]: 118,
    },
    clientLastMileMs: 18,
    cdnEdgeMs: 8,
    httpOverheadMs: 0.8,
    grpcOverheadMs: 0.3,
    fastFailMs: 1,
  },
  service: { fixedMs: 1, writeCpuFactor: 1.5, staticCpuFactor: 0.25, warmupSec: 45, scaleIntervalSec: 10, scaleInCooldownSec: 90, maxBacklogSec: 15, detectDeadSec: 10, maxInFlightPerVcpu: 128 },
  lb: { fixedMs: 0.4 },
  dns: { fixedMs: 0.5 },
  gateway: { fixedMs: 1.5, authMs: 1 },
  cdn: { fixedMs: 2, staticObjects: 200_000, staticZipf: 1.0 },
  cache: { opsPerSecPerNode: 120_000, serviceMs: 0.25, keyOverheadBytes: 90, warmTauMin: 20 },
  sql: {
    vcpu: { small: 2, medium: 4, large: 8, xlarge: 16 },
    readMsPerVcpu: 0.6,
    writeMsPerVcpu: 2.4,
    fixedMs: 0.8,
    connectionsPerVcpu: 100,
    failoverSec: 30,
    coldRestartSec: 180,
    applyFactor: 0.7,
    baseLagSec: 0.02,
    maxBacklogSec: 20,
  },
  nosql: {
    readsPerPartition: 3000,
    writesPerPartition: 1000,
    sizeFactor: { small: 0.5, medium: 1, large: 2, xlarge: 4 },
    fixedMs: 1,
    serviceMs: 1.5,
    replicationLagSec: 0.015,
  },
  objectStorage: { firstByteMs: 35, writeMs: 60 },
  queue: { msgsPerSecPerPartition: 20_000, publishMs: 2 },
  worker: { fixedMs: 0.5, warmupSec: 45 },
  search: { qpsPerNode: { small: 250, medium: 500, large: 1000, xlarge: 2000 }, serviceMs: 12, indexCostFactor: 10 },
  external: { jitterFraction: 0.3 },
  breaker: { openThreshold: 0.5, openSec: 5, halfOpenFraction: 0.1, minRps: 1 },
  retry: { baseBackoffMs: 100 },
  cost: {
    vcpuMonth: 24.8,
    ramGBMonth: 3.3,
    ramGBPerVcpu: 4,
    lbMonth: 18,
    lbPer1kRps: 5.8,
    gatewayPerMillion: 3.5,
    dnsZoneMonth: 0.5,
    dnsPerMillion: 0.4,
    cdnPerGB: 0.08,
    cdnPer10kReq: 0.0075,
    cacheGBMonth: 12.4,
    sqlInstanceMonth: { small: 70, medium: 140, large: 280, xlarge: 560 },
    sqlStorageGBMonth: 0.115,
    nosqlPartitionMonth: { small: 18, medium: 36, large: 72, xlarge: 144 },
    objectGBMonth: 0.023,
    objectPerMillionGet: 0.4,
    objectPerMillionPut: 5,
    queuePartitionMonth: 14.6,
    queuePerMillion: 0.4,
    searchNodeMonth: { small: 90, medium: 180, large: 360, xlarge: 720 },
    egressInternetGB: 0.09,
    egressCrossRegionGB: 0.02,
  },
};

export const ENGINE_CORE_VERSION = '1.0.0';
export const engineVersionOf = (m: ModelSet) => ENGINE_CORE_VERSION + '+models.' + m.version;
export const ENGINE_VERSION = engineVersionOf(MODELS_V1);

export function regionRtt(models: ModelSet, a: Region, b: Region): number {
  if (a === b) return 0;
  return models.network.regionRttMs[rtt(a, b)] ?? 150;
}
