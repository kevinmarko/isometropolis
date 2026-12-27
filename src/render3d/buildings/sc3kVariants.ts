/**
 * SimCity 3000-inspired collectible 3D building archetypes for Ages II–III (StyleEra 3–5).
 *
 * Fills the mid/late-era everyday variety gaps across residential, commercial, office, and light
 * industrial zones so zoned blocks develop into lively streetscapes of distinct, collectible
 * structures rather than repetitive slabs or warehouses:
 *
 *  Residential:
 *   - house (era 3–4; also era 5 on brick_art_deco lots) → California Craftsman bungalow, Storybook Tudor Revival cottage
 *   - house (era 4–5)      → Mid-Century Modern butterfly-roof ranch
 *   - townhouse (era 3–5)  → San Francisco "Painted Ladies" Italianate bay-front row
 *   - townhouse (era 4–5)  → Bauhaus / contemporary terraced row with rooftop pergolas
 *   - villa (era 3–5)      → Spanish Colonial Revival courtyard hacienda with mirador bell tower
 *   - apartment (era 3–5)  → 1930s Miami / Central Park Art Deco ziggurat apartment
 *   - apartment (era 4–5)  → Cascading green-terrace mid-rise ("Bosco" stepped garden block)
 *
 *  Commercial & Office:
 *   - market (era 3–5)     → Urban corner bodega / delicatessen with sidewalk produce & water tank
 *   - tavern (era 3–5)     → Vintage Art Deco neighborhood cinema palace with neon blade marquee
 *   - tavern (era 4–5)     → Brick urban trattoria with string-lit rooftop dining terrace
 *   - emporium (era 3–5)   → Victorian / Milanese glass-vaulted shopping arcade galleria
 *   - emporium (era 3–4)   → Flagship corner department store with domed clock rotunda
 *   - office_tower (4–5)   → Postmodern rose-granite & teal-glass vaulted oculus mid-rise
 *
 *  Industrial:
 *   - workshop (era 4–5)   → Vintage service garage & body shop with forecourt canopy & lift bay
 *   - factory (era 3–5)    → Heritage stepped-gable brick brewhouse with copper kettles & kiln
 *
 * Invariants (AD5 / perfBudget / neighbourhoodSig):
 *  - Uses reserved per-lot random salts 451–459 only (independent of districtVariant and R8 pickers).
 *  - Never reads tiles beyond the 1-tile immediate street halo (`cornerSide`), and only checks
 *    `isMidRiseLot`-compatible local fields so chunk neighbourhood signatures stay exact.
 *  - Zero coplanar z-fighting (`COPLANAR_STRICT = 2e-5`), strict lot bounds (`±0.02`), zero emission
 *    on dark/abandoned/damaged lots, and at least one core (non-`detail()`) light at `e >= 0.9` when powered.
 */
import type { GeoBatch } from '../geoKit.ts';
import type { StructureType } from '../../types.ts';
import type { VisualDistrict } from './districtStyle.ts';
import { stratifiedPick } from './spatialVariety.ts';
import {
  FLOOR_H,
  Frame,
  Lot,
  MARGIN,
  P,
  RGB,
  awning,
  bayStack,
  car,
  cargoCrates,
  clockFace,
  cornerSide,
  cornice,
  detail,
  domeOnDrum,
  fence,
  hash01,
  lampPost,
  lawn,
  pad,
  pick,
  pitchedRoof,
  plinth,
  rgb,
  shade,
  steppedGable,
  tintCol,
  waterTank,
  weatherCol,
  windowRows,
  windowedBlock,
  windowsAround,
} from './kit.ts';
import { cropBed, flowerPatch, groundRect, shrub, stepStones } from './homeVariants.ts';
import { archFace } from './heroKit.ts';
import { backDoor, backYard, drainpipe, loadingBay, rear0, wallOf } from './modular.ts';
import { latticeXY } from './designSeed.ts';

export type LotBuilder = (lot: Lot) => void;

/* ------------------------------------------------------------------------------------------ */
/* Context & palettes                                                                          */
/* ------------------------------------------------------------------------------------------ */
const Y0 = 0.008;
const WARM_GLOW = rgb('#ffe19c');
const AMBER_GLOW = rgb('#ffbe64');
const NEON_ROSE = rgb('#ff66b8');
const NEON_CYAN = rgb('#6ce8ff');
const NEON_GOLD = rgb('#ffd968');
const UNLIT_GLASS = rgb('#5d6874');
const WARM_ROOF: RGB[] = ['#b4a48a', '#a08e76', '#c6b598', '#988872'].map(rgb);
const LEAF = rgb('#57903c');
const HEDGE_DEEP = rgb('#3f7c35');

const CRAFTSMAN_WALLS: RGB[] = ['#7c8868', '#b58d59', '#8f6b4e', '#697a7c', '#a95c44', '#c9b07c'].map(rgb);
const RIVER_STONE = rgb('#7f7a72');
const TUDOR_CREAM = rgb('#efe5ce');
const HALF_TIMBER = rgb('#463122');
const MCM_WALLS: RGB[] = ['#ece7dc', '#dfd9cc', '#d4dfd8', '#ead7c5'].map(rgb);
const MCM_ACCENT: RGB[] = ['#d66b49', '#3a8b88', '#d9a93e', '#5a7fa6'].map(rgb);
const PAINTED_LADIES: RGB[] = ['#d996a8', '#8eb8ad', '#e6c677', '#9aaed1', '#b49ac9', '#df9f79', '#9ec494'].map(rgb);
const DECO_PASTELS: RGB[] = ['#efd5c3', '#cde3dc', '#f1dfae', '#d7d5ea', '#ebcbc8', '#dce3cf'].map(rgb);
const POSTMOD_GRANITE: RGB[] = ['#c59b8d', '#bfa694', '#c9aba0', '#b59a8e'].map(rgb);
const TEAL_GLASS = rgb('#4f8896');
const COPPER_KETTLE = rgb('#c87944');
const ENAMEL_WHITE = rgb('#eeece6');
const GARAGE_ACCENT: RGB[] = ['#2a8a8c', '#c23f38', '#2c5da3', '#d07a2c'].map(rgb);
const BLOOMS: RGB[] = ['#d85a78', '#e8c242', '#df5a3c', '#9572d4', '#f0ece2'].map(rgb);
const PRODUCE_COLS: RGB[] = ['#cf4a38', '#e6bd3b', '#5d9c3e', '#df7c2c', '#8a4474'].map(rgb);

interface Ctx {
  lot: Lot;
  f: Frame;
  s: GeoBatch;
  e: GeoBatch;
  g: GeoBatch;
  m: GeoBatch;
  hu: number;
  hv: number;
  boarded: boolean;
  lit: number;
  on: boolean;
  wc: (c: RGB) => RGB;
  rnd: (k: number) => number;
  seed: number;
}

function makeCtx(lot: Lot): Ctx {
  const boarded = lot.abandoned || lot.damaged || lot.scorched;
  const lit = boarded ? 0 : lot.lit;
  const base = Math.floor(lot.r(458) * 1e6);
  return {
    lot,
    f: lot.f,
    s: lot.f.b.s,
    e: lot.f.b.e,
    g: lot.f.b.g,
    m: lot.f.b.m,
    hu: lot.hu,
    hv: lot.hv,
    boarded,
    lit,
    on: lit > 0,
    wc: (c: RGB): RGB => weatherCol(lot, c),
    rnd: (k: number): number => hash01(base + lot.tx * 19, lot.ty * 23 + k, 459),
    seed: (base % 8191) + lot.tx * 37 + lot.ty * 13,
  };
}

/** Core (non-detail) lantern/sign box so powered lots stay lit at far zoom and dark lots emit 0. */
function coreGlowBox(
  c: Ctx,
  u: number,
  y: number,
  v: number,
  su: number,
  sy: number,
  sv: number,
  litCol: RGB = WARM_GLOW,
  unlitCol: RGB = UNLIT_GLASS,
  e = 2.78
): void {
  if (c.on) c.f.box(c.e, u, y, v, su, sy, sv, litCol, { e });
  else c.f.box(c.s, u, y, v, su, sy, sv, c.wc(unlitCol));
}

/** Core (non-detail) glowing vertical sign/window face. */
function coreGlowFace(
  c: Ctx,
  cu: number,
  cv: number,
  nu: number,
  nv: number,
  t0: number,
  t1: number,
  y0: number,
  y1: number,
  litCol: RGB,
  unlitCol: RGB,
  off: number,
  e = 2.78
): void {
  if (c.on) c.f.face(c.e, cu, cv, nu, nv, t0, t1, y0, y1, litCol, e, off);
  else c.f.face(c.s, cu, cv, nu, nv, t0, t1, y0, y1, c.wc(unlitCol), 0, off);
}

/** Near-only flowerbox under a window on side 0 (+v), seated proud of sills (off >= 0.014). */
function flowerBoxFront(c: Ctx, uc: number, vEdge: number, y: number, w: number, bloom: RGB): void {
  c.f.rbox(c.s, uc - w / 2, vEdge + 0.008, uc + w / 2, vEdge + 0.026, y, 0.012, c.wc(P.wood));
  c.f.rbox(c.s, uc - w * 0.44, vEdge + 0.01, uc + w * 0.44, vEdge + 0.024, y + 0.012, 0.008, c.wc(P.hedge), {
    top: c.wc(bloom),
  });
}

/* ------------------------------------------------------------------------------------------ */
/* 1. Residential Collectibles                                                                 */
/* ------------------------------------------------------------------------------------------ */

/** California Craftsman bungalow: broad low gables, battered stone porch piers, exposed rafter tails. */
export function buildCraftsmanBungalow(lot: Lot): void {
  const c = makeCtx(lot);
  const { f, s, hu, hv, wc } = c;
  lawn(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(P.lawn));
  if (!c.boarded) fence(f, -hu + 0.03, -hv + 0.03, hu - 0.03, hv - 0.03, 0.026, wc(P.woodLight), 0.16);

  // Cap footprint on 2x1 lots so side/rear becomes a leafy garden
  const bw = Math.min(0.78, (hu - 0.1) * 2);
  const bd = Math.min(0.66, (hv - 0.12) * 2);
  const u0 = -bw / 2, u1 = bw / 2;
  const v1 = Math.min(hv - 0.16, bd / 2), v0 = v1 - bd;

  const wall = wc(tintCol(lot, pick(CRAFTSMAN_WALLS, c.rnd(1)), 452));
  const trim = wc(rgb('#efe8d5'));
  const roof = wc(pick([rgb('#b4643c'), rgb('#8c7444'), rgb('#62805c')], c.rnd(2)));
  const stone = wc(RIVER_STONE);

  const fl = lot.level >= 3 ? 2 : 1;
  const topY = windowedBlock(
    f,
    u0,
    v0,
    u1,
    v1,
    Y0,
    fl,
    {
      wall,
      trim,
      roof,
      bayW: 0.15,
      wFrac: 0.54,
      floorH: fl === 1 ? FLOOR_H * 1.12 : FLOOR_H * 0.96,
      lit: c.lit,
      boarded: c.boarded,
      cornice: false,
      parapet: false,
      entrance: false,
      clutter: false,
    },
    c.seed
  );

  pitchedRoof(f, u0, v0, u1, v1, topY, 0.095, roof, {
    kind: 'gable',
    ridgeU: true,
    overhang: 0.032,
    gableWall: shade(wall, 0.94),
    trim,
    dormers: 1,
    lit: c.lit,
    seed: c.seed + 3,
  });

  // River-stone exterior side chimney (clear of side wall by 0.008) + terracotta chimney pot
  const chU = u0 - 0.022;
  if (chU - 0.02 > -hu + 0.04) {
    const chTop = Y0 + topY - Y0 + 0.13;
    f.rbox(s, chU - 0.018, (v0 + v1) / 2 - 0.036, chU + 0.014, (v0 + v1) / 2 + 0.036, Y0, topY - Y0 + 0.13, stone, {
      top: shade(stone, 0.85),
    });
    detail(f, () => f.cyl(s, chU - 0.002, chTop, (v0 + v1) / 2, 0.009, 0.022, wc(P.terracottaDark), 6));
  }

  // Deep front-gabled Craftsman porch on battered stone pedestals + tapered white posts
  const pu0 = u0 + 0.04, pu1 = u1 - 0.04;
  const pv1 = Math.min(hv - 0.055, v1 + 0.1);
  const deckTop = Y0 + 0.018;
  f.rbox(s, pu0, v1 + 0.004, pu1, pv1, Y0, 0.018, shade(stone, 1.08), { top: wc(P.wood) });
  // Step & walkway
  if (hv - 0.036 - pv1 > 0.02) {
    f.rbox(s, -0.045, pv1 + 0.004, 0.045, hv - 0.036, Y0, 0.007, wc(P.paving));
  }
  const porchY = Y0 + FLOOR_H * 0.86;
  for (const cu of [pu0 + 0.022, pu1 - 0.022]) {
    f.box(s, cu, deckTop, pv1 - 0.02, 0.034, 0.034, 0.034, stone);
    f.box(s, cu, deckTop + 0.034, pv1 - 0.02, 0.02, porchY - (deckTop + 0.034), 0.02, trim);
  }
  pitchedRoof(f, pu0 - 0.006, v1 + 0.008, pu1 + 0.006, pv1 + 0.006, porchY, 0.052, roof, {
    kind: 'gable',
    ridgeU: false,
    overhang: 0.016,
    gableWall: trim,
    trim,
  });

  // Oak Craftsman door + warm leaded porch lantern (core glow)
  f.face(s, 0, v1, 0, 1, -0.024, 0.024, deckTop, deckTop + 0.06, wc(P.wood), 0, 0.008);
  coreGlowBox(c, 0.048, deckTop + 0.042, v1 + 0.014, 0.016, 0.02, 0.016, AMBER_GLOW);

  detail(f, () => {
    // Exposed rafter tails along front porch & main eave + Craftsman porch rails & gable knee braces
    const n = Math.max(4, Math.round((u1 - u0) / 0.07));
    for (let i = 0; i <= n; i++) {
      const ru = u0 + (i / n) * (u1 - u0);
      f.box(s, ru, topY - 0.008, v1 + 0.02, 0.008, 0.006, 0.022, trim);
    }
    // Craftsman front porch timber railings flanking the central walk gap
    const railY = deckTop + 0.026;
    if (pu1 - pu0 > 0.24) {
      f.rbox(s, pu0 + 0.04, pv1 - 0.024, -0.052, pv1 - 0.016, railY, 0.006, trim);
      f.rbox(s, 0.052, pv1 - 0.024, pu1 - 0.04, pv1 - 0.016, railY, 0.006, trim);
      for (const bu of [pu0 + 0.065, -0.07, 0.07, pu1 - 0.065]) {
        if (bu > pu0 + 0.042 && bu < pu1 - 0.042 && Math.abs(bu) > 0.054) {
          f.box(s, bu, deckTop, pv1 - 0.02, 0.006, 0.026, 0.006, trim);
        }
      }
    }
    // Triangular gable knee-braces under the front porch gable eave
    for (const sgn of [-1, 1]) {
      const ku = sgn * ((pu1 - pu0) * 0.34);
      f.box(s, ku, porchY + 0.014, pv1 + 0.01, 0.008, 0.018, 0.016, trim);
    }
    if (!c.boarded) {
      for (const bu of [pu0 + 0.05, pu1 - 0.05]) {
        f.dome(s, bu, Y0, pv1 + 0.022, 0.022, wc(P.hedge), 6, 2, 0.9);
      }
    }
  });
  if (!c.boarded && hu > 0.65) f.tree(hu - 0.14, 0, 0.48, c.rnd(9));
  // flower beds inside the front fence
  if (!c.boarded) for (const [pu, col] of [[-0.66, BLOOMS[0]], [-0.4, BLOOMS[1]], [0.4, BLOOMS[3]], [0.66, BLOOMS[4]]] as const) {
    flowerPatch(f, pu * hu, hv - 0.085, 0.048, col, HEDGE_DEEP);
  }
  // back door onto a garden with a shed, vegetable beds and washing
  const back = wallOf(u0, v0, u1, v1, 2);
  backDoor(lot, back, rear0(lot, back.w), Y0, wc(P.wood), trim);
  drainpipe(lot, back, back.w / 2 - 0.012, Y0, topY - 0.012);
  backYard(lot, -hu + 0.06, -hv + 0.045, hu - 0.06, v0 - 0.03, { era: 4 });
}

/** Storybook English Tudor Revival cottage: brick base, cream stucco + dark half-timber cross-gable, tall chimney pots. */
export function buildTudorRevivalHouse(lot: Lot): void {
  const c = makeCtx(lot);
  const { f, s, hu, hv, wc } = c;
  lawn(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(P.lawnDark));
  if (!c.boarded) fence(f, -hu + 0.03, -hv + 0.03, hu - 0.03, hv - 0.03, 0.028, wc(P.limestone[2]), 0.15);

  const bw = Math.min(0.76, (hu - 0.1) * 2);
  const bd = Math.min(0.68, (hv - 0.11) * 2);
  const u0 = -bw / 2, u1 = bw / 2;
  const v1 = Math.min(hv - 0.12, bd / 2), v0 = v1 - bd;

  const brick = wc(pick(P.bricks, c.rnd(1)));
  const stucco = wc(tintCol(lot, TUDOR_CREAM, 453, 0.6));
  const timber = wc(HALF_TIMBER);
  const roof = wc(pick([rgb('#546270'), rgb('#72503e'), rgb('#5f6d7a')], c.rnd(2)));
  const flip = c.rnd(3) < 0.5;

  const lv = Math.min(3, Math.max(1, lot.level));
  const h1 = FLOOR_H * (1.02 + 0.05 * (lv - 1));
  const h2 = FLOOR_H * (0.98 + 0.1 * (lv - 1));
  const vm = v0 + (v1 - v0) * 0.58;

  // Ground-floor brick body + upper stucco body (slight 0.008 jetty)
  const pTop = plinth(f, u0, v0, u1, vm, Y0, 0.022, wc(P.limestone[3]), 0.004);
  f.rbox(s, u0, v0, u1, vm, Y0, h1, brick);
  const y1 = Y0 + h1;
  f.rbox(s, u0 - 0.006, v0 - 0.004, u1 + 0.006, vm + 0.008, y1, 0.012, timber);
  f.rbox(s, u0 - 0.004, v0, u1 + 0.004, vm + 0.006, y1 + 0.012, h2, stucco);

  windowsAround(f, u0, v0, u1, vm, [pTop + 0.008], c.seed, { bays: 3, wFrac: 0.42, winH: FLOOR_H * 0.48, lit: c.lit });
  windowsAround(f, u0 - 0.004, v0, u1 + 0.004, vm + 0.006, [y1 + 0.028], c.seed + 5, {
    bays: 3,
    wFrac: 0.42,
    winH: FLOOR_H * 0.46,
    lit: c.lit,
  });

  const mainTop = y1 + 0.012 + h2;
  pitchedRoof(f, u0 - 0.004, v0, u1 + 0.004, vm + 0.006, mainTop, 0.145, roof, {
    kind: 'gable',
    ridgeU: true,
    overhang: 0.02,
    gableWall: stucco,
    trim: timber,
    dormers: lv >= 3 ? 2 : 1,
    lit: c.lit,
    seed: c.seed + 7,
  });

  // Projecting steep cross-gable wing on one front side (inset 0.012 on u, stepped forward to v1)
  const ww = (u1 - u0) * 0.44;
  const wu0 = flip ? u1 - ww : u0 + 0.012;
  const wu1 = flip ? u1 - 0.012 : u0 + ww;
  const wv0 = vm + 0.01;
  f.rbox(s, wu0, wv0, wu1, v1, Y0, h1, brick);
  f.rbox(s, wu0 - 0.004, wv0, wu1 + 0.004, v1 + 0.006, y1, 0.012, timber);
  const wingTop = y1 + 0.012 + h2 * 1.04;
  f.rbox(s, wu0 - 0.002, wv0, wu1 + 0.002, v1 + 0.004, y1 + 0.012, h2 * 1.04, stucco);
  windowRows(f, wu0, wv0, wu1, v1, 0, [Y0 + 0.028], c.seed + 11, { bays: 1, wFrac: 0.56, winH: FLOOR_H * 0.52, lit: c.lit });
  windowRows(f, wu0 - 0.002, wv0, wu1 + 0.002, v1 + 0.004, 0, [y1 + 0.028], c.seed + 13, {
    bays: 1,
    wFrac: 0.5,
    winH: FLOOR_H * 0.48,
    lit: c.lit,
  });
  pitchedRoof(f, wu0 - 0.002, wv0, wu1 + 0.002, v1 + 0.004, wingTop, 0.155, roof, {
    kind: 'gable',
    ridgeU: false,
    overhang: 0.018,
    gableWall: stucco,
    trim: timber,
  });

  // Arched Tudor doorway on main range beside the wing + iron lantern (core glow)
  const doorU = flip ? (u0 + wu0) / 2 : (wu1 + u1) / 2;
  f.rbox(s, doorU - 0.042, vm + 0.002, doorU + 0.042, vm + 0.032, Y0, 0.088, wc(P.limestone[2]));
  archFace(f, s, doorU, vm + 0.032, 0, 1, 0, 0.024, Y0 + 0.012, Y0 + 0.076, wc(P.door), 0, 0.004, 6);
  coreGlowBox(c, doorU + (flip ? -0.052 : 0.052), Y0 + 0.058, vm + 0.018, 0.015, 0.022, 0.015, AMBER_GLOW);
  if (hv - 0.036 - (vm + 0.036) > 0.02) {
    f.rbox(s, doorU - 0.032, vm + 0.036, doorU + 0.032, hv - 0.036, Y0, 0.006, wc(P.paving));
  }

  // Tall Tudor brick chimney with twin clay pots
  const chU = flip ? u0 + 0.065 : u1 - 0.065;
  const chBase = mainTop + 0.02;
  const chH = 0.18 + 0.03 * (lv - 1);
  f.box(s, chU, chBase, v0 + 0.08, 0.052, chH, 0.042, brick, { top: wc(P.limestone[2]) });
  detail(f, () => {
    for (const du of [-0.012, 0.012]) {
      f.cyl(s, chU + du, chBase + chH, v0 + 0.08, 0.009, 0.026, wc(P.terracottaDark), 6);
    }
    // Half-timber vertical studs on the projecting gable face (proud of windows at 0.01)
    const wm = (wu0 + wu1) / 2;
    const hw = (wu1 - wu0) / 2;
    for (const frac of [-0.78, -0.42, 0.42, 0.78]) {
      f.face(s, wm, v1 + 0.004, 0, 1, frac * hw - 0.004, frac * hw + 0.004, y1 + 0.014, wingTop - 0.004, timber, 0, 0.009);
    }
    if (!c.boarded) {
      flowerBoxFront(c, wm, v1, Y0 + 0.016, Math.min(0.14, (wu1 - wu0) * 0.55), pick(BLOOMS, c.rnd(8)));
    }
  });
  if (!c.boarded) f.tree(flip ? u0 + 0.04 : u1 - 0.04, hv - 0.1, 0.46, c.rnd(9));
  // scullery door and a cottage back garden
  const back = wallOf(u0, v0, u1, vm, 2);
  backDoor(lot, back, rear0(lot, back.w), Y0, wc(P.door), timber);
  drainpipe(lot, back, back.w / 2 - 0.012, Y0, y1 - 0.004);
  backYard(lot, -hu + 0.06, -hv + 0.045, hu - 0.06, v0 - 0.028, { era: 3 });
}

/** Mid-Century Modern "Palm Springs" butterfly-roof ranch with breeze-block screen & carport. */
export function buildButterflyMcmHouse(lot: Lot): void {
  const c = makeCtx(lot);
  const { f, s, hu, hv, wc } = c;
  lawn(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(P.lawn));

  const bw = Math.min(0.82, (hu - 0.08) * 2);
  const bd = Math.min(0.62, (hv - 0.1) * 2);
  const flip = c.rnd(1) < 0.5;
  const cw = bw * 0.3;
  const bu0 = flip ? -bw / 2 + cw : -bw / 2;
  const bu1 = flip ? bw / 2 : bw / 2 - cw;
  const v1 = Math.min(hv - 0.12, bd / 2), v0 = v1 - bd;

  const wall = wc(pick(MCM_WALLS, c.rnd(2)));
  const stone = wc(rgb('#a89b85'));
  const accent = wc(pick(MCM_ACCENT, c.rnd(3)));
  const soffit = wc(P.woodLight);
  const roofTop = wc(pick([rgb('#4c8c92'), rgb('#b86a48'), rgb('#8c9a68')], c.rnd(4)));

  const lv = Math.min(3, Math.max(1, lot.level));
  const hLow = FLOOR_H * (1.08 + 0.07 * (lv - 1));
  const hHigh = FLOOR_H * (1.44 + 0.14 * (lv - 1));
  plinth(f, bu0, v0, bu1, v1, Y0, 0.018, wc(P.concrete[2]), 0.004);
  f.rbox(s, bu0, v0, bu1, v1, Y0, hLow, wall, { top: roofTop });

  // Clerestory glass band + inward-sloping V ("butterfly") roof wings meeting at a central valley u = um
  const um = (bu0 + bu1) / 2;
  const yV = Y0 + hLow;
  const yWing = Y0 + hHigh;
  // Front & back clerestory triangles under the butterfly wings (sleek glass by day, warm glow at night)
  const clCol = c.wc(rgb('#4d6478'));
  const clBat = c.on ? c.e : c.g;
  const clE = c.on ? 0.72 : 0;
  f.tri(clBat, [bu0 + 0.008, yV + 0.003, v1 - 0.004], [um, yV + 0.003, v1 - 0.004], [bu0 + 0.008, yWing - 0.006, v1 - 0.004], clCol, clE);
  f.tri(clBat, [um, yV + 0.003, v1 - 0.004], [bu1 - 0.008, yV + 0.003, v1 - 0.004], [bu1 - 0.008, yWing - 0.006, v1 - 0.004], clCol, clE);
  f.tri(s, [um, yV, v0 + 0.004], [bu0 + 0.004, yV, v0 + 0.004], [bu0 + 0.004, yWing - 0.004, v0 + 0.004], wall);
  f.tri(s, [bu1 - 0.004, yV, v0 + 0.004], [um, yV, v0 + 0.004], [bu1 - 0.004, yWing - 0.004, v0 + 0.004], wall);
  // Outer side walls rising to yWing
  f.quad(s, [bu0, yV, v0], [bu0, yV, v1], [bu0, yWing, v1], [bu0, yWing, v0], shade(wall, 0.95));
  f.quad(s, [bu1, yV, v1], [bu1, yV, v0], [bu1, yWing, v0], [bu1, yWing, v1], shade(wall, 0.95));

  // Closed 3D butterfly roof slab extending over the carport (top, soffit, and all 4 edge fascias for all rotations)
  const ru0 = -bw / 2 - 0.02, ru1 = bw / 2 + 0.02;
  const rv0 = v0 - 0.025, rv1 = v1 + 0.032;
  const thR = 0.012;
  const yCarWing = Y0 + FLOOR_H * (1.32 + 0.05 * (lv - 1));
  const leftY = flip ? yCarWing : yWing;
  const rightY = flip ? yWing : yCarWing;
  const valTop = yV + thR;
  // Upward roof surfaces
  f.quad(s, [ru0, leftY, rv1], [um, valTop, rv1], [um, valTop, rv0], [ru0, leftY, rv0], roofTop);
  f.quad(s, [um, valTop, rv1], [ru1, rightY, rv1], [ru1, rightY, rv0], [um, valTop, rv0], shade(roofTop, 0.94));
  // Downward timber soffit surfaces (visible under carport & eaves)
  f.quad(s, [ru0, leftY - thR, rv0], [um, yV, rv0], [um, yV, rv1], [ru0, leftY - thR, rv1], shade(soffit, 0.9));
  f.quad(s, [um, yV, rv0], [ru1, rightY - thR, rv0], [ru1, rightY - thR, rv1], [um, yV, rv1], shade(soffit, 0.9));
  // Front (+v), rear (-v), and outer side (±u) fascia strips
  f.quad(s, [ru0, leftY - thR, rv1], [um, yV, rv1], [um, valTop, rv1], [ru0, leftY, rv1], soffit);
  f.quad(s, [um, yV, rv1], [ru1, rightY - thR, rv1], [ru1, rightY, rv1], [um, valTop, rv1], soffit);
  f.quad(s, [um, yV, rv0], [ru0, leftY - thR, rv0], [ru0, leftY, rv0], [um, valTop, rv0], shade(soffit, 0.92));
  f.quad(s, [ru1, rightY - thR, rv0], [um, yV, rv0], [um, valTop, rv0], [ru1, rightY, rv0], shade(soffit, 0.92));
  f.quad(s, [ru0, leftY - thR, rv0], [ru0, leftY - thR, rv1], [ru0, leftY, rv1], [ru0, leftY, rv0], shade(soffit, 0.95));
  f.quad(s, [ru1, rightY - thR, rv1], [ru1, rightY - thR, rv0], [ru1, rightY, rv0], [ru1, rightY, rv1], shade(soffit, 0.95));

  // Floor-to-ceiling living-room glass & accent front door + globe sconce (core glow)
  windowRows(f, bu0 + 0.02, v0, bu1 - 0.02, v1, 0, [Y0 + 0.024], c.seed, {
    bays: 3,
    wFrac: 0.78,
    winH: hLow * 0.68,
    lit: c.lit,
    glass: true,
    noFloors: true,
  });
  const doorU = flip ? bu0 + 0.055 : bu1 - 0.055;
  f.face(s, doorU, v1, 0, 1, -0.024, 0.024, Y0 + 0.018, Y0 + 0.084, accent, 0, 0.008);
  coreGlowBox(c, doorU + (flip ? 0.04 : -0.04), Y0 + 0.064, v1 + 0.012, 0.016, 0.016, 0.016, WARM_GLOW);

  // Carport posts, driveway & vintage car
  const cu0 = flip ? -bw / 2 : bu1;
  const cu1 = flip ? bu0 : bw / 2;
  const postU = flip ? cu0 + 0.018 : cu1 - 0.018;
  for (const pv of [v0 + 0.06, v1 - 0.04]) {
    f.box(c.m, postU, Y0, pv, 0.012, yCarWing - Y0 - 0.012, 0.012, P.steelDark);
  }
  if (!c.boarded) {
    f.rbox(s, cu0 + 0.008, v0 + 0.05, cu1 - 0.008, hv - 0.034, Y0, 0.006, wc(P.paving));
    car(f, (cu0 + cu1) / 2, (v0 + v1) / 2 + 0.04, false, accent, Y0 + 0.006);
  }

  // Breeze-block garden screen wall & desert planter (near-only perforations)
  const scU0 = flip ? um - 0.02 : bu0 + 0.02;
  const scU1 = flip ? bu1 - 0.02 : um + 0.02;
  const scV = Math.min(hv - 0.05, v1 + 0.075);
  f.rbox(s, scU0, scV - 0.008, scU1, scV + 0.008, Y0, 0.042, stone, { top: P.white });
  detail(f, () => {
    const slots = Math.max(3, Math.round((scU1 - scU0) / 0.045));
    const sw = (scU1 - scU0) / slots;
    for (let i = 0; i < slots; i++) {
      const su = scU0 + (i + 0.5) * sw;
      f.face(s, su, scV + 0.008, 0, 1, -sw * 0.26, sw * 0.26, Y0 + 0.01, Y0 + 0.032, shade(stone, 0.65), 0, 0.0025);
    }
  });
  if (!c.boarded) f.tree(flip ? hu - 0.11 : -hu + 0.11, hv - 0.1, 0.46, c.rnd(9));
  // stepping stones to the door and desert-modern planting
  stepStones(f, doorU, v1 + 0.11, doorU, hv - 0.03, 3, wc(rgb('#e4dccb')), 0.028);
  if (!c.boarded) {
    const side = flip ? 1 : -1;
    for (let i = 0; i < 3; i++) shrub(f, side * (hu - 0.2 - i * 0.075), hv - 0.07, 0.026, wc(shade(LEAF, 0.95 + i * 0.12)));
  }
}

/** San Francisco "Painted Ladies" Victorian Italianate rowhouses with polychrome bays & high stoops. */
export function buildPaintedLadiesRow(lot: Lot): void {
  const c = makeCtx(lot);
  const { f, s, hu, hv, wc } = c;

  const v1 = hv - MARGIN - 0.055;
  const v0 = Math.max(-hv + MARGIN, v1 - 0.84);
  const rearLawn = v0 - (-hv + MARGIN) > 0.16;
  if (rearLawn) {
    pad(f, -hu + 0.02, v0 - 0.014, hu - 0.02, hv - 0.02, wc(P.paving));
    lawn(f, -hu + 0.02, -hv + 0.02, hu - 0.02, v0 - 0.022, wc(P.lawn));
  } else {
    pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(P.paving));
  }

  const uStart = -hu + MARGIN;
  const uEnd = hu - MARGIN;
  const units = Math.max(2, Math.min(5, Math.round((uEnd - uStart) / 0.34)));
  const uw = (uEnd - uStart) / units;
  const baseFl = Math.min(3, 2 + Math.floor(lot.level * 0.5));
  const trim = wc(P.white);

  for (let i = 0; i < units; i++) {
    const bu0 = uStart + i * uw + (i === 0 ? 0 : 0.005);
    const bu1 = uStart + (i + 1) * uw - (i === units - 1 ? 0 : 0.005);
    const um = (bu0 + bu1) / 2;
    const hUnit = hash01(lot.tx * 11 + i, lot.ty, 454);
    const wall = wc(tintCol(lot, pick(PAINTED_LADIES, (hUnit + i * 0.29) % 1), 454 + i, 0.88));
    const accent = wc(pick([rgb('#7a2e3a'), rgb('#2e5d4b'), rgb('#d6a83e'), rgb('#364d6e')], hash01(i, lot.tx, 455)));
    const roof = wc(pick([rgb('#6c7e9c'), rgb('#8c5462'), rgb('#4e7c74')], hUnit));
    const fl = baseFl;
    const fh = FLOOR_H * (0.98 + (i % 2) * 0.05);
    const blind: number[] = [];
    if (i > 0) blind.push(3);
    if (i < units - 1) blind.push(1);

    const topY = windowedBlock(
      f,
      bu0,
      v0,
      bu1,
      v1,
      Y0,
      fl,
      {
        wall,
        trim,
        roof,
        bayW: 0.12,
        wFrac: 0.46,
        floorH: fh,
        lit: c.lit,
        boarded: c.boarded,
        blind,
        cornice: true,
        parapet: false,
        entrance: false,
        clutter: false,
      },
      c.seed + i * 19
    );

    // Steep street-facing Victorian gable with accent tympanum
    const gh = Math.min(0.145, (bu1 - bu0) * 0.52);
    pitchedRoof(f, bu0, v0, bu1, v1, topY, gh, roof, {
      kind: 'gable',
      ridgeU: false,
      overhang: 0.0035,
      gableWall: accent,
      trim,
      chimney: i % 2 === 0 ? { u: bu1 - 0.04, v: v0 + 0.07, col: wc(P.bricks[1]) } : false,
    });

    // Canted bay-window stack on one half + high baluster stoop on the other
    const span = bu1 - bu0;
    const bayW = Math.min(0.14, span * 0.48);
    const bayU = bu0 + 0.02 + bayW / 2;
    const doorU = Math.min(bu1 - 0.032, bu0 + span * 0.74);
    if (!c.boarded && span > 0.2) {
      bayStack(f, bayU, v1, Y0 + 0.028, fl, fh * 0.94, bayW, 0.028, wall, trim, roof, c.lit, c.seed + i * 7);
    }

    // High San Francisco front stoop + vestibule transom light (core glow on unit 0)
    const sw = Math.min(0.038, span * 0.22);
    f.rbox(s, doorU - sw, v1 + 0.002, doorU + sw, v1 + 0.052, Y0, 0.018, trim);
    f.rbox(s, doorU - sw * 0.88, v1 + 0.002, doorU + sw * 0.88, v1 + 0.034, Y0 + 0.018, 0.016, shade(trim, 0.96));
    f.face(s, doorU, v1, 0, 1, -0.018, 0.018, Y0 + 0.034, Y0 + 0.092, accent, 0, 0.008);
    if (i === 0 || i === units - 1) {
      coreGlowFace(c, doorU, v1, 0, 1, -0.016, 0.016, Y0 + 0.094, Y0 + 0.108, WARM_GLOW, UNLIT_GLASS, 0.008);
    }

    detail(f, () => {
      // Sunburst gable ornament bar + wrought-iron cresting finial
      f.face(s, um, v1, 0, 1, -span * 0.22, span * 0.22, topY + gh * 0.28, topY + gh * 0.36, trim, 0, 0.006);
      f.box(c.m, um, topY + gh + 0.014, v1 - 0.01, 0.006, 0.026, 0.006, P.gold);
      for (const ru of [doorU - sw * 0.85, doorU + sw * 0.85]) {
        f.box(c.m, ru, Y0 + 0.034, v1 + 0.022, 0.005, 0.024, 0.034, trim);
      }
    });
  }
  if (rearLawn && !c.boarded) f.tree(0, (-hv + 0.06 + v0) / 2, 0.44, c.rnd(9));
}

/** Bauhaus / contemporary terraced rowhouses with alternating recessed roof pergolas & corner glazing. */
export function buildBauhausTerraceRow(lot: Lot): void {
  const c = makeCtx(lot);
  const { f, s, hu, hv, wc } = c;

  const v1 = hv - MARGIN - 0.045;
  const v0 = Math.max(-hv + MARGIN, v1 - 0.82);
  if (v0 - (-hv + MARGIN) > 0.16) {
    pad(f, -hu + 0.02, v0 - 0.014, hu - 0.02, hv - 0.02, wc(P.paving));
    lawn(f, -hu + 0.02, -hv + 0.02, hu - 0.02, v0 - 0.022, wc(P.lawn));
  } else {
    pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(P.paving));
  }

  const uStart = -hu + MARGIN;
  const uEnd = hu - MARGIN;
  const units = Math.max(2, Math.min(4, Math.round((uEnd - uStart) / 0.38)));
  const uw = (uEnd - uStart) / units;
  const baseFl = Math.min(3, 2 + Math.floor(lot.level * 0.5));

  for (let i = 0; i < units; i++) {
    const bu0 = uStart + i * uw + (i === 0 ? 0 : 0.005);
    const bu1 = uStart + (i + 1) * uw - (i === units - 1 ? 0 : 0.005);
    const even = i % 2 === 0;
    const wall = wc(even ? P.modern[0] : pick([rgb('#c97a5a'), rgb('#d8cfc0'), rgb('#7c8b94')], hash01(i, lot.tx, 456)));
    const trim = wc(P.steelDark);
    const wood = wc(P.woodLight);
    const blind: number[] = [];
    if (i > 0) blind.push(3);
    if (i < units - 1) blind.push(1);

    // Lower 2-storey cubic block
    const lowTop = windowedBlock(
      f,
      bu0,
      v0,
      bu1,
      v1,
      Y0,
      2,
      {
        wall,
        trim,
        roof: wc(WARM_ROOF[1]),
        bayW: 0.16,
        wFrac: 0.72,
        lit: c.lit,
        boarded: c.boarded,
        blind,
        cornice: false,
        parapet: true,
        entrance: false,
        clutter: false,
      },
      c.seed + i * 17
    );

    // Recessed penthouse studio + front rooftop terrace with timber pergola
    if (baseFl >= 3 || even) {
      const pv1 = v1 - (v1 - v0) * 0.36;
      if (pv1 - (v0 + 0.03) > 0.16) {
        const pTop = windowedBlock(
          f,
          bu0 + 0.025,
          v0 + 0.025,
          bu1 - 0.025,
          pv1,
          lowTop + 0.002,
          1,
          {
            wall: even ? wood : wc(P.modern[0]),
            trim,
            roof: wc(WARM_ROOF[0]),
            bayW: 0.16,
            wFrac: 0.76,
            lit: c.lit,
            boarded: c.boarded,
            cornice: false,
            parapet: true,
            entrance: false,
            clutter: false,
          },
          c.seed + i * 23
        );
        void pTop;
        if (!c.boarded && v1 - 0.03 - (pv1 + 0.02) > 0.08) {
          const ty = lowTop + 0.004;
          f.rbox(s, bu0 + 0.03, pv1 + 0.015, bu1 - 0.03, v1 - 0.028, ty, 0.008, wood);
          detail(f, () => {
            const py = ty + FLOOR_H * 0.78;
            const postTop = py - 0.006;
            const backV = pv1 + 0.03;
            const frontV = v1 - 0.036;
            for (const pu of [bu0 + 0.038, bu1 - 0.038]) {
              f.box(s, pu, ty + 0.008, frontV, 0.009, postTop - (ty + 0.008), 0.009, wood);
              f.box(s, pu, ty + 0.008, backV, 0.009, postTop - (ty + 0.008), 0.009, wood);
              f.rbox(s, pu - 0.0045, backV - 0.0045, pu + 0.0045, frontV + 0.0045, postTop, 0.006, wood);
            }
            for (let b = 0; b < 3; b++) {
              const bv = backV + (b / 2) * Math.max(0.04, v1 - 0.05 - backV);
              f.rbox(s, bu0 + 0.032, bv - 0.004, bu1 - 0.032, bv + 0.004, py, 0.007, wood);
            }
            f.rbox(c.g, bu0 + 0.032, v1 - 0.03, bu1 - 0.032, v1 - 0.025, ty + 0.008, 0.024, rgb('#7ea4b8'));
          });
        }
      }
    }

    // Cantilevered steel entry canopy + warm sconce (core glow) + planter
    const doorU = bu0 + (bu1 - bu0) * 0.28;
    f.face(s, doorU, v1, 0, 1, -0.02, 0.02, Y0 + 0.028, Y0 + 0.088, wood, 0, 0.008);
    f.rbox(c.m, doorU - 0.034, v1 + 0.004, doorU + 0.034, v1 + 0.038, Y0 + 0.092, 0.007, P.steelDark);
    if (i === 0) coreGlowBox(c, doorU + 0.032, Y0 + 0.068, v1 + 0.012, 0.013, 0.018, 0.013, WARM_GLOW);
    if (!c.boarded) {
      const pu = bu1 - (bu1 - bu0) * 0.26;
      f.box(s, pu, Y0, v1 + 0.022, Math.min(0.08, (bu1 - bu0) * 0.34), 0.016, 0.026, wc(P.concrete[2]));
      f.box(s, pu, Y0 + 0.016, v1 + 0.022, Math.min(0.068, (bu1 - bu0) * 0.28), 0.012, 0.018, wc(P.hedge));
    }
  }
}

/** Spanish Colonial Revival courtyard hacienda with red barrel-tile roofs, arched loggia & bell tower. */
export function buildSpanishCourtyardVilla(lot: Lot): void {
  const c = makeCtx(lot);
  const { f, s, hu, hv, wc } = c;
  lawn(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(P.lawnDark));
  const stucco = wc(tintCol(lot, pick([rgb('#f3e6cf'), rgb('#efe0c2'), rgb('#f5ead8')], c.rnd(1)), 455, 0.6));
  const trim = wc(P.limestone[2]);
  const tileRoof = wc(pick(P.oldTownRoof, c.rnd(2)));
  const wood = wc(P.timber);

  if (!c.boarded) fence(f, -hu + 0.03, -hv + 0.03, hu - 0.03, hv - 0.03, 0.038, stucco, 0.18);

  const u0 = -hu + 0.09, u1 = hu - 0.09, v0 = -hv + 0.09, v1 = hv - 0.1;
  const flip = c.rnd(3) < 0.5;
  const fl = Math.min(2, 1 + Math.floor(lot.level * 0.6));

  // Rear main hacienda hall
  const backV1 = v0 + (v1 - v0) * 0.52;
  const mainTop = windowedBlock(
    f,
    u0,
    v0,
    u1,
    backV1,
    Y0,
    fl,
    {
      wall: stucco,
      trim,
      roof: tileRoof,
      bayW: 0.16,
      wFrac: 0.42,
      floorH: fl === 1 ? FLOOR_H * 1.15 : FLOOR_H,
      lit: c.lit,
      boarded: c.boarded,
      cornice: false,
      parapet: false,
      entrance: false,
      clutter: false,
    },
    c.seed
  );
  pitchedRoof(f, u0, v0, u1, backV1, mainTop, 0.08, tileRoof, {
    kind: 'hip',
    overhang: 0.026,
    trim: wood,
    chimney: { u: flip ? u0 + 0.08 : u1 - 0.08, v: v0 + 0.07, col: stucco },
  });

  // Side wing forming L-courtyard (inset 0.008 on u, stepped +0.008 past backV1)
  const ww = (u1 - u0) * 0.36;
  const wu0 = flip ? u1 - ww : u0 + 0.006;
  const wu1 = flip ? u1 - 0.006 : u0 + ww;
  const wv0 = backV1 + 0.008;
  const wingTop = windowedBlock(
    f,
    wu0,
    wv0,
    wu1,
    v1,
    Y0,
    1,
    {
      wall: shade(stucco, 0.98),
      trim,
      roof: tileRoof,
      bayW: 0.15,
      wFrac: 0.42,
      floorH: FLOOR_H * 1.06,
      lit: c.lit,
      boarded: c.boarded,
      blind: [2],
      cornice: false,
      parapet: false,
      entrance: false,
      clutter: false,
    },
    c.seed + 9
  );
  pitchedRoof(f, wu0, wv0, wu1, v1, wingTop, 0.065, tileRoof, { kind: 'hip', overhang: 0.02, trim: wood });

  // Square corner mirador / bell tower rising at the inner L-corner with arched belfry & lantern (core glow)
  const tw = Math.min(0.18, (u1 - u0) * 0.24);
  const tu0 = flip ? wu0 - tw * 0.35 : wu1 - tw * 0.65;
  const tu1 = tu0 + tw;
  const tv0 = backV1 - tw * 0.65, tv1 = tv0 + tw;
  const tBase = Math.max(mainTop, wingTop) - 0.01;
  const tH = FLOOR_H * 1.35;
  f.rbox(s, tu0, tv0, tu1, tv1, Y0 + 0.03, tBase + tH - (Y0 + 0.03), shade(stucco, 1.02));
  const tTop = tBase + tH;
  const tmU = (tu0 + tu1) / 2, tmV = (tv0 + tv1) / 2;
  // Belfry arches + glowing lantern inside
  for (const [nu, nv, cu, cv] of [
    [0, 1, tmU, tv1],
    [1, 0, tu1, tmV],
    [0, -1, tmU, tv0],
    [-1, 0, tu0, tmV],
  ] as const) {
    archFace(f, s, cu, cv, nu, nv, 0, tw * 0.24, tTop - FLOOR_H * 0.72, tTop - 0.022, shade(wood, 0.65), 0, 0.004, 6);
  }
  coreGlowBox(c, tmU, tTop - FLOOR_H * 0.56, tmV, tw * 0.26, 0.028, tw * 0.26, AMBER_GLOW);
  pitchedRoof(f, tu0, tv0, tu1, tv1, tTop, 0.065, tileRoof, { kind: 'hip', overhang: 0.022, trim: wood });

  // Terracotta-paved courtyard with arched loggia, glowing tiled fountain, iron grilles & arched front gate portal
  const cu0 = flip ? u0 + 0.01 : wu1 + 0.012;
  const cu1 = flip ? wu0 - 0.012 : u1 - 0.01;
  if (cu1 - cu0 > 0.14 && v1 - (backV1 + 0.012) > 0.14) {
    f.rbox(s, cu0, backV1 + 0.012, cu1, v1, Y0, 0.006, wc(rgb('#c8825c')));
    // 3-arch recessed hacienda courtyard loggia along backV1
    const logSpan = cu1 - cu0 - 0.04;
    if (logSpan > 0.14) {
      const lm = (cu0 + cu1) / 2;
      const logH = FLOOR_H * 0.82;
      f.rbox(s, cu0 + 0.012, backV1 + 0.006, cu1 - 0.012, backV1 + 0.042, Y0 + logH, 0.012, tileRoof, { top: shade(tileRoof, 1.06) });
      for (let k = 0; k < 3; k++) {
        const au = lm - logSpan / 2 + ((k + 0.5) / 3) * logSpan;
        archFace(f, s, au, backV1, 0, 1, 0, Math.min(0.036, logSpan / 6 - 0.008), Y0 + 0.01, Y0 + logH - 0.008, shade(wood, 0.6), 0, 0.005, 6);
      }
      detail(f, () => {
        for (let k = 0; k <= 3; k++) {
          const pu = lm - logSpan / 2 + (k / 3) * logSpan;
          f.cyl(s, pu, Y0 + 0.006, backV1 + 0.036, 0.009, logH - 0.006, trim, 6);
        }
        if (c.on) f.box(c.e, lm, Y0 + logH - 0.018, backV1 + 0.007, 0.014, 0.014, 0.014, AMBER_GLOW, { e: 2.78 });
      });
    }
    const fU = (cu0 + cu1) / 2, fV = (backV1 + 0.048 + v1) / 2;
    const fR = Math.min(0.085, Math.min(cu1 - cu0, v1 - (backV1 + 0.048)) * 0.28);
    if (!c.boarded && fR > 0.035) {
      f.cyl(s, fU, Y0 + 0.006, fV, fR, 0.022, trim, 8);
      f.cyl(c.g, fU, Y0 + 0.029, fV, fR * 0.82, 0.003, rgb('#48afd0'), 8, undefined, undefined, c.on ? 3.24 : 0);
      f.cyl(s, fU, Y0 + 0.006, fV, fR * 0.22, 0.048, stucco, 6);
    }
  }
  // Spanish mission arched entry gate over fence gap + flanking iron sconces & side-wing grilles
  f.rbox(s, -0.11, hv - 0.036, -0.075, hv - 0.018, Y0, 0.072, stucco);
  f.rbox(s, 0.075, hv - 0.036, 0.11, hv - 0.018, Y0, 0.072, stucco);
  f.rbox(s, -0.118, hv - 0.04, 0.118, hv - 0.014, Y0 + 0.072, 0.016, tileRoof);
  detail(f, () => {
    for (const sgn of [-1, 1]) {
      f.box(c.on ? c.e : c.m, sgn * 0.092, Y0 + 0.044, hv - 0.012, 0.011, 0.014, 0.01, c.on ? AMBER_GLOW : P.steelDark, c.on ? { e: 2.76 } : undefined);
    }
    // Wrought-iron rejas (window grilles) on side wing street front
    const wMid = (wu0 + wu1) / 2;
    f.rbox(c.m, wMid - 0.04, v1 + 0.009, wMid + 0.04, v1 + 0.014, Y0 + 0.034, 0.005, P.steelDark);
    f.rbox(c.m, wMid - 0.04, v1 + 0.009, wMid + 0.04, v1 + 0.014, Y0 + 0.068, 0.005, P.steelDark);
  });
  if (!c.boarded) f.tree(flip ? u0 + 0.03 : u1 - 0.03, hv - 0.1, 0.5, c.rnd(9), true);
}

/** 1930s Miami / Central Park Art Deco stepped ziggurat apartment with vertical neon fin & glass-block lobby. */
export function buildDecoZigguratApartment(lot: Lot): void {
  const c = makeCtx(lot);
  const { f, s, hu, hv, wc } = c;
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(P.paving));

  const area = lot.w * lot.h;
  const ins = area >= 4 ? 0.12 : 0.02;
  const u0 = -hu + MARGIN + ins, u1 = hu - MARGIN - ins;
  const v0 = -hv + MARGIN + ins * 0.6, v1 = hv - MARGIN - 0.04 - ins;

  const wall = wc(tintCol(lot, pick(DECO_PASTELS, c.rnd(1)), 456, 0.85));
  const accent = wc(pick([rgb('#2f8f88'), rgb('#c86858'), rgb('#46749e'), rgb('#d19c42')], c.rnd(2)));
  const trim = wc(P.white);
  const neon = pick([NEON_ROSE, NEON_CYAN, NEON_GOLD], c.rnd(3));

  const baseFl = Math.min(7, 3 + lot.level + (area >= 4 ? 1 : 0));
  const lowFl = Math.max(2, Math.ceil(baseFl * 0.62));
  const topLow = windowedBlock(
    f,
    u0,
    v0,
    u1,
    v1,
    Y0,
    lowFl,
    {
      wall,
      trim,
      roof: wc(WARM_ROOF[0]),
      bayW: 0.13,
      wFrac: 0.56,
      piers: true,
      bands: false,
      lit: c.lit,
      boarded: c.boarded,
      entrance: false,
      clutter: false,
    },
    c.seed
  );

  // Horizontal Deco eyebrow accent bands along the front (clear of plinth, piers, and cornice)
  f.rbox(s, u0 - 0.015, v1 + 0.013, u1 + 0.015, v1 + 0.027, Y0 + FLOOR_H * 0.98, 0.012, accent);
  f.rbox(s, u0 - 0.015, v1 + 0.013, u1 + 0.015, v1 + 0.027, topLow - 0.066, 0.01, accent);

  // Ziggurat upper setback tier + central vertical fluted pylon with neon fin (core glow)
  const sInU = (u1 - u0) * 0.16, sInV = (v1 - v0) * 0.16;
  const su0 = u0 + sInU, su1 = u1 - sInU, sv0 = v0 + sInV, sv1 = v1 - sInV;
  const upFl = Math.max(1, baseFl - lowFl);
  const topHigh = windowedBlock(
    f,
    su0,
    sv0,
    su1,
    sv1,
    topLow + 0.002,
    upFl,
    {
      wall: shade(wall, 1.03),
      trim,
      roof: wc(WARM_ROOF[1]),
      bayW: 0.12,
      wFrac: 0.54,
      piers: true,
      lit: c.lit,
      boarded: c.boarded,
      entrance: false,
      clutter: false,
    },
    c.seed + 11
  );

  // Stepped Deco parapet crest + vertical neon fin up the center spine
  const pw = Math.min(0.18, (su1 - su0) * 0.44);
  f.rbox(s, -pw / 2, sv1 - 0.04, pw / 2, sv1 + 0.014, topHigh + 0.002, 0.056, accent, { top: trim });
  f.rbox(s, -pw * 0.3, sv1 - 0.03, pw * 0.3, sv1 + 0.018, topHigh + 0.058, 0.034, trim);
  coreGlowBox(c, 0, Y0 + FLOOR_H * 1.2, v1 + 0.022, 0.016, Math.max(0.05, topLow - 0.058 - (Y0 + FLOOR_H * 1.2)), 0.012, neon, UNLIT_GLASS, 0.95);
  coreGlowBox(c, 0, topHigh + 0.01, sv1 + 0.024, 0.016, 0.078, 0.01, neon, UNLIT_GLASS, 0.95);

  // Chrome & glass-block street lobby portal (pure-hue icy aqua glass-block wash)
  const lw = Math.min(0.16, (u1 - u0) * 0.34);
  f.rbox(s, -lw / 2 - 0.014, v1 + 0.009, lw / 2 + 0.014, v1 + 0.036, Y0, FLOOR_H * 0.9, trim);
  coreGlowFace(c, 0, v1 + 0.036, 0, 1, -lw * 0.38, lw * 0.38, Y0 + 0.016, Y0 + FLOOR_H * 0.8, rgb('#9ae2f5'), UNLIT_GLASS, 0.003, 3.42);
  f.rbox(c.m, -lw * 0.65, v1 + 0.012, lw * 0.65, v1 + 0.062, Y0 + FLOOR_H * 0.9, 0.01, P.steel);

  detail(f, () => {
    if (!c.boarded) {
      // Corner Streamline balconies on upper-lower floors (inset from plinth side planes)
      for (let k = 1; k < lowFl; k++) {
        const by = Y0 + k * FLOOR_H + 0.016;
        const bSpan = Math.min(0.14, (u1 - u0) * 0.25);
        for (const [buA, buB] of [
          [u0 + 0.008, u0 + 0.008 + bSpan],
          [u1 - 0.008 - bSpan, u1 - 0.008],
        ]) {
          f.rbox(s, buA, v1 + 0.013, buB, v1 + 0.034, by, 0.007, trim);
          f.rbox(c.m, buA, v1 + 0.03, buB, v1 + 0.034, by + 0.007, 0.018, P.steel);
        }
      }
      // Rooftop elevator bulkhead, timber water tank & brushed-steel setback terrace railing
      if (su1 - su0 > 0.26 && sv1 - sv0 > 0.24) {
        f.rbox(s, su0 + 0.04, sv0 + 0.035, su0 + 0.125, sv0 + 0.115, topHigh + 0.003, 0.048, shade(wall, 0.96), { top: trim });
        waterTank(f, su1 - 0.085, sv0 + 0.085, topHigh + 0.003, 0.82);
      }
      if (v1 - sv1 > 0.05) {
        const railV = v1 - 0.019;
        f.rbox(c.m, u0 + 0.02, railV - 0.003, u1 - 0.02, railV + 0.003, topLow + 0.022, 0.005, P.steel);
        for (const pu of [u0 + 0.028, (u0 + u1) / 2, u1 - 0.028]) {
          f.box(c.m, pu, topLow + 0.001, railV, 0.006, 0.022, 0.006, P.steel);
        }
      }
    }
  });
  if (!c.boarded && area >= 4) {
    f.tree(-hu + 0.12, hv - 0.09, 0.44, c.rnd(8));
    f.tree(hu - 0.12, hv - 0.09, 0.44, c.rnd(9));
  }
}

/** Contemporary cascading green-terrace mid-rise ("Bosco" wedding-cake garden apartment). */
export function buildBoscoTerraceApartment(lot: Lot): void {
  const c = makeCtx(lot);
  const { f, s, hu, hv, wc } = c;
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(P.paving));

  const u0 = -hu + MARGIN, u1 = hu - MARGIN;
  const v0 = -hv + MARGIN, v1 = hv - MARGIN - 0.03;
  const brick = wc(tintCol(lot, pick([rgb('#b25d44'), rgb('#c47c58'), rgb('#9e523c')], c.rnd(1)), 457));
  const cedar = wc(rgb('#a4764c'));
  const trim = wc(P.modern[0]);
  const green = wc(P.greenRoof[0]);

  const tiers = lot.level >= 3 || lot.w * lot.h >= 4 ? 3 : 2;
  let cy = Y0;
  let cu0 = u0, cu1 = u1, cv0 = v0, cv1 = v1;

  for (let t = 0; t < tiers; t++) {
    const fl = 2;
    const nextY = windowedBlock(
      f,
      cu0,
      cv0,
      cu1,
      cv1,
      cy,
      fl,
      {
        wall: t % 2 === 0 ? brick : cedar,
        trim,
        roof: green,
        bayW: 0.15,
        wFrac: 0.68,
        shop: t === 0,
        shopUnits: t === 0,
        lit: c.lit,
        boarded: c.boarded,
        cornice: false,
        parapet: true,
        clutter: false,
      },
      c.seed + t * 17
    );

    const stepV = Math.min(0.22, (cv1 - cv0) * 0.28);
    const stepU = Math.max(0.032, Math.min(0.1, (cu1 - cu0) * 0.1));
    const nextCv0 = t < tiers - 1 && cv1 - (cv0 + 0.032) > 0.28 ? cv0 + 0.032 : cv0;
    const nextCv1 = t < tiers - 1 && cv1 - stepV - nextCv0 > 0.22 ? cv1 - stepV : cv1;
    const nextCu0 = t < tiers - 1 && cu1 - cu0 - 2 * stepU > 0.24 ? cu0 + stepU : cu0;
    const nextCu1 = t < tiers - 1 && cu1 - cu0 - 2 * stepU > 0.24 ? cu1 - stepU : cu1;

    // Lush planted setback terrace on front ledge
    if (!c.boarded && cv1 - nextCv1 > 0.08) {
      const ty = nextY + 0.003;
      f.rbox(s, cu0 + 0.024, nextCv1 + 0.012, cu1 - 0.024, cv1 - 0.024, ty, 0.014, cedar, { top: green });
      const nShrubs = Math.max(2, Math.round((cu1 - cu0) / 0.18));
      for (let k = 0; k < nShrubs; k++) {
        const su = cu0 + 0.05 + ((k + 0.5) / nShrubs) * (cu1 - cu0 - 0.1);
        f.dome(s, su, ty + 0.014, (nextCv1 + cv1) / 2, 0.026, wc(pick([P.hedge, rgb('#4f943c'), rgb('#64a648')], hash01(k, t, 457))), 6, 2, 1.05);
      }
      if (cu1 - cu0 > 0.55) f.tree(cu0 + 0.1, (nextCv1 + cv1) / 2, 0.34, hash01(t, lot.tx, 458), false, ty + 0.014);
      // Glass terrace balustrades + warm terrace accent bollards along each planted setback deck
      detail(f, () => {
        f.rbox(c.g, cu0 + 0.024, cv1 - 0.022, cu1 - 0.024, cv1 - 0.017, ty + 0.014, 0.022, rgb('#7ea4b8'));
        if (c.on) {
          for (const bu of [cu0 + 0.055, cu1 - 0.055]) {
            f.box(c.e, bu, ty + 0.014, nextCv1 + 0.022, 0.01, 0.016, 0.01, WARM_GLOW, { e: 2.76 });
          }
        }
      });
    }

    cy = nextY + 0.002;
    cv0 = nextCv0;
    cv1 = nextCv1;
    cu0 = nextCu0;
    cu1 = nextCu1;
  }

  // Top green roof + grounded sidewalk architectural lantern bollard (core glow) & solar pergola
  if (!c.boarded && cu1 - cu0 > 0.2 && cv1 - cv0 > 0.2) {
    f.rbox(s, cu0 + 0.03, cv0 + 0.03, cu1 - 0.03, cv1 - 0.03, cy + 0.002, 0.012, cedar, { top: green });
    detail(f, () => {
      const pu0 = cu0 + 0.05;
      const pu1 = cu1 - 0.05;
      const pv0 = cv0 + 0.05;
      const pv1 = cv0 + Math.min(0.18, (cv1 - cv0) * 0.45);
      for (const px of [pu0 + 0.006, pu1 - 0.006]) {
        for (const pz of [pv0 + 0.006, pv1 - 0.006]) {
          f.box(c.m, px, cy + 0.014, pz, 0.008, 0.028, 0.008, P.steelDark);
        }
      }
      f.rbox(c.m, pu0, pv0, pu1, pv1, cy + 0.042, 0.006, P.steelDark);
      f.rbox(c.g, cu0 + 0.055, cv0 + 0.055, cu1 - 0.055, cv0 + Math.min(0.175, (cv1 - cv0) * 0.44), cy + 0.048, 0.006, rgb('#364552'));
    });
  }
  const bolU = u0 + 0.045, bolV = v1 + 0.02;
  f.box(c.m, bolU, Y0, bolV, 0.016, 0.038, 0.016, P.steelDark);
  coreGlowBox(c, bolU, Y0 + 0.038, bolV, 0.02, 0.022, 0.02, WARM_GLOW);
}

/* ------------------------------------------------------------------------------------------ */
/* 2. Commercial & Office Collectibles                                                         */
/* ------------------------------------------------------------------------------------------ */

/** Classic urban corner bodega / delicatessen with striped wrap awning, produce stands, fire escape & blade sign. */
export function buildCornerBodega(lot: Lot): void {
  const c = makeCtx(lot);
  const { f, s, hu, hv, wc } = c;
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(P.paving));

  const bw = Math.min(1.18, (hu - MARGIN) * 2);
  const bd = Math.min(1.06, (hv - MARGIN) * 2);
  const u0 = -bw / 2, u1 = bw / 2;
  const v1 = hv - MARGIN - 0.06, v0 = Math.max(-hv + MARGIN, v1 - bd);

  const brick = wc(tintCol(lot, pick(P.bricks, c.rnd(1)), 451));
  const trim = wc(P.limestone[2]);
  const awCol = wc(pick([rgb('#2a7f4f'), rgb('#b8342e'), rgb('#c96a28'), rgb('#285594')], c.rnd(2)));
  const corner = cornerSide(lot);
  const fl = Math.min(3, 2 + Math.floor(lot.level * 0.5));

  const topY = windowedBlock(
    f,
    u0,
    v0,
    u1,
    v1,
    Y0,
    fl,
    {
      wall: brick,
      trim,
      roof: wc(WARM_ROOF[0]),
      bayW: 0.18,
      shop: true,
      shopUnits: false,
      awning: null,
      piers: true,
      lit: c.lit,
      boarded: c.boarded,
      clutter: false,
    },
    c.seed
  );

  // Bold striped canvas awning across front + side return if corner lot (kept within vertex budget)
  const ay = Y0 + 0.04 + FLOOR_H * 0.8;
  if (!c.boarded) {
    const boldStripedAwning = (side: number, t0: number, t1: number, edge: number, depth: number): void => {
      const n = Math.max(3, Math.round((t1 - t0) / 0.09));
      const sw = (t1 - t0) / n;
      for (let i = 0; i < n; i++) {
        awning(f, side, t0 + i * sw, t0 + (i + 1) * sw, edge, ay, depth, i % 2 === 0 ? awCol : P.white, 0.024);
      }
    };
    boldStripedAwning(0, u0 + 0.02, u1 - 0.02, v1, 0.052);
    if (corner === 1) boldStripedAwning(1, v0 + 0.04, v1 - 0.02, u1, 0.048);
    else if (corner === 3) boldStripedAwning(3, v0 + 0.04, v1 - 0.02, u0, 0.048);
  }

  // Projecting glowing vertical corner "DELI / BODEGA" blade sign (core glow, distinct front plane from bracket)
  const signU = corner === 3 ? u0 + 0.032 : u1 - 0.032;
  f.box(c.m, signU, Y0 + FLOOR_H * 1.45, v1 + 0.03, 0.008, 0.088, 0.052, P.steelDark);
  coreGlowBox(c, signU, Y0 + FLOOR_H * 1.49, v1 + 0.032, 0.014, 0.076, 0.038, NEON_GOLD, UNLIT_GLASS, 0.95);

  // Rooftop timber water tank + stair bulkhead
  if (!c.boarded && u1 - u0 > 0.28 && v1 - v0 > 0.28) {
    f.box(s, u0 + 0.09, topY + 0.002, v0 + 0.09, 0.085, 0.055, 0.075, shade(brick, 0.92), { top: wc(WARM_ROOF[1]) });
    detail(f, () => waterTank(f, u1 - 0.11, v0 + 0.11, topY + 0.002, 0.9));
  }

  // Sidewalk tilted fruit/flower display stands & upper wrought-iron fire escape (near-only)
  detail(f, () => {
    if (!c.boarded) {
      const nBins = Math.max(2, Math.min(3, Math.round((u1 - u0) / 0.22)));
      const binSpan = (u1 - u0) * 0.72;
      for (let i = 0; i < nBins; i++) {
        const bu = -binSpan / 2 + ((i + 0.5) / nBins) * binSpan;
        f.box(s, bu, Y0, v1 + 0.032, 0.072, 0.022, 0.034, wc(P.wood));
        f.box(s, bu, Y0 + 0.022, v1 + 0.032, 0.064, 0.01, 0.028, wc(pick(PRODUCE_COLS, hash01(i, c.seed, 452))));
      }
      // Wrought-iron fire-escape balconies on upper floors
      for (let k = 1; k < fl; k++) {
        const fy = Y0 + FLOOR_H * 1.5 + (k - 1) * FLOOR_H;
        f.rbox(c.m, -0.09, v1 + 0.008, 0.09, v1 + 0.036, fy, 0.005, P.steelDark);
        f.rbox(c.m, -0.09, v1 + 0.032, 0.09, v1 + 0.036, fy + 0.005, 0.02, P.steelDark);
      }
      f.box(c.m, 0.07, Y0 + FLOOR_H * 1.5, v1 + 0.026, 0.008, (fl - 1) * FLOOR_H + 0.02, 0.008, P.steelDark);
    }
  });
  if (!c.boarded && hu > 0.65) {
    f.tree(-hu + 0.14, 0, 0.44, c.rnd(8));
    f.tree(hu - 0.14, 0, 0.44, c.rnd(9));
  }
  // rooftop herb boxes and a timber sit-out behind the parapet
  groundRect(f, u0 + 0.08, v0 + (v1 - v0) * 0.56, u0 + (u1 - u0) * 0.56, v1 - 0.08, wc(P.woodLight), 1, topY + 0.004);
  cropBed(f, u0 + 0.11, v0 + (v1 - v0) * 0.6, u0 + (u1 - u0) * 0.3, v1 - 0.11, wc(rgb('#7a5838')), LEAF, 3, topY + 0.005);
  if (!c.boarded) flowerPatch(f, u0 + (u1 - u0) * 0.44, v1 - 0.16, 0.05, BLOOMS[2], HEDGE_DEEP, topY + 0.004);
  // deliveries at the back
  loadingBay(lot, wallOf(u0, v0, u1, v1, 2), Y0, { goods: true, canopy: awCol, pipeTop: topY - 0.05 });
}

/** Vintage Art Deco neighborhood cinema / movie palace with tall neon blade sign & lit reader-board marquee. */
export function buildNeonCinemaPalace(lot: Lot): void {
  const c = makeCtx(lot);
  const { f, s, hu, hv, wc } = c;
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(P.paving));

  // Footprint scales with the lot (cap 2.2) so larger tavern lots are not left half paving
  const bw = Math.min(2.2, (hu - MARGIN) * 2);
  const bd = Math.min(2.2, (hv - MARGIN) * 2);
  const u0 = -bw / 2, u1 = bw / 2;
  const v1 = hv - MARGIN - 0.07, v0 = Math.max(-hv + MARGIN, v1 - bd);

  const cream = wc(rgb('#efe2c8'));
  const burgundy = wc(rgb('#7e2a36'));
  const gold = wc(P.gold);
  const brick = wc(P.bricks[2]);

  // Stepped brick auditorium hall behind + taller stage fly-tower at rear + ornate Deco headhouse in front
  const frontV0 = v1 - Math.min(0.24, (v1 - v0) * 0.34);
  const lv = Math.min(3, Math.max(1, lot.level));
  const audH = FLOOR_H * (2.15 + 0.2 * (lv - 1));
  const headH = FLOOR_H * (2.65 + 0.3 * (lv - 1));
  plinth(f, u0, v0, u1, v1, Y0, 0.026, wc(P.concrete[3]), 0.005);

  // Rear auditorium & fly-tower
  if (frontV0 - v0 > 0.14) {
    f.rbox(s, u0 + 0.02, v0, u1 - 0.02, frontV0 - 0.004, Y0, audH, brick, { top: wc(WARM_ROOF[0]) });
    f.barrelV(s, u0 + 0.05, u1 - 0.05, v0 + 0.03, frontV0 - 0.02, Y0 + audH, 0.055, wc(P.roofTones[2]), 8, 0, brick);
    const flyD = Math.min(0.18, (frontV0 - v0) * 0.45);
    if (flyD > 0.08) {
      f.rbox(s, u0 + 0.06, v0 + 0.01, u1 - 0.06, v0 + 0.01 + flyD, Y0 + audH + 0.002, FLOOR_H * (0.75 + 0.25 * (lv - 1)), shade(brick, 0.94), {
        top: wc(WARM_ROOF[1]),
      });
    }
  }

  // Ornate polychrome Deco headhouse
  f.rbox(s, u0, frontV0, u1, v1, Y0, headH, cream, { top: wc(WARM_ROOF[1]) });
  // Stepped Deco crown parapet
  const cw = (u1 - u0) * 0.56;
  f.rbox(s, -cw / 2, frontV0 + 0.02, cw / 2, v1 + 0.006, Y0 + headH, 0.048, burgundy, { top: gold });
  f.rbox(s, -cw * 0.28, frontV0 + 0.03, cw * 0.28, v1 + 0.01, Y0 + headH + 0.048, 0.032, gold);
  // Fluted vertical Deco pilasters & neon stripes on headhouse front
  for (const frac of [-0.36, -0.18, 0.18, 0.36]) {
    const pu = frac * (u1 - u0);
    f.face(s, pu, v1, 0, 1, -0.014, 0.014, Y0 + FLOOR_H * 1.15, Y0 + headH - 0.02, burgundy, 0, 0.008);
  }
  for (const frac of [-0.27, 0.27]) {
    coreGlowFace(c, frac * (u1 - u0), v1, 0, 1, -0.008, 0.008, Y0 + FLOOR_H * 1.25, Y0 + headH - 0.04, NEON_CYAN, UNLIT_GLASS, 0.01, 0.95);
  }

  // Trapezoidal / cantilevered Cinema Reader-Board Marquee + tall vertical "CINEMA" Neon Blade Sign (core glow)
  const mw = Math.min(0.46, (u1 - u0) * 0.72);
  const my = Y0 + FLOOR_H * 0.92;
  const mv1 = Math.min(hv - 0.022, v1 + 0.068);
  f.rbox(s, -mw / 2, v1 + 0.004, mw / 2, mv1, my, 0.042, burgundy, { top: gold });
  coreGlowFace(c, 0, mv1, 0, 1, -mw * 0.44, mw * 0.44, my + 0.007, my + 0.035, NEON_GOLD, P.white, 0.004, 0.98);
  coreGlowFace(c, -mw / 2, (v1 + mv1) / 2, -1, 0, -(mv1 - v1) * 0.38, (mv1 - v1) * 0.38, my + 0.007, my + 0.035, NEON_GOLD, P.white, 0.004, 0.95);
  coreGlowFace(c, mw / 2, (v1 + mv1) / 2, 1, 0, -(mv1 - v1) * 0.38, (mv1 - v1) * 0.38, my + 0.007, my + 0.035, NEON_GOLD, P.white, 0.004, 0.95);

  // Vertical Cinema Blade Sign rising above roofline
  const bladeY0 = my + 0.046;
  const bladeH = headH - FLOOR_H * 0.6;
  f.box(s, 0, bladeY0, v1 + 0.032, 0.026, bladeH, 0.056, burgundy, { top: gold });
  coreGlowBox(c, 0, bladeY0 + 0.012, v1 + 0.036, 0.032, bladeH - 0.024, 0.042, NEON_ROSE, UNLIT_GLASS, 0.98);

  // Island ticket booth + brass poster cases (detail)
  f.box(s, 0, Y0, v1 + 0.026, 0.056, my - Y0 - 0.003, 0.04, gold);
  coreGlowFace(c, 0, v1 + 0.046, 0, 1, -0.02, 0.02, Y0 + 0.032, my - 0.014, WARM_GLOW, UNLIT_GLASS, 0.003, 2.78);
  detail(f, () => {
    for (const side of [-1, 1]) {
      const pu = side * (u1 - u0) * 0.32;
      f.face(s, pu, v1, 0, 1, -0.036, 0.036, Y0 + 0.028, Y0 + 0.088, gold, 0, 0.006);
      f.face(s, pu, v1, 0, 1, -0.028, 0.028, Y0 + 0.034, Y0 + 0.082, side < 0 ? NEON_CYAN : NEON_ROSE, 0, 0.009);
    }
  });
  // stage door and vents on the back wall
  loadingBay(lot, wallOf(u0, v0, u1, v1, 2), Y0, { canopy: P.steelDark, coolers: true });
}

/** Brick-and-iron urban trattoria / bistro with a string-lit rooftop dining terrace & parasols. */
export function buildRooftopTrattoria(lot: Lot): void {
  const c = makeCtx(lot);
  const { f, s, hu, hv, wc } = c;
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(P.paving));

  const bw = Math.min(0.82, (hu - MARGIN) * 2);
  const bd = Math.min(0.78, (hv - MARGIN) * 2);
  const u0 = -bw / 2, u1 = bw / 2;
  const v1 = hv - MARGIN - 0.055, v0 = Math.max(-hv + MARGIN, v1 - bd);

  const brick = wc(tintCol(lot, pick([rgb('#9e4434'), rgb('#b0583e'), rgb('#8c3c30')], c.rnd(1)), 452));
  const trim = wc(P.limestone[2]);
  const awCol = wc(pick([rgb('#8c2832'), rgb('#2b6b48'), rgb('#bf5c28')], c.rnd(2)));

  const topY = windowedBlock(
    f,
    u0,
    v0,
    u1,
    v1,
    Y0,
    lot.level >= 3 ? 3 : 2,
    {
      wall: brick,
      trim,
      roof: wc(P.woodLight),
      bayW: 0.15,
      shop: true,
      shopUnits: true,
      piers: true,
      lit: c.lit,
      boarded: c.boarded,
      clutter: false,
    },
    c.seed
  );

  // Rooftop stair/kitchen pavilion at back + open timber dining deck with planters & glowing festoon string lights
  const deckY = topY + 0.003;
  const ku1 = u0 + (u1 - u0) * 0.34;
  const kv1 = v0 + (v1 - v0) * 0.42;
  f.rbox(s, u0 + 0.028, v0 + 0.028, ku1, kv1, deckY, FLOOR_H * 0.88, shade(brick, 0.95), { top: wc(WARM_ROOF[0]) });
  // Copper pizza/kitchen flue rising beside the rooftop kitchen
  f.cyl(c.m, ku1 + 0.022, deckY, v0 + 0.05, 0.012, FLOOR_H * 1.15, COPPER_KETTLE, 6);

  if (!c.boarded) {
    // Perimeter rooftop hedge planters inside the parapet
    f.rbox(s, u0 + 0.028, v1 - 0.052, u1 - 0.028, v1 - 0.028, deckY, 0.018, wc(P.wood), { top: wc(P.hedge) });
    f.rbox(s, u1 - 0.052, v0 + 0.028, u1 - 0.028, v1 - 0.056, deckY, 0.018, wc(P.wood), { top: wc(P.hedge) });

    // Overhead festoon light posts, catenary wires & glowing warm bulbs (core glow so rooftop glows from afar at night!)
    const fy = deckY + FLOOR_H * 0.72;
    for (const [pu, pv] of [
      [u0 + 0.04, v1 - 0.04],
      [u1 - 0.04, v1 - 0.04],
      [u1 - 0.04, v0 + 0.04],
    ]) {
      f.box(c.m, pu, deckY + 0.018, pv, 0.008, fy - (deckY + 0.018), 0.008, P.steelDark);
    }
    f.rbox(c.m, u0 + 0.044, v1 - 0.043, u1 - 0.044, v1 - 0.037, fy - 0.005, 0.005, P.steelDark);
    f.rbox(c.m, u1 - 0.043, v0 + 0.044, u1 - 0.037, v1 - 0.044, fy - 0.005, 0.005, P.steelDark);
    const bulbs = 4;
    for (let i = 0; i < bulbs; i++) {
      const bu = u0 + 0.09 + (i / (bulbs - 1)) * (u1 - u0 - 0.18);
      coreGlowBox(c, bu, fy - 0.021, v1 - 0.04, 0.014, 0.016, 0.014, WARM_GLOW, UNLIT_GLASS, 2.80);
    }

    detail(f, () => {
      // Rooftop parasols, bistro tables & sidewalk chalk sandwich board
      const nTables = Math.max(2, Math.round((u1 - u0) / 0.28));
      for (let i = 0; i < nTables; i++) {
        const tu = u0 + 0.12 + (i / Math.max(1, nTables - 1)) * Math.max(0.08, u1 - u0 - 0.24);
        const tv = (kv1 + v1) / 2;
        f.box(s, tu, deckY, tv, 0.036, 0.018, 0.036, wc(P.white));
        f.cyl(c.m, tu, deckY + 0.018, tv, 0.004, 0.044, P.steelDark, 4);
        f.cyl(s, tu, deckY + 0.056, tv, 0.044, 0.016, i % 2 === 0 ? awCol : wc(P.white), 6, 0.002);
      }
      // Sidewalk A-frame menu board
      f.box(s, u0 + 0.06, Y0, v1 + 0.034, 0.022, 0.032, 0.014, wc(P.timber));
    });
  }
  if (!c.boarded && hu > 0.65) {
    f.tree(-hu + 0.14, 0, 0.44, c.rnd(8));
    f.tree(hu - 0.14, 0, 0.44, c.rnd(9));
  }
  // kitchen deliveries at the back
  loadingBay(lot, wallOf(u0, v0, u1, v1, 2), Y0, { goods: true, canopy: wc(P.wood) });
}

/** Victorian / Milanese glass-roofed shopping arcade galleria with twin street pavilions & arched portal. */
export function buildVictorianArcade(lot: Lot): void {
  const c = makeCtx(lot);
  const { f, s, hu, hv, wc } = c;
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(P.limestone[2]));

  const sideIn = hu > 0.65 ? (hu - 0.5) * 0.14 : 0;
  const u0 = -hu + MARGIN + sideIn, u1 = hu - MARGIN - sideIn;
  const v0 = -hv + MARGIN + 0.02, v1 = hv - MARGIN - (hv > 0.65 ? 0.1 : 0.03);

  const stone = wc(tintCol(lot, pick(P.limestone, c.rnd(1)), 453, 0.7));
  const brick = wc(tintCol(lot, pick(P.bricks, c.rnd(2)), 454));
  const trim = wc(P.limestone[2]);
  const iron = wc(rgb('#34424a'));
  const fl = Math.min(4, 2 + Math.ceil(lot.level * 0.6));

  // Central glazed passage width (~32% of width) flanked by left & right masonry retail wings
  const spanU = u1 - u0;
  const passW = Math.max(0.2, Math.min(0.42, spanU * 0.32));
  const lw1 = -passW / 2, rw0 = passW / 2;

  const topL = windowedBlock(
    f,
    u0,
    v0,
    lw1,
    v1,
    Y0,
    fl,
    {
      wall: c.rnd(3) < 0.5 ? stone : brick,
      trim,
      roof: wc(P.slate),
      bayW: 0.14,
      shop: true,
      shopUnits: true,
      piers: true,
      lit: c.lit,
      boarded: c.boarded,
      clutter: false,
    },
    c.seed
  );
  windowedBlock(
    f,
    rw0,
    v0,
    u1,
    v1,
    Y0,
    fl,
    {
      wall: c.rnd(3) < 0.5 ? stone : brick,
      trim,
      roof: wc(P.slate),
      bayW: 0.14,
      shop: true,
      shopUnits: true,
      piers: true,
      lit: c.lit,
      boarded: c.boarded,
      clutter: false,
    },
    c.seed + 19
  );

  // Checkerboard mosaic arcade floor down the central passage (at Y0 + 0.002 -> top Y0 + 0.008)
  f.rbox(s, lw1 + 0.004, v0 + 0.004, rw0 - 0.004, v1 - 0.004, Y0, 0.006, wc(rgb('#e5dac4')));

  // Grand triumphal arched entry portals at front (+v) and rear (-v) + continuous glazed barrel vault above
  const portalY = topL - 0.02;
  const archW = passW + 0.04;
  // Front & back stone portal entablature bridges above the arch (proud of wing cornices by >= 0.008)
  f.rbox(s, -archW / 2, v1 - 0.036, archW / 2, v1 + 0.034, portalY - 0.055, 0.095, trim, { top: shade(trim, 1.05) });
  f.rbox(s, -archW / 2, v0 - 0.034, archW / 2, v0 + 0.036, portalY - 0.055, 0.095, trim, { top: shade(trim, 1.05) });

  // Glowing glazed triumphal lunette & continuous iron-and-glass barrel vault along V (sleek glass by day, warm atrium by night)
  const vaultRise = Math.max(0.08, passW * 0.42);
  const glassCol = c.wc(rgb('#6b8799'));
  f.barrelV(c.g, lw1 - 0.01, rw0 + 0.01, v0 - 0.012, v1 + 0.012, portalY + 0.04, vaultRise, glassCol, 10, c.on ? 2.55 : 0, iron);

  // Gold "GALLERIA" illuminated sign plaque on front portal + vault-suspended globe lanterns inside (core glow)
  coreGlowFace(c, 0, v1 + 0.034, 0, 1, -passW * 0.38, passW * 0.38, portalY - 0.038, portalY - 0.012, NEON_GOLD, P.gold, 0.004, 2.82);
  const lantY = Y0 + FLOOR_H * 1.15;
  const rodTop = portalY + 0.036 + vaultRise;
  for (const frac of [0.28, 0.72]) {
    const lv = v0 + frac * (v1 - v0);
    f.cyl(c.m, 0, lantY + 0.028, lv, 0.004, Math.max(0.03, rodTop - (lantY + 0.028)), iron, 4);
    coreGlowBox(c, 0, lantY, lv, 0.024, 0.028, 0.024, WARM_GLOW, UNLIT_GLASS, 2.80);
  }

  detail(f, () => {
    // Iron arch ribs over the glass barrel vault
    for (const frac of [0.2, 0.5, 0.8]) {
      const rv = v0 + frac * (v1 - v0);
      f.barrelV(c.m, lw1 - 0.014, rw0 + 0.014, rv - 0.007, rv + 0.007, portalY + 0.04, vaultRise + 0.004, iron, 8);
    }
  });
  // staff doors at the back of the two wings (the passage between them is open)
  for (const [a, b] of [[u0, lw1], [rw0, u1]] as const) {
    const wing = wallOf(a, v0, b, v1, 2);
    backDoor(lot, wing, 0, Y0, iron);
    detail(f, () => drainpipe(lot, wing, (a < 0 ? 1 : -1) * (wing.w / 2 - 0.022), Y0, topL - 0.064));
  }
}

/** Turn-of-the-century flagship corner department store with brass vitrines & domed corner clock rotunda. */
export function buildCornerDepartmentStore(lot: Lot): void {
  const c = makeCtx(lot);
  const { f, s, hu, hv, wc } = c;
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(P.limestone[2]));

  const frontSet = hv > 0.65 ? 0.1 : 0.035;
  const sideSet = hu > 0.65 ? 0.08 : 0.02;
  const u0 = -hu + MARGIN + sideSet, u1 = hu - MARGIN - sideSet;
  const v0 = -hv + MARGIN + sideSet * 0.5, v1 = hv - MARGIN - frontSet;

  const baseStone = wc(P.limestone[0]);
  const shaftWall = wc(tintCol(lot, pick([rgb('#d8c4a6'), rgb('#b55c44'), rgb('#cfc2ad')], c.rnd(1)), 455));
  const trim = wc(P.limestone[2]);
  const verdigris = wc(P.copper);
  const brass = wc(P.gold);
  const greenCanopy = wc(rgb('#265e46'));

  // 1.5-storey rusticated retail base + upper terracotta columned shaft
  const baseTop = windowedBlock(
    f,
    u0,
    v0,
    u1,
    v1,
    Y0,
    2,
    {
      wall: baseStone,
      trim,
      roof: wc(P.slate),
      bayW: 0.16,
      wFrac: 0.72,
      shop: true,
      awning: greenCanopy,
      awningSides: [0, 1],
      piers: true,
      lit: c.lit,
      boarded: c.boarded,
      clutter: false,
    },
    c.seed
  );

  const upFl = Math.min(4, 1 + lot.level + (lot.w * lot.h >= 4 ? 1 : 0));
  const inS = hu > 0.65 ? 0.12 : 0.048;
  const topY = windowedBlock(
    f,
    u0 + inS,
    v0 + inS,
    u1 - inS,
    v1 - inS,
    baseTop + 0.002,
    upFl,
    {
      wall: shaftWall,
      trim,
      roof: wc(WARM_ROOF[0]),
      bayW: 0.14,
      piers: true,
      lit: c.lit,
      boarded: c.boarded,
      clutter: false,
    },
    c.seed + 13
  );

  // Signature corner clock rotunda + verdigris copper dome on front-right (or corner-street) corner
  const corner = cornerSide(lot);
  const rotSide = corner === 3 ? -1 : 1;
  const rR = Math.min(0.14, Math.min(u1 - u0, v1 - v0) * 0.18);
  const rU = rotSide > 0 ? u1 - inS - rR * 0.55 : u0 + inS + rR * 0.55;
  const rV = v1 - inS - rR * 0.55;
  const drumH = FLOOR_H * 1.15;
  f.rbox(s, rU - rR * 1.05, rV - rR * 1.05, rU + rR * 1.05, rV + rR * 1.05, topY + 0.002, drumH, trim);
  const clockR = Math.min(rR * 0.56, drumH * 0.42);
  clockFace(f, rU, rV + rR * 1.05, 0, 1, topY + 0.002 + drumH * 0.52, clockR, c.on);
  clockFace(f, rU + rotSide * rR * 1.05, rV, rotSide, 0, topY + 0.002 + drumH * 0.52, clockR, c.on);
  domeOnDrum(f, rU, rV, topY + 0.002 + drumH, rR * 0.92, 0.035, trim, verdigris, false, c.lit);

  // Brass corner marquee (with steady warm under-marquee soffit strip) & framed rooftop atrium skylight
  const skU = -rotSide * (u1 - inS - (u0 + inS)) * 0.16;
  const skV = (v0 + inS + (v1 - inS)) / 2 - 0.04;
  const skW = Math.min(0.24, (u1 - u0 - inS * 2) * 0.34);
  const skD = Math.min(0.22, (v1 - v0 - inS * 2) * 0.32);
  if (skW > 0.09 && skD > 0.09) {
    f.rbox(c.m, skU - skW / 2, skV - skD / 2, skU + skW / 2, skV + skD / 2, topY + 0.003, 0.012, brass);
    f.rbox(c.g, skU - skW * 0.43, skV - skD * 0.43, skU + skW * 0.43, skV + skD * 0.43, topY + 0.015, 0.02, c.boarded ? rgb('#232a33') : rgb('#6e8ea0'), { e: c.on ? 2.54 : 0 });
  }
  if (!c.boarded) {
    f.rbox(c.m, -0.14, v1 + 0.014, 0.14, v1 + 0.06, Y0 + FLOOR_H * 1.28, 0.012, brass);
    if (c.on) {
      f.box(c.e, 0, Y0 + FLOOR_H * 1.28 - 0.006, v1 + 0.038, 0.22, 0.005, 0.012, WARM_GLOW, { e: 2.78 });
    }
    lampPost(f, -hu + 0.09, hv - 0.045, Y0, 0.085, c.on);
    lampPost(f, hu - 0.09, hv - 0.045, Y0, 0.085, c.on);
    detail(f, () => {
      // Corner flagpole with civic pennant on opposite roof corner
      f.cyl(c.m, -rotSide * (u1 - inS - 0.06), topY + 0.002, v1 - inS - 0.06, 0.005, 0.12, P.white, 5);
      f.box(s, -rotSide * (u1 - inS - 0.06) + 0.024, topY + 0.095, v1 - inS - 0.06, 0.044, 0.024, 0.004, greenCanopy);
    });
  }
  // goods entrance at the back
  loadingBay(lot, wallOf(u0, v0, u1, v1, 2), Y0, { goods: true, canopy: P.steelDark, coolers: true });
}

/** SimCity 3000 Postmodern rose-granite & teal-glass mid-rise office with split vaulted crown & lit oculus. */
export function buildPostmodernVaultOffice(lot: Lot): void {
  const c = makeCtx(lot);
  const { f, s, hu, hv, wc } = c;
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(P.limestone[2]));

  const area = lot.w * lot.h;
  const ins = area >= 4 ? 0.14 : 0.03;
  const u0 = -hu + MARGIN + ins, u1 = hu - MARGIN - ins;
  const v0 = -hv + MARGIN + ins * 0.7, v1 = hv - MARGIN - 0.05 - ins;

  const granite = wc(tintCol(lot, pick(POSTMOD_GRANITE, c.rnd(1)), 456, 0.85));
  const trim = wc(rgb('#e6dcd2'));
  const teal = wc(TEAL_GLASS);

  // Double-height colonnaded Postmodern podium with giant central keyhole arch
  const podH = FLOOR_H * 1.75;
  plinth(f, u0, v0, u1, v1, Y0, 0.03, shade(granite, 0.82), 0.006);
  f.rbox(s, u0, v0, u1, v1, Y0, podH, shade(granite, 0.92), { top: trim });
  archFace(f, c.on ? c.e : c.g, 0, v1, 0, 1, 0, Math.min(0.16, (u1 - u0) * 0.24), Y0 + 0.032, Y0 + podH - 0.02, teal, c.on ? 3.45 : 0, 0.005, 8);
  windowsAround(f, u0, v0, u1, v1, [Y0 + 0.038], c.seed, { bays: 4, wFrac: 0.56, winH: podH * 0.62, col: teal, lit: c.lit, office: true }, [1, 2, 3]);
  const podTop = cornice(f, u0, v0, u1, v1, Y0 + podH, trim, 0.016, 0.022);

  // Rose-granite & teal-glass gridded mid-rise shaft
  const shaftIn = (u1 - u0) * 0.08;
  const su0 = u0 + shaftIn, su1 = u1 - shaftIn, sv0 = v0 + shaftIn, sv1 = v1 - shaftIn;
  const shaftFl = Math.min(7, 3 + lot.level * 2 + (area >= 4 ? 1 : 0));
  const topY = windowedBlock(
    f,
    su0,
    sv0,
    su1,
    sv1,
    podTop,
    shaftFl,
    {
      wall: granite,
      trim,
      roof: trim,
      win: teal,
      bayW: 0.13,
      wFrac: 0.68,
      piers: true,
      office: true,
      lit: c.lit,
      boarded: c.boarded,
      entrance: false,
      clutter: false,
    },
    c.seed + 9
  );

  // Iconic Postmodern split-pediment / barrel-vaulted temple crown with glowing circular oculus (core glow)
  const cw = (su1 - su0) * 0.86;
  const crownH = Math.min(0.18, cw * 0.28);
  const legW = cw * 0.28;
  // Twin flanking pediment piers
  f.rbox(s, -cw / 2, sv0 + 0.02, -cw / 2 + legW, sv1 - 0.01, topY + 0.002, crownH * 0.78, granite, { top: trim });
  f.rbox(s, cw / 2 - legW, sv0 + 0.02, cw / 2, sv1 - 0.01, topY + 0.002, crownH * 0.78, granite, { top: trim });
  // Central teal-and-granite barrel vault rising between the piers
  const vw = cw - legW * 2 + 0.02;
  f.barrelV(s, -vw / 2, vw / 2, sv0 + 0.025, sv1 - 0.005, topY + 0.002, crownH, granite, 10, 0, trim);
  // True sculpted gilded circular oculus on both front (+v) and back (-v) tympanums (core glow, zero clock hands)
  const ocR = Math.min(0.055, vw * 0.28);
  const ocY = topY + crownH * 0.46;
  const emitOculus = (vFace: number, nv: 1 | -1): void => {
    const seg = 10;
    const rimV = vFace + nv * 0.004;
    const glassV = vFace + nv * 0.007;
    const oCol = c.on ? WARM_GLOW : teal;
    const oBat = c.on ? c.e : c.g;
    const oE = c.on ? 2.82 : 0;
    for (let i = 0; i < seg; i++) {
      const a0 = (i / seg) * Math.PI * 2;
      const a1 = ((i + 1) / seg) * Math.PI * 2;
      const c0 = Math.cos(a0), s0 = Math.sin(a0);
      const c1 = Math.cos(a1), s1 = Math.sin(a1);
      const rOut = ocR * 1.14, rIn = ocR * 0.88;
      if (nv > 0) {
        f.quad(c.m, [c0 * rIn, ocY + s0 * rIn, rimV], [c0 * rOut, ocY + s0 * rOut, rimV], [c1 * rOut, ocY + s1 * rOut, rimV], [c1 * rIn, ocY + s1 * rIn, rimV], P.gold);
        f.tri(oBat, [0, ocY, glassV], [c0 * rIn, ocY + s0 * rIn, glassV], [c1 * rIn, ocY + s1 * rIn, glassV], oCol, oE);
      } else {
        f.quad(c.m, [c1 * rIn, ocY + s1 * rIn, rimV], [c1 * rOut, ocY + s1 * rOut, rimV], [c0 * rOut, ocY + s0 * rOut, rimV], [c0 * rIn, ocY + s0 * rIn, rimV], P.gold);
        f.tri(oBat, [0, ocY, glassV], [c1 * rIn, ocY + s1 * rIn, glassV], [c0 * rIn, ocY + s0 * rIn, glassV], oCol, oE);
      }
    }
  };
  emitOculus(sv1 - 0.005, 1);
  emitOculus(sv0 + 0.025, -1);
  detail(f, () => {
    // Twin Postmodern portal columns framing the double-height keyhole entrance
    const colOff = Math.min(0.18, (u1 - u0) * 0.27);
    for (const sgn of [-1, 1]) {
      f.cyl(s, sgn * colOff, Y0 + 0.03, v1 + 0.018, 0.014, podH - 0.032, trim, 6);
    }
    if (!c.boarded && area >= 4) {
      for (const pu of [-hu + 0.14, hu - 0.14]) {
        f.box(s, pu, Y0, hv - 0.06, 0.052, 0.018, 0.052, granite);
        f.box(s, pu, Y0 + 0.018, hv - 0.06, 0.04, 0.016, 0.04, wc(P.hedge));
      }
    }
  });
  // service entrance at the back
  loadingBay(lot, wallOf(u0, v0, u1, v1, 2), Y0, { canopy: P.steelDark });
}

/* ------------------------------------------------------------------------------------------ */
/* 3. Industrial Collectibles                                                                  */
/* ------------------------------------------------------------------------------------------ */

/** Classic SimCity vintage auto service station & body shop with forecourt canopy, pumps & hydraulic lift bay. */
export function buildServiceGarage(lot: Lot): void {
  const c = makeCtx(lot);
  const { f, s, hu, hv, wc } = c;
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(P.asphalt));

  const bw = Math.min(0.84, (hu - MARGIN) * 2);
  const bd = Math.min(0.84, (hv - MARGIN) * 2);
  const u0 = -bw / 2, u1 = bw / 2;
  // Garage sits on back 55% of parcel; front 45% is the paved service forecourt with canopy
  const v0 = -bd / 2;
  const gv1 = v0 + bd * 0.54;
  const v1 = Math.min(hv - 0.06, bd / 2);

  const enamel = wc(ENAMEL_WHITE);
  const stripe = wc(pick(GARAGE_ACCENT, c.rnd(1)));
  const trim = wc(P.steel);
  const h = FLOOR_H * (lot.level >= 2 ? 1.45 : 1.28);

  plinth(f, u0, v0, u1, gv1, Y0, 0.022, wc(P.concrete[2]), 0.004);
  f.rbox(s, u0, v0, u1, gv1, Y0, h, enamel, { top: wc(WARM_ROOF[0]) });
  // Streamline racing-stripe parapet bands around top of garage
  f.rbox(s, u0 - 0.008, v0 - 0.008, u1 + 0.008, gv1 + 0.008, Y0 + h - 0.034, 0.014, stripe);
  f.rbox(s, u0 - 0.01, v0 - 0.01, u1 + 0.01, gv1 + 0.01, Y0 + h - 0.014, 0.016, enamel);

  // Office corner glass window + two wide service bay doors
  const offW = (u1 - u0) * 0.28;
  windowRows(f, u0 + 0.015, v0, u0 + offW, gv1, 0, [Y0 + 0.026], c.seed, {
    bays: 2,
    wFrac: 0.82,
    winH: h * 0.56,
    lit: c.lit,
    warm: true,
    noFloors: true,
  });
  const bayArea = u1 - (u0 + offW) - 0.03;
  const bayW = bayArea / 2;
  for (let b = 0; b < 2; b++) {
    const bc = u0 + offW + 0.015 + (b + 0.5) * bayW;
    const hw = bayW * 0.38;
    if (b === 0 && !c.boarded) {
      // Open lit service bay recess (steady warm shop floodlight)
      coreGlowFace(c, bc, gv1, 0, 1, -hw, hw, Y0 + 0.01, Y0 + h * 0.68, rgb('#3a4654'), rgb('#2a3036'), 0.005, 2.72);
    } else {
      // Glazed sectional roll-up door (dark glass by day, warm shop interior at night)
      f.face(s, bc, gv1, 0, 1, -hw, hw, Y0 + 0.01, Y0 + h * 0.68, trim, 0, 0.005);
      f.face(c.on ? c.e : c.g, bc, gv1, 0, 1, -hw * 0.86, hw * 0.86, Y0 + h * 0.38, Y0 + h * 0.56, P.winDay, c.on ? 2.55 : 0, 0.008);
    }
  }

  // Forecourt service canopy + glowing lollipop sign (core glow)
  if (v1 - gv1 > 0.16) {
    const cw = (u1 - u0) * 0.64;
    const cv0 = gv1 + 0.05, cv1 = Math.min(v1, gv1 + 0.28);
    const canY = Y0 + FLOOR_H * 1.12;
    for (const pu of [-cw * 0.32, cw * 0.32]) {
      f.box(c.m, pu, Y0 + 0.012, (cv0 + cv1) / 2, 0.018, canY - (Y0 + 0.012), 0.018, P.steel);
    }
    // Pump island curb
    f.rbox(s, -cw * 0.42, (cv0 + cv1) / 2 - 0.028, cw * 0.42, (cv0 + cv1) / 2 + 0.028, Y0, 0.012, wc(P.concrete[1]));
    f.box(s, 0, canY, (cv0 + cv1) / 2, cw, 0.028, cv1 - cv0, enamel, { noBottom: false, top: wc(WARM_ROOF[1]) });
    coreGlowFace(c, 0, cv1, 0, 1, -cw * 0.46, cw * 0.46, canY + 0.006, canY + 0.022, stripe, stripe, 0.004, 0.95);

    // Tall roadside lollipop petrol/service sign
    const signU = u0 + 0.045, signV = v1 - 0.02;
    f.cyl(c.m, signU, Y0, signV, 0.008, canY + 0.08, P.steel, 6);
    coreGlowBox(c, signU, canY + 0.065, signV, 0.056, 0.056, 0.016, NEON_GOLD, stripe, 0.95);

    detail(f, () => {
      if (!c.boarded) {
        // Twin vintage pumps + parked customer car + tyre stack
        for (const pu of [-cw * 0.14, cw * 0.14]) {
          f.box(s, pu, Y0 + 0.012, (cv0 + cv1) / 2, 0.024, 0.044, 0.018, stripe);
        }
        car(f, cw * 0.14, cv1 + 0.028 < hv - 0.05 ? cv1 + 0.028 : (cv0 + cv1) / 2 - 0.055, true, pick(P.cars, c.rnd(6)), Y0);
        for (let t = 0; t < 3; t++) {
          f.cyl(s, u1 - 0.045, Y0 + t * 0.012, gv1 + 0.032, 0.018, 0.011, rgb('#2a2c30'), 6);
        }
      }
    });
  } else {
    coreGlowBox(c, 0, Y0 + h - 0.02, gv1 + 0.014, 0.12, 0.022, 0.012, NEON_GOLD, stripe, 0.95);
  }
  // accent roof band and planters at the forecourt edge
  groundRect(f, u0 + 0.06, v0 + 0.07, u1 - 0.06, v0 + 0.12, stripe, 1, Y0 + h + 0.003);
  if (!c.boarded) for (const k of [-1, 1]) flowerPatch(f, k * (hu - 0.09), hv - 0.09, 0.045, k < 0 ? BLOOMS[1] : BLOOMS[0], HEDGE_DEEP);
}

/** Heritage red-brick stepped-gable brewhouse with copper brew kettles, grain silo & maltings kiln cowl. */
export function buildHeritageBrewery(lot: Lot): void {
  const c = makeCtx(lot);
  const { f, s, hu, hv, wc } = c;
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(P.paving));

  const u0 = -hu + MARGIN + 0.02, u1 = hu - MARGIN - 0.02;
  const v0 = -hv + MARGIN + 0.02, v1 = hv - MARGIN - 0.05;

  const brick = wc(tintCol(lot, pick([rgb('#9e4030'), rgb('#ad4f3a'), rgb('#8a382b')], c.rnd(1)), 457));
  const trim = wc(P.limestone[1]);
  const slate = wc(rgb('#547684'));
  const copper = wc(COPPER_KETTLE);

  // Split parcel into tall stepped-gable brewhouse (~62% width) + side kiln/silo yard (~38% width)
  const flip = c.rnd(2) < 0.5;
  const hallW = (u1 - u0) * 0.62;
  const hu0 = flip ? u1 - hallW : u0;
  const hu1 = flip ? u1 : u0 + hallW;
  const su0 = flip ? u0 : hu1 + 0.012;
  const su1 = flip ? hu0 - 0.012 : u1;

  const fl = Math.min(4, 2 + Math.ceil(lot.level * 0.6));
  const topHall = windowedBlock(
    f,
    hu0,
    v0,
    hu1,
    v1,
    Y0,
    fl,
    {
      wall: brick,
      trim,
      roof: slate,
      bayW: 0.16,
      wFrac: 0.56,
      piers: true,
      bands: false,
      lit: c.lit,
      boarded: c.boarded,
      cornice: false,
      parapet: false,
      entrance: false,
      clutter: false,
    },
    c.seed
  );

  // Tall glazed ground-floor brewhouse arch showcasing gleaming copper brew kettles behind glass (proud of piers/lintels)
  const hm = (hu0 + hu1) / 2;
  const archHW = Math.min(0.16, hallW * 0.34);
  archFace(f, c.on ? c.e : c.g, hm, v1, 0, 1, 0, archHW, Y0 + 0.032, Y0 + FLOOR_H * 1.42, P.winDay, c.on ? 2.76 : 0, 0.013, 8);
  // Copper kettle silhouettes proud inside window frame (near-only)
  detail(f, () => {
    for (const du of [-archHW * 0.42, archHW * 0.42]) {
      f.cyl(c.m, hm + du, Y0 + 0.034, v1 - 0.016, archHW * 0.28, FLOOR_H * 0.68, copper, 8);
      f.dome(c.m, hm + du, Y0 + 0.034 + FLOOR_H * 0.68, v1 - 0.016, archHW * 0.28, copper, 8, 2, 0.9);
    }
  });

  // Dutch crow-stepped brick gable + glowing amber brewery crest medallion (core glow)
  const gh = Math.min(0.16, hallW * 0.38);
  pitchedRoof(f, hu0, v0, hu1, v1 - 0.006, topHall, gh, slate, {
    kind: 'gable',
    ridgeU: false,
    overhang: 0.001,
    gableWall: brick,
    trim,
    dormers: 0,
  });
  steppedGable(f, hu0, hu1, v1, topHall - 0.003, gh, brick, trim, 5);
  coreGlowBox(c, hm, topHall + gh * 0.38, v1 + 0.013, 0.048, 0.048, 0.012, AMBER_GLOW, copper, 2.80);

  // Side maltings kiln with pagoda ventilator cowl + stainless/copper grain silo + wooden barrel stack
  if (su1 - su0 > 0.14) {
    const sm = (su0 + su1) / 2;
    const kv1 = v0 + (v1 - v0) * 0.56;
    const kilnH = FLOOR_H * 1.65;
    f.rbox(s, su0, v0, su1, kv1, Y0, kilnH, shade(brick, 0.95), { top: slate });
    // Steep pyramidal kiln roof + white pagoda vent cowl
    const pyrH = Math.min(0.14, (su1 - su0) * 0.65);
    pitchedRoof(f, su0, v0, su1, kv1, Y0 + kilnH, pyrH, slate, { kind: 'hip', overhang: 0.014, trim });
    const kmV = (v0 + kv1) / 2;
    f.cyl(s, sm, Y0 + kilnH + pyrH - 0.01, kmV, 0.024, 0.055, P.white, 6, 0.014);
    f.cyl(c.m, sm, Y0 + kilnH + pyrH + 0.045, kmV, 0.032, 0.018, copper, 6, 0.004);

    // Cylindrical grain silo in front yard + stacked oak barrels
    const siloR = Math.min(0.085, (su1 - su0) * 0.36);
    const siloV = kv1 + 0.05 + siloR;
    if (siloV + siloR < v1 + 0.02) {
      f.cyl(c.m, sm, Y0, siloV, siloR, FLOOR_H * 2.05, wc(rgb('#c6ccd2')), 10);
      f.cyl(c.m, sm, Y0 + FLOOR_H * 2.05, siloV, siloR * 1.02, 0.042, copper, 10, 0.006);
    }
    if (!c.boarded) {
      detail(f, () => cargoCrates(f, sm, v1 - 0.02, Y0, c.seed + 5, { count: 2, scale: 0.68, barrels: true }));
    }
  }
  // Tall brick brewery smokestack at rear corner
  const chX = flip ? hu1 - 0.06 : hu0 + 0.06;
  f.cyl(s, chX, Y0 + FLOOR_H, v0 + 0.06, 0.032, topHall - Y0 + 0.22, shade(brick, 0.88), 8, 0.022, trim);
  // dray door at the back
  loadingBay(lot, wallOf(u0, v0, u1, v1, 2), Y0, { goods: true, canopy: wc(P.wood) });
}

/* ------------------------------------------------------------------------------------------ */
/* Exported catalogue & picker (salts 451–459)                                                 */
/* ------------------------------------------------------------------------------------------ */

export interface Sc3kVariantEntry {
  name: string;
  fn: LotBuilder;
  st: StructureType;
  eras: number[];
}

export const SC3K_VARIANTS: readonly Sc3kVariantEntry[] = [
  { name: 'craftsmanBungalow', fn: buildCraftsmanBungalow, st: 'house', eras: [3, 4, 5] },
  { name: 'tudorRevivalHouse', fn: buildTudorRevivalHouse, st: 'house', eras: [3, 4, 5] },
  { name: 'butterflyMcmHouse', fn: buildButterflyMcmHouse, st: 'house', eras: [4, 5] },
  { name: 'paintedLadiesRow', fn: buildPaintedLadiesRow, st: 'townhouse', eras: [3, 4, 5] },
  { name: 'bauhausTerraceRow', fn: buildBauhausTerraceRow, st: 'townhouse', eras: [4, 5] },
  { name: 'spanishCourtyardVilla', fn: buildSpanishCourtyardVilla, st: 'villa', eras: [3, 4, 5] },
  { name: 'decoZigguratApartment', fn: buildDecoZigguratApartment, st: 'apartment', eras: [3, 4, 5] },
  { name: 'boscoTerraceApartment', fn: buildBoscoTerraceApartment, st: 'apartment', eras: [4, 5] },
  { name: 'cornerBodega', fn: buildCornerBodega, st: 'market', eras: [3, 4, 5] },
  { name: 'neonCinemaPalace', fn: buildNeonCinemaPalace, st: 'tavern', eras: [3, 4, 5] },
  { name: 'rooftopTrattoria', fn: buildRooftopTrattoria, st: 'tavern', eras: [4, 5] },
  { name: 'victorianArcade', fn: buildVictorianArcade, st: 'emporium', eras: [3, 4, 5] },
  { name: 'cornerDepartmentStore', fn: buildCornerDepartmentStore, st: 'emporium', eras: [3, 4] },
  { name: 'postmodernVaultOffice', fn: buildPostmodernVaultOffice, st: 'office_tower', eras: [4, 5] },
  { name: 'serviceGarage', fn: buildServiceGarage, st: 'workshop', eras: [4, 5] },
  { name: 'heritageBrewery', fn: buildHeritageBrewery, st: 'factory', eras: [3, 4, 5] },
];

/**
 * Picks a SimCity 3000 collectible archetype on lots left on the base design by earlier pickers,
 * keeping ~50–60% on the base design so every block mixes base + AD5 + SC3K collectibles.
 * Uses only reserved salts 451–459 (the picker reads 451–452; builders read 451–452 for tints and 458–459 via makeCtx).
 */
export function pickSc3kVariant(st: StructureType, lot: Lot, d: VisualDistrict): LotBuilder | null {
  const era = lot.era;
  if (era < 3) return null;
  // Historic old town and mythic Living Pantheon wards keep their dedicated architectural themes
  if (d === 'oldtown' || lot.theme === 'living_pantheon') return null;
  // Preserve pinned level-3 explicit-theme silhouette coordinates tested by graphicsMeshAndCache
  if (lot.level >= 3 && lot.theme !== 'auto_era' && (st === 'apartment' || st === 'office_tower')) return null;

  const gate = lot.r(451);
  const pickRoll = lot.r(452);
  const customRng = Math.abs(pickRoll - hash01(lot.tx, lot.ty, 452)) > 1e-9;
  const chooseFrom = (pool: readonly LotBuilder[], salt: number): LotBuilder =>
    customRng ? pool[Math.min(pool.length - 1, Math.floor(pickRoll * pool.length))] : stratifiedPick(pool, ...latticeXY(lot), salt);
  const area = lot.w * lot.h;
  const small = area <= 2;
  const mediumOrSmaller = area <= 4;
  if (!mediumOrSmaller) return null;

  // Respect explicit district archTheme overrides
  if (lot.theme === 'classical_mediterranean') {
    if (st === 'villa') return gate < 0.48 ? buildSpanishCourtyardVilla : null;
    if (st === 'emporium') return gate < 0.45 ? buildVictorianArcade : null;
    if (st === 'tavern' && era >= 4 && small && d !== 'financial') return gate < 0.42 ? buildRooftopTrattoria : null;
    return null;
  }
  if (lot.theme === 'glass_metropolis') {
    if (era < 4) return null;
    if (st === 'house') return gate < 0.44 ? buildButterflyMcmHouse : null;
    if (st === 'townhouse') return gate < 0.44 ? buildBauhausTerraceRow : null;
    if (st === 'apartment' && lot.level <= 2) return gate < 0.44 ? buildBoscoTerraceApartment : null;
    if (st === 'office_tower' && lot.level <= 2) return gate < 0.4 ? buildPostmodernVaultOffice : null;
    if (st === 'workshop' && small) return gate < 0.42 ? buildServiceGarage : null;
    return null;
  }

  const brickDecoOnly = lot.theme === 'brick_art_deco';

  switch (st) {
    case 'house': {
      if (gate >= 0.42) return null;
      if (era === 3 || brickDecoOnly) return chooseFrom([buildCraftsmanBungalow, buildTudorRevivalHouse], 452);
      return chooseFrom([buildCraftsmanBungalow, buildTudorRevivalHouse, buildButterflyMcmHouse], 453);
    }
    case 'townhouse': {
      if (gate >= 0.44) return null;
      if (era === 3 || brickDecoOnly) return buildPaintedLadiesRow;
      return chooseFrom([buildPaintedLadiesRow, buildBauhausTerraceRow], 454);
    }
    case 'villa': {
      return gate < 0.42 ? buildSpanishCourtyardVilla : null;
    }
    case 'apartment': {
      if (gate >= 0.44) return null;
      if (era === 3 || brickDecoOnly) return buildDecoZigguratApartment;
      return chooseFrom([buildDecoZigguratApartment, buildBoscoTerraceApartment], 455);
    }
    case 'market': {
      if (d === 'financial' || !small) return null;
      return gate < 0.45 ? buildCornerBodega : null;
    }
    case 'tavern': {
      if (d === 'financial') return null;
      if (gate >= 0.48) return null;
      // Trattoria only fits small lots; larger lots get the (width-scaled) cinema about half the time, else base design
      if (!small) return pickRoll < 0.5 ? buildNeonCinemaPalace : null;
      if (era === 3) return buildNeonCinemaPalace;
      return chooseFrom([buildNeonCinemaPalace, buildRooftopTrattoria], 456);
    }
    case 'emporium': {
      if (gate >= 0.48) return null;
      if (era <= 4 && d !== 'financial') {
        return chooseFrom([buildVictorianArcade, buildCornerDepartmentStore], 457);
      }
      return buildVictorianArcade;
    }
    case 'office_tower': {
      if (era < 4 || lot.level > 2) return null;
      return gate < 0.44 ? buildPostmodernVaultOffice : null;
    }
    case 'workshop': {
      if (era < 4 || !small) return null;
      return gate < 0.45 ? buildServiceGarage : null;
    }
    case 'factory': {
      return gate < 0.42 ? buildHeritageBrewery : null;
    }
    default:
      return null;
  }
}
