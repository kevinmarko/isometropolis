/**
 * Alpine, Mountain, Civic Media, Diplomacy & Expo Pack 3D builders (6 structures):
 *   - ski_resort (2x2)
 *   - thermal_spa (2x2)
 *   - hilltop_observatory (2x2)
 *   - broadcast_tower (1x1)
 *   - embassy (2x2)
 *   - convention_center (2x2)
 *
 * Upgraded per Art Director 1/2/3 reviews:
 *   - `keepColours` protection on snow, marble, silver observatory dome, steel & timber
 *   - Sculpted ski slope run, L-shaped cascading hot springs, classical marble U-courtyard embassy,
 *     and 3-bay true curved barrel-vault Convention Center
 *   - Strict `active = lit > 0 && !abandoned && !damaged && !scorched` guard + steady emissive bands
 */
import {
  FLOOR_H,
  MARGIN,
  P,
  Lot,
  balconyRow,
  barrelRibV,
  beacon,
  bench,
  chamferedBlock,
  chimneyStack,
  detail,
  domeOnDrum,
  farOnly,
  flagPole,
  fountain,
  groundPlaza,
  keepColours,
  lampPost,
  lShapeBlock,
  mansard,
  pitchedRoof,
  portico,
  rgb,
  shade,
  uShapeCourtyardBlock,
  weatherCol,
  windowedBlock,
} from './kit.ts';
import { archFace } from './heroKit.ts';
import { paint, planterBox, roofEdge, signBoard, stripes } from './civicKit.ts';
import { lorry, plume, propBollards, propLadder, propRail, propVent, yardShrub } from './industrial.ts';
import { FLOOD_CROWN_E, FLOOD_WASH_E, floodWash, floodlights } from './landmarks.ts';
import { emitHolidayGarland } from './seasonProps.ts';

export type AlpineExpoStructureType =
  | 'ski_resort'
  | 'thermal_spa'
  | 'hilltop_observatory'
  | 'broadcast_tower'
  | 'embassy'
  | 'convention_center';

const ALPINE_SNOW = rgb('#f0f5fa');
const ALPINE_SNOW_SHADE = rgb('#dce7f2');
const ALPINE_TIMBER = rgb('#a67449');
const HINOKI_CEDAR = rgb('#b58555');
const ALPINE_STONE = rgb('#a8a298');
const BASALT_SLATE = rgb('#5c6570');
const THERMAL_WATER = rgb('#1e8fa0');
const OBS_DOME = rgb('#dde4ec');
const OBS_BRASS = rgb('#c99c42');
const EXPO_GLASS = rgb('#6fa6c6');
const EXPO_LUNETTE = rgb('#ffd288');
const EXPO_LUNETTE_DIM = rgb('#9cb0ba');
const EXPO_SILVER = rgb('#e6eaee');
const STEEL_CHARCOAL = rgb('#424d5a');
const LIFTED_STEEL = rgb('#707c88');
const GOLD_TRIM = rgb('#d4ae52');
const BAY_ASPHALT = rgb('#5a6068');
const SKI_RED = rgb('#d64838');
const SKI_BLUE = rgb('#2f6eb5');
const SAFETY_ORANGE = rgb('#e67a28');
const WARM_GLOW = rgb('#ffe2a8');
const WARM_CREAM = rgb('#ffe6a8');
const WARM_LANTERN = rgb('#ffe29a');
const STEAM_TINT = rgb('#eef4f6');
const SHRUB_GREEN = rgb('#4f8f3a');
const CHERRY_PINK = rgb('#f2b6c6');
const AUTUMN_CRIMSON = rgb('#b84434');
const SLIT_BLUE = rgb('#4a7eb0');
const RED_DARKSKY = rgb('#c4342c');
const BROADCAST_CYAN = rgb('#46a8e0');
const SPIRE_RED = rgb('#d64438');
const SPIRE_WHITE = rgb('#f2f1ec');
const VAN_WHITE = rgb('#f0f1ee');
const FLAG_BLUE = rgb('#2c5d9c');
const FLAG_RED = rgb('#c83c3c');
const FLAG_GREEN = rgb('#2f8a5c');
const MOTORCADE_PAVE = rgb('#c8c0b0');
const SEDAN_NAVY = rgb('#3e4b5e');
const EXPO_SOFFIT_WARM = rgb('#ffd99e');
const EXPO_BANNER_RED = rgb('#d6453d');
const EXPO_BANNER_BLUE = rgb('#2d7fc4');
const EXPO_BANNER_GOLD = rgb('#e8b238');
const EXPO_BANNER_TEAL = rgb('#2f9e7a');
const PISTE_WARM = rgb('#fff0c8');

function lotLighting(lot: Lot): { active: boolean; winLit: number; boarded: boolean } {
  const boarded = lot.abandoned || lot.damaged || lot.scorched;
  const active = lot.lit > 0 && !boarded;
  return { active, winLit: active ? lot.lit : 0, boarded };
}

function buildSkiResort(lot: Lot): void {
  const { f, hu, hv } = lot;
  const { active, winLit, boarded } = lotLighting(lot);
  const s = f.b.s;
  const m = MARGIN + 0.02;
  const w = hu - m;
  const d = hv - m;

  const timber = weatherCol(lot, ALPINE_TIMBER);
  const stone = weatherCol(lot, ALPINE_STONE);
  const snow = weatherCol(lot, ALPINE_SNOW);

  const baseTop = groundPlaza(f, -w, -d, w, d, 0, {
    col: ALPINE_SNOW_SHADE,
    curb: stone,
    lamps: false,
    benches: false,
    lit: active,
  });

  // Sculpted diagonal Snow Piste Ski Slope Ramp on right half (+u) rising toward rear-right
  const slU0 = w * 0.28;
  const slU1 = w * 0.92;
  const slV0 = -d * 0.84;
  const slV1 = d * 0.52;
  const slopeBase = baseTop + 0.016;
  const ridgeH = slopeBase + 0.34;
  // Sloped piste surface + back stone retaining wall + right wedge flank
  f.quad(s, [slU0, slopeBase, slV1], [slU1, slopeBase, slV1], [slU1, ridgeH, slV0], [slU0, ridgeH, slV0], snow);
  f.quad(s, [slU1, slopeBase, slV0], [slU0, slopeBase, slV0], [slU0, ridgeH, slV0], [slU1, ridgeH, slV0], stone);
  f.tri(s, [slU1, slopeBase, slV1], [slU1, slopeBase, slV0], [slU1, ridgeH, slV0], shade(stone, 0.9));
  f.tri(s, [slU0, slopeBase, slV0], [slU0, slopeBase, slV1], [slU0, ridgeH, slV0], shade(ALPINE_SNOW_SHADE, 0.92));

  // L-shaped Alpine Chalet Lodge (left half -u) with stone base + timber stories + intersecting steep gables
  const { topY, wingTopY, mainRect, wingRect } = lShapeBlock(
    f,
    -w * 0.88,
    -d * 0.78,
    w * 0.2,
    d * 0.42,
    slopeBase,
    3,
    {
      wall: timber,
      trim: stone,
      roof: snow,
      lit: winLit,
      boarded,
      clutter: false,
      bayW: 0.16,
      wingFrac: 0.54,
      flipU: false,
      flipV: false,
      seed: Math.round(lot.r(101) * 1000),
    }
  );

  // Intersecting steep A-frame / Swiss chalet snow-laden gables (distinct ridge heights)
  pitchedRoof(f, mainRect[0], mainRect[1], mainRect[2], mainRect[3], topY + 0.016, 0.26, snow, {
    kind: 'gable',
    ridgeU: true,
    overhang: 0.03,
    trim: timber,
    gableWall: timber,
  });
  pitchedRoof(f, wingRect[0], wingRect[1], wingRect[2], wingRect[3], wingTopY + 0.016, 0.17, snow, {
    kind: 'gable',
    ridgeU: false,
    overhang: 0.022,
    trim: timber,
    gableWall: timber,
  });
  chimneyStack(f, mainRect[0] + 0.14, mainRect[1] + 0.16, topY + 0.14, 0.15, stone, 0.044, active);

  // Chairlift upper pylon (rear slope) + mid-slope pylon + lower bullwheel shed + twin gondola cabins
  const pyrU = w * 0.56;
  const pyrV = -d * 0.58;
  f.cyl(f.b.m, pyrU, ridgeH - 0.08, pyrV, 0.03, 0.28, LIFTED_STEEL, 8);
  f.box(f.b.m, pyrU, ridgeH + 0.18, pyrV, 0.24, 0.024, 0.03, LIFTED_STEEL);

  const midU = pyrU;
  const midV = (pyrV + d * 0.62) * 0.5;
  const midGroundY = (ridgeH + slopeBase) * 0.5;
  const midTopY = (ridgeH + 0.18 + slopeBase + 0.36) * 0.5;
  f.cyl(f.b.m, midU, midGroundY - 0.04, midV, 0.026, midTopY - midGroundY + 0.04, LIFTED_STEEL, 8);
  f.box(f.b.m, midU, midTopY, midV, 0.22, 0.022, 0.026, LIFTED_STEEL);

  const botU = w * 0.56;
  const botV = d * 0.62;
  f.cyl(f.b.m, botU, slopeBase, botV, 0.032, 0.36, LIFTED_STEEL, 8);
  f.cyl(s, botU, slopeBase + 0.36, botV, 0.11, 0.03, SKI_RED, 12);
  // Lower & mid-slope suspended gondola cabins
  f.box(s, botU - 0.09, slopeBase + 0.22, botV - 0.12, 0.085, 0.1, 0.085, SKI_RED);
  f.box(f.b.g, botU - 0.09, slopeBase + 0.255, botV - 0.12, 0.09, 0.042, 0.09, EXPO_GLASS, { e: active ? 2.68 : 0 });
  f.box(s, midU + 0.085, midTopY - 0.15, midV + 0.08, 0.085, 0.095, 0.085, SKI_BLUE);
  f.box(f.b.g, midU + 0.085, midTopY - 0.115, midV + 0.08, 0.09, 0.04, 0.09, EXPO_GLASS, { e: active ? 2.68 : 0 });

  // Stone-arched chalet porch gable illumination & night-skiing piste floodlight masts
  floodWash(lot, FLOOD_WASH_E, (bat) => {
    f.box(bat, (mainRect[0] + mainRect[2]) * 0.5, slopeBase, mainRect[3] + 0.02, 0.3, 0.14, 0.08, timber);
  });
  for (const [fu, fv] of [[slU0 + 0.05, slopeBase + 0.08], [slU1 - 0.05, midGroundY + 0.02]]) {
    const fz = fu < w * 0.5 ? d * 0.38 : -d * 0.08;
    f.cyl(f.b.m, fu, fv - 0.04, fz, 0.014, 0.28, LIFTED_STEEL, 6);
    if (active) f.box(f.b.e, fu, fv + 0.24, fz, 0.036, 0.024, 0.036, PISTE_WARM, { e: 2.75 });
  }

  // Alpine conifers framing slope and chalet
  f.tree(-w * 0.78, d * 0.64, 0.32, 0.7, true, baseTop);
  f.tree(w * 0.86, d * 0.74, 0.34, 0.8, true, baseTop);
  f.tree(-w * 0.12, -d * 0.84, 0.28, 0.5, true, baseTop);
  if (lot.season === 'Winter') {
    emitHolidayGarland(f, mainRect[0] + 0.04, topY + 0.01, mainRect[3] + 0.03, mainRect[2] - 0.04, topY + 0.01, mainRect[3] + 0.03, 0.03, active, 103, 6);
  }

  // Stone hearth firepit ringed by steady warm ember core (e: 2.78, zero neon buzz!)
  const pitU = -w * 0.32;
  const pitV = d * 0.66;
  f.cyl(s, pitU, slopeBase, pitV, 0.068, 0.032, stone, 8);
  if (active) {
    f.cyl(f.b.e, pitU, slopeBase + 0.034, pitV, 0.042, 0.022, SAFETY_ORANGE, 8, 0.025, undefined, 2.78);
    f.box(f.b.e, botU, slopeBase + 0.34, botV + 0.04, 0.035, 0.018, 0.02, WARM_CREAM, { e: 2.72 });
  }
  lampPost(f, -w * 0.6, d * 0.78, baseTop, 0.085, active);
  lampPost(f, w * 0.15, d * 0.78, baseTop, 0.085, active);

  detail(f, () => {
    balconyRow(f, mainRect[0] + 0.04, mainRect[2] - 0.04, mainRect[3], slopeBase + FLOOR_H * 1.15, 0.045, timber, shade(timber, 0.78), false, 0);
    // True inclined dual lift haul cables rising up the mountain between bottom bullwheel & upper crossarm
    const yBot = slopeBase + 0.37;
    const yTop = ridgeH + 0.19;
    for (const uOff of [-0.08, 0.08]) {
      f.quad(f.b.m, [botU + uOff - 0.006, yBot, botV], [botU + uOff + 0.006, yBot, botV], [pyrU + uOff + 0.006, yTop, pyrV], [pyrU + uOff - 0.006, yTop, pyrV], LIFTED_STEEL);
      f.quad(f.b.m, [pyrU + uOff - 0.006, yTop - 0.012, pyrV], [pyrU + uOff + 0.006, yTop - 0.012, pyrV], [botU + uOff + 0.006, yBot - 0.012, botV], [botU + uOff - 0.006, yBot - 0.012, botV], LIFTED_STEEL);
    }
    // 4 alternating red/blue slalom gate flags, orange piste safety fence, snow cannon & après-ski benches
    for (let g = 0; g < 4; g++) {
      const frac = 0.2 + g * 0.2;
      const gv = slV0 + (slV1 - slV0) * frac;
      const gy = ridgeH - (ridgeH - slopeBase) * frac;
      const gu = g % 2 === 0 ? slU0 + 0.14 : slU1 - 0.14;
      f.box(s, gu, gy, gv, 0.012, 0.1, 0.012, g % 2 === 0 ? SKI_RED : SKI_BLUE);
    }
    propRail(f, slU0 - 0.02, slV1 + 0.04, slU1, slV1 + 0.04, slopeBase, SAFETY_ORANGE, 0.028);
    f.cyl(s, slU0 - 0.08, slopeBase, d * 0.42, 0.026, 0.07, SAFETY_ORANGE, 6, 0.022);
    f.box(s, -w * 0.04, slopeBase + 0.04, d * 0.54, 0.12, 0.055, 0.018, timber);
    bench(f, pitU - 0.13, pitV, false, slopeBase);
    bench(f, pitU + 0.13, pitV, false, slopeBase);
  });
  farOnly(f, () => {
    f.box(f.b.m, botU, slopeBase + 0.36, botV, 0.16, 0.02, 0.04, LIFTED_STEEL);
  });
}

function buildThermalSpa(lot: Lot): void {
  const { f, hu, hv } = lot;
  const { active, winLit, boarded } = lotLighting(lot);
  const s = f.b.s;
  const m = MARGIN + 0.02;
  const w = hu - m;
  const d = hv - m;

  const cedar = weatherCol(lot, HINOKI_CEDAR);
  const slate = weatherCol(lot, BASALT_SLATE);
  const stone = weatherCol(lot, ALPINE_STONE);

  const deckY = groundPlaza(f, -w, -d, w, d, 0, {
    col: stone,
    curb: shade(stone, 0.85),
    planters: false,
    benches: false,
    lamps: false,
    lit: active,
  });

  // True L-shaped Hinoki Cedar pavilion wrapping cascading rock-garden pools
  const { topY, wingTopY, mainRect, wingRect } = lShapeBlock(
    f,
    -w * 0.86,
    -d * 0.84,
    w * 0.84,
    d * 0.16,
    deckY + 0.016,
    2,
    {
      wall: cedar,
      trim: stone,
      roof: slate,
      lit: winLit,
      boarded,
      clutter: false,
      bayW: 0.16,
      wingFrac: 0.56,
      flipU: false,
      flipV: false,
      seed: Math.round(lot.r(111) * 1000),
    }
  );
  pitchedRoof(f, mainRect[0], mainRect[1], mainRect[2], mainRect[3], topY + 0.016, 0.15, slate, {
    kind: 'hip',
    overhang: 0.032,
    trim: cedar,
  });
  pitchedRoof(f, wingRect[0], wingRect[1], wingRect[2], wingRect[3], wingTopY + 0.016, 0.11, slate, {
    kind: 'hip',
    overhang: 0.024,
    trim: cedar,
  });
  // Clerestory steam-vent cupola along main ridge
  f.box(s, (mainRect[0] + mainRect[2]) * 0.5, topY + 0.14, (mainRect[1] + mainRect[3]) * 0.5, 0.36, 0.045, 0.14, cedar);
  if (active) {
    f.face(f.b.e, (mainRect[0] + mainRect[2]) * 0.5, (mainRect[1] + mainRect[3]) * 0.5 + 0.072, 0, 1, -0.14, 0.14, topY + 0.15, topY + 0.178, WARM_GLOW, 2.62, 0.002);
  }

  // Two Horizontally Disjoint Cascading Thermal Rock Pools (+v soaking garden)
  const poolBase = deckY + 0.018;
  // Upper soaking pool (left) + open cedar soaking gazebo corner
  f.rbox(s, -w * 0.72, d * 0.24, -w * 0.04, d * 0.76, poolBase, 0.055, stone);
  f.rbox(active ? f.b.e : s, -w * 0.64, d * 0.31, -w * 0.12, d * 0.69, poolBase + 0.058, 0.02, THERMAL_WATER, {
    top: shade(THERMAL_WATER, 1.1),
    e: active ? 3.38 : 0,
  });
  for (const [gu, gv] of [[-w * 0.7, d * 0.26], [-w * 0.44, d * 0.26], [-w * 0.7, d * 0.52], [-w * 0.44, d * 0.52]]) {
    f.cyl(s, gu, poolBase + 0.056, gv, 0.014, 0.14, cedar, 6);
  }
  pitchedRoof(f, -w * 0.74, d * 0.22, -w * 0.4, d * 0.56, poolBase + 0.196, 0.08, slate, { kind: 'hip', overhang: 0.02, trim: cedar });
  // Lower plunge pool (right)
  f.rbox(s, w * 0.06, d * 0.26, w * 0.66, d * 0.74, poolBase, 0.036, stone);
  f.rbox(active ? f.b.e : s, w * 0.14, d * 0.33, w * 0.58, d * 0.67, poolBase + 0.038, 0.02, THERMAL_WATER, {
    top: shade(THERMAL_WATER, 1.1),
    e: active ? 3.38 : 0,
  });

  // Sculpted pine + seasonal Japanese maple & warm stone lanterns
  f.tree(w * 0.74, d * 0.04, 0.28, 0.6, true, deckY);
  f.tree(-w * 0.84, d * 0.14, 0.24, 0.35, false, deckY);
  lampPost(f, -w * 0.82, d * 0.8, deckY, 0.085, active);
  lampPost(f, w * 0.82, d * 0.8, deckY, 0.085, active);

  detail(f, () => {
    // Granite boulders, dual steam plumes, stepping stones, privacy screens & toro lanterns at BOTH pools
    paint(f, -w * 0.12, d * 0.78, w * 0.2, d * 0.88, deckY + 0.015, P.limestone[1]);
    f.cyl(s, -w * 0.74, poolBase + 0.03, d * 0.66, 0.085, 0.08, stone, 7, 0.05);
    f.cyl(s, w * 0.01, poolBase + 0.04, d * 0.5, 0.07, 0.075, shade(stone, 0.9), 7, 0.045);
    if (active) {
      plume(f, -w * 0.3, poolBase + 0.1, d * 0.56, 0.042, 3, STEAM_TINT);
      plume(f, w * 0.36, poolBase + 0.08, d * 0.5, 0.038, 3, STEAM_TINT);
      f.box(f.b.e, w * 0.7, poolBase + 0.045, d * 0.68, 0.032, 0.035, 0.032, WARM_LANTERN, { e: 2.7 });
      f.box(f.b.e, -w * 0.76, poolBase + 0.045, d * 0.44, 0.03, 0.032, 0.03, WARM_LANTERN, { e: 2.7 });
    }
    f.box(s, w * 0.78, poolBase, d * 0.34, 0.022, 0.14, 0.34, cedar);
    f.box(s, w * 0.7, poolBase + 0.03, d * 0.68, 0.055, 0.025, 0.055, stone);
    f.box(s, -w * 0.76, poolBase + 0.03, d * 0.44, 0.05, 0.022, 0.05, stone);
    yardShrub(
      f,
      -w * 0.8,
      d * 0.34,
      deckY,
      0.044,
      lot.season === 'Autumn' ? AUTUMN_CRIMSON : lot.season === 'Spring' ? CHERRY_PINK : SHRUB_GREEN
    );
  });
}

function buildHilltopObservatory(lot: Lot): void {
  const { f, hu, hv } = lot;
  const { active, winLit, boarded } = lotLighting(lot);
  const s = f.b.s;
  const m = MARGIN + 0.02;
  const w = hu - m;
  const d = hv - m;

  const wall = weatherCol(lot, P.limestone[1]);
  const slate = weatherCol(lot, BASALT_SLATE);
  const domeSilver = weatherCol(lot, OBS_DOME);

  const deckY = groundPlaza(f, -w, -d, w, d, 0, {
    col: P.limestone[2],
    curb: slate,
    lamps: false,
    benches: false,
    lit: active,
  });

  // Left astronomy hall crowned with copper planetarium domeOnDrum
  const htop = windowedBlock(
    f,
    -w * 0.84,
    -d * 0.62,
    -w * 0.1,
    d * 0.44,
    deckY + 0.016,
    2,
    {
      wall,
      trim: slate,
      roof: P.copper,
      lit: winLit,
      boarded,
      parapet: false,
      clutter: false,
      bayW: 0.15,
    },
    Math.round(lot.r(121) * 1000)
  );
  roofEdge(f, -w * 0.84, -d * 0.62, -w * 0.1, d * 0.44, htop + 0.016, 0.022, slate);
  domeOnDrum(f, -w * 0.47, -d * 0.1, htop + 0.018, 0.18, 0.065, wall, P.copper, true, winLit);

  // Main pillared Observatory Rotunda (+u) — dark-sky friendly gentle wash so slit & red bollards shine
  const obsU = w * 0.36;
  const obsV = -d * 0.04;
  const drumBase = deckY + 0.018;
  floodWash(lot, FLOOD_WASH_E, (bat) => {
    f.cyl(bat, obsU, drumBase, obsV, 0.35, 0.036, slate, 14);
    f.cyl(bat, obsU, drumBase + 0.036, obsV, 0.32, 0.32, wall, 14);
    f.cyl(bat, obsU, drumBase + 0.356, obsV, 0.355, 0.028, slate, 14);
    f.dome(bat, obsU, drumBase + 0.39, obsV, 0.31, domeSilver, 14, 5, 1.05);
  });

  // Recessed shutter slit + cheek-plates + cool indigo slit glow + true 40°-angled brass telescope barrel
  f.box(s, obsU, drumBase + 0.46, obsV + 0.17, 0.085, 0.15, 0.18, slate);
  f.box(s, obsU - 0.052, drumBase + 0.46, obsV + 0.21, 0.016, 0.14, 0.11, LIFTED_STEEL);
  f.box(s, obsU + 0.052, drumBase + 0.46, obsV + 0.21, 0.016, 0.14, 0.11, LIFTED_STEEL);
  for (let step = 0; step < 4; step++) {
    const sy = drumBase + 0.51 + step * 0.038;
    const sv = obsV + 0.21 + step * 0.046;
    const rr = 0.036 - step * 0.002;
    f.cyl(f.b.m, obsU, sy, sv, rr, 0.048, OBS_BRASS, 8, rr - 0.002);
  }
  f.cyl(f.b.g, obsU, drumBase + 0.65, obsV + 0.35, 0.024, 0.015, EXPO_GLASS, 8);
  if (active) {
    f.face(f.b.e, obsU, obsV + 0.264, 0, 1, -0.028, 0.028, drumBase + 0.43, drumBase + 0.56, SLIT_BLUE, 3.35, 0.002);
    beacon(f, obsU, obsV, drumBase + 0.72, 0.04);
    // Low dark-sky ruby pathway bollards
    f.box(f.b.e, -w * 0.2, deckY + 0.04, d * 0.72, 0.022, 0.032, 0.022, RED_DARKSKY, { e: 3.35 });
    f.box(f.b.e, w * 0.5, deckY + 0.04, d * 0.72, 0.022, 0.032, 0.022, RED_DARKSKY, { e: 3.35 });
  }
  lampPost(f, -w * 0.65, d * 0.68, deckY, 0.085, active);
  f.tree(-w * 0.76, -d * 0.78, 0.28, 0.5, true, deckY);

  detail(f, () => {
    // 10 engaged rotunda pilasters, meridian dome ribs, catwalk gallery posts, star-compass armillary sundial & benches
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2;
      f.box(s, obsU + Math.cos(a) * 0.325, drumBase + 0.036, obsV + Math.sin(a) * 0.325, 0.022, 0.32, 0.022, P.limestone[2]);
      f.box(f.b.m, obsU + Math.cos(a) * 0.348, drumBase + 0.384, obsV + Math.sin(a) * 0.348, 0.008, 0.032, 0.008, LIFTED_STEEL);
    }
    paint(f, -0.32, d * 0.5, 0.08, d * 0.8, deckY + 0.015, P.limestone[2]);
    f.cyl(s, -0.12, deckY + 0.024, d * 0.65, 0.028, 0.055, slate, 8);
    f.cyl(f.b.m, -0.12, deckY + 0.085, d * 0.65, 0.045, 0.012, OBS_BRASS, 10, 0.045);
    for (const tu of [-w * 0.44, w * 0.14]) {
      f.cyl(f.b.m, tu, deckY + 0.02, d * 0.64, 0.008, 0.05, LIFTED_STEEL, 5);
      f.cyl(f.b.m, tu, deckY + 0.072, d * 0.64, 0.012, 0.042, OBS_BRASS, 6);
    }
    bench(f, -w * 0.54, d * 0.72, true, deckY + 0.016);
    bench(f, w * 0.28, d * 0.72, true, deckY + 0.016);
    propRail(f, -w * 0.6, d * 0.56, w * 0.76, d * 0.84, deckY + 0.016, slate, 0.025);
    signBoard(f, 0.12, d * 0.64, 0, 1, -0.09, 0.09, deckY + 0.04, deckY + 0.1, slate, domeSilver, 4, 0.004);
    propLadder(f, obsU + 0.33, obsV, 1, 0, drumBase + 0.036, drumBase + 0.36, LIFTED_STEEL);
  });
}

function buildBroadcastTower(lot: Lot): void {
  const { f, hu, hv } = lot;
  const { active, winLit, boarded } = lotLighting(lot);
  const s = f.b.s;
  const m = MARGIN + 0.015;
  const w = hu - m;
  const d = hv - m;

  const concrete = weatherCol(lot, P.concrete[2]);
  const steel = weatherCol(lot, rgb('#9aa5b0'));

  const deckY = groundPlaza(f, -w, -d, w, d, 0, {
    col: P.concrete[1],
    curb: concrete,
    lamps: false,
    benches: false,
    lit: active,
  });

  // Chamfered 2-tier broadcast studio podium
  const studioTop = chamferedBlock(
    f,
    -w * 0.76,
    -d * 0.76,
    w * 0.76,
    d * 0.76,
    deckY + 0.016,
    1,
    0.08,
    {
      wall: concrete,
      trim: steel,
      roof: P.flatRoof[0],
      lit: winLit,
      boarded,
      office: true,
      parapet: false,
      clutter: false,
      bayW: 0.15,
    },
    Math.round(lot.r(131) * 1000)
  );
  roofEdge(f, -w * 0.7, -d * 0.7, w * 0.7, d * 0.7, studioTop + 0.016, 0.02, steel);

  // Tapered concrete shaft + splayed buttress ribs (washed with FLOOD_CROWN_E)
  const shaftBase = studioTop + 0.018;
  floodWash(lot, FLOOD_CROWN_E, (bat) => {
    f.cyl(bat, 0, shaftBase, 0, 0.09, 0.54, concrete, 8, 0.048);
    for (const [du, dv] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) {
      f.box(bat, du * 0.095, shaftBase, dv * 0.095, 0.032, 0.16, 0.032, concrete);
    }
    // Cantilevered transmitter pod
    f.cyl(bat, 0, shaftBase + 0.5, 0, 0.06, 0.045, steel, 10, 0.15);
    f.cyl(bat, 0, shaftBase + 0.545, 0, 0.155, 0.085, steel, 10, 0.135);
  });

  // Steady pure-hue broadcast cyan glass pod band (3.52 when active; f.b.g when dark!)
  if (active) {
    f.cyl(f.b.e, 0, shaftBase + 0.568, 0, 0.158, 0.036, BROADCAST_CYAN, 10, 0.158, undefined, 3.52);
    // Warm studio entry canopy glow
    f.face(f.b.e, 0, d * 0.765, 0, 1, -w * 0.36, w * 0.36, deckY + 0.03, deckY + 0.052, WARM_GLOW, 2.66, 0.004);
  } else {
    f.cyl(f.b.g, 0, shaftBase + 0.568, 0, 0.158, 0.036, EXPO_GLASS, 10, 0.158);
  }

  // Red-and-white banded antenna spire + mid & tip aviation beacons
  const spireBase = shaftBase + 0.63;
  f.cyl(f.b.s, 0, spireBase, 0, 0.03, 0.18, SPIRE_RED, 6, 0.02);
  f.cyl(f.b.s, 0, spireBase + 0.18, 0, 0.02, 0.16, SPIRE_WHITE, 6, 0.012);
  f.cyl(f.b.s, 0, spireBase + 0.34, 0, 0.012, 0.12, SPIRE_RED, 6, 0.006);

  if (active) {
    beacon(f, 0, 0, spireBase + 0.18, 0.015);
    beacon(f, 0, 0, spireBase + 0.46, 0.025);
  }
  lampPost(f, -w * 0.78, d * 0.78, deckY, 0.085, active);

  detail(f, () => {
    // Diagonal steel struts supporting transmitter pod + mid-shaft cellular antenna panels + OB van uplink dish
    for (const [du, dv] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) {
      f.cyl(f.b.m, du * 0.08, shaftBase + 0.46, dv * 0.08, 0.012, 0.06, STEEL_CHARCOAL, 6);
      f.cyl(s, du * 0.15, shaftBase + 0.57, dv * 0.15, 0.028, 0.03, EXPO_SILVER, 8);
      f.box(f.b.m, du * 0.066, shaftBase + 0.3, dv * 0.066, du === 0 ? 0.03 : 0.012, 0.085, dv === 0 ? 0.03 : 0.012, STEEL_CHARCOAL);
    }
    f.cyl(s, -w * 0.48, shaftBase, -d * 0.48, 0.055, 0.035, EXPO_SILVER, 8, 0.015);
    f.box(s, w * 0.42, deckY + 0.024, d * 0.74, 0.11, 0.045, 0.065, VAN_WHITE);
    f.cyl(f.b.m, w * 0.42, deckY + 0.072, d * 0.74, 0.024, 0.016, EXPO_SILVER, 8, 0.008);
    propLadder(f, 0.08, 0, 1, 0, shaftBase, shaftBase + 0.5, steel);
    propRail(f, -w * 0.72, -d * 0.72, w * 0.72, d * 0.72, deckY + 0.016, steel, 0.02);
    propVent(f, w * 0.45, -d * 0.45, shaftBase, steel);
  });
}

function buildEmbassy(lot: Lot): void {
  const { f, hu, hv } = lot;
  const { active, winLit, boarded } = lotLighting(lot);
  const s = f.b.s;
  const m = MARGIN + 0.02;
  const w = hu - m;
  const d = hv - m;

  const marble = weatherCol(lot, P.marble[0]);
  const trim = weatherCol(lot, GOLD_TRIM);
  const copper = weatherCol(lot, P.copper);
  const slate = weatherCol(lot, BASALT_SLATE);

  const deckY = groundPlaza(f, -w, -d, w, d, 0, {
    col: P.limestone[2],
    curb: marble,
    planters: false,
    benches: false,
    fountain: false, // placed visibly in open courtyard below instead of buried inside building!
    lamps: false,
    lit: active,
  });

  // Grand U-shaped Marble Chancery framing diplomatic courtyard
  const { topY, wingTopY, courtRect } = uShapeCourtyardBlock(
    f,
    -w * 0.82,
    -d * 0.78,
    w * 0.82,
    d * 0.34,
    deckY + 0.016,
    3,
    {
      wall: marble,
      trim,
      roof: copper,
      lit: winLit,
      boarded,
      office: true,
      parapet: false,
      clutter: false,
      bayW: 0.16,
      piers: true,
      wingDepthFrac: 0.58,
      wingFloors: 2,
      seed: Math.round(lot.r(141) * 1000),
    }
  );

  // Classical portico + pediment & flanking slate mansards with soft ceremonial flood wash
  floodWash(lot, FLOOD_WASH_E, () => {
    portico(f, -0.26, 0.26, courtRect[1] + 0.12, 0.12, deckY + 0.016, FLOOR_H * 1.9, 6, marble, true, copper);
  });
  mansard(f, -w * 0.82, -d * 0.1, -w * 0.32, d * 0.34, wingTopY + 0.008, 0.068, slate, winLit, 141);
  mansard(f, w * 0.32, -d * 0.1, w * 0.82, d * 0.34, wingTopY + 0.008, 0.068, slate, winLit, 142);

  // Grand colonnaded copper domeOnDrum on main Chancery roof (crown flood-washed at night)
  floodWash(lot, FLOOD_CROWN_E, () => {
    domeOnDrum(f, 0, -d * 0.44, topY + 0.018, 0.22, 0.1, marble, copper, true, winLit);
  });

  // Visible open-air courtyard fountain + washed gate piers & warm pier globes + multi-nation 4-flag row
  fountain(f, 0, d * 0.58, 0.12, deckY + 0.008, active, true);
  floodWash(lot, FLOOD_WASH_E, (bat) => {
    f.box(bat, -w * 0.84, deckY + 0.016, d * 0.52, 0.055, 0.11, 0.46, marble);
    f.box(bat, w * 0.84, deckY + 0.016, d * 0.52, 0.055, 0.11, 0.46, marble);
  });
  for (const pu of [-w * 0.84, w * 0.84]) {
    f.box(active ? f.b.e : s, pu, deckY + 0.128, d * 0.72, 0.032, 0.032, 0.032, active ? WARM_LANTERN : marble, active ? { e: 2.72 } : {});
  }
  f.tree(-w * 0.84, -d * 0.72, 0.22, 0.5, true, deckY);
  f.tree(w * 0.84, -d * 0.72, 0.22, 0.5, true, deckY);

  const flagCols = [FLAG_BLUE, FLAG_RED, GOLD_TRIM, FLAG_GREEN];
  for (let i = 0; i < 4; i++) {
    const fu = -w * 0.58 + (i / 3) * (w * 1.16);
    flagPole(f, fu, d * 0.78, deckY + 0.016, 0.28, flagCols[i]);
  }

  if (active) floodlights(lot, f, hu, hv, deckY, 4);
  for (const [lu, lv] of [[-w * 0.76, d * 0.74], [w * 0.76, d * 0.74], [-w * 0.76, d * 0.38], [w * 0.76, d * 0.38]]) {
    lampPost(f, lu, lv, deckY, 0.095, active);
  }

  detail(f, () => {
    // Ceremonial motorcade drive + diplomatic sedans + perimeter wrought-iron fence + hedges + gold finials
    paint(f, -w * 0.62, d * 0.42, w * 0.62, d * 0.76, deckY + 0.014, MOTORCADE_PAVE);
    f.box(s, -w * 0.4, deckY + 0.02, d * 0.62, 0.14, 0.036, 0.072, SEDAN_NAVY, { top: shade(SEDAN_NAVY, 1.1) });
    f.box(s, w * 0.4, deckY + 0.02, d * 0.62, 0.14, 0.036, 0.072, SEDAN_NAVY, { top: shade(SEDAN_NAVY, 1.1) });
    propRail(f, -w * 0.84, d * 0.32, w * 0.84, d * 0.82, deckY + 0.016, LIFTED_STEEL, 0.026);
    f.box(f.b.m, 0, deckY + 0.12, d * 0.82, 0.36, 0.012, 0.012, GOLD_TRIM);
    planterBox(f, -w * 0.24, d * 0.44, deckY, 0.14, 0.07, marble);
    planterBox(f, w * 0.24, d * 0.44, deckY, 0.14, 0.07, marble);
  });
}

function buildConventionCenter(lot: Lot): void {
  const { f, hu, hv } = lot;
  const { active, winLit, boarded } = lotLighting(lot);
  const m = MARGIN + 0.02;
  const w = hu - m;
  const d = hv - m;

  const wall = weatherCol(lot, EXPO_SILVER);
  const steel = weatherCol(lot, LIFTED_STEEL);

  const deckY = groundPlaza(f, -w, -d, w, d, 0, {
    col: P.limestone[2],
    curb: steel,
    planters: false,
    benches: false,
    lamps: false,
    lit: active,
  });

  // 2F Glazed Curtain-Wall Exhibition Podium + rear mechanical bar
  const bu0 = -w * 0.88;
  const bu1 = w * 0.88;
  const bv0 = -d * 0.74;
  const bv1 = d * 0.44;
  const hallTop = windowedBlock(
    f,
    bu0,
    bv0,
    bu1,
    bv1,
    deckY + 0.016,
    2,
    {
      wall,
      trim: steel,
      roof: P.flatRoof[0],
      win: EXPO_GLASS,
      lit: winLit,
      boarded,
      office: true,
      parapet: false,
      clutter: false,
      bayW: 0.18,
    },
    Math.round(lot.r(151) * 1000)
  );
  roofEdge(f, bu0, bv0, bu1, bv1, hallTop + 0.016, 0.024, steel);

  // 3 Parallel TRUE Curved Glass-and-Steel Barrel Vaults: soft twilight sheen (e: 2.12, NO chalk-white glare!),
  // unwashed dark charcoal steel ribs + ridge purlins + warm amber end-lunette arches!
  const vaultBase = hallTop + 0.02;
  const baySpan = (bu1 - bu0 - 0.12) / 3;
  for (let b = 0; b < 3; b++) {
    const vu0 = bu0 + 0.06 + b * baySpan + 0.02;
    const vu1 = bu0 + 0.06 + (b + 1) * baySpan - 0.02;
    const midU = (vu0 + vu1) * 0.5;
    const halfSpan = (vu1 - vu0) * 0.42;
    f.barrelV(f.b.g, vu0, vu1, bv0 + 0.04, bv1 - 0.04, vaultBase, 0.19, EXPO_GLASS, 12, active ? 2.12 : 0, EXPO_LUNETTE_DIM);
    // Dark unwashed charcoal steel arch ribs + ridge beam
    for (let r = 0; r < 5; r++) {
      const rv = bv0 + 0.07 + (r / 4) * (bv1 - bv0 - 0.14);
      barrelRibV(f, f.b.m, vu0, vu1, rv - 0.016, rv + 0.016, vaultBase, 0.19, STEEL_CHARCOAL, 12, 0.01, -0.002);
    }
    f.box(f.b.m, midU, vaultBase + 0.195, (bv0 + bv1) * 0.5, 0.024, 0.014, bv1 - bv0 - 0.08, STEEL_CHARCOAL);
    if (active) {
      archFace(f, f.b.e, midU, bv1 - 0.04, 0, 1, 0, halfSpan, vaultBase + 0.014, vaultBase + 0.168, EXPO_LUNETTE, 2.66, 0.006, 8);
      archFace(f, f.b.e, midU, bv0 + 0.04, 0, -1, 0, halfSpan, vaultBase + 0.014, vaultBase + 0.168, EXPO_LUNETTE, 2.66, 0.006, 8);
      f.box(f.b.e, midU, vaultBase + 0.184, (bv0 + bv1) * 0.5, 0.018, 0.008, bv1 - bv0 - 0.12, WARM_GLOW, { e: 2.48 });
    }
  }

  // Sweeping cantilevered entrance canopy (+v) with V-strut steel columns, subtle sky glass (2.14) & warm soffit
  f.box(f.b.m, 0, deckY + 0.016 + FLOOR_H * 0.92, bv1 + 0.12, 0.98, 0.036, 0.24, STEEL_CHARCOAL);
  f.box(f.b.g, 0, deckY + 0.016 + FLOOR_H * 0.92 + 0.038, bv1 + 0.12, 0.9, 0.018, 0.2, EXPO_GLASS, { e: active ? 2.14 : 0 });
  for (const vu of [-0.36, 0.36]) {
    f.cyl(f.b.m, vu, deckY + 0.016, bv1 + 0.18, 0.016, FLOOR_H * 0.92, STEEL_CHARCOAL, 6);
  }
  if (lot.season === 'Winter') {
    emitHolidayGarland(f, -0.36, deckY + FLOOR_H * 0.9, bv1 + 0.2, 0.36, deckY + FLOOR_H * 0.9, bv1 + 0.2, 0.025, active, 153, 7);
  }
  if (active) {
    f.face(f.b.e, 0, bv1 + 0.242, 0, 1, -0.44, 0.44, deckY + FLOOR_H * 0.94, deckY + FLOOR_H * 0.94 + 0.02, EXPO_SOFFIT_WARM, 2.68, 0.002);
    floodlights(lot, f, hu, hv, deckY, 4);
  }

  const bannerCols = [EXPO_BANNER_RED, EXPO_BANNER_BLUE, EXPO_BANNER_GOLD, EXPO_BANNER_TEAL];
  for (let i = 0; i < 4; i++) {
    const fu = -0.62 + (i / 3) * 1.24;
    flagPole(f, fu, d * 0.82, deckY + 0.016, 0.3, bannerCols[i]);
  }
  f.tree(-w * 0.86, d * 0.64, 0.24, 0.35, false, deckY);
  f.tree(-w * 0.86, -d * 0.68, 0.24, 0.35, false, deckY);
  for (const [lu, lv] of [[-w * 0.82, d * 0.78], [w * 0.82, d * 0.78], [-w * 0.35, d * 0.78], [w * 0.35, d * 0.78]]) {
    lampPost(f, lu, lv, deckY, 0.095, active);
  }

  detail(f, () => {
    // Patterned plaza paving, 2 landscaped bench islands, shuttle drop-off lane, rear delivery lorry & fascia sign
    paint(f, -w * 0.42, bv1 + 0.26, w * 0.42, d * 0.74, deckY + 0.014, BASALT_SLATE);
    paint(f, w * 0.46, bv1 + 0.16, w * 0.88, d * 0.84, deckY + 0.014, BAY_ASPHALT);
    stripes(f, w * 0.48, w * 0.86, bv1 + 0.18, d * 0.82, deckY + 0.02, 2, 0.016, EXPO_SILVER);
    lorry(f, w * 0.68, d * 0.7, deckY + 0.02, true, EXPO_SILVER, EXPO_BANNER_BLUE);
    lorry(f, -w * 0.48, bv0 - 0.12, deckY + 0.016, true, EXPO_SILVER, STEEL_CHARCOAL);
    planterBox(f, -w * 0.68, d * 0.62, deckY, 0.18, 0.08, steel);
    planterBox(f, -w * 0.46, d * 0.62, deckY, 0.18, 0.08, steel);
    bench(f, -w * 0.56, d * 0.74, true, deckY + 0.016);
    bench(f, -w * 0.24, d * 0.74, true, deckY + 0.016);
    yardShrub(f, -w * 0.68, d * 0.72, deckY, 0.04, SHRUB_GREEN);
    propBollards(f, [[-0.4, d * 0.76], [-0.2, d * 0.76], [0.2, d * 0.76], [0.4, d * 0.76]], deckY, steel);
    signBoard(f, 0, bv1 + 0.242, 0, 1, -0.22, 0.22, deckY + FLOOR_H * 0.99, deckY + FLOOR_H * 1.12, STEEL_CHARCOAL, EXPO_SILVER, 4, 0.004);
    propVent(f, bu0 + 0.12, bv0 + 0.1, vaultBase, steel);
  });
}

export const ALPINE_EXPO_BUILDERS: Record<AlpineExpoStructureType, (lot: Lot) => void> = {
  ski_resort: keepColours(buildSkiResort),
  thermal_spa: keepColours(buildThermalSpa),
  hilltop_observatory: keepColours(buildHilltopObservatory),
  broadcast_tower: keepColours(buildBroadcastTower),
  embassy: keepColours(buildEmbassy),
  convention_center: keepColours(buildConventionCenter),
};
