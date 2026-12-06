/**
 * `hypot3` / `hypot2` (geoKit.ts) replace `Math.hypot` in the chunk builder because the builtin allocates on every
 * call. They must return the same double, bit for bit: the result feeds the normal normalisation in `triXYZ`
 * (`nx /= len`) and the bounding-sphere radius, and a last-bit difference there could flip a Float32 rounding in
 * the output. The reference here is the live `Math.hypot` of the running engine, so a V8 change to the builtin's
 * algorithm fails this test instead of silently changing meshes.
 */
import { describe, expect, it } from 'vitest';
import { hypot2, hypot3 } from '../render3d/geoKit.ts';

const f64 = new Float64Array(1);
const u32 = new Uint32Array(f64.buffer);
/** Bit pattern of a double as 'hi:lo', so -0 / NaN payloads compare exactly. */
function bits(v: number): string {
  f64[0] = v;
  return u32[1].toString(16) + ':' + u32[0].toString(16);
}

/** Small deterministic PRNG (mulberry32) so failures reproduce. */
function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const SPECIAL = [
  0, -0, 1, -1, 0.5, 2, 3, 4, 5, 1 / 3, Math.SQRT2, Math.PI, 1e-300, -1e-300, 1e300, -1e300, 1e154, 1e-154,
  Number.MIN_VALUE, -Number.MIN_VALUE, 2 * Number.MIN_VALUE, 2.2250738585072009e-308, 2.225073858507201e-308,
  Number.MAX_VALUE, -Number.MAX_VALUE, Number.MAX_VALUE / 2, Number.EPSILON, 1 + Number.EPSILON, 1 - Number.EPSILON / 2,
  Infinity, -Infinity, NaN, 1e-8, 1e8, 0.70710678118654752, 0.5773502691896258, 1 / 7, 123456789.123,
];

describe('hypot3 / hypot2 are bit-identical to Math.hypot', () => {
  it('special and adversarial values, every combination', () => {
    let n = 0;
    for (const a of SPECIAL) {
      for (const b of SPECIAL) {
        expect(bits(hypot2(a, b)), `hypot2(${a}, ${b})`).toBe(bits(Math.hypot(a, b)));
        n++;
        for (const c of SPECIAL) {
          const want = bits(Math.hypot(a, b, c));
          if (bits(hypot3(a, b, c)) !== want) expect.fail(`hypot3(${a}, ${b}, ${c}) = ${hypot3(a, b, c)}, Math.hypot = ${Math.hypot(a, b, c)}`);
          n++;
        }
      }
    }
    expect(n).toBeGreaterThan(50000);
  });

  it('random values over the whole exponent range (huge, tiny, subnormal, mixed scales, signs)', () => {
    const r = rng(12345);
    const rand = (): number => {
      const kind = Math.floor(r() * 6);
      const sign = r() < 0.5 ? -1 : 1;
      switch (kind) {
        case 0: return sign * r();
        case 1: return sign * r() * 1e3;
        case 2: return sign * r() * Math.pow(10, Math.floor(r() * 640) - 320); // spans subnormal .. huge
        case 3: return sign * Math.round(r() * 8) / 4; // exact small fractions, many ties / equal args
        case 4: return sign * r() * 1e-310; // subnormal
        default: return sign * (1 + r()) * Math.pow(2, Math.floor(r() * 2046) - 1022);
      }
    };
    for (let i = 0; i < 400_000; i++) {
      const a = rand(), b = rand(), c = rand();
      if (bits(hypot3(a, b, c)) !== bits(Math.hypot(a, b, c))) expect.fail(`hypot3(${a}, ${b}, ${c}) = ${hypot3(a, b, c)}, Math.hypot = ${Math.hypot(a, b, c)}`);
      if (bits(hypot2(a, b)) !== bits(Math.hypot(a, b))) expect.fail(`hypot2(${a}, ${b}) = ${hypot2(a, b)}, Math.hypot = ${Math.hypot(a, b)}`);
    }
  });

  it('equal components and cross-product-like vectors (what triXYZ actually passes)', () => {
    const r = rng(777);
    for (let i = 0; i < 200_000; i++) {
      const v = (r() - 0.5) * 20;
      if (bits(hypot3(v, v, v)) !== bits(Math.hypot(v, v, v))) expect.fail(`equal ${v}`);
      if (bits(hypot3(v, -v, 0)) !== bits(Math.hypot(v, -v, 0))) expect.fail(`pair ${v}`);
      // normal of a random triangle, as triXYZ computes it
      const p = Array.from({ length: 9 }, () => Math.round(r() * 64) / 16);
      const ux = p[3] - p[0], uy = p[4] - p[1], uz = p[5] - p[2];
      const vx = p[6] - p[0], vy = p[7] - p[1], vz = p[8] - p[2];
      const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
      if (bits(hypot3(nx, ny, nz)) !== bits(Math.hypot(nx, ny, nz))) expect.fail(`normal ${nx} ${ny} ${nz}`);
    }
  });
});
