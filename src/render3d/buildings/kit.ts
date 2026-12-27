/**
 * Building kit: shared primitives for the procedural 3D building generators.
 *
 * Everything is authored in a local lot frame (`Frame`): `u` runs across the lot, `v` points
 * toward the lot's street front, `y` is height above the lot base. The frame maps local
 * coordinates to world space with one of four 90° rotations, so a generator only describes
 * one canonical orientation.
 */
import type { DistrictArchTheme, Tile, StructureType } from '../../types.ts';
import type { TerrainMeshCache } from '../../render/terrainMesh.ts';
import { GeoBatch, RGB, V3, rgb, shade, mix } from '../geoKit.ts';
import { FLOOR_H, ELEV_UNIT, WATER_Y, hash01, isWaterTile } from '../coords3d.ts';
import { emitBroadleafTree, emitConifer, emitFarBroadleaf, emitFarConifer, seasonalLeafCol } from '../vegetation3d.ts';
import type { ChunkWorldView } from '../chunkTypes.ts';
import type { VisualDistrict } from './districtStyle.ts';
import { smokeTag } from '../smoke.ts';
import { AVIATION_BEACON_EMIS } from '../materials3d.ts';
import { perfOn } from '../perf/perfFlags.ts';
import { stratifiedIndex } from './spatialVariety.ts';

export { rgb, shade, mix, FLOOR_H, ELEV_UNIT, WATER_Y, hash01, isWaterTile };
export type { RGB, V3 };

export interface Batches {
  s: GeoBatch;
  e: GeoBatch;
  g: GeoBatch;
  m: GeoBatch;
  /** See-through light beams (see `ChunkBatches.beam`). */
  beam?: GeoBatch;
  /** Wind-animated fluttering flag cloth (see `ChunkBatches.flag`). */
  flag?: GeoBatch;
  /** Animated wind-sway urban & lot trees (`getTreeMaterial`) paired with far silhouettes. */
  treeNear?: GeoBatch;
  treeFar?: GeoBatch;
}

/* ------------------------------------------------------------------------------------------ */
/* Building LOD (see docs/perf/building_lod.md)                                                */
/* ------------------------------------------------------------------------------------------ */
/** True when this frame's batches carry near/far LOD children (renderer chunks; not tests/tools). */
export function hasLod(f: Frame): boolean {
  return f.b.s.lodFar !== null;
}

function lodScope(f: Frame, far: boolean, fn: () => void): void {
  const b = f.b;
  const ps = b.s.sink, pe = b.e.sink, pg = b.g.sink, pm = b.m.sink;
  b.s.sink = (far ? b.s.lodFar : b.s.lodNear) ?? ps;
  b.e.sink = (far ? b.e.lodFar : b.e.lodNear) ?? pe;
  b.g.sink = (far ? b.g.lodFar : b.g.lodNear) ?? pg;
  b.m.sink = (far ? b.m.lodFar : b.m.lodNear) ?? pm;
  try {
    fn();
  } finally {
    b.s.sink = ps;
    b.e.sink = pe;
    b.g.sink = pg;
    b.m.sink = pm;
  }
}

/**
 * Emits everything `fn` draws as NEAR-ONLY detail: hidden once the camera zooms out past BLDG_LOD_ZOOM.
 * Use for small things that are sub-pixel at city scale (roof clutter, lamps, bollards, mullions, sills,
 * chimneys...). Never use it for massing, roofs or anything that defines the silhouette or the night glow.
 * Without LOD batches (tests/tools) or inside another LOD scope it just runs `fn` into the current target.
 */
export function detail(f: Frame, fn: () => void): void {
  if (!hasLod(f) || f.b.s.sink) {
    fn();
    return;
  }
  lodScope(f, false, fn);
}

/**
 * Emits a FAR-ONLY substitute (shown only when zoomed out, e.g. merged window bands, cheap trees).
 * Skipped entirely when the chunk has no LOD batches, so it costs nothing in tests/tools.
 */
export function farOnly(f: Frame, fn: () => void): void {
  if (!hasLod(f) || f.b.s.sink) return;
  lodScope(f, true, fn);
}

/** Resolved architectural style family. */
export type Style = 'medieval' | 'classical' | 'brick' | 'glass' | 'pantheon';

/* ------------------------------------------------------------------------------------------ */
/* Palette                                                                                     */
/* ------------------------------------------------------------------------------------------ */
export const P = {
  bricks: ['#a4473a', '#b25a40', '#93402f', '#a35238', '#b8664a', '#9b4a3c', '#8a3a2e', '#b5774a'].map(rgb),
  brownstone: ['#7b4a36', '#6e4233', '#865440', '#5f3c30'].map(rgb),
  limestone: ['#d9cdb2', '#cfc1a2', '#e3d9c5', '#c6b694', '#d6c7a8'].map(rgb),
  stucco: ['#efe3c9', '#f1d9bb', '#e9d2ad', '#f4ebdc', '#e8c9a0', '#efe0d0'].map(rgb),
  concrete: ['#cbbfa8', '#bfb39d', '#d4c8b2', '#b4a790'].map(rgb),
  modern: ['#e9e8e4', '#d7d9db', '#c9ccd0', '#efece6'].map(rgb),
  marble: ['#f2efe7', '#ebe6da', '#f6f3ec'].map(rgb),
  paint: ['#c9b48a', '#9fb3a0', '#c08f6a', '#8fa6b8', '#d6c08f', '#b98b7a'].map(rgb),
  curtain: ['#6c8fb0', '#5a7fa3', '#7c9fbd', '#4d7096', '#6a8aa6', '#7fa3b6'].map(rgb),
  flatRoof: ['#a8a296', '#b4ad9f', '#9a958c', '#bdb4a2'].map(rgb),
  /** Varied flat-roof surfaces: gravel, pale tar, sun-bleached membrane, tan. */
  roofTones: ['#aaa597', '#b9b3a4', '#9c9a95', '#c2b8a2', '#a99d8a', '#b0aca4', '#c7bfae'].map(rgb),
  /** Pitched roof coverings: terracotta, rust, ochre clay, blue-grey slate. */
  roofTiles: ['#bf6a47', '#b05a3c', '#c97a52', '#a24d38', '#74808c', '#657484', '#8d6a52'].map(rgb),
  greenRoof: ['#6b9b47', '#5f9042', '#79a853', '#6a9450'].map(rgb),
  /** Old-town facades: ochre, sienna, cream and faded rose stucco (district identity). */
  oldTown: ['#e6c38f', '#d7a36d', '#efdab3', '#c98d5d', '#e2b98a', '#eed9bd', '#cf9a78', '#dcb47a'].map(rgb),
  /**
   * Old-town roof tiles: terracotta family only (no slate). The first five are the original near-identical batch;
   * the last three (sun-washed, deep-fired, pale clay) give a street of old roofs the patchy value range of real
   * tile (luma about 90 to 150 instead of 115 to 122), so a row no longer reads as one orange stamp.
   */
  oldTownRoof: ['#b8603f', '#a9553a', '#c46e48', '#9e4b34', '#b96a4a', '#cf8052', '#92473a', '#c58a5e'].map(rgb),
  terracotta: rgb('#b9603f'),
  terracottaDark: rgb('#9e4f35'),
  slate: rgb('#4f5862'),
  slateDark: rgb('#3e4650'),
  copper: rgb('#6ea594'),
  copperDark: rgb('#5a8c7d'),
  thatch: rgb('#a8874f'),
  timber: rgb('#4e3626'),
  wood: rgb('#7a5a3c'),
  woodLight: rgb('#9a7650'),
  gold: rgb('#d7b14a'),
  winDay: rgb('#2f3a48'),
  winDay2: rgb('#34404f'),
  shop: rgb('#3a4654'),
  door: rgb('#3b2c24'),
  asphalt: rgb('#4a4d52'),
  paving: rgb('#b9b3a6'),
  gravel: rgb('#c9bfa8'),
  lawn: rgb('#6aa448'),
  lawnDark: rgb('#5a9440'),
  hedge: rgb('#3f7c35'),
  water: rgb('#4fa9c9'),
  steel: rgb('#7d848c'),
  steelDark: rgb('#4c535b'),
  white: rgb('#f2f0ea'),
  hvac: rgb('#b9bcbf'),
  red: rgb('#b8382f'),
  yellow: rgb('#e2b23a'),
  awnings: ['#229a55', '#d63a30', '#2c63c4', '#ea7a1c', '#8c48ac', '#119c97'].map(rgb),
  containers: ['#b8442f', '#2f5f9c', '#d0822f', '#3d8a52', '#e0ddd5', '#2f8a8a', '#8c3a5a', '#c9b23a'].map(rgb),
  cars: ['#c43a31', '#e8e6e0', '#2f4a7a', '#3a3d42', '#c9a23a', '#6b7a8a', '#8a2f2f'].map(rgb),
};

/**
 * Terracotta roof tile for a lot: one tone of the old-town family per lot, spread so neighbouring lots never share
 * it (stratified lattice, like the wall and roof grade). Replaces the single `P.terracotta` on medieval / old-town
 * designs, which put six identical orange roofs in one street.
 */
export function terracottaRoof(lot: { tx: number; ty: number }, salt = 1229): RGB {
  return P.oldTownRoof[stratifiedIndex(lot.tx, lot.ty, P.oldTownRoof.length, salt)];
}

export function pick<T>(arr: T[], h: number): T {
  return arr[Math.min(arr.length - 1, Math.floor(h * arr.length))];
}

/* ------------------------------------------------------------------------------------------ */
/* City colour grade                                                                           */
/*                                                                                             */
/* Most designs are authored in cream, white, beige and grey, so from the play camera whole    */
/* blocks read as one pale mass. Every large pale surface that goes through `Frame` takes a    */
/* per-building hue: walls keep their value and gain a colour, flat roofs and lot pads get a   */
/* coloured covering. Colour only (no geometry), solid batch only (windows, glass and night    */
/* glow are untouched), saturated colours (brick, tile, copper, awnings) are left as authored. */
/* ------------------------------------------------------------------------------------------ */
/** Wall hues; the `null` slot keeps the authored cream / stone so streets still have a calm neighbour. */
const WALL_HUES: (RGB | null)[] = [
  rgb('#e8b866'), // honey
  rgb('#e08b6c'), // coral
  rgb('#94bb86'), // sage
  null,
  rgb('#86afd6'), // harbour blue
  rgb('#f0d16c'), // butter
  rgb('#cc7654'), // terracotta stucco
  rgb('#dc9c9a'), // rose
  rgb('#d99a4e'), // ochre
  rgb('#7fbcb4'), // verdigris render
];
const ROOF_HUES: RGB[] = ['#c0603f', '#54769c', '#77975f', '#3f9883', '#cfa35c', '#a9544e', '#9c8c7a', '#c27f3c'].map(rgb);
const GROUND_HUES: RGB[] = ['#b98a66', '#7ea454', '#c2a070', '#a97d68', '#8bab5c'].map(rgb);

type GradeRole = 'wall' | 'roof' | 'ground';

/** True for the pale, washed-out colours the grade may recolour (sRGB-ish value and relative chroma). */
function isPaleNeutral(c: RGB, minValue: number, maxChroma: number): boolean {
  const r = Math.sqrt(c[0]), g = Math.sqrt(c[1]), b = Math.sqrt(c[2]);
  const hi = Math.max(r, g, b), lo = Math.min(r, g, b);
  return hi > minValue && hi - lo < maxChroma * hi;
}

/** Above zero while a `keepColours` builder runs, so frames it creates itself (turned, lifted) are exempt too. */
let keeping = 0;

function gradeCol(cx: number, cz: number, col: RGB, role: GradeRole): RGB {
  if (keeping > 0) return col;
  const tx = Math.floor(cx), tz = Math.floor(cz);
  if (role === 'wall') {
    if (!isPaleNeutral(col, 0.62, 0.36)) return col;
    const hue = WALL_HUES[stratifiedIndex(tx, tz, WALL_HUES.length, 1201)];
    if (!hue) return col;
    // keep the authored value (a touch lower so white blocks stop glaring), move the hue
    const k = (lum(col) * 0.93) / lum(hue);
    return mix(col, [Math.min(1, hue[0] * k), Math.min(1, hue[1] * k), Math.min(1, hue[2] * k)], 0.8);
  }
  if (role === 'roof') {
    if (!isPaleNeutral(col, 0.4, 0.3)) return col;
    const hue = ROOF_HUES[stratifiedIndex(tx, tz, ROOF_HUES.length, 1202)];
    // lighter authored surfaces (field) stay lighter than darker ones (rim) on the same roof
    const k = Math.max(0.62, Math.min(1.14, Math.sqrt(lum(col) / 0.38)));
    return mix(col, shade(hue, k), 0.9);
  }
  if (!isPaleNeutral(col, 0.56, 0.34) || lum(col) > 0.72) return col; // painted lines stay white
  const hue = GROUND_HUES[stratifiedIndex(tx, tz, GROUND_HUES.length, 1203)];
  const k = Math.max(0.72, Math.min(1.08, Math.sqrt(lum(col) / 0.45)));
  return mix(col, shade(hue, k), 0.82);
}

/** Wraps a builder whose colours are part of its identity (famous buildings, wonders, white hospitals). */
export function keepColours(build: (lot: Lot) => void): (lot: Lot) => void {
  return (lot: Lot): void => {
    keeping++;
    try {
      build(lot);
    } finally {
      keeping--;
    }
  };
}

/** The city grade for a wall colour that will be emitted in pieces too small for `Frame` to recognise. */
export function cityWall(f: Frame, col: RGB): RGB {
  return f.plain ? col : gradeCol(f.cx, f.cz, col, 'wall');
}

/** The city grade for a roof lid that `Frame` does not see (metal slabs, hand-built fans). */
export function cityRoof(f: Frame, col: RGB): RGB {
  return f.plain ? col : gradeCol(f.cx, f.cz, col, 'roof');
}

/**
 * Lot pads and paving versus roofs, by the height of the plane above the lot. Role depends on the
 * plane and the colour only, never on the size of the piece: parts laid flush on one another in the
 * same colour must still match after grading, or they flicker against each other.
 */
function flatRole(topY: number): GradeRole {
  return topY < 0.07 ? 'ground' : 'roof';
}

/* ------------------------------------------------------------------------------------------ */
/* Frame                                                                                       */
/* ------------------------------------------------------------------------------------------ */
export class Frame {
  readonly Ux: number;
  readonly Uz: number;
  readonly Vx: number;
  readonly Vz: number;
  /** Set for lots that must keep their authored colours (building sites: bare concrete and earth). */
  plain = false;
  /** The solid batch or one of its LOD children (some details are written straight into those). */
  private isSolid(bat: GeoBatch): boolean {
    const s = this.b.s;
    return bat === s || bat === s.lodNear || bat === s.lodFar;
  }
  constructor(
    public readonly b: Batches,
    public readonly cx: number,
    public readonly cz: number,
    public readonly y0: number,
    public readonly rot: number
  ) {
    const r = ((rot % 4) + 4) % 4;
    // V = street-facing direction, U = perpendicular (right-handed).
    const V = [
      [0, 1],
      [1, 0],
      [0, -1],
      [-1, 0],
    ][r];
    const U = [
      [1, 0],
      [0, -1],
      [-1, 0],
      [0, 1],
    ][r];
    this.Ux = U[0];
    this.Uz = U[1];
    this.Vx = V[0];
    this.Vz = V[1];
  }
  get odd(): boolean {
    return (this.rot & 1) === 1;
  }
  p(u: number, y: number, v: number): V3 {
    return [this.cx + u * this.Ux + v * this.Vx, this.y0 + y, this.cz + u * this.Uz + v * this.Vz];
  }
  box(bat: GeoBatch, u: number, y: number, v: number, su: number, sy: number, sv: number, col: RGB, opts: { top?: RGB; noBottom?: boolean; e?: number; rotY?: number } = {}): void {
    const q = this.p(u, y, v);
    let side = col, top = opts.top;
    if (this.isSolid(bat) && !opts.e && !this.plain) {
      side = gradeCol(this.cx, this.cz, col, 'wall');
      top = gradeCol(this.cx, this.cz, top ?? col, flatRole(y + sy));
    }
    bat.box(q[0], q[1], q[2], this.odd ? sv : su, sy, this.odd ? su : sv, side, { noBottom: true, ...opts, top });
  }
  /** Box from local rect corners. */
  rbox(bat: GeoBatch, u0: number, v0: number, u1: number, v1: number, y: number, h: number, col: RGB, opts: { top?: RGB; e?: number } = {}): void {
    this.box(bat, (u0 + u1) / 2, y, (v0 + v1) / 2, Math.abs(u1 - u0), h, Math.abs(v1 - v0), col, opts);
  }
  gable(bat: GeoBatch, u: number, y: number, v: number, su: number, sv: number, h: number, col: RGB, ridgeU = true, overhang = 0.02): void {
    const q = this.p(u, y, v);
    bat.gableRoof(q[0], q[1], q[2], this.odd ? sv : su, this.odd ? su : sv, h, col, this.odd ? !ridgeU : ridgeU, overhang);
  }
  hip(bat: GeoBatch, u: number, y: number, v: number, su: number, sv: number, h: number, col: RGB): void {
    const q = this.p(u, y, v);
    bat.hipRoof(q[0], q[1], q[2], this.odd ? sv : su, this.odd ? su : sv, h, col);
  }
  cyl(bat: GeoBatch, u: number, y: number, v: number, r: number, h: number, col: RGB, seg = 8, topR = r, cap?: RGB, e = 0): void {
    const dst = bat.sink ?? bat;
    const start = dst.emis.length;
    const q = this.p(u, y, v);
    let side = col, top = cap;
    if (this.isSolid(bat) && !e && !this.plain) {
      side = gradeCol(this.cx, this.cz, col, 'wall');
      top = gradeCol(this.cx, this.cz, cap ?? col, flatRole(y + h));
    }
    bat.cylinder(q[0], q[1], q[2], r, h, side, seg, topR, top);
    if (e > 0) {
      for (let i = start; i < dst.emis.length; i++) dst.emis[i] = e;
      dst.useEmis = true;
    }
  }
  dome(bat: GeoBatch, u: number, y: number, v: number, r: number, col: RGB, seg = 10, rings = 4, hScale = 1, e = 0): void {
    const dst = bat.sink ?? bat;
    const start = dst.emis.length;
    const q = this.p(u, y, v);
    bat.dome(q[0], q[1], q[2], r, col, seg, rings, hScale);
    if (e > 0) {
      for (let i = start; i < dst.emis.length; i++) dst.emis[i] = e;
      dst.useEmis = true;
    }
  }
  quad(bat: GeoBatch, a: V3, b: V3, c: V3, d: V3, col: RGB, e = 0): void {
    if (this.isSolid(bat) && !e && !this.plain) {
      const yLo = Math.min(a[1], b[1], c[1], d[1]);
      const dy = Math.max(a[1], b[1], c[1], d[1]) - yLo;
      col = gradeCol(this.cx, this.cz, col, dy >= 0.004 ? 'wall' : flatRole(yLo));
    }
    bat.quad(this.p(a[0], a[1], a[2]), this.p(b[0], b[1], b[2]), this.p(c[0], c[1], c[2]), this.p(d[0], d[1], d[2]), col, e);
  }
  tri(bat: GeoBatch, a: V3, b: V3, c: V3, col: RGB, e = 0): void {
    bat.tri(this.p(a[0], a[1], a[2]), this.p(b[0], b[1], b[2]), this.p(c[0], c[1], c[2]), col, e);
  }
  /** Flat horizontal rect (upward facing) at height y. */
  flat(bat: GeoBatch, u0: number, v0: number, u1: number, v1: number, y: number, col: RGB, e = 0): void {
    this.quad(bat, [u0, y, v1], [u1, y, v1], [u1, y, v0], [u0, y, v0], col, e);
  }
  /**
   * Vertical face quad on the plane with outward normal (nu, nv) through (cu, cv),
   * spanning tangential offsets [t0, t1] and heights [y0, y1].
   */
  face(bat: GeoBatch, cu: number, cv: number, nu: number, nv: number, t0: number, t1: number, y0: number, y1: number, col: RGB, e = 0, off = 0): void {
    const tu = nv, tv = -nu;
    const bu = cu + nu * off, bv = cv + nv * off;
    this.quad(
      bat,
      [bu + tu * t0, y0, bv + tv * t0],
      [bu + tu * t1, y0, bv + tv * t1],
      [bu + tu * t1, y1, bv + tv * t1],
      [bu + tu * t0, y1, bv + tv * t0],
      col,
      e
    );
  }
  /** Gabled prism (triangular cross-section) running along u (extruded), apex height h. */
  prismU(bat: GeoBatch, u0: number, u1: number, v0: number, v1: number, y: number, h: number, col: RGB, end?: RGB): void {
    const vm = (v0 + v1) / 2;
    const ec = end ?? shade(col, 0.85);
    this.quad(bat, [u0, y, v1], [u1, y, v1], [u1, y + h, vm], [u0, y + h, vm], col);
    this.quad(bat, [u1, y, v0], [u0, y, v0], [u0, y + h, vm], [u1, y + h, vm], col);
    this.tri(bat, [u1, y, v1], [u1, y, v0], [u1, y + h, vm], ec);
    this.tri(bat, [u0, y, v0], [u0, y, v1], [u0, y + h, vm], ec);
  }
  /** Half-cylinder (barrel vault) with axis along u, spanning v0..v1, springing at y. */
  barrelU(bat: GeoBatch, u0: number, u1: number, v0: number, v1: number, y: number, rise: number, col: RGB, seg = 10, e = 0, endCol?: RGB): void {
    const vm = (v0 + v1) / 2, rv = (v1 - v0) / 2;
    const pt = (i: number): [number, number] => {
      const a = (i / seg) * Math.PI;
      return [vm + Math.cos(a) * rv, y + Math.sin(a) * rise];
    };
    for (let i = 0; i < seg; i++) {
      const [va, ya] = pt(i), [vb, yb] = pt(i + 1);
      this.quad(bat, [u0, ya, va], [u1, ya, va], [u1, yb, vb], [u0, yb, vb], col, e);
      if (endCol) {
        this.tri(bat, [u1, y, vm], [u1, yb, vb], [u1, ya, va], endCol, e);
        this.tri(bat, [u0, y, vm], [u0, ya, va], [u0, yb, vb], endCol, e);
      }
    }
  }
  /** Half-cylinder (barrel vault) with axis along v, spanning u0..u1, springing at y. */
  barrelV(bat: GeoBatch, u0: number, u1: number, v0: number, v1: number, y: number, rise: number, col: RGB, seg = 10, e = 0, endCol?: RGB): void {
    const um = (u0 + u1) / 2, ru = (u1 - u0) / 2;
    const pt = (i: number): [number, number] => {
      const a = (i / seg) * Math.PI;
      return [um + Math.cos(a) * ru, y + Math.sin(a) * rise];
    };
    for (let i = 0; i < seg; i++) {
      const [ua, ya] = pt(i), [ub, yb] = pt(i + 1);
      this.quad(bat, [ua, ya, v1], [ua, ya, v0], [ub, yb, v0], [ub, yb, v1], col, e);
      if (endCol) {
        this.tri(bat, [um, y, v1], [ua, ya, v1], [ub, yb, v1], endCol, e);
        this.tri(bat, [um, y, v0], [ub, yb, v0], [ua, ya, v0], endCol, e);
      }
    }
  }
  /** Horizontal cylinder along u (tanks, logs, blimps when capped by cones). */
  hcylU(bat: GeoBatch, u0: number, u1: number, v: number, yc: number, r: number, col: RGB, seg = 8, cap = true): void {
    for (let i = 0; i < seg; i++) {
      const a0 = (i / seg) * Math.PI * 2, a1 = ((i + 1) / seg) * Math.PI * 2;
      const va = v + Math.cos(a0) * r, ya = yc + Math.sin(a0) * r;
      const vb = v + Math.cos(a1) * r, yb = yc + Math.sin(a1) * r;
      this.quad(bat, [u0, ya, va], [u1, ya, va], [u1, yb, vb], [u0, yb, vb], col);
      if (cap) {
        this.tri(bat, [u1, yc, v], [u1, yb, vb], [u1, ya, va], shade(col, 0.9));
        this.tri(bat, [u0, yc, v], [u0, ya, va], [u0, yb, vb], shade(col, 0.9));
      }
    }
  }
  /** Horizontal cylinder along v (mirror of hcylU). */
  hcylV(bat: GeoBatch, v0: number, v1: number, u: number, yc: number, r: number, col: RGB, seg = 8, cap = true): void {
    for (let i = 0; i < seg; i++) {
      const a0 = (i / seg) * Math.PI * 2, a1 = ((i + 1) / seg) * Math.PI * 2;
      const ua = u + Math.cos(a0) * r, ya = yc + Math.sin(a0) * r;
      const ub = u + Math.cos(a1) * r, yb = yc + Math.sin(a1) * r;
      this.quad(bat, [ua, ya, v1], [ua, ya, v0], [ub, yb, v0], [ub, yb, v1], col);
      if (cap) {
        this.tri(bat, [u, yc, v1], [ub, yb, v1], [ua, ya, v1], shade(col, 0.9));
        this.tri(bat, [u, yc, v0], [ua, ya, v0], [ub, yb, v0], shade(col, 0.9));
      }
    }
  }
  /** Ellipsoid centred at (u, yc, v) with radii (ru, ry, rv). */
  ellipsoid(bat: GeoBatch, u: number, yc: number, v: number, ru: number, ry: number, rv: number, col: RGB, seg = 10, rings = 6, e = 0): void {
    const pt = (i: number, j: number): V3 => {
      const a = (i / seg) * Math.PI * 2, p = -Math.PI / 2 + (j / rings) * Math.PI;
      return [u + Math.cos(a) * Math.cos(p) * ru, yc + Math.sin(p) * ry, v + Math.sin(a) * Math.cos(p) * rv];
    };
    for (let j = 0; j < rings; j++) {
      for (let i = 0; i < seg; i++) {
        if (j === 0) this.tri(bat, pt(i, 0), pt(i, 1), pt(i + 1, 1), col, e);
        else if (j === rings - 1) this.tri(bat, pt(i, j), pt(i, j + 1), pt(i + 1, j), col, e);
        else this.quad(bat, pt(i, j), pt(i, j + 1), pt(i + 1, j + 1), pt(i + 1, j), col, e);
      }
    }
  }
  tree(u: number, v: number, s: number, h: number, conifer = false, y = 0): void {
    const q = this.p(u, y, v);
    const baseCol = pick(TREE_COLS, h);
    const col = conifer ? shade(baseCol, 0.8) : seasonalLeafCol(baseCol, lotSeasonNow, lotSnowyNow, Math.round(h * 97 + q[0] * 3 + q[2] * 5));
    emitUrbanTree(this, q[0], q[1], q[2], s, col, conifer, false);
  }
}

/** Emits a wind-swaying near tree (`treeNear`) paired with its far LOD silhouette (`treeFar`), preserving fallback for test batches. */
export function emitUrbanTree(
  f: Frame,
  x: number,
  y: number,
  z: number,
  s: number,
  col: RGB,
  conifer = false,
  lite = false
): void {
  const sb = f.b.s;
  const inFar = sb.sink !== null && sb.sink === sb.lodFar;
  const inDetail = sb.sink !== null && sb.sink === sb.lodNear;
  if (f.b.treeNear && f.b.treeFar) {
    if (!inFar) {
      if (conifer) emitConifer(f.b.treeNear, x, y, z, s, col, 1);
      else emitBroadleafTree(f.b.treeNear, x, y, z, s, col, lite, 1);
    }
    if (!inDetail) {
      if (conifer) emitFarConifer(f.b.treeFar, x, y, z, s, col);
      else emitFarBroadleaf(f.b.treeFar, x, y, z, s, col);
    }
    return;
  }
  const near = sb.lodNear && !sb.sink ? sb.lodNear : sb;
  if (conifer) emitConifer(near, x, y, z, s, col);
  else emitBroadleafTree(near, x, y, z, s, col, lite);
  if (near !== sb && sb.lodFar) {
    if (conifer) emitFarConifer(sb.lodFar, x, y, z, s, col);
    else emitFarBroadleaf(sb.lodFar, x, y, z, s, col);
  }
}

const TREE_COLS: RGB[] = [rgb('#3f8f35'), rgb('#4fa443'), rgb('#367f2f'), rgb('#5aae47'), rgb('#2f7a30')];

/* ------------------------------------------------------------------------------------------ */
/* Lot context                                                                                 */
/* ------------------------------------------------------------------------------------------ */
export interface Lot {
  t: Tile;
  st: StructureType;
  tx: number;
  ty: number;
  w: number;
  h: number;
  /** World-space Y base of the tile. */
  y0: number;
  /** Frame centred on the lot footprint, facing the street. */
  f: Frame;
  /** Half extents of the footprint in local u / v (after rotation). */
  hu: number;
  hv: number;
  style: Style;
  theme: DistrictArchTheme;
  level: number;
  density: number;
  era: number;
  /** Deterministic per-lot random. */
  r: (salt: number) => number;
  /** Set only while a hand-made picker chooses for a lot the catalog draw left over (see `scatteredLattice`). */
  lat?: readonly [number, number];
  tiles: Tile[][];
  state: ChunkWorldView;
  mesh?: TerrainMeshCache;
  /** Local directions (0=+v front, 1=+u right, 2=-v back, 3=-u left) that face water. */
  waterSides: boolean[];
  /** World directions (0=+Z, 1=+X, 2=-Z, 3=-X) that face water. */
  waterWorld: boolean[];
  /** Local directions (0=+v, 1=+u, 2=-v, 3=-u) connected to rail / el_rail. */
  railSides: boolean[];
  /** World directions (0=+Z, 1=+X, 2=-Z, 3=-X) connected to rail / el_rail. */
  railWorld: boolean[];
  /** Effective night lit probability (0 when unpowered/disconnected, else ~0.65..0.78). */
  lit: number;
  /** True when disconnected from road/jobs or blighted. */
  abandoned: boolean;
  /** True when HP is critically low. */
  damaged: boolean;
  /** True when tile is actively burning. */
  scorched: boolean;
  /** Civilization accent colour. */
  civCol: RGB;
  season: string;
  /** Render-only visual district (see districtStyle.ts); set by the registry dispatcher. */
  district?: VisualDistrict;
  /** True when the player explicitly chose a cardinal facing (`t.buildingRot !== undefined`). */
  userRotated?: boolean;
}

export const MARGIN = 0.06;

const ROADISH = new Set<string>(['road', 'pedestrian_street', 'roundabout', 'bridge', 'toll_booth', 'highway_ramp', 'drawbridge', 'gate']);

function isStreet(t: Tile | undefined): boolean {
  return !!t && (ROADISH.has(t.structure) || (!!t.roadStyle && t.structure === 'road'));
}

function isRailTile(t: Tile | undefined): boolean {
  return !!t && (t.structure === 'rail_track' || t.structure === 'rail_bridge' || t.elevatedDeck?.kind === 'el_rail');
}

/** World direction sides (0=+Z, 1=+X, 2=-Z, 3=-X) connected to rail_track / rail_bridge / el_rail. */
export function railWorldSides(tiles: Tile[][], tx: number, ty: number, w: number, h: number): boolean[] {
  const res = [false, false, false, false];
  const at = (x: number, y: number): Tile | undefined => tiles[y]?.[x];
  for (let i = 0; i < w; i++) {
    if (isRailTile(at(tx + i, ty + h))) res[0] = true;
    if (isRailTile(at(tx + i, ty - 1))) res[2] = true;
  }
  for (let j = 0; j < h; j++) {
    if (isRailTile(at(tx + w, ty + j))) res[1] = true;
    if (isRailTile(at(tx - 1, ty + j))) res[3] = true;
  }
  return res;
}

/**
 * A tile a surface rail line runs onto: track, rail bridge, el-rail, train station / Grand Central, rail depots,
 * a level crossing or a rail tunnel mouth. Interior tunnel tiles are underground, not surface track.
 */
export function isSurfaceRailTile(t: Tile | undefined): boolean {
  if (!t) return false;
  if (t.tunnelTube) return Boolean(t.tunnelTube.isPortal && t.tunnelTube.kind === 'rail');
  return (
    t.structure === 'rail_track' ||
    t.structure === 'rail_bridge' ||
    t.structure === 'train_station' ||
    t.structure === 'grand_central' ||
    t.structure === 'transit_depot' ||
    t.structure === 'freight_depot' ||
    Boolean(t.hasRailCrossing) ||
    t.elevatedDeck?.kind === 'el_rail'
  );
}

/** A tile on the subway side of a portal: subway tunnel, metro station or a (non-rail-mouth) tunnel tube. */
export function isSubwaySideTile(t: Tile | undefined): boolean {
  if (!t) return false;
  return Boolean(t.subwayTunnel || t.hasSubwayStation || t.structure === 'metro_station' || (t.tunnelTube && !isSurfaceRailTile(t)));
}

/** World sides (0=+Z, 1=+X, 2=-Z, 3=-X) of a 1x1 tile that touch surface rail / subway tiles. */
export function portalNeighbourSides(tiles: Tile[][], tx: number, ty: number): { rail: boolean[]; subway: boolean[] } {
  const at = (x: number, y: number): Tile | undefined => tiles[y]?.[x];
  const ns = [at(tx, ty + 1), at(tx + 1, ty), at(tx, ty - 1), at(tx - 1, ty)];
  return { rail: ns.map(isSurfaceRailTile), subway: ns.map(isSubwaySideTile) };
}

/**
 * Which world side (0=+Z, 1=+X, 2=-Z, 3=-X) a subway-to-surface portal opens towards, or -1 when no rail is adjacent
 * (caller keeps the street-facing frame). Pure. Rules, in order:
 *  1. only sides with surface rail;
 *  2. prefer a rail side whose opposite side is NOT rail (the portal is at the end of a line, not mid-line);
 *  3. drop rail sides that are themselves subway tiles, while another candidate remains;
 *  4. prefer a side whose opposite side is subway (open away from the subway, back to it);
 *  5. otherwise the first in order +Z, +X, -Z, -X.
 */
export function pickPortalRailDir(rail: readonly boolean[], subway: readonly boolean[]): number {
  let pool = [0, 1, 2, 3].filter((i) => rail[i]);
  if (pool.length === 0) return -1;
  const narrow = (pred: (i: number) => boolean): void => {
    const next = pool.filter(pred);
    if (next.length > 0) pool = next;
  };
  narrow((i) => !rail[(i + 2) % 4]);
  narrow((i) => !subway[i]);
  narrow((i) => Boolean(subway[(i + 2) % 4]));
  return pool[0];
}

/** Checks cardinal neighbors matching a predicate in local frame order [0=+v, 1=+u, 2=-v, 3=-u]. */
export function neighborLocalSides(
  tiles: Tile[][],
  tx: number,
  ty: number,
  w: number,
  h: number,
  rot: number,
  pred: (t: Tile) => boolean
): boolean[] {
  const world = [false, false, false, false];
  const at = (x: number, y: number): Tile | undefined => tiles[y]?.[x];
  for (let i = 0; i < w; i++) {
    const s = at(tx + i, ty + h); if (s && pred(s)) world[0] = true;
    const n = at(tx + i, ty - 1); if (n && pred(n)) world[2] = true;
  }
  for (let j = 0; j < h; j++) {
    const e = at(tx + w, ty + j); if (e && pred(e)) world[1] = true;
    const wT = at(tx - 1, ty + j); if (wT && pred(wT)) world[3] = true;
  }
  return localSides(world, rot);
}

/** Creates a re-oriented Frame (and matching swapped hu/hv) facing a chosen world direction (0=+Z, 1=+X, 2=-Z, 3=-X). */
export function orientedFrame(lot: Lot, worldRot: number): { f: Frame; hu: number; hv: number; waterSides: boolean[]; railSides: boolean[] } {
  const f = new Frame(lot.f.b, lot.f.cx, lot.f.cz, lot.f.y0, worldRot);
  return {
    f,
    hu: f.odd ? lot.h / 2 : lot.w / 2,
    hv: f.odd ? lot.w / 2 : lot.h / 2,
    waterSides: localSides(lot.waterWorld, worldRot),
    railSides: localSides(lot.railWorld, worldRot),
  };
}

/** Weathers/darkens a colour when a lot is abandoned, damaged, or scorched. */
export function weatherCol(lot: Pick<Lot, 'abandoned' | 'damaged' | 'scorched'>, col: RGB): RGB {
  if (lot.scorched) return mix(col, rgb('#292421'), 0.56);
  if (lot.abandoned || lot.damaged) return mix(col, rgb('#5c564e'), 0.42);
  return col;
}

/** World direction index (0=+Z, 1=+X, 2=-Z, 3=-X) of the side with the most street frontage. */
export function frontRot(tiles: Tile[][], tx: number, ty: number, w: number, h: number): number {
  const count = [0, 0, 0, 0];
  const at = (x: number, y: number): Tile | undefined => tiles[y]?.[x];
  for (let i = 0; i < w; i++) {
    if (isStreet(at(tx + i, ty + h))) count[0]++;
    if (isStreet(at(tx + i, ty - 1))) count[2]++;
  }
  for (let j = 0; j < h; j++) {
    if (isStreet(at(tx + w, ty + j))) count[1]++;
    if (isStreet(at(tx - 1, ty + j))) count[3]++;
  }
  let best = 0;
  // Prefer camera-facing sides (0, 1) on ties.
  for (const d of [0, 1, 2, 3]) if (count[d] > count[best]) best = d;
  if (count[best] === 0) return Math.floor(hash01(tx, ty, 71) * 2);
  return best;
}

/** How far past each end of a lot `streetRun` looks (kept inside the chunk signature's NEIGHBOURHOOD_HALO). */
export const STREET_RUN_REACH = 6;

/**
 * Length of the straight street running past world side `d` (0=+Z, 1=+X, 2=-Z, 3=-X) of a lot: the street tiles
 * beside the lot plus the unbroken run beyond each end, at most `reach` tiles each way. A through road scores high, a
 * short side street low, which tells the main street from the side street on a corner lot (there is no road class in
 * tile state to ask instead).
 */
export function streetRun(tiles: Tile[][], tx: number, ty: number, w: number, h: number, d: number, reach = STREET_RUN_REACH): number {
  const alongX = d === 0 || d === 2;
  const fixed = d === 0 ? ty + h : d === 2 ? ty - 1 : d === 1 ? tx + w : tx - 1;
  const a0 = alongX ? tx : ty, n = alongX ? w : h;
  const at = (a: number): Tile | undefined => (alongX ? tiles[fixed]?.[a] : tiles[a]?.[fixed]);
  let run = 0;
  for (let a = a0; a < a0 + n; a++) if (isStreet(at(a))) run++;
  for (let k = 1; k <= reach && isStreet(at(a0 - k)); k++) run++;
  for (let k = 0; k < reach && isStreet(at(a0 + n + k)); k++) run++;
  return run;
}

/** World direction sides (0=+Z,1=+X,2=-Z,3=-X) that border water. */
export function waterWorldSides(tiles: Tile[][], tx: number, ty: number, w: number, h: number): boolean[] {
  const res = [false, false, false, false];
  const at = (x: number, y: number): Tile | undefined => tiles[y]?.[x];
  for (let i = 0; i < w; i++) {
    if (isWaterTile(at(tx + i, ty + h))) res[0] = true;
    if (isWaterTile(at(tx + i, ty - 1))) res[2] = true;
  }
  for (let j = 0; j < h; j++) {
    if (isWaterTile(at(tx + w, ty + j))) res[1] = true;
    if (isWaterTile(at(tx - 1, ty + j))) res[3] = true;
  }
  return res;
}

/** Converts world-side flags into local-frame side flags (0=+v,1=+u,2=-v,3=-u). */
export function localSides(world: boolean[], rot: number): boolean[] {
  // Local front (+v) = world dir rot; local +u = world dir (rot + 3) % 4 ... derive from Frame vectors.
  const dirOf = (x: number, z: number): number => (z > 0 ? 0 : x > 0 ? 1 : z < 0 ? 2 : 3);
  const f = new Frame({} as Batches, 0, 0, 0, rot);
  return [
    world[dirOf(f.Vx, f.Vz)],
    world[dirOf(f.Ux, f.Uz)],
    world[dirOf(-f.Vx, -f.Vz)],
    world[dirOf(-f.Ux, -f.Uz)],
  ];
}

export function resolveStyle(theme: DistrictArchTheme, era: number): Style {
  switch (theme) {
    case 'classical_mediterranean':
      return 'classical';
    case 'brick_art_deco':
      return 'brick';
    case 'glass_metropolis':
      return 'glass';
    case 'living_pantheon':
      return 'pantheon';
    case 'nyc_brownstone':
      return 'brick';
    case 'parisian_haussmann':
      return 'classical';
    case 'tokyo_modern':
      return 'glass';
    case 'nordic_timber':
      return 'medieval';
    case 'london_victorian':
      return 'brick';
    case 'venetian_waterfront':
      return 'classical';
    case 'neo_seoul_cyberpunk':
      return 'glass';
    case 'hong_kong_kowloon':
      return 'glass';
    case 'chicago_prairie':
      return 'brick';
    case 'gulf_arabesque':
      return 'glass';
    case 'latin_colonial':
      return 'classical';
    case 'dutch_canal':
      return 'brick';
    case 'ottoman_bosphorus':
      return 'classical';
    default:
      if (era <= 2) return 'medieval';
      if (era === 3) return 'classical';
      if (era === 4) return 'brick';
      return 'glass';
  }
}

/** Local side unit vectors: 0=+v, 1=+u, 2=-v, 3=-u. */
export const SIDE_N: [number, number][] = [
  [0, 1],
  [1, 0],
  [0, -1],
  [-1, 0],
];

/* ------------------------------------------------------------------------------------------ */
/* Windows & facades                                                                           */
/* ------------------------------------------------------------------------------------------ */
export interface WinOpts {
  bays?: number;
  /** fraction of bay width that is glass */
  wFrac?: number;
  /** window height (world units) */
  winH?: number;
  col?: RGB;
  lit?: number;
  frame?: RGB | null;
  /** pairs of windows merged into one strip (reduces triangles) */
  strip?: boolean;
  /** Route panes into the glossy glass batch (curtain walls). */
  glass?: boolean;
  /** Per-row day colour (curtain-wall sky gradient). */
  rowCol?: (r: number, rows: number) => RGB;
  /** Shopfront mode: bright warm night glow. */
  warm?: boolean;
  /** Continuous sill / lintel strip under every row (trim colour). */
  sill?: RGB | null;
  /** Force the whole-floor-lit behaviour off (e.g. civic arches). */
  noFloors?: boolean;
  /** Office use: more floors lit at night, cooler lit palette. */
  office?: boolean;
  /** Continuous lintel strip above every row (trim colour). */
  lintel?: RGB | null;
  /** Thin vertical sash mullion down the middle of wide panes. */
  mullion?: RGB | null;
  /**
   * Near-only window dressing on low-rise walls. 'frame': surround, projecting sill, glazing bars. 'charm' adds
   * shutters or flower boxes on some buildings. Default: 'charm' ('frame' for office and whole-floor glazing);
   * glass, shop and high rows are never dressed. `frame` sets the surround colour (null: no surround).
   */
  dress?: 'none' | 'frame' | 'charm';
  /** Tangent span along the face that stays undressed (a door stands there). */
  skip?: [number, number];
}

/** Day-time window glass: slightly reflective blue. */
export const WIN_DAY = rgb('#4a5a6a');
const WIN_DAY_ALT = rgb('#56697c');
/** Night window palette (warm / cool mix, see ref4). */
const LIT_PAL: [RGB, number][] = [
  [rgb('#ffcf7a'), 0.45],
  [rgb('#ffe9b8'), 0.7],
  [rgb('#9fd0ff'), 0.85],
  [rgb('#ffb060'), 1.0],
];
const SHOP_LIT = rgb('#ffd890');
const LIT_PAL_OFFICE: [RGB, number][] = [
  [rgb('#e4f0ff'), 0.4],
  [rgb('#fff0cc'), 0.7],
  [rgb('#ffd890'), 1.0],
];
function litColor(h: number, office = false): RGB {
  const pal = office ? LIT_PAL_OFFICE : LIT_PAL;
  for (const [c, w] of pal) if (h < w) return c;
  return pal[0][0];
}

/**
 * `wideCalm` far-LOD window cell (world units along the facade). At zoom 0.55 a bay (~0.1) is ~1.3 px wide and a floor
 * (FLOOR_H 0.105) is ~1.7 px tall, so the per-pane / per-floor far bands alternate lit-unlit-lit at the pixel pitch and
 * crawl when the camera pans. The calm far LOD groups `WIDE_CELL_ROWS` floors and ~`WIDE_CELL_W` (0.4, ~5 px) of facade into one cell,
 * which draws one coverage-matched band (a pitch of >= 3 px that MSAA can resolve) instead.
 */
export const WIDE_CELL_W = 0.4;
export const WIDE_CELL_ROWS = 3;

/** One window pane as the far LOD sees it: lit state, colour and emissive tag. */
export interface FarPane {
  lit: boolean;
  col: RGB;
  e: number;
}

/**
 * Pure grouping of a facade's panes (`panes[row][bay]`) into far-LOD cells. Each cell reports its pane rectangle,
 * the lit share (drives the stacked lit / unlit bands, so the day colour and night glow averages are kept) and the mean
 * lit colour / emissive tag (the mean of values inside one emissive band stays inside that band).
 */
export interface FarCell {
  r0: number; r1: number; i0: number; i1: number;
  litShare: number;
  litCol: RGB;
  litE: number;
}
export function groupFarCells(panes: readonly (readonly FarPane[])[], cellBays: number, cellRows = WIDE_CELL_ROWS): FarCell[] {
  const out: FarCell[] = [];
  const rows = panes.length;
  for (let r0 = 0; r0 < rows; r0 += cellRows) {
    const r1 = Math.min(rows - 1, r0 + cellRows - 1);
    const bays = panes[r0].length;
    for (let i0 = 0; i0 < bays; i0 += cellBays) {
      const i1 = Math.min(bays - 1, i0 + cellBays - 1);
      let n = 0, L = 0, cr = 0, cg = 0, cb = 0, ce = 0;
      for (let r = r0; r <= r1; r++) {
        for (let i = i0; i <= i1; i++) {
          n++;
          const p = panes[r][i];
          if (!p.lit) continue;
          L++;
          cr += p.col[0]; cg += p.col[1]; cb += p.col[2];
          ce += p.e;
        }
      }
      out.push({ r0, r1, i0, i1, litShare: n ? L / n : 0, litCol: L ? [cr / L, cg / L, cb / L] : [0, 0, 0], litE: L ? ce / L : 0 });
    }
  }
  return out;
}

/* Window dressing (near-only): surrounds, sills, glazing bars, shutters, flower boxes. */
const DRESS_TOP = 0.66;
/** Walls and colonnades longer than this are monuments: they carry themselves without small trim. */
const DRESS_SPAN = 1.5;
/** Per-lot ceiling in dressing quads, so a long low hall cannot run away with the triangle budget. */
const DRESS_BUDGET = 160;
const dressSpent = new WeakMap<Frame, number>();
const FRAME_CREAM = rgb('#e9e0cc');
const FRAME_DULL = rgb('#b3ab9c');
const SILL_STONE = rgb('#dccfb4');
const SHUTTER_COLS: RGB[] = ['#3f6b52', '#44698f', '#8f3b31', '#6f7f4e', '#6a4a35', '#2f6f74'].map(rgb);
const FLOWER_BOX = rgb('#8a5a3c');
const FLOWER_LEAF = rgb('#5d8a43');
const BLOOM_COLS: RGB[] = ['#d9546b', '#f0c24a', '#e9e4f0', '#c86fb0', '#e8743c'].map(rgb);

/** Near-only detail that also stays out of the far list when the caller is already building a far stand-in. */
function nearOnly(f: Frame, fn: () => void): void {
  if (f.b.s.sink && f.b.s.sink === f.b.s.lodFar) return;
  detail(f, fn);
}

/** Runs `fn` with the city colour grade off: trim keeps the colour it was given (pale frames must not turn wall-coloured). */
function ungraded(f: Frame, fn: () => void): void {
  const was = f.plain;
  f.plain = true;
  fn();
  f.plain = was;
}

/** Projecting sill or hood: one sloped face from the wall at `yIn` out to `d` at `yOut`, so its top catches the light. */
function lip(f: Frame, bat: GeoBatch, cu: number, cv: number, nu: number, nv: number, t0: number, t1: number, yIn: number, yOut: number, d: number, col: RGB): void {
  const tu = nv, tv = -nu;
  const at = (t: number, o: number, y: number): V3 => [cu + nu * o + tu * t, y, cv + nv * o + tv * t];
  f.quad(bat, at(t0, d, yOut), at(t1, d, yOut), at(t1, 0, yIn), at(t0, 0, yIn), col);
}

/** One stable look per building (from its position), so every face and floor of it agrees. */
function lotLook(f: Frame, salt: number): number {
  return hash01(Math.round(f.cx * 4), Math.round(f.cz * 4), salt);
}

/**
 * Grid of windows on a rectangular face of a box spanning local rect, at the given row bottoms.
 * side: 0 front(+v), 1 right(+u), 2 back(-v), 3 left(-u).
 * Daytime: uniform reflective panes separated by wall piers (no speckle), optional sill line.
 * Night: whole floors lit / dark per building, warm + cool mix, per-pane variation inside a floor.
 */
export function windowRows(
  f: Frame,
  u0: number,
  v0: number,
  u1: number,
  v1: number,
  side: number,
  rowYs: number[],
  seed: number,
  o: WinOpts = {}
): void {
  const [nu, nv] = SIDE_N[side];
  const width = side === 0 || side === 2 ? u1 - u0 : v1 - v0;
  const cu = side === 1 ? u1 : side === 3 ? u0 : (u0 + u1) / 2;
  const cv = side === 0 ? v1 : side === 2 ? v0 : (v0 + v1) / 2;
  const bays = Math.max(1, o.bays ?? Math.round(width / 0.1));
  const bw = width / bays;
  const hw = (bw * (o.wFrac ?? 0.62)) / 2;
  const wh = o.winH ?? FLOOR_H * 0.62;
  const lit = o.lit ?? 0.65;
  const base = o.col ?? WIN_DAY;
  const k = Math.min(1, lit / 0.7);
  const rows = rowYs.length;
  // LOD: per-pane quads, sills, lintels and mullions are near-only; the far LOD gets one band per run of
  // equally-lit panes (coverage-matched height so day colour and night glow keep their average).
  const lod = hasLod(f) && !f.b.s.sink;
  const eBat = lod ? f.b.e.lodNear! : f.b.e;
  const sBat = o.glass ? eBat : lod ? f.b.s.lodNear! : f.b.s;
  const trimBat = lod ? f.b.s.lodNear! : f.b.s;
  const eFar = lod ? f.b.e.lodFar! : null;
  const sFar = lod ? (o.glass ? f.b.e.lodFar! : f.b.s.lodFar!) : null;
  // wideCalm: far bands are built per cell after the row loop instead of per run (see WIDE_CELL_W)
  const calm = !!sFar && perfOn('wideCalm');
  const farPanes: FarPane[][] = [];
  const farDay: RGB[] = [];
  // dressing plan: low rows of solid-walled buildings only; never written into a far stand-in
  let dressed = o.dress !== 'none' && !o.glass && !o.warm && rows > 0 && hw >= 0.012 && wh >= 0.026 && width <= DRESS_SPAN
    && !(f.b.s.sink && f.b.s.sink === f.b.s.lodFar);
  let gap = 0.05;
  if (dressed) {
    for (let r = 0; r < rows; r++) {
      if (rowYs[r] > DRESS_TOP) dressed = false;
      for (let q = r + 1; q < rows; q++) gap = Math.min(gap, Math.abs(rowYs[q] - rowYs[r]) - wh);
    }
  }
  const look = dressed ? lotLook(f, 1601) : 0;
  const charm = (o.dress ?? (o.office || o.noFloors ? 'frame' : 'charm')) === 'charm';
  const room = bw / 2 - hw;
  const padX = Math.max(0, Math.min(0.0055, room - 0.001));
  const frameCol = o.frame === null ? null : o.frame ?? (lit > 0 ? FRAME_CREAM : FRAME_DULL);
  const sillCol = lit > 0 ? SILL_STONE : FRAME_DULL;
  const shutterW = Math.min(room - 0.0015, hw * 0.75);
  const shutters = charm && look >= 0.46 && look < 0.66 && shutterW >= 0.0065;
  const boxes = charm && look >= 0.66 && look < 0.84;
  const hoods = look >= 0.84 && !o.lintel && gap >= 0.018;
  const mullionBar = hw > 0.022 && look < 0.2 && !(o.mullion && hw > 0.065);
  const transomBar = wh >= 0.045 && look >= 0.2 && look < 0.34;
  const dressWindow = (c: number, r: number, i: number, y: number): void => {
    if (o.skip && c + hw + padX > o.skip[0] && c - hw - padX < o.skip[1]) return;
    const used = dressSpent.get(f) ?? 0;
    if (used >= DRESS_BUDGET) return;
    let spent = 0;
    const half = Math.min(hw + padX + 0.002, bw / 2 - 0.0008);
    // a sloped lintel over the pane: sloped, so it cannot fight the flat doors and panes callers lay across these walls
    if (frameCol && !shutters) {
      if (!o.lintel && !hoods && gap >= 0.012) spent++, lip(f, trimBat, cu, cv, nu, nv, c - half, c + half, y + wh + 0.0065, y + wh + 0.001, 0.0048, frameCol);
    }
    const flowers = boxes && y < 0.34 && gap >= 0.016 && hash01(seed + i * 11 + side, r * 5 + 1, 1602) < 0.5;
    if (flowers) {
      spent += 2;
      const top = hash01(seed + i * 3, side * 5 + r, 1603);
      f.face(trimBat, cu, cv, nu, nv, c - hw, c + hw, y - 0.0125, y - 0.001, FLOWER_BOX, 0, 0.0115);
      lip(f, trimBat, cu, cv, nu, nv, c - hw, c + hw, y + 0.0035, y - 0.001, 0.0115, top < 0.4 ? FLOWER_LEAF : pick(BLOOM_COLS, (top - 0.4) / 0.6));
    } else if (!o.sill && gap >= 0.012) {
      spent++;
      lip(f, trimBat, cu, cv, nu, nv, c - half, c + half, y - 0.0005, y - 0.006, 0.0085, sillCol);
    }
    if (hoods) spent++, lip(f, trimBat, cu, cv, nu, nv, c - half, c + half, y + wh + 0.0095, y + wh + 0.0035, 0.009, sillCol);
    const bar = frameCol ?? sillCol;
    if (mullionBar) spent++, f.face(trimBat, cu, cv, nu, nv, c - 0.0022, c + 0.0022, y, y + wh, bar, 0, 0.0052);
    if (transomBar) spent++, f.face(trimBat, cu, cv, nu, nv, c - hw, c + hw, y + wh * 0.66, y + wh * 0.66 + 0.0042, bar, 0, 0.0052);
    if (shutters) {
      spent += 2;
      const col = pick(SHUTTER_COLS, lotLook(f, 1604));
      f.face(trimBat, cu, cv, nu, nv, c - hw - shutterW - 0.0006, c - hw - 0.0006, y, y + wh, col, 0, 0.0046);
      f.face(trimBat, cu, cv, nu, nv, c + hw + 0.0006, c + hw + shutterW + 0.0006, y, y + wh, col, 0, 0.0046);
    }
    dressSpent.set(f, used + spent);
  };
  for (let r = 0; r < rows; r++) {
    const y = rowYs[r];
    // Floor-level lighting mode (side independent so a whole floor lights up around the tower).
    // Coherent floors: active floors stay well lit (office 72%, residential 62%), a healthy share of
    // fully-lit floors keep late-shift glow past midnight (baseE > 0.78 -> shader retains 65%), and
    // quiet floors keep a low baseline so powered buildings never turn into black monoliths at night.
    const fk = hash01(seed * 3 + r * 7, 55, 733);
    let p = 0;
    if (lit > 0) {
      if (o.noFloors) p = Math.min(1, lit * 0.88);
      else if (!o.office && rows <= 2) {
        p = hash01(seed * 5 + r * 13, 31, 707) < 0.36 ? 1 : Math.max(0.58, Math.min(0.9, lit * 0.88));
      } else if (hash01(seed * 5 + r * 13, 31, 707) < Math.min(0.32, (o.office ? 2.6 : 2.2) / Math.max(rows, 8))) p = 1;
      else if (fk < (o.office ? 0.72 : 0.62) * k) p = 0.85;
      else p = Math.min(0.35, 0.24 * k);
    }
    const fcol = litColor(hash01(seed + r * 5, 77, 811), o.office);
    const dayRow = o.rowCol ? o.rowCol(r, rows) : shade(base, 0.94 + 0.12 * (rows > 1 ? r / (rows - 1) : 0.5));
    if (o.sill) {
      f.face(trimBat, cu, cv, nu, nv, -width / 2 + 0.004, width / 2 - 0.004, y - 0.007, y + 0.0005, o.sill, 0, 0.0055);
    }
    if (o.lintel) {
      f.face(trimBat, cu, cv, nu, nv, -width / 2 + 0.004, width / 2 - 0.004, y + wh + 0.0005, y + wh + 0.0085, o.lintel, 0, 0.0055);
    }
    const rowPanes: FarPane[] = [];
    if (calm) { farPanes.push(rowPanes); farDay.push(dayRow); }
    // far-LOD run state
    let runLit = false, runN = 0, runC0 = 0, runE = 0;
    let runCol: RGB = dayRow;
    const flush = (): void => {
      if (runN === 0 || !sFar || !eFar) return;
      const c1 = runC0 + (runN - 1) * bw;
      const span = c1 - runC0 + 2 * hw;
      const hh = (wh * Math.min(1, (runN * 2 * hw) / span)) / 2;
      const ym = y + wh / 2;
      if (runLit) f.face(eFar, cu, cv, nu, nv, runC0 - hw, c1 + hw, ym - hh, ym + hh, runCol, runE / runN, 0.004);
      else f.face(sFar, cu, cv, nu, nv, runC0 - hw, c1 + hw, ym - hh, ym + hh, runCol, 0, 0.004);
      runN = 0;
    };
    for (let i = 0; i < bays; i++) {
      const c = -width / 2 + (i + 0.5) * bw;
      const hh = hash01(seed + side * 131 + i * 17, r * 29 + 7, 911);
      const isLit = hh < p;
      const alt = hash01(seed + i * 3 + side, r * 11 + 3, 1201) > 0.94;
      const day = alt ? WIN_DAY_ALT : dayRow;
      let col: RGB = day, e = 0;
      if (isLit) {
        let lc: RGB = o.warm ? SHOP_LIT : fcol;
        if (!o.warm && hash01(seed + i * 7, r + side * 13, 409) > 0.8) lc = litColor(hash01(seed + i, r * 3 + side, 613), o.office);
        const paneHash = hash01(seed + i * 5, r + side * 19, 421);
        const baseE = p === 1 ? 0.8 + paneHash * 0.06 : 0.42 + paneHash * 0.3;
        e = o.warm ? 2.68 : o.office ? 0.12 + baseE * 0.1 : baseE;
        col = mix(day, lc, 0.1);
        f.face(eBat, cu, cv, nu, nv, c - hw, c + hw, y, y + wh, col, e, 0.004);
      } else {
        f.face(sBat, cu, cv, nu, nv, c - hw, c + hw, y, y + wh, day, 0, 0.004);
      }
      if (calm) rowPanes.push({ lit: isLit, col, e });
      if (o.mullion && hw > 0.065) f.face(trimBat, cu, cv, nu, nv, c - 0.0022, c + 0.0022, y, y + wh, o.mullion, 0, 0.0052);
      if (dressed) ungraded(f, () => dressWindow(c, r, i, y));
      if (sFar && !calm) {
        if (runN > 0 && runLit !== isLit) flush();
        if (runN === 0) {
          runLit = isLit;
          runC0 = c;
          runE = 0;
          runCol = isLit ? col : dayRow;
        }
        runN++;
        runE += e;
      }
    }
    if (!calm) flush();
  }
  if (calm && eFar && sFar) {
    const cellBays = Math.max(1, Math.round(WIDE_CELL_W / bw));
    for (const c of groupFarCells(farPanes, cellBays)) {
      const nR = c.r1 - c.r0 + 1;
      const nB = c.i1 - c.i0 + 1;
      const t0 = -width / 2 + (c.i0 + 0.5) * bw - hw;
      const t1 = -width / 2 + (c.i1 + 0.5) * bw + hw;
      // coverage-matched band: the glass area of the cell's panes, centred on the cell
      const fill = (nB * 2 * hw) / (t1 - t0);
      const yLo = rowYs[c.r0], yHi = rowYs[c.r1] + wh;
      const hb = Math.min(yHi - yLo, nR * wh * fill);
      const ym = (yLo + yHi) / 2;
      let dr = 0, dg = 0, db = 0;
      for (let r = c.r0; r <= c.r1; r++) { dr += farDay[r][0]; dg += farDay[r][1]; db += farDay[r][2]; }
      const dayC: RGB = [dr / nR, dg / nR, db / nR];
      // lit share in quarters: whole cells are one face, only genuinely mixed cells stack a lit and an unlit band
      const share = Math.round(c.litShare * 4) / 4;
      const litH = hb * share;
      const base = ym - hb / 2;
      if (hb - litH > 1e-5) f.face(sFar, cu, cv, nu, nv, t0, t1, base, base + hb - litH, dayC, 0, 0.004);
      if (litH > 1e-5) f.face(eFar, cu, cv, nu, nv, t0, t1, base + hb - litH, base + hb, c.litCol, c.litE, 0.004);
    }
  }
}

/** Window rows on all four faces of a rect. */
export function windowsAround(f: Frame, u0: number, v0: number, u1: number, v1: number, rowYs: number[], seed: number, o: WinOpts = {}, sides = [0, 1, 2, 3]): void {
  for (const s of sides) windowRows(f, u0, v0, u1, v1, s, rowYs, seed, o);
}

export function rowYs(yStart: number, floors: number, floorH = FLOOR_H, sill = 0.025): number[] {
  const out: number[] = [];
  for (let i = 0; i < floors; i++) out.push(yStart + i * floorH + sill);
  return out;
}

/** Thin horizontal band around a rect (cornice / string course). */
export function band(f: Frame, u0: number, v0: number, u1: number, v1: number, y: number, h: number, out: number, col: RGB): void {
  f.rbox(f.b.s, u0 - out, v0 - out, u1 + out, v1 + out, y, h, col);
}

/** Vertical wall quad from local (ua,va) to (ub,vb); outward normal is the left-hand side of the travel direction. */
function wallQuad(f: Frame, bat: GeoBatch, ua: number, va: number, ub: number, vb: number, y0: number, y1: number, col: RGB): void {
  f.quad(bat, [ua, y0, va], [ub, y0, vb], [ub, y1, vb], [ua, y1, va], col);
}

/* Trim shared by the roof, rooftop and prop helpers. All of it is near-only LOD detail. */

/** `detail()` for added trim: draws nothing inside a far-only scope, where `detail()` itself would write the far list. */
function trim(f: Frame, fn: () => void): void {
  const s = f.b.s;
  if (s.sink !== null && s.sink === s.lodFar) return;
  detail(f, fn);
}

const EDGE_CREAM = rgb('#f1e8d4');
/** A lit stone edge tone for `col`: paler, but still dark on burnt or abandoned fabric. */
function litEdge(col: RGB, k = 0.5): RGB {
  return mix(col, EDGE_CREAM, Math.min(k, lum(col) * 2.5));
}

/** Quad in lot coordinates written straight to the batch, so the city grade leaves a trim colour alone. */
function rawQuad(f: Frame, bat: GeoBatch, a: V3, b: V3, c: V3, d: V3, col: RGB): void {
  bat.quad(f.p(a[0], a[1], a[2]), f.p(b[0], b[1], b[2]), f.p(c[0], c[1], c[2]), f.p(d[0], d[1], d[2]), col);
}

/**
 * Ungraded version of `Frame.face`: a solid-batch quad standing `off` proud of the wall plane through (cu, cv).
 * `offTop` tilts it, so a small decal can never be flush with something a design drew at the same depth.
 */
function rawFace(f: Frame, cu: number, cv: number, nu: number, nv: number, t0: number, t1: number, y0: number, y1: number, col: RGB, off: number, offTop = off): void {
  const bu = cu + nu * off, bv = cv + nv * off;
  const tu = cu + nu * offTop, tv = cv + nv * offTop;
  rawQuad(f, f.b.s, [bu + nv * t0, y0, bv - nu * t0], [bu + nv * t1, y0, bv - nu * t1], [tu + nv * t1, y1, tv - nu * t1], [tu + nv * t0, y1, tv - nu * t0], col);
}

/** Ungraded solid box from local rect corners (no bottom face). */
function rawBox(f: Frame, u0: number, v0: number, u1: number, v1: number, y: number, h: number, col: RGB): void {
  const q = f.p((u0 + u1) / 2, y, (v0 + v1) / 2);
  const su = Math.abs(u1 - u0), sv = Math.abs(v1 - v0);
  f.b.s.box(q[0], q[1], q[2], f.odd ? sv : su, h, f.odd ? su : sv, col, { noBottom: true });
}

/**
 * Raised band around a rect, `th` wide inward: outer face, mitred top and (with `inner`) the inner face. No overlaps.
 * `yIn` drops the inner edge of the top, so a chamfered coping needs no inner face. The outer face leans out by
 * `flare` at the top, so it is never flush with a wall or sign that a design stands on the same line.
 */
function edgeRing(f: Frame, u0: number, v0: number, u1: number, v1: number, y0: number, y1: number, th: number, col: RGB, inner = true, yIn = y1, flare = 0.0028): void {
  const s = f.b.s;
  const a = u0 + th, b = u1 - th, c = v0 + th, d = v1 - th;
  if (b <= a || d <= c) return;
  const wall = (ua: number, va: number, ub: number, vb: number): void => rawQuad(f, s, [ua, y0, va], [ub, y0, vb], [ub, y1, vb], [ua, y1, va], col);
  // the outer faces lean out to the (slightly wider) top rect
  const x0 = u0 - flare, x1 = u1 + flare, z0 = v0 - flare, z1 = v1 + flare;
  const lean = (p: [number, number], q: [number, number], pt: [number, number], qt: [number, number]): void => rawQuad(f, s, [p[0], y0, p[1]], [q[0], y0, q[1]], [qt[0], y1, qt[1]], [pt[0], y1, pt[1]], col);
  lean([u0, v1], [u1, v1], [x0, z1], [x1, z1]);
  lean([u1, v1], [u1, v0], [x1, z1], [x1, z0]);
  lean([u1, v0], [u0, v0], [x1, z0], [x0, z0]);
  lean([u0, v0], [u0, v1], [x0, z0], [x0, z1]);
  if (inner) {
    wall(b, d, a, d);
    wall(a, d, a, c);
    wall(a, c, b, c);
    wall(b, c, b, d);
  }
  rawQuad(f, s, [x0, y1, z1], [x1, y1, z1], [b, yIn, d], [a, yIn, d], col);
  rawQuad(f, s, [x1, y1, z1], [x1, y1, z0], [b, yIn, c], [b, yIn, d], col);
  rawQuad(f, s, [x1, y1, z0], [x0, y1, z0], [a, yIn, c], [b, yIn, c], col);
  rawQuad(f, s, [x0, y1, z0], [x0, y1, z1], [a, yIn, d], [a, yIn, c], col);
}

/**
 * Parapet walls around the roof edge. Emits only the visible skin (outer wall, inner wall, coping top):
 * 12 quads instead of four overlapping boxes whose end faces and corner overlaps were buried.
 */
export function parapet(f: Frame, u0: number, v0: number, u1: number, v1: number, y: number, h: number, th: number, col: RGB): void {
  const s = f.b.s;
  const y1 = y + h;
  // outer skin
  wallQuad(f, s, u0, v1, u1, v1, y, y1, col);
  wallQuad(f, s, u1, v1, u1, v0, y, y1, col);
  wallQuad(f, s, u1, v0, u0, v0, y, y1, col);
  wallQuad(f, s, u0, v0, u0, v1, y, y1, col);
  // inner skin (faces the roof)
  const iu0 = u0 + th, iu1 = u1 - th, iv0 = v0 + th, iv1 = v1 - th;
  if (iu1 > iu0 && iv1 > iv0) {
    wallQuad(f, s, iu1, iv1, iu0, iv1, y, y1, col);
    wallQuad(f, s, iu0, iv1, iu0, iv0, y, y1, col);
    wallQuad(f, s, iu0, iv0, iu1, iv0, y, y1, col);
    wallQuad(f, s, iu1, iv0, iu1, iv1, y, y1, col);
  }
  // coping
  f.flat(s, u0, v1 - th, u1, v1, y1, col);
  f.flat(s, u0, v0, u1, v0 + th, y1, col);
  f.flat(s, u0, v0 + th, u0 + th, v1 - th, y1, col);
  f.flat(s, u1 - th, v0 + th, u1, v1 - th, y1, col);
  // pale stone coping with a lit edge, standing on the wall (flush with it, so abutting parapets never overlap)
  if (h >= 0.012) trim(f, () => edgeRing(f, u0, v0, u1, v1, y1, y1 + 0.0064, th, litEdge(cityWall(f, col)), false, y1 + 0.0003));
}

/**
 * Slim pilaster standing proud of a wall. Only the three exposed faces are emitted (the back face is
 * inside the wall; the top is optional because a projecting cornice normally buries it).
 * (cu, cv) is the wall point at tangent 0, (nu, nv) the outward normal, `c` the tangent offset.
 */
function pier(f: Frame, bat: GeoBatch, cu: number, cv: number, nu: number, nv: number, c: number, tw: number, y: number, h: number, depth: number, col: RGB, top: boolean): void {
  const tu = nv, tv = -nu;
  const wu = cu + tu * c, wv = cv + tv * c;
  const hw = tw / 2;
  const nearL: [number, number] = [wu - tu * hw, wv - tv * hw], nearR: [number, number] = [wu + tu * hw, wv + tv * hw];
  const farL: [number, number] = [nearL[0] + nu * depth, nearL[1] + nv * depth], farR: [number, number] = [nearR[0] + nu * depth, nearR[1] + nv * depth];
  const y1 = y + h;
  wallQuad(f, bat, farL[0], farL[1], farR[0], farR[1], y, y1, col); // front
  wallQuad(f, bat, farR[0], farR[1], nearR[0], nearR[1], y, y1, col); // +T side
  wallQuad(f, bat, nearL[0], nearL[1], farL[0], farL[1], y, y1, col); // -T side
  if (top) {
    f.quad(bat, [nearL[0], y1, nearL[1]], [farL[0], y1, farL[1]], [farR[0], y1, farR[1]], [nearR[0], y1, nearR[1]], col);
  }
}

export interface BlockStyle {
  wall: RGB;
  trim: RGB;
  roof: RGB;
  win?: RGB;
  bayW?: number;
  wFrac?: number;
  winH?: number;
  shop?: boolean;
  awning?: RGB | null;
  /** Local side indices [0=+v, 1=+u, 2=-v, 3=-u] for shop awnings (default [0]). */
  awningSides?: number[];
  /** Local side indices [0=+v, 1=+u, 2=-v, 3=-u] for multi-unit shopfronts when shopUnits is true. */
  shopSides?: number[];
  cornice?: boolean;
  parapet?: boolean;
  bands?: boolean;
  lit?: number;
  floorH?: number;
  /** Faces to skip windows on (e.g. party walls). */
  blind?: number[];
  /** Vertical piers between bays (Art Deco). */
  piers?: boolean;
  /** Board up ground-floor windows/doors (abandoned/damaged). */
  boarded?: boolean;
  /** Office use (night lighting). */
  office?: boolean;
  /** Draw a street entrance door + canopy on non-shop blocks (default true). */
  entrance?: boolean;
  /** Auto rooftop clutter (HVAC, bulkhead, tanks, green roof) on flat roofs (default true). */
  clutter?: boolean;
  /** AD5: split the front (+v) shopfront into independently coloured units (fascia boards, awnings). */
  shopUnits?: boolean;
  /** Era (1..5) for era-appropriate rooftop life. */
  era?: number;
  /** Style family for rooftop life selection. */
  style?: Style;
  /** Building use class for rooftop life selection. */
  use?: 'residential' | 'commercial' | 'office' | 'industrial';
  /** Preserve exact legacy roof clutter (used for pinned brick_art_deco level-3 silhouettes). */
  legacyClutter?: boolean;
  /** False keeps a block's wall as one box (no darker ground-storey course); pinned silhouettes and stacked tiers use it. */
  baseCourse?: boolean;
  /** Override top cornice projection distance (defaults to 0.026 if wspan > 0.4 else 0.016). */
  corniceOut?: number;
  /** Set to 'none' to skip window framing/shutters and wall trim (keeps secondary annexes and tiny buildings lean). */
  dress?: 'none';
}

/** Linear luminance of an RGB triple. */
export function lum(c: RGB): number {
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
}

/**
 * Flat roofs read as near-black slabs from the iso camera when authored in slate. Replace any
 * dark roof colour with a deterministic lighter gravel / pale tar tone (keeps weathering tint).
 */
export function lightRoof(roof: RGB, seed: number): RGB {
  if (lum(roof) >= 0.2) return roof;
  const base = P.roofTones[Math.floor(hash01(seed, 71, 5) * P.roofTones.length) % P.roofTones.length];
  // inherit abandoned/scorched darkening from the source colour (very dark => weathered)
  return lum(roof) < 0.04 ? mix(base, roof, 0.55) : base;
}

const ROOF_TAR = rgb('#6f6a64');
const ROOF_GRAVEL = rgb('#8a8178');
const ROOF_GREEN = rgb('#5f7d4a');
const COPING_PALE = rgb('#e2d4c7');

/**
 * Per-lot flat-roof surface so the skyline stops reading as one cream mass: tar ~39%, gravel ~28%,
 * green (sedum) ~17%, pale membrane ~17% (the 35/25/15/15 target renormalised without terracotta, which is
 * pitched-roof only). Keyed on the lot centre so every wing of one building shares a surface. Roofs the
 * caller authored with an intentional hue (copper, teal, green) are left alone; scorched/abandoned dark
 * tones keep their weathering.
 */
export function variedFlatRoof(f: Frame, roof: RGB, seed: number): RGB {
  const sat = Math.max(roof[0], roof[1], roof[2]) - Math.min(roof[0], roof[1], roof[2]);
  if (sat > 0.16 || lum(roof) < 0.04) return lightRoof(roof, seed);
  const k = hash01(Math.round(f.cx * 4), Math.round(f.cz * 4), 331);
  const jit = 0.94 + hash01(Math.round(f.cx * 4), Math.round(f.cz * 4), 332) * 0.12;
  if (k < 0.39) return shade(ROOF_TAR, jit);
  if (k < 0.67) return shade(ROOF_GRAVEL, jit);
  if (k < 0.84) return shade(ROOF_GREEN, jit);
  return lightRoof(roof, seed);
}

const BASE_COURSE = rgb('#4a3a30');

/** Ground-storey wall: light walls drop further (linear x0.72), dark ones less (x0.80), so no base is a black band. */
export function baseStoreyCol(wall: RGB): RGB {
  const t = Math.max(0, Math.min(1, (lum(wall) - 0.1) / 0.4));
  return shade(wall, 0.8 - 0.08 * t);
}

const DOOR_COLS: RGB[] = ['#2f5d45', '#7a2a2a', '#273a5c', '#5b3a22', '#2f6f74', '#6d3b57', '#8a5a30'].map(rgb);
const PIPE_COLS: RGB[] = ['#4a4f55', '#59877a', '#6b4636'].map(rgb);

/** A door step: riser and tread standing `d` out from the wall point (cu, cv). */
function step(f: Frame, cu: number, cv: number, nu: number, nv: number, hw: number, y0: number, y1: number, d: number, col: RGB): void {
  f.face(f.b.s, cu, cv, nu, nv, -hw, hw, y0, y1, col, 0, d);
  const tu = nv, tv = -nu;
  const at = (t: number, o: number): V3 => [cu + nu * o + tu * t, y1, cv + nv * o + tv * t];
  f.quad(f.b.s, at(-hw, d), at(hw, d), at(hw, 0), at(-hw, 0), shade(col, 1.08));
}

/** Corner quoins or pilaster strips and a downpipe, so side and back walls are not bare slabs. */
function wallTrim(f: Frame, u0: number, v0: number, u1: number, v1: number, sides: number[], y0: number, y1: number, st: BlockStyle, foot: number): void {
  const s = f.b.s;
  if (y1 - y0 < 0.04) return;
  const kind = lotLook(f, 1611);
  const stone = mix(st.trim, FRAME_CREAM, lum(st.wall) > 0.55 ? 0.1 : 0.55);
  const col = lum(st.wall) > 0.55 ? shade(stone, 0.86) : stone;
  // the pier between the last window and the corner sets how wide a corner stone may be
  const margin = (width: number): number => {
    const bw = width / Math.max(1, Math.round(width / (st.bayW ?? 0.1)));
    return Math.min(0.018, (bw * (1 - (st.wFrac ?? 0.62))) / 2 - 0.001);
  };
  const pipeSide = lotLook(f, 1612) < 0.5 ? 1 : 3;
  for (const d of sides) {
    const [nu, nv] = SIDE_N[d];
    const cu = d === 1 ? u1 : d === 3 ? u0 : (u0 + u1) / 2;
    const cv = d === 0 ? v1 : d === 2 ? v0 : (v0 + v1) / 2;
    const width = d === 0 || d === 2 ? u1 - u0 : v1 - v0;
    const qw = margin(width);
    const end = width / 2 - 0.001;
    if (qw >= 0.007 && kind < 0.55) {
      for (const k of [-1, 1]) {
        const strip = (a: number, b: number, w: number, c: RGB): void =>
          f.face(s, cu, cv, nu, nv, k < 0 ? -end : end - w, k < 0 ? -end + w : end, a, b, c, 0, 0.0062);
        if (kind < 0.3) {
          for (let n = 0, yy = y0 + 0.004; yy + 0.026 <= y1; yy += 0.05, n++) strip(yy, yy + 0.03, n % 2 ? qw * 0.66 : qw, col);
        } else {
          strip(y0, y1 - 0.012, Math.min(qw, 0.012), col);
          strip(y1 - 0.012, y1 - 0.0001, qw, shade(col, 1.06));
        }
      }
    }
    if (d === pipeSide && width > 0.2) {
      const t = end - Math.max(qw, 0.008) - 0.008;
      const pipe = pick(PIPE_COLS, lotLook(f, 1613));
      const dir = lotLook(f, 1614) < 0.5 ? -1 : 1;
      // in front of the 0.007 wall stripes many designs run round the building, so the two never share a plane
      f.face(s, cu, cv, nu, nv, dir * t - 0.0028, dir * t + 0.0028, foot, y1 - 0.014, pipe, 0, 0.0085);
      f.face(s, cu, cv, nu, nv, dir * t - 0.006, dir * t + 0.006, y1 - 0.014, y1 - 0.001, shade(pipe, 0.85), 0, 0.0088);
    }
  }
}

/**
 * Masonry block with windows on all faces, base plinth, optional ground-floor shops,
 * string course, cornice and parapet. Returns roof height (local y).
 */
export function windowedBlock(f: Frame, u0: number, v0: number, u1: number, v1: number, y: number, floors: number, st: BlockStyle, seed: number): number {
  const fh = st.floorH ?? FLOOR_H;
  const gH = st.shop ? fh * 1.5 : fh;
  const H = gH + (floors - 1) * fh + 0.025;
  const s = f.b.s;
  const blind = st.blind ?? [];
  const b0 = blind.includes(0), b1 = blind.includes(1), b2 = blind.includes(2), b3 = blind.includes(3);
  const ex = (blindSide: boolean, out: number): number => (blindSide ? 0.002 : out);
  cullBuriedClutter(f, u0, v0, u1, v1, y, y + H);
  const roofCol = variedFlatRoof(f, st.roof, seed);
  // darker tar edge, lighter gravel/membrane field inset within the coping (reads as a real roof, not a slab)
  if (st.bands !== false && st.baseCourse !== false && floors > 2 && !st.boarded && !st.legacyClutter && y < 0.03) {
    // (only a block that stands on the lot: a tier set on a podium has no ground storey. Pinned brick_art_deco level-3
    // silhouettes, legacyClutter, keep their single wall box: their vertex counts are a guard)
    // base / shaft: the ground storey wall is a step deeper than the floors above, up to the underside of the string
    // course (which hides the joint). The block stands on a base instead of just starting at the pavement, and a
    // pale or dark wall keeps a value step between its lit and shaded planes at street level.
    const yJoin = y + gH - 0.012;
    // shade the GRADED wall and draw it ungraded: grading an already-darkened pale wall would drop it under the
    // pale-neutral threshold and leave the base a different hue from the floors above it.
    const baseCol = baseStoreyCol(cityWall(f, st.wall));
    const wasPlain = f.plain;
    f.plain = true;
    // recessed 2.5 mm: a neighbouring block that shares this wall plane (wings, towers set in a podium) keeps winning
    // the overlap, so a base of a different colour never flickers against it (the T5-01 coplanar rule).
    const rc = 0.0025;
    f.rbox(s, u0 + rc, v0 + rc, u1 - rc, v1 - rc, y, yJoin - y, baseCol, { top: baseCol });
    f.plain = wasPlain;
    f.rbox(s, u0, v0, u1, v1, yJoin, y + H - yJoin, st.wall, { top: shade(roofCol, 0.8) });
  } else {
    f.rbox(s, u0, v0, u1, v1, y, H, st.wall, { top: shade(roofCol, 0.8) });
  }
  if (u1 - u0 > 0.16 && v1 - v0 > 0.16) f.flat(s, u0 + 0.026, v0 + 0.026, u1 - 0.026, v1 - 0.026, y + H + 0.0012, roofCol);
  // base course / plinth (0.002 on blind party walls so proud of wall without colliding with neighbour)
  const plinthH = st.shop ? 0.04 : 0.028;
  const plinthCol = st.shop ? mix(st.trim, BASE_COURSE, 0.7) : shade(st.trim, 0.86);
  f.rbox(s, u0 - ex(b3, 0.006), v0 - ex(b2, 0.006), u1 + ex(b1, 0.006), v1 + ex(b0, 0.006), y, plinthH, plinthCol);
  const sides = [0, 1, 2, 3].filter((d) => !blind.includes(d));
  const wspan = Math.max(u1 - u0, v1 - v0);
  const sill = shade(st.trim, 1.02);
  const wo: WinOpts = {
    wFrac: st.wFrac ?? 0.62,
    winH: st.winH ?? fh * 0.62,
    col: st.win,
    lit: st.lit,
    sill,
    lintel: shade(st.trim, 0.94),
    mullion: shade(st.trim, 0.9),
    office: st.office,
  };
  const shopLit = st.lit === 0 ? 0 : Math.min(0.95, (st.lit ?? 0.65) + 0.2);
  const shopSides = st.shopSides ?? (st.awningSides ? [0, ...st.awningSides] : [0]);
  // low-rise walls get dressed windows; homes and old-town masonry may also get shutters or flower boxes
  const lowRise = floors <= 5 && !st.boarded && y + H <= 0.72;
  const homely = st.use === 'residential' || (!st.use && !st.office && (st.style === 'medieval' || st.style === 'classical' || st.style === 'brick'));
  wo.dress = st.dress === 'none' || !lowRise ? 'none' : homely ? 'charm' : 'frame';
  wo.frame = lum(st.wall) > 0.55 ? shade(mix(st.trim, BASE_COURSE, 0.5), 0.95) : mix(st.trim, FRAME_CREAM, 0.6);
  // doors: front entrance on non-shop blocks and a plain back door (their ground windows stay undressed)
  const hasDoor = !st.shop && !st.boarded && st.entrance !== false && u1 - u0 > 0.2;
  const doorU = (u0 + u1) / 2 + ((hash01(seed, 91, 3) - 0.5) * (u1 - u0)) * 0.3;
  const backU = (u0 + u1) / 2 + ((hash01(seed, 94, 3) - 0.5) * (u1 - u0)) * 0.5;
  const doorW = 0.034;
  for (const d of sides) {
    const width = d === 0 || d === 2 ? u1 - u0 : v1 - v0;
    const bays = Math.max(1, Math.round(width / (st.bayW ?? 0.1)));
    if (st.shop && st.shopUnits && shopSides.includes(d) && (d === 0 || d === 1 || d === 3) && width > 0.3) {
      const t0 = d === 0 ? u0 + 0.01 : v0 + 0.01;
      const t1 = d === 0 ? u1 - 0.01 : v1 - 0.01;
      const edge = d === 0 ? v1 : d === 1 ? u1 : u0;
      const fOut = d === 0 ? ex(b0, 0.012) : d === 1 ? ex(b1, 0.012) : ex(b3, 0.012);
      shopfrontUnits(f, t0, t1, edge, y, gH, seed + 5 + (d === 0 ? 0 : d * 97), {
        side: d,
        lit: st.lit ?? 0.65,
        boarded: st.boarded,
        awnings: true,
        fasciaOut: fOut,
      });
    } else if (st.shop && (d === 0 || d === 1 || width > 0.5)) {
      windowRows(f, u0, v0, u1, v1, d, [y + plinthH + 0.004], seed + 5, {
        bays: Math.max(1, Math.round(width / 0.2)),
        wFrac: 0.8,
        winH: gH * 0.5,
        col: st.boarded ? shade(P.wood, 0.82) : st.awning ? mix(rgb('#566a80'), st.awning, 0.18) : rgb('#566a80'),
        lit: st.boarded ? 0 : shopLit,
        warm: true,
        noFloors: true,
      });
    } else {
      const gWinH = Math.min(wo.winH ?? fh * 0.62, Math.max(0.02, gH - plinthH - 0.014));
      const at = d === 0 ? doorU - (u0 + u1) / 2 : d === 2 ? (u0 + u1) / 2 - backU : null;
      windowRows(f, u0, v0, u1, v1, d, [y + plinthH + 0.004], seed + 5, {
        ...wo,
        winH: gWinH,
        sill: null,
        bays,
        lit: st.boarded ? 0 : wo.lit,
        skip: hasDoor && at !== null ? [at - doorW - 0.012, at + doorW + 0.012] : undefined,
      });
    }
    if (st.boarded) {
      const [nu, nv] = SIDE_N[d];
      const cu = d === 1 ? u1 : d === 3 ? u0 : (u0 + u1) / 2;
      const cv = d === 0 ? v1 : d === 2 ? v0 : (v0 + v1) / 2;
      f.face(s, cu, cv, nu, nv, -width * 0.34, width * 0.34, y + 0.05, y + 0.065, P.wood, 0, 0.007);
      f.face(s, cu, cv, nu, nv, -width * 0.3, width * 0.3, y + 0.085, y + 0.1, shade(P.wood, 0.88), 0, 0.007);
    }
    windowRows(f, u0, v0, u1, v1, d, rowYs(y + gH, floors - 1, fh), seed, { ...wo, bays, lit: st.boarded ? 0 : wo.lit });
    if ((st.piers || floors >= 6) && !st.boarded) {
      const [nu, nv] = SIDE_N[d];
      const cu = d === 1 ? u1 : d === 3 ? u0 : (u0 + u1) / 2;
      const cv = d === 0 ? v1 : d === 2 ? v0 : (v0 + v1) / 2;
      const bw = width / bays;
      // slim trim-coloured pier on bay boundaries + corner pilasters for narrow facades
      const pierCol = shade(st.trim, 0.97);
      const pierH = H - gH - 0.02;
      if (pierH > 0.015) detail(f, () => {
        if (st.piers && width > 0.16) {
          for (const c of [-width / 2 + 0.014, width / 2 - 0.014]) {
            pier(f, s, cu, cv, nu, nv, c, 0.012, y + gH, pierH, 0.01, pierCol, st.cornice === false);
          }
        }
        const step = bays >= 4 ? 3 : st.piers && bays >= 2 ? 1 : 99;
        for (let i = step; i < bays; i += step) {
          const c = -width / 2 + i * bw;
          pier(f, s, cu, cv, nu, nv, c, 0.016, y + gH, pierH, 0.01, pierCol, st.cornice === false);
        }
      });
    }
  }
  if (st.shop && st.awning && !st.boarded) {
    const ay = y + plinthH + gH * 0.5 + 0.012;
    for (const side of st.awningSides ?? [0]) {
      if (blind.includes(side)) continue;
      const sideW = side === 0 || side === 2 ? u1 - u0 : v1 - v0;
      if (shopSides.includes(side) && (side === 0 || side === 1 || side === 3) && st.shopUnits && sideW > 0.3) continue; // per-unit awnings already drawn
      if (side === 0) awning(f, 0, u0 + 0.025, u1 - 0.025, v1, ay, 0.05, st.awning, 0.024);
      else if (side === 1) awning(f, 1, v0 + 0.025, v1 - 0.025, u1, ay, 0.05, st.awning, 0.024);
      else if (side === 2) awning(f, 2, u0 + 0.025, u1 - 0.025, v0, ay, 0.05, st.awning, 0.024);
      else awning(f, 3, v0 + 0.025, v1 - 0.025, u0, ay, 0.05, st.awning, 0.024);
    }
  }
  if (st.bands !== false && floors > 1) {
    // shop-sign / string course on top of ground floor (coloured fascia on awning'd storefronts)
    const outB = 0.012;
    const fascia = st.shop && st.awning && !st.boarded ? mix(shade(st.awning, 0.78), st.trim, 0.25) : st.trim;
    // wing blocks (blind party sides) sit 0.0016 proud so abutting fascia ledges never share a coplanar top
    f.rbox(s, u0 - ex(b3, outB), v0 - ex(b2, outB), u1 + ex(b1, outB), v1 + ex(b0, outB), y + gH - 0.012, blind.length > 0 ? 0.0236 : 0.022, fascia);
  }
  if (hasDoor && !b0) {
    // street entrance: painted door with fanlight and stone surround, steps and a flat canopy on slim posts
    nearOnly(f, () => {
      const eu = doorU, dw = doorW, dy = y + plinthH, top = dy + 0.058;
      ungraded(f, () => {
        const stone = mix(st.trim, FRAME_CREAM, 0.6);
        f.face(s, eu, v1, 0, 1, -dw, dw, dy, top, pick(DOOR_COLS, hash01(seed, 93, 3)), 0, 0.0065);
        f.face(s, eu, v1, 0, 1, -0.0012, 0.0012, dy, top - 0.015, BASE_COURSE, 0, 0.0082);
        f.face(s, eu, v1, 0, 1, -dw * 0.7, dw * 0.7, top - 0.0125, top - 0.003, shade(WIN_DAY, 1.2), 0, 0.0098);
        for (const k of [-1, 1]) f.face(s, eu, v1, 0, 1, Math.min(k * dw, k * (dw + 0.006)), Math.max(k * dw, k * (dw + 0.006)), dy, top, stone, 0, 0.0065);
        f.face(s, eu, v1, 0, 1, -dw - 0.006, dw + 0.006, top, top + 0.004, stone, 0, 0.0065);
      });
      f.rbox(s, eu - dw - 0.01, v1, eu + dw + 0.01, v1 + 0.034, dy + 0.062, 0.008, shade(st.trim, 1.04));
      f.rbox(s, eu - dw - 0.012, v1 + 0.002, eu - dw - 0.0065, v1 + 0.0056, dy, 0.062, shade(st.trim, 0.9));
      f.rbox(s, eu + dw + 0.0065, v1 + 0.002, eu + dw + 0.012, v1 + 0.0056, dy, 0.062, shade(st.trim, 0.9));
      // two steps up: outer faces and treads only (nothing lies on the wall plane)
      step(f, eu, v1, 0, 1, dw + 0.016, y, y + 0.0095, 0.0265, shade(st.trim, 0.84));
      step(f, eu, v1, 0, 1, dw + 0.004, y + 0.0095, y + plinthH - 0.0045, 0.0158, shade(st.trim, 0.96));
    });
  }
  if (hasDoor && !b2 && lowRise) {
    nearOnly(f, () => ungraded(f, () => {
      const dy = y + plinthH;
      f.face(s, backU, v0, 0, -1, -0.024, 0.024, dy, dy + 0.052, pick(DOOR_COLS, hash01(seed, 98, 3)), 0, 0.0065);
      f.face(s, backU, v0, 0, -1, -0.03, 0.03, dy + 0.052, dy + 0.058, SILL_STONE, 0, 0.0078);
      step(f, backU, v0, 0, -1, 0.032, y, y + plinthH - 0.0045, 0.012, shade(SILL_STONE, 0.82));
    }));
  }
  if (st.dress !== 'none' && lowRise && !st.piers && u1 - u0 > 0.2 && v1 - v0 > 0.2) {
    nearOnly(f, () => ungraded(f, () => wallTrim(f, u0, v0, u1, v1, sides, y + (st.shop ? gH + 0.012 : plinthH), y + H - 0.056, st, y + plinthH)));
  }
  if (st.cornice !== false) {
    // projecting two-part cornice, lighter than wall
    const o1 = st.corniceOut ?? (wspan > 0.4 ? 0.026 : 0.016);
    const corn = mix(st.trim, rgb('#e8dcc0'), 0.5);
    f.rbox(s, u0 - ex(b3, o1 * 0.55), v0 - ex(b2, o1 * 0.55), u1 + ex(b1, o1 * 0.55), v1 + ex(b0, o1 * 0.55), y + H - 0.052, 0.018, shade(corn, 0.92));
    f.rbox(s, u0 - ex(b3, o1), v0 - ex(b2, o1), u1 + ex(b1, o1), v1 + ex(b0, o1), y + H - 0.034, 0.03, corn);
    if (floors > 9) {
      // double-tier cornice on towers: second string course at ~60% height
      const ty = y + gH + Math.floor((floors - 1) * 0.6) * fh - 0.008;
      f.rbox(s, u0 - ex(b3, 0.03), v0 - ex(b2, 0.03), u1 + ex(b1, 0.03), v1 + ex(b0, 0.03), ty, 0.025, corn);
    }
  }
  if (st.clutter !== false && st.parapet !== false && (st.clutter === true || st.cornice !== false) && !st.boarded && u1 - u0 > 0.22 && v1 - v0 > 0.22) {
    if (st.legacyClutter) {
      if (hash01(seed, 95, 6) < 0.7) {
        roofClutter(f, u0, v0, u1, v1, y + H, seed * 7 + 3, { green: floors <= 7 && hash01(seed, 96, 6) < 0.3, tank: hash01(seed, 97, 6) < 0.25, wall: st.wall, legacy: true, use: st.use ?? (st.office ? 'office' : st.shop ? 'commercial' : 'residential') });
      }
    } else {
      const use = st.use ?? (st.office ? 'office' : st.shop ? 'commercial' : 'residential');
      roofClutter(f, u0, v0, u1, v1, y + H, seed * 7 + 3, {
        green: floors <= 7 && hash01(seed, 96, 6) < 0.24,
        tank: hash01(seed, 97, 6) < 0.22,
        wall: st.wall,
        lit: st.boarded ? 0 : st.lit,
        boarded: st.boarded,
        era: st.era,
        style: st.style,
        use,
        floors,
      });
    }
  }
  if (st.parapet !== false) {
    const pc = mix(shade(st.trim, 1.08), COPING_PALE, 0.55); // pale coping keeps the roofline edge readable against darker fields
    parapet(f, u0 - ex(b3, 0.004), v0 - ex(b2, 0.004), u1 + ex(b1, 0.004), v1 + ex(b0, 0.004), y + H, 0.016, 0.02, pc);
  }
  return y + H;
}

/* ------------------------------------------------------------------------------------------ */
/* Roof furniture                                                                              */
/* ------------------------------------------------------------------------------------------ */
/** Red aviation beacon colour (emissive 1.0). */
export const BEACON = rgb('#ff5a3c');

/** Rooftop mast with an emissive aviation beacon. */
export function beacon(f: Frame, u: number, v: number, y: number, mast = 0.05): void {
  detail(f, () => f.cyl(f.b.m, u, y, v, 0.005, mast, P.steel, 5, 0.002));
  f.box(f.b.e, u, y + mast, v, 0.02, 0.02, 0.02, BEACON, { e: AVIATION_BEACON_EMIS });
}

export function waterTank(f: Frame, u: number, v: number, y: number, s = 1): void {
  const legH = 0.05 * s;
  for (const [du, dv] of [
    [-1, -1],
    [1, -1],
    [1, 1],
    [-1, 1],
  ]) {
    f.box(f.b.m, u + du * 0.026 * s, y, v + dv * 0.026 * s, 0.008, legH, 0.008, P.steelDark);
  }
  f.cyl(f.b.s, u, y + legH, v, 0.04 * s, 0.075 * s, P.wood, 8, 0.04 * s);
  f.cyl(f.b.s, u, y + legH + 0.075 * s, v, 0.044 * s, 0.035 * s, shade(P.wood, 0.75), 8, 0);
  trim(f, () => {
    // two steel hoops and a ladder up the side (nothing above the lid: the near view must not stand taller than the far)
    for (const t of [0.012, 0.05]) f.cyl(f.b.m, u, y + legH + t * s, v, 0.04 * s + 0.0024, 0.007 * s, P.steelDark, 8);
    f.box(f.b.m, u, y, v + 0.04 * s + 0.0056, 0.012 * s, legH + 0.078 * s, 0.003, P.steel);
  });
}

const HVAC_COLS: RGB[] = [rgb('#c9ccce'), rgb('#e4e2dc'), rgb('#9fb4a8'), rgb('#b9bcbf'), rgb('#d8b49a')];
const HVAC_LOUVRE = rgb('#666d75');
export function hvac(f: Frame, u: number, v: number, y: number, su: number, sv: number, h: number, col: RGB = P.hvac): void {
  f.box(f.b.s, u, y, v, su, h, sv, col, { top: shade(col, 1.08) });
  if (su > 0.05) detail(f, () => f.cyl(f.b.m, u, y + h, v, Math.min(su, sv) * 0.3, 0.008, P.steelDark, 4));
  if (su >= 0.05 && sv >= 0.042 && h >= 0.022) {
    // louvred intake panels on all four sides
    trim(f, () => {
      const lo = y + h * 0.22, hi = y + h * 0.74;
      for (const [nu, nv] of SIDE_N) rawFace(f, u + (nu * su) / 2, v + (nv * sv) / 2, nu, nv, -(nu ? sv : su) * 0.34, (nu ? sv : su) * 0.34, lo, hi, HVAC_LOUVRE, 0.0023);
    });
  }
}

export function roofGarden(
  f: Frame,
  u0: number,
  v0: number,
  u1: number,
  v1: number,
  y: number,
  seed: number,
  o: { lit?: number; boarded?: boolean; legacy?: boolean } = {}
): void {
  const s = f.b.s;
  const g = pick(P.greenRoof, hash01(seed, 3, 1));
  f.rbox(s, u0, v0, u1, v1, y, 0.012, shade(g, 0.8), { top: g });
  // paths + planters + shrubs (+0.002 gravel clearance above 0.012 lawn top when !legacy)
  const um = (u0 + u1) / 2;
  f.flat(s, um - 0.02, v0, um + 0.02, v1, y + (o.legacy ? 0.0125 : 0.014), P.gravel);
  const n = 3 + Math.floor(hash01(seed, 5, 2) * 4);
  const placed: Array<[number, number, number]> = [];
  for (let i = 0; i < n; i++) {
    const pu = u0 + 0.03 + hash01(seed, i, 11) * (u1 - u0 - 0.06);
    const pv = v0 + 0.03 + hash01(seed, i, 12) * (v1 - v0 - 0.06);
    if (Math.abs(pu - um) < 0.035) continue;
    const r = 0.022 + hash01(seed, i, 13) * 0.022;
    if (!o.legacy && placed.some(([qu, qv, qr]) => Math.hypot(pu - qu, pv - qv) < r + qr + 0.004)) continue;
    placed.push([pu, pv, r]);
    f.dome(s, pu, y + 0.012, pv, r, pick([P.hedge, rgb('#4f8f3a'), rgb('#5c9a42')], hash01(seed, i, 14)), 6, 2, 1.1);
  }
  if (o.legacy) {
    if (hash01(seed, 9, 3) > 0.5) f.rbox(s, um + 0.03, v1 - 0.1, Math.min(u1, um + 0.13), v1 - 0.03, y + 0.012, 0.006, P.woodLight);
    return;
  }
  // timber deck + grounded bench / raised flower planter
  if (hash01(seed, 9, 3) > 0.5) {
    const dx1 = Math.min(u1 - 0.01, um + 0.13);
    if (dx1 - (um + 0.03) > 0.04) {
      f.rbox(s, um + 0.03, v1 - 0.1, dx1, v1 - 0.03, y + 0.012, 0.006, P.woodLight);
      detail(f, () => {
        const bu = (um + 0.03 + dx1) / 2;
        f.box(s, bu, y + 0.018, v1 - 0.065, Math.min(0.05, dx1 - um - 0.05), 0.012, 0.02, P.wood);
      });
    }
  } else if (u1 - u0 > 0.24 && v1 - v0 > 0.2) {
    detail(f, () => {
      f.rbox(s, u0 + 0.025, v0 + 0.025, u0 + 0.085, v0 + 0.06, y + 0.012, 0.012, shade(P.wood, 0.9), { top: rgb('#d65a7a') });
    });
  }
  if (!o.boarded && (o.lit ?? 0) > 0 && u1 - u0 > 0.24 && v1 - v0 > 0.2) {
    detail(f, () => {
      f.box(f.b.m, um - 0.03, y + 0.012, v1 - 0.03, 0.008, 0.024, 0.008, P.steelDark);
      f.box(f.b.e, um - 0.03, y + 0.036, v1 - 0.03, 0.012, 0.01, 0.012, rgb('#ffd890'), { e: 0.95 });
    });
  }
}

/** Standard roof clutter: HVAC, stair bulkhead, optional water tank / garden / vents. */
interface ClutterRec {
  /** world minX, minZ, maxX, maxZ, roof y */
  bb: number[];
  /** emitted vertex ranges per batch (vertex indices, [v0, v1)) */
  ranges: { b: GeoBatch; v0: number; v1: number }[];
  /**
   * One area-fill item (emitRoofFill) rather than a whole clutter set: cut as soon as a later block covers or
   * touches its footprint at its roof level, not only when the block swallows it completely.
   */
  item?: boolean;
}
const clutterLog = new WeakMap<Frame, ClutterRec[]>();

/** Removes vertices [v0, v1) from a batch (all attribute arrays). */
function cutRange(b: GeoBatch, v0: number, v1: number): void {
  b.removeVertices(v0, v1);
}

/**
 * Drops auto roof clutter that a taller block built afterwards completely swallows (podium / lower tiers
 * under a tower): it is inside the new volume, never visible, and was costing ~100s of triangles per tower.
 * The new block is the local rect (u0,v0)-(u1,v1) spanning y .. yTop.
 */
function cullBuriedClutter(f: Frame, u0: number, v0: number, u1: number, v1: number, y: number, yTop: number): void {
  const log = clutterLog.get(f);
  if (!log || log.length === 0) return;
  const pa = f.p(u0, y, v0), pb = f.p(u1, y, v1);
  const bx0 = Math.min(pa[0], pb[0]), bx1 = Math.max(pa[0], pb[0]);
  const bz0 = Math.min(pa[2], pb[2]), bz1 = Math.max(pa[2], pb[2]);
  const minX = bx0 + 0.003, maxX = bx1 - 0.003, minZ = bz0 + 0.003, maxZ = bz1 - 0.003;
  const baseY = pa[1];
  const topY = f.p(0, yTop, 0)[1];
  for (let i = log.length - 1; i >= 0; i--) {
    if (i >= log.length) continue; // earlier cuts in this pass can drop several records
    const rec = log[i];
    const q = rec.bb;
    if (rec.item) {
      // a fill item under or against the new block: overlap or touch (2 mm) at the item's roof level
      if (q[0] > bx1 + 0.002 || q[2] < bx0 - 0.002 || q[1] > bz1 + 0.002 || q[3] < bz0 - 0.002) continue;
      if (baseY > q[4] + 0.004 || topY < q[4] + 0.004) continue;
    } else {
      if (q[0] < minX || q[1] < minZ || q[2] > maxX || q[3] > maxZ) continue;
      if (baseY > q[4] + 0.004) continue;
      let maxY = q[4];
      for (const r of rec.ranges) for (let v = r.v0; v < r.v1; v++) if (r.b.pos[v * 3 + 1] > maxY) maxY = r.b.pos[v * 3 + 1];
      if (topY < maxY + 0.01) continue;
    }
    cutClutterRec(log, rec);
  }
}

/**
 * Cuts every range of `rec` and keeps the rest of the log consistent: ranges after a cut shift down, ranges that
 * contain it (a clutter set around its own fill items) shrink, and records wholly inside it (those fill items,
 * when their set is swallowed) are dropped since their vertices are gone.
 */
function cutClutterRec(log: ClutterRec[], rec: ClutterRec): void {
  const cuts = rec.ranges.map((r) => ({ ...r }));
  log.splice(log.indexOf(rec), 1);
  for (const r of cuts) {
    const n = r.v1 - r.v0;
    if (n <= 0) continue;
    for (let k = log.length - 1; k >= 0; k--) {
      const o = log[k];
      if (o.ranges.some((or) => or.b === r.b && or.v0 >= r.v0 && or.v1 <= r.v1 && or.v1 > or.v0)) log.splice(k, 1);
    }
    cutRange(r.b, r.v0, r.v1);
    for (const o of log) {
      for (const or of o.ranges) {
        if (or.b !== r.b) continue;
        if (or.v0 >= r.v1) {
          or.v0 -= n;
          or.v1 -= n;
        } else if (or.v0 <= r.v0 && or.v1 >= r.v1) or.v1 -= n;
      }
    }
    // later cuts of this same record sit after this one in their batch
    for (const r2 of cuts) if (r2 !== r && r2.b === r.b && r2.v0 >= r.v1) { r2.v0 -= n; r2.v1 -= n; }
  }
}

export interface RoofClutterOpts {
  green?: boolean;
  tank?: boolean;
  wall?: RGB;
  lit?: number;
  boarded?: boolean;
  era?: number;
  style?: Style;
  use?: 'residential' | 'commercial' | 'office' | 'industrial';
  floors?: number;
  legacy?: boolean;
  /**
   * Only the area-scaled equipment fill (emitRoofFill), no preset / bulkhead: for roofs a builder already dressed
   * in part (museum pavilion, mansard chimneys). `kit` picks the item mix, `reserve` lists local rects
   * (u0, v0, u1, v1) the builder already uses on this roof.
   */
  fillOnly?: boolean;
  kit?: RoofKitName;
  reserve?: number[][];
}

const SOLAR_PANEL_COL = rgb('#36414c');
const GARMENT_COLS: RGB[] = [rgb('#e8e2d6'), rgb('#d65a7a'), rgb('#5c8ab8'), rgb('#e2b23a'), rgb('#6aa472')];

let lotSeasonNow: string = 'Summer';
let lotSnowyNow = false;
const LOT_WINTER_SNOW = rgb('#e5eef5');
const LOT_WINTER_FROST = rgb('#a9b3ad');
const LOT_AUTUMN_TINT = rgb('#b8a548');
const LOT_SPRING_TINT = rgb('#86cc5a');

/** Set by the lot loop around each builder call so courtyard/planter trees pick up seasonal foliage. */
export function setLotSeason(season: string, snowy: boolean): void {
  lotSeasonNow = season;
  lotSnowyNow = snowy;
}

/**
 * Tints building-side lawn & yard verge pads to match terrain seasons (`Summer` is exact identity).
 * Zero extra draw calls or triangles — runs in the merged solid chunk batch.
 */
export function seasonLawnCol(col: RGB): RGB {
  if (lotSeasonNow === 'Winter') return mix(col, lotSnowyNow ? LOT_WINTER_SNOW : LOT_WINTER_FROST, lotSnowyNow ? 0.78 : 0.5);
  if (lotSeasonNow === 'Autumn') return mix(col, LOT_AUTUMN_TINT, 0.45);
  if (lotSeasonNow === 'Spring') return mix(col, LOT_SPRING_TINT, 0.22);
  return col;
}
/** Alias kept for callers importing `seasonalLawnCol`. */
export const seasonalLawnCol = seasonLawnCol;

/**
 * Ordinance marks (sim/ordinanceLooks.ts `ORD_LOOK`) of the lot being built. The lot loop sets it around each builder
 * call so roof code deep inside a builder can plant a green roof without every builder passing it along.
 */
let lotOrdLook = 0;
export function setLotOrdLook(bits: number): void {
  lotOrdLook = bits;
}

const SEDUM = rgb('#547b43');
const SEDUM_LIGHT = rgb('#68894c');
const SEDUM_MOSS = rgb('#7c9655');
const SEDUM_PATH = rgb('#a99e8b');
const PLANTER_WOOD = rgb('#8c6642');
const ROOF_BLOOM_A = rgb('#d88ca4');
const ROOF_BLOOM_B = rgb('#e6c25a');

/** Green Roof Mandate: architectural sedum tray + service walkway + raised wildflower planters & saplings (recorded for podium culling). */
function emitGreenRoofCover(f: Frame, u0: number, v0: number, u1: number, v1: number, y: number, seed: number, far: boolean): void {
  const inset = 0.026;
  const a0 = u0 + inset, a1 = u1 - inset, b0 = v0 + inset, b1 = v1 - inset;
  const du = a1 - a0, dv = b1 - b0;
  if (du < 0.08 || dv < 0.08) return;
  f.rbox(f.b.s, a0, b0, a1, b1, y + 0.0015, 0.0025, shade(SEDUM, 0.9), { top: SEDUM });
  if (far) return;
  // Gravel/timber service walkway cleanly above sedum patches (1.2mm separation, zero z-fighting)
  const midU = (a0 + a1) * 0.5;
  f.flat(f.b.s, midU - 0.015, b0 + 0.008, midU + 0.015, b1 - 0.008, y + 0.0062, SEDUM_PATH);
  const nu = Math.max(2, Math.min(4, Math.round(du / 0.14)));
  const nv = Math.max(2, Math.min(4, Math.round(dv / 0.14)));
  const cu = du / nu, cv = dv / nv;
  for (let i = 0; i < nu; i++) {
    const x0 = a0 + i * cu + 0.01;
    const x1 = a0 + (i + 1) * cu - 0.01;
    // Skip cells overlapping the central gravel walkway so no two flat quads share a footprint
    if (x0 < midU + 0.02 && x1 > midU - 0.02) continue;
    for (let j = 0; j < nv; j++) {
      const r = hash01(seed + i * 7, j * 13, 7411);
      if (r < 0.45) continue;
      const col = r > 0.76 ? SEDUM_MOSS : SEDUM_LIGHT;
      f.flat(f.b.s, x0, b0 + j * cv + 0.01, x1, b0 + (j + 1) * cv - 0.01, y + 0.0050, col);
    }
  }
  if (du > 0.22 && dv > 0.22) {
    // Raised timber wildflower planters tucked cleanly near perimeter edges (away from central HVAC/bulkheads)
    for (const [ku, kv, salt] of [[0.16, 0.18, 1], [0.84, 0.82, 2]] as const) {
      const pu = a0 + du * ku, pv = b0 + dv * kv;
      const bloom = salt === 1 ? ROOF_BLOOM_A : ROOF_BLOOM_B;
      f.box(f.b.s, pu, y + 0.004, pv, 0.062, 0.016, 0.044, PLANTER_WOOD, { top: bloom });
      f.dome(f.b.s, pu, y + 0.02, pv, 0.022 + hash01(seed, salt, 7412) * 0.010, salt === 1 ? SEDUM_LIGHT : SEDUM_MOSS, 5, 2, 1.05);
    }
    if (du > 0.42 && dv > 0.42) {
      // Compact rooftop sapling in the opposite corner on wide flat roofs
      f.tree(a0 + du * 0.84, b0 + dv * 0.18, 0.28, hash01(seed, 9, 7413), false, y + 0.004);
    }
  }
}

/** Standard roof clutter: era/zone-appropriate rooftop life, HVAC, stair bulkhead, solar, pergolas, gardens & signs. */
export function roofClutter(f: Frame, u0: number, v0: number, u1: number, v1: number, y: number, seed: number, o: RoofClutterOpts = {}): void {
  // Never stack two clutter sets on the same roof (e.g. windowedBlock auto-clutter + an explicit call):
  // their coplanar HVAC / garden / bulkhead faces would z-fight.
  const pa = f.p(u0, y, v0), pb = f.p(u1, y, v1);
  const bb = [Math.min(pa[0], pb[0]), Math.min(pa[2], pb[2]), Math.max(pa[0], pb[0]), Math.max(pa[2], pb[2]), pa[1]];
  let log = clutterLog.get(f);
  if (!log) clutterLog.set(f, (log = []));
  for (const q of log) {
    if (Math.abs(q.bb[4] - bb[4]) < 0.004 && q.bb[0] < bb[2] && bb[0] < q.bb[2] && q.bb[1] < bb[3] && bb[1] < q.bb[3]) return;
  }
  const rec: ClutterRec = { bb, ranges: [] };
  log.push(rec);
  // Roof clutter is near-only LOD detail with a flat far substitute (colour patches + bulkhead massing).
  // Ranges are recorded in the batches that actually receive the geometry so cullBuriedClutter can cut them.
  const record = (emit: () => void): void => {
    const bats = [f.b.s, f.b.e, f.b.g, f.b.m].map((b) => b.sink ?? b);
    const starts = bats.map((b) => b.pos.length / 3);
    emit();
    for (let i = 0; i < bats.length; i++) {
      const end = bats[i].pos.length / 3;
      if (end > starts[i]) rec.ranges.push({ b: bats[i], v0: starts[i], v1: end });
    }
  };
  const fn = o.fillOnly ? emitRoofFillOnly : o.legacy ? emitRoofClutterLegacy : emitRoofClutter;
  const wantGreen = (lotOrdLook & 1) !== 0 && !o.green && o.style !== 'pantheon';
  detail(f, () => record(() => {
    fn(f, u0, v0, u1, v1, y, seed, o, false);
    if (wantGreen) emitGreenRoofCover(f, u0, v0, u1, v1, y, seed, false);
  }));
  farOnly(f, () => record(() => {
    fn(f, u0, v0, u1, v1, y, seed, o, true);
    if (wantGreen) emitGreenRoofCover(f, u0, v0, u1, v1, y, seed, true);
  }));
}

/**
 * Legacy roof clutter kept intact for pinned brick_art_deco level-3 silhouettes.
 */
function emitRoofClutterLegacy(f: Frame, u0: number, v0: number, u1: number, v1: number, y: number, seed: number, o: RoofClutterOpts, far: boolean): void {
  const inset = 0.03;
  const a0 = u0 + inset, a1 = u1 - inset, b0 = v0 + inset, b1 = v1 - inset;
  const du = a1 - a0, dv = b1 - b0;
  if (du < 0.1 || dv < 0.1) return;
  // footprints of what this pass places (the emitted geometry is unchanged), so the area fill avoids them
  const used: number[][] = [];
  const unit = (pu: number, pv: number, su: number, sv: number, h: number, col: RGB): void => {
    used.push([pu - su / 2, pv - sv / 2, pu + su / 2, pv + sv / 2]);
    if (far) f.flat(f.b.s, pu - su / 2, pv - sv / 2, pu + su / 2, pv + sv / 2, y + Math.min(h, 0.012), shade(col, 1.08));
    else hvac(f, pu, pv, y, su, sv, h, col);
  };
  if (o.green) {
    if (far) f.flat(f.b.s, a0, b0, a0 + du * 0.62, b1, y + 0.012, pick(P.greenRoof, hash01(seed, 3, 1)));
    else roofGarden(f, a0, b0, a0 + du * 0.62, b1, y, seed, { legacy: true });
    used.push([a0, b0, a0 + du * 0.62, b1]);
    unit(a1 - du * 0.17, b0 + dv * 0.25, du * 0.2, dv * 0.22, 0.035, P.hvac);
  } else {
    const n = 2 + Math.floor(hash01(seed, 1, 4) * 2);
    // reserve the bulkhead corner so no unit shares a face plane with it
    const usable = Math.max(0.06, du - Math.min(0.08, du * 0.3) - 0.025);
    for (let i = 0; i < n; i++) {
      // each unit owns a disjoint u-slot so units never overlap (coplanar faces would z-fight)
      const slot = usable / n;
      const su = Math.min(slot * 0.9, du * 0.6, 0.05 + hash01(seed, i, 5) * 0.06), sv = Math.min(dv * 0.6, 0.04 + hash01(seed, i, 6) * 0.05);
      const pu = a0 + i * slot + su / 2 + hash01(seed, i, 7) * Math.max(0, slot - su), pv = b0 + sv / 2 + hash01(seed, i, 8) * Math.max(0, dv - sv);
      unit(pu, pv, su, sv, 0.025 + hash01(seed, i, 9) * 0.025, pick(HVAC_COLS, hash01(seed, i, 10)));
    }
    // roof deck material patch / skylight
    if (hash01(seed, 21, 4) > 0.55) {
      const sk = Math.min(0.1, du * 0.3);
      const su = a0 + sk, sv = b0 + dv * 0.5;
      used.push([su - sk / 2, sv - sk * 0.35, su + sk / 2, sv + sk * 0.35]);
      if (far) f.flat(f.b.g, su - sk / 2, sv - sk * 0.35, su + sk / 2, sv + sk * 0.35, y + 0.0095, rgb('#7fa6c0'));
      else f.box(f.b.g, su, y, sv, sk, 0.016, sk * 0.7, rgb('#7fa6c0'));
    }
    if (hash01(seed, 22, 4) > 0.6) {
      used.push([a0 + 0.02, b1 - 0.04, a0 + 0.04, b1 - 0.02]);
      if (!far) f.cyl(f.b.m, a0 + 0.03, y, b1 - 0.03, 0.006, 0.07, P.steelDark, 5);
    }
  }
  // stair / elevator bulkhead
  const bw = Math.min(0.08, du * 0.3), bd = Math.min(0.07, dv * 0.3);
  f.box(f.b.s, a1 - bw / 2 - 0.01, y, b1 - bd / 2 - 0.01, bw, 0.055, bd, o.wall ?? P.concrete[0], { top: P.flatRoof[0] });
  used.push([a1 - bw - 0.01, b1 - bd - 0.01, a1 - 0.01, b1 - 0.01]);
  if (o.tank) {
    const tu = a0 + du * 0.78, tv = b0 + dv * 0.62;
    used.push([tu - 0.05, tv - 0.05, tu + 0.05, tv + 0.05]);
    if (far) f.cyl(f.b.s, tu, y, tv, 0.04, 0.16, P.wood, 5, 0.04, shade(P.wood, 0.75));
    else waterTank(f, tu, tv, y, 1);
  }
  // The pinned brick_art_deco silhouettes above are unchanged; the area fill is added after them.
  emitRoofFill(f, a0, b0, a1, b1, y, seed, o.use ?? 'residential', o.era ?? 4, o.style === 'glass', far, used);
}

const SEAM_COL = rgb('#6d685f');
const ROOF_DOOR = rgb('#4a3b32');

/** Membrane seam lines across a flat roof, and a door and coping lid on the stair head `bh` = [u0, v0, u1, v1]. */
function roofDeckTrim(f: Frame, a0: number, b0: number, a1: number, b1: number, y: number, bh: number[] | null, wall: RGB): void {
  const s = f.b.s;
  const du = a1 - a0, dv = b1 - b0;
  if (Math.max(du, dv) >= 0.3) {
    const along = du >= dv;
    for (const t of [0.36, 0.7]) {
      const w = along ? b0 + dv * t : a0 + du * t;
      const [p0, q0, p1, q1] = along ? [a0, w, a1, w + 0.006] : [w, b0, w + 0.006, b1];
      rawQuad(f, s, [p0, y + 0.0018, q1], [p1, y + 0.0018, q1], [p1, y + 0.0018, q0], [p0, y + 0.0018, q0], SEAM_COL);
    }
  }
  if (bh) {
    const [u0, v0, u1, v1] = bh;
    rawBox(f, u0 - 0.004, v0 - 0.004, u1 + 0.004, v1 + 0.004, y + 0.052, 0.007, litEdge(wall, 0.55));
    const hw = (u1 - u0) * 0.2;
    rawFace(f, (u0 + u1) / 2, v1, 0, 1, -hw, hw, y, y + 0.038, ROOF_DOOR, 0.0023);
  }
}

/**
 * Era/zone-appropriate rooftop life inside disjoint XZ slots (zero coplanar overlaps, dark-lot safe, lean LOD).
 */
function emitRoofClutter(f: Frame, u0: number, v0: number, u1: number, v1: number, y: number, seed: number, o: RoofClutterOpts, far: boolean): void {
  const inset = 0.03;
  const a0 = u0 + inset, a1 = u1 - inset, b0 = v0 + inset, b1 = v1 - inset;
  const du = a1 - a0, dv = b1 - b0;
  if (du < 0.1 || dv < 0.1) return;

  const s = f.b.s;
  const use = o.use ?? 'residential';
  const era = o.era ?? 4;
  const floors = o.floors ?? 4;
  const boarded = !!o.boarded;
  const isLit = !boarded && (o.lit ?? 0) > 0;
  const roll = hash01(seed, 41, 6);

  // Reserve Back-Right (+u, -v) corner for stair / elevator bulkhead on roofs >= 0.20 x 0.20
  const hasBulkhead = du >= 0.20 && dv >= 0.20;
  const bw = hasBulkhead ? Math.min(0.075, du * 0.26) : 0;
  const bd = hasBulkhead ? Math.min(0.068, dv * 0.26) : 0;
  const bhx0 = a1 - bw - 0.005;
  const bhz1 = b0 + bd + 0.005;
  // Footprints (local u0,v0,u1,v1) of everything placed below, so the area fill at the end only uses free roof.
  // Pushed in both LOD passes so near and far fills pick the same cells.
  const used: number[][] = [];
  const occupy = (pu0: number, pv0: number, pu1: number, pv1: number): void => void used.push([pu0, pv0, pu1, pv1]);
  if (hasBulkhead) {
    f.box(s, a1 - bw / 2 - 0.005, y, b0 + bd / 2 + 0.005, bw, 0.052, bd, o.wall ?? P.concrete[0], { top: P.flatRoof[0] });
    occupy(bhx0, b0, a1, bhz1);
  }
  if (!far) trim(f, () => roofDeckTrim(f, a0, b0, a1, b1, y, hasBulkhead ? [a1 - bw - 0.005, b0 + 0.005, a1 - 0.005, bhz1] : null, cityWall(f, o.wall ?? P.concrete[0])));

  // Left-side / Front-side disjoint usable spans strictly clear of the bulkhead
  const leftEnd = hasBulkhead ? Math.min(a0 + du * 0.62, bhx0 - 0.015) : a1 - 0.005;
  const leftSpan = leftEnd - a0;

  type Preset = 'green' | 'billboard' | 'dining' | 'greenhouse' | 'clothesline' | 'solar' | 'mech';
  let preset: Preset = 'mech';
  if (o.green || o.style === 'pantheon') {
    preset = 'green';
  } else if (use === 'commercial') {
    if (era >= 3 && floors <= 7 && du >= 0.26 && dv >= 0.20 && roll < 0.45) preset = 'billboard';
    else if (era >= 3 && du >= 0.28 && dv >= 0.26 && roll < 0.72) preset = 'dining';
    else if ((era >= 5 || o.style === 'glass') && du >= 0.22 && dv >= 0.18) preset = 'solar';
    else preset = 'mech';
  } else if (use === 'residential') {
    if (era <= 4 && floors <= 6 && o.style !== 'glass' && du >= 0.22 && dv >= 0.20 && roll < 0.28) preset = 'clothesline';
    else if (era >= 3 && du >= 0.26 && dv >= 0.24 && roll < 0.54) preset = 'greenhouse';
    else if (era >= 3 && du >= 0.28 && dv >= 0.26 && roll < 0.80) preset = 'dining';
    else if ((era >= 5 || o.style === 'glass') && du >= 0.22 && dv >= 0.18) preset = 'solar';
    else preset = 'mech';
  } else {
    // office or industrial
    if ((era >= 5 || o.style === 'glass') && du >= 0.24 && dv >= 0.20 && roll < 0.42) preset = 'solar';
    else if (use === 'office' && era >= 4 && floors <= 8 && du >= 0.28 && dv >= 0.26 && roll < 0.62) preset = 'dining';
    else if (era >= 3 && du >= 0.28 && dv >= 0.24 && roll < 0.68 && use === 'office') preset = 'greenhouse';
    else preset = 'mech';
  }

  const emitUnit = (pu: number, pv: number, su: number, sv: number, h: number, col: RGB): void => {
    occupy(pu - su / 2, pv - sv / 2, pu + su / 2, pv + sv / 2);
    if (far) f.flat(s, pu - su / 2, pv - sv / 2, pu + su / 2, pv + sv / 2, y + Math.min(h, 0.012), shade(col, 1.08));
    else hvac(f, pu, pv, y, su, sv, h, col);
  };

  let usesFrontRightCorner = false;

  if (preset === 'green') {
    const gu1 = Math.max(a0 + 0.08, Math.min(a0 + du * 0.56, bhx0 - 0.015));
    occupy(a0, b0, gu1, b1);
    if (far) {
      f.flat(s, a0, b0, gu1, b1, y + 0.012, pick(P.greenRoof, hash01(seed, 3, 1)));
    } else {
      roofGarden(f, a0, b0, gu1, b1, y, seed, { lit: isLit ? 1 : 0, boarded });
    }
    if (du >= 0.24 && a1 - gu1 > 0.08) {
      const hu = (gu1 + 0.015 + a1) / 2;
      const hv = hasBulkhead ? Math.min(b1 - 0.03, bhz1 + 0.05) : b0 + dv * 0.5;
      const su = Math.min(0.055, (a1 - gu1 - 0.025) * 0.8);
      const sv = Math.min(0.05, dv * 0.24);
      if (su > 0.025 && sv > 0.025) emitUnit(hu, hv, su, sv, 0.03, P.hvac);
    }
  } else if (preset === 'dining') {
    // Front-spanning lit pergola terrace strictly clear of Back-Right bulkhead (v >= bhz1 + 0.015)
    usesFrontRightCorner = true;
    const tv0 = hasBulkhead ? Math.max(b0 + 0.02, bhz1 + 0.015) : b0 + dv * 0.25;
    const tv1 = b1 - 0.01;
    const tu0 = a0 + 0.01;
    const tu1 = Math.min(a1 - 0.01, tu0 + Math.min(du - 0.02, 0.36));
    if (tu1 - tu0 >= 0.14 && tv1 - tv0 >= 0.12) {
      occupy(tu0, tv0, tu1, tv1);
      const wood = P.woodLight;
      if (far) {
        f.flat(s, tu0, tv0, tu1, tv1, y + 0.008, wood);
        if (isLit) f.flat(f.b.e, (tu0 + tu1) / 2 - 0.015, (tv0 + tv1) / 2 - 0.015, (tu0 + tu1) / 2 + 0.015, (tv0 + tv1) / 2 + 0.015, y + 0.012, rgb('#ffd890'), 0.95);
      } else {
        f.rbox(s, tu0, tv0, tu1, tv1, y, 0.006, shade(wood, 0.86), { top: wood });
        const yt = y + 0.006;
        const postH = 0.044;
        const strH = 0.007;
        for (const pu of [tu0 + 0.012, tu1 - 0.012]) {
          for (const pv of [tv0 + 0.012, tv1 - 0.012]) {
            f.box(f.b.m, pu, yt, pv, 0.008, postH, 0.008, P.steelDark);
          }
          f.rbox(s, pu - 0.005, tv0 + 0.006, pu + 0.005, tv1 - 0.006, yt + postH, strH, wood);
        }
        for (let b = 0; b < 3; b++) {
          const bv = tv0 + 0.016 + (b / 2) * (tv1 - tv0 - 0.032);
          f.rbox(s, tu0 + 0.004, bv - 0.005, tu1 - 0.004, bv + 0.005, yt + postH + strH, 0.006, wood);
        }
        // Bistro table + warm string-lantern bulbs
        const mu = (tu0 + tu1) / 2, mv = (tv0 + tv1) / 2;
        f.box(s, mu, yt, mv, 0.032, 0.016, 0.026, P.wood);
        if (isLit) {
          for (const lu of [tu0 + (tu1 - tu0) * 0.3, tu0 + (tu1 - tu0) * 0.7]) {
            f.box(f.b.e, lu, yt + postH + strH + 0.006, mv, 0.012, 0.009, 0.012, rgb('#ffd890'), { e: 0.95 });
          }
        }
      }
    } else {
      emitUnit(a0 + leftSpan * 0.5, b0 + dv * 0.5, Math.min(0.06, leftSpan * 0.6), Math.min(0.05, dv * 0.5), 0.03, P.hvac);
    }
  } else if (preset === 'greenhouse') {
    const gu0 = a0 + 0.01;
    const gu1 = Math.min(leftEnd - 0.01, gu0 + Math.min(0.24, leftSpan * 0.85));
    const gv0 = b0 + 0.02;
    const gv1 = Math.min(b1 - 0.02, gv0 + Math.min(0.20, dv * 0.85));
    const gCol = boarded ? rgb('#232a33') : rgb('#8eb4c6');
    const gEmis = isLit ? 0.45 : 0;
    occupy(gu0, gv0, gu1, gv1);
    if (far) {
      f.flat(f.b.g, gu0, gv0, gu1, gv1, y + 0.014, gCol, gEmis);
    } else {
      f.rbox(s, gu0, gv0, gu1, gv1, y, 0.012, shade(P.woodLight, 0.88), { top: P.woodLight });
      f.rbox(s, gu0 + 0.014, gv0 + 0.014, gu1 - 0.014, gv1 - 0.014, y + 0.012, 0.008, P.hedge);
      const gm = (gv0 + gv1) / 2;
      const yg = y + 0.012, yh = yg + 0.038;
      const ga0 = gu0 + 0.004, ga1 = gu1 - 0.004, gb0 = gv0 + 0.004, gb1 = gv1 - 0.004;
      f.quad(f.b.g, [ga0, yg, gb1], [ga1, yg, gb1], [ga1, yh, gm], [ga0, yh, gm], gCol, gEmis);
      f.quad(f.b.g, [ga1, yg, gb0], [ga0, yg, gb0], [ga0, yh, gm], [ga1, yh, gm], shade(gCol, 0.94), gEmis);
      f.tri(f.b.g, [ga1, yg, gb1], [ga1, yg, gb0], [ga1, yh, gm], shade(gCol, 0.9), gEmis);
      f.tri(f.b.g, [ga0, yg, gb0], [ga0, yg, gb1], [ga0, yh, gm], shade(gCol, 0.9), gEmis);
      f.rbox(f.b.m, ga0, gm - 0.003, ga1, gm + 0.003, yh, 0.005, P.steelDark);
    }
    // Small HVAC unit in clear front-left if space remains
    if (b1 - gv1 > 0.07 && leftSpan > 0.09) {
      emitUnit(a0 + 0.045, gv1 + 0.035, 0.048, 0.04, 0.026, HVAC_COLS[0]);
    }
  } else if (preset === 'clothesline') {
    const cu0 = a0 + 0.02;
    const cu1 = Math.min(leftEnd - 0.01, cu0 + Math.min(0.24, leftSpan * 0.82));
    const cv = Math.max(bhz1 + 0.04, b0 + dv * 0.65);
    occupy(cu0, cv - 0.02, cu1, cv + 0.02);
    if (far) {
      f.flat(s, cu0, cv - 0.016, cu1, cv + 0.016, y + 0.012, GARMENT_COLS[1]);
    } else {
      for (const pu of [cu0 + 0.01, cu1 - 0.01]) {
        f.box(f.b.m, pu, y, cv, 0.007, 0.038, 0.007, P.steelDark);
        f.box(f.b.m, pu, y + 0.036, cv, 0.007, 0.005, 0.026, P.steelDark);
      }
      f.rbox(f.b.m, cu0 + 0.01, cv - 0.002, cu1 - 0.01, cv + 0.002, y + 0.036, 0.003, P.steel);
      const count = Math.max(2, Math.min(4, Math.floor((cu1 - cu0) / 0.048)));
      for (let i = 0; i < count; i++) {
        const gu = cu0 + 0.032 + (i / Math.max(1, count - 1)) * Math.max(0.02, cu1 - cu0 - 0.064);
        const col = pick(GARMENT_COLS, hash01(seed + i, 53, 6));
        f.box(s, gu, y + 0.018, cv, 0.018, 0.018, 0.005, col);
      }
    }
    if (cv - b0 > 0.1 && leftSpan > 0.09) {
      emitUnit(a0 + 0.045, b0 + 0.04, 0.048, 0.04, 0.026, HVAC_COLS[1]);
    }
  } else if (preset === 'billboard') {
    const sw = Math.min(0.24, leftSpan * 0.78);
    const smu = a0 + 0.01 + sw / 2;
    const sv = b1 - 0.032;
    const signBg = pick(SHOPFRONTS, hash01(seed, 31, 7));
    const faceCol = isLit ? rgb('#ffe8b6') : signBg;
    const faceEmis = isLit ? 0.95 : 0;
    occupy(smu - sw / 2, sv - 0.012, smu + sw / 2, sv + 0.012);
    if (far) {
      f.box(s, smu, y + 0.016, sv, sw, 0.032, 0.012, P.steelDark);
      f.face(isLit ? f.b.e : s, smu, sv + 0.006, 0, 1, -sw * 0.44, sw * 0.44, y + 0.018, y + 0.045, faceCol, faceEmis, 0.002);
    } else {
      for (const su of [smu - sw * 0.34, smu + sw * 0.34]) {
        f.box(f.b.m, su, y, sv, 0.008, 0.026, 0.008, P.steelDark);
      }
      f.box(s, smu, y + 0.026, sv, sw, 0.036, 0.009, P.steelDark, { top: P.steel });
      f.face(isLit ? f.b.e : s, smu, sv + 0.0045, 0, 1, -sw * 0.44, sw * 0.44, y + 0.03, y + 0.058, faceCol, faceEmis, 0.002);
    }
    if (sv - b0 > 0.11 && leftSpan > 0.09) {
      emitUnit(a0 + 0.045, b0 + 0.042, 0.052, 0.042, 0.028, pick(HVAC_COLS, hash01(seed, 2, 7)));
    }
  } else if (preset === 'solar') {
    const rows = dv >= 0.28 ? 2 : 1;
    const panW = Math.min(0.28, leftSpan - 0.02);
    const pu0 = a0 + 0.01, pu1 = pu0 + panW;
    if (panW >= 0.08) {
      for (let r = 0; r < rows; r++) {
        const pv0 = b0 + 0.02 + r * 0.105;
        const pv1 = Math.min(b1 - 0.01, pv0 + 0.075);
        if (pv1 - pv0 < 0.045) break;
        occupy(pu0, pv0, pu1, pv1);
        if (far) {
          f.flat(s, pu0, pv0, pu1, pv1, y + 0.012, SOLAR_PANEL_COL);
        } else {
          const ym = (pu0 + pu1) / 2;
          f.rbox(f.b.m, pu0 + 0.01, pv0 + 0.006, pu1 - 0.01, pv0 + 0.014, y, 0.021, P.steelDark);
          f.rbox(f.b.m, pu0 + 0.01, pv1 - 0.014, pu1 - 0.01, pv1 - 0.006, y, 0.008, P.steelDark);
          f.quad(s, [pu0, y + 0.008, pv1], [pu1, y + 0.008, pv1], [pu1, y + 0.025, pv0], [pu0, y + 0.025, pv0], SOLAR_PANEL_COL);
          void ym;
        }
      }
    } else {
      emitUnit(a0 + leftSpan * 0.5, b0 + dv * 0.5, Math.min(0.055, leftSpan * 0.6), Math.min(0.045, dv * 0.5), 0.026, HVAC_COLS[0]);
    }
  } else {
    // 'mech': louvered penthouse + cylindrical cooling drums / HVAC
    const mu0 = a0 + 0.015;
    const mw = Math.min(0.14, leftSpan * 0.55);
    const md = Math.min(0.11, dv * 0.44);
    if (mw >= 0.06 && md >= 0.06) {
      const mc = (mu0 + mu0 + mw) / 2, mv = b0 + 0.015 + md / 2;
      occupy(mu0, b0 + 0.015, mu0 + mw, b0 + 0.015 + md);
      if (far) {
        f.flat(s, mu0, b0 + 0.015, mu0 + mw, b0 + 0.015 + md, y + 0.014, P.hvac);
      } else {
        f.box(s, mc, y, mv, mw, 0.034, md, pick(HVAC_COLS, hash01(seed, 3, 5)), { top: P.flatRoof[1] });
        f.face(f.b.m, mc, mv + md / 2, 0, 1, -mw * 0.36, mw * 0.36, y + 0.007, y + 0.027, P.steelDark, 0, 0.003);
      }
      // Cooling drum(s) in front-left slot (disjoint from mech box and bulkhead)
      const cv = b0 + 0.015 + md + 0.045;
      if (cv + 0.028 < b1 && leftSpan >= 0.14) {
        occupy(mu0 + 0.01, cv - 0.024, mu0 + 0.058, cv + 0.024);
        if (far) {
          f.flat(s, mu0 + 0.01, cv - 0.024, mu0 + 0.058, cv + 0.024, y + 0.012, P.hvac);
        } else {
          f.cyl(s, mu0 + 0.034, y, cv, 0.024, 0.032, P.hvac, 6, 0.024, shade(P.hvac, 1.06));
          f.cyl(f.b.m, mu0 + 0.034, y + 0.032, cv, 0.016, 0.004, P.steelDark, 6);
        }
      }
    } else {
      emitUnit(a0 + leftSpan * 0.5, b0 + dv * 0.5, Math.min(0.055, leftSpan * 0.6), Math.min(0.048, dv * 0.5), 0.028, HVAC_COLS[0]);
    }
  }

  // Plant room: a tall block (8+ floors) gets a real mechanical penthouse, the lift-motor and chiller room every
  // such roof has, instead of a lid with a stair box. It takes the right-hand side of the roof (clear of the
  // bulkhead and of the preset on the left), so it replaces the front-right mast slot and carries that mast itself.
  if (floors >= 8 && !boarded && use !== 'industrial' && du >= 0.42 && dv >= 0.38 && hash01(seed, 44, 6) < 0.8) {
    const pw = Math.min(0.2, du * 0.3), pd = Math.min(0.17, dv * 0.28);
    const pu1 = a1 - 0.02, pu0 = pu1 - pw;
    for (const pv0 of [bhz1 + 0.035, b1 - 0.03 - pd]) {
      const pr = [pu0, pv0, pu1, pv0 + pd];
      if (pv0 < b0 || pr[3] > b1 - 0.01) continue;
      if (used.some((q) => q[0] < pr[2] + 0.014 && pr[0] < q[2] + 0.014 && q[1] < pr[3] + 0.014 && pr[1] < q[3] + 0.014)) continue;
      occupy(pr[0], pr[1], pr[2], pr[3]);
      emitRoofItemRecord(f, pr, y, () => emitPlantRoom(f, pr, y, o, seed, far, isLit, floors, era));
      usesFrontRightCorner = true;
      break;
    }
  }

  // Front-Right corner slot (+u, +v), strictly disjoint from Back-Right bulkhead and left-side presets
  if (!usesFrontRightCorner && du >= 0.30 && dv >= 0.28) {
    const cu = a1 - 0.055, cv = b1 - 0.06;
    if (cu - 0.04 > leftEnd && cv - 0.045 > bhz1) {
      if (o.tank && era <= 4 && use !== 'industrial') {
        occupy(cu - 0.045, cv - 0.045, cu + 0.045, cv + 0.045);
        if (far) f.cyl(s, cu, y, cv, 0.034, 0.13, P.wood, 5, 0.034, shade(P.wood, 0.75));
        else waterTank(f, cu, cv, y, 0.85);
      } else if (era >= 4 && hash01(seed, 42, 8) < 0.55) {
        occupy(cu - 0.03, cv - 0.03, cu + 0.03, cv + 0.03);
        if (!far) {
          f.cyl(f.b.m, cu, y, cv, 0.004, 0.075, P.steel, 4);
          f.cyl(s, cu + 0.01, y + 0.044, cv, 0.014, 0.008, P.white, 5, 0.002);
          if (floors >= 8 && isLit) f.box(f.b.e, cu, y + 0.075, cv, 0.016, 0.016, 0.016, BEACON, { e: AVIATION_BEACON_EMIS });
        }
      }
    }
  }

  emitRoofFill(f, a0, b0, a1, b1, y, seed, use, era, o.style === 'glass', far, used);
}

/**
 * Runs `emit` and registers what it wrote as one clutter item, so a block built later on this roof cuts just this
 * item (the same record `emitRoofFill` keeps per fill item). `r` is the local footprint (u0, v0, u1, v1).
 */
function emitRoofItemRecord(f: Frame, r: number[], y: number, emit: () => void): void {
  const bats = [f.b.s, f.b.e, f.b.g, f.b.m].map((b) => b.sink ?? b);
  const starts = bats.map((b) => b.pos.length / 3);
  emit();
  const log = clutterLog.get(f);
  if (!log) return;
  const wa = f.p(r[0], y, r[1]), wb = f.p(r[2], y, r[3]);
  const rec: ClutterRec = { bb: [Math.min(wa[0], wb[0]), Math.min(wa[2], wb[2]), Math.max(wa[0], wb[0]), Math.max(wa[2], wb[2]), wa[1]], ranges: [], item: true };
  for (let k = 0; k < bats.length; k++) {
    const end = bats[k].pos.length / 3;
    if (end > starts[k]) rec.ranges.push({ b: bats[k], v0: starts[k], v1: end });
  }
  log.push(rec);
}

const PLANT_LOUVRE = rgb('#4c535b');

/**
 * Mechanical penthouse on a tall roof (see emitRoofClutter): a wall-coloured plant room with louvred panels on all four
 * sides, a pale coping lip, a cooling fan, and either the old water tank (era <= 4, when the roof rolled one) or the
 * aviation mast. Near LOD gets the detail; the far LOD gets one raised patch. Nothing is emissive but the beacon.
 */
function emitPlantRoom(f: Frame, r: number[], y: number, o: RoofClutterOpts, seed: number, far: boolean, isLit: boolean, floors: number, era: number): void {
  const s = f.b.s;
  const pw = r[2] - r[0], pd = r[3] - r[1];
  const cu = (r[0] + r[2]) / 2, cv = (r[1] + r[3]) / 2;
  const ph = 0.052 + hash01(seed, 45, 6) * 0.02;
  const wall = o.wall ?? P.concrete[0];
  if (far) {
    // zoomed out the plant room is a pixel or two, so no louvres, lip or fan. Keep its mass and the tallest thing on it (the
    // mast, or the tank on an older roof) as plain boxes: the near mast stands up to ~0.1 above the coping, and a far LOD
    // that drops it makes the skyline sink when you zoom out (the skyline-crown tests allow at most 0.09).
    f.box(s, cu, y, cv, pw, ph, pd, wall, { top: shade(wall, 0.96) });
    const tank = !!o.tank && era <= 4;
    const tw = tank ? 0.05 : 0.012;
    f.box(s, tank ? cu : cu + pw * 0.22, y + ph + 0.004, tank ? cv : cv + pd * 0.12, tw, tank ? 0.1 : 0.074, tw, tank ? P.wood : P.steel);
    return;
  }
  const lip = 0.007;
  f.box(s, cu, y, cv, pw, ph - lip, pd, wall, { top: P.flatRoof[1] });
  f.rbox(s, r[0] - 0.004, r[1] - 0.004, r[2] + 0.004, r[3] + 0.004, y + ph - lip, lip, mix(shade(wall, 1.08), COPING_PALE, 0.5));
  const y0 = y + 0.012, y1 = y + ph - lip - 0.01;
  const lw = pw * 0.28, ld = pd * 0.28;
  f.face(f.b.m, cu, r[3], 0, 1, -lw, lw, y0, y1, PLANT_LOUVRE, 0, 0.002);
  f.face(f.b.m, cu, r[1], 0, -1, -lw, lw, y0, y1, PLANT_LOUVRE, 0, 0.002);
  f.face(f.b.m, r[2], cv, 1, 0, -ld, ld, y0, y1, PLANT_LOUVRE, 0, 0.002);
  f.face(f.b.m, r[0], cv, -1, 0, -ld, ld, y0, y1, PLANT_LOUVRE, 0, 0.002);
  const top = y + ph + 0.004;
  if (o.tank && era <= 4) {
    waterTank(f, cu, cv, top, 0.62);
  } else {
    f.cyl(f.b.m, cu - pw * 0.2, top, cv, 0.022, 0.008, P.steelDark, 6, 0.022, shade(P.steel, 1.05));
    f.cyl(f.b.m, cu + pw * 0.22, top, cv + pd * 0.12, 0.004, 0.07, P.steel, 4);
    if (floors >= 8 && isLit) f.box(f.b.e, cu + pw * 0.22, top + 0.07, cv + pd * 0.12, 0.016, 0.016, 0.016, BEACON, { e: AVIATION_BEACON_EMIS });
  }
}

export type RoofKitName = NonNullable<RoofClutterOpts['use']> | 'civic' | 'deck';
/** `roofClutter(..., { fillOnly: true })`: just the area fill, inset like the presets, clear of `o.reserve`. */
function emitRoofFillOnly(f: Frame, u0: number, v0: number, u1: number, v1: number, y: number, seed: number, o: RoofClutterOpts, far: boolean): void {
  const inset = 0.03;
  const used = (o.reserve ?? []).map((r) => [Math.min(r[0], r[2]), Math.min(r[1], r[3]), Math.max(r[0], r[2]), Math.max(r[1], r[3])]);
  emitRoofFill(f, u0 + inset, v0 + inset, u1 - inset, v1 - inset, y, seed, o.kit ?? o.use ?? 'residential', o.era ?? 4, o.style === 'glass', far, used);
}

type RoofKit = 'hvac' | 'condenser' | 'skylight' | 'vents' | 'hatch' | 'solar' | 'planter' | 'dish' | 'tank';
/** Relative weights of the fill items per building use (see emitRoofFill). */
const ROOF_KIT: Record<RoofKitName, Array<[RoofKit, number]>> = {
  office: [['hvac', 30], ['condenser', 22], ['skylight', 16], ['vents', 12], ['hatch', 6], ['solar', 18]],
  commercial: [['hvac', 30], ['condenser', 26], ['skylight', 16], ['vents', 14], ['hatch', 6], ['solar', 10]],
  industrial: [['hvac', 24], ['condenser', 22], ['skylight', 24], ['vents', 30]],
  residential: [['hvac', 18], ['vents', 18], ['planter', 22], ['dish', 14], ['tank', 12], ['hatch', 10], ['solar', 16]],
  // museums, galleries, halls: top-lit rooms under rows of skylights, a little plant
  civic: [['skylight', 46], ['hvac', 18], ['condenser', 12], ['vents', 14], ['hatch', 10]],
  // mansard / zinc decks: chimney-pot vents, roof hatches and small skylights, no plant rooms
  deck: [['vents', 42], ['hatch', 22], ['skylight', 24], ['dish', 12]],
};
const SKYLIGHT_COL = rgb('#7fa6c0');
const ROOF_FILL_CELL = 0.17;

/**
 * Area-scaled roof fill (rooftops pass, 2026-11-30). The presets above place a fixed handful of items, which
 * furnishes a one-tile roof but leaves 80%+ of a 2x2 office or a long slab bare (captures/prof/roofProbe.ts
 * measured downtown roofs 51% bare). This walks the free roof in ~0.17-tile cells and drops one item into about
 * half of them: HVAC, condenser pairs, skylights, vent stacks, hatches, solar rows (modern / glass), and on homes
 * planters, dishes and old water tanks. Every item stays inside its cell and clear of `used`, so nothing shares a
 * face plane (no z-fighting). Near LOD gets the 3D items; the far pass gets one flat patch per item.
 * Nothing here is emissive, so dark lots stay dark.
 */
function emitRoofFill(
  f: Frame,
  a0: number,
  b0: number,
  a1: number,
  b1: number,
  y: number,
  seed: number,
  use: RoofKitName,
  era: number,
  glass: boolean,
  far: boolean,
  used: number[][]
): void {
  const du = a1 - a0, dv = b1 - b0;
  const nu = Math.floor(du / ROOF_FILL_CELL), nv = Math.floor(dv / ROOF_FILL_CELL);
  if (nu * nv < 3) return; // small roofs: the preset already reads as furnished
  const cu = du / nu, cv = dv / nv;
  const modern = era >= 5 || glass;
  const kit = ROOF_KIT[use].filter(([k]) => (k === 'solar' ? modern : k === 'tank' ? era <= 4 : k === 'dish' ? era >= 4 : true));
  const total = kit.reduce((a, [, w]) => a + w, 0);
  const density = use === 'residential' || use === 'deck' ? 0.5 : 0.6;
  const M = 0.012; // clearance to anything already placed
  const free = (r: number[]): boolean => !used.some((q) => q[0] < r[2] + M && r[0] < q[2] + M && q[1] < r[3] + M && r[1] < q[3] + M);
  for (let i = 0; i < nu; i++) {
    for (let j = 0; j < nv; j++) {
      const h = (n: number): number => hash01(seed * 13 + i * 31, j * 17 + n, 907);
      if (h(0) > density) continue;
      let pickW = h(1) * total;
      let kind: RoofKit = kit[0][0];
      for (const [k, w] of kit) {
        if ((pickW -= w) < 0) {
          kind = k;
          break;
        }
      }
      // footprint inside the cell (8 mm margin), jittered
      const maxS = Math.min(cu, cv) - 0.016;
      let su: number, sv: number;
      if (kind === 'solar') {
        su = Math.min(cu - 0.016, 0.13);
        sv = Math.min(cv - 0.016, 0.075);
      } else if (kind === 'condenser') {
        su = Math.min(maxS, 0.1);
        sv = Math.min(maxS, 0.045);
      } else {
        const lo = kind === 'vents' || kind === 'hatch' || kind === 'dish' ? 0.04 : 0.05;
        su = Math.min(maxS, lo + h(2) * 0.05);
        sv = Math.min(maxS, lo + h(3) * 0.05);
      }
      if (su < 0.035 || sv < 0.035) continue;
      const pu = a0 + i * cu + 0.008 + su / 2 + h(4) * (cu - 0.016 - su);
      const pv = b0 + j * cv + 0.008 + sv / 2 + h(5) * (cv - 0.016 - sv);
      const r = [pu - su / 2, pv - sv / 2, pu + su / 2, pv + sv / 2];
      if (!free(r)) continue;
      used.push(r);
      const wa = f.p(r[0], y, r[1]), wb = f.p(r[2], y, r[3]);
      const wbb = [Math.min(wa[0], wb[0]), Math.min(wa[2], wb[2]), Math.max(wa[0], wb[0]), Math.max(wa[2], wb[2]), wa[1]];
      const col = pick(HVAC_COLS, h(6));
      // each item is its own clutter record so a block built later on this roof cuts just the items it covers
      const bats = [f.b.s, f.b.e, f.b.g, f.b.m].map((b) => b.sink ?? b);
      const starts = bats.map((b) => b.pos.length / 3);
      emitRoofFillItem(f, kind, r, pu, pv, su, sv, y, col, far, h);
      const log = clutterLog.get(f);
      if (log) {
        const rec: ClutterRec = { bb: wbb, ranges: [], item: true };
        for (let k = 0; k < bats.length; k++) {
          const end = bats[k].pos.length / 3;
          if (end > starts[k]) rec.ranges.push({ b: bats[k], v0: starts[k], v1: end });
        }
        log.push(rec);
      }
    }
  }
}

/** One fill item (see emitRoofFill); `h(n)` is the cell's hash stream. */
function emitRoofFillItem(f: Frame, kind: RoofKit, r: number[], pu: number, pv: number, su: number, sv: number, y: number, col: RGB, far: boolean, h: (n: number) => number): void {
  const s = f.b.s;
  if (far) {
    const fc = kind === 'solar' ? SOLAR_PANEL_COL : kind === 'skylight' ? SKYLIGHT_COL : kind === 'planter' ? P.hedge : shade(col, 1.08);
    f.flat(kind === 'skylight' ? f.b.g : s, r[0], r[1], r[2], r[3], y + 0.012, fc);
    return;
  }
  switch (kind) {
    case 'hvac':
      hvac(f, pu, pv, y, su, sv, 0.022 + h(7) * 0.022, col);
      break;
    case 'condenser': {
      // two fan units side by side, a gap between them so their side faces never touch
      const w = (su - 0.006) / 2;
      for (const k of [-1, 1]) {
        const uu = pu + k * (w / 2 + 0.003);
        f.box(s, uu, y, pv, w, 0.022, sv, col, { top: shade(col, 1.08) });
        f.cyl(f.b.m, uu, y + 0.022, pv, Math.min(w, sv) * 0.34, 0.004, P.steelDark, 6);
      }
      break;
    }
    case 'skylight':
      f.box(s, pu, y, pv, su, 0.008, sv, shade(P.hvac, 0.9));
      f.box(f.b.g, pu, y + 0.008, pv, su - 0.01, 0.01, sv - 0.01, SKYLIGHT_COL, { top: shade(SKYLIGHT_COL, 1.12) });
      break;
    case 'vents': {
      const n = 2 + Math.floor(h(8) * 2);
      for (let k = 0; k < n; k++) {
        const vu = r[0] + 0.01 + (k / Math.max(1, n - 1)) * (su - 0.02);
        const vv = pv + (h(9 + k) - 0.5) * (sv - 0.02);
        f.cyl(f.b.m, vu, y, vv, 0.006, 0.026 + h(12 + k) * 0.03, P.steelDark, 5, 0.006, P.steel);
      }
      break;
    }
    case 'hatch':
      f.box(s, pu, y, pv, su, 0.016, sv, shade(P.concrete[0], 0.92), { top: shade(P.hvac, 0.84) });
      break;
    case 'solar':
      f.rbox(f.b.m, r[0] + 0.01, r[1] + 0.006, r[2] - 0.01, r[1] + 0.014, y, 0.021, P.steelDark);
      f.rbox(f.b.m, r[0] + 0.01, r[3] - 0.014, r[2] - 0.01, r[3] - 0.006, y, 0.008, P.steelDark);
      f.quad(s, [r[0], y + 0.008, r[3]], [r[2], y + 0.008, r[3]], [r[2], y + 0.025, r[1]], [r[0], y + 0.025, r[1]], SOLAR_PANEL_COL);
      break;
    case 'planter':
      f.box(s, pu, y, pv, su, 0.014, sv, shade(P.wood, 0.9), { top: rgb('#5a4630') });
      f.dome(s, pu, y + 0.014, pv, Math.min(su, sv) * 0.42, pick([P.hedge, rgb('#4f8f3a'), rgb('#6aa05a')], h(10)), 6, 2, 1.1);
      break;
    case 'dish':
      f.box(s, pu, y, pv, 0.02, 0.012, 0.02, P.steelDark);
      f.cyl(s, pu + 0.004, y + 0.012, pv, 0.017, 0.006, P.white, 6, 0.004);
      break;
    case 'tank':
      waterTank(f, pu, pv, y, Math.min(0.75, Math.min(su, sv) / 0.09));
      break;
  }
}

/* ------------------------------------------------------------------------------------------ */
/* Classical details                                                                           */
/* ------------------------------------------------------------------------------------------ */
/** Row of columns along u at v, from u0 to u1, with entablature and optional pediment. */
export function portico(f: Frame, u0: number, u1: number, v: number, depth: number, y: number, colH: number, n: number, col: RGB, pediment = true, roofCol?: RGB): number {
  const s = f.b.s;
  // steps
  f.rbox(s, u0 - 0.02, v - depth - 0.0, u1 + 0.02, v + 0.03, y, 0.02, shade(col, 0.9));
  f.rbox(s, u0 - 0.01, v - depth, u1 + 0.01, v + 0.015, y + 0.02, 0.015, shade(col, 0.95));
  const cy = y + 0.035;
  const r = Math.min(0.022, ((u1 - u0) / n) * 0.22);
  for (let i = 0; i < n; i++) {
    const cu = u0 + ((i + 0.5) / n) * (u1 - u0);
    f.cyl(s, cu, cy, v - r - 0.004, r, colH, col, 8);
    f.box(s, cu, cy + colH - 0.008, v - r - 0.004, r * 2.6, 0.01, r * 2.6, shade(col, 1.05));
  }
  const ey = cy + colH;
  // dentil course under the cornice edge
  if (pediment && n <= 8) nearOnly(f, () => {
    const k = Math.min(16, Math.round((u1 - u0) / 0.035));
    for (let i = 0; i < k; i++) {
      const du = u0 + ((i + 0.5) / k) * (u1 - u0);
      f.face(s, du, v + 0.005, 0, 1, -0.006, 0.006, ey + 0.027, ey + 0.037, shade(col, 1.12), 0, 0.0025);
    }
  });
  f.rbox(s, u0 - 0.01, v - depth, u1 + 0.01, v + 0.005, ey, 0.04, shade(col, 1.02));
  let top = ey + 0.04;
  if (pediment) {
    const ph = (u1 - u0) * 0.2;
    const rc = roofCol ?? shade(col, 0.92);
    // pediment as gable with ridge along v (gable end faces front at v + 0.0135)
    f.gable(s, (u0 + u1) / 2, top, v - depth / 2, u1 - u0 + 0.02, depth + 0.015, ph, rc, false, 0.006);
    // tympanum front face placed proud of gable front (v + 0.014)
    f.tri(s, [u0 - 0.006, top, v + 0.014], [u1 + 0.006, top, v + 0.014], [(u0 + u1) / 2, top + ph, v + 0.014], shade(col, 0.97));
    const base = top;
    if (pediment && n <= 8) nearOnly(f, () => {
      // carved roundel in the tympanum and blocks standing on the pediment's corners
      const um = (u0 + u1) / 2, rr = ph * 0.24, ym = base + ph * 0.38, z = v + 0.0165;
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2, b = ((i + 1) / 8) * Math.PI * 2;
        f.tri(s, [um, ym, z], [um + Math.cos(a) * rr, ym + Math.sin(a) * rr, z], [um + Math.cos(b) * rr, ym + Math.sin(b) * rr, z], shade(col, 0.8));
      }
      for (const au of [u0 + 0.002, u1 - 0.002]) f.box(s, au, base, v + 0.006, 0.014, 0.022, 0.014, shade(col, 1.08));
    });
    top += ph;
  }
  return top;
}

/** Drum + dome + lantern. Returns top y. */
export function domeOnDrum(f: Frame, u: number, v: number, y: number, r: number, drumH: number, wall: RGB, domeCol: RGB, colonnade = true, lit = 0.67): number {
  const s = f.b.s;
  f.cyl(s, u, y, v, r * 1.12, 0.03, shade(wall, 0.95), 14);
  f.cyl(s, u, y + 0.03, v, r, drumH, wall, 14);
  if (colonnade) {
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      f.cyl(s, u + Math.cos(a) * r * 1.08, y + 0.03, v + Math.sin(a) * r * 1.08, 0.008, drumH - 0.01, shade(wall, 1.06), 5);
    }
    // drum windows
    const wy0 = y + 0.03 + Math.min(0.02, drumH * 0.18);
    const wy1 = y + 0.03 + Math.max(drumH * 0.78, Math.min(drumH - 0.01, 0.035));
    if (wy1 > wy0 + 0.005) {
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2 + 0.2;
        const ca = Math.cos(a), sa = Math.sin(a);
        const isLit = lit > 0 && i % 3 !== 0;
        f.face(isLit ? f.b.e : s, u + ca * r, v + sa * r, ca, sa, -0.012, 0.012, wy0, wy1, P.winDay, isLit ? 2.65 : 0, 0.004);
      }
    }
  }
  const dy = y + 0.03 + drumH;
  f.cyl(s, u, dy, v, r * 1.06, 0.015, shade(wall, 1.04), 14);
  f.dome(s, u, dy + 0.015, v, r, domeCol, 14, 5, 1.15);
  // ribs
  const top = dy + 0.015 + r * 1.15;
  f.cyl(s, u, top - 0.01, v, r * 0.2, 0.06, wall, 8);
  f.dome(s, u, top + 0.05, v, r * 0.22, domeCol, 8, 2, 1.2);
  f.cyl(f.b.m, u, top + 0.05 + r * 0.25, v, 0.005, 0.07, P.gold, 4);
  return top + 0.12;
}

const CLOCK_BEZEL = rgb('#6b5431');
const CLOCK_HAND = rgb('#2a2a2a');

/** Clock face (emissive cream disc approximated as octagon) on a face. */
export function clockFace(f: Frame, cu: number, cv: number, nu: number, nv: number, y: number, r: number, isLit = true): void {
  const tu = nv, tv = -nu;
  const c: V3 = [cu + nu * 0.006, y, cv + nv * 0.006];
  const seg = 10;
  for (let i = 0; i < seg; i++) {
    const a0 = (i / seg) * Math.PI * 2, a1 = ((i + 1) / seg) * Math.PI * 2;
    const p = (a: number): V3 => [c[0] + tu * Math.cos(a) * r, y + Math.sin(a) * r, c[2] + tv * Math.cos(a) * r];
    f.tri(isLit ? f.b.e : f.b.s, c, p(a0), p(a1), isLit ? rgb('#efe6c8') : shade(rgb('#efe6c8'), 0.72), isLit ? 2.78 : 0);
  }
  f.face(f.b.s, cu, cv, nu, nv, -r * 0.08, r * 0.08, y, y + r * 0.8, rgb('#2a2a2a'), 0, 0.008);
  trim(f, () => {
    // moulded bezel, minute hand and (on larger dials) the quarter-hour marks
    // the bezel is a shallow cone standing proud at its inner edge
    const q = (a: number, rr: number, off: number): V3 => [cu + nu * off + tu * Math.cos(a) * rr, y + Math.sin(a) * rr, cv + nv * off + tv * Math.cos(a) * rr];
    for (let i = 0; i < seg; i++) {
      const a0 = (i / seg) * Math.PI * 2, a1 = ((i + 1) / seg) * Math.PI * 2;
      rawQuad(f, f.b.s, q(a0, r * 0.97, 0.0104), q(a0, r * 1.22, 0.0064), q(a1, r * 1.22, 0.0064), q(a1, r * 0.97, 0.0104), CLOCK_BEZEL);
    }
    rawFace(f, cu, cv, nu, nv, r * 0.1, r * 0.66, y - r * 0.06, y + r * 0.06, CLOCK_HAND, 0.0095);
    if (r < 0.032) return;
    const w = r * 0.06, i0 = r * 0.72, i1 = r * 0.93;
    for (const [ta, tb, ya, yb] of [[-w, w, i0, i1], [-w, w, -i1, -i0], [i0, i1, -w, w], [-i1, -i0, -w, w]]) {
      rawFace(f, cu, cv, nu, nv, ta, tb, y + ya, y + yb, CLOCK_HAND, 0.0095);
    }
  });
}

/* ------------------------------------------------------------------------------------------ */
/* Site props                                                                                  */
/* ------------------------------------------------------------------------------------------ */
export function lawn(f: Frame, u0: number, v0: number, u1: number, v1: number, col = P.lawn, y = 0): void {
  const c = seasonLawnCol(col);
  f.rbox(f.b.s, u0, v0, u1, v1, y, 0.008, shade(c, 0.85), { top: c });
}

export function pad(f: Frame, u0: number, v0: number, u1: number, v1: number, col: RGB, y = 0, h = 0.008): void {
  const safeH = Math.max(0.006, h);
  f.rbox(f.b.s, u0, v0, u1, v1, y, safeH, shade(col, 0.85), { top: col });
}

export function lampPost(f: Frame, u: number, v: number, y = 0, h = 0.09, lit = true): void {
  detail(f, () => lampPostRaw(f, u, v, y, h, lit));
}
/** Same lantern head as the V1 street lamps (roads/surfaceRoads.ts vintage): glowing lens, dark cap, under-plate. */
const LAMP_HEAD = rgb('#2f343a');
const LAMP_LENS = rgb('#fef08a');
function lampPostRaw(f: Frame, u: number, v: number, y: number, h: number, lit: boolean): void {
  f.box(f.b.m, u, y, v, 0.007, h - 0.049, 0.007, P.steelDark);
  f.box(f.b.s, u, y + h - 0.049, v, 0.019, 0.004, 0.019, LAMP_HEAD);
  // lens is emissive only when the lot is powered; otherwise a dull unlit glass body (nothing emissive on dark lots)
  if (lit) f.box(f.b.e, u, y + h - 0.045, v, 0.016, 0.024, 0.016, LAMP_LENS, { e: 2.75 });
  else f.box(f.b.s, u, y + h - 0.045, v, 0.016, 0.024, 0.016, rgb('#8b9096'));
  f.cyl(f.b.s, u, y + h - 0.021, v, 0.014, 0.016, LAMP_HEAD, 4, 0);
  if (h >= 0.072) {
    // cast base and the ladder arm under the lantern
    trim(f, () => {
      f.cyl(f.b.m, u, y, v, 0.0128, 0.0137, LAMP_HEAD, 3, 0.0078);
      f.box(f.b.m, u, y + h - 0.061, v, 0.028, 0.0042, 0.0042, LAMP_HEAD);
    });
  }
}

export function bench(f: Frame, u: number, v: number, alongU: boolean, y = 0): void {
  detail(f, () => {
    const s = f.b.s;
    // inset iron legs, a slatted wooden seat and a back rail along the far side
    f.box(s, u, y, v, alongU ? 0.042 : 0.012, 0.0128, alongU ? 0.012 : 0.042, P.steelDark);
    f.box(s, u, y + 0.0128, v, alongU ? 0.05 : 0.016, 0.0057, alongU ? 0.016 : 0.05, P.wood);
    f.box(s, alongU ? u : u - 0.0059, y + 0.0185, alongU ? v - 0.0059 : v, alongU ? 0.05 : 0.0042, 0.0155, alongU ? 0.0042 : 0.05, P.wood, { top: P.woodLight });
  });
}

export function car(f: Frame, u: number, v: number, alongU: boolean, col: RGB, y = 0): void {
  const L = 0.07, W = 0.034;
  f.box(f.b.m, u, y + 0.006, v, alongU ? L : W, 0.018, alongU ? W : L, col);
  detail(f, () => f.box(f.b.g, u, y + 0.024, v, alongU ? L * 0.55 : W * 0.9, 0.013, alongU ? W * 0.9 : L * 0.55, P.winDay));
  trim(f, () => {
    // a painted roof on the glasshouse (lean for car-heavy lots like park-and-ride)
    const a = (alongU ? L * 0.46 : W * 0.82) / 2, b = (alongU ? W * 0.82 : L * 0.46) / 2;
    const top = y + 0.0388;
    rawQuad(f, f.b.m, [u - a, top, v + b], [u + a, top, v + b], [u + a, top, v - b], [u - a, top, v - b], shade(col, 1.12));
  });
}

export function container(f: Frame, u: number, y: number, v: number, alongU: boolean, col: RGB): void {
  const L = 0.2, W = 0.07, H = 0.07;
  f.box(f.b.m, u, y, v, alongU ? L : W, H, alongU ? W : L, col, { top: shade(col, 1.1) });
}

/** Post spacing along a fence run. */
const FENCE_BAY = 0.95;

/** What `fence` is standing in for, read from its colour: a clipped hedge, a masonry wall, or an open fence. */
function fenceKind(col: RGB, h: number): 'hedge' | 'wall' | 'open' {
  const [r, g, b] = col;
  if (g > r * 1.08 && g > b * 1.08) return 'hedge';
  // warm stone, stucco and adobe (pale or tall); iron, steel, white paint and dark timber read as open rails
  if (r > b * 1.2 && r < b * 3.5 && (lum(col) > 0.27 || (h >= 0.044 && g > r * 0.6))) return 'wall';
  return 'open';
}

/** Square piers with a lighter head at the corners of a solid wall and either side of its gateway. */
function wallPiers(f: Frame, u0: number, v0: number, u1: number, v1: number, h: number, col: RGB, gapFront: number, y: number): void {
  const s = f.b.s;
  const um = (u0 + u1) / 2;
  const at: [number, number][] = [[u0 + 0.003, v0 + 0.003], [u1 - 0.003, v0 + 0.003], [u0 + 0.003, v1 - 0.003], [u1 - 0.003, v1 - 0.003]];
  if (gapFront > 0 && gapFront < u1 - u0 - 0.05) at.push([um - gapFront / 2 - 0.0048, v1 - 0.003], [um + gapFront / 2 + 0.0048, v1 - 0.003]);
  const head = litEdge(cityWall(f, col), 0.4);
  for (const [u, v] of at) f.box(s, u, y, v, 0.0112, h + 0.0085, 0.0112, col, { top: head });
}

/** Near-LOD fence: corner and gate posts with intermediate posts, and two rails you can see through. */
function fenceOpen(f: Frame, u0: number, v0: number, u1: number, v1: number, h: number, col: RGB, gapFront: number, y: number): void {
  const s = f.b.s;
  const a = u0 + 0.003, b = u1 - 0.003, c = v0 + 0.003, d = v1 - 0.003;
  if (b - a < 0.01 || d - c < 0.01) return;
  const rail = cityWall(f, col);
  const post = (u: number, v: number, size = 0.0096, over = 0.004): void => f.box(s, u, y, v, size, h + over, size, col);
  const rails = (ua: number, va: number, ub: number, vb: number): void => {
    const alongU = va === vb;
    const hw = 0.0022;
    const [p0, p1] = alongU ? [Math.min(ua, ub), Math.max(ua, ub)] : [Math.min(va, vb), Math.max(va, vb)];
    const at = (t: number, side: number, yy: number): V3 => (alongU ? [t, yy, va + side] : [ua + side, yy, t]);
    for (const [ry, rh] of h >= 0.036 ? [[h - 0.008, 0.0065], [h * 0.36, 0.0055]] : [[h - 0.007, 0.0065]]) {
      const lo = y + ry, hi = lo + rh;
      if (alongU) {
        rawQuad(f, s, at(p0, hw, lo), at(p1, hw, lo), at(p1, hw, hi), at(p0, hw, hi), rail);
        rawQuad(f, s, at(p1, -hw, lo), at(p0, -hw, lo), at(p0, -hw, hi), at(p1, -hw, hi), rail);
      } else {
        rawQuad(f, s, at(p1, hw, lo), at(p0, hw, lo), at(p0, hw, hi), at(p1, hw, hi), rail);
        rawQuad(f, s, at(p0, -hw, lo), at(p1, -hw, lo), at(p1, -hw, hi), at(p0, -hw, hi), rail);
      }
    }
  };
  /** Rails over the run plus the posts between its ends (ends are posted by the caller). */
  const run = (ua: number, va: number, ub: number, vb: number): void => {
    const len = Math.abs(ub - ua) + Math.abs(vb - va);
    if (len < 0.012) return;
    rails(ua, va, ub, vb);
    const n = Math.min(2, Math.max(1, Math.ceil(len / FENCE_BAY)));
    for (let i = 1; i < n; i++) post(ua + ((ub - ua) * i) / n, va + ((vb - va) * i) / n);
  };
  post(a, c);
  post(b, c);
  post(a, d);
  post(b, d);
  run(a, c, b, c);
  run(a, c, a, d);
  run(b, c, b, d);
  if (gapFront <= 0) {
    run(a, d, b, d);
    return;
  }
  const um = (u0 + u1) / 2;
  const g0 = um - gapFront / 2 - 0.004, g1 = um + gapFront / 2 + 0.004;
  // taller gate posts flank the opening (only where the opening is narrower than the run)
  if (g0 > a + 0.012) {
    run(a, d, g0, d);
    post(g0, d, 0.0134, 0.012);
  }
  if (g1 < b - 0.012) {
    run(g1, d, b, d);
    post(g1, d, 0.0134, 0.012);
  }
}

export function fence(f: Frame, u0: number, v0: number, u1: number, v1: number, h: number, col: RGB, gapFront = 0, y = 0): void {
  const th = 0.006;
  const s = f.b.s;
  const um = (u0 + u1) / 2;
  // the far LOD keeps the plain solid run; near it is posts and rails
  const solid = (): void => {
    if (gapFront > 0) {
      f.rbox(s, u0, v1 - th, um - gapFront / 2, v1, y, h, col);
      f.rbox(s, um + gapFront / 2, v1 - th, u1, v1, y, h, col);
    } else f.rbox(s, u0, v1 - th, u1, v1, y, h, col);
    f.rbox(s, u0, v0, u1, v0 + th, y, h, col);
    f.rbox(s, u0, v0, u0 + th, v1, y, h, col);
    f.rbox(s, u1 - th, v0, u1, v1, y, h, col);
  };
  if (s.sink !== null && s.sink === s.lodFar) {
    solid();
    return;
  }
  const kind = fenceKind(col, h);
  if (kind !== 'open') {
    solid();
    if (kind === 'wall') trim(f, () => wallPiers(f, u0, v0, u1, v1, h, col, gapFront, y));
    return;
  }
  farOnly(f, solid);
  detail(f, () => fenceOpen(f, u0, v0, u1, v1, h, col, gapFront, y));
}

/** Raised stone rim round the basin and a flared middle bowl on the stem. */
function fountainTrim(f: Frame, u: number, v: number, r: number, y: number): void {
  const s = f.b.s;
  const stone = litEdge(P.limestone[2], 0.35);
  const seg = 12;
  const at = (a: number, rr: number, yy: number): V3 => [u + Math.cos(a) * rr, yy, v + Math.sin(a) * rr];
  const ro = r * 1.04, ri = r * 0.89, lo = y + 0.02, hi = y + 0.035;
  for (let i = 0; i < seg; i++) {
    const a0 = (i / seg) * Math.PI * 2, a1 = ((i + 1) / seg) * Math.PI * 2;
    rawQuad(f, s, at(a0, ro, lo), at(a0, ro, hi), at(a1, ro, hi), at(a1, ro, lo), stone);
    rawQuad(f, s, at(a0, ri, hi), at(a1, ri, hi), at(a1, ro, hi), at(a0, ro, hi), stone);
    rawQuad(f, s, at(a1, ri, lo + 0.006), at(a1, ri, hi), at(a0, ri, hi), at(a0, ri, lo + 0.006), stone);
  }
  f.cyl(s, u, y + 0.037, v, r * 0.22, 0.012, P.limestone[0], 8, r * 0.56);
}

/**
 * Basin fountain. `staticJet` forces the static water cone even in live renderer chunks: pass it from callers whose
 * fountains `KineticInfra3D` does not track (its `FOUNTAIN_STRUCTURES` table), or the basin renders dry.
 */
export function fountain(f: Frame, u: number, v: number, r: number, y = 0, lit = true, staticJet = false): void {
  const s = f.b.s;
  f.cyl(s, u, y, v, r, 0.025, P.limestone[2], 12);
  f.cyl(f.b.g, u, y + 0.026, v, r * 0.86, 0.002, P.water, 12, r * 0.86);
  f.cyl(s, u, y, v, r * 0.18, 0.06, P.limestone[0], 8);
  f.cyl(s, u, y + 0.06, v, r * 0.4, 0.01, P.limestone[2], 8);
  if (lit) {
    // When `f.b.flag` is present (live 3D renderer chunks), `KineticInfra3D` draws animated arcing water jets for
    // the structures it tracks, so skip the redundant static rigid cone unless the caller is untracked (`staticJet`).
    if (staticJet || !f.b.flag) {
      f.cyl(f.b.g, u, y + 0.07, v, r * 0.08, 0.05, rgb('#cfeaf5'), 6, 0.002);
    }
    // subtle steady underwater uplights (`e = 2.42` architectural band, zero 7 Hz neon flicker)
    for (const [du, dv] of [[0.45, 0], [-0.45, 0], [0, 0.45], [0, -0.45]]) {
      f.flat(f.b.e, u + du * r - 0.01, v + dv * r - 0.01, u + du * r + 0.01, v + dv * r + 0.01, y + 0.029, rgb('#9ee8ff'), 2.42);
    }
  }
  if (r >= 0.045) trim(f, () => fountainTrim(f, u, v, r, y));
}

/**
 * Legacy static tower crane helper (mast at `(u, v)`, jib along `+u`).
 * Active under-construction lots now route through `constructionSite3d.ts` (`buildConstructionSite3D`),
 * which pairs stationary lattice crane masts with the live slewing jibs in `dynamic/constructionAnim.ts`.
 */
export function towerCrane(f: Frame, u: number, v: number, h: number, jib: number, rotJibU = true, isLit = true): void {
  const m = f.b.m;
  const Y = P.yellow;
  f.box(f.b.s, u, 0, v, 0.08, 0.02, 0.08, P.concrete[1]);
  f.box(m, u, 0.02, v, 0.035, h, 0.035, Y);
  // lattice hint: dark inner stripes
  for (let y = 0.06; y < h; y += 0.08) f.box(m, u, 0.02 + y, v, 0.038, 0.006, 0.038, shade(Y, 0.7));
  const jy = 0.02 + h;
  if (rotJibU) {
    f.box(m, u + jib / 2 - 0.08, jy, v, jib, 0.022, 0.022, Y);
    f.box(m, u - 0.12, jy - 0.02, v, 0.08, 0.035, 0.04, P.concrete[2]);
  } else {
    f.box(m, u, jy, v + jib / 2 - 0.08, 0.022, 0.022, jib, Y);
    f.box(m, u, jy - 0.02, v - 0.12, 0.04, 0.035, 0.08, P.concrete[2]);
  }
  f.box(m, u, jy + 0.022, v, 0.012, 0.07, 0.012, Y);
  f.box(isLit ? f.b.e : f.b.s, rotJibU ? u + 0.03 : u, jy - 0.035, rotJibU ? v : v + 0.03, 0.03, 0.03, 0.03, P.winDay, isLit ? { e: 1 } : {});
}

/** Civic/military flagpole with wind-fluttering pennant (`f.b.flag` when present, static box fallback in tests). */
export function flagPole(f: Frame, u: number, v: number, y: number, h: number, col: RGB): void {
  // a stone footing for poles planted near the ground (roof poles sit on their own building)
  if (y < 0.12) trim(f, () => rawBox(f, u - 0.013, v - 0.013, u + 0.013, v + 0.013, y, 0.0125, P.concrete[0]));
  detail(f, () => {
    const fl = f.b.flag;
    if (fl) {
      f.cyl(f.b.m, u, y, v, 0.0065, h, P.white, 6);
      // Brass flagpole finial cap for a crisp top silhouette
      f.cyl(f.b.m, u, y + h, v, 0.0095, 0.011, P.gold, 6, 0.004);
      // 6-segment double-sided waving cloth strip extending along +u; `aEmis` carries hoist-to-fly 0..1
      const segs = 6;
      const uStart = u + 0.005;
      const len = 0.098;
      const yTop = y + h - 0.002;
      const flagH = 0.048;
      const nx = f.Vx;
      const nz = f.Vz;
      fl.useEmis = true;
      for (let i = 0; i < segs; i++) {
        const t0 = i / segs;
        const t1 = (i + 1) / segs;
        const ua = uStart + len * t0;
        const ub = uStart + len * t1;
        // Slight pennant taper + subtle hoist-band shading gradient for strong play-zoom readability
        const tap0 = t0 * 0.007;
        const tap1 = t1 * 0.007;
        const s0 = 0.88 + t0 * 0.16;
        const s1 = 0.88 + t1 * 0.16;
        const r0 = Math.min(1, col[0] * s0), g0 = Math.min(1, col[1] * s0), b0 = Math.min(1, col[2] * s0);
        const r1 = Math.min(1, col[0] * s1), g1 = Math.min(1, col[1] * s1), b1 = Math.min(1, col[2] * s1);
        const p00 = f.p(ua, yTop - flagH + tap0, v);
        const p10 = f.p(ub, yTop - flagH + tap1, v);
        const p11 = f.p(ub, yTop - tap1 * 0.35, v);
        const p01 = f.p(ua, yTop - tap0 * 0.35, v);
        fl.pushVertex(p00[0], p00[1], p00[2], nx, 0, nz, r0, g0, b0, t0);
        fl.pushVertex(p10[0], p10[1], p10[2], nx, 0, nz, r1, g1, b1, t1);
        fl.pushVertex(p11[0], p11[1], p11[2], nx, 0, nz, r1, g1, b1, t1);
        fl.pushVertex(p00[0], p00[1], p00[2], nx, 0, nz, r0, g0, b0, t0);
        fl.pushVertex(p11[0], p11[1], p11[2], nx, 0, nz, r1, g1, b1, t1);
        fl.pushVertex(p01[0], p01[1], p01[2], nx, 0, nz, r0, g0, b0, t0);
      }
    } else {
      f.cyl(f.b.m, u, y, v, 0.005, h, P.white, 6);
      f.box(f.b.s, u + 0.028, y + h - 0.032, v, 0.052, 0.028, 0.004, col);
    }
  });
}

/** Glowing bronze brazier for shrines, wonders, watchtowers. */
export function brazier(f: Frame, u: number, v: number, y: number, s = 1, lit = true): void {
  f.cyl(f.b.m, u, y, v, 0.022 * s, 0.038 * s, P.steelDark, 6, 0.028 * s);
  if (lit) {
    f.box(f.b.e, u, y + 0.038 * s, v, 0.028 * s, 0.024 * s, 0.028 * s, rgb('#ff8a24'), { e: 1 });
  }
}

/** Ember/scorch patches for burning structures (`t.onFire > 0`). */
export function fireAccents(f: Frame, hu: number, hv: number, y: number, seed: number): void {
  for (let i = 0; i < 4; i++) {
    const u = (hash01(seed, i, 701) - 0.5) * (hu * 1.1);
    const v = (hash01(seed, i, 702) - 0.5) * (hv * 1.1);
    f.box(f.b.e, u, y + 0.01, v, 0.04, 0.045, 0.04, i % 2 === 0 ? rgb('#f97316') : rgb('#fde047'), { e: 1 });
  }
}

/**
 * Structural decay accents for heavily damaged / broken-down buildings (`hp < 45% maxHp`, not on fire):
 * spilled masonry rubble at the front corners + a matte yellow/charcoal condemned hazard sawhorse on the street apron.
 * Zero emissives (`f.b.s` only) and elevated cleanly above standard `0.008..0.010` lot pads to avoid coplanar overlap.
 */
export function damagedAccents(f: Frame, hu: number, hv: number, seed: number): void {
  const s = f.b.s;
  const base = 0.013;
  const conc = rgb('#6e685f');
  const brick = rgb('#6c483d');
  const dust = rgb('#857c70');
  const hazY = rgb('#c49a2c');
  const hazK = rgb('#2b2927');
  const wood = rgb('#5b4632');

  // Street-front condemned hazard sawhorse barricade (matte, zero emissives)
  const bv = hv - 0.052;
  const bu = (hash01(seed, 1, 720) - 0.5) * Math.min(0.18, hu * 0.5);
  f.box(s, bu - 0.068, base, bv, 0.014, 0.046, 0.014, wood);
  f.box(s, bu + 0.068, base, bv, 0.014, 0.046, 0.014, wood);
  // Alternating matte yellow / charcoal hazard rail segments
  f.box(s, bu - 0.045, base + 0.032, bv, 0.045, 0.018, 0.016, hazY);
  f.box(s, bu, base + 0.032, bv, 0.045, 0.018, 0.016, hazK);
  f.box(s, bu + 0.045, base + 0.032, bv, 0.045, 0.018, 0.016, hazY);

  // Spilled masonry rubble piles at front-left & front-right corners
  const cu = -hu + 0.085;
  const cv = hv - 0.075;
  f.box(s, cu, base, cv, 0.062, 0.026, 0.052, conc, { rotY: 0.35 });
  f.box(s, cu + 0.046, base, cv - 0.018, 0.044, 0.019, 0.038, brick, { rotY: -0.45 });
  f.box(s, cu + 0.012, base + 0.026, cv - 0.005, 0.036, 0.016, 0.03, dust, { rotY: 0.7 });
  const ru = hu - 0.085;
  f.box(s, ru, base, cv + 0.01, 0.052, 0.022, 0.042, brick, { rotY: -0.28 });
  f.box(s, ru - 0.038, base, cv - 0.012, 0.036, 0.015, 0.032, conc, { rotY: 0.52 });
}

/**
 * Neglect accents for abandoned / boarded-up lots (`isAbandonedLook(t)`, not on fire):
 * overgrown curb weed tufts, stacked weathered boarding planks, and matte dark refuse bags along the front apron.
 * Zero emissives (`f.b.s` only) and elevated cleanly above standard `0.008..0.010` lot pads.
 */
export function abandonedAccents(f: Frame, hu: number, hv: number, seed: number): void {
  const s = f.b.s;
  const base = 0.013;
  const weedA = rgb('#4a5c2f');
  const weedB = rgb('#5d6536');
  const plank = rgb('#7a6042');
  const plankDark = rgb('#5e4831');
  const bag = rgb('#35383c');
  const crate = rgb('#6a553e');

  // Overgrown curb weeds along the front edge
  for (let i = 0; i < 4; i++) {
    const u = -hu + 0.09 + (i / 3) * Math.max(0.12, hu * 2 - 0.18) + (hash01(seed, i, 731) - 0.5) * 0.05;
    const v = hv - 0.045 - hash01(seed, i, 732) * 0.035;
    const h = 0.028 + hash01(seed, i, 733) * 0.022;
    f.cyl(s, u, base, v, 0.024, h, i % 2 === 0 ? weedA : weedB, 5, 0.004);
  }
  // Leaning / stacked weathered boarding planks & refuse bags by the front stoop
  const pu = hu - 0.095;
  const pv = hv - 0.068;
  f.box(s, pu, base, pv, 0.072, 0.014, 0.024, plank, { rotY: 0.18 });
  f.box(s, pu - 0.005, base + 0.014, pv + 0.002, 0.064, 0.012, 0.022, plankDark, { rotY: -0.14 });
  const bu = -hu + 0.09;
  f.box(s, bu, base, pv, 0.04, 0.028, 0.036, bag, { rotY: 0.3 });
  f.box(s, bu + 0.044, base, pv + 0.008, 0.034, 0.024, 0.03, crate, { rotY: -0.22 });
}

/**
 * Legacy generic construction site helper (kept exported for backwards compatibility).
 * Active under-construction lots now route through `constructionSite3d.ts` (`buildConstructionSite3D`)
 * for tier- and stage-aware static geometry aligned with `constructionLayout.ts`.
 */
export function constructionSite(f: Frame, hu: number, hv: number, targetH: number, progress: number, seed: number, isLit = true): void {
  const s = f.b.s, m = f.b.m;
  const u0 = -hu + MARGIN, u1 = hu - MARGIN, v0 = -hv + MARGIN, v1 = hv - MARGIN;
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, rgb('#a8946f'));
  fence(f, -hu + 0.025, -hv + 0.025, hu - 0.025, hv - 0.025, 0.035, rgb('#c9c2b0'), 0.12);
  const p = Math.max(0.05, Math.min(1, progress / 100));
  const H = Math.max(FLOOR_H, targetH * p);
  const floors = Math.max(1, Math.round(H / FLOOR_H));
  const conc = P.concrete[2];
  const bu0 = u0 + 0.04, bu1 = u1 - 0.04, bv0 = v0 + 0.04, bv1 = v1 - 0.04;
  // foundation
  f.rbox(s, bu0, bv0, bu1, bv1, 0, 0.02, shade(conc, 0.85));
  // columns grid
  const nu = Math.max(2, Math.round((bu1 - bu0) / 0.18) + 1), nv = Math.max(2, Math.round((bv1 - bv0) / 0.18) + 1);
  const topFrame = floors * FLOOR_H;
  for (let i = 0; i < nu; i++) {
    for (let j = 0; j < nv; j++) {
      if (i > 0 && i < nu - 1 && j > 0 && j < nv - 1) continue;
      const cu = bu0 + (i / (nu - 1)) * (bu1 - bu0), cv = bv0 + (j / (nv - 1)) * (bv1 - bv0);
      f.box(s, cu, 0.02, cv, 0.016, topFrame - 0.02, 0.016, conc);
    }
  }
  // slabs; lower floors partially clad
  const clad = Math.floor(floors * 0.5);
  for (let k = 1; k <= floors; k++) {
    f.rbox(s, bu0 - 0.01, bv0 - 0.01, bu1 + 0.01, bv1 + 0.01, k * FLOOR_H - 0.012, 0.012, conc);
  }
  if (clad > 0) {
    f.rbox(s, bu0 + 0.004, bv0 + 0.004, bu1 - 0.004, bv1 - 0.004, 0.02, clad * FLOOR_H - 0.03, rgb('#9a8f80'));
    windowsAround(f, bu0 + 0.004, bv0 + 0.004, bu1 - 0.004, bv1 - 0.004, rowYs(0.02, clad), seed, { lit: isLit ? 0.1 : 0 });
  }
  // core
  f.box(s, (bu0 + bu1) / 2, 0.02, (bv0 + bv1) / 2, 0.1, topFrame + 0.04, 0.1, shade(conc, 0.9));
  // scaffolding
  const sc = rgb('#8a8f96');
  const sh = topFrame + 0.03;
  const so = 0.025;
  for (const [cu, cv] of [
    [bu0 - so, bv0 - so],
    [bu1 + so, bv0 - so],
    [bu1 + so, bv1 + so],
    [bu0 - so, bv1 + so],
  ]) {
    f.box(m, cu, 0, cv, 0.006, sh, 0.006, sc);
  }
  for (let y = 0.05; y < sh; y += 0.05) {
    f.rbox(m, bu0 - so, bv1 + so - 0.003, bu1 + so, bv1 + so + 0.003, y, 0.004, sc);
    f.rbox(m, bu0 - so, bv0 - so - 0.003, bu1 + so, bv0 - so + 0.003, y, 0.004, sc);
    f.rbox(m, bu1 + so - 0.003, bv0 - so, bu1 + so + 0.003, bv1 + so, y, 0.004, sc);
    f.rbox(m, bu0 - so - 0.003, bv0 - so, bu0 - so + 0.003, bv1 + so, y, 0.004, sc);
  }
  // safety netting on front
  f.face(s, 0, bv1 + so + 0.004, 0, 1, bu0 - so, bu1 + so, topFrame * 0.55, sh, rgb('#4f7f6a'));
  if (targetH > 0.5) towerCrane(f, bu0 - 0.02, bv0 - 0.0, Math.max(targetH * 0.9, topFrame + 0.25), Math.min(0.9, hu * 2 + 0.3), true, isLit);
  // materials
  f.box(s, u1 - 0.06, 0, v1 - 0.02, 0.08, 0.03, 0.05, P.woodLight);
  f.box(m, u0 + 0.05, 0, v1 - 0.01, 0.1, 0.02, 0.03, P.steel);
}


/* ------------------------------------------------------------------------------------------ */
/* Per-lot material variety, crowns and curtain-wall towers                                    */
/* ------------------------------------------------------------------------------------------ */
export type MatKind = 'brick' | 'limestone' | 'brownstone' | 'glass' | 'painted' | 'concrete';

function rgb2hsl(c: RGB): [number, number, number] {
  const [r, g, b] = c;
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b);
  const l = (mx + mn) / 2;
  if (mx === mn) return [0, 0, l];
  const d = mx - mn;
  const sat = l > 0.5 ? d / (2 - mx - mn) : d / (mx + mn);
  let h = 0;
  if (mx === r) h = (g - b) / d + (g < b ? 6 : 0);
  else if (mx === g) h = (b - r) / d + 2;
  else h = (r - g) / d + 4;
  return [h / 6, sat, l];
}
function hsl2rgb(h: number, sat: number, l: number): RGB {
  const hue = (p: number, q: number, t: number): number => {
    if (t < 0) t += 1;
    if (t > 1) t -= 1;
    if (t < 1 / 6) return p + (q - p) * 6 * t;
    if (t < 1 / 2) return q;
    if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6;
    return p;
  };
  if (sat === 0) return [l, l, l];
  const q = l < 0.5 ? l * (1 + sat) : l + sat - l * sat;
  const p = 2 * l - q;
  return [hue(p, q, h + 1 / 3), hue(p, q, h), hue(p, q, h - 1 / 3)];
}

/** Deterministic per-building tint: +/-9% lightness, +/-3 degrees hue; `satK` scales saturation. */
export function tintCol(lot: Pick<Lot, 'r'>, col: RGB, salt = 190, satK = 1): RGB {
  const [h, s, l] = rgb2hsl(col);
  const dl = (lot.r(salt) - 0.5) * 0.18;
  const dh = ((lot.r(salt + 1) - 0.5) * 6) / 360;
  return hsl2rgb((h + dh + 1) % 1, s * satK, Math.max(0, Math.min(1, l * (1 + dl))));
}

export const COUNTS_AS_BUILT: Partial<Record<StructureType, number>> = {
  office_tower: 1, stock_exchange: 1, emporium: 0.8, bank: 0.7, apartment: 0.6, market: 0.4, townhouse: 0.2, house: 0.1, villa: 0.1,
};

/**
 * 0 (district edge) .. 1 (core): cone-weighted density of tall/commercial structures around the lot.
 * Rendering-only; reads tile structure types, never mutates.
 */
/** coreFactor's radius (tiles from the lot centre); the chunk signature's neighbourhood halo depends on it. */
export const CORE_R = 7;

export function coreFactor(lot: Pick<Lot, 'tiles' | 'tx' | 'ty' | 'w' | 'h'>): number {
  const R = CORE_R;
  const cx = lot.tx + (lot.w - 1) / 2, cy = lot.ty + (lot.h - 1) / 2;
  let score = 0;
  const x0 = Math.floor(cx) - R, y0 = Math.floor(cy) - R;
  for (let y = y0; y <= y0 + 2 * R; y++) {
    const row = lot.tiles[y];
    if (!row) continue;
    for (let x = x0; x <= x0 + 2 * R; x++) {
      const t = row[x];
      if (!t) continue;
      const w = COUNTS_AS_BUILT[t.structure];
      if (!w) continue;
      const d = Math.hypot(x - cx, y - cy);
      if (d < R) score += w * (1 - d / R);
    }
  }
  return Math.max(0, Math.min(1, score / 30));
}

/** Core factor with a +/-0.175 per-lot jitter (brief: 0.35 random jitter), clamped to 0..1. */
export function jitteredCore(lot: Lot, salt = 330): number {
  return Math.max(0, Math.min(1, coreFactor(lot) + (lot.r(salt) - 0.5) * 0.35));
}

/** Raw (pre-neighbour) glass roll for a tile, mirroring lotMaterialKind's hash. */
function rawGlassAt(tx: number, ty: number, style: Style, salt: number): boolean {
  return rawMatKind(style, hash01(tx, ty, salt)) === 'glass';
}

/** True when no earlier-ordered neighbouring tower lot is itself a glass tower (no glass-on-glass adjacency). */
export function glassAllowed(lot: Lot, salt = 61): boolean {
  const idx = lot.ty * 100000 + lot.tx;
  for (let dy = -1; dy <= lot.h; dy++) {
    for (let dx = -1; dx <= lot.w; dx++) {
      if (dx >= 0 && dx < lot.w && dy >= 0 && dy < lot.h) continue;
      const nx = lot.tx + dx, ny = lot.ty + dy;
      if (ny * 100000 + nx >= idx) continue;
      const nt = lot.tiles[ny]?.[nx];
      if (!nt || (nt.structure !== 'office_tower' && nt.structure !== 'apartment')) continue;
      if (rawGlassAt(nx, ny, lot.style, salt)) return false;
    }
  }
  return true;
}

/** Per-lot material pick for mid/high-rise lots (district theme x hash). */
export function lotMaterialKind(lot: Lot, salt = 61): MatKind {
  const h = lot.r(salt);
  const k = rawMatKind(lot.style, h);
  return k === 'glass' && !glassAllowed(lot, salt) ? 'limestone' : k;
}

function rawMatKind(style: Style, h: number): MatKind {
  if (style === 'glass') {
    return h < 0.3 ? 'glass' : h < 0.55 ? 'concrete' : h < 0.72 ? 'limestone' : h < 0.88 ? 'brick' : 'painted';
  }
  if (style === 'classical') {
    return h < 0.34 ? 'limestone' : h < 0.54 ? 'painted' : h < 0.7 ? 'brick' : h < 0.82 ? 'brownstone' : h < 0.9 ? 'limestone' : h < 0.96 ? 'glass' : 'painted';
  }
  return h < 0.38 ? 'brick' : h < 0.6 ? 'limestone' : h < 0.72 ? 'brownstone' : h < 0.82 ? 'painted' : h < 0.86 ? 'concrete' : h < 0.93 ? 'glass' : 'brick';
}

export function lotWalls(lot: Lot, kind: MatKind, salt = 62): { wall: RGB; trim: RGB } {
  const r = lot.r(salt);
  switch (kind) {
    case 'brick':
      return { wall: tintCol(lot, pick(P.bricks, r)), trim: pick(P.limestone, lot.r(salt + 2)) };
    case 'limestone':
      return { wall: tintCol(lot, pick(P.limestone, r)), trim: shade(pick(P.limestone, lot.r(salt + 2)), 1.06) };
    case 'brownstone':
      return { wall: tintCol(lot, pick(P.brownstone, r)), trim: pick(P.limestone, lot.r(salt + 2)) };
    case 'painted':
      return { wall: tintCol(lot, pick(P.paint, r)), trim: P.limestone[2] };
    case 'concrete':
    default:
      return { wall: tintCol(lot, pick(P.concrete, r)), trim: shade(P.concrete[2], 1.05) };
  }
}

/** A dormer's pale head board, plus the glazing bar over its window. `(nu, nv)` faces out of the slope. */
function dormerTrim(f: Frame, du: number, dv: number, nu: number, nv: number, y: number, h: number, pale: RGB): void {
  const eu = nu ? 0.026 : 0.029, ev = nu ? 0.029 : 0.026;
  rawBox(f, du - eu, dv - ev, du + eu, dv + ev, y + h * 0.72, 0.0062, pale);
  rawFace(f, du + nu * 0.02, dv + nv * 0.02, nu, nv, -0.0022, 0.0022, y + h * 0.2, y + h * 0.58, pale, 0.0034);
}

/** Pale hip rolls, eave board and deck curb of a mansard, and the side dormers the street front alone used to have. */
function mansardTrim(f: Frame, u0: number, v0: number, u1: number, v1: number, y: number, h: number, i: number, col: RGB, lit: number, seed: number, frontDormers: number): void {
  const s = f.b.s;
  const base = cityWall(f, col);
  const pale = litEdge(base, 0.34);
  const faces: [V3, V3, V3, V3][] = [
    [[u0, y, v1], [u1, y, v1], [u1 - i, y + h, v1 - i], [u0 + i, y + h, v1 - i]],
    [[u1, y, v0], [u0, y, v0], [u0 + i, y + h, v0 + i], [u1 - i, y + h, v0 + i]],
    [[u1, y, v1], [u1, y, v0], [u1 - i, y + h, v0 + i], [u1 - i, y + h, v1 - i]],
    [[u0, y, v0], [u0, y, v1], [u0 + i, y + h, v1 - i], [u0 + i, y + h, v0 + i]],
  ];
  for (const [a, b, c, d] of faces) {
    slopeStrip(f, a, b, c, d, 0, 0.13, pale);
    hipStrips(f, a, b, c, d, 0.0095, pale);
  }
  edgeRing(f, u0 + i - 0.0045, v0 + i - 0.0045, u1 - i + 0.0045, v1 - i + 0.0045, y + h - 0.004, y + h + 0.0064, 0.0125, pale);
  const trimPale = litEdge(base, 0.6);
  for (let k = 0; k < frontDormers; k++) dormerTrim(f, u0 + ((k + 0.5) / frontDormers) * (u1 - u0), v1 - i * 0.55, 0, 1, y, h, trimPale);
  const dv = v1 - v0;
  const n = dv >= 0.24 ? 1 : 0;
  if (h < 0.05) return;
  for (const nu of [1, -1]) {
    for (let k = 0; k < n; k++) {
      const du = nu > 0 ? u1 - i * 0.55 : u0 + i * 0.55;
      const pv = v0 + ((k + 0.5) / n) * dv;
      f.box(s, du, y + h * 0.1, pv, 0.04, h * 0.62, 0.045, col, { top: shade(col, 0.8) });
      const isLit = lit > 0 && hash01(seed + k + 7 * nu, 3, 8) < lit;
      f.face(isLit ? f.b.e : s, du + nu * 0.02, pv, nu, 0, -0.0145, 0.0145, y + h * 0.2, y + h * 0.58, isLit ? mix(WIN_DAY, rgb('#ffcf7a'), 0.07) : WIN_DAY, isLit ? 0.85 : 0, 0.002);
      dormerTrim(f, du, pv, nu, 0, y, h, trimPale);
    }
  }
}

/** Mansard: sloped slate frustum with a flat top and small dormers on the street faces. */
export function mansard(f: Frame, u0: number, v0: number, u1: number, v1: number, y: number, h: number, col: RGB, lit = 0, seed = 0): number {
  const s = f.b.s;
  const i = Math.min(0.03, (u1 - u0) * 0.1, (v1 - v0) * 0.1);
  const lo = shade(col, 0.88);
  f.quad(s, [u0, y, v1], [u1, y, v1], [u1 - i, y + h, v1 - i], [u0 + i, y + h, v1 - i], col);
  f.quad(s, [u1, y, v0], [u0, y, v0], [u0 + i, y + h, v0 + i], [u1 - i, y + h, v0 + i], lo);
  f.quad(s, [u1, y, v1], [u1, y, v0], [u1 - i, y + h, v0 + i], [u1 - i, y + h, v1 - i], shade(col, 0.95));
  f.quad(s, [u0, y, v0], [u0, y, v1], [u0 + i, y + h, v1 - i], [u0 + i, y + h, v0 + i], lo);
  // the deck reads as zinc / lead like the slopes (it was pale membrane: a cream slab on every mansard)
  f.flat(s, u0 + i, v0 + i, u1 - i, v1 - i, y + h, mix(shade(col, 0.82), P.flatRoof[1], 0.25));
  const w = u1 - u0;
  const n = Math.max(0, Math.min(4, Math.floor(w / 0.26)));
  for (let k = 0; k < n; k++) {
    const du = u0 + ((k + 0.5) / n) * w;
    const dv = v1 - i * 0.55;
    f.box(s, du, y + h * 0.1, dv, 0.045, h * 0.62, 0.04, col, { top: shade(col, 0.8) });
    const isLit = lit > 0 && hash01(seed + k, 3, 8) < lit;
    f.face(isLit ? f.b.e : s, du, dv + 0.02, 0, 1, -0.0145, 0.0145, y + h * 0.2, y + h * 0.58, isLit ? mix(WIN_DAY, rgb('#ffcf7a'), 0.07) : WIN_DAY, isLit ? 0.85 : 0, 0.002);
  }
  if (w >= 0.12 && v1 - v0 >= 0.12 && h >= 0.03) trim(f, () => mansardTrim(f, u0, v0, u1, v1, y, h, i, col, lit, seed, n));
  return y + h;
}

/** Stepped Art Deco crown: 3 tiers (each 78% of the one below) topped by a gold finial. Returns top y. */
export function decoCrown(f: Frame, u0: number, v0: number, u1: number, v1: number, y: number, wall: RGB, trim: RGB, lit: number, seed: number, finial = true): number {
  let cu0 = u0, cu1 = u1, cv0 = v0, cv1 = v1;
  let cy = y;
  const tierH = 0.052;
  for (let t = 0; t < 3; t++) {
    const mu = (cu0 + cu1) / 2, mv = (cv0 + cv1) / 2;
    const hu = ((cu1 - cu0) / 2) * 0.78, hv = ((cv1 - cv0) / 2) * 0.78;
    cu0 = mu - hu; cu1 = mu + hu; cv0 = mv - hv; cv1 = mv + hv;
    if (cu1 - cu0 < 0.06 || cv1 - cv0 < 0.06) break;
    const tw = shade(wall, 1.0 + t * 0.04);
    f.rbox(f.b.s, cu0, cv0, cu1, cv1, cy, tierH, tw, { top: shade(trim, 0.95) });
    // lit slot windows on each tier
    windowsAround(f, cu0, cv0, cu1, cv1, [cy + 0.012], seed + t * 5, { bays: Math.max(1, Math.round((cu1 - cu0) / 0.1)), wFrac: 0.55, winH: 0.028, lit, noFloors: true });
    f.rbox(f.b.s, cu0 - 0.006, cv0 - 0.006, cu1 + 0.006, cv1 + 0.006, cy + tierH - 0.008, 0.01, trim);
    cy += tierH;
  }
  if (finial) {
    const mu = (cu0 + cu1) / 2, mv = (cv0 + cv1) / 2;
    f.rbox(f.b.m, mu - 0.02, mv - 0.02, mu + 0.02, mv + 0.02, cy, 0.012, P.gold);
    f.cyl(f.b.m, mu, cy + 0.012, mv, 0.011, 0.1, P.gold, 6, 0.002);
    if (lit > 0) f.box(f.b.e, mu, cy + 0.11, mv, 0.02, 0.02, 0.02, BEACON, { e: AVIATION_BEACON_EMIS });
  }
  return cy;
}

const GLASS_SPANDREL = rgb('#3a444d');
const GLASS_MULLION = rgb('#cfd6dc');
/** Curtain-wall glass, one hue per tower so neighbouring slabs are not the same grey-blue. */
export const GLASS_TINTS: RGB[] = ['#4f9fca', '#35a69a', '#6c8fd2', '#c29a62', '#62ab84', '#86a2b4'].map(rgb);
export function glassTint(cx: number, cz: number): RGB {
  return GLASS_TINTS[stratifiedIndex(Math.floor(cx), Math.floor(cz), GLASS_TINTS.length, 1204)];
}
const GLASS_TOP = rgb('#c3d6e0');
const GLASS_BOT = rgb('#667f93');

/**
 * Real glass curtain-wall tower: dark spandrel body, glossy sky-gradient glass panes on a ~0.1 grid,
 * light vertical mullions, mechanical crown and antenna. Optional setback tiers / needle spire.
 * Returns the top y.
 */
export function curtainTower(lot: Lot, u0: number, v0: number, u1: number, v1: number, y: number, floors: number, o: { boarded?: boolean; lit?: number; seed?: number; setbacks?: boolean; needle?: boolean } = {}): number {
  const f = lot.f;
  const s = f.b.s;
  const boarded = !!o.boarded;
  const lit = boarded ? 0 : o.lit ?? lot.lit;
  const seed = o.seed ?? lot.tx * 37 + lot.ty;
  const baseTint = tintCol(lot, glassTint(f.cx, f.cz), 170, 0.9);
  const tiers: [number, number][] = o.needle
    ? [[0.55, 1], [0.3, 0.72], [0.15, 0.46]]
    : o.setbacks
      ? [[0.62, 1], [0.38, 0.74]]
      : [[1, 1]];
  let cy = y;
  let remaining = floors;
  const mu = (u0 + u1) / 2, mv = (v0 + v1) / 2;
  for (let ti = 0; ti < tiers.length; ti++) {
    const last = ti === tiers.length - 1;
    const fl = last ? Math.max(1, remaining) : Math.max(2, Math.round(floors * tiers[ti][0]));
    remaining -= fl;
    const sc = tiers[ti][1];
    const hu = ((u1 - u0) / 2) * sc, hv = ((v1 - v0) / 2) * sc;
    const a0 = mu - hu, a1 = mu + hu, b0 = mv - hv, b1 = mv + hv;
    const h = fl * FLOOR_H + 0.03;
    f.rbox(s, a0, b0, a1, b1, cy, h, boarded ? rgb('#232a33') : GLASS_SPANDREL, { top: P.flatRoof[2] });
    if (ti === 0) f.rbox(s, a0 - 0.006, b0 - 0.006, a1 + 0.006, b1 + 0.006, cy, 0.03, shade(P.concrete[1], 0.8));
    const ys = rowYs(cy, fl, FLOOR_H, 0.036);
    const rowCol = (r: number, rows: number): RGB => {
      if (boarded) return rgb('#232a33');
      const tt = (ti === 0 && tiers.length === 1) || last ? (r + (rows - 1 - r) * 0) / Math.max(1, rows - 1) : 0.5;
      if (tt > 0.78) return mix(baseTint, GLASS_TOP, Math.min(1, (tt - 0.78) / 0.22) * 0.9);
      if (tt < 0.18) return mix(GLASS_BOT, baseTint, tt / 0.18);
      return baseTint;
    };
    for (let d = 0; d < 4; d++) {
      const width = d === 0 || d === 2 ? a1 - a0 : b1 - b0;
      const bays = Math.max(2, Math.round(width / 0.1));
      windowRows(f, a0, b0, a1, b1, d, ys, seed + ti * 41, { bays, wFrac: 0.84, winH: FLOOR_H * 0.7, lit, glass: true, rowCol, office: true });
      if (!boarded) {
        const [nu, nv] = SIDE_N[d];
        const cu = d === 1 ? a1 : d === 3 ? a0 : (a0 + a1) / 2;
        const cv = d === 0 ? b1 : d === 2 ? b0 : (b0 + b1) / 2;
        const bw = width / bays;
        // near-only: 7 mm lines every bay are sub-pixel when zoomed out and shimmer into diagonal moire against the
        // far window bands; the far LOD keeps the bands alone
        detail(f, () => {
          for (let i = 0; i <= bays; i++) {
            const c = -width / 2 + i * bw;
            f.face(s, cu, cv, nu, nv, c - 0.0035, c + 0.0035, cy + 0.03, cy + h - 0.013, GLASS_MULLION, 0, 0.0075);
          }
        });
      }
    }
    // crown band
    f.rbox(s, a0 - 0.008, b0 - 0.008, a1 + 0.008, b1 + 0.008, cy + h - 0.012, 0.016, shade(P.concrete[2], 1.0));
    cy += h;
    if (!last) cy += 0.0;
  }
  const hu = ((u1 - u0) / 2) * tiers[tiers.length - 1][1], hv = ((v1 - v0) / 2) * tiers[tiers.length - 1][1];
  parapet(f, mu - hu, mv - hv, mu + hu, mv + hv, cy, 0.03, 0.015, P.concrete[2]);
  if (floors > 10 || o.needle) {
    // setback mechanical crown + antenna
    f.box(f.b.s, mu, cy, mv, hu * 1.1, 0.07, hv * 1.1, P.concrete[1], { top: P.flatRoof[0] });
    f.cyl(f.b.m, mu, cy + 0.07, mv, 0.008, o.needle ? 0.4 : 0.22, P.steel, 6, 0.002);
    if (lit > 0) f.box(f.b.e, mu, cy + 0.07 + (o.needle ? 0.4 : 0.22), mv, 0.02, 0.02, 0.02, BEACON, { e: AVIATION_BEACON_EMIS });
  } else if (!boarded) {
    roofClutter(f, mu - hu, mv - hv, mu + hu, mv + hv, cy, seed, {
      wall: P.concrete[0],
      lit,
      boarded,
      era: lot.era,
      style: lot.style,
      use: lot.st === 'office_tower' ? 'office' : 'residential',
      floors,
    });
  }
  return cy;
}

/* ------------------------------------------------------------------------------------------ */
/* Articulated pitched / dormered roofs & chimneys (M2.1+)                                     */
/* ------------------------------------------------------------------------------------------ */
export interface PitchedRoofOpts {
  kind?: 'gable' | 'hip' | 'clipped_gable';
  ridgeU?: boolean;
  overhang?: number;
  thickness?: number;
  trim?: RGB;
  gableWall?: RGB;
  ridgeCap?: boolean;
  dormers?: number;
  lit?: number;
  seed?: number;
  chimney?: boolean | { u?: number; v?: number; col?: RGB; h?: number };
}

/**
 * Animated smoke stream above a stack mouth at (u, y, v): `n` puffs of radius ~`r` in the emissive batch, each tagged
 * with its loop phase (smoke.ts). The chunk shader lifts them downwind and fades them out, so the plume moves
 * without ever rebuilding the mesh. Callers skip it for boarded / abandoned lots.
 */
export function smokePuffs(f: Frame, u: number, y: number, v: number, r: number, n = 3, tint: RGB = rgb('#d4d1ca'), seg = 7, rings = 4): void {
  const w = f.p(u, y, v);
  const count = Math.max(2, n);
  for (let i = 0; i < count; i++) {
    const rr = r * (0.9 + 0.25 * Math.sin(i * 2.1));
    const yc = y + rr * 0.7;
    f.ellipsoid(f.b.e, u, yc, v, rr, rr * 0.78, rr, shade(tint, 1 - (i / Math.max(1, count - 1)) * 0.08), seg, rings, smokeTag(i, count, w[0], w[2], rr));
  }
}

const FLUE = rgb('#2b2320');

/** Brick/stone chimney stack with corbelled cap and clay flue pot. `smoky` adds a working plume (not for boarded lots). */
export function chimneyStack(
  f: Frame,
  u: number,
  v: number,
  y: number,
  h = 0.14,
  col: RGB = P.bricks[0],
  w = 0.042,
  smoky = false
): void {
  // sub-pixel at city scale: near-only LOD detail
  detail(f, () => {
    const s = f.b.s;
    const safeH = Math.max(0.03, h);
    f.box(s, u, y, v, w, safeH, w, col, { top: shade(col, 0.85) });
    f.box(s, u, y + safeH, v, w + 0.012, 0.012, w + 0.012, shade(P.limestone[1], 0.92));
    // two clay pots with dark flue mouths on the wider stacks, over a projecting brick band
    const two = w >= 0.034;
    const pot = (du: number, r: number): void => f.cyl(s, u + du, y + safeH + 0.012, v, r, 0.018, shade(P.terracottaDark, 1.05), 6, r * 0.82, FLUE);
    pot(two ? -w * 0.22 : 0, w * (two ? 0.17 : 0.24));
    trim(f, () => {
      if (two) pot(w * 0.22, w * 0.17);
      if (safeH >= 0.06) f.box(s, u, y + safeH - 0.024, v, w + 0.007, 0.0075, w + 0.007, shade(col, 0.82));
    });
    if (smoky) smokePuffs(f, u, y + safeH + 0.03, v, Math.max(0.016, w * 0.55), 4, rgb('#bdbab4'), 6, 3);
  });
}

/** Pale sill and centre glazing bar on a dormer window in the wall plane through (cu, cv) facing (nu, nv). */
function dormerBars(f: Frame, cu: number, cv: number, nu: number, nv: number, w: number, y: number, h: number, pale: RGB): void {
  rawFace(f, cu, cv, nu, nv, -w * 0.36, w * 0.36, y + h * 0.06, y + h * 0.18, pale, 0.0034);
  rawFace(f, cu, cv, nu, nv, -w * 0.035, w * 0.035, y + h * 0.18, y + h * 0.85, pale, 0.0034);
}

/** A roof slope as [eave left, eave right, top right, top left] (top corners coincide on a hip triangle) and its colour. */
type Slope = [V3, V3, V3, V3, RGB];

const v3lerp = (a: V3, b: V3, t: number): V3 => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

/** Outward unit normal of the slope (a, b, _, d), in lot coordinates. */
function slopeNormal(a: V3, b: V3, d: V3): V3 {
  const x1 = b[0] - a[0], y1 = b[1] - a[1], z1 = b[2] - a[2];
  const x2 = d[0] - a[0], y2 = d[1] - a[1], z2 = d[2] - a[2];
  const nx = y1 * z2 - z1 * y2, ny = z1 * x2 - x1 * z2, nz = x1 * y2 - y1 * x2;
  const l = Math.hypot(nx, ny, nz) || 1;
  return [nx / l, ny / l, nz / l];
}

/**
 * Lap heights of roof trim above the tiles. The trim is tilted from `LAP_HI` down to `LAP_LO`, like a real overlapping
 * course, so it catches the light and is never parallel to the slope (or to ribs and panels a design lays on it).
 */
const LAP_HI = 0.0048, LAP_LO = 0.0007;

/** Band of a slope between fractions t0 and t1 of its rise, lapping over the tiles below. */
function slopeStrip(f: Frame, a: V3, b: V3, c: V3, d: V3, t0: number, t1: number, col: RGB, raise = 0): void {
  const n = slopeNormal(a, b, d);
  const up = (p: V3, k: number): V3 => [p[0] + n[0] * (k + raise), p[1] + n[1] * (k + raise), p[2] + n[2] * (k + raise)];
  rawQuad(f, f.b.s, up(v3lerp(a, d, t0), LAP_HI), up(v3lerp(b, c, t0), LAP_HI), up(v3lerp(b, c, t1), LAP_LO), up(v3lerp(a, d, t1), LAP_LO), col);
}

/** Lead / ridge-tile rolls `w` wide down both slanted edges of a slope (standing proud of the course strips). */
function hipStrips(f: Frame, a: V3, b: V3, c: V3, d: V3, w: number, col: RGB): void {
  const n = slopeNormal(a, b, d);
  const hi = (p: V3): V3 => [p[0] + n[0] * 0.0064, p[1] + n[1] * 0.0064, p[2] + n[2] * 0.0064];
  const lo = (p: V3): V3 => [p[0] + n[0] * 0.0012, p[1] + n[1] * 0.0012, p[2] + n[2] * 0.0012];
  const eave = Math.hypot(b[0] - a[0], b[2] - a[2]);
  const head = Math.hypot(c[0] - d[0], c[2] - d[2]);
  if (eave < w * 3) return;
  const k = w / eave;
  const kt = head > w * 2 ? w / head : 0;
  const s = f.b.s;
  if (head < 0.001) {
    // a hip triangle: both rolls run into the apex
    const tri = (p: V3, q: V3, r: V3): void => s.tri(f.p(p[0], p[1], p[2]), f.p(q[0], q[1], q[2]), f.p(r[0], r[1], r[2]), col);
    tri(hi(a), lo(v3lerp(a, b, k)), hi(d));
    tri(lo(v3lerp(b, a, k)), hi(b), hi(c));
    return;
  }
  rawQuad(f, s, hi(a), lo(v3lerp(a, b, k)), lo(v3lerp(d, c, kt)), hi(d), col);
  rawQuad(f, s, lo(v3lerp(b, a, k)), hi(b), hi(c), lo(v3lerp(c, d, kt)), col);
}

const GUTTER = rgb('#57534f');

/** Tile courses, a pale drip edge and a gutter along every eave of the given slopes. */
function roofSlopeTrim(f: Frame, slopes: Slope[], y: number, th: number, hips: boolean): void {
  const s = f.b.s;
  for (let k = 0; k < slopes.length; k++) {
    const [a, b, c, d, col] = slopes[k];
    const rise = Math.hypot(d[0] - a[0], d[1] - a[1], d[2] - a[2]);
    const run = Math.hypot(b[0] - a[0], b[2] - a[2]);
    if (rise < 0.08 || run < 0.14) continue;
    const base = cityWall(f, col);
    const edge = Math.min(0.2, 0.0105 / rise);
    // hip ends and slopes facing -u / -v ride a hair higher, so two abutting roofs never share one trim plane
    const facing = slopeNormal(a, b, d);
    const raise = (c === d ? 0.0024 : 0) + (facing[0] + facing[2] < 0 ? 0.0012 : 0);
    slopeStrip(f, a, b, c, d, 0, edge, litEdge(base, 0.34), raise);
    const courses = Math.min(2, Math.floor(rise / 0.075));
    const tw = 0.0075 / rise;
    for (let i = 1; i <= courses; i++) {
      const t = i / (courses + 1);
      slopeStrip(f, a, b, c, d, t, t + tw, shade(base, 0.84), raise);
    }
    // hipped roofs: ridge tiles down the hip lines (the two long slopes carry both edges of every hip)
    if (hips && k < 2) hipStrips(f, a, b, c, d, 0.01, shade(base, 0.76));
    // gutter on the eave face below the slope (hipped roofs keep just the fascia collar)
    if (hips) continue;
    const n = slopeNormal(a, b, d);
    const l = Math.hypot(n[0], n[2]);
    if (l < 1e-6) continue;
    // tilted out at the lip like a real gutter trough
    const nx = n[0] / l, nz = n[2] / l;
    const lo = y + 0.0005, hi = y + th * 0.52;
    const at = (p: V3, out: number, yy: number): V3 => [p[0] + nx * out, yy, p[2] + nz * out];
    rawQuad(f, s, at(a, 0.0012, lo), at(b, 0.0012, lo), at(b, 0.0046, hi), at(a, 0.0046, hi), GUTTER);
  }
}

const VENT_DARK = rgb('#3b302a');

/** Framed attic louvre in the gable triangle on the wall plane through (cu, cv) facing (nu, nv). */
function atticVent(f: Frame, cu: number, cv: number, nu: number, nv: number, y: number, w: number, h: number, pale: RGB): void {
  rawFace(f, cu, cv, nu, nv, -w / 2 - 0.006, w / 2 + 0.006, y - 0.006, y + h + 0.006, pale, 0.0015);
  rawFace(f, cu, cv, nu, nv, -w / 2, w / 2, y, y + h, VENT_DARK, 0.0028);
}

/** Small pointed finial standing on the end of a ridge cap (a pyramid, so abutting roofs never share a face). */
function ridgeFinial(f: Frame, u: number, v: number, yTop: number, col: RGB): void {
  const r = 0.0075;
  const lo = yTop + 0.006;
  const tip = f.p(u, lo + 0.024, v);
  const foot: V3[] = [f.p(u - r, lo, v + r), f.p(u + r, lo, v + r), f.p(u + r, lo, v - r), f.p(u - r, lo, v - r)];
  for (let i = 0; i < 4; i++) f.b.s.tri(foot[i], foot[(i + 1) % 4], tip, col);
}

/**
 * Gable-end trim of a `pitchedRoof`: barge boards over both rakes of each end, finials on the ridge ends and,
 * on the side gables of a roof that runs along u, a framed attic louvre.
 */
function gableTrim(f: Frame, u0: number, v0: number, u1: number, v1: number, y: number, h: number, th: number, ov: number, ridgeU: boolean, cap: boolean, trimCol: RGB, gableCol: RGB, col: RGB): void {
  const s = f.b.s;
  const eu0 = u0 - ov, eu1 = u1 + ov, ev0 = v0 - ov, ev1 = v1 + ov;
  const um = (u0 + u1) / 2, vm = (v0 + v1) / 2;
  const yTop = y + h + th;
  const board = litEdge(cityWall(f, trimCol), 0.62);
  // one board: from the eave corner (a, b on the wall of the rake face) up to the ridge point
  const rake = (p: (yy: number, atRidge: boolean) => V3, flip: boolean): void => {
    const lo = p(y, false), hi = p(y + th, false), top = p(yTop, true), under = p(y + h, true);
    if (flip) rawQuad(f, s, lo, hi, top, under, board);
    else rawQuad(f, s, lo, under, top, hi, board);
  };
  // the lower edge of each board stands further out than the upper one, so it is never flush with the roof end
  const lean = (yy: number, ridge: boolean): number => (yy > (ridge ? y + h + th / 2 : y + th / 2) ? 0.0008 : 0.0048);
  if (ridgeU) {
    for (const [eu, n] of [[eu0, -1], [eu1, 1]]) {
      rake((yy, ridge) => [eu + n * lean(yy, ridge), yy, ridge ? vm : ev1], n < 0);
      rake((yy, ridge) => [eu + n * lean(yy, ridge), yy, ridge ? vm : ev0], n > 0);
    }
  } else {
    for (const [ev, n] of [[ev0, -1], [ev1, 1]]) {
      rake((yy, ridge) => [ridge ? um : eu1, yy, ev + n * lean(yy, ridge)], n > 0);
      rake((yy, ridge) => [ridge ? um : eu0, yy, ev + n * lean(yy, ridge)], n < 0);
    }
  }
  const span = ridgeU ? u1 - u0 : v1 - v0;
  if (cap && h >= 0.06 && span >= 0.15) {
    const fin = shade(cityWall(f, col), 0.7);
    if (ridgeU) for (const u of [eu0 + 0.009, eu1 - 0.009]) ridgeFinial(f, u, vm, yTop, fin);
    else for (const v of [ev0 + 0.009, ev1 - 0.009]) ridgeFinial(f, um, v, yTop, fin);
  }
  const width = ridgeU ? v1 - v0 : u1 - u0;
  if (h >= 0.09 && width >= 0.2) {
    const w = Math.min(0.05, width * 0.13), vh = Math.min(0.042, h * 0.26);
    const pale = litEdge(cityWall(f, gableCol), 0.62);
    if (ridgeU) {
      atticVent(f, u0, vm, -1, 0, y + h * 0.3, w, vh, pale);
      atticVent(f, u1, vm, 1, 0, y + h * 0.3, w, vh, pale);
    } else atticVent(f, um, v0, 0, -1, y + h * 0.3, w, vh, pale);
  }
}

/**
 * Articulated pitched roof (gable, hip, or clipped_gable) with overhanging eave fascia,
 * roof slab thickness, ridge cap, optional dormers, and optional chimney. Returns ridge top y.
 */
export function pitchedRoof(
  f: Frame,
  u0: number,
  v0: number,
  u1: number,
  v1: number,
  y: number,
  h: number,
  col: RGB,
  o: PitchedRoofOpts = {}
): number {
  const s = f.b.s;
  const du = u1 - u0, dv = v1 - v0;
  if (du < 0.02 || dv < 0.02 || h <= 0.005) return y;
  const kind = o.kind ?? 'gable';
  const ridgeU = o.ridgeU ?? du >= dv;
  const ov = Math.min(o.overhang ?? 0.024, du * 0.25, dv * 0.25);
  const th = Math.min(o.thickness ?? 0.014, h * 0.4);
  const trimCol = o.trim ?? shade(col, 0.84);
  const gableCol = o.gableWall ?? shade(col, 0.82);
  const darkSlope = shade(col, 0.91);
  const sideSlope = shade(col, 0.87);

  // Crisp eave fascia collar seated clear of any cornice below
  f.rbox(s, u0 - ov * 0.6, v0 - ov * 0.6, u1 + ov * 0.6, v1 + ov * 0.6, y - 0.003, 0.009, trimCol);

  const eu0 = u0 - ov, eu1 = u1 + ov, ev0 = v0 - ov, ev1 = v1 + ov;
  const um = (u0 + u1) / 2, vm = (v0 + v1) / 2;
  const yTop = y + h + th;
  // the slopes are also remembered for the near-only courses, drip edge and gutter below
  const slopes: Slope[] = [];
  const slope = (a: V3, b: V3, c: V3, d: V3, c2: RGB): void => {
    f.quad(s, a, b, c, d, c2);
    slopes.push([a, b, c, d, c2]);
  };
  const hipEnd = (a: V3, b: V3, apex: V3, c2: RGB): void => {
    f.tri(s, a, b, apex, c2);
    slopes.push([a, b, apex, apex, c2]);
  };

  if (kind === 'gable') {
    if (ridgeU) {
      f.tri(s, [u0, y, v0], [u0, y, v1], [u0, y + h, vm], gableCol);
      f.tri(s, [u1, y, v1], [u1, y, v0], [u1, y + h, vm], gableCol);
      slope([eu0, y + th, ev1], [eu1, y + th, ev1], [eu1, yTop, vm], [eu0, yTop, vm], col);
      slope([eu1, y + th, ev0], [eu0, y + th, ev0], [eu0, yTop, vm], [eu1, yTop, vm], darkSlope);
      // Eaves & rakes
      f.quad(s, [eu0, y, ev1], [eu1, y, ev1], [eu1, y + th, ev1], [eu0, y + th, ev1], trimCol);
      f.quad(s, [eu1, y, ev0], [eu0, y, ev0], [eu0, y + th, ev0], [eu1, y + th, ev0], trimCol);
      f.quad(s, [eu0, y, ev1], [eu0, y + th, ev1], [eu0, yTop, vm], [eu0, y + h, vm], trimCol);
      f.quad(s, [eu0, y, ev0], [eu0, y + h, vm], [eu0, yTop, vm], [eu0, y + th, ev0], trimCol);
      f.quad(s, [eu1, y, ev1], [eu1, y + h, vm], [eu1, yTop, vm], [eu1, y + th, ev1], trimCol);
      f.quad(s, [eu1, y, ev0], [eu1, y + th, ev0], [eu1, yTop, vm], [eu1, y + h, vm], trimCol);
      if (o.ridgeCap !== false) f.rbox(s, eu0, vm - 0.009, eu1, vm + 0.009, yTop - 0.002, 0.013, shade(col, 0.78));
    } else {
      f.tri(s, [u1, y, v0], [u0, y, v0], [um, y + h, v0], gableCol);
      f.tri(s, [u0, y, v1], [u1, y, v1], [um, y + h, v1], gableCol);
      slope([eu0, y + th, ev0], [eu0, y + th, ev1], [um, yTop, ev1], [um, yTop, ev0], darkSlope);
      slope([eu1, y + th, ev1], [eu1, y + th, ev0], [um, yTop, ev0], [um, yTop, ev1], col);
      // Eaves & rakes
      f.quad(s, [eu0, y, ev0], [eu0, y, ev1], [eu0, y + th, ev1], [eu0, y + th, ev0], trimCol);
      f.quad(s, [eu1, y, ev1], [eu1, y, ev0], [eu1, y + th, ev0], [eu1, y + th, ev1], trimCol);
      f.quad(s, [eu0, y, ev1], [um, y + h, v1], [um, yTop, ev1], [eu0, y + th, ev1], trimCol);
      f.quad(s, [eu1, y, ev1], [eu1, y + th, ev1], [um, yTop, ev1], [um, y + h, v1], trimCol);
      f.quad(s, [eu0, y, ev0], [eu0, y + th, ev0], [um, yTop, ev0], [um, y + h, v0], trimCol);
      f.quad(s, [eu1, y, ev0], [um, y + h, v0], [um, yTop, ev0], [eu1, y + th, ev0], trimCol);
      if (o.ridgeCap !== false) f.rbox(s, um - 0.009, ev0, um + 0.009, ev1, yTop - 0.002, 0.013, shade(col, 0.78));
    }
  } else if (kind === 'hip') {
    // Eave fascia rim
    f.quad(s, [eu0, y, ev1], [eu1, y, ev1], [eu1, y + th, ev1], [eu0, y + th, ev1], trimCol);
    f.quad(s, [eu1, y, ev0], [eu0, y, ev0], [eu0, y + th, ev0], [eu1, y + th, ev0], trimCol);
    f.quad(s, [eu1, y, ev1], [eu1, y, ev0], [eu1, y + th, ev0], [eu1, y + th, ev1], trimCol);
    f.quad(s, [eu0, y, ev0], [eu0, y, ev1], [eu0, y + th, ev1], [eu0, y + th, ev0], trimCol);
    const edu = eu1 - eu0, edv = ev1 - ev0;
    const yt = y + th;
    if (Math.abs(edu - edv) < 0.01) {
      hipEnd([eu1, yt, ev0], [eu0, yt, ev0], [um, yTop, vm], darkSlope);
      hipEnd([eu0, yt, ev1], [eu1, yt, ev1], [um, yTop, vm], col);
      hipEnd([eu0, yt, ev0], [eu0, yt, ev1], [um, yTop, vm], sideSlope);
      hipEnd([eu1, yt, ev1], [eu1, yt, ev0], [um, yTop, vm], sideSlope);
      if (o.ridgeCap !== false) f.box(s, um, yTop - 0.002, vm, 0.022, 0.014, 0.022, shade(col, 0.78));
    } else if (edu > edv) {
      const inset = (edu - edv) / 2;
      const ru0 = um - inset, ru1 = um + inset;
      slope([eu1, yt, ev0], [eu0, yt, ev0], [ru0, yTop, vm], [ru1, yTop, vm], darkSlope);
      slope([eu0, yt, ev1], [eu1, yt, ev1], [ru1, yTop, vm], [ru0, yTop, vm], col);
      hipEnd([eu0, yt, ev0], [eu0, yt, ev1], [ru0, yTop, vm], sideSlope);
      hipEnd([eu1, yt, ev1], [eu1, yt, ev0], [ru1, yTop, vm], sideSlope);
      if (o.ridgeCap !== false) f.rbox(s, ru0, vm - 0.009, ru1, vm + 0.009, yTop - 0.002, 0.013, shade(col, 0.78));
    } else {
      const inset = (edv - edu) / 2;
      const rv0 = vm - inset, rv1 = vm + inset;
      slope([eu0, yt, ev0], [eu0, yt, ev1], [um, yTop, rv1], [um, yTop, rv0], sideSlope);
      slope([eu1, yt, ev1], [eu1, yt, ev0], [um, yTop, rv0], [um, yTop, rv1], col);
      hipEnd([eu1, yt, ev0], [eu0, yt, ev0], [um, yTop, rv0], darkSlope);
      hipEnd([eu0, yt, ev1], [eu1, yt, ev1], [um, yTop, rv1], darkSlope);
      if (o.ridgeCap !== false) f.rbox(s, um - 0.009, rv0, um + 0.009, rv1, yTop - 0.002, 0.013, shade(col, 0.78));
    }
  } else {
    // clipped_gable (jerkinhead)
    const clipFrac = 0.68;
    const yt = y + th;
    const yClip = y + h * clipFrac;
    const yClipT = yt + h * clipFrac;
    if (ridgeU) {
      const clipIn = Math.min(du * 0.2, dv * 0.32);
      const halfV = (dv / 2) * (1 - clipFrac);
      const halfEV = ((ev1 - ev0) / 2) * (1 - clipFrac);
      // Lower gable end walls
      f.quad(s, [u0, y, v0], [u0, y, v1], [u0, yClip, vm + halfV], [u0, yClip, vm - halfV], gableCol);
      f.quad(s, [u1, y, v1], [u1, y, v0], [u1, yClip, vm - halfV], [u1, yClip, vm + halfV], gableCol);
      // Eaves fascia
      f.quad(s, [eu0, y, ev1], [eu1, y, ev1], [eu1, yt, ev1], [eu0, yt, ev1], trimCol);
      f.quad(s, [eu1, y, ev0], [eu0, y, ev0], [eu0, yt, ev0], [eu1, yt, ev0], trimCol);
      // Coplanar split slopes (+v and -v)
      slope([eu0, yt, ev1], [eu1, yt, ev1], [eu1, yClipT, vm + halfEV], [eu0, yClipT, vm + halfEV], col);
      f.quad(s, [eu0, yClipT, vm + halfEV], [eu1, yClipT, vm + halfEV], [u1 - clipIn, yTop, vm], [u0 + clipIn, yTop, vm], col);
      slope([eu1, yt, ev0], [eu0, yt, ev0], [eu0, yClipT, vm - halfEV], [eu1, yClipT, vm - halfEV], darkSlope);
      slope([eu1, yClipT, vm - halfEV], [eu0, yClipT, vm - halfEV], [u0 + clipIn, yTop, vm], [u1 - clipIn, yTop, vm], darkSlope);
      // Clipped hip bevels
      hipEnd([eu0, yClipT, vm - halfEV], [eu0, yClipT, vm + halfEV], [u0 + clipIn, yTop, vm], sideSlope);
      hipEnd([eu1, yClipT, vm + halfEV], [eu1, yClipT, vm - halfEV], [u1 - clipIn, yTop, vm], sideSlope);
      if (o.ridgeCap !== false) f.rbox(s, u0 + clipIn, vm - 0.009, u1 - clipIn, vm + 0.009, yTop - 0.002, 0.013, shade(col, 0.78));
    } else {
      const clipIn = Math.min(dv * 0.2, du * 0.32);
      const halfU = (du / 2) * (1 - clipFrac);
      const halfEU = ((eu1 - eu0) / 2) * (1 - clipFrac);
      f.quad(s, [u1, y, v0], [u0, y, v0], [um - halfU, yClip, v0], [um + halfU, yClip, v0], gableCol);
      f.quad(s, [u0, y, v1], [u1, y, v1], [um + halfU, yClip, v1], [um - halfU, yClip, v1], gableCol);
      f.quad(s, [eu0, y, ev0], [eu0, y, ev1], [eu0, yt, ev1], [eu0, yt, ev0], trimCol);
      f.quad(s, [eu1, y, ev1], [eu1, y, ev0], [eu1, yt, ev0], [eu1, yt, ev1], trimCol);
      slope([eu1, yt, ev1], [eu1, yt, ev0], [um + halfEU, yClipT, ev0], [um + halfEU, yClipT, ev1], col);
      slope([um + halfEU, yClipT, ev1], [um + halfEU, yClipT, ev0], [um, yTop, v0 + clipIn], [um, yTop, v1 - clipIn], col);
      slope([eu0, yt, ev0], [eu0, yt, ev1], [um - halfEU, yClipT, ev1], [um - halfEU, yClipT, ev0], darkSlope);
      slope([um - halfEU, yClipT, ev0], [um - halfEU, yClipT, ev1], [um, yTop, v1 - clipIn], [um, yTop, v0 + clipIn], darkSlope);
      hipEnd([um + halfEU, yClipT, ev0], [um - halfEU, yClipT, ev0], [um, yTop, v0 + clipIn], sideSlope);
      hipEnd([um - halfEU, yClipT, ev1], [um + halfEU, yClipT, ev1], [um, yTop, v1 - clipIn], sideSlope);
      if (o.ridgeCap !== false) f.rbox(s, um - 0.009, v0 + clipIn, um + 0.009, v1 - clipIn, yTop - 0.002, 0.013, shade(col, 0.78));
    }
  }

  // Dormers on primary visible slope
  const dormers = Math.max(0, Math.min(3, Math.floor(o.dormers ?? 0)));
  const span = ridgeU ? du : dv;
  const slopeSpan = ridgeU ? dv : du;
  if (dormers > 0 && span >= 0.24 && slopeSpan >= 0.2) {
    const dW = Math.min(0.075, span * 0.22);
    const dD = Math.min(0.065, slopeSpan * 0.26);
    const dH = Math.max(0.032, h * 0.45);
    const dY = y + th + h * 0.26;
    const lit = o.lit ?? 0;
    const seed = o.seed ?? 1;
    for (let k = 0; k < dormers; k++) {
      const t = (k + 0.5) / dormers - 0.5;
      const duOff = ridgeU ? um + t * span * 0.72 : u1 - slopeSpan * 0.24;
      const dvOff = ridgeU ? v1 - slopeSpan * 0.24 : vm + t * span * 0.72;
      const winCol = WIN_DAY;
      const isLit = lit > 0 && hash01(seed + k, 13, 19) < lit;
      if (ridgeU) {
        f.box(s, duOff, dY, dvOff, dW, dH, dD, gableCol);
        f.gable(s, duOff, dY + dH, dvOff, dW, dD, dH * 0.55, col, false, 0.008);
        f.face(isLit ? f.b.e : s, duOff, dvOff + dD / 2, 0, 1, -dW * 0.28, dW * 0.28, dY + dH * 0.18, dY + dH * 0.85, isLit ? mix(winCol, rgb('#ffcf7a'), 0.12) : winCol, isLit ? 0.85 : 0, 0.002);
        trim(f, () => dormerBars(f, duOff, dvOff + dD / 2, 0, 1, dW, dY, dH, litEdge(cityWall(f, trimCol), 0.65)));
      } else {
        f.box(s, duOff, dY, dvOff, dD, dH, dW, gableCol);
        f.gable(s, duOff, dY + dH, dvOff, dD, dW, dH * 0.55, col, true, 0.008);
        f.face(isLit ? f.b.e : s, duOff + dD / 2, dvOff, 1, 0, -dW * 0.28, dW * 0.28, dY + dH * 0.18, dY + dH * 0.85, isLit ? mix(winCol, rgb('#ffcf7a'), 0.12) : winCol, isLit ? 0.85 : 0, 0.002);
        trim(f, () => dormerBars(f, duOff + dD / 2, dvOff, 1, 0, dW, dY, dH, litEdge(cityWall(f, trimCol), 0.65)));
      }
    }
  }

  // Near-only dressing on roofs big enough to read it (porch hoods and canopies stay plain)
  if (Math.min(du, dv) >= 0.18 && Math.max(du, dv) >= 0.24 && h >= 0.03) {
    trim(f, () => {
      // upper halves of clipped gables and the little end bevels carry no courses
      const main = kind === 'hip' ? slopes : slopes.filter((q) => q[0][1] <= y + th + 1e-6);
      roofSlopeTrim(f, main, y, th, kind === 'hip');
      if (kind === 'gable') gableTrim(f, u0, v0, u1, v1, y, h, th, ov, ridgeU, o.ridgeCap !== false, trimCol, gableCol, col);
    });
  }

  // Optional chimney anchored below slope
  if (o.chimney) {
    const ch = o.chimney === true ? {} : o.chimney;
    const cu = ch.u ?? (ridgeU ? u1 - Math.min(0.08, du * 0.22) : um + du * 0.18);
    const cv = ch.v ?? (ridgeU ? v0 + Math.min(0.08, dv * 0.24) : v0 + Math.min(0.08, dv * 0.22));
    const chH = ch.h ?? h * 0.58 + 0.065;
    chimneyStack(f, cu, cv, y + h * 0.42, chH, ch.col ?? P.bricks[0], 0.04);
  }

  return yTop;
}

/* ------------------------------------------------------------------------------------------ */
/* Waterfront detail kit (M2.2 / M2.3 dock, ferry_terminal, quay, cargo_seaport)              */
/* ------------------------------------------------------------------------------------------ */
/** Weathered bronze / stone tone so bollards read as quiet street furniture, not black stripes. */
const BOLLARD_BRONZE = rgb('#a08c6a');
/** Cast-iron mooring bollard with base plate and mushroom cap (weathered bronze by default). */
export function mooringBollard(f: Frame, u: number, v: number, y: number, s = 1, col: RGB = BOLLARD_BRONZE): void {
  detail(f, () => {
    const m = f.b.m;
    f.box(m, u, y, v, 0.022 * s, 0.005 * s, 0.022 * s, shade(col, 0.85));
    f.cyl(m, u, y + 0.005 * s, v, 0.008 * s, 0.022 * s, col, 6, 0.006 * s);
    f.cyl(m, u, y + 0.027 * s, v, 0.011 * s, 0.007 * s, shade(col, 1.15), 6, 0.009 * s);
  });
}

/** Single timber piling anchored to seabed (`botY = -ELEV_UNIT - 0.16`) with iron collar. */
export function timberPiling(
  f: Frame,
  u: number,
  v: number,
  topY: number,
  botY = -ELEV_UNIT - 0.16,
  r = 0.022,
  col: RGB = P.timber
): void {
  const h = topY - botY;
  if (h <= 0.01) return;
  f.cyl(f.b.s, u, botY, v, r, h, col, 6, r * 0.95, shade(col, 1.12));
  detail(f, () => f.cyl(f.b.m, u, Math.max(botY + 0.01, topY - 0.028), v, r * 1.06, 0.008, P.steelDark, 6));
}

/** Paired perimeter timber pilings and optional cross-bracing under a pier deck. */
export function pierPilings(
  f: Frame,
  u0: number,
  v0: number,
  u1: number,
  v1: number,
  deckY: number,
  alongV: boolean,
  o: { botY?: number; step?: number; r?: number; col?: RGB; capCol?: RGB; crossBrace?: boolean } = {}
): void {
  const botY = o.botY ?? -ELEV_UNIT - 0.16;
  const step = Math.max(0.1, o.step ?? 0.22);
  const r = o.r ?? 0.022;
  const col = o.col ?? P.timber;
  const capCol = o.capCol ?? shade(col, 0.85);
  const cross = o.crossBrace !== false;
  if (alongV) {
    const len = v1 - v0;
    const count = Math.max(2, Math.round(len / step) + 1);
    for (let i = 0; i < count; i++) {
      const pv = v0 + r + (i / Math.max(1, count - 1)) * Math.max(0.02, len - r * 2);
      timberPiling(f, u0 + r, pv, deckY, botY, r, col);
      timberPiling(f, u1 - r, pv, deckY, botY, r, col);
      if (cross) f.rbox(f.b.s, u0 + r, pv - 0.008, u1 - r, pv + 0.008, deckY - 0.036, 0.014, capCol);
    }
  } else {
    const len = u1 - u0;
    const count = Math.max(2, Math.round(len / step) + 1);
    for (let i = 0; i < count; i++) {
      const pu = u0 + r + (i / Math.max(1, count - 1)) * Math.max(0.02, len - r * 2);
      timberPiling(f, pu, v0 + r, deckY, botY, r, col);
      timberPiling(f, pu, v1 - r, deckY, botY, r, col);
      if (cross) f.rbox(f.b.s, pu - 0.008, v0 + r, pu + 0.008, v1 - r, deckY - 0.036, 0.014, capCol);
    }
  }
}

/** Dressed stone seawall coping curb with optional bollards, safety rails, lamps, or blockade markers. */
export function seawallCoping(
  f: Frame,
  side: number,
  u0: number,
  v0: number,
  u1: number,
  v1: number,
  y: number,
  col: RGB = P.limestone[1],
  o: { h?: number; w?: number; bollards?: boolean; lamps?: boolean; lit?: boolean; blockaded?: boolean; railings?: boolean } = {}
): void {
  const s = f.b.s;
  const h = o.h ?? 0.024;
  const w = o.w ?? 0.044;
  const topY = y + h;
  const horiz = side === 0 || side === 2;
  const span = horiz ? u1 - u0 : v1 - v0;
  if (span < 0.05) return;

  if (side === 0) f.rbox(s, u0, v1 - w, u1, v1, y, h, col, { top: shade(col, 1.06) });
  else if (side === 1) f.rbox(s, u1 - w, v0, u1, v1, y, h, col, { top: shade(col, 1.06) });
  else if (side === 2) f.rbox(s, u0, v0, u1, v0 + w, y, h, col, { top: shade(col, 1.06) });
  else f.rbox(s, u0, v0, u0 + w, v1, y, h, col, { top: shade(col, 1.06) });

  const ptAt = (frac: number): [number, number] => {
    if (side === 0) return [u0 + frac * (u1 - u0), v1 - w * 0.5];
    if (side === 1) return [u1 - w * 0.5, v0 + frac * (v1 - v0)];
    if (side === 2) return [u0 + frac * (u1 - u0), v0 + w * 0.5];
    return [u0 + w * 0.5, v0 + frac * (v1 - v0)];
  };

  if (o.bollards) {
    // sparse (about one per 0.6 tile of edge) and short
    const n = Math.max(1, Math.round(span / 0.6));
    for (let i = 0; i < n; i++) {
      const [bu, bv] = ptAt(n === 1 ? 0.5 : 0.2 + (i / (n - 1)) * 0.6);
      mooringBollard(f, bu, bv, topY, 0.7);
    }
  }
  if (o.railings) {
    const n = Math.max(2, Math.round(span / 0.18) + 1);
    for (let i = 0; i < n; i++) {
      const [pu, pv] = ptAt(0.06 + (i / (n - 1)) * 0.88);
      f.box(f.b.m, pu, topY, pv, 0.007, 0.034, 0.007, P.steelDark);
    }
    const [au, av] = ptAt(0.06);
    const [bu, bv] = ptAt(0.94);
    f.rbox(f.b.m, Math.min(au, bu) - 0.003, Math.min(av, bv) - 0.003, Math.max(au, bu) + 0.003, Math.max(av, bv) + 0.003, topY + 0.03, 0.005, P.steel);
  }
  if (o.lamps) {
    const [lu, lv] = ptAt(0.5);
    lampPost(f, lu, lv, topY, 0.085, o.lit ?? true);
  }
  if (o.blockaded) {
    for (const frac of [0.28, 0.72]) {
      const [bu, bv] = ptAt(frac);
      f.box(s, bu, topY, bv, 0.026, 0.028, 0.026, P.red);
      f.box(s, bu, topY + 0.028, bv, 0.022, 0.012, 0.022, P.white);
    }
  }
}

/** Cluster of wooden cargo crates, strapped pallet box, and banded barrels grounded at y. */
export function cargoCrates(
  f: Frame,
  u: number,
  v: number,
  y: number,
  seed: number,
  o: { count?: number; scale?: number; barrels?: boolean } = {}
): void {
  const s = f.b.s;
  const sc = o.scale ?? 1;
  const count = Math.max(1, Math.min(4, o.count ?? 3));
  const offsets: [number, number, number, number, number][] = [
    [-0.024 * sc, -0.018 * sc, 0.042 * sc, 0.032 * sc, 0.036 * sc],
    [0.026 * sc, -0.014 * sc, 0.034 * sc, 0.026 * sc, 0.034 * sc],
    [-0.014 * sc, 0.024 * sc, 0.036 * sc, 0.028 * sc, 0.032 * sc],
    [0.022 * sc, 0.022 * sc, 0.03 * sc, 0.022 * sc, 0.03 * sc],
  ];
  const cols = [P.wood, P.woodLight, shade(P.timber, 1.25)];
  for (let i = 0; i < count; i++) {
    const [du, dv, su, sh, sv] = offsets[i];
    const col = pick(cols, hash01(seed + i, 31, 47));
    f.box(s, u + du, y, v + dv, su, sh, sv, col, { top: shade(col, 1.08) });
  }
  if (count >= 2 && hash01(seed, 7, 53) > 0.35) {
    f.box(s, u - 0.022 * sc, y + 0.032 * sc, v - 0.016 * sc, 0.024 * sc, 0.022 * sc, 0.024 * sc, P.woodLight);
  }
  if (o.barrels !== false) {
    const bu = u + 0.032 * sc, bv = v + 0.024 * sc;
    detail(f, () => {
      f.cyl(s, bu, y, bv, 0.012 * sc, 0.028 * sc, P.timber, 6);
      f.cyl(f.b.m, bu, y + 0.012 * sc, bv, 0.014 * sc, 0.004 * sc, P.steelDark, 6);
    });
  }
}

function emitSlopedRailBeam(
  f: Frame,
  bat: GeoBatch,
  sideU: number,
  v0: number,
  v1: number,
  y0: number,
  y1: number,
  bh: number,
  thick: number,
  col: RGB
): void {
  const flip = v1 < v0;
  const va = flip ? v1 : v0;
  const vb = flip ? v0 : v1;
  if (vb - va < 1e-4) return;
  const ya = flip ? y1 : y0;
  const yb = flip ? y0 : y1;
  const ht = thick / 2;
  const u0 = sideU - ht;
  const u1 = sideU + ht;
  const a00: V3 = [u0, ya, va], a10: V3 = [u1, ya, va];
  const a01: V3 = [u0, ya + bh, va], a11: V3 = [u1, ya + bh, va];
  const b00: V3 = [u0, yb, vb], b10: V3 = [u1, yb, vb];
  const b01: V3 = [u0, yb + bh, vb], b11: V3 = [u1, yb + bh, vb];
  const dark = shade(col, 0.9);
  f.quad(bat, a10, a11, b11, b10, col); // +u
  f.quad(bat, b00, b01, a01, a00, col); // -u
  f.quad(bat, a01, b01, b11, a11, shade(col, 1.06)); // top
  f.quad(bat, a00, a10, b10, b00, dark); // bottom
  f.quad(bat, a10, a00, a01, a11, dark); // -v cap
  f.quad(bat, b00, b10, b11, b01, dark); // +v cap
}

/** Stepped timber/steel gangway connecting upper bulkhead y0 at v0 to lower pier deck y1 at v1. */
export function waterfrontGangway(
  f: Frame,
  u: number,
  v0: number,
  v1: number,
  y0: number,
  y1: number,
  w = 0.08,
  col: RGB = P.wood,
  railCol: RGB = P.steelDark
): void {
  const s = f.b.s, m = f.b.m;
  const steps = 5;
  const hw = w / 2;
  const dv = (v1 - v0) / steps;
  const dy = (y1 - y0) / steps;
  const yFloor = Math.min(y0, y1);
  for (let i = 0; i < steps; i++) {
    const va = v0 + i * dv, vb = va + dv;
    const ya = y0 + i * dy;
    const base = Math.min(ya, y0 + (i + 1) * dy) - 0.01;
    f.rbox(s, u - hw, Math.min(va, vb), u + hw, Math.max(va, vb), Math.max(yFloor, base), Math.abs(dy) + 0.012, col, { top: shade(col, 1.08) });
  }
  // 3D closed stringers & safety rails (visible from all isometric rotations under THREE.FrontSide)
  for (const sideU of [u - hw - 0.005, u + hw + 0.005]) {
    emitSlopedRailBeam(f, m, sideU, v0, v1, y0 + 0.001, y1 + 0.001, 0.014, 0.006, railCol);
    for (const frac of [0, 0.5, 1]) {
      const pv = v0 + (v1 - v0) * frac;
      const py = y0 + (y1 - y0) * frac;
      f.box(m, sideU, py, pv, 0.007, 0.042, 0.007, railCol);
    }
    emitSlopedRailBeam(f, m, sideU, v0, v1, y0 + 0.037, y1 + 0.037, 0.006, 0.006, railCol);
  }
}

/* ------------------------------------------------------------------------------------------ */
/* Architectural trim, chamfered & multi-wing footprint helpers (M2.1+)                        */
/* ------------------------------------------------------------------------------------------ */
/** Grounded stone plinth course around a rect, returning top y. */
export function plinth(
  f: Frame,
  u0: number,
  v0: number,
  u1: number,
  v1: number,
  y: number,
  h = 0.028,
  col: RGB = shade(P.limestone[1], 0.85),
  out = 0.006
): number {
  f.rbox(f.b.s, u0 - out, v0 - out, u1 + out, v1 + out, y, h, col, { top: shade(col, 1.06) });
  if (h >= 0.016) {
    // projecting water-table moulding just under the top of the course
    const o = out + 0.0012;
    trim(f, () => edgeRing(f, u0 - o, v0 - o, u1 + o, v1 + o, y + h - 0.0095, y + h - 0.0022, 0.0045, litEdge(cityWall(f, col), 0.4), false, y + h - 0.0040));
  }
  return y + h;
}

/** Two-tier projecting classical cornice, returning top y. */
export function cornice(
  f: Frame,
  u0: number,
  v0: number,
  u1: number,
  v1: number,
  y: number,
  col: RGB,
  out = 0.02,
  h = 0.026
): number {
  const s = f.b.s;
  const h1 = h * 0.4;
  f.rbox(s, u0 - out * 0.55, v0 - out * 0.55, u1 + out * 0.55, v1 + out * 0.55, y, h1, shade(col, 0.92));
  f.rbox(s, u0 - out, v0 - out, u1 + out, v1 + out, y + h1, h - h1, col, { top: shade(col, 1.04) });
  if (out >= 0.008 && h >= 0.016) {
    // lit nosing along the top edge of the upper tier
    const o = out + 0.0012;
    trim(f, () => edgeRing(f, u0 - o, v0 - o, u1 + o, v1 + o, y + h - 0.0095, y + h - 0.0022, 0.0045, litEdge(cityWall(f, col), 0.45), false, y + h - 0.0040));
  }
  return y + h;
}

/** Near-only trimmings of an awning: cloth cheeks at the chosen ends and a scalloped lower edge. */
function awningTrim(f: Frame, side: number, t0: number, t1: number, edge: number, y: number, depth: number, col: RGB, drop: number, ends: number): void {
  const [nu, nv] = SIDE_N[side];
  const val = shade(col, 0.8), cheek = shade(col, 0.88);
  // (along, height, distance out from the wall) -> local point, on whichever side
  const at = (t: number, yy: number, o: number): V3 => (side === 1 || side === 3 ? [edge + nu * o, yy, t] : [t, yy, edge + nv * o]);
  // `flip`: sides 0 and 3 run their along-coordinate with the outward-facing winding, 1 and 2 against it
  const flip = side === 1 || side === 2;
  const tri = (a: V3, b: V3, c: V3, col2: RGB): void => (flip ? f.tri(f.b.s, a, c, b, col2) : f.tri(f.b.s, a, b, c, col2));
  if (ends & 1) {
    const p = at(t0, y + drop, 0.004), q = at(t0, y, depth), w = at(t0, y, 0.004);
    if (side === 0 || side === 1) f.tri(f.b.s, ...(side === 0 ? [p, w, q] : [p, q, w]) as [V3, V3, V3], cheek);
    else f.tri(f.b.s, ...(side === 2 ? [p, w, q] : [p, q, w]) as [V3, V3, V3], cheek);
  }
  if (ends & 2) {
    const p = at(t1, y + drop, 0.004), q = at(t1, y, depth), w = at(t1, y, 0.004);
    if (side === 0 || side === 1) f.tri(f.b.s, ...(side === 0 ? [p, q, w] : [p, w, q]) as [V3, V3, V3], cheek);
    else f.tri(f.b.s, ...(side === 2 ? [p, q, w] : [p, w, q]) as [V3, V3, V3], cheek);
  }
  const span = t1 - t0;
  const n = Math.max(1, Math.min(12, Math.round(span / 0.028)));
  const yv = y - 0.01;
  for (let i = 0; i < n; i++) {
    const a = t0 + (i / n) * span, b = t0 + ((i + 1) / n) * span;
    tri(at(a, yv, depth), at((a + b) / 2, yv - 0.008, depth), at(b, yv, depth), val);
  }
}

/** Sloped fabric/metal shop awning with front valance on any local side (0=+v, 1=+u, 2=-v, 3=-u). */
export function awning(
  f: Frame,
  side: number,
  t0: number,
  t1: number,
  edgeCoord: number,
  y: number,
  depth: number,
  col: RGB,
  drop = 0.024
): void {
  awningCloth(f, side, t0, t1, edgeCoord, y, depth, col, drop);
  nearOnly(f, () => awningTrim(f, side, t0, t1, edgeCoord, y, depth, col, drop, 3));
}

/** The awning's two core faces: the sloped cloth and its valance. */
function awningCloth(f: Frame, side: number, t0: number, t1: number, edgeCoord: number, y: number, depth: number, col: RGB, drop: number): void {
  const s = f.b.s;
  const val = shade(col, 0.8);
  const valH = 0.01;
  if (side === 0) {
    f.quad(s, [t0, y + drop, edgeCoord + 0.004], [t0, y, edgeCoord + depth], [t1, y, edgeCoord + depth], [t1, y + drop, edgeCoord + 0.004], col);
    f.quad(s, [t0, y, edgeCoord + depth], [t0, y - valH, edgeCoord + depth], [t1, y - valH, edgeCoord + depth], [t1, y, edgeCoord + depth], val);
  } else if (side === 1) {
    f.quad(s, [edgeCoord + 0.004, y + drop, t1], [edgeCoord + depth, y, t1], [edgeCoord + depth, y, t0], [edgeCoord + 0.004, y + drop, t0], col);
    f.quad(s, [edgeCoord + depth, y, t1], [edgeCoord + depth, y - valH, t1], [edgeCoord + depth, y - valH, t0], [edgeCoord + depth, y, t0], val);
  } else if (side === 2) {
    f.quad(s, [t1, y + drop, edgeCoord - 0.004], [t1, y, edgeCoord - depth], [t0, y, edgeCoord - depth], [t0, y + drop, edgeCoord - 0.004], col);
    f.quad(s, [t1, y, edgeCoord - depth], [t1, y - valH, edgeCoord - depth], [t0, y - valH, edgeCoord - depth], [t0, y, edgeCoord - depth], val);
  } else {
    f.quad(s, [edgeCoord - 0.004, y + drop, t0], [edgeCoord - depth, y, t0], [edgeCoord - depth, y, t1], [edgeCoord - 0.004, y + drop, t1], col);
    f.quad(s, [edgeCoord - depth, y, t0], [edgeCoord - depth, y - valH, t0], [edgeCoord - depth, y - valH, t1], [edgeCoord - depth, y, t1], val);
  }
}

function emitOctPrism(
  f: Frame,
  u0: number,
  v0: number,
  u1: number,
  v1: number,
  y: number,
  h: number,
  chamfer: number,
  wall: RGB,
  topCol: RGB
): void {
  const s = f.b.s;
  const c = Math.max(0.01, Math.min(chamfer, (u1 - u0) * 0.28, (v1 - v0) * 0.28));
  const y1 = y + h;
  const um = (u0 + u1) / 2, vm = (v0 + v1) / 2;
  if (!f.plain && u1 - u0 > 0.1 && v1 - v0 > 0.1) topCol = gradeCol(f.cx, f.cz, topCol, 'roof'); // the lid is a fan of triangles
  const ring: [number, number][] = [
    [u0 + c, v1],
    [u1 - c, v1],
    [u1, v1 - c],
    [u1, v0 + c],
    [u1 - c, v0],
    [u0 + c, v0],
    [u0, v0 + c],
    [u0, v1 - c],
  ];
  const diag = shade(wall, 0.94);
  for (let i = 0; i < 8; i++) {
    const [ua, va] = ring[i];
    const [ub, vb] = ring[(i + 1) % 8];
    const col = i % 2 === 0 ? wall : diag;
    f.quad(s, [ua, y, va], [ub, y, vb], [ub, y1, vb], [ua, y1, va], col);
    f.tri(s, [um, y1, vm], [ua, y1, va], [ub, y1, vb], topCol);
  }
}

/** Octagonal corner-chamfered block with cardinal windows, plinth, cornice, and bevel trim. Returns top y. */
export function chamferedBlock(
  f: Frame,
  u0: number,
  v0: number,
  u1: number,
  v1: number,
  y: number,
  floors: number,
  chamfer: number,
  st: BlockStyle,
  seed: number
): number {
  const fh = st.floorH ?? FLOOR_H;
  const gH = st.shop ? fh * 1.5 : fh;
  const H = gH + (floors - 1) * fh + 0.025;
  // like windowedBlock: clutter already on the roof this tower stands on is cut where the tower covers it
  cullBuriedClutter(f, u0, v0, u1, v1, y, y + H);
  const c = Math.max(0.02, Math.min(chamfer, (u1 - u0) * 0.26, (v1 - v0) * 0.26));
  const plinthH = st.shop ? 0.04 : 0.028;
  const plinthCol = st.shop ? mix(st.trim, BASE_COURSE, 0.7) : shade(st.trim, 0.86);

  emitOctPrism(f, u0, v0, u1, v1, y, H, c, st.wall, st.roof);
  emitOctPrism(f, u0 - 0.006, v0 - 0.006, u1 + 0.006, v1 + 0.006, y, plinthH, c + 0.003, plinthCol, plinthCol);

  if (st.cornice !== false) {
    const corn = mix(st.trim, rgb('#e8dcc0'), 0.5);
    emitOctPrism(f, u0 - 0.012, v0 - 0.012, u1 + 0.012, v1 + 0.012, y + H - 0.028, 0.026, c + 0.005, corn, corn);
  }

  const wo: WinOpts = {
    wFrac: st.wFrac ?? 0.62,
    winH: st.winH ?? fh * 0.62,
    col: st.win,
    lit: st.boarded ? 0 : st.lit,
    sill: shade(st.trim, 1.02),
    office: st.office,
  };
  const ys = rowYs(y + gH, floors - 1, fh);
  const gWinH = Math.min(wo.winH ?? fh * 0.62, Math.max(0.02, gH - plinthH - 0.014));
  const uSpan = u1 - u0 - 2 * c, vSpan = v1 - v0 - 2 * c;
  if (uSpan > 0.06) {
    const uBays = Math.max(1, Math.round(uSpan / (st.bayW ?? 0.1)));
    for (const d of [0, 2]) {
      windowRows(f, u0 + c, v0, u1 - c, v1, d, [y + plinthH + 0.004], seed + 5, { ...wo, winH: gWinH, sill: null, bays: uBays });
      windowRows(f, u0 + c, v0, u1 - c, v1, d, ys, seed, { ...wo, bays: uBays });
    }
  }
  if (vSpan > 0.06) {
    const vBays = Math.max(1, Math.round(vSpan / (st.bayW ?? 0.1)));
    for (const d of [1, 3]) {
      windowRows(f, u0, v0 + c, u1, v1 - c, d, [y + plinthH + 0.004], seed + 5, { ...wo, winH: gWinH, sill: null, bays: vBays });
      windowRows(f, u0, v0 + c, u1, v1 - c, d, ys, seed, { ...wo, bays: vBays });
    }
  }
  // Vertical window slit on diagonal corner chamfers for mid/high-rise articulation
  if (floors >= 2 && !st.boarded) {
    const bevelPts: [number, number, number, number][] = [
      [u1 - c * 0.5, v1 - c * 0.5, Math.SQRT1_2, Math.SQRT1_2],
      [u1 - c * 0.5, v0 + c * 0.5, Math.SQRT1_2, -Math.SQRT1_2],
      [u0 + c * 0.5, v0 + c * 0.5, -Math.SQRT1_2, -Math.SQRT1_2],
      [u0 + c * 0.5, v1 - c * 0.5, -Math.SQRT1_2, Math.SQRT1_2],
    ];
    const hw = Math.min(0.028, c * 0.36);
    const lit = st.lit ?? 0.65;
    for (let k = 0; k < 4; k++) {
      const [cu, cv, nu, nv] = bevelPts[k];
      for (let r = 0; r < ys.length; r++) {
        const isLit = lit > 0 && hash01(seed + k * 19, r * 11, 617) < lit * 0.6;
        f.face(isLit ? f.b.e : f.b.s, cu, cv, nu, nv, -hw, hw, ys[r], ys[r] + (wo.winH ?? fh * 0.62), st.win ?? WIN_DAY, isLit ? 0.6 : 0, 0.003);
      }
    }
  }
  return y + H;
}

/**
 * B2 roof fix for big octagonal (chamfered) blocks: a stepped two-tier roof ring, a glass skylight band at
 * ~60% of the radius and HVAC units, so the largest downtown mass no longer reads as a featureless lid.
 * Call only on a topmost chamfered roof. Returns the top y.
 */
export function octRoofCrown(f: Frame, u0: number, v0: number, u1: number, v1: number, y: number, chamfer: number, roof: RGB, seed: number, lit = 0): number {
  const du = u1 - u0, dv = v1 - v0;
  if (du < 0.36 || dv < 0.36) return y;
  const step = Math.min(0.07, du * 0.09);
  const c = Math.max(0.02, chamfer);
  const tier1 = shade(roof, 0.92);
  emitOctPrism(f, u0 + step, v0 + step, u1 - step, v1 - step, y, 0.026, c * 0.8, shade(roof, 0.8), tier1);
  const y2 = y + 0.026;
  const s2 = step * 2.2;
  emitOctPrism(f, u0 + s2, v0 + s2, u1 - s2, v1 - s2, y2, 0.02, c * 0.6, shade(roof, 0.86), roof);
  const y3 = y2 + 0.02;
  // skylight band: flat octagonal glass ring between 48% and 62% of the half extents
  const um = (u0 + u1) / 2, vm = (v0 + v1) / 2;
  const ring = (k: number): [number, number][] => {
    const hu = (du / 2) * k, hv = (dv / 2) * k, cc = c * k;
    return [
      [um - hu + cc, vm + hv], [um + hu - cc, vm + hv], [um + hu, vm + hv - cc], [um + hu, vm - hv + cc],
      [um + hu - cc, vm - hv], [um - hu + cc, vm - hv], [um - hu, vm - hv + cc], [um - hu, vm + hv - cc],
    ];
  };
  const ro = ring(0.62), ri = ring(0.46);
  const sky = rgb('#9fc4d8');
  const yy = y3 + 0.003;
  for (let i = 0; i < 8; i++) {
    const j = (i + 1) % 8;
    f.quad(f.b.g, [ro[i][0], yy, ro[i][1]], [ro[j][0], yy, ro[j][1]], [ri[j][0], yy, ri[j][1]], [ri[i][0], yy, ri[i][1]], sky, lit > 0 ? 0.3 : 0);
  }
  // HVAC units on the inner deck, near-only
  detail(f, () => {
    const n = 4 + Math.floor(hash01(seed, 5, 91) * 3);
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2 + 0.4;
      const pu = um + Math.cos(a) * du * 0.18, pv = vm + Math.sin(a) * dv * 0.18;
      hvac(f, pu, pv, y3, 0.05, 0.04, 0.022 + hash01(seed, i, 92) * 0.014, pick(HVAC_COLS, hash01(seed, i, 93)));
    }
  });
  return y3;
}

/** Octagonal chamfered podium of explicit height h (for towers, banks, and emporia). Returns y + h. */
export function chamferedPodium(
  f: Frame,
  u0: number,
  v0: number,
  u1: number,
  v1: number,
  y: number,
  h: number,
  chamfer: number,
  wall: RGB,
  trim: RGB,
  roof: RGB,
  o: { lit?: number; boarded?: boolean; shop?: boolean; floors?: number; seed?: number } = {}
): number {
  const fl = o.floors ?? Math.max(1, Math.round(h / FLOOR_H));
  const c = Math.max(0.02, Math.min(chamfer, (u1 - u0) * 0.26, (v1 - v0) * 0.26));
  const fh = Math.max(0.05, (h - 0.025) / (o.shop ? fl + 0.5 : fl));
  return chamferedBlock(f, u0, v0, u1, v1, y, fl, c, {
    wall,
    trim,
    roof,
    shop: o.shop,
    lit: o.lit,
    boarded: o.boarded,
    floorH: fh,
    cornice: true,
    parapet: false,
  }, o.seed ?? 1);
}

export interface WingFootprintOpts {
  wall: RGB;
  trim: RGB;
  roof: RGB;
  bayW?: number;
  shop?: boolean;
  /** AD5: per-unit shopfronts on the +v face (see BlockStyle.shopUnits). */
  shopUnits?: boolean;
  awning?: RGB | null;
  piers?: boolean;
  lit?: number;
  boarded?: boolean;
  office?: boolean;
  floorH?: number;
  courtyardCol?: RGB;
  parapet?: boolean;
  clutter?: boolean;
  era?: number;
  style?: Style;
  use?: 'residential' | 'commercial' | 'office' | 'industrial';
  legacyClutter?: boolean;
  seed: number;
}

/**
 * Non-overlapping L-shaped masonry block with blind junction face and distinct wing height
 * (zero coplanar Z-fighting). Returns top heights and the open corner courtRect.
 */
export function lShapeBlock(
  f: Frame,
  u0: number,
  v0: number,
  u1: number,
  v1: number,
  y: number,
  floors: number,
  o: WingFootprintOpts & { flipU?: boolean; flipV?: boolean; wingFrac?: number }
): { topY: number; wingTopY: number; mainRect: [number, number, number, number]; wingRect: [number, number, number, number]; courtRect: [number, number, number, number] } {
  const du = u1 - u0, dv = v1 - v0;
  const wf = o.wingFrac ?? 0.48;
  const fh = o.floorH ?? FLOOR_H;
  const wingFl = Math.max(1, floors - 1);
  const wingFh = wingFl === floors ? fh * 0.86 : fh;

  const vSplit = o.flipV ? v0 + dv * (1 - wf) : v0 + dv * wf;
  const mainV0 = o.flipV ? vSplit : v0;
  const mainV1 = o.flipV ? v1 : vSplit;
  const wingV0 = o.flipV ? v0 : vSplit + 0.006;
  const wingV1 = o.flipV ? vSplit - 0.006 : v1;

  const uSplit = o.flipU ? u1 - du * wf : u0 + du * wf;
  const wingU0 = o.flipU ? uSplit : u0 + 0.004;
  const wingU1 = o.flipU ? u1 - 0.004 : uSplit;
  const courtU0 = o.flipU ? u0 : uSplit + 0.004;
  const courtU1 = o.flipU ? uSplit - 0.004 : u1;

  const wingCtx = {
    ...(o.era !== undefined ? { era: o.era } : {}),
    ...(o.style !== undefined ? { style: o.style } : {}),
    ...(o.use !== undefined ? { use: o.use } : {}),
    ...(o.legacyClutter !== undefined ? { legacyClutter: o.legacyClutter } : {}),
  };

  const topY = windowedBlock(f, u0, mainV0, u1, mainV1, y, floors, {
    wall: o.wall,
    trim: o.trim,
    roof: o.roof,
    bayW: o.bayW,
    shop: o.shop,
    shopUnits: o.shopUnits,
    awning: o.flipV ? o.awning : null,
    piers: o.piers,
    lit: o.lit,
    boarded: o.boarded,
    office: o.office,
    entrance: false,
    floorH: fh,
    ...(o.parapet !== undefined ? { parapet: o.parapet } : {}),
    ...(o.clutter !== undefined ? { clutter: o.clutter } : {}),
    ...wingCtx,
  }, o.seed);

  const wingTopY = windowedBlock(f, wingU0, wingV0, wingU1, wingV1, y, wingFl, {
    wall: shade(o.wall, 0.98),
    trim: o.trim,
    roof: o.roof,
    bayW: o.bayW,
    shop: o.shop,
    shopUnits: o.shopUnits,
    awning: o.flipV ? null : o.awning,
    piers: o.piers,
    lit: o.lit,
    boarded: o.boarded,
    office: o.office,
    floorH: wingFh,
    blind: [o.flipV ? 0 : 2],
    ...(o.parapet !== undefined ? { parapet: o.parapet } : {}),
    ...(o.clutter !== undefined ? { clutter: o.clutter } : {}),
    ...(Math.max(wingU1 - wingU0, wingV1 - wingV0) <= 0.4 ? { corniceOut: 0.014 } : {}),
    ...wingCtx,
  }, o.seed + 17);

  const courtRect: [number, number, number, number] = [courtU0, o.flipV ? v0 : vSplit + 0.004, courtU1, o.flipV ? vSplit - 0.004 : v1];
  if (o.courtyardCol && courtRect[2] - courtRect[0] > 0.06 && courtRect[3] - courtRect[1] > 0.06) {
    pad(f, courtRect[0], courtRect[1], courtRect[2], courtRect[3], o.courtyardCol, y, 0.007);
  }
  return { topY, wingTopY, mainRect: [u0, mainV0, u1, mainV1], wingRect: [wingU0, wingV0, wingU1, wingV1], courtRect };
}

/**
 * Non-overlapping U-shaped courtyard building (rear pavilion + two flanking wings).
 * Wings are inset by 0.003 on u, offset 0.002 on v, blind on -v, and distinct in height.
 */
export function uShapeCourtyardBlock(
  f: Frame,
  u0: number,
  v0: number,
  u1: number,
  v1: number,
  y: number,
  floors: number,
  o: WingFootprintOpts & { wingDepthFrac?: number; wingFloors?: number }
): { topY: number; wingTopY: number; courtRect: [number, number, number, number] } {
  const du = u1 - u0, dv = v1 - v0;
  const fh = o.floorH ?? FLOOR_H;
  const backV1 = v0 + dv * (o.wingDepthFrac ?? 0.48);
  const wingW = du * 0.3;
  const wingFl = o.wingFloors ?? Math.max(1, floors - 1);
  const wingFh = wingFl === floors ? fh * 0.86 : fh;

  const wingCtx = {
    ...(o.era !== undefined ? { era: o.era } : {}),
    ...(o.style !== undefined ? { style: o.style } : {}),
    ...(o.use !== undefined ? { use: o.use } : {}),
    ...(o.legacyClutter !== undefined ? { legacyClutter: o.legacyClutter } : {}),
  };

  const topY = windowedBlock(f, u0, v0, u1, backV1, y, floors, {
    wall: o.wall,
    trim: o.trim,
    roof: o.roof,
    bayW: o.bayW,
    shop: o.shop,
    shopUnits: o.shopUnits,
    piers: o.piers,
    lit: o.lit,
    boarded: o.boarded,
    office: o.office,
    entrance: false,
    floorH: fh,
    ...(o.parapet !== undefined ? { parapet: o.parapet } : {}),
    ...(o.clutter !== undefined ? { clutter: o.clutter } : {}),
    ...wingCtx,
  }, o.seed);

  const wingTopY = windowedBlock(f, u0 + 0.004, backV1 + 0.006, u0 + wingW, v1, y, wingFl, {
    wall: shade(o.wall, 0.98),
    trim: o.trim,
    roof: o.roof,
    bayW: o.bayW,
    shop: o.shop,
    shopUnits: o.shopUnits,
    awning: o.awning,
    piers: o.piers,
    lit: o.lit,
    boarded: o.boarded,
    office: o.office,
    floorH: wingFh,
    blind: [2],
    ...(o.parapet !== undefined ? { parapet: o.parapet } : {}),
    ...(o.clutter !== undefined ? { clutter: o.clutter } : {}),
    ...wingCtx,
  }, o.seed + 13);

  windowedBlock(f, u1 - wingW, backV1 + 0.006, u1 - 0.004, v1, y, wingFl, {
    wall: shade(o.wall, 0.98),
    trim: o.trim,
    roof: o.roof,
    bayW: o.bayW,
    shop: o.shop,
    shopUnits: o.shopUnits,
    awning: o.awning,
    piers: o.piers,
    lit: o.lit,
    boarded: o.boarded,
    office: o.office,
    floorH: wingFh,
    blind: [2],
    ...(o.parapet !== undefined ? { parapet: o.parapet } : {}),
    ...(o.clutter !== undefined ? { clutter: o.clutter } : {}),
    ...wingCtx,
  }, o.seed + 29);

  const courtRect: [number, number, number, number] = [u0 + wingW + 0.004, backV1 + 0.004, u1 - wingW - 0.004, v1];
  if (o.courtyardCol && courtRect[2] - courtRect[0] > 0.06 && courtRect[3] - courtRect[1] > 0.06) {
    pad(f, courtRect[0], courtRect[1], courtRect[2], courtRect[3], o.courtyardCol, y, 0.007);
  }
  return { topY, wingTopY, courtRect };
}

/**
 * Non-overlapping H-shaped building (two flanking wings + recessed central bridge bar).
 */
export function hShapeBlock(
  f: Frame,
  u0: number,
  v0: number,
  u1: number,
  v1: number,
  y: number,
  floors: number,
  o: WingFootprintOpts & { bridgeFloors?: number }
): { topY: number; bridgeTopY: number } {
  const du = u1 - u0, dv = v1 - v0;
  const fh = o.floorH ?? FLOOR_H;
  const wingW = du * 0.31;
  const bridgeFl = o.bridgeFloors ?? Math.max(1, floors - 1);
  const bridgeFh = bridgeFl === floors ? fh * 0.84 : fh;
  const vInset = dv * 0.22;

  const wingCtx = {
    ...(o.era !== undefined ? { era: o.era } : {}),
    ...(o.style !== undefined ? { style: o.style } : {}),
    ...(o.use !== undefined ? { use: o.use } : {}),
    ...(o.legacyClutter !== undefined ? { legacyClutter: o.legacyClutter } : {}),
  };

  const topY = windowedBlock(f, u0, v0, u0 + wingW, v1, y, floors, {
    wall: o.wall,
    trim: o.trim,
    roof: o.roof,
    bayW: o.bayW,
    shop: o.shop,
    shopUnits: o.shopUnits,
    awning: o.awning,
    piers: o.piers,
    lit: o.lit,
    boarded: o.boarded,
    office: o.office,
    floorH: fh,
    ...(o.parapet !== undefined ? { parapet: o.parapet } : {}),
    ...(o.clutter !== undefined ? { clutter: o.clutter } : {}),
    ...wingCtx,
  }, o.seed);

  windowedBlock(f, u1 - wingW, v0, u1, v1, y, floors, {
    wall: o.wall,
    trim: o.trim,
    roof: o.roof,
    bayW: o.bayW,
    shop: o.shop,
    shopUnits: o.shopUnits,
    awning: o.awning,
    piers: o.piers,
    lit: o.lit,
    boarded: o.boarded,
    office: o.office,
    floorH: fh,
    ...(o.parapet !== undefined ? { parapet: o.parapet } : {}),
    ...(o.clutter !== undefined ? { clutter: o.clutter } : {}),
    ...wingCtx,
  }, o.seed + 19);

  const bridgeTopY = windowedBlock(f, u0 + wingW + 0.002, v0 + vInset, u1 - wingW - 0.002, v1 - vInset, y, bridgeFl, {
    wall: shade(o.wall, 1.03),
    trim: o.trim,
    roof: o.roof,
    bayW: o.bayW,
    shop: o.shop,
    shopUnits: o.shopUnits,
    piers: o.piers,
    lit: o.lit,
    boarded: o.boarded,
    office: o.office,
    floorH: bridgeFh,
    blind: [1, 3],
    ...(o.parapet !== undefined ? { parapet: o.parapet } : {}),
    ...(o.clutter !== undefined ? { clutter: o.clutter } : {}),
    ...wingCtx,
  }, o.seed + 37);

  return { topY, bridgeTopY };
}

export interface GroundPlazaOpts {
  col?: RGB;
  curb?: RGB;
  h?: number;
  planters?: boolean;
  benches?: boolean;
  lamps?: boolean;
  lit?: boolean;
  fountain?: boolean;
}

/** Grounded stone plaza with curb border, inset paver deck, and optional planters, benches, lamps, or fountain. */
export function groundPlaza(
  f: Frame,
  u0: number,
  v0: number,
  u1: number,
  v1: number,
  y = 0,
  o: GroundPlazaOpts = {}
): number {
  const du = u1 - u0, dv = v1 - v0;
  if (du < 0.04 || dv < 0.04) return y;
  const h = Math.max(0.006, o.h ?? 0.008);
  const curb = o.curb ?? P.limestone[1];
  const col = o.col ?? P.limestone[2];
  pad(f, u0, v0, u1, v1, curb, y, h);
  const top = y + h;
  if (du > 0.08 && dv > 0.08) {
    f.rbox(f.b.s, u0 + 0.018, v0 + 0.018, u1 - 0.018, v1 - 0.018, top, 0.003, shade(col, 0.9), { top: col });
  }
  const deckY = du > 0.08 && dv > 0.08 ? top + 0.003 : top;
  const um = (u0 + u1) / 2, vm = (v0 + v1) / 2;
  if (o.fountain && du >= 0.28 && dv >= 0.28) {
    // Plaza fountains (office towers, ...) are not tracked by KineticInfra3D: keep their static water jet.
    fountain(f, um, vm, Math.min(0.12, Math.min(du, dv) * 0.28), deckY, o.lit ?? true, true);
  }
  if (o.planters && du >= 0.18 && dv >= 0.18) {
    for (const [pu, pv] of [[u0 + 0.045, v1 - 0.045], [u1 - 0.045, v1 - 0.045]]) {
      f.box(f.b.s, pu, deckY, pv, 0.044, 0.016, 0.044, curb);
      f.box(f.b.s, pu, deckY + 0.016, pv, 0.036, 0.014, 0.036, P.hedge);
    }
  }
  if (o.benches && du >= 0.16 && dv >= 0.12) {
    bench(f, um, v0 + Math.min(0.055, dv * 0.25), true, deckY);
  }
  if (o.lamps && du >= 0.12 && dv >= 0.12) {
    lampPost(f, u1 - 0.045, v1 - 0.045, deckY, 0.085, o.lit ?? true);
  }
  return deckY;
}

/* ------------------------------------------------------------------------------------------ */
/* AD5 everyday-building variety kit (docs/art-direction/ad5_building_variety.md)              */
/* ------------------------------------------------------------------------------------------ */
/** Painted timber shopfront fascias: bottle green, oxblood, navy, mustard, teal, cream, black, plum. */
export const SHOPFRONTS: RGB[] = ['#2f5d45', '#7a2a2a', '#273a5c', '#c99a2e', '#2f7d7d', '#e8dcc0', '#26282b', '#5a3d5e'].map(rgb);
/** Wider awning palette: the classic six plus cream canvas, wine and sage. */
export const AWNINGS_X: RGB[] = [...P.awnings, rgb('#e4d8bd'), rgb('#8c2f39'), rgb('#5f7f55')];
/** Painted terrace row (rainbow-row pastels + warm render). */
export const PASTEL_ROW: RGB[] = ['#e8b9a4', '#a9c7c0', '#f0d79a', '#c9b6d6', '#b7cfa0', '#efc8a0', '#9fbfd6', '#f2e2c4'].map(rgb);
/** Cream / white shopfront lettering-board accent. */
const SIGN_LIGHT = rgb('#ffe7b0');
const SIGN_STONE = rgb('#e6dcc6');

const ROADISH_SIDES = new Set<string>(['road', 'pedestrian_street', 'roundabout', 'bridge', 'toll_booth', 'highway_ramp', 'drawbridge']);

/** Local sides [0=+v,1=+u,2=-v,3=-u] that face a street (corner lots have two adjacent true sides). */
export function streetSides(lot: Pick<Lot, 'tiles' | 'tx' | 'ty' | 'w' | 'h' | 'f'>): boolean[] {
  return neighborLocalSides(lot.tiles, lot.tx, lot.ty, lot.w, lot.h, lot.f.rot, (t) => ROADISH_SIDES.has(t.structure));
}

/** Side street on a corner lot: +u (1) or -u (3) when it faces a street besides the front, else -1. */
export function cornerSide(lot: Pick<Lot, 'tiles' | 'tx' | 'ty' | 'w' | 'h' | 'f'>): number {
  const s = streetSides(lot);
  if (!s[0]) return -1;
  if (s[1]) return 1;
  if (s[3]) return 3;
  return -1;
}

/**
 * Awning made of alternating colour stripes (fabric look). Each stripe is a full awning segment, so the
 * valance repeats the stripe colour. Falls back to one plain awning when the span is short.
 */
export function stripedAwning(f: Frame, side: number, t0: number, t1: number, edge: number, y: number, depth: number, colA: RGB, colB: RGB, drop = 0.024): void {
  const n = Math.max(1, Math.round((t1 - t0) / 0.028));
  if (n < 3) {
    awning(f, side, t0, t1, edge, y, depth, colA, drop);
    return;
  }
  const w = (t1 - t0) / n;
  for (let i = 0; i < n; i++) {
    const c = i % 2 === 0 ? colA : colB, a = t0 + i * w, b = t0 + (i + 1) * w;
    awningCloth(f, side, a, b, edge, y, depth, c, drop);
    nearOnly(f, () => awningTrim(f, side, a, b, edge, y, depth, c, drop, (i === 0 ? 1 : 0) | (i === n - 1 ? 2 : 0)));
  }
}

export interface ShopUnitOpts {
  /** Number of units (default: one per ~0.3 tile). */
  units?: number;
  lit: number;
  boarded?: boolean;
  /** Draw awnings (default true). */
  awnings?: boolean;
  /** Local front side the shopfront is on: 0 (+v) or 1 / 3 (corner returns). */
  side?: number;
  /** Fascia offset from the wall (matches windowedBlock's 0.012 band). */
  fasciaOut?: number;
  /** Bottom of the fascia band (painted sign boards sit on it). Default y + gH - 0.012. */
  fasciaY?: number;
}

/**
 * Ground-floor shopfront split into independent units: each unit gets its own painted fascia board,
 * glazing tint, awning colour (plain or striped) and, at night, a lit lettering strip (e = 0.95 so it
 * survives the window schedule). Draws the glazing itself, so callers skip their own front shop row.
 * Spans tangent t0..t1 on local side `side` whose wall plane is at `edge` (v1 for side 0, u1 / u0 for 1 / 3).
 */
export function shopfrontUnits(f: Frame, t0: number, t1: number, edge: number, y: number, gH: number, seed: number, o: ShopUnitOpts): void {
  // `t0..t1` and unit ranges are in the "along" coordinate: u for side 0, v for sides 1 / 3.
  const side = o.side ?? 0;
  const span = t1 - t0;
  const n = Math.max(1, o.units ?? Math.round(span / 0.3));
  const uw = span / n;
  const s = f.b.s;
  const [nu, nv] = SIDE_N[side];
  const out = o.fasciaOut ?? 0.012;
  const fy = o.fasciaY ?? y + gH - 0.012;
  const shopLit = o.boarded || o.lit === 0 ? 0 : Math.min(0.95, o.lit + 0.2);
  const cu = side === 0 ? 0 : edge, cv = side === 0 ? edge : 0;
  // along range -> face() tangent range (tangent = (nv, -nu): +u on side 0, -v on side 1, +v on side 3)
  const tan = (a: number, b: number): [number, number] => (side === 1 ? [-b, -a] : [a, b]);
  const rect = (a: number, b: number, d: number): [number, number, number, number] =>
    side === 0 ? [a, edge - d, b, edge] : side === 1 ? [edge - d, a, edge, b] : [edge, a, edge + d, b];
  for (let k = 0; k < n; k++) {
    const a = t0 + k * uw, b = a + uw;
    const h1 = hash01(seed + k * 31, side * 7 + 3, 1501);
    const fascia = o.boarded ? shade(P.wood, 0.8) : pick(SHOPFRONTS, h1);
    const [ru0, rv0, ru1, rv1] = rect(a + 0.012, b - 0.012, 0.2);
    windowRows(f, ru0, rv0, ru1, rv1, side, [y + 0.044], seed + k * 13, {
      bays: Math.max(1, Math.round((uw - 0.024) / 0.11)),
      wFrac: 0.86,
      winH: gH * 0.5,
      col: o.boarded ? shade(P.wood, 0.82) : mix(rgb('#566a80'), fascia, 0.16),
      lit: shopLit,
      warm: true,
      noFloors: true,
    });
    if (!o.boarded) {
      nearOnly(f, () => ungraded(f, () => {
        // a shop door to one side of the window, its frame and step, and a transom bar over the glazing
        const gy = y + 0.044, top = gy + gH * 0.5;
        const dw = Math.min(0.022, (uw - 0.03) * 0.16);
        const dc = h1 < 0.5 ? a + 0.02 + dw : b - 0.02 - dw;
        const along = (from: number, to: number, ya: number, yb: number, col: RGB, d: number, bat = s): void => {
          const [ta, tb] = tan(from, to);
          f.face(bat, cu, cv, nu, nv, ta, tb, ya, yb, col, 0, d);
        };
        if (dw > 0.009) {
          along(dc - dw, dc + dw, y + 0.012, top - 0.006, shade(fascia, 0.72), 0.0078);
          along(dc - dw * 0.62, dc + dw * 0.62, gy + 0.004, top - 0.016, shade(WIN_DAY, 1.15), 0.0092);
          along(dc - dw - 0.0045, dc - dw, y + 0.012, top - 0.006, SIGN_STONE, 0.0078);
          along(dc + dw, dc + dw + 0.0045, y + 0.012, top - 0.006, SIGN_STONE, 0.0078);
          along(dc - dw - 0.0045, dc + dw + 0.0045, top - 0.006, top - 0.001, SIGN_STONE, 0.0078);
          const [ta, tb] = tan(dc - dw - 0.008, dc + dw + 0.008);
          lip(f, s, cu, cv, nu, nv, ta, tb, y + 0.012, y + 0.012, 0.024, SIGN_STONE);
          f.face(s, cu, cv, nu, nv, ta, tb, y, y + 0.012, shade(SIGN_STONE, 0.8), 0, 0.024);
        }
        along(a + 0.014, b - 0.014, gy + gH * 0.36, gy + gH * 0.36 + 0.0042, shade(fascia, 0.85), 0.0052);
      }));
    }
    // painted sign board on the fascia band (2 mm proud of it)
    const [fa, fb] = tan(a + 0.008, b - 0.008);
    f.face(s, cu, cv, nu, nv, fa, fb, fy + 0.003, fy + 0.019, fascia, 0, out + 0.002);
    if (!o.boarded && shopLit > 0 && h1 < 0.75) {
      // lit lettering strip: e = 0.95 keeps it on through the night window schedule
      const lw = Math.min(0.06, uw * 0.28);
      const [la, lb] = tan((a + b) / 2 - lw, (a + b) / 2 + lw);
      f.face(f.b.e, cu, cv, nu, nv, la, lb, fy + 0.007, fy + 0.015, SIGN_LIGHT, 0.95, out + 0.004);
    }
    if (o.awnings !== false && !o.boarded) {
      const ac = pick(AWNINGS_X, hash01(seed + k * 17, side + 5, 1502));
      const ay = y + 0.044 + gH * 0.5 + 0.012;
      if (hash01(seed + k * 19, side + 9, 1503) < 0.4) stripedAwning(f, side, a + 0.014, b - 0.014, edge, ay, 0.05, ac, rgb('#efe8d8'), 0.022);
      else awning(f, side, a + 0.014, b - 0.014, edge, ay, 0.05, ac, 0.022);
    }
    if (k > 0) {
      // pilaster between units (near-only)
      detail(f, () => {
        const [pu0, pv0, pu1, pv1] = side === 0 ? [a - 0.006, edge, a + 0.006, edge + 0.003] : side === 1 ? [edge, a - 0.006, edge + 0.003, a + 0.006] : [edge - 0.003, a - 0.006, edge, a + 0.006];
        f.rbox(s, pu0, pv0, pu1, pv1, y, fy - y, shade(fascia, 0.9));
      });
    }
  }
}

/**
 * Canted bay-window stack projecting `depth` from the wall on local `side` (default 0: +v at v = edge;
 * 1: +u at u = edge; 2: -v at v = edge; 3: -u at u = edge), centred at tangent coordinate `uc`, `w` wide
 * at the wall, from y0 for `floors` floors of height fh. Returns the top y.
 */
export function bayStack(
  f: Frame,
  uc: number,
  edge: number,
  y0: number,
  floors: number,
  fh: number,
  w: number,
  depth: number,
  wall: RGB,
  trim: RGB,
  cap: RGB,
  lit: number,
  seed: number,
  side: 0 | 1 | 2 | 3 = 0
): number {
  const s = f.b.s;
  const y1 = y0 + floors * fh;
  const [nu, nv] = SIDE_N[side];
  const tu = nv, tv = -nu;
  const cu = side === 0 || side === 2 ? uc : edge;
  const cv = side === 0 || side === 2 ? edge : uc;
  const P2 = (t: number, n: number): [number, number] => [cu + tu * t + nu * n, cv + tv * t + nv * n];
  const A = P2(-w / 2, 0), B = P2(-w * 0.3, depth);
  const C = P2(w * 0.3, depth), D = P2(w / 2, 0);
  const wq = (p: [number, number], q: [number, number], ya: number, yb: number, col: RGB, bat = s, e = 0): void =>
    f.quad(bat, [p[0], ya, p[1]], [q[0], ya, q[1]], [q[0], yb, q[1]], [p[0], yb, p[1]], col, e);
  // walls (travel A->B->C->D keeps the outward normal on the left = away from the building)
  wq(A, B, y0, y1, shade(wall, 0.94));
  wq(B, C, y0, y1, wall);
  wq(C, D, y0, y1, shade(wall, 0.9));
  // lead / slate cap
  const capY = y1 + 0.012;
  const cA = P2(-w / 2 - 0.004, 0), cB = P2(-w * 0.3 - 0.003, depth + 0.006);
  const cC = P2(w * 0.3 + 0.003, depth + 0.006), cD = P2(w / 2 + 0.004, 0);
  f.quad(s, [cA[0], capY, cA[1]], [cB[0], capY, cB[1]], [cC[0], capY, cC[1]], [cD[0], capY, cD[1]], cap);
  wq(cA, cB, y1, capY, shade(cap, 0.85));
  wq(cB, cC, y1, capY, shade(cap, 0.9));
  wq(cC, cD, y1, capY, shade(cap, 0.8));
  // windows on all three faces, per floor
  const lerp = (p: [number, number], q: [number, number], t: number, o: number): [number, number] => {
    const du = q[0] - p[0], dv = q[1] - p[1];
    const L = Math.hypot(du, dv) || 1;
    return [p[0] + du * t + (dv / L) * o, p[1] + dv * t - (du / L) * o];
  };
  for (let k = 0; k < floors; k++) {
    const ya = y0 + k * fh + fh * 0.22, yb = ya + fh * 0.56;
    for (const [p, q, ff] of [[A, B, 0], [B, C, 1], [C, D, 2]] as [[number, number], [number, number], number][]) {
      const isLit = lit > 0 && hash01(seed + k * 7 + ff, 33, 1511) < lit * 0.6;
      const e = isLit ? 0.5 + hash01(seed + k, ff, 1512) * 0.3 : 0;
      // outward offset: the left normal of travel p->q is (-dv, du); lerp() offsets along (dv, -du) so pass -o
      const pa = lerp(p, q, 0.16, -0.003), pb = lerp(p, q, 0.84, -0.003);
      wq(pa, pb, ya, yb, isLit ? mix(WIN_DAY, rgb('#ffcf7a'), 0.1) : WIN_DAY, isLit ? f.b.e : s, e);
      if (floors <= 5 && y0 + k * fh < DRESS_TOP) {
        nearOnly(f, () => ungraded(f, () => {
          // a projecting sill and a hood on each light, sloped so their tops catch the sun
          const slope = (yIn: number, yOut: number): void => {
            const i0 = lerp(p, q, 0.08, -0.001), i1 = lerp(p, q, 0.92, -0.001);
            const o0 = lerp(p, q, 0.08, -0.0085), o1 = lerp(p, q, 0.92, -0.0085);
            f.quad(s, [o0[0], yOut, o0[1]], [o1[0], yOut, o1[1]], [i1[0], yIn, i1[1]], [i0[0], yIn, i0[1]], FRAME_CREAM);
          };
          slope(ya - 0.0005, ya - 0.006);
          slope(yb + 0.0085, yb + 0.0035);
        }));
      }
    }
    if (k > 0) {
      // floor string course on the bay (near-only)
      detail(f, () => {
        const yy = y0 + k * fh - 0.003;
        wq(lerp(A, B, 0, -0.002), lerp(A, B, 1, -0.002), yy, yy + 0.006, trim);
        wq(lerp(B, C, 0, -0.002), lerp(B, C, 1, -0.002), yy, yy + 0.006, trim);
        wq(lerp(C, D, 0, -0.002), lerp(C, D, 1, -0.002), yy, yy + 0.006, trim);
      });
    }
  }
  return capY;
}

/** Brackets carrying a low balcony and, on some, a pot of flowers in the corner. */
function balconyExtras(f: Frame, u0: number, u1: number, edge: number, y: number, depth: number, slab: RGB, side: 0 | 1 | 2 | 3): void {
  if (y > DRESS_TOP || u1 - u0 < 0.06) return;
  const s = f.b.s;
  const [nu, nv] = SIDE_N[side];
  const at = (t: number, yy: number, o: number): V3 => (side === 1 || side === 3 ? [edge + nu * o, yy, t] : [t, yy, edge + nv * o]);
  for (const t of [u0 + 0.0137, u1 - 0.0137]) {
    const a = at(t, y, 0.0005), b = at(t, y, depth * 0.85), c = at(t, y - 0.022, 0.0005);
    f.tri(s, a, b, c, shade(slab, 0.85));
    f.tri(s, a, c, b, shade(slab, 0.85));
  }
  const h = hash01(Math.round((u0 + u1) * 97 + f.cx * 4), Math.round(y * 131 + side), 1621);
  if (h < 0.4 && depth > 0.022) {
    const t = h < 0.2 ? u0 + 0.016 : u1 - 0.016;
    const [pu, , pv] = at(t, y, depth - 0.012);
    ungraded(f, () => {
      f.cyl(s, pu, y + 0.0075, pv, 0.006, 0.011, FLOWER_BOX, 5);
      f.cyl(s, pu, y + 0.0185, pv, 0.009, 0.01, h < 0.1 || h > 0.3 ? FLOWER_LEAF : pick(BLOOM_COLS, (h - 0.1) * 5), 5, 0.002);
    });
  }
}

/**
 * Row of balconies on local `side` (default 0: +v at v = edge; 1: +u; 2: -v; 3: -u) between t0..t1
 * (u0..u1 for sides 0/2, v0..v1 for sides 1/3) at floor bottom y: slab + front rail.
 * `iron`: dark wrought-iron rail (near-only). Otherwise a coloured glass/solid panel (core, it carries
 * the facade colour on modern blocks).
 */
export function balconyRow(
  f: Frame,
  u0: number,
  u1: number,
  edge: number,
  y: number,
  depth: number,
  slab: RGB,
  rail: RGB,
  iron: boolean,
  side: 0 | 1 | 2 | 3 = 0
): void {
  const s = f.b.s;
  const rbox = (bat: GeoBatch, tA: number, tB: number, nA: number, nB: number, yy: number, hh: number, col: RGB, opts?: { top?: RGB }): void => {
    if (side === 0) f.rbox(bat, tA, edge + nA, tB, edge + nB, yy, hh, col, opts);
    else if (side === 1) f.rbox(bat, edge + nA, tA, edge + nB, tB, yy, hh, col, opts);
    else if (side === 2) f.rbox(bat, tA, edge - nB, tB, edge - nA, yy, hh, col, opts);
    else f.rbox(bat, edge - nB, tA, edge - nA, tB, yy, hh, col, opts);
  };
  if (iron) {
    nearOnly(f, () => {
      rbox(s, u0, u1, -0.0015, depth, y, 0.005, slab);
      // top rail, end returns and balusters: the gaps between the bars read as wrought iron
      rbox(f.b.m, u0, u1, depth - 0.003, depth, y + 0.021, 0.004, rail);
      rbox(f.b.m, u0, u0 + 0.003, 0, depth - 0.003, y + 0.005, 0.02, rail);
      rbox(f.b.m, u1 - 0.003, u1, 0, depth - 0.003, y + 0.005, 0.02, rail);
      const [nu, nv] = SIDE_N[side];
      const cu = side === 0 || side === 2 ? 0 : edge, cv = side === 0 || side === 2 ? edge : 0;
      const bars = Math.min(14, Math.round((u1 - u0) / 0.022));
      for (let i = 1; i < bars; i++) {
        const c = u0 + ((u1 - u0) * i) / bars;
        const t = side === 1 || side === 2 ? -c : c;
        f.face(f.b.m, cu, cv, nu, nv, t - 0.0016, t + 0.0016, y + 0.005, y + 0.021, rail, 0, depth - 0.0015);
      }
      balconyExtras(f, u0, u1, edge, y, depth, slab, side);
    });
    return;
  }
  nearOnly(f, () => balconyExtras(f, u0, u1, edge, y, depth, slab, side));
  rbox(s, u0, u1, -0.0015, depth, y, 0.007, slab);
  rbox(s, u0, u1, depth - 0.004, depth, y + 0.007, 0.024, rail, { top: shade(rail, 1.1) });
  detail(f, () => {
    rbox(f.b.m, u0, u0 + 0.003, 0, depth - 0.004, y + 0.007, 0.024, P.steelDark);
    rbox(f.b.m, u1 - 0.003, u1, 0, depth - 0.004, y + 0.007, 0.024, P.steelDark);
  });
}

/**
 * Octagonal corner turret from y0 (height h, radius r) with window ring per floor and a conical
 * (`cone`) or domed cap plus a finial (near-only). Returns the cap top y.
 */
export function cornerTurret(f: Frame, u: number, v: number, y0: number, h: number, r: number, wall: RGB, trim: RGB, roofCol: RGB, lit: number, seed: number, cone = true): number {
  const s = f.b.s;
  f.cyl(s, u, y0, v, r, h, wall, 8, r, shade(wall, 0.9));
  const floors = Math.max(1, Math.floor(h / FLOOR_H));
  const ap = Math.cos(Math.PI / 8);
  for (let k = 0; k < floors; k++) {
    const ya = y0 + k * FLOOR_H + FLOOR_H * 0.28, yb = ya + FLOOR_H * 0.5;
    if (yb > y0 + h - 0.01) break;
    for (let i = 0; i < 8; i++) {
      const a0 = (i / 8) * Math.PI * 2, a1 = ((i + 1) / 8) * Math.PI * 2;
      const P0: [number, number] = [u + Math.cos(a0) * r, v + Math.sin(a0) * r];
      const P1: [number, number] = [u + Math.cos(a1) * r, v + Math.sin(a1) * r];
      const am = (a0 + a1) / 2;
      const off: [number, number] = [Math.cos(am) * 0.003, Math.sin(am) * 0.003];
      const pa: [number, number] = [P1[0] + (P0[0] - P1[0]) * 0.25 + off[0], P1[1] + (P0[1] - P1[1]) * 0.25 + off[1]];
      const pb: [number, number] = [P1[0] + (P0[0] - P1[0]) * 0.75 + off[0], P1[1] + (P0[1] - P1[1]) * 0.75 + off[1]];
      const isLit = lit > 0 && hash01(seed + k * 9 + i, 21, 1521) < lit * 0.55;
      f.quad(isLit ? f.b.e : s, [pa[0], ya, pa[1]], [pb[0], ya, pb[1]], [pb[0], yb, pb[1]], [pa[0], yb, pa[1]], isLit ? mix(WIN_DAY, rgb('#ffcf7a'), 0.1) : WIN_DAY, isLit ? 0.6 : 0);
    }
  }
  void ap;
  // cornice ring + cap
  const ry = y0 + h;
  f.cyl(s, u, ry, v, r * 1.12, 0.016, trim, 8, r * 1.12, shade(trim, 1.04));
  let top: number;
  if (cone) {
    const ch = r * 2.2;
    f.cyl(s, u, ry + 0.016, v, r * 1.12, ch, roofCol, 8, 0);
    top = ry + 0.016 + ch;
  } else {
    f.dome(s, u, ry + 0.016, v, r * 1.02, roofCol, 8, 3, 1.15);
    top = ry + 0.016 + r * 1.17;
  }
  detail(f, () => f.cyl(f.b.m, u, top - 0.004, v, 0.004, 0.05, P.gold, 4, 0.001));
  return top;
}

/**
 * Ground-floor arcade (portico / portici) in front of the wall at v = edge: piers on the outer line,
 * a lintel beam and a slab roof walkway above. `n` openings across u0..u1, `depth` deep, `h` tall.
 */
export function arcadeFront(f: Frame, u0: number, u1: number, edge: number, y: number, h: number, depth: number, n: number, col: RGB, slabTop: RGB): number {
  const s = f.b.s;
  const pw = Math.min(0.028, ((u1 - u0) / n) * 0.22);
  for (let i = 0; i <= n; i++) {
    const pu = u0 + pw / 2 + (i / n) * (u1 - u0 - pw);
    f.box(s, pu, y, edge + depth - pw / 2, pw, h, pw, col);
  }
  // lintel + slab (soffit omitted: noBottom)
  f.rbox(s, u0, edge, u1, edge + depth, y + h, 0.026, shade(col, 0.96), { top: slabTop });
  // segmental arches springing from small capitals, with a keystone over each opening
  nearOnly(f, () => {
    for (let i = 0; i <= n; i++) {
      const pu = u0 + pw / 2 + (i / n) * (u1 - u0 - pw);
      f.box(s, pu, y + h - 0.036, edge + depth - pw / 2, pw + 0.0064, 0.008, pw + 0.0064, shade(col, 1.08));
    }
    const z = edge + depth + 0.0012, arch = shade(col, 0.92);
    for (let i = 0; i < n; i++) {
      const a = u0 + pw + (i / n) * (u1 - u0 - pw), b = u0 + ((i + 1) / n) * (u1 - u0 - pw);
      const um = (a + b) / 2, hw = (b - a) / 2, spring = y + h - 0.028, rise = Math.min(0.026, hw * 0.7);
      // underside of the arch from a to b; the spandrel fills from it up to the lintel
      const pt = (j: number): [number, number] => [um - Math.cos((j / 6) * Math.PI) * hw, spring + Math.sin((j / 6) * Math.PI) * rise];
      for (let j = 0; j < 6; j++) {
        const [xa, ya] = pt(j), [xb, yb] = pt(j + 1);
        f.quad(s, [xa, ya, z], [xb, yb, z], [xb, y + h, z], [xa, y + h, z], arch);
      }
      f.face(s, um, edge + depth, 0, 1, -0.006, 0.006, spring + rise - 0.003, y + h, shade(col, 1.12), 0, 0.0027);
    }
  });
  return y + h + 0.026;
}

const PARASOLS: RGB[] = ['#e05a47', '#f2c14e', '#2f7d7d', '#efe8d8', '#3a7bd5'].map(rgb);

/** Timber roof deck with planters, parasols and warm terrace lantern lighting when powered. */
export function roofDeck(
  f: Frame,
  u0: number,
  v0: number,
  u1: number,
  v1: number,
  y: number,
  seed: number,
  o: { lit?: number; boarded?: boolean } = {}
): void {
  const s = f.b.s;
  if (u1 - u0 < 0.12 || v1 - v0 < 0.1) return;
  f.rbox(s, u0, v0, u1, v1, y, 0.006, shade(P.woodLight, 0.85), { top: P.woodLight });
  const yt = y + 0.006;
  // planter strip along the back edge (core: keeps the green accent when zoomed out)
  f.rbox(s, u0 + 0.01, v0 + 0.01, u1 - 0.01, v0 + 0.035, yt, 0.014, shade(P.wood, 0.9), { top: P.hedge });
  const isLit = !o.boarded && (o.lit ?? 0) > 0;
  detail(f, () => {
    const n = Math.max(1, Math.round((u1 - u0) / 0.16));
    for (let i = 0; i < n; i++) {
      const pu = u0 + ((i + 0.5) / n) * (u1 - u0);
      const pv = (v0 + v1) / 2 + 0.02;
      const col = pick(PARASOLS, hash01(seed + i, 5, 1531));
      f.cyl(f.b.m, pu, yt, pv, 0.003, 0.05, P.steelDark, 4);
      f.cyl(s, pu, yt + 0.045, pv, 0.036, 0.016, col, 6, 0.002);
      f.box(s, pu, yt, pv, 0.03, 0.014, 0.03, P.wood);
    }
    const shrubSpan = u1 - u0 - 0.04;
    const nShrubs = Math.min(3, Math.max(1, Math.floor((shrubSpan + 0.004) / 0.036)));
    const slotW = shrubSpan / nShrubs;
    const placedShrubs: number[] = [];
    for (let i = 0; i < nShrubs; i++) {
      const pu = u0 + 0.02 + i * slotW + Math.min(slotW * 0.5, 0.016) + hash01(seed, i, 1532) * Math.max(0, slotW - 0.036);
      if (placedShrubs.some((qu) => Math.abs(pu - qu) < 0.036)) continue;
      placedShrubs.push(pu);
      f.dome(s, pu, yt + 0.014, v0 + 0.022, 0.016, pick([P.hedge, rgb('#4f8f3a'), rgb('#5c9a42')], hash01(seed, i, 1533)), 5, 2, 1.1);
    }
    if (isLit) {
      f.box(f.b.m, u0 + 0.02, yt, v1 - 0.02, 0.007, 0.028, 0.007, P.steelDark);
      f.box(f.b.e, u0 + 0.02, yt + 0.028, v1 - 0.02, 0.012, 0.01, 0.012, rgb('#ffd890'), { e: 0.95 });
    }
  });
}

/* ------------------------------------------------------------------------------------------ */
/* AD5 round 4 kit: gambrel roof, Dutch stepped gable, swimming pool                           */
/* ------------------------------------------------------------------------------------------ */

/**
 * Gambrel ("barn" / Dutch-colonial) roof over u0..u1 x v0..v1 springing at y, ridge along u at y + h.
 * Each side has a steep lower slope (to the knee at 20% of the half-depth in, 62% of the height) and a
 * shallow upper slope. Gable ends are wall-coloured pentagons in the wall planes u0 / u1; the slopes run
 * `ov` past them. Returns the ridge y.
 */
export function gambrelRoof(f: Frame, u0: number, v0: number, u1: number, v1: number, y: number, h: number, col: RGB, gableWall: RGB, ov = 0.014): number {
  const s = f.b.s;
  const vm = (v0 + v1) / 2, hd = (v1 - v0) / 2;
  const vk0 = v0 + hd * 0.2, vk1 = v1 - hd * 0.2, yk = y + h * 0.62, yr = y + h;
  const a0 = u0 - ov, a1 = u1 + ov;
  // eave drip: carry the steep slope a little past the wall line
  const e = 0.012, drop = (e * (yk - y)) / (hd * 0.2);
  const lo = shade(col, 0.9), hi = shade(col, 1.04);
  // front (+v) lower + upper, back (-v) lower + upper (winding as prismU: outward normal up / away)
  f.quad(s, [a0, y - drop, v1 + e], [a1, y - drop, v1 + e], [a1, yk, vk1], [a0, yk, vk1], col);
  f.quad(s, [a0, yk, vk1], [a1, yk, vk1], [a1, yr, vm], [a0, yr, vm], hi);
  f.quad(s, [a1, y - drop, v0 - e], [a0, y - drop, v0 - e], [a0, yk, vk0], [a1, yk, vk0], lo);
  f.quad(s, [a1, yk, vk0], [a0, yk, vk0], [a0, yr, vm], [a1, yr, vm], shade(hi, 0.92));
  // gable pentagons (fan from the lower eave corner)
  f.tri(s, [u1, y, v1], [u1, y, v0], [u1, yk, vk0], gableWall);
  f.tri(s, [u1, y, v1], [u1, yk, vk0], [u1, yr, vm], gableWall);
  f.tri(s, [u1, y, v1], [u1, yr, vm], [u1, yk, vk1], gableWall);
  f.tri(s, [u0, y, v0], [u0, y, v1], [u0, yk, vk1], gableWall);
  f.tri(s, [u0, y, v0], [u0, yk, vk1], [u0, yr, vm], gableWall);
  f.tri(s, [u0, y, v0], [u0, yr, vm], [u0, yk, vk0], gableWall);
  if (u1 - u0 >= 0.1 && v1 - v0 >= 0.1 && h >= 0.04) {
    trim(f, () => {
      const base = cityWall(f, col);
      const pale = litEdge(base, 0.36);
      // drip edge at the eaves, a flashing line over each knuckle, and one tile course on the steep slopes
      for (const [a, b, c, d] of [
        [[a0, y - drop, v1 + e], [a1, y - drop, v1 + e], [a1, yk, vk1], [a0, yk, vk1]],
        [[a1, y - drop, v0 - e], [a0, y - drop, v0 - e], [a0, yk, vk0], [a1, yk, vk0]],
      ] as [V3, V3, V3, V3][]) {
        slopeStrip(f, a, b, c, d, 0, 0.09, pale);
        slopeStrip(f, a, b, c, d, 0.52, 0.59, shade(base, 0.82));
      }
      for (const [a, b, c, d] of [
        [[a0, yk, vk1], [a1, yk, vk1], [a1, yr, vm], [a0, yr, vm]],
        [[a1, yk, vk0], [a0, yk, vk0], [a0, yr, vm], [a1, yr, vm]],
      ] as [V3, V3, V3, V3][]) slopeStrip(f, a, b, c, d, 0, 0.11, pale);
      rawBox(f, a0, vm - 0.008, a1, vm + 0.008, yr - 0.0025, 0.012, shade(base, 0.74));
      // barge boards following the gambrel profile at both ends
      const board = litEdge(base, 0.64);
      const prof: [number, number][] = [[v1 + e, y - drop], [vk1, yk], [vm, yr], [vk0, yk], [v0 - e, y - drop]];
      const d = 0.013;
      for (let k = 0; k < 4; k++) {
        const [va, ya] = prof[k], [vb, yb] = prof[k + 1];
        rawQuad(f, s, [a1 + 0.0024, ya - d, va], [a1 + 0.0024, yb - d, vb], [a1 + 0.0024, yb, vb], [a1 + 0.0024, ya, va], board);
        rawQuad(f, s, [a0 - 0.0024, yb - d, vb], [a0 - 0.0024, ya - d, va], [a0 - 0.0024, ya, va], [a0 - 0.0024, yb, vb], board);
      }
      if (h >= 0.1 && v1 - v0 >= 0.18) {
        // hay-loft louvre in each gable end
        const w = Math.min(0.05, (v1 - v0) * 0.16), vh = Math.min(0.045, h * 0.3);
        const frame = litEdge(cityWall(f, gableWall), 0.64);
        atticVent(f, u1, vm, 1, 0, y + h * 0.3, w, vh, frame);
        atticVent(f, u0, vm, -1, 0, y + h * 0.3, w, vh, frame);
      }
    });
  }
  return yr;
}

/**
 * Dutch stepped ("crow-step") gable on the street face of a front-gabled roof: `steps` brick tiers in
 * the wall colour, each a little narrower than the roof triangle at its foot so the triangle stays
 * hidden behind it, each rising clear of the roof slope, with stone copings and a finial block on top.
 * The tiers stand 0.004 proud of the
 * wall plane v = edge (no coplanar faces with the roof's own gable triangle). Returns the top y.
 */
export function steppedGable(f: Frame, u0: number, u1: number, edge: number, y: number, h: number, wall: RGB, coping: RGB, steps = 4): number {
  const s = f.b.s;
  const um = (u0 + u1) / 2, hw = (u1 - u0) / 2;
  const sh = h / steps;
  // every tier clears the roof slope at its outer edge by sh + lift (crow-steps read above the tiles)
  const lift = Math.min(0.022, sh * 0.6);
  for (let k = 0; k < steps; k++) {
    const w = hw * (1 - k / steps) + 0.004;
    const ya = y + k * sh + (k > 0 ? lift : 0);
    f.rbox(s, um - w, edge - 0.022, um + w, edge + 0.004, ya, sh + (k === 0 ? lift : 0), wall, { top: coping });
  }
  // finial block + hoist beam (near-only)
  const top = y + h + lift;
  f.rbox(s, um - 0.014, edge - 0.018, um + 0.014, edge + 0.002, top, 0.03, wall, { top: coping });
  detail(f, () => f.box(s, um, y + h * 0.62, edge + 0.02, 0.01, 0.01, 0.04, P.timber));
  trim(f, () => {
    // a pale capstone on every exposed shoulder and on the finial block
    const cap = litEdge(cityWall(f, coping), 0.42);
    for (let k = 0; k < steps; k++) {
      const w = hw * (1 - k / steps) + 0.004;
      const inner = k < steps - 1 ? hw * (1 - (k + 1) / steps) + 0.004 : 0.014;
      if (w - inner < 0.004) continue;
      const ya = y + (k + 1) * sh + lift - 0.0022;
      rawBox(f, um - w - 0.0036, edge - 0.0255, um - inner + 0.003, edge + 0.0076, ya, 0.0085, cap);
      rawBox(f, um + inner - 0.003, edge - 0.0255, um + w + 0.0036, edge + 0.0076, ya, 0.0085, cap);
    }
    rawBox(f, um - 0.0175, edge - 0.0215, um + 0.0175, edge + 0.0055, top + 0.028, 0.0085, cap);
  });
  return top + 0.03;
}

/**
 * Garden swimming pool sunk in a paved surround: coping kerb, water surface, a lit underwater glow at
 * night (e = 0.9 so the window schedule leaves it on; none when unlit) and two loungers (near-only).
 */
export function gardenPool(f: Frame, u0: number, v0: number, u1: number, v1: number, lit: number, seed: number): void {
  const s = f.b.s;
  f.rbox(s, u0 - 0.03, v0 - 0.03, u1 + 0.03, v1 + 0.03, 0, 0.01, P.limestone[2]);
  f.rbox(s, u0, v0, u1, v1, 0.01, 0.004, P.white);
  if (lit > 0) f.flat(f.b.e, u0 + 0.008, v0 + 0.008, u1 - 0.008, v1 - 0.008, 0.016, rgb('#6fd0e6'), 0.9);
  else f.flat(s, u0 + 0.008, v0 + 0.008, u1 - 0.008, v1 - 0.008, 0.016, rgb('#4fb4d4'));
  detail(f, () => {
    for (let i = 0; i < 2; i++) {
      const lu = u0 + 0.02 + i * 0.05;
      f.box(s, lu, 0.01, v1 + 0.016, 0.03, 0.006, 0.05, pick([P.white, rgb('#2f7d7d'), rgb('#e05a47')], hash01(seed, i, 1541)));
    }
  });
}

/** Near-only grounded frontage prop (planter, cafe table, bench, bike rack, or mailbox/kiosk) in clear apron bands. */
export function emitFrontageProp(
  f: Frame,
  u: number,
  v: number,
  y: number,
  kind: 'planter' | 'cafe' | 'bench' | 'rack' | 'kiosk',
  accent: RGB = P.wood
): void {
  detail(f, () => {
    const s = f.b.s;
    if (kind === 'planter') {
      f.box(s, u, y, v, 0.042, 0.013, 0.018, accent);
      f.box(s, u, y + 0.013, v, 0.034, 0.009, 0.013, P.hedge);
    } else if (kind === 'cafe') {
      f.box(s, u, y, v, 0.024, 0.017, 0.022, P.woodLight);
      f.box(s, u - 0.018, y, v, 0.01, 0.01, 0.01, P.wood);
      f.box(s, u + 0.018, y, v, 0.01, 0.01, 0.01, P.wood);
    } else if (kind === 'bench') {
      f.box(s, u, y, v, 0.05, 0.012, 0.016, accent);
    } else if (kind === 'rack') {
      f.box(f.b.m, u, y, v, 0.048, 0.003, 0.016, P.steelDark);
      for (const du of [-0.016, 0, 0.016]) {
        f.box(f.b.m, u + du, y + 0.003, v, 0.004, 0.014, 0.014, P.steelDark);
      }
    } else {
      f.box(s, u, y, v, 0.024, 0.032, 0.018, rgb('#2a4a8c'), { top: shade(rgb('#2a4a8c'), 1.15) });
    }
  });
}

export function barrelRibU(
  f: Frame,
  bat: GeoBatch,
  u0: number,
  u1: number,
  v0: number,
  v1: number,
  y: number,
  rise: number,
  col: RGB,
  seg = 10,
  outOff = 0.007,
  inOff = -0.002
): void {
  const vm = (v0 + v1) / 2, rv = (v1 - v0) / 2;
  const pt = (i: number): [number, number] => {
    const a = (i / seg) * Math.PI;
    return [vm + Math.cos(a) * rv, y + Math.sin(a) * rise];
  };
  const sideCol = shade(col, 0.88);
  const miter = outOff * Math.tan(Math.PI / (2 * seg));
  for (let i = 0; i < seg; i++) {
    const [va, ya] = pt(i), [vb, yb] = pt(i + 1);
    const dv = vb - va, dy = yb - ya;
    const len = Math.hypot(dv, dy) || 1;
    const nv = dy / len, ny = -dv / len;
    const tv = dv / len, ty = dy / len;
    const extA = i === 0 ? 0 : miter, extB = i === seg - 1 ? 0 : miter;
    const vaE = va - tv * extA, yaE = ya - ty * extA;
    const vbE = vb + tv * extB, ybE = yb + ty * extB;
    const vao = vaE + nv * outOff, yao = yaE + ny * outOff;
    const vbo = vbE + nv * outOff, ybo = ybE + ny * outOff;
    const vai = vaE + nv * inOff, yai = yaE + ny * inOff;
    const vbi = vbE + nv * inOff, ybi = ybE + ny * inOff;
    f.quad(bat, [u0, yao, vao], [u1, yao, vao], [u1, ybo, vbo], [u0, ybo, vbo], col);
    f.quad(bat, [u1, yai, vai], [u1, ybi, vbi], [u1, ybo, vbo], [u1, yao, vao], sideCol);
    f.quad(bat, [u0, yao, vao], [u0, ybo, vbo], [u0, ybi, vbi], [u0, yai, vai], sideCol);
    if (i === 0) f.quad(bat, [u0, yai, vai], [u1, yai, vai], [u1, yao, vao], [u0, yao, vao], sideCol);
    if (i === seg - 1) f.quad(bat, [u1, ybi, vbi], [u0, ybi, vbi], [u0, ybo, vbo], [u1, ybo, vbo], sideCol);
  }
}

export function barrelRibV(
  f: Frame,
  bat: GeoBatch,
  u0: number,
  u1: number,
  v0: number,
  v1: number,
  y: number,
  rise: number,
  col: RGB,
  seg = 10,
  outOff = 0.007,
  inOff = -0.002
): void {
  const um = (u0 + u1) / 2, ru = (u1 - u0) / 2;
  const pt = (i: number): [number, number] => {
    const a = (i / seg) * Math.PI;
    return [um + Math.cos(a) * ru, y + Math.sin(a) * rise];
  };
  const sideCol = shade(col, 0.88);
  const miter = outOff * Math.tan(Math.PI / (2 * seg));
  for (let i = 0; i < seg; i++) {
    const [ua, ya] = pt(i), [ub, yb] = pt(i + 1);
    const du = ub - ua, dy = yb - ya;
    const len = Math.hypot(du, dy) || 1;
    const nu = dy / len, ny = -du / len;
    const tu = du / len, ty = dy / len;
    const extA = i === 0 ? 0 : miter, extB = i === seg - 1 ? 0 : miter;
    const uaE = ua - tu * extA, yaE = ya - ty * extA;
    const ubE = ub + tu * extB, ybE = yb + ty * extB;
    const uao = uaE + nu * outOff, yao = yaE + ny * outOff;
    const ubo = ubE + nu * outOff, ybo = ybE + ny * outOff;
    const uai = uaE + nu * inOff, yai = yaE + ny * inOff;
    const ubi = ubE + nu * inOff, ybi = ybE + ny * inOff;
    f.quad(bat, [uao, yao, v1], [uao, yao, v0], [ubo, ybo, v0], [ubo, ybo, v1], col);
    f.quad(bat, [uai, yai, v1], [uao, yao, v1], [ubo, ybo, v1], [ubi, ybi, v1], sideCol);
    f.quad(bat, [uao, yao, v0], [uai, yai, v0], [ubi, ybi, v0], [ubo, ybo, v0], sideCol);
    if (i === 0) f.quad(bat, [uai, yai, v1], [uai, yai, v0], [uao, yao, v0], [uao, yao, v1], sideCol);
    if (i === seg - 1) f.quad(bat, [ubi, ybi, v0], [ubi, ybi, v1], [ubo, ybo, v1], [ubo, ybo, v0], sideCol);
  }
}
