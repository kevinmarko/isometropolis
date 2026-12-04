/**
 * Smooth terrain height field behind the terraced natural surface (terrainField.ts `naturalTileSurface`).
 *
 * The terraces follow the contour lines of a smooth field built from the mesh's vertex heights. That field used to
 * be a [1 2 1]^2 blur followed by Catmull-Rom interpolation run separately along x and then z. Separable
 * interpolation is not rotation invariant: on a cliff that runs diagonally to the tile grid, the vertex data is an
 * exact diagonal ramp (every vertex height depends only on x + z), but interpolating it along x and then z adds a
 * ripple with a period of one tile. `terraceH` turns each ripple into a V-shaped tooth, so every diagonal cliff
 * was drawn as a sawtooth of strata blocks (grid-aligned cliffs were clean).
 *
 * The Gaussian is the one kernel that is both separable (cheap: per-axis weights) and the same in every direction,
 * so a Gaussian-weighted mean of the vertex heights keeps a diagonal ramp a diagonal ramp. Measured on a 4-level
 * diagonal cliff (smoothField.test.ts): the height along a line parallel to the cliff varies by at most 0.0025
 * levels, against 0.026 for the old field. A terrace riser is 0.09 levels wide, so the old ripple moved it by ~30%
 * of its width (a tooth per tile) and this one by ~3%. The small remainder comes from the taper below. Sigma 0.71
 * tiles has the same variance (0.5 per axis) as the old [1 2 1] blur, so hills keep their size and softness. All
 * weights are positive, so the field never overshoots the vertex heights (the old Catmull-Rom needed a clamp).
 * One visible side effect: small plateaus keep their full lifted height. The old field blurred each vertex before
 * interpolating, which took a terrace off a 3x3 hill of elevation 3 (its top drew at level 3 instead of the
 * 1 + 2 x 1.5 = 4 that liftRelief intends); the Gaussian draws it at 4. Elevations 2 and 4 are unchanged.
 * Narrower Gaussians would not avoid this and would bring the ripple back (sigma 0.6: 0.13 levels on a 5-over-1
 * diagonal cliff of real tiles, against 0.025 here and 0.076 for the old field).
 *
 * Neighbouring tiles must agree exactly where they meet. The weights depend only on the distance from the sample
 * to each vertex, and they taper to exactly 0 at GAUSS_CUT tiles, so two tiles evaluating the same world point sum
 * the same nonzero terms in the same order (an extra 0 term does not change a float): bit-identical heights.
 * The taper also keeps the field continuous as a vertex leaves the window.
 */

/** Standard deviation of the smoothing Gaussian, in tiles. */
export const GAUSS_SIGMA = Math.SQRT1_2;
/** Weights reach exactly 0 at this distance (tiles). */
export const GAUSS_CUT = 2.5;
/** Window of a tile: vertex offsets GAUSS_K0 .. GAUSS_K0 + GAUSS_SPAN - 1 from the tile's corner (tx-2 .. tx+3). */
export const GAUSS_K0 = -2;
export const GAUSS_SPAN = 6;

const INV_2S2 = 1 / (2 * GAUSS_SIGMA * GAUSS_SIGMA);
const TAIL = Math.exp(-GAUSS_CUT * GAUSS_CUT * INV_2S2);

/** Tapered Gaussian weight at distance `d` (tiles): exp(-d^2 / 2 sigma^2) minus its value at GAUSS_CUT, floored at 0. */
export function gaussWeight(d: number): number {
  return d >= GAUSS_CUT ? 0 : Math.exp(-d * d * INV_2S2) - TAIL;
}

/** The GAUSS_SPAN weights for tile-local coordinate `f` (0..1): vertex k sits at GAUSS_K0 + k. */
function axisWeights(f: number, out: Float64Array): number {
  let sum = 0;
  for (let k = 0; k < GAUSS_SPAN; k++) {
    const w = gaussWeight(Math.abs(f - (GAUSS_K0 + k)));
    out[k] = w;
    sum += w;
  }
  return sum;
}

const WX = new Float64Array(GAUSS_SPAN);
const WZ = new Float64Array(GAUSS_SPAN);

const TERRACE_N = 5;
const TERRACE_W: Float64Array[] = [];
const TERRACE_SUM: number[] = [];
for (let k = 0; k <= TERRACE_N; k++) {
  const arr = new Float64Array(GAUSS_SPAN);
  TERRACE_SUM.push(axisWeights(k / TERRACE_N, arr));
  TERRACE_W.push(arr);
}

/**
 * Smooth height at tile-local (fx, fz) in 0..1 from `win`: the raw vertex heights of the tile's window, row-major
 * (GAUSS_SPAN x GAUSS_SPAN, row j = vertex row ty + GAUSS_K0 + j). The mean is taken relative to the vertex
 * nearest the sample, so a flat window returns its height exactly (no rounding from the normalisation). That vertex
 * is chosen by world position (both tiles at a shared edge pick the same one), which keeps edges bit-identical.
 */
export function smoothWindowAt(win: Float64Array, fx: number, fz: number): number {
  const qx = Math.round(fx * TERRACE_N);
  let wx: Float64Array;
  let sx: number;
  if (qx >= 0 && qx <= TERRACE_N && qx / TERRACE_N === fx) {
    wx = TERRACE_W[qx];
    sx = TERRACE_SUM[qx];
  } else {
    wx = WX;
    sx = axisWeights(fx, WX);
  }
  const qz = Math.round(fz * TERRACE_N);
  let wzArr: Float64Array;
  let sz: number;
  if (qz >= 0 && qz <= TERRACE_N && qz / TERRACE_N === fz) {
    wzArr = TERRACE_W[qz];
    sz = TERRACE_SUM[qz];
  } else {
    wzArr = WZ;
    sz = axisWeights(fz, WZ);
  }
  const base = win[(Math.round(fz) - GAUSS_K0) * GAUSS_SPAN + (Math.round(fx) - GAUSS_K0)];
  let acc = 0;
  for (let j = 0; j < GAUSS_SPAN; j++) {
    const wz = wzArr[j];
    if (wz === 0) continue;
    let row = 0;
    const o = j * GAUSS_SPAN;
    for (let i = 0; i < GAUSS_SPAN; i++) row += wx[i] * (win[o + i] - base);
    acc += wz * row;
  }
  return base + acc / (sx * sz);
}
