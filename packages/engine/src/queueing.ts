import { dexp } from './dmath';
import type { Rng } from './prng';

/**
 * Erlang C: probability an arrival waits in an M/M/c queue with offered load a = λ/μ.
 * Computed through the Erlang B recursion, which is numerically stable for any c.
 */
export function erlangC(c: number, a: number): number {
  if (a <= 0) return 0;
  const rho = a / c;
  if (rho >= 1) return 1;
  let b = 1;
  for (let k = 1; k <= c; k++) b = (a * b) / (k + a * b);
  return b / (1 - rho * (1 - b));
}

/**
 * The time a request spends inside one node:
 *   fixed + shift + W + S
 * where W is the M/M/c wait (exponential with rate theta, taken with probability pw),
 * S is the service time (exponential with rate mu, or the k-th order statistic of n of them
 * for fan-out and quorum reads), and shift is the deterministic wait behind a fluid backlog
 * when the node is past saturation. All times in ms, rates per ms.
 */
export interface Lat {
  fixed: number;
  shift: number;
  pw: number;
  theta: number;
  mu: number; // 0 = no random service time
  fanN: number; // order statistic: k-th of n
  fanK: number;
}

export function newLat(): Lat {
  return { fixed: 0, shift: 0, pw: 0, theta: 1, mu: 0, fanN: 1, fanK: 1 };
}

export function setLat(l: Lat, fixed: number, shift: number, pw: number, theta: number, mu: number, fanN = 1, fanK = 1) {
  l.fixed = fixed;
  l.shift = shift;
  l.pw = pw;
  l.theta = theta;
  l.mu = mu;
  l.fanN = fanN;
  l.fanK = fanK;
}

/** Mean of the k-th smallest of n i.i.d. Exp(mu): Σ_{j=0}^{k-1} 1 / ((n-j) mu). */
function orderMean(mu: number, n: number, k: number): number {
  let s = 0;
  for (let j = 0; j < k; j++) s += 1 / ((n - j) * mu);
  return s;
}

export function latMean(l: Lat): number {
  let m = l.fixed + l.shift;
  if (l.pw > 0) m += l.pw / l.theta;
  if (l.mu > 0) m += l.fanN === 1 ? 1 / l.mu : orderMean(l.mu, l.fanN, l.fanK);
  return m;
}

/** P(time in node > t). Fan-out service is approximated by an exponential of the same mean. */
export function latTail(l: Lat, t: number): number {
  const x = t - l.fixed - l.shift;
  if (x <= 0) return 1;
  const pw = l.pw;
  if (l.mu <= 0) return pw > 0 ? pw * dexp(-l.theta * x) : 0;
  const mu = l.fanN === 1 ? l.mu : 1 / orderMean(l.mu, l.fanN, l.fanK);
  const es = dexp(-mu * x);
  if (pw <= 0) return es;
  const th = l.theta;
  let hypo: number;
  if (Math.abs(th - mu) < 1e-9 * (th + mu)) hypo = (1 + mu * x) * es;
  else hypo = (th * es - mu * dexp(-th * x)) / (th - mu);
  return (1 - pw) * es + pw * hypo;
}

export function latSample(l: Lat, rng: Rng): number {
  let t = l.fixed + l.shift;
  if (l.pw > 0 && rng.next() < l.pw) t += rng.exp(l.theta);
  if (l.mu > 0) {
    if (l.fanN === 1) t += rng.exp(l.mu);
    else for (let j = 0; j < l.fanK; j++) t += rng.exp((l.fanN - j) * l.mu);
  }
  return t;
}

/**
 * One station's queueing state for a tick: c servers per instance, each serving muPerSec,
 * `instances` identical instances behind an even split, arrivals lam (req/s).
 * Returns the wait part of the latency model plus utilization; the fluid backlog is handled by
 * the caller because it carries state between ticks.
 */
export function mmcWait(lam: number, instances: number, c: number, muPerSec: number): { pw: number; thetaPerMs: number; util: number } {
  if (instances <= 0 || muPerSec <= 0) return { pw: 1, thetaPerMs: 1e-6, util: lam > 0 ? Infinity : 0 };
  const lamInst = lam / instances;
  const capInst = c * muPerSec;
  const util = lamInst / capInst;
  if (lamInst <= 0) return { pw: 0, thetaPerMs: 1, util: 0 };
  // Past saturation the backlog term takes over; cap ρ so the formula stays finite.
  const lamEff = util < 0.995 ? lamInst : 0.995 * capInst;
  const pw = erlangC(c, lamEff / muPerSec);
  const theta = (capInst - lamEff) / 1000; // per ms
  return { pw, thetaPerMs: theta, util };
}
