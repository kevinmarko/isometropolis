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
// Cavalry: trotting horse with realm caparison, great-helmed knight, kite shield, lance
// ---------------------------------------------------------------------------
function buildCavalry(b: MilitaryGeoBuilder): void {
  const coat = rgb('#7c4a2d');
  const mane = rgb('#2b1d14');
  const hoof = rgb('#2a2522');
  const LEG_Y = 0.044;
  // Diagonal pairs (FL+BR, FR+BL) share a phase: a trot.
  const legs: Array<[number, number, number, Limb]> = [
    [-0.012, 0.034, 0.034, [0.7, LEG_Y, 0.034]],
    [0.012, 0.034, 0.034, [-0.7, LEG_Y, 0.034]],
    [-0.012, -0.036, -0.038, [-0.7, LEG_Y, -0.036]],
    [0.012, -0.036, -0.038, [0.7, LEG_Y, -0.036]],
  ];
  for (const [x, zTop, zBot, limb] of legs) {
    beam(b, [x, LEG_Y, zTop], [x, 0.006, zBot], 0.009, 0.010, coat, { w1: 0.007, h1: 0.008, limb });
    // Hoof centred under the pivot (see addTrooper note on swing clearance)
    b.box(x, 0, zTop + 0.001, 0.009, 0.007, 0.011, hoof, { limb });
  }

  // Barrel, chest, rump
  beam(b, [0, 0.056, -0.047], [0, 0.057, 0.040], 0.030, 0.030, coat, { w1: 0.032, h1: 0.032 });
  beam(b, [0, 0.055, 0.030], [0, 0.060, 0.049], 0.028, 0.030, coat, { w1: 0.020, h1: 0.022 });

  // Neck + head + ears + mane nod together; tail flicks
  const nod: Limb = [0.12, 0.062, 0.040];
  beam(b, [0, 0.062, 0.040], [0, 0.094, 0.060], 0.016, 0.020, coat, { w1: 0.013, h1: 0.015, limb: nod });
  beam(b, [0, 0.099, 0.055], [0, 0.084, 0.084], 0.013, 0.017, coat, { w1: 0.010, h1: 0.010, limb: nod });
  beam(b, [-0.004, 0.100, 0.057], [-0.005, 0.111, 0.054], 0.003, 0.004, coat, { w1: 0.001, h1: 0.002, limb: nod });
  beam(b, [0.004, 0.100, 0.057], [0.005, 0.111, 0.054], 0.003, 0.004, coat, { w1: 0.001, h1: 0.002, limb: nod });
  beam(b, [0, 0.071, 0.037], [0, 0.104, 0.054], 0.005, 0.008, mane, { limb: nod });
  beam(b, [0, 0.066, -0.047], [0, 0.034, -0.062], 0.007, 0.009, mane, { w1: 0.004, h1: 0.005, limb: [0.35, 0.066, -0.047] });

  // Realm caparison draped over the barrel + gold hem, saddle
  b.taperedBox(0, 0.040, -0.004, 0.041, 0.062, 0.035, 0.056, 0.031, 0, REALM, { t: 1 });
  b.box(0, 0.038, -0.004, 0.042, 0.004, 0.063, GOLD);
  b.box(0, 0.071, -0.006, 0.022, 0.006, 0.026, LEATHER_DK);

  // Rider: legs astride, realm surcoat, mail arms, great helm with visor slit + realm plume
  beam(b, [-0.010, 0.080, -0.004], [-0.022, 0.054, 0.006], 0.008, 0.009, TROUSER);
  beam(b, [0.010, 0.080, -0.004], [0.022, 0.054, 0.006], 0.008, 0.009, TROUSER);
  b.box(-0.022, 0.044, 0.006, 0.009, 0.012, 0.013, BOOT);
  b.box(0.022, 0.044, 0.006, 0.009, 0.012, 0.013, BOOT);
  b.taperedBox(0, 0.076, -0.004, 0.028, 0.019, 0.036, 0.021, 0.032, 0, REALM, { t: 1 });
  b.box(0, 0.080, -0.004, 0.030, 0.005, 0.021, LEATHER_DK);
  b.taperedBox(-0.0215, 0.100, -0.004, 0.015, 0.017, 0.010, 0.013, 0.009, 0, STEEL_LT);
  b.taperedBox(0.0215, 0.100, -0.004, 0.015, 0.017, 0.010, 0.013, 0.009, 0, STEEL_LT);
  b.box(-0.021, 0.084, -0.002, 0.009, 0.022, 0.010, STEEL);
  beam(b, [0.021, 0.104, -0.004], [0.023, 0.088, 0.012], 0.009, 0.009, STEEL);
  b.box(0, 0.108, -0.004, 0.011, 0.004, 0.011, STEEL_DK);
  b.box(0, 0.111, -0.004, 0.022, 0.021, 0.022, STEEL_LT, { top: STEEL });
  b.box(0, 0.121, 0.0072, 0.016, 0.003, 0.0012, rgb('#1f2430'));
  beam(b, [0, 0.131, -0.004], [0, 0.141, -0.018], 0.006, 0.008, REALM, { t: 1, w1: 0.003, h1: 0.004 });

  // Kite shield (point down) on the left
  beam(b, [-0.027, 0.101, 0.003], [-0.027, 0.066, 0.003], 0.004, 0.024, REALM, { t: 1, w1: 0.004, h1: 0.003 });
  b.box(-0.0295, 0.088, 0.003, 0.0012, 0.006, 0.006, GOLD);

  // Couched lance angled forward-up with a realm pennant behind the steel tip
  beam(b, [0.024, 0.076, -0.040], [0.024, 0.122, 0.108], 0.0042, 0.0042, WOOD);
  cyl(b, [0.024, 0.122, 0.108], [0.024, 0.129, 0.128], 0.0045, 0, 4, STEEL_LT, { cap0: STEEL });
  pennant(b, 0.024, 0.124, 0.098, 0.013, 0.024, 0, -1, REALM, { t: 1 });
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

  // Half-width of the hull top at z (matches VehicleGeoBuilder.shipHull stations)
  const hl = L * 0.5, hb = W * 0.5;
  const zs = [-hl, -hl * 0.34, 0, hl * 0.32, hl];
  const ws = [hb * 0.78, hb, hb, hb * 0.82, 0.004];
  const halfTop = (z: number): number => {
    for (let i = 0; i < zs.length - 1; i++) {
      if (z <= zs[i + 1]) return (ws[i] + (ws[i + 1] - ws[i]) * ((z - zs[i]) / (zs[i + 1] - zs[i]))) * 1.08;
    }
    return ws[ws.length - 1];
  };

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
// Dragon: S-necked, horned, spined, bat-winged; glowing eyes and ember maw
// ---------------------------------------------------------------------------
function buildDragon(b: MilitaryGeoBuilder): void {
  const scale = rgb('#b91c1c');
  const scaleDk = rgb('#7f1d1d');
  const belly = rgb('#f59e0b');
  const wingTop = rgb('#7f1d1d');
  const wingUnder = rgb('#c2410c');
  const claw = rgb('#2a1a14');

  // Body (chest broader), golden belly plates
  beam(b, [0, 0.076, -0.090], [0, 0.086, 0.070], 0.060, 0.056, scale, { w1: 0.068, h1: 0.060 });
  beam(b, [0, 0.059, -0.080], [0, 0.066, 0.064], 0.048, 0.030, belly, { w1: 0.052, h1: 0.032 });

  // S-curved neck, horned head, jaw, ember maw, glowing eyes
  beam(b, [0, 0.094, 0.062], [0, 0.130, 0.120], 0.036, 0.036, scale, { w1: 0.028, h1: 0.030 });
  beam(b, [0, 0.130, 0.116], [0, 0.150, 0.165], 0.028, 0.030, scale, { w1: 0.024, h1: 0.026 });
  beam(b, [0, 0.153, 0.158], [0, 0.146, 0.218], 0.040, 0.032, scale, { w1: 0.024, h1: 0.018 });
  beam(b, [0, 0.134, 0.164], [0, 0.128, 0.210], 0.028, 0.010, scaleDk, { w1: 0.018, h1: 0.006 });
  b.box(0, 0.136, 0.180, 0.014, 0.006, 0.026, MAGMA, { e: ARCANE });
  for (const s of [-1, 1]) {
    beam(b, [s * 0.012, 0.164, 0.170], [s * 0.022, 0.192, 0.128], 0.007, 0.007, BONE, { w1: 0.002, h1: 0.002 });
    b.box(s * 0.0185, 0.153, 0.186, 0.006, 0.006, 0.010, ARCANE_AMBER, { e: ARCANE });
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
    const scallop = (p: V3, q: V3): V3 => lerp3(lerp3(p, q, 0.5), Wr, 0.22);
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
    octa(b, Wr, 0.006, 0.006, BONE, { limb: wing });
  }
}

// ---------------------------------------------------------------------------
// Behemoth: hunched stone golem, mossy boulder shoulders, magma chest, tusks, crystals
// ---------------------------------------------------------------------------
function buildBehemoth(b: MilitaryGeoBuilder): void {
  const stoneDk = rgb('#57534e');
  const stone = rgb('#78716c');
  const moss = rgb('#4d7c3a');
  const crystal = rgb('#5eead4');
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

  // Hunched torso (top shifted forward) + glowing magma core and cracks on the chest
  b.taperedBox(0, 0.085, -0.005, 0.110, 0.075, 0.180, 0.110, 0.115, 0.020, stone);
  beam(b, [0, 0.112, 0.0445], [0, 0.176, 0.0655], 0.052, 0.006, MAGMA, { e: ARCANE, w1: 0.036 });
  beam(b, [0.020, 0.150, 0.0585], [0.058, 0.190, 0.0715], 0.006, 0.005, MAGMA, { e: ARCANE, w1: 0.002 });
  beam(b, [-0.018, 0.128, 0.0515], [-0.052, 0.104, 0.0445], 0.006, 0.005, MAGMA, { e: ARCANE, w1: 0.002 });

  // Mossy boulder shoulders
  for (const s of [-1, 1]) {
    octa(b, [s * 0.086, 0.195, 0.018], 0.046, 0.036, stoneDk, {}, 0.042);
    b.box(s * 0.086, 0.212, 0.018, 0.044, 0.012, 0.040, moss, { top: rgb('#6a9a52') });
  }

  // Small sunken head: brow ridge, burning eyes, underbite jaw + bone tusks
  b.box(0, 0.174, 0.058, 0.056, 0.044, 0.050, stone);
  b.box(0, 0.205, 0.082, 0.062, 0.012, 0.012, stoneDk);
  b.box(-0.014, 0.193, 0.083, 0.012, 0.008, 0.004, ARCANE_AMBER, { e: ARCANE });
  b.box(0.014, 0.193, 0.083, 0.012, 0.008, 0.004, ARCANE_AMBER, { e: ARCANE });
  b.box(0, 0.168, 0.080, 0.048, 0.014, 0.012, stoneDk);
  for (const s of [-1, 1]) {
    beam(b, [s * 0.017, 0.178, 0.084], [s * 0.021, 0.199, 0.093], 0.006, 0.006, BONE, { w1: 0.002, h1: 0.002 });
  }

  // Long knuckle-dragging arms with huge fists (counter-swing the legs)
  for (const [s, limb] of [[-1, lArm], [1, rArm]] as Array<[number, Limb]>) {
    beam(b, [s * 0.100, 0.192, 0.020], [s * 0.112, 0.100, 0.034], 0.044, 0.044, stoneDk, { w1: 0.036, h1: 0.036, limb });
    beam(b, [s * 0.112, 0.104, 0.034], [s * 0.116, 0.052, 0.044], 0.038, 0.038, stoneDk, { w1: 0.034, h1: 0.034, limb });
    b.box(s * 0.116, 0.010, 0.045, 0.056, 0.046, 0.054, stone, { top: stoneDk, limb });
  }

  // Crystal shards growing from the back (night glow)
  const shards: Array<[V3, V3, number]> = [
    [[-0.032, 0.180, -0.038], [-0.050, 0.252, -0.076], 0.014],
    [[0.008, 0.192, -0.044], [0.014, 0.270, -0.084], 0.016],
    [[0.042, 0.176, -0.034], [0.062, 0.236, -0.066], 0.012],
  ];
  for (const [a, c, r] of shards) cyl(b, a, c, r, 0, 4, crystal, { e: 1.7, cap0: null });
}

// ---------------------------------------------------------------------------
// Kraken: leaning dome mantle, huge glowing eyes with angry brows, beak, rising + arching tentacles
// ---------------------------------------------------------------------------
function buildKraken(b: MilitaryGeoBuilder): void {
  const mantle = rgb('#581c87');
  const tentacle = rgb('#7e22ce');
  const tip = rgb('#e9a6f5');
  const wart = rgb('#c084fc');
  const dark = rgb('#1f1235');

  cyl(b, [0, -0.010, -0.020], [0, 0.140, -0.060], 0.100, 0.075, 10, mantle, { cap0: null, cap1: null });
  cyl(b, [0, 0.140, -0.060], [0, 0.225, -0.105], 0.075, 0, 10, mantle, { cap0: null });
  octa(b, [0.050, 0.170, -0.090], 0.012, 0.010, wart);
  octa(b, [-0.040, 0.120, -0.120], 0.014, 0.011, wart);
  octa(b, [0.018, 0.205, -0.112], 0.010, 0.008, wart);

  for (const s of [-1, 1]) {
    octa(b, [s * 0.045, 0.075, 0.036], 0.020, 0.017, KRAKEN_EYE, { e: ARCANE }, 0.014);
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
        beam(b, pts[k], pts[k + 1], w[k], w[k], k === 2 ? tip : tentacle, { w1: w[k + 1], h1: w[k + 1], limb });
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
