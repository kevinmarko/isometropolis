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
import { emitBroadleafTree, emitConifer } from '../vegetation3d.ts';
import type { WorldState } from '../../sim/engine.ts';

export { rgb, shade, mix, FLOOR_H, ELEV_UNIT, WATER_Y, hash01, isWaterTile };
export type { RGB, V3 };

export interface Batches {
  s: GeoBatch;
  e: GeoBatch;
  g: GeoBatch;
  m: GeoBatch;
}

/** Resolved architectural style family. */
export type Style = 'medieval' | 'classical' | 'brick' | 'glass' | 'pantheon';

/* ------------------------------------------------------------------------------------------ */
/* Palette                                                                                     */
/* ------------------------------------------------------------------------------------------ */
export const P = {
  bricks: ['#a4473a', '#b25a40', '#93402f', '#a35238', '#b8664a', '#9b4a3c'].map(rgb),
  brownstone: ['#7b4a36', '#6e4233', '#865440', '#5f3c30'].map(rgb),
  limestone: ['#d9cdb2', '#cfc1a2', '#e3d9c5', '#c6b694', '#d6c7a8'].map(rgb),
  stucco: ['#efe3c9', '#f1d9bb', '#e9d2ad', '#f4ebdc', '#e8c9a0', '#efe0d0'].map(rgb),
  concrete: ['#bdbcb6', '#aeb0ad', '#c8c6bf', '#a7a49c'].map(rgb),
  modern: ['#e9e8e4', '#d7d9db', '#c9ccd0', '#efece6'].map(rgb),
  marble: ['#f2efe7', '#ebe6da', '#f6f3ec'].map(rgb),
  paint: ['#c9b48a', '#9fb3a0', '#c08f6a', '#8fa6b8', '#d6c08f', '#b98b7a'].map(rgb),
  curtain: ['#6c8fb0', '#5a7fa3', '#7c9fbd', '#4d7096', '#6a8aa6', '#7fa3b6'].map(rgb),
  flatRoof: ['#5d6166', '#686b6e', '#55595e', '#707170'].map(rgb),
  greenRoof: ['#6b9b47', '#5f9042', '#79a853', '#6a9450'].map(rgb),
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
  awnings: ['#2f6b4f', '#8c2f2f', '#2f4f7c', '#b5652a', '#5a3d6e', '#2f6d6d'].map(rgb),
  containers: ['#b8442f', '#2f5f9c', '#d0822f', '#3d8a52', '#e0ddd5', '#2f8a8a', '#8c3a5a', '#c9b23a'].map(rgb),
  cars: ['#c43a31', '#e8e6e0', '#2f4a7a', '#3a3d42', '#c9a23a', '#6b7a8a', '#8a2f2f'].map(rgb),
};

export function pick<T>(arr: T[], h: number): T {
  return arr[Math.min(arr.length - 1, Math.floor(h * arr.length))];
}

/* ------------------------------------------------------------------------------------------ */
/* Frame                                                                                       */
/* ------------------------------------------------------------------------------------------ */
export class Frame {
  readonly Ux: number;
  readonly Uz: number;
  readonly Vx: number;
  readonly Vz: number;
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
    bat.box(q[0], q[1], q[2], this.odd ? sv : su, sy, this.odd ? su : sv, col, { noBottom: true, ...opts });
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
    const start = bat.emis.length;
    const q = this.p(u, y, v);
    bat.cylinder(q[0], q[1], q[2], r, h, col, seg, topR, cap);
    if (e > 0) {
      for (let i = start; i < bat.emis.length; i++) bat.emis[i] = e;
      bat.useEmis = true;
    }
  }
  dome(bat: GeoBatch, u: number, y: number, v: number, r: number, col: RGB, seg = 10, rings = 4, hScale = 1): void {
    const q = this.p(u, y, v);
    bat.dome(q[0], q[1], q[2], r, col, seg, rings, hScale);
  }
  quad(bat: GeoBatch, a: V3, b: V3, c: V3, d: V3, col: RGB, e = 0): void {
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
    const col = pick(TREE_COLS, h);
    if (conifer) emitConifer(this.b.s, q[0], q[1], q[2], s, shade(col, 0.8));
    else emitBroadleafTree(this.b.s, q[0], q[1], q[2], s, col);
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
  tiles: Tile[][];
  state: WorldState;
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
}

/**
 * Grid of windows on a rectangular face of a box spanning local rect, at the given row bottoms.
 * side: 0 front(+v), 1 right(+u), 2 back(-v), 3 left(-u).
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
  const bays = Math.max(1, o.bays ?? Math.round(width / 0.12));
  const bw = width / bays;
  const hw = (bw * (o.wFrac ?? 0.55)) / 2;
  const wh = o.winH ?? FLOOR_H * 0.55;
  const lit = o.lit ?? 0.65;
  const base = o.col ?? P.winDay;
  for (let r = 0; r < rowYs.length; r++) {
    const y = rowYs[r];
    for (let i = 0; i < bays; i++) {
      const c = -width / 2 + (i + 0.5) * bw;
      const hh = hash01(seed + side * 131 + i * 17, r * 29 + 7, 911);
      const isLit = hh < lit;
      const e = isLit ? 0.34 + hash01(seed + i * 7, r + side * 13, 409) * 0.24 : 0;
      const col = hh > 0.93 ? P.winDay2 : base;
      // Route unlit panes (e === 0) to solid batch so emissive batch never lacks aEmis!
      f.face(e > 0 ? f.b.e : f.b.s, cu, cv, nu, nv, c - hw, c + hw, y, y + wh, e > 0 ? mix(col, rgb('#d99b43'), 0.45) : shade(col, 0.9), e, 0.004);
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

/** Parapet walls around the roof edge. */
export function parapet(f: Frame, u0: number, v0: number, u1: number, v1: number, y: number, h: number, th: number, col: RGB): void {
  const s = f.b.s;
  f.rbox(s, u0, v1 - th, u1, v1, y, h, col);
  f.rbox(s, u0, v0, u1, v0 + th, y, h, col);
  f.rbox(s, u0, v0 + th, u0 + th, v1 - th, y, h, col);
  f.rbox(s, u1 - th, v0 + th, u1, v1 - th, y, h, col);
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
}

/**
 * Masonry block with windows on all faces, base plinth, optional ground-floor shops,
 * string course, cornice and parapet. Returns roof height (local y).
 */
export function windowedBlock(f: Frame, u0: number, v0: number, u1: number, v1: number, y: number, floors: number, st: BlockStyle, seed: number): number {
  const fh = st.floorH ?? FLOOR_H;
  const gH = st.shop ? fh * 1.3 : fh;
  const H = gH + (floors - 1) * fh + 0.025;
  const s = f.b.s;
  const blind = st.blind ?? [];
  const b0 = blind.includes(0), b1 = blind.includes(1), b2 = blind.includes(2), b3 = blind.includes(3);
  f.rbox(s, u0, v0, u1, v1, y, H, st.wall, { top: st.roof });
  // plinth (0.002 on blind party walls so proud of wall without colliding with neighbor's 0.004 gap)
  f.rbox(s, u0 - (b3 ? 0.002 : 0.006), v0 - (b2 ? 0.002 : 0.006), u1 + (b1 ? 0.002 : 0.006), v1 + (b0 ? 0.002 : 0.006), y, 0.025, shade(st.trim, 0.86));
  const sides = [0, 1, 2, 3].filter((d) => !blind.includes(d));
  const wspan = Math.max(u1 - u0, v1 - v0);
  const wo: WinOpts = {
    wFrac: st.wFrac ?? 0.5,
    winH: st.winH ?? fh * 0.55,
    col: st.win,
    lit: st.lit,
  };
  const shopLit = st.lit === 0 ? 0 : Math.min(0.88, (st.lit ?? 0.65) + 0.15);
  for (const d of sides) {
    const width = d === 0 || d === 2 ? u1 - u0 : v1 - v0;
    const bays = Math.max(1, Math.round(width / (st.bayW ?? 0.12)));
    if (st.shop && (d === 0 || d === 1 || width > 0.5)) {
      windowRows(f, u0, v0, u1, v1, d, [y + 0.03], seed + 5, {
        bays: Math.max(1, Math.round(width / 0.22)),
        wFrac: 0.78,
        winH: gH * 0.62,
        col: st.boarded ? shade(P.wood, 0.82) : P.shop,
        lit: st.boarded ? 0 : shopLit,
      });
    } else {
      windowRows(f, u0, v0, u1, v1, d, [y + 0.025], seed + 5, { ...wo, bays, lit: st.boarded ? 0 : wo.lit });
    }
    if (st.boarded) {
      const [nu, nv] = SIDE_N[d];
      const cu = d === 1 ? u1 : d === 3 ? u0 : (u0 + u1) / 2;
      const cv = d === 0 ? v1 : d === 2 ? v0 : (v0 + v1) / 2;
      f.face(s, cu, cv, nu, nv, -width * 0.34, width * 0.34, y + 0.04, y + 0.055, P.wood, 0, 0.007);
      f.face(s, cu, cv, nu, nv, -width * 0.3, width * 0.3, y + 0.075, y + 0.09, shade(P.wood, 0.88), 0, 0.007);
    }
    windowRows(f, u0, v0, u1, v1, d, rowYs(y + gH, floors - 1, fh), seed, { ...wo, bays, lit: st.boarded ? 0 : wo.lit });
    if (st.piers) {
      const [nu, nv] = SIDE_N[d];
      const cu = d === 1 ? u1 : d === 3 ? u0 : (u0 + u1) / 2;
      const cv = d === 0 ? v1 : d === 2 ? v0 : (v0 + v1) / 2;
      const bw = width / bays;
      for (let i = 1; i < bays; i++) {
        const c = -width / 2 + i * bw;
        const tu = nv, tv = -nu;
        f.box(s, cu + tu * c + nu * 0.006, y + gH, cv + tv * c + nv * 0.006, Math.abs(tu) > 0 ? 0.014 : 0.012, H - gH - 0.02, Math.abs(tv) > 0 ? 0.014 : 0.012, st.trim);
      }
    }
  }
  if (st.shop && st.awning && !st.boarded) {
    // awnings over the street-facing shopfronts
    f.rbox(s, u0 + 0.03, v1, u1 - 0.03, v1 + 0.045, y + gH * 0.72, 0.012, st.awning);
  }
  if (st.bands !== false && floors > 1) {
    const outB = 0.006;
    f.rbox(s, u0 - (b3 ? 0.002 : outB), v0 - (b2 ? 0.002 : outB), u1 + (b1 ? 0.002 : outB), v1 + (b0 ? 0.002 : outB), y + gH - 0.006, 0.014, st.trim);
  }
  if (st.cornice !== false) {
    const outC = wspan > 0.4 ? 0.016 : 0.01;
    f.rbox(s, u0 - (b3 ? 0.002 : outC), v0 - (b2 ? 0.002 : outC), u1 + (b1 ? 0.002 : outC), v1 + (b0 ? 0.002 : outC), y + H - 0.032, 0.028, st.trim);
  }
  if (st.parapet !== false) {
    parapet(f, u0 - (b3 ? 0.002 : 0.004), v0 - (b2 ? 0.002 : 0.004), u1 + (b1 ? 0.002 : 0.004), v1 + (b0 ? 0.002 : 0.004), y + H, 0.028, 0.018, st.trim);
  }
  return y + H;
}

/* ------------------------------------------------------------------------------------------ */
/* Roof furniture                                                                              */
/* ------------------------------------------------------------------------------------------ */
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
}

export function hvac(f: Frame, u: number, v: number, y: number, su: number, sv: number, h: number): void {
  f.box(f.b.s, u, y, v, su, h, sv, P.hvac, { top: shade(P.hvac, 1.08) });
  if (su > 0.05) f.cyl(f.b.m, u, y + h, v, Math.min(su, sv) * 0.3, 0.008, P.steelDark, 6);
}

export function roofGarden(f: Frame, u0: number, v0: number, u1: number, v1: number, y: number, seed: number): void {
  const s = f.b.s;
  const g = pick(P.greenRoof, hash01(seed, 3, 1));
  f.rbox(s, u0, v0, u1, v1, y, 0.012, shade(g, 0.8), { top: g });
  // paths + planters + shrubs
  const um = (u0 + u1) / 2;
  f.flat(s, um - 0.02, v0, um + 0.02, v1, y + 0.0125, P.gravel);
  const n = 3 + Math.floor(hash01(seed, 5, 2) * 4);
  for (let i = 0; i < n; i++) {
    const pu = u0 + 0.03 + hash01(seed, i, 11) * (u1 - u0 - 0.06);
    const pv = v0 + 0.03 + hash01(seed, i, 12) * (v1 - v0 - 0.06);
    if (Math.abs(pu - um) < 0.035) continue;
    const r = 0.022 + hash01(seed, i, 13) * 0.022;
    f.dome(s, pu, y + 0.012, pv, r, pick([P.hedge, rgb('#4f8f3a'), rgb('#5c9a42')], hash01(seed, i, 14)), 6, 2, 1.1);
  }
  // pergola / deck
  if (hash01(seed, 9, 3) > 0.5) f.rbox(s, um + 0.03, v1 - 0.1, Math.min(u1, um + 0.13), v1 - 0.03, y + 0.012, 0.006, P.woodLight);
}

/** Standard roof clutter: HVAC, stair bulkhead, optional water tank / garden. */
export function roofClutter(f: Frame, u0: number, v0: number, u1: number, v1: number, y: number, seed: number, o: { green?: boolean; tank?: boolean; wall?: RGB } = {}): void {
  const inset = 0.03;
  const a0 = u0 + inset, a1 = u1 - inset, b0 = v0 + inset, b1 = v1 - inset;
  const du = a1 - a0, dv = b1 - b0;
  if (du < 0.12 || dv < 0.12) return;
  if (o.green) {
    roofGarden(f, a0, b0, a0 + du * 0.62, b1, y, seed);
    hvac(f, a1 - du * 0.17, b0 + dv * 0.25, y, du * 0.2, dv * 0.22, 0.035);
  } else {
    const n = 1 + Math.floor(hash01(seed, 1, 4) * 3);
    for (let i = 0; i < n; i++) {
      const su = 0.05 + hash01(seed, i, 5) * 0.06, sv = 0.04 + hash01(seed, i, 6) * 0.05;
      const pu = a0 + su / 2 + hash01(seed, i, 7) * (du - su), pv = b0 + sv / 2 + hash01(seed, i, 8) * (dv - sv);
      hvac(f, pu, pv, y, su, sv, 0.025 + hash01(seed, i, 9) * 0.025);
    }
  }
  // stair / elevator bulkhead
  const bw = Math.min(0.11, du * 0.3), bd = Math.min(0.09, dv * 0.3);
  f.box(f.b.s, a1 - bw / 2 - 0.01, y, b1 - bd / 2 - 0.01, bw, 0.06, bd, o.wall ?? P.concrete[0], { top: P.flatRoof[0] });
  if (o.tank) waterTank(f, a0 + du * 0.78, b0 + dv * 0.62, y, 1);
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
  f.rbox(s, u0 - 0.01, v - depth, u1 + 0.01, v + 0.005, ey, 0.04, shade(col, 1.02));
  let top = ey + 0.04;
  if (pediment) {
    const ph = (u1 - u0) * 0.2;
    const rc = roofCol ?? shade(col, 0.92);
    // pediment as gable with ridge along v (gable end faces front at v + 0.0135)
    f.gable(s, (u0 + u1) / 2, top, v - depth / 2, u1 - u0 + 0.02, depth + 0.015, ph, rc, false, 0.006);
    // tympanum front face placed proud of gable front (v + 0.014)
    f.tri(s, [u0 - 0.006, top, v + 0.014], [u1 + 0.006, top, v + 0.014], [(u0 + u1) / 2, top + ph, v + 0.014], shade(col, 0.97));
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
        f.face(isLit ? f.b.e : s, u + ca * r, v + sa * r, ca, sa, -0.012, 0.012, wy0, wy1, P.winDay, isLit ? 1 : 0, 0.004);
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

/** Clock face (emissive cream disc approximated as octagon) on a face. */
export function clockFace(f: Frame, cu: number, cv: number, nu: number, nv: number, y: number, r: number, isLit = true): void {
  const tu = nv, tv = -nu;
  const c: V3 = [cu + nu * 0.006, y, cv + nv * 0.006];
  const seg = 10;
  for (let i = 0; i < seg; i++) {
    const a0 = (i / seg) * Math.PI * 2, a1 = ((i + 1) / seg) * Math.PI * 2;
    const p = (a: number): V3 => [c[0] + tu * Math.cos(a) * r, y + Math.sin(a) * r, c[2] + tv * Math.cos(a) * r];
    f.tri(isLit ? f.b.e : f.b.s, c, p(a0), p(a1), isLit ? rgb('#efe6c8') : shade(rgb('#efe6c8'), 0.72), isLit ? 1 : 0);
  }
  f.face(f.b.s, cu, cv, nu, nv, -r * 0.08, r * 0.08, y, y + r * 0.8, rgb('#2a2a2a'), 0, 0.008);
}

/* ------------------------------------------------------------------------------------------ */
/* Site props                                                                                  */
/* ------------------------------------------------------------------------------------------ */
export function lawn(f: Frame, u0: number, v0: number, u1: number, v1: number, col = P.lawn, y = 0): void {
  f.rbox(f.b.s, u0, v0, u1, v1, y, 0.008, shade(col, 0.85), { top: col });
}

export function pad(f: Frame, u0: number, v0: number, u1: number, v1: number, col: RGB, y = 0, h = 0.008): void {
  const safeH = Math.max(0.006, h);
  f.rbox(f.b.s, u0, v0, u1, v1, y, safeH, shade(col, 0.85), { top: col });
}

export function lampPost(f: Frame, u: number, v: number, y = 0, h = 0.09, lit = true): void {
  f.box(f.b.m, u, y, v, 0.007, h, 0.007, P.steelDark);
  if (lit) f.box(f.b.e, u, y + h, v, 0.018, 0.012, 0.018, rgb('#f3e2b0'), { e: 1 });
  else f.box(f.b.s, u, y + h, v, 0.018, 0.012, 0.018, rgb('#8b9096'));
}

export function bench(f: Frame, u: number, v: number, alongU: boolean, y = 0): void {
  f.box(f.b.s, u, y + 0.01, v, alongU ? 0.05 : 0.016, 0.008, alongU ? 0.016 : 0.05, P.wood);
}

export function car(f: Frame, u: number, v: number, alongU: boolean, col: RGB, y = 0): void {
  const L = 0.07, W = 0.034;
  f.box(f.b.m, u, y + 0.006, v, alongU ? L : W, 0.018, alongU ? W : L, col);
  f.box(f.b.g, u, y + 0.024, v, alongU ? L * 0.55 : W * 0.9, 0.013, alongU ? W * 0.9 : L * 0.55, P.winDay);
}

export function container(f: Frame, u: number, y: number, v: number, alongU: boolean, col: RGB): void {
  const L = 0.2, W = 0.07, H = 0.07;
  f.box(f.b.m, u, y, v, alongU ? L : W, H, alongU ? W : L, col, { top: shade(col, 1.1) });
}

export function fence(f: Frame, u0: number, v0: number, u1: number, v1: number, h: number, col: RGB, gapFront = 0, y = 0): void {
  const th = 0.006;
  const s = f.b.s;
  const um = (u0 + u1) / 2;
  if (gapFront > 0) {
    f.rbox(s, u0, v1 - th, um - gapFront / 2, v1, y, h, col);
    f.rbox(s, um + gapFront / 2, v1 - th, u1, v1, y, h, col);
  } else f.rbox(s, u0, v1 - th, u1, v1, y, h, col);
  f.rbox(s, u0, v0, u1, v0 + th, y, h, col);
  f.rbox(s, u0, v0, u0 + th, v1, y, h, col);
  f.rbox(s, u1 - th, v0, u1, v1, y, h, col);
}

export function fountain(f: Frame, u: number, v: number, r: number, y = 0, lit = true): void {
  const s = f.b.s;
  f.cyl(s, u, y, v, r, 0.025, P.limestone[2], 12);
  f.cyl(f.b.g, u, y + 0.026, v, r * 0.86, 0.002, P.water, 12, r * 0.86);
  f.cyl(s, u, y, v, r * 0.18, 0.06, P.limestone[0], 8);
  f.cyl(s, u, y + 0.06, v, r * 0.4, 0.01, P.limestone[2], 8);
  if (lit) {
    f.cyl(f.b.g, u, y + 0.07, v, r * 0.08, 0.05, rgb('#cfeaf5'), 6, 0.002);
    // subtle underwater uplights (e = 1)
    for (const [du, dv] of [[0.45, 0], [-0.45, 0], [0, 0.45], [0, -0.45]]) {
      f.flat(f.b.e, u + du * r - 0.01, v + dv * r - 0.01, u + du * r + 0.01, v + dv * r + 0.01, y + 0.029, rgb('#9ee8ff'), 1);
    }
  }
}

/** Tower crane: mast at (u,v), jib along +u. */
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

/** Civic/military flagpole with pennant. */
export function flagPole(f: Frame, u: number, v: number, y: number, h: number, col: RGB): void {
  f.cyl(f.b.m, u, y, v, 0.005, h, P.white, 6);
  f.box(f.b.s, u + 0.028, y + h - 0.032, v, 0.052, 0.028, 0.004, col);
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
 * Construction site: partial concrete frame with slabs and columns up to `progress` of the
 * target height, scaffolding around it, a fence and (for tall targets) a tower crane.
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
