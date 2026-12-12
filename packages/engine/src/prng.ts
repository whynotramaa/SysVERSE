import { dlog } from './dmath';

/**
 * sfc32: a small, fast, well-tested PRNG built only from 32-bit integer ops, so every engine
 * produces the same stream. Never use Math.random inside the engine.
 */
export class Rng {
  private a: number;
  private b: number;
  private c: number;
  private d: number;

  constructor(seed: number, stream = 0) {
    // splitmix32 to spread the seed over the four words.
    let s = (seed ^ Math.imul(stream + 0x9e3779b9, 0x85ebca6b)) >>> 0;
    const next = () => {
      s = (s + 0x9e3779b9) >>> 0;
      let z = s;
      z = Math.imul(z ^ (z >>> 16), 0x85ebca6b);
      z = Math.imul(z ^ (z >>> 13), 0xc2b2ae35);
      return (z ^ (z >>> 16)) >>> 0;
    };
    this.a = next();
    this.b = next();
    this.c = next();
    this.d = next();
    for (let i = 0; i < 12; i++) this.u32();
  }

  u32(): number {
    const t = (((this.a + this.b) | 0) + this.d) | 0;
    this.d = (this.d + 1) | 0;
    this.a = this.b ^ (this.b >>> 9);
    this.b = (this.c + (this.c << 3)) | 0;
    this.c = (this.c << 21) | (this.c >>> 11);
    this.c = (this.c + t) | 0;
    return t >>> 0;
  }

  /** Uniform in [0, 1). */
  next(): number {
    return this.u32() / 4294967296;
  }

  /** Uniform in (0, 1]. */
  nextOpen(): number {
    return (this.u32() + 1) / 4294967296;
  }

  /** Exponential with the given rate (mean 1/rate). */
  exp(rate: number): number {
    if (rate <= 0) return Infinity;
    return -dlog(this.nextOpen()) / rate;
  }

  /** Index drawn from cumulative weights (last entry = total). */
  pick(cumulative: ArrayLike<number>, n: number): number {
    const total = cumulative[n - 1];
    if (!(total > 0)) return 0;
    const r = this.next() * total;
    for (let i = 0; i < n; i++) if (r < cumulative[i]) return i;
    return n - 1;
  }
}
