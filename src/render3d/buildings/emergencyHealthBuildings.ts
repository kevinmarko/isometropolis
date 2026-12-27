/**
 * Healthcare & Emergency Services Pack 3D builders (5 structures):
 *   - neighborhood_clinic (1x1)
 *   - medical_research_center (2x2)
 *   - emergency_ops_center (2x2)
 *   - fire_aviation_base (2x2)
 *   - police_hq (2x2)
 *
 * Upgraded per Art Director 1/2/3 reviews:
 *   - Wrapped in `keepColours` so clinical white, medical red, police blue & fire tones hold
 *   - Stepped architectural massing (L-shape, chamfered towers, U-courtyard, true ribbed barrel vault)
 *   - Rich ground storytelling via `detail()` + `farOnly()` (ambulances, fire tenders, police cruisers,
 *     rescue helicopter, helipad safety nets & windsocks, radar dishes, bollards, striping)
 *   - Strict `active = lit > 0 && !abandoned && !damaged && !scorched` guard + valid `materials3d.ts` bands
 */
import {
  FLOOR_H,
  Frame,
  MARGIN,
  P,
  RGB,
  Lot,
  barrelRibV,
  beacon,
  bench,
  chamferedBlock,
  chimneyStack,
  cornerTurret,
  detail,
  domeOnDrum,
  farOnly,
  flagPole,
  groundPlaza,
  hvac,
  keepColours,
  lampPost,
  lShapeBlock,
  pick,
  pitchedRoof,
  portico,
  rgb,
  shade,
  uShapeCourtyardBlock,
  weatherCol,
  windowedBlock,
} from './kit.ts';
import {
  emblemSign, gardenBed, paint, panels, planterBox, ringBand, roofEdge, roofLantern, signBoard, statue, stretcher, stripes,
  urn, wallBanner, wallEmblem, wallLantern,
} from './civicKit.ts';
import { lorry, propBollards, propHoop, propLadder, propRail, propStripes, propValve, propVent, yardShrub } from './industrial.ts';
import { FLOOD_CROWN_E, floodWash, floodlights } from './landmarks.ts';

export type EmergencyHealthStructureType =
  | 'neighborhood_clinic'
  | 'medical_research_center'
  | 'emergency_ops_center'
  | 'fire_aviation_base'
  | 'police_hq';

const CLINIC_CROSS_RED = rgb('#cf3b38');
const MED_WHITE = rgb('#f0f1ee');
const MED_STONE = rgb('#dde2e6');
const MED_GLASS = rgb('#7cb4d1');
const OPS_CONCRETE = rgb('#b6bcc2');
const OPS_DARK = rgb('#7a848e');
const OPS_STRIPE = rgb('#e89c2e');
const FIRE_RED = rgb('#c73a2e');
const FIRE_CREAM = rgb('#efe9dc');
const FIRE_STEEL = rgb('#98a2ac');
const POLICE_BLUE = rgb('#426da3');
const POLICE_SLATE = rgb('#5c6876');
const HELIPAD_PAD = rgb('#6e757e');
const HELI_MARKING = rgb('#f4cc4d');
const BAY_ASPHALT = rgb('#585e66');
const HANGAR_INTERIOR = rgb('#525a64');
const LIFTED_STEEL = rgb('#626c78');
const HELIPAD_EMERALD = rgb('#34d878');
const AWNING_GLOW = rgb('#e4f3ff');
const PV_BLUE = rgb('#406699');
const TRIM_SILVER = rgb('#9aa6b2');
const WINDSOCK_ORANGE = rgb('#e05434');
const TERRACE_GREEN = rgb('#5c9646');
const SHRUB_GREEN = rgb('#4f8f3a');
const TACTICAL_CYAN = rgb('#26b4e6');
const TELEMETRY_GREEN = rgb('#30d880');
const AMBER_STROBE = rgb('#f2a82e');
const HANGAR_TRANSOM_WARM = rgb('#ffc980');
const HANGAR_BACKLIT_WARM = rgb('#ffd8a2');
const BEACON_RED = rgb('#e03830');
const PRECINCT_SAPPHIRE = rgb('#2e78ff');
const PRECINCT_SAPPHIRE_DIM = rgb('#3d5a86');
const CRUISER_NAVY = rgb('#2f4c76');
const POOL_WATER = rgb('#2094b8');
const DARK_CHARCOAL = rgb('#424c58');
const MOSAIC_TILE = rgb('#d0cab8');
const FLOOD_SUBTLE_E = 0.05;

function lotLighting(lot: Lot): { active: boolean; winLit: number; boarded: boolean } {
  const boarded = lot.abandoned || lot.damaged || lot.scorched;
  const active = lot.lit > 0 && !boarded;
  return { active, winLit: active ? lot.lit : 0, boarded };
}

function emitMedicalCross(
  f: Frame,
  u: number,
  y: number,
  v: number,
  nu: number,
  nv: number,
  size: number,
  col: RGB,
  emis = 0
): void {
  const bat = emis > 0 ? f.b.e : f.b.s;
  const barW = size * 0.34;
  f.face(bat, u, v, nu, nv, -size, size, y - barW * 0.5, y + barW * 0.5, col, emis, 0.008);
  f.face(bat, u, v, nu, nv, -barW * 0.5, barW * 0.5, y - size, y + size, col, emis, 0.012);
}

function emitHelipadMarkings(f: Frame, u: number, padY: number, v: number, r: number, active: boolean): void {
  const s = f.b.s;
  // Base circular pad with perimeter ring step
  f.cyl(s, u, padY, v, r, 0.024, HELIPAD_PAD, 14);
  const hY = padY + 0.042;
  const hSpan = r * 0.42;
  const barW = Math.max(0.022, r * 0.12);
  // 3 strictly disjoint boxes forming crisp H (zero crossing coplanarity)
  f.box(s, u - hSpan, hY, v, barW, 0.01, r * 0.72, HELI_MARKING);
  f.box(s, u + hSpan, hY, v, barW, 0.01, r * 0.72, HELI_MARKING);
  f.box(s, u, hY, v, hSpan * 1.5, 0.01, barW, HELI_MARKING);

  if (active) {
    // 4 steady emerald helipad perimeter edge markers (pure hue 3.32)
    for (const [du, dv] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) {
      f.box(f.b.e, u + du * (r * 0.86), padY + 0.028, v + dv * (r * 0.86), 0.022, 0.014, 0.022, HELIPAD_EMERALD, { e: 3.32 });
    }
  }
}

function buildNeighborhoodClinic(lot: Lot): void {
  const { f, hu, hv, era } = lot;
  const { active, winLit, boarded } = lotLighting(lot);
  const s = f.b.s;
  const m = MARGIN + 0.015;
  const w = hu - m;
  const d = hv - m;

  const wall = weatherCol(lot, era >= 3 ? MED_WHITE : pick(P.bricks, lot.r(1)));
  const trim = weatherCol(lot, P.limestone[2]);
  const roofCol = weatherCol(lot, era >= 3 ? LIFTED_STEEL : pick(P.roofTiles, lot.r(2)));

  const deckY = groundPlaza(f, -w, -d, w, d, 0, {
    col: P.limestone[1],
    curb: P.limestone[0],
    lamps: false,
    benches: false,
    planters: false,
    lit: active,
  });

  // L-shaped clinic leaving front-right ambulance lay-by court
  const { topY, wingTopY, mainRect, wingRect, courtRect } = lShapeBlock(
    f,
    -w * 0.86,
    -d * 0.82,
    w * 0.86,
    d * 0.56,
    deckY + 0.016,
    era >= 3 ? 2 : 1,
    {
      wall,
      trim,
      roof: roofCol,
      lit: winLit,
      boarded,
      office: true,
      parapet: false,
      clutter: false,
      bayW: 0.14,
      wingFrac: 0.46,
      flipU: false,
      flipV: false,
      seed: Math.round(lot.r(3) * 1000),
    }
  );

  // Entry awning + slender portico columns over clinic front wing (+v)
  const awU = (wingRect[0] + wingRect[2]) * 0.5;
  const awW = (wingRect[2] - wingRect[0]) * 0.82;
  const awV = wingRect[3] + 0.05;
  f.box(s, awU, deckY + 0.016 + FLOOR_H * 0.72, awV, awW, 0.022, 0.095, trim, { top: shade(trim, 1.06) });
  for (const cu of [awU - awW * 0.36, awU + awW * 0.36]) {
    f.cyl(f.b.m, cu, deckY + 0.016, awV + 0.028, 0.01, FLOOR_H * 0.72, trim, 6);
  }
  if (active) {
    f.face(f.b.e, awU, awV + 0.048, 0, 1, -awW * 0.38, awW * 0.38, deckY + 0.016 + FLOOR_H * 0.73, deckY + 0.016 + FLOOR_H * 0.73 + 0.014, AWNING_GLOW, 2.58, 0.002);
  }

  // Rooftop composition
  if (era < 3) {
    pitchedRoof(f, mainRect[0], mainRect[1], mainRect[2], mainRect[3], topY + 0.016, 0.11, roofCol, {
      kind: 'hip',
      ridgeU: true,
      overhang: 0.016,
      gableWall: trim,
    });
    pitchedRoof(f, wingRect[0], wingRect[1], wingRect[2], wingRect[3], wingTopY + 0.016, 0.08, roofCol, {
      kind: 'gable',
      ridgeU: false,
      overhang: 0.012,
      gableWall: trim,
    });
    chimneyStack(f, mainRect[2] - 0.12, mainRect[1] + 0.1, topY + 0.05, 0.11, P.bricks[0], 0.036, active);
  } else {
    roofEdge(f, mainRect[0], mainRect[1], mainRect[2], mainRect[3], topY + 0.016, 0.022, trim);
    // Clerestory glazed skylight monitor (calm 2.24) + HVAC + solar panels
    const skyY = topY + 0.022;
    f.rbox(s, mainRect[0] + 0.1, mainRect[1] + 0.07, mainRect[0] + 0.36, mainRect[3] - 0.07, skyY, 0.028, trim);
    f.rbox(f.b.g, mainRect[0] + 0.12, mainRect[1] + 0.09, mainRect[0] + 0.34, mainRect[3] - 0.09, skyY + 0.044, 0.024, MED_GLASS, {
      e: active ? 2.24 : 0,
    });
    hvac(f, mainRect[2] - 0.14, mainRect[1] + 0.14, topY + 0.02, 0.11, 0.09, 0.045, MED_STONE);
    panels(f, wingRect[0] + 0.04, wingRect[1] + 0.04, wingRect[2] - 0.04, wingRect[3] - 0.04, wingTopY + 0.02, 2, PV_BLUE, 0.22);
  }

  // Signature red cross emblems on front (+v) & right (+u) facades
  const crossY = deckY + 0.016 + FLOOR_H * (era >= 3 ? 1.52 : 0.92);
  emitMedicalCross(
    f,
    (mainRect[0] + mainRect[2]) * 0.5,
    crossY,
    mainRect[3] + 0.014,
    0,
    1,
    0.038,
    CLINIC_CROSS_RED,
    active ? 3.32 : 0
  );
  emitMedicalCross(
    f,
    mainRect[2] + 0.014,
    crossY,
    (mainRect[1] + mainRect[3]) * 0.5,
    1,
    0,
    0.034,
    CLINIC_CROSS_RED,
    active ? 3.32 : 0
  );

  // Flowering courtyard tree, ambulance lay-by, bench, clinic signage & lamps
  f.tree(-w * 0.78, d * 0.54, 0.2, 0.4, false, deckY);
  const cx = (courtRect[0] + courtRect[2]) * 0.5;
  const cz = (courtRect[1] + courtRect[3]) * 0.5;
  detail(f, () => {
    paint(f, courtRect[0] + 0.02, courtRect[1] + 0.02, courtRect[2] - 0.01, courtRect[3] + 0.08, deckY + 0.008, BAY_ASPHALT);
    stripes(f, courtRect[0] + 0.05, courtRect[2] - 0.04, courtRect[1] + 0.05, courtRect[3] + 0.04, deckY + 0.016, 2, 0.014, HELI_MARKING);
    // Parked white ambulance + steady red emergency roof lightbar
    f.box(f.b.s, cx, deckY + 0.024, cz + 0.02, 0.095, 0.05, 0.16, MED_WHITE, { top: shade(MED_WHITE, 1.06) });
    f.box(f.b.s, cx, deckY + 0.076, cz + 0.01, 0.045, 0.008, 0.07, CLINIC_CROSS_RED);
    f.box(active ? f.b.e : s, cx, deckY + 0.082, cz + 0.07, 0.05, 0.012, 0.018, CLINIC_CROSS_RED, { e: active ? 3.45 : 0 });
    bench(f, awU, d * 0.74, true, deckY + 0.016);
    propBollards(f, [[wingRect[0] + 0.04, d * 0.72], [wingRect[2] - 0.04, d * 0.72]], deckY, LIFTED_STEEL);
    signBoard(f, awU, awV + 0.048, 0, 1, -0.07, 0.07, deckY + 0.016 + FLOOR_H * 0.76, deckY + 0.016 + FLOOR_H * 0.86, CLINIC_CROSS_RED, MED_WHITE, 5, 0.004);
    planterBox(f, -w * 0.72, d * 0.76, deckY, 0.08, 0.06, trim);
    propVent(f, wingRect[0] + 0.08, wingRect[3] - 0.08, wingTopY + 0.02, trim);
    // Kerbside clinic sign, urns at the doors, a waiting stretcher, door lantern and flowering beds
    emblemSign(f, Math.min(w * 0.2, awU + awW * 0.5 + 0.06), d * 0.87, deckY, 'medical', 0.024);
    for (const side of [-1, 1]) urn(f, awU + side * (awW * 0.5 + 0.022), awV + 0.02, deckY, trim, 1.1);
    stretcher(f, awU + 0.05, wingRect[3] + 0.026, deckY + 0.016);
    wallLantern(f, awU - awW * 0.45, wingRect[3], 0, 1, 0, deckY + 0.07, active);
    gardenBed(f, awU - 0.09, d * 0.9, deckY, 0.13, 0.034, weatherCol(lot, rgb('#d9c9e8')), trim);
    gardenBed(f, awU + 0.07, d * 0.9, deckY, 0.13, 0.034, weatherCol(lot, rgb('#c9566a')), trim);
    if (era < 3) roofLantern(f, (mainRect[0] + mainRect[2]) * 0.5 - 0.08, (mainRect[1] + mainRect[3]) * 0.5, topY + 0.1, 0.028, wall, roofCol, 0.034);
  });
  lampPost(f, -w * 0.82, d * 0.78, deckY, 0.085, active);
}

function buildMedicalResearchCenter(lot: Lot): void {
  const { f, hu, hv } = lot;
  const { active, winLit, boarded } = lotLighting(lot);
  const s = f.b.s;
  const m = MARGIN + 0.02;
  const w = hu - m;
  const d = hv - m;

  const wallMain = weatherCol(lot, MED_WHITE);
  const wallWing = weatherCol(lot, MED_STONE);
  const trim = weatherCol(lot, TRIM_SILVER);

  const deckY = groundPlaza(f, -w, -d, w, d, 0, {
    col: P.limestone[2],
    curb: P.limestone[0],
    planters: false,
    benches: false,
    lamps: false,
    lit: active,
  });

  // Stepped 6-to-4 floor chamfered main clinical tower (left)
  const tu0 = -w * 0.88;
  const tu1 = -w * 0.08;
  const tv0 = -d * 0.78;
  const tv1 = d * 0.42;
  const baseTop = chamferedBlock(
    f,
    tu0,
    tv0,
    tu1,
    tv1,
    deckY + 0.016,
    3,
    0.07,
    {
      wall: wallMain,
      trim,
      roof: MED_STONE,
      win: MED_GLASS,
      lit: winLit,
      boarded,
      office: true,
      clutter: false,
      bayW: 0.16,
    },
    Math.round(lot.r(11) * 1000)
  );

  const upperTop = chamferedBlock(
    f,
    tu0 + 0.05,
    tv0 + 0.05,
    tu1 - 0.05,
    tv1 - 0.05,
    baseTop + 0.018,
    3,
    0.06,
    {
      wall: shade(wallMain, 1.02),
      trim,
      roof: MED_STONE,
      win: MED_GLASS,
      lit: winLit,
      boarded,
      office: true,
      clutter: false,
      bayW: 0.15,
    },
    Math.round(lot.r(12) * 1000)
  );

  // Right L-shaped Research Lab Wing (4F main + 2F conservatory wing wrapping healing court)
  const { topY: labTop, wingTopY: labLowTop, mainRect: labMain, wingRect: labLow } = lShapeBlock(
    f,
    w * 0.1,
    -d * 0.72,
    w * 0.88,
    d * 0.65,
    deckY + 0.016,
    4,
    {
      wall: wallWing,
      trim: MED_GLASS,
      roof: trim,
      lit: winLit,
      boarded,
      office: true,
      parapet: false,
      clutter: false,
      bayW: 0.15,
      wingFrac: 0.56,
      flipU: true,
      flipV: false,
      seed: Math.round(lot.r(13) * 1000),
    }
  );

  // Glazed double-sided Warren-truss Skybridge at 3rd floor joining clinical tower to research wing
  const sbY = deckY + 0.016 + FLOOR_H * 2.05;
  const sbU0 = tu1 - 0.02;
  const sbU1 = w * 0.12;
  const sbSpan = sbU1 - sbU0;
  floodWash(lot, FLOOD_SUBTLE_E, (bat) => {
    f.box(bat, (sbU0 + sbU1) * 0.5, sbY, -0.15, sbSpan, 0.024, 0.22, trim);
    f.box(bat, (sbU0 + sbU1) * 0.5, sbY + 0.125, -0.15, sbSpan, 0.022, 0.22, trim);
  });
  f.face(f.b.g, (sbU0 + sbU1) * 0.5, -0.04, 0, 1, -0.09, 0.09, sbY + 0.026, sbY + 0.122, MED_GLASS, active ? 2.18 : 0, 0.002);
  f.face(f.b.g, (sbU0 + sbU1) * 0.5, -0.26, 0, -1, -0.09, 0.09, sbY + 0.026, sbY + 0.122, MED_GLASS, active ? 2.18 : 0, 0.002);
  detail(f, () => {
    for (const du of [-0.06, 0, 0.06]) {
      f.box(f.b.m, (sbU0 + sbU1) * 0.5 + du, sbY + 0.026, -0.036, 0.012, 0.096, 0.01, LIFTED_STEEL);
      f.box(f.b.m, (sbU0 + sbU1) * 0.5 + du, sbY + 0.026, -0.264, 0.012, 0.096, 0.01, LIFTED_STEEL);
    }
    f.box(f.b.m, (sbU0 + sbU1) * 0.5, sbY + 0.072, -0.036, sbSpan * 0.85, 0.012, 0.01, LIFTED_STEEL);
  });

  // Cantilevered rooftop Helipad on clinical tower
  const heliU = (tu0 + tu1) * 0.5;
  const heliV = (tv0 + tv1) * 0.5;
  const padY = upperTop + 0.036;
  floodWash(lot, FLOOD_SUBTLE_E, (bat) => {
    f.cyl(bat, heliU, upperTop + 0.016, heliV, 0.27, 0.014, LIFTED_STEEL, 12);
  });
  emitHelipadMarkings(f, heliU, padY, heliV, 0.24, active);
  if (active) {
    beacon(f, heliU - 0.2, heliV + 0.18, padY + 0.024, 0.035);
    beacon(f, heliU + 0.2, heliV - 0.18, padY + 0.024, 0.035);
  }
  detail(f, () => {
    propRail(f, heliU - 0.24, heliV - 0.24, heliU + 0.24, heliV + 0.24, padY + 0.024, HELI_MARKING, 0.022);
    // Windsock pole at tower corner
    f.cyl(f.b.m, tu0 + 0.09, padY, tv0 + 0.09, 0.006, 0.09, LIFTED_STEEL, 6);
    f.cyl(f.b.s, tu0 + 0.12, padY + 0.075, tv0 + 0.09, 0.014, 0.045, WINDSOCK_ORANGE, 6, 0.008);
  });

  // Lab Wing 5th facade: 3 sawtooth north-light skylight monitors (calm 2.22) + white parapet coping on green terrace
  const roofBase = labTop + 0.024;
  const spanU = labMain[2] - labMain[0] - 0.12;
  for (let i = 0; i < 3; i++) {
    const mu0 = labMain[0] + 0.06 + i * (spanU / 3);
    const mu1 = mu0 + (spanU / 3) * 0.84;
    f.prismU(s, mu0, mu1, labMain[1] + 0.08, labMain[3] - 0.08, roofBase, 0.065, trim, MED_STONE);
    f.face(f.b.g, (mu0 + mu1) * 0.5, labMain[3] - 0.078, 0, 1, -(mu1 - mu0) * 0.42, (mu1 - mu0) * 0.42, roofBase + 0.01, roofBase + 0.052, MED_GLASS, active ? 2.22 : 0, 0.002);
  }
  roofEdge(f, labMain[0], labMain[1], labMain[2], labMain[3], labTop + 0.016, 0.024, MED_WHITE);
  // Crisp white coping framing green roof terrace so it never camouflages into grass
  roofEdge(f, labLow[0], labLow[1], labLow[2], labLow[3], labLowTop + 0.016, 0.022, MED_WHITE);
  f.rbox(s, labLow[0] + 0.05, labLow[1] + 0.05, labLow[2] - 0.05, labLow[3] - 0.05, labLowTop + 0.018, 0.022, TERRACE_GREEN);

  // Ground Ambulance Porte-Cochere + Healing Court Reflection Pool & Trees
  f.box(s, heliU, deckY + 0.016 + FLOOR_H * 0.85, tv1 + 0.1, 0.46, 0.026, 0.2, trim, { top: MED_WHITE });
  emitMedicalCross(f, heliU, deckY + 0.016 + FLOOR_H * 4.85, tv1 - 0.045, 0, 1, 0.065, CLINIC_CROSS_RED, active ? 3.36 : 0);

  // Healing court reflection pool (coping + glowing aqua water) + ornamental trees & flagpole
  f.rbox(s, -0.02, d * 0.5, 0.34, d * 0.78, deckY + 0.016, 0.016, MED_WHITE);
  f.rbox(active ? f.b.e : s, 0.02, d * 0.54, 0.3, d * 0.74, deckY + 0.032, 0.014, POOL_WATER, { e: active ? 3.36 : 0 });
  f.tree(-0.08, d * 0.64, 0.26, 0.6, false, deckY);
  f.tree(-w * 0.72, d * 0.76, 0.26, 0.4, false, deckY);
  flagPole(f, -w * 0.22, d * 0.78, deckY + 0.016, 0.3, CLINIC_CROSS_RED);

  if (active) floodlights(lot, f, hu, hv, deckY, 3);
  lampPost(f, -w * 0.82, d * 0.8, deckY, 0.095, active);
  lampPost(f, w * 0.2, d * 0.8, deckY, 0.095, active);

  detail(f, () => {
    // Ambulance bay striping + parked ambulance lorry w/ roof lightbar + reflection pool benches
    paint(f, tu0 + 0.06, tv1 + 0.02, tu1 + 0.06, d * 0.84, deckY + 0.008, BAY_ASPHALT);
    stripes(f, tu0 + 0.1, tu1 + 0.02, tv1 + 0.04, d * 0.8, deckY + 0.016, 3, 0.018, HELI_MARKING);
    lorry(f, heliU - 0.12, d * 0.64, deckY + 0.016, true, MED_WHITE, CLINIC_CROSS_RED);
    f.box(active ? f.b.e : s, heliU - 0.06, deckY + 0.088, d * 0.64, 0.018, 0.012, 0.045, CLINIC_CROSS_RED, { e: active ? 3.45 : 0 });
    bench(f, 0.16, d * 0.44, true, deckY + 0.016);
    bench(f, 0.42, d * 0.64, false, deckY + 0.016);
    propBollards(f, [[tu0 + 0.08, d * 0.84], [heliU, d * 0.84], [tu1 + 0.04, d * 0.84]], deckY, LIFTED_STEEL);
    planterBox(f, w * 0.56, d * 0.76, deckY, 0.24, 0.09, trim);
    yardShrub(f, 0.36, d * 0.72, deckY, 0.045, SHRUB_GREEN);
    propVent(f, labMain[2] - 0.14, labMain[1] + 0.12, labTop + 0.02, trim);
  });
}

function buildEmergencyOpsCenter(lot: Lot): void {
  const { f, hu, hv } = lot;
  const { active, winLit, boarded } = lotLighting(lot);
  const s = f.b.s;
  const m = MARGIN + 0.02;
  const w = hu - m;
  const d = hv - m;

  const wall = weatherCol(lot, OPS_CONCRETE);
  const darkConcrete = weatherCol(lot, OPS_DARK);
  const steel = weatherCol(lot, LIFTED_STEEL);

  const deckY = groundPlaza(f, -w, -d, w, d, 0, {
    col: P.concrete[2],
    curb: P.concrete[0],
    lamps: false,
    benches: false,
    lit: active,
  });

  // Hardened chamfered 2F command bunker base
  const bu0 = -w * 0.85;
  const bu1 = w * 0.85;
  const bv0 = -d * 0.72;
  const bv1 = d * 0.54;
  const top1 = chamferedBlock(
    f,
    bu0,
    bv0,
    bu1,
    bv1,
    deckY + 0.016,
    2,
    0.1,
    {
      wall,
      trim: darkConcrete,
      roof: P.flatRoof[2],
      lit: winLit,
      boarded,
      office: false, // 24/7 Emergency Ops never blacks out at midnight
      clutter: false,
      wFrac: 0.42,
      bayW: 0.2,
    },
    Math.round(lot.r(21) * 1000)
  );
  ringBand(f, bu0, bv0, bu1, bv1, deckY + 0.016 + FLOOR_H * 1.25, 0.034, 0.014, OPS_STRIPE);
  roofEdge(f, bu0 + 0.04, bv0 + 0.04, bu1 - 0.04, bv1 - 0.04, top1 + 0.016, 0.028, OPS_STRIPE);

  // Brutalist concrete buttress fins anchoring the hardened bunker perimeter
  for (const fu of [-w * 0.6, -w * 0.28, w * 0.28, w * 0.6]) {
    f.box(s, fu, deckY + 0.016, bv1 + 0.012, 0.042, FLOOR_H * 1.9, 0.048, darkConcrete);
    f.box(s, fu, deckY + 0.016, bv0 - 0.012, 0.042, FLOOR_H * 1.9, 0.048, darkConcrete);
  }

  // Blast-hood entry canopy (+v) with hazard chevrons & command signboard
  f.box(s, 0, deckY + 0.016 + FLOOR_H * 0.9, bv1 + 0.075, 0.42, 0.038, 0.14, darkConcrete);
  if (active) {
    f.face(f.b.e, 0, bv1 + 0.146, 0, 1, -0.18, 0.18, deckY + 0.016 + FLOOR_H * 0.92, deckY + 0.016 + FLOOR_H * 0.92 + 0.018, OPS_STRIPE, 2.62, 0.002);
  }

  // Cantilevered chamfered Situation Room tier
  const su0 = -w * 0.5;
  const su1 = w * 0.5;
  const sv0 = -d * 0.44;
  const sv1 = d * 0.34;
  const top2 = chamferedBlock(
    f,
    su0,
    sv0,
    su1,
    sv1,
    top1 + 0.018,
    1,
    0.07,
    {
      wall: shade(wall, 0.94),
      trim: steel,
      roof: P.flatRoof[0],
      win: MED_GLASS,
      lit: winLit,
      boarded,
      office: false,
      clutter: false,
      bayW: 0.16,
    },
    Math.round(lot.r(22) * 1000)
  );
  if (active) {
    // Cool cyan tactical clerestory under-eave band (3.32 pure hue)
    f.face(f.b.e, 0, sv1 + 0.002, 0, 1, -w * 0.36, w * 0.36, top2 - 0.044, top2 - 0.03, TACTICAL_CYAN, 3.32, 0.004);
  }

  // 3-legged splayed lattice comms mast + ribbed geodesic radome + parabolic satcom dishes
  const mastU = -w * 0.24;
  const mastV = -d * 0.12;
  const mastBase = top2 + 0.018;
  f.cyl(f.b.m, mastU, mastBase, mastV, 0.022, 0.42, P.steel, 6, 0.01);
  for (let leg = 0; leg < 3; leg++) {
    const a = (leg / 3) * Math.PI * 2;
    f.cyl(f.b.m, mastU + Math.cos(a) * 0.042, mastBase, mastV + Math.sin(a) * 0.042, 0.009, 0.22, steel, 5);
  }
  f.cyl(s, mastU, mastBase + 0.28, mastV, 0.055, 0.014, steel, 8);
  // White geodesic radome with subtle 0.05 wash + dark structural ribs in detail
  f.cyl(s, w * 0.22, mastBase, -d * 0.08, 0.12, 0.04, steel, 8);
  floodWash(lot, FLOOD_SUBTLE_E, (bat) => {
    f.dome(bat, w * 0.22, mastBase + 0.042, -d * 0.08, 0.115, MED_WHITE, 10, 4, 0.95);
  });
  // Twin tilted satcom dishes + green telemetry LED
  f.cyl(s, w * 0.04, mastBase, sv1 - 0.1, 0.075, 0.04, MED_WHITE, 10, 0.02);
  if (active) {
    beacon(f, mastU, mastV, mastBase + 0.42, 0.045);
    f.box(f.b.e, w * 0.04, mastBase + 0.055, sv1 - 0.1, 0.016, 0.016, 0.016, TELEMETRY_GREEN, { e: 3.45 });
  }

  // Rear-left armored generator enclosure, compact solar deck & rooftop UAV H-pad
  const genY = top1 + 0.018;
  f.box(s, -w * 0.66, genY, -d * 0.45, 0.2, 0.095, 0.28, OPS_STRIPE);
  panels(f, w * 0.56, -d * 0.58, w * 0.8, -d * 0.14, genY + 0.004, 2, PV_BLUE, 0.2);
  emitHelipadMarkings(f, w * 0.68, genY, d * 0.26, 0.15, active);

  flagPole(f, w * 0.68, d * 0.72, deckY + 0.016, 0.3, OPS_STRIPE);
  for (const [lu, lv] of [[-w * 0.84, d * 0.76], [w * 0.84, d * 0.76], [-w * 0.84, -d * 0.76], [w * 0.84, -d * 0.76]]) {
    lampPost(f, lu, lv, deckY, 0.09, active);
  }

  detail(f, () => {
    // Radome ribs, dish receiver rings, mobile command lorry + 2nd command SUV + guard booth + barrier arm
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      f.box(f.b.m, w * 0.22 + Math.cos(a) * 0.112, mastBase + 0.042, -d * 0.08 + Math.sin(a) * 0.112, 0.008, 0.085, 0.008, DARK_CHARCOAL);
    }
    paint(f, -w * 0.78, bv1 + 0.08, -w * 0.12, d * 0.82, deckY + 0.008, BAY_ASPHALT);
    stripes(f, -w * 0.74, -w * 0.16, bv1 + 0.1, d * 0.78, deckY + 0.016, 2, 0.016, HELI_MARKING);
    lorry(f, -w * 0.56, d * 0.68, deckY + 0.016, true, MED_WHITE, OPS_STRIPE);
    f.box(active ? f.b.e : s, -w * 0.5, deckY + 0.088, d * 0.68, 0.018, 0.012, 0.045, AMBER_STROBE, { e: active ? 3.55 : 0 });
    f.box(s, -w * 0.28, deckY + 0.024, d * 0.68, 0.08, 0.042, 0.13, darkConcrete, { top: OPS_STRIPE });
    // Security gatehouse & striped barrier arm beside entry drive
    f.box(s, w * 0.36, deckY + 0.016, d * 0.72, 0.08, 0.075, 0.075, darkConcrete);
    f.box(s, w * 0.18, deckY + 0.048, d * 0.72, 0.26, 0.012, 0.012, BEACON_RED);
    propStripes(f, 0, bv1 + 0.01, 0, 1, -0.18, 0.18, deckY + 0.016, deckY + 0.036, 0.004);
    signBoard(f, 0, bv1 + 0.146, 0, 1, -0.14, 0.14, deckY + 0.016 + FLOOR_H * 0.96, deckY + 0.016 + FLOOR_H * 1.12, darkConcrete, OPS_STRIPE, 5, 0.004);
    propBollards(f, [[-0.26, d * 0.8], [0, d * 0.8], [0.26, d * 0.8]], deckY, steel);
    propRail(f, -w * 0.8, -d * 0.64, -w * 0.52, -d * 0.26, genY, steel, 0.032);
    propHoop(f, -w * 0.66, -d * 0.52, genY + 0.095, 0.03, 0.035, steel);
    propValve(f, -w * 0.58, -d * 0.42, genY + 0.095);
    propLadder(f, mastU + 0.025, mastV, 1, 0, mastBase, mastBase + 0.36, steel);
  });
}

function buildFireAviationBase(lot: Lot): void {
  const { f, hu, hv, era } = lot;
  const { active, winLit, boarded } = lotLighting(lot);
  const s = f.b.s;
  const m = MARGIN + 0.02;
  const w = hu - m;
  const d = hv - m;

  const isLegacy = era < 3;
  const red = weatherCol(lot, isLegacy ? P.bricks[0] : FIRE_RED);
  const cream = weatherCol(lot, isLegacy ? P.limestone[2] : FIRE_CREAM);
  const metalRoof = weatherCol(lot, isLegacy ? P.terracottaDark : FIRE_STEEL);

  const deckY = groundPlaza(f, -w, -d, w, d, 0, {
    col: P.concrete[1],
    curb: P.concrete[3],
    lamps: false,
    benches: false,
    lit: active,
  });

  // Left masonry hangar walls + TRUE curved ribbed barrel-vault hangar roof
  const hu0 = -w * 0.88;
  const hu1 = 0.04;
  const hv0 = -d * 0.78;
  const hv1 = d * 0.38;
  const hangarTop = windowedBlock(
    f,
    hu0,
    hv0,
    hu1,
    hv1,
    deckY + 0.016,
    1,
    {
      wall: cream,
      trim: red,
      roof: P.flatRoof[1],
      lit: winLit,
      boarded,
      clutter: false,
      blind: [0],
      bayW: 0.18,
    },
    Math.round(lot.r(31) * 1000)
  );

  // Recessed lifted hangar bay doors (+v) with backlit warm bay interior when active
  f.face(s, (hu0 + hu1) * 0.5, hv1 + 0.01, 0, 1, -0.28, 0.28, deckY + 0.016, deckY + 0.19, HANGAR_INTERIOR, 0, 0.004);
  ringBand(f, hu0, hv0, hu1, hv1, deckY + 0.016 + 0.19, 0.034, 0.012, red);
  if (active) {
    // Warm transom light bar, backlit interior bay wall glow & flanking steady red firehouse lanterns
    f.face(f.b.e, (hu0 + hu1) * 0.5, hv1 + 0.01, 0, 1, -0.22, 0.22, deckY + 0.04, deckY + 0.17, HANGAR_BACKLIT_WARM, 2.62, 0.006);
    f.face(f.b.e, (hu0 + hu1) * 0.5, hv1 + 0.012, 0, 1, -0.24, 0.24, deckY + 0.194, deckY + 0.214, HANGAR_TRANSOM_WARM, 2.68, 0.008);
    f.box(f.b.e, hu0 + 0.07, deckY + 0.16, hv1 + 0.022, 0.028, 0.032, 0.028, BEACON_RED, { e: 3.42 });
    f.box(f.b.e, hu1 - 0.07, deckY + 0.16, hv1 + 0.022, 0.028, 0.032, 0.028, BEACON_RED, { e: 3.42 });
  }

  // True curved barrel-vault roof + 5 proud steel arch ribs
  const vaultBase = hangarTop + 0.018;
  f.barrelV(s, hu0 + 0.01, hu1 - 0.01, hv0 + 0.01, hv1 - 0.01, vaultBase, 0.18, metalRoof, 12, 0, cream);
  for (let i = 0; i < 5; i++) {
    const rv = hv0 + 0.05 + (i / 4) * (hv1 - hv0 - 0.1);
    barrelRibV(f, s, hu0 + 0.008, hu1 - 0.008, rv - 0.014, rv + 0.014, vaultBase, 0.18, LIFTED_STEEL, 12, 0.008, -0.002);
  }

  // Rear-right 4F Hose / Air Traffic Control Tower with 360° glass cab + rotating radar bar
  const twU = w * 0.54;
  const twV = -d * 0.52;
  const twTop = windowedBlock(
    f,
    twU - 0.16,
    twV - 0.16,
    twU + 0.16,
    twV + 0.16,
    deckY + 0.016,
    4,
    {
      wall: red,
      trim: cream,
      roof: LIFTED_STEEL,
      lit: winLit,
      boarded,
      clutter: false,
      bayW: 0.14,
    },
    Math.round(lot.r(32) * 1000)
  );
  // 360° ATC observation deck cab + radar sweep bar
  f.cyl(s, twU, twTop + 0.016, twV, 0.2, 0.025, LIFTED_STEEL, 8);
  f.cyl(active ? f.b.e : f.b.g, twU, twTop + 0.042, twV, 0.175, 0.075, MED_GLASS, 8, 0.195, undefined, active ? 2.58 : 0);
  f.cyl(s, twU, twTop + 0.118, twV, 0.205, 0.025, cream, 8, 0.12);
  f.box(f.b.m, twU + 0.06, twTop + 0.148, twV, 0.16, 0.018, 0.03, LIFTED_STEEL);

  // Right tarmac helipad + upgraded rescue helicopter (split blades from central hub, never crossing!)
  const hpU = w * 0.48;
  const hpV = d * 0.26;
  const padY = deckY + 0.016;
  emitHelipadMarkings(f, hpU, padY, hpV, 0.27, active);

  const heliY = padY + 0.044;
  f.box(s, hpU, heliY, hpV, 0.088, 0.064, 0.19, red, { top: shade(red, 1.08) });
  // Angled cockpit glass nose
  f.box(f.b.g, hpU, heliY + 0.012, hpV + 0.105, 0.072, 0.042, 0.045, MED_GLASS, { e: active ? 2.24 : 0 });
  // Tapered tail boom & vertical fin
  f.box(s, hpU, heliY + 0.025, hpV - 0.14, 0.026, 0.028, 0.13, cream);
  f.box(s, hpU, heliY + 0.055, hpV - 0.195, 0.014, 0.05, 0.036, red);

  detail(f, () => {
    // Helicopter skids, dorsal cowling, central hub + 4 non-overlapping pitched rotor arms
    f.box(f.b.m, hpU - 0.048, heliY - 0.014, hpV, 0.012, 0.01, 0.17, LIFTED_STEEL);
    f.box(f.b.m, hpU + 0.048, heliY - 0.014, hpV, 0.012, 0.01, 0.17, LIFTED_STEEL);
    f.cyl(f.b.m, hpU, heliY + 0.066, hpV, 0.024, 0.022, LIFTED_STEEL, 8);
    const bladeY = heliY + 0.088;
    f.box(f.b.m, hpU - 0.105, bladeY, hpV, 0.14, 0.008, 0.016, LIFTED_STEEL);
    f.box(f.b.m, hpU + 0.105, bladeY, hpV, 0.14, 0.008, 0.016, LIFTED_STEEL);
    f.box(f.b.m, hpU, bladeY, hpV - 0.105, 0.016, 0.008, 0.14, LIFTED_STEEL);
    f.box(f.b.m, hpU, bladeY, hpV + 0.105, 0.016, 0.008, 0.14, LIFTED_STEEL);

    // Hangar windsock pole + twin foam hydrant monitors + fire truck + striping + fuel skid
    f.cyl(f.b.m, hu0 + 0.08, hangarTop + 0.018, hv1 - 0.08, 0.008, 0.11, LIFTED_STEEL, 6);
    f.cyl(s, hu0 + 0.11, hangarTop + 0.112, hv1 - 0.08, 0.015, 0.048, WINDSOCK_ORANGE, 6, 0.008);
    for (const fu of [hu0 + 0.04, hu1 - 0.04]) {
      f.cyl(s, fu, deckY + 0.016, hv1 + 0.16, 0.016, 0.048, FIRE_RED, 6);
      f.cyl(f.b.m, fu, deckY + 0.064, hv1 + 0.16, 0.01, 0.018, HELI_MARKING, 6);
    }
    paint(f, hu0 + 0.04, hv1 + 0.03, hu1 - 0.02, d * 0.84, deckY + 0.008, BAY_ASPHALT);
    stripes(f, hu0 + 0.08, hu1 - 0.06, hv1 + 0.05, d * 0.8, deckY + 0.016, 3, 0.02, HELI_MARKING);
    lorry(f, (hu0 + hu1) * 0.5 - 0.12, d * 0.64, deckY + 0.016, true, red, cream);
    propStripes(f, (hu0 + hu1) * 0.5, hv1, 0, 1, -0.28, -0.22, deckY + 0.016, deckY + 0.19, 0.005);
    propBollards(f, [[hu0 + 0.06, d * 0.84], [hu1, d * 0.84]], deckY, LIFTED_STEEL);
    propLadder(f, twU - 0.165, twV, -1, 0, deckY + 0.016, twTop, LIFTED_STEEL);
    propRail(f, twU - 0.19, twV - 0.19, twU + 0.19, twV + 0.19, twTop + 0.042, HELI_MARKING, 0.02);
    f.hcylU(f.b.s, w * 0.08, w * 0.34, -d * 0.68, deckY + 0.06, 0.045, MED_WHITE, 8);
    propValve(f, w * 0.21, -d * 0.6, deckY + 0.02);
  });
  farOnly(f, () => {
    f.box(s, hpU, heliY + 0.075, hpV, 0.22, 0.014, 0.04, LIFTED_STEEL);
  });

  if (active) {
    beacon(f, twU, twV, twTop + 0.145, 0.045);
    beacon(f, hpU + 0.21, hpV + 0.19, padY + 0.024, 0.025);
  }
  lampPost(f, -w * 0.82, d * 0.8, deckY, 0.09, active);
  lampPost(f, w * 0.82, d * 0.8, deckY, 0.09, active);
}

function buildPoliceHq(lot: Lot): void {
  const { f, hu, hv } = lot;
  const { active, winLit, boarded } = lotLighting(lot);
  const s = f.b.s;
  const m = MARGIN + 0.02;
  const w = hu - m;
  const d = hv - m;

  const wall = weatherCol(lot, P.limestone[2]);
  const blue = weatherCol(lot, POLICE_BLUE);
  const slate = weatherCol(lot, POLICE_SLATE);

  const deckY = groundPlaza(f, -w, -d, w, d, 0, {
    col: P.limestone[1],
    curb: P.limestone[0],
    planters: false,
    benches: false,
    lamps: false,
    lit: active,
  });

  // Grand U-shaped Precinct Palace (4F main block + two 3F projecting flanking wings)
  const { topY, wingTopY, courtRect } = uShapeCourtyardBlock(
    f,
    -w * 0.84,
    -d * 0.74,
    w * 0.84,
    d * 0.48,
    deckY + 0.016,
    4,
    {
      wall,
      trim: blue,
      roof: slate,
      lit: winLit,
      boarded,
      office: true,
      parapet: false,
      clutter: false,
      bayW: 0.15,
      piers: true,
      wingDepthFrac: 0.56,
      wingFloors: 3,
      seed: Math.round(lot.r(41) * 1000),
    }
  );

  // Twin octagonal front corner turrets (subtle architectural base collar wash) anchoring the flanking wings
  floodWash(lot, FLOOD_SUBTLE_E, (bat) => {
    for (const tu of [-w * 0.84, w * 0.84]) {
      f.cyl(bat, tu, deckY + 0.016, d * 0.46, 0.098, 0.036, wall, 8);
    }
  });
  cornerTurret(f, -w * 0.84, d * 0.46, deckY + 0.016, FLOOR_H * 3.15, 0.09, wall, blue, slate, winLit, 411, true);
  cornerTurret(f, w * 0.84, d * 0.46, deckY + 0.016, FLOOR_H * 3.15, 0.09, wall, blue, slate, winLit, 412, true);

  // Recessed Portico + ceremonial steps centered inside U-courtyard + police-blue perimeter ringBand
  const cw = (courtRect[2] - courtRect[0]) * 0.36;
  portico(f, -cw, cw, courtRect[1] + 0.12, 0.12, deckY + 0.016, FLOOR_H * 1.8, 4, wall, true, blue);
  f.box(s, 0, deckY + 0.016, courtRect[1] + 0.28, cw * 1.8, 0.018, 0.09, wall);
  f.box(s, 0, deckY + 0.034, courtRect[1] + 0.24, cw * 1.5, 0.018, 0.06, shade(wall, 0.96));
  ringBand(f, -w * 0.84, -d * 0.74, w * 0.84, d * 0.04, deckY + 0.016 + FLOOR_H * 3.45, 0.036, 0.012, blue);

  // Rooftop domeOnDrum & comms dish behind dome + skylights
  floodWash(lot, FLOOD_CROWN_E, (bat) => {
    f.cyl(bat, 0, topY + 0.018, -d * 0.34, 0.19, 0.05, blue, 12);
  });
  const domeTop = domeOnDrum(f, 0, -d * 0.34, topY + 0.068, 0.15, 0.075, wall, slate, true, winLit);
  f.cyl(s, 0, topY + 0.018, -d * 0.58, 0.065, 0.035, MED_WHITE, 10, 0.018);
  roofEdge(f, -w * 0.82, -d * 0.72, -w * 0.32, d * 0.44, wingTopY + 0.016, 0.02, blue);
  roofEdge(f, w * 0.32, -d * 0.72, w * 0.82, d * 0.44, wingTopY + 0.016, 0.02, blue);

  // Steady pure-sapphire precinct globes on steel posts flanking courtyard mouth
  for (const gu of [-0.26, 0.26]) {
    const gv = d * 0.56;
    f.cyl(f.b.m, gu, deckY + 0.016, gv, 0.01, 0.065, LIFTED_STEEL, 6);
    if (active) {
      f.box(f.b.e, gu, deckY + 0.088, gv, 0.032, 0.034, 0.032, PRECINCT_SAPPHIRE, { e: 3.58 });
    } else {
      f.box(s, gu, deckY + 0.088, gv, 0.032, 0.034, 0.032, PRECINCT_SAPPHIRE_DIM);
    }
  }

  flagPole(f, -w * 0.46, d * 0.72, deckY + 0.016, 0.3, POLICE_BLUE);
  flagPole(f, w * 0.46, d * 0.72, deckY + 0.016, 0.3, HELI_MARKING);
  if (active) {
    floodlights(lot, f, hu, hv, deckY, 2);
    beacon(f, 0, -d * 0.34, domeTop, 0.035);
  }
  lampPost(f, -w * 0.78, d * 0.78, deckY, 0.09, active);
  lampPost(f, w * 0.78, d * 0.78, deckY, 0.09, active);

  detail(f, () => {
    // Courtyard stone mosaic medallion, trimmed boxwood hedges & 3 patrol cruisers w/ steady R/B lightbars
    paint(f, -0.18, courtRect[1] + 0.36, 0.18, d * 0.48, deckY + 0.008, MOSAIC_TILE);
    yardShrub(f, -0.22, courtRect[1] + 0.24, deckY, 0.04, SHRUB_GREEN);
    yardShrub(f, 0.22, courtRect[1] + 0.24, deckY, 0.04, SHRUB_GREEN);

    const bays: Array<[number, number]> = [
      [-w * 0.66, d * 0.68],
      [w * 0.58, d * 0.68],
      [w * 0.76, d * 0.68],
    ];
    paint(f, w * 0.46, d * 0.54, w * 0.86, d * 0.84, deckY + 0.008, BAY_ASPHALT);
    paint(f, -w * 0.82, d * 0.54, -w * 0.5, d * 0.84, deckY + 0.008, BAY_ASPHALT);
    stripes(f, w * 0.48, w * 0.84, d * 0.56, d * 0.82, deckY + 0.016, 2, 0.014, MED_WHITE);
    for (const [cu, cv] of bays) {
      f.box(s, cu, deckY + 0.024, cv, 0.072, 0.038, 0.14, CRUISER_NAVY, { top: MED_WHITE });
      f.box(active ? f.b.e : s, cu - 0.014, deckY + 0.064, cv, 0.022, 0.01, 0.016, BEACON_RED, { e: active ? 3.45 : 0 });
      f.box(active ? f.b.e : s, cu + 0.014, deckY + 0.064, cv, 0.022, 0.01, 0.016, PRECINCT_SAPPHIRE, { e: active ? 3.45 : 0 });
    }
    propBollards(f, [[-0.18, d * 0.76], [0, d * 0.76], [0.18, d * 0.76]], deckY, LIFTED_STEEL);
    signBoard(f, 0, courtRect[1] + 0.14, 0, 1, -0.14, 0.14, deckY + FLOOR_H * 1.9, deckY + FLOOR_H * 2.08, blue, HELI_MARKING, 6, 0.004);
    propVent(f, -w * 0.56, -d * 0.46, wingTopY + 0.018, LIFTED_STEEL);
    // Force shields and blue banners on both wing fronts, lawmen's statues and urns by the court mouth
    for (const side of [-1, 1]) {
      const wu = side * (w * 0.84 + courtRect[2]) * 0.5;
      wallEmblem(f, wu, d * 0.48, 0, 1, 0, wingTopY - 0.055, 0.052, 'police', 0.035);
      wallBanner(f, wu, d * 0.48, 0, 1, 0, wingTopY - 0.12, 0.13, blue, 0.037);
      statue(f, side * 0.35, d * 0.88, deckY, 1.3, LIFTED_STEEL, wall);
      urn(f, side * (cw + 0.04), courtRect[1] + 0.2, deckY + 0.016, wall, 1.4);
      gardenBed(f, wu, d * 0.51, deckY, 0.12, 0.034, weatherCol(lot, rgb('#d9c9e8')), wall);
    }
  });
}

export const EMERGENCY_HEALTH_BUILDERS: Record<EmergencyHealthStructureType, (lot: Lot) => void> = {
  neighborhood_clinic: keepColours(buildNeighborhoodClinic),
  medical_research_center: keepColours(buildMedicalResearchCenter),
  emergency_ops_center: keepColours(buildEmergencyOpsCenter),
  fire_aviation_base: keepColours(buildFireAviationBase),
  police_hq: keepColours(buildPoliceHq),
};
