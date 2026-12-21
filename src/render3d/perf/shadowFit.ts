/**
 * Sun-shadow fitting, chunk caster culling and refresh policy (perf-internals, see docs/features/perf-internals.md).
 *
 * Light space is the shadow camera's own basis: `sunRight` (shadow-camera x), `sunUp` (shadow-camera y) and
 * `sunFwd` (pointing from the scene toward the sun). The directional shadow camera is orthographic, so a point's
 * shadow lands at the same (u, v) = (p . sunRight, p . sunUp) as the point itself. That gives three exact tests:
 *
 * - Receivers: everything the iso camera can see lies inside the view frustum between the lowest and highest
 *   visible geometry. That slab of the (orthographic) view frustum is a convex solid with 8 corners; their (u, v)
 *   bounds are the smallest shadow-camera rectangle that still shades every visible pixel (`viewReceiverRect`).
 * - Casters: a chunk can darken a visible pixel only if its own (u, v) bounds overlap that rectangle
 *   (`boxLightRect` + `rectsOverlap`). Off-screen chunks that pass are drawn into the shadow map only.
 * - Map size: the texel size is chosen in world units first (`planShadowMap`), so near-zoom shadows keep exactly
 *   the texel size (and PCF penumbra) they had with the old square fit; the map shrinks to the tighter rect, and
 *   where tall towers would need more than the tier's map the window is cropped, keeping the visible ground
 *   (`placeShadowWindow`), instead of coarsening the texel.
 *
 * Pure functions (no renderer state) so the unit tests can pin them down.
 */
import * as THREE from 'three';

export interface LightRect {
  u0: number;
  u1: number;
  v0: number;
  v1: number;
}

export const emptyRect = (): LightRect => ({ u0: Infinity, u1: -Infinity, v0: Infinity, v1: -Infinity });

/** Shadow maps are allocated in steps of this many texels per axis (fewer reallocations while zooming). */
export const SHADOW_MAP_STEP = 256;
/** Smallest map edge we allocate. */
export const SHADOW_MAP_MIN = 512;
/**
 * Far zoom (below TREE_LOD_ZOOM): shadow texels may grow to this many screen pixels. At the old fit a high-tier
 * texel was ~0.45 px at every zoom (4096 over a square that scales with the view), i.e. 4x oversampled by area.
 */
export const SHADOW_FAR_TEXEL_PX = 0.9;
/** A static-shadow refresh driven by the moving sun waits until a shadow tip would move this many pixels. */
export const SUN_SHIFT_PX = 1.5;
/** ...and never refreshes faster than the old fixed day step did (so no view refreshes more often than before). */
export const SUN_MIN_DAY_STEP = 0.002;

const _r = new THREE.Vector3();
const _u = new THREE.Vector3();
const _d = new THREE.Vector3();
const _c = new THREE.Vector3();

/**
 * Light-space bounds of the part of the scene the orthographic `camera` can see between heights `yMin` and
 * `yMax`: the 8 corners of (view frustum) x (y slab), projected on `sunRight` / `sunUp`. `camera.matrixWorld`
 * must be current (syncIsoCamera / applyViewYaw update it).
 */
export function viewReceiverRect(
  camera: THREE.OrthographicCamera,
  yMin: number,
  yMax: number,
  sunRight: THREE.Vector3,
  sunUp: THREE.Vector3,
  out: LightRect = emptyRect()
): LightRect {
  const e = camera.matrixWorld.elements;
  _r.set(e[0], e[1], e[2]).normalize();
  _u.set(e[4], e[5], e[6]).normalize();
  _d.set(-e[8], -e[9], -e[10]).normalize();
  _c.set(e[12], e[13], e[14]);
  const z = camera.zoom || 1;
  out.u0 = Infinity; out.u1 = -Infinity; out.v0 = Infinity; out.v1 = -Infinity;
  // A camera looking (almost) level never meets the slab; fall back to a generous depth.
  const dy = Math.abs(_d.y) < 1e-3 ? -1e-3 : _d.y;
  // 8 corners unrolled (k: bit0 = right/left, bit1 = top/bottom, bit2 = yMax/yMin); no per-call allocations.
  for (let k = 0; k < 8; k++) {
    const sx = (k & 1 ? camera.right : camera.left) / z;
    const sy = (k & 2 ? camera.top : camera.bottom) / z;
    const Y = k & 4 ? yMax : yMin;
    const bx = _c.x + _r.x * sx + _u.x * sy;
    const by = _c.y + _r.y * sx + _u.y * sy;
    const bz = _c.z + _r.z * sx + _u.z * sy;
    const t = (Y - by) / dy;
    const px = bx + _d.x * t, pz = bz + _d.z * t;
    const u = px * sunRight.x + Y * sunRight.y + pz * sunRight.z;
    const v = px * sunUp.x + Y * sunUp.y + pz * sunUp.z;
    if (u < out.u0) out.u0 = u;
    if (u > out.u1) out.u1 = u;
    if (v < out.v0) out.v0 = v;
    if (v > out.v1) out.v1 = v;
  }
  return out;
}

/**
 * Extreme of the linear function p . a over an axis-aligned box: the max for sign = 1, the min for sign = -1
 * (exact, picks the right corner per axis; module-level so the per-frame callers allocate nothing).
 */
export function boxSpan(box: THREE.Box3, a: THREE.Vector3, sign: 1 | -1): number {
  const lo = box.min, hi = box.max;
  return (sign * a.x > 0 ? a.x * hi.x : a.x * lo.x) + (sign * a.y > 0 ? a.y * hi.y : a.y * lo.y) + (sign * a.z > 0 ? a.z * hi.z : a.z * lo.z);
}

/** Light-space bounds of an axis-aligned box (exact: per-axis min/max of a linear function). */
export function boxLightRect(box: THREE.Box3, sunRight: THREE.Vector3, sunUp: THREE.Vector3, out: LightRect = emptyRect()): LightRect {
  out.u0 = boxSpan(box, sunRight, -1);
  out.u1 = boxSpan(box, sunRight, 1);
  out.v0 = boxSpan(box, sunUp, -1);
  out.v1 = boxSpan(box, sunUp, 1);
  return out;
}

export function rectsOverlap(a: LightRect, b: LightRect, margin = 0): boolean {
  return a.u0 <= b.u1 + margin && a.u1 >= b.u0 - margin && a.v0 <= b.v1 + margin && a.v1 >= b.v0 - margin;
}

/** Smallest rectangle containing both (grows `a` in place). An empty `b` (u0 > u1 or v0 > v1, e.g. a chunk
 *  receiver rect whose box and view slab do not overlap) adds nothing. */
export function unionRect(a: LightRect, b: LightRect): LightRect {
  if (b.u0 > b.u1 || b.v0 > b.v1) return a;
  if (b.u0 < a.u0) a.u0 = b.u0;
  if (b.u1 > a.u1) a.u1 = b.u1;
  if (b.v0 < a.v0) a.v0 = b.v0;
  if (b.v1 > a.v1) a.v1 = b.v1;
  return a;
}

/**
 * Visible receivers of one chunk: its box's light rect intersected with the view slab between the chunk's own
 * lowest and highest point (both are supersets of the visible part, so the intersection is too). The union over
 * in-view chunks is much tighter than one slab spanning the tallest tower in view.
 */
export function chunkReceiverRect(
  camera: THREE.OrthographicCamera,
  box: THREE.Box3,
  sunRight: THREE.Vector3,
  sunUp: THREE.Vector3,
  out: LightRect,
  tmp: LightRect = emptyRect()
): LightRect {
  boxLightRect(box, sunRight, sunUp, out);
  viewReceiverRect(camera, box.min.y, box.max.y, sunRight, sunUp, tmp);
  out.u0 = Math.max(out.u0, tmp.u0);
  out.u1 = Math.min(out.u1, tmp.u1);
  out.v0 = Math.max(out.v0, tmp.v0);
  out.v1 = Math.min(out.v1, tmp.v1);
  return out;
}

export interface ShadowMapPlan {
  /** Allocated map size in texels. */
  w: number;
  h: number;
  /** World size of one (square) texel: always the requested texel, never coarser. */
  texel: number;
  /** World size the map covers (w * texel, h * texel); smaller than the need when the map is clamped. */
  coverU: number;
  coverV: number;
}

/**
 * Chooses a shadow-map size that covers `needU` x `needV` world units at `texel` world units per texel, rounded
 * up to SHADOW_MAP_STEP and clamped to `maxSize` (the quality tier's size). The texel never grows: when the
 * map is clamped it covers less (see `placeShadowWindow`), so shadows never get blurrier than the old fit.
 * The current allocation (`curW`, `curH`) is kept while it covers the need and is at most ~1.5x oversized, so a
 * zoom gesture reallocates the depth target only a few times instead of every frame.
 */
export function planShadowMap(needU: number, needV: number, texel: number, maxSize: number, curW: number, curH: number): ShadowMapPlan {
  const lo = Math.min(SHADOW_MAP_MIN, maxSize);
  const axis = (need: number, cur: number): number => {
    // 1e-6: the old square fit (need == tier * texel) must land exactly on the tier size despite rounding
    const want = Math.min(maxSize, Math.max(lo, Math.ceil(need / texel / SHADOW_MAP_STEP - 1e-6) * SHADOW_MAP_STEP));
    return cur >= want && cur <= Math.max(want * 1.5, want + SHADOW_MAP_STEP) && cur <= maxSize ? cur : want;
  };
  const w = axis(needU, curW);
  const h = axis(needV, curH);
  return { w, h, texel, coverU: w * texel, coverV: h * texel };
}

/** Height band above the lowest visible point that the shadow window always keeps when it must be cropped. */
export const SHADOW_GROUND_BAND = 4;

/**
 * Places a `coverU` x `coverV` shadow window over the receiver rect `r`. Where an axis fits, the window is
 * centred on `r`. Where it does not (tall towers at near zoom would need more than the tier's map at the old
 * texel size), the window slides to keep `ground` (the visible ground band, see SHADOW_GROUND_BAND) fully covered
 * while staying as centred on `r` as possible, so only the tops of the tallest towers lose their shadows.
 */
export function placeShadowWindow(r: LightRect, ground: LightRect, coverU: number, coverV: number, out: LightRect = emptyRect()): LightRect {
  const axis = (a0: number, a1: number, g0: number, g1: number, L: number): number => {
    let start = (a0 + a1) / 2 - L / 2;
    if (L >= a1 - a0) return start;
    if (L >= g1 - g0) start = Math.min(Math.max(start, g1 - L), g0); // keep the ground band inside
    else start = (g0 + g1) / 2 - L / 2;
    return start;
  };
  out.u0 = axis(r.u0, r.u1, ground.u0, ground.u1, coverU);
  out.u1 = out.u0 + coverU;
  out.v0 = axis(r.v0, r.v1, ground.v0, ground.v1, coverV);
  out.v1 = out.v0 + coverV;
  return out;
}

/**
 * Ground-plane movement (world units per unit of caster height) of a shadow tip when the sun direction changes
 * from `a` to `b` (unit vectors toward the sun). A caster of height h throws its tip h * (-dir.xz / dir.y) away.
 */
export function sunShadowShift(a: THREE.Vector3, b: THREE.Vector3): number {
  const ay = Math.max(a.y, 0.05), by = Math.max(b.y, 0.05);
  return Math.hypot(a.x / ay - b.x / by, a.z / ay - b.z / by);
}

/**
 * Static-shadow refresh policy for the moving sun: refresh once a shadow tip of the tallest visible caster
 * (`heightRange` world units) has moved SUN_SHIFT_PX on screen, but never on a finer day step than the old policy.
 */
export function sunMovedNoticeably(shift: number, heightRange: number, pxPerUnit: number, dayDelta: number): boolean {
  return dayDelta > SUN_MIN_DAY_STEP && shift * Math.max(heightRange, 1) * pxPerUnit >= SUN_SHIFT_PX;
}

/**
 * Base PCF radius (in shadow-map texels at the tier's own texel size) of the sun shadow. `crisp` (the `crispShadow`
 * A/B flag) tightens the penumbra: high 3.2 -> 1.8, medium 1.8 -> 1.2. The bias values stay as they are: a narrower
 * kernel samples a smaller patch of the receiver, so slope-induced acne can only fall, and normalBias is a world-space
 * offset that does not depend on the radius. Low has no shadows.
 */
export function shadowBaseRadiusFor(high: boolean, crisp: boolean): number {
  if (crisp) return high ? 1.8 : 1.2;
  return high ? 3.2 : 1.8;
}
