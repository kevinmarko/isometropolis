/**
 * Civic, transit, military, faith, culture & ruins 3D generators (22 types).
 * Upgraded to AD2/AD4 warm limestone/cream/brick/terracotta/slate PBR grammar.
 */
import { HIGHWAY_DECK_H } from '../coords3d.ts';
import { RAIL_GAUGE_HALF, RAIL_RAIL_HALF_W, RAIL_RAIL_HEIGHT } from '../roads/railGeom.ts';
import {
  type BuildingRot,
  elevatedRoadWorldSides,
  hasAdjacentElevatedRoad,
  resolveStationElevationMode,
} from '../../sim/stationAlignment.ts';
import { emitElevatedSkybridgeStubs, emitLotRailSegment } from './industrial.ts';
import {
  BEACON,
  ELEV_UNIT,
  FLOOR_H,
  MARGIN,
  P,
  Lot,
  RGB,
  V3,
  WIN_DAY,
  beacon,
  band,
  bench,
  brazier,
  car,
  clockFace,
  detail,
  domeOnDrum,
  fence,
  flagPole,
  fountain,
  hash01,
  hvac,
  isWaterTile,
  lampPost,
  lawn,
  localSides,
  mansard,
  orientedFrame,
  pad,
  portico,
  rgb,
  roofClutter,
  shade,
  weatherCol,
  windowRows,
  windowedBlock,
  WATER_Y,
} from './kit.ts';
import {
  BRICK,
  LIME_HI,
  LIME_LO,
  TEAL,
  TEAL_DARK,
  archFace,
  awning,
  cargoCrates,
  chamferedBlock,
  chimneyStack,
  cornice,
  groundPlaza,
  hShapeBlock,
  mooringBollard,
  pierPilings,
  pitchedRoof,
  plinth,
  seawallCoping,
  timberPiling,
  uShapeCourtyardBlock,
  waterfrontGangway,
} from './heroKit.ts';
import { floodlights } from './landmarks.ts';
import { buildCourthouse, buildMuseum, buildPostOffice, buildServicePlaza } from './civicExpansion.ts';
import { CIV, blueLamps, civicVariant, hoop, marinaReach, parasol, pinnacle, ringBand, smallBoat, type SmallBoatKind } from './civicKit.ts';

export type CivicStructureType =
  | 'town_hall'
  | 'mayors_manor'
  | 'hospital'
  | 'school'
  | 'university'
  | 'academy'
  | 'library'
  | 'campus_dorm'
  | 'science_hall'
  | 'campus_quad'
  | 'campus_field'
  | 'fire_station'
  | 'police_station'
  | 'transit_portal'
  | 'transit_depot'
  | 'metro_station'
  | 'train_station'
  | 'dock'
  | 'ferry_terminal'
  | 'shrine'
  | 'barracks'
  | 'watchtower'
  | 'citadel'
  | 'sea_fort'
  | 'amphitheater'
  | 'mage_tower'
  | 'ruins'
  | 'courthouse'
  | 'post_office'
  | 'museum'
  | 'service_plaza';

const GLASS_DAY = rgb('#86a2b4');
const GLASS_VAULT = rgb('#9fb7bf');
const DARK_RECESS = rgb('#1c2026');
const WARM_GLOW = rgb('#ffcf7a');
const WARM_LAMP = rgb('#f3e2b0');
const CREAM_SIGN = rgb('#e8dcc0');

/** Helper: emit a clean non-overlapping stepped masonry stoop with arch doorway on +v wall. */
function emitFrontEntry(
  f: Lot['f'],
  cu: number,
  wallV: number,
  y: number,
  halfW: number,
  doorH: number,
  trim: RGB,
  doorCol: RGB,
  litGlow = false
): void {
  const s = f.b.s;
  const stoopD = 0.024;
  // Stoop tucked 0.002 inside wall so zero coplanar face overlap with wall/plinth
  f.rbox(s, cu - halfW - 0.018, wallV - 0.002, cu + halfW + 0.018, wallV + stoopD, y, 0.028, shade(trim, 0.9), { top: trim });
  // Protruding arch portal surround
  f.rbox(s, cu - halfW - 0.01, wallV - 0.002, cu + halfW + 0.01, wallV + 0.014, y + 0.028, doorH + 0.014, trim);
  archFace(f, s, cu, wallV + 0.014, 0, 1, 0, halfW, y + 0.028, y + 0.028 + doorH, shade(trim, 1.04), 0, 0.003);
  archFace(
    f,
    litGlow ? f.b.e : s,
    cu,
    wallV + 0.014,
    0,
    1,
    0,
    halfW * 0.78,
    y + 0.028,
    y + 0.022 + doorH,
    litGlow ? WARM_GLOW : doorCol,
    litGlow ? 0.7 : 0,
    0.006
  );
}

/** Place a pitched-roof chimney near the ridge on the non-dormer slope so its base embeds cleanly. */
function ridgeChimney(
  u0: number,
  v0: number,
  u1: number,
  v1: number,
  col: RGB,
  o: { kind?: 'gable' | 'hip'; ridgeU?: boolean; avoidU?: [number, number] } = {}
): { u: number; v: number; col: RGB } {
  const du = u1 - u0;
  const dv = v1 - v0;
  const um = (u0 + u1) / 2;
  const vm = (v0 + v1) / 2;
  const ridgeU = o.ridgeU ?? du >= dv;
  const isHip = o.kind === 'hip';
  if (ridgeU) {
    const ridgeHalf = isHip ? Math.max(0, (du - dv) / 2) : du / 2;
    let u = isHip
      ? um + Math.min(0.14, Math.max(0.05, ridgeHalf * 0.5))
      : u1 - Math.min(0.18, du * 0.22);
    if (o.avoidU && u >= o.avoidU[0] && u <= o.avoidU[1]) {
      u = Math.min(u1 - 0.08, o.avoidU[1] + 0.06);
    }
    const v = vm - Math.min(0.085, dv * 0.13);
    return { u, v, col };
  }
  const ridgeHalf = isHip ? Math.max(0, (dv - du) / 2) : dv / 2;
  const u = um - Math.min(0.085, du * 0.13);
  const v = isHip
    ? vm - Math.min(0.16, Math.max(0.05, ridgeHalf * 0.45))
    : v0 + Math.min(0.22, dv * 0.24);
  return { u, v, col };
}

function buildTownHall(lot: Lot): void {
  const { f, hu, hv, era, lit, abandoned, damaged, civCol } = lot;
  const s = f.b.s;
  const boarded = abandoned || damaged;
  const wc = (c: RGB): RGB => weatherCol(lot, c);

  const plazaY = groundPlaza(f, -hu + 0.015, -hv + 0.015, hu - 0.015, hv - 0.015, 0, {
    col: wc(P.limestone[1]),
    curb: wc(P.limestone[2]),
    h: 0.01,
  });
  floodlights(lot, f, hu, hv, plazaY, 4);

  if (era <= 1) {
    // Timber-and-stone chieftain longhouse with articulated pitched roof & chimney
    const u0 = -hu + 0.09, u1 = hu - 0.09, v0 = -hv + 0.1, v1 = hv - 0.14;
    const baseTop = plinth(f, u0, v0, u1, v1, plazaY, 0.024, wc(P.limestone[3]), 0.008);
    const hallH = FLOOR_H * 1.35;
    f.rbox(s, u0, v0, u1, v1, baseTop, hallH, wc(P.timber), { top: wc(P.wood) });
    archFace(f, s, 0, v1, 0, 1, 0, 0.055, baseTop, baseTop + 0.12, wc(P.door), 0, 0.004);
    const rTop = pitchedRoof(f, u0, v0, u1, v1, baseTop + hallH, 0.14, wc(P.thatch), {
      kind: 'gable',
      ridgeU: true,
      overhang: 0.02,
      trim: wc(P.woodLight),
      gableWall: wc(P.timber),
      chimney: ridgeChimney(u0, v0, u1, v1, wc(P.limestone[3]), { kind: 'gable', ridgeU: true }),
    });
    if (!boarded) {
      brazier(f, -Math.min(0.18, hu * 0.34), v1 + 0.06, plazaY, 0.9, lit > 0);
      brazier(f, Math.min(0.18, hu * 0.34), v1 + 0.06, plazaY, 0.9, lit > 0);
      flagPole(f, 0, (v0 + v1) / 2, rTop, 0.13, civCol);
    }
    return;
  }

  if (civicVariant(lot, 2, 1) === 1) {
    townHallBelfry(lot, plazaY);
    return;
  }

  // Preserved AD4 Neoclassical City Hall identity: pale marble/limestone + TEAL dome + portico + plaza fountain
  const wall = wc(era >= 5 ? P.marble[0] : LIME_HI);
  const trim = wc(era >= 5 ? P.marble[2] : P.limestone[2]);
  const domeCol = wc(TEAL);
  const cuHalf = Math.min(0.24, hu * 0.42);
  const cu0 = -cuHalf, cu1 = cuHalf;
  const cv0 = -hv + 0.14, cv1 = Math.min(0.17, hv * 0.34);

  // Flanking wings (parapet: false so articulated TEAL_DARK hip roofs sit cleanly atop cornice)
  for (const side of [-1, 1]) {
    const wu0 = side < 0 ? -hu + 0.04 : cu1 + 0.004;
    const wu1 = side < 0 ? cu0 - 0.004 : hu - 0.04;
    const wv0 = cv0 + 0.05;
    const wv1 = cv1 - 0.05;
    if (wu1 - wu0 > 0.08 && wv1 - wv0 > 0.08) {
      const wTop = windowedBlock(f, wu0, wv0, wu1, wv1, plazaY, 2, {
        wall: wc(LIME_LO),
        trim,
        roof: wc(P.slate),
        bayW: 0.1,
        lit,
        boarded,
        shop: false,
        parapet: false,
        blind: [side < 0 ? 1 : 3],
      }, lot.tx * 71 + lot.ty + side);
      pitchedRoof(f, wu0, wv0, wu1, wv1, wTop, 0.065, wc(TEAL_DARK), {
        kind: 'hip',
        overhang: 0.012,
        trim,
      });
      if (side < 0 && wu1 - wu0 > 0.2) {
        // Civic clock tower on the outer wing: ashlar shaft, belfry arches, four clock faces, verdigris spire
        const ku0 = wu0 + 0.01, ku1 = ku0 + 0.15;
        const kv0 = wv1 - 0.17, kv1 = wv1 + 0.008; // proud of the wing window plane (wv1+0.004) so faces never coincide
        const kBase = wTop + 0.07;
        const kTop = kBase + 0.2;
        f.rbox(s, ku0, kv0, ku1, kv1, plazaY, kTop - plazaY, wc(LIME_HI), { top: trim });
        band(f, ku0, kv0, ku1, kv1, kBase, 0.022, 0.008, trim);
        band(f, ku0, kv0, ku1, kv1, kTop - 0.04, 0.034, 0.012, trim);
        const kcu = (ku0 + ku1) / 2, kcv = (kv0 + kv1) / 2;
        clockFace(f, kcu, kv1 + 0.002, 0, 1, kBase + 0.1, 0.04, lit > 0 && !boarded);
        clockFace(f, ku1 + 0.002, kcv, 1, 0, kBase + 0.1, 0.04, lit > 0 && !boarded);
        archFace(f, s, kcu, kv1, 0, 1, 0, 0.026, wTop - 0.065, wTop + 0.015, DARK_RECESS, 0, 0.004);
        f.hip(s, kcu, kTop, kcv, ku1 - ku0 + 0.025, kv1 - kv0 + 0.025, 0.2, wc(TEAL));
        f.cyl(f.b.m, kcu, kTop + 0.2, kcv, 0.005, 0.07, P.gold, 4);
      }
    }
  }

  const centerFloors = hu >= 0.85 && hv >= 0.85 ? 4 : 3;
  const topY = windowedBlock(f, cu0, cv0, cu1, cv1, plazaY, centerFloors, {
    wall,
    trim,
    roof: wc(P.slate),
    bayW: 0.1,
    piers: true,
    lit,
    boarded,
    shop: false,
  }, lot.tx * 71 + lot.ty);

  // Portico flush against central facade (v - depth === cv1 -> zero air gap, step heights clear 0.041 plinth)
  const portHalf = Math.min(0.2, cuHalf * 0.92);
  f.rbox(s, -portHalf - 0.06, cv1 - 0.002, portHalf + 0.06, cv1 + 0.18, plazaY, 0.012, shade(trim, 0.88));
  f.rbox(s, -portHalf - 0.04, cv1 - 0.002, portHalf + 0.04, cv1 + 0.15, plazaY + 0.012, 0.012, shade(trim, 0.93));
  portico(f, -portHalf, portHalf, cv1 + 0.115, 0.115, plazaY + 0.024, FLOOR_H * 1.75, 6, trim, true, wc(P.copperDark));

  // Raised square limestone attic pedestal clearing the 0.04 parapet before domeOnDrum
  const dCenterV = (cv0 + cv1) / 2 - 0.01;
  const attR = Math.min(0.185, cuHalf * 0.88);
  f.rbox(s, -attR, dCenterV - attR, attR, dCenterV + attR, topY, 0.044, trim);
  const dTop = domeOnDrum(f, 0, dCenterV, topY + 0.044, attR * 0.96, 0.12, trim, domeCol, true, boarded ? 0 : lit);

  // Clock face proud of cornice on upper facade
  f.box(s, 0, topY - 0.065, cv1 + 0.014, 0.092, 0.092, 0.024, trim);
  clockFace(f, 0, cv1 + 0.026, 0, 1, topY - 0.02, 0.036, lit > 0 && !boarded);

  if (!boarded) {
    fountain(f, 0, hv - 0.068, Math.min(0.05, hv * 0.08), plazaY, lit > 0);
    lampPost(f, -hu + 0.07, hv - 0.06, plazaY, 0.09, lit > 0);
    lampPost(f, hu - 0.07, hv - 0.06, plazaY, 0.09, lit > 0);
    lampPost(f, -Math.min(0.3, hu * 0.56), hv - 0.06, plazaY, 0.09, lit > 0);
    lampPost(f, Math.min(0.3, hu * 0.56), hv - 0.06, plazaY, 0.09, lit > 0);
    bench(f, -hu + 0.14, hv - 0.14, true, plazaY);
    bench(f, hu - 0.14, hv - 0.14, true, plazaY);
    flagPole(f, 0, dCenterV, dTop, 0.14, civCol);
  }
}

function buildMayorsManor(lot: Lot): void {
  const { f, hu, hv, era, lit, abandoned, damaged, civCol } = lot;
  const s = f.b.s;
  const boarded = abandoned || damaged;
  const wc = (c: RGB): RGB => weatherCol(lot, c);

  lawn(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(P.lawn));
  const gapF = Math.min(0.28, hu * 0.46);
  fence(f, -hu + 0.03, -hv + 0.03, hu - 0.03, hv - 0.03, 0.035, wc(P.steelDark), gapF);
  // Gate piers flanking entrance
  for (const side of [-1, 1]) {
    f.box(s, side * (gapF / 2 + 0.015), 0.008, hv - 0.033, 0.028, 0.058, 0.028, wc(P.limestone[2]));
  }

  const u0 = -hu + 0.09, u1 = hu - 0.09, v0 = -hv + 0.09;
  const v1 = hv >= 0.85 ? hv - 0.28 : hv - 0.18;
  // Paved walkway seated cleanly on lawn without intersecting portico steps or courtyard
  const walkV0 = era >= 2 && era <= 4 && hu >= 0.85 && hv >= 0.85
    ? v1
    : era <= 1
      ? v1 + 0.024
      : v1 + 0.105;
  pad(f, -gapF * 0.4, walkV0, gapF * 0.4, hv - 0.028, wc(P.paving), 0.008, 0.01);
  const ivory = wc(P.marble[0]);
  const seed = lot.tx * 73 + lot.ty;

  if (era <= 1) {
    const topY = windowedBlock(f, u0, v0, u1, v1, 0.008, 2, {
      wall: wc(P.stucco[0]),
      trim: wc(P.timber),
      roof: wc(P.terracotta),
      bayW: 0.14,
      lit,
      boarded,
      parapet: false,
    }, seed);
    const rTop = pitchedRoof(f, u0, v0, u1, v1, topY, 0.11, wc(P.terracotta), {
      kind: 'hip',
      overhang: 0.018,
      dormers: hu >= 0.8 ? 3 : 2,
      lit: boarded ? 0 : lit,
      seed,
      trim: wc(P.woodLight),
      chimney: ridgeChimney(u0, v0, u1, v1, wc(P.bricks[0]), { kind: 'hip' }),
    });
    emitFrontEntry(f, 0, v1, 0.008, 0.045, 0.1, wc(P.timber), wc(P.door), !boarded && lit > 0);
    if (!boarded) flagPole(f, 0, (v0 + v1) / 2, rTop, 0.12, civCol);
    return;
  }

  if (era >= 5) {
    const topY = chamferedBlock(f, u0, v0, u1, v1, 0.008, 3, Math.min(0.08, (u1 - u0) * 0.12), {
      wall: wc(P.modern[0]),
      trim: ivory,
      roof: wc(P.flatRoof[0]),
      win: GLASS_DAY,
      bayW: 0.15,
      lit,
      boarded,
      piers: true,
    }, seed);
    roofClutter(f, u0 + 0.04, v0 + 0.04, u1 - 0.04, v1 - 0.04, topY, seed, { green: true, wall: ivory });
    const portHalf = Math.min(0.15, (u1 - u0) * 0.25);
    portico(f, -portHalf, portHalf, v1 + 0.075, 0.075, 0.008, FLOOR_H * 1.4, 4, ivory, true, wc(P.copper));
    if (!boarded) {
      lampPost(f, -gapF / 2 - 0.04, hv - 0.07, 0.008, 0.085, lit > 0);
      lampPost(f, gapF / 2 + 0.04, hv - 0.07, 0.008, 0.085, lit > 0);
      if (hv >= 0.85) fountain(f, 0, hv - 0.11, 0.052, 0.018, lit > 0);
    }
    return;
  }

  const brick = wc(P.bricks[0]);
  let topY: number;
  let roofU0 = u0, roofV0 = v0, roofU1 = u1, roofV1 = v1;
  if (hu >= 0.85 && hv >= 0.85) {
    const uRes = uShapeCourtyardBlock(f, u0, v0, u1, v1, 0.008, 2, {
      wall: brick,
      trim: ivory,
      roof: wc(P.slateDark),
      bayW: 0.15,
      lit,
      boarded,
      courtyardCol: wc(P.paving),
      seed,
    });
    topY = uRes.topY + 0.04; // clear uShape parapet on rear pavilion
    roofV1 = v0 + (v1 - v0) * 0.48;
    // Note: flanking wings are flat-roofed with roofClutter or low trim
    roofClutter(f, u0 + 0.02, roofV1 + 0.02, u0 + (u1 - u0) * 0.28, v1 - 0.02, uRes.wingTopY, seed + 5, { wall: ivory });
    if (!boarded) {
      const [cu0, cv0, cu1, cv1] = uRes.courtRect;
      fountain(f, (cu0 + cu1) / 2, (cv0 + cv1) / 2, 0.07, 0.015, lit > 0);
    }
  } else {
    topY = windowedBlock(f, u0, v0, u1, v1, 0.008, 2, {
      wall: brick,
      trim: ivory,
      roof: wc(P.slateDark),
      bayW: 0.14,
      lit,
      boarded,
      parapet: false,
    }, seed);
  }

  // Real sloped mansard roof + dormers + twin chimneys + grounded cupola
  const mTop = mansard(f, roofU0, roofV0, roofU1, roofV1, topY, 0.075, wc(P.slateDark), boarded ? 0 : lit, seed);
  chimneyStack(f, roofU0 + 0.07, roofV0 + 0.07, topY + 0.03, 0.095, brick, 0.036);
  chimneyStack(f, roofU1 - 0.07, roofV0 + 0.07, topY + 0.03, 0.095, brick, 0.036);

  // Portico flush against front wall (v1) and steps clearing fence (v1 + 0.08 + 0.03 = hv - 0.07 < hv - 0.036)
  const portHalf = Math.min(0.15, (u1 - u0) * 0.26);
  const pV = hu >= 0.85 && hv >= 0.85 ? roofV1 + 0.075 : v1 + 0.075;
  portico(f, -portHalf, portHalf, pV, 0.075, 0.008, FLOOR_H * 1.4, 4, ivory, true, wc(P.slate));
  domeOnDrum(f, 0, (roofV0 + roofV1) / 2, mTop, Math.min(0.09, (roofU1 - roofU0) * 0.18), 0.042, ivory, wc(P.copper), false, boarded ? 0 : lit);

  if (!boarded) {
    if (hv >= 0.85) {
      fountain(f, 0, hv - 0.11, 0.045, 0.018, lit > 0);
    } else {
      for (const side of [-1, 1]) {
        const pu = side * (gapF / 2 + 0.07);
        f.box(s, pu, 0.008, hv - 0.09, 0.036, 0.018, 0.036, ivory);
        f.box(s, pu, 0.026, hv - 0.09, 0.028, 0.016, 0.028, P.hedge);
      }
    }
    lampPost(f, -gapF / 2 - 0.03, hv - 0.065, 0.008, 0.085, lit > 0);
    lampPost(f, gapF / 2 + 0.03, hv - 0.065, 0.008, 0.085, lit > 0);
    flagPole(f, roofU1 - 0.08, roofV1 - 0.08, mTop, 0.12, civCol);
  }
}

function buildHospital(lot: Lot): void {
  const { f, hu, hv, era, level, lit, abandoned, damaged } = lot;
  const s = f.b.s;
  const boarded = abandoned || damaged;
  const wc = (c: RGB): RGB => weatherCol(lot, c);
  const seed = lot.tx * 79 + lot.ty;

  const plazaY = groundPlaza(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, 0, {
    col: wc(P.concrete[2]),
    curb: wc(P.concrete[1]),
    h: 0.008,
  });

  const u0 = -hu + MARGIN, u1 = hu - MARGIN, v0 = -hv + MARGIN, v1 = hv - MARGIN;

  if (era <= 2) {
    // Timber & stucco monastic infirmary with terracotta pitched roof + courtyard
    const wall = wc(P.stucco[0]);
    const trim = wc(P.limestone[2]);
    const splitV = v0 + (v1 - v0) * 0.48;
    const topM = windowedBlock(f, u0, v0, u1, splitV, plazaY, 2, {
      wall,
      trim,
      roof: wc(P.terracotta),
      bayW: 0.14,
      lit,
      boarded,
      parapet: false,
    }, seed);
    pitchedRoof(f, u0, v0, u1, splitV, topM, 0.1, wc(P.terracotta), {
      kind: 'gable',
      overhang: 0.016,
      dormers: 2,
      lit: boarded ? 0 : lit,
      seed,
      trim,
      chimney: ridgeChimney(u0, v0, u1, splitV, wc(P.bricks[0]), { kind: 'gable' }),
    });
    const wU1 = u0 + (u1 - u0) * 0.44;
    const topW = windowedBlock(f, u0 + 0.004, splitV + 0.002, wU1, v1 - 0.04, plazaY, 1, {
      wall: shade(wall, 0.97),
      trim,
      roof: wc(P.terracottaDark),
      lit,
      boarded,
      parapet: false,
      blind: [2],
    }, seed + 9);
    pitchedRoof(f, u0 + 0.004, splitV + 0.002, wU1, v1 - 0.04, topW, 0.07, wc(P.terracottaDark), {
      kind: 'hip',
      ridgeU: false,
      overhang: 0.012,
      trim,
    });
    if (!boarded) {
      bench(f, (wU1 + u1) / 2, (splitV + v1) / 2, true, plazaY);
      lampPost(f, u1 - 0.06, v1 - 0.05, plazaY, 0.085, lit > 0);
    }
    return;
  }

  if (era === 3) {
    // Brick & limestone classical pavilion hospital with slate pitched roofs & cupola
    const brick = wc(P.bricks[0]);
    const trim = wc(LIME_HI);
    const hRes = hShapeBlock(f, u0, v0, u1, v1 - 0.04, plazaY, 2, {
      wall: brick,
      trim,
      roof: wc(P.slate),
      bayW: 0.14,
      lit,
      boarded,
      seed,
    });
    const midTop = hRes.bridgeTopY;
    const cupR = Math.min(0.11, (u1 - u0) * 0.18);
    f.rbox(s, -cupR, -cupR * 0.8, cupR, cupR * 0.8, midTop, 0.09, trim);
    domeOnDrum(f, 0, 0, midTop + 0.09, cupR * 0.78, 0.04, trim, wc(TEAL), false, boarded ? 0 : lit);
    roofClutter(f, u0, v0, u0 + (u1 - u0) * 0.31, v1 - 0.04, hRes.topY, seed + 7, { wall: brick });
    if (!boarded) {
      lampPost(f, -0.14, v1, plazaY, 0.085, lit > 0);
      lampPost(f, 0.14, v1, plazaY, 0.085, lit > 0);
    }
    return;
  }

  if (civicVariant(lot, 2, 4) === 1) {
    hospitalTwinSlab(lot, plazaY);
    return;
  }

  // Era >= 4: Modern clinical podium + grounded ambulance portico + slate-glass tower + elevated helipad
  const white = wc(P.white);
  const trim = wc(P.limestone[2]);
  const pv1 = v1 - 0.04;
  const pTop = windowedBlock(f, u0, v0, u1, pv1, plazaY, 2, {
    wall: white,
    trim: wc(P.concrete[1]),
    roof: wc(rgb('#b8c9c6')),
    bayW: 0.15,
    lit,
    boarded,
  }, seed);

  // Grounded 2-column ambulance canopy at +v entrance (zero floating, stays inside hv)
  const canHalf = Math.min(0.14, (u1 - u0) * 0.24);
  const canY = plazaY + FLOOR_H * 1.15;
  f.rbox(s, -canHalf, pv1 - 0.002, canHalf, pv1 + 0.055, canY, 0.018, wc(P.red));
  for (const cu of [-canHalf + 0.018, canHalf - 0.018]) {
    f.cyl(f.b.m, cu, plazaY, pv1 + 0.042, 0.008, canY - plazaY, P.steel, 6);
  }
  if (!boarded && lit > 0) {
    f.box(f.b.e, 0, canY + 0.004, pv1 + 0.056, canHalf * 1.1, 0.01, 0.004, WARM_LAMP, { e: 1 });
  }

  // Inpatient tower with AD2/AD4 slate-blue glass
  const ins = Math.min(0.11, (u1 - u0) * 0.18);
  const insV = Math.min(0.1, (pv1 - v0) * 0.18);
  const tu0 = u0 + ins, tu1 = u1 - ins, tv0 = v0 + insV, tv1 = pv1 - insV - 0.02;
  const tFl = 3 + level;
  const tTop = windowedBlock(f, tu0, tv0, tu1, tv1, pTop, tFl, {
    wall: wc(P.modern[0]),
    trim,
    roof: wc(rgb('#c4d2cf')),
    win: GLASS_DAY,
    lit,
    boarded,
    piers: true,
  }, lot.tx * 83 + lot.ty);

  // Non-overlapping 3-piece red medical cross on proud white backing plaque
  f.box(s, 0, tTop - 0.11, tv1 + 0.008, 0.125, 0.125, 0.012, white);
  const crossV = tv1 + 0.016;
  f.box(s, 0, tTop - 0.152, crossV, 0.028, 0.088, 0.006, P.red);
  f.box(s, -0.029, tTop - 0.122, crossV, 0.03, 0.028, 0.006, P.red);
  f.box(s, 0.029, tTop - 0.122, crossV, 0.03, 0.028, 0.006, P.red);

  // Elevated helipad plinth clearing the 0.04 parapet cleanly (hY = tTop + 0.048)
  const hR = Math.min(0.15, (tu1 - tu0) * 0.36, (tv1 - tv0) * 0.36);
  f.cyl(s, 0, tTop, (tv0 + tv1) / 2, hR, 0.048, wc(P.concrete[0]), 12);
  const hY = tTop + 0.048;
  const hcV = (tv0 + tv1) / 2;
  // Non-overlapping 3-bar 'H' marking on helipad deck
  const barLen = hR * 0.65;
  const barOff = hR * 0.28;
  f.box(s, -barOff, hY, hcV, 0.018, 0.005, barLen, P.red);
  f.box(s, barOff, hY, hcV, 0.018, 0.005, barLen, P.red);
  f.box(s, 0, hY, hcV, barOff * 2 - 0.018, 0.005, 0.018, P.red);

  // Grounded helipad perimeter beacons (always present; emissive only when lit)
  const bOff = hR * 0.68;
  for (const [bu, bv] of [[-bOff, hcV - bOff], [bOff, hcV + bOff]]) {
    f.box(f.b.m, bu, hY, bv, 0.018, 0.006, 0.018, P.steelDark);
    f.box(lit > 0 && !boarded ? f.b.e : s, bu, hY + 0.006, bv, 0.014, 0.012, 0.014, lit > 0 && !boarded ? BEACON : P.steelDark, lit > 0 && !boarded ? { e: 1 } : {});
  }

  if (!boarded) {
    lampPost(f, -hu + 0.07, hv - 0.05, plazaY, 0.085, lit > 0);
    lampPost(f, hu - 0.07, hv - 0.05, plazaY, 0.085, lit > 0);
  }
}

function buildSchool(lot: Lot): void {
  const { f, hu, hv, era, r, lit, abandoned, damaged, civCol } = lot;
  const s = f.b.s;
  const boarded = abandoned || damaged;
  const wc = (c: RGB): RGB => weatherCol(lot, c);
  const seed = lot.tx * 89 + lot.ty;

  const plazaY = groundPlaza(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, 0, {
    col: wc(P.paving),
    curb: wc(P.limestone[2]),
    h: 0.008,
  });

  if (era >= 2 && civicVariant(lot, 2, 5) === 1) {
    schoolLPlan(lot, plazaY);
    return;
  }

  const u0 = -hu + MARGIN, u1 = hu - MARGIN, v0 = -hv + MARGIN, v1 = hv - MARGIN - 0.07;
  const brick = wc(era <= 2 ? P.stucco[0] : BRICK);
  const trim = wc(era <= 2 ? P.timber : LIME_HI);
  const roofCol = wc(era <= 2 ? P.terracotta : P.slateDark);

  const topY = windowedBlock(f, u0, v0, u1, v1, plazaY, 2, {
    wall: brick,
    trim,
    roof: roofCol,
    bayW: 0.14,
    lit,
    boarded,
    parapet: false,
  }, seed);

  pitchedRoof(f, u0, v0, u1, v1, topY, 0.11, roofCol, {
    kind: 'gable',
    overhang: 0.018,
    dormers: hu >= 0.8 ? 3 : 2,
    lit: boarded ? 0 : lit,
    seed,
    trim,
    gableWall: brick,
    chimney: ridgeChimney(u0, v0, u1, v1, wc(BRICK), { kind: 'gable', avoidU: [-0.09, 0.09] }),
  });

  // Grounded stone stoop + arched entrance clearly above plinth
  emitFrontEntry(f, 0, v1, plazaY, 0.044, 0.095, trim, wc(P.door));

  // Central cupola / bell tower grounded cleanly on topY slab inside ridge
  const cv = (v0 + v1) / 2;
  f.box(s, 0, topY, cv, 0.14, 0.21, 0.14, trim);
  const cTop = pitchedRoof(f, -0.072, cv - 0.072, 0.072, cv + 0.072, topY + 0.21, 0.1, wc(TEAL), {
    kind: 'hip',
    overhang: 0.012,
    trim,
  });
  f.cyl(f.b.m, 0, cTop, cv, 0.005, 0.05, P.gold, 5, 0.001);
  clockFace(f, 0, cv + 0.07, 0, 1, topY + 0.15, 0.03, lit > 0 && !boarded);

  if (!boarded) {
    f.tree(-hu + 0.09, hv - 0.08, 0.48, r(1));
    bench(f, -hu + 0.2, hv - 0.07, true, plazaY);
    lampPost(f, 0.14, hv - 0.06, plazaY, 0.08, lit > 0);
    flagPole(f, hu - 0.1, hv - 0.07, plazaY, 0.16, civCol);
  }
}

/** Cloister arcade columns & pent roofs along the inner courtyard walls of a university's two flanking wings (detail LOD). */
function cloisterArcades(
  f: Lot['f'],
  trim: RGB,
  roofCol: RGB,
  u0: number,
  u1: number,
  wingW: number,
  backV1: number,
  v1: number,
  qU0: number,
  qU1: number,
  qV0: number,
  qV1: number
): void {
  const s = f.b.s;
  if (!(qU1 - qU0 >= 0.24 && qV1 - qV0 >= 0.22)) return;
  detail(f, () => {
    const arcDepth = 0.036;
    const arcY = FLOOR_H * 0.92;
    const arcV0 = backV1 + 0.055;
    const arcV1 = v1 - 0.03;
    if (arcV1 - arcV0 < 0.1) return;
    const posts = Math.max(3, Math.min(7, Math.round((arcV1 - arcV0) * 9)));
    for (const side of [-1, 1]) {
      const innerU = side < 0 ? u0 + wingW + arcDepth : u1 - wingW - arcDepth;
      const roofU0 = side < 0 ? u0 + wingW + 0.003 : u1 - wingW - arcDepth - 0.006;
      const roofU1 = side < 0 ? u0 + wingW + arcDepth + 0.006 : u1 - wingW - 0.003;
      f.rbox(s, roofU0, arcV0, roofU1, arcV1, arcY, 0.014, roofCol);
      for (let i = 0; i < posts; i++) {
        const pv = arcV0 + 0.016 + ((arcV1 - arcV0 - 0.032) * i) / Math.max(1, posts - 1);
        f.cyl(s, innerU, 0.012, pv, 0.008, arcY - 0.012, trim, 6);
      }
    }
  });
}

/** Limestone corner quoins on the street corners of a university's wings (call inside detail()). */
function wingQuoins(f: Lot['f'], trim: RGB, u0: number, u1: number, v1: number): void {
  const s = f.b.s;
  for (let qi = 0; qi < 4; qi++) {
    const qy = 0.02 + qi * 0.048;
    f.box(s, u0 - 0.003, qy, v1 + 0.003, 0.016, 0.024, 0.016, trim);
    f.box(s, u1 + 0.003, qy, v1 + 0.003, 0.016, 0.024, 0.016, trim);
  }
}

/**
 * Ceremonial gatehouse pavilions flanking the street front of a 3x3 / 4x4 university (min half-extent >= 1.25), with
 * limestone entrance pillars between them. Shared by the classical and Gothic variants.
 */
function universityGatehouses(
  lot: Lot,
  o: { u0: number; u1: number; v1: number; qU0: number; qU1: number; wall: RGB; trim: RGB; roofCol: RGB; seed: number; pinnacles: boolean }
): void {
  const { f, hu, hv, lit, abandoned, damaged } = lot;
  const s = f.b.s;
  const boarded = abandoned || damaged;
  if (Math.min(hu, hv) < 1.25) return;
  const gateW = Math.min(0.42, (o.qU1 - o.qU0) * 0.28);
  const gateV0 = o.v1 + 0.045;
  const gateV1 = hv - 0.06;
  if (!(gateV1 - gateV0 >= 0.14 && gateW >= 0.16)) return;
  for (const side of [-1, 1]) {
    const gu0 = side < 0 ? o.u0 + 0.02 : o.u1 - 0.02 - gateW;
    const gu1 = side < 0 ? o.u0 + 0.02 + gateW : o.u1 - 0.02;
    const gTop = windowedBlock(f, gu0, gateV0, gu1, gateV1, 0.008, 1, {
      wall: shade(o.wall, 0.95), trim: o.trim, roof: o.roofCol, bayW: 0.14, lit, boarded, parapet: false,
    }, o.seed + (side < 0 ? 41 : 53));
    const rTop = pitchedRoof(f, gu0, gateV0, gu1, gateV1, gTop, 0.065, o.roofCol, { kind: 'hip', overhang: 0.012, trim: o.trim });
    if (o.pinnacles) {
      pinnacle(f, gu0 + 0.012, gTop, gateV1 - 0.006, 0.011, 0.075, o.trim);
      pinnacle(f, gu1 - 0.012, gTop, gateV1 - 0.006, 0.011, 0.075, o.trim);
      void rTop;
    }
  }
  // Ceremonial campus entrance pillars
  f.box(s, -0.14, 0.008, hv - 0.04, 0.042, 0.11, 0.042, o.trim);
  f.box(s, 0.14, 0.008, hv - 0.04, 0.042, 0.11, 0.042, o.trim);
}

function buildUniversity(lot: Lot): void {
  const { f, hu, hv, era, r, lit, abandoned, damaged } = lot;
  const s = f.b.s;
  const boarded = abandoned || damaged;
  const wc = (c: RGB): RGB => weatherCol(lot, c);
  const seed = lot.tx * 97 + lot.ty;

  lawn(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(P.lawn));
  if (era >= 2 && civicVariant(lot, 2, 6) === 1) {
    universityGothic(lot);
    return;
  }

  const u0 = -hu + MARGIN, u1 = hu - MARGIN, v0 = -hv + MARGIN, v1 = hv - MARGIN - 0.06;
  const du = u1 - u0, dv = v1 - v0;
  const wall = wc(era <= 2 ? LIME_LO : P.bricks[0]);
  const trim = wc(P.limestone[2]);
  const roofCol = wc(era <= 2 ? P.terracottaDark : P.slateDark);

  // U-shaped collegiate quadrangle: 3-floor rear hall + two 2-floor flanking wings (parapet: false)
  const backV1 = v0 + dv * 0.48;
  const wingW = du * 0.29;
  const topY = windowedBlock(f, u0, v0, u1, backV1, 0.008, 3, {
    wall,
    trim,
    roof: wc(P.slate),
    bayW: 0.14,
    piers: true,
    lit,
    boarded,
    parapet: false,
  }, seed);

  const wTopL = windowedBlock(f, u0 + 0.004, backV1 + 0.002, u0 + wingW, v1, 0.008, 2, {
    wall: shade(wall, 0.97),
    trim,
    roof: wc(P.slate),
    bayW: 0.14,
    lit,
    boarded,
    parapet: false,
    blind: [2],
  }, seed + 13);

  const wTopR = windowedBlock(f, u1 - wingW, backV1 + 0.002, u1 - 0.004, v1, 0.008, 2, {
    wall: shade(wall, 0.97),
    trim,
    roof: wc(P.slate),
    bayW: 0.14,
    lit,
    boarded,
    parapet: false,
    blind: [2],
  }, seed + 29);

  // Articulated pitched roofs on rear hall + flanking wings
  pitchedRoof(f, u0, v0, u1, backV1, topY, 0.12, roofCol, {
    kind: 'gable',
    overhang: 0.016,
    dormers: hu >= 0.8 ? 3 : 2,
    lit: boarded ? 0 : lit,
    seed,
    trim,
    gableWall: wall,
    chimney: ridgeChimney(u0, v0, u1, backV1, wall, {
      kind: 'gable',
      avoidU: [-du * 0.16 - 0.13, du * 0.22 + 0.08],
    }),
  });
  pitchedRoof(f, u0 + 0.004, backV1 + 0.002, u0 + wingW, v1, wTopL, 0.075, roofCol, {
    kind: 'gable',
    ridgeU: false,
    overhang: 0.012,
    trim,
    gableWall: shade(wall, 0.97),
  });
  pitchedRoof(f, u1 - wingW, backV1 + 0.002, u1 - 0.004, v1, wTopR, 0.075, roofCol, {
    kind: 'gable',
    ridgeU: false,
    overhang: 0.012,
    trim,
    gableWall: shade(wall, 0.97),
  });

  // Grounded crossing dome pedestal & tall 4-faced collegiate clock/bell tower seated solidly at topY on rear hall
  const ridgeV = (v0 + backV1) / 2;
  const domeU = -du * 0.16;
  const domeR = Math.min(0.11, du * 0.14);
  f.rbox(s, domeU - domeR * 1.15, ridgeV - domeR * 1.15, domeU + domeR * 1.15, ridgeV + domeR * 1.15, topY, 0.11, trim);
  domeOnDrum(f, domeU, ridgeV, topY + 0.11, domeR, 0.055, trim, wc(P.copper), true, boarded ? 0 : lit);

  const btU = du * 0.22;
  const btHalf = 0.066;
  const btH = 0.3;
  f.box(s, btU, topY, ridgeV, btHalf * 2, btH, btHalf * 2, trim);
  band(f, btU - btHalf, ridgeV - btHalf, btU + btHalf, ridgeV + btHalf, topY + btH * 0.56, 0.014, 0.007, shade(trim, 0.92));
  const btRoof = pitchedRoof(f, btU - btHalf - 0.004, ridgeV - btHalf - 0.004, btU + btHalf + 0.004, ridgeV + btHalf + 0.004, topY + btH, 0.125, wc(P.copper), {
    kind: 'hip',
    overhang: 0.01,
    trim,
  });
  f.cyl(f.b.m, btU, btRoof, ridgeV, 0.005, 0.06, P.gold, 5, 0.001);
  // Four-faced illuminated collegiate clock/bell tower
  const cfY = topY + btH * 0.76;
  clockFace(f, btU, ridgeV + btHalf + 0.003, 0, 1, cfY, 0.032, lit > 0 && !boarded);
  clockFace(f, btU, ridgeV - btHalf - 0.003, 0, -1, cfY, 0.032, lit > 0 && !boarded);
  clockFace(f, btU + btHalf + 0.003, ridgeV, 1, 0, cfY, 0.032, lit > 0 && !boarded);
  clockFace(f, btU - btHalf - 0.003, ridgeV, -1, 0, cfY, 0.032, lit > 0 && !boarded);

  // Stepped classical portico on the main hall facing the quad + cloistered courtyard arcades along inner wings
  const qU0 = u0 + wingW + 0.004, qU1 = u1 - wingW - 0.004;
  const qV0 = backV1 + 0.004, qV1 = v1 + 0.03;
  const portHalf = Math.min(0.16, (qU1 - qU0) * 0.36);
  if (portHalf >= 0.06) {
    portico(f, -portHalf, portHalf, backV1 + 0.044, 0.044, 0.012, FLOOR_H * 1.45, 4, trim, true, roofCol);
  }
  const ivyCol = wc(rgb('#2e5f30'));
  detail(f, () => {
    cloisterArcades(f, trim, roofCol, u0, u1, wingW, backV1, v1, qU0, qU1, qV0, qV1);
    // Climbing ivy trellises & limestone corner quoins on collegiate brick wings
    f.box(s, u0 - 0.004, 0.014, (backV1 + v1) * 0.5, 0.006, FLOOR_H * 1.4, (v1 - backV1) * 0.36, ivyCol);
    f.box(s, u1 + 0.004, 0.014, (backV1 + v1) * 0.45, 0.006, FLOOR_H * 1.25, (v1 - backV1) * 0.32, ivyCol);
    wingQuoins(f, trim, u0, u1, v1);
  });

  // Paved central quadrangle courtyard + fountain / founder's bronze monument + benches
  if (qU1 - qU0 > 0.12 && qV1 - qV0 > 0.12) {
    const quadY = groundPlaza(f, qU0, qV0, qU1, qV1, 0.008, {
      col: wc(P.paving),
      curb: trim,
      h: 0.006,
      fountain: !boarded && qU1 - qU0 >= 0.28,
      lit: lit > 0,
    });
    // Founder's collegiate bronze statue on a stone plinth in the quad
    if (qU1 - qU0 >= 0.28) {
      const midU = (qU0 + qU1) * 0.5;
      const midV = (qV0 + qV1) * 0.5;
      f.box(s, midU, quadY + 0.042, midV, 0.048, 0.045, 0.048, trim);
      f.cyl(f.b.m, midU, quadY + 0.087, midV, 0.016, 0.068, wc(P.copperDark), 6, 0.009);
    }
    if (!boarded) {
      bench(f, (qU0 + qU1) / 2, qV0 + 0.06, true, quadY);
      lampPost(f, qU0 + 0.045, qV1 - 0.04, quadY, 0.085, lit > 0);
      lampPost(f, qU1 - 0.045, qV1 - 0.04, quadY, 0.085, lit > 0);
    }
  }

  // Multi-hall quadrangle composition on large 3x3 / 4x4 university campuses: ceremonial gatehouse pavilions
  universityGatehouses(lot, { u0, u1, v1, qU0, qU1, wall, trim, roofCol, seed, pinnacles: false });

  if (!boarded) {
    f.tree(-hu + 0.12, hv - 0.08, 0.42, r(2));
    f.tree(hu - 0.12, hv - 0.08, 0.42, r(3));
  }
}

function buildAcademy(lot: Lot): void {
  const { f, hu, hv, era, r, lit, abandoned, damaged } = lot;
  const s = f.b.s, m = f.b.m;
  const boarded = abandoned || damaged;
  const wc = (c: RGB): RGB => weatherCol(lot, c);
  const seed = lot.tx * 101 + lot.ty;

  const plazaY = groundPlaza(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, 0, {
    col: wc(P.limestone[1]),
    curb: wc(P.limestone[2]),
    h: 0.008,
    planters: !boarded,
    lamps: !boarded,
    lit: lit > 0,
  });

  const u0 = -hu + MARGIN, u1 = hu - MARGIN, v0 = -hv + MARGIN, v1 = hv - MARGIN - 0.05;
  if (era >= 2 && civicVariant(lot, 2, 7) === 1) {
    libraryAlt(lot, plazaY, u0, v0, u1, v1);
    return;
  }

  if (era >= 4) {
    // Modern Science Academy & Planetarium (AD2/AD4 slate glass + limestone, zero banned hex)
    const wall = wc(P.modern[0]);
    const trim = wc(P.limestone[2]);
    const topY = chamferedBlock(f, u0, v0, u1, v1, plazaY, 2, Math.min(0.11, (u1 - u0) * 0.16), {
      wall,
      trim,
      roof: wc(P.flatRoof[0]),
      win: GLASS_DAY,
      lit,
      boarded,
      piers: true,
    }, seed);
    const cv = (v0 + v1) / 2;
    const dr = Math.min(0.22, (u1 - u0) * 0.3, (v1 - v0) * 0.32);
    // Raised octagonal observatory plinth + slate/copper dome
    f.cyl(s, 0, topY, cv, dr * 1.15, 0.024, trim, 8);
    const dTop = domeOnDrum(f, 0, cv, topY + 0.024, dr, 0.065, wall, wc(P.copperDark), false, boarded ? 0 : lit);
    // Grounded meridian shutter rib along dome apex (no floating box)
    f.box(m, 0, topY + 0.024 + 0.03 + 0.065 + 0.015, cv + dr * 0.45, 0.026, dr * 0.8, dr * 0.7, P.steelDark);
    void dTop;
    emitFrontEntry(f, 0, v1, plazaY, 0.048, 0.095, trim, wc(P.door));
    return;
  }

  // Classical Observatory / Lyceum (grounded pedestal clears 0.04 parapet)
  const wall = wc(P.limestone[2]);
  const trim = wc(P.limestone[3]);
  const topY = windowedBlock(f, u0, v0, u1, v1 - 0.04, plazaY, 2, {
    wall,
    trim,
    roof: wc(P.slate),
    piers: true,
    lit,
    boarded,
  }, seed);
  const cv = (v0 + v1 - 0.04) / 2;
  const dr = Math.min(0.2, (u1 - u0) * 0.28, (v1 - 0.04 - v0) * 0.3);
  f.rbox(s, -dr * 1.12, cv - dr * 1.12, dr * 1.12, cv + dr * 1.12, topY, 0.044, trim);
  domeOnDrum(f, 0, cv, topY + 0.044, dr, 0.08, wall, wc(TEAL), true, boarded ? 0 : lit);
  const portHalf = Math.min(0.16, (u1 - u0) * 0.26);
  portico(f, -portHalf, portHalf, v1 + 0.02, 0.06, plazaY, FLOOR_H * 1.35, 4, trim, true, wc(P.copper));
  if (!boarded) f.tree(-hu + 0.08, hv - 0.08, 0.44, r(4));
}

function buildFireStation(lot: Lot): void {
  const { f, hu, hv, lit, abandoned, damaged } = lot;
  const s = f.b.s, m = f.b.m;
  const boarded = abandoned || damaged;
  const wc = (c: RGB): RGB => weatherCol(lot, c);
  const seed = lot.tx * 103 + lot.ty;

  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(P.asphalt));
  const fireDesign = civicVariant(lot, 3, 2);
  if (fireDesign === 2 && lot.era >= 4) {
    fireStationModern(lot);
    return;
  }
  if (fireDesign >= 1) {
    fireStationCream(lot);
    return;
  }

  const u0 = -hu + MARGIN, u1 = hu - MARGIN, v0 = -hv + MARGIN, v1 = hv - MARGIN - 0.1;
  const brick = wc(BRICK);
  const white = wc(P.white);
  const towerW = Math.min(0.22, (u1 - u0) * 0.27);
  const splitU = u1 - towerW;
  const mainU1 = splitU - 0.004;

  const topY = windowedBlock(f, u0, v0, mainU1, v1, 0.008, 2, {
    wall: brick,
    trim: white,
    roof: wc(rgb('#a5503a')),
    bayW: 0.18,
    lit,
    boarded,
    blind: [1],
  }, seed);

  // Protruding twin garage bay portals (tucked -0.002 inside wall, zero coplanar overlap)
  const midU = (u0 + mainU1) / 2;
  const baySpan = Math.min(0.135, (mainU1 - u0) * 0.23);
  const bayHW = Math.min(0.095, (mainU1 - u0) * 0.16);
  for (const gu of [midU - baySpan, midU + baySpan]) {
    f.rbox(s, gu - bayHW - 0.014, v1 - 0.002, gu + bayHW + 0.014, v1 + 0.016, 0.008, 0.155, white);
    archFace(f, s, gu, v1 + 0.016, 0, 1, 0, bayHW, 0.008, 0.15, wc(P.red), 0, 0.003);
    f.face(s, gu, v1 + 0.016, 0, 1, -bayHW * 0.78, bayHW * 0.78, 0.042, 0.048, shade(P.red, 0.72), 0, 0.005);
    f.face(s, gu, v1 + 0.016, 0, 1, -bayHW * 0.78, bayHW * 0.78, 0.075, 0.081, shade(P.red, 0.72), 0, 0.005);
  }
  roofClutter(f, u0, v0, mainU1, v1, topY, seed, { wall: brick });

  // Separate hose-drying tower (no overlap with main hall) + pitched hip roof + grounded beacon
  const tU0 = splitU + 0.004;
  const tV1 = v0 + Math.min(0.24, (v1 - v0) * 0.68);
  const tTop = windowedBlock(f, tU0, v0, u1, tV1, 0.008, 4, {
    wall: brick,
    trim: white,
    roof: wc(rgb('#a5503a')),
    lit,
    boarded,
    parapet: false,
    blind: [3],
  }, lot.tx * 107 + lot.ty);
  const rTop = pitchedRoof(f, tU0, v0, u1, tV1, tTop, 0.08, wc(rgb('#a5503a')), {
    kind: 'hip',
    overhang: 0.012,
    trim: white,
  });
  const tCU = (tU0 + u1) / 2, tCV = (v0 + tV1) / 2;
  if (lit > 0 && !boarded) {
    beacon(f, tCU, tCV, rTop, 0.04);
  } else {
    f.cyl(m, tCU, rTop, tCV, 0.005, 0.04, P.steelDark, 5, 0.002);
    f.box(s, tCU, rTop + 0.04, tCV, 0.018, 0.018, 0.018, P.steelDark);
  }

  // Parked red fire engine with white ladder on front apron
  if (!boarded) {
    const fU = midU, fV = v1 + 0.062;
    f.box(m, fU, 0.014, fV, 0.11, 0.026, 0.04, P.red);
    f.box(f.b.g, fU + 0.03, 0.04, fV, 0.036, 0.014, 0.036, WIN_DAY);
    f.box(s, fU - 0.015, 0.04, fV, 0.068, 0.008, 0.022, P.white);
    lampPost(f, u1 - 0.04, hv - 0.05, 0.008, 0.085, lit > 0);
  }
}

function buildPoliceStation(lot: Lot): void {
  const { f, hu, hv, era, lit, abandoned, damaged } = lot;
  const s = f.b.s, m = f.b.m;
  const boarded = abandoned || damaged;
  const wc = (c: RGB): RGB => weatherCol(lot, c);
  const seed = lot.tx * 109 + lot.ty;

  const plazaY = groundPlaza(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, 0, {
    col: wc(P.paving),
    curb: wc(P.limestone[2]),
    h: 0.008,
  });

  const u0 = -hu + MARGIN, u1 = hu - MARGIN, v0 = -hv + MARGIN, v1 = hv - MARGIN - 0.09;
  const stone = wc(LIME_LO);
  const ltrim = wc(LIME_HI);

  if (era <= 2) {
    // Fortified magistrate watchhouse with slate pitched roof
    const topY = windowedBlock(f, u0, v0, u1, v1, plazaY, 2, {
      wall: stone,
      trim: wc(P.timber),
      roof: wc(P.slateDark),
      bayW: 0.15,
      lit,
      boarded,
      parapet: false,
    }, seed);
    pitchedRoof(f, u0, v0, u1, v1, topY, 0.1, wc(P.slateDark), {
      kind: 'hip',
      overhang: 0.016,
      trim: ltrim,
      chimney: ridgeChimney(u0, v0, u1, v1, wc(P.limestone[3]), { kind: 'hip' }),
    });
    emitFrontEntry(f, 0, v1, plazaY, 0.046, 0.095, ltrim, wc(P.door));
    if (!boarded) {
      brazier(f, -0.13, v1 + 0.05, plazaY, 0.85, lit > 0);
      brazier(f, 0.13, v1 + 0.05, plazaY, 0.85, lit > 0);
    }
    return;
  }

  if (era >= 3 && civicVariant(lot, 2, 3) === 1) {
    policeTurret(lot, plazaY, u0, v0, u1, v1);
    return;
  }

  const slateNavy = wc(P.slateDark);
  const topY = windowedBlock(f, u0, v0, u1, v1, plazaY, 2, {
    wall: stone,
    trim: ltrim,
    roof: wc(rgb('#6f8296')),
    bayW: 0.16,
    piers: true,
    lit,
    boarded,
  }, seed);

  const top2 = windowedBlock(f, u0 + 0.1, v0 + 0.08, u1 - 0.1, v1 - 0.08, topY, 1, {
    wall: shade(stone, 0.96),
    trim: ltrim,
    roof: wc(rgb('#7b8ea1')),
    lit,
    boarded,
  }, lot.tx * 113 + lot.ty);
  roofClutter(f, u0 + 0.1, v0 + 0.08, u1 - 0.1, v1 - 0.08, top2, seed + 11, { wall: stone });

  // Grounded slate-navy entrance portico canopy + arched entry + pillars
  emitFrontEntry(f, 0, v1, plazaY, 0.046, 0.095, ltrim, wc(P.door));
  const canHalf = Math.min(0.14, (u1 - u0) * 0.24);
  const canY = plazaY + FLOOR_H * 1.1;
  f.rbox(s, -canHalf, v1 - 0.002, canHalf, v1 + 0.058, canY, 0.018, slateNavy);
  for (const cu of [-canHalf + 0.018, canHalf - 0.018]) {
    f.cyl(m, cu, plazaY, v1 + 0.044, 0.008, canY - plazaY, P.steel, 6);
  }

  // Grounded radio mast + muted steel-blue precinct beacon (zero banned hex)
  const mastH = 0.18;
  f.cyl(m, 0, top2, (v0 + v1) / 2, 0.01, mastH, P.steel, 6);
  const beaconCol = lit > 0 && !boarded ? rgb('#7c9fbd') : P.steelDark;
  f.box(lit > 0 && !boarded ? f.b.e : s, 0, top2 + mastH, (v0 + v1) / 2, 0.026, 0.022, 0.026, beaconCol, lit > 0 && !boarded ? { e: 1 } : {});

  if (!boarded) {
    car(f, u1 - 0.09, v1 + 0.06, true, wc(P.cars[3]), plazaY);
    lampPost(f, -canHalf - 0.04, v1 + 0.05, plazaY, 0.085, lit > 0);
  }
}

function buildTransitPortal(lot: Lot): void {
  const { f, hu, hv, lit, abandoned, damaged } = lot;
  const s = f.b.s, m = f.b.m;
  const boarded = abandoned || damaged;
  const on = lit > 0 && !boarded;
  const wc = (c: RGB): RGB => weatherCol(lot, c);
  const mode = resolveStationElevationMode(
    lot.tiles,
    lot.tx,
    lot.ty,
    lot.w,
    lot.h,
    f.rot as BuildingRot
  );

  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(P.concrete[1]), 0, 0.01);

  const conc = wc(P.concrete[2]);
  const lime = wc(P.limestone[2]);

  if (mode === 'elevated') {
    // Viaduct-to-Subway Elevated Portal: receives el_rail flush at +hv (HIGHWAY_DECK_H = 0.58)
    // and descends via an inclined concrete/ballast trough into a tall arched tunnel portal toward -hv.
    const abutV0 = hv - 0.12;
    const abutV1 = hv - 0.004;
    const portalV = -0.04;
    const lowDeckY = 0.21;

    // 1. Earthen/stone cut-and-cover tunnel box backing the portal toward -hv (`subwayTunnel`)
    f.rbox(s, -hu + 0.04, -hv + 0.03, hu - 0.04, portalV, 0.01, 0.47, shade(conc, 0.9), {
      top: wc(P.lawn),
    });
    plinth(f, -hu + 0.04, -hv + 0.03, hu - 0.04, portalV, 0.48, 0.018, lime, 0.005);
    f.box(s, -0.11, 0.498, -0.22, 0.14, 0.038, 0.11, conc); // ventilation louver house

    // 2. Monumental dressed concrete/limestone portal headwall (`v = -0.04 .. 0.04`)
    f.rbox(s, -hu + 0.05, portalV, hu - 0.05, 0.04, 0.01, 0.53, conc);
    plinth(f, -hu + 0.05, portalV, hu - 0.05, 0.04, 0.54, 0.02, lime, 0.008);

    // Tall arched portal surround + dark tunnel bore receiving the descending rails
    archFace(f, s, 0, 0.04, 0, 1, 0, 0.18, 0.17, 0.485, lime, 0, 0.004);
    archFace(f, s, 0, 0.04, 0, 1, 0, 0.148, 0.17, 0.46, DARK_RECESS, 0, 0.008);
    f.box(s, 0, 0.468, 0.046, 0.044, 0.036, 0.014, shade(lime, 1.06));
    f.rbox(m, -0.15, 0.04, 0.15, 0.058, 0.495, 0.022, P.steelDark);
    if (on) {
      f.face(f.b.e, 0, 0.058, 0, 1, -0.11, 0.11, 0.50, 0.512, WARM_GLOW, 0.92, 0.002);
    }

    // 3. Viaduct abutment collar at +hv (`y = 0.01 .. HIGHWAY_DECK_H = 0.58`) + flanking cheek walls
    f.rbox(s, -0.22, abutV0, 0.22, abutV1, 0.01, HIGHWAY_DECK_H - 0.01, lime, {
      top: wc(P.concrete[1]),
    });
    emitLotRailSegment(f, 0, abutV0, 0, hv, HIGHWAY_DECK_H, {
      headY: HIGHWAY_DECK_H + 0.054,
      ballastCol: wc(P.gravel),
      tieCol: wc(P.timber),
      sleepers: false,
    });

    // Stepped retaining cheek walls enclosing the inclined trough (`v = 0.04 .. abutV0`)
    for (const side of [-1, 1]) {
      const wu0 = side < 0 ? -0.265 : 0.185;
      const wu1 = side < 0 ? -0.185 : 0.265;
      f.rbox(s, wu0, 0.04, wu1, abutV1, 0.01, HIGHWAY_DECK_H + 0.035, shade(conc, 0.94), {
        top: lime,
      });
    }

    // 4. Sloped concrete ramp slab, ballast bed & twin inclined steel rails (`0.04 .. abutV0`)
    const rw = 0.182;
    f.quad(
      s,
      [-rw, lowDeckY, 0.03],
      [rw, lowDeckY, 0.03],
      [rw, HIGHWAY_DECK_H, abutV0],
      [-rw, HIGHWAY_DECK_H, abutV0],
      wc(P.gravel)
    );
    f.rbox(s, -rw, 0.04, rw, abutV0, 0.01, lowDeckY - 0.01, shade(conc, 0.86));

    const rHighY = HIGHWAY_DECK_H + 0.054;
    const rLowY = lowDeckY + 0.054;
    for (const rSide of [-1, 1]) {
      const ru0 = rSide * RAIL_GAUGE_HALF - RAIL_RAIL_HALF_W;
      const ru1 = rSide * RAIL_GAUGE_HALF + RAIL_RAIL_HALF_W;
      f.quad(
        m,
        [ru0, rLowY, 0.02],
        [ru1, rLowY, 0.02],
        [ru1, rHighY, abutV0],
        [ru0, rHighY, abutV0],
        P.steel
      );
      f.quad(
        m,
        [ru1, rLowY - RAIL_RAIL_HEIGHT, 0.02],
        [ru1, rHighY - RAIL_RAIL_HEIGHT, abutV0],
        [ru1, rHighY, abutV0],
        [ru1, rLowY, 0.02],
        P.steelDark
      );
      f.quad(
        m,
        [ru0, rHighY - RAIL_RAIL_HEIGHT, abutV0],
        [ru0, rLowY - RAIL_RAIL_HEIGHT, 0.02],
        [ru0, rLowY, 0.02],
        [ru0, rHighY, abutV0],
        P.steelDark
      );
    }

    // Asymmetric wayside traction substation cabinet on +u
    f.rbox(m, 0.285, 0.12, 0.395, 0.28, 0.01, 0.11, P.steelDark, { top: lime });
    if (!boarded) {
      lampPost(f, -0.33, hv - 0.07, 0.01, 0.09, on);
    }
    return;
  }

  // Ground-mode surface rail-to-subway portal
  // Grassed earthen embankment berm backing the portal headwall
  f.rbox(s, -hu + 0.03, -hv + 0.03, hu - 0.03, 0.0, 0.01, 0.2, wc(P.lawnDark), { top: wc(P.lawn) });
  f.box(s, -0.06, 0.21, -0.14, 0.14, 0.035, 0.1, conc); // ventilation louver bulkhead
  // Wayside relay cabinet on +u (distinct centroid across all 4 rotations)
  f.rbox(m, 0.25, -0.18, 0.35, -0.07, 0.02, 0.24, P.steelDark, { top: lime });

  // Dressed concrete/limestone retaining headwall + stepped wingwalls with coping
  f.rbox(s, -hu + 0.05, -0.02, hu - 0.05, 0.07, 0.01, 0.23, conc);
  plinth(f, -hu + 0.05, -0.02, hu - 0.05, 0.07, 0.24, 0.018, lime, 0.008);
  f.rbox(s, -hu + 0.05, 0.07, -0.21, hv - 0.07, 0.01, 0.14, shade(conc, 0.94));
  f.rbox(s, 0.21, 0.07, hu - 0.05, hv - 0.07, 0.01, 0.14, shade(conc, 0.94));
  plinth(f, -hu + 0.05, 0.07, -0.21, hv - 0.07, 0.15, 0.015, lime, 0.005);
  plinth(f, 0.21, 0.07, hu - 0.05, hv - 0.07, 0.15, 0.015, lime, 0.005);

  // Arched tunnel portal surround + keystone + dark arched bore + warm guide strip
  archFace(f, s, 0, 0.07, 0, 1, 0, 0.175, 0.01, 0.195, lime, 0, 0.004);
  archFace(f, s, 0, 0.07, 0, 1, 0, 0.142, 0.01, 0.175, DARK_RECESS, 0, 0.008);
  f.box(s, 0, 0.178, 0.076, 0.042, 0.034, 0.014, shade(lime, 1.06));
  // Overhead signal housing (always present; warm amber when lit, never cyan)
  f.rbox(m, -0.15, 0.07, 0.15, 0.088, 0.202, 0.022, P.steelDark);
  if (on) {
    f.face(f.b.e, 0, 0.088, 0, 1, -0.11, 0.11, 0.207, 0.219, WARM_GLOW, 0.9, 0.002);
    f.face(f.b.e, 0, 0.07, 0, 1, -0.11, 0.11, 0.068, 0.082, WARM_GLOW, 0.75, 0.0095);
  }

  // Standard-gauge rail apron (`0.06 .. +hv`, railhead at `0.062` flush to `+hv`)
  emitLotRailSegment(f, 0, 0.06, 0, hv, 0.01, {
    ballastCol: wc(P.gravel),
    tieCol: wc(P.timber),
    ballastHalfW: 0.115,
  });
  if (!boarded) {
    lampPost(f, -0.26, hv - 0.06, 0.01, 0.085, on);
    lampPost(f, 0.26, hv - 0.06, 0.01, 0.085, on);
  }
}

function buildTransitDepot(lot: Lot): void {
  const { f, hu, hv, lit, abandoned, damaged, civCol } = lot;
  const s = f.b.s, m = f.b.m;
  const boarded = abandoned || damaged;
  const wc = (c: RGB): RGB => weatherCol(lot, c);
  const seed = lot.tx * 121 + lot.ty;

  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(P.asphalt));

  const u0 = -hu + MARGIN, u1 = hu - MARGIN, v0 = -hv + MARGIN, v1 = hv - MARGIN - 0.15;
  const wall = wc(P.bricks[2]);
  const stone = wc(P.limestone[2]);
  const h = FLOOR_H * 1.9;

  plinth(f, u0, v0, u1, v1, 0.008, 0.026, stone, 0.005);
  f.rbox(s, u0, v0, u1, v1, 0.008, h, wall);
  cornice(f, u0, v0, u1, v1, 0.008 + h - 0.028, stone, 0.014, 0.024);

  // Side & rear windows above plinth
  const ys = [0.065, 0.175];
  for (const d of [1, 2, 3]) {
    const w = d === 2 ? u1 - u0 : v1 - v0;
    windowRows(f, u0, v0, u1, v1, d, ys, seed + d * 7, {
      bays: Math.max(2, Math.round(w / 0.16)),
      winH: FLOOR_H * 0.56,
      lit: boarded ? 0 : lit,
      sill: stone,
    });
  }

  // Twin AD2/AD4 reflective sky-glass barrel skylight vaults + curved steel arch ribs
  const midU = (u0 + u1) / 2;
  const vaultCol = boarded ? rgb('#232a33') : GLASS_DAY;
  const vaultE = lit > 0 && !boarded ? 0.55 : 0;
  for (const [vu0, vu1] of [[u0, midU - 0.01], [midU + 0.01, u1]]) {
    f.barrelV(f.b.g, vu0, vu1, v0, v1, 0.008 + h, 0.09, vaultCol, 10, vaultE, wc(P.steelDark));
    for (let k = 0; k < 4; k++) {
      const rv = v0 + 0.02 + (k / 3) * (v1 - v0 - 0.04);
      f.barrelV(m, vu0 - 0.002, vu1 + 0.002, rv - 0.008, rv + 0.008, 0.008 + h + 0.002, 0.092, P.steelDark, 10);
    }
    // Arched limestone bay portals + recessed roll-up doors + steel canopy awning
    const cu = (vu0 + vu1) / 2;
    const hw = Math.min(0.11, (vu1 - vu0) * 0.34);
    archFace(f, s, cu, v1, 0, 1, 0, hw + 0.015, 0.008, 0.155, stone, 0, 0.004);
    archFace(f, s, cu, v1, 0, 1, 0, hw, 0.008, 0.14, P.steelDark, 0, 0.007);
    awning(f, 0, vu0 + 0.02, vu1 - 0.02, v1, 0.165, 0.055, wc(P.slateDark), 0.02);
  }

  // Forecourt passenger island + glazed shelter + bench + parked transit coach
  const islV0 = hv - 0.11, islV1 = hv - 0.03;
  pad(f, u0, islV0, 0.02, islV1, wc(P.paving), 0.008, 0.008);
  f.box(m, u0 + 0.06, 0.016, (islV0 + islV1) / 2, 0.008, 0.065, 0.008, P.steelDark);
  f.box(m, u0 + 0.18, 0.016, (islV0 + islV1) / 2, 0.008, 0.065, 0.008, P.steelDark);
  f.rbox(f.b.g, u0 + 0.04, islV0 + 0.01, u0 + 0.2, islV1 - 0.01, 0.081, 0.008, GLASS_VAULT);
  if (!boarded) {
    bench(f, u0 + 0.12, (islV0 + islV1) / 2, true, 0.016);
    lampPost(f, -0.02, (islV0 + islV1) / 2, 0.016, 0.085, lit > 0);
    // Parked transit coach
    f.box(m, u1 - 0.11, 0.014, hv - 0.075, 0.13, 0.034, 0.042, civCol, { top: P.white });
    f.box(f.b.g, u1 - 0.11, 0.032, hv - 0.075, 0.11, 0.012, 0.044, WIN_DAY);
  }
  emitElevatedSkybridgeStubs(lot, { includeElRail: true, baseY: 0.008, towerAlign: 'pos' });
}

function buildMetroStation(lot: Lot): void {
  const { f, hu, hv, lit, abandoned, damaged } = lot;
  const s = f.b.s, m = f.b.m;
  const boarded = abandoned || damaged;
  const wc = (c: RGB): RGB => weatherCol(lot, c);

  // Elevated station plaza with true open stairwell cutout (deckY = 0.028); scales gently on 2x2..4x4 plazas
  const deckY = 0.028;
  const swU = hu >= 0.9 ? Math.min(0.42, hu * 0.34) : Math.min(0.2, hu * 0.36);
  const pitV0 = hv >= 0.9 ? -0.28 : -0.19;
  const pitV1 = hv >= 0.9 ? 0.24 : 0.165;
  const pavCol = wc(P.paving);
  const lime = wc(P.limestone[2]);
  const iron = wc(P.copperDark);

  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, shade(pavCol, 0.85), 0, 0.006);
  // Four surrounding elevated plaza decks framing the sunken stairwell
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, pitV0, pavCol, 0.006, deckY - 0.006);
  pad(f, -hu + 0.02, pitV1, hu - 0.02, hv - 0.02, pavCol, 0.006, deckY - 0.006);
  pad(f, -hu + 0.02, pitV0, -swU, pitV1, pavCol, 0.006, deckY - 0.006);
  pad(f, swU, pitV0, hu - 0.02, pitV1, pavCol, 0.006, deckY - 0.006);

  // U-shaped limestone & iron balustrade enclosing the sunken stairwell (open at +v front)
  const balBackV = pitV0 - 0.04;
  f.rbox(s, -swU - 0.03, balBackV, swU + 0.03, pitV0, deckY, 0.055, lime);
  f.rbox(s, -swU - 0.03, pitV0, -swU, pitV1, deckY, 0.055, lime);
  f.rbox(s, swU, pitV0, swU + 0.03, pitV1, deckY, 0.055, lime);
  // Handrail caps along balustrade
  f.rbox(m, -swU - 0.032, balBackV - 0.002, swU + 0.032, pitV0 + 0.002, deckY + 0.055, 0.01, iron);
  f.rbox(m, -swU - 0.032, pitV0, -swU + 0.002, pitV1 + 0.002, deckY + 0.055, 0.01, iron);
  f.rbox(m, swU - 0.002, pitV0, swU + 0.032, pitV1 + 0.002, deckY + 0.055, 0.01, iron);

  // Open recessed dark portal pit + 4 descending granite stair treads (all y >= 0.006)
  const stepStartV = pitV0 + (pitV1 - pitV0) * 0.38;
  f.rbox(s, -swU, pitV0, swU, stepStartV, 0.006, 0.006, DARK_RECESS);
  f.rbox(s, -swU, pitV0, swU, pitV0 + 0.05, 0.012, deckY + 0.04, DARK_RECESS);
  const stepSpan = (pitV1 - stepStartV) / 4;
  for (let i = 0; i < 4; i++) {
    const vA = stepStartV + i * stepSpan;
    const vB = Math.min(pitV1, vA + stepSpan);
    const stepTop = 0.008 + (i + 1) * ((deckY - 0.01) / 4);
    f.rbox(s, -swU, vA, swU, vB, 0.006, stepTop - 0.006, shade(lime, 0.85 + i * 0.04));
  }

  // 6 grounded Art Nouveau verdigris-iron colonnettes supporting curved glass barrel canopy (zero blocking bar!)
  const canY = deckY + 0.095;
  const canRise = hu >= 0.9 ? 0.145 : 0.112;
  for (const pv of [balBackV + 0.02, (balBackV + pitV1) * 0.5, pitV1 - 0.005]) {
    for (const pu of [-swU - 0.015, swU + 0.015]) {
      f.cyl(m, pu, deckY, pv, 0.009, canY - deckY, iron, 6);
    }
    f.barrelV(m, -swU - 0.025, swU + 0.025, pv - 0.008, pv + 0.008, canY, canRise + 0.003, iron, 10);
  }
  f.barrelV(
    f.b.g,
    -swU - 0.02,
    swU + 0.02,
    balBackV + 0.015,
    pitV1,
    canY,
    canRise,
    boarded ? rgb('#232a33') : GLASS_VAULT,
    10,
    lit > 0 && !boarded ? 0.65 : 0,
    iron
  );

  // Grounded 'M' transit totem pylon (always present; warm cream-brass face when lit, never cyan!)
  const pU = hu - 0.12, pV = hv - 0.11;
  f.cyl(m, pU, deckY, pV, 0.018, 0.25, P.steelDark, 8);
  f.box(m, pU, deckY + 0.25, pV, 0.086, 0.086, 0.028, P.steelDark);
  f.box(
    lit > 0 && !boarded ? f.b.e : s,
    pU,
    deckY + 0.26,
    pV,
    0.068,
    0.066,
    0.032,
    lit > 0 && !boarded ? CREAM_SIGN : rgb('#5c646c'),
    lit > 0 && !boarded ? { e: 0.9 } : {}
  );

  const hasBridge = emitElevatedSkybridgeStubs(lot, { includeElRail: true, baseY: deckY, towerAlign: 'neg' });
  if (!boarded && !hasBridge) {
    bench(f, -hu + 0.13, hv - 0.1, true, deckY);
    lampPost(f, -hu + 0.12, hv - 0.18, deckY, 0.09, lit > 0);
  }
}

function buildTrainStation(lot: Lot): void {
  const { f, hu, hv, lit, abandoned, damaged } = lot;
  const s = f.b.s, m = f.b.m;
  const boarded = abandoned || damaged;
  const on = lit > 0 && !boarded;
  const wc = (c: RGB): RGB => weatherCol(lot, c);
  const seed = lot.tx * 127 + lot.ty;

  const mode = resolveStationElevationMode(
    lot.tiles,
    lot.tx,
    lot.ty,
    lot.w,
    lot.h,
    f.rot as BuildingRot
  );

  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(P.paving), 0, 0.008);

  const brick = wc(P.bricks[0]);
  const stone = wc(P.limestone[2]);
  const ballastCol = wc(P.gravel);
  const tieCol = wc(P.timber);

  if (mode === 'elevated' || mode === 'dual') {
    // 1. In 'dual' mode, emit the lower ground-level through-track along v = 0 (-hu .. +hu)
    //    passing unobstructed through an open viaduct portal between side pier walls.
    if (mode === 'dual') {
      emitLotRailSegment(f, -hu, 0, hu, 0, 0.008, {
        ballastCol,
        tieCol,
        ballastHalfW: 0.105,
      });
    }

    const deckBot = HIGHWAY_DECK_H - 0.04;
    const pV0 = -0.14;
    const pV1 = hv - 0.04;

    if (mode === 'dual') {
      // Split viaduct masonry piers outside [-0.125 .. +0.125] so ground trains clear v = 0 cleanly
      f.rbox(s, -hu + 0.04, -0.185, hu - 0.04, -0.125, 0.008, deckBot - 0.008, stone);
      f.rbox(s, -hu + 0.04, 0.125, hu - 0.04, pV1 - 0.005, 0.008, deckBot - 0.008, stone);
      const nBays = Math.max(2, Math.round((hu * 2 - 0.12) / 0.32));
      const bayStep = (hu * 2 - 0.14) / nBays;
      for (let i = 0; i < nBays; i++) {
        const bu = -hu + 0.07 + (i + 0.5) * bayStep;
        const hw = Math.min(0.095, bayStep * 0.34);
        archFace(f, s, bu, pV1 - 0.005, 0, 1, 0, hw, 0.008, deckBot * 0.82, DARK_RECESS, 0, 0.004);
      }
    } else {
      // Full masonry viaduct arcade substructure (`v = -0.14 .. hv - 0.045`)
      f.rbox(s, -hu + 0.04, pV0 + 0.005, hu - 0.04, pV1 - 0.005, 0.008, deckBot - 0.008, stone);
      const nBays = Math.max(2, Math.round((hu * 2 - 0.12) / 0.32));
      const bayStep = (hu * 2 - 0.14) / nBays;
      for (let i = 0; i < nBays; i++) {
        const bu = -hu + 0.07 + (i + 0.5) * bayStep;
        const hw = Math.min(0.095, bayStep * 0.34);
        archFace(f, s, bu, pV1 - 0.005, 0, 1, 0, hw, 0.008, deckBot * 0.82, DARK_RECESS, 0, 0.004);
      }
    }

    // 2. Full-span stone & steel viaduct deck at exact HIGHWAY_DECK_H = 0.58 (`-hu .. +hu`)
    f.rbox(m, -hu + 0.004, pV0, hu - 0.004, pV1, deckBot, HIGHWAY_DECK_H - deckBot, P.steelDark, {
      top: wc(P.concrete[1]),
    });

    // 3. Continuous elevated standard-gauge through-track along v = 0 (`-hu .. +hu`) at 0.58
    emitLotRailSegment(f, -hu, 0, hu, 0, HIGHWAY_DECK_H, {
      headY: HIGHWAY_DECK_H + 0.054,
      ballastCol,
      tieCol,
      ballastHalfW: 0.108,
    });

    // 4. Raised passenger side platform on +v (`0.122 .. hv - 0.045`) + yellow tactile strip
    const platV0 = 0.122;
    const platV1 = pV1 - 0.005;
    f.rbox(s, -hu + 0.02, platV0, hu - 0.02, platV1, HIGHWAY_DECK_H, 0.056, stone);
    f.rbox(s, -hu + 0.03, platV0 + 0.006, hu - 0.03, platV0 + 0.02, HIGHWAY_DECK_H + 0.056, 0.003, rgb('#e2b23a'));

    // 5. Full-length glazed barrelU station vault spanning above 0.58 (`y = 0.636 .. 0.82`)
    const vaultY = HIGHWAY_DECK_H + 0.056;
    const vaultRise = 0.184;
    f.barrelU(
      f.b.g,
      -hu + 0.04,
      hu - 0.04,
      pV0 + 0.004,
      pV1 - 0.004,
      vaultY,
      vaultRise,
      boarded ? rgb('#232a33') : GLASS_VAULT,
      10,
      on ? 0.65 : 0,
      wc(P.steelDark)
    );
    const nRibs = Math.max(4, Math.round((hu * 2 - 0.1) / 0.18) + 1);
    for (let k = 0; k < nRibs; k++) {
      const ru = -hu + 0.045 + (k / Math.max(1, nRibs - 1)) * (hu * 2 - 0.09);
      f.barrelU(m, ru - 0.008, ru + 0.008, pV0 + 0.002, pV1 - 0.002, vaultY + 0.002, vaultRise + 0.003, P.steelDark, 10);
    }
    if (on) {
      f.rbox(
        f.b.e,
        -hu + 0.08,
        (platV0 + platV1) * 0.5 - 0.02,
        hu - 0.08,
        (platV0 + platV1) * 0.5 + 0.02,
        vaultY + 0.004,
        0.012,
        WARM_GLOW,
        { e: 0.9 }
      );
    }

    // 6. Street-level brick ticket hall (`-hu + 0.055 .. 0.11`) + enclosed stair/elevator clock tower (`0.115 .. hu - 0.055`) on -v
    const hallV0 = -hv + 0.055;
    const hallV1 = mode === 'dual' ? -0.19 : -0.145;
    const splitU = Math.min(0.11, hu - 0.22);
    const hallTop = windowedBlock(
      f,
      -hu + 0.055,
      hallV0,
      splitU,
      hallV1,
      0.008,
      2,
      {
        wall: brick,
        trim: stone,
        roof: wc(P.slate),
        shop: true,
        awning: wc(P.copperDark),
        lit,
        boarded,
        parapet: false,
      },
      seed
    );
    pitchedRoof(f, -hu + 0.055, hallV0, splitU, hallV1, hallTop, 0.095, wc(P.slateDark), {
      kind: 'gable',
      overhang: 0.008,
      lit: on ? lit : 0,
      seed,
      trim: stone,
      gableWall: brick,
    });

    // Enclosed vertical stair & elevator transfer tower rising from street level up to the 0.58 concourse
    const twU0 = splitU + 0.006;
    const twU1 = hu - 0.055;
    const twTop = HIGHWAY_DECK_H + 0.16;
    f.rbox(s, twU0, hallV0, twU1, pV0 - 0.003, 0.008, twTop - 0.008, brick, { top: stone });
    plinth(f, twU0, hallV0, twU1, pV0 - 0.003, twTop, 0.016, stone, 0.005);
    const twMidU = (twU0 + twU1) * 0.5;
    f.face(
      on ? f.b.e : f.b.g,
      twMidU,
      hallV0,
      0,
      -1,
      -(twU1 - twU0) * 0.28,
      (twU1 - twU0) * 0.28,
      0.08,
      HIGHWAY_DECK_H + 0.04,
      on ? WARM_GLOW : WIN_DAY,
      on ? 0.85 : 0,
      0.003
    );
    clockFace(f, twMidU, hallV0 - 0.004, 0, -1, twTop - 0.06, 0.028, on);
    f.hip(s, twMidU, twTop + 0.016, (hallV0 + pV0) * 0.5, twU1 - twU0 + 0.016, pV0 - hallV0 + 0.016, 0.075, wc(P.slateDark));

    // Optional 0.58 pedestrian skybridge walkway toward an adjacent elevated road
    const roadSides = localSides(elevatedRoadWorldSides(lot.tiles, lot.tx, lot.ty, lot.w, lot.h), f.rot);
    if (roadSides[0]) {
      f.rbox(s, -0.1, pV1, 0.1, hv - 0.008, deckBot, HIGHWAY_DECK_H - deckBot, stone, { top: wc(P.concrete[1]) });
      f.rbox(f.b.g, -0.09, pV1 + 0.002, 0.09, hv - 0.01, HIGHWAY_DECK_H, 0.088, boarded ? rgb('#232a33') : GLASS_VAULT);
    } else if (roadSides[2]) {
      f.rbox(s, twU0 + 0.01, -hv + 0.008, twU1 - 0.01, hallV0, deckBot, HIGHWAY_DECK_H - deckBot, stone, {
        top: wc(P.concrete[1]),
      });
      f.rbox(f.b.g, twU0 + 0.016, -hv + 0.01, twU1 - 0.016, hallV0 - 0.002, HIGHWAY_DECK_H, 0.088, boarded ? rgb('#232a33') : GLASS_VAULT);
    }
    return;
  }

  // Ground Mode: continuous standard-gauge through-track along v = 0 (-hu .. +hu),
  // side passenger platform + canopy on +v, and 2-storey brick clock-pediment headhouse cleanly on -v!
  emitLotRailSegment(f, -hu, 0, hu, 0, 0.008, {
    ballastCol,
    tieCol,
    ballastHalfW: 0.112,
  });

  // 1. Passenger side platform + yellow safety line + glazed barrelU canopy on +v (`0.13 .. hv - 0.04`)
  const platV0 = 0.13;
  const platV1 = hv - 0.04;
  f.rbox(s, -hu + 0.03, platV0, hu - 0.03, platV1, 0.008, 0.056, stone);
  f.rbox(s, -hu + 0.04, platV0 + 0.006, hu - 0.04, platV0 + 0.02, 0.064, 0.003, rgb('#e2b23a'));
  const platMidV = (platV0 + platV1) * 0.5;
  for (const pu of [-hu + 0.14, 0, hu - 0.14]) {
    f.cyl(m, pu, 0.064, platMidV, 0.01, 0.118, P.steelDark, 6);
  }
  f.barrelU(
    f.b.g,
    -hu + 0.06,
    hu - 0.06,
    platV0 + 0.012,
    platV1 - 0.012,
    0.182,
    0.072,
    boarded ? rgb('#232a33') : GLASS_VAULT,
    8,
    on ? 0.55 : 0,
    P.steelDark
  );
  if (!boarded) {
    bench(f, 0.09, platMidV, true, 0.064);
    lampPost(f, -hu + 0.09, platMidV, 0.064, 0.082, on);
  }

  // 2. 2-storey brick headhouse cleanly on -v (`-hv + 0.05 .. -0.14`) so v = 0 through-track is 100% unobstructed
  const hV0 = -hv + 0.055;
  const hV1 = -0.14;
  const topY = windowedBlock(
    f,
    -hu + 0.06,
    hV0,
    hu - 0.06,
    hV1,
    0.008,
    2,
    {
      wall: brick,
      trim: stone,
      roof: wc(P.slate),
      shop: true,
      awning: wc(P.copperDark),
      lit,
      boarded,
      parapet: false,
    },
    seed
  );

  pitchedRoof(f, -hu + 0.06, hV0, hu - 0.06, hV1, topY, 0.105, wc(P.slateDark), {
    kind: 'gable',
    overhang: 0.01,
    dormers: 2,
    lit: on ? lit : 0,
    seed,
    trim: stone,
    gableWall: brick,
    chimney: ridgeChimney(-hu + 0.06, hV0, hu - 0.06, hV1, brick, { kind: 'gable', avoidU: [-0.22, 0.02] }),
  });

  // Asymmetric stone clock-pediment pavilion centered at u = -0.11 (distinct centroid across all 4 rotations)
  const clkU = -0.11;
  f.rbox(s, clkU - 0.055, hV0 - 0.012, clkU + 0.055, hV1 + 0.012, topY - 0.008, 0.09, stone);
  pitchedRoof(f, clkU - 0.058, hV0 - 0.014, clkU + 0.058, hV1 + 0.014, topY + 0.082, 0.036, wc(P.slateDark), {
    kind: 'gable',
    ridgeU: false,
    overhang: 0.006,
    trim: stone,
  });
  clockFace(f, clkU, hV1 + 0.014, 0, 1, topY + 0.036, 0.028, on);
  clockFace(f, clkU, hV0 - 0.014, 0, -1, topY + 0.036, 0.028, on);

  if (hasAdjacentElevatedRoad(lot.tiles, lot.tx, lot.ty, lot.w, lot.h)) {
    emitElevatedSkybridgeStubs(lot, { baseY: 0.008, towerAlign: 'pos' });
  }
}

function buildWaterfrontPier(lot: Lot, isFerry: boolean): void {
  const waterIdx = lot.waterWorld.findIndex(Boolean);
  const rot = lot.userRotated ? lot.f.rot : (waterIdx >= 0 ? waterIdx : lot.f.rot);
  const frontIsWater = lot.waterWorld[rot];
  if (!isFerry) {
    const reach = lot.userRotated ? (frontIsWater ? marinaReach(lot, rot) : -1) : marinaReach(lot);
    if (reach >= 1) {
      buildMarina(lot, rot, reach);
      return;
    }
  }
  const { f, hu, hv } = orientedFrame(lot, rot);
  const s = f.b.s, m = f.b.m;
  const { lit, abandoned, damaged, civCol } = lot;
  const boarded = abandoned || damaged;
  const wc = (c: RGB): RGB => weatherCol(lot, c);
  const seed = lot.tx * 131 + lot.ty;

  // Full landward quay apron flush with adjacent `buildQuay` (y = 0..0.014)
  pad(f, -hu + 0.01, -hv + 0.01, hu - 0.01, hv - 0.01, wc(P.paving), 0, 0.014);

  // Dressed seawall coping inset 0.014 from +v water edge, split around central gangway gap [-0.085..0.085]
  const copingV1 = hv - 0.014;
  seawallCoping(f, 0, -hu + 0.01, -hv + 0.01, -0.085, copingV1, 0.014, wc(P.limestone[1]), {
    bollards: true,
    railings: isFerry,
    lamps: isFerry && !boarded,
    lit: lit > 0,
    blockaded: lot.t.blockaded,
  });
  seawallCoping(f, 0, 0.085, -hv + 0.01, hu - 0.01, copingV1, 0.014, wc(P.limestone[1]), {
    bollards: true,
    railings: isFerry,
    lamps: isFerry && !boarded,
    lit: lit > 0,
    blockaded: lot.t.blockaded,
  });

  // Landward customs pavilion (ferry) or timber boathouse (dock)
  const pavWall = wc(isFerry ? P.marble[0] : P.woodLight);
  const pavRoof = wc(isFerry ? TEAL : P.terracottaDark);
  const pavV0 = -hv + 0.06, pavV1 = 0.06;
  const topY = windowedBlock(f, -hu + 0.07, pavV0, hu - 0.07, pavV1, 0.014, 1, {
    wall: pavWall,
    trim: wc(P.limestone[2]),
    roof: pavRoof,
    shop: isFerry,
    awning: isFerry ? civCol : null,
    lit,
    boarded,
    parapet: false,
  }, seed);
  pitchedRoof(f, -hu + 0.07, pavV0, hu - 0.07, pavV1, topY, 0.095, pavRoof, {
    kind: 'gable',
    overhang: 0.014,
    dormers: isFerry ? 1 : 0,
    lit: boarded ? 0 : lit,
    seed,
    trim: wc(P.limestone[2]),
    gableWall: pavWall,
    chimney: !isFerry ? ridgeChimney(-hu + 0.07, pavV0, hu - 0.07, pavV1, wc(P.bricks[0]), { kind: 'gable' }) : false,
  });

  if (isFerry) {
    clockFace(f, 0, pavV1, 0, 1, topY - 0.015, 0.026, lit > 0 && !boarded);
    if (!boarded) {
      bench(f, -hu + 0.16, 0.22, true, 0.014);
      bench(f, hu - 0.16, 0.22, true, 0.014);
    }
  } else {
    // Dock wharfside cargo crates & articulated timber/steel jib crane
    cargoCrates(f, hu - 0.14, 0.24, 0.014, seed, { count: 3, scale: 1.05, barrels: true });
    const cu = -hu + 0.14, cv = 0.24;
    f.box(s, cu, 0.014, cv, 0.075, 0.022, 0.075, wc(P.limestone[3]));
    f.cyl(m, cu, 0.036, cv, 0.022, 0.13, P.steelDark, 6);
    f.box(m, cu, 0.13, cv + 0.06, 0.016, 0.016, 0.16, wc(P.wood), { rotY: 0 });
    f.box(m, cu, 0.08, cv + 0.13, 0.006, 0.055, 0.006, P.steel);
  }

  // Timber pier: projects over water when frontIsWater; bounded inside lot when facing land
  const pierW = isFerry ? 0.23 : 0.18;
  const pierStart = frontIsWater ? hv + 0.02 : 0.14;
  const pierEnd = frontIsWater ? hv + 0.48 : hv - 0.04;
  const pierY = frontIsWater ? -0.18 : 0.014;
  const pierDeckTop = pierY + 0.025;
  const botY = frontIsWater ? -ELEV_UNIT - 0.16 : 0;

  if (frontIsWater) {
    // Gangway descends cleanly outside seawall coping onto projecting pier
    waterfrontGangway(f, 0, hv - 0.03, hv + 0.2, 0.014, pierDeckTop, 0.13, wc(P.wood), P.steelDark);
  } else {
    waterfrontGangway(f, 0, 0.08, 0.14, 0.014, pierDeckTop, 0.12, wc(P.wood), P.steelDark);
  }

  f.rbox(s, -pierW, pierStart, pierW, pierEnd, pierY, 0.025, wc(P.woodLight));
  pierPilings(f, -pierW, pierStart + 0.02, pierW, pierEnd - 0.02, pierY, true, {
    botY,
    step: 0.18,
    col: wc(P.timber),
    crossBrace: frontIsWater,
  });
  mooringBollard(f, -pierW + 0.03, pierEnd - 0.05, pierDeckTop, 0.9);
  mooringBollard(f, pierW - 0.03, pierEnd - 0.05, pierDeckTop, 0.9);

  if (isFerry && pierEnd - pierStart >= 0.22) {
    // Covered ferry boarding shelter on outer pier
    const shV0 = pierEnd - 0.22, shV1 = pierEnd - 0.05;
    for (const pu of [-pierW + 0.035, pierW - 0.035]) {
      for (const pv of [shV0 + 0.015, shV1 - 0.015]) {
        f.box(s, pu, pierDeckTop, pv, 0.014, 0.085, 0.014, wc(P.timber));
      }
    }
    pitchedRoof(f, -pierW + 0.02, shV0, pierW - 0.02, shV1, pierDeckTop + 0.085, 0.055, wc(TEAL), {
      kind: 'hip',
      overhang: 0.014,
      trim: wc(P.white),
    });
    if (!boarded) bench(f, 0, (shV0 + shV1) / 2, true, pierDeckTop);
  } else if (!isFerry && !boarded) {
    cargoCrates(f, 0.04, pierEnd - 0.1, pierDeckTop, seed + 5, { count: 2, scale: 0.85, barrels: true });
  }

  // Harbor beacon / blockade light grounded at pierDeckTop
  const beaconCol = lot.t.blockaded ? P.red : WARM_LAMP;
  if (!boarded && (lit > 0 || lot.t.blockaded)) {
    f.box(m, -pierW + 0.035, pierDeckTop, pierEnd - 0.09, 0.012, 0.085, 0.012, P.steelDark);
    f.box(f.b.e, -pierW + 0.035, pierDeckTop + 0.085, pierEnd - 0.09, 0.022, 0.02, 0.022, beaconCol, { e: 1 });
  }
}

/**
 * Marina (AD6): a `dock` on a leisure waterfront (homes / parks nearby, no industry; see `marinaReach`).
 * Boat club + terrace on the quay, a fixed landing stage, then a floating spine pontoon with finger berths and
 * moored small craft. `reach` = open-water tiles in front (1 or 2) and sets the pontoon length.
 */
function buildMarina(lot: Lot, rot: number, reach: number): void {
  const { f, hu, hv } = orientedFrame(lot, rot);
  const s = f.b.s;
  const { lit, abandoned, damaged, civCol } = lot;
  const boarded = abandoned || damaged;
  const on = lit > 0 && !boarded;
  const wc = (c: RGB): RGB => weatherCol(lot, c);
  const seed = lot.tx * 131 + lot.ty + 7;

  pad(f, -hu + 0.01, -hv + 0.01, hu - 0.01, hv - 0.01, wc(P.paving), 0, 0.014);
  const copingV1 = hv - 0.014;
  for (const [a, b] of [[-hu + 0.01, -0.085], [0.085, hu - 0.01]] as Array<[number, number]>) {
    seawallCoping(f, 0, a, -hv + 0.01, b, copingV1, 0.014, wc(P.limestone[1]), {
      bollards: true,
      railings: true,
      lamps: !boarded,
      lit: lit > 0,
      blockaded: lot.t.blockaded,
    });
  }

  // Boat club: white clapboard, blue gable roof, terrace with parasols
  const white = wc(CIV.clapboard);
  const clubRoof = wc(CIV.clubRoof);
  const cu0 = -hu + 0.07, cu1 = Math.min(hu * 0.25, hu - 0.3), cv0 = -hv + 0.06, cv1 = 0.04;
  const top = windowedBlock(f, cu0, cv0, cu1, cv1, 0.014, 1, {
    wall: white,
    trim: wc(P.white),
    roof: clubRoof,
    bayW: 0.12,
    lit,
    boarded,
    parapet: false,
  }, seed);
  pitchedRoof(f, cu0, cv0, cu1, cv1, top, 0.09, clubRoof, { kind: 'gable', overhang: 0.016, trim: wc(P.white), gableWall: white });
  const tu0 = cu1 + 0.03, tu1 = hu - 0.06;
  pad(f, tu0, cv0 + 0.04, tu1, cv1, wc(CIV.teak), 0.014, 0.006);
  if (!boarded) {
    parasol(f, tu0 + (tu1 - tu0) * 0.3, (cv0 + cv1) / 2 + 0.02, 0.02, wc(P.red));
    parasol(f, tu0 + (tu1 - tu0) * 0.72, (cv0 + cv1) / 2 - 0.06, 0.02, wc(CIV.canvas));
    flagPole(f, tu1 - 0.02, cv1 + 0.06, 0.014, 0.17, civCol);
  }

  // Fixed landing stage on pilings (same level as the dock pier), then a second gangway down to the pontoon
  const wy = WATER_Y - lot.y0;
  const stageY = -0.18, stageTop = stageY + 0.025;
  const pontTop = wy + 0.03;
  const botY = -ELEV_UNIT - 0.16;
  waterfrontGangway(f, 0, hv - 0.03, hv + 0.18, 0.014, stageTop, 0.12, wc(P.wood), P.steelDark);
  f.rbox(s, -0.1, hv + 0.02, 0.1, hv + 0.2, stageY, 0.025, wc(P.woodLight));
  pierPilings(f, -0.1, hv + 0.04, 0.1, hv + 0.18, stageY, true, { botY, step: 0.14, col: wc(P.timber), crossBrace: true });
  const vS0 = hv + 0.36;
  waterfrontGangway(f, 0, hv + 0.17, vS0 + 0.03, stageTop, pontTop, 0.07, wc(P.wood), P.steelDark);

  // Floating spine pontoon + finger berths (grey floats, warm timber decking)
  const fingers = reach >= 2 ? 3 : 2;
  const vS1 = vS0 + 0.12 + fingers * 0.17 - 0.06;
  const floatCol = wc(CIV.float), deck = wc(CIV.pontoon);
  f.rbox(s, -0.03, vS0, 0.03, vS1, wy - 0.012, 0.042, floatCol, { top: deck });
  const fv: number[] = [];
  for (let k = 0; k < fingers; k++) fv.push(vS0 + 0.1 + k * 0.17);
  for (const vf of fv) {
    f.rbox(s, 0.03, vf - 0.011, 0.2, vf + 0.011, wy - 0.012, 0.042, floatCol, { top: deck });
    f.rbox(s, -0.2, vf - 0.011, -0.03, vf + 0.011, wy - 0.012, 0.042, floatCol, { top: deck });
  }

  // Moored craft in the berths between fingers (kinds rotate per lot; there is always one red runabout)
  const kinds: SmallBoatKind[] = ['sail', 'runabout', 'cruiser', 'sail'];
  const k0 = seed % kinds.length;
  let slot = 0;
  for (let k = 0; k < fingers - 1; k++) {
    const bv = (fv[k] + fv[k + 1]) / 2;
    for (const side of [-1, 1] as const) {
      const kind = kinds[(k0 + slot++) % kinds.length];
      const len = kind === 'cruiser' ? 0.15 : kind === 'sail' ? 0.14 : 0.11;
      const dir: 1 | -1 = hash01(lot.tx + slot, lot.ty, 77) < 0.5 ? 1 : -1;
      smallBoat(f, side * (0.042 + len / 2), bv, wy, len, kind === 'runabout' ? 0.05 : 0.06, dir, kind);
    }
  }

  if (!boarded) {
    lampPost(f, -0.022, vS0 + 0.185, pontTop, 0.075, on);
    lampPost(f, 0.022, vS1 - 0.03, pontTop, 0.075, on);
  }
  if (!boarded && (lit > 0 || lot.t.blockaded)) {
    f.box(f.b.m, -0.018, pontTop, vS1 - 0.02, 0.01, 0.07, 0.01, P.steelDark);
    f.box(f.b.e, -0.018, pontTop + 0.07, vS1 - 0.02, 0.02, 0.018, 0.02, lot.t.blockaded ? P.red : WARM_LAMP, { e: 1 });
  }
}

function buildShrine(lot: Lot): void {
  const { f, hu, hv, era, lit, abandoned, damaged } = lot;
  const s = f.b.s;
  const boarded = abandoned || damaged;
  const wc = (c: RGB): RGB => weatherCol(lot, c);

  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(P.marble[1]), 0, 0.014);

  if (era <= 1) {
    // Megalithic stone circle + sacred timber baldachin
    const ringR = Math.min(hu, hv) * 0.56;
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2 + 0.3;
      f.box(s, Math.cos(a) * ringR, 0.014, Math.sin(a) * ringR, 0.05, 0.11 + (i % 2) * 0.03, 0.04, wc(LIME_LO), { rotY: -a });
    }
    f.box(s, 0, 0.014, 0, 0.12, 0.05, 0.1, wc(P.limestone[2]));
    for (const [pu, pv] of [[-0.08, -0.07], [0.08, -0.07], [-0.08, 0.07], [0.08, 0.07]]) {
      f.cyl(s, pu, 0.014, pv, 0.012, 0.13, wc(P.timber), 6);
    }
    pitchedRoof(f, -0.1, -0.09, 0.1, 0.09, 0.144, 0.07, wc(P.thatch), { kind: 'hip', overhang: 0.016, trim: wc(P.wood) });
    if (!boarded) {
      brazier(f, -hu + 0.12, hv - 0.09, 0.014, 0.85, lit > 0);
      brazier(f, hu - 0.12, hv - 0.09, 0.014, 0.85, lit > 0);
    }
    return;
  }

  if (civicVariant(lot, 2, 8) === 1) {
    shrinePagoda(lot);
    return;
  }

  const marble = wc(P.marble[0]);
  const gold = wc(P.gold);
  // Two-tier stepped stylobate
  const sty1 = plinth(f, -hu + 0.08, -hv + 0.08, hu - 0.08, hv - 0.08, 0.014, 0.02, marble, 0);
  const sty2 = plinth(f, -hu + 0.11, -hv + 0.11, hu - 0.11, hv - 0.11, sty1, 0.018, shade(marble, 0.96), 0);

  // Separate U/V cella scaling so 2x1 and 2x2 never crash portico or detach
  const cwU = Math.min(hu - 0.14, hu * 0.48);
  const cwV = Math.min(hv - 0.22, hv * 0.42);
  const cellaH = 0.2;
  f.rbox(s, -cwU, -cwV, cwU, cwV, sty2, cellaH, shade(marble, 0.94));
  // Sanctuary portal door (warm glow when lit, dark door when unlit)
  archFace(
    f,
    lit > 0 && !boarded ? f.b.e : s,
    0,
    cwV,
    0,
    1,
    0,
    Math.min(0.052, cwU * 0.35),
    sty2,
    sty2 + 0.14,
    lit > 0 && !boarded ? WARM_GLOW : wc(P.door),
    lit > 0 && !boarded ? 0.85 : 0,
    0.005
  );

  // Flush classical portico (copper/terracotta pediment, warm AD2/AD4 palette)
  const pDepth = Math.min(0.14, Math.max(0.08, hv - 0.09 - cwV));
  const pFront = cwV + pDepth;
  const pHalfU = Math.min(cwU + 0.03, hu - 0.12);
  portico(f, -pHalfU, pHalfU, pFront, pDepth, sty2, 0.165, 4, marble, true, wc(era >= 4 ? TEAL : P.terracotta));

  // Grounded dome on drum seated on cella top (sty2 + cellaH = 0.252)
  domeOnDrum(f, 0, 0, sty2 + cellaH, Math.min(cwU, cwV) * 0.72, 0.055, marble, gold, era >= 3, boarded ? 0 : lit);

  if (!boarded) {
    brazier(f, -hu + 0.12, hv - 0.08, 0.014, 0.85, lit > 0);
    brazier(f, hu - 0.12, hv - 0.08, 0.014, 0.85, lit > 0);
  }
}

function buildBarracks(lot: Lot): void {
  const { f, hu, hv, era, lit, abandoned, damaged, civCol } = lot;
  const s = f.b.s;
  const boarded = abandoned || damaged;
  const wc = (c: RGB): RGB => weatherCol(lot, c);
  const seed = lot.tx * 137 + lot.ty;

  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(P.gravel));
  fence(f, -hu + 0.03, -hv + 0.03, hu - 0.03, hv - 0.03, 0.058, wc(era <= 1 ? P.timber : P.limestone[3]), Math.min(0.24, hu * 0.4));

  const u0 = -hu + 0.08, u1 = hu - 0.24;
  const v0 = -hv + 0.08, v1 = 0.06;
  const tU0 = hu - 0.21, tU1 = hu - 0.06;
  const tV0 = -hv + 0.07, tV1 = -hv + 0.22;

  if (era <= 1) {
    const topY = windowedBlock(f, u0, v0, u1, v1, 0.008, 1, {
      wall: wc(P.timber),
      trim: wc(P.woodLight),
      roof: wc(P.thatch),
      lit,
      boarded,
      parapet: false,
    }, seed);
    pitchedRoof(f, u0, v0, u1, v1, topY, 0.09, wc(P.thatch), {
      kind: 'gable',
      overhang: 0.016,
      trim: wc(P.wood),
      chimney: ridgeChimney(u0, v0, u1, v1, wc(P.limestone[3]), { kind: 'gable' }),
    });
    // Timber watch platform
    f.rbox(s, tU0, tV0, tU1, tV1, 0.008, 0.24, wc(P.timber));
    const tRoof = pitchedRoof(f, tU0, tV0, tU1, tV1, 0.248, 0.07, wc(P.thatch), { kind: 'hip', overhang: 0.014, trim: wc(P.wood) });
    if (!boarded) {
      flagPole(f, (tU0 + tU1) / 2, (tV0 + tV1) / 2, tRoof, 0.12, civCol);
      brazier(f, 0.1, hv - 0.12, 0.008, 0.85, lit > 0);
    }
    return;
  }

  const isModern = era >= 4;
  const stone = wc(isModern ? P.concrete[2] : P.limestone[1]);
  const trim = wc(isModern ? P.steelDark : P.timber);
  const topY = windowedBlock(f, u0, v0, u1, v1, 0.008, 2, {
    wall: stone,
    trim,
    roof: wc(isModern ? P.flatRoof[0] : P.terracottaDark),
    lit,
    boarded,
    parapet: isModern,
  }, seed);

  if (isModern) {
    roofClutter(f, u0, v0, u1, v1, topY, seed, { wall: stone });
  } else {
    pitchedRoof(f, u0, v0, u1, v1, topY, 0.1, wc(P.terracottaDark), {
      kind: 'gable',
      overhang: 0.015,
      trim,
      gableWall: stone,
      chimney: ridgeChimney(u0, v0, u1, v1, wc(P.bricks[0]), { kind: 'gable' }),
    });
    emitFrontEntry(f, (u0 + u1) / 2, v1, 0.008, 0.036, 0.085, wc(P.limestone[2]), wc(P.door));
  }

  // Non-overlapping corner crenellated watch-keep (0.03 gap from main hall)
  const keepH = 0.32;
  f.rbox(s, tU0, tV0, tU1, tV1, 0.008, keepH, stone);
  const kTop = 0.008 + keepH;
  for (const mu of [tU0 + 0.018, tU1 - 0.018]) {
    for (const mv of [tV0 + 0.018, tV1 - 0.018]) {
      f.box(s, mu, kTop, mv, 0.028, 0.028, 0.028, shade(stone, 0.92));
    }
  }
  f.rbox(s, tU0 + 0.025, tV0 + 0.025, tU1 - 0.025, tV1 - 0.025, kTop, 0.012, wc(P.slateDark));

  if (!boarded) {
    flagPole(f, (tU0 + tU1) / 2, (tV0 + tV1) / 2, kTop + 0.012, 0.14, civCol);
    cargoCrates(f, hu - 0.14, hv - 0.14, 0.008, seed + 3, { count: 2, scale: 0.85, barrels: true });
    if (isModern) {
      car(f, -0.14, hv - 0.12, true, wc(P.cars[3]), 0.008);
    } else {
      // Framed archery target easels (two timber legs + board + bullseye)
      for (const tu of [-0.22, -0.12]) {
        const tv = hv - 0.13;
        f.box(s, tu - 0.014, 0.008, tv, 0.007, 0.055, 0.007, wc(P.timber));
        f.box(s, tu + 0.014, 0.008, tv, 0.007, 0.055, 0.007, wc(P.timber));
        f.box(s, tu, 0.028, tv + 0.005, 0.044, 0.044, 0.01, wc(P.woodLight));
        f.box(s, tu, 0.036, tv + 0.011, 0.026, 0.026, 0.004, P.white);
        f.box(s, tu, 0.042, tv + 0.014, 0.012, 0.012, 0.003, P.red);
      }
    }
  }
}

function buildWatchtower(lot: Lot): void {
  const { f, hu, hv, era, lit, abandoned, damaged, civCol } = lot;
  const s = f.b.s, m = f.b.m;
  const boarded = abandoned || damaged;
  const wc = (c: RGB): RGB => weatherCol(lot, c);

  const plazaY = groundPlaza(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, 0, {
    col: wc(P.paving),
    curb: wc(P.limestone[2]),
    h: 0.008,
  });

  if (era <= 1) {
    // Timber palisade watchtower with thatch pitched hip roof
    for (const [pu, pv] of [[-0.1, -0.1], [0.1, -0.1], [-0.1, 0.1], [0.1, 0.1]]) {
      f.cyl(s, pu, plazaY, pv, 0.018, 0.28, wc(P.timber), 6);
    }
    f.box(s, 0, plazaY + 0.13, 0, 0.2, 0.015, 0.2, wc(P.wood));
    f.box(s, 0, plazaY + 0.28, 0, 0.26, 0.06, 0.26, wc(P.woodLight));
    const rTop = pitchedRoof(f, -0.13, -0.13, 0.13, 0.13, plazaY + 0.34, 0.11, wc(P.thatch), {
      kind: 'hip',
      overhang: 0.018,
      trim: wc(P.wood),
    });
    if (!boarded) {
      brazier(f, 0.2, 0.2, plazaY, 0.85, lit > 0);
      flagPole(f, 0, 0, rTop, 0.11, civCol);
    }
    return;
  }

  if (era >= 4) {
    // Concrete & steel observation bunker watchtower with panoramic glass cabin
    const conc = wc(P.concrete[2]);
    f.cyl(s, 0, plazaY, 0, 0.22, 0.07, shade(conc, 0.88), 8, 0.17);
    f.cyl(s, 0, plazaY + 0.07, 0, 0.15, 0.34, conc, 8, 0.13);
    const cabY = plazaY + 0.41;
    f.rbox(s, -0.17, -0.17, 0.17, 0.17, cabY, 0.025, shade(conc, 0.92));
    f.rbox(lit > 0 && !boarded ? f.b.e : f.b.g, -0.155, -0.155, 0.155, 0.155, cabY + 0.025, 0.065, lit > 0 && !boarded ? WARM_GLOW : GLASS_DAY, lit > 0 && !boarded ? { e: 0.5 } : {});
    f.rbox(s, -0.18, -0.18, 0.18, 0.18, cabY + 0.09, 0.02, P.steelDark);
    if (lit > 0 && !boarded) {
      beacon(f, 0, 0, cabY + 0.11, 0.08);
    } else {
      f.cyl(m, 0, cabY + 0.11, 0, 0.006, 0.08, P.steelDark, 6);
    }
    return;
  }

  // Medieval octagonal battered stone tower + corbels + timber hoarding + articulated hip roof
  const stone = wc(P.limestone[2]);
  f.cyl(s, 0, plazaY, 0, 0.22, 0.08, shade(stone, 0.9), 8, 0.17);
  f.cyl(s, 0, plazaY + 0.08, 0, 0.16, 0.34, stone, 8, 0.14);
  // Corbel brackets under overhanging timber fighting gallery
  for (const [cu, cv, su, sv] of [[0, 0.14, 0.036, 0.05], [0, -0.14, 0.036, 0.05], [0.14, 0, 0.05, 0.036], [-0.14, 0, 0.05, 0.036]]) {
    f.box(s, cu, plazaY + 0.385, cv, su, 0.035, sv, wc(P.timber));
  }
  f.box(s, 0, plazaY + 0.42, 0, 0.31, 0.08, 0.31, wc(P.timber));
  const rTop = pitchedRoof(f, -0.155, -0.155, 0.155, 0.155, plazaY + 0.5, 0.175, wc(P.slateDark), {
    kind: 'hip',
    overhang: 0.018,
    trim: wc(P.timber),
  });
  // Flush arrow slits embedded cleanly into tapered octagonal faces (zero floating)
  const slitCol = lit > 0 && !boarded ? WARM_GLOW : P.winDay;
  const slitBat = lit > 0 && !boarded ? f.b.e : s;
  f.box(slitBat, 0, plazaY + 0.24, 0.132, 0.024, 0.075, 0.036, slitCol, lit > 0 && !boarded ? { e: 0.9 } : {});
  f.box(slitBat, 0.132, plazaY + 0.24, 0, 0.036, 0.075, 0.024, slitCol, lit > 0 && !boarded ? { e: 0.9 } : {});
  if (!boarded) {
    brazier(f, Math.min(0.22, hu - 0.12), Math.min(0.22, hv - 0.12), plazaY, 0.85, lit > 0);
    flagPole(f, 0, 0, rTop, 0.12, civCol);
  }
}

function buildCitadel(lot: Lot): void {
  const { f, hu, hv, era, lit, abandoned, damaged, civCol } = lot;
  const s = f.b.s, m = f.b.m;
  const boarded = abandoned || damaged;
  const wc = (c: RGB): RGB => weatherCol(lot, c);
  const seed = lot.tx * 139 + lot.ty;

  pad(f, -hu + 0.015, -hv + 0.015, hu - 0.015, hv - 0.015, wc(P.slateDark), 0, 0.015);

  const isModern = era >= 4;
  const stone = wc(isModern ? P.concrete[2] : P.limestone[1]);
  const bR = Math.min(0.085, hu * 0.17, hv * 0.17);
  // Keep all bastions & turrets strictly inside [-hu + 0.03 .. hu - 0.03, -hv + 0.03 .. hv - 0.03]
  const bu0 = -hu + 0.035 + bR, bu1 = hu - 0.035 - bR;
  const bv0 = -hv + 0.035 + bR, bv1 = hv - 0.035 - bR;
  const wallH = 0.21;

  // Thick battered curtain walls with front gatehouse gap
  const gateHW = Math.min(0.09, hu * 0.18);
  f.rbox(s, bu0, bv0 - 0.022, bu1, bv0 + 0.022, 0.015, wallH, stone);
  f.rbox(s, bu0 - 0.022, bv0, bu0 + 0.022, bv1, 0.015, wallH, stone);
  f.rbox(s, bu1 - 0.022, bv0, bu1 + 0.022, bv1, 0.015, wallH, stone);
  f.rbox(s, bu0, bv1 - 0.022, -gateHW, bv1 + 0.022, 0.015, wallH, stone);
  f.rbox(s, gateHW, bv1 - 0.022, bu1, bv1 + 0.022, 0.015, wallH, stone);
  // Gatehouse bridge lintel + arch
  f.rbox(s, -gateHW, bv1 - 0.024, gateHW, bv1 + 0.024, 0.14, wallH - 0.125 + 0.025, shade(stone, 0.92));
  archFace(f, s, 0, bv1 + 0.024, 0, 1, 0, gateHW * 0.72, 0.015, 0.14, DARK_RECESS, 0, 0.004);

  // 4 corner octagonal bastions (conical turret cap or concrete bunker ring, zero OOB bare hip)
  for (const [cu, cv] of [[bu0, bv0], [bu1, bv0], [bu0, bv1], [bu1, bv1]]) {
    f.cyl(s, cu, 0.015, cv, bR, 0.26, shade(stone, 0.94), 8);
    if (isModern) {
      f.cyl(s, cu, 0.275, cv, bR * 1.05, 0.025, wc(P.slate), 8);
    } else {
      f.cyl(s, cu, 0.275, cv, bR * 1.08, 0.09, wc(P.slate), 8, 0.002);
    }
  }

  // Central armored command keep (clears curtain walls & bastions)
  const kU0 = -Math.max(0.18, hu - 0.06 - bR * 2);
  const kU1 = -kU0;
  const kV0 = -Math.max(0.18, hv - 0.06 - bR * 2);
  const kV1 = -kV0;
  const kTop = windowedBlock(f, kU0, kV0, kU1, kV1, 0.015, 4, {
    wall: shade(stone, 1.04),
    trim: wc(P.limestone[3]),
    roof: wc(P.slateDark),
    piers: true,
    lit,
    boarded,
  }, seed);

  // Grounded rooftop bulkhead + mast (directly seated, zero floating gap!)
  f.box(s, 0, kTop, 0, Math.min(0.12, (kU1 - kU0) * 0.4), 0.044, Math.min(0.12, (kV1 - kV0) * 0.4), wc(P.limestone[3]));
  f.cyl(m, 0, kTop + 0.044, 0.03, 0.01, 0.12, P.steelDark, 6);
  if (lit > 0 && !boarded) {
    f.box(f.b.e, 0, kTop + 0.164, 0.03, 0.018, 0.018, 0.018, BEACON, { e: 1 });
  }
  if (!boarded) flagPole(f, 0, kTop + 0.044 > 0 ? -0.02 : 0, kTop + 0.044, 0.17, civCol);
}

function buildSeaFort(lot: Lot): void {
  const { f, hu, hv, lit, abandoned, damaged, civCol } = lot;
  const s = f.b.s, m = f.b.m;
  const boarded = abandoned || damaged;
  const wc = (c: RGB): RGB => weatherCol(lot, c);

  // Ground cleanly at 0 on land tiles; extend below WATER_Y (-0.02) only when placed on water
  const onWater = isWaterTile(lot.t) || lot.t.elevation === 0;
  const baseBot = onWater ? -0.16 : 0;
  const deckY = 0.14;
  const rLimit = Math.min(hu, hv);
  const granite = wc(P.concrete[3]);

  // Battered octagonal granite breakwater + coping rim + fender pilings on water
  const bwR = rLimit - 0.05;
  const bwTopR = rLimit - 0.085;
  f.cyl(s, 0, baseBot, 0, bwR, deckY - baseBot, granite, 8, bwTopR);
  f.cyl(s, 0, deckY, 0, bwTopR + 0.005, 0.018, wc(P.limestone[2]), 8);
  if (onWater) {
    for (const [pu, pv] of [[-bwR + 0.02, 0.14], [bwR - 0.02, 0.14], [-bwR + 0.02, -0.14], [bwR - 0.02, -0.14]]) {
      timberPiling(f, pu, pv, deckY + 0.02, -0.2, 0.016, wc(P.timber));
    }
  } else {
    mooringBollard(f, -bwTopR * 0.65, bwTopR * 0.65, deckY + 0.018, 0.85);
    mooringBollard(f, bwTopR * 0.65, bwTopR * 0.65, deckY + 0.018, 0.85);
  }

  // Octagonal limestone casemate gun-deck + merlons
  const caseY = deckY + 0.018;
  const rCase = rLimit - 0.15;
  const caseH = 0.145;
  f.cyl(s, 0, caseY, 0, rCase, caseH, wc(P.limestone[1]), 8);
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    f.box(s, Math.cos(a) * (rCase - 0.022), caseY + caseH, Math.sin(a) * (rCase - 0.022), 0.032, 0.026, 0.032, wc(P.limestone[2]));
  }

  // Properly oriented naval cannon barrels anchored directly into casemate walls (zero floating!)
  const gunY = caseY + 0.085;
  for (const sign of [-1, 1]) {
    f.box(s, 0, gunY - 0.006, sign * (rCase - 0.01), 0.048, 0.036, 0.022, DARK_RECESS);
    f.hcylV(m, sign * (rCase - 0.04), sign * (rCase + 0.042), 0, gunY, 0.013, P.steelDark, 8);
    f.box(s, sign * (rCase - 0.01), gunY - 0.006, 0, 0.022, 0.036, 0.048, DARK_RECESS);
    f.hcylU(m, sign * (rCase - 0.04), sign * (rCase + 0.042), 0, gunY, 0.013, P.steelDark, 8);
  }

  // Striped octagonal lighthouse tower with UNCONDITIONAL lantern housing (dome never floats!)
  const lhY = caseY + caseH;
  f.cyl(s, 0, lhY, 0, 0.11, 0.13, wc(P.white), 8, 0.095);
  f.cyl(s, 0, lhY + 0.13, 0, 0.095, 0.11, civCol, 8, 0.08);
  const galY = lhY + 0.24;
  f.cyl(m, 0, galY, 0, 0.096, 0.02, P.steelDark, 8);
  // Always emit glazed lantern & mullions so copper dome stays grounded when lit === 0 or boarded
  const isLit = !boarded && lit > 0;
  f.cyl(isLit ? f.b.e : f.b.g, 0, galY + 0.02, 0, 0.068, 0.065, isLit ? WARM_GLOW : GLASS_DAY, 8, 0.068, undefined, isLit ? 0.9 : 0);
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
    f.box(m, Math.cos(a) * 0.068, galY + 0.02, Math.sin(a) * 0.068, 0.01, 0.065, 0.01, P.steelDark);
  }
  f.dome(s, 0, galY + 0.085, 0, 0.085, wc(P.copper), 10, 3, 1.1);
  if (!boarded) flagPole(f, 0, 0, galY + 0.085 + 0.09, 0.09, civCol);
}

function buildAmphitheater(lot: Lot): void {
  const { f, hu, hv, era, lit, abandoned, damaged } = lot;
  const s = f.b.s;
  const boarded = abandoned || damaged;
  const wc = (c: RGB): RGB => weatherCol(lot, c);

  const plazaY = groundPlaza(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, 0, {
    col: wc(P.limestone[2]),
    curb: wc(P.limestone[1]),
    h: 0.008,
    lamps: !boarded,
    lit: lit > 0,
  });

  const stone = wc(P.limestone[1]);
  const arenaR = Math.min(hu, hv) * 0.76;
  const centerV = hv * 0.08;

  // Sunken terracotta orchestra floor
  f.cyl(s, 0, plazaY, centerV, arenaR * 0.42, 0.008, wc(P.terracotta), 16);

  // Non-overlapping radial arc wedge tiers (zero coplanar/box interpenetration, zero degenerate tris)
  const segs = 12;
  const tiers = 3;
  const rBase = arenaR * 0.42;
  const rStep = (arenaR * 0.9 - rBase) / tiers;
  const tierHeights = [0.04, 0.085, 0.13];

  const pt = (r: number, a: number, y: number): V3 => [Math.cos(a) * r, y, centerV + Math.sin(a) * r];

  for (let tier = 0; tier < tiers; tier++) {
    const rIn = rBase + tier * rStep;
    const rOut = rIn + rStep;
    const yPrev = tier === 0 ? plazaY : plazaY + tierHeights[tier - 1];
    const yTop = plazaY + tierHeights[tier];
    const col = shade(stone, 1 - tier * 0.05);
    const riserCol = shade(col, 0.88);
    const sideCol = shade(col, 0.84);

    for (let i = 0; i < segs; i++) {
      const a0 = Math.PI + (i / segs) * Math.PI;
      const a1 = Math.PI + ((i + 1) / segs) * Math.PI;
      // Inner riser (faces orchestra center)
      f.quad(s, pt(rIn, a0, yPrev), pt(rIn, a1, yPrev), pt(rIn, a1, yTop), pt(rIn, a0, yTop), riserCol);
      // Top seating tread
      f.quad(s, pt(rOut, a0, yTop), pt(rIn, a0, yTop), pt(rIn, a1, yTop), pt(rOut, a1, yTop), col);
      // Outer perimeter arcade wall on outermost tier
      if (tier === tiers - 1) {
        f.quad(s, pt(rOut, a1, plazaY), pt(rOut, a0, plazaY), pt(rOut, a0, yTop), pt(rOut, a1, yTop), riserCol);
      }
      // Solid end-caps at semicircle ends (a = PI and a = 2*PI)
      if (i === 0) {
        f.quad(s, pt(rOut, a0, plazaY), pt(rIn, a0, plazaY), pt(rIn, a0, yTop), pt(rOut, a0, yTop), sideCol);
      }
      if (i === segs - 1) {
        f.quad(s, pt(rIn, a1, plazaY), pt(rOut, a1, plazaY), pt(rOut, a1, yTop), pt(rIn, a1, yTop), sideCol);
      }
    }
  }

  // Outer buttress pilasters around cavea exterior
  const outerR = rBase + tiers * rStep;
  for (let i = 1; i < 8; i++) {
    const a = Math.PI + (i / 8) * Math.PI;
    f.box(s, Math.cos(a) * outerR, plazaY, centerV + Math.sin(a) * outerR, 0.022, tierHeights[2], 0.022, wc(P.limestone[2]), { rotY: -a });
  }

  // Unburied skene backdrop wall + forward colonnade facing orchestra
  const skV0 = hv - 0.11, skV1 = hv - 0.05;
  const skHW = arenaR * 0.78;
  f.rbox(s, -skHW, skV0, skHW, skV1, plazaY, 0.16, stone);
  pitchedRoof(f, -skHW, skV0, skHW, skV1, plazaY + 0.16, 0.05, wc(era >= 4 ? P.copperDark : P.terracotta), {
    kind: 'gable',
    overhang: 0.012,
    trim: wc(P.marble[0]),
  });
  // Street-side arched entrance on skene +v face
  archFace(f, s, 0, skV1, 0, 1, 0, 0.045, plazaY, plazaY + 0.1, wc(P.door), 0, 0.004);
  // Four marble proscenium columns cleanly in front of skene (orchestra side, zero overlap)
  for (let i = 0; i < 4; i++) {
    const cu = -skHW * 0.72 + (i / 3) * (skHW * 1.44);
    f.cyl(s, cu, plazaY, skV0 - 0.032, 0.013, 0.13, wc(P.marble[0]), 8);
  }
  f.rbox(s, -skHW * 0.82, skV0 - 0.048, skHW * 0.82, skV0 - 0.014, plazaY + 0.13, 0.024, wc(P.marble[0]));

  if (lit > 0 && !boarded) {
    brazier(f, 0, centerV, plazaY + 0.008, 0.85, true);
  }
}

function buildMageTower(lot: Lot): void {
  const { f, hu, hv, lit, abandoned, damaged } = lot;
  const s = f.b.s, m = f.b.m;
  const boarded = abandoned || damaged;
  const wc = (c: RGB): RGB => weatherCol(lot, c);

  // Weathered slate & dark limestone arcane observatory (zero banned/indigo hexes!)
  const plazaY = groundPlaza(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, 0, {
    col: wc(P.limestone[3]),
    curb: wc(P.slateDark),
    h: 0.01,
  });

  const slateDark = wc(P.slateDark);
  const slate = wc(P.slate);
  const stone = wc(P.limestone[2]);

  // Stepped octagonal basalt plinth + lower sanctum with radial stone buttresses
  f.cyl(s, 0, plazaY, 0, 0.25, 0.032, slateDark, 8, 0.235);
  const sancY = plazaY + 0.032;
  f.cyl(s, 0, sancY, 0, 0.21, 0.16, slate, 8, 0.18);
  for (const [bu, bv, su, sv] of [[0, 0.19, 0.032, 0.06], [0, -0.19, 0.032, 0.06], [0.19, 0, 0.06, 0.032], [-0.19, 0, 0.06, 0.032]]) {
    f.box(s, bu, sancY, bv, su, 0.14, sv, stone);
  }
  archFace(f, s, 0, 0.22, 0, 1, 0, 0.036, sancY, sancY + 0.105, wc(P.door), 0, 0.003);

  // Corbelled observation gallery collar with gold trim
  const galY = sancY + 0.16;
  f.cyl(s, 0, galY, 0, 0.21, 0.024, stone, 8);
  f.cyl(m, 0, galY + 0.024, 0, 0.215, 0.007, P.gold, 8);

  // Upper tapered octagonal spire + flush vertical lancet slits (zero floating faces!)
  const spY = galY + 0.031;
  const spH = 0.35;
  f.cyl(s, 0, spY, 0, 0.165, spH, slateDark, 8, 0.12);
  const isLit = !boarded && lit > 0;
  const lancetCol = isLit ? WARM_GLOW : P.winDay;
  const lancetBat = isLit ? f.b.e : s;
  for (const [nu, nv] of [[0, 1], [1, 0], [0, -1], [-1, 0]]) {
    f.box(
      lancetBat,
      nu * 0.128,
      spY + 0.05,
      nv * 0.128,
      nu === 0 ? 0.036 : 0.046,
      0.19,
      nv === 0 ? 0.036 : 0.046,
      lancetCol,
      isLit ? { e: 0.9 } : {}
    );
  }

  // Grounded brass/copper armillary crown cradling central astral orb (zero floating crystal!)
  const crownY = spY + spH;
  f.cyl(s, 0, crownY, 0, 0.135, 0.024, stone, 8);
  const prongY = crownY + 0.024;
  for (const [pu, pv] of [[-0.088, 0], [0.088, 0], [0, -0.088], [0, 0.088]]) {
    f.box(m, pu, prongY, pv, 0.024, 0.11, 0.024, wc(P.gold));
  }
  // Cross-cradle arms connecting prongs physically to the astral orb
  f.box(m, 0, prongY + 0.065, 0, 0.18, 0.014, 0.018, wc(P.copper));
  f.box(m, 0, prongY + 0.065, 0, 0.018, 0.014, 0.18, wc(P.copper));
  f.cyl(m, 0, prongY, 0, 0.014, 0.065, wc(P.copper), 6);
  f.ellipsoid(
    isLit ? f.b.e : f.b.g,
    0,
    prongY + 0.085,
    0,
    0.048,
    0.06,
    0.048,
    isLit ? WARM_GLOW : GLASS_DAY,
    8,
    5,
    isLit ? 0.85 : 0
  );

  if (!boarded) {
    brazier(f, -0.24, 0.24, plazaY, 0.85, lit > 0);
    brazier(f, 0.24, 0.24, plazaY, 0.85, lit > 0);
  }
}

function buildRuins(lot: Lot): void {
  const { f, hu, hv, r } = lot;
  const s = f.b.s;
  const wc = (c: RGB): RGB => weatherCol(lot, c);

  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(P.concrete[3]), 0, 0.008);
  const stone = wc(P.limestone[3]);

  if (lot.t.breached) {
    // Stepped broken rampart bastions + angled rubble + scorched lane + charred timber + embers
    f.rbox(s, -hu + 0.06, -0.1, -0.15, 0.1, 0.008, 0.21, stone);
    f.rbox(s, -hu + 0.06, -0.1, -0.22, 0.04, 0.218, 0.055, shade(stone, 0.92));
    f.rbox(s, 0.15, -0.1, hu - 0.06, 0.1, 0.008, 0.17, shade(stone, 0.9));
    f.box(s, -0.14, 0.008, 0.18, 0.07, 0.036, 0.05, shade(stone, 0.85), { rotY: 0.45 });
    f.box(s, 0.16, 0.008, -0.18, 0.06, 0.03, 0.045, shade(stone, 0.88), { rotY: -0.35 });
    f.rbox(s, -0.14, -hv + 0.04, 0.14, hv - 0.04, 0.008, 0.008, shade(P.asphalt, 0.55));
    f.hcylU(s, -0.12, 0.08, -0.06, 0.024, 0.016, shade(P.timber, 0.45), 6);
    f.box(f.b.e, -0.04, 0.016, 0.03, 0.055, 0.022, 0.055, rgb('#ff8a24'), { e: 1 });
    return;
  }

  // Stepped broken L-wall ashlar courses + stone lintel arch stub + fallen column drum + overgrown shrubs/tree
  f.rbox(s, -hu + 0.08, -hv + 0.08, hu - 0.14, -hv + 0.18, 0.008, 0.13, stone);
  f.rbox(s, -hu + 0.08, -hv + 0.08, -0.02, -hv + 0.18, 0.138, 0.075, shade(stone, 0.95));
  f.rbox(s, -hu + 0.08, -hv + 0.18, -hu + 0.18, 0.06, 0.008, 0.11, shade(stone, 0.92));
  // Broken pier + stone lintel beam
  f.rbox(s, -hu + 0.08, 0.06, -hu + 0.18, 0.15, 0.008, 0.16, shade(stone, 0.94));
  f.rbox(s, -hu + 0.07, -hv + 0.14, -hu + 0.19, 0.16, 0.168, 0.034, wc(P.limestone[2]));
  // Standing broken columns + fallen drum
  f.cyl(s, 0.15, 0.008, 0.14, 0.036, 0.17, wc(P.limestone[1]), 8);
  f.cyl(s, -0.07, 0.008, 0.16, 0.034, 0.095, wc(P.limestone[2]), 8);
  f.hcylU(s, 0.01, 0.14, 0.28, 0.008 + 0.03, 0.03, wc(P.limestone[2]), 8);
  // Mossy rubble & wild tree
  f.dome(s, -0.18, 0.008, 0.25, 0.042, P.hedge, 6, 2, 0.9);
  f.box(s, 0.24, 0.008, 0.26, 0.055, 0.026, 0.045, shade(stone, 0.86), { rotY: 0.4 });
  f.tree(0.18, -0.02, 0.52, r(3));
}

/* ------------------------------------------------------------------------------------------ */
/* AD6 civic alternative designs (docs/art-direction/ad6_civic_waterfront.md)                   */
/* Each keeps its type's identity cue (flag/clock, red bays, blue lamp, red cross, bell, dome,   */
/* sanctuary glow) and changes massing + palette, so repeats read as siblings, not clones.      */
/* ------------------------------------------------------------------------------------------ */

/** Town hall B: brick civic hall with a front belfry tower and copper spire. */
function townHallBelfry(lot: Lot, plazaY: number): void {
  const { f, hu, hv, era, lit, abandoned, damaged, civCol } = lot;
  const s = f.b.s;
  const boarded = abandoned || damaged;
  const on = lit > 0 && !boarded;
  const wc = (c: RGB): RGB => weatherCol(lot, c);
  const seed = lot.tx * 71 + lot.ty + 5;
  const wall = wc(era >= 5 ? LIME_HI : BRICK);
  const trim = wc(era >= 5 ? P.marble[2] : LIME_HI);
  const roof = wc(P.slateDark);
  const copper = wc(TEAL);

  const u0 = -hu + 0.08, u1 = hu - 0.08, v0 = -hv + 0.12, v1 = hv - 0.26;
  const floors = hu >= 0.85 && hv >= 0.85 ? 4 : 3;
  const topY = windowedBlock(f, u0, v0, u1, v1, plazaY, floors, {
    wall,
    trim,
    roof,
    bayW: 0.11,
    piers: true,
    lit,
    boarded,
    shop: false,
    parapet: false,
    entrance: false,
  }, seed);
  pitchedRoof(f, u0, v0, u1, v1, topY, 0.12, roof, {
    kind: 'hip',
    overhang: 0.018,
    trim,
    chimney: ridgeChimney(u0, v0, u1, v1, wall, { kind: 'hip', avoidU: [-0.12, 0.12] }),
  });

  // Belfry tower standing proud of the facade (its own faces never share the hall's planes)
  const tw = Math.min(0.085, hu * 0.17);
  const tv0 = v1 - 0.12, tv1 = v1 + 0.07;
  const tcv = (tv0 + tv1) / 2;
  const towerTop = topY + 0.3;
  f.rbox(s, -tw, tv0, tw, tv1, plazaY, towerTop - plazaY, wall, { top: trim });
  band(f, -tw, tv0, tw, tv1, plazaY + FLOOR_H * 1.25, 0.018, 0.008, trim);
  band(f, -tw, tv0, tw, tv1, topY + 0.03, 0.02, 0.009, trim);
  band(f, -tw, tv0, tw, tv1, towerTop - 0.036, 0.03, 0.013, trim);

  // Belfry openings on the three free faces + clock faces below them
  const by0 = towerTop - 0.13, by1 = towerTop - 0.045;
  const ohw = tw * 0.5;
  archFace(f, s, 0, tv1, 0, 1, 0, ohw + 0.008, by0, by1, trim, 0, 0.0035);
  archFace(f, s, 0, tv1, 0, 1, 0, ohw, by0 + 0.006, by1 - 0.004, DARK_RECESS, 0, 0.006);
  for (const sg of [-1, 1]) {
    archFace(f, s, sg * tw, tcv, sg, 0, 0, ohw + 0.008, by0, by1, trim, 0, 0.0035);
    archFace(f, s, sg * tw, tcv, sg, 0, 0, ohw, by0 + 0.006, by1 - 0.004, DARK_RECESS, 0, 0.006);
    clockFace(f, sg * (tw + 0.002), tcv, sg, 0, topY + 0.11, 0.032, on);
  }
  clockFace(f, 0, tv1 + 0.002, 0, 1, topY + 0.11, 0.034, on);
  f.hip(s, 0, towerTop, tcv, tw * 2 + 0.03, tv1 - tv0 + 0.03, 0.26, copper);
  f.cyl(f.b.m, 0, towerTop + 0.26, tcv, 0.005, 0.06, P.gold, 4);

  // Arched entrance at the tower foot with a two-step stoop
  f.rbox(s, -0.07, tv1 - 0.002, 0.07, tv1 + 0.045, plazaY, 0.012, shade(trim, 0.9));
  archFace(f, s, 0, tv1, 0, 1, 0, 0.042, plazaY + 0.012, plazaY + 0.13, trim, 0, 0.0035);
  archFace(f, on ? f.b.e : s, 0, tv1, 0, 1, 0, 0.032, plazaY + 0.012, plazaY + 0.12, on ? WARM_GLOW : wc(P.door), on ? 0.85 : 0, 0.006);

  if (!boarded) {
    fountain(f, 0, hv - 0.068, Math.min(0.05, hv * 0.08), plazaY, lit > 0);
    lampPost(f, -hu + 0.07, hv - 0.06, plazaY, 0.09, lit > 0);
    lampPost(f, hu - 0.07, hv - 0.06, plazaY, 0.09, lit > 0);
    bench(f, -hu + 0.14, hv - 0.14, true, plazaY);
    bench(f, hu - 0.14, hv - 0.14, true, plazaY);
    flagPole(f, -tw - 0.05, tv1 + 0.03, plazaY, 0.2, civCol);
    flagPole(f, tw + 0.05, tv1 + 0.03, plazaY, 0.2, wc(P.white));
  }
}

/** Fire station B: cream brick, hose tower on the left, three square bays, flat parapet roof. */
function fireStationCream(lot: Lot): void {
  const { f, hu, hv, lit, abandoned, damaged } = lot;
  const s = f.b.s, m = f.b.m;
  const boarded = abandoned || damaged;
  const wc = (c: RGB): RGB => weatherCol(lot, c);
  const seed = lot.tx * 103 + lot.ty + 3;
  const u0 = -hu + MARGIN, u1 = hu - MARGIN, v0 = -hv + MARGIN, v1 = hv - MARGIN - 0.1;
  const brick = wc(CIV.creamBrick);
  const trim = wc(CIV.creamBrickTrim);
  const red = wc(CIV.fireRed);
  const towerW = Math.min(0.2, (u1 - u0) * 0.25);
  const tU1 = u0 + towerW;
  const mainU0 = tU1 + 0.004;
  const fh = 0.13;

  windowedBlock(f, mainU0, v0, u1, v1, 0.008, 2, {
    wall: brick,
    trim,
    roof: wc(P.flatRoof[0]),
    bayW: 0.16,
    lit,
    boarded,
    blind: [3],
    entrance: false,
    floorH: fh,
  }, seed);
  ringBand(f, mainU0, v0, u1, v1, 0.008 + fh, 0.012, 0.006, red);

  // Three square apparatus bays with white surrounds and panelled red doors
  const span = u1 - mainU0;
  const bayHW = Math.min(0.07, (span / 3) * 0.36);
  const bays: number[] = [];
  for (let i = 0; i < 3; i++) bays.push(mainU0 + span * ((i + 0.5) / 3));
  for (const gu of bays) {
    f.rbox(s, gu - bayHW - 0.012, v1 - 0.002, gu + bayHW + 0.012, v1 + 0.016, 0.008, fh - 0.006, trim);
    f.face(s, gu, v1 + 0.016, 0, 1, -bayHW, bayHW, 0.008, fh - 0.018, red, 0, 0.003);
    for (const py of [0.045, 0.075, 0.105]) {
      f.face(s, gu, v1 + 0.016, 0, 1, -bayHW * 0.86, bayHW * 0.86, py, py + 0.005, shade(red, 0.72), 0, 0.005);
    }
  }

  // Hose-drying tower on the left with a flat parapet roof and a beacon
  const tV1 = v0 + Math.min(0.26, (v1 - v0) * 0.7);
  const tTop = windowedBlock(f, u0, v0, tU1, tV1, 0.008, 4, {
    wall: brick,
    trim,
    roof: wc(P.flatRoof[0]),
    lit,
    boarded,
    blind: [1],
    entrance: false,
    clutter: false,
  }, seed + 11);
  const tCU = (u0 + tU1) / 2, tCV = (v0 + tV1) / 2;
  ringBand(f, u0, v0, tU1, tV1, tTop - 0.047, 0.016, 0.006, red);
  if (lit > 0 && !boarded) {
    beacon(f, tCU, tCV, tTop + 0.016, 0.04);
  } else {
    f.cyl(m, tCU, tTop + 0.016, tCV, 0.005, 0.04, P.steelDark, 5, 0.002);
  }

  if (!boarded) {
    const fU = bays[1], fV = v1 + 0.062;
    f.box(m, fU, 0.014, fV, 0.11, 0.026, 0.04, P.red);
    f.box(f.b.g, fU + 0.03, 0.04, fV, 0.036, 0.014, 0.036, WIN_DAY);
    f.box(s, fU - 0.015, 0.04, fV, 0.068, 0.008, 0.022, P.white);
    lampPost(f, u0 + 0.04, hv - 0.05, 0.008, 0.085, lit > 0);
  }
}

/** Fire station C (era >= 4): concrete hall, red fascia, glazed bays and a red lattice drill tower. */
function fireStationModern(lot: Lot): void {
  const { f, hu, hv, lit, abandoned, damaged } = lot;
  const s = f.b.s, m = f.b.m;
  const boarded = abandoned || damaged;
  const on = lit > 0 && !boarded;
  const wc = (c: RGB): RGB => weatherCol(lot, c);
  const seed = lot.tx * 103 + lot.ty + 7;
  const u0 = -hu + MARGIN, u1 = hu - MARGIN, v0 = -hv + MARGIN, v1 = hv - MARGIN - 0.1;
  const red = wc(CIV.fireRed);
  const drillW = Math.min(0.15, (u1 - u0) * 0.2);
  const mainU1 = u1 - drillW - 0.02;
  const fh = 0.125;

  const topY = windowedBlock(f, u0, v0, mainU1, v1, 0.008, 2, {
    wall: wc(CIV.concrete),
    trim: wc(CIV.concreteDark),
    roof: wc(P.flatRoof[0]),
    win: GLASS_DAY,
    bayW: 0.18,
    lit,
    boarded,
    blind: [1],
    entrance: false,
    clutter: false,
    floorH: fh,
  }, seed);
  ringBand(f, u0, v0, mainU1, v1, topY - 0.047, 0.026, 0.008, red);
  detail(f, () => {
    const ru = (u0 + mainU1) / 2;
    hvac(f, ru - (mainU1 - u0) * 0.22, (v0 + v1) / 2 - 0.04, topY, 0.07, 0.05, 0.035);
    hvac(f, ru + (mainU1 - u0) * 0.18, (v0 + v1) / 2 + 0.05, topY, 0.05, 0.05, 0.03);
  });

  // Two wide glazed apparatus bays in red frames (warm glow inside when lit)
  const span = mainU1 - u0;
  const bayHW = Math.min(0.1, span * 0.2);
  for (const gu of [u0 + span * 0.27, u0 + span * 0.73]) {
    f.rbox(s, gu - bayHW - 0.012, v1 - 0.002, gu + bayHW + 0.012, v1 + 0.014, 0.008, fh - 0.004, red);
    f.face(on ? f.b.e : f.b.g, gu, v1 + 0.014, 0, 1, -bayHW, bayHW, 0.008, fh - 0.016, on ? WARM_LAMP : GLASS_DAY, on ? 0.55 : 0, 0.003);
    for (const py of [0.05, 0.085]) {
      f.face(s, gu, v1 + 0.014, 0, 1, -bayHW, bayHW, py, py + 0.004, wc(CIV.concreteDark), 0, 0.005);
    }
  }

  // Lattice drill tower: red posts (core silhouette) + braces (near-only detail)
  const dU0 = u1 - drillW, dV0 = v0, dV1 = v0 + drillW;
  const H = 0.5;
  const pu = [dU0 + 0.006, u1 - 0.006], pv = [dV0 + 0.006, dV1 - 0.006];
  f.rbox(s, dU0 - 0.008, dV0 - 0.008, u1 + 0.008, dV1 + 0.008, 0.008, 0.012, wc(CIV.concreteDark));
  for (const a of pu) for (const b of pv) f.box(m, a, 0.02, b, 0.012, H, 0.012, red);
  detail(f, () => {
    for (let k = 1; k <= 4; k++) {
      const y = 0.02 + (H * k) / 5;
      for (const b of pv) f.box(m, (dU0 + u1) / 2, y, b, drillW - 0.012, 0.008, 0.008, red);
      for (const a of pu) f.box(m, a, y + 0.014, (dV0 + dV1) / 2, 0.008, 0.008, drillW - 0.012, red);
    }
  });
  f.rbox(s, dU0 - 0.004, dV0 - 0.004, u1 + 0.004, dV1 + 0.004, 0.02 + H, 0.014, wc(CIV.concreteDark));
  if (on) beacon(f, (dU0 + u1) / 2, (dV0 + dV1) / 2, 0.034 + H, 0.04);

  if (!boarded) {
    const fU = u0 + span * 0.27, fV = v1 + 0.062;
    f.box(m, fU, 0.014, fV, 0.11, 0.026, 0.04, P.red);
    f.box(f.b.g, fU + 0.03, 0.04, fV, 0.036, 0.014, 0.036, WIN_DAY);
    f.box(s, fU - 0.015, 0.04, fV, 0.068, 0.008, 0.022, P.white);
    lampPost(f, u1 - 0.04, hv - 0.05, 0.008, 0.085, lit > 0);
  }
}

/** Police B (era >= 3): three-storey brick precinct, blue hip roof, conical corner turret, blue lamps. */
function policeTurret(lot: Lot, plazaY: number, u0: number, v0: number, u1: number, v1: number): void {
  const { f, lit, abandoned, damaged } = lot;
  const s = f.b.s, m = f.b.m;
  const boarded = abandoned || damaged;
  const on = lit > 0 && !boarded;
  const wc = (c: RGB): RGB => weatherCol(lot, c);
  const seed = lot.tx * 109 + lot.ty + 3;
  const brick = wc(BRICK);
  const trim = wc(LIME_HI);
  const roof = wc(CIV.policeBlueRoof);

  const topY = windowedBlock(f, u0, v0, u1, v1, plazaY, 3, {
    wall: brick,
    trim,
    roof,
    bayW: 0.13,
    lit,
    boarded,
    parapet: false,
    entrance: false,
  }, seed);
  pitchedRoof(f, u0, v0, u1, v1, topY, 0.1, roof, { kind: 'hip', overhang: 0.016, trim });

  // Corner turret (8-sided, so none of its faces lines up with the block's walls) with a blue cone
  const tr = Math.min(0.075, (u1 - u0) * 0.11);
  const tcu = u0 + tr * 0.4, tcv = v1 - tr * 0.4;
  f.cyl(s, tcu, plazaY, tcv, tr, topY + 0.06 - plazaY, brick, 8, tr, trim);
  f.cyl(s, tcu, topY + 0.02, tcv, tr + 0.008, 0.016, trim, 8);
  f.cyl(s, tcu, topY + 0.06, tcv, tr + 0.012, 0.14, roof, 8, 0);
  f.cyl(m, tcu, topY + 0.2, tcv, 0.004, 0.04, P.gold, 4);

  emitFrontEntry(f, 0, v1, plazaY, 0.046, 0.095, trim, wc(P.door));
  blueLamps(f, 0.078, v1 + 0.032, plazaY, on);

  if (!boarded) {
    car(f, u1 - 0.09, v1 + 0.06, true, wc(P.cars[3]), plazaY);
    lampPost(f, u1 - 0.04, v1 + 0.05, plazaY, 0.085, lit > 0);
  }
}

/** Hospital B (era >= 4): podium with twin ward slabs, a glass skybridge, green roof and helipad. */
function hospitalTwinSlab(lot: Lot, plazaY: number): void {
  const { f, hu, hv, level, lit, abandoned, damaged } = lot;
  const s = f.b.s;
  const boarded = abandoned || damaged;
  const on = lit > 0 && !boarded;
  const wc = (c: RGB): RGB => weatherCol(lot, c);
  const seed = lot.tx * 79 + lot.ty + 21;
  const white = wc(P.white);
  const trim = wc(P.limestone[2]);
  const u0 = -hu + MARGIN, u1 = hu - MARGIN, v0 = -hv + MARGIN, v1 = hv - MARGIN;
  const pv1 = v1 - 0.04;

  const pTop = windowedBlock(f, u0, v0, u1, pv1, plazaY, 1, {
    wall: white,
    trim: wc(P.concrete[1]),
    roof: wc(rgb('#b8c9c6')),
    bayW: 0.15,
    lit,
    boarded,
    clutter: false,
    floorH: FLOOR_H * 1.2,
  }, seed);

  // Ambulance canopy (same identity cue as design A)
  const canHalf = Math.min(0.14, (u1 - u0) * 0.24);
  const canY = plazaY + FLOOR_H * 1.15;
  f.rbox(s, -canHalf, pv1 - 0.002, canHalf, pv1 + 0.055, canY, 0.018, wc(P.red));
  for (const cu of [-canHalf + 0.018, canHalf - 0.018]) {
    f.cyl(f.b.m, cu, plazaY, pv1 + 0.042, 0.008, canY - plazaY, P.steel, 6);
  }
  if (on) f.box(f.b.e, 0, canY + 0.004, pv1 + 0.056, canHalf * 1.1, 0.01, 0.004, WARM_LAMP, { e: 1 });

  // Twin ward slabs of different heights
  const gap = 0.06;
  const tv0 = v0 + 0.05, tv1 = pv1 - 0.06;
  const L: [number, number] = [u0 + 0.02, -gap];
  const R: [number, number] = [gap, u1 - 0.02];
  const slab = (r: [number, number], fl: number, sd: number, clutter: boolean): number =>
    windowedBlock(f, r[0], tv0, r[1], tv1, pTop, fl, {
      wall: wc(P.modern[0]),
      trim,
      roof: wc(rgb('#c4d2cf')),
      win: GLASS_DAY,
      lit,
      boarded,
      piers: true,
      entrance: false,
      clutter,
    }, sd);
  const topL = slab(L, 3 + level, seed + 1, false);
  const topR = slab(R, 2 + level, seed + 2, true);

  // Glass skybridge between the slabs (ends buried 0.01 inside each slab)
  const bcv = (tv0 + tv1) / 2;
  const bY = pTop + FLOOR_H * 1.1;
  f.rbox(f.b.m, L[1] - 0.01, bcv - 0.05, R[0] + 0.01, bcv + 0.05, bY - 0.008, 0.008, P.steel);
  f.rbox(f.b.g, L[1] - 0.01, bcv - 0.046, R[0] + 0.01, bcv + 0.046, bY, FLOOR_H * 0.85, GLASS_VAULT);

  // Green roof between and in front of the slabs
  pad(f, L[1] + 0.004, tv0 + 0.01, R[0] - 0.004, bcv - 0.06, P.lawn, pTop, 0.006);
  pad(f, u0 + 0.03, tv1 + 0.012, u1 - 0.03, pv1 - 0.03, shade(P.lawn, 0.92), pTop, 0.006);

  // Red cross plaque on the lower slab
  const rcu = (R[0] + R[1]) / 2;
  f.box(s, rcu, topR - 0.11, tv1 + 0.008, 0.125, 0.125, 0.012, white);
  const crossV = tv1 + 0.016;
  f.box(s, rcu, topR - 0.152, crossV, 0.028, 0.088, 0.006, P.red);
  f.box(s, rcu - 0.029, topR - 0.122, crossV, 0.03, 0.028, 0.006, P.red);
  f.box(s, rcu + 0.029, topR - 0.122, crossV, 0.03, 0.028, 0.006, P.red);

  // Helipad on the taller slab
  const lcu = (L[0] + L[1]) / 2;
  const hR = Math.min(0.13, (L[1] - L[0]) * 0.4, (tv1 - tv0) * 0.36);
  f.cyl(s, lcu, topL, bcv, hR, 0.048, wc(P.concrete[0]), 12);
  const hY = topL + 0.048;
  const barLen = hR * 0.65, barOff = hR * 0.28;
  f.box(s, lcu - barOff, hY, bcv, 0.018, 0.005, barLen, P.red);
  f.box(s, lcu + barOff, hY, bcv, 0.018, 0.005, barLen, P.red);
  f.box(s, lcu, hY, bcv, barOff * 2 - 0.018, 0.005, 0.018, P.red);
  const bOff = hR * 0.68;
  for (const [bu, bv] of [[lcu - bOff, bcv - bOff], [lcu + bOff, bcv + bOff]]) {
    f.box(f.b.m, bu, hY, bv, 0.018, 0.006, 0.018, P.steelDark);
    f.box(on ? f.b.e : s, bu, hY + 0.006, bv, 0.014, 0.012, 0.014, on ? BEACON : P.steelDark, on ? { e: 1 } : {});
  }

  if (!boarded) {
    lampPost(f, -hu + 0.07, hv - 0.05, plazaY, 0.085, lit > 0);
    lampPost(f, hu - 0.07, hv - 0.05, plazaY, 0.085, lit > 0);
  }
}

/** School B (era >= 2): L-plan with a tall gym wing, schoolyard with a hoop, and a bell-cote clock. */
function schoolLPlan(lot: Lot, plazaY: number): void {
  const { f, hu, hv, era, r, lit, abandoned, damaged, civCol } = lot;
  const s = f.b.s;
  const boarded = abandoned || damaged;
  const on = lit > 0 && !boarded;
  const wc = (c: RGB): RGB => weatherCol(lot, c);
  const seed = lot.tx * 89 + lot.ty + 13;
  const u0 = -hu + MARGIN, u1 = hu - MARGIN, v0 = -hv + MARGIN, v1 = hv - MARGIN - 0.04;
  const brick = wc(era <= 2 ? P.stucco[1] : P.bricks[0]);
  const trim = wc(era <= 2 ? P.limestone[2] : P.limestone[1]);
  const roof = wc(era <= 2 ? P.terracottaDark : P.terracotta);
  const flip = r(11) < 0.5;
  const vSplit = v0 + (v1 - v0) * 0.48;

  const topY = windowedBlock(f, u0, v0, u1, vSplit, plazaY, 2, {
    wall: brick,
    trim,
    roof,
    bayW: 0.13,
    lit,
    boarded,
    parapet: false,
    entrance: false,
  }, seed);
  pitchedRoof(f, u0, v0, u1, vSplit, topY, 0.1, roof, {
    kind: 'gable',
    ridgeU: true,
    overhang: 0.018,
    trim,
    gableWall: brick,
  });

  // Gym wing: one tall storey, gable end to the street
  const wW = (u1 - u0) * 0.42;
  const wu0 = flip ? u1 - wW : u0 + 0.004;
  const wu1 = flip ? u1 - 0.004 : u0 + wW;
  const gymTop = windowedBlock(f, wu0, vSplit + 0.002, wu1, v1, plazaY, 1, {
    wall: shade(brick, 0.97),
    trim,
    roof,
    bayW: 0.12,
    lit,
    boarded,
    parapet: false,
    entrance: false,
    blind: [2],
    floorH: FLOOR_H * 1.5,
  }, seed + 5);
  pitchedRoof(f, wu0, vSplit + 0.002, wu1, v1, gymTop, 0.08, roof, {
    kind: 'gable',
    ridgeU: false,
    overhang: 0.012,
    trim,
    gableWall: shade(brick, 0.97),
  });

  // Schoolyard in the open corner
  const yu0 = flip ? u0 : wu1 + 0.006;
  const yu1 = flip ? wu0 - 0.006 : u1;
  const ycu = (yu0 + yu1) / 2;
  pad(f, yu0, vSplit + 0.006, yu1, v1 + 0.02, wc(rgb('#b9b2a4')), plazaY, 0.004);
  emitFrontEntry(f, ycu, vSplit, plazaY, 0.04, 0.09, trim, wc(P.door));

  // Bell-cote with clock on the main ridge above the yard
  const cv = (v0 + vSplit) / 2;
  f.box(s, ycu, topY, cv, 0.1, 0.17, 0.1, trim);
  const cTop = pitchedRoof(f, ycu - 0.052, cv - 0.052, ycu + 0.052, cv + 0.052, topY + 0.17, 0.08, wc(TEAL), {
    kind: 'hip',
    overhang: 0.01,
    trim,
  });
  f.cyl(f.b.m, ycu, cTop, cv, 0.005, 0.045, P.gold, 5, 0.001);
  clockFace(f, ycu, cv + 0.052, 0, 1, topY + 0.125, 0.028, on);

  if (!boarded) {
    hoop(f, flip ? yu0 + 0.05 : yu1 - 0.05, vSplit + 0.03, plazaY + 0.004, 1);
    f.tree(flip ? hu - 0.09 : -hu + 0.09, hv - 0.06, 0.42, r(1));
    lampPost(f, ycu, hv - 0.05, plazaY, 0.08, lit > 0);
    flagPole(f, flip ? -hu + 0.08 : hu - 0.08, hv - 0.06, plazaY, 0.16, civCol);
  }
}

/** University B (era >= 2): sandstone collegiate quad with a gothic gate tower instead of a dome. */
function universityGothic(lot: Lot): void {
  const { f, hu, hv, era, r, lit, abandoned, damaged } = lot;
  const s = f.b.s;
  const boarded = abandoned || damaged;
  const on = lit > 0 && !boarded;
  const wc = (c: RGB): RGB => weatherCol(lot, c);
  const seed = lot.tx * 97 + lot.ty + 31;
  const u0 = -hu + MARGIN, u1 = hu - MARGIN, v0 = -hv + MARGIN, v1 = hv - MARGIN - 0.06;
  const du = u1 - u0, dv = v1 - v0;
  const wall = wc(era <= 2 ? LIME_LO : CIV.sandstone);
  const trim = wc(era <= 2 ? P.limestone[2] : CIV.creamBrickTrim);
  const roofCol = wc(P.slateDark);
  const backV1 = v0 + dv * 0.46;
  const wingW = du * 0.27;

  const topY = windowedBlock(f, u0, v0, u1, backV1, 0.008, 3, {
    wall, trim, roof: roofCol, bayW: 0.12, piers: true, lit, boarded, parapet: false, entrance: false,
  }, seed);
  const wTopL = windowedBlock(f, u0 + 0.004, backV1 + 0.002, u0 + wingW, v1, 0.008, 2, {
    wall: shade(wall, 0.97), trim, roof: roofCol, bayW: 0.12, lit, boarded, parapet: false, blind: [2], entrance: false,
  }, seed + 13);
  const wTopR = windowedBlock(f, u1 - wingW, backV1 + 0.002, u1 - 0.004, v1, 0.008, 2, {
    wall: shade(wall, 0.97), trim, roof: roofCol, bayW: 0.12, lit, boarded, parapet: false, blind: [2], entrance: false,
  }, seed + 29);

  const tw = Math.min(0.09, du * 0.12);
  pitchedRoof(f, u0, v0, u1, backV1, topY, 0.15, roofCol, {
    kind: 'gable',
    overhang: 0.016,
    trim,
    gableWall: wall,
    chimney: ridgeChimney(u0, v0, u1, backV1, wall, { kind: 'gable', avoidU: [-tw - 0.06, tw + 0.06] }),
  });
  for (const [wa, wb, wt] of [[u0 + 0.004, u0 + wingW, wTopL], [u1 - wingW, u1 - 0.004, wTopR]] as Array<[number, number, number]>) {
    pitchedRoof(f, wa, backV1 + 0.002, wb, v1, wt, 0.11, roofCol, {
      kind: 'gable', ridgeU: false, overhang: 0.012, trim, gableWall: shade(wall, 0.97),
    });
    // Gothic pinnacles flanking each wing's street gable
    pinnacle(f, wa + 0.012, wt, v1 + 0.006, 0.012, 0.09, trim);
    pinnacle(f, wb - 0.012, wt, v1 + 0.006, 0.012, 0.09, trim);
  }

  // Gate tower on the rear hall, standing proud into the quad
  const tv0 = backV1 - 0.1, tv1 = backV1 + 0.035;
  const tcv = (tv0 + tv1) / 2;
  const towerTop = topY + 0.27;
  f.rbox(s, -tw, tv0, tw, tv1, 0.009, towerTop - 0.009, wall, { top: trim });
  band(f, -tw, tv0, tw, tv1, topY + 0.21, 0.018, 0.008, trim);
  archFace(f, s, 0, tv1, 0, 1, 0, 0.05, 0.014, 0.15, trim, 0, 0.0035);
  archFace(f, s, 0, tv1, 0, 1, 0, 0.04, 0.014, 0.14, DARK_RECESS, 0, 0.006);
  archFace(f, s, 0, tv1, 0, 1, 0, 0.03, topY - 0.12, topY + 0.07, trim, 0, 0.0035);
  archFace(f, on ? f.b.e : s, 0, tv1, 0, 1, 0, 0.021, topY - 0.11, topY + 0.06, on ? WARM_GLOW : GLASS_DAY, on ? 0.7 : 0, 0.006);
  clockFace(f, 0, tv1 + 0.002, 0, 1, topY + 0.15, 0.032, on);
  clockFace(f, 0, tv0 - 0.002, 0, -1, topY + 0.15, 0.032, on);
  clockFace(f, tw + 0.002, tcv, 1, 0, topY + 0.15, 0.032, on);
  clockFace(f, -tw - 0.002, tcv, -1, 0, topY + 0.15, 0.032, on);
  f.rbox(s, -tw - 0.008, tv0 - 0.008, tw + 0.008, tv1 + 0.008, towerTop, 0.02, trim);
  for (const a of [-tw, tw]) for (const b of [tv0, tv1]) pinnacle(f, a, towerTop + 0.02, b, 0.016, 0.1, trim);
  f.hip(s, 0, towerTop + 0.02, tcv, tw * 2 - 0.03, tv1 - tv0 - 0.03, 0.15, roofCol);
  f.cyl(f.b.m, 0, towerTop + 0.17, tcv, 0.004, 0.05, P.gold, 4);

  // Gothic ivy trellises & sandstone buttresses on flanking collegiate wings
  const gothicIvy = wc(rgb('#2a5a2d'));
  detail(f, () => {
    f.box(s, u0 - 0.004, 0.014, (backV1 + v1) * 0.5, 0.006, FLOOR_H * 1.4, (v1 - backV1) * 0.36, gothicIvy);
    f.box(s, u1 + 0.004, 0.014, (backV1 + v1) * 0.48, 0.006, FLOOR_H * 1.3, (v1 - backV1) * 0.34, gothicIvy);
    wingQuoins(f, trim, u0, u1, v1);
  });

  // Grass quad with stone cross-paths and a central bronze founder's monument
  const qU0 = u0 + wingW + 0.004, qU1 = u1 - wingW - 0.004;
  const qV0 = tv1 + 0.004, qV1 = v1 + 0.03;
  if (qU1 - qU0 > 0.12 && qV1 - qV0 > 0.08) {
    const quadY = groundPlaza(f, qU0, qV0, qU1, qV1, 0.008, { col: wc(P.lawn), curb: trim, h: 0.006 });
    pad(f, -0.03, qV0 + 0.002, 0.03, qV1 - 0.002, wc(P.paving), quadY, 0.003);
    if (qU1 - qU0 >= 0.24) {
      const midV = (qV0 + qV1) * 0.5;
      f.box(s, 0, quadY + 0.006, midV, 0.044, 0.044, 0.044, trim);
      f.cyl(f.b.m, 0, quadY + 0.05, midV, 0.014, 0.06, wc(P.copperDark), 6, 0.008);
    }
    if (!boarded) {
      f.tree(qU0 + 0.05, (qV0 + qV1) / 2, 0.34, r(5), false, quadY);
      f.tree(qU1 - 0.05, (qV0 + qV1) / 2, 0.34, r(6), false, quadY);
      lampPost(f, 0.06, qV1 - 0.04, quadY, 0.08, lit > 0);
    }
    // Stone porch in front of the gate-tower arch (open colonnade, flat entablature; the arch reads between the posts)
    if (qV1 - qV0 >= 0.22) {
      portico(f, -0.075, 0.075, tv1 + 0.044, 0.044, 0.012, 0.125, 2, trim, false, roofCol);
    }
  }
  // Cloister arcades along the wings' inner walls, like the classical quad
  cloisterArcades(f, trim, roofCol, u0, u1, wingW, backV1, v1, qU0, qU1, qV0, qV1);
  // 3x3 / 4x4 campuses: ceremonial gatehouse pavilions (with Gothic pinnacles) either side of the street front
  universityGatehouses(lot, { u0, u1, v1, qU0, qU1, wall, trim, roofCol, seed, pinnacles: true });
}

/**
 * Library B (the `academy` type). Era 2-3: domed reading-room rotunda on a stepped octagonal drum behind a
 * flat-topped colonnade. Era 4+: limestone stacks behind a full-height glazed atrium.
 */
function libraryAlt(lot: Lot, plazaY: number, u0: number, v0: number, u1: number, v1: number): void {
  const { f, hu, hv, era, r, lit, abandoned, damaged } = lot;
  const s = f.b.s, m = f.b.m;
  const boarded = abandoned || damaged;
  const on = lit > 0 && !boarded;
  const wc = (c: RGB): RGB => weatherCol(lot, c);
  const seed = lot.tx * 101 + lot.ty + 17;

  if (era >= 4) {
    const wall = wc(LIME_HI);
    const trim = wc(P.limestone[2]);
    const topY = windowedBlock(f, u0, v0, u1, v1 - 0.04, plazaY, 3, {
      wall, trim, roof: wc(P.flatRoof[0]), win: GLASS_DAY, bayW: 0.12, piers: true, lit, boarded, entrance: false,
    }, seed);
    const aw = Math.min(0.16, (u1 - u0) * 0.24);
    const av = v1 - 0.04;
    const aH = topY - plazaY - 0.012;
    f.rbox(f.b.g, -aw, av - 0.002, aw, av + 0.06, plazaY, aH, GLASS_VAULT, on ? { e: 0.45 } : {});
    f.rbox(s, -aw - 0.008, av - 0.002, aw + 0.008, av + 0.068, plazaY + aH, 0.012, trim);
    detail(f, () => {
      for (let i = 0; i <= 4; i++) {
        f.box(m, -aw + (i / 4) * aw * 2, plazaY, av + 0.062, 0.006, aH, 0.004, P.steelDark);
      }
      for (let k = 1; k <= 2; k++) {
        f.box(m, 0, plazaY + (aH * k) / 3, av + 0.066, aw * 2, 0.005, 0.004, P.steelDark);
      }
    });
    if (!boarded) {
      lampPost(f, -aw - 0.06, hv - 0.05, plazaY, 0.085, lit > 0);
      lampPost(f, aw + 0.06, hv - 0.05, plazaY, 0.085, lit > 0);
      f.tree(hu - 0.08, hv - 0.08, 0.42, r(4));
    }
    return;
  }

  const wall = wc(CIV.creamBrickTrim);
  const trim = wc(P.limestone[2]);
  const vb1 = v1 - 0.04;
  const topY = windowedBlock(f, u0, v0, u1, vb1, plazaY, 1, {
    wall, trim, roof: wc(P.slate), piers: true, lit, boarded, entrance: false, clutter: false, floorH: FLOOR_H * 1.5,
  }, seed);
  const cv = (v0 + vb1) / 2;
  const dr = Math.min(0.2, (u1 - u0) * 0.3, (vb1 - v0) * 0.32);
  // Stepped octagonal drum (two set-backs) clears the 0.016 parapet
  f.cyl(s, 0, topY, cv, dr * 1.18, 0.03, trim, 8);
  f.cyl(s, 0, topY + 0.03, cv, dr * 1.08, 0.03, shade(trim, 0.95), 8);
  domeOnDrum(f, 0, cv, topY + 0.06, dr * 0.92, 0.05, wall, wc(P.copperDark), false, boarded ? 0 : lit);
  const portHalf = Math.min(0.18, (u1 - u0) * 0.3);
  portico(f, -portHalf, portHalf, v1 + 0.02, 0.06, plazaY, FLOOR_H * 1.5, 6, trim, false, wc(P.slate));
  if (!boarded) {
    lampPost(f, -portHalf - 0.05, hv - 0.05, plazaY, 0.085, lit > 0);
    lampPost(f, portHalf + 0.05, hv - 0.05, plazaY, 0.085, lit > 0);
  }
}

/** Temple B (the `shrine` type, era >= 2): three-tier pagoda on a stylobate, lacquer columns, gold finial. */
function shrinePagoda(lot: Lot): void {
  const { f, hu, hv, lit, abandoned, damaged } = lot;
  const s = f.b.s;
  const boarded = abandoned || damaged;
  const on = lit > 0 && !boarded;
  const wc = (c: RGB): RGB => weatherCol(lot, c);
  const lacquer = wc(CIV.lacquer);
  const roof = wc(CIV.pagodaRoof);
  const sty = plinth(f, -hu + 0.1, -hv + 0.1, hu - 0.1, hv - 0.1, 0.014, 0.024, wc(P.marble[0]), 0);

  let y = sty;
  let w = Math.min(hu, hv) * 0.42;
  let ridge = y;
  for (let k = 0; k < 3; k++) {
    const wh = k === 0 ? 0.13 : 0.075;
    f.rbox(s, -w, -w, w, w, y, wh, wc(CIV.templeWall));
    for (const a of [-1, 1]) for (const b of [-1, 1]) f.cyl(s, a * (w + 0.004), y, b * (w + 0.004), 0.011, wh, lacquer, 6);
    if (k === 0) {
      archFace(f, on ? f.b.e : s, 0, w, 0, 1, 0, Math.min(0.045, w * 0.3), y, y + 0.1, on ? WARM_GLOW : wc(P.door), on ? 0.85 : 0, 0.005);
    }
    ridge = pitchedRoof(f, -w, -w, w, w, y + wh, 0.07, roof, { kind: 'hip', overhang: 0.04, trim: lacquer });
    y = y + wh + 0.035;
    w *= 0.72;
  }
  f.cyl(f.b.m, 0, ridge - 0.01, 0, 0.007, 0.12, P.gold, 6);
  for (const ry of [0.03, 0.055, 0.08]) f.cyl(f.b.m, 0, ridge - 0.01 + ry, 0, 0.016, 0.006, P.gold, 6);

  // Front gate: two lacquer posts and a double lintel
  const gv = hv - 0.05;
  for (const sg of [-1, 1]) f.box(s, sg * 0.1, 0.014, gv, 0.018, 0.16, 0.018, lacquer);
  f.box(s, 0, 0.174, gv, 0.27, 0.014, 0.022, lacquer, { top: wc(rgb('#2f2a28')) });
  f.box(s, 0, 0.14, gv, 0.2, 0.01, 0.014, lacquer);

  if (!boarded) {
    brazier(f, -hu + 0.12, hv - 0.08, 0.014, 0.85, lit > 0);
    brazier(f, hu - 0.12, hv - 0.08, 0.014, 0.85, lit > 0);
  }
}

/**
 * Public Library (`library`): dedicated civic landmark scaling seamlessly from 1x1 branch to 4x4 Central Library.
 * - Age I-II: Beaux-Arts Classical stone colonnade, triangular pediment, stepped stone terrace, flanked reading wings
 *   on larger lots, and a verdigris copper dome + clerestory lantern over the main reading room.
 * - Age III-IV: Modern pale limestone stacks with vertical stone brise-soleil fins, cantilevered full-height glass
 *   reading atrium, rooftop skylight monitor, and landscaped civic forecourt.
 */
function buildLibrary(lot: Lot): void {
  const { f, hu, hv, era, level, r, lit, abandoned, damaged } = lot;
  const s = f.b.s, m = f.b.m;
  const boarded = abandoned || damaged;
  const on = lit > 0 && !boarded;
  const wc = (c: RGB): RGB => weatherCol(lot, c);
  const seed = lot.tx * 131 + lot.ty * 17 + 7;
  const big = Math.min(hu, hv) >= 0.72;
  const lv = Math.max(1, Math.min(4, Math.round(level || 1)));

  // Raised stone civic terrace plaza
  const plazaY = 0.014;
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(P.limestone[1]), 0.008, 0.006);
  const u0 = -hu + MARGIN + 0.015;
  const u1 = hu - MARGIN - 0.015;
  const v0 = -hv + MARGIN + 0.015;
  const v1 = hv - MARGIN - 0.075;
  const du = u1 - u0;
  const dv = v1 - v0;

  if (era >= 3) {
    // Modern Limestone & Glass Civic Library
    const wall = wc(LIME_HI);
    const trim = wc(P.limestone[2]);
    const floors = Math.min(4, (big ? 2 : 1) + Math.floor((lv + 1) / 2));
    const backV1 = v1 - 0.03;
    const topY = windowedBlock(
      f,
      u0,
      v0,
      u1,
      backV1,
      plazaY,
      floors,
      {
        wall,
        trim,
        roof: wc(P.flatRoof[0]),
        win: GLASS_DAY,
        bayW: 0.13,
        piers: true,
        lit,
        boarded,
        entrance: false,
      },
      seed
    );
    // Cantilevered full-height glass reading atrium projecting toward the civic forecourt
    const aw = Math.min(du * 0.34, 0.36);
    const aH = Math.max(FLOOR_H * 1.15, topY - plazaY - 0.014);
    const av0 = backV1 + 0.002;
    const av1 = Math.min(hv - 0.045, backV1 + 0.075);
    f.rbox(f.b.g, -aw, av0, aw, av1, plazaY, aH, GLASS_VAULT, on ? { e: 0.45 } : {});
    // Crisp stone roof canopy over the atrium
    f.rbox(s, -aw - 0.014, av0 - 0.002, aw + 0.014, av1 + 0.012, plazaY + aH, 0.016, trim);
    // Rooftop clerestory skylight monitor
    const skU = Math.min(du * 0.28, 0.26);
    const skV = Math.min(dv * 0.22, 0.18);
    const midV = (v0 + backV1) * 0.5;
    f.rbox(s, -skU, midV - skV, skU, midV + skV, topY + 0.004, 0.022, trim);
    f.rbox(f.b.g, -skU + 0.012, midV - skV + 0.012, skU - 0.012, midV + skV - 0.012, topY + 0.026, 0.028, GLASS_VAULT, on ? { e: 0.4 } : {});
    f.rbox(s, -skU - 0.006, midV - skV - 0.006, skU + 0.006, midV + skV + 0.006, topY + 0.054, 0.01, wc(P.slateDark));
    // Vertical limestone brise-soleil fins & glass mullions
    detail(f, () => {
      const fins = Math.max(4, Math.min(10, Math.round(aw * 16)));
      for (let i = 0; i <= fins; i++) {
        const fu = -aw + (i / fins) * aw * 2;
        f.box(m, fu, plazaY, av1 + 0.003, 0.007, aH, 0.006, P.steelDark);
      }
      f.box(m, 0, plazaY + aH * 0.5, av1 + 0.005, aw * 2, 0.006, 0.005, P.steelDark);
      // Forecourt benches
      if (hu >= 0.45) {
        bench(f, -hu + 0.14, hv - 0.06, true, plazaY);
        bench(f, hu - 0.14, hv - 0.06, true, plazaY);
      }
    });
    if (!boarded) {
      lampPost(f, -Math.min(hu - 0.06, aw + 0.06), hv - 0.045, plazaY, 0.095, lit > 0);
      lampPost(f, Math.min(hu - 0.06, aw + 0.06), hv - 0.045, plazaY, 0.095, lit > 0);
      if (big) {
        f.tree(-hu + 0.09, hv - 0.09, 0.46, r(5));
        f.tree(hu - 0.09, hv - 0.09, 0.46, r(9));
      }
    }
    return;
  }

  // Era I-II: Beaux-Arts Classical Public Library
  const wall = wc(CIV.creamBrickTrim);
  const trim = wc(P.limestone[2]);
  const roofCol = wc(P.copperDark);
  const floors = big ? 2 : 1;
  const flH = big ? FLOOR_H * 1.18 : FLOOR_H * 1.45;
  const mainV1 = v1 - 0.03;

  // Main reading hall + subtle flanking pavilion wings on larger lots
  const coreU = big ? du * 0.34 : du * 0.5;
  const topY = windowedBlock(
    f,
    -coreU,
    v0,
    coreU,
    mainV1,
    plazaY,
    floors,
    {
      wall,
      trim,
      roof: wc(P.slate),
      piers: true,
      bayW: 0.14,
      lit,
      boarded,
      entrance: false,
      clutter: false,
      floorH: flH,
    },
    seed
  );

  if (big) {
    const wingV0 = v0 + dv * 0.08;
    const wingV1 = mainV1 - 0.04;
    const wTopL = windowedBlock(
      f,
      u0,
      wingV0,
      -coreU - 0.004,
      wingV1,
      plazaY,
      1,
      { wall: shade(wall, 0.96), trim, roof: wc(P.slate), piers: true, bayW: 0.14, lit, boarded, entrance: false, clutter: false, floorH: flH * 1.15 },
      seed + 11
    );
    const wTopR = windowedBlock(
      f,
      coreU + 0.004,
      wingV0,
      u1,
      wingV1,
      plazaY,
      1,
      { wall: shade(wall, 0.96), trim, roof: wc(P.slate), piers: true, bayW: 0.14, lit, boarded, entrance: false, clutter: false, floorH: flH * 1.15 },
      seed + 23
    );
    pitchedRoof(f, u0, wingV0, -coreU - 0.004, wingV1, wTopL, 0.055, wc(P.slateDark), { kind: 'hip', overhang: 0.012, trim });
    pitchedRoof(f, coreU + 0.004, wingV0, u1, wingV1, wTopR, 0.055, wc(P.slateDark), { kind: 'hip', overhang: 0.012, trim });
  }

  // Central domed rotunda reading room on an octagonal stone drum
  const cv = (v0 + mainV1) * 0.5;
  const dr = Math.min(0.22, coreU * 0.62, (mainV1 - v0) * 0.36);
  f.cyl(s, 0, topY, cv, dr * 1.16, 0.032, trim, 8);
  f.cyl(s, 0, topY + 0.032, cv, dr * 1.04, 0.028, shade(trim, 0.95), 8);
  domeOnDrum(f, 0, cv, topY + 0.06, dr * 0.9, 0.055 + (lv - 1) * 0.012, wall, roofCol, true, boarded ? 0 : lit);

  // Classical pedimented column portico + grand entry steps
  const portHalf = Math.min(0.22, coreU * 0.72);
  const cols = big ? 6 : 4;
  portico(f, -portHalf, portHalf, mainV1 + 0.062, 0.06, plazaY, flH * (big ? 1.15 : 0.98), cols, trim, true, wc(P.slateDark));
  // Grand steps down to the forecourt + bronze lion plinths
  detail(f, () => {
    f.box(s, 0, plazaY + 0.004, mainV1 + 0.088, portHalf * 1.7, 0.012, 0.038, shade(trim, 0.92));
    f.box(s, -portHalf - 0.032, plazaY + 0.004, mainV1 + 0.085, 0.034, 0.028, 0.034, trim);
    f.box(s, portHalf + 0.032, plazaY + 0.004, mainV1 + 0.085, 0.034, 0.028, 0.034, trim);
    f.box(m, -portHalf - 0.032, plazaY + 0.032, mainV1 + 0.085, 0.02, 0.022, 0.024, wc(P.copperDark));
    f.box(m, portHalf + 0.032, plazaY + 0.032, mainV1 + 0.085, 0.02, 0.022, 0.024, wc(P.copperDark));
  });

  if (!boarded) {
    lampPost(f, -Math.min(hu - 0.06, portHalf + 0.06), hv - 0.045, plazaY, 0.09, lit > 0);
    lampPost(f, Math.min(hu - 0.06, portHalf + 0.06), hv - 0.045, plazaY, 0.09, lit > 0);
  }
}

/** Student Dormitory & Commons (`campus_dorm`): warm collegiate brick halls with gabled dormers & ivy courtyard. */
function buildCampusDorm(lot: Lot): void {
  const { f, hu, hv, level, r, lit, abandoned, damaged } = lot;
  const boarded = abandoned || damaged;
  const wc = (c: RGB): RGB => weatherCol(lot, c);
  const seed = lot.tx * 73 + lot.ty * 29 + 5;
  const lv = Math.max(1, Math.min(4, Math.round(level || 1)));
  const big = Math.min(hu, hv) >= 0.72;

  const plazaY = 0.012;
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(P.paving), 0.006, 0.006);
  const u0 = -hu + MARGIN + 0.015;
  const u1 = hu - MARGIN - 0.015;
  const v0 = -hv + MARGIN + 0.015;
  const v1 = hv - MARGIN - 0.055;
  const du = u1 - u0;
  const dv = v1 - v0;
  const wall = wc(P.bricks[0]);
  const trim = wc(P.limestone[2]);
  const roofCol = wc(P.slateDark);
  const floors = Math.min(4, 2 + Math.floor(lv / 2));

  if (big) {
    const backV1 = v0 + dv * 0.45;
    const wingW = du * 0.28;
    const topY = windowedBlock(f, u0, v0, u1, backV1, plazaY, floors, {
      wall, trim, roof: roofCol, bayW: 0.13, piers: true, lit, boarded, parapet: false,
    }, seed);
    const wTopL = windowedBlock(f, u0 + 0.004, backV1 + 0.002, u0 + wingW, v1, plazaY, Math.max(2, floors - 1), {
      wall: shade(wall, 0.96), trim, roof: roofCol, bayW: 0.13, lit, boarded, parapet: false, blind: [2],
    }, seed + 7);
    const wTopR = windowedBlock(f, u1 - wingW, backV1 + 0.002, u1 - 0.004, v1, plazaY, Math.max(2, floors - 1), {
      wall: shade(wall, 0.96), trim, roof: roofCol, bayW: 0.13, lit, boarded, parapet: false, blind: [2],
    }, seed + 19);
    pitchedRoof(f, u0, v0, u1, backV1, topY, 0.11, roofCol, { kind: 'gable', overhang: 0.014, dormers: 3, lit: boarded ? 0 : lit, seed, trim, gableWall: wall });
    pitchedRoof(f, u0 + 0.004, backV1 + 0.002, u0 + wingW, v1, wTopL, 0.075, roofCol, { kind: 'gable', ridgeU: false, overhang: 0.01, trim, gableWall: shade(wall, 0.96) });
    pitchedRoof(f, u1 - wingW, backV1 + 0.002, u1 - 0.004, v1, wTopR, 0.075, roofCol, { kind: 'gable', ridgeU: false, overhang: 0.01, trim, gableWall: shade(wall, 0.96) });
    // Landscaped student courtyard green
    const qU0 = u0 + wingW + 0.025, qU1 = u1 - wingW - 0.025;
    const qV0 = backV1 + 0.03, qV1 = v1 - 0.01;
    if (qU1 - qU0 > 0.12 && qV1 - qV0 > 0.12) {
      lawn(f, qU0, qV0, qU1, qV1, wc(P.lawn), plazaY + 0.004);
      if (!boarded) {
        bench(f, 0, (qV0 + qV1) * 0.5, true, plazaY + 0.008);
        f.tree(qU0 + 0.06, qV1 - 0.06, 0.36, r(4), false, plazaY + 0.006);
      }
    }
  } else {
    const topY = windowedBlock(f, u0, v0, u1, v1, plazaY, floors, {
      wall, trim, roof: roofCol, bayW: 0.13, piers: true, lit, boarded, parapet: false,
    }, seed);
    pitchedRoof(f, u0, v0, u1, v1, topY, 0.095, roofCol, { kind: 'gable', overhang: 0.014, dormers: 2, lit: boarded ? 0 : lit, seed, trim, gableWall: wall });
  }
  if (!big) {
    emitFrontEntry(f, 0, v1, plazaY, 0.055, 0.085, trim, wc(P.door), lit > 0 && !boarded);
  }
  // Level grows the hall: Lv 2+ chimney stacks on the ridge, Lv 3 a second stack, Lv 4 a copper-capped cupola and flag
  // (floors already rise with level). All of it stands on the roof ridge (embedded base), nothing unlit glows.
  if (lv >= 2) {
    const cu = (u0 + u1) * 0.5;
    const cv = big ? (v0 + (v0 + dv * 0.45)) * 0.5 : (v0 + v1) * 0.5;
    const roofTop = plazaY + floors * FLOOR_H + 0.025;
    const brickHi = shade(wall, 0.9);
    chimneyStack(f, u0 + du * 0.2, cv, roofTop + 0.02, 0.1, brickHi, 0.04);
    if (lv >= 3) chimneyStack(f, u1 - du * 0.2, cv, roofTop + 0.02, 0.1, brickHi, 0.04);
    if (lv >= 4) {
      detail(f, () => {
        f.box(f.b.s, cu, roofTop + 0.05, cv, 0.06, 0.085, 0.06, trim);
        f.cyl(f.b.m, cu, roofTop + 0.135, cv, 0.042, 0.05, wc(P.copperDark), 4, 0.004);
      });
      if (!boarded) flagPole(f, cu, cv, roofTop + 0.185, 0.08, wc(rgb('#a8322d')));
    }
  }
  if (!boarded) {
    lampPost(f, -Math.min(hu - 0.05, 0.18), hv - 0.04, plazaY, 0.085, lit > 0);
    lampPost(f, Math.min(hu - 0.05, 0.18), hv - 0.04, plazaY, 0.085, lit > 0);
  }
}

/** Science & Engineering Research Hall (`science_hall`): limestone & glass laboratory with rooftop observatory dome. */
function buildScienceHall(lot: Lot): void {
  const { f, hu, hv, level, r, lit, abandoned, damaged } = lot;
  const s = f.b.s, m = f.b.m;
  const boarded = abandoned || damaged;
  const on = lit > 0 && !boarded;
  const wc = (c: RGB): RGB => weatherCol(lot, c);
  const seed = lot.tx * 89 + lot.ty * 37 + 11;
  const lv = Math.max(1, Math.min(4, Math.round(level || 1)));
  const big = Math.min(hu, hv) >= 0.72;

  const plazaY = 0.014;
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(P.limestone[1]), 0.008, 0.006);
  const u0 = -hu + MARGIN + 0.015;
  const u1 = hu - MARGIN - 0.015;
  const v0 = -hv + MARGIN + 0.015;
  const v1 = hv - MARGIN - 0.065;
  const du = u1 - u0;
  const dv = v1 - v0;
  const wall = wc(LIME_HI);
  const trim = wc(P.limestone[2]);
  const floors = Math.min(4, (big ? 3 : 2) + Math.floor(lv / 3));

  const topY = windowedBlock(f, u0, v0, u1, v1 - 0.02, plazaY, floors, {
    wall, trim, roof: wc(P.flatRoof[0]), win: GLASS_DAY, bayW: 0.12, piers: true, lit, boarded, entrance: false,
  }, seed);

  // Cantilevered glass STEM atrium along the street front
  const aw = Math.min(du * 0.36, 0.34);
  const aH = Math.max(FLOOR_H * 1.1, topY - plazaY - 0.015);
  const av0 = v1 - 0.018;
  const av1 = Math.min(hv - 0.045, v1 + 0.052);
  f.rbox(f.b.g, -aw, av0, aw, av1, plazaY, aH, GLASS_VAULT, on ? { e: 0.45 } : {});
  f.rbox(s, -aw - 0.012, av0 - 0.002, aw + 0.012, av1 + 0.01, plazaY + aH, 0.015, trim);

  // Signature rooftop Astronomical Observatory Dome on a circular stone drum
  const obsU = big ? du * 0.18 : 0;
  const obsV = (v0 + v1) * 0.48;
  const obsR = Math.min(0.18, du * 0.24, dv * 0.26);
  f.cyl(s, obsU, topY + 0.004, obsV, obsR * 1.08, 0.045, trim, 12);
  domeOnDrum(f, obsU, obsV, topY + 0.049, obsR * 0.96, 0.036, wc(P.modern[0]), wc(P.modern[1]), false, 0);
  // Dark observatory telescope shutter slit across the dome top
  detail(f, () => {
    f.box(m, obsU, topY + 0.085, obsV + obsR * 0.22, obsR * 0.22, obsR * 0.72, obsR * 0.56, wc(P.steelDark));
    // Rooftop solar/lab skylight monitor beside the observatory on wider lots
    if (big) {
      f.rbox(s, -du * 0.32, obsV - 0.1, -du * 0.04, obsV + 0.1, topY + 0.004, 0.025, trim);
      f.rbox(f.b.g, -du * 0.3, obsV - 0.08, -du * 0.06, obsV + 0.08, topY + 0.029, 0.018, GLASS_VAULT, on ? { e: 0.38 } : {});
    }
  });

  if (!boarded) {
    lampPost(f, -Math.min(hu - 0.06, aw + 0.06), hv - 0.045, plazaY, 0.095, lit > 0);
    lampPost(f, Math.min(hu - 0.06, aw + 0.06), hv - 0.045, plazaY, 0.095, lit > 0);
    if (big) {
      f.tree(-hu + 0.09, hv - 0.09, 0.44, r(3));
      f.tree(hu - 0.09, hv - 0.09, 0.44, r(8));
    }
  }
}

/** Collegiate Quad & Commons (`campus_quad`): manicured academic green, brick walkways, founder statue & pergolas. */
function buildCampusQuad(lot: Lot): void {
  const { f, hu, hv, r, lit, abandoned, damaged } = lot;
  const s = f.b.s, m = f.b.m;
  const boarded = abandoned || damaged;
  const wc = (c: RGB): RGB => weatherCol(lot, c);
  const trim = wc(P.limestone[2]);
  const brickWalk = wc(rgb('#a45a44'));

  // Low limestone curb framing the college green
  groundPlaza(f, -hu + 0.018, -hv + 0.018, hu - 0.018, hv - 0.018, 0.002, {
    col: wc(P.lawn),
    curb: trim,
    h: 0.004,
  });
  // Wide brick campus walkways crossing the green (y = 0.006..0.012)
  const pw = Math.min(0.11, Math.min(hu, hv) * 0.24);
  pad(f, -pw, -hv + 0.028, pw, hv - 0.028, brickWalk, 0.004, 0.006);
  pad(f, -hu + 0.028, -pw, hu - 0.028, pw, brickWalk, 0.004, 0.006);
  // Central octagonal limestone plaza + fountain & bronze founder monument
  const cr = Math.min(0.24, Math.min(hu, hv) * 0.42);
  f.cyl(s, 0, 0.004, 0, cr, 0.011, trim, 8);
  fountain(f, 0, 0, cr * 0.65, 0.015, lit > 0 && !boarded);
  f.box(s, 0, 0.062, 0, 0.05, 0.048, 0.05, trim);
  f.cyl(m, 0, 0.11, 0, 0.016, 0.072, wc(P.copperDark), 6, 0.009);

  // Level enriches the green: Lv 2+ flower beds in the four lawn quarters, Lv 3 more globe lamps along the walks,
  // Lv 4 a limestone founders' arch over the north walk. Beds sit on the lawn (y 0.006), clear of the walks and plaza.
  const qLv = Math.max(1, Math.min(4, Math.round(lot.level || 1)));
  if (qLv >= 2 && !boarded) {
    const bedIn = Math.max(pw, cr * 0.7) + 0.035;
    const bedOut = Math.min(hu, hv) - 0.05;
    if (bedOut - bedIn > 0.05) {
      const bedCols = [wc(rgb('#c0586a')), wc(rgb('#d9a73c')), wc(rgb('#8a5aa8')), wc(rgb('#d9743a'))];
      let bi = 0;
      for (const su of [-1, 1]) {
        for (const sv of [-1, 1]) {
          // a compact bed hugging the walks, leaving the shade-tree corners clear
          const mid = (bedIn + bedOut) * 0.5;
          const eu0 = su < 0 ? -mid : bedIn;
          const eu1 = su < 0 ? -bedIn : mid;
          const ev0 = sv < 0 ? -mid : bedIn;
          const ev1 = sv < 0 ? -bedIn : mid;
          pad(f, eu0, ev0, eu1, ev1, bedCols[bi++ % bedCols.length], 0.006, 0.005);
        }
      }
    }
  }
  if (qLv >= 4) {
    const archV = -hv + 0.052;
    const archH = 0.1;
    for (const side of [-1, 1]) {
      f.box(s, side * (pw + 0.03), 0.01, archV, 0.026, archH, 0.026, trim);
      f.box(s, side * (pw + 0.03), 0.01 + archH, archV, 0.034, 0.012, 0.034, shade(trim, 1.04));
    }
    f.box(s, 0, 0.01 + archH + 0.012, archV, pw + 0.03 + 0.017, 0.022, 0.03, shade(trim, 0.97));
    if (!boarded) f.box(m, 0, 0.01 + archH + 0.034, archV, 0.022, 0.014, 0.012, wc(P.copperDark));
  }

  // Corner academic shade trees, study benches, and globe lampposts
  const tu = hu - Math.min(0.16, hu * 0.34);
  const tv = hv - Math.min(0.16, hv * 0.34);
  if (!boarded) {
    if (qLv >= 3) {
      const wl = Math.min(hu - 0.08, hv - 0.08, cr + 0.22);
      lampPost(f, wl, 0, 0.01, 0.085, lit > 0);
      lampPost(f, -wl, 0, 0.01, 0.085, lit > 0);
      lampPost(f, 0, wl, 0.01, 0.085, lit > 0);
    }
    f.tree(-tu, -tv, 0.48, r(1));
    f.tree(tu, -tv, 0.48, r(2));
    f.tree(-tu, tv, 0.48, r(3));
    f.tree(tu, tv, 0.48, r(4));
    bench(f, 0, Math.min(hv - 0.09, cr + 0.08), true, 0.01);
    bench(f, 0, -Math.min(hv - 0.09, cr + 0.08), true, 0.01);
    const lr = Math.min(hu - 0.08, cr + 0.05);
    const lvPos = Math.min(hv - 0.08, cr + 0.05);
    lampPost(f, -lr, lvPos, 0.01, 0.095, lit > 0);
    lampPost(f, lr, -lvPos, 0.01, 0.095, lit > 0);
  }
}

/** Varsity Athletic Field (`campus_field`): striped turf pitch, yard lines, goalposts, bleachers & night floodlights. */
function buildCampusField(lot: Lot): void {
  const { f, hu, hv, lit, abandoned, damaged } = lot;
  const s = f.b.s, m = f.b.m;
  const boarded = abandoned || damaged;
  const on = lit > 0 && !boarded;
  const wc = (c: RGB): RGB => weatherCol(lot, c);
  const turfA = wc(rgb('#3c8a42'));
  const turfB = wc(rgb('#317638'));
  const lineCol = wc(rgb('#f4f2ea'));
  const endzoneCol = wc(rgb('#26558a'));
  const goldPost = wc(rgb('#e6b938'));

  // Bleacher strip along the back (-hv) sideline
  const blDepth = Math.min(0.16, hv * 0.28);
  const fieldU0 = -hu + 0.05;
  const fieldU1 = hu - 0.05;
  const fieldV0 = -hv + blDepth + 0.05;
  const fieldV1 = hv - 0.05;
  const fW = fieldU1 - fieldU0;
  const fD = fieldV1 - fieldV0;
  const fMidV = (fieldV0 + fieldV1) * 0.5;

  // Main turf base pad (y = 0.004..0.008)
  pad(f, fieldU0, fieldV0, fieldU1, fieldV1, turfA, 0.004, 0.004);
  // Alternating mowed stripes & colored endzones (y = 0.0095)
  const stripes = 6;
  const sw = fW / stripes;
  for (let i = 0; i < stripes; i++) {
    const su0 = fieldU0 + i * sw;
    const su1 = su0 + sw;
    if (i === 0 || i === stripes - 1) {
      f.flat(s, su0 + 0.003, fieldV0 + 0.003, su1 - 0.003, fieldV1 - 0.003, 0.0095, endzoneCol);
    } else if (i % 2 === 1) {
      f.flat(s, su0 + 0.002, fieldV0 + 0.003, su1 - 0.002, fieldV1 - 0.003, 0.0095, turfB);
    }
  }
  // Crisp white sidelines & yard lines (y = 0.0112)
  f.flat(s, fieldU0, fieldV0, fieldU1, fieldV0 + 0.008, 0.0112, lineCol);
  f.flat(s, fieldU0, fieldV1 - 0.008, fieldU1, fieldV1, 0.0112, lineCol);
  for (let i = 1; i < stripes; i++) {
    const lu = fieldU0 + i * sw;
    f.flat(s, lu - 0.004, fieldV0 + 0.009, lu + 0.004, fieldV1 - 0.009, 0.0112, lineCol);
  }

  // Gold varsity goalposts at both endzones
  for (const side of [-1, 1]) {
    const gu = side < 0 ? fieldU0 + 0.025 : fieldU1 - 0.025;
    f.cyl(m, gu, 0.008, fMidV, 0.005, 0.055, goldPost, 5);
    f.box(m, gu, 0.06, fMidV, 0.006, 0.006, Math.min(0.12, fD * 0.34), goldPost);
    const arm = Math.min(0.058, fD * 0.16);
    f.cyl(m, gu, 0.064, fMidV - arm, 0.004, 0.06, goldPost, 5);
    f.cyl(m, gu, 0.064, fMidV + arm, 0.004, 0.06, goldPost, 5);
  }

  // Stepped concrete & timber bleacher stands along the back sideline
  const blSpan = fW * 0.78;
  const blV0 = -hv + 0.03;
  const steps = 3;
  for (let k = 0; k < steps; k++) {
    const sh = 0.024 * (steps - k);
    const sv = blV0 + (blDepth * (k + 0.5)) / steps;
    f.box(s, 0, 0.004, sv, blSpan, sh, blDepth / steps - 0.006, k === 0 ? wc(P.concrete[1]) : wc(P.concrete[0]));
  }
  // Scoreboard at one end + corner floodlight masts (lit ONLY when lit > 0 && !boarded)
  const sbU = fieldU1 - 0.04;
  const sbV = -hv + blDepth * 0.5 + 0.02;
  f.box(m, sbU, 0.004, sbV, 0.016, 0.11, 0.016, wc(P.steelDark));
  f.box(s, sbU, 0.114, sbV, 0.11, 0.055, 0.018, wc(P.steelDark));
  if (on) {
    f.box(f.b.e, sbU, 0.124, sbV + 0.012, 0.088, 0.034, 0.005, WARM_GLOW);
  }
  // Level grows the stadium: Lv 2+ a press box on the stands, Lv 3 team dugouts and two mid-sideline floodlight masts,
  // Lv 4 a second scoreboard at the far end. Lamps and boards glow only when the lot is lit.
  const fLv = Math.max(1, Math.min(4, Math.round(lot.level || 1)));
  if (fLv >= 2) {
    const pbV = blV0 + blDepth / (steps * 2);
    f.box(s, 0, 0.004 + 0.024 * steps, pbV, blSpan * 0.16, 0.036, blDepth / steps - 0.012, wc(P.limestone[2]));
    f.box(f.b.g, 0, 0.004 + 0.024 * steps + 0.008, pbV + blDepth / steps * 0.5 - 0.004, blSpan * 0.14, 0.02, 0.004, GLASS_DAY);
    f.box(s, 0, 0.004 + 0.024 * steps + 0.036, pbV, blSpan * 0.18, 0.006, blDepth / steps - 0.004, shade(wc(P.slateDark), 1.0));
  }
  if (fLv >= 3) {
    for (const side of [-1, 1]) {
      const du2 = side * fW * 0.24;
      f.box(s, du2, 0.0112, fieldV1 - 0.034, 0.1, 0.02, 0.024, wc(P.concrete[0]));
      f.box(s, du2, 0.0312, fieldV1 - 0.034, 0.11, 0.006, 0.03, wc(rgb('#26558a')));
    }
  }
  if (fLv >= 4) {
    const sb2U = fieldU0 + 0.04;
    f.box(m, sb2U, 0.004, sbV, 0.016, 0.11, 0.016, wc(P.steelDark));
    f.box(s, sb2U, 0.114, sbV, 0.11, 0.055, 0.018, wc(P.steelDark));
    if (on) f.box(f.b.e, sb2U, 0.124, sbV + 0.012, 0.088, 0.034, 0.005, WARM_GLOW);
  }
  const mastH = 0.24;
  const masts: Array<[number, number]> = [
    [fieldU0, fieldV0],
    [fieldU1, fieldV0],
    [fieldU0, fieldV1],
    [fieldU1, fieldV1],
  ];
  if (fLv >= 3) masts.push([0, fieldV0 - 0.004], [0, fieldV1]);
  for (const [mu, mv] of masts) {
    f.cyl(m, mu, 0.004, mv, 0.007, mastH, wc(P.steelDark), 5);
    f.box(s, mu, mastH, mv, 0.032, 0.018, 0.014, wc(P.steelDark));
    if (on) {
      f.box(f.b.e, mu, mastH - 0.002, mv + (mv < fMidV ? 0.01 : -0.01), 0.028, 0.012, 0.005, WARM_LAMP);
    }
  }
}

export const CIVIC_BUILDERS: Record<CivicStructureType, (lot: Lot) => void> = {
  town_hall: buildTownHall,
  mayors_manor: buildMayorsManor,
  hospital: buildHospital,
  school: buildSchool,
  university: buildUniversity,
  academy: buildAcademy,
  library: buildLibrary,
  campus_dorm: buildCampusDorm,
  science_hall: buildScienceHall,
  campus_quad: buildCampusQuad,
  campus_field: buildCampusField,
  fire_station: buildFireStation,
  police_station: buildPoliceStation,
  transit_portal: buildTransitPortal,
  transit_depot: buildTransitDepot,
  metro_station: buildMetroStation,
  train_station: buildTrainStation,
  dock: (lot) => buildWaterfrontPier(lot, false),
  ferry_terminal: (lot) => buildWaterfrontPier(lot, true),
  shrine: buildShrine,
  barracks: buildBarracks,
  watchtower: buildWatchtower,
  citadel: buildCitadel,
  sea_fort: buildSeaFort,
  amphitheater: buildAmphitheater,
  mage_tower: buildMageTower,
  ruins: buildRuins,
  courthouse: buildCourthouse,
  post_office: buildPostOffice,
  museum: buildMuseum,
  service_plaza: buildServicePlaza,
};
