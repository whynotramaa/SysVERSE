import type { ProblemInput, Region } from '@syssim/schema';
import { DesignBuilder, levelsOf, svc } from '../build';
import { steady, daily, spike, regionLoss, azLoss, cacheFlush } from '../scenarios';

const LEVELS = levelsOf([
  [20_000, 30_000],
  [200_000, 220_000],
  [1_000_000, 1_100_000],
]);

// Driver location pings are writes (most traffic); rider requests read nearby drivers.
const GEO = { 'us-east': 0.45, 'eu-west': 0.3, 'ap-south': 0.25 } as const;
const traffic = { keyspace: { keys: 20_000_000, zipf: 0.6, valueKB: 0.3, writeZipf: 0.6 }, geo: GEO, mix: { read: 0.3, write: 0.7 } } as const;
const REGIONS: Region[] = ['us-east', 'eu-west', 'ap-south'];

function ref(rps: number) {
  const b = new DesignBuilder();
  b.node('apps', 'client', 'Rider + driver apps', { rps, readRatio: 0.3 });
  b.node('dns', 'dns', 'Geo DNS', { policy: 'geo', ttlSec: 20 });
  b.link('apps', 'dns');
  for (const reg of REGIONS) {
    // Each region carries its own users plus headroom to absorb a failed region's share.
    const share = GEO[reg as keyof typeof GEO] * 1.6;
    const local = rps * share;
    const p = reg.replace('-', '');
    const g = b.region(`g_${p}`, reg);
    b.node(`${p}_lb`, 'lb', `LB ${reg}`, { healthCheckIntervalSec: 2 }, { in: g, col: 0 });
    b.node(`${p}_match`, 'service', `Matching ${reg}`, svc(local, 1.5, { vcpu: 8, timeoutMs: 300, retries: 1, circuitBreaker: true }, { writeShare: 0.7 }), { in: g, col: 1 });
    b.node(`${p}_geo`, 'cache', `Live locations ${reg}`, { memoryGB: 32, clusterNodes: Math.max(2, Math.ceil(local / 60_000)), replicas: 1, ttlSec: 30 }, { in: g, col: 2 });
    b.node(`${p}_trips`, 'nosql', `Trips ${reg}`, { partitions: Math.max(8, Math.ceil((local * 0.1) / 900)), nodeSize: 'large', replicationFactor: 3, consistency: 'quorum' }, { in: g, col: 3 });
    b.link('dns', `${p}_lb`).link(`${p}_lb`, `${p}_match`).link(`${p}_match`, `${p}_geo`).link(`${p}_match`, `${p}_trips`, 'sync', ['write']);
  }
  return b.done();
}

export const rideMatching: ProblemInput = {
  slug: 'ride-matching',
  title: 'Ride matching',
  summary: 'Match riders to nearby drivers in three continents from a firehose of location pings.',
  prompt:
    'Design the matching backend for a ride-hailing app in the US, Europe and India. Every active driver sends a location ping every four seconds. A rider’s request finds the nearest available drivers and offers the trip to one at a time. Location data is only useful for a few seconds; trips are money and must be durable. A whole region can go down, and riders in it should still get rides, even if slower.',
  functional: ['Ingest driver location pings', 'Find available drivers within a few km', 'Offer a trip to one driver at a time, with timeout', 'Trip state machine: requested, accepted, started, completed'],
  slos: { p99Ms: 300, availability: 0.998 },
  levels: LEVELS,
  regions: REGIONS,
  scenarios: [steady(traffic), daily(traffic), spike(1.5, traffic)],
  hiddenScenarios: [regionLoss('eu-west', traffic), azLoss('us-east', traffic), cacheFlush(traffic)],
  checks: [
    { id: 'regions', type: 'multi_region', kinds: ['service'], min: 2, message: 'All matching runs in one region, so riders far away pay 200 ms per call and a regional outage stops every ride.' },
    { id: 'pings', type: 'path_through', class: 'write', toKinds: ['sql'], throughAny: [], message: 'Location pings go to a relational primary. At tens of thousands of writes a second for data that expires in seconds, keep them in memory.', severity: 'warning' },
    { id: 'spof', type: 'no_spof', class: 'write', message: 'One node failing stops matching in a region.' },
  ],
  tags: ['multi-region', 'sharding', 'caching', 'failover'],
  estimateTruth: { dau: 25_000_000, requestsPerUserPerDay: 400, writeShare: 0.7, objectKB: 0.3, peakFactor: 1.6, retentionYears: 3 },
  hints: [
    'A location from ten seconds ago is useless. Does it need a database at all?',
    'Partition by geography, not by driver id: a query wants every driver near one point.',
    'When a region fails, DNS moves its users. Does the next region have room?',
  ],
  referenceDesigns: Object.fromEntries(LEVELS.map((l) => [String(l.level), ref(l.baseRps)])),
};
