/**
 * Shared watertight 3D primitives and palette helpers for all world-style buildings & skyscrapers.
 *
 * All helpers guarantee:
 *  - Outward-facing normals (`regularRing` / `rectRing` ordered by decreasing theta).
 *  - Flush watertight curtain-wall bands (`emitCurtainRingStack`) with zero see-through slits and zero coplanar overlap.
 *  - Strict dark-lot invariant (`on = lit > 0 && !boarded` gates all emissives).
 */
import type { GeoBatch, RGB, V3 } from '../../geoKit.ts';
import { mix, rgb, shade } from '../../geoKit.ts';
import { FLOOR_H, Frame, Lot, MARGIN, cityWall, hash01, hasLod, weatherCol } from '../kit.ts';

export type Pt2 = [number, number];

/**
 * Set while a world-style design is being drawn (`signature.ts`). Curtain stacks then add the near-only facade detail
 * below (sills, lintels, plinth, cornice, back door); other callers of these helpers are unchanged.
 */
export interface StyleCtx {
  theme: string;
  hu: number;
  hv: number;
  seed: number;
  /** Trim waiting until the whole design is drawn, so it can be fitted around it (and to its triangle allowance). */
  queue: LaterFace[];
}
let styleCtx: StyleCtx | null = null;

/**
 * One piece of near-only trim: a quad or triangle in lot coordinates, wound to face out. Lower `pri` is drawn first;
 * a whole priority class is dropped when the design has no triangles left for it.
 */
export interface LaterFace {
  pts: V3[];
  col: RGB;
  pri: number;
}

export const PRI_HELPER = 0;
export const PRI_LINTEL = 1;
export const PRI_SHAFT = 2;
export const PRI_SILL = 3;
export const PRI_FITTING = 4;
export const PRI_BAR = 5;

/** Queue a piece of trim (world-style designs); any other caller gets it drawn straight away. */
export function later(f: Frame, pri: number, pts: V3[], col: RGB): void {
  if (f.b.s.sink && f.b.s.sink === f.b.s.lodFar) return; // never on a far-only path
  if (styleCtx) styleCtx.queue.push({ pts, col, pri });
  else if (pts.length === 3) f.tri(f.b.s, pts[0], pts[1], pts[2], col);
  else f.quad(f.b.s, pts[0], pts[1], pts[2], pts[3], col);
}

/**
 * How far a prop on a wall facing `side` (0 = street, 1 = +u, 2 = back, 3 = -u) at `plane` may stand out and stay inside
 * the lot; 0 outside a world-style design, so shared helpers add nothing for other callers.
 */
export function styleRoom(side: number, plane: number): number {
  if (!styleCtx) return 0;
  return Math.max(0, (side === 0 || side === 2 ? styleCtx.hv : styleCtx.hu) - 0.022 - plane);
}

export function withStyle(ctx: StyleCtx, fn: () => void): void {
  const prev = styleCtx;
  styleCtx = ctx;
  try {
    fn();
  } finally {
    styleCtx = prev;
  }
}

export const WARM_LIT = rgb('#ffe19c');
export const COOL_LIT = rgb('#d9f2ff');
export const AMBER_LIT = rgb('#ffbe66');
export const RED_BEACON = rgb('#ff3b30');
export const IRON_DARK = rgb('#242a32');

export interface LotMetrics {
  u0: number;
  u1: number;
  v0: number;
  v1: number;
  w: number;
  d: number;
  rSafe: number;
  area: number;
  heightScale: number;
  boarded: boolean;
  on: boolean;
  lit: number;
  wc: (c: RGB) => RGB;
  seed: number;
}

/** Compute safe building scale metrics for any 1×1..4×4 lot. */
export function lotMetrics(lot: Lot): LotMetrics {
  const { hu, hv, abandoned, damaged } = lot;
  const boarded = abandoned || damaged;
  const lit = boarded ? 0 : lot.lit;
  const on = lit > 0;
  const u0 = -hu + MARGIN;
  const u1 = hu - MARGIN;
  const v0 = -hv + MARGIN;
  const v1 = hv - MARGIN;
  const w = Math.max(0.24, u1 - u0);
  const d = Math.max(0.24, v1 - v0);
  const rSafe = Math.max(0.14, Math.min(w, d) * 0.48);
  const area = lot.w * lot.h;
  const footFactor = area >= 9 ? 1.85 : area >= 4 ? 1.45 : area >= 2 ? 1.18 : 1.0;
  const lvlFactor = 0.85 + Math.min(3, Math.max(0, lot.level - 1)) * 0.14;
  const heightScale = footFactor * lvlFactor;
  const wc = (c: RGB): RGB => weatherCol(lot, c);
  const seed = lot.tx * 97 + lot.ty * 53 + 461;
  return { u0, u1, v0, v1, w, d, rSafe, area, heightScale, boarded, on, lit, wc, seed };
}

export function clampFloorCount(lot: Lot, baseMin: number, baseMax: number): number {
  const extra = Math.max(0, lot.level - 1);
  return Math.min(baseMax, Math.max(baseMin, baseMin + extra));
}

/** Rectangle ring ordered by decreasing theta -> outward normals and +Y top cap. */
export function rectRing(x0: number, z0: number, x1: number, z1: number): Pt2[] {
  return [
    [x1, z1],
    [x1, z0],
    [x0, z0],
    [x0, z1],
  ];
}

/** Regular N-gon ring ordered by decreasing theta -> outward normals and +Y top cap. */
export function regularRing(n: number, ru: number, rv: number, rotRad = 0, cu = 0, cv = 0): Pt2[] {
  const pts: Pt2[] = [];
  for (let i = 0; i < n; i++) {
    const a = rotRad - (i / n) * Math.PI * 2;
    pts.push([cu + Math.cos(a) * ru, cv + Math.sin(a) * rv]);
  }
  return pts;
}

/**
 * Emit a lofted frustum between two matching 2D rings (decreasing-theta order -> outward normals).
 * Top caps default to `capE = 0` and route opaque roof lids onto `f.b.s` when the sides are glazed
 * (`bat === f.b.g`) so opaque roofs never glow solid white at night.
 */
export function emitLoft(
  f: Frame,
  bat: GeoBatch,
  bot: readonly Pt2[],
  top: readonly Pt2[],
  y0: number,
  y1: number,
  sideCol: RGB,
  topCol?: RGB,
  e = 0,
  capTop = true,
  capE = 0
): void {
  const n = bot.length;
  // tall-enough bands are wall massing even though each facet is narrow (round towers, stepped bands)
  if (bat === f.b.s && !e && y1 - y0 >= 0.03) sideCol = cityWall(f, sideCol);
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    const b0 = bot[i];
    const b1 = bot[j];
    const t0 = top[i];
    const t1 = top[j];
    const c = shade(sideCol, i % 2 === 0 ? 1.0 : 0.94);
    f.quad(bat, [b0[0], y0, b0[1]], [b1[0], y0, b1[1]], [t1[0], y1, t1[1]], [t0[0], y1, t0[1]], c, e);
  }
  if (capTop && n >= 3) {
    let cu = 0;
    let cv = 0;
    for (let i = 0; i < n; i++) {
      cu += top[i][0];
      cv += top[i][1];
    }
    cu /= n;
    cv /= n;
    const cap = topCol ?? shade(sideCol, 1.06);
    const capBat = bat === f.b.g && capE === 0 ? f.b.s : bat;
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      f.tri(capBat, [cu, y1, cv], [top[i][0], y1, top[i][1]], [top[j][0], y1, top[j][1]], cap, capE);
    }
  }
}

/** Emit a 3D strut (4-sided square-section beam) between two local points `a` and `b`. */
export function emitStrut(f: Frame, bat: GeoBatch, a: V3, b: V3, halfThick: number, col: RGB, e = 0): void {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const dz = b[2] - a[2];
  const len = Math.hypot(dx, dy, dz);
  if (len < 1e-4) return;
  const tx = dx / len;
  const ty = dy / len;
  const tz = dz / len;
  const refX = Math.abs(ty) < 0.9 ? 0 : 1;
  const refY = Math.abs(ty) < 0.9 ? 1 : 0;
  const refZ = 0;
  let ux = ty * refZ - tz * refY;
  let uy = tz * refX - tx * refZ;
  let uz = tx * refY - ty * refX;
  const uLen = Math.hypot(ux, uy, uz) || 1;
  ux = (ux / uLen) * halfThick;
  uy = (uy / uLen) * halfThick;
  uz = (uz / uLen) * halfThick;
  let vx = ty * uz - tz * uy;
  let vy = tz * ux - tx * uz;
  let vz = tx * uy - ty * ux;
  const vLen = Math.hypot(vx, vy, vz) || 1;
  vx = (vx / vLen) * halfThick;
  vy = (vy / vLen) * halfThick;
  vz = (vz / vLen) * halfThick;

  const ring = (p: V3): V3[] => [
    [p[0] + ux + vx, p[1] + uy + vy, p[2] + uz + vz],
    [p[0] - ux + vx, p[1] - uy + vy, p[2] - uz + vz],
    [p[0] - ux - vx, p[1] - uy - vy, p[2] - uz - vz],
    [p[0] + ux - vx, p[1] + uy - vy, p[2] + uz - vz],
  ];
  const ra = ring(a);
  const rb = ring(b);
  for (let i = 0; i < 4; i++) {
    const j = (i + 1) % 4;
    f.quad(bat, ra[i], ra[j], rb[j], rb[i], shade(col, i % 2 === 0 ? 1.0 : 0.9), e);
  }
}

const TRIM_STONE = rgb('#f1ead9');
const DAY_PANE_DARK = rgb('#1b2a3a');
const DAY_PANE_SKY = rgb('#92bedd');

/**
 * Return a realistic daytime glass color for shopfronts, crowns, and sky-bridges that stays
 * sleek and reflective in daylight (`uNight = 0`) while letting `materials3d.ts` drive warm/cool
 * night glow via the vertex emissive channel (`e > 0`). Never bakes solid yellow into daytime diffuse.
 */
export function dayGlassTint(baseGlass: RGB, litTint: RGB, on: boolean, amt = 0.15): RGB {
  return on ? mix(baseGlass, litTint, amt) : baseGlass;
}

/** Linear-RGB luminance helper calibrated for `geoKit.rgb()` linear colors. */
function linLum(c: RGB): number {
  return c[0] * 0.2126 + c[1] * 0.7152 + c[2] * 0.0722;
}

/** Ensure crisp architectural separation between spandrels/mullions and glass in linear RGB. */
function contrastSpandrel(spandrelCol: RGB, glassCol: RGB): RGB {
  const mulLum = linLum(spandrelCol);
  const glLum = linLum(glassCol);
  if (Math.abs(mulLum - glLum) < 0.045) {
    return mulLum < 0.16 ? shade(spandrelCol, 1.42) : shade(spandrelCol, 0.68);
  }
  return spandrelCol;
}

/**
 * Watertight flush-skinned windowed facade band between two matching 2D rings `bot` (at `y0`)
 * and `top` (at `y1`).
 * - Near LOD (`lodNear`): subdivides every facade edge into individual rectangular window panes
 *   separated by solid vertical mullions & corner piers sharing exact vertices (zero gaps, zero z-fighting).
 * - Far LOD (`lodFar`): emits a clean 1-quad-per-edge ribbon band so zoom 0.58 never aliases into stipple.
 * - Routes BOTH lit and unlit panes to `f.b.g` (uniform Fresnel glass + `patchEmissive`) using real
 *   `materials3d.ts` window schedule bands (`0.152..0.194` office, `0.42..0.68` residential — never `>= 0.90` neon).
 */
export function emitWindowedBand(
  f: Frame,
  bot: readonly Pt2[],
  top: readonly Pt2[],
  y0: number,
  y1: number,
  mullionCol: RGB,
  glassCol: RGB,
  litCol: RGB,
  on: boolean,
  bandIdx: number,
  totalBands: number,
  seed: number,
  forceOneLit = false,
  office = true,
  masonry = false,
  /** Half-mullion share of a bay (each side). Default 0.30 masonry / 0.16 glass; lower = wider windows, more night glow. */
  mullFrac?: number
): boolean {
  const n = bot.length;
  const grad = 0.94 + 0.10 * (totalBands > 1 ? bandIdx / (totalBands - 1) : 0.5);

  // Ensure crisp architectural contrast between mullions/spandrels and glass panes even on dark/monochrome towers
  const effectiveMul = contrastSpandrel(mullionCol, glassCol);

  // Coherent per-floor occupancy so skyscrapers display realistic lit/unlit window clusters at night
  let floorLitProb = 0;
  let fullFloor = false;
  if (on) {
    const fk = hash01(seed * 3 + bandIdx * 7, 55, 733);
    fullFloor = hash01(seed * 5 + bandIdx * 13, 31, 707) < 0.28;
    floorLitProb = fullFloor ? 0.90 : fk < (office ? 0.72 : 0.68) ? 0.78 : 0.30;
  }

  const useLod = hasLod(f) && !f.b.s.sink;
  const mulNear = useLod ? f.b.s.lodNear! : f.b.s;
  const glassNear = useLod ? f.b.g.lodNear! : f.b.g;
  const glassFar = useLod ? f.b.g.lodFar! : null;

  const maxBays = n >= 12 ? 2 : n >= 8 ? 4 : 7;
  const targetBayW = n >= 10 ? 0.15 : 0.132;
  const lerpPt = (a: Pt2, b: Pt2, s: number): Pt2 => [a[0] + (b[0] - a[0]) * s, a[1] + (b[1] - a[1]) * s];

  // Window schedule emissive helper: strictly inside [0.158..0.214] (office) or [0.48..0.86] (residential).
  // Full/late-shift floors cross decoded baseE > 0.78 so materials3d.ts retains 65% of their lights through midnight.
  const windowEmis = (h: number, keepLate = false): number => {
    if (office) return keepLate ? 0.200 + h * 0.014 : 0.158 + h * 0.036;
    return keepLate ? 0.80 + h * 0.06 : 0.48 + h * 0.26;
  };

  // Neutralize strong blue cast on warm residential/heritage lit panes in linear space so materials3d.ts renders
  // genuine golden 2700-3000K warmth at night without turning yellow in daylight.
  const warmGlassBase: RGB = [
    Math.max(glassCol[0], glassCol[2] * 0.92),
    Math.min(glassCol[1], Math.max(glassCol[0], glassCol[2] * 0.88)),
    glassCol[2] * 0.72,
  ];

  let emittedAnyLit = false;

  // Stone sills, lintels and glazing bars on masonry windows. Very large shafts skip the finer parts altogether.
  const farScope = !!f.b.s.sink && f.b.s.sink === f.b.s.lodFar;
  let dress = 0;
  if (styleCtx && masonry && !farScope) {
    let perFloor = 0;
    for (let i = 0; i < n; i++) {
      const len = Math.hypot(bot[(i + 1) % n][0] - bot[i][0], bot[(i + 1) % n][1] - bot[i][1]);
      if (len >= 0.055) perFloor += Math.max(1, Math.min(maxBays, Math.round(len / targetBayW)));
    }
    const windows = perFloor * totalBands;
    dress = windows <= 130 ? 3 : windows <= 300 ? 2 : 1;
  }
  const stone = mix(effectiveMul, TRIM_STONE, 0.62);

  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    const b0 = bot[i];
    const b1 = bot[j];
    const t0 = top[i];
    const t1 = top[j];
    const sideShade = i % 2 === 0 ? 1.0 : 0.93;
    const edgeLen = Math.hypot(b1[0] - b0[0], b1[1] - b0[1]);
    const mulC = shade(effectiveMul, sideShade);

    // Narrow bevel/chamfer corner facets render as solid architectural corner piers (both near & far)
    if (edgeLen < 0.055) {
      f.quad(f.b.s, [b0[0], y0, b0[1]], [b1[0], y0, b1[1]], [t1[0], y1, t1[1]], [t0[0], y1, t0[1]], mulC, 0);
      continue;
    }

    const bays = Math.max(1, Math.min(maxBays, Math.round(edgeLen / targetBayW)));
    const endPier = masonry
      ? Math.min(0.2, Math.max(0.12, 0.045 / edgeLen))
      : Math.min(0.16, Math.max(0.055, 0.022 / edgeLen));
    const span = 1 - 2 * endPier;
    const bayStep = span / bays;
    const halfMul = bays > 1 ? bayStep * (mullFrac ?? (masonry ? 0.30 : 0.16)) : 0;

    const emitSeg = (bat: GeoBatch, sA: number, sB: number, col: RGB, eVal: number): void => {
      if (sB - sA < 1e-4) return;
      const pb0 = lerpPt(b0, b1, sA);
      const pb1 = lerpPt(b0, b1, sB);
      const pt0 = lerpPt(t0, t1, sA);
      const pt1 = lerpPt(t0, t1, sB);
      f.quad(bat, [pb0[0], y0, pb0[1]], [pb1[0], y0, pb1[1]], [pt1[0], y1, pt1[1]], [pt0[0], y1, pt0[1]], col, eVal);
    };

    // Near LOD: left corner pier [0 .. endPier]
    emitSeg(mulNear, 0, endPier, mulC, 0);

    let edgeLitCount = 0;
    for (let k = 0; k < bays; k++) {
      const cell0 = endPier + k * bayStep;
      const cell1 = endPier + (k + 1) * bayStep;
      const win0 = k === 0 ? cell0 : cell0 + halfMul;
      const win1 = k === bays - 1 ? cell1 : cell1 - halfMul;

      if (k > 0) {
        emitSeg(mulNear, cell0 - halfMul, win0, mulC, 0);
      }

      if (dress > 0 && y1 - y0 > 0.03) {
        const nx = -(b1[1] - b0[1]) / edgeLen;
        const nz = (b1[0] - b0[0]) / edgeLen;
        const lintel = stone;
        const lip = Math.min(0.06, 0.006 / edgeLen);
        /** A point of the pane's wall at share `sA` of the edge and height `y`, `out` proud of it. */
        const at = (sA: number, y: number, out: number): V3 => {
          const h = (y - y0) / (y1 - y0);
          const lo = lerpPt(b0, b1, sA);
          const hi = lerpPt(t0, t1, sA);
          return [lo[0] + (hi[0] - lo[0]) * h + nx * out, y, lo[1] + (hi[1] - lo[1]) * h + nz * out];
        };
        const face = (pri: number, sA: number, sB: number, ya: number, yb: number, out: number, col: RGB): void =>
          later(f, pri, [at(sA, ya, out), at(sB, ya, out), at(sB, yb, out), at(sA, yb, out)], col);
        face(PRI_LINTEL, win0 - lip, win1 + lip, y1 - 0.0065, y1 + 0.0085, 0.0046, lintel);
        if (dress >= 2) {
          // the sill: its lit top edge is what reads from the iso camera
          later(f, PRI_SILL, [at(win0 - lip, y0 + 0.0045, 0.013), at(win1 + lip, y0 + 0.0045, 0.013), at(win1 + lip, y0 + 0.0045, 0), at(win0 - lip, y0 + 0.0045, 0)], shade(stone, 1.1));
          if (dress >= 3) face(PRI_SILL, win0 - lip, win1 + lip, y0 - 0.006, y0 + 0.0045, 0.013, shade(stone, 0.84));
        }
        if (dress >= 3 && (win1 - win0) * edgeLen > 0.036) {
          const mid = (win0 + win1) / 2;
          const half = 0.0026 / edgeLen;
          face(PRI_BAR, mid - half, mid + half, y0 + 0.0045, y1 - 0.0065, 0.0021, shade(stone, 0.92));
        }
      }

      const hLit = hash01(seed + i * 71 + k * 23, bandIdx * 41 + 3, 464);
      const mustLit = on && forceOneLit && !emittedAnyLit;
      const isLitPane = on && (hLit < floorLitProb || mustLit);

      if (isLitPane) {
        emittedAnyLit = true;
        edgeLitCount++;
        const hTint = hash01(seed + i * 19 + k * 43, bandIdx * 17 + 9, 468);
        // Office towers mix ~55% cool LED + 45% warm neutral; residential favors golden warm sodium
        const isWarmPane = office ? hTint >= 0.55 : hTint < 0.88;
        const tint = office
          ? hTint < 0.55
            ? COOL_LIT
            : hTint < 0.85
              ? litCol
              : WARM_LIT
          : hTint < 0.65
            ? WARM_LIT
            : hTint < 0.88
              ? AMBER_LIT
              : COOL_LIT;
        const baseForPane = isWarmPane ? warmGlassBase : glassCol;
        // Subtle 14-15% daytime tint keeps glass sleek & reflective in daylight while steering night hue
        const paneCol = shade(mix(baseForPane, tint, isWarmPane && !office ? 0.15 : 0.14), sideShade * grad);
        emitSeg(glassNear, win0, win1, paneCol, windowEmis(hTint, fullFloor || mustLit));
      } else {
        const hDay = hash01(seed + i * 37 + k * 19, bandIdx * 53 + 11, 467);
        let paneCol: RGB;
        if (hDay < 0.34) {
          paneCol = mix(glassCol, DAY_PANE_DARK, 0.16);
        } else if (hDay > 0.76) {
          paneCol = mix(glassCol, DAY_PANE_SKY, 0.16);
        } else {
          paneCol = shade(glassCol, 0.93 + hDay * 0.12);
        }
        emitSeg(glassNear, win0, win1, shade(paneCol, sideShade * grad), 0);
      }
    }

    // Near LOD: right corner pier [1 - endPier .. 1]
    emitSeg(mulNear, 1 - endPier, 1, mulC, 0);

    // Far LOD: single clean merged glass ribbon per edge (zero sub-pixel mullions -> zero zoom-0.58 moiré!)
    if (glassFar) {
      const hFar = hash01(seed + i * 31, bandIdx * 19 + 5, 469);
      const farLit = on && (edgeLitCount > 0 && (floorLitProb > 0.45 || hFar < floorLitProb));
      const farTint = office ? (hFar < 0.55 ? COOL_LIT : litCol) : WARM_LIT;
      // Blend glass slightly toward mullionCol to match visual average of piers + panes at wide zoom
      const baseFar = mix(office ? glassCol : warmGlassBase, effectiveMul, masonry ? 0.56 : 0.18);
      const farCol = shade(farLit ? mix(baseFar, farTint, 0.13) : baseFar, sideShade * grad);
      const farE = farLit ? windowEmis(hFar * 0.85, fullFloor) : 0;
      f.quad(glassFar, [b0[0], y0, b0[1]], [b1[0], y0, b1[1]], [t1[0], y1, t1[1]], [t0[0], y1, t0[1]], farCol, farE);
    }
  }

  return emittedAnyLit;
}

/** Floor count, floor height and spandrel height of an `emitCurtainRingStack` (dressing.ts aligns to these). */
export function curtainBands(totalH: number, bands: number, masonry: boolean): { nBands: number; bandH: number; spH: number } {
  const minBandH = 0.095;
  const maxBandsByH = Math.max(2, Math.round(totalH / minBandH));
  const nBands = Math.max(2, Math.min(bands, maxBandsByH));
  const bandH = totalH / nBands;
  const spH = masonry
    ? Math.max(0.032, Math.min(0.052, bandH * 0.48))
    : Math.max(0.020, Math.min(0.034, bandH * 0.33));
  return { nBands, bandH, spH };
}

/**
 * Watertight flush-skinned curtain-wall prism: solid spandrel bands and individually mullioned
 * glass/emissive window panes share exact vertex rings with zero vertical slits, zero radial gaps,
 * and zero coplanar overlap. Floor height is normalized so windows read crisply at isometric zoom,
 * and far LOD merges per-pane detail into smooth bands.
 */
export function emitCurtainRingStack(
  f: Frame,
  ringFn: (t: number) => Pt2[],
  yStart: number,
  totalH: number,
  bands: number,
  spandrelCol: RGB,
  glassCol: RGB,
  litCol: RGB,
  on: boolean,
  seed: number,
  topCol?: RGB,
  office = true,
  masonry = false,
  /** Half-mullion share of a bay (see `emitWindowedBand`). */
  mullFrac?: number
): number {
  const { nBands, bandH, spH } = curtainBands(totalH, bands, masonry);
  const effectiveSpandrel = cityWall(f, contrastSpandrel(spandrelCol, glassCol));

  let anyLit = false;

  for (let b = 0; b < nBands; b++) {
    const t0 = b / nBands;
    const tMid = (b + spH / bandH) / nBands;
    const t1 = (b + 1) / nBands;
    const y0 = yStart + b * bandH;
    const ySpTop = y0 + spH;
    const yNext = yStart + (b + 1) * bandH;

    const r0 = ringFn(t0);
    const rMid = ringFn(tMid);
    const r1 = ringFn(t1);
    const isLast = b === nBands - 1;

    emitLoft(f, f.b.s, r0, rMid, y0, ySpTop, effectiveSpandrel, topCol, 0, false);

    const bandLit = emitWindowedBand(
      f,
      rMid,
      r1,
      ySpTop,
      yNext,
      effectiveSpandrel,
      glassCol,
      litCol,
      on,
      b,
      nBands,
      seed,
      isLast && !anyLit,
      office,
      masonry,
      mullFrac
    );
    if (bandLit) anyLit = true;

    if (isLast) {
      const roofTop = yNext + spH * 0.8;
      emitLoft(f, f.b.s, r1, r1, yNext, roofTop, effectiveSpandrel, topCol ?? effectiveSpandrel, 0, true);
      if (styleCtx) dressShaft(f, ringFn(0), r1, yStart, bandH, roofTop, effectiveSpandrel, masonry, styleCtx);
      return roofTop;
    }
  }
  return yStart + totalH;
}

const PIPE = rgb('#8c97a3');
const BACK_DOOR = rgb('#7a4f3a');
const AC_CASE = rgb('#dfe3e6');
const AC_GRILL = rgb('#6c7680');
/** Themes whose side and back walls carry air-conditioner units. */
const AC_THEMES = new Set(['nyc_brownstone', 'tokyo_modern', 'hong_kong_kowloon', 'neo_seoul_cyberpunk', 'chicago_prairie']);
/** Themes that hang painted shutters on the windows of their quiet walls. */
const SHUTTER_THEMES: Readonly<Record<string, readonly string[]>> = {
  parisian_haussmann: ['#8fa7b8', '#a9b8a0'],
  classical_mediterranean: ['#3f7f8c', '#4f7a52', '#b9573f'],
  latin_colonial: ['#2f8f86', '#d9783f', '#3f66a8'],
  venetian_waterfront: ['#3f6f56', '#8a3f34'],
  ottoman_bosphorus: ['#5b7f9a', '#8a5a3c'],
  nordic_timber: ['#f1ede0', '#3f5f7f'],
};

/**
 * What a plain rectangular shaft standing on the ground gets on top of its windows: a plinth, a string course over the
 * ground floor, a cornice under the roof, pale corner pilasters, downpipes, a back door and the district's wall
 * fittings. All near-only.
 */
function dressShaft(
  f: Frame,
  base: readonly Pt2[],
  crown: readonly Pt2[],
  y0: number,
  bandH: number,
  roofTop: number,
  wall: RGB,
  masonry: boolean,
  ctx: StyleCtx
): void {
  if (base.length !== 4 || crown.length !== 4 || y0 > 0.07 || roofTop - y0 < 0.09) return;
  // axis-aligned, straight-sided rectangles only
  const straight = base.every((p, i) => Math.abs(p[0] - crown[i][0]) < 1e-6 && Math.abs(p[1] - crown[i][1]) < 1e-6);
  const xs = base.map((p) => p[0]);
  const zs = base.map((p) => p[1]);
  const x0 = Math.min(...xs);
  const x1 = Math.max(...xs);
  const z0 = Math.min(...zs);
  const z1 = Math.max(...zs);
  if (!straight || x1 - x0 < 0.16 || z1 - z0 < 0.16) return;
  if (base.some((p) => (Math.abs(p[0] - x0) > 1e-6 && Math.abs(p[0] - x1) > 1e-6) || (Math.abs(p[1] - z0) > 1e-6 && Math.abs(p[1] - z1) > 1e-6))) return;
  const farScope = !!f.b.s.sink && f.b.s.sink === f.b.s.lodFar;
  if (farScope) return;

  const trim = mix(wall, TRIM_STONE, 0.6);
  const cu = (x0 + x1) / 2;
  const cv = (z0 + z1) / 2;
  const hw = (x1 - x0) / 2;
  const hd = (z1 - z0) / 2;
  // walls: 0 = +v (street), 1 = +u, 2 = -v, 3 = -u; `t` runs along the wall
  const sides: Array<{ n: [number, number]; plane: number; half: number; room: number }> = [
    { n: [0, 1], plane: hd, half: hw, room: ctx.hv - z1 },
    { n: [1, 0], plane: hw, half: hd, room: ctx.hu - x1 },
    { n: [0, -1], plane: hd, half: hw, room: z0 + ctx.hv },
    { n: [-1, 0], plane: hw, half: hd, room: x0 + ctx.hu },
  ];
  const at = (side: number, t: number, y: number, out: number): V3 => {
    const s = sides[side];
    const d = s.plane + out;
    return [cu + s.n[0] * d + s.n[1] * t, y, cv + s.n[1] * d - s.n[0] * t];
  };
  let pri = PRI_SHAFT;
  const face = (side: number, t0: number, t1: number, ya: number, yb: number, out: number, col: RGB): void =>
    later(f, pri, [at(side, t0, ya, out), at(side, t1, ya, out), at(side, t1, yb, out), at(side, t0, yb, out)], col);
  const lid = (side: number, t0: number, t1: number, y: number, outA: number, outB: number, col: RGB): void =>
    later(f, pri, [at(side, t0, y, outB), at(side, t1, y, outB), at(side, t1, y, outA), at(side, t0, y, outA)], col);

  for (let i = 0; i < 4; i++) {
    const s = sides[i];
    const out = Math.max(0, Math.min(1, (s.room - 0.02) / 0.012));
    if (out <= 0) continue;
    const h = s.half;
    // plinth
    face(i, -h, h, y0, y0 + 0.021, 0.0044, shade(wall, 0.74));
    lid(i, -h, h, y0 + 0.021, 0, 0.0044, shade(wall, 0.92));
    if (!masonry) continue;
    if (roofTop - y0 > 0.16) face(i, -h, h, y0 + bandH - 0.004, y0 + bandH + 0.006, 0.0038, trim);
    // cornice: a proud lip with a lit top
    face(i, -h, h, roofTop - 0.022, roofTop - 0.003, 0.016 * out, trim);
    lid(i, -h, h, roofTop - 0.003, 0, 0.016 * out, shade(trim, 1.14));
    // corner pilasters
    for (const t of [-h + 0.001, h - 0.017]) face(i, t, t + 0.016, y0 + 0.021, roofTop - 0.022, 0.0035, trim);
  }
  if (!masonry) return;

  const seed = ctx.seed;
  // downpipes on the back and left walls
  for (const [i, t] of [[2, sides[2].half - 0.031], [3, -sides[3].half + 0.031]] as const) {
    if (sides[i].room < 0.035) continue;
    face(i, t - 0.0055, t + 0.0055, y0 + 0.004, roofTop - 0.016, 0.0105, PIPE);
    face(i, t - 0.011, t + 0.011, roofTop - 0.034, roofTop - 0.017, 0.012, shade(PIPE, 0.8));
  }
  // back door with a step and a little hood
  if (sides[2].room >= 0.04 && sides[2].half > 0.09) {
    const t = (seed % 2 === 0 ? -1 : 1) * sides[2].half * 0.3;
    const top = y0 + Math.min(0.076, bandH * 0.86);
    face(2, t - 0.027, t + 0.027, y0, top + 0.008, 0.0064, TRIM_STONE);
    face(2, t - 0.02, t + 0.02, y0, top, 0.0086, BACK_DOOR);
    lid(2, t - 0.03, t + 0.03, y0 + 0.009, 0.0092, 0.019, shade(TRIM_STONE, 0.9));
    face(2, t - 0.03, t + 0.03, y0, y0 + 0.009, 0.019, shade(TRIM_STONE, 0.75));
    lid(2, t - 0.033, t + 0.033, top + 0.017, 0.001, 0.019, shade(wall, 0.7));
    face(2, t - 0.033, t + 0.033, top + 0.01, top + 0.017, 0.019, shade(wall, 0.6));
  }

  const floorsUp = Math.max(0, Math.round((roofTop - y0) / bandH) - 1);
  if (floorsUp < 1) return;
  const shutterCols = SHUTTER_THEMES[ctx.theme];
  pri = PRI_FITTING;
  if (AC_THEMES.has(ctx.theme)) {
    // a few units on the quiet walls and one on the right-hand wall
    for (let k = 0; k < 5; k++) {
      const i = k < 2 ? 1 : k < 4 ? 3 : 2;
      const s = sides[i];
      if (s.room < 0.045 || s.half < 0.1) continue;
      const t = (hash01(seed, k * 7 + 1, 611) - 0.5) * (s.half * 2 - 0.09);
      const fl = 1 + Math.floor(hash01(seed, k * 11 + 3, 613) * floorsUp);
      const y = y0 + Math.min(floorsUp, fl) * bandH - 0.004;
      face(i, t - 0.022, t + 0.022, y, y + 0.026, 0.019, AC_CASE);
      lid(i, t - 0.022, t + 0.022, y + 0.026, 0, 0.019, shade(AC_CASE, 1.05));
      face(i, t - 0.013, t + 0.013, y + 0.005, y + 0.02, 0.021, AC_GRILL);
    }
  } else if (shutterCols && floorsUp <= 5) {
    const col = rgb(shutterCols[seed % shutterCols.length]);
    for (const i of [2, 3]) {
      const s = sides[i];
      const len = s.half * 2;
      const bays = Math.max(1, Math.min(7, Math.round(len / 0.132)));
      const endPier = Math.min(0.2, Math.max(0.12, 0.045 / len));
      const step = (1 - 2 * endPier) / bays;
      for (let fl = 1; fl <= floorsUp; fl++) {
        const y = y0 + fl * bandH;
        for (let k = 0; k < bays; k++) {
          if ((k + fl) % 2 !== 0) continue;
          const c = (endPier + (k + 0.5) * step - 0.5) * len;
          const half = step * len * (bays > 1 ? 0.2 : 0.5);
          const w = Math.min(0.015, step * len * 0.22);
          face(i, c - half - w, c - half, y + bandH * 0.42, y + bandH - 0.006, 0.0058, col);
          face(i, c + half, c + half + w, y + bandH * 0.42, y + bandH - 0.006, 0.0058, col);
        }
      }
    }
  }
}

/** Add a lit or dark spire beacon cleanly above `y` (never emissive when `!on`). */
export function emitSpireBeacon(
  f: Frame,
  u: number,
  v: number,
  y: number,
  r: number,
  h: number,
  on: boolean,
  col: RGB = RED_BEACON
): void {
  if (on) {
    f.cyl(f.b.e, u, y + 0.002, v, r, h, col, 6, r * 0.85, col, 3.72);
  } else {
    f.cyl(f.b.m, u, y + 0.002, v, r, h, IRON_DARK, 6, r * 0.85);
  }
}

export { FLOOR_H, MARGIN };
