/**
 * Uniform scale-up for designs tuned for 1x1 lots (round 7 follow-up: the scrap yard, drop-off centre, colliery,
 * smithy and ironworks sat in a corner of a merged 2x2+ lot and left the rest bare).
 *
 * The design is built on a virtual lot `k` times smaller than the real one (so it uses its own spreading rules, with
 * a little more room than 1x1), into scratch batches, and every triangle is then copied into the lot's batches
 * scaled by `k` about the lot centre and ground. Uniform scaling keeps flat normals valid, keeps relative heights (no
 * new z-fighting: two faces are coplanar after scaling only if they were before), keeps everything inside the lot
 * (the virtual lot scaled by k is the real lot), and does not add a single triangle, so a merged lot costs exactly
 * what the same design costs on its virtual size. LOD children (near-only detail, far-only substitutes) are scaled
 * into the matching children, so `detail()` and `farOnly()` keep working.
 */
import { GeoBatch } from '../geoKit.ts';
import { Frame, type Batches, type Lot } from './kit.ts';

/**
 * Scale for a lot whose shorter side is `min(w, h)` tiles: 1 up to 1 tile, then 1.4, 1.8, 2.0 (capped, so a 4x4 works
 * reads as a big plant, not a doll's house blown up). The shorter side sets it, so a 2x1 freight-style lot is
 * unchanged and a 2x4 lot scales like a 2x2 and spreads along its long side.
 */
export function mergedLotScale(lot: Pick<Lot, 'w' | 'h'>): number {
  const m = Math.min(lot.w, lot.h);
  return m <= 1 ? 1 : Math.min(2, 1 + 0.4 * (m - 1));
}

function scratchLike(src: GeoBatch): GeoBatch {
  const g = new GeoBatch();
  if (src.lodNear || src.lodFar) g.enableLod();
  return g;
}

/** Appends `src`'s triangles to `dst` with x/z scaled about (cx, cz) and y about y0. */
function appendScaled(src: GeoBatch, dst: GeoBatch, cx: number, y0: number, cz: number, k: number): void {
  const out = dst.sink ?? dst;
  const p = src.pos;
  for (let i = 0; i < p.length; i += 3) out.pos.push(cx + (p[i] - cx) * k, y0 + (p[i + 1] - y0) * k, cz + (p[i + 2] - cz) * k);
  for (const v of src.nor) out.nor.push(v);
  for (const v of src.col) out.col.push(v);
  for (const v of src.emis) out.emis.push(v);
  if (src.useEmis) out.useEmis = true;
}

/** Builds `fn` on `lot` scaled up by `k` (see the file header). k <= 1 builds it as is. */
export function buildScaled(lot: Lot, k: number, fn: (lot: Lot) => void): void {
  if (k <= 1.0001) {
    fn(lot);
    return;
  }
  const dst = lot.f.b;
  const tmp: Batches = { s: scratchLike(dst.s), e: scratchLike(dst.e), g: scratchLike(dst.g), m: scratchLike(dst.m) };
  const { cx, cz, y0, rot } = lot.f;
  fn({ ...lot, f: new Frame(tmp, cx, cz, y0, rot), hu: lot.hu / k, hv: lot.hv / k });
  for (const key of ['s', 'e', 'g', 'm'] as const) {
    const a = tmp[key], b = dst[key];
    appendScaled(a, b, cx, y0, cz, k);
    // a LOD child goes to the matching child; a lot drawn without LOD batches gets near detail in its core (as detail() does)
    if (a.lodNear) appendScaled(a.lodNear, b.lodNear ?? b, cx, y0, cz, k);
    if (a.lodFar && b.lodFar) appendScaled(a.lodFar, b.lodFar, cx, y0, cz, k);
  }
}
