/**
 * Extended Nordic architectural style (`nordic_timber`) — 20 high-craft watertight 3D procedural buildings:
 *  - Low Density (D1, 4):
 *      buildNordicRedStuga, buildNordicFishermanRorbu, buildNordicIcelandCorrugated, buildNordicSaunaPavilion
 *  - Medium Density (D2, 6):
 *      buildNordicJugendBlock, buildNordicMalmoCourtyard, buildNordicAaltoBrick, buildNordicOsloFjordApt,
 *      buildNordicGothenburgLandshovding, buildNordicCopenhagenSilo
 *  - High Density / Age 3 Real-World Skyscrapers (D3, 10):
 *      buildNordicVictoriaTower, buildNordicKistaScience, buildNordicOsloPlaza, buildNordicPosthuset,
 *      buildNordicMajakka, buildNordicCactusTowers, buildNordicPasteursTarn, buildNordicBellaSky,
 *      buildNordicCitygate, buildNordicTreet
 *
 * Invariants upheld on 1×1, 2×2, and 3×3 lots:
 *  - Every vertex stays strictly inside `[-hu + 0.03, +hu - 0.03]` × `[-hv + 0.03, +hv - 0.03]`.
 *  - Watertight shells via `emitCurtainRingStack` and opaque cores/caps; zero see-through slits.
 *  - Zero coplanar Z-fighting (trims, fins, braces, and balconies offset >= 0.008).
 *  - Strict dark-lot invariant: `em > 0` exclusively when `on` (`lit > 0 && !boarded`);
 *    when `on`, every builder deterministically emits glowing windows/lantern/crown.
 *  - Far-LOD crown retention: main roofs, towers, crowns, and spires stay outside `detail()`.
 */
import type { GeoBatch, RGB } from '../../geoKit.ts';
import { mix, rgb, shade } from '../../geoKit.ts';
import {
  FLOOR_H,
  Frame,
  Lot,
  P,
  chimneyStack,
  cornice,
  detail,
  hash01,
  lampPost,
  mansard,
  pad,
  pick,
  pitchedRoof,
  plinth,
  windowedBlock,
} from '../kit.ts';
import {
  COOL_LIT,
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
  regularRing,
} from './shared.ts';
import { nordicPlaza, nordicYard } from './dressing.ts';

// ------------------------------------------------------------------ NORDIC PALETTE

const FALUN_RED = rgb('#8f2822');
const CRISP_WHITE = rgb('#f3f1eb');
const SLATE_DARK = rgb('#67798f');
const RORBU_OCHRE = rgb('#d69334');
const RORBU_RED = rgb('#9c3028');
const DOCK_TIMBER = rgb('#4f3c2d');
const GRANITE_DARK = rgb('#5d6269');
const GRANITE_MID = rgb('#797d82');
const ICELAND_PALETTE: RGB[] = [
  rgb('#347982'), // Reykjavik Nordic teal
  rgb('#d29a3a'), // Reykjavik warm ochre
  rgb('#3b6285'), // North Atlantic blue
  rgb('#9f4338'), // Icelandic iron red
];
const CEDAR_WARM = rgb('#bd7a44');
const CEDAR_DARK = rgb('#7c4c29');
const JUGEND_SAND = rgb('#ded0b4');
const COPPER_GREEN = rgb('#4e8e7a');
const LARCH_WARM = rgb('#c89258');
const SOLAR_BLUE = rgb('#263a52');
const SEDUM_GREEN = rgb('#4f7e42');
const AALTO_BRICK = rgb('#9c4134');
const AALTO_MARBLE = rgb('#f0eee8');
const OSLO_BRICK = rgb('#8c4639');
const FJORD_GLASS = rgb('#5b84a2');
const ZINC_ROOF = rgb('#6d7d8c');
const LANDSHOVDING_PASTEL: RGB[] = [
  rgb('#e0c474'), // Gothenburg butter yellow
  rgb('#9ab39b'), // Nordic sage green
  rgb('#cb8b76'), // Soft Swedish coral
  rgb('#93adc0'), // Pale harbor blue
];
const SILO_CONCRETE = rgb('#8c9094');
const SILO_GALV = rgb('#a3acb5');
const SILO_GLASS = rgb('#3a5368');
const VICTORIA_SILVER = rgb('#d7dfe6');
const VICTORIA_GLASS = rgb('#87adc7');
const KISTA_GLASS = rgb('#476e8e');
const KISTA_FRAME = rgb('#cfd7de');
const PLAZA_GLASS = rgb('#3f7f8c');
const PLAZA_STEEL = rgb('#c2ced4');
const POST_CONCRETE = rgb('#c4c7cb');
const POST_GLASS = rgb('#435e72');
const MAJAKKA_WHITE = rgb('#eceef0');
const MAJAKKA_GLASS = rgb('#608aa8');
const CACTUS_CONCRETE = rgb('#d7d3cb');
const CACTUS_GLASS = rgb('#3e5568');
const PASTEUR_BRONZE = rgb('#8e674a');
const PASTEUR_TERRA = rgb('#a65c44');
const PASTEUR_GLASS = rgb('#486274');
const BELLA_WHITE = rgb('#eff2f5');
const BELLA_GLASS = rgb('#628ead');
const CITYGATE_STONE = rgb('#d6dade');
const CITYGATE_GLASS = rgb('#698ea8');
const TREET_GLULAM = rgb('#b47c44');
const TREET_SPRUCE = rgb('#d5ab75');
const TREET_GLASS = rgb('#5d86a4');

// ------------------------------------------------------------------ LOCAL WATER-TIGHT HELPERS

/** Safe lot ground pad strictly inside `[-hu + 0.035, hu - 0.035]` × `[-hv + 0.035, hv - 0.035]`. */
function safePad(f: Frame, hu: number, hv: number, col: RGB): void {
  pad(f, -hu + 0.035, -hv + 0.035, hu - 0.035, hv - 0.035, col, 0, 0.01);
}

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

/**
 * Watertight mono-pitch (shed) roof prism spanning `[u0..u1]` × `[v0..v1]`,
 * rising from `yLow` at `vLow` to `yHigh` at `vHigh` (supports slope high toward `+v` or `-v`).
 */
function emitShedRoof(
  f: Frame,
  bat: GeoBatch,
  u0: number,
  v0: number,
  u1: number,
  v1: number,
  yLow: number,
  yHigh: number,
  highAtFront: boolean,
  roofCol: RGB,
  wallCol: RGB
): void {
  const yFront = highAtFront ? yHigh : yLow;
  const yBack = highAtFront ? yLow : yHigh;
  const sideCol = shade(wallCol, 0.94);

  // Sloped top roof plane (+Y outward normal)
  f.quad(bat, [u0, yFront, v1], [u1, yFront, v1], [u1, yBack, v0], [u0, yBack, v0], roofCol);

  if (highAtFront) {
    // Tall front vertical fascia (+v)
    f.quad(bat, [u0, yLow, v1], [u1, yLow, v1], [u1, yHigh, v1], [u0, yHigh, v1], wallCol);
    // Right gable triangle (+u)
    f.tri(bat, [u1, yLow, v1], [u1, yLow, v0], [u1, yHigh, v1], sideCol);
    // Left gable triangle (-u)
    f.tri(bat, [u0, yLow, v0], [u0, yLow, v1], [u0, yHigh, v1], sideCol);
  } else {
    // Tall back vertical fascia (-v)
    f.quad(bat, [u1, yLow, v0], [u0, yLow, v0], [u0, yHigh, v0], [u1, yHigh, v0], wallCol);
    // Right gable triangle (+u)
    f.tri(bat, [u1, yLow, v1], [u1, yLow, v0], [u1, yHigh, v0], sideCol);
    // Left gable triangle (-u)
    f.tri(bat, [u0, yLow, v0], [u0, yLow, v1], [u0, yHigh, v0], sideCol);
  }
}

/** Watertight pyramid cap over any decreasing-theta ring `base` at `y0` converging to `[cu, y1, cv]`. */
function emitPyramidCap(
  f: Frame,
  bat: GeoBatch,
  base: readonly Pt2[],
  y0: number,
  y1: number,
  cu: number,
  cv: number,
  col: RGB,
  e = 0
): void {
  const n = base.length;
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    const c = shade(col, i % 2 === 0 ? 1.0 : 0.92);
    f.tri(bat, [base[i][0], y0, base[i][1]], [base[j][0], y0, base[j][1]], [cu, y1, cv], c, e);
  }
}

/** 12-point star-shaped spiky hexagonal ring (decreasing-theta order, strictly within radius `rTip`). */
function cactusStarRing(rTip: number, rVal: number, rotRad: number): Pt2[] {
  const pts: Pt2[] = [];
  for (let i = 0; i < 12; i++) {
    const a = rotRad - (i / 12) * Math.PI * 2;
    const r = i % 2 === 0 ? rTip : rVal;
    pts.push([Math.cos(a) * r, Math.sin(a) * r]);
  }
  return pts;
}

/** Chamfered octagonal slab ring (decreasing-theta order) bounded cleanly by `[-hw, hw]` × `[-hd, hd]`. */
function chamferRing(hw: number, hd: number, ch: number, cu = 0, cv = 0): Pt2[] {
  const c = Math.min(ch, hw * 0.4, hd * 0.4);
  return [
    [cu + hw, cv + hd - c],
    [cu + hw, cv - hd + c],
    [cu + hw - c, cv - hd],
    [cu - hw + c, cv - hd],
    [cu - hw, cv - hd + c],
    [cu - hw, cv + hd - c],
    [cu - hw + c, cv + hd],
    [cu + hw - c, cv + hd],
  ];
}

// ================================================================== D1 LOW DENSITY (4 BUILDERS)

/**
 * 1. Falun Red Swedish Timber Stuga:
 * Classic deep Falun-red (`Falu rödfärg`) timber walls, crisp white corner trim boards,
 * steep dark pitched slate roof, red-brick chimney, and welcoming white-trimmed timber entry porch.
 */
export function buildNordicRedStuga(lot: Lot): void {
  const { f, hu, hv } = lot;
  const m = lotMetrics(lot);
  const { u0, u1, v0, v1, w, d, boarded, on, lit, wc, seed } = m;
  const s = f.b.s;

  const falun = wc(FALUN_RED);
  const white = wc(CRISP_WHITE);
  const slate = wc(rgb('#bf5a45'));
  const brick = wc(AALTO_BRICK);

  safePad(f, hu, hv, wc(P.lawn));

  // Inset main cottage so eaves & front timber porch stay well within lot bounds
  const insU = Math.min(0.04, w * 0.06);
  const bu0 = u0 + insU;
  const bu1 = u1 - insU;
  const bv0 = v0 + 0.02;
  const bv1 = v1 - Math.min(0.11, d * 0.16);

  plinth(f, bu0, bv0, bu1, bv1, 0.011, 0.024, wc(GRANITE_MID), 0.005);
  const floors = clampFloorCount(lot, 1, 2);
  const yTop = windowedBlock(
    f,
    bu0,
    bv0,
    bu1,
    bv1,
    0.036,
    floors,
    { wall: falun, trim: white, roof: slate, lit, boarded, parapet: false },
    seed
  );

  // Iconic crisp white corner trim boards (knutbrädor) offset proud of corners so zero z-fighting
  const boardH = yTop - 0.038;
  for (const cu of [bu0, bu1]) {
    for (const cv of [bv0, bv1]) {
      f.box(s, cu + (cu < 0 ? -0.004 : 0.004), 0.038, cv + (cv < 0 ? -0.004 : 0.004), 0.018, boardH, 0.018, white);
    }
  }

  // Steep Swedish pitched slate roof
  const roofH = Math.min(0.17, 0.14 + floors * 0.015);
  const roofTop = pitchedRoof(f, bu0, bv0, bu1, bv1, yTop, roofH, slate, {
    kind: 'gable',
    overhang: 0.022,
    lit: boarded ? 0 : lit,
    seed,
    trim: white,
  });

  // Front timber entry porch (veranda) on +v with white corner posts and miniature gable hood
  const pw = Math.min(0.28, (bu1 - bu0) * 0.44);
  const pv0 = bv1 + 0.002;
  const pv1 = Math.min(hv - 0.045, bv1 + Math.min(0.095, d * 0.14));
  const porchH = Math.min(FLOOR_H * 0.88, yTop - 0.04);
  if (pv1 - pv0 > 0.035) {
    f.rbox(s, -pw * 0.5, pv0, pw * 0.5, pv1, 0.011, 0.024, wc(DOCK_TIMBER));
    f.box(s, -pw * 0.44, 0.036, pv1 - 0.012, 0.014, porchH, 0.014, white);
    f.box(s, pw * 0.44, 0.036, pv1 - 0.012, 0.014, porchH, 0.014, white);
    // Porch gable canopy (watertight prismU/gable facing +v)
    f.gable(s, 0, 0.036 + porchH, (pv0 + pv1) * 0.5, pw + 0.02, pv1 - pv0 + 0.012, 0.052, slate, false, 0.01);
    // Porch glazed door pane (sleek glass by day, warm welcoming glow at night)
    f.box(
      f.b.g,
      0,
      0.036 + porchH * 0.35,
      bv1 + 0.010,
      pw * 0.38,
      porchH * 0.52,
      0.008,
      dayGlassTint(wc(P.winDay), WARM_LIT, on, 0.15),
      { e: on ? 0.72 : 0 }
    );
  } else {
    f.box(f.b.g, 0, 0.055, bv1 + 0.010, 0.06, 0.05, 0.008, dayGlassTint(wc(P.winDay), WARM_LIT, on, 0.15), { e: on ? 0.72 : 0 });
  }

  // Classic Swedish red-brick chimney stack
  chimneyStack(f, bu0 + (bu1 - bu0) * 0.28, (bv0 + bv1) * 0.5, roofTop - 0.035, 0.078, brick);

  detail(f, () => {
    if (!boarded) lampPost(f, bu1 - 0.02, v1 - 0.015, 0.01, 0.072, on);
  });
  nordicYard(lot);
}

/**
 * 2. Lofoten Coastal Rorbu House:
 * Iconic Norwegian ochre/crimson timber fisherman's cabin raised on a weathered granite stone pier plinth
 * and wooden timber pilings above a dark coastal plank dock deck, with crisp white trim & steep gable roof.
 */
export function buildNordicFishermanRorbu(lot: Lot): void {
  const { f, hu, hv } = lot;
  const m = lotMetrics(lot);
  const { u0, u1, v0, v1, w, d, boarded, on, lit, wc, seed } = m;
  const s = f.b.s;

  const wall = wc(lot.r(462) < 0.55 ? RORBU_OCHRE : RORBU_RED);
  const white = wc(CRISP_WHITE);
  const slate = wc(SLATE_DARK);
  const dockCol = wc(DOCK_TIMBER);
  const stone = wc(GRANITE_DARK);

  // Coastal weathered timber dock deck across lot footprint
  safePad(f, hu, hv, dockCol);

  const bu0 = u0 + 0.02;
  const bu1 = u1 - 0.02;
  const bv0 = v0 + 0.02;
  const bv1 = v1 - Math.min(0.14, d * 0.20);

  // Raised coastal stone pier plinth + front timber stilt pilings
  const pierH = 0.055;
  f.rbox(s, bu0, bv0, bu1, bv1 - 0.03, 0.011, pierH, stone, { top: shade(stone, 1.08) });
  // Front overhanging dock apron supported by wooden pilings
  const deckY = 0.011 + pierH;
  f.rbox(s, bu0 - 0.01, bv1 - 0.03, bu1 + 0.01, v1 - 0.01, deckY - 0.012, 0.014, shade(dockCol, 1.12));
  const posts = 4;
  for (let i = 0; i < posts; i++) {
    const pu = bu0 + ((bu1 - bu0) * i) / (posts - 1);
    f.box(s, pu, 0.011, v1 - 0.025, 0.020, pierH - 0.004, 0.020, shade(dockCol, 0.85));
  }

  // Timber boathouse cabin body atop pier plinth
  const floors = clampFloorCount(lot, 1, 2);
  const yTop = windowedBlock(
    f,
    bu0,
    bv0,
    bu1,
    bv1,
    deckY + 0.002,
    floors,
    { wall, trim: white, roof: slate, lit, boarded, parapet: false },
    seed
  );

  // Steep Lofoten waterfront gable facing +v (`ridgeU: false`)
  const roofH = 0.165;
  pitchedRoof(f, bu0, bv0, bu1, bv1, yTop, roofH, slate, {
    kind: 'gable',
    ridgeU: false,
    overhang: 0.02,
    lit: boarded ? 0 : lit,
    seed,
    trim: white,
  });

  // Iconic gable loft window facing the harbor (+v)
  const loftY = yTop + roofH * 0.28;
  const loftW = Math.min(0.11, (bu1 - bu0) * 0.24);
  f.box(s, 0, loftY - 0.006, bv1 + 0.006, loftW + 0.018, 0.056, 0.008, white);
  f.box(f.b.g, 0, loftY, bv1 + 0.012, loftW, 0.044, 0.006, dayGlassTint(wc(P.winDay), WARM_LIT, on, 0.15), { e: on ? 0.72 : 0 });

  // Timber dock railing & mooring bollard on front deck
  detail(f, () => {
    const railH = 0.036;
    f.box(s, (bu0 + bu1) * 0.5 - w * 0.22, deckY + 0.004 + railH, v1 - 0.02, w * 0.36, 0.008, 0.010, white);
    if (!boarded) lampPost(f, bu1 - 0.02, v1 - 0.02, deckY + 0.004, 0.078, on);
  });
  nordicYard(lot);
}

/**
 * 3. Reykjavik Corrugated-Iron Townhouse:
 * Distinctive Icelandic vertically ribbed corrugated-iron cladding in teal/ochre/cobalt,
 * crisp white corner trims, steep pitched zinc roof, and prominent white-trimmed front dormer.
 */
export function buildNordicIcelandCorrugated(lot: Lot): void {
  const { f, hu, hv } = lot;
  const m = lotMetrics(lot);
  const { u0, u1, v0, v1, w, d, boarded, on, lit, wc, seed } = m;
  const s = f.b.s;
  const met = f.b.m;

  const ironCol = wc(pick(ICELAND_PALETTE, lot.r(464)));
  const ribCol = shade(ironCol, 0.88);
  const white = wc(CRISP_WHITE);
  const zincRoof = wc(rgb('#b9493f'));
  const baseStone = wc(GRANITE_MID);

  safePad(f, hu, hv, wc(P.concrete[1]));

  const bu0 = u0 + 0.02;
  const bu1 = u1 - 0.02;
  const bv0 = v0 + 0.02;
  const bv1 = v1 - 0.03;

  // Concrete basement plinth
  plinth(f, bu0, bv0, bu1, bv1, 0.011, 0.032, baseStone, 0.005);

  const floors = clampFloorCount(lot, 2, 2);
  const yTop = windowedBlock(
    f,
    bu0,
    bv0,
    bu1,
    bv1,
    0.044,
    floors,
    { wall: ironCol, trim: white, roof: zincRoof, lit, boarded, parapet: false },
    seed
  );

  // Signature Reykjavik vertical corrugated-iron standing seams (detail LOD, cleanly proud by 0.009)
  detail(f, () => {
    const bw = bu1 - bu0;
    const ribs = Math.max(5, Math.min(11, Math.floor(bw * 14)));
    const ribH = yTop - 0.048;
    for (let i = 0; i < ribs; i++) {
      const ru = bu0 + 0.03 + ((bw - 0.06) * i) / Math.max(1, ribs - 1);
      f.box(met, ru, 0.046, bv1 + 0.008, 0.007, ribH, 0.008, ribCol);
      f.box(met, ru, 0.046, bv0 - 0.008, 0.007, ribH, 0.008, ribCol);
    }
  });

  // Crisp white Nordic corner trim boards
  for (const cu of [bu0, bu1]) {
    for (const cv of [bv0, bv1]) {
      f.box(s, cu + (cu < 0 ? -0.004 : 0.004), 0.045, cv + (cv < 0 ? -0.004 : 0.004), 0.016, yTop - 0.046, 0.016, white);
    }
  }

  // Steep pitched standing-seam corrugated roof
  const roofH = 0.165;
  pitchedRoof(f, bu0, bv0, bu1, bv1, yTop, roofH, zincRoof, {
    kind: 'gable',
    overhang: 0.02,
    lit: boarded ? 0 : lit,
    seed,
    trim: white,
  });

  // Prominent white-trimmed Reykjavik front gable dormer projecting cleanly from the +v roof slope!
  const dormW = Math.min(0.24, w * 0.34);
  const dormD = Math.min(0.16, d * 0.28);
  const dormV1 = bv1 - 0.015;
  const dormV0 = dormV1 - dormD;
  const dormY0 = yTop + 0.012;
  const dormH = 0.095;
  f.rbox(s, -dormW * 0.5, dormV0, dormW * 0.5, dormV1, dormY0, dormH, white, { top: white });
  f.gable(s, 0, dormY0 + dormH, (dormV0 + dormV1) * 0.5, dormW + 0.02, dormD + 0.016, 0.048, zincRoof, false, 0.008);
  // Dormer window pane (reflective glass by day, warm glow at night)
  f.box(f.b.g, 0, dormY0 + 0.018, dormV1 + 0.006, dormW * 0.62, dormH * 0.62, 0.006, dayGlassTint(wc(P.winDay), WARM_LIT, on, 0.15), {
    e: on ? 0.72 : 0,
  });

  detail(f, () => {
    if (!boarded) lampPost(f, bu0 + 0.03, v1 - 0.01, 0.01, 0.075, on);
  });
  nordicYard(lot);
}

/**
 * 4. Nordic Cedar Sauna & Bakery Pavilion:
 * Warm horizontal cedar timber slats, dramatic asymmetric angled mono-pitch shed roof with
 * glowing skylight clerestory strip beneath high eaves, panoramic warm-glowing glass bay, and sauna flue.
 */
export function buildNordicSaunaPavilion(lot: Lot): void {
  const { f, hu, hv } = lot;
  const m = lotMetrics(lot);
  const { u0, u1, v0, v1, w, d, boarded, on, wc } = m;
  const s = f.b.s;
  const met = f.b.m;

  const cedar = wc(CEDAR_WARM);
  const cedarDark = wc(CEDAR_DARK);
  const zinc = wc(SEDUM_GREEN);
  const glass = wc(FJORD_GLASS);
  const stone = wc(P.concrete[1]);

  safePad(f, hu, hv, wc(P.lawn));

  // Raised warm cedar & granite deck terrace
  f.rbox(s, u0 + 0.01, v0 + 0.01, u1 - 0.01, v1 - 0.01, 0.011, 0.022, stone, { top: shade(cedar, 0.88) });

  const bu0 = u0 + 0.03;
  const bu1 = u1 - 0.03;
  const bv0 = v0 + 0.03;
  const bv1 = v1 - Math.min(0.12, d * 0.17);
  const bw = bu1 - bu0;
  const bd = bv1 - bv0;

  const baseY = 0.034;
  const wallH = FLOOR_H * 1.15;
  const yWallTop = baseY + wallH;

  // Main warm cedar pavilion box
  f.rbox(s, bu0, bv0, bu1, bv1, baseY, wallH, cedar, { top: cedarDark });

  // Horizontal cedar timber slat battens along front and side walls (proud by 0.008)
  const slats = 4;
  for (let i = 0; i < slats; i++) {
    const sy = baseY + 0.022 + (i * (wallH - 0.044)) / Math.max(1, slats - 1);
    f.box(s, bu0 - 0.006, sy, (bv0 + bv1) * 0.5, 0.008, 0.012, bd - 0.02, cedarDark);
    f.box(s, bu1 + 0.006, sy, (bv0 + bv1) * 0.5, 0.008, 0.012, bd - 0.02, cedarDark);
    f.box(s, (bu0 + bu1) * 0.5, sy, bv0 - 0.006, bw - 0.02, 0.012, 0.008, cedarDark);
  }

  // Large panoramic sauna/bakery glass bay facing +v (calm daytime glass, warm night glow)
  const bayW = bw * 0.72;
  const bayH = wallH * 0.74;
  const baseGlass = boarded ? rgb('#252d36') : glass;
  f.box(f.b.g, 0, baseY + 0.020, bv1 + 0.007, bayW, bayH, 0.008, dayGlassTint(baseGlass, WARM_LIT, on, 0.15), { e: on ? 0.72 : 0 });
  // Crisp dark-cedar frame mullions around the glass bay
  for (const mu of [-bayW * 0.5, 0, bayW * 0.5]) {
    f.box(s, mu, baseY + 0.016, bv1 + 0.013, 0.012, bayH + 0.008, 0.008, cedarDark);
  }

  // Asymmetric angled shed roof rising cleanly toward +v with clerestory skylight band!
  const shedRise = Math.min(0.14, 0.11 + w * 0.03);
  const yClerTop = yWallTop + shedRise;
  // Watertight clerestory wall prism rising to sloped roof plane
  emitShedRoof(f, s, bu0, bv0, bu1, bv1, yWallTop, yClerTop, true, zinc, cedar);

  // Clerestory skylight ribbon tucked cleanly under the high front eaves (+v)
  const clerH = shedRise * 0.52;
  f.box(f.b.g, 0, yWallTop + shedRise * 0.24, bv1 + 0.007, bw * 0.82, clerH, 0.008, dayGlassTint(baseGlass, WARM_LIT, on, 0.15), {
    e: on ? 0.74 : 0,
  });

  // Projecting overhanging dark-zinc mono-pitch roof slab above the shed prism (strictly inside lot bounds)
  const oh = 0.022;
  emitShedRoof(
    f,
    met,
    bu0 - oh,
    bv0 - oh,
    bu1 + oh,
    Math.min(hv - 0.042, bv1 + oh * 1.4),
    yWallTop + 0.008,
    yClerTop + 0.016,
    true,
    zinc,
    zinc
  );

  // Stainless wood-fired sauna stove chimney flue rising from back corner
  f.cyl(met, bu0 + bw * 0.22, yWallTop + 0.02, bv0 + bd * 0.25, 0.020, shedRise + 0.08, wc(P.steel), 8, 0.018);

  // Front outdoor sauna cedar bench & warm walkway lamp
  detail(f, () => {
    f.box(s, -bw * 0.22, 0.036, v1 - 0.045, bw * 0.34, 0.022, 0.032, cedar);
    if (!boarded) lampPost(f, bu1 - 0.02, v1 - 0.02, 0.034, 0.072, on);
  });
  nordicYard(lot);
}

// ================================================================== D2 MEDIUM DENSITY (6 BUILDERS)

/**
 * 5. Helsinki Jugendstil (Art Nouveau) Block:
 * Heavy rusticated Finnish granite ground-floor base, warm sand-plaster upper facade,
 * prominent peaked ornamental front gable, and iconic green-copper corner turret with spire!
 */
export function buildNordicJugendBlock(lot: Lot): void {
  const { f, hu, hv } = lot;
  const m = lotMetrics(lot);
  const { u0, u1, v0, v1, w, d, heightScale, boarded, on, lit, wc, seed } = m;
  const s = f.b.s;
  const met = f.b.m;

  const granite = wc(GRANITE_DARK);
  const sand = wc(JUGEND_SAND);
  const trim = wc(CRISP_WHITE);
  const roof = wc(SLATE_DARK);
  const copper = wc(COPPER_GREEN);

  safePad(f, hu, hv, wc(P.concrete[1]));

  const bu0 = u0 + 0.01;
  const bu1 = u1 - 0.01;
  const bv0 = v0 + 0.01;
  const bv1 = v1 - 0.01;

  // 1. Rusticated Finnish granite ground-floor base (1 story)
  const yBase = windowedBlock(
    f,
    bu0,
    bv0,
    bu1,
    bv1,
    0.011,
    1,
    { wall: granite, trim: shade(granite, 1.18), roof: granite, lit, boarded, parapet: false, shop: true },
    seed
  );
  cornice(f, bu0, bv0, bu1, bv1, yBase + 0.002, shade(granite, 1.15), 0.014, 0.014);

  // 2. Warm sand-plaster Art Nouveau upper block (3–5 floors)
  const upFloors = Math.max(3, Math.min(5, Math.round(3.4 * Math.min(1.4, heightScale))));
  const yTop = windowedBlock(
    f,
    bu0 + 0.004,
    bv0 + 0.004,
    bu1 - 0.004,
    bv1 - 0.004,
    yBase + 0.018,
    upFloors,
    { wall: sand, trim, roof, lit, boarded, parapet: false },
    seed + 13
  );
  cornice(f, bu0, bv0, bu1, bv1, yTop + 0.002, trim, 0.016, 0.016);

  // 3. Steep Nordic mansard roof (far LOD!)
  const yMans = mansard(f, bu0, bv0, bu1, bv1, yTop + 0.020, 0.135, roof, boarded ? 0 : lit, seed + 7);

  // 4. Peaked ornamental Helsinki Jugendstil central front gable on +v
  const gabW = Math.min(0.32, w * 0.42);
  const gabD = Math.min(0.14, d * 0.22);
  const gabV1 = bv1 - 0.008;
  const gabV0 = gabV1 - gabD;
  f.rbox(s, -gabW * 0.5, gabV0, gabW * 0.5, gabV1, yTop + 0.020, 0.085, sand, { top: sand });
  f.gable(s, 0, yTop + 0.105, (gabV0 + gabV1) * 0.5, gabW + 0.016, gabD + 0.012, 0.095, copper, false, 0.008);
  // Gable oculus/arched attic window
  f.box(f.b.g, 0, yTop + 0.048, gabV1 + 0.007, gabW * 0.42, 0.046, 0.006, dayGlassTint(wc(P.winDay), WARM_LIT, on, 0.15), {
    e: on ? 0.72 : 0,
  });

  // 5. Iconic green-copper Helsinki corner turret & pointed spire at (+u, +v) corner (far LOD!)
  const turR = Math.min(0.24, Math.max(0.068, Math.min(w, d) * 0.14));
  const tu = Math.min(hu - 0.042 - turR * 1.10, bu1 - turR * 0.65);
  const tv = Math.min(hv - 0.042 - turR * 1.10, bv1 - turR * 0.65);
  const turDrumY = yBase + 0.020;
  const turDrumH = yMans - turDrumY + 0.035;
  f.cyl(s, tu, turDrumY, tv, turR, turDrumH, shade(sand, 1.04), 8, turR);
  // Turret glazed lantern ring right below the copper cap
  f.cyl(
    f.b.g,
    tu,
    yMans + 0.012,
    tv,
    turR * 1.03,
    0.030,
    dayGlassTint(wc(P.winDay), WARM_LIT, on, 0.15),
    8,
    turR * 1.03,
    undefined,
    on ? 0.74 : 0
  );
  // Verdigris-copper flared helmet & needle spire
  f.cyl(met, tu, yMans + 0.056, tv, turR * 1.08, 0.045, copper, 8, turR * 0.72);
  f.cyl(met, tu, yMans + 0.102, tv, turR * 0.72, 0.165, copper, 8, 0.005);
  nordicYard(lot);
}

/**
 * 6. Västra Hamnen Eco-Block (Malmö):
 * Contemporary white-plaster & warm Siberian-larch courtyard apartment arranged around a sunlit
 * green inner courtyard terrace, crowned with solar-angled mono-pitch roofs & lush sedum deck.
 */
export function buildNordicMalmoCourtyard(lot: Lot): void {
  const { f, hu, hv } = lot;
  const m = lotMetrics(lot);
  const { u0, u1, v0, v1, w, d, heightScale, boarded, on, lit, wc, seed } = m;
  const s = f.b.s;

  const white = wc(CRISP_WHITE);
  const larch = wc(LARCH_WARM);
  const solar = wc(SOLAR_BLUE);
  const sedum = wc(SEDUM_GREEN);
  const glass = wc(FJORD_GLASS);

  safePad(f, hu, hv, wc(P.concrete[2]));

  // Lush inner courtyard garden bed framed by a crisp white perimeter planter curb at front-right
  const splitU = u0 + w * 0.46;
  const splitV = v0 + d * 0.46;
  const zinc = wc(ZINC_ROOF);
  emitRoofFrame(f, s, splitU + 0.01, splitV + 0.01, u1 - 0.01, v1 - 0.01, 0.011, 0.014, 0.016, white, shade(white, 1.04));
  if (u1 - splitU > 0.07 && v1 - splitV > 0.07) {
    pad(f, splitU + 0.031, splitV + 0.031, u1 - 0.031, v1 - 0.031, sedum, 0.011, 0.010);
  }

  const mainFloors = Math.max(4, Math.min(6, Math.round(4.2 * Math.min(1.38, heightScale))));
  const wingFloors = Math.max(3, mainFloors - 1);

  // Wing A (back-full white-plaster volume spanning full width along -v)
  const yBack = windowedBlock(
    f,
    u0,
    v0,
    u1,
    splitV - 0.004,
    0.012,
    mainFloors,
    { wall: white, trim: larch, roof: white, lit, boarded, parapet: false },
    seed
  );
  // Wing B (left warm-larch volume extending forward along -u)
  const yLeft = windowedBlock(
    f,
    u0,
    splitV + 0.004,
    splitU - 0.004,
    v1,
    0.012,
    wingFloors,
    { wall: larch, trim: white, roof: white, lit, boarded, parapet: false, shop: true },
    seed + 17
  );

  // Solar-angled mono-pitch roof atop Wing A (tilted south toward +v for maximum Scandinavian sun!)
  const solarRiseA = 0.11;
  emitShedRoof(f, s, u0, v0, u1, splitV - 0.004, yBack + 0.002, yBack + 0.002 + solarRiseA, false, solar, white);
  // Subtle metallic solar array trim strip on Wing A roof
  f.box(f.b.m, (u0 + u1) * 0.5, yBack + 0.006 + solarRiseA, v0 + 0.014, w * 0.92, 0.012, 0.014, wc(P.steel));

  // Green sedum roof terrace crisply framed by white & zinc perimeter parapet + solar shed penthouse atop Wing B
  const pThickB = Math.min(0.012, (splitU - 0.004 - u0) * 0.14, (v1 - (splitV + 0.004)) * 0.14);
  emitRoofFrame(f, s, u0, splitV + 0.004, splitU - 0.004, v1, yLeft + 0.002, 0.022, pThickB, white, zinc);
  const sedInsB = pThickB + 0.006;
  if (splitU - 0.004 - u0 > sedInsB * 2 + 0.02 && v1 - (splitV + 0.004) > sedInsB * 2 + 0.02) {
    pad(f, u0 + sedInsB, splitV + 0.004 + sedInsB, splitU - 0.004 - sedInsB, v1 - sedInsB, sedum, yLeft + 0.003, 0.012);
  }
  const pU0 = u0 + sedInsB + 0.004;
  const pU1 = splitU - 0.004 - sedInsB - 0.004;
  const pV0 = splitV + 0.004 + sedInsB + 0.004;
  const pV1 = splitV + (v1 - splitV) * 0.62;
  if (pU1 - pU0 > 0.06 && pV1 - pV0 > 0.06) {
    emitShedRoof(f, s, pU0, pV0, pU1, pV1, yLeft + 0.020, yLeft + 0.095, false, solar, larch);
  }

  // Glazed vertical stairwell tower at the inner courtyard corner (reflective glass by day, warm glow at night)
  const stU = splitU + 0.022;
  const stV = splitV + 0.022;
  const stH = Math.min(yBack, yLeft) - 0.02;
  f.box(
    f.b.g,
    stU,
    0.026,
    stV,
    0.064,
    stH,
    0.064,
    dayGlassTint(boarded ? rgb('#252d36') : glass, WARM_LIT, on, 0.15),
    { e: on ? 0.72 : 0 }
  );
  // Timber pergola canopy over the eco-courtyard entrance
  f.box(s, (splitU + u1) * 0.5, 0.026 + FLOOR_H * 0.82, v1 - 0.04, (u1 - splitU) * 0.72, 0.016, 0.035, larch);

  detail(f, () => {
    if (!boarded) lampPost(f, u1 - 0.04, v1 - 0.03, 0.01, 0.075, on);
  });
  nordicYard(lot);
}

/**
 * 7. Finnish Alvar Aalto Red-Brick Block:
 * Refined warm Finnish red-brick massing accented with crisp Carrara white-marble ribbon bands,
 * continuous modernist strip glazing, and stepped sculptural rooftop atelier with angled copper clerestory!
 */
export function buildNordicAaltoBrick(lot: Lot): void {
  const { f, hu, hv } = lot;
  const m = lotMetrics(lot);
  const { u0, u1, v0, v1, w, d, heightScale, boarded, on, wc, seed } = m;
  const s = f.b.s;

  const brick = wc(AALTO_BRICK);
  const marble = wc(AALTO_MARBLE);
  const copper = wc(COPPER_GREEN);
  const glass = wc(FJORD_GLASS);
  const roof = wc(P.flatRoof[1]);

  safePad(f, hu, hv, wc(P.concrete[1]));

  const bu0 = u0 + 0.014;
  const bu1 = u1 - 0.014;
  const bv0 = v0 + 0.014;
  const bv1 = v1 - 0.014;

  // Warm granite base plinth
  plinth(f, bu0, bv0, bu1, bv1, 0.011, 0.026, wc(GRANITE_MID), 0.005);

  const bands = Math.max(4, Math.min(6, Math.round(4.4 * Math.min(1.4, heightScale))));
  const mainH = bands * FLOOR_H * 0.94;
  const yTop = emitCurtainRingStack(
    f,
    () => rectRing(bu0, bv0, bu1, bv1),
    0.038,
    mainH,
    bands,
    brick,
    boarded ? rgb('#252d36') : glass,
    WARM_LIT,
    on,
    seed,
    roof
  );

  // Warm Finnish red-brick corner mega-piers framing the modernist ribbon windows (proud by 0.008)
  const pierW = Math.min(0.11, w * 0.14);
  const pierD = Math.min(0.11, d * 0.14);
  for (const cu of [bu0 + pierW * 0.42, bu1 - pierW * 0.42]) {
    for (const cv of [bv0 + pierD * 0.42, bv1 - pierD * 0.42]) {
      f.box(s, cu + (cu < 0 ? -0.006 : 0.006), 0.038, cv + (cv < 0 ? -0.006 : 0.006), pierW, mainH, pierD, brick);
    }
  }

  // Signature Alvar Aalto crisp Carrara white-marble horizontal ribbon bands wrapping cleanly proud of brick!
  const ribCount = Math.min(3, Math.max(2, Math.floor(bands / 2)));
  for (let i = 1; i <= ribCount; i++) {
    const ry = 0.038 + i * (mainH / (ribCount + 0.35));
    if (ry < yTop - 0.04) {
      f.rbox(s, bu0 - 0.010, bv0 - 0.010, bu1 + 0.010, bv1 + 0.010, ry, 0.018, marble, { top: marble });
    }
  }
  // Crisp white marble parapet coping ring around roof perimeter
  f.rbox(s, bu0 - 0.010, bv0 - 0.010, bu1 + 0.010, bv1 + 0.010, yTop - 0.008, 0.022, marble, { top: shade(marble, 0.96) });

  // Stepped sculptural Aalto rooftop atelier / auditorium volume with angled copper shed roof & glowing clerestory!
  const atU0 = bu0 + w * 0.08;
  const atU1 = bu1 - w * 0.22;
  const atV0 = bv0 + d * 0.12;
  const atV1 = bv1 - d * 0.24;
  const atY0 = yTop + 0.016;
  const atH = 0.082;
  f.rbox(s, atU0, atV0, atU1, atV1, atY0, atH, marble, { top: marble });
  emitShedRoof(f, s, atU0 - 0.006, atV0 - 0.006, atU1 + 0.006, atV1 + 0.006, atY0 + atH, atY0 + atH + 0.085, true, copper, brick);

  // Sculptural luminous white-framed clerestory window ribbon on the atelier (+v)
  f.box(
    f.b.g,
    (atU0 + atU1) * 0.5,
    atY0 + atH + 0.016,
    atV1 + 0.010,
    (atU1 - atU0) * 0.76,
    0.046,
    0.006,
    dayGlassTint(boarded ? rgb('#252d36') : glass, WARM_LIT, on, 0.15),
    { e: on ? 0.72 : 0 }
  );

  // Secondary lower stepped roof terrace block on +u side with crisp marble coping lip
  f.rbox(s, atU1 + 0.016, atV0 + 0.02, bu1 - 0.04, atV1, atY0, 0.042, brick, { top: wc(SEDUM_GREEN) });
  emitRoofFrame(f, s, atU1 + 0.016, atV0 + 0.02, bu1 - 0.04, atV1, atY0 + 0.043, 0.012, 0.012, marble);

  detail(f, () => {
    if (!boarded) lampPost(f, bu1 - 0.02, v1 - 0.01, 0.01, 0.08, on);
  });
  nordicYard(lot);
}

/**
 * 8. Aker Brygge Harbor Apartment (Oslo):
 * Harborfront red-brown brick & blue glass residential block with stacked cantilevered warm-timber
 * balconies along the fjord front, crowned by an angled standing-seam zinc penthouse roof!
 */
export function buildNordicOsloFjordApt(lot: Lot): void {
  const { f, hu, hv } = lot;
  const m = lotMetrics(lot);
  const { u0, u1, v0, v1, w, d, heightScale, boarded, on, wc, seed } = m;
  const s = f.b.s;
  const met = f.b.m;

  const brick = wc(OSLO_BRICK);
  const timber = wc(LARCH_WARM);
  const glass = wc(FJORD_GLASS);
  const zinc = wc(ZINC_ROOF);

  safePad(f, hu, hv, wc(P.concrete[2]));

  // Inset main block slightly on +v and +u so cantilevered timber balconies stay strictly inside lot bounds
  const balcOut = Math.min(0.052, Math.min(w, d) * 0.09);
  const bu0 = u0 + 0.01;
  const bu1 = u1 - balcOut;
  const bv0 = v0 + 0.01;
  const bv1 = v1 - balcOut;
  const bw = bu1 - bu0;
  const bd = bv1 - bv0;

  // Ground-floor harbor promenade dark-granite & glazed base
  const pH = FLOOR_H * 1.15;
  const yBase = emitCurtainRingStack(
    f,
    () => rectRing(bu0, bv0, bu1, bv1),
    0.012,
    pH,
    2,
    wc(GRANITE_DARK),
    boarded ? rgb('#252d36') : glass,
    WARM_LIT,
    on,
    seed,
    brick,
    false
  );

  // Main Aker Brygge brick-and-glass waterfront body
  const bands = Math.max(4, Math.min(7, Math.round(4.6 * Math.min(1.4, heightScale))));
  const mainH = bands * FLOOR_H * 0.92;
  const yTop = emitCurtainRingStack(
    f,
    () => rectRing(bu0, bv0, bu1, bv1),
    yBase + 0.002,
    mainH,
    bands,
    brick,
    boarded ? rgb('#252d36') : glass,
    WARM_LIT,
    on,
    seed + 11,
    zinc,
    false
  );

  // Cantilevered warm-timber Scandinavian fjord balconies stacked cleanly proud of +v and +u facades!
  const tierStep = mainH / bands;
  const balcW = Math.max(0.08, bw * 0.36);
  for (let b = 0; b < bands; b++) {
    const by = yBase + 0.008 + b * tierStep;
    // Alternating dual balconies on street/fjord front (+v)
    const uShift = (b % 2 === 0 ? -1 : 1) * bw * 0.22;
    const cu = (bu0 + bu1) * 0.5 + uShift;
    const bvCenter = bv1 + balcOut * 0.5 + 0.003;
    f.box(s, cu, by, bvCenter, balcW, 0.014, balcOut - 0.004, timber);
    f.box(s, cu, by + 0.015, bv1 + balcOut - 0.004, balcW, 0.028, 0.008, shade(timber, 0.86));
    // Side harbor balcony on +u every other level
    if (b % 2 === 1 && bd > 0.26) {
      f.box(s, bu1 + balcOut * 0.5 + 0.003, by, (bv0 + bv1) * 0.5, balcOut - 0.004, 0.014, bd * 0.42, timber);
      f.box(s, bu1 + balcOut - 0.004, by + 0.015, (bv0 + bv1) * 0.5, 0.008, 0.028, bd * 0.42, shade(timber, 0.86));
    }
  }

  // Angled standing-seam zinc penthouse roof crowning the harbor block (far LOD!)
  const pU0 = bu0 + 0.02;
  const pU1 = bu1 - 0.02;
  const pV0 = bv0 + 0.02;
  const pV1 = bv1 - 0.03;
  const pentLow = yTop + 0.004;
  const pentHigh = pentLow + 0.135;
  emitShedRoof(f, met, pU0, pV0, pU1, pV1, pentLow, pentHigh, true, wc(SEDUM_GREEN), zinc);

  // Panoramic zinc penthouse terrace window wall (+v)
  f.box(
    f.b.g,
    (pU0 + pU1) * 0.5,
    pentLow + 0.022,
    pV1 + 0.007,
    (pU1 - pU0) * 0.78,
    0.072,
    0.008,
    dayGlassTint(boarded ? rgb('#252d36') : glass, WARM_LIT, on, 0.15),
    { e: on ? 0.74 : 0 }
  );
  nordicYard(lot);
}

/**
 * 9. Gothenburg Landshövdingehus ("Governor's House"):
 * Beloved Gothenburg typology: 1-story rusticated stone/granite ground floor topped by 2 stories
 * of pastel-painted Nordic timber cladding with white corner pilasters, steep slate roof & twin dormers!
 */
export function buildNordicGothenburgLandshovding(lot: Lot): void {
  const { f, hu, hv } = lot;
  const m = lotMetrics(lot);
  const { u0, u1, v0, v1, d, boarded, on, lit, wc, seed } = m;
  const s = f.b.s;

  const stone = wc(lot.r(461) < 0.5 ? GRANITE_MID : rgb('#b29b7a'));
  const timberCol = wc(pick(LANDSHOVDING_PASTEL, lot.r(463)));
  const white = wc(CRISP_WHITE);
  const slate = wc(rgb('#bd6a4c'));

  safePad(f, hu, hv, wc(P.concrete[1]));

  const bu0 = u0 + 0.012;
  const bu1 = u1 - 0.012;
  const bv0 = v0 + 0.012;
  const bv1 = v1 - 0.012;
  const bw = bu1 - bu0;

  // 1. Classic 1-story stone ground floor (fire-code stone base)
  const yStone = windowedBlock(
    f,
    bu0,
    bv0,
    bu1,
    bv1,
    0.011,
    1,
    { wall: stone, trim: shade(stone, 1.15), roof: stone, lit, boarded, parapet: false, shop: true },
    seed
  );
  // Crisp projecting stone belt course between stone 1st floor and timber upper floors
  cornice(f, bu0, bv0, bu1, bv1, yStone + 0.002, shade(stone, 1.18), 0.016, 0.015);

  // 2. Classic 2-story pastel-painted horizontal timber upper stories
  const yTop = windowedBlock(
    f,
    bu0 + 0.004,
    bv0 + 0.004,
    bu1 - 0.004,
    bv1 - 0.004,
    yStone + 0.019,
    2,
    { wall: timberCol, trim: white, roof: slate, lit, boarded, parapet: false },
    seed + 23
  );

  // Crisp white vertical corner pilasters & mid-bay trim boards on the timber stories
  const timH = yTop - (yStone + 0.020);
  for (const cu of [bu0 + 0.004, bu1 - 0.004]) {
    for (const cv of [bv0 + 0.004, bv1 - 0.004]) {
      f.box(s, cu + (cu < 0 ? -0.004 : 0.004), yStone + 0.020, cv + (cv < 0 ? -0.004 : 0.004), 0.016, timH, 0.016, white);
    }
  }
  f.box(s, 0, yStone + 0.020, bv1 + 0.005, 0.014, timH, 0.010, white);

  // 3. Steep pitched dark-slate Gothenburg roof with white eaves trim (far LOD!)
  const roofH = 0.165;
  pitchedRoof(f, bu0, bv0, bu1, bv1, yTop, roofH, slate, {
    kind: 'gable',
    overhang: 0.02,
    lit: boarded ? 0 : lit,
    seed,
    trim: white,
  });

  // 4. Twin white-trimmed Gothenburg roof dormers facing +v
  const dormCount = bw >= 0.56 ? 2 : 1;
  const dormW = Math.min(0.16, bw * 0.24);
  const dormD = Math.min(0.12, d * 0.22);
  const dormV1 = bv1 - 0.018;
  const dormV0 = dormV1 - dormD;
  for (let i = 0; i < dormCount; i++) {
    const du = dormCount === 2 ? (i === 0 ? -bw * 0.24 : bw * 0.24) : 0;
    f.rbox(s, du - dormW * 0.5, dormV0, du + dormW * 0.5, dormV1, yTop + 0.014, 0.072, white, { top: white });
    f.gable(s, du, yTop + 0.086, (dormV0 + dormV1) * 0.5, dormW + 0.014, dormD + 0.01, 0.036, slate, false, 0.006);
    f.box(f.b.g, du, yTop + 0.028, dormV1 + 0.006, dormW * 0.58, 0.044, 0.006, dayGlassTint(wc(P.winDay), WARM_LIT, on, 0.15), {
      e: on ? 0.72 : 0,
    });
  }

  detail(f, () => {
    if (!boarded) lampPost(f, bu0 + 0.03, v1 - 0.01, 0.01, 0.076, on);
  });
  nordicYard(lot);
}

/**
 * 10. Nordhavn Converted Silo Loft ("The Silo", Copenhagen — COBE):
 * Tall repurposed industrial concrete grain-silo core re-clad in faceted galvanized-steel & dark-glass
 * angular cantilevered balcony modules, topped by a gleaming chamfered panoramic rooftop restaurant crown!
 */
export function buildNordicCopenhagenSilo(lot: Lot): void {
  const { f, hu, hv } = lot;
  const m = lotMetrics(lot);
  const { w, d, heightScale, boarded, on, wc, seed } = m;
  const s = f.b.s;
  const met = f.b.m;

  const concrete = wc(SILO_CONCRETE);
  const galv = wc(SILO_GALV);
  const galvHi = shade(galv, 1.09);
  const galvLo = shade(galv, 0.86);
  const glass = wc(SILO_GLASS);

  safePad(f, hu, hv, wc(P.concrete[2]));

  const maxU = hu - 0.042;
  const maxV = hv - 0.042;
  const coreHw = Math.min(w * 0.34, maxU * 0.72);
  const coreHd = Math.min(d * 0.34, maxV * 0.72);

  // 1. Repurposed concrete industrial silo plinth
  const baseH = 0.095;
  emitLoft(f, s, rectRing(-coreHw * 1.04, -coreHd * 1.04, coreHw * 1.04, coreHd * 1.04), rectRing(-coreHw * 1.04, -coreHd * 1.04, coreHw * 1.04, coreHd * 1.04), 0.012, 0.012 + baseH, concrete, concrete, 0, true);

  // 2. Watertight tall converted silo main curtain-wall core
  const bodyH = Math.max(0.68, 0.86 * Math.min(1.45, heightScale));
  const bands = Math.max(6, Math.min(9, Math.round(6.5 * Math.min(1.4, heightScale))));
  const yShaftTop = emitCurtainRingStack(
    f,
    () => rectRing(-coreHw, -coreHd, coreHw, coreHd),
    0.012 + baseH + 0.002,
    bodyH,
    bands,
    galvLo,
    boarded ? rgb('#252d36') : glass,
    WARM_LIT,
    on,
    seed,
    galv,
    false
  );

  // 3. Faceted galvanized-steel angular balcony modules jutting rhythmically off all 4 silo faces!
  const modStep = bodyH / bands;
  const projU = Math.min(0.055, maxU - coreHw - 0.008);
  const projV = Math.min(0.055, maxV - coreHd - 0.008);
  for (let b = 0; b < bands; b++) {
    const my = 0.016 + baseH + b * modStep;
    const mh = modStep * 0.76;
    const shift = b % 2 === 0 ? -0.30 : 0.30;
    const mCol = b % 2 === 0 ? galv : galvHi;

    if (projV > 0.018) {
      // Front (+v) and back (-v) faceted cantilevered galvanized balcony pods
      const podW = coreHw * 0.88;
      f.box(met, coreHw * shift, my, coreHd + projV * 0.5 + 0.002, podW, mh, projV, mCol, { top: galvHi });
      f.box(met, -coreHw * shift, my, -(coreHd + projV * 0.5 + 0.002), podW, mh, projV, mCol, { top: galvHi });
      // Glazed angular facade cutout on front pod (reflective glass by day, warm glow at night)
      const pLit = on && hash01(seed + b * 19, b, 465) < 0.72;
      f.box(
        f.b.g,
        coreHw * shift,
        my + mh * 0.22,
        coreHd + projV + 0.006,
        podW * 0.66,
        mh * 0.56,
        0.006,
        dayGlassTint(boarded ? rgb('#252d36') : glass, WARM_LIT, pLit, 0.15),
        { e: pLit ? 0.68 : 0 }
      );
    }
    if (projU > 0.018 && b % 2 === 1) {
      const podD = coreHd * 0.82;
      f.box(met, coreHw + projU * 0.5 + 0.002, my, coreHd * 0.22, projU, mh, podD, galvLo, { top: galv });
      f.box(met, -(coreHw + projU * 0.5 + 0.002), my, -coreHd * 0.22, projU, mh, podD, galvLo, { top: galv });
    }
  }

  // 4. Iconic Nordhavn Silo cantilevered chamfered panoramic glass & galvanized rooftop crown (far LOD!)
  const crownHw = Math.min(maxU * 0.92, coreHw * 1.18);
  const crownHd = Math.min(maxV * 0.92, coreHd * 1.18);
  const ch = Math.min(crownHw, crownHd) * 0.22;
  const cBot = chamferRing(coreHw * 1.02, coreHd * 1.02, ch * 0.8);
  const cTop = chamferRing(crownHw, crownHd, ch);
  // Flared galvanized soffit apron
  emitLoft(f, met, cBot, cTop, yShaftTop + 0.002, yShaftTop + 0.044, galvHi, galv, 0, true);
  // Panoramic rooftop restaurant glazing band (reflective glass by day, warm night glow)
  emitLoft(
    f,
    f.b.g,
    cTop,
    cTop,
    yShaftTop + 0.045,
    yShaftTop + 0.105,
    dayGlassTint(boarded ? rgb('#252d36') : glass, WARM_LIT, on, 0.15),
    undefined,
    on ? 0.74 : 0,
    false
  );
  // Crisp overhanging galvanized crown roof lid
  const cCap = chamferRing(crownHw * 1.03, crownHd * 1.03, ch);
  emitLoft(f, met, cTop, cCap, yShaftTop + 0.106, yShaftTop + 0.132, galvHi, shade(galv, 0.92), 0, true);
  nordicYard(lot);
}

// ================================================================== D3 HIGH DENSITY / AGE 3 SKYSCRAPERS (10 BUILDERS)

/**
 * 11. Victoria Tower (Kista, Stockholm — Wingårdhs, 34 stories, 118 m):
 * Dramatic sparkling silver-and-glass skyscraper whose sleek narrow lower shaft widens boldly via
 * angled cantilevers near the upper third into its unmistakable T-shaped sky-bar head!
 */
export function buildNordicVictoriaTower(lot: Lot): void {
  const { f, hu, hv } = lot;
  const m = lotMetrics(lot);
  const { heightScale, boarded, on, wc, seed } = m;
  const met = f.b.m;

  const silver = wc(VICTORIA_SILVER);
  const silverHi = shade(silver, 1.08);
  const glass = wc(VICTORIA_GLASS);

  safePad(f, hu, hv, wc(P.concrete[2]));
  nordicPlaza(lot.f, lot.hu, lot.hv);

  // Strict bounds math for 1×1..3×3 lots
  const maxU = hu - 0.042;
  const maxV = hv - 0.042;
  const shaftHw = maxU * 0.44;
  const shaftHd = maxV * 0.54;
  const headHw = maxU * 0.93;
  const headHd = maxV * 0.56;

  const totalH = Math.max(1.12, 1.38 * heightScale);
  const shaftH = totalH * 0.58;
  const flareH = totalH * 0.14;
  const headH = totalH * 0.28;

  // 1. Sleek lower rectangular silver-and-glass tower shaft
  const yFlare0 = emitCurtainRingStack(
    f,
    () => rectRing(-shaftHw, -shaftHd, shaftHw, shaftHd),
    0.012,
    shaftH,
    Math.max(6, Math.round(6.5 * heightScale)),
    silver,
    boarded ? rgb('#27313b') : glass,
    COOL_LIT,
    on,
    seed,
    silver
  );

  // 2. Dramatic bold T-shaped flared cantilever transition widening along U!
  const yHead0 = emitCurtainRingStack(
    f,
    (t) => {
      const hw = shaftHw + (headHw - shaftHw) * t;
      const hd = shaftHd + (headHd - shaftHd) * t;
      return rectRing(-hw, -hd, hw, hd);
    },
    yFlare0 + 0.002,
    flareH,
    2,
    silverHi,
    boarded ? rgb('#27313b') : mix(glass, silver, 0.28),
    WARM_LIT,
    on,
    seed + 13,
    silverHi
  );

  // 3. Bold overhanging T-shaped upper sky-bar head (strictly inside [-maxU, +maxU])
  const yTop = emitCurtainRingStack(
    f,
    (t) => rectRing(-headHw * (1 - t * 0.02), -headHd, headHw * (1 - t * 0.02), headHd),
    yHead0 + 0.002,
    headH,
    Math.max(4, Math.round(4 * heightScale)),
    silverHi,
    boarded ? rgb('#27313b') : mix(glass, silver, 0.18),
    COOL_LIT,
    on,
    seed + 29,
    silver
  );

  // 4. Sparkling diagonal metallic chevron ribs accentuating the triangular flare shoulders!
  for (const su of [-1, 1]) {
    for (const sv of [-1, 1]) {
      emitStrut(
        f,
        met,
        [su * (shaftHw + 0.008), yFlare0, sv * (shaftHd + 0.008)],
        [su * (headHw + 0.006), yHead0, sv * (headHd + 0.006)],
        0.009,
        silverHi
      );
    }
  }

  // 5. 34th-floor Victoria Sky Bar glass crown band & sleek silver antenna (far LOD!)
  const crownRing = rectRing(-headHw * 0.90, -headHd * 0.88, headHw * 0.90, headHd * 0.88);
  emitLoft(
    f,
    f.b.g,
    crownRing,
    crownRing,
    yTop + 0.002,
    yTop + 0.036,
    dayGlassTint(boarded ? rgb('#27313b') : glass, COOL_LIT, on, 0.15),
    undefined,
    on ? 0.74 : 0,
    false
  );
  const lidRing = rectRing(-headHw * 0.95, -headHd * 0.92, headHw * 0.95, headHd * 0.92);
  emitLoft(f, met, lidRing, lidRing, yTop + 0.038, yTop + 0.058, silverHi, silver, 0, true);
  f.cyl(met, 0, yTop + 0.060, 0, 0.010, 0.14 * heightScale, silverHi, 6, 0.003);
  emitSpireBeacon(f, 0, 0, yTop + 0.060 + 0.14 * heightScale + 0.003, 0.009, 0.018, on, RED_BEACON);
}

/**
 * 12. Kista Science Tower (Stockholm — White Arkitekter, 32 stories, 124 m):
 * Trio of interlocking triangular-prism glass towers of staggered heights clustered around a solid core,
 * crowned by Kista's signature tall slender white-steel antenna mast!
 */
export function buildNordicKistaScience(lot: Lot): void {
  const { f, hu, hv } = lot;
  const m = lotMetrics(lot);
  const { heightScale, boarded, on, wc, seed } = m;
  const met = f.b.m;

  const glass = wc(KISTA_GLASS);
  const frame = wc(KISTA_FRAME);

  safePad(f, hu, hv, wc(P.concrete[2]));
  nordicPlaza(lot.f, lot.hu, lot.hv);

  const maxR = Math.min(hu - 0.042, hv - 0.042);
  const baseH = Math.max(1.08, 1.34 * heightScale);

  // Opaque central triangular elevator core locking all 3 prisms together with zero gaps
  const coreH = baseH * 0.96;
  emitLoft(
    f,
    f.b.s,
    regularRing(6, maxR * 0.24, maxR * 0.24, 0),
    regularRing(6, maxR * 0.24, maxR * 0.24, 0),
    0.012,
    0.012 + coreH,
    shade(frame, 0.85),
    frame,
    0,
    true
  );

  // Three interlocking triangular prism towers of staggered heights (100%, 84%, 68%)
  const prisms: Array<{ cu: number; cv: number; r: number; rot: number; hFrac: number; litCol: RGB }> = [
    { cu: 0, cv: -maxR * 0.24, r: maxR * 0.58, rot: -Math.PI * 0.5, hFrac: 1.0, litCol: COOL_LIT },
    { cu: -maxR * 0.28, cv: maxR * 0.22, r: maxR * 0.52, rot: Math.PI * 0.5 + 0.18, hFrac: 0.84, litCol: WARM_LIT },
    { cu: maxR * 0.28, cv: maxR * 0.22, r: maxR * 0.48, rot: Math.PI * 0.5 - 0.18, hFrac: 0.68, litCol: COOL_LIT },
  ];

  let tallestTop = 0;
  let tallestCu = 0;
  let tallestCv = 0;

  for (let i = 0; i < prisms.length; i++) {
    const p = prisms[i];
    const ph = baseH * p.hFrac;
    const bands = Math.max(6, Math.round((ph / FLOOR_H) * 0.78));
    const yTop = emitCurtainRingStack(
      f,
      () => regularRing(3, p.r, p.r, p.rot, p.cu, p.cv),
      0.012,
      ph,
      bands,
      frame,
      boarded ? rgb('#252f39') : shade(glass, 0.94 + i * 0.05),
      p.litCol,
      on,
      seed + i * 23,
      frame
    );
    // Crisp triangular rooftop parapet & corner vertical aluminum edge mullions
    const triPts = regularRing(3, p.r * 1.02, p.r * 1.02, p.rot, p.cu, p.cv);
    for (let k = 0; k < 3; k++) {
      f.box(met, triPts[k][0], 0.016, triPts[k][1], 0.012, ph - 0.016, 0.012, frame);
    }
    if (i === 0) {
      tallestTop = yTop;
      tallestCu = p.cu;
      tallestCv = p.cv;
    }
  }

  // Signature Kista glazed triangular sky-crown collar + tall sleek broadcast antenna mast (far LOD!)
  const crownTri = regularRing(3, maxR * 0.44, maxR * 0.44, -Math.PI * 0.5, tallestCu, tallestCv);
  emitLoft(
    f,
    f.b.g,
    crownTri,
    crownTri,
    tallestTop + 0.002,
    tallestTop + 0.036,
    dayGlassTint(boarded ? rgb('#252f39') : glass, COOL_LIT, on, 0.15),
    frame,
    on ? 0.74 : 0,
    true
  );
  const mastH = Math.max(0.28, 0.34 * heightScale);
  const mastBase = tallestTop + 0.040;
  f.cyl(met, tallestCu, mastBase, tallestCv, 0.014, mastH * 0.55, frame, 6, 0.008);
  f.cyl(met, tallestCu, mastBase + mastH * 0.55 + 0.002, tallestCv, 0.008, mastH * 0.45, frame, 6, 0.003);
  emitSpireBeacon(f, tallestCu, tallestCv, mastBase + mastH + 0.004, 0.010, 0.022, on, RED_BEACON);
}

/**
 * 13. Oslo Plaza / Radisson Blu Plaza Hotel (Oslo, 37 stories, 117 m):
 * Tall faceted blue-green reflective glass tower crowned by its unmistakable pointed glass pyramid roof
 * and iconic external panoramic glass elevator shaft climbing the front facade!
 */
export function buildNordicOsloPlaza(lot: Lot): void {
  const { f, hu, hv } = lot;
  const m = lotMetrics(lot);
  const { heightScale, boarded, on, wc, seed } = m;
  const met = f.b.m;

  const glass = wc(PLAZA_GLASS);
  const glassHi = shade(glass, 1.14);
  const steel = wc(PLAZA_STEEL);

  safePad(f, hu, hv, wc(P.concrete[2]));
  nordicPlaza(lot.f, lot.hu, lot.hv);

  const maxU = hu - 0.042;
  const maxV = hv - 0.042;
  const hw = maxU * 0.72;
  const hd = maxV * 0.54;
  const cvOff = -maxV * 0.06; // shift main body slightly back so external elevator stays strictly inside +maxV
  const ch = Math.min(hw, hd) * 0.28;

  // 1. Sleek podium base
  const pH = 0.09;
  const baseRing = chamferRing(hw * 1.06, hd * 1.06, ch, 0, cvOff);
  emitLoft(f, f.b.s, baseRing, baseRing, 0.012, 0.012 + pH, wc(GRANITE_DARK), steel, 0, true);

  // 2. Tall faceted blue-green reflective glass tower shaft
  const shaftH = Math.max(0.96, 1.18 * heightScale);
  const yShaftTop = emitCurtainRingStack(
    f,
    (t) => chamferRing(hw * (1 - t * 0.04), hd * (1 - t * 0.04), ch, 0, cvOff),
    0.012 + pH + 0.002,
    shaftH,
    Math.max(9, Math.round(10 * heightScale)),
    steel,
    boarded ? rgb('#23343b') : glass,
    COOL_LIT,
    on,
    seed,
    steel
  );

  // 3. Signature Oslo Plaza external panoramic glass elevator shaft along front (+v) facade!
  const elHw = Math.max(0.032, hw * 0.20);
  const elV0 = cvOff + hd * 0.94;
  const elV1 = Math.min(maxV, cvOff + hd + Math.max(0.055, maxV * 0.22));
  const elH = shaftH * 0.95;
  // Steel guide rails framing the panoramic shaft
  f.box(met, -elHw, 0.012 + pH + 0.004, (elV0 + elV1) * 0.5, 0.011, elH, elV1 - elV0, steel);
  f.box(met, elHw, 0.012 + pH + 0.004, (elV0 + elV1) * 0.5, 0.011, elH, elV1 - elV0, steel);
  // Panoramic glass shaft enclosure (sleek reflective glass by day, warm interior glow at night)
  f.rbox(
    f.b.g,
    -elHw + 0.006,
    elV0,
    elHw - 0.006,
    elV1 - 0.004,
    0.012 + pH + 0.008,
    elH - 0.012,
    dayGlassTint(boarded ? rgb('#23343b') : glassHi, WARM_LIT, on, 0.15),
    { e: on ? 0.72 : 0 }
  );
  // Solid elevator machine cap
  f.rbox(met, -elHw - 0.004, elV0, elHw + 0.004, elV1 + 0.002, 0.012 + pH + elH + 0.004, 0.022, steel, { top: steel });

  // 4. Unmistakable Oslo Plaza steep pointed glass-and-steel pyramid crown (far LOD!)
  const pyrBase = chamferRing(hw * 0.96, hd * 0.96, ch, 0, cvOff);
  const pyrH = Math.max(0.24, 0.28 * heightScale);
  const yApex = yShaftTop + 0.004 + pyrH;
  emitPyramidCap(f, boarded ? f.b.s : f.b.g, pyrBase, yShaftTop + 0.004, yApex, 0, cvOff, boarded ? rgb('#25353c') : glassHi);

  // Silver structural hip ribs climbing the glass pyramid to the apex
  for (let i = 0; i < pyrBase.length; i += 2) {
    emitStrut(f, met, [pyrBase[i][0] * 1.01, yShaftTop + 0.004, pyrBase[i][1] * 1.01], [0, yApex + 0.002, cvOff], 0.007, steel);
  }
  // Glazed summit apex lantern & beacon
  if (on) {
    const lanternBase = regularRing(4, hw * 0.24, hd * 0.24, Math.PI * 0.25, 0, cvOff);
    emitPyramidCap(
      f,
      f.b.g,
      lanternBase,
      yApex - pyrH * 0.24,
      yApex + 0.008,
      0,
      cvOff,
      dayGlassTint(boarded ? rgb('#25353c') : glassHi, COOL_LIT, on, 0.15),
      0.76
    );
  }
  emitSpireBeacon(f, 0, cvOff, yApex + 0.010, 0.009, 0.022, on, RED_BEACON);
}

/**
 * 14. Posthuset (Oslo, 26 stories, 112 m):
 * Classic modernist Norwegian vertical-rib pale-grey concrete & dark-glass slab skyscraper
 * with dark-granite colonnade podium and crisp sculpted recessed rooftop penthouse crown!
 */
export function buildNordicPosthuset(lot: Lot): void {
  const { f, hu, hv } = lot;
  const m = lotMetrics(lot);
  const { heightScale, boarded, on, wc, seed } = m;
  const s = f.b.s;
  const met = f.b.m;

  const conc = wc(POST_CONCRETE);
  const concHi = shade(conc, 1.07);
  const glass = wc(POST_GLASS);
  const granite = wc(GRANITE_DARK);
  const darkMembrane = wc(SLATE_DARK);

  safePad(f, hu, hv, wc(P.concrete[2]));
  nordicPlaza(lot.f, lot.hu, lot.hv);

  const maxU = hu - 0.042;
  const maxV = hv - 0.042;
  // Classic slender modernist slab proportions (broad along U, trim along V)
  const hw = maxU * 0.86;
  const hd = maxV * 0.48;

  // 1. Dark granite & glass ground-level podium
  const pH = Math.max(0.13, 0.15 * heightScale);
  const yPod = emitCurtainRingStack(
    f,
    () => rectRing(-hw * 1.04, -hd * 1.18, hw * 1.04, hd * 1.18),
    0.012,
    pH,
    2,
    granite,
    boarded ? rgb('#242b33') : glass,
    WARM_LIT,
    on,
    seed,
    conc
  );

  // 2. Main modernist pale-grey concrete & glass slab tower
  const shaftH = Math.max(0.94, 1.16 * heightScale);
  const yTop = emitCurtainRingStack(
    f,
    () => rectRing(-hw, -hd, hw, hd),
    yPod + 0.002,
    shaftH,
    Math.max(9, Math.round(10 * heightScale)),
    conc,
    boarded ? rgb('#242b33') : glass,
    WARM_LIT,
    on,
    seed + 17,
    darkMembrane
  );

  // 3. Signature Posthuset vertical pale-concrete architectural ribs along both broad slab faces (+v and -v)
  const ribCount = Math.max(5, Math.min(9, Math.floor(hw * 12)));
  const ribH = shaftH - 0.012;
  for (let i = 0; i < ribCount; i++) {
    const ru = -hw + 0.02 + ((hw * 2 - 0.04) * i) / Math.max(1, ribCount - 1);
    const isEnd = i === 0 || i === ribCount - 1;
    const thick = isEnd ? 0.018 : 0.011;
    // Keep corner ribs in main LOD and interior fine ribs in detail LOD
    const emitPair = (): void => {
      f.box(s, ru, yPod + 0.008, hd + 0.008, thick, ribH, 0.012, concHi);
      f.box(s, ru, yPod + 0.008, -hd - 0.008, thick, ribH, 0.012, concHi);
    };
    if (isEnd || i % 2 === 0) emitPair();
    else detail(f, emitPair);
  }

  // 4. Articulated modernist roof: pale concrete perimeter parapet, recessed dark roof membrane,
  //    stepped mechanical penthouse & subtle rooftop skylight ridge (far LOD!)
  const baseGlass = boarded ? rgb('#242b33') : glass;
  const pThick = Math.min(0.022, hd * 0.14);
  emitRoofFrame(f, s, -hw, -hd, hw, hd, yTop + 0.002, 0.032, pThick, concHi, shade(concHi, 1.05));
  const memIns = pThick + 0.005;
  if (hw > memIns + 0.02 && hd > memIns + 0.02) {
    pad(f, -hw + memIns, -hd + memIns, hw - memIns, hd - memIns, darkMembrane, yTop + 0.003, 0.008);
  }

  const phw = hw * 0.72;
  const phd = hd * 0.68;
  const pCrownY = yTop + 0.013;
  // Lower penthouse tier
  f.rbox(s, -phw, -phd, phw, phd, pCrownY, 0.068, concHi, { top: darkMembrane });
  // Modernist glazed clerestory strip beneath overhanging cornice slab (reflective by day, cool glow at night)
  f.rbox(
    f.b.g,
    -phw - 0.004,
    -phd - 0.004,
    phw + 0.004,
    phd + 0.004,
    pCrownY + 0.070,
    0.024,
    dayGlassTint(baseGlass, COOL_LIT, on, 0.15),
    { e: on ? 0.68 : 0 }
  );
  // Overhanging pale-concrete cornice slab with recessed dark membrane & low perimeter coping
  const cHw = phw + 0.012;
  const cHd = phd + 0.012;
  f.rbox(s, -cHw, -cHd, cHw, cHd, pCrownY + 0.096, 0.016, concHi, { top: darkMembrane });
  emitRoofFrame(f, s, -cHw, -cHd, cHw, cHd, pCrownY + 0.113, 0.014, 0.012, concHi, shade(concHi, 1.05));

  // Stepped upper modernist mechanical penthouse offset asymmetrically toward -u
  const mU0 = -phw * 0.84;
  const mU1 = phw * 0.16;
  const mV0 = -phd * 0.72;
  const mV1 = phd * 0.72;
  const mY0 = pCrownY + 0.114;
  const mH = 0.052;
  f.rbox(s, mU0, mV0, mU1, mV1, mY0, mH, conc, { top: darkMembrane });
  emitRoofFrame(f, s, mU0, mV0, mU1, mV1, mY0 + mH + 0.002, 0.012, 0.010, concHi);
  // Subtle dark metallic intake louvers on mechanical penthouse facades
  f.box(met, (mU0 + mU1) * 0.5, mY0 + 0.012, mV1 + 0.006, (mU1 - mU0) * 0.64, 0.026, 0.006, darkMembrane);
  f.box(met, (mU0 + mU1) * 0.5, mY0 + 0.012, mV0 - 0.006, (mU1 - mU0) * 0.64, 0.026, 0.006, darkMembrane);

  // Subtle pitched rooftop skylight ridge along the +u terrace deck
  const skU0 = phw * 0.24;
  const skU1 = phw * 0.86;
  const skV0 = -phd * 0.42;
  const skV1 = phd * 0.42;
  const skY = pCrownY + 0.114;
  const skH = 0.028;
  if (skU1 - skU0 > 0.04 && skV1 - skV0 > 0.04) {
    const skCol = dayGlassTint(baseGlass, WARM_LIT, on, 0.15);
    const skE = on ? 0.64 : 0;
    f.quad(f.b.g, [skU0, skY, skV1], [skU1, skY, skV1], [skU1, skY + skH, 0], [skU0, skY + skH, 0], skCol, skE);
    f.quad(f.b.g, [skU1, skY, skV0], [skU0, skY, skV0], [skU0, skY + skH, 0], [skU1, skY + skH, 0], skCol, skE);
    f.tri(s, [skU1, skY, skV1], [skU1, skY, skV0], [skU1, skY + skH, 0], concHi);
    f.tri(s, [skU0, skY, skV0], [skU0, skY, skV1], [skU0, skY + skH, 0], concHi);
    f.rbox(met, skU0 - 0.003, -0.005, skU1 + 0.003, 0.005, skY + skH + 0.001, 0.007, wc(P.steel));
  }

  // Sleek communications mast rising from the stepped mechanical penthouse
  const mastU = (mU0 + mU1) * 0.5;
  const mastY = mY0 + mH + 0.004;
  f.cyl(met, mastU, mastY, 0, 0.009, 0.11, wc(P.steel), 6, 0.003);
  emitSpireBeacon(f, mastU, 0, mastY + 0.113, 0.008, 0.016, on, RED_BEACON);
}

/**
 * 15. Majakka (Kalasatama, Helsinki — Helin & Co, 35 stories, 134 m):
 * Tall refined crisp white-concrete & ice-blue glass Nordic residential tower studded with
 * cantilevered glazed winter-garden corner balconies and a luminous "Lighthouse" summit crown!
 */
export function buildNordicMajakka(lot: Lot): void {
  const { f, hu, hv } = lot;
  const m = lotMetrics(lot);
  const { heightScale, boarded, on, wc, seed } = m;
  const s = f.b.s;

  const white = wc(MAJAKKA_WHITE);
  const whiteLo = shade(white, 0.92);
  const glass = wc(MAJAKKA_GLASS);

  safePad(f, hu, hv, wc(P.concrete[2]));
  nordicPlaza(lot.f, lot.hu, lot.hv);

  const maxU = hu - 0.042;
  const maxV = hv - 0.042;
  // Core shaft leaves clean margin for cantilevered corner winter-gardens strictly inside maxU/maxV
  const hw = maxU * 0.66;
  const hd = maxV * 0.66;

  // 1. Clean 2-story Kalasatama podium base
  const pH = 0.10;
  const yPod = emitCurtainRingStack(
    f,
    () => rectRing(-hw * 1.15, -hd * 1.15, hw * 1.15, hd * 1.15),
    0.012,
    pH,
    2,
    whiteLo,
    boarded ? rgb('#27313b') : glass,
    WARM_LIT,
    on,
    seed,
    white
  );

  // 2. Slender tall white-concrete & Nordic glass residential tower shaft
  const shaftH = Math.max(1.04, 1.30 * heightScale);
  const bands = Math.max(9, Math.round(10 * heightScale));
  const yTop = emitCurtainRingStack(
    f,
    () => rectRing(-hw, -hd, hw, hd),
    yPod + 0.002,
    shaftH,
    bands,
    white,
    boarded ? rgb('#27313b') : glass,
    WARM_LIT,
    on,
    seed + 19,
    white,
    false
  );

  // 3. Signature Majakka cantilevered glazed winter-garden corner balconies!
  const wgTiers = 6;
  const wgStep = (shaftH - 0.06) / wgTiers;
  const wgH = wgStep * 0.74;
  const wgOutU = Math.min(0.062, maxU - hw - 0.008);
  const wgOutV = Math.min(0.062, maxV - hd - 0.008);
  const wgW = hw * 0.72;
  const wgD = hd * 0.72;

  for (let i = 0; i < wgTiers; i++) {
    const wy = yPod + 0.025 + i * wgStep;
    // Alternate diagonal corner pairs for rhythmic Helsinki winter-garden facade texture
    const pairs: Array<[number, number]> = i % 2 === 0 ? [[1, 1], [-1, -1]] : [[-1, 1], [1, -1]];
    for (let k = 0; k < pairs.length; k++) {
      const [su, sv] = pairs[k];
      const cu = su * (hw - wgW * 0.36 + wgOutU * 0.5);
      const cv = sv * (hd - wgD * 0.36 + wgOutV * 0.5);
      // Verify worst-case bounds strictly inside maxU/maxV
      if (Math.abs(cu) + wgW * 0.5 < maxU && Math.abs(cv) + wgD * 0.5 < maxV) {
        // Bottom & top crisp white balcony slabs
        f.box(s, cu, wy, cv, wgW, 0.013, wgD, white);
        f.box(s, cu, wy + wgH - 0.013, cv, wgW, 0.013, wgD, white);
        // Enclosed glazed winter-garden volume sandwiched cleanly between slabs (reflective by day, warm glow at night)
        const wgLit = on && (i + k) % 3 !== 0;
        f.box(
          f.b.g,
          cu,
          wy + 0.014,
          cv,
          wgW * 0.94,
          wgH - 0.028,
          wgD * 0.94,
          dayGlassTint(boarded ? rgb('#27313b') : glass, WARM_LIT, wgLit, 0.15),
          { e: wgLit ? 0.68 : 0 }
        );
      }
    }
  }

  // 4. "Majakka" (Lighthouse) rooftop glass winter-garden lantern crown (far LOD!)
  const crHw = hw * 0.84;
  const crHd = hd * 0.84;
  f.rbox(
    f.b.g,
    -crHw,
    -crHd,
    crHw,
    crHd,
    yTop + 0.003,
    0.068,
    dayGlassTint(boarded ? rgb('#27313b') : glass, WARM_LIT, on, 0.15),
    { e: on ? 0.74 : 0 }
  );
  f.rbox(s, -hw * 0.92, -hd * 0.92, hw * 0.92, hd * 0.92, yTop + 0.073, 0.024, white, { top: white });
  emitSpireBeacon(f, 0, 0, yTop + 0.100, 0.010, 0.022, on, COOL_LIT);
}

/**
 * 16. Cactus Towers / Kaktustårnene (Copenhagen — BIG / Bjarke Ingels Group, 24 stories, 80 m):
 * Unmistakable stacked rotated-floorplate spiky hexagonal/star concrete-and-glass tower with
 * alternating projecting pointed balcony tips rotating 30° per tier — strictly inside lot bounds!
 */
export function buildNordicCactusTowers(lot: Lot): void {
  const { f, hu, hv } = lot;
  const m = lotMetrics(lot);
  const { heightScale, boarded, on, wc, seed } = m;
  const s = f.b.s;

  const concrete = wc(CACTUS_CONCRETE);
  const concreteHi = shade(concrete, 1.06);
  const glass = wc(CACTUS_GLASS);

  safePad(f, hu, hv, wc(P.concrete[2]));
  nordicPlaza(lot.f, lot.hu, lot.hv);

  // Strict radial bound: every rotated star tip has radius <= rTip < min(hu, hv) - 0.042
  const maxR = Math.min(hu - 0.042, hv - 0.042);
  const rCore = maxR * 0.54;
  const rTip = maxR * 0.95;
  const rVal = maxR * 0.60;

  const totalH = Math.max(0.98, 1.24 * heightScale);

  // 1. Solid watertight 12-sided central structural core running full height (zero see-through gaps!)
  const yCoreTop = emitCurtainRingStack(
    f,
    () => regularRing(12, rCore, rCore, 0),
    0.012,
    totalH,
    Math.max(9, Math.round(10 * heightScale)),
    shade(concrete, 0.88),
    boarded ? rgb('#242c34') : glass,
    WARM_LIT,
    on,
    seed,
    concrete,
    false
  );

  // 2. Iconic BIG alternating rotated spiky hexagonal floorplates (10 tiers rotating 30° every floor!)
  const plates = Math.max(9, Math.min(12, Math.round(9.5 * Math.min(1.25, heightScale))));
  const stepH = (totalH - 0.05) / plates;
  const slabH = Math.min(0.026, stepH * 0.30);

  for (let i = 0; i < plates; i++) {
    const py = 0.026 + i * stepH;
    // Slight sculptural waist/crown modulation while staying strictly <= rTip
    const t = i / Math.max(1, plates - 1);
    const mod = 0.92 + 0.08 * Math.sin(t * Math.PI);
    const rot = (i % 2) * (Math.PI / 6);
    const starOuter = cactusStarRing(rTip * mod, rVal * mod, rot);
    const starInner = cactusStarRing(rTip * mod * 0.96, rVal * mod * 0.98, rot);

    // Tapered precast concrete spiky floorplate slab (solid capped top!)
    emitLoft(f, s, starInner, starOuter, py, py + slabH, i % 2 === 0 ? concrete : concreteHi, concreteHi, 0, true);

    // Subtle crisp glass balustrade ribbon on alternating spiky balconies (reflective by day, calm warm glow at night)
    if (i < plates - 1) {
      const isLit = on && hash01(seed + i * 29, i, 467) < 0.45;
      const baseGlass = boarded ? rgb('#242c34') : glass;
      emitLoft(
        f,
        f.b.g,
        starInner,
        starInner,
        py + slabH + 0.001,
        py + slabH + Math.min(0.024, stepH * 0.24),
        dayGlassTint(baseGlass, WARM_LIT, isLit, 0.15),
        undefined,
        isLit ? 0.66 : 0,
        false
      );
    }
  }

  // 3. Recessed circular rooftop sky-pavilion & glowing beacon (far LOD!)
  const topR = rCore * 0.78;
  f.cyl(
    f.b.g,
    0,
    yCoreTop + 0.002,
    0,
    topR,
    0.044,
    dayGlassTint(boarded ? rgb('#242c34') : glass, WARM_LIT, on, 0.15),
    10,
    topR,
    undefined,
    on ? 0.74 : 0
  );
  f.cyl(s, 0, yCoreTop + 0.048, 0, topR * 1.06, 0.020, concreteHi, 10, topR * 1.06, concrete);
  emitSpireBeacon(f, 0, 0, yCoreTop + 0.070, 0.009, 0.018, on, RED_BEACON);
}

/**
 * 17. Pasteurs Tårn (Carlsberg Byen, Copenhagen — Wingårdhs, 37 stories, 120 m):
 * Refined warm-bronze & Nordic terracotta vertical-grid tower with graceful 3-tier asymmetric setbacks
 * and an illuminated warm-amber architectural top crown!
 */
export function buildNordicPasteursTarn(lot: Lot): void {
  const { f, hu, hv } = lot;
  const m = lotMetrics(lot);
  const { heightScale, boarded, on, wc, seed } = m;
  const s = f.b.s;
  const met = f.b.m;

  const bronze = wc(PASTEUR_BRONZE);
  const bronzeHi = shade(bronze, 1.12);
  const terra = wc(PASTEUR_TERRA);
  const glass = wc(PASTEUR_GLASS);

  safePad(f, hu, hv, wc(P.concrete[2]));
  nordicPlaza(lot.f, lot.hu, lot.hv);

  const maxU = hu - 0.042;
  const maxV = hv - 0.042;
  const hw1 = maxU * 0.84;
  const hd1 = maxV * 0.80;

  const totalH = Math.max(1.06, 1.32 * heightScale);
  const h1 = totalH * 0.24;
  const h2 = totalH * 0.44;
  const h3 = totalH * 0.32;

  // 1. Warm Carlsberg terracotta-brick & bronze broad urban podium tier
  const y1 = emitCurtainRingStack(
    f,
    () => rectRing(-hw1, -hd1, hw1, hd1),
    0.012,
    h1,
    3,
    terra,
    boarded ? rgb('#272e36') : glass,
    WARM_LIT,
    on,
    seed,
    bronze
  );

  // 2. Asymmetric stepped mid-tower shifting gracefully toward (-u, -v)
  const u2a = -hw1 * 0.94;
  const u2b = hw1 * 0.66;
  const v2a = -hd1 * 0.92;
  const v2b = hd1 * 0.74;
  const y2 = emitCurtainRingStack(
    f,
    () => rectRing(u2a, v2a, u2b, v2b),
    y1 + 0.002,
    h2,
    Math.max(5, Math.round(5.5 * heightScale)),
    bronze,
    boarded ? rgb('#272e36') : glass,
    WARM_LIT,
    on,
    seed + 13,
    bronzeHi,
    false
  );

  // 3. Slender upper setback tower rising to Pasteurs Tårn's crowned summit
  const u3a = u2a + 0.01;
  const u3b = hw1 * 0.36;
  const v3a = v2a + 0.01;
  const v3b = hd1 * 0.44;
  const y3 = emitCurtainRingStack(
    f,
    () => rectRing(u3a, v3a, u3b, v3b),
    y2 + 0.002,
    h3,
    Math.max(4, Math.round(4.5 * heightScale)),
    bronzeHi,
    boarded ? rgb('#272e36') : shade(glass, 1.08),
    WARM_LIT,
    on,
    seed + 29,
    bronze,
    false
  );

  // 4. Crisp vertical bronze-grid structural piers accentuating the Carlsberg skyline profile
  const piers = 4;
  for (let i = 0; i < piers; i++) {
    const pu = u3a + 0.02 + ((u3b - u3a - 0.04) * i) / (piers - 1);
    f.box(met, pu, y2 + 0.006, v3b + 0.007, 0.011, h3 - 0.01, 0.010, bronzeHi);
    f.box(met, pu, y2 + 0.006, v3a - 0.007, 0.011, h3 - 0.01, 0.010, bronzeHi);
  }
  // Rooftop landscaped green setback terrace on the Tier-1 shoulder with bronze coping border
  const tU0 = u2b + 0.014;
  const tU1 = hw1 - 0.014;
  const tV0 = v2a + 0.018;
  const tV1 = hd1 - 0.018;
  if (tU1 - tU0 > 0.04 && tV1 - tV0 > 0.04) {
    emitRoofFrame(f, s, tU0, tV0, tU1, tV1, y1 + 0.002, 0.016, 0.010, bronzeHi);
    pad(f, tU0 + 0.014, tV0 + 0.014, tU1 - 0.014, tV1 - 0.014, wc(SEDUM_GREEN), y1 + 0.003, 0.010);
  }

  // 5. Glazed Pasteurs Tårn crown collar & bronze frieze (far LOD!)
  const crU0 = u3a + 0.012;
  const crU1 = u3b - 0.012;
  const crV0 = v3a + 0.012;
  const crV1 = v3b - 0.012;
  f.rbox(
    f.b.g,
    crU0,
    crV0,
    crU1,
    crV1,
    y3 + 0.002,
    0.042,
    dayGlassTint(boarded ? rgb('#272e36') : glass, WARM_LIT, on, 0.15),
    { e: on ? 0.74 : 0 }
  );
  f.rbox(met, u3a, v3a, u3b, v3b, y3 + 0.046, 0.022, bronzeHi, { top: bronze });
}

/**
 * 18. Bella Sky Hotel (Ørestad, Copenhagen — 3XN, 23 stories, 76.5 m):
 * Iconic pair of dramatically leaning opposite-angled crisp white-aluminum & blue-glass sculptural towers
 * linked high up near the top by an enclosed glazed sky-bridge — mathematically verified inside lot bounds!
 */
export function buildNordicBellaSky(lot: Lot): void {
  const { f, hu, hv } = lot;
  const m = lotMetrics(lot);
  const { heightScale, boarded, on, wc, seed } = m;
  const s = f.b.s;

  const white = wc(BELLA_WHITE);
  const whiteHi = shade(white, 1.05);
  const glass = wc(BELLA_GLASS);

  safePad(f, hu, hv, wc(P.concrete[2]));
  nordicPlaza(lot.f, lot.hu, lot.hv);

  // Strict bounds math for 1×1..3×3 lots
  const maxU = hu - 0.042;
  const maxV = hv - 0.042;

  // Shared 2-story white & glass Bella Center podium linking both leaning shafts at ground level
  const podH = 0.095;
  const yPod = emitCurtainRingStack(
    f,
    () => rectRing(-maxU * 0.84, -maxV * 0.60, maxU * 0.84, maxV * 0.60),
    0.012,
    podH,
    2,
    white,
    boarded ? rgb('#27313b') : glass,
    WARM_LIT,
    on,
    seed,
    whiteHi
  );

  // Opposite-angled leaning sculptural twin shafts:
  //   Left tower leans toward (-u, +v); Right tower leans toward (+u, -v).
  //   Worst-case outer vertex: 0.66*maxU + 0.27*maxU = 0.93*maxU < maxU; 0.14*maxV + 0.48*maxV = 0.62*maxV < maxV!
  const twH = maxU * 0.27;
  const tdH = maxV * 0.48;
  const towerH = Math.max(0.94, 1.18 * heightScale);
  const bands = Math.max(8, Math.round(9 * heightScale));

  const leftCenter = (t: number): [number, number] => [-maxU * (0.33 + 0.33 * t), maxV * (-0.12 + 0.26 * t)];
  const rightCenter = (t: number): [number, number] => [maxU * (0.33 + 0.33 * t), maxV * (0.12 - 0.26 * t)];

  const yLeftTop = emitCurtainRingStack(
    f,
    (t) => {
      const [cu, cv] = leftCenter(t);
      return rectRing(cu - twH, cv - tdH, cu + twH, cv + tdH);
    },
    yPod + 0.002,
    towerH,
    bands,
    white,
    boarded ? rgb('#27313b') : glass,
    COOL_LIT,
    on,
    seed + 11,
    whiteHi
  );

  const yRightTop = emitCurtainRingStack(
    f,
    (t) => {
      const [cu, cv] = rightCenter(t);
      return rectRing(cu - twH, cv - tdH, cu + twH, cv + tdH);
    },
    yPod + 0.002,
    towerH * 0.97,
    bands,
    white,
    boarded ? rgb('#27313b') : shade(glass, 1.06),
    WARM_LIT,
    on,
    seed + 27,
    whiteHi
  );

  // Diagonal white aluminum spine ribs emphasizing the iconic 15° leaning geometry
  const [lu0, lv0] = leftCenter(0);
  const [lu1, lv1] = leftCenter(1);
  const [ru0, rv0] = rightCenter(0);
  const [ru1, rv1] = rightCenter(1);
  emitStrut(f, s, [lu0 - twH - 0.006, yPod + 0.006, lv0 + tdH + 0.006], [lu1 - twH - 0.006, yLeftTop - 0.006, lv1 + tdH + 0.006], 0.009, whiteHi);
  emitStrut(f, s, [ru0 + twH + 0.006, yPod + 0.006, rv0 - tdH - 0.006], [ru1 + twH + 0.006, yRightTop - 0.006, rv1 - tdH - 0.006], 0.009, whiteHi);

  // Iconic high-level enclosed glazed sky-bridge linking the two leaning towers at ~82% height (far LOD!)
  const tBr = 0.82;
  const brY = yPod + 0.002 + towerH * tBr;
  const brH = 0.068;
  const [blU] = leftCenter(tBr);
  const [brU] = rightCenter(tBr);
  const brVd = tdH * 0.34;
  // Bridge floor & roof white slabs anchored deep into both shafts (zero gap!)
  f.rbox(s, blU, -brVd, brU, brVd, brY, 0.014, whiteHi);
  f.rbox(s, blU, -brVd, brU, brVd, brY + brH - 0.014, 0.014, whiteHi, { top: white });
  // Enclosed glass sky-bridge gallery (sleek reflective glass by day, warm glow at night)
  const baseGlass = boarded ? rgb('#27313b') : glass;
  f.rbox(
    f.b.g,
    blU + twH * 0.4,
    -brVd * 0.88,
    brU - twH * 0.4,
    brVd * 0.88,
    brY + 0.015,
    brH - 0.030,
    dayGlassTint(baseGlass, WARM_LIT, on, 0.15),
    { e: on ? 0.74 : 0 }
  );

  // Bella Sky rooftop bar glass lantern atop the slightly taller left tower
  f.rbox(
    f.b.g,
    lu1 - twH * 0.72,
    lv1 - tdH * 0.65,
    lu1 + twH * 0.72,
    lv1 + tdH * 0.65,
    yLeftTop + 0.002,
    0.030,
    dayGlassTint(baseGlass, COOL_LIT, on, 0.15),
    { e: on ? 0.74 : 0 }
  );
  f.rbox(s, lu1 - twH * 0.82, lv1 - tdH * 0.74, lu1 + twH * 0.82, lv1 + tdH * 0.74, yLeftTop + 0.034, 0.018, whiteHi, { top: white });
}

/**
 * 19. Citygate (Gothenburg — Henning Larsen, 36 stories, 144 m, Nordics' tallest office tower):
 * Clean sculpted light-grey Nordic limestone-and-glass stepped office tower formed from three interlocking
 * vertical volumes with crisp pale-stone architectural vertical ribs and glowing crown skylight!
 */
export function buildNordicCitygate(lot: Lot): void {
  const { f, hu, hv } = lot;
  const m = lotMetrics(lot);
  const { heightScale, boarded, on, wc, seed } = m;
  const s = f.b.s;
  const met = f.b.m;

  const stone = wc(CITYGATE_STONE);
  const stoneHi = shade(stone, 1.06);
  const stoneLo = shade(stone, 0.90);
  const glass = wc(CITYGATE_GLASS);
  const darkMembrane = wc(SLATE_DARK);
  const baseGlass = boarded ? rgb('#252f39') : glass;

  safePad(f, hu, hv, wc(P.concrete[2]));
  nordicPlaza(lot.f, lot.hu, lot.hv);

  const maxU = hu - 0.042;
  const maxV = hv - 0.042;
  const totalH = Math.max(1.16, 1.44 * heightScale);

  // Double-height transparent Nordic atrium podium
  const pH = Math.max(0.11, 0.13 * heightScale);
  const yPod = emitCurtainRingStack(
    f,
    () => rectRing(-maxU * 0.88, -maxV * 0.82, maxU * 0.88, maxV * 0.82),
    0.012,
    pH,
    2,
    stoneLo,
    baseGlass,
    WARM_LIT,
    on,
    seed,
    stone
  );

  // 1. Two lower interlocking stepped Nordic stone-and-glass shoulder volumes (74%, 50%)
  const sideVols: Array<{ u0: number; v0: number; u1: number; v1: number; hFrac: number; col: RGB; litCol: RGB }> = [
    { u0: -maxU * 0.18, v0: -maxV * 0.56, u1: maxU * 0.80, v1: maxV * 0.64, hFrac: 0.74, col: stone, litCol: WARM_LIT },
    { u0: -maxU * 0.62, v0: maxV * 0.04, u1: maxU * 0.54, v1: maxV * 0.78, hFrac: 0.50, col: stoneLo, litCol: COOL_LIT },
  ];

  for (let i = 0; i < sideVols.length; i++) {
    const v = sideVols[i];
    const vh = totalH * v.hFrac;
    const bands = Math.max(5, Math.round((vh / FLOOR_H) * 0.82));
    const yT = emitCurtainRingStack(
      f,
      () => rectRing(v.u0, v.v0, v.u1, v.v1),
      yPod + 0.002,
      vh,
      bands,
      v.col,
      boarded ? rgb('#252f39') : shade(glass, 0.98 + i * 0.04),
      v.litCol,
      on,
      seed + (i + 1) * 19,
      stone
    );

    const vw = v.u1 - v.u0;
    const ribs = Math.max(3, Math.min(6, Math.floor(vw * 8)));
    for (let r = 0; r < ribs; r++) {
      const ru = v.u0 + 0.02 + ((vw - 0.04) * r) / Math.max(1, ribs - 1);
      const emitRib = (): void => {
        f.box(s, ru, yPod + 0.008, v.v1 + 0.007, 0.011, vh - 0.012, 0.010, stoneHi);
      };
      if (r === 0 || r === ribs - 1) emitRib();
      else detail(f, emitRib);
    }

    // Framed green rooftop terrace on the lower stepped shoulders
    emitRoofFrame(f, s, v.u0 + 0.012, v.v0 + 0.012, v.u1 - 0.012, v.v1 - 0.012, yT + 0.002, 0.018, 0.014, stoneHi, shade(stoneHi, 1.04));
    if (v.u1 - v.u0 > 0.08 && v.v1 - v.v0 > 0.08) {
      pad(f, v.u0 + 0.032, v.v0 + 0.032, v.u1 - 0.032, v.v1 - 0.032, wc(SEDUM_GREEN), yT + 0.003, 0.010);
    }
  }

  // 2. Main Citygate landmark tower split into lower two-thirds shaft + sleek asymmetric upper-third stepped setback!
  const mU0 = -maxU * 0.82;
  const mV0 = -maxV * 0.76;
  const mU1 = maxU * 0.14;
  const mV1 = maxV * 0.34;
  const hLower = totalH * 0.68;
  const hUpper = totalH * 0.32;

  const yMainMid = emitCurtainRingStack(
    f,
    () => rectRing(mU0, mV0, mU1, mV1),
    yPod + 0.002,
    hLower,
    Math.max(6, Math.round((hLower / FLOOR_H) * 0.82)),
    stoneHi,
    baseGlass,
    COOL_LIT,
    on,
    seed,
    darkMembrane
  );
  // Crisp pale-stone vertical ribs along lower main shaft
  const mw = mU1 - mU0;
  const mRibs = Math.max(3, Math.min(6, Math.floor(mw * 8)));
  for (let r = 0; r < mRibs; r++) {
    const ru = mU0 + 0.02 + ((mw - 0.04) * r) / Math.max(1, mRibs - 1);
    const emitRib = (): void => {
      f.box(s, ru, yPod + 0.008, mV1 + 0.007, 0.011, hLower - 0.012, 0.010, stoneHi);
      f.box(s, ru, yPod + 0.008, mV0 - 0.007, 0.011, hLower - 0.012, 0.010, stoneHi);
    };
    if (r === 0 || r === mRibs - 1) emitRib();
    else detail(f, emitRib);
  }
  // Crisp pale-stone parapet framing the two-thirds asymmetric setback sky-terrace
  emitRoofFrame(f, s, mU0, mV0, mU1, mV1, yMainMid + 0.002, 0.024, 0.016, stoneHi, shade(stoneHi, 1.05));

  // Sleek asymmetric upper-third stepped setback (steps sharply back on +u/+v corner for Gothenburg silhouette!)
  const uS0 = mU0 + 0.022;
  const vS0 = mV0 + 0.022;
  const uS1 = -maxU * 0.04;
  const vS1 = maxV * 0.08;
  const mainTop = emitCurtainRingStack(
    f,
    () => rectRing(uS0, vS0, uS1, vS1),
    yMainMid + 0.003,
    hUpper,
    Math.max(4, Math.round((hUpper / FLOOR_H) * 0.85)),
    stoneHi,
    boarded ? rgb('#252f39') : shade(glass, 1.05),
    COOL_LIT,
    on,
    seed + 53,
    darkMembrane
  );
  // Crisp vertical pale-stone ribs continuing cleanly up the upper-third setback shaft
  const sw = uS1 - uS0;
  const sRibs = Math.max(3, Math.min(5, Math.floor(sw * 9)));
  for (let r = 0; r < sRibs; r++) {
    const ru = uS0 + 0.018 + ((sw - 0.036) * r) / Math.max(1, sRibs - 1);
    const emitUpRib = (): void => {
      f.box(s, ru, yMainMid + 0.008, vS1 + 0.007, 0.010, hUpper - 0.012, 0.010, stoneHi);
      f.box(s, ru, yMainMid + 0.008, vS0 - 0.007, 0.010, hUpper - 0.012, 0.010, stoneHi);
    };
    if (r === 0 || r === sRibs - 1) emitUpRib();
    else detail(f, emitUpRib);
  }

  // 3. Sculpted Nordic pale-stone crown cornice & recessed mechanical penthouse (far LOD!)
  emitRoofFrame(f, s, uS0 - 0.012, vS0 - 0.012, uS1 + 0.012, vS1 + 0.012, mainTop + 0.002, 0.028, 0.020, stoneHi, shade(stoneHi, 1.06));
  if (uS1 - uS0 > 0.06 && vS1 - vS0 > 0.06) {
    pad(f, uS0 + 0.014, vS0 + 0.014, uS1 - 0.014, vS1 - 0.014, darkMembrane, mainTop + 0.003, 0.008);
  }
  // Luminous recessed glass crown clerestory ring (reflective glass by day, crisp cool glow at night)
  f.rbox(
    f.b.g,
    uS0 + 0.016,
    vS0 + 0.016,
    uS1 - 0.016,
    vS1 - 0.016,
    mainTop + 0.031,
    0.030,
    dayGlassTint(baseGlass, COOL_LIT, on, 0.15),
    { e: on ? 0.68 : 0 }
  );
  // Sculpted overhanging upper pale-stone crown cornice frame
  emitRoofFrame(f, s, uS0 - 0.008, vS0 - 0.008, uS1 + 0.008, vS1 + 0.008, mainTop + 0.063, 0.022, 0.024, stoneHi, shade(stoneHi, 1.07));

  // Recessed mechanical penthouse rising cleanly within the sculpted pale-stone crown
  const mpU0 = uS0 + 0.044;
  const mpU1 = uS1 - 0.044;
  const mpV0 = vS0 + 0.044;
  const mpV1 = vS1 - 0.044;
  if (mpU1 - mpU0 > 0.05 && mpV1 - mpV0 > 0.05) {
    f.rbox(s, mpU0, mpV0, mpU1, mpV1, mainTop + 0.063, 0.054, stoneLo, { top: darkMembrane });
    f.box(met, (mpU0 + mpU1) * 0.5, mainTop + 0.076, mpV1 + 0.005, (mpU1 - mpU0) * 0.65, 0.024, 0.005, darkMembrane);
    f.box(met, (mpU0 + mpU1) * 0.5, mainTop + 0.076, mpV0 - 0.005, (mpU1 - mpU0) * 0.65, 0.024, 0.005, darkMembrane);
    emitRoofFrame(f, s, mpU0, mpV0, mpU1, mpV1, mainTop + 0.118, 0.010, 0.010, stoneHi);
    emitSpireBeacon(f, (mpU0 + mpU1) * 0.5, (mpV0 + mpV1) * 0.5, mainTop + 0.130, 0.009, 0.018, on, RED_BEACON);
  } else {
    emitSpireBeacon(f, (uS0 + uS1) * 0.5, (vS0 + vS1) * 0.5, mainTop + 0.088, 0.009, 0.018, on, RED_BEACON);
  }
}

/**
 * 20. Treet ("The Tree", Bergen, Norway — Artec, 14 stories, 49 m, pioneering mass-timber tower):
 * Famous Norwegian cross-braced glulam timber diagrid truss tower (`emitStrut`) framing 3 stacked
 * glazed residential modules separated by cantilevered timber winter-garden power-story sky-decks!
 */
export function buildNordicTreet(lot: Lot): void {
  const { f, hu, hv } = lot;
  const m = lotMetrics(lot);
  const { heightScale, boarded, on, wc, seed } = m;
  const s = f.b.s;

  const glulam = wc(TREET_GLULAM);
  const glulamHi = shade(glulam, 1.10);
  const spruce = wc(TREET_SPRUCE);
  const glass = wc(TREET_GLASS);
  const sedum = wc(SEDUM_GREEN);

  safePad(f, hu, hv, wc(P.concrete[2]));
  nordicPlaza(lot.f, lot.hu, lot.hv);

  const maxU = hu - 0.042;
  const maxV = hv - 0.042;
  const hw = maxU * 0.60;
  const hd = maxV * 0.56;

  // Concrete base parking/harbor plinth
  const baseH = 0.065;
  f.rbox(s, -hw * 1.08, -hd * 1.08, hw * 1.08, hd * 1.08, 0.012, baseH, wc(GRANITE_MID), { top: spruce });

  // 3 stacked pre-fab glazed residential modules separated by bold power-story winter-garden timber decks!
  const modules = 3;
  const totalH = Math.max(0.92, 1.14 * heightScale);
  const deckH = 0.030;
  const modH = (totalH - (deckH + 0.014) * (modules - 1)) / modules;
  const deckHw = maxU * 0.70;
  const deckHd = maxV * 0.66;

  let yCur = 0.012 + baseH + 0.002;
  const tierYs: number[] = [yCur];

  const baseGlass = boarded ? rgb('#27313b') : glass;
  for (let i = 0; i < modules; i++) {
    const yModTop = emitCurtainRingStack(
      f,
      () => rectRing(-hw, -hd, hw, hd),
      yCur,
      modH,
      3,
      spruce,
      baseGlass,
      WARM_LIT,
      on,
      seed + i * 23,
      spruce,
      false
    );

    if (i < modules - 1) {
      // Cantilevered power-story timber winter-garden sky-deck between modules
      f.rbox(s, -deckHw, -deckHd, deckHw, deckHd, yModTop + 0.002, deckH, glulamHi, { top: sedum });
      f.rbox(
        f.b.g,
        -hw * 0.78,
        -hd * 0.78,
        hw * 0.78,
        hd * 0.78,
        yModTop + deckH + 0.003,
        0.012,
        dayGlassTint(baseGlass, WARM_LIT, on, 0.15),
        { e: on ? 0.66 : 0 }
      );
      yCur = yModTop + deckH + 0.017;
    } else {
      yCur = yModTop;
    }
    tierYs.push(yCur);
  }

  // Signature Treet exterior cross-braced glulam timber diagrid exoskeleton truss framing outside the decks!
  const trussU = maxU * 0.77;
  const trussV = maxV * 0.73;
  const yStart = tierYs[0];
  const yEnd = tierYs[tierYs.length - 1];

  // Heavy glulam corner mega-columns
  for (const cu of [-trussU, trussU]) {
    for (const cv of [-trussV, trussV]) {
      f.box(s, cu, yStart, cv, 0.020, yEnd - yStart, 0.020, glulam);
    }
  }

  // Bold X-diagrid glulam braces framing each of the 3 stacked residential modules on all 4 sides
  for (let i = 0; i < modules; i++) {
    const y0 = tierYs[i];
    const y1 = tierYs[i + 1];
    // Front (+v) and back (-v) X-trusses
    for (const fv of [trussV, -trussV]) {
      emitStrut(f, s, [-trussU, y0, fv], [trussU, y1, fv], 0.0095, glulam);
      emitStrut(f, s, [trussU, y0, fv], [-trussU, y1, fv], 0.0095, glulam);
    }
    // Right (+u) and left (-u) X-trusses
    for (const fu of [trussU, -trussU]) {
      emitStrut(f, s, [fu, y0, -trussV], [fu, y1, trussV], 0.0095, glulamHi);
      emitStrut(f, s, [fu, y0, trussV], [fu, y1, -trussV], 0.0095, glulamHi);
    }
  }

  // Crown: Bergen glulam timber angled pergola & reflective winter-garden roof pavilion (far LOD!)
  const crownY = yEnd + 0.004;
  f.rbox(
    f.b.g,
    -hw * 0.72,
    -hd * 0.68,
    hw * 0.72,
    hd * 0.68,
    crownY,
    0.056,
    dayGlassTint(baseGlass, WARM_LIT, on, 0.15),
    { e: on ? 0.72 : 0 }
  );
  emitShedRoof(
    f,
    s,
    -deckHw * 0.96,
    -deckHd * 0.96,
    deckHw * 0.96,
    deckHd * 0.96,
    crownY + 0.058,
    crownY + 0.125,
    true,
    wc(SLATE_DARK),
    glulamHi
  );
}
