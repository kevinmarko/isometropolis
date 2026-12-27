/**
 * Industrial Architecture Expansion Catalog II (40 distinct 3D industrial buildings).
 *
 * Covers workshops, craft mills & trades (12), food, beverage & textile plants (10),
 * warehouses, freight & logistics (9), and high-tech, auto, pharma & heavy manufacturing (9).
 *
 * Art-direction & renderer invariants (Art Director audited):
 *   - Merged vertex-color batches only (`f.b.s`, `f.b.g`, `f.b.m`, `f.b.e`); zero `THREE.Mesh`, zero `Math.random()`.
 *   - Strict lot bounds (`[-hu + 0.02, hu - 0.02]` × `[-hv + 0.02, hv - 0.02]`, `0 <= y < 2.75`), clean across 1x1..2x2+ lots.
 *   - Zero coplanar face overlaps (`COPLANAR_STRICT = 2e-5`); distinct Y stacking >= 0.004; `clutter: false`.
 *   - Strict dark-lot zero-emissive (`activeLit = boarded ? 0 : lot.lit`); every building glows when powered.
 *   - Sleek daytime glass in `f.b.g` via `dayGlassTint(base, WARM_LIT|COOL_LIT, on, 0.15)` with exact
 *     `0.14–0.225` office/industrial schedule (`office: true`); opaque roof caps on all vertical glazed boxes.
 *   - Cool cyan/emerald LED strips & beacons use self-colored `e = 3.88` with lifted unlit housings (`>= #485460`);
 *     warm amber/furnace beacons use `e = 2.90`.
 *   - Dark doors/steel/charcoal lifted `>= #464e58` with crisp contrast trim; 5th-facade rooftops articulated.
 *   - Non-empty `detail()` props on every building with primary height preserved outside `detail()`.
 */
import { rgb, shade, type RGB } from '../geoKit.ts';
import {
  FLOOR_H,
  barrelRibU,
  barrelRibV,
  car,
  cargoCrates,
  chimneyStack,
  container,
  detail,
  fence,
  gambrelRoof,
  hash01,
  hvac,
  lampPost,
  pad,
  parapet,
  pitchedRoof,
  waterTank,
  weatherCol,
  windowRows,
  windowedBlock,
  windowsAround,
  type Lot,
} from './kit.ts';
import { archFace } from './heroKit.ts';
import {
  lorry,
  propBollards,
  propCart,
  propForklift,
  propHoop,
  propLadder,
  propPallet,
  propRail,
  propStripes,
  propValve,
  propVent,
  roofStrips,
  yardDress,
  yardPaint,
} from './industrial.ts';
import { dayGlassTint, emitStrut, COOL_LIT, WARM_LIT } from './world/shared.ts';
import type { ComIndVariantEntry } from './commercialIndustrialVariants.ts';
import { dressed } from './realWorld/wallDressing.ts';

interface ICtx {
  lot: Lot;
  f: Lot['f'];
  hu: number;
  hv: number;
  boarded: boolean;
  activeLit: number;
  wc: (c: RGB) => RGB;
  seed: number;
  rr: (k: number) => number;
}

const Y0 = 0.008;
const FURNACE_GLOW = rgb('#ff9e44');
const SAFETY_AMBER = rgb('#ffd466');
const CLEAN_CYAN = rgb('#a4e6ff');
const BIO_EMERALD = rgb('#7cf2d0');
const IND_GLASS = rgb('#527488');
const UNLIT_HOUSING = rgb('#4e5a66');
const DOOR_STEEL = rgb('#4a5460');

function mkCtx(lot: Lot, prime: number): ICtx {
  const boarded = lot.abandoned || lot.damaged || lot.scorched;
  const seed = lot.tx * prime + lot.ty * 53;
  return {
    lot,
    f: lot.f,
    hu: lot.hu,
    hv: lot.hv,
    boarded,
    activeLit: boarded ? 0 : lot.lit,
    wc: (c: RGB) => weatherCol(lot, c),
    seed,
    rr: (k: number) => hash01(seed + k * 29, k * 37 + 13, 607),
  };
}

/** Steady industrial beacon light (self-colored 3.88 for cool cyan/emerald, 2.90 for warm amber; lifted metal when unlit). */
function indBeacon(f: Lot['f'], u: number, v: number, y: number, col: RGB, lit: number): void {
  if (lit > 0) {
    const e = col === CLEAN_CYAN || col === BIO_EMERALD ? 3.88 : 2.9;
    f.box(f.b.e, u, y, v, 0.024, 0.018, 0.024, col, { e });
  } else {
    f.box(f.b.s, u, y, v, 0.024, 0.018, 0.024, UNLIT_HOUSING);
  }
}

/** Horizontal architectural LED/sign strip along +v facade (3.88 for cool cyan/emerald, 2.90 for amber; lifted metal when unlit). */
function ledStripV(
  f: Lot['f'],
  u0: number,
  u1: number,
  vFace: number,
  y: number,
  h: number,
  col: RGB,
  lit: number
): void {
  if (lit > 0) {
    const e = col === CLEAN_CYAN || col === BIO_EMERALD ? 3.88 : 2.9;
    f.rbox(f.b.e, u0, vFace + 0.004, u1, vFace + 0.016, y, h, col, { e });
  } else {
    f.rbox(f.b.s, u0, vFace + 0.004, u1, vFace + 0.016, y, h, UNLIT_HOUSING);
  }
}

/** Night-lit pitched glass skylight prism along U (uses sloped quads in f.b.g, never prismU(f.b.g)) with metal ridge bar. */
function litSkylightPrismU(
  f: Lot['f'],
  u0: number,
  u1: number,
  v0: number,
  v1: number,
  y: number,
  rise: number,
  glassCol: RGB,
  frameCol: RGB,
  e: number
): void {
  const vm = (v0 + v1) * 0.5;
  const ry = y + rise;
  f.quad(f.b.g, [u0, y, v1], [u1, y, v1], [u1, ry, vm], [u0, ry, vm], glassCol, e);
  f.quad(f.b.g, [u1, y, v0], [u0, y, v0], [u0, ry, vm], [u1, ry, vm], shade(glassCol, 0.92), e);
  f.tri(f.b.s, [u0, y, v0], [u0, y, v1], [u0, ry, vm], frameCol);
  f.tri(f.b.s, [u1, y, v1], [u1, y, v0], [u1, ry, vm], frameCol);
  f.rbox(f.b.m, u0 - 0.004, vm - 0.007, u1 + 0.004, vm + 0.007, ry + 0.002, 0.01, frameCol);
}

/** Multi-bay north-light sawtooth roof with sloped opaque backs and night-lit glazed +v faces. */
function litSawtoothU(
  f: Lot['f'],
  u0: number,
  u1: number,
  v0: number,
  v1: number,
  y: number,
  n: number,
  rise: number,
  roofCol: RGB,
  glassCol: RGB,
  e: number
): void {
  const dv = (v1 - v0) / n;
  const endCol = shade(roofCol, 0.86);
  for (let i = 0; i < n; i++) {
    const va = v0 + i * dv + 0.002;
    const vb = v0 + (i + 1) * dv - 0.002;
    const c = shade(roofCol, i % 2 === 0 ? 1.0 : 0.94);
    f.quad(f.b.s, [u1, y, va], [u0, y, va], [u0, y + rise, vb], [u1, y + rise, vb], c);
    f.face(f.b.g, (u0 + u1) * 0.5, vb, 0, 1, -(u1 - u0) * 0.48, (u1 - u0) * 0.48, y + 0.003, y + rise - 0.003, glassCol, e, 0.002);
    f.tri(f.b.s, [u1, y, vb], [u1, y, va], [u1, y + rise, vb], endCol);
    f.tri(f.b.s, [u0, y, va], [u0, y, vb], [u0, y + rise, vb], endCol);
  }
}

/** Framed industrial bay door on +v facade with contrasting surround, lifted steel leaf & overhead lintel hood. */
function bayDoorV(
  f: Lot['f'],
  cu: number,
  vFace: number,
  halfW: number,
  y0: number,
  y1: number,
  doorCol: RGB,
  trimCol: RGB
): void {
  f.face(f.b.s, cu, vFace, 0, 1, -halfW - 0.012, halfW + 0.012, y0, y1 + 0.008, trimCol, 0, 0.004);
  f.face(f.b.s, cu, vFace, 0, 1, -halfW, halfW, y0 + 0.002, y1, doorCol, 0, 0.008);
  f.rbox(f.b.m, cu - halfW - 0.014, vFace + 0.004, cu + halfW + 0.014, vFace + 0.022, y1 + 0.01, 0.012, trimCol);
}

/** Solid masonry chimney core (outside detail for LOD height) topped by corbelled detail stack & optional plume. */
function masonryChimney(
  f: Lot['f'],
  u: number,
  v: number,
  y: number,
  coreH: number,
  col: RGB,
  w: number,
  smoky: boolean
): void {
  f.box(f.b.s, u, y, v, w, coreH, w, col, { top: shade(col, 0.85) });
  chimneyStack(f, u, v, y + coreH + 0.004, 0.03, shade(col, 0.94), w * 0.86, smoky);
}

// ============================================================================
// GROUP A: WORKSHOPS, CRAFT MILLS & TRADES (12)
// ============================================================================

/** 1. Stone Waterwheel Grist Workshop: fieldstone millhouse, stone millrace flume & spoked overshot waterwheel. */
export function buildStoneWaterwheelGristMill(lot: Lot): void {
  const { f, hu, hv, boarded, activeLit, wc, seed } = mkCtx(lot, 809);
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#8c8578')), 0, Y0);
  yardDress(lot);
  const stone = wc(rgb('#9e9788'));
  const timber = wc(rgb('#78563a'));
  const roof = wc(rgb('#90563a'));
  const waterCol = wc(rgb('#487c8e'));

  // Main 2-story fieldstone grist millhouse
  const u0 = -hu * 0.42, u1 = hu * 0.84, v0 = -hv * 0.78, v1 = hv * 0.34;
  const topY = windowedBlock(f, u0, v0, u1, v1, Y0, 2, {
    wall: stone, trim: timber, roof, lit: activeLit, boarded, parapet: false, clutter: false, office: true,
  }, seed);
  pitchedRoof(f, u0, v0, u1, v1, topY, 0.095, roof, { kind: 'gable', overhang: 0.018, trim: timber, gableWall: stone });

  // Grain-sack hoist dormer projecting on +v upper story
  const dU = (u0 + u1) * 0.5;
  f.rbox(f.b.s, dU - 0.07, v1 + 0.004, dU + 0.07, v1 + 0.06, Y0 + FLOOR_H * 1.15, 0.07, timber);
  f.rbox(f.b.s, dU - 0.01, v1 + 0.062, dU + 0.01, v1 + 0.11, Y0 + FLOOR_H * 1.55, 0.012, shade(timber, 0.85));

  // Stone millrace flume channel + water along -u side
  const flU0 = -hu * 0.84, flU1 = u0 - 0.03;
  f.rbox(f.b.s, flU0, v0, flU1, hv * 0.68, Y0, 0.026, shade(stone, 0.86));
  f.rbox(f.b.g, flU0 + 0.016, v0 + 0.016, flU1 - 0.016, hv * 0.66, Y0 + 0.028, 0.01, waterCol);

  // Overshot timber waterwheel mounted beside -u wall (hub + spokes + rim paddles)
  const wU = (flU0 + flU1) * 0.5;
  const wV = -hv * 0.22;
  const wY = Y0 + 0.136;
  const wR = Math.min(0.09, (v1 - v0) * 0.21);
  f.hcylU(f.b.s, wU - 0.026, wU + 0.026, wV, wY, 0.026, timber, 8);
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    const sV = wV + Math.cos(a) * 0.024;
    const sY = wY + Math.sin(a) * 0.024;
    const pV = wV + Math.cos(a) * wR;
    const pY = wY + Math.sin(a) * wR;
    emitStrut(f, f.b.s, [wU, sY, sV], [wU, pY, pV], 0.006, timber);
    f.box(f.b.s, wU, pY - 0.008, pV, 0.048, 0.016, 0.016, shade(timber, 0.82));
  }
  // Elevated wooden feed launder trough feeding top of wheel
  f.rbox(f.b.s, wU - 0.024, v0 + 0.02, wU + 0.024, wV - 0.01, wY + wR + 0.01, 0.02, timber);
  f.box(f.b.s, wU, Y0 + 0.03, v0 + 0.05, 0.026, wY + wR - 0.02, 0.026, stone);

  masonryChimney(f, u1 - 0.07, v0 + 0.07, topY + 0.01, 0.11, stone, 0.042, !boarded && activeLit > 0);
  indBeacon(f, dU, v1 + 0.02, Y0 + FLOOR_H * 0.92, SAFETY_AMBER, activeLit);

  detail(f, () => {
    // Stacked flour sacks & timber handcart in forecourt
    propPallet(f, u0 + 0.09, hv * 0.62, Y0, wc(rgb('#e0d2b2')), 2);
    if (!boarded) {
      propCart(f, hu * 0.42, hv * 0.64, Y0, timber, wc(rgb('#dcd0b4')));
      lampPost(f, -hu * 0.2, hv * 0.72, Y0, 0.09, activeLit > 0);
    }
  });
}

/** 2. Timber Cooperage & Barrel Works: half-timbered gambrel barrel hall, stave-drying lean-to & hooped oak casks. */
export function buildTimberCooperageWorks(lot: Lot): void {
  const { f, hu, hv, boarded, activeLit, wc, seed } = mkCtx(lot, 811);
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#8c8070')), 0, Y0);
  yardDress(lot);
  const oak = wc(rgb('#8c623c'));
  const plaster = wc(rgb('#dfd4be'));
  const roof = wc(rgb('#7e4a36'));
  const iron = wc(rgb('#4d5660'));

  // Main timber-framed cooperage hall with gambrel roof
  const u0 = -hu * 0.86, u1 = hu * 0.34, v0 = -hv * 0.76, v1 = hv * 0.28;
  const h = FLOOR_H * 1.85;
  f.rbox(f.b.s, u0, v0, u1, v1, Y0, h, plaster);
  f.rbox(f.b.s, u0 - 0.006, v0 - 0.006, u1 + 0.006, v1 + 0.006, Y0 + FLOOR_H * 0.74, 0.014, oak);
  windowRows(f, u0, v0, u1, v1, 0, [Y0 + FLOOR_H * 1.12], seed, { lit: activeLit, winH: 0.04, office: true });
  windowRows(f, u0, v0, u1, v1, 2, [Y0 + FLOOR_H * 1.12], seed + 5, { lit: activeLit, winH: 0.04, office: true });
  windowRows(f, u0, v0, u1, v1, 3, [Y0 + FLOOR_H * 1.12], seed + 9, { lit: activeLit, winH: 0.04, office: true });
  const roofTop = gambrelRoof(f, u0, v0, u1, v1, Y0 + h + 0.004, 0.125, roof, oak, 0.018);

  // Raised ridge louver vent cupola along gambrel ridge
  const um = (u0 + u1) * 0.5, vm = (v0 + v1) * 0.5;
  f.rbox(f.b.s, um - (u1 - u0) * 0.26, vm - 0.036, um + (u1 - u0) * 0.26, vm + 0.036, roofTop - 0.008, 0.04, oak);
  f.rbox(f.b.s, um - (u1 - u0) * 0.28, vm - 0.044, um + (u1 - u0) * 0.28, vm + 0.044, roofTop + 0.034, 0.012, roof);

  // Wide timber cooperage door on +v
  bayDoorV(f, um, v1, Math.min(0.11, (u1 - u0) * 0.24), Y0 + 0.002, Y0 + FLOOR_H * 0.85, DOOR_STEEL, oak);

  // Open timber stave-drying lean-to canopy on +u flank
  const lU0 = u1 + 0.03, lU1 = hu * 0.84;
  for (const pv of [v0 + 0.04, v1 - 0.04]) {
    f.box(f.b.s, lU0 + 0.014, Y0, pv, 0.018, FLOOR_H * 1.15, 0.018, oak);
    f.box(f.b.s, lU1 - 0.014, Y0, pv, 0.018, FLOOR_H * 0.9, 0.018, oak);
  }
  f.quad(f.b.s, [lU0, Y0 + FLOOR_H * 1.18, v1], [lU1, Y0 + FLOOR_H * 0.92, v1], [lU1, Y0 + FLOOR_H * 0.92, v0], [lU0, Y0 + FLOOR_H * 1.18, v0], roof);
  // Stave lumber rack under canopy
  f.rbox(f.b.s, lU0 + 0.03, v0 + 0.06, lU1 - 0.03, v1 - 0.06, Y0 + 0.002, 0.048, wc(rgb('#b88952')));

  indBeacon(f, um, v1 + 0.02, Y0 + h - 0.025, SAFETY_AMBER, activeLit);

  detail(f, () => {
    // Hooped oak casks & horizontal wine barrels in front yard
    const bv = hv * 0.6;
    for (const bu of [-hu * 0.56, -hu * 0.32, -hu * 0.08]) {
      f.cyl(f.b.s, bu, Y0, bv, 0.034, 0.058, oak, 8, 0.034, shade(oak, 1.18));
      propHoop(f, bu, bv, Y0 + 0.014, 0.036, 0.007, iron, 8);
      propHoop(f, bu, bv, Y0 + 0.04, 0.036, 0.007, iron, 8);
    }
    f.hcylU(f.b.s, hu * 0.14, hu * 0.44, bv, Y0 + 0.032, 0.028, shade(oak, 0.92), 8);
    if (!boarded) propCart(f, hu * 0.62, hv * 0.68, Y0, oak, wc(rgb('#c49860')));
  });
}

/** 3. Brick Bell & Bronze Foundry: arched red-brick casting hall, glowing brick cupola & timber bell-testing belfry. */
export function buildBrickBellBronzeFoundry(lot: Lot): void {
  const { f, hu, hv, boarded, activeLit, wc, seed } = mkCtx(lot, 821);
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#726c66')), 0, Y0);
  yardDress(lot);
  const brick = wc(rgb('#9b4636'));
  const trim = wc(rgb('#d2c4ac'));
  const roof = wc(rgb('#5c8270'));
  const bronze = wc(rgb('#b68b46'));

  // Main red-brick casting hall
  const u0 = -hu * 0.86, u1 = hu * 0.32, v0 = -hv * 0.78, v1 = hv * 0.28;
  const h = FLOOR_H * 2.1;
  f.rbox(f.b.s, u0, v0, u1, v1, Y0, h, brick);
  pitchedRoof(f, u0, v0, u1, v1, Y0 + h + 0.004, 0.105, roof, { kind: 'gable', overhang: 0.018, trim, gableWall: brick });
  windowsAround(f, u0, v0, u1, v1, [Y0 + FLOOR_H * 1.12], seed, { lit: activeLit, winH: 0.044, office: true }, [1, 2, 3]);

  // Twin tall arched casting-bay windows on +v facade
  const winGlass = dayGlassTint(wc(IND_GLASS), WARM_LIT, activeLit > 0, 0.15);
  const winE = activeLit > 0 ? 0.2 : 0;
  const um = (u0 + u1) * 0.5;
  const span = u1 - u0;
  for (const sgn of [-1, 1]) {
    archFace(f, f.b.g, um, v1, 0, 1, sgn * span * 0.24, Math.min(0.055, span * 0.14), Y0 + 0.02, Y0 + h * 0.68, winGlass, winE, 0.005);
  }

  // Conical brick reverberatory cupola furnace on +u flank
  const cU = hu * 0.62, cV = -hv * 0.34;
  f.cyl(f.b.s, cU, Y0, cV, 0.125, 0.18, brick, 10, 0.088);
  f.cyl(f.b.s, cU, Y0 + 0.184, cV, 0.086, 0.17, shade(brick, 0.9), 10, 0.048);
  propHoop(f, cU, cV, Y0 + 0.09, 0.11, 0.01, wc(rgb('#4c525a')), 10);
  propHoop(f, cU, cV, Y0 + 0.24, 0.076, 0.01, wc(rgb('#4c525a')), 10);
  if (activeLit > 0) {
    f.cyl(f.b.e, cU, Y0 + 0.358, cV, 0.04, 0.016, FURNACE_GLOW, 8, 0.04, FURNACE_GLOW, 2.9);
  } else {
    f.cyl(f.b.s, cU, Y0 + 0.358, cV, 0.04, 0.016, UNLIT_HOUSING, 8);
  }

  // Signature freestanding timber bell-test frame with hanging cast-bronze bell in +v yard
  const bU = hu * 0.42, bV = hv * 0.6;
  const frameH = 0.16;
  f.box(f.b.s, bU - 0.07, Y0, bV, 0.016, frameH, 0.016, wc(rgb('#6e4e34')));
  f.box(f.b.s, bU + 0.07, Y0, bV, 0.016, frameH, 0.016, wc(rgb('#6e4e34')));
  f.rbox(f.b.s, bU - 0.082, bV - 0.012, bU + 0.082, bV + 0.012, Y0 + frameH + 0.002, 0.016, wc(rgb('#6e4e34')));
  // Cast-bronze bell body (flared frustum + crown)
  f.cyl(f.b.m, bU, Y0 + 0.045, bV, 0.046, 0.075, bronze, 10, 0.022);
  f.dome(f.b.m, bU, Y0 + 0.122, bV, 0.022, shade(bronze, 1.08), 8, 3, 0.8);

  indBeacon(f, um, v1 + 0.02, Y0 + h - 0.022, SAFETY_AMBER, activeLit);

  detail(f, () => {
    // Bronze ingot stacks & foundry crates
    cargoCrates(f, -hu * 0.54, hv * 0.62, Y0, seed, { scale: 0.82 });
    f.rbox(f.b.m, -hu * 0.18, hv * 0.56, hu * 0.06, hv * 0.72, Y0, 0.024, bronze);
    if (!boarded) lampPost(f, -hu * 0.72, hv * 0.72, Y0, 0.09, activeLit > 0);
  });
}

/** 4. Saddle & Leather Tannery Shed: louvered timber drying loft, hipped slate roof & sunken stone bark-tanning vats. */
export function buildLeatherTanneryShed(lot: Lot): void {
  const { f, hu, hv, boarded, activeLit, wc, seed } = mkCtx(lot, 823);
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#867e70')), 0, Y0);
  yardDress(lot);
  const stone = wc(rgb('#8f887a'));
  const timber = wc(rgb('#7e5a3e'));
  const slat = wc(rgb('#9b744f'));
  const roof = wc(rgb('#8a5c3c'));
  const tanLiquor = wc(rgb('#8c562c'));

  // Two-tier tannery: stone ground workroom + overhanging louvered timber drying loft
  const u0 = -hu * 0.86, u1 = hu * 0.24, v0 = -hv * 0.78, v1 = hv * 0.36;
  const h1 = FLOOR_H * 1.05;
  const h2 = FLOOR_H * 1.05;
  f.rbox(f.b.s, u0, v0, u1, v1, Y0, h1, stone);
  windowRows(f, u0, v0, u1, v1, 0, [Y0 + 0.032], seed, { lit: activeLit, winH: 0.04, office: true });
  windowRows(f, u0, v0, u1, v1, 3, [Y0 + 0.032], seed + 7, { lit: activeLit, winH: 0.04, office: true });

  const y2 = Y0 + h1 + 0.004;
  f.rbox(f.b.s, u0 - 0.014, v0 - 0.014, u1 + 0.014, v1 + 0.014, y2, h2, timber);
  // Horizontal drying-loft louver bands on +v and +u walls
  for (let i = 0; i < 3; i++) {
    const ly = y2 + 0.018 + i * 0.028;
    f.rbox(f.b.s, u0 - 0.004, v1 + 0.016, u1 + 0.004, v1 + 0.026, ly, 0.012, slat);
    f.rbox(f.b.s, u1 + 0.016, v0 + 0.02, u1 + 0.026, v1 - 0.02, ly, 0.012, slat);
  }
  const roofTop = pitchedRoof(f, u0 - 0.014, v0 - 0.014, u1 + 0.014, v1 + 0.014, y2 + h2 + 0.004, 0.095, roof, {
    kind: 'hip', overhang: 0.02, trim: timber,
  });
  // Vent cupola atop hip ridge
  const um = (u0 + u1) * 0.5, vm = (v0 + v1) * 0.5;
  f.box(f.b.s, um, roofTop - 0.006, vm, 0.08, 0.042, 0.08, timber);
  f.hip(f.b.s, um, roofTop + 0.038, vm, 0.098, 0.098, 0.028, roof);

  // Row of 3 stone bark-tanning vats filled with rich amber tannin liquor in +u yard
  const vatU0 = hu * 0.38, vatU1 = hu * 0.84;
  for (let i = 0; i < 3; i++) {
    const vc = -hv * 0.54 + i * (hv * 0.44);
    f.rbox(f.b.s, vatU0, vc - hv * 0.15, vatU1, vc + hv * 0.15, Y0, 0.044, stone);
    f.rbox(f.b.g, vatU0 + 0.018, vc - hv * 0.11, vatU1 - 0.018, vc + hv * 0.11, Y0 + 0.046, 0.008, tanLiquor);
  }

  indBeacon(f, um, v1 + 0.026, y2 - 0.02, SAFETY_AMBER, activeLit);

  detail(f, () => {
    // Timber leather hide-drying racks in forecourt + handcart
    for (const ru of [-hu * 0.54, -hu * 0.18]) {
      f.box(f.b.s, ru - 0.05, Y0, hv * 0.66, 0.012, 0.072, 0.012, timber);
      f.box(f.b.s, ru + 0.05, Y0, hv * 0.66, 0.012, 0.072, 0.012, timber);
      f.rbox(f.b.s, ru - 0.042, hv * 0.652, ru + 0.042, hv * 0.668, Y0 + 0.024, 0.044, wc(rgb('#a4683c')));
    }
    if (!boarded) propCart(f, hu * 0.44, hv * 0.72, Y0, timber, wc(rgb('#9c6236')));
  });
}

/** 5. Watchmaker & Precision Instrument Works: sandstone-brick Victorian atelier, glazed attic bench gallery & copper turret clock. */
export function buildWatchmakerInstrumentWorks(lot: Lot): void {
  const { f, hu, hv, boarded, activeLit, wc, seed } = mkCtx(lot, 827);
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#908b82')), 0, Y0);
  yardDress(lot);
  const brick = wc(rgb('#a85e4a'));
  const cream = wc(rgb('#dfd5c0'));
  const copper = wc(rgb('#589482'));
  const slate = wc(rgb('#4d5560'));

  // 2-story brick & sandstone instrument workshop (clean ground front for arched portal)
  const u0 = -hu * 0.84, u1 = hu * 0.84, v0 = -hv * 0.74, v1 = hv * 0.34;
  const h = FLOOR_H * 2.05;
  f.rbox(f.b.s, u0, v0, u1, v1, Y0, h, brick, { top: slate });
  f.rbox(f.b.s, u0 - 0.006, v0 - 0.006, u1 + 0.006, v1 + 0.006, Y0 + FLOOR_H * 0.96, 0.014, cream);
  windowsAround(f, u0, v0, u1, v1, [Y0 + FLOOR_H * 1.2], seed, { lit: activeLit, winH: 0.044, office: true }, [0, 1, 2, 3]);
  windowsAround(f, u0, v0, u1, v1, [Y0 + FLOOR_H * 0.25], seed + 5, { lit: activeLit, winH: 0.044, office: true }, [1, 2, 3]);
  const topY = Y0 + h;

  // Continuous glazed watchmaker's north-light attic bench gallery + opaque mansard roof cap
  const gY = topY + 0.004;
  const gH = FLOOR_H * 0.85;
  const glassCol = dayGlassTint(wc(IND_GLASS), WARM_LIT, activeLit > 0, 0.15);
  f.rbox(f.b.g, u0 + 0.04, v0 + 0.04, u1 - 0.04, v1 - 0.04, gY, gH, glassCol, { e: activeLit > 0 ? 0.21 : 0 });
  // Corner stone piers clear of glass top/bottom
  for (const [pu, pv] of [[u0 + 0.04, v0 + 0.04], [u1 - 0.04, v0 + 0.04], [u0 + 0.04, v1 - 0.04], [u1 - 0.04, v1 - 0.04]]) {
    f.box(f.b.s, pu, gY + 0.002, pv, 0.032, gH - 0.004, 0.032, cream);
  }
  const capY = gY + gH + 0.004;
  f.rbox(f.b.s, u0 + 0.02, v0 + 0.02, u1 - 0.02, v1 - 0.02, capY, 0.018, cream);
  pitchedRoof(f, u0 + 0.04, v0 + 0.04, u1 - 0.04, v1 - 0.04, capY + 0.022, 0.072, slate, { kind: 'hip', overhang: 0.016, trim: cream });

  // Central gilded turret clock-cupola on front roof edge
  const cV = v1 - 0.1;
  const tBase = capY + 0.022;
  f.box(f.b.s, 0, tBase, cV, 0.13, 0.12, 0.13, cream);
  f.dome(f.b.m, 0, tBase + 0.124, cV, 0.068, copper, 10, 4, 0.9);
  f.cyl(f.b.m, 0, tBase + 0.188, cV, 0.008, 0.042, wc(rgb('#d6a84c')), 6, 0.002);
  // Illuminated clock dial face on +v of turret
  if (activeLit > 0) {
    f.face(f.b.e, 0, cV + 0.065, 0, 1, -0.04, 0.04, tBase + 0.025, tBase + 0.105, SAFETY_AMBER, 2.9, 0.004);
  } else {
    f.face(f.b.s, 0, cV + 0.065, 0, 1, -0.04, 0.04, tBase + 0.025, tBase + 0.105, wc(rgb('#e6dfc8')), 0, 0.004);
  }

  // Arched brass-framed entry portal on +v
  archFace(f, f.b.s, 0, v1, 0, 1, 0, 0.072, Y0 + 0.004, Y0 + FLOOR_H * 0.9, cream, 0, 0.004);
  archFace(f, f.b.s, 0, v1, 0, 1, 0, 0.056, Y0 + 0.004, Y0 + FLOOR_H * 0.82, DOOR_STEEL, 0, 0.008);

  detail(f, () => {
    cargoCrates(f, -hu * 0.56, hv * 0.64, Y0, seed, { scale: 0.78 });
    if (!boarded) {
      lampPost(f, -hu * 0.28, hv * 0.64, Y0, 0.095, activeLit > 0);
      lampPost(f, hu * 0.28, hv * 0.64, Y0, 0.095, activeLit > 0);
      if (lot.era >= 4) car(f, hu * 0.52, hv * 0.66, true, wc(rgb('#3c5c6e')), Y0);
      else propCart(f, hu * 0.52, hv * 0.66, Y0, wc(rgb('#7e5a3c')), cream);
    }
  });
}

/** 6. Sailmaker & Rope-Walk Loft: long weathered-cedar maritime loft, gambrel roof, hoist jib & coiled hawser reels. */
export function buildSailmakerRopeWalkLoft(lot: Lot): void {
  const { f, hu, hv, boarded, activeLit, wc, seed } = mkCtx(lot, 829);
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#8c887d')), 0, Y0);
  yardDress(lot);
  const cedar = wc(rgb('#8c7862'));
  const white = wc(rgb('#e4ded0'));
  const roof = wc(rgb('#4c7a8c'));
  const ropeCol = wc(rgb('#c8a870'));

  // Long narrow rope-walk & sail loft running full width -u..+u
  const u0 = -hu * 0.88, u1 = hu * 0.88, v0 = -hv * 0.72, v1 = hv * 0.16;
  const h = FLOOR_H * 1.9;
  f.rbox(f.b.s, u0, v0, u1, v1, Y0, h, cedar);
  // White corner trim boards clear of roof/pad
  for (const [cu, cv] of [[u0 - 0.002, v1 + 0.002], [u1 + 0.002, v1 + 0.002], [u0 - 0.002, v0 - 0.002], [u1 + 0.002, v0 - 0.002]]) {
    f.box(f.b.s, cu, Y0 + 0.002, cv, 0.016, h - 0.004, 0.016, white);
  }
  windowRows(f, u0, v0, u1, v1, 0, [Y0 + FLOOR_H * 1.08], seed, { lit: activeLit, winH: 0.04, office: true });
  windowRows(f, u0, v0, u1, v1, 1, [Y0 + FLOOR_H * 1.08], seed + 3, { lit: activeLit, winH: 0.04, office: true });
  windowRows(f, u0, v0, u1, v1, 2, [Y0 + FLOOR_H * 1.08], seed + 7, { lit: activeLit, winH: 0.04, office: true });
  windowRows(f, u0, v0, u1, v1, 3, [Y0 + FLOOR_H * 1.08], seed + 11, { lit: activeLit, winH: 0.04, office: true });
  gambrelRoof(f, u0, v0, u1, v1, Y0 + h + 0.004, 0.115, roof, cedar, 0.018);
  roofStrips(f, u0, u1, (v0 + v1) / 2 + (v1 - v0) * 0.4, Y0 + h + 0.0753, (v0 + v1) / 2, Y0 + h + 0.119, 9, shade(roof, 0.82), 0.12);

  // Cantilevered sail-hoist jib beam + loft double doors on +v center
  f.rbox(f.b.s, -0.014, v1 + 0.004, 0.014, v1 + 0.12, Y0 + h - 0.022, 0.018, white);
  emitStrut(f, f.b.s, [0, Y0 + h - 0.068, v1 + 0.01], [0, Y0 + h - 0.02, v1 + 0.085], 0.007, white);
  bayDoorV(f, 0, v1, Math.min(0.11, (u1 - u0) * 0.14), Y0 + 0.002, Y0 + FLOOR_H * 0.82, DOOR_STEEL, white);
  indBeacon(f, 0, v1 + 0.022, Y0 + h - 0.05, SAFETY_AMBER, activeLit);

  detail(f, () => {
    // Coiled hawser rope reels & rolled canvas sailcloth bales in front yard
    for (const ru of [-hu * 0.56, -hu * 0.28]) {
      f.cyl(f.b.s, ru, Y0, hv * 0.56, 0.044, 0.056, ropeCol, 10);
      propHoop(f, ru, hv * 0.56, Y0 + 0.006, 0.046, 0.008, white, 10);
      propHoop(f, ru, hv * 0.56, Y0 + 0.044, 0.046, 0.008, white, 10);
    }
    f.hcylU(f.b.s, hu * 0.12, hu * 0.54, hv * 0.52, Y0 + 0.028, 0.024, white, 8);
    f.hcylU(f.b.s, hu * 0.16, hu * 0.5, hv * 0.62, Y0 + 0.024, 0.022, wc(rgb('#d6ccb8')), 8);
    if (!boarded) propCart(f, hu * 0.66, hv * 0.66, Y0, cedar, ropeCol);
  });
}

/** 7. Custom Cabinet & Joinery Mill: brick-and-timber joinery shop, 3-bay lit sawtooth roof & cyclone sawdust hopper. */
export function buildCabinetJoineryMill(lot: Lot): void {
  const { f, hu, hv, boarded, activeLit, wc, seed } = mkCtx(lot, 839);
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#7e786e')), 0, Y0);
  yardDress(lot);
  const brick = wc(rgb('#9d523c'));
  const timber = wc(rgb('#b88850'));
  const steel = wc(rgb('#a4aeb6'));
  const roof = wc(rgb('#9c5a40'));

  // Main joinery hall
  const u0 = -hu * 0.86, u1 = hu * 0.44, v0 = -hv * 0.78, v1 = hv * 0.28;
  const h = FLOOR_H * 1.75;
  f.rbox(f.b.s, u0, v0, u1, v1, Y0, h, brick, { top: roof });
  f.rbox(f.b.s, u0, v1 + 0.002, u1, v1 + 0.014, Y0 + h - 0.036, 0.024, timber);
  windowsAround(f, u0, v0, u1, v1, [Y0 + FLOOR_H * 0.92], seed, { lit: activeLit, winH: 0.04, office: true }, [2, 3]);
  bayDoorV(f, (u0 + u1) * 0.5, v1, Math.min(0.13, (u1 - u0) * 0.24), Y0 + 0.002, Y0 + FLOOR_H * 0.86, DOOR_STEEL, timber);

  // 3-bay lit north-light sawtooth skylights atop hall
  const sawY = Y0 + h + 0.004;
  const glassCol = dayGlassTint(wc(IND_GLASS), WARM_LIT, activeLit > 0, 0.15);
  litSawtoothU(f, u0 + 0.02, u1 - 0.02, v0 + 0.02, v1 - 0.02, sawY, 3, 0.072, roof, glassCol, activeLit > 0 ? 0.2 : 0);

  // Iconic galvanized cyclone sawdust collector + wood-chip hopper silo on +u flank
  const sU = hu * 0.68, sV = -hv * 0.34;
  for (const [du, dv] of [[-0.045, -0.045], [0.045, -0.045], [-0.045, 0.045], [0.045, 0.045]]) {
    f.box(f.b.m, sU + du, Y0, sV + dv, 0.014, 0.095, 0.014, wc(rgb('#525c66')));
  }
  f.cyl(f.b.m, sU, Y0 + 0.098, sV, 0.032, 0.075, steel, 10, 0.076);
  f.cyl(f.b.m, sU, Y0 + 0.176, sV, 0.076, 0.135, steel, 10, 0.076);
  f.cyl(f.b.m, sU, Y0 + 0.314, sV, 0.078, 0.028, shade(steel, 0.88), 10, 0.02);
  // Duct pipe connecting joinery hall roof to cyclone top
  f.hcylU(f.b.m, u1 - 0.02, sU, sV, Y0 + 0.25, 0.018, shade(steel, 0.92), 8);
  indBeacon(f, u0 + 0.08, v1 + 0.02, Y0 + h - 0.022, SAFETY_AMBER, activeLit);

  detail(f, () => {
    // Kiln-dried hardwood stacks & forklift in forecourt
    f.rbox(f.b.s, -hu * 0.74, hv * 0.5, -hu * 0.24, hv * 0.72, Y0, 0.044, timber);
    f.rbox(f.b.s, -hu * 0.7, hv * 0.52, -hu * 0.28, hv * 0.7, Y0 + 0.048, 0.034, shade(timber, 0.86));
    if (!boarded) {
      if (lot.era >= 4) propForklift(f, hu * 0.24, hv * 0.64, Y0, -1, wc(rgb('#d8902a')));
      else propCart(f, hu * 0.24, hv * 0.64, Y0, wc(rgb('#7e5a3c')), timber);
      propVent(f, sU, sV + 0.18, Y0, steel);
    }
  });
}

/** 8. Stained-Glass Leadworks Studio: slate-brick atelier, jewel-toned arched showcase windows & pitched studio skylight. */
export function buildStainedGlassLeadworks(lot: Lot): void {
  const { f, hu, hv, boarded, activeLit, wc, seed } = mkCtx(lot, 853);
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#787672')), 0, Y0);
  yardDress(lot);
  const brick = wc(rgb('#6b5e58'));
  const trim = wc(rgb('#d4cab6'));
  const roof = wc(rgb('#54705e'));

  // Main slate-brick glazier studio
  const u0 = -hu * 0.84, u1 = hu * 0.42, v0 = -hv * 0.74, v1 = hv * 0.34;
  const h = FLOOR_H * 2.0;
  f.rbox(f.b.s, u0, v0, u1, v1, Y0, h, brick, { top: roof });
  windowsAround(f, u0, v0, u1, v1, [Y0 + FLOOR_H * 1.02], seed, { lit: activeLit, winH: 0.042, office: true }, [2, 3]);

  // Three jewel-toned arched stained-glass showcase windows on +v facade
  const jewels = [wc(rgb('#4b7ec4')), wc(rgb('#d89438')), wc(rgb('#489c7e'))];
  const span = u1 - u0;
  const hw = Math.min(0.05, span * 0.11);
  for (let i = 0; i < 3; i++) {
    const tc = -span * 0.3 + i * (span * 0.3);
    const col = dayGlassTint(jewels[i], WARM_LIT, activeLit > 0, 0.15);
    archFace(f, f.b.s, (u0 + u1) * 0.5, v1, 0, 1, tc, hw + 0.01, Y0 + 0.024, Y0 + h * 0.78, trim, 0, 0.004);
    archFace(f, f.b.g, (u0 + u1) * 0.5, v1, 0, 1, tc, hw, Y0 + 0.028, Y0 + h * 0.74, col, activeLit > 0 ? 0.22 : 0, 0.008);
  }

  // Parapet + night-lit pitched glass skylight prism atop studio roof
  const rY = Y0 + h + 0.004;
  parapet(f, u0 + 0.01, v0 + 0.01, u1 - 0.01, v1 - 0.01, rY, 0.024, 0.014, trim);
  litSkylightPrismU(
    f,
    u0 + 0.08,
    u1 - 0.08,
    v0 + 0.1,
    v1 - 0.1,
    rY,
    0.095,
    dayGlassTint(wc(IND_GLASS), WARM_LIT, activeLit > 0, 0.15),
    roof,
    activeLit > 0 ? 0.21 : 0
  );

  // Side annealing kiln annex + masonry chimney on +u
  const kU0 = u1 + 0.02, kU1 = hu * 0.86, kV0 = -hv * 0.58, kV1 = hv * 0.06;
  const kH = FLOOR_H * 1.15;
  f.rbox(f.b.s, kU0, kV0, kU1, kV1, Y0, kH, wc(rgb('#945242')), { top: roof });
  masonryChimney(f, (kU0 + kU1) * 0.5, kV0 + 0.07, Y0 + kH + 0.004, 0.16, wc(rgb('#945242')), 0.044, !boarded && activeLit > 0);
  indBeacon(f, (u0 + u1) * 0.5, v1 + 0.02, Y0 + h - 0.02, SAFETY_AMBER, activeLit);

  detail(f, () => {
    // Glass-sheet A-frame transport racks in forecourt
    for (const ru of [-hu * 0.44, hu * 0.16]) {
      f.box(f.b.s, ru, Y0, hv * 0.64, 0.09, 0.012, 0.044, wc(rgb('#7e5e3e')));
      f.quad(f.b.g, [ru - 0.04, Y0 + 0.014, hv * 0.66], [ru + 0.04, Y0 + 0.014, hv * 0.66], [ru + 0.04, Y0 + 0.084, hv * 0.642], [ru - 0.04, Y0 + 0.084, hv * 0.642], wc(rgb('#6ea2be')));
    }
    if (!boarded) lampPost(f, hu * 0.66, hv * 0.68, Y0, 0.09, activeLit > 0);
  });
}

/** 9. Sheet-Metal Fabrication Bay: ribbed barrel-vault steel bay, overhead jib hoist & rolled steel coils. */
export function buildSheetMetalFabBay(lot: Lot): void {
  const { f, hu, hv, boarded, activeLit, wc, seed } = mkCtx(lot, 857);
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#7a7d7e')), 0, Y0);
  yardDress(lot);
  const galv = wc(rgb('#b8c2cc'));
  const cobalt = wc(rgb('#2c5d8f'));
  const roof = wc(rgb('#6e7884'));

  // Main corrugated fabrication bay with curved barrel-vault roof
  const u0 = -hu * 0.86, u1 = hu * 0.48, v0 = -hv * 0.78, v1 = hv * 0.26;
  const h = FLOOR_H * 1.8;
  f.rbox(f.b.s, u0, v0, u1, v1, Y0, h, galv);
  f.rbox(f.b.s, u0, v1 + 0.002, u1, v1 + 0.014, Y0 + h - 0.036, 0.024, cobalt);
  windowsAround(f, u0, v0, u1, v1, [Y0 + h * 0.58], seed, { lit: activeLit, winH: 0.038, office: true }, [2, 3]);
  const bY = Y0 + h + 0.004;
  f.barrelU(f.b.m, u0 - 0.008, u1 + 0.008, v0, v1, bY, 0.1, roof, 10, 0, cobalt);
  for (let i = 0; i < 4; i++) {
    const ru = u0 + 0.05 + i * ((u1 - u0 - 0.1) / 3);
    barrelRibU(f, f.b.m, ru - 0.007, ru + 0.007, v0, v1, bY, 0.1, cobalt, 10, 0.007, -0.002);
  }
  bayDoorV(f, (u0 + u1) * 0.5, v1, Math.min(0.16, (u1 - u0) * 0.28), Y0 + 0.002, Y0 + h * 0.7, DOOR_STEEL, cobalt);

  // Exterior steel I-beam hoist monorail + coiled sheet-steel storage yard on +u flank
  const gU = hu * 0.7;
  for (const pv of [-hv * 0.58, hv * 0.12]) {
    f.box(f.b.m, gU, Y0, pv, 0.022, 0.18, 0.022, cobalt);
  }
  f.rbox(f.b.m, gU - 0.016, -hv * 0.62, gU + 0.016, hv * 0.16, Y0 + 0.184, 0.02, wc(rgb('#e09e30')));
  emitStrut(f, f.b.m, [u1 + 0.004, Y0 + 0.19, -hv * 0.24], [gU, Y0 + 0.19, -hv * 0.24], 0.009, cobalt);
  // Twin rolled steel coils on cradles
  for (const cv of [-hv * 0.36, -hv * 0.06]) {
    f.hcylV(f.b.m, cv - 0.04, cv + 0.04, gU, Y0 + 0.044, 0.04, galv, 10);
  }
  ledStripV(f, u0 + 0.06, u1 - 0.06, v1, Y0 + h - 0.01, 0.012, CLEAN_CYAN, activeLit);

  detail(f, () => {
    propStripes(f, (u0 + u1) * 0.5, v1 + 0.022, 0, 1, -0.14, 0.14, Y0 + h * 0.71, Y0 + h * 0.722, 0.002);
    propBollards(f, [[(u0 + u1) * 0.5 - 0.18, v1 + 0.045], [(u0 + u1) * 0.5 + 0.18, v1 + 0.045]], Y0, cobalt);
    if (!boarded) {
      propForklift(f, -hu * 0.42, hv * 0.64, Y0, 1, wc(rgb('#e09a28')));
      propPallet(f, hu * 0.26, hv * 0.62, Y0, galv);
    }
  });
}

/** 10. 3D-Printing & Rapid Prototyping Lab: white-graphite maker lab, cantilevered glazed print gallery & HEPA scrubbers. */
export function buildRapidPrototypingLab(lot: Lot): void {
  const { f, hu, hv, boarded, activeLit, wc, seed } = mkCtx(lot, 859);
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#7b7c78')), 0, Y0);
  yardDress(lot);
  const white = wc(rgb('#e6ebf0'));
  const graphite = wc(rgb('#596878'));
  const roof = wc(rgb('#727d88'));
  const glassCol = dayGlassTint(wc(IND_GLASS), COOL_LIT, activeLit > 0, 0.15);

  // Ground dark-graphite recessed fabrication plinth
  const u0 = -hu * 0.82, u1 = hu * 0.82, v0 = -hv * 0.74, v1 = hv * 0.24;
  const h1 = FLOOR_H * 1.15;
  f.rbox(f.b.s, u0, v0, u1, v1, Y0, h1, graphite);
  bayDoorV(f, -hu * 0.36, v1, Math.min(0.11, (u1 - u0) * 0.16), Y0 + 0.002, Y0 + h1 * 0.76, DOOR_STEEL, white);
  windowRows(f, u0, v0, u1, v1, 1, [Y0 + 0.036], seed, { lit: activeLit, winH: 0.04, office: true });
  windowRows(f, u0, v0, u1, v1, 3, [Y0 + 0.036], seed + 5, { lit: activeLit, winH: 0.04, office: true });

  // Cantilevered matte-white upper 3D-printer lab box with wrap-around front glass gallery
  const y2 = Y0 + h1 + 0.004;
  const h2 = FLOOR_H * 1.2;
  f.rbox(f.b.s, u0 - 0.02, v0 - 0.01, u1 + 0.02, v1 - 0.04, y2, h2, white, { top: roof });
  f.rbox(f.b.g, u0 + 0.04, v1 - 0.036, u1 - 0.04, v1 + 0.08, y2 + 0.004, h2 - 0.016, glassCol, { e: activeLit > 0 ? 0.21 : 0 });
  // Opaque white roof canopy over cantilevered glazed gallery
  const topY = y2 + h2 + 0.004;
  f.rbox(f.b.s, u0 - 0.024, v0 - 0.014, u1 + 0.024, v1 + 0.095, topY, 0.022, white);
  ledStripV(f, u0 + 0.02, u1 - 0.02, v1 + 0.095, topY + 0.004, 0.012, CLEAN_CYAN, activeLit);

  // Twin rooftop HEPA fume-extraction scrubbers & parapet
  const rY = topY + 0.026;
  parapet(f, u0 + 0.01, v0 + 0.01, u1 - 0.01, v1 + 0.06, rY, 0.02, 0.014, graphite);
  yardPaint(f, -hu * 0.7, -hv * 0.08, -hu * 0.02, v1 + 0.02, topY + 0.022, wc(rgb('#6fa253')));
  for (let i = 0; i < 3; i++) yardPaint(f, hu * (0.1 + i * 0.22), -hv * 0.08, hu * (0.24 + i * 0.22), v1 + 0.02, topY + 0.022, wc(rgb('#7fb0c8')));
  for (const su of [-hu * 0.42, hu * 0.42]) {
    f.cyl(f.b.m, su, rY, -hv * 0.34, 0.048, 0.095, wc(rgb('#bcc6d0')), 10);
    f.dome(f.b.m, su, rY + 0.097, -hv * 0.34, 0.048, graphite, 10, 4, 0.45);
  }
  hvac(f, 0, -hv * 0.34, rY, 0.11, 0.08, 0.038, wc(rgb('#9aa6b2')));

  detail(f, () => {
    // Filament spool storage pods in yard + delivery vehicle
    for (let i = 0; i < 3; i++) {
      f.cyl(f.b.m, hu * (0.28 + i * 0.16), Y0, hv * 0.62, 0.026, 0.046, i % 2 === 0 ? white : wc(rgb('#48a4c8')), 8);
    }
    if (!boarded) {
      car(f, -hu * 0.44, hv * 0.66, true, white, Y0);
      lampPost(f, -hu * 0.74, hv * 0.72, Y0, 0.09, activeLit > 0);
    }
  });
}

/** 11. Robotics Calibration Workshop: brushed-aluminum & safety-orange studio with glazed robot-arm test cell. */
export function buildRoboticsCalibrationShop(lot: Lot): void {
  const { f, hu, hv, boarded, activeLit, wc, seed } = mkCtx(lot, 863);
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#78766e')), 0, Y0);
  yardDress(lot);
  const alu = wc(rgb('#cdd5dd'));
  const orange = wc(rgb('#e06e24'));
  const dark = wc(rgb('#5f6c78'));
  const glassCol = dayGlassTint(wc(IND_GLASS), COOL_LIT, activeLit > 0, 0.15);

  // Main brushed-aluminum engineering block
  const u0 = -hu * 0.86, u1 = hu * 0.24, v0 = -hv * 0.78, v1 = hv * 0.3;
  const h = FLOOR_H * 1.95;
  f.rbox(f.b.s, u0, v0, u1, v1, Y0, h, alu, { top: wc(rgb('#788490')) });
  f.rbox(f.b.s, u0, v1 + 0.002, u1, v1 + 0.016, Y0 + h - 0.042, 0.028, orange);
  windowsAround(f, u0, v0, u1, v1, [Y0 + FLOOR_H * 1.02], seed, { lit: activeLit, winH: 0.042, office: true }, [0, 2, 3]);

  // 2-bay lit sawtooth roof over engineering block
  litSawtoothU(f, u0 + 0.03, u1 - 0.03, v0 + 0.03, v1 - 0.03, Y0 + h + 0.004, 2, 0.072, dark, glassCol, activeLit > 0 ? 0.2 : 0);

  // Open-front showcase robotics pavilion on +u flank displaying articulated safety-orange 6-axis robot arm
  const cU0 = u1 + 0.03, cU1 = hu * 0.86, cV0 = -hv * 0.56, cV1 = hv * 0.3;
  const cH = FLOOR_H * 1.45;
  const rU = (cU0 + cU1) * 0.5, rV = (cV0 + cV1) * 0.5;
  f.rbox(f.b.s, cU0, cV0, cU1, cV1, Y0, 0.026, dark);
  // Recessed -v glazed backdrop wall backed by thin titanium panel + 4 corner titanium posts
  f.rbox(f.b.m, cU0 + 0.018, cV0 + 0.006, cU1 - 0.018, cV0 + 0.02, Y0 + 0.028, cH - 0.03, dark);
  f.face(
    f.b.g,
    rU,
    cV0 + 0.02,
    0,
    1,
    -(cU1 - cU0 - 0.044) * 0.5,
    (cU1 - cU0 - 0.044) * 0.5,
    Y0 + 0.032,
    Y0 + cH - 0.006,
    glassCol,
    activeLit > 0 ? 0.18 : 0,
    0.004
  );
  for (const pu of [cU0 + 0.012, cU1 - 0.012]) {
    for (const pv of [cV0 + 0.012, cV1 - 0.012]) {
      f.box(f.b.m, pu, Y0 + 0.028, pv, 0.018, cH - 0.028, 0.018, alu);
    }
  }
  // Calibration workbench & articulated 6-axis robot arm cleanly visible beneath overhead canopy (Y0+0.056..Y0+0.135)
  f.rbox(f.b.s, rU - 0.055, rV + 0.045, rU + 0.055, cV1 - 0.045, Y0 + 0.028, 0.026, alu, { top: shade(dark, 1.15) });
  f.cyl(f.b.m, rU, Y0 + 0.028, rV - 0.02, 0.036, 0.028, dark, 8);
  emitStrut(f, f.b.m, [rU, Y0 + 0.056, rV - 0.02], [rU - 0.036, Y0 + 0.124, rV - 0.01], 0.011, orange);
  f.cyl(f.b.m, rU - 0.036, Y0 + 0.114, rV - 0.01, 0.015, 0.02, dark, 8);
  emitStrut(f, f.b.m, [rU - 0.036, Y0 + 0.124, rV - 0.01], [rU + 0.028, Y0 + 0.135, rV + 0.06], 0.0085, orange);
  emitStrut(f, f.b.m, [rU + 0.028, Y0 + 0.135, rV + 0.06], [rU + 0.028, Y0 + 0.095, rV + 0.075], 0.006, alu);
  // Overhead titanium pavilion canopy
  f.rbox(f.b.m, cU0 - 0.006, cV0 - 0.006, cU1 + 0.006, cV1 + 0.006, Y0 + cH + 0.004, 0.02, dark);

  indBeacon(f, rU, cV1 + 0.018, Y0 + cH + 0.006, CLEAN_CYAN, activeLit);

  detail(f, () => {
    propBollards(f, [[cU0 + 0.03, cV1 + 0.04], [rU, cV1 + 0.04], [cU1 - 0.03, cV1 + 0.04]], Y0, orange);
    propPallet(f, -hu * 0.56, hv * 0.62, Y0, alu);
    if (!boarded) {
      propForklift(f, -hu * 0.14, hv * 0.64, Y0, 1, orange);
      car(f, hu * 0.48, hv * 0.66, true, dark, Y0);
    }
  });
}

/** 12. Composite Bicycle & Frame Atelier: timber-slat & charcoal studio, butterfly roof & horizontal carbon-curing autoclave. */
export function buildCompositeBicycleAtelier(lot: Lot): void {
  const { f, hu, hv, boarded, activeLit, wc, seed } = mkCtx(lot, 877);
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#847e74')), 0, Y0);
  yardDress(lot, true);
  const charcoal = wc(rgb('#48525c'));
  const cedar = wc(rgb('#b88450'));
  const silver = wc(rgb('#c4ced8'));
  const glassCol = dayGlassTint(wc(IND_GLASS), COOL_LIT, activeLit > 0, 0.15);

  // Main architectural timber-slat & charcoal frame atelier
  const u0 = -hu * 0.86, u1 = hu * 0.34, v0 = -hv * 0.76, v1 = hv * 0.28;
  const h = FLOOR_H * 1.65;
  f.rbox(f.b.s, u0, v0, u1, v1, Y0, h, charcoal);
  // Vertical cedar architectural facade fins on +v clear of roof/pad
  for (let i = 0; i < 5; i++) {
    const fu = u0 + 0.05 + i * ((u1 - u0 - 0.1) / 4);
    f.rbox(f.b.s, fu - 0.01, v1 + 0.002, fu + 0.01, v1 + 0.018, Y0 + 0.004, h - 0.008, cedar);
  }
  windowsAround(f, u0, v0, u1, v1, [Y0 + FLOOR_H * 0.86], seed, { lit: activeLit, winH: 0.044, office: true }, [0, 2, 3]);

  // Dramatic butterfly-sloped roof dipping to center valley along u
  const rY = Y0 + h + 0.006;
  const vm = (v0 + v1) * 0.5;
  const rise = 0.078;
  f.quad(f.b.m, [u0 - 0.02, rY + rise, v1 + 0.02], [u1 + 0.02, rY + rise, v1 + 0.02], [u1 + 0.02, rY, vm], [u0 - 0.02, rY, vm], silver);
  f.quad(f.b.m, [u1 + 0.02, rY + rise, v0 - 0.02], [u0 - 0.02, rY + rise, v0 - 0.02], [u0 - 0.02, rY, vm], [u1 + 0.02, rY, vm], shade(silver, 0.92));
  // Clerestory lit glass wedge under front high eaves
  f.face(f.b.g, (u0 + u1) * 0.5, v1, 0, 1, -(u1 - u0) * 0.45, (u1 - u0) * 0.45, rY, rY + rise - 0.01, glassCol, activeLit > 0 ? 0.21 : 0, 0.004);

  // Horizontal carbon-fiber curing autoclave cylinder under open steel canopy on +u side
  const aU0 = u1 + 0.05, aU1 = hu * 0.84, aV = -hv * 0.22;
  f.hcylU(f.b.m, aU0, aU1, aV, Y0 + 0.072, 0.058, silver, 12);
  f.box(f.b.m, aU0 + 0.05, Y0, aV, 0.022, 0.036, 0.09, charcoal);
  f.box(f.b.m, aU1 - 0.05, Y0, aV, 0.022, 0.036, 0.09, charcoal);
  // Emerald/cyan telemetry bar proud of cedar fins on +v
  ledStripV(f, u0 + 0.04, u1 - 0.04, v1 + 0.018, Y0 + h - 0.024, 0.012, BIO_EMERALD, activeLit);

  detail(f, () => {
    propValve(f, aU1 + 0.014, aV, Y0 + 0.068);
    propRail(f, aU0, hv * 0.14, aU1, hv * 0.14, Y0, cedar, 0.028);
    if (!boarded) {
      car(f, -hu * 0.36, hv * 0.64, true, wc(rgb('#2c826e')), Y0);
      lampPost(f, hu * 0.64, hv * 0.68, Y0, 0.09, activeLit > 0);
    }
  });
}

// ============================================================================
// GROUP B: FOOD, BEVERAGE & TEXTILE PLANTS (10)
// ============================================================================

/** 13. Coastal Brick Fish Cannery: weathered brick & seafoam timber hall, clerestory monitor, loading wharf & boiler stack. */
export function buildCoastalFishCannery(lot: Lot): void {
  const { f, hu, hv, boarded, activeLit, wc, seed } = mkCtx(lot, 881);
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#7e807c')), 0, Y0);
  yardDress(lot);
  const brick = wc(rgb('#9b4d3e'));
  const seafoam = wc(rgb('#789e98'));
  const plank = wc(rgb('#887058'));
  const roof = wc(rgb('#96503c'));

  // Main brick lower + seafoam upper coastal cannery hall
  const u0 = -hu * 0.86, u1 = hu * 0.56, v0 = -hv * 0.78, v1 = hv * 0.22;
  const h1 = FLOOR_H * 0.95;
  const h2 = FLOOR_H * 0.9;
  f.rbox(f.b.s, u0, v0, u1, v1, Y0, h1, brick);
  f.rbox(f.b.s, u0 + 0.01, v0 + 0.01, u1 - 0.01, v1 - 0.01, Y0 + h1 + 0.004, h2, seafoam);
  windowRows(f, u0 + 0.01, v0 + 0.01, u1 - 0.01, v1 - 0.01, 0, [Y0 + h1 + 0.028], seed, { lit: activeLit, winH: 0.038, office: true });
  windowRows(f, u0 + 0.01, v0 + 0.01, u1 - 0.01, v1 - 0.01, 2, [Y0 + h1 + 0.028], seed + 7, { lit: activeLit, winH: 0.038, office: true });
  const rY = Y0 + h1 + h2 + 0.008;
  pitchedRoof(f, u0 + 0.01, v0 + 0.01, u1 - 0.01, v1 - 0.01, rY, 0.09, roof, { kind: 'gable', overhang: 0.018, trim: wc(rgb('#e2dcd0')), gableWall: seafoam });
  roofStrips(f, u0, u1, v1 + 0.008, rY + 0.014, (v0 + v1) * 0.5, rY + 0.104, 10, shade(roof, 0.8), 0.14, 0.04, 0.72);

  // Raised ridge clerestory lantern along u
  const vm = (v0 + v1) * 0.5;
  const cY = rY + 0.072;
  f.rbox(f.b.g, u0 + 0.14, vm - 0.044, u1 - 0.14, vm + 0.044, cY, 0.042, dayGlassTint(wc(IND_GLASS), WARM_LIT, activeLit > 0, 0.15), { e: activeLit > 0 ? 0.2 : 0 });
  f.rbox(f.b.s, u0 + 0.12, vm - 0.054, u1 - 0.12, vm + 0.054, cY + 0.044, 0.014, roof);

  // Raised timber loading wharf deck on short pilings along +v front
  f.rbox(f.b.s, u0 + 0.04, v1 + 0.01, u1 - 0.04, hv * 0.52, Y0 + 0.022, 0.016, plank);
  for (const pu of [u0 + 0.08, (u0 + u1) * 0.5, u1 - 0.08]) {
    f.box(f.b.s, pu, Y0, hv * 0.48, 0.02, 0.022, 0.02, shade(plank, 0.78));
  }
  bayDoorV(f, (u0 + u1) * 0.5, v1, Math.min(0.11, (u1 - u0) * 0.2), Y0 + 0.038, Y0 + h1 - 0.01, DOOR_STEEL, wc(rgb('#e2dcd0')));

  // Brick boiler room & tall stack on +u flank
  const bU0 = u1 + 0.03, bU1 = hu * 0.86;
  f.rbox(f.b.s, bU0, v0 + 0.04, bU1, -hv * 0.1, Y0, FLOOR_H * 1.1, brick, { top: roof });
  masonryChimney(f, (bU0 + bU1) * 0.5, v0 + 0.14, Y0 + FLOOR_H * 1.1 + 0.004, 0.24, brick, 0.046, !boarded && activeLit > 0);
  indBeacon(f, (u0 + u1) * 0.5, v1 + 0.018, Y0 + h1 + 0.008, SAFETY_AMBER, activeLit);

  detail(f, () => {
    // Brine barrels & fish-packing crates on wharf & yard
    cargoCrates(f, -hu * 0.48, hv * 0.68, Y0, seed, { scale: 0.85 });
    for (const bu of [hu * 0.18, hu * 0.34, hu * 0.5]) {
      f.cyl(f.b.s, bu, Y0, hv * 0.68, 0.026, 0.048, wc(rgb('#8c6642')), 8);
    }
    if (!boarded) propCart(f, hu * 0.72, hv * 0.46, Y0, plank, wc(rgb('#c4d4d8')));
  });
}

/** 14. Stone Olive-Oil Press & Mill: ochre limestone Mediterranean press house, granite millstones & terracotta oil jars. */
export function buildStoneOliveOilPress(lot: Lot): void {
  const { f, hu, hv, boarded, activeLit, wc, seed } = mkCtx(lot, 883);
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#b8ab92')), 0, Y0);
  yardDress(lot);
  const lime = wc(rgb('#d8c49e'));
  const terra = wc(rgb('#b85d3c'));
  const olive = wc(rgb('#5a7248'));
  const granite = wc(rgb('#868682'));

  // Main ochre limestone Mediterranean press-house
  const u0 = -hu * 0.84, u1 = hu * 0.32, v0 = -hv * 0.76, v1 = hv * 0.26;
  const topY = windowedBlock(f, u0, v0, u1, v1, Y0, 2, {
    wall: lime, trim: shade(lime, 0.86), roof: terra, lit: activeLit, boarded, parapet: false, clutter: false, office: true,
  }, seed);
  pitchedRoof(f, u0, v0, u1, v1, topY, 0.082, terra, { kind: 'hip', overhang: 0.022, trim: wc(rgb('#8e6442')) });

  // Arched olive-press arcade portals on +v ground level
  const um = (u0 + u1) * 0.5;
  const span = u1 - u0;
  for (const sgn of [-1, 1]) {
    archFace(f, f.b.s, um, v1, 0, 1, sgn * span * 0.24, Math.min(0.055, span * 0.14), Y0 + 0.004, Y0 + FLOOR_H * 0.92, olive, 0, 0.005);
  }

  // Low courtyard press terrace on +u holding giant upright granite millstone wheels
  const cU0 = u1 + 0.03, cU1 = hu * 0.86, cV0 = -hv * 0.62, cV1 = hv * 0.26;
  f.rbox(f.b.s, cU0, cV0, cU1, cV1, Y0, 0.022, shade(lime, 0.9));
  // Circular stone crushing trough + upright granite wheel
  const mU = (cU0 + cU1) * 0.5, mV = -hv * 0.24;
  f.cyl(f.b.s, mU, Y0 + 0.024, mV, Math.min(0.11, (cU1 - cU0) * 0.42), 0.036, granite, 12);
  f.hcylU(f.b.s, mU - 0.018, mU + 0.018, mV, Y0 + 0.105, 0.052, shade(granite, 1.1), 10);
  f.cyl(f.b.s, mU, Y0 + 0.06, mV, 0.014, 0.095, wc(rgb('#78563a')), 6);

  // Terracotta amphora / oil-vat jars arrayed along front courtyard
  for (const ju of [cU0 + 0.05, cU1 - 0.05]) {
    f.cyl(f.b.s, ju, Y0 + 0.024, hv * 0.12, 0.034, 0.062, terra, 8, 0.024);
    f.dome(f.b.s, ju, Y0 + 0.088, hv * 0.12, 0.024, shade(terra, 0.9), 8, 3, 0.55);
  }
  indBeacon(f, um, v1 + 0.02, Y0 + FLOOR_H * 1.05, SAFETY_AMBER, activeLit);

  detail(f, () => {
    // Low stone courtyard wall + olive crates & handcart
    fence(f, -hu * 0.82, hv * 0.34, hu * 0.82, hv * 0.82, 0.034, lime, hu * 0.52, Y0);
    cargoCrates(f, -hu * 0.48, hv * 0.62, Y0, seed, { scale: 0.78 });
    if (!boarded) propCart(f, hu * 0.42, hv * 0.62, Y0, wc(rgb('#88603c')), olive);
  });
}

/** 15. Industrial Pasta & Semolina Works: 3-story Italianate terracotta mill, twin wheat-gold silos & elevated auger bridge. */
export function buildPastaSemolinaWorks(lot: Lot): void {
  const { f, hu, hv, boarded, activeLit, wc, seed } = mkCtx(lot, 887);
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#8c8276')), 0, Y0);
  yardDress(lot);
  const terra = wc(rgb('#b86044'));
  const cream = wc(rgb('#e4d6bc'));
  const wheat = wc(rgb('#d6b268'));
  const roof = wc(rgb('#8e4632'));

  // 3-story Italianate terracotta pasta factory (clean front ground level for bay door)
  const u0 = -hu * 0.86, u1 = hu * 0.26, v0 = -hv * 0.76, v1 = hv * 0.32;
  const h = FLOOR_H * 3.05;
  f.rbox(f.b.s, u0, v0, u1, v1, Y0, h, terra, { top: roof });
  f.rbox(f.b.s, u0 - 0.006, v0 - 0.006, u1 + 0.006, v1 + 0.006, Y0 + FLOOR_H * 0.96, 0.014, cream);
  windowsAround(f, u0, v0, u1, v1, [Y0 + FLOOR_H * 1.2, Y0 + FLOOR_H * 2.15], seed, { lit: activeLit, winH: 0.042, office: true }, [0, 1, 2, 3]);
  windowsAround(f, u0, v0, u1, v1, [Y0 + FLOOR_H * 0.24], seed + 5, { lit: activeLit, winH: 0.042, office: true }, [2, 3]);
  const topY = Y0 + h;
  pitchedRoof(f, u0, v0, u1, v1, topY + 0.004, 0.088, roof, { kind: 'hip', overhang: 0.018, trim: cream });

  // Twin tall wheat-gold cylindrical semolina flour silos on +u flank
  const sU = hu * 0.62;
  const sR = Math.min(0.125, hu * 0.23);
  const sH = FLOOR_H * 3.1;
  for (const sV of [-hv * 0.46, hv * 0.02]) {
    f.cyl(f.b.s, sU, Y0, sV, sR, sH, wheat, 12);
    f.dome(f.b.m, sU, Y0 + sH + 0.002, sV, sR, wc(rgb('#b8c0c8')), 12, 4, 0.55);
    propHoop(f, sU, sV, Y0 + sH * 0.32, sR + 0.003, 0.009, wc(rgb('#58606a')), 12);
    propHoop(f, sU, sV, Y0 + sH * 0.68, sR + 0.003, 0.009, wc(rgb('#58606a')), 12);
  }
  // Elevated galvanized auger transfer bridge from silos into upper pasta mill
  f.rbox(f.b.m, u1 - 0.02, -hv * 0.28, sU, -hv * 0.16, Y0 + FLOOR_H * 2.35, 0.034, wc(rgb('#aeb8c2')));
  emitStrut(f, f.b.m, [u1 + 0.01, Y0 + FLOOR_H * 1.5, -hv * 0.22], [sU - sR * 0.6, Y0 + FLOOR_H * 2.35, -hv * 0.22], 0.008, wc(rgb('#5c646e')));

  bayDoorV(f, (u0 + u1) * 0.5, v1, Math.min(0.11, (u1 - u0) * 0.22), Y0 + 0.002, Y0 + FLOOR_H * 0.85, DOOR_STEEL, cream);
  indBeacon(f, (u0 + u1) * 0.5, v1 + 0.02, topY - 0.03, SAFETY_AMBER, activeLit);

  detail(f, () => {
    propLadder(f, sU + sR, hv * 0.02, 1, 0, Y0 + 0.01, Y0 + sH - 0.02, wc(rgb('#505860')));
    propPallet(f, -hu * 0.54, hv * 0.64, Y0, wheat, 2);
    if (!boarded) {
      if (lot.era >= 4) lorry(f, hu * 0.24, hv * 0.66, Y0, true, cream, terra);
      else propCart(f, hu * 0.24, hv * 0.66, Y0, wc(rgb('#7e5a3c')), wheat);
    }
  });
}

/** 16. Copper-Dome Malt & Cider House: stone brewhouse crowned by oxidized-copper kiln dome & projecting copper mash tun. */
export function buildCopperDomeCiderHouse(lot: Lot): void {
  const { f, hu, hv, boarded, activeLit, wc, seed } = mkCtx(lot, 907);
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#867e72')), 0, Y0);
  yardDress(lot);
  const stone = wc(rgb('#a89b86'));
  const brick = wc(rgb('#984e3c'));
  const verdigris = wc(rgb('#569480'));
  const copper = wc(rgb('#c87b48'));
  const roof = wc(rgb('#4d535c'));

  // Main 2-story stone-and-brick cider & malting house (clean front ground for arched cellar portal)
  const u0 = -hu * 0.84, u1 = hu * 0.84, v0 = -hv * 0.76, v1 = hv * 0.28;
  const h = FLOOR_H * 2.05;
  f.rbox(f.b.s, u0, v0, u1, v1, Y0, h, stone, { top: roof });
  f.rbox(f.b.s, u0 - 0.006, v0 - 0.006, u1 + 0.006, v1 + 0.006, Y0 + FLOOR_H * 0.96, 0.014, brick);
  windowsAround(f, u0, v0, u1, v1, [Y0 + FLOOR_H * 1.2], seed, { lit: activeLit, winH: 0.042, office: true }, [0, 1, 2, 3]);
  windowsAround(f, u0, v0, u1, v1, [Y0 + FLOOR_H * 0.24], seed + 5, { lit: activeLit, winH: 0.042, office: true }, [1, 2, 3]);
  const topY = Y0 + h;
  parapet(f, u0 + 0.01, v0 + 0.01, u1 - 0.01, v1 - 0.01, topY + 0.004, 0.024, 0.016, brick);

  // Signature central oxidized-copper malt-kiln drum + dome + lantern spire
  const dR = Math.min(0.22, (u1 - u0) * 0.24);
  const dY = topY + 0.006;
  f.cyl(f.b.s, 0, dY, -hv * 0.24, dR, 0.095, brick, 12);
  f.dome(f.b.m, 0, dY + 0.098, -hv * 0.24, dR * 1.04, verdigris, 12, 5, 0.82);
  f.cyl(f.b.m, 0, dY + 0.098 + dR * 0.8, -hv * 0.24, 0.034, 0.044, copper, 8);
  f.cyl(f.b.m, 0, dY + 0.144 + dR * 0.8, -hv * 0.24, 0.04, 0.036, verdigris, 8, 0.004);

  // Projecting warm burnished-copper mash-tun cylinder on +v/-u corner
  const mU = -hu * 0.48, mV = v1 + 0.02;
  f.cyl(f.b.m, mU, Y0, mV, 0.088, FLOOR_H * 1.35, copper, 10);
  f.dome(f.b.m, mU, Y0 + FLOOR_H * 1.35 + 0.002, mV, 0.088, shade(copper, 1.1), 10, 4, 0.55);

  // Arched timber cider-cellar door on +v/+u side
  archFace(f, f.b.s, hu * 0.32, v1, 0, 1, 0, 0.075, Y0 + 0.004, Y0 + FLOOR_H * 0.92, brick, 0, 0.004);
  archFace(f, f.b.s, hu * 0.32, v1, 0, 1, 0, 0.058, Y0 + 0.004, Y0 + FLOOR_H * 0.84, DOOR_STEEL, 0, 0.008);
  indBeacon(f, hu * 0.32, v1 + 0.02, Y0 + FLOOR_H * 1.15, SAFETY_AMBER, activeLit);

  detail(f, () => {
    // Oak cider barrels & wooden dray cart in forecourt
    for (const bu of [-hu * 0.56, -hu * 0.36, -hu * 0.16]) {
      f.cyl(f.b.s, bu, Y0, hv * 0.66, 0.028, 0.05, wc(rgb('#8a5e3b')), 8);
    }
    if (!boarded) {
      propCart(f, hu * 0.42, hv * 0.66, Y0, wc(rgb('#7e5638')), copper);
      lampPost(f, hu * 0.72, hv * 0.68, Y0, 0.09, activeLit > 0);
    }
  });
}

/** 17. Heritage Silk-Reeling & Dye Mill: 3-story russet-brick mill, boiler stack & vivid hanging silk-cloth drying racks. */
export function buildHeritageSilkDyeMill(lot: Lot): void {
  const { f, hu, hv, boarded, activeLit, wc, seed } = mkCtx(lot, 911);
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#827c74')), 0, Y0);
  yardDress(lot);
  const brick = wc(rgb('#9c4c3c'));
  const stone = wc(rgb('#d6ccb8'));
  const roof = wc(rgb('#74506a'));

  // 3-story Victorian russet-brick silk mill
  const u0 = -hu * 0.86, u1 = hu * 0.28, v0 = -hv * 0.78, v1 = hv * 0.24;
  const topY = windowedBlock(f, u0, v0, u1, v1, Y0, 3, {
    wall: brick, trim: stone, roof, lit: activeLit, boarded, parapet: false, clutter: false, office: true,
  }, seed);
  pitchedRoof(f, u0, v0, u1, v1, topY, 0.085, roof, { kind: 'gable', overhang: 0.018, trim: stone, gableWall: brick });

  // Tall brick dye-boiler chimney on +u/-v corner (solid core outside detail)
  masonryChimney(f, hu * 0.64, -hv * 0.56, Y0, FLOOR_H * 3.55, brick, 0.068, !boarded && activeLit > 0);

  // Exterior timber dye-drying veranda on +u with colorful hanging dyed silk bolts (indigo, crimson, saffron, teal)
  const rU0 = hu * 0.42, rU1 = hu * 0.84, rV0 = -hv * 0.24, rV1 = hv * 0.48;
  const silks = [wc(rgb('#365e9c')), wc(rgb('#c43e48')), wc(rgb('#dca236')), wc(rgb('#389088'))];
  for (let i = 0; i < 4; i++) {
    const pv = rV0 + 0.04 + i * ((rV1 - rV0 - 0.08) / 3);
    f.box(f.b.s, rU0, Y0, pv, 0.012, 0.135, 0.012, wc(rgb('#745238')));
    f.box(f.b.s, rU1, Y0, pv, 0.012, 0.135, 0.012, wc(rgb('#745238')));
    f.rbox(f.b.s, rU0 + 0.01, pv - 0.008, rU1 - 0.01, pv + 0.008, Y0 + 0.032, 0.095, silks[i]);
  }

  indBeacon(f, (u0 + u1) * 0.5, v1 + 0.02, Y0 + FLOOR_H * 1.15, SAFETY_AMBER, activeLit);

  detail(f, () => {
    // Stone dye-vat basins in front yard + handcart
    const vats = [wc(rgb('#385a8c')), wc(rgb('#9e3a42'))];
    for (let i = 0; i < 2; i++) {
      const vu = -hu * 0.58 + i * (hu * 0.42);
      f.cyl(f.b.s, vu, Y0, hv * 0.62, 0.056, 0.038, stone, 10);
      f.cyl(f.b.g, vu, Y0 + 0.04, hv * 0.62, 0.046, 0.006, vats[i], 10);
    }
    if (!boarded) propCart(f, hu * 0.18, hv * 0.66, Y0, wc(rgb('#745238')), wc(rgb('#d8a846')));
  });
}

/** 18. Vertical Tower Grain Elevator: tall cribbed timber & corrugated elevator tower, twin bins, headhouse cupola & dump shed. */
export function buildTowerGrainElevator(lot: Lot): void {
  const { f, hu, hv, boarded, activeLit, wc, seed } = mkCtx(lot, 919);
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#8c8476')), 0, Y0);
  yardDress(lot);
  const barn = wc(rgb('#9a4434'));
  const tin = wc(rgb('#bcc2c8'));
  const roof = wc(rgb('#8e999f'));
  const trim = wc(rgb('#e6dfd0'));

  // Main tall cribbed grain-elevator shaft
  const u0 = -hu * 0.56, u1 = hu * 0.24, v0 = -hv * 0.66, v1 = hv * 0.14;
  const mainH = FLOOR_H * 3.45;
  f.rbox(f.b.s, u0, v0, u1, v1, Y0, mainH, barn, { top: roof });
  windowsAround(f, u0, v0, u1, v1, [Y0 + FLOOR_H * 1.2, Y0 + FLOOR_H * 2.5], seed, { lit: activeLit, winH: 0.036, office: true }, [0, 2, 3]);

  // Iconic narrow headhouse cupola rising above the main bin shaft
  const cY = Y0 + mainH + 0.004;
  const cu0 = u0 + (u1 - u0) * 0.18, cu1 = u1 - (u1 - u0) * 0.18;
  const cv0 = v0 + (v1 - v0) * 0.2, cv1 = v1 - (v1 - v0) * 0.2;
  const cupH = FLOOR_H * 1.05;
  f.rbox(f.b.s, cu0, cv0, cu1, cv1, cY, cupH, tin);
  windowRows(f, cu0, cv0, cu1, cv1, 0, [cY + 0.028], seed + 11, { lit: activeLit, winH: 0.034, office: true });
  pitchedRoof(f, cu0, cv0, cu1, cv1, cY + cupH + 0.004, 0.068, roof, { kind: 'gable', overhang: 0.016, trim, gableWall: tin });

  // Twin corrugated cylindrical annex grain bins on +u flank
  const bU = hu * 0.58;
  const bR = Math.min(0.115, hu * 0.22);
  const bH = FLOOR_H * 2.65;
  for (const bV of [-hv * 0.44, hv * 0.04]) {
    f.cyl(f.b.m, bU, Y0, bV, bR, bH, tin, 10);
    f.cyl(f.b.m, bU, Y0 + bH + 0.002, bV, bR * 1.05, 0.065, roof, 10, 0.012);
  }
  // Angled grain distributor spout pipes from headhouse cupola down to annex bin peaks
  const um = (cu0 + cu1) * 0.5, vm = (cv0 + cv1) * 0.5;
  emitStrut(f, f.b.m, [um, cY + cupH * 0.72, vm], [bU, Y0 + bH + 0.065, -hv * 0.44], 0.011, trim);
  emitStrut(f, f.b.m, [um, cY + cupH * 0.72, vm], [bU, Y0 + bH + 0.065, hv * 0.04], 0.011, trim);

  // Gabled wagon-dump drive-through shed on +v front
  const dU0 = -hu * 0.74, dU1 = hu * 0.16, dV0 = v1 + 0.01, dV1 = hv * 0.58;
  const dH = FLOOR_H * 1.1;
  f.rbox(f.b.s, dU0, dV0, dU1, dV1, Y0, dH, barn);
  pitchedRoof(f, dU0, dV0, dU1, dV1, Y0 + dH + 0.004, 0.065, roof, { kind: 'gable', overhang: 0.016, trim, gableWall: barn });
  bayDoorV(f, (dU0 + dU1) * 0.5, dV1, Math.min(0.11, (dU1 - dU0) * 0.28), Y0 + 0.002, Y0 + dH * 0.76, DOOR_STEEL, trim);
  indBeacon(f, (dU0 + dU1) * 0.5, dV1 + 0.02, Y0 + dH - 0.015, SAFETY_AMBER, activeLit);

  detail(f, () => {
    propLadder(f, bU + bR, hv * 0.04, 1, 0, Y0 + 0.01, Y0 + bH - 0.02, roof);
    propPallet(f, hu * 0.52, hv * 0.58, Y0, wc(rgb('#d8bc74')), 2);
    if (!boarded) propCart(f, -hu * 0.48, hv * 0.74, Y0, wc(rgb('#7c5838')), wc(rgb('#dcc278')));
  });
}

/** 19. Spice Roasting & Tea Packing Plant: ochre-stucco & forest-green hall, twin copper aroma cowls & glazed packing deck. */
export function buildSpiceRoastingTeaPlant(lot: Lot): void {
  const { f, hu, hv, boarded, activeLit, wc, seed } = mkCtx(lot, 929);
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#8c8478')), 0, Y0);
  yardDress(lot);
  const ochre = wc(rgb('#d6a866'));
  const forest = wc(rgb('#2f644e'));
  const copper = wc(rgb('#c67a44'));
  const roof = wc(rgb('#3f6e54'));

  // Main spice-roasting hall with forest-green trim
  const u0 = -hu * 0.86, u1 = hu * 0.86, v0 = -hv * 0.74, v1 = hv * 0.24;
  const topY = windowedBlock(f, u0, v0, u1, v1, Y0, 2, {
    wall: ochre, trim: forest, roof, lit: activeLit, boarded, parapet: false, clutter: false, office: true,
  }, seed);
  const roofTop = pitchedRoof(f, u0, v0, u1, v1, topY, 0.095, roof, { kind: 'hip', overhang: 0.022, trim: forest });

  // Twin gleaming copper aroma-roaster vent cowls along roof ridge
  const vm = (v0 + v1) * 0.5;
  for (const cu of [-hu * 0.34, hu * 0.34]) {
    f.cyl(f.b.m, cu, roofTop - 0.012, vm, 0.044, 0.088, copper, 10, 0.036);
    f.dome(f.b.m, cu, roofTop + 0.078, vm, 0.056, shade(copper, 1.08), 10, 4, 0.52);
  }

  // Front glazed tea-blending & tasting mezzanine veranda on +v
  const mU0 = -hu * 0.58, mU1 = hu * 0.58, mV0 = v1 + 0.006, mV1 = hv * 0.46;
  const mH = FLOOR_H * 1.1;
  f.rbox(f.b.g, mU0, mV0, mU1, mV1, Y0 + 0.016, mH - 0.018, dayGlassTint(wc(IND_GLASS), WARM_LIT, activeLit > 0, 0.15), { e: activeLit > 0 ? 0.21 : 0 });
  f.rbox(f.b.s, mU0 - 0.012, mV0 - 0.004, mU1 + 0.012, mV1 + 0.014, Y0, 0.014, forest);
  f.rbox(f.b.s, mU0 - 0.014, mV0 - 0.004, mU1 + 0.014, mV1 + 0.016, Y0 + mH + 0.002, 0.018, forest);
  indBeacon(f, 0, mV1 + 0.02, Y0 + mH + 0.004, SAFETY_AMBER, activeLit);

  detail(f, () => {
    // Burlap spice-sack pallets & vintage delivery lorry
    propPallet(f, -hu * 0.58, hv * 0.68, Y0, wc(rgb('#c8a264')), 2);
    propPallet(f, -hu * 0.32, hv * 0.68, Y0, wc(rgb('#b8683a')), 1);
    if (!boarded) {
      if (lot.era >= 4) lorry(f, hu * 0.32, hv * 0.7, Y0, true, ochre, forest);
      else propCart(f, hu * 0.32, hv * 0.7, Y0, wc(rgb('#7e5a3c')), ochre);
    }
  });
}

/** 20. Automated Bottling & Beverage Hall: white-cobalt bottling plant, glazed conveyor gallery & 4 stainless bright-tanks. */
export function buildAutomatedBottlingHall(lot: Lot): void {
  const { f, hu, hv, boarded, activeLit, wc, seed } = mkCtx(lot, 937);
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#747a7e')), 0, Y0);
  yardDress(lot);
  const white = wc(rgb('#e6ecf2'));
  const cobalt = wc(rgb('#265a96'));
  const steel = wc(rgb('#c2ccd6'));
  const roof = wc(rgb('#6c7884'));
  const glassCol = dayGlassTint(wc(IND_GLASS), COOL_LIT, activeLit > 0, 0.15);

  // Main white bottling hall
  const u0 = -hu * 0.86, u1 = hu * 0.32, v0 = -hv * 0.78, v1 = hv * 0.24;
  const h = FLOOR_H * 2.0;
  f.rbox(f.b.s, u0, v0, u1, v1, Y0, h, white, { top: roof });
  f.rbox(f.b.s, u0, v1 + 0.002, u1, v1 + 0.016, Y0 + h - 0.042, 0.028, cobalt);
  windowsAround(f, u0, v0, u1, v1, [Y0 + FLOOR_H * 1.12], seed, { lit: activeLit, winH: 0.04, office: true }, [2, 3]);

  // Sweeping glazed bottling-conveyor viewing gallery along +v
  f.rbox(f.b.g, u0 + 0.06, v1 + 0.004, u1 - 0.06, v1 + 0.072, Y0 + 0.02, FLOOR_H * 1.08, glassCol, { e: activeLit > 0 ? 0.21 : 0 });
  f.rbox(f.b.s, u0 + 0.04, v1 + 0.004, u1 - 0.04, v1 + 0.084, Y0, 0.016, cobalt);
  f.rbox(f.b.s, u0 + 0.04, v1 + 0.004, u1 - 0.04, v1 + 0.084, Y0 + FLOOR_H * 1.1 + 0.024, 0.016, white);
  ledStripV(f, u0 + 0.06, u1 - 0.06, v1 + 0.084, Y0 + FLOOR_H * 1.1 + 0.026, 0.01, CLEAN_CYAN, activeLit);

  // Parapet & rooftop chillers
  const rY = Y0 + h + 0.004;
  parapet(f, u0 + 0.01, v0 + 0.01, u1 - 0.01, v1 - 0.01, rY, 0.022, 0.014, white);
  hvac(f, -hu * 0.44, -hv * 0.32, rY, 0.14, 0.1, 0.044, steel);
  hvac(f, -hu * 0.04, -hv * 0.32, rY, 0.14, 0.1, 0.044, steel);

  // Cluster of 4 gleaming stainless vertical bright-tanks on +u flank + overhead transfer pipe
  const tR = Math.min(0.066, hu * 0.12);
  const tH = FLOOR_H * 2.15;
  for (const tu of [hu * 0.52, hu * 0.74]) {
    for (const tv of [-hv * 0.54, -hv * 0.08]) {
      f.cyl(f.b.m, tu, Y0, tv, tR, tH, steel, 10);
      f.dome(f.b.m, tu, Y0 + tH + 0.002, tv, tR, shade(steel, 1.06), 10, 4, 0.5);
    }
  }
  f.hcylU(f.b.m, u1 - 0.02, hu * 0.74, -hv * 0.32, Y0 + tH * 0.78, 0.016, cobalt, 8);

  detail(f, () => {
    propValve(f, hu * 0.52, hv * 0.02, Y0 + 0.06);
    propPallet(f, -hu * 0.54, hv * 0.64, Y0, cobalt, 2);
    if (!boarded) {
      lorry(f, hu * 0.24, hv * 0.66, Y0, true, white, cobalt);
      propForklift(f, -hu * 0.22, hv * 0.66, Y0, 1, wc(rgb('#e09a2a')));
    }
  });
}

/** 21. Carbon-Fiber Technical Loom: dark-slate & silver ribbed barrel-vault weave hall with exterior tension fins & resin tanks. */
export function buildCarbonFiberLoomPlant(lot: Lot): void {
  const { f, hu, hv, boarded, activeLit, wc, seed } = mkCtx(lot, 941);
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#6f7478')), 0, Y0);
  yardDress(lot);
  const slate = wc(rgb('#5f6c78'));
  const silver = wc(rgb('#c8d2dc'));
  const roof = wc(rgb('#6a7682'));

  // Main ribbed barrel-vault loom hall (vault axis along V)
  const u0 = -hu * 0.84, u1 = hu * 0.38, v0 = -hv * 0.78, v1 = hv * 0.28;
  const h = FLOOR_H * 1.7;
  f.rbox(f.b.s, u0, v0, u1, v1, Y0, h, slate);
  windowsAround(f, u0, v0, u1, v1, [Y0 + FLOOR_H * 0.88], seed, { lit: activeLit, winH: 0.038, office: true }, [2, 3]);
  const bY = Y0 + h + 0.004;
  f.barrelV(f.b.m, u0, u1, v0 - 0.008, v1 + 0.008, bY, 0.12, roof, 10, 0, silver);
  for (let i = 0; i < 4; i++) {
    const rv = v0 + 0.06 + i * ((v1 - v0 - 0.12) / 3);
    barrelRibV(f, f.b.m, u0, u1, rv - 0.008, rv + 0.008, bY, 0.12, silver, 10, 0.008, -0.002);
  }
  // Exterior steel tension-frame buttresses along -u wall
  for (let i = 0; i < 3; i++) {
    const pv = v0 + 0.1 + i * ((v1 - v0 - 0.2) / 2);
    emitStrut(f, f.b.m, [u0 - 0.035, Y0, pv], [u0 - 0.004, Y0 + h * 0.9, pv], 0.008, silver);
  }
  bayDoorV(f, (u0 + u1) * 0.5, v1, Math.min(0.14, (u1 - u0) * 0.24), Y0 + 0.002, Y0 + h * 0.72, DOOR_STEEL, silver);
  ledStripV(f, u0 + 0.04, u1 - 0.04, v1, Y0 + h - 0.022, 0.012, CLEAN_CYAN, activeLit);

  // Horizontal carbon-resin sizing tanks on cradles on +u flank
  const tU0 = u1 + 0.06, tU1 = hu * 0.84;
  for (const tv of [-hv * 0.48, -hv * 0.08]) {
    f.hcylU(f.b.m, tU0, tU1, tv, Y0 + 0.068, 0.048, silver, 10);
    f.box(f.b.m, tU0 + 0.04, Y0, tv, 0.018, 0.03, 0.072, slate);
    f.box(f.b.m, tU1 - 0.04, Y0, tv, 0.018, 0.03, 0.072, slate);
  }

  detail(f, () => {
    propValve(f, tU0 - 0.01, -hv * 0.08, Y0 + 0.06);
    propBollards(f, [[(u0 + u1) * 0.5 - 0.16, v1 + 0.045], [(u0 + u1) * 0.5 + 0.16, v1 + 0.045]], Y0, silver);
    if (!boarded) {
      propForklift(f, -hu * 0.44, hv * 0.64, Y0, 1, silver);
      propPallet(f, hu * 0.36, hv * 0.64, Y0, slate);
    }
  });
}

/** 22. Cultured-Protein Bioreactor Kitchen: birch-and-white bio-food plant, glazed cylindrical fermentation atrium & solar herb trellis. */
export function buildCulturedProteinKitchen(lot: Lot): void {
  const { f, hu, hv, boarded, activeLit, wc, seed } = mkCtx(lot, 947);
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#7f8a76')), 0, Y0);
  yardDress(lot);
  const white = wc(rgb('#eaeee8'));
  const birch = wc(rgb('#cfa674'));
  const sage = wc(rgb('#4d8e74'));
  const steel = wc(rgb('#cad4dc'));
  const glassCol = dayGlassTint(wc(rgb('#5c8882')), COOL_LIT, activeLit > 0, 0.15);

  // Main Scandinavian birch-and-white clean-food kitchen wing
  const u0 = -hu * 0.86, u1 = hu * 0.24, v0 = -hv * 0.76, v1 = hv * 0.28;
  const h = FLOOR_H * 1.9;
  f.rbox(f.b.s, u0, v0, u1, v1, Y0, h, white, { top: wc(rgb('#78847e')) });
  f.rbox(f.b.s, u0, v1 + 0.002, u1, v1 + 0.014, Y0 + h - 0.036, 0.024, birch);
  windowsAround(f, u0, v0, u1, v1, [Y0 + FLOOR_H * 0.96], seed, { lit: activeLit, winH: 0.042, office: true }, [0, 2, 3]);

  // Rooftop green-herb trellis canopy & parapet
  const rY = Y0 + h + 0.004;
  parapet(f, u0 + 0.01, v0 + 0.01, u1 - 0.01, v1 - 0.01, rY, 0.022, 0.014, white);
  f.rbox(f.b.s, u0 + 0.06, v0 + 0.06, u1 - 0.06, v1 - 0.06, rY, 0.018, sage);
  for (let i = 0; i < 3; i++) {
    const tu = u0 + 0.1 + i * ((u1 - u0 - 0.2) / 2);
    f.rbox(f.b.s, tu - 0.008, v0 + 0.05, tu + 0.008, v1 - 0.05, rY + 0.024, 0.012, birch);
  }

  // Tall glazed cylindrical bioreactor atrium on +u flank with spandrel ring, vertical birch ribs & rooftop stainless fermenter
  const aU = hu * 0.56, aV = -hv * 0.2;
  const aR = Math.min(0.24, hu * 0.28);
  const aH = FLOOR_H * 2.25;
  f.cyl(f.b.s, aU, Y0, aV, aR + 0.01, 0.026, birch, 12);
  f.cyl(f.b.g, aU, Y0 + 0.028, aV, aR, aH - 0.03, glassCol, 12, aR, undefined, activeLit > 0 ? 0.2 : 0);
  propHoop(f, aU, aV, Y0 + FLOOR_H * 1.15, aR + 0.006, 0.02, white, 12);
  for (let i = 0; i < 4; i++) {
    const ang = Math.PI * 0.25 + i * Math.PI * 0.5;
    f.box(f.b.s, aU + Math.cos(ang) * (aR + 0.006), Y0 + 0.03, aV + Math.sin(ang) * (aR + 0.006), 0.014, aH - 0.034, 0.014, birch);
  }
  f.cyl(f.b.s, aU, Y0 + aH + 0.002, aV, aR + 0.012, 0.022, white, 12);
  // Gleaming domed stainless fermenter mounted visibly atop raised collar with overhead transfer pipe to main kitchen
  const colY = Y0 + aH + 0.026;
  const fermR = aR * 0.52;
  f.cyl(f.b.s, aU, colY, aV, aR * 0.68, 0.018, sage, 10);
  f.cyl(f.b.m, aU, colY + 0.02, aV, fermR, 0.088, steel, 10);
  f.dome(f.b.m, aU, colY + 0.11, aV, fermR, shade(steel, 1.06), 10, 4, 0.52);
  propHoop(f, aU, aV, colY + 0.062, fermR + 0.003, 0.01, sage, 10);
  f.cyl(f.b.m, u1 - 0.05, rY + 0.02, aV, 0.016, colY + 0.055 - (rY + 0.02), steel, 8);
  f.hcylU(f.b.m, u1 - 0.05, aU, aV, colY + 0.055, 0.015, steel, 8);
  ledStripV(f, u0 + 0.06, u1 - 0.06, v1, Y0 + h - 0.01, 0.012, BIO_EMERALD, activeLit);

  detail(f, () => {
    propVent(f, u0 + 0.08, v0 + 0.08, rY + 0.02, steel);
    if (!boarded) {
      car(f, -hu * 0.42, hv * 0.64, true, white, Y0);
      lampPost(f, hu * 0.56, hv * 0.66, Y0, 0.09, activeLit > 0);
    }
  });
}

// ============================================================================
// GROUP C: WAREHOUSES, FREIGHT & LOGISTICS (9)
// ============================================================================

/** 23. Timber-Framed Wharf Goods Shed: heavy post-and-beam oak shed, deep eaves with knee braces & raised plank dock. */
export function buildWharfTimberGoodsShed(lot: Lot): void {
  const { f, hu, hv, boarded, activeLit, wc, seed } = mkCtx(lot, 953);
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#827c72')), 0, Y0);
  yardDress(lot, true);
  const oak = wc(rgb('#78563c'));
  const plank = wc(rgb('#9b7854'));
  const roof = wc(rgb('#a45a40'));
  const trim = wc(rgb('#dcd4c4'));

  // Raised timber wharf platform across building footprint + front apron
  const u0 = -hu * 0.86, u1 = hu * 0.86, v0 = -hv * 0.74, v1 = hv * 0.18;
  const deckH = 0.036;
  f.rbox(f.b.s, u0, v0, u1, hv * 0.44, Y0, deckH, shade(plank, 0.84), { top: plank });

  // Heavy post-and-beam timber goods hall atop wharf deck
  const bY = Y0 + deckH + 0.004;
  const h = FLOOR_H * 1.6;
  f.rbox(f.b.s, u0 + 0.02, v0 + 0.02, u1 - 0.02, v1, bY, h, oak);
  windowsAround(f, u0 + 0.02, v0 + 0.02, u1 - 0.02, v1, [bY + h * 0.56], seed, { lit: activeLit, winH: 0.036, office: true }, [1, 2, 3]);
  // Wide overhanging pitched slate roof shading front loading apron
  pitchedRoof(f, u0 + 0.01, v0 + 0.01, u1 - 0.01, hv * 0.34, bY + h + 0.004, 0.095, roof, {
    kind: 'gable', overhang: 0.022, trim, gableWall: oak,
  });
  roofStrips(f, u0, u1, hv * 0.34 + 0.022, bY + h + 0.018, (v0 + 0.01 + hv * 0.34) / 2, bY + h + 0.113, 11, shade(roof, 0.8));

  // Diagonal timber knee-brace struts supporting front overhanging canopy
  for (const bu of [-hu * 0.56, 0, hu * 0.56]) {
    emitStrut(f, f.b.s, [bu, bY + h * 0.56, v1 + 0.004], [bu, bY + h - 0.004, hv * 0.3], 0.009, trim);
  }
  // Twin sliding barn cargo doors on +v
  const dHalf = Math.min(0.11, (u1 - u0) * 0.14);
  bayDoorV(f, -hu * 0.36, v1, dHalf, bY + 0.002, bY + h * 0.78, DOOR_STEEL, trim);
  bayDoorV(f, hu * 0.36, v1, dHalf, bY + 0.002, bY + h * 0.78, DOOR_STEEL, trim);
  indBeacon(f, 0, v1 + 0.02, bY + h * 0.86, SAFETY_AMBER, activeLit);

  detail(f, () => {
    cargoCrates(f, -hu * 0.48, hv * 0.68, Y0, seed, { scale: 0.85 });
    propPallet(f, hu * 0.06, hv * 0.66, Y0, wc(rgb('#c49c68')), 2);
    if (!boarded) {
      propCart(f, hu * 0.52, hv * 0.68, Y0, oak, wc(rgb('#d2bc92')));
      lampPost(f, -hu * 0.74, hv * 0.68, Y0, 0.09, activeLit > 0);
    }
  });
}

/** 24. Brick Canal-Side Bonded Warehouse: 3-story red-brick bonded store, arched loading bays & projecting hoist lucarne. */
export function buildCanalBondedWarehouse(lot: Lot): void {
  const { f, hu, hv, boarded, activeLit, wc, seed } = mkCtx(lot, 967);
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#7e7870')), 0, Y0);
  yardDress(lot);
  const brick = wc(rgb('#8c3e32'));
  const stone = wc(rgb('#d2c8b4'));
  const roof = wc(rgb('#4d545d'));
  const iron = wc(rgb('#5c6672'));

  // 3-story stately brick bonded warehouse block (clean front center for arched loading bays)
  const u0 = -hu * 0.86, u1 = hu * 0.86, v0 = -hv * 0.76, v1 = hv * 0.32;
  const h = FLOOR_H * 3.05;
  f.rbox(f.b.s, u0, v0, u1, v1, Y0, h, brick, { top: roof });
  f.rbox(f.b.s, u0 - 0.006, v0 - 0.006, u1 + 0.006, v1 + 0.006, Y0 + FLOOR_H * 0.96, 0.014, stone);
  windowsAround(f, u0, v0, u1, v1, [Y0 + FLOOR_H * 1.2, Y0 + FLOOR_H * 2.15], seed, { lit: activeLit, winH: 0.042, office: true }, [1, 2, 3]);
  windowsAround(f, u0, v0, u1, v1, [Y0 + FLOOR_H * 0.24], seed + 5, { lit: activeLit, winH: 0.042, office: true }, [1, 2, 3]);
  windowRows(f, u0, v0, u1, v1, 0, [Y0 + FLOOR_H * 1.2], seed + 9, { lit: activeLit, winH: 0.042, office: true });
  const topY = Y0 + h;

  // Parapet + pitched slate monitor skylight on 5th facade
  const rY = topY + 0.004;
  parapet(f, u0 + 0.01, v0 + 0.01, u1 - 0.01, v1 - 0.01, rY, 0.026, 0.016, stone);
  litSkylightPrismU(
    f,
    u0 + 0.14,
    u1 - 0.14,
    v0 + 0.14,
    v1 - 0.14,
    rY,
    0.068,
    dayGlassTint(wc(IND_GLASS), WARM_LIT, activeLit > 0, 0.15),
    roof,
    activeLit > 0 ? 0.19 : 0
  );

  // Central projecting brick hoist lucarne gable rising above parapet on +v
  const lHw = Math.min(0.15, (u1 - u0) * 0.18);
  f.rbox(f.b.s, -lHw, v1 - 0.04, lHw, v1 + 0.032, topY - FLOOR_H * 0.6, FLOOR_H * 1.15, brick);
  pitchedRoof(f, -lHw, v1 - 0.04, lHw, v1 + 0.032, topY + FLOOR_H * 0.55 + 0.004, 0.062, roof, {
    kind: 'gable', ridgeU: false, overhang: 0.014, trim: stone, gableWall: brick,
  });
  // Cast-iron cathead hoist beam protruding from lucarne gable
  f.rbox(f.b.m, -0.01, v1 + 0.034, 0.01, v1 + 0.125, topY + FLOOR_H * 0.42, 0.016, iron);
  // Vertically aligned arched sack-loading bay doors on +v center
  archFace(f, f.b.s, 0, v1, 0, 1, 0, Math.min(0.08, lHw * 0.6), Y0 + 0.004, Y0 + FLOOR_H * 0.9, DOOR_STEEL, 0, 0.005);
  archFace(f, f.b.s, 0, v1 + 0.032, 0, 1, 0, Math.min(0.065, lHw * 0.52), topY - FLOOR_H * 0.45, topY + FLOOR_H * 0.32, DOOR_STEEL, 0, 0.005);
  indBeacon(f, 0, v1 + 0.052, topY + FLOOR_H * 0.34, SAFETY_AMBER, activeLit);

  detail(f, () => {
    // Timber cargo crates & stone bollards along canal apron
    propBollards(f, [[-hu * 0.56, hv * 0.68], [0, hv * 0.68], [hu * 0.56, hv * 0.68]], Y0, iron);
    cargoCrates(f, -hu * 0.42, hv * 0.52, Y0, seed, { scale: 0.85 });
    if (!boarded) {
      propPallet(f, hu * 0.42, hv * 0.52, Y0, wc(rgb('#c49a64')), 2);
      lampPost(f, -hu * 0.72, hv * 0.66, Y0, 0.095, activeLit > 0);
    }
  });
}

/** 25. Corrugated Agricultural Seed Depot: red-trimmed Quonset barrel-vault shed, galvanized hoppers & timber loading dock. */
export function buildCorrugatedSeedDepot(lot: Lot): void {
  const { f, hu, hv, boarded, activeLit, wc, seed } = mkCtx(lot, 971);
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#8c8678')), 0, Y0);
  yardDress(lot);
  const galv = wc(rgb('#bec6ce'));
  const red = wc(rgb('#a83e32'));
  const timber = wc(rgb('#886644'));
  const roof = wc(rgb('#7e8892'));

  // Main Quonset-style corrugated barrel-vault seed depot
  const u0 = -hu * 0.86, u1 = hu * 0.38, v0 = -hv * 0.76, v1 = hv * 0.24;
  const h = FLOOR_H * 1.1;
  f.rbox(f.b.s, u0, v0, u1, v1, Y0, h, galv);
  windowsAround(f, u0, v0, u1, v1, [Y0 + 0.036], seed, { lit: activeLit, winH: 0.036, office: true }, [2, 3]);
  const bY = Y0 + h + 0.004;
  f.barrelU(f.b.m, u0 - 0.008, u1 + 0.008, v0, v1, bY, 0.14, roof, 10, 0, red);
  for (let i = 0; i < 4; i++) {
    const ru = u0 + 0.06 + i * ((u1 - u0 - 0.12) / 3);
    barrelRibU(f, f.b.m, ru - 0.007, ru + 0.007, v0, v1, bY, 0.14, red, 10, 0.007, -0.002);
  }
  // Raised timber loading dock + outward-facing red lean-to awning with 3 knee-brace struts along +v
  f.rbox(f.b.s, u0 + 0.02, v1 + 0.008, u1 - 0.02, hv * 0.44, Y0, 0.032, timber);
  f.quad(
    f.b.s,
    [u0 + 0.02, Y0 + h - 0.028, hv * 0.44],
    [u1 - 0.02, Y0 + h - 0.028, hv * 0.44],
    [u1 - 0.02, Y0 + h, v1 + 0.006],
    [u0 + 0.02, Y0 + h, v1 + 0.006],
    red
  );
  for (const bu of [u0 + 0.04, u0 + (u1 - u0) * 0.62, u1 - 0.04]) {
    emitStrut(f, f.b.s, [bu, Y0 + h * 0.54, v1 + 0.008], [bu, Y0 + h - 0.024, hv * 0.41], 0.007, timber);
  }
  bayDoorV(f, u0 + (u1 - u0) * 0.32, v1, Math.min(0.105, (u1 - u0) * 0.18), Y0 + 0.034, Y0 + h - 0.012, DOOR_STEEL, red);

  // Twin conical galvanized bulk-seed hoppers on steel stilts with hoops & grain-auger transfer tubes from Quonset ridge
  const hU = hu * 0.66;
  const hR = Math.min(0.1, hu * 0.19);
  const qMidU = (u0 + u1) * 0.5;
  const qMidV = (v0 + v1) * 0.5;
  for (const hV of [-hv * 0.46, -hv * 0.02]) {
    for (const [du, dv] of [[-0.04, -0.04], [0.04, -0.04], [-0.04, 0.04], [0.04, 0.04]]) {
      f.box(f.b.m, hU + du, Y0, hV + dv, 0.012, 0.075, 0.012, wc(rgb('#545d66')));
    }
    f.cyl(f.b.m, hU, Y0 + 0.078, hV, 0.026, 0.065, galv, 10, hR);
    f.cyl(f.b.m, hU, Y0 + 0.146, hV, hR, 0.11, galv, 10, hR);
    f.cyl(f.b.m, hU, Y0 + 0.258, hV, hR * 1.05, 0.046, red, 10, 0.01);
    propHoop(f, hU, hV, Y0 + 0.175, hR + 0.003, 0.009, red, 10);
    propHoop(f, hU, hV, Y0 + 0.225, hR + 0.003, 0.009, red, 10);
    emitStrut(f, f.b.m, [qMidU, bY + 0.132, qMidV], [hU, Y0 + 0.294, hV], 0.01, shade(galv, 0.92));
  }
  indBeacon(f, qMidU, v1 + 0.02, Y0 + h + 0.012, SAFETY_AMBER, activeLit);

  detail(f, () => {
    propLadder(f, hU + hR, -hv * 0.02, 1, 0, Y0 + 0.08, Y0 + 0.255, wc(rgb('#545d66')), 0.006);
    propPallet(f, -hu * 0.54, hv * 0.66, Y0, wc(rgb('#d8c492')), 2);
    propPallet(f, -hu * 0.26, hv * 0.66, Y0, wc(rgb('#c8b482')), 1);
    if (!boarded) propCart(f, hu * 0.42, hv * 0.66, Y0, timber, wc(rgb('#d8c492')));
  });
}

/** 26. Multi-Story Sawtooth Freight House: buff-brick rail freight hall, 4-bay lit sawtooth roof & cantilevered steel dock canopy. */
export function buildSawtoothFreightHouse(lot: Lot): void {
  const { f, hu, hv, boarded, activeLit, wc, seed } = mkCtx(lot, 977);
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#706c66')), 0, Y0);
  yardDress(lot);
  const buff = wc(rgb('#c4aa82'));
  const iron = wc(rgb('#68808a'));
  const trim = wc(rgb('#8c4636'));
  const glassCol = dayGlassTint(wc(IND_GLASS), WARM_LIT, activeLit > 0, 0.15);

  // Two-story buff-brick freight house
  const u0 = -hu * 0.86, u1 = hu * 0.86, v0 = -hv * 0.78, v1 = hv * 0.24;
  const h = FLOOR_H * 2.1;
  f.rbox(f.b.s, u0, v0, u1, v1, Y0, h, buff, { top: iron });
  f.rbox(f.b.s, u0, v1 + 0.002, u1, v1 + 0.014, Y0 + h - 0.036, 0.024, trim);
  windowsAround(f, u0, v0, u1, v1, [Y0 + FLOOR_H * 1.15], seed, { lit: activeLit, winH: 0.04, office: true }, [0, 1, 2, 3]);

  // 4-bay lit north-light sawtooth roof spanning main hall
  litSawtoothU(f, u0 + 0.02, u1 - 0.02, v0 + 0.02, v1 - 0.02, Y0 + h + 0.004, 4, 0.068, iron, glassCol, activeLit > 0 ? 0.2 : 0);

  // Cantilevered steel loading canopy along +v suspended by diagonal iron tie-rods
  const canY = Y0 + FLOOR_H * 0.98;
  f.rbox(f.b.m, u0 + 0.02, v1 + 0.006, u1 - 0.02, hv * 0.46, canY, 0.016, iron);
  for (const tu of [-hu * 0.62, 0, hu * 0.62]) {
    emitStrut(f, f.b.m, [tu, canY + 0.095, v1 + 0.004], [tu, canY + 0.018, hv * 0.42], 0.006, trim);
  }
  // Three recessed rail-era freight dock bays
  const dHalf = Math.min(0.085, (u1 - u0) * 0.1);
  for (const du of [-hu * 0.52, 0, hu * 0.52]) {
    bayDoorV(f, du, v1, dHalf, Y0 + 0.002, Y0 + FLOOR_H * 0.84, DOOR_STEEL, trim);
  }
  indBeacon(f, 0, v1 + 0.02, Y0 + h - 0.014, SAFETY_AMBER, activeLit);

  detail(f, () => {
    // Ground rail spur tracks + freight crates & forklift along loading apron
    f.rbox(f.b.m, -hu * 0.82, hv * 0.62, hu * 0.82, hv * 0.64, Y0, 0.008, iron);
    f.rbox(f.b.m, -hu * 0.82, hv * 0.76, hu * 0.82, hv * 0.78, Y0, 0.008, iron);
    cargoCrates(f, -hu * 0.44, hv * 0.52, Y0, seed, { scale: 0.82 });
    if (!boarded) {
      if (lot.era >= 4) propForklift(f, hu * 0.44, hv * 0.54, Y0, -1, wc(rgb('#d89428')));
      else propCart(f, hu * 0.44, hv * 0.54, Y0, trim, buff);
    }
  });
}

/** 27. Tilted-Roof Parcel Cross-Dock: dynamic monopitch steel-and-glass parcel hub, amber branding stripe & 3 dock bays. */
export function buildTiltedRoofCrossDock(lot: Lot): void {
  const { f, hu, hv, boarded, activeLit, wc, seed } = mkCtx(lot, 983);
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#767a7a')), 0, Y0);
  yardDress(lot, true);
  const charcoal = wc(rgb('#5f6c78'));
  const silver = wc(rgb('#cfd6de'));
  const amber = wc(rgb('#e09428'));
  const glassCol = dayGlassTint(wc(IND_GLASS), COOL_LIT, activeLit > 0, 0.15);

  // Main cross-dock hall with sloped monopitch roof rising dramatically toward +v front
  const u0 = -hu * 0.88, u1 = hu * 0.88, v0 = -hv * 0.76, v1 = hv * 0.22;
  const hLow = FLOOR_H * 1.45;
  const rise = 0.12;
  f.rbox(f.b.s, u0, v0, u1, v1, Y0, hLow, silver);
  // Clerestory glass band under tall front +v eave + opaque side triangles
  const rY = Y0 + hLow + 0.004;
  f.face(f.b.g, 0, v1, 0, 1, -(u1 - u0) * 0.47, (u1 - u0) * 0.47, rY + 0.004, rY + rise - 0.012, glassCol, activeLit > 0 ? 0.22 : 0, 0.004);
  f.tri(f.b.s, [u0, rY, v0], [u0, rY, v1], [u0, rY + rise, v1], charcoal);
  f.tri(f.b.s, [u1, rY, v1], [u1, rY, v0], [u1, rY + rise, v1], charcoal);
  // Bold overhanging tilted steel roof plane (extending out over front dock doors)
  const ovV1 = v1 + 0.075;
  const ovRise = rise * ((ovV1 - v0) / (v1 - v0));
  f.quad(f.b.m, [u0 - 0.018, rY + ovRise, ovV1], [u1 + 0.018, rY + ovRise, ovV1], [u1 + 0.018, rY, v0 - 0.014], [u0 - 0.018, rY, v0 - 0.014], charcoal);
  // Amber express-courier fascia stripe along front edge
  f.rbox(f.b.s, u0, v1 + 0.002, u1, v1 + 0.016, Y0 + hLow - 0.036, 0.024, amber);

  // Three recessed parcel dock-leveler bays with dock seals
  const dHalf = Math.min(0.082, (u1 - u0) * 0.1);
  for (const du of [-hu * 0.54, 0, hu * 0.54]) {
    bayDoorV(f, du, v1, dHalf, Y0 + 0.002, Y0 + FLOOR_H * 0.92, DOOR_STEEL, charcoal);
  }
  windowsAround(f, u0, v0, u1, v1, [Y0 + FLOOR_H * 0.8], seed, { lit: activeLit, winH: 0.036, office: true }, [1, 3]);
  ledStripV(f, -hu * 0.62, hu * 0.62, v1, Y0 + hLow - 0.008, 0.01, SAFETY_AMBER, activeLit);

  detail(f, () => {
    propBollards(f, [[-hu * 0.36, v1 + 0.045], [hu * 0.36, v1 + 0.045]], Y0, amber);
    if (!boarded) {
      lorry(f, -hu * 0.36, hv * 0.66, Y0, true, silver, amber);
      propForklift(f, hu * 0.44, hv * 0.66, Y0, -1, amber);
    }
  });
}

/** 28. Automated Pallet Shuttle Vault: tall fluted silver AS/RS storage cube, cyan-lit elevator core & dispatch annex. */
export function buildPalletShuttleVault(lot: Lot): void {
  const { f, hu, hv, boarded, activeLit, wc, seed } = mkCtx(lot, 991);
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#6f7478')), 0, Y0);
  yardDress(lot);
  const silver = wc(rgb('#c4ced8'));
  const navy = wc(rgb('#3a5c84'));
  const white = wc(rgb('#e6ecf0'));
  const roof = wc(rgb('#6a7682'));
  const glassCol = dayGlassTint(wc(IND_GLASS), COOL_LIT, activeLit > 0, 0.15);

  // Tall automated AS/RS pallet-shuttle vault cube
  const u0 = -hu * 0.84, u1 = hu * 0.34, v0 = -hv * 0.78, v1 = hv * 0.24;
  const h = FLOOR_H * 3.35;
  f.rbox(f.b.s, u0, v0, u1, v1, Y0, h, silver, { top: roof });
  // Vertical exterior structural steel ribs on +v and -u walls (clear of roof/pad)
  for (let i = 0; i < 4; i++) {
    const ru = u0 + 0.05 + i * ((u1 - u0 - 0.1) / 3);
    f.rbox(f.b.m, ru - 0.01, v1 + 0.002, ru + 0.01, v1 + 0.018, Y0 + 0.004, h - 0.008, navy);
  }
  for (let i = 0; i < 3; i++) {
    const rv = v0 + 0.08 + i * ((v1 - v0 - 0.16) / 2);
    f.rbox(f.b.m, u0 - 0.018, rv - 0.01, u0 - 0.002, rv + 0.01, Y0 + 0.004, h - 0.008, navy);
  }
  // Glazed vertical AS/RS lift shaft on +u corner seated on solid ground sill plinth + horizontal spandrel mullions
  const sU0 = u1 + 0.006, sU1 = u1 + 0.12, sV0 = -hv * 0.56, sV1 = hv * 0.04;
  f.rbox(f.b.s, sU0 - 0.004, sV0 - 0.004, sU1 + 0.004, sV1 + 0.004, Y0, 0.016, navy);
  f.rbox(f.b.g, sU0, sV0, sU1, sV1, Y0 + 0.018, h - 0.022, glassCol, { e: activeLit > 0 ? 0.2 : 0 });
  for (const t of [0.28, 0.54, 0.8]) {
    f.rbox(f.b.m, sU0 - 0.004, sV0 - 0.004, sU1 + 0.004, sV1 + 0.004, Y0 + h * t, 0.014, navy);
  }
  f.rbox(f.b.m, sU0 - 0.006, sV0 - 0.006, sU1 + 0.006, sV1 + 0.006, Y0 + h + 0.002, 0.02, navy);
  // Glowing cyan rack-shuttle indicator strip proud of vertical ribs along front of vault
  ledStripV(f, u0 + 0.02, u1 - 0.02, v1 + 0.018, Y0 + h - 0.032, 0.014, CLEAN_CYAN, activeLit);

  // Rooftop parapet, HVAC & tilted solar array on vault roof
  const rY = Y0 + h + 0.004;
  parapet(f, u0 + 0.01, v0 + 0.01, u1 - 0.01, v1 - 0.01, rY, 0.024, 0.014, navy);
  hvac(f, -hu * 0.44, -hv * 0.42, rY, 0.13, 0.1, 0.042, silver);
  f.quad(f.b.m, [u0 + 0.18, rY + 0.012, hv * 0.06], [u1 - 0.06, rY + 0.012, hv * 0.06], [u1 - 0.06, rY + 0.048, -hv * 0.14], [u0 + 0.18, rY + 0.048, -hv * 0.14], wc(rgb('#365278')));

  // Low white dispatch annex on +u/+v side
  const aU0 = sU1 + 0.01, aU1 = hu * 0.86, aV0 = -hv * 0.56, aV1 = hv * 0.32;
  const aH = FLOOR_H * 1.25;
  const dHalf = Math.min(0.11, (u1 - u0) * 0.22);
  f.rbox(f.b.s, aU0, aV0, aU1, aV1, Y0, aH, white, { top: roof });
  windowRows(f, aU0, aV0, aU1, aV1, 0, [Y0 + FLOOR_H * 0.55], seed, { lit: activeLit, winH: 0.038, office: true });
  bayDoorV(f, (u0 + u1) * 0.5, v1, dHalf, Y0 + 0.002, Y0 + FLOOR_H * 0.88, DOOR_STEEL, navy);

  detail(f, () => {
    propVent(f, hu * 0.08, -hv * 0.54, rY, silver);
    propStripes(f, (u0 + u1) * 0.5, v1 + 0.022, 0, 1, -dHalf, dHalf, Y0 + FLOOR_H * 0.88 + 0.011, Y0 + FLOOR_H * 0.88 + 0.021, 0.003);
    propBollards(
      f,
      [
        [(u0 + u1) * 0.5 - dHalf - 0.02, v1 + 0.045],
        [(u0 + u1) * 0.5 + dHalf + 0.02, v1 + 0.045],
      ],
      Y0,
      wc(rgb('#e0a028'))
    );
    propPallet(f, -hu * 0.52, hv * 0.64, Y0, white, 2);
    if (!boarded) {
      lorry(f, hu * 0.26, hv * 0.66, Y0, true, white, navy);
      propRail(f, aU0 + 0.02, aV1 - 0.02, aU1 - 0.02, aV1 - 0.02, Y0 + aH + 0.004, navy, 0.02);
    }
  });
}

/** 29. Refrigerated Seafood Cold-Hub: ice-white insulated cold-chain store, oceanic teal trim & rooftop condenser bank. */
export function buildSeafoodColdHub(lot: Lot): void {
  const { f, hu, hv, boarded, activeLit, wc, seed } = mkCtx(lot, 997);
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#7c848a')), 0, Y0);
  yardDress(lot);
  const ice = wc(rgb('#e8eff4'));
  const teal = wc(rgb('#2a7c88'));
  const steel = wc(rgb('#b8c6d2'));
  const roof = wc(rgb('#788894'));

  // Main insulated cold-storage vault
  const u0 = -hu * 0.86, u1 = hu * 0.86, v0 = -hv * 0.78, v1 = hv * 0.24;
  const h = FLOOR_H * 2.05;
  f.rbox(f.b.s, u0, v0, u1, v1, Y0, h, ice, { top: roof });
  f.rbox(f.b.s, u0, v1 + 0.002, u1, v1 + 0.016, Y0 + h - 0.044, 0.03, teal);
  windowsAround(f, u0, v0, u1, v1, [Y0 + h * 0.64], seed, { lit: activeLit, winH: 0.036, office: true }, [1, 3]);

  // Bold insulated freezer bay doors with cyan thermal-curtain beacons
  const dHalf = Math.min(0.095, (u1 - u0) * 0.12);
  for (const du of [-hu * 0.46, hu * 0.08]) {
    bayDoorV(f, du, v1, dHalf, Y0 + 0.002, Y0 + FLOOR_H * 0.94, DOOR_STEEL, teal);
  }
  // Glazed cold-chain QC office corner on +u/+v seated on solid ground sill plinth
  const oU0 = hu * 0.42, oU1 = u1 - 0.03;
  f.rbox(f.b.s, oU0 - 0.006, v1 + 0.004, oU1 + 0.006, v1 + 0.074, Y0, 0.016, teal);
  f.rbox(f.b.g, oU0, v1 + 0.004, oU1, v1 + 0.068, Y0 + 0.018, FLOOR_H * 1.15, dayGlassTint(wc(IND_GLASS), COOL_LIT, activeLit > 0, 0.15), { e: activeLit > 0 ? 0.21 : 0 });
  f.rbox(f.b.s, oU0 - 0.008, v1 + 0.004, oU1 + 0.008, v1 + 0.078, Y0 + FLOOR_H * 1.17 + 0.018, 0.016, teal);
  ledStripV(f, -hu * 0.62, hu * 0.26, v1, Y0 + h - 0.01, 0.012, CLEAN_CYAN, activeLit);

  // Prominent rooftop ammonia-condenser fan bank + frosted horizontal brine pipes
  const rY = Y0 + h + 0.004;
  parapet(f, u0 + 0.01, v0 + 0.01, u1 - 0.01, v1 - 0.01, rY, 0.024, 0.014, ice);
  for (const cu of [-hu * 0.52, -hu * 0.16, hu * 0.2, hu * 0.54]) {
    f.box(f.b.m, cu, rY, -hv * 0.46, 0.11, 0.056, 0.11, steel);
    f.cyl(f.b.m, cu, rY + 0.058, -hv * 0.46, 0.038, 0.012, teal, 8);
  }
  f.hcylU(f.b.m, -hu * 0.64, hu * 0.64, -hv * 0.1, rY + 0.036, 0.024, ice, 10);

  detail(f, () => {
    // Refrigerated reefer container & cold-chain lorry in forecourt
    if (!boarded) {
      container(f, -hu * 0.48, Y0, hv * 0.66, true, ice);
      lorry(f, hu * 0.34, hv * 0.66, Y0, true, ice, teal);
      propBollards(f, [[-hu * 0.62, v1 + 0.04], [-hu * 0.3, v1 + 0.04], [-hu * 0.08, v1 + 0.04], [hu * 0.24, v1 + 0.04]], Y0, teal);
    }
  });
}

/** 30. Intermodal Double-Stack Rail Shed: open steel-truss drive-through shed, yellow overhead bridge crane & stacked containers. */
export function buildIntermodalRailShed(lot: Lot): void {
  const { f, hu, hv, boarded, activeLit, wc, seed } = mkCtx(lot, 1009);
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#585e64')), 0, Y0);
  yardDress(lot);
  const steel = wc(rgb('#52606e'));
  const yellow = wc(rgb('#e0a028'));
  const roof = wc(rgb('#a0684c'));
  const glassCol = dayGlassTint(wc(IND_GLASS), COOL_LIT, activeLit > 0, 0.15);

  // Twin parallel rail tracks running full -u..+u across the shed floor
  for (const tv of [-hv * 0.36, -hv * 0.16, hv * 0.12, hv * 0.32]) {
    f.rbox(f.b.m, -hu * 0.88, tv - 0.008, hu * 0.88, tv + 0.008, Y0, 0.008, wc(rgb('#6e7680')));
  }

  // Open-ended high-clearance steel portal-truss shed spanning -u..+u
  const u0 = -hu * 0.84, u1 = hu * 0.84, v0 = -hv * 0.68, v1 = hv * 0.56;
  const colH = FLOOR_H * 2.25;
  for (let i = 0; i < 4; i++) {
    const cu = u0 + i * ((u1 - u0) / 3);
    f.box(f.b.m, cu, Y0, v0, 0.026, colH, 0.026, steel);
    f.box(f.b.m, cu, Y0, v1, 0.026, colH, 0.026, steel);
    emitStrut(f, f.b.m, [cu, Y0 + colH - 0.02, v0], [cu, Y0 + colH - 0.02, v1], 0.01, steel);
    emitStrut(f, f.b.m, [cu, Y0 + colH * 0.72, v0], [cu, Y0 + colH - 0.02, v0 + 0.09], 0.007, yellow);
    emitStrut(f, f.b.m, [cu, Y0 + colH * 0.72, v1], [cu, Y0 + colH - 0.02, v1 - 0.09], 0.007, yellow);
  }
  // High-bay translucent skylight canopy roof spanning portal trusses
  const rY = Y0 + colH + 0.004;
  f.rbox(f.b.m, u0 - 0.014, v0 - 0.016, u1 + 0.014, v1 + 0.016, rY, 0.018, roof);
  litSkylightPrismU(f, u0 + 0.06, u1 - 0.06, -hv * 0.34, hv * 0.22, rY + 0.022, 0.065, glassCol, steel, activeLit > 0 ? 0.21 : 0);

  // Signature bold yellow overhead traveling bridge crane girder + trolley cab inside shed
  const craneY = Y0 + colH * 0.74;
  f.rbox(f.b.m, -hu * 0.24, v0 + 0.02, -hu * 0.14, v1 - 0.02, craneY, 0.028, yellow);
  f.rbox(f.b.m, hu * 0.14, v0 + 0.02, hu * 0.24, v1 - 0.02, craneY, 0.028, yellow);
  f.box(f.b.g, 0, craneY - 0.036, -hv * 0.06, 0.072, 0.034, 0.058, glassCol, { e: activeLit > 0 ? 0.21 : 0 });
  f.box(f.b.m, 0, craneY, -hv * 0.06, 0.082, 0.014, 0.068, yellow);

  // Double-stacked intermodal shipping containers under the crane
  container(f, -hu * 0.36, Y0 + 0.01, -hv * 0.26, true, wc(rgb('#b84434')));
  container(f, -hu * 0.36, Y0 + 0.084, -hv * 0.26, true, wc(rgb('#2d6296')));
  container(f, hu * 0.36, Y0 + 0.01, hv * 0.22, true, wc(rgb('#387e5e')));
  indBeacon(f, -hu * 0.84, v1 + 0.018, Y0 + colH - 0.02, CLEAN_CYAN, activeLit);
  indBeacon(f, hu * 0.84, v1 + 0.018, Y0 + colH - 0.02, SAFETY_AMBER, activeLit);
  void seed;

  detail(f, () => {
    propBollards(f, [[-hu * 0.76, hv * 0.72], [hu * 0.76, hv * 0.72]], Y0, yellow);
    if (!boarded) {
      propForklift(f, hu * 0.32, hv * 0.72, Y0, -1, yellow);
      lampPost(f, -hu * 0.52, hv * 0.74, Y0, 0.095, activeLit > 0);
    }
  });
}

/** 31. Helipad Express Logistics Center: dark-graphite & sky-blue express hub crowned by circular rooftop helipad with 'H'. */
export function buildHelipadExpressCenter(lot: Lot): void {
  const { f, hu, hv, boarded, activeLit, wc, seed } = mkCtx(lot, 1013);
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#76746e')), 0, Y0);
  yardDress(lot);
  const graphite = wc(rgb('#5f6c78'));
  const sky = wc(rgb('#3886c4'));
  const silver = wc(rgb('#d2dae2'));
  const yellow = wc(rgb('#eab238'));
  const glassCol = dayGlassTint(wc(IND_GLASS), COOL_LIT, activeLit > 0, 0.15);

  // Main 2-story graphite & sky-blue express courier sorting terminal
  const u0 = -hu * 0.84, u1 = hu * 0.84, v0 = -hv * 0.76, v1 = hv * 0.24;
  const h = FLOOR_H * 2.1;
  f.rbox(f.b.s, u0, v0, u1, v1, Y0, h, graphite, { top: wc(rgb('#626c78')) });
  f.rbox(f.b.s, u0, v1 + 0.002, u1, v1 + 0.016, Y0 + h - 0.044, 0.03, sky);
  // Wide glazed courier sorting lounge wrapping +v seated on solid ground sill plinth
  f.rbox(f.b.s, u0 + 0.06, v1 + 0.004, u1 - 0.06, v1 + 0.08, Y0, 0.016, sky);
  f.rbox(f.b.g, u0 + 0.08, v1 + 0.004, u1 - 0.08, v1 + 0.072, Y0 + 0.02, FLOOR_H * 1.12, glassCol, { e: activeLit > 0 ? 0.21 : 0 });
  f.rbox(f.b.s, u0 + 0.06, v1 + 0.004, u1 - 0.06, v1 + 0.084, Y0 + FLOOR_H * 1.14 + 0.022, 0.016, silver);
  windowsAround(f, u0, v0, u1, v1, [Y0 + FLOOR_H * 1.08], seed, { lit: activeLit, winH: 0.04, office: true }, [1, 2, 3]);

  // Signature elevated circular rooftop helipad deck supported on steel struts
  const rY = Y0 + h + 0.004;
  const pV = -hv * 0.26;
  const pR = Math.min(0.32, Math.min(u1 - u0, v1 - v0) * 0.42);
  const padY = rY + 0.062;
  for (const [su, sv] of [[-pR * 0.55, -pR * 0.55], [pR * 0.55, -pR * 0.55], [-pR * 0.55, pR * 0.55], [pR * 0.55, pR * 0.55]]) {
    f.box(f.b.m, su, rY, pV + sv, 0.022, 0.06, 0.022, silver);
  }
  f.cyl(f.b.s, 0, padY, pV, pR, 0.022, wc(rgb('#58626e')), 14);
  propHoop(f, 0, pV, padY + 0.008, pR + 0.005, 0.012, sky, 14);
  // Crisp yellow 'H' helipad marking raised +0.004 above helipad surface
  const hY = padY + 0.024;
  const hS = pR * 0.42;
  f.rbox(f.b.s, -hS, pV - hS, -hS + 0.024, pV + hS, hY, 0.006, yellow);
  f.rbox(f.b.s, hS - 0.024, pV - hS, hS, pV + hS, hY, 0.006, yellow);
  f.rbox(f.b.s, -hS + 0.028, pV - 0.014, hS - 0.028, pV + 0.014, hY, 0.006, yellow);

  // Four cyan perimeter landing beacons around helipad
  for (const [bu, bv] of [[-pR * 0.72, -pR * 0.72], [pR * 0.72, -pR * 0.72], [-pR * 0.72, pR * 0.72], [pR * 0.72, pR * 0.72]]) {
    indBeacon(f, bu, pV + bv, padY + 0.024, CLEAN_CYAN, activeLit);
  }

  detail(f, () => {
    propRail(f, u0 + 0.04, v0 + 0.04, u1 - 0.04, v0 + 0.04, rY, silver, 0.022);
    if (!boarded) {
      car(f, -hu * 0.44, hv * 0.64, true, silver, Y0);
      car(f, hu * 0.12, hv * 0.64, true, sky, Y0);
      lampPost(f, hu * 0.68, hv * 0.68, Y0, 0.095, activeLit > 0);
    }
  });
}

// ============================================================================
// GROUP D: HIGH-TECH, AUTO, PHARMA & HEAVY MANUFACTURING (9)
// ============================================================================

/** 32. Semiconductor Wafer Fab Cleanroom: alabaster-titanium fab, giant overhead return-air scrubbers, glass spine & N2 tanks. */
export function buildWaferFabCleanroom(lot: Lot): void {
  const { f, hu, hv, boarded, activeLit, wc, seed } = mkCtx(lot, 1019);
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#7b7c78')), 0, Y0);
  yardDress(lot);
  const alabaster = wc(rgb('#e8edf2'));
  const titanium = wc(rgb('#9aa6b4'));
  const cobalt = wc(rgb('#2a5c94'));
  const roof = wc(rgb('#727e8c'));
  const glassCol = dayGlassTint(wc(IND_GLASS), COOL_LIT, activeLit > 0, 0.15);

  // Two-level ultra-clean wafer fab block
  const u0 = -hu * 0.86, u1 = hu * 0.42, v0 = -hv * 0.78, v1 = hv * 0.18;
  const h = FLOOR_H * 2.2;
  f.rbox(f.b.s, u0, v0, u1, v1, Y0, h, alabaster, { top: roof });
  windowsAround(f, u0, v0, u1, v1, [Y0 + FLOOR_H * 1.18], seed, { lit: activeLit, winH: 0.04, office: true }, [2, 3]);

  // Sleek cobalt-glass cleanroom corridor spine along +v
  f.rbox(f.b.g, u0 + 0.04, v1 + 0.004, u1 - 0.04, v1 + 0.088, Y0 + 0.022, FLOOR_H * 1.45, glassCol, { e: activeLit > 0 ? 0.21 : 0 });
  f.rbox(f.b.s, u0 + 0.02, v1 + 0.004, u1 - 0.02, v1 + 0.098, Y0, 0.018, titanium);
  f.rbox(f.b.m, u0 + 0.02, v1 + 0.004, u1 - 0.02, v1 + 0.098, Y0 + FLOOR_H * 1.47 + 0.024, 0.02, cobalt);
  ledStripV(f, u0 + 0.05, u1 - 0.05, v1 + 0.098, Y0 + FLOOR_H * 1.47 + 0.026, 0.012, CLEAN_CYAN, activeLit);

  // Iconic giant rooftop sub-micron air-handling scrubbers & overhead return-air plenum ducts
  const rY = Y0 + h + 0.004;
  parapet(f, u0 + 0.01, v0 + 0.01, u1 - 0.01, v1 - 0.01, rY, 0.024, 0.014, alabaster);
  f.hcylU(f.b.m, u0 + 0.08, u1 - 0.08, -hv * 0.52, rY + 0.052, 0.044, titanium, 12);
  f.hcylU(f.b.m, u0 + 0.08, u1 - 0.08, -hv * 0.12, rY + 0.052, 0.044, titanium, 12);
  for (const du of [-hu * 0.52, -hu * 0.08]) {
    f.box(f.b.m, du, rY, -hv * 0.32, 0.048, 0.095, 0.16, alabaster);
  }

  // Ultra-pure liquid nitrogen & argon vertical tank farm on +u flank
  const tU = hu * 0.68;
  const tR = Math.min(0.085, hu * 0.16);
  const tH = FLOOR_H * 2.5;
  for (const tv of [-hv * 0.52, -hv * 0.04]) {
    f.cyl(f.b.m, tU, Y0, tv, tR, tH, alabaster, 10);
    f.dome(f.b.m, tU, Y0 + tH + 0.002, tv, tR, cobalt, 10, 4, 0.52);
    propHoop(f, tU, tv, Y0 + tH * 0.45, tR + 0.003, 0.01, cobalt, 10);
  }
  f.hcylU(f.b.m, u1 - 0.01, tU, -hv * 0.28, Y0 + tH * 0.62, 0.018, titanium, 8);

  detail(f, () => {
    propValve(f, tU, hv * 0.08, Y0 + 0.06);
    propBollards(f, [[hu * 0.56, hv * 0.24], [hu * 0.8, hv * 0.24]], Y0, cobalt);
    if (!boarded) {
      car(f, -hu * 0.44, hv * 0.66, true, alabaster, Y0);
      lampPost(f, hu * 0.54, hv * 0.68, Y0, 0.095, activeLit > 0);
    }
  });
}

/** 33. Locomotive & Railcar Erecting Shop: monumental red-brick rail cathedral, giant arched bay doors & basilica clerestory. */
export function buildLocomotiveErectingShop(lot: Lot): void {
  const { f, hu, hv, boarded, activeLit, wc, seed } = mkCtx(lot, 1021);
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#6c6864')), 0, Y0);
  yardDress(lot, true);
  const brick = wc(rgb('#964234'));
  const stone = wc(rgb('#d2c8b4'));
  const roof = wc(rgb('#5e7468'));
  const iron = wc(rgb('#4c545e'));
  const glassCol = dayGlassTint(wc(IND_GLASS), WARM_LIT, activeLit > 0, 0.15);

  // Monumental red-brick locomotive erecting hall
  const u0 = -hu * 0.86, u1 = hu * 0.86, v0 = -hv * 0.78, v1 = hv * 0.24;
  const h = FLOOR_H * 2.45;
  f.rbox(f.b.s, u0, v0, u1, v1, Y0, h, brick);
  // Brick structural pilasters along +v and sides (clear of top/bottom)
  for (const pu of [u0 + 0.02, 0, u1 - 0.02]) {
    f.rbox(f.b.s, pu - 0.018, v1 + 0.002, pu + 0.018, v1 + 0.018, Y0 + 0.004, h - 0.008, shade(brick, 0.9));
  }
  windowsAround(f, u0, v0, u1, v1, [Y0 + FLOOR_H * 0.95, Y0 + FLOOR_H * 1.78], seed, { lit: activeLit, winH: 0.044, office: true }, [1, 2, 3]);
  const rTop = pitchedRoof(f, u0, v0, u1, v1, Y0 + h + 0.004, 0.11, roof, {
    kind: 'gable', overhang: 0.018, trim: stone, gableWall: brick,
  });

  // Full-length raised basilica clerestory monitor running down the slate ridge
  const vm = (v0 + v1) * 0.5;
  const mY = rTop - 0.02;
  f.rbox(f.b.g, u0 + 0.1, vm - 0.062, u1 - 0.1, vm + 0.062, mY, 0.056, glassCol, { e: activeLit > 0 ? 0.21 : 0 });
  f.rbox(f.b.s, u0 + 0.08, vm - 0.074, u1 - 0.08, vm + 0.074, mY + 0.058, 0.016, roof);

  // Twin monumental arched locomotive bay portals on +v
  const span = u1 - u0;
  const hw = Math.min(0.14, span * 0.18);
  for (const sgn of [-1, 1]) {
    archFace(f, f.b.s, 0, v1, 0, 1, sgn * span * 0.25, hw + 0.014, Y0 + 0.004, Y0 + h * 0.72, stone, 0, 0.004);
    archFace(f, f.b.s, 0, v1, 0, 1, sgn * span * 0.25, hw, Y0 + 0.004, Y0 + h * 0.68, DOOR_STEEL, 0, 0.008);
  }
  indBeacon(f, 0, v1 + 0.022, Y0 + h - 0.03, SAFETY_AMBER, activeLit);

  detail(f, () => {
    // Exterior rail transfer tracks & steel locomotive wheelset bogie in front apron
    for (const tu of [-hu * 0.52, -hu * 0.36, hu * 0.36, hu * 0.52]) {
      f.rbox(f.b.m, tu - 0.008, v1 + 0.012, tu + 0.008, hv * 0.84, Y0, 0.008, iron);
    }
    f.hcylU(f.b.m, -hu * 0.56, -hu * 0.32, hv * 0.62, Y0 + 0.032, 0.026, iron, 8);
    if (!boarded) lampPost(f, 0, hv * 0.72, Y0, 0.095, activeLit > 0);
  });
}

/** 34. Heavy Press Stamping & Chassis Plant: ribbed-concrete stamping tower, crimson gantry brackets & dual dust cyclones. */
export function buildHeavyPressStampingPlant(lot: Lot): void {
  const { f, hu, hv, boarded, activeLit, wc, seed } = mkCtx(lot, 1031);
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#7e7a72')), 0, Y0);
  yardDress(lot);
  const conc = wc(rgb('#a4aab0'));
  const crimson = wc(rgb('#b43a36'));
  const steel = wc(rgb('#525c66'));
  const roof = wc(rgb('#68727c'));

  // Wide lower die-handling hall
  const u0 = -hu * 0.86, u1 = hu * 0.86, v0 = -hv * 0.78, v1 = hv * 0.24;
  const h1 = FLOOR_H * 1.65;
  f.rbox(f.b.s, u0, v0, u1, v1, Y0, h1, conc, { top: roof });
  f.rbox(f.b.s, u0, v1 + 0.002, u1, v1 + 0.016, Y0 + h1 - 0.04, 0.026, crimson);
  windowsAround(f, u0, v0, u1, v1, [Y0 + FLOOR_H * 0.96], seed, { lit: activeLit, winH: 0.038, office: true }, [1, 2, 3]);

  // Stepped muscular high-bay stamping-press tower rising from rear/center of hall
  const y2 = Y0 + h1 + 0.004;
  const h2 = FLOOR_H * 1.5;
  const tU0 = -hu * 0.72, tU1 = hu * 0.32, tV0 = -hv * 0.72, tV1 = -hv * 0.04;
  f.rbox(f.b.s, tU0, tV0, tU1, tV1, y2, h2, shade(conc, 0.94), { top: roof });
  // Vertical ribbed concrete buttresses on stamping tower
  for (let i = 0; i < 4; i++) {
    const bu = tU0 + 0.04 + i * ((tU1 - tU0 - 0.08) / 3);
    f.rbox(f.b.m, bu - 0.012, tV1 + 0.002, bu + 0.012, tV1 + 0.018, y2 + 0.004, h2 - 0.008, crimson);
  }
  windowRows(f, tU0, tV0, tU1, tV1, 0, [y2 + h2 * 0.56], seed + 7, { lit: activeLit, winH: 0.04, office: true });
  parapet(f, tU0 + 0.01, tV0 + 0.01, tU1 - 0.01, tV1 - 0.01, y2 + h2 + 0.004, 0.022, 0.014, crimson);

  // Dual rooftop dust-collector cyclone stacks on +u lower hall roof
  for (const cv of [-hv * 0.5, -hv * 0.14]) {
    f.cyl(f.b.m, hu * 0.58, y2, cv, 0.062, 0.17, steel, 10, 0.048);
    f.cyl(f.b.m, hu * 0.58, y2 + 0.174, cv, 0.032, 0.12, wc(rgb('#9aa6b2')), 8);
  }
  bayDoorV(f, -hu * 0.36, v1, Math.min(0.14, (u1 - u0) * 0.16), Y0 + 0.002, Y0 + h1 * 0.72, DOOR_STEEL, crimson);
  bayDoorV(f, hu * 0.44, v1, Math.min(0.11, (u1 - u0) * 0.13), Y0 + 0.002, Y0 + h1 * 0.72, DOOR_STEEL, crimson);
  indBeacon(f, (tU0 + tU1) * 0.5, tV1 + 0.02, y2 + h2 - 0.02, SAFETY_AMBER, activeLit);

  detail(f, () => {
    // Heavy rolled chassis-steel coils & forklift in yard
    f.hcylU(f.b.m, -hu * 0.74, -hu * 0.42, hv * 0.62, Y0 + 0.036, 0.034, steel, 10);
    propStripes(f, -hu * 0.36, v1 + 0.022, 0, 1, -0.13, 0.13, Y0 + h1 * 0.74, Y0 + h1 * 0.752, 0.002);
    if (!boarded) propForklift(f, hu * 0.36, hv * 0.64, Y0, -1, crimson);
  });
}

/** 35. Autonomous Truck Assembly Hall: white-gunmetal EV mobility hall, twin roof cowls & glowing cyan lidar-calibration arch. */
export function buildAutonomousTruckHall(lot: Lot): void {
  const { f, hu, hv, boarded, activeLit, wc, seed } = mkCtx(lot, 1033);
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#6e7276')), 0, Y0);
  yardDress(lot, true);
  const white = wc(rgb('#e6ecf2'));
  const gunmetal = wc(rgb('#5f6c78'));
  const roof = wc(rgb('#6c7682'));
  const glassCol = dayGlassTint(wc(IND_GLASS), COOL_LIT, activeLit > 0, 0.15);

  // Main wide autonomous EV truck assembly hall
  const u0 = -hu * 0.88, u1 = hu * 0.88, v0 = -hv * 0.78, v1 = hv * 0.16;
  const h = FLOOR_H * 2.05;
  f.rbox(f.b.s, u0, v0, u1, v1, Y0, h, white, { top: roof });
  f.rbox(f.b.s, u0, v1 + 0.002, u1, v1 + 0.016, Y0 + h - 0.042, 0.028, gunmetal);
  windowsAround(f, u0, v0, u1, v1, [Y0 + FLOOR_H * 1.15], seed, { lit: activeLit, winH: 0.042, office: true }, [1, 2, 3]);

  // Twin angled aerodynamic rooftop ventilation cowls & continuous glass ribbon monitor
  const rY = Y0 + h + 0.004;
  parapet(f, u0 + 0.01, v0 + 0.01, u1 - 0.01, v1 - 0.01, rY, 0.022, 0.014, white);
  yardPaint(f, -hu * 0.76, -hv * 0.02, hu * 0.76, hv * 0.07, Y0 + h, wc(rgb('#3886a8')));
  for (const cu of [-hu * 0.42, hu * 0.42]) {
    f.rbox(f.b.g, cu - hu * 0.24, -hv * 0.56, cu + hu * 0.24, -hv * 0.08, rY, 0.068, glassCol, { e: activeLit > 0 ? 0.2 : 0 });
    f.rbox(f.b.m, cu - hu * 0.26, -hv * 0.58, cu + hu * 0.26, -hv * 0.06, rY + 0.07, 0.018, gunmetal);
  }

  // Wide truck roll-out doors on +v
  const dHalf = Math.min(0.14, (u1 - u0) * 0.16);
  bayDoorV(f, -hu * 0.4, v1, dHalf, Y0 + 0.002, Y0 + h * 0.7, DOOR_STEEL, gunmetal);
  bayDoorV(f, hu * 0.4, v1, dHalf, Y0 + 0.002, Y0 + h * 0.7, DOOR_STEEL, gunmetal);

  // Signature futuristic glowing cyan lidar-calibration portal arch spanning front rollout apron
  const aV = hv * 0.46;
  const aH = 0.165;
  f.box(f.b.m, -hu * 0.68, Y0, aV, 0.026, aH, 0.026, gunmetal);
  f.box(f.b.m, hu * 0.68, Y0, aV, 0.026, aH, 0.026, gunmetal);
  f.rbox(f.b.m, -hu * 0.7, aV - 0.016, hu * 0.7, aV + 0.016, Y0 + aH + 0.002, 0.02, gunmetal);
  ledStripV(f, -hu * 0.64, hu * 0.64, aV + 0.016, Y0 + aH + 0.004, 0.012, CLEAN_CYAN, activeLit);

  detail(f, () => {
    // Freshly assembled autonomous electric trucks staged on rollout apron
    if (!boarded) {
      lorry(f, -hu * 0.36, hv * 0.68, Y0, true, white, gunmetal);
      lorry(f, hu * 0.36, hv * 0.68, Y0, true, white, wc(rgb('#2a7aa8')));
    }
  });
}

/** 36. Solar-Panel Photovoltaics Fab: bright aluminum & sapphire-blue facility crowned by stepped tilted PV roof arrays. */
export function buildSolarPvPhotovoltaicsFab(lot: Lot): void {
  const { f, hu, hv, boarded, activeLit, wc, seed } = mkCtx(lot, 1039);
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#80827e')), 0, Y0);
  yardDress(lot);
  const alu = wc(rgb('#d6dee6'));
  const sapphire = wc(rgb('#244d86'));
  const silver = wc(rgb('#aeb8c4'));
  const glassCol = dayGlassTint(wc(IND_GLASS), COOL_LIT, activeLit > 0, 0.15);

  // Main aluminum PV cell fabrication hall
  const u0 = -hu * 0.86, u1 = hu * 0.42, v0 = -hv * 0.78, v1 = hv * 0.24;
  const h = FLOOR_H * 1.9;
  f.rbox(f.b.s, u0, v0, u1, v1, Y0, h, alu, { top: silver });
  windowsAround(f, u0, v0, u1, v1, [Y0 + FLOOR_H * 0.96], seed, { lit: activeLit, winH: 0.042, office: true }, [2, 3]);

  // Glazed front clean-solar gallery along +v seated on solid ground sill plinth
  f.rbox(f.b.s, u0 + 0.04, v1 + 0.004, u1 - 0.04, v1 + 0.08, Y0, 0.016, sapphire);
  f.rbox(f.b.g, u0 + 0.06, v1 + 0.004, u1 - 0.06, v1 + 0.074, Y0 + 0.018, FLOOR_H * 1.15, glassCol, { e: activeLit > 0 ? 0.21 : 0 });
  f.rbox(f.b.m, u0 + 0.04, v1 + 0.004, u1 - 0.04, v1 + 0.084, Y0 + FLOOR_H * 1.17 + 0.02, 0.018, sapphire);
  ledStripV(f, u0 + 0.06, u1 - 0.06, v1 + 0.084, Y0 + FLOOR_H * 1.17 + 0.022, 0.01, CLEAN_CYAN, activeLit);

  // Stepped dramatic array of 3 rows of tilted deep-sapphire photovoltaic roof panels on silver struts
  const rY = Y0 + h + 0.004;
  parapet(f, u0 + 0.01, v0 + 0.01, u1 - 0.01, v1 - 0.01, rY, 0.02, 0.014, alu);
  for (let i = 0; i < 3; i++) {
    const pv0 = v0 + 0.08 + i * ((v1 - v0 - 0.22) / 2.2);
    const pv1 = pv0 + Math.min(0.18, (v1 - v0) * 0.24);
    f.box(f.b.m, u0 + 0.14, rY, pv0 + 0.02, 0.014, 0.056, 0.014, silver);
    f.box(f.b.m, u1 - 0.14, rY, pv0 + 0.02, 0.014, 0.056, 0.014, silver);
    f.quad(f.b.m, [u0 + 0.06, rY + 0.014, pv1], [u1 - 0.06, rY + 0.014, pv1], [u1 - 0.06, rY + 0.064, pv0], [u0 + 0.06, rY + 0.064, pv0], sapphire);
  }

  // Twin vertical silicon-silane storage cylinders on +u flank
  const tU = hu * 0.68;
  const tR = Math.min(0.082, hu * 0.15);
  const tH = FLOOR_H * 2.15;
  for (const tv of [-hv * 0.5, -hv * 0.04]) {
    f.cyl(f.b.m, tU, Y0, tv, tR, tH, alu, 10);
    f.dome(f.b.m, tU, Y0 + tH + 0.002, tv, tR, sapphire, 10, 4, 0.5);
    propHoop(f, tU, tv, Y0 + tH * 0.5, tR + 0.003, 0.01, sapphire, 10);
  }

  detail(f, () => {
    propValve(f, tU, hv * 0.08, Y0 + 0.056);
    propPallet(f, -hu * 0.52, hv * 0.64, Y0, sapphire, 2);
    if (!boarded) {
      propForklift(f, hu * 0.24, hv * 0.64, Y0, -1, wc(rgb('#e09828')));
      lampPost(f, hu * 0.72, hv * 0.68, Y0, 0.09, activeLit > 0);
    }
  });
}

/** 37. Solid-State Microelectronics Foundry: brushed-bronze & glass foundry cantilevered on diagonal V-struts over plinth. */
export function buildMicroelectronicsFoundry(lot: Lot): void {
  const { f, hu, hv, boarded, activeLit, wc, seed } = mkCtx(lot, 1049);
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#77766f')), 0, Y0);
  yardDress(lot, true);
  const bronze = wc(rgb('#9b7856'));
  const graphite = wc(rgb('#5e6873'));
  const silver = wc(rgb('#c8d0d8'));
  const glassCol = dayGlassTint(wc(IND_GLASS), COOL_LIT, activeLit > 0, 0.15);

  // Recessed ground mechanical plinth
  const pU0 = -hu * 0.66, pU1 = hu * 0.66, pV0 = -hv * 0.64, pV1 = hv * 0.14;
  const h1 = FLOOR_H * 1.15;
  f.rbox(f.b.s, pU0, pV0, pU1, pV1, Y0, h1, graphite);
  bayDoorV(f, 0, pV1, Math.min(0.11, (pU1 - pU0) * 0.2), Y0 + 0.002, Y0 + h1 * 0.78, DOOR_STEEL, bronze);

  // Dramatic cantilevered upper brushed-bronze & frosted-glass foundry volume supported on V-struts
  const y2 = Y0 + h1 + 0.004;
  const u0 = -hu * 0.86, u1 = hu * 0.86, v0 = -hv * 0.78, v1 = hv * 0.34;
  const h2 = FLOOR_H * 1.45;
  f.rbox(f.b.s, u0, v0, u1, v1, y2, 0.024, bronze);
  f.rbox(f.b.g, u0 + 0.02, v0 + 0.02, u1 - 0.02, v1 - 0.02, y2 + 0.026, h2 - 0.03, glassCol, { e: activeLit > 0 ? 0.21 : 0 });
  // Vertical brushed-bronze mullion fins around glazed upper floor (clear of top/bottom)
  for (let i = 0; i < 5; i++) {
    const fu = u0 + 0.04 + i * ((u1 - u0 - 0.08) / 4);
    f.rbox(f.b.m, fu - 0.01, v1 - 0.016, fu + 0.01, v1 + 0.004, y2 + 0.028, h2 - 0.034, bronze);
  }
  const topY = y2 + h2 + 0.004;
  f.rbox(f.b.m, u0 - 0.01, v0 - 0.01, u1 + 0.01, v1 + 0.01, topY, 0.024, bronze);
  // Diagonal structural V-struts under cantilevered front corners (seated on plinth blocks >= Y0)
  for (const sgn of [-1, 1]) {
    f.box(f.b.m, sgn * hu * 0.54, Y0, hv * 0.06, 0.036, 0.014, 0.036, graphite);
    emitStrut(f, f.b.m, [sgn * hu * 0.54, Y0 + 0.014, hv * 0.06], [sgn * hu * 0.76, y2 - 0.002, hv * 0.28], 0.011, silver);
    emitStrut(f, f.b.m, [sgn * hu * 0.54, Y0 + 0.014, hv * 0.06], [sgn * hu * 0.36, y2 - 0.002, hv * 0.28], 0.011, silver);
  }
  ledStripV(f, u0 + 0.06, u1 - 0.06, v1 + 0.01, topY + 0.006, 0.012, CLEAN_CYAN, activeLit);

  // Rooftop laminar-flow chiller rows & parapet
  const rY = topY + 0.028;
  parapet(f, u0 + 0.01, v0 + 0.01, u1 - 0.01, v1 - 0.01, rY, 0.02, 0.014, graphite);
  hvac(f, -hu * 0.42, -hv * 0.24, rY, 0.14, 0.12, 0.046, silver);
  hvac(f, hu * 0.42, -hv * 0.24, rY, 0.14, 0.12, 0.046, silver);
  for (let i = 0; i < 3; i++) yardPaint(f, -hu * 0.7 + i * hu * 0.5, hv * 0.0, -hu * 0.3 + i * hu * 0.5, hv * 0.24, topY + 0.024, wc(rgb('#31517e')));
  void seed;

  detail(f, () => {
    propVent(f, 0, -hv * 0.24, rY, silver);
    if (!boarded) {
      car(f, -hu * 0.42, hv * 0.66, true, bronze, Y0);
      lampPost(f, hu * 0.64, hv * 0.68, Y0, 0.095, activeLit > 0);
    }
  });
}

/** 38. Sterile Clinical Diagnostics Plant: porcelain-white & emerald-teal med-tech lab, curved glass drum & bio-filters. */
export function buildClinicalDiagnosticsPlant(lot: Lot): void {
  const { f, hu, hv, boarded, activeLit, wc, seed } = mkCtx(lot, 1051);
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#7e8682')), 0, Y0);
  yardDress(lot);
  const porcelain = wc(rgb('#edf2f4'));
  const teal = wc(rgb('#268478'));
  const steel = wc(rgb('#bcc8d0'));
  const roof = wc(rgb('#78888e'));
  const glassCol = dayGlassTint(wc(rgb('#52888e')), COOL_LIT, activeLit > 0, 0.15);

  // Stepped sterile laboratory block
  const u0 = -hu * 0.86, u1 = hu * 0.34, v0 = -hv * 0.78, v1 = hv * 0.26;
  const h1 = FLOOR_H * 2.15;
  f.rbox(f.b.s, u0, v0, u1, v1, Y0, h1, porcelain, { top: roof });
  f.rbox(f.b.s, u0, v1 + 0.002, u1, v1 + 0.016, Y0 + h1 - 0.044, 0.028, teal);
  windowsAround(f, u0, v0, u1, v1, [Y0 + FLOOR_H * 0.56, Y0 + FLOOR_H * 1.32], seed, { lit: activeLit, winH: 0.042, office: true }, [0, 2, 3]);

  // Intersecting cylindrical glazed clean-stair & diagnostics rotunda on +u flank
  const cU = hu * 0.54, cV = -hv * 0.14;
  const cR = Math.min(0.26, hu * 0.3);
  const cH = FLOOR_H * 2.65;
  f.cyl(f.b.s, cU, Y0, cV, cR + 0.01, 0.026, teal, 12);
  f.cyl(f.b.g, cU, Y0 + 0.028, cV, cR, cH - 0.032, glassCol, 12, cR, undefined, activeLit > 0 ? 0.21 : 0);
  // Crisp horizontal white spandrel rings wrapping the glass drum
  propHoop(f, cU, cV, Y0 + FLOOR_H * 1.2, cR + 0.006, 0.022, porcelain, 12);
  f.cyl(f.b.s, cU, Y0 + cH + 0.002, cV, cR + 0.014, 0.024, porcelain, 12);

  // Rooftop stainless bio-filtration exhaust stacks & parapet on main lab
  const rY = Y0 + h1 + 0.004;
  parapet(f, u0 + 0.01, v0 + 0.01, u1 - 0.01, v1 - 0.01, rY, 0.022, 0.014, porcelain);
  for (const su of [-hu * 0.56, -hu * 0.14]) {
    f.cyl(f.b.m, su, rY, -hv * 0.44, 0.038, 0.125, steel, 8);
    f.cyl(f.b.m, su, rY + 0.127, -hv * 0.44, 0.044, 0.014, teal, 8);
  }
  ledStripV(f, u0 + 0.06, u1 - 0.06, v1, Y0 + h1 - 0.01, 0.012, BIO_EMERALD, activeLit);

  detail(f, () => {
    hvac(f, -hu * 0.34, hv * 0.02, rY, 0.12, 0.08, 0.036, steel);
    if (!boarded) {
      car(f, -hu * 0.44, hv * 0.64, true, porcelain, Y0);
      car(f, hu * 0.16, hv * 0.64, true, teal, Y0);
      lampPost(f, hu * 0.68, hv * 0.68, Y0, 0.095, activeLit > 0);
    }
  });
}

/** 39. Cryogenic Industrial Gas Air-Sep Plant: towering aluminum cold-box distillation column, twin LOX/LN2 spheres & fin rack. */
export function buildCryogenicGasAirSepPlant(lot: Lot): void {
  const { f, hu, hv, boarded, activeLit, wc, seed } = mkCtx(lot, 1061);
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#747a7e')), 0, Y0);
  yardDress(lot);
  const alu = wc(rgb('#d4dce4'));
  const cobalt = wc(rgb('#265e96'));
  const steel = wc(rgb('#8894a2'));

  // Towering insulated aluminum cryogenic "cold box" distillation column tower
  const bU0 = -hu * 0.78, bU1 = -hu * 0.24, bV0 = -hv * 0.72, bV1 = -hv * 0.18;
  const colH = FLOOR_H * 4.2;
  f.rbox(f.b.m, bU0, bV0, bU1, bV1, Y0, colH, alu, { top: steel });
  // Blue process-piping bands around cold box
  f.rbox(f.b.m, bU0 - 0.006, bV0 - 0.006, bU1 + 0.006, bV1 + 0.006, Y0 + colH * 0.35, 0.022, cobalt);
  f.rbox(f.b.m, bU0 - 0.006, bV0 - 0.006, bU1 + 0.006, bV1 + 0.006, Y0 + colH * 0.72, 0.022, cobalt);
  f.cyl(f.b.m, (bU0 + bU1) * 0.5, Y0 + colH + 0.004, (bV0 + bV1) * 0.5, 0.045, 0.12, steel, 8);

  // Twin gleaming spherical cryogenic LOX / LN2 storage vessels elevated on diagonal steel strut legs
  const sR = Math.min(0.14, hu * 0.24);
  const sYC = Y0 + 0.08 + sR;
  for (const [su, sv] of [[hu * 0.42, -hv * 0.44], [hu * 0.42, hv * 0.14]] as const) {
    f.ellipsoid(f.b.m, su, sYC, sv, sR, sR, sR, alu, 12, 8);
    propHoop(f, su, sv, sYC - 0.006, sR + 0.004, 0.012, cobalt, 12);
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2 + Math.PI * 0.25;
      emitStrut(f, f.b.m, [su + Math.cos(a) * sR * 0.85, Y0, sv + Math.sin(a) * sR * 0.85], [su + Math.cos(a) * sR * 0.72, sYC - sR * 0.25, sv + Math.sin(a) * sR * 0.72], 0.008, steel);
    }
  }
  // Overhead cryogenic manifold connecting cold-box tower to twin spheres
  f.hcylU(f.b.m, bU1 - 0.01, hu * 0.42, -hv * 0.44, Y0 + 0.22, 0.018, cobalt, 8);
  f.hcylV(f.b.m, -hv * 0.44, hv * 0.14, hu * 0.42, Y0 + 0.22, 0.016, cobalt, 8);

  // Compact white compressor & telemetry control house on -u/+v
  const cU0 = -hu * 0.84, cU1 = -hu * 0.06, cV0 = hv * 0.04, cV1 = hv * 0.46;
  const cH = FLOOR_H * 1.2;
  f.rbox(f.b.s, cU0, cV0, cU1, cV1, Y0, cH, alu, { top: steel });
  windowRows(f, cU0, cV0, cU1, cV1, 0, [Y0 + 0.036], seed, { lit: activeLit, winH: 0.04, office: true });
  ledStripV(f, cU0 + 0.04, cU1 - 0.04, cV1, Y0 + cH - 0.022, 0.012, CLEAN_CYAN, activeLit);
  indBeacon(f, (bU0 + bU1) * 0.5, bV1 + 0.018, Y0 + colH - 0.02, CLEAN_CYAN, activeLit);

  detail(f, () => {
    // Ambient finned vaporizer heat-exchanger rack + pressure valves & bollards
    for (let i = 0; i < 4; i++) {
      const vu = -hu * 0.1 + i * 0.032;
      f.box(f.b.m, vu, Y0, -hv * 0.52, 0.012, 0.12, 0.11, alu);
    }
    propValve(f, hu * 0.2, hv * 0.14, Y0 + 0.06);
    propLadder(f, bU0, (bV0 + bV1) * 0.5, -1, 0, Y0 + 0.01, Y0 + colH - 0.02, steel, 0.012);
    if (!boarded) {
      lorry(f, hu * 0.28, hv * 0.68, Y0, true, alu, cobalt);
    }
  });
}

/** 40. Maritime Diesel & Propulsion Works: navy-and-brick marine engine hall, bowstring vault, exhaust silencers & bronze propeller. */
export function buildMaritimeDieselPropulsion(lot: Lot): void {
  const { f, hu, hv, boarded, activeLit, wc, seed } = mkCtx(lot, 1063);
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#76787a')), 0, Y0);
  yardDress(lot);
  const brick = wc(rgb('#8c4638'));
  const navy = wc(rgb('#3b5f88'));
  const roof = wc(rgb('#626e7a'));
  const bronze = wc(rgb('#c69244'));
  const steel = wc(rgb('#9aa6b4'));

  // Main marine diesel erecting hall with navy upper cladding & brick lower plinth
  const u0 = -hu * 0.86, u1 = hu * 0.44, v0 = -hv * 0.78, v1 = hv * 0.24;
  const h1 = FLOOR_H * 0.9;
  const h2 = FLOOR_H * 1.25;
  f.rbox(f.b.s, u0, v0, u1, v1, Y0, h1, brick);
  f.rbox(f.b.s, u0, v0, u1, v1, Y0 + h1 + 0.004, h2, navy);
  windowsAround(f, u0, v0, u1, v1, [Y0 + h1 + 0.036], seed, { lit: activeLit, winH: 0.042, office: true }, [2, 3]);

  // Sweeping ribbed bowstring barrel-vault roof spanning u
  const bY = Y0 + h1 + h2 + 0.008;
  f.barrelU(f.b.m, u0 - 0.01, u1 + 0.01, v0, v1, bY, 0.125, roof, 10, 0, navy);
  for (let i = 0; i < 4; i++) {
    const ru = u0 + 0.06 + i * ((u1 - u0 - 0.12) / 3);
    barrelRibU(f, f.b.m, ru - 0.008, ru + 0.008, v0, v1, bY, 0.125, steel, 10, 0.008, -0.002);
  }
  // Tall shipyard marine-engine roll-out door on +v
  bayDoorV(f, (u0 + u1) * 0.5, v1, Math.min(0.15, (u1 - u0) * 0.26), Y0 + 0.002, Y0 + h1 + h2 * 0.65, DOOR_STEEL, steel);

  // Heavy twin vertical engine-testbed exhaust silencer drums & stacks on +u flank
  const sU = hu * 0.68;
  for (const sv of [-hv * 0.5, -hv * 0.08]) {
    f.cyl(f.b.m, sU, Y0, sv, 0.072, 0.18, steel, 10);
    f.cyl(f.b.m, sU, Y0 + 0.184, sv, 0.034, 0.16, navy, 8);
    propHoop(f, sU, sv, Y0 + 0.08, 0.075, 0.01, navy, 10);
  }
  f.hcylU(f.b.m, u1 - 0.01, sU, -hv * 0.28, Y0 + 0.12, 0.022, steel, 8);

  // Signature gleaming cast-bronze 4-blade marine ship propeller mounted on front yard cradle!
  const pU = hu * 0.46, pV = hv * 0.6;
  const pY = Y0 + 0.078;
  f.box(f.b.m, pU, Y0, pV, 0.095, 0.022, 0.062, navy);
  f.hcylV(f.b.m, pV - 0.024, pV + 0.024, pU, pY, 0.02, bronze, 8);
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + Math.PI * 0.25;
    emitStrut(f, f.b.m, [pU, pY, pV], [pU + Math.cos(a) * 0.068, pY + Math.sin(a) * 0.068, pV], 0.013, bronze);
  }
  indBeacon(f, (u0 + u1) * 0.5, v1 + 0.02, Y0 + h1 + h2 - 0.018, SAFETY_AMBER, activeLit);

  detail(f, () => {
    propBollards(f, [[(u0 + u1) * 0.5 - 0.18, v1 + 0.045], [(u0 + u1) * 0.5 + 0.18, v1 + 0.045]], Y0, wc(rgb('#e09e2e')));
    cargoCrates(f, -hu * 0.56, hv * 0.64, Y0, seed, { scale: 0.85 });
    if (!boarded) {
      propForklift(f, -hu * 0.12, hv * 0.66, Y0, 1, wc(rgb('#e09e2e')));
      waterTank(f, hu * 0.68, hv * 0.26, Y0, 0.72);
    }
  });
}

// ============================================================================
// CATALOG EXPORT (40 distinct industrial buildings)
// ============================================================================

export const INDUSTRIAL_EXPANSION_2_VARIANTS: readonly ComIndVariantEntry[] = [
  // Workshops, craft mills & trades (12)
  { name: 'stoneWaterwheelGristMill', label: 'Stone Waterwheel Grist Workshop', style: 'Waterwheel Grist Mill', fn: dressed(buildStoneWaterwheelGristMill, 'works'), structures: ['workshop', 'granary'], minEra: 1 },
  { name: 'timberCooperageWorks', label: 'Timber Cooperage & Barrel Works', style: 'Timber Cooperage', fn: dressed(buildTimberCooperageWorks, 'works'), structures: ['workshop', 'furniture_mill'], minEra: 1 },
  { name: 'brickBellBronzeFoundry', label: 'Brick Bell & Bronze Foundry', style: 'Heritage Bell Foundry', fn: dressed(buildBrickBellBronzeFoundry, 'works'), structures: ['workshop', 'factory'], minEra: 1 },
  { name: 'leatherTanneryShed', label: 'Saddle & Leather Tannery Shed', style: 'Louvered Tannery', fn: dressed(buildLeatherTanneryShed, 'works'), structures: ['workshop'], minEra: 1 },
  { name: 'watchmakerInstrumentWorks', label: 'Watchmaker & Precision Instrument Works', style: 'Mansard Atelier', fn: dressed(buildWatchmakerInstrumentWorks, 'works'), structures: ['workshop', 'electronics_plant'], minEra: 2 },
  { name: 'sailmakerRopeWalkLoft', label: 'Sailmaker & Rope-Walk Loft', style: 'Maritime Rope-Walk', fn: dressed(buildSailmakerRopeWalkLoft, 'works'), structures: ['workshop', 'textile_plant'], minEra: 1 },
  { name: 'cabinetJoineryMill', label: 'Custom Cabinet & Joinery Mill', style: 'Sawtooth Joinery', fn: dressed(buildCabinetJoineryMill, 'works'), structures: ['furniture_mill', 'workshop'], minEra: 2 },
  { name: 'stainedGlassLeadworks', label: 'Stained-Glass Leadworks Studio', style: 'Artisan Glazier Studio', fn: dressed(buildStainedGlassLeadworks, 'works'), structures: ['workshop'], minEra: 1 },
  { name: 'sheetMetalFabBay', label: 'Sheet-Metal Fabrication Bay', style: 'Steel Fab Workshop', fn: dressed(buildSheetMetalFabBay, 'works'), structures: ['workshop', 'factory'], minEra: 4 },
  { name: 'rapidPrototypingLab', label: '3D-Printing & Rapid Prototyping Lab', style: 'Additive Maker Lab', fn: dressed(buildRapidPrototypingLab, 'works'), structures: ['workshop', 'electronics_plant'], minEra: 4 },
  { name: 'roboticsCalibrationShop', label: 'Robotics Calibration Workshop', style: 'Mechatronics Studio', fn: dressed(buildRoboticsCalibrationShop, 'works'), structures: ['workshop', 'electronics_plant', 'auto_plant'], minEra: 4 },
  { name: 'compositeBicycleAtelier', label: 'Composite Bicycle & Frame Atelier', style: 'Modern Carbon Atelier', fn: dressed(buildCompositeBicycleAtelier, 'works'), structures: ['workshop', 'furniture_mill'], minEra: 4 },
  // Food, beverage & textile plants (10)
  { name: 'coastalFishCannery', label: 'Coastal Brick Fish Cannery', style: 'Maritime Cannery', fn: dressed(buildCoastalFishCannery, 'works'), structures: ['food_plant'], minEra: 1 },
  { name: 'stoneOliveOilPress', label: 'Stone Olive-Oil Press & Mill', style: 'Mediterranean Oil Mill', fn: dressed(buildStoneOliveOilPress, 'works'), structures: ['food_plant'], minEra: 1 },
  { name: 'pastaSemolinaWorks', label: 'Industrial Pasta & Semolina Works', style: 'Brick Alimentari Mill', fn: dressed(buildPastaSemolinaWorks, 'works'), structures: ['food_plant', 'granary'], minEra: 2 },
  { name: 'copperDomeCiderHouse', label: 'Copper-Dome Malt & Cider House', style: 'Copper Malting House', fn: dressed(buildCopperDomeCiderHouse, 'works'), structures: ['brewery'], minEra: 2 },
  { name: 'heritageSilkDyeMill', label: 'Heritage Silk-Reeling & Dye Mill', style: 'Victorian Dye Works', fn: dressed(buildHeritageSilkDyeMill, 'works'), structures: ['textile_plant'], minEra: 2 },
  { name: 'towerGrainElevator', label: 'Vertical Tower Grain Elevator', style: 'Headhouse Grain Silo', fn: dressed(buildTowerGrainElevator, 'works'), structures: ['granary', 'food_plant'], minEra: 1 },
  { name: 'spiceRoastingTeaPlant', label: 'Spice Roasting & Tea Packing Plant', style: 'Colonial Spice Works', fn: dressed(buildSpiceRoastingTeaPlant, 'works'), structures: ['food_plant'], minEra: 3 },
  { name: 'automatedBottlingHall', label: 'Automated Bottling & Beverage Hall', style: 'Modern Bottling Plant', fn: dressed(buildAutomatedBottlingHall, 'works'), structures: ['brewery', 'food_plant'], minEra: 4 },
  { name: 'carbonFiberLoomPlant', label: 'Carbon-Fiber Technical Loom', style: 'Advanced Composites Mill', fn: dressed(buildCarbonFiberLoomPlant, 'works'), structures: ['textile_plant', 'factory'], minEra: 4 },
  { name: 'culturedProteinKitchen', label: 'Cultured-Protein Bioreactor Kitchen', style: 'Bio-Food Facility', fn: dressed(buildCulturedProteinKitchen, 'works'), structures: ['food_plant', 'pharma_lab'], minEra: 4 },
  // Warehouses, freight & logistics (9)
  { name: 'wharfTimberGoodsShed', label: 'Timber-Framed Wharf Goods Shed', style: 'Harbor Goods Shed', fn: dressed(buildWharfTimberGoodsShed, 'works'), structures: ['warehouse', 'freight_depot'], minEra: 1 },
  { name: 'canalBondedWarehouse', label: 'Brick Canal-Side Bonded Warehouse', style: 'Victorian Bonded Store', fn: dressed(buildCanalBondedWarehouse, 'works'), structures: ['warehouse'], minEra: 2 },
  { name: 'corrugatedSeedDepot', label: 'Corrugated Agricultural Seed Depot', style: 'Rural Grain & Seed Store', fn: dressed(buildCorrugatedSeedDepot, 'works'), structures: ['warehouse', 'granary'], minEra: 3 },
  { name: 'sawtoothFreightHouse', label: 'Multi-Story Sawtooth Freight House', style: 'Rail-Era Freight House', fn: dressed(buildSawtoothFreightHouse, 'works'), structures: ['freight_depot', 'warehouse'], minEra: 3 },
  { name: 'tiltedRoofCrossDock', label: 'Tilted-Roof Parcel Cross-Dock', style: 'Express Cross-Dock', fn: dressed(buildTiltedRoofCrossDock, 'works'), structures: ['logistics_hub', 'warehouse'], minEra: 4 },
  { name: 'palletShuttleVault', label: 'Automated Pallet Shuttle Vault', style: 'Robotic Rack Vault', fn: dressed(buildPalletShuttleVault, 'works'), structures: ['warehouse', 'logistics_hub'], minEra: 4 },
  { name: 'seafoodColdHub', label: 'Refrigerated Seafood Cold-Hub', style: 'Maritime Cold Storage', fn: dressed(buildSeafoodColdHub, 'works'), structures: ['warehouse', 'logistics_hub', 'food_plant'], minEra: 4 },
  { name: 'intermodalRailShed', label: 'Intermodal Double-Stack Rail Shed', style: 'Double-Stack Rail Hub', fn: dressed(buildIntermodalRailShed, 'works'), structures: ['freight_depot', 'logistics_hub'], minEra: 4 },
  { name: 'helipadExpressCenter', label: 'Helipad Express Logistics Center', style: 'Sky-Courier Hub', fn: dressed(buildHelipadExpressCenter, 'works'), structures: ['logistics_hub', 'freight_depot'], minEra: 4 },
  // High-tech, auto, pharma & heavy manufacturing (9)
  { name: 'waferFabCleanroom', label: 'Semiconductor Wafer Fab Cleanroom', style: 'Sub-Micron Wafer Fab', fn: dressed(buildWaferFabCleanroom, 'works'), structures: ['electronics_plant'], minEra: 4 },
  { name: 'locomotiveErectingShop', label: 'Locomotive & Railcar Erecting Shop', style: 'Railroad Erecting Hall', fn: dressed(buildLocomotiveErectingShop, 'works'), structures: ['factory', 'auto_plant'], minEra: 2 },
  { name: 'heavyPressStampingPlant', label: 'Heavy Press Stamping & Chassis Plant', style: 'Heavy Press Works', fn: dressed(buildHeavyPressStampingPlant, 'works'), structures: ['auto_plant', 'factory'], minEra: 4 },
  { name: 'autonomousTruckHall', label: 'Autonomous Truck Assembly Hall', style: 'EV Mobility Gigahall', fn: dressed(buildAutonomousTruckHall, 'works'), structures: ['auto_plant'], minEra: 4 },
  { name: 'solarPvPhotovoltaicsFab', label: 'Solar-Panel Photovoltaics Fab', style: 'Solar Cell Fab', fn: dressed(buildSolarPvPhotovoltaicsFab, 'works'), structures: ['electronics_plant', 'factory'], minEra: 4 },
  { name: 'microelectronicsFoundry', label: 'Solid-State Microelectronics Foundry', style: 'Silicon Foundry', fn: dressed(buildMicroelectronicsFoundry, 'works'), structures: ['electronics_plant'], minEra: 4 },
  { name: 'clinicalDiagnosticsPlant', label: 'Sterile Clinical Diagnostics Plant', style: 'Med-Tech Clean Plant', fn: dressed(buildClinicalDiagnosticsPlant, 'works'), structures: ['pharma_lab'], minEra: 4 },
  { name: 'cryogenicGasAirSepPlant', label: 'Cryogenic Industrial Gas Air-Sep Plant', style: 'Cryogenic ASU Plant', fn: dressed(buildCryogenicGasAirSepPlant, 'works'), structures: ['factory', 'pharma_lab'], minEra: 4 },
  { name: 'maritimeDieselPropulsion', label: 'Maritime Diesel & Propulsion Works', style: 'Marine Engine Works', fn: dressed(buildMaritimeDieselPropulsion, 'works'), structures: ['factory', 'auto_plant'], minEra: 4 },
];
