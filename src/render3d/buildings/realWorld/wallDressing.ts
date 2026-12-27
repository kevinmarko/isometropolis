/**
 * Finishes the walls a design left bare. After a builder has run, this looks at what it drew, finds the upright
 * walls with nothing on them (mostly backs and sides), and gives them framed windows with sills, a back door with
 * its step and canopy, a downpipe, and a few things in the yard that say what the place is for. Empty flat roofs
 * get a skylight and vents.
 *
 * It only ever fills space that is empty: a window goes where no other geometry sits in front of the wall, so it
 * cannot overlap what the builder drew, and walls buried inside another volume are left alone. Everything is
 * near-only (`detail()`), capped to a share of the design's own triangles, and takes its dice from the lot.
 */
import type { GeoBatch } from '../../geoKit.ts';
import { detail, hash01, rgb, weatherCol, type Lot, type RGB } from '../kit.ts';
import { dayGlassTint, WARM_LIT } from '../world/shared.ts';

/** What kind of place it is: sets the window shape and what stands in the yard. */
export type DressStyle = 'home' | 'shop' | 'works' | 'civic';

export interface DressOpts {
  /** No windows or door: blank walls that are the point of the design. Pipes, props and roof bits still go on. */
  blank?: boolean;
}

interface StyleDef {
  pitch: number;
  storey: number;
  ww: number;
  wh: number;
  office: boolean;
}

const STYLES: Record<DressStyle, StyleDef> = {
  home: { pitch: 0.13, storey: 0.1, ww: 0.042, wh: 0.048, office: false },
  shop: { pitch: 0.125, storey: 0.1, ww: 0.052, wh: 0.046, office: true },
  works: { pitch: 0.17, storey: 0.13, ww: 0.09, wh: 0.036, office: true },
  civic: { pitch: 0.12, storey: 0.11, ww: 0.036, wh: 0.062, office: true },
};

const GLASS = rgb('#46607a');
const BOARD = rgb('#5b4a3a');
const FRAME_LIGHT = rgb('#eee8da');
const FRAME_DARK = rgb('#544c42');
const STONE = rgb('#b9b2a4');
const PIPE = rgb('#4c535c');
const LANTERN = rgb('#ffe6a8');
const DOORS = ['#8c3a2e', '#2f5d86', '#35684a', '#6a4a2e', '#43474f'].map(rgb);
const SHUTTERS = ['#3f6e54', '#8a4436', '#3d5f80', '#6e6258'].map(rgb);
const BINS = ['#3d6b4a', '#3f5f8a', '#585d64'].map(rgb);
const CRATE = rgb('#a9804e');
const DRUMS = ['#2f6f8a', '#b4542f', '#7a8089'].map(rgb);
const AC = rgb('#b4bac0');

/** A triangle in lot-local coordinates. */
interface Tri {
  /** u, y, v for the three corners. */
  p: number[];
  nu: number;
  ny: number;
  nv: number;
  solid: boolean;
  col: RGB;
  emis: number;
}

interface Mark {
  bat: GeoBatch;
  from: number;
  solid: boolean;
}

function marks(lot: Lot): Mark[] {
  const b = lot.f.b;
  const out: Mark[] = [];
  const add = (x: GeoBatch | undefined | null, solid: boolean): void => {
    if (!x) return;
    const t = x.sink ?? x;
    out.push({ bat: t, from: t.vertexCount, solid });
    if (!x.sink && x.lodNear) out.push({ bat: x.lodNear, from: x.lodNear.vertexCount, solid });
  };
  add(b.s, true);
  add(b.g, false);
  add(b.e, false);
  add(b.m, true);
  add(b.treeNear, false);
  return out;
}

function collect(lot: Lot, ms: Mark[]): Tri[] {
  const f = lot.f;
  const out: Tri[] = [];
  for (const m of ms) {
    const n = m.bat.vertexCount;
    if (n <= m.from) continue;
    const pos = m.bat.pos, col = m.bat.col, emis = m.bat.emis;
    for (let v = m.from; v + 2 < n; v += 3) {
      const p = new Array<number>(9);
      for (let k = 0; k < 3; k++) {
        const i = (v + k) * 3;
        const dx = pos[i] - f.cx, dz = pos[i + 2] - f.cz;
        p[k * 3] = dx * f.Ux + dz * f.Uz;
        p[k * 3 + 1] = pos[i + 1] - f.y0;
        p[k * 3 + 2] = dx * f.Vx + dz * f.Vz;
      }
      const ax = p[3] - p[0], ay = p[4] - p[1], az = p[5] - p[2];
      const bx = p[6] - p[0], by = p[7] - p[1], bz = p[8] - p[2];
      const nx = ay * bz - az * by, ny = az * bx - ax * bz, nz = ax * by - ay * bx;
      const len = Math.hypot(nx, ny, nz);
      if (len < 1e-12) continue;
      const i = v * 3;
      const e = emis[v] ?? 0;
      // A floodlit wall carries a faint steady glow (under 0.12, below every window band), and solid ones are moved to
      // the emissive batch. It is still the same wall: read it as a plain solid one, or the trim would change with the
      // floodlights (rects() leaves glowing surfaces alone).
      const wash = e > 0 && e < 0.12;
      out.push({ p, nu: nx / len, ny: ny / len, nv: nz / len, solid: m.solid || wash, col: [col[i], col[i + 1], col[i + 2]], emis: wash ? 0 : e });
    }
  }
  return out;
}

/** A triangle seen from a surface: (a, b) across the surface, d in front of it. */
interface Rel {
  a: number[];
  b: number[];
  d: number[];
  a0: number;
  a1: number;
  b0: number;
  b1: number;
  d0: number;
  d1: number;
  /** Normal along the surface's own normal: +1 faces the same way, -1 faces it. */
  facing: number;
}

/** A flat rectangle that might want dressing. */
interface Rect {
  a0: number;
  a1: number;
  b0: number;
  b1: number;
  d: number;
  col: RGB;
}

/**
 * Rectangles made of two solid triangles in planes with the given normal (axis 0: +v, 1: +u, 2: -v, 3: -u,
 * 4: up). For walls (a, b) is (along the wall, height); for roofs it is (u, v).
 */
function rects(tris: Tri[], axis: number, minW: number, minH: number): Rect[] {
  const halves = new Map<string, Rect>();
  const out: Rect[] = [];
  for (const t of tris) {
    if (!t.solid || t.emis > 0) continue;
    const dot = axis === 0 ? t.nv : axis === 1 ? t.nu : axis === 2 ? -t.nv : axis === 3 ? -t.nu : t.ny;
    if (dot < 0.999) continue;
    let a0 = 1e9, a1 = -1e9, b0 = 1e9, b1 = -1e9, d = 0;
    const q: [number, number][] = [];
    for (let k = 0; k < 3; k++) {
      const u = t.p[k * 3], y = t.p[k * 3 + 1], v = t.p[k * 3 + 2];
      const [a, b, dd] = project(axis, u, y, v);
      q.push([a, b]);
      if (a < a0) a0 = a;
      if (a > a1) a1 = a;
      if (b < b0) b0 = b;
      if (b > b1) b1 = b;
      d += dd / 3;
    }
    if (a1 - a0 < minW || b1 - b0 < minH) continue;
    const area = Math.abs((q[1][0] - q[0][0]) * (q[2][1] - q[0][1]) - (q[2][0] - q[0][0]) * (q[1][1] - q[0][1])) / 2;
    if (Math.abs(area - ((a1 - a0) * (b1 - b0)) / 2) > area * 0.02) continue;
    const key = `${Math.round(d * 2000)}:${Math.round(a0 * 1000)}:${Math.round(a1 * 1000)}:${Math.round(b0 * 1000)}:${Math.round(b1 * 1000)}`;
    const prev = halves.get(key);
    if (prev) {
      halves.delete(key);
      out.push(prev);
    } else halves.set(key, { a0, a1, b0, b1, d, col: t.col });
  }
  return out.sort((x, y) => (y.a1 - y.a0) * (y.b1 - y.b0) - (x.a1 - x.a0) * (x.b1 - x.b0));
}

function project(axis: number, u: number, y: number, v: number): [number, number, number] {
  switch (axis) {
    case 0: return [u, y, v];
    case 1: return [-v, y, u];
    case 2: return [-u, y, -v];
    case 3: return [v, y, -u];
    default: return [u, v, y];
  }
}

/** Everything that stands in front of the rectangle's outline. */
function around(tris: Tri[], axis: number, r: Rect, pad: number): Rel[] {
  const out: Rel[] = [];
  // which of a corner's (u, y, v) gives a, b and d, and with what sign (see project())
  const ia = axis === 1 || axis === 3 ? 2 : 0;
  const sa = axis === 1 || axis === 2 ? -1 : 1;
  const ib = axis === 4 ? 2 : 1;
  const id = axis === 4 ? 1 : axis === 1 || axis === 3 ? 0 : 2;
  const sd = axis === 2 || axis === 3 ? -1 : 1;
  const lo = r.a0 - pad, hi = r.a1 + pad, lob = r.b0 - pad, hib = r.b1 + pad;
  for (const t of tris) {
    const p = t.p;
    const d0 = sd * p[id] - r.d, d1 = sd * p[3 + id] - r.d, d2 = sd * p[6 + id] - r.d;
    if (d0 < -0.003 && d1 < -0.003 && d2 < -0.003) continue;
    const x0 = sa * p[ia], x1 = sa * p[3 + ia], x2 = sa * p[6 + ia];
    if ((x0 < lo && x1 < lo && x2 < lo) || (x0 > hi && x1 > hi && x2 > hi)) continue;
    const y0 = p[ib], y1 = p[3 + ib], y2 = p[6 + ib];
    if ((y0 < lob && y1 < lob && y2 < lob) || (y0 > hib && y1 > hib && y2 > hib)) continue;
    const facing = axis === 0 ? t.nv : axis === 1 ? t.nu : axis === 2 ? -t.nv : axis === 3 ? -t.nu : t.ny;
    out.push({
      a: [x0, x1, x2], b: [y0, y1, y2], d: [d0, d1, d2],
      a0: Math.min(x0, x1, x2), a1: Math.max(x0, x1, x2), b0: Math.min(y0, y1, y2), b1: Math.max(y0, y1, y2),
      d0: Math.min(d0, d1, d2), d1: Math.max(d0, d1, d2), facing,
    });
  }
  return out;
}

/** True when nothing sits in the box [a0,a1] x [b0,b1] from just off the surface out to `depth`. */
function clear(rel: Rel[], a0: number, a1: number, b0: number, b1: number, depth: number): boolean {
  for (const t of rel) {
    if (t.d1 <= 0.0006 || t.d0 >= depth) continue;
    if (t.a1 <= a0 || t.a0 >= a1 || t.b1 <= b0 || t.b0 >= b1) continue;
    return false;
  }
  return true;
}

/** True when the point (a, b) of the surface is outdoors: not inside a solid and not backed onto another wall. */
function outdoors(rel: Rel[], a: number, b: number): boolean {
  let best = 1e9;
  let bestFacing = -1;
  for (const t of rel) {
    if (a < t.a0 || a > t.a1 || b < t.b0 || b > t.b1) continue;
    const ax = t.a[1] - t.a[0], ay = t.b[1] - t.b[0];
    const bx = t.a[2] - t.a[0], by = t.b[2] - t.b[0];
    const det = ax * by - bx * ay;
    if (Math.abs(det) < 1e-10) continue;
    const px = a - t.a[0], py = b - t.b[0];
    const s = (px * by - bx * py) / det;
    const q = (ax * py - px * ay) / det;
    if (s < -1e-4 || q < -1e-4 || s + q > 1.0001) continue;
    const d = t.d[0] + s * (t.d[1] - t.d[0]) + q * (t.d[2] - t.d[0]);
    if (Math.abs(d) < 0.003 && t.facing < -0.99) return false;
    if (d > 0.0015 && d < best) {
      best = d;
      bestFacing = t.facing;
    }
  }
  return bestFacing < 0.05;
}

function lum(c: RGB): number {
  return 0.3 * c[0] + 0.59 * c[1] + 0.11 * c[2];
}

interface Ctx {
  lot: Lot;
  def: StyleDef;
  style: DressStyle;
  boarded: boolean;
  lit: number;
  rnd: (k: number) => number;
  wc: (c: RGB) => RGB;
  left: number;
  k: number;
  /** What this pass has already hung on the current wall, so its own pieces never run into each other. */
  mine: Rel[];
  /** The same for every wall, as lot-space boxes [u0, u1, y0, y1, v0, v1, wall]: two walls meet at a corner. */
  boxes: number[][];
  wall: number;
}

function claim(c: Ctx, a0: number, a1: number, b0: number, b1: number, d0: number, d1: number): void {
  c.mine.push({ a: [], b: [], d: [], a0, a1, b0, b1, d0, d1, facing: 0 });
}

/** Books a lot-space box for the current wall; false when a piece hung on another wall is already there. */
function reserve(c: Ctx, axis: number, d: number, a0: number, a1: number, y0: number, y1: number, d0: number, d1: number): boolean {
  const lo = d + d0, hi = d + d1;
  const [u0, u1, v0, v1] = axis === 0 ? [a0, a1, lo, hi] : axis === 1 ? [lo, hi, -a1, -a0] : axis === 2 ? [-a1, -a0, -hi, -lo] : [-hi, -lo, a0, a1];
  const m = 0.002;
  if (c.boxes.some((q) => q[6] !== c.wall && u0 < q[1] + m && u1 > q[0] - m && y0 < q[3] + m && y1 > q[2] - m && v0 < q[5] + m && v1 > q[4] - m)) return false;
  c.boxes.push([u0, u1, y0, y1, v0, v1, c.wall]);
  return true;
}

/** A box from (a range, height range, depth range) on wall `axis` whose plane is at depth `d`. */
function wbox(c: Ctx, bat: GeoBatch, axis: number, d: number, a0: number, a1: number, y0: number, y1: number, d0: number, d1: number, col: RGB, e = 0): void {
  const f = c.lot.f;
  const lo = d + d0, hi = d + d1;
  if (!reserve(c, axis, d, a0, a1, y0, y1, d0, d1)) return;
  if (axis === 0) f.rbox(bat, a0, lo, a1, hi, y0, y1 - y0, col, { e });
  else if (axis === 1) f.rbox(bat, lo, -a1, hi, -a0, y0, y1 - y0, col, { e });
  else if (axis === 2) f.rbox(bat, -a1, -hi, -a0, -lo, y0, y1 - y0, col, { e });
  else f.rbox(bat, -hi, a0, -lo, a1, y0, y1 - y0, col, { e });
  claim(c, a0, a1, y0, y1, d0, d1);
  c.left -= 10;
}

/** A flat quad on wall `axis`, `off` proud of the wall. */
function wquad(c: Ctx, bat: GeoBatch, axis: number, d: number, a0: number, a1: number, y0: number, y1: number, off: number, col: RGB, e = 0): void {
  if (!reserve(c, axis, d, a0, a1, y0, y1, off - 0.0002, off)) return;
  const f = c.lot.f;
  const nu = axis === 1 ? 1 : axis === 3 ? -1 : 0;
  const nv = axis === 0 ? 1 : axis === 2 ? -1 : 0;
  // face() measures along the tangent (nv, -nu), which is the same direction project() calls `a`
  f.face(bat, nu * d, nv * d, nu, nv, a0, a1, y0, y1, col, e, off);
  claim(c, a0, a1, y0, y1, off - 0.0002, off);
  c.left -= 2;
}

function windowAt(c: Ctx, axis: number, d: number, a: number, y: number, ww: number, wh: number, frame: RGB, shutter: RGB | null, bars: number): void {
  const b = c.lot.f.b;
  const k = c.k++;
  wquad(c, b.s, axis, d, a - ww / 2 - 0.007, a + ww / 2 + 0.007, y - 0.005, y + wh + 0.006, 0.004, frame);
  if (c.boarded) wquad(c, b.s, axis, d, a - ww / 2, a + ww / 2, y, y + wh, 0.0075, c.wc(BOARD));
  else {
    const on = c.lit > 0 && c.rnd(k + 300) < 0.2 + c.lit * 0.55;
    const e = c.def.office ? 0.13 + c.rnd(k + 900) * 0.08 : 0.32 + c.rnd(k + 900) * 0.45;
    if (on) wquad(c, b.g, axis, d, a - ww / 2, a + ww / 2, y, y + wh, 0.0075, dayGlassTint(GLASS, WARM_LIT, true, 0.14), e);
    else wquad(c, b.g, axis, d, a - ww / 2, a + ww / 2, y, y + wh, 0.0075, GLASS);
    for (let i = 1; i <= bars; i++) {
      const at = a - ww / 2 + (ww * i) / (bars + 1);
      wquad(c, b.s, axis, d, at - 0.0017, at + 0.0017, y, y + wh, 0.01, frame);
    }
  }
  wbox(c, b.s, axis, d, a - ww / 2 - 0.01, a + ww / 2 + 0.01, y - 0.012, y - 0.0055, 0.001, 0.014, c.wc(STONE));
  wbox(c, b.s, axis, d, a - ww / 2 - 0.009, a + ww / 2 + 0.009, y + wh + 0.0065, y + wh + 0.0125, 0.001, 0.009, frame);
  if (shutter) {
    wquad(c, b.s, axis, d, a - ww / 2 - 0.023, a - ww / 2 - 0.009, y, y + wh, 0.0055, shutter);
    wquad(c, b.s, axis, d, a + ww / 2 + 0.009, a + ww / 2 + 0.023, y, y + wh, 0.0055, shutter);
  }
}

function backDoor(c: Ctx, axis: number, d: number, a: number, y0: number, frame: RGB, room: number): void {
  const b = c.lot.f.b;
  const roller = c.style === 'works';
  const w = roller ? 0.085 : 0.044;
  const h = roller ? 0.082 : 0.072;
  wquad(c, b.s, axis, d, a - w / 2 - 0.007, a + w / 2 + 0.007, y0 + 0.002, y0 + h + 0.008, 0.004, frame);
  const col = c.boarded ? c.wc(BOARD) : roller ? c.wc(PIPE) : c.wc(DOORS[Math.floor(c.rnd(5) * DOORS.length)]);
  wquad(c, b.s, axis, d, a - w / 2, a + w / 2, y0 + 0.002, y0 + h, 0.0075, col);
  if (roller) for (let i = 1; i < 5; i++) wquad(c, b.s, axis, d, a - w / 2, a + w / 2, y0 + (h * i) / 5, y0 + (h * i) / 5 + 0.0022, 0.01, frame);
  const out = Math.min(0.034, room);
  if (out > 0.016) {
    wbox(c, b.s, axis, d, a - w / 2 - 0.012, a + w / 2 + 0.012, y0, y0 + 0.011, 0.001, out, c.wc(STONE));
    wbox(c, b.s, axis, d, a - w / 2 - 0.014, a + w / 2 + 0.014, y0 + h + 0.012, y0 + h + 0.02, 0.001, out, c.wc(c.style === 'home' ? DOORS[0] : PIPE));
  }
  if (c.lit > 0 && !c.boarded) wbox(c, b.e, axis, d, a + w / 2 + 0.012, a + w / 2 + 0.022, y0 + h - 0.016, y0 + h - 0.004, 0.001, 0.012, LANTERN, 2.8);
}

/** Things standing against the foot of a back wall. */
function yardProp(c: Ctx, axis: number, d: number, a: number, y: number, pick: number): void {
  const b = c.lot.f.b;
  if (c.style === 'works') {
    if (pick < 0.5) {
      for (let i = 0; i < 2; i++) wbox(c, b.s, axis, d, a - 0.034 + i * 0.038, a - 0.002 + i * 0.038, y, y + 0.042, 0.012, 0.042, c.wc(DRUMS[(i + Math.floor(pick * 6)) % DRUMS.length]));
    } else {
      wbox(c, b.s, axis, d, a - 0.036, a + 0.036, y, y + 0.012, 0.01, 0.05, c.wc(CRATE));
      wbox(c, b.s, axis, d, a - 0.028, a + 0.014, y + 0.0135, y + 0.044, 0.015, 0.045, c.wc(CRATE));
    }
  } else if (c.style === 'shop' && pick < 0.5) {
    wbox(c, b.s, axis, d, a - 0.032, a + 0.002, y, y + 0.032, 0.012, 0.044, c.wc(CRATE));
    wbox(c, b.s, axis, d, a - 0.025, a - 0.003, y + 0.0335, y + 0.056, 0.016, 0.04, c.wc(CRATE));
    wbox(c, b.s, axis, d, a + 0.008, a + 0.036, y, y + 0.028, 0.012, 0.04, c.wc(CRATE));
  } else if (pick < 0.62) {
    for (let i = 0; i < 2; i++) {
      const col = c.wc(BINS[(i + Math.floor(pick * 8)) % BINS.length]);
      wbox(c, b.s, axis, d, a - 0.03 + i * 0.034, a - 0.004 + i * 0.034, y, y + 0.038, 0.012, 0.038, col);
      wbox(c, b.m, axis, d, a - 0.032 + i * 0.034, a - 0.002 + i * 0.034, y + 0.039, y + 0.044, 0.01, 0.04, c.wc(PIPE));
    }
  } else {
    wbox(c, b.s, axis, d, a - 0.04, a + 0.04, y, y + 0.018, 0.01, 0.038, c.wc(FRAME_DARK));
    for (let i = -1; i <= 1; i++) wbox(c, b.s, axis, d, a + i * 0.025 - 0.009, a + i * 0.025 + 0.009, y + 0.019, y + 0.034, 0.015, 0.033, c.wc(BINS[0]));
  }
}

function dressWall(c: Ctx, tris: Tri[], axis: number, r: Rect, opts: DressOpts, door: { done: boolean }): void {
  const lot = c.lot;
  const bound = (axis === 1 || axis === 3 ? lot.hu : lot.hv) - 0.021;
  const room = bound - r.d;
  if (room < 0.016 || r.b0 < -0.01) return;
  const w = r.a1 - r.a0, h = r.b1 - r.b0;
  const rel = around(tris, axis, r, 0.02);
  c.mine = [];
  c.wall++;
  const def = c.def;
  const rows = Math.max(1, Math.min(9, Math.floor((h - 0.008) / def.storey)));
  const sh = h / rows;
  const wh = Math.min(def.wh, sh * 0.55);
  const n = Math.max(1, Math.floor((w - 0.04) / def.pitch));
  const bw = (w - 0.03) / n;
  const ww = Math.min(def.ww, bw - 0.034);
  if (ww < 0.022 || wh < 0.022) return;
  const wallL = lum(r.col);
  const frame = c.wc(wallL > 0.42 ? FRAME_DARK : FRAME_LIGHT);
  const shutter = c.style === 'home' && c.rnd(7) < 0.5 && bw > ww + 0.06 ? c.wc(SHUTTERS[Math.floor(c.rnd(8) * SHUTTERS.length)]) : null;
  const sw = shutter ? ww / 2 + 0.026 : ww / 2 + 0.014;

  const cells: { a: number; y: number; row: number; col: number }[] = [];
  const open: { a: number; y: number; row: number; col: number }[] = [];
  for (let row = 0; row < rows; row++) {
    // workshops light their walls from high up
    const y = r.b0 + row * sh + (c.style === 'works' ? sh - wh - 0.028 : (sh - wh) * 0.52);
    for (let col = 0; col < n; col++) {
      const cell = { a: r.a0 + 0.015 + (col + 0.5) * bw, y, row, col };
      cells.push(cell);
      if (clear(rel, cell.a - sw, cell.a + sw, y - 0.016, y + wh + 0.016, 0.03) && outdoors(rel, cell.a, y + wh / 2) && outdoors(rel, cell.a - ww / 2, y) && outdoors(rel, cell.a + ww / 2, y + wh)) open.push(cell);
    }
  }
  // a storey the builder already fenestrated keeps its own rhythm: only storeys that are mostly bare get windows
  const bareRows = new Set<number>();
  for (let row = 0; row < rows; row++) {
    if (open.filter((o) => o.row === row).length >= Math.ceil(n * (axis === 0 ? 1 : 0.7))) bareRows.add(row);
  }
  const wanted = open.filter((o) => bareRows.has(o.row));
  const bare = wanted.length > 0 && (axis !== 0 || (open.length === cells.length && w > 0.28));
  const grounded = r.b0 < 0.05 && h >= 0.09;

  if (bare && !opts.blank) {
    const ground = wanted.filter((o) => o.row === 0);
    const doorCell = !door.done && grounded && axis !== 0 ? ground[Math.floor(c.rnd(11) * ground.length)] : undefined;
    let doorAt = -1;
    if (doorCell && clear(rel, doorCell.a - 0.062, doorCell.a + 0.062, r.b0 + 0.006, r.b0 + 0.108, 0.045)) {
      backDoor(c, axis, r.d, doorCell.a, r.b0, frame, room);
      door.done = true;
      doorAt = cells.indexOf(doorCell);
    }
    for (const cell of wanted) {
      if (c.left < 16) break;
      if (cells.indexOf(cell) === doorAt) continue;
      if (!clear(c.mine, cell.a - sw, cell.a + sw, cell.y - 0.014, cell.y + wh + 0.014, 0.03)) continue;
      windowAt(c, axis, r.d, cell.a, cell.y, ww, wh, frame, shutter, c.style === 'works' ? 3 : c.style === 'home' ? 1 : 0);
    }
    // a string course between floors, where the whole run is free
    if (rows > 1 && c.style !== 'works') {
      for (let row = 1; row < rows && c.left > 10; row++) {
        const y = r.b0 + row * sh - 0.004;
        if (clear(rel, r.a0 + 0.004, r.a1 - 0.004, y - 0.002, y + 0.01, 0.016) && clear(c.mine, r.a0 + 0.004, r.a1 - 0.004, y - 0.002, y + 0.01, 0.016)) wbox(c, lot.f.b.s, axis, r.d, r.a0 + 0.006, r.a1 - 0.006, y, y + 0.007, 0.0015, 0.007, frame);
      }
    }
    // buttress strips between the bays of a works shed
    if (c.style === 'works') {
      for (let col = 1; col < n && c.left > 10; col++) {
        const a = r.a0 + 0.015 + col * bw;
        if (clear(rel, a - 0.012, a + 0.012, r.b0 + 0.004, r.b1 - 0.006, 0.02) && clear(c.mine, a - 0.008, a + 0.008, r.b0 + 0.004, r.b1 - 0.006, 0.02)) wbox(c, lot.f.b.s, axis, r.d, a - 0.006, a + 0.006, r.b0 + 0.002, r.b1 - 0.008, 0.0013, Math.min(0.012, room), c.wc(STONE));
      }
    }
  }

  // downpipe with its hopper head at one end
  if (axis !== 0 && h >= 0.14 && c.left > 20) {
    const left = c.rnd(13 + axis) < 0.5;
    const a = left ? r.a0 + 0.012 : r.a1 - 0.012;
    if (clear(rel, a - 0.009, a + 0.009, r.b0 + 0.008, r.b1 - 0.004, 0.018) && clear(c.mine, a - 0.0085, a + 0.0085, r.b0 + 0.004, r.b1 - 0.004, 0.018) && outdoors(rel, a, r.b0 + h / 2)) {
      wbox(c, lot.f.b.m, axis, r.d, a - 0.0045, a + 0.0045, r.b0 + 0.004, r.b1 - 0.02, 0.0018, 0.009, c.wc(PIPE));
      wbox(c, lot.f.b.m, axis, r.d, a - 0.008, a + 0.008, r.b1 - 0.0195, r.b1 - 0.006, 0.0022, 0.012, c.wc(PIPE));
    }
  }

  // yard things against the back and side walls, and service boxes on works and shops
  if (grounded && axis !== 0 && room > 0.055) {
    const slots = Math.max(1, Math.floor(w / 0.2));
    for (let i = 0; i < slots && c.left > 40; i++) {
      if (c.rnd(20 + axis * 7 + i) > (axis === 2 ? 0.75 : 0.4)) continue;
      const a = r.a0 + (i + 0.5) * (w / slots);
      // nothing on the wall up to prop height, and nothing standing or lying on the ground in front
      if (!clear(rel, a - 0.046, a + 0.046, Math.max(0.0125, r.b0 + 0.003), r.b0 + 0.064, 0.056)) continue;
      if (!outdoors(rel, a, r.b0 + 0.03)) continue;
      if (!clear(c.mine, a - 0.046, a + 0.046, Math.max(0.0085, r.b0), r.b0 + 0.064, 0.056)) continue;
      yardProp(c, axis, r.d, a, Math.max(0.0085, r.b0), c.rnd(40 + axis * 7 + i));
    }
    if (c.style !== 'home' && c.left > 14) {
      const a = r.a1 - 0.05;
      const y = r.b0 + h * 0.34;
      if (clear(rel, a - 0.028, a + 0.028, y - 0.004, y + 0.038, 0.025) && clear(c.mine, a - 0.028, a + 0.028, y - 0.004, y + 0.038, 0.025) && outdoors(rel, a, y + 0.015)) {
        wbox(c, lot.f.b.m, axis, r.d, a - 0.022, a + 0.022, y, y + 0.03, 0.001, 0.016, c.wc(AC));
      }
    }
  }
}

/** A skylight and a couple of vents on a flat roof nothing else has claimed. */
function dressRoof(c: Ctx, tris: Tri[], r: Rect): void {
  const lot = c.lot;
  const w = r.a1 - r.a0, dp = r.b1 - r.b0;
  const roof: Rect = { ...r, d: r.d };
  const rel = around(tris, 4, roof, 0);
  const b = lot.f.b;
  const y = r.d;
  const spot = (i: number, ru: number, rv: number): [number, number] | null => {
    const u = r.a0 + 0.035 + ru + c.rnd(60 + i) * Math.max(0, w - 0.07 - 2 * ru);
    const v = r.b0 + 0.035 + rv + c.rnd(80 + i) * Math.max(0, dp - 0.07 - 2 * rv);
    if (u + ru > r.a1 - 0.03 || v + rv > r.b1 - 0.03) return null;
    if (!clear(rel, u - ru - 0.012, u + ru + 0.012, v - rv - 0.012, v + rv + 0.012, 0.09)) return null;
    return outdoors(rel, u, v) ? [u, v] : null;
  };
  const glassRoof = c.style !== 'works';
  const taken: [number, number, number, number][] = [];
  for (let i = 0; i < 4 && c.left > 24; i++) {
    const big = i === 0 && glassRoof;
    const ru = big ? 0.042 : 0.02, rv = big ? 0.028 : 0.017;
    const at = spot(i, ru, rv);
    if (!at) continue;
    const [u, v] = at;
    if (taken.some((t) => u - ru - 0.01 < t[2] && u + ru + 0.01 > t[0] && v - rv - 0.01 < t[3] && v + rv + 0.01 > t[1])) continue;
    taken.push([u - ru, v - rv, u + ru, v + rv]);
    if (big) {
      lot.f.rbox(b.s, u - ru, v - rv, u + ru, v + rv, y, 0.013, c.wc(FRAME_LIGHT));
      lot.f.flat(b.g, u - ru + 0.007, v - rv + 0.007, u + ru - 0.007, v + rv - 0.007, y + 0.018, c.boarded ? BOARD : GLASS);
      c.left -= 12;
    } else {
      lot.f.rbox(b.m, u - ru, v - rv, u + ru, v + rv, y, 0.024, c.wc(AC));
      lot.f.rbox(b.m, u - ru * 0.55, v - rv * 0.55, u + ru * 0.55, v + rv * 0.55, y + 0.0255, 0.006, c.wc(PIPE));
      c.left -= 20;
    }
  }
}

/** Builds the design, then finishes whatever it left bare. */
export function dressLot(build: (lot: Lot) => void, style: DressStyle, opts: DressOpts, lot: Lot): void {
  const ms = marks(lot);
  build(lot);
  const tris = collect(lot, ms);
  if (tris.length < 12) return;
  const n = tris.length;
  // small designs may nearly double; the big ones get about a quarter more, under the 1x1 and overall caps
  const share = n < 600 ? Math.min(n * 0.85, 430) : Math.max(380, n * 0.22);
  const cap = lot.w * lot.h === 1 ? 6800 : 11200;
  const budget = Math.min(share, 1400, cap - n);
  if (budget < 40) return;
  const boarded = lot.abandoned || lot.damaged || lot.scorched;
  const base = Math.floor(lot.r(3911) * 1e6);
  const c: Ctx = {
    lot,
    def: STYLES[style],
    style,
    boarded,
    lit: boarded ? 0 : lot.lit,
    rnd: (k) => hash01(base, k, 3912),
    wc: (col) => weatherCol(lot, col),
    left: budget,
    k: 0,
    mine: [],
    boxes: [],
    wall: 0,
  };
  detail(lot.f, () => {
    const door = { done: false };
    // the back first, then the sides, then a front with nothing on it at all
    for (const axis of [2, 1, 3, 0]) {
      for (const r of rects(tris, axis, 0.13, 0.075).slice(0, 14)) {
        if (c.left < 20) break;
        dressWall(c, tris, axis, r, opts, door);
      }
    }
    let roofs = 0;
    for (const r of rects(tris, 4, 0.16, 0.14)) {
      if (roofs >= 2 || c.left < 24) break;
      if (r.d < 0.14) continue;
      const before = c.left;
      dressRoof(c, tris, r);
      if (c.left < before) roofs++;
    }
  });
}

/** A builder that dresses its own bare walls. */
export function dressed(build: (lot: Lot) => void, style: DressStyle, opts: DressOpts = {}): (lot: Lot) => void {
  return (lot) => dressLot(build, style, opts, lot);
}

/** The style that suits a structure type. */
export function styleForStructure(st: string): DressStyle {
  if (/house|townhouse|villa|apartment|manor/.test(st)) return 'home';
  if (/factory|workshop|warehouse|plant|mill|brewery|depot|hub|granary|refinery|foundry|data_center|logistics/.test(st)) return 'works';
  if (/bank|court|hall|museum|library|university|school|cathedral|shrine|station|exchange|opera|police|fire|hospital|college|terminal|stadium|arena|amphitheater|lighthouse|tower$/.test(st)) return 'civic';
  return 'shop';
}
