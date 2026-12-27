/**
 * Industrial Architecture Expansion Catalog (30 distinct 3D industrial buildings).
 *
 * Covers workshops & craft mills (9), food, beverage & textile plants (7), warehouses,
 * logistics & freight terminals (7), and high-tech, auto, pharma & heavy manufacturing (7).
 *
 * Art-direction & renderer invariants (Art Director audited):
 *   - Merged vertex-color batches only (`f.b.s`, `f.b.g`, `f.b.m`, `f.b.e`).
 *   - Strict lot bounds (`[-hu + 0.02, hu - 0.02]` × `[-hv + 0.02, hv - 0.02]`), clean across 1x1..4x4 lots.
 *   - Zero coplanar face overlaps (`COPLANAR_STRICT = 2e-5`); distinct Y stacking >= 0.004; `clutter: false`.
 *   - Strict dark-lot zero-emissive (`activeLit = boarded ? 0 : lot.lit`).
 *   - Sleek daytime glass in `f.b.g` via `dayGlassTint(base, WARM_LIT|COOL_LIT, on, 0.15)` with exact
 *     `0.14–0.225` office/industrial schedule (`office: true`); opaque roof caps on all glazed volumes.
 *   - Dark doors/steel/charcoal lifted >= #464e58 with crisp contrast trim & dock seals; 5th-facade polished.
 *   - Fine props (lorries, forklifts, crates, containers, pallets) wrapped in `detail()`.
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
  pick,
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
import { INDUSTRIAL_EXPANSION_2_VARIANTS } from './industrialExpansion2.ts';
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
const IND_GLASS = rgb('#527488');

function mkCtx(lot: Lot, prime: number): ICtx {
  const boarded = lot.abandoned || lot.damaged || lot.scorched;
  const seed = lot.tx * prime + lot.ty * 47;
  return {
    lot,
    f: lot.f,
    hu: lot.hu,
    hv: lot.hv,
    boarded,
    activeLit: boarded ? 0 : lot.lit,
    wc: (c: RGB) => weatherCol(lot, c),
    seed,
    rr: (k: number) => hash01(seed + k * 29, k * 37 + 13, 553),
  };
}

/** Emits a steady industrial safety/beacon light bar (self-colored 3.88 for cool cyan; lifted dark when unpowered). */
function indBeacon(f: Lot['f'], u: number, v: number, y: number, col: RGB, lit: number): void {
  if (lit > 0) {
    const e = col === CLEAN_CYAN ? 3.88 : 2.9;
    f.box(f.b.e, u, y, v, 0.024, 0.018, 0.024, col, { e });
  } else {
    f.box(f.b.s, u, y, v, 0.024, 0.018, 0.024, shade(col, 0.56));
  }
}

// ============================================================================
// WORKSHOPS & CRAFT MILLS (8)
// ============================================================================

/** 1. Venetian Glassblowing Studio: brick annealing hall with twin tapered furnace cones & glowing furnace vent. */
export function buildArtisanGlassworks(lot: Lot): void {
  const { f, hu, hv, boarded, activeLit, wc, seed } = mkCtx(lot, 409);
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#78726a')), 0, Y0);
  yardDress(lot);
  const brick = wc(rgb('#9c4c38'));
  const roof = wc(rgb('#8e5440'));
  const iron = wc(rgb('#4d555e'));

  const u0 = -hu * 0.86, u1 = hu * 0.24, v0 = -hv * 0.74, v1 = hv * 0.36;
  const hallMidU = (u0 + u1) * 0.5;
  const topY = windowedBlock(f, u0, v0, u1, v1, Y0, 2, {
    wall: brick, trim: wc(rgb('#d4c4ac')), roof, lit: activeLit, boarded, parapet: false, clutter: false, office: true,
  }, seed);
  const roofTop = pitchedRoof(f, u0, v0, u1, v1, topY, 0.085, roof, { kind: 'gable', overhang: 0.018, trim: wc(rgb('#d4c4ac')) });

  // Warm arched glory-hole furnace portal on annealing hall front
  f.rbox(f.b.s, hallMidU - 0.066, v1 + 0.003, hallMidU + 0.066, v1 + 0.022, Y0, 0.096, shade(brick, 0.9));
  archFace(f, f.b.s, hallMidU, v1 + 0.022, 0, 1, 0, 0.046, Y0 + 0.004, Y0 + 0.088, iron, 0, 0.004);
  archFace(
    f,
    activeLit > 0 ? f.b.e : f.b.s,
    hallMidU,
    v1 + 0.022,
    0,
    1,
    0,
    0.034,
    Y0 + 0.006,
    Y0 + 0.076,
    activeLit > 0 ? FURNACE_GLOW : wc(rgb('#5c4b42')),
    activeLit > 0 ? 2.9 : 0,
    0.008
  );

  // Twin tapered brick glass-furnace cones on +u side with iron hoops & arched brick flue bridges
  for (const pv of [-hv * 0.4, hv * 0.16]) {
    f.cyl(f.b.s, hu * 0.56, Y0, pv, 0.14, 0.18, brick, 10, 0.085);
    f.cyl(f.b.s, hu * 0.56, Y0 + 0.182, pv, 0.085, 0.16, shade(brick, 0.9), 10, 0.042);
    propHoop(f, hu * 0.56, pv, Y0 + 0.085, 0.118, 0.01, iron, 10);
    propHoop(f, hu * 0.56, pv, Y0 + 0.25, 0.071, 0.01, iron, 10);
    f.rbox(f.b.s, u1 + 0.002, pv - 0.03, hu * 0.56 - 0.06, pv + 0.03, Y0 + 0.085, 0.055, shade(brick, 0.92));
    f.barrelU(f.b.s, u1 + 0.002, hu * 0.56 - 0.06, pv - 0.03, pv + 0.03, Y0 + 0.142, 0.022, shade(brick, 0.86), 8, 0, brick);
    if (activeLit > 0) {
      f.cyl(f.b.e, hu * 0.56, Y0 + 0.344, pv, 0.036, 0.014, FURNACE_GLOW, 8, 0.036, undefined, 2.95);
    } else {
      f.cyl(f.b.s, hu * 0.56, Y0 + 0.344, pv, 0.036, 0.014, wc(rgb('#4e5864')), 8);
    }
  }
  indBeacon(f, hallMidU, v1 + 0.018, Y0 + 0.104, SAFETY_AMBER, activeLit);

  detail(f, () => {
    propVent(f, hallMidU, (v0 + v1) * 0.5, roofTop + 0.002, iron);
    cargoCrates(f, -hu * 0.45, hv * 0.66, Y0, seed, { scale: 0.85 });
    if (!boarded) propPallet(f, hu * 0.46, hv * 0.66, Y0, wc(rgb('#c8a878')));
  });
}

/** 2. Timber Boatbuilding Yard: tall gambrel-roofed wooden boat shed, wide slipway doors & timber gantry. */
export function buildBoatbuildingShed(lot: Lot): void {
  const { f, hu, hv, boarded, activeLit, wc, seed } = mkCtx(lot, 419);
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#8c867a')), 0, Y0);
  yardDress(lot, true);
  const plank = wc(rgb('#9b744c'));
  const roof = wc(rgb('#4d7d74'));
  const trim = wc(rgb('#e6dfd0'));

  const u0 = -hu * 0.86, u1 = hu * 0.46, v0 = -hv * 0.78, v1 = hv * 0.32;
  const h = FLOOR_H * 1.95;
  f.rbox(f.b.s, u0, v0, u1, v1, Y0, h, plank);
  windowRows(f, u0, v0, u1, v1, 1, [Y0 + FLOOR_H], seed, { lit: activeLit, winH: 0.042, office: true });
  windowRows(f, u0, v0, u1, v1, 3, [Y0 + FLOOR_H], seed + 7, { lit: activeLit, winH: 0.042, office: true });
  gambrelRoof(f, u0, v0, u1, v1, Y0 + h + 0.002, 0.13, roof, plank, 0.02);
  // Wide twin timber slipway boat doors (lifted slate-blue with cream framing)
  f.face(f.b.s, (u0 + u1) * 0.5, v1, 0, 1, -0.18, 0.18, Y0 + 0.004, Y0 + h * 0.72, wc(rgb('#485866')), 0, 0.005);
  // Side timber crane gantry frame on +u yard
  for (const pv of [-hv * 0.56, hv * 0.14]) {
    f.box(f.b.s, hu * 0.64, Y0, pv, 0.022, 0.19, 0.022, trim);
    f.box(f.b.s, hu * 0.84, Y0, pv, 0.022, 0.19, 0.022, trim);
    f.rbox(f.b.s, hu * 0.62, pv - 0.014, hu * 0.86, pv + 0.014, Y0 + 0.192, 0.018, wc(rgb('#b85236')));
  }
  indBeacon(f, (u0 + u1) * 0.5, v1 + 0.018, Y0 + h - 0.02, SAFETY_AMBER, activeLit);

  detail(f, () => {
    // back windows: the clerestory pass cannot fit any under this roof's eaves
    windowRows(f, u0, v0, u1, v1, 2, [Y0 + FLOOR_H * 0.75], seed + 13, { lit: activeLit, winH: 0.046, office: true });
    // Stacked hull timber planks in yard
    f.rbox(f.b.s, hu * 0.62, -hv * 0.34, hu * 0.84, 0, Y0, 0.048, wc(rgb('#b88e58')));
    if (!boarded) {
      if (lot.era >= 4) propForklift(f, hu * 0.34, hv * 0.66, Y0, 1, wc(rgb('#e09428')));
      else propCart(f, hu * 0.34, hv * 0.66, Y0, plank, wc(rgb('#b88e58')));
    }
    boatOnCradle(f, -hu * 0.3, hv * 0.4, hv * 0.9, wc(rgb('#e9e2d0')), wc(rgb('#a8452f')), wc(rgb('#b88e58')), trim);
  });
}

/** A half-built skiff on its cradle outside the boat doors: hull, red bottom, deck and a mast step. */
function boatOnCradle(f: Lot['f'], u: number, v0: number, v1: number, hull: RGB, bottom: RGB, deck: RGB, rail: RGB): void {
  const s = f.b.s;
  const len = v1 - v0;
  const half = Math.min(0.058, len * 0.26);
  const vs = [v0, v0 + len * 0.62, v1];
  const hw = [half * 0.8, half, 0.004];
  const yK = Y0 + 0.022, yW = Y0 + 0.042, yG = Y0 + 0.068;
  for (let i = 0; i < 2; i++) {
    const a = vs[i], b = vs[i + 1];
    for (const k of [-1, 1]) {
      const band = (lo: [number, number, number], hi: [number, number, number], col: RGB): void => {
        // lo / hi = [half width at a, half width at b, height]
        const p0: [number, number, number] = [u + k * lo[0], lo[2], a], p1: [number, number, number] = [u + k * lo[1], lo[2], b];
        const p2: [number, number, number] = [u + k * hi[1], hi[2], b], p3: [number, number, number] = [u + k * hi[0], hi[2], a];
        if (k < 0) f.quad(s, p0, p1, p2, p3, col);
        else f.quad(s, p1, p0, p3, p2, col);
      };
      band([hw[i] * 0.3, hw[i + 1] * 0.3, yK], [hw[i] * 0.85, hw[i + 1] * 0.85, yW], bottom);
      band([hw[i] * 0.85, hw[i + 1] * 0.85, yW], [hw[i], hw[i + 1], yG], hull);
    }
    f.quad(s, [u - hw[i + 1], yG, b], [u + hw[i + 1], yG, b], [u + hw[i], yG, a], [u - hw[i], yG, a], deck);
  }
  // transom
  f.quad(s, [u + hw[0] * 0.3, yK, v0], [u - hw[0] * 0.3, yK, v0], [u - hw[0] * 0.85, yW, v0], [u + hw[0] * 0.85, yW, v0], bottom);
  f.quad(s, [u + hw[0] * 0.85, yW, v0], [u - hw[0] * 0.85, yW, v0], [u - hw[0], yG, v0], [u + hw[0], yG, v0], hull);
  for (const cv of [v0 + len * 0.2, v0 + len * 0.62]) f.rbox(s, u - half * 0.9, cv - 0.01, u + half * 0.9, cv + 0.01, Y0 + 0.001, 0.02, deck);
  f.rbox(s, u - 0.005, v0 + len * 0.5, u + 0.005, v0 + len * 0.5 + 0.01, yG + 0.001, 0.07, rail);
}

/** 3. CNC Tool & Die Works: corrugated charcoal-and-ochre shed with clerestory monitor & coolant tanks. */
export function buildPrecisionToolDieShop(lot: Lot): void {
  const { f, hu, hv, boarded, activeLit, wc, seed } = mkCtx(lot, 421);
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#807a70')), 0, Y0);
  yardDress(lot);
  const charcoal = wc(rgb('#5b6976'));
  const ochre = wc(rgb('#d49838'));
  const roof = wc(rgb('#8f999f'));

  const u0 = -hu * 0.88, u1 = hu * 0.64, v0 = -hv * 0.78, v1 = hv * 0.32;
  const h = FLOOR_H * 1.85;
  f.rbox(f.b.s, u0, v0, u1, v1, Y0, h, charcoal, { top: roof });
  // Side & rear high-bay clerestory windows + vertical structural steel pilasters
  windowsAround(f, u0, v0, u1, v1, [Y0 + h * 0.62], seed, { lit: activeLit, winH: 0.04, office: true }, [1, 2, 3]);
  for (let i = 0; i < 4; i++) {
    const pv = v0 + 0.08 + i * ((v1 - v0 - 0.16) / 3);
    f.rbox(f.b.m, u0 - 0.014, pv - 0.012, u0 - 0.002, pv + 0.012, Y0, h, shade(charcoal, 1.15));
    f.rbox(f.b.m, u1 + 0.002, pv - 0.012, u1 + 0.014, pv + 0.012, Y0, h, shade(charcoal, 1.15));
  }
  // Bold ochre safety fascia band + lifted steel roller doors with ochre lintel headers
  f.rbox(f.b.s, u0, v1 + 0.002, u1, v1 + 0.014, Y0 + h - 0.042, 0.028, ochre);
  for (const du of [-hu * 0.48, hu * 0.12]) {
    f.face(f.b.s, du, v1, 0, 1, -0.11, 0.11, Y0 + 0.004, Y0 + 0.11, wc(rgb('#48505c')), 0, 0.005);
    f.rbox(f.b.m, du - 0.12, v1 + 0.004, du + 0.12, v1 + 0.02, Y0 + 0.112, 0.014, ochre);
  }
  // Perimeter parapet + reflective daylight monitor + overhead coolant pipe
  const monY = Y0 + h + 0.004;
  parapet(f, u0 + 0.01, v0 + 0.01, u1 - 0.01, v1 - 0.01, monY, 0.022, 0.014, charcoal);
  f.rbox(f.b.g, u0 + 0.08, -hv * 0.42, u1 - 0.08, -hv * 0.04, monY, 0.056, dayGlassTint(wc(IND_GLASS), COOL_LIT, activeLit > 0, 0.15), { e: activeLit > 0 ? 0.2 : 0 });
  f.rbox(f.b.s, u0 + 0.06, -hv * 0.44, u1 - 0.06, -hv * 0.02, monY + 0.058, 0.016, roof);
  // Twin vertical coolant & compressed-air tanks with dome caps, steel hoops & shutoff valve on +u flank
  const tankSteel = wc(rgb('#b8c4ce'));
  f.cyl(f.b.m, hu * 0.78, Y0, -hv * 0.48, 0.052, 0.18, tankSteel, 10);
  f.dome(f.b.m, hu * 0.78, Y0 + 0.18, -hv * 0.48, 0.052, shade(tankSteel, 0.92), 10, 4, 0.45);
  propHoop(f, hu * 0.78, -hv * 0.48, Y0 + 0.07, 0.054, 0.01, charcoal, 10);
  propHoop(f, hu * 0.78, -hv * 0.48, Y0 + 0.14, 0.054, 0.01, charcoal, 10);
  f.cyl(f.b.m, hu * 0.78, Y0, -hv * 0.06, 0.052, 0.18, ochre, 10);
  f.dome(f.b.m, hu * 0.78, Y0 + 0.18, -hv * 0.06, 0.052, shade(ochre, 0.92), 10, 4, 0.45);
  propHoop(f, hu * 0.78, -hv * 0.06, Y0 + 0.07, 0.054, 0.01, charcoal, 10);
  propHoop(f, hu * 0.78, -hv * 0.06, Y0 + 0.14, 0.054, 0.01, charcoal, 10);
  f.rbox(f.b.m, u1, -hv * 0.3, hu * 0.78, -hv * 0.22, Y0 + 0.14, 0.018, wc(rgb('#9aa6b2')));
  indBeacon(f, u0 + 0.08, v1 + 0.02, Y0 + h - 0.02, SAFETY_AMBER, activeLit);

  detail(f, () => {
    // Rooftop exhaust vents, service safety railing, tank valve, hazard dock stripes & protective bollards
    propVent(f, -hu * 0.52, -hv * 0.62, monY, tankSteel);
    propVent(f, hu * 0.18, -hv * 0.62, monY, tankSteel);
    propRail(f, u0 + 0.1, hv * 0.12, u1 - 0.1, hv * 0.12, monY, ochre, 0.022);
    propValve(f, hu * 0.78, -hv * 0.06 + 0.062, Y0 + 0.06);
    for (const du of [-hu * 0.48, hu * 0.12]) {
      propStripes(f, du, v1 + 0.018, 0, 1, -0.1, 0.1, Y0 + 0.114, Y0 + 0.124, 0.003);
    }
    propBollards(
      f,
      [
        [-hu * 0.62, v1 + 0.04],
        [-hu * 0.34, v1 + 0.04],
        [-hu * 0.02, v1 + 0.04],
        [hu * 0.26, v1 + 0.04],
      ],
      Y0,
      ochre
    );
    if (!boarded) {
      lorry(f, -hu * 0.44, hv * 0.68, Y0, true, ochre, charcoal);
      propForklift(f, hu * 0.44, hv * 0.68, Y0, -1, ochre);
    }
  });
}

/** 4. Architectural Stone & Marble Works: open steel gantry crane straddling cut stone slabs beside cutter pavilion. */
export function buildStoneMasonryYard(lot: Lot): void {
  const { f, hu, hv, boarded, activeLit, wc, seed } = mkCtx(lot, 431);
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#9b968d')), 0, Y0);
  yardDress(lot, true);
  const stone = wc(rgb('#d8d2c6'));
  const crane = wc(rgb('#c8822e'));
  const dark = wc(rgb('#7d5846'));

  // Rear stone-cutting shed
  const u0 = -hu * 0.86, u1 = hu * 0.86, v0 = -hv * 0.78, vMid = -hv * 0.14;
  const h = FLOOR_H * 1.45;
  f.rbox(f.b.s, u0, v0, u1, vMid, Y0, h, wc(rgb('#b4aca0')), { top: dark });
  windowRows(f, u0, v0, u1, vMid, 0, [Y0 + 0.03], seed, { lit: activeLit, winH: 0.048, office: true });
  f.prismU(f.b.s, u0 - 0.015, u1 + 0.015, v0 - 0.015, vMid + 0.015, Y0 + h + 0.002, 0.072, dark);

  // Open-yard yellow overhead gantry crane spanning front stone slab yard
  const gy = Y0 + 0.21;
  for (const gu of [-hu * 0.72, hu * 0.72]) {
    for (const gv of [hv * 0.04, hv * 0.64]) {
      f.box(f.b.m, gu, Y0, gv, 0.024, 0.21, 0.024, crane);
    }
    f.rbox(f.b.m, gu - 0.018, hv * 0.02, gu + 0.018, hv * 0.66, gy, 0.02, crane);
  }
  // Cross bridge beam + hoist trolley
  f.rbox(f.b.m, -hu * 0.74, hv * 0.28, hu * 0.74, hv * 0.38, gy + 0.022, 0.024, shade(crane, 0.92));
  indBeacon(f, 0, hv * 0.33, gy + 0.048, SAFETY_AMBER, activeLit);

  // Cut marble & granite blocks arrayed beneath crane
  for (const bu of [-hu * 0.4, 0, hu * 0.4]) {
    f.rbox(f.b.s, bu - 0.08, hv * 0.18, bu + 0.08, hv * 0.48, Y0, 0.068, bu === 0 ? wc(rgb('#8c8882')) : stone);
  }

  detail(f, () => {
    fence(f, -hu + 0.04, hv * 0.76, hu - 0.04, hv - 0.04, 0.04, dark, 0.24, Y0);
    if (!boarded) {
      if (lot.era >= 4) propForklift(f, -hu * 0.52, hv * 0.62, Y0, 1, crane);
      else propCart(f, -hu * 0.52, hv * 0.62, Y0, wc(rgb('#7e5a3c')), stone);
    }
  });
}

/** 5. Terracotta & Ceramic Tile Works: long tunnel-kiln shed with rhythmic brick flues, tiled office & clay pallets. */
export function buildCeramicTileKiln(lot: Lot): void {
  const { f, hu, hv, boarded, activeLit, wc, seed } = mkCtx(lot, 433);
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#8c7e70')), 0, Y0);
  yardDress(lot);
  const terra = wc(rgb('#b85c3a'));
  const cream = wc(rgb('#dfd2bc'));
  const roof = wc(rgb('#8c4028'));

  // Long rear tunnel-kiln shed with 5 brick buttresses, 2 arched kiln loading portals & 4 lifted banded flues
  const u0 = -hu * 0.88, u1 = hu * 0.88, v0 = -hv * 0.78, vMid = -hv * 0.1;
  const h = FLOOR_H * 1.45;
  const flueCol = wc(rgb('#8c4c38'));
  const timber = wc(rgb('#785234'));
  f.rbox(f.b.s, u0, v0, u1, vMid, Y0, h, terra, { top: roof });
  f.prismU(f.b.s, u0 - 0.015, u1 + 0.015, v0 - 0.015, vMid + 0.015, Y0 + h + 0.002, 0.075, roof);
  for (let i = 0; i < 5; i++) {
    const bu = u0 + 0.06 + i * ((u1 - u0 - 0.12) / 4);
    f.rbox(f.b.s, bu - 0.018, vMid + 0.002, bu + 0.018, vMid + 0.024, Y0, h - 0.01, shade(terra, 0.88));
  }
  for (const ku of [hu * 0.2, hu * 0.6]) {
    archFace(f, f.b.s, ku, vMid, 0, 1, 0, 0.068, Y0 + 0.004, Y0 + 0.095, wc(rgb('#5c4a42')), 0, 0.005);
  }
  for (let i = 0; i < 4; i++) {
    const cu = u0 + 0.14 + i * ((u1 - u0 - 0.28) / 3);
    f.box(f.b.s, cu, Y0 + h + 0.05, (v0 + vMid) * 0.5, 0.032, 0.12, 0.032, flueCol);
    f.box(f.b.s, cu, Y0 + h + 0.125, (v0 + vMid) * 0.5, 0.038, 0.012, 0.038, cream);
    chimneyStack(f, cu, (v0 + vMid) * 0.5, Y0 + h + 0.14, 0.04, flueCol, 0.024, !boarded && activeLit > 0 && i % 2 === 0);
  }
  // Open-sided timber terracotta drying shelter over right clay-pallet yard
  const shU0 = hu * 0.18, shU1 = hu * 0.82, shV0 = hv * 0.1, shV1 = hv * 0.62;
  for (const pu of [shU0 + 0.02, shU1 - 0.02]) {
    for (const pv of [shV0 + 0.02, shV1 - 0.02]) {
      f.box(f.b.s, pu, Y0, pv, 0.018, 0.095, 0.018, timber);
    }
  }
  f.quad(
    f.b.s,
    [shU0 - 0.012, Y0 + 0.095, shV1 + 0.015],
    [shU1 + 0.012, Y0 + 0.095, shV1 + 0.015],
    [shU1 + 0.012, Y0 + 0.125, shV0 - 0.012],
    [shU0 - 0.012, Y0 + 0.125, shV0 - 0.012],
    roof
  );
  // Front cream-stucco tiled office annex on -u (cleanly clear of kiln eaves)
  const topO = windowedBlock(f, -hu * 0.84, hv * 0.06, -hu * 0.08, hv * 0.58, Y0, 1, {
    wall: cream, trim: terra, roof, lit: activeLit, boarded, parapet: false, clutter: false, office: true,
  }, seed);
  pitchedRoof(f, -hu * 0.84, hv * 0.06, -hu * 0.08, hv * 0.58, topO, 0.068, roof, { kind: 'hip', overhang: 0.012 });
  indBeacon(f, -hu * 0.46, hv * 0.61, Y0 + 0.064, FURNACE_GLOW, activeLit);

  detail(f, () => {
    for (const pv of [hv * 0.22, hv * 0.48]) {
      propPallet(f, hu * 0.36, pv, Y0, terra);
      propPallet(f, hu * 0.64, pv, Y0, wc(rgb('#c8824c')));
    }
    if (!boarded) propCart(f, hu * 0.04, hv * 0.66, Y0, timber, terra);
  });
}

/** 6. Specialty Coachbuilder Garage: streamlined white-and-crimson masonry shop with curved glass corner office. */
export function buildCustomCoachworks(lot: Lot): void {
  const { f, hu, hv, boarded, activeLit, wc, seed } = mkCtx(lot, 439);
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#807d74')), 0, Y0);
  yardDress(lot, true);
  const white = wc(rgb('#eceae4'));
  const crimson = wc(rgb('#a82e32'));
  const roof = wc(rgb('#7a8086'));

  const u0 = -hu * 0.86, u1 = hu * 0.68, v0 = -hv * 0.76, v1 = hv * 0.34;
  const h = FLOOR_H * 1.7;
  f.rbox(f.b.s, u0, v0, u1, v1, Y0, h, white, { top: roof });
  // Bold crimson racing-stripe belt wrapping facade
  f.rbox(f.b.s, u0 - 0.008, v1 + 0.002, u1 + 0.012, v1 + 0.016, Y0 + h - 0.044, 0.026, crimson);
  // Curved reflective glass corner engineering office drum with opaque white metal roof cap!
  const dr = Math.min(0.15, hu * 0.28);
  f.cyl(f.b.g, u1 - 0.02, Y0, v1 - 0.02, dr, h + 0.03, dayGlassTint(wc(IND_GLASS), COOL_LIT, activeLit > 0, 0.15), 10, dr, white, activeLit > 0 ? 0.21 : 0);
  f.cyl(f.b.m, u1 - 0.02, Y0 + h + 0.032, v1 - 0.02, dr + 0.01, 0.016, white, 10);
  // Twin wide lifted coachbuilding service bays
  for (const du of [-hu * 0.48, hu * 0.04]) {
    f.face(f.b.s, du, v1, 0, 1, -0.11, 0.11, Y0 + 0.004, Y0 + 0.105, wc(rgb('#48505a')), 0, 0.005);
  }
  parapet(f, u0 + 0.01, v0 + 0.01, u1 - 0.01, v1 - 0.01, Y0 + h + 0.004, 0.024, 0.016, white);
  // Rooftop paint-booth exhaust stacks & skylight strip (5th-facade polish)
  f.rbox(f.b.m, -hu * 0.62, -hv * 0.42, hu * 0.12, -hv * 0.16, Y0 + h + 0.004, 0.048, wc(rgb('#8894a0')));
  f.cyl(f.b.m, -hu * 0.48, Y0 + h + 0.054, -hv * 0.3, 0.024, 0.058, wc(rgb('#b8c4ce')), 8);
  f.cyl(f.b.m, -hu * 0.14, Y0 + h + 0.054, -hv * 0.3, 0.024, 0.058, wc(rgb('#b8c4ce')), 8);
  indBeacon(f, -hu * 0.22, v1 + 0.02, Y0 + h + 0.006, SAFETY_AMBER, activeLit);
  void seed;

  detail(f, () => {
    if (!boarded) {
      car(f, -hu * 0.46, hv * 0.68, false, crimson, Y0);
      car(f, hu * 0.14, hv * 0.68, false, wc(rgb('#2b5c8a')), Y0);
    }
  });
}

/** 7. Architectural Metal & Foundry Shop: soot-weathered brick gable hall with riveted monitor & glowing louver strip. */
export function buildCopperSmithyWorks(lot: Lot): void {
  const { f, hu, hv, boarded, activeLit, wc, seed } = mkCtx(lot, 443);
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#7c7066')), 0, Y0);
  yardDress(lot);
  const brick = wc(rgb('#7e483a'));
  const iron = wc(rgb('#55756a'));

  const u0 = -hu * 0.86, u1 = hu * 0.86, v0 = -hv * 0.78, v1 = hv * 0.34;
  const h = FLOOR_H * 1.95;
  f.rbox(f.b.s, u0, v0, u1, v1, Y0, h, brick);
  windowsAround(f, u0, v0, u1, v1, [Y0 + FLOOR_H * 1.24], seed, { lit: activeLit, winH: 0.04, office: true }, [0, 1, 3]);
  windowsAround(f, u0, v0, u1, v1, [Y0 + 0.04], seed + 5, { lit: activeLit, winH: 0.04, office: true }, [1, 3]);
  // 4 brick structural side buttresses
  for (const pv of [v0 + 0.055, v1 - 0.055]) {
    f.rbox(f.b.s, u0 - 0.018, pv - 0.014, u0 - 0.003, pv + 0.014, Y0 + 0.004, h - 0.008, shade(brick, 0.88));
    f.rbox(f.b.s, u1 + 0.003, pv - 0.014, u1 + 0.018, pv + 0.014, Y0 + 0.004, h - 0.008, shade(brick, 0.88));
  }
  // Arched iron foundry entry portal
  archFace(f, f.b.s, 0, v1, 0, 1, 0, 0.082, Y0 + 0.004, Y0 + 0.11, wc(rgb('#d2c6b4')), 0, 0.004);
  archFace(f, f.b.s, 0, v1, 0, 1, 0, 0.068, Y0 + 0.004, Y0 + 0.1, wc(rgb('#4c545e')), 0, 0.008);
  f.prismU(f.b.s, u0 - 0.018, u1 + 0.018, v0 - 0.018, v1 + 0.018, Y0 + h + 0.002, 0.1, iron, brick);
  // Reflective foundry ridge monitor ventilator (warm glow at night in office/industrial band, sleek slate glass by day)
  const my = Y0 + h + 0.095;
  f.rbox(f.b.g, -hu * 0.56, -hv * 0.32, hu * 0.56, -hv * 0.1, my, 0.042, dayGlassTint(wc(rgb('#545a62')), WARM_LIT, activeLit > 0, 0.15), { e: activeLit > 0 ? 0.21 : 0 });
  f.rbox(f.b.s, -hu * 0.58, -hv * 0.34, hu * 0.58, -hv * 0.08, my + 0.044, 0.014, iron);
  // Foundry octagonal brick stack with iron hoops (core shaft visible at far zoom)
  f.cyl(f.b.s, hu * 0.62, Y0 + h + 0.02, -hv * 0.54, 0.032, 0.2, brick, 8, 0.025);
  propHoop(f, hu * 0.62, -hv * 0.54, Y0 + h + 0.09, 0.032, 0.01, iron, 8);
  propHoop(f, hu * 0.62, -hv * 0.54, Y0 + h + 0.16, 0.029, 0.01, iron, 8);
  chimneyStack(f, hu * 0.62, -hv * 0.54, Y0 + h + 0.19, 0.04, brick, 0.036, !boarded && activeLit > 0);
  indBeacon(f, -hu * 0.56, v1 + 0.02, Y0 + h - 0.02, SAFETY_AMBER, activeLit);

  detail(f, () => {
    propLadder(f, hu * 0.62, -hv * 0.54 + 0.032, 0, 1, Y0 + h + 0.04, Y0 + h + 0.195, iron, 0.006);
    propStripes(f, 0, v1, 0, 1, -0.08, 0.08, Y0 + 0.113, Y0 + 0.123, 0.004);
    propBollards(f, [[-0.095, v1 + 0.04], [0.095, v1 + 0.04]], Y0, wc(rgb('#c8763e')));
    // Scrap metal bin & ingot crates
    f.rbox(f.b.m, -hu * 0.74, hv * 0.52, -hu * 0.24, hv * 0.78, Y0, 0.056, wc(rgb('#687078')));
    cargoCrates(f, hu * 0.42, hv * 0.64, Y0, seed + 11, { scale: 0.8 });
  });
}

/** 8. Steam Timber Dry-Kiln & Mill: timber-clad planing hall, twin corrugated drying kilns & cyclone sawdust collector. */
export function buildLumberKilnPlaningMill(lot: Lot): void {
  const { f, hu, hv, boarded, activeLit, wc, seed } = mkCtx(lot, 449);
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#8c7c64')), 0, Y0);
  yardDress(lot);
  const timber = wc(rgb('#9b6c40'));
  const alum = wc(rgb('#b8c2ca'));
  const roof = wc(rgb('#8f4c36'));

  // Main timber planing mill on -u
  const u0 = -hu * 0.88, uMid = hu * 0.14, v0 = -hv * 0.78, v1 = hv * 0.32;
  const h = FLOOR_H * 1.75;
  f.rbox(f.b.s, u0, v0, uMid, v1, Y0, h, timber);
  windowsAround(f, u0, v0, uMid, v1, [Y0 + 0.03, Y0 + FLOOR_H * 1.02], seed, { lit: activeLit, winH: 0.042, office: true }, [0, 3]);
  f.prismU(f.b.s, u0 - 0.015, uMid + 0.015, v0 - 0.015, v1 + 0.015, Y0 + h + 0.002, 0.088, roof, timber);
  roofStrips(f, u0, uMid, v1 + 0.015, Y0 + h + 0.002, (v0 + v1) * 0.5, Y0 + h + 0.09, 8, shade(roof, 0.8), 0.14);

  // Twin corrugated aluminum steam dry-kiln chambers on +u with rooftop steam exhaust hoods & overhead steam pipe
  const kilnH = FLOOR_H * 1.35;
  for (const pv of [-hv * 0.52, hv * 0.04]) {
    f.rbox(f.b.m, hu * 0.22, pv - 0.16, hu * 0.86, pv + 0.16, Y0, kilnH, alum);
    f.cyl(f.b.m, hu * 0.54, Y0 + kilnH + 0.002, pv, 0.036, 0.056, wc(rgb('#788490')), 8);
  }
  f.hcylV(f.b.m, -hv * 0.52, hv * 0.04, hu * 0.54, Y0 + kilnH + 0.032, 0.014, wc(rgb('#9aa6b2')), 8);
  f.hcylU(f.b.m, uMid - 0.01, hu * 0.54, -hv * 0.24, Y0 + kilnH + 0.032, 0.013, wc(rgb('#9aa6b2')), 8);
  // Tall galvanized cyclone sawdust silo at rear corner with structural hoops & angled blower duct
  f.cyl(f.b.m, -hu * 0.66, Y0 + 0.06, -hv * 0.62, 0.068, 0.22, alum, 10, 0.072);
  f.cyl(f.b.m, -hu * 0.66, Y0, -hv * 0.62, 0.024, 0.06, wc(rgb('#525860')), 8, 0.068);
  propHoop(f, -hu * 0.66, -hv * 0.62, Y0 + 0.16, 0.073, 0.01, roof, 10);
  propHoop(f, -hu * 0.66, -hv * 0.62, Y0 + 0.24, 0.075, 0.01, roof, 10);
  emitStrut(f, f.b.m, [-hu * 0.24, Y0 + h + 0.03, -hv * 0.24], [-hu * 0.66, Y0 + 0.25, -hv * 0.62], 0.014, alum);
  indBeacon(f, -hu * 0.36, v1 + 0.018, Y0 + h - 0.02, SAFETY_AMBER, activeLit);

  detail(f, () => {
    propValve(f, hu * 0.54, -hv * 0.24, Y0 + kilnH + 0.046);
    propRail(f, hu * 0.26, hv * 0.04 + 0.13, hu * 0.82, hv * 0.04 + 0.13, Y0 + kilnH + 0.004, roof, 0.022);
    // Stacked freshly-planed lumber packs in yard
    for (const lu of [-hu * 0.56, -hu * 0.06, hu * 0.46]) {
      f.rbox(f.b.s, lu - 0.1, hv * 0.52, lu + 0.1, hv * 0.76, Y0, 0.056, wc(rgb('#cfa062')));
    }
    if (!boarded) propCart(f, 0, hv * 0.84, Y0, timber, wc(rgb('#cfa062')));
  });
}

// ============================================================================
// FOOD, BEVERAGE & TEXTILE PLANTS (6)
// ============================================================================

/** 9. Heritage Chocolate & Cocoa Works: warm cream-and-cocoa brick factory, corner clock cupola & stainless silos. */
export function buildChocolateConfectionery(lot: Lot): void {
  const { f, hu, hv, boarded, activeLit, wc, seed } = mkCtx(lot, 457);
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#9b948a')), 0, Y0);
  yardDress(lot);
  const cocoa = wc(rgb('#764a38'));
  const cream = wc(rgb('#efe4cc'));
  const roof = wc(rgb('#4d555e'));

  const u0 = -hu * 0.86, u1 = hu * 0.42, v0 = -hv * 0.78, v1 = hv * 0.42;
  const topY = windowedBlock(f, u0, v0, u1, v1, Y0, 3, {
    wall: cocoa, trim: cream, roof, lit: activeLit, boarded, parapet: false, clutter: false, office: true,
  }, seed);
  parapet(f, u0 + 0.01, v0 + 0.01, u1 - 0.01, v1 - 0.01, topY + 0.004, 0.028, 0.016, cream);
  // Corner clock cupola tower + rooftop chiller rack & stainless silo pipe bridge
  f.rbox(f.b.s, u0 + 0.04, v1 - 0.2, u0 + 0.24, v1 - 0.02, topY + 0.004, 0.12, cream);
  f.hip(f.b.s, u0 + 0.14, topY + 0.126, v1 - 0.11, 0.22, 0.2, 0.068, cocoa);
  f.rbox(f.b.m, -hu * 0.2, -hv * 0.48, hu * 0.26, -hv * 0.14, topY + 0.004, 0.052, wc(rgb('#9aa6b2')));
  f.rbox(f.b.m, u1, -hv * 0.22, hu * 0.68, -hv * 0.14, Y0 + 0.22, 0.02, wc(rgb('#cfd8e0')));
  // Twin stainless cocoa-butter storage silos on +u flank
  for (const pv of [-hv * 0.42, hv * 0.08]) {
    f.cyl(f.b.m, hu * 0.68, Y0, pv, 0.095, 0.28, wc(rgb('#cfd8e0')), 12);
    f.dome(f.b.m, hu * 0.68, Y0 + 0.28, pv, 0.095, wc(rgb('#b8c4ce')), 10, 4, 0.5);
  }
  indBeacon(f, u0 + 0.14, v1 + 0.01, topY + 0.06, SAFETY_AMBER, activeLit);

  detail(f, () => {
    if (!boarded) {
      if (lot.era >= 4) lorry(f, hu * 0.1, hv * 0.7, Y0, true, cream, cocoa);
      else propCart(f, hu * 0.1, hv * 0.7, Y0, cocoa, cream);
    }
  });
}

/** 10. Tall Brick Flour & Grain Mill: 4-story red-brick millhouse paired with quad concrete silos & overhead bridge. */
export function buildGrainFlourRollerMill(lot: Lot): void {
  const { f, hu, hv, boarded, activeLit, wc, seed } = mkCtx(lot, 461);
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#9b958b')), 0, Y0);
  yardDress(lot);
  const brick = wc(rgb('#9c4a38'));
  const conc = wc(rgb('#d8d4c8'));
  const roof = wc(rgb('#74493c'));

  // Stately 4-story brick roller-mill building on -u
  const topY = windowedBlock(f, -hu * 0.88, -hv * 0.76, hu * 0.04, hv * 0.46, Y0, 4, {
    wall: brick, trim: conc, roof, lit: activeLit, boarded, parapet: false, clutter: false, office: true,
  }, seed);
  pitchedRoof(f, -hu * 0.88, -hv * 0.76, hu * 0.04, hv * 0.46, topY, 0.095, roof, { kind: 'gable', overhang: 0.016 });

  // Quad slip-formed concrete grain silos on +u side
  const siloH = topY - Y0 + 0.08;
  for (const su of [hu * 0.36, hu * 0.72]) {
    for (const sv of [-hv * 0.46, hv * 0.08]) {
      f.cyl(f.b.s, su, Y0, sv, 0.105, siloH, conc, 12);
    }
  }
  // Headhouse + overhead steel grain conveyor bridge linking mill & silos
  f.rbox(f.b.s, hu * 0.24, -hv * 0.56, hu * 0.84, hv * 0.18, Y0 + siloH + 0.002, 0.068, conc);
  f.rbox(f.b.m, -hu * 0.1, -hv * 0.24, hu * 0.34, -hv * 0.1, topY - 0.03, 0.044, wc(rgb('#788490')));
  indBeacon(f, hu * 0.54, hv * 0.18, Y0 + siloH + 0.072, SAFETY_AMBER, activeLit);

  detail(f, () => {
    if (!boarded) {
      if (lot.era >= 4) lorry(f, -hu * 0.36, hv * 0.74, Y0, true, conc, brick);
      else propCart(f, -hu * 0.36, hv * 0.74, Y0, wc(rgb('#7e5a3c')), conc);
    }
  });
}

/** 11. Tiled Creamery & Cheese Works: hygienic white-glazed brick plant with gleaming milk silos & blue loading bay. */
export function buildIndustrialDairyCreamery(lot: Lot): void {
  const { f, hu, hv, boarded, activeLit, wc, seed } = mkCtx(lot, 463);
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#8f918c')), 0, Y0);
  yardDress(lot);
  const white = wc(rgb('#f0f3f6'));
  const dairyBlue = wc(rgb('#2b6cb0'));
  const steel = wc(rgb('#c8d2dc'));

  const u0 = -hu * 0.86, u1 = hu * 0.44, v0 = -hv * 0.76, v1 = hv * 0.34;
  const topY = windowedBlock(f, u0, v0, u1, v1, Y0, 2, {
    wall: white, trim: dairyBlue, roof: wc(rgb('#8896a4')), lit: activeLit, boarded, parapet: false, clutter: false, office: true,
  }, seed);
  parapet(f, u0 + 0.01, v0 + 0.01, u1 - 0.01, v1 - 0.01, topY + 0.004, 0.026, 0.016, dairyBlue);
  // Core rooftop refrigeration chiller rack + stainless milk manifold piping
  f.rbox(f.b.m, -hu * 0.56, -hv * 0.46, hu * 0.14, -hv * 0.1, topY + 0.004, 0.052, steel);
  f.rbox(f.b.m, u1, -hv * 0.22, hu * 0.7, -hv * 0.14, Y0 + 0.22, 0.02, steel);
  // Blue hygienic loading canopy anchored with steel tension tie-rods
  f.rbox(f.b.s, u0 + 0.06, v1 + 0.004, u1 - 0.06, v1 + 0.14, Y0 + FLOOR_H * 0.96, 0.02, dairyBlue);
  for (const tu of [u0 + 0.14, u1 - 0.14]) {
    emitStrut(f, f.b.m, [tu, Y0 + FLOOR_H * 1.48, v1 + 0.006], [tu, Y0 + FLOOR_H * 0.98, v1 + 0.125], 0.006, steel);
  }
  // Three tall gleaming stainless milk silos with structural hoops, service ladder & top catwalk bridge
  const siloVs = [-hv * 0.56, -hv * 0.18, hv * 0.2] as const;
  for (const sv of siloVs) {
    f.cyl(f.b.m, hu * 0.7, Y0, sv, 0.078, 0.3, steel, 12);
    f.dome(f.b.m, hu * 0.7, Y0 + 0.3, sv, 0.078, white, 10, 4, 0.45);
    propHoop(f, hu * 0.7, sv, Y0 + 0.1, 0.08, 0.01, dairyBlue, 12);
    propHoop(f, hu * 0.7, sv, Y0 + 0.21, 0.08, 0.01, dairyBlue, 12);
  }
  // Top catwalk deck bridging the three milk silos
  f.rbox(f.b.m, hu * 0.65, -hv * 0.56, hu * 0.75, hv * 0.2, Y0 + 0.304, 0.008, shade(steel, 0.85));
  indBeacon(f, -hu * 0.2, v1 + 0.14, Y0 + FLOOR_H * 0.98, CLEAN_CYAN, activeLit);

  detail(f, () => {
    // Move rooftop HVAC cleanly clear of chiller rack, add silo access ladder, safety catwalk rail, valve & bollards
    hvac(f, -hu * 0.24, hv * 0.12, topY + 0.004, 0.12, 0.08, 0.052);
    propLadder(f, hu * 0.7, hv * 0.2 + 0.078, 0, 1, Y0 + 0.02, Y0 + 0.295, dairyBlue, 0.006);
    propRail(f, hu * 0.75, -hv * 0.56, hu * 0.75, hv * 0.2, Y0 + 0.312, dairyBlue, 0.022);
    propValve(f, hu * 0.7, hv * 0.2 + 0.09, Y0 + 0.05);
    propBollards(
      f,
      [
        [u0 + 0.1, v1 + 0.16],
        [u1 - 0.1, v1 + 0.16],
        [hu * 0.58, hv * 0.34],
        [hu * 0.82, hv * 0.34],
      ],
      Y0,
      dairyBlue
    );
    if (!boarded) lorry(f, -hu * 0.2, hv * 0.7, Y0, true, white, dairyBlue);
  });
}

/** 12. Copper Pot-Still Distillery: pagoda-vented stone malting kiln beside glazed stillhouse with copper stills. */
export function buildDistilleryStillhouse(lot: Lot): void {
  const { f, hu, hv, boarded, activeLit, wc, seed } = mkCtx(lot, 467);
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#8c867c')), 0, Y0);
  yardDress(lot);
  const stone = wc(rgb('#b8b0a0'));
  const slate = wc(rgb('#566470'));
  const copper = wc(rgb('#c8763e'));

  // Left glazed stillhouse showing reflective glass bay in f.b.g (warm night glow, sleek glass by day)
  const u0 = -hu * 0.86, uMid = hu * 0.08, v0 = -hv * 0.74, v1 = hv * 0.36;
  const h = FLOOR_H * 2.0;
  const smU = (u0 + uMid) * 0.5;
  const mullSpan = Math.min(0.24, (uMid - u0) * 0.44);
  f.rbox(f.b.s, u0, v0, uMid, v1, Y0, h, stone);
  windowsAround(f, u0, v0, uMid, v1, [Y0 + 0.035, Y0 + FLOOR_H * 1.1], seed, { lit: activeLit, winH: 0.04, office: true }, [3]);
  f.face(f.b.g, smU, v1, 0, 1, -0.26, 0.26, Y0 + 0.02, Y0 + h - 0.03, dayGlassTint(wc(IND_GLASS), WARM_LIT, activeLit > 0, 0.15), activeLit > 0 ? 0.21 : 0, 0.005);
  // 3 stone/iron vertical mullions framing front stillhouse glass bay
  for (const mu of [smU - mullSpan * 0.55, smU, smU + mullSpan * 0.55]) {
    f.rbox(f.b.m, mu - 0.006, v1 + 0.006, mu + 0.006, v1 + 0.015, Y0 + 0.02, h - 0.05, slate);
  }
  pitchedRoof(f, u0, v0, uMid, v1, Y0 + h + 0.002, 0.088, slate, { kind: 'gable', overhang: 0.018, trim: wc(rgb('#ded6c6')) });
  // Signature Scottish pagoda-vented malting kiln on +u side
  const ku0 = hu * 0.16, ku1 = hu * 0.84, kv0 = -hv * 0.62, kv1 = hv * 0.22;
  f.rbox(f.b.s, ku0, kv0, ku1, kv1, Y0, h * 0.92, stone);
  const kTop = Y0 + h * 0.92 + 0.002;
  f.hip(f.b.s, (ku0 + ku1) * 0.5, kTop, (kv0 + kv1) * 0.5, (ku1 - ku0) * 1.04, (kv1 - kv0) * 1.04, 0.11, slate);
  // Pagoda ventilator lantern top (sits cleanly above hip apex at kTop + 0.114)
  f.rbox(f.b.s, (ku0 + ku1) * 0.5 - 0.065, (kv0 + kv1) * 0.5 - 0.065, (ku0 + ku1) * 0.5 + 0.065, (kv0 + kv1) * 0.5 + 0.065, kTop + 0.114, 0.052, wc(rgb('#ece4d4')));
  f.hip(f.b.s, (ku0 + ku1) * 0.5, kTop + 0.168, (kv0 + kv1) * 0.5, 0.17, 0.17, 0.052, slate);
  // Exterior copper condenser vessel + swan-neck copper vapor pipe from stillhouse
  f.cyl(f.b.m, hu * 0.5, Y0, hv * 0.44, 0.072, 0.14, copper, 10);
  emitStrut(f, f.b.m, [uMid - 0.04, Y0 + h * 0.78, v1 + 0.006], [hu * 0.28, Y0 + h * 0.94, hv * 0.42], 0.012, copper);
  emitStrut(f, f.b.m, [hu * 0.28, Y0 + h * 0.94, hv * 0.42], [hu * 0.5, Y0 + 0.135, hv * 0.44], 0.011, copper);
  indBeacon(f, smU, v1 + 0.024, Y0 + h - 0.036, SAFETY_AMBER, activeLit);

  detail(f, () => {
    propValve(f, hu * 0.5, hv * 0.44 + 0.078, Y0 + 0.055);
    // Hooped oak whiskey cask rack in front yard + dray handcart
    for (const bu of [-hu * 0.6, -hu * 0.36, -hu * 0.12]) {
      f.cyl(f.b.s, bu, Y0, hv * 0.66, 0.028, 0.058, wc(rgb('#7e5434')), 8);
      propHoop(f, bu, hv * 0.66, Y0 + 0.014, 0.03, 0.006, slate, 8);
      propHoop(f, bu, hv * 0.66, Y0 + 0.04, 0.03, 0.006, slate, 8);
    }
    if (!boarded) propCart(f, hu * 0.36, hv * 0.72, Y0, wc(rgb('#7e5434')), copper);
  });
}

/** 13. Stainless Craft Canning Brewery: charcoal-and-copper modern brewhouse with rank of 4 conical stainless fermenters. */
export function buildModernCanningBrewery(lot: Lot): void {
  const { f, hu, hv, boarded, activeLit, wc, seed } = mkCtx(lot, 479);
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#827a6c')), 0, Y0);
  yardDress(lot);
  const charcoal = wc(rgb('#4b545e'));
  const copper = wc(rgb('#c87c42'));
  const steel = wc(rgb('#d2dce4'));

  // Main charcoal packaging & canning hall + rooftop glycol chillers & stainless fermenter manifold
  const u0 = -hu * 0.88, u1 = hu * 0.24, v0 = -hv * 0.78, v1 = hv * 0.34;
  const h = FLOOR_H * 1.9;
  const du = (u0 + u1) * 0.5;
  const dw = Math.min(0.11, (u1 - u0) * 0.24);
  f.rbox(f.b.s, u0, v0, u1, v1, Y0, h, charcoal, { top: wc(rgb('#646e78')) });
  f.rbox(f.b.m, u0, v1 + 0.002, u1, v1 + 0.016, Y0 + h - 0.044, 0.03, copper);
  windowRows(f, u0, v0, u1, v1, 0, [Y0 + FLOOR_H * 1.12], seed, { lit: activeLit, winH: 0.042, office: true });
  windowsAround(f, u0, v0, u1, v1, [Y0 + 0.035, Y0 + FLOOR_H * 1.12], seed + 7, { lit: activeLit, winH: 0.042, office: true }, [2, 3]);
  // Copper -u structural pilasters
  for (let i = 0; i < 4; i++) {
    const pv = v0 + 0.06 + i * ((v1 - v0 - 0.12) / 3);
    f.rbox(f.b.m, u0 - 0.014, pv - 0.01, u0 - 0.003, pv + 0.01, Y0 + 0.004, h - 0.008, copper);
  }
  // Front steel loading bay door with copper canopy
  f.face(f.b.s, du, v1, 0, 1, -dw, dw, Y0 + 0.004, Y0 + 0.096, wc(rgb('#48525c')), 0, 0.005);
  f.rbox(f.b.m, du - dw - 0.015, v1 + 0.004, du + dw + 0.015, v1 + 0.065, Y0 + 0.098, 0.014, copper);
  parapet(f, u0 + 0.01, v0 + 0.01, u1 - 0.01, v1 - 0.01, Y0 + h + 0.004, 0.024, 0.016, charcoal);
  f.rbox(f.b.m, -hu * 0.56, -hv * 0.48, hu * 0.02, -hv * 0.14, Y0 + h + 0.004, 0.056, wc(rgb('#8896a4')));
  f.rbox(f.b.m, u1, -hv * 0.2, hu * 0.6, -hv * 0.12, Y0 + 0.2, 0.022, steel);

  // Rank of 4 tall conical-bottom stainless fermenters with copper hoops & top stainless catwalk
  for (let i = 0; i < 4; i++) {
    const fv = -hv * 0.62 + i * (hv * 0.34);
    f.cyl(f.b.m, hu * 0.6, Y0 + 0.05, fv, 0.068, 0.26, steel, 10);
    f.cyl(f.b.m, hu * 0.6, Y0, fv, 0.022, 0.05, wc(rgb('#687480')), 8, 0.068);
    f.dome(f.b.m, hu * 0.6, Y0 + 0.31, fv, 0.068, steel, 8, 4, 0.4);
    propHoop(f, hu * 0.6, fv, Y0 + 0.12, 0.071, 0.01, copper, 10);
    propHoop(f, hu * 0.6, fv, Y0 + 0.23, 0.071, 0.01, copper, 10);
  }
  f.rbox(f.b.m, hu * 0.55, -hv * 0.62, hu * 0.65, hv * 0.4, Y0 + 0.314, 0.008, shade(steel, 0.85));
  indBeacon(f, du, v1 + 0.02, Y0 + h + 0.006, SAFETY_AMBER, activeLit);

  detail(f, () => {
    propRail(f, hu * 0.65, -hv * 0.62, hu * 0.65, hv * 0.4, Y0 + 0.322, copper, 0.022);
    propLadder(f, hu * 0.6, hv * 0.4 + 0.068, 0, 1, Y0 + 0.05, Y0 + 0.31, copper, 0.006);
    propValve(f, hu * 0.6, hv * 0.4 + 0.084, Y0 + 0.06);
    propStripes(f, du, v1 + 0.065, 0, 1, -dw, dw, Y0 + 0.1, Y0 + 0.11, 0.003);
    propBollards(f, [[du - dw - 0.018, v1 + 0.05], [du + dw + 0.018, v1 + 0.05]], Y0, copper);
    if (!boarded) {
      lorry(f, -hu * 0.32, hv * 0.68, Y0, true, steel, copper);
      propPallet(f, hu * 0.56, hv * 0.68, Y0, copper);
    }
  });
}

/** 14. Lancashire Brick Cotton Mill: multi-story red-brick textile mill, corner water-tower belfry, chimney & weave shed. */
export function buildSpinningWeavingMill(lot: Lot): void {
  const { f, hu, hv, boarded, activeLit, wc, seed } = mkCtx(lot, 487);
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#78726a')), 0, Y0);
  yardDress(lot);
  const brick = wc(rgb('#964234'));
  const trim = wc(rgb('#d8cebc'));
  const slate = wc(rgb('#4c545e'));

  // Tall 4-story spinning mill block on back half
  const topM = windowedBlock(f, -hu * 0.86, -hv * 0.78, hu * 0.64, -hv * 0.02, Y0, 4, {
    wall: brick, trim, roof: slate, lit: activeLit, boarded, parapet: false, clutter: false, office: true,
  }, seed);
  parapet(f, -hu * 0.85, -hv * 0.77, hu * 0.63, -hv * 0.03, topM + 0.004, 0.028, 0.016, trim);
  // Corner Victorian water-tower stair turret at (-u, -v) + rooftop daylight skylight monitor
  const sawGlass = dayGlassTint(wc(IND_GLASS), WARM_LIT, activeLit > 0, 0.15);
  const monY = topM + 0.005;
  f.rbox(f.b.g, -hu * 0.42, -hv * 0.62, hu * 0.48, -hv * 0.26, monY, 0.048, sawGlass, { e: activeLit > 0 ? 0.2 : 0 });
  f.prismU(f.b.s, -hu * 0.44, hu * 0.5, -hv * 0.64, -hv * 0.24, monY + 0.05, 0.042, slate, trim);
  f.rbox(f.b.s, -hu * 0.86, -hv * 0.24, -hu * 0.54, 0, topM + 0.004, 0.12, brick, { top: trim });
  f.hip(f.b.s, -hu * 0.7, topM + 0.126, -hv * 0.12, hu * 0.34, hv * 0.26, 0.072, slate);
  // Tall octagonal brick mill chimney on +u with 3 iron hoop bands (core tapered shaft visible at far zoom)
  const chH = topM - Y0 + 0.24;
  f.cyl(f.b.s, hu * 0.76, Y0, -hv * 0.44, 0.052, chH, brick, 8, 0.036);
  for (const t of [0.28, 0.56, 0.82]) {
    propHoop(f, hu * 0.76, -hv * 0.44, Y0 + chH * t, 0.052 - 0.016 * t + 0.004, 0.012, slate, 10);
  }
  chimneyStack(f, hu * 0.76, -hv * 0.44, topM + 0.21, 0.04, brick, 0.04, !boarded && activeLit > 0);
  // Low north-light sawtooth weaving shed attached at front with outward-facing sloped roofs, glazed north faces & closed gables
  const shH = FLOOR_H * 1.1;
  f.rbox(f.b.s, -hu * 0.84, hv * 0.02, hu * 0.62, hv * 0.56, Y0, shH, brick, { top: slate });
  archFace(f, f.b.s, -hu * 0.11, hv * 0.56, 0, 1, 0, 0.072, Y0 + 0.004, Y0 + 0.092, trim, 0, 0.004);
  archFace(f, f.b.s, -hu * 0.11, hv * 0.56, 0, 1, 0, 0.058, Y0 + 0.004, Y0 + 0.084, wc(rgb('#48525c')), 0, 0.008);
  const sawEnd = shade(slate, 0.86);
  for (const [sv0, sv1] of [[hv * 0.04, hv * 0.28], [hv * 0.3, hv * 0.54]] as const) {
    const sy = Y0 + shH + 0.002;
    f.quad(f.b.s, [hu * 0.62, sy, sv0], [-hu * 0.84, sy, sv0], [-hu * 0.84, sy + 0.058, sv1], [hu * 0.62, sy + 0.058, sv1], slate);
    f.quad(f.b.g, [-hu * 0.84, sy, sv1], [hu * 0.62, sy, sv1], [hu * 0.62, sy + 0.058, sv1], [-hu * 0.84, sy + 0.058, sv1], sawGlass, activeLit > 0 ? 0.19 : 0);
    f.tri(f.b.s, [hu * 0.62, sy, sv1], [hu * 0.62, sy, sv0], [hu * 0.62, sy + 0.058, sv1], sawEnd);
    f.tri(f.b.s, [-hu * 0.84, sy, sv0], [-hu * 0.84, sy, sv1], [-hu * 0.84, sy + 0.058, sv1], sawEnd);
  }
  indBeacon(f, -hu * 0.1, hv * 0.58, Y0 + shH - 0.02, SAFETY_AMBER, activeLit);

  detail(f, () => {
    propVent(f, -hu * 0.66, -hv * 0.56, monY, slate);
    propVent(f, hu * 0.54, -hv * 0.14, monY, slate);
    propLadder(f, hu * 0.76, -hv * 0.44 + 0.052, 0, 1, Y0 + 0.02, Y0 + chH - 0.04, slate, 0.006);
    if (!boarded) cargoCrates(f, hu * 0.4, hv * 0.66, Y0, seed + 17, { scale: 0.75 });
  });
}

// ============================================================================
// WAREHOUSES, LOGISTICS & FREIGHT TERMINALS (6)
// ============================================================================

/** 15. Rail-to-Truck Transload Terminal: long steel canopy shelter, raised concrete deck, dock bays & crane beam. */
export function buildRailSpurTransloadShed(lot: Lot): void {
  const { f, hu, hv, boarded, activeLit, wc, seed } = mkCtx(lot, 491);
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#585e64')), 0, Y0);
  yardDress(lot, true);
  const conc = wc(rgb('#b8b6b0'));
  const steel = wc(rgb('#3e5a74'));
  const roof = wc(rgb('#a96a48'));

  // Raised concrete transload platform + enclosed freight office on -u
  f.rbox(f.b.s, -hu * 0.88, -hv * 0.72, hu * 0.88, hv * 0.24, Y0, 0.044, conc);
  f.rbox(f.b.s, -hu * 0.86, -hv * 0.68, -hu * 0.12, hv * 0.2, Y0 + 0.046, FLOOR_H * 1.55, steel, { top: roof });
  windowRows(f, -hu * 0.86, -hv * 0.68, -hu * 0.12, hv * 0.2, 0, [Y0 + 0.07], seed, { lit: activeLit, winH: 0.044, office: true });
  // Open-sided steel transload shelter canopy on +u side with overhead yellow crane beam & rooftop monitor
  const canY = Y0 + 0.046 + FLOOR_H * 1.55;
  for (const pu of [hu * 0.04, hu * 0.44, hu * 0.82]) {
    f.box(f.b.m, pu, Y0 + 0.046, -hv * 0.64, 0.022, FLOOR_H * 1.55, 0.022, steel);
    f.box(f.b.m, pu, Y0 + 0.046, hv * 0.18, 0.022, FLOOR_H * 1.55, 0.022, steel);
  }
  f.rbox(f.b.m, hu * 0.02, -hv * 0.28, hu * 0.84, -hv * 0.2, canY - 0.03, 0.022, wc(rgb('#d89428')));
  f.rbox(f.b.m, -hu * 0.88, -hv * 0.74, hu * 0.88, hv * 0.3, canY + 0.002, 0.022, roof);
  f.prismU(f.b.m, -hu * 0.68, hu * 0.68, -hv * 0.38, -hv * 0.08, canY + 0.026, 0.048, shade(roof, 0.92), steel);
  indBeacon(f, hu * 0.44, hv * 0.3, canY + 0.004, SAFETY_AMBER, activeLit);

  detail(f, () => {
    if (!boarded) {
      lorry(f, -hu * 0.44, hv * 0.62, Y0, false, wc(rgb('#e8ecf0')), steel);
      lorry(f, hu * 0.36, hv * 0.62, Y0, false, wc(rgb('#c85a32')), conc);
      propPallet(f, hu * 0.44, -hv * 0.22, Y0 + 0.046, wc(rgb('#c49860')));
    }
    // the rail spur itself, behind the platform, with a boxcar waiting to be unloaded
    const sleeper = wc(rgb('#5a4636')), rail = wc(rgb('#9aa2aa'));
    for (let u = -hu * 0.86; u < hu * 0.86; u += 0.055) f.rbox(f.b.s, u, -hv * 0.93, u + 0.016, -hv * 0.75, Y0 + 0.001, 0.003, sleeper);
    for (const rv of [-hv * 0.89, -hv * 0.8]) f.rbox(f.b.m, -hu * 0.9, rv, hu * 0.9, rv + 0.008, Y0 + 0.0055, 0.006, rail);
    if (!boarded) {
      const car0 = -hu * 0.12, car1 = hu * 0.56;
      f.rbox(f.b.s, car0, -hv * 0.91, car1, -hv * 0.77, Y0 + 0.022, 0.07, wc(rgb('#8c3f2e')), { top: wc(rgb('#6e5a50')) });
      f.face(f.b.s, (car0 + car1) / 2, -hv * 0.91, 0, -1, -0.05, 0.05, Y0 + 0.028, Y0 + 0.084, wc(rgb('#c9b08a')), 0, 0.004);
      for (const cu of [car0 + 0.04, car1 - 0.04]) f.rbox(f.b.m, cu - 0.024, -hv * 0.9, cu + 0.024, -hv * 0.78, Y0 + 0.012, 0.009, wc(rgb('#30343a')));
    }
  });
}

/** 16. Express Parcel Air-Cargo Hub: sweeping curved-truss white & aviation-amber hall, courier bays & mezzanine. */
export function buildAirCargoSortHub(lot: Lot): void {
  const { f, hu, hv, boarded, activeLit, wc, seed } = mkCtx(lot, 499);
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#7a776f')), 0, Y0);
  yardDress(lot);
  const white = wc(rgb('#e8edf2'));
  const amber = wc(rgb('#e09428'));
  const navy = wc(rgb('#425e80'));

  const u0 = -hu * 0.88, u1 = hu * 0.88, v0 = -hv * 0.78, v1 = hv * 0.28;
  const h = FLOOR_H * 1.9;
  f.rbox(f.b.s, u0, v0, u1, v1, Y0, h, white, { top: wc(rgb('#b8c4ce')) });
  // Side clerestory ribbons & structural navy pilasters
  windowsAround(f, u0, v0, u1, v1, [Y0 + h * 0.62], seed, { lit: activeLit, winH: 0.038, office: true }, [1, 3]);
  for (let i = 0; i < 4; i++) {
    const pv = v0 + 0.08 + i * ((v1 - v0 - 0.16) / 3);
    f.rbox(f.b.m, u0 - 0.014, pv - 0.012, u0 - 0.002, pv + 0.012, Y0, h, navy);
    f.rbox(f.b.m, u1 + 0.002, pv - 0.012, u1 + 0.014, pv + 0.012, Y0, h, navy);
  }
  // Aviation-amber express corporate ribbon & 3D navy dock seals framing rapid-roll courier bays
  f.rbox(f.b.s, u0, v1 + 0.002, u1, v1 + 0.016, Y0 + h - 0.044, 0.032, amber);
  for (const du of [-hu * 0.56, -hu * 0.18, hu * 0.2, hu * 0.58]) {
    f.rbox(f.b.s, du - 0.082, v1 + 0.002, du + 0.082, v1 + 0.018, Y0, 0.106, navy);
    f.face(f.b.s, du, v1 + 0.018, 0, 1, -0.062, 0.062, Y0 + 0.004, Y0 + 0.094, wc(rgb('#4d5a68')), 0, 0.004);
  }
  // Sweeping curved barrel-truss roof articulated with 4 structural navy arch ribs
  const barrelY = Y0 + h + 0.002;
  f.barrelU(f.b.m, u0 - 0.01, u1 + 0.01, v0, v1, barrelY, 0.095, wc(rgb('#cfd8e0')), 10, 0, navy);
  for (let i = 0; i < 4; i++) {
    const ru = u0 + 0.08 + i * ((u1 - u0 - 0.16) / 3);
    barrelRibU(f, f.b.m, ru - 0.008, ru + 0.008, v0, v1, barrelY, 0.095, navy, 10, 0.008, -0.002);
  }
  // Elevated reflective glazed parcel-sorting control pod with mullions, cantilevered sun visor & opaque cap
  f.rbox(f.b.g, -hu * 0.34, v1 - 0.16, hu * 0.34, v1 + 0.02, Y0 + h + 0.004, 0.078, dayGlassTint(wc(IND_GLASS), COOL_LIT, activeLit > 0, 0.15), { e: activeLit > 0 ? 0.22 : 0 });
  for (const mu of [-hu * 0.18, 0, hu * 0.18]) {
    f.rbox(f.b.m, mu - 0.005, v1 + 0.022, mu + 0.005, v1 + 0.028, Y0 + h + 0.004, 0.078, white);
  }
  f.rbox(f.b.m, -hu * 0.36, v1 - 0.17, hu * 0.36, v1 + 0.06, Y0 + h + 0.084, 0.016, white);
  indBeacon(f, 0, v1 + 0.064, Y0 + h + 0.084, SAFETY_AMBER, activeLit);

  detail(f, () => {
    for (const du of [-hu * 0.56, -hu * 0.18, hu * 0.2, hu * 0.58]) {
      propStripes(f, du, v1 + 0.018, 0, 1, -0.07, 0.07, Y0 + 0.096, Y0 + 0.105, 0.003);
    }
    propBollards(
      f,
      [
        [-hu * 0.72, v1 + 0.04],
        [-hu * 0.37, v1 + 0.04],
        [0.01, v1 + 0.04],
        [hu * 0.39, v1 + 0.04],
        [hu * 0.74, v1 + 0.04],
      ],
      Y0,
      amber
    );
    if (!boarded) {
      lorry(f, -hu * 0.46, hv * 0.64, Y0, false, white, amber);
      lorry(f, hu * 0.42, hv * 0.64, Y0, false, amber, navy);
    }
  });
}

/** 17. Concrete Silo & Aggregate Depot: elevated hopper bins, angled enclosed conveyor gallery & weighbridge booth. */
export function buildBulkAggregateTerminal(lot: Lot): void {
  const { f, hu, hv, boarded, activeLit, wc } = mkCtx(lot, 503);
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#8b8070')), 0, Y0);
  yardDress(lot);
  const conc = wc(rgb('#bab6ae'));
  const steel = wc(rgb('#4d5a66'));
  const rust = wc(rgb('#b86034'));

  // Twin tall cement silos at rear-left with structural hoops & top catwalk bridge
  for (const su of [-hu * 0.64, -hu * 0.24]) {
    f.cyl(f.b.s, su, Y0, -hv * 0.48, 0.12, 0.38, conc, 12);
    f.cyl(f.b.m, su, Y0 + 0.382, -hv * 0.48, 0.125, 0.024, steel, 12);
    propHoop(f, su, -hv * 0.48, Y0 + 0.14, 0.123, 0.012, steel, 12);
    propHoop(f, su, -hv * 0.48, Y0 + 0.27, 0.123, 0.012, steel, 12);
  }
  f.rbox(f.b.m, -hu * 0.64, -hv * 0.52, -hu * 0.24, -hv * 0.44, Y0 + 0.408, 0.008, steel);
  // Elevated aggregate hopper bins on steel legs at +u
  const hopY = Y0 + 0.12;
  for (const pu of [hu * 0.14, hu * 0.78]) {
    for (const pv of [-hv * 0.56, hv * 0.04]) {
      f.box(f.b.m, pu, Y0, pv, 0.022, 0.12, 0.022, steel);
    }
  }
  f.rbox(f.b.m, hu * 0.12, -hv * 0.58, hu * 0.8, hv * 0.06, hopY, 0.14, rust, { top: wc(rgb('#8c867c')) });
  // Continuous angled enclosed conveyor truss linking hopper to silo top
  emitStrut(f, f.b.m, [hu * 0.36, hopY + 0.125, -hv * 0.48], [-hu * 0.44, Y0 + 0.388, -hv * 0.48], 0.022, steel);
  for (const dv of [-0.034, 0.034]) {
    emitStrut(f, f.b.m, [hu * 0.36, hopY + 0.108, -hv * 0.48 + dv], [-hu * 0.44, Y0 + 0.372, -hv * 0.48 + dv], 0.006, rust);
    emitStrut(f, f.b.m, [hu * 0.36, hopY + 0.144, -hv * 0.48 + dv], [-hu * 0.44, Y0 + 0.408, -hv * 0.48 + dv], 0.006, shade(steel, 1.15));
  }
  // Weighbridge gatehouse booth at front-left with reflective glass & overhanging cap
  f.rbox(f.b.s, -hu * 0.78, hv * 0.34, -hu * 0.32, hv * 0.68, Y0, FLOOR_H * 1.1, conc);
  f.rbox(f.b.s, -hu * 0.81, hv * 0.31, -hu * 0.29, hv * 0.71, Y0 + FLOOR_H * 1.1 + 0.002, 0.016, steel);
  f.face(f.b.g, -hu * 0.55, hv * 0.68, 0, 1, -0.14, 0.14, Y0 + 0.03, Y0 + 0.088, dayGlassTint(wc(IND_GLASS), WARM_LIT, activeLit > 0, 0.15), activeLit > 0 ? 0.2 : 0, 0.005);
  indBeacon(f, -hu * 0.44, -hv * 0.48, Y0 + 0.42, SAFETY_AMBER, activeLit);

  detail(f, () => {
    propLadder(f, -hu * 0.24, -hv * 0.48 + 0.12, 0, 1, Y0 + 0.02, Y0 + 0.38, steel, 0.006);
    propRail(f, -hu * 0.64, -hv * 0.44, -hu * 0.24, -hv * 0.44, Y0 + 0.416, rust, 0.024);
    propBollards(
      f,
      [
        [-hu * 0.8, hv * 0.74],
        [-hu * 0.3, hv * 0.74],
        [-hu * 0.24, hv * 0.42],
      ],
      Y0,
      rust
    );
    if (!boarded) lorry(f, hu * 0.34, hv * 0.58, Y0, true, conc, rust);
  });
}

/** 18. Bowstring-Truss Freight Depot: barrel-vaulted bowstring-truss brick warehouse with end clerestory & truck apron. */
export function buildArchTrussHangarDepot(lot: Lot): void {
  const { f, hu, hv, boarded, activeLit, wc, seed } = mkCtx(lot, 509);
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#807d74')), 0, Y0);
  yardDress(lot);
  const brick = wc(rgb('#96503e'));
  const trim = wc(rgb('#dad2c4'));
  const roof = wc(rgb('#6f857a'));

  const u0 = -hu * 0.88, u1 = hu * 0.88, v0 = -hv * 0.78, v1 = hv * 0.3;
  const h = FLOOR_H * 1.65;
  f.rbox(f.b.s, u0, v0, u1, v1, Y0, h, brick);
  // Side industrial sash windows & 4 brick structural pilasters along both flanks
  windowsAround(f, u0, v0, u1, v1, [Y0 + h * 0.54], seed, { lit: activeLit, winH: 0.044, office: true }, [1, 3]);
  for (let i = 0; i < 4; i++) {
    const pv = v0 + 0.08 + i * ((v1 - v0 - 0.16) / 3);
    f.rbox(f.b.s, u0 - 0.014, pv - 0.014, u0 - 0.002, pv + 0.014, Y0, h, shade(brick, 0.88));
    f.rbox(f.b.s, u1 + 0.002, pv - 0.014, u1 + 0.014, pv + 0.014, Y0, h, shade(brick, 0.88));
  }
  // Iconic bowstring-truss barrel roof running along V (fixed u0..u1, v0..v1 order!) + 4 steel arch ribs
  const barrelY = Y0 + h + 0.002;
  f.barrelV(f.b.s, u0 - 0.01, u1 + 0.01, v0, v1, barrelY, 0.12, roof, 10, 0, brick);
  for (let i = 0; i < 4; i++) {
    const rv = v0 + 0.08 + i * ((v1 - v0 - 0.16) / 3);
    barrelRibV(f, f.b.m, u0 - 0.01, u1 + 0.01, rv - 0.008, rv + 0.008, barrelY, 0.12, trim, 10, 0.008, -0.002);
  }
  // Curved reflective clerestory glass strip on front arch face + vertical steel mullions
  f.face(f.b.g, 0, v1, 0, 1, -(u1 - u0) * 0.34, (u1 - u0) * 0.34, Y0 + h + 0.018, Y0 + h + 0.072, dayGlassTint(wc(IND_GLASS), WARM_LIT, activeLit > 0, 0.15), activeLit > 0 ? 0.21 : 0, 0.005);
  for (const mu of [-(u1 - u0) * 0.17, 0, (u1 - u0) * 0.17]) {
    f.rbox(f.b.m, mu - 0.005, v1 + 0.007, mu + 0.005, v1 + 0.014, Y0 + h + 0.018, 0.054, trim);
  }
  // Covered steel truck loading canopy with diagonal tie-rods & lifted steel bays
  f.rbox(f.b.m, u0 + 0.06, v1 + 0.004, u1 - 0.06, v1 + 0.14, Y0 + 0.115, 0.018, trim);
  for (const tu of [-hu * 0.58, 0, hu * 0.58]) {
    emitStrut(f, f.b.m, [tu, Y0 + h - 0.015, v1 + 0.006], [tu, Y0 + 0.133, v1 + 0.125], 0.006, wc(rgb('#5c6670')));
  }
  for (const du of [-hu * 0.46, 0, hu * 0.46]) {
    f.face(f.b.s, du, v1, 0, 1, -0.09, 0.09, Y0 + 0.004, Y0 + 0.102, wc(rgb('#464e58')), 0, 0.005);
  }
  indBeacon(f, 0, v1 + 0.14, Y0 + 0.134, SAFETY_AMBER, activeLit);

  detail(f, () => {
    propStripes(f, 0, v1 + 0.14, 0, 1, -(u1 - u0) * 0.42, (u1 - u0) * 0.42, Y0 + 0.117, Y0 + 0.131, 0.003);
    propBollards(
      f,
      [
        [-hu * 0.62, v1 + 0.05],
        [-hu * 0.24, v1 + 0.05],
        [hu * 0.24, v1 + 0.05],
        [hu * 0.62, v1 + 0.05],
      ],
      Y0,
      wc(rgb('#d89428'))
    );
    if (!boarded) {
      if (lot.era >= 4) lorry(f, -hu * 0.44, hv * 0.66, Y0, false, trim, brick);
      else propCart(f, -hu * 0.44, hv * 0.66, Y0, wc(rgb('#7e5a3c')), trim);
    }
  });
}

/** 19. Automated Cube-Storage Depot: tall windowless fluted-aluminum AS/RS rack tower with cyan light bar & dispatch dock. */
export function buildVerticalAutomatedTower(lot: Lot): void {
  const { f, hu, hv, boarded, activeLit, wc } = mkCtx(lot, 521);
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#72747a')), 0, Y0);
  yardDress(lot);
  const alum = wc(rgb('#cfd8e0'));
  const slate = wc(rgb('#485666'));

  // Tall high-bay automated vertical rack cube at rear
  const u0 = -hu * 0.84, u1 = hu * 0.84, v0 = -hv * 0.8, vMid = hv * 0.04;
  const hTower = FLOOR_H * 4.4;
  f.rbox(f.b.m, u0, v0, u1, vMid, Y0, hTower, alum, { top: slate });
  // Crisp vertical aluminum fluting ribs along front face + mirrored -u and +u flanks
  for (let i = 0; i < 6; i++) {
    const fu = u0 + 0.08 + i * ((u1 - u0 - 0.16) / 5);
    f.rbox(f.b.m, fu - 0.014, vMid + 0.002, fu + 0.014, vMid + 0.028, Y0 + 0.01, hTower - 0.02, shade(alum, 0.9));
  }
  for (let i = 0; i < 4; i++) {
    const fv = v0 + 0.08 + i * ((vMid - v0 - 0.16) / 3);
    f.rbox(f.b.m, u0 - 0.022, fv - 0.014, u0 - 0.002, fv + 0.014, Y0 + 0.01, hTower - 0.02, shade(alum, 0.9));
    f.rbox(f.b.m, u1 + 0.002, fv - 0.014, u1 + 0.022, fv + 0.014, Y0 + 0.01, hTower - 0.02, shade(alum, 0.9));
  }
  // Low dispatch & robotics dock annex in front with 3D slate dock seals & lit rooftop skylight
  const dockH = FLOOR_H * 1.35;
  const dRoofY = Y0 + dockH + 0.004;
  const dHalf = Math.min(0.08, hu * 0.17);
  f.rbox(f.b.s, u0, vMid + 0.032, u1, hv * 0.46, Y0, dockH, slate, { top: wc(rgb('#6b7682')) });
  f.rbox(f.b.g, -hu * 0.56, vMid + 0.07, hu * 0.56, hv * 0.36, dRoofY, 0.036, dayGlassTint(wc(IND_GLASS), COOL_LIT, activeLit > 0, 0.15), { e: activeLit > 0 ? 0.21 : 0 });
  f.rbox(f.b.m, -hu * 0.58, vMid + 0.06, hu * 0.58, hv * 0.37, dRoofY + 0.038, 0.012, slate);
  for (const du of [-hu * 0.42, 0, hu * 0.42]) {
    f.rbox(f.b.s, du - dHalf - 0.014, hv * 0.46 + 0.002, du + dHalf + 0.014, hv * 0.46 + 0.02, Y0, 0.104, shade(slate, 0.92));
    f.face(f.b.s, du, hv * 0.46 + 0.02, 0, 1, -dHalf, dHalf, Y0 + 0.004, Y0 + 0.094, alum, 0, 0.004);
  }
  if (activeLit > 0) {
    f.rbox(f.b.e, u0 + 0.06, vMid + 0.03, u1 - 0.06, vMid + 0.046, Y0 + hTower - 0.044, 0.022, CLEAN_CYAN, { e: 3.88 });
  } else {
    f.rbox(f.b.m, u0 + 0.06, vMid + 0.03, u1 - 0.06, vMid + 0.046, Y0 + hTower - 0.044, 0.022, slate);
  }
  parapet(f, u0 + 0.01, v0 + 0.01, u1 - 0.01, vMid - 0.01, Y0 + hTower + 0.004, 0.028, 0.016, slate);
  f.rbox(f.b.m, -hu * 0.34, -hv * 0.56, hu * 0.34, -hv * 0.24, Y0 + hTower + 0.004, 0.072, alum);

  detail(f, () => {
    propRail(f, u0 + 0.04, hv * 0.43, u1 - 0.04, hv * 0.43, dRoofY, alum, 0.022);
    for (const du of [-hu * 0.42, 0, hu * 0.42]) {
      propStripes(f, du, hv * 0.46 + 0.02, 0, 1, -dHalf, dHalf, Y0 + 0.096, Y0 + 0.103, 0.003);
    }
    propBollards(
      f,
      [
        [-hu * 0.62, hv * 0.46 + 0.042],
        [-hu * 0.21, hv * 0.46 + 0.042],
        [hu * 0.21, hv * 0.46 + 0.042],
        [hu * 0.62, hv * 0.46 + 0.042],
      ],
      Y0,
      wc(rgb('#e0a028'))
    );
    if (!boarded) {
      lorry(f, -hu * 0.4, hv * 0.72, Y0, true, alum, slate);
      lorry(f, hu * 0.4, hv * 0.72, Y0, true, wc(rgb('#2e7bb8')), alum);
    }
  });
}

/** 20. Coastal Reefer & Crate Depot: twin ribbed maritime sheds flanking an active stacked shipping container yard. */
export function buildPortContainerDepot(lot: Lot): void {
  const { f, hu, hv, boarded, activeLit, wc, rr } = mkCtx(lot, 523);
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#807c72')), 0, Y0);
  yardDress(lot, true);
  const shedCol = wc(rgb('#4d818e'));
  const roof = wc(rgb('#b4704c'));

  // Left & right narrow maritime storage sheds with rooftop parapets, vents & roll-up doors
  const h = FLOOR_H * 1.5;
  f.rbox(f.b.s, -hu * 0.88, -hv * 0.78, -hu * 0.34, hv * 0.46, Y0, h, shedCol, { top: roof });
  f.rbox(f.b.s, hu * 0.34, -hv * 0.78, hu * 0.88, hv * 0.46, Y0, h, shedCol, { top: roof });
  parapet(f, -hu * 0.87, -hv * 0.77, -hu * 0.35, hv * 0.45, Y0 + h + 0.004, 0.02, 0.014, roof);
  parapet(f, hu * 0.35, -hv * 0.77, hu * 0.87, hv * 0.45, Y0 + h + 0.004, 0.02, 0.014, roof);
  f.face(f.b.s, -hu * 0.61, hv * 0.46, 0, 1, -0.09, 0.09, Y0 + 0.004, Y0 + 0.098, wc(rgb('#485460')), 0, 0.005);
  f.face(f.b.s, hu * 0.61, hv * 0.46, 0, 1, -0.09, 0.09, Y0 + 0.004, Y0 + 0.098, wc(rgb('#485460')), 0, 0.005);
  // Open twin-beam yellow straddle gantry bridge + central hoist cab
  const gy = Y0 + 0.24;
  const craneCol = wc(rgb('#d89428'));
  for (const gu of [-hu * 0.26, hu * 0.26]) {
    f.box(f.b.m, gu, Y0, -hv * 0.26, 0.02, 0.24, 0.02, craneCol);
    f.box(f.b.m, gu, Y0, hv * 0.26, 0.02, 0.24, 0.02, craneCol);
    f.rbox(f.b.m, gu - 0.016, -hv * 0.28, gu + 0.016, hv * 0.28, gy, 0.022, craneCol);
  }
  f.rbox(f.b.m, -hu * 0.28, -hv * 0.06, hu * 0.28, hv * 0.06, gy + 0.024, 0.024, shade(craneCol, 0.92));
  indBeacon(f, 0, hv * 0.06, gy + 0.05, SAFETY_AMBER, activeLit);

  // Stacked colorful ISO shipping containers in central yard
  const cCols = [rgb('#b83e32'), rgb('#2b6898'), rgb('#347a4e'), rgb('#d4842c')];
  container(f, 0, Y0, -hv * 0.56, true, wc(pick(cCols, rr(1))));
  container(f, 0, Y0, -hv * 0.04, true, wc(pick(cCols, rr(2))));
  container(f, 0, Y0 + 0.078, -hv * 0.04, true, wc(pick(cCols, rr(3))));

  detail(f, () => {
    if (!boarded) {
      propForklift(f, 0, hv * 0.58, Y0, 1, wc(rgb('#d89428')));
      lampPost(f, -hu * 0.74, hv * 0.76, Y0, 0.095, activeLit > 0);
      lampPost(f, hu * 0.74, hv * 0.76, Y0, 0.095, activeLit > 0);
    }
  });
}

// ============================================================================
// HIGH-TECH, AUTO, PHARMA & HEAVY MANUFACTURING (6)
// ============================================================================

/** 21. EV Battery Cell Gigafactory: silver-white clean mega-hall, emerald corporate ribbon, solar roof & dry-room towers. */
export function buildBatteryGigaplant(lot: Lot): void {
  const { f, hu, hv, boarded, activeLit, wc, seed } = mkCtx(lot, 541);
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#78766e')), 0, Y0);
  yardDress(lot);
  const white = wc(rgb('#e6ecf2'));
  const emerald = wc(rgb('#268a62'));
  const solar = wc(rgb('#30527a'));

  const u0 = -hu * 0.88, u1 = hu * 0.88, v0 = -hv * 0.8, v1 = hv * 0.36;
  const h = FLOOR_H * 2.25;
  const scrubberSteel = wc(rgb('#b8c4ce'));
  f.rbox(f.b.s, u0, v0, u1, v1, Y0, h, white, { top: wc(rgb('#9aa6b2')) });
  // Side structural architectural fins & clerestory windows
  windowsAround(f, u0, v0, u1, v1, [Y0 + h * 0.6], seed + 13, { lit: activeLit, winH: 0.038, office: true }, [1, 3]);
  for (let i = 0; i < 4; i++) {
    const pv = v0 + 0.1 + i * ((v1 - v0 - 0.2) / 3);
    f.rbox(f.b.m, u0 - 0.014, pv - 0.012, u0 - 0.002, pv + 0.012, Y0, h, emerald);
    f.rbox(f.b.m, u1 + 0.002, pv - 0.012, u1 + 0.014, pv + 0.012, Y0, h, emerald);
  }
  // Emerald clean-energy ribbon + glazed engineering front band (office schedule)
  f.rbox(f.b.s, u0, v1 + 0.002, u1, v1 + 0.016, Y0 + h - 0.044, 0.032, emerald);
  windowRows(f, u0, v0, u1, v1, 0, [Y0 + 0.03, Y0 + FLOOR_H * 1.15], seed, { lit: activeLit, winH: 0.042, office: true });
  // Expansive rooftop tilted PV solar rows + twin dry-room exhaust scrubbers with header duct
  const ry = Y0 + h + 0.005;
  parapet(f, u0 + 0.01, v0 + 0.01, u1 - 0.01, v1 - 0.01, ry, 0.026, 0.016, white);
  const pvU0 = u0 + 0.09, pvU1 = hu * 0.28;
  for (let i = 0; i < 4; i++) {
    const rv0 = v0 + 0.1 + i * ((v1 - v0 - 0.2) / 4);
    const rv1 = rv0 + (v1 - v0 - 0.2) / 4 - 0.04;
    f.rbox(f.b.m, pvU0 + 0.02, rv0, pvU1 - 0.02, rv0 + 0.014, ry, 0.024, scrubberSteel);
    f.quad(f.b.g, [pvU0, ry + 0.006, rv1], [pvU1, ry + 0.006, rv1], [pvU1, ry + 0.03, rv0], [pvU0, ry + 0.03, rv0], solar);
  }
  f.hcylU(f.b.m, hu * 0.34, hu * 0.62, -hv * 0.2, ry + 0.075, 0.02, scrubberSteel, 8);
  for (const pv of [-hv * 0.44, hv * 0.04]) {
    f.cyl(f.b.m, hu * 0.62, ry, pv, 0.072, 0.12, scrubberSteel, 10);
    propHoop(f, hu * 0.62, pv, ry + 0.045, 0.074, 0.01, emerald, 10);
    propHoop(f, hu * 0.62, pv, ry + 0.095, 0.074, 0.01, emerald, 10);
  }
  if (activeLit > 0) {
    f.rbox(f.b.e, -hu * 0.44, v1 + 0.018, hu * 0.44, v1 + 0.03, Y0 + h - 0.036, 0.016, rgb('#66f2b4'), { e: 3.88 });
  } else {
    f.rbox(f.b.m, -hu * 0.44, v1 + 0.018, hu * 0.44, v1 + 0.03, Y0 + h - 0.036, 0.016, emerald);
  }

  detail(f, () => {
    propRail(f, hu * 0.44, -hv * 0.62, hu * 0.44, hv * 0.18, ry, scrubberSteel, 0.024);
    propBollards(
      f,
      [
        [hu * 0.22, hv * 0.52],
        [hu * 0.48, hv * 0.52],
        [hu * 0.74, hv * 0.52],
      ],
      Y0,
      emerald
    );
    if (!boarded) {
      lorry(f, -hu * 0.46, hv * 0.7, Y0, true, white, emerald);
      car(f, hu * 0.48, hv * 0.7, false, emerald, Y0);
    }
  });
}

/** 22. Heavy Turbine & Steel Works: towering high-bay dark-steel smelter hall, stepped crane monitor & twin blast stacks. */
export function buildTurbineHeavyFoundry(lot: Lot): void {
  const { f, hu, hv, boarded, activeLit, wc, seed } = mkCtx(lot, 547);
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#77766f')), 0, Y0);
  yardDress(lot);
  const steel = wc(rgb('#65717d'));
  const rust = wc(rgb('#8c4632'));
  const safetyOrange = wc(rgb('#d8742a'));

  // Towering high-bay smelter hall with exterior steel I-beam buttresses & side industrial sash windows
  const u0 = -hu * 0.86, u1 = hu * 0.48, v0 = -hv * 0.78, v1 = hv * 0.42;
  const h = FLOOR_H * 2.85;
  f.rbox(f.b.s, u0, v0, u1, v1, Y0, h, steel, { top: shade(steel, 0.9) });
  windowsAround(f, u0, v0, u1, v1, [Y0 + FLOOR_H * 1.45, Y0 + FLOOR_H * 2.15], seed, { lit: activeLit, winH: 0.036, office: true }, [1, 3]);
  for (let i = 0; i < 4; i++) {
    const pv = v0 + 0.08 + i * ((v1 - v0 - 0.16) / 3);
    f.rbox(f.b.m, u0 - 0.018, pv - 0.014, u0 - 0.002, pv + 0.014, Y0, h, shade(steel, 1.15));
    f.rbox(f.b.m, u1 + 0.002, pv - 0.014, u1 + 0.018, pv + 0.014, Y0, h, shade(steel, 1.15));
  }
  for (const bu of [u0 + 0.1, u1 - 0.1]) {
    f.rbox(f.b.m, bu - 0.016, v1 + 0.002, bu + 0.016, v1 + 0.02, Y0, h, shade(steel, 1.15));
  }
  parapet(f, u0 + 0.01, v0 + 0.01, u1 - 0.01, v1 - 0.01, Y0 + h + 0.004, 0.024, 0.016, steel);
  // Stepped reflective furnace clerestory monitor along roof ridge (sleek glass by day, warm glow at night)
  const monY = Y0 + h + 0.004;
  f.rbox(f.b.g, u0 + 0.08, -hv * 0.36, u1 - 0.08, hv * 0.04, monY, 0.068, dayGlassTint(wc(rgb('#545c64')), WARM_LIT, activeLit > 0, 0.15), { e: activeLit > 0 ? 0.21 : 0 });
  f.prismU(f.b.s, u0 + 0.06, u1 - 0.06, -hv * 0.38, hv * 0.06, monY + 0.07, 0.052, shade(steel, 0.92));
  // Twin tall safety-banded heavy blast stacks on +u flank + cylindrical exhaust collector pipes
  f.cyl(f.b.s, hu * 0.72, Y0, -hv * 0.5, 0.058, h + 0.22, rust, 10, 0.04);
  f.cyl(f.b.s, hu * 0.72, Y0, hv * 0.08, 0.054, h + 0.18, steel, 10, 0.038);
  for (let i = 0; i < 3; i++) {
    const hy = Y0 + h * 0.45 + i * 0.095;
    const bandCol = i % 2 === 0 ? safetyOrange : wc(rgb('#c8d0d8'));
    propHoop(f, hu * 0.72, -hv * 0.5, hy, 0.052 - i * 0.004, 0.016, bandCol, 10);
    propHoop(f, hu * 0.72, hv * 0.08, hy - 0.02, 0.048 - i * 0.004, 0.016, bandCol, 10);
  }
  f.hcylU(f.b.m, u1, hu * 0.72, -hv * 0.5, Y0 + h * 0.68, 0.026, rust, 8);
  f.hcylU(f.b.m, u1, hu * 0.72, hv * 0.08, Y0 + h * 0.58, 0.024, shade(steel, 1.15), 8);
  chimneyStack(f, hu * 0.72, -hv * 0.5, Y0 + h + 0.19, 0.04, rust, 0.044, !boarded && activeLit > 0);
  chimneyStack(f, hu * 0.72, hv * 0.08, Y0 + h + 0.15, 0.04, steel, 0.042, !boarded && activeLit > 0);
  // Lifted heavy steel blast-door apron + steel protective hood + hazard beacon
  f.face(f.b.s, (u0 + u1) * 0.5, v1, 0, 1, -0.18, 0.18, Y0 + 0.004, Y0 + 0.14, wc(rgb('#464e58')), 0, 0.005);
  f.rbox(f.b.m, (u0 + u1) * 0.5 - 0.2, v1 + 0.004, (u0 + u1) * 0.5 + 0.2, v1 + 0.06, Y0 + 0.144, 0.018, shade(steel, 1.15));
  indBeacon(f, (u0 + u1) * 0.5, v1 + 0.062, Y0 + 0.146, SAFETY_AMBER, activeLit);

  detail(f, () => {
    propLadder(f, hu * 0.72, hv * 0.08 + 0.054, 0, 1, Y0 + 0.02, Y0 + h + 0.12, wc(rgb('#c8d0d8')), 0.006);
    propStripes(f, (u0 + u1) * 0.5, v1 + 0.06, 0, 1, -0.18, 0.18, Y0 + 0.146, Y0 + 0.16, 0.003);
    waterTank(f, -hu * 0.62, hv * 0.68, Y0, 0.78);
    if (!boarded) {
      if (lot.era >= 4) lorry(f, hu * 0.26, hv * 0.72, Y0, true, rust, steel);
      else propCart(f, hu * 0.26, hv * 0.72, Y0, rust, wc(rgb('#9aa6b2')));
    }
  });
}

/** 23. Photonics & Optics Cleanroom: ultra-clean white composite pavilion, glass lab wing & exterior stainless ducts. */
export function buildOpticsLaserCleanroom(lot: Lot): void {
  const { f, hu, hv, boarded, activeLit, wc, seed } = mkCtx(lot, 557);
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#8a887e')), 0, Y0);
  yardDress(lot, true);
  const white = wc(rgb('#eef2f6'));
  const steel = wc(rgb('#bac6d2'));
  const glass = wc(rgb('#4d8ca8'));

  // Vibration-isolated windowless cleanroom core on rear
  const h = FLOOR_H * 2.15;
  f.rbox(f.b.s, -hu * 0.86, -hv * 0.78, hu * 0.86, -hv * 0.04, Y0, h, white, { top: steel });
  // Cantilevered reflective glazed photonics research front wing (opaque roof cap at L809)
  f.rbox(f.b.g, -hu * 0.82, -hv * 0.02, hu * 0.52, hv * 0.52, Y0, FLOOR_H * 1.75, dayGlassTint(glass, COOL_LIT, activeLit > 0, 0.15), { e: activeLit > 0 ? 0.21 : 0 });
  f.rbox(f.b.m, -hu * 0.84, -hv * 0.04, hu * 0.54, hv * 0.54, Y0 + FLOOR_H * 1.75 + 0.002, 0.022, white);
  // Exterior gleaming stainless clean-air handling ducts + rooftop HEPA penthouse
  for (let i = 0; i < 3; i++) {
    const dv = -hv * 0.62 + i * (hv * 0.34);
    f.cyl(f.b.m, hu * 0.72, Y0 + 0.02, dv, 0.046, h + 0.08, steel, 10);
  }
  const ry = Y0 + h + 0.004;
  parapet(f, -hu * 0.85, -hv * 0.77, hu * 0.85, -hv * 0.05, ry, 0.026, 0.016, white);
  f.rbox(f.b.m, -hu * 0.44, -hv * 0.58, hu * 0.34, -hv * 0.24, ry, 0.068, steel);
  for (let i = 0; i < 4; i++) yardPaint(f, -hu * 0.72 + i * hu * 0.36, -hv * 0.19, -hu * 0.5 + i * hu * 0.36, -hv * 0.09, Y0 + h, wc(rgb('#4d86a8')));
  indBeacon(f, -hu * 0.15, hv * 0.54, Y0 + FLOOR_H * 1.78, CLEAN_CYAN, activeLit);
  void seed;

  detail(f, () => {
    if (!boarded) {
      f.tree(-hu * 0.72, hv * 0.78, 0.44, 0.14, false, Y0);
      car(f, hu * 0.42, hv * 0.76, false, white, Y0);
    }
  });
}

/** 24. Biopharma Fermentation Facility: clinical white processing block, glass bioreactor atrium & sterile buffer tanks. */
export function buildVaccineBioreactorPlant(lot: Lot): void {
  const { f, hu, hv, boarded, activeLit, wc, seed } = mkCtx(lot, 563);
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#89897f')), 0, Y0);
  yardDress(lot);
  const white = wc(rgb('#f0f4f6'));
  const teal = wc(rgb('#28888c'));
  const steel = wc(rgb('#c8d4de'));

  // Main clinical biopharma block (office schedule)
  const topY = windowedBlock(f, -hu * 0.86, -hv * 0.76, hu * 0.36, hv * 0.46, Y0, 3, {
    wall: white, trim: teal, roof: wc(rgb('#9aa6b2')), lit: activeLit, boarded, parapet: false, clutter: false, office: true,
  }, seed);
  parapet(f, -hu * 0.85, -hv * 0.75, hu * 0.35, hv * 0.45, topY + 0.004, 0.028, 0.016, teal);
  // Rooftop HEPA clean-air penthouse
  f.rbox(f.b.m, -hu * 0.56, -hv * 0.48, hu * 0.14, hv * 0.14, topY + 0.005, 0.088, steel);
  // Twin sterile stainless bioreactor tanks + reflective glazed atrium with opaque roof lid!
  for (const pv of [-hv * 0.46, hv * 0.12]) {
    f.cyl(f.b.m, hu * 0.66, Y0, pv, 0.095, 0.32, steel, 12);
    f.dome(f.b.m, hu * 0.66, Y0 + 0.32, pv, 0.095, white, 10, 4, 0.45);
  }
  const atrH = FLOOR_H * 2.2;
  f.rbox(f.b.g, hu * 0.36, -hv * 0.24, hu * 0.56, hv * 0.2, Y0, atrH, dayGlassTint(wc(IND_GLASS), COOL_LIT, activeLit > 0, 0.15), { e: activeLit > 0 ? 0.21 : 0 });
  f.rbox(f.b.m, hu * 0.35, -hv * 0.25, hu * 0.57, hv * 0.21, Y0 + atrH + 0.002, 0.018, white);
  indBeacon(f, -hu * 0.24, hv * 0.48, topY + 0.01, CLEAN_CYAN, activeLit);

  detail(f, () => {
    if (!boarded) {
      lampPost(f, -hu * 0.74, hv * 0.78, Y0, 0.09, activeLit > 0);
      car(f, hu * 0.28, hv * 0.74, true, teal, Y0);
    }
  });
}

/** 25. Automotive Paint & Assembly Hall: two-tier metallic assembly line, robotics gallery & finished-car staging bay. */
export function buildEvTestTrackAssembly(lot: Lot): void {
  const { f, hu, hv, boarded, activeLit, wc, seed } = mkCtx(lot, 569);
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#77766f')), 0, Y0);
  yardDress(lot, true);
  const silver = wc(rgb('#cfd6de'));
  const royal = wc(rgb('#265288'));
  const roof = wc(rgb('#8e969e'));

  // Main wide assembly line hall + vehicle roll-out bay doors + perimeter parapet
  const u0 = -hu * 0.88, u1 = hu * 0.88, v0 = -hv * 0.8, v1 = hv * 0.22;
  const h1 = FLOOR_H * 1.95;
  f.rbox(f.b.s, u0, v0, u1, v1, Y0, h1, silver, { top: roof });
  f.rbox(f.b.s, u0, v1 + 0.002, u1, v1 + 0.016, Y0 + h1 - 0.044, 0.032, royal);
  for (const du of [-hu * 0.48, 0, hu * 0.48]) {
    f.face(f.b.s, du, v1, 0, 1, -0.1, 0.1, Y0 + 0.004, Y0 + 0.1, wc(rgb('#46505c')), 0, 0.005);
  }
  // Second-tier reflective glazed robotics observation mezzanine + paint-shop scrubber stacks
  const y2 = Y0 + h1 + 0.004;
  parapet(f, u0 + 0.01, v0 + 0.01, u1 - 0.01, v1 - 0.01, y2, 0.022, 0.014, silver);
  f.rbox(f.b.g, -hu * 0.64, -hv * 0.14, hu * 0.64, v1 - 0.02, y2, FLOOR_H * 1.05, dayGlassTint(wc(IND_GLASS), COOL_LIT, activeLit > 0, 0.15), { e: activeLit > 0 ? 0.21 : 0 });
  f.rbox(f.b.m, -hu * 0.66, -hv * 0.16, hu * 0.66, v1, y2 + FLOOR_H * 1.05 + 0.002, 0.018, royal);
  for (const su of [-hu * 0.56, 0, hu * 0.56]) {
    f.cyl(f.b.m, su, y2, -hv * 0.56, 0.042, 0.16, wc(rgb('#8c98a4')), 8);
  }
  indBeacon(f, 0, v1 + 0.02, y2 + FLOOR_H * 1.06, CLEAN_CYAN, activeLit);
  void seed;

  detail(f, () => {
    // Row of freshly assembled vehicles in front staging bay
    if (!boarded) {
      car(f, -hu * 0.56, hv * 0.62, false, wc(rgb('#c83e34')), Y0);
      car(f, -hu * 0.18, hv * 0.62, false, royal, Y0);
      car(f, hu * 0.2, hv * 0.62, false, silver, Y0);
      car(f, hu * 0.58, hv * 0.62, false, wc(rgb('#2e8864')), Y0);
    }
  });
}

/** 26. Aerospace & Avionics Assembly: wide-span matte-titanium hangar, arched truss roof & rooftop radar radome. */
export function buildDroneAvionicsWorks(lot: Lot): void {
  const { f, hu, hv, boarded, activeLit, wc, seed } = mkCtx(lot, 571);
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#807c72')), 0, Y0);
  yardDress(lot);
  const titan = wc(rgb('#a6b0ba'));
  const dark = wc(rgb('#56647a'));
  const radome = wc(rgb('#f0f4f8'));

  const u0 = -hu * 0.88, u1 = hu * 0.88, v0 = -hv * 0.8, v1 = hv * 0.34;
  const h = FLOOR_H * 2.15;
  f.rbox(f.b.m, u0, v0, u1, v1, Y0, h, titan);
  // Wide sliding hangar bay doors on street front (lifted metallic slate) + overhead steel track beam
  f.face(f.b.s, 0, v1, 0, 1, -(u1 - u0) * 0.36, (u1 - u0) * 0.36, Y0 + 0.004, Y0 + h * 0.66, dark, 0, 0.005);
  f.rbox(f.b.m, -(u1 - u0) * 0.4, v1 + 0.004, (u1 - u0) * 0.4, v1 + 0.024, Y0 + h * 0.662, 0.015, shade(dark, 1.15));
  // Glazed upper avionics engineering strip on front & side flanks (office schedule)
  windowRows(f, u0, v0, u1, v1, 0, [Y0 + h * 0.78], seed, { lit: activeLit, winH: 0.036, office: true });
  windowsAround(f, u0, v0, u1, v1, [Y0 + h * 0.78], seed + 7, { lit: activeLit, winH: 0.036, office: true }, [1, 3]);
  // Arched titanium hangar vault roof articulated with 4 dark titanium ribs + rooftop geodesic radar calibration radome
  const barrelY = Y0 + h + 0.002;
  f.barrelU(f.b.m, u0 - 0.01, u1 + 0.01, v0, v1, barrelY, 0.11, shade(titan, 0.92), 10, 0, dark);
  for (let i = 0; i < 4; i++) {
    const ru = u0 + 0.08 + i * ((u1 - u0 - 0.16) / 3);
    barrelRibU(f, f.b.m, ru - 0.008, ru + 0.008, v0, v1, barrelY, 0.11, dark, 10, 0.008, -0.002);
  }
  const radY = Y0 + h + 0.105;
  f.cyl(f.b.m, hu * 0.44, radY, -hv * 0.24, 0.068, 0.038, dark, 10);
  f.ellipsoid(f.b.s, hu * 0.44, radY + 0.095, -hv * 0.24, 0.088, 0.078, 0.088, radome, 10, 6);
  indBeacon(f, -hu * 0.48, v1 + 0.018, Y0 + h - 0.01, CLEAN_CYAN, activeLit);

  detail(f, () => {
    propStripes(f, 0, v1 + 0.024, 0, 1, -(u1 - u0) * 0.36, (u1 - u0) * 0.36, Y0 + h * 0.664, Y0 + h * 0.675, 0.003);
    propBollards(f, [[-(u1 - u0) * 0.38, v1 + 0.048], [(u1 - u0) * 0.38, v1 + 0.048]], Y0, wc(rgb('#e0a028')));
    propVent(f, -hu * 0.36, -hv * 0.23, Y0 + h + 0.11, dark);
    propRail(f, -hu * 0.24, -hv * 0.23, hu * 0.2, -hv * 0.23, Y0 + h + 0.114, radome, 0.022);
    if (!boarded) {
      lorry(f, -hu * 0.28, hv * 0.68, Y0, true, radome, dark);
      cargoCrates(f, hu * 0.42, hv * 0.68, Y0, seed + 19, { scale: 0.8 });
      lampPost(f, -hu * 0.76, hv * 0.72, Y0, 0.095, activeLit > 0);
      lampPost(f, hu * 0.76, hv * 0.72, Y0, 0.095, activeLit > 0);
    }
  });
}

/** 27. Brick Press & Bookbindery Works: multi-bay Victorian brick printshop with arched sash & clerestory ridge. */
export function buildHeritagePrintBindery(lot: Lot): void {
  const { f, hu, hv, boarded, activeLit, wc, seed } = mkCtx(lot, 577);
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#78746d')), 0, Y0);
  yardDress(lot);
  const brick = wc(rgb('#9b4d3b'));
  const trim = wc(rgb('#ded5c4'));
  const slate = wc(rgb('#4c545e'));
  const glass = dayGlassTint(wc(rgb('#527488')), WARM_LIT, activeLit > 0, 0.15);

  const u0 = -hu * 0.86, u1 = hu * 0.86, v0 = -hv * 0.76, v1 = hv * 0.36;
  const topY = windowedBlock(f, u0, v0, u1, v1, Y0, 3, {
    wall: brick, trim, roof: slate, lit: activeLit, boarded, parapet: false, clutter: false, office: true,
  }, seed);
  parapet(f, u0 + 0.01, v0 + 0.01, u1 - 0.01, v1 - 0.01, topY + 0.004, 0.028, 0.016, trim);
  // Rooftop glazed daylight ridge monitor running lengthwise
  const monY = topY + 0.005;
  f.rbox(f.b.g, u0 + 0.14, -hv * 0.38, u1 - 0.14, hv * 0.02, monY, 0.055, glass, { e: activeLit > 0 ? 0.2 : 0 });
  f.prismU(f.b.s, u0 + 0.12, u1 - 0.12, -hv * 0.4, hv * 0.04, monY + 0.057, 0.046, slate, trim);
  // Steel sack/paper-roll loading hoist beam at top front cornice
  f.rbox(f.b.m, -0.022, v1 - 0.04, 0.022, v1 + 0.1, topY - 0.01, 0.018, wc(rgb('#525c66')));
  indBeacon(f, -hu * 0.56, v1 + 0.02, Y0 + FLOOR_H * 0.9, SAFETY_AMBER, activeLit);

  detail(f, () => {
    cargoCrates(f, -hu * 0.48, hv * 0.6, Y0, seed + 13, { scale: 0.8 });
    if (!boarded) propPallet(f, hu * 0.42, hv * 0.6, Y0, trim);
  });
}

/** 28. Urban Vertical Hydroponic Facility: clean-ag white block crowned with full-span glass greenhouse & cisterns. */
export function buildRooftopHydroponicFarm(lot: Lot): void {
  const { f, hu, hv, boarded, activeLit, wc, seed } = mkCtx(lot, 587);
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#8e8c82')), 0, Y0);
  yardDress(lot);
  const white = wc(rgb('#eceff2'));
  const green = wc(rgb('#3e8854'));
  const glass = dayGlassTint(wc(rgb('#6ca6b8')), COOL_LIT, activeLit > 0, 0.15);

  const u0 = -hu * 0.86, u1 = hu * 0.48, v0 = -hv * 0.78, v1 = hv * 0.38;
  const topY = windowedBlock(f, u0, v0, u1, v1, Y0, 2, {
    wall: white, trim: green, roof: wc(rgb('#8896a0')), lit: activeLit, boarded, parapet: false, clutter: false, office: true,
  }, seed);
  parapet(f, u0 + 0.01, v0 + 0.01, u1 - 0.01, v1 - 0.01, topY + 0.004, 0.024, 0.016, green);

  // Rooftop glass hydroponic greenhouse with night-lit pitched glass roof (replacing unlit prismU!)
  const ghY = topY + 0.005;
  const ghU0 = u0 + 0.06, ghU1 = u1 - 0.06, ghV0 = v0 + 0.06, ghV1 = hv * 0.06;
  const ghVm = (ghV0 + ghV1) * 0.5;
  const ghRoofY = ghY + 0.097;
  const ghApexY = ghRoofY + 0.062;
  const ghE = activeLit > 0 ? 0.2 : 0;
  f.rbox(f.b.g, ghU0, ghV0, ghU1, ghV1, ghY, 0.095, glass, { e: activeLit > 0 ? 0.21 : 0 });
  f.quad(f.b.g, [ghU0, ghRoofY, ghV1], [ghU1, ghRoofY, ghV1], [ghU1, ghApexY, ghVm], [ghU0, ghApexY, ghVm], glass, ghE);
  f.quad(f.b.g, [ghU1, ghRoofY, ghV0], [ghU0, ghRoofY, ghV0], [ghU0, ghApexY, ghVm], [ghU1, ghApexY, ghVm], shade(glass, 0.92), ghE);
  f.tri(f.b.g, [ghU0, ghRoofY, ghV0], [ghU0, ghRoofY, ghV1], [ghU0, ghApexY, ghVm], shade(glass, 0.9), ghE);
  f.tri(f.b.g, [ghU1, ghRoofY, ghV1], [ghU1, ghRoofY, ghV0], [ghU1, ghApexY, ghVm], shade(glass, 0.9), ghE);
  f.rbox(f.b.m, u0 + 0.05, ghVm - 0.01, u1 - 0.05, ghVm + 0.01, ghApexY - 0.004, 0.014, white);
  // Visible framed hydroponic planter terrace in front of glasshouse
  f.rbox(f.b.s, u0 + 0.08, hv * 0.1, u1 - 0.08, v1 - 0.06, ghY, 0.02, white);
  f.rbox(f.b.s, u0 + 0.11, hv * 0.13, u1 - 0.11, v1 - 0.09, ghY + 0.022, 0.016, wc(rgb('#4d8e46')));
  // Twin vertical rainwater recovery cisterns on +u side
  for (const cv of [-hv * 0.44, hv * 0.06]) {
    f.cyl(f.b.m, hu * 0.72, Y0, cv, 0.085, 0.24, wc(rgb('#b8c8d4')), 10);
    f.cyl(f.b.s, hu * 0.72, Y0 + 0.242, cv, 0.088, 0.018, green, 10);
  }
  indBeacon(f, -hu * 0.2, v1 + 0.02, topY - 0.02, CLEAN_CYAN, activeLit);

  detail(f, () => {
    if (!boarded) lorry(f, -hu * 0.2, hv * 0.7, Y0, true, white, green);
  });
}

/** 29. Automated Cold-Chain Cross-Dock: insulated drive-through hub with twin dock aprons, chillers & solar array. */
export function buildColdChainCrossDock(lot: Lot): void {
  const { f, hu, hv, boarded, activeLit, wc } = mkCtx(lot, 593);
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#807c72')), 0, Y0);
  yardDress(lot, true);
  const ice = wc(rgb('#e4ecf2'));
  const cobalt = wc(rgb('#2a68a8'));
  const solar = wc(rgb('#30527a'));

  // Central elongated cross-dock sorting spine with dock seals & doors on BOTH +v and -v aprons!
  const u0 = -hu * 0.88, u1 = hu * 0.88, v0 = -hv * 0.44, v1 = hv * 0.36;
  const h = FLOOR_H * 1.95;
  f.rbox(f.b.s, u0, v0, u1, v1, Y0, h, ice, { top: wc(rgb('#a4b2be')) });
  f.rbox(f.b.s, u0, v1 + 0.002, u1, v1 + 0.016, Y0 + h - 0.042, 0.028, cobalt);
  for (const du of [-hu * 0.56, -hu * 0.18, hu * 0.18, hu * 0.56]) {
    f.rbox(f.b.s, du - 0.06, v1 + 0.002, du + 0.06, v1 + 0.022, Y0, 0.098, cobalt);
    f.face(f.b.s, du, v1 + 0.022, 0, 1, -0.042, 0.042, Y0 + 0.006, Y0 + 0.086, wc(rgb('#485460')), 0, 0.004);
    f.rbox(f.b.s, du - 0.06, v0 - 0.022, du + 0.06, v0 - 0.002, Y0, 0.098, cobalt);
    f.face(f.b.s, du, v0 - 0.022, 0, -1, -0.042, 0.042, Y0 + 0.006, Y0 + 0.086, wc(rgb('#485460')), 0, 0.004);
  }
  // Rooftop solar panel arrays + dual stainless ammonia refrigeration condensers
  const ry = Y0 + h + 0.005;
  parapet(f, u0 + 0.01, v0 + 0.01, u1 - 0.01, v1 - 0.01, ry, 0.024, 0.016, ice);
  f.rbox(f.b.g, u0 + 0.08, v0 + 0.08, hu * 0.24, v1 - 0.08, ry, 0.014, solar);
  f.rbox(f.b.m, hu * 0.36, v0 + 0.1, hu * 0.78, v1 - 0.1, ry, 0.068, wc(rgb('#8896a4')));
  indBeacon(f, 0, v1 + 0.02, Y0 + h - 0.01, CLEAN_CYAN, activeLit);

  detail(f, () => {
    if (!boarded) {
      lorry(f, -hu * 0.44, hv * 0.68, Y0, false, ice, cobalt);
      lorry(f, hu * 0.44, hv * 0.68, Y0, false, cobalt, ice);
      lorry(f, 0, -hv * 0.72, Y0, true, ice, cobalt);
    }
  });
}

/** 30. Turbine Blade & Composite Works: long-span white-and-sky-blue arched molding hall with staged blade cradles. */
export function buildWindBladeCompositePlant(lot: Lot): void {
  const { f, hu, hv, boarded, activeLit, wc, seed } = mkCtx(lot, 599);
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#747a7e')), 0, Y0);
  yardDress(lot);
  const white = wc(rgb('#ebf0f5'));
  const sky = wc(rgb('#3480b8'));
  const roof = wc(rgb('#b8c4ce'));

  // Long-span arched composite blade-molding hall with side clerestory & structural pilasters
  const u0 = -hu * 0.88, u1 = hu * 0.88, v0 = -hv * 0.8, v1 = hv * 0.24;
  const h = FLOOR_H * 2.1;
  f.rbox(f.b.s, u0, v0, u1, v1, Y0, h, white);
  windowsAround(f, u0, v0, u1, v1, [Y0 + FLOOR_H * 1.1], seed + 7, { lit: activeLit, winH: 0.038, office: true }, [1, 3]);
  for (let i = 0; i < 4; i++) {
    const pv = v0 + 0.08 + i * ((v1 - v0 - 0.16) / 3);
    f.rbox(f.b.m, u0 - 0.014, pv - 0.012, u0 - 0.002, pv + 0.012, Y0, h, sky);
    f.rbox(f.b.m, u1 + 0.002, pv - 0.012, u1 + 0.014, pv + 0.012, Y0, h, sky);
  }
  f.rbox(f.b.s, u0, v1 + 0.002, u1, v1 + 0.016, Y0 + h - 0.044, 0.032, sky);
  windowRows(f, u0, v0, u1, v1, 0, [Y0 + FLOOR_H * 1.1], seed, { lit: activeLit, winH: 0.038, office: true });
  // Sweeping aerodynamic barrel-vault roof articulated with 4 sky-blue arch ribs + curing-oven stacks & manifold
  const barrelY = Y0 + h + 0.002;
  f.barrelU(f.b.m, u0 - 0.01, u1 + 0.01, v0, v1, barrelY, 0.11, roof, 10, 0, sky);
  for (let i = 0; i < 4; i++) {
    const ru = u0 + 0.08 + i * ((u1 - u0 - 0.16) / 3);
    barrelRibU(f, f.b.m, ru - 0.008, ru + 0.008, v0, v1, barrelY, 0.11, sky, 10, 0.008, -0.002);
  }
  f.hcylU(f.b.m, -hu * 0.54, hu * 0.54, -hv * 0.56, Y0 + h + 0.125, 0.018, wc(rgb('#8896a4')), 8);
  for (const su of [-hu * 0.54, hu * 0.54]) {
    f.cyl(f.b.m, su, Y0 + h + 0.04, -hv * 0.56, 0.038, 0.16, wc(rgb('#8896a4')), 8);
  }
  // Oversized sliding hangar bay door with overhead steel track beam
  f.face(f.b.s, 0, v1, 0, 1, -0.22, 0.22, Y0 + 0.004, Y0 + h * 0.68, wc(rgb('#485664')), 0, 0.005);
  f.rbox(f.b.m, -0.28, v1 + 0.004, 0.28, v1 + 0.024, Y0 + h * 0.682, 0.016, sky);
  // Resculpted tapered wind-turbine rotor blade: horizontal cylindrical root hub + 3-stage white airfoil + crimson tip
  const bladeV = hv * 0.57;
  f.hcylU(f.b.m, -hu * 0.74, -hu * 0.56, bladeV, Y0 + 0.068, 0.026, sky, 10);
  f.rbox(f.b.s, -hu * 0.56, bladeV - 0.046, -hu * 0.1, bladeV + 0.046, Y0 + 0.048, 0.038, white);
  f.rbox(f.b.s, -hu * 0.1, bladeV - 0.034, hu * 0.34, bladeV + 0.034, Y0 + 0.052, 0.028, white);
  f.rbox(f.b.s, hu * 0.34, bladeV - 0.022, hu * 0.62, bladeV + 0.022, Y0 + 0.056, 0.02, white);
  f.rbox(f.b.s, hu * 0.62, bladeV - 0.016, hu * 0.74, bladeV + 0.016, Y0 + 0.058, 0.016, wc(rgb('#c83832')));
  for (const cu of [-hu * 0.48, hu * 0.38]) {
    f.box(f.b.m, cu, Y0, bladeV, 0.028, 0.048, 0.086, sky);
  }
  indBeacon(f, 0, v1 + 0.02, Y0 + h + 0.01, CLEAN_CYAN, activeLit);

  detail(f, () => {
    propStripes(f, 0, v1 + 0.024, 0, 1, -0.24, 0.24, Y0 + h * 0.684, Y0 + h * 0.696, 0.003);
    propBollards(
      f,
      [
        [-0.25, v1 + 0.05],
        [0.25, v1 + 0.05],
      ],
      Y0,
      sky
    );
    if (!boarded) {
      propForklift(f, -hu * 0.68, hv * 0.76, Y0, 1, sky);
      lampPost(f, hu * 0.74, hv * 0.78, Y0, 0.095, activeLit > 0);
    }
  });
}

// ============================================================================
// CATALOG EXPORT (30 distinct industrial buildings)
// ============================================================================

export const INDUSTRIAL_EXPANSION_VARIANTS: readonly ComIndVariantEntry[] = [
  // Workshops & craft mills (9) — calibrated across Age I (1), Age II (2-3), and Age III (4-5)
  { name: 'artisanGlassworks', label: 'Venetian Glassblowing Studio', style: 'Artisan Glassworks', fn: dressed(buildArtisanGlassworks, 'works'), structures: ['workshop', 'factory'], minEra: 1 },
  { name: 'boatbuildingShed', label: 'Timber Boatbuilding Yard', style: 'Maritime Boatworks', fn: dressed(buildBoatbuildingShed, 'works'), structures: ['workshop', 'furniture_mill'], minEra: 1 },
  { name: 'precisionToolDieShop', label: 'CNC Tool & Die Works', style: 'Precision Machine Shop', fn: dressed(buildPrecisionToolDieShop, 'works'), structures: ['workshop'], minEra: 4 },
  { name: 'stoneMasonryYard', label: 'Architectural Stone & Marble Works', style: 'Gantry Masonry Yard', fn: dressed(buildStoneMasonryYard, 'works'), structures: ['workshop'], minEra: 1 },
  { name: 'ceramicTileKiln', label: 'Terracotta & Ceramic Tile Works', style: 'Tunnel-Kiln Works', fn: dressed(buildCeramicTileKiln, 'works'), structures: ['workshop', 'factory'], minEra: 1 },
  { name: 'customCoachworks', label: 'Specialty Coachbuilder Garage', style: 'Streamline Coachworks', fn: dressed(buildCustomCoachworks, 'works'), structures: ['workshop', 'auto_plant'], minEra: 4 },
  { name: 'copperSmithyWorks', label: 'Architectural Metal & Foundry Shop', style: 'Heritage Metal Foundry', fn: dressed(buildCopperSmithyWorks, 'works'), structures: ['workshop', 'factory'], minEra: 1 },
  { name: 'lumberKilnPlaningMill', label: 'Steam Timber Dry-Kiln & Mill', style: 'Timber Planing Mill', fn: dressed(buildLumberKilnPlaningMill, 'works'), structures: ['furniture_mill'], minEra: 1 },
  { name: 'heritagePrintBindery', label: 'Brick Press & Bookbindery Works', style: 'Victorian Printworks', fn: dressed(buildHeritagePrintBindery, 'works'), structures: ['workshop', 'factory', 'textile_plant'], minEra: 2 },
  // Food, beverage & textile plants (7)
  { name: 'chocolateConfectionery', label: 'Heritage Chocolate & Cocoa Works', style: 'Confectionery Factory', fn: dressed(buildChocolateConfectionery, 'works'), structures: ['food_plant'], minEra: 3 },
  { name: 'grainFlourRollerMill', label: 'Tall Brick Flour & Grain Mill', style: 'Brick Roller Mill', fn: dressed(buildGrainFlourRollerMill, 'works'), structures: ['food_plant', 'granary'], minEra: 1 },
  { name: 'industrialDairyCreamery', label: 'Tiled Creamery & Cheese Works', style: 'Modern Dairy Plant', fn: dressed(buildIndustrialDairyCreamery, 'works'), structures: ['food_plant'], minEra: 4 },
  { name: 'distilleryStillhouse', label: 'Copper Pot-Still Distillery', style: 'Pagoda Stillhouse', fn: dressed(buildDistilleryStillhouse, 'works'), structures: ['brewery'], minEra: 1 },
  { name: 'modernCanningBrewery', label: 'Stainless Craft Canning Brewery', style: 'Craft Brewhouse', fn: dressed(buildModernCanningBrewery, 'works'), structures: ['brewery'], minEra: 4 },
  { name: 'spinningWeavingMill', label: 'Lancashire Brick Cotton Mill', style: 'Victorian Textile Mill', fn: dressed(buildSpinningWeavingMill, 'works'), structures: ['textile_plant'], minEra: 2 },
  { name: 'rooftopHydroponicFarm', label: 'Urban Vertical Hydroponic Facility', style: 'Clean-Ag Greenhouse', fn: dressed(buildRooftopHydroponicFarm, 'works'), structures: ['food_plant', 'pharma_lab'], minEra: 4 },
  // Warehouses, logistics & freight terminals (7)
  { name: 'railSpurTransloadShed', label: 'Rail-to-Truck Transload Terminal', style: 'Intermodal Transload', fn: dressed(buildRailSpurTransloadShed, 'works'), structures: ['warehouse', 'logistics_hub', 'freight_depot'], minEra: 4 },
  { name: 'airCargoSortHub', label: 'Express Parcel Air-Cargo Hub', style: 'Air-Cargo Hub', fn: dressed(buildAirCargoSortHub, 'works'), structures: ['logistics_hub'], minEra: 4 },
  { name: 'bulkAggregateTerminal', label: 'Concrete Silo & Aggregate Depot', style: 'Bulk Aggregate Depot', fn: dressed(buildBulkAggregateTerminal, 'works'), structures: ['warehouse', 'logistics_hub'], minEra: 4 },
  { name: 'archTrussHangarDepot', label: 'Bowstring-Truss Freight Depot', style: 'Bowstring Freight Hall', fn: dressed(buildArchTrussHangarDepot, 'works'), structures: ['warehouse', 'freight_depot'], minEra: 3 },
  { name: 'verticalAutomatedTower', label: 'Automated Cube-Storage Depot', style: 'AS/RS High-Bay Tower', fn: dressed(buildVerticalAutomatedTower, 'works'), structures: ['warehouse', 'logistics_hub'], minEra: 4 },
  { name: 'portContainerDepot', label: 'Coastal Reefer & Crate Depot', style: 'Container Logistics', fn: dressed(buildPortContainerDepot, 'works'), structures: ['warehouse', 'logistics_hub', 'freight_depot'], minEra: 4 },
  { name: 'coldChainCrossDock', label: 'Automated Cold-Chain Cross-Dock', style: 'Cold-Chain Logistics', fn: dressed(buildColdChainCrossDock, 'works'), structures: ['logistics_hub', 'warehouse'], minEra: 4 },
  // High-tech, auto, pharma & heavy manufacturing (7)
  { name: 'batteryGigaplant', label: 'EV Battery Cell Gigafactory', style: 'Clean-Tech Gigafactory', fn: dressed(buildBatteryGigaplant, 'works'), structures: ['auto_plant', 'electronics_plant'], minEra: 4 },
  { name: 'turbineHeavyFoundry', label: 'Heavy Turbine & Steel Works', style: 'Heavy Steel Foundry', fn: dressed(buildTurbineHeavyFoundry, 'works'), structures: ['factory'], minEra: 3 },
  { name: 'opticsLaserCleanroom', label: 'Photonics & Optics Cleanroom', style: 'Cleanroom Photonics', fn: dressed(buildOpticsLaserCleanroom, 'works'), structures: ['electronics_plant', 'pharma_lab'], minEra: 4 },
  { name: 'vaccineBioreactorPlant', label: 'Biopharma Fermentation Facility', style: 'Biopharma Clean Plant', fn: dressed(buildVaccineBioreactorPlant, 'works'), structures: ['pharma_lab'], minEra: 4 },
  { name: 'evTestTrackAssembly', label: 'Automotive Paint & Assembly Hall', style: 'EV Assembly Plant', fn: dressed(buildEvTestTrackAssembly, 'works'), structures: ['auto_plant'], minEra: 4 },
  { name: 'droneAvionicsWorks', label: 'Aerospace & Avionics Assembly', style: 'Aerospace Hangar', fn: dressed(buildDroneAvionicsWorks, 'works'), structures: ['electronics_plant', 'auto_plant'], minEra: 4 },
  { name: 'windBladeCompositePlant', label: 'Turbine Blade & Composite Works', style: 'Clean-Tech Composites', fn: dressed(buildWindBladeCompositePlant, 'works'), structures: ['factory', 'auto_plant', 'textile_plant'], minEra: 4 },
  // +40 Expansion Wave 2 (reaching 70 Industrial)
  ...INDUSTRIAL_EXPANSION_2_VARIANTS,
];
