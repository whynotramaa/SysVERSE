/**
 * Deterministic math.
 *
 * ECMAScript leaves Math.exp, Math.log, Math.pow, Math.sin (and friends) "implementation-
 * approximated", so V8, JavaScriptCore and SpiderMonkey may disagree in the last bits. A result
 * that must be bit-identical in every browser and on the grading server cannot use them.
 *
 * Everything here is built from +, -, *, / (IEEE-754 correctly rounded everywhere), exact
 * operations (Math.floor, Math.round, Math.abs, Math.min, Math.max, comparisons) and bit
 * access through a DataView. Accuracy is ~1e-15 relative, which is far more than the
 * simulation needs; what matters is that it is the same everywhere.
 */

const buf = new DataView(new ArrayBuffer(8));

export const LN2 = 0.6931471805599453;
const LN2_HI = 6.93147180369123816490e-1;
const LN2_LO = 1.90821492927058770002e-10;
const SQRT2 = 1.4142135623730951;
export const PI = 3.141592653589793;
const TWO_PI = 6.283185307179586;
const HALF_PI = 1.5707963267948966;

/** 2^k for integer k, built from exponent bits. */
function pow2(k: number): number {
  if (k > 1023) return Infinity;
  if (k < -1022) {
    // Subnormal range: split so each factor is normal.
    return pow2(k + 600) * pow2(-600);
  }
  buf.setUint32(0, (k + 1023) << 20);
  buf.setUint32(4, 0);
  return buf.getFloat64(0);
}

export function dexp(x: number): number {
  if (x !== x) return NaN;
  if (x > 709.782712893384) return Infinity;
  if (x < -745.1332191019411) return 0;
  if (x === 0) return 1;
  const k = Math.round(x / LN2);
  const r = x - k * LN2_HI - k * LN2_LO;
  // Taylor series of e^r on |r| <= ln2/2, degree 13, Horner form.
  let p = 1 / 6227020800; // 1/13!
  p = p * r + 1 / 479001600;
  p = p * r + 1 / 39916800;
  p = p * r + 1 / 3628800;
  p = p * r + 1 / 362880;
  p = p * r + 1 / 40320;
  p = p * r + 1 / 5040;
  p = p * r + 1 / 720;
  p = p * r + 1 / 120;
  p = p * r + 1 / 24;
  p = p * r + 1 / 6;
  p = p * r + 0.5;
  p = p * r + 1;
  p = p * r + 1;
  if (k > 1023) return p * pow2(1023) * pow2(k - 1023);
  return p * pow2(k);
}

export function dlog(x: number): number {
  if (x !== x || x < 0) return NaN;
  if (x === 0) return -Infinity;
  if (x === Infinity) return Infinity;
  let e = 0;
  if (x < 2.2250738585072014e-308) {
    x *= 18014398509481984; // 2^54
    e = -54;
  }
  buf.setFloat64(0, x);
  const hi = buf.getUint32(0);
  e += ((hi >>> 20) & 0x7ff) - 1023;
  buf.setUint32(0, (hi & 0x000fffff) | 0x3ff00000);
  let m = buf.getFloat64(0); // [1, 2)
  if (m > SQRT2) {
    m = m / 2;
    e += 1;
  }
  const s = (m - 1) / (m + 1);
  const s2 = s * s;
  // atanh series: log(m) = 2 (s + s^3/3 + s^5/5 + ...), |s| <= 0.1716
  let q = 1 / 23;
  q = q * s2 + 1 / 21;
  q = q * s2 + 1 / 19;
  q = q * s2 + 1 / 17;
  q = q * s2 + 1 / 15;
  q = q * s2 + 1 / 13;
  q = q * s2 + 1 / 11;
  q = q * s2 + 1 / 9;
  q = q * s2 + 1 / 7;
  q = q * s2 + 1 / 5;
  q = q * s2 + 1 / 3;
  q = q * s2 + 1;
  return e * LN2_HI + (e * LN2_LO + 2 * s * q);
}

export function dpow(base: number, exponent: number): number {
  if (exponent === 0) return 1;
  if (base === 0) return exponent > 0 ? 0 : Infinity;
  if (base === 1) return 1;
  if (base < 0) {
    // Only integer exponents are meaningful for negative bases.
    const ie = Math.round(exponent);
    if (ie !== exponent) return NaN;
    const v = dexp(ie * dlog(-base));
    return ie % 2 === 0 ? v : -v;
  }
  // Exact small integer powers are common (and cheaper) in the queueing code.
  if (exponent === 2) return base * base;
  if (exponent === 0.5) return dsqrt(base);
  return dexp(exponent * dlog(base));
}

export function dsqrt(x: number): number {
  if (x !== x || x < 0) return NaN;
  if (x === 0 || x === Infinity) return x;
  // Initial guess: halve the exponent.
  buf.setFloat64(0, x);
  const hi = buf.getUint32(0);
  const e = ((hi >>> 20) & 0x7ff) - 1023;
  let y = pow2(Math.floor(e / 2)) * 1.2;
  if (y === 0 || !isFinite(y)) y = 1;
  for (let i = 0; i < 8; i++) y = 0.5 * (y + x / y);
  return y;
}

export function dsin(x: number): number {
  if (!isFinite(x)) return NaN;
  const k = Math.round(x / TWO_PI);
  let r = x - k * TWO_PI; // [-pi, pi]
  if (r > HALF_PI) r = PI - r;
  else if (r < -HALF_PI) r = -PI - r;
  const r2 = r * r;
  // sin r = r (1 - r²/3! + r⁴/5! - ... + r²⁰/21!), Horner from the top.
  let p = 1 / 51090942171709440000; // 1/21!
  p = p * r2 - 1 / 121645100408832000; // 1/19!
  p = p * r2 + 1 / 355687428096000; // 1/17!
  p = p * r2 - 1 / 1307674368000; // 1/15!
  p = p * r2 + 1 / 6227020800; // 1/13!
  p = p * r2 - 1 / 39916800; // 1/11!
  p = p * r2 + 1 / 362880; // 1/9!
  p = p * r2 - 1 / 5040; // 1/7!
  p = p * r2 + 1 / 120; // 1/5!
  p = p * r2 - 1 / 6; // 1/3!
  p = p * r2 + 1;
  return r * p;
}

export function dlog2(x: number): number {
  return dlog(x) / LN2;
}

export function dlog10(x: number): number {
  return dlog(x) / 2.302585092994046;
}

export const clamp = (x: number, lo: number, hi: number) => (x < lo ? lo : x > hi ? hi : x);

/** Round to a fixed number of decimals deterministically (for compact serialized series). */
export function roundTo(x: number, decimals: number): number {
  if (!isFinite(x)) return x > 0 ? 1e12 : x < 0 ? -1e12 : 0;
  const f = decimals === 0 ? 1 : decimals === 1 ? 10 : decimals === 2 ? 100 : decimals === 3 ? 1000 : 10000;
  return Math.round(x * f) / f;
}
