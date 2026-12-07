/**
 * Shared 3D geometry primitives for Theme Park rides, observation wheels, waterslides,
 * festive striped canopies, catenary festoons, and night skybeams.
 *
 * All geometry is emitted strictly in lot-local `(u, y, v)` coordinates through `Frame`
 * (`f.quad` / `f.tri`) so every building rotation (`rot = 0..3`) transforms identically
 * without axis-aligned box distortion, and all emissives strictly obey the `lit === 0`
 * zero-emissive invariant and `materials3d.ts` shader bands.
 */
import { GeoBatch, rgb, shade, type RGB, type V3 } from '../geoKit.ts';
import { detail, farOnly, type Frame } from './kit.ts';

function v3Sub(a: V3, b: V3): V3 {
  return [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
}
function v3Add(a: V3, b: V3): V3 {
  return [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
}
function v3Scale(a: V3, s: number): V3 {
  return [a[0] * s, a[1] * s, a[2] * s];
}
function v3Dot(a: V3, b: V3): number {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}
function v3Cross(a: V3, b: V3): V3 {
  return [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
  ];
}
function v3Len(a: V3): number {
  return Math.hypot(a[0], a[1], a[2]);
}
function v3Norm(a: V3): V3 {
  const l = v3Len(a);
  return l > 1e-7 ? [a[0] / l, a[1] / l, a[2] / l] : [0, 1, 0];
}

function perpBasis(t: V3): [V3, V3] {
  const ref: V3 = Math.abs(t[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
  const n = v3Norm(v3Cross(ref, t));
  const b = v3Norm(v3Cross(t, n));
  return [n, b];
}

/**
 * True arbitrarily-oriented 3D beam, spoke, A-frame leg, or curved tree trunk between
 * local points `a` and `b` with tapered radii `r0 -> r1`. Emits `2 * seg` triangles.
 */
export function emitStrut(
  f: Frame,
  bat: GeoBatch,
  a: V3,
  b: V3,
  r0: number,
  r1: number,
  col: RGB,
  seg = 4,
  e = 0,
  capEnds = false
): void {
  const d = v3Sub(b, a);
  const len = v3Len(d);
  if (len < 1e-5 || (r0 <= 0 && r1 <= 0)) return;
  const t = v3Scale(d, 1 / len);
  const [n, bi] = perpBasis(t);
  const ringA: V3[] = [];
  const ringB: V3[] = [];
  for (let i = 0; i < seg; i++) {
    const ang = (i / seg) * Math.PI * 2 + Math.PI / seg;
    const ca = Math.cos(ang), sa = Math.sin(ang);
    const dir: V3 = [n[0] * ca + bi[0] * sa, n[1] * ca + bi[1] * sa, n[2] * ca + bi[2] * sa];
    ringA.push(v3Add(a, v3Scale(dir, r0)));
    ringB.push(v3Add(b, v3Scale(dir, r1)));
  }
  const sideDark = shade(col, 0.9);
  for (let i = 0; i < seg; i++) {
    const j = (i + 1) % seg;
    const faceCol = i % 2 === 0 ? col : sideDark;
    f.quad(bat, ringA[i], ringA[j], ringB[j], ringB[i], faceCol, e);
  }
  if (capEnds && seg >= 3) {
    for (let i = 1; i < seg - 1; i++) {
      f.tri(bat, ringB[0], ringB[i], ringB[i + 1], shade(col, 1.04), e);
      f.tri(bat, ringA[0], ringA[i + 1], ringA[i], shade(col, 0.85), e);
    }
  }
}

/**
 * Twist-free Bishop parallel-transport 3D swept mesh along `pts`.
 * `profile` is a closed (or open) loop of `[right, up]` offsets around the centerline;
 * `banks` (optional, radians) twists the local up-vector for banked roller-coaster turns.
 */
export function emitSweptProfile(
  f: Frame,
  bat: GeoBatch,
  pts: readonly V3[],
  profile: ReadonlyArray<readonly [number, number]>,
  banks: readonly number[] | null,
  colSide: RGB,
  colTop: RGB,
  closedPath: boolean,
  e = 0,
  closedProfile = true,
  precomputed?: { rights: readonly V3[]; ups: readonly V3[] }
): void {
  const nPts = pts.length;
  const m = profile.length;
  if (nPts < 2 || m < 2) return;

  // Compute tangents at every point
  const tangents: V3[] = new Array(nPts);
  for (let i = 0; i < nPts; i++) {
    const prev = closedPath ? pts[(i - 1 + nPts) % nPts] : pts[Math.max(0, i - 1)];
    const next = closedPath ? pts[(i + 1) % nPts] : pts[Math.min(nPts - 1, i + 1)];
    tangents[i] = v3Norm(v3Sub(next, prev));
  }

  // Parallel-transport Bishop frames (or use precomputed vertical-loop-locked frames)
  const rights: V3[] = precomputed ? [...precomputed.rights] : new Array(nPts);
  const ups: V3[] = precomputed ? [...precomputed.ups] : new Array(nPts);
  if (!precomputed) {
  {
    const t0 = tangents[0];
    const worldUp: V3 = Math.abs(t0[1]) < 0.92 ? [0, 1, 0] : [1, 0, 0];
    rights[0] = v3Norm(v3Cross(t0, worldUp));
    ups[0] = v3Norm(v3Cross(rights[0], t0));
  }
  for (let i = 1; i < nPts; i++) {
    const tPrev = tangents[i - 1];
    const tCurr = tangents[i];
    const axis = v3Cross(tPrev, tCurr);
    const axisLen = v3Len(axis);
    if (axisLen < 1e-6) {
      rights[i] = rights[i - 1];
      ups[i] = ups[i - 1];
    } else {
      const k = v3Scale(axis, 1 / axisLen);
      const cosA = Math.max(-1, Math.min(1, v3Dot(tPrev, tCurr)));
      const sinA = Math.sqrt(Math.max(0, 1 - cosA * cosA));
      // Rodrigues rotation of previous right vector onto new normal plane
      const rPrev = rights[i - 1];
      const kDotR = v3Dot(k, rPrev);
      const kCrossR = v3Cross(k, rPrev);
      const rRot: V3 = [
        rPrev[0] * cosA + kCrossR[0] * sinA + k[0] * kDotR * (1 - cosA),
        rPrev[1] * cosA + kCrossR[1] * sinA + k[1] * kDotR * (1 - cosA),
        rPrev[2] * cosA + kCrossR[2] * sinA + k[2] * kDotR * (1 - cosA),
      ];
      // Re-orthogonalize against tCurr
      const proj = v3Dot(rRot, tCurr);
      rights[i] = v3Norm(v3Sub(rRot, v3Scale(tCurr, proj)));
      ups[i] = v3Norm(v3Cross(rights[i], tCurr));
    }
  }

  // If closedPath, distribute any tiny holonomy twist evenly around the loop
  if (closedPath) {
    const rEnd = rights[nPts - 1];
    const t0 = tangents[0];
    const proj = v3Dot(rEnd, t0);
    const rEndFlat = v3Norm(v3Sub(rEnd, v3Scale(t0, proj)));
    const cosH = Math.max(-1, Math.min(1, v3Dot(rEndFlat, rights[0])));
    const sinH = v3Dot(v3Cross(rEndFlat, rights[0]), t0);
    const holonomy = Math.atan2(sinH, cosH);
    if (Math.abs(holonomy) > 1e-4) {
      for (let i = 1; i < nPts; i++) {
        const a = (i / nPts) * holonomy;
        const ca = Math.cos(a), sa = Math.sin(a);
        const r0 = rights[i], u0 = ups[i];
        rights[i] = [r0[0] * ca + u0[0] * sa, r0[1] * ca + u0[1] * sa, r0[2] * ca + u0[2] * sa];
        ups[i] = [-r0[0] * sa + u0[0] * ca, -r0[1] * sa + u0[1] * ca, -r0[2] * sa + u0[2] * ca];
      }
    }
  }
  }

  // Build swept rings (applying optional banking angle per point when not precomputed)
  const rings: V3[][] = new Array(nPts);
  for (let i = 0; i < nPts; i++) {
    const bank = !precomputed && banks ? banks[i] ?? 0 : 0;
    let rVec = rights[i];
    let uVec = ups[i];
    if (Math.abs(bank) > 1e-5) {
      const cb = Math.cos(bank), sb = Math.sin(bank);
      rVec = [rVec[0] * cb + uVec[0] * sb, rVec[1] * cb + uVec[1] * sb, rVec[2] * cb + uVec[2] * sb];
      uVec = [-rights[i][0] * sb + uVec[0] * cb, -rights[i][1] * sb + uVec[1] * cb, -rights[i][2] * sb + uVec[2] * cb];
    }
    const p = pts[i];
    const ring: V3[] = new Array(m);
    for (let j = 0; j < m; j++) {
      const [pr, pu] = profile[j];
      ring[j] = [
        p[0] + rVec[0] * pr + uVec[0] * pu,
        p[1] + rVec[1] * pr + uVec[1] * pu,
        p[2] + rVec[2] * pr + uVec[2] * pu,
      ];
    }
    rings[i] = ring;
  }

  const segCount = closedPath ? nPts : nPts - 1;
  const edgeCount = closedProfile ? m : m - 1;
  const colBot = shade(colSide, 0.84);
  for (let i = 0; i < segCount; i++) {
    const rA = rings[i];
    const rB = rings[(i + 1) % nPts];
    for (let j = 0; j < edgeCount; j++) {
      const jn = (j + 1) % m;
      const pyMid = (profile[j][1] + profile[jn][1]) * 0.5;
      const col = pyMid > 0.002 ? colTop : pyMid < -0.002 ? colBot : colSide;
      f.quad(bat, rA[j], rA[jn], rB[jn], rB[j], col, e);
    }
  }
}

/**
 * Alternating two-color conical tent roof (e.g., 16-wedge Venetian Carousel canopy).
 * Draws outward-facing alternating colored wedges plus a closed underside brim.
 */
export function emitStripedCone(
  f: Frame,
  bat: GeoBatch,
  u: number,
  y: number,
  v: number,
  rBot: number,
  rTop: number,
  h: number,
  segs: number,
  colA: RGB,
  colB: RGB,
  eA = 0,
  eB = 0
): void {
  const n = Math.max(6, segs);
  for (let i = 0; i < n; i++) {
    const a0 = (i / n) * Math.PI * 2;
    const a1 = ((i + 1) / n) * Math.PI * 2;
    const c0 = Math.cos(a0), s0 = Math.sin(a0);
    const c1 = Math.cos(a1), s1 = Math.sin(a1);
    const isA = i % 2 === 0;
    const col = isA ? colA : colB;
    const e = isA ? eA : eB;
    const b0: V3 = [u + c0 * rBot, y, v + s0 * rBot];
    const b1: V3 = [u + c1 * rBot, y, v + s1 * rBot];
    if (rTop <= 0.004) {
      const apex: V3 = [u, y + h, v];
      f.tri(bat, b1, b0, apex, col, e);
    } else {
      const t0: V3 = [u + c0 * rTop, y + h, v + s0 * rTop];
      const t1: V3 = [u + c1 * rTop, y + h, v + s1 * rTop];
      f.quad(bat, b1, b0, t0, t1, col, e);
    }
  }
}

/**
 * Catenary festoon string-light garland between two local 3D anchor points `a` and `b`.
 * Uses steady warm/festive band `e = 2.88` (zero bedtime shutoff!) strictly when `activeLit > 0`,
 * and unlit muted cream beads when dark (`lit === 0` invariant).
 */
export function emitFestoon(
  f: Frame,
  a: V3,
  b: V3,
  sag: number,
  bulbs: number,
  size: number,
  cols: readonly RGB[],
  activeLit: number
): void {
  const count = Math.max(2, bulbs);
  const ptAt = (t: number): V3 => [
    a[0] + (b[0] - a[0]) * t,
    a[1] + (b[1] - a[1]) * t - 4 * sag * t * (1 - t),
    a[2] + (b[2] - a[2]) * t,
  ];
  detail(f, () => {
    const wireCol = rgb('#2c3038');
    const segs = Math.min(8, count + 1);
    for (let i = 0; i < segs; i++) {
      emitStrut(f, f.b.m, ptAt(i / segs), ptAt((i + 1) / segs), 0.0025, 0.0025, wireCol, 4);
    }
    const bat = activeLit > 0 ? f.b.e : f.b.s;
    const e = activeLit > 0 ? 2.88 : 0;
    for (let i = 1; i <= count; i++) {
      const t = i / (count + 1);
      const p = ptAt(t);
      const c = activeLit > 0 ? cols[(i - 1) % cols.length] : rgb('#d4ccb8');
      f.box(bat, p[0], p[1] - size * 0.5, p[2], size, size, size, c, { e });
    }
  });
  farOnly(f, () => {
    if (activeLit <= 0) return;
    const mid = ptAt(0.5);
    f.box(f.b.e, mid[0], mid[1] - size * 0.6, mid[2], size * 1.45, size * 1.45, size * 1.45, cols[0], { e: 2.88 });
  });
}

/**
 * Soft-feathered additive night skybeam behind flagship theme park landmarks (`f.b.beam`),
 * matching `nightlife.ts`'s feathered-edge gradient (black at edges -> bright core -> fades to tip).
 * Emits single-sided quads (since `getBeamMaterial` uses `THREE.DoubleSide`) and strictly emits
 * nothing when `activeLit <= 0` or `f.b.beam` is unavailable.
 */
export function emitSkyBeam(
  f: Frame,
  a: V3,
  b: V3,
  wa: number,
  wb: number,
  col: RGB,
  strength: number,
  activeLit: number
): void {
  if (activeLit <= 0 || !f.b.beam) return;
  const beam = f.b.beam;
  const d = v3Sub(b, a);
  if (v3Len(d) < 1e-4) return;
  const t = v3Norm(d);
  const [n, bi] = perpBasis(t);
  const off: RGB = [0, 0, 0];
  const dim = (k: number): RGB => [col[0] * k * strength, col[1] * k * strength, col[2] * k * strength];
  const soft = 2.4;
  const fade: ReadonlyArray<readonly [number, number, number, number]> = [
    [0, 0.58, 0.38, 0.24],
    [0.38, 0.24, 1, 0],
  ];
  for (const ax of [n, bi]) {
    const at = (u: number, s: number): V3 => {
      const w = (wa + (wb - wa) * u) * soft * s;
      return f.p(
        a[0] + d[0] * u + ax[0] * w,
        a[1] + d[1] * u + ax[1] * w,
        a[2] + d[2] * u + ax[2] * w
      );
    };
    for (const [t0, k0, t1, k1] of fade) {
      const lo = dim(k0), hi = dim(k1);
      beam.quadShade(at(t0, -1), at(t0, 0), at(t1, 0), at(t1, -1), off, lo, hi, off);
      beam.quadShade(at(t0, 0), at(t0, 1), at(t1, 1), at(t1, 0), lo, off, off, hi);
    }
  }
}
