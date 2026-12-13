/**
 * Nordic architectural style expansion across all 3 densities (Low D1, Medium D2, High D3 / Age 3 Skyline):
 *  - Low Density (D1): Nyhavn Colorful Canal Townhouse (Copenhagen), Scandinavian Funkis White Villa,
 *    Norwegian Turf-Roof Timber Cabin, Nordic Corner Fika Bakery & Café
 *  - Medium Density (D2): Copenhagen Red-Brick Courtyard Block (Karré), BIG-Inspired Stepped Green Terrace Block,
 *    Scandinavian Waterfront Glass-and-Spruce Office, Bergen Bryggen Stepped-Timber Merchant Row
 *  - High Density (D3 — Age 3): Norra Tornen (Stockholm — OMA), Sara Kulturhus (Skellefteå),
 *    Lighthouse Aarhus (Fyrtårnet — Denmark's tallest)
 */
import type { GeoBatch, RGB } from '../../geoKit.ts';
import { mix, rgb, shade } from '../../geoKit.ts';
import {
  FLOOR_H,
  Frame,
  Lot,
  P,
  awning,
  chimneyStack,
  cornice,
  detail,
  lampPost,
  mansard,
  pad,
  pick,
  pitchedRoof,
  plinth,
  stripedAwning,
  windowedBlock,
} from '../kit.ts';
import {
  COOL_LIT,
  IRON_DARK,
  Pt2,
  RED_BEACON,
  WARM_LIT,
  clampFloorCount,
  dayGlassTint,
  emitCurtainRingStack,
  emitLoft,
  emitSpireBeacon,
  emitStrut,
  lotMetrics,
  rectRing,
} from './shared.ts';
import { nordicPlaza, nordicYard } from './dressing.ts';

const NYHAVN_PALETTE: RGB[] = [
  rgb('#d99b38'), // Nyhavn ochre yellow
  rgb('#c95b45'), // Nyhavn terracotta coral
  rgb('#46788c'), // Nyhavn harbor blue
  rgb('#b54038'), // Danish crimson
  rgb('#6c8f6e'), // Nordic sage
];
const FUNKIS_WHITE = rgb('#f0eee8');
const TURF_GREEN = rgb('#4e7d40');
const HONEY_PINE = rgb('#c4945a');
const DARK_PINE = rgb('#5b412c');
const DANISH_BRICK = rgb('#9c4435');
const COPPER_PATINA = rgb('#5d9a86');
const TERRACOTTA_TILE = rgb('#b25238');
const NORDIC_SLATE = rgb('#6f8398');
const NORDIC_SPRUCE = rgb('#d2a874');
const NORDIC_GLASS = rgb('#6288a6');
const NORRA_CONCRETE = rgb('#b9b1a5');
const NORRA_GLASS = rgb('#3f5568');
const SARA_TIMBER = rgb('#cfa168');
const SARA_GLASS = rgb('#7aa4c0');
const LIGHTHOUSE_WHITE = rgb('#edf1f5');
const LIGHTHOUSE_BLUE = rgb('#6698ba');

/** Emit a crisp non-coplanar 4-sided perimeter parapet / trim frame around `[u0..u1] × [v0..v1]` at `y`. */
function emitRoofFrame(
  f: Frame,
  bat: GeoBatch,
  u0: number,
  v0: number,
  u1: number,
  v1: number,
  y: number,
  h: number,
  thick: number,
  col: RGB,
  topCol?: RGB
): void {
  const top = topCol ?? shade(col, 1.05);
  const t = Math.min(thick, (u1 - u0) * 0.22, (v1 - v0) * 0.22);
  if (t < 0.004) return;
  f.rbox(bat, u0, v1 - t, u1, v1, y, h, col, { top });
  f.rbox(bat, u0, v0, u1, v0 + t, y, h, col, { top });
  const iv0 = v0 + t + 0.002;
  const iv1 = v1 - t - 0.002;
  if (iv1 > iv0 + 0.004) {
    f.rbox(bat, u0, iv0, u0 + t, iv1, y, h, col, { top });
    f.rbox(bat, u1 - t, iv0, u1, iv1, y, h, col, { top });
  }
}

// ================================================================== LOW DENSITY (D1)

/** Nyhavn Colorful Canal Townhouse (Copenhagen): vibrant harbor-front narrow facades with red-tile roof & awning. */
export function buildNordicNyhavnHouse(lot: Lot): void {
  const { f, hu, hv } = lot;
  const m = lotMetrics(lot);
  const { u0, u1, v0, v1, w, boarded, on, lit, wc, seed } = m;

  const colA = wc(pick(NYHAVN_PALETTE, lot.r(464)));
  const colB = wc(pick(NYHAVN_PALETTE, (lot.r(465) + 0.42) % 1));
  const trim = wc(FUNKIS_WHITE);
  const roof = wc(TERRACOTTA_TILE);

  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(P.concrete[1]), 0, 0.01);
  const floors = clampFloorCount(lot, 2, 3);

  if (w >= 0.56) {
    // Classic side-by-side colorful Nyhavn twin narrow canal houses!
    const midU = (u0 + u1) * 0.5;
    const gap = 0.004;
    const yL = windowedBlock(f, u0, v0, midU - gap, v1, 0.012, floors, { wall: colA, trim, roof, lit, boarded, parapet: false, shop: true }, seed);
    const yR = windowedBlock(f, midU + gap, v0, u1, v1, 0.012, Math.max(2, floors - 1), { wall: colB, trim, roof, lit, boarded, parapet: false, shop: true }, seed + 13);
    pitchedRoof(f, u0, v0, midU - gap, v1, yL, 0.135, roof, { kind: 'gable', overhang: 0.018, lit: boarded ? 0 : lit, seed, trim });
    pitchedRoof(f, midU + gap, v0, u1, v1, yR, 0.125, wc(NORDIC_SLATE), { kind: 'gable', overhang: 0.018, lit: boarded ? 0 : lit, seed: seed + 13, trim });
    awning(f, 0, u0 + 0.02, midU - 0.02, v1 + 0.004, 0.012 + FLOOR_H * 0.78, 0.045, wc(rgb('#264c6b')));
  } else {
    const yAll = windowedBlock(f, u0, v0, u1, v1, 0.012, floors, { wall: colA, trim, roof, lit, boarded, parapet: false, shop: true }, seed);
    pitchedRoof(f, u0, v0, u1, v1, yAll, 0.135, roof, { kind: 'gable', overhang: 0.018, lit: boarded ? 0 : lit, seed, trim });
  }
  detail(f, () => {
    if (!boarded) lampPost(f, u1 - 0.04, hv - 0.04, 0.01, 0.08, on);
  });
  nordicYard(lot);
}

/** Scandinavian Funkis White Villa (Stockholm/Oslo): crisp white modernist cube, corner ribbon windows & pine deck. */
export function buildNordicFunkisVilla(lot: Lot): void {
  const { f, hu, hv } = lot;
  const m = lotMetrics(lot);
  const { u0, u1, v0, v1, w, d, boarded, on, lit, wc, seed } = m;
  const s = f.b.s;
  const met = f.b.m;

  const white = wc(FUNKIS_WHITE);
  const pine = wc(HONEY_PINE);
  const roof = wc(P.flatRoof[1]);

  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(P.lawn), 0, 0.01);
  // Warm Scandinavian pine terrace deck
  pad(f, u0 + 0.02, v0 + 0.02, u1 - 0.02, v1 - 0.02, pine, 0.012, 0.014);

  const y1 = windowedBlock(f, u0 + 0.03, v0 + 0.03, u1 - 0.03, v1 - 0.08, 0.028, 1, { wall: white, trim: IRON_DARK, roof, lit, boarded, parapet: false }, seed);
  // Offset cantilevered upper Funkis modernist white box
  const uSplit = u0 + w * 0.22;
  const y2 = windowedBlock(f, uSplit, v0 + 0.03, u1 - 0.03, v1 - 0.03, y1 + 0.004, 1, { wall: white, trim: IRON_DARK, roof, lit, boarded, parapet: true }, seed + 11);

  // Sleek steel corner balcony rail over first-floor terrace
  detail(f, () => {
    f.box(met, (u0 + uSplit) * 0.5 + 0.01, y1 + 0.012, v1 - 0.08, Math.max(0.06, uSplit - u0 - 0.04), 0.026, 0.008, IRON_DARK);
    if (!boarded) lampPost(f, u0 + 0.05, hv - 0.04, 0.01, 0.075, on);
  });
  // Rooftop subtle solar panel tilt
  f.box(s, (uSplit + u1) * 0.5, y2 + 0.004, 0, Math.max(0.08, (u1 - uSplit) * 0.45), 0.014, Math.max(0.08, d * 0.36), wc(rgb('#2a3b52')));
  nordicYard(lot);
}

/** Norwegian Turf-Roof Timber Cabin / Villa: warm honey-log Nordic villa topped with a framed living green turf roof! */
export function buildNordicTurfTimber(lot: Lot): void {
  const { f, hu, hv } = lot;
  const m = lotMetrics(lot);
  const { w, d, boarded, on, lit, wc, seed } = m;
  const s = f.b.s;

  const logWall = wc(HONEY_PINE);
  const crispTrim = wc(FUNKIS_WHITE);
  const spruceTrim = wc(NORDIC_SPRUCE);
  const turf = wc(TURF_GREEN);

  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(P.lawn), 0, 0.01);
  const capW = Math.min(w - 0.10, 0.68);
  const capD = Math.min(d - 0.12, 0.56);
  const bu0 = -capW * 0.5;
  const bu1 = capW * 0.5;
  const bv1 = Math.min(hv - 0.16, capD * 0.5);
  const bv0 = bv1 - capD;

  plinth(f, bu0, bv0, bu1, bv1, 0.012, 0.028, wc(P.concrete[1]), 0.006);
  const yTop = windowedBlock(
    f,
    bu0,
    bv0,
    bu1,
    bv1,
    0.042,
    clampFloorCount(lot, 1, 2),
    { wall: logWall, trim: crispTrim, roof: spruceTrim, lit, boarded, parapet: false },
    seed
  );
  // Signature lush living Nordic green turf pitched roof crisply framed with white bargeboards, ridge beam & torvvol eave boards
  const du = bu1 - bu0;
  const dv = bv1 - bv0;
  const ridgeU = du >= dv;
  const ov = Math.min(0.030, du * 0.22, dv * 0.22);
  const roofH = 0.155;
  const th = 0.020;
  const roofTop = pitchedRoof(f, bu0, bv0, bu1, bv1, yTop, roofH, turf, {
    kind: 'gable',
    ridgeU,
    overhang: ov,
    thickness: th,
    ridgeCap: false,
    lit: boarded ? 0 : lit,
    seed,
    trim: crispTrim,
    gableWall: logWall,
  });

  const eu0 = bu0 - ov;
  const eu1 = bu1 + ov;
  const ev0 = bv0 - ov;
  const ev1 = bv1 + ov;
  const um = (bu0 + bu1) * 0.5;
  const vm = (bv0 + bv1) * 0.5;
  const yRidge = yTop + roofH + th + 0.002;
  const eaveY = yTop + th * 0.5;

  if (ridgeU) {
    // Crisp contrasting white ridge beam + torvvol turf-retaining eave trim boards (strictly non-coplanar!)
    f.rbox(s, eu0, vm - 0.012, eu1, vm + 0.012, yRidge, 0.016, crispTrim, { top: shade(crispTrim, 1.04) });
    f.rbox(s, eu0 - 0.004, ev1 + 0.002, eu1 + 0.004, ev1 + 0.014, eaveY, 0.020, crispTrim, { top: spruceTrim });
    f.rbox(s, eu0 - 0.004, ev0 - 0.014, eu1 + 0.004, ev0 - 0.002, eaveY, 0.020, crispTrim, { top: spruceTrim });
    for (const xu of [eu0 - 0.008, eu1 + 0.008]) {
      emitStrut(f, s, [xu, eaveY + 0.010, ev1 + 0.004], [xu, yRidge + 0.008, vm], 0.007, crispTrim);
      emitStrut(f, s, [xu, eaveY + 0.010, ev0 - 0.004], [xu, yRidge + 0.008, vm], 0.007, crispTrim);
    }
  } else {
    f.rbox(s, um - 0.012, ev0, um + 0.012, ev1, yRidge, 0.016, crispTrim, { top: shade(crispTrim, 1.04) });
    f.rbox(s, eu1 + 0.002, ev0 - 0.004, eu1 + 0.014, ev1 + 0.004, eaveY, 0.020, crispTrim, { top: spruceTrim });
    f.rbox(s, eu0 - 0.014, ev0 - 0.004, eu0 - 0.002, ev1 + 0.004, eaveY, 0.020, crispTrim, { top: spruceTrim });
    for (const zv of [ev0 - 0.008, ev1 + 0.008]) {
      emitStrut(f, s, [eu1 + 0.004, eaveY + 0.010, zv], [um, yRidge + 0.008, zv], 0.007, crispTrim);
      emitStrut(f, s, [eu0 - 0.004, eaveY + 0.010, zv], [um, yRidge + 0.008, zv], 0.007, crispTrim);
    }
  }

  detail(f, () => {
    chimneyStack(f, bu0 + Math.min(0.14, du * 0.25), bv0 + dv * 0.28, roofTop - 0.04, 0.075, wc(rgb('#6e7075')));
    if (!boarded) lampPost(f, bu1 - 0.02, hv - 0.04, 0.01, 0.075, on);
  });
  nordicYard(lot);
}

/** Nordic Corner Fika Bakery & Café: ochre/sage Scandinavian storefront with striped awning & standing-seam roof. */
export function buildNordicFikaCafe(lot: Lot): void {
  const { f, hu, hv } = lot;
  const m = lotMetrics(lot);
  const { u0, u1, v0, v1, w, boarded, on, lit, wc, seed } = m;

  const wall = wc(lot.r(466) < 0.5 ? rgb('#d4a24c') : rgb('#6e8a73'));
  const trim = wc(FUNKIS_WHITE);
  const zinc = wc(NORDIC_SLATE);

  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(P.concrete[2]), 0, 0.01);
  const yTop = windowedBlock(
    f,
    u0,
    v0,
    u1,
    v1,
    0.012,
    2,
    { wall, trim, roof: zinc, lit, boarded, parapet: false, shop: true },
    seed
  );
  stripedAwning(f, 0, u0 + 0.02, u1 - 0.02, v1 + 0.004, 0.012 + FLOOR_H * 0.78, 0.050, wc(rgb('#9b342b')), trim);
  pitchedRoof(f, u0, v0, u1, v1, yTop, 0.145, zinc, { kind: 'hip', overhang: 0.024, lit: boarded ? 0 : lit, seed, trim });
  f.box(
    f.b.g,
    0,
    0.012 + FLOOR_H * 0.92,
    v1 + 0.014,
    Math.min(0.36, w * 0.55),
    0.024,
    0.008,
    dayGlassTint(boarded ? rgb('#27313b') : wc(NORDIC_GLASS), WARM_LIT, on, 0.15),
    { e: on ? 0.72 : 0 }
  );
  detail(f, () => {
    if (!boarded) lampPost(f, u0 + 0.04, hv - 0.04, 0.01, 0.08, on);
  });
  nordicYard(lot);
}

// ================================================================== MEDIUM DENSITY (D2)

/** Copenhagen Red-Brick Courtyard Block (Karré): classic 5-story Danish brick perimeter block with copper spirelet! */
export function buildNordicBrickKarre(lot: Lot): void {
  const { f, hu, hv } = lot;
  const m = lotMetrics(lot);
  const { u0, u1, v0, v1, w, d, heightScale, boarded, on, lit, wc, seed } = m;
  const s = f.b.s;
  const met = f.b.m;

  const brick = wc(DANISH_BRICK);
  const trim = wc(FUNKIS_WHITE);
  const tileRoof = wc(TERRACOTTA_TILE);
  const copper = wc(COPPER_PATINA);

  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(P.concrete[1]), 0, 0.01);
  const floors = Math.max(4, Math.min(6, Math.round(4.4 * Math.min(1.4, heightScale))));
  const yTop = windowedBlock(
    f,
    u0,
    v0,
    u1,
    v1,
    0.012,
    floors,
    { wall: brick, trim, roof: tileRoof, lit, boarded, parapet: false, shop: true },
    seed
  );
  cornice(f, u0, v0, u1, v1, yTop + 0.003, trim, 0.018, 0.018);
  const mansTop = mansard(f, u0, v0, u1, v1, yTop + 0.024, 0.12, tileRoof, boarded ? 0 : lit, seed);

  // Iconic Copenhagen patinated verdigris-copper corner spirelet (`tårnspir`)
  const spR = Math.max(0.055, Math.min(w, d) * 0.14);
  const su = u1 - spR - 0.04;
  const sv = v1 - spR - 0.04;
  f.cyl(s, su, mansTop - 0.02, sv, spR, 0.085, copper, 8, spR * 0.85);
  f.cyl(met, su, mansTop + 0.068, sv, spR * 0.85, 0.14, copper, 8, 0.004);
  f.cyl(
    f.b.g,
    su,
    mansTop + 0.015,
    sv,
    spR * 0.96,
    0.024,
    dayGlassTint(boarded ? rgb('#27313b') : wc(NORDIC_GLASS), WARM_LIT, on, 0.15),
    8,
    spR * 0.96,
    undefined,
    on ? 0.72 : 0
  );
  nordicYard(lot);
}

/** BIG / Ørestad Stepped Green-Terrace Block: dramatically descending cascading sedum-and-spruce Nordic housing! */
export function buildNordicSteppedTerrace(lot: Lot): void {
  const { f, hu, hv } = lot;
  const m = lotMetrics(lot);
  const { u0, u1, v0, w, d, heightScale, boarded, on, lit, wc, seed } = m;
  const s = f.b.s;

  const spruce = wc(NORDIC_SPRUCE);
  const white = wc(FUNKIS_WHITE);
  const zinc = wc(NORDIC_SLATE);
  const sedum = wc(TURF_GREEN);

  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(P.concrete[2]), 0, 0.01);

  // 3 dramatically cascading stepped volumes descending toward +v (sunlit Ørestad / 8 House silhouette!)
  const steps = 3;
  const stepD = d / steps;
  const maxFl = Math.max(5, Math.min(8, Math.round(5.4 * Math.min(1.4, heightScale))));
  let yTop0 = 0.012 + maxFl * FLOOR_H;
  for (let i = 0; i < steps; i++) {
    const sv0 = v0 + i * stepD + (i > 0 ? 0.003 : 0);
    const sv1 = v0 + (i + 1) * stepD - (i < steps - 1 ? 0.003 : 0);
    const fl = Math.max(2, maxFl - i * 2);
    const yT = windowedBlock(
      f,
      u0,
      sv0,
      u1,
      sv1,
      0.012,
      fl,
      { wall: i % 2 === 0 ? white : spruce, trim: spruce, roof: i % 2 === 0 ? white : spruce, lit, boarded, parapet: false, shop: i === steps - 1 },
      seed + i * 17
    );
    if (i === 0) yTop0 = yT;
    // Crisp contrasting white/spruce perimeter parapet frame so green sedum terraces never vanish into terrain
    const pThick = Math.min(0.022, (sv1 - sv0) * 0.18, w * 0.12);
    emitRoofFrame(f, s, u0, sv0, u1, sv1, yT + 0.002, 0.026, pThick, i % 2 === 0 ? white : spruce, i % 2 === 0 ? zinc : white);
    const sedIns = pThick + 0.005;
    if (u1 - u0 > sedIns * 2 + 0.02 && sv1 - sv0 > sedIns * 2 + 0.02) {
      pad(f, u0 + sedIns, sv0 + sedIns, u1 - sedIns, sv1 - sedIns, sedum, yT + 0.003, 0.013);
    }
  }
  // Subtle rooftop pergola beam atop the highest step (cleanly above parapet frame)
  f.box(s, 0, yTop0 + 0.036, v0 + stepD * 0.5, w * 0.65, 0.018, 0.022, wc(DARK_PINE));
  detail(f, () => {
    if (!boarded) lampPost(f, u1 - 0.04, hv - 0.04, 0.01, 0.08, on);
  });
  nordicYard(lot);
}

/** Scandinavian Waterfront Glass-and-Spruce Office: sleek dark-slate piers, blue glazing & exposed warm timber fins. */
export function buildNordicWaterfrontOffice(lot: Lot): void {
  const { f, hu, hv } = lot;
  const m = lotMetrics(lot);
  const { u0, u1, v0, v1, w, d, heightScale, boarded, on, wc, seed } = m;
  const s = f.b.s;

  const slate = wc(NORDIC_SLATE);
  const spruce = wc(NORDIC_SPRUCE);
  const glass = wc(NORDIC_GLASS);
  const sedum = wc(TURF_GREEN);

  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(P.concrete[2]), 0, 0.01);

  const totalH = Math.max(0.58, 0.72 * Math.min(1.45, heightScale));
  const yTop = emitCurtainRingStack(
    f,
    () => rectRing(u0, v0, u1, v1),
    0.012,
    totalH,
    5,
    slate,
    boarded ? rgb('#252e37') : glass,
    WARM_LIT,
    on,
    seed,
    sedum
  );

  // Vertical golden laminated-spruce exterior sun-shading fins along street front (+v)
  const fins = Math.max(4, Math.min(8, Math.floor(w * 8)));
  for (let i = 0; i < fins; i++) {
    const fu = u0 + 0.05 + ((w - 0.10) * i) / Math.max(1, fins - 1);
    f.box(s, fu, 0.02, v1 + 0.008, 0.014, yTop - 0.04, 0.014, spruce);
  }
  // Crisp slate/spruce perimeter parapet framing the sedum roof
  emitRoofFrame(f, s, u0, v0, u1, v1, yTop + 0.002, 0.022, 0.018, slate, spruce);
  // Recessed timber rooftop greenhouse pavilion
  const pW = w * 0.56;
  const pD = d * 0.48;
  f.box(s, 0, yTop + 0.003, -d * 0.08, pW, 0.075, pD, spruce, { top: sedum });
  emitRoofFrame(f, s, -pW * 0.5, -d * 0.08 - pD * 0.5, pW * 0.5, -d * 0.08 + pD * 0.5, yTop + 0.080, 0.012, 0.012, spruce, wc(FUNKIS_WHITE));
  nordicYard(lot);
}

/** Bergen Bryggen Stepped-Timber Merchant Row: twin contrasting steep-gabled Nordic timber warehouses! */
export function buildNordicBryggenRow(lot: Lot): void {
  const { f, hu, hv } = lot;
  const m = lotMetrics(lot);
  const { u0, u1, v0, v1, w, heightScale, boarded, on, lit, wc, seed } = m;

  const ochre = wc(rgb('#d49a3c'));
  const crimson = wc(rgb('#9b342b'));
  const trim = wc(FUNKIS_WHITE);
  const slate = wc(NORDIC_SLATE);

  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(DARK_PINE), 0, 0.01);
  const floors = Math.max(3, Math.min(5, Math.round(3.4 * Math.min(1.35, heightScale))));
  const midU = (u0 + u1) * 0.5;
  const gap = 0.006;

  if (w >= 0.54) {
    const yL = windowedBlock(f, u0, v0, midU - gap, v1, 0.012, floors, { wall: ochre, trim, roof: slate, lit, boarded, parapet: false, shop: true }, seed);
    const yR = windowedBlock(f, midU + gap, v0, u1, v1, 0.012, floors, { wall: crimson, trim, roof: slate, lit, boarded, parapet: false, shop: true }, seed + 19);
    // Steep twin Hanseatic gables facing the waterfront (+v)
    pitchedRoof(f, u0, v0, midU - gap, v1, yL, 0.19, slate, { kind: 'gable', ridgeU: false, overhang: 0.02, lit: boarded ? 0 : lit, seed, trim });
    pitchedRoof(f, midU + gap, v0, u1, v1, yR, 0.19, wc(TERRACOTTA_TILE), { kind: 'gable', ridgeU: false, overhang: 0.02, lit: boarded ? 0 : lit, seed: seed + 19, trim });
  } else {
    const yAll = windowedBlock(f, u0, v0, u1, v1, 0.012, floors, { wall: ochre, trim, roof: slate, lit, boarded, parapet: false, shop: true }, seed);
    pitchedRoof(f, u0, v0, u1, v1, yAll, 0.19, slate, { kind: 'gable', ridgeU: false, overhang: 0.02, lit: boarded ? 0 : lit, seed, trim });
  }
  detail(f, () => {
    if (!boarded) lampPost(f, u1 - 0.04, hv - 0.04, 0.01, 0.08, on);
  });
  nordicYard(lot);
}

// ================================================================== HIGH DENSITY (D3 — AGE 3 SKYSCRAPERS)

/**
 * Norra Tornen (Hagastaden, Stockholm — OMA / Reinier de Graaf, 36 stories, 125 m).
 * World-famous pixelated Brutalist-Nordic residential tower composed of alternating protruding & recessed
 * ribbed aggregate-concrete living cubes creating dramatic Jenga-like sky terraces!
 */
export function buildNordicNorraTornen(lot: Lot): void {
  const { f, hu, hv } = lot;
  const m = lotMetrics(lot);
  const { w, d, heightScale, boarded, on, wc, seed } = m;
  const s = f.b.s;

  const concrete = wc(NORRA_CONCRETE);
  const concreteHi = wc(shade(NORRA_CONCRETE, 1.08));
  const concreteLo = wc(shade(NORRA_CONCRETE, 0.88));
  const glass = wc(NORRA_GLASS);

  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(P.concrete[2]), 0, 0.01);
  nordicPlaza(lot.f, lot.hu, lot.hv);

  // Core structural tower shaft (watertight!) studded with alternating cantilevered OMA pixel cubes!
  const coreHw = w * 0.31;
  const coreHd = d * 0.31;
  const totalH = Math.max(1.06, 1.28 * heightScale);

  const yCoreTop = emitCurtainRingStack(
    f,
    () => rectRing(-coreHw, -coreHd, coreHw, coreHd),
    0.012,
    totalH,
    10,
    concreteLo,
    boarded ? rgb('#252d36') : glass,
    WARM_LIT,
    on,
    seed,
    concrete,
    false
  );

  // OMA signature alternating pixelated concrete terrace cubes cantilevered cleanly proud of core on all 4 corners!
  const tiers = 7;
  const tierH = (totalH - 0.06) / tiers;
  const cubeH = tierH * 0.84;
  const cubeW = Math.max(0.08, coreHw * 0.84);
  const cubeD = Math.max(0.08, coreHd * 0.84);
  const outU = coreHw * 0.72;
  const outV = coreHd * 0.72;

  for (let i = 0; i < tiers; i++) {
    const cy = 0.024 + i * tierH;
    const parity = i % 2 === 0;
    const corners: Array<[number, number]> = parity
      ? [
          [outU, outV],
          [-outU, -outV],
          [outU, -outV * 0.4],
        ]
      : [
          [-outU, outV],
          [outU, -outV],
          [-outU, -outV * 0.4],
        ];
    for (let k = 0; k < corners.length; k++) {
      const [cu, cv] = corners[k];
      if (Math.abs(cu) + cubeW * 0.5 < hu - 0.025 && Math.abs(cv) + cubeD * 0.5 < hv - 0.025) {
        const col = (i + k) % 2 === 0 ? concrete : concreteHi;
        f.box(s, cu, cy, cv, cubeW, cubeH, cubeD, col, { top: shade(col, 1.05) });
        // Recessed corner picture window facing outward (reflective glass by day, warm glow at night)
        const isLit = on && ((i + k) % 3 !== 0);
        const wCol = dayGlassTint(boarded ? rgb('#252d36') : glass, WARM_LIT, isLit, 0.15);
        f.box(f.b.g, cu, cy + cubeH * 0.24, cv + (cv >= 0 ? cubeD * 0.5 + 0.004 : -cubeD * 0.5 - 0.004), cubeW * 0.62, cubeH * 0.50, 0.006, wCol, {
          e: isLit ? 0.68 : 0,
        });
      }
    }
  }
  // Stepped top penthouse pixel crown
  f.box(s, coreHw * 0.22, yCoreTop + 0.003, -coreHd * 0.18, coreHw * 1.1, 0.085, coreHd * 1.1, concreteHi, { top: concrete });
}

/**
 * Sara Kulturhus (Skellefteå, Sweden — White Arkitekter, 20 stories, 75–80 m).
 * World-leading mass-timber cultural center: wide 4-story timber-and-glass cultural theater/library podium
 * crowned by a gleaming slender 20-story CLT mass-timber & vertical-wood-louver double-skin glass tower!
 */
export function buildNordicSaraKulturhus(lot: Lot): void {
  const { f, hu, hv } = lot;
  const m = lotMetrics(lot);
  const { u0, u1, v0, v1, w, d, heightScale, boarded, on, wc, seed } = m;
  const s = f.b.s;

  const timber = wc(SARA_TIMBER);
  const darkTimber = wc(DARK_PINE);
  const glass = wc(SARA_GLASS);
  const sedum = wc(TURF_GREEN);

  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(P.concrete[2]), 0, 0.01);
  nordicPlaza(lot.f, lot.hu, lot.hv);

  // 1. Broad 4-story cultural hall podium (theater, art gallery & library) with framed sedum roof terrace
  const pH = Math.max(0.24, 0.28 * heightScale);
  const yPodium = emitCurtainRingStack(
    f,
    () => rectRing(u0, v0, u1, v1),
    0.012,
    pH,
    3,
    timber,
    boarded ? rgb('#27313b') : glass,
    WARM_LIT,
    on,
    seed,
    sedum,
    false
  );
  emitRoofFrame(f, s, u0, v0, u1, v1, yPodium + 0.002, 0.022, 0.018, timber, wc(FUNKIS_WHITE));

  // 2. Slender gleaming double-skin glass & exposed warm spruce CLT hotel tower rising off-center from the podium!
  const tw = w * 0.52;
  const td = Math.min(d * 0.36, tw * 0.72);
  const tu0 = -tw * 0.5;
  const tu1 = tw * 0.5;
  const tv0 = v0 + d * 0.14;
  const tv1 = tv0 + td;
  const towerH = Math.max(0.84, 1.04 * heightScale);

  const yTop = emitCurtainRingStack(
    f,
    () => rectRing(tu0, tv0, tu1, tv1),
    yPodium + 0.003,
    towerH,
    Math.max(9, Math.round(10 * heightScale)),
    timber,
    boarded ? rgb('#27313b') : glass,
    WARM_LIT,
    on,
    seed + 19,
    timber,
    false
  );

  // Signature vertical wooden solar louvers framing the double-skin facade
  detail(f, () => {
    const fins = Math.max(4, Math.min(7, Math.floor(tw * 12)));
    for (let i = 0; i < fins; i++) {
      const fu = tu0 + 0.03 + ((tw - 0.06) * i) / Math.max(1, fins - 1);
      f.box(s, fu, yPodium + 0.01, tv1 + 0.007, 0.010, towerH - 0.02, 0.010, darkTimber);
      f.box(s, fu, yPodium + 0.01, tv0 - 0.007, 0.010, towerH - 0.02, 0.010, darkTimber);
    }
  });

  // Reflective glass & timber Arctic rooftop skybar lantern (calm daylight glass, warm night glow)
  f.rbox(
    f.b.g,
    tu0 + tw * 0.12,
    tv0 + td * 0.15,
    tu1 - tw * 0.12,
    tv1 - td * 0.15,
    yTop + 0.003,
    0.032,
    dayGlassTint(boarded ? rgb('#27313b') : glass, WARM_LIT, on, 0.15),
    { e: on ? 0.72 : 0 }
  );
  f.rbox(s, tu0, tv0, tu1, tv1, yTop + 0.038, 0.022, timber, { top: sedum });
  emitRoofFrame(f, s, tu0, tv0, tu1, tv1, yTop + 0.061, 0.012, 0.012, timber, wc(FUNKIS_WHITE));
}

/**
 * Lighthouse Aarhus / Fyrtårnet (Aarhus Ø, Denmark — 3XN, 45 stories, 142 m, Denmark's tallest!).
 * Nautical wave-inspired rounded-rhombus white aluminum & fjord-blue glass tower stepping dramatically upward
 * in 3 sweeping waterfront tiers to a panoramic harbor viewing crown!
 */
export function buildNordicLighthouseAarhus(lot: Lot): void {
  const { f, hu, hv } = lot;
  const m = lotMetrics(lot);
  const { rSafe, heightScale, boarded, on, wc, seed } = m;
  const met = f.b.m;

  const white = wc(LIGHTHOUSE_WHITE);
  const blue = wc(LIGHTHOUSE_BLUE);

  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(P.concrete[2]), 0, 0.01);
  nordicPlaza(lot.f, lot.hu, lot.hv);

  // Rounded-rhombus wave-prow footprint (8-point sleek nautical bow pointing toward +u / +v!)
  const prowRing = (rx: number, rz: number, cx = 0, cz = 0): Pt2[] => [
    [cx + rx, cz],
    [cx + rx * 0.58, cz - rz * 0.78],
    [cx, cz - rz],
    [cx - rx * 0.58, cz - rz * 0.78],
    [cx - rx, cz],
    [cx - rx * 0.58, cz + rz * 0.78],
    [cx, cz + rz],
    [cx + rx * 0.58, cz + rz * 0.78],
  ];

  // Tier 1: Wide stepped harbor townhome/podium wave base
  const r1u = Math.max(0.14, rSafe * 0.92);
  const r1v = Math.max(0.12, rSafe * 0.78);
  const y1 = emitCurtainRingStack(
    f,
    () => prowRing(r1u, r1v),
    0.012,
    Math.max(0.24, 0.28 * heightScale),
    3,
    white,
    boarded ? rgb('#27313b') : blue,
    WARM_LIT,
    on,
    seed,
    white
  );

  // Tier 2: Sweeping mid-rise nautical setback stepping toward the prow
  const r2u = r1u * 0.78;
  const r2v = r1v * 0.76;
  const y2 = emitCurtainRingStack(
    f,
    (t) => prowRing(r2u * (1 - t * 0.08), r2v * (1 - t * 0.08), r1u * 0.08, 0),
    y1 + 0.003,
    Math.max(0.40, 0.48 * heightScale),
    5,
    white,
    boarded ? rgb('#27313b') : mix(blue, white, 0.15),
    COOL_LIT,
    on,
    seed + 13,
    white
  );

  // Tier 3: Soaring slender Aarhus Ø Lighthouse tower culminating in panoramic viewing lantern!
  const r3u = r1u * 0.56;
  const r3v = r1v * 0.56;
  const y3 = emitCurtainRingStack(
    f,
    (t) => prowRing(r3u * (1 - t * 0.14), r3v * (1 - t * 0.14), r1u * 0.16, 0),
    y2 + 0.003,
    Math.max(0.56, 0.68 * heightScale),
    7,
    white,
    boarded ? rgb('#27313b') : blue,
    COOL_LIT,
    on,
    seed + 29,
    white
  );

  // Panoramic Lighthouse observation glass lantern & nautical mast (reflective by day, luminous at night)
  const topCx = r1u * 0.16;
  const topRing = prowRing(r3u * 0.84, r3v * 0.84, topCx, 0);
  emitLoft(
    f,
    f.b.g,
    topRing,
    topRing,
    y3 + 0.003,
    y3 + 0.044,
    dayGlassTint(boarded ? rgb('#27313b') : blue, COOL_LIT, on, 0.15),
    white,
    on ? 0.74 : 0,
    true
  );
  f.cyl(met, topCx, y3 + 0.048, 0, 0.011, 0.16 * heightScale, white, 6, 0.003);
  emitSpireBeacon(f, topCx, 0, y3 + 0.048 + 0.16 * heightScale + 0.003, 0.009, 0.020, on, RED_BEACON);
}
