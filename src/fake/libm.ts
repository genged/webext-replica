/**
 * Correctly rounded log and pow. Chrome computes zoom factors with the platform libm
 * (glibc on Linux), whose log and pow round correctly, while V8's Math.log and Math.pow
 * can be off by one unit in the last place: tabs.setZoom(tab, 99) reports
 * 99.00000000000001 in Chrome and 99 with Math (tabs/discard-history-zoom). These compute
 * with 256-bit fixed point and round to the nearest double.
 */

const P = 256n; // fractional bits
const ONE = 1n << P;

/** A finite positive double as an exact (mantissa, exponent): x = m * 2^e. */
function decompose(x: number): { m: bigint; e: number } {
  const buf = new DataView(new ArrayBuffer(8));
  buf.setFloat64(0, x);
  const hi = buf.getUint32(0);
  const lo = buf.getUint32(4);
  const exp = (hi >>> 20) & 0x7ff;
  let mant = (BigInt(hi & 0xfffff) << 32n) | BigInt(lo);
  if (exp === 0) return { m: mant, e: -1074 };
  mant |= 1n << 52n;
  return { m: mant, e: exp - 1075 };
}

/** Fixed-point (scale 2^P) natural log of 2, computed once. */
const LN2 = (() => {
  // ln 2 = 2 * atanh(1/3)
  return 2n * atanhFixed(ONE / 3n);
})();

/** atanh(z) for fixed-point |z| < 1: z + z^3/3 + z^5/5 + ... */
function atanhFixed(z: bigint): bigint {
  const z2 = (z * z) >> P;
  let term = z;
  let sum = 0n;
  for (let k = 1n; term !== 0n; k += 2n) {
    sum += term / k;
    term = (term * z2) >> P;
  }
  return sum;
}

/** Fixed-point ln(x) for a positive double x. */
function lnFixed(x: number): bigint {
  const { m, e } = decompose(x);
  // Normalize m to [1, 2): x = (m / 2^b) * 2^(e + b) with b = bitLength(m) - 1.
  const b = m.toString(2).length - 1;
  const frac = (m << P) >> BigInt(b); // m / 2^b in fixed point, in [1, 2)
  // ln(frac) = 2 * atanh((frac - 1) / (frac + 1))
  const z = ((frac - ONE) << P) / (frac + ONE);
  return 2n * atanhFixed(z) + BigInt(e + b) * LN2;
}

/** Fixed-point exp(y) for fixed-point y. */
function expFixed(y: bigint): { mant: bigint; pow2: bigint } {
  // y = k ln2 + r, |r| <= ln2/2: exp(y) = 2^k * exp(r)
  let k = y / LN2;
  let r = y - k * LN2;
  if (r < 0n) {
    k -= 1n;
    r += LN2;
  }
  let term = ONE;
  let sum = ONE;
  for (let n = 1n; term !== 0n; n++) {
    term = (term * r) / (n << P);
    sum += term;
  }
  return { mant: sum, pow2: k };
}

/** Round fixed-point value v * 2^pow2 (v scaled by 2^P) to the nearest double, ties to even. */
function toDouble(v: bigint, pow2: bigint): number {
  if (v === 0n) return 0;
  const bits = v.toString(2).length;
  const shift = bits - 53; // keep 53 significant bits
  let mant: bigint;
  if (shift > 0) {
    mant = v >> BigInt(shift);
    const rem = v - (mant << BigInt(shift));
    const half = 1n << BigInt(shift - 1);
    if (rem > half || (rem === half && (mant & 1n) === 1n)) mant += 1n;
  } else mant = v << BigInt(-shift);
  const exp = Number(pow2) + shift - Number(P);
  // mant has at most 54 bits after rounding; Number(mant) is exact, scaling by 2^exp is exact.
  return Number(mant) * 2 ** exp;
}

/** Correctly rounded natural logarithm of a positive finite double. */
export function crLog(x: number): number {
  if (!(x > 0) || !Number.isFinite(x)) return Math.log(x);
  if (x === 1) return 0;
  const v = lnFixed(x);
  return v < 0n ? -toDouble(-v, 0n) : toDouble(v, 0n);
}

/** Correctly rounded a^b for a positive finite double a and finite b. */
export function crPow(a: number, b: number): number {
  if (!(a > 0) || !Number.isFinite(a) || !Number.isFinite(b)) return Math.pow(a, b);
  if (b === 0 || a === 1) return 1;
  const { m, e } = decompose(b);
  // b * ln(a) in fixed point: b is exactly m * 2^e.
  let y = lnFixed(a) * m;
  y = e >= 0 ? y << BigInt(e) : y >> BigInt(-e);
  if (b < 0) y = -y;
  const { mant, pow2 } = expFixed(y);
  return toDouble(mant, pow2);
}

/** Chrome's zoom factor round trip: factor -> zoom level -> factor (blink page_zoom). */
export function chromeZoomRoundTrip(factor: number): number {
  const level = crLog(factor) / crLog(1.2);
  return crPow(1.2, level);
}
