import type { ShardKey } from '@syssim/schema';
import { dexp, dpow, dlog } from './dmath';

/**
 * Key popularity as a Zipf distribution, collapsed into log-spaced rank bins so hit-rate and
 * staleness integrals cost O(bins) instead of O(keys). Within a bin every key is treated as
 * equally popular; the first ranks get bins of their own because they carry most of the mass.
 */
export interface ZipfBins {
  n: number;
  s: number;
  count: Float64Array; // keys in bin
  weight: Float64Array; // total probability mass of the bin
  q: Float64Array; // per-key probability inside the bin
  len: number;
}

const cache = new Map<string, ZipfBins>();

export function zipfBins(nKeys: number, s: number): ZipfBins {
  const n = Math.max(1, Math.round(nKeys));
  const key = n + ':' + s;
  const hit = cache.get(key);
  if (hit) return hit;

  const bounds: number[] = [];
  let r = 1;
  while (r <= n) {
    bounds.push(r);
    if (r < 32) r += 1;
    else r = Math.max(r + 1, Math.floor(r * 1.25));
  }
  const len = bounds.length;
  const count = new Float64Array(len);
  const weight = new Float64Array(len);
  for (let i = 0; i < len; i++) {
    const a = bounds[i];
    const b = i + 1 < len ? bounds[i + 1] - 1 : n;
    count[i] = b - a + 1;
    if (b - a < 4) {
      let w = 0;
      for (let k = a; k <= b; k++) w += s === 0 ? 1 : dpow(k, -s);
      weight[i] = w;
    } else if (s === 0) {
      weight[i] = b - a + 1;
    } else if (s === 1) {
      weight[i] = dlog((b + 0.5) / (a - 0.5));
    } else {
      // ∫ x^-s dx over [a-0.5, b+0.5]
      weight[i] = (dpow(b + 0.5, 1 - s) - dpow(a - 0.5, 1 - s)) / (1 - s);
    }
  }
  let total = 0;
  for (let i = 0; i < len; i++) total += weight[i];
  const q = new Float64Array(len);
  for (let i = 0; i < len; i++) {
    weight[i] /= total;
    q[i] = weight[i] / count[i];
  }
  const bins = { n, s, count, weight, q, len };
  if (cache.size > 64) cache.clear();
  cache.set(key, bins);
  return bins;
}

/** Probability mass of the single most popular key. */
export function topKeyShare(b: ZipfBins): number {
  return b.q[0];
}

export type Eviction = 'lru' | 'lfu' | 'random';

/**
 * Steady-state hit ratio of a cache holding `capacityKeys` under independent reference traffic.
 * LRU uses Che's approximation, random eviction the Fagin approximation, LFU the ideal top-C.
 * `ttlSec * rps` turns a TTL into the same "characteristic time" currency when the TTL, not
 * capacity, is what evicts.
 */
export function cacheHitRatio(b: ZipfBins, capacityKeys: number, eviction: Eviction, rps: number, ttlSec: number): number {
  const C = Math.max(0, capacityKeys);
  if (C <= 0 || rps <= 0) return 0;

  let hit: number;
  let tc = Infinity; // characteristic time in "requests" units (x = T * rps)
  if (C >= b.n) {
    hit = 1;
  } else if (eviction === 'lfu') {
    let left = C;
    hit = 0;
    for (let i = 0; i < b.len && left > 0; i++) {
      const take = Math.min(left, b.count[i]);
      hit += take * b.q[i];
      left -= take;
    }
    tc = Infinity;
  } else {
    // Solve Σ count·g(q x) = C for x by bisection in log space.
    const occupancy = (x: number) => {
      let occ = 0;
      for (let i = 0; i < b.len; i++) {
        const qx = b.q[i] * x;
        occ += b.count[i] * (eviction === 'lru' ? 1 - dexp(-qx) : qx / (1 + qx));
      }
      return occ;
    };
    let lo = -10;
    let hi = 60;
    for (let it = 0; it < 56; it++) {
      const mid = (lo + hi) / 2;
      if (occupancy(dexp(mid)) < C) lo = mid;
      else hi = mid;
    }
    tc = dexp((lo + hi) / 2);
    hit = 0;
    for (let i = 0; i < b.len; i++) {
      const qx = b.q[i] * tc;
      hit += b.weight[i] * (eviction === 'lru' ? 1 - dexp(-qx) : qx / (1 + qx));
    }
  }

  if (ttlSec > 0) {
    const xt = ttlSec * rps;
    if (xt < tc) {
      // TTL-limited: an entry lives ttl seconds after the miss that loaded it.
      let ttlHit = 0;
      for (let i = 0; i < b.len; i++) {
        const qx = b.q[i] * xt;
        ttlHit += b.weight[i] * (qx / (1 + qx));
      }
      hit = Math.min(hit, ttlHit);
    }
  }
  return hit;
}

/**
 * Fraction of reads that land on a key written within the last `lagSec` seconds, i.e. reads a
 * lagging replica answers with stale data, when writes follow the same popularity as reads.
 */
export function staleFraction(b: ZipfBins, writeRps: number, lagSec: number, w: ZipfBins = b): number {
  if (writeRps <= 0 || lagSec <= 0) return 0;
  if (w !== b) {
    // Reads and writes follow different popularity (same key count, so the bins line up).
    const x = writeRps * lagSec;
    let s = 0;
    for (let i = 0; i < b.len; i++) s += b.weight[i] * (1 - dexp(-w.q[i] * x));
    return s;
  }
  // Quantized to 1% steps of x and memoized: called per tick per replicated store, and the
  // curve is smooth enough that the step is far below sampling noise.
  const k = Math.round(dlog(writeRps * lagSec) * 100);
  const memo = (staleMemo.get(b) ?? staleMemo.set(b, new Map()).get(b))!;
  const hit = memo.get(k);
  if (hit !== undefined) return hit;
  const x = dexp(k / 100);
  let s = 0;
  for (let i = 0; i < b.len; i++) s += b.weight[i] * (1 - dexp(-b.q[i] * x));
  memo.set(k, s);
  return s;
}
const staleMemo = new WeakMap<ZipfBins, Map<number, number>>();

const COUNTRY_SHARES = [0.3, 0.11, 0.08, 0.06, 0.05, 0.045, 0.04, 0.035, 0.03, 0.027, 0.024, 0.021, 0.019, 0.017, 0.015];

/**
 * Share of traffic that hits the busiest shard for a given shard key. `op` matters for
 * created_at, where every new write lands on the newest range.
 */
export function hottestShardShare(
  shardKey: ShardKey,
  shards: number,
  keys: ZipfBins,
  hotKeyShare: number,
  op: 'read' | 'write',
): number {
  const S = Math.max(1, shards);
  if (S === 1) return 1;
  const spread = (top: number) => top + (1 - top) / S;
  let base: number;
  switch (shardKey) {
    case 'none':
    case 'hash_id':
      base = spread(topKeyShare(keys));
      break;
    case 'user_id': {
      const users = zipfBins(Math.max(1000, keys.n / 50), 1.0);
      base = spread(topKeyShare(users));
      break;
    }
    case 'tenant_id': {
      const tenants = zipfBins(500, 1.1);
      base = spread(topKeyShare(tenants));
      break;
    }
    case 'country': {
      let rest = 1;
      const perShard = new Float64Array(S);
      for (let i = 0; i < COUNTRY_SHARES.length; i++) {
        perShard[i % S] += COUNTRY_SHARES[i];
        rest -= COUNTRY_SHARES[i];
      }
      for (let i = 0; i < S; i++) perShard[i] += rest / S;
      base = 0;
      for (let i = 0; i < S; i++) base = Math.max(base, perShard[i]);
      break;
    }
    case 'created_at':
      base = op === 'write' ? 1 : 0.5 + 0.5 / S;
      break;
    default:
      base = 1 / S;
  }
  if (hotKeyShare > 0 && shardKey !== 'created_at') {
    return hotKeyShare + (1 - hotKeyShare) * base;
  }
  return base;
}
