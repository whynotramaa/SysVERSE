import {
  type ChaosEvent,
  type Design,
  type NodeConfigMap,
  type NodeSelector,
  type Region,
  type Scenario,
  type SimResult,
  type TimelineEvent,
  type Bottleneck,
  type NodeSeries,
  type ClassSeries,
  Scenario as ScenarioSchema,
} from '@syssim/schema';
import { compile, type CompiledGraph, type CNode, type CEdge, CLS, NCLS, eligibleSplit, CLASS_NAMES, KIND_LABEL, GLOBAL_KINDS } from './graph';
import { type ModelSet, MODELS_V1, ENGINE_VERSION, engineVersionOf, regionRtt } from './models';
import { Rng } from './prng';
import { dpow, dsin, PI, roundTo, clamp } from './dmath';
import { type Lat, newLat, setLat, latMean, latTail, latSample, mmcWait } from './queueing';
import { zipfBins, cacheHitRatio, staleFraction, hottestShardShare, type ZipfBins } from './popularity';
import { Histogram } from './histogram';
import { hashOf } from './hash';
import { nodeMonthlyCost, egressMonthlyCost } from './cost';

export const DT = 0.1;
export const TPS = 10; // ticks per second
const STATIC_KB = 40;
const CLIENT_TIMEOUT_MS = 30_000;

export class SimError extends Error {}

export interface SimInput {
  design: Design;
  scenario: Scenario | Record<string, unknown>;
  seed?: number;
  models?: ModelSet;
  /** Live chaos (interviewer) merged into the scenario's own. */
  extraChaos?: ChaosEvent[];
  /** p99 SLO used for the "seconds in breach" summary. */
  sloP99Ms?: number;
  /** Samples per class per tick for latency percentiles. */
  samplesPerTick?: number;
  defaultRegion?: Region;
  maxNodes?: number;
  onProgress?: (fraction: number) => void;
}

interface NodeState {
  down: boolean;
  downSince: number;
  aliveFrac: number;
  aliveDropTick: number;
  aliveDropFrac: number;
  instances: number; // ordered (billed)
  pending: { ready: number; n: number }[];
  lastScaleTick: number;
  lastScaleInTick: number;
  utilAcc: number;
  utilN: number;
  backlog: number;
  capacity: number; // req/s at saturation
  util: number;
  // cache
  fill: number;
  capKeys: number;
  hit: number;
  // sql
  primaryDownUntil: number;
  primaryForcedDown: boolean;
  primaryEpisode: boolean;
  replicasKilled: number;
  lagBacklog: number;
  lagSec: number;
  hotShare: number;
  poolDemand: number;
  poolMax: number;
  poolFail: number;
  // queue
  depth: Float64Array;
  outflow: number;
  lagSecQ: number;
  dropped: number;
  // worker
  consumerCap: number;
  nack: Float64Array;
  // external
  extFail: number;
  stale: number;
  rejectFrac: number;
  inflightUtil: number;
  wasDown: boolean;
  failoverEvents: number;
}

interface EdgeState {
  breaker: 0 | 1 | 2; // closed, open, half-open
  openUntil: number;
  ewmaFail: number;
  extraMs: number;
  loss: number;
}

/* ------------------------------------------------------------------ */
/*  Traffic shape                                                      */
/* ------------------------------------------------------------------ */

function shapeMultiplier(sc: Scenario, t: number): { all: number; write: number } {
  let all = 1;
  let write = 1;
  for (const s of sc.shapes) {
    switch (s.type) {
      case 'steady':
        break;
      case 'sine':
        all *= 1 + s.amplitude * dsin((2 * PI * t) / s.periodSec);
        break;
      case 'spike': {
        const up = s.rampSec || 0.001;
        const a = s.atSec;
        const m = s.multiplier;
        if (t >= a && t < a + up) all *= 1 + ((m - 1) * (t - a)) / up;
        else if (t >= a + up && t < a + up + s.holdSec) all *= m;
        else if (t >= a + up + s.holdSec && t < a + 2 * up + s.holdSec) all *= m - ((m - 1) * (t - a - up - s.holdSec)) / up;
        break;
      }
      case 'ramp': {
        if (t <= s.startSec) all *= s.fromMult;
        else if (t >= s.endSec) all *= s.toMult;
        else all *= s.fromMult + ((s.toMult - s.fromMult) * (t - s.startSec)) / Math.max(1e-9, s.endSec - s.startSec);
        break;
      }
      case 'write_burst':
        if (t >= s.atSec && t < s.atSec + s.holdSec) write *= s.multiplier;
        break;
    }
  }
  return { all: Math.max(0, all), write };
}

/* ------------------------------------------------------------------ */
/*  Chaos resolution                                                   */
/* ------------------------------------------------------------------ */

function matchNodes(g: CompiledGraph, sel: NodeSelector): number[] {
  if (sel.nodeId) {
    const i = g.byId.get(sel.nodeId);
    return i === undefined ? [] : [i];
  }
  const hits = g.nodes
    .filter((n) => (!sel.kind || n.kind === sel.kind) && (!sel.region || n.region === sel.region) && (!sel.az || n.az === sel.az || n.az === 'spread'))
    .map((n) => n.index);
  if (sel.nth !== undefined) return hits[sel.nth] !== undefined ? [hits[sel.nth]] : [];
  return hits;
}

function matchEdges(g: CompiledGraph, sel: { edgeId?: string; fromKind?: string; toKind?: string }): number[] {
  if (sel.edgeId) {
    const i = g.edgeById.get(sel.edgeId);
    return i === undefined ? [] : [i];
  }
  return g.edges.filter((e) => (!sel.fromKind || g.nodes[e.src].kind === sel.fromKind) && (!sel.toKind || g.nodes[e.dst].kind === sel.toKind)).map((e) => e.index);
}

interface ResolvedChaos {
  ev: ChaosEvent;
  start: number; // tick
  end: number; // tick (exclusive)
  nodes: number[];
  edges: number[];
  label: string;
}

function chaosLabel(ev: ChaosEvent, g: CompiledGraph, nodes: number[], edges: number[]): string {
  if (ev.label) return ev.label;
  const names = (ix: number[]) => (ix.length === 0 ? 'nothing (no match)' : ix.slice(0, 3).map((i) => `"${g.nodes[i].label}"`).join(', ') + (ix.length > 3 ? ` +${ix.length - 3}` : ''));
  const enames = (ix: number[]) => (ix.length === 0 ? 'no edge' : ix.slice(0, 2).map((i) => `${g.nodes[g.edges[i].src].label}→${g.nodes[g.edges[i].dst].label}`).join(', '));
  switch (ev.type) {
    case 'kill_node':
      return `Kill ${names(nodes)}${ev.target.role ? ` (${ev.target.role})` : ''}`;
    case 'kill_replica':
      return `Kill a replica of ${names(nodes)}`;
    case 'kill_az':
      return `AZ ${ev.region}-${ev.az} goes dark`;
    case 'kill_region':
      return `Region ${ev.region} fails`;
    case 'edge_latency':
      return `+${ev.addMs} ms on ${enames(edges)}`;
    case 'packet_loss':
      return `${Math.round(ev.rate * 100)}% packet loss on ${enames(edges)}`;
    case 'partition_regions':
      return `Network partition ${ev.a} ↔ ${ev.b}`;
    case 'flush_cache':
      return `Flush ${names(nodes)}`;
    case 'db_failover':
      return `Primary failover on ${names(nodes)}`;
    case 'external_5xx':
      return `${names(nodes)} returns 5xx (${Math.round(ev.rate * 100)}%)`;
  }
}

/* ------------------------------------------------------------------ */
/*  Main                                                               */
/* ------------------------------------------------------------------ */

export function resultKey(designHash: string, scenarioHash: string, seed: number, engineVersion = ENGINE_VERSION): string {
  return hashOf({ d: designHash, s: scenarioHash, seed, v: engineVersion });
}

export function designHashOf(design: Design): string {
  // Positions, labels and array order don't change behavior; keep them out of the key.
  const byId = <T extends { id: string }>(xs: T[]) => [...xs].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  return hashOf({
    n: byId(design.nodes).map((n) => ({ id: n.id, k: n.kind, p: n.parentId ?? null, c: n.config })),
    e: byId(design.edges).map((e) => ({ id: e.id, s: e.source, t: e.target, k: e.kind ?? 'sync', p: e.protocol ?? 'http', c: e.classes && e.classes.length ? [...e.classes].sort() : null })),
    g: byId(design.groups).map((g) => ({ id: g.id, k: g.kind, r: g.region, a: g.az ?? null, pa: g.parentId ?? null })),
  });
}

export function simulate(input: SimInput): SimResult {
  const models = input.models ?? MODELS_V1;
  const sc = ScenarioSchema.parse(input.scenario);
  const seed = input.seed ?? sc.seed;
  const g = compile(input.design, models, { defaultRegion: input.defaultRegion, maxNodes: input.maxNodes, geo: sc.geo });
  if (g.hasErrors) {
    const first = g.issues.find((i) => i.severity === 'error');
    throw new SimError(first ? first.message : 'The design has errors.');
  }
  const N = g.nodes.length;
  const E = g.edges.length;
  const nodes = g.nodes;
  const edges = g.edges;
  const ticks = Math.round(sc.durationSec * TPS);
  const seconds = Math.ceil(sc.durationSec);
  // Long runs carry plenty of samples across time, so fewer per tick keeps a 600 s run inside budget.
  const K = input.samplesPerTick ?? (sc.durationSec > 300 ? 24 : 40);
  const rng = new Rng(seed, 1);
  const noiseRng = new Rng(seed, 2);
  const keys: ZipfBins = zipfBins(sc.keyspace.keys, sc.keyspace.zipf);
  const writeSkewed = sc.keyspace.writeZipf === undefined || sc.keyspace.writeZipf === sc.keyspace.zipf;
  const keysW: ZipfBins = writeSkewed ? keys : zipfBins(sc.keyspace.keys, sc.keyspace.writeZipf!);
  const staticBins = zipfBins(models.cdn.staticObjects, models.cdn.staticZipf);
  const valueKB = sc.keyspace.valueKB;
  const net = models.network;

  /* ---------- clients ---------- */
  const clientIx = nodes.filter((n) => n.kind === 'client').map((n) => n.index);
  const clientRpsSum = clientIx.reduce((s, i) => s + (nodes[i].config as NodeConfigMap['client']).rps * nodes[i].share, 0);
  const clientWeight = new Float64Array(N);
  for (const i of clientIx) {
    const r = (nodes[i].config as NodeConfigMap['client']).rps * nodes[i].share;
    clientWeight[i] = sc.baseRps !== undefined ? (clientRpsSum > 0 ? (sc.baseRps * r) / clientRpsSum : (sc.baseRps * nodes[i].share) / new Set(clientIx.map((x) => nodes[x].origId)).size) : r;
  }
  const clientMix = new Float64Array(N * NCLS);
  for (const i of clientIx) {
    const c = nodes[i].config as NodeConfigMap['client'];
    let r: number, w: number, s: number;
    if (sc.mix) {
      const tot = sc.mix.read + sc.mix.write + (sc.mix.static ?? 0) || 1;
      r = sc.mix.read / tot;
      w = sc.mix.write / tot;
      s = (sc.mix.static ?? 0) / tot;
    } else {
      s = c.staticRatio;
      r = (1 - s) * c.readRatio;
      w = (1 - s) * (1 - c.readRatio);
    }
    clientMix[i * NCLS + CLS.read] = r;
    clientMix[i * NCLS + CLS.write] = w;
    clientMix[i * NCLS + CLS.static] = s;
  }

  /* ---------- chaos ---------- */
  const allChaos = [...sc.chaos, ...(input.extraChaos ?? [])];
  const chaos: ResolvedChaos[] = allChaos.map((ev) => {
    const start = Math.round(ev.atSec * TPS);
    const end = ev.durationSec === undefined ? ticks + 1 : Math.round((ev.atSec + ev.durationSec) * TPS);
    let ns: number[] = [];
    let es: number[] = [];
    if ('target' in ev && ev.type !== 'edge_latency' && ev.type !== 'packet_loss') ns = matchNodes(g, ev.target as NodeSelector);
    if (ev.type === 'edge_latency' || ev.type === 'packet_loss') es = matchEdges(g, ev.target);
    if (ev.type === 'kill_region') ns = nodes.filter((n) => n.region === ev.region && !GLOBAL_KINDS.includes(n.kind)).map((n) => n.index);
    if (ev.type === 'kill_az') ns = nodes.filter((n) => n.region === ev.region && !GLOBAL_KINDS.includes(n.kind) && (n.az === ev.az || n.az === 'spread')).map((n) => n.index);
    if (ev.type === 'partition_regions') {
      es = edges
        .filter((e) => {
          const a = nodes[e.src].region;
          const b = nodes[e.dst].region;
          return (a === ev.a && b === ev.b) || (a === ev.b && b === ev.a);
        })
        .map((e) => e.index);
    }
    return { ev, start, end, nodes: ns, edges: es, label: chaosLabel(ev, g, ns, es) };
  });

  /* ---------- state ---------- */
  const st: NodeState[] = nodes.map((n) => {
    const cfg = n.config as Record<string, unknown>;
    const inst = typeof cfg.instances === 'number' ? (cfg.instances as number) : 1;
    const autoscale = cfg.autoscale === true;
    const startInst = autoscale ? Math.max(inst, (cfg.minInstances as number) ?? 1) : inst;
    return {
      down: false,
      downSince: -1,
      aliveFrac: 1,
      aliveDropTick: -1_000_000,
      aliveDropFrac: 0,
      instances: startInst,
      pending: [],
      lastScaleTick: 0,
      lastScaleInTick: 0,
      utilAcc: 0,
      utilN: 0,
      backlog: 0,
      capacity: 0,
      util: 0,
      fill: 0,
      capKeys: 0,
      hit: 0,
      primaryDownUntil: -1,
      primaryForcedDown: false,
      primaryEpisode: false,
      replicasKilled: 0,
      lagBacklog: 0,
      lagSec: 0,
      hotShare: 1,
      poolDemand: 0,
      poolMax: 0,
      poolFail: 0,
      depth: new Float64Array(NCLS),
      outflow: 0,
      lagSecQ: 0,
      dropped: 0,
      consumerCap: 0,
      nack: new Float64Array(NCLS),
      extFail: 0,
      stale: 0,
      rejectFrac: 0,
      inflightUtil: 0,
      wasDown: false,
      failoverEvents: 0,
    };
  });
  for (const n of nodes) {
    if (n.kind === 'worker') {
      const c = n.config as NodeConfigMap['worker'];
      st[n.index].consumerCap = (c.instances * c.concurrency * 1000) / (c.processingMs + models.worker.fixedMs);
    }
    if (n.kind === 'cache') {
      const c = n.config as NodeConfigMap['cache'];
      st[n.index].capKeys = (c.memoryGB * c.clusterNodes * 1e9) / (valueKB * 1000 + models.cache.keyOverheadBytes);
      st[n.index].fill = sc.coldCache ? 0 : st[n.index].capKeys;
      // Callers route on `hit` before the cache itself runs each tick (topological order), so
      // seed it: otherwise tick 0 sends every read past a full cache and trips breakers.
      st[n.index].hit = cacheHitRatio(keys, st[n.index].fill, c.eviction, Math.max(1, clientRpsSum), c.ttlSec);
    }
  }
  const es: EdgeState[] = edges.map(() => ({ breaker: 0, openUntil: 0, ewmaFail: 0, extraMs: 0, loss: 0 }));

  const lam = new Float64Array(N * NCLS);
  const ownFail = new Float64Array(N * NCLS);
  const ownSlow = new Float64Array(N * NCLS); // part of ownFail that is a slow failure (not used by sinks)
  const passFrac = new Float64Array(N * NCLS).fill(1);
  const lat: Lat[] = Array.from({ length: N * NCLS }, newLat);
  const pFail = new Float64Array(N * NCLS);
  const pSlow = new Float64Array(N * NCLS);
  const meanMs = new Float64Array(N * NCLS);
  const downMean = new Float64Array(N * NCLS);

  const rate = new Float64Array(E * NCLS);
  const ratePrev = new Float64Array(E * NCLS);
  const baseRate = new Float64Array(E * NCLS);
  const stepP = new Float64Array(E * NCLS);
  const fFast = new Float64Array(E * NCLS);
  const fSlow = new Float64Array(E * NCLS);
  const finalFail = new Float64Array(E * NCLS);
  const allow = new Float64Array(E).fill(1);
  const viaMean = new Float64Array(E * NCLS);
  const viaFail = new Float64Array(E * NCLS);
  const viaSlow = new Float64Array(E * NCLS);

  // DNS: per incoming edge, probabilities over the DNS node's outgoing edges.
  const dnsProb = new Map<number, Float64Array>(); // key: incoming edge index → out.length*NCLS
  for (const n of nodes) {
    if (n.kind !== 'dns') continue;
    for (const ie of n.in) dnsProb.set(ie, new Float64Array(n.out.length * NCLS));
  }

  // Retry delay line.
  let maxDelayMs = 0;
  for (const n of nodes) {
    const cfg = n.config as Record<string, unknown>;
    if (typeof cfg.timeoutMs === 'number') {
      const r = (cfg.retries as number) ?? 0;
      maxDelayMs = Math.max(maxDelayMs, (cfg.timeoutMs as number) + models.retry.baseBackoffMs * dpow(2, Math.min(5, r)));
    }
  }
  let L = 16;
  while (L < (maxDelayMs / 100) * 1.0 + 4 && L < 2048) L *= 2;
  const retryBuf = new Float64Array(E * L * NCLS);

  const callerTimeout = new Float64Array(N);
  const callerRetries = new Int32Array(N);
  const callerBackoff = new Uint8Array(N);
  const callerBreaker = new Uint8Array(N);
  for (const n of nodes) {
    if (n.kind === 'service' || n.kind === 'worker') {
      const c = n.config as NodeConfigMap['service'] & NodeConfigMap['worker'];
      callerTimeout[n.index] = c.timeoutMs;
      callerRetries[n.index] = c.retries;
      callerBackoff[n.index] = c.backoff === 'exponential' ? 1 : 0;
      callerBreaker[n.index] = n.kind === 'service' && (c as NodeConfigMap['service']).circuitBreaker ? 1 : 0;
    } else {
      callerTimeout[n.index] = n.kind === 'client' ? CLIENT_TIMEOUT_MS : Infinity;
      callerRetries[n.index] = 0;
    }
  }

  // Detection delay for split nodes noticing a dead target (ticks).
  const detectTicks = new Int32Array(N);
  for (const n of nodes) {
    if (n.kind === 'lb') {
      const c = n.config as NodeConfigMap['lb'];
      detectTicks[n.index] = c.healthCheckIntervalSec * c.unhealthyThreshold * TPS;
    } else if (n.kind === 'dns') detectTicks[n.index] = (n.config as NodeConfigMap['dns']).ttlSec * TPS;
    else detectTicks[n.index] = models.service.detectDeadSec * TPS;
  }
  // When part of a node dies (an AZ inside a region box), whoever balances across its
  // instances has to notice: an LB in front uses its health checks, anything else uses
  // service discovery's default.
  // A store whose every reader also reads through a cache only sees misses, and the cache
  // keeps exactly the hot keys. Key skew on its partitions is then mostly gone.
  const behindCache = new Uint8Array(N);
  for (const n of nodes) {
    if (n.kind !== 'sql' && n.kind !== 'nosql') continue;
    let readers = 0;
    let cached = 0;
    for (const ei of n.in) {
      const e = edges[ei];
      if (!(e.mask & (1 << CLS.read)) || e.kind === 'replication') continue;
      readers++;
      const src = nodes[e.src];
      if (src.out.some((oi) => nodes[edges[oi].dst].kind === 'cache' && edges[oi].mask & (1 << CLS.read))) cached++;
    }
    behindCache[n.index] = readers > 0 && cached === readers ? 1 : 0;
  }
  const missShare = (key: string, S: number, raw: number, i: number) =>
    behindCache[i] && (key === 'hash_id' || key === 'none') ? Math.min(raw, 1.05 / Math.max(1, S)) : raw;
  const partialDetectTicks = new Int32Array(N);
  for (const n of nodes) {
    let t = models.service.detectDeadSec * TPS;
    for (const ei of n.in) {
      const src = nodes[edges[ei].src];
      if (src.kind === 'lb') t = Math.min(t, detectTicks[src.index]);
    }
    partialDetectTicks[n.index] = t;
  }

  /* ---------- outputs ---------- */
  const series = {
    t: [] as number[],
    overall: emptyClassSeries(),
    classes: Object.fromEntries(CLASS_NAMES.map((c) => [c, emptyClassSeries()])) as Record<string, ClassSeries>,
    errorRate: [] as number[],
    cost: [] as number[],
    stale: [] as number[],
  };
  const nodeSeries: NodeSeries[] = nodes.map((n) => ({
    util: [],
    instances: [],
    rps: [],
    err: [],
    queue: [],
    latencyMs: [],
    down: [],
    ...(n.kind === 'cache' || n.kind === 'cdn' ? { hit: [] } : {}),
    ...(n.kind === 'sql' ? { lag: [] } : {}),
  }));
  const edgeSeries = edges.map(() => ({ rps: [] as number[], err: [] as number[] }));
  const events: TimelineEvent[] = [];
  const bottlenecks: Bottleneck[] = [];
  const warnings: string[] = [];

  // Per-second accumulators.
  const accNode = {
    util: new Float64Array(N),
    inst: new Float64Array(N),
    rps: new Float64Array(N),
    err: new Float64Array(N),
    queue: new Float64Array(N),
    hit: new Float64Array(N),
    lag: new Float64Array(N),
    lat: new Float64Array(N),
    down: new Float64Array(N),
  };
  const accEdgeRps = new Float64Array(E);
  const accEdgeErr = new Float64Array(E);
  const accEdgeBase = new Float64Array(E);
  const accOffered = new Float64Array(NCLS);
  const accGood = new Float64Array(NCLS);
  let accCost = 0;
  const nodeCostSum = new Float64Array(N);
  let egressCostSum = 0;
  let costTicks = 0;
  let accStaleReads = 0;
  let accReads = 0;
  const hist = [new Histogram(), new Histogram(), new Histogram()];
  const histAll = new Histogram();
  const runHist = [new Histogram(), new Histogram(), new Histogram()];
  const runHistAll = new Histogram();

  let totOffered = 0;
  let totGood = 0;
  let totWrites = 0;
  let totLost = 0;
  let totReads = 0;
  let totStale = 0;
  let maxQueueLag = 0;
  let totEdgeRate = 0;
  let totEdgeBase = 0;
  let peakCost = 0;
  let sumCost = 0;
  let sumWrite = 0;
  let sumOffered = 0;
  let peakOffered = 0;
  let sumGoodAll = 0;

  const isStore = (k: string) => k === 'sql' || k === 'nosql';

  /* ---------- helpers ---------- */
  const knownDown = (router: number, target: number, tick: number) => {
    const s = st[target];
    if (!s.down) return false;
    return tick - s.downSince >= detectTicks[router];
  };

  const edgeNet = (e: CEdge, originRegion: Region | null): number => {
    const a = nodes[e.src];
    const b = nodes[e.dst];
    let ms = e.netMs;
    if (a.kind === 'dns' && originRegion) {
      ms = b.kind === 'cdn' ? net.cdnEdgeMs + net.clientLastMileMs * 0.5 : net.clientLastMileMs + regionRtt(models, originRegion, b.region) + net.httpOverheadMs;
    }
    return ms + es[e.index].extraMs;
  };

  const meanOriginRegion = (n: CNode): Region => n.region;

  let tickNow = 0;
  let hotNow = 0;
  let sOk = true;
  let followerFwd = new Float64Array(N);
  let followerFwdNext = new Float64Array(N);
  const clientNoise = new Float64Array(N).fill(1);

  /* ================================================================ */
  /*  Tick loop                                                       */
  /* ================================================================ */
  for (let tick = 0; tick < ticks; tick++) {
    const t = tick * DT;
    const sec = Math.floor(t);
    const slot = tick % L;

    /* ---- chaos state for this tick ---- */
    for (const s of st) {
      s.wasDown = s.down;
    }
    const forcedDown = new Uint8Array(N);
    const alive = new Float64Array(N).fill(1);
    const replicaKill = new Int32Array(N);
    for (const e of es) {
      e.extraMs = 0;
      e.loss = 0;
    }
    for (const n of nodes) st[n.index].extFail = 0;
    for (const c of chaos) {
      const active = tick >= c.start && tick < c.end;
      const onset = tick === c.start;
      if (onset) {
        events.push({ t: roundTo(c.start / TPS, 1), endT: c.end <= ticks ? roundTo(c.end / TPS, 1) : undefined, kind: 'chaos', label: c.label, nodeId: c.nodes.length === 1 ? nodes[c.nodes[0]].id : undefined });
      }
      if (!active) continue;
      const ev = c.ev;
      switch (ev.type) {
        case 'kill_node':
          for (const i of c.nodes) {
            if (nodes[i].kind === 'sql' && ev.target.role === 'replica') replicaKill[i] += 1;
            else if (nodes[i].kind === 'sql' && ev.target.role === 'primary') st[i].primaryForcedDown = true;
            else forcedDown[i] = 1;
          }
          break;
        case 'kill_replica':
          for (const i of c.nodes) replicaKill[i] += 1;
          break;
        case 'kill_region':
          for (const i of c.nodes) forcedDown[i] = 1;
          break;
        case 'kill_az':
          for (const i of c.nodes) {
            const n = nodes[i];
            if (n.az !== 'spread') forcedDown[i] = 1;
            else if (n.kind === 'sql') {
              // Primary lives in AZ a; replicas round-robin from AZ b.
              if (ev.az === 'a') st[i].primaryForcedDown = true;
              const r = (n.config as NodeConfigMap['sql']).readReplicas;
              let lost = 0;
              for (let j = 0; j < r; j++) if (['b', 'c', 'a'][j % 3] === ev.az) lost++;
              replicaKill[i] += lost;
            } else alive[i] *= 2 / 3;
          }
          break;
        case 'edge_latency':
          for (const i of c.edges) es[i].extraMs += ev.addMs;
          break;
        case 'packet_loss':
          for (const i of c.edges) es[i].loss = 1 - (1 - es[i].loss) * (1 - ev.rate);
          break;
        case 'partition_regions':
          for (const i of c.edges) es[i].loss = 1;
          break;
        case 'flush_cache':
          if (onset) for (const i of c.nodes) if (nodes[i].kind === 'cache') st[i].fill = 0;
          break;
        case 'db_failover':
          if (onset) {
            for (const i of c.nodes) {
              if (nodes[i].kind !== 'sql') continue;
              const cfg = nodes[i].config as NodeConfigMap['sql'];
              const dur = cfg.readReplicas > 0 ? models.sql.failoverSec : models.sql.coldRestartSec;
              st[i].primaryDownUntil = tick + dur * TPS;
              st[i].failoverEvents++;
              const lost = cfg.replication === 'async' ? lam[i * NCLS + CLS.write] * st[i].lagSec : 0;
              totLost += lost;
              events.push({ t: roundTo(t, 1), kind: 'failover', label: `${nodes[i].label}: primary down, ${cfg.readReplicas > 0 ? `promoting a replica (${dur}s)` : `no replica, cold restart (${dur}s)`}${lost > 0.5 ? `, ~${Math.round(lost)} async writes lost` : ''}`, nodeId: nodes[i].id });
            }
          }
          break;
        case 'external_5xx':
          for (const i of c.nodes) st[i].extFail = Math.max(st[i].extFail, ev.rate);
          break;
      }
    }
    for (const n of nodes) {
      const s = st[n.index];
      const down = forcedDown[n.index] === 1;
      if (down && !s.down) s.downSince = tick;
      s.down = down;
      if (alive[n.index] < s.aliveFrac - 1e-9) {
        s.aliveDropTick = tick;
        s.aliveDropFrac = s.aliveFrac - alive[n.index];
      }
      s.aliveFrac = alive[n.index];
      s.replicasKilled = replicaKill[n.index];
      if (n.kind === 'sql') {
        // Primary failure through a node kill or AZ: schedule a failover once.
        const cfg = n.config as NodeConfigMap['sql'];
        if (!s.primaryForcedDown) s.primaryEpisode = false;
        if (s.primaryForcedDown && !s.primaryEpisode) {
          // One failover per loss: the promoted replica lives elsewhere, so the same outage
          // doesn't knock it over again. With no replica, the primary waits for a cold restart.
          s.primaryEpisode = true;
          const replicasLeft = cfg.readReplicas - s.replicasKilled;
          const dur = replicasLeft > 0 ? models.sql.failoverSec : models.sql.coldRestartSec;
          {
            s.primaryDownUntil = tick + dur * TPS;
            s.failoverEvents++;
            const lost = cfg.replication === 'async' ? lam[n.index * NCLS + CLS.write] * s.lagSec : 0;
            totLost += lost;
            events.push({ t: roundTo(t, 1), kind: 'failover', label: `${n.label}: primary lost, ${replicasLeft > 0 ? `failing over to a replica (${dur}s)` : `no replica left, cold restart (${dur}s)`}${lost > 0.5 ? `, ~${Math.round(lost)} async writes lost` : ''}`, nodeId: n.id });
          }
        }
        s.primaryForcedDown = false;
      }
    }

    /* ---- pending instances become warm ---- */
    for (const s of st) {
      if (s.pending.length && s.pending[0].ready <= tick) s.pending = s.pending.filter((p) => p.ready > tick);
    }

    /* ---- connection pools ---- */
    for (const n of nodes) {
      if (n.kind !== 'sql') continue;
      const cfg = n.config as NodeConfigMap['sql'];
      const vcpu = models.sql.vcpu[cfg.instanceSize];
      const perInst = cfg.maxConnections > 0 ? cfg.maxConnections : vcpu * models.sql.connectionsPerVcpu;
      const s = st[n.index];
      s.poolMax = perInst * cfg.shards * (1 + Math.max(0, cfg.readReplicas - s.replicasKilled));
      let demand = 0;
      for (const ei of n.in) {
        const src = nodes[edges[ei].src];
        if (src.kind === 'service') demand += st[src.index].instances * (src.config as NodeConfigMap['service']).dbPoolSize;
        else if (src.kind === 'worker') demand += st[src.index].instances * Math.min(20, (src.config as NodeConfigMap['worker']).concurrency);
      }
      s.poolDemand = demand;
      s.poolFail = demand > s.poolMax ? 1 - s.poolMax / demand : 0;
    }

    /* ---- breakers ---- */
    for (const e of edges) {
      const s = es[e.index];
      if (!callerBreaker[e.src]) {
        allow[e.index] = 1;
        continue;
      }
      let f = 0;
      let r = 0;
      for (let c = 0; c < NCLS; c++) {
        f += ratePrev[e.index * NCLS + c] * Math.min(1, fFast[e.index * NCLS + c] + fSlow[e.index * NCLS + c]);
        r += ratePrev[e.index * NCLS + c];
      }
      const frac = r > models.breaker.minRps * DT ? f / r : 0;
      s.ewmaFail = s.ewmaFail * 0.7 + frac * 0.3;
      if (s.breaker === 0 && s.ewmaFail > models.breaker.openThreshold && r > models.breaker.minRps) {
        s.breaker = 1;
        s.openUntil = tick + models.breaker.openSec * TPS;
        events.push({ t: roundTo(t, 1), kind: 'breaker', label: `Breaker opens: ${nodes[e.src].label} → ${nodes[e.dst].label}`, nodeId: nodes[e.src].id });
      } else if (s.breaker === 1 && tick >= s.openUntil) {
        s.breaker = 2;
      } else if (s.breaker === 2) {
        if (frac > models.breaker.openThreshold) {
          s.breaker = 1;
          s.openUntil = tick + models.breaker.openSec * TPS;
        } else if (frac < 0.2) {
          s.breaker = 0;
          s.ewmaFail = frac;
          events.push({ t: roundTo(t, 1), kind: 'breaker', label: `Breaker closes: ${nodes[e.src].label} → ${nodes[e.dst].label}`, nodeId: nodes[e.src].id });
        }
      }
      allow[e.index] = s.breaker === 0 ? 1 : s.breaker === 1 ? 0 : models.breaker.halfOpenFraction;
    }

    /* ---- forward pass ---- */
    lam.fill(0);
    baseRate.fill(0);
    const hotActive = sc.keyspace.hotKeyShare > 0 && t >= sc.keyspace.hotKeyStartSec && (sc.keyspace.hotKeyEndSec === undefined || t < sc.keyspace.hotKeyEndSec);
    const hotShare = hotActive ? sc.keyspace.hotKeyShare : 0;
    const shape = shapeMultiplier(sc, t);
    tickNow = tick;
    hotNow = hotShare;
    if (tick % TPS === 0) {
      // one noise value per client per second
      for (const i of clientIx) clientNoise[i] = 1 + sc.noise * (2 * noiseRng.next() - 1);
    }
    followerFwdNext.fill(0);

    for (const ni of g.order) {
      const n = nodes[ni];
      const s = st[ni];
      const base = ni * NCLS;
      // Inbound from edges.
      for (const ei of n.in) {
        const e = edges[ei];
        if (e.kind === 'replication') continue;
        const src = e.lagged ? ratePrev : rate;
        for (let c = 0; c < NCLS; c++) lam[base + c] += src[ei * NCLS + c];
      }
      if (n.kind === 'client') {
        const mult = clientWeight[ni] * shape.all * clientNoise[ni];
        lam[base + CLS.read] = mult * clientMix[base + CLS.read];
        lam[base + CLS.write] = mult * clientMix[base + CLS.write] * shape.write;
        lam[base + CLS.static] = mult * clientMix[base + CLS.static];
      }
      // Followers forward their writes to the leader (seen one tick later).
      if (n.kind === 'sql') lam[base + CLS.write] += followerFwd[ni];

      processNode(n, s, tick, t, hotShare);
      if (!isFinite(lam[base]) || lam[base] + lam[base + 1] + lam[base + 2] > 1e10) {
        throw new SimError(`Traffic ran away at "${n.label}" (a loop that amplifies requests). Break the loop or add a queue.`);
      }

      // Route outward.
      route(n, s, tick);
    }

    /* ---- reverse pass: composite failure and latency ---- */
    for (let oi = g.order.length - 1; oi >= 0; oi--) composite(nodes[g.order[oi]]);

    /* ---- per-attempt edge failure for next tick ---- */
    for (const e of edges) {
      if (e.kind === 'replication') continue;
      const T = callerTimeout[e.src];
      const R = callerRetries[e.src];
      const sE = es[e.index];
      for (let c = 0; c < NCLS; c++) {
        const k = e.index * NCLS + c;
        const d = e.dst * NCLS + c;
        let fast: number;
        let slow: number;
        if (nodes[e.dst].kind === 'dns') {
          fast = viaFail[k] * (1 - viaSlow[k]);
          slow = viaFail[k] * viaSlow[k];
        } else {
          fast = pFail[d] * (1 - pSlow[d]);
          slow = pFail[d] * pSlow[d];
        }
        if (nodes[e.dst].kind === 'sql' && (nodes[e.src].kind === 'service' || nodes[e.src].kind === 'worker')) fast = 1 - (1 - fast) * (1 - st[e.dst].poolFail);
        if (isFinite(T)) {
          const tgtMean = nodes[e.dst].kind === 'dns' ? viaMean[k] : downMean[d];
          const tail = e.kind === 'async' ? 0 : latTail(lat[d], T - edgeNet(e, null) - tgtMean);
          slow += (1 - fast - slow) * Math.max(0, Math.min(1, tail));
        }
        slow = 1 - (1 - slow) * (1 - sE.loss);
        fFast[k] = clamp(fast, 0, 1);
        fSlow[k] = clamp(slow, 0, 1 - fFast[k]);
        const f = Math.min(1, fFast[k] + fSlow[k]);
        const blocked = 1 - allow[e.index];
        finalFail[k] = 1 - (1 - blocked) * (1 - dpow(f, R + 1));
      }
    }

    /* ---- latency sampling ---- */
    sampleTick();

    /* ---- metrics accumulation ---- */
    let offeredTick = 0;
    let goodTick = 0;
    for (const ci of clientIx) {
      for (let c = 0; c < NCLS; c++) {
        const r = lam[ci * NCLS + c];
        const good = r * (1 - pFail[ci * NCLS + c]);
        accOffered[c] += r;
        accGood[c] += good;
        offeredTick += r;
        goodTick += good;
        if (c === CLS.write) {
          totWrites += r * DT;
          sumWrite += r;
        }
        if (c === CLS.read) {
          accReads += r;
          totReads += r * DT;
        }
      }
    }
    totOffered += offeredTick * DT;
    totGood += goodTick * DT;
    sumOffered += offeredTick;
    sumGoodAll += goodTick;
    let staleTick = 0;
    for (const n of nodes) {
      const s = st[n.index];
      const i = n.index;
      const lamTot = lam[i * NCLS] + lam[i * NCLS + 1] + lam[i * NCLS + 2];
      accNode.util[i] += s.util;
      accNode.inst[i] += nodeInstances(n, s);
      accNode.rps[i] += lamTot;
      let errW = 0;
      for (let c = 0; c < NCLS; c++) errW += lam[i * NCLS + c] * ownFail[i * NCLS + c];
      accNode.err[i] += lamTot > 0 ? errW / lamTot : s.down ? 1 : 0;
      accNode.queue[i] += n.kind === 'queue' ? s.depth[0] + s.depth[1] + s.depth[2] : s.backlog;
      accNode.hit[i] += s.hit;
      accNode.lag[i] += s.lagSec;
      let lw = 0;
      for (let c = 0; c < NCLS; c++) lw += lam[i * NCLS + c] * latMean(lat[i * NCLS + c]);
      accNode.lat[i] += lamTot > 0 ? lw / lamTot : 0;
      accNode.down[i] += s.down || (n.kind === 'sql' && s.primaryDownUntil > tick) ? 1 : 0;
      staleTick += s.stale;
      if (n.kind === 'queue') maxQueueLag = Math.max(maxQueueLag, s.lagSecQ);
    }
    accStaleReads += staleTick;
    totStale += staleTick * DT;
    for (const e of edges) {
      let r = 0;
      let f = 0;
      let b = 0;
      for (let c = 0; c < NCLS; c++) {
        const k = e.index * NCLS + c;
        r += rate[k];
        b += baseRate[k];
        f += rate[k] * Math.min(1, fFast[k] + fSlow[k]);
      }
      accEdgeRps[e.index] += r;
      accEdgeErr[e.index] += r > 0 ? f / r : 0;
      accEdgeBase[e.index] += b;
      totEdgeRate += r;
      totEdgeBase += b;
    }
    const costNow = tickCost();
    accCost += costNow;

    /* ---- autoscaling ---- */
    autoscale(tick, t);

    /* ---- end of second ---- */
    if ((tick + 1) % TPS === 0 || tick === ticks - 1) {
      const nT = (tick % TPS) + 1;
      series.t.push(sec);
      let offAll = 0;
      let goodAll = 0;
      for (let c = 0; c < NCLS; c++) {
        const cs = series.classes[CLASS_NAMES[c]];
        cs.offered.push(roundTo(accOffered[c] / nT, 1));
        cs.good.push(roundTo(accGood[c] / nT, 1));
        cs.p50.push(roundTo(hist[c].quantile(0.5), 2));
        cs.p95.push(roundTo(hist[c].quantile(0.95), 2));
        cs.p99.push(roundTo(hist[c].quantile(0.99), 2));
        runHist[c].merge(hist[c]);
        hist[c].reset();
        offAll += accOffered[c] / nT;
        goodAll += accGood[c] / nT;
      }
      series.overall.offered.push(roundTo(offAll, 1));
      series.overall.good.push(roundTo(goodAll, 1));
      series.overall.p50.push(roundTo(histAll.quantile(0.5), 2));
      series.overall.p95.push(roundTo(histAll.quantile(0.95), 2));
      series.overall.p99.push(roundTo(histAll.quantile(0.99), 2));
      runHistAll.merge(histAll);
      histAll.reset();
      series.errorRate.push(roundTo(offAll > 0 ? 1 - goodAll / offAll : 0, 5));
      series.cost.push(roundTo(accCost / nT, 0));
      series.stale.push(roundTo(accReads > 0 ? accStaleReads / accReads : 0, 5));
      peakCost = Math.max(peakCost, accCost / nT);
      sumCost += accCost / nT;
      peakOffered = Math.max(peakOffered, offAll);
      for (const n of nodes) {
        const i = n.index;
        const ns = nodeSeries[i];
        ns.util.push(roundTo(accNode.util[i] / nT, 3));
        ns.instances.push(roundTo(accNode.inst[i] / nT, 1));
        ns.rps.push(roundTo(accNode.rps[i] / nT, 1));
        ns.err.push(roundTo(accNode.err[i] / nT, 4));
        ns.queue.push(roundTo(accNode.queue[i] / nT, 0));
        ns.latencyMs.push(roundTo(accNode.lat[i] / nT, 2));
        ns.down.push(accNode.down[i] / nT > 0.5 ? 1 : 0);
        if (ns.hit) ns.hit.push(roundTo(accNode.hit[i] / nT, 3));
        if (ns.lag) ns.lag.push(roundTo(accNode.lag[i] / nT, 3));
      }
      for (const e of edges) {
        edgeSeries[e.index].rps.push(roundTo(accEdgeRps[e.index] / nT, 1));
        edgeSeries[e.index].err.push(roundTo(accEdgeErr[e.index] / nT, 4));
      }
      const b = findBottleneck(sec, nT);
      if (b) bottlenecks.push(b);
      for (const k of Object.keys(accNode) as (keyof typeof accNode)[]) accNode[k].fill(0);
      accEdgeRps.fill(0);
      accEdgeErr.fill(0);
      accEdgeBase.fill(0);
      accOffered.fill(0);
      accGood.fill(0);
      accCost = 0;
      accStaleReads = 0;
      accReads = 0;
      if (input.onProgress && sec % 30 === 0) input.onProgress(tick / ticks);
    }

    ratePrev.set(rate);
    const tmp = followerFwd;
    followerFwd = followerFwdNext;
    followerFwdNext = tmp;
  }

  /* ================================================================ */
  /*  Node physics                                                    */
  /* ================================================================ */
  function nodeInstances(n: CNode, s: NodeState): number {
    switch (n.kind) {
      case 'service':
      case 'worker':
        return (s.instances - pendingCount(s)) * s.aliveFrac * (s.down ? 0 : 1);
      case 'cache':
        return s.down ? 0 : (n.config as NodeConfigMap['cache']).clusterNodes * s.aliveFrac;
      case 'sql': {
        const c = n.config as NodeConfigMap['sql'];
        return s.down ? 0 : c.shards * (1 + Math.max(0, c.readReplicas - s.replicasKilled));
      }
      case 'nosql':
        return s.down ? 0 : (n.config as NodeConfigMap['nosql']).partitions;
      case 'search': {
        const c = n.config as NodeConfigMap['search'];
        return s.down ? 0 : c.shards * (1 + c.replicas) * s.aliveFrac;
      }
      case 'queue':
        return s.down ? 0 : (n.config as NodeConfigMap['queue']).partitions;
      default:
        return s.down ? 0 : 1;
    }
  }

  function pendingCount(s: NodeState): number {
    let p = 0;
    for (const x of s.pending) p += x.n;
    return p;
  }

  /** Fluid backlog: carries load past saturation into later ticks. Returns {shift ms, rejectFrac}. */
  function backlogStep(s: NodeState, lamTot: number, cap: number, maxSec: number): { shiftMs: number; reject: number } {
    if (cap <= 0) {
      s.backlog = 0;
      return { shiftMs: 0, reject: lamTot > 0 ? 1 : 0 };
    }
    s.backlog = Math.max(0, s.backlog + (lamTot - cap) * DT);
    let reject = 0;
    const maxB = cap * maxSec;
    if (s.backlog > maxB) {
      const excess = s.backlog - maxB;
      reject = lamTot > 0 ? Math.min(1, excess / (lamTot * DT)) : 0;
      s.backlog = maxB;
    }
    return { shiftMs: (s.backlog / cap) * 1000, reject };
  }

  function setAll(i: number, fixed: number) {
    for (let c = 0; c < NCLS; c++) setLat(lat[i * NCLS + c], fixed, 0, 0, 1, 0);
  }

  function processNode(n: CNode, s: NodeState, tick: number, t: number, hot: number) {
    const i = n.index;
    const b = i * NCLS;
    const lr = lam[b + CLS.read];
    const lw = lam[b + CLS.write];
    const ls = lam[b + CLS.static];
    const lt = lr + lw + ls;
    for (let c = 0; c < NCLS; c++) {
      ownFail[b + c] = 0;
      ownSlow[b + c] = 0;
      passFrac[b + c] = 1;
    }
    s.stale = 0;
    s.rejectFrac = 0;
    if (s.down && n.kind !== 'client') {
      for (let c = 0; c < NCLS; c++) ownFail[b + c] = 1;
      setAll(i, net.fastFailMs);
      s.util = 0;
      s.capacity = 0;
      s.hit = 0;
      if (n.kind === 'queue') s.outflow = 0;
      return;
    }
    // Requests to instances that died but haven't been noticed yet fail fast.
    const undetected = tick - s.aliveDropTick < partialDetectTicks[i] ? s.aliveDropFrac : 0;

    switch (n.kind) {
      case 'client':
        setAll(i, 0);
        s.util = 0;
        break;
      case 'dns':
        setAll(i, models.dns.fixedMs);
        s.util = 0;
        break;
      case 'lb':
        setAll(i, models.lb.fixedMs);
        s.util = 0;
        break;
      case 'gateway': {
        const cfg = n.config as NodeConfigMap['gateway'];
        setAll(i, models.gateway.fixedMs + (cfg.auth ? models.gateway.authMs : 0));
        if (cfg.rateLimitRps > 0 && lt > cfg.rateLimitRps) {
          const rej = 1 - cfg.rateLimitRps / lt;
          for (let c = 0; c < NCLS; c++) ownFail[b + c] = rej;
          s.rejectFrac = rej;
        }
        s.util = cfg.rateLimitRps > 0 ? lt / cfg.rateLimitRps : 0;
        break;
      }
      case 'cdn': {
        const cfg = n.config as NodeConfigMap['cdn'];
        setAll(i, models.cdn.fixedMs);
        const hs = cfg.cacheStatic ? cacheHitRatio(staticBins, Infinity, 'lru', ls, cfg.ttlSec) : 0;
        const hr = cfg.cacheApiReads ? cacheHitRatio(keys, Infinity, 'lru', lr, cfg.ttlSec) * (lr / Math.max(1e-9, lr + lw)) : 0;
        passFrac[b + CLS.static] = 1 - hs;
        passFrac[b + CLS.read] = 1 - (hot > 0 && cfg.cacheApiReads ? hot + (1 - hot) * hr : hr);
        s.hit = ls + lr > 0 ? (ls * hs + lr * (1 - passFrac[b + CLS.read])) / (ls + lr) : hs;
        s.util = 0;
        break;
      }
      case 'service': {
        const cfg = n.config as NodeConfigMap['service'];
        const warm = Math.max(0, (s.instances - pendingCount(s)) * s.aliveFrac);
        const cpu = [cfg.cpuMsPerRequest, cfg.cpuMsPerRequest * models.service.writeCpuFactor, cfg.cpuMsPerRequest * models.service.staticCpuFactor];
        const work = lr * cpu[0] + lw * cpu[1] + ls * cpu[2]; // cpu-ms per second
        const meanCpu = lt > 0 ? work / lt : cfg.cpuMsPerRequest;
        const muSec = 1000 / meanCpu;
        const cap = warm * cfg.vcpu * muSec;
        s.capacity = cap;
        const w = mmcWait(lt, Math.max(warm, 1e-9), cfg.vcpu, muSec);
        const bl = backlogStep(s, lt, cap, models.service.maxBacklogSec);
        s.util = cap > 0 ? lt / cap : lt > 0 ? 10 : 0;
        // Requests waiting on slow dependencies hold a thread/connection each (Little's law).
        // Past the in-flight limit new requests are refused, which is how a slow database
        // takes down the services in front of it.
        let inflight = 0;
        for (let c = 0; c < NCLS; c++) inflight += (lam[b + c] * (1 - ownFail[b + c]) * downMean[b + c]) / 1000;
        const limit = warm * cfg.vcpu * models.service.maxInFlightPerVcpu;
        const refuse = inflight > limit && limit > 0 ? 1 - limit / inflight : 0;
        s.inflightUtil = limit > 0 ? inflight / limit : 0;
        for (let c = 0; c < NCLS; c++) {
          setLat(lat[b + c], models.service.fixedMs, bl.shiftMs, s.backlog > 0 ? 0 : w.pw, w.thetaPerMs, 1 / cpu[c]);
          ownFail[b + c] = 1 - (1 - bl.reject) * (1 - undetected) * (1 - refuse);
        }
        s.rejectFrac = 1 - (1 - bl.reject) * (1 - refuse);
        break;
      }
      case 'worker': {
        const cfg = n.config as NodeConfigMap['worker'];
        const warm = Math.max(0, (s.instances - pendingCount(s)) * s.aliveFrac);
        // Each message holds a slot for processing plus its downstream calls (Little's law),
        // weighted by the classes actually flowing.
        let dm = 0;
        if (lt > 0) for (let c = 0; c < NCLS; c++) dm += (lam[b + c] / lt) * downMean[b + c];
        else for (let c = 0; c < NCLS; c++) dm = Math.max(dm, downMean[b + c]);
        s.consumerCap = (warm * cfg.concurrency * 1000) / (cfg.processingMs + models.worker.fixedMs + dm);
        s.capacity = s.consumerCap;
        s.util = s.consumerCap > 0 ? lt / s.consumerCap : 0;
        for (let c = 0; c < NCLS; c++) {
          setLat(lat[b + c], models.worker.fixedMs + cfg.processingMs, 0, 0, 1, 0);
          ownFail[b + c] = undetected;
        }
        break;
      }
      case 'cache': {
        const cfg = n.config as NodeConfigMap['cache'];
        const nodesAlive = cfg.clusterNodes * s.aliveFrac;
        // Refill after a flush: every miss loads a key.
        s.fill = Math.min(s.capKeys * s.aliveFrac, s.fill + lr * (1 - s.hit) * DT);
        const base = cacheHitRatio(keys, s.fill, cfg.eviction, lr, cfg.ttlSec);
        // Read hit ratio: what cache-aside callers route on. Writes (set/invalidate) are not misses.
        s.hit = hot > 0 ? hot + (1 - hot) * base : base;
        // Throughput: the node holding the hot key sees its share; reads can go to replicas.
        const perNode = models.cache.opsPerSecPerNode;
        const hotNodeShare = hot + (1 - hot) / Math.max(1, nodesAlive);
        const readCap = perNode * (1 + cfg.replicas);
        const utilNode = (lr * hotNodeShare) / readCap + (lw * (1 / Math.max(1, nodesAlive))) / perNode;
        s.util = utilNode;
        s.capacity = nodesAlive * perNode;
        const capHot = lt > 0 ? lt / Math.max(utilNode, 1e-9) : s.capacity;
        const w = mmcWait(lt, 1, 1, capHot);
        const bl = backlogStep(s, lt, capHot, 5);
        for (let c = 0; c < NCLS; c++) {
          setLat(lat[b + c], models.cache.serviceMs, bl.shiftMs, w.pw, w.thetaPerMs, 1 / models.cache.serviceMs);
          ownFail[b + c] = 1 - (1 - bl.reject) * (1 - undetected);
        }
        break;
      }
      case 'sql': {
        const cfg = n.config as NodeConfigMap['sql'];
        const m = models.sql;
        const vcpu = m.vcpu[cfg.instanceSize];
        const leader = g.leaderOf[i];
        const primaryDown = s.primaryDownUntil > tick;
        const replicas = Math.max(0, cfg.readReplicas - s.replicasKilled);
        const readsToReplicas = cfg.readFromReplicas && replicas > 0;
        const hotW = hottestShardShare(cfg.shardKey, cfg.shards, keysW, writeSkewed ? hot : 0, 'write');
        const hotR = missShare(cfg.shardKey, cfg.shards, hottestShardShare(cfg.shardKey, cfg.shards, keys, hot, 'read'), i);
        s.hotShare = hotW;
        const shardCapMs = vcpu * 1000; // vcpu-ms per second per instance
        // Primary on the hottest shard.
        const wLoad = leader >= 0 ? 0 : lw * hotW;
        const rPrim = readsToReplicas ? 0 : lr * hotR;
        const primWork = wLoad * m.writeMsPerVcpu + rPrim * m.readMsPerVcpu;
        const primUtil = primWork / shardCapMs;
        const replUtil = readsToReplicas ? (lr * hotR * m.readMsPerVcpu) / (replicas * shardCapMs) : 0;
        s.util = Math.max(primUtil, replUtil);
        s.capacity = cfg.shards * shardCapMs / m.writeMsPerVcpu;
        // Latency: Erlang C on the busiest instance of each tier.
        const primLam = wLoad + rPrim;
        const primMeanMs = primLam > 0 ? primWork / primLam : m.writeMsPerVcpu;
        const wP = mmcWait(primLam, 1, vcpu, 1000 / primMeanMs);
        const primCap = primLam > 0 ? primLam / Math.max(primUtil, 1e-9) : shardCapMs / m.writeMsPerVcpu;
        const blP = backlogStep(s, primLam, primCap, m.maxBacklogSec);
        const replLam = readsToReplicas ? (lr * hotR) / replicas : 0;
        const wR = mmcWait(replLam, 1, vcpu, 1000 / m.readMsPerVcpu);
        const replShift = replUtil > 1 ? Math.min(m.maxBacklogSec * 1000, (replUtil - 1) * 4000) : 0;
        const replReject = replUtil > 1 + m.maxBacklogSec / 10 ? 1 - 1 / replUtil : 0;
        // Sync replication waits for a replica ack.
        let syncMs = 0;
        if (cfg.replication === 'sync' && replicas > 0) syncMs = net.crossAzMs;
        let leaderMs = 0;
        if (leader >= 0) {
          const le = edges.find((e) => e.kind === 'replication' && e.src === leader && e.dst === i);
          leaderMs = (le ? regionRtt(models, nodes[leader].region, n.region) : 0) + latMean(lat[leader * NCLS + CLS.write]);
          if (cfg.replication === 'sync' || nodes[leader].config && (nodes[leader].config as NodeConfigMap['sql']).replication === 'sync') syncMs = 0;
        }
        // Writes.
        setLat(lat[b + CLS.write], m.fixedMs + syncMs + leaderMs, blP.shiftMs, s.backlog > 0 ? 0 : wP.pw, wP.thetaPerMs, 1 / m.writeMsPerVcpu);
        let writeFail = blP.reject;
        if (primaryDown) writeFail = 1;
        if (leader >= 0) {
          const ls_ = st[leader];
          if (ls_.down || ls_.primaryDownUntil > tick) writeFail = 1;
          const le = edges.find((e) => e.kind === 'replication' && e.src === leader && e.dst === i);
          if (le && es[le.index].loss >= 1) writeFail = 1;
        }
        ownFail[b + CLS.write] = writeFail;
        // Reads.
        if (readsToReplicas) {
          setLat(lat[b + CLS.read], m.fixedMs, replShift, wR.pw, wR.thetaPerMs, 1 / m.readMsPerVcpu);
          ownFail[b + CLS.read] = replReject;
        } else {
          setLat(lat[b + CLS.read], m.fixedMs, blP.shiftMs, s.backlog > 0 ? 0 : wP.pw, wP.thetaPerMs, 1 / m.readMsPerVcpu);
          ownFail[b + CLS.read] = primaryDown && replicas === 0 ? 1 : blP.reject;
        }
        if (primaryDown && replicas === 0) ownFail[b + CLS.read] = 1;
        setLat(lat[b + CLS.static], m.fixedMs, 0, 0, 1, 1 / m.readMsPerVcpu);
        // Replica lag.
        const apply = (m.applyFactor * shardCapMs) / m.writeMsPerVcpu;
        const wh = (leader >= 0 ? lam[leader * NCLS + CLS.write] : lw) * hotW;
        if (cfg.replication === 'sync' && replicas > 0 && leader < 0) {
          s.lagBacklog = 0;
          s.lagSec = 0;
        } else if (replicas > 0 || leader >= 0) {
          s.lagBacklog = Math.max(0, s.lagBacklog + (wh - apply) * DT);
          let extra = 0;
          if (leader >= 0) {
            const le = edges.find((e) => e.kind === 'replication' && e.src === leader && e.dst === i);
            if (le) {
              extra = regionRtt(models, nodes[leader].region, n.region) / 2000;
              if (es[le.index].loss >= 1 || st[leader].down) s.lagBacklog += wh * DT; // stalled
            }
            extra += st[leader].lagSec;
          }
          s.lagSec = m.baseLagSec + s.lagBacklog / apply + extra;
        } else {
          s.lagSec = 0;
        }
        const servedByReplicas = readsToReplicas || leader >= 0;
        const writeRateAll = leader >= 0 ? lam[leader * NCLS + CLS.write] + lw : lw;
        s.stale = servedByReplicas ? lr * (1 - ownFail[b + CLS.read]) * staleFraction(keys, writeRateAll, s.lagSec, keysW) : 0;
        if (cfg.replication === 'sync' && leader < 0) s.stale = 0;
        for (let c = 0; c < NCLS; c++) ownFail[b + c] = 1 - (1 - ownFail[b + c]) * (1 - undetected);
        break;
      }
      case 'nosql': {
        const cfg = n.config as NodeConfigMap['nosql'];
        const m = models.nosql;
        const sf = m.sizeFactor[cfg.nodeSize];
        const hotR = missShare(cfg.partitionKey, cfg.partitions, hottestShardShare(cfg.partitionKey, cfg.partitions, keys, hot, 'read'), i);
        const hotW = hottestShardShare(cfg.partitionKey, cfg.partitions, keysW, writeSkewed ? hot : 0, 'write');
        s.hotShare = Math.max(hotR, hotW);
        const util = (lr * hotR) / (m.readsPerPartition * sf) + (lw * hotW) / (m.writesPerPartition * sf);
        s.util = util;
        s.capacity = cfg.partitions * m.readsPerPartition * sf;
        const RF = cfg.replicationFactor;
        const k = cfg.consistency === 'one' ? 1 : cfg.consistency === 'all' ? RF : Math.floor(RF / 2) + 1;
        let lost = 0;
        if (s.aliveFrac < 1) {
          // Replicas sit in AZs a, b, c round-robin; an AZ loss removes every third.
          lost = Math.ceil(RF / 3);
          if (RF === 1) lost = 1 / 3; // a third of partitions lose their only copy
        }
        const aliveRF = RF - (RF === 1 ? 0 : lost);
        let fail = 0;
        if (RF === 1 && s.aliveFrac < 1) fail = 1 / 3;
        else if (aliveRF < k) fail = 1;
        // Throttling: past provisioned capacity requests fail immediately.
        const throttle = util > 1 ? 1 - 1 / util : 0;
        const rhoEff = Math.min(0.95, util);
        const muMs = 1 / m.serviceMs;
        const pw = rhoEff;
        const theta = muMs * (1 - rhoEff);
        setLat(lat[b + CLS.read], m.fixedMs, 0, pw, theta, muMs * sf, Math.max(1, Math.round(aliveRF)), k);
        setLat(lat[b + CLS.write], m.fixedMs, 0, pw, theta, (muMs * sf) / 1.5, Math.max(1, Math.round(aliveRF)), k);
        setLat(lat[b + CLS.static], m.fixedMs, 0, 0, 1, muMs * sf);
        for (let c = 0; c < NCLS; c++) ownFail[b + c] = 1 - (1 - fail) * (1 - throttle);
        s.rejectFrac = throttle;
        s.stale = cfg.consistency === 'one' && RF > 1 ? lr * staleFraction(keys, lw, m.replicationLagSec, keysW) : 0;
        break;
      }
      case 'object_storage': {
        const m = models.objectStorage;
        setLat(lat[b + CLS.read], m.firstByteMs * 0.6, 0, 0, 1, 1 / (m.firstByteMs * 0.4));
        setLat(lat[b + CLS.static], m.firstByteMs * 0.6, 0, 0, 1, 1 / (m.firstByteMs * 0.4));
        setLat(lat[b + CLS.write], m.writeMs * 0.6, 0, 0, 1, 1 / (m.writeMs * 0.4));
        s.util = 0;
        break;
      }
      case 'queue': {
        const cfg = n.config as NodeConfigMap['queue'];
        const m = models.queue;
        const pubCap = cfg.partitions * m.msgsPerSecPerPartition;
        const inflow = lt;
        const reject = inflow > pubCap ? 1 - pubCap / inflow : 0;
        for (let c = 0; c < NCLS; c++) {
          setLat(lat[b + c], m.publishMs, 0, 0, 1, 0);
          ownFail[b + c] = reject;
          s.depth[c] += (lam[b + c] * (1 - reject) + s.nack[c]) * DT;
          s.nack[c] = 0;
        }
        s.rejectFrac = reject;
        s.util = pubCap > 0 ? inflow / pubCap : 0;
        s.capacity = pubCap;
        // Consumption limited by workers' capacity (last tick).
        let consumerCap = 0;
        for (const ei of n.out) consumerCap += st[edges[ei].dst].down ? 0 : st[edges[ei].dst].consumerCap;
        const depthTot = s.depth[0] + s.depth[1] + s.depth[2];
        const out = Math.min(depthTot / DT, consumerCap);
        s.outflow = out;
        const retention = cfg.retentionHours * 3600;
        // Oldest message age ≈ depth / drain rate. Past retention, the oldest messages are deleted.
        s.lagSecQ = out > 1e-9 ? depthTot / out : depthTot > 1 ? sc.durationSec : 0;
        const fracOut = depthTot > 0 ? (out * DT) / depthTot : 0;
        let dropFrac = 0;
        if (s.lagSecQ > retention && depthTot > 0) {
          const keep = out * retention;
          dropFrac = Math.max(0, (depthTot - keep) / depthTot);
        }
        for (let c = 0; c < NCLS; c++) {
          const drop = s.depth[c] * dropFrac;
          totLost += drop;
          s.dropped += drop;
          s.depth[c] -= drop;
        }
        // Deliveries per class onto consumer edges, split by consumer capacity.
        const share = new Float64Array(NCLS);
        for (let c = 0; c < NCLS; c++) share[c] = depthTot > 0 ? (s.depth[c] * fracOut) / DT : 0;
        for (let c = 0; c < NCLS; c++) s.depth[c] = Math.max(0, s.depth[c] - share[c] * DT);
        for (const ei of n.out) {
          const cap = st[edges[ei].dst].down ? 0 : st[edges[ei].dst].consumerCap;
          const frac = consumerCap > 0 ? cap / consumerCap : 0;
          for (let c = 0; c < NCLS; c++) {
            const r = share[c] * frac;
            baseRate[ei * NCLS + c] = r;
            rate[ei * NCLS + c] = r;
            stepP[ei * NCLS + c] = frac;
          }
        }
        break;
      }
      case 'search': {
        const cfg = n.config as NodeConfigMap['search'];
        const m = models.search;
        const q = m.qpsPerNode[cfg.nodeSize];
        const copies = (1 + cfg.replicas) * s.aliveFrac;
        const readUtil = lr / (copies * q);
        const writeUtil = (lw * m.indexCostFactor) / (cfg.shards * q);
        const util = readUtil + writeUtil;
        s.util = util;
        s.capacity = copies * q;
        const rho = Math.min(0.97, util);
        const muMs = 1 / m.serviceMs;
        const bl = backlogStep(s, lt, lt > 0 ? lt / Math.max(util, 1e-9) : copies * q, 10);
        setLat(lat[b + CLS.read], 1, bl.shiftMs, rho, muMs * (1 - rho), muMs, cfg.shards, cfg.shards);
        setLat(lat[b + CLS.write], 1, bl.shiftMs, rho, muMs * (1 - rho), muMs / m.indexCostFactor);
        setLat(lat[b + CLS.static], 1, 0, 0, 1, muMs);
        let fail = bl.reject;
        if (cfg.replicas === 0 && s.aliveFrac < 1) fail = 1; // some shard lost its only copy
        for (let c = 0; c < NCLS; c++) ownFail[b + c] = 1 - (1 - fail) * (1 - undetected);
        break;
      }
      case 'external_api': {
        const cfg = n.config as NodeConfigMap['external_api'];
        const j = models.external.jitterFraction;
        for (let c = 0; c < NCLS; c++) setLat(lat[b + c], cfg.latencyMs * (1 - j), 0, 0, 1, 1 / (cfg.latencyMs * j));
        const limited = cfg.rateLimitRps > 0 && lt > cfg.rateLimitRps ? 1 - cfg.rateLimitRps / lt : 0;
        const fail = 1 - (1 - limited) * (1 - cfg.failureRate) * (1 - s.extFail);
        for (let c = 0; c < NCLS; c++) ownFail[b + c] = fail;
        s.rejectFrac = limited;
        s.util = cfg.rateLimitRps > 0 ? lt / cfg.rateLimitRps : 0;
        break;
      }
    }
  }

  /* ---------- routing ---------- */
  function route(n: CNode, s: NodeState, tick: number) {
    const i = n.index;
    const b = i * NCLS;
    if (n.kind === 'queue') return; // set in processNode
    for (const ei of n.out) for (let c = 0; c < NCLS; c++) stepP[ei * NCLS + c] = 0;

    if (n.role === 'client' || n.role === 'split') {
      for (let c = 0; c < NCLS; c++) {
        const served = lam[b + c] * (1 - ownFail[b + c]) * passFrac[b + c];
        const elig = eligibleSplit(nodes, edges, n, c);
        if (elig.length === 0) continue;
        if (n.kind === 'dns') {
          routeDns(n, c, elig, tick);
          continue;
        }
        const w = splitWeights(n, elig, c, tick);
        for (let j = 0; j < elig.length; j++) {
          const ei = elig[j];
          stepP[ei * NCLS + c] = w[j];
          emit(ei, c, served * w[j]);
        }
      }
      return;
    }
    if (n.role === 'call') {
      // Cache-aside: reads try caches first; stores and search see only the misses.
      let hit = 0;
      let cacheEdges = 0;
      for (const ei of n.out) {
        const e = edges[ei];
        if (nodes[e.dst].kind === 'cache' && e.mask & (1 << CLS.read)) {
          const k = ei * NCLS + CLS.read;
          hit += st[e.dst].hit * (1 - finalFail[k]);
          cacheEdges++;
        }
      }
      if (cacheEdges > 1) hit = 1 - dpow(1 - hit / cacheEdges, cacheEdges);
      for (let c = 0; c < NCLS; c++) {
        const served = lam[b + c] * (1 - ownFail[b + c]);
        for (const ei of n.out) {
          const e = edges[ei];
          if (!(e.mask & (1 << c)) || e.kind === 'replication') continue;
          const dk = nodes[e.dst].kind;
          let p = 1;
          if (c === CLS.read && cacheEdges > 0 && dk !== 'cache' && dk !== 'external_api' && dk !== 'queue' && dk !== 'lb' && dk !== 'service' && dk !== 'gateway') p = 1 - hit;
          stepP[ei * NCLS + c] = p;
          emit(ei, c, served * p);
        }
      }
      // Workers whose processing fails push the message back (nack) for redelivery.
      if (n.kind === 'worker') {
        for (const ie of n.in) {
          const q = edges[ie].src;
          if (nodes[q].kind !== 'queue') continue;
          for (let c = 0; c < NCLS; c++) st[q].nack[c] += rate[ie * NCLS + c] * pFail[b + c];
        }
      }
    }
    // Followers forward writes to the leader (counted in the leader's load next tick).
    if (n.kind === 'sql' && g.leaderOf[i] >= 0) followerFwdNext[g.leaderOf[i]] += lam[b + CLS.write] * (1 - ownFail[b + CLS.write]);
  }

  function emit(ei: number, c: number, r: number) {
    const k = ei * NCLS + c;
    const al = allow[ei];
    baseRate[k] = r;
    const retry = retryBuf[(ei * L + (tickNow % L)) * NCLS + c];
    retryBuf[(ei * L + (tickNow % L)) * NCLS + c] = 0;
    const total = (r + retry) * al;
    rate[k] = total;
    // Schedule retries of this tick's failures.
    const src = edges[ei].src;
    const R = callerRetries[src];
    if (R <= 0 || total <= 0) return;
    const ff = fFast[k];
    const fs = fSlow[k];
    const f = Math.min(1, ff + fs);
    if (f <= 0) return;
    const budget = f >= 1 ? R / (R + 1) : (1 - dpow(f, R)) / (1 - dpow(f, R + 1));
    const T = callerTimeout[src];
    const base = models.retry.baseBackoffMs;
    const spreadMs = callerBackoff[src] ? base * dpow(2, Math.min(R, 4)) : 0;
    scheduleRetry(ei, c, total * ff * budget, net.fastFailMs, spreadMs);
    scheduleRetry(ei, c, total * fs * budget, Math.min(T, 60_000), spreadMs);
  }

  function scheduleRetry(ei: number, c: number, r: number, delayMs: number, spreadMs: number) {
    if (r <= 0) return;
    const d0 = Math.max(1, Math.round(delayMs / 100));
    const span = Math.max(1, Math.round(spreadMs / 100));
    const per = r / span;
    for (let j = 0; j < span; j++) {
      const d = Math.min(L - 1, d0 + j);
      retryBuf[(ei * L + ((tickNow + d) % L)) * NCLS + c] += per;
    }
  }

  function splitWeights(n: CNode, elig: number[], c: number, tick: number): Float64Array {
    const w = new Float64Array(elig.length);
    const up: boolean[] = elig.map((ei) => !knownDown(n.index, edges[ei].dst, tick));
    const anyUp = up.some(Boolean);
    let sum = 0;
    for (let j = 0; j < elig.length; j++) {
      if (anyUp && !up[j]) continue;
      const d = edges[elig[j]].dst;
      let x = 1;
      if (n.kind === 'lb') {
        const alg = (n.config as NodeConfigMap['lb']).algorithm;
        if (alg === 'least_conn') {
          const cap = st[d].capacity;
          const used = (lam[d * NCLS] + lam[d * NCLS + 1] + lam[d * NCLS + 2]);
          x = cap > 0 ? Math.max(cap * 0.05, cap - used * 0) : 1;
        }
      }
      w[j] = x;
      sum += x;
    }
    for (let j = 0; j < elig.length; j++) w[j] = sum > 0 ? w[j] / sum : 1 / elig.length;
    // Hash routing pins the celebrity key's reads to one target.
    if (n.kind === 'lb' && (n.config as NodeConfigMap['lb']).algorithm === 'hash' && c === CLS.read && hotNow > 0) {
      let first = -1;
      for (let j = 0; j < elig.length; j++) if (w[j] > 0) { first = j; break; }
      if (first >= 0) {
        for (let j = 0; j < elig.length; j++) w[j] *= 1 - hotNow;
        w[first] += hotNow;
      }
    }
    return w;
  }

  function routeDns(n: CNode, c: number, elig: number[], tick: number) {
    const cfg = n.config as NodeConfigMap['dns'];
    const up = elig.map((ei) => !knownDown(n.index, edges[ei].dst, tick));
    const anyUp = up.some(Boolean);
    const outPos = new Map(n.out.map((ei, j) => [ei, j]));
    for (const ie of n.in) {
      const origin = nodes[edges[ie].src];
      const probs = dnsProb.get(ie)!;
      for (let j = 0; j < n.out.length; j++) probs[j * NCLS + c] = 0;
      const lamIn = rate[ie * NCLS + c] * (1 - ownFail[n.index * NCLS + c]);
      let chosen: number[] = [];
      if (cfg.policy === 'round_robin') chosen = elig.filter((_, j) => !anyUp || up[j]);
      else if (cfg.policy === 'failover') {
        const firstUp = elig.findIndex((_, j) => up[j]);
        chosen = [elig[firstUp >= 0 ? firstUp : 0]];
      } else {
        // geo: nearest healthy region to the client
        let best = Infinity;
        for (let j = 0; j < elig.length; j++) {
          if (anyUp && !up[j]) continue;
          const d = nodes[edges[elig[j]].dst];
          const dist = d.kind === 'cdn' ? 0 : regionRtt(models, origin.region, d.region);
          if (dist < best - 1e-9) {
            best = dist;
            chosen = [elig[j]];
          } else if (Math.abs(dist - best) <= 1e-9) chosen.push(elig[j]);
        }
      }
      for (const ei of chosen) {
        const p = 1 / chosen.length;
        probs[outPos.get(ei)! * NCLS + c] = p;
      }
    }
    // Aggregate edge rates and stepP (rate-weighted) from per-origin choices.
    let totalIn = 0;
    for (const ie of n.in) totalIn += rate[ie * NCLS + c] * (1 - ownFail[n.index * NCLS + c]);
    for (let j = 0; j < n.out.length; j++) {
      const ei = n.out[j];
      let r = 0;
      for (const ie of n.in) r += rate[ie * NCLS + c] * (1 - ownFail[n.index * NCLS + c]) * dnsProb.get(ie)![j * NCLS + c];
      stepP[ei * NCLS + c] = totalIn > 0 ? r / totalIn : 0;
      if (r > 0 || stepP[ei * NCLS + c] > 0) emit(ei, c, r);
    }
  }

  /* ---------- composite (reverse pass) ---------- */
  function callStats(e: CEdge, c: number, originRegion: Region | null): { fail: number; slowShare: number; mean: number } {
    const k = e.index * NCLS + c;
    const d = e.dst * NCLS + c;
    const R = callerRetries[e.src];
    const T = callerTimeout[e.src];
    const f = Math.min(1, fFast[k] + fSlow[k]);
    const fin = finalFail[k];
    const netMs = edgeNet(e, originRegion);
    if (e.kind === 'async') return { fail: fin, slowShare: 0, mean: netMs + models.queue.publishMs };
    const tgtMean = nodes[e.dst].kind === 'dns' ? viaMean[k] : meanMs[d];
    const slowShare = f > 0 ? fSlow[k] / f : 0;
    // Expected attempts and their cost.
    const attempts = f >= 1 ? R + 1 : (1 - dpow(f, R + 1)) / (1 - f);
    const failCost = slowShare * (isFinite(T) ? T : tgtMean + netMs) + (1 - slowShare) * (netMs + net.fastFailMs);
    const okCost = Math.min(isFinite(T) ? T : Infinity, netMs + tgtMean);
    const backoff = callerBackoff[e.src] ? models.retry.baseBackoffMs : 0;
    const mean = (attempts - 1) * (failCost + backoff) + (1 - fin) * okCost + fin * failCost;
    return { fail: fin, slowShare, mean };
  }

  function composite(n: CNode) {
    const i = n.index;
    const b = i * NCLS;
    for (let c = 0; c < NCLS; c++) {
      const own = ownFail[b + c];
      const ownMean = latMean(lat[b + c]);
      let pDown = 0;
      let slowDown = 0;
      let callMean = 0;
      if (n.role === 'client' || n.role === 'split') {
        const pass = passFrac[b + c];
        if (n.kind === 'dns') {
          // Per incoming edge (origin), then the node-level average.
          let accR = 0;
          let accF = 0;
          let accM = 0;
          for (const ie of n.in) {
            const origin = nodes[edges[ie].src].region;
            const probs = dnsProb.get(ie)!;
            let f = 0;
            let sl = 0;
            let m = 0;
            for (let j = 0; j < n.out.length; j++) {
              const p = probs[j * NCLS + c];
              if (p <= 0) continue;
              const cs = callStats(edges[n.out[j]], c, origin);
              f += p * cs.fail;
              sl += p * cs.fail * cs.slowShare;
              m += p * cs.mean;
            }
            const k = ie * NCLS + c;
            viaFail[k] = own + (1 - own) * f;
            viaSlow[k] = f > 0 ? sl / f : 0;
            viaMean[k] = ownMean + m;
            const r = rate[ie * NCLS + c];
            accR += r;
            accF += r * viaFail[k];
            accM += r * viaMean[k];
          }
          pFail[b + c] = accR > 0 ? accF / accR : own;
          pSlow[b + c] = 0;
          meanMs[b + c] = accR > 0 ? accM / accR : ownMean;
          downMean[b + c] = meanMs[b + c] - ownMean;
          continue;
        }
        for (const ei of n.out) {
          const p = stepP[ei * NCLS + c];
          if (p <= 0) continue;
          const cs = callStats(edges[ei], c, meanOriginRegion(n));
          pDown += p * cs.fail;
          slowDown += p * cs.fail * cs.slowShare;
          callMean += p * cs.mean;
        }
        pDown *= pass;
        slowDown *= pass;
        callMean *= pass;
      } else if (n.role === 'call') {
        let succ = 1;
        let slowAcc = 0;
        for (const ei of n.out) {
          const p = stepP[ei * NCLS + c];
          if (p <= 0) continue;
          const e = edges[ei];
          const cs = callStats(e, c, null);
          callMean += p * cs.mean;
          if (nodes[e.dst].kind === 'cache') continue; // cache failures fall back to the store
          succ *= 1 - p * cs.fail;
          slowAcc += p * cs.fail * cs.slowShare;
        }
        pDown = 1 - succ;
        slowDown = Math.min(pDown, slowAcc);
      }
      pFail[b + c] = own + (1 - own) * pDown;
      pSlow[b + c] = pFail[b + c] > 0 ? ((1 - own) * slowDown + own * 0) / pFail[b + c] : 0;
      meanMs[b + c] = ownMean + (1 - own) * callMean;
      downMean[b + c] = (1 - own) * callMean;
    }
  }

  /* ---------- sampling ---------- */

  function sampleNode(ni: number, c: number, origin: Region, viaEdge: number, depth: number): number {
    const k = ni * NCLS + c;
    if (rng.next() < ownFail[k]) {
      sOk = false;
      return net.fastFailMs;
    }
    let t = latSample(lat[k], rng);
    if (depth > 24) {
      sOk = true;
      return t;
    }
    const n = nodes[ni];
    if (n.role === 'client' || n.role === 'split') {
      if (passFrac[k] < 1 && rng.next() >= passFrac[k]) {
        sOk = true;
        return t;
      }
      let chosen = -1;
      if (n.kind === 'dns' && viaEdge >= 0) {
        const probs = dnsProb.get(viaEdge);
        if (probs) {
          let r = rng.next();
          for (let j = 0; j < n.out.length; j++) {
            r -= probs[j * NCLS + c];
            if (r < 0) {
              chosen = n.out[j];
              break;
            }
          }
        }
      } else {
        let r = rng.next();
        for (const ei of n.out) {
          r -= stepP[ei * NCLS + c];
          if (r < 0) {
            chosen = ei;
            break;
          }
        }
      }
      if (chosen < 0) {
        sOk = true;
        return t;
      }
      t += callEdge(chosen, c, origin, depth);
      return t;
    }
    if (n.role === 'call') {
      for (const ei of n.out) {
        const p = stepP[ei * NCLS + c];
        if (p <= 0 || (p < 1 && rng.next() >= p)) continue;
        t += callEdge(ei, c, origin, depth);
        if (!sOk) {
          if (nodes[edges[ei].dst].kind === 'cache') {
            sOk = true;
            continue;
          }
          return t;
        }
      }
      sOk = true;
      return t;
    }
    sOk = true;
    return t;
  }

  function callEdge(ei: number, c: number, origin: Region, depth: number): number {
    const e = edges[ei];
    const src = e.src;
    const R = callerRetries[src];
    const T = callerTimeout[src];
    const k = ei * NCLS + c;
    const netMs = edgeNet(e, nodes[src].kind === 'dns' ? origin : null);
    if (e.kind === 'async') {
      sOk = rng.next() >= ownFail[e.dst * NCLS + c];
      return netMs + models.queue.publishMs;
    }
    let elapsed = 0;
    const pool = nodes[e.dst].kind === 'sql' && (nodes[src].kind === 'service' || nodes[src].kind === 'worker') ? st[e.dst].poolFail : 0;
    for (let a = 0; a <= R; a++) {
      if (allow[ei] < 1 && rng.next() >= allow[ei]) {
        sOk = false;
        return elapsed + net.fastFailMs;
      }
      let failed = false;
      if (pool > 0 && rng.next() < pool) {
        elapsed += net.fastFailMs;
        failed = true;
      } else if (es[ei].loss > 0 && rng.next() < es[ei].loss) {
        elapsed += isFinite(T) ? T : 3000;
        failed = true;
      } else {
        const r = sampleNode(e.dst, c, origin, ei, depth + 1);
        const tot = netMs + r;
        if (tot > T) {
          elapsed += T;
          failed = true;
        } else {
          elapsed += tot;
          failed = !sOk;
        }
      }
      if (!failed) {
        sOk = true;
        return elapsed;
      }
      if (a < R) elapsed += callerBackoff[src] ? rng.next() * models.retry.baseBackoffMs * dpow(2, a) : 0;
    }
    sOk = false;
    return elapsed;
  }

  function sampleTick() {
    for (let c = 0; c < NCLS; c++) {
      let total = 0;
      for (const ci of clientIx) total += lam[ci * NCLS + c];
      if (total <= 0) continue;
      const weight = total / K;
      // Allocate samples to clients by rate (deterministic largest remainder).
      let given = 0;
      const counts = clientIx.map((ci) => {
        const x = (lam[ci * NCLS + c] / total) * K;
        const f = Math.floor(x);
        given += f;
        return { ci, f, rem: x - f };
      });
      counts.sort((a, b2) => b2.rem - a.rem || a.ci - b2.ci);
      for (let j = 0; j < K - given; j++) counts[j % counts.length].f++;
      for (const { ci, f } of counts) {
        const origin = nodes[ci].region;
        for (let j = 0; j < f; j++) {
          let ms = sampleNode(ci, c, origin, -1, 0);
          if (ms > CLIENT_TIMEOUT_MS) ms = CLIENT_TIMEOUT_MS;
          hist[c].add(ms, weight);
          histAll.add(ms, weight);
        }
      }
    }
  }

  /* ---------- cost ---------- */
  function costByNodeOut(): Record<string, number> {
    const out: Record<string, number> = {};
    const n = Math.max(1, costTicks);
    for (const node of nodes) out[node.origId] = roundTo((out[node.origId] ?? 0) + nodeCostSum[node.index] / n, 0);
    out.egress = roundTo(egressCostSum / n, 0);
    return out;
  }

  function tickCost(): number {
    let c = 0;
    costTicks++;
    for (const n of nodes) {
      const i = n.index;
      const u = nodeMonthlyCost(n, st[i].instances, lam[i * NCLS], lam[i * NCLS + 1], lam[i * NCLS + 2], models, sc.keyspace, STATIC_KB);
      nodeCostSum[i] += u;
      c += u;
    }
    let crossKBps = 0;
    for (const e of edges) {
      if (!e.crossRegion) continue;
      crossKBps += (rate[e.index * NCLS] + rate[e.index * NCLS + 1]) * valueKB + rate[e.index * NCLS + 2] * STATIC_KB;
    }
    let outKBps = 0;
    for (const ci of clientIx) outKBps += lam[ci * NCLS + CLS.read] * valueKB + lam[ci * NCLS + CLS.write] * 0.5;
    const eg = egressMonthlyCost(outKBps, crossKBps, models);
    egressCostSum += eg;
    c += eg;
    return c;
  }

  /* ---------- autoscaling ---------- */
  function autoscale(tick: number, t: number) {
    for (const n of nodes) {
      if (n.kind !== 'service' && n.kind !== 'worker') continue;
      const cfg = n.config as NodeConfigMap['service'] & NodeConfigMap['worker'];
      if (!cfg.autoscale) continue;
      const s = st[n.index];
      s.utilAcc += s.util;
      s.utilN++;
      if (tick - s.lastScaleTick < models.service.scaleIntervalSec * TPS) continue;
      const util = s.utilAcc / Math.max(1, s.utilN);
      s.utilAcc = 0;
      s.utilN = 0;
      s.lastScaleTick = tick;
      const target = n.kind === 'service' ? cfg.targetUtilization : 0.7;
      const min = n.kind === 'service' ? cfg.minInstances : 1;
      const max = cfg.maxInstances;
      const warm = s.instances - pendingCount(s);
      if (util > target * 1.1 && s.instances < max) {
        const desired = Math.min(max, Math.ceil(warm * (Math.min(util, 20) / target)));
        const add = desired - s.instances;
        if (add > 0) {
          const warmup = n.kind === 'service' ? models.service.warmupSec : models.worker.warmupSec;
          s.pending.push({ ready: tick + warmup * TPS, n: add });
          s.instances += add;
          events.push({ t: roundTo(t, 1), kind: 'autoscale', label: `${n.label}: +${add} instance${add === 1 ? '' : 's'} (${s.instances} total, warm in ${warmup}s)`, nodeId: n.id });
        }
      } else if (util < target * 0.5 && s.instances > min && tick - s.lastScaleInTick > models.service.scaleInCooldownSec * TPS && pendingCount(s) === 0) {
        const desired = Math.max(min, Math.ceil(warm * (Math.max(util, 0.01) / target)), Math.floor(s.instances * 0.8));
        const remove = s.instances - desired;
        if (remove > 0) {
          s.instances -= remove;
          s.lastScaleInTick = tick;
          events.push({ t: roundTo(t, 1), kind: 'autoscale', label: `${n.label}: −${remove} (${s.instances} total)`, nodeId: n.id });
        }
      }
    }
  }

  /* ---------- bottleneck ---------- */
  function findBottleneck(sec: number, nT: number): Bottleneck | null {
    let best = -1;
    let score = 0;
    for (const n of nodes) {
      if (n.kind === 'client') continue;
      const i = n.index;
      const ns = nodeSeries[i];
      const last = ns.util.length - 1;
      const util = ns.util[last];
      const err = ns.err[last];
      const rps = ns.rps[last];
      const down = ns.down[last] === 1;
      let sc_ = 0;
      if (down && (rps > 0 || n.in.length > 0)) sc_ = 5;
      else if (err > 0.01 && rps > 0) sc_ = 2 + err * 2;
      else if (util >= 0.85) sc_ = util;
      if (n.kind === 'cache' && ns.hit && ns.hit[last] < 0.5 && rps > 0) sc_ = Math.max(sc_, 0.9 + (0.5 - ns.hit[last]));
      if (n.kind === 'queue' && st[i].lagSecQ > 30) sc_ = Math.max(sc_, 1.5);
      if (n.kind === 'sql' && st[i].lagSec > 5) sc_ = Math.max(sc_, 1.2);
      if (n.kind === 'sql' && st[i].poolFail > 0.01) sc_ = Math.max(sc_, 3 + st[i].poolFail);
      if (sc_ > score) {
        score = sc_;
        best = i;
      }
    }
    // Retry storm takes precedence when it amplifies a lot.
    let stormEdge = -1;
    let stormAmp = 1;
    for (const e of edges) {
      const r = edgeSeries[e.index].rps[edgeSeries[e.index].rps.length - 1];
      const bse = accEdgeBase[e.index] / nT;
      if (bse > 1 && r / bse > stormAmp) {
        stormAmp = r / bse;
        stormEdge = e.index;
      }
    }
    if (stormEdge >= 0 && stormAmp > 1.8 && score > 0.85) {
      const e = edges[stormEdge];
      return { t: sec, nodeId: nodes[e.dst].id, reason: `Retry storm: ${nodes[e.src].label} → ${nodes[e.dst].label} carries ${stormAmp.toFixed(1)}x its real load` };
    }
    if (best < 0 || score < 0.85) return null;
    return { t: sec, nodeId: nodes[best].id, reason: reasonFor(nodes[best]) };
  }

  function reasonFor(n: CNode): string {
    const s = st[n.index];
    const ns = nodeSeries[n.index];
    const last = ns.util.length - 1;
    const pct = (x: number) => `${Math.round(x * 100)}%`;
    const util = ns.util[last];
    const err = ns.err[last];
    if (ns.down[last] === 1) {
      if (n.kind === 'sql' && !s.down) return `${n.label}: primary is down, writes failing until failover completes`;
      return `${n.label} is down`;
    }
    switch (n.kind) {
      case 'service':
      case 'worker':
        if (n.kind === 'service' && s.inflightUtil > 1) return `${n.label}: every thread is stuck waiting on slow dependencies (${pct(s.inflightUtil)} of its in-flight limit), refusing ${pct(s.rejectFrac)}`;
        if (n.kind === 'service' && s.rejectFrac > 0) return `${n.label} at ${pct(util)} CPU, shedding ${pct(s.rejectFrac)} of requests`;
        return `${n.label} at ${pct(util)} CPU${s.backlog > 1 ? `, ${Math.round(s.backlog)} requests queued` : ''}${s.pending.length ? ', new instances still warming up' : ''}`;
      case 'sql': {
        const cfg = n.config as NodeConfigMap['sql'];
        if (s.poolFail > 0.01) return `${n.label}: connection pool exhausted (${Math.round(s.poolDemand)} wanted, ${Math.round(s.poolMax)} allowed)`;
        if (cfg.shards > 1 && s.hotShare > 1.5 / cfg.shards && util > 0.85) return `${n.label}: hot shard, shard key "${cfg.shardKey}" puts ${pct(s.hotShare)} of writes on one shard`;
        if (s.lagSec > 5) return `${n.label}: replicas ${s.lagSec.toFixed(1)}s behind, reads are stale`;
        return `${n.label} primary at ${pct(util)}${s.backlog > 1 ? ', writes queued' : ''}`;
      }
      case 'nosql':
        return `${n.label}: hottest partition at ${pct(util)}${s.rejectFrac > 0 ? `, throttling ${pct(s.rejectFrac)}` : ''}`;
      case 'cache':
        if (ns.hit && ns.hit[last] < 0.5) return `${n.label} hit rate ${pct(ns.hit[last])}${s.fill < s.capKeys * 0.5 ? ' (cold, refilling after flush)' : ''}, misses fall through to the database`;
        return `${n.label} at ${pct(util)} of its ops/sec`;
      case 'queue':
        return `${n.label} backing up: ${Math.round(s.depth[0] + s.depth[1] + s.depth[2])} messages, ${s.lagSecQ.toFixed(0)}s behind`;
      case 'gateway':
        return `${n.label} rate-limiting ${pct(s.rejectFrac)} of requests (429)`;
      case 'external_api':
        return s.rejectFrac > 0 ? `${n.label}: over its rate limit, ${pct(s.rejectFrac)} rejected` : `${n.label} failing ${pct(err)} of calls`;
      case 'search':
        return `${n.label} at ${pct(util)} (fan-out to every shard)`;
      default:
        return err > 0.01 ? `${KIND_LABEL[n.kind]} "${n.label}" failing ${pct(err)}` : `${n.label} at ${pct(util)}`;
    }
  }

  /* ---------- assemble ---------- */

  const durationSec = sc.durationSec;
  const nSec = series.t.length || 1;
  const p = (q: number) => roundTo(runHistAll.quantile(q), 2);
  let p99Worst = 0;
  let breach = 0;
  for (let j = 0; j < series.overall.p99.length; j++) {
    p99Worst = Math.max(p99Worst, series.overall.p99[j]);
    if (input.sloP99Ms && series.overall.p99[j] > input.sloP99Ms) breach++;
  }
  // Most frequent bottleneck node over the run.
  let topB: Bottleneck | null = null;
  if (bottlenecks.length) {
    const counts = new Map<string, number>();
    for (const b2 of bottlenecks) counts.set(b2.nodeId, (counts.get(b2.nodeId) ?? 0) + 1);
    let bestId = '';
    let bestN = 0;
    for (const [id, c] of counts) if (c > bestN) {
      bestN = c;
      bestId = id;
    }
    topB = bottlenecks.find((b2) => b2.nodeId === bestId) ?? null;
  }

  const designHash = designHashOf(input.design);
  const scenarioHash = hashOf({ ...sc, chaos: allChaos });
  const meanOffered = sumOffered / ticks;
  const res: SimResult = {
    key: resultKey(designHash, scenarioHash, seed, engineVersionOf(models)),
    engineVersion: engineVersionOf(models),
    designHash,
    scenarioId: sc.id,
    seed,
    durationSec,
    t: series.t,
    overall: series.overall,
    classes: series.classes,
    errorRate: series.errorRate,
    costPerMonth: series.cost,
    staleRatio: series.stale,
    nodes: mergeNodeSeries(nodes, nodeSeries),
    edges: mergeEdgeSeries(edges, edgeSeries),
    bottlenecks,
    events: events.sort((a, b2) => a.t - b2.t),
    summary: {
      durationSec,
      offeredPeakRps: roundTo(peakOffered, 1),
      offeredMeanRps: roundTo(meanOffered, 1),
      goodputMeanRps: roundTo(sumGoodAll / ticks, 1),
      availability: roundTo(totOffered > 0 ? totGood / totOffered : 1, 6),
      errorRate: roundTo(totOffered > 0 ? 1 - totGood / totOffered : 0, 6),
      p50Ms: p(0.5),
      p95Ms: p(0.95),
      p99Ms: p(0.99),
      p99WorstMs: roundTo(p99Worst, 2),
      sloBreachSec: breach,
      staleReadRatio: roundTo(totReads > 0 ? totStale / totReads : 0, 6),
      dataLossRatio: roundTo(totWrites > 0 ? Math.min(1, totLost / totWrites) : 0, 6),
      maxQueueLagSec: roundTo(maxQueueLag, 2),
      monthlyCostUsd: roundTo(sumCost / nSec, 0),
      costByNode: costByNodeOut(),
      peakMonthlyCostUsd: roundTo(peakCost, 0),
      writeRpsMean: roundTo(sumWrite / ticks, 1),
      egressMbpsMean: roundTo((meanOffered * valueKB * 8) / 1000, 2),
      storageGBPerYear: roundTo(((sumWrite / ticks) * valueKB * 86_400 * 365) / 1_000_000, 1),
      topBottleneck: topB,
      retryAmplification: roundTo(totEdgeBase > 0 ? totEdgeRate / totEdgeBase : 1, 3),
    },
    warnings,
  };
  return res;
}

/** Client clones (one per user region) fold back into the design node they came from. */
function mergeNodeSeries(nodes: CNode[], series: NodeSeries[]): Record<string, NodeSeries> {
  const out: Record<string, NodeSeries> = {};
  for (const n of nodes) {
    const s = series[n.index];
    const cur = out[n.origId];
    if (!cur) {
      out[n.origId] = { ...s, rps: [...s.rps] };
      continue;
    }
    for (let j = 0; j < s.rps.length; j++) cur.rps[j] = roundTo(cur.rps[j] + s.rps[j], 1);
  }
  return out;
}

function mergeEdgeSeries(edges: CEdge[], series: { rps: number[]; err: number[] }[]): Record<string, { rps: number[]; err: number[] }> {
  const out: Record<string, { rps: number[]; err: number[] }> = {};
  for (const e of edges) {
    const s = series[e.index];
    const cur = out[e.origId];
    if (!cur) {
      out[e.origId] = { rps: [...s.rps], err: [...s.err] };
      continue;
    }
    for (let j = 0; j < s.rps.length; j++) {
      const tot = cur.rps[j] + s.rps[j];
      cur.err[j] = tot > 0 ? roundTo((cur.err[j] * cur.rps[j] + s.err[j] * s.rps[j]) / tot, 4) : 0;
      cur.rps[j] = roundTo(tot, 1);
    }
  }
  return out;
}

function emptyClassSeries(): ClassSeries {
  return { offered: [], good: [], p50: [], p95: [], p99: [] };
}
