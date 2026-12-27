/**
 * 43 more houses and townhouses: 22 `house` (7 Age I vernaculars, 7 Age II, 8 Age III) and 21 `townhouse` (7 / 7 / 7).
 * Registered via this file's HOMES2_CATALOG array. The small drawing pen at the top (`Pen`) is shared with homes3.ts.
 *
 * Every design is drawn in lot fractions: u and v run -0.5..0.5 across the lot (v = +0.5 is the street), y is height above
 * the yard. `Pen` stretches the plan to the real footprint and lifts heights a little less, so a 2x2 lot gets a bigger
 * building with more windows instead of the same small house in an empty field.
 *
 * Invariants (tools/catalog700/BRIEF.md): merged vertex-colour batches only; everything inside the lot; zero emissive
 * when unpowered or boarded; colours are authored per tradition, so builders run under keepColours; day glass via dayGlassTint; random salts 5000-5049 (design n uses 5000 + n).
 */
import {
  balconyRow,
  car,
  cityWall,
  detail,
  gambrelRoof,
  hash01,
  keepColours,
  lampPost,
  lawn,
  parapet,
  pitchedRoof,
  rgb,
  shade,
  weatherCol,
  windowRows,
  type Lot,
  type RGB,
} from '../kit.ts';
import { WARM_LIT, dayGlassTint, emitCurtainRingStack, emitLoft, emitStrut, regularRing, type Pt2 } from '../world/shared.ts';
import { archFace } from '../heroKit.ts';
import { stratifiedPick } from '../spatialVariety.ts';
import type { StructureType } from '../../../types.ts';
import type { ResidentialExpansionEntry } from '../residentialExpansion.ts';
import { doorTrimAt, dressed, winTrim } from './resTrim.ts';

/* ------------------------------------------------------------------------------------------ */
/* Pen: a small drawing kit in lot fractions                                                   */
/* ------------------------------------------------------------------------------------------ */
export type Col = string | RGB;
export type Side = 0 | 1 | 2 | 3;
type P3 = [number, number, number];

const Y0 = 0.008;
const GLASS = rgb('#56748c');
const GLOW = rgb('#ffd480');
const NORMAL: readonly [number, number][] = [[0, 1], [1, 0], [0, -1], [-1, 0]];

export interface WallOpts {
  /** Trim colour for sills and lintels. */
  tr?: Col;
  /** Windows per lot width. */
  dens?: number;
  /** Window height and glazed share of a bay. */
  h?: number;
  wf?: number;
  /** Storey height. */
  fh?: number;
  sides?: readonly Side[];
  top?: Col;
  glass?: RGB;
  /** Projecting string course at every upper floor. */
  band?: Col;
}
export interface RoofOpts {
  kind?: 'gable' | 'hip' | 'clipped_gable';
  ridgeU?: boolean;
  ov?: number;
  trim?: Col;
  wall?: Col;
  dormers?: number;
}
export interface Roof {
  top: number;
  /** Lays a flat panel (solar, skylight) on the visible slope: a..b along the ridge (0..1), t0..t1 up the slope (0..1). */
  lay: (a: number, b: number, t0: number, t1: number, col: Col) => void;
}

export class Pen {
  readonly f: Lot['f'];
  readonly s: Lot['f']['b']['s'];
  readonly boarded: boolean;
  readonly lit: number;
  readonly seed: number;
  readonly ku: number;
  readonly kv: number;
  readonly km: number;
  readonly z: number;
  /** 0, 1 or 2 for a 1x1, 2x2 or 3x3 lot. */
  readonly size: number;
  constructor(readonly lot: Lot, readonly salt: number, zs: readonly number[] = [1, 1.45, 1.8]) {
    this.f = lot.f;
    this.s = lot.f.b.s;
    this.boarded = lot.abandoned || lot.damaged || lot.scorched;
    this.lit = this.boarded ? 0 : lot.lit;
    this.seed = lot.tx * 3571 + lot.ty * 43 + salt;
    this.ku = lot.hu * 2;
    this.kv = lot.hv * 2;
    this.km = Math.min(this.ku, this.kv);
    this.size = Math.max(0, Math.min(2, Math.round(this.km) - 1));
    this.z = zs[this.size];
  }
  /** Weathered colour. */
  c(col: Col): RGB {
    return weatherCol(this.lot, typeof col === 'string' ? rgb(col) : col);
  }
  y(q: number): number {
    return Y0 + q * this.z;
  }
  rr(q: number): number {
    return hash01(this.seed + q * 19, q * 31 + 7, this.salt);
  }
  pick<T>(arr: readonly T[], q = 0): T {
    return stratifiedPick(arr, this.lot.tx + q * 5, this.lot.ty + q * 3, this.salt);
  }
  /** One of three values by lot size. */
  by<T>(a: T, b: T, c: T = b): T {
    return [a, b, c][this.size];
  }
  p(u: number, y: number, v: number): P3 {
    return [u * this.ku, this.y(y), v * this.kv];
  }

  // ---- ground
  yard(col: Col): void {
    const { hu, hv } = this.lot;
    lawn(this.f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, this.c(col), 0);
  }
  /** Flat ground patch; stacked layers never share a plane. */
  pave(u0: number, v0: number, u1: number, v1: number, col: Col, layer = 1): void {
    this.f.flat(this.s, u0 * this.ku, v0 * this.kv, u1 * this.ku, v1 * this.kv, Y0 + 0.003 * layer, this.c(col));
  }
  /** Water sheet with a pale kerb. */
  water(u0: number, v0: number, u1: number, v1: number, kerb: Col | null = '#d8cdb4', col: Col = '#3f9fc0'): void {
    if (kerb) this.pave(u0 - 0.014, v0 - 0.014, u1 + 0.014, v1 + 0.014, kerb, 3);
    this.f.flat(this.f.b.g, u0 * this.ku, v0 * this.kv, u1 * this.ku, v1 * this.kv, Y0 + 0.0125, this.c(col));
  }

  // ---- solids
  box(u0: number, v0: number, u1: number, v1: number, y: number, h: number, col: Col, top?: Col): number {
    const side = this.c(col);
    this.f.rbox(this.s, u0 * this.ku, v0 * this.kv, u1 * this.ku, v1 * this.kv, this.y(y), h * this.z, side, { top: top === undefined ? shade(side, 1.06) : this.c(top) });
    return y + h;
  }
  /** Upright of real-size thickness `w` (posts, piers). */
  post(u: number, v: number, y: number, h: number, col: Col, w = 0.013): void {
    this.f.box(this.s, u * this.ku, this.y(y), v * this.kv, w * this.z, h * this.z, w * this.z, this.c(col));
  }
  posts(u0: number, v0: number, u1: number, v1: number, n: number, y: number, h: number, col: Col, w = 0.013): void {
    const m = Math.max(2, Math.round(n * this.by(1, 1.4, 1.8)));
    for (let i = 0; i < m; i++) this.post(u0 + ((u1 - u0) * i) / (m - 1), v0 + ((v1 - v0) * i) / (m - 1), y, h, col, w);
  }
  strut(a: P3, b: P3, t: number, col: Col): void {
    emitStrut(this.f, this.s, this.p(...a), this.p(...b), t * this.z, this.c(col));
  }
  cyl(u: number, v: number, y: number, r: number, h: number, col: Col, topR = r, cap?: Col, seg = 14): number {
    this.f.cyl(this.s, u * this.ku, this.y(y), v * this.kv, r * this.km, h * this.z, this.c(col), seg, topR * this.km, cap === undefined ? undefined : this.c(cap));
    return y + h;
  }
  dome(u: number, v: number, y: number, r: number, h: number, col: Col, seg = 14, rings = 5): void {
    this.f.dome(this.s, u * this.ku, this.y(y), v * this.kv, r * this.km, this.c(col), seg, rings, (h * this.z) / (r * this.km));
  }
  tri(a: P3, b: P3, c: P3, col: Col): void {
    const A = this.p(...a), B = this.p(...b), D = this.p(...c);
    const e1 = [B[0] - A[0], B[1] - A[1], B[2] - A[2]], e2 = [D[0] - A[0], D[1] - A[1], D[2] - A[2]];
    if (Math.hypot(e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]) < 1e-5) return;
    this.f.tri(this.s, A, B, D, cityWall(this.f, this.c(col)));
  }
  quad(a: P3, b: P3, c: P3, d: P3, col: Col): void {
    this.tri(a, b, c, col);
    this.tri(a, c, d, col);
  }
  /** Walls and roof sheet over a rectangle with a free height at each corner [back-left, back-right, front-right, front-left]. `n` > 1 gives a doubly curved sheet. */
  sheet(u0: number, v0: number, u1: number, v1: number, y: number, hs: readonly [number, number, number, number], roof: Col, wall: Col | null, ov = 0.02, n = 1, th = 0.014): void {
    const H = (a: number, b: number): number => hs[0] * (1 - a) * (1 - b) + hs[1] * a * (1 - b) + hs[2] * a * b + hs[3] * (1 - a) * b;
    if (wall) {
      const m = n > 1 ? n : 1;
      for (let i = 0; i < m; i++) {
        const a = i / m, b = (i + 1) / m;
        const ua = u0 + (u1 - u0) * a, ub = u0 + (u1 - u0) * b, va = v0 + (v1 - v0) * a, vb = v0 + (v1 - v0) * b;
        this.quad([ua, y, v1], [ub, y, v1], [ub, y + H(b, 1), v1], [ua, y + H(a, 1), v1], wall);
        this.quad([ub, y, v0], [ua, y, v0], [ua, y + H(a, 0), v0], [ub, y + H(b, 0), v0], wall);
        this.quad([u1, y, vb], [u1, y, va], [u1, y + H(1, a), va], [u1, y + H(1, b), vb], wall);
        this.quad([u0, y, va], [u0, y, vb], [u0, y + H(0, b), vb], [u0, y + H(0, a), va], wall);
      }
    }
    const oa = ov / (u1 - u0), ob = ov / (v1 - v0);
    const at = (i: number, j: number, up: number): P3 => {
      const a = -oa + (1 + 2 * oa) * (i / n), b = -ob + (1 + 2 * ob) * (j / n);
      return [u0 + (u1 - u0) * a, y + H(a, b) + up, v0 + (v1 - v0) * b];
    };
    const rc = this.c(roof), edge = shade(rc, 0.72);
    for (let i = 0; i < n; i++) {
      for (let j = 0; j < n; j++) {
        this.quad(at(i, j + 1, th), at(i + 1, j + 1, th), at(i + 1, j, th), at(i, j, th), rc);
        this.quad(at(i, j, 0.002), at(i + 1, j, 0.002), at(i + 1, j + 1, 0.002), at(i, j + 1, 0.002), edge);
      }
      this.quad(at(i, n, 0.002), at(i + 1, n, 0.002), at(i + 1, n, th), at(i, n, th), edge);
      this.quad(at(i + 1, 0, 0.002), at(i, 0, 0.002), at(i, 0, th), at(i + 1, 0, th), edge);
      this.quad(at(n, i + 1, 0.002), at(n, i, 0.002), at(n, i, th), at(n, i + 1, th), edge);
      this.quad(at(0, i, 0.002), at(0, i + 1, 0.002), at(0, i + 1, th), at(0, i, th), edge);
    }
  }
  /** Barrel vault over a rectangle; `along` is the axis. Ends are closed in `end`. */
  vault(u0: number, v0: number, u1: number, v1: number, y: number, rise: number, col: Col, end: Col, along: 'u' | 'v', seg = 10): void {
    const { f, s, ku, kv } = this;
    const e = cityWall(f, this.c(end));
    if (along === 'u') f.barrelU(s, u0 * ku, u1 * ku, v0 * kv, v1 * kv, this.y(y), rise * this.z, this.c(col), seg, 0, e);
    else f.barrelV(s, u0 * ku, u1 * ku, v0 * kv, v1 * kv, this.y(y), rise * this.z, this.c(col), seg, 0, e);
  }
  roof(u0: number, v0: number, u1: number, v1: number, y: number, h: number, col: Col, o: RoofOpts = {}): Roof {
    const { ku, kv, z, f } = this;
    const U0 = u0 * ku, U1 = u1 * ku, V0 = v0 * kv, V1 = v1 * kv, yb = this.y(y) + 0.004, H = h * z;
    const du = U1 - U0, dv = V1 - V0, ridgeU = o.ridgeU ?? du >= dv;
    const rc = this.c(col);
    const top = pitchedRoof(f, U0, V0, U1, V1, yb, H, rc, {
      kind: o.kind ?? 'gable',
      ridgeU,
      overhang: (o.ov ?? 0.024) * z,
      trim: this.c(o.trim ?? shade(rc, 0.78)),
      gableWall: cityWall(f, this.c(o.wall ?? shade(rc, 0.8))),
      dormers: o.dormers,
      lit: this.lit,
      seed: this.seed,
    });
    const ov = Math.min((o.ov ?? 0.024) * z, du * 0.25, dv * 0.25), th = Math.min(0.014, H * 0.4);
    return {
      top: (top - Y0) / z,
      lay: (a, b, t0, t1, c2) => {
        const lift = 0.005;
        const yy = (t: number): number => yb + th + H * t + lift;
        const cc = this.c(c2);
        if (ridgeU) {
          const V = (t: number): number => V1 + ov + ((V0 + V1) / 2 - V1 - ov) * t;
          f.quad(f.b.g, [U0 + du * a, yy(t0), V(t0)], [U0 + du * b, yy(t0), V(t0)], [U0 + du * b, yy(t1), V(t1)], [U0 + du * a, yy(t1), V(t1)], cc);
        } else {
          const U = (t: number): number => U1 + ov + ((U0 + U1) / 2 - U1 - ov) * t;
          f.quad(f.b.g, [U(t0), yy(t0), V1 - dv * a], [U(t0), yy(t0), V1 - dv * b], [U(t1), yy(t1), V1 - dv * b], [U(t1), yy(t1), V1 - dv * a], cc);
        }
      },
    };
  }
  /** Gambrel roof, ridge along u. */
  gambrel(u0: number, v0: number, u1: number, v1: number, y: number, h: number, col: Col, wall: Col): number {
    gambrelRoof(this.f, u0 * this.ku, v0 * this.kv, u1 * this.ku, v1 * this.kv, this.y(y) + 0.002, h * this.z, this.c(col), cityWall(this.f, this.c(wall)));
    return y + h;
  }
  /** Lean-to roof on any side, from the wall down to its outer edge. */
  lean(side: Side, a: number, b: number, edge: number, depth: number, yHi: number, yLo: number, col: Col): void {
    const g = side === 0 || side === 1 ? 1 : -1;
    const P = (t: number, d: number, y: number): P3 => (side === 0 || side === 2 ? [t, y, edge + g * d] : [edge + g * d, y, t]);
    const flip = side === 1 || side === 2;
    const q = (A: P3, B: P3, C: P3, D: P3, k: Col): void => (flip ? this.quad(B, A, D, C, k) : this.quad(A, B, C, D, k));
    const rc = this.c(col), t = 0.012;
    q(P(a, depth, yLo + t), P(b, depth, yLo + t), P(b, 0.001, yHi + t), P(a, 0.001, yHi + t), rc);
    q(P(a, depth, yLo), P(b, depth, yLo), P(b, depth, yLo + t), P(a, depth, yLo + t), shade(rc, 0.72));
    for (const e of [a, b]) {
      const A = P(e, depth, yLo), B = P(e, 0.001, yHi), C = P(e, 0.001, yHi + t), D = P(e, depth, yLo + t);
      this.quad(A, B, C, D, shade(rc, 0.72));
      this.quad(D, C, B, A, shade(rc, 0.72));
    }
  }
  /** Deck, posts and lean-to roof along a wall. */
  porch(side: Side, a: number, b: number, edge: number, depth: number, y: number, h: number, roof: Col, wood: Col, n = 4, deck: Col = wood): void {
    const g = side === 0 || side === 1 ? 1 : -1, o = edge + g * depth, p = edge + g * (depth - 0.014);
    if (side === 0 || side === 2) {
      if (y > 0.002) this.box(a, Math.min(edge, o), b, Math.max(edge, o), 0, y, deck);
      this.posts(a + 0.012, p, b - 0.012, p, n, y, h, wood);
    } else {
      if (y > 0.002) this.box(Math.min(edge, o), a, Math.max(edge, o), b, 0, y, deck);
      this.posts(p, a + 0.012, p, b - 0.012, n, y, h, wood);
    }
    this.lean(side, a - 0.01, b + 0.01, edge, depth + 0.012, y + h + 0.035, y + h, roof);
  }
  /** Low walls round a flat roof. */
  rim(u0: number, v0: number, u1: number, v1: number, y: number, h: number, col: Col, th = 0.018): void {
    parapet(this.f, u0 * this.ku, v0 * this.kv, u1 * this.ku, v1 * this.kv, this.y(y), h * this.z, th * this.z, this.c(col));
  }

  // ---- openings
  /** Flat panel on a wall. */
  panel(side: Side, edge: number, a: number, b: number, y0: number, y1: number, col: Col, off = 0.007): void {
    const [nu, nv] = NORMAL[side], m = (a + b) / 2;
    const along = side === 0 || side === 2 ? this.ku : this.kv, hw = (Math.abs(b - a) / 2) * along;
    const cu = (nv !== 0 ? m : edge) * this.ku, cv = (nv !== 0 ? edge : m) * this.kv;
    this.f.face(this.s, cu, cv, nu, nv, -hw, hw, this.y(y0), this.y(y1), this.c(col), 0, off);
  }
  /** Window pane (lights up at night) with an optional frame. */
  pane(side: Side, edge: number, t: number, w: number, y: number, h: number, frame: Col | null = null, off = 0.006, glass: RGB = GLASS, noLintel = false): void {
    const [nu, nv] = NORMAL[side], along = nv !== 0 ? this.ku : this.kv, hw = (w / 2) * along;
    const cu = (nv !== 0 ? t : edge) * this.ku, cv = (nv !== 0 ? edge : t) * this.kv;
    if (frame) this.f.face(this.s, cu, cv, nu, nv, -hw - 0.008, hw + 0.008, this.y(y) - 0.008, this.y(y + h) + 0.008, this.c(frame), 0, off);
    this.glow(cu, cv, nu, nv, -hw, hw, this.y(y), this.y(y + h), off + 0.003, glass);
    winTrim(this.f, cu, cv, nu, nv, -hw, hw, this.y(y), this.y(y + h), off + 0.003, { trim: frame ? this.c(frame) : undefined, noJambs: !!frame, noLintel });
  }
  private glow(cu: number, cv: number, nu: number, nv: number, t0: number, t1: number, y0: number, y1: number, off: number, glass: RGB): void {
    const k = hash01(cu * 131 + cv * 37 + t0 * 71 + this.seed, y0 * 97 + nu * 5, this.salt);
    const on = this.lit > 0 && k < 0.78;
    this.f.face(this.f.b.g, cu, cv, nu, nv, t0, t1, y0, y1, dayGlassTint(this.c(glass), WARM_LIT, on, 0.15), on ? 0.42 + k * 0.42 : 0, off);
  }
  arch(side: Side, edge: number, t: number, w: number, y: number, h: number, col: Col, glows = false, off = 0.006): void {
    const [nu, nv] = NORMAL[side], along = nv !== 0 ? this.ku : this.kv;
    const cu = (nv !== 0 ? t : edge) * this.ku, cv = (nv !== 0 ? edge : t) * this.kv;
    const on = glows && this.lit > 0;
    const cc = this.c(col);
    archFace(this.f, glows ? this.f.b.g : this.s, cu, cv, nu, nv, 0, (w / 2) * along, this.y(y), this.y(y + h), dayGlassTint(cc, WARM_LIT, on, 0.15), on ? 0.6 : 0, off, 6);
  }
  /** A run of arches along a wall; the count grows with the lot. */
  arches(side: Side, edge: number, a: number, b: number, n: number, y: number, h: number, col: Col, wf = 0.66, glows = false): void {
    const m = Math.max(1, Math.round(n * this.by(1, 1.5, 2)));
    for (let i = 0; i < m; i++) this.arch(side, edge, a + ((i + 0.5) / m) * (b - a), ((b - a) / m) * wf, y, h, col, glows);
  }
  win(u0: number, v0: number, u1: number, v1: number, sides: readonly Side[], ys: readonly number[], o: WallOpts = {}): void {
    for (const sd of sides) {
      const w = sd === 0 || sd === 2 ? u1 - u0 : v1 - v0, k = sd === 0 || sd === 2 ? this.ku : this.kv;
      const tr = this.c(o.tr ?? '#efe6d2');
      windowRows(this.f, u0 * this.ku, v0 * this.kv, u1 * this.ku, v1 * this.kv, sd, ys.map((q) => this.y(q)), this.seed + sd * 7 + Math.round(u0 * 90 + v0 * 50), {
        bays: Math.max(1, Math.round((w * (o.dens ?? 7.5) * k) / this.z)),
        wFrac: o.wf ?? 0.5,
        winH: (o.h ?? 0.055) * this.z,
        col: this.c(o.glass ?? '#4a5f73'),
        lit: this.lit,
        sill: tr,
        lintel: shade(tr, 0.94),
        noFloors: ys.length < 5,
      });
    }
  }
  /** Walls with `floors` rows of windows. Returns the wall top. */
  wall(u0: number, v0: number, u1: number, v1: number, y: number, floors: number, col: Col, o: WallOpts = {}): number {
    const fh = o.fh ?? 0.105, h = floors * fh + 0.012;
    this.box(u0, v0, u1, v1, y, h, col, o.top);
    const ys: number[] = [];
    for (let i = 0; i < floors; i++) ys.push(y + i * fh + fh * 0.33);
    this.win(u0, v0, u1, v1, o.sides ?? [0, 1, 2, 3], ys, o);
    if (o.band) for (let i = 1; i < floors; i++) this.box(u0 - 0.006, v0 - 0.006, u1 + 0.006, v1 + 0.006, y + i * fh + 0.002, 0.009, o.band);
    return y + h;
  }
  /** Any-shape floor stack from a ring of plan points (clockwise seen from above). */
  tower(ring: readonly Pt2[], y: number, floors: number, col: Col, top: Col, o: { fh?: number; glass?: Col; masonry?: boolean; mull?: number } = {}): number {
    const r: Pt2[] = ring.map(([u, v]) => [u * this.ku, v * this.kv]);
    const t = emitCurtainRingStack(this.f, () => r, this.y(y), floors * (o.fh ?? 0.105) * this.z, floors, this.c(col), this.c(o.glass ?? '#5f8299'), WARM_LIT, this.lit > 0, this.seed, this.c(top), false, o.masonry ?? true, o.mull);
    return (t - Y0) / this.z;
  }
  prism(ring: readonly Pt2[], y0: number, y1: number, col: Col, top: Col, topRing: readonly Pt2[] = ring): void {
    const m = (r: readonly Pt2[]): Pt2[] => r.map(([u, v]) => [u * this.ku, v * this.kv]);
    emitLoft(this.f, this.s, m(ring), m(topRing), this.y(y0), this.y(y1), this.c(col), this.c(top));
  }
  /** Panes on every edge of a ring (round and angled walls). */
  ringPanes(ring: readonly Pt2[], y: number, h: number, per = 1, wf = 0.6, skip: (i: number) => boolean = () => false): void {
    for (let i = 0; i < ring.length; i++) {
      if (skip(i)) continue;
      const a = ring[i], b = ring[(i + 1) % ring.length];
      const au = a[0] * this.ku, av = a[1] * this.kv, du = b[0] * this.ku - au, dv = b[1] * this.kv - av, L = Math.hypot(du, dv);
      if (L < 0.02) continue;
      const n = Math.max(1, Math.round(per * this.by(1, 1.4, 1.8)));
      for (let k = 0; k < n; k++) {
        const t = (k + 0.5) / n, hw = (L / n) * wf * 0.5;
        this.glow(au + du * t, av + dv * t, -dv / L, du / L, -hw, hw, this.y(y), this.y(y + h), 0.005, GLASS);
      }
    }
  }
  door(side: Side, edge: number, t: number, col: Col, y = 0, w = 0.05, h = 0.075): void {
    const { ku, kv, z } = this, hw = (w / 2) * z, g = side === 0 || side === 1 ? 1 : -1;
    const c = this.c(col);
    if (side === 0 || side === 2) this.f.rbox(this.s, t * ku - hw, edge * kv + g * 0.005, t * ku + hw, edge * kv + g * 0.015, this.y(y), h * z, c);
    else this.f.rbox(this.s, edge * ku + g * 0.005, t * kv - hw, edge * ku + g * 0.015, t * kv + hw, this.y(y), h * z, c);
    const [nu, nv] = NORMAL[side], alongU = side === 0 || side === 2;
    doorTrimAt(this.f, alongU ? t * ku : edge * ku, alongU ? edge * kv : t * kv, nu, nv, this.y(y), hw * 2, h * z, c, 0.0165, { hood: false });
  }
  /** Front door with a step and a lantern beside it. */
  entry(edge: number, t: number, col: Col, y = 0, step: Col = '#d8cfbd'): void {
    this.door(0, edge, t, col, y);
    const { ku, kv, z } = this;
    if (y < 0.02) detail(this.f, () => this.f.rbox(this.s, t * ku - 0.04 * z, edge * kv + 0.015, t * ku + 0.04 * z, edge * kv + 0.015 + 0.028 * z, Y0, 0.012, this.c(step)));
    this.lantern(t + (0.042 * z) / ku, edge + 0.014 / kv, y + 0.066);
  }
  lantern(u: number, v: number, y: number): void {
    const { f } = this, q = 0.017 * this.z;
    if (this.lit > 0) f.box(f.b.e, u * this.ku, this.y(y), v * this.kv, q, q * 1.15, q, GLOW, { e: 2.85 });
    else f.box(f.b.s, u * this.ku, this.y(y), v * this.kv, q, q * 1.15, q, rgb('#5a6068'));
  }
  balcony(side: Side, a: number, b: number, edge: number, y: number, depth: number, slab: Col, rail: Col): void {
    const k = side === 0 || side === 2 ? this.ku : this.kv, n = side === 0 || side === 2 ? this.kv : this.ku;
    balconyRow(this.f, a * k, b * k, edge * n, this.y(y), depth * this.z, this.c(slab), this.c(rail), false, side);
  }

  // ---- props
  stack(u: number, v: number, y: number, h: number, col: Col, w = 0.042, cap: Col = '#d9cdb4'): void {
    const { f, s, ku, kv, z } = this;
    f.box(s, u * ku, this.y(y), v * kv, w * z, h * z, w * z, this.c(col));
    f.box(s, u * ku, this.y(y + h), v * kv, (w + 0.012) * z, 0.012 * z, (w + 0.012) * z, this.c(cap));
    detail(f, () => f.cyl(s, u * ku, this.y(y + h + 0.012), v * kv, w * 0.25 * z, 0.02 * z, this.c('#a4583a'), 6));
  }
  tree(u: number, v: number, s = 0.5, conifer = false): void {
    this.f.tree(u * this.ku, v * this.kv, s * this.z, hash01(u * 77 + this.seed, v * 53, this.salt), conifer, Y0);
  }
  trees(list: readonly (readonly [number, number, number?])[], conifer = false): void {
    for (const [u, v, s] of list) this.tree(u, v, s ?? 0.5, conifer);
  }
  hedge(u0: number, v0: number, u1: number, v1: number, h = 0.03, col: Col = '#3f7c35'): void {
    this.box(u0, v0, u1, v1, 0, h, col, '#5c9a42');
  }
  /** Thin fence or garden wall between two points on one axis. */
  fence(u0: number, v0: number, u1: number, v1: number, h: number, col: Col, w = 0.008): void {
    const { ku, kv } = this, t = (w / 2) * this.z, alongU = Math.abs(u1 - u0) > Math.abs(v1 - v0);
    const a = this.c(col);
    if (alongU) this.f.rbox(this.s, u0 * ku, v0 * kv - t, u1 * ku, v0 * kv + t, Y0, h * this.z, a);
    else this.f.rbox(this.s, u0 * ku - t, v0 * kv, u0 * ku + t, v1 * kv, Y0, h * this.z, a);
  }
  /** Boundary on all four sides, with a gate gap in the front centred on `gate`. */
  bounds(h: number, col: Col, gate = 0, gap = 0.14, w = 0.008, e = 0.465): void {
    this.fence(-e, e, gate - gap / 2, e, h, col, w);
    this.fence(gate + gap / 2, e, e, e, h, col, w);
    this.fence(-e, -e, e, -e, h, col, w);
    this.fence(-e, -e + 0.012, -e, e - 0.012, h * 0.98, col, w);
    this.fence(e, -e + 0.012, e, e - 0.012, h * 0.98, col, w);
  }
  shrubs(u0: number, v0: number, u1: number, v1: number, n: number, col: Col = '#4f8f3a', r = 0.022): void {
    if (this.boarded) return;
    const m = Math.round(n * this.by(1, 1.5, 2));
    detail(this.f, () => {
      for (let i = 0; i < m; i++) {
        const t = m === 1 ? 0.5 : i / (m - 1), q = r * this.z * (0.85 + 0.3 * hash01(i, m, this.salt));
        this.f.dome(this.s, (u0 + (u1 - u0) * t) * this.ku, Y0, (v0 + (v1 - v0) * t) * this.kv, q, shade(this.c(col), 0.9 + (i % 3) * 0.12), 6, 2, 1);
      }
    });
  }
  /** Raised beds with coloured rows. */
  beds(u0: number, v0: number, u1: number, v1: number, n: number, cols: readonly Col[] = ['#5f9a45', '#86b04a', '#4d8a3c'], edge: Col = '#8a6442'): void {
    const m = Math.max(1, Math.round(n * this.by(1, 1.5, 2))), dv = (v1 - v0) / m;
    for (let i = 0; i < m; i++) this.box(u0, v0 + dv * (i + 0.14), u1, v0 + dv * (i + 0.86), 0, 0.016, edge, cols[i % cols.length]);
  }
  /** Washing line. */
  laundry(u0: number, u1: number, v: number, y = 0): void {
    if (this.boarded) return;
    detail(this.f, () => {
      this.post(u0, v, y, 0.062, '#8a7a66', 0.007);
      this.post(u1, v, y, 0.062, '#8a7a66', 0.007);
      const n = 4, cols = ['#e8e4da', '#d65a4a', '#4a7fb5', '#e8c04a'];
      for (let i = 0; i < n; i++) {
        const a = u0 + ((i + 0.2) / n) * (u1 - u0), b = u0 + ((i + 0.8) / n) * (u1 - u0);
        this.f.rbox(this.s, a * this.ku, v * this.kv - 0.002, b * this.ku, v * this.kv + 0.002, this.y(y + 0.026), 0.034 * this.z, this.c(cols[i]));
      }
    });
  }
  bins(u: number, v: number): void {
    detail(this.f, () => ['#3f6f4a', '#4a5a6a', '#a8743a'].forEach((k, i) => this.f.box(this.s, u * this.ku + i * 0.026 * this.z, Y0, v * this.kv, 0.02 * this.z, 0.03 * this.z, 0.02 * this.z, this.c(k))));
  }
  car(u: number, v: number, alongU: boolean, q = 0): void {
    if (this.boarded) return;
    car(this.f, u * this.ku, v * this.kv, alongU, this.c(this.pick(['#c43a31', '#e8e6e0', '#2f5a8a', '#c9a23a', '#5f8f7a'], q)), Y0);
  }
  lamp(u: number, v: number, h = 0.12): void {
    lampPost(this.f, u * this.ku, v * this.kv, Y0, h * this.z, this.lit > 0);
  }
  /** Round table and parasol. */
  parasol(u: number, v: number, col: Col, y = 0): void {
    detail(this.f, () => {
      const { f, s, ku, kv, z } = this;
      f.cyl(s, u * ku, this.y(y), v * kv, 0.016 * z, 0.018 * z, this.c('#a87c50'), 7);
      f.cyl(s, u * ku, this.y(y + 0.018), v * kv, 0.003, 0.034 * z, this.c('#6a6f75'), 4);
      f.cyl(s, u * ku, this.y(y + 0.05), v * kv, 0.04 * z, 0.018 * z, this.c(col), 8, 0.002);
    });
  }
  /** Rows of tilted solar panels on a flat roof. */
  solar(u0: number, v0: number, u1: number, v1: number, y: number, n = 3): void {
    const m = Math.max(1, Math.round(n * this.by(1, 1.5, 2))), dv = (v1 - v0) / m;
    for (let i = 0; i < m; i++) {
      const a = v0 + dv * (i + 0.2), b = v0 + dv * (i + 0.74);
      this.quad([u0, y + 0.006, b], [u1, y + 0.006, b], [u1, y + 0.03, a], [u0, y + 0.03, a], '#2f5688');
      this.quad([u1, y + 0.002, a], [u0, y + 0.002, a], [u0, y + 0.03, a], [u1, y + 0.03, a], '#aeb4b8');
    }
  }
}

/** Ring of plan points: regular polygon in lot fractions. */
export function ngon(n: number, ru: number, rv = ru, cu = 0, cv = 0, rot = Math.PI / n): Pt2[] {
  return regularRing(n, ru, rv, rot, cu, cv);
}
const FR: readonly Side[] = [0, 1];
const FRB: readonly Side[] = [0, 1, 2];
const pen = (lot: Lot, n: number, zs?: readonly number[]): Pen => new Pen(lot, 5000 + n, zs);

/** Black-and-white framing on a wall: `n` uprights, rails top and bottom, optional diagonal braces. Drawn under the window panes. */
export function framing(p: Pen, side: Side, edge: number, a: number, b: number, y0: number, y1: number, n: number, col: Col, brace = true): void {
  const w = 0.012 / p.km * p.z, off = 0.0022;
  p.panel(side, edge, a, b, y0, y0 + 0.011, col, off);
  p.panel(side, edge, a, b, y1 - 0.011, y1, col, off);
  const m = Math.max(2, Math.round(n * p.by(1, 1.4, 1.8)));
  for (let i = 0; i <= m; i++) {
    const t = a + w / 2 + ((b - a - w) * i) / m;
    p.panel(side, edge, t - w / 2, t + w / 2, y0, y1, col, off);
  }
  if (!brace) return;
  detail(p.f, () => {
    const P = (t: number, y: number): P3 => (side === 0 ? [t, y, edge + 0.0025 / p.kv] : [edge + 0.0025 / p.ku, y, t]);
    const st = (b - a) / m;
    for (const [s, e] of [[a, a + st], [b, b - st]]) p.strut(P(s, y0 + 0.01), P(e, y1 - 0.01), 0.004, col);
  });
}

// ============================================================================
// HOUSES, AGE I (7)
// ============================================================================

/** 0. Wealden hall house (Kent / Sussex, 15th century): open hall set back between two jettied ends under one hipped tile roof, with curved braces carrying the eaves across the recess. */
const buildWealden = keepColours((lot: Lot): void => {
  const p = pen(lot, 0);
  p.yard('#79a24c');
  const plaster = p.pick(['#f1e3c2', '#f0cf9a', '#e9b9a0']), oak = '#5a3d2a', tile = '#9a5a44';
  const a = -0.42, b = 0.42, v0 = -0.36, vh = 0.01, vg = 0.075, vj = 0.12, wt = 0.262;
  p.box(a - 0.01, v0 - 0.01, b + 0.01, vg + 0.01, 0, 0.018, '#8f887a');
  p.box(a, v0, b, vh, 0.018, wt - 0.018, plaster);
  for (const [x0, x1] of [[a, -0.15], [0.15, b]] as const) {
    p.box(x0, vh - 0.01, x1, vg, 0.018, 0.115, plaster);
    p.box(x0, vh - 0.01, x1, vj, 0.14, wt - 0.14, plaster);
    framing(p, 0, vj, x0, x1, 0.14, wt, 5, oak);
    framing(p, 0, vg, x0, x1, 0.018, 0.13, 5, oak, false);
    p.box(x0 - 0.004, vh - 0.016, x1 + 0.004, vj + 0.004, 0.128, 0.013, oak);
    p.pane(0, vj, (x0 + x1) / 2, 0.12, 0.178, 0.05, oak);
    p.pane(0, vg, (x0 + x1) / 2 + 0.05, 0.08, 0.04, 0.04, oak);
  }
  // the open hall between them: one tall window, braces from the jettied ends up to the flying eaves plate
  framing(p, 0, vh, -0.15, 0.15, 0.018, wt, 4, oak, false);
  p.pane(0, vh, 0.055, 0.13, 0.04, 0.15, oak);
  framing(p, 1, -0.15, vh, vj, 0.14, wt, 1, oak, false);
  p.box(-0.15, vj - 0.016, 0.15, vj, wt - 0.016, 0.016, oak);
  for (const g of [-1, 1]) p.strut([g * 0.148, 0.19, vj - 0.008], [g * 0.07, wt - 0.01, vj - 0.008], 0.007, oak);
  framing(p, 1, b, v0, vh, 0.018, wt, 6, oak);
  framing(p, 1, b, vh, vj, 0.14, wt, 2, oak, false);
  p.pane(1, b, -0.24, 0.1, 0.178, 0.048, oak);
  p.pane(1, b, -0.09, 0.09, 0.05, 0.045, oak);
  const rise = 0.14, rf = p.roof(a, v0, b, vj, wt, rise, tile, { kind: 'hip', ridgeU: true, ov: 0.012, trim: '#d0a078' });
  rf.lay(0.3, 0.46, 0.2, 0.42, '#a5614a');
  rf.lay(0.56, 0.66, 0.5, 0.7, '#8a4d3a');
  // smoke gablets: a small louvred gable where each hip meets the ridge
  const vm = (v0 + vj) / 2, run = ((vj - v0) / 2) * (p.kv / p.ku), yr = wt + rise + 0.016, k = 0.34;
  for (const g of [-1, 1]) {
    const ur = (g > 0 ? b : a) - g * run, ue = ur + g * run * k, hv = ((vj - v0) / 2) * k, yl = yr - rise * k;
    const A: P3 = [ue, yl, vm + hv], B: P3 = [ue, yl, vm - hv], T: P3 = [ue, yr, vm], Q: P3 = [ur, yr, vm];
    if (g > 0) p.tri(A, B, T, '#4a3428');
    else p.tri(B, A, T, '#4a3428');
    if (g > 0) p.tri(A, T, Q, tile);
    else p.tri(Q, T, A, tile);
    if (g > 0) p.tri(B, Q, T, tile);
    else p.tri(Q, B, T, tile);
    p.strut(A, T, 0.0035, '#7c4636');
    p.strut(B, T, 0.0035, '#7c4636');
  }
  p.stack(-0.17, -0.15, 0.32, 0.16, '#a4523c', 0.05);
  p.entry(vh, -0.08, '#4a3324', 0.016);
  p.pave(-0.12, vg + 0.012, -0.04, 0.47, '#c9b48a');
  p.hedge(-0.45, 0.38, -0.2, 0.42, 0.045);
  p.hedge(0, 0.38, 0.45, 0.42, 0.045);
  p.beds(0.08, 0.18, 0.42, 0.33, 3);
  p.shrubs(-0.42, 0.18, -0.2, 0.2, 5, '#c85a72');
  p.trees([[-0.4, 0.3, 0.45], [0.42, -0.42, 0.4]]);
});

/** 1. Dartmoor longhouse: one long granite range under thatch, people uphill and cattle in the lower byre, one shared cross-passage with a porch. */
const buildDartmoorLonghouse = keepColours((lot: Lot): void => {
  const p = pen(lot, 1);
  p.yard('#7f9a4a');
  const gran = '#a39b8c', thatch = '#a8946a';
  p.pave(-0.1, 0.02, 0.47, 0.34, '#b5a07a');
  p.box(-0.45, -0.32, 0.02, 0.02, 0, 0.155, gran);
  p.box(0.02, -0.3, 0.45, -0.005, 0, 0.13, shade(rgb(gran), 0.92));
  // one long range: the byre thatch starts inside the house and runs out of its gable, hipped only at the far end
  p.roof(-0.45, -0.32, 0.02, 0.02, 0.155, 0.17, thatch, { ridgeU: true, ov: 0.018, wall: shade(rgb(thatch), 0.8), trim: '#978460' });
  p.roof(-0.2, -0.3, 0.45, -0.005, 0.13, 0.168, shade(rgb(thatch), 0.94), { kind: 'hip', ridgeU: true, ov: 0.016, trim: '#7f6e4a' });
  for (const u of [-0.36, -0.21]) {
    p.pane(0, 0.02, u, 0.075, 0.03, 0.036, '#d9d2c0');
    p.pane(0, 0.02, u, 0.065, 0.1, 0.032, '#d9d2c0');
  }
  // porch over the cross-passage
  p.box(-0.1, 0.02, 0.03, 0.12, 0, 0.1, shade(rgb(gran), 1.08));
  p.roof(-0.1, 0.02, 0.03, 0.12, 0.1, 0.075, thatch, { ridgeU: false, ov: 0.018, wall: gran });
  p.arch(0, 0.12, -0.035, 0.062, 0, 0.075, '#3f3128');
  p.lantern(0.02, 0.135, 0.07);
  // byre: wide low door, slit vents, dung channel
  p.panel(0, -0.005, 0.14, 0.22, 0, 0.074, '#6b4a30');
  for (const u of [0.28, 0.34, 0.4]) p.panel(0, -0.005, u - 0.007, u + 0.007, 0.035, 0.08, '#38302a');
  p.panel(1, 0.45, -0.18, -0.12, 0.05, 0.085, '#38302a');
  p.stack(-0.4, -0.15, 0.2, 0.17, '#938b7d', 0.056);
  p.stack(-0.04, -0.15, 0.27, 0.12, '#938b7d', 0.052);
  // granite yard walls, hay, trough
  p.fence(0.47, 0.03, 0.47, 0.35, 0.045, '#8f887a', 0.022);
  p.fence(0.1, 0.35, 0.47, 0.35, 0.045, '#8f887a', 0.022);
  p.fence(-0.47, 0.44, -0.09, 0.44, 0.045, '#8f887a', 0.022);
  p.fence(0.02, 0.44, 0.47, 0.44, 0.045, '#8f887a', 0.022);
  p.cyl(0.36, 0.22, 0, 0.055, 0.06, '#d3ad52', 0.05, '#b98f3c', 9);
  p.cyl(0.36, 0.22, 0.06, 0.06, 0.06, '#c79f48', 0, undefined, 9);
  p.box(0.15, 0.26, 0.25, 0.29, 0, 0.022, '#8f887a', '#4a8fa8');
  p.pave(-0.07, 0.13, 0, 0.47, '#b5a07a');
  p.beds(-0.44, 0.2, -0.16, 0.38, 3);
  p.trees([[-0.41, -0.41, 0.5], [0.4, -0.4, 0.42]]);
});

/** Tall catenary earth shell: stacked rings narrowing to a small smoke opening, with raised ribs running unbroken from foot to crown. */
function earthShell(p: Pen, u: number, v: number, r: number, h: number, col: string): void {
  const n = 12, st = 7, q = (t: number): number => r * (1 - Math.pow(t, 2.1) * 0.9);
  for (let i = 0; i < st; i++) p.prism(ngon(n, q(i / st), undefined, u, v), (h * i) / st, (h * (i + 1)) / st, col, '#4a372a', ngon(n, q((i + 1) / st), undefined, u, v));
  p.cyl(u, v, h - 0.004, r * 0.14, 0.014, shade(rgb(col), 1.15), r * 0.14, '#3a2d24', 8);
  // ribs sit on the corners of the shell, so each one is a single straight groove line up the wall
  detail(p.f, () => {
    for (let i = 0; i < n; i++) {
      const a = Math.PI / n + (i / n) * Math.PI * 2, c = Math.cos(a), d = Math.sin(a);
      for (let k = 0; k < st - 1; k++) {
        const t0 = k / st, t1 = (k + 1.04) / st;
        p.strut([u + c * q(t0), h * t0, v + d * q(t0)], [u + c * q(t1), h * t1, v + d * q(t1)], 0.0085, shade(rgb(col), 1.16));
      }
    }
  });
}
/** 2. Musgum shell homestead (Far North Cameroon): tall earthen domes shaped like an upturned pot, ribbed outside so they can be climbed and re-plastered, set round a yard and joined by a wall. */
const buildMusgum = keepColours((lot: Lot): void => {
  const p = pen(lot, 2);
  p.yard('#c19a63');
  p.pave(-0.3, -0.24, 0.3, 0.3, '#d3b07a');
  const cl = ['#b9794a', '#c08655', '#ad6f43'];
  const huts: [number, number, number, number][] = [[-0.25, -0.24, 0.17, 0.42], [0.2, -0.28, 0.15, 0.36], [0.32, 0.06, 0.12, 0.28], [-0.35, 0.12, 0.105, 0.24]];
  huts.forEach(([u, v, r, h], i) => {
    earthShell(p, u, v, r, h, cl[i % 3]);
    // keyhole doorway in a round-topped moulding: narrow to the knee, wide at the shoulder
    const e = v + r + 0.012, md = shade(rgb(cl[i % 3]), 1.14);
    p.box(u - 0.045, v + r * 0.5, u + 0.045, e, 0, 0.082, md);
    p.vault(u - 0.045, v + r * 0.4, u + 0.045, e, 0.082, 0.05, md, md, 'v', 8);
    p.panel(0, e, u - 0.013, u + 0.013, 0.002, 0.06, '#2e2019', 0.006);
    p.arch(0, e, u, 0.056, 0.05, 0.068, '#2e2019', false, 0.007);
    p.lantern(u + 0.058, e + 0.01, 0.05);
  });
  const w = '#b57a4c';
  p.fence(-0.44, 0.24, -0.44, -0.38, 0.06, w, 0.02);
  p.fence(-0.44, -0.445, 0.44, -0.445, 0.06, w, 0.02);
  p.fence(0.445, -0.43, 0.445, 0.42, 0.06, w, 0.02);
  p.fence(-0.45, 0.43, -0.12, 0.43, 0.06, w, 0.02);
  p.fence(0.1, 0.43, 0.455, 0.43, 0.06, w, 0.02);
  // pots, hearth, granary
  p.cyl(-0.02, 0, 0, 0.055, 0.1, '#a8683f', 0.04, undefined, 10);
  p.cyl(-0.02, 0, 0.1, 0.068, 0.055, '#cfa957', 0, undefined, 10);
  detail(p.f, () => {
    for (let i = 0; i < 4; i++) p.cyl(-0.2 + i * 0.05, 0.3, 0, 0.018, 0.03, '#8f4f30', 0.01, '#4a3226', 7);
  });
  p.beds(0.16, 0.26, 0.4, 0.39, 2, ['#8aa84a', '#6f9a42'], '#9a7146');
  p.trees([[-0.36, 0.34, 0.5]]);
});

/** 3. Samoan fale afolau (long house): open oval house on a stone platform, ring of posts, high rounded thatch, woven blinds let down on the weather side. */
const buildFale = keepColours((lot: Lot): void => {
  const p = pen(lot, 3);
  p.yard('#6fae4c');
  const cv = -0.06, sand = '#e3cf9c';
  p.pave(-0.47, 0.3, 0.47, 0.475, sand);
  p.prism(ngon(20, 0.44, 0.32, 0, cv), 0, 0.03, '#76726c', '#a8a297');
  p.prism(ngon(20, 0.4, 0.28, 0, cv), 0.03, 0.055, '#8a857c', '#d9c69a');
  const R = ngon(18, 0.35, 0.235, 0, cv), y0 = 0.055, y1 = 0.18;
  R.forEach(([u, v], i) => {
    p.post(u, v, y0, y1 - y0, '#7a5434', 0.016);
    const [bu, bv] = R[(i + 1) % R.length];
    // woven blinds: fully down at the back, half down at the sides, open to the street
    const mid = (v + bv) / 2, drop = mid < cv - 0.12 ? 1 : mid < cv + 0.05 ? 0.45 : 0;
    if (drop > 0) {
      const lo = y1 - (y1 - y0) * drop, k = i % 2 ? '#d6b878' : '#c7a662';
      p.quad([u, lo, v], [bu, lo, bv], [bu, y1, bv], [u, y1, v], k);
      p.quad([bu, lo, bv], [u, lo, v], [u, y1, v], [bu, y1, bv], shade(rgb(k), 0.8));
    }
  });
  p.prism(ngon(20, 0.43, 0.3, 0, cv), y1, y1 + 0.02, '#8f6f3a', '#6b4a2c');
  const rf = '#b9954e', prof: [number, number, number][] = [[0.43, 0.3, 0], [0.36, 0.24, 0.1], [0.26, 0.15, 0.18], [0.16, 0.045, 0.235]];
  for (let i = 0; i < 3; i++) {
    const [a, b, h] = prof[i], [c, d, g] = prof[i + 1];
    p.prism(ngon(20, a, b, 0, cv), y1 + 0.02 + h, y1 + 0.02 + g, shade(rgb(rf), 0.94 + i * 0.07), '#8f6f3a', ngon(20, c, d, 0, cv));
  }
  // rounded crown and a low thatch ridge cap
  p.prism(ngon(20, 0.16, 0.045, 0, cv), y1 + 0.255, y1 + 0.268, shade(rgb(rf), 1.12), '#a5823f', ngon(20, 0.13, 0.024, 0, cv));
  p.vault(-0.13, cv - 0.024, 0.13, cv + 0.024, y1 + 0.266, 0.018, '#a5823f', '#a5823f', 'u', 6);
  // lanterns hang from the eave between the front posts, where they show from the street
  for (const u of [-0.24, -0.09, 0.09, 0.24, 0.34]) p.lantern(u, cv + 0.285 * Math.sqrt(1 - (u / 0.41) ** 2), y1 - 0.045);
  p.lantern(0.085, 0.265, 0.03);
  detail(p.f, () => {
    p.box(-0.12, cv - 0.02, 0.02, cv + 0.08, y0, 0.006, '#d98a4a');
    p.box(0.08, cv - 0.06, 0.18, cv + 0.03, y0, 0.006, '#c9b06a');
  });
  p.box(-0.06, 0.22, 0.06, 0.29, 0, 0.018, '#8a857c', '#b8b2a5');
  p.pave(-0.05, 0.29, 0.05, 0.47, '#d6c49a', 2);
  // coconut palms and taro
  for (const [u, v, h] of [[-0.42, 0.37, 0.3], [0.41, 0.36, 0.36], [0.43, -0.4, 0.33]] as const) palmTree(p, u, v, h);
  p.beds(-0.44, -0.45, 0.2, -0.38, 1, ['#3f8f45']);
  p.shrubs(0.16, 0.36, 0.3, 0.4, 4, '#d9486a');
  p.shrubs(-0.3, 0.38, -0.12, 0.38, 4, '#3f9a4a');
});
/** Palm with a leaning trunk and drooping fronds. */
export function palmTree(p: Pen, u: number, v: number, h: number): void {
  const q = 0.018;
  p.strut([u, 0, v], [u + q, h, v - q * 0.5], 0.006, '#9a7a52');
  const r = 0.055 * p.z;
  for (let i = 0; i < 7; i++) {
    const a = (i / 7) * Math.PI * 2 + u * 9, c = Math.cos(a), d = Math.sin(a), k = r / p.km;
    const T: P3 = [u + q, h + 0.004, v - q * 0.5], M: P3 = [T[0] + c * k * 0.6 - d * k * 0.2, h + 0.012, T[2] + d * k * 0.6 + c * k * 0.2];
    const N: P3 = [T[0] + c * k * 0.6 + d * k * 0.2, h + 0.012, T[2] + d * k * 0.6 - c * k * 0.2], E: P3 = [T[0] + c * k * 1.25, h - 0.03, T[2] + d * k * 1.25];
    const col = i % 2 ? '#4a9a3e' : '#5fae48';
    p.tri(T, M, N, col);
    p.tri(M, E, N, shade(rgb(col), 0.9));
  }
}

/** 4. Svaneti tower house (Georgian Caucasus): slender tapering stone defence tower with a machicolated crown beside the broad two-storey house (machub below, darbazi above). */
const buildSvanTower = keepColours((lot: Lot): void => {
  const p = pen(lot, 4);
  p.yard('#7d9c52');
  const st = '#9d9484', dk = '#5f6068';
  const tu = 0.2, tv = -0.22, slit = '#2e2924';
  const T: Pt2[] = ngon(4, 0.122, 0.122, tu, tv), T2 = ngon(4, 0.092, 0.092, tu, tv), C = ngon(4, 0.12, 0.12, tu, tv), hw = 0.12 * Math.SQRT1_2;
  p.prism(T, 0, 0.6, st, st, T2);
  p.prism(T2, 0.6, 0.625, shade(rgb(st), 0.8), st, C);
  p.prism(C, 0.625, 0.7, shade(rgb(st), 1.06), dk);
  p.roof(tu - hw, tv - hw, tu + hw, tv + hw, 0.7, 0.06, dk, { ridgeU: true, ov: 0.012, wall: st });
  p.arches(0, tv + hw + 0.001, tu - hw + 0.004, tu + hw - 0.004, 2, 0.635, 0.05, slit, 0.6);
  for (const v of [-0.05, 0, 0.05]) p.arch(1, tu + hw + 0.001, tv + v, 0.03, 0.635, 0.05, slit);
  for (const y of [0.2, 0.34, 0.48]) {
    const e = (0.122 - 0.05 * y) * Math.SQRT1_2;
    p.panel(0, tv + e, tu - 0.008, tu + 0.008, y, y + 0.045, slit, 0.012);
    p.panel(1, tu + e, tv - 0.008, tv + 0.008, y, y + 0.045, slit, 0.012);
  }
  // broad low-gabled house: machub below, darbazi above
  p.wall(-0.44, -0.3, 0.06, 0.1, 0, 2, '#aaa08e', { tr: '#7a6a55', dens: 6, h: 0.036, wf: 0.36, sides: FR, fh: 0.092 });
  p.roof(-0.44, -0.3, 0.06, 0.1, 0.196, 0.085, dk, { ridgeU: false, ov: 0.034, wall: '#aaa08e', trim: '#6a5a48' });
  p.balcony(0, -0.38, 0, 0.1, 0.098, 0.05, '#7a5636', '#8f6a44');
  p.entry(0.1, -0.12, '#5a3f2a');
  p.box(0.08, -0.06, 0.4, 0.14, 0, 0.085, '#958c7b');
  p.lean(0, 0.075, 0.405, 0.14, 0.03, 0.095, 0.075, dk);
  p.sheet(0.08, -0.06, 0.4, 0.14, 0.085, [0.05, 0.05, 0.002, 0.002], dk, '#958c7b', 0.012);
  p.panel(0, 0.14, 0.16, 0.24, 0, 0.058, '#5a3f2a');
  p.bounds(0.045, '#8b8375', -0.12, 0.16, 0.022);
  p.pave(-0.18, 0.1, -0.06, 0.47, '#b0a084');
  for (const [u, v] of [[0.2, 0.3], [0.31, 0.32], [0.25, 0.38]] as const) p.cyl(u, v, 0, 0.042, 0.075, '#cda84e', 0.006, undefined, 9);
  p.trees([[-0.38, 0.3, 0.5], [-0.41, -0.4, 0.55], [0.41, -0.41, 0.5]], true);
});

/** 5. Cappadocian cave house: rooms cut into soft tuff cones with a dressed-stone arcade built on the front. */
const buildCaveHouse = keepColours((lot: Lot): void => {
  const p = pen(lot, 5);
  p.yard('#d0b083');
  const tf = ['#dcb98c', '#e3c49a', '#d3a981'];
  const cones: [number, number, number, number, number][] = [[-0.24, -0.22, 0.2, 0.48, 0.05], [0.16, -0.26, 0.17, 0.36, 0.045], [0.34, -0.02, 0.12, 0.27, 0.035]];
  cones.forEach(([u, v, r, h, t], i) => {
    const n = 9, rot = 0.35 + i;
    const R0 = ngon(n, r, r, u, v, rot), R1 = ngon(n, r * 0.93, r * 0.93, u, v, rot), R2 = ngon(n, r * 0.5, r * 0.52, u - 0.01, v, rot), R3 = ngon(n, t, t, u - 0.015, v, rot);
    p.prism(R0, 0, 0.13, tf[i], tf[i], R1);
    p.prism(R1, 0.13, h * 0.66, shade(rgb(tf[i]), 1.05), tf[i], R2);
    p.prism(R2, h * 0.66, h, shade(rgb(tf[i]), 0.95), tf[i], R3);
    p.prism(ngon(7, t * 1.7, t * 1.5, u - 0.015, v, 0.2), h, h + 0.035, '#7d6654', '#8f7762', ngon(7, t * 0.9, t * 0.9, u - 0.01, v, 0.2));
    p.ringPanes(R1, 0.062, 0.036, 1, 0.24);
    // pigeon holes and an upper window on a carved ledge
    p.box(u - 0.05, v + r * 0.42, u + 0.05, v + r * 0.76, h * 0.42, 0.012, '#c49c70');
    p.box(u - 0.036, v + r * 0.3, u + 0.036, v + r * 0.7, h * 0.42 + 0.012, 0.062, shade(rgb(tf[i]), 1.1));
    p.arch(0, v + r * 0.7, u, 0.04, h * 0.42 + 0.018, 0.046, '#56748c', true);
  });
  // dressed stone front with an arcade and roof terrace
  p.box(-0.34, -0.06, 0.18, 0.1, 0, 0.13, '#e9cfa2', '#d9bd90');
  p.rim(-0.34, -0.06, 0.18, 0.1, 0.13, 0.022, '#f0dcb4');
  p.arches(0, 0.1, -0.33, 0.07, 4, 0.006, 0.09, '#6a4a34', 0.7);
  p.box(-0.345, 0.1, 0.185, 0.108, 0.106, 0.01, '#f3e2c0');
  p.entry(0.1, 0.12, '#3f7f8a');
  p.lantern(-0.13, 0.115, 0.098);
  p.parasol(-0.2, 0.02, '#c4503a', 0.13);
  p.parasol(0.05, 0.02, '#3f7f8a', 0.13);
  p.pave(-0.36, 0.11, 0.22, 0.3, '#c49f72');
  p.pave(0.08, 0.3, 0.16, 0.47, '#c49f72');
  p.beds(-0.42, 0.33, 0.02, 0.44, 2, ['#6f9a42', '#8a5a78'], '#b58a5e');
  p.trees([[0.36, 0.3, 0.5], [0.3, 0.41, 0.4], [-0.42, 0.16, 0.42]]);
  p.fence(-0.465, 0.462, 0.05, 0.462, 0.035, '#bf9d74', 0.02);
  p.fence(0.19, 0.462, 0.465, 0.462, 0.035, '#bf9d74', 0.02);
});

/** 6. Takienta (Koutammakou, Togo / Benin, Batammariba builders): a two-storey earthen tower house, round rooms joined by walls round a roof terrace, thatched granary tops. */
const buildTakienta = keepColours((lot: Lot): void => {
  const p = pen(lot, 6);
  p.yard('#bf9660');
  p.pave(-0.4, -0.1, 0.4, 0.46, '#cfa873');
  const mud = '#b06f48', lt = '#c38259', cv = -0.12;
  p.prism(ngon(12, 0.3, 0.25, 0, cv), 0, 0.17, mud, '#c9925f');
  const rooms: [number, number, number, number, number][] = [
    [-0.27, cv + 0.13, 0.1, 0.24, 1], [0.27, cv + 0.13, 0.1, 0.24, 1], [-0.32, cv - 0.1, 0.09, 0.2, 0], [0.32, cv - 0.1, 0.09, 0.2, 0], [0, cv - 0.24, 0.11, 0.25, 1],
  ];
  rooms.forEach(([u, v, r, h, cap], i) => {
    const k = i % 2 ? lt : mud;
    if (cap) {
      // granary: a short round base swelling into an almost spherical store under its thatch
      const pr: [number, number][] = [[0, 0.9], [0.3, 0.88], [0.45, 1.1], [0.64, 1.2], [0.84, 1.1], [1, 0.84]];
      for (let q = 0; q < pr.length - 1; q++) p.cyl(u, v, h * pr[q][0], r * pr[q][1], h * (pr[q + 1][0] - pr[q][0]), k, r * pr[q + 1][1], undefined, 12);
      p.cyl(u, v, h - 0.012, r * 1.22, 0.13, '#c6a052', 0, undefined, 12);
      p.cyl(u, v, h + 0.1, 0.012, 0.03, '#9b7b3c', 0.006, undefined, 6);
    } else {
      p.cyl(u, v, 0, r, h, k, r * 0.92, '#c9925f', 12);
      p.cyl(u, v, h, r * 0.98, 0.014, lt, r * 0.98, '#8f5a38', 12);
    }
  });
  // front wall and doorway between the two towers, terrace parapet
  p.box(-0.19, cv + 0.12, 0.19, cv + 0.24, 0, 0.18, lt, '#c9925f');
  p.arch(0, cv + 0.24, 0, 0.075, 0, 0.1, '#33241c');
  for (const u of [-0.11, 0.11]) p.pane(0, cv + 0.24, u, 0.022, 0.11, 0.026, '#dba67c', 0.006, rgb('#3a271c'));
  p.box(-0.19, cv + 0.22, 0.19, cv + 0.242, 0.18, 0.02, '#d39a6c');
  detail(p.f, () => {
    for (let k = 0; k < 5; k++) p.panel(0, cv + 0.24, -0.18, -0.055, 0.02 + k * 0.016, 0.024 + k * 0.016, '#96583a', 0.005);
    for (let k = 0; k < 5; k++) p.panel(0, cv + 0.24, 0.055, 0.18, 0.02 + k * 0.016, 0.024 + k * 0.016, '#96583a', 0.005);
  });
  p.lantern(0.055, cv + 0.256, 0.075);
  // notched-log ladder and terrace granary
  p.strut([0.19, 0, cv + 0.33], [0.13, 0.19, cv + 0.25], 0.009, '#d9b27a');
  p.cyl(0.07, cv - 0.02, 0.17, 0.04, 0.03, lt, 0.058, undefined, 10);
  p.cyl(0.07, cv - 0.02, 0.2, 0.058, 0.03, lt, 0.044, undefined, 10);
  p.cyl(0.07, cv - 0.02, 0.23, 0.07, 0.065, '#d3ad5e', 0, undefined, 10);
  // baobab, millet plots
  p.cyl(-0.33, 0.32, 0, 0.042, 0.13, '#9c8468', 0.03, undefined, 9);
  for (const [du, dv, y] of [[-0.05, 0, 0.12], [0.05, 0.02, 0.125], [0, -0.05, 0.14]] as const) p.dome(-0.33 + du, 0.32 + dv, y, 0.065, 0.055, '#5f9440', 8, 3);
  p.beds(0.14, 0.24, 0.44, 0.44, 4, ['#c9b04a', '#94a844'], '#a87c4c');
  p.trees([[0.42, -0.42, 0.42]]);
});

// ============================================================================
// HOUSES, AGE II (7)
// ============================================================================

/** 7. English tower mill turned into a home: tapering brick tower, white boat-shaped cap, four sails, a timber stage and a low granary wing. */
const buildTowerMill = keepColours((lot: Lot): void => {
  const p = pen(lot, 7);
  p.yard('#79ab4e');
  const br = p.pick(['#b0583f', '#e9dfc8', '#4f5560']), u = -0.12, v = -0.14;
  p.prism(ngon(12, 0.2, 0.2, u, v), 0, 0.46, br, br, ngon(12, 0.13, 0.13, u, v));
  for (const y of [0.05, 0.16, 0.26, 0.35]) p.ringPanes(ngon(12, 0.2 - y * 0.15, undefined, u, v), y, 0.042, 1, 0.42, (i) => (i + Math.round(y * 20)) % 3 !== 0);
  // reefing stage
  p.cyl(u, v, 0.135, 0.26, 0.012, '#8a6442', 0.26, '#a87c50', 16);
  detail(p.f, () => {
    ngon(16, 0.255, undefined, u, v).forEach(([a, b], i, R) => {
      p.post(a, b, 0.147, 0.034, '#f0ead8', 0.006);
      const n = R[(i + 1) % 16];
      p.strut([a, 0.18, b], [n[0], 0.18, n[1]], 0.0028, '#f0ead8');
      if (i % 2) p.strut([u + (a - u) * 0.7, 0.06, v + (b - v) * 0.7], [a, 0.135, b], 0.004, '#8a6442');
    });
  });
  // cap, windshaft and sails
  p.cyl(u, v, 0.46, 0.145, 0.02, '#f0ead8', 0.145, undefined, 12);
  p.dome(u, v, 0.48, 0.135, 0.11, '#f3eee0', 12, 4);
  const hv = v + 0.17, hy = 0.49;
  p.strut([u, hy, v + 0.05], [u, hy, hv + 0.02], 0.011, '#3f3a36');
  const R = 0.31;
  for (let i = 0; i < 4; i++) {
    const a = Math.PI * (0.2 + i * 0.5), c = Math.cos(a) * R, d = Math.sin(a) * R;
    const nx = (-Math.sin(a) * 0.075), ny = Math.cos(a) * 0.075;
    p.strut([u, hy, hv], [u + c, hy + d, hv], 0.006, '#5a4636');
    const A: P3 = [u + c * 0.25, hy + d * 0.25, hv + 0.004], B: P3 = [u + c, hy + d, hv + 0.004];
    const C: P3 = [B[0] + nx, B[1] + ny, hv + 0.012], D: P3 = [A[0] + nx, A[1] + ny, hv + 0.012];
    p.quad(A, B, C, D, '#f4efe2');
    p.quad(D, C, B, A, '#d9d2c0');
    detail(p.f, () => {
      for (let k = 1; k < 6; k++) {
        const t = k / 6, e: P3 = [A[0] + (B[0] - A[0]) * t, A[1] + (B[1] - A[1]) * t, hv + 0.01];
        p.strut(e, [e[0] + nx, e[1] + ny, hv + 0.018], 0.0025, '#6a5442');
      }
    });
  }
  // granary wing, glazed link
  p.wall(0.1, -0.3, 0.44, -0.02, 0, 1, '#a8553c', { tr: '#efe6d2', sides: FRB, dens: 7 });
  const rf = p.roof(0.1, -0.3, 0.44, -0.02, 0.117, 0.12, '#5f6672', { ridgeU: true, wall: '#a8553c', trim: '#efe6d2' });
  rf.lay(0.2, 0.32, 0.35, 0.7, '#7fa6bd');
  rf.lay(0.6, 0.72, 0.35, 0.7, '#7fa6bd');
  p.entry(-0.02, 0.18, '#2f6f8a');
  p.pave(0.13, -0.02, 0.23, 0.47, '#d3bd92');
  p.bounds(0.036, '#efe9da', 0.18, 0.16);
  p.car(0.35, 0.3, false);
  p.pave(0.29, 0.14, 0.41, 0.46, '#b8a888');
  p.beds(-0.43, 0.2, -0.1, 0.42, 4, ['#d9b23a', '#5f9a45', '#c8506a']);
  p.trees([[0.41, 0.06, 0.4], [-0.42, -0.4, 0.5]]);
});

/** 8. Tudor Revival suburb house (1920s-30s Britain and North America): brick below, dark half-timber above, one tall street gable with a swept eave, clustered chimneys. */
const buildTudorRevival = keepColours((lot: Lot): void => {
  const p = pen(lot, 8);
  p.yard('#6da347');
  const br = '#a4553e', pl = '#efdfc0', ok = '#4c382c', rf = '#7d5344';
  p.wall(-0.42, -0.34, 0.3, 0.02, 0, 1, br, { tr: '#e3d5b8', sides: [1, 2, 3] });
  p.box(-0.42, -0.34, 0.3, 0.02, 0.117, 0.09, pl);
  framing(p, 1, 0.3, -0.34, 0.02, 0.117, 0.207, 6, ok);
  p.win(-0.42, -0.34, 0.3, 0.02, [1, 2], [0.145], { tr: ok, h: 0.042 });
  p.roof(-0.42, -0.34, 0.3, 0.02, 0.207, 0.19, rf, { ridgeU: true, wall: pl, trim: ok, ov: 0.026 });
  // main street gable, deeper than the range behind it
  p.box(-0.36, -0.14, -0.04, 0.14, 0, 0.117, br);
  p.box(-0.365, -0.14, -0.035, 0.15, 0.117, 0.09, pl);
  framing(p, 0, 0.15, -0.365, -0.035, 0.117, 0.207, 6, ok);
  p.roof(-0.365, -0.14, -0.035, 0.15, 0.207, 0.26, rf, { ridgeU: false, wall: pl, trim: ok, ov: 0.022 });
  detail(p.f, () => {
    for (const [a, b, y] of [[-0.3, -0.1, 0.265], [-0.26, -0.14, 0.33]] as const) p.panel(0, 0.15, a, b, y, y + 0.009, ok, 0.003);
    p.panel(0, 0.15, -0.206, -0.194, 0.21, 0.45, ok, 0.0055);
  });
  p.pane(0, 0.15, -0.2, 0.15, 0.142, 0.048, ok, 0.007);
  p.pane(0, 0.15, -0.2, 0.05, 0.275, 0.045, ok, 0.007);
  p.box(-0.3, 0.14, -0.1, 0.17, 0, 0.085, '#e3d5b8', rf);
  p.pane(0, 0.17, -0.2, 0.17, 0.028, 0.046, '#e3d5b8');
  // small second gable, arched stone porch, garage
  p.box(0.02, -0.1, 0.18, 0.08, 0, 0.13, '#d8c49c');
  p.roof(0.02, -0.1, 0.18, 0.08, 0.13, 0.16, rf, { ridgeU: false, wall: '#d8c49c', trim: ok, ov: 0.018 });
  p.arch(0, 0.08, 0.1, 0.075, 0, 0.1, '#5a3a26');
  p.lantern(0.155, 0.096, 0.08);
  p.box(0.3, -0.3, 0.455, -0.04, 0, 0.095, br);
  p.roof(0.3, -0.3, 0.455, -0.04, 0.095, 0.1, rf, { ridgeU: false, wall: pl, trim: ok, ov: 0.018 });
  p.panel(0, -0.04, 0.325, 0.43, 0, 0.072, '#3f5a4a');
  for (const d of [0, 0.05]) p.stack(-0.03 + d, -0.2, 0.3, 0.22, '#96493a', 0.034);
  p.pave(0.32, -0.04, 0.44, 0.47, '#b3a48a');
  p.pave(0.06, 0.08, 0.14, 0.47, '#c9a585');
  p.car(0.38, 0.12, false, 1);
  p.hedge(-0.46, 0.42, 0.03, 0.455, 0.04);
  p.hedge(0.17, 0.42, 0.29, 0.455, 0.04);
  p.shrubs(-0.38, 0.2, -0.06, 0.2, 7, '#c9506a');
  p.trees([[-0.38, 0.33, 0.5], [-0.1, 0.33, 0.36], [-0.43, -0.42, 0.5]]);
});

/** 9. Former village chapel as a home: tall lancet windows and buttresses kept, a dark modern dormer box, rooflights and a glazed kitchen added. */
const buildChapelHouse = keepColours((lot: Lot): void => {
  const p = pen(lot, 9);
  p.yard('#74a34c');
  const st = p.pick(['#cdb489', '#b9a58a', '#b5644a']), pale = '#efe4cb', sl = '#5a6774';
  p.box(-0.36, -0.42, -0.02, 0.18, 0, 0.21, st);
  const rf = p.roof(-0.36, -0.42, -0.02, 0.18, 0.21, 0.24, sl, { ridgeU: false, wall: st, trim: pale, ov: 0.018 });
  rf.lay(0.62, 0.74, 0.3, 0.6, '#8db4c8');
  rf.lay(0.8, 0.92, 0.3, 0.6, '#8db4c8');
  for (let i = 0; i < 5; i++) {
    const v = -0.36 + i * 0.12;
    p.box(-0.02, v - 0.016, 0.014, v + 0.016, 0, 0.16, shade(rgb(st), 1.08));
    if (i < 4) p.arch(1, -0.02, v + 0.06, 0.05, 0.045, 0.135, '#4f6f88', true);
  }
  // west front: triple lancet, door, open bellcote with no bell
  for (const [u, h] of [[-0.255, 0.13], [-0.19, 0.17], [-0.125, 0.13]] as const) p.arch(0, 0.18, u, 0.042, 0.13, h, '#4f6f88', true);
  p.box(-0.25, 0.18, -0.13, 0.25, 0, 0.1, st);
  p.roof(-0.25, 0.18, -0.13, 0.25, 0.1, 0.07, sl, { ridgeU: false, wall: st, trim: pale, ov: 0.012 });
  p.arch(0, 0.25, -0.19, 0.062, 0, 0.088, '#c0452f');
  p.lantern(-0.145, 0.266, 0.07);
  for (const g of [-1, 1]) p.box(-0.19 + g * 0.032 - 0.01, 0.13, -0.19 + g * 0.032 + 0.01, 0.175, 0.43, 0.09, pale);
  p.roof(-0.235, 0.13, -0.145, 0.175, 0.52, 0.055, sl, { ridgeU: false, wall: pale, ov: 0.008 });
  // new zinc dormer box and glazed side kitchen
  p.box(-0.14, -0.06, 0.02, 0.08, 0.235, 0.11, '#3f4a55', '#7a858e');
  p.pane(1, 0.02, 0.01, 0.11, 0.255, 0.07, null);
  p.box(0.014, -0.34, 0.34, -0.04, 0, 0.012, '#c9bda4');
  p.box(0.014, -0.34, 0.32, -0.06, 0.012, 0.09, '#5f8299', '#e3ddcf');
  p.win(0.014, -0.34, 0.32, -0.06, FR, [0.02], { h: 0.072, wf: 0.88, dens: 9, tr: '#3f4a55' });
  p.box(0.01, -0.35, 0.335, -0.045, 0.102, 0.012, '#3f4a55', '#8fae62');
  p.pave(0.03, -0.03, 0.36, 0.14, '#cbb894');
  p.parasol(0.14, 0.05, '#d9a03a');
  p.parasol(0.27, 0.06, '#c0452f');
  p.pave(-0.23, 0.25, -0.15, 0.47, '#cbb894');
  p.fence(-0.465, 0.46, -0.25, 0.46, 0.05, st, 0.022);
  p.fence(-0.13, 0.46, 0.465, 0.46, 0.05, st, 0.022);
  p.fence(0.46, -0.46, 0.46, 0.44, 0.05, st, 0.022);
  p.beds(0.08, 0.22, 0.4, 0.4, 3, ['#6fa84a', '#c25a86', '#d9b23a']);
  p.trees([[0.4, -0.38, 0.55], [-0.4, 0.34, 0.45]], true);
});

/** 10. Railway-carriage bungalow (English south coast, 1910s-30s): two retired wooden carriages side by side with a tin-roofed living room between them. */
const buildCarriageBungalow = keepColours((lot: Lot): void => {
  const p = pen(lot, 10);
  p.yard('#a8b766');
  p.pave(-0.47, 0.24, 0.47, 0.475, '#e0c892');
  const cars: [number, string][] = [[-0.3, '#8f3338'], [0.3, '#2f6650']];
  for (const [u, col] of cars) {
    const a = u - 0.095, b = u + 0.095, v0 = -0.42, v1 = 0.18;
    for (const v of [-0.34, -0.2, -0.04, 0.1]) p.box(a + 0.01, v - 0.02, b - 0.01, v + 0.02, 0, 0.03, '#5a4636');
    p.box(a, v0, b, v1, 0.03, 0.062, col);
    p.box(a, v0, b, v1, 0.092, 0.058, '#f0e2bd');
    p.box(a - 0.0012, v0 - 0.0012, b + 0.0012, v1 + 0.0012, 0.0865, 0.008, '#d9a83a');
    p.vault(a - 0.006, v0 - 0.008, b + 0.006, v1 + 0.008, 0.15, 0.042, '#b9bdbb', col, 'v', 8);
    p.win(a, v0, b, v1, [1, 3], [0.1], { dens: 13, h: 0.036, wf: 0.66, tr: col });
    for (const du of [-0.045, 0.045]) p.pane(0, v1, u + du, 0.05, 0.1, 0.036, col);
    detail(p.f, () => {
      for (let i = 0; i < 5; i++) p.panel(1, b, v0 + 0.06 + i * 0.12 - 0.002, v0 + 0.06 + i * 0.12 + 0.002, 0.036, 0.146, '#4a2a26', 0.003);
      for (let i = 0; i < 3; i++) p.cyl(u, v0 + 0.12 + i * 0.18, 0.188, 0.016, 0.02, '#8f9694', 0.012, undefined, 7);
    });
  }
  // living room between the carriages under a corrugated roof
  p.wall(-0.205, -0.34, 0.205, 0.1, 0, 1, '#e8efe6', { sides: [0, 2], tr: '#2f6650', dens: 7, h: 0.06 });
  p.roof(-0.205, -0.34, 0.205, 0.1, 0.16, 0.13, '#c0563c', { ridgeU: false, wall: '#e8efe6', trim: '#f4efe0', ov: 0.012 });
  p.box(-0.2, -0.34, 0.2, 0.1, 0.117, 0.043, '#e8efe6');
  p.porch(0, -0.2, 0.2, 0.1, 0.11, 0.03, 0.09, '#c0563c', '#f4efe0', 4, '#a87c50');
  p.entry(0.1, 0, '#2f6fa0', 0.03);
  p.stack(-0.09, -0.24, 0.24, 0.11, '#a4523c', 0.04);
  p.bounds(0.034, '#f4efe0', 0, 0.12);
  p.pave(-0.045, 0.2, 0.045, 0.47, '#cfae74', 2);
  p.shrubs(-0.4, 0.3, -0.1, 0.3, 6, '#d86a8a');
  p.shrubs(0.12, 0.3, 0.4, 0.3, 6, '#e0b23a');
  p.laundry(0.16, 0.4, 0.4);
  // upturned dinghy
  p.vault(-0.36, 0.36, -0.16, 0.42, 0, 0.034, '#3f7fb0', '#2f5f8a', 'u', 6);
});

/** 11. Water-tower house (Thorpeness-style folly, Suffolk, 1920s): a red-boarded cottage standing on top of a tall dark timber tower that hides the village tank frame. */
const buildWaterTowerHouse = keepColours((lot: Lot): void => {
  const p = pen(lot, 11);
  p.yard('#6fa04a');
  const dk = '#4a4f52', rd = p.pick(['#b8433a', '#c9803a', '#3f7a8c']), wh = '#f2ebda';
  p.prism(ngon(4, 0.2, 0.2, 0, -0.12), 0, 0.5, dk, dk, ngon(4, 0.165, 0.165, 0, -0.12));
  detail(p.f, () => {
    for (let k = 1; k < 9; k++) {
      const r = (0.2 - 0.035 * (k / 9.6)) * Math.SQRT1_2 + 0.002;
      p.box(-r, -0.12 - r, r, -0.12 + r, k * 0.052, 0.003, '#6a7074');
    }
  });
  for (const y of [0.13, 0.25, 0.37]) {
    p.pane(0, 0.02 - y * 0.05, 0, 0.05, y, 0.05, wh, 0.012);
    p.pane(1, 0.141 - y * 0.05, -0.12, 0.05, y, 0.05, wh, 0.012);
  }
  // the cottage in the sky
  const y = 0.5;
  p.box(-0.2, -0.3, 0.2, 0.06, y, 0.02, wh);
  for (const g of [-1, 1]) {
    p.strut([g * 0.11, y - 0.09, 0.0], [g * 0.18, y, 0.05], 0.007, wh);
    p.strut([0.12, y - 0.09, -0.12 + g * 0.1], [0.19, y, -0.12 + g * 0.15], 0.007, wh);
  }
  p.wall(-0.19, -0.29, 0.19, 0.05, y + 0.02, 1, rd, { tr: wh, dens: 9, h: 0.05, sides: [0, 1, 2, 3] });
  p.roof(-0.19, -0.29, 0.19, 0.05, y + 0.137, 0.17, '#8a4a38', { ridgeU: true, wall: rd, trim: wh, ov: 0.028, dormers: 2 });
  p.stack(-0.12, -0.18, y + 0.22, 0.14, '#a4523c', 0.04);
  // entrance lodge wrapped round the foot
  p.wall(-0.34, -0.06, -0.12, 0.16, 0, 1, rd, { tr: wh, sides: [0, 3], dens: 8 });
  p.roof(-0.34, -0.06, -0.12, 0.16, 0.117, 0.09, '#8a4a38', { ridgeU: true, wall: rd, trim: wh });
  p.wall(0.12, -0.32, 0.36, -0.04, 0, 1, rd, { tr: wh, sides: FRB, dens: 8 });
  p.roof(0.12, -0.32, 0.36, -0.04, 0.117, 0.1, '#8a4a38', { ridgeU: false, wall: rd, trim: wh });
  p.entry(0.022, 0, '#f0c24a');
  p.pave(-0.05, 0.03, 0.05, 0.47, '#cbb48a');
  p.water(0.14, 0.12, 0.4, 0.34, '#9aa86a');
  p.box(0.24, 0.32, 0.29, 0.42, 0.006, 0.014, '#a87c50');
  p.bounds(0.034, wh, 0, 0.13);
  p.shrubs(-0.4, 0.26, -0.1, 0.26, 7, '#8a6ac0');
  p.trees([[-0.4, 0.36, 0.45], [-0.38, -0.36, 0.55], [0.41, -0.4, 0.5]]);
});

/** 12. Chiloé palafito (Castro, southern Chile): alerce-shingled house on hardwood piles over the tide, bright paint, rounded and pointed shingle courses, boat tied up below. */
const buildPalafito = keepColours((lot: Lot): void => {
  const p = pen(lot, 12);
  p.yard('#8a9a5a');
  const col = p.pick(['#e08a2e', '#2f8f8a', '#c8453a', '#e0b030']), wh = '#f4ecd8', wd = '#6f5a48';
  p.pave(-0.478, -0.478, 0.478, 0.1, '#7d7462');
  p.water(-0.478, -0.478, 0.478, 0.08, null, '#3f8298');
  const y = 0.12, v0 = -0.4, v1 = 0.2;
  for (const u of [-0.25, -0.08, 0.09, 0.26]) for (const v of [-0.38, -0.2, -0.02, 0.17]) p.post(u, v, 0, y, '#7a634c', 0.018);
  for (const v of [-0.38, 0.17]) p.strut([-0.25, 0.01, v], [0.26, y - 0.005, v], 0.005, '#6a5442');
  p.box(-0.3, v0 - 0.05, 0.31, v1 + 0.02, y, 0.016, wd, '#9a7c5c');
  const top = p.wall(-0.27, v0, 0.28, v1, y + 0.016, 2, col, { tr: wh, dens: 6.5, h: 0.052, fh: 0.1 });
  detail(p.f, () => {
    for (let k = 0; k < 11; k++) {
      const q = y + 0.02 + k * 0.019;
      p.panel(1, 0.28, v0 + 0.004, v1 - 0.004, q, q + 0.0035, shade(rgb(col), 0.72), 0.0024);
      p.panel(0, v1, -0.266, 0.276, q, q + 0.0035, shade(rgb(col), 0.72), 0.0024);
    }
  });
  p.box(-0.276, v0 - 0.004, 0.286, v1 + 0.006, y + 0.116, 0.01, wh);
  p.roof(-0.27, v0, 0.28, v1, top, 0.17, '#7f8c92', { ridgeU: false, wall: col, trim: wh, ov: 0.026 });
  p.pane(0, v1, 0.005, 0.07, top + 0.04, 0.055, wh);
  // glazed bay over the entrance, footbridge from the street
  p.box(-0.08, v1, 0.09, v1 + 0.055, y + 0.118, 0.085, wh, '#7f8c92');
  p.pane(0, v1 + 0.055, 0.005, 0.14, y + 0.138, 0.048);
  p.box(-0.055, v1 + 0.02, 0.065, 0.455, y - 0.004, 0.016, wd, '#a88a66');
  for (const v of [0.3, 0.44]) for (const u of [-0.045, 0.055]) p.post(u, v, 0, y - 0.004, '#7a634c', 0.016);
  for (let k = 0; k < 4; k++) p.box(-0.045, 0.452, 0.055, 0.474 - k * 0.005, k * 0.028, 0.028, wd, '#a88a66');
  p.entry(v1, 0.005, '#3a5a7a', y + 0.016);
  for (const u of [-0.052, 0.062]) p.box(u - 0.004, v1 + 0.06, u + 0.004, 0.45, y + 0.012, 0.03, wh);
  p.stack(0.16, -0.24, top + 0.05, 0.13, '#8f8f8c', 0.03, '#5a5f62');
  // fishing boat and seaward landing
  p.prism([[0.45, -0.1], [0.43, -0.32], [0.35, -0.32], [0.33, -0.1], [0.39, 0]], 0.006, 0.035, '#e8c23a', '#7a5a3c');
  p.box(0.36, -0.28, 0.42, -0.2, 0.03, 0.04, wh, '#c8453a');
  p.post(0.39, -0.13, 0.03, 0.12, '#8a6a4a', 0.008);
  p.shrubs(-0.42, 0.18, -0.36, 0.42, 5, '#c23a5a');
  p.beds(0.14, 0.26, 0.42, 0.42, 3);
  p.trees([[-0.4, 0.3, 0.45], [-0.2, 0.38, 0.4]]);
});

/** 13. Quonset hut home (1940s surplus steel huts turned into houses): two ribbed half-cylinders in a T with timber end walls. */
const buildQuonset = keepColours((lot: Lot): void => {
  const p = pen(lot, 13);
  p.yard('#8aab55');
  const st = p.pick(['#aab6ba', '#8fae9c', '#c9b98f']), wd = '#b9683a';
  p.box(-0.45, -0.33, 0.45, 0.03, 0, 0.014, '#b8b0a0');
  p.vault(-0.44, -0.32, 0.44, 0.02, 0.014, 0.2, st, wd, 'u', 12);
  p.box(-0.17, 0, 0.13, 0.26, 0, 0.014, '#b8b0a0');
  p.vault(-0.16, -0.14, 0.12, 0.25, 0.014, 0.165, shade(rgb(st), 1.05), wd, 'v', 12);
  detail(p.f, () => {
    // raised hoops
    for (let i = 0; i <= 11; i++) {
      const u = -0.43 + i * 0.0782;
      for (let k = 0; k < 6; k++) {
        const a = (k / 12) * Math.PI, b = ((k + 1) / 12) * Math.PI, P = (t: number): P3 => [u, 0.016 + Math.sin(t) * 0.201, -0.15 + Math.cos(t) * 0.171];
        if (u > -0.17 && u < 0.13 && k < 5) continue;
        p.strut(P(a), P(b), 0.0035, shade(rgb(st), 0.82));
      }
    }
  });
  p.arch(0, 0.25, -0.02, 0.09, 0.014, 0.1, '#f0e4c8');
  p.door(0, 0.252, -0.02, '#2f6f7a', 0.014);
  p.lantern(0.045, 0.266, 0.085);
  for (const u of [-0.105, 0.075]) p.pane(0, 0.25, u, 0.045, 0.045, 0.045, '#f0e4c8');
  for (const v of [-0.23, -0.15, -0.07]) p.pane(1, 0.44, v, 0.055, 0.045, v === -0.15 ? 0.09 : 0.05, '#f0e4c8');
  // box dormers cut into the curved side
  for (const u of [-0.34, -0.24, 0.24, 0.34]) {
    p.box(u - 0.036, -0.08, u + 0.036, 0.022, 0.05, 0.085, '#f0e4c8', '#7f8a8e');
    p.pane(0, 0.022, u, 0.05, 0.068, 0.05);
  }
  p.stack(0.3, -0.2, 0.17, 0.12, '#7a7f82', 0.026, '#55595c');
  p.pave(-0.07, 0.26, 0.03, 0.47, '#c4b392');
  p.pave(0.2, 0.08, 0.4, 0.47, '#b3a88f');
  p.car(0.3, 0.26, false);
  p.beds(-0.44, 0.12, -0.22, 0.38, 4, ['#6fa84a', '#c8503a', '#e0b23a', '#4d8a3c']);
  p.laundry(-0.3, -0.05, -0.41);
  p.trees([[0.43, 0.4, 0.4], [0.42, -0.41, 0.5], [-0.42, -0.41, 0.45]]);
});

// ============================================================================
// HOUSES, AGE III (8)
// ============================================================================

/** 14. Geodesic dome home: triangulated shell with alternating shingle and glass facets, a smaller studio dome and a timber deck. */
const buildGeodesic = keepColours((lot: Lot): void => {
  const p = pen(lot, 14);
  p.yard('#83ad50');
  const cols = ['#d98a4a', '#c97638', '#e09c5c'];
  const geo = (u: number, v: number, r: number, h: number, n: number, st: number): void => {
    const P = (j: number, i: number): P3 => {
      const a = ((i + (j % 2) * 0.5) / n) * Math.PI * 2, t = (j / st) * Math.PI * 0.5;
      return [u + Math.cos(a) * Math.cos(t) * r, 0.02 + Math.sin(t) * h, v + Math.sin(a) * Math.cos(t) * r];
    };
    const face = (a: P3, b: P3, c: P3, k: number): void => {
      if (k % 7 === 3 || k % 11 === 5) {
        const on = p.lit > 0;
        p.f.tri(p.f.b.g, p.p(...a), p.p(...b), p.p(...c), dayGlassTint(p.c('#5f8aa6'), WARM_LIT, on, 0.15), on ? 0.6 : 0);
      } else p.tri(a, b, c, shade(rgb(cols[k % 3]), 0.94 + (k % 4) * 0.045));
    };
    let k = 0;
    for (let j = 0; j < st; j++) {
      for (let i = 0; i < n; i++) {
        const o = j % 2, a = P(j, i), b = P(j, i + 1), c = P(j + 1, i + o), d = P(j + 1, i + 1 + o);
        if (j === st - 1) face(b, a, [u, 0.02 + h, v], k++);
        else {
          face(b, a, c, k++);
          face(b, c, d, k++);
        }
        detail(p.f, () => {
          p.strut(a, b, 0.0035, '#f0e4c8');
          if (j < st - 1) p.strut(a, c, 0.0035, '#f0e4c8');
          if (j < st - 1) p.strut(b, c, 0.0035, '#f0e4c8');
        });
      }
    }
    p.cyl(u, v, 0, r * 1.01, 0.02, '#a49a8a', r * 1.01, '#a49a8a', n * 2);
  };
  geo(-0.1, -0.12, 0.32, 0.34, 10, 4);
  geo(0.33, 0.1, 0.13, 0.16, 8, 3);
  // timber entrance box and link, deck
  p.box(-0.18, 0.1, 0, 0.24, 0, 0.13, '#8a5a3a', '#5f6a72');
  p.pane(0, 0.24, -0.145, 0.04, 0.025, 0.08);
  p.entry(0.24, -0.07, '#e0b23a');
  p.box(0.12, -0.02, 0.3, 0.07, 0, 0.09, '#8a5a3a', '#5f6a72');
  p.pane(0, 0.07, 0.19, 0.11, 0.02, 0.055);
  p.box(0.02, 0.1, 0.22, 0.32, 0, 0.018, '#a87c50', '#c79a68');
  p.parasol(0.12, 0.22, '#3f8a9a', 0.018);
  p.pave(-0.12, 0.25, -0.02, 0.47, '#cdb68c');
  p.beds(-0.44, 0.26, -0.18, 0.43, 3);
  p.trees([[0.4, 0.36, 0.45], [0.4, -0.36, 0.6], [-0.42, 0.18, 0.4], [0.27, -0.42, 0.5]], true);
});

/** 15. Saddle-roof modern house (1950s-60s hyperbolic paraboloid roofs): one twisted timber sheet touching down at two corners over glass walls. */
const buildSaddleRoof = keepColours((lot: Lot): void => {
  const p = pen(lot, 15);
  p.yard('#7cab4b');
  const u0 = -0.36, u1 = 0.36, v0 = -0.4, v1 = 0.24, hs: [number, number, number, number] = [0.34, 0.03, 0.34, 0.03];
  p.pave(-0.44, -0.46, 0.44, 0.34, '#cdbb98');
  p.box(u0 + 0.06, v0 + 0.06, u1 - 0.06, v1 - 0.06, 0, 0.08, '#5f8299', '#8a6a4a');
  // walls follow the roof, inset
  const H = (u: number, v: number): number => {
    const a = (u - u0) / (u1 - u0), b = (v - v0) / (v1 - v0);
    return hs[0] * (1 - a) * (1 - b) + hs[1] * a * (1 - b) + hs[2] * a * b + hs[3] * (1 - a) * b;
  };
  const m = 6, a0 = u0 + 0.05, a1 = u1 - 0.05, b0 = v0 + 0.05, b1 = v1 - 0.05;
  const lit = p.lit > 0;
  for (let i = 0; i < m; i++) {
    const ua = a0 + ((a1 - a0) * i) / m, ub = a0 + ((a1 - a0) * (i + 1)) / m, va = b0 + ((b1 - b0) * i) / m, vb = b0 + ((b1 - b0) * (i + 1)) / m;
    const g = (A: P3, B: P3, C: P3, D: P3, k: number): void => {
      const on = lit && k % 3 !== 2;
      p.f.quad(p.f.b.g, p.p(...A), p.p(...B), p.p(...C), p.p(...D), dayGlassTint(p.c('#54788f'), WARM_LIT, on, 0.15), on ? 0.55 + (k % 4) * 0.06 : 0);
    };
    g([ua, 0, b1], [ub, 0, b1], [ub, H(ub, b1), b1], [ua, H(ua, b1), b1], i);
    g([ub, 0, b0], [ua, 0, b0], [ua, H(ua, b0), b0], [ub, H(ub, b0), b0], i + 1);
    g([a1, 0, vb], [a1, 0, va], [a1, H(a1, va), va], [a1, H(a1, vb), vb], i + 2);
    g([a0, 0, va], [a0, 0, vb], [a0, H(a0, vb), vb], [a0, H(a0, va), va], i);
    p.post(ua, b1 + 0.008, 0, Math.max(0.03, H(ua, b1)), '#e9dcc0', 0.009);
    p.post(a1 + 0.008, vb, 0, Math.max(0.03, H(a1, vb)), '#e9dcc0', 0.009);
  }
  p.sheet(u0, v0, u1, v1, 0, hs, '#c98a4e', null, 0.03, 8, 0.02);
  // stone abutments where the roof lands
  for (const [u, v] of [[u0 - 0.03, v1 + 0.03], [u1 + 0.03, v0 - 0.03]] as const) p.box(u - 0.035, v - 0.035, u + 0.035, v + 0.035, 0, 0.055, '#94897a');
  p.box(0.06, -0.12, 0.13, -0.04, 0, 0.33, '#a89c8a');
  p.box(0.05, -0.13, 0.14, -0.03, 0.33, 0.012, '#d9cdb4');
  p.entry(b1 + 0.004, 0.16, '#d9582f');
  p.lantern(0.3, b1 + 0.03, 0.08);
  p.water(-0.3, 0.31, 0.02, 0.42);
  p.pave(0.1, 0.34, 0.24, 0.47, '#cdbb98');
  p.parasol(-0.36, 0.38, '#d9582f');
  p.shrubs(0.3, 0.38, 0.44, 0.38, 4, '#d9a03a');
  p.trees([[-0.42, 0.24, 0.42], [0.42, 0.3, 0.4]]);
});

/** 16. Fibreglass saucer pod (late-1960s plastic ski-cabin idea): an oval shell with a ring of oval windows, standing on splayed steel legs. */
const buildSaucerPod = keepColours((lot: Lot): void => {
  const p = pen(lot, 16);
  p.yard('#79a552');
  p.pave(-0.32, -0.36, 0.32, 0.26, '#cfc4ae');
  const col = p.pick(['#f0a52e', '#e2573a', '#4fb0a5']), u = 0, v = -0.05, y = 0.13;
  const prof: [number, number][] = [[0.14, 0], [0.27, 0.05], [0.335, 0.11], [0.335, 0.165], [0.27, 0.225], [0.15, 0.27]];
  for (let i = 0; i < prof.length - 1; i++) p.prism(ngon(20, prof[i][0], undefined, u, v), y + prof[i][1], y + prof[i + 1][1], shade(rgb(col), 0.86 + i * 0.05), col, ngon(20, prof[i + 1][0], undefined, u, v));
  p.cyl(u, v, y + 0.27, 0.07, 0.022, '#f4efe2', 0.05, '#bcd3dc', 14);
  p.ringPanes(ngon(20, 0.336, undefined, u, v), y + 0.115, 0.045, 1, 0.66);
  p.cyl(u, v, y + 0.108, 0.339, 0.006, '#f4efe2', 0.339, undefined, 20);
  for (const [a, b] of [[1, 1], [-1, 1], [-1, -1], [1, -1]] as const) {
    p.strut([u + a * 0.12, y + 0.02, v + b * 0.12], [u + a * 0.24, 0.012, v + b * 0.24], 0.011, '#dfe3e4');
    p.box(u + a * 0.24 - 0.03, v + b * 0.24 - 0.03, u + a * 0.24 + 0.03, v + b * 0.24 + 0.03, 0, 0.012, '#8f959a');
  }
  p.cyl(u, v, 0.108, 0.255, 0.012, '#dfe3e4', 0.255, '#dfe3e4', 20);
  // drop-down stair and door hatch
  const n = 5;
  for (let i = 0; i < n; i++) p.box(-0.045, 0.24 - i * 0.03, 0.045, 0.27 - i * 0.03, 0.02 + i * 0.026, 0.01, '#9aa2a6');
  for (const g of [-1, 1]) p.strut([g * 0.05, 0.02, 0.27], [g * 0.05, 0.16, 0.12], 0.005, '#dfe3e4');
  p.lantern(0.075, 0.27, 0.03);
  p.pave(-0.05, 0.26, 0.05, 0.47, '#e2d8c4');
  // round plunge pool, planting beds, matching car port shell
  p.cyl(-0.32, 0.34, 0, 0.09, 0.03, col, 0.09, '#5fc0d6', 16);
  p.car(0.33, 0.33, false, 2);
  p.pave(0.24, 0.2, 0.42, 0.47, '#b9ae98', 2);
  p.shrubs(-0.42, -0.42, 0.4, -0.42, 9, '#5f9a45', 0.03);
  p.trees([[0.42, -0.3, 0.5], [-0.42, -0.2, 0.5], [-0.42, 0.14, 0.4]], true);
});

/** 17. Crossed-box house: a larch-clad upper bar laid across a dark brick lower bar, long cantilevers over a car and a pool terrace. */
const buildCrossedBoxes = keepColours((lot: Lot): void => {
  const p = pen(lot, 17);
  p.yard('#72a64a');
  p.pave(-0.46, -0.04, 0.46, 0.3, '#c9c0ae');
  const top = p.wall(-0.13, -0.44, 0.15, 0.34, 0, 1, '#6b4a42', { tr: '#c9c0ae', dens: 6, h: 0.074, wf: 0.7, fh: 0.12, sides: [1, 3], top: '#93a86a' });
  p.rim(-0.13, -0.44, 0.15, 0.34, top, 0.016, '#e6ddca');
  p.pane(0, 0.34, 0.06, 0.12, 0.02, 0.09, '#e6ddca');
  p.entry(0.34, -0.06, '#e0a030');
  const y = top + 0.001, wd = '#c98a52', u0 = -0.45, u1 = 0.45, v0 = -0.2, v1 = 0.12, h = 0.125;
  p.box(u0, v0, u1, v1, y, h, wd, '#a9a69c');
  p.box(u0 - 0.008, v0 - 0.008, u1 + 0.008, v1 + 0.008, y, 0.012, '#f0ebdf');
  p.box(u0 - 0.008, v0 - 0.008, u1 + 0.008, v1 + 0.008, y + h, 0.012, '#f0ebdf', '#a9a69c');
  detail(p.f, () => {
    for (let i = 0; i < 34; i++) {
      const u = u0 + 0.013 + (i / 33) * (u1 - u0 - 0.026);
      p.panel(0, v1, u - 0.002, u + 0.002, y + 0.013, y + h - 0.001, '#96603a', 0.0022);
    }
  });
  p.pane(0, v1, -0.28, 0.24, y + 0.026, 0.078, '#f0ebdf');
  p.pane(0, v1, 0.1, 0.2, y + 0.026, 0.078, '#f0ebdf');
  p.pane(0, v1, 0.34, 0.08, y + 0.026, 0.078, '#f0ebdf');
  p.pane(1, u1, -0.04, 0.24, y + 0.022, 0.086, '#f0ebdf');
  p.solar(0.02, -0.17, 0.38, 0.09, y + h + 0.012, 3);
  p.box(-0.36, -0.14, -0.2, -0.02, y + h + 0.012, 0.035, '#7f8a90', '#9fc0cf');
  p.post(0.4, 0.06, 0, y, '#4f565c', 0.014);
  p.post(-0.4, 0.06, 0, y, '#4f565c', 0.014);
  p.car(0.3, 0.04, false, 1);
  p.water(-0.42, 0.18, -0.19, 0.29);
  p.fence(-0.46, 0.455, -0.14, 0.455, 0.045, '#8a5a3a');
  p.fence(0.02, 0.455, 0.2, 0.455, 0.045, '#8a5a3a');
  p.pave(-0.1, 0.35, -0.02, 0.47, '#ddd4c2');
  p.pave(0.23, 0.3, 0.38, 0.47, '#c9c0ae');
  p.shrubs(-0.4, 0.37, -0.16, 0.37, 6, '#7ab04a', 0.026);
  p.trees([[-0.35, -0.36, 0.55], [0.34, -0.36, 0.5], [0.43, 0.4, 0.36]]);
});

/** 18. House inside a greenhouse (Scandinavian "nature house" idea): a red timber cottage and its garden under a full-size glazed gable shell. */
const buildGreenhouseHome = keepColours((lot: Lot): void => {
  const p = pen(lot, 18);
  p.yard('#7cae4e');
  const u0 = -0.43, u1 = 0.43, v0 = -0.42, v1 = 0.2, eave = 0.2, rise = 0.24, vm = (v0 + v1) / 2, fr = '#f2f0e8';
  p.box(u0 - 0.01, v0 - 0.01, u1 + 0.01, v1 + 0.01, 0, 0.022, '#b9ab94', '#c9a878');
  // inner cottage
  p.wall(-0.3, -0.3, 0.08, 0.04, 0.022, 2, '#c8483a', { tr: fr, dens: 7, h: 0.046, fh: 0.09 });
  p.roof(-0.3, -0.3, 0.08, 0.04, 0.214, 0.12, '#e8dcc0', { ridgeU: true, wall: '#c8483a', trim: fr, ov: 0.012 });
  p.door(0, 0.04, -0.1, '#f0c24a', 0.022);
  p.lantern(-0.04, 0.055, 0.1);
  for (const [a, b] of [[0.2, -0.3], [0.32, -0.12], [0.22, 0.06], [-0.34, 0.1]] as const) {
    p.cyl(a, b, 0.022, 0.008, 0.07, '#8a6442', 0.006, undefined, 6);
    p.dome(a, b, 0.075, 0.055, 0.07, '#4f9a3e', 8, 3);
  }
  p.box(-0.26, 0.09, 0.12, 0.15, 0.022, 0.02, '#8a6442', '#6fae4a');
  // glazed shell: roof and right gable top glazed, the lower front left open to show the cottage; at night the glass glows from the planting lights
  const on = p.lit > 0, tints = ['#b4d6dc', '#a5ccd6', '#c3e0e2'].map((k) => dayGlassTint(p.c(k), WARM_LIT, on, 0.15));
  let gi = 0;
  const g = (A: P3, B: P3, C: P3, D: P3, e = 0): void => p.f.quad(p.f.b.g, p.p(...A), p.p(...B), p.p(...C), p.p(...D), tints[gi++ % 3], on ? e : 0);
  const n = p.by(7, 9), Y = 0.022 + eave;
  for (let i = 0; i < n; i++) {
    const a = u0 + ((u1 - u0) * i) / n, b = u0 + ((u1 - u0) * (i + 1)) / n;
    const hm = Y + rise * 0.5, v2 = (v1 + vm) / 2;
    g([a, hm, v2], [b, hm, v2], [b, Y + rise, vm], [a, Y + rise, vm], 2.14);
    if (i % 3 === 0 || i === n - 1) g([a, Y, v1], [b, Y, v1], [b, hm, v2], [a, hm, v2], 2.14);
    g([b, Y, v0], [a, Y, v0], [a, Y + rise, vm], [b, Y + rise, vm]);
    g([a, Y, v0], [b, Y, v0], [b, Y + rise, vm], [a, Y + rise, vm]);
  }
  for (let i = 0; i <= n; i++) {
    const u = u0 + ((u1 - u0) * i) / n;
    p.post(u, v1, 0.022, eave, fr, 0.009);
    p.post(u, v0, 0.022, eave, fr, 0.009);
    p.strut([u, Y + 0.004, v1], [u, Y + rise, vm], 0.0058, fr);
    p.strut([u, Y + 0.004, v0], [u, Y + rise, vm], 0.0058, fr);
  }
  for (const [y, v] of [[Y, v1], [Y, v0], [Y + rise * 0.5, (v1 + vm) / 2], [Y + rise * 0.5, (v0 + vm) / 2], [Y + rise, vm]] as const) p.strut([u0, y, v], [u1, y, v], 0.006, fr);
  for (const u of [u0, u1]) {
    for (let k = 1; k < 6; k++) {
      const v = v0 + ((v1 - v0) * k) / 6, h = rise * (1 - Math.abs(v - vm) / (v1 - vm));
      p.post(u, v, 0.022, eave + h, fr, 0.007);
    }
    if (u > 0) {
      // glazed gable top, one strip between each pair of uprights
      const top = (v: number): number => Y + rise * (1 - Math.abs(v - vm) / (v1 - vm));
      for (let k = 0; k < 6; k++) {
        const va = v0 + ((v1 - v0) * k) / 6, vb = v0 + ((v1 - v0) * (k + 1)) / 6;
        const P = p.p(u, Y, vb), Q = p.p(u, Y, va), S = p.p(u, top(va), va), T = p.p(u, top(vb), vb), c = tints[k % 3], e = on ? 2.14 : 0;
        if (k < 5) p.f.tri(p.f.b.g, P, Q, T, c, e);
        if (k > 0) p.f.tri(p.f.b.g, k < 5 ? T : P, Q, S, c, e);
      }
    }
    p.strut([u, 0.022 + eave * 0.5, v0], [u, 0.022 + eave * 0.5, v1], 0.004, fr);
    p.strut([u, Y, v0], [u, Y, v1], 0.005, fr);
  }
  p.pave(-0.06, 0.21, 0.06, 0.47, '#cdb68c');
  p.beds(-0.44, 0.28, -0.12, 0.44, 3, ['#6fae4a', '#d9a03a', '#c8504a']);
  p.beds(0.12, 0.28, 0.3, 0.44, 3);
  p.trees([[0.4, 0.34, 0.45]]);
  for (const [u, v, y] of [[0.1, 0.225, 0.02], [0.27, 0.12, 0.09], [0.37, -0.02, 0.09], [-0.36, 0.17, 0.09], [0.16, 0.16, 0.04]] as const) p.lantern(u, v, y);
});

/** 19. Treehouse home: three timber pods hung round tall trunks at different heights, joined by rope bridges and a spiral stair. */
const buildTreehouse = keepColours((lot: Lot): void => {
  const p = pen(lot, 19);
  p.yard('#6a9a45');
  p.pave(-0.4, -0.38, 0.36, 0.34, '#8fae58');
  const spots: [number, number, number, number][] = [[-0.22, -0.18, 0.2, 0.62], [0.27, -0.27, 0.27, 0.67], [-0.03, 0.25, 0.16, 0.56]];
  spots.forEach(([u, v, y, h], i) => {
    p.cyl(u, v, 0, 0.042, h, '#7a5a40', 0.026, undefined, 9);
    for (const g of [-1, 1]) {
      p.strut([u, y - 0.11, v], [u + g * 0.13, y, v + 0.1], 0.008, '#8a6646');
      p.strut([u, y - 0.11, v], [u + g * 0.13, y, v - 0.1], 0.008, '#8a6646');
    }
    const R = ngon(8, 0.185, undefined, u, v);
    p.prism(R, y, y + 0.014, '#7a5434', '#c79a68');
    const W = ngon(8, 0.145, undefined, u, v), col = ['#c9803f', '#a8603a', '#d9a04e'][i];
    p.prism(W, y + 0.014, y + 0.12, col, col);
    p.ringPanes(W, y + 0.045, 0.05, 1, 0.55);
    p.prism(ngon(8, 0.18, undefined, u, v), y + 0.125, y + 0.215, '#6a7a52', '#6a7a52', ngon(8, 0.035, undefined, u, v));
    p.prism(ngon(8, 0.18, undefined, u, v), y + 0.119, y + 0.125, '#e6d3a8', '#6a7a52');
    detail(p.f, () => R.forEach(([a, b], k) => {
      const c = R[(k + 1) % 8];
      p.post(a, b, y + 0.014, 0.034, '#e6d3a8', 0.006);
      p.strut([a, y + 0.046, b], [c[0], y + 0.046, c[1]], 0.0028, '#e6d3a8');
    }));
    // crown above the pod
    for (const [du, dv, dy, r] of [[-0.07, 0.03, 0, 0.13], [0.08, -0.03, 0.02, 0.12], [0, 0.02, 0.07, 0.11]] as const) p.dome(u + du, v + dv, h - 0.06 + dy, r, 0.11, shade(rgb('#4f9a3c'), 0.92 + dy * 3), 9, 4);
    p.lantern(u + 0.1, v + 0.13, y + 0.02);
  });
  const bridge = (a: number, b: number): void => {
    const [u0, v0, y0] = spots[a], [u1, v1, y1] = spots[b], L = Math.hypot(u1 - u0, v1 - v0), n = 7;
    const du = (u1 - u0) / L, dv = (v1 - v0) / L, P = (t: number, s: number, up: number): P3 => {
      const q = 0.17 + (L - 0.34) * t;
      return [u0 + du * q - dv * s, y0 + (y1 - y0) * t - Math.sin(t * Math.PI) * 0.025 + 0.012 + up, v0 + dv * q + du * s];
    };
    const w = 0.032, rope = '#f3e6c4';
    for (let i = 0; i < n; i++) {
      const a = i / n, b = (i + 1) / n;
      p.quad(P(a, w, 0), P(b, w, 0), P(b, -w, 0), P(a, -w, 0), i % 2 ? '#e2bd86' : '#cfa46c');
      p.quad(P(a, -w, -0.004), P(b, -w, -0.004), P(b, w, -0.004), P(a, w, -0.004), '#7a5434');
      for (const e of [-w, w]) {
        p.strut(P(a, e, 0.046), P(b, e, 0.046), 0.0042, rope);
        detail(p.f, () => p.strut(P(a, e, 0), P(a, e, 0.046), 0.0024, rope));
      }
    }
  };
  bridge(0, 1);
  bridge(0, 2);
  // the long span between the two front pods, facing the street corner
  bridge(1, 2);
  // spiral stair up to the lowest pod
  for (let i = 0; i < 9; i++) {
    const a = 0.4 + i * 0.5, c = Math.cos(a), d = Math.sin(a);
    p.strut([0.21, 0.012 + i * 0.018, 0.34], [0.21 + c * 0.07, 0.012 + i * 0.018, 0.34 + d * 0.07], 0.008, '#c79a68');
  }
  p.post(0.21, 0.34, 0, 0.22, '#7a5434', 0.012);
  p.pave(0.15, 0.39, 0.27, 0.47, '#cdb68c', 2);
  p.cyl(-0.34, 0.24, 0, 0.055, 0.014, '#8f887a', 0.055, '#5a5048', 10);
  p.shrubs(-0.42, 0.42, -0.12, 0.42, 6, '#5fa04a', 0.03);
  p.shrubs(-0.42, -0.42, 0.42, -0.43, 8, '#4a8a3c', 0.032);
  p.trees([[-0.41, 0.12, 0.45], [0.42, 0.42, 0.36]]);
});

/** 20. Solar wedge house: a single great roof of panels rising from the ground at the street to two storeys behind, tall glazed flank. */
const buildSolarWedge = keepColours((lot: Lot): void => {
  const p = pen(lot, 20);
  p.yard('#79ad4d');
  const u0 = -0.38, u1 = 0.26, v0 = -0.42, v1 = 0.22, hb = 0.42, hf = 0.05, wl = p.pick(['#c9703a', '#5f8a7a', '#c4a04a']);
  p.sheet(u0, v0, u1, v1, 0, [hb, hb, hf, hf], '#e9e4d6', wl, 0.02, 1, 0.016);
  const Y = (v: number): number => hf + ((v1 - v) / (v1 - v0)) * (hb - hf) + 0.0225;
  const nu = p.by(6, 8), nv = p.by(6, 7), m = 0.02;
  for (let i = 0; i < nu; i++) {
    for (let j = 0; j < nv; j++) {
      if ((i === 1 || i === nu - 2) && j === nv - 2) continue;
      const a = u0 + m + ((u1 - u0 - 2 * m) * i) / nu, b = u0 + m + ((u1 - u0 - 2 * m) * (i + 1)) / nu - 0.008;
      const va = v1 - m - ((v1 - v0 - 2 * m) * j) / nv, vb = v1 - m - ((v1 - v0 - 2 * m) * (j + 1)) / nv + 0.008;
      p.f.quad(p.f.b.g, p.p(a, Y(va), va), p.p(b, Y(va), va), p.p(b, Y(vb), vb), p.p(a, Y(vb), vb), p.c((i + j) % 2 ? '#2f5a94' : '#2a4f84'));
    }
  }
  // rooflights in the gaps
  for (const i of [1, nu - 2]) {
    const a = u0 + m + ((u1 - u0 - 2 * m) * i) / nu, b = u0 + m + ((u1 - u0 - 2 * m) * (i + 1)) / nu - 0.008, va = v1 - m - ((v1 - v0 - 2 * m) * (nv - 2)) / nv, vb = va - (v1 - v0 - 2 * m) / nv + 0.008;
    p.f.quad(p.f.b.g, p.p(a, Y(va), va), p.p(b, Y(va), va), p.p(b, Y(vb), vb), p.p(a, Y(vb), vb), dayGlassTint(p.c('#b9d9e4'), WARM_LIT, p.lit > 0, 0.15), p.lit > 0 ? 0.55 : 0);
  }
  // glazed flank stepping up with the roof
  for (let i = 0; i < 5; i++) {
    const v = 0.05 - i * 0.1, t = Y(v + 0.04) - 0.06;
    p.pane(1, u1, v, 0.075, 0.02, Math.min(0.1, t), '#f0ebdf');
    if (t > 0.21) p.pane(1, u1, v, 0.075, 0.15, t - 0.15, '#f0ebdf');
  }
  p.win(u0, v0, u1, v1, [2], [0.05, 0.17, 0.29], { tr: '#f0ebdf' });
  // timber entrance porch on the flank with a sedum roof
  p.box(u1, -0.12, u1 + 0.14, 0.04, 0, 0.1, '#8a5a3a', '#86a854');
  p.entry(0.04, u1 + 0.07, '#f0c24a');
  p.stack(-0.2, -0.36, 0.38, 0.1, '#8f9599', 0.03, '#5a5f62');
  p.pave(0.27, 0.05, 0.4, 0.47, '#cdc2ac');
  p.car(0.34, 0.26, false, 3);
  p.beds(-0.4, 0.29, 0.18, 0.44, 3, ['#5fa04a', '#c85a3a', '#8ab84a']);
  p.cyl(0.4, -0.3, 0, 0.045, 0.1, '#5f7f8a', 0.045, '#4a646e', 10);
  p.trees([[0.42, -0.14, 0.4], [0.36, -0.41, 0.45]]);
});

/** Ring-shaped building: outer and inner walls with a flat ring roof. */
export function annulus(p: Pen, n: number, R: number, r: number, cu: number, cv: number, y: number, h: number, wall: Col, roof: Col, gap: (i: number) => boolean = () => false): void {
  const O = ngon(n, R, undefined, cu, cv), I = ngon(n, r, undefined, cu, cv);
  for (let i = 0; i < n; i++) {
    if (gap(i)) continue;
    const j = (i + 1) % n, a = O[i], b = O[j], c = I[i], d = I[j];
    p.quad([a[0], y, a[1]], [b[0], y, b[1]], [b[0], y + h, b[1]], [a[0], y + h, a[1]], shade(p.c(wall), i % 2 ? 0.95 : 1));
    p.quad([d[0], y, d[1]], [c[0], y, c[1]], [c[0], y + h, c[1]], [d[0], y + h, d[1]], shade(p.c(wall), i % 2 ? 0.95 : 1));
    p.quad([a[0], y + h, a[1]], [b[0], y + h, b[1]], [d[0], y + h, d[1]], [c[0], y + h, c[1]], roof);
    if (gap((i + n - 1) % n)) p.quad([c[0], y, c[1]], [a[0], y, a[1]], [a[0], y + h, a[1]], [c[0], y + h, c[1]], wall);
    if (gap(j)) p.quad([b[0], y, b[1]], [d[0], y, d[1]], [d[0], y + h, d[1]], [b[0], y + h, b[1]], wall);
  }
}
/** 21. Ring house round a tree: one circular glass-walled storey with a timber roof deck you can walk all the way round. */
const buildRingHouse = keepColours((lot: Lot): void => {
  const p = pen(lot, 21);
  p.yard('#86b558');
  const cv = -0.03, n = 24, R = 0.42, r = 0.2;
  p.cyl(0, cv, 0, R + 0.02, 0.014, '#cfc4ae', R + 0.02, '#cfc4ae', 24);
  p.cyl(0, cv, 0.014, r - 0.002, 0.006, '#7fae52', r - 0.002, '#8fbf5c', 24);
  annulus(p, n, R, r, 0, cv, 0.014, 0.115, '#d98f4a', '#8a6a4a');
  const O = ngon(n, R, undefined, 0, cv), I = ngon(n, r, undefined, 0, cv);
  p.ringPanes(O, 0.026, 0.085, 1, 0.78, (i) => i % 6 === 5);
  p.ringPanes([...I].reverse(), 0.026, 0.085, 1, 0.8);
  annulus(p, n, R + 0.025, r - 0.02, 0, cv, 0.129, 0.014, '#f4ecd8', '#c79a68');
  detail(p.f, () => {
    for (const [Q, q] of [[R + 0.018, 1], [r - 0.012, 2]] as const) {
      const G = ngon(n, Q, undefined, 0, cv);
      G.forEach(([a, b], i) => {
        const c = G[(i + 1) % n];
        if (i % q === 0) p.post(a, b, 0.143, 0.03, '#f4ecd8', 0.005);
        p.strut([a, 0.173, b], [c[0], 0.173, c[1]], 0.0028, '#f4ecd8');
      });
    }
    // slate skylights and deck planters
    for (let i = 0; i < 6; i++) {
      const a = i * 1.05 + 0.5, u = Math.cos(a) * 0.31, v = cv + Math.sin(a) * 0.31;
      p.box(u - 0.028, v - 0.028, u + 0.028, v + 0.028, 0.143, 0.014, '#f4ecd8', i % 2 ? '#7fb0c6' : '#6fae4a');
    }
  });
  // the old tree in the court
  p.cyl(0, cv, 0.014, 0.022, 0.2, '#7a5a40', 0.014, undefined, 8);
  for (const [du, dv, y, q] of [[-0.06, 0.02, 0.19, 0.12], [0.07, 0.03, 0.2, 0.11], [0, -0.05, 0.24, 0.12]] as const) p.dome(du, cv + dv, y, q, 0.1, shade(rgb('#5fa544'), 0.9 + y * 0.6), 9, 4);
  // stair to the roof deck, entrance canopy
  for (let i = 0; i < 6; i++) p.box(0.3 - i * 0.03, 0.4, 0.33 - i * 0.03, 0.45, 0, 0.02 + i * 0.024, '#b98a5a');
  p.box(-0.06, R + cv - 0.012, 0.06, 0.45, 0.1, 0.012, '#e2573a');
  p.door(0, R + cv + 0.0, 0, '#e2573a', 0.01, 0.06);
  for (const g of [-0.052, 0.052]) p.post(g, 0.44, 0, 0.1, '#f4ecd8', 0.008);
  p.lantern(0.035, 0.43, 0.082);
  p.trees([[-0.42, 0.4, 0.42], [0.42, 0.42, 0.34], [-0.42, -0.42, 0.45], [0.42, -0.42, 0.45]]);
});

// ============================================================================
// TOWNHOUSES: shared bits
// ============================================================================
/** Heights grow less than on houses: bigger lots get more houses and storeys instead. */
const TZ = [1, 1.15, 1.2] as const;
/** Calls `fn` for each house of a row: index, left edge, right edge, count. */
export function row(a: number, b: number, n: number, fn: (i: number, u0: number, u1: number, n: number) => void): void {
  const w = (b - a) / n;
  for (let i = 0; i < n; i++) fn(i, a + i * w, a + (i + 1) * w, n);
}
/** Tapering wall slab with stepped tops, running front to back between houses. */
function steppedWall(p: Pen, u: number, t: number, v0: number, v1: number, y0: number, eave: number, ridge: number, steps: number, wall: Col, cap: Col): void {
  const vm = (v0 + v1) / 2, d = (v1 - v0) / 2;
  for (let k = 0; k < steps; k++) {
    const h = eave + ((ridge - eave) * (k + 1)) / steps, o = d * (1 - k / steps), i = d * (1 - (k + 1) / steps);
    const seg = (a: number, b: number): void => {
      p.box(u - t, a, u + t, b, y0, h - y0, wall);
      p.box(u - t - 0.007, a - 0.008, u + t + 0.007, b + 0.008, h, 0.012, cap);
    };
    if (k === steps - 1) seg(vm - o, vm + o);
    else {
      seg(vm - o, vm - i);
      seg(vm + i, vm + o);
    }
  }
}

// ============================================================================
// TOWNHOUSES, AGE I (7)
// ============================================================================

/** 22. Two-tier galleried row (Chester Rows): shops at street level, a covered public walkway one floor up, black-and-white gables carried over it on posts. */
const buildChesterRows = keepColours((lot: Lot): void => {
  const p = pen(lot, 22, TZ);
  p.yard('#b3a58c');
  const n = p.by(3, 5, 7), ok = '#3f322a', oak = '#a87c50', pl = ['#f3ead2', '#f0dcae', '#efe2c8', '#e9cfa4'], rf = ['#b06a4e', '#9c8470', '#bd7a56'];
  const v0 = -0.42, v1 = 0.3, gd = 0.055, g0 = 0.105, g1 = 0.245;
  row(-0.45, 0.45, n, (i, a, b) => {
    const m = (a + b) / 2, w = b - a, wl = p.pick(pl, i), h2 = i % 2 ? 0.115 : 0.1;
    p.box(a, v0, b, v1, 0, 0.105, i % 2 ? '#a98f74' : '#96654c', '#a88c6a');
    p.pane(0, v1, m - w * 0.14, w * 0.5, 0.02, 0.058, ok);
    p.door(0, v1, b - w * 0.16, ['#3f6a55', '#8a3a34', '#33507a'][i % 3]);
    // the covered walk: pale back wall, light oak posts and a slim rail so the shop windows behind it show
    p.box(a, v0, b, v1 - gd, g0, g1 - g0, '#f6eeda');
    p.pane(0, v1 - gd, m - w * 0.12, w * 0.5, g0 + 0.026, 0.066, oak);
    p.door(0, v1 - gd, b - w * 0.18, ['#8a3a34', '#33507a', '#3f6a55'][i % 3], g0, 0.04, 0.085);
    p.box(a - 0.001, v1 - 0.012, b + 0.001, v1 - 0.004, g0 + 0.034, 0.007, oak);
    p.posts(a + 0.012, v1 - 0.009, b - 0.012, v1 - 0.009, 2, g0, g1 - g0, oak, 0.013);
    detail(p.f, () => {
      for (let k = 1; k < 6; k++) p.post(a + (w * k) / 6, v1 - 0.009, g0, 0.034, oak, 0.005);
    });
    const v2 = v1 + 0.012;
    p.box(a + 0.002, v0, b - 0.002, v2, g1, h2, wl);
    framing(p, 0, v2, a + 0.002, b - 0.002, g1, g1 + h2, 3, ok);
    p.pane(0, v2, m, w * 0.42, g1 + 0.025, 0.05, ok, 0.008);
    p.roof(a + 0.002, v0, b - 0.002, v2, g1 + h2, 0.12 + (i % 3) * 0.02, rf[i % 3], { ridgeU: false, wall: wl, trim: ok, ov: 0.008 });
    p.pane(0, v2, m, w * 0.18, g1 + 0.015 + h2, 0.04, ok, 0.008);
    detail(p.f, () => p.panel(0, v2, m - w * 0.3, m + w * 0.3, g1 + 0.006 + h2, g1 + 0.013 + h2, ok, 0.004));
    p.lantern(b - 0.02, v1 + 0.006, g1 - 0.03);
    if (i % 2 === 0) p.stack(a + 0.03, -0.26, 0.3 + h2, 0.15, '#96543e', 0.04);
    if (i === n - 1) {
      framing(p, 1, b - 0.002, v0, v2, g1, g1 + h2, 8, ok);
      p.win(a, v0, b - 0.002, v2, [1], [g1 + 0.03], { tr: ok, dens: 5 });
      p.win(a, v0, b, v1 - gd, [1], [g0 + 0.04], { tr: oak, dens: 4 });
      p.win(a, v0, b, v1, [1], [0.035], { tr: ok, dens: 4 });
    }
  });
  // street steps up to the gallery
  for (let k = 0; k < 5; k++) p.box(-0.05, v1, 0.05, v1 + 0.1 - k * 0.019, k * 0.02, 0.02, '#c9bda6');
  p.pave(-0.47, 0.42, 0.47, 0.475, '#8f8577');
  p.bins(-0.4, 0.36);
  p.shrubs(0.14, 0.36, 0.4, 0.36, 4, '#c8506a', 0.018);
  p.lamp(-0.25, 0.4);
  p.lamp(0.3, 0.42);
});

/** 23. Steep-lane harbour row (Atlantic fishing villages of Devon and Cornwall): whitewashed cottages stepping down a cobbled stair, slate roofs, nets and pots. */
const buildSteepLane = keepColours((lot: Lot): void => {
  const p = pen(lot, 23, TZ);
  p.yard('#7a9a5a');
  const n = p.by(4, 6, 8), st = '#9a9284', step = 0.17 / n * 1.5, cols = ['#f3efe4', '#f0dca8', '#e9b8a8', '#a9cbd6', '#f3efe4', '#bcd2a8'];
  row(-0.46, 0.46, n, (i, a, b) => {
    const g = (n - 1 - i) * step + 0.002, m = (a + b) / 2, w = b - a, c = cols[i % cols.length], two = i % 3 !== 1;
    p.box(a, -0.46, b, 0.3, 0, g, st, '#8a9a5e');
    p.box(a, 0.3, b, 0.4, 0, g * 0.96 + 0.004, shade(rgb(st), 0.95), '#c4b79f');
    p.box(a + 0.002, 0.392, b - 0.002, 0.402, g * 0.96 + 0.004, 0.022, i % 2 ? '#e9e2d2' : '#d8cdb8');
    for (const q of [0.3, 0.7]) p.box(a + w * q - 0.016, 0.37, a + w * q + 0.016, 0.39, g * 0.96 + 0.004, 0.018, '#a8583a', ['#e0485a', '#5a9a40', '#e8b83a'][(i + (q > 0.5 ? 1 : 0)) % 3]);
    detail(p.f, () => {
      for (let k = 1; k < 4; k++) p.box(b - (w * k) / 4 - w / 4, 0.302, b - (w * k) / 4, 0.368, g * 0.96 + 0.004, 0.0035 * k, '#a99e8a');
    });
    const h = two ? 0.2 : 0.165;
    p.box(a, -0.2, b, 0.24, g, h, c);
    p.pane(0, 0.24, m - w * 0.2, w * 0.3, g + 0.035, 0.04, '#3f6f8f');
    for (const s of two ? [-0.22, 0.22] : [0]) p.pane(0, 0.24, m + w * s, w * 0.26, g + (two ? 0.132 : 0.118), 0.034, '#3f6f8f');
    p.entry(0.24, m + w * 0.22, ['#2f6f9a', '#c8453a', '#e0a830', '#2f7f66'][i % 4], g);
    p.roof(a, -0.2 - (i % 2) * 0.008, b, 0.24, g + h, 0.12, ['#59656f', '#66727a', '#4f5b66'][i % 3], { ridgeU: true, wall: c, trim: '#e8e2d2', ov: 0.012 + (i % 2) * 0.004 });
    p.stack(a + 0.028, 0.02, g + h + 0.06, 0.11, i % 2 ? c : '#a0563f', 0.036);
    p.box(m - w * 0.34, 0.244, m - w * 0.08, 0.26, g, 0.022, '#8a5f40', ['#d8486a', '#e8b83a', '#e06a3a'][i % 3]);
    if (i === n - 1) p.pane(1, b, 0.02, 0.09, g + 0.13, 0.036, '#3f6f8f');
  });
  // quay edge, moored boat, pots and nets
  p.water(-0.478, 0.42, 0.478, 0.478, null, '#3f8aa2');
  p.box(-0.47, 0.4, 0.47, 0.42, 0, 0.026, '#a89c88');
  p.prism([[0.36, 0.47], [0.36, 0.43], [0.16, 0.43], [0.13, 0.45], [0.16, 0.47]], 0.006, 0.034, '#d8503a', '#8a6a4a');
  detail(p.f, () => {
    for (let i = 0; i < 4; i++) p.cyl(0.38 - i * 0.05, 0.34, 0.002, 0.018, 0.026, i % 2 ? '#c98a3a' : '#5a7a6a', 0.018, undefined, 7);
  });
  p.trees([[-0.3, -0.41, 0.4], [0.25, -0.41, 0.4]]);
});

/** 24. Hui-style lane (Huizhou, southern Anhui): white walls, small high windows, dark tile roofs, and stepped "horse-head" fire walls between the houses, mirrored in a village pond. */
const buildHuizhou = keepColours((lot: Lot): void => {
  const p = pen(lot, 24, TZ);
  p.yard('#a8a698');
  const wh = '#f2efe6', tl = '#434b54', gr = '#7d8288', n = p.by(3, 4, 6), v0 = -0.4, v1 = 0.12;
  row(-0.43, 0.43, n, (i, a, b) => {
    const m = (a + b) / 2, w = b - a, h = i % 2 ? 0.27 : 0.295;
    p.box(a, v0, b, v1, 0, h, wh);
    p.roof(a + 0.02, v0, b - 0.02, v1, h, 0.065, tl, { ridgeU: true, wall: wh, trim: '#5f6870', ov: 0.012 });
    // carved grey-brick door hood with its own little roof
    p.box(m - w * 0.17, v1, m + w * 0.17, v1 + 0.018, 0, 0.13, gr);
    p.door(0, v1 + 0.018, m, '#5a3a2a', 0, 0.056, 0.085);
    p.box(m - w * 0.22, v1, m + w * 0.22, v1 + 0.05, 0.13, 0.01, tl);
    p.lean(0, m - w * 0.2, m + w * 0.2, v1, 0.045, 0.158, 0.14, tl);
    for (const s of [-1, 1]) {
      p.pane(0, v1, m + s * w * 0.31, w * 0.12, 0.2, 0.032, gr);
      p.lantern(m + s * w * 0.2, v1 + 0.035, 0.1);
    }
  });
  const t = 0.011;
  for (let i = 0; i <= n; i++) {
    const u = -0.43 + (0.86 * i) / n, k = i % 2 ? 0 : 0.02;
    steppedWall(p, u, t, v0 - 0.02, v1 + 0.026, 0, 0.325 + k, 0.43 + k, 3, wh, tl);
  }
  for (const v of [-0.3, -0.12]) p.pane(1, 0.43 + t, v, 0.034, 0.15, 0.026, gr);
  // half-moon pond, stone rail, willow
  p.pave(-0.47, 0.13, 0.47, 0.25, '#c2bcae');
  const pond: Pt2[] = [];
  for (let i = 0; i <= 12; i++) {
    const a = Math.PI * (1 - i / 12);
    pond.push([Math.cos(a) * 0.33, 0.27 + Math.sin(a) * 0.18]);
  }
  const kerb = pond.map(([u, v]): Pt2 => [u * 1.05, 0.262 + (v - 0.27) * 1.05]);
  p.prism(kerb, 0, 0.012, '#b5afa2', '#c9c4b8');
  p.prism(pond, 0.012, 0.0165, '#4f93a0', '#4f93a0');
  detail(p.f, () => {
    for (let i = 0; i < 7; i++) p.cyl(-0.2 + i * 0.065, 0.32 + (i % 3) * 0.025, 0.0165, 0.014, 0.003, '#6fae5a', 0.014, undefined, 7);
  });
  p.trees([[-0.41, 0.34, 0.55], [0.42, 0.36, 0.45]]);
});

/** 25. Barrel-vault terrace (Santorini / Thira): whitewashed vaulted houses stacked on two rock terraces with arched fanlights and blue woodwork. */
const buildVaultRow = keepColours((lot: Lot): void => {
  const p = pen(lot, 25, TZ);
  p.yard('#b58a68');
  const wh = '#f7f3ea', rock = '#a8664a', bl = '#2a6fb0', n = p.by(3, 5, 7), tint = ['#f7f3ea', '#f3d3a8', '#f7f3ea', '#eab7a0'];
  const unit = (a: number, b: number, v0: number, v1: number, y: number, i: number): void => {
    const w = b - a, m = (a + b) / 2, c = tint[i % 4], h = 0.075 + (i % 3) * 0.016;
    p.box(a, v0, b, v1, y, h, c);
    p.vault(a, v0, b, v1, y + h, 0.075, wh, c, 'v', 9);
    p.arch(0, v1, m, w * 0.3, y, 0.075, bl);
    for (const s of [-1, 1]) p.pane(0, v1, m + s * w * 0.31, w * 0.15, y + 0.03, 0.036, bl);
    p.arch(0, v1, m, w * 0.42, y + h + 0.012, 0.045, '#56748c', true);
    p.lantern(m + w * 0.2, v1 + 0.012, y + 0.07);
  };
  p.box(-0.47, -0.47, 0.47, -0.06, 0, 0.14, rock, '#e6dccb');
  row(-0.45, 0.45, n, (i, a, b) => unit(a + 0.004, b - 0.004, -0.45, -0.17 + (i % 2) * 0.03, 0.14, i));
  const m2 = Math.max(2, n - 1);
  row(-0.45, 0.28, m2, (i, a, b) => unit(a + 0.004, b - 0.004, -0.06, 0.17 + (i % 2) * 0.035, 0, i + 1));
  // upper terrace walls on the lower roofs, stair at the right
  p.box(-0.47, -0.075, 0.28, -0.062, 0.14, 0.03, wh);
  for (let k = 0; k < 7; k++) p.box(0.3, -0.06, 0.45, 0.16 - k * 0.03, k * 0.02, 0.02, wh, '#efe6d4');
  p.box(0.45, -0.06, 0.465, 0.17, 0, 0.17, wh);
  p.pave(-0.47, 0.22, 0.47, 0.44, '#e8dfce');
  for (const [u, c] of [[-0.3, '#2a6fb0'], [-0.02, '#e07a4a'], [0.3, '#2a6fb0']] as const) p.parasol(u, 0.3, c);
  p.box(-0.46, 0.43, 0.1, 0.455, 0, 0.035, wh);
  p.box(0.22, 0.43, 0.46, 0.455, 0, 0.035, wh);
  p.shrubs(-0.42, 0.24, -0.1, 0.24, 5, '#d8408a', 0.02);
  p.shrubs(0.33, 0.24, 0.43, 0.24, 3, '#d8408a', 0.024);
  p.trees([[0.4, 0.36, 0.36]]);
});

/** 26. Almshouse lane behind a gatehouse (Augsburg-type endowed housing): two facing ochre rows, tall dormered roofs, garden strips and a gate with a stepped gable. */
const buildGatehouseLane = keepColours((lot: Lot): void => {
  const p = pen(lot, 26, TZ);
  p.yard('#c0ad86');
  const oc = '#e3a94a', rf = '#a94f36', gn = '#3f7a56', wh = '#f4ead2', n = p.by(3, 5, 7);
  for (const g of [-1, 1]) {
    const a = g < 0 ? -0.46 : 0.18, b = g < 0 ? -0.18 : 0.46, face: Side = g < 0 ? 1 : 3, e = g < 0 ? b : a;
    p.box(a, -0.45, b, 0.24, 0, 0.2, oc);
    p.roof(a, -0.45, b, 0.24, 0.2, 0.17, rf, { ridgeU: false, wall: oc, trim: wh, ov: 0.014 });
    for (let i = 0; i < n; i++) {
      const v = -0.45 + (0.69 * (i + 0.5)) / n, w = 0.69 / n;
      for (const s of [1, 3] as const) {
        const ed = s === 1 ? b : a;
        p.pane(s, ed, v - w * 0.24, w * 0.24, 0.04, 0.042, gn);
        p.pane(s, ed, v - w * 0.24, w * 0.24, 0.13, 0.042, gn);
        p.pane(s, ed, v + w * 0.24, w * 0.24, 0.13, 0.042, gn);
      }
      p.door(face, e, v + w * 0.22, gn);
      // dormer on the visible slope
      const dv = 0.03;
      p.box((a + b) / 2 + 0.03, v - dv, b - 0.035, v + dv, 0.24, 0.075, oc, rf);
      p.roof((a + b) / 2, v - dv, b - 0.035, v + dv, 0.312, 0.035, rf, { ridgeU: true, wall: oc, ov: 0.006 });
      p.pane(1, b - 0.035, v, 0.034, 0.262, 0.034, wh);
      if (i % 2 === 0) p.stack((a + b) / 2 - 0.02, v + w * 0.4, 0.33, 0.09, '#b8664a', 0.034);
      if (!p.boarded) p.box(g < 0 ? e + 0.012 : e - 0.05, v - w * 0.42, g < 0 ? e + 0.05 : e - 0.012, v + w * 0.05, 0, 0.018, '#8a7a5a', i % 2 ? '#d85a70' : '#6fa84a');
    }
  }
  // gatehouse closing the street end
  p.box(-0.18, 0.1, 0.18, 0.24, 0, 0.3, wh);
  p.arch(0, 0.24, 0, 0.13, 0, 0.15, '#5a4a3a');
  p.arch(0, 0.24, 0, 0.17, 0, 0.17, rgb(oc), false, 0.003);
  for (const u of [-0.11, 0, 0.11]) p.pane(0, 0.24, u, 0.045, 0.21, 0.05, gn);
  p.roof(-0.18, 0.1, 0.18, 0.24, 0.3, 0.2, rf, { ridgeU: false, wall: wh, trim: wh, ov: 0.004 });
  for (let k = 0; k < 4; k++) {
    const w = 0.18 * (1 - k / 4) + 0.006;
    p.box(-w, 0.225, w, 0.246, 0.3 + k * 0.052, k === 3 ? 0.08 : 0.066, wh, rf);
  }
  p.pane(0, 0.246, 0, 0.05, 0.35, 0.05, gn);
  p.lantern(-0.1, 0.255, 0.12);
  p.lantern(0.1, 0.255, 0.12);
  // pump and lane
  p.pave(-0.09, -0.44, 0.09, 0.1, '#a8967a');
  p.cyl(0, -0.16, 0, 0.04, 0.03, '#b3a892', 0.04, '#5aa3b8', 10);
  p.post(0, -0.16, 0.03, 0.06, '#4f6a5a', 0.016);
  p.pave(-0.09, 0.24, 0.09, 0.47, '#a8967a');
  p.hedge(-0.45, 0.38, -0.14, 0.42, 0.04);
  p.hedge(0.14, 0.38, 0.45, 0.42, 0.04);
  p.trees([[-0.32, 0.32, 0.42], [0.32, 0.32, 0.42]]);
});

/** 27. Newar brick row (Kathmandu Valley): warm red brick, carved timber windows, tile roofs with deep eaves propped on slanted struts, stone-paved court. */
const buildNewarRow = keepColours((lot: Lot): void => {
  const p = pen(lot, 27, TZ);
  p.yard('#c9b89c');
  const br = ['#d68e74', '#cb8068', '#dd9a7e'], wd = '#55382a', sill = '#efdcbc', lat = rgb('#5a4a42'), tl = '#7f6150', n = p.by(3, 4, 6), v0 = -0.4, v1 = 0.04;
  row(-0.42, 0.42, n, (i, a, b) => {
    const m = (a + b) / 2, w = b - a, fl = 3 + ((i + 1) % 2) * p.by(0, 1), fh = 0.108, H = fl * fh + 0.03;
    p.box(a, v0, b, v1, 0, H, br[i % 3]);
    p.box(a - 0.001, v1 - 0.002, b + 0.001, v1 + 0.008, fh, 0.009, sill);
    p.posts(a + 0.02, v1 + 0.02, b - 0.02, v1 + 0.02, 3, 0, 0.098, wd, 0.011);
    p.box(a + 0.01, v1, b - 0.01, v1 + 0.026, 0.098, 0.01, wd);
    p.door(0, v1, m + w * 0.24, wd);
    p.pane(0, v1, m - w * 0.12, w * 0.3, 0.025, 0.05, wd);
    for (let k = 1; k < fl; k++) {
      const y = k * fh + 0.026, top = k === fl - 1;
      if (top) {
        // continuous carved top-floor window leaning out
        p.box(m - w * 0.42, v1, m + w * 0.42, v1 + 0.03, y - 0.01, 0.078, wd);
        p.box(m - w * 0.45, v1 - 0.006, m + w * 0.45, v1 + 0.036, y - 0.018, 0.01, sill);
        for (let q = 0; q < 3; q++) p.pane(0, v1 + 0.03, m + (q - 1) * w * 0.27, w * 0.18, y + 0.004, 0.048, '#b07a4e', 0.006, lat);
      } else {
        p.box(m - w * 0.25, v1, m + w * 0.25, v1 + 0.018, y - 0.008, 0.074, wd);
        p.box(m - w * 0.31, v1 - 0.006, m + w * 0.31, v1 + 0.023, y - 0.016, 0.01, sill);
        p.pane(0, v1 + 0.018, m, w * 0.34, y + 0.004, 0.048, '#b07a4e', 0.006, lat);
        for (const s of [-1, 1]) p.pane(0, v1, m + s * w * 0.4, w * 0.09, y + 0.006, 0.036, wd, 0.006, lat);
      }
    }
    p.roof(a - (i ? 0 : 0.03), v0 - 0.03, b + (i === n - 1 ? 0.03 : 0), v1 + 0.048, H + 0.012 + (i % 2) * 0.004, 0.11, tl, { ridgeU: true, wall: br[i % 3], trim: wd, ov: 0.01 });
    for (const q of [0.05, 0.5, 0.95]) p.strut([a + w * q, H - 0.05, v1 + 0.004], [a + w * q, H + 0.008, v1 + 0.05], 0.005, '#9a6a44');
    if (i === n - 1) {
      p.box(b - 0.002, v0 + 0.004, b + 0.006, v1 - 0.004, fh, 0.009, sill);
      for (let k = 1; k < fl; k++) {
        for (const v of [-0.3, -0.18, -0.06]) {
          p.box(b, v - 0.034, b + 0.012, v + 0.034, k * fh + 0.018, 0.072, wd);
          p.box(b - 0.006, v - 0.042, b + 0.016, v + 0.042, k * fh + 0.01, 0.009, sill);
          p.pane(1, b + 0.012, v, 0.046, k * fh + 0.03, 0.048, '#b07a4e', 0.006, lat);
        }
      }
      for (const v of [-0.37, -0.24, -0.12, 0]) p.strut([b + 0.004, H - 0.05, v], [b + 0.034, H + 0.006, v], 0.005, '#9a6a44');
    }
  });
  // stone-paved court with brick bands, well, drying mats of chillies and grain, low side range
  p.pave(-0.44, 0.09, 0.44, 0.45, '#ddd0b6');
  p.pave(-0.4, 0.2, 0.4, 0.22, '#c08a6a', 2);
  p.pave(-0.4, 0.34, 0.4, 0.36, '#c08a6a', 2);
  p.box(-0.45, 0.12, -0.28, 0.42, 0, 0.11, br[1]);
  p.roof(-0.45, 0.12, -0.28, 0.42, 0.11, 0.075, tl, { ridgeU: false, wall: br[1], trim: wd, ov: 0.022 });
  for (const v of [0.18, 0.27, 0.36]) p.pane(1, -0.28, v, 0.05, 0.03, 0.05, wd, 0.006, lat);
  p.cyl(0.02, 0.28, 0, 0.055, 0.035, '#c98f6c', 0.055, '#3f6f7a', 10);
  p.lantern(0.0, 0.085, 0.075);
  detail(p.f, () => {
    p.box(0.16, 0.26, 0.25, 0.32, 0.006, 0.004, '#c2442f');
    p.box(0.3, 0.24, 0.41, 0.32, 0.006, 0.004, '#e0bc5a');
    for (let i = 0; i < 4; i++) p.cyl(0.16 + i * 0.06, 0.41, 0, 0.018, 0.026, '#b8663f', 0.012, '#6fae4a', 7);
  });
  p.tree(0.42, 0.4, 0.4);
});

/** 28. Houses on the old bridge: a stone bridge across the lot with crooked timber and plaster houses standing on the piers, struts out over the water. */
const buildBridgeHouses = keepColours((lot: Lot): void => {
  const p = pen(lot, 28, TZ);
  p.yard('#74a04c');
  p.water(-0.34, -0.478, 0.34, 0.478, '#a89c84', '#3f8fa8');
  const st = '#b8ab92', vb0 = -0.24, vb1 = 0.12, H = 0.15, na = p.by(3, 4, 5);
  p.box(-0.47, vb0, 0.47, vb1, 0, H, st, '#a89c84');
  row(-0.34, 0.34, na, (i, a, b) => {
    p.arch(0, vb1, (a + b) / 2, (b - a) * 0.76, 0.006, 0.122, '#24424e', false, 0.004);
    p.arch(0, vb1, (a + b) / 2, (b - a) * 0.86, 0.006, 0.134, shade(rgb(st), 1.14), false, 0.002);
    if (i > 0) p.prism([[a + 0.026, vb1], [a - 0.026, vb1], [a, vb1 + 0.07]], 0, 0.11, shade(rgb(st), 0.92), shade(rgb(st), 1.1));
  });
  p.box(-0.47, vb1, 0.47, vb1 + 0.012, H - 0.012, 0.014, shade(rgb(st), 1.12));
  const n = p.by(5, 8, 11), cs = ['#e8b45a', '#d9785a', '#efe2c4', '#8fb0a0', '#e6c890', '#c8604a'], rf = ['#a34e36', '#7f4a3a', '#b35f42'];
  row(-0.42, 0.42, n, (i, a, b) => {
    const m = (a + b) / 2, w = b - a, two = i % 3 !== 1, h = two ? 0.2 : 0.13, c = cs[i % 6], o = i % 2 ? 0.05 : 0.028;
    p.box(a, vb0 + 0.05, b, vb1 + 0.006, H + 0.004, 0.09, c);
    p.box(a + 0.001, vb0 + 0.03, b - 0.001, vb1 + o, H + 0.094, h - 0.09, c);
    p.box(a + 0.003, vb1, b - 0.003, vb1 + o + 0.004, H + 0.088, 0.008, '#5a3d2a');
    for (const s of [0.14, 0.86]) p.strut([a + w * s, H + 0.03, vb1 + 0.008], [a + w * s, H + 0.09, vb1 + o], 0.005, '#5a3d2a');
    p.pane(0, vb1 + 0.006, m, w * 0.5, H + 0.032, 0.04, '#5a3d2a');
    p.pane(0, vb1 + o, m, w * 0.5, H + 0.112 - (two ? 0 : 0.012), two ? 0.05 : 0.026, '#f3ead4');
    p.roof(a + 0.001, vb0 + 0.03, b - 0.001, vb1 + o, H + h + 0.004, two ? 0.12 : 0.09, rf[i % 3], { ridgeU: i % 3 === 1, wall: c, trim: '#5a3d2a', ov: 0.008 });
    if (two) p.pane(0, vb1 + o, m, w * 0.24, H + h + 0.022, 0.034, '#5a3d2a');
    if (i % 2 === 0) p.stack(a + w * 0.3, -0.13, H + h + 0.05, 0.11, '#a0583f', 0.032);
    if (i === n - 1) p.pane(1, b, -0.05, 0.08, H + 0.112, 0.045, '#f3ead4');
  });
  // bridge-head gates, lanterns, boats, banks
  for (const u of [-0.445, 0.445]) {
    p.box(u - 0.022, vb1 - 0.05, u + 0.022, vb1, H, 0.1, st, '#8f8570');
    p.lantern(u, vb1 - 0.02, H + 0.112);
  }
  p.prism([[0.08, 0.4], [0.07, 0.28], [0.01, 0.28], [0.0, 0.4], [0.04, 0.45]], 0.006, 0.032, '#8a4a30', '#6a4632');
  for (const v of [0.31, 0.37]) p.box(0.012, v, 0.068, v + 0.014, 0.03, 0.006, '#d9b07a');
  p.prism([[-0.16, 0.36], [-0.17, 0.27], [-0.22, 0.27], [-0.23, 0.36], [-0.195, 0.41]], 0.006, 0.026, '#3f6f8a', '#c79a68');
  p.trees([[-0.42, 0.3, 0.48], [0.42, 0.34, 0.5], [0.42, -0.38, 0.45], [-0.42, -0.4, 0.42]]);
  p.shrubs(0.38, 0.18, 0.44, 0.24, 3, '#5f9a45');
});

// ============================================================================
// TOWNHOUSES, AGE II (7)
// ============================================================================

/** 29. Weavers' loft cottages (Pennine Yorkshire): gritstone row with an unbroken run of mullioned lights along the top floor for the looms, tenter frames of cloth in front. */
const buildWeavers = keepColours((lot: Lot): void => {
  const p = pen(lot, 29, TZ);
  p.yard('#87a356');
  const st = '#c0a070', dk = '#a58658', n = p.by(3, 5, 7), v0 = -0.4, v1 = -0.02, fl = p.by(3, 3, 4);
  const H = fl * 0.1 + 0.02;
  p.box(-0.45, v0, 0.45, v1, 0, H, st);
  p.box(-0.452, v0 - 0.002, 0.452, v1 + 0.004, 0.095, 0.007, '#e0c698');
  row(-0.45, 0.45, n, (i, a, b) => {
    const m = (a + b) / 2, w = b - a;
    for (let k = 0; k < fl; k++) {
      const top = k > 0 && k >= fl - 2 + (fl > 3 ? 0 : 1), y = k * 0.1 + 0.036;
      if (top) {
        // weavers' window: many narrow lights behind stone mullions
        const q = p.by(6, 7);
        p.panel(0, v1, a + 0.012, b - 0.012, y - 0.012, y + 0.056, '#e6cfa2', 0.003);
        for (let j = 0; j < q; j++) p.pane(0, v1, a + 0.022 + ((w - 0.044) * (j + 0.5)) / q, ((w - 0.044) / q) * 0.7, y - 0.003, 0.05, null, 0.004);
      } else p.pane(0, v1, m - w * 0.16, w * 0.34, y, 0.04, '#e6cfa2');
    }
    for (let k = 1; k < fl - 1 && fl === 3; k++) p.pane(0, v1, m + w * 0.24, w * 0.24, k * 0.1 + 0.036, 0.04, '#e6cfa2');
    p.entry(v1, m + w * 0.26, ['#2f5f4a', '#7a2f2f', '#2f4a7a'][i % 3]);
    p.box(m - w * 0.4, v1 + 0.03, m + w * 0.12, v1 + 0.038, 0, 0.03, dk);
    p.stack(a + 0.035, (v0 + v1) / 2, H + 0.08, 0.12, dk, 0.05);
  });
  p.win(-0.45, v0, 0.45, v1, [1], [0.036, 0.136, 0.236].slice(0, fl), { tr: '#e6cfa2', dens: 5, h: 0.04 });
  p.roof(-0.45, v0, 0.45, v1, H, 0.13, '#7a7468', { ridgeU: true, wall: st, trim: dk, ov: 0.014 });
  // outside stair to the taking-in door on the gable end
  for (let k = 0; k < 6; k++) p.box(0.45, -0.36, 0.472, -0.12 - k * 0.03, k * 0.018, 0.018, dk);
  // tenter frames with cloth
  p.pave(-0.47, 0.03, 0.47, 0.1, '#b8a584');
  const cl = ['#b8403a', '#e8dcc0', '#33608f', '#d9a63a'];
  for (let i = 0; i < 4; i++) {
    const v = 0.17 + i * 0.075;
    p.posts(-0.42, v, 0.2, v, 5, 0, 0.062, '#6f5640', 0.008);
    p.box(-0.42, v - 0.003, 0.2, v + 0.003, 0.055, 0.006, '#6f5640');
    if (!p.boarded) for (const [a, b] of [[-0.4, -0.12], [-0.08, 0.18]] as const) p.box(a, v - 0.002, b, v + 0.002, 0.014, 0.04, cl[(i + (a > -0.2 ? 1 : 0)) % 4]);
  }
  p.box(0.28, 0.2, 0.42, 0.34, 0, 0.08, st);
  p.roof(0.28, 0.2, 0.42, 0.34, 0.08, 0.06, '#7a7468', { ridgeU: true, wall: st, trim: dk, ov: 0.012 });
  p.panel(0, 0.34, 0.32, 0.38, 0, 0.055, '#4a3a2c');
  p.fence(-0.47, 0.462, 0.47, 0.462, 0.034, dk, 0.02);
  p.trees([[0.4, 0.42, 0.36], [-0.43, -0.44, 0.3]]);
});

/** 30. Back-to-back court (Birmingham / Leeds): two brick blocks end-on to the street, one room deep on each face, washing strung across the cobbled court to the wash-house. */
const buildBackToBack = keepColours((lot: Lot): void => {
  const p = pen(lot, 30, TZ);
  p.yard('#9a8f82');
  const br = ['#a34a35', '#b25a3e'], fl = p.by(3, 3, 4), H = fl * 0.098 + 0.02, n = p.by(3, 5, 7);
  [[-0.45, -0.17], [0.17, 0.45]].forEach(([a, b], g) => {
    const c = br[g];
    p.box(a, -0.44, b, 0.32, 0, H, c);
    p.roof(a, -0.44, b, 0.32, H, 0.11, '#5f6872', { ridgeU: false, wall: c, trim: '#d9c6a4', ov: 0.01 });
    for (let i = 0; i < n; i++) {
      const w = 0.76 / n, v = -0.44 + w * (i + 0.5);
      for (const s of [1, 3] as const) {
        const e = s === 1 ? b : a;
        p.door(s, e, v + w * 0.22, ['#2f5f4a', '#6f2f2f', '#2f4a6f', '#a8803a'][(i + s) % 4]);
        for (let k = 0; k < fl; k++) p.pane(s, e, v - w * 0.16, w * 0.34, k * 0.098 + 0.032, 0.046, '#e6d6b4');
      }
      p.stack((a + b) / 2, v + w * 0.46, H + 0.07, 0.11, c, 0.046);
    }
    // corner shop and window rows on the street gable
    p.box(a + 0.02, 0.32, b - 0.02, 0.33, 0.075, 0.018, g ? '#2f6a55' : '#33558a');
    p.pane(0, 0.32, (a + b) / 2 - 0.03, 0.14, 0.016, 0.052, '#e6d6b4');
    p.door(0, 0.32, b - 0.06, g ? '#2f6a55' : '#33558a');
    p.lantern(b - 0.02, 0.336, 0.07);
    for (let k = 1; k < fl; k++) for (const u of [-0.07, 0.07]) p.pane(0, 0.32, (a + b) / 2 + u, 0.055, k * 0.098 + 0.032, 0.046, '#e6d6b4');
    p.pane(0, 0.32, (a + b) / 2, 0.045, H + 0.022, 0.036, '#e6d6b4');
  });
  // wash-house with a chimney, pump, privies
  p.box(-0.12, -0.44, 0.12, -0.28, 0, 0.09, '#a8543c');
  p.roof(-0.12, -0.44, 0.12, -0.28, 0.09, 0.06, '#6a737c', { ridgeU: true, wall: '#a8543c', ov: 0.01 });
  p.stack(0.08, -0.38, 0.11, 0.14, '#a34a35', 0.036);
  p.panel(0, -0.28, -0.03, 0.03, 0, 0.062, '#3f5f4f');
  p.post(-0.09, -0.12, 0, 0.055, '#3f5a4a', 0.014);
  p.pave(-0.15, -0.27, 0.15, 0.47, '#7f776c');
  // washing lines across the court
  if (!p.boarded) {
    const cl = ['#f0ece0', '#d65a4a', '#4f86ba', '#efc84a', '#f0ece0', '#6fae7a'];
    for (let i = 0; i < p.by(3, 4, 5); i++) {
      const v = -0.18 + i * 0.13, y = 0.17 + (i % 2) * 0.05;
      p.strut([-0.17, y + 0.012, v], [0.17, y + 0.012, v], 0.002, '#d8d0c0');
      for (let k = 0; k < 5; k++) p.box(-0.145 + k * 0.06, v - 0.002, -0.105 + k * 0.06, v + 0.002, y - 0.032, 0.042, cl[(k + i * 2) % 6]);
    }
  }
  p.pave(-0.47, 0.34, 0.47, 0.42, '#b9ac98', 2);
  p.lamp(-0.14, 0.38);
  p.bins(0.2, 0.37);
  p.trees([[0, 0.44, 0.3]]);
});

/** 31. Colliery row with allotments: one long low brick terrace at the back and a strip of garden per house, sheds, leeks, a pigeon loft. */
const buildCollieryRow = keepColours((lot: Lot): void => {
  const p = pen(lot, 31, TZ);
  p.yard('#8f8a72');
  const n = p.by(4, 6, 8), v0 = -0.42, v1 = -0.16, br = '#b0573c', cr = '#e9d6ae';
  p.box(-0.46, v0, 0.46, v1, 0, 0.135, br);
  const rf = p.roof(-0.46, v0, 0.46, v1, 0.135, 0.12, '#5c6771', { ridgeU: true, wall: br, trim: cr, ov: 0.012 });
  row(-0.46, 0.46, n, (i, a, b) => {
    const m = (a + b) / 2, w = b - a, door = ['#2f6f5a', '#b83a34', '#2f558a', '#e0a83a'][i % 4];
    p.panel(0, v1, m - w * 0.36, m + w * 0.02, 0.028, 0.096, cr, 0.002);
    p.pane(0, v1, m - w * 0.17, w * 0.3, 0.038, 0.048, null, 0.004);
    p.entry(v1, m + w * 0.24, door);
    rf.lay((i + 0.34) / n, (i + 0.5) / n, 0.3, 0.55, '#8fb4c6');
    p.stack(b - 0.016, (v0 + v1) / 2, 0.2, 0.12, '#a04e36', 0.05);
    // the garden strip
    p.fence(a, -0.08, a, 0.42, 0.024, '#c9b48c');
    const kind = i % 4, g0 = a + w * 0.14, g1 = b - w * 0.14;
    p.pave(m + w * 0.18, v1 + 0.02, m + w * 0.3, 0.44, '#c2b190', 2);
    if (kind === 0) p.beds(g0, 0, m + w * 0.12, 0.28, 5, ['#6fae5a', '#3f8a4a']);
    else if (kind === 1) {
      p.pave(g0, -0.02, m + w * 0.12, 0.26, '#7fb04e');
      p.shrubs(g0 + 0.01, 0.0, g0 + 0.01, 0.24, 5, '#d8506a', 0.018);
    } else if (kind === 2) p.beds(g0, 0, m + w * 0.12, 0.28, 4, ['#d9a83a', '#c85a7a', '#7f6ac0']);
    else p.beds(g0, 0, m + w * 0.12, 0.28, 4, ['#4d9a55', '#a5b84a']);
    // shed or pigeon loft at the lane end
    if (kind === 2) {
      p.box(g0, 0.3, g1, 0.4, 0.03, 0.08, '#f0ead8');
      for (let q = 0; q < 4; q++) p.panel(0, 0.4, g0 + ((g1 - g0) * (q + 0.2)) / 4, g0 + ((g1 - g0) * (q + 0.8)) / 4, 0.03, 0.108, q % 2 ? '#3f7fb0' : '#d8483c', 0.003);
      p.sheet(g0, 0.3, g1, 0.4, 0.11, [0.01, 0.01, 0.035, 0.035], '#6a5442', '#f0ead8', 0.01);
      p.posts(g0 + 0.01, 0.31, g1 - 0.01, 0.31, 2, 0, 0.03, '#6a5442');
    } else {
      p.box(g0, 0.31, m + w * 0.1, 0.4, 0, 0.066, ['#5f7f5a', '#8a5f40', '#5f7f8a', '#a8683f'][kind]);
      p.sheet(g0, 0.31, m + w * 0.1, 0.4, 0.066, [0.028, 0.028, 0.004, 0.004], '#4f565c', ['#5f7f5a', '#8a5f40', '#5f7f8a', '#a8683f'][kind], 0.008);
      p.door(0, 0.4, (g0 + m + w * 0.1) / 2, '#4a3a2e', 0, 0.034, 0.05);
    }
  });
  p.fence(0.46, -0.08, 0.46, 0.42, 0.024, '#c9b48c');
  p.pave(-0.47, 0.425, 0.47, 0.475, '#6f6a62');
  p.pave(-0.46, v1, 0.46, -0.09, '#a89c86');
  p.laundry(-0.2, 0.02, -0.115);
  p.trees([[0.4, 0.24, 0.32], [-0.1, 0.24, 0.3]]);
});

/** 32. Three-decker row (New England mill towns): separate wooden houses three flats high, each with a stack of bay windows beside a stack of porches under a bracketed flat roof. */
const buildTripleDecker = keepColours((lot: Lot): void => {
  const p = pen(lot, 32, TZ);
  p.yard('#83a85a');
  const n = p.by(3, 4, 6), cs = ['#d9b04a', '#7fa8a0', '#c8694a', '#8fb06a', '#6f92b8', '#d9a08a'], wh = '#f6f0e0', fl = 3, fh = 0.112;
  row(-0.46, 0.46, n, (i, a0, b0) => {
    const g = (b0 - a0) * 0.12, a = a0 + g, b = b0 - g, w = b - a, m = (a + b) / 2, c = cs[i % 6], v0 = -0.34, v1 = 0.12, H = fl * fh + 0.02;
    p.box(a, v0, b, v1, 0, H, c, '#8a857c');
    p.win(a, v0, b, v1, [1, 3], [0.045, 0.045 + fh, 0.045 + 2 * fh], { tr: wh, dens: 6, h: 0.054, wf: 0.4 });
    detail(p.f, () => {
      for (let k = 1; k < 12; k++) p.panel(1, b, v0 + 0.004, v1 - 0.004, k * 0.029, k * 0.029 + 0.003, shade(rgb(c), 0.8), 0.002);
    });
    // left half: a coloured bay with panes on its front and side; right half: open porches one above another
    const x = m - w * 0.02, bv = v1 + 0.05, pv = v1 + 0.045;
    p.box(a, v1, x, bv, 0, H, shade(rgb(c), 1.08));
    for (let k = 0; k < fl; k++) {
      const y = k * fh + 0.016;
      p.pane(0, bv, (a + x) / 2, w * 0.34, y + 0.026, 0.062, wh);
      p.pane(1, x, v1 + 0.024, 0.026, y + 0.03, 0.054, wh);
      if (k) p.box(a - 0.003, v1 - 0.006, x + 0.003, bv + 0.004, y - 0.012, 0.01, wh);
      p.box(x, v1, b, pv, y - 0.012, 0.012, wh, '#c9a67c');
      p.post(b - 0.008, pv - 0.006, y, fh - 0.012, wh, 0.013);
      p.box(x, pv - 0.009, b, pv - 0.003, y + 0.028, 0.006, wh);
      detail(p.f, () => {
        for (let j = 1; j < 4; j++) p.post(x + ((b - x) * j) / 4, pv - 0.006, y, 0.028, wh, 0.004);
      });
      p.door(0, v1, x + w * 0.16, ['#8a3a30', '#3f5f7a', '#4a6a4a'][(k + i) % 3], y, 0.04, 0.08);
      p.pane(0, v1, b - w * 0.12, w * 0.14, y + 0.03, 0.054, wh);
    }
    p.lantern(b - w * 0.04, pv + 0.006, 0.08);
    p.box(a - 0.01, v0 - 0.01, b + 0.01, bv + 0.01, H, 0.014, wh);
    p.box(a - 0.015, v0 - 0.015, b + 0.015, bv + 0.016, H + 0.014, 0.012, wh);
    // roof: tar field inside the white cornice, hatch, skylight, drying deck
    const rt = H + 0.026;
    p.box(a + 0.004, v0 + 0.004, b - 0.004, bv - 0.004, rt, 0.004, ['#8f8a86', '#a59a8c', '#84888c'][i % 3]);
    detail(p.f, () => {
      for (let j = 0; j < 6; j++) p.box(a + (w * (j + 0.4)) / 6, bv + 0.01, a + (w * (j + 0.6)) / 6, bv + 0.015, H - 0.012, 0.026, wh);
    });
    p.box(m - 0.035, -0.29, m + 0.045, -0.2, rt + 0.004, 0.05, c, '#d8d0c0');
    p.box(a + 0.02, -0.11, b - 0.02, 0.05, rt + 0.004, 0.008, '#a87c50', i % 2 ? '#c9a070' : '#b98e62');
    if (i % 2) p.laundry(a + 0.03, b - 0.03, -0.03, rt + 0.012);
    else p.parasol(m, -0.03, ['#d8583a', '#e8c04a', '#3f8a9a'][i % 3], rt + 0.012);
    p.stack(a + 0.03, -0.155, rt + 0.004, 0.06, '#a4523c', 0.036);
    for (let k = 0; k < 2; k++) p.box(x + w * 0.04, pv, x + w * 0.3, pv + 0.036 - k * 0.018, k * 0.008, 0.008, '#b8b0a0');
    if (i % 2 === 0) p.tree(m, -0.41, 0.4);
    else p.box(m - 0.05, -0.45, m + 0.05, -0.38, 0, 0.07, '#8f7a5c', '#6f655a');
    p.pave(m + w * 0.2, v1 + 0.13, m + w * 0.4, 0.46, '#cfc6b4');
    p.fence(a0 + 0.006, 0.4, m + w * 0.18, 0.4, 0.03, '#5a6066', 0.005);
    if (i % 2) p.car(a - g, -0.2, false, i);
    p.shrubs(a + 0.02, 0.27, m + w * 0.1, 0.27, 3, i % 2 ? '#c85a80' : '#5f9a45', 0.022);
    if (i % 2 === 0) p.tree(m - w * 0.2, 0.34, 0.34);
  });
});

/** 33. Circus terrace (Georgian circular street): a ring of three-storey stone houses broken by three streets, round a railed green with one old plane tree. */
const buildCircus = keepColours((lot: Lot): void => {
  const p = pen(lot, 33, TZ);
  p.yard('#a79c88');
  const n = 30, st = '#e0c48c', pale = '#f3e4bf', sl = '#66727c', R = 0.46, r = 0.28, H = 0.33, gap = (i: number): boolean => [7, 8, 17, 18, 27, 28].includes(i);
  p.cyl(0, 0, 0, 0.272, 0.01, '#8f8676', 0.272, '#8f8676', 30);
  p.cyl(0, 0, 0.01, 0.17, 0.008, '#c9bfa8', 0.17, '#6fa84a', 24);
  annulus(p, n, R, r, 0, 0, 0, H, st, sl, gap);
  // cornices, mansard ring and the two visible window rings
  for (const [y, h, d] of [[H - 0.024, 0.014, 0.012], [0.108, 0.01, 0.005]] as const) {
    annulus(p, n, R + d, R, 0, 0, y, h, pale, pale, gap);
    annulus(p, n, r, r - d, 0, 0, y, h, pale, pale, gap);
  }
  annulus(p, n, R - 0.03, r + 0.03, 0, 0, H, 0.055, sl, shade(rgb(sl), 1.2), gap);
  const O = ngon(n, R, undefined), I = [...ngon(n, r, undefined)].reverse(), iGap = (i: number): boolean => gap(n - 2 - i < 0 ? n - 1 : n - 2 - i);
  for (const y of [0.03, 0.135, 0.235]) {
    p.ringPanes(O, y, 0.056, 1.4, 0.42, gap);
    p.ringPanes(I, y, 0.056, 1, 0.46, iGap);
  }
  detail(p.f, () => {
    // paired columns on the court face and a chimney per party wall
    ngon(n, r - 0.008, undefined).forEach(([u, v], i) => {
      if (gap(i) || gap((i + n - 1) % n)) return;
      for (const y of [0, 0.118, 0.218]) p.post(u, v, y, 0.09, pale, 0.009);
    });
  });
  for (let i = 0; i < n; i += 2) {
    if (gap(i) || gap((i + n - 1) % n)) continue;
    const a = Math.PI / n - (i / n) * Math.PI * 2, q = (R + r) / 2;
    p.stack(Math.cos(a) * q, Math.sin(a) * q, H + 0.05, 0.05, '#c9a870', 0.036);
  }
  // the green
  p.cyl(0, 0, 0.018, 0.026, 0.14, '#8a7458', 0.018, undefined, 8);
  for (const [du, dv, y, q] of [[-0.06, 0.02, 0.13, 0.095], [0.06, 0.03, 0.14, 0.09], [0, -0.05, 0.18, 0.1]] as const) p.dome(du, dv, y, q, 0.09, shade(rgb('#5a9c40'), 0.94 + y * 0.6), 9, 4);
  for (const a of [0.6, 2.2, 3.9, 5.4]) p.lantern(Math.cos(a) * 0.18, Math.sin(a) * 0.18, 0.05);
  detail(p.f, () => ngon(24, 0.175, undefined).forEach(([u, v]) => p.post(u, v, 0.01, 0.03, '#3f474e', 0.004)));
  p.trees([[-0.44, 0.44, 0.34], [0.44, 0.44, 0.34], [0.44, -0.44, 0.36], [-0.44, -0.44, 0.36]]);
});

/** 34. Garden-city cottage court (Letchworth / Hampstead, 1900s-20s): roughcast cottages in a U round a shared green, big swept tile roofs and paired front gables. */
const buildGardenCityCourt = keepColours((lot: Lot): void => {
  const p = pen(lot, 34, TZ);
  p.yard('#79ad4c');
  const wl = '#f3e6c8', rf = '#b35a3c', gn = '#3f6f58', br = '#a8553e';
  const back = p.by(3, 5, 7), side = p.by(2, 3, 4);
  p.box(-0.46, -0.44, 0.46, -0.18, 0, 0.17, wl);
  p.box(-0.464, -0.444, 0.464, -0.176, 0, 0.022, br);
  p.roof(-0.46, -0.44, 0.46, -0.18, 0.17, 0.17, rf, { kind: 'hip', ridgeU: true, trim: '#7d4630', ov: 0.026 });
  row(-0.2, 0.2, back - 1, (_i, a, b) => {
    const m = (a + b) / 2;
    p.pane(0, -0.18, m - 0.03, 0.05, 0.05, 0.044, gn);
    p.door(0, -0.18, m + 0.04, gn);
    p.pane(0, -0.18, m, 0.06, 0.12, 0.034, gn);
  });
  for (const g of [-1, 1]) {
    const a = g < 0 ? -0.46 : 0.22, b = g < 0 ? -0.22 : 0.46;
    p.box(a, -0.18, b, 0.24, 0, 0.165, wl);
    p.box(a - 0.004, -0.17, b + 0.004, 0.244, 0, 0.022, br);
    p.roof(a, -0.24, b, 0.24, 0.165, 0.18, rf, { kind: 'clipped_gable', ridgeU: false, wall: wl, trim: '#7d4630', ov: 0.022 });
    for (let i = 0; i < side; i++) {
      const v = -0.14 + (0.36 * (i + 0.5)) / side, w = 0.36 / side;
      for (const s of [1, 3] as const) {
        const e = s === 1 ? b : a;
        p.pane(s, e, v - w * 0.2, w * 0.34, 0.05, 0.044, gn);
        p.pane(s, e, v - w * 0.2, w * 0.34, 0.118, 0.034, gn);
        p.door(s, e, v + w * 0.24, gn);
      }
      p.stack((a + b) / 2, v + w * 0.4, 0.29, 0.14, br, 0.046);
    }
    // twin tile-hung bay on the street gable
    const m = (a + b) / 2;
    p.box(m - 0.07, 0.24, m + 0.07, 0.275, 0, 0.09, br);
    p.lean(0, m - 0.075, m + 0.075, 0.24, 0.042, 0.115, 0.09, rf);
    p.pane(0, 0.275, m, 0.1, 0.028, 0.046, wl);
    p.pane(0, 0.24, m, 0.09, 0.125, 0.034, gn);
    p.pane(0, 0.24, m, 0.05, 0.2, 0.036, gn);
    p.lantern(m + g * -0.09, 0.255, 0.07);
    // entry gable against the back range
    p.box(g * 0.12 - 0.055, -0.2, g * 0.12 + 0.055, -0.145, 0.09, 0.08, wl);
    p.roof(g * 0.12 - 0.055, -0.3, g * 0.12 + 0.055, -0.145, 0.17, 0.09, rf, { ridgeU: false, wall: wl, trim: '#7d4630', ov: 0.014 });
    p.stack(g * 0.05, -0.31, 0.3, 0.12, br, 0.05);
  }
  p.pave(-0.19, -0.13, 0.19, 0.24, '#d0bd94');
  p.pave(-0.13, -0.08, 0.13, 0.2, '#86bb56', 2);
  p.pave(-0.03, 0.2, 0.03, 0.47, '#d0bd94', 2);
  p.tree(0, 0.05, 0.55);
  p.hedge(-0.46, 0.4, -0.06, 0.44, 0.04);
  p.hedge(0.06, 0.4, 0.46, 0.44, 0.04);
  p.shrubs(-0.42, 0.33, -0.24, 0.33, 5, '#d2587a');
  p.shrubs(0.24, 0.33, 0.42, 0.33, 5, '#e0b23a');
  for (const g of [-1, 1]) for (const u of [0.05, 0.055]) if (u === 0.05) p.box(g * u - 0.01, 0.395, g * u + 0.01, 0.445, 0, 0.055, br);
  p.box(-0.06, 0.41, 0.06, 0.43, 0.055, 0.02, rf);
});

/** 35. Flatiron corner houses: a wedge of narrow Victorian houses filling a sharp street junction, coming to a point at a round cone-roofed turret. */
const buildFlatironHouses = keepColours((lot: Lot): void => {
  const p = pen(lot, 35, TZ);
  p.yard('#a39886');
  const n = p.by(3, 4, 5), fl = p.by(3, 4, 4), cs = ['#b5533c', '#d9b26a', '#7f9a8a', '#c8785a', '#8f6a7a', '#e0c79a'], wh = '#f4ead2';
  const A: Pt2 = [-0.43, 0.06], B: Pt2 = [0.34, 0.34], C: Pt2 = [0.06, -0.43], S: Pt2 = [-0.2, -0.2];
  const L = (a: Pt2, b: Pt2, t: number): Pt2 => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
  for (let i = 0; i < n; i++) {
    for (const g of [0, 1]) {
      const t0 = i / n, t1 = (i + 1) / n, F0 = L(g ? C : A, B, t0), F1 = L(g ? C : A, B, t1), S0 = L(S, B, t0 * 0.98), S1 = L(S, B, t1 * 0.98);
      const ring: Pt2[] = g ? [F1, F0, S0, S1] : [F0, F1, S1, S0];
      const c = cs[(i * 2 + g) % 6], h = fl * 0.104 + 0.026, e = 0;
      p.prism(ring, 0, h, c, '#8f8880');
      // cornice and coloured shopfront/ground band on the street edge only
      const du = F1[0] - F0[0], dv = F1[1] - F0[1], q = Math.hypot(du, dv), nx = (g ? 1 : -1) * dv / q, nz = (g ? -1 : 1) * du / q;
      const o = (P: Pt2, d: number): Pt2 => [P[0] + nx * d, P[1] + nz * d];
      const lip = (y: number, hh: number, d: number, k: Col): void => {
        const r: Pt2[] = g ? [o(F1, d), o(F0, d), o(F0, -0.012), o(F1, -0.012)] : [o(F0, d), o(F1, d), o(F1, -0.012), o(F0, -0.012)];
        p.prism(r, y, y + hh, k, k);
      };
      lip(h, 0.024, 0.016, wh);
      lip(0.092, 0.01, 0.01, wh);
      for (let k = 0; k < fl; k++) p.ringPanes(ring, k * 0.104 + (k ? 0.034 : 0.02), k ? 0.052 : 0.058, 2, k ? 0.46 : 0.62, (j) => j !== e);
      // one slate mansard running the length of the wedge, cut by thin pale party walls
      const sp = (P: Pt2, d: number): Pt2 => [P[0] - nx * d, P[1] - nz * d];
      const lo: Pt2[] = g ? [sp(F1, 0.008), sp(F0, 0.008), S0, S1] : [sp(F0, 0.008), sp(F1, 0.008), S1, S0];
      const hiF = (P: Pt2, Q: Pt2): Pt2 => L(P, Q, 0.3);
      const hi: Pt2[] = g ? [hiF(F1, S1), hiF(F0, S0), S0, S1] : [hiF(F0, S0), hiF(F1, S1), S1, S0];
      p.prism(lo, h, h + 0.075, '#5f7180', '#8d99a2', hi);
      const dl = Math.hypot(F1[0] - F0[0], F1[1] - F0[1]), wx = ((F1[0] - F0[0]) / dl) * 0.007, wz = ((F1[1] - F0[1]) / dl) * 0.007;
      const F = L(F0, S0, 0.02), pw: Pt2[] = [[F[0] - wx, F[1] - wz], [F[0] + wx, F[1] + wz], [S0[0] + wx, S0[1] + wz], [S0[0] - wx, S0[1] - wz]];
      p.prism(g ? [pw[1], pw[0], pw[3], pw[2]] : pw, h - 0.004, h + 0.09, '#e6dcc6', '#f2ead8');
      p.stack(S0[0] * 0.5 + S1[0] * 0.5, S0[1] * 0.5 + S1[1] * 0.5, h, 0.12, '#a0563f', 0.036);
    }
  }
  // turret at the point
  const H = fl * 0.104 + 0.06, R = 0.09, tu = 0.335, tv = 0.335;
  const T = ngon(14, R, undefined, tu, tv);
  p.prism(T, 0, H, '#c9503c', wh);
  for (let k = 1; k < fl; k++) p.ringPanes(T, k * 0.104 + 0.034, 0.054, 1, 0.55);
  p.ringPanes(T, 0.016, 0.066, 1, 0.8);
  p.cyl(tu, tv, 0.092, R + 0.01, 0.012, wh, R + 0.01, undefined, 14);
  p.cyl(tu, tv, H, R + 0.016, 0.018, wh, R + 0.016, undefined, 14);
  p.cyl(tu, tv, H + 0.018, R + 0.008, 0.16, '#5f7f86', 0, undefined, 14);
  p.cyl(tu, tv, H + 0.165, 0.007, 0.05, '#d7b14a', 0.003, undefined, 6);
  p.lantern(tu + 0.07, tv + 0.075, 0.08);
  // pavements follow the wedge, small garden behind
  p.pave(-0.47, 0.42, 0.47, 0.475, '#7c766c');
  p.pave(0.42, -0.47, 0.475, 0.42, '#7c766c', 2);
  p.pave(-0.47, -0.47, -0.22, -0.02, '#7fae52');
  p.shrubs(-0.44, -0.06, -0.28, -0.1, 4, '#c85a72');
  p.tree(-0.38, -0.36, 0.5);
  // both pavements: planted strip along the kerb, street trees, cafe tables under the shopfronts
  p.pave(-0.46, 0.22, -0.2, 0.4, '#7fae52', 2);
  p.pave(0.22, -0.46, 0.4, -0.2, '#7fae52', 3);
  p.hedge(-0.45, 0.385, 0.16, 0.408, 0.03);
  p.hedge(0.385, -0.45, 0.408, 0.16, 0.03);
  p.shrubs(-0.43, 0.35, -0.22, 0.35, 5, '#d9688a');
  p.shrubs(0.35, -0.43, 0.35, -0.22, 5, '#e0b24a');
  p.trees([[-0.4, 0.27, 0.46], [-0.25, 0.3, 0.42], [-0.04, 0.345, 0.38], [0.27, -0.4, 0.46], [0.3, -0.25, 0.42], [0.345, -0.04, 0.38]]);
  for (const [t, k] of [[-0.14, '#d8583a'], [0.05, '#e8c04a'], [0.15, '#d8583a']] as const) {
    p.parasol(t, 0.315 + Math.max(0, t) * 0.3, k);
    p.parasol(0.31 + Math.max(0, t) * 0.3, t, k);
  }
  p.lamp(-0.05, 0.4);
  p.car(-0.2, 0.448, true, 1);
});

// ============================================================================
// TOWNHOUSES, AGE III (7)
// ============================================================================

/** 36. Hanoi tube-house row: very narrow, very deep, all different heights and paint; balconies with plants, tin sun-roofs and steel water tanks. */
const buildTubeHouses = keepColours((lot: Lot): void => {
  const p = pen(lot, 36, TZ);
  p.yard('#a8a094');
  const n = p.by(5, 8, 11), cs = ['#f0c65a', '#7fc0b0', '#f0a08a', '#8fb4dc', '#e8e0c8', '#b8d08a', '#e08a5a', '#c8a0d0'], hs = [4, 3, 5, 4, 6, 3, 5, 4, 3, 5, 4];
  row(-0.46, 0.46, n, (i, a, b) => {
    const c = p.pick(cs, i * 3 + (i >> 1)), m = (a + b) / 2, w = b - a, fl = hs[i % 11] - p.by(1, 0), fh = 0.098, H = fl * fh + 0.02, v1 = 0.2 + (i % 3) * 0.02, v0 = -0.44;
    p.box(a, v0, b, v1, 0, H, c, '#b5aca0');
    p.panel(0, v1, a + 0.008, b - 0.008, 0.008, 0.084, '#5a6670', 0.003);
    p.pane(0, v1, m, w * 0.72, 0.012, 0.056, null, 0.005);
    p.box(a + 0.004, v1, b - 0.004, v1 + 0.05, 0.088, 0.008, ['#d8483c', '#2f7fb0', '#2f9a6a', '#e0a02e'][i % 4]);
    for (let k = 1; k < fl; k++) {
      const y = k * fh + 0.012;
      p.balcony(0, a + 0.006, b - 0.006, v1, y - 0.006, 0.036, '#f4efe4', i % 2 ? '#e9e2d2' : '#5f7a72');
      if ((i + k) % 3 === 0) p.arch(0, v1, m, w * 0.6, y + 0.004, 0.074, '#56748c', true);
      else p.pane(0, v1, m, w * 0.62, y + 0.006, 0.062, '#f4efe4');
      if (!p.boarded && (i + k) % 2) detail(p.f, () => p.box(a + 0.012, v1 + 0.02, b - w * 0.4, v1 + 0.032, y, 0.03, '#a8583a', '#4f9a3e'));
    }
    // roof: tin canopy, parapet, or tank tower
    const kd = i % 3;
    p.rim(a, v0, b, v1, H, 0.02, '#f4efe4', 0.01);
    if (kd === 0) {
      p.posts(a + 0.014, v1 - 0.03, b - 0.014, v1 - 0.03, 2, H, 0.06, '#6a7278', 0.007);
      p.posts(a + 0.014, -0.1, b - 0.014, -0.1, 2, H, 0.075, '#6a7278', 0.007);
      p.sheet(a + 0.006, -0.12, b - 0.006, v1 - 0.01, H + 0.06, [0.015, 0.015, 0, 0], i % 2 ? '#c8503c' : '#4f8f7a', null, 0.004);
    } else if (kd === 1) {
      p.box(a + 0.012, -0.3, b - 0.012, -0.08, H, 0.08, c, '#c8553c');
      p.pane(0, -0.08, m, w * 0.4, H + 0.018, 0.05, '#f4efe4');
    } else p.shrubs(a + 0.02, 0.05, b - 0.02, 0.05, 2, '#4f9a3e', 0.018);
    p.f.hcylU(p.f.b.m, (a + w * 0.22) * p.ku, (b - w * 0.22) * p.ku, -0.36 * p.kv, p.y(H + 0.06), 0.022 * p.z, p.c('#c3cbd0'), 9);
    p.posts(a + w * 0.3, -0.36, b - w * 0.3, -0.36, 2, H, 0.045, '#6a7278', 0.006);
    if (i % 2 === 0) p.lantern(b - 0.02, v1 + 0.03, 0.066);
    if (i === n - 1) p.win(a, v0, b, v1, [1], Array.from({ length: fl }, (_, k) => k * fh + 0.035), { tr: '#f4efe4', dens: 3, h: 0.045, wf: 0.3 });
  });
  p.pave(-0.47, 0.3, 0.47, 0.4, '#c9bfae');
  p.pave(-0.47, 0.4, 0.47, 0.475, '#66645f');
  for (const u of [-0.36, -0.1, 0.18, 0.4]) p.tree(u, 0.35, 0.34);
  // street kitchen stools and a parked cargo bike
  p.parasol(-0.23, 0.35, '#d8483c');
  p.parasol(0.05, 0.36, '#2f7fb0');
});

/** 37. North-light live-work studios: tall front windows under steep single-slope roofs that alternate direction, each in a different metal or timber skin. */
const buildStudioRow = keepColours((lot: Lot): void => {
  const p = pen(lot, 37, TZ);
  p.yard('#bdb5a6');
  const n = p.by(4, 6, 8), sk = ['#b5532f', '#4f5f6a', '#e8e2d2', '#d9963a', '#5f8a7a', '#c98f66'], v0 = -0.42, v1 = 0.1;
  row(-0.46, 0.46, n, (i, a0, b0) => {
    const a = a0 + 0.004, b = b0 - 0.004, m = (a + b) / 2, w = b - a, c = sk[i === n - 1 ? 5 : i % 6], hi = 0.37 + (i % 2) * 0.03, lo = 0.2, up = i % 2 === 0;
    // roof climbs across the plot, alternating left and right: a jagged street skyline
    p.sheet(a, v0, b, v1, 0, up ? [lo, hi, hi, lo] : [hi, lo, lo, hi], shade(rgb(c), 0.86), c, 0.004, 1, 0.014);
    // long north-light strips on the slope, lit from the studio below
    const sk0 = (t: number, v: number, up2: number): P3 => [a + w * t, (up ? lo + (hi - lo) * t : hi - (hi - lo) * t) + 0.014 + up2, v];
    const bays = p.by(3, 4, 5), on = p.lit > 0, gl = dayGlassTint(p.c('#9cc4d2'), WARM_LIT, on, 0.15);
    for (const [t0, t1] of [[0.14, 0.42], [0.56, 0.84]]) {
      p.quad(sk0(t0 - 0.03, v1 - 0.03, 0.004), sk0(t1 + 0.03, v1 - 0.03, 0.004), sk0(t1 + 0.03, v0 + 0.03, 0.004), sk0(t0 - 0.03, v0 + 0.03, 0.004), '#f0ebdf');
      for (let q = 0; q < bays; q++) {
        const L = v1 - v0 - 0.08, va = v1 - 0.04 - (L * (q + 0.04)) / bays, vb = v1 - 0.04 - (L * (q + 0.96)) / bays;
        p.f.quad(p.f.b.g, p.p(...sk0(t0, va, 0.009)), p.p(...sk0(t1, va, 0.009)), p.p(...sk0(t1, vb, 0.009)), p.p(...sk0(t0, vb, 0.009)), gl, on && p.rr(i * 11 + q + t0 * 10) < 0.75 ? 0.5 + q * 0.06 : 0);
      }
    }
    p.panel(0, v1, a + w * 0.07, b - w * 0.07, 0.012, 0.09, '#eee7d8', 0.004);
    p.panel(0, v1, a + w * 0.12, m + w * 0.1, 0.012, 0.08, ['#e0b23a', '#d8583a', '#3f8a9a', '#33404a'][i % 4], 0.008);
    p.door(0, v1, b - w * 0.24, '#33404a');
    p.lantern(b - w * 0.08, v1 + 0.012, 0.074);
    // studio window: tall on the high side
    const hw = w * 0.36, uc = up ? b - w * 0.28 : a + w * 0.28;
    p.pane(0, v1, uc, hw, 0.118, 0.17, '#f0ebdf');
    p.pane(0, v1, uc + (up ? -1 : 1) * w * 0.42, w * 0.2, 0.118, 0.06, '#f0ebdf');
    detail(p.f, () => {
      for (const q of [0.16, 0.21, 0.25]) p.panel(0, v1, uc - hw / 2, uc + hw / 2, q, q + 0.004, '#f0ebdf', 0.011);
      p.panel(0, v1, uc - 0.002, uc + 0.002, 0.118, 0.288, '#f0ebdf', 0.0125);
    });
    if (i === n - 1) p.win(a, v0, b, v1, [1], [0.04, 0.135], { tr: '#f0ebdf', dens: 5, wf: 0.6 });
    // yard: sculpture, planters, workbench
    p.pave(a + 0.01, v1 + 0.02, b - 0.01, 0.38, i % 2 ? '#d3cab8' : '#a8a194');
    if (i % 3 === 0) p.strut([m - 0.03, 0.01, 0.24], [m + 0.03, 0.11, 0.24], 0.012, '#d8482f');
    if (i % 3 === 0) p.cyl(m + 0.02, 0.24, 0.002, 0.024, 0.05, '#e0b23a', 0.024, undefined, 10);
    if (i % 3 === 1) p.box(m - w * 0.3, 0.2, m + w * 0.1, 0.25, 0, 0.03, '#a87c50');
    if (i % 3 === 2) p.tree(m, 0.26, 0.34);
    p.fence(a0, 0.12, a0, 0.38, 0.03, '#6a7278');
  });
  p.box(-0.46, 0.385, 0.46, 0.4, 0, 0.012, '#8a8478');
  p.pave(-0.47, 0.41, 0.47, 0.475, '#77736a');
  p.car(0.2, 0.444, true, 2);
  p.car(-0.25, 0.444, true, 0);
});

/** 38. Cohousing round a common garden: two rows of small gabled homes with solar roofs, joined at the head by a glazed common house; shared beds, swings and a sand pit. */
const buildCohousing = keepColours((lot: Lot): void => {
  const p = pen(lot, 38, TZ);
  p.yard('#7fb150');
  const n = p.by(3, 4, 6), cs = ['#d9603f', '#e8b04a', '#5f9a8a', '#c8d0b0', '#7a9ac0', '#b06a50'], wh = '#f4eddc';
  for (const g of [-1, 1]) {
    const a = g < 0 ? -0.46 : 0.24, b = g < 0 ? -0.24 : 0.46;
    for (let i = 0; i < n; i++) {
      const w = 0.62 / n, v0 = -0.2 + w * i + 0.004, v1 = v0 + w - 0.008, vm = (v0 + v1) / 2, c = cs[(i * 2 + (g > 0 ? 1 : 0)) % 6], h = i % 2 ? 0.2 : 0.22;
      p.box(a, v0, b, v1, 0, h, c);
      const r = p.roof(a, v0, b, v1, h, 0.11, '#5f666c', { ridgeU: true, wall: c, trim: wh, ov: 0.006 });
      r.lay(0.12, 0.88, 0.16, 0.86, '#2f5a94');
      for (const s of [1, 3] as const) {
        const e = s === 1 ? b : a;
        p.pane(s, e, vm - w * 0.18, w * 0.38, 0.03, 0.06, wh);
        p.pane(s, e, vm, w * 0.5, 0.125, 0.05, wh);
        p.pane(s, e, vm, w * 0.18, h + 0.022, 0.034, wh);
      }
      p.door(g < 0 ? 1 : 3, g < 0 ? b : a, vm + w * 0.3, '#33505a');
      p.box(g < 0 ? b : a - 0.05, vm - w * 0.1, g < 0 ? b + 0.05 : a, v1 - 0.01, 0.088, 0.008, '#a87c50');
      if (i === n - 1) p.pane(0, v1, (a + b) / 2, 0.1, 0.03, 0.06, wh);
      if (i === n - 1) p.pane(0, v1, (a + b) / 2, 0.1, 0.125, 0.05, wh);
    }
  }
  // common house
  p.box(-0.3, -0.45, 0.3, -0.24, 0, 0.17, '#a86f45');
  p.pane(0, -0.24, 0, 0.42, 0.02, 0.125, wh);
  detail(p.f, () => {
    for (let k = 1; k < 7; k++) p.panel(0, -0.24, -0.21 + k * 0.06 - 0.003, -0.21 + k * 0.06 + 0.003, 0.02, 0.145, wh, 0.0115);
  });
  const cr = p.roof(-0.3, -0.45, 0.3, -0.24, 0.17, 0.15, '#7fae5a', { ridgeU: true, wall: '#a86f45', trim: wh, ov: 0.03 });
  cr.lay(0.3, 0.7, 0.2, 0.7, '#8fc0d4');
  p.stack(0.22, -0.39, 0.24, 0.12, '#8f9599', 0.034);
  p.lantern(-0.24, -0.225, 0.08);
  p.lantern(0.24, -0.225, 0.08);
  // garden
  p.pave(-0.18, -0.22, 0.18, -0.09, '#d6c8a8');
  p.pave(-0.022, -0.09, 0.022, 0.47, '#d6c8a8');
  p.parasol(-0.1, -0.15, '#e0b23a');
  p.parasol(0.1, -0.15, '#d9603f');
  p.beds(-0.16, -0.05, -0.05, 0.18, 4, ['#6fae4a', '#d86a4a', '#a5b84a']);
  p.beds(0.05, -0.05, 0.16, 0.18, 4, ['#4d9a55', '#e0b23a', '#8a6ac0']);
  // swing, sand pit, bike shed
  p.cyl(-0.1, 0.32, 0, 0.055, 0.014, '#a87c50', 0.055, '#ecd9a4', 10);
  p.posts(0.06, 0.3, 0.17, 0.3, 2, 0, 0.09, '#d9603f', 0.009);
  p.box(0.055, 0.296, 0.175, 0.304, 0.088, 0.008, '#d9603f');
  p.hedge(-0.45, 0.445, -0.26, 0.465, 0.03);
  p.trees([[0.1, 0.42, 0.42], [-0.12, 0.42, 0.36], [0.35, 0.45, 0.3], [-0.42, -0.36, 0.5], [0.42, -0.36, 0.5]]);
});

/** 39. Zigzag-front terrace: every house is turned a little to the street, so the front is a row of angled bays with corner windows and roof terraces. */
const buildZigzag = keepColours((lot: Lot): void => {
  const p = pen(lot, 39, TZ);
  p.yard('#80ae55');
  const n = p.by(3, 5, 7), cs = ['#c9603f', '#e9dfc8', '#d9a24a', '#7f9f95'], wh = '#f6f0e2', v0 = -0.42;
  row(-0.45, 0.45, n, (i, a, b) => {
    const w = b - a, c = cs[i % 4], f0 = 0.16, f1 = 0.02;
    const G: Pt2[] = [[b, f1], [b, v0], [a, v0], [a, f0]], top = 0.235 + (i % 2) * 0.03;
    // ring order: outward walls, front edge last (index 3: a,f0 -> b,f1)
    p.prism(G, 0, top, c, '#cfc6b4');
    p.ringPanes(G, 0.022, 0.066, 2, 0.66, (k) => k !== 3);
    p.ringPanes(G, 0.125, 0.064, 1, 0.74, (k) => k !== 3);
    // return wall window next to the corner
    p.pane(3, a, f0 - 0.05, 0.05, 0.125, 0.064, wh);
    // set-back top room and terrace rail
    const S: Pt2[] = [[b - w * 0.08, f1 - 0.16], [b - w * 0.08, v0 + 0.02], [a + w * 0.12, v0 + 0.02], [a + w * 0.12, f0 - 0.2]];
    p.prism(S, top, top + 0.11, '#4f5f68', '#8a9296');
    p.ringPanes(S, top + 0.02, 0.07, 2, 0.8, (k) => k !== 3 && k !== 0);
    p.prism(S.map(([u, v], k): Pt2 => [u + (k < 2 ? 0.014 : -0.014), v + (k === 0 || k === 3 ? 0.03 : -0.01)]), top + 0.11, top + 0.124, wh, i % 2 ? '#8fb060' : '#b8b2a4');
    p.strut([a + 0.006, top + 0.03, f0 - 0.012], [b - 0.006, top + 0.03, f1 - 0.012], 0.005, wh);
    p.strut([a + 0.006, top + 0.014, f0 - 0.012], [b - 0.006, top + 0.014, f1 - 0.012], 0.003, wh);
    p.shrubs(a + w * 0.25, f0 - 0.06, b - w * 0.2, f1 - 0.03, 2, '#5a9a40', 0.016);
    // step and canopy on the angled front
    const mu = a + w * 0.7, mv = f0 + (f1 - f0) * 0.7;
    p.box(mu - w * 0.13, mv - 0.01, mu + w * 0.13, mv + 0.05, 0.096, 0.01, wh);
    p.box(mu - w * 0.09, mv - 0.01, mu + w * 0.09, mv + 0.014, 0, 0.082, ['#2f6f8a', '#d8583a', '#3f5f4a', '#e0b23a'][i % 4]);
    p.lantern(mu + w * 0.12, mv + 0.03, 0.075);
    p.pave(mu - w * 0.12, mv, mu + w * 0.12, 0.42, '#d6ccb8');
    p.box(a + 0.01, 0.38, mu - w * 0.16, 0.4, 0, 0.04, c, wh);
    if (i % 2 === 0) p.tree(a + w * 0.26, 0.3, 0.38);
    else p.shrubs(a + w * 0.1, 0.3, mu - w * 0.2, 0.3, 3, '#c85a80', 0.024);
    if (i === n - 1) for (const y of [0.04, 0.14]) for (const v of [-0.3, -0.12]) p.pane(1, b, v, 0.08, y, 0.05, wh);
  });
  p.pave(-0.47, 0.42, 0.47, 0.475, '#8a857a');
});

/** 40. Floating homes on a jetty (Dutch and Danish harbour quarters): cube houses on concrete floats either side of a timber pier, boats at the door. */
const buildFloatingHomes = keepColours((lot: Lot): void => {
  const p = pen(lot, 40, TZ);
  p.yard('#4a7f8a');
  p.water(-0.478, -0.478, 0.478, 0.4, null, '#3a89a6');
  p.pave(-0.478, 0.4, 0.478, 0.478, '#b8ae9a', 2);
  p.box(-0.055, -0.44, 0.055, 0.42, 0.014, 0.02, '#8a6a4a', '#c09a6a');
  detail(p.f, () => {
    for (let i = 0; i < 9; i++) p.box(-0.055, -0.4 + i * 0.09, 0.055, -0.396 + i * 0.09, 0.034, 0.002, '#8a6a4a');
  });
  const n = p.by(2, 3, 4), cs = ['#e8e2d2', '#33546a', '#d8683a', '#5f9a8a', '#e0ae3f', '#8a5238', '#b8c4c8', '#c84a3f'];
  for (const g of [-1, 1]) {
    for (let i = 0; i < n; i++) {
      const L = 0.8 / n, v0 = -0.44 + L * i + 0.02, v1 = v0 + L - 0.075, a = g < 0 ? -0.4 : 0.11, b = g < 0 ? -0.11 : 0.4, c = cs[(i * 2 + (g > 0 ? 1 : 0) + 1) % 8], wh = '#f6f1e4';
      p.box(a - 0.015, v0 - 0.015, b + 0.015, v1 + 0.015, 0.006, 0.026, '#a8a498', '#c8b08a');
      p.box(a, v0, b, v1, 0.032, 0.1, c);
      const kd = (i + (g > 0 ? 1 : 0)) % 3;
      p.pane(0, v1, (a + b) / 2, (b - a) * 0.76, 0.048, 0.066, wh);
      p.pane(1, b, (v0 + v1) / 2, (v1 - v0) * 0.6, 0.048, 0.066, wh);
      if (kd === 0) {
        p.box(a + 0.03, v0, b, v1 - 0.06, 0.132, 0.098, shade(rgb(c), 1.08), '#8f9a8a');
        p.pane(0, v1 - 0.06, (a + b) / 2 + 0.015, (b - a) * 0.6, 0.15, 0.06, wh);
        p.pane(1, b, (v0 + v1) / 2 - 0.03, (v1 - v0) * 0.4, 0.15, 0.06, wh);
        p.solar(a + 0.05, v0 + 0.02, b - 0.02, v1 - 0.08, 0.23, 2);
        p.box(a, v1 - 0.008, b, v1, 0.132, 0.024, wh);
      } else if (kd === 1) {
        p.box(a, v0, b, v1, 0.132, 0.06, c);
        p.vault(a - 0.006, v0 - 0.008, b + 0.006, v1 + 0.008, 0.192, 0.06, '#aab4b8', c, 'v', 8);
        p.pane(0, v1 + 0.008, (a + b) / 2, (b - a) * 0.5, 0.198, 0.03, wh);
      } else {
        p.sheet(a, v0, b, v1, 0.132, g < 0 ? [0.12, 0.03, 0.03, 0.12] : [0.03, 0.12, 0.12, 0.03], '#7fae5a', c, 0.012);
        p.pane(0, v1, g < 0 ? a + 0.07 : b - 0.07, 0.08, 0.14, 0.05, wh);
      }
      p.door(g < 0 ? 1 : 3, g < 0 ? b : a, v1 - 0.05, '#e0b23a', 0.034);
      p.box(g < 0 ? b + 0.014 : 0.054, v1 - 0.07, g < 0 ? -0.054 : a - 0.014, v1 - 0.03, 0.022, 0.0145, '#8a6a4a');
      p.lantern(g * 0.045, v1 - 0.09, 0.05);
      // dinghy alongside
      if ((i + (g > 0 ? 0 : 1)) % 2 === 0) {
        const u = g * 0.445, q = v0 + 0.03;
        p.prism([[u + 0.02, q + 0.12], [u + 0.02, q], [u - 0.02, q], [u - 0.02, q + 0.12], [u, q + 0.155]], 0.006, 0.026, i % 2 ? '#f0ece0' : '#d8483c', '#a87c50');
      }
    }
  }
  p.box(-0.075, 0.39, 0.075, 0.41, 0, 0.09, '#33546a');
  p.box(-0.052, 0.388, 0.052, 0.412, 0, 0.068, '#c09a6a');
  p.trees([[-0.3, 0.44, 0.36], [0.3, 0.44, 0.36]]);
  p.shrubs(-0.22, 0.44, -0.1, 0.44, 3, '#6a9a4a');
  p.bins(0.14, 0.44);
});

/** 41. Grow-a-room row (Chilean half-a-house social housing idea): identical concrete frames with every other bay left open, then filled in by the families in their own way. */
const buildGrowRoom = keepColours((lot: Lot): void => {
  const p = pen(lot, 41, TZ);
  p.yard('#b8a888');
  const n = p.by(3, 5, 6), co = '#c3bcae', v0 = -0.4, v1 = 0.06, H = 0.335, fill = ['#e2734a', '#4f9fb5', '#e9bf4a', '#7fae6a', '#c8587a', '#e8dcc0'], wh = '#f6f1e2';
  p.box(-0.455, v0 - 0.006, 0.455, v1 + 0.006, 0, 0.018, '#a39b8c');
  row(-0.45, 0.45, n, (i, a, b) => {
    const m = a + (b - a) * 0.52;
    // the half that was given: concrete, three storeys
    p.box(a, v0, m, v1, 0.018, H - 0.018, co, '#a8a296');
    for (let k = 0; k < 3; k++) p.pane(0, v1, (a + m) / 2, (m - a) * 0.5, 0.045 + k * 0.106, 0.056, wh);
    p.box(a, v0, b, v1, H, 0.014, shade(rgb(co), 1.06), '#b0a99c');
    const rf = p.roof(a, v0, b, v1, H + 0.014, 0.095 + (i % 2) * 0.016, ['#b9c2c4', '#c8694a', '#9fb0b4', '#d0a060'][i % 4], { ridgeU: true, wall: co, trim: '#f0eadb', ov: 0.008 + (i % 2) * 0.005 });
    if (i % 2) rf.lay(0.12, 0.6, 0.2, 0.75, '#2f5a94');
    p.box(m, v0, b, v1, 0.106, 0.01, co);
    p.box(m, v0 + 0.0, b, v1 - 0.02, 0.018, 0.088, '#d8cdb4');
    p.pane(0, v1 - 0.02, (m + b) / 2 + 0.012, (b - m) * 0.4, 0.045, 0.045, wh);
    p.door(0, v1 - 0.02, m + 0.03, ['#c8453a', '#2f6f8a', '#e0a83a', '#3f7a56'][i % 4], 0.018, 0.04);
    p.lantern(m + 0.055, v1 - 0.004, 0.09);
    // the half they grew: a different size, skin and stage each time
    const s = (i * 2 + 1) % 5, c = fill[(i * 5) % 6], y = 0.117;
    if (s === 0) {
      p.box(m + 0.001, v0 + 0.1, b - 0.001, v1 - 0.01, y, 0.1, c);
      p.pane(0, v1 - 0.01, (m + b) / 2, (b - m) * 0.55, y + 0.024, 0.05, wh);
      p.laundry(m + 0.02, b - 0.02, v1 - 0.06, y + 0.1);
    } else if (s === 1 || s === 4) {
      p.box(m + 0.001, v0 + 0.04, b - 0.001, v1 - 0.012, y, H - y - 0.002, c);
      for (const q of [0, 1]) p.pane(0, v1 - 0.012, (m + b) / 2, (b - m) * (q ? 0.36 : 0.6), y + 0.024 + q * 0.1, 0.05, wh);
      if (s === 4) p.balcony(0, m + 0.01, b - 0.01, v1 - 0.012, y + 0.096, 0.036, '#a87c50', '#a87c50');
    } else if (s === 3) {
      p.box(m + 0.001, v0 + 0.06, b - 0.001, v1 - 0.09, y, H - y - 0.002, c);
      p.pane(0, v1 - 0.09, (m + b) / 2, (b - m) * 0.6, y + 0.02, 0.066, wh);
      p.pane(0, v1 - 0.09, (m + b) / 2, (b - m) * 0.6, y + 0.12, 0.056, wh);
      p.box(m, v1 - 0.012, b, v1 - 0.004, y, 0.028, '#a87c50');
    } else {
      p.posts(m + 0.02, v1 - 0.02, b - 0.02, v1 - 0.02, 2, y, H - y, '#a87c50', 0.01);
      p.box(m, v1 - 0.014, b, v1 - 0.006, y, 0.026, '#3f7fa0');
      p.shrubs(m + 0.03, v1 - 0.04, b - 0.03, v1 - 0.04, 2, '#5a9a40', 0.001);
    }
    // front yards
    p.fence(a, 0.08, a, 0.36, 0.036, fill[(i + 2) % 6]);
    p.fence(a, 0.36, m, 0.36, 0.036, fill[(i + 2) % 6]);
    p.pave(m, 0.08, b, 0.4, '#cfc2a6');
    if (i % 3 === 0) p.car((m + b) / 2, 0.22, false, i);
    else if (i % 3 === 1) p.tree((a + m) / 2, 0.24, 0.36);
    else p.beds(a + 0.02, 0.12, m - 0.01, 0.32, 3);
    if (i === n - 1) p.box(b - 0.001, v0 + 0.05, b + 0.012, v1 - 0.03, 0.018, 0.3, '#d8cdb4');
    if (i === n - 1) p.win(b, v0 + 0.05, b + 0.012, v1 - 0.03, [1], [0.045, 0.151, 0.257], { tr: wh, dens: 5 });
  });
  p.fence(0.45, 0.08, 0.45, 0.36, 0.036, fill[0]);
  p.pave(-0.47, 0.41, 0.47, 0.475, '#8a8272');
  p.tree(0.41, 0.3, 0.34);
});

/** 42. Wave-roof terrace: one rippling timber roof runs over a whole row of glass-fronted houses whose colours shade from sea-green to sand. */
const buildWaveRoof = keepColours((lot: Lot): void => {
  const p = pen(lot, 42, TZ);
  p.yard('#83b45a');
  const n = p.by(4, 6, 8), v0 = -0.4, v1 = 0.06, wh = '#f6f1e2', seg = 32;
  const W = (u: number): number => 0.275 + 0.055 * Math.sin((u + 0.46) * Math.PI * 2 * p.by(1.7, 2.6, 3.4));
  const c0 = rgb('#3f9a92'), c1 = rgb('#e8b866');
  row(-0.45, 0.45, n, (i, a, b) => {
    const t = i / Math.max(1, n - 1), c: RGB = [c0[0] + (c1[0] - c0[0]) * t, c0[1] + (c1[1] - c0[1]) * t, c0[2] + (c1[2] - c0[2]) * t];
    const m = (a + b) / 2, w = b - a, q = 6;
    for (let k = 0; k < q; k++) {
      const x0 = a + (w * k) / q, x1 = a + (w * (k + 1)) / q;
      p.quad([x0, 0, v1], [x1, 0, v1], [x1, W(x1), v1], [x0, W(x0), v1], c);
      p.quad([x1, 0, v0], [x0, 0, v0], [x0, W(x0), v0], [x1, W(x1), v0], c);
    }
    if (i === 0) p.quad([a, 0, v0], [a, 0, v1], [a, W(a), v1], [a, W(a), v0], c);
    if (i === n - 1) p.quad([b, 0, v1], [b, 0, v0], [b, W(b), v0], [b, W(b), v1], c);
    p.pane(0, v1, m - w * 0.12, w * 0.5, 0.02, 0.07, wh);
    p.pane(0, v1, m, w * 0.76, 0.115, 0.07, wh);
    p.door(0, v1, m + w * 0.3, '#33505a');
    p.balcony(0, a + 0.02, b - 0.02, v1, 0.1, 0.05, wh, shade(c, 1.1));
    p.lantern(m + w * 0.42, v1 + 0.012, 0.075);
    if (i > 0) p.box(a - 0.006, v1 - 0.01, a + 0.006, v1 + 0.075, 0, Math.max(0.2, W(a) - 0.01), wh);
    p.pave(m + w * 0.22, v1 + 0.02, m + w * 0.38, 0.42, '#d8cdb6');
    p.hedge(a + 0.012, 0.36, m + w * 0.14, 0.38, 0.026);
    if (i % 2) p.tree(m - w * 0.2, 0.25, 0.36);
    else p.shrubs(a + w * 0.12, 0.2, m, 0.2, 3, ['#d8587a', '#e0b23a'][(i >> 1) % 2], 0.022);
  });
  // the roof ribbon with a visible thickness and standing seams
  const a0 = -0.468, b0 = 0.468, e0 = v0 - 0.03, e1 = v1 + 0.085, th = 0.018;
  for (let k = 0; k < seg; k++) {
    const x0 = a0 + ((b0 - a0) * k) / seg, x1 = a0 + ((b0 - a0) * (k + 1)) / seg, y0 = W(x0) + 0.003, y1 = W(x1) + 0.003, c = k % 2 ? '#c98f52' : '#d69c5e';
    p.quad([x0, y0 + th, e1], [x1, y1 + th, e1], [x1, y1 + th, e0], [x0, y0 + th, e0], c);
    p.quad([x0, y0, e1], [x1, y1, e1], [x1, y1 + th, e1], [x0, y0 + th, e1], wh);
    p.quad([x1, y1, e0], [x0, y0, e0], [x0, y0 + th, e0], [x1, y1 + th, e0], wh);
    p.quad([x0, y0, e0], [x1, y1, e0], [x1, y1, e1], [x0, y0, e1], '#8a6240');
  }
  p.quad([b0, W(b0) + 0.003, e1], [b0, W(b0) + 0.003, e0], [b0, W(b0) + 0.003 + th, e0], [b0, W(b0) + 0.003 + th, e1], wh);
  p.quad([a0, W(a0) + 0.003, e0], [a0, W(a0) + 0.003, e1], [a0, W(a0) + 0.003 + th, e1], [a0, W(a0) + 0.003 + th, e0], wh);
  p.win(-0.45, v0, 0.45, v1, [1], [0.04, 0.135], { tr: wh, dens: 5 });
  p.pave(-0.47, 0.42, 0.47, 0.475, '#8a8578');
});

// ============================================================================
// Registry
// ============================================================================
const H: readonly StructureType[] = ['house'];
const T: readonly StructureType[] = ['townhouse'];

/** Yard props per design, placed into whatever room it leaves free (most important first). */
const YARDS: Readonly<Record<string, string>> = {
  wealden_hall_house: 'well barrel wood veg',
  dartmoor_longhouse_byre: 'hay well cart wood coop',
  musgum_shell_homestead: 'urn coop veg',
  samoan_open_fale: 'urn fish rocks',
  svaneti_tower_house: 'wood hay well cart',
  cappadocian_cave_house: 'urn crates veg',
  takienta_tower_house: 'urn coop wood',
  tower_mill_home: 'cart crates barrel veg',
  tudor_revival_house: 'birdbath bench flowers mail',
  converted_chapel_house: 'bench bike birdbath veg',
  railway_carriage_bungalow: 'veg butt wood bike',
  water_tower_house: 'bike butt picnic veg',
  chiloe_shingled_palafito: 'fish barrel crates',
  quonset_hut_home: 'mail wash veg doghouse bins',
  geodesic_dome_home: 'veg telescope bike butt',
  saddle_roof_house: 'bbq planter bike rocks',
  saucer_pod_house: 'telescope rocks planter',
  crossed_box_house: 'planter bike bench bbq',
  house_in_a_greenhouse: 'veg butt bike pots',
  rope_bridge_treehouse: 'firewood swing picnic',
  solar_wedge_house: 'veg butt bike bins rocks',
  ring_house_around_tree: 'bench bike planter',
  chester_galleried_rows: 'barrel crates sign bench',
  steep_lane_fishing_row: 'fish barrel crates pots',
  huizhou_horse_head_row: 'urn pots bench',
  santorini_barrel_vault_row: 'urn pots bench',
  almshouse_gate_lane: 'bench flowers pump pots',
  newar_carved_window_row: 'urn pots crates',
  old_bridge_houses: 'barrel crates pots',
  weavers_loft_cottages: 'wash barrel cart bench',
  back_to_back_court: 'wash bins pump coop',
  colliery_row_allotments: 'coop veg wash',
  three_decker_porch_row: 'bins bike mail flowers',
  georgian_circus_terrace: 'lamp bench topiary',
  garden_city_cottage_court: 'bench flowers veg swing',
  flatiron_corner_houses: 'lamp bins bench bike',
  hanoi_tube_houses: 'vending bike pots parasol',
  north_light_studio_row: 'bike planter pallets bench',
  common_garden_cohousing: 'veg picnic sandbox rack butt',
  zigzag_front_terrace: 'planter bike bins bench',
  floating_homes_jetty: 'barrel pots bike',
  grow_a_room_row: 'wash bike pallets veg',
  wave_roof_terrace: 'planter bike bench bins',
};

export const HOMES2_CATALOG: readonly ResidentialExpansionEntry[] = dressed<ResidentialExpansionEntry>([
  { id: 'wealden_hall_house', label: 'Wealden Hall House', style: 'Kentish Medieval Timber Frame', fn: buildWealden, structures: H, minEra: 1 },
  { id: 'dartmoor_longhouse_byre', label: 'Dartmoor Longhouse with Byre', style: 'Devon Granite Vernacular', fn: buildDartmoorLonghouse, structures: H, minEra: 1 },
  { id: 'musgum_shell_homestead', label: 'Musgum Earth-Shell Homestead', style: 'Musgum Earthen Architecture (Cameroon)', fn: buildMusgum, structures: H, minEra: 1 },
  { id: 'samoan_open_fale', label: 'Samoan Long House (Fale Afolau)', style: 'Samoan Fale Afolau (Long House)', fn: buildFale, structures: H, minEra: 1 },
  { id: 'svaneti_tower_house', label: 'Svaneti Tower House', style: 'Svan Stone Tower (Georgia)', fn: buildSvanTower, structures: H, minEra: 1 },
  { id: 'cappadocian_cave_house', label: 'Cappadocian Cave House', style: 'Cappadocian Rock-Cut', fn: buildCaveHouse, structures: H, minEra: 1 },
  { id: 'takienta_tower_house', label: 'Takienta Earthen Tower House', style: 'Batammariba (Koutammakou)', fn: buildTakienta, structures: H, minEra: 1 },
  { id: 'tower_mill_home', label: 'Miller\'s Tower Home', style: 'English Tower Mill', fn: buildTowerMill, structures: H, minEra: 2 },
  { id: 'tudor_revival_house', label: 'Tudor Revival Gable House', style: 'Tudor Revival', fn: buildTudorRevival, structures: H, minEra: 3 },
  { id: 'converted_chapel_house', label: 'Converted Chapel House', style: 'Gothic Revival Conversion', fn: buildChapelHouse, structures: H, minEra: 3 },
  { id: 'railway_carriage_bungalow', label: 'Railway-Carriage Bungalow', style: 'English Plotland Seaside', fn: buildCarriageBungalow, structures: H, minEra: 3 },
  { id: 'water_tower_house', label: 'Cottage on the Water Tower', style: 'Edwardian Garden-Village Folly', fn: buildWaterTowerHouse, structures: H, minEra: 3 },
  { id: 'chiloe_shingled_palafito', label: 'Chiloé Shingled Palafito', style: 'Chilote Stilt House (Chile)', fn: buildPalafito, structures: H, minEra: 2 },
  { id: 'quonset_hut_home', label: 'Quonset Hut Home', style: 'Post-War Surplus Steel', fn: buildQuonset, structures: H, minEra: 3 },
  { id: 'geodesic_dome_home', label: 'Glazed Geodesic Home', style: 'Geodesic Modern', fn: buildGeodesic, structures: H, minEra: 4 },
  { id: 'saddle_roof_house', label: 'Saddle-Roof Glass House', style: 'Hyperbolic Paraboloid Modern', fn: buildSaddleRoof, structures: H, minEra: 4 },
  { id: 'saucer_pod_house', label: 'Saucer Pod House', style: 'Space-Age Fibreglass', fn: buildSaucerPod, structures: H, minEra: 4 },
  { id: 'crossed_box_house', label: 'Crossed-Box House', style: 'Contemporary Cantilever', fn: buildCrossedBoxes, structures: H, minEra: 5 },
  { id: 'house_in_a_greenhouse', label: 'House in a Greenhouse', style: 'Scandinavian Nature House', fn: buildGreenhouseHome, structures: H, minEra: 5 },
  { id: 'rope_bridge_treehouse', label: 'Rope-Bridge Treehouse', style: 'Contemporary Treehouse', fn: buildTreehouse, structures: H, minEra: 5 },
  { id: 'solar_wedge_house', label: 'Solar Wedge House', style: 'Passive Solar', fn: buildSolarWedge, structures: H, minEra: 5 },
  { id: 'ring_house_around_tree', label: 'Ring House Around a Tree', style: 'Contemporary Roof-Deck Ring', fn: buildRingHouse, structures: H, minEra: 5 },
  { id: 'chester_galleried_rows', label: 'Two-Tier Galleried Rows', style: 'Chester Rows Timber Frame', fn: buildChesterRows, structures: T, minEra: 1 },
  { id: 'steep_lane_fishing_row', label: 'Steep-Lane Fishing Row', style: 'West Country Harbour Vernacular', fn: buildSteepLane, structures: T, minEra: 1 },
  { id: 'huizhou_horse_head_row', label: 'Horse-Head Wall Lane', style: 'Hui-Style (Huizhou, Anhui)', fn: buildHuizhou, structures: T, minEra: 1 },
  { id: 'santorini_barrel_vault_row', label: 'Santorini Barrel-Vault Row', style: 'Cycladic Vaulted House', fn: buildVaultRow, structures: T, minEra: 1 },
  { id: 'almshouse_gate_lane', label: 'Almshouse Lane and Gatehouse', style: 'South German Endowed Housing', fn: buildGatehouseLane, structures: T, minEra: 1 },
  { id: 'newar_carved_window_row', label: 'Newar Carved-Window Row', style: 'Newar Brick and Timber (Kathmandu Valley)', fn: buildNewarRow, structures: T, minEra: 1 },
  { id: 'old_bridge_houses', label: 'Houses on the Old Bridge', style: 'Medieval Inhabited Bridge', fn: buildBridgeHouses, structures: T, minEra: 1 },
  { id: 'weavers_loft_cottages', label: 'Weavers\' Loft Cottages', style: 'Pennine Gritstone Vernacular', fn: buildWeavers, structures: T, minEra: 2 },
  { id: 'back_to_back_court', label: 'Back-to-Back Washday Court', style: 'Industrial Midlands Brick', fn: buildBackToBack, structures: T, minEra: 2 },
  { id: 'colliery_row_allotments', label: 'Colliery Row with Allotments', style: 'Mining Village Terrace', fn: buildCollieryRow, structures: T, minEra: 2 },
  { id: 'three_decker_porch_row', label: 'Three-Decker Porch Row', style: 'New England Three-Decker', fn: buildTripleDecker, structures: T, minEra: 3 },
  { id: 'georgian_circus_terrace', label: 'Circus Terrace and Green', style: 'Georgian Circus', fn: buildCircus, structures: T, minEra: 2 },
  { id: 'garden_city_cottage_court', label: 'Garden-City Cottage Court', style: 'Garden City Arts and Crafts', fn: buildGardenCityCourt, structures: T, minEra: 3 },
  { id: 'flatiron_corner_houses', label: 'Flatiron Corner Houses', style: 'Victorian Wedge Terrace', fn: buildFlatironHouses, structures: T, minEra: 3 },
  { id: 'hanoi_tube_houses', label: 'Hanoi Tube Houses', style: 'Vietnamese Tube House', fn: buildTubeHouses, structures: T, minEra: 4 },
  { id: 'north_light_studio_row', label: 'North-Light Studio Row', style: 'Contemporary Live-Work', fn: buildStudioRow, structures: T, minEra: 4 },
  { id: 'common_garden_cohousing', label: 'Common-Garden Cohousing', style: 'Danish-Style Cohousing', fn: buildCohousing, structures: T, minEra: 4 },
  { id: 'zigzag_front_terrace', label: 'Zigzag-Front Terrace', style: 'Contemporary Sawtooth Plan', fn: buildZigzag, structures: T, minEra: 5 },
  { id: 'floating_homes_jetty', label: 'Floating Homes Jetty', style: 'Dutch Floating Quarter', fn: buildFloatingHomes, structures: T, minEra: 5 },
  { id: 'grow_a_room_row', label: 'Grow-a-Room Row', style: 'Incremental Housing (Chile)', fn: buildGrowRoom, structures: T, minEra: 4 },
  { id: 'wave_roof_terrace', label: 'Wave-Roof Terrace', style: 'Contemporary Timber Ribbon', fn: buildWaveRoof, structures: T, minEra: 5 },
], YARDS);
