/**
 * Near-only joinery and wall furniture shared by the civic, industrial and venue catalogs: sills, lintels and glazing
 * bars round a pane, door surrounds with a step and a hood, downpipes and back doors on otherwise bare walls, roof
 * vents and hatches, and a few yard things. Everything is wrapped in `detail()`, so the far view is unchanged.
 *
 * A wall is given the same way `Frame.face` takes it: a point (cu, cv), its outward normal (nu, nv) and a span t along
 * the wall. `off` is the offset of the pane or door leaf the trim goes round.
 */
import { rgb, shade, type RGB, type V3 } from '../../geoKit.ts';
import { detail, windowedBlock, type BlockStyle, type Frame } from '../kit.ts';

type At = (t: number, y: number, o: number) => V3;

function wallAt(cu: number, cv: number, nu: number, nv: number): At {
  return (t, y, o) => [cu + nv * t + nu * o, y, cv - nu * t + nv * o];
}

/** Upright quad on the wall, `o` out from it. */
function upright(f: Frame, at: At, t0: number, t1: number, y0: number, y1: number, o: number, col: RGB): void {
  f.quad(f.b.s, at(t0, y0, o), at(t1, y0, o), at(t1, y1, o), at(t0, y1, o), col);
}

/** Flat ledge top from `oIn` to `oOut`, seen from above. */
function ledge(f: Frame, at: At, t0: number, t1: number, y: number, oIn: number, oOut: number, col: RGB): void {
  f.quad(f.b.s, at(t0, y, oOut), at(t1, y, oOut), at(t1, y, oIn), at(t0, y, oIn), col);
}

/** A small slab standing out of the wall: top, front and both ends. */
function slab(f: Frame, at: At, t0: number, t1: number, y0: number, y1: number, oIn: number, oOut: number, col: RGB): void {
  ledge(f, at, t0, t1, y1, oIn, oOut, shade(col, 1.1));
  upright(f, at, t0, t1, y0, y1, oOut, col);
  f.quad(f.b.s, at(t1, y0, oOut), at(t1, y0, oIn), at(t1, y1, oIn), at(t1, y1, oOut), shade(col, 0.86));
  f.quad(f.b.s, at(t0, y0, oIn), at(t0, y0, oOut), at(t0, y1, oOut), at(t0, y1, oIn), shade(col, 0.86));
}

export interface WinTrimO {
  /** Upright glazing bars (default: about one every 0.07 of width). */
  bars?: number;
  /** Cross bar two thirds up the pane. */
  transom?: boolean;
  /** Side frames. */
  jambs?: boolean;
  lintel?: boolean;
  sill?: boolean;
  /** How far the sill and lintel run past the pane (keep under half the gap to the next one). */
  ext?: number;
  /** Colour of the glazing bars (default: the trim colour). */
  barCol?: RGB;
}

/** Sill, lintel and glazing bars round one rectangular pane. */
export function winTrim(f: Frame, cu: number, cv: number, nu: number, nv: number, t0: number, t1: number, y0: number, y1: number, off: number, col: RGB, o: WinTrimO = {}): void {
  const w = t1 - t0, h = y1 - y0;
  if (w < 0.016 || h < 0.018) return;
  detail(f, () => {
    const at = wallAt(cu, cv, nu, nv);
    const ext = o.ext ?? 0.006;
    if (o.sill !== false && y0 > 0.0215) {
      upright(f, at, t0 - ext, t1 + ext, y0 - 0.0082, y0 + 0.0014, off + 0.0093, col);
      ledge(f, at, t0 - ext, t1 + ext, y0 + 0.0014, off, off + 0.0093, shade(col, 1.08));
    }
    if (o.lintel !== false) {
      upright(f, at, t0 - ext, t1 + ext, y1 - 0.0012, y1 + 0.0078, off + 0.0062, col);
      ledge(f, at, t0 - ext, t1 + ext, y1 + 0.0078, off, off + 0.0062, shade(col, 1.08));
    }
    if (o.jambs) {
      upright(f, at, t0 - ext * 0.8, t0, y0, y1, off + 0.0025, shade(col, 0.95));
      upright(f, at, t1, t1 + ext * 0.8, y0, y1, off + 0.0025, shade(col, 0.95));
    }
    const bar = o.barCol ?? col;
    const n = o.bars ?? (w < 0.032 ? 0 : Math.max(1, Math.min(5, Math.round(w / 0.07) - 1)));
    for (let i = 1; i <= n; i++) {
      const t = t0 + (w * i) / (n + 1);
      upright(f, at, t - 0.0022, t + 0.0022, y0, y1, off + 0.0013, bar);
    }
    if (o.transom && h > 0.05) upright(f, at, t0, t1, y0 + h * 0.66 - 0.002, y0 + h * 0.66 + 0.002, off + 0.008, bar);
  });
}

export interface DoorTrimO {
  /** Surround and step colour. */
  trim: RGB;
  /** A small hood over the door in this colour. */
  hood?: RGB;
  step?: boolean;
  /** Handle and the split between two leaves. */
  leaf?: RGB;
  jambs?: boolean;
  /** How far the step and hood reach from the wall (default 0.026). */
  reach?: number;
}

/** Surround, step, hood and handle for a door of half width `hw` centred at (cu, cv). */
export function doorTrim(f: Frame, cu: number, cv: number, nu: number, nv: number, hw: number, y0: number, y1: number, off: number, o: DoorTrimO): void {
  detail(f, () => {
    const at = wallAt(cu, cv, nu, nv);
    const reach = o.reach ?? 0.026;
    if (o.jambs !== false) {
      upright(f, at, -hw - 0.009, -hw, y0, y1, off + 0.0027, o.trim);
      upright(f, at, hw, hw + 0.009, y0, y1, off + 0.0027, o.trim);
      upright(f, at, -hw - 0.012, hw + 0.012, y1, y1 + 0.0127, off + 0.0055, o.trim);
      ledge(f, at, -hw - 0.012, hw + 0.012, y1 + 0.0127, 0, off + 0.0055, shade(o.trim, 1.08));
    }
    if (o.step !== false) slab(f, at, -hw - 0.016, hw + 0.016, y0, y0 + 0.0095, 0, off + reach, shade(o.trim, 0.9));
    if (o.hood) slab(f, at, -hw - 0.0193, hw + 0.0193, y1 + 0.0163, y1 + 0.0251, 0, off + reach + 0.004, o.hood);
    if (o.leaf) {
      upright(f, at, -0.0016, 0.0016, y0 + 0.0095, y1 - 0.003, off + 0.0013, shade(o.leaf, 0.66));
      upright(f, at, 0.004, 0.0085, y0 + (y1 - y0) * 0.45, y0 + (y1 - y0) * 0.56, off + 0.0013, shade(o.trim, 1.1));
    }
  });
}

/**
 * Rain pipe with a head box, standing just off a wall corner. Four-sided and turned 45 degrees, so none of its faces
 * can share a plane with a wall, window or pilaster.
 */
export function downpipe(f: Frame, u: number, v: number, y0: number, y1: number, col: RGB): void {
  if (y1 - y0 < 0.05) return;
  detail(f, () => {
    f.cyl(f.b.s, u, y0, v, 0.0062, y1 - y0 - 0.0158, col, 4);
    f.cyl(f.b.s, u, y1 - 0.0236, v, 0.0082, 0.0143, shade(col, 1.15), 4);
  });
}

export interface WallKitO {
  /** Pipe and frame colour. */
  pipe: RGB;
  trim: RGB;
  /** Back door leaf; omit for no back door. */
  door?: RGB;
  hu: number;
  hv: number;
  /** Set false where the front corners carry their own piers or towers. */
  front?: boolean;
}

/** Makes a plain block look built: rain pipes on two corners, a back door under a hood and a meter box on the side. */
export function wallKit(f: Frame, u0: number, v0: number, u1: number, v1: number, y: number, top: number, o: WallKitO): void {
  const h = top - y;
  if (h < 0.07 || u1 - u0 < 0.12 || v1 - v0 < 0.08) return;
  const inU = (u: number): boolean => Math.abs(u) < o.hu - 0.028;
  const inV = (v: number): boolean => Math.abs(v) < o.hv - 0.028;
  if (inU(u1 + 0.0105) && inV(v0 + 0.022)) downpipe(f, u1 + 0.0105, v0 + 0.022, y, top, o.pipe);
  if (o.front !== false && inU(u0 + 0.012) && inV(v1 + 0.0105)) downpipe(f, u0 + 0.012, v1 + 0.0105, y, top, o.pipe);
  if (o.door && v0 - 0.045 > -o.hv + 0.02 && h > 0.085) {
    const cu = u0 + (u1 - u0) * 0.72;
    detail(f, () => f.face(f.b.s, cu, v0, 0, -1, -0.022, 0.022, y, y + 0.062, o.door!, 0, 0.0137));
    doorTrim(f, cu, v0, 0, -1, 0.022, y, y + 0.062, 0.0137, { trim: o.trim, hood: shade(o.trim, 0.78), reach: 0.022 });
  }
  if (inU(u1 + 0.012) && h > 0.08) {
    detail(f, () => {
      f.box(f.b.s, u1 + 0.0092, y + 0.012, (v0 + v1) / 2 + (v1 - v0) * 0.22, 0.012, 0.032, 0.036, shade(o.pipe, 1.25));
    });
  }
}

/** Two vents and a roof hatch in the back corner of a flat roof at height y. */
export function roofBits(f: Frame, u0: number, v0: number, u1: number, v1: number, y: number, col: RGB): void {
  const w = u1 - u0, d = v1 - v0;
  if (w < 0.2 || d < 0.16) return;
  detail(f, () => {
    f.box(f.b.s, u0 + 0.06, y, v0 + 0.055, 0.052, 0.0215, 0.044, col, { top: shade(col, 1.2), noBottom: true });
    f.cyl(f.b.m, u0 + 0.125, y, v0 + 0.048, 0.01, 0.0283, shade(col, 0.8), 6, 0.01, shade(col, 1.15));
    f.cyl(f.b.m, u1 - 0.052, y, v1 - 0.052, 0.012, 0.0362, shade(col, 0.72), 6, 0.016, shade(col, 0.6));
  });
}

/** Stacked timber crates with pale lids. */
export function crateStack(f: Frame, u: number, y: number, v: number, n: number, col: RGB): void {
  detail(f, () => {
    for (let i = 0; i < n; i++) {
      const up = i >= 2 ? 1 : 0;
      const cu = u + (up ? 0.017 + (i - 2) * 0.034 : i * 0.034);
      f.box(f.b.s, cu, y + up * 0.03, v + (i % 2) * 0.004, 0.03, 0.029, 0.03, shade(col, 1 - 0.08 * (i % 3)), { top: shade(col, 1.2), noBottom: true });
    }
  });
}

/** Upright casks or oil drums with a lid. */
export function drums(f: Frame, u: number, y: number, v: number, n: number, col: RGB, alongU = true): void {
  detail(f, () => {
    for (let i = 0; i < n; i++) {
      f.cyl(f.b.s, u + (alongU ? i * 0.028 : 0), y, v + (alongU ? 0 : i * 0.028), 0.012, 0.032, shade(col, 1 - 0.06 * (i % 2)), 7, 0.012, shade(col, 1.2));
    }
  });
}

/** Planting bed with a bright kerb and a few shrubs. */
export function bed(f: Frame, u0: number, v0: number, u1: number, v1: number, y: number, kerb: RGB, leaf: RGB): void {
  if (u1 - u0 < 0.04 || v1 - v0 < 0.02) return;
  detail(f, () => {
    f.rbox(f.b.s, u0, v0, u1, v1, y, 0.0125, kerb);
    f.flat(f.b.s, u0 + 0.006, v0 + 0.006, u1 - 0.006, v1 - 0.006, y + 0.0155, shade(leaf, 0.7));
    const long = u1 - u0 >= v1 - v0;
    const len = long ? u1 - u0 : v1 - v0;
    const r = Math.min(0.016, (long ? v1 - v0 : u1 - u0) * 0.42);
    const n = Math.max(1, Math.min(7, Math.round(len / 0.06)));
    for (let i = 0; i < n; i++) {
      const t = (i + 0.5) / n;
      f.dome(f.b.s, long ? u0 + len * t : (u0 + u1) / 2, y + 0.0155, long ? (v0 + v1) / 2 : v0 + len * t, r, shade(leaf, 1 + 0.14 * (i % 2)), 6, 2, 1);
    }
  });
}

/** Full sacks, two or three on the ground and one on top. */
export function sacks(f: Frame, u: number, y: number, v: number, n: number, col: RGB): void {
  detail(f, () => {
    for (let i = 0; i < n; i++) {
      const top = i >= 3 ? 1 : 0;
      f.dome(f.b.s, u + (top ? 0.013 : i * 0.026), y + top * 0.017, v + (i % 2) * 0.005, 0.016, shade(col, 1 - 0.07 * (i % 3)), 6, 2, 1.3);
    }
  });
}

/** A painted board hanging from an iron bracket, out from a wall with normal (nu, nv). */
export function hangSign(f: Frame, u: number, y: number, v: number, nu: number, nv: number, board: RGB, iron: RGB): void {
  detail(f, () => {
    f.box(f.b.m, u + nu * 0.022, y + 0.035, v + nv * 0.022, nu ? 0.044 : 0.0055, 0.0055, nu ? 0.0055 : 0.044, iron);
    f.box(f.b.s, u + nu * 0.028, y, v + nv * 0.028, nu ? 0.03 : 0.007, 0.028, nu ? 0.007 : 0.03, board, { top: shade(board, 1.25) });
  });
}

/** Low timber rail on short posts, running along u. */
export function rail(f: Frame, u0: number, u1: number, y: number, v: number, col: RGB): void {
  detail(f, () => {
    const n = Math.max(1, Math.round((u1 - u0) / 0.09));
    for (let i = 0; i <= n; i++) f.box(f.b.s, u0 + ((u1 - u0) * i) / n, y, v, 0.0085, 0.043, 0.0085, shade(col, 0.85), { noBottom: true });
    f.box(f.b.s, (u0 + u1) / 2, y + 0.0315, v, u1 - u0 + 0.012, 0.0065, 0.0066, shade(col, 1.15));
  });
}

const BACK_DOOR = rgb('#5a4636');

/**
 * `windowedBlock` with `wallKit` added: rain pipes, a meter box and, on ground-floor blocks, a back door. `lim` is the
 * lot's half extents (any catalog context will do).
 */
export function kitBlock(lim: { hu: number; hv: number }, f: Frame, u0: number, v0: number, u1: number, v1: number, y: number, floors: number, st: BlockStyle, seed: number): number {
  const top = windowedBlock(f, u0, v0, u1, v1, y, floors, st, seed);
  wallKit(f, u0, v0, u1, v1, y, top, { pipe: shade(st.wall, 0.6), trim: st.trim, door: y < 0.05 ? BACK_DOOR : undefined, hu: lim.hu, hv: lim.hv });
  return top;
}
