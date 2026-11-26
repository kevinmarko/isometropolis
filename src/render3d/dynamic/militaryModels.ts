/**
 * Military and monster unit archetypes (AD8, see docs/art-direction/ad8_military.md).
 *
 * Style: chunky, heroic low-poly miniatures. Each type has a distinct silhouette
 * (shield + spear, bow, staff, horse + rider, trebuchet, sails + oars) and carries the
 * owning realm's colour (instanceColor, gated per vertex by aTint) on its largest
 * camera-facing surfaces: tabards, shields, cloaks, robes, caparisons, sails and flags.
 *
 * Conventions match models.ts: +Z forward, +Y up, y = 0 on the ground (warship/kraken: the
 * waterline). aLimb = [amp, pivotY, pivotZ] pitches a part about the X axis by
 * aSwing * amp * 0.52; a negative pivotY selects the mirrored "wing" roll about Z
 * (see dynamic/materials.ts). aEmis > 4.5 is the arcane band (glows by day too).
 *
 * The builder is passed in from models.ts (structural type below), so this module has no
 * runtime import of models.ts and does not depend on the civilian humanoid base.
 */
import * as THREE from 'three';
import { RGB, V3, rgb, shade } from '../geoKit.ts';

type Limb = readonly [number, number, number];

/** The subset of models.ts `VehicleGeoBuilder` this module needs. */
export interface MilitaryGeoBuilder {
  tri(a: V3, b: V3, c: V3, color: RGB, e?: number, t?: number, limb?: Limb): void;
  quad(a: V3, b: V3, c: V3, d: V3, color: RGB, e?: number, t?: number, limb?: Limb): void;
  box(
    cx: number,
    y0: number,
    cz: number,
    sx: number,
    sy: number,
    sz: number,
    color: RGB,
    opts?: { top?: RGB; side?: RGB; e?: number; t?: number; rotY?: number; limb?: Limb }
  ): void;
  taperedBox(
    cx: number,
    y0: number,
    cz: number,
    bx: number,
    bz: number,
    tx: number,
    tz: number,
    h: number,
    zShiftTop: number,
    color: RGB,
    opts?: { top?: RGB; side?: RGB; e?: number; t?: number; limb?: Limb }
  ): void;
  wheelX(cx: number, cy: number, cz: number, r: number, width: number, color: RGB, seg?: number, t?: number): void;
  shipHull(
    len: number,
    beam: number,
    y0: number,
    y1: number,
    bowScale: number,
    sternScale: number,
    color: RGB,
    deckColor: RGB,
    t?: number
  ): void;
  toGeometry(): THREE.BufferGeometry;
}

export type MilitaryArchetypeId =
  | 'shaman'
  | 'oracle'
  | 'technomancer'
  | 'astral_sage'
  | 'wyrm'
  | 'sky_drake'
  | 'star_wyrm'
  | 'earth_titan'
  | 'iron_colossus'
  | 'crystal_titan'
  | 'leviathan'
  | 'abyssal_kraken'
  | 'void_kraken'
  | 'tribal_rider'
  | 'vanguard'
  | 'marksman'
  | 'interceptor'
  | 'pulse_artillery'
  | 'aegis_cruiser'
  | 'celestial'
  | 'starbow'
  | 'pegasus'
  | 'solar_cannon'
  | 'dreadnought'
  | 'tribesman'
  | 'hunter'
  | 'chariot'
  | 'ram'
  | 'canoe'
  | 'hoplite'
  | 'bowman'
  | 'ballista'
  | 'trireme'
  | 'sapper'
  | 'ranger'
  | 'raider'
  | 'paladin'
  | 'soldier'
  | 'archer'
  | 'mage'
  | 'cavalry'
  | 'siege'
  | 'warship'
  | 'dragon'
  | 'behemoth'
  | 'kraken';

// ---------------------------------------------------------------------------
// Palette
// ---------------------------------------------------------------------------
/** Tint base: realm colour at full strength (use with t: 1). */
const REALM = rgb('#ffffff');
/** Darker realm shade for trim (same tint, darker base). */
const REALM_DK = shade(REALM, 0.58);
const REALM_MID = shade(REALM, 0.78);

const SKIN = rgb('#efc39c');
const STEEL_LT = rgb('#c9d2dc');
const STEEL = rgb('#8a96a3');
const STEEL_DK = rgb('#4b5563');
const LEATHER = rgb('#7a4b2a');
const LEATHER_DK = rgb('#4a2f1f');
const WOOD = rgb('#8b5a2b');
const WOOD_DK = rgb('#5a3a22');
const GOLD = rgb('#e0a82e');
const CREAM = rgb('#efe6d2');
const BOOT = rgb('#3a2a20');
const TROUSER = rgb('#3a3f4a');
const BONE = rgb('#e7dcc4');
const ARCANE_VIOLET = rgb('#9b4dff');
const ARCANE_AMBER = rgb('#ffd23f');
const MAGMA = rgb('#ff7a1a');
const KRAKEN_EYE = rgb('#3ff0d0');
// Ages I–II (bronze age / classical)
const HIDE = rgb('#9b7650');
const HIDE_DK = rgb('#6e5238');
const FUR = rgb('#7d6b55');
const WOLF = rgb('#8c8a84');
const WOLF_LT = rgb('#b3b0a8');
const HAIR = rgb('#2b1d14');
const FLINT = rgb('#55545c');
const BRONZE = rgb('#c08a3e');
const BRONZE_DK = rgb('#8a5f2a');
const LINEN = rgb('#ebe3cc');
const LINEN_DK = rgb('#cfc4a6');
const SINEW = rgb('#b8a27a');
const SLIT = rgb('#1f2430');
// Age V (Astral Pantheon): marble, gold and violet crystal, matching the era's spires and roofs
const MARBLE = rgb('#eef1f5');
const MARBLE_DK = rgb('#b8c0cc');
const ASTRAL = rgb('#a78bfa');
const HALO_GOLD = rgb('#ffe39a');
// Age IV (Modern Metropolis): gunmetal and slate after the era's steel towers, cyan night lights
const GUNMETAL = rgb('#3f4650');
const SLATE = rgb('#94a3b8');
const SLATE_DK = rgb('#64748b');
const CYAN = rgb('#38bdf8');
const VISOR = rgb('#0f172a');
/** aEmis for blinking beacons (the strobe band in materials.ts; self-coloured, day and night). */
const STROBE = 3.2;

/** aEmis value for the arcane (day + night, breathing) glow band. */
const ARCANE = 5.0;
/** Night-only self-coloured glow (lanterns). */
const LANTERN = 1.8;

const NO_LIMB: Limb = [0, 0, 0];

interface Paint {
  e?: number;
  t?: number;
  limb?: Limb;
}

// ---------------------------------------------------------------------------
// Small vector helpers + oriented primitives built on tri()/quad()
// ---------------------------------------------------------------------------
const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const add = (a: V3, b: V3): V3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const mul = (a: V3, k: number): V3 => [a[0] * k, a[1] * k, a[2] * k];
const dot = (a: V3, b: V3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = (a: V3): V3 => {
  const l = Math.hypot(a[0], a[1], a[2]) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};
const lerp3 = (a: V3, b: V3, t: number): V3 => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

/** Orthonormal frame (side, up) perpendicular to axis d. */
function frame(d: V3): [V3, V3] {
  const ref: V3 = Math.abs(d[1]) > 0.92 ? [0, 0, 1] : [0, 1, 0];
  const s = norm(cross(ref, d));
  const v = cross(d, s);
  return [s, v];
}

/** Lit like VehicleGeoBuilder.box: tops full colour, sides 0.92, undersides 0.75. */
function litShade(c: RGB, ny: number): RGB {
  if (ny > 0.5) return c;
  if (ny < -0.5) return shade(c, 0.75 * 0.92);
  return shade(c, 0.92);
}

/** Emit a convex planar face (3 or 4 points), wound so its normal points away from `center`. */
function face(b: MilitaryGeoBuilder, pts: V3[], center: V3, color: RGB, p: Paint, lit = true): void {
  let n = cross(sub(pts[1], pts[0]), sub(pts[2], pts[0]));
  const nl = Math.hypot(n[0], n[1], n[2]);
  if (nl < 1e-12) return;
  let fc: V3 = [0, 0, 0];
  for (const q of pts) fc = add(fc, q);
  fc = mul(fc, 1 / pts.length);
  let ordered = pts;
  if (dot(n, sub(fc, center)) < 0) {
    ordered = pts.length === 3 ? [pts[0], pts[2], pts[1]] : [pts[0], pts[3], pts[2], pts[1]];
    n = mul(n, -1);
  }
  const col = lit ? litShade(color, n[1] / nl) : color;
  const e = p.e ?? 0, t = p.t ?? 0, limb = p.limb ?? NO_LIMB;
  if (ordered.length === 3) b.tri(ordered[0], ordered[1], ordered[2], col, e, t, limb);
  else b.quad(ordered[0], ordered[1], ordered[2], ordered[3], col, e, t, limb);
}

/**
 * Oriented (optionally tapered) box from a to c. `w` spans the frame's side axis
 * (horizontal for non-vertical beams), `h` the frame's up axis. 12 tris.
 */
function beam(
  b: MilitaryGeoBuilder,
  a: V3,
  c: V3,
  w: number,
  h: number,
  color: RGB,
  p: Paint & { w1?: number; h1?: number } = {}
): void {
  const d = norm(sub(c, a));
  const [s, v] = frame(d);
  const w1 = Math.max(p.w1 ?? w, 0.0006), h1 = Math.max(p.h1 ?? h, 0.0006);
  const corner = (o: V3, ww: number, hh: number, i: number, j: number): V3 =>
    add(add(o, mul(s, ww * 0.5 * i)), mul(v, hh * 0.5 * j));
  const A = [corner(a, w, h, -1, -1), corner(a, w, h, 1, -1), corner(a, w, h, 1, 1), corner(a, w, h, -1, 1)];
  const C = [corner(c, w1, h1, -1, -1), corner(c, w1, h1, 1, -1), corner(c, w1, h1, 1, 1), corner(c, w1, h1, -1, 1)];
  const center = lerp3(a, c, 0.5);
  for (let i = 0; i < 4; i++) {
    const j = (i + 1) % 4;
    face(b, [A[i], A[j], C[j], C[i]], center, color, p);
  }
  face(b, A, center, color, p);
  face(b, C, center, color, p);
}

/** Oriented cylinder / cone from a (radius r0) to c (radius r1). Caps optional. */
function cyl(
  b: MilitaryGeoBuilder,
  a: V3,
  c: V3,
  r0: number,
  r1: number,
  seg: number,
  color: RGB,
  p: Paint & { cap0?: RGB | null; cap1?: RGB | null; capT0?: number; capT1?: number } = {}
): void {
  const d = norm(sub(c, a));
  const [s, v] = frame(d);
  const ring = (o: V3, r: number, i: number): V3 => {
    const ang = (i / seg) * Math.PI * 2;
    return add(add(o, mul(s, Math.cos(ang) * r)), mul(v, Math.sin(ang) * r));
  };
  const center = lerp3(a, c, 0.5);
  for (let i = 0; i < seg; i++) {
    const a0 = ring(a, r0, i), a1 = ring(a, r0, i + 1);
    const c0 = ring(c, r1, i), c1 = ring(c, r1, i + 1);
    if (r1 < 1e-5) face(b, [a0, a1, c], center, color, p);
    else if (r0 < 1e-5) face(b, [a, c1, c0], center, color, p);
    else face(b, [a0, a1, c1, c0], center, color, p);
  }
  const cap0 = p.cap0 === undefined ? color : p.cap0;
  const cap1 = p.cap1 === undefined ? color : p.cap1;
  if (cap0 && r0 >= 1e-5) {
    const cp: Paint = { ...p, t: p.capT0 ?? p.t };
    for (let i = 0; i < seg; i++) face(b, [a, ring(a, r0, i), ring(a, r0, i + 1)], center, cap0, cp);
  }
  if (cap1 && r1 >= 1e-5) {
    const cp: Paint = { ...p, t: p.capT1 ?? p.t };
    for (let i = 0; i < seg; i++) face(b, [c, ring(c, r1, i), ring(c, r1, i + 1)], center, cap1, cp);
  }
}

/** One-sided flat disc (fan) facing direction n. */
function disc(b: MilitaryGeoBuilder, c: V3, n: V3, r: number, seg: number, color: RGB, p: Paint = {}): void {
  const d = norm(n);
  const [s, v] = frame(d);
  const behind = sub(c, d);
  for (let i = 0; i < seg; i++) {
    const a0 = (i / seg) * Math.PI * 2, a1 = ((i + 1) / seg) * Math.PI * 2;
    const p0 = add(add(c, mul(s, Math.cos(a0) * r)), mul(v, Math.sin(a0) * r));
    const p1 = add(add(c, mul(s, Math.cos(a1) * r)), mul(v, Math.sin(a1) * r));
    face(b, [c, p0, p1], behind, color, p);
  }
}

/** Octahedron (crystal, rock, eye). 8 tris. */
function octa(b: MilitaryGeoBuilder, c: V3, rx: number, ry: number, color: RGB, p: Paint = {}, rz = rx): void {
  const top: V3 = [c[0], c[1] + ry, c[2]];
  const bot: V3 = [c[0], c[1] - ry, c[2]];
  const ring: V3[] = [
    [c[0] + rx, c[1], c[2]],
    [c[0], c[1], c[2] + rz],
    [c[0] - rx, c[1], c[2]],
    [c[0], c[1], c[2] - rz],
  ];
  for (let i = 0; i < 4; i++) {
    const j = (i + 1) % 4;
    face(b, [top, ring[i], ring[j]], c, color, p);
    face(b, [bot, ring[j], ring[i]], c, color, p);
  }
}

/** Double-sided triangle (flags, wing membranes). `up` colour goes on the +Y-facing side. */
function dtri(b: MilitaryGeoBuilder, p0: V3, p1: V3, p2: V3, up: RGB, down: RGB, p: Paint = {}): void {
  const n = cross(sub(p1, p0), sub(p2, p0));
  if (Math.hypot(n[0], n[1], n[2]) < 1e-12) return;
  const e = p.e ?? 0, t = p.t ?? 0, limb = p.limb ?? NO_LIMB;
  const firstUp = n[1] >= 0;
  b.tri(p0, p1, p2, firstUp ? up : down, e, t, limb);
  b.tri(p0, p2, p1, firstUp ? down : up, e, t, limb);
}

/**
 * Swallow-tailed pennant hanging from a vertical pole at (x, yTop..yTop-h, z), streaming
 * along `dir` (unit XZ). 6 tris, double-sided.
 */
function pennant(
  b: MilitaryGeoBuilder,
  x: number,
  yTop: number,
  z: number,
  h: number,
  len: number,
  dirX: number,
  dirZ: number,
  color: RGB,
  p: Paint
): void {
  const at = (u: number, y: number): V3 => [x + dirX * u, y, z + dirZ * u];
  const P0 = at(0, yTop), P1 = at(0, yTop - h);
  const T0 = at(len, yTop - h * 0.12), T1 = at(len, yTop - h * 0.88);
  const N = at(len * 0.62, yTop - h * 0.5);
  dtri(b, P0, P1, N, color, color, p);
  dtri(b, P0, N, T0, color, color, p);
  dtri(b, P1, T1, N, color, color, p);
}

/**
 * Oval slab (tall hide shield, painted eye): front fan, back fan and rim, facing n.
 * The front gets `frontT` (realm paint), the back and rim stay untinted. 4 * seg tris.
 */
function ovalShield(
  b: MilitaryGeoBuilder,
  c: V3,
  n: V3,
  rw: number,
  rh: number,
  seg: number,
  thick: number,
  front: RGB,
  frontT: number,
  back: RGB,
  rim: RGB,
  limb: Limb = NO_LIMB
): void {
  const d = norm(n);
  const [s, v] = frame(d);
  const f = add(c, mul(d, thick * 0.5));
  const k = sub(c, mul(d, thick * 0.5));
  const ring = (o: V3, i: number): V3 => {
    const ang = (i / seg) * Math.PI * 2;
    return add(add(o, mul(s, Math.cos(ang) * rw)), mul(v, Math.sin(ang) * rh));
  };
  for (let i = 0; i < seg; i++) {
    face(b, [f, ring(f, i), ring(f, i + 1)], c, front, { t: frontT, limb });
    face(b, [k, ring(k, i + 1), ring(k, i)], c, back, { limb });
    face(b, [ring(f, i), ring(f, i + 1), ring(k, i + 1), ring(k, i)], c, rim, { limb });
  }
}

/**
 * Painted stripe on a plane through c facing n: from (u0, w0) to (u1, w1) in the plane's
 * (horizontal, up) coordinates. One-sided quad, 2 tris. Used for shield emblems and eyes.
 */
function stripe(
  b: MilitaryGeoBuilder,
  c: V3,
  n: V3,
  u0: number,
  w0: number,
  u1: number,
  w1: number,
  width: number,
  color: RGB,
  p: Paint = {}
): void {
  const d = norm(n);
  const [s, v] = frame(d);
  const P0 = add(add(c, mul(s, u0)), mul(v, w0));
  const P1 = add(add(c, mul(s, u1)), mul(v, w1));
  const q = mul(norm(cross(d, sub(P1, P0))), width * 0.5);
  face(b, [sub(P0, q), add(P0, q), add(P1, q), sub(P1, q)], sub(c, d), color, p);
}

/**
 * Flat double-sided oar from a (loom, width w0) to c (blade, width w1), lying in the plane
 * spanned by the oar and the horizontal. 4 tris (a third of a beam: triremes carry dozens).
 */
function flatOar(b: MilitaryGeoBuilder, a: V3, c: V3, w0: number, w1: number, p: Paint): void {
  const side = norm(cross([0, 1, 0], sub(c, a)));
  const A0 = add(a, mul(side, w0 * 0.5)), A1 = sub(a, mul(side, w0 * 0.5));
  const C0 = add(c, mul(side, w1 * 0.5)), C1 = sub(c, mul(side, w1 * 0.5));
  dtri(b, A0, C0, C1, WOOD, WOOD_DK, p);
  dtri(b, A0, C1, A1, WOOD, WOOD_DK, p);
}

/**
 * Rectangular plate centred at c facing n (half sizes hw across, hh up): front face, back
 * face and four edges. The front gets `frontT`. 12 tris.
 */
function slab(
  b: MilitaryGeoBuilder,
  c: V3,
  n: V3,
  hw: number,
  hh: number,
  thick: number,
  front: RGB,
  frontT: number,
  back: RGB,
  edge: RGB,
  limb: Limb = NO_LIMB,
  frontE = 0
): void {
  const d = norm(n);
  const [s, v] = frame(d);
  const corner = (o: V3, i: number, j: number): V3 => add(add(o, mul(s, hw * i)), mul(v, hh * j));
  const f = add(c, mul(d, thick * 0.5)), k = sub(c, mul(d, thick * 0.5));
  const F = [corner(f, -1, -1), corner(f, 1, -1), corner(f, 1, 1), corner(f, -1, 1)];
  const K = [corner(k, -1, -1), corner(k, 1, -1), corner(k, 1, 1), corner(k, -1, 1)];
  face(b, F, c, front, { t: frontT, e: frontE, limb });
  face(b, K, c, back, { limb });
  for (let i = 0; i < 4; i++) face(b, [F[i], F[(i + 1) % 4], K[(i + 1) % 4], K[i]], c, edge, { limb });
}

/** Flat double-sided ring lying horizontally at c (a halo). 4 * seg tris. */
function halo(b: MilitaryGeoBuilder, c: V3, rOut: number, rIn: number, seg: number, color: RGB, p: Paint = {}): void {
  const at = (r: number, i: number): V3 => {
    const ang = (i / seg) * Math.PI * 2;
    return [c[0] + Math.cos(ang) * r, c[1], c[2] + Math.sin(ang) * r];
  };
  for (let i = 0; i < seg; i++) {
    dtri(b, at(rOut, i), at(rOut, i + 1), at(rIn, i + 1), color, color, p);
    dtri(b, at(rOut, i), at(rIn, i + 1), at(rIn, i), color, color, p);
  }
}

/** Half-width of a VehicleGeoBuilder.shipHull at deck level for a given z (same stations). */
function hullHalfTop(len: number, beamW: number, sternScale: number): (z: number) => number {
  const hl = len * 0.5, hb = beamW * 0.5;
  const zs = [-hl, -hl * 0.34, 0, hl * 0.32, hl];
  const ws = [hb * sternScale, hb, hb, hb * 0.82, 0.004];
  return (z: number): number => {
    for (let i = 0; i < zs.length - 1; i++) {
      if (z <= zs[i + 1]) return (ws[i] + (ws[i + 1] - ws[i]) * ((z - zs[i]) / (zs[i + 1] - zs[i]))) * 1.08;
    }
    return ws[ws.length - 1];
  };
}

// ---------------------------------------------------------------------------
// Military humanoid base (own proportions; does not use models.ts addHumanoidBase)
// ---------------------------------------------------------------------------
const HIP_Y = 0.041;
const SHOULDER_Y = 0.074;

interface TrooperOpts {
  body: RGB;
  bodyT?: number;
  sleeve?: RGB;
  sleeveT?: number;
  legs?: RGB;
  /** Arm swing amplitudes: troops hold weapons steady (small), civilians swing ~0.85. */
  ampL: number;
  ampR: number;
  /** Robe: skip trousers' visibility by wrapping legs in a long flared skirt. */
  robe?: { col: RGB; t: number; trim: RGB };
}

interface TrooperLimbs {
  armL: Limb;
  armR: Limb;
}

/** Heroic-proportioned body: broad shoulders, big head, chunky boots. ~150 tris. */
function addTrooper(b: MilitaryGeoBuilder, o: TrooperOpts): TrooperLimbs {
  const legL: Limb = [1.0, HIP_Y, 0.002];
  const legR: Limb = [-1.0, HIP_Y, 0.002];
  const armL: Limb = [-o.ampL, SHOULDER_Y, 0];
  const armR: Limb = [o.ampR, SHOULDER_Y, 0];
  const legs = o.legs ?? TROUSER;
  const sleeve = o.sleeve ?? o.body;
  const sleeveT = o.sleeveT ?? o.bodyT ?? 0;

  // Boots + legs (minY === 0). Toe/heel stay within 0.0065 of the hip pivot in Z: the
  // shader's anti-scrape lift (|sin| * 0.010) is not scaled, and these models are 1.45x.
  b.box(-0.0085, 0, 0.002, 0.012, 0.011, 0.013, BOOT, { limb: legL });
  b.box(0.0085, 0, 0.002, 0.012, 0.011, 0.013, BOOT, { limb: legR });
  b.box(-0.0085, 0.010, 0, 0.011, 0.034, 0.012, legs, { limb: legL });
  b.box(0.0085, 0.010, 0, 0.011, 0.034, 0.012, legs, { limb: legR });

  if (o.robe) {
    // Flared floor-length robe with a trim hem; legs swing hidden inside.
    b.taperedBox(0, 0.004, 0, 0.046, 0.034, 0.032, 0.023, 0.044, 0, o.robe.col, { t: o.robe.t });
    b.box(0, 0.003, 0, 0.048, 0.005, 0.036, o.robe.trim);
    b.taperedBox(0, 0.046, 0, 0.033, 0.022, 0.040, 0.023, 0.030, 0, o.robe.col, { t: o.robe.t });
  } else {
    // V-shaped torso: narrow waist, broad shoulders
    b.taperedBox(0, 0.040, 0, 0.031, 0.020, 0.040, 0.022, 0.036, 0, o.body, { t: o.bodyT ?? 0 });
  }

  // Arms + hands (held weapons hang off these limbs)
  b.box(-0.0235, 0.049, 0, 0.010, 0.027, 0.011, sleeve, { t: sleeveT, limb: armL });
  b.box(0.0235, 0.049, 0, 0.010, 0.027, 0.011, sleeve, { t: sleeveT, limb: armR });
  b.box(-0.0235, 0.042, 0.001, 0.009, 0.008, 0.010, SKIN, { limb: armL });
  b.box(0.0235, 0.042, 0.001, 0.009, 0.008, 0.010, SKIN, { limb: armR });

  // Neck + oversized miniature head
  b.box(0, 0.075, 0, 0.011, 0.005, 0.011, SKIN);
  b.box(0, 0.079, 0.0005, 0.024, 0.023, 0.023, SKIN);
  return { armL, armR };
}

// ---------------------------------------------------------------------------
// Soldier: crested helm, realm surcoat, round shield, spear with pennant
// ---------------------------------------------------------------------------
function buildSoldier(b: MilitaryGeoBuilder): void {
  const { armL, armR } = addTrooper(b, { body: STEEL, sleeve: STEEL, legs: TROUSER, ampL: 0.15, ampR: 0.15 });

  // Realm surcoat over mail, dark realm hem, belt + gold buckle
  b.taperedBox(0, 0.024, 0, 0.033, 0.023, 0.036, 0.024, 0.046, 0, REALM, { t: 1 });
  b.box(0, 0.023, 0, 0.0345, 0.005, 0.0245, REALM_DK, { t: 1 });
  b.box(0, 0.040, 0, 0.036, 0.006, 0.026, LEATHER_DK);
  b.box(0, 0.040, 0.0125, 0.007, 0.006, 0.003, GOLD);

  // Rounded steel pauldrons
  b.taperedBox(-0.0225, 0.067, 0, 0.016, 0.018, 0.010, 0.013, 0.010, 0, STEEL_LT);
  b.taperedBox(0.0225, 0.067, 0, 0.016, 0.018, 0.010, 0.013, 0.010, 0, STEEL_LT);

  // Nasal helm + realm crest running front to back (reads from above)
  b.box(0, 0.091, 0.0005, 0.026, 0.009, 0.025, STEEL);
  b.taperedBox(0, 0.100, 0.0005, 0.026, 0.025, 0.016, 0.016, 0.008, 0, STEEL_LT);
  b.box(0, 0.083, 0.0125, 0.003, 0.012, 0.002, STEEL_LT);
  b.box(0, 0.106, -0.001, 0.005, 0.010, 0.026, REALM, { t: 1 });

  // Round shield on the left forearm, facing forward-left: realm field, steel rim, dark band, gold boss
  const sc: V3 = [-0.032, 0.052, 0.008];
  const sn = norm([-0.82, 0, 0.57]);
  cyl(b, sub(sc, mul(sn, 0.0022)), add(sc, mul(sn, 0.0022)), 0.0195, 0.0195, 10, STEEL_DK, {
    limb: armL,
    cap0: WOOD_DK,
    capT0: 0,
    cap1: REALM,
    capT1: 1,
  });
  disc(b, add(sc, mul(sn, 0.0028)), sn, 0.0105, 8, REALM_DK, { t: 1, limb: armL });
  octa(b, add(sc, mul(sn, 0.0034)), 0.0042, 0.0042, GOLD, { limb: armL });

  // Spear, steel head, swallow-tail realm pennant
  beam(b, [0.026, 0.006, 0.010], [0.026, 0.150, 0.016], 0.0032, 0.0032, WOOD, { limb: armR });
  cyl(b, [0.026, 0.149, 0.016], [0.026, 0.170, 0.017], 0.0045, 0, 4, STEEL_LT, { limb: armR, cap0: STEEL });
  pennant(b, 0.026, 0.145, 0.0158, 0.014, 0.026, 0, -1, REALM, { t: 1, limb: armR });
}

// ---------------------------------------------------------------------------
// Archer: realm hooded cloak, leather jerkin, quiver, tall longbow
// ---------------------------------------------------------------------------
function buildArcher(b: MilitaryGeoBuilder): void {
  const { armL } = addTrooper(b, {
    body: LEATHER,
    sleeve: rgb('#5d4a33'),
    legs: rgb('#4a4232'),
    ampL: 0.2,
    ampR: 0.6,
  });
  b.box(0, 0.040, 0, 0.033, 0.006, 0.023, LEATHER_DK);

  // Cloak: shoulder mantle + back panel flaring to the knees (big realm read from above)
  b.box(0, 0.068, -0.002, 0.043, 0.008, 0.026, REALM, { t: 1 });
  b.taperedBox(0, 0.026, -0.016, 0.046, 0.006, 0.040, 0.006, 0.046, 0.006, REALM, { t: 1 });
  b.box(0, 0.0255, -0.017, 0.047, 0.004, 0.0075, REALM_DK, { t: 1 });

  // Peaked hood framing the face (face stays visible at the front)
  b.taperedBox(0, 0.082, -0.0045, 0.029, 0.026, 0.010, 0.010, 0.030, -0.010, REALM_MID, { t: 1 });

  // Quiver slung over the right shoulder with pale fletchings
  beam(b, [0.010, 0.040, -0.020], [-0.008, 0.088, -0.023], 0.010, 0.008, LEATHER_DK);
  beam(b, [-0.008, 0.088, -0.023], [-0.012, 0.099, -0.024], 0.009, 0.007, CREAM, { w1: 0.006, h1: 0.004 });

  // Longbow in the left hand: four-segment arc bulging forward + string
  const x = -0.027;
  const bow: V3[] = [
    [x, 0.004, 0.004],
    [x, 0.026, 0.015],
    [x, 0.050, 0.019],
    [x, 0.074, 0.015],
    [x, 0.098, 0.004],
  ];
  for (let i = 0; i < 4; i++) {
    const thick = i === 1 || i === 2 ? 0.0042 : 0.0032;
    beam(b, bow[i], bow[i + 1], thick, thick, WOOD_DK, { limb: armL });
  }
  b.box(x, 0.046, 0.019, 0.006, 0.008, 0.006, LEATHER, { limb: armL });
  beam(b, bow[0], bow[4], 0.0012, 0.0012, CREAM, { limb: armL });
}

// ---------------------------------------------------------------------------
// Mage: realm robe + crooked hat, white beard, staff with glowing arcane crystal
// ---------------------------------------------------------------------------
function buildMage(b: MilitaryGeoBuilder): void {
  const { armL, armR } = addTrooper(b, {
    body: REALM,
    bodyT: 1,
    sleeve: REALM,
    sleeveT: 1,
    ampL: 0.5,
    ampR: 0.18,
    robe: { col: REALM, t: 1, trim: GOLD },
  });

  // Wide bell sleeves over the base arms, dark realm sash + gold clasp
  b.taperedBox(-0.0245, 0.044, 0, 0.015, 0.015, 0.011, 0.012, 0.010, 0, REALM_MID, { t: 1, limb: armL });
  b.taperedBox(0.0245, 0.044, 0, 0.015, 0.015, 0.011, 0.012, 0.010, 0, REALM_MID, { t: 1, limb: armR });
  b.box(0, 0.045, 0, 0.035, 0.006, 0.025, REALM_DK, { t: 1 });
  b.box(0, 0.045, 0.0125, 0.007, 0.006, 0.003, GOLD);

  // Long white beard from the lower face onto the chest
  b.taperedBox(0, 0.062, 0.0115, 0.006, 0.004, 0.018, 0.006, 0.024, 0, rgb('#eceff3'));

  // Crooked pointed hat: brim, gold band, two-segment cone bending back
  cyl(b, [0, 0.096, 0], [0, 0.099, 0], 0.025, 0.025, 8, REALM_DK, { t: 1 });
  cyl(b, [0, 0.099, 0], [0, 0.104, 0], 0.0148, 0.0142, 6, GOLD, { cap0: null, cap1: null });
  cyl(b, [0, 0.099, 0], [0, 0.124, -0.004], 0.014, 0.008, 6, REALM_DK, { t: 1, cap0: null, cap1: null });
  cyl(b, [0, 0.124, -0.004], [0, 0.139, -0.016], 0.008, 0, 6, REALM_DK, { t: 1, cap0: null });

  // Staff: dark wood, gold claw prongs, violet arcane crystal (glows day and night)
  beam(b, [0.027, 0.004, 0.010], [0.027, 0.128, 0.012], 0.004, 0.004, WOOD_DK, { limb: armR });
  beam(b, [0.027, 0.124, 0.012], [0.021, 0.137, 0.012], 0.0025, 0.0025, GOLD, { limb: armR });
  beam(b, [0.027, 0.124, 0.012], [0.033, 0.137, 0.012], 0.0025, 0.0025, GOLD, { limb: armR });
  octa(b, [0.027, 0.137, 0.012], 0.0065, 0.010, ARCANE_VIOLET, { e: ARCANE, limb: armR });
}

// ---------------------------------------------------------------------------
// Mounted knights: cavalry (lancer) and paladin (white barded horse, holy standard)
// ---------------------------------------------------------------------------
interface KnightOpts {
  coat: RGB;
  mane: RGB;
  hoof: RGB;
  /** Paladin kit: steel chamfron, winged gold-crowned helm, glowing shield cross, holy banner. */
  paladin: boolean;
}

/**
 * Horse (legs, barrel, chest, neck, head, ears, mane, tail) offset by (ox, oz). Legs trot in
 * diagonal pairs, the head nods and the tail flicks. Returns the head-nod limb so tack (a
 * chamfron, a plume) can move with the head. Shared by the knights and the chariot team.
 */
function addHorse(
  b: MilitaryGeoBuilder,
  ox: number,
  oz: number,
  coat: RGB,
  mane: RGB,
  hoof: RGB,
  ears = true
): Limb {
  const P = (x: number, y: number, z: number): V3 => [x + ox, y, z + oz];
  const LEG_Y = 0.044;
  // Diagonal pairs (FL+BR, FR+BL) share a phase: a trot.
  const legs: Array<[number, number, number, number]> = [
    [-0.012, 0.034, 0.034, 0.7],
    [0.012, 0.034, 0.034, -0.7],
    [-0.012, -0.036, -0.038, -0.7],
    [0.012, -0.036, -0.038, 0.7],
  ];
  for (const [x, zTop, zBot, amp] of legs) {
    const limb: Limb = [amp, LEG_Y, zTop + oz];
    beam(b, P(x, LEG_Y, zTop), P(x, 0.006, zBot), 0.009, 0.010, coat, { w1: 0.007, h1: 0.008, limb });
    // Hoof centred under the pivot (see addTrooper note on swing clearance)
    b.box(x + ox, 0, zTop + 0.001 + oz, 0.009, 0.007, 0.011, hoof, { limb });
  }

  // Barrel, chest, rump
  beam(b, P(0, 0.056, -0.047), P(0, 0.057, 0.040), 0.030, 0.030, coat, { w1: 0.032, h1: 0.032 });
  beam(b, P(0, 0.055, 0.030), P(0, 0.060, 0.049), 0.028, 0.030, coat, { w1: 0.020, h1: 0.022 });

  // Neck + head + ears + mane nod together; tail flicks
  const nod: Limb = [0.12, 0.062, 0.040 + oz];
  beam(b, P(0, 0.062, 0.040), P(0, 0.094, 0.060), 0.016, 0.020, coat, { w1: 0.013, h1: 0.015, limb: nod });
  beam(b, P(0, 0.099, 0.055), P(0, 0.084, 0.084), 0.013, 0.017, coat, { w1: 0.010, h1: 0.010, limb: nod });
  if (ears) {
    beam(b, P(-0.004, 0.100, 0.057), P(-0.005, 0.111, 0.054), 0.003, 0.004, coat, { w1: 0.001, h1: 0.002, limb: nod });
    beam(b, P(0.004, 0.100, 0.057), P(0.005, 0.111, 0.054), 0.003, 0.004, coat, { w1: 0.001, h1: 0.002, limb: nod });
  }
  beam(b, P(0, 0.071, 0.037), P(0, 0.104, 0.054), 0.005, 0.008, mane, { limb: nod });
  beam(b, P(0, 0.066, -0.047), P(0, 0.034, -0.062), 0.007, 0.009, mane, {
    w1: 0.004,
    h1: 0.005,
    limb: [0.35, 0.066, -0.047 + oz],
  });
  return nod;
}

function buildMountedKnight(b: MilitaryGeoBuilder, o: KnightOpts): void {
  const nod = addHorse(b, 0, 0, o.coat, o.mane, o.hoof);
  if (o.paladin) {
    // Steel chamfron over the face with a gold crest
    beam(b, [0, 0.1005, 0.0575], [0, 0.0875, 0.0835], 0.0145, 0.0185, STEEL_LT, { w1: 0.0115, h1: 0.0115, limb: nod });
    beam(b, [0, 0.106, 0.060], [0, 0.112, 0.056], 0.003, 0.004, GOLD, { w1: 0.001, h1: 0.002, limb: nod });
  }

  // Realm caparison draped over the barrel + hem, saddle
  b.taperedBox(0, 0.040, -0.004, 0.041, 0.062, 0.035, 0.056, 0.031, 0, REALM, { t: 1 });
  if (o.paladin) b.box(0, 0.038, -0.004, 0.042, 0.004, 0.063, GOLD);
  else b.box(0, 0.038, -0.004, 0.042, 0.004, 0.063, REALM_DK, { t: 1 });
  b.box(0, 0.071, -0.006, 0.022, 0.006, 0.026, LEATHER_DK);

  // Rider: legs astride, realm surcoat, arms, great helm with visor slit
  const plate = o.paladin ? STEEL_LT : STEEL;
  beam(b, [-0.010, 0.080, -0.004], [-0.022, 0.054, 0.006], 0.008, 0.009, o.paladin ? STEEL : TROUSER);
  beam(b, [0.010, 0.080, -0.004], [0.022, 0.054, 0.006], 0.008, 0.009, o.paladin ? STEEL : TROUSER);
  b.box(-0.022, 0.044, 0.006, 0.009, 0.012, 0.013, o.paladin ? STEEL_LT : BOOT);
  b.box(0.022, 0.044, 0.006, 0.009, 0.012, 0.013, o.paladin ? STEEL_LT : BOOT);
  b.taperedBox(0, 0.076, -0.004, 0.028, 0.019, 0.036, 0.021, 0.032, 0, REALM, { t: 1 });
  b.box(0, 0.080, -0.004, 0.030, 0.005, 0.021, o.paladin ? GOLD : LEATHER_DK);
  b.taperedBox(-0.0215, 0.100, -0.004, 0.015, 0.017, 0.010, 0.013, 0.009, 0, o.paladin ? GOLD : STEEL_LT);
  b.taperedBox(0.0215, 0.100, -0.004, 0.015, 0.017, 0.010, 0.013, 0.009, 0, o.paladin ? GOLD : STEEL_LT);
  b.box(-0.021, 0.084, -0.002, 0.009, 0.022, 0.010, plate);
  b.box(0, 0.108, -0.004, 0.011, 0.004, 0.011, STEEL_DK);
  b.box(0, 0.111, -0.004, 0.022, 0.021, 0.022, STEEL_LT, { top: STEEL });
  b.box(0, 0.121, 0.0072, 0.016, 0.003, 0.0012, rgb('#1f2430'));

  // Kite shield (point down) on the left
  beam(b, [-0.027, 0.101, 0.003], [-0.027, 0.066, 0.003], 0.004, 0.024, REALM, { t: 1, w1: 0.004, h1: 0.003 });

  if (!o.paladin) {
    // Lancer: realm plume, gold shield stud, couched lance with a realm pennant
    beam(b, [0.021, 0.104, -0.004], [0.023, 0.088, 0.012], 0.009, 0.009, plate);
    beam(b, [0, 0.131, -0.004], [0, 0.141, -0.018], 0.006, 0.008, REALM, { t: 1, w1: 0.003, h1: 0.004 });
    b.box(-0.0295, 0.088, 0.003, 0.0012, 0.006, 0.006, GOLD);
    beam(b, [0.024, 0.076, -0.040], [0.024, 0.122, 0.108], 0.0042, 0.0042, WOOD);
    cyl(b, [0.024, 0.122, 0.108], [0.024, 0.129, 0.128], 0.0045, 0, 4, STEEL_LT, { cap0: STEEL });
    pennant(b, 0.024, 0.124, 0.098, 0.013, 0.024, 0, -1, REALM, { t: 1 });
    return;
  }

  // Paladin: gold crown band + swept gold wings on the helm
  b.box(0, 0.128, -0.004, 0.0232, 0.004, 0.0232, GOLD);
  for (const s of [-1, 1]) {
    dtri(b, [s * 0.011, 0.122, -0.002], [s * 0.011, 0.130, -0.012], [s * 0.024, 0.142, -0.020], GOLD, GOLD);
  }
  // Glowing holy cross on the shield face (arcane band: reads by day too)
  const holy = rgb('#fff1b0');
  b.box(-0.0298, 0.074, 0.003, 0.0012, 0.020, 0.004, holy, { e: ARCANE });
  b.box(-0.0298, 0.088, 0.003, 0.0012, 0.004, 0.014, holy, { e: ARCANE });
  // Right arm raises a holy standard: tall pole, crossbar, hanging realm banner, gold finial
  beam(b, [0.021, 0.104, -0.004], [0.024, 0.090, 0.010], 0.009, 0.009, plate);
  beam(b, [0.025, 0.060, 0.012], [0.025, 0.205, 0.012], 0.0035, 0.0035, GOLD);
  beam(b, [0.025, 0.196, 0.012], [0.025, 0.196, -0.024], 0.0025, 0.0025, GOLD);
  b.box(0.025, 0.158, -0.006, 0.0022, 0.037, 0.034, REALM, { t: 1 });
  b.box(0.025, 0.154, -0.006, 0.0026, 0.005, 0.0345, GOLD);
  octa(b, [0.025, 0.209, 0.012], 0.005, 0.007, holy, { e: ARCANE });
}

function buildCavalry(b: MilitaryGeoBuilder): void {
  buildMountedKnight(b, { coat: rgb('#7c4a2d'), mane: rgb('#2b1d14'), hoof: rgb('#2a2522'), paladin: false });
}

function buildPaladin(b: MilitaryGeoBuilder): void {
  buildMountedKnight(b, { coat: rgb('#ece8de'), mane: rgb('#bdb6a8'), hoof: rgb('#6b6259'), paladin: true });
}

// ---------------------------------------------------------------------------
// Siege: wheeled trebuchet, raised throwing arm, swinging counterweight, realm banner
// ---------------------------------------------------------------------------
function buildSiege(b: MilitaryGeoBuilder): void {
  const iron = rgb('#3b4350');
  const stone = rgb('#9a958c');

  // Four spoked-look wheels (minY === 0) + chassis rails and cross beams
  for (const x of [-0.047, 0.047]) {
    for (const z of [-0.052, 0.052]) b.wheelX(x, 0.017, z, 0.017, 0.008, WOOD_DK, 8);
    b.box(x * 0.81, 0.020, 0, 0.010, 0.012, 0.142, WOOD);
  }
  b.box(0, 0.022, 0.052, 0.088, 0.008, 0.010, WOOD_DK);
  b.box(0, 0.022, -0.052, 0.088, 0.008, 0.010, WOOD_DK);
  b.box(0, 0.026, -0.010, 0.070, 0.004, 0.060, rgb('#a47148'));

  // A-frame uprights meeting at the pivot axle
  for (const x of [-0.030, 0.030]) {
    beam(b, [x, 0.030, 0.042], [x, 0.124, 0.002], 0.007, 0.007, WOOD);
    beam(b, [x, 0.030, -0.042], [x, 0.124, -0.002], 0.007, 0.007, WOOD);
  }
  beam(b, [-0.037, 0.122, 0], [0.037, 0.122, 0], 0.006, 0.006, iron);

  // Throwing arm (long end up and back) + sling and pouch
  const pivot: V3 = [0, 0.122, 0];
  const dir = norm([0, 0.643, -0.766]);
  const longEnd = add(pivot, mul(dir, 0.122));
  const shortEnd = sub(pivot, mul(dir, 0.040));
  beam(b, shortEnd, longEnd, 0.008, 0.009, WOOD_DK, { w1: 0.004, h1: 0.005 });
  const slingEnd: V3 = [0, longEnd[1] - 0.048, longEnd[2] - 0.006];
  beam(b, longEnd, slingEnd, 0.002, 0.002, CREAM);
  b.box(0, slingEnd[1] - 0.008, slingEnd[2], 0.008, 0.008, 0.008, LEATHER);

  // Counterweight crate hanging from the short end (pendulum sway while rolling)
  const hinge = shortEnd;
  const cw: Limb = [0.28, hinge[1], hinge[2]];
  beam(b, hinge, [0, 0.080, hinge[2]], 0.004, 0.004, iron, { limb: cw });
  b.box(0, 0.050, hinge[2], 0.034, 0.030, 0.030, WOOD_DK, { limb: cw });
  b.box(0, 0.061, hinge[2], 0.036, 0.005, 0.032, iron, { limb: cw });
  b.box(0, 0.052, hinge[2] + 0.0165, 0.026, 0.024, 0.002, REALM, { t: 1, limb: cw });
  b.box(0, 0.052, hinge[2] - 0.0165, 0.026, 0.024, 0.002, REALM, { t: 1, limb: cw });

  // Ammunition stones on the deck
  octa(b, [0.020, 0.037, -0.034], 0.009, 0.008, stone);
  octa(b, [0.006, 0.036, -0.044], 0.008, 0.007, shade(stone, 0.9));

  // Realm banner on a pole at the rear-left corner
  beam(b, [-0.040, 0.026, -0.066], [-0.040, 0.158, -0.066], 0.003, 0.003, WOOD_DK);
  octa(b, [-0.040, 0.160, -0.066], 0.003, 0.004, GOLD);
  pennant(b, -0.040, 0.154, -0.066, 0.030, 0.036, 0, -1, REALM, { t: 1 });
}

// ---------------------------------------------------------------------------
// Warship: oared war galley, two square realm sails, shields on the gunwale, ram, pennant
// ---------------------------------------------------------------------------
function buildWarship(b: MilitaryGeoBuilder): void {
  const L = 0.76, W = 0.24, DECK = 0.050;
  const hull = rgb('#4b3525');
  const deck = rgb('#b89b72');
  const castle = rgb('#6e4e35');
  b.shipHull(L, W, -0.012, DECK, 0.9, 0.78, hull, deck);

  const halfTop = hullHalfTop(L, W, 0.78);

  // Stern castle with lit gallery windows + lantern; forecastle; bronze ram; bowsprit
  b.box(0, DECK, -0.272, 0.19, 0.040, 0.15, castle, { top: deck });
  b.box(0, DECK + 0.014, -0.3475, 0.09, 0.012, 0.004, rgb('#ffd078'), { e: 0.9 });
  b.box(0, DECK + 0.040, -0.338, 0.012, 0.016, 0.012, rgb('#ffcf6b'), { e: LANTERN });
  b.box(0, DECK, 0.18, 0.12, 0.024, 0.09, castle, { top: deck });
  beam(b, [0, 0.002, 0.33], [0, 0.008, 0.425], 0.018, 0.014, rgb('#b07a2a'), { w1: 0.003, h1: 0.004 });
  beam(b, [0, DECK + 0.012, 0.29], [0, 0.108, 0.46], 0.007, 0.007, WOOD_DK, { w1: 0.004, h1: 0.004 });

  // Masts + yards
  const mainZ = 0.03, mizZ = -0.205;
  cyl(b, [0, DECK, mainZ], [0, 0.37, mainZ], 0.0075, 0.005, 6, WOOD_DK, { cap0: null });
  cyl(b, [0, DECK + 0.040, mizZ], [0, 0.29, mizZ], 0.006, 0.004, 6, WOOD_DK, { cap0: null });
  const yard = (y: number, z: number, half: number): void =>
    beam(b, [-half, y, z + 0.008], [half, y, z + 0.008], 0.005, 0.005, WOOD_DK);
  yard(0.335, mainZ, 0.125);
  yard(0.150, mainZ, 0.115);
  yard(0.272, mizZ, 0.092);
  yard(0.160, mizZ, 0.085);

  // Square sails in three bands (realm / cream / realm), middle band bellied forward.
  // Each sail billows about its top yard while under way.
  const sail = (z: number, yTop: number, yBot: number, half: number): void => {
    const limb: Limb = [0.12, yTop, z + 0.012];
    const hgt = (yTop - yBot) / 3;
    b.box(0, yTop - hgt, z + 0.012, half * 2, hgt, 0.004, REALM, { t: 1, limb });
    b.box(0, yTop - hgt * 2, z + 0.018, half * 2 * 0.98, hgt, 0.004, CREAM, { limb });
    b.box(0, yBot, z + 0.013, half * 2 * 0.94, hgt, 0.004, REALM, { t: 1, limb });
  };
  sail(mainZ, 0.332, 0.153, 0.112);
  sail(mizZ, 0.269, 0.163, 0.082);

  // Long swallow-tailed realm pennant streaming aft from the main masthead (flaps)
  pennant(b, 0, 0.372, mainZ, 0.020, 0.13, 0, -1, REALM, { t: 1, limb: [0.3, 0.362, mainZ] });
  // Stern ensign on a raked staff
  beam(b, [0, DECK + 0.040, -0.345], [0, 0.175, -0.372], 0.004, 0.004, WOOD_DK);
  b.box(0, 0.140, -0.392, 0.003, 0.030, 0.040, REALM, { t: 1 });

  // Rowing oars (synchronised stroke) and realm shields alternating along the gunwale
  const oarZ = [-0.165, -0.095, -0.025, 0.045, 0.115];
  for (const side of [-1, 1]) {
    for (const z of oarZ) {
      const hw = halfTop(z);
      const limb: Limb = [0.35, 0.040, z];
      beam(b, [side * (hw - 0.012), 0.040, z], [side * (hw + 0.095), -0.006, z - 0.012], 0.004, 0.004, WOOD, {
        w1: 0.011,
        h1: 0.002,
        limb,
      });
    }
    const shieldZ = [-0.13, -0.06, 0.01, 0.08];
    shieldZ.forEach((z, i) => {
      const hw = halfTop(z);
      disc(b, [side * (hw + 0.003), 0.036, z], [side, 0.15, 0], 0.0145, 6, i % 2 ? REALM_DK : REALM, { t: 1 });
    });
  }
}

// ---------------------------------------------------------------------------
// Monsters. Each one is a body builder that takes a palette, so one shape serves every
// era: Age III is the base look (the palette constants below reproduce it exactly),
// Ages I–II a primal skin, Age IV a machine-age skin and Age V an astral one, each plus
// a few era add-ons. Monsters are never realm-tinted (neutral threats).
// ---------------------------------------------------------------------------
interface DragonPalette {
  scale: RGB;
  scaleDk: RGB;
  belly: RGB;
  wingTop: RGB;
  wingUnder: RGB;
  claw: RGB;
  horn: RGB;
  maw: RGB;
  mawE: number;
  eye: RGB;
  eyeE: number;
}

const RED_DRAGON: DragonPalette = {
  scale: rgb('#b91c1c'),
  scaleDk: rgb('#7f1d1d'),
  belly: rgb('#f59e0b'),
  wingTop: rgb('#7f1d1d'),
  wingUnder: rgb('#c2410c'),
  claw: rgb('#2a1a14'),
  horn: BONE,
  maw: MAGMA,
  mawE: ARCANE,
  eye: ARCANE_AMBER,
  eyeE: ARCANE,
};

/** Dragon body: S-necked, horned, spined, bat-winged. Returns the wing limb for add-ons. */
function addDragon(b: MilitaryGeoBuilder, p: DragonPalette): Limb {
  const { scale, scaleDk, belly, wingTop, wingUnder, claw } = p;

  // Body (chest broader), belly plates
  beam(b, [0, 0.076, -0.090], [0, 0.086, 0.070], 0.060, 0.056, scale, { w1: 0.068, h1: 0.060 });
  beam(b, [0, 0.059, -0.080], [0, 0.066, 0.064], 0.048, 0.030, belly, { w1: 0.052, h1: 0.032 });

  // S-curved neck, horned head, jaw, glowing maw, glowing eyes
  beam(b, [0, 0.094, 0.062], [0, 0.130, 0.120], 0.036, 0.036, scale, { w1: 0.028, h1: 0.030 });
  beam(b, [0, 0.130, 0.116], [0, 0.150, 0.165], 0.028, 0.030, scale, { w1: 0.024, h1: 0.026 });
  beam(b, [0, 0.153, 0.158], [0, 0.146, 0.218], 0.040, 0.032, scale, { w1: 0.024, h1: 0.018 });
  beam(b, [0, 0.134, 0.164], [0, 0.128, 0.210], 0.028, 0.010, scaleDk, { w1: 0.018, h1: 0.006 });
  b.box(0, 0.136, 0.180, 0.014, 0.006, 0.026, p.maw, { e: p.mawE });
  for (const s of [-1, 1]) {
    beam(b, [s * 0.012, 0.164, 0.170], [s * 0.022, 0.192, 0.128], 0.007, 0.007, p.horn, { w1: 0.002, h1: 0.002 });
    b.box(s * 0.0185, 0.153, 0.186, 0.006, 0.006, 0.010, p.eye, { e: p.eyeE });
  }

  // Dorsal spines along neck, back and tail
  const spine: Array<[number, number, number]> = [
    [0.132, 0.120, 0.012],
    [0.110, 0.092, 0.014],
    [0.118, 0.050, 0.022],
    [0.118, 0.010, 0.024],
    [0.116, -0.030, 0.022],
    [0.112, -0.070, 0.018],
    [0.094, -0.120, 0.014],
    [0.082, -0.180, 0.011],
  ];
  for (const [y, z, h] of spine) {
    dtri(b, [0, y - 0.004, z - 0.013], [0, y - 0.004, z + 0.011], [0, y + h, z - 0.016], scaleDk, scaleDk);
  }

  // Tapering tail ending in a spade
  beam(b, [0, 0.076, -0.088], [0, 0.072, -0.170], 0.040, 0.040, scale, { w1: 0.028, h1: 0.028 });
  beam(b, [0, 0.072, -0.168], [0, 0.064, -0.240], 0.028, 0.028, scale, { w1: 0.016, h1: 0.016 });
  beam(b, [0, 0.064, -0.238], [0, 0.058, -0.300], 0.016, 0.016, scale, { w1: 0.006, h1: 0.006 });
  const sp: V3[] = [[-0.022, 0.058, -0.312], [0, 0.058, -0.290], [0.022, 0.058, -0.312], [0, 0.058, -0.345]];
  dtri(b, sp[0], sp[1], sp[3], scaleDk, scaleDk);
  dtri(b, sp[1], sp[2], sp[3], scaleDk, scaleDk);

  // Legs tucked for flight (hind claws define minY === 0)
  for (const s of [-1, 1]) {
    beam(b, [s * 0.030, 0.072, -0.050], [s * 0.034, 0.034, -0.036], 0.022, 0.024, scale, { w1: 0.016, h1: 0.016 });
    beam(b, [s * 0.034, 0.036, -0.036], [s * 0.034, 0.008, -0.056], 0.014, 0.014, scale, { w1: 0.010, h1: 0.010 });
    b.box(s * 0.034, 0, -0.060, 0.016, 0.007, 0.018, claw);
    beam(b, [s * 0.026, 0.070, 0.045], [s * 0.028, 0.038, 0.062], 0.014, 0.014, scale, { w1: 0.010, h1: 0.010 });
    b.box(s * 0.028, 0.030, 0.064, 0.012, 0.008, 0.014, claw);
  }

  // Bat wings: arm + three finger bones, scalloped two-tone membrane. Wing roll flaps.
  const wing: Limb = [0.85, -0.105, 0];
  for (const s of [-1, 1]) {
    const R: V3 = [s * 0.030, 0.105, 0.035];
    const E: V3 = [s * 0.130, 0.150, 0.000];
    const Wr: V3 = [s * 0.225, 0.172, -0.020];
    const F1: V3 = [s * 0.310, 0.152, -0.080];
    const F2: V3 = [s * 0.245, 0.124, -0.145];
    const F3: V3 = [s * 0.150, 0.102, -0.165];
    const B: V3 = [s * 0.034, 0.098, -0.070];
    const scallop = (p0: V3, q: V3): V3 => lerp3(lerp3(p0, q, 0.5), Wr, 0.22);
    const N1 = scallop(F1, F2), N2 = scallop(F2, F3);
    const N3 = lerp3(lerp3(F3, B, 0.5), E, 0.2);
    const membrane: Array<[V3, V3, V3]> = [
      [Wr, F1, N1],
      [Wr, N1, F2],
      [Wr, F2, N2],
      [Wr, N2, F3],
      [E, Wr, F3],
      [R, E, F3],
      [R, F3, N3],
      [R, N3, B],
    ];
    for (const [p0, p1, p2] of membrane) dtri(b, p0, p1, p2, wingTop, wingUnder, { limb: wing });
    beam(b, R, E, 0.011, 0.011, scale, { w1: 0.009, h1: 0.009, limb: wing });
    beam(b, E, Wr, 0.009, 0.009, scale, { w1: 0.007, h1: 0.007, limb: wing });
    for (const F of [F1, F2, F3]) beam(b, Wr, F, 0.005, 0.005, scaleDk, { w1: 0.002, h1: 0.002, limb: wing });
    octa(b, Wr, 0.006, 0.006, p.horn, { limb: wing });
  }
  return wing;
}

/** Age III: the red fire drake. */
function buildDragon(b: MilitaryGeoBuilder): void {
  addDragon(b, RED_DRAGON);
}

/** Ages I–II: a moss-green primal wyrm with a feathered neck ruff and feather-tipped wings. */
function buildWyrm(b: MilitaryGeoBuilder): void {
  const plume = rgb('#d97706');
  const wing = addDragon(b, {
    scale: rgb('#3f6212'),
    scaleDk: rgb('#365314'),
    belly: rgb('#bfb38a'),
    wingTop: rgb('#57534e'),
    wingUnder: rgb('#a8a29e'),
    claw: rgb('#2a1a14'),
    horn: BONE,
    maw: rgb('#fbbf24'),
    mawE: ARCANE,
    eye: rgb('#fde047'),
    eyeE: ARCANE,
  });
  // Feathered ruff fanning out behind the head
  for (const s of [-1, 0, 1]) {
    dtri(b, [s * 0.008, 0.146, 0.150], [s * 0.004, 0.130, 0.132], [s * 0.030, 0.176, 0.112], plume, rgb('#92400e'));
  }
  // Feather tufts at the wing tips (flap with the wings)
  for (const s of [-1, 1]) {
    dtri(b, [s * 0.300, 0.152, -0.076], [s * 0.320, 0.150, -0.090], [s * 0.350, 0.160, -0.070], plume, plume, { limb: wing });
    dtri(b, [s * 0.240, 0.124, -0.142], [s * 0.256, 0.122, -0.156], [s * 0.268, 0.130, -0.176], plume, plume, { limb: wing });
  }
}

/** Age IV ("Dread Sky-Drake"): armour-plated gunmetal drake, cyan reactor core, tail thrusters, beacon. */
function buildSkyDrake(b: MilitaryGeoBuilder): void {
  addDragon(b, {
    scale: GUNMETAL,
    scaleDk: SLATE_DK,
    belly: SLATE,
    wingTop: rgb('#334155'),
    wingUnder: rgb('#7dd3fc'),
    claw: VISOR,
    horn: SLATE,
    maw: CYAN,
    mawE: LANTERN,
    eye: CYAN,
    eyeE: LANTERN,
  });
  // Armoured head plate and a reactor core glowing through the chest
  b.box(0, 0.164, 0.170, 0.030, 0.006, 0.036, SLATE);
  octa(b, [0, 0.088, 0.072], 0.014, 0.014, CYAN, { e: LANTERN }, 0.006);
  // Twin jet thrusters at the base of the tail, cyan exhausts; red beacon on the tail tip
  for (const s of [-1, 1]) {
    cyl(b, [s * 0.026, 0.084, -0.060], [s * 0.030, 0.080, -0.118], 0.011, 0.009, 6, SLATE_DK, { cap1: CYAN });
  }
  octa(b, [0, 0.062, -0.346], 0.004, 0.004, rgb('#ef4444'), { e: STROBE });
}

/** Age V: a star wyrm. Indigo scales, violet crystal wings, gold horns, star spots and a halo crown. */
function buildStarWyrm(b: MilitaryGeoBuilder): void {
  const star = rgb('#e0e7ff');
  const wing = addDragon(b, {
    scale: rgb('#312e81'),
    scaleDk: rgb('#1e1b4b'),
    belly: rgb('#c4b5fd'),
    wingTop: ASTRAL,
    wingUnder: rgb('#ddd6fe'),
    claw: GOLD,
    horn: GOLD,
    maw: ASTRAL,
    mawE: ARCANE,
    eye: HALO_GOLD,
    eyeE: ARCANE,
  });
  halo(b, [0, 0.200, 0.160], 0.022, 0.016, 10, HALO_GOLD, { e: ARCANE });
  for (const [x, y, z] of [[0.020, 0.118, 0.040], [-0.024, 0.112, -0.010], [0.018, 0.106, -0.060]] as V3[]) {
    octa(b, [x, y, z], 0.004, 0.004, star, { e: ARCANE });
  }
  for (const s of [-1, 1]) {
    for (const [x, y, z] of [[0.190, 0.160, -0.060], [0.260, 0.150, -0.100], [0.170, 0.130, -0.120]] as V3[]) {
      octa(b, [s * x, y, z], 0.004, 0.004, star, { e: ARCANE, limb: wing });
    }
  }
}

interface BehemothPalette {
  stone: RGB;
  stoneDk: RGB;
  moss: RGB;
  mossTop: RGB;
  tusk: RGB;
  core: RGB;
  coreE: number;
  eye: RGB;
  eyeE: number;
  /** Back shards (null = none; a variant adds its own back feature). */
  crystal: RGB | null;
  crystalE: number;
}

const STONE_BEHEMOTH: BehemothPalette = {
  stone: rgb('#78716c'),
  stoneDk: rgb('#57534e'),
  moss: rgb('#4d7c3a'),
  mossTop: rgb('#6a9a52'),
  tusk: BONE,
  core: MAGMA,
  coreE: ARCANE,
  eye: ARCANE_AMBER,
  eyeE: ARCANE,
  crystal: rgb('#5eead4'),
  crystalE: 1.7,
};

/** Behemoth body: hunched golem, boulder shoulders, glowing chest core, tusks, knuckle-dragging arms. */
function addBehemoth(b: MilitaryGeoBuilder, p: BehemothPalette): void {
  const { stone, stoneDk } = p;
  const lLeg: Limb = [0.6, 0.085, 0.006];
  const rLeg: Limb = [-0.6, 0.085, 0.006];
  const lArm: Limb = [-0.55, 0.185, 0.020];
  const rArm: Limb = [0.55, 0.185, 0.020];

  // Stubby legs + heavy feet (minY === 0)
  for (const [x, limb] of [[-0.045, lLeg], [0.045, rLeg]] as Array<[number, Limb]>) {
    // Chamfered sole: short bottom face keeps the stride clear of the ground
    b.taperedBox(x, 0, 0.006, 0.050, 0.020, 0.056, 0.036, 0.020, 0, stoneDk, { limb });
    b.taperedBox(x, 0.016, 0.006, 0.044, 0.034, 0.054, 0.046, 0.075, 0, stoneDk, { limb });
  }

  // Hunched torso (top shifted forward) + glowing core and cracks on the chest
  b.taperedBox(0, 0.085, -0.005, 0.110, 0.075, 0.180, 0.110, 0.115, 0.020, stone);
  beam(b, [0, 0.112, 0.0445], [0, 0.176, 0.0655], 0.052, 0.006, p.core, { e: p.coreE, w1: 0.036 });
  beam(b, [0.020, 0.150, 0.0585], [0.058, 0.190, 0.0715], 0.006, 0.005, p.core, { e: p.coreE, w1: 0.002 });
  beam(b, [-0.018, 0.128, 0.0515], [-0.052, 0.104, 0.0445], 0.006, 0.005, p.core, { e: p.coreE, w1: 0.002 });

  // Boulder shoulders with a cap (moss, plate or gold depending on the era)
  for (const s of [-1, 1]) {
    octa(b, [s * 0.086, 0.195, 0.018], 0.046, 0.036, stoneDk, {}, 0.042);
    b.box(s * 0.086, 0.212, 0.018, 0.044, 0.012, 0.040, p.moss, { top: p.mossTop });
  }

  // Small sunken head: brow ridge, glowing eyes, underbite jaw + tusks
  b.box(0, 0.174, 0.058, 0.056, 0.044, 0.050, stone);
  b.box(0, 0.205, 0.082, 0.062, 0.012, 0.012, stoneDk);
  b.box(-0.014, 0.193, 0.083, 0.012, 0.008, 0.004, p.eye, { e: p.eyeE });
  b.box(0.014, 0.193, 0.083, 0.012, 0.008, 0.004, p.eye, { e: p.eyeE });
  b.box(0, 0.168, 0.080, 0.048, 0.014, 0.012, stoneDk);
  for (const s of [-1, 1]) {
    beam(b, [s * 0.017, 0.178, 0.084], [s * 0.021, 0.199, 0.093], 0.006, 0.006, p.tusk, { w1: 0.002, h1: 0.002 });
  }

  // Long knuckle-dragging arms with huge fists (counter-swing the legs)
  for (const [s, limb] of [[-1, lArm], [1, rArm]] as Array<[number, Limb]>) {
    beam(b, [s * 0.100, 0.192, 0.020], [s * 0.112, 0.100, 0.034], 0.044, 0.044, stoneDk, { w1: 0.036, h1: 0.036, limb });
    beam(b, [s * 0.112, 0.104, 0.034], [s * 0.116, 0.052, 0.044], 0.038, 0.038, stoneDk, { w1: 0.034, h1: 0.034, limb });
    b.box(s * 0.116, 0.010, 0.045, 0.056, 0.046, 0.054, stone, { top: stoneDk, limb });
  }

  // Crystal shards growing from the back
  if (!p.crystal) return;
  const shards: Array<[V3, V3, number]> = [
    [[-0.032, 0.180, -0.038], [-0.050, 0.252, -0.076], 0.014],
    [[0.008, 0.192, -0.044], [0.014, 0.270, -0.084], 0.016],
    [[0.042, 0.176, -0.034], [0.062, 0.236, -0.066], 0.012],
  ];
  for (const [a, c, r] of shards) cyl(b, a, c, r, 0, 4, p.crystal, { e: p.crystalE, cap0: null });
}

/** Age III: the stone behemoth with a magma core. */
function buildBehemoth(b: MilitaryGeoBuilder): void {
  addBehemoth(b, STONE_BEHEMOTH);
}

/** Ages I–II: an earth titan of brown rock and moss, green life-glow, a tree growing from its back. */
function buildEarthTitan(b: MilitaryGeoBuilder): void {
  const leaf = rgb('#4d7c0f');
  addBehemoth(b, {
    stone: rgb('#7c6a55'),
    stoneDk: rgb('#5b4a3a'),
    moss: rgb('#4d7c3a'),
    mossTop: rgb('#84cc16'),
    tusk: BONE,
    core: rgb('#a3e635'),
    coreE: ARCANE,
    eye: rgb('#bef264'),
    eyeE: ARCANE,
    crystal: null,
    crystalE: 0,
  });
  // A gnarled tree growing out of its back: trunk, two boughs, three leaf clumps
  beam(b, [0, 0.180, -0.040], [-0.006, 0.262, -0.070], 0.016, 0.016, WOOD_DK, { w1: 0.010, h1: 0.010 });
  beam(b, [-0.004, 0.240, -0.062], [0.032, 0.272, -0.072], 0.007, 0.007, WOOD_DK, { w1: 0.004, h1: 0.004 });
  octa(b, [-0.008, 0.282, -0.074], 0.030, 0.022, leaf, {}, 0.026);
  octa(b, [0.036, 0.276, -0.074], 0.020, 0.016, rgb('#65a30d'), {}, 0.018);
  octa(b, [-0.034, 0.262, -0.060], 0.018, 0.014, rgb('#3f6212'), {}, 0.016);
}

/** Age IV ("Colossus Titan"): riveted iron colossus, cyan reactor core, back exhaust stacks, head beacon. */
function buildIronColossus(b: MilitaryGeoBuilder): void {
  addBehemoth(b, {
    stone: SLATE,
    stoneDk: GUNMETAL,
    moss: SLATE_DK,
    mossTop: SLATE,
    tusk: SLATE_DK,
    core: CYAN,
    coreE: LANTERN,
    eye: CYAN,
    eyeE: LANTERN,
    crystal: null,
    crystalE: 0,
  });
  // Two exhaust stacks on the back with glowing vents, rivet bands, red beacon on the brow
  for (const x of [-0.030, 0.030]) {
    cyl(b, [x, 0.176, -0.040], [x, 0.262, -0.058], 0.014, 0.012, 6, GUNMETAL, { cap1: CYAN });
    cyl(b, [x, 0.236, -0.0525], [x, 0.244, -0.0545], 0.0145, 0.0145, 6, SLATE_DK, { cap0: null, cap1: null });
  }
  octa(b, [0, 0.214, 0.082], 0.004, 0.004, rgb('#ef4444'), { e: STROBE });
}

/** Age V: a crystal titan of marble and violet crystal, gold shoulder caps, floating gold halo. */
function buildCrystalTitan(b: MilitaryGeoBuilder): void {
  addBehemoth(b, {
    stone: MARBLE,
    stoneDk: MARBLE_DK,
    moss: GOLD,
    mossTop: HALO_GOLD,
    tusk: GOLD,
    core: ASTRAL,
    coreE: ARCANE,
    eye: HALO_GOLD,
    eyeE: ARCANE,
    crystal: ASTRAL,
    crystalE: ARCANE,
  });
  halo(b, [0, 0.250, 0.060], 0.036, 0.027, 12, HALO_GOLD, { e: ARCANE });
}

interface KrakenPalette {
  mantle: RGB;
  tentacle: RGB;
  tip: RGB;
  tipE: number;
  wart: RGB;
  wartE: number;
  dark: RGB;
  eye: RGB;
  eyeE: number;
}

const PURPLE_KRAKEN: KrakenPalette = {
  mantle: rgb('#581c87'),
  tentacle: rgb('#7e22ce'),
  tip: rgb('#e9a6f5'),
  tipE: 0,
  wart: rgb('#c084fc'),
  wartE: 0,
  dark: rgb('#1f1235'),
  eye: KRAKEN_EYE,
  eyeE: ARCANE,
};

/** Kraken body: leaning dome mantle, warts, huge eyes with brows, beak, rising and arching tentacles. */
function addKraken(b: MilitaryGeoBuilder, p: KrakenPalette): void {
  const { mantle, tentacle, tip, dark } = p;

  cyl(b, [0, -0.010, -0.020], [0, 0.140, -0.060], 0.100, 0.075, 10, mantle, { cap0: null, cap1: null });
  cyl(b, [0, 0.140, -0.060], [0, 0.225, -0.105], 0.075, 0, 10, mantle, { cap0: null });
  octa(b, [0.050, 0.170, -0.090], 0.012, 0.010, p.wart, { e: p.wartE });
  octa(b, [-0.040, 0.120, -0.120], 0.014, 0.011, p.wart, { e: p.wartE });
  octa(b, [0.018, 0.205, -0.112], 0.010, 0.008, p.wart, { e: p.wartE });

  for (const s of [-1, 1]) {
    octa(b, [s * 0.045, 0.075, 0.036], 0.020, 0.017, p.eye, { e: p.eyeE }, 0.014);
    b.box(s * 0.045, 0.066, 0.049, 0.005, 0.018, 0.004, dark);
    beam(b, [s * 0.018, 0.104, 0.050], [s * 0.070, 0.094, 0.030], 0.012, 0.008, dark);
  }
  cyl(b, [0, 0.030, 0.064], [0, 0.008, 0.102], 0.018, 0, 4, dark, { cap0: null });

  // Eight tentacles: four rise and curl (animated), four arch back into the water
  for (let i = 0; i < 8; i++) {
    const ang = (i / 8) * Math.PI * 2 + Math.PI / 8;
    const cx = Math.cos(ang), cz = Math.sin(ang);
    const at = (r: number, y: number, curl = 0): V3 => [cx * r - cz * curl, y, cz * r + cx * curl];
    if (i % 2 === 0) {
      // Rising tentacle. Side ones (mostly ±X) wave with the mirrored roll; others pitch.
      const limb: Limb = Math.abs(cx) > 0.6 ? [0.55, -0.02, 0] : [0.5, -0.01, cz * 0.11];
      const pts = [at(0.11, -0.012), at(0.19, 0.070), at(0.215, 0.150, 0.02), at(0.185, 0.200, 0.05)];
      const w = [0.042, 0.032, 0.022, 0.012, 0.003];
      for (let k = 0; k < 3; k++) {
        beam(b, pts[k], pts[k + 1], w[k], w[k], k === 2 ? tip : tentacle, {
          w1: w[k + 1],
          h1: w[k + 1],
          limb,
          e: k === 2 ? p.tipE : 0,
        });
      }
    } else {
      // Arching tentacle loop breaking the surface
      const limb: Limb = [0.18, -0.01, cz * 0.2];
      const pts = [at(0.10, -0.014), at(0.21, 0.065), at(0.31, -0.016)];
      beam(b, pts[0], pts[1], 0.036, 0.036, tentacle, { w1: 0.026, h1: 0.026, limb });
      beam(b, pts[1], pts[2], 0.026, 0.026, tentacle, { w1: 0.012, h1: 0.012, limb });
    }
  }
}

/** Age III: the purple kraken. */
function buildKraken(b: MilitaryGeoBuilder): void {
  addKraken(b, PURPLE_KRAKEN);
}

/** Ages I–II: a barnacled deep-green leviathan with kelp draped over its mantle. */
function buildLeviathan(b: MilitaryGeoBuilder): void {
  const kelp = rgb('#4d7c0f');
  addKraken(b, {
    mantle: rgb('#14532d'),
    tentacle: rgb('#166534'),
    tip: rgb('#86efac'),
    tipE: 0,
    wart: rgb('#d6d3d1'),
    wartE: 0,
    dark: rgb('#052e16'),
    eye: rgb('#fbbf24'),
    eyeE: ARCANE,
  });
  // Kelp ribbons hanging off the dome
  for (const [x, z] of [[0.055, -0.080], [-0.060, -0.075], [0.000, -0.140]] as Array<[number, number]>) {
    dtri(b, [x, 0.190, z - 0.010], [x * 1.25, 0.120, z - 0.020], [x * 1.4, 0.050, z + 0.004], kelp, rgb('#365314'));
  }
}

/** Age IV: an abyssal kraken of the deep trenches, cyan bioluminescence, salvaged hull plate, beacon. */
function buildAbyssalKraken(b: MilitaryGeoBuilder): void {
  addKraken(b, {
    mantle: rgb('#0f172a'),
    tentacle: rgb('#1e293b'),
    tip: CYAN,
    tipE: LANTERN,
    wart: CYAN,
    wartE: LANTERN,
    dark: rgb('#020617'),
    eye: CYAN,
    eyeE: LANTERN,
  });
  // A wrecked ship's hull plate fused to the mantle, trailing a cable, its red beacon still blinking
  slab(b, [-0.052, 0.150, -0.098], norm([-0.6, 0.45, -0.66]), 0.030, 0.022, 0.004, SLATE, 0, SLATE_DK, GUNMETAL);
  beam(b, [-0.040, 0.128, -0.100], [-0.150, 0.000, -0.130], 0.003, 0.003, GUNMETAL);
  octa(b, [0, 0.229, -0.106], 0.005, 0.005, rgb('#ef4444'), { e: STROBE });
}

/** Age V: a void kraken. Indigo starfield skin, glowing violet tentacle tips, a ring of light over the dome. */
function buildVoidKraken(b: MilitaryGeoBuilder): void {
  addKraken(b, {
    mantle: rgb('#1e1b4b'),
    tentacle: rgb('#312e81'),
    tip: ASTRAL,
    tipE: ARCANE,
    wart: rgb('#e0e7ff'),
    wartE: ARCANE,
    dark: rgb('#0b0a24'),
    eye: HALO_GOLD,
    eyeE: ARCANE,
  });
  halo(b, [0, 0.262, -0.105], 0.040, 0.031, 12, ASTRAL, { e: ARCANE });
}

// ---------------------------------------------------------------------------
// Role variants (sapper, ranger, raider; the paladin lives with the knights)
// ---------------------------------------------------------------------------
/** Ragged double-sided cape hanging behind the shoulders with a zig-zag (tattered) hem. */
function jaggedCape(b: MilitaryGeoBuilder, color: RGB, t: number, yTop = 0.070): void {
  const n = 4;
  const up: V3[] = [];
  const lo: V3[] = [];
  for (let i = 0; i <= n; i++) {
    up.push([-0.020 + (0.040 * i) / n, yTop, -0.0135]);
    lo.push([-0.025 + (0.050 * i) / n, i % 2 ? 0.031 : 0.019, -0.0215]);
  }
  for (let i = 0; i < n; i++) {
    dtri(b, up[i], up[i + 1], lo[i + 1], color, color, { t });
    dtri(b, up[i], lo[i + 1], lo[i], color, color, { t });
  }
}

/** Sapper: realm tunic, leather apron, kettle helmet with a lamp, pickaxe, powder keg. */
function buildSapper(b: MilitaryGeoBuilder): void {
  const { armR } = addTrooper(b, { body: REALM, bodyT: 1, legs: TROUSER, ampL: 0.6, ampR: 0.15 });
  b.box(0, 0.020, 0.0105, 0.028, 0.050, 0.004, LEATHER_DK);
  b.box(0, 0.040, 0, 0.034, 0.006, 0.024, LEATHER);
  b.box(-0.013, 0.033, 0.010, 0.007, 0.008, 0.006, LEATHER);
  // Kettle helmet + night-lit miner's lamp
  cyl(b, [0, 0.094, 0], [0, 0.097, 0], 0.019, 0.019, 8, STEEL);
  b.taperedBox(0, 0.097, 0, 0.024, 0.024, 0.016, 0.016, 0.010, 0, STEEL);
  b.box(0, 0.098, 0.0128, 0.007, 0.007, 0.004, rgb('#ffd27a'), { e: LANTERN });
  // Pickaxe over the right shoulder
  const top: V3 = [0.020, 0.104, -0.018];
  beam(b, [0.023, 0.044, 0.016], top, 0.0035, 0.0035, WOOD, { limb: armR });
  const perp = norm([0, 0.49, 0.87]);
  beam(b, top, add(top, mul(perp, 0.017)), 0.004, 0.005, STEEL, { w1: 0.001, h1: 0.002, limb: armR });
  beam(b, top, sub(top, mul(perp, 0.014)), 0.004, 0.005, STEEL, { w1: 0.004, h1: 0.0015, limb: armR });
  // Powder keg on the back, iron hoops
  cyl(b, [0, 0.046, -0.021], [0, 0.074, -0.021], 0.0105, 0.0105, 8, WOOD, { cap1: WOOD_DK });
  cyl(b, [0, 0.053, -0.021], [0, 0.056, -0.021], 0.011, 0.011, 8, STEEL_DK, { cap0: null, cap1: null });
  cyl(b, [0, 0.064, -0.021], [0, 0.067, -0.021], 0.011, 0.011, 8, STEEL_DK, { cap0: null, cap1: null });
}

/** Ranger: hooded tattered realm cape, recurve bow, hip quiver, hawk on the right shoulder. */
function buildRanger(b: MilitaryGeoBuilder): void {
  const { armL } = addTrooper(b, { body: LEATHER, sleeve: rgb('#5d4a33'), legs: rgb('#4a4232'), ampL: 0.2, ampR: 0.6 });
  b.box(0, 0.040, 0, 0.033, 0.006, 0.023, LEATHER_DK);
  b.box(0, 0.068, -0.002, 0.043, 0.008, 0.026, REALM, { t: 1 });
  jaggedCape(b, REALM, 1);
  b.taperedBox(0, 0.082, -0.005, 0.029, 0.027, 0.008, 0.008, 0.032, -0.014, REALM_DK, { t: 1 });
  // Hip quiver
  beam(b, [0.017, 0.030, -0.009], [0.021, 0.058, -0.013], 0.008, 0.007, LEATHER_DK);
  beam(b, [0.021, 0.058, -0.013], [0.022, 0.065, -0.0135], 0.007, 0.006, CREAM, { w1: 0.005, h1: 0.004 });
  // Recurve bow (tips curl forward) in the left hand + string
  const x = -0.027;
  const bow: V3[] = [
    [x, 0.017, 0.012],
    [x, 0.022, 0.007],
    [x, 0.034, 0.015],
    [x, 0.050, 0.018],
    [x, 0.066, 0.015],
    [x, 0.078, 0.007],
    [x, 0.083, 0.012],
  ];
  for (let i = 0; i < bow.length - 1; i++) beam(b, bow[i], bow[i + 1], 0.0034, 0.0034, WOOD_DK, { limb: armL });
  beam(b, bow[1], bow[5], 0.0012, 0.0012, CREAM, { limb: armL });
  // Hawk perched on the right shoulder
  const hawk = rgb('#7a5534');
  octa(b, [0.022, 0.083, -0.002], 0.0055, 0.0065, hawk);
  b.box(0.022, 0.088, 0.002, 0.0055, 0.0055, 0.006, rgb('#efe4cf'));
  b.box(0.022, 0.0895, 0.0055, 0.002, 0.002, 0.003, GOLD);
  beam(b, [0.022, 0.086, 0.000], [0.022, 0.077, -0.012], 0.0085, 0.003, rgb('#4f3721'), { w1: 0.004 });
}

/** Raider: horned helm, braided beard, fur mantle + ragged cloak, bare arms, axe, painted shield. */
function buildRaider(b: MilitaryGeoBuilder): void {
  const fur = rgb('#8a7a66');
  const iron = rgb('#5b6370');
  const { armL, armR } = addTrooper(b, {
    body: rgb('#5b3a24'),
    sleeve: SKIN,
    legs: rgb('#4b3b2b'),
    ampL: 0.35,
    ampR: 0.4,
  });
  b.box(0, 0.040, 0, 0.034, 0.006, 0.023, LEATHER_DK);
  b.box(0, 0.067, -0.001, 0.045, 0.011, 0.028, fur, { top: rgb('#a8987f') });
  jaggedCape(b, rgb('#6b5a46'), 0, 0.068);
  // Iron cap with curved bone horns, braided red beard
  b.taperedBox(0, 0.093, 0.0005, 0.026, 0.025, 0.017, 0.017, 0.012, 0, iron);
  for (const s of [-1, 1]) {
    beam(b, [s * 0.011, 0.099, 0.001], [s * 0.022, 0.106, 0.003], 0.005, 0.005, BONE, { w1: 0.004, h1: 0.004 });
    beam(b, [s * 0.022, 0.106, 0.003], [s * 0.024, 0.120, 0.007], 0.004, 0.004, BONE, { w1: 0.0012, h1: 0.0012 });
  }
  b.taperedBox(0, 0.060, 0.0115, 0.005, 0.004, 0.019, 0.006, 0.026, 0, rgb('#9a5226'));
  // Round wooden shield painted in the warband colour
  const sc: V3 = [-0.032, 0.052, 0.008];
  const sn = norm([-0.82, 0, 0.57]);
  cyl(b, sub(sc, mul(sn, 0.0022)), add(sc, mul(sn, 0.0022)), 0.0185, 0.0185, 8, WOOD, {
    limb: armL,
    cap0: WOOD_DK,
    capT0: 0,
    cap1: REALM,
    capT1: 1,
  });
  octa(b, add(sc, mul(sn, 0.0032)), 0.004, 0.004, iron, { limb: armL });
  // Bearded axe in the right hand
  beam(b, [0.026, 0.030, 0.012], [0.026, 0.094, 0.016], 0.0032, 0.0032, WOOD, { limb: armR });
  beam(b, [0.026, 0.087, 0.017], [0.026, 0.081, 0.033], 0.002, 0.012, STEEL_LT, { w1: 0.002, h1: 0.022, limb: armR });
}

// ---------------------------------------------------------------------------
// Age I (Dawn Tribes) and Age II (Classical Antiquity) kits
// ---------------------------------------------------------------------------
/** Leg limbs of addTrooper (for gear that must stride with the legs, like greaves). */
const TROOPER_LEG_L: Limb = [1.0, HIP_Y, 0.002];
const TROOPER_LEG_R: Limb = [-1.0, HIP_Y, 0.002];

/** Age I spearman: bare chest with realm war paint, hide kilt, fur sash, feathers, flint spear, tall hide shield. */
function buildTribesman(b: MilitaryGeoBuilder): void {
  const { armL, armR } = addTrooper(b, { body: SKIN, sleeve: SKIN, legs: shade(SKIN, 0.9), ampL: 0.2, ampR: 0.2 });
  // Hide kilt + belt, fur sash from the left shoulder to the right hip, bone necklace
  b.taperedBox(0, 0.022, 0, 0.033, 0.023, 0.036, 0.0245, 0.020, 0, HIDE);
  b.box(0, 0.040, 0, 0.0335, 0.005, 0.0235, LEATHER_DK);
  beam(b, [-0.018, 0.075, 0], [0.014, 0.041, 0], 0.0245, 0.009, FUR);
  b.box(0, 0.0705, 0.0108, 0.016, 0.003, 0.003, BONE);
  // Realm war paint: two chest stripes and a mask band across the eyes
  b.box(-0.008, 0.052, 0.0108, 0.010, 0.003, 0.002, REALM, { t: 1 });
  b.box(-0.008, 0.046, 0.0108, 0.010, 0.003, 0.002, REALM, { t: 1 });
  b.box(0, 0.089, 0.012, 0.0245, 0.0035, 0.0015, REALM, { t: 1 });
  // Hair with a topknot, realm headband, two tall feathers
  b.box(0, 0.100, -0.001, 0.025, 0.005, 0.024, HAIR);
  cyl(b, [0, 0.105, -0.004], [0, 0.113, -0.006], 0.005, 0.0035, 5, HAIR, { cap0: null });
  b.box(0, 0.0955, 0.0005, 0.0252, 0.004, 0.0242, REALM_DK, { t: 1 });
  beam(b, [0.006, 0.099, -0.010], [0.010, 0.128, -0.020], 0.0055, 0.0015, REALM, { t: 1, w1: 0.0015, h1: 0.001 });
  beam(b, [-0.004, 0.099, -0.011], [-0.006, 0.122, -0.022], 0.005, 0.0015, CREAM, { w1: 0.0015, h1: 0.001 });

  // Tall oval hide shield on the left arm: realm face with a bone-white stripe
  const sc: V3 = [-0.032, 0.051, 0.007];
  const sn = norm([-0.82, 0, 0.57]);
  ovalShield(b, sc, sn, 0.0135, 0.025, 8, 0.004, REALM, 1, HIDE_DK, HIDE, armL);
  stripe(b, add(sc, mul(sn, 0.0024)), sn, 0, -0.021, 0, 0.021, 0.0045, BONE, { limb: armL });

  // Spear: wooden shaft, leather binding, knapped flint head, realm feather tassel
  beam(b, [0.026, 0.006, 0.010], [0.026, 0.138, 0.016], 0.0032, 0.0032, WOOD, { limb: armR });
  b.box(0.026, 0.132, 0.0157, 0.0045, 0.006, 0.0045, LEATHER_DK, { limb: armR });
  octa(b, [0.026, 0.149, 0.0165], 0.0042, 0.012, FLINT, { limb: armR }, 0.0022);
  beam(b, [0.026, 0.134, 0.0158], [0.031, 0.119, 0.012], 0.004, 0.0012, REALM, { t: 1, w1: 0.001, limb: armR });
}

/** Age I archer: wolf-pelt headdress (snout and ears), realm-dyed tunic and cloak, short self bow. */
function buildHunter(b: MilitaryGeoBuilder): void {
  const { armL } = addTrooper(b, { body: REALM_MID, bodyT: 1, sleeve: SKIN, legs: HIDE_DK, ampL: 0.2, ampR: 0.6 });
  b.taperedBox(0, 0.024, 0, 0.033, 0.023, 0.035, 0.0245, 0.018, 0, HIDE);
  b.box(0, 0.040, 0, 0.0335, 0.005, 0.0235, LEATHER_DK);
  // Realm-painted hide cloak down the back, dark hem
  b.taperedBox(0, 0.028, -0.0145, 0.028, 0.005, 0.040, 0.006, 0.042, 0.0005, REALM, { t: 1 });
  b.box(0, 0.027, -0.0148, 0.029, 0.004, 0.0062, REALM_DK, { t: 1 });
  // Wolf pelt: shoulder mantle and the head worn as a hood (skull cap, snout over the brow, ears)
  b.box(0, 0.067, -0.002, 0.043, 0.009, 0.027, WOLF, { top: WOLF_LT });
  b.taperedBox(0, 0.095, -0.001, 0.027, 0.027, 0.022, 0.020, 0.011, 0, WOLF, { top: WOLF_LT });
  beam(b, [0, 0.101, 0.008], [0, 0.098, 0.024], 0.011, 0.008, WOLF, { w1: 0.006, h1: 0.005 });
  b.box(0, 0.0965, 0.0245, 0.003, 0.003, 0.002, SLIT);
  for (const s of [-1, 1]) {
    beam(b, [s * 0.0075, 0.105, -0.002], [s * 0.009, 0.117, -0.004], 0.006, 0.003, WOLF, { w1: 0.0012, h1: 0.001 });
  }
  // Bark quiver on the back with pale fletchings
  beam(b, [0.010, 0.040, -0.021], [-0.006, 0.086, -0.024], 0.010, 0.008, rgb('#7d6a52'));
  beam(b, [-0.006, 0.086, -0.024], [-0.009, 0.096, -0.025], 0.009, 0.007, CREAM, { w1: 0.006, h1: 0.004 });
  // Short self bow in the left hand (gentle three-segment arc) + string
  const x = -0.027;
  const bow: V3[] = [
    [x, 0.016, 0.006],
    [x, 0.038, 0.016],
    [x, 0.062, 0.016],
    [x, 0.084, 0.006],
  ];
  for (let i = 0; i < 3; i++) beam(b, bow[i], bow[i + 1], 0.0034, 0.0034, rgb('#a07040'), { limb: armL });
  beam(b, bow[0], bow[3], 0.0012, 0.0012, CREAM, { limb: armL });
}

/** Age II heavy infantry: Corinthian helm with a tall realm crest, linen cuirass, greaves, aspis, dory. */
function buildHoplite(b: MilitaryGeoBuilder): void {
  const { armL, armR } = addTrooper(b, { body: LINEN, sleeve: SKIN, legs: SKIN, ampL: 0.12, ampR: 0.15 });
  // Pteruges skirt with a dark realm hem, bronze belt, linen shoulder yoke
  b.taperedBox(0, 0.024, 0, 0.033, 0.023, 0.035, 0.0245, 0.018, 0, LINEN_DK);
  b.box(0, 0.0235, 0, 0.0345, 0.004, 0.0255, REALM_DK, { t: 1 });
  b.box(0, 0.040, 0, 0.0335, 0.005, 0.0235, BRONZE);
  b.box(0, 0.070, 0, 0.041, 0.006, 0.0235, LINEN);
  // Bronze greaves stride with the legs
  b.box(-0.0085, 0.012, 0, 0.0125, 0.018, 0.013, BRONZE, { limb: TROOPER_LEG_L });
  b.box(0.0085, 0.012, 0, 0.0125, 0.018, 0.013, BRONZE, { limb: TROOPER_LEG_R });
  // Realm chlamys (short cloak) down the back
  b.taperedBox(0, 0.034, -0.0145, 0.036, 0.005, 0.042, 0.006, 0.038, 0.002, REALM, { t: 1 });

  // Corinthian helm: full bronze face with a T-shaped opening, dome, crest stand,
  // tall realm horsehair crest running front to back with a tail down the neck
  b.box(0, 0.077, 0.0005, 0.027, 0.026, 0.026, BRONZE);
  b.taperedBox(0, 0.103, 0.0005, 0.027, 0.026, 0.019, 0.018, 0.006, 0, BRONZE);
  b.box(0, 0.090, 0.0137, 0.018, 0.0035, 0.0012, SLIT);
  b.box(0, 0.080, 0.0137, 0.005, 0.010, 0.0012, SLIT);
  b.box(0, 0.109, 0.0005, 0.004, 0.004, 0.012, BRONZE_DK);
  b.taperedBox(0, 0.112, -0.002, 0.0055, 0.022, 0.006, 0.040, 0.019, -0.004, REALM, { t: 1 });
  beam(b, [0, 0.128, -0.022], [0, 0.100, -0.028], 0.006, 0.005, REALM, { t: 1, w1: 0.004, h1: 0.003 });

  // Aspis: big bronze-rimmed round shield across the front-left, realm face, cream lambda
  const sc: V3 = [-0.030, 0.053, 0.011];
  const sn = norm([-0.62, 0, 0.78]);
  cyl(b, sub(sc, mul(sn, 0.0025)), add(sc, mul(sn, 0.0025)), 0.0255, 0.0255, 10, BRONZE, {
    limb: armL,
    cap0: WOOD_DK,
    capT0: 0,
    cap1: BRONZE,
  });
  const face0 = add(sc, mul(sn, 0.0029));
  disc(b, face0, sn, 0.0215, 10, REALM, { t: 1, limb: armL });
  const emb = add(sc, mul(sn, 0.0033));
  stripe(b, emb, sn, 0, 0.012, -0.0095, -0.009, 0.004, CREAM, { limb: armL });
  stripe(b, emb, sn, 0, 0.012, 0.0095, -0.009, 0.004, CREAM, { limb: armL });

  // Dory: long ash spear with a bronze leaf head and a butt spike
  beam(b, [0.026, 0.006, 0.010], [0.026, 0.172, 0.017], 0.0030, 0.0030, WOOD, { limb: armR });
  octa(b, [0.026, 0.181, 0.0173], 0.0040, 0.011, BRONZE, { limb: armR }, 0.0022);
  beam(b, [0.026, 0.006, 0.010], [0.026, 0.017, 0.0105], 0.0038, 0.0038, BRONZE_DK, { limb: armR });
}

/** Age II archer: realm tunic, forward-curling Phrygian cap, beard, gorytos, double-curved bow. */
function buildBowman(b: MilitaryGeoBuilder): void {
  const { armL } = addTrooper(b, {
    body: REALM,
    bodyT: 1,
    sleeve: REALM_MID,
    sleeveT: 1,
    legs: rgb('#6a5a45'),
    ampL: 0.2,
    ampR: 0.6,
  });
  b.taperedBox(0, 0.024, 0, 0.033, 0.023, 0.035, 0.0245, 0.018, 0, REALM, { t: 1 });
  b.box(0, 0.023, 0, 0.0345, 0.004, 0.0255, CREAM);
  b.box(0, 0.040, 0, 0.0335, 0.005, 0.0235, LEATHER_DK);
  b.box(0, 0.040, 0.012, 0.005, 0.004, 0.002, GOLD);
  // Dark beard
  b.taperedBox(0, 0.074, 0.0112, 0.006, 0.004, 0.016, 0.005, 0.012, 0, HAIR);
  // Phrygian cap: brim band over the head, soft cone leaning back then curling forward, lappets
  b.box(0, 0.094, 0.0005, 0.0255, 0.008, 0.0245, REALM_DK, { t: 1 });
  cyl(b, [0, 0.101, -0.002], [0, 0.116, 0.002], 0.0125, 0.007, 6, REALM_DK, { t: 1, cap0: null, cap1: null });
  cyl(b, [0, 0.116, 0.002], [0, 0.113, 0.016], 0.007, 0, 6, REALM_DK, { t: 1, cap0: null });
  for (const s of [-1, 1]) b.box(s * 0.0128, 0.080, -0.002, 0.003, 0.015, 0.012, REALM_DK, { t: 1 });
  // Gorytos (bow case + quiver) on the back-left: leather, gold plaque, fletchings
  beam(b, [-0.014, 0.026, -0.017], [-0.017, 0.060, -0.012], 0.014, 0.007, LEATHER, { w1: 0.012, h1: 0.006 });
  b.box(-0.015, 0.036, -0.0207, 0.008, 0.010, 0.0012, GOLD);
  beam(b, [-0.017, 0.060, -0.012], [-0.018, 0.068, -0.011], 0.010, 0.005, CREAM, { w1: 0.007, h1: 0.003 });
  // Scythian bow: double-curved "cupid's bow" in the left hand + string
  const x = -0.027;
  const bow: V3[] = [
    [x, 0.026, 0.010],
    [x, 0.034, 0.019],
    [x, 0.044, 0.013],
    [x, 0.050, 0.015],
    [x, 0.056, 0.013],
    [x, 0.066, 0.019],
    [x, 0.074, 0.010],
  ];
  for (let i = 0; i < bow.length - 1; i++) beam(b, bow[i], bow[i + 1], 0.0032, 0.0032, WOOD_DK, { limb: armL });
  beam(b, bow[0], bow[6], 0.0012, 0.0012, CREAM, { limb: armL });
}

/**
 * Age I cavalry: bareback warrior on a dun pony. Realm colour is painted on the horse itself
 * (zig-zags on shoulder and rump) as well as on the hide blanket, so ownership shows from
 * the flank too. Age II keeps the chariot, so the two eras read apart at a glance.
 */
function buildTribalRider(b: MilitaryGeoBuilder): void {
  const nod = addHorse(b, 0, 0, rgb('#a07850'), rgb('#3a2a1c'), rgb('#2a2522'));
  // Realm hide blanket draped over the back (no saddle) with a dark fringe hem
  b.taperedBox(0, 0.042, -0.006, 0.037, 0.034, 0.033, 0.034, 0.032, 0, REALM, { t: 1 });
  b.box(0, 0.040, -0.006, 0.038, 0.004, 0.035, HIDE_DK);
  // Painted zig-zags on both shoulders and both haunches, a feather braided into the mane
  for (const s of [-1, 1]) {
    for (const zc of [0.026, -0.036]) {
      const c: V3 = [s * 0.0158, 0.058, zc];
      const n: V3 = [s, 0, 0];
      stripe(b, c, n, -0.006, 0.006, 0, -0.002, 0.0028, REALM, { t: 1 });
      stripe(b, c, n, 0, -0.002, 0.006, 0.006, 0.0028, REALM, { t: 1 });
    }
  }
  beam(b, [0, 0.100, 0.052], [0.004, 0.118, 0.046], 0.005, 0.0015, REALM, { t: 1, w1: 0.0015, h1: 0.001, limb: nod });

  // Rider: bare legs astride, hide wrap, bare chest with realm war paint, fur over one shoulder
  for (const s of [-1, 1]) {
    beam(b, [s * 0.010, 0.078, -0.004], [s * 0.021, 0.052, 0.006], 0.008, 0.009, shade(SKIN, 0.9));
    b.box(s * 0.021, 0.044, 0.006, 0.008, 0.010, 0.011, HIDE_DK);
  }
  b.box(0, 0.074, -0.004, 0.028, 0.008, 0.021, HIDE);
  b.taperedBox(0, 0.078, -0.004, 0.026, 0.018, 0.034, 0.020, 0.030, 0, SKIN);
  for (const y of [0.088, 0.094]) b.box(0.006, y, 0.0058, 0.010, 0.0028, 0.0015, REALM, { t: 1 });
  beam(b, [-0.017, 0.107, -0.004], [0.012, 0.080, -0.004], 0.0215, 0.008, FUR);
  // Left hand gripping the mane, head with hair, realm headband and two feathers
  beam(b, [-0.019, 0.104, -0.004], [-0.006, 0.090, 0.018], 0.008, 0.008, SKIN);
  b.box(0, 0.108, -0.004, 0.010, 0.005, 0.010, SKIN);
  b.box(0, 0.111, -0.0035, 0.021, 0.020, 0.021, SKIN);
  b.box(0, 0.117, 0.0072, 0.021, 0.003, 0.0013, REALM, { t: 1 });
  b.box(0, 0.129, -0.004, 0.022, 0.005, 0.021, HAIR);
  b.box(0, 0.125, -0.0035, 0.0222, 0.0035, 0.0212, REALM_DK, { t: 1 });
  beam(b, [0.005, 0.128, -0.012], [0.009, 0.152, -0.022], 0.005, 0.0015, REALM, { t: 1, w1: 0.0015, h1: 0.001 });
  beam(b, [-0.004, 0.128, -0.013], [-0.006, 0.146, -0.024], 0.0045, 0.0015, CREAM, { w1: 0.0015, h1: 0.001 });
  // Right arm raising a flint spear with a realm tassel
  beam(b, [0.019, 0.104, -0.004], [0.025, 0.118, 0.006], 0.008, 0.008, SKIN);
  beam(b, [0.026, 0.070, -0.020], [0.026, 0.168, 0.030], 0.003, 0.003, WOOD);
  octa(b, [0.026, 0.176, 0.034], 0.0035, 0.010, FLINT, {}, 0.002);
  beam(b, [0.026, 0.164, 0.028], [0.030, 0.150, 0.024], 0.004, 0.0012, REALM, { t: 1, w1: 0.001 });
}

/** Age II cavalry (Age I has the tribal rider): two-horse war chariot with realm saddle-cloths, plumes and breastwork. */
function buildChariot(b: MilitaryGeoBuilder): void {
  const OZ = 0.052;
  const mane = rgb('#2b1d14');
  const hoof = rgb('#2a2522');
  for (const [ox, coat] of [
    [-0.019, rgb('#7c4a2d')],
    [0.019, rgb('#5e3b26')],
  ] as Array<[number, RGB]>) {
    // Ears left off: the realm plume stands where they would be (two horses are costly)
    const nod = addHorse(b, ox, OZ, coat, mane, hoof, false);
    b.box(ox, 0.060, OZ - 0.004, 0.034, 0.015, 0.040, REALM, { t: 1 });
    beam(b, [ox, 0.103, OZ + 0.058], [ox, 0.119, OZ + 0.050], 0.004, 0.007, REALM, { t: 1, w1: 0.002, h1: 0.004, limb: nod });
  }
  // Yoke across the withers, draught pole back to the car
  beam(b, [-0.034, 0.078, OZ + 0.036], [0.034, 0.078, OZ + 0.036], 0.005, 0.005, WOOD_DK);
  beam(b, [0, 0.030, -0.034], [0, 0.074, OZ + 0.040], 0.005, 0.005, WOOD_DK);

  // Car: two wheels (8 seg: a vertex sits at the very bottom), floor, realm breastwork, bronze rail
  const CZ = -0.054;
  for (const x of [-0.036, 0.036]) b.wheelX(x, 0.026, CZ, 0.026, 0.006, WOOD_DK, 8);
  b.box(0, 0.026, CZ, 0.054, 0.005, 0.040, WOOD);
  b.box(0, 0.031, CZ + 0.0185, 0.056, 0.032, 0.004, REALM, { t: 1 });
  for (const s of [-1, 1]) b.box(s * 0.027, 0.031, CZ, 0.004, 0.022, 0.034, REALM_DK, { t: 1 });
  beam(b, [-0.028, 0.064, CZ + 0.0185], [0.028, 0.064, CZ + 0.0185], 0.003, 0.003, BRONZE);

  // Warrior: linen corslet, bronze helm with realm crest, shield on the back, hands on the reins, raised spear
  // (legs are hidden behind the breastwork, so the torso starts at its rim)
  const z = CZ - 0.002;
  b.taperedBox(0, 0.058, z, 0.026, 0.018, 0.034, 0.020, 0.030, 0, LINEN);
  beam(b, [0.019, 0.085, z], [0.016, 0.068, z + 0.016], 0.008, 0.009, SKIN);
  beam(b, [-0.019, 0.085, z], [-0.023, 0.068, z + 0.010], 0.008, 0.009, SKIN);
  b.box(0, 0.088, z, 0.010, 0.005, 0.010, SKIN);
  b.box(0, 0.092, z + 0.0005, 0.022, 0.021, 0.021, SKIN);
  b.taperedBox(0, 0.104, z, 0.024, 0.023, 0.017, 0.016, 0.010, 0, BRONZE);
  b.taperedBox(0, 0.112, z - 0.001, 0.005, 0.024, 0.005, 0.028, 0.010, -0.002, REALM, { t: 1 });
  const bs: V3 = [0, 0.074, z - 0.0145];
  cyl(b, add(bs, [0, 0, 0.002]), sub(bs, [0, 0, 0.002]), 0.016, 0.016, 6, BRONZE, { cap0: null, cap1: REALM, capT1: 1 });
  beam(b, [-0.024, 0.062, z + 0.010], [-0.026, 0.156, z + 0.022], 0.003, 0.003, WOOD);
  octa(b, [-0.026, 0.163, z + 0.023], 0.0035, 0.009, BRONZE, {}, 0.002);
  pennant(b, -0.026, 0.152, z + 0.021, 0.014, 0.024, 0, -1, REALM, { t: 1 });
}

/** Age I siege: wheeled shed with a steep realm-painted hide roof and a swinging ram's-head log. */
function buildRam(b: MilitaryGeoBuilder): void {
  const iron = rgb('#3b4350');
  for (const x of [-0.044, 0.044]) {
    for (const z of [-0.046, 0.046]) b.wheelX(x, 0.016, z, 0.016, 0.008, WOOD_DK, 8);
    b.box(x * 0.84, 0.018, 0, 0.008, 0.010, 0.140, WOOD);
  }
  // Corner posts and eave beams
  for (const x of [-0.036, 0.036]) {
    for (const z of [-0.062, 0.062]) beam(b, [x, 0.026, z], [x, 0.084, z], 0.006, 0.006, WOOD_DK);
    beam(b, [x, 0.084, -0.068], [x, 0.084, 0.068], 0.006, 0.006, WOOD_DK);
  }
  // Gabled roof of realm-painted hides (the big top-down read), darker hide underneath,
  // dark realm seams and hems, ridge pole, plain hide gable ends
  const L = 0.074;
  for (const s of [-1, 1]) {
    const roof: V3[] = [
      [s * 0.048, 0.080, -L],
      [s * 0.048, 0.080, L],
      [0, 0.124, L],
      [0, 0.124, -L],
    ];
    face(b, roof, [0, 0.090, 0], REALM, { t: 1 });
    face(b, roof, [s * 0.060, 0.200, 0], HIDE_DK, {});
    beam(b, [s * 0.047, 0.081, -L], [s * 0.047, 0.081, L], 0.006, 0.004, REALM_DK, { t: 1 });
    for (const z of [-0.025, 0.025]) {
      beam(b, [s * 0.048, 0.0805, z], [0, 0.1245, z], 0.004, 0.0025, REALM_DK, { t: 1 });
    }
  }
  beam(b, [0, 0.124, -0.080], [0, 0.124, 0.080], 0.006, 0.006, WOOD_DK);
  for (const z of [-L, L]) face(b, [[-0.048, 0.080, z], [0.048, 0.080, z], [0, 0.124, z]], [0, 0.090, 0], HIDE, {});

  // Ram log on chains from the ridge: swings fore and aft while the shed rolls
  const swing: Limb = [0.25, 0.122, 0];
  cyl(b, [0, 0.050, -0.088], [0, 0.050, 0.098], 0.0085, 0.0085, 6, WOOD, { limb: swing, cap0: WOOD_DK });
  for (const z of [-0.045, 0.045]) beam(b, [0, 0.122, z], [0, 0.058, z], 0.0025, 0.0025, iron, { limb: swing });
  // Bronze ram's head: block, snout, curled horns
  b.box(0, 0.040, 0.104, 0.020, 0.020, 0.016, BRONZE, { limb: swing });
  beam(b, [0, 0.050, 0.110], [0, 0.046, 0.124], 0.014, 0.014, BRONZE, { w1: 0.008, h1: 0.008, limb: swing });
  for (const s of [-1, 1]) {
    beam(b, [s * 0.009, 0.058, 0.104], [s * 0.016, 0.062, 0.096], 0.005, 0.005, BRONZE_DK, { limb: swing });
    beam(b, [s * 0.016, 0.062, 0.096], [s * 0.016, 0.049, 0.094], 0.004, 0.004, BRONZE_DK, { w1: 0.002, h1: 0.002, limb: swing });
  }
  // Realm pennant on a pole at the back
  beam(b, [-0.036, 0.084, -0.066], [-0.036, 0.170, -0.066], 0.003, 0.003, WOOD_DK);
  pennant(b, -0.036, 0.166, -0.066, 0.026, 0.032, 0, -1, REALM, { t: 1 });
}

/** Age II siege: torsion ballista on a realm-painted wheeled platform (static, like the cannon). */
function buildBallista(b: MilitaryGeoBuilder): void {
  for (const x of [-0.040, 0.040]) for (const z of [-0.040, 0.040]) b.wheelX(x, 0.016, z, 0.016, 0.007, WOOD_DK, 8);
  b.box(0, 0.020, 0, 0.074, 0.008, 0.104, REALM_MID, { t: 1 });
  b.box(0, 0.019, 0, 0.076, 0.003, 0.106, WOOD_DK);
  b.box(0, 0.026, 0.051, 0.074, 0.024, 0.004, REALM, { t: 1 });
  // Pedestal and the stock (slider) running fore and aft
  b.box(0, 0.028, -0.004, 0.016, 0.030, 0.016, WOOD_DK);
  beam(b, [0, 0.062, -0.058], [0, 0.068, 0.050], 0.012, 0.007, WOOD);
  // Torsion frame: crossbeams, stanchions, two sinew spring bundles with bronze washers
  b.box(0, 0.052, 0.036, 0.056, 0.006, 0.012, WOOD_DK);
  b.box(0, 0.090, 0.036, 0.056, 0.006, 0.012, WOOD_DK);
  for (const s of [-1, 1]) {
    b.box(s * 0.026, 0.058, 0.036, 0.005, 0.032, 0.010, WOOD_DK);
    cyl(b, [s * 0.012, 0.054, 0.036], [s * 0.012, 0.092, 0.036], 0.0055, 0.0055, 6, SINEW, { cap0: null, cap1: null });
    cyl(b, [s * 0.012, 0.096, 0.036], [s * 0.012, 0.0995, 0.036], 0.0075, 0.0075, 6, BRONZE);
    // Arm swept out and back from the spring, bowstring to the trigger claw
    beam(b, [s * 0.012, 0.073, 0.040], [s * 0.058, 0.073, 0.016], 0.005, 0.006, WOOD_DK, { w1: 0.003, h1: 0.004 });
    beam(b, [s * 0.058, 0.073, 0.016], [0, 0.071, -0.030], 0.0014, 0.0014, CREAM);
  }
  // Bolt on the slider: iron head forward, fletched tail
  beam(b, [0, 0.0725, -0.030], [0, 0.0745, 0.070], 0.0025, 0.0025, WOOD_DK);
  cyl(b, [0, 0.0745, 0.070], [0, 0.075, 0.086], 0.0035, 0, 4, STEEL_DK);
  b.box(0, 0.070, -0.028, 0.007, 0.006, 0.010, CREAM);
  // Winch drum with crank handles at the back
  cyl(b, [-0.016, 0.066, -0.054], [0.016, 0.066, -0.054], 0.004, 0.004, 6, WOOD_DK);
  for (const s of [-1, 1]) beam(b, [s * 0.017, 0.066, -0.054], [s * 0.017, 0.078, -0.060], 0.002, 0.002, WOOD);
  // Realm pennant on a pole at the rear-left corner
  beam(b, [-0.034, 0.024, -0.050], [-0.034, 0.140, -0.050], 0.003, 0.003, WOOD_DK);
  pennant(b, -0.034, 0.136, -0.050, 0.024, 0.030, 0, -1, REALM, { t: 1 });
}

/** Age I warship: outrigger war canoe with carved posts, realm crab-claw sail and four paddlers. */
function buildCanoe(b: MilitaryGeoBuilder): void {
  const L = 0.56, W = 0.11, DECK = 0.030;
  const hull = rgb('#6b4a2e');
  b.shipHull(L, W, -0.012, DECK, 0.9, 0.55, hull, rgb('#3e2a1a'));
  const halfTop = hullHalfTop(L, W, 0.55);
  // Realm band painted along both sides of the sheer
  const zs = [-0.18, -0.06, 0.06, 0.18];
  for (const s of [-1, 1]) {
    for (let i = 0; i < zs.length - 1; i++) {
      const p0: V3 = [s * halfTop(zs[i]) * 0.985, DECK - 0.005, zs[i]];
      const p1: V3 = [s * halfTop(zs[i + 1]) * 0.985, DECK - 0.005, zs[i + 1]];
      beam(b, p0, p1, 0.002, 0.006, REALM, { t: 1 });
    }
  }
  // Carved prow (realm-painted head) and stern posts
  beam(b, [0, DECK - 0.006, L * 0.5 - 0.02], [0, DECK + 0.050, L * 0.5 + 0.015], 0.008, 0.010, hull, { w1: 0.005, h1: 0.006 });
  octa(b, [0, DECK + 0.054, L * 0.5 + 0.017], 0.006, 0.008, REALM, { t: 1 });
  beam(b, [0, DECK - 0.006, -L * 0.5 + 0.02], [0, DECK + 0.040, -L * 0.5 - 0.012], 0.008, 0.010, hull, { w1: 0.005, h1: 0.006 });
  // Outrigger float on the right with two booms
  beam(b, [0.115, 0.003, -0.150], [0.115, 0.003, 0.150], 0.014, 0.012, WOOD_DK, { w1: 0.008, h1: 0.008 });
  for (const z of [-0.075, 0.115]) beam(b, [0, DECK + 0.004, z], [0.117, 0.012, z], 0.005, 0.004, WOOD);

  // Crab-claw sail between two spars, stepped forward of the paddlers; sways under way
  const base: V3 = [0, DECK, 0.075];
  const sway: Limb = [0.10, DECK, 0.075];
  const tipA: V3 = [0, 0.235, 0.010], tipB: V3 = [0, 0.150, -0.115], notch: V3 = [0, 0.165, -0.035];
  beam(b, base, tipA, 0.004, 0.004, WOOD_DK, { limb: sway });
  beam(b, base, tipB, 0.004, 0.004, WOOD_DK, { limb: sway });
  dtri(b, base, tipA, notch, REALM, REALM, { t: 1, limb: sway });
  dtri(b, base, notch, tipB, REALM_MID, REALM_MID, { t: 1, limb: sway });

  // Paddlers in realm tunics, alternating sides; paddles sweep in time
  [-0.18, -0.11, -0.04, 0.16].forEach((z, i) => {
    const s = i % 2 ? 1 : -1;
    b.box(0, DECK - 0.004, z, 0.020, 0.020, 0.014, REALM, { t: 1 });
    b.box(0, DECK + 0.016, z + 0.001, 0.013, 0.013, 0.013, SKIN);
    b.box(0, DECK + 0.026, z + 0.001, 0.0135, 0.004, 0.0135, HAIR);
    const limb: Limb = [0.35, DECK + 0.010, z];
    beam(b, [s * 0.010, DECK + 0.016, z + 0.004], [s * 0.060, -0.006, z - 0.010], 0.0025, 0.0025, WOOD, {
      w1: 0.010,
      h1: 0.0025,
      limb,
    });
  });
}

/** Age II warship: trireme with three banks of oars, painted eyes, bronze ram, aphlaston, realm sail. */
function buildTrireme(b: MilitaryGeoBuilder): void {
  const L = 0.86, W = 0.17, DECK = 0.044;
  const hull = rgb('#2f2a26');
  const wale = rgb('#5a4632');
  b.shipHull(L, W, -0.012, DECK, 0.9, 0.62, hull, rgb('#b89b72'));
  const halfTop = hullHalfTop(L, W, 0.62);
  const outX = halfTop(0) + 0.004;
  // Outrigger oar boxes along both sides (the top bank rows from these)
  for (const s of [-1, 1]) b.box(s * outX, DECK - 0.014, -0.04, 0.012, 0.016, 0.24, wale);

  // Painted eyes on the bow
  for (const s of [-1, 1]) {
    const ez = 0.30;
    const n = norm([s, 0.05, 0.25]);
    const c: V3 = [s * (halfTop(ez) * 0.98 + 0.001), 0.022, ez];
    stripe(b, c, n, -0.011 * s, 0, 0.011 * s, 0, 0.010, CREAM);
    stripe(b, add(c, mul(n, 0.0006)), n, -0.003, 0, 0.003, 0, 0.007, SLIT);
  }
  // Bronze ram at the waterline, bow post
  beam(b, [0, 0.000, 0.40], [0, 0.004, 0.49], 0.022, 0.016, BRONZE, { w1: 0.004, h1: 0.004 });
  beam(b, [0, DECK, 0.40], [0, DECK + 0.034, 0.445], 0.010, 0.010, hull, { w1: 0.006, h1: 0.006 });
  // Aphlaston: the stern sweeps up and forward in a curved fan with realm-painted tips
  const aft: V3[] = [
    [0, DECK - 0.004, -0.40],
    [0, DECK + 0.040, -0.445],
    [0, DECK + 0.090, -0.440],
    [0, DECK + 0.120, -0.405],
  ];
  for (let i = 0; i < 3; i++) beam(b, aft[i], aft[i + 1], 0.012 - i * 0.002, 0.010 - i * 0.002, hull);
  for (const s of [-1, 1]) {
    beam(b, aft[2], [s * 0.012, DECK + 0.134, -0.392], 0.004, 0.003, REALM, { t: 1, w1: 0.002, h1: 0.002 });
  }
  octa(b, aft[3], 0.005, 0.006, REALM, { t: 1 });
  // Two steering oars at the stern quarters
  for (const s of [-1, 1]) {
    beam(b, [s * 0.060, DECK + 0.020, -0.34], [s * 0.080, -0.010, -0.40], 0.004, 0.004, WOOD, { w1: 0.012, h1: 0.003 });
  }

  // Mast, yard, one big realm sail with a dark hem and a cream sun disc (billows)
  const mz = 0.02;
  cyl(b, [0, DECK, mz], [0, 0.33, mz], 0.007, 0.005, 6, WOOD_DK, { cap0: null });
  beam(b, [-0.130, 0.300, mz + 0.008], [0.130, 0.300, mz + 0.008], 0.005, 0.005, WOOD_DK);
  const sailLimb: Limb = [0.12, 0.297, mz + 0.012];
  b.box(0, 0.165, mz + 0.014, 0.236, 0.132, 0.004, REALM, { t: 1, limb: sailLimb });
  b.box(0, 0.140, mz + 0.014, 0.232, 0.025, 0.004, REALM_DK, { t: 1, limb: sailLimb });
  disc(b, [0, 0.231, mz + 0.0165], [0, 0, 1], 0.030, 8, CREAM, { limb: sailLimb });
  disc(b, [0, 0.231, mz + 0.0115], [0, 0, -1], 0.030, 8, CREAM, { limb: sailLimb });
  pennant(b, 0, 0.332, mz, 0.018, 0.10, 0, -1, REALM, { t: 1, limb: [0.3, 0.323, mz] });

  // Three banks of oars per side (flat blades), all sweeping in time. Each bank is shifted
  // 0.02 along the hull so the banks stay visible as separate oars from the side.
  const banks = [
    { y: DECK - 0.006, x: outX + 0.006, reach: 0.120, dz: 0 },
    { y: 0.026, x: halfTop(0) * 0.97, reach: 0.104, dz: 0.040 },
    { y: 0.012, x: halfTop(0) * 0.90, reach: 0.090, dz: 0.080 },
  ];
  for (const s of [-1, 1]) {
    for (const bank of banks) {
      for (const z0 of [-0.15, -0.09, -0.03, 0.03, 0.09]) {
        const z = z0 - bank.dz * 0.5;
        flatOar(b, [s * bank.x, bank.y, z], [s * (bank.x + bank.reach), -0.006, z - 0.014], 0.003, 0.010, {
          limb: [0.35, bank.y, z],
        });
      }
    }
    // Marines' shields hung on the rail aft of the oars (realm and bronze, alternating)
    [-0.27, -0.215, 0.135].forEach((z, i) => {
      disc(b, [s * (halfTop(z) + 0.003), DECK - 0.002, z], [s, 0.15, 0], 0.013, 8, i % 2 ? BRONZE : REALM, {
        t: i % 2 ? 0 : 1,
      });
    });
  }
}

// ---------------------------------------------------------------------------
// Age V (Astral Pantheon) kit
// ---------------------------------------------------------------------------
/** Age V soldier (the game's "Celestial Paladin"): marble plate, realm tabard, glowing halo, crystal glaive, star shield. */
function buildCelestial(b: MilitaryGeoBuilder): void {
  const { armL, armR } = addTrooper(b, { body: MARBLE, sleeve: MARBLE_DK, legs: MARBLE_DK, ampL: 0.15, ampR: 0.15 });
  // Realm tabard with gold hem and belt
  b.taperedBox(0, 0.024, 0, 0.033, 0.023, 0.036, 0.024, 0.046, 0, REALM, { t: 1 });
  b.box(0, 0.023, 0, 0.0345, 0.004, 0.0245, GOLD);
  b.box(0, 0.040, 0, 0.036, 0.005, 0.026, GOLD);
  // Flared marble pauldrons with gold rims
  for (const s of [-1, 1]) {
    b.taperedBox(s * 0.0235, 0.064, 0, 0.012, 0.016, 0.020, 0.018, 0.012, 0, MARBLE);
    b.box(s * 0.0235, 0.075, 0, 0.0205, 0.0025, 0.0185, GOLD);
  }
  // Smooth marble helm, glowing visor slit, gold crest fin
  b.box(0, 0.077, 0.0005, 0.026, 0.026, 0.025, MARBLE);
  b.taperedBox(0, 0.103, 0.0005, 0.026, 0.025, 0.016, 0.016, 0.006, 0, MARBLE);
  b.box(0, 0.090, 0.0132, 0.018, 0.003, 0.0012, ASTRAL, { e: ARCANE });
  b.taperedBox(0, 0.106, -0.001, 0.003, 0.020, 0.002, 0.030, 0.012, -0.004, GOLD);
  // Halo: a glowing gold ring floating above the head (reads from the iso camera)
  halo(b, [0, 0.128, -0.002], 0.015, 0.0105, 10, HALO_GOLD, { e: ARCANE });
  // Glaive: marble shaft, gold collar, glowing violet crystal blade
  beam(b, [0.026, 0.006, 0.010], [0.026, 0.142, 0.016], 0.0032, 0.0032, MARBLE_DK, { limb: armR });
  b.box(0.026, 0.138, 0.0157, 0.0055, 0.006, 0.0055, GOLD, { limb: armR });
  octa(b, [0.026, 0.158, 0.0167], 0.0045, 0.015, ASTRAL, { e: ARCANE, limb: armR }, 0.0024);
  // Hexagonal shield: realm field, gold rim, glowing six-point star
  const sc: V3 = [-0.032, 0.052, 0.008];
  const sn = norm([-0.82, 0, 0.57]);
  ovalShield(b, sc, sn, 0.017, 0.021, 6, 0.004, REALM, 1, MARBLE_DK, GOLD, armL);
  const em = add(sc, mul(sn, 0.0024));
  for (const a of [0, Math.PI / 3, -Math.PI / 3]) {
    const dx = Math.sin(a) * 0.010, dy = Math.cos(a) * 0.010;
    stripe(b, em, sn, -dx, -dy, dx, dy, 0.0026, ASTRAL, { e: ARCANE, limb: armL });
  }
}

/** Age V archer: marble helm with a swept realm fin, realm cloak, floating crystal, a bow of violet light. */
function buildStarbow(b: MilitaryGeoBuilder): void {
  const { armL } = addTrooper(b, { body: REALM_MID, bodyT: 1, sleeve: MARBLE, legs: MARBLE_DK, ampL: 0.2, ampR: 0.6 });
  b.box(0, 0.040, 0, 0.0335, 0.005, 0.0235, GOLD);
  // Marble shoulder plate, realm cloak down the back with a gold hem
  b.box(0, 0.068, -0.002, 0.043, 0.008, 0.026, MARBLE);
  b.taperedBox(0, 0.026, -0.016, 0.046, 0.006, 0.040, 0.006, 0.046, 0.006, REALM, { t: 1 });
  b.box(0, 0.0255, -0.017, 0.047, 0.004, 0.0075, GOLD);
  // Marble helm with a glowing visor and a long swept-back realm fin
  b.box(0, 0.077, 0.0005, 0.026, 0.026, 0.025, MARBLE);
  b.box(0, 0.089, 0.0132, 0.020, 0.0035, 0.0012, ASTRAL, { e: ARCANE });
  beam(b, [0, 0.103, 0.006], [0, 0.112, -0.030], 0.004, 0.010, REALM, { t: 1, w1: 0.002, h1: 0.003 });
  // A crystal floats over the right shoulder
  octa(b, [0.021, 0.114, -0.010], 0.0045, 0.0075, ASTRAL, { e: ARCANE });
  // Bow of light: glowing violet limbs, gold grip, pale glowing string
  const x = -0.027;
  const bow: V3[] = [
    [x, 0.008, 0.006],
    [x, 0.026, 0.017],
    [x, 0.050, 0.020],
    [x, 0.074, 0.017],
    [x, 0.092, 0.006],
  ];
  for (let i = 0; i < 4; i++) beam(b, bow[i], bow[i + 1], 0.003, 0.003, ASTRAL, { e: ARCANE, limb: armL });
  b.box(x, 0.046, 0.020, 0.0055, 0.008, 0.0055, GOLD, { limb: armL });
  beam(b, bow[0], bow[4], 0.0012, 0.0012, rgb('#ddd6fe'), { e: ARCANE, limb: armL });
}

/** Age V cavalry: winged white horse with a gold mane, celestial rider with a halo and a lance of light. */
function buildPegasus(b: MilitaryGeoBuilder): void {
  const nod = addHorse(b, 0, 0, rgb('#f4f1ea'), rgb('#e9c46a'), GOLD);
  octa(b, [0, 0.1005, 0.064], 0.0025, 0.003, ASTRAL, { e: ARCANE, limb: nod });
  // Short realm caparison with a gold hem, marble saddle
  b.taperedBox(0, 0.048, -0.004, 0.038, 0.058, 0.034, 0.054, 0.024, 0, REALM, { t: 1 });
  b.box(0, 0.046, -0.004, 0.039, 0.003, 0.059, GOLD);
  b.box(0, 0.071, -0.006, 0.022, 0.006, 0.026, MARBLE_DK);
  // Feathered wings from the withers; the wing roll (negative pivot y) flaps them in flight
  const wing: Limb = [0.7, -0.072, 0];
  const top = rgb('#fbfaf6'), under = rgb('#d9d3c4');
  for (const s of [-1, 1]) {
    const R: V3 = [s * 0.014, 0.072, 0.022];
    const E: V3 = [s * 0.060, 0.102, 0.010];
    const T: V3 = [s * 0.112, 0.118, -0.018];
    const P1: V3 = [s * 0.092, 0.100, -0.040];
    const P2: V3 = [s * 0.062, 0.086, -0.046];
    const B: V3 = [s * 0.016, 0.072, -0.020];
    for (const [p, q, r] of [[R, E, B], [E, P2, B], [E, T, P1], [E, P1, P2]] as Array<[V3, V3, V3]>) {
      dtri(b, p, q, r, top, under, { limb: wing });
    }
    beam(b, R, E, 0.004, 0.004, GOLD, { limb: wing });
    beam(b, E, T, 0.0035, 0.0035, GOLD, { w1: 0.0015, h1: 0.0015, limb: wing });
  }
  // Rider: marble armour, realm surcoat, gold belt, glowing visor, halo
  for (const s of [-1, 1]) {
    beam(b, [s * 0.010, 0.080, -0.004], [s * 0.022, 0.054, 0.006], 0.008, 0.009, MARBLE_DK);
    b.box(s * 0.022, 0.044, 0.006, 0.009, 0.012, 0.013, MARBLE);
    b.taperedBox(s * 0.0215, 0.100, -0.004, 0.015, 0.017, 0.010, 0.013, 0.009, 0, MARBLE);
  }
  b.taperedBox(0, 0.076, -0.004, 0.028, 0.019, 0.036, 0.021, 0.032, 0, REALM, { t: 1 });
  b.box(0, 0.080, -0.004, 0.030, 0.005, 0.021, GOLD);
  b.box(-0.021, 0.084, -0.002, 0.009, 0.022, 0.010, MARBLE);
  b.box(0, 0.108, -0.004, 0.011, 0.004, 0.011, MARBLE_DK);
  b.box(0, 0.111, -0.004, 0.022, 0.021, 0.022, MARBLE);
  b.box(0, 0.121, 0.0072, 0.016, 0.003, 0.0012, ASTRAL, { e: ARCANE });
  halo(b, [0, 0.141, -0.005], 0.014, 0.0098, 10, HALO_GOLD, { e: ARCANE });
  // Lance of light: gold shaft, glowing crystal point, realm pennant
  beam(b, [0.021, 0.104, -0.004], [0.023, 0.088, 0.012], 0.009, 0.009, MARBLE);
  beam(b, [0.024, 0.076, -0.040], [0.024, 0.122, 0.108], 0.004, 0.004, GOLD);
  cyl(b, [0.024, 0.122, 0.108], [0.024, 0.130, 0.130], 0.005, 0, 4, ASTRAL, { e: ARCANE, cap0: ASTRAL });
  pennant(b, 0.024, 0.124, 0.098, 0.013, 0.024, 0, -1, REALM, { t: 1 });
}

/** Age V siege (the game's "Solar Cannon"): hover sled on glowing pads, ringed barrel, crystal lens, solar dish. */
function buildSolarCannon(b: MilitaryGeoBuilder): void {
  // Four glowing anti-grav pads carry the sled (they touch the ground, so minY = 0)
  for (const x of [-0.030, 0.030]) for (const z of [-0.040, 0.040]) b.box(x, 0, z, 0.018, 0.004, 0.018, ASTRAL, { e: ARCANE });
  b.taperedBox(0, 0.004, 0, 0.074, 0.104, 0.064, 0.090, 0.016, 0, MARBLE_DK);
  b.box(0, 0.020, 0, 0.066, 0.004, 0.092, MARBLE);
  for (const s of [-1, 1]) {
    b.box(s * 0.0345, 0.008, 0, 0.003, 0.011, 0.074, REALM, { t: 1 });
    b.box(s * 0.016, 0.024, 0.004, 0.006, 0.026, 0.014, GOLD);
  }
  // Barrel: marble tube with three gold rings, violet crystal focus lens at the muzzle
  const br0: V3 = [0, 0.040, -0.040], br1: V3 = [0, 0.050, 0.070];
  cyl(b, br0, br1, 0.0115, 0.0085, 8, MARBLE);
  for (const t of [0.15, 0.45, 0.75]) {
    const r = 0.0115 + (0.0085 - 0.0115) * t + 0.0015;
    cyl(b, lerp3(br0, br1, t), lerp3(br0, br1, t + 0.06), r, r, 8, GOLD, { cap0: null, cap1: null });
  }
  octa(b, [0, 0.0508, 0.082], 0.008, 0.008, ASTRAL, { e: ARCANE }, 0.012);
  // Solar collector dish at the breech: gold mirror tilted to the sky, glowing core, strut
  const dn = norm([0, 0.8, -0.6]);
  beam(b, [0, 0.040, -0.040], [0, 0.060, -0.049], 0.004, 0.004, GOLD);
  disc(b, [0, 0.062, -0.050], dn, 0.026, 10, HALO_GOLD);
  disc(b, sub([0, 0.062, -0.050], mul(dn, 0.0008)), mul(dn, -1), 0.026, 10, GOLD);
  octa(b, add([0, 0.062, -0.050], mul(dn, 0.003)), 0.004, 0.004, ASTRAL, { e: ARCANE });
  // Realm guidon on a gold staff
  beam(b, [-0.030, 0.020, -0.046], [-0.030, 0.120, -0.046], 0.0025, 0.0025, GOLD);
  pennant(b, -0.030, 0.118, -0.046, 0.020, 0.026, 0, -1, REALM, { t: 1 });
}

/** Age V warship (the game's "Star Dreadnought"): marble hull, glowing keel, stepped citadel, crystal spire, realm solar fins. */
function buildDreadnought(b: MilitaryGeoBuilder): void {
  const L = 0.84, W = 0.20, DECK = 0.046;
  b.shipHull(L, W, -0.012, DECK, 0.9, 0.7, MARBLE_DK, MARBLE);
  const halfTop = hullHalfTop(L, W, 0.7);
  // Glowing violet keel line along both sides at the waterline
  const zs = [-0.28, -0.05, 0.13, 0.26];
  for (const s of [-1, 1]) {
    for (let i = 0; i < zs.length - 1; i++) {
      const p0: V3 = [s * halfTop(zs[i]) * 0.86, 0.004, zs[i]];
      const p1: V3 = [s * halfTop(zs[i + 1]) * 0.86, 0.004, zs[i + 1]];
      beam(b, p0, p1, 0.002, 0.004, ASTRAL, { e: ARCANE });
    }
  }
  // Stepped marble citadel with gold tiers, night-lit violet windows, crystal spire
  b.box(0, DECK, -0.06, 0.110, 0.030, 0.22, MARBLE);
  b.box(0, DECK + 0.012, -0.06, 0.1115, 0.005, 0.18, ASTRAL, { e: LANTERN });
  b.box(0, DECK + 0.030, -0.07, 0.080, 0.004, 0.16, GOLD);
  b.box(0, DECK + 0.034, -0.08, 0.070, 0.026, 0.12, MARBLE);
  b.box(0, DECK + 0.060, -0.085, 0.052, 0.003, 0.085, GOLD);
  b.box(0, DECK + 0.063, -0.09, 0.040, 0.020, 0.060, MARBLE);
  cyl(b, [0, DECK + 0.083, -0.09], [0, DECK + 0.088, -0.09], 0.012, 0.009, 6, GOLD);
  octa(b, [0, DECK + 0.118, -0.09], 0.010, 0.030, ASTRAL, { e: ARCANE });
  // Solar fins: two big realm sails angled out from the citadel on gold spars; they flex under way
  const fin: Limb = [0.10, DECK + 0.060, -0.05];
  for (const s of [-1, 1]) {
    const A: V3 = [s * 0.030, DECK + 0.050, 0.03];
    const Bp: V3 = [s * 0.030, DECK + 0.040, -0.17];
    const T: V3 = [s * 0.150, DECK + 0.170, -0.10];
    dtri(b, A, Bp, T, REALM, REALM_DK, { t: 1, limb: fin });
    beam(b, A, T, 0.004, 0.004, GOLD, { limb: fin });
  }
  // Forward turret with twin gold barrels, gold ram blade at the bow
  cyl(b, [0, DECK, 0.17], [0, DECK + 0.020, 0.17], 0.030, 0.026, 8, MARBLE, { cap0: null });
  for (const x of [-0.009, 0.009]) beam(b, [x, DECK + 0.011, 0.19], [x, DECK + 0.011, 0.25], 0.006, 0.006, GOLD);
  beam(b, [0, 0.004, 0.40], [0, 0.010, 0.46], 0.016, 0.020, GOLD, { w1: 0.002, h1: 0.004 });
  // Realm ensign on a gold staff at the stern
  beam(b, [0, DECK, -0.38], [0, 0.140, -0.40], 0.004, 0.004, GOLD);
  b.box(0, 0.106, -0.42, 0.003, 0.030, 0.040, REALM, { t: 1 });
}

// ---------------------------------------------------------------------------
// Age IV (Modern Metropolis) kit: near-future, after the game's Aegis Vanguard,
// Pulse Artillery and Aegis Cruiser. Gunmetal and slate, cyan lights that come on at
// night (lantern band), blinking beacons (strobe band). Age V's glow is magic and shows
// by day too; Age IV's is technology and mostly a night read.
// ---------------------------------------------------------------------------
/** Age IV soldier ("Aegis Vanguard"): power armour, realm plates, cyan visor, tall aegis shield, pulse carbine. */
function buildVanguard(b: MilitaryGeoBuilder): void {
  const { armL, armR } = addTrooper(b, { body: GUNMETAL, sleeve: SLATE_DK, legs: GUNMETAL, ampL: 0.12, ampR: 0.15 });
  // Realm chest plate, utility belt, knee pads that stride with the legs
  b.box(0, 0.046, 0.0105, 0.030, 0.026, 0.004, REALM, { t: 1 });
  b.box(0, 0.040, 0, 0.0345, 0.006, 0.024, SLATE_DK);
  b.box(-0.0085, 0.020, 0.0015, 0.0125, 0.008, 0.0135, SLATE, { limb: TROOPER_LEG_L });
  b.box(0.0085, 0.020, 0.0015, 0.0125, 0.008, 0.0135, SLATE, { limb: TROOPER_LEG_R });
  // Angular realm pauldrons with slate trim
  for (const s of [-1, 1]) {
    b.box(s * 0.0245, 0.063, 0, 0.017, 0.013, 0.019, REALM, { t: 1 });
    b.box(s * 0.0245, 0.0615, 0, 0.0175, 0.003, 0.0195, SLATE);
  }
  // Backpack power cell with a cyan light strip
  b.box(0, 0.046, -0.016, 0.024, 0.026, 0.010, SLATE_DK);
  b.box(0, 0.050, -0.0213, 0.016, 0.003, 0.0012, CYAN, { e: LANTERN });
  // Full helm: gunmetal shell, wraparound cyan visor, short antenna
  b.box(0, 0.077, 0.0005, 0.026, 0.026, 0.025, GUNMETAL);
  b.taperedBox(0, 0.103, 0.0005, 0.026, 0.025, 0.018, 0.017, 0.005, 0, GUNMETAL);
  b.box(0, 0.087, 0.0128, 0.022, 0.006, 0.0015, VISOR);
  b.box(0, 0.0885, 0.0136, 0.018, 0.003, 0.0012, CYAN, { e: LANTERN });
  beam(b, [0.0135, 0.092, -0.004], [0.0145, 0.112, -0.008], 0.0012, 0.0012, SLATE_DK);
  // Aegis shield: tall rectangular realm-framed plate with a glowing cyan panel and a view slit
  const sc: V3 = [-0.032, 0.052, 0.010];
  const sn = norm([-0.82, 0, 0.57]);
  slab(b, sc, sn, 0.0145, 0.027, 0.004, REALM, 1, GUNMETAL, SLATE, armL);
  slab(b, add(sc, mul(sn, 0.0024)), sn, 0.0105, 0.020, 0.001, rgb('#7dd3fc'), 0, SLATE, SLATE, armL, LANTERN);
  stripe(b, add(sc, mul(sn, 0.0031)), sn, -0.007, 0.013, 0.007, 0.013, 0.0025, VISOR, { limb: armL });
  // Pulse carbine held low and forward: body, magazine, cyan muzzle ring
  beam(b, [0.026, 0.040, -0.006], [0.026, 0.050, 0.030], 0.0055, 0.008, GUNMETAL, { limb: armR });
  b.box(0.026, 0.034, 0.010, 0.004, 0.008, 0.006, SLATE_DK, { limb: armR });
  cyl(b, [0.026, 0.0502, 0.030], [0.026, 0.051, 0.036], 0.0038, 0.0038, 6, CYAN, { e: LANTERN, limb: armR });
}

/** Age IV ranged: realm tactical cloak, scope-lens helm with antenna, long rail rifle with cyan coils. */
function buildMarksman(b: MilitaryGeoBuilder): void {
  addTrooper(b, { body: SLATE_DK, sleeve: SLATE_DK, legs: GUNMETAL, ampL: 0.12, ampR: 0.12 });
  b.box(0, 0.040, 0, 0.0345, 0.006, 0.024, GUNMETAL);
  // Realm tactical cloak: shoulder mantle and a panel down the back
  b.box(0, 0.068, -0.002, 0.043, 0.008, 0.026, REALM, { t: 1 });
  b.taperedBox(0, 0.030, -0.016, 0.044, 0.006, 0.040, 0.006, 0.040, 0.006, REALM, { t: 1 });
  b.box(0, 0.029, -0.017, 0.045, 0.004, 0.0075, REALM_DK, { t: 1 });
  // Helm with a glowing scope lens over the right eye and a tall antenna
  b.box(0, 0.094, 0.0005, 0.0255, 0.010, 0.0245, GUNMETAL);
  b.taperedBox(0, 0.104, 0.0005, 0.0255, 0.0245, 0.018, 0.017, 0.004, 0, GUNMETAL);
  cyl(b, [0.006, 0.090, 0.012], [0.006, 0.090, 0.018], 0.0038, 0.0038, 6, GUNMETAL, { cap1: CYAN });
  b.box(0.006, 0.0875, 0.0182, 0.005, 0.005, 0.0008, CYAN, { e: LANTERN });
  beam(b, [-0.010, 0.100, -0.006], [-0.012, 0.132, -0.012], 0.0012, 0.0012, SLATE_DK);
  octa(b, [-0.012, 0.133, -0.012], 0.0018, 0.0022, rgb('#ef4444'), { e: STROBE });
  // Rail rifle held across the body (both hands): stock, long barrel, scope, three cyan coils
  beam(b, [0.021, 0.040, 0.013], [-0.002, 0.066, 0.017], 0.0055, 0.006, GUNMETAL, { w1: 0.004, h1: 0.004 });
  const m0: V3 = [-0.002, 0.066, 0.017], m1: V3 = [-0.034, 0.108, 0.024];
  beam(b, m0, m1, 0.0028, 0.0028, SLATE_DK);
  beam(b, [0.004, 0.064, 0.016], [-0.008, 0.080, 0.019], 0.0035, 0.0035, VISOR);
  for (const t of [0.3, 0.55, 0.8]) {
    cyl(b, lerp3(m0, m1, t), lerp3(m0, m1, t + 0.05), 0.0032, 0.0032, 6, CYAN, { e: LANTERN, cap0: null, cap1: null });
  }
  // Compact pack with a second antenna
  b.box(0, 0.048, -0.0175, 0.020, 0.020, 0.008, GUNMETAL);
}

/** Age IV cavalry: hover bike on glowing pads, realm fairings and tail fins, crouched rider, blinking tail light. */
function buildInterceptor(b: MilitaryGeoBuilder): void {
  // Hover pads under nose and tail (glow at night); the bike floats just above them
  b.box(0, 0.003, 0.040, 0.020, 0.003, 0.022, CYAN, { e: LANTERN });
  b.box(0, 0.003, -0.044, 0.026, 0.003, 0.024, CYAN, { e: LANTERN });
  b.box(0, 0.006, 0.040, 0.016, 0.012, 0.016, SLATE_DK);
  b.box(0, 0.006, -0.044, 0.020, 0.012, 0.018, SLATE_DK);
  // Body: long tapered gunmetal hull, realm front cowl, two engine nacelles with cyan exhausts
  beam(b, [0, 0.030, -0.070], [0, 0.026, 0.078], 0.030, 0.022, GUNMETAL, { w1: 0.010, h1: 0.010 });
  beam(b, [0, 0.038, 0.004], [0, 0.031, 0.072], 0.034, 0.014, REALM, { t: 1, w1: 0.014, h1: 0.006 });
  for (const s of [-1, 1]) {
    cyl(b, [s * 0.022, 0.028, -0.074], [s * 0.022, 0.028, -0.016], 0.0095, 0.0085, 8, SLATE, { cap0: CYAN });
    b.box(s * 0.022, 0.0265, -0.0745, 0.012, 0.003, 0.0012, CYAN, { e: LANTERN });
    // Realm tail fins
    dtri(b, [s * 0.010, 0.038, -0.050], [s * 0.010, 0.040, -0.074], [s * 0.024, 0.062, -0.078], REALM, REALM_DK, { t: 1 });
  }
  // Windscreen and headlight; red tail strobe
  dtri(b, [-0.012, 0.040, 0.038], [0.012, 0.040, 0.038], [0, 0.056, 0.030], rgb('#7dd3fc'), rgb('#7dd3fc'));
  b.box(0, 0.024, 0.077, 0.008, 0.005, 0.003, rgb('#e0f2fe'), { e: LANTERN });
  b.box(0, 0.034, -0.071, 0.010, 0.004, 0.003, rgb('#ef4444'), { e: STROBE });
  // Rider crouched over the bars: legs along the hull, realm jacket, arms to the grips, visor helm
  for (const s of [-1, 1]) {
    beam(b, [s * 0.009, 0.050, -0.022], [s * 0.017, 0.036, 0.002], 0.009, 0.010, GUNMETAL);
    b.box(s * 0.017, 0.028, 0.004, 0.008, 0.010, 0.012, BOOT);
    beam(b, [s * 0.015, 0.074, -0.002], [s * 0.014, 0.052, 0.032], 0.008, 0.008, SLATE_DK);
  }
  beam(b, [0, 0.050, -0.024], [0, 0.076, 0.000], 0.026, 0.017, REALM, { t: 1 });
  b.box(0, 0.074, 0.004, 0.021, 0.020, 0.021, GUNMETAL);
  b.box(0, 0.082, 0.0148, 0.016, 0.005, 0.0012, CYAN, { e: LANTERN });
  // Antenna with a realm pennant that flicks in the slipstream
  beam(b, [0.012, 0.036, -0.064], [0.012, 0.110, -0.070], 0.0015, 0.0015, SLATE_DK);
  pennant(b, 0.012, 0.108, -0.070, 0.012, 0.022, 0, -1, REALM, { t: 1, limb: [0.35, 0.102, -0.070] });
}

/** Age IV siege ("Pulse Artillery"): tracked gun, realm side skirts, long barrel with cyan emitter rings, amber beacon. */
function buildPulseArtillery(b: MilitaryGeoBuilder): void {
  const tread = rgb('#1f2328');
  // Tracks with road-wheel hubs, realm side skirts over them
  for (const s of [-1, 1]) {
    b.taperedBox(s * 0.036, 0, 0, 0.016, 0.108, 0.016, 0.122, 0.018, 0, tread);
    for (const z of [-0.040, 0, 0.040]) b.box(s * 0.0445, 0.004, z, 0.002, 0.010, 0.010, SLATE_DK);
    b.box(s * 0.036, 0.018, 0, 0.019, 0.004, 0.124, REALM, { t: 1 });
    b.box(s * 0.0455, 0.010, 0, 0.002, 0.009, 0.120, REALM_DK, { t: 1 });
  }
  // Hull and turret with a realm band, rear radiator fins, hatch
  b.taperedBox(0, 0.018, -0.004, 0.056, 0.112, 0.050, 0.098, 0.020, 0, GUNMETAL);
  b.taperedBox(0, 0.038, -0.014, 0.046, 0.052, 0.036, 0.040, 0.020, 0, SLATE);
  b.box(0, 0.044, -0.014, 0.0445, 0.005, 0.0505, REALM, { t: 1 });
  for (const x of [-0.010, 0, 0.010]) b.box(x, 0.040, -0.044, 0.004, 0.016, 0.010, SLATE_DK);
  b.box(-0.008, 0.058, -0.022, 0.012, 0.003, 0.012, GUNMETAL);
  // Long barrel raised forward: three cyan emitter rings and a glowing muzzle
  const g0: V3 = [0, 0.050, 0.008], g1: V3 = [0, 0.070, 0.116];
  cyl(b, g0, g1, 0.0065, 0.0055, 8, SLATE_DK, { cap1: CYAN, capT1: 0 });
  for (const t of [0.55, 0.72, 0.89]) {
    cyl(b, lerp3(g0, g1, t), lerp3(g0, g1, t + 0.045), 0.0085, 0.0085, 8, CYAN, { e: LANTERN, cap0: null, cap1: null });
  }
  // Amber beacon on the turret, antenna with a realm pennant
  cyl(b, [0.012, 0.058, -0.024], [0.012, 0.064, -0.024], 0.003, 0.003, 6, rgb('#fbbf24'), { e: STROBE });
  beam(b, [-0.016, 0.058, -0.030], [-0.016, 0.130, -0.034], 0.0018, 0.0018, SLATE_DK);
  pennant(b, -0.016, 0.128, -0.034, 0.018, 0.026, 0, -1, REALM, { t: 1 });
}

/** Age IV warship ("Aegis Cruiser"): grey stealth hull, realm bow stripe, radar dome and strobe, helipad. */
function buildAegisCruiser(b: MilitaryGeoBuilder): void {
  const L = 0.82, W = 0.18, DECK = 0.044;
  const grey = rgb('#7b8794');
  b.shipHull(L, W, -0.012, DECK, 0.9, 0.8, grey, rgb('#4b5563'));
  const halfTop = hullHalfTop(L, W, 0.8);
  // Realm racing stripe on both sides of the bow: a wide band and a thin one (coast-guard style)
  for (const s of [-1, 1]) {
    const z = 0.22;
    const n = norm([s, 0.02, 0.22]);
    const c: V3 = [s * (halfTop(z) * 0.985 + 0.0008), 0.020, z];
    stripe(b, c, n, -0.020 * s, -0.020, 0.010 * s, 0.026, 0.024, REALM, { t: 1 });
    stripe(b, add(c, mul([0, 0, -1], 0.030)), n, -0.020 * s, -0.020, 0.010 * s, 0.026, 0.008, REALM_DK, { t: 1 });
  }
  // Angular stealth superstructure with a realm roof (the big top-down ownership read, since
  // a modern warship has no sails), lit bridge band, stack with a deep realm band
  b.taperedBox(0, DECK, -0.04, 0.10, 0.16, 0.072, 0.12, 0.040, 0, SLATE);
  b.box(0, DECK + 0.040, -0.04, 0.070, 0.003, 0.118, REALM, { t: 1 });
  b.box(0, DECK + 0.028, 0.0185, 0.074, 0.006, 0.004, rgb('#cbd5e1'), { e: 0.9 });
  b.taperedBox(0, DECK + 0.040, -0.08, 0.040, 0.040, 0.030, 0.030, 0.026, 0, SLATE_DK);
  b.box(0, DECK + 0.052, -0.08, 0.031, 0.014, 0.031, REALM, { t: 1 });
  // Lattice mast with a white radar dome and a red strobe at the top
  b.taperedBox(0, DECK + 0.040, -0.030, 0.028, 0.028, 0.006, 0.006, 0.090, 0, SLATE);
  octa(b, [0, DECK + 0.136, -0.030], 0.016, 0.014, rgb('#e2e8f0'));
  octa(b, [0, DECK + 0.154, -0.030], 0.003, 0.004, rgb('#ef4444'), { e: STROBE });
  // Forward missile deck and gun turret with a single long barrel, bow sonar knuckle
  b.box(0, DECK, 0.115, 0.060, 0.004, 0.060, GUNMETAL);
  b.taperedBox(0, DECK, 0.20, 0.034, 0.040, 0.024, 0.030, 0.016, 0, SLATE);
  beam(b, [0, DECK + 0.010, 0.215], [0, DECK + 0.012, 0.29], 0.004, 0.004, SLATE_DK);
  // Stern helipad with a white H
  b.box(0, DECK, -0.30, 0.13, 0.002, 0.12, rgb('#3f4650'));
  for (const x of [-0.018, 0.018]) b.box(x, DECK + 0.002, -0.30, 0.006, 0.001, 0.050, CREAM);
  b.box(0, DECK + 0.002, -0.30, 0.036, 0.001, 0.006, CREAM);
  // Realm ensign on the stern staff (flaps under way)
  beam(b, [0, DECK, -0.385], [0, 0.130, -0.395], 0.003, 0.003, SLATE_DK);
  pennant(b, 0, 0.128, -0.395, 0.024, 0.040, 0, -1, REALM, { t: 1, limb: [0.3, 0.116, -0.395] });
}

// ---------------------------------------------------------------------------
// Mage era variants. Age III keeps the robed wizard (buildMage). Every variant keeps the
// mage's grammar: a long robe, an arm that swings free and a staff whose glowing head is
// the unit's signature. The staff head uses the arcane band (day and night) in every era,
// including Age IV: the technomancer's power is still magic, though its goggles and drone
// follow Age IV's night-only lights.
// ---------------------------------------------------------------------------
/** Age I: shaman. Realm-dyed hide robe, fur mantle, antler headdress, skull staff with a green spirit flame. */
function buildShaman(b: MilitaryGeoBuilder): void {
  const antler = rgb('#d6c7a1');
  const spirit = rgb('#86efac');
  const { armR } = addTrooper(b, {
    body: HIDE,
    sleeve: SKIN,
    ampL: 0.5,
    ampR: 0.18,
    robe: { col: REALM, t: 1, trim: HIDE_DK },
  });
  // Fur mantle, bone necklace, white face paint under the eyes
  b.box(0, 0.067, -0.001, 0.044, 0.010, 0.028, FUR, { top: rgb('#9a8670') });
  b.box(0, 0.072, 0.0112, 0.018, 0.004, 0.003, BONE);
  for (const s of [-1, 1]) b.box(s * 0.006, 0.086, 0.0122, 0.006, 0.0025, 0.0012, BONE);
  // Deer-skull cap with branching antlers
  b.taperedBox(0, 0.097, -0.001, 0.026, 0.025, 0.020, 0.019, 0.008, 0, BONE);
  for (const s of [-1, 1]) {
    beam(b, [s * 0.008, 0.102, -0.003], [s * 0.026, 0.132, -0.010], 0.004, 0.004, antler, { w1: 0.002, h1: 0.002 });
    beam(b, [s * 0.016, 0.115, -0.006], [s * 0.022, 0.126, 0.006], 0.003, 0.003, antler, { w1: 0.001, h1: 0.001 });
    beam(b, [s * 0.023, 0.127, -0.009], [s * 0.034, 0.137, -0.004], 0.003, 0.003, antler, { w1: 0.001, h1: 0.001 });
  }
  // Gnarled two-part staff, animal skull, green spirit flame (arcane: reads by day too), realm feathers
  beam(b, [0.027, 0.004, 0.010], [0.029, 0.070, 0.012], 0.0042, 0.0042, WOOD_DK, { limb: armR });
  beam(b, [0.029, 0.070, 0.012], [0.025, 0.122, 0.010], 0.0038, 0.0038, WOOD_DK, { limb: armR });
  b.box(0.025, 0.120, 0.012, 0.009, 0.008, 0.012, BONE, { limb: armR });
  octa(b, [0.025, 0.138, 0.012], 0.006, 0.011, spirit, { e: ARCANE, limb: armR });
  beam(b, [0.025, 0.118, 0.006], [0.030, 0.100, 0.003], 0.004, 0.0012, REALM, { t: 1, w1: 0.001, limb: armR });
  beam(b, [0.025, 0.118, 0.006], [0.021, 0.098, 0.004], 0.004, 0.0012, CREAM, { w1: 0.001, limb: armR });
}

/** Age II: oracle. White linen robe with a gold hem, realm himation, gold laurel wreath, scroll, sun-disc staff. */
function buildOracle(b: MilitaryGeoBuilder): void {
  const sun = rgb('#fbbf24');
  const { armL, armR } = addTrooper(b, {
    body: LINEN,
    sleeve: LINEN,
    ampL: 0.5,
    ampR: 0.18,
    robe: { col: LINEN, t: 0, trim: GOLD },
  });
  // Realm himation: draped over the left shoulder, across the chest, and down the back
  beam(b, [-0.018, 0.076, 0], [0.014, 0.036, 0], 0.0255, 0.011, REALM, { t: 1 });
  b.taperedBox(0, 0.022, -0.0135, 0.040, 0.005, 0.034, 0.005, 0.052, 0.002, REALM, { t: 1 });
  b.box(0, 0.021, -0.0138, 0.041, 0.004, 0.0056, REALM_DK, { t: 1 });
  // Dark hair and a gold laurel wreath
  b.box(0, 0.098, -0.001, 0.0245, 0.006, 0.0235, HAIR);
  halo(b, [0, 0.097, 0.0005], 0.0152, 0.0118, 10, GOLD);
  // Scroll in the left hand
  cyl(b, [-0.033, 0.046, 0.008], [-0.033, 0.046, 0.022], 0.0042, 0.0042, 6, CREAM, { limb: armL });
  // Bronze staff with a glowing sun disc and core
  beam(b, [0.027, 0.004, 0.010], [0.027, 0.128, 0.012], 0.0036, 0.0036, BRONZE, { limb: armR });
  disc(b, [0.027, 0.138, 0.0135], [0, 0, 1], 0.010, 10, sun, { e: ARCANE, limb: armR });
  disc(b, [0.027, 0.138, 0.0105], [0, 0, -1], 0.010, 10, BRONZE_DK, { limb: armR });
  octa(b, [0.027, 0.138, 0.012], 0.004, 0.004, rgb('#fff7d6'), { e: ARCANE, limb: armR });
}

/** Age IV: technomancer. Long realm coat, cyan goggles, wild white hair, gauntlet, tesla rod, hovering drone. */
function buildTechnomancer(b: MilitaryGeoBuilder): void {
  const white = rgb('#e5e7eb');
  const { armL, armR } = addTrooper(b, {
    body: GUNMETAL,
    sleeve: REALM_DK,
    sleeveT: 1,
    ampL: 0.5,
    ampR: 0.18,
    robe: { col: REALM, t: 1, trim: SLATE },
  });
  // High slate collar, belt with a glowing buckle
  b.box(0, 0.068, -0.002, 0.034, 0.010, 0.026, SLATE_DK);
  b.box(0, 0.045, 0, 0.035, 0.005, 0.025, GUNMETAL);
  b.box(0, 0.045, 0.0128, 0.006, 0.004, 0.0015, CYAN, { e: LANTERN });
  // Wild white hair and goggles: strap plus two cyan lenses (night glow)
  b.box(0, 0.099, -0.002, 0.027, 0.008, 0.026, white);
  b.box(0, 0.088, 0.0005, 0.0255, 0.004, 0.0245, VISOR);
  for (const s of [-1, 1]) {
    cyl(b, [s * 0.0055, 0.090, 0.0122], [s * 0.0055, 0.090, 0.0152], 0.0042, 0.0042, 6, GUNMETAL, { cap1: CYAN });
  }
  // Power gauntlet on the free hand
  b.box(-0.0235, 0.040, 0.001, 0.0115, 0.010, 0.0115, SLATE, { limb: armL });
  b.box(-0.0235, 0.044, 0.0068, 0.006, 0.004, 0.0012, CYAN, { e: LANTERN, limb: armL });
  // Tesla rod: gunmetal shaft, three coil rings and a caged energy orb (arcane: a mage's power)
  beam(b, [0.027, 0.004, 0.010], [0.027, 0.124, 0.012], 0.0036, 0.0036, GUNMETAL, { limb: armR });
  for (const y of [0.096, 0.104, 0.112]) {
    cyl(b, [0.027, y, 0.0116], [0.027, y + 0.003, 0.0117], 0.0055, 0.0055, 6, CYAN, { e: ARCANE, cap0: null, cap1: null, limb: armR });
  }
  for (const s of [-1, 1]) beam(b, [0.027, 0.122, 0.012], [0.027 + s * 0.006, 0.138, 0.012], 0.002, 0.002, SLATE, { limb: armR });
  octa(b, [0.027, 0.134, 0.012], 0.0055, 0.0055, CYAN, { e: ARCANE, limb: armR });
  // Hovering drone by the left shoulder: slate body, cyan eye, blinking red light
  octa(b, [-0.030, 0.108, -0.006], 0.007, 0.004, SLATE);
  b.box(-0.030, 0.106, 0.0005, 0.004, 0.003, 0.0012, CYAN, { e: LANTERN });
  octa(b, [-0.030, 0.1125, -0.006], 0.0015, 0.0015, rgb('#ef4444'), { e: STROBE });
}

/** Age V: astral sage. Marble robe with gold trim, tall realm mantle, crown of stars, white beard, orrery staff. */
function buildAstralSage(b: MilitaryGeoBuilder): void {
  const star = rgb('#fff7d6');
  const { armR } = addTrooper(b, {
    body: MARBLE,
    sleeve: MARBLE,
    ampL: 0.5,
    ampR: 0.18,
    robe: { col: MARBLE, t: 0, trim: GOLD },
  });
  // Tall realm mantle: stand-up collar at the shoulders and a long back panel with a gold hem
  b.box(0, 0.066, -0.004, 0.045, 0.014, 0.026, REALM, { t: 1 });
  b.taperedBox(0, 0.008, -0.0145, 0.046, 0.006, 0.040, 0.006, 0.066, 0.002, REALM, { t: 1 });
  b.box(0, 0.007, -0.0148, 0.047, 0.004, 0.0066, GOLD);
  b.box(0, 0.045, 0, 0.035, 0.005, 0.025, GOLD);
  // Realm stole: two strips from the shoulders to the hem down the front (the front-facing realm read)
  for (const sx of [-1, 1]) {
    beam(b, [sx * 0.0075, 0.074, 0.0128], [sx * 0.0085, 0.006, 0.0186], 0.006, 0.0015, REALM, { t: 1 });
  }
  // Long white beard
  b.taperedBox(0, 0.058, 0.0115, 0.006, 0.004, 0.018, 0.006, 0.028, 0, rgb('#f1f5f9'));
  // Crown of stars: gold band with five glowing points
  b.box(0, 0.098, 0.0005, 0.0258, 0.004, 0.0248, GOLD);
  for (let i = 0; i < 5; i++) {
    const ang = (i / 5) * Math.PI * 2 + Math.PI / 2;
    octa(b, [Math.cos(ang) * 0.011, 0.106, Math.sin(ang) * 0.011 + 0.0005], 0.0025, 0.004, star, { e: ARCANE });
  }
  // Orrery staff: gold shaft, violet crystal, a gold ring around it and an orbiting star
  beam(b, [0.027, 0.004, 0.010], [0.027, 0.130, 0.012], 0.0036, 0.0036, GOLD, { limb: armR });
  octa(b, [0.027, 0.140, 0.012], 0.0055, 0.010, ASTRAL, { e: ARCANE, limb: armR });
  halo(b, [0.027, 0.140, 0.012], 0.0135, 0.0105, 10, GOLD, { limb: armR });
  octa(b, [0.0405, 0.140, 0.012], 0.0025, 0.0025, star, { e: ARCANE, limb: armR });
}

// ---------------------------------------------------------------------------
// Registration
// ---------------------------------------------------------------------------
/** Uniform visual scale per military archetype (limb pivots are scaled with it). */
const MILITARY_SCALE: Record<MilitaryArchetypeId, number> = {
  soldier: 1.45,
  archer: 1.45,
  mage: 1.45,
  cavalry: 1.4,
  siege: 1.25,
  warship: 1,
  dragon: 1,
  behemoth: 1,
  kraken: 1,
  sapper: 1.45,
  ranger: 1.45,
  raider: 1.45,
  paladin: 1.4,
  tribesman: 1.45,
  hunter: 1.45,
  hoplite: 1.45,
  bowman: 1.45,
  chariot: 1.3,
  ram: 1.25,
  ballista: 1.25,
  canoe: 1,
  trireme: 1,
  tribal_rider: 1.3,
  wyrm: 1,
  sky_drake: 1,
  star_wyrm: 1,
  earth_titan: 1,
  iron_colossus: 1,
  crystal_titan: 1,
  leviathan: 1,
  abyssal_kraken: 1,
  void_kraken: 1,
  shaman: 1.45,
  oracle: 1.45,
  technomancer: 1.45,
  astral_sage: 1.45,
  celestial: 1.45,
  starbow: 1.45,
  pegasus: 1.4,
  solar_cannon: 1.25,
  dreadnought: 1,
  vanguard: 1.45,
  marksman: 1.45,
  interceptor: 1.4,
  pulse_artillery: 1.25,
  aegis_cruiser: 1,
};

const BUILDERS: Record<MilitaryArchetypeId, (b: MilitaryGeoBuilder) => void> = {
  soldier: buildSoldier,
  archer: buildArcher,
  mage: buildMage,
  cavalry: buildCavalry,
  siege: buildSiege,
  warship: buildWarship,
  dragon: buildDragon,
  behemoth: buildBehemoth,
  kraken: buildKraken,
  sapper: buildSapper,
  ranger: buildRanger,
  raider: buildRaider,
  paladin: buildPaladin,
  tribesman: buildTribesman,
  hunter: buildHunter,
  hoplite: buildHoplite,
  bowman: buildBowman,
  chariot: buildChariot,
  ram: buildRam,
  ballista: buildBallista,
  canoe: buildCanoe,
  trireme: buildTrireme,
  tribal_rider: buildTribalRider,
  wyrm: buildWyrm,
  sky_drake: buildSkyDrake,
  star_wyrm: buildStarWyrm,
  earth_titan: buildEarthTitan,
  iron_colossus: buildIronColossus,
  crystal_titan: buildCrystalTitan,
  leviathan: buildLeviathan,
  abyssal_kraken: buildAbyssalKraken,
  void_kraken: buildVoidKraken,
  shaman: buildShaman,
  oracle: buildOracle,
  technomancer: buildTechnomancer,
  astral_sage: buildAstralSage,
  celestial: buildCelestial,
  starbow: buildStarbow,
  pegasus: buildPegasus,
  solar_cannon: buildSolarCannon,
  dreadnought: buildDreadnought,
  vanguard: buildVanguard,
  marksman: buildMarksman,
  interceptor: buildInterceptor,
  pulse_artillery: buildPulseArtillery,
  aegis_cruiser: buildAegisCruiser,
};

function scaleWithPivots(g: THREE.BufferGeometry, k: number): void {
  if (k === 1) return;
  g.scale(k, k, k);
  const al = g.getAttribute('aLimb') as THREE.BufferAttribute;
  for (let i = 0; i < al.count; i++) al.setXYZ(i, al.getX(i), al.getY(i) * k, al.getZ(i) * k);
  al.needsUpdate = true;
  g.computeBoundingSphere();
  g.computeBoundingBox();
}

/**
 * Build all military/monster archetype geometries with the builder factory from models.ts.
 */
export function createMilitaryGeometries(
  newBuilder: () => MilitaryGeoBuilder
): Record<MilitaryArchetypeId, THREE.BufferGeometry> {
  const out = {} as Record<MilitaryArchetypeId, THREE.BufferGeometry>;
  for (const id of Object.keys(BUILDERS) as MilitaryArchetypeId[]) {
    const b = newBuilder();
    BUILDERS[id](b);
    const g = b.toGeometry();
    scaleWithPivots(g, MILITARY_SCALE[id]);
    out[id] = g;
  }
  return out;
}
