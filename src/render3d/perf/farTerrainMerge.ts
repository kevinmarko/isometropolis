/**
 * Far-only terrain simplification on top of the merged far grid (perf/terrainLod.ts), behind the
 * `farTerrainMerge` A/B flag (`farStrataBands` for item 3). Applied only to ground batches with LOD children
 * (renderer chunks); plain batches (tests, tools) and flag-off builds produce the old output byte for byte.
 *
 * Whole showcase (256^2), far ground triangles 625k -> 408k (terrain part 534k -> 317k):
 * 1. Flat plain tiles (sub = 1, all corners at one height) emit their quad near-only (`lodNear` instead of the
 *    shared core: the near range keeps exactly the same triangles, only their position in the buffer moves) and
 *    the far LOD draws chunk-wide merged rectangles (`mergePlainTiles`): -45k.
 * 2. Riser strata per quad: far grid steep quads that are planar within FAR_STRATA_FOLD are sliced into limestone
 *    strata as whole quads instead of as two separately sliced triangles (terrain3d `farStrataQuad`); the bands
 *    are unchanged, only their triangulation: -37k.
 * 3. Far strata bands (`farStrataBands`): FAR_STRATA_GROUP strata per far band, mean colour (terrain3d
 *    `farStrata`): -134k. Per-pixel cost at zoom 0.75 (software raster of the far ground, 8-bit sRGB): mean
 *    channel difference 1.2/255, 3.8% of pixels (riser faces) differ by more than 8/255, image mean unchanged.
 *    Items 1+2 alone: 0.47/255 mean, 0.03% of pixels above 8/255.
 */
import type { V3 } from '../geoKit.ts';
import { perfOn } from './perfFlags.ts';

/**
 * Max distance (world units) of a far quad's corners from their best-fit plane for whole-quad strata slicing.
 * 0.006 is two far-grid merge tolerances and ~0.15 px at the far-LOD threshold zoom (0.75).
 */
export const FAR_STRATA_FOLD = 0.006;

/**
 * Limestone strata merged into one far-LOD band. One stratum is ELEV_UNIT / 4 = 2.5 px tall at zoom 1, so at
 * or below the far threshold (0.75) it is under 1.9 px (under 1 px below zoom 0.4); far bands are twice that.
 */
export const FAR_STRATA_GROUP = 2;

/**
 * Max per-channel error (linear colour) of a merged far plain rectangle's interpolated vertex colours against the
 * per-vertex ground colours it replaces. Comparable to the +-2% per-triangle brightness jitter of the near mesh
 * (about +-0.006 on mid grass), which the far rectangles drop.
 */
export const FAR_PLAIN_COL_TOL = 0.012;

/**
 * Greedy rectangle merge of flat plain tiles in a w x h tile block (local tile coords). `ok(i, j)` marks mergeable
 * tiles, `height(i, j)` their (flat) height and `col(vi, vj)` the ground colour at local vertex (vi, vj), 0..w/h.
 * A rectangle only joins tiles of the same height and only while two triangles (either diagonal) interpolate every
 * covered vertex colour within `tol`. 1x1 rectangles keep the tile's own split `diag(i, j)`. Returns
 * [i0, j0, i1, j1, diag] (diag 1 = split along (i0,j0)-(i1,j1)).
 */
export function mergePlainTiles(
  w: number,
  h: number,
  ok: (i: number, j: number) => boolean,
  height: (i: number, j: number) => number,
  col: (vi: number, vj: number) => readonly number[],
  diag: (i: number, j: number) => boolean,
  tol = FAR_PLAIN_COL_TOL
): number[][] {
  const used = new Uint8Array(w * h);
  const out: number[][] = [];
  const fits = (i0: number, j0: number, i1: number, j1: number, dg: number): boolean => {
    const a = col(i0, j0), b = col(i1, j0), c = col(i1, j1), d = col(i0, j1);
    const W = i1 - i0, H = j1 - j0;
    for (let j = j0; j <= j1; j++) {
      for (let i = i0; i <= i1; i++) {
        const u = (i - i0) / W, v = (j - j0) / H;
        const p = col(i, j);
        for (let k = 0; k < 3; k++) {
          let lin: number;
          if (dg === 1) lin = u <= v ? a[k] + (d[k] - a[k]) * v + (c[k] - d[k]) * u : a[k] + (b[k] - a[k]) * u + (c[k] - b[k]) * v;
          else lin = u + v <= 1 ? a[k] + (b[k] - a[k]) * u + (d[k] - a[k]) * v : c[k] + (d[k] - c[k]) * (1 - u) + (b[k] - c[k]) * (1 - v);
          if (Math.abs(lin - p[k]) > tol) return false;
        }
      }
    }
    return true;
  };
  const fit = (i0: number, j0: number, i1: number, j1: number, prefer: number): number =>
    fits(i0, j0, i1, j1, prefer) ? prefer : fits(i0, j0, i1, j1, 1 - prefer) ? 1 - prefer : -1;
  const free = (i: number, j: number, y: number): boolean => !used[j * w + i] && ok(i, j) && height(i, j) === y;
  for (let j0 = 0; j0 < h; j0++) {
    for (let i0 = 0; i0 < w; i0++) {
      if (used[j0 * w + i0] || !ok(i0, j0)) continue;
      const y = height(i0, j0);
      let i1 = i0 + 1, j1 = j0 + 1;
      let dg = diag(i0, j0) ? 1 : 0;
      while (i1 < w && free(i1, j0, y)) {
        const d2 = fit(i0, j0, i1 + 1, j1, dg);
        if (d2 < 0) break;
        dg = d2;
        i1++;
      }
      while (j1 < h) {
        let rowFree = true;
        for (let i = i0; i < i1; i++) if (!free(i, j1, y)) { rowFree = false; break; }
        if (!rowFree) break;
        const d2 = fit(i0, j0, i1, j1 + 1, dg);
        if (d2 < 0) break;
        dg = d2;
        j1++;
      }
      for (let j = j0; j < j1; j++) for (let i = i0; i < i1; i++) used[j * w + i] = 1;
      out.push([i0, j0, i1, j1, dg]);
    }
  }
  return out;
}

/** Far-only terrain merging enabled (build-time switch). */
export function farTerrainMergeOn(): boolean {
  return perfOn('farTerrainMerge');
}

/** Strata per far riser band for this build: FAR_STRATA_GROUP, or 1 (exact strata) with `farStrataBands` off. */
export function farStrataGroup(): number {
  return perfOn('farStrataBands') ? FAR_STRATA_GROUP : 1;
}

/** True when the quad's corners lie within FAR_STRATA_FOLD of one plane (Newell normal through the centroid). */
export function quadFoldOk(q: readonly V3[], tol = FAR_STRATA_FOLD): boolean {
  let nx = 0, ny = 0, nz = 0, cx = 0, cy = 0, cz = 0;
  for (let i = 0; i < q.length; i++) {
    const p = q[i], r = q[(i + 1) % q.length];
    nx += (p[1] - r[1]) * (p[2] + r[2]);
    ny += (p[2] - r[2]) * (p[0] + r[0]);
    nz += (p[0] - r[0]) * (p[1] + r[1]);
    cx += p[0]; cy += p[1]; cz += p[2];
  }
  const l = Math.hypot(nx, ny, nz);
  if (l < 1e-12) return false;
  nx /= l; ny /= l; nz /= l;
  cx /= q.length; cy /= q.length; cz /= q.length;
  for (const p of q) if (Math.abs((p[0] - cx) * nx + (p[1] - cy) * ny + (p[2] - cz) * nz) > tol) return false;
  return true;
}
