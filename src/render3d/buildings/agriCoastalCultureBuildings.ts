/**
 * Countryside Agriculture, Age III Late-Game, Coastal Defense & Everyday Culture 3D builders (11 structures):
 *   - vineyard (1x1)
 *   - orchard (1x1)
 *   - fishery_cannery (1x1)
 *   - vertical_farm (2x2)
 *   - desalination_plant (2x2)
 *   - tidal_surge_barrier (1x1)
 *   - fusion_reactor (3x3)
 *   - cinema (1x1)
 *   - aquatics_center (2x2)
 *   - public_bathhouse (1x1, distinct architecture across Ages I, II & III)
 *   - botanical_conservatory (2x2)
 *
 * Upgraded per Art Director 1/2/3 reviews:
 *   - `keepColours` protection on Victorian white iron, fusion white/copper/cyan, travertine, stucco
 *   - Cruciform ribbed Kew Crystal Palace `botanical_conservatory`, curved wave-arch `aquatics_center`,
 *     3-tier hyperbolic cooling towers & 12 copper D-coils on `fusion_reactor`, asymmetric twin-tower `vertical_farm`
 *   - Strict `active = lit > 0 && !abandoned && !damaged && !scorched` guard + valid shader emissive bands
 */
import {
  FLOOR_H,
  MARGIN,
  P,
  Lot,
  barrelRibU,
  barrelRibV,
  beacon,
  bench,
  brazier,
  cargoCrates,
  chamferedBlock,
  chimneyStack,
  cornerTurret,
  detail,
  domeOnDrum,
  farOnly,
  fence,
  flagPole,
  fountain,
  gambrelRoof,
  groundPlaza,
  keepColours,
  lampPost,
  lawn,
  lShapeBlock,
  mansard,
  mooringBollard,
  pick,
  pitchedRoof,
  portico,
  rgb,
  roofDeck,
  shade,
  smokePuffs,
  stripedAwning,
  timberPiling,
  waterTank,
  weatherCol,
  windowedBlock,
} from './kit.ts';
import { paint, panels, parasol, planterBox, ringBand, roofEdge, signBoard, smallBoat, stripes } from './civicKit.ts';
import { archFace } from './heroKit.ts';
import { lorry, plume, propBarrel, propBollards, propCart, propHoop, propLadder, propPallet, propRail, propStripes, propTractor, propValve, propVent, roofStrips, wallDoor, wallDownpipe, wallRef, wallWindow, yardShrub } from './industrial.ts';
import { FLOOD_CROWN_E, floodWash, floodlights } from './landmarks.ts';
import { emitHolidayGarland } from './seasonProps.ts';

export type AgriCoastalCultureStructureType =
  | 'vineyard'
  | 'orchard'
  | 'fishery_cannery'
  | 'vertical_farm'
  | 'desalination_plant'
  | 'tidal_surge_barrier'
  | 'fusion_reactor'
  | 'cinema'
  | 'aquatics_center'
  | 'public_bathhouse'
  | 'botanical_conservatory';

const VINE_GREEN = rgb('#52853e');
const VINE_SPRING = rgb('#64a048');
const VINE_AUTUMN = rgb('#b86832');
const VINE_AUTUMN_GOLD = rgb('#d49a38');
const VINE_WINTER = rgb('#6e5a44');
const GRAPE_PURPLE = rgb('#804c8e');
const ORCHARD_LEAF = rgb('#5c9240');
const ORCHARD_CROWN_HI = rgb('#689e46');
const SPRING_BLOSSOM = rgb('#f5c8d8');
const AUTUMN_RUSSET = rgb('#c86428');
const PUMPKIN_ORANGE = rgb('#e67a28');
const CANNERY_BLUE = rgb('#5c82a3');
const WHARF_ZINC = rgb('#657586');
const HYDRO_GLASS = rgb('#8ec4e0');
const POOL_THERMAL = rgb('#1c8fa8');
const POOL_OLYMPIC = rgb('#1688b8');
const FUSION_CYAN = rgb('#00b8e6');
const FUSION_COPPER = rgb('#c77e48');
const FUSION_WHITE = rgb('#eaedf0');
const FUSION_TITANIUM = rgb('#9ca8b4');
const MARQUEE_RED = rgb('#c9383e');
const MARQUEE_GOLD = rgb('#f5cc4c');
const GATE_STEEL = rgb('#627284');
const PIER_TOP = rgb('#a47e55');
const LIFTED_STEEL = rgb('#687480');
const STEEL_CHARCOAL = rgb('#424d5a');
const CEDAR_WARM = rgb('#b58555');
const PV_BLUE = rgb('#406699');
const IRON_WHITE = rgb('#f0eee6');
const MED_WHITE = rgb('#f0f1ee');
const EXPO_LUNETTE = rgb('#cfe0e2');
const BASALT_SLATE = rgb('#5c6570');
const VINE_STONE = rgb('#ebd9b8');
const VINE_LAWN = rgb('#789352');
const VINE_LAWN_SPRING = rgb('#6a9648');
const VINE_LAWN_AUTUMN = rgb('#9e8848');
const VINE_LAWN_WINTER = rgb('#708064');
const VINE_OAK = rgb('#9e7246');
const VINE_PAVE = rgb('#cfc4ae');
const FRUIT_RED = rgb('#df5444');
const FRUIT_ORANGE = rgb('#ef8a42');
const FRUIT_BLOSSOM = rgb('#f5d8de');
const ORCHARD_PAVE = rgb('#bda985');
const ORCHARD_TRACTOR = rgb('#c73a2e');
const WARM_WORKLIGHT = rgb('#ffd898');
const TEAL_GROW = rgb('#2cc8a8');
const VIOLET_GROW = rgb('#8c4ce0');
const ASPHALT_DARK = rgb('#585e66');
const STEEL_DESAL = rgb('#9aa6b2');
const AQUA_DESAL = rgb('#3ab8d0');
const CLARIFIER_WATER = rgb('#4cb2cc');
const TANK_WHITE = rgb('#edf0f2');
const SIGHT_AQUA = rgb('#26c4e6');
const AQUA_TRANSOM = rgb('#d4f0ff');
const SAFETY_YELLOW = rgb('#ebb93a');
const BEACON_RED = rgb('#e03830');
const BEACON_GREEN = rgb('#28d868');
const PISTON_STEEL = rgb('#bcc6d0');
const BOULDER_DARK = rgb('#8e8a82');
const BOULDER_LIGHT = rgb('#a6a198');
const CABIN_GLASS = rgb('#76b2d0');
const PLASMA_DARK = rgb('#2e4c5c');
const CRYO_POOL_E = rgb('#1694c4');
const STEAM_TINT = rgb('#eef6fa');
const WARM_SOFFIT = rgb('#ffe09a');
const POSTER_LIT = rgb('#ffd08a');
const POSTER_DIM = rgb('#3d84c4');
const POOL_LUNETTE_LIT = rgb('#46c6ea');
const DECK_STEEL = rgb('#cdd6de');
const SUN_CORAL = rgb('#e05a44');
const SUN_BLUE = rgb('#3888c4');
const SUN_GOLD = rgb('#ebb83c');
const WARM_LANTERN = rgb('#ffcb78');
const BATH_DECK_STONE = rgb('#d6cbb8');
const SHRUB_GREEN = rgb('#4f8f3a');
const IRON_SAGE = rgb('#4e6b62');
const GLASS_SAGE = rgb('#8bc4be');
const GREENHOUSE_CANOPY = rgb('#3e863a');
const PARTERRE_PAVE = rgb('#dcd2bc');
const FLORAL_PINK = rgb('#e8788c');
const FLORAL_GOLD = rgb('#f2cc52');
const AMETHYST_GLOW = rgb('#ffe2a0');
const FLOOD_SUBTLE_E = 0.05;

function lotLighting(lot: Lot): { active: boolean; winLit: number; boarded: boolean } {
  const boarded = lot.abandoned || lot.damaged || lot.scorched;
  const active = lot.lit > 0 && !boarded;
  return { active, winLit: active ? lot.lit : 0, boarded };
}

function buildVineyard(lot: Lot): void {
  const { f, hu, hv, season } = lot;
  const { active, winLit, boarded } = lotLighting(lot);
  const s = f.b.s;
  const m = MARGIN + 0.015;
  const w = hu - m;
  const d = hv - m;

  const stone = weatherCol(lot, VINE_STONE);
  const roof = weatherCol(lot, P.terracotta);
  const oak = weatherCol(lot, VINE_OAK);
  const lawnCol =
    season === 'Spring'
      ? VINE_LAWN_SPRING
      : season === 'Autumn'
        ? VINE_LAWN_AUTUMN
        : season === 'Winter'
          ? VINE_LAWN_WINTER
          : VINE_LAWN;
  const vineRowCol =
    season === 'Spring'
      ? VINE_SPRING
      : season === 'Autumn'
        ? VINE_AUTUMN
        : season === 'Winter'
          ? VINE_WINTER
          : VINE_GREEN;

  lawn(f, -w, -d, w, d, weatherCol(lot, lawnCol), 0);
  // Tuscan villa cottage + slender square corner bell/drying tower
  const cotTop = windowedBlock(
    f,
    -w * 0.8,
    -d * 0.78,
    -w * 0.1,
    -d * 0.18,
    0.016,
    1,
    { wall: stone, trim: P.limestone[1], roof, lit: winLit, boarded, clutter: false, bayW: 0.15 },
    Math.round(lot.r(201) * 1000)
  );
  pitchedRoof(f, -w * 0.8, -d * 0.78, -w * 0.1, -d * 0.18, cotTop + 0.016, 0.1, roof, { kind: 'gable', overhang: 0.016, gableWall: stone });

  const twTop = windowedBlock(
    f,
    -w * 0.82,
    -d * 0.8,
    -w * 0.5,
    -d * 0.48,
    cotTop + 0.02,
    1,
    { wall: shade(stone, 0.96), trim: P.limestone[1], roof, lit: winLit, boarded, clutter: false, bayW: 0.14 },
    Math.round(lot.r(202) * 1000)
  );
  pitchedRoof(f, -w * 0.82, -d * 0.8, -w * 0.5, -d * 0.48, twTop + 0.016, 0.075, roof, { kind: 'hip', overhang: 0.012 });

  // Dry-stone perimeter wall + slim Tuscan cypress trees
  f.box(s, 0, 0.016, -d * 0.9, w * 1.8, 0.045, 0.035, P.limestone[1]);
  f.tree(-w * 0.84, d * 0.12, 0.2, 0.6, true, 0);
  f.tree(-w * 0.02, -d * 0.76, 0.22, 0.4, true, 0);

  // 4 post-and-wire grapevine rows with seasonal foilage & autumn/summer fruit clusters
  for (let row = 0; row < 4; row++) {
    const ru = 0.05 + row * 0.095;
    const rowTone = season === 'Autumn' && row % 2 === 1 ? VINE_AUTUMN_GOLD : vineRowCol;
    f.box(s, ru, 0.024, 0.08, 0.042, 0.062, d * 1.38, rowTone, { top: shade(rowTone, 1.1) });
    if (season !== 'Winter') {
      f.box(s, ru, 0.046, -0.05 + (row % 2) * 0.16, 0.05, 0.024, 0.055, GRAPE_PURPLE);
    }
  }

  if (season === 'Winter') {
    emitHolidayGarland(f, -w * 0.76, cotTop + 0.01, -d * 0.17, -w * 0.14, cotTop + 0.01, -d * 0.17, 0.025, active, 203, 5);
  }
  lampPost(f, -w * 0.1, d * 0.16, 0.016, 0.085, active);
  lampPost(f, w * 0.42, d * 0.8, 0.016, 0.085, active);
  if (active) {
    // Warm pergola tasting lantern + belfry arch slit so 1x1 vineyard reads warmly at night
    f.box(f.b.e, -w * 0.44, 0.102, d * 0.06, 0.024, 0.022, 0.024, WARM_LANTERN, { e: 2.66 });
    f.face(f.b.e, -w * 0.66, -d * 0.478, 0, 1, -0.032, 0.032, cotTop + 0.05, cotTop + 0.11, WARM_SOFFIT, 2.62, 0.003);
  }

  detail(f, () => {
    paint(f, -w * 0.78, -d * 0.12, -w * 0.08, d * 0.42, 0.015, VINE_PAVE);
    // Timber pergola posts + beams + oak barrels + harvest cart + grapevine end-posts
    for (const [pu, pv] of [[-w * 0.72, -d * 0.08], [-w * 0.16, -d * 0.08], [-w * 0.72, d * 0.2], [-w * 0.16, d * 0.2]]) {
      f.box(s, pu, 0.016, pv, 0.02, 0.105, 0.02, oak);
    }
    f.box(s, -w * 0.44, 0.12, d * 0.06, w * 0.62, 0.014, 0.34, oak);
    for (let row = 0; row < 4; row++) {
      const ru = 0.05 + row * 0.095;
      f.cyl(s, ru, 0.016, -d * 0.62, 0.008, 0.075, oak, 5);
      f.cyl(s, ru, 0.016, d * 0.78, 0.008, 0.075, oak, 5);
    }
    propBarrel(f, -w * 0.64, d * 0.16, 0.018, oak, 1);
    propBarrel(f, -w * 0.5, d * 0.16, 0.018, oak, 1);
    propCart(f, -w * 0.36, d * 0.66, 0.018, oak, GRAPE_PURPLE);
  });
}

function buildOrchard(lot: Lot): void {
  const { f, hu, hv, era, season } = lot;
  const { active, winLit, boarded } = lotLighting(lot);
  const s = f.b.s;
  const m = MARGIN + 0.015;
  const w = hu - m;
  const d = hv - m;

  const barnWall = weatherCol(lot, P.bricks[1]);
  const barnRoof = weatherCol(lot, P.terracottaDark);
  const fruitCol = pick([FRUIT_RED, FRUIT_ORANGE, FRUIT_BLOSSOM], lot.r(212));
  const crownMain =
    season === 'Spring'
      ? SPRING_BLOSSOM
      : season === 'Autumn'
        ? AUTUMN_RUSSET
        : season === 'Winter'
          ? VINE_LAWN_WINTER
          : ORCHARD_LEAF;
  const crownSub =
    season === 'Spring'
      ? FRUIT_BLOSSOM
      : season === 'Autumn'
        ? VINE_AUTUMN_GOLD
        : ORCHARD_CROWN_HI;

  lawn(f, -w, -d, w, d, weatherCol(lot, season === 'Autumn' ? VINE_LAWN_AUTUMN : P.lawn), 0);

  // Classic red cider barn with Dutch-colonial gambrelRoof + ridge cupola + water tank
  const shedTop = windowedBlock(
    f,
    w * 0.14,
    -d * 0.8,
    w * 0.8,
    -d * 0.22,
    0.016,
    1,
    { wall: barnWall, trim: IRON_WHITE, roof: barnRoof, lit: winLit, boarded, clutter: false, bayW: 0.16 },
    Math.round(lot.r(211) * 1000)
  );
  const ridgeY = gambrelRoof(f, w * 0.14, -d * 0.8, w * 0.8, -d * 0.22, shedTop + 0.016, 0.12, barnRoof, barnWall, 0.014);
  f.box(s, w * 0.47, ridgeY, -d * 0.51, 0.055, 0.04, 0.055, IRON_WHITE);
  waterTank(f, -w * 0.78, -d * 0.78, 0.016, 0.75);

  // 7 varied multi-lobed fruit trees (single outer detail() closure!)
  const coords: Array<[number, number]> = [
    [-w * 0.58, -d * 0.44],
    [-w * 0.14, -d * 0.56],
    [-w * 0.6, -d * 0.02],
    [-w * 0.14, -d * 0.04],
    [-w * 0.58, d * 0.48],
    [-w * 0.12, d * 0.48],
    [w * 0.52, d * 0.46],
  ];
  const treeDims: Array<[number, number]> = [];
  for (let i = 0; i < coords.length; i++) {
    const [tu, tv] = coords[i];
    const hVar = 0.055 + lot.r(214 + i) * 0.025;
    const rVar = (season === 'Winter' ? 0.054 : 0.07) + lot.r(224 + i) * 0.02;
    treeDims.push([hVar, rVar]);
    f.cyl(s, tu, 0.016, tv, 0.016, hVar, CEDAR_WARM, 6);
    f.dome(s, tu, hVar + 0.01, tv, rVar, crownMain, 8, 4, 1.0);
  }

  if (season === 'Winter') {
    emitHolidayGarland(f, w * 0.16, shedTop + 0.01, -d * 0.21, w * 0.78, shedTop + 0.01, -d * 0.21, 0.02, active, 215, 5);
  }
  lampPost(f, w * 0.08, -d * 0.16, 0.014, 0.08, active);
  lampPost(f, -w * 0.74, d * 0.72, 0.014, 0.08, active);
  if (active) {
    // Barn gable lantern + cider-stand warm hanging bulb
    f.box(f.b.e, w * 0.28, 0.115, -d * 0.12, 0.024, 0.024, 0.024, WARM_LANTERN, { e: 2.66 });
    f.face(f.b.e, w * 0.62, -d * 0.216, 0, 1, -0.05, 0.05, shedTop - 0.02, shedTop + 0.012, WARM_SOFFIT, 2.64, 0.003);
  }

  detail(f, () => {
    for (let i = 0; i < coords.length; i++) {
      const [tu, tv] = coords[i];
      const [hVar, rVar] = treeDims[i];
      f.dome(s, tu + 0.026, hVar + 0.028, tv - 0.018, rVar * 0.68, crownSub, 6, 3, 0.95);
      if (season !== 'Winter') {
        f.box(s, tu + 0.032, hVar + rVar * 0.65, tv + 0.022, 0.02, 0.02, 0.02, fruitCol);
        f.box(s, tu - 0.028, hVar + rVar * 0.55, tv - 0.02, 0.018, 0.018, 0.018, fruitCol);
      }
    }
    fence(f, -w * 0.92, -d * 0.92, w * 0.92, d * 0.88, 0.032, IRON_WHITE, 0.24, 0.014);
    paint(f, w * 0.16, -d * 0.18, w * 0.72, d * 0.16, 0.006, ORCHARD_PAVE);
    // Cider roadside counter + striped awning beside barn
    f.box(s, w * 0.28, 0.016, -d * 0.14, 0.18, 0.055, 0.075, CEDAR_WARM);
    stripedAwning(f, 0, w * 0.16, w * 0.44, -d * 0.21, 0.14, 0.075, IRON_WHITE, MARQUEE_RED);
    propPallet(f, w * 0.24, d * 0.12, 0.016, fruitCol, 1);
    if (season === 'Autumn') {
      f.dome(s, w * 0.42, 0.016, d * 0.14, 0.028, PUMPKIN_ORANGE, 6, 3, 0.78);
      f.dome(s, w * 0.47, 0.016, d * 0.12, 0.022, PUMPKIN_ORANGE, 6, 3, 0.78);
    }
    if (era >= 3) {
      propTractor(f, w * 0.62, d * 0.06, 0.016, false, ORCHARD_TRACTOR);
    } else {
      propCart(f, w * 0.62, d * 0.06, 0.016, CEDAR_WARM, fruitCol);
    }
    signBoard(f, w * 0.6, -d * 0.21, 0, 1, -0.09, 0.09, shedTop - 0.04, shedTop, IRON_WHITE, barnWall, 5, 0.004);
  });
}

function buildFisheryCannery(lot: Lot): void {
  const { f, hu, hv, era } = lot;
  const { active, winLit, boarded } = lotLighting(lot);
  const s = f.b.s;
  const m = MARGIN + 0.015;
  const w = hu - m;
  const d = hv - m;

  const isLegacy = era < 3;
  const wall = weatherCol(lot, isLegacy ? CEDAR_WARM : CANNERY_BLUE);
  const timber = weatherCol(lot, PIER_TOP);
  const zinc = weatherCol(lot, isLegacy ? P.terracottaDark : WHARF_ZINC);

  const deckY = groundPlaza(f, -w, -d, w, d, 0, {
    col: timber,
    curb: shade(timber, 0.78),
    lamps: false,
    benches: false,
    lit: active,
  });

  // 2-bay L-shaped stepped cannery hall + lower packing wing + lit clerestory roof monitor
  const { topY, wingTopY, mainRect, wingRect } = lShapeBlock(
    f,
    -w * 0.8,
    -d * 0.76,
    w * 0.62,
    d * 0.34,
    deckY + 0.016,
    2,
    {
      wall,
      trim: IRON_WHITE,
      roof: zinc,
      lit: winLit,
      boarded,
      clutter: false,
      bayW: 0.16,
      wingFrac: 0.55,
      flipU: false,
      flipV: false,
      seed: Math.round(lot.r(221) * 1000),
    }
  );
  const rTop = pitchedRoof(f, mainRect[0], mainRect[1], mainRect[2], mainRect[3], topY + 0.016, 0.1, zinc, { kind: 'gable', overhang: 0.016, gableWall: wall });
  // Clerestory ridge ventilator monitor with warm lit clerestory glass
  const clU = (mainRect[0] + mainRect[2]) * 0.5;
  const clV = (mainRect[1] + mainRect[3]) * 0.5;
  f.box(s, clU, rTop - 0.004, clV, 0.28, 0.036, 0.08, IRON_WHITE);
  if (active) {
    f.face(f.b.e, clU, clV + 0.042, 0, 1, -0.11, 0.11, rTop + 0.004, rTop + 0.024, WARM_WORKLIGHT, 2.58, 0.002);
    f.face(f.b.e, clU, clV - 0.042, 0, -1, -0.11, 0.11, rTop + 0.004, rTop + 0.024, WARM_WORKLIGHT, 2.58, 0.002);
  }
  pitchedRoof(f, wingRect[0], wingRect[1], wingRect[2], wingRect[3], wingTopY + 0.016, 0.06, zinc, { kind: 'hip', overhang: 0.012 });

  // Projecting wharf packing canopy (+v)
  f.box(s, (wingRect[0] + wingRect[2]) * 0.5, deckY + 0.016 + FLOOR_H * 0.88, wingRect[3] + 0.055, (wingRect[2] - wingRect[0]) * 0.78, 0.018, 0.11, zinc);

  // Vertical brine/oil silo + brick smoke chimney
  f.cyl(s, w * 0.74, deckY + 0.016, -d * 0.52, 0.072, 0.24, FUSION_TITANIUM, 10, 0.072, shade(FUSION_TITANIUM, 1.1));
  chimneyStack(f, mainRect[0] + 0.12, mainRect[1] + 0.12, topY + 0.06, 0.16, P.bricks[0], 0.042, active);

  // Loading apron worklight, hanging crane floodlight & trawler nav lights
  if (active) {
    f.face(f.b.e, (wingRect[0] + wingRect[2]) * 0.5, wingRect[3] + 0.01, 0, 1, -0.07, 0.07, deckY + 0.14, deckY + 0.162, WARM_WORKLIGHT, 2.72, 0.003);
    f.box(f.b.e, w * 0.44, deckY + 0.175, d * 0.36, 0.022, 0.02, 0.022, WARM_WORKLIGHT, { e: 2.82 });
    f.box(f.b.e, -w * 0.52, deckY + 0.058, d * 0.61, 0.016, 0.016, 0.016, BEACON_RED, { e: 3.45 });
    f.box(f.b.e, -w * 0.36, deckY + 0.058, d * 0.61, 0.016, 0.016, 0.016, BEACON_GREEN, { e: 3.45 });
  }
  lampPost(f, w * 0.62, d * 0.62, deckY, 0.09, active);
  lampPost(f, -w * 0.78, d * 0.64, deckY, 0.09, active);

  detail(f, () => {
    stripes(f, -w * 0.85, w * 0.85, -d * 0.85, d * 0.85, deckY + 0.008, 6, 0.008, shade(timber, 0.82));
    roofStrips(f, mainRect[0], mainRect[2], mainRect[3], topY + 0.02, clV, rTop, 5, shade(zinc, 1.12));
    // Wharf edge timber pilings & bronze mooring bollards
    for (const pu of [-w * 0.84, -0.08, w * 0.84]) {
      timberPiling(f, pu, d * 0.88, deckY + 0.04, 0, 0.022, timber);
    }
    for (const bu of [-w * 0.72, -0.14, w * 0.76]) {
      mooringBollard(f, bu, d * 0.8, deckY + 0.012, 0.9);
    }
    // Moored trawler along front-left wharf slip + cabin + jib hoist + hook + barrels + cargo crates
    smallBoat(f, -w * 0.44, d * 0.64, deckY + 0.008, 0.26, 0.085, 1, 'cruiser');
    f.box(s, -w * 0.44, deckY + 0.045, d * 0.64, 0.075, 0.042, 0.068, IRON_WHITE);
    f.cyl(f.b.m, w * 0.62, deckY + 0.016, d * 0.36, 0.015, 0.2, LIFTED_STEEL, 6);
    f.box(f.b.m, w * 0.52, deckY + 0.19, d * 0.36, 0.18, 0.014, 0.014, LIFTED_STEEL);
    f.cyl(f.b.m, w * 0.44, deckY + 0.11, d * 0.36, 0.005, 0.075, LIFTED_STEEL, 5);
    propBarrel(f, 0.06, d * 0.56, deckY + 0.016, CANNERY_BLUE, 1);
    propBarrel(f, 0.14, d * 0.56, deckY + 0.016, timber, 1);
    propPallet(f, 0.3, d * 0.56, deckY + 0.016, timber, 1);
    cargoCrates(f, 0.46, d * 0.58, deckY + 0.016, 223, { count: 3, scale: 0.95, barrels: true });
    signBoard(f, clU, mainRect[3] + 0.006, 0, 1, -0.1, 0.1, topY - 0.05, topY - 0.01, wall, IRON_WHITE, 6, 0.004);
  });
}

function buildVerticalFarm(lot: Lot): void {
  const { f, hu, hv, season } = lot;
  const { active } = lotLighting(lot);
  const s = f.b.s;
  const m = MARGIN + 0.02;
  const w = hu - m;
  const d = hv - m;

  const frameCol = weatherCol(lot, MED_WHITE);

  const deckY = groundPlaza(f, -w, -d, w, d, 0, {
    col: P.limestone[2],
    curb: frameCol,
    planters: false,
    benches: false,
    lamps: false,
    lit: active,
  });

  // Twin Asymmetric Hydroponic Sky-Towers joined by central spine & glazed skybridge
  const buildHydroStack = (u0: number, v0: number, u1: number, v1: number, tiers: number): number => {
    let curY = deckY + 0.016;
    const fH = FLOOR_H * 1.02;
    for (let i = 0; i < tiers; i++) {
      const sh = i * 0.026;
      const a0 = u0 + sh, a1 = u1 - sh, b0 = v0 + sh, b1 = v1 - sh;
      const cu = (a0 + a1) * 0.5;
      const cv = (b0 + b1) * 0.5;
      const spanU = a1 - a0;
      const spanV = b1 - b0;
      // Lush hydroponic crop slab inside lower glass + cantilevered living-wall ledge on alternating tiers
      f.rbox(s, a0 + 0.034, b0 + 0.034, a1 - 0.034, b1 - 0.034, curY, 0.038, i % 2 === 0 ? VINE_GREEN : ORCHARD_LEAF);
      f.rbox(f.b.g, a0, b0, a1, b1, curY + 0.04, fH - 0.04, HYDRO_GLASS, { e: active ? 2.08 : 0 });
      f.rbox(s, a0 - 0.008, b0 - 0.008, a1 + 0.008, b1 + 0.008, curY + fH, 0.022, frameCol);
      if (i % 2 === 1 && i < tiers - 1) {
        f.box(s, cu, curY + 0.018, b1 + 0.018, spanU * 0.62, 0.024, 0.032, ORCHARD_LEAF);
      }
      // Horticulturally crisp steady grow-light shelf strips on all 4 curtain faces (3.44)
      if (active) {
        const gCol = i % 2 === 0 ? TEAL_GROW : VIOLET_GROW;
        f.face(f.b.e, cu, b1 + 0.004, 0, 1, -spanU * 0.36, spanU * 0.36, curY + 0.05, curY + 0.072, gCol, 3.44, 0.003);
        f.face(f.b.e, cu, b0 - 0.004, 0, -1, -spanU * 0.36, spanU * 0.36, curY + 0.05, curY + 0.072, gCol, 3.44, 0.003);
        f.face(f.b.e, a1 + 0.004, cv, 1, 0, -spanV * 0.36, spanV * 0.36, curY + 0.05, curY + 0.072, gCol, 3.44, 0.003);
        f.face(f.b.e, a0 - 0.004, cv, -1, 0, -spanV * 0.36, spanV * 0.36, curY + 0.05, curY + 0.072, gCol, 3.44, 0.003);
      }
      curY += fH + 0.038;
    }
    return curY;
  };

  const tallTop = buildHydroStack(-w * 0.86, -d * 0.72, -w * 0.04, d * 0.42, 6);
  const shortTop = buildHydroStack(w * 0.08, -d * 0.64, w * 0.84, d * 0.38, 4);

  // Connecting atrium spine + glazed upper skybridge linking both towers at tier 3
  f.box(s, 0.02, deckY + 0.016, -d * 0.14, 0.18, FLOOR_H * 4.8, 0.24, frameCol);
  const skyY = deckY + 0.016 + (FLOOR_H * 1.02 + 0.038) * 2.4;
  f.box(s, 0.02, skyY, d * 0.1, 0.22, 0.02, 0.12, frameCol);
  f.box(f.b.g, 0.02, skyY + 0.02, d * 0.1, 0.2, 0.072, 0.1, HYDRO_GLASS, { e: active ? 2.12 : 0 });
  f.box(s, 0.02, skyY + 0.092, d * 0.1, 0.22, 0.018, 0.12, frameCol);

  // Tall rooftop greenhouse barrel vault with unblown 2.16 glass + dark structural ribs
  const ghU0 = -w * 0.68, ghU1 = -w * 0.22;
  f.barrelU(f.b.g, ghU0, ghU1, -d * 0.44, d * 0.18, tallTop + 0.016, 0.12, HYDRO_GLASS, 10, active ? 2.16 : 0, IRON_WHITE);
  for (const ru of [ghU0 + 0.02, (ghU0 + ghU1) * 0.5 - 0.01, ghU1 - 0.04]) {
    barrelRibU(f, s, ru, ru + 0.022, -d * 0.44, d * 0.18, tallTop + 0.016, 0.12, STEEL_CHARCOAL, 10, 0.006, -0.002);
  }

  // Right tower sky-garden roofDeck + photovoltaic canopy + twin vertical-axis wind turbines
  roofDeck(f, w * 0.18, -d * 0.5, w * 0.74, d * 0.24, shortTop + 0.016, 231, { lit: active ? 1 : 0, boarded: !active });
  panels(f, w * 0.22, -d * 0.44, w * 0.7, -d * 0.2, shortTop + 0.045, 2, PV_BLUE, 0.2);
  for (const tu of [w * 0.28, w * 0.64]) {
    f.cyl(f.b.m, tu, shortTop + 0.045, d * 0.06, 0.01, 0.11, frameCol, 6);
    f.cyl(s, tu, shortTop + 0.095, d * 0.06, 0.038, 0.055, TEAL_GROW, 6);
  }

  f.tree(-w * 0.84, d * 0.54, 0.24, 0.35, false, deckY);
  f.tree(w * 0.84, d * 0.54, 0.24, 0.65, false, deckY);
  if (season === 'Winter') {
    emitHolidayGarland(f, -w * 0.62, deckY + 0.08, d * 0.66, -w * 0.3, deckY + 0.08, d * 0.66, 0.018, active, 233, 5);
  }
  for (const [lu, lv] of [[-w * 0.8, d * 0.78], [0, d * 0.78], [w * 0.8, d * 0.78]]) {
    lampPost(f, lu, lv, deckY, 0.09, active);
  }

  detail(f, () => {
    // Dark vertical glass mullions along front/side curtain walls
    for (const mu of [-w * 0.65, -w * 0.45, -w * 0.25, w * 0.26, w * 0.46, w * 0.66]) {
      f.box(f.b.m, mu, deckY + 0.04, d * 0.38, 0.01, FLOOR_H * 3.8, 0.01, STEEL_CHARCOAL);
    }
    // Produce dispatch van, expanded farmers' kiosk w/ striped awning, twin parasols, benches & nutrient tanks
    paint(f, w * 0.14, d * 0.52, w * 0.82, d * 0.84, deckY + 0.008, ASPHALT_DARK);
    lorry(f, w * 0.48, d * 0.68, deckY + 0.016, true, frameCol, VINE_GREEN);
    f.box(s, -w * 0.48, deckY + 0.016, d * 0.66, 0.18, 0.055, 0.1, CEDAR_WARM);
    stripedAwning(f, 0, -w * 0.57, -w * 0.39, d * 0.71, deckY + 0.072, 0.045, IRON_WHITE, VINE_GREEN);
    parasol(f, -w * 0.32, d * 0.68, deckY + 0.016, VINE_GREEN);
    parasol(f, -w * 0.64, d * 0.54, deckY + 0.016, TEAL_GROW);
    bench(f, -w * 0.34, d * 0.78, true, deckY + 0.016);
    bench(f, -w * 0.6, d * 0.78, true, deckY + 0.016);
    propPallet(f, -w * 0.66, d * 0.68, deckY + 0.016, ORCHARD_LEAF, 1);
    f.cyl(s, 0.02, deckY + 0.016, -d * 0.78, 0.075, 0.16, frameCol, 8);
    propHoop(f, 0.02, -d * 0.78, deckY + 0.08, 0.078, 0.03, VINE_GREEN);
    propValve(f, 0.1, -d * 0.72, deckY + 0.02);
    yardShrub(f, -w * 0.14, d * 0.74, deckY, 0.045, ORCHARD_LEAF);
  });
}

function buildDesalinationPlant(lot: Lot): void {
  const { f, hu, hv } = lot;
  const { active, winLit, boarded } = lotLighting(lot);
  const s = f.b.s;
  const m = MARGIN + 0.02;
  const w = hu - m;
  const d = hv - m;

  const concrete = weatherCol(lot, P.concrete[2]);
  const steel = weatherCol(lot, STEEL_DESAL);
  const aqua = AQUA_DESAL;

  const deckY = groundPlaza(f, -w, -d, w, d, 0, {
    col: P.concrete[1],
    curb: concrete,
    lamps: false,
    benches: false,
    lit: active,
  });

  // Reverse Osmosis membrane hall (back left) with 3 sawtooth skylights (calm 2.22 skylight glow)
  const hallTop = windowedBlock(
    f,
    -w * 0.86,
    -d * 0.82,
    w * 0.35,
    -d * 0.04,
    deckY + 0.016,
    2,
    { wall: concrete, trim: aqua, roof: P.flatRoof[0], lit: winLit, boarded, parapet: false, clutter: false, bayW: 0.18 },
    Math.round(lot.r(241) * 1000)
  );
  ringBand(f, -w * 0.86, -d * 0.82, w * 0.35, -d * 0.04, deckY + 0.016 + FLOOR_H * 1.15, 0.032, 0.01, aqua);
  roofEdge(f, -w * 0.86, -d * 0.82, w * 0.35, -d * 0.04, hallTop + 0.016, 0.022, steel);
  for (let i = 0; i < 3; i++) {
    const mu0 = -w * 0.78 + i * 0.34;
    f.prismU(s, mu0, mu0 + 0.26, -d * 0.68, -d * 0.18, hallTop + 0.018, 0.06, steel, concrete);
    f.face(f.b.g, mu0 + 0.13, -d * 0.178, 0, 1, -0.1, 0.1, hallTop + 0.028, hallTop + 0.066, HYDRO_GLASS, active ? 2.22 : 0, 0.002);
  }

  // Secondary Brine-Recovery Tank (rear right)
  const brU = w * 0.68;
  const brV = -d * 0.64;
  f.cyl(s, brU, deckY + 0.018, brV, 0.15, 0.26, steel, 12, 0.15, shade(steel, 1.08));

  // Open circular Clarifier Basin (front left) + Tall Domed Freshwater Tank (front right)
  const clrU = -w * 0.44;
  const clrV = d * 0.44;
  f.cyl(s, clrU, deckY + 0.018, clrV, 0.28, 0.06, concrete, 16);
  f.cyl(active ? f.b.e : s, clrU, deckY + 0.08, clrV, 0.24, 0.018, CLARIFIER_WATER, 16, 0.24, undefined, active ? 3.38 : 0);

  const tkU = w * 0.5;
  const tkV = d * 0.38;
  floodWash(lot, FLOOD_SUBTLE_E, (bat) => {
    f.cyl(bat, tkU, deckY + 0.018, tkV, 0.24, 0.24, TANK_WHITE, 14, 0.24, aqua);
    f.dome(bat, tkU, deckY + 0.274, tkV, 0.23, steel, 14, 4, 0.38);
  });
  if (active) {
    f.box(f.b.e, tkU, deckY + 0.37, tkV, 0.032, 0.024, 0.032, SIGHT_AQUA, { e: 3.48 });
    // Illuminated vertical aqua sight-glass gauge on tank +v side
    f.face(f.b.e, tkU, tkV + 0.244, 0, 1, -0.016, 0.016, deckY + 0.04, deckY + 0.22, SIGHT_AQUA, 3.38, 0.002);
    f.face(f.b.e, -w * 0.25, -d * 0.036, 0, 1, -0.14, 0.14, deckY + 0.16, deckY + 0.184, AQUA_TRANSOM, 2.68, 0.002);
  }

  // 3-pipe overhead gantry manifold linking RO hall, brine tank & storage tank
  for (let p = 0; p < 3; p++) {
    f.hcylV(f.b.m, -d * 0.45, d * 0.35, w * (0.62 + p * 0.055), deckY + 0.12 + (p % 2) * 0.028, 0.026, p === 1 ? steel : aqua, 8);
  }
  f.hcylU(f.b.m, clrU, tkU, 0.06, deckY + 0.12, 0.032, aqua, 8);
  f.hcylU(f.b.m, w * 0.34, brU, brV, deckY + 0.15, 0.028, aqua, 8);

  for (const [lu, lv] of [[-w * 0.84, d * 0.8], [w * 0.84, d * 0.8], [-w * 0.84, -d * 0.8], [w * 0.84, -d * 0.8]]) {
    lampPost(f, lu, lv, deckY, 0.09, active);
  }

  detail(f, () => {
    // Rotating scraper bridge across clarifier basin + clarifier safety handrail + tank hoops/ladder + valves + lorry
    f.cyl(s, clrU, deckY + 0.098, clrV, 0.036, 0.04, steel, 8);
    f.box(f.b.m, clrU, deckY + 0.12, clrV, 0.46, 0.02, 0.045, steel);
    propRail(f, clrU - 0.25, clrV - 0.25, clrU + 0.25, clrV + 0.25, deckY + 0.078, steel, 0.022);
    propHoop(f, tkU, tkV, deckY + 0.12, 0.244, 0.025, aqua);
    propHoop(f, brU, brV, deckY + 0.14, 0.154, 0.022, aqua);
    propLadder(f, tkU + 0.245, tkV, 1, 0, deckY + 0.018, deckY + 0.26, steel);
    propValve(f, w * 0.66, -d * 0.12, deckY + 0.15);
    propStripes(f, -w * 0.25, -d * 0.036, 0, 1, -0.16, 0.16, deckY + 0.016, deckY + 0.042, 0.004);
    lorry(f, 0.08, d * 0.7, deckY + 0.016, true, TANK_WHITE, aqua);
    propBollards(f, [[w * 0.48, -d * 0.16], [w * 0.8, -d * 0.16]], deckY, steel);
    propVent(f, w * 0.16, -d * 0.64, hallTop + 0.018, steel);
  });
}

function buildTidalSurgeBarrier(lot: Lot): void {
  const { f, hu, hv } = lot;
  const { active } = lotLighting(lot);
  const s = f.b.s;
  const m = MARGIN + 0.015;
  const w = hu - m;
  const d = hv - m;

  const concrete = weatherCol(lot, P.concrete[2]);
  const gateSteel = weatherCol(lot, GATE_STEEL);
  const safetyYellow = weatherCol(lot, SAFETY_YELLOW);

  // Stepped seawall sill foundation
  f.rbox(s, -w, -d * 0.56, w, d * 0.56, 0, 0.14, concrete, { top: shade(concrete, 0.92) });
  // Tapered twin concrete monolith piers + subtle architectural wash + curved hydraulic winch hoods
  for (const pu of [-w * 0.66, w * 0.66]) {
    floodWash(lot, FLOOD_SUBTLE_E, (bat) => {
      f.box(bat, pu, 0.156, 0, 0.14, 0.28, 0.28, concrete);
    });
    f.barrelV(s, pu - 0.08, pu + 0.08, -0.14, 0.14, 0.44, 0.06, gateSteel, 8);
    f.box(s, pu, 0.415, 0, 0.162, 0.022, 0.295, safetyYellow);
  }
  // Hydrological Control Cabin atop right monolith pier + tide-gauge mast on left pier
  f.box(s, w * 0.66, 0.455, 0, 0.13, 0.075, 0.14, concrete);
  f.box(f.b.g, w * 0.66, 0.47, 0, 0.136, 0.042, 0.146, CABIN_GLASS, { e: active ? 2.55 : 0 });
  f.box(s, w * 0.66, 0.525, 0, 0.142, 0.016, 0.155, safetyYellow);
  f.cyl(f.b.m, -w * 0.66, 0.44, -0.06, 0.01, 0.18, LIFTED_STEEL, 6);

  // Ribbed vertical-stiffener floodgate leaf + overhead gantry beam
  f.box(s, 0, 0.156, 0, w * 1.06, 0.17, 0.085, gateSteel);
  f.box(s, 0, 0.438, 0, w * 1.24, 0.042, 0.095, gateSteel);

  if (active) {
    // Double-sided under-gantry lights + port-red / starboard-green coastal beacons + strobes
    f.face(f.b.e, 0, 0.05, 0, 1, -w * 0.42, w * 0.42, 0.41, 0.434, AMETHYST_GLOW, 2.76, 0.002);
    f.face(f.b.e, 0, -0.05, 0, -1, -w * 0.42, w * 0.42, 0.41, 0.434, AMETHYST_GLOW, 2.76, 0.002);
    f.box(f.b.e, -w * 0.66, 0.34, 0.15, 0.026, 0.026, 0.026, BEACON_RED, { e: 3.62 });
    f.box(f.b.e, w * 0.66, 0.34, 0.15, 0.026, 0.026, 0.026, BEACON_GREEN, { e: 3.62 });
    f.face(f.b.e, w * 0.66, 0.144, 0, 1, -0.04, 0.04, 0.2, 0.28, SIGHT_AQUA, 3.35, 0.004);
    beacon(f, -w * 0.66, -0.06, 0.62, 0.03);
    beacon(f, w * 0.66, 0, 0.545, 0.03);
  }

  detail(f, () => {
    // Hydraulic lift piston rams, gate ribs, safety rails, fender timber pilings, depth stripes & boulders
    for (const pu of [-w * 0.54, w * 0.54]) {
      f.cyl(f.b.m, pu, 0.31, 0, 0.018, 0.14, PISTON_STEEL, 8);
    }
    for (let i = -2; i <= 2; i++) {
      f.box(s, i * 0.075, 0.156, 0.048, 0.018, 0.17, 0.024, shade(gateSteel, 0.85));
    }
    for (const fu of [-w * 0.82, w * 0.82]) {
      timberPiling(f, fu, d * 0.44, 0.22, 0, 0.022, PIER_TOP);
      timberPiling(f, fu, -d * 0.44, 0.22, 0, 0.022, PIER_TOP);
    }
    propRail(f, -w * 0.62, -0.04, w * 0.54, 0.04, 0.48, safetyYellow, 0.024);
    propLadder(f, -w * 0.74, 0, -1, 0, 0.156, 0.42, safetyYellow);
    propStripes(f, -w * 0.66, 0.142, 0, 1, -0.06, 0.06, 0.156, 0.21, 0.004);
    propStripes(f, w * 0.66, 0.142, 0, 1, -0.06, 0.06, 0.156, 0.21, 0.004);
    for (let k = -3; k <= 3; k++) {
      const hB = 0.04 + ((k + 4) % 3) * 0.018;
      f.cyl(s, k * 0.1, 0, d * 0.6, 0.048, hB, k % 2 === 0 ? BOULDER_DARK : BOULDER_LIGHT, 6, 0.024);
      f.cyl(s, k * 0.1, 0, -d * 0.6, 0.048, hB, k % 2 === 0 ? BOULDER_LIGHT : BOULDER_DARK, 6, 0.024);
    }
  });
}

function buildFusionReactor(lot: Lot): void {
  const { f, hu, hv } = lot;
  const { active, winLit, boarded } = lotLighting(lot);
  const s = f.b.s;
  const m = MARGIN + 0.025;
  const w = hu - m;
  const d = hv - m;

  const white = weatherCol(lot, FUSION_WHITE);
  const titanium = weatherCol(lot, FUSION_TITANIUM);
  const copper = weatherCol(lot, FUSION_COPPER);

  const deckY = groundPlaza(f, -w, -d, w, d, 0, {
    col: P.concrete[2],
    curb: titanium,
    lamps: false,
    benches: false,
    lit: active,
  });

  // Central Tokamak Cathedral: subtle wash on white plinth & dome cap; FLOOD_CROWN_E focused on copper D-coils & titanium crown
  const drumBase = deckY + 0.018;
  floodWash(lot, FLOOD_SUBTLE_E, (bat) => {
    f.cyl(bat, 0, drumBase, 0, w * 0.56, 0.14, white, 16);
    f.cyl(bat, 0, drumBase + 0.158, 0, w * 0.48, 0.22, titanium, 16);
    f.dome(bat, 0, drumBase + 0.396, 0, w * 0.4, white, 16, 5, 0.72);
  });
  floodWash(lot, FLOOD_CROWN_E, (bat) => {
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      f.box(bat, Math.cos(a) * w * 0.45, drumBase + 0.158, Math.sin(a) * d * 0.45, 0.08, 0.31, 0.08, copper);
      f.box(bat, Math.cos(a) * w * 0.34, drumBase + 0.45, Math.sin(a) * d * 0.34, 0.07, 0.08, 0.07, shade(copper, 1.08));
    }
    f.cyl(bat, 0, drumBase + 0.66, 0, 0.12, 0.06, titanium, 12);
  });

  // Steady glowing pure-hue Cherenkov/Plasma ring + apex cyan telemetry collar
  if (active) {
    f.cyl(f.b.e, 0, drumBase + 0.34, 0, w * 0.495, 0.052, FUSION_CYAN, 16, w * 0.495, undefined, 3.62);
    f.cyl(f.b.e, 0, drumBase + 0.675, 0, 0.125, 0.022, FUSION_CYAN, 12, 0.125, undefined, 3.55);
    beacon(f, 0, 0, drumBase + 0.72, 0.075);
  } else {
    f.cyl(f.b.g, 0, drumBase + 0.34, 0, w * 0.495, 0.052, PLASMA_DARK, 16);
  }

  // Twin 3-Tier Flared Hyperbolic Cryogenic Cooling Towers with gentle 0.05 wash (no white blowout)
  for (const cu of [-w * 0.7, w * 0.7]) {
    const cv = -d * 0.7;
    floodWash(lot, FLOOD_SUBTLE_E, (bat) => {
      f.cyl(bat, cu, drumBase, cv, 0.24, 0.14, white, 14, 0.165);
      f.cyl(bat, cu, drumBase + 0.14, cv, 0.165, 0.14, white, 14, 0.155);
      f.cyl(bat, cu, drumBase + 0.28, cv, 0.155, 0.12, white, 14, 0.195);
    });
    f.cyl(s, cu, drumBase + 0.4, cv, 0.2, 0.025, titanium, 14);
    if (active) {
      f.cyl(f.b.e, cu, drumBase + 0.37, cv, 0.17, 0.025, CRYO_POOL_E, 12, 0.17, undefined, 3.35);
      smokePuffs(f, cu, drumBase + 0.44, cv, 0.058, 3, STEAM_TINT, 6, 3);
    }
    f.hcylV(f.b.m, cv + 0.16, -d * 0.28, cu * 0.72, drumBase + 0.1, 0.036, copper, 8);
  }

  // Front Turbine & Power-Conditioning Hall
  const turbTop = chamferedBlock(
    f,
    -w * 0.56,
    d * 0.58,
    w * 0.36,
    d * 0.88,
    drumBase,
    2,
    0.06,
    { wall: white, trim: titanium, roof: P.flatRoof[0], win: HYDRO_GLASS, lit: winLit, boarded, office: true, clutter: false, bayW: 0.2 },
    Math.round(lot.r(261) * 1000)
  );
  panels(f, -w * 0.48, d * 0.64, w * 0.28, d * 0.82, turbTop + 0.018, 3, PV_BLUE, 0.18);

  if (active) floodlights(lot, f, hu, hv, deckY, 6);
  f.tree(-w * 0.86, d * 0.72, 0.28, 0.2, false, deckY);
  flagPole(f, -w * 0.7, d * 0.82, deckY + 0.016, 0.3, FUSION_CYAN);
  for (const [lu, lv] of [[-w * 0.86, d * 0.84], [-w * 0.25, d * 0.9], [w * 0.25, d * 0.9], [w * 0.86, d * 0.84], [-w * 0.86, -d * 0.86], [w * 0.86, -d * 0.86]]) {
    lampPost(f, lu, lv, deckY, 0.095, active);
  }

  detail(f, () => {
    // High-voltage Transformer Switchyard gantry + cooling-tower catwalk rails + ladders + cryo valves + van
    const tx = w * 0.66, tz = d * 0.7;
    f.box(s, tx, drumBase, tz, 0.28, 0.09, 0.2, titanium);
    f.cyl(s, tx - 0.08, drumBase + 0.09, tz, 0.022, 0.085, white, 8);
    f.cyl(s, tx + 0.08, drumBase + 0.09, tz, 0.022, 0.085, white, 8);
    f.cyl(f.b.m, tx - 0.14, drumBase + 0.09, tz, 0.01, 0.11, titanium, 6);
    f.cyl(f.b.m, tx + 0.14, drumBase + 0.09, tz, 0.01, 0.11, titanium, 6);
    f.box(f.b.m, tx, drumBase + 0.19, tz, 0.3, 0.014, 0.016, copper);
    propRail(f, tx - 0.2, tz - 0.14, tx + 0.2, tz + 0.14, drumBase, SAFETY_YELLOW, 0.024);
    propRail(f, -w * 0.7 - 0.22, -d * 0.7 - 0.22, -w * 0.7 + 0.22, -d * 0.7 + 0.22, drumBase + 0.425, titanium, 0.02);
    propLadder(f, -w * 0.7 + 0.24, -d * 0.7, 1, 0, drumBase, drumBase + 0.38, titanium);
    propValve(f, w * 0.52, -d * 0.44, drumBase + 0.14);
    f.box(s, -w * 0.74, deckY + 0.024, d * 0.52, 0.12, 0.042, 0.068, white);
  });
  farOnly(f, () => {
    f.box(s, w * 0.66, drumBase, d * 0.7, 0.28, 0.12, 0.2, titanium);
  });
}

function buildCinema(lot: Lot): void {
  const { f, hu, hv } = lot;
  const { active, winLit, boarded } = lotLighting(lot);
  const s = f.b.s;
  const m = MARGIN + 0.015;
  const w = hu - m;
  const d = hv - m;

  const wall = weatherCol(lot, P.bricks[0]);
  const gold = weatherCol(lot, MARQUEE_GOLD);

  const deckY = groundPlaza(f, -w, -d, w, d, 0, {
    col: P.limestone[1],
    curb: MARQUEE_RED,
    lamps: false,
    benches: false,
    lit: active,
  });

  // Art-Deco auditorium shell with fluted pilasters + taller rear stage/projector fly-loft
  const topY = windowedBlock(
    f,
    -w * 0.8,
    -d * 0.76,
    w * 0.8,
    d * 0.44,
    deckY + 0.016,
    2,
    { wall, trim: gold, roof: P.flatRoof[1], blind: [1, 2, 3], piers: true, lit: winLit, boarded, clutter: false, bayW: 0.16 },
    Math.round(lot.r(271) * 1000)
  );
  f.rbox(s, -w * 0.72, -d * 0.72, w * 0.72, -d * 0.22, topY + 0.018, 0.1, shade(wall, 0.92));

  // Stepped 3-tier Art-Deco ziggurat crown + radiating gold sunburst crown fins + blade sign [NEON BAND]
  floodWash(lot, FLOOD_CROWN_E, (bat) => {
    f.box(bat, 0, topY + 0.018, d * 0.36, 0.42, 0.075, 0.06, gold);
    for (const fu of [-0.14, -0.07, 0.07, 0.14]) {
      f.box(bat, fu, topY + 0.095, d * 0.36, 0.022, 0.068, 0.04, gold);
    }
  });
  f.box(s, 0, topY + 0.095, d * 0.36, 0.24, 0.075, 0.065, MARQUEE_RED);
  f.box(s, 0, topY + 0.172, d * 0.36, 0.11, 0.13, 0.08, MARQUEE_RED);

  const marqY = deckY + 0.016 + FLOOR_H * 0.94;
  f.box(s, 0, marqY, d * 0.56, w * 1.15, 0.072, 0.19, MARQUEE_RED, { top: shade(MARQUEE_RED, 0.85) });
  if (active) {
    // 1.08–1.25 true 7 Hz neon marquee & blade wrapping +v, +u, -u; steady warm booth, soffit & lightboxes!
    f.face(f.b.e, 0, d * 0.658, 0, 1, -w * 0.52, w * 0.52, marqY + 0.014, marqY + 0.058, MARQUEE_GOLD, 1.08, 0.004);
    f.face(f.b.e, w * 0.578, d * 0.56, 1, 0, -0.075, 0.075, marqY + 0.014, marqY + 0.058, MARQUEE_GOLD, 1.14, 0.004);
    f.face(f.b.e, -w * 0.578, d * 0.56, -1, 0, -0.075, 0.075, marqY + 0.014, marqY + 0.058, MARQUEE_GOLD, 1.14, 0.004);
    f.face(f.b.e, 0, d * 0.402, 0, 1, -0.038, 0.038, topY + 0.185, topY + 0.292, MARQUEE_GOLD, 1.25, 0.004);
    f.face(f.b.e, 0.042, d * 0.36, 1, 0, -0.032, 0.032, topY + 0.185, topY + 0.292, MARQUEE_GOLD, 1.22, 0.004);
    f.face(f.b.e, -0.042, d * 0.36, -1, 0, -0.032, 0.032, topY + 0.185, topY + 0.292, MARQUEE_GOLD, 1.22, 0.004);
    f.face(f.b.e, 0, d * 0.56, 0, 1, -w * 0.4, w * 0.4, marqY - 0.008, marqY + 0.004, WARM_SOFFIT, 2.72, 0.004);
    f.face(f.b.e, 0, d * 0.542, 0, 1, -0.036, 0.036, deckY + 0.042, deckY + 0.098, WARM_LANTERN, 2.64, 0.003);
  } else {
    f.face(s, 0, d * 0.658, 0, 1, -w * 0.52, w * 0.52, marqY + 0.014, marqY + 0.058, gold, 0, 0.004);
    f.face(s, 0, d * 0.402, 0, 1, -0.038, 0.038, topY + 0.185, topY + 0.292, gold, 0, 0.004);
  }
  lampPost(f, -w * 0.72, d * 0.78, deckY, 0.085, active);
  lampPost(f, w * 0.72, d * 0.78, deckY, 0.085, active);

  detail(f, () => {
    // Brass ticket kiosk, double-sided poster lightboxes, red carpet runner & velvet rope stanchions
    f.box(s, 0, deckY + 0.016, d * 0.5, 0.095, 0.1, 0.08, gold);
    paint(f, -0.08, d * 0.54, 0.08, d * 0.88, deckY + 0.008, MARQUEE_RED);
    const pCol = active ? POSTER_LIT : POSTER_DIM;
    const pEm = active ? 2.55 : 0;
    f.face(active ? f.b.e : s, -w * 0.48, d * 0.445, 0, 1, -0.05, 0.05, deckY + 0.04, deckY + 0.12, pCol, pEm, 0.004);
    f.face(active ? f.b.e : s, w * 0.48, d * 0.445, 0, 1, -0.05, 0.05, deckY + 0.04, deckY + 0.12, pCol, pEm, 0.004);
    f.face(active ? f.b.e : s, w * 0.805, 0.02, 1, 0, -0.06, 0.06, deckY + 0.04, deckY + 0.13, pCol, pEm, 0.004);
    f.face(active ? f.b.e : s, -w * 0.805, 0.02, -1, 0, -0.06, 0.06, deckY + 0.04, deckY + 0.13, pCol, pEm, 0.004);
    f.box(f.b.m, -0.1, deckY + 0.016, d * 0.72, 0.012, 0.035, 0.14, gold);
    f.box(f.b.m, 0.1, deckY + 0.016, d * 0.72, 0.012, 0.035, 0.14, gold);
    propVent(f, w * 0.4, -d * 0.46, topY + 0.12, LIFTED_STEEL);
    // auditorium back-of-house: exit doors with canopies, poster frames, downpipes and the air ducts on the roof
    const iron = weatherCol(lot, P.steelDark);
    for (const dir of [1, 3, 2]) {
      const side = wallRef(-w * 0.8, -d * 0.76, w * 0.8, d * 0.44, dir);
      const exits = dir === 2 ? [-side.w * 0.28, side.w * 0.28] : [-side.w * 0.24];
      for (const t of exits) wallDoor(f, side, t, deckY + 0.016, 0.084, weatherCol(lot, P.door), gold, MARQUEE_RED);
      if (dir !== 2) for (const t of [side.w * 0.04, side.w * 0.26]) wallWindow(f, side, t, deckY + 0.05, 0.075, 0.09, gold);
      for (const t of [-side.w / 2 + 0.03, side.w / 2 - 0.03]) wallDownpipe(f, side, t, deckY + 0.016, topY, iron);
    }
    f.rbox(f.b.m, -w * 0.64, -d * 0.1, -w * 0.5, d * 0.2, topY + 0.018, 0.028, LIFTED_STEEL);
    f.rbox(f.b.m, w * 0.5, -d * 0.1, w * 0.64, d * 0.2, topY + 0.018, 0.028, LIFTED_STEEL);
    for (const u of [-w * 0.45, 0, w * 0.45]) propVent(f, u, -d * 0.47, topY + 0.118, LIFTED_STEEL);
  });
}

function buildAquaticsCenter(lot: Lot): void {
  const { f, hu, hv } = lot;
  const { active } = lotLighting(lot);
  const s = f.b.s;
  const m = MARGIN + 0.02;
  const w = hu - m;
  const d = hv - m;

  const stone = weatherCol(lot, P.limestone[2]);
  const steel = weatherCol(lot, DECK_STEEL);

  const deckY = groundPlaza(f, -w, -d, w, d, 0, {
    col: stone,
    curb: steel,
    planters: false,
    benches: false,
    lamps: false,
    lit: active,
  });

  // Asymmetric 1F Limestone-and-Cedar Locker & Cafe Annex (-u rear-left) w/ solar array
  const axU0 = -w * 0.86;
  const axU1 = -w * 0.34;
  const axV0 = -d * 0.76;
  const axV1 = d * 0.02;
  const axTop = windowedBlock(
    f,
    axU0,
    axV0,
    axU1,
    axV1,
    deckY + 0.016,
    1,
    { wall: stone, trim: CEDAR_WARM, roof: P.flatRoof[0], lit: active ? 1 : 0, boarded: !active, office: true, clutter: false, bayW: 0.16 },
    Math.round(lot.r(274) * 1000)
  );
  panels(f, axU0 + 0.06, axV0 + 0.06, axU1 - 0.06, axV1 - 0.08, axTop + 0.018, 2, PV_BLUE, 0.18);

  // Exposed Outdoor Warm-Up Lap Pool in front-left sun terrace
  const outFloor = deckY + 0.018;
  f.rbox(s, -w * 0.84, d * 0.14, -w * 0.36, d * 0.76, outFloor, 0.025, stone);
  f.rbox(active ? f.b.e : s, -w * 0.8, d * 0.18, -w * 0.4, d * 0.72, outFloor + 0.032, 0.016, POOL_OLYMPIC, {
    top: shade(POOL_OLYMPIC, 1.12),
    e: active ? 3.48 : 0,
  });

  // Main Olympic Natatorium shifted right (-w*0.28..w*0.84) under 7 charcoal steel ribs & 3.14 aqua vault
  const poolFloorY = deckY + 0.018;
  f.rbox(s, -w * 0.28, -d * 0.64, w * 0.84, d * 0.38, poolFloorY, 0.04, stone);
  const waterY = poolFloorY + 0.056;
  f.rbox(active ? f.b.e : s, -w * 0.2, -d * 0.52, w * 0.76, d * 0.26, waterY, 0.02, POOL_OLYMPIC, {
    top: shade(POOL_OLYMPIC, 1.12),
    e: active ? 3.44 : 0,
  });

  const springY = poolFloorY + 0.14;
  floodWash(lot, FLOOD_SUBTLE_E, (bat) => {
    for (const pu of [-w * 0.28, w * 0.28, w * 0.84]) {
      f.box(bat, pu, poolFloorY, -d * 0.66, 0.08, 0.14, 0.08, stone);
      f.box(bat, pu, poolFloorY, d * 0.4, 0.08, 0.14, 0.08, stone);
    }
    // 3-tier stepped diving tower
    f.box(bat, -w * 0.16, waterY + 0.02, -d * 0.14, 0.08, 0.18, 0.08, stone);
    f.box(bat, -w * 0.1, waterY + 0.14, -d * 0.14, 0.11, 0.018, 0.055, stone);
    f.box(bat, -w * 0.08, waterY + 0.2, -d * 0.14, 0.14, 0.018, 0.055, stone);
  });

  const vU0 = -w * 0.26;
  const vU1 = w * 0.82;
  const vV0 = -d * 0.62;
  const vV1 = d * 0.36;
  const vCU = (vU0 + vU1) * 0.5;
  const vHW = (vU1 - vU0) * 0.44;
  f.barrelV(f.b.g, vU0, vU1, vV0, vV1, springY, 0.24, HYDRO_GLASS, 12, active ? 3.14 : 0, EXPO_LUNETTE);
  archFace(f, active ? f.b.e : f.b.g, vCU, vV1, 0, 1, 0, vHW, springY + 0.01, springY + 0.22, POOL_LUNETTE_LIT, active ? 3.38 : 0, 0.006, 12);
  archFace(f, active ? f.b.e : f.b.g, vCU, vV0, 0, -1, 0, vHW, springY + 0.01, springY + 0.22, POOL_LUNETTE_LIT, active ? 3.38 : 0, 0.006, 12);
  if (active) {
    f.face(f.b.e, vCU, d * 0.405, 0, 1, -0.28, 0.28, poolFloorY + 0.08, poolFloorY + 0.12, AMETHYST_GLOW, 2.66, 0.002);
  }
  // 7 dark charcoal steel arch ribs + 3 longitudinal spine purlins
  for (let i = 0; i < 7; i++) {
    const rv = vV0 + 0.04 + (i / 6) * (vV1 - vV0 - 0.08);
    barrelRibV(f, f.b.m, vU0 - 0.01, vU1 + 0.01, rv - 0.016, rv + 0.016, springY, 0.24, STEEL_CHARCOAL, 12, 0.01, -0.002);
  }
  for (const pu of [vCU - 0.22, vCU, vCU + 0.22]) {
    f.box(f.b.m, pu, springY + 0.215, (vV0 + vV1) * 0.5, 0.016, 0.018, vV1 - vV0 - 0.06, STEEL_CHARCOAL);
  }

  flagPole(f, w * 0.78, d * 0.78, deckY + 0.016, 0.28, POOL_OLYMPIC);
  for (const [lu, lv] of [[-w * 0.82, d * 0.8], [-w * 0.18, d * 0.76], [w * 0.36, d * 0.76], [w * 0.76, -d * 0.76]]) {
    lampPost(f, lu, lv, deckY, 0.09, active);
  }

  detail(f, () => {
    // Lane ropes on indoor + outdoor pools, diving ladder, lifeguard chair, loungers & parasols
    stripes(f, -w * 0.16, w * 0.72, -d * 0.44, d * 0.2, waterY + 0.026, 4, 0.01, IRON_WHITE);
    stripes(f, -w * 0.77, -w * 0.43, d * 0.24, d * 0.66, outFloor + 0.052, 2, 0.008, IRON_WHITE);
    propLadder(f, -w * 0.21, -d * 0.14, -1, 0, waterY + 0.02, waterY + 0.2, steel);
    // Sun-deck loungers + red/white lifeguard chair + parasols
    f.box(s, -w * 0.28, deckY + 0.016, d * 0.64, 0.045, 0.09, 0.045, IRON_WHITE);
    f.box(s, -w * 0.28, deckY + 0.106, d * 0.64, 0.055, 0.022, 0.055, SUN_CORAL);
    f.box(s, 0.08, deckY + 0.02, d * 0.64, 0.05, 0.016, 0.11, CEDAR_WARM);
    f.box(s, 0.22, deckY + 0.02, d * 0.64, 0.05, 0.016, 0.11, CEDAR_WARM);
    parasol(f, 0.15, d * 0.74, deckY + 0.016, SUN_CORAL);
    parasol(f, 0.45, d * 0.74, deckY + 0.016, SUN_BLUE);
    parasol(f, w * 0.68, d * 0.66, deckY + 0.016, SUN_GOLD);
    propBollards(f, [[-0.08, d * 0.84], [0.48, d * 0.84]], deckY, LIFTED_STEEL);
    signBoard(f, vCU, d * 0.4, 0, 1, -0.2, 0.2, springY - 0.05, springY, steel, POOL_OLYMPIC, 6, 0.004);
  });
}

function buildPublicBathhouse(lot: Lot): void {
  const { f, hu, hv, era } = lot;
  const { active, winLit, boarded } = lotLighting(lot);
  const s = f.b.s;
  const m = MARGIN + 0.015;
  const w = hu - m;
  const d = hv - m;

  const deckY = groundPlaza(f, -w, -d, w, d, 0, {
    col: era === 1 ? P.limestone[1] : era === 2 ? P.limestone[2] : P.concrete[2],
    curb: era === 1 ? P.marble[0] : P.limestone[0],
    lamps: false,
    benches: false,
    lit: active,
  });

  if (era === 1) {
    // Age I: Classical Roman Thermae + colonnaded portico + dome + flanking braziers + natatio pool
    const lime = weatherCol(lot, P.limestone[2]);
    const terra = weatherCol(lot, P.terracotta);
    const hallTop = windowedBlock(
      f, -w * 0.76, -d * 0.72, w * 0.76, d * 0.25, deckY + 0.016, 1,
      { wall: lime, trim: P.marble[0], roof: terra, lit: winLit, boarded, clutter: false, bayW: 0.16 },
      Math.round(lot.r(281) * 1000)
    );
    floodWash(lot, FLOOD_SUBTLE_E, (bat) => {
      for (const pu of [-0.18, -0.06, 0.06, 0.18]) {
        f.cyl(bat, pu, deckY + 0.016, d * 0.44, 0.016, FLOOR_H * 0.88, lime, 8);
      }
    });
    portico(f, -0.24, 0.24, d * 0.44, 0.12, deckY + 0.016, FLOOR_H * 0.88, 4, lime, true, terra);
    domeOnDrum(f, 0, -d * 0.22, hallTop + 0.016, 0.21, 0.06, lime, terra, false, winLit);
    f.rbox(active ? f.b.e : s, -w * 0.44, d * 0.56, w * 0.44, d * 0.8, deckY + 0.018, 0.02, POOL_THERMAL, { e: active ? 3.38 : 0 });
    brazier(f, -0.34, d * 0.5, deckY + 0.016, 0.85, active);
    brazier(f, 0.34, d * 0.5, deckY + 0.016, 0.85, active);
    if (active) {
      f.box(f.b.e, -0.26, deckY + 0.08, d * 0.46, 0.024, 0.028, 0.024, WARM_LANTERN, { e: 2.68 });
      f.box(f.b.e, 0.26, deckY + 0.08, d * 0.46, 0.024, 0.028, 0.024, WARM_LANTERN, { e: 2.68 });
    }
    detail(f, () => {
      propBarrel(f, -w * 0.64, d * 0.56, deckY + 0.016, terra, 0.85);
      propBarrel(f, w * 0.64, d * 0.56, deckY + 0.016, terra, 0.85);
      yardShrub(f, -w * 0.7, -d * 0.82, deckY, 0.04, ORCHARD_LEAF);
    });
  } else if (era === 2) {
    // Age II: Beaux-Arts Brick & Copper Bathhouse w/ calm 2.24 barrel skylight + 3 copper ribs + sconces
    const brick = weatherCol(lot, P.bricks[0]);
    const copper = weatherCol(lot, P.copper);
    const hallTop = windowedBlock(
      f, -w * 0.8, -d * 0.72, w * 0.8, d * 0.42, deckY + 0.016, 2,
      { wall: brick, trim: P.limestone[2], roof: copper, lit: winLit, boarded, clutter: false, bayW: 0.16, piers: true },
      Math.round(lot.r(282) * 1000)
    );
    cornerTurret(f, -w * 0.74, d * 0.4, deckY + 0.016, FLOOR_H * 2.1, 0.068, brick, P.limestone[2], copper, winLit, 282, false);
    cornerTurret(f, w * 0.74, d * 0.4, deckY + 0.016, FLOOR_H * 2.1, 0.068, brick, P.limestone[2], copper, winLit, 283, false);
    mansard(f, -w * 0.78, -d * 0.7, w * 0.78, d * 0.4, hallTop + 0.016, 0.075, BASALT_SLATE, winLit, 284);
    f.barrelU(f.b.g, -w * 0.4, w * 0.4, -d * 0.34, d * 0.08, hallTop + 0.095, 0.08, HYDRO_GLASS, 8, active ? 2.24 : 0, copper);
    for (const ru of [-w * 0.24, -0.02, w * 0.22]) {
      barrelRibU(f, s, ru, ru + 0.036, -d * 0.34, d * 0.08, hallTop + 0.095, 0.08, copper, 8, 0.006, -0.002);
    }
    if (active) {
      f.box(f.b.e, -0.11, deckY + 0.085, d * 0.435, 0.02, 0.026, 0.02, WARM_LANTERN, { e: 2.7 });
      f.box(f.b.e, 0.11, deckY + 0.085, d * 0.435, 0.02, 0.026, 0.02, WARM_LANTERN, { e: 2.7 });
    }
    lampPost(f, -w * 0.68, d * 0.76, deckY, 0.085, active);
    detail(f, () => {
      paint(f, -w * 0.56, d * 0.48, w * 0.56, d * 0.82, deckY + 0.008, BATH_DECK_STONE);
      signBoard(f, 0, d * 0.44, 0, 1, -0.11, 0.11, deckY + FLOOR_H * 1.1, deckY + FLOOR_H * 1.24, copper, P.limestone[2], 5, 0.004);
    });
  } else {
    // Age III: Modern Nordic/Japanese Cedar & Glass Wellness Sanctuary + coping, loungers & bamboo screen
    const modern = weatherCol(lot, MED_WHITE);
    const { topY, wingTopY, mainRect } = lShapeBlock(
      f, -w * 0.84, -d * 0.78, w * 0.82, d * 0.36, deckY + 0.016, 2,
      { wall: modern, trim: CEDAR_WARM, roof: P.greenRoof[0], lit: winLit, boarded, parapet: false, clutter: false, bayW: 0.18, wingFrac: 0.55, seed: Math.round(lot.r(283) * 1000) }
    );
    f.rbox(s, mainRect[0] + 0.06, mainRect[1] + 0.05, mainRect[2] - 0.06, mainRect[3] - 0.05, topY + 0.018, 0.025, P.greenRoof[0]);
    roofEdge(f, mainRect[0], mainRect[1], mainRect[2], mainRect[3], topY + 0.016, 0.02, CEDAR_WARM);
    f.rbox(s, -w * 0.27, d * 0.39, w * 0.77, d * 0.83, deckY + 0.016, 0.018, modern);
    f.rbox(active ? f.b.e : s, -w * 0.24, d * 0.42, w * 0.74, d * 0.8, deckY + 0.034, 0.018, POOL_THERMAL, { e: active ? 3.38 : 0 });
    if (active) {
      f.face(f.b.e, (mainRect[0] + mainRect[2]) * 0.5, mainRect[3] + 0.008, 0, 1, -0.18, 0.18, deckY + 0.028, deckY + 0.044, WARM_SOFFIT, 2.66, 0.004);
    }
    lampPost(f, -w * 0.78, d * 0.78, deckY, 0.085, active);
    detail(f, () => {
      paint(f, -w * 0.58, d * 0.4, -w * 0.28, d * 0.8, deckY + 0.008, CEDAR_WARM);
      f.box(s, -w * 0.48, deckY + 0.02, d * 0.54, 0.05, 0.014, 0.095, CEDAR_WARM);
      f.box(s, -w * 0.36, deckY + 0.02, d * 0.54, 0.05, 0.014, 0.095, CEDAR_WARM);
      f.box(s, -w * 0.74, deckY + 0.016, d * 0.58, 0.02, 0.11, 0.24, CEDAR_WARM);
      if (active) plume(f, w * 0.25, deckY + 0.08, d * 0.62, 0.032, 3, STEAM_TINT);
      yardShrub(f, w * 0.76, d * 0.48, deckY, 0.038, ORCHARD_LEAF);
      propVent(f, mainRect[0] + 0.1, mainRect[3] - 0.1, wingTopY + 0.018, CEDAR_WARM);
    });
  }
}

function buildBotanicalConservatory(lot: Lot): void {
  const { f, hu, hv, season } = lot;
  const { active } = lotLighting(lot);
  const s = f.b.s;
  const m = MARGIN + 0.02;
  const w = hu - m;
  const d = hv - m;

  const iron = weatherCol(lot, IRON_WHITE);
  const ironSage = weatherCol(lot, IRON_SAGE);

  const deckY = groundPlaza(f, -w, -d, w, d, 0, {
    col: P.limestone[1],
    curb: ironSage,
    planters: false,
    benches: false,
    lamps: false,
    lit: active,
  });

  const baseY = deckY + 0.016;
  // Stepped limestone & white-iron cruciform plinth (disjoint from wing glass vault spring at baseY+0.078)
  floodWash(lot, FLOOD_SUBTLE_E, (bat) => {
    f.rbox(bat, -w * 0.84, -d * 0.36, w * 0.84, d * 0.36, baseY, 0.06, iron);
    f.cyl(bat, 0, baseY + 0.022, 0, 0.4, 0.24, iron, 16);
  });

  // Layered tropical rainforest palm canopy safely inset inside rotunda & wings (never touching glass!)
  f.cyl(s, 0, baseY + 0.04, 0, 0.24, 0.24, ORCHARD_LEAF, 10);
  f.dome(s, 0, baseY + 0.28, 0, 0.2, GREENHOUSE_CANOPY, 10, 4, 0.85);
  f.box(s, -w * 0.58, baseY + 0.078, 0, 0.16, 0.11, d * 0.22, VINE_GREEN);
  f.box(s, w * 0.58, baseY + 0.078, 0, 0.16, 0.11, d * 0.22, VINE_GREEN);

  // Curved Barrel-Vaulted East & West Wings terminating cleanly at iron collar u = +-0.37 (unblown 2.16 sage-teal glass)
  const wingSpring = baseY + 0.078;
  for (const [wu0, wu1] of [[-w * 0.82, -0.37], [0.37, w * 0.82]] as const) {
    f.barrelU(f.b.g, wu0, wu1, -d * 0.32, d * 0.32, wingSpring, 0.19, GLASS_SAGE, 12, active ? 2.16 : 0, IRON_WHITE);
    for (let r = 0; r < 4; r++) {
      const ru = wu0 + 0.04 + (r / 3) * (wu1 - wu0 - 0.08);
      barrelRibU(f, f.b.m, ru - 0.012, ru + 0.012, -d * 0.32, d * 0.32, wingSpring, 0.19, ironSage, 12, 0.008, -0.002);
    }
  }
  // Front (+v) arched glass conservatory vestibule stopping cleanly at v = 0.37
  f.barrelV(f.b.g, -0.22, 0.22, 0.37, d * 0.52, wingSpring, 0.14, GLASS_SAGE, 10, active ? 2.16 : 0, IRON_WHITE);
  barrelRibV(f, f.b.m, -0.22, 0.22, d * 0.44, d * 0.465, wingSpring, 0.14, ironSage, 10, 0.008, -0.002);
  archFace(f, active ? f.b.e : f.b.g, 0, d * 0.52, 0, 1, 0, 0.18, wingSpring + 0.01, wingSpring + 0.13, WARM_SOFFIT, active ? 2.68 : 0, 0.006, 10);

  // Double-tier Kew crystal dome (calm 2.16 sage-teal glass) + golden lantern cupola core + colonnettes
  f.dome(f.b.g, 0, baseY + 0.28, 0, 0.38, GLASS_SAGE, 16, 6, 1.05, active ? 2.16 : 0);
  f.cyl(s, 0, baseY + 0.65, 0, 0.12, 0.06, iron, 8);
  f.dome(f.b.g, 0, baseY + 0.715, 0, 0.11, GLASS_SAGE, 8, 3, 1.1, active ? 2.16 : 0);
  if (active) {
    f.box(f.b.e, 0, baseY + 0.715, 0, 0.075, 0.085, 0.075, WARM_LANTERN, { e: 2.74 });
  }

  // Exterior formal fountain w/ glowing turquoise basin + corner & rear trees
  fountain(f, 0, d * 0.72, 0.09, deckY + 0.008, active, true);
  if (active) {
    f.cyl(f.b.e, 0, deckY + 0.03, d * 0.72, 0.068, 0.012, POOL_OLYMPIC, 10, 0.068, undefined, 3.38);
  }
  f.tree(-w * 0.78, -d * 0.74, 0.28, 0.3, false, deckY);
  f.tree(w * 0.78, -d * 0.74, 0.28, 0.6, false, deckY);
  f.tree(-w * 0.8, d * 0.74, 0.24, 0.4, false, deckY);
  f.tree(w * 0.8, d * 0.74, 0.24, 0.8, false, deckY);
  if (season === 'Winter') {
    emitHolidayGarland(f, -0.22, wingSpring + 0.01, d * 0.525, 0.22, wingSpring + 0.01, d * 0.525, 0.02, active, 293, 5);
  }
  if (active) floodlights(lot, f, hu, hv, deckY, 4);
  for (const [lu, lv] of [[-w * 0.76, d * 0.78], [-0.24, d * 0.8], [0.24, d * 0.8], [w * 0.76, d * 0.78]]) {
    lampPost(f, lu, lv, deckY, 0.09, active);
  }

  detail(f, () => {
    // 16 vertical iron pilasters + 16 dome meridian ribs (r=0.386) + 2 horizontal purlins + cupola colonnettes & gold finial
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2;
      f.box(s, Math.cos(a) * 0.405, baseY + 0.022, Math.sin(a) * 0.405, 0.022, 0.25, 0.022, iron);
      f.box(f.b.m, Math.cos(a) * 0.352, baseY + 0.28, Math.sin(a) * 0.352, 0.014, 0.22, 0.014, ironSage);
      f.box(f.b.m, Math.cos(a) * 0.24, baseY + 0.48, Math.sin(a) * 0.24, 0.012, 0.14, 0.012, ironSage);
    }
    f.cyl(f.b.m, 0, baseY + 0.46, 0, 0.33, 0.012, ironSage, 16, 0.33);
    f.cyl(f.b.m, 0, baseY + 0.58, 0, 0.21, 0.012, ironSage, 16, 0.21);
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      f.cyl(f.b.m, Math.cos(a) * 0.125, baseY + 0.65, Math.sin(a) * 0.125, 0.008, 0.06, iron, 5);
    }
    f.cyl(f.b.m, 0, baseY + 0.835, 0, 0.012, 0.09, MARQUEE_GOLD, 6);
    paint(f, -w * 0.8, d * 0.56, -0.26, d * 0.82, deckY + 0.008, PARTERRE_PAVE);
    paint(f, 0.26, d * 0.56, w * 0.8, d * 0.82, deckY + 0.008, PARTERRE_PAVE);
    const bedL = season === 'Spring' ? SPRING_BLOSSOM : season === 'Autumn' ? VINE_AUTUMN : season === 'Winter' ? SHRUB_GREEN : FLORAL_PINK;
    const bedR = season === 'Spring' ? FLORAL_PINK : season === 'Autumn' ? PUMPKIN_ORANGE : season === 'Winter' ? IRON_SAGE : FLORAL_GOLD;
    planterBox(f, -w * 0.54, d * 0.68, deckY, 0.24, 0.14, ironSage, bedL);
    planterBox(f, w * 0.54, d * 0.68, deckY, 0.24, 0.14, ironSage, bedR);
    bench(f, -w * 0.34, d * 0.54, true, deckY + 0.016);
    bench(f, w * 0.34, d * 0.54, true, deckY + 0.016);
    bench(f, -w * 0.34, d * 0.84, true, deckY + 0.016);
    bench(f, w * 0.34, d * 0.84, true, deckY + 0.016);
  });
}

export const AGRI_COASTAL_CULTURE_BUILDERS: Record<AgriCoastalCultureStructureType, (lot: Lot) => void> = {
  vineyard: keepColours(buildVineyard),
  orchard: keepColours(buildOrchard),
  fishery_cannery: keepColours(buildFisheryCannery),
  vertical_farm: keepColours(buildVerticalFarm),
  desalination_plant: keepColours(buildDesalinationPlant),
  tidal_surge_barrier: keepColours(buildTidalSurgeBarrier),
  fusion_reactor: keepColours(buildFusionReactor),
  cinema: keepColours(buildCinema),
  aquatics_center: keepColours(buildAquaticsCenter),
  public_bathhouse: keepColours(buildPublicBathhouse),
  botanical_conservatory: keepColours(buildBotanicalConservatory),
};
