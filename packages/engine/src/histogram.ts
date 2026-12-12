import { dlog, dexp } from './dmath';

/** Log-bucketed latency histogram: 0.05 ms to ~10 min at 5% resolution. */
const MIN_MS = 0.05;
const GROWTH = 1.05;
const LN_G = dlog(GROWTH);
const BUCKETS = Math.ceil(dlog(600_000 / MIN_MS) / LN_G) + 2;
const MIDS = new Float64Array(BUCKETS);
for (let i = 0; i < BUCKETS; i++) MIDS[i] = MIN_MS * dexp((i + 0.5) * LN_G);

export class Histogram {
  readonly w = new Float64Array(BUCKETS);
  total = 0;

  add(ms: number, weight: number) {
    let i = ms <= MIN_MS ? 0 : Math.floor(dlog(ms / MIN_MS) / LN_G) + 1;
    if (i >= BUCKETS) i = BUCKETS - 1;
    this.w[i] += weight;
    this.total += weight;
  }

  merge(o: Histogram) {
    for (let i = 0; i < BUCKETS; i++) this.w[i] += o.w[i];
    this.total += o.total;
  }

  reset() {
    this.w.fill(0);
    this.total = 0;
  }

  quantile(q: number): number {
    if (this.total <= 0) return 0;
    const target = q * this.total;
    let acc = 0;
    for (let i = 0; i < BUCKETS; i++) {
      acc += this.w[i];
      if (acc >= target) return i === 0 ? MIN_MS : MIDS[i - 1];
    }
    return MIDS[BUCKETS - 1];
  }
}
