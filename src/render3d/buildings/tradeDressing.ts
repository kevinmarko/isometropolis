/**
 * Near-only dressing that says what a building is for: framed side windows, doors and roller shutters, downpipes,
 * bins, menu boards, café sets, planting beds, drums, sacks and racks. Shared by the business, park, venue and
 * waterfront builders.
 *
 * Every helper wraps itself in `detail()`, so the far LOD never pays for any of it. Wall helpers take a wall as
 * a point on its plane plus the outward normal (`Wall`), and `t` runs along it the same way `Frame.face` does.
 * Layers on a wall sit at 0.0045 / 0.0085 / 0.012 proud so nothing shares a plane.
 */
import { rgb, shade, type RGB } from '../geoKit.ts';
import { detail, hash01, type Lot } from './kit.ts';
import { dayGlassTint, WARM_LIT } from './world/shared.ts';

type Frame = Lot['f'];

/** A vertical wall plane: a point (cu, cv) on it and its outward normal (nu, nv), axis-aligned. */
export type Wall = readonly [cu: number, cv: number, nu: number, nv: number];

export const front = (v: number, cu = 0): Wall => [cu, v, 0, 1];
export const back = (v: number, cu = 0): Wall => [cu, v, 0, -1];
export const right = (u: number, cv = 0): Wall => [u, cv, 1, 0];
export const left = (u: number, cv = 0): Wall => [u, cv, -1, 0];

const STONE = rgb('#d6cdbb');
const IRON = rgb('#3b4248');
const WOOD = rgb('#8c623a');
const LEAF = rgb('#4f8a3c');
const SOIL = rgb('#6a4a34');
const BLOOMS: readonly RGB[] = [rgb('#e0566a'), rgb('#eec23a'), rgb('#b76ad0'), rgb('#f2efe4'), rgb('#ee8a34')];

/** A box standing proud of a wall: `tw` wide along it, `h` tall, `depth` out, its back `off` from the plane. */
function onWall(f: Frame, w: Wall, t: number, y: number, tw: number, h: number, depth: number, col: RGB, off = 0.001, bat = f.b.s): void {
  const [cu, cv, nu, nv] = w;
  const u = cu + nv * t + nu * (off + depth / 2);
  const v = cv - nu * t + nv * (off + depth / 2);
  f.box(bat, u, y, v, nu === 0 ? tw : depth, h, nu === 0 ? depth : tw, col);
}

function wallFace(f: Frame, bat: Frame['b']['s'], w: Wall, t0: number, t1: number, y0: number, y1: number, col: RGB, off: number, e = 0): void {
  f.face(bat, w[0], w[1], w[2], w[3], t0, t1, y0, y1, col, e, off);
}

/**
 * `n` framed windows between t0 and t1: a light surround, glass, a centre mullion and a projecting sill.
 * Lit panes use the office schedule (0.2) and only some of them, so a powered wall is not one slab of light.
 */
export function framedWindows(
  f: Frame,
  w: Wall,
  t0: number,
  t1: number,
  y0: number,
  y1: number,
  n: number,
  lit: number,
  o: { frame?: RGB; glass?: RGB; sill?: RGB; wFrac?: number; seed?: number; shutter?: RGB } = {}
): void {
  if (n <= 0 || t1 - t0 <= 0.02) return;
  const frame = o.frame ?? STONE;
  const glass = o.glass ?? rgb('#4a6478');
  const cell = (t1 - t0) / n;
  const half = (cell * (o.wFrac ?? 0.62)) / 2;
  detail(f, () => {
    for (let i = 0; i < n; i++) {
      const c = t0 + (i + 0.5) * cell;
      const on = lit > 0 && hash01((o.seed ?? 3) + i, 17, 41) < 0.6;
      wallFace(f, f.b.s, w, c - half - 0.006, c + half + 0.006, y0 - 0.004, y1 + 0.008, frame, 0.0045);
      wallFace(f, f.b.g, w, c - half, c + half, y0, y1, dayGlassTint(glass, WARM_LIT, on, 0.15), 0.0085, on ? 0.2 : 0);
      wallFace(f, f.b.s, w, c - 0.0026, c + 0.0026, y0, y1, frame, 0.012);
      wallFace(f, f.b.s, w, c - half - 0.01, c + half + 0.01, y0 - 0.012, y0 - 0.002, o.sill ?? shade(frame, 1.08), 0.012);
      if (o.shutter) {
        for (const s of [-1, 1]) {
          const x = c + s * (half + 0.015);
          wallFace(f, f.b.s, w, x - 0.007, x + 0.007, y0 - 0.002, y1 + 0.002, o.shutter, 0.0055);
        }
      }
    }
  });
}

/** A back or staff door: surround, leaf with a small light and an optional flat canopy. */
export function sideDoor(
  f: Frame,
  w: Wall,
  t: number,
  y: number,
  leaf: RGB,
  o: { width?: number; height?: number; frame?: RGB; canopy?: RGB } = {}
): void {
  const half = (o.width ?? 0.05) / 2;
  const h = o.height ?? 0.092;
  const frame = o.frame ?? STONE;
  detail(f, () => {
    wallFace(f, f.b.s, w, t - half - 0.008, t + half + 0.008, y, y + h + 0.008, frame, 0.0045);
    wallFace(f, f.b.s, w, t - half, t + half, y, y + h, leaf, 0.0085);
    wallFace(f, f.b.s, w, t - half * 0.5, t + half * 0.5, y + h * 0.62, y + h * 0.84, rgb('#8fb4c6'), 0.012);
    if (o.canopy) onWall(f, w, t, y + h + 0.016, half * 2 + 0.036, 0.01, 0.038, o.canopy, 0.002);
  });
}

/** A delivery roller door: frame, slatted shutter and header strip. */
export function rollerDoor(f: Frame, w: Wall, t: number, y: number, width: number, height: number, col: RGB, frame: RGB = IRON): void {
  const half = width / 2;
  detail(f, () => {
    wallFace(f, f.b.s, w, t - half - 0.009, t + half + 0.009, y, y + height + 0.006, frame, 0.0045);
    wallFace(f, f.b.s, w, t - half, t + half, y + 0.004, y + height, col, 0.0085);
    for (let i = 1; i < 3; i++) {
      const yy = y + (height * i) / 3;
      wallFace(f, f.b.s, w, t - half, t + half, yy - 0.002, yy + 0.002, shade(col, 0.72), 0.012);
    }
    wallFace(f, f.b.s, w, t - half - 0.014, t + half + 0.014, y + height + 0.006, y + height + 0.022, shade(frame, 1.12), 0.0138);
  });
}

/** Rainwater pipe with a hopper head, running up a wall at `t`. */
export function downpipe(f: Frame, w: Wall, t: number, y0: number, y1: number, col: RGB = IRON): void {
  detail(f, () => {
    wallFace(f, f.b.s, w, t - 0.0045, t + 0.0045, y0, y1 - 0.018, col, 0.011);
    wallFace(f, f.b.s, w, t - 0.011, t + 0.011, y1 - 0.018, y1 - 0.002, col, 0.0145);
  });
}

/** `n` flat pilasters (or corrugation ribs) spaced evenly from t0 to t1: one quad each, `off` proud. */
export function pilasters(f: Frame, w: Wall, t0: number, t1: number, y0: number, y1: number, n: number, col: RGB, tw = 0.018, off = 0.0105): void {
  detail(f, () => {
    for (let i = 0; i < n; i++) {
      const t = n === 1 ? (t0 + t1) / 2 : t0 + (i / (n - 1)) * (t1 - t0);
      wallFace(f, f.b.s, w, t - tw / 2, t + tw / 2, y0, y1, col, off);
    }
  });
}

/** A projecting course along a wall (belt course, coping, service pipe). */
export function course(f: Frame, w: Wall, t0: number, t1: number, y: number, h: number, col: RGB, depth = 0.01): void {
  detail(f, () => onWall(f, w, (t0 + t1) / 2, y, t1 - t0, h, depth, col, 0.001));
}

/** A sign hanging square off a wall on an iron bracket, with a light block for the lettering on both sides. */
export function bladeSign(f: Frame, w: Wall, t: number, y: number, board: RGB, ink: RGB): void {
  const [cu, cv, nu, nv] = w;
  const u = cu + nv * t, v = cv - nu * t;
  detail(f, () => {
    f.box(f.b.m, u + nu * 0.028, y + 0.05, v + nv * 0.028, nu === 0 ? 0.006 : 0.056, 0.006, nu === 0 ? 0.056 : 0.006, IRON);
    f.box(f.b.s, u + nu * 0.036, y, v + nv * 0.036, nu === 0 ? 0.01 : 0.042, 0.044, nu === 0 ? 0.042 : 0.01, board);
    for (const s of [-1, 1]) {
      f.face(f.b.s, u + nu * 0.036, v + nv * 0.036, nv * s, -nu * s, -0.014, 0.014, y + 0.012, y + 0.032, ink, 0, 0.008);
    }
  });
}

/** Pavement A-board (menu, offers) with three chalk lines. */
export function menuBoard(f: Frame, u: number, v: number, y: number, frame: RGB = WOOD): void {
  detail(f, () => {
    f.box(f.b.s, u, y, v, 0.042, 0.052, 0.012, frame);
    f.face(f.b.s, u, v, 0, 1, -0.017, 0.017, y + 0.008, y + 0.046, rgb('#2c332f'), 0, 0.0085);
    for (let i = 0; i < 3; i++) {
      f.face(f.b.s, u, v, 0, 1, -0.012, 0.012 - (i % 2) * 0.008, y + 0.014 + i * 0.01, y + 0.018 + i * 0.01, rgb('#e8e4d4'), 0, 0.012);
    }
  });
}

/** Round café table with two chairs, optionally under a parasol. */
export function cafeSet(f: Frame, u: number, v: number, y: number, top: RGB, chair: RGB, parasol?: RGB): void {
  detail(f, () => {
    f.box(f.b.m, u, y, v, 0.008, 0.026, 0.008, IRON);
    f.cyl(f.b.s, u, y + 0.026, v, 0.028, 0.006, top, 8);
    for (const s of [-1, 1]) {
      f.box(f.b.s, u + s * 0.043, y, v, 0.022, 0.018, 0.022, chair);
      f.box(f.b.s, u + s * 0.056, y + 0.018, v, 0.006, 0.024, 0.022, chair);
    }
    if (parasol) {
      f.box(f.b.m, u, y + 0.032, v, 0.006, 0.05, 0.006, IRON);
      f.cyl(f.b.s, u, y + 0.08, v, 0.052, 0.024, parasol, 8, 0.004);
    }
  });
}

/** Wheelie bins / recycling bins in a short row along u. */
export function bins(f: Frame, u: number, v: number, y: number, n = 2, cols: readonly RGB[] = [rgb('#2f6b4f'), rgb('#34607e'), rgb('#4a5058')]): void {
  detail(f, () => {
    for (let i = 0; i < n; i++) {
      const bu = u + i * 0.042;
      const c = cols[i % cols.length];
      f.box(f.b.s, bu, y, v, 0.032, 0.042, 0.032, c);
      f.box(f.b.s, bu, y + 0.042, v, 0.036, 0.008, 0.036, shade(c, 1.25));
    }
  });
}

/** Raised bed running between two corners, with clipped shrubs and flower heads. */
export function flowerBed(f: Frame, u0: number, v0: number, u1: number, v1: number, y: number, seed: number, edge: RGB = STONE): void {
  const alongU = u1 - u0 >= v1 - v0;
  const len = alongU ? u1 - u0 : v1 - v0;
  const n = Math.max(1, Math.round(len / 0.075));
  detail(f, () => {
    f.rbox(f.b.s, u0, v0, u1, v1, y, 0.018, edge, { top: SOIL });
    for (let i = 0; i < n; i++) {
      const t = (i + 0.5) / n;
      const u = alongU ? u0 + t * len : (u0 + u1) / 2;
      const v = alongU ? (v0 + v1) / 2 : v0 + t * len;
      const s = Math.min(0.038, (alongU ? v1 - v0 : u1 - u0) * 0.75);
      f.box(f.b.s, u, y + 0.018, v, s, 0.02, s, LEAF, { top: shade(LEAF, 1.15) });
      if (hash01(seed + i, 23, 61) > 0.3) {
        f.box(f.b.s, u, y + 0.038, v, s * 0.55, 0.01, s * 0.55, BLOOMS[Math.floor(hash01(seed + i, 5, 7) * BLOOMS.length)]);
      }
    }
  });
}

/** Planter tub with a clipped ball of green. */
export function tub(f: Frame, u: number, v: number, y: number, pot: RGB = rgb('#a9653f'), leaf: RGB = LEAF): void {
  detail(f, () => {
    f.cyl(f.b.s, u, y, v, 0.018, 0.026, pot, 6, 0.023);
    f.cyl(f.b.s, u, y + 0.026, v, 0.026, 0.034, leaf, 6, 0.006);
  });
}

/** Steel or oak drums standing together, lids darker than the sides. */
export function drums(f: Frame, u: number, v: number, y: number, n: number, col: RGB): void {
  detail(f, () => {
    for (let i = 0; i < n; i++) {
      const du = u + (i % 3) * 0.046 + (i >= 3 ? 0.023 : 0);
      const dv = v + (i >= 3 ? 0.042 : 0);
      f.cyl(f.b.s, du, y, dv, 0.021, 0.052, col, 6, 0.021, shade(col, 0.66));
    }
  });
}

/** Filled sacks leaning in a heap (flour, coffee, malt, feed). */
export function sacks(f: Frame, u: number, v: number, y: number, n: number, col: RGB = rgb('#c8a86e')): void {
  detail(f, () => {
    for (let i = 0; i < n; i++) {
      const row = i >= 3 ? 1 : 0;
      const su = u + (i - row * 3) * 0.038 + row * 0.019;
      f.box(f.b.s, su, y + row * 0.022, v, 0.034, 0.022, 0.046, shade(col, 1 - (i % 3) * 0.06), { top: shade(col, 1.1) });
    }
  });
}

/** A stack of loaded pallets: boards with goods on top, `levels` high. */
export function palletStack(f: Frame, u: number, v: number, y: number, levels: number, goods: RGB): void {
  detail(f, () => {
    for (let i = 0; i < levels; i++) {
      const yy = y + i * 0.04;
      f.box(f.b.s, u, yy, v, 0.066, 0.008, 0.056, WOOD);
      f.box(f.b.s, u, yy + 0.008, v, 0.056, 0.032, 0.046, i % 2 ? shade(goods, 0.9) : goods);
    }
  });
}

/** A short row of bollards along u (dock kerbs, forecourts). */
export function bollards(f: Frame, u0: number, u1: number, v: number, y: number, n: number, col: RGB = rgb('#e2b42c')): void {
  detail(f, () => {
    for (let i = 0; i < n; i++) {
      const u = n === 1 ? (u0 + u1) / 2 : u0 + (i / (n - 1)) * (u1 - u0);
      f.box(f.b.s, u, y, v, 0.014, 0.038, 0.014, col, { top: IRON });
    }
  });
}

/** Sheffield-stand bike rack with two bikes. */
export function bikeRack(f: Frame, u: number, v: number, y: number, col: RGB = rgb('#c23b32')): void {
  detail(f, () => {
    f.box(f.b.m, u, y + 0.0235, v, 0.09, 0.005, 0.005, IRON);
    for (const s of [-1, 1]) f.box(f.b.m, u + s * 0.044, y, v, 0.005, 0.024, 0.005, IRON);
    for (const s of [-1, 1]) {
      const bu = u + s * 0.022;
      for (const dv of [-0.022, 0.022]) f.box(f.b.s, bu, y, v + dv, 0.006, 0.022, 0.024, IRON);
      f.box(f.b.s, bu, y + 0.022, v, 0.006, 0.008, 0.044, s < 0 ? col : rgb('#2b6cb0'));
    }
  });
}

/** Park or street bench with a backrest, facing `+v` (or `+u` when `alongU` is false). */
export function seat(f: Frame, u: number, v: number, y: number, alongU = true, col: RGB = WOOD): void {
  detail(f, () => {
    const L = 0.078;
    f.box(f.b.m, u, y, v, alongU ? L * 0.8 : 0.018, 0.018, alongU ? 0.018 : L * 0.8, IRON);
    f.box(f.b.s, u, y + 0.018, v, alongU ? L : 0.028, 0.007, alongU ? 0.028 : L, col);
    f.box(f.b.s, alongU ? u : u - 0.016, y + 0.025, alongU ? v - 0.016 : v, alongU ? L : 0.007, 0.022, alongU ? 0.007 : L, col);
  });
}

/** Roof vent stacks with caps, at the given points. */
export function roofVents(f: Frame, y: number, points: ReadonlyArray<readonly [number, number]>, col: RGB = rgb('#aab4bc')): void {
  detail(f, () => {
    for (const [u, v] of points) {
      f.box(f.b.m, u, y, v, 0.02, 0.034, 0.02, col);
      f.box(f.b.m, u, y + 0.034, v, 0.036, 0.01, 0.036, shade(col, 0.8));
    }
  });
}

/** Low ribbed roof duct from one corner to the other, on two feet. */
export function roofDuct(f: Frame, u0: number, v0: number, u1: number, v1: number, y: number, col: RGB = rgb('#b4bec6')): void {
  detail(f, () => {
    f.rbox(f.b.m, u0, v0, u1, v1, y + 0.008, 0.028, col, { top: shade(col, 1.1) });
    const alongU = u1 - u0 >= v1 - v0;
    for (const t of [0.2, 0.8]) {
      const u = alongU ? u0 + (u1 - u0) * t : (u0 + u1) / 2;
      const v = alongU ? (v0 + v1) / 2 : v0 + (v1 - v0) * t;
      f.box(f.b.m, u, y, v, 0.02, 0.008, 0.02, shade(col, 0.7));
    }
  });
}

/** Board seams across a deck, laid along v at `pitch` intervals. `y` is just above the deck top. */
export function planks(f: Frame, u0: number, v0: number, u1: number, v1: number, y: number, col: RGB, pitch = 0.06): void {
  const n = Math.max(2, Math.round((u1 - u0) / pitch));
  detail(f, () => {
    for (let i = 1; i < n; i++) {
      const u = u0 + ((u1 - u0) * i) / n;
      f.flat(f.b.s, u - 0.0025, v0, u + 0.0025, v1, y, col);
    }
  });
}

/** Posts from one point to the other (axis-aligned) joined by a rope or rail at hand height. */
export function ropeRail(f: Frame, u0: number, v0: number, u1: number, v1: number, y: number, post: RGB, rope: RGB = rgb('#d8c9a6'), h = 0.042): void {
  const alongU = Math.abs(u1 - u0) >= Math.abs(v1 - v0);
  const len = alongU ? Math.abs(u1 - u0) : Math.abs(v1 - v0);
  const n = Math.max(1, Math.round(len / 0.13));
  detail(f, () => {
    for (let i = 0; i <= n; i++) {
      f.box(f.b.s, u0 + ((u1 - u0) * i) / n, y, v0 + ((v1 - v0) * i) / n, 0.012, h, 0.012, post, { top: shade(post, 1.2) });
    }
    f.box(f.b.s, (u0 + u1) / 2, y + h - 0.012, (v0 + v1) / 2, alongU ? len : 0.005, 0.005, alongU ? 0.005 : len, rope);
  });
}

/** A coiled mooring line lying on a quay. */
export function ropeCoil(f: Frame, u: number, v: number, y: number): void {
  detail(f, () => {
    f.cyl(f.b.s, u, y, v, 0.024, 0.008, rgb('#cdb98c'), 8, 0.022, rgb('#b8a374'));
    f.cyl(f.b.s, u, y + 0.008, v, 0.011, 0.004, rgb('#8c7a54'), 6);
  });
}

/** A little ticket or snack booth facing +v: counter window, ledge, striped pyramid roof. */
export function kiosk(f: Frame, u: number, v: number, y: number, body: RGB, roof: RGB): void {
  detail(f, () => {
    f.box(f.b.s, u, y, v, 0.09, 0.08, 0.07, body);
    f.face(f.b.g, u, v + 0.035, 0, 1, -0.028, 0.028, y + 0.038, y + 0.066, rgb('#3d5566'), 0, 0.0045);
    f.box(f.b.s, u, y + 0.03, v + 0.042, 0.074, 0.007, 0.016, shade(body, 0.82));
    f.box(f.b.s, u, y + 0.08, v, 0.108, 0.012, 0.09, rgb('#f2ead8'));
    f.hip(f.b.s, u, y + 0.092, v, 0.108, 0.09, 0.04, roof);
  });
}
