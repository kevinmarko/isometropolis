/**
 * 3D builders for Wave 1 Modular Industry Supply Chains (polished after 3-Art-Director review):
 *   1. `sawmill` (2×1, Age I+): Timber saw hall with clerestory roof, open log-sorting deck with stacked
 *      cedar/pine logs, blower duct to sawdust cyclone silo, woodchip pile & strapped drying lumber.
 *   2. `paper_mill` (2×2, Age II+): Brick & concrete machine hall with true sloped sawtooth skylights,
 *      twin pulp digester towers linked by twin stainless pipes, brick boiler plinth & twin banded smokestacks,
 *      circular water clarifier, and column-supported loading canopy over horizontal paper rolls.
 *   3. `ore_extractor` (2×2, Age II+): Tapered steel A-frame headframe over dark shaft collar with upright
 *      sheave wheel & angled backstays to hoist house, sloped conveyor gantry on trestle bents feeding
 *      crusher house & red hopper, plus curbed ochre & iron ore stockpile mounds.
 *   4. `grand_bakery` (3×3 Unique Mega-Factory, Age II+): Beaux-Arts red-brick & terracotta food works with
 *      four wheat-flour silos seated on a shared plinth with auger chutes, hipped copper mansard crown + cupola
 *      lantern, true sawtooth wings, double-sided bronze-rimmed clock pediment, and posted loading awnings.
 *   5. `printing_press_works` (3×3 Unique Mega-Factory, Age II+): Art-Deco limestone publishing complex with
 *      four-sided stepped pilasters & permanent roof spire mast, true cool-lit sawtooth warehouse wing,
 *      mullioned glass editorial rotunda & framed skybridge, and open column-supported dispatch dock.
 *   6. `mega_gigafactory` (3×3 Unique Mega-Factory, Age III): White & anodized-slate high-tech gigafactory
 *      with stepped rear battery penthouse housing twin cooling towers on curbs, 3-row framed solar array
 *      (zero clipping; clean `detail()`/`farOnly()` split), mullioned robotic assembly atrium with soft
 *      architectural soffit trim, vertical facade fins, exhaust mast, and detailed EV dispatch apron.
 *
 * Emissive & daylight rules (materials3d.ts):
 * - ALL glazing uses `f.b.g` with `dayGlassTint(GLASS_OFF, litTint, on, 0.15)` — zero baked yellow/cream glow by day.
 * - Aviation beacons use `AVIATION_BEACON_EMIS` (12.5) with dark lamp collars — never the 7 Hz neon flicker band.
 * - Zero emissive vertices whenever `!lot.lit || lot.abandoned || lot.damaged || lot.scorched`.
 * - Zero `Math.random()`, zero coplanar overlaps, strictly inside `[-hu+0.02, hu-0.02]`.
 */
import { rgb, shade, type RGB } from '../geoKit.ts';
import { AVIATION_BEACON_EMIS } from '../materials3d.ts';
import { COOL_LIT, WARM_LIT, dayGlassTint } from './world/shared.ts';
import {
  detail,
  farOnly,
  keepColours,
  lampPost,
  orientedFrame,
  pad,
  pitchedRoof,
  smokePuffs,
  weatherCol,
  windowedBlock,
  type Frame,
  type Lot,
} from './kit.ts';

/** Emissive band tags matching materials3d.ts (strictly separated). */
const EMIS_OFFICE = 0.215; // [0.12..0.228] cool LED office/industrial schedule (crisp midnight contrast)
const EMIS_WARM = 0.55; // [0.23..0.88] warm skylight / bakery hearth / workshop schedule
const EMIS_ACCENT = 2.6; // [2.5+] steady clock dial / architectural soffit trim

export type ModularIndustryStructureType =
  | 'sawmill'
  | 'paper_mill'
  | 'ore_extractor'
  | 'grand_bakery'
  | 'printing_press_works'
  | 'mega_gigafactory';

/* ------------------------------------------------------------------------------------------ */
/* Palettes (balanced linear luminance: lifted darks, controlled whites)                       */
/* ------------------------------------------------------------------------------------------ */
const TIMBER_WARM = rgb('#9c6e46');
const TIMBER_DARK = rgb('#7d593e');
const PLANK_PALE = rgb('#c99f6e');
const PLANK_FRESH = rgb('#b98d59');
const LOG_BARK = rgb('#785940');
const LOG_END = rgb('#d4b383');
const WOODCHIP = rgb('#b5905c');
const METAL_ROOF = rgb('#5d6a78');
const METAL_LIGHT = rgb('#98a2ac');
const CYCLONE_STEEL = rgb('#8a96a3');
const BRICK_MILL = rgb('#9e4c3d');
const BRICK_DEEP = rgb('#8d4639');
const LIMESTONE = rgb('#d6cbb4');
const CONCRETE = rgb('#b5aea2');
const CONCRETE_DARK = rgb('#7f7c75');
const ASPHALT = rgb('#5d636c');
const STEEL_FRAME = rgb('#737e8a');
const STEEL_BRIGHT = rgb('#9da7b3');
const COPPER = rgb('#5f9c8c');
const COPPER_DARK = rgb('#4e8274');
const TERRACOTTA = rgb('#c26846');
const FLOUR_SILO = rgb('#cbc4b5');
const ORE_OCHRE = rgb('#ad6e42');
const ORE_IRON = rgb('#736b68');
const WATER_TANK = rgb('#4b8fa8');
const GIGA_WHITE = rgb('#d2d6dc');
const GIGA_SLATE = rgb('#5f6975');
const GIGA_TRIM = rgb('#aeb6be');
const SOLAR_BLUE = rgb('#466384');
const GLASS_OFF = rgb('#46586b');
const GLASS_CYAN = rgb('#6b95b5');
const BEACON_RED = rgb('#c94a3c');
const BEACON_COLLAR = rgb('#4c525a');
const STACK_STRIPE_RED = rgb('#b94438');
const STACK_STRIPE_WHT = rgb('#d8d4ca');
const CLOCK_DIAL = rgb('#e6d8b8');
const BRONZE = rgb('#7c5e36');
const PAPER_ROLL = rgb('#d9d3c7');
const EV_WHITE = rgb('#cfd3d9');
const EV_BLUE = rgb('#4d7bb3');
const SHAFT_DARK = rgb('#4d535c');
const SOFFIT_GLOW = rgb('#e2edf5');
const SAFETY_YELLOW = rgb('#d8a836');

const isLitLot = (lot: Lot): boolean => lot.lit > 0 && !lot.abandoned && !lot.damaged && !lot.scorched;

/** Small non-coplanar roof parapet helper around a flat rectangle `[u0,v0,u1,v1]` at height `y`. */
function roofParapet(
  f: Frame,
  u0: number,
  v0: number,
  u1: number,
  v1: number,
  y: number,
  thick: number,
  h: number,
  col: RGB
): void {
  f.rbox(f.b.s, u0, v0, u1, v0 + thick, y, h, col);
  f.rbox(f.b.s, u0, v1 - thick, u1, v1, y, h, col);
  f.rbox(f.b.s, u0, v0 + thick, u0 + thick, v1 - thick, y, h, col);
  f.rbox(f.b.s, u1 - thick, v0 + thick, u1, v1 - thick, y, h, col);
}

/** True sloped sawtooth skylight bays with mullions, routing glazing cleanly through `f.b.g` + `dayGlassTint`. */
function sawtoothRoof(
  f: Frame,
  u0: number,
  v0: number,
  u1: number,
  v1: number,
  y: number,
  bays: number,
  bayH: number,
  roofCol: RGB,
  litOn: boolean,
  emisTag: number,
  litTint: RGB = WARM_LIT
): void {
  const bw = (u1 - u0) / bays;
  const gCol = dayGlassTint(GLASS_OFF, litTint, litOn, 0.15);
  const gEmis = litOn ? emisTag : 0;
  const endCol = shade(roofCol, 0.85);
  const slopeCol = shade(roofCol, 1.03);
  const ridgeBase = y + 0.015;
  for (let i = 0; i < bays; i++) {
    const bu0 = u0 + i * bw;
    const bu1 = bu0 + bw - 0.008;
    const peakY = y + bayH;
    // Vertical glazed northlight strip (dayGlassTint in f.b.g)
    f.quad(f.b.g, [bu0, ridgeBase, v1 - 0.01], [bu0, ridgeBase, v0 + 0.01], [bu0, peakY, v0 + 0.01], [bu0, peakY, v1 - 0.01], gCol, gEmis);
    // True sloped rear roof deck
    f.quad(f.b.s, [bu0, peakY, v0], [bu1, ridgeBase, v0], [bu1, ridgeBase, v1], [bu0, peakY, v1], slopeCol);
    // End gable triangles closing each bay
    f.tri(f.b.s, [bu0, ridgeBase, v1], [bu1, ridgeBase, v1], [bu0, peakY, v1], endCol);
    f.tri(f.b.s, [bu1, ridgeBase, v0], [bu0, ridgeBase, v0], [bu0, peakY, v0], endCol);
    // Thin ridge cap & mid mullion
    detail(f, () => {
      f.rbox(f.b.m, bu0 - 0.006, v0, bu0 + 0.012, v1, peakY - 0.008, 0.016, shade(roofCol, 0.78));
      const vm = (v0 + v1) * 0.5;
      f.rbox(f.b.m, bu0 - 0.007, vm - 0.01, bu0 + 0.008, vm + 0.01, ridgeBase, bayH - 0.02, shade(roofCol, 0.75));
    });
  }
}

/** Cylindrical smokestack with red/white aviation bands, dark lamp collar, and true aviation beacon pulse. */
function bandedStack(
  f: Frame,
  u: number,
  v: number,
  y0: number,
  h: number,
  rBase: number,
  rTop: number,
  wc: (c: RGB) => RGB,
  litOn: boolean
): void {
  const r1 = rBase * 0.9;
  const r2 = rTop * 1.06;
  const r3 = rTop * 1.02;
  f.cyl(f.b.s, u, y0, v, rBase, h * 0.62, wc(BRICK_DEEP), 10, r1);
  f.cyl(f.b.s, u, y0 + h * 0.62, v, r1, h * 0.14, wc(STACK_STRIPE_WHT), 10, r2);
  f.cyl(f.b.s, u, y0 + h * 0.76, v, r2, h * 0.12, wc(STACK_STRIPE_RED), 10, r3);
  f.cyl(f.b.s, u, y0 + h * 0.88, v, r3, h * 0.12, wc(STACK_STRIPE_WHT), 10, rTop);
  detail(f, () => {
    f.cyl(f.b.m, u, y0 + h, v, rTop * 1.08, 0.025, wc(CONCRETE_DARK), 10, rTop * 1.08);
    if (litOn) {
      f.cyl(f.b.m, u, y0 + h + 0.025, v, 0.024, 0.018, wc(BEACON_COLLAR), 6, 0.024);
      f.cyl(f.b.e, u, y0 + h + 0.043, v, 0.018, 0.022, BEACON_RED, 6, 0.018, BEACON_RED, AVIATION_BEACON_EMIS);
    }
  });
}

/** Horizontal stacked timber logs inside an open yard. */
function logStack(f: Frame, u0: number, v0: number, y: number, len: number, rows: number, wc: (c: RGB) => RGB): void {
  const r = 0.03;
  for (let row = 0; row < rows; row++) {
    const count = Math.max(1, 3 - Math.floor(row / 2));
    for (let k = 0; k < count; k++) {
      const vv = v0 + k * r * 2.15 + (row % 2) * r * 0.8;
      const yy = y + row * r * 1.7;
      f.rbox(f.b.s, u0, vv - r, u0 + len, vv + r, yy, r * 1.85, wc(LOG_BARK));
      f.rbox(f.b.s, u0 - 0.004, vv - r * 0.8, u0 + 0.005, vv + r * 0.8, yy + r * 0.2, r * 1.45, wc(LOG_END));
      f.rbox(f.b.s, u0 + len - 0.005, vv - r * 0.8, u0 + len + 0.004, vv + r * 0.8, yy + r * 0.2, r * 1.45, wc(LOG_END));
    }
  }
}

/** Circular bronze-rimmed clock dial with dark hands (facing +v or -v). */
function clockFace(f: Frame, u: number, v: number, yCenter: number, signV: 1 | -1, litOn: boolean): void {
  const depth = 0.014;
  const v0 = signV > 0 ? v : v - depth;
  const v1 = signV > 0 ? v + depth : v;
  f.rbox(f.b.m, u - 0.115, v0, u + 0.115, v1, yCenter - 0.115, 0.23, BRONZE);
  const dv0 = signV > 0 ? v + 0.008 : v - depth - 0.008;
  const dv1 = signV > 0 ? v + depth + 0.008 : v - 0.008;
  f.rbox(f.b.e, u - 0.09, dv0, u + 0.09, dv1, yCenter - 0.09, 0.18, litOn ? CLOCK_DIAL : CONCRETE, litOn ? { e: EMIS_ACCENT } : undefined);
  detail(f, () => {
    const hv0 = signV > 0 ? dv1 : dv0 - 0.006;
    const hv1 = signV > 0 ? dv1 + 0.006 : dv0;
    f.rbox(f.b.m, u - 0.008, hv0, u + 0.008, hv1, yCenter, 0.072, BEACON_COLLAR);
    f.rbox(f.b.m, u - 0.004, hv0, u + 0.056, hv1, yCenter - 0.008, 0.016, BEACON_COLLAR);
  });
}

/* ------------------------------------------------------------------------------------------ */
/* 1. Sawmill (2×1, Age I+)                                                                    */
/* ------------------------------------------------------------------------------------------ */
function buildSawmillImpl(lot: Lot): void {
  const { f, hu, hv } = orientedFrame(lot, lot.w >= lot.h ? 0 : 1);
  const { lit, abandoned, damaged } = lot;
  const litOn = isLitLot(lot);
  const boarded = abandoned || damaged;
  const wc = (c: RGB): RGB => weatherCol(lot, c);
  const seed = lot.tx * 73 + lot.ty * 31;

  const padU0 = -hu + 0.03, padU1 = hu - 0.03, padV0 = -hv + 0.03, padV1 = hv - 0.03;
  pad(f, padU0, padV0, padU1, padV1, wc(CONCRETE), 0, 0.012);
  f.rbox(f.b.s, padU0 + 0.02, padV0 + 0.02, padU1 - 0.02, padV1 - 0.02, 0.012, 0.01, wc(ASPHALT));

  // Main timber-framed saw hall
  const hU0 = -hu + 0.1, hU1 = hu * 0.24, hV0 = -hv + 0.13, hV1 = hv - 0.14;
  const hallTop = windowedBlock(f, hU0, hV0, hU1, hV1, 0.022, 1, {
    wall: wc(TIMBER_WARM),
    trim: wc(TIMBER_DARK),
    roof: wc(METAL_ROOF),
    lit: litOn ? Math.min(1, lit) : 0,
    boarded,
    parapet: false,
    clutter: false,
  }, seed);
  f.rbox(f.b.s, hU0, hV0, hU1, hV1, hallTop, 0.1, wc(TIMBER_WARM));
  pitchedRoof(f, hU0, hV0, hU1, hV1, hallTop + 0.1, 0.17, wc(METAL_ROOF), {
    kind: 'gable',
    overhang: 0.015,
    lit: 0,
    seed,
    trim: wc(TIMBER_DARK),
  });
  // Clerestory roof monitor with daylight-accurate glazing (f.b.g)
  detail(f, () => {
    const mu0 = hU0 + 0.15, mu1 = hU1 - 0.15;
    const gCol = dayGlassTint(GLASS_OFF, WARM_LIT, litOn && !boarded, 0.15);
    const gEmis = litOn && !boarded ? EMIS_WARM : 0;
    f.rbox(f.b.s, mu0, -0.09, mu1, 0.09, hallTop + 0.24, 0.07, wc(TIMBER_DARK));
    f.rbox(f.b.s, mu0 - 0.02, -0.11, mu1 + 0.02, 0.11, hallTop + 0.31, 0.03, wc(METAL_LIGHT));
    f.rbox(f.b.g, mu0 + 0.03, 0.088, mu1 - 0.03, 0.098, hallTop + 0.255, 0.04, gCol, { e: gEmis });
    f.rbox(f.b.g, mu0 + 0.03, -0.098, mu1 - 0.03, -0.088, hallTop + 0.255, 0.04, gCol, { e: gEmis });
  });

  // Open log-sorting deck (detailed props wrapped cleanly in detail() so farOnly never overlaps!)
  const yardU0 = hU1 + 0.06, yardU1 = padU1 - 0.06;
  f.rbox(f.b.s, yardU0, -hv + 0.09, yardU1, hv - 0.09, 0.022, 0.023, wc(TIMBER_DARK));
  detail(f, () => {
    const logLen = Math.max(0.08, Math.min(0.46, yardU1 - yardU0 - 0.1));
    logStack(f, yardU0 + 0.05, -0.19, 0.045, logLen, 3, wc);
    // Strapped planed lumber drying stacks
    f.rbox(f.b.s, yardU0 + 0.06, 0.08, yardU1 - 0.07, 0.22, 0.045, 0.115, wc(PLANK_PALE));
    f.rbox(f.b.m, yardU0 + 0.14, 0.078, yardU0 + 0.16, 0.222, 0.045, 0.118, wc(BEACON_COLLAR));
    f.rbox(f.b.m, yardU1 - 0.16, 0.078, yardU1 - 0.14, 0.222, 0.045, 0.118, wc(BEACON_COLLAR));
    f.rbox(f.b.s, yardU0 + 0.08, 0.1, yardU1 - 0.09, 0.2, 0.16, 0.08, wc(PLANK_FRESH));
  });
  farOnly(f, () => {
    f.rbox(f.b.s, yardU0 + 0.05, -0.2, yardU1 - 0.05, 0.2, 0.045, 0.175, wc(PLANK_PALE));
  });

  // Sawdust cyclone silo seated clear of roof + horizontal blower duct + woodchip mound
  const cyU = hU1 + 0.14, cyV = -0.29;
  f.cyl(f.b.m, cyU, 0.022, cyV, 0.045, 0.24, wc(STEEL_FRAME), 8, 0.045);
  f.cyl(f.b.m, cyU, 0.262, cyV, 0.038, 0.16, wc(CYCLONE_STEEL), 10, 0.105);
  f.cyl(f.b.m, cyU, 0.422, cyV, 0.105, 0.14, wc(STEEL_BRIGHT), 10, 0.105);
  f.cyl(f.b.m, cyU, 0.562, cyV, 0.115, 0.06, wc(METAL_ROOF), 10, 0.045);
  f.rbox(f.b.m, hU1 - 0.02, cyV - 0.025, cyU + 0.02, cyV + 0.025, 0.46, 0.05, wc(STEEL_BRIGHT)); // blower duct
  f.cyl(f.b.s, cyU + 0.12, 0.022, cyV, 0.1, 0.14, wc(WOODCHIP), 8, 0.025); // woodchip pile

  if (litOn) {
    detail(f, () => {
      lampPost(f, padU0 + 0.08, padV1 - 0.07, 0.022, 0.1, true);
      lampPost(f, padU1 - 0.08, padV1 - 0.07, 0.022, 0.1, true);
    });
  }
}

/* ------------------------------------------------------------------------------------------ */
/* 2. Paper Mill (2×2, Age II+)                                                                */
/* ------------------------------------------------------------------------------------------ */
function buildPaperMillImpl(lot: Lot): void {
  const { f, hu, hv, lit, abandoned, damaged } = lot;
  const litOn = isLitLot(lot);
  const boarded = abandoned || damaged;
  const wc = (c: RGB): RGB => weatherCol(lot, c);
  const seed = lot.tx * 97 + lot.ty * 41;

  pad(f, -hu + 0.03, -hv + 0.03, hu - 0.03, hv - 0.03, wc(CONCRETE), 0, 0.015);
  f.rbox(f.b.s, -hu + 0.06, -hv + 0.06, hu - 0.06, hv - 0.06, 0.015, 0.01, wc(ASPHALT));

  // Primary brick & concrete machine hall
  const hU0 = -hu + 0.08, hU1 = 0.22, hV0 = -hv + 0.1, hV1 = 0.34;
  const hallTop = windowedBlock(f, hU0, hV0, hU1, hV1, 0.025, 2, {
    wall: wc(BRICK_MILL),
    trim: wc(LIMESTONE),
    roof: wc(CONCRETE),
    lit: litOn ? Math.min(1, lit) : 0,
    boarded,
    parapet: false,
    clutter: false,
  }, seed);
  roofParapet(f, hU0, hV0, hU1, hV1, hallTop, 0.03, 0.04, wc(LIMESTONE));
  sawtoothRoof(f, hU0 + 0.05, hV0 + 0.05, hU1 - 0.05, hV1 - 0.05, hallTop, 3, 0.16, wc(METAL_ROOF), litOn && !boarded, EMIS_WARM, WARM_LIT);

  // Twin stainless pulp digester towers + twin parallel stainless pipes
  const dU = 0.56, dV1 = -0.34, dV2 = 0.04;
  for (const dv of [dV1, dV2]) {
    f.cyl(f.b.m, dU, 0.025, dv, 0.15, 0.64, wc(STEEL_BRIGHT), 12, 0.15);
    f.cyl(f.b.m, dU, 0.665, dv, 0.16, 0.1, wc(METAL_LIGHT), 12, 0.07);
  }
  f.rbox(f.b.m, hU1 - 0.02, -0.32, dU - 0.02, -0.26, 0.38, 0.045, wc(STEEL_BRIGHT));
  f.rbox(f.b.m, hU1 - 0.02, -0.02, dU - 0.02, 0.04, 0.38, 0.045, wc(STEEL_BRIGHT));
  detail(f, () => {
    f.cyl(f.b.m, dU, 0.52, -0.15, 0.028, 0.24, wc(CYCLONE_STEEL), 8, 0.028);
  });

  // Circular water clarifier basin
  const cwU = 0.52, cwV = 0.58;
  f.cyl(f.b.s, cwU, 0.025, cwV, 0.28, 0.09, wc(CONCRETE), 16, 0.28);
  f.cyl(f.b.s, cwU, 0.095, cwV, 0.24, 0.028, wc(WATER_TANK), 16, 0.24);
  detail(f, () => {
    f.rbox(f.b.m, cwU - 0.24, cwV - 0.018, cwU + 0.24, cwV + 0.018, 0.125, 0.022, wc(STEEL_FRAME));
  });

  // Column-supported loading canopy extending over horizontal paper rolls on pallets
  const cU0 = -hu + 0.12, cU1 = 0.1, cV0 = hV1 + 0.02, cV1 = hv - 0.1;
  f.rbox(f.b.s, cU0, cV0, cU1, cV1, 0.025, 0.035, wc(CONCRETE));
  f.rbox(f.b.s, cU0 + 0.02, cV0, cU1 - 0.02, cV1 - 0.04, 0.22, 0.035, wc(METAL_ROOF));
  for (const [pu, pv] of [[cU0 + 0.05, cV1 - 0.08], [cU1 - 0.05, cV1 - 0.08], [(cU0 + cU1) * 0.5, cV1 - 0.08]]) {
    f.rbox(f.b.m, pu - 0.018, pv - 0.018, pu + 0.018, pv + 0.018, 0.06, 0.16, wc(STEEL_FRAME));
  }
  detail(f, () => {
    for (let i = 0; i < 4; i++) {
      const rx = cU0 + 0.14 + i * 0.19;
      // Pallet base + horizontal roll stacked
      f.rbox(f.b.s, rx - 0.065, cV0 + 0.12, rx + 0.065, cV1 - 0.14, 0.06, 0.02, wc(TIMBER_DARK));
      f.rbox(f.b.s, rx - 0.055, cV0 + 0.14, rx + 0.055, cV1 - 0.16, 0.08, 0.095, wc(PAPER_ROLL));
    }
  });

  // Brick boiler plinth tying the twin tall smokestacks together
  f.rbox(f.b.s, -0.86, -0.8, -0.34, -0.54, 0.025, 0.18, wc(BRICK_DEEP));
  bandedStack(f, -0.74, -0.67, 0.205, 0.92, 0.085, 0.055, wc, litOn);
  bandedStack(f, -0.46, -0.67, 0.205, 0.78, 0.075, 0.05, wc, litOn);
  if (litOn) {
    detail(f, () => {
      smokePuffs(f, -0.74, 1.18, -0.67, 0.08, 3, rgb('#dcd9d2'));
      lampPost(f, -hu + 0.1, hv - 0.08, 0.025, 0.12, true);
      lampPost(f, 0.08, hv - 0.08, 0.025, 0.12, true);
    });
  }
}

/* ------------------------------------------------------------------------------------------ */
/* 3. Ore Extractor (2×2, Age II+)                                                             */
/* ------------------------------------------------------------------------------------------ */
function buildOreExtractorImpl(lot: Lot): void {
  const { f, hu, hv, lit, abandoned, damaged } = lot;
  const litOn = isLitLot(lot);
  const boarded = abandoned || damaged;
  const wc = (c: RGB): RGB => weatherCol(lot, c);
  const seed = lot.tx * 53 + lot.ty * 89;

  pad(f, -hu + 0.03, -hv + 0.03, hu - 0.03, hv - 0.03, wc(CONCRETE_DARK), 0, 0.015);
  f.rbox(f.b.s, -hu + 0.08, -hv + 0.08, hu - 0.08, hv - 0.08, 0.015, 0.01, wc(ASPHALT));

  // Shaft collar + tapered steel A-frame headframe (rear left)
  const hfU = -0.38, hfV = -0.32;
  f.rbox(f.b.s, hfU - 0.25, hfV - 0.25, hfU + 0.25, hfV + 0.25, 0.025, 0.115, wc(CONCRETE));
  f.rbox(f.b.s, hfU - 0.13, hfV - 0.13, hfU + 0.13, hfV + 0.13, 0.14, 0.02, wc(SHAFT_DARK));
  // Tapered tower tiers (no vertical watchtower look)
  for (const [dx, dz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
    f.rbox(f.b.m, hfU + dx * 0.18 - 0.026, hfV + dz * 0.18 - 0.026, hfU + dx * 0.18 + 0.026, hfV + dz * 0.18 + 0.026, 0.14, 0.42, wc(STEEL_FRAME));
    f.rbox(f.b.m, hfU + dx * 0.13 - 0.024, hfV + dz * 0.13 - 0.024, hfU + dx * 0.13 + 0.024, hfV + dz * 0.13 + 0.024, 0.56, 0.36, wc(STEEL_FRAME));
  }
  f.rbox(f.b.m, hfU - 0.22, hfV - 0.22, hfU + 0.22, hfV + 0.22, 0.52, 0.045, wc(STEEL_BRIGHT));
  f.rbox(f.b.m, hfU - 0.18, hfV - 0.18, hfU + 0.18, hfV + 0.18, 0.9, 0.06, wc(METAL_ROOF));
  // Hoist motor shed + angled backstay struts behind tower
  f.rbox(f.b.s, hfU - 0.42, hfV - 0.42, hfU - 0.16, hfV - 0.12, 0.025, 0.22, wc(STEEL_BRIGHT));
  f.rbox(f.b.m, hfU - 0.36, hfV - 0.28, hfU - 0.26, hfV - 0.2, 0.245, 0.34, wc(STEEL_FRAME));
  f.rbox(f.b.m, hfU - 0.28, hfV - 0.24, hfU - 0.14, hfV - 0.16, 0.56, 0.32, wc(STEEL_FRAME));
  // Upright vertical red sheave wheel mounted in a steel crown fork (not a flat puck!)
  detail(f, () => {
    f.rbox(f.b.m, hfU - 0.12, hfV - 0.055, hfU + 0.12, hfV + 0.055, 0.96, 0.18, wc(BEACON_COLLAR));
    f.rbox(f.b.m, hfU - 0.15, hfV - 0.032, hfU + 0.15, hfV + 0.032, 1.0, 0.24, wc(STACK_STRIPE_RED));
    f.rbox(f.b.m, hfU - 0.04, hfV - 0.048, hfU + 0.04, hfV + 0.048, 1.08, 0.08, wc(STEEL_BRIGHT));
    if (litOn) {
      f.cyl(f.b.m, hfU, 1.24, hfV, 0.022, 0.018, wc(BEACON_COLLAR), 6, 0.022);
      f.cyl(f.b.e, hfU, 1.258, hfV, 0.018, 0.022, BEACON_RED, 6, 0.018, BEACON_RED, AVIATION_BEACON_EMIS);
    }
  });

  // Corrugated crusher house (front left)
  const cU0 = -hu + 0.1, cU1 = 0.04, cV0 = 0.12, cV1 = hv - 0.14;
  const cTop = windowedBlock(f, cU0, cV0, cU1, cV1, 0.025, 2, {
    wall: wc(METAL_LIGHT),
    trim: wc(STEEL_FRAME),
    roof: wc(METAL_ROOF),
    lit: litOn ? Math.min(1, lit) : 0,
    boarded,
    parapet: false,
    clutter: false,
  }, seed);
  pitchedRoof(f, cU0 - 0.015, cV0 - 0.015, cU1 + 0.015, cV1 + 0.015, cTop, 0.11, wc(METAL_ROOF), {
    kind: 'gable',
    overhang: 0.015,
    lit: 0,
    seed,
    trim: wc(STEEL_FRAME),
  });

  // Stepped sloped conveyor gantry supported by vertical steel trestle bents -> crusher & hopper lip
  f.rbox(f.b.m, hfU + 0.14, -0.08, -0.02, 0.06, 0.56, 0.06, wc(STEEL_BRIGHT));
  f.rbox(f.b.m, -0.06, -0.08, 0.24, 0.06, 0.44, 0.06, wc(STEEL_BRIGHT));
  f.rbox(f.b.m, 0.16, -0.08, 0.34, 0.06, 0.34, 0.06, wc(STEEL_BRIGHT));
  // Vertical trestle bents grounded to apron
  f.rbox(f.b.m, -0.04, -0.06, 0.02, 0.04, 0.025, 0.42, wc(STEEL_FRAME));
  f.rbox(f.b.m, 0.18, -0.06, 0.24, 0.04, 0.025, 0.32, wc(STEEL_FRAME));

  // Loading hopper bin frame (cleanly separated from stockpiles!) + warm bay strip at night
  const hopU0 = 0.2, hopU1 = 0.48;
  f.rbox(f.b.m, hopU0 + 0.02, -0.09, hopU1 - 0.02, 0.09, 0.025, 0.195, wc(STEEL_FRAME));
  f.rbox(f.b.s, hopU0, -0.11, hopU1, 0.11, 0.22, 0.12, wc(STACK_STRIPE_RED));
  f.rbox(f.b.g, hopU0 + 0.04, 0.092, hopU1 - 0.04, 0.116, 0.11, 0.08, dayGlassTint(GLASS_OFF, WARM_LIT, litOn && !boarded, 0.15), litOn && !boarded ? { e: EMIS_WARM } : undefined);

  // Separated twin conical ore stockpile mounds with low concrete retaining curbs
  for (const [mu, mv, r, h, col] of [
    [0.62, -0.44, 0.25, 0.42, ORE_OCHRE],
    [0.62, 0.44, 0.24, 0.36, ORE_IRON],
  ] as const) {
    f.cyl(f.b.s, mu, 0.025, mv, r + 0.03, 0.045, wc(CONCRETE), 10, r + 0.03);
    f.cyl(f.b.s, mu, 0.07, mv, r, h, wc(col), 10, 0.045);
  }

  if (litOn) {
    detail(f, () => {
      lampPost(f, -hu + 0.12, hv - 0.08, 0.025, 0.13, true);
      lampPost(f, hu - 0.12, hv - 0.08, 0.025, 0.13, true);
    });
  }
}

/* ------------------------------------------------------------------------------------------ */
/* 4. Grand Bakery — 3×3 Unique Mega-Factory (Farming & Food)                                 */
/* ------------------------------------------------------------------------------------------ */
function buildGrandBakeryImpl(lot: Lot): void {
  const { f, hu, hv, lit, abandoned, damaged } = lot;
  const litOn = isLitLot(lot);
  const boarded = abandoned || damaged;
  const wc = (c: RGB): RGB => weatherCol(lot, c);
  const seed = lot.tx * 131 + lot.ty * 59;

  pad(f, -hu + 0.04, -hv + 0.04, hu - 0.04, hv - 0.04, wc(LIMESTONE), 0, 0.018);
  f.rbox(f.b.s, -hu + 0.08, -hv + 0.08, hu - 0.08, hv - 0.08, 0.018, 0.01, wc(CONCRETE));
  f.rbox(f.b.s, -0.68, 0.92, 0.68, hv - 0.09, 0.028, 0.014, wc(LIMESTONE));

  // Twin side sawtooth bakery wings (true sloped ridges!)
  const wTopL = windowedBlock(f, -1.24, -0.6, -0.5, 0.72, 0.028, 2, {
    wall: wc(BRICK_MILL),
    trim: wc(LIMESTONE),
    roof: wc(TERRACOTTA),
    lit: litOn ? Math.min(1, lit) : 0,
    boarded,
    parapet: false,
    clutter: false,
  }, seed + 1);
  roofParapet(f, -1.24, -0.6, -0.5, 0.72, wTopL, 0.035, 0.05, wc(LIMESTONE));
  sawtoothRoof(f, -1.18, -0.54, -0.56, 0.66, wTopL, 2, 0.17, wc(TERRACOTTA), litOn && !boarded, EMIS_WARM, WARM_LIT);

  const wTopR = windowedBlock(f, 0.5, -0.6, 1.24, 0.72, 0.028, 2, {
    wall: wc(BRICK_MILL),
    trim: wc(LIMESTONE),
    roof: wc(TERRACOTTA),
    lit: litOn ? Math.min(1, lit) : 0,
    boarded,
    parapet: false,
    clutter: false,
  }, seed + 2);
  roofParapet(f, 0.5, -0.6, 1.24, 0.72, wTopR, 0.035, 0.05, wc(LIMESTONE));
  sawtoothRoof(f, 0.56, -0.54, 1.18, 0.66, wTopR, 2, 0.17, wc(TERRACOTTA), litOn && !boarded, EMIS_WARM, WARM_LIT);

  // Monumental central Beaux-Arts bakery hall with tapered hipped copper mansard crown + lantern cupola
  const cTop = windowedBlock(f, -0.52, -0.64, 0.52, 0.84, 0.028, 4, {
    wall: wc(BRICK_DEEP),
    trim: wc(LIMESTONE),
    roof: wc(COPPER),
    lit: litOn ? Math.min(1, lit) : 0,
    boarded,
    parapet: false,
    clutter: false,
  }, seed + 3);
  roofParapet(f, -0.54, -0.66, 0.54, 0.86, cTop, 0.045, 0.06, wc(LIMESTONE));
  pitchedRoof(f, -0.5, -0.62, 0.5, 0.82, cTop + 0.06, 0.28, wc(COPPER), {
    kind: 'hip',
    overhang: 0.02,
    lit: 0,
    seed,
    trim: wc(COPPER_DARK),
  });
  // Central copper lantern cupola crowning the skyline (~1.42u peak)
  f.rbox(f.b.s, -0.14, -0.02, 0.14, 0.24, cTop + 0.3, 0.18, wc(LIMESTONE));
  f.cyl(f.b.s, 0, cTop + 0.48, 0.11, 0.16, 0.14, wc(COPPER), 8, 0.03);

  // Double-sided proud clock pediment (+v front & -v rear) with bronze bezels & hands
  f.rbox(f.b.s, -0.22, 0.78, 0.22, 0.94, cTop + 0.06, 0.32, wc(LIMESTONE));
  f.rbox(f.b.s, -0.26, 0.76, 0.26, 0.96, cTop + 0.38, 0.05, wc(COPPER));
  clockFace(f, 0, 0.94, cTop + 0.23, 1, litOn && !boarded);
  f.rbox(f.b.s, -0.22, -0.7, 0.22, -0.54, cTop + 0.06, 0.3, wc(LIMESTONE));
  f.rbox(f.b.s, -0.26, -0.72, 0.26, -0.52, cTop + 0.36, 0.05, wc(COPPER));
  clockFace(f, 0, -0.7, cTop + 0.22, -1, litOn && !boarded);

  // Four tall wheat-flour silos pulled close onto a shared plinth + auger chutes into the hall
  f.rbox(f.b.s, -1.16, -1.06, 1.16, -0.62, 0.028, 0.06, wc(CONCRETE_DARK));
  for (const sx of [-0.9, -0.54, 0.54, 0.9]) {
    f.cyl(f.b.s, sx, 0.088, -0.84, 0.165, 0.88, wc(FLOUR_SILO), 12, 0.165);
    f.cyl(f.b.s, sx, 0.968, -0.84, 0.175, 0.1, wc(COPPER), 12, 0.075);
  }
  detail(f, () => {
    // Overhead auger gallery cleanly seated at y=0.84 + central feed chute into bakery roof
    f.rbox(f.b.m, -0.92, -0.88, 0.92, -0.8, 0.84, 0.055, wc(STEEL_BRIGHT));
    f.rbox(f.b.m, -0.1, -0.84, 0.1, -0.6, 0.82, 0.06, wc(STEEL_FRAME));
    // Supported loading bay awnings + roll-up doors + crates
    for (const ax of [-0.92, 0.92]) {
      f.rbox(f.b.s, ax - 0.26, 0.72, ax + 0.26, 0.92, 0.26, 0.05, wc(TERRACOTTA));
      f.rbox(f.b.m, ax - 0.24, 0.88, ax - 0.21, 0.91, 0.028, 0.232, wc(STEEL_FRAME));
      f.rbox(f.b.m, ax + 0.21, 0.88, ax + 0.24, 0.91, 0.028, 0.232, wc(STEEL_FRAME));
      f.rbox(f.b.s, ax - 0.15, 0.715, ax + 0.15, 0.74, 0.028, 0.2, wc(CONCRETE_DARK)); // bay door
      f.rbox(f.b.s, ax - 0.18, 0.94, ax - 0.04, 1.06, 0.028, 0.08, wc(PLANK_FRESH));
      f.rbox(f.b.s, ax + 0.02, 0.94, ax + 0.16, 1.05, 0.028, 0.06, wc(PLANK_PALE));
    }
    // Warm glazed hearth atrium routed cleanly through f.b.g + dayGlassTint
    f.rbox(
      f.b.g,
      -0.28,
      0.835,
      0.28,
      0.875,
      0.05,
      0.28,
      dayGlassTint(GLASS_OFF, WARM_LIT, litOn && !boarded, 0.15),
      litOn && !boarded ? { e: EMIS_WARM } : undefined
    );
    if (litOn) {
      lampPost(f, -0.62, 1.18, 0.042, 0.15, true);
      lampPost(f, 0.62, 1.18, 0.042, 0.15, true);
      lampPost(f, -1.16, 1.12, 0.028, 0.14, true);
      lampPost(f, 1.16, 1.12, 0.028, 0.14, true);
    }
  });
}

/* ------------------------------------------------------------------------------------------ */
/* 5. Printing Press Works — 3×3 Unique Mega-Factory (Forestry & Paper)                       */
/* ------------------------------------------------------------------------------------------ */
function buildPrintingPressWorksImpl(lot: Lot): void {
  const { f, hu, hv, lit, abandoned, damaged } = lot;
  const litOn = isLitLot(lot);
  const boarded = abandoned || damaged;
  const wc = (c: RGB): RGB => weatherCol(lot, c);
  const seed = lot.tx * 107 + lot.ty * 61;

  pad(f, -hu + 0.04, -hv + 0.04, hu - 0.04, hv - 0.04, wc(LIMESTONE), 0, 0.018);
  f.rbox(f.b.s, -hu + 0.08, -hv + 0.08, hu - 0.08, hv - 0.08, 0.018, 0.01, wc(ASPHALT));

  // Towering Art-Deco limestone editorial press tower (pilasters wrapped on all 4 sides!)
  const tTop = windowedBlock(f, -0.58, -0.28, 0.58, 0.82, 0.028, 5, {
    wall: wc(LIMESTONE),
    trim: wc(CONCRETE_DARK),
    roof: wc(METAL_ROOF),
    lit: litOn ? Math.min(1, lit) : 0,
    boarded,
    parapet: false,
    clutter: false,
  }, seed + 1);
  for (const px of [-0.46, -0.16, 0.16, 0.46]) {
    f.rbox(f.b.s, px - 0.04, 0.81, px + 0.04, 0.865, 0.028, tTop + 0.032, wc(CONCRETE_DARK));
    f.rbox(f.b.s, px - 0.04, -0.325, px + 0.04, -0.27, 0.028, tTop + 0.032, wc(CONCRETE_DARK));
  }
  for (const pz of [-0.14, 0.27, 0.66]) {
    f.rbox(f.b.s, -0.625, pz - 0.04, -0.57, pz + 0.04, 0.028, tTop + 0.032, wc(CONCRETE_DARK));
    f.rbox(f.b.s, 0.57, pz - 0.04, 0.625, pz + 0.04, 0.028, tTop + 0.032, wc(CONCRETE_DARK));
  }
  roofParapet(f, -0.6, -0.3, 0.6, 0.84, tTop, 0.04, 0.05, wc(LIMESTONE));
  // Stepped Deco crown + permanent spire mast (visible even when unpowered!)
  f.rbox(f.b.s, -0.38, -0.06, 0.38, 0.58, tTop + 0.05, 0.23, wc(BRICK_DEEP));
  f.rbox(f.b.s, -0.22, 0.08, 0.22, 0.44, tTop + 0.28, 0.2, wc(LIMESTONE));
  f.cyl(f.b.m, 0, tTop + 0.48, 0.26, 0.028, 0.3, wc(STEEL_BRIGHT), 8, 0.015);
  f.rbox(
    f.b.g,
    -0.16,
    0.436,
    0.16,
    0.456,
    tTop + 0.32,
    0.12,
    dayGlassTint(GLASS_OFF, COOL_LIT, litOn && !boarded, 0.15),
    litOn && !boarded ? { e: EMIS_OFFICE } : undefined
  );
  if (litOn) {
    detail(f, () => {
      f.cyl(f.b.m, 0, tTop + 0.78, 0.26, 0.022, 0.018, wc(BEACON_COLLAR), 6, 0.022);
      f.cyl(f.b.e, 0, tTop + 0.798, 0.26, 0.02, 0.024, BEACON_RED, 6, 0.02, BEACON_RED, AVIATION_BEACON_EMIS);
    });
  }

  // Rear paper-roll warehouse hall with true COOL_LIT sawtooth skylights
  const rTop = windowedBlock(f, -1.26, -1.22, 1.26, -0.44, 0.028, 2, {
    wall: wc(BRICK_MILL),
    trim: wc(LIMESTONE),
    roof: wc(METAL_ROOF),
    lit: litOn ? Math.min(1, lit) : 0,
    boarded,
    parapet: false,
    clutter: false,
  }, seed + 2);
  roofParapet(f, -1.26, -1.22, 1.26, -0.44, rTop, 0.04, 0.05, wc(LIMESTONE));
  sawtoothRoof(f, -1.16, -1.12, 1.16, -0.54, rTop, 4, 0.16, wc(METAL_ROOF), litOn && !boarded, EMIS_OFFICE, COOL_LIT);

  // Mullioned glass editorial rotunda (right) + base curb + framed skybridge
  const rotG = dayGlassTint(GLASS_CYAN, COOL_LIT, litOn && !boarded, 0.15);
  f.cyl(f.b.s, 0.94, 0.028, 0.22, 0.36, 0.06, wc(LIMESTONE), 16, 0.36);
  f.cyl(f.b.g, 0.94, 0.088, 0.22, 0.31, 0.42, rotG, 16, 0.31, undefined, litOn && !boarded ? EMIS_OFFICE : 0);
  f.cyl(f.b.m, 0.94, 0.29, 0.22, 0.322, 0.028, wc(CONCRETE_DARK), 16, 0.322); // spandrel ring
  f.cyl(f.b.s, 0.94, 0.508, 0.22, 0.35, 0.06, wc(LIMESTONE), 16, 0.35);
  f.cyl(f.b.s, 0.94, 0.568, 0.22, 0.26, 0.09, wc(COPPER), 16, 0.12);
  // Framed skybridge
  f.rbox(f.b.s, 0.56, 0.11, 0.74, 0.33, 0.25, 0.03, wc(CONCRETE_DARK));
  f.rbox(f.b.g, 0.56, 0.12, 0.74, 0.32, 0.28, 0.13, rotG, litOn && !boarded ? { e: EMIS_OFFICE } : undefined);
  f.rbox(f.b.s, 0.56, 0.11, 0.74, 0.33, 0.41, 0.03, wc(CONCRETE_DARK));

  // Open column-supported dispatch dock canopy (replaces blank solid concrete bunker!)
  f.rbox(f.b.s, -1.24, -0.06, -0.68, 0.78, 0.028, 0.042, wc(CONCRETE));
  f.rbox(f.b.s, -1.24, -0.06, -0.68, 0.78, 0.32, 0.04, wc(METAL_ROOF));
  for (const [pu, pv] of [[-1.2, 0.0], [-1.2, 0.72], [-0.72, 0.72], [-1.2, 0.36]]) {
    f.rbox(f.b.m, pu - 0.022, pv - 0.022, pu + 0.022, pv + 0.022, 0.07, 0.25, wc(STEEL_FRAME));
  }
  detail(f, () => {
    // Safety-yellow dock bumpers & stacked giant paper rolls on deck
    for (let i = 0; i < 3; i++) {
      f.rbox(f.b.s, -0.695, 0.08 + i * 0.24, -0.665, 0.22 + i * 0.24, 0.07, 0.18, wc(CONCRETE_DARK));
      f.rbox(f.b.s, -0.71, 0.13 + i * 0.24, -0.69, 0.17 + i * 0.24, 0.05, 0.06, wc(SAFETY_YELLOW));
      f.cyl(f.b.s, -0.96, 0.07, 0.16 + i * 0.22, 0.072, 0.15, wc(PAPER_ROLL), 10, 0.072);
    }
    if (litOn) {
      lampPost(f, -1.16, 1.18, 0.028, 0.15, true);
      lampPost(f, 0.0, 1.2, 0.028, 0.15, true);
      lampPost(f, 1.16, 1.18, 0.028, 0.15, true);
    }
  });
}

/* ------------------------------------------------------------------------------------------ */
/* 6. Mega Gigafactory — 3×3 Unique Mega-Factory (Ore, Steel & Electronics, Age III)          */
/* ------------------------------------------------------------------------------------------ */
function buildMegaGigafactoryImpl(lot: Lot): void {
  const { f, hu, hv, abandoned, damaged } = lot;
  const litOn = isLitLot(lot);
  const boarded = abandoned || damaged;
  const wc = (c: RGB): RGB => weatherCol(lot, c);

  pad(f, -hu + 0.04, -hv + 0.04, hu - 0.04, hv - 0.04, wc(GIGA_TRIM), 0, 0.018);
  f.rbox(f.b.s, -hu + 0.08, -hv + 0.08, hu - 0.08, hv - 0.08, 0.018, 0.01, wc(ASPHALT));

  // Main front assembly hall (topY = 0.62)
  const u0 = -1.28, u1 = 1.28, v0 = -1.12, v1 = 0.62;
  const topY = 0.62;
  f.rbox(f.b.s, u0, v0, u1, v1, 0.028, topY - 0.028, wc(GIGA_WHITE));
  f.rbox(f.b.s, u0 - 0.012, v0 - 0.012, u1 + 0.012, v1 + 0.012, 0.028, 0.082, wc(GIGA_SLATE));
  f.rbox(f.b.s, u0 - 0.014, v0 - 0.014, u1 + 0.014, v1 + 0.014, topY - 0.065, 0.085, wc(GIGA_SLATE));
  f.rbox(f.b.s, u0 + 0.06, v0 + 0.06, u1 - 0.06, v1 - 0.06, topY + 0.02, 0.025, wc(GIGA_TRIM));

  // Vertical slate facade pilaster fins breaking up the white walls
  for (const fx of [-1.02, -0.5, 0.0, 0.5, 1.02]) {
    f.rbox(f.b.s, fx - 0.03, v0 - 0.03, fx + 0.03, v0, 0.11, topY - 0.175, wc(GIGA_SLATE));
  }
  for (const fz of [-0.82, -0.32, 0.18]) {
    f.rbox(f.b.s, u0 - 0.03, fz - 0.03, u0, fz + 0.03, 0.11, topY - 0.175, wc(GIGA_SLATE));
    f.rbox(f.b.s, u1, fz - 0.03, u1 + 0.03, fz + 0.03, 0.11, topY - 0.175, wc(GIGA_SLATE));
  }

  // Stepped rear battery/cleanroom penthouse (topY = 0.88) housing twin cooling towers — ZERO clipping with solar!
  f.rbox(f.b.s, -1.16, -1.06, 1.16, -0.52, topY + 0.045, 0.215, wc(GIGA_WHITE));
  f.rbox(f.b.s, -1.18, -1.08, 1.18, -0.5, topY + 0.26, 0.04, wc(GIGA_SLATE));
  f.rbox(f.b.s, -1.08, -0.98, 1.08, -0.58, topY + 0.3, 0.02, wc(GIGA_TRIM));
  for (const cx of [-0.62, 0.62]) {
    f.cyl(f.b.s, cx, topY + 0.32, -0.78, 0.19, 0.04, wc(CONCRETE_DARK), 12, 0.19); // flanged curb
    f.cyl(f.b.m, cx, topY + 0.36, -0.78, 0.165, 0.26, wc(GIGA_WHITE), 12, 0.145);
    f.cyl(f.b.m, cx, topY + 0.62, -0.78, 0.12, 0.04, wc(GIGA_SLATE), 12, 0.12);
  }
  // Slender permanent exhaust/telemetry mast reaching ~1.40u for skyline hero silhouette
  f.cyl(f.b.m, 1.0, topY + 0.32, -0.92, 0.032, 0.44, wc(STEEL_BRIGHT), 8, 0.018);
  if (litOn) {
    detail(f, () => {
      f.cyl(f.b.m, 1.0, topY + 0.76, -0.92, 0.022, 0.018, wc(BEACON_COLLAR), 6, 0.022);
      f.cyl(f.b.e, 1.0, topY + 0.778, -0.92, 0.018, 0.022, BEACON_RED, 6, 0.018, BEACON_RED, AVIATION_BEACON_EMIS);
    });
  }

  // 3-row framed solar panel arrays strictly in front of the penthouse (v >= -0.44) — wrapped in detail()!
  detail(f, () => {
    const panelY = topY + 0.068;
    for (let row = 0; row < 3; row++) {
      const pv0 = -0.42 + row * 0.32;
      const pv1 = pv0 + 0.22;
      for (let col = 0; col < 5; col++) {
        const pu0 = u0 + 0.14 + col * 0.46;
        const pu1 = pu0 + 0.4;
        f.rbox(f.b.m, pu0, pv0 + 0.015, pu1, pv1 - 0.015, topY + 0.045, 0.023, wc(STEEL_FRAME));
        f.rbox(f.b.g, pu0 + 0.015, pv0 + 0.01, pu1 - 0.015, pv1 - 0.01, panelY, 0.02, wc(SOLAR_BLUE));
      }
    }
    // Central roof maintenance catwalk
    f.rbox(f.b.m, -1.16, -0.16, 1.16, -0.12, topY + 0.048, 0.018, wc(STEEL_BRIGHT));
  });
  // Clean 3-strip farOnly replacement (zero stipple/overlap at wide zoom!)
  farOnly(f, () => {
    for (let row = 0; row < 3; row++) {
      const pv0 = -0.42 + row * 0.32;
      f.rbox(f.b.s, u0 + 0.14, pv0 + 0.01, u1 - 0.14, pv0 + 0.21, topY + 0.048, 0.036, wc(SOLAR_BLUE));
    }
  });

  // Glazed front robotic assembly atrium flush with mullion bays + crisp cantilevered canopy
  const aU0 = -0.82, aU1 = 0.82, aV0 = v1, aV1 = 0.96;
  const gCol = dayGlassTint(GLASS_OFF, COOL_LIT, litOn && !boarded, 0.15);
  const gEmis = litOn && !boarded ? EMIS_OFFICE : 0;
  f.rbox(f.b.s, aU0 - 0.04, aV0, aU1 + 0.04, aV1, 0.028, 0.562, wc(GIGA_SLATE));
  // 5 mullioned front glass bays + corner returns for rot0/rot1
  for (let b = 0; b < 5; b++) {
    const bu0 = aU0 + 0.04 + b * 0.31;
    const bu1 = bu0 + 0.27;
    f.rbox(f.b.g, bu0, aV1 - 0.01, bu1, aV1 + 0.02, 0.09, 0.42, gCol, { e: gEmis });
  }
  f.rbox(f.b.g, aU0 - 0.055, aV0 + 0.04, aU0 - 0.035, aV1 - 0.04, 0.09, 0.42, gCol, { e: gEmis });
  f.rbox(f.b.g, aU1 + 0.035, aV0 + 0.04, aU1 + 0.055, aV1 - 0.04, 0.09, 0.42, gCol, { e: gEmis });
  // Crisp cantilevered canopy + steady architectural soffit light trim at night
  f.rbox(f.b.s, aU0 - 0.12, aV0 - 0.02, aU1 + 0.12, aV1 + 0.12, 0.59, 0.07, wc(GIGA_WHITE));
  if (litOn && !boarded) {
    f.rbox(f.b.e, aU0 - 0.08, aV1 + 0.04, aU1 + 0.08, aV1 + 0.1, 0.576, 0.014, SOFFIT_GLOW, { e: EMIS_ACCENT });
  }

  // Mullioned side office glass panes (routed in f.b.g + dayGlassTint)
  for (let p = 0; p < 4; p++) {
    const zv0 = -0.9 + p * 0.36;
    const zv1 = zv0 + 0.26;
    f.rbox(f.b.g, u0 - 0.014, zv0, u0 + 0.008, zv1, 0.24, 0.22, gCol, { e: gEmis });
    f.rbox(f.b.g, u1 - 0.008, zv0, u1 + 0.014, zv1, 0.24, 0.22, gCol, { e: gEmis });
  }

  // Detailed EVs with stepped cabins + charger bollards on dispatch apron
  detail(f, () => {
    for (let i = 0; i < 6; i++) {
      const ex = -1.04 + i * 0.415;
      const bodyCol = wc(i % 2 === 0 ? EV_WHITE : EV_BLUE);
      f.rbox(f.b.s, ex - 0.075, 1.08, ex + 0.075, 1.24, 0.028, 0.036, bodyCol);
      f.rbox(f.b.s, ex - 0.055, 1.11, ex + 0.055, 1.2, 0.064, 0.03, wc(GLASS_OFF));
      f.rbox(f.b.m, ex + 0.11, 1.14, ex + 0.135, 1.165, 0.028, 0.075, wc(GIGA_SLATE)); // EV charger bollard
    }
    if (litOn) {
      lampPost(f, -1.16, 1.2, 0.028, 0.15, true);
      lampPost(f, 0.0, 1.22, 0.028, 0.15, true);
      lampPost(f, 1.16, 1.2, 0.028, 0.15, true);
    }
  });
}

export const MODULAR_INDUSTRY_BUILDERS: Record<ModularIndustryStructureType, (lot: Lot) => void> = {
  sawmill: keepColours(buildSawmillImpl),
  paper_mill: keepColours(buildPaperMillImpl),
  ore_extractor: keepColours(buildOreExtractorImpl),
  grand_bakery: keepColours(buildGrandBakeryImpl),
  printing_press_works: keepColours(buildPrintingPressWorksImpl),
  mega_gigafactory: keepColours(buildMegaGigafactoryImpl),
};
