/**
 * Near-zoom ornament shared by the world-style districts: shutters, window heads, doors, awnings, balconies,
 * chimneys, planting and street furniture.
 *
 * Every helper here draws near-only geometry (`detail()`), so far-LOD triangle counts do not move. Facade parts sit
 * `OFF` proud of the wall they decorate (no coplanar faces), and line up with the windows of `emitCurtainRingStack`
 * through `bays()` / `floors()`. Callers decide what is lit: pass `on` wherever a helper can glow.
 */
import type { GeoBatch, RGB, V3 } from '../../geoKit.ts';
import { rgb, shade } from '../../geoKit.ts';
import { Frame, Lot, detail, mansard } from '../kit.ts';
import { PRI_HELPER, curtainBands, later, lotMetrics, styleRoom } from './shared.ts';

/** Gap between a facade and anything painted on it. */
const OFF = 0.0028;

export const WHITE_TRIM = rgb('#f3efe4');
export const IRON = rgb('#2b313a');
export const LEAF = rgb('#4f9440');
export const LEAF_DARK = rgb('#2f6e38');
export const TRUNK = rgb('#6b4a32');
export const CLAY = rgb('#b8653f');
export const LAMP_GLOW = rgb('#ffdc8c');
const PANE = rgb('#46657d');
const BRASS = rgb('#e0bd62');
export const BLOOMS: readonly RGB[] = [rgb('#e0526a'), rgb('#f2b63c'), rgb('#d873b4'), rgb('#f08048')];

/* ------------------------------------------------------------------------------------------ */
/* Facades                                                                                     */
/* ------------------------------------------------------------------------------------------ */

/** A wall: side 0 = +v (street), 1 = +u, 2 = -v, 3 = -u; `plane` = distance from the lot centre, `half` = half width. */
export interface Face {
  side: 0 | 1 | 2 | 3;
  plane: number;
  half: number;
}

const NORMALS: ReadonlyArray<readonly [number, number]> = [[0, 1], [1, 0], [0, -1], [-1, 0]];

/** Street wall of a block with half extents hw x hd. */
export const front = (hw: number, hd: number): Face => ({ side: 0, plane: hd, half: hw });
/** Right-hand (+u) wall of a block with half extents hw x hd. */
export const right = (hw: number, hd: number): Face => ({ side: 1, plane: hw, half: hd });
/** The two walls the default camera sees. */
export const faces = (hw: number, hd: number): Face[] => [front(hw, hd), right(hw, hd)];

/** Point on (or proud of) a face: `t` runs along the wall, `y` up, `out` away from it. */
export function on(face: Face, t: number, y: number, out = OFF): V3 {
  const [nu, nv] = NORMALS[face.side];
  const d = face.plane + out;
  return [nu * d + nv * t, y, nv * d - nu * t];
}

export function panel(f: Frame, face: Face, t0: number, t1: number, y0: number, y1: number, col: RGB, out = OFF, e = 0, bat: GeoBatch = f.b.s): void {
  detail(f, () => f.quad(bat, on(face, t0, y0, out), on(face, t1, y0, out), on(face, t1, y1, out), on(face, t0, y1, out), col, e));
}

export function gableTri(f: Frame, face: Face, t0: number, t1: number, y: number, h: number, col: RGB, out = OFF): void {
  detail(f, () => f.tri(f.b.s, on(face, t0, y, out), on(face, t1, y, out), on(face, (t0 + t1) / 2, y + h, out), col));
}

/** Window bay centres and widths, matching `emitWindowedBand` on a wall of half width `half`. */
export function bays(half: number, masonry = true): Array<{ t: number; w: number; gap: number }> {
  const len = half * 2;
  const n = Math.max(1, Math.min(7, Math.round(len / 0.132)));
  const endPier = masonry ? Math.min(0.2, Math.max(0.12, 0.045 / len)) : Math.min(0.16, Math.max(0.055, 0.022 / len));
  const step = (1 - 2 * endPier) / n;
  const halfMul = n > 1 ? step * (masonry ? 0.3 : 0.16) : 0;
  const out: Array<{ t: number; w: number; gap: number }> = [];
  for (let k = 0; k < n; k++) {
    const c0 = endPier + k * step;
    const c1 = c0 + step;
    const w0 = k === 0 ? c0 : c0 + halfMul;
    const w1 = k === n - 1 ? c1 : c1 - halfMul;
    out.push({ t: ((w0 + w1) / 2 - 0.5) * len, w: (w1 - w0) * len, gap: halfMul * 2 * len });
  }
  return out;
}

/** Window bottom and height of every floor, matching `emitCurtainRingStack(yStart, totalH, bands)`. */
export function floors(yStart: number, totalH: number, bands: number, masonry = true): Array<{ y: number; h: number }> {
  const { nBands, bandH, spH } = curtainBands(totalH, bands, masonry);
  return Array.from({ length: nBands }, (_, i) => ({ y: yStart + i * bandH + spH, h: bandH - spH }));
}

export type Floor = { y: number; h: number };

/** A pair of open shutters beside every window of the given floors. */
export function shutters(f: Frame, face: Face, rows: readonly Floor[], col: RGB, every = 1): void {
  const bs = bays(face.half);
  detail(f, () => {
    for (const row of rows) {
      bs.forEach((b, i) => {
        if (i % every !== 0) return;
        const sw = Math.max(0.008, Math.min(0.018, b.gap * 0.36, b.w * 0.36));
        panel(f, face, b.t - b.w / 2 - sw, b.t - b.w / 2 - 0.001, row.y, row.y + row.h, col);
        panel(f, face, b.t + b.w / 2 + 0.001, b.t + b.w / 2 + sw, row.y, row.y + row.h, col);
      });
    }
  });
}

/** Pointed (or shallow triangular) heads over the windows of one floor. */
export function arches(f: Frame, face: Face, row: Floor, col: RGB, rise = 0.028, every = 1): void {
  const bs = bays(face.half);
  detail(f, () => {
    bs.forEach((b, i) => {
      if (i % every === 0) gableTri(f, face, b.t - b.w * 0.66, b.t + b.w * 0.66, row.y + row.h - 0.004, rise, col, OFF * 1.8);
    });
  });
}

/** One continuous stone sill / string course along a floor. */
export function sillLine(f: Frame, face: Face, y: number, col: RGB, h = 0.009, inset = 0.012): void {
  panel(f, face, -face.half + inset, face.half - inset, y - h, y, col, OFF * 1.4);
}

/** Flower boxes under the windows of one floor. */
export function flowerBoxes(f: Frame, face: Face, row: Floor, seed: number, every = 2): void {
  const bs = bays(face.half);
  detail(f, () => {
    bs.forEach((b, i) => {
      if (i % every !== (seed % every)) return;
      panel(f, face, b.t - b.w * 0.62, b.t + b.w * 0.62, row.y - 0.014, row.y + 0.002, LEAF, OFF * 3);
      panel(f, face, b.t - b.w * 0.34, b.t + b.w * 0.34, row.y - 0.004, row.y + 0.009, BLOOMS[(seed + i) % BLOOMS.length], OFF * 3.9);
    });
  });
}

/** A projecting balcony: stone slab with an iron rail. */
export function balcony(f: Frame, face: Face, t: number, w: number, y: number, slab: RGB, rail: RGB = IRON, depth = 0.034): void {
  detail(f, () => {
    const t0 = t - w / 2;
    const t1 = t + w / 2;
    f.quad(f.b.s, on(face, t0, y + 0.01, depth), on(face, t1, y + 0.01, depth), on(face, t1, y + 0.01, 0), on(face, t0, y + 0.01, 0), slab);
    panel(f, face, t0, t1, y - 0.002, y + 0.01, shade(slab, 0.82), depth);
    panel(f, face, t0, t1, y + 0.03, y + 0.038, rail, depth - 0.002);
    // stone corbels under the slab (two triangles each, seen from either side)
    for (const tc of [t0 + 0.012, t1 - 0.012]) {
      const a = on(face, tc, y - 0.002, 0.002);
      const b = on(face, tc, y - 0.002, depth - 0.008);
      const c = on(face, tc, y - 0.024, 0.002);
      later(f, PRI_HELPER, [a, b, c], shade(slab, 0.7));
      later(f, PRI_HELPER, [a, c, b], shade(slab, 0.7));
    }
    for (let i = 0; i <= 3; i++) {
      const tp = t0 + 0.004 + ((w - 0.014) * i) / 3;
      panel(f, face, tp, tp + 0.006, y + 0.01, y + 0.03, rail, depth - 0.0035);
    }
  });
}

/** A door in a stone frame, with a step. `arched` adds a fanlight head. */
export function door(f: Frame, face: Face, t: number, y: number, w: number, h: number, col: RGB, frame: RGB = WHITE_TRIM, arched = false, out = OFF * 2): void {
  detail(f, () => {
    panel(f, face, t - w / 2 - 0.01, t + w / 2 + 0.01, y, y + h + 0.01, frame, out);
    panel(f, face, t - w / 2, t + w / 2, y, y + h, col, out + 0.002);
    if (arched) gableTri(f, face, t - w / 2 - 0.01, t + w / 2 + 0.01, y + h + 0.01, w * 0.45, frame, out);
    doorTrim(f, face, t, y, w, h, col, frame, arched, out);
  });
}

/** Handle, panel line, stone step and (on a square-headed door) a little hood on brackets. */
function doorTrim(f: Frame, face: Face, t: number, y: number, w: number, h: number, col: RGB, frame: RGB, arched: boolean, out: number): void {
  const room = styleRoom(face.side, face.plane);
  if (room <= 0 || h < 0.04) return;
  const quad = (a: V3, b: V3, c: V3, d: V3, tint: RGB): void => later(f, PRI_HELPER, [a, b, c, d], tint);
  const flat = (t0: number, t1: number, y0: number, y1: number, tint: RGB, o: number): void =>
    quad(on(face, t0, y0, o), on(face, t1, y0, o), on(face, t1, y1, o), on(face, t0, y1, o), tint);
  flat(t + w * 0.2, t + w * 0.34, y + h * 0.42, y + h * 0.52, BRASS, out + 0.0035);
  if (w > 0.038) flat(t - 0.0016, t + 0.0016, y + 0.004, y + h * 0.94, shade(col, 0.66), out + 0.0032);
  const stepOut = Math.min(out + 0.018, room);
  if (stepOut > out + 0.006) {
    const t0 = t - w / 2 - 0.014;
    const t1 = t + w / 2 + 0.014;
    quad(on(face, t0, y + 0.008, stepOut), on(face, t1, y + 0.008, stepOut), on(face, t1, y + 0.008, 0), on(face, t0, y + 0.008, 0), shade(frame, 0.92));
    flat(t0, t1, y, y + 0.008, shade(frame, 0.74), stepOut);
  }
  const hoodOut = Math.min(out + 0.022, room);
  if (!arched && hoodOut > out + 0.008 && w > 0.03) {
    const t0 = t - w / 2 - 0.016;
    const t1 = t + w / 2 + 0.016;
    const hy = y + h + 0.012;
    const hood = shade(col, 1.25);
    quad(on(face, t0, hy + 0.008, hoodOut), on(face, t1, hy + 0.008, hoodOut), on(face, t1, hy + 0.017, 0), on(face, t0, hy + 0.017, 0), hood);
    flat(t0, t1, hy, hy + 0.008, shade(hood, 0.72), hoodOut);
    for (const k of [t0 + 0.003, t1 - 0.008]) flat(k, k + 0.005, hy - 0.016, hy, shade(frame, 0.8), out + 0.0028);
  }
}

/** A sloped awning, striped when two colours are given. */
export function awningStripes(f: Frame, face: Face, t0: number, t1: number, y: number, colA: RGB, colB: RGB = colA, n = 1, depth = 0.05, drop = 0.026): void {
  detail(f, () => {
    const step = (t1 - t0) / n;
    for (let i = 0; i < n; i++) {
      const a = t0 + i * step;
      const b = a + step;
      const col = i % 2 === 0 ? colA : colB;
      f.quad(f.b.s, on(face, a, y, depth), on(face, b, y, depth), on(face, b, y + drop, OFF), on(face, a, y + drop, OFF), col);
      panel(f, face, a, b, y - 0.012, y, shade(col, 0.82), depth);
      // scalloped edge
      const sc = Math.max(1, Math.round((b - a) / 0.03));
      for (let k = 0; k < sc; k++) {
        const s0 = a + ((b - a) * k) / sc;
        const s1 = a + ((b - a) * (k + 1)) / sc;
        later(f, PRI_HELPER, [on(face, s0, y - 0.012, depth), on(face, (s0 + s1) / 2, y - 0.024, depth), on(face, s1, y - 0.012, depth)], shade(col, 0.82));
      }
    }
    // closed ends
    later(f, PRI_HELPER, [on(face, t0, y, depth), on(face, t0, y + drop, OFF), on(face, t0, y, OFF)], shade(colA, 0.72));
    later(f, PRI_HELPER, [on(face, t1, y, depth), on(face, t1, y, OFF), on(face, t1, y + drop, OFF)], shade(colA, 0.72));
  });
}

/** A projecting blade sign (both faces), glowing when `lit`. */
export function bladeSign(f: Frame, face: Face, t: number, y: number, h: number, col: RGB, lit: boolean, depth = 0.04, e = 3.72): void {
  detail(f, () => {
    const bat = lit ? f.b.e : f.b.s;
    const q = on(face, t, y, depth * 0.55);
    const along = face.side === 0 || face.side === 2;
    f.box(bat, q[0], y, q[2], along ? 0.012 : depth, h, along ? depth : 0.012, col, { e: lit ? e : 0 });
  });
}

/* ------------------------------------------------------------------------------------------ */
/* Roof and ground                                                                             */
/* ------------------------------------------------------------------------------------------ */

export function patch(f: Frame, u0: number, v0: number, u1: number, v1: number, y: number, col: RGB): void {
  detail(f, () => f.flat(f.b.s, u0, v0, u1, v1, y, col));
}

/** Free-standing near-only box. */
export function block(f: Frame, u: number, y: number, v: number, su: number, sy: number, sv: number, col: RGB, top?: RGB): void {
  detail(f, () => f.box(f.b.s, u, y, v, su, sy, sv, col, top ? { top } : {}));
}

/** Brick stack with clay pots. */
export function chimney(f: Frame, u: number, y: number, v: number, h: number, col: RGB, pot: RGB = CLAY, wide = 0.05): void {
  detail(f, () => {
    f.box(f.b.s, u, y, v, wide, h, 0.032, col, { top: WHITE_TRIM });
    f.box(f.b.s, u, y + h - 0.016, v, wide + 0.01, 0.009, 0.042, shade(col, 1.2));
    f.box(f.b.s, u - wide * 0.22, y + h, v, 0.012, 0.02, 0.012, pot);
    f.box(f.b.s, u + wide * 0.22, y + h, v, 0.012, 0.02, 0.012, pot);
  });
}

/** Little gabled roof window on a pitched or mansard roof; `v` is its front plane. */
export function dormer(f: Frame, face: Face, t: number, y: number, w: number, h: number, wall: RGB, roof: RGB, depth: number): void {
  detail(f, () => {
    const back: Face = { ...face, plane: face.plane - depth };
    const t0 = t - w / 2;
    const t1 = t + w / 2;
    panel(f, face, t0, t1, y, y + h, wall, 0);
    panel(f, face, t0 + w * 0.22, t1 - w * 0.22, y + h * 0.18, y + h * 0.86, PANE, OFF);
    gableTri(f, face, t0 - 0.004, t1 + 0.004, y + h, w * 0.38, wall, 0);
    const apex = y + h + w * 0.38;
    // two roof slopes running back into the main roof
    f.quad(f.b.s, on(face, t1 + 0.004, y + h, 0), on(back, t1 + 0.004, y + h, 0), on(back, t, apex, 0), on(face, t, apex, 0), roof);
    f.quad(f.b.s, on(back, t0 - 0.004, y + h, 0), on(face, t0 - 0.004, y + h, 0), on(face, t, apex, 0), on(back, t, apex, 0), shade(roof, 1.12));
  });
}

/** Four-sided cone: cypress, finial, parasol, tent roof. */
export function cone(f: Frame, u: number, y: number, v: number, r: number, h: number, col: RGB): void {
  detail(f, () => {
    const apex: V3 = [u, y + h, v];
    const p: V3[] = [[u, y, v + r], [u + r, y, v], [u, y, v - r], [u - r, y, v]];
    for (let i = 0; i < 4; i++) f.tri(f.b.s, p[i], p[(i + 1) % 4], apex, shade(col, i % 2 === 0 ? 1.12 : 0.9));
  });
}

/** Small round tree (eight faces on a stub trunk). */
export function bush(f: Frame, u: number, y: number, v: number, r: number, col: RGB = LEAF, trunk = 0): void {
  detail(f, () => {
    if (trunk > 0) f.box(f.b.s, u, y, v, 0.012, trunk + r * 0.3, 0.012, TRUNK);
    const yc = y + trunk + r;
    const eq: V3[] = [[u, yc, v + r], [u + r, yc, v], [u, yc, v - r], [u - r, yc, v]];
    const top: V3 = [u, yc + r, v];
    const bot: V3 = [u, yc - r * 0.85, v];
    for (let i = 0; i < 4; i++) {
      f.tri(f.b.s, eq[i], eq[(i + 1) % 4], top, shade(col, i % 2 === 0 ? 1.18 : 1.0));
      f.tri(f.b.s, eq[(i + 1) % 4], eq[i], bot, shade(col, i % 2 === 0 ? 0.8 : 0.68));
    }
  });
}

/** Box planter with a clipped shrub. */
export function planter(f: Frame, u: number, y: number, v: number, stone: RGB, leaf: RGB = LEAF, r = 0.026): void {
  detail(f, () => {
    f.box(f.b.s, u, y, v, r * 2.2, 0.022, r * 2.2, stone);
    bush(f, u, y + 0.018, v, r, leaf);
  });
}

/** Cypress in a pot. */
export function cypress(f: Frame, u: number, y: number, v: number, h = 0.13, col: RGB = LEAF_DARK): void {
  detail(f, () => {
    f.box(f.b.s, u, y, v, 0.036, 0.018, 0.036, CLAY);
    cone(f, u, y + 0.018, v, 0.022, h, col);
  });
}

/** Cafe table under a parasol. */
export function parasol(f: Frame, u: number, y: number, v: number, col: RGB, r = 0.04): void {
  detail(f, () => {
    f.box(f.b.s, u, y, v, 0.008, 0.058, 0.008, IRON);
    cone(f, u, y + 0.055, v, r, 0.022, col);
  });
}

/** Street lamp; the lantern glows only when `lit`. */
export function lamp(f: Frame, u: number, y: number, v: number, lit: boolean, h = 0.1, pole: RGB = IRON): void {
  detail(f, () => {
    f.box(f.b.s, u, y, v, 0.009, h, 0.009, pole);
    f.box(lit ? f.b.e : f.b.s, u, y + h, v, 0.022, 0.022, 0.022, lit ? LAMP_GLOW : WHITE_TRIM, { e: lit ? 2.7 : 0 });
    // a pitched cap over the lantern
    cone(f, u, y + h + 0.022, v, 0.019, 0.016, shade(pole, 1.2));
  });
}

/**
 * Planting on the plaza corners of a tower lot (front-left, front-right, front), clear of the tower itself.
 * `ground` = top of the paving.
 */
export function plazaCorners(f: Frame, hu: number, hv: number, stone: RGB, leaf: RGB = LEAF, ground = 0.01): void {
  if (hu < 0.9 || hv < 0.9) return;
  const eu = hu - 0.085;
  const ev = hv - 0.085;
  detail(f, () => {
    for (const [u, v] of [[-eu, ev], [eu, ev], [eu, -ev]]) planter(f, u, ground, v, stone, leaf, 0.042);
    for (const [u, v] of [[-eu * 0.62, ev], [eu, ev * 0.62], [eu * 0.62, ev], [eu, -ev * 0.62]]) bush(f, u, ground, v, 0.024, shade(leaf, 0.9));
  });
}

/* ------------------------------------------------------------------------------------------ */
/* Paris                                                                                       */
/* ------------------------------------------------------------------------------------------ */

const BRICK_STACK = rgb('#c4735a');
const SKYLIGHT = rgb('#b9d6e6');

/** A mansard with what really sits on a Paris roof: masonry chimney walls with rows of clay pots, and skylights. */
export function parisMansard(f: Frame, u0: number, v0: number, u1: number, v1: number, y: number, h: number, col: RGB, lit = 0, seed = 0): number {
  const top = mansard(f, u0, v0, u1, v1, y, h, col, lit, seed);
  const du = u1 - u0;
  const dv = v1 - v0;
  const mu = (u0 + u1) / 2;
  const mv = (v0 + v1) / 2;
  const big = du >= 0.6 && dv >= 0.5;
  const at = big ? [mu - du * 0.3, mu + du * 0.3] : [mu + (seed % 2 === 0 ? -du : du) * 0.24];
  detail(f, () => {
    for (const u of at) {
      const len = Math.max(0.07, dv * 0.36);
      f.box(f.b.s, u, top + 0.001, mv - dv * 0.06, 0.036, 0.046, len, BRICK_STACK, { top: WHITE_TRIM });
      for (const k of [-0.3, 0.3]) f.box(f.b.s, u, top + 0.047, mv - dv * 0.06 + k * len, 0.018, 0.024, 0.018, CLAY);
    }
    if (big) {
      for (const k of [-0.11, 0.11]) f.flat(f.b.s, mu + k * du - du * 0.06, mv + dv * 0.04, mu + k * du + du * 0.06, mv + dv * 0.19, top + 0.003, SKYLIGHT);
    }
  });
  return top;
}

/* ------------------------------------------------------------------------------------------ */
/* New York                                                                                    */
/* ------------------------------------------------------------------------------------------ */

const TAXI = rgb('#f6c21c');
const TANK_WOOD = rgb('#cc8f5c');
const TANK_CAP = rgb('#5b4638');
const DUCT = rgb('#cfd5db');

/** Yellow cab at the kerb, nose along the street. */
export function yellowCab(f: Frame, u: number, y: number, v: number): void {
  detail(f, () => {
    f.box(f.b.s, u, y + 0.006, v, 0.1, 0.024, 0.04, TAXI);
    f.box(f.b.s, u - 0.006, y + 0.03, v, 0.052, 0.02, 0.036, rgb('#3d4f61'), { top: TAXI });
  });
}

/**
 * Manhattan roofscape on a flat deck whose top is `y`: tar or gravel surface, a wooden water tower on stilts and
 * two air handlers. Stays under 0.085 high so the far silhouette is unchanged.
 */
export function nycRoof(f: Frame, u0: number, v0: number, u1: number, v1: number, y: number, seed: number, deck?: RGB): void {
  const du = u1 - u0;
  const dv = v1 - v0;
  detail(f, () => {
    if (deck) f.flat(f.b.s, u0 + 0.02, v0 + 0.02, u1 - 0.02, v1 - 0.02, y + 0.0028, deck);
    const flip = seed % 2 === 0 ? 1 : -1;
    const tu = (u0 + u1) / 2 + flip * du * 0.25;
    const tv = v0 + dv * 0.3;
    for (const k of [-0.032, 0.032]) f.box(f.b.s, tu + k, y + 0.003, tv, 0.01, 0.016, 0.084, IRON);
    f.cyl(f.b.s, tu, y + 0.019, tv, 0.058, 0.042, TANK_WOOD, 8);
    cone(f, tu, y + 0.061, tv, 0.07, 0.022, TANK_CAP);
    f.box(f.b.s, tu - flip * du * 0.45, y + 0.003, v0 + dv * 0.55, 0.075, 0.028, 0.055, DUCT);
    f.box(f.b.s, tu - flip * du * 0.2, y + 0.003, v0 + dv * 0.74, 0.05, 0.02, 0.05, DUCT);
  });
}

/** Iron fire escape zig-zagging up a street wall: one landing per floor of height `step` between `y0` and `y1`. */
export function fireEscape(f: Frame, face: Face, t: number, y0: number, y1: number, step: number, w = 0.13): void {
  detail(f, () => {
    const depth = 0.03;
    let flip = 1;
    for (let y = y0 + step; y < y1 - step * 0.45; y += step) {
      f.quad(f.b.s, on(face, t - w / 2, y, depth), on(face, t + w / 2, y, depth), on(face, t + w / 2, y, 0.004), on(face, t - w / 2, y, 0.004), IRON);
      panel(f, face, t - w / 2, t + w / 2, y - 0.008, y, IRON, depth);
      panel(f, face, t - w / 2, t + w / 2, y + 0.024, y + 0.031, IRON, depth);
      if (y + step < y1 - step * 0.45) {
        const a = t - flip * w * 0.32;
        const b = t + flip * w * 0.32;
        const lo = [on(face, a - 0.008, y, depth - 0.004), on(face, a + 0.008, y, depth - 0.004)];
        const hi = [on(face, b - 0.008, y + step, depth - 0.004), on(face, b + 0.008, y + step, depth - 0.004)];
        f.quad(f.b.s, lo[0], lo[1], hi[1], hi[0], IRON);
      }
      flip = -flip;
    }
  });
}

/** Sidewalk life around a tower: two cabs at the kerb and planting on the plaza corners. */
export function nycStreet(f: Frame, hu: number, hv: number, stone: RGB): void {
  if (hu < 0.9) return;
  yellowCab(f, -hu * 0.42, 0.01, hv - 0.042);
  yellowCab(f, hu * 0.3, 0.01, hv - 0.042);
  plazaCorners(f, hu, hv, stone);
}

/* ------------------------------------------------------------------------------------------ */
/* Tokyo                                                                                       */
/* ------------------------------------------------------------------------------------------ */

const SAKURA = rgb('#f6a9c4');
const LANTERN = rgb('#e2483a');
const VENDING = rgb('#d93b34');
const SIGNS: readonly RGB[] = [rgb('#ff4f9a'), rgb('#22b8d6'), rgb('#ffb32e'), rgb('#4fbf63'), rgb('#f2f0e8'), rgb('#e5453b')];

/**
 * Tokyo street front, all free-standing on the apron so it suits any facade: a cherry tree, a drinks vending
 * machine and either a stacked signboard (shops, homes, offices) or a string of red lanterns (bars, tea houses).
 */
export function tokyoStreet(lot: Lot, kind: 'sign' | 'lantern'): void {
  const m = lotMetrics(lot);
  if (m.boarded) return;
  const { f, hu, hv } = lot;
  const on = m.on;
  bush(f, -hu + 0.09, 0.01, hv - 0.07, 0.062, SAKURA, 0.045);
  block(f, -hu * 0.45, 0.01, hv - 0.042, 0.05, 0.068, 0.03, VENDING, rgb('#f2f0e8'));
  const front1: Face = { side: 0, plane: hv - 0.027, half: hu };
  panel(f, front1, -hu * 0.45 - 0.018, -hu * 0.45 + 0.018, 0.038, 0.07, on ? rgb('#eaf6ff') : rgb('#bcd2de'), 0.0028, on ? 2.7 : 0, on ? f.b.e : f.b.s);
  if (kind === 'sign') {
    const u = hu - 0.075;
    detail(f, () => {
      f.box(f.b.s, u, 0.01, hv - 0.045, 0.014, 0.07, 0.014, IRON);
      for (let i = 0; i < 3; i++) {
        const col = SIGNS[(m.seed + i * 2) % SIGNS.length];
        f.box(on ? f.b.e : f.b.s, u - 0.008, 0.08 + i * 0.07, hv - 0.045, 0.09, 0.062, 0.022, on ? col : shade(col, 0.92), { e: on ? 3.72 : 0 });
      }
    });
  } else {
    const rail: Face = { side: 0, plane: hv - 0.042, half: hu };
    for (const u of [-hu * 0.08, hu * 0.58]) panel(f, rail, u - 0.006, u + 0.006, 0.01, 0.108, IRON, 0.002);
    panel(f, rail, -hu * 0.08 - 0.006, hu * 0.58 + 0.006, 0.108, 0.116, IRON, 0.002);
    detail(f, () => {
      for (let i = 0; i < 3; i++) {
        const u = hu * (0.06 + i * 0.19);
        f.box(on ? f.b.e : f.b.s, u, 0.062, hv - 0.04, 0.036, 0.044, 0.022, LANTERN, { e: on ? 2.7 : 0 });
      }
    });
  }
}

/** Cherry blossom in the planters around a tower's plaza. */
export function sakuraPlaza(f: Frame, hu: number, hv: number): void {
  if (hu < 0.9 || hv < 0.9) return;
  const eu = hu - 0.11;
  const ev = hv - 0.11;
  for (const [u, v] of [[-eu, ev], [eu, ev], [eu, -ev], [-eu * 0.5, ev]]) bush(f, u, 0.01, v, 0.078, SAKURA, 0.05);
}

/* ------------------------------------------------------------------------------------------ */
/* Nordic                                                                                      */
/* ------------------------------------------------------------------------------------------ */

const SPRUCE = rgb('#2f6b4a');
const BIRCH_LEAF = rgb('#b7d465');
const BIRCH_BARK = rgb('#f1efe6');

export function spruce(f: Frame, u: number, y: number, v: number, r = 0.046, h = 0.15): void {
  block(f, u, y, v, 0.014, h * 0.2, 0.014, TRUNK);
  cone(f, u, y + h * 0.16, v, r, h * 0.6, SPRUCE);
  cone(f, u, y + h * 0.48, v, r * 0.72, h * 0.52, shade(SPRUCE, 1.14));
}

export function birch(f: Frame, u: number, y: number, v: number, r = 0.038): void {
  block(f, u, y, v, 0.012, r * 1.9, 0.012, BIRCH_BARK);
  bush(f, u, y + r * 1.6, v, r, BIRCH_LEAF);
}

/** Spruce and birch at the street corners of a low house lot. */
export function nordicYard(lot: Lot): void {
  const { f, hu, hv } = lot;
  spruce(f, -hu + 0.07, 0.01, hv - 0.06);
  birch(f, hu - 0.065, 0.01, hv - 0.06);
}

/** Birches and spruces around a tower's plaza. */
export function nordicPlaza(f: Frame, hu: number, hv: number): void {
  if (hu < 0.9 || hv < 0.9) return;
  const eu = hu - 0.11;
  const ev = hv - 0.11;
  spruce(f, -eu, 0.01, ev, 0.075, 0.26);
  spruce(f, eu, 0.01, -ev, 0.075, 0.26);
  birch(f, eu, 0.01, ev, 0.062);
  birch(f, -eu * 0.55, 0.01, ev, 0.055);
}

/* ------------------------------------------------------------------------------------------ */
/* Art Deco                                                                                    */
/* ------------------------------------------------------------------------------------------ */

/** Nested diamonds inlaid in a flat roof: the Deco motif as the isometric camera sees it. */
export function decoInlay(f: Frame, u0: number, v0: number, u1: number, v1: number, y: number, outer: RGB, inner: RGB): void {
  detail(f, () => {
    const cu = (u0 + u1) / 2;
    const cv = (v0 + v1) / 2;
    const hw = (u1 - u0) * 0.4;
    const hd = (v1 - v0) * 0.4;
    [1, 0.76, 0.5].forEach((k, i) => {
      const h = y + i * 0.002;
      f.quad(f.b.s, [cu, h, cv + hd * k], [cu + hw * k, h, cv], [cu, h, cv - hd * k], [cu - hw * k, h, cv], i === 1 ? inner : outer);
    });
  });
}

/** A half sunburst of gilt rays on a wall, rising from (t, y). */
export function sunburst(f: Frame, face: Face, t: number, y: number, r: number, col: RGB, out = 0.013): void {
  detail(f, () => {
    for (let i = -2; i <= 2; i++) {
      const a = i * 0.54;
      const len = i === 0 ? r : r * 0.86;
      const tip = (ang: number): V3 => on(face, t + Math.sin(ang) * len, y + Math.cos(ang) * len, out);
      f.tri(f.b.s, on(face, t, y, out), tip(a + 0.15), tip(a - 0.15), col);
    }
  });
}

/** Stone urns with clipped topiary at the two street-side corners of a lot. */
export function decoUrns(f: Frame, hu: number, hv: number, urn: RGB): void {
  for (const u of [-hu + 0.055, hu - 0.055]) {
    block(f, u, 0.01, hv - 0.05, 0.04, 0.035, 0.04, urn);
    cone(f, u, 0.045, hv - 0.05, 0.026, 0.07, LEAF_DARK);
  }
}

/** Topiary urns around a tower plaza. */
export function decoPlaza(f: Frame, hu: number, hv: number): void {
  if (hu < 0.9 || hv < 0.9) return;
  const eu = hu - 0.1;
  const ev = hv - 0.1;
  for (const [u, v] of [[-eu, ev], [eu, ev], [eu, -ev], [-eu * 0.45, ev]] as const) {
    block(f, u, 0.01, v, 0.09, 0.05, 0.09, rgb('#e8dcc0'), rgb('#d9b148'));
    cone(f, u, 0.06, v, 0.055, 0.15, LEAF_DARK);
  }
}

/* ------------------------------------------------------------------------------------------ */
/* Mediterranean, glass, solarpunk                                                             */
/* ------------------------------------------------------------------------------------------ */

const BOUGAINVILLEA = rgb('#e2468a');
const CYPRESS_GREEN = rgb('#2f5f3d');

/** Cypress at one front corner, bougainvillea in a clay or cobalt pot at the other. */
export function medGarden(lot: Lot, pot: RGB = CLAY): void {
  const { f, hu, hv } = lot;
  cypressTree(f, -hu + 0.055, hv - 0.055, 0.034, 0.2);
  block(f, hu - 0.065, 0.01, hv - 0.055, 0.05, 0.035, 0.045, pot);
  detail(f, () => bush(f, hu - 0.065, 0.04, hv - 0.055, 0.042, BOUGAINVILLEA));
}

function cypressTree(f: Frame, u: number, v: number, r: number, h: number): void {
  cone(f, u, 0.02, v, r, h, CYPRESS_GREEN);
}

/** Cypress avenue corners and flowering tubs on a tower plaza. */
export function medPlaza(f: Frame, hu: number, hv: number): void {
  if (hu < 0.9 || hv < 0.9) return;
  const eu = hu - 0.1;
  const ev = hv - 0.1;
  cypressTree(f, -eu, ev, 0.062, 0.34);
  cypressTree(f, eu, -ev, 0.062, 0.34);
  cypressTree(f, eu, ev, 0.05, 0.27);
  for (const u of [-eu * 0.55, eu * 0.55]) {
    block(f, u, 0.01, ev, 0.1, 0.035, 0.07, CLAY);
    detail(f, () => bush(f, u, 0.035, ev, 0.055, BOUGAINVILLEA));
  }
}

/** A still reflecting pool with clipped trees, the glass district's ground signature. */
export function glassPlaza(f: Frame, hu: number, hv: number): void {
  if (hu < 0.9 || hv < 0.9) return;
  const eu = hu - 0.1;
  const ev = hv - 0.1;
  block(f, -eu * 0.42, 0.01, ev, 0.46, 0.012, 0.11, rgb('#eef1f4'), rgb('#49b4cc'));
  for (const [u, v] of [[eu, ev], [eu * 0.55, ev], [eu, -ev], [-eu, -ev]] as const) {
    block(f, u, 0.01, v, 0.1, 0.03, 0.1, rgb('#eef1f4'));
    detail(f, () => bush(f, u, 0.055, v, 0.075, rgb('#5da64a')));
  }
}

/** Hedge planters flanking the front of a low glass building. */
export function glassPlanters(f: Frame, hu: number, hv: number): void {
  for (const u of [-hu + 0.07, hu - 0.07]) {
    block(f, u, 0.01, hv - 0.04, 0.085, 0.032, 0.036, rgb('#eef1f4'), rgb('#4f9440'));
    detail(f, () => bush(f, u, 0.038, hv - 0.04, 0.028, rgb('#69ad4e')));
  }
}

const SOLAR_BLOOMS: readonly RGB[] = [rgb('#ffd24a'), rgb('#f26a8d'), rgb('#b48cf2'), rgb('#ff9148')];

function flowerBed(f: Frame, u: number, v: number, w: number, d: number, i: number): void {
  block(f, u, 0.01, v, w, 0.027, d, rgb('#9a6a43'), LEAF);
  detail(f, () => {
    bush(f, u - w * 0.24, 0.033, v, d * 0.34, SOLAR_BLOOMS[i % SOLAR_BLOOMS.length]);
    bush(f, u + w * 0.24, 0.033, v, d * 0.34, SOLAR_BLOOMS[(i + 1) % SOLAR_BLOOMS.length]);
  });
}

/** Wildflower beds along the street edge of a lot. */
export function solarGarden(lot: Lot): void {
  const { f, hu, hv } = lot;
  if (hu >= 0.9 && hv >= 0.9) {
    const eu = hu - 0.14;
    const ev = hv - 0.09;
    flowerBed(f, -eu, ev, 0.18, 0.08, 0);
    flowerBed(f, -eu * 0.35, ev, 0.18, 0.08, 1);
    flowerBed(f, eu, ev, 0.18, 0.08, 2);
    flowerBed(f, eu, -ev, 0.18, 0.08, 3);
    solarTree(f, eu * 0.38, ev - 0.02);
    solarTree(f, eu, ev - 0.19);
  } else {
    flowerBed(f, -hu + 0.1, hv - 0.04, 0.12, 0.045, 0);
    flowerBed(f, hu - 0.1, hv - 0.04, 0.12, 0.045, 2);
  }
}

/** Bougainvillea climbing a wall from the ground to a wide crown at `y1`. */
export function climber(f: Frame, face: Face, t: number, y1: number): void {
  const pink = rgb('#ff5fa2');
  const light = rgb('#ff93c4');
  const h = y1 - 0.012;
  panel(f, face, t - 0.018, t + 0.018, 0.012, 0.012 + h * 0.74, LEAF, 0.013);
  panel(f, face, t - 0.075, t + 0.06, y1 - h * 0.24, y1, pink, 0.0155);
  panel(f, face, t - 0.045, t + 0.035, y1 - h * 0.44, y1 - h * 0.25, light, 0.0155);
  panel(f, face, t - 0.005, t + 0.048, y1 - h * 0.66, y1 - h * 0.48, pink, 0.0155);
  panel(f, face, t - 0.04, t + 0.012, y1 - h * 0.9, y1 - h * 0.72, light, 0.0155);
}

/** A small vertical-axis wind turbine standing on the ground. */
export function windTurbine(f: Frame, u: number, v: number, h = 0.27): void {
  const white = rgb('#f4f6f2');
  block(f, u, 0.01, v, 0.011, h, 0.011, rgb('#c8ced0'));
  block(f, u, 0.01 + h * 0.74, v, 0.05, 0.008, 0.008, white);
  block(f, u - 0.024, 0.01 + h * 0.56, v, 0.008, h * 0.42, 0.016, white);
  block(f, u + 0.024, 0.01 + h * 0.56, v, 0.008, h * 0.42, 0.016, white);
}

/** A photovoltaic "tree": a slim trunk carrying a round panel canopy. */
export function solarTree(f: Frame, u: number, v: number): void {
  block(f, u, 0.01, v, 0.018, 0.15, 0.018, rgb('#c88b4e'));
  cone(f, u, 0.16, v, 0.09, 0.022, rgb('#2f5c8c'));
  cone(f, u, 0.183, v, 0.026, 0.02, rgb('#ffd466'));
}

/* ------------------------------------------------------------------------------------------ */
/* Kerbside pieces for low houses                                                              */
/* ------------------------------------------------------------------------------------------ */

/** A lamp at one kerb corner and a clipped tree in a tub at the other. */
export function parisKerb(lot: Lot): void {
  const { f, hu, hv } = lot;
  const m = lotMetrics(lot);
  if (m.boarded) return;
  lamp(f, -hu + 0.045, 0.01, hv - 0.04, m.on, 0.13);
  planter(f, hu - 0.06, 0.01, hv - 0.045, rgb('#d8ccb4'), LEAF_DARK, 0.032);
}

/** A yellow cab at the kerb and a red fire hydrant. */
export function nycKerb(lot: Lot): void {
  const { f, hu, hv } = lot;
  if (lotMetrics(lot).boarded) return;
  yellowCab(f, -hu + 0.1, 0.012, hv - 0.028);
  block(f, hu - 0.055, 0.01, hv - 0.035, 0.022, 0.045, 0.022, rgb('#d9433a'), rgb('#f26a5a'));
}
