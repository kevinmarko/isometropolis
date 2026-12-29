/**
 * District archetypes (docs/features/buildings-districts.md):
 *  - glass curtain-wall office (financial core)
 *  - brick warehouse converted to lofts (port fringe / converted warehouses)
 *  - corrugated-metal port shed (port district warehouses)
 *  - harbour gantry crane (port quays) and marina pontoons with berthed boats (leisure quays)
 *
 * Everything is merged vertex-coloured geometry through the shared `Frame`. Sub-pixel detail (ribs, fins,
 * fire escapes, masts, cleats) goes through `detail()` so the far LOD stays cheap. Nothing is emissive
 * unless `lot.lit > 0` (dark-lot invariant); lamps / signs that must stay on use e >= 0.9.
 */
import { tileCornerHeights } from '../coords3d.ts';
import {
  FLOOR_H,
  Frame,
  Lot,
  MARGIN,
  P,
  RGB,
  SIDE_N,
  WATER_Y,
  awning,
  beacon,
  container,
  detail,
  stripedAwning,
  hash01,
  hasLod,
  jitteredCore,
  lampPost,
  mix,
  neighborLocalSides,
  streetSides,
  streetRun,
  pad,
  parapet,
  pick,
  rgb,
  roofClutter,
  rowYs,
  shade,
  terracottaRoof,
  tintCol,
  waterTank,
  weatherCol,
  windowRows,
  windowsAround,
  AWNINGS_X,
  PASTEL_ROW,
  arcadeFront,
  balconyRow,
  bayStack,
  chimneyStack,
  cornerSide,
  cornerTurret,
  mansard,
  pitchedRoof,
  roofDeck,
  roofGarden,
  windowedBlock,
  car,
  decoCrown,
  gardenPool,
  lawn,
  emitFrontageProp,
  glassTint,
  cityRoof,
} from './kit.ts';
import { groundRect } from './homeVariants.ts';
import { AMBER_LIT, COOL_LIT, WARM_LIT, dayGlassTint, emitLoft, rectRing, type Pt2 } from './world/shared.ts';

/** Steady architectural illuminated clock dial (e = 2.86, never neon-flickering) with bezel and hands. */
function steadyClockFace(f: Frame, cu: number, cv: number, nu: number, nv: number, y: number, r: number, isLit: boolean): void {
  const tu = nv, tv = -nu;
  const seg = 10;
  const bz: [number, number, number] = [cu + nu * 0.004, y, cv + nv * 0.004];
  const dl: [number, number, number] = [cu + nu * 0.007, y, cv + nv * 0.007];
  const rimCol = rgb('#4a3c28');
  const dialCol = isLit ? rgb('#efe6c8') : shade(rgb('#efe6c8'), 0.72);
  for (let i = 0; i < seg; i++) {
    const a0 = (i / seg) * Math.PI * 2, a1 = ((i + 1) / seg) * Math.PI * 2;
    const rb = (a: number): [number, number, number] => [bz[0] + tu * Math.cos(a) * (r + 0.004), y + Math.sin(a) * (r + 0.004), bz[2] + tv * Math.cos(a) * (r + 0.004)];
    const pd = (a: number): [number, number, number] => [dl[0] + tu * Math.cos(a) * r, y + Math.sin(a) * r, dl[2] + tv * Math.cos(a) * r];
    f.tri(f.b.m, bz, rb(a0), rb(a1), rimCol);
    f.tri(isLit ? f.b.e : f.b.s, dl, pd(a0), pd(a1), dialCol, isLit ? 2.86 : 0);
  }
  f.face(f.b.s, cu, cv, nu, nv, -r * 0.08, r * 0.08, y - r * 0.06, y + r * 0.78, rgb('#232528'), 0, 0.01);
  f.face(f.b.s, cu, cv, nu, nv, -r * 0.06, r * 0.56, y - r * 0.07, y + r * 0.07, rgb('#232528'), 0, 0.011);
}
import { archFace } from './heroKit.ts';
import {
  WinRow,
  acUnit,
  backDoor,
  backYard,
  banner,
  barrelAndCrate,
  brickCourse,
  doorHood,
  drainpipe,
  hangingSign,
  loadingBay,
  pavementTable,
  quoins,
  rear0,
  roofPlanter,
  satDish,
  shopSign,
  wallLantern,
  wallOf,
  windowTrim,
} from './modular.ts';

/* ------------------------------------------------------------------------------------------ */
/* Near-only street furniture shared by the district designs                                   */
/* ------------------------------------------------------------------------------------------ */
/** Row of stainless / cast bollards along the street edge. */
function bollards(f: Frame, u0: number, u1: number, v: number, y = 0.008): void {
  detail(f, () => {
    const n = Math.max(3, Math.round((u1 - u0) / 0.07));
    for (let i = 0; i <= n; i++) f.box(f.b.m, u0 + (i / n) * (u1 - u0), y, v, 0.011, 0.028, 0.011, P.steel);
  });
}

/** Aerial mast with two cross-arms; its foot must stand on a roof. */
function mast(f: Frame, u: number, y: number, v: number): void {
  detail(f, () => {
    f.box(f.b.m, u, y, v, 0.006, 0.12, 0.006, P.steelDark);
    f.box(f.b.m, u, y + 0.085, v, 0.044, 0.004, 0.004, P.steelDark);
    f.box(f.b.m, u, y + 0.108, v, 0.03, 0.004, 0.004, P.steelDark);
  });
}

/** Bottom of upper window row `k` (0 = first floor) of a kit block starting at `base`. */
function upperRow(base: number, shop: boolean, k: number): number {
  return base + FLOOR_H * (shop ? 1.5 : 1) + k * FLOOR_H + 0.025;
}

/* ------------------------------------------------------------------------------------------ */
/* Glass curtain-wall office                                                                   */
/* ------------------------------------------------------------------------------------------ */
const CW_SPANDREL = rgb('#33404b');
const CW_TOP = rgb('#c6dbe2');
const CW_BOT = rgb('#5f7d8c');
const CW_FIN = rgb('#d9dfe3');
const CW_STEEL = rgb('#4b545c');
const DARK_GLASS = rgb('#2e3a44');


/** One curtain-wall volume: spandrel core, near-full-height glass panes, metal fins. Returns top y. */
function curtainVolume(
  lot: Lot,
  u0: number,
  v0: number,
  u1: number,
  v1: number,
  y: number,
  floors: number,
  tint: RGB,
  seed: number,
  sides: number[],
  boarded: boolean,
  fins: boolean
): number {
  const f = lot.f;
  const lit = boarded ? 0 : lot.lit;
  const h = floors * FLOOR_H + 0.02;
  f.rbox(f.b.s, u0, v0, u1, v1, y, h, boarded ? rgb('#232a33') : CW_SPANDREL, { top: P.flatRoof[2] });
  const ys = rowYs(y, floors, FLOOR_H, 0.012);
  const rowCol = (r: number, rows: number): RGB => {
    if (boarded) return rgb('#232a33');
    const t = rows > 1 ? r / (rows - 1) : 0.5;
    if (t > 0.72) return mix(tint, CW_TOP, ((t - 0.72) / 0.28) * 0.85);
    if (t < 0.15) return mix(CW_BOT, tint, t / 0.15);
    return tint;
  };
  for (const d of sides) {
    const width = d === 0 || d === 2 ? u1 - u0 : v1 - v0;
    const bays = Math.max(2, Math.round(width / 0.085));
    windowRows(f, u0, v0, u1, v1, d, ys, seed + d * 13, { bays, wFrac: 0.93, winH: FLOOR_H * 0.82, lit, glass: true, rowCol, office: true });
    if (fins && !boarded) {
      // projecting vertical aluminium fins every second bay (near-only; sub-pixel when zoomed out)
      detail(f, () => {
        const [nu, nv] = SIDE_N[d];
        const cu = d === 1 ? u1 : d === 3 ? u0 : (u0 + u1) / 2;
        const cv = d === 0 ? v1 : d === 2 ? v0 : (v0 + v1) / 2;
        const bw = width / bays;
        for (let i = 0; i <= bays; i += 2) {
          const c = -width / 2 + i * bw;
          const fu = cu + nu * 0.011 + nv * c, fv = cv + nv * 0.011 - nu * c;
          f.box(f.b.m, fu, y + 0.02, fv, nu !== 0 ? 0.016 : 0.005, h - 0.026, nu !== 0 ? 0.005 : 0.016, CW_FIN);
        }
      });
    }
  }
  // slim aluminium crown band
  f.rbox(f.b.m, u0 - 0.006, v0 - 0.006, u1 + 0.006, v1 + 0.006, y + h - 0.012, 0.014, CW_FIN, { top: cityRoof(f, P.flatRoof[2]) });
  return y + h;
}

/**
 * Financial-core glass office: recessed glazed lobby on steel pilotis, then one of three massings:
 * sloped-crown slab, twin interlocking volumes (light + dark glass), or a notched L-plan slab.
 */
export function buildGlassOffice(lot: Lot): void {
  const { f, hu, hv, r, abandoned, damaged, level, density } = lot;
  const boarded = abandoned || damaged || lot.scorched;
  const lit = boarded ? 0 : lot.lit;
  const wc = (c: RGB): RGB => weatherCol(lot, c);
  const s = f.b.s;
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(P.limestone[2]));
  const area = lot.w * lot.h;
  const core = jitteredCore(lot, 412);
  const floors = Math.max(7, Math.min(20, Math.round(7 + 12 * core), 6 + level * 3 + density * 2 + (area >= 4 ? 4 : 0)));
  const u0 = -hu + MARGIN + 0.02, u1 = hu - MARGIN - 0.02, v0 = -hv + MARGIN + 0.02, v1 = hv - MARGIN - 0.02;
  const seed = lot.tx * 59 + lot.ty * 7;
  const tint = tintCol(lot, glassTint(f.cx, f.cz), 411, 0.95);

  // 1. Lobby: dark recessed glass box under an overhanging slab carried on pilotis
  const lobbyH = FLOOR_H * 1.6;
  const ins = 0.045;
  f.rbox(s, u0 + ins, v0 + ins, u1 - ins, v1 - ins, 0.008, lobbyH, CW_STEEL);
  for (const d of [0, 1, 2, 3]) {
    const span = d === 0 || d === 2 ? u1 - u0 - 2 * ins : v1 - v0 - 2 * ins;
    windowRows(f, u0 + ins, v0 + ins, u1 - ins, v1 - ins, d, [0.02], seed + 3 + d, { bays: Math.max(2, Math.round(span / 0.11)), wFrac: 0.9, winH: lobbyH - 0.03, lit, glass: true, warm: true, noFloors: true });
  }
  // corner pilotis outside detail() so cantilevered slab never visually floats at far LOD
  for (const pu of [u0 + 0.012, u1 - 0.012]) {
    for (const pv of [v0 + 0.012, v1 - 0.012]) f.box(f.b.m, pu, 0.008, pv, 0.016, lobbyH, 0.016, CW_FIN);
  }
  detail(f, () => {
    // mid-span pilotis along front and rear
    for (const pv of [v0 + 0.012, v1 - 0.012]) f.box(f.b.m, 0, 0.008, pv, 0.015, lobbyH, 0.015, CW_FIN);
    if (!boarded) {
      // entrance canopy blade + glass vestibule mullions + revolving door block
      f.rbox(f.b.m, -0.095, v1 - ins, 0.095, v1 + 0.034, 0.008 + FLOOR_H * 1.05, 0.008, CW_FIN);
      f.box(f.b.g, 0, 0.008, v1 - ins + 0.012, 0.052, FLOOR_H * 0.9, 0.024, DARK_GLASS);
      for (const du of [-0.026, 0.026]) f.box(f.b.m, du, 0.008, v1 - ins + 0.024, 0.005, FLOOR_H * 0.92, 0.005, CW_FIN);
      // plaza planters & benches framing the street entrance
      if (u1 - u0 >= 0.42) {
        for (const side of [-1, 1]) {
          const pu = side * Math.min(u1 - 0.08, 0.18);
          f.box(s, pu, 0.008, v1 + 0.024, 0.072, 0.018, 0.028, wc(P.limestone[1]));
          f.box(s, pu, 0.026, v1 + 0.024, 0.058, 0.014, 0.02, wc(P.hedge));
        }
      }
    }
  });
  loadingBay(lot, wallOf(u0 + ins, v0 + ins, u1 - ins, v1 - ins, 2), 0.008, { coolers: false, pipeTop: 0.008 + lobbyH - 0.004, canopy: CW_FIN });
  const y1 = 0.008 + lobbyH;
  const tFl = floors - 2;
  const arch = r(415);
  let topY: number;
  let crownRect: [number, number, number, number];
  if (arch < 0.4) {
    // Slab with sloped glass crown facing the street
    topY = curtainVolume(lot, u0, v0, u1, v1, y1, tFl, tint, seed, [0, 1, 2, 3], boarded, true);
    const rise = Math.min(0.16, (v1 - v0) * 0.28);
    const glassCol = boarded ? rgb('#232a33') : mix(tint, CW_TOP, 0.55);
    // wedge: high at the back (-v), low at the front (+v) — steady skylight glow (2.48)
    f.quad(f.b.g, [u0, topY, v1], [u1, topY, v1], [u1, topY + rise, v0], [u0, topY + rise, v0], glassCol, lit > 0 ? 2.48 : 0);
    f.quad(s, [u1, topY, v0], [u0, topY, v0], [u0, topY + rise, v0], [u1, topY + rise, v0], CW_SPANDREL);
    f.tri(s, [u1, topY, v1], [u1, topY, v0], [u1, topY + rise, v0], CW_SPANDREL);
    f.tri(s, [u0, topY, v0], [u0, topY, v1], [u0, topY + rise, v0], CW_SPANDREL);
    detail(f, () => {
      // roof ribs on the slope
      const n = Math.max(2, Math.round((u1 - u0) / 0.12));
      for (let i = 1; i < n; i++) {
        const u = u0 + (i / n) * (u1 - u0);
        f.quad(f.b.m, [u - 0.003, topY + 0.003, v1], [u + 0.003, topY + 0.003, v1], [u + 0.003, topY + rise + 0.003, v0], [u - 0.003, topY + rise + 0.003, v0], CW_FIN);
      }
    });
    if (lit > 0 && floors >= 12) beacon(f, (u0 + u1) / 2, v0 + 0.03, topY + rise, 0.06);
    if (!boarded && level >= 2) bollards(f, u0 + 0.04, u1 - 0.04, v1 + 0.05);
    return;
  } else if (arch < 0.72) {
    // Twin interlocking volumes: tall light-glass front block, lower dark-glass back block
    const um = u0 + (u1 - u0) * (0.52 + r(416) * 0.1);
    const vm = v0 + (v1 - v0) * 0.45;
    const backFl = Math.max(3, Math.round(tFl * 0.62));
    const backTop1 = curtainVolume(lot, um - 0.002, v0, u1, vm, y1, backFl, shade(DARK_GLASS, 1.7), seed + 31, [1, 2], boarded, false);
    // dark block's street and inner faces where they are visible above / beside the tall block
    topY = curtainVolume(lot, u0, vm, u1, v1, y1, tFl, tint, seed, [0, 1, 3, 2], boarded, true);
    const backTop2 = curtainVolume(lot, u0, v0, um - 0.002, vm, y1, Math.max(3, backFl - 2), shade(DARK_GLASS, 1.9), seed + 47, [2, 3], boarded, false);
    if (!boarded) {
      roofClutter(f, um - 0.002, v0, u1, vm, backTop1, seed + 33, {
        wall: P.concrete[1], lit, boarded, era: lot.era, style: lot.style, use: 'office', floors: backFl, green: r(418) < 0.35,
      });
      roofClutter(f, u0, v0, um - 0.002, vm, backTop2, seed + 49, {
        wall: P.concrete[1], lit, boarded, era: lot.era, style: lot.style, use: 'office', floors: Math.max(3, backFl - 2),
      });
    }
    crownRect = [u0, vm, u1, v1];
  } else {
    // Notched L-plan: a full-height corner recess with a sky garden on the setback
    const nu0 = u1 - (u1 - u0) * 0.38, nv0 = v1 - (v1 - v0) * 0.38;
    curtainVolume(lot, u0, v0, nu0, v1, y1, tFl, tint, seed, [0, 2, 3, 1], boarded, true);
    topY = curtainVolume(lot, nu0 + 0.002, v0, u1, nv0, y1, tFl, tint, seed + 7, [1, 2, 0], boarded, true);
    const lowFl = Math.max(2, Math.round(tFl * 0.35));
    const lowTop = curtainVolume(lot, nu0 + 0.002, nv0 + 0.002, u1, v1, y1, lowFl, shade(tint, 0.92), seed + 9, [0, 1], boarded, false);
    if (!boarded) {
      parapet(f, nu0 + 0.002, nv0 + 0.002, u1, v1, lowTop, 0.02, 0.008, CW_FIN);
      detail(f, () => {
        f.tree((nu0 + u1) / 2, (nv0 + v1) / 2, 0.36, r(417), false, lowTop);
      });
    }
    crownRect = [u0, v0, nu0, v1];
  }
  // mechanical penthouse + roof clutter on the tall block
  const [a0, b0, a1, b1] = crownRect;
  parapet(f, a0, b0, a1, b1, topY, 0.022, 0.01, CW_FIN);
  if (!boarded) roofClutter(f, a0, b0, a1, b1, topY, seed + 5, { wall: P.concrete[1], lit, boarded, era: lot.era, style: lot.style, use: 'office', floors });
  if (lit > 0 && floors >= 12) beacon(f, (a0 + a1) / 2, (b0 + b1) / 2, topY, 0.12);
  if (!boarded && level >= 2) {
    bollards(f, u0 + 0.04, u1 - 0.04, v1 + 0.05);
    // window-cleaning crane parked at the roof edge, then a dish
    detail(f, () => {
      f.box(f.b.m, a0 + 0.06, topY, b1 - 0.05, 0.035, 0.026, 0.03, CW_STEEL);
      f.box(f.b.m, a0 + 0.06, topY + 0.026, b1 - 0.025, 0.01, 0.008, 0.08, CW_FIN);
    });
    if (level >= 3) satDish(lot, a1 - 0.045, topY, b0 + 0.045);
  }
}

/* ------------------------------------------------------------------------------------------ */
/* Brick warehouse converted to lofts                                                          */
/* ------------------------------------------------------------------------------------------ */
const LOFT_BRICK: RGB[] = [rgb('#b0603f'), rgb('#9e5238'), rgb('#bd7248'), rgb('#a86646'), rgb('#965040')];
const LOFT_TRIM = rgb('#d8cbb2');
const LOFT_IRON = rgb('#2f3438');
const GHOST_SIGN = rgb('#e6dcc4');
const LOFT_FRAMES: RGB[] = [LOFT_IRON, rgb('#2f5d45'), rgb('#6e2b2b'), LOFT_IRON];

/**
 * Converted brick warehouse: tall-ceilinged loft floors with big steel-framed windows, a painted ghost sign,
 * a sawtooth roof with north lights, a roof deck with a water tank, a black steel fire escape and a
 * converted ground-floor cafe under a loading-dock canopy.
 */
export function buildLoftWarehouse(lot: Lot): void {
  const { f, hu, hv, r, abandoned, damaged } = lot;
  const s = f.b.s;
  const boarded = abandoned || damaged || lot.scorched;
  const lit = boarded ? 0 : lot.lit;
  const wc = (c: RGB): RGB => weatherCol(lot, c);
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(P.paving));
  const area = lot.w * lot.h;
  const floors = Math.min(7, 4 + Math.floor(r(420) * 2) + (area >= 4 ? 1 : 0) + (lot.level >= 3 ? 1 : 0));
  const fh = FLOOR_H * 1.18;
  const u0 = -hu + MARGIN, u1 = hu - MARGIN, v0 = -hv + MARGIN, v1 = hv - MARGIN - 0.03;
  const seed = lot.tx * 83 + lot.ty * 11;
  const wall = wc(tintCol(lot, pick(LOFT_BRICK, r(421)), 422));
  const trim = wc(LOFT_TRIM);
  const H = floors * fh + 0.03;
  const y0 = 0.008;
  // AD5 colourways: steel window frames painted black, bottle green or oxblood
  const frame = pick(LOFT_FRAMES, r(425));
  const penthouse = !boarded && r(424) < 0.4;

  // massing + stone base course + corbelled brick cornice
  f.rbox(s, u0, v0, u1, v1, y0, H - 0.002, wall, { top: shade(wall, 0.7) }); // 2 mm under the cornice top: no coplanar roof
  f.rbox(s, u0 - 0.006, v0 - 0.006, u1 + 0.006, v1 + 0.006, y0, 0.035, wc(shade(P.limestone[3], 0.86)));
  f.rbox(s, u0 - 0.01, v0 - 0.01, u1 + 0.01, v1 + 0.01, y0 + H - 0.03, 0.03, shade(wall, 0.82), { top: wc(rgb('#a8927c')) });
  // floor string courses every two floors (warehouse floor plates)
  for (let k = 2; k < floors; k += 2) {
    f.rbox(s, u0 - 0.004, v0 - 0.004, u1 + 0.004, v1 + 0.004, y0 + k * fh - 0.004, 0.008, shade(wall, 0.86));
  }
  // big steel-framed windows (segmental arches read as tall panes with a pale lintel)
  const ys = rowYs(y0 + fh, floors - 1, fh, 0.03);
  for (const d of [0, 1, 2, 3]) {
    const width = d === 0 || d === 2 ? u1 - u0 : v1 - v0;
    windowRows(f, u0, v0, u1, v1, d, ys, seed + d, {
      bays: Math.max(2, Math.round(width / 0.13)),
      wFrac: 0.6,
      winH: fh * 0.66,
      lit,
      lintel: trim,
      sill: shade(trim, 0.9),
      mullion: frame,
    });
  }
  // ground floor: converted cafe / studio shopfronts under a steel loading-dock canopy
  windowRows(f, u0, v0, u1, v1, 0, [y0 + 0.04], seed + 9, { bays: Math.max(2, Math.round((u1 - u0) / 0.16)), wFrac: 0.78, winH: fh * 0.7, lit, warm: true, noFloors: true, col: rgb('#2b2f36'), mullion: LOFT_IRON });
  awning(f, 0, u0 + 0.03, u1 - 0.03, v1, y0 + fh * 0.98, 0.05, wc(LOFT_IRON), 0.012);
  // painted ghost sign high on the street face (two pale bands, no text)
  const sy = y0 + H - 0.03 - fh * 0.9;
  const sw = (u1 - u0) * 0.62;
  f.face(s, 0, v1, 0, 1, -sw / 2, sw / 2, sy, sy + fh * 0.55, wc(mix(wall, GHOST_SIGN, 0.55)), 0, 0.0035);
  f.face(s, 0, v1, 0, 1, -sw / 2 + 0.02, sw / 2 - 0.02, sy + fh * 0.2, sy + fh * 0.34, wc(mix(wall, rgb('#3c5a72'), 0.5)), 0, 0.0055);

  // goods door and rain pipes on the back wall
  loadingBay(lot, wallOf(u0, v0, u1, v1, 2), y0, { goods: true, canopy: wc(LOFT_IRON), coolers: false, pipeTop: y0 + H - 0.04 });
  const roofY = y0 + H;
  // sawtooth north-light roof over the back two thirds, roof deck with tank at the front
  const sv0 = v0 + 0.025, sv1 = v0 + (v1 - v0) * 0.62;
  const teeth = Math.max(2, Math.round((sv1 - sv0) / 0.13));
  const tw = (sv1 - sv0) / teeth;
  const toothH = 0.06;
  const roofCol = wc(rgb('#6e909c'));
  for (let i = 0; i < teeth; i++) {
    const a = sv0 + i * tw, b = a + tw;
    // sloped roof plane rising toward +v, vertical glazed face at +v
    f.quad(s, [u0 + 0.025, roofY, a], [u1 - 0.025, roofY, a], [u1 - 0.025, roofY + toothH, b - 0.002], [u0 + 0.025, roofY + toothH, b - 0.002], roofCol);
    f.quad(f.b.g, [u1 - 0.025, roofY, b - 0.002], [u0 + 0.025, roofY, b - 0.002], [u0 + 0.025, roofY + toothH, b - 0.002], [u1 - 0.025, roofY + toothH, b - 0.002], boarded ? rgb('#232a33') : rgb('#9fbccb'));
    f.tri(s, [u1 - 0.025, roofY, a], [u1 - 0.025, roofY, b - 0.002], [u1 - 0.025, roofY + toothH, b - 0.002], shade(wall, 0.9));
    f.tri(s, [u0 + 0.025, roofY, b - 0.002], [u0 + 0.025, roofY, a], [u0 + 0.025, roofY + toothH, b - 0.002], shade(wall, 0.9));
  }
  if (!boarded) {
    // timber roof deck + planters + water tank
    const dv0 = sv1 + 0.02, dv1 = v1 - 0.03;
    if (dv1 - dv0 > 0.06 && penthouse) {
      // glass-and-steel penthouse extension set back from the parapet, timber terrace in front
      const pv1 = dv1 - 0.045;
      const ph = FLOOR_H * 0.95;
      f.rbox(s, u0 + 0.05, dv0, u1 - 0.05, pv1, roofY, ph, LOFT_IRON, { top: P.flatRoof[1] });
      for (const d of [0, 1, 3]) {
        const width = d === 0 ? u1 - u0 - 0.1 : pv1 - dv0;
        windowRows(f, u0 + 0.05, dv0, u1 - 0.05, pv1, d, [roofY + 0.012], seed + 40 + d, { bays: Math.max(2, Math.round(width / 0.07)), wFrac: 0.9, winH: ph - 0.024, lit, glass: true, noFloors: true });
      }
      f.rbox(s, u0 + 0.03, pv1 + 0.003, u1 - 0.03, dv1, roofY, 0.006, wc(P.woodLight));
      detail(f, () => f.rbox(f.b.m, u0 + 0.03, dv1 - 0.003, u1 - 0.03, dv1, roofY + 0.006, 0.026, LOFT_IRON));
    } else if (dv1 - dv0 > 0.06) {
      f.rbox(s, u0 + 0.03, dv0, u1 - 0.03, dv1, roofY, 0.006, wc(P.woodLight));
      detail(f, () => {
        for (let i = 0; i < 3; i++) {
          const pu = u0 + 0.06 + i * ((u1 - u0 - 0.12) / 2);
          f.box(s, pu, roofY + 0.006, dv1 - 0.015, 0.05, 0.016, 0.018, wc(P.wood), { top: P.hedge });
        }
        // deck railing
        f.rbox(f.b.m, u0 + 0.03, dv1 - 0.003, u1 - 0.03, dv1, roofY + 0.03, 0.004, LOFT_IRON);
      });
      waterTank(f, u0 + 0.08, (dv0 + dv1) / 2, roofY + 0.006, 0.9);
    }
    if (penthouse) {
      // steel balconies cut into the street face on alternate bays (near-only)
      const nb = Math.max(2, Math.round((u1 - u0) / 0.13));
      const bw = (u1 - u0) / nb;
      for (let k = 2; k < floors; k++) {
        for (let i = (k % 2); i < nb; i += 2) {
          balconyRow(f, u0 + i * bw + 0.012, u0 + (i + 1) * bw - 0.012, v1, y0 + k * fh, 0.03, LOFT_IRON, frame, true);
        }
      }
    }
    // black steel fire escape zig-zagging down the +u side face (near-only)
    detail(f, () => {
      const fu = u1 + 0.018;
      const fv0 = (v0 + v1) / 2 - 0.08, fv1 = (v0 + v1) / 2 + 0.08;
      for (let k = 1; k < floors; k++) {
        const py = y0 + k * fh;
        f.rbox(f.b.m, u1, fv0, u1 + 0.036, fv1, py, 0.005, LOFT_IRON);
        f.rbox(f.b.m, u1 + 0.033, fv0, u1 + 0.036, fv1, py + 0.005, 0.03, LOFT_IRON);
        // diagonal stair flight
        const up = k % 2 === 0;
        const a = up ? fv0 : fv1, b = up ? fv1 : fv0;
        f.quad(f.b.m, [fu - 0.012, py + 0.005, a], [fu + 0.012, py + 0.005, a], [fu + 0.012, py + fh, b], [fu - 0.012, py + fh, b], LOFT_IRON);
      }
    });
    // brick boiler chimney on big footprints
    if (area >= 2 || r(423) < 0.4) {
      const cu = u0 + 0.06, cv = v0 + 0.06;
      f.cyl(s, cu, roofY, cv, 0.03, 0.2, shade(wall, 0.92), 8, 0.024, shade(wall, 0.6));
      detail(f, () => f.cyl(s, cu, roofY + 0.2, cv, 0.03, 0.012, shade(wall, 0.75), 8));
    }
    lampPost(f, u1 - 0.03, hv - 0.03, 0.008, 0.085, lit > 0);
  }
  if (!boarded) {
    const front = wallOf(u0, v0, u1, v1);
    // loading hoist under the cornice, goods at the dock; lanterns, tables and air-conditioners with level
    detail(f, () => {
      const hy = y0 + H - 0.05;
      f.rbox(f.b.m, -0.009, v1 - 0.001, 0.009, v1 + 0.055, hy, 0.012, LOFT_IRON);
      f.box(f.b.m, 0, hy - 0.05, v1 + 0.045, 0.004, 0.05, 0.004, LOFT_IRON);
      f.box(s, 0, hy - 0.07, v1 + 0.045, 0.022, 0.02, 0.022, wc(P.wood));
    });
    barrelAndCrate(lot, u0 + 0.06, y0, v1 + 0.03);
    if (lot.level >= 2) {
      wallLantern(lot, front, -front.w / 2 + 0.018, y0 + 0.07);
      wallLantern(lot, front, front.w / 2 - 0.018, y0 + 0.07);
      pavementTable(lot, u1 - 0.14, y0, v1 + 0.055, trim);
      acUnit(lot, wallOf(u0, v0, u1, v1, 3), 0.1, y0 + fh * 2 + 0.006);
    }
    if (lot.level >= 3) {
      pavementTable(lot, u0 + 0.26, y0, v1 + 0.055, trim);
      brickCourse(lot, front, y0 + fh - 0.012, shade(wall, 0.72));
    }
  }
}

/* ------------------------------------------------------------------------------------------ */
/* Corrugated-metal port shed                                                                  */
/* ------------------------------------------------------------------------------------------ */
const SHED_COLS: RGB[] = [rgb('#5f8f96'), rgb('#a4553a'), rgb('#8d969c'), rgb('#4f7396'), rgb('#cfc6b0'), rgb('#6f8a5c')];
const SHED_BRICK = rgb('#b06244');
const BUMPER_Y = rgb('#e0b030');

/**
 * Port district logistics shed: corrugated-metal walls (vertical ribs, near-only) over a brick plinth,
 * a low-pitch double roof with translucent roof-light strips, roller doors with yellow bumpers, and a
 * container yard in front.
 */
export function buildCorrugatedShed(lot: Lot): void {
  const { f, hu, hv, r, abandoned, damaged } = lot;
  const s = f.b.s, m = f.b.m;
  const boarded = abandoned || damaged || lot.scorched;
  const lit = boarded ? 0 : lot.lit;
  const wc = (c: RGB): RGB => weatherCol(lot, c);
  const seed = lot.tx * 29 + lot.ty * 13;
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(P.asphalt), 0, 0.008);
  const u0 = -hu + 0.06, u1 = hu - 0.06, v0 = -hv + 0.06, v1 = hv - 0.2;
  const metal = wc(tintCol(lot, pick(SHED_COLS, r(430)), 431, 0.9));
  const roofCol = wc(shade(pick(SHED_COLS, r(432)), 0.96));
  const y0 = 0.008;
  const plinthH = 0.04;
  const H = FLOOR_H * 2.1;
  f.rbox(s, u0, v0, u1, v1, y0, plinthH, wc(SHED_BRICK), { top: shade(SHED_BRICK, 1.1) });
  f.rbox(s, u0 + 0.003, v0 + 0.003, u1 - 0.003, v1 - 0.003, y0 + plinthH, H - plinthH, metal);
  // corrugation ribs (near-only) on the long faces
  detail(f, () => {
    const ribCol = shade(metal, 0.86);
    for (const d of [0, 2, 1, 3]) {
      const [nu, nv] = SIDE_N[d];
      const width = d === 0 || d === 2 ? u1 - u0 : v1 - v0;
      const cu = d === 1 ? u1 - 0.003 : d === 3 ? u0 + 0.003 : (u0 + u1) / 2;
      const cv = d === 0 ? v1 - 0.003 : d === 2 ? v0 + 0.003 : (v0 + v1) / 2;
      const n = Math.max(4, Math.round(width / 0.03));
      for (let i = 0; i < n; i += 1) {
        const c = -width / 2 + (i + 0.5) * (width / n);
        f.face(s, cu, cv, nu, nv, c - 0.005, c + 0.005, y0 + plinthH + 0.004, y0 + H - 0.006, ribCol, 0, 0.0025);
      }
    }
  });
  const ry = y0 + H;
  if (r(436) < 0.45) {
    // AD5 variant: brick gable-end walls + corrugated barrel roof with a ridge ventilator
    const brick = wc(tintCol(lot, SHED_BRICK, 437, 0.9));
    // end walls rise 4 mm into the vault so their tops never share the metal box's roof plane
    for (const eu of [u0, u1]) f.rbox(s, eu - 0.005, v0 - 0.005, eu + 0.005, v1 + 0.005, y0 + plinthH, H - plinthH + 0.004, brick, { top: shade(brick, 1.08) });
    f.barrelU(s, u0 - 0.005, u1 + 0.005, v0 - 0.012, v1 + 0.012, ry, 0.11, roofCol, 8, 0, brick);
    detail(f, () => {
      f.rbox(m, u0 + 0.06, -0.025 + (v0 + v1) / 2, u1 - 0.06, 0.025 + (v0 + v1) / 2, ry + 0.11 - 0.006, 0.03, shade(roofCol, 0.85), { top: shade(roofCol, 1.1) });
    });
  } else {
  // low-pitch double roof (ridge along u) with translucent roof-light strips
  const rise = 0.05;
  const vm = (v0 + v1) / 2;
  f.quad(s, [u0 - 0.012, ry, v1 + 0.012], [u1 + 0.012, ry, v1 + 0.012], [u1 + 0.012, ry + rise, vm], [u0 - 0.012, ry + rise, vm], roofCol);
  f.quad(s, [u1 + 0.012, ry, v0 - 0.012], [u0 - 0.012, ry, v0 - 0.012], [u0 - 0.012, ry + rise, vm], [u1 + 0.012, ry + rise, vm], shade(roofCol, 0.9));
  f.tri(s, [u1 + 0.003, ry, v1 + 0.003], [u1 + 0.003, ry, v0 - 0.003], [u1 + 0.003, ry + rise, vm], metal);
  f.tri(s, [u0 - 0.003, ry, v0 - 0.003], [u0 - 0.003, ry, v1 + 0.003], [u0 - 0.003, ry + rise, vm], metal);
  const strips = Math.max(2, Math.round((u1 - u0) / 0.22));
  for (let i = 0; i < strips; i++) {
    const cu = u0 + ((i + 0.5) / strips) * (u1 - u0);
    const t0 = 0.3, t1 = 0.7; // fraction from eave to ridge
    const yA = ry + rise * t0 + 0.003, yB = ry + rise * t1 + 0.003;
    const vA = v1 + 0.012 + (vm - v1 - 0.012) * t0, vB = v1 + 0.012 + (vm - v1 - 0.012) * t1;
    f.quad(f.b.g, [cu - 0.03, yA, vA], [cu + 0.03, yA, vA], [cu + 0.03, yB, vB], [cu - 0.03, yB, vB], boarded ? rgb('#3a4048') : rgb('#cfe0e6'));
  }
  }
  // roller doors with yellow bumpers on the street face
  const doors = Math.max(1, Math.round((u1 - u0) / 0.3));
  for (let i = 0; i < doors; i++) {
    const cu = u0 + ((i + 0.5) / doors) * (u1 - u0);
    f.face(s, cu, v1, 0, 1, -0.06, 0.06, y0, y0 + 0.13, wc(shade(P.steel, 1.1)), 0, 0.004);
    detail(f, () => {
      f.box(m, cu - 0.066, y0, v1 + 0.008, 0.01, 0.05, 0.01, BUMPER_Y);
      f.box(m, cu + 0.066, y0, v1 + 0.008, 0.01, 0.05, 0.01, BUMPER_Y);
    });
  }
  loadingBay(lot, wallOf(u0, v0, u1, v1, 2), y0, { goods: true, canopy: roofCol, coolers: false, pipeTop: y0 + H - 0.004 });
  // wind-driven roof vents along the back slope
  if (!boarded) {
    detail(f, () => {
      for (const du of [-0.3, 0, 0.3]) {
        const vu = (u0 + u1) / 2 + du * (u1 - u0);
        f.cyl(m, vu, ry + 0.035, v0 + 0.09, 0.012, 0.05, P.steelDark, 5);
        f.dome(m, vu, ry + 0.085, v0 + 0.09, 0.022, P.steel, 6, 2, 0.7);
      }
    });
  }
  // office pod + sign at one corner
  f.rbox(s, u1 - 0.12, v1, u1 - 0.01, v1 + 0.06, y0, FLOOR_H * 1.1, wc(P.modern[1]), { top: P.flatRoof[1] });
  windowRows(f, u1 - 0.12, v1, u1 - 0.01, v1 + 0.06, 0, [y0 + 0.03], seed, { bays: 2, wFrac: 0.7, winH: 0.05, lit, office: true, noFloors: true });
  // container yard in front
  if (!boarded) {
    const n = 1 + Math.floor(r(433) * 3);
    for (let i = 0; i < n; i++) {
      const cu = -hu + 0.16 + i * 0.22;
      if (cu > hu - 0.16) break;
      container(f, cu, y0, hv - 0.09, true, wc(pick(P.containers, r(434 + i))));
      if (r(440 + i) < 0.45) container(f, cu, y0 + 0.07, hv - 0.09, true, wc(pick(P.containers, r(450 + i))));
    }
    if (lit > 0) {
      // yard mast light (stays on: e >= 0.9)
      detail(f, () => f.cyl(m, -hu + 0.05, y0, hv - 0.05, 0.006, 0.2, P.steel, 5));
      f.box(f.b.e, -hu + 0.05, y0 + 0.2, hv - 0.05, 0.03, 0.012, 0.03, rgb('#fff1c9'), { e: 1 });
    }
  }
}

/* ------------------------------------------------------------------------------------------ */
/* Harbour gantry crane (ship-to-shore)                                                        */
/* ------------------------------------------------------------------------------------------ */
const CRANE_COLS: [RGB, RGB][] = [
  [rgb('#2f6fae'), rgb('#e0a030')],
  [rgb('#d86a2a'), rgb('#2f3a44')],
  [rgb('#3c8d5a'), rgb('#e8e2d6')],
];

/**
 * Ship-to-shore gantry crane straddling the quay, boom reaching `reach` over water on local side `d`
 * (0=+v front, 1=+u, 2=-v, 3=-u). Tall enough to read as ref1's port gantries.
 */
export function harbourCrane(lot: Lot, d: number, y: number, reach = 0.75): void {
  const f = lot.f;
  const m = f.b.m;
  const [body, accent] = CRANE_COLS[Math.floor(lot.r(460) * CRANE_COLS.length) % CRANE_COLS.length];
  const [nu, nv] = SIDE_N[d];
  // local axes: n = toward water, t = along quay
  const tu = nv, tv = -nu;
  const P2 = (n: number, t: number): [number, number] => [n * nu + t * tu, n * nv + t * tv];
  const half = d === 0 || d === 2 ? lot.hv : lot.hu;
  const legH = 0.62;
  const legN = [half - 0.36, half - 0.06];
  const legT = [-0.16, 0.16];
  for (const n of legN) {
    for (const t of legT) {
      const [u, v] = P2(n, t);
      f.box(m, u, y, v, 0.026, legH, 0.026, body);
    }
    // portal beam along t
    const [u, v] = P2(n, 0);
    f.box(m, u, y + legH * 0.55, v, nu !== 0 ? 0.022 : 0.34, 0.022, nu !== 0 ? 0.34 : 0.022, body);
  }
  // sill beams along n at rail level
  for (const t of legT) {
    const [u, v] = P2((legN[0] + legN[1]) / 2, t);
    f.box(m, u, y + 0.03, v, nu !== 0 ? 0.32 : 0.02, 0.02, nu !== 0 ? 0.02 : 0.32, accent);
  }
  // main boom: from the landside backreach out over water
  const n0 = legN[0] - 0.22, n1 = half + reach;
  const by = y + legH;
  const [bu, bv] = P2((n0 + n1) / 2, 0);
  const bl = n1 - n0;
  f.box(m, bu, by, bv, nu !== 0 ? bl : 0.05, 0.04, nu !== 0 ? 0.05 : bl, body, { top: shade(body, 1.1) });
  // machinery house + A-frame apex with tie-backs
  const [hu2, hv2] = P2(legN[0] - 0.05, 0);
  f.box(f.b.s, hu2, by + 0.04, hv2, nu !== 0 ? 0.12 : 0.09, 0.06, nu !== 0 ? 0.09 : 0.12, accent, { top: shade(accent, 1.08) });
  const apexN = (legN[0] + legN[1]) / 2;
  const [au, av] = P2(apexN, 0);
  f.box(m, au, by + 0.04, av, 0.024, 0.2, 0.024, body);
  detail(f, () => {
    // forestay / backstay ties to the boom ends
    const tie = (nEnd: number): void => {
      const [eu, ev] = P2(nEnd, 0);
      f.quad(m, [au - 0.004 * tu, by + 0.24, av - 0.004 * tv], [au + 0.004 * tu, by + 0.24, av + 0.004 * tv], [eu + 0.004 * tu, by + 0.04, ev + 0.004 * tv], [eu - 0.004 * tu, by + 0.04, ev - 0.004 * tv], body);
    };
    tie(n1 - 0.05);
    tie(n0 + 0.03);
    // Trolley, hoist cables, spreader & container are animated by KineticInfra3D.
  });
  if (lot.lit > 0) f.box(f.b.e, au, by + 0.24, av, 0.018, 0.018, 0.018, rgb('#ff5a3c'), { e: 3.85 });
}

/* ------------------------------------------------------------------------------------------ */
/* Marina pontoons                                                                             */
/* ------------------------------------------------------------------------------------------ */
const PONTOON = rgb('#7c5838');
const PONTOON_FLOAT = rgb('#4a5058');
const HULLS: RGB[] = [rgb('#f4f2ec'), rgb('#eef0f2'), rgb('#1f3550'), rgb('#f4f2ec'), rgb('#a83a32'), rgb('#e8e2d0')];
const STRIPES: RGB[] = [rgb('#1f3550'), rgb('#2f6fae'), rgb('#b8382f'), rgb('#2f7d7d')];

/** Small berthed boat pointing along local n (toward open water). Sailboats get a mast and furled sail. */
function berthedBoat(f: Frame, u: number, v: number, alongU: boolean, y: number, seed: number): void {
  const s = f.b.s;
  const hull = HULLS[seed % HULLS.length];
  const stripe = STRIPES[(seed >> 2) % STRIPES.length];
  const L = 0.13 + (seed % 3) * 0.02, W = 0.045;
  const su = alongU ? L : W, sv = alongU ? W : L;
  f.box(s, u, y - 0.012, v, su, 0.026, sv, shade(hull, 0.92), { top: hull });
  // tapered bow
  const bu = alongU ? u + L / 2 + 0.012 : u, bv = alongU ? v : v + L / 2 + 0.012;
  f.box(s, bu, y - 0.008, bv, alongU ? 0.024 : W * 0.55, 0.02, alongU ? W * 0.55 : 0.024, shade(hull, 0.92), { top: hull });
  detail(f, () => {
    f.box(s, u, y + 0.006, v, alongU ? su * 0.98 : su + 0.002, 0.004, alongU ? sv + 0.002 : sv * 0.98, stripe);
    const sail = seed % 2 === 0;
    if (sail) {
      f.box(f.b.m, u + (alongU ? 0.01 : 0), y + 0.014, v + (alongU ? 0 : 0.01), 0.004, 0.17, 0.004, P.steel);
      // furled mainsail on the boom
      f.box(s, u - (alongU ? 0.02 : 0), y + 0.04, v - (alongU ? 0 : 0.02), alongU ? 0.07 : 0.012, 0.012, alongU ? 0.012 : 0.07, rgb('#e8e6e0'));
    } else {
      // motor launch: cabin + windscreen
      f.box(s, u - (alongU ? 0.015 : 0), y + 0.014, v - (alongU ? 0 : 0.015), alongU ? 0.05 : 0.034, 0.024, alongU ? 0.034 : 0.05, P.white, { top: stripe });
      f.box(f.b.g, u + (alongU ? 0.012 : 0), y + 0.02, v + (alongU ? 0 : 0.012), alongU ? 0.004 : 0.03, 0.014, alongU ? 0.03 : 0.004, P.winDay);
    }
  });
}

/**
 * Leisure marina off local side `d` of a quay lot: an access gangway, a floating walkway parallel to the
 * quay and finger pontoons with berthed sail / motor boats, reaching `reach` tiles over the water.
 */
export function marinaPontoons(lot: Lot, d: number, reach = 0.62): void {
  const f = lot.f;
  const s = f.b.s;
  const [nu, nv] = SIDE_N[d];
  const tu = nv, tv = -nu;
  const half = d === 0 || d === 2 ? lot.hv : lot.hu;
  const along = d === 0 || d === 2 ? lot.hu : lot.hv;
  const py = WATER_Y - f.y0 + 0.018; // pontoon deck just above the water
  const quayDeckY = 0.025;
  // rect helper in (n, t) space -> local rbox
  const rect = (n0: number, n1: number, t0: number, t1: number, y: number, h: number, col: RGB, top?: RGB): void => {
    const a = [n0 * nu + t0 * tu, n0 * nv + t0 * tv], b = [n1 * nu + t1 * tu, n1 * nv + t1 * tv];
    f.rbox(s, Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[0], b[0]), Math.max(a[1], b[1]), y, h, col, top ? { top } : {});
  };
  const ptNT = (n: number, y: number, t: number): [number, number, number] => [n * nu + t * tu, y, n * nv + t * tv];
  const walkN0 = half + 0.28, walkN1 = walkN0 + 0.08;
  const tMax = along - 0.06;
  const boarded = lot.abandoned || lot.damaged || lot.scorched;
  // Sloped access gangway from the quay coping down onto the floating walkway
  {
    const g0 = half - 0.01, g1 = walkN0 + 0.01, gw = 0.032;
    const pA0 = ptNT(g0, quayDeckY, -gw), pA1 = ptNT(g0, quayDeckY, gw);
    const pB0 = ptNT(g1, py + 0.014, -gw), pB1 = ptNT(g1, py + 0.014, gw);
    f.quad(s, pA0, pA1, pB1, pB0, PONTOON);
    const sCol = shade(PONTOON, 0.85);
    const pA0b = ptNT(g0, quayDeckY - 0.012, -gw), pA1b = ptNT(g0, quayDeckY - 0.012, gw);
    const pB0b = ptNT(g1, py + 0.002, -gw), pB1b = ptNT(g1, py + 0.002, gw);
    f.quad(s, pA0b, pA0, pB0, pB0b, sCol);
    f.quad(s, pA1, pA1b, pB1b, pB1, sCol);
    detail(f, () => {
      for (const sd of [-gw, gw]) {
        const rA = ptNT(g0, quayDeckY + 0.028, sd), rB = ptNT(g1, py + 0.042, sd);
        f.quad(f.b.m, rA, ptNT(g0, quayDeckY + 0.035, sd), ptNT(g1, py + 0.049, sd), rB, P.steelDark);
      }
    });
  }
  // main floating walkway (dark float + chunky weathered cedar deck)
  rect(walkN0, walkN1, -tMax, tMax, py - 0.014, 0.014, PONTOON_FLOAT);
  rect(walkN0, walkN1, -tMax, tMax, py, 0.014, shade(PONTOON, 0.90), PONTOON);
  const fingers = Math.max(2, Math.round((2 * tMax) / 0.3));
  const fEnd = half + reach;
  for (let i = 0; i <= fingers; i++) {
    const t = -tMax + (i / fingers) * 2 * tMax;
    const tc = Math.max(-tMax + 0.024, Math.min(tMax - 0.024, t));
    rect(walkN1, fEnd, tc - 0.024, tc + 0.024, py - 0.014, 0.014, PONTOON_FLOAT);
    rect(walkN1, fEnd, tc - 0.024, tc + 0.024, py, 0.014, shade(PONTOON, 0.90), PONTOON);
    const pu = fEnd * nu + tc * tu, pv = fEnd * nv + tc * tv;
    if (lot.lit > 0 && !boarded && i % 2 === 0) {
      f.box(f.b.e, pu, py + 0.028, pv, 0.018, 0.02, 0.018, rgb('#ffe3a1'), { e: 2.75 });
    }
    detail(f, () => {
      // guide pile at the finger tip reaching down into the basin
      f.cyl(f.b.m, pu, py - 0.14, pv, 0.011, 0.21, P.steelDark, 5);
    });
  }
  // boats between fingers (deterministic gaps leave a few empty berths)
  for (let i = 0; i < fingers; i++) {
    const tMid = -tMax + ((i + 0.5) / fingers) * 2 * tMax;
    if (hash01(lot.tx * 3 + i, lot.ty * 5 + d, 470) < 0.22) continue;
    const nMid = (walkN1 + fEnd) / 2 + 0.01;
    const bu = nMid * nu + tMid * tu, bv = nMid * nv + tMid * tv;
    berthedBoat(f, bu, bv, nu !== 0, WATER_Y - f.y0 + 0.012, Math.floor(hash01(lot.tx + i, lot.ty + d, 471) * 1000));
  }
}

/* ------------------------------------------------------------------------------------------ */
/* Empty zoned lot (replaces the 2D "cracked ground" zone pad in 3D; AD5 / review bug 7)       */
/* ------------------------------------------------------------------------------------------ */
const LOT_GRAVEL = rgb('#bda577');
const LOT_TRACK = rgb('#9c8258');
const LOT_MOWN: [RGB, RGB] = [rgb('#6f9a44'), rgb('#7ea84e')];
const LOT_WEEDS: RGB[] = [rgb('#6b9a3a'), rgb('#8ab04a'), rgb('#5f9a3a'), rgb('#d8b83c')];
const LOT_DIRT = rgb('#97764c');
const LOT_HOARDING: Record<string, RGB> = { commercial: rgb('#c89458'), industrial: rgb('#b8b2a2'), mixed: rgb('#5aa69e') };
const LOT_MIXED_CURB = rgb('#2b9d92');
const ZONE_SIGN: Record<string, RGB> = { residential: rgb('#4f8a55'), commercial: rgb('#3f6f9a'), industrial: rgb('#c0862e'), mixed: rgb('#14b8a6') };
const SIGN_BOARD = rgb('#f2efe6');
const PICKET = rgb('#ece6d6');
const MESH = rgb('#8d949a');

const YARD_CEDAR = rgb('#8f6845');
const YARD_PATIO = rgb('#c8bfb0');
const YARD_TRAVERTINE = rgb('#dcd3c2');
const YARD_HAY = rgb('#cfb168');
const YARD_SOIL = rgb('#5b4331');
const YARD_MULCH = rgb('#4e3b2c');
const YARD_SHED_ROOF = rgb('#7b523b');
const YARD_BARN_WOOD = rgb('#8a5236');
const YARD_POOL_WATER = rgb('#4fb4d4');
const LOT_STRIPE_WHITE = rgb('#e8e6de');
const LOT_STRIPE_YELLOW = rgb('#d4a22a');
const LOT_CAR_PALETTE: RGB[] = [
  rgb('#c84b3e'),
  rgb('#3b6998'),
  rgb('#d6dce2'),
  rgb('#4a5562'),
  rgb('#c99838'),
  rgb('#3f7a58'),
  rgb('#8a4a5a'),
  rgb('#e2e0d8'),
];
const LOT_CONTAINER_PALETTE: RGB[] = [
  rgb('#2f5f9c'),
  rgb('#a84438'),
  rgb('#3f7352'),
  rgb('#c48a2c'),
];
const UMBRELLA_PALETTE: RGB[] = [
  rgb('#c84b3e'),
  rgb('#2f6f9c'),
  rgb('#d49a2a'),
  rgb('#3f7d58'),
];
const AGGREGATE_PALETTE: RGB[] = [rgb('#a89d8a'), rgb('#3d4045'), rgb('#d2ba82')];

/** Outer perimeter fence on `!same` edges for mid-block yards (posts stay strictly inside [-0.5, 0.5]). */
function emitMidBlockFence(
  f: Frame,
  same: boolean[],
  u0: number,
  v0: number,
  u1: number,
  v1: number,
  style: 'cedar' | 'ranch' | 'chainlink'
): void {
  const th = 0.005;
  const fh = style === 'cedar' ? 0.036 : style === 'ranch' ? 0.03 : 0.044;
  const postBat = style === 'chainlink' ? f.b.m : f.b.s;
  const postCol = style === 'cedar' ? shade(YARD_CEDAR, 0.85) : style === 'ranch' ? shade(PICKET, 0.92) : P.steelDark;
  const rail = (a0: number, b0: number, a1: number, b1: number): void => {
    if (style === 'cedar') {
      f.rbox(f.b.s, a0, b0, a1, b1, 0.006, fh, YARD_CEDAR, { top: shade(YARD_CEDAR, 1.08) });
    } else if (style === 'ranch') {
      f.rbox(f.b.s, a0, b0, a1, b1, 0.012, 0.005, PICKET);
      f.rbox(f.b.s, a0, b0, a1, b1, 0.024, 0.005, PICKET);
    } else {
      f.rbox(f.b.m, a0, b0, a1, b1, 0.006, fh, mix(MESH, LOT_GRAVEL, 0.35));
    }
  };
  const post = (pu: number, pv: number): void => f.box(postBat, pu, 0.006, pv, 0.01, fh + 0.006, 0.01, postCol);
  if (!same[0]) rail(u0, v1 - th, u1, v1);
  if (!same[2]) rail(u0, v0, u1, v0 + th);
  const lv0 = v0 + (same[2] ? 0 : th);
  const lv1 = v1 - (same[0] ? 0 : th);
  if (!same[3]) rail(u0, lv0, u0 + th, lv1);
  if (!same[1]) rail(u1 - th, lv0, u1, lv1);
  // Corner posts: 1.5 mm proud of rails on perimeter sides, inset inside [-0.5, 0.5] on same-merged seams.
  const corners: [number, number, boolean, boolean, boolean][] = [
    [u0, v0, !same[2] || !same[3], same[3], same[2]],
    [u1, v0, !same[2] || !same[1], same[1], same[2]],
    [u0, v1, !same[0] || !same[3], same[3], same[0]],
    [u1, v1, !same[0] || !same[1], same[1], same[0]],
  ];
  for (const [cu, cv, need, sameU, sameV] of corners) {
    if (!need) continue;
    const ou = sameU ? 0.009 : 0.0035;
    const ov = sameV ? 0.009 : 0.0035;
    post(cu + (cu < 0 ? ou : -ou), cv + (cv < 0 ? ov : -ov));
  }
  // Intermediate fence posts along exposed outer edges
  if (!same[0]) post(0, v1 - 0.0035);
  if (!same[2]) post(0, v0 + 0.0035);
  if (!same[3]) post(u0 + 0.0035, 0);
  if (!same[1]) post(u1 - 0.0035, 0);
}

/** Mid-block interior yard, parking lot, or freight apron (zero emissives, COPLANAR_STRICT-clean, near-only props). */
function buildMidBlockYard(
  lot: Lot,
  f: Frame,
  same: boolean[],
  u0: number,
  v0: number,
  u1: number,
  v1: number,
  padBottom: number
): void {
  const { r } = lot;
  const s = f.b.s;
  const zone = lot.t.zone;
  // Align merged runs consistently across tiles even when adjacent tiles have different frontRot (0 vs 1).
  const runAlongU =
    (same[1] || same[3]) && !(same[0] || same[2])
      ? true
      : (same[0] || same[2]) && !(same[1] || same[3])
        ? false
        : !f.odd;

  const flatAB = (a0: number, b0: number, a1: number, b1: number, y: number, col: RGB): void => {
    if (runAlongU) f.flat(s, a0, b0, a1, b1, y, col);
    else f.flat(s, b0, a0, b1, a1, y, col);
  };
  const boxAB = (
    bat: Frame['b']['s'],
    a: number,
    y: number,
    b: number,
    sa: number,
    sy: number,
    sb: number,
    col: RGB,
    opts?: { top?: RGB; noBottom?: boolean }
  ): void => {
    if (runAlongU) f.box(bat, a, y, b, sa, sy, sb, col, opts);
    else f.box(bat, b, y, a, sb, sy, sa, col, opts);
  };
  const rboxAB = (
    bat: Frame['b']['s'],
    a0: number,
    b0: number,
    a1: number,
    b1: number,
    y: number,
    h: number,
    col: RGB,
    opts?: { top?: RGB }
  ): void => {
    if (runAlongU) f.rbox(bat, a0, b0, a1, b1, y, h, col, opts);
    else f.rbox(bat, b0, a0, b1, a1, y, h, col, opts);
  };

  if (zone === 'commercial') {
    // B. Commercial: Long striped customer parking lots & service courts
    f.rbox(s, u0, v0, u1, v1, padBottom, 0.006 - padBottom, shade(P.asphalt, 0.94), { top: P.asphalt });
    const cw = 0.022;
    if (!same[0]) f.rbox(s, u0, v1 - cw, u1, v1, 0.006, 0.014, shade(P.concrete[0], 0.92), { top: P.concrete[0] });
    if (!same[2]) f.rbox(s, u0, v0, u1, v0 + cw, 0.006, 0.014, shade(P.concrete[0], 0.92), { top: P.concrete[0] });
    const cv0 = v0 + (same[2] ? 0 : cw);
    const cv1 = v1 - (same[0] ? 0 : cw);
    if (!same[3]) f.rbox(s, u0, cv0, u0 + cw, cv1, 0.006, 0.014, shade(P.concrete[0], 0.92), { top: P.concrete[0] });
    if (!same[1]) f.rbox(s, u1 - cw, cv0, u1, cv1, 0.006, 0.014, shade(P.concrete[0], 0.92), { top: P.concrete[0] });

    const hasFeature = r(1891) < 0.38;
    // Painted white parking stall dividers on both sides of the central driving aisle
    const dividers = [-0.32, -0.16, 0, 0.16, 0.32];
    for (const da of dividers) {
      flatAB(da - 0.006, -0.4, da + 0.006, -0.16, 0.0082, LOT_STRIPE_WHITE);
      if (!(hasFeature && da > 0.25)) {
        flatAB(da - 0.006, 0.16, da + 0.006, 0.4, 0.0082, LOT_STRIPE_WHITE);
      }
    }
    // Central driving aisle centerline dashes
    flatAB(-0.28, -0.007, -0.1, 0.007, 0.0082, LOT_STRIPE_WHITE);
    flatAB(0.1, -0.007, 0.28, 0.007, 0.0082, LOT_STRIPE_WHITE);

    detail(f, () => {
      const bays: [number, number][] = [];
      for (const side of [-1, 1]) {
        for (let bi = 0; bi < 4; bi++) {
          if (hasFeature && side === 1 && bi === 3) continue;
          const ba = -0.24 + bi * 0.16;
          bays.push([ba, side]);
          boxAB(s, ba, 0.006, side * 0.365, 0.095, 0.01, 0.018, shade(P.concrete[1], 0.92), { top: P.concrete[1] });
        }
      }
      // Deterministically place 2–4 parked cars across available bays, leaving some bays open
      const targetCars = 2 + Math.floor(r(1893) * 3);
      const ranked = bays
        .map((bay, idx) => ({ bay, idx, score: r(1910 + idx) }))
        .sort((a, b) => a.score - b.score);
      for (let k = 0; k < Math.min(targetCars, ranked.length); k++) {
        const { bay: [ba, side], idx } = ranked[k];
        const jitterA = (r(1918 + idx) - 0.5) * 0.016;
        const col = pick(LOT_CAR_PALETTE, r(1926 + idx));
        const ca = ba + jitterA;
        const cb = side * 0.275;
        if (runAlongU) car(f, ca, cb, false, col, 0.008);
        else car(f, cb, ca, true, col, 0.008);
      }
      if (hasFeature) {
        if (r(1892) < 0.6) {
          // Curbed landscaped tree island in the reserved corner bay
          rboxAB(s, 0.2, 0.19, 0.4, 0.4, 0.006, 0.014, shade(P.concrete[0], 0.92), { top: P.concrete[0] });
          rboxAB(s, 0.218, 0.208, 0.382, 0.382, 0.016, 0.006, YARD_MULCH);
          if (runAlongU) f.tree(0.3, 0.295, 0.28, r(1894), false, 0.014);
          else f.tree(0.295, 0.3, 0.28, r(1894), false, 0.014);
        } else {
          // Screened brick service / dumpster enclosure
          rboxAB(s, 0.2, 0.19, 0.4, 0.4, 0.0085, 0.005, P.concrete[1]);
          rboxAB(s, 0.2, 0.378, 0.4, 0.4, 0.0135, 0.068, P.bricks[0], { top: P.concrete[0] });
          rboxAB(s, 0.2, 0.19, 0.222, 0.378, 0.0135, 0.068, shade(P.bricks[0], 0.94), { top: P.concrete[0] });
          rboxAB(s, 0.378, 0.19, 0.4, 0.378, 0.0135, 0.068, shade(P.bricks[0], 0.94), { top: P.concrete[0] });
          boxAB(f.b.m, 0.3, 0.0135, 0.295, 0.11, 0.048, 0.095, rgb('#2e5a44'));
          boxAB(s, 0.3, 0.0615, 0.295, 0.116, 0.007, 0.1, rgb('#2b2f34'));
        }
      }
    });
    return;
  }

  if (zone === 'mixed') {
    // Mixed-use: paved courtyard plaza with clear teal curb trim, raised planter bed & café seating
    f.rbox(s, u0, v0, u1, v1, padBottom, 0.006 - padBottom, shade(P.concrete[0], 0.9), { top: P.concrete[0] });
    const cw = 0.034;
    if (!same[0]) f.rbox(s, u0, v1 - cw, u1, v1, 0.006, 0.012, shade(LOT_MIXED_CURB, 0.92), { top: LOT_MIXED_CURB });
    if (!same[2]) f.rbox(s, u0, v0, u1, v0 + cw, 0.006, 0.012, shade(LOT_MIXED_CURB, 0.92), { top: LOT_MIXED_CURB });
    const cv0 = v0 + (same[2] ? 0 : cw);
    const cv1 = v1 - (same[0] ? 0 : cw);
    if (!same[3]) f.rbox(s, u0, cv0, u0 + cw, cv1, 0.006, 0.012, shade(LOT_MIXED_CURB, 0.92), { top: LOT_MIXED_CURB });
    if (!same[1]) f.rbox(s, u1 - cw, cv0, u1, cv1, 0.006, 0.012, shade(LOT_MIXED_CURB, 0.92), { top: LOT_MIXED_CURB });
    // Two customer/resident parking bays along one side + central brick-paved courtyard strip
    flatAB(-0.34, -0.34, 0.34, -0.1, 0.0082, shade(YARD_PATIO, 0.94));
    flatAB(-0.3, 0.14, -0.04, 0.34, 0.0082, shade(P.asphalt, 1.08));
    flatAB(-0.175, 0.15, -0.165, 0.33, 0.0094, LOT_STRIPE_WHITE);
    detail(f, () => {
      // Landscaped planter island with shade tree & café umbrella table
      rboxAB(s, 0.08, 0.12, 0.34, 0.34, 0.006, 0.018, shade(P.concrete[1], 0.92), { top: P.concrete[0] });
      rboxAB(s, 0.098, 0.138, 0.322, 0.322, 0.02, 0.006, YARD_MULCH);
      if (runAlongU) f.tree(0.21, 0.23, 0.27, r(1932), false, 0.02);
      else f.tree(0.23, 0.21, 0.27, r(1932), false, 0.02);
      const tu = runAlongU ? -0.14 : -0.22;
      const tv = runAlongU ? -0.22 : -0.14;
      f.cyl(f.b.m, tu, 0.0082, tv, 0.004, 0.056, P.steelDark, 5);
      f.cyl(s, tu, 0.036, tv, 0.026, 0.007, P.white, 6);
      f.cyl(s, tu, 0.064, tv, 0.052, 0.019, pick(UMBRELLA_PALETTE, r(1933)), 8, 0.003);
      if (r(1934) < 0.7) {
        const col = pick(LOT_CAR_PALETTE, r(1935));
        if (runAlongU) car(f, -0.17, 0.24, false, col, 0.0082);
        else car(f, 0.24, -0.17, true, col, 0.0082);
      }
    });
    return;
  }

  if (zone === 'industrial') {
    // C. Industrial: Long freight yards, trailer parking & laydown aprons
    const iv = Math.floor(r(1895) * 3);
    const apron = iv === 1 ? shade(P.asphalt, 1.06) : P.concrete[2];
    f.rbox(s, u0, v0, u1, v1, padBottom, 0.006 - padBottom, shade(apron, 0.88), { top: apron });
    const a0 = runAlongU ? u0 : v0;
    const a1 = runAlongU ? u1 : v1;
    // Safety-yellow bay boundary stripes (non-overlapping segments at y = 0.0082; 16 tris + 10 pad = 26 tris in core)
    flatAB(a0 + 0.012, -0.4, a1 - 0.012, -0.386, 0.0082, LOT_STRIPE_YELLOW);
    flatAB(a0 + 0.012, 0.386, a1 - 0.012, 0.4, 0.0082, LOT_STRIPE_YELLOW);
    for (const da of [-0.36, 0, 0.36]) {
      flatAB(da - 0.007, -0.36, da + 0.007, -0.04, 0.0082, LOT_STRIPE_YELLOW);
      flatAB(da - 0.007, 0.04, da + 0.007, 0.36, 0.0082, LOT_STRIPE_YELLOW);
    }

    detail(f, () => {
      emitMidBlockFence(f, same, u0, v0, u1, v1, 'chainlink');
      if (iv === 0) {
        // 0: Container & pallet laydown
        const c1 = pick(LOT_CONTAINER_PALETTE, r(1897));
        if (runAlongU) container(f, -0.18, 0.006, -0.1, false, c1);
        else container(f, -0.1, 0.006, -0.18, true, c1);
        if (r(1898) < 0.72) {
          const c2 = pick(LOT_CONTAINER_PALETTE, r(1899));
          if (runAlongU) container(f, 0.18, 0.006, 0.06, false, c2);
          else container(f, 0.06, 0.006, 0.18, true, c2);
        }
        // Stacked timber pallets + banded crate
        for (let k = 0; k < 3; k++) {
          boxAB(s, -0.18, 0.006 + k * 0.014, 0.2, 0.1, 0.012, 0.09, shade(P.woodLight, 0.95 - k * 0.04), { top: P.woodLight });
        }
        boxAB(s, -0.18, 0.046, 0.2, 0.078, 0.044, 0.072, shade(P.wood, 1.05), { top: P.woodLight });
        // Trio of industrial steel drums
        const drums: [number, number, RGB][] = [
          [0.14, -0.24, rgb('#2f5f9c')],
          [0.2, -0.24, rgb('#a84438')],
          [0.17, -0.18, P.steelDark],
        ];
        for (const [da, db, dc] of drums) {
          if (runAlongU) f.cyl(f.b.m, da, 0.006, db, 0.02, 0.048, dc, 6);
          else f.cyl(f.b.m, db, 0.006, da, 0.02, 0.048, dc, 6);
        }
      } else if (iv === 1) {
        // 1: Semi-trailer & freight parking
        const trailers: [number, number, RGB][] = [
          [-0.18, -0.02, rgb('#eceae4')],
          [0.18, 0.02, rgb('#d4d8dc')],
        ];
        for (let tIdx = 0; tIdx < trailers.length; tIdx++) {
          const [ta, tb, boxCol] = trailers[tIdx];
          // Concrete wheel stop at head of bay
          boxAB(s, ta, 0.006, -0.325, 0.14, 0.012, 0.022, shade(P.concrete[1], 0.9), { top: P.concrete[1] });
          // Rear tandem wheel bogies
          for (const da of [-0.044, 0.044]) {
            boxAB(s, ta + da, 0.006, tb - 0.12, 0.016, 0.022, 0.074, rgb('#2a2d32'));
          }
          // Front landing legs
          for (const da of [-0.036, 0.036]) {
            boxAB(f.b.m, ta + da, 0.006, tb + 0.11, 0.01, 0.018, 0.012, P.steelDark);
          }
          // Elevated dark steel chassis frame
          boxAB(f.b.m, ta, 0.024, tb, 0.098, 0.014, 0.364, P.steelDark);
          // White / silver cargo trailer body
          boxAB(f.b.m, ta, 0.038, tb, 0.11, 0.094, 0.38, shade(boxCol, 0.94), { top: boxCol });
          // Nose reefer unit on the first trailer (separated cleanly from front wall)
          if (tIdx === 0) {
            boxAB(f.b.m, ta, 0.068, tb + 0.202, 0.062, 0.046, 0.02, P.hvac);
          }
        }
      } else {
        // 2: Bulk materials & pipe yard
        // Concrete U-bunker holding aggregate dome
        rboxAB(s, -0.32, -0.32, -0.04, -0.296, 0.006, 0.064, shade(P.concrete[1], 0.9), { top: P.concrete[0] });
        rboxAB(s, -0.32, -0.296, -0.296, 0.02, 0.006, 0.064, shade(P.concrete[1], 0.92), { top: P.concrete[0] });
        rboxAB(s, -0.064, -0.296, -0.04, 0.02, 0.006, 0.064, shade(P.concrete[1], 0.92), { top: P.concrete[0] });
        const agg1 = pick(AGGREGATE_PALETTE, r(1930));
        const agg2 = pick(AGGREGATE_PALETTE, r(1931));
        if (runAlongU) {
          f.dome(s, -0.18, 0.006, -0.15, 0.108, agg1, 8, 3, 0.72);
          f.dome(s, -0.18, 0.006, 0.2, 0.088, agg2, 7, 3, 0.62);
        } else {
          f.dome(s, -0.15, 0.006, -0.18, 0.108, agg1, 8, 3, 0.72);
          f.dome(s, 0.2, 0.006, -0.18, 0.088, agg2, 7, 3, 0.62);
        }
        // Timber dunnage skids + stacked steel pipe pyramid
        for (const sb of [-0.16, 0.16]) {
          rboxAB(s, 0.06, sb - 0.014, 0.3, sb + 0.014, 0.006, 0.01, P.wood);
        }
        const emitPipe = (a: number, yc: number, col: RGB): void => {
          if (runAlongU) f.hcylV(f.b.m, -0.26, 0.26, a, yc, 0.022, col, 8, true);
          else f.hcylU(f.b.m, -0.26, 0.26, a, yc, 0.022, col, 8, true);
        };
        for (const pa of [0.125, 0.18, 0.235]) emitPipe(pa, 0.038, P.steel);
        for (const pa of [0.1525, 0.2075]) emitPipe(pa, 0.08, shade(P.steel, 0.88));
      }
    });
    return;
  }

  // A. Residential: Long connected backyards, gardens & ranches
  f.rbox(s, u0, v0, u1, v1, padBottom, 0.006 - padBottom, shade(LOT_MOWN[0], 0.85), { top: LOT_MOWN[0] });
  // 6 symmetric mown lawn stripes at y = 0.0082 (12 tris + 10 pad = 22 tris in core)
  const a0 = runAlongU ? u0 : v0;
  const a1 = runAlongU ? u1 : v1;
  for (const bc of [-0.375, -0.225, -0.075, 0.075, 0.225, 0.375]) {
    flatAB(a0 + 0.006, bc - 0.036, a1 - 0.006, bc + 0.036, 0.0082, LOT_MOWN[1]);
  }

  detail(f, () => {
    const v = Math.floor(r(1881) * 4);
    emitMidBlockFence(f, same, u0, v0, u1, v1, v === 1 ? 'ranch' : 'cedar');

    if (v === 0) {
      // Suburban Backyard: flagstone patio + picnic table/umbrella + timber garden shed + raised veggie bed + tree
      f.rbox(s, -0.36, 0.06, -0.04, 0.36, 0.0085, 0.005, shade(YARD_PATIO, 0.92), { top: YARD_PATIO });
      // Picnic table + benches + umbrella
      for (const du of [-0.036, 0.036]) f.box(s, -0.2 + du, 0.0135, 0.21, 0.008, 0.0175, 0.104, shade(P.wood, 0.8));
      f.box(s, -0.2, 0.022, 0.162, 0.096, 0.005, 0.018, P.wood);
      f.box(s, -0.2, 0.022, 0.258, 0.096, 0.005, 0.018, P.wood);
      f.box(s, -0.2, 0.031, 0.21, 0.1, 0.006, 0.062, shade(P.wood, 0.92), { top: P.woodLight });
      f.cyl(f.b.m, -0.2, 0.037, 0.21, 0.004, 0.056, P.steelDark, 5);
      f.cyl(s, -0.2, 0.088, 0.21, 0.068, 0.024, pick(UMBRELLA_PALETTE, r(1882)), 8, 0.003);
      // Small timber garden shed with pitched gable roof
      f.rbox(s, 0.1, -0.36, 0.36, -0.14, 0.006, 0.092, shade(P.wood, 0.96), { top: shade(P.wood, 0.85) });
      f.face(s, 0.23, -0.14, 0, 1, -0.028, 0.028, 0.008, 0.074, shade(P.timber, 1.05), 0, 0.0025);
      pitchedRoof(f, 0.1, -0.36, 0.36, -0.14, 0.098, 0.035, YARD_SHED_ROOF, {
        kind: 'gable',
        ridgeU: true,
        gableWall: shade(P.wood, 0.88),
        overhang: 0.018,
        thickness: 0.01,
      });
      // Raised wood veggie garden bed with planting rows
      f.rbox(s, -0.36, -0.34, -0.06, -0.14, 0.006, 0.022, P.wood, { top: P.woodLight });
      f.rbox(s, -0.345, -0.325, -0.075, -0.155, 0.024, 0.007, YARD_SOIL);
      let idx = 0;
      for (const rv of [-0.285, -0.195]) {
        for (const ru of [-0.3, -0.21, -0.12]) {
          f.dome(s, ru, 0.031, rv, 0.024, pick(LOT_WEEDS, r(1901 + idx++)), 5, 2, 0.85);
        }
      }
      f.tree(0.24, 0.22, 0.34, r(1885), false, 0.006);
    } else if (v === 1) {
      // Ranch Paddock & Orchard: open-front timber tack/hay barn + 2 golden hay rolls + watering trough + 2 orchard trees
      f.rbox(s, -0.36, -0.36, -0.04, -0.338, 0.006, 0.104, YARD_BARN_WOOD);
      f.rbox(s, -0.36, -0.338, -0.338, -0.12, 0.006, 0.104, shade(YARD_BARN_WOOD, 0.94));
      f.rbox(s, -0.062, -0.338, -0.04, -0.12, 0.006, 0.104, shade(YARD_BARN_WOOD, 0.94));
      f.rbox(s, -0.336, -0.336, -0.064, -0.122, 0.0085, 0.004, shade(P.wood, 0.78));
      f.rbox(s, -0.3, -0.31, -0.16, -0.21, 0.0125, 0.036, YARD_HAY, { top: shade(YARD_HAY, 1.08) });
      pitchedRoof(f, -0.36, -0.36, -0.04, -0.12, 0.11, 0.046, shade(P.terracottaDark, 0.92), {
        kind: 'gable',
        ridgeU: true,
        gableWall: YARD_BARN_WOOD,
        overhang: 0.02,
        thickness: 0.012,
      });
      // Two golden hay rolls
      f.hcylU(s, 0.08, 0.22, -0.24, 0.04, 0.034, YARD_HAY, 8, true);
      f.hcylU(s, 0.16, 0.3, -0.12, 0.04, 0.034, shade(YARD_HAY, 0.94), 8, true);
      // Rustic watering trough
      f.rbox(s, -0.3, 0.16, -0.08, 0.26, 0.006, 0.028, shade(P.timber, 1.15), { top: P.wood });
      f.flat(s, -0.285, 0.175, -0.095, 0.245, 0.036, P.water);
      // Two orchard trees
      f.tree(0.24, 0.24, 0.3, r(1886), false, 0.006);
      f.tree(0.04, 0.28, 0.29, r(1887), false, 0.006);
    } else if (v === 2) {
      // Backyard Pool & Terrace: travertine deck + inlaid turquoise pool + 2 sun loungers + umbrella + boxwood hedge
      f.rbox(s, -0.36, -0.26, 0.32, 0.28, 0.0085, 0.005, shade(YARD_TRAVERTINE, 0.92), { top: YARD_TRAVERTINE });
      // White coping kerb + inlaid turquoise water (zero emissive, zero coplanar hits with deck or loungers)
      f.rbox(s, -0.3, -0.2, 0.08, 0.08, 0.0135, 0.005, shade(P.white, 0.94), { top: P.white });
      f.flat(s, -0.282, -0.182, 0.062, 0.062, 0.0205, YARD_POOL_WATER);
      for (const lv of [-0.08, -0.04]) f.box(f.b.m, 0.072, 0.0185, lv, 0.006, 0.024, 0.006, P.steel);
      // Two poolside sun loungers + headrests (clear of pool coping)
      const lCol = pick([P.white, rgb('#2f7d7d'), rgb('#e05a47')], r(1888));
      f.box(s, 0.2, 0.0135, -0.09, 0.056, 0.009, 0.095, shade(lCol, 0.9), { top: lCol });
      f.box(s, 0.2, 0.0225, -0.12, 0.046, 0.006, 0.022, P.white);
      f.box(s, 0.2, 0.0135, 0.09, 0.056, 0.009, 0.095, shade(lCol, 0.9), { top: lCol });
      f.box(s, 0.2, 0.0225, 0.12, 0.046, 0.006, 0.022, P.white);
      // Colorful poolside umbrella
      f.cyl(f.b.m, -0.14, 0.0135, 0.19, 0.016, 0.008, P.steelDark, 6);
      f.cyl(f.b.m, -0.14, 0.0215, 0.19, 0.004, 0.072, P.steel, 5);
      f.cyl(s, -0.14, 0.088, 0.19, 0.072, 0.024, pick(UMBRELLA_PALETTE, r(1889)), 8, 0.003);
      // Potted patio shrub + trimmed boxwood hedge strip
      f.box(s, 0.22, 0.0135, 0.21, 0.036, 0.022, 0.036, P.terracotta);
      f.dome(s, 0.22, 0.0355, 0.21, 0.024, P.hedge, 6, 2, 1.1);
      f.rbox(s, -0.34, -0.38, 0.3, -0.31, 0.006, 0.046, shade(P.hedge, 0.92), { top: shade(P.hedge, 1.06) });
    } else {
      // Vegetable Garden & Meadow Yard: timber greenhouse with pitched glass roof + 2 raised beds + stepping stones + shade tree
      f.rbox(s, -0.36, -0.36, -0.06, -0.14, 0.006, 0.032, P.wood, { top: P.woodLight });
      f.rbox(f.b.g, -0.356, -0.356, -0.064, -0.144, 0.038, 0.046, P.winDay);
      f.prismU(f.b.g, -0.36, -0.06, -0.36, -0.14, 0.084, 0.042, P.winDay, shade(P.winDay, 0.88));
      f.rbox(s, -0.364, -0.256, -0.056, -0.244, 0.124, 0.008, P.wood);
      // Two raised wood planter beds with lush foliage tufts
      const beds: [number, number, boolean][] = [
        [-0.34, -0.16, false],
        [-0.08, 0.1, true],
      ];
      for (let bi = 0; bi < beds.length; bi++) {
        const [bv0, bv1, blooms] = beds[bi];
        const bvm = (bv0 + bv1) / 2;
        f.rbox(s, 0.04, bv0, 0.34, bv1, 0.006, 0.022, P.wood, { top: P.woodLight });
        f.rbox(s, 0.055, bv0 + 0.015, 0.325, bv1 - 0.015, 0.024, 0.007, YARD_SOIL);
        const tuftCols = blooms ? [LOT_WEEDS[0], LOT_WEEDS[1], rgb('#d9a638'), rgb('#c95f44')] : LOT_WEEDS;
        for (let i = 0; i < 4; i++) {
          f.dome(s, 0.095 + i * 0.064, 0.031, bvm + (i % 2 === 0 ? -0.025 : 0.025), 0.024, pick(tuftCols, r(1902 + bi * 4 + i)), 5, 2, 0.9);
        }
      }
      // Flagstone stepping stones
      const stones: [number, number][] = [
        [-0.02, 0.32],
        [-0.03, 0.2],
        [-0.02, 0.08],
        [-0.04, -0.04],
      ];
      for (const [su, sv] of stones) {
        f.box(s, su, 0.0085, sv, 0.065, 0.004, 0.052, shade(YARD_PATIO, 0.92), { top: YARD_PATIO });
      }
      f.tree(-0.24, 0.2, 0.38, r(1885), false, 0.006);
    }
  });
}

/**
 * Tidy empty zoned lot: mown-grass or gravel pad (gravel with tyre tracks + weed tufts), a low fence on
 * the sides that do not continue into another empty lot of the same zone, a "plot for sale" board in the
 * zone colour facing the street (one per run of lots) and, on industrial lots, a pallet stack.
 * Interior mid-block zoned tiles with nearby developed buildings upgrade into zone-matched backyards,
 * ranches, striped parking lots, or freight/laydown yards.
 * Adjacent empty lots merge into one parcel. Nothing is emissive (dark-lot rule); props are near-only.
 */
export function buildEmptyLot(lot: Lot): void {
  const { r } = lot;
  // PR #3 review F4: the terrain under a zoned tile is not flattened (isPad is 0 for empty tiles), so sample its corner
  // heights, lift the lot to the highest corner and extend the pad down to the lowest one (a skirt, no gap on slopes).
  let lift = 0, padBottom = 0;
  if (lot.mesh) {
    const [h0, h1, h2, h3] = tileCornerHeights(lot.mesh, lot.tiles, lot.tx, lot.ty);
    const hi = Math.max(h0, h1, h2, h3), lo = Math.min(h0, h1, h2, h3);
    if (Math.abs(hi - lot.y0) > 1e-4) lift = hi - lot.y0;
    if (hi - lo > 1e-4) padBottom = -(hi - lo + 0.01);
  }
  const f = lift === 0 ? lot.f : new Frame(lot.f.b, lot.f.cx, lot.f.cz, lot.f.y0 + lift, lot.f.rot);
  const s = f.b.s;
  const zone = lot.t.zone;
  const same = neighborLocalSides(lot.tiles, lot.tx, lot.ty, 1, 1, f.rot, (t) => t.structure === 'none' && t.zone === zone);
  const street = streetSides(lot);
  const hasStreet = street[0] || street[1] || street[2] || street[3];
  let hasDevelopedNearby = false;
  if (!hasStreet) {
    outer: for (let dy = -2; dy <= 2; dy++) {
      const row = lot.tiles[lot.ty + dy];
      if (!row) continue;
      const maxDx = 2 - Math.abs(dy);
      for (let dx = -maxDx; dx <= maxDx; dx++) {
        if (dx === 0 && dy === 0) continue;
        const nt = row[lot.tx + dx];
        if (
          nt &&
          nt.structure !== 'none' &&
          nt.structure !== 'ruins' &&
          nt.structure !== 'road' &&
          nt.structure !== 'bridge' &&
          nt.structure !== 'drawbridge' &&
          nt.structure !== 'pedestrian_street' &&
          nt.structure !== 'rail_track' &&
          nt.structure !== 'rail_bridge' &&
          nt.structure !== 'canal'
        ) {
          hasDevelopedNearby = true;
          break outer;
        }
      }
    }
  }
  const isMidBlockYard = !hasStreet && hasDevelopedNearby;
  // pad extents: run to the tile edge where the parcel continues, inset elsewhere
  const e = 0.5, ins = 0.03;
  const u0 = same[3] ? -e : -e + ins, u1 = same[1] ? e : e - ins;
  const v0 = same[2] ? -e : -e + ins, v1 = same[0] ? e : e - ins;
  if (isMidBlockYard) {
    buildMidBlockYard(lot, f, same, u0, v0, u1, v1, padBottom);
    return;
  }
  const roll = r(1801);
  const gravel = zone === 'industrial' ? roll < 0.8 : zone === 'mixed' ? roll < 0.72 : zone === 'commercial' ? roll < 0.55 : roll < 0.25;
  if (gravel) {
    f.rbox(s, u0, v0, u1, v1, padBottom, 0.006 - padBottom, shade(LOT_GRAVEL, 0.85), { top: shade(LOT_GRAVEL, 0.96 + r(1802) * 0.08) });
    // tyre tracks: two darker strips running in from the street (stop short of the mixed-use teal curb marker)
    const tu = (r(1803) - 0.5) * 0.3;
    const trackEnd = zone === 'mixed' ? v1 - 0.034 : v1 - 0.01;
    for (const du of [-0.05, 0.05]) f.flat(s, tu + du - 0.016, v0 + 0.08, tu + du + 0.016, trackEnd, 0.008, LOT_TRACK);
    // grass coming through and a patch of turned earth
    groundRect(f, u0 + 0.07, v0 + 0.08, u0 + 0.25, v0 + 0.2, LOT_WEEDS[0], 2);
    groundRect(f, u0 + 0.1, v0 + 0.17, u0 + 0.19, v0 + 0.27, LOT_WEEDS[1], 3);
    groundRect(f, u1 - 0.3, v1 - 0.27, u1 - 0.1, v1 - 0.13, LOT_DIRT, 4);
    groundRect(f, u1 - 0.18, v0 + 0.3, u1 - 0.07, v0 + 0.42, LOT_WEEDS[0], 5);
    detail(f, () => {
      for (let i = 0; i < 5; i++) {
        const wu = u0 + 0.05 + r(1810 + i) * (u1 - u0 - 0.1), wv = v0 + 0.05 + r(1820 + i) * (v1 - v0 - 0.1);
        if (Math.abs(wu - tu) < 0.08) continue;
        f.dome(s, wu, 0.006, wv, 0.014 + r(1830 + i) * 0.012, pick(LOT_WEEDS, r(1840 + i)), 5, 2, 0.8);
      }
    });
  } else {
    f.rbox(s, u0, v0, u1, v1, padBottom, 0.006 - padBottom, shade(LOT_MOWN[0], 0.85), { top: LOT_MOWN[0] });
    // mown stripes (lighter bands) across u
    const n = 4;
    const w = (v1 - v0) / (n * 2);
    for (let i = 0; i < n; i++) {
      const a = v0 + (i * 2 + 1) * w;
      f.flat(s, u0 + 0.004, a, u1 - 0.004, a + w, 0.008, LOT_MOWN[1]);
    }
    detail(f, () => {
      // a couple of wildflower clumps along the edge
      for (let i = 0; i < 2; i++) {
        const wu = u0 + 0.06 + r(1850 + i) * (u1 - u0 - 0.12);
        f.dome(s, wu, 0.006, v0 + 0.04, 0.018, pick([rgb('#e8c23a'), rgb('#e8e2d6'), rgb('#d65a7a')], r(1855 + i)), 5, 2, 0.7);
      }
    });
  }
  if (zone === 'mixed') {
    // Crisp teal curb/marker accent along exposed front/side edges (inset clear of fence posts & tyre tracks)
    if (!same[0]) f.rbox(s, u0 + 0.014, v1 - 0.044, u1 - 0.014, v1 - 0.01, 0.006, 0.012, shade(LOT_MIXED_CURB, 0.92), { top: LOT_MIXED_CURB });
    if (!same[3]) f.rbox(s, u0 + 0.01, v0 + 0.014, u0 + 0.042, v1 - 0.046, 0.006, 0.012, shade(LOT_MIXED_CURB, 0.92), { top: LOT_MIXED_CURB });
    if (!same[1]) f.rbox(s, u1 - 0.042, v0 + 0.014, u1 - 0.01, v1 - 0.046, 0.006, 0.012, shade(LOT_MIXED_CURB, 0.92), { top: LOT_MIXED_CURB });
  }
  // fence on the parcel boundary (near-only: sub-pixel when zoomed out)
  const picket = zone === 'residential';
  const fh = picket ? 0.03 : 0.045;
  const fc = picket ? PICKET : MESH;
  detail(f, () => {
    const rail = (a0: number, b0: number, a1: number, b1: number): void => {
      if (picket) {
        f.rbox(s, a0, b0, a1, b1, 0.006, 0.006, fc);
        f.rbox(s, a0, b0, a1, b1, 0.024, 0.006, fc);
      } else {
        f.rbox(s, a0, b0, a1, b1, 0.006, fh, LOT_HOARDING[zone ?? ''] ?? mix(MESH, LOT_GRAVEL, 0.35));
      }
    };
    const post = (pu: number, pv: number): void => f.box(f.b.m, pu, 0.006, pv, 0.01, fh + 0.006, 0.01, picket ? shade(PICKET, 0.92) : P.steelDark);
    const th = 0.005;
    const gap = 0.16;
    // front (+v): gate gap in the middle when it faces a street
    if (!same[0]) {
      if (street[0]) {
        rail(u0, v1 - th, -gap / 2, v1);
        rail(gap / 2, v1 - th, u1, v1);
        post(-gap / 2, v1 - th / 2);
        post(gap / 2, v1 - th / 2);
      } else rail(u0, v1 - th, u1, v1);
    }
    if (!same[2]) rail(u0, v0, u1, v0 + th);
    if (!same[3]) rail(u0, v0 + th, u0 + th, v1 - th);
    if (!same[1]) rail(u1 - th, v0 + th, u1, v1 - th);
    for (const [cu, cv, need] of [[u0, v0, !same[2] || !same[3]], [u1, v0, !same[2] || !same[1]], [u0, v1, !same[0] || !same[3]], [u1, v1, !same[0] || !same[1]]] as [number, number, boolean][]) {
      if (need) post(cu + (cu < 0 ? 0.0035 : -0.0035), cv + (cv < 0 ? 0.0035 : -0.0035)); // 1.5 mm proud of the rails (no coplanar faces)
    }
    // "plot for sale" board facing the street: one per run of lots (leftmost along the street)
    if (street[0] && !same[3] && r(1860) < 0.85) {
      const su = u0 + 0.12, sv = v1 - 0.05;
      const sc = ZONE_SIGN[zone] ?? ZONE_SIGN.residential;
      for (const pu of [su - 0.04, su + 0.04]) f.box(s, pu, 0.006, sv, 0.007, 0.07, 0.007, rgb('#6b5a48'));
      f.rbox(s, su - 0.052, sv + 0.0035, su + 0.052, sv + 0.0095, 0.05, 0.052, sc, { top: shade(sc, 1.1) });
      f.face(s, su, sv + 0.0095, 0, 1, -0.044, 0.044, 0.078, 0.094, SIGN_BOARD, 0, 0.0015);
      f.face(s, su, sv + 0.0095, 0, 1, -0.03, 0.012, 0.06, 0.068, SIGN_BOARD, 0, 0.0015);
    }
    if (zone === 'industrial' && r(1870) < 0.6) {
      // pallet stack + a drum
      const pu = u1 - 0.12, pv = v0 + 0.12;
      for (let k = 0; k < 3; k++) f.box(s, pu, 0.006 + k * 0.014, pv, 0.08, 0.012, 0.08, shade(P.woodLight, 0.95 - k * 0.04), { top: P.woodLight });
      f.cyl(f.b.m, pu - 0.08, 0.006, pv + 0.02, 0.018, 0.045, rgb('#2f5f9c'), 6);
    }
  });
}

/* ------------------------------------------------------------------------------------------ */
/* AD5: Parisian mansard block (mid-rise apartments)                                           */
/* ------------------------------------------------------------------------------------------ */
const ZINC: RGB[] = [rgb('#6f7b86'), rgb('#5f6b78'), rgb('#7d868c')];

/**
 * Haussmann-style limestone mid-rise: shopfront units on the ground floor, continuous wrought-iron
 * balconies on the 2nd and top floors, a zinc / slate mansard with dormers, paired chimney stacks and,
 * on a street corner, a domed corner turret.
 */
export function buildParisianBlock(lot: Lot): void {
  const { f, hu, hv, r, abandoned, damaged } = lot;
  const boarded = abandoned || damaged || lot.scorched;
  const lit = boarded ? 0 : lot.lit;
  const wc = (c: RGB): RGB => weatherCol(lot, c);
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(P.paving));
  const floors = Math.max(4, Math.min(7, 2 + lot.level + lot.density + (lot.w * lot.h >= 2 ? 1 : 0)));
  const wall = wc(tintCol(lot, pick([...P.limestone, P.stucco[3], P.stucco[0]], r(1901)), 1902, 0.7));
  const trim = wc(shade(wall, 1.05));
  const zinc = wc(pick(ZINC, r(1903)));
  const u0 = -hu + MARGIN, u1 = hu - MARGIN, v0 = -hv + MARGIN, v1 = hv - MARGIN - 0.02;
  const corner = boarded ? -1 : cornerSide(lot);
  const seed = lot.tx * 113 + lot.ty * 5;
  const topY = windowedBlock(f, u0, v0, u1, v1, 0.008, floors, {
    wall, trim, roof: wc(P.flatRoof[1]), bayW: 0.1, wFrac: 0.5, winH: FLOOR_H * 0.66, lit, boarded,
    shop: true, shopUnits: true, awning: wc(pick(AWNINGS_X, r(1904))), awningSides: corner >= 0 ? [corner] : [],
    cornice: true, parapet: false, clutter: false,
  }, seed);
  const gH = FLOOR_H * 1.5;
  const fy = (k: number): number => 0.008 + gH + (k - 1) * FLOOR_H; // bottom of floor k (k >= 1)
  if (!boarded) {
    balconyRow(f, u0 + 0.008, u1 - 0.008, v1, fy(1), 0.024, trim, P.steelDark, true);
    if (floors >= 4) balconyRow(f, u0 + 0.008, u1 - 0.008, v1, fy(floors - 1), 0.024, trim, P.steelDark, true);
    if (corner >= 0 && v1 - v0 > 0.5) {
      const sEdge = corner === 1 ? u1 : u0;
      balconyRow(f, v0 + 0.03, v1 - 0.12, sEdge, fy(1), 0.024, trim, P.steelDark, true, corner as 1 | 3);
      if (floors >= 4) balconyRow(f, v0 + 0.03, v1 - 0.12, sEdge, fy(floors - 1), 0.024, trim, P.steelDark, true, corner as 1 | 3);
    }
    const fv = hv - 0.036;
    emitFrontageProp(f, -hu + 0.16, fv, 0.008, r(1905) < 0.55 ? 'cafe' : 'planter', wc(P.wood));
    emitFrontageProp(f, hu - 0.18, fv, 0.008, r(1906) < 0.5 ? 'rack' : 'planter', wc(P.wood));
  }
  if (!boarded) {
    // the courtyard side: a service door and rain pipes
    const back = wallOf(u0, v0, u1, v1, 2);
    backDoor(lot, back, rear0(lot, back.w), 0.008, wc(P.door), trim);
    for (const e of [-1, 1]) drainpipe(lot, back, e * (back.w / 2 - 0.009), 0.008, topY - 0.054);
  }
  const deckY = mansard(f, u0 + 0.004, v0 + 0.004, u1 - 0.004, v1 - 0.004, topY, 0.09, zinc, lit, seed);
  // paired party-wall chimney stacks on the mansard top
  for (const cu of [u0 + 0.06, u1 - 0.06]) chimneyStack(f, cu, (v0 + v1) / 2, topY + 0.09, 0.05, wc(P.bricks[3]), 0.05);
  const tu = corner === 1 ? u1 - 0.02 : u0 + 0.02;
  if (!boarded) {
    // zinc deck: chimney-pot vents, hatches and skylights between the stacks (rooftops pass)
    const mv = (v0 + v1) / 2;
    const reserve = [u0 + 0.06, u1 - 0.06].map((cu) => [cu - 0.045, mv - 0.045, cu + 0.045, mv + 0.045]);
    if (corner >= 0) reserve.push([tu - 0.1, v1 - 0.12, tu + 0.1, v1 + 0.08]);
    mansardDeckFill(f, u0 + 0.004, v0 + 0.004, u1 - 0.004, v1 - 0.004, deckY, seed + 77, lot.era, reserve);
  }
  if (corner >= 0) {
    const ty0 = 0.008 + gH;
    cornerTurret(f, tu, v1 - 0.02, ty0, topY + 0.03 - ty0, 0.075, wall, trim, zinc, lit, seed, false);
  }
  if (!boarded) {
    const front = wallOf(u0, v0, u1, v1);
    const bays = Math.max(1, Math.round(front.w / 0.1));
    const row = (k: number): WinRow => ({ y: upperRow(0.008, true, k), bays, wFrac: 0.5, winH: FLOOR_H * 0.66 });
    // carved keystones, rain pipes; lanterns at level 2; window boxes and rusticated corners at level 3
    windowTrim(lot, front, row(1), { key: trim });
    drainpipe(lot, front, front.w / 2 - 0.009, 0.048, topY - 0.054);
    if (lot.level >= 2) {
      wallLantern(lot, front, -front.w / 2 + 0.016, 0.092);
      wallLantern(lot, front, front.w / 2 - 0.034, 0.092);
      windowTrim(lot, front, row(0), { key: trim });
    }
    if (lot.level >= 3) {
      windowTrim(lot, front, row(1), { boxes: true, skip: (tt) => Math.round((tt + front.w / 2) / (front.w / bays) - 0.5) % 2 === 1 });
      if (floors < 6) quoins(lot, front, upperRow(0.008, true, 0), topY - 0.06, trim);
    }
  }
}

/**
 * Equipment on a mansard's flat zinc deck: the deck is the mansard rect inset like mansard() does, then filled by
 * roofClutter's fill-only mode with the 'deck' kit (vents, hatches, skylights), clear of `reserve`.
 */
function mansardDeckFill(f: Frame, u0: number, v0: number, u1: number, v1: number, deckY: number, seed: number, era: number, reserve: number[][]): void {
  const i = Math.min(0.03, (u1 - u0) * 0.1, (v1 - v0) * 0.1);
  roofClutter(f, u0 + i, v0 + i, u1 - i, v1 - i, deckY, seed, { fillOnly: true, kit: 'deck', era, reserve });
}

/* ------------------------------------------------------------------------------------------ */
/* AD5: mixed-use corner building (shops below, flats above)                                   */
/* ------------------------------------------------------------------------------------------ */
/* ------------------------------------------------------------------------------------------ */
/* Mixed-Use Zoning: glazed storefront + apartment base builders (shophouse, block, tower)     */
/* ------------------------------------------------------------------------------------------ */
const MIXED_MEMBRANE = rgb('#7e8792');
const MIXED_STEEL = rgb('#828d98');
const MIXED_RETAIL_GLASS = rgb('#5b7c92');
const MIXED_APT_GLASS = rgb('#5d7b90');
const MIXED_TURF = rgb('#6f9c4e');
const MIXED_PARAPET = rgb('#e8e2d6');
const MIXED_SHOP_FASCIAS: RGB[] = [
  rgb('#2e5f58'),
  rgb('#8c3d32'),
  rgb('#355678'),
  rgb('#7d5d38'),
  rgb('#48684a'),
  rgb('#6e485c'),
];

/**
 * Watertight glazed facade band between two matching 2D rings (decreasing-theta order).
 * Routes BOTH lit and unlit glass panes into `f.b.g` with `dayGlassTint(..., <= 0.16)`,
 * fine mullions in `lodNear`, and clean 1-quad-per-edge ribbons in `lodFar`.
 * Emissive bands:
 *   - `office = true` (ground retail / transom): strictly `0.15..0.21`
 *   - `office = false` (residential apartments): strictly `0.32..0.72`
 */
function emitMixedGlazedBand(
  f: Frame,
  bot: readonly Pt2[],
  top: readonly Pt2[],
  y0: number,
  y1: number,
  mullionCol: RGB,
  glassCol: RGB,
  on: boolean,
  bandIdx: number,
  totalBands: number,
  seed: number,
  office: boolean,
  masonry: boolean,
  forceOneLit = false,
  targetBayW = 0.128,
  mullFrac?: number
): boolean {
  const n = bot.length;
  const grad = 0.94 + 0.1 * (totalBands > 1 ? bandIdx / (totalBands - 1) : 0.5);
  const useLod = hasLod(f) && !f.b.s.sink;
  const mulNear = useLod ? f.b.s.lodNear! : f.b.s;
  const glassNear = useLod ? f.b.g.lodNear! : f.b.g;
  const glassFar = useLod ? f.b.g.lodFar! : null;
  const lerpPt = (a: Pt2, b: Pt2, s: number): Pt2 => [a[0] + (b[0] - a[0]) * s, a[1] + (b[1] - a[1]) * s];
  const floorProb = !on
    ? 0
    : office
      ? 0.78
      : hash01(seed * 3 + bandIdx * 7, 55, 733) < 0.72
        ? 0.74
        : 0.34;
  const warmBase: RGB = [
    Math.max(glassCol[0], glassCol[2] * 0.92),
    Math.min(glassCol[1], Math.max(glassCol[0], glassCol[2] * 0.88)),
    glassCol[2] * 0.74,
  ];
  const emisOf = (h: number): number => (office ? 0.155 + h * 0.052 : 0.34 + h * 0.36);
  let anyLit = false;

  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    const b0 = bot[i];
    const b1 = bot[j];
    const t0 = top[i];
    const t1 = top[j];
    const sideShade = i % 2 === 0 ? 1.0 : 0.93;
    const edgeLen = Math.hypot(b1[0] - b0[0], b1[1] - b0[1]);
    const mulC = shade(mullionCol, sideShade);
    if (edgeLen < 0.055) {
      f.quad(f.b.s, [b0[0], y0, b0[1]], [b1[0], y0, b1[1]], [t1[0], y1, t1[1]], [t0[0], y1, t0[1]], mulC, 0);
      continue;
    }
    const bays = Math.max(1, Math.min(8, Math.round(edgeLen / targetBayW)));
    const endPier = masonry ? Math.min(0.18, Math.max(0.1, 0.036 / edgeLen)) : Math.min(0.12, Math.max(0.045, 0.018 / edgeLen));
    const bayStep = (1 - 2 * endPier) / bays;
    const halfMul = bays > 1 ? bayStep * (mullFrac ?? (masonry ? 0.28 : 0.14)) : 0;

    const emitSeg = (bat: Frame['b']['s'], sA: number, sB: number, col: RGB, eVal: number): void => {
      if (sB - sA < 1e-4) return;
      const pb0 = lerpPt(b0, b1, sA);
      const pb1 = lerpPt(b0, b1, sB);
      const pt0 = lerpPt(t0, t1, sA);
      const pt1 = lerpPt(t0, t1, sB);
      f.quad(bat, [pb0[0], y0, pb0[1]], [pb1[0], y0, pb1[1]], [pt1[0], y1, pt1[1]], [pt0[0], y1, pt0[1]], col, eVal);
    };

    emitSeg(mulNear, 0, endPier, mulC, 0);
    let edgeLit = 0;
    for (let k = 0; k < bays; k++) {
      const cell0 = endPier + k * bayStep;
      const cell1 = endPier + (k + 1) * bayStep;
      const win0 = k === 0 ? cell0 : cell0 + halfMul;
      const win1 = k === bays - 1 ? cell1 : cell1 - halfMul;
      if (k > 0) emitSeg(mulNear, cell0 - halfMul, win0, mulC, 0);
      const hLit = hash01(seed + i * 71 + k * 23, bandIdx * 41 + 3, 464);
      const mustLit = on && forceOneLit && !anyLit;
      const isLit = on && (hLit < floorProb || mustLit);
      const hTint = hash01(seed + i * 19 + k * 43, bandIdx * 17 + 9, 468);
      if (isLit) {
        anyLit = true;
        edgeLit++;
        const isWarm = office ? hTint >= 0.45 : hTint < 0.9;
        const tint = office ? (isWarm ? WARM_LIT : COOL_LIT) : hTint < 0.62 ? WARM_LIT : hTint < 0.9 ? AMBER_LIT : COOL_LIT;
        const base = isWarm ? warmBase : glassCol;
        emitSeg(glassNear, win0, win1, shade(dayGlassTint(base, tint, true, 0.15), sideShade * grad), emisOf(hTint));
      } else {
        const hDay = hash01(seed + i * 37 + k * 19, bandIdx * 53 + 11, 467);
        const pane = hDay < 0.35 ? shade(glassCol, 0.88) : hDay > 0.72 ? mix(glassCol, rgb('#98c0da'), 0.15) : shade(glassCol, 0.96 + hDay * 0.08);
        emitSeg(glassNear, win0, win1, shade(pane, sideShade * grad), 0);
      }
    }
    emitSeg(mulNear, 1 - endPier, 1, mulC, 0);

    if (glassFar) {
      const hFar = hash01(seed + i * 31, bandIdx * 19 + 5, 469);
      const farLit = on && edgeLit > 0 && (floorProb > 0.45 || hFar < floorProb);
      const farTint = office ? (hFar < 0.45 ? COOL_LIT : WARM_LIT) : WARM_LIT;
      const farBase = mix(office ? glassCol : warmBase, mullionCol, masonry ? 0.5 : 0.18);
      const farCol = shade(dayGlassTint(farBase, farTint, farLit, 0.14), sideShade * grad);
      f.quad(glassFar, [b0[0], y0, b0[1]], [b1[0], y0, b1[1]], [t1[0], y1, t1[1]], [t0[0], y1, t0[1]], farCol, farLit ? emisOf(hFar * 0.85) : 0);
    }
  }
  return anyLit;
}

/** Flush watertight stack of solid spandrels and `emitMixedGlazedBand` window rows. Returns top y. */
function emitMixedGlazedRingStack(
  f: Frame,
  ring: readonly Pt2[],
  yStart: number,
  totalH: number,
  floors: number,
  spandrelCol: RGB,
  glassCol: RGB,
  on: boolean,
  seed: number,
  office: boolean,
  masonry: boolean,
  topCol: RGB,
  opts: { bayW?: number; mullFrac?: number; spFrac?: number; cap?: boolean } = {}
): number {
  const nFloors = Math.max(1, floors);
  const bandH = totalH / nFloors;
  const spH = Math.max(0.018, Math.min(0.044, bandH * (opts.spFrac ?? (masonry ? 0.42 : 0.3))));
  let anyLit = false;
  for (let b = 0; b < nFloors; b++) {
    const y0 = yStart + b * bandH;
    const ySp = y0 + spH;
    const yNext = yStart + (b + 1) * bandH;
    emitLoft(f, f.b.s, ring, ring, y0, ySp, spandrelCol, topCol, 0, false);
    const hit = emitMixedGlazedBand(
      f,
      ring,
      ring,
      ySp,
      yNext,
      spandrelCol,
      glassCol,
      on,
      b,
      nFloors,
      seed,
      office,
      masonry,
      b === nFloors - 1 && !anyLit,
      opts.bayW ?? 0.128,
      opts.mullFrac
    );
    if (hit) anyLit = true;
  }
  if (opts.cap === false) return yStart + totalH;
  const capTop = yStart + totalH + Math.min(0.02, spH * 0.65);
  emitLoft(f, f.b.s, ring, ring, yStart + totalH, capTop, spandrelCol, topCol, 0, true);
  return capTop;
}

/** Shared mixed-use shop-house core. `buildMixedUse` preserves legacy visuals; `buildMixedBlock` uses D2 envelope + f.b.g bands. */
function buildMixedUseInner(lot: Lot, mode: 'legacy' | 'mixed_block'): void {
  const { f, hu, hv, r, abandoned, damaged } = lot;
  const s = f.b.s;
  const boarded = abandoned || damaged || lot.scorched;
  const lit = boarded ? 0 : lot.lit;
  const on = lit > 0 && !boarded;
  const wc = (c: RGB): RGB => weatherCol(lot, c);
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(P.paving));
  const oldTown = lot.district === 'oldtown';
  const floors =
    mode === 'mixed_block'
      ? Math.max(4, Math.min(5, 3 + lot.level + (lot.level >= 2 && lot.density >= 2 && r(1923) < 0.65 ? 1 : 0)))
      : Math.max(3, Math.min(5, 2 + lot.level + (lot.density >= 2 ? 1 : 0)));
  const mat = r(1911);
  const wall = wc(tintCol(lot, oldTown ? pick(P.oldTown, mat) : mat < 0.45 ? pick(P.bricks, r(1912)) : mat < 0.75 ? pick(PASTEL_ROW, r(1912)) : pick(P.stucco, r(1912)), 1913));
  const trim = wc(oldTown ? P.limestone[2] : mat < 0.45 ? pick(P.limestone, r(1914)) : P.white);
  const corner = boarded ? -1 : cornerSide(lot);
  const u0 = -hu + MARGIN, u1 = hu - MARGIN, v0 = -hv + MARGIN, v1 = hv - MARGIN - (oldTown ? 0.08 : 0.03);
  const seed = lot.tx * 127 + lot.ty * 3;
  const rk = r(1915);
  const roofKind = oldTown ? 'hip' : rk < 0.35 ? 'mansard' : rk < 0.65 ? 'hip' : 'deck';
  // old town: a street of shop-houses was one hip roof in one orange; now hip / clipped gable / gable and a tone each
  const oldKind: 'hip' | 'clipped_gable' | 'gable' = r(1920) < 0.5 ? 'hip' : r(1920) < 0.78 ? 'clipped_gable' : 'gable';
  const roofTile = wc(oldTown ? terracottaRoof(lot, 1916) : pick(P.roofTiles, r(1916)));
  const gH = mode === 'mixed_block' ? 0.145 : FLOOR_H * 1.5;
  let topY: number;

  if (mode === 'mixed_block') {
    const ring = rectRing(u0, v0, u1, v1);
    const yBase = 0.008;
    const yPlinth = yBase + 0.024;
    const yGroundTop = yBase + gH;
    // Solid plinth + glazed double-bay storefront + shop fascia band
    emitLoft(f, s, rectRing(u0 - 0.004, v0 - 0.004, u1 + 0.004, v1 + 0.004), rectRing(u0 - 0.004, v0 - 0.004, u1 + 0.004, v1 + 0.004), yBase, yPlinth, shade(trim, 0.85), trim, 0, false);
    const storeCol = wc(MIXED_RETAIL_GLASS);
    const fasciaCol = wc(pick(MIXED_SHOP_FASCIAS, r(1917)));
    emitMixedGlazedBand(f, ring, ring, yPlinth, yGroundTop - 0.018, shade(wall, 0.88), storeCol, on, 0, floors, seed + 5, true, false, false, 0.155, 0.14);
    emitLoft(f, s, rectRing(u0 - 0.009, v0 - 0.009, u1 + 0.009, v1 + 0.009), rectRing(u0 - 0.009, v0 - 0.009, u1 + 0.009, v1 + 0.009), yGroundTop - 0.018, yGroundTop + 0.002, oldTown ? trim : fasciaCol, trim, 0, false);
    if (!oldTown && !boarded) {
      const awnCol = wc(pick(AWNINGS_X, r(1917)));
      stripedAwning(f, 0, u0 + 0.02, u1 - 0.02, v1, yGroundTop - 0.026, 0.044, awnCol, rgb('#f0e9db'), 0.02);
      if (corner >= 0) {
        const edge = corner === 1 ? u1 : u0;
        awning(f, corner, v0 + 0.03, v1 - 0.03, edge, yGroundTop - 0.026, 0.04, awnCol, 0.02);
      }
    }
    // Upper residential apartment storeys: flush spandrels + warm f.b.g panes (0.32..0.72)
    const upperH = (floors - 1) * FLOOR_H;
    topY = emitMixedGlazedRingStack(f, ring, yGroundTop + 0.002, upperH, floors - 1, wall, wc(MIXED_APT_GLASS), on, seed + 17, false, true, wc(MIXED_MEMBRANE), { bayW: 0.12, spFrac: 0.4 });
    // Projecting cornice + perimeter parapet framing recessed roof membrane
    f.rbox(s, u0 - 0.018, v0 - 0.018, u1 + 0.018, v1 + 0.018, topY - 0.014, 0.016, shade(trim, 0.96), { top: trim });
    if (roofKind === 'deck') {
      f.flat(s, u0 + 0.023, v0 + 0.023, u1 - 0.023, v1 - 0.023, topY + 0.0032, wc(MIXED_MEMBRANE));
      parapet(f, u0, v0, u1, v1, topY + 0.002, 0.016, 0.022, wc(MIXED_PARAPET));
    }
  } else {
    topY = windowedBlock(f, u0, v0, u1, v1, 0.008, floors, {
      wall, trim, roof: wc(P.flatRoof[0]), bayW: 0.12, lit, boarded,
      shop: true, shopUnits: !oldTown, awning: oldTown ? null : wc(pick(AWNINGS_X, r(1917))), awningSides: !oldTown && corner >= 0 ? [corner] : [],
      cornice: !oldTown, parapet: roofKind === 'deck', clutter: false,
    }, seed);
  }

  if (oldTown) {
    // portici: arcade carried on piers in front of the shops, walkway slab above
    arcadeFront(f, u0, u1, v1, 0.008, gH - 0.03, 0.07, Math.max(3, Math.round((u1 - u0) / 0.2)), shade(wall, 0.97), wc(P.limestone[1]));
  }
  // bay window over the shops, away from the corner turret
  const tw = 0.08;
  if (!boarded && floors >= 3 && u1 - u0 > 0.5 && mode === 'legacy') {
    const bc = corner === 1 ? u0 + (u1 - u0) * 0.33 : corner === 3 ? u1 - (u1 - u0) * 0.33 : 0;
    bayStack(f, bc, v1, 0.008 + gH + 0.01, floors - 1, (topY - 0.03 - (0.008 + gH + 0.01)) / (floors - 1), 0.15, 0.03, shade(wall, 0.97), trim, oldTown ? roofTile : wc(P.slate), lit, seed);
  }
  if (!boarded && !oldTown) {
    if (mode === 'mixed_block') {
      const fu0 = corner === 3 ? u0 + 0.11 : u0 + 0.03;
      const fu1 = corner === 1 ? u1 - 0.11 : u1 - 0.03;
      if (fu1 - fu0 > 0.1) {
        balconyRow(f, fu0, fu1, v1, 0.008 + gH + FLOOR_H, 0.022, shade(trim, 0.96), MIXED_STEEL, true);
        if (floors >= 5) balconyRow(f, fu0, fu1, v1, 0.008 + gH + FLOOR_H * 2, 0.022, shade(trim, 0.96), MIXED_STEEL, true);
      }
    }
    if (corner >= 0 && v1 - v0 > 0.5) {
      const sEdge = corner === 1 ? u1 : u0;
      balconyRow(f, v0 + 0.04, v1 - 0.11, sEdge, 0.008 + gH, 0.024, shade(trim, 0.96), mode === 'mixed_block' ? MIXED_STEEL : P.steelDark, true, corner as 1 | 3);
    }
  }
  loadingBay(lot, wallOf(u0, v0, u1, v1, 2), 0.008, { goods: true, canopy: shade(trim, 0.8), pipeTop: topY - 0.056 });
  if (roofKind === 'mansard') {
    const deckY = mansard(f, u0 + 0.004, v0 + 0.004, u1 - 0.004, v1 - 0.004, topY, 0.072, wc(P.slate), lit, seed);
    if (!boarded) {
      const cu = corner === 1 ? u1 - 0.01 : u0 + 0.01;
      const reserve = corner >= 0 && !oldTown ? [[cu - tw - 0.03, v1 - tw - 0.04, cu + tw + 0.03, v1 + tw]] : [];
      mansardDeckFill(f, u0 + 0.004, v0 + 0.004, u1 - 0.004, v1 - 0.004, deckY, seed + 77, lot.era, reserve);
    }
  } else if (roofKind === 'hip') {
    pitchedRoof(f, u0, v0, u1, v1, topY, oldTown ? 0.088 + r(1921) * 0.03 : 0.085 + r(1921) * 0.035, roofTile, {
      kind: oldTown ? oldKind : 'hip', overhang: oldTown ? 0.03 : 0.02, trim, gableWall: wall, dormers: oldTown ? 0 : 2, lit, seed, chimney: { u: u0 + 0.08, v: v0 + 0.08, col: wc(P.bricks[0]) },
    });
  } else if (!boarded) {
    if (mode === 'mixed_block') {
      detail(f, () => {
        f.rbox(s, u0 + 0.05, v0 + 0.05, u0 + 0.18, v0 + 0.17, topY + 0.004, 0.046, shade(trim, 0.9), { top: MIXED_MEMBRANE });
        f.rbox(f.b.m, u1 - 0.16, v0 + 0.06, u1 - 0.07, v0 + 0.15, topY + 0.004, 0.032, MIXED_STEEL);
        // Subtle skylight glass + corner rooftop planter for richer 5th facade
        f.rbox(f.b.g, u0 + 0.07, v1 - 0.16, u0 + 0.2, v1 - 0.07, topY + 0.004, 0.012, dayGlassTint(MIXED_APT_GLASS, COOL_LIT, on, 0.12));
        f.rbox(s, u1 - 0.17, v1 - 0.15, u1 - 0.06, v1 - 0.06, topY + 0.004, 0.014, wc(MIXED_PARAPET), { top: wc(MIXED_TURF) });
      });
    } else {
      roofDeck(f, u0 + 0.03, v0 + 0.03, u1 - 0.03, v1 - 0.03, topY, seed, { lit, boarded });
    }
  }
  if (corner >= 0 && !oldTown) {
    const cu = corner === 1 ? u1 - 0.01 : u0 + 0.01;
    const y0t = 0.008 + gH;
    cornerTurret(f, cu, v1 - 0.01, y0t, topY + (roofKind === 'hip' ? 0.04 : 0.018) - y0t, tw, wall, trim, wc(r(1918) < 0.5 ? P.copper : P.slate), lit, seed, true);
  }
  if (!boarded) {
    lampPost(f, corner === 1 ? -hu + 0.08 : hu - 0.08, hv - 0.03, 0.008, 0.085, lit > 0);
    const pu = corner === 1 ? hu - 0.18 : -hu + 0.18;
    const fv = oldTown ? hv - 0.038 : hv - 0.036;
    emitFrontageProp(f, pu, fv, 0.008, r(1919) < 0.45 ? 'cafe' : r(1919) < 0.78 ? 'planter' : 'rack', wc(P.wood));
    if (mode === 'mixed_block') {
      emitFrontageProp(f, -pu, fv, 0.008, r(1922) < 0.55 ? 'cafe' : 'planter', wc(P.wood));
    }
  }
  if (!boarded && mode === 'legacy') {
    const front = wallOf(u0, v0, u1, v1);
    const bays = Math.max(1, Math.round(front.w / 0.12));
    const bayAt = floors >= 3 && u1 - u0 > 0.5 ? (corner === 1 ? u0 + (u1 - u0) * 0.33 : corner === 3 ? u1 - (u1 - u0) * 0.33 : 0) : null;
    const clear = (tt: number): boolean => bayAt !== null && Math.abs(front.cu + tt - bayAt) < 0.092;
    const shutter = wc(pick(LOFT_FRAMES, r(620)));
    // flats above the shops: shutters on old streets, window boxes as the building prospers
    windowTrim(lot, front, { y: upperRow(0.008, true, 0), bays }, { shutters: oldTown || lot.level >= 2 ? shutter : undefined, boxes: lot.level >= 2, skip: clear });
    if (lot.level >= 3 && floors >= 3) windowTrim(lot, front, { y: upperRow(0.008, true, 1), bays }, { shutters: shutter, key: trim, skip: clear });
    if (!oldTown) {
      hangingSign(lot, front, corner === 1 ? -front.w / 2 + 0.02 : front.w / 2 - 0.02, 0.158, wc(pick(AWNINGS_X, r(621))));
      if (lot.level >= 2) {
        wallLantern(lot, front, -front.w / 2 + 0.034, 0.092);
        drainpipe(lot, front, -front.w / 2 + 0.008, 0.048, topY - 0.054);
        if (lot.era >= 4) acUnit(lot, front, front.w / 2 - 0.05, upperRow(0.008, true, 1) - 0.021);
      }
    }
  }
}

/**
 * 3–5 storey shop-house. Street level: independent shopfront units (or an arcade in the old town).
 * Above: brick / painted render flats with a bay window. Roof: mansard, hip or flat with a roof deck
 * (old town: terracotta hip). A street corner gets a turret with a conical cap.
 */
export function buildMixedUse(lot: Lot): void {
  buildMixedUseInner(lot, 'legacy');
}

/** D2 Mixed-Use Block (`0.48–0.74`): 4–5 storey shop-house / arcade block with cafés, balconies & f.b.g glazing. */
export function buildMixedBlock(lot: Lot): void {
  buildMixedUseInner(lot, 'mixed_block');
}

/**
 * D1 Mixed-Use Shophouse (`0.24–0.42`): cozy 2–3 storey shopfront below + apartments above.
 * Glazed storefronts & transoms (`0.15..0.21`), warm apartment windows (`0.32..0.72` in `f.b.g`),
 * fabric awnings, sidewalk café seating, flower boxes/Juliette balconies, clean pitched or parapet roof.
 */
export function buildShophouse(lot: Lot): void {
  const { f, hu, hv, r, abandoned, damaged } = lot;
  const s = f.b.s;
  const boarded = abandoned || damaged || lot.scorched;
  const on = !boarded && lot.lit > 0;
  const wc = (c: RGB): RGB => weatherCol(lot, c);
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(P.paving));
  const oldTown = lot.district === 'oldtown';
  const u0 = -hu + MARGIN;
  const u1 = hu - MARGIN;
  const v0 = -hv + MARGIN;
  const v1 = hv - MARGIN - 0.04;
  const ring = rectRing(u0, v0, u1, v1);
  const seed = lot.tx * 139 + lot.ty * 11;
  const corner = boarded ? -1 : cornerSide(lot);

  const upperFl = lot.level >= 2 || r(1930) < 0.55 ? 2 : 1;
  const gH = 0.125;
  const flH = upperFl === 1 ? 0.112 : 0.098;
  const y0 = 0.008;
  const yPlinth = y0 + 0.022;
  const yGroundTop = y0 + gH;
  const mat = r(1931);
  const wall = wc(tintCol(lot, oldTown ? pick(P.oldTown, mat) : mat < 0.4 ? pick(PASTEL_ROW, r(1932)) : mat < 0.75 ? pick(P.bricks, r(1932)) : pick(P.stucco, r(1932)), 1933));
  const trim = wc(oldTown ? P.limestone[2] : mat < 0.4 ? P.white : pick(P.limestone, r(1934)));
  const fasciaCol = wc(pick(MIXED_SHOP_FASCIAS, r(1935)));

  // Ground-floor stone plinth + mullioned glazed storefront & transom band (`0.15..0.21` in `f.b.g`)
  emitLoft(f, s, rectRing(u0 - 0.004, v0 - 0.004, u1 + 0.004, v1 + 0.004), rectRing(u0 - 0.004, v0 - 0.004, u1 + 0.004, v1 + 0.004), y0, yPlinth, shade(trim, 0.86), trim, 0, false);
  emitMixedGlazedBand(f, ring, ring, yPlinth, yGroundTop - 0.016, shade(fasciaCol, 0.92), wc(MIXED_RETAIL_GLASS), on, 0, upperFl + 1, seed + 3, true, false, false, 0.15, 0.14);
  emitLoft(f, s, rectRing(u0 - 0.008, v0 - 0.008, u1 + 0.008, v1 + 0.008), rectRing(u0 - 0.008, v0 - 0.008, u1 + 0.008, v1 + 0.008), yGroundTop - 0.016, yGroundTop + 0.002, oldTown ? trim : fasciaCol, trim, 0, false);

  if (oldTown) {
    arcadeFront(f, u0, u1, v1, y0, gH - 0.03, 0.055, Math.max(2, Math.round((u1 - u0) / 0.22)), shade(wall, 0.97), wc(P.limestone[1]));
  } else if (!boarded) {
    const awnCol = wc(pick(AWNINGS_X, r(1936)));
    stripedAwning(f, 0, u0 + 0.02, u1 - 0.02, v1, yGroundTop - 0.022, 0.038, awnCol, rgb('#f2ebde'), 0.018);
    if (corner >= 0) {
      const edge = corner === 1 ? u1 : u0;
      awning(f, corner, v0 + 0.03, v1 - 0.03, edge, yGroundTop - 0.022, 0.034, awnCol, 0.018);
    }
  }

  // Upper 1–2 apartment storeys: warm residential emissive (`0.32..0.72` in `f.b.g`)
  const yRoof = emitMixedGlazedRingStack(
    f,
    ring,
    yGroundTop + 0.002,
    upperFl * flH,
    upperFl,
    wall,
    wc(MIXED_APT_GLASS),
    on,
    seed + 19,
    false,
    true,
    wc(MIXED_MEMBRANE),
    { bayW: 0.135, spFrac: 0.42 }
  );

  // Near-only Juliette balconies, flower boxes & sidewalk café seating
  if (!boarded) {
    detail(f, () => {
      const boxCol = pick([rgb('#c9586a'), rgb('#e4b84a'), rgb('#dfddd6')], r(1937));
      const bayU = Math.min(0.14, (u1 - u0) * 0.24);
      for (const du of [-bayU, bayU]) {
        // Flower box + foliage tuft seated proud of front wall
        f.rbox(s, du - 0.044, v1 + 0.004, du + 0.044, v1 + 0.022, yGroundTop + 0.032, 0.018, shade(P.wood, 0.92), { top: boxCol });
      }
      if (upperFl >= 2) {
        balconyRow(f, u0 + 0.05, u1 - 0.05, v1, yGroundTop + flH + 0.008, 0.02, shade(trim, 0.96), MIXED_STEEL, true);
      }
      // Sidewalk café tables / planter flanking front entrance
      emitFrontageProp(f, -hu + 0.16, hv - 0.05, y0, r(1938) < 0.65 ? 'cafe' : 'planter', wc(P.wood));
      if (hu > 0.44) emitFrontageProp(f, hu - 0.16, hv - 0.05, y0, r(1939) < 0.5 ? 'planter' : 'cafe', wc(P.wood));
      // Timber/brass front door surround
      f.rbox(s, -0.028, v1 + 0.002, 0.028, v1 + 0.01, y0, 0.072, shade(fasciaCol, 0.85));
    });
  }

  // Roof strictly inside D1 envelope `0.24..0.42`
  const pitched = oldTown || r(1940) < 0.5;
  if (pitched) {
    const ridgeH = Math.min(0.068, Math.max(0.048, 0.402 - yRoof));
    const roofTile = wc(oldTown ? terracottaRoof(lot, 1941) : pick(P.roofTiles, r(1941)));
    pitchedRoof(f, u0, v0, u1, v1, yRoof, ridgeH, roofTile, {
      kind: r(1942) < 0.55 ? 'hip' : 'gable',
      overhang: 0.022,
      trim,
      gableWall: wall,
      lit: 0,
      seed,
    });
    if (yRoof + ridgeH + 0.016 <= 0.418) {
      f.rbox(s, u0 + 0.07, v0 + 0.07, u0 + 0.125, v0 + 0.125, yRoof + 0.018, Math.min(0.064, 0.415 - (yRoof + 0.018)), wc(P.bricks[0]), { top: trim });
    }
  } else {
    f.flat(s, u0 + 0.023, v0 + 0.023, u1 - 0.023, v1 - 0.023, yRoof + 0.0022, wc(MIXED_MEMBRANE));
    parapet(f, u0, v0, u1, v1, yRoof, 0.016, 0.022, wc(MIXED_PARAPET));
    detail(f, () => {
      f.rbox(s, u0 + 0.055, v0 + 0.055, u0 + 0.15, v0 + 0.13, yRoof + 0.003, 0.026, shade(trim, 0.9), { top: MIXED_MEMBRANE });
      f.rbox(f.b.g, u1 - 0.15, v0 + 0.06, u1 - 0.06, v0 + 0.14, yRoof + 0.003, 0.01, dayGlassTint(MIXED_APT_GLASS, COOL_LIT, on, 0.12));
    });
  }
}

const MIXED_TOWER_PALETTES: ReadonlyArray<{ spandrel: string; trim: string; retailGlass: string; aptGlass: string; metal: string }> = [
  { spandrel: '#e2d9c8', trim: '#f2ece0', retailGlass: '#567c92', aptGlass: '#5a788d', metal: '#92826a' },
  { spandrel: '#cdd1d4', trim: '#eef0f2', retailGlass: '#4e7894', aptGlass: '#5c829a', metal: '#788490' },
  { spandrel: '#cf9576', trim: '#efe6da', retailGlass: '#58788c', aptGlass: '#5d7486', metal: '#8f7f6f' },
  { spandrel: '#c6d1c6', trim: '#eef0ea', retailGlass: '#527e86', aptGlass: '#5d8288', metal: '#7c8982' },
];

/**
 * D3 Mixed-Use Tower (`1.15–1.95`): 2-storey glazed double-height retail podium (awning canopy,
 * mullioned glass `0.15..0.21` in `f.b.g`) topped by a stepped residential apartment tower
 * (warm `0.32..0.72` in `f.b.g`, crisp bright-rimmed sky-terrace garden, mechanical penthouse).
 */
export function buildMixedTower(lot: Lot): void {
  const { f, hu, hv, r, abandoned, damaged } = lot;
  const s = f.b.s;
  const boarded = abandoned || damaged || lot.scorched;
  const on = !boarded && lot.lit > 0;
  const wc = (c: RGB): RGB => weatherCol(lot, c);
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(P.paving));

  const pal = MIXED_TOWER_PALETTES[Math.floor(r(1945) * MIXED_TOWER_PALETTES.length) % MIXED_TOWER_PALETTES.length];
  const spandrel = wc(rgb(pal.spandrel));
  const trim = wc(rgb(pal.trim));
  const metal = wc(rgb(pal.metal));
  const retailGlass = wc(rgb(pal.retailGlass));
  const aptGlass = wc(rgb(pal.aptGlass));
  const u0 = -hu + MARGIN;
  const u1 = hu - MARGIN;
  const v0 = -hv + MARGIN;
  const v1 = hv - MARGIN - 0.03;
  const w = Math.max(0.28, u1 - u0);
  const d = Math.max(0.28, v1 - v0);
  const seed = lot.tx * 151 + lot.ty * 17;
  const corner = boarded ? -1 : cornerSide(lot);

  // 1. 2-storey glazed double-height retail podium (`0.008..0.248`)
  const y0 = 0.008;
  const yPlinth = y0 + 0.024;
  const yPodiumTop = 0.248;
  const podRing = rectRing(u0, v0, u1, v1);
  emitLoft(f, s, rectRing(u0 - 0.004, v0 - 0.004, u1 + 0.004, v1 + 0.004), rectRing(u0 - 0.004, v0 - 0.004, u1 + 0.004, v1 + 0.004), y0, yPlinth, shade(metal, 0.94), trim, 0, false);
  emitMixedGlazedRingStack(f, podRing, yPlinth, yPodiumTop - yPlinth - 0.018, 2, metal, retailGlass, on, seed + 5, true, false, shade(trim, 0.94), {
    bayW: 0.145,
    mullFrac: 0.12,
    spFrac: 0.2,
    cap: false,
  });
  emitLoft(f, s, rectRing(u0 - 0.008, v0 - 0.008, u1 + 0.008, v1 + 0.008), rectRing(u0 - 0.008, v0 - 0.008, u1 + 0.008, v1 + 0.008), yPodiumTop - 0.018, yPodiumTop, trim, shade(trim, 1.02), 0, true);
  // Bright perimeter parapet framing the podium sky-terrace
  parapet(f, u0, v0, u1, v1, yPodiumTop + 0.001, 0.016, 0.022, MIXED_PARAPET);

  // Double-height retail canopy awning & sidewalk life
  if (!boarded) {
    const canopyY = y0 + 0.122;
    const fMax = Math.min(0.042, hv - v1 - 0.006);
    if (fMax > 0.014) {
      f.rbox(f.b.m, u0 + 0.018, v1 + 0.002, u1 - 0.018, v1 + fMax, canopyY, 0.012, metal, { top: shade(metal, 1.1) });
      f.rbox(f.b.g, u0 + 0.026, v1 + 0.006, u1 - 0.026, v1 + fMax - 0.004, canopyY + 0.015, 0.004, dayGlassTint(retailGlass, COOL_LIT, on, 0.12));
    }
    if (corner >= 0) {
      const sMax = Math.min(0.036, hu - Math.abs(corner === 1 ? u1 : u0) - 0.006);
      if (sMax > 0.014) {
        const ax0 = corner === 1 ? u1 + 0.002 : u0 - sMax;
        const ax1 = corner === 1 ? u1 + sMax : u0 - 0.002;
        f.rbox(f.b.m, ax0, v0 + 0.022, ax1, v1 - 0.022, canopyY, 0.012, metal, { top: shade(metal, 1.1) });
      }
    }
    detail(f, () => {
      emitFrontageProp(f, -hu + 0.17, hv - 0.048, y0, 'cafe', wc(P.wood));
      emitFrontageProp(f, hu - 0.17, hv - 0.048, y0, 'planter', trim);
    });
  }

  // 2. Stepped residential apartment tower (`targetTop` in `1.20..1.81`, total incl. penthouse `<= 1.94`)
  const targetTop = Math.min(1.81, Math.max(1.2, 1.24 + Math.min(2, Math.max(0, lot.level - 1)) * 0.14 + Math.min(0.18, (lot.w * lot.h - 1) * 0.045) + r(1946) * 0.18));
  const totalShaft = targetTop - yPodiumTop;
  const lowerH = totalShaft * (0.54 + r(1947) * 0.1);
  const upperH = totalShaft - lowerH;

  const insX = Math.max(0.048, w * 0.11);
  const insZ = Math.max(0.048, d * 0.11);
  const pu0 = u0 + insX;
  const pu1 = u1 - insX;
  const pv0 = v0 + insZ;
  const pv1 = v1 - insZ;
  const lowRing = rectRing(pu0, pv0, pu1, pv1);

  // Podium green turf sky-terrace strips strictly outside the lower shaft footprint (inset cleanly inside parapet)
  f.flat(s, u0 + 0.023, pv1 + 0.004, u1 - 0.023, v1 - 0.023, yPodiumTop + 0.0025, wc(MIXED_TURF));
  f.flat(s, u0 + 0.023, v0 + 0.023, u1 - 0.023, pv0 - 0.004, yPodiumTop + 0.0025, wc(MIXED_TURF));
  if (pu0 - (u0 + 0.023) > 0.016) f.flat(s, u0 + 0.023, pv0, pu0 - 0.004, pv1, yPodiumTop + 0.0025, wc(MIXED_TURF));
  if (u1 - 0.023 - pu1 > 0.016) f.flat(s, pu1 + 0.004, pv0, u1 - 0.023, pv1, yPodiumTop + 0.0025, wc(MIXED_TURF));
  detail(f, () => {
    const tu = (pu0 + pu1) * 0.5;
    const tv = (pv1 + v1 - 0.02) * 0.5;
    if (v1 - pv1 > 0.05) {
      for (const du of [-0.14, 0.14]) {
        if (Math.abs(du) < (pu1 - pu0) * 0.45) f.dome(s, tu + du, yPodiumTop + 0.003, tv, 0.024, rgb('#3f7c3b'), 6, 2, 0.9);
      }
    }
  });

  const lowerFloors = Math.max(5, Math.round(lowerH / 0.108));
  const masonry = r(1948) < 0.55;
  const yMid = emitMixedGlazedRingStack(f, lowRing, yPodiumTop + 0.002, lowerH, lowerFloors, spandrel, aptGlass, on, seed + 29, false, masonry, trim, {
    bayW: 0.125,
    spFrac: masonry ? 0.38 : 0.28,
    cap: true,
  });

  // Upper setback shaft with crisp white-rimmed green sky-terrace ledge
  const stepX = Math.max(0.036, (pu1 - pu0) * 0.13);
  const stepZ = Math.max(0.036, (pv1 - pv0) * 0.13);
  const bias = r(1949) < 0.5 ? 1 : -1;
  const su0 = pu0 + (bias > 0 ? stepX * 1.25 : stepX * 0.65);
  const su1 = pu1 - (bias > 0 ? stepX * 0.65 : stepX * 1.25);
  const sv0 = pv0 + stepZ * 0.7;
  const sv1 = pv1 - stepZ * 1.2;
  const upRing = rectRing(su0, sv0, su1, sv1);

  parapet(f, pu0, pv0, pu1, pv1, yMid + 0.001, 0.014, 0.022, MIXED_PARAPET);
  if (pv1 - sv1 > 0.036) {
    f.flat(s, pu0 + 0.023, sv1 + 0.004, pu1 - 0.023, pv1 - 0.023, yMid + 0.0025, wc(MIXED_TURF));
  }
  detail(f, () => {
    if (pv1 - sv1 > 0.05) {
      f.dome(s, (su0 + su1) * 0.5, yMid + 0.003, (sv1 + pv1 - 0.018) * 0.5, 0.022, rgb('#48873f'), 6, 2, 0.85);
    }
    // Crisp projecting residential balcony ribbons along lower shaft street front
    const nBal = Math.min(3, Math.max(1, Math.floor(lowerFloors / 2)));
    for (let i = 0; i < nBal; i++) {
      const by = yPodiumTop + ((i + 1) / (nBal + 1)) * lowerH;
      f.rbox(s, pu0 + 0.026, pv1 + 0.002, pu1 - 0.026, pv1 + 0.024, by, 0.012, trim, { top: shade(trim, 1.04) });
      f.rbox(f.b.m, pu0 + 0.028, pv1 + 0.019, pu1 - 0.028, pv1 + 0.0225, by + 0.012, 0.012, metal);
    }
  });

  const upperFloors = Math.max(4, Math.round(upperH / 0.106));
  const yRoof = emitMixedGlazedRingStack(f, upRing, yMid + 0.002, upperH, upperFloors, shade(spandrel, 1.02), aptGlass, on, seed + 47, false, masonry, trim, {
    bayW: 0.12,
    spFrac: masonry ? 0.36 : 0.26,
    cap: true,
  });

  // 3. 5th-facade rooftop: recessed membrane, bright perimeter parapet & stepped mechanical penthouse
  f.flat(s, su0 + 0.025, sv0 + 0.025, su1 - 0.025, sv1 - 0.025, yRoof + 0.0025, wc(MIXED_MEMBRANE));
  parapet(f, su0, sv0, su1, sv1, yRoof + 0.001, 0.016, 0.024, MIXED_PARAPET);
  const mw = Math.max(0.09, (su1 - su0) * 0.44);
  const md = Math.max(0.09, (sv1 - sv0) * 0.42);
  const mu = (su0 + su1) * 0.5 - (bias > 0 ? 0.02 : -0.02);
  const mv = (sv0 + sv1) * 0.5 - 0.018;
  const mh = Math.min(0.056, Math.max(0.036, 1.92 - yRoof));
  f.rbox(s, mu - mw * 0.5, mv - md * 0.5, mu + mw * 0.5, mv + md * 0.5, yRoof + 0.003, mh, shade(spandrel, 0.96), { top: MIXED_MEMBRANE });
  f.rbox(f.b.m, mu - mw * 0.36, mv - md * 0.34, mu + mw * 0.36, mv + md * 0.34, yRoof + 0.003 + mh, 0.012, metal);
  detail(f, () => {
    f.cyl(f.b.m, mu + mw * 0.28, yRoof + 0.003 + mh + 0.012, mv, 0.006, Math.min(0.036, Math.max(0.01, 1.945 - (yRoof + 0.003 + mh + 0.012))), MIXED_STEEL, 6);
  });
}

/* ------------------------------------------------------------------------------------------ */
/* AD5: mid-rise ribbon-window office (outside the financial core)                             */
/* ------------------------------------------------------------------------------------------ */
const SPANDRELS: RGB[] = [rgb('#e6ddca'), rgb('#b7653f'), rgb('#a59a8a'), rgb('#ece8df'), rgb('#c9a27a')];
const RIBBON_GLASS = rgb('#55788c');

/**
 * 5–9 storey office: pilotis ground floor with a recessed glazed lobby, horizontal ribbon windows between
 * concrete / terracotta spandrel bands with brise-soleil fins, a set-back plant room and a part green roof.
 */
export function buildMidRiseOffice(lot: Lot): void {
  const { f, hu, hv, r, abandoned, damaged } = lot;
  const s = f.b.s;
  const boarded = abandoned || damaged || lot.scorched;
  const lit = boarded ? 0 : lot.lit;
  const wc = (c: RGB): RGB => weatherCol(lot, c);
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(P.limestone[2]));
  const area = lot.w * lot.h;
  const floors = Math.max(5, Math.min(9, 3 + lot.level + lot.density + (area >= 2 ? 1 : 0)));
  const spand = wc(tintCol(lot, pick(SPANDRELS, r(1921)), 1922, 0.8));
  const glass = boarded ? rgb('#232a33') : tintCol(lot, RIBBON_GLASS, 1923, 0.8);
  const u0 = -hu + MARGIN, u1 = hu - MARGIN, v0 = -hv + MARGIN, v1 = hv - MARGIN - 0.03;
  const seed = lot.tx * 131 + lot.ty * 7;
  // ground: recessed glazed lobby under the oversailing block, carried on pilotis
  const gH = FLOOR_H * 1.35;
  const ins = 0.04;
  f.rbox(s, u0 + ins, v0 + ins, u1 - ins, v1 - ins, 0.008, gH, wc(P.steelDark));
  for (const d of [0, 1, 2, 3]) {
    const width = d === 0 || d === 2 ? u1 - u0 - 2 * ins : v1 - v0 - 2 * ins;
    windowRows(f, u0 + ins, v0 + ins, u1 - ins, v1 - ins, d, [0.02], seed + d, { bays: Math.max(2, Math.round(width / 0.1)), wFrac: 0.9, winH: gH - 0.03, lit, warm: true, noFloors: true, col: glass });
  }
  const nP = Math.max(2, Math.round((u1 - u0) / 0.2));
  for (let i = 0; i <= nP; i++) {
    const pu = u0 + 0.012 + (i / nP) * (u1 - u0 - 0.024);
    f.box(s, pu, 0.008, v1 - 0.012, 0.022, gH, 0.022, spand);
  }
  if (!boarded) {
    detail(f, () => {
      const cw = Math.min(0.09, (u1 - u0) * 0.28);
      f.rbox(f.b.m, -cw, v1 - ins, cw, v1 + 0.034, 0.008 + gH * 0.72, 0.008, P.steel);
      f.box(f.b.g, 0, 0.008, v1 - ins + 0.01, cw * 0.55, gH * 0.65, 0.018, glass);
    });
  }
  loadingBay(lot, wallOf(u0 + ins, v0 + ins, u1 - ins, v1 - ins, 2), 0.008, { coolers: true, pipeTop: 0.008 + gH - 0.004 });
  detail(f, () => {
    // the pilotis carry on round the back
    for (let i = 0; i <= nP; i++) f.box(s, u0 + 0.012 + (i / nP) * (u1 - u0 - 0.024), 0.008, v0 + 0.012, 0.022, gH, 0.022, spand);
  });
  // upper block: spandrel body + ribbon windows per floor
  const y1 = 0.008 + gH;
  const H = (floors - 1) * FLOOR_H + 0.02;
  f.rbox(s, u0, v0, u1, v1, y1, H, spand, { top: shade(P.flatRoof[0], 0.95) });
  const ys = rowYs(y1, floors - 1, FLOOR_H, 0.03);
  for (const d of [0, 1, 2, 3]) {
    const width = d === 0 || d === 2 ? u1 - u0 : v1 - v0;
    windowRows(f, u0, v0, u1, v1, d, ys, seed + 11 + d, { bays: Math.max(3, Math.round(width / 0.055)), wFrac: 0.95, winH: FLOOR_H * 0.5, lit, office: true, col: glass });
  }
  // brise-soleil fins above each ribbon on the street faces (near-only)
  if (!boarded) {
    detail(f, () => {
      for (const y of ys) {
        const fy = y + FLOOR_H * 0.5 + 0.006;
        f.rbox(s, u0 - 0.002, v1, u1 + 0.002, v1 + 0.016, fy, 0.005, shade(spand, 1.06));
        f.rbox(s, u1, v0 + 0.002, u1 + 0.016, v1 - 0.002, fy, 0.005, shade(spand, 1.06));
      }
    });
  }
  const topY = y1 + H;
  parapet(f, u0, v0, u1, v1, topY, 0.018, 0.012, shade(spand, 1.04));
  // set-back plant room with louvres + green roof on the rest
  const pu0 = u0 + (u1 - u0) * 0.3, pu1 = u1 - 0.06, pv0 = v0 + 0.06, pv1 = v0 + (v1 - v0) * 0.55;
  f.rbox(s, pu0, pv0, pu1, pv1, topY, 0.065, wc(P.concrete[1]), { top: P.flatRoof[2] });
  detail(f, () => {
    f.face(f.b.m, (pu0 + pu1) / 2, pv1, 0, 1, -(pu1 - pu0) / 2 + 0.01, (pu1 - pu0) / 2 - 0.01, topY + 0.012, topY + 0.05, P.steelDark, 0, 0.002);
    // framed skylight on plant-room roof
    if (pu1 - pu0 > 0.12 && pv1 - pv0 > 0.1) {
      f.rbox(f.b.m, pu0 + 0.024, pv0 + 0.024, pu1 - 0.024, pv1 - 0.024, topY + 0.065, 0.012, P.steelDark);
      f.rbox(f.b.g, pu0 + 0.03, pv0 + 0.03, pu1 - 0.03, pv1 - 0.03, topY + 0.075, 0.008, glass, lit > 0 ? { e: 2.48 } : {});
    }
  });
  if (!boarded) {
    if (r(1924) < 0.6) roofGarden(f, u0 + 0.03, pv1 + 0.02, u1 - 0.03, v1 - 0.03, topY, seed, { lit, boarded });
    else roofClutter(f, u0 + 0.03, pv1 + 0.02, u1 - 0.03, v1 - 0.03, topY, seed + 7, { wall: spand, lit, boarded, era: lot.era, style: lot.style, use: 'office', floors });
    lampPost(f, hu - 0.08, hv - 0.03, 0.008, 0.085, lit > 0);
    emitFrontageProp(f, -hu + 0.16, hv - 0.036, 0.008, r(1925) < 0.55 ? 'planter' : 'rack', wc(P.limestone[1]));
  }
  if (!boarded) {
    const front = wallOf(u0, v0, u1, v1);
    shopSign(lot, front, 0, y1 + 0.004, 0.08, wc(P.steelDark));
    if (lot.level >= 2) {
      bollards(f, u0 + 0.05, u1 - 0.05, v1 + 0.046);
      satDish(lot, pu0 + 0.05, topY + 0.065, pv0 + 0.045);
    }
    if (lot.level >= 3) mast(f, pu1 - 0.05, topY + 0.065, pv0 + 0.045);
  }
}

/* ------------------------------------------------------------------------------------------ */
/* AD5: glass podium + stepped tower (financial core)                                          */
/* ------------------------------------------------------------------------------------------ */
/**
 * Limestone 3-storey podium with an arcade, then a curtain-wall tower in up to three stepped setbacks
 * (wedding-cake) with planted terraces on each step. Used as a 4th financial-core glass office massing.
 */
export function buildPodiumTower(lot: Lot): void {
  const { f, hu, hv, r, abandoned, damaged, level, density } = lot;
  const boarded = abandoned || damaged || lot.scorched;
  const lit = boarded ? 0 : lot.lit;
  const wc = (c: RGB): RGB => weatherCol(lot, c);
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(P.limestone[2]));
  const area = lot.w * lot.h;
  const core = jitteredCore(lot, 412);
  const floors = Math.max(9, Math.min(22, Math.round(8 + 12 * core), 7 + level * 3 + density * 2 + (area >= 4 ? 4 : 0)));
  const u0 = -hu + MARGIN + 0.02, u1 = hu - MARGIN - 0.02, v0 = -hv + MARGIN + 0.02, v1 = hv - MARGIN - 0.05;
  const seed = lot.tx * 61 + lot.ty * 13;
  const stone = wc(tintCol(lot, pick(P.limestone, r(1931)), 1932, 0.6));
  const pTop = windowedBlock(f, u0, v0, u1, v1, 0.008, 3, {
    wall: stone, trim: shade(stone, 1.05), roof: wc(P.flatRoof[1]), bayW: 0.12, lit, boarded, piers: true, office: true,
    shop: true, awning: null, cornice: true, parapet: true, clutter: false,
  }, seed);
  arcadeFront(f, u0, u1, v1, 0.008, FLOOR_H * 1.5 - 0.03, 0.05, Math.max(3, Math.round((u1 - u0) / 0.16)), shade(stone, 1.02), wc(P.limestone[1]));
  loadingBay(lot, wallOf(u0, v0, u1, v1, 2), 0.008, { goods: true, canopy: shade(stone, 0.8), pipeTop: pTop - 0.012 });
  const tint = tintCol(lot, glassTint(f.cx, f.cz), 1934, 0.95);
  const tFl = floors - 3;
  const tiers = tFl >= 12 ? [0.55, 0.28, 0.17] : [0.65, 0.35];
  const insets = [0.08, 0.15, 0.21];
  let y = pTop;
  let prev: [number, number, number, number] = [u0, v0, u1, v1];
  let rem = tFl;
  for (let t = 0; t < tiers.length; t++) {
    const last = t === tiers.length - 1;
    const fl = last ? Math.max(2, rem) : Math.max(2, Math.round(tFl * tiers[t]));
    rem -= fl;
    const k = Math.min(insets[t], (u1 - u0) * 0.3, (v1 - v0) * 0.3);
    const a0 = u0 + k, a1 = u1 - k, b0 = v0 + k * 0.8, b1 = v1 - k * 1.2;
    if (a1 - a0 < 0.12 || b1 - b0 < 0.12) break;
    // planted setback terrace on the step below (edge strip between previous and this tier)
    if (t > 0 && !boarded) roofGarden(f, prev[0] + 0.02, b1 + 0.01, prev[2] - 0.02, prev[3] - 0.02, y, seed + t);
    const top = curtainVolume(lot, a0, b0, a1, b1, y, fl, t === 0 ? tint : mix(tint, CW_TOP, 0.12 * t), seed + t * 17, [0, 1, 2, 3], boarded, t === 0);
    parapet(f, a0, b0, a1, b1, top, 0.018, 0.008, CW_FIN);
    prev = [a0, b0, a1, b1];
    y = top;
  }
  if (!boarded) roofClutter(f, prev[0], prev[1], prev[2], prev[3], y, seed + 5, { wall: P.concrete[1], lit, boarded, era: lot.era, style: lot.style, use: 'office', floors });
  if (lit > 0 && floors >= 12) beacon(f, (prev[0] + prev[2]) / 2, (prev[1] + prev[3]) / 2, y, 0.12);
  if (!boarded) {
    const front = wallOf(u0, v0, u1, v1);
    const brand = wc(pick(AWNINGS_X, r(622)));
    bollards(f, u0 + 0.04, u1 - 0.04, v1 + 0.08);
    if (level >= 2) {
      const slab = 0.008 + FLOOR_H * 1.5 - 0.004;
      for (const side of [-1, 1]) {
        banner(lot, front, side * front.w * 0.22, slab + 0.045, slab + 0.15, brand);
        roofPlanter(lot, side * front.w * 0.36, slab, v1 + 0.03);
      }
    }
    if (level >= 3) mast(f, prev[0] + 0.04, y, prev[1] + 0.04);
  }
}

/* ------------------------------------------------------------------------------------------ */
/* AD5 round 2: shop row (high-street parade)                                                  */
/* ------------------------------------------------------------------------------------------ */
const SHOPROW_WALLS: RGB[] = [...P.bricks.slice(0, 4), ...PASTEL_ROW.slice(0, 5), P.stucco[0], P.limestone[0], P.limestone[2]];

/**
 * Row of narrow independent shop buildings on one lot: each unit has its own wall colour, height (2–3
 * floors), shopfront and roof (flat parapet, street gable or mansard), so the parade reads as a real
 * high street. Unit party walls are blind; a corner end unit returns its shopfront round the corner.
 */
export function buildShopRow(lot: Lot): void {
  const { f, hu, hv, abandoned, damaged } = lot;
  const boarded = abandoned || damaged || lot.scorched;
  const lit = boarded ? 0 : lot.lit;
  const wc = (c: RGB): RGB => weatherCol(lot, c);
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(P.paving));
  const u0 = -hu + MARGIN, u1 = hu - MARGIN, v0 = -hv + MARGIN, v1 = hv - MARGIN - 0.03;
  const corner = boarded ? -1 : cornerSide(lot);
  const bays = Math.max(2, Math.round((u1 - u0) / 0.3));
  const bw = (u1 - u0) / bays;
  for (let i = 0; i < bays; i++) {
    const hb = (salt: number): number => hash01(lot.tx * 11 + i, lot.ty * 3, salt);
    const bu0 = u0 + i * bw + (i === 0 ? 0 : 0.006);
    const bu1 = u0 + (i + 1) * bw - (i === bays - 1 ? 0 : 0.006);
    const wall = wc(tintCol(lot, pick(SHOPROW_WALLS, hb(1941)), 1942 + i));
    const trim = wc(hb(1943) < 0.5 ? P.white : pick(P.limestone, hb(1944)));
    const fl = 2 + (hb(1945) < 0.4 ? 1 : 0);
    const rk = hb(1946);
    const roofKind = rk < 0.45 ? 'flat' : rk < 0.72 ? 'gable' : 'mansard';
    const blind: number[] = [];
    if (i > 0) blind.push(3);
    if (i < bays - 1) blind.push(1);
    const sideShop = (corner === 1 && i === bays - 1) || (corner === 3 && i === 0);
    const topY = windowedBlock(f, bu0, v0, bu1, v1, 0.008, fl, {
      wall, trim, roof: wc(pick(P.flatRoof, hb(1947))), bayW: 0.1, lit, boarded, blind,
      shop: true, shopUnits: true, awning: sideShop ? wc(pick(AWNINGS_X, hb(1948))) : null, awningSides: sideShop ? [corner] : [],
      cornice: true, parapet: roofKind !== 'gable', clutter: roofKind === 'flat',
      era: lot.era, style: lot.style, use: 'commercial',
    }, lot.tx * 137 + lot.ty * 5 + i * 7);
    if (!boarded) {
      // each shop has its own yard door and downpipe at the back
      const back = wallOf(bu0, v0, bu1, v1, 2);
      backDoor(lot, back, (hb(651) - 0.5) * Math.max(0, back.w - 0.14), 0.008, wc(P.door), trim);
      drainpipe(lot, back, back.w / 2 - 0.008, 0.008, topY - 0.058);
      if (hb(652) < 0.5) barrelAndCrate(lot, bu0 + 0.045, 0.008, v0 - 0.028);
    }
    if (roofKind === 'gable') {
      pitchedRoof(f, bu0, v0, bu1, v1, topY, 0.1, wc(pick(P.roofTiles, hb(1949))), {
        kind: 'gable', ridgeU: false, overhang: 0.006, gableWall: wall, trim, lit, seed: lot.tx + i,
      });
    } else if (roofKind === 'mansard') {
      mansard(f, bu0 + 0.005, v0 + 0.005, bu1 - 0.005, v1 - 0.005, topY + 0.016, 0.065, wc(P.slate), lit, lot.tx + i);
    }
    if (!boarded && bu1 - bu0 > 0.22) {
      const kinds = ['cafe', 'planter', 'rack', 'kiosk'] as const;
      emitFrontageProp(f, (bu0 + bu1) / 2, hv - 0.036, 0.008, kinds[Math.floor(hb(1950) * 4) % 4], wc(P.wood));
    }
    if (!boarded) {
      // every unit trades its own way: hanging sign, goods on the pavement, flowers over the better shops
      const front = wallOf(bu0, v0, bu1, v1);
      if (lot.level >= 2 || hb(610) < 0.5) hangingSign(lot, front, -front.w / 2 + 0.017, 0.158, wc(pick(AWNINGS_X, hb(611))));
      if (hb(612) < 0.4) barrelAndCrate(lot, bu0 + 0.04, 0.008, v1 + 0.028);
      if (lot.level >= 2) {
        windowTrim(lot, front, { y: upperRow(0.008, true, 0), bays: Math.max(1, Math.round(front.w / 0.1)) }, { boxes: hb(613) < 0.5, key: fl >= 3 ? trim : undefined });
      }
      if (lot.level >= 3) wallLantern(lot, front, front.w / 2 - 0.018, 0.092);
    }
  }
}

/* ------------------------------------------------------------------------------------------ */
/* AD5 round 2: corner cafe / pub                                                              */
/* ------------------------------------------------------------------------------------------ */
const CAFE_TILES: RGB[] = ['#2f5d45', '#7a2a2a', '#273a5c', '#26282b', '#3f6f5a'].map(rgb);

/**
 * Corner cafe / pub: glazed-tile ground floor with a sign band and lit lettering, brick or stucco flats
 * above (hip or flat roof), a striped awning and a pavement terrace with tables, parasols and planters.
 */
export function buildCornerCafe(lot: Lot): void {
  const { f, hu, hv, r, abandoned, damaged } = lot;
  const s = f.b.s;
  const boarded = abandoned || damaged || lot.scorched;
  const lit = boarded ? 0 : lot.lit;
  const wc = (c: RGB): RGB => weatherCol(lot, c);
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(P.limestone[2]));
  const corner = boarded ? -1 : cornerSide(lot);
  const u0 = -hu + MARGIN, u1 = hu - MARGIN, v0 = -hv + MARGIN, v1 = hv - MARGIN - 0.12;
  const seed = lot.tx * 139 + lot.ty * 9;
  const tile = wc(pick(CAFE_TILES, r(1951)));
  const upper = wc(r(1952) < 0.55 ? pick(P.bricks, r(1953)) : pick(P.stucco, r(1953)));
  const trim = wc(P.white);
  const y1 = windowedBlock(f, u0, v0, u1, v1, 0.008, 1, {
    wall: tile, trim: shade(tile, 1.3), roof: wc(P.flatRoof[1]), bayW: 0.12, lit, boarded,
    shop: true, awning: null, cornice: false, parapet: false, clutter: false, entrance: false,
  }, seed);
  // sign band round the ground floor + lit lettering on the street face(s)
  f.rbox(s, u0 - 0.01, v0 - 0.01, u1 + 0.01, v1 + 0.01, y1 - 0.036, 0.026, shade(tile, 0.8), { top: shade(tile, 0.9) });
  if (lit > 0) {
    f.face(f.b.e, 0, v1, 0, 1, -(u1 - u0) * 0.3, (u1 - u0) * 0.3, y1 - 0.029, y1 - 0.017, rgb('#ffe7b0'), 0.95, 0.012);
    if (corner >= 0) {
      const eu = corner === 1 ? u1 : u0;
      f.face(f.b.e, eu, (v0 + v1) / 2, corner === 1 ? 1 : -1, 0, -(v1 - v0) * 0.3, (v1 - v0) * 0.3, y1 - 0.029, y1 - 0.017, rgb('#ffe7b0'), 0.95, 0.012);
    }
  }
  const fl = 1 + (lot.level >= 2 ? 1 : 0);
  const hip = r(1954) < 0.5;
  const top = windowedBlock(f, u0, v0, u1, v1, y1, fl, { wall: upper, trim, roof: wc(P.flatRoof[0]), bayW: 0.13, lit, boarded, entrance: false, cornice: !hip, parapet: !hip, clutter: !hip, era: lot.era, style: lot.style, use: 'commercial' }, seed + 3);
  if (hip) pitchedRoof(f, u0, v0, u1, v1, top, 0.09, wc(pick(P.roofTiles, r(1955))), { kind: 'hip', overhang: 0.02, trim, dormers: 1, lit, seed, chimney: { u: u0 + 0.07, v: v0 + 0.07, col: wc(P.bricks[0]) } });
  if (boarded) return;
  const back = wallOf(u0, v0, u1, v1, 2);
  backDoor(lot, back, rear0(lot, back.w), 0.008, shade(tile, 0.8), trim);
  for (const e of [-1, 1]) drainpipe(lot, back, e * (back.w / 2 - 0.01), 0.008, top - 0.058);
  barrelAndCrate(lot, u0 + 0.06, 0.008, v0 - 0.028);
  const ay = 0.008 + 0.04 + FLOOR_H * 0.75 + 0.012;
  const ac = wc(pick(AWNINGS_X, r(1956)));
  stripedAwning(f, 0, u0 + 0.02, u1 - 0.02, v1, ay, 0.06, ac, rgb('#efe8d8'), 0.022);
  if (corner >= 0) stripedAwning(f, corner, v0 + 0.03, v1 - 0.02, corner === 1 ? u1 : u0, ay, 0.05, ac, rgb('#efe8d8'), 0.022);
  // pavement terrace: planter boxes on the kerb line, tables with parasols (near-only)
  const tv = (v1 + hv - 0.02) / 2 + 0.01;
  f.rbox(s, u0 + 0.01, hv - 0.045, u0 + 0.11, hv - 0.025, 0.008, 0.022, wc(P.wood), { top: P.hedge });
  f.rbox(s, u1 - 0.11, hv - 0.045, u1 - 0.01, hv - 0.025, 0.008, 0.022, wc(P.wood), { top: P.hedge });
  detail(f, () => {
    const n = Math.max(2, Math.round((u1 - u0) / 0.2));
    for (let i = 0; i < n; i++) {
      const tu = u0 + 0.06 + (i / Math.max(1, n - 1)) * (u1 - u0 - 0.12);
      f.box(s, tu, 0.008, tv, 0.03, 0.022, 0.03, rgb('#e8e2d6'));
      f.cyl(f.b.m, tu, 0.03, tv, 0.003, 0.03, P.steelDark, 4);
      f.cyl(s, tu, 0.055, tv, 0.04, 0.016, pick([ac, rgb('#efe8d8')], hash01(seed + i, 1, 1957)), 6, 0.002);
    }
  });
  // menu board, hanging sign and upstairs dressing; lanterns and flowers as the house does well
  const front = wallOf(u0, v0, u1, v1);
  const bays = Math.max(1, Math.round(front.w / 0.13));
  hangingSign(lot, front, front.w / 2 - 0.02, y1 + 0.075, ac);
  detail(f, () => {
    f.box(s, u0 + 0.17, 0.008, v1 + 0.042, 0.032, 0.042, 0.007, rgb('#2c302c'), { top: wc(P.wood) });
  });
  windowTrim(lot, front, { y: y1 + 0.032, bays }, { sill: trim, shutters: lot.level >= 3 ? tile : undefined, boxes: lot.level >= 2 });
  if (lot.level >= 2) {
    wallLantern(lot, front, -front.w / 2 + 0.018, 0.088);
    wallLantern(lot, front, front.w / 2 - 0.018, 0.088);
  }
  if (lot.level >= 3) barrelAndCrate(lot, u1 - 0.075, 0.008, v1 + 0.032);
}

/* ------------------------------------------------------------------------------------------ */
/* AD5 round 2: Streamline Moderne office (rounded corner)                                     */
/* ------------------------------------------------------------------------------------------ */
const MODERNE_WALLS: RGB[] = ['#f1ece0', '#e8e0cf', '#d8e6dc', '#f0dcc8', '#e6e2d8'].map(rgb);
const MODERNE_ACCENTS: RGB[] = ['#2f6f8f', '#b8382f', '#2f5d45', '#c99a2e'].map(rgb);

/**
 * 4–7 storey Streamline Moderne office: a rounded street corner, continuous ribbon windows wrapping it,
 * three "speed stripe" bands under the roof, a vertical name fin with a neon edge (e = 0.95, stays lit)
 * and a set-back plant room.
 */
export function buildStreamlineOffice(lot: Lot): void {
  const { f, hu, hv, r, abandoned, damaged } = lot;
  const s = f.b.s;
  const boarded = abandoned || damaged || lot.scorched;
  const lit = boarded ? 0 : lot.lit;
  const wc = (c: RGB): RGB => weatherCol(lot, c);
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(P.limestone[2]));
  const floors = Math.max(4, Math.min(7, 2 + lot.level + lot.density + (lot.w * lot.h >= 2 ? 1 : 0)));
  const wall = wc(tintCol(lot, pick(MODERNE_WALLS, r(1961)), 1962, 0.6));
  const accent = wc(pick(MODERNE_ACCENTS, r(1963)));
  const glass = boarded ? rgb('#232a33') : rgb('#4f6878');
  const roofCol = wc(P.flatRoof[2]);
  const u0 = -hu + MARGIN, u1 = hu - MARGIN, v0 = -hv + MARGIN, v1 = hv - MARGIN - 0.02;
  const seed = lot.tx * 149 + lot.ty * 3;
  const sg = cornerSide(lot) === 3 ? -1 : 1;
  const R = Math.min(0.15, (u1 - u0) * 0.2, (v1 - v0) * 0.3);
  const y0 = 0.008;
  const gH = FLOOR_H * 1.3;
  const H = gH + (floors - 1) * FLOOR_H + 0.02;
  const uc = sg > 0 ? u1 - R : u0 + R, vc = v1 - R;
  // massing: back slab + front slab short of the corner + quarter-round corner drum (16-sided)
  f.rbox(s, u0, v0, u1, vc, y0, H, wall, { top: roofCol });
  const bu0 = sg > 0 ? u0 : uc, bu1 = sg > 0 ? uc : u1;
  f.rbox(s, bu0, vc, bu1, v1, y0, H, wall, { top: roofCol });
  f.cyl(s, uc, y0, vc, R, H, wall, 16, R, roofCol);
  // ribbon windows on the flat faces (ground floor = warm lobby / shop glazing)
  const ys = rowYs(y0 + gH, floors - 1, FLOOR_H, 0.028);
  const flat: [number, number, number, number, number][] = [
    [bu0, vc, bu1, v1, 0],
    [u0, v0, u1, vc, 2],
    [u0, v0, u1, vc, sg > 0 ? 3 : 1],
    [sg > 0 ? u0 : u1 - 0.001, vc, sg > 0 ? u0 + 0.001 : u1, v1, sg > 0 ? 3 : 1],
    [u0, v0, u1, vc, sg > 0 ? 1 : 3],
  ];
  for (const [a0, b0, a1, b1, d] of flat) {
    const width = d === 0 || d === 2 ? a1 - a0 : b1 - b0;
    if (width < 0.06) continue;
    windowRows(f, a0, b0, a1, b1, d, ys, seed + d, { bays: Math.max(2, Math.round(width / 0.05)), wFrac: 0.95, winH: FLOOR_H * 0.45, lit, office: true, col: glass });
    windowRows(f, a0, b0, a1, b1, d, [y0 + 0.02], seed + 9 + d, { bays: Math.max(1, Math.round(width / 0.1)), wFrac: 0.88, winH: gH - 0.04, lit, warm: true, noFloors: true, col: glass });
  }
  loadingBay(lot, wallOf(u0, v0, u1, vc, 2), y0, { canopy: accent, pipeTop: y0 + H - 0.04 });
  // ribbons wrapping the drum: the four 22.5-degree facets of the street quarter
  const aStart = sg > 0 ? 0 : 4;
  for (let k = 0; k < floors; k++) {
    const ya = k === 0 ? y0 + 0.02 : ys[k - 1], yb = ya + (k === 0 ? gH - 0.04 : FLOOR_H * 0.45);
    for (let i = aStart; i < aStart + 4; i++) {
      const a0 = (i / 16) * Math.PI * 2, a1 = ((i + 1) / 16) * Math.PI * 2, am = (a0 + a1) / 2;
      const o: [number, number] = [Math.cos(am) * 0.003, Math.sin(am) * 0.003];
      const P1: [number, number] = [uc + Math.cos(a1) * R + o[0], vc + Math.sin(a1) * R + o[1]];
      const P0: [number, number] = [uc + Math.cos(a0) * R + o[0], vc + Math.sin(a0) * R + o[1]];
      const isLit = lit > 0 && hash01(seed + k * 5 + i, 7, 1964) < (k === 0 ? 0.9 : lit * 0.7);
      const e = isLit ? (k === 0 ? 2.72 : 0.12 + hash01(seed + k * 7 + i, 11, 1966) * 0.1) : 0;
      f.quad(f.b.g, [P1[0], ya, P1[1]], [P0[0], ya, P0[1]], [P0[0], yb, P0[1]], [P1[0], yb, P1[1]], glass, e);
    }
  }
  // speed stripes under the roof (flat faces + rings round the drum)
  for (let k = 0; k < 3; k++) {
    const sy = y0 + H - 0.05 + k * 0.014;
    f.cyl(s, uc, sy, vc, R + 0.002, 0.005, accent, 16, R + 0.002, accent);
    f.face(s, (bu0 + bu1) / 2, v1, 0, 1, -(bu1 - bu0) / 2, (bu1 - bu0) / 2, sy, sy + 0.005, accent, 0, 0.002);
    f.face(s, sg > 0 ? u1 : u0, (v0 + vc) / 2, sg, 0, sg > 0 ? -(vc - v0) / 2 : -(vc - v0) / 2, (vc - v0) / 2, sy, sy + 0.005, accent, 0, 0.002);
  }
  // parapet coping cap along flat roofline & curved chrome corner entrance canopy
  parapet(f, u0, v0, u1, vc, y0 + H, 0.014, 0.01, shade(wall, 1.06));
  if (!boarded) {
    f.cyl(f.b.m, uc, y0 + gH - 0.014, vc, R + 0.022, 0.01, P.steel, 16, R + 0.022, shade(accent, 1.06));
  }
  // name fin at the far end of the front with a neon edge; set-back plant room
  const fu = sg > 0 ? u0 + 0.07 : u1 - 0.07;
  f.rbox(s, fu - 0.012, v1, fu + 0.012, v1 + 0.035, y0 + gH, H - gH + 0.1, accent, { top: shade(accent, 1.1) });
  if (lit > 0) f.face(f.b.e, fu, v1 + 0.035, 0, 1, -0.004, 0.004, y0 + gH + 0.02, y0 + H + 0.09, rgb('#ffb0a0'), 0.95, 0.002);
  const pu0 = sg > 0 ? u0 + 0.06 : u0 + (u1 - u0) * 0.45, pu1 = sg > 0 ? u0 + (u1 - u0) * 0.55 : u1 - 0.06;
  const pvTop = v0 + 0.06 + (vc - v0) * 0.5;
  f.rbox(s, pu0, v0 + 0.06, pu1, pvTop, y0 + H, 0.06, wall, { top: roofCol });
  detail(f, () => {
    f.rbox(s, pu0 + 0.01, pvTop, pu1 - 0.01, pvTop + 0.005, y0 + H + 0.015, 0.006, accent);
    f.face(f.b.m, (pu0 + pu1) / 2, pvTop, 0, 1, -(pu1 - pu0) * 0.36, (pu1 - pu0) * 0.36, y0 + H + 0.026, y0 + H + 0.052, P.steelDark, 0, 0.002);
    if (!boarded) {
      lampPost(f, sg > 0 ? -hu + 0.06 : hu - 0.06, hv - 0.03, 0.008, 0.085, lit > 0);
      emitFrontageProp(f, sg > 0 ? 0.05 : -0.05, hv - 0.032, 0.008, r(1965) < 0.5 ? 'planter' : 'rack', accent);
    }
  });
  if (!boarded) {
    const front = wallOf(bu0, vc, bu1, v1);
    shopSign(lot, front, 0, y0 + gH - 0.016, 0.07, accent, rgb('#f3efe6'), 0.006);
    if (lot.level >= 2) {
      wallLantern(lot, front, -0.09, y0 + 0.07);
      wallLantern(lot, front, 0.09, y0 + 0.07);
      mast(f, (pu0 + pu1) / 2, y0 + H + 0.06, v0 + 0.1);
    }
    if (lot.level >= 3) for (const du of [-0.14, 0.14]) roofPlanter(lot, (bu0 + bu1) / 2 + du, 0.008, v1 + 0.028);
  }
}

/* ------------------------------------------------------------------------------------------ */
/* AD5 round 2: contemporary terracotta-fin office                                             */
/* ------------------------------------------------------------------------------------------ */
const FIN_COLS: RGB[] = ['#b7653f', '#c47a4f', '#a85a3a', '#d09a6a', '#9aa58f', '#d8d0c0'].map(rgb);

/**
 * 5–9 storey contemporary office: a glass box screened by vertical terracotta (or sage / cream ceramic)
 * fins, a double-height stone lobby, a recessed glass top floor and a planted roof terrace in front of it.
 * Fins are near-only boxes with a cheap far-only front-quad substitute so the striped read survives.
 */
export function buildFinOffice(lot: Lot): void {
  const { f, hu, hv, r, abandoned, damaged } = lot;
  const s = f.b.s;
  const boarded = abandoned || damaged || lot.scorched;
  const lit = boarded ? 0 : lot.lit;
  const wc = (c: RGB): RGB => weatherCol(lot, c);
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(P.limestone[2]));
  const floors = Math.max(5, Math.min(9, 3 + lot.level + lot.density + (lot.w * lot.h >= 2 ? 1 : 0)));
  const fin = wc(tintCol(lot, pick(FIN_COLS, r(1971)), 1972, 0.7));
  const glass = boarded ? rgb('#232a33') : tintCol(lot, rgb('#6f8fa2'), 1973, 0.8);
  const stone = wc(pick(P.limestone, r(1974)));
  const u0 = -hu + MARGIN, u1 = hu - MARGIN, v0 = -hv + MARGIN, v1 = hv - MARGIN - 0.03;
  const seed = lot.tx * 151 + lot.ty * 7;
  const y0 = 0.008;
  const gH = FLOOR_H * 1.6;
  const H = gH + (floors - 2) * FLOOR_H + 0.02;
  // stone lobby band + glass body
  f.rbox(s, u0, v0, u1, v1, y0, gH, stone);
  windowsAround(f, u0, v0, u1, v1, [y0 + 0.016], seed, { bays: 4, wFrac: 0.85, winH: gH - 0.03, lit, warm: true, noFloors: true, col: glass });
  const y1 = y0 + gH;
  f.rbox(s, u0, v0, u1, v1, y1, H - gH, rgb('#2e3a44'), { top: wc(P.flatRoof[1]) });
  const ys = rowYs(y1, floors - 2, FLOOR_H, 0.012);
  for (const d of [0, 1, 2, 3]) {
    const width = d === 0 || d === 2 ? u1 - u0 : v1 - v0;
    windowRows(f, u0, v0, u1, v1, d, ys, seed + 3 + d, { bays: Math.max(3, Math.round(width / 0.06)), wFrac: 0.9, winH: FLOOR_H * 0.8, lit, glass: true, office: true, col: glass });
  }
  loadingBay(lot, wallOf(u0, v0, u1, v1, 2), y0, { goods: true, canopy: rgb('#2f3438'), coolers: false, pipeTop: y1 - 0.004 });
  const top = y0 + H;
  // vertical fins on every face
  if (!boarded) {
    for (const d of [0, 1, 2, 3]) {
      const [nu, nv] = SIDE_N[d];
      const width = d === 0 || d === 2 ? u1 - u0 : v1 - v0;
      const cu = d === 1 ? u1 : d === 3 ? u0 : (u0 + u1) / 2;
      const cv = d === 0 ? v1 : d === 2 ? v0 : (v0 + v1) / 2;
      const n = Math.max(4, Math.round(width / 0.06));
      for (let i = 1; i < n; i++) {
        const c = -width / 2 + (i / n) * width;
        const tu = nv, tv = -nu;
        const pu = cu + nu * 0.0095 + tu * c, pv = cv + nv * 0.0095 + tv * c;
        detail(f, () => f.box(s, pu, y1, pv, nu !== 0 ? 0.018 : 0.008, H - gH - 0.004, nu !== 0 ? 0.008 : 0.018, fin, { top: shade(fin, 1.08) }));
      }
    }
  }
  parapet(f, u0, v0, u1, v1, top, 0.016, 0.01, fin);
  // recessed glass top floor at the back, roof terrace garden in front of it
  const t0 = u0 + 0.06, t1 = u1 - 0.06, s0 = v0 + 0.06, s1 = v1 - Math.max(0.14, (v1 - v0) * 0.3);
  f.rbox(s, t0, s0, t1, s1, top, FLOOR_H, rgb('#2e3a44'), { top: wc(P.flatRoof[2]) });
  windowsAround(f, t0, s0, t1, s1, [top + 0.01], seed + 11, { bays: Math.max(3, Math.round((t1 - t0) / 0.07)), wFrac: 0.92, winH: FLOOR_H * 0.82, lit, glass: true, office: true, col: glass });
  if (!boarded) {
    roofGarden(f, u0 + 0.03, s1 + 0.02, u1 - 0.03, v1 - 0.03, top, seed, { lit, boarded });
    roofClutter(f, t0, s0, t1, s1, top + FLOOR_H, seed + 5, { wall: P.concrete[1], lit, boarded, era: lot.era, style: lot.style, use: 'office', floors });
    emitFrontageProp(f, -hu + 0.16, hv - 0.036, 0.008, r(1975) < 0.5 ? 'planter' : 'bench', stone);
  }
  if (!boarded) {
    const front = wallOf(u0, v0, u1, v1);
    shopSign(lot, front, 0, y1 - 0.019, 0.075, wc(P.steelDark), rgb('#e8c56a'), 0.006);
    if (lot.level >= 2) {
      doorHood(lot, front, 0, 0.1, wc(P.steelDark), 0.04);
      wallLantern(lot, front, -0.08, 0.07);
      wallLantern(lot, front, 0.08, 0.07);
    }
    if (lot.level >= 3) bollards(f, u0 + 0.06, u1 - 0.06, v1 + 0.045);
  }
}

/* ------------------------------------------------------------------------------------------ */
/* AD5 round 4: Prairie-style villa                                                            */
/* ------------------------------------------------------------------------------------------ */
const PRAIRIE_BRICK: RGB[] = ['#b5774a', '#c9a27a', '#a8643f', '#d8b98a', '#9b5a3c'].map(rgb);
const PRAIRIE_ROOF: RGB[] = ['#6a8a5c', '#8c5a44', '#5f7c72', '#b0563c', '#84684a', '#8a7a54'].map(rgb);

/**
 * Prairie School villa: a long, low composition of a two-storey centre and single-storey wings, all
 * under very shallow hipped roofs with deep overhangs, continuous stone sill bands, ribbon casements,
 * one broad central chimney mass, and a raised terrace with planter urns.
 */
export function buildPrairieVilla(lot: Lot): void {
  const { f, hu, hv, r, abandoned, damaged } = lot;
  const s = f.b.s;
  const boarded = abandoned || damaged || lot.scorched;
  const lit = boarded ? 0 : lot.lit;
  const wc = (c: RGB): RGB => weatherCol(lot, c);
  lawn(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(P.lawnDark));
  const brick = wc(tintCol(lot, pick(PRAIRIE_BRICK, r(2001)), 2002, 0.7));
  const stone = wc(pick(P.limestone, r(2003)));
  const roof = wc(pick(PRAIRIE_ROOF, r(2004)));
  const seed = lot.tx * 157 + lot.ty * 11;
  const u0 = -hu + 0.07, u1 = hu - 0.07, v0 = -hv + 0.1, v1 = hv - 0.16;
  const cw = (u1 - u0) * 0.34;
  const cu0 = (u0 + u1) / 2 - cw / 2, cu1 = (u0 + u1) / 2 + cw / 2;
  const wv0 = v0 + 0.06, wv1 = v1 - 0.05;
  const win = { wFrac: 0.86, winH: FLOOR_H * 0.42, lit, cornice: false, parapet: false, entrance: false, clutter: false, boarded };
  // wings first (one storey, blind against the centre), then the two-storey centre
  const wTopL = windowedBlock(f, u0, wv0, cu0 - 0.002, wv1, 0.008, 1, { wall: brick, trim: stone, roof, bayW: 0.07, ...win, blind: [1] }, seed);
  const wTopR = windowedBlock(f, cu1 + 0.002, wv0, u1, wv1, 0.008, 1, { wall: brick, trim: stone, roof, bayW: 0.07, ...win, blind: [3] }, seed + 1);
  const cTop = windowedBlock(f, cu0, v0, cu1, v1, 0.008, 2, { wall: brick, trim: stone, roof, bayW: 0.065, ...win }, seed + 2);
  // continuous stone sill bands (the horizontal read of the style)
  for (const [a0, b0, a1, b1, fl] of [[u0, wv0, cu0 - 0.002, wv1, 1], [cu1 + 0.002, wv0, u1, wv1, 1], [cu0, v0, cu1, v1, 2]] as [number, number, number, number, number][]) {
    for (let k = 0; k < fl; k++) f.rbox(s, a0 - 0.004, b0 - 0.004, a1 + 0.004, b1 + 0.004, 0.008 + k * FLOOR_H + 0.014, 0.007, stone);
  }
  // shallow hips with deep eaves; the centre's eaves oversail the wing roofs
  pitchedRoof(f, u0, wv0, cu0 - 0.002, wv1, wTopL, 0.032, roof, { kind: 'hip', overhang: 0.05, trim: stone });
  pitchedRoof(f, cu1 + 0.002, wv0, u1, wv1, wTopR, 0.032, roof, { kind: 'hip', overhang: 0.05, trim: stone });
  pitchedRoof(f, cu0, v0, cu1, v1, cTop, 0.04, roof, { kind: 'hip', overhang: 0.06, trim: stone, lit, seed });
  // broad low chimney mass through the centre ridge
  f.rbox(s, (cu0 + cu1) / 2 - 0.06, (v0 + v1) / 2 - 0.025, (cu0 + cu1) / 2 + 0.06, (v0 + v1) / 2 + 0.025, cTop, 0.09, brick, { top: stone });
  // raised front terrace with a stone coping wall, planter urns and steps; door in the centre
  const tv1 = Math.min(hv - 0.05, v1 + 0.09);
  f.rbox(s, cu0 - 0.04, v1, cu1 + 0.04, tv1, 0.008, 0.02, stone, { top: shade(stone, 1.04) });
  f.face(s, (cu0 + cu1) / 2, v1, 0, 1, -0.024, 0.024, 0.028, 0.095, wc(pick([P.door, rgb('#5a3a2e'), rgb('#2f5d45')], r(2005))), 0, 0.005);
  if (!boarded) {
    for (const uu of [cu0 - 0.02, cu1 + 0.02]) {
      f.cyl(s, uu, 0.028, tv1 - 0.02, 0.018, 0.024, stone, 6, 0.024);
      f.dome(s, uu, 0.052, tv1 - 0.02, 0.02, P.hedge, 5, 2, 1);
    }
    // low clipped hedge along the street line
    f.rbox(s, -hu + 0.05, hv - 0.06, -0.06, hv - 0.035, 0.008, 0.03, shade(P.hedge, 0.9), { top: P.hedge });
    f.rbox(s, 0.06, hv - 0.06, hu - 0.05, hv - 0.035, 0.008, 0.03, shade(P.hedge, 0.9), { top: P.hedge });
    pad(f, -0.04, tv1, 0.04, hv - 0.035, wc(P.paving), 0.008, 0.004);
    lampPost(f, 0.07, hv - 0.08, 0.008, 0.07, lit > 0);
  }
  // kitchen yard behind the two low wings
  backYard(lot, u0, -hv + 0.035, cu0 - 0.01, wv0 - 0.025, { era: lot.era });
  backYard(lot, cu1 + 0.01, -hv + 0.035, u1, wv0 - 0.025, { era: lot.era, salt: 1 });
  if (!boarded) {
    const front = wallOf(cu0, v0, cu1, v1);
    if (lot.level >= 2) {
      wallLantern(lot, front, -0.044, 0.068);
      wallLantern(lot, front, 0.044, 0.068);
      roofPlanter(lot, cu0 + 0.02, 0.028, v1 + 0.022);
      roofPlanter(lot, cu1 - 0.02, 0.028, v1 + 0.022);
    }
    if (lot.level >= 3) {
      // art-glass clerestory squares over the upper casements and a table on the terrace
      detail(f, () => {
        const n = Math.max(3, Math.round(front.w / 0.065));
        for (let i = 0; i < n; i++) {
          const tc = -front.w / 2 + (i + 0.5) * (front.w / n);
          f.face(s, front.cu, v1, 0, 1, tc - 0.007, tc + 0.007, cTop - 0.026, cTop - 0.012, i % 2 ? rgb('#c9862e') : rgb('#3f7f6a'), 0, 0.0096);
        }
      });
      pavementTable(lot, cu1 - 0.02, 0.028, v1 + 0.058, stone);
    }
  }
}

/* ------------------------------------------------------------------------------------------ */
/* AD5 round 4: Modernist villa (white box on pilotis, pool)                                   */
/* ------------------------------------------------------------------------------------------ */
/**
 * International-style villa: a white upper box with one continuous ribbon window, lifted on slim round
 * pilotis over a recessed dark-glazed ground floor; a curved solarium screen and terrace on the roof;
 * a pool and a gravel forecourt in the garden.
 */
export function buildModernistVilla(lot: Lot): void {
  const { f, hu, hv, r, abandoned, damaged } = lot;
  const s = f.b.s;
  const boarded = abandoned || damaged || lot.scorched;
  const lit = boarded ? 0 : lot.lit;
  const wc = (c: RGB): RGB => weatherCol(lot, c);
  lawn(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(P.lawn));
  const white = wc(pick([P.white, P.modern[0], P.modern[3], rgb('#f3efe6')], r(2011)));
  const ground = wc(pick([rgb('#3f5a4a'), rgb('#3a4048'), rgb('#5a4a3a')], r(2012)));
  const glass = boarded ? rgb('#232a33') : rgb('#4f6878');
  const seed = lot.tx * 163 + lot.ty * 7;
  const flip = r(2013) < 0.5;
  const W = Math.min(0.52, hu * 2 - 0.24), D = Math.min(0.4, hv * 2 - 0.42);
  const uc = flip ? -hu + 0.1 + W / 2 : hu - 0.1 - W / 2;
  const u0 = uc - W / 2, u1 = uc + W / 2, v0 = -hv + 0.1, v1 = v0 + D;
  const y0 = 0.008;
  const gH = FLOOR_H * 1.1, uH = FLOOR_H * 1.05;
  // recessed ground floor (dark, glazed toward the garden)
  const ins = 0.05;
  f.rbox(s, u0 + ins, v0 + ins, u1 - ins, v1 - ins * 0.6, y0, gH, ground, { top: ground });
  windowRows(f, u0 + ins, v0 + ins, u1 - ins, v1 - ins * 0.6, 0, [y0 + 0.012], seed, { bays: 3, wFrac: 0.9, winH: gH - 0.03, lit, warm: true, noFloors: true, col: glass });
  // pilotis on the perimeter of the upper box
  const nP = Math.max(2, Math.round(W / 0.12));
  for (let i = 0; i <= nP; i++) {
    const pu = u0 + 0.012 + (i / nP) * (W - 0.024);
    for (const pv of [v0 + 0.012, v1 - 0.012]) f.cyl(s, pu, y0, pv, 0.007, gH, white, 6);
  }
  // upper white box with a continuous ribbon window, slab soffit underneath
  const y1 = y0 + gH;
  f.quad(s, [u0, y1 - 0.001, v0], [u1, y1 - 0.001, v0], [u1, y1 - 0.001, v1], [u0, y1 - 0.001, v1], shade(white, 0.7));
  f.rbox(s, u0, v0, u1, v1, y1, uH, white, { top: wc(P.flatRoof[3]) });
  const ys = [y1 + uH * 0.34];
  for (const d of [0, 1, 2, 3]) {
    const width = d === 0 || d === 2 ? W : D;
    windowRows(f, u0, v0, u1, v1, d, ys, seed + 3 + d, { bays: Math.max(2, Math.round(width / 0.05)), wFrac: 0.96, winH: uH * 0.32, lit, col: glass });
  }
  const top = y1 + uH;
  parapet(f, u0, v0, u1, v1, top, 0.014, 0.008, white);
  // roof: curved solarium screen (half drum) + timber terrace
  const sr = Math.min(0.09, D * 0.28);
  const su = flip ? u1 - sr - 0.03 : u0 + sr + 0.03;
  f.cyl(s, su, top, v0 + sr + 0.03, sr, 0.07, white, 10, sr, shade(white, 0.92));
  if (!boarded) roofDeck(f, flip ? u0 + 0.03 : su + sr + 0.03, v0 + 0.04, flip ? su - sr - 0.03 : u1 - 0.03, v1 - 0.04, top, seed, { lit, boarded });
  // external ramp / stair to the roof on the side (a slim slab rising along the wall)
  detail(f, () => {
    const ru = flip ? u0 - 0.025 : u1 + 0.025;
    f.quad(s, [ru - 0.018, y0 + 0.01, v1], [ru + 0.018, y0 + 0.01, v1], [ru + 0.018, top, v0 + 0.04], [ru - 0.018, top, v0 + 0.04], shade(white, 0.95));
  });
  // garden: pool on the open side, gravel forecourt in front
  const pu0 = flip ? u1 + 0.07 : -hu + 0.1, pu1 = flip ? hu - 0.1 : u0 - 0.07;
  if (pu1 - pu0 > 0.1) gardenPool(f, pu0, v0 + 0.04, pu1, Math.min(hv - 0.12, v0 + 0.04 + Math.max(0.16, D * 0.8)), lit, seed);
  else if (hv - 0.08 - (v1 + 0.08) > 0.12) gardenPool(f, u0 + 0.04, v1 + 0.08, u1 - 0.04, hv - 0.1, lit, seed);
  if (!boarded) {
    pad(f, uc - 0.05, v1, uc + 0.05, hv - 0.03, wc(P.gravel), 0.008, 0.004);
    if (r(2014) < 0.6) car(f, uc, v1 + 0.08, false, pick(P.cars, r(2015)), 0.012);
  }
  backYard(lot, u0 + 0.02, -hv + 0.03, u1 - 0.02, v0 - 0.015, { kinds: ['planters', 'patio', 'planters', 'bike'] });
  if (!boarded) {
    const front = wallOf(u0 + ins, v0 + ins, u1 - ins, v1 - ins * 0.6);
    if (lot.level >= 2) {
      wallLantern(lot, front, front.w / 2 - 0.012, y0 + 0.07);
      acUnit(lot, wallOf(u0, v0, u1, v1, flip ? 3 : 1), 0.08, y1 + 0.012);
      roofPlanter(lot, uc - 0.1, y0, v1 + 0.03);
    }
    if (lot.level >= 3) {
      satDish(lot, su, top + 0.07, v0 + sr + 0.03);
      pavementTable(lot, uc + 0.12, y0, v1 + 0.04, white);
    }
  }
}

/* ------------------------------------------------------------------------------------------ */
/* AD5 round 4: chrome diner                                                                   */
/* ------------------------------------------------------------------------------------------ */
const DINER_STRIPES: RGB[] = ['#b8382f', '#2f7d7d', '#2a4a8c', '#c99a2e', '#7a2a2a'].map(rgb);

/**
 * Roadside diner: a stainless "railcar" body with rounded ends and a barrel roof, a coloured enamel
 * stripe, wrap-round warm windows, a vestibule, a neon roof edge and a pole sign (both e = 0.95 so
 * they stay lit all night; nothing emissive when the lot is dark) and a small car park.
 */
export function buildDiner(lot: Lot): void {
  const { f, hu, hv, r, abandoned, damaged } = lot;
  const s = f.b.s;
  const boarded = abandoned || damaged || lot.scorched;
  const lit = boarded ? 0 : lot.lit;
  const wc = (c: RGB): RGB => weatherCol(lot, c);
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(P.asphalt));
  const steel = wc(pick([rgb('#c9cfd4'), rgb('#d6d9dc'), rgb('#bfc6cc')], r(2021)));
  const stripe = wc(pick(DINER_STRIPES, r(2022)));
  const glass = boarded ? rgb('#232a33') : rgb('#4f6878');
  const seed = lot.tx * 167 + lot.ty * 3;
  const L = Math.min(0.62, hu * 2 - 0.3), Dd = 0.17;
  const vc = -hv + 0.2 + Dd / 2;
  const R = Dd / 2;
  const a0 = -L / 2 + R, a1 = L / 2 - R;
  const y0 = 0.016, H = FLOOR_H * 1.05;
  // plinth then body: centre box + full round ends (16-gons; no axis-aligned faces, so no coplanar sides)
  f.rbox(s, -L / 2 - 0.01, vc - R - 0.01, L / 2 + 0.01, vc + R + 0.01, 0.008, 0.008, wc(P.concrete[2]));
  const roofTop = shade(steel, 1.06);
  groundRect(f, -L / 2 - 0.07, vc - R - 0.06, L / 2 + 0.07, vc + R + 0.11, wc(rgb('#d9bd92')), 2);
  f.rbox(s, a0, vc - R, a1, vc + R, y0, H, steel, { top: roofTop });
  for (const eu of [a0, a1]) f.cyl(s, eu, y0, vc, R, H, steel, 16, R, roofTop);
  // enamel stripe band under the windows and a thinner one above
  for (const [sy, sh] of [[y0 + 0.012, 0.016], [y0 + H - 0.016, 0.008]]) {
    f.rbox(s, a0 + 0.002, vc - R - 0.002, a1 - 0.002, vc + R + 0.002, sy, sh, stripe);
    for (const eu of [a0, a1]) f.cyl(s, eu, sy, vc, R + 0.002, sh, stripe, 16, R + 0.002);
  }
  // wrap-round windows on the long faces (warm at night)
  for (const d of [0, 2]) windowRows(f, a0, vc - R, a1, vc + R, d, [y0 + 0.032], seed + d, { bays: Math.max(3, Math.round((a1 - a0) / 0.055)), wFrac: 0.82, winH: H * 0.42, lit, warm: true, noFloors: true, col: glass });
  // barrel monitor roof over the centre section
  f.barrelU(s, a0, a1, vc - R * 0.7, vc + R * 0.7, y0 + H, 0.026, shade(steel, 0.95), 8, 0, shade(steel, 0.9));
  // vestibule with a door, in the middle of the front
  const vu = (r(2023) - 0.5) * (a1 - a0) * 0.4;
  f.rbox(s, vu - 0.04, vc + R - 0.004, vu + 0.04, vc + R + 0.045, 0.008, H * 0.8, stripe, { top: steel });
  f.face(s, vu, vc + R + 0.045, 0, 1, -0.02, 0.02, 0.012, 0.075, glass, 0, 0.002);
  if (lit > 0) {
    // neon edge round the roof line (front) + lit roof sign
    f.face(f.b.e, (a0 + a1) / 2, vc + R + 0.004, 0, 1, -(a1 - a0) / 2, (a1 - a0) / 2, y0 + H - 0.004, y0 + H, rgb('#ff7a8a'), 0.95);
  }
  const sy0 = y0 + H + 0.026;
  f.rbox(s, vu - 0.07, vc + R * 0.3, vu + 0.07, vc + R * 0.3 + 0.012, sy0, 0.04, stripe, { top: shade(stripe, 0.9) });
  f.face(lit > 0 ? f.b.e : s, vu, vc + R * 0.3 + 0.012, 0, 1, -0.06, 0.06, sy0 + 0.01, sy0 + 0.03, lit > 0 ? rgb('#ffe7b0') : rgb('#efe8d8'), lit > 0 ? 0.95 : 0, 0.002);
  // pole sign at the kerb
  const pu = hu - 0.09, pv = hv - 0.08;
  f.cyl(f.b.m, pu, 0.008, pv, 0.008, 0.2, P.steelDark, 6);
  f.rbox(s, pu - 0.05, pv - 0.012, pu + 0.05, pv + 0.012, 0.18, 0.06, stripe, { top: shade(stripe, 0.9) });
  for (const nv of [1, -1]) f.face(lit > 0 ? f.b.e : s, pu, pv, 0, nv, -0.042, 0.042, 0.19, 0.23, lit > 0 ? rgb('#fff2d0') : P.white, lit > 0 ? 0.95 : 0, 0.0125);
  if (boarded) return;
  // behind the railcar: bins, crates and the cook's back door
  backYard(lot, -L / 2, -hv + 0.05, L / 2, vc - R - 0.02, { kinds: ['bins', 'barrels', 'butt', 'bins'] });
  backDoor(lot, wallOf(a0, vc - R, a1, vc + R, 2), (a1 - a0) * 0.3, y0, stripe, steel);
  // car park: bay lines + parked cars (near-only lines)
  const cv = (vc + R + hv - 0.02) / 2 + 0.02;
  detail(f, () => {
    for (let i = 0; i < 5; i++) {
      const lu = -hu + 0.08 + i * 0.13;
      if (lu > hu - 0.15) break;
      f.flat(s, lu - 0.003, cv - 0.05, lu + 0.003, cv + 0.05, 0.0105, P.white);
    }
  });
  for (let i = 0; i < 3; i++) if (r(2024 + i) < 0.6) car(f, -hu + 0.145 + i * 0.13, cv, false, pick(P.cars, r(2027 + i)), 0.01);
  // planters by the door, roof vents, then tables on the apron
  if (lot.level >= 2) {
    roofPlanter(lot, vu - 0.09, 0.008, vc + R + 0.03);
    roofPlanter(lot, vu + 0.09, 0.008, vc + R + 0.03);
    detail(f, () => {
      for (const eu of [a0, a1]) f.box(f.b.m, eu, y0 + H, vc, 0.036, 0.02, 0.036, P.steelDark);
    });
  }
  if (lot.level >= 3) for (const tu of [a0 - 0.01, a1 + 0.01]) pavementTable(lot, tu, 0.008, vc + R + 0.07, stripe);
}

/* ------------------------------------------------------------------------------------------ */
/* AD5 round 4: strip mall                                                                     */
/* ------------------------------------------------------------------------------------------ */
/**
 * Suburban strip mall: one storey of independent shop units behind a continuous flat canopy on posts,
 * a raised sign parapet, a car park out front with bay lines, cars, light poles and a pylon sign whose
 * tenant panels stay lit at night (e = 0.95).
 */
/**
 * Local side (0 = the frame front, 1 / 3 = the corner side street) the strip mall's car park faces. The frame front
 * is the side with the most street tiles, which on a 1x1 corner lot is a tie settled toward the camera, so it can be
 * the side street. The car park goes on the longer street run instead (`streetRun`); ties keep the frame front.
 */
export function stripMallFront(lot: Pick<Lot, 'tiles' | 'tx' | 'ty' | 'w' | 'h' | 'f'>): number {
  const c = cornerSide(lot);
  if (c < 0) return 0;
  // local +v is world side rot, local +u is rot + 1, local -u is rot + 3
  const run = (local: number): number => streetRun(lot.tiles, lot.tx, lot.ty, lot.w, lot.h, (lot.f.rot + local) % 4);
  return run(c) > run(0) ? c : 0;
}

export function buildStripMall(lot: Lot): void {
  const side = stripMallFront(lot);
  if (side !== 0) {
    // turn the frame so +v faces the main street (same centre, same batches)
    const f = new Frame(lot.f.b, lot.f.cx, lot.f.cz, lot.f.y0, (lot.f.rot + side) % 4);
    buildStripMallFacing({ ...lot, f, hu: f.odd ? lot.h / 2 : lot.w / 2, hv: f.odd ? lot.w / 2 : lot.h / 2 });
    return;
  }
  buildStripMallFacing(lot);
}

function buildStripMallFacing(lot: Lot): void {
  const { f, hu, hv, r, abandoned, damaged } = lot;
  const s = f.b.s;
  const boarded = abandoned || damaged || lot.scorched;
  const lit = boarded ? 0 : lot.lit;
  const wc = (c: RGB): RGB => weatherCol(lot, c);
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(P.asphalt));
  const wall = wc(tintCol(lot, pick([rgb('#d8c8a8'), rgb('#cbbfa8'), rgb('#e0d2b6'), rgb('#c9b48a'), rgb('#b9a68a')], r(2031)), 2032, 0.6));
  const band = wc(pick(AWNINGS_X, r(2033)));
  const seed = lot.tx * 173 + lot.ty * 5;
  const u0 = -hu + 0.05, u1 = hu - 0.05, v0 = -hv + 0.05, v1 = v0 + Math.min(0.34, hv * 2 * 0.42);
  const topY = windowedBlock(f, u0, v0, u1, v1, 0.008, 1, {
    wall, trim: shade(wall, 1.06), roof: wc(P.flatRoof[2]), bayW: 0.12, lit, boarded,
    shop: true, shopUnits: true, awning: null, cornice: false, parapet: true, clutter: true,
    era: lot.era, style: lot.style, use: 'commercial',
  }, seed);
  const nBack = u1 - u0 >= 0.62 ? 2 : 1;
  for (let i = 0; i < nBack; i++) {
    const a = u0 + (i / nBack) * (u1 - u0), b = u0 + ((i + 1) / nBack) * (u1 - u0);
    loadingBay(lot, wallOf(a, v0, b, v1, 2), 0.008, { goods: i === 0, canopy: band, coolers: i > 0, pipeTop: topY - 0.012 });
  }
  // raised concrete sidewalk apron along the storefront (clear of parking cv0 = v1 + 0.10)
  f.rbox(s, u0 - 0.01, v1 - 0.004, u1 + 0.01, v1 + 0.078, 0.008, 0.006, wc(P.concrete[2])); // starts inside the wall so its back face is not on the shop front plane
  // raised sign parapet (false front) over the canopy, then the canopy slab on posts
  f.rbox(s, u0 + 0.004, v1 - 0.01, u1 - 0.004, v1 + 0.012, topY, 0.03, band, { top: shade(band, 0.9) });
  const cy = 0.008 + FLOOR_H * 1.2;
  f.rbox(s, u0, v1 + 0.004, u1, v1 + 0.07, cy, 0.012, shade(wall, 0.9), { top: wc(P.flatRoof[1]) });
  detail(f, () => {
    const n = Math.max(3, Math.round((u1 - u0) / 0.16));
    for (let i = 0; i <= n; i++) {
      const cu = u0 + 0.008 + (i / n) * (u1 - u0 - 0.016);
      f.box(s, cu, 0.014, v1 + 0.064, 0.009, cy - 0.014, 0.009, P.white);
      // steady under-canopy soffit downlights between columns
      if (lit > 0 && i < n) {
        const lu = u0 + 0.008 + ((i + 0.5) / n) * (u1 - u0 - 0.016);
        f.box(f.b.e, lu, cy - 0.004, v1 + 0.04, 0.016, 0.004, 0.016, rgb('#fff2cc'), { e: 2.82 });
      }
    }
  });
  // pylon sign at the street corner with stacked tenant panels (steady warm backlit lightbox)
  const pu = r(2034) < 0.5 ? -hu + 0.07 : hu - 0.07, pv = hv - 0.07;
  f.rbox(s, pu - 0.014, pv - 0.014, pu + 0.014, pv + 0.014, 0.008, 0.2, band, { top: shade(band, 0.9) });
  for (let k = 0; k < 3; k++) {
    const py = 0.1 + k * 0.034;
    const tc = pick([P.white, rgb('#ffe7b0'), rgb('#f2c14e'), rgb('#cfe7f2')], hash01(seed, k, 2035));
    f.rbox(s, pu - 0.05, pv - 0.01, pu + 0.05, pv + 0.01, py, 0.028, shade(band, 0.8), { top: shade(band, 0.8) });
    for (const nv of [1, -1]) f.face(lit > 0 ? f.b.e : s, pu, pv, 0, nv, -0.044, 0.044, py + 0.004, py + 0.024, lit > 0 ? tc : shade(tc, 0.85), lit > 0 ? 2.88 : 0, 0.0105);
  }
  if (boarded) return;
  // car park: bay lines, wheel stops, cars, light poles
  const cv0 = v1 + 0.1, cv1 = hv - 0.12;
  if (cv1 - cv0 > 0.06) {
    const n = Math.max(3, Math.floor((u1 - u0) / 0.11));
    detail(f, () => {
      for (let i = 0; i <= n; i++) {
        const lu = u0 + 0.02 + (i / n) * (u1 - u0 - 0.04);
        f.flat(s, lu - 0.003, cv0, lu + 0.003, cv0 + 0.1, 0.0105, P.white);
      }
      for (let i = 0; i < n; i++) {
        const wu = u0 + 0.02 + ((i + 0.5) / n) * (u1 - u0 - 0.04);
        f.box(s, wu, 0.008, cv0 + 0.008, 0.052, 0.008, 0.01, wc(P.concrete[1]));
      }
      // curb planters framing the sidewalk ends
      for (const side of [-1, 1]) {
        const qu = side < 0 ? u0 + 0.036 : u1 - 0.036;
        f.box(s, qu, 0.014, v1 + 0.064, 0.038, 0.016, 0.024, wc(P.concrete[1]));
        f.box(s, qu, 0.03, v1 + 0.064, 0.03, 0.012, 0.018, wc(P.hedge));
      }
    });
    for (let i = 0; i < n; i++) {
      if (hash01(seed + i, 3, 2036) < 0.55) car(f, u0 + 0.02 + ((i + 0.5) / n) * (u1 - u0 - 0.04), cv0 + 0.05, false, pick(P.cars, hash01(seed, i, 2037)), 0.01);
    }
  }
  lampPost(f, 0, hv - 0.06, 0.008, 0.11, lit > 0);
  detail(f, () => {
    // trolley corral by the canopy
    f.rbox(f.b.m, u1 - 0.12, v1 + 0.09, u1 - 0.04, v1 + 0.11, 0.008, 0.02, P.steel);
  });
  // a name board for every tenant on the false front, goods and seats under the canopy as trade grows
  const units = Math.max(2, Math.round((u1 - u0) / 0.22));
  const parade = wallOf(u0, v0, u1, v1 + 0.012);
  for (let i = 0; i < units; i++) {
    const tc = -parade.w / 2 + (i + 0.5) * (parade.w / units);
    shopSign(lot, parade, tc, topY + 0.006, 0.058, wc(pick(AWNINGS_X, hash01(seed, i, 623))), P.white, 0.0016);
  }
  if (lot.level >= 2) {
    roofPlanter(lot, u0 + 0.12, 0.008, v1 + 0.035);
    barrelAndCrate(lot, u1 - 0.2, 0.008, v1 + 0.035);
  }
  if (lot.level >= 3) {
    pavementTable(lot, -0.12, 0.008, v1 + 0.04, P.white);
    pavementTable(lot, 0.1, 0.008, v1 + 0.04, P.white);
  }
}

/* ------------------------------------------------------------------------------------------ */
/* AD5 round 4: iron-and-glass market hall                                                     */
/* ------------------------------------------------------------------------------------------ */
/**
 * Victorian covered market: brick side walls with arched windows, a glazed iron barrel vault running
 * back from the street, a brick street gable with a fan (lunette) window, a clock and an arched
 * entrance, plus a few striped stalls spilling onto the forecourt.
 */
export function buildMarketHall(lot: Lot): void {
  const { f, hu, hv, r, abandoned, damaged } = lot;
  const s = f.b.s;
  const boarded = abandoned || damaged || lot.scorched;
  const lit = boarded ? 0 : lot.lit;
  const wc = (c: RGB): RGB => weatherCol(lot, c);
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(P.paving));
  const brick = wc(tintCol(lot, pick([...P.bricks.slice(0, 5), rgb('#c9a27a')], r(2041)), 2042, 0.7));
  const stone = wc(pick(P.limestone, r(2043)));
  const iron = wc(pick([rgb('#2f5d45'), rgb('#273a5c'), rgb('#3a3d42'), rgb('#7a2a2a')], r(2044)));
  const glassCol = boarded ? rgb('#3a434c') : rgb('#9fc0cc');
  const seed = lot.tx * 179 + lot.ty * 13;
  const u0 = -hu + 0.06, u1 = hu - 0.06, v0 = -hv + 0.06, v1 = hv - 0.14;
  const um = (u0 + u1) / 2;
  const R = (u1 - u0) / 2;
  const wallH = FLOOR_H * 1.3;
  const y0 = 0.008;
  // long brick side walls + back wall, windows as tall arched openings (simple rows)
  f.rbox(s, u0, v0, u1, v1, y0, wallH, brick, { top: stone });
  for (const d of [1, 3]) windowRows(f, u0, v0, u1, v1, d, [y0 + 0.03], seed + d, { bays: Math.max(3, Math.round((v1 - v0) / 0.1)), wFrac: 0.5, winH: wallH - 0.05, lit, warm: true, noFloors: true });
  loadingBay(lot, wallOf(u0, v0, u1, v1, 2), y0, { goods: true, canopy: iron, coolers: false, pipeTop: y0 + wallH - 0.016 });
  // stone string course at the springing line
  f.rbox(s, u0 - 0.006, v0 - 0.006, u1 + 0.006, v1 + 0.006, y0 + wallH - 0.012, 0.012, stone);
  const ys = y0 + wallH;
  const rise = Math.min(R * 0.85, 0.24);
  // glazed barrel vault (glass batch) with iron ribs (core every other one, rest near-only)
  f.barrelV(f.b.g, u0 + 0.004, u1 - 0.004, v0, v1 - 0.03, ys, rise, glassCol, 8);
  const ribRise = rise * ((R + 0.002) / (R - 0.004));
  const nRib = Math.max(3, Math.round((v1 - v0) / 0.18));
  for (let i = 0; i <= nRib; i++) {
    const rv = v0 + 0.006 + (i / nRib) * (v1 - 0.03 - v0 - 0.012);
    const rib = (): void => f.barrelV(s, u0 - 0.002, u1 + 0.002, rv - 0.004, rv + 0.004, ys + 0.004, ribRise, iron, 8);
    if (i % 2 === 0) rib();
    else detail(f, rib);
  }
  // ridge lantern (raised glazed clerestory along the crown)
  f.rbox(s, um - 0.03, v0 + 0.04, um + 0.03, v1 - 0.07, ys + rise - 0.006, 0.03, iron, { top: shade(iron, 1.1) });
  const litGlass = boarded ? rgb('#3a434c') : rgb('#4d6472');
  for (const [lu, nu] of [[um + 0.03, 1], [um - 0.03, -1]] as const) {
    f.face(f.b.g, lu, (v0 + 0.04 + v1 - 0.07) / 2, nu, 0, -(v1 - v0 - 0.15) / 2, (v1 - v0 - 0.15) / 2, ys + rise + 0.002, ys + rise + 0.019, lit > 0 ? litGlass : glassCol, lit > 0 ? 2.48 : 0, 0.002);
  }
  // brick street gable + matching rear gable closing the -v end of the barrel vault
  const ev = v1 - 0.03;
  const seg = 12;
  const gR = R + 0.012, gRise = rise + 0.03;
  const pt = (i: number): [number, number] => [um + Math.cos((i / seg) * Math.PI) * gR, ys + Math.sin((i / seg) * Math.PI) * gRise];
  f.rbox(s, u0 - 0.012, ev, u1 + 0.012, v1 + 0.012, y0, wallH, brick, { top: stone });
  f.rbox(s, u0 - 0.012, v0 - 0.012, u1 + 0.012, v0 + 0.012, y0, wallH, brick, { top: stone });
  for (let i = 0; i < seg; i++) {
    const [ua, ya] = pt(i), [ub, yb] = pt(i + 1);
    // front gable (+v)
    f.tri(s, [um, ys, v1 + 0.012], [ua, ya, v1 + 0.012], [ub, yb, v1 + 0.012], brick);
    f.tri(s, [um, ys, ev], [ub, yb, ev], [ua, ya, ev], shade(brick, 0.9));
    // front gable coping on the arch
    f.quad(s, [ua, ya, v1 + 0.016], [ub, yb, v1 + 0.016], [ub, yb + 0.012, v1 + 0.016], [ua, ya + 0.012, v1 + 0.016], stone);
    f.quad(s, [ub, yb + 0.012, ev], [ua, ya + 0.012, ev], [ua, ya + 0.012, v1 + 0.016], [ub, yb + 0.012, v1 + 0.016], shade(stone, 1.05));
    // rear gable (-v) closing the vault end
    f.tri(s, [um, ys, v0 - 0.012], [ub, yb, v0 - 0.012], [ua, ya, v0 - 0.012], brick);
    f.tri(s, [um, ys, v0 + 0.012], [ua, ya, v0 + 0.012], [ub, yb, v0 + 0.012], shade(brick, 0.9));
    f.quad(s, [ub, yb, v0 - 0.016], [ua, ya, v0 - 0.016], [ua, ya + 0.012, v0 - 0.016], [ub, yb + 0.012, v0 - 0.016], stone);
    f.quad(s, [ua, ya + 0.012, v0 + 0.012], [ub, yb + 0.012, v0 + 0.012], [ub, yb + 0.012, v0 - 0.016], [ua, ya + 0.012, v0 - 0.016], shade(stone, 1.05));
  }
  // lunette (fan) windows front & rear: smoked architectural glass by day, steady warm glow (2.68 / 2.55) at night
  const lr = gR * 0.66, lRise = gRise * 0.66;
  const lunLit = lit > 0 && hash01(seed, 2, 2045) < 0.5 + lit * 0.5;
  for (let i = 0; i < seg; i++) {
    const a0 = (i / seg) * Math.PI, a1 = ((i + 1) / seg) * Math.PI;
    f.tri(f.b.g, [um, ys + 0.01, v1 + 0.015], [um + Math.cos(a0) * lr, ys + 0.01 + Math.sin(a0) * lRise, v1 + 0.015], [um + Math.cos(a1) * lr, ys + 0.01 + Math.sin(a1) * lRise, v1 + 0.015], lunLit ? litGlass : glassCol, lunLit ? 2.68 : 0);
    f.tri(f.b.g, [um, ys + 0.01, v0 - 0.015], [um + Math.cos(a1) * lr, ys + 0.01 + Math.sin(a1) * lRise, v0 - 0.015], [um + Math.cos(a0) * lr, ys + 0.01 + Math.sin(a0) * lRise, v0 - 0.015], lunLit ? litGlass : glassCol, lunLit ? 2.55 : 0);
  }
  // rear service arch
  archFace(f, s, um, v0 - 0.012, 0, -1, 0, 0.048, y0 + 0.002, y0 + wallH - 0.036, wc(shade(P.door, 1.1)), 0, 0.004, 6);
  detail(f, () => {
    for (let i = 1; i < 6; i++) {
      const a = (i / 6) * Math.PI;
      f.quad(f.b.m, [um - 0.002, ys + 0.01, v1 + 0.017], [um + 0.002, ys + 0.01, v1 + 0.017], [um + Math.cos(a) * lr + 0.002, ys + 0.01 + Math.sin(a) * lRise, v1 + 0.017], [um + Math.cos(a) * lr - 0.002, ys + 0.01 + Math.sin(a) * lRise, v1 + 0.017], iron);
    }
    // wrought-iron & glass entrance rain canopy over the front arched doors
    f.rbox(f.b.m, um - 0.072, v1 + 0.012, um + 0.072, v1 + 0.052, y0 + wallH - 0.022, 0.007, iron);
    f.flat(f.b.g, um - 0.064, v1 + 0.016, um + 0.064, v1 + 0.048, y0 + wallH - 0.013, glassCol);
    for (const side of [-1, 1]) f.box(f.b.m, um + side * 0.068, y0 + wallH - 0.04, v1 + 0.032, 0.005, 0.022, 0.036, iron);
  });
  steadyClockFace(f, um, v1 + 0.012, 0, 1, ys + lRise + (gRise - lRise) * 0.45 + 0.01, 0.026, lit > 0);
  // arched entrance + two flanking arched windows in the gable base
  archFace(f, s, um, v1 + 0.012, 0, 1, 0, 0.055, y0 + 0.002, y0 + wallH - 0.03, wc(shade(P.door, 1.2)), 0, 0.004, 8);
  for (const t of [-1, 1]) {
    const wu = t * Math.min(R * 0.62, 0.2);
    archFace(f, f.b.g, um, v1 + 0.012, 0, 1, wu, 0.032, y0 + 0.03, y0 + wallH - 0.04, lunLit ? litGlass : glassCol, lunLit ? 2.68 : 0, 0.004, 6);
  }
  if (boarded) return;
  // forecourt stalls with striped awnings and stacked produce crates
  const n = Math.max(2, Math.round((u1 - u0) / 0.3));
  const produceCols = [rgb('#c8503a'), rgb('#e8c23a'), rgb('#6c9a3a'), rgb('#e07a2a')];
  for (let i = 0; i < n; i++) {
    const su = u0 + 0.08 + ((i + 0.5) / n) * (u1 - u0 - 0.16);
    if (Math.abs(su - um) < 0.1) continue;
    const ac = pick(AWNINGS_X, hash01(seed, i, 2046));
    f.box(s, su, 0.008, hv - 0.08, 0.1, 0.03, 0.05, wc(P.woodLight), { top: wc(P.wood) });
    stripedAwning(f, 0, su - 0.06, su + 0.06, hv - 0.1, 0.075, 0.05, ac, rgb('#efe8d8'), 0.018);
    detail(f, () => {
      for (let k = -1; k <= 1; k++) {
        f.box(s, su + k * 0.028, 0.038, hv - 0.08, 0.022, 0.011, 0.028, produceCols[(seed + i + k + 4) % produceCols.length]);
      }
    });
  }
  lampPost(f, u0 + 0.02, hv - 0.04, 0.008, 0.09, lit > 0);
  const gable = wallOf(u0 - 0.012, v0, u1 + 0.012, v1 + 0.012);
  shopSign(lot, gable, 0, y0 + wallH - 0.027, 0.07, iron, rgb('#e8c56a'), 0.0045);
  wallLantern(lot, gable, -0.08, y0 + 0.065);
  wallLantern(lot, gable, 0.08, y0 + 0.065);
  if (lot.level >= 2) {
    barrelAndCrate(lot, u0 + 0.03, y0, v1 + 0.04);
    barrelAndCrate(lot, u1 - 0.07, y0, v1 + 0.04);
  }
  if (lot.level >= 3) {
    for (const side of [-1, 1]) banner(lot, gable, side * (gable.w / 2 - 0.035), y0 + 0.05, y0 + 0.12, iron);
  }
}

/* ------------------------------------------------------------------------------------------ */
/* AD5 round 4: Art Deco setback office                                                        */
/* ------------------------------------------------------------------------------------------ */
const DECO_STONE: RGB[] = ['#e6d3a8', '#d9c3a0', '#efe0c0', '#d8cbb0', '#e2c9a6'].map(rgb);
const DECO_SPANDREL: RGB[] = ['#2f5d45', '#5a4a3a', '#273a5c', '#3a3d42'].map(rgb);

/**
 * Art Deco office (6–10 storeys): cream terracotta with continuous vertical piers, dark metal spandrels,
 * two wedding-cake setbacks, a stepped crown with a gold finial, floodlit crown corners (e = 0.95, stays
 * lit) and a bronze entrance canopy over a tall lobby.
 */
export function buildArtDecoOffice(lot: Lot): void {
  const { f, hu, hv, r, abandoned, damaged } = lot;
  const s = f.b.s;
  const boarded = abandoned || damaged || lot.scorched;
  const lit = boarded ? 0 : lot.lit;
  const wc = (c: RGB): RGB => weatherCol(lot, c);
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(P.limestone[2]));
  const floors = Math.max(6, Math.min(10, 3 + lot.level + lot.density * 2 + (lot.w * lot.h >= 2 ? 1 : 0)));
  const stone = wc(tintCol(lot, pick(DECO_STONE, r(2051)), 2052, 0.6));
  const trim = wc(shade(stone, 1.06));
  const span = wc(pick(DECO_SPANDREL, r(2053)));
  const u0 = -hu + MARGIN, u1 = hu - MARGIN, v0 = -hv + MARGIN, v1 = hv - MARGIN - 0.03;
  const seed = lot.tx * 181 + lot.ty * 7;
  const f0 = floors - 3;
  const st = { wall: stone, trim, roof: wc(P.flatRoof[0]), win: span, bayW: 0.08, wFrac: 0.55, lit, boarded, piers: true, office: true, cornice: false, parapet: true, clutter: false, entrance: false };
  let top = windowedBlock(f, u0, v0, u1, v1, 0.008, f0, { ...st, shop: true, awning: null }, seed);
  loadingBay(lot, wallOf(u0, v0, u1, v1, 2), 0.008, { goods: true, canopy: BRONZE_DECO, pipeTop: top - 0.02 });
  // two setbacks
  const k1 = Math.min(0.06, (u1 - u0) * 0.12), k2 = Math.min(0.12, (u1 - u0) * 0.24);
  const a = [u0 + k1, v0 + k1, u1 - k1, v1 - k1], b = [u0 + k2, v0 + k2, u1 - k2, v1 - k2];
  top = windowedBlock(f, a[0], a[1], a[2], a[3], top, 2, { ...st }, seed + 3);
  const bTop = windowedBlock(f, b[0], b[1], b[2], b[3], top, 1, { ...st, parapet: false }, seed + 5);
  const crownTop = decoCrown(f, b[0], b[1], b[2], b[3], bTop, stone, trim, lit, seed, true);
  // floodlit crown: steady architectural uplight washing up the corners of the top tier (e = 2.85)
  if (lit > 0) {
    for (const [cu, cv, nu, nv] of [[b[0], b[3], 0, 1], [b[2], b[3], 0, 1], [b[2], b[3], 1, 0], [b[2], b[1], 1, 0]] as [number, number, number, number][]) {
      f.face(f.b.e, cu, cv, nu, nv, -0.008, 0.008, bTop - FLOOR_H + 0.004, bTop - 0.004, rgb('#ffe2a8'), 2.85, 0.003);
    }
  }
  void crownTop;
  // tall lobby: bronze-framed entrance with stepped canopy, smoked lobby glass (2.75), chevron frieze
  const um = (u0 + u1) / 2 + (cornerSide(lot) === 1 ? -0.05 : cornerSide(lot) === 3 ? 0.05 : 0);
  f.rbox(s, um - 0.06, v1 - 0.004, um + 0.06, v1 + 0.014, 0.008, FLOOR_H * 1.45, BRONZE_DECO, { top: BRONZE_DECO });
  f.face(f.b.g, um, v1 + 0.014, 0, 1, -0.045, 0.045, 0.016, 0.008 + FLOOR_H * 1.2, rgb('#4a5c68'), lit > 0 ? 2.75 : 0, 0.002);
  f.rbox(s, um - 0.08, v1, um + 0.08, v1 + 0.05, 0.008 + FLOOR_H * 1.25, 0.012, BRONZE_DECO, { top: shade(BRONZE_DECO, 1.1) });
  f.rbox(s, um - 0.06, v1, um + 0.06, v1 + 0.04, 0.008 + FLOOR_H * 1.25 + 0.012, 0.01, BRONZE_DECO, { top: shade(BRONZE_DECO, 1.1) });
  detail(f, () => {
    // bronze revolving-door mullions & flanking brass entrance bollards
    for (const du of [-0.016, 0.016]) f.box(f.b.m, um + du, 0.014, v1 + 0.018, 0.005, FLOOR_H * 1.16, 0.006, BRONZE_DECO);
    if (!boarded) {
      for (const du of [-0.068, 0.068]) f.cyl(f.b.m, um + du, 0.008, v1 + 0.048, 0.006, 0.032, BRONZE_DECO, 6);
    }
    // chevron frieze wrapped across front (+v) and street flanks (+u / -u)
    const n = Math.max(6, Math.round((u1 - u0) / 0.04));
    for (let i = 0; i < n; i++) {
      if (i % 2) continue;
      const t = -(u1 - u0) / 2 + ((i + 0.5) / n) * (u1 - u0);
      f.face(s, (u0 + u1) / 2, v1, 0, 1, t - 0.008, t + 0.008, 0.008 + FLOOR_H * 1.5 + 0.004, 0.008 + FLOOR_H * 1.5 + 0.014, span, 0, 0.004);
    }
    const ns = Math.max(4, Math.round((v1 - v0) / 0.045));
    for (const [su, nu] of [[u1, 1], [u0, -1]] as const) {
      for (let i = 0; i < ns; i++) {
        if (i % 2) continue;
        const t = -(v1 - v0) / 2 + ((i + 0.5) / ns) * (v1 - v0);
        f.face(s, su, (v0 + v1) / 2, nu, 0, t - 0.008, t + 0.008, 0.008 + FLOOR_H * 1.5 + 0.004, 0.008 + FLOOR_H * 1.5 + 0.014, span, 0, 0.004);
      }
    }
  });
  if (!boarded) {
    lampPost(f, hu - 0.08, hv - 0.03, 0.008, 0.085, lit > 0);
    const pu = um > 0 ? -hu + 0.14 : hu - 0.20;
    emitFrontageProp(f, pu, hv - 0.036, 0.008, r(2054) < 0.5 ? 'planter' : 'kiosk', stone);
  }
  if (!boarded) {
    const front = wallOf(u0, v0, u1, v1);
    // gilt sunburst over the entrance; bronze lanterns, then planted setbacks
    detail(f, () => {
      for (let i = -2; i <= 2; i++) {
        const h = 0.036 - Math.abs(i) * 0.008;
        f.face(s, um, v1, 0, 1, i * 0.018 - 0.0055, i * 0.018 + 0.0055, 0.008 + FLOOR_H * 1.5 + 0.018, 0.008 + FLOOR_H * 1.5 + 0.018 + h, P.gold, 0, 0.0137);
      }
    });
    if (lot.level >= 2) {
      wallLantern(lot, front, um - front.cu - 0.075, 0.09);
      wallLantern(lot, front, um - front.cu + 0.075, 0.09);
    }
    if (lot.level >= 3) for (const cu of [u0 + 0.04, u1 - 0.04]) roofPlanter(lot, cu, 0.008 + FLOOR_H * 1.5 + (f0 - 1) * FLOOR_H + 0.025, v1 - 0.032);
  }
}
const BRONZE_DECO = rgb('#8a6a3a');

/* ------------------------------------------------------------------------------------------ */
/* AD5 round 4: Brutalist office                                                               */
/* ------------------------------------------------------------------------------------------ */
const RAW_CONCRETE: RGB[] = ['#b4ac9c', '#c0b6a2', '#aaa08e', '#b8ac98'].map(rgb);

/**
 * Brutalist office (5–9 storeys): board-marked concrete in three bands that each cantilever further
 * out (an inverted ziggurat), deep-set windows with a projecting floor ledge per storey, a dark recessed
 * lobby behind massive piers, and two windowless stair cores rising past the roof.
 */
export function buildBrutalistOffice(lot: Lot): void {
  const { f, hu, hv, r, abandoned, damaged } = lot;
  const s = f.b.s;
  const boarded = abandoned || damaged || lot.scorched;
  const lit = boarded ? 0 : lot.lit;
  const wc = (c: RGB): RGB => weatherCol(lot, c);
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(P.concrete[1]));
  const floors = Math.max(5, Math.min(9, 3 + lot.level + lot.density + (lot.w * lot.h >= 2 ? 1 : 0)));
  const conc = wc(tintCol(lot, pick(RAW_CONCRETE, r(2061)), 2062, 0.4));
  const dark = boarded ? rgb('#232a33') : rgb('#3a4048');
  const seed = lot.tx * 191 + lot.ty * 3;
  const U0 = -hu + MARGIN, U1 = hu - MARGIN, V0 = -hv + MARGIN, V1 = hv - MARGIN - 0.03;
  const y0 = 0.008;
  const gH = FLOOR_H * 1.4;
  // recessed dark lobby behind massive piers (glazed on front and both sides + cantilevered concrete canopy)
  const gi = 0.1;
  f.rbox(s, U0 + gi, V0 + gi, U1 - gi, V1 - gi * 0.7, y0, gH, dark);
  for (const d of [0, 1, 3]) {
    windowRows(f, U0 + gi, V0 + gi, U1 - gi, V1 - gi * 0.7, d, [y0 + 0.012], seed + d, { bays: d === 0 ? 3 : 2, wFrac: 0.9, winH: gH - 0.03, lit, warm: true, noFloors: true, col: rgb('#4f6878') });
  }
  for (const pu of [U0 + 0.05, (U0 + U1) / 2, U1 - 0.05]) f.rbox(s, pu - 0.025, V1 - 0.07, pu + 0.025, V1 - 0.02, y0, gH, conc);
  if (!boarded) {
    const cu = (U0 + U1) / 2;
    f.rbox(s, cu - 0.1, V1 - gi * 0.7, cu + 0.1, V1 + 0.026, y0 + gH * 0.68, 0.014, shade(conc, 1.05));
    detail(f, () => {
      f.rbox(s, cu - 0.09, V1 - 0.02, cu + 0.09, V1 + 0.022, y0, 0.008, shade(conc, 0.94));
    });
  }
  loadingBay(lot, wallOf(U0 + gi, V0 + gi, U1 - gi, V1 - gi * 0.7, 2), y0, { goods: true, canopy: shade(conc, 1.05), coolers: true, pipeTop: y0 + gH - 0.004 });
  // three bands, each wider than the one below (cantilevers toward the street and sides)
  const bands = [Math.ceil((floors - 1) / 3), Math.ceil((floors - 1) / 3), Math.max(1, floors - 1 - 2 * Math.ceil((floors - 1) / 3))];
  const insets = [0.11, 0.06, 0.01];
  let y = y0 + gH;
  let last = [U0, V0, U1, V1];
  for (let k = 0; k < 3; k++) {
    const n = bands[k];
    if (n <= 0) continue;
    const i = insets[k];
    const a0 = U0 + i, a1 = U1 - i, b0 = V0 + i, b1 = V1 - i * 0.4;
    const H = n * FLOOR_H;
    // soffit under the band (down-facing) so the cantilever reads as a solid underside
    f.quad(s, [a0, y - 0.001, b0], [a1, y - 0.001, b0], [a1, y - 0.001, b1], [a0, y - 0.001, b1], shade(conc, 0.6));
    f.rbox(s, a0, b0, a1, b1, y, H, conc, { top: shade(conc, 1.05) });
    const ys = rowYs(y, n, FLOOR_H, 0.022);
    for (const d of [0, 1, 2, 3]) {
      const width = d === 0 || d === 2 ? a1 - a0 : b1 - b0;
      windowRows(f, a0, b0, a1, b1, d, ys, seed + k * 5 + d, { bays: Math.max(3, Math.round(width / 0.06)), wFrac: 0.62, winH: FLOOR_H * 0.46, lit, office: true, col: rgb('#2a2f36') });
    }
    // projecting floor ledges (core: they carry the horizontal read from far away)
    for (let fl = 1; fl <= n; fl++) f.rbox(s, a0 - 0.01, b0 - 0.01, a1 + 0.01, b1 + 0.01, y + fl * FLOOR_H - 0.012, 0.012, shade(conc, 1.06));
    // vertical board-mark fins between window bays (near-only)
    detail(f, () => {
      const nf = Math.max(3, Math.round((a1 - a0) / 0.06));
      for (let q = 1; q < nf; q++) {
        const fu = a0 + (q / nf) * (a1 - a0);
        f.box(s, fu, y + 0.004, b1 + 0.005, 0.008, H - 0.016, 0.01, shade(conc, 0.95));
      }
    });
    y += H;
    last = [a0, b0, a1, b1];
  }
  // windowless stair cores on the two side ends, standing proud of the top band and rising past the roof
  const ch = 0.11;
  const cv = (last[1] + last[3]) / 2 - 0.03;
  f.rbox(s, -hu + 0.035, cv - 0.045, U0 + 0.03, cv + 0.045, y0, y - y0 + ch, shade(conc, 0.92), { top: shade(conc, 1.02) });
  f.rbox(s, U1 - 0.03, cv - 0.045, hu - 0.035, cv + 0.045, y0, y - y0 + ch * 0.7, shade(conc, 0.92), { top: shade(conc, 1.02) });
  // concrete coping caps & vertical stair-core slit windows
  f.rbox(s, -hu + 0.031, cv - 0.049, U0 + 0.034, cv + 0.049, y + ch, 0.012, shade(conc, 1.08));
  f.rbox(s, U1 - 0.034, cv - 0.049, hu - 0.031, cv + 0.049, y + ch * 0.7, 0.012, shade(conc, 1.08));
  detail(f, () => {
    const slitH = Math.max(0.12, y - y0 - 0.12);
    f.face(f.b.g, -hu + 0.035, cv, -1, 0, -0.008, 0.008, y0 + 0.08, y0 + 0.08 + slitH, rgb('#2a2f36'), lit > 0 ? 2.52 : 0, 0.003);
    f.face(f.b.g, hu - 0.035, cv, 1, 0, -0.008, 0.008, y0 + 0.08, y0 + 0.08 + slitH * 0.85, rgb('#2a2f36'), lit > 0 ? 2.52 : 0, 0.003);
  });
  parapet(f, last[0], last[1], last[2], last[3], y, 0.02, 0.014, shade(conc, 1.04));
  if (!boarded) {
    roofClutter(f, last[0] + 0.08, last[1] + 0.06, last[2] - 0.08, last[3] - 0.04, y, seed + 9, { wall: conc, lit, boarded, era: lot.era, style: lot.style, use: 'office', floors });
    lampPost(f, hu - 0.08, hv - 0.03, 0.008, 0.085, lit > 0);
    emitFrontageProp(f, -hu + 0.16, hv - 0.036, 0.008, r(2063) < 0.5 ? 'planter' : 'bench', conc);
  }
  if (!boarded) {
    // aerials on the stair core, concrete planters out front, a roof garden strip on the best
    mast(f, -hu + 0.06, y + ch, cv);
    if (lot.level >= 2) {
      for (const du of [-0.16, 0.16]) roofPlanter(lot, du, y0, V1 + 0.028);
      satDish(lot, hu - 0.06, y + ch * 0.7, cv);
    }
    if (lot.level >= 3) for (const du of [-0.12, 0, 0.12]) roofPlanter(lot, du, y, last[3] - 0.032);
  }
}

/* ------------------------------------------------------------------------------------------ */
/* AD5 round 4: Chicago-school brick office                                                    */
/* ------------------------------------------------------------------------------------------ */
const CHICAGO_BRICK: RGB[] = ['#a4473a', '#b25a40', '#c9a27a', '#d8b98a', '#93402f', '#8a5a44'].map(rgb);
const GHOST_INK: RGB[] = ['#efe3c9', '#e9d2ad', '#f2f0ea'].map(rgb);

/**
 * Chicago-school office (6–8 storeys): a two-storey stone base with shops, a brick shaft of wide
 * three-part "Chicago windows" between piers with two projecting oriel bays, an attic storey under a
 * heavy bracketed cornice, a rooftop water tank, and a faded painted advertisement ("ghost sign") on a
 * blind party wall.
 */
export function buildChicagoOffice(lot: Lot): void {
  const { f, hu, hv, r, abandoned, damaged } = lot;
  const s = f.b.s;
  const boarded = abandoned || damaged || lot.scorched;
  const lit = boarded ? 0 : lot.lit;
  const wc = (c: RGB): RGB => weatherCol(lot, c);
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(P.paving));
  const floors = Math.max(6, Math.min(8, 3 + lot.level + lot.density + (lot.w * lot.h >= 2 ? 1 : 0)));
  const brick = wc(tintCol(lot, pick(CHICAGO_BRICK, r(2071)), 2072, 0.7));
  const stone = wc(pick(P.limestone, r(2073)));
  const seed = lot.tx * 193 + lot.ty * 11;
  const u0 = -hu + MARGIN, u1 = hu - MARGIN, v0 = -hv + MARGIN, v1 = hv - MARGIN - 0.02;
  const streets = streetSides(lot);
  // blind party wall for the ghost sign: a side (1 / 3) that does not face a street
  const ghostSide = !streets[1] ? 1 : !streets[3] ? 3 : -1;
  const blind = ghostSide >= 0 ? [ghostSide] : [];
  const corner = boarded ? -1 : cornerSide(lot);
  const baseTop = windowedBlock(f, u0, v0, u1, v1, 0.008, 2, {
    wall: stone, trim: shade(stone, 1.05), roof: wc(P.flatRoof[1]), bayW: 0.12, wFrac: 0.7, lit, boarded, blind, office: true,
    shop: true, shopUnits: true, awning: wc(pick(AWNINGS_X, r(2074))), awningSides: corner >= 0 ? [corner] : [], cornice: true, parapet: false, clutter: false,
  }, seed);
  loadingBay(lot, wallOf(u0, v0, u1, v1, 2), 0.008, { goods: true, canopy: shade(stone, 0.8), pipeTop: baseTop - 0.012 });
  const shaftFl = floors - 3;
  const shaftTop = windowedBlock(f, u0, v0, u1, v1, baseTop, shaftFl, {
    wall: brick, trim: stone, roof: wc(P.flatRoof[1]), bayW: 0.13, wFrac: 0.78, lit, boarded, blind, office: true, piers: true, cornice: false, parapet: false, clutter: false, entrance: false,
  }, seed + 3);
  const atticTop = windowedBlock(f, u0, v0, u1, v1, shaftTop, 1, {
    wall: brick, trim: stone, roof: wc(P.flatRoof[2]), bayW: 0.08, wFrac: 0.45, winH: FLOOR_H * 0.45, lit, boarded, blind, office: true, cornice: false, parapet: false, clutter: false, entrance: false,
  }, seed + 5);
  // oriel bays through the shaft (plus optional side-street oriel bay on corners)
  if (!boarded && u1 - u0 > 0.5) {
    const ow = Math.min(0.14, (u1 - u0) * 0.2);
    for (const t of [0.27, 0.73]) {
      const oc = u0 + (u1 - u0) * t;
      bayStack(f, oc, v1, baseTop + 0.01, shaftFl, (shaftTop - baseTop - 0.02) / shaftFl, ow, 0.03, shade(brick, 0.96), stone, wc(P.copper), lit, seed + Math.round(t * 10));
    }
  }
  if (!boarded && corner >= 0 && v1 - v0 > 0.5 && r(2076) < 0.55) {
    const sEdge = corner === 1 ? u1 : u0;
    const owS = Math.min(0.14, (v1 - v0) * 0.28);
    bayStack(f, (v0 + v1) / 2, sEdge, baseTop + 0.01, shaftFl, (shaftTop - baseTop - 0.02) / shaftFl, owS, 0.028, shade(brick, 0.96), stone, wc(P.copper), lit, seed + 29, corner as 1 | 3);
  }
  // heavy bracketed cornice
  f.rbox(s, u0 - 0.03, v0 - 0.03, u1 + 0.03, v1 + 0.03, atticTop, 0.022, stone, { top: wc(P.flatRoof[0]) });
  detail(f, () => {
    const n = Math.max(4, Math.round((u1 - u0) / 0.06));
    for (let i = 0; i <= n; i++) f.box(s, u0 + 0.01 + (i / n) * (u1 - u0 - 0.02), atticTop - 0.016, v1 + 0.012, 0.01, 0.016, 0.024, shade(stone, 0.92));
  });
  const top = atticTop + 0.022;
  parapet(f, u0, v0, u1, v1, top, 0.014, 0.01, shade(brick, 0.9));
  if (!boarded) {
    waterTank(f, u0 + (u1 - u0) * 0.7, v0 + 0.12, top);
    roofClutter(f, u0 + 0.04, v0 + 0.04, u0 + (u1 - u0) * 0.5, v1 - 0.1, top, seed + 7, { tank: false, wall: brick, lit, boarded, era: lot.era, style: lot.style, use: 'office', floors });
    emitFrontageProp(f, -hu + 0.14, hv - 0.036, 0.008, 'planter', stone);
    emitFrontageProp(f, hu - 0.14, hv - 0.036, 0.008, r(2077) < 0.5 ? 'kiosk' : 'rack', stone);
  }
  // ghost sign: faded painted panel high on the blind party wall
  if (ghostSide >= 0) {
    const gu = ghostSide === 1 ? u1 : u0;
    const nu = ghostSide === 1 ? 1 : -1;
    const gy0 = Math.max(baseTop + 0.03, baseTop + (shaftTop - baseTop) * 0.3), gy1 = shaftTop - 0.02;
    const dv = (v1 - v0) * 0.38;
    const ink = mix(pick(GHOST_INK, r(2075)), brick, 0.55);
    // 0.005 proud: blind-side base courses of the stacked blocks sit at 0.002
    f.face(s, gu, (v0 + v1) / 2, nu, 0, -dv, dv, gy0, gy1, mix(brick, rgb('#2a2a2a'), 0.18), 0, 0.005);
    // three bands of faded "lettering" (near-only)
    detail(f, () => {
      // a big word, a smaller line and a short tag line, set off-centre like a hand-painted sign
      const rows: [number, number, number, number][] = [[0.62, 0.22, -0.8, 0.8], [0.36, 0.13, -0.7, 0.45], [0.14, 0.09, -0.3, 0.6]];
      for (const [at, hgt, t0, t1] of rows) {
        const ly = gy0 + (gy1 - gy0) * at;
        f.face(s, gu, (v0 + v1) / 2, nu, 0, dv * t0, dv * t1, ly, ly + (gy1 - gy0) * hgt, ink, 0, 0.008);
      }
    });
  }
  if (!boarded) {
    const front = wallOf(u0, v0, u1, v1);
    // stone keystones on the attic, lanterns and air-conditioners, house banners on the finest
    windowTrim(lot, front, { y: shaftTop + 0.032, bays: Math.max(1, Math.round(front.w / 0.08)), wFrac: 0.45, winH: FLOOR_H * 0.45 }, { key: stone });
    if (lot.level >= 2) {
      wallLantern(lot, front, -front.w / 2 + 0.016, 0.092);
      wallLantern(lot, front, front.w / 2 - 0.016, 0.092);
      if (lot.era >= 4) {
        for (let k = 0; k < Math.min(shaftFl - 1, lot.level); k++) acUnit(lot, front, (k % 2 ? 1 : -1) * 0.02, upperRow(baseTop, false, k) - 0.021);
      }
    }
    if (lot.level >= 3) for (const side of [-1, 1]) banner(lot, front, side * (front.w / 2 - 0.04), 0.19, 0.28, wc(pick(AWNINGS_X, r(624))));
  }
}
