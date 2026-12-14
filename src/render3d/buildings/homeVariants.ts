/**
 * AD5 round 7 (docs/art-direction/ad5_building_variety.md): more designs for the residential zone, where variety
 * collapsed in the early eras. Kept in its own file so modular.ts keeps the base house / townhouse / villa /
 * apartment; `pickHomeVariant()` picks a design per lot with a stable hash and returns null (base design) on about
 * 40% of the lots it sees.
 *
 *  house (era 1)      → roundhouse (conical thatch), turf-roofed longhouse, stilt house (lots facing water),
 *                       pit-house cluster (fence, hearth, smoke), corbelled stone beehive huts
 *  house (era 2)      → Roman domus (impluvium atrium, inward tiled roof, tabernae), Greek whitewashed cube house
 *                       (roof terrace, outside stair), mud-brick courtyard house (roof canopy, windcatcher, palms),
 *                       plus the lingering roundhouse / longhouse
 *  townhouse / apart. → agglutinated mud-brick terrace with roof hatches and ladders (era 1–2), wattle cottage row
 *  (era 1–2)            (era 1), stepped adobe pueblo (era 1–2), insula with tabernae below (era 2), Greek row (era 2)
 *  villa              → era 1: chieftain's hall, great roundhouse, ring-fort homestead, crannog; era 2: villa rustica, Greek pyrgos
 *                       tower farm, Nile estate; era 3: gatehouse manor, moated house, tower house; era 4:
 *                       Mediterranean terraced villa, Georgian country house; era 5: floating-terrace villa,
 *                       crystal villa
 *
 * Homes are the most numerous buildings, so every design stays within 1.6x the base builder's vertex count (asserted
 * in homeVariety.test.ts): massing is a few boxes, cones and quads; fences, pots, ladders, smoke, logs and similar
 * props go through detail(). Night light follows the base conventions: window panes through windowRows, glowing
 * doorways / roof hatches / hearths only when `lot.lit > 0`; nothing is emissive on a dark or abandoned lot.
 * Randomness comes only from lot.r(431..439) (picker rolls) and hash01(seed, k, 439) seeded from lot.r(438).
 */
import type { StructureType } from '../../types.ts';
import type { GeoBatch } from '../geoKit.ts';
import type { VisualDistrict } from './districtStyle.ts';
import { stratifiedIndex } from './spatialVariety.ts';
import {
  FLOOR_H,
  Frame,
  Lot,
  MARGIN,
  P,
  RGB,
  SIDE_N,
  V3,
  brazier,
  chimneyStack,
  cornerSide,
  detail,
  smokePuffs,
  fence,
  hash01,
  lawn,
  mix,
  pad,
  parapet,
  pick,
  pitchedRoof,
  portico,
  rgb,
  shade,
  tintCol,
  weatherCol,
  windowRows,
  windowsAround,
} from './kit.ts';
import { latticeXY } from './designSeed.ts';

/** Same shape as registry.ts's LotBuilder (kept local so this file does not import the registry). */
export type LotBuilder = (lot: Lot) => void;

/* ------------------------------------------------------------------------------------------ */
/* Shared context and helpers                                                                  */
/* ------------------------------------------------------------------------------------------ */
const Y0 = 0.008;

interface Ctx {
  lot: Lot;
  f: Frame;
  s: GeoBatch;
  g: GeoBatch;
  m: GeoBatch;
  e: GeoBatch;
  hu: number;
  hv: number;
  boarded: boolean;
  /** 0 when the lot is dark, abandoned or damaged. */
  lit: number;
  wc: (c: RGB) => RGB;
  /** Per-lot deterministic random in [0, 1) for internal choices. */
  rnd: (k: number) => number;
  seed: number;
}

function ctx(lot: Lot): Ctx {
  const boarded = lot.abandoned || lot.damaged || lot.scorched;
  const base = Math.floor(lot.r(438) * 1e6);
  return {
    lot,
    f: lot.f,
    s: lot.f.b.s,
    g: lot.f.b.g,
    m: lot.f.b.m,
    e: lot.f.b.e,
    hu: lot.hu,
    hv: lot.hv,
    boarded,
    lit: boarded ? 0 : lot.lit,
    wc: (c: RGB): RGB => weatherCol(lot, c),
    rnd: (k: number): number => hash01(base, k, 439),
    seed: (base % 9973) + lot.tx * 7 + lot.ty * 13,
  };
}

const MEADOW = rgb('#7a9c4c');
const TRAMPLED = rgb('#a5935f');
const EARTH = rgb('#93764c');
const EARTH_TOP = rgb('#7f8f4a');
const DAUB: RGB[] = ['#d8c49a', '#cdb68a', '#e0cfa8', '#c9b080'].map(rgb);
const TURF = rgb('#6f9642');
/** Golden straw thatch (warmer than the shared one, so the cones separate from the meadow). */
const THATCH = rgb('#c09650');
const DIRT = rgb('#b09a6c');
const SOIL = rgb('#7a5838');
const LEAF = rgb('#5f9a3a');
const BLOOMS: RGB[] = ['#f2d24a', '#f4f0e6', '#e0607a', '#a988d8', '#ef8a3a'].map(rgb);
const BLUE_SLATE = rgb('#5e7896');
const STONE: RGB[] = ['#aa9d87', '#b8a98f', '#9d927f', '#c0b095'].map(rgb);
const WHITEWASH: RGB[] = ['#f4f1ea', '#efe9dc', '#f7f3ea', '#ece4d2'].map(rgb);
const AEGEAN: RGB[] = ['#2f5f9c', '#2a7a9c', '#3a6fb0', '#2c8a8a'].map(rgb);
const MUDBRICK: RGB[] = ['#c9a46a', '#bf9660', '#d2ae74', '#b88c5a'].map(rgb);
const ADOBE: RGB[] = ['#c58d5a', '#b97a4b', '#d3a06c', '#c08250'].map(rgb);
const DOMUS_WALLS: RGB[] = ['#efe3c9', '#e9d2ad', '#f1d9bb', '#e6c38f', '#efdab3'].map(rgb);
const ROMAN_RED = rgb('#9c3b2c');
const MOSAIC = rgb('#d8cdb5');
const PLANK = rgb('#8a6a46');
const REED = rgb('#b8a46a');
const PALM = rgb('#4f8a3a');
const TRUNK = rgb('#7a5f3e');
const SMOKE = rgb('#cfccc6');
const DOOR_GLOW = rgb('#ffb760');
const SHOP_GLOW = rgb('#ffd890');
const EMBER = rgb('#ff8a24');
const ASH = rgb('#5a5550');
const BOARD = rgb('#5b4a3a');
const SHOP_DARK = rgb('#3a3430');
const BLOOM = rgb('#d6468a');
const GOLD = rgb('#d7b14a');
const CRYSTAL: RGB[] = ['#9fd6e8', '#b6c8f0', '#c9b6f0', '#9fe0d0'].map(rgb);
const AURA = rgb('#9fe6ff');

/** Doorway: a glowing (warm, e 0.6) opening on some lit lots, else a dark leaf. */
function doorway(c: Ctx, cu: number, cv: number, nu: number, nv: number, hw: number, y0: number, y1: number, col: RGB, k: number, off = 0.007): void {
  if (c.lit > 0 && c.rnd(k) < 0.25 + c.lit * 0.6) c.f.face(c.e, cu, cv, nu, nv, -hw, hw, y0, y1, DOOR_GLOW, 0.6, off);
  else c.f.face(c.s, cu, cv, nu, nv, -hw, hw, y0, y1, c.boarded ? BOARD : col, 0, off);
}

/** Flat upward quad (hatch, shop sill...) that glows on lit lots. */
function glowFlat(c: Ctx, u0: number, v0: number, u1: number, v1: number, y: number, dark: RGB, k: number, glow = DOOR_GLOW): void {
  if (c.lit > 0 && c.rnd(k) < 0.2 + c.lit * 0.6) c.f.flat(c.e, u0, v0, u1, v1, y, glow, 0.6);
  else c.f.flat(c.s, u0, v0, u1, v1, y, dark);
}

/** Quad from local points, flipped so its normal points up (roof slopes). */
function quadUp(f: Frame, bat: GeoBatch, a: V3, b: V3, cc: V3, d: V3, col: RGB, e = 0): void {
  const ux = b[0] - a[0], uz = b[2] - a[2], vx = cc[0] - a[0], vz = cc[2] - a[2];
  if (uz * vx - ux * vz >= 0) f.quad(bat, a, b, cc, d, col, e);
  else f.quad(bat, d, cc, b, a, col, e);
}

/** Hearth smoke: a few pale puffs that rise and drift off downwind (shader-animated, see smoke.ts; near-only). */
function smoke(c: Ctx, u: number, y: number, v: number, n = 3): void {
  if (c.boarded) return;
  detail(c.f, () => smokePuffs(c.f, u, y + 0.01, v, 0.016, n, SMOKE, 5, 3));
}

/** Open hearth: a ring of stones (near-only) and an ember bed that glows only on lit lots. */
function hearth(c: Ctx, u: number, v: number, y = Y0): void {
  const { f } = c;
  if (c.lit > 0) f.box(c.e, u, y, v, 0.024, 0.008, 0.024, EMBER, { e: 2.82 });
  else f.box(c.s, u, y, v, 0.024, 0.006, 0.024, ASH);
  detail(f, () => {
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2;
      f.box(c.s, u + Math.cos(a) * 0.022, y, v + Math.sin(a) * 0.022, 0.01, 0.009, 0.01, STONE[i % STONE.length]);
    }
  });
  smoke(c, u, y, v, 2);
}

/** Wattle / hurdle fence (near-only prop). */
function wattle(c: Ctx, u0: number, v0: number, u1: number, v1: number, h: number, gap: number): void {
  if (c.boarded) return;
  detail(c.f, () => fence(c.f, u0, v0, u1, v1, h, c.wc(P.woodLight), gap));
}

/** Thick low wall around a rect (dry stone / mud brick / curtain), gap in the front, centred at gapU. */
function wallRing(f: Frame, u0: number, v0: number, u1: number, v1: number, y: number, h: number, th: number, col: RGB, gap = 0, gapU = (u0 + u1) / 2, back = true): void {
  const s = f.b.s, top = shade(col, 1.06);
  if (gap > 0) {
    if (gapU - gap / 2 - u0 > 0.01) f.rbox(s, u0, v1 - th, gapU - gap / 2, v1, y, h, col, { top });
    if (u1 - (gapU + gap / 2) > 0.01) f.rbox(s, gapU + gap / 2, v1 - th, u1, v1, y, h, col, { top });
  } else f.rbox(s, u0, v1 - th, u1, v1, y, h, col, { top });
  if (back) f.rbox(s, u0, v0, u1, v0 + th, y, h, col, { top });
  const sv0 = back ? v0 + th : v0;
  f.rbox(s, u0, sv0, u0 + th, v1 - th, y, h, col, { top });
  f.rbox(s, u1 - th, sv0, u1, v1 - th, y, h, col, { top });
}

/**
 * Thin circular wall (palisade) from quads: outer and inner skin plus a coping strip; `gap` (radians) leaves an
 * opening facing +v. Much cheaper than a ring of posts.
 */
function ringWall(f: Frame, cu: number, cv: number, r: number, y0: number, h: number, seg: number, col: RGB, gap = 0, th = 0.008): void {
  const s = f.b.s, y1 = y0 + h, ri = r - th;
  const inner = shade(col, 0.86), top = shade(col, 1.08);
  for (let i = 0; i < seg; i++) {
    const a0 = (i / seg) * Math.PI * 2, a1 = ((i + 1) / seg) * Math.PI * 2;
    if (gap > 0) {
      const mid = (a0 + a1) / 2;
      const d = Math.abs(Math.atan2(Math.sin(mid - Math.PI / 2), Math.cos(mid - Math.PI / 2)));
      if (d < gap / 2) continue;
    }
    const o0: [number, number] = [cu + Math.cos(a0) * r, cv + Math.sin(a0) * r];
    const o1: [number, number] = [cu + Math.cos(a1) * r, cv + Math.sin(a1) * r];
    const i0: [number, number] = [cu + Math.cos(a0) * ri, cv + Math.sin(a0) * ri];
    const i1: [number, number] = [cu + Math.cos(a1) * ri, cv + Math.sin(a1) * ri];
    // outer skin faces away from the centre (travel with decreasing angle), inner skin faces it
    f.quad(s, [o1[0], y0, o1[1]], [o0[0], y0, o0[1]], [o0[0], y1, o0[1]], [o1[0], y1, o1[1]], col);
    f.quad(s, [i0[0], y0, i0[1]], [i1[0], y0, i1[1]], [i1[0], y1, i1[1]], [i0[0], y1, i0[1]], inner);
    quadUp(f, s, [o0[0], y1, o0[1]], [o1[0], y1, o1[1]], [i1[0], y1, i1[1]], [i0[0], y1, i0[1]], top);
  }
}

/**
 * Roundhouse: daub drum wall, conical thatch with a deep eave, a gabled porch facing +v with the door.
 * Returns the cone apex height.
 */
function hut(c: Ctx, u: number, v: number, y: number, R: number, wall: RGB, roof: RGB, k: number, porch = true): number {
  const { f, s } = c;
  const wh = 0.036 + R * 0.12;
  f.cyl(s, u, y, v, R, wh, wall, 10, R, shade(wall, 0.8));
  const H = 0.05 + R * 0.95;
  f.cyl(s, u, y + wh - 0.01, v, R + 0.03, H, roof, 10, 0);
  if (porch) {
    const pv0 = v + R - 0.014, pv1 = v + R + 0.026;
    const ph = wh * 0.9;
    f.rbox(s, u - 0.026, pv0, u + 0.026, pv1, y, ph, wall, { top: shade(wall, 0.8) });
    f.gable(s, u, y + ph, (pv0 + pv1) / 2, 0.052, pv1 - pv0, 0.024, roof, false, 0.006);
    doorway(c, u, pv1, 0, 1, 0.013, y, y + ph * 0.84, P.door, k);
  }
  return y + wh - 0.01 + H;
}

/** Date palm: slim trunk and a flattened crown, a few drooping fronds near-only. */
function palm(c: Ctx, u: number, v: number, y: number, h: number): void {
  const { f, s } = c;
  f.cyl(s, u, y, v, 0.008, h, c.wc(TRUNK), 5, 0.006);
  f.dome(s, u, y + h - 0.012, v, 0.042, c.wc(PALM), 6, 2, 0.5);
  detail(f, () => {
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2 + 0.4;
      const du = Math.cos(a), dv = Math.sin(a);
      f.tri(s, [u + du * 0.01 - dv * 0.008, y + h, v + dv * 0.01 + du * 0.008], [u + du * 0.01 + dv * 0.008, y + h, v + dv * 0.01 - du * 0.008], [u + du * 0.06, y + h - 0.03, v + dv * 0.06], shade(PALM, 0.9));
    }
  });
}

/** Terracotta pots / jars (near-only). */
function pots(c: Ctx, pts: [number, number][], y: number): void {
  if (c.boarded) return;
  detail(c.f, () => {
    pts.forEach(([u, v], i) => {
      c.f.cyl(c.s, u, y, v, 0.009, 0.016, shade(P.terracotta, 0.95 + (i % 2) * 0.1), 6, 0.006);
    });
  });
}

/** Small window grid row helper that respects the dark-lot rule. */
function wins(c: Ctx, u0: number, v0: number, u1: number, v1: number, sides: number[], ys: number[], bays: number, wFrac: number, winH: number, k: number): void {
  windowsAround(c.f, u0, v0, u1, v1, ys, c.seed + k, { bays, wFrac, winH, lit: c.lit }, sides);
}


/* ------------------------------------------------------------------------------------------ */
/* Ground dressing (shared by the home design files)                                           */
/* Flat decals cost two triangles and shrubs four, all near-only; `layer` keeps overlapping    */
/* decals on distinct heights so nothing z-fights.                                             */
/* ------------------------------------------------------------------------------------------ */
const LAYER = 0.0012;

/** Flat ground (or deck / water surface) patch. `y` is the surface it lies on. */
export function groundRect(f: Frame, u0: number, v0: number, u1: number, v1: number, col: RGB, layer = 1, y = Y0): void {
  if (u1 - u0 < 0.004 || v1 - v0 < 0.004) return;
  detail(f, () => f.flat(f.b.s, u0, v0, u1, v1, y + layer * LAYER, col));
}

/** Straight worn track / paved walk of width `w` from (au, av) to (bu, bv). */
export function groundPath(f: Frame, au: number, av: number, bu: number, bv: number, w: number, col: RGB, layer = 2, y = Y0): void {
  const len = Math.hypot(bu - au, bv - av);
  if (len < 0.008) return;
  const nu = (-(bv - av) / len) * (w / 2), nv = ((bu - au) / len) * (w / 2);
  const h = y + layer * LAYER;
  detail(f, () => quadUp(f, f.b.s, [au + nu, h, av + nv], [bu + nu, h, bv + nv], [bu - nu, h, bv - nv], [au - nu, h, av - nv], col));
}

/** Little pointed shrub / grass tuft / topiary (four faces). */
export function shrub(f: Frame, u: number, v: number, r: number, col: RGB, h = r * 1.5, y = Y0): void {
  detail(f, () => {
    const s = f.b.s;
    const t: V3 = [u, y + h, v];
    const a: V3 = [u, y, v + r], b: V3 = [u + r, y, v], c: V3 = [u, y, v - r], d: V3 = [u - r, y, v];
    f.tri(s, a, b, t, col);
    f.tri(s, b, c, t, shade(col, 0.92));
    f.tri(s, c, d, t, shade(col, 0.92));
    f.tri(s, d, a, t, shade(col, 1.08));
  });
}

/** A clump of blooms over a leafy patch. */
export function flowerPatch(f: Frame, u: number, v: number, r: number, bloom: RGB, leaf: RGB, y = Y0): void {
  groundRect(f, u - r * 1.1, v - r * 0.8, u + r * 1.1, v + r * 0.8, shade(leaf, 0.86), 3, y);
  const q = r * 0.33;
  for (const [du, dv] of [[-0.68, -0.25], [0, 0.35], [0.68, -0.2]]) groundRect(f, u + du * r - q, v + dv * r - q, u + du * r + q, v + dv * r + q, bloom, 5, y);
}

/** Tilled soil with `rows` green (or lavender, wheat...) rows running along u. */
export function cropBed(f: Frame, u0: number, v0: number, u1: number, v1: number, soil: RGB, leaf: RGB, rows = 3, y = Y0): void {
  if (u1 - u0 < 0.04 || v1 - v0 < 0.03) return;
  groundRect(f, u0, v0, u1, v1, soil, 1, y);
  const step = (v1 - v0) / rows;
  for (let i = 0; i < rows; i++) groundRect(f, u0 + 0.008, v0 + i * step + step * 0.24, u1 - 0.008, v0 + i * step + step * 0.76, shade(leaf, 0.92 + (i % 2) * 0.16), 3, y);
}

/** A run of `n` flagstones from (au, av) to (bu, bv). */
export function stepStones(f: Frame, au: number, av: number, bu: number, bv: number, n: number, col: RGB, s = 0.016, y = Y0): void {
  s = Math.min(s, (Math.hypot(bu - au, bv - av) / n) * 0.48); // neighbours never overlap (same height)
  for (let i = 0; i < n; i++) {
    const t = (i + 0.5) / n;
    const u = au + (bu - au) * t, v = av + (bv - av) * t;
    groundRect(f, u - s, v - s * 0.75, u + s, v + s * 0.75, shade(col, 0.94 + (i % 3) * 0.06), 4, y);
  }
}

/* ------------------------------------------------------------------------------------------ */
/* Era-1 houses                                                                                */
/* ------------------------------------------------------------------------------------------ */
/** Round house: one (or a main and a store hut) daub drum under a conical thatch, garden plot, hearth, wattle fence. */
export function buildRoundhouse(lot: Lot): void {
  const c = ctx(lot);
  const { f, s, hu, hv, wc, rnd } = c;
  lawn(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(MEADOW));
  const m = Math.min(hu, hv);
  const twin = hu >= 0.45 && rnd(1) < 0.5;
  const daub = wc(pick(DAUB, rnd(2)));
  const thatch = wc(shade(THATCH, 0.86 + rnd(3) * 0.22));
  const R = m * (twin ? 0.36 : 0.42) * (0.88 + rnd(4) * 0.12);
  const mu = twin ? -hu + 0.07 + R + 0.03 : (rnd(5) - 0.5) * 0.08;
  const mv = -hv * 0.12;
  const apex = hut(c, mu, mv, Y0, R, daub, thatch, 10);
  smoke(c, mu, apex - 0.01, mv);
  if (twin) {
    const r2 = R * 0.6;
    hut(c, hu - 0.07 - r2 - 0.03, -hv + 0.07 + r2 + 0.03, Y0, r2, wc(shade(daub, 0.95)), wc(shade(thatch, 0.94)), 11, false);
  }
  // garden plot with crop rows, front corner opposite the hearth
  const left = rnd(6) < 0.5;
  const gu0 = left ? -hu + 0.07 : hu * 0.25, gu1 = left ? -hu * 0.25 : hu - 0.07;
  const gv0 = hv - 0.2, gv1 = hv - 0.07;
  if (!twin || !left) {
    f.rbox(s, gu0, gv0, gu1, gv1, Y0, 0.005, wc(EARTH));
    for (let i = 0; i < 3; i++) {
      const a = gv0 + 0.01 + i * ((gv1 - gv0 - 0.02) / 3);
      f.rbox(s, gu0 + 0.01, a + 0.006, gu1 - 0.01, a + (gv1 - gv0 - 0.02) / 3 - 0.006, Y0 + 0.005, 0.008, wc(shade(MEADOW, 0.85 + i * 0.08)));
    }
  }
  // worn track from the porch to the gate, wild flowers and grass by the fence
  groundPath(f, mu, mv + R + 0.02, 0, hv - 0.04, 0.06, wc(DIRT));
  if (!c.boarded) {
    flowerPatch(f, -hu + 0.11, -hv + 0.11, 0.05, BLOOMS[Math.floor(rnd(30) * 5)], wc(LEAF));
    flowerPatch(f, hu - 0.11, -hv + 0.12, 0.045, BLOOMS[Math.floor(rnd(31) * 5)], wc(LEAF));
    for (let i = 0; i < 4; i++) shrub(f, -hu + 0.09 + rnd(32 + i) * 0.1 + i * hu * 0.42, -hv + 0.08, 0.022, wc(shade(LEAF, 0.85 + rnd(36 + i) * 0.3)));
    cropBed(f, left ? gu0 : gu1 - 0.12, gv0 - 0.1, left ? gu0 + 0.12 : gu1, gv0 - 0.03, wc(SOIL), wc(rgb('#a9b84a')), 2);
    hearth(c, left ? hu * 0.5 : -hu * 0.5, hv * 0.5);
    detail(f, () => {
      // log pile against the house
      for (let i = 0; i < 3; i++) f.hcylU(s, mu - 0.06, mu + 0.02, mv - R - 0.01 - (i % 2) * 0.012, Y0 + 0.008 + Math.floor(i / 2) * 0.012, 0.007, wc(P.wood), 5, true);
    });
  }
  wattle(c, -hu + 0.035, -hv + 0.035, hu - 0.035, hv - 0.035, 0.022, 0.14);
}

/** Norse-style longhouse: stone footing, low stave walls, a steep turf roof; a granary on posts and a log pile. */
export function buildLonghouse(lot: Lot): void {
  const c = ctx(lot);
  const { f, s, hu, hv, wc, rnd } = c;
  lawn(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(MEADOW));
  const L = Math.min(2 * hu - 0.16, 0.95), D = Math.min(0.26, 2 * hv * 0.36);
  const shift = (rnd(1) - 0.5) * Math.max(0, 2 * hu - 0.16 - L);
  const u0 = -L / 2 + shift, u1 = L / 2 + shift;
  const v0 = -hv + 0.1, v1 = v0 + D;
  const stone = wc(pick(STONE, rnd(2)));
  const timber = wc(shade(P.timber, 1 + rnd(3) * 0.3));
  const turf = wc(mix(TURF, THATCH, rnd(4) * 0.3));
  f.rbox(s, u0 - 0.006, v0 - 0.006, u1 + 0.006, v1 + 0.006, Y0, 0.014, stone, { top: shade(stone, 1.06) });
  const wy = Y0 + 0.014, wh = 0.034;
  f.rbox(s, u0, v0, u1, v1, wy, wh, timber);
  const ridge = pitchedRoof(f, u0, v0, u1, v1, wy + wh, D * 0.62, turf, { kind: 'gable', ridgeU: true, overhang: 0.026, gableWall: timber, trim: shade(turf, 0.72) });
  doorway(c, u0 + L * 0.3, v1, 0, 1, 0.016, wy, wy + wh * 0.9, P.door, 20);
  if (L > 0.5) f.face(s, u0 + L * 0.74, v1, 0, 1, -0.024, 0.024, wy, wy + wh * 0.92, c.boarded ? BOARD : wc(shade(P.wood, 0.8)), 0, 0.004);
  smoke(c, (u0 + u1) / 2 - L * 0.12, ridge, (v0 + v1) / 2);
  detail(f, () => {
    // carved ridge-end posts
    for (const pu of [u0 - 0.02, u1 + 0.02]) f.box(s, pu, ridge - 0.016, (v0 + v1) / 2, 0.008, 0.04, 0.008, timber);
  });
  // granary raised on four short posts, front corner
  if (hu >= 0.4 && hv * 2 - (v1 - v0) > 0.42) {
    const gu = rnd(5) < 0.5 ? -hu + 0.14 : hu - 0.14, gv = hv - 0.15;
    for (const [du, dv] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) f.box(s, gu + du * 0.04, Y0, gv + dv * 0.035, 0.01, 0.03, 0.01, stone);
    f.rbox(s, gu - 0.05, gv - 0.045, gu + 0.05, gv + 0.045, Y0 + 0.03, 0.045, wc(P.wood), { top: wc(P.wood) });
    pitchedRoof(f, gu - 0.05, gv - 0.045, gu + 0.05, gv + 0.045, Y0 + 0.075, 0.05, turf, { kind: 'gable', ridgeU: true, overhang: 0.012, gableWall: wc(P.wood) });
  }
  if (!c.boarded) {
    detail(f, () => {
      for (let i = 0; i < 4; i++) f.hcylU(s, u1 + 0.012, u1 + 0.05, v0 + 0.03 + (i % 2) * 0.014, Y0 + 0.008 + Math.floor(i / 2) * 0.013, 0.007, wc(P.wood), 5, true);
    });
  }
  wattle(c, -hu + 0.035, v1 + 0.05, hu - 0.035, hv - 0.035, 0.022, 0.12);
  // the fenced yard: a track from the door, two strips of barley and kale, a haystack and grass tufts
  groundPath(f, u0 + L * 0.3, v1 + 0.008, 0, hv - 0.04, 0.055, wc(DIRT));
  if (!c.boarded) {
    const yv0 = v1 + 0.09, yv1 = hv - 0.09;
    if (yv1 - yv0 > 0.12) {
      cropBed(f, -hu + 0.08, yv0, -hu * 0.42, yv1, wc(SOIL), wc(rgb('#c9b04a')), 4);
      cropBed(f, hu * 0.42, yv0, hu - 0.08, yv0 + (yv1 - yv0) * 0.55, wc(SOIL), wc(LEAF), 3);
      detail(f, () => f.cyl(s, -hu * 0.22, Y0, yv0 + 0.04, 0.045, 0.062, wc(THATCH), 7, 0));
      for (let i = 0; i < 3; i++) shrub(f, hu * 0.12 + i * 0.07, yv1 - 0.02 - (i % 2) * 0.04, 0.02, wc(shade(LEAF, 0.85 + i * 0.12)));
    }
    flowerPatch(f, u0 + L * 0.52, v1 + 0.026, 0.038, BLOOMS[Math.floor(rnd(6) * 5)], wc(LEAF));
  }
}

/**
 * Stilt house on a lot that faces water: a plank deck on posts pushed to the shore, a reed hut with a steep thatch
 * whose ridge points at the water, a jetty to the edge, ladder, canoe and drying nets.
 */
export function buildStiltHouse(lot: Lot): void {
  const c = ctx(lot);
  const { f, s, hu, hv, wc, rnd } = c;
  let side = lot.waterSides.findIndex((w) => w);
  if (side < 0) side = 2;
  const [nu, nv] = SIDE_N[side];
  lawn(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(mix(MEADOW, REED, 0.4)));
  const m = Math.min(hu, hv);
  const dh = m * 0.36;
  const cu = nu * (hu - 0.05 - dh), cv = nv * (hv - 0.05 - dh);
  // muddy shore strip under the deck, on the water side
  const sb = 0.16;
  const su0 = nu > 0 ? hu - 0.02 - sb : -hu + 0.02, su1 = nu < 0 ? -hu + 0.02 + sb : hu - 0.02;
  const sv0 = nv > 0 ? hv - 0.02 - sb : -hv + 0.02, sv1 = nv < 0 ? -hv + 0.02 + sb : hv - 0.02;
  f.rbox(s, nu !== 0 ? su0 : -hu + 0.02, nv !== 0 ? sv0 : -hv + 0.02, nu !== 0 ? su1 : hu - 0.02, nv !== 0 ? sv1 : hv - 0.02, Y0, 0.003, wc(rgb('#7d6a4c')));
  const DY = 0.072 + rnd(1) * 0.016;
  const plank = wc(PLANK);
  for (const [du, dv] of [[-1, -1], [1, -1], [-1, 1], [1, 1], [0, -1], [0, 1]]) f.box(s, cu + du * (dh - 0.01), 0, cv + dv * (dh - 0.01), 0.011, DY, 0.011, wc(P.timber));
  f.rbox(s, cu - dh, cv - dh, cu + dh, cv + dh, DY, 0.01, plank, { top: shade(plank, 1.08) });
  const hw = dh - 0.03;
  const reed = wc(pick([REED, DAUB[1], rgb('#a8955e')], rnd(2)));
  const wy = DY + 0.01, wh = 0.05;
  f.rbox(s, cu - hw, cv - hw, cu + hw, cv + hw, wy, wh, reed);
  const thatch = wc(shade(THATCH, 0.9 + rnd(3) * 0.15));
  const apex = pitchedRoof(f, cu - hw, cv - hw, cu + hw, cv + hw, wy + wh, 0.1 + rnd(4) * 0.04, thatch, { kind: 'gable', ridgeU: nu !== 0, overhang: 0.03, gableWall: reed, trim: shade(thatch, 0.8) });
  // door on the landward face
  doorway(c, cu - nu * hw, cv - nv * hw, -nu, -nv, 0.016, wy, wy + wh * 0.82, P.door, 30);
  windowRows(f, cu - hw, cv - hw, cu + hw, cv + hw, side === 0 ? 1 : side === 1 ? 0 : side === 2 ? 3 : 2, [wy + 0.016], c.seed, { bays: 1, wFrac: 0.3, winH: 0.02, lit: c.lit });
  smoke(c, cu, apex, cv, 2);
  // land side: grass clumps, reeds on the shore, a vegetable strip and a trodden way to the ladder
  if (!c.boarded) {
    const tu = nv, tv = -nu; // along the shore
    const lu = -nu * (hu * 0.55), lv = -nv * (hv * 0.55);
    groundPath(f, cu - nu * (dh + 0.02), cv - nv * (dh + 0.02), lu, lv, 0.045, wc(DIRT), 2);
    const bu = lu + tu * hu * 0.42, bv = lv + tv * hv * 0.42;
    cropBed(f, bu - 0.085, bv - 0.07, bu + 0.085, bv + 0.07, wc(SOIL), wc(LEAF), 3, Y0 + 0.0024);
    for (let i = 0; i < 5; i++) {
      const k = (i - 2) * 0.3;
      shrub(f, nu * (hu - 0.09) + tu * k * hu * 1.3, nv * (hv - 0.09) + tv * k * hv * 1.3, 0.024, wc(shade(REED, 0.82 + (i % 3) * 0.14)), 0.07);
    }
    flowerPatch(f, lu - tu * hu * 0.45, lv - tv * hv * 0.45, 0.06, BLOOMS[Math.floor(rnd(7) * 5)], wc(LEAF));
    for (const k of [-1, 1]) shrub(f, lu + tu * k * hu * 0.68 - nu * 0.1, lv + tv * k * hv * 0.68 - nv * 0.1, 0.035, wc(shade(LEAF, 0.95 + k * 0.1)));
  }
  // jetty from the deck to the lot edge on the water side
  const ju0 = nu === 0 ? cu - 0.022 : nu > 0 ? cu + dh : -hu + 0.02;
  const ju1 = nu === 0 ? cu + 0.022 : nu > 0 ? hu - 0.02 : cu - dh;
  const jv0 = nv === 0 ? cv - 0.022 : nv > 0 ? cv + dh : -hv + 0.02;
  const jv1 = nv === 0 ? cv + 0.022 : nv > 0 ? hv - 0.02 : cv - dh;
  if (ju1 - ju0 > 0.01 && jv1 - jv0 > 0.01) f.rbox(s, ju0, jv0, ju1, jv1, DY - 0.006, 0.008, shade(plank, 0.92));
  if (!c.boarded) {
    detail(f, () => {
      // ladder down to the land side
      const lu = cu - nu * (dh + 0.012), lv = cv - nv * (dh + 0.012);
      const tu = nv, tv = -nu;
      for (const k of [-1, 1]) f.box(s, lu + tu * k * 0.014, 0, lv + tv * k * 0.014, 0.005, DY + 0.01, 0.005, wc(P.wood));
      for (let i = 1; i <= 3; i++) f.box(s, lu, (DY * i) / 4, lv, Math.abs(tu) * 0.03 + 0.004, 0.004, Math.abs(tv) * 0.03 + 0.004, wc(P.wood));
      // dugout canoe beside the jetty and a net-drying rack on the land side
      const ca = nu === 0;
      f.ellipsoid(s, cu + (ca ? dh + 0.04 : nu * dh * 0.5), Y0 + 0.006, cv + (ca ? nv * dh * 0.5 : dh + 0.04), ca ? 0.014 : 0.045, 0.008, ca ? 0.045 : 0.014, wc(shade(P.wood, 0.8)), 6, 3);
      const ru = -nu * 0.3 * hu + (nu === 0 ? -hu * 0.45 : 0), rv = -nv * 0.3 * hv + (nv === 0 ? hv * 0.45 : 0);
      for (const k of [-1, 1]) f.box(s, ru + (nu === 0 ? k * 0.05 : 0), Y0, rv + (nv === 0 ? 0 : k * 0.05), 0.006, 0.05, 0.006, wc(P.wood));
      f.face(s, ru, rv, nu === 0 ? 0 : 1, nu === 0 ? 1 : 0, -0.05, 0.05, Y0 + 0.016, Y0 + 0.046, wc(rgb('#8c8466')), 0, 0);
    });
  }
}

/** Pit-house cluster: two to four sunken huts (earth banks, low cones), a central hearth with smoke, a wattle fence. */
export function buildPitHouses(lot: Lot): void {
  const c = ctx(lot);
  const { f, s, hu, hv, wc, rnd } = c;
  lawn(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(TRAMPLED));
  const m = Math.min(hu, hv);
  const slots: [number, number][] = [[-0.46, -0.36], [0.42, -0.42], [-0.4, 0.36], [0.44, 0.32]];
  const n = 2 + Math.floor(rnd(1) * 2.4);
  const earth = wc(EARTH), earthTop = wc(EARTH_TOP);
  for (let i = 0; i < Math.min(4, n); i++) {
    const j = (i + Math.floor(rnd(2) * 4)) % 4;
    const R = m * 0.24 * (0.85 + rnd(3 + i) * 0.25);
    const u = slots[j][0] * hu, v = slots[j][1] * hv;
    f.cyl(s, u, Y0, v, R, 0.016, earth, 10, R * 0.93, earthTop);
    const roof = wc(i % 2 === 0 ? shade(THATCH, 0.92 + rnd(8 + i) * 0.12) : TURF);
    const apex = Y0 + 0.012 + R * 0.7 + 0.03;
    f.cyl(s, u, Y0 + 0.012, v, R * 0.9, R * 0.7 + 0.03, roof, 8, 0);
    // sunken entrance passage with a little gabled hood, door facing the yard (+v for back huts, -v for front ones)
    const dir = v < 0 ? 1 : -1;
    const ev0 = dir > 0 ? v + R * 0.72 : v - R - 0.024, ev1 = dir > 0 ? v + R + 0.024 : v - R * 0.72;
    f.rbox(s, u - 0.018, ev0, u + 0.018, ev1, Y0, 0.026, earth, { top: earthTop });
    f.gable(s, u, Y0 + 0.026, (ev0 + ev1) / 2, 0.04, ev1 - ev0, 0.018, roof, false, 0.004);
    doorway(c, u, dir > 0 ? ev1 : ev0, 0, dir, 0.011, Y0, Y0 + 0.022, P.door, 40 + i);
    if (i === 0) smoke(c, u, apex, v, 2);
  }
  // trodden ways between the huts and the hearth, tufts of grass along the fence
  groundRect(f, -0.11, -0.07, 0.11, 0.11, wc(DIRT), 1);
  groundPath(f, 0, 0.11, 0, hv - 0.04, 0.05, wc(DIRT), 2);
  if (!c.boarded) {
    groundPath(f, -0.09, -0.03, -hu * 0.42, -hv * 0.3, 0.04, wc(DIRT), 3);
    groundPath(f, 0.09, -0.03, hu * 0.4, -hv * 0.34, 0.04, wc(DIRT), 3);
    for (let i = 0; i < 6; i++) shrub(f, (i % 2 === 0 ? -1 : 1) * (hu - 0.085), -hv * 0.7 + i * hv * 0.28, 0.022, wc(shade(LEAF, 0.8 + rnd(60 + i) * 0.35)));
    cropBed(f, -hu * 0.22, -hv + 0.08, hu * 0.14, -hv + 0.17, wc(SOIL), wc(LEAF), 2);
    hearth(c, (rnd(12) - 0.5) * 0.1, 0.02);
    detail(f, () => {
      // drying rack with a stretched hide
      const ru = hu * 0.05, rv = hv * 0.55;
      for (const k of [-1, 1]) f.box(s, ru + k * 0.04, Y0, rv, 0.006, 0.05, 0.006, wc(P.wood));
      f.face(s, ru, rv, 0, 1, -0.035, 0.035, Y0 + 0.018, Y0 + 0.046, wc(rgb('#b08a60')), 0, 0);
    });
  }
  wattle(c, -hu + 0.035, -hv + 0.035, hu - 0.035, hv - 0.035, 0.024, 0.12);
}

/** Corbelled stone beehive huts (clochán) inside a dry-stone wall, a standing stone, a peat stack and a cairn. */
export function buildBeehiveHuts(lot: Lot): void {
  const c = ctx(lot);
  const { f, s, hu, hv, wc, rnd } = c;
  lawn(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#7d9a52')));
  const stone = wc(pick(STONE, rnd(1)));
  wallRing(f, -hu + 0.04, -hv + 0.04, hu - 0.04, hv - 0.04, Y0, 0.026, 0.016, wc(shade(stone, 0.94)), 0.13, (rnd(2) - 0.5) * 0.2);
  const m = Math.min(hu, hv);
  const domeStone = pick([rgb('#c8ac80'), rgb('#bc9c72'), rgb('#d2bc92')], rnd(1));
  const n = rnd(3) < 0.55 ? 2 : 3;
  const spots: [number, number, number][] = n === 2 ? [[-0.36, -0.2, 0.27], [0.4, -0.36, 0.2]] : [[-0.42, -0.34, 0.22], [0.36, -0.36, 0.2], [0.34, 0.26, 0.17]];
  spots.forEach(([su, sv, sr], i) => {
    const R = m * sr * 1.5 * (0.9 + rnd(4 + i) * 0.2);
    const u = su * hu, v = sv * hv;
    const col = wc(shade(domeStone, 0.95 + rnd(8 + i) * 0.1));
    f.dome(s, u, Y0, v, R, col, 9, 3, 1.15);
    f.rbox(s, u - 0.02, v + R * 0.8, u + 0.02, v + R + 0.022, Y0, 0.034, shade(col, 0.96), { top: shade(col, 1.04) });
    doorway(c, u, v + R + 0.022, 0, 1, 0.011, Y0, Y0 + 0.026, P.door, 50 + i);
    if (i === 0) smoke(c, u, Y0 + R * 1.15, v, 2);
  });
  // gravel way from the gate, meadow flowers inside the wall
  groundPath(f, (rnd(2) - 0.5) * 0.2, hv - 0.04, spots[0][0] * hu, spots[0][1] * hv + m * 0.42, 0.05, wc(DIRT));
  if (!c.boarded) {
    flowerPatch(f, -hu * 0.62, hv * 0.2, 0.05, BLOOMS[Math.floor(rnd(30) * 5)], wc(LEAF));
    flowerPatch(f, hu * 0.64, -hv * 0.7, 0.045, BLOOMS[Math.floor(rnd(31) * 5)], wc(LEAF));
    cropBed(f, hu * 0.3, hv * 0.24, hu - 0.1, hv * 0.52, wc(SOIL), wc(rgb('#a9b84a')), 3);
    for (let i = 0; i < 3; i++) shrub(f, -hu + 0.1 + i * 0.055, -hv + 0.09 + i * 0.02, 0.024, wc(shade(LEAF, 0.85 + i * 0.12)));
  }
  // standing stone and peat stack
  f.box(s, -hu * 0.55, Y0, hv * 0.5, 0.02, 0.085, 0.014, wc(shade(stone, 0.85)));
  f.rbox(s, hu * 0.1, -hv + 0.07, hu * 0.1 + 0.08, -hv + 0.11, Y0, 0.026, wc(rgb('#4a3a2c')), { top: wc(rgb('#5a4634')) });
  detail(f, () => f.dome(s, hu * 0.55, Y0, hv * 0.62, 0.025, shade(stone, 0.9), 6, 2, 1.1));
}

/* ------------------------------------------------------------------------------------------ */
/* Era-2 houses                                                                                */
/* ------------------------------------------------------------------------------------------ */
/**
 * Roman domus: blank plastered walls with a red dado around an atrium, the tiled roof sloping inward to the
 * compluvium over a marble impluvium pool; front door between two tabernae (shops) on street lots.
 */
export function buildDomus(lot: Lot): void {
  const c = ctx(lot);
  const { f, s, hu, hv, wc, rnd, lit } = c;
  const oldTown = lot.district === 'oldtown';
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(P.paving));
  const u0 = -hu + 0.06, u1 = hu - 0.06, v0 = -hv + 0.06, v1 = hv - 0.07;
  const W = u1 - u0, D = v1 - v0;
  const wF = D * (0.28 + rnd(1) * 0.06), wB = D * (0.26 + rnd(2) * 0.06), wS = W * (0.22 + rnd(3) * 0.06);
  const H = FLOOR_H * (lot.level >= 2 && rnd(4) < 0.6 ? 1.55 : 1.15);
  const wall = wc(tintCol(lot, pick(oldTown ? P.oldTown : DOMUS_WALLS, rnd(5)), 436, 0.6));
  const roof = wc(pick(P.oldTownRoof, rnd(6)));
  const iu0 = u0 + wS, iu1 = u1 - wS, iv0 = v0 + wB, iv1 = v1 - wF;
  f.rbox(s, u0, iv1, u1, v1, Y0, H, wall);
  f.rbox(s, u0, v0, u1, iv0, Y0, H, wall);
  f.rbox(s, u0, iv0, iu0, iv1, Y0, H, wall);
  f.rbox(s, iu1, iv0, u1, iv1, Y0, H, wall);
  // compluviate roof: outer eave high, inner edge low over the atrium
  const top = Y0 + H, ov = 0.016, rise = 0.04 + Math.min(wF, wS) * 0.12;
  const yo = top + rise, yi = top + 0.008;
  const O = [u0 - ov, v0 - ov, u1 + ov, v1 + ov];
  const I = [iu0 + 0.012, iv0 + 0.012, iu1 - 0.012, iv1 - 0.012];
  const darkR = shade(roof, 0.9);
  quadUp(f, s, [O[0], yo, O[3]], [O[2], yo, O[3]], [I[2], yi, I[3]], [I[0], yi, I[3]], roof);
  quadUp(f, s, [O[2], yo, O[1]], [O[0], yo, O[1]], [I[0], yi, I[1]], [I[2], yi, I[1]], roof);
  quadUp(f, s, [O[0], yo, O[1]], [O[0], yo, O[3]], [I[0], yi, I[3]], [I[0], yi, I[1]], darkR);
  quadUp(f, s, [O[2], yo, O[3]], [O[2], yo, O[1]], [I[2], yi, I[1]], [I[2], yi, I[3]], darkR);
  // pale ridge tiles along the four hips, so the roof planes read as separate slopes
  const ridgeCol = wc(rgb('#e2a276'));
  detail(f, () => {
    for (const [ou, ov2, iu, iv] of [[O[0], O[1], I[0], I[1]], [O[2], O[1], I[2], I[1]], [O[0], O[3], I[0], I[3]], [O[2], O[3], I[2], I[3]]]) {
      const len = Math.hypot(iu - ou, iv - ov2);
      const nu = (-(iv - ov2) / len) * 0.006, nv = ((iu - ou) / len) * 0.006;
      quadUp(f, s, [ou + nu, yo + 0.003, ov2 + nv], [iu + nu, yi + 0.003, iv + nv], [iu - nu, yi + 0.003, iv - nv], [ou - nu, yo + 0.003, ov2 - nv], ridgeCol);
    }
  });
  if (!c.boarded) for (const k of [-1, 1]) shrub(f, (u0 + u1) / 2 + k * 0.05, v1 + 0.028, 0.017, wc(P.hedge), 0.045);
  // wall skin up to the eave, eave fascia, and the inner skin under the compluvium
  const um = (u0 + u1) / 2, vm = (v0 + v1) / 2;
  f.face(s, um, v1, 0, 1, -W / 2, W / 2, top, yo, wall);
  f.face(s, um, v0, 0, -1, -W / 2, W / 2, top, yo, wall);
  f.face(s, u1, vm, 1, 0, -D / 2, D / 2, top, yo, wall);
  f.face(s, u0, vm, -1, 0, -D / 2, D / 2, top, yo, wall);
  f.face(s, um, v1 + ov, 0, 1, -W / 2 - ov, W / 2 + ov, yo - 0.008, yo, darkR);
  f.face(s, um, v0 - ov, 0, -1, -W / 2 - ov, W / 2 + ov, yo - 0.008, yo, darkR);
  f.face(s, u1 + ov, vm, 1, 0, -D / 2 - ov, D / 2 + ov, yo - 0.008, yo, darkR);
  f.face(s, u0 - ov, vm, -1, 0, -D / 2 - ov, D / 2 + ov, yo - 0.008, yo, darkR);
  const ium = (iu0 + iu1) / 2, ivm = (iv0 + iv1) / 2, iW = iu1 - iu0, iD = iv1 - iv0;
  f.face(s, ium, iv1, 0, -1, -iW / 2, iW / 2, top, yi, wall);
  f.face(s, ium, iv0, 0, 1, -iW / 2, iW / 2, top, yi, wall);
  f.face(s, iu0, ivm, 1, 0, -iD / 2, iD / 2, top, yi, wall);
  f.face(s, iu1, ivm, -1, 0, -iD / 2, iD / 2, top, yi, wall);
  // red dado around the outside
  const dado = wc(ROMAN_RED);
  f.face(s, um, v1, 0, 1, -W / 2, W / 2, Y0, Y0 + 0.024, dado, 0, 0.002);
  f.face(s, um, v0, 0, -1, -W / 2, W / 2, Y0, Y0 + 0.024, dado, 0, 0.002);
  f.face(s, u1, vm, 1, 0, -D / 2, D / 2, Y0, Y0 + 0.024, dado, 0, 0.002);
  f.face(s, u0, vm, -1, 0, -D / 2, D / 2, Y0, Y0 + 0.024, dado, 0, 0.002);
  // atrium floor, impluvium pool & 4 marble peristyle columns at the basin corners
  f.rbox(s, iu0 + 0.002, iv0 + 0.002, iu1 - 0.002, iv1 - 0.002, Y0, 0.004, wc(MOSAIC));
  const pw = Math.min(0.09, iW * 0.32), pd = Math.min(0.07, iD * 0.32);
  f.rbox(s, ium - pw - 0.012, ivm - pd - 0.012, ium + pw + 0.012, ivm + pd + 0.012, Y0 + 0.004, 0.005, wc(P.marble[0]));
  f.rbox(c.g, ium - pw, ivm - pd, ium + pw, ivm + pd, Y0 + 0.004, 0.008, P.water, { e: lit > 0 ? 3.22 : 0 });
  if (!c.boarded) {
    detail(f, () => {
      for (const du of [-pw - 0.006, pw + 0.006]) {
        for (const dv of [-pd - 0.006, pd + 0.006]) {
          f.box(s, ium + du, Y0 + 0.009, ivm + dv, 0.01, H - 0.009, 0.01, wc(P.marble[0]));
        }
      }
      // Carved limestone lintel over the street fauces doorway
      f.box(s, um, Y0 + 0.068, v1 + 0.006, 0.056, 0.008, 0.01, wc(P.limestone[2]));
    });
  }
  // street front: door (fauces) and, on most lots, two tabernae with counters (steady oil-lamp glow)
  doorway(c, um, v1, 0, 1, 0.022, Y0, Y0 + 0.066, wc(P.door), 60);
  if (rnd(7) < 0.65) {
    const sw = Math.min(0.05, W * 0.12);
    for (const k of [-1, 1]) {
      const su = um + k * W * 0.3;
      if (lit > 0 && rnd(61 + k) < 0.3 + lit * 0.7) f.face(c.e, su, v1, 0, 1, -sw, sw, Y0, Y0 + 0.056, rgb('#5a4834'), 2.74, 0.004);
      else f.face(s, su, v1, 0, 1, -sw, sw, Y0, Y0 + 0.056, c.boarded ? BOARD : SHOP_DARK, 0, 0.004);
      if (!c.boarded) detail(f, () => f.rbox(s, su - sw, v1 + 0.004, su + sw, v1 + 0.018, Y0, 0.024, wc(shade(P.limestone[1], 0.95))));
    }
  }
  windowRows(f, u0, iv1, u1, v1, 0, [Y0 + H * 0.66], c.seed, { bays: 5, wFrac: 0.2, winH: 0.02, lit });
  windowRows(f, u0, v0, u1, v1, 1, [Y0 + H * 0.6], c.seed + 1, { bays: 3, wFrac: 0.2, winH: 0.022, lit });
  windowRows(f, u0, v0, u1, v1, 3, [Y0 + H * 0.6], c.seed + 2, { bays: 3, wFrac: 0.2, winH: 0.022, lit });
  if (!c.boarded && hu > 0.7) {
    f.tree(-hu + 0.04, hv - 0.04, 0.42, rnd(9), true);
    f.tree(hu - 0.04, hv - 0.04, 0.42, rnd(10), true);
  }
}

/** Greek whitewashed cube house: a main cube, a lower kitchen cube with an outside stair to the roof terrace, a courtyard. */
export function buildGreekHouse(lot: Lot): void {
  const c = ctx(lot);
  const { f, s, hu, hv, wc, rnd, lit } = c;
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#dcc9a0')));
  const white = wc(pick(WHITEWASH, rnd(1)));
  const accent = wc(pick(AEGEAN, rnd(2)));
  const terrace = wc(rgb('#d9a678'));
  const u0 = -hu + 0.07, u1 = hu - 0.11, v0 = -hv + 0.07, v1 = hv - 0.1;
  const flip = rnd(3) < 0.5;
  const W = u1 - u0, D = v1 - v0;
  // main cube on one side, lower cube on the other (mirrored per lot)
  const split = W * (0.56 + rnd(4) * 0.08);
  const two = lot.level >= 2 || rnd(5) < 0.4;
  const H1 = FLOOR_H * (two ? 2.0 : 1.2), H2 = FLOOR_H * 1.05;
  const mv1 = v0 + D * (0.58 + rnd(6) * 0.1);
  const mu0 = flip ? u1 - split : u0, mu1 = flip ? u1 : u0 + split;
  const su0 = flip ? u0 : mu1, su1 = flip ? mu1 : u1;
  const sv0 = v0 + 0.02, sv1 = mv1 - 0.03;
  f.rbox(s, mu0, v0, mu1, mv1, Y0, H1, white, { top: terrace });
  f.rbox(s, su0, sv0, su1, sv1, Y0, H2, shade(white, 0.98), { top: terrace });
  const t1 = Y0 + H1, t2 = Y0 + H2;
  parapet(f, mu0, v0, mu1, mv1, t1, 0.012, 0.006, white);
  parapet(f, su0, sv0, su1, sv1, t2, 0.012, 0.006, white);
  // upper room on a one-storey main cube
  if (!two && rnd(7) < 0.6) {
    const pu0 = mu0 + 0.03, pu1 = mu0 + (mu1 - mu0) * 0.6, pv0 = v0 + 0.03, pv1 = mv1 - 0.07;
    f.rbox(s, pu0, pv0, pu1, pv1, t1, FLOOR_H * 0.95, white, { top: terrace });
    parapet(f, pu0, pv0, pu1, pv1, t1 + FLOOR_H * 0.95, 0.01, 0.006, white);
    wins(c, pu0, pv0, pu1, pv1, [0], [t1 + 0.024], 1, 0.36, FLOOR_H * 0.42, 5);
  }
  const ys = two ? [Y0 + 0.024, Y0 + FLOOR_H + 0.024] : [Y0 + 0.03];
  windowRows(f, mu0, v0, mu1, mv1, 0, ys, c.seed, { bays: 2, wFrac: 0.36, winH: FLOOR_H * 0.42, lit });
  windowRows(f, mu0, v0, mu1, mv1, flip ? 1 : 3, ys, c.seed + 3, { bays: 2, wFrac: 0.3, winH: FLOOR_H * 0.42, lit });
  // blue door on the low cube, blue shutters band (near-only) on the main cube
  doorway(c, (su0 + su1) / 2, sv1, 0, 1, 0.017, Y0, Y0 + 0.062, accent, 70);
  // outside stair on the outer side of the low cube, rising toward the back
  const outer = flip ? -1 : 1;
  const edge = flip ? su0 : su1;
  const nSt = 4, sl = (sv1 - sv0 - 0.03) / nSt;
  for (let i = 0; i < nSt; i++) {
    const a = edge, b = edge + outer * 0.03;
    f.rbox(s, Math.min(a, b), sv1 - (i + 1) * sl, Math.max(a, b), sv1 - i * sl, Y0, (H2 * (i + 1)) / nSt, shade(white, 0.95));
  }
  // low courtyard wall along the street with a gate, an olive tree and bougainvillea
  const fv = hv - 0.045;
  stepStones(f, (su0 + su1) / 2, sv1 + 0.02, 0, fv - 0.02, 5, wc(rgb('#f1ead9')), 0.022);
  if (!c.boarded) {
    flowerPatch(f, -hu + 0.13, fv - 0.05, 0.055, wc(BLOOM), wc(LEAF));
    flowerPatch(f, hu - 0.13, fv - 0.05, 0.05, BLOOMS[0], wc(LEAF));
    for (const k of [-1, 1]) shrub(f, k * 0.085, fv - 0.035, 0.018, wc(P.hedge), 0.05);
  }
  f.rbox(s, -hu + 0.05, fv - 0.012, -0.06, fv, Y0, 0.036, white, { top: shade(white, 1.02) });
  f.rbox(s, 0.06, fv - 0.012, hu - 0.05, fv, Y0, 0.036, white, { top: shade(white, 1.02) });
  if (!c.boarded) {
    f.tree(flip ? hu * 0.5 : -hu * 0.5, (mv1 + fv) / 2, 0.38, rnd(8));
    f.dome(s, flip ? mu0 + 0.02 : mu1 - 0.02, Y0 + H1 * 0.55, mv1 + 0.012, 0.026, wc(BLOOM), 6, 2, 0.8);
    detail(f, () => {
      // pergola on the low roof terrace
      const pu0 = su0 + 0.02, pu1 = su1 - 0.02, pv0 = sv0 + 0.02, pv1 = sv1 - 0.03;
      if (pu1 - pu0 > 0.06) {
        for (const [pu, pv] of [[pu0, pv0], [pu1, pv0], [pu0, pv1], [pu1, pv1]]) f.box(s, pu, t2, pv, 0.006, 0.05, 0.006, wc(P.woodLight));
        for (let k = 0; k < 3; k++) f.rbox(s, pu0, pv0 + (k / 2) * (pv1 - pv0) - 0.003, pu1, pv0 + (k / 2) * (pv1 - pv0) + 0.003, t2 + 0.05, 0.004, wc(P.woodLight));
      }
      f.rbox(s, mu0 + 0.02, mv1, mu1 - 0.02, mv1 + 0.004, Y0 + 0.002, 0.004, accent);
      // Aegean-blue wooden shutters flanking the front windows + iron upper Juliet rail
      const bwM = (mu1 - mu0) / 2;
      const hwW = bwM * 0.18;
      for (const wy of ys) {
        for (let b = 0; b < 2; b++) {
          const cx = mu0 + (b + 0.5) * bwM;
          for (const sgn of [-1, 1]) {
            f.face(s, cx + sgn * (hwW + 0.009), mv1, 0, 1, -0.007, 0.007, wy, wy + FLOOR_H * 0.42, accent, 0, 0.007);
          }
        }
      }
      if (two) f.rbox(c.m, mu0 + 0.025, mv1 + 0.006, mu1 - 0.025, mv1 + 0.012, Y0 + FLOOR_H + 0.016, 0.005, P.steelDark);
    });
    pots(c, [[(su0 + su1) / 2 - 0.04, sv1 + 0.016], [(su0 + su1) / 2 + 0.04, sv1 + 0.016], [mu0 + 0.03, mv1 + 0.02]], Y0);
  }
}

/**
 * Mud-brick courtyard house (Egypt / Mesopotamia): a flat-roofed block with a reed shade canopy and a windcatcher on
 * the roof, a walled courtyard with a storeroom, a date palm, an oven and water jars.
 */
export function buildMudbrickHouse(lot: Lot): void {
  const c = ctx(lot);
  const { f, s, hu, hv, wc, rnd, lit } = c;
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#cdb98e')));
  const mud = wc(pick(MUDBRICK, rnd(1)));
  const plaster = wc(mix(mud, P.white, 0.35));
  const u0 = -hu + 0.05, u1 = hu - 0.05, v0 = -hv + 0.05, v1 = hv - 0.05;
  const flip = rnd(2) < 0.5;
  const W = u1 - u0, D = v1 - v0;
  const bw = W * (0.55 + rnd(3) * 0.1), bd = D * (0.48 + rnd(4) * 0.1);
  const bu0 = flip ? u1 - bw : u0, bu1 = flip ? u1 : u0 + bw, bv0 = v0, bv1 = v0 + bd;
  const two = lot.level >= 2 && rnd(5) < 0.6;
  const H = FLOOR_H * (two ? 2.0 : 1.3);
  f.rbox(s, bu0, bv0, bu1, bv1, Y0, H, mud, { top: plaster });
  const top = Y0 + H;
  parapet(f, bu0, bv0, bu1, bv1, top, 0.014, 0.008, mud);
  const ys = two ? [Y0 + 0.03, Y0 + FLOOR_H + 0.03] : [Y0 + H * 0.5];
  windowRows(f, bu0, bv0, bu1, bv1, 0, ys, c.seed, { bays: 3, wFrac: 0.22, winH: 0.024, lit });
  windowRows(f, bu0, bv0, bu1, bv1, flip ? 3 : 1, ys, c.seed + 1, { bays: 2, wFrac: 0.22, winH: 0.024, lit });
  doorway(c, bu0 + bw * (flip ? 0.7 : 0.3), bv1, 0, 1, 0.017, Y0, Y0 + 0.058, P.door, 80);
  // roof: reed shade canopy on posts over the back, windcatcher at the front corner
  const ca0 = bu0 + 0.03, ca1 = bu1 - 0.03, cv0 = bv0 + 0.03, cv1 = bv0 + bd * 0.5;
  for (const [pu, pv] of [[ca0, cv0], [ca1, cv0], [ca0, cv1], [ca1, cv1]]) f.box(s, pu, top, pv, 0.008, 0.046, 0.008, wc(P.wood));
  f.rbox(s, ca0 - 0.01, cv0 - 0.01, ca1 + 0.01, cv1 + 0.01, top + 0.046, 0.006, wc(REED));
  const wu = flip ? bu0 + 0.05 : bu1 - 0.05, wv = bv1 - 0.04;
  f.rbox(s, wu - 0.026, wv - 0.022, wu + 0.026, wv + 0.022, top, 0.07, mud, { top: plaster });
  f.face(s, wu, wv + 0.022, 0, 1, -0.016, 0.016, top + 0.034, top + 0.064, shade(mud, 0.45), 0, 0.003);
  // woven mats and a garden strip in the courtyard
  {
    const mu = flip ? u1 - W * 0.24 : u0 + W * 0.24;
    groundRect(f, mu - 0.06, bv1 + 0.035, mu + 0.06, bv1 + 0.1, wc(ROMAN_RED), 1);
    groundRect(f, mu - 0.045, bv1 + 0.05, mu + 0.045, bv1 + 0.085, wc(rgb('#e0b860')), 3);
    groundRect(f, mu - 0.02, bv1 + 0.06, mu + 0.02, bv1 + 0.075, wc(rgb('#2f7d7d')), 5);
    const gu = flip ? u0 + W * 0.62 : u1 - W * 0.62;
    if (!c.boarded) cropBed(f, gu - 0.09, v1 - 0.09, gu + 0.09, v1 - 0.025, wc(SOIL), wc(LEAF), 3);
  }
  // courtyard wall, storeroom and palm
  const wallH = 0.04;
  wallRing(f, u0, bv1 + 0.004, u1, v1, Y0, wallH, 0.012, mud, 0.1, flip ? u1 - W * 0.3 : u0 + W * 0.3, false);
  const rs0 = flip ? u0 + 0.012 : u1 - 0.012 - W * 0.26, rs1 = flip ? u0 + 0.012 + W * 0.26 : u1 - 0.012;
  if (v1 - bv1 > 0.2) {
    f.rbox(s, rs0, bv1 + 0.02, rs1, bv1 + 0.02 + (v1 - bv1) * 0.45, Y0, 0.05, shade(mud, 0.96), { top: plaster });
    doorway(c, (rs0 + rs1) / 2, bv1 + 0.02 + (v1 - bv1) * 0.45, 0, 1, 0.012, Y0, Y0 + 0.036, P.door, 81);
  }
  if (!c.boarded) {
    palm(c, flip ? u1 - W * 0.62 : u0 + W * 0.62, (bv1 + v1) / 2 + 0.02, Y0, 0.13 + rnd(6) * 0.05);
    if (hu > 0.7) palm(c, flip ? u0 + 0.08 : u1 - 0.08, hv - 0.12, Y0, 0.15);
    detail(f, () => f.dome(s, flip ? u1 - 0.05 : u0 + 0.05, Y0, v1 - 0.06, 0.024, wc(shade(mud, 0.85)), 7, 2, 1));
    pots(c, [[bu0 + bw * 0.5, bv1 + 0.02], [bu0 + bw * 0.5 + 0.022, bv1 + 0.02]], Y0);
  }
}

/* ------------------------------------------------------------------------------------------ */
/* Era 1–2 rows and blocks (townhouse / apartment)                                             */
/* ------------------------------------------------------------------------------------------ */
/**
 * Agglutinated mud-brick terrace (Çatalhöyük): flat-roofed cells packed wall to wall, entered through roof hatches
 * with ladders, here and there an open yard cell with an oven. Apartment lots stack the back rows higher.
 */
export function buildMudbrickTerrace(lot: Lot): void {
  const c = ctx(lot);
  const { f, s, hu, hv, wc, rnd } = c;
  const tall = lot.st === 'apartment';
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#bfa77c')));
  const u0 = -hu + 0.05, u1 = hu - 0.05, v0 = -hv + 0.05, v1 = hv - 0.06;
  const cols = Math.max(2, Math.min(6, Math.round((u1 - u0) / 0.17)));
  const rows = Math.max(2, Math.min(4, Math.round((v1 - v0) / (tall ? 0.24 : 0.28)) + (rnd(1) < 0.35 ? 1 : 0)));
  // a few cells carry an upper room (more of them on some lots)
  const upper = 0.1 + rnd(2) * 0.3;
  const cw = (u1 - u0) / cols, rh = (v1 - v0) / rows;
  let ladders = 0, yard = false;
  for (let j = 0; j < rows; j++) {
    for (let i = 0; i < cols; i++) {
      const k = j * cols + i;
      if (!yard && j === rows - 1 && rnd(100 + k) < 0.22) {
        yard = true;
        if (!c.boarded) detail(f, () => f.dome(s, u0 + (i + 0.5) * cw, Y0, v0 + (j + 0.5) * rh, 0.022, wc(shade(MUDBRICK[0], 0.8)), 7, 2, 1));
        continue;
      }
      const a0 = u0 + i * cw, a1 = a0 + cw, b0 = v0 + j * rh, b1 = b0 + rh;
      const h = FLOOR_H * (0.72 + rnd(200 + k) * 0.42 + (rnd(700 + k) < upper ? 0.78 : 0)) + (tall ? (rows - 1 - j) * FLOOR_H * 0.85 : 0);
      const wall = wc(pick(MUDBRICK, rnd(300 + k)));
      const top = Y0 + h;
      f.rbox(s, a0, b0, a1, b1, Y0, h, wall, { top: mix(wall, P.white, 0.25) });
      const hu0 = a0 + cw * 0.3, hv0 = b0 + rh * 0.35;
      glowFlat(c, hu0, hv0, hu0 + 0.04, hv0 + 0.03, top + 0.003, shade(wall, 0.4), 400 + k);
      if (ladders < 4 && !c.boarded && rnd(500 + k) < 0.6) {
        ladders++;
        detail(f, () => {
          for (const d of [0.008, 0.032]) f.box(s, hu0 + d, top - 0.01, hv0 + 0.015, 0.004, 0.06, 0.004, wc(P.wood));
          f.box(s, hu0 + 0.02, top + 0.03, hv0 + 0.015, 0.028, 0.004, 0.004, wc(P.wood));
        });
      }
      // a bright rug or drying fruit on some roofs
      if (rnd(800 + k) < 0.32) {
        const rug = wc(pick([ROMAN_RED, rgb('#2f7d7d'), rgb('#d9a23c'), rgb('#8a3f62')], rnd(820 + k)));
        groundRect(f, a0 + cw * 0.52, b0 + rh * 0.55, a0 + cw * 0.86, b0 + rh * 0.86, rug, 4, top);
      }
      // red ochre panel on some street-facing walls, a small vent window on others
      if (j === rows - 1) {
        if (rnd(600 + k) < 0.35) f.face(s, (a0 + a1) / 2, b1, 0, 1, -cw * 0.3, cw * 0.3, Y0 + h * 0.3, Y0 + h * 0.7, wc(ROMAN_RED), 0, 0.002);
        else windowRows(f, a0, b0, a1, b1, 0, [Y0 + h * 0.55], c.seed + k, { bays: 1, wFrac: 0.2, winH: 0.018, lit: c.lit });
      }
    }
  }
}

/** Wattle-and-daub cottage row: front-gabled thatched cottages side by side, each with its door, window and plot. */
export function buildCottageRow(lot: Lot): void {
  const c = ctx(lot);
  const { f, s, hu, hv, wc, rnd } = c;
  lawn(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(MEADOW));
  const u0 = -hu + 0.04, u1 = hu - 0.04, v0 = -hv + 0.08, v1 = hv - 0.16;
  const n = Math.max(2, Math.min(5, Math.round((u1 - u0) / 0.24)));
  const gap = 0.022, cw = (u1 - u0 - gap * (n - 1)) / n;
  // street-facing gables (saw-edge row) or side gables (one long ridge line), per lot
  const frontGables = rnd(1) < 0.6;
  for (let i = 0; i < n; i++) {
    const a0 = u0 + i * (cw + gap), a1 = a0 + cw;
    const daub = wc(pick(DAUB, rnd(10 + i)));
    const thatch = wc(shade(THATCH, 0.86 + rnd(20 + i) * 0.22));
    const h = 0.05 + rnd(30 + i) * 0.03;
    const dv = (rnd(40 + i) - 0.5) * 0.04;
    const b0 = v0 + Math.max(0, dv), b1 = v1 + Math.min(0, dv);
    f.rbox(s, a0, b0, a1, b1, Y0, h, daub);
    pitchedRoof(f, a0, b0, a1, b1, Y0 + h, (frontGables ? 0.09 : 0.07) + rnd(50 + i) * 0.05, thatch, { kind: frontGables ? 'gable' : 'hip', ridgeU: !frontGables, overhang: 0.009, gableWall: daub, trim: shade(thatch, 0.8) });
    const um = (a0 + a1) / 2;
    doorway(c, um - cw * 0.18, b1, 0, 1, 0.013, Y0, Y0 + Math.min(0.044, h * 0.85), P.door, 90 + i);
    windowRows(f, um, b0, a1, b1, 0, [Y0 + h * 0.4], c.seed + i, { bays: 1, wFrac: 0.4, winH: 0.018, lit: c.lit });
    // kitchen plot in front of every other cottage
    if (i % 2 === (rnd(60) < 0.5 ? 0 : 1) && hv - 0.04 - (b1 + 0.03) > 0.06) {
      f.rbox(s, a0 + 0.02, b1 + 0.04, a1 - 0.02, hv - 0.05, Y0, 0.005, wc(EARTH), { top: wc(shade(MEADOW, 0.8)) });
    }
  }
  // a path from every door to the lane, flowers under the windows
  for (let i = 0; i < n; i++) {
    const um = u0 + i * (cw + gap) + cw / 2;
    const b1 = v1 + Math.min(0, (rnd(40 + i) - 0.5) * 0.04);
    groundPath(f, um - cw * 0.18, b1, um - cw * 0.18, hv - 0.035, 0.032, wc(DIRT), 2);
    if (!c.boarded) flowerPatch(f, um + cw * 0.22, b1 + 0.022, 0.034, BLOOMS[(i + Math.floor(rnd(61) * 5)) % 5], wc(LEAF));
  }
  smoke(c, u0 + cw / 2, Y0 + 0.14, (v0 + v1) / 2, 2);
  wattle(c, -hu + 0.03, v1 + 0.02, hu - 0.03, hv - 0.03, 0.02, 0.1);
}

/**
 * Stepped adobe pueblo: two to four terraces stacked back from the street, roof beams (vigas) poking out, small
 * doors and windows, ladders between terraces and a beehive oven (horno) in front.
 */
export function buildPueblo(lot: Lot): void {
  const c = ctx(lot);
  const { f, s, hu, hv, wc, rnd, lit } = c;
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#c9ad84')));
  const adobe = wc(pick(ADOBE, rnd(1)));
  const u0 = -hu + MARGIN, u1 = hu - MARGIN, v0 = -hv + MARGIN, v1 = hv - MARGIN - 0.06;
  const tiers = Math.min(4, 2 + (lot.level >= 2 ? 1 : 0) + (rnd(2) < 0.35 ? 1 : 0));
  const step = (v1 - v0) / (tiers + 0.6);
  let y = Y0;
  let lu0 = u0, lu1 = u1;
  for (let t = 0; t < tiers; t++) {
    const tv1 = v1 - t * step;
    const tu0 = t === 0 ? u0 : lu0 + (rnd(10 + t) < 0.5 ? 0 : (lu1 - lu0) * 0.14);
    const tu1 = t === 0 ? u1 : lu1 - (rnd(20 + t) < 0.5 ? 0 : (lu1 - lu0) * 0.14);
    const h = FLOOR_H * (0.95 + rnd(30 + t) * 0.15);
    const col = shade(adobe, 1 - t * 0.025);
    f.rbox(s, tu0, v0, tu1, tv1, y, h, col, { top: shade(col, 1.08) });
    const top = y + h;
    // front parapet lip of this terrace (the next one sits behind it)
    f.rbox(s, tu0, tv1 - 0.008, tu1, tv1, top, 0.012, col, { top: shade(col, 1.04) });
    windowRows(f, tu0, v0, tu1, tv1, 0, [y + h * 0.42], c.seed + t, { bays: Math.max(2, Math.round((tu1 - tu0) / 0.14)), wFrac: 0.25, winH: h * 0.32, lit });
    if (t === 0) windowsAround(f, tu0, v0, tu1, tv1, [y + h * 0.42], c.seed + 9, { bays: 2, wFrac: 0.25, winH: h * 0.32, lit }, [1, 3]);
    const du = tu0 + (tu1 - tu0) * (0.25 + rnd(40 + t) * 0.5);
    doorway(c, du, tv1, 0, 1, 0.012, y + (t === 0 ? 0 : 0.002), y + h * 0.62, wc(P.door), 110 + t);
    if (!c.boarded) {
      detail(f, () => {
        // painted turquoise lintel and a string of red chiles beside each door
        f.face(s, du, tv1, 0, 1, -0.02, 0.02, y + h * 0.62, y + h * 0.7, wc(rgb('#2f9aa0')), 0, 0.006);
        f.face(s, du + 0.026, tv1, 0, 1, -0.005, 0.005, y + h * 0.28, y + h * 0.66, wc(rgb('#c2382c')), 0, 0.006);
      });
      const rug = wc(pick([ROMAN_RED, rgb('#2f7d7d'), rgb('#d9a23c')], rnd(60 + t)));
      groundRect(f, tu1 - 0.16, tv1 - step * 0.7, tu1 - 0.07, tv1 - step * 0.3, rug, 2, y + h);
    }
    if (!c.boarded) {
      detail(f, () => {
        // vigas: beam ends just under the roof line
        const nb = 4;
        for (let k = 0; k < nb; k++) f.box(s, tu0 + ((k + 0.5) / nb) * (tu1 - tu0), top - 0.016, tv1 + 0.008, 0.008, 0.008, 0.016, wc(P.wood));
        // ladder up to the next terrace
        if (t < tiers - 1) {
          const lu = tu0 + (tu1 - tu0) * (t % 2 === 0 ? 0.78 : 0.22);
          for (const d of [-0.012, 0.012]) f.box(s, lu + d, top, tv1 - step + 0.008, 0.004, h + 0.03, 0.004, wc(P.wood));
        }
      });
    }
    y = top;
    lu0 = tu0;
    lu1 = tu1;
  }
  groundPath(f, 0, v1 + 0.004, 0, hv - 0.025, 0.07, wc(rgb('#e3cfa6')));
  if (!c.boarded) for (const k of [-1, 1]) shrub(f, k * (hu - 0.09), hv - 0.07, 0.022, wc(rgb('#7f9a5a')));
  if (!c.boarded) f.dome(s, u0 + (u1 - u0) * (rnd(50) < 0.5 ? 0.18 : 0.82), Y0, hv - 0.06, 0.028, wc(shade(adobe, 0.9)), 7, 2, 1.05);
}

/**
 * Roman insula: brick-faced ground floor of tabernae (shop openings with counters, a few awnings), plastered upper
 * floors with small windows and a timber balcony, a tiled hip roof or (some lots) a flat roof terrace with pergola.
 */
export function buildInsula(lot: Lot): void {
  const c = ctx(lot);
  const { f, s, hu, hv, wc, rnd, lit } = c;
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(P.paving));
  const tall = lot.st === 'apartment';
  const floors = tall ? Math.min(5, 3 + (lot.level >= 2 ? 1 : 0) + (rnd(1) < 0.4 ? 1 : 0)) : 2 + (lot.level >= 3 || rnd(1) < 0.35 ? 1 : 0);
  const u0 = -hu + MARGIN, u1 = hu - MARGIN, v0 = -hv + MARGIN, v1 = hv - MARGIN - 0.03;
  const W = u1 - u0;
  const brick = wc(pick([rgb('#b25a40'), rgb('#a4473a'), rgb('#b8664a')], rnd(2)));
  const plaster = wc(tintCol(lot, pick([...P.oldTown, ...P.stucco], rnd(3)), 437, 0.7));
  const roof = wc(pick(P.oldTownRoof, rnd(4)));
  const gH = FLOOR_H * 1.15, uH = FLOOR_H * 0.98;
  const upN = floors - 1;
  f.rbox(s, u0, v0, u1, v1, Y0, gH, brick);
  f.rbox(s, u0, v0, u1, v1, Y0 + gH, uH * upN, plaster, { top: shade(plaster, 0.85) });
  const band = wc(P.limestone[1]);
  f.rbox(s, u0 - 0.004, v0 - 0.004, u1 + 0.004, v1 + 0.004, Y0 + gH - 0.004, 0.008, band);
  // tabernae: wide shop openings on the street front (warm when lit) with counters and some awnings
  const corner = cornerSide(lot);
  const n = Math.max(2, Math.round(W / 0.17));
  const bw = W / n;
  for (let i = 0; i < n; i++) {
    const um = u0 + (i + 0.5) * bw;
    const hw = bw * 0.36;
    if (i === Math.floor(n / 2) && n >= 3) {
      doorway(c, um, v1, 0, 1, Math.min(0.02, hw), Y0, Y0 + gH * 0.72, wc(P.door), 120);
      continue;
    }
    if (lit > 0 && rnd(130 + i) < 0.3 + lit * 0.7) f.face(c.e, um, v1, 0, 1, -hw, hw, Y0, Y0 + gH * 0.7, rgb('#5a4834'), 2.74, 0.004);
    else f.face(s, um, v1, 0, 1, -hw, hw, Y0, Y0 + gH * 0.7, c.boarded ? BOARD : SHOP_DARK, 0, 0.004);
    if (!c.boarded && rnd(140 + i) < 0.4) f.rbox(s, um - hw - 0.006, v1, um + hw + 0.006, v1 + 0.032, Y0 + gH * 0.78, 0.005, wc(pick(P.awnings, rnd(150 + i))));
    if (!c.boarded) detail(f, () => f.rbox(s, um - hw, v1 + 0.004, um + hw, v1 + 0.016, Y0, 0.022, wc(P.limestone[2])));
  }
  if (corner >= 0) {
    const side = corner;
    windowRows(f, u0, v0, u1, v1, side, [Y0 + 0.004], c.seed + 7, { bays: Math.max(2, Math.round((v1 - v0) / 0.17)), wFrac: 0.7, winH: gH * 0.66, lit, warm: true, noFloors: true });
  }
  // upper floors: small windows on all faces
  const ys: number[] = [];
  for (let k = 0; k < upN; k++) ys.push(Y0 + gH + k * uH + uH * 0.3);
  windowsAround(f, u0, v0, u1, v1, ys, c.seed, { bays: Math.max(2, Math.round(W / 0.1)), wFrac: 0.36, winH: uH * 0.42, lit });
  // timber balcony (maenianum) along the first upper floor
  const by = Y0 + gH + 0.004;
  f.rbox(s, u0 + 0.02, v1, u1 - 0.02, v1 + 0.03, by, 0.007, wc(P.wood));
  if (!c.boarded) {
    detail(f, () => {
      f.rbox(s, u0 + 0.02, v1 + 0.026, u1 - 0.02, v1 + 0.03, by + 0.007, 0.022, wc(shade(P.wood, 0.85)));
      for (let k = 0; k <= 4; k++) f.box(s, u0 + 0.025 + (k / 4) * (W - 0.05), by - 0.012, v1 + 0.016, 0.006, 0.012, 0.03, wc(P.timber));
    });
  }
  const top = Y0 + gH + uH * upN;
  if (rnd(5) < 0.3) {
    parapet(f, u0, v0, u1, v1, top, 0.014, 0.008, plaster);
    if (!c.boarded) {
      detail(f, () => {
        const pu0 = u0 + 0.04, pu1 = u0 + W * 0.55, pv0 = v0 + 0.04, pv1 = v1 - 0.04;
        for (const [pu, pv] of [[pu0, pv0], [pu1, pv0], [pu0, pv1], [pu1, pv1]]) f.box(s, pu, top, pv, 0.006, 0.045, 0.006, wc(P.woodLight));
        for (const pv of [pv0, pv1]) f.rbox(s, pu0 - 0.003, pv - 0.003, pu1 + 0.003, pv + 0.003, top + 0.045, 0.005, wc(P.woodLight));
        for (let k = 0; k < 4; k++) f.rbox(s, pu0 + (k / 3) * (pu1 - pu0) - 0.003, pv0, pu0 + (k / 3) * (pu1 - pu0) + 0.003, pv1, top + 0.05, 0.004, wc(P.woodLight));
      });
      groundRect(f, u0 + W * 0.62, v0 + 0.05, u1 - 0.04, (v0 + v1) / 2, wc(rgb('#b0785a')), 2, top);
      groundRect(f, u0 + W * 0.65, v0 + 0.07, u1 - 0.06, (v0 + v1) / 2 - 0.02, wc(rgb('#d2b28c')), 4, top);
      cropBed(f, u0 + W * 0.62, (v0 + v1) / 2 + 0.03, u1 - 0.1, v1 - 0.04, wc(SOIL), wc(LEAF), 3, top);
      f.dome(s, u1 - 0.06, top, v1 - 0.06, 0.03, wc(P.hedge), 6, 2, 0.8);
      pots(c, [[u1 - 0.05, v0 + 0.05], [u1 - 0.08, v0 + 0.05]], top);
    }
  } else {
    pitchedRoof(f, u0, v0, u1, v1, top, Math.min(0.1, (v1 - v0) * 0.2), roof, { kind: 'hip', overhang: 0.02, trim: wc(P.limestone[2]) });
  }
}

/** Greek row: whitewashed and pastel units of one or two storeys, flat roof terraces or tiled lean-tos, coloured doors. */
export function buildGreekRow(lot: Lot): void {
  const c = ctx(lot);
  const { f, s, hu, hv, wc, rnd, lit } = c;
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#d9cfb8')));
  const u0 = -hu + 0.03, u1 = hu - 0.03, v0 = -hv + MARGIN, v1 = hv - MARGIN - 0.05;
  const n = Math.max(2, Math.min(6, Math.round((u1 - u0) / 0.2)));
  const cw = (u1 - u0) / n;
  const pal = [...WHITEWASH, rgb('#f0d9a8'), rgb('#cfe0e6'), rgb('#efcfbf')];
  for (let i = 0; i < n; i++) {
    const a0 = u0 + i * cw, a1 = a0 + cw;
    const wall = wc(pick(pal, rnd(10 + i)));
    const fl = rnd(20 + i) < 0.45 ? 1 : 2;
    const h = FLOOR_H * (fl === 1 ? 1.2 : 2.05);
    const b1 = v1 - (rnd(30 + i) < 0.5 ? 0 : 0.012);
    f.rbox(s, a0, v0, a1, b1, Y0, h, wall, { top: wc(pick([rgb('#dcab7c'), rgb('#e6c99c'), rgb('#cf9668')], rnd(80 + i))) });
    const top = Y0 + h;
    if (rnd(40 + i) < 0.3) pitchedRoof(f, a0 + 0.005, v0, a1 - 0.005, b1, top, 0.045, wc(pick(P.oldTownRoof, rnd(50 + i))), { kind: 'gable', ridgeU: true, overhang: 0.004, gableWall: wall });
    else {
      parapet(f, a0 + 0.002, v0 + 0.002, a1 - 0.002, b1 - 0.002, top, 0.012, 0.006, wall);
      pots(c, [[a0 + cw * 0.3, b1 - 0.03]], top);
      if (!c.boarded && i % 2 === 0) groundRect(f, a0 + cw * 0.3, v0 + 0.06, a1 - cw * 0.3, v0 + (b1 - v0) * 0.3, wc(pick([rgb('#b5533c'), rgb('#d9a441'), rgb('#8a5f86')], rnd(85 + i))), 2, top);
    }
    const ys = fl === 1 ? [Y0 + 0.032] : [Y0 + 0.032, Y0 + FLOOR_H + 0.03];
    windowRows(f, a0 + cw * 0.4, v0, a1, b1, 0, ys, c.seed + i, { bays: 1, wFrac: 0.5, winH: FLOOR_H * 0.42, lit });
    const doorCol = wc(pick(AEGEAN, rnd(60 + i)));
    doorway(c, a0 + cw * 0.22, b1, 0, 1, Math.min(0.016, cw * 0.12), Y0, Y0 + 0.06, doorCol, 160 + i);
    if (!c.boarded) {
      detail(f, () => {
        const wMid = a0 + cw * 0.7;
        const hwW = cw * 0.15;
        for (const sgn of [-1, 1]) {
          f.face(s, wMid + sgn * (hwW + 0.007), b1, 0, 1, -0.006, 0.006, ys[ys.length - 1], ys[ys.length - 1] + FLOOR_H * 0.42, doorCol, 0, 0.007);
        }
      });
    }
  }
  if (!c.boarded) {
    f.dome(s, u0 + cw * (0.5 + Math.floor(rnd(70) * n)), Y0 + FLOOR_H * 0.9, v1 + 0.01, 0.026, wc(BLOOM), 6, 2, 0.8);
    for (let i = 0; i < n; i += 2) flowerPatch(f, u0 + (i + 0.72) * cw, v1 + 0.026, 0.03, BLOOMS[i % 5], wc(LEAF));
  }
}

/* ------------------------------------------------------------------------------------------ */
/* Villas                                                                                      */
/* ------------------------------------------------------------------------------------------ */
/** Chieftain's hall: a long timber hall under a steep thatch, porch, palisade with torch-lit gate, store hut, totem. */
export function buildChieftainHall(lot: Lot): void {
  const c = ctx(lot);
  const { f, s, hu, hv, wc, rnd } = c;
  lawn(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(P.lawnDark));
  const timber = wc(shade(P.timber, 1 + rnd(1) * 0.25));
  const thatch = wc(shade(THATCH, 0.88 + rnd(2) * 0.16));
  // palisade
  const pal = wc(shade(P.wood, 0.85));
  wallRing(f, -hu + 0.03, -hv + 0.03, hu - 0.03, hv - 0.03, Y0, 0.05, 0.01, pal, 0.12);
  const L = Math.min(2 * hu - 0.2, 1.3) * (0.82 + rnd(6) * 0.18), D = Math.min(0.32, 2 * hv * 0.36) * (0.85 + rnd(7) * 0.15);
  const u0 = -L / 2, u1 = L / 2, v0 = -hv + 0.1, v1 = v0 + D;
  f.rbox(s, u0 - 0.006, v0 - 0.006, u1 + 0.006, v1 + 0.006, Y0, 0.012, wc(pick(STONE, rnd(3))));
  const wy = Y0 + 0.012, wh = 0.06;
  f.rbox(s, u0, v0, u1, v1, wy, wh, timber);
  const ridge = pitchedRoof(f, u0, v0, u1, v1, wy + wh, D * 0.85, thatch, { kind: 'gable', ridgeU: true, overhang: 0.03, gableWall: timber, trim: shade(thatch, 0.78) });
  // porch on two posts over the door
  const pv1 = v1 + 0.05;
  for (const k of [-1, 1]) f.box(s, k * 0.04, wy, pv1 - 0.006, 0.01, wh * 0.9, 0.01, timber);
  f.gable(s, 0, wy + wh * 0.9, (v1 + pv1) / 2, 0.1, pv1 - v1, 0.04, thatch, false, 0.008);
  doorway(c, 0, v1, 0, 1, 0.022, wy, wy + wh * 0.8, P.door, 200);
  windowRows(f, u0, v0, u1, v1, 0, [wy + wh * 0.45], c.seed, { bays: Math.max(4, Math.round(L / 0.1)), wFrac: 0.16, winH: 0.014, lit: c.lit });
  smoke(c, u0 + L * 0.3, ridge, (v0 + v1) / 2);
  // gate to porch track, painted war shields along the wall, kale and barley plots
  groundPath(f, 0, v1 + 0.05, 0, hv - 0.035, 0.085, wc(DIRT), 2);
  if (!c.boarded) {
    detail(f, () => {
      const shields = [P.red, GOLD, AEGEAN[0], P.white];
      for (let k = 0; k < 4; k++) {
        const su = (k < 2 ? -1 : 1) * L * (k % 2 === 0 ? 0.42 : 0.24);
        f.face(s, su, v1, 0, 1, -0.012, 0.012, wy + 0.012, wy + 0.038, wc(shields[(k + Math.floor(rnd(11) * 4)) % 4]), 0, 0.006);
      }
    });
    const yv0 = v1 + 0.1;
    if (hv - 0.16 - yv0 > 0.06) {
      cropBed(f, -hu * 0.5, yv0, -0.09, hv - 0.16, wc(SOIL), wc(rgb('#c9b04a')), 3);
      flowerPatch(f, 0.13, yv0 + 0.03, 0.045, BLOOMS[Math.floor(rnd(12) * 5)], wc(LEAF));
    }
  }
  detail(f, () => {
    for (const pu of [u0 - 0.04, u1 + 0.04]) f.box(s, pu, ridge - 0.02, (v0 + v1) / 2, 0.008, 0.05, 0.008, timber);
  });
  // store hut and totem in the yard
  const side = rnd(4) < 0.5 ? -1 : 1;
  if (hv * 2 - D > 0.42 && rnd(8) < 0.65) hut(c, side * (hu - 0.16), hv - 0.17, Y0, 0.09, wc(pick(DAUB, rnd(5))), thatch, 201, false);
  if (hv * 2 - D > 0.42 && rnd(9) < 0.6) {
    f.cyl(s, -side * (hu - 0.14), Y0, hv - 0.14, 0.01, 0.12, timber, 6, 0.008);
    detail(f, () => {
      for (let k = 0; k < 3; k++) f.cyl(s, -side * (hu - 0.14), Y0 + 0.03 + k * 0.03, hv - 0.14, 0.0135, 0.008, [P.red, GOLD, AEGEAN[0]][k], 6);
    });
  }
  // torches at the gate (lit only)
  brazier(f, -0.075, hv - 0.06, Y0, 0.8, c.lit > 0);
  brazier(f, 0.075, hv - 0.06, Y0, 0.8, c.lit > 0);
}

/** Four-post granary: a small boarded store on stilts under a gabled thatch (or turf) roof. */
function granary(c: Ctx, u: number, v: number, roof: RGB): void {
  const { f, s, wc } = c;
  for (const [du, dv] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) f.box(s, u + du * 0.036, Y0, v + dv * 0.03, 0.009, 0.032, 0.009, wc(P.timber));
  f.rbox(s, u - 0.046, v - 0.04, u + 0.046, v + 0.04, Y0 + 0.032, 0.04, wc(P.wood), { top: wc(P.wood) });
  pitchedRoof(f, u - 0.046, v - 0.04, u + 0.046, v + 0.04, Y0 + 0.072, 0.05, roof, { kind: 'gable', ridgeU: true, overhang: 0.012, gableWall: wc(P.wood) });
}

/**
 * Great roundhouse (era 1 villa): a chief's double-ring house, a low outer ambulatory wall under one huge conical
 * thatch with a porch, four-post granaries and a paddock.
 */
export function buildGreatRoundhouse(lot: Lot): void {
  const c = ctx(lot);
  const { f, s, hu, hv, wc, rnd } = c;
  lawn(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(MEADOW));
  const m = Math.min(hu, hv);
  const R = m * (0.5 + rnd(1) * 0.08);
  const cu = (rnd(2) - 0.5) * Math.max(0, hu - R - 0.1), cv = -hv + 0.05 + R + 0.03;
  const daub = wc(pick(DAUB, rnd(3)));
  const thatch = wc(shade(THATCH, 0.86 + rnd(4) * 0.2));
  // outer ambulatory wall (low) and inner drum (taller, its top inside the cone)
  f.cyl(s, cu, Y0, cv, R, 0.03, daub, 14, R, shade(daub, 0.8));
  f.cyl(s, cu, Y0, cv, R * 0.62, 0.07, shade(daub, 0.94), 12, R * 0.62, shade(daub, 0.8));
  const H = 0.12 + R * 0.75;
  f.cyl(s, cu, Y0 + 0.022, cv, R + 0.03, H, thatch, 14, 0);
  // porch facing the street
  const pv0 = cv + R - 0.016, pv1 = cv + R + 0.032;
  f.rbox(s, cu - 0.034, pv0, cu + 0.034, pv1, Y0, 0.032, daub, { top: shade(daub, 0.8) });
  f.gable(s, cu, Y0 + 0.032, (pv0 + pv1) / 2, 0.068, pv1 - pv0, 0.03, thatch, false, 0.008);
  doorway(c, cu, pv1, 0, 1, 0.016, Y0, Y0 + 0.028, P.door, 205);
  smoke(c, cu, Y0 + 0.022 + H, cv);
  // granaries and paddock in the front yard
  const ng = rnd(5) < 0.5 ? 1 : 2;
  const gy = Math.min(hv - 0.08, pv1 + 0.1);
  if (gy + 0.05 < hv - 0.02) {
    granary(c, -hu + 0.1, gy, thatch);
    if (ng === 2) granary(c, hu - 0.1, gy, wc(TURF));
  }
  if (!c.boarded) {
    if (ng === 1) wattle(c, hu * 0.25, gy - 0.06, hu - 0.04, hv - 0.04, 0.022, 0);
    hearth(c, cu + R * 0.7, pv1 + 0.05);
  }
  brazier(f, cu + 0.06, pv1 + 0.01, Y0, 0.7, c.lit > 0);
  // track from the porch, a herb garden and flowers around the house
  groundPath(f, cu, pv1 + 0.004, cu, hv - 0.035, 0.07, wc(DIRT), 2);
  if (!c.boarded) {
    cropBed(f, -hu + 0.07, -hv + 0.07, cu - R - 0.02, -hv + 0.24, wc(SOIL), wc(LEAF), 3);
    for (let i = 0; i < 5; i++) {
      const a = Math.PI * (0.08 + i * 0.21);
      const su = cu + Math.cos(a) * (R + 0.075), sv = cv - Math.sin(a) * (R + 0.075) + R * 0.5;
      if (Math.abs(su) < hu - 0.06 && Math.abs(sv) < hv - 0.06) shrub(f, su, sv, 0.024, wc(shade(LEAF, 0.82 + (i % 3) * 0.16)));
    }
    flowerPatch(f, cu - 0.12, Math.min(hv - 0.09, pv1 + 0.05), 0.045, BLOOMS[Math.floor(rnd(13) * 5)], wc(LEAF));
  }
}

/** Ring-fort homestead (rath): a raised circular earthwork with a palisade, a great roundhouse and smaller huts. */
export function buildRingfort(lot: Lot): void {
  const c = ctx(lot);
  const { f, s, hu, hv, wc, rnd } = c;
  lawn(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(MEADOW));
  const R = Math.min(hu, hv) - 0.04;
  const bankH = 0.026;
  f.cyl(s, 0, Y0, 0, R, bankH, wc(EARTH), 16, R - 0.03, wc(rgb('#86a656')));
  const top = Y0 + bankH;
  ringWall(f, 0, 0, R - 0.034, top, 0.045, 16, wc(shade(P.woodLight, 1.04)), 0.5);
  for (const k of [-1, 1]) f.box(s, k * (R - 0.034) * Math.sin(Math.PI / 8), top, (R - 0.034) * Math.cos(Math.PI / 8), 0.014, 0.065, 0.014, wc(P.timber));
  // ramp from the gate down to the lot front
  f.rbox(s, -0.045, R - 0.04, 0.045, hv - 0.03, Y0, bankH - 0.003, wc(EARTH), { top: wc(TRAMPLED) });
  const big = R * 0.36;
  const daub = wc(pick(DAUB, rnd(1)));
  const thatch = wc(shade(THATCH, 0.88 + rnd(2) * 0.16));
  const apex = hut(c, (rnd(3) - 0.5) * R * 0.12, -R * 0.3, top, big, daub, thatch, 210);
  smoke(c, 0, apex, -R * 0.3);
  // the enclosure: trodden way in from the gate, a barley strip and a flower corner
  groundPath(f, 0, R - 0.05, 0, -R * 0.3 + big, 0.055, wc(DIRT), 1, top);
  if (!c.boarded) {
    cropBed(f, -R * 0.66, -R * 0.14, -R * 0.3, R * 0.12, wc(SOIL), wc(rgb('#d2b64c')), 4, top);
    flowerPatch(f, R * 0.56, -R * 0.1, R * 0.11, BLOOMS[Math.floor(rnd(14) * 5)], wc(LEAF), top);
  }
  const n = rnd(4) < 0.5 ? 1 : 2;
  for (let i = 0; i < n; i++) {
    const r2 = R * 0.17;
    hut(c, (i === 0 ? 1 : -1) * (rnd(5) < 0.5 ? 1 : -1) * R * 0.52, R * 0.3, top, r2, wc(shade(daub, 0.95)), wc(shade(thatch, 0.95)), 211 + i, false);
  }
  if (!c.boarded) {
    detail(f, () => {
      // a couple of cattle in the enclosure
      for (let i = 0; i < 2; i++) {
        const u = (i === 0 ? -0.18 : 0.18) * R, v = R * (0.58 + i * 0.05);
        f.ellipsoid(s, u, top + 0.02, v, 0.022, 0.014, 0.012, wc(i ? rgb('#5a3d2a') : rgb('#7a5a3c')), 6, 3);
      }
    });
  }
}

/** Crannog: a round timber island in a pond with a palisade and a roundhouse, reached by a causeway; reeds and canoe. */
export function buildCrannog(lot: Lot): void {
  const c = ctx(lot);
  const { f, s, hu, hv, wc, rnd } = c;
  lawn(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(mix(MEADOW, REED, 0.25)));
  const Rw = Math.min(hu, hv) - 0.05;
  const pv = -0.04;
  f.cyl(c.g, 0, Y0, pv, Rw, 0.006, P.water, 16);
  const Ri = Rw * 0.58;
  f.cyl(s, 0, 0.004, pv, Ri, 0.022, wc(PLANK), 12, Ri, wc(rgb('#8f7a55')));
  const ty = 0.026;
  ringWall(f, 0, pv, Ri - 0.012, ty, 0.03, 12, wc(shade(P.wood, 0.85)), 0.7);
  const apex = hut(c, 0, pv - Ri * 0.12, ty, Ri * 0.55, wc(pick(DAUB, rnd(1))), wc(shade(THATCH, 0.9 + rnd(2) * 0.12)), 220);
  smoke(c, 0, apex, pv - Ri * 0.12);
  // causeway to the front of the lot
  f.rbox(s, -0.022, pv + Ri - 0.02, 0.022, hv - 0.03, 0.006, 0.014, wc(shade(PLANK, 0.9)));
  if (!c.boarded) {
    detail(f, () => {
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2 + 0.3;
        f.box(s, Math.cos(a) * (Rw - 0.012), Y0, pv + Math.sin(a) * (Rw - 0.012), 0.012, 0.026, 0.012, wc(rgb('#8a9a4a')));
      }
      f.ellipsoid(s, Rw * 0.62, Y0 + 0.008, pv + Rw * 0.3, 0.05, 0.007, 0.012, wc(shade(P.wood, 0.8)), 6, 3);
      // lily pads with the odd white bloom
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2 + 0.9;
        const lu = Math.cos(a) * Rw * 0.78, lv = pv + Math.sin(a) * Rw * 0.78;
        f.flat(s, lu - 0.016, lv - 0.012, lu + 0.016, lv + 0.012, Y0 + 0.0075, wc(rgb('#4f9a48')));
        if (i % 2 === 0) f.flat(s, lu - 0.005, lv - 0.004, lu + 0.005, lv + 0.004, Y0 + 0.009, wc(P.white));
      }
      for (const k of [-1, 1]) shrub(f, k * (hu - 0.09), hv - 0.1, 0.028, wc(shade(REED, 0.9)), 0.07);
    });
    brazier(f, 0.04, hv - 0.06, Y0, 0.7, c.lit > 0);
  }
}

/** Villa rustica: tiled main house behind a colonnaded portico, a farm wing, formal garden with basin and cypresses. */
export function buildVillaRustica(lot: Lot): void {
  const c = ctx(lot);
  const { f, s, hu, hv, wc, rnd, lit } = c;
  lawn(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(P.lawnDark));
  const wall = wc(pick(DOMUS_WALLS, rnd(1)));
  const roof = wc(pick(P.oldTownRoof, rnd(2)));
  const stone = wc(P.limestone[1]);
  const u0 = -hu + 0.08, u1 = hu - 0.08, v0 = -hv + 0.08;
  const vM = v0 + Math.min(0.26, (2 * hv) * 0.32);
  const fl = lot.level >= 2 ? 2 : 1;
  const H = FLOOR_H * (fl === 2 ? 1.9 : 1.2);
  f.rbox(s, u0, v0, u1, vM, Y0, H, wall);
  pitchedRoof(f, u0, v0, u1, vM, Y0 + H, 0.075, roof, { kind: 'hip', overhang: 0.02, trim: stone });
  const ys = fl === 2 ? [Y0 + 0.03, Y0 + FLOOR_H + 0.03] : [Y0 + 0.035];
  windowsAround(f, u0, v0, u1, vM, ys, c.seed, { bays: 2 * Math.max(2, Math.round((u1 - u0) / 0.24)), wFrac: 0.3, winH: FLOOR_H * 0.42, lit }, [0, 1, 3]);
  // portico: stylobate, columns and a tiled lean-to slab
  const pu0 = u0 + 0.02, pu1 = u1 - 0.02, pd = 0.05;
  f.rbox(s, pu0 - 0.006, vM, pu1 + 0.006, vM + pd + 0.008, Y0, 0.012, stone, { top: shade(stone, 1.05) });
  const nc = Math.max(4, Math.round((pu1 - pu0) / 0.1));
  const colH = FLOOR_H * 0.86;
  for (let i = 0; i < nc; i++) f.cyl(s, pu0 + 0.01 + (i / (nc - 1)) * (pu1 - pu0 - 0.02), Y0 + 0.012, vM + pd - 0.006, 0.008, colH, wc(P.white), 6);
  const py = Y0 + 0.012 + colH;
  quadUp(f, s, [pu0 - 0.008, py + 0.018, vM], [pu1 + 0.008, py + 0.018, vM], [pu1 + 0.008, py, vM + pd + 0.01], [pu0 - 0.008, py, vM + pd + 0.01], roof);
  f.face(s, (pu0 + pu1) / 2, vM + pd + 0.01, 0, 1, -(pu1 - pu0) / 2 - 0.008, (pu1 - pu0) / 2 + 0.008, py - 0.008, py, stone);
  doorway(c, (u0 + u1) / 2, vM, 0, 1, 0.02, Y0, Y0 + 0.07, wc(P.door), 230);
  // farm wing (pars rustica) on one side of the garden
  const flip = rnd(3) < 0.5;
  const ww = Math.min(0.2, (u1 - u0) * 0.28);
  const wu0 = flip ? u1 - ww : u0, wu1 = flip ? u1 : u0 + ww;
  const wv0 = vM + pd + 0.06, wv1 = hv - 0.06;
  if (wv1 - wv0 > 0.12) {
    f.rbox(s, wu0, wv0, wu1, wv1, Y0, FLOOR_H * 0.9, wc(shade(wall, 0.9)));
    pitchedRoof(f, wu0, wv0, wu1, wv1, Y0 + FLOOR_H * 0.9, 0.06, roof, { kind: 'gable', ridgeU: false, overhang: 0.014, gableWall: wc(shade(wall, 0.9)) });
    f.face(s, flip ? wu0 : wu1, (wv0 + wv1) / 2, flip ? -1 : 1, 0, -0.03, 0.03, Y0, Y0 + 0.06, c.boarded ? BOARD : wc(P.wood), 0, 0.004);
  }
  // garden: gravel cross path, box hedges, basin, cypresses
  const gu0 = flip ? u0 : wu1 + 0.04, gu1 = flip ? wu0 - 0.04 : u1;
  const gv0 = vM + pd + 0.04, gv1 = hv - 0.05;
  if (gu1 - gu0 > 0.16 && gv1 - gv0 > 0.12) {
    const gm = (gu0 + gu1) / 2, gvm = (gv0 + gv1) / 2;
    f.rbox(s, gm - 0.02, gv0, gm + 0.02, gv1, Y0, 0.004, wc(P.gravel));
    for (const k of [-1, 1]) f.rbox(s, k < 0 ? gu0 : gm + 0.03, gv0 + 0.01, k < 0 ? gm - 0.03 : gu1, gv0 + 0.03, Y0, 0.022, wc(shade(P.hedge, 0.9)), { top: wc(P.hedge) });
    f.cyl(s, gm, Y0 + 0.004, gvm + 0.02, 0.038, 0.012, stone, 10, 0.038, stone);
    f.cyl(c.g, gm, Y0 + 0.004, gvm + 0.02, 0.03, 0.0155, P.water, 10);
    if (!c.boarded) {
      for (const [k, b] of [[-1, 2], [1, 4]] as const) flowerPatch(f, gm + k * (gu1 - gu0) * 0.25, gvm + 0.03, 0.045, BLOOMS[b], wc(P.hedge));
      f.tree(gu0 + 0.03, gv1 - 0.03, 0.4, rnd(4), true);
      f.tree(gu1 - 0.03, gv1 - 0.03, 0.4, rnd(5), true);
    }
  }
}

/** Greek pyrgos farm: a tall square stone tower with a flat roof, a walled whitewashed yard with a low range, olive trees. */
export function buildPyrgos(lot: Lot): void {
  const c = ctx(lot);
  const { f, s, hu, hv, wc, rnd, lit } = c;
  lawn(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#9aa45a')));
  const stone = wc(pick([rgb('#c9bea4'), rgb('#bfb398'), rgb('#d4c8ad')], rnd(1)));
  const white = wc(pick(WHITEWASH, rnd(2)));
  const flip = rnd(3) < 0.5;
  const tw = Math.min(0.26, Math.min(hu, hv) * 0.52);
  const tu0 = flip ? hu - 0.08 - tw : -hu + 0.08, tu1 = tu0 + tw;
  const tv0 = -hv + 0.08, tv1 = tv0 + tw;
  const floors = 3 + (rnd(4) < 0.35 ? 1 : 0);
  const fh = FLOOR_H * 0.95;
  const H = floors * fh;
  f.rbox(s, tu0, tv0, tu1, tv1, Y0, H, stone, { top: wc(rgb('#d39b6e')) });
  const ys: number[] = [];
  for (let k = 1; k < floors; k++) ys.push(Y0 + k * fh + fh * 0.3);
  windowsAround(f, tu0, tv0, tu1, tv1, ys, c.seed, { bays: 2, wFrac: 0.26, winH: fh * 0.4, lit });
  parapet(f, tu0, tv0, tu1, tv1, Y0 + H, 0.016, 0.008, stone);
  doorway(c, (tu0 + tu1) / 2, tv1, 0, 1, 0.016, Y0, Y0 + 0.058, wc(P.door), 240);
  // walled yard and a low whitewashed range along the back
  const yu0 = -hu + 0.05, yu1 = hu - 0.05, yv1 = hv - 0.05;
  wallRing(f, yu0, tv1 + 0.004, yu1, yv1, Y0, 0.034, 0.012, white, 0.1, 0, false);
  const ru0 = flip ? yu0 + 0.02 : tu1 + 0.03, ru1 = flip ? tu0 - 0.03 : yu1 - 0.02;
  if (ru1 - ru0 > 0.12) {
    f.rbox(s, ru0, tv0, ru1, tv0 + Math.min(0.18, tw * 0.75), Y0, FLOOR_H * 0.95, white);
    pitchedRoof(f, ru0, tv0, ru1, tv0 + Math.min(0.18, tw * 0.75), Y0 + FLOOR_H * 0.95, 0.045, wc(pick(P.oldTownRoof, rnd(5))), { kind: 'gable', ridgeU: true, overhang: 0.012, gableWall: white });
    windowRows(f, ru0, tv0, ru1, tv0 + Math.min(0.18, tw * 0.75), 0, [Y0 + 0.03], c.seed + 3, { bays: 3, wFrac: 0.3, winH: FLOOR_H * 0.4, lit });
  }
  // vine rows across the yard, flagged way to the tower door
  stepStones(f, (tu0 + tu1) / 2, tv1 + 0.02, 0, yv1 - 0.03, 6, wc(rgb('#e6dbc0')), 0.02);
  if (!c.boarded) {
    const vu = flip ? -1 : 1;
    cropBed(f, vu > 0 ? 0.07 : -hu + 0.1, tv1 + 0.04, vu > 0 ? hu - 0.1 : -0.07, tv1 + 0.16, wc(SOIL), wc(rgb('#6e9a3c')), 3);
    flowerPatch(f, flip ? hu - 0.12 : -hu + 0.12, yv1 - 0.06, 0.04, BLOOMS[2], wc(LEAF));
  }
  // threshing floor and olives
  f.cyl(s, flip ? -hu * 0.4 : hu * 0.4, Y0, hv * 0.45, 0.075, 0.004, wc(rgb('#d8ccb0')), 12);
  if (!c.boarded) {
    f.tree(flip ? hu * 0.45 : -hu * 0.45, hv * 0.4, 0.36, rnd(6));
    if (hu > 0.7) f.tree(0, hv * 0.55, 0.36, rnd(7));
  }
}

/**
 * Nile estate: a plastered house on a platform with a columned roof loggia and windcatchers, a walled garden with a
 * T-shaped pool and date palms, pylon-like gate piers.
 */
export function buildNileVilla(lot: Lot): void {
  const c = ctx(lot);
  const { f, s, hu, hv, wc, rnd, lit } = c;
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#cdb98e')));
  const mud = wc(pick(MUDBRICK, rnd(1)));
  const plaster = wc(mix(pick(WHITEWASH, rnd(2)), mud, 0.2));
  const u0 = -hu + 0.08, u1 = hu - 0.08, v0 = -hv + 0.07;
  const v1 = v0 + Math.min(0.3, 2 * hv * 0.34);
  f.rbox(s, u0 - 0.01, v0 - 0.01, u1 + 0.01, v1 + 0.02, Y0, 0.016, wc(shade(mud, 0.9)), { top: wc(P.limestone[2]) });
  const y1 = Y0 + 0.016;
  const H = FLOOR_H * 1.4;
  f.rbox(s, u0, v0, u1, v1, y1, H, plaster, { top: wc(P.limestone[0]) });
  const top = y1 + H;
  parapet(f, u0, v0, u1, v1, top, 0.012, 0.008, plaster);
  windowsAround(f, u0, v0, u1, v1, [y1 + H * 0.4], c.seed, { bays: 2 * Math.max(2, Math.round((u1 - u0) / 0.24)), wFrac: 0.24, winH: H * 0.3, lit }, [0, 1, 3]);
  doorway(c, (u0 + u1) / 2, v1, 0, 1, 0.02, y1, y1 + H * 0.64, wc(P.door), 250);
  // roof loggia: painted lotus columns carrying a flat canopy over the front half
  const la0 = u0 + 0.04, la1 = u1 - 0.04, lv0 = (v0 + v1) / 2, lv1 = v1 - 0.03;
  const nc = Math.max(3, Math.round((la1 - la0) / 0.12));
  for (let i = 0; i < nc; i++) {
    const cu = la0 + (i / (nc - 1)) * (la1 - la0);
    f.cyl(s, cu, top, lv1, 0.008, 0.052, wc(P.white), 6);
    f.cyl(s, cu, top + 0.052, lv1, 0.012, 0.008, wc(rgb('#3f8a6a')), 6, 0.014);
  }
  f.rbox(s, la0 - 0.012, lv0, la1 + 0.012, lv1 + 0.014, top + 0.06, 0.008, plaster, { top: wc(shade(plaster, 0.92)) });
  for (const wu of [u0 + 0.05, u1 - 0.05]) {
    f.rbox(s, wu - 0.022, v0 + 0.03, wu + 0.022, v0 + 0.07, top, 0.075, plaster);
    f.face(s, wu, v0 + 0.07, 0, 1, -0.013, 0.013, top + 0.04, top + 0.07, shade(mud, 0.45), 0, 0.003);
  }
  // garden: gate piers, T pool, palms
  const gv0 = v1 + 0.05, gv1 = hv - 0.06;
  for (const k of [-1, 1]) f.rbox(s, k * 0.06 - 0.025, hv - 0.06, k * 0.06 + 0.025, hv - 0.03, Y0, 0.07, wc(shade(mud, 1.05)), { top: wc(P.limestone[2]) });
  if (gv1 - gv0 > 0.1) {
    const pw = Math.min(0.2, (u1 - u0) * 0.35);
    f.rbox(s, -pw - 0.01, gv0 - 0.01, pw + 0.01, gv0 + 0.05, Y0, 0.006, wc(P.limestone[1]));
    f.rbox(c.g, -pw, gv0, pw, gv0 + 0.04, Y0 + 0.002, 0.007, P.water);
    f.rbox(s, -0.03, gv0 + 0.05, 0.03, gv1, Y0, 0.006, wc(P.limestone[1]));
    f.rbox(c.g, -0.02, gv0 + 0.04, 0.02, gv1 - 0.01, Y0 + 0.002, 0.007, P.water);
    for (const k of [-1, 1]) {
      const a = k < 0 ? u0 + 0.02 : 0.07, b = k < 0 ? -0.07 : u1 - 0.02;
      groundRect(f, a, gv0 + 0.075, b, gv1 - 0.005, wc(rgb('#7f9e48')), 1);
      if (!c.boarded) {
        flowerPatch(f, a + (b - a) * 0.3, gv0 + 0.11, 0.035, BLOOMS[2], wc(LEAF));
        flowerPatch(f, a + (b - a) * 0.72, gv1 - 0.04, 0.035, BLOOMS[0], wc(LEAF));
      }
    }
    for (const k of [-1, 1]) groundRect(f, k * 0.11 - 0.011, gv0 + 0.012, k * 0.11 + 0.011, gv0 + 0.028, wc(rgb('#f0c8d8')), 1, Y0 + 0.009);
    if (!c.boarded) {
      palm(c, -pw - 0.06, (gv0 + gv1) / 2, Y0, 0.15 + rnd(3) * 0.04);
      palm(c, pw + 0.06, (gv0 + gv1) / 2 + 0.03, Y0, 0.14 + rnd(4) * 0.04);
      if (hu > 0.7) palm(c, u0, gv1 - 0.04, Y0, 0.17);
    }
  }
}

/**
 * Gatehouse manor (era 3): a stone hall range with tall windows and chimneys behind a curtain-walled court entered
 * through a crenellated gatehouse; a lower timber-framed side range and a well.
 */
export function buildGatehouseManor(lot: Lot): void {
  const c = ctx(lot);
  const { f, s, hu, hv, wc, rnd, lit } = c;
  const oldTown = lot.district === 'oldtown';
  lawn(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(P.lawnDark));
  const stone = wc(pick(STONE, rnd(1)));
  const roof = wc(oldTown ? pick(P.oldTownRoof, rnd(2)) : rnd(2) < 0.55 ? BLUE_SLATE : pick(P.oldTownRoof, rnd(3)));
  const u0 = -hu + 0.05, u1 = hu - 0.05, v0 = -hv + 0.05, v1 = hv - 0.05;
  const wallH = 0.05;
  wallRing(f, u0, v0, u1, v1, Y0, wallH, 0.014, shade(stone, 0.95), 0.12);
  // hall range along the back
  const hv0 = v0 + 0.014, hv1 = hv0 + Math.min(0.22, (v1 - v0) * 0.34);
  const hu0 = u0 + 0.014, hu1 = u1 - 0.014;
  const H = FLOOR_H * 2;
  f.rbox(s, hu0, hv0, hu1, hv1, Y0, H, stone);
  windowRows(f, hu0, hv0, hu1, hv1, 0, [Y0 + 0.03, Y0 + FLOOR_H + 0.022], c.seed, { bays: 2 * Math.max(2, Math.round((hu1 - hu0) / 0.24)), wFrac: 0.34, winH: FLOOR_H * 0.55, lit, mullion: wc(P.limestone[2]) });
  pitchedRoof(f, hu0, hv0, hu1, hv1, Y0 + H, 0.1, roof, { kind: 'gable', ridgeU: true, overhang: 0.016, gableWall: stone, dormers: 0 });
  chimneyStack(f, hu0 + 0.05, (hv0 + hv1) / 2, Y0 + H + 0.02, 0.1, shade(stone, 0.9), 0.034);
  chimneyStack(f, hu1 - 0.05, (hv0 + hv1) / 2, Y0 + H + 0.02, 0.1, shade(stone, 0.9), 0.034);
  doorway(c, (hu0 + hu1) / 2, hv1, 0, 1, 0.02, Y0, Y0 + 0.07, wc(P.door), 260);
  // timber-framed side range
  const flip = rnd(4) < 0.5;
  const sw = Math.min(0.16, (u1 - u0) * 0.24);
  const su0 = flip ? hu1 - sw : hu0, su1 = flip ? hu1 : hu0 + sw;
  const sv0 = hv1 + 0.004, sv1 = v1 - 0.12;
  if (sv1 - sv0 > 0.1) {
    const plaster = wc(pick(P.stucco, rnd(5)));
    f.rbox(s, su0, sv0, su1, sv1, Y0, FLOOR_H * 1.2, plaster);
    const inner = flip ? 3 : 1;
    windowRows(f, su0, sv0, su1, sv1, inner, [Y0 + 0.03], c.seed + 4, { bays: 2, wFrac: 0.35, winH: FLOOR_H * 0.45, lit });
    pitchedRoof(f, su0, sv0, su1, sv1, Y0 + FLOOR_H * 1.2, 0.07, roof, { kind: 'gable', ridgeU: false, overhang: 0.012, gableWall: plaster, trim: wc(P.timber) });
  }
  // gatehouse straddling the front wall
  const gw = 0.075, gd = 0.05, gH = 0.15 + rnd(6) * 0.04;
  f.rbox(s, -gw, v1 - gd - 0.01, gw, v1 + 0.004, Y0, gH, shade(stone, 1.03), { top: wc(P.flatRoof[0]) });
  f.face(s, 0, v1 + 0.004, 0, 1, -0.028, 0.028, Y0, Y0 + 0.07, c.boarded ? BOARD : rgb('#2b2622'), 0, 0.003);
  windowRows(f, -gw, v1 - gd - 0.01, gw, v1 + 0.004, 0, [Y0 + gH * 0.66], c.seed + 9, { bays: 2, wFrac: 0.3, winH: 0.02, lit });
  parapet(f, -gw, v1 - gd - 0.01, gw, v1 + 0.004, Y0 + gH, 0.012, 0.008, shade(stone, 1.03));
  detail(f, () => {
    for (let k = 0; k < 4; k++) f.box(s, -gw + 0.012 + (k / 3) * (2 * gw - 0.024), Y0 + gH + 0.012, v1 + 0.0, 0.014, 0.012, 0.008, shade(stone, 1.03));
    // Iron portcullis grille bars inside the gatehouse archway + half-timber vertical studs on side range
    for (const bx of [-0.015, 0, 0.015]) f.box(c.m, bx, Y0 + 0.022, v1 + 0.009, 0.004, 0.046, 0.004, P.steelDark);
    f.box(c.m, 0, Y0 + 0.038, v1 + 0.009, 0.044, 0.004, 0.004, P.steelDark);
    if (sv1 - sv0 > 0.1) {
      const innerEdge = flip ? su0 : su1;
      for (const fFrac of [0.22, 0.78]) {
        const tv = sv0 + fFrac * (sv1 - sv0);
        f.box(s, innerEdge + (flip ? -0.004 : 0.004), Y0 + 0.006, tv, 0.006, FLOOR_H * 1.15, 0.008, wc(P.timber));
      }
    }
  });
  if (!c.boarded) {
    brazier(f, -gw - 0.025, v1 + 0.016, Y0, 0.7, lit > 0);
    brazier(f, gw + 0.025, v1 + 0.016, Y0, 0.7, lit > 0);
  }
  // court: gravel and a well
  f.rbox(s, -0.04, hv1 + 0.004, 0.04, v1 - gd - 0.012, Y0, 0.004, wc(P.gravel));
  f.cyl(s, flip ? -hu * 0.35 : hu * 0.35, Y0, (hv1 + v1) / 2, 0.022, 0.024, stone, 8, 0.022, rgb('#2c3a44'));
  if (!c.boarded) {
    // kitchen garden on the open side of the court, roses by the hall door
    const g0 = flip ? u0 + 0.06 : 0.11, g1 = flip ? -0.11 : u1 - 0.06;
    cropBed(f, g0, v1 - 0.2, g1, v1 - 0.075, wc(SOIL), wc(LEAF), 3);
    for (const k of [-1, 1]) flowerPatch(f, k * 0.075, hv1 + 0.028, 0.03, BLOOMS[2], wc(LEAF));
  }
  if (!c.boarded && hu > 0.6) f.tree(flip ? -hu * 0.55 : hu * 0.55, v1 - 0.08, 0.4, rnd(7));
}

/** Moated house (era 3): a two-storey L-plan house on an island in a square moat, bridged from the front. */
export function buildMoatedHouse(lot: Lot): void {
  const c = ctx(lot);
  const { f, s, hu, hv, wc, rnd, lit } = c;
  lawn(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(P.lawn));
  const mu0 = -hu + 0.05, mu1 = hu - 0.05, mv0 = -hv + 0.05, mv1 = hv - 0.08;
  f.rbox(c.g, mu0, mv0, mu1, mv1, Y0, 0.003, P.water);
  const mw = Math.min(0.07, Math.min(hu, hv) * 0.14);
  const iu0 = mu0 + mw, iu1 = mu1 - mw, iv0 = mv0 + mw, iv1 = mv1 - mw;
  const isl = wc(P.lawnDark);
  f.rbox(s, iu0, iv0, iu1, iv1, Y0 + 0.003, 0.008, wc(rgb('#7a6a4a')), { top: isl });
  const y1 = Y0 + 0.011;
  const stone = wc(pick([...STONE, ...P.limestone], rnd(1)));
  const plaster = wc(pick(P.stucco, rnd(2)));
  const roof = wc(lot.district === 'oldtown' ? pick(P.oldTownRoof, rnd(3)) : pick(P.roofTiles, rnd(3)));
  const flip = rnd(4) < 0.5;
  const W = iu1 - iu0 - 0.04, D = iv1 - iv0 - 0.04;
  const a0 = iu0 + 0.02, b0 = iv0 + 0.02;
  const mainD = D * 0.45;
  // main range along the back + a wing on one side
  f.rbox(s, a0, b0, a0 + W, b0 + mainD, y1, FLOOR_H * 2, stone);
  const wingW = W * 0.36;
  const wu0 = flip ? a0 + W - wingW : a0, wu1 = flip ? a0 + W : a0 + wingW;
  f.rbox(s, wu0, b0 + mainD + 0.002, wu1, b0 + D, y1, FLOOR_H * 1.8, plaster);
  const topM = y1 + FLOOR_H * 2, topW = y1 + FLOOR_H * 1.8;
  windowsAround(f, a0, b0, a0 + W, b0 + mainD, [y1 + 0.028, y1 + FLOOR_H + 0.022], c.seed, { bays: Math.max(3, Math.round(W / 0.12)), wFrac: 0.34, winH: FLOOR_H * 0.5, lit, mullion: wc(P.limestone[2]) }, [0, flip ? 3 : 1]);
  windowsAround(f, wu0, b0 + mainD + 0.002, wu1, b0 + D, [y1 + 0.028, y1 + FLOOR_H + 0.022], c.seed + 2, { bays: 2, wFrac: 0.34, winH: FLOOR_H * 0.5, lit }, [0, flip ? 3 : 1]);
  pitchedRoof(f, a0, b0, a0 + W, b0 + mainD, topM, 0.09, roof, { kind: 'gable', ridgeU: true, overhang: 0.014, gableWall: stone, chimney: { u: flip ? a0 + 0.05 : a0 + W - 0.05, v: b0 + mainD / 2, col: wc(P.bricks[0]) } });
  pitchedRoof(f, wu0, b0 + mainD + 0.002, wu1, b0 + D, topW, 0.08, roof, { kind: 'gable', ridgeU: false, overhang: 0.012, gableWall: plaster, trim: wc(P.timber) });
  doorway(c, flip ? a0 + (W - wingW) / 2 : a0 + wingW + (W - wingW) / 2, b0 + mainD, 0, 1, 0.018, y1, y1 + 0.064, wc(P.door), 270);
  // bridge over the moat to the front
  const bu = flip ? (a0 + a0 + W - wingW) / 2 : (a0 + wingW + a0 + W) / 2;
  f.rbox(s, bu - 0.03, iv1 - 0.01, bu + 0.03, hv - 0.03, Y0, 0.014, wc(PLANK), { top: wc(shade(PLANK, 1.1)) });
  // gravel walk to the door, rose beds and lilies on the moat
  groundRect(f, bu - 0.026, b0 + mainD + 0.012, bu + 0.026, iv1 - 0.008, wc(P.gravel), 1, y1);
  if (!c.boarded) {
    const fu = flip ? bu - 0.085 : bu + 0.085;
    flowerPatch(f, fu, iv1 - 0.05, 0.04, BLOOMS[2], wc(P.hedge), y1);
    for (const k of [-1, 1]) {
      groundRect(f, k * (hu - 0.09) - 0.015, mv1 - mw * 0.75, k * (hu - 0.09) + 0.015, mv1 - mw * 0.3, wc(rgb('#4f9a48')), 1, Y0 + 0.003);
    }
    detail(f, () => {
      for (const k of [-1, 1]) f.rbox(s, bu + k * 0.027 - 0.003, iv1 - 0.01, bu + k * 0.027 + 0.003, mv1 + 0.01, Y0 + 0.014, 0.018, wc(P.timber));
    });
    if (hv > 0.7 || hu > 0.7) f.tree(mu0 + 0.01, hv - 0.05, 0.42, rnd(5));
  }
}

/** Tower house (era 3): a tall harled tower with crenellated parapet, corbelled bartizans, a cap-house, a barmkin yard. */
export function buildTowerHouse(lot: Lot): void {
  const c = ctx(lot);
  const { f, s, hu, hv, wc, rnd, lit } = c;
  lawn(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(P.lawnDark));
  const harl = wc(pick([rgb('#d9d1bf'), rgb('#cfc6b2'), rgb('#bdb6a6'), rgb('#e0cfb0')], rnd(1)));
  const stone = wc(pick(STONE, rnd(2)));
  const roof = wc(BLUE_SLATE);
  const flip = rnd(3) < 0.5;
  const tw = Math.min(0.26, Math.min(hu, hv) * 0.5), td = tw * 0.85;
  const tu0 = flip ? hu - 0.08 - tw : -hu + 0.08, tu1 = tu0 + tw, tv0 = -hv + 0.08, tv1 = tv0 + td;
  const floors = 4 + (rnd(4) < 0.4 ? 1 : 0);
  const H = floors * FLOOR_H * 0.92;
  f.rbox(s, tu0, tv0, tu1, tv1, Y0, H, harl, { top: wc(P.flatRoof[2]) });
  const ys: number[] = [];
  for (let k = 1; k < floors; k++) ys.push(Y0 + k * FLOOR_H * 0.92 + 0.02);
  windowsAround(f, tu0, tv0, tu1, tv1, ys, c.seed, { bays: 2, wFrac: 0.24, winH: FLOOR_H * 0.4, lit });
  doorway(c, (tu0 + tu1) / 2, tv1, 0, 1, 0.014, Y0, Y0 + 0.055, wc(P.door), 280);
  const top = Y0 + H;
  f.rbox(s, tu0 - 0.008, tv0 - 0.008, tu1 + 0.008, tv1 + 0.008, top - 0.012, 0.01, stone);
  parapet(f, tu0 - 0.008, tv0 - 0.008, tu1 + 0.008, tv1 + 0.008, top, 0.02, 0.008, stone);
  detail(f, () => {
    for (let k = 0; k < 4; k++) {
      const t = tu0 + 0.01 + (k / 3) * (tw - 0.02);
      f.box(s, t, top + 0.02, tv1 + 0.004, 0.014, 0.012, 0.008, stone);
      f.box(s, t, top + 0.02, tv0 - 0.004, 0.014, 0.012, 0.008, stone);
    }
  });
  // bartizans on the two front corners, cap-house on the roof
  for (const bu of [tu0, tu1]) {
    f.cyl(s, bu, top - 0.05, tv1, 0.022, 0.066, harl, 8, 0.022, shade(harl, 0.85));
    f.cyl(s, bu, top + 0.016, tv1, 0.026, 0.06, roof, 8, 0);
  }
  const cu0 = tu0 + tw * 0.25, cu1 = tu0 + tw * 0.7, cv0 = tv0 + 0.02, cv1 = tv0 + td * 0.55;
  f.rbox(s, cu0, cv0, cu1, cv1, top, 0.05, harl);
  pitchedRoof(f, cu0, cv0, cu1, cv1, top + 0.05, 0.05, roof, { kind: 'gable', ridgeU: true, overhang: 0.008, gableWall: harl });
  chimneyStack(f, (cu0 + cu1) / 2, cv1 + 0.02, top, 0.08, stone, 0.03);
  // barmkin wall and a lean-to range in the yard
  const yu0 = -hu + 0.05, yu1 = hu - 0.05;
  wallRing(f, yu0, tv1 + 0.004, yu1, hv - 0.05, Y0, 0.045, 0.014, stone, 0.1, 0, false);
  const lu0 = flip ? yu0 + 0.014 : tu1 + 0.03, lu1 = flip ? tu0 - 0.03 : yu1 - 0.014;
  if (lu1 - lu0 > 0.1) {
    f.rbox(s, lu0, tv0, lu1, tv0 + td * 0.7, Y0, FLOOR_H * 0.9, stone);
    pitchedRoof(f, lu0, tv0, lu1, tv0 + td * 0.7, Y0 + FLOOR_H * 0.9, 0.05, roof, { kind: 'gable', ridgeU: true, overhang: 0.01, gableWall: stone });
  }
  // barmkin garden: flagged way to the door and two beds
  stepStones(f, (tu0 + tu1) / 2, tv1 + 0.025, 0, hv - 0.08, 5, wc(rgb('#cfc4ac')), 0.02);
  if (!c.boarded) {
    const g0 = flip ? -hu + 0.1 : 0.07, g1 = flip ? -0.07 : hu - 0.1;
    cropBed(f, g0, hv * 0.05, g1, hv * 0.28, wc(SOIL), wc(LEAF), 3);
    flowerPatch(f, flip ? hu * 0.55 : -hu * 0.55, hv * 0.55, 0.05, BLOOMS[Math.floor(rnd(8) * 5)], wc(P.hedge));
  }
  if (!c.boarded && hv > 0.4) f.tree(flip ? -hu * 0.5 : hu * 0.5, hv * 0.45, 0.4, rnd(5), true);
}

/**
 * Mediterranean terraced villa (era 4): white stucco volumes stepping up a stone retaining terrace, a low tiled
 * hip roof on the top block, pergola terrace and pool on the lower level, cypresses and bougainvillea.
 */
export function buildMedVilla(lot: Lot): void {
  const c = ctx(lot);
  const { f, s, hu, hv, wc, rnd, lit } = c;
  lawn(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#8aa45a')));
  const stone = wc(pick([rgb('#c9b48f'), rgb('#bfa882'), rgb('#d3c09c')], rnd(1)));
  const white = wc(pick([...WHITEWASH, rgb('#f1e3c8'), rgb('#f3d9c0')], rnd(2)));
  const roof = wc(pick(P.oldTownRoof, rnd(3)));
  const u0 = -hu + 0.05, u1 = hu - 0.05, v0 = -hv + 0.05;
  const tv1 = hv * 0.25;
  // stone retaining terrace over the back of the lot
  const tH = 0.04;
  f.rbox(s, u0, v0, u1, tv1, Y0, tH, stone, { top: wc(P.limestone[2]) });
  const y1 = Y0 + tH;
  // lower block on the terrace front, upper block behind and above it
  const flip = rnd(4) < 0.5;
  const lw = (u1 - u0) * (0.6 + rnd(5) * 0.15);
  const lu0 = flip ? u1 - 0.02 - lw : u0 + 0.02, lu1 = lu0 + lw;
  const lv0 = v0 + 0.02, lv1 = tv1 - 0.05;
  const lh = FLOOR_H * 1.1;
  f.rbox(s, lu0, lv0, lu1, lv1, y1, lh, white, { top: wc(rgb('#d9c7a6')) });
  windowsAround(f, lu0, lv0, lu1, lv1, [y1 + 0.02], c.seed, { bays: 2 * Math.max(2, Math.round(lw / 0.2)), wFrac: 0.5, winH: FLOOR_H * 0.6, lit }, [0, 1, 3]);
  const ltop = y1 + lh;
  parapet(f, lu0, lv0, lu1, lv1, ltop, 0.012, 0.006, white);
  const uw = lw * 0.62;
  const uu0 = flip ? lu1 - uw - 0.02 : lu0 + 0.02, uu1 = uu0 + uw;
  const uv0 = lv0 + 0.02, uv1 = lv0 + (lv1 - lv0) * 0.6;
  const uh = FLOOR_H * 1.05;
  f.rbox(s, uu0, uv0, uu1, uv1, ltop, uh, white);
  windowsAround(f, uu0, uv0, uu1, uv1, [ltop + 0.02], c.seed + 2, { bays: 3, wFrac: 0.5, winH: FLOOR_H * 0.6, lit }, [0, 1, 3]);
  pitchedRoof(f, uu0, uv0, uu1, uv1, ltop + uh, 0.05, roof, { kind: 'hip', overhang: 0.02, trim: white });
  doorway(c, (lu0 + lu1) / 2, lv1, 0, 1, 0.02, y1, y1 + 0.07, wc(rgb('#4a3a2c')), 290);
  // terrace: pool beside the house, pergola on the roof of the lower block (near-only)
  const pu0 = flip ? u0 + 0.03 : lu1 + 0.03, pu1 = flip ? lu0 - 0.03 : u1 - 0.03;
  if (pu1 - pu0 > 0.08) {
    f.rbox(s, pu0, lv0 + 0.02, pu1, lv1, y1, 0.004, wc(P.white));
    f.flat(c.g, pu0 + 0.008, lv0 + 0.028, pu1 - 0.008, lv1 - 0.008, y1 + 0.006, P.water, c.lit > 0 ? 3.24 : 0);
  }
  // lavender rows and a flagged walk below the terrace
  stepStones(f, 0, tv1 + 0.06, 0, hv - 0.03, 4, wc(rgb('#e8dcc0')), 0.024);
  if (!c.boarded) {
    for (const k of [-1, 1]) cropBed(f, k < 0 ? -hu + 0.15 : 0.07, tv1 + 0.07, k < 0 ? -0.07 : hu - 0.15, hv - 0.06, wc(rgb('#b8a070')), wc(rgb('#8f74c0')), 4);
    detail(f, () => {
      const qa = flip ? uu0 - 0.01 : uu1 + 0.01, qb = flip ? lu0 + 0.02 : lu1 - 0.02;
      const qu0 = Math.min(qa, qb), qu1 = Math.max(qa, qb);
      if (qu1 - qu0 > 0.06) {
        for (const [pu, pv] of [[qu0, lv0 + 0.03], [qu1, lv0 + 0.03], [qu0, lv1 - 0.02], [qu1, lv1 - 0.02]]) f.box(s, pu, ltop, pv, 0.006, 0.05, 0.006, wc(P.woodLight));
        for (let k = 0; k < 4; k++) f.rbox(s, qu0 + (k / 3) * (qu1 - qu0) - 0.003, lv0 + 0.03, qu0 + (k / 3) * (qu1 - qu0) + 0.003, lv1 - 0.02, ltop + 0.05, 0.004, wc(P.woodLight));
      }
    });
    f.dome(s, flip ? lu1 - 0.02 : lu0 + 0.02, y1 + lh * 0.5, lv1 + 0.012, 0.03, wc(BLOOM), 6, 2, 0.8);
    // stair down the terrace, garden cypresses
    f.rbox(s, -0.04, tv1, 0.04, tv1 + 0.05, Y0, tH * 0.5, stone);
    f.tree(-hu + 0.08, hv - 0.08, 0.42, rnd(6), true);
    f.tree(hu - 0.08, hv - 0.08, 0.42, rnd(7), true);
    if (rnd(8) < 0.5) f.tree(hu * 0.35, hv * 0.55, 0.38, rnd(9));
  }
}

/** Georgian country house (era 4): symmetric brick block, sash windows, hipped slate roof with end chimneys, pedimented porch, carriage circle. */
export function buildGeorgianHouse(lot: Lot): void {
  const c = ctx(lot);
  const { f, s, hu, hv, wc, rnd, lit } = c;
  lawn(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(P.lawn));
  const brick = wc(rnd(1) < 0.65 ? pick(P.bricks, rnd(2)) : pick(P.limestone, rnd(2)));
  const trim = wc(P.white);
  const W = Math.min(0.62, 2 * hu - 0.24), D = Math.min(0.26, 2 * hv * 0.3);
  const u0 = -W / 2, u1 = W / 2, v0 = -hv + 0.08, v1 = v0 + D;
  const floors = lot.level >= 2 ? 3 : 2;
  const fh = FLOOR_H;
  f.rbox(s, u0 - 0.006, v0 - 0.006, u1 + 0.006, v1 + 0.006, Y0, 0.017, wc(P.limestone[1]), { top: wc(P.limestone[2]) });
  const y1 = Y0 + 0.017;
  f.rbox(s, u0, v0, u1, v1, y1, floors * fh, brick);
  const ys: number[] = [];
  for (let k = 0; k < floors; k++) ys.push(y1 + k * fh + 0.024);
  windowRows(f, u0, v0, u1, v1, 0, ys.slice(0, 1), c.seed + 7, { bays: 4, wFrac: 0.4, winH: fh * 0.55, lit, sill: trim, mullion: trim });
  windowRows(f, u0, v0, u1, v1, 0, ys.slice(1), c.seed, { bays: 5, wFrac: 0.4, winH: fh * 0.55, lit, sill: trim, mullion: trim });
  windowsAround(f, u0, v0, u1, v1, ys, c.seed + 1, { bays: 2, wFrac: 0.4, winH: fh * 0.55, lit }, [1, 3]);
  const top = y1 + floors * fh;
  f.rbox(s, u0 - 0.008, v0 - 0.008, u1 + 0.008, v1 + 0.008, top - 0.004, 0.012, trim);
  pitchedRoof(f, u0, v0, u1, v1, top + 0.008, 0.085, wc(BLUE_SLATE), { kind: 'hip', overhang: 0.012, trim, dormers: 2, lit, seed: c.seed });
  chimneyStack(f, u0 + 0.04, (v0 + v1) / 2, top + 0.03, 0.11, brick, 0.036);
  chimneyStack(f, u1 - 0.04, (v0 + v1) / 2, top + 0.03, 0.11, brick, 0.036);
  detail(f, () => {
    // quoins on the front corners + clay chimney pots + fanlight lunette & shutters + entrance gate piers
    for (const qu of [u0, u1]) for (let k = 0; k < floors * 2; k++) f.box(s, qu, y1 + k * (fh / 2), v1, 0.016, fh / 4, 0.016, trim);
    for (const cu of [u0 + 0.04, u1 - 0.04]) {
      f.cyl(s, cu, top + 0.14, (v0 + v1) / 2, 0.008, 0.02, wc(P.terracottaDark), 5);
    }
    // Fanlight highlight above the Georgian front door + dark painted upper shutters
    f.face(lit > 0 ? c.e : c.g, 0, v1, 0, 1, -0.016, 0.016, y1 + fh * 0.72, y1 + fh * 0.82, P.winDay, lit > 0 ? 2.74 : 0, 0.0075);
    if (!c.boarded && ys.length >= 2) {
      const shutterCol = wc(rgb('#26382d'));
      const bwG = W / 5;
      for (let b = 0; b < 5; b++) {
        const cx = u0 + (b + 0.5) * bwG;
        for (const sgn of [-1, 1]) f.face(s, cx + sgn * (bwG * 0.24), v1, 0, 1, -0.006, 0.006, ys[1], ys[1] + fh * 0.55, shutterCol, 0, 0.007);
      }
      // Stone carriage-drive gate piers with warm steady pier lamps
      for (const sgn of [-1, 1]) {
        f.box(s, sgn * 0.11, Y0, hv - 0.036, 0.026, 0.048, 0.026, wc(P.limestone[1]));
        f.box(lit > 0 ? c.e : s, sgn * 0.11, Y0 + 0.048, hv - 0.036, 0.014, 0.016, 0.014, lit > 0 ? SHOP_GLOW : P.limestone[2], lit > 0 ? { e: 2.76 } : undefined);
      }
    }
  });
  // pedimented porch on two columns
  portico(f, -0.05, 0.05, v1 + 0.04, 0.04, Y0, fh * 0.82, 2, trim, true, wc(BLUE_SLATE));
  doorway(c, 0, v1, 0, 1, 0.018, y1, y1 + fh * 0.7, wc(pick([P.door, rgb('#273a5c'), rgb('#26282b')], rnd(3))), 300);
  // pavilions on wide lots
  if (hu >= 0.7) {
    for (const k of [-1, 1]) {
      const a0 = k < 0 ? -hu + 0.07 : u1 + 0.03, a1 = k < 0 ? u0 - 0.03 : hu - 0.07;
      if (a1 - a0 < 0.1) continue;
      f.rbox(s, a0, v0 + 0.03, a1, v0 + D * 0.7, Y0, fh * 1.1, brick);
      windowRows(f, a0, v0 + 0.03, a1, v0 + D * 0.7, 0, [Y0 + 0.03], c.seed + 5 + k, { bays: 2, wFrac: 0.4, winH: fh * 0.55, lit });
      pitchedRoof(f, a0, v0 + 0.03, a1, v0 + D * 0.7, Y0 + fh * 1.1, 0.05, wc(BLUE_SLATE), { kind: 'hip', overhang: 0.01, trim });
    }
  }
  // carriage circle with a lawn island
  const cv = (v1 + 0.05 + hv - 0.04) / 2;
  const cr = Math.min(0.14, (hv - 0.04 - v1 - 0.05) / 2);
  if (cr > 0.05) {
    f.cyl(s, 0, Y0, cv, cr, 0.004, wc(P.gravel), 14);
    f.cyl(s, 0, Y0, cv, cr * 0.55, 0.008, wc(P.lawnDark), 12);
    if (!c.boarded) f.dome(s, 0, Y0 + 0.008, cv, cr * 0.25, wc(P.hedge), 6, 2, 0.9);
  }
  // gravel drive to the gate and flower borders along the front
  groundRect(f, -0.035, cv + cr + 0.004, 0.035, hv - 0.025, wc(P.gravel), 1);
  if (!c.boarded) {
    for (const k of [-1, 1]) {
      for (let i = 0; i < 2; i++) flowerPatch(f, k * (0.12 + i * 0.11), v1 + 0.035, 0.038, BLOOMS[(i + (k > 0 ? 2 : 0)) % 5], wc(P.hedge));
    }
    f.tree(-hu + 0.08, hv - 0.1, 0.48, rnd(4));
    f.tree(hu - 0.08, hv - 0.1, 0.48, rnd(5));
  }
}

/**
 * Floating-terrace villa (era 5, pantheon): a marble pylon rising from a reflecting pool, with two or three
 * hovering terrace discs carrying small pavilions and gardens; the discs' undersides glow on lit lots.
 */
export function buildFloatingVilla(lot: Lot): void {
  const c = ctx(lot);
  const { f, s, hu, hv, wc, rnd, lit } = c;
  lawn(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(P.lawn));
  const marble = wc(pick(P.marble, rnd(1)));
  const m = Math.min(hu, hv);
  f.rbox(s, -m + 0.06, -m + 0.06, m - 0.06, m - 0.06, Y0, 0.01, wc(P.limestone[2]));
  f.rbox(c.g, -m + 0.08, -m + 0.08, m - 0.08, m - 0.08, Y0 + 0.01, 0.004, rgb('#6fb8d0'), { e: lit > 0 ? 3.22 : 0 });
  const n = rnd(2) < 0.5 ? 2 : 3;
  const H = 0.12 + n * 0.08;
  f.cyl(s, 0, Y0 + 0.01, 0, 0.03, H, marble, 6, 0.018, wc(GOLD));
  const slots: [number, number][] = [[-0.5, -0.38], [0.5, -0.1], [-0.2, 0.42]];
  for (let i = 0; i < n; i++) {
    const R = m * (0.26 + rnd(3 + i) * 0.06);
    const u = slots[i][0] * (m - R) * 1.6, v = slots[i][1] * (m - R) * 1.6;
    const y = 0.07 + i * 0.08 + rnd(6 + i) * 0.02;
    if (lit > 0) f.cyl(c.e, u, y - 0.008, v, R * 0.7, 0.005, AURA, 10, R * 0.75, AURA, 3.58);
    else f.cyl(s, u, y - 0.008, v, R * 0.7, 0.005, rgb('#7d8fa0'), 10, R * 0.75);
    f.cyl(s, u, y, v, R, 0.014, marble, 10, R, wc(P.lawn));
    const pw = R * 0.42;
    const py = y + 0.014;
    f.rbox(s, u - pw, v - pw, u + pw, v + pw, py, 0.05, marble, { top: wc(GOLD) });
    windowsAround(f, u - pw, v - pw, u + pw, v + pw, [py + 0.012], c.seed + i, { bays: 2, wFrac: 0.6, winH: 0.026, lit }, [0, 1, 3]);
    f.dome(s, u + R * 0.62, py, v + R * 0.3, R * 0.2, wc(P.hedge), 6, 2, 0.8);
  }
  stepStones(f, 0, m - 0.05, 0, hv - 0.02, 3, wc(P.marble[0]), 0.026);
  if (!c.boarded) {
    for (const [pu, pv, b] of [[-0.6, 0.55, 2], [0.62, 0.6, 0], [0.55, -0.62, 3]]) flowerPatch(f, pu * hu, pv * hv + (hv - m) * 0.4, 0.05, BLOOMS[b], wc(P.hedge));
    for (const [pu, pv] of [[0.12, 0.62], [0.55, 0.45], [-0.6, -0.1]]) groundRect(f, pu * m - 0.022, pv * m - 0.016, pu * m + 0.022, pv * m + 0.016, wc(rgb('#56a860')), 1, Y0 + 0.014);
    f.tree(-hu + 0.06, hv - 0.06, 0.4, rnd(9), true);
    f.tree(hu - 0.06, hv - 0.06, 0.4, rnd(10), true);
  }
}

/** Crystal villa (era 5, pantheon): a faceted crystal hall on a marble podium, lit facets at night, shard garden, pool. */
export function buildCrystalVilla(lot: Lot): void {
  const c = ctx(lot);
  const { f, s, hu, hv, wc, rnd, lit } = c;
  lawn(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(P.lawnDark));
  const marble = wc(pick(P.marble, rnd(1)));
  const crystal = pick(CRYSTAL, rnd(2));
  const m = Math.min(hu, hv);
  const R = m * 0.4;
  const cv = -hv * 0.15;
  f.cyl(s, 0, Y0, cv, R + 0.04, 0.024, marble, 6, R + 0.035, wc(P.limestone[2]));
  const y1 = Y0 + 0.024;
  const H = 0.11 + rnd(3) * 0.04;
  f.cyl(c.g, 0, y1, cv, R, H, crystal, 6, R * 0.86, shade(crystal, 1.05));
  f.cyl(c.g, 0, y1 + H, cv, R * 0.86, 0.12 + rnd(4) * 0.05, shade(crystal, 1.08), 6, 0);
  // lit facets: a glowing band on each facet (world-oriented hexagon, so faces follow its facet normals)
  for (let i = 0; i < 6; i++) {
    const a = ((i + 0.5) / 6) * Math.PI * 2;
    // facet normal in world space, mapped back to the local frame
    const wx = Math.cos(a), wz = Math.sin(a);
    const nu = wx * f.Ux + wz * f.Uz, nv = wx * f.Vx + wz * f.Vz;
    const ap = R * Math.cos(Math.PI / 6) * (1 - 0.14 * 0.35);
    const cu = nu * ap, cvv = cv + nv * ap;
    const half = R * 0.5 * 0.7;
    if (lit > 0 && rnd(20 + i) < 0.3 + lit * 0.6) f.face(c.e, cu, cvv, nu, nv, -half, half, y1 + H * 0.2, y1 + H * 0.32, rgb('#bfefff'), 3.55, 0.006);
  }
  // pool and shard garden
  const pv0 = cv + R + 0.07, pv1 = hv - 0.06;
  if (pv1 - pv0 > 0.06) {
    f.rbox(s, -m * 0.5, pv0, m * 0.5, pv1, Y0, 0.006, marble);
    f.rbox(c.g, -m * 0.5 + 0.012, pv0 + 0.012, m * 0.5 - 0.012, pv1 - 0.012, Y0 + 0.006, 0.004, P.water, { e: lit > 0 ? 3.24 : 0 });
  }
  // marble walk and two ribbons of blossom either side of the pool
  stepStones(f, 0, pv1, 0, hv - 0.02, 2, marble, 0.03);
  if (!c.boarded) {
    for (const k of [-1, 1]) flowerPatch(f, k * (m * 0.5 + 0.08), (pv0 + pv1) / 2, 0.05, BLOOMS[k < 0 ? 2 : 3], wc(P.hedge));
  }
  const ns = 3 + Math.floor(rnd(5) * 3);
  for (let i = 0; i < ns; i++) {
    const a = rnd(30 + i) * Math.PI * 2;
    const d = R + 0.1 + rnd(40 + i) * 0.06;
    const su = Math.cos(a) * d, sv = cv + Math.sin(a) * d * 0.8;
    if (Math.abs(su) > hu - 0.06 || Math.abs(sv) > hv - 0.06) continue;
    f.cyl(c.g, su, Y0, sv, 0.016, 0.05 + rnd(50 + i) * 0.05, pick(CRYSTAL, rnd(60 + i)), 5, 0);
  }
  if (!c.boarded) {
    f.tree(-hu + 0.07, -hv + 0.07, 0.42, rnd(7));
    f.tree(hu - 0.07, -hv + 0.07, 0.42, rnd(8), true);
  }
}

/* ------------------------------------------------------------------------------------------ */
/* Picker                                                                                      */
/* ------------------------------------------------------------------------------------------ */
/** Every design with the types and eras it serves (tests and audits). */
export const HOME_VARIANTS: { name: string; fn: LotBuilder; types: StructureType[]; eras: number[] }[] = [
  { name: 'roundhouse', fn: buildRoundhouse, types: ['house'], eras: [1, 2] },
  { name: 'longhouse', fn: buildLonghouse, types: ['house'], eras: [1, 2] },
  { name: 'stiltHouse', fn: buildStiltHouse, types: ['house'], eras: [1, 2] },
  { name: 'pitHouses', fn: buildPitHouses, types: ['house'], eras: [1] },
  { name: 'beehiveHuts', fn: buildBeehiveHuts, types: ['house'], eras: [1] },
  { name: 'domus', fn: buildDomus, types: ['house'], eras: [2] },
  { name: 'greekHouse', fn: buildGreekHouse, types: ['house'], eras: [2] },
  { name: 'mudbrickHouse', fn: buildMudbrickHouse, types: ['house'], eras: [2] },
  { name: 'mudbrickTerrace', fn: buildMudbrickTerrace, types: ['townhouse', 'apartment'], eras: [1, 2] },
  { name: 'cottageRow', fn: buildCottageRow, types: ['townhouse'], eras: [1] },
  { name: 'pueblo', fn: buildPueblo, types: ['apartment'], eras: [1, 2] },
  { name: 'insula', fn: buildInsula, types: ['townhouse', 'apartment'], eras: [2] },
  { name: 'greekRow', fn: buildGreekRow, types: ['townhouse'], eras: [2] },
  { name: 'chieftainHall', fn: buildChieftainHall, types: ['villa'], eras: [1, 2] },
  { name: 'greatRoundhouse', fn: buildGreatRoundhouse, types: ['villa'], eras: [1] },
  { name: 'ringfort', fn: buildRingfort, types: ['villa'], eras: [1] },
  { name: 'crannog', fn: buildCrannog, types: ['villa'], eras: [1] },
  { name: 'villaRustica', fn: buildVillaRustica, types: ['villa'], eras: [2] },
  { name: 'pyrgos', fn: buildPyrgos, types: ['villa'], eras: [2] },
  { name: 'nileVilla', fn: buildNileVilla, types: ['villa'], eras: [2] },
  { name: 'gatehouseManor', fn: buildGatehouseManor, types: ['villa'], eras: [3] },
  { name: 'moatedHouse', fn: buildMoatedHouse, types: ['villa'], eras: [3] },
  { name: 'towerHouse', fn: buildTowerHouse, types: ['villa'], eras: [3] },
  { name: 'medVilla', fn: buildMedVilla, types: ['villa'], eras: [4] },
  { name: 'georgianHouse', fn: buildGeorgianHouse, types: ['villa'], eras: [4] },
  { name: 'floatingVilla', fn: buildFloatingVilla, types: ['villa'], eras: [5] },
  { name: 'crystalVilla', fn: buildCrystalVilla, types: ['villa'], eras: [5] },
];

/** Walks cumulative shares (with 2D lattice anti-clustering across non-null variants on real tile coords). */
function choose(lot: Lot, salt: number, table: [number, LotBuilder | null][]): LotBuilder | null {
  const k = lot.r(salt);
  const customRng = Math.abs(k - hash01(lot.tx, lot.ty, salt)) > 1e-9;
  if (!customRng) {
    let baseW = 0;
    const variants: LotBuilder[] = [];
    for (const [w, b] of table) {
      if (w <= 0) continue;
      if (b === null) baseW += w;
      else variants.push(b);
    }
    if (k < baseW || variants.length === 0) return null;
    return variants[stratifiedIndex(...latticeXY(lot), variants.length, salt + lot.era * 11)];
  }
  let acc = 0;
  for (const [w, b] of table) {
    acc += w;
    if (k < acc) return b;
  }
  return null;
}

function pickHouse(lot: Lot, d: VisualDistrict): LotBuilder | null {
  const era = lot.era;
  if (era >= 3) return null;
  const k = lot.r(431);
  // old town keeps its medieval / terracotta look: only the tiled domus joins it (era 2)
  if (d === 'oldtown') return era >= 2 && k < 0.35 ? buildDomus : null;
  if (lot.waterSides.some((w) => w) && lot.r(434) < 0.55) return buildStiltHouse;
  if (era <= 1) {
    return choose(lot, 431, [[0.4, null], [0.18, buildRoundhouse], [0.15, buildLonghouse], [0.14, buildPitHouses], [0.13, buildBeehiveHuts]]);
  }
  return choose(lot, 431, [[0.4, null], [0.17, buildDomus], [0.16, buildGreekHouse], [0.12, buildMudbrickHouse], [0.08, buildRoundhouse], [0.07, buildLonghouse]]);
}

function pickVilla(lot: Lot, d: VisualDistrict): LotBuilder | null {
  const era = lot.era;
  const k = lot.r(432);
  if (d === 'oldtown') {
    // period designs with terracotta roofs only
    if (era === 2) return k < 0.5 ? buildVillaRustica : null;
    if (era === 3) return k < 0.5 ? buildGatehouseManor : null;
    return null;
  }
  if (era <= 1) {
    const wet = lot.waterSides.some((w) => w);
    return choose(lot, 432, [[0.38, null], [0.18, buildChieftainHall], [0.16, buildGreatRoundhouse], [wet ? 0.06 : 0.16, buildRingfort], [wet ? 0.22 : 0.12, buildCrannog]]);
  }
  if (era === 2) return choose(lot, 432, [[0.38, null], [0.22, buildVillaRustica], [0.16, buildPyrgos], [0.14, buildNileVilla], [0.1, buildChieftainHall]]);
  if (era === 3) return choose(lot, 432, [[0.4, null], [0.22, buildGatehouseManor], [0.2, buildMoatedHouse], [0.18, buildTowerHouse]]);
  if (era === 4) return choose(lot, 432, [[0.4, null], [0.32, buildMedVilla], [0.28, buildGeorgianHouse]]);
  return choose(lot, 432, [[0.4, null], [0.32, buildFloatingVilla], [0.28, buildCrystalVilla]]);
}

function pickRow(lot: Lot, d: VisualDistrict, apartment: boolean): LotBuilder | null {
  const era = lot.era;
  if (era >= 3 || d === 'oldtown') return null;
  if (apartment) {
    if (era <= 1) return choose(lot, 433, [[0.4, null], [0.32, buildPueblo], [0.28, buildMudbrickTerrace]]);
    return choose(lot, 433, [[0.4, null], [0.38, buildInsula], [0.22, buildPueblo]]);
  }
  if (era <= 1) return choose(lot, 433, [[0.4, null], [0.32, buildMudbrickTerrace], [0.28, buildCottageRow]]);
  return choose(lot, 433, [[0.4, null], [0.27, buildInsula], [0.2, buildGreekRow], [0.13, buildMudbrickTerrace]]);
}

/**
 * Residential variant picker (AD5 round 7). Called by the registry for lots where districtVariant() returned null;
 * returns a design for house / villa / townhouse / apartment lots, or null to keep the base builder (about 40% of
 * the lots it sees). House and townhouse / apartment designs cover eras 1–2 only (later eras already vary); villas
 * get designs in every era. Old-town lots only ever get period, terracotta-roofed designs (or the base).
 * Uses lot.r(431..439) only.
 */
export function pickHomeVariant(st: StructureType, lot: Lot, d: VisualDistrict): LotBuilder | null {
  switch (st) {
    case 'house':
      return pickHouse(lot, d);
    case 'villa':
      return pickVilla(lot, d);
    case 'townhouse':
      return pickRow(lot, d, false);
    case 'apartment':
      return pickRow(lot, d, true);
    default:
      return null;
  }
}
