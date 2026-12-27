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
import { cemeteryLotCapacity } from '../../sim/deathcare.ts';
import {
  emitElevatedSkybridgeStubs,
  emitLotRailSegment,
  propBarrel,
  propBollards,
  propCart,
  propHoop,
  propLadder,
  propRail,
  propStripes,
} from './industrial.ts';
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
  farOnly,
  fence,
  flagPole,
  fountain,
  hash01,
  isWaterTile,
  keepColours,
  lampPost,
  lawn,
  localSides,
  mansard,
  orientedFrame,
  type Frame,
  pad,
  portico,
  rgb,
  roofClutter,
  shade,
  smokePuffs,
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
import { FLOOD_CROWN_E, FLOOD_WASH_E, floodWash, floodlights } from './landmarks.ts';
import {
  buildCourthouse,
  buildFloodDam,
  buildMuseum,
  buildPostOffice,
  buildSeawall,
  buildServicePlaza,
  buildWaterTaxiStop,
} from './civicExpansion.ts';
import { CIV, blueLamps, civicVariant, hoop, marinaReach, parasol, pinnacle, ringBand, smallBoat, type SmallBoatKind, paint } from './civicKit.ts';
import {
  barrels, bunting, chimneyPot, crateStack, emblemSign, fireBell, gardenBed, guardian, hoseCoil, hoseReel,
  roofLantern, sandpit, signBoard, skylight, statue, stoneLantern, stretcher, swingSet, urn, wallBanner,
  wallEmblem, wallLantern,
} from './civicKit.ts';
import { buildFerryPavilionVariant, buildMarinaClubhouseVariant, ferryStyleIndex, marinaStyleIndex } from './waterfrontParkStyles.ts';

/** Lifted blue slate: the kit's slate reads near-black from the iso camera. */
const SLATE_ROOF = rgb('#62748f');
const SLATE_DEEP = rgb('#52627f');
const HALL_TIMBER = rgb('#8a6342');

export type CivicStructureType =
  | 'town_hall'
  | 'mayors_manor'
  | 'hospital'
  | 'school'
  | 'high_school'
  | 'university'
  | 'academy'
  | 'library'
  | 'campus_dorm'
  | 'science_hall'
  | 'campus_quad'
  | 'campus_field'
  | 'student_union'
  | 'lecture_hall'
  | 'campus_chapel'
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
  | 'service_plaza'
  | 'water_taxi_stop'
  | 'seawall'
  | 'flood_dam'
  | 'cemetery'
  | 'crematorium'
  | 'homeless_shelter'
  | 'mayors_statue';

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

/* ------------------------------------------------------------------------------------------ */
/* Small civic props. Callers wrap them in detail(), so none of them shows in the far view.     */
/* ------------------------------------------------------------------------------------------ */
const TYRE_DARK = rgb('#23262b');
const CHALK = rgb('#ece8da');
const ROAD_YELLOW = rgb('#d8ac2e');
const BIKE_COLS = [rgb('#a8362c'), rgb('#2f5c8a'), rgb('#2b2f35')];

/** Dark wheels on both long sides of a parked vehicle that runs along u. */
function propWheels(f: Lot['f'], u: number, v: number, y: number, halfL: number, halfW: number): void {
  for (const du of [-halfL, halfL]) {
    for (const side of [-1, 1]) f.face(f.b.s, u + du, v + side * halfW, 0, side, -0.009, 0.009, y, y + 0.012, TYRE_DARK, 0, 0.0025);
  }
}

/** Three bicycles leaning on a rail that runs along u. */
function propBikeRack(f: Lot['f'], u: number, v: number, y: number): void {
  f.box(f.b.m, u, y + 0.012, v, 0.06, 0.003, 0.004, P.steelDark);
  for (let k = -1; k <= 1; k++) {
    const bu = u + k * 0.019;
    for (const n of [-1, 1]) {
      f.face(f.b.s, bu, v, n, 0, -0.016, -0.004, y, y + 0.013, TYRE_DARK, 0, 0.0015);
      f.face(f.b.s, bu, v, n, 0, 0.004, 0.016, y, y + 0.013, TYRE_DARK, 0, 0.0015);
      f.face(f.b.s, bu, v, n, 0, -0.01, 0.01, y + 0.015, y + 0.019, BIKE_COLS[k + 1], 0, 0.0015);
    }
  }
}

/** Street railing along u: one top bar on flat posts (much cheaper than a boxed rail). */
function propRailing(f: Lot['f'], u0: number, u1: number, v: number, y: number, col: RGB, h = 0.028): void {
  if (u1 - u0 < 0.04) return;
  f.box(f.b.m, (u0 + u1) / 2, y + h, v, u1 - u0, 0.005, 0.006, col);
  const n = Math.max(1, Math.round((u1 - u0) / 0.06));
  for (let i = 0; i <= n; i++) {
    const pu = u0 + 0.004 + ((u1 - u0 - 0.008) * i) / n;
    for (const side of [-1, 1]) f.face(f.b.m, pu, v, 0, side, -0.003, 0.003, y, y + h, col, 0, 0.001);
  }
}

/** Notice board / sign on two posts facing the street, with an optional painted panel. */
function propNotice(f: Lot['f'], u: number, v: number, y: number, board: RGB, paper?: RGB): void {
  for (const du of [-0.02, 0.02]) {
    for (const side of [-1, 1]) f.face(f.b.s, u + du, v, 0, side, -0.003, 0.003, y, y + 0.022, TYRE_DARK, 0, 0.001);
  }
  f.box(f.b.s, u, y + 0.022, v, 0.052, 0.034, 0.008, board);
  if (paper) f.face(f.b.s, u, v + 0.004, 0, 1, -0.018, 0.018, y + 0.028, y + 0.05, paper, 0, 0.0015);
}

/** Red-cross board on two posts. */
function propCrossSign(f: Lot['f'], u: number, v: number, y: number): void {
  propNotice(f, u, v, y, P.white);
  f.face(f.b.s, u, v + 0.004, 0, 1, -0.005, 0.005, y + 0.026, y + 0.052, P.red, 0, 0.0015);
  f.face(f.b.s, u, v + 0.004, 0, 1, -0.013, -0.005, y + 0.034, y + 0.044, P.red, 0, 0.0015);
  f.face(f.b.s, u, v + 0.004, 0, 1, 0.005, 0.013, y + 0.034, y + 0.044, P.red, 0, 0.0015);
}

/** Parked ambulance, nose toward +u. */
function propAmbulance(f: Lot['f'], u: number, v: number, y: number, body: RGB): void {
  f.box(f.b.s, u, y + 0.004, v, 0.095, 0.032, 0.04, body);
  f.box(f.b.s, u, y + 0.018, v, 0.097, 0.008, 0.042, P.red);
  f.box(f.b.g, u + 0.032, y + 0.024, v, 0.026, 0.014, 0.043, WIN_DAY);
  propWheels(f, u, v, y, 0.03, 0.02);
}

/** Street hydrant. */
function propHydrant(f: Lot['f'], u: number, v: number, y: number): void {
  f.cyl(f.b.s, u, y, v, 0.009, 0.022, P.red, 6);
  f.box(f.b.s, u, y + 0.022, v, 0.012, 0.007, 0.012, ROAD_YELLOW);
}

/** Painted ground line, a hair above the surface at height y. */
function propLine(f: Lot['f'], u0: number, v0: number, u1: number, v1: number, y: number, col: RGB): void {
  f.flat(f.b.s, u0, v0, u1, v1, y + 0.0015, col);
}

/** Chalk hopscotch grid running toward the street. */
function propHopscotch(f: Lot['f'], u: number, v0: number, y: number): void {
  for (let i = 0; i < 4; i++) {
    const v = v0 + i * 0.018;
    const du = i % 2 ? 0.01 : 0;
    propLine(f, u - 0.008 - du, v, u + 0.008 - du, v + 0.014, y, CHALK);
    if (du) propLine(f, u - 0.008 + du, v, u + 0.008 + du, v + 0.014, y, CHALK);
  }
}

/** Pair of hanging cloth banners with a gold badge on a street facade; wallV is the facade plane. */
function propBanners(f: Lot['f'], u: number, wallV: number, y0: number, col: RGB, off = 0.017, h = 0.1): void {
  for (const side of [-1, 1]) {
    f.face(f.b.s, side * u, wallV, 0, 1, -0.017, 0.017, y0, y0 + h, col, 0, off);
    f.face(f.b.s, side * u, wallV, 0, 1, -0.008, 0.008, y0 + h * 0.5, y0 + h * 0.72, P.gold, 0, off + 0.003);
  }
}

/** Litter bin. */
function propBin(f: Lot['f'], u: number, v: number, y: number): void {
  f.cyl(f.b.s, u, y, v, 0.01, 0.024, P.steelDark, 5);
}

/** Rail signal on a short post: dark head with a red and a green lens (unlit paint). */
function propSignal(f: Lot['f'], u: number, v: number, y: number): void {
  f.box(f.b.m, u, y, v, 0.008, 0.07, 0.008, P.steelDark);
  f.box(f.b.s, u, y + 0.07, v, 0.024, 0.042, 0.016, TYRE_DARK);
  f.face(f.b.s, u, v + 0.008, 0, 1, -0.006, 0.006, y + 0.094, y + 0.106, P.red, 0, 0.0015);
  f.face(f.b.s, u, v + 0.008, 0, 1, -0.006, 0.006, y + 0.076, y + 0.088, rgb('#3f9b52'), 0, 0.0015);
}

/** Red-and-white lifebuoy on a post, facing the street/water side. */
function propLifebuoy(f: Lot['f'], u: number, v: number, y: number): void {
  f.box(f.b.s, u, y, v, 0.008, 0.052, 0.008, P.steelDark);
  for (let i = 0; i < 8; i++) {
    const a0 = (i / 8) * Math.PI * 2, a1 = ((i + 1) / 8) * Math.PI * 2;
    const at = (a: number, r: number): V3 => [u + Math.cos(a) * r, y + 0.04 + Math.sin(a) * r, v + 0.0075];
    f.quad(f.b.s, at(a0, 0.009), at(a0, 0.019), at(a1, 0.019), at(a1, 0.009), i % 2 ? P.white : P.red);
  }
}

/** Short stone lantern (unlit) for temple paths. */
function propStoneLantern(f: Lot['f'], u: number, v: number, y: number, col: RGB): void {
  f.box(f.b.s, u, y, v, 0.012, 0.034, 0.012, col);
  f.box(f.b.s, u, y + 0.034, v, 0.026, 0.018, 0.026, shade(col, 0.82));
  f.cyl(f.b.s, u, y + 0.052, v, 0.022, 0.016, col, 4, 0);
}

/* Large roof and yard shapes that name a service from the isometric view: all zooms, a few quads each. */

const COURT_BLUE = rgb('#3f6f9a');
const TRACK_CLAY = rgb('#b4603f');
const POLICE_BLUE = rgb('#27487f');
const ARMY_OLIVE = rgb('#56603c');

/** A 2x2-or-larger service lot: the building steps back to leave a real yard in front of it. */
function isCompound(lot: Lot): boolean {
  return lot.hu >= 0.8 && lot.hv >= 0.8;
}

/** Four non-overlapping painted lines around a rectangle. */
function paintedRect(f: Lot['f'], u0: number, v0: number, u1: number, v1: number, y: number, w: number, col: RGB): void {
  f.flat(f.b.s, u0, v0, u1, v0 + w, y, col);
  f.flat(f.b.s, u0, v1 - w, u1, v1, y, col);
  f.flat(f.b.s, u0, v0 + w, u0 + w, v1 - w, y, col);
  f.flat(f.b.s, u1 - w, v0 + w, u1, v1 - w, y, col);
}

/** Coloured sports court with a white boundary, halfway line and centre spot. Returns its surface height. */
function sportsCourt(f: Lot['f'], u0: number, v0: number, u1: number, v1: number, y: number, col: RGB): number {
  f.rbox(f.b.s, u0, v0, u1, v1, y, 0.006, shade(col, 0.82), { top: col });
  const top = y + 0.006;
  paintedRect(f, u0 + 0.018, v0 + 0.018, u1 - 0.018, v1 - 0.018, top + 0.0015, 0.01, CHALK);
  const um = (u0 + u1) / 2, vm = (v0 + v1) / 2;
  f.flat(f.b.s, um - 0.005, v0 + 0.028, um + 0.005, v1 - 0.028, top + 0.0015, CHALK);
  f.cyl(f.b.s, um, top, vm, Math.min(0.045, (v1 - v0) * 0.16), 0.003, CHALK, 8);
  return top;
}

/** Flat upward stadium shape: half-length `hl` along u between two semicircles of radius `r`. */
function ovalFlat(f: Lot['f'], cu: number, cv: number, hl: number, r: number, y: number, col: RGB): void {
  const pts: Array<[number, number, number]> = [];
  for (let i = 0; i <= 5; i++) {
    const a = -Math.PI / 2 + (i / 5) * Math.PI;
    pts.push([cu + hl + Math.cos(a) * r, y, cv - Math.sin(a) * r]);
  }
  for (let i = 0; i <= 5; i++) {
    const a = Math.PI / 2 + (i / 5) * Math.PI;
    pts.push([cu - hl + Math.cos(a) * r, y, cv - Math.sin(a) * r]);
  }
  for (let i = 0; i < pts.length; i++) f.tri(f.b.s, [cu, y, cv], pts[i], pts[(i + 1) % pts.length], col);
}

/** Clay running track around a grass infield. */
function runningTrack(f: Lot['f'], u0: number, v0: number, u1: number, v1: number, y: number, clay: RGB, grass: RGB): void {
  const r = Math.min((v1 - v0) / 2, (u1 - u0) / 2.6);
  const hl = (u1 - u0) / 2 - r;
  const cu = (u0 + u1) / 2, cv = (v0 + v1) / 2;
  ovalFlat(f, cu, cv, hl, r, y + 0.003, clay);
  ovalFlat(f, cu, cv, hl, r * 0.56, y + 0.0048, grass);
}

/** Red cross on a white roof pad, readable from above. `r` is the half-size of the cross. */
function roofCross(f: Lot['f'], u: number, v: number, y: number, r: number, white: RGB, nightLit = false): void {
  const s = f.b.s;
  const redBat = nightLit ? f.b.e : s;
  // Pure-hue steady wash (3.24 -> vE=0.24, well below the 0.84 night bloom threshold) so the cross reads crisp red without blooming into a bright disc.
  const redE = nightLit ? 3.24 : 0;
  const pr = r * 1.35;
  f.rbox(s, u - pr, v - pr, u + pr, v + pr, y, 0.008, white);
  const t = r * 0.36, top = y + 0.0095;
  f.flat(redBat, u - t, v - r, u + t, v + r, top, P.red, redE);
  f.flat(redBat, u - r, v - t, u - t, v + t, top, P.red, redE);
  f.flat(redBat, u + t, v - t, u + r, v + t, top, P.red, redE);
}

/** Large five-point badge star on a blue roof deck. */
function roofStar(f: Lot['f'], u: number, v: number, y: number, r: number): void {
  const pt = (i: number): [number, number, number] => {
    const a = -Math.PI / 2 + (i / 10) * Math.PI * 2;
    const rr = i % 2 === 0 ? r : r * 0.44;
    return [u + Math.cos(a) * rr, y, v - Math.sin(a) * rr];
  };
  for (let i = 0; i < 10; i++) f.tri(f.b.s, [u, y, v], pt(i), pt(i + 1), CHALK);
}

/** Blue and white chequered band around the eaves: the police marking. */
function chequerBand(f: Lot['f'], u0: number, v0: number, u1: number, v1: number, y: number, out: number): void {
  const h = 0.03;
  ringBand(f, u0, v0, u1, v1, y, h, out, POLICE_BLUE);
  const sides: Array<[number, number, number, number, number]> = [
    [(u0 + u1) / 2, v1 + out, 0, 1, u1 - u0],
    [(u0 + u1) / 2, v0 - out, 0, -1, u1 - u0],
    [u1 + out, (v0 + v1) / 2, 1, 0, v1 - v0],
    [u0 - out, (v0 + v1) / 2, -1, 0, v1 - v0],
  ];
  for (const [cu, cv, nu, nv, len] of sides) {
    const n = Math.max(3, Math.round(len / 0.06)) | 1;
    const w = len / n;
    for (let i = 0; i < n; i += 2) {
      f.face(f.b.s, cu, cv, nu, nv, -len / 2 + i * w, -len / 2 + (i + 1) * w, y + 0.002, y + h - 0.002, P.white, 0, 0.0015);
    }
  }
}

/** White patrol car with a blue side stripe and a red / blue light bar. Nose along +u (alongU) or +v. */
function policeCar(f: Lot['f'], u: number, v: number, y: number, alongU: boolean, lit: boolean): void {
  const L = 0.092, W = 0.044;
  const box = (bat: Lot['f']['b']['s'], t: number, h: number, len: number, wide: number, dy: number, col: RGB, e = 0): void => {
    f.box(bat, alongU ? u + t : u, y + dy, alongU ? v : v + t, alongU ? len : wide, h, alongU ? wide : len, col, e > 0 ? { e } : {});
  };
  box(f.b.s, 0, 0.022, L, W, 0.006, P.white);
  box(f.b.s, 0, 0.008, L + 0.003, W + 0.003, 0.012, POLICE_BLUE);
  box(f.b.g, -0.006, 0.016, L * 0.5, W * 0.86, 0.028, WIN_DAY);
  box(f.b.s, -0.006, 0.006, L * 0.42, W * 0.9, 0.044, P.white);
  detail(f, () => {
    const on = lit ? f.b.e : f.b.s;
    for (const [side, col] of [[-1, P.red], [1, rgb('#3f6fd0')]] as Array<[number, RGB]>) {
      f.box(on, alongU ? u - 0.006 : u + side * 0.009, y + 0.05, alongU ? v + side * 0.009 : v - 0.006, 0.012, 0.007, 0.016, col, lit ? { e: 0.8 } : {});
    }
    if (alongU) propWheels(f, u, v, y, 0.028, 0.022);
  });
}

/** Fire engine backed up to its bay, nose to the street (+v), with a white ladder on top. */
function fireEngine(f: Lot['f'], u: number, v: number, y: number): void {
  const s = f.b.s;
  f.box(s, u, y + 0.012, v - 0.018, 0.064, 0.036, 0.084, P.red);
  f.box(s, u, y + 0.012, v + 0.044, 0.064, 0.048, 0.036, P.red, { top: P.white });
  f.box(f.b.g, u, y + 0.038, v + 0.064, 0.052, 0.016, 0.003, WIN_DAY);
  f.box(f.b.m, u, y + 0.048, v - 0.022, 0.03, 0.009, 0.092, P.white);
  for (const dv of [-0.042, 0.036]) f.box(s, u, y, v + dv, 0.072, 0.017, 0.022, TYRE_DARK);
}

function buildTownHall(lot: Lot): void {
  const { f, hu, hv, era, lit, abandoned, damaged, scorched, civCol } = lot;
  const s = f.b.s;
  const boarded = abandoned || damaged || scorched;
  const wc = (c: RGB): RGB => weatherCol(lot, c);

  const plazaY = groundPlaza(f, -hu + 0.015, -hv + 0.015, hu - 0.015, hv - 0.015, 0, {
    col: wc(P.limestone[1]),
    curb: wc(P.limestone[2]),
    h: 0.01,
  });
  if (!boarded) floodlights(lot, f, hu, hv, plazaY, 4);

  if (era <= 1) {
    // Timber-and-stone chieftain longhouse with articulated pitched roof & chimney
    const u0 = -hu + 0.09, u1 = hu - 0.09, v0 = -hv + 0.1, v1 = hv - 0.14;
    let baseTop = plazaY;
    floodWash(lot, FLOOD_WASH_E, () => {
      baseTop = plinth(f, u0, v0, u1, v1, plazaY, 0.024, wc(P.limestone[3]), 0.008);
    });
    const hallH = FLOOR_H * 1.35;
    floodWash(lot, FLOOD_WASH_E, (bat) => f.rbox(bat, u0, v0, u1, v1, baseTop, hallH, wc(HALL_TIMBER), { top: wc(P.wood) }));
    archFace(f, s, 0, v1, 0, 1, 0, 0.055, baseTop, baseTop + 0.12, wc(P.door), 0, 0.004);
    const rTop = pitchedRoof(f, u0, v0, u1, v1, baseTop + hallH, 0.14, wc(P.thatch), {
      kind: 'gable',
      ridgeU: true,
      overhang: 0.02,
      trim: wc(P.woodLight),
      gableWall: wc(HALL_TIMBER),
      chimney: ridgeChimney(u0, v0, u1, v1, wc(P.limestone[3]), { kind: 'gable', ridgeU: true }),
    });
    if (!boarded) {
      brazier(f, -Math.min(0.18, hu * 0.34), v1 + 0.06, plazaY, 0.9, lit > 0);
      brazier(f, Math.min(0.18, hu * 0.34), v1 + 0.06, plazaY, 0.9, lit > 0);
      flagPole(f, 0, (v0 + v1) / 2, rTop, 0.13, civCol);
    }
    detail(f, () => {
      // Painted war shields over the hall front, with firewood, ale barrels and a log bench in the yard
      for (const [i, su] of [-0.24, -0.13, 0.13, 0.24].entries()) {
        const y = baseTop + 0.06;
        f.face(s, su, v1, 0, 1, -0.022, 0.022, y, y + 0.044, wc(i % 2 ? civCol : P.red), 0, 0.006);
        f.face(s, su, v1, 0, 1, -0.007, 0.007, y + 0.015, y + 0.029, P.gold, 0, 0.009);
      }
      // Gilt finials crowning both gable ends
      for (const gu of [u0 - 0.008, u1 + 0.008]) f.cyl(f.b.m, gu, rTop, (v0 + v1) / 2, 0.012, 0.038, P.gold, 5, 0.002);
      for (const side of [-1, 1]) {
        f.box(s, side * 0.072, plazaY + 0.002, v1 + 0.02, 0.022, 0.16, 0.022, wc(P.timber));
        f.box(s, side * 0.072, plazaY + 0.162, v1 + 0.02, 0.03, 0.012, 0.03, wc(P.woodLight));
        f.cyl(f.b.m, side * 0.072, plazaY + 0.174, v1 + 0.02, 0.011, 0.02, P.gold, 5, 0.002);
      }
      // flagstone path from the door to the lane
      for (let i = 0; i < 3; i++) f.flat(s, -0.035 + (i % 2) * 0.012, v1 + 0.02 + i * 0.036, 0.025 + (i % 2) * 0.012, v1 + 0.048 + i * 0.036, plazaY + 0.0015, wc(P.limestone[3]));
      if (boarded) return;
      fireBell(f, hu - 0.085, v1 + 0.075, plazaY);
      crateStack(f, -hu + 0.075, v1 + 0.072, plazaY, wc(P.woodLight));
      for (let i = 0; i < 3; i++) f.box(s, hu - 0.05, plazaY + i * 0.016, 0, 0.04, 0.015, 0.12 - i * 0.025, wc(i % 2 ? P.woodLight : P.wood));
      propBarrel(f, -hu + 0.052, v1 - 0.1, plazaY, wc(P.wood));
      propBarrel(f, -hu + 0.052, v1 - 0.062, plazaY, wc(P.timber));
      bench(f, -hu * 0.64, v1 + 0.075, true, plazaY);
    });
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
        roof: wc(SLATE_ROOF),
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
        floodWash(lot, FLOOD_CROWN_E, (bat) => f.rbox(bat, ku0, kv0, ku1, kv1, plazaY, kTop - plazaY, wc(LIME_HI), { top: trim }));
        band(f, ku0, kv0, ku1, kv1, kBase, 0.022, 0.008, trim);
        band(f, ku0, kv0, ku1, kv1, kTop - 0.04, 0.034, 0.012, trim);
        const kcu = (ku0 + ku1) / 2, kcv = (kv0 + kv1) / 2;
        clockFace(f, kcu, kv1 + 0.002, 0, 1, kBase + 0.1, 0.04, lit > 0 && !boarded);
        clockFace(f, ku1 + 0.002, kcv, 1, 0, kBase + 0.1, 0.04, lit > 0 && !boarded);
        archFace(f, s, kcu, kv1, 0, 1, 0, 0.026, wTop - 0.065, wTop + 0.015, DARK_RECESS, 0, 0.004);
        floodWash(lot, FLOOD_CROWN_E, (bat) => f.hip(bat, kcu, kTop, kcv, ku1 - ku0 + 0.025, kv1 - kv0 + 0.025, 0.2, wc(TEAL)));
        f.cyl(f.b.m, kcu, kTop + 0.2, kcv, 0.005, 0.07, P.gold, 4);
      }
    }
  }

  const centerFloors = hu >= 0.85 && hv >= 0.85 ? 4 : 3;
  let topY = 0;
  // The hall body is the floodlit mass: its solid walls and roof take the wash, its windows keep their own tags.
  floodWash(lot, FLOOD_WASH_E, () => {
    topY = windowedBlock(f, cu0, cv0, cu1, cv1, plazaY, centerFloors, {
      wall,
      trim,
      roof: wc(SLATE_ROOF),
      bayW: 0.1,
      piers: true,
      lit,
      boarded,
      shop: false,
    }, lot.tx * 71 + lot.ty);
  });

  // Portico flush against central facade (v - depth === cv1 -> zero air gap, step heights clear 0.041 plinth)
  const portHalf = Math.min(0.2, cuHalf * 0.92);
  floodWash(lot, FLOOD_WASH_E, (bat) => {
    f.rbox(bat, -portHalf - 0.06, cv1 - 0.002, portHalf + 0.06, cv1 + 0.18, plazaY, 0.012, shade(trim, 0.88));
    f.rbox(bat, -portHalf - 0.04, cv1 - 0.002, portHalf + 0.04, cv1 + 0.15, plazaY + 0.012, 0.012, shade(trim, 0.93));
  });
  portico(f, -portHalf, portHalf, cv1 + 0.115, 0.115, plazaY + 0.024, FLOOR_H * 1.75, 6, trim, true, wc(P.copperDark));

  // Raised square limestone attic pedestal clearing the 0.04 parapet before domeOnDrum
  const dCenterV = (cv0 + cv1) / 2 - 0.01;
  const attR = Math.min(0.185, cuHalf * 0.88);
  floodWash(lot, FLOOD_WASH_E, (bat) => f.rbox(bat, -attR, dCenterV - attR, attR, dCenterV + attR, topY, 0.044, trim));
  let dTop = 0;
  floodWash(lot, FLOOD_CROWN_E, () => {
    dTop = domeOnDrum(f, 0, dCenterV, topY + 0.044, attR * 0.96, 0.12, trim, domeCol, true, boarded ? 0 : lit);
  });
  detail(f, () => {
    // Copper standing-seam dome ribs, gilded portico pediment medallion & civic corner garden parterres
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      f.cyl(f.b.m, Math.cos(a) * attR * 0.78, topY + 0.165, dCenterV + Math.sin(a) * attR * 0.78, 0.005, attR * 0.65, shade(domeCol, 0.76), 4, 0.002);
    }
    f.cyl(f.b.m, 0, plazaY + 0.024 + FLOOR_H * 1.75 + 0.055, cv1 + 0.12, 0.018, 0.008, P.gold, 8);
    if (lit > 0 && !boarded) {
      f.box(f.b.e, 0, plazaY + 0.024 + FLOOR_H * 1.72, cv1 + 0.06, portHalf * 1.4, 0.006, 0.016, WARM_LAMP, { e: 0.78 });
    }
    if (!boarded && hu >= 0.75) {
      const hedge = wc(rgb('#2d6132'));
      const bloom = wc(rgb('#b8606c'));
      for (const side of [-1, 1]) {
        const bu = side * Math.min(hu - 0.18, portHalf + 0.2);
        const bv = cv1 + 0.1;
        if (bv + 0.05 < hv - 0.12) {
          f.box(s, bu, plazaY + 0.002, bv, 0.12, 0.016, 0.08, trim, { top: hedge });
          f.box(s, bu, plazaY + 0.018, bv, 0.07, 0.01, 0.04, bloom);
        }
      }
    }
  });

  // Clock face proud of cornice on upper facade
  floodWash(lot, FLOOD_CROWN_E, (bat) => f.box(bat, 0, topY - 0.065, cv1 + 0.014, 0.092, 0.092, 0.024, trim));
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
  detail(f, () => {
    // Handrails up the portico steps, hanging city banners, flag pair, street bollards and flower tubs
    for (const side of [-1, 1]) {
      const ru = side * (portHalf + 0.05);
      propRail(f, ru, cv1 + 0.025, ru, cv1 + 0.165, plazaY + 0.012, P.steelDark);
    }
    if (boarded) return;
    for (const side of [-1, 1]) {
      const bu = side * (cuHalf + 0.05);
      f.face(s, bu, cv1 - 0.05, 0, 1, -0.017, 0.017, plazaY + 0.07, plazaY + 0.17, civCol, 0, 0.017);
      f.face(s, bu, cv1 - 0.05, 0, 1, -0.008, 0.008, plazaY + 0.125, plazaY + 0.147, P.gold, 0, 0.02);
      flagPole(f, side * (portHalf + 0.09) - 0.02, cv1 + 0.1, plazaY, 0.17, side < 0 ? civCol : wc(P.white));
      f.box(s, side * (hu - 0.08), plazaY, cv1 + 0.06, 0.05, 0.018, 0.034, trim, { top: wc(P.hedge) });
    }
    propBollards(f, [[-0.17, hv - 0.025], [-0.095, hv - 0.025], [0.095, hv - 0.025], [0.17, hv - 0.025]], plazaY, wc(P.steelDark));
    // Founders' statues at the plaza corners, stone lions at the foot of the steps, urns, wing banners and beds
    for (const side of [-1, 1]) {
      statue(f, side * (hu - 0.075), cv1 + 0.215, plazaY, 1.15, wc(P.copper), trim);
      guardian(f, side * (portHalf + 0.022), cv1 + 0.21, plazaY, trim);
      urn(f, side * (portHalf + 0.012), cv1 + 0.138, plazaY + 0.022, trim);
      gardenBed(f, side * Math.min(hu - 0.21, portHalf + 0.13), hv - 0.042, plazaY, 0.08, 0.032, wc(rgb('#c9566a')), trim);
      wallBanner(f, side * (hu - 0.11), cv1 - 0.05, 0, 1, 0, plazaY + 0.205, 0.1, wc(civCol), 0.02);
    }
  });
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

  detail(f, () => {
    // Gate-pier finials, clipped topiary along the side lawns, front flower beds and the mayor's carriage or car
    for (const side of [-1, 1]) {
      f.cyl(s, side * (gapF / 2 + 0.015), 0.066, hv - 0.033, 0.013, 0.02, wc(P.limestone[0]), 5, 0.003);
      for (const tv of [-0.16, 0.08]) f.cyl(s, side * (hu - 0.06), 0.008, tv, 0.02, 0.058, wc(P.hedge), 5, 0.002);
      f.box(s, side * (hu - 0.15), 0.008, hv - 0.065, 0.09, 0.012, 0.028, wc(P.hedge), { top: wc(rgb('#b8606c')) });
    }
    if (boarded || abandoned) return;
    for (const side of [-1, 1]) {
      // lamps on the gate piers, urns by the steps and clipped beds along the front windows
      wallLantern(f, side * (gapF / 2 + 0.015), hv - 0.033, 0, 1, 0, 0.034, lit > 0);
      urn(f, side * Math.min(0.2, gapF / 2 + 0.075), v1 + 0.075, 0.008, wc(P.limestone[0]), 1.15);
      gardenBed(f, side * (hu - 0.2), v1 + 0.035, 0.012, 0.13, 0.034, wc(rgb('#d9c9e8')), wc(P.limestone[2]));
    }
    statue(f, -(gapF / 2 + 0.14), hv - 0.12, 0.008, 0.95, wc(P.copper), wc(P.limestone[0]));
    if (era <= 3) propCart(f, gapF / 2 + 0.15, hv - 0.12, 0.016, wc(P.timber), wc(P.red));
    else {
      car(f, gapF / 2 + 0.15, hv - 0.12, true, wc(rgb('#2b2f35')), 0.01);
      propWheels(f, gapF / 2 + 0.15, hv - 0.12, 0.01, 0.023, 0.017);
    }
  });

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
      roof: wc(SLATE_DEEP),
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
      roof: wc(SLATE_DEEP),
      bayW: 0.14,
      lit,
      boarded,
      parapet: false,
    }, seed);
  }

  // Real sloped mansard roof + dormers + twin chimneys + grounded cupola
  const mTop = mansard(f, roofU0, roofV0, roofU1, roofV1, topY, 0.075, wc(SLATE_DEEP), boarded ? 0 : lit, seed);
  chimneyStack(f, roofU0 + 0.07, roofV0 + 0.07, topY + 0.03, 0.095, brick, 0.036);
  chimneyStack(f, roofU1 - 0.07, roofV0 + 0.07, topY + 0.03, 0.095, brick, 0.036);

  // Portico flush against front wall (v1) and steps clearing fence (v1 + 0.08 + 0.03 = hv - 0.07 < hv - 0.036)
  const portHalf = Math.min(0.15, (u1 - u0) * 0.26);
  const pV = hu >= 0.85 && hv >= 0.85 ? roofV1 + 0.075 : v1 + 0.075;
  portico(f, -portHalf, portHalf, pV, 0.075, 0.008, FLOOR_H * 1.4, 4, ivory, true, wc(SLATE_ROOF));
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
  lot.f.plain = true; // white walls and the red cross are how a player spots it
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
    // red-cross banner hung on the ward wall above the courtyard
    const bu = (wU1 + u1) / 2, by = plazaY + 0.12;
    f.face(s, bu, splitV, 0, 1, -0.055, 0.055, by, by + 0.12, wc(P.white), 0, 0.02);
    f.face(s, bu, splitV, 0, 1, -0.014, 0.014, by + 0.015, by + 0.105, P.red, 0, 0.023);
    for (const side of [-1, 1]) f.face(s, bu, splitV, 0, 1, side < 0 ? -0.045 : 0.014, side < 0 ? -0.014 : 0.045, by + 0.046, by + 0.074, P.red, 0, 0.023);
    if (!boarded) {
      bench(f, (wU1 + u1) / 2, (splitV + v1) / 2, true, plazaY);
      lampPost(f, u1 - 0.06, v1 - 0.05, plazaY, 0.085, lit > 0);
      detail(f, () => {
        // Herb garden, red-cross board, stretcher cart and a water butt in the infirmary yard
        const cu = (wU1 + u1) / 2;
        for (const du of [-0.08, 0.07]) f.box(s, cu + du, plazaY, v1 - 0.12, 0.09, 0.014, 0.044, wc(P.wood), { top: wc(P.hedge) });
        propCrossSign(f, cu - 0.01, v1 - 0.012, plazaY);
        propCart(f, cu + 0.1, splitV + 0.07, plazaY, wc(P.wood), wc(P.white));
        propBarrel(f, wU1 + 0.034, splitV + 0.05, plazaY, wc(P.wood));
        // Red-cross crest on the front wing, a lit doorway lantern, a stretcher and the physic-garden beds
        wallEmblem(f, (u0 + wU1) / 2, v1 - 0.04, 0, 1, 0, plazaY + 0.14, 0.032, 'medical', 0.018);
        wallLantern(f, wU1, (splitV + v1) / 2, 1, 0, 0, plazaY + 0.09, lit > 0);
        stretcher(f, cu - 0.06, splitV + 0.04, plazaY);
        for (const du of [-0.15, -0.02]) gardenBed(f, u0 + 0.2 + du, v1 - 0.008, plazaY, 0.1, 0.028, wc(rgb('#d9c9e8')), trim);
        roofLantern(f, (u0 + u1) / 2, (v0 + splitV) / 2, topM + 0.062, 0.026, wall, wc(P.terracottaDark), 0.03);
        wallLantern(f, cu, splitV, 0, 1, -0.1, plazaY + 0.07, lit > 0);
      });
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
      roof: wc(SLATE_ROOF),
      bayW: 0.14,
      lit,
      boarded,
      seed,
      clutter: false,
    });
    const midTop = hRes.bridgeTopY;
    // the right-hand ward roof carries the red cross; the left one keeps its plant
    const wingW = (u1 - u0) * 0.31;
    roofCross(f, u1 - wingW / 2, (v0 + v1 - 0.04) / 2, hRes.topY, Math.min(0.085, wingW * 0.3), wc(P.white));
    const cupR = Math.min(0.11, (u1 - u0) * 0.18);
    f.rbox(s, -cupR, -cupR * 0.8, cupR, cupR * 0.8, midTop, 0.09, trim);
    domeOnDrum(f, 0, 0, midTop + 0.09, cupR * 0.78, 0.04, trim, wc(TEAL), false, boarded ? 0 : lit);
    roofClutter(f, u0, v0, u0 + (u1 - u0) * 0.31, v1 - 0.04, hRes.topY, seed + 7, { wall: brick });
    if (!boarded) {
      lampPost(f, -0.14, v1, plazaY, 0.085, lit > 0);
      lampPost(f, 0.14, v1, plazaY, 0.085, lit > 0);
      detail(f, () => {
        // Early motor ambulance in the front court, a red-cross board and a bicycle rack
        propAmbulance(f, 0, v1 - 0.04 - (v1 - 0.04 - v0) * 0.11, plazaY, wc(P.stucco[3]));
        propCrossSign(f, 0.075, v1 + 0.012, plazaY);
        propBikeRack(f, -0.075, v1 + 0.012, plazaY);
        // Crest on each ward front, shrubbery under the windows, urns and roof ventilators
        for (const side of [-1, 1]) {
          const wu = side * ((u1 - u0) / 2 - wingW / 2);
          wallEmblem(f, wu, v1 - 0.04, 0, 1, 0, plazaY + FLOOR_H + 0.004, 0.028, 'medical', 0.018);
          gardenBed(f, wu, v1 - 0.012, plazaY, wingW * 0.72, 0.028, wc(rgb('#d9c9e8')), trim);
          urn(f, side * 0.1, v1 - 0.075, plazaY, trim, 1.15);
          roofLantern(f, wu, v0 + 0.13, hRes.topY + 0.016, 0.022, trim, wc(TEAL), 0.022);
        }
        stretcher(f, -0.09, v1 - 0.14, plazaY);
      });
    }
    return;
  }

  if (civicVariant(lot, 2, 4) === 1) {
    hospitalTwinSlab(lot, plazaY);
    return;
  }
  if (isCompound(lot)) {
    hospitalCrossWards(lot, plazaY);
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
    clutter: false,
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
    clutter: false,
  }, lot.tx * 83 + lot.ty);

  // Non-overlapping 3-piece red medical cross on proud white backing plaque (subtle steady night readability when powered)
  const hospOn = lit > 0 && !boarded;
  const markBat = hospOn ? f.b.e : s;
  const markE = hospOn ? { e: 3.24 } : {};
  f.box(s, 0, tTop - 0.11, tv1 + 0.008, 0.125, 0.125, 0.012, white);
  const crossV = tv1 + 0.016;
  f.box(markBat, 0, tTop - 0.152, crossV, 0.028, 0.088, 0.006, P.red, markE);
  f.box(markBat, -0.029, tTop - 0.122, crossV, 0.03, 0.028, 0.006, P.red, markE);
  f.box(markBat, 0.029, tTop - 0.122, crossV, 0.03, 0.028, 0.006, P.red, markE);

  // Elevated helipad plinth clearing the 0.04 parapet cleanly (hY = tTop + 0.048)
  const hR = Math.min(0.15, (tu1 - tu0) * 0.36, (tv1 - tv0) * 0.36);
  f.cyl(s, 0, tTop, (tv0 + tv1) / 2, hR, 0.048, wc(P.concrete[0]), 12);
  const hY = tTop + 0.048;
  const hcV = (tv0 + tv1) / 2;
  // Non-overlapping 3-bar 'H' marking on helipad deck (subtle steady night readability when powered)
  const barLen = hR * 0.65;
  const barOff = hR * 0.28;
  f.box(markBat, -barOff, hY, hcV, 0.018, 0.005, barLen, P.red, markE);
  f.box(markBat, barOff, hY, hcV, 0.018, 0.005, barLen, P.red, markE);
  f.box(markBat, 0, hY, hcV, barOff * 2 - 0.018, 0.005, 0.018, P.red, markE);

  // Grounded helipad perimeter beacons (always present; emissive only when lit)
  const bOff = hR * 0.68;
  for (const [bu, bv] of [[-bOff, hcV - bOff], [bOff, hcV + bOff]]) {
    f.box(f.b.m, bu, hY, bv, 0.018, 0.006, 0.018, P.steelDark);
    f.box(lit > 0 && !boarded ? f.b.e : s, bu, hY + 0.006, bv, 0.014, 0.012, 0.014, lit > 0 && !boarded ? BEACON : P.steelDark, lit > 0 && !boarded ? { e: 1 } : {});
  }
  // Patient Healing Sky-Garden Terraces on the podium roof ledges + parked ambulance at the emergency bay
  detail(f, () => {
    const sedum = wc(rgb('#4c8544'));
    if (tu0 - u0 >= 0.095 && pv1 - v0 >= 0.28) {
      for (const [gu0, gu1] of [[u0 + 0.025, tu0 - 0.018], [tu1 + 0.018, u1 - 0.025]] as Array<[number, number]>) {
        if (gu1 - gu0 >= 0.05) {
          f.rbox(s, gu0, v0 + 0.04, gu1, pv1 - 0.04, pTop + 0.003, 0.014, white);
          f.rbox(s, gu0 + 0.01, v0 + 0.05, gu1 - 0.01, pv1 - 0.05, pTop + 0.01, 0.012, sedum);
        }
      }
    }
    // Parked white-and-red emergency ambulance under the ambulance portico
    if (!boarded && hv - pv1 >= 0.085) {
      const amV = Math.min(hv - 0.042, pv1 + 0.036);
      f.box(s, 0, plazaY + 0.004, amV, 0.095, 0.032, 0.04, white);
      f.box(s, 0, plazaY + 0.018, amV, 0.097, 0.008, 0.042, P.red);
      f.box(f.b.g, 0.032, plazaY + 0.024, amV, 0.026, 0.012, 0.036, WIN_DAY);
      if (lit > 0) f.box(f.b.e, 0.022, plazaY + 0.036, amV, 0.018, 0.008, 0.022, BEACON, { e: 1 });
      propWheels(f, 0, amV, plazaY, 0.03, 0.02);
    }
    // Yellow safety ring around the helipad (grounded windsock pole & fluttering sock animate across all LODs in `landmarksAnim.ts`)
    propHoop(f, 0, hcV, hY - 0.012, hR + 0.003, 0.007, ROAD_YELLOW);
    if (boarded) return;
    // Marked ambulance bay, bollards, a second ambulance, step-free ramp rail and bicycles
    for (const side of [-1, 1]) propLine(f, side * (canHalf + 0.012) - 0.003, pv1 + 0.004, side * (canHalf + 0.012) + 0.003, hv - 0.025, plazaY, ROAD_YELLOW);
    propBollards(f, [[-canHalf - 0.032, hv - 0.032], [canHalf + 0.032, hv - 0.032]], plazaY, wc(P.steelDark));
    propAmbulance(f, canHalf + 0.12, hv - 0.058, plazaY, white);
    propRail(f, -canHalf - 0.16, pv1 + 0.016, -canHalf - 0.04, pv1 + 0.016, plazaY, P.steel);
    propBikeRack(f, -canHalf - 0.13, hv - 0.044, plazaY);
    // Emergency sign on the canopy, a waiting stretcher, urns at the doors and plant on the podium roof
    signBoard(f, 0, pv1 + 0.055, 0, 1, -canHalf * 0.8, canHalf * 0.8, canY + 0.02, canY + 0.046, wc(P.red), white, 6, 0.002);
    for (const side of [-1, 1]) urn(f, side * (canHalf + 0.04), pv1 + 0.022, plazaY, trim, 1.2);
    stretcher(f, -canHalf + 0.07, pv1 + 0.032, plazaY);
    wallEmblem(f, -canHalf - 0.12, pv1, 0, 1, 0, pTop - 0.075, 0.036, 'medical', 0.022);
    for (const du of [-0.09, 0.02]) f.box(s, du, pTop + 0.002, v0 + 0.055, 0.07, 0.028, 0.045, wc(P.steel), { top: wc(P.steelDark) });
  });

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

  // Classroom range across the back, playground in front: the coloured court and grass say "school"
  const compound = isCompound(lot);
  const u0 = -hu + MARGIN, u1 = hu - MARGIN, v0 = -hv + MARGIN;
  const v1 = v0 + (compound ? 0.52 : (hv - MARGIN) * 2 * 0.47);
  const brick = wc(era <= 2 ? P.stucco[0] : BRICK);
  const trim = wc(era <= 2 ? P.timber : LIME_HI);
  const roofCol = wc(era <= 2 ? P.terracottaDark : P.terracotta);

  const topY = windowedBlock(f, u0, v0, u1, v1, plazaY, 2, {
    wall: brick,
    trim,
    roof: roofCol,
    bayW: 0.14,
    lit,
    boarded,
    parapet: false,
  }, seed);

  pitchedRoof(f, u0, v0, u1, v1, topY, 0.12, roofCol, {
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

  const court = wc(COURT_BLUE), clay = wc(TRACK_CLAY), grass = wc(P.lawn);
  const yardFront = hv - 0.045;
  let hoopU: number, hoopV: number, courtTop: number;
  if (compound) {
    // Two classroom wings wrap the court; a running track fills the street half of the grounds
    const wingW = 0.4, wingV1 = v1 + 0.66;
    for (const [wa, wb, k] of [[u0 + 0.004, u0 + wingW, 0], [u1 - wingW, u1 - 0.004, 1]] as Array<[number, number, number]>) {
      const wTop = windowedBlock(f, wa, v1 + 0.004, wb, wingV1, plazaY, 1, {
        wall: shade(brick, 0.97), trim, roof: roofCol, bayW: 0.14, lit, boarded, parapet: false, blind: [2], floorH: 0.15,
      }, seed + 7 + k);
      pitchedRoof(f, wa, v1 + 0.004, wb, wingV1, wTop, 0.09, roofCol, {
        kind: 'gable', ridgeU: false, overhang: 0.012, trim, gableWall: shade(brick, 0.97),
      });
    }
    hoopU = 0;
    hoopV = v1 + 0.15;
    courtTop = sportsCourt(f, u0 + wingW + 0.08, v1 + 0.11, u1 - wingW - 0.08, wingV1 - 0.02, plazaY, court);
    runningTrack(f, u0 + 0.04, wingV1 + 0.07, u1 - 0.04, yardFront, plazaY, clay, grass);
  } else {
    hoopU = (u0 - 0.08) / 2;
    hoopV = v1 + 0.095;
    courtTop = sportsCourt(f, u0, v1 + 0.065, -0.08, yardFront, plazaY, court);
    f.rbox(s, 0.08, v1 + 0.065, u1, yardFront, plazaY, 0.006, shade(clay, 0.85), { top: clay });
    f.flat(s, 0.115, v1 + 0.1, u1 - 0.035, yardFront - 0.035, plazaY + 0.0075, grass);
    // marked football pitch with a goal at each end
    const ga = 0.13, gb = u1 - 0.05, va = v1 + 0.115, vb = yardFront - 0.05, line = plazaY + 0.009;
    paintedRect(f, ga, va, gb, vb, line, 0.008, CHALK);
    f.flat(s, ga + 0.008, (va + vb) / 2 - 0.004, gb - 0.008, (va + vb) / 2 + 0.004, line, CHALK);
    if (!boarded) {
      detail(f, () => {
        const gu = (ga + gb) / 2;
        for (const pv of [va + 0.004, vb - 0.004]) {
          for (const du of [-0.04, 0.04]) f.box(f.b.m, gu + du, plazaY, pv, 0.006, 0.038, 0.006, P.white);
          f.box(f.b.m, gu, plazaY + 0.038, pv, 0.086, 0.006, 0.006, P.white);
        }
      });
    }
  }

  if (!boarded) {
    if (compound) f.tree(-hu + 0.09, hv - 0.07, 0.42, r(1));
    hoop(f, hoopU, hoopV, courtTop, 1);
    bench(f, -0.16, v1 + 0.04, true, plazaY);
    lampPost(f, -0.05, hv - 0.06, plazaY, 0.08, lit > 0);
    flagPole(f, 0.12, v1 + 0.045, plazaY, 0.16, civCol);
    detail(f, () => {
      // Door planters, street railing (open at the gate), bicycle rack and a hopscotch grid
      const hedge = wc(rgb('#2f6435'));
      for (const side of [-1, 1]) f.box(s, side * 0.072, plazaY + 0.002, v1 + 0.022, 0.036, 0.016, 0.022, brick, { top: hedge });
      const rail = wc(P.steelDark);
      propRailing(f, -hu + 0.035, -0.07, hv - 0.026, plazaY, rail);
      propRailing(f, 0.07, hu - 0.035, hv - 0.026, plazaY, rail);
      propBikeRack(f, 0.26, v1 + 0.034, plazaY);
      // Playground corner: swings, sandpit, the school crest over the door and a line of bunting
      swingSet(f, -hu + 0.15, v1 + 0.033, plazaY);
      sandpit(f, hu - 0.1, v1 + 0.033, plazaY, 0.08, 0.048);
      wallEmblem(f, 0, v1, 0, 1, 0, plazaY + 0.19, 0.03, 'school', 0.02);
      if (!compound) propHopscotch(f, 0, v1 + 0.12, plazaY);
      if (era >= 3) {
        for (const side of [-1, 1]) f.box(f.b.m, side * (u1 - 0.008), plazaY, v1 + 0.006, 0.007, topY - plazaY, 0.007, P.steelDark);
      } else {
        propBarrel(f, -hu + 0.1, v1 + 0.026, plazaY, wc(P.wood));
      }
    });
  }
}

/** Age II+ High School campus: multi-story academic hall, barrel-vaulted gym, waving flag, courts & varsity track. */
function buildHighSchool(lot: Lot): void {
  const { f, hu, hv, era, r, lit, abandoned, damaged, civCol } = lot;
  const s = f.b.s;
  const boarded = abandoned || damaged;
  const on = lit > 0 && !boarded;
  const wc = (c: RGB): RGB => weatherCol(lot, c);
  const seed = lot.tx * 131 + lot.ty + 17;

  const plazaY = groundPlaza(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, 0, {
    col: wc(P.paving),
    curb: wc(P.limestone[2]),
    h: 0.008,
  });

  const compound = isCompound(lot);
  const u0 = -hu + MARGIN;
  const u1 = hu - MARGIN;
  const v0 = -hv + MARGIN;
  const v1 = hv - MARGIN - 0.04;
  const mainV1 = v0 + (v1 - v0) * (compound ? 0.36 : 0.44);

  const brick = wc(era <= 3 ? rgb('#9d4c41') : rgb('#b8946e'));
  const trim = wc(era <= 3 ? P.limestone[1] : P.limestone[0]);
  const roofCol = wc(era <= 3 ? SLATE_DEEP : SLATE_ROOF);
  const floors = compound ? (era >= 4 ? 3 : 2) : 2;

  // Main academic building across the rear
  const topY = windowedBlock(
    f,
    u0,
    v0,
    u1,
    mainV1,
    plazaY,
    floors,
    {
      wall: brick,
      trim,
      roof: roofCol,
      bayW: 0.135,
      lit,
      boarded,
      piers: true,
      parapet: false,
      entrance: false,
    },
    seed
  );
  const entryU = u0 + (u1 - u0) * (compound ? 0.56 : 0.62);
  pitchedRoof(f, u0, v0, u1, mainV1, topY, 0.11, roofCol, {
    kind: 'hip',
    overhang: 0.016,
    dormers: compound ? 3 : 2,
    lit: on ? lit : 0,
    seed,
    trim,
    chimney: ridgeChimney(u0, v0, u1, mainV1, wc(BRICK), { kind: 'hip', avoidU: [entryU - 0.12, entryU + 0.12] }),
  });

  // Front entrance portico & central clock cupola
  emitFrontEntry(f, entryU, mainV1, plazaY, 0.052, 0.105, trim, wc(P.door), on);
  const cv = (v0 + mainV1) * 0.5;
  f.box(s, entryU, topY, cv, 0.13, 0.18, 0.13, trim);
  const cupTop = pitchedRoof(f, entryU - 0.068, cv - 0.068, entryU + 0.068, cv + 0.068, topY + 0.18, 0.095, wc(TEAL), {
    kind: 'hip',
    overhang: 0.012,
    trim,
  });
  f.cyl(f.b.m, entryU, cupTop, cv, 0.005, 0.05, P.gold, 5, 0.001);
  clockFace(f, entryU, cv + 0.066, 0, 1, topY + 0.135, 0.032, on);

  // Attached Gymnasium wing (left-front) with barrel vault roof
  const gymU0 = u0 + 0.004;
  const gymU1 = u0 + (u1 - u0) * (compound ? 0.34 : 0.42);
  const gymV0 = mainV1 + 0.006;
  const gymV1 = mainV1 + (v1 - mainV1) * (compound ? 0.48 : 0.68);
  const gymTop = windowedBlock(
    f,
    gymU0,
    gymV0,
    gymU1,
    gymV1,
    plazaY,
    1,
    {
      wall: shade(brick, 0.94),
      trim,
      roof: roofCol,
      bayW: 0.12,
      lit,
      boarded,
      parapet: false,
      entrance: false,
      blind: [2],
      floorH: FLOOR_H * 1.4,
    },
    seed + 9
  );
  f.barrelV(
    s,
    gymU0 - 0.003,
    gymU1 + 0.003,
    gymV0 + 0.002,
    gymV1 - 0.002,
    gymTop,
    Math.min(0.11, (gymU1 - gymU0) * 0.25),
    wc(rgb('#748fa3')),
    8,
    0,
    shade(brick, 0.95)
  );
  // Gymnasium high clerestory light band along front (+v) and flank (-u) walls
  if (on && !boarded) {
    const gyW = gymU1 - gymU0;
    const gyD = gymV1 - gymV0;
    const cwH0 = gymTop - 0.036;
    const cwH1 = gymTop - 0.014;
    if (gyW > 0.14) {
      f.face(f.b.e, (gymU0 + gymU1) * 0.5, gymV1, 0, 1, -gyW * 0.34, gyW * 0.34, cwH0, cwH1, WARM_LAMP, 0.215, 0.002);
    }
    if (gyD > 0.14) {
      f.face(f.b.e, gymU0, (gymV0 + gymV1) * 0.5, -1, 0, -gyD * 0.32, gyD * 0.32, cwH0, cwH1, WARM_LAMP, 0.215, 0.002);
    }
  }

  // Campus courts, running track & sports pitch
  const courtCol = wc(COURT_BLUE);
  const clay = wc(TRACK_CLAY);
  const grass = wc(P.lawn);
  if (compound) {
    const cU0 = gymU1 + 0.065;
    const cU1 = u1 - 0.04;
    const cV0 = mainV1 + 0.08;
    const cV1 = gymV1 - 0.01;
    const courtTop = sportsCourt(f, cU0, cV0, cU1, cV1, plazaY, courtCol);
    if (!boarded) hoop(f, (cU0 + cU1) * 0.5, cV0 + 0.08, courtTop, 1);

    const trV0 = gymV1 + 0.065;
    const trV1 = v1 - 0.015;
    runningTrack(f, u0 + 0.04, trV0, u1 - 0.04, trV1, plazaY, clay, grass);
    detail(f, () => {
      // Field yard markings cleanly above the turf oval
      const cu = (u0 + u1) * 0.5;
      const cvField = (trV0 + trV1) * 0.5;
      for (let i = -2; i <= 2; i++) {
        f.flat(s, cu + i * 0.11 - 0.003, cvField - 0.09, cu + i * 0.11 + 0.003, cvField + 0.09, plazaY + 0.0072, CHALK);
      }
      // Small bleachers beside the track
      const blU0 = Math.max(u0 + 0.08, -0.35);
      const blU1 = Math.min(u1 - 0.08, 0.15);
      if (blU1 - blU0 > 0.18) {
        f.rbox(s, blU0, trV0 - 0.045, blU1, trV0 - 0.01, plazaY, 0.032, trim);
        f.rbox(s, blU0 + 0.01, trV0 - 0.043, blU1 - 0.01, trV0 - 0.025, plazaY + 0.032, 0.024, shade(trim, 0.92));
      }
    });
  } else {
    const cU0 = gymU1 + 0.05;
    const cU1 = u1 - 0.015;
    const cV0 = mainV1 + 0.065;
    const cV1 = v1;
    const courtTop = sportsCourt(f, cU0, cV0, cU1, cV1, plazaY, courtCol);
    if (!boarded) hoop(f, (cU0 + cU1) * 0.5, cV0 + 0.065, courtTop, 1);
    const gV0 = gymV1 + 0.045;
    if (v1 - gV0 > 0.06) {
      f.rbox(s, u0 + 0.02, gV0, gymU1 - 0.01, v1, plazaY, 0.006, grass);
    }
  }

  if (!boarded) {
    flagPole(f, Math.min(u1 - 0.08, entryU + 0.16), mainV1 + 0.04, plazaY, 0.18, civCol);
    lampPost(f, -0.06, hv - 0.05, plazaY, 0.085, on);
    if (compound) {
      f.tree(-hu + 0.09, hv - 0.07, 0.44, r(2));
      f.tree(hu - 0.09, hv - 0.07, 0.42, r(3));
      if (on) {
        detail(f, () => {
          for (const fu of [u0 + 0.1, u1 - 0.1]) {
            f.cyl(f.b.m, fu, plazaY, v1 - 0.03, 0.006, 0.16, P.steelDark, 5);
            f.box(f.b.e, fu, plazaY + 0.16, v1 - 0.03, 0.034, 0.018, 0.018, WARM_LAMP, { e: 2.75 });
          }
        });
      }
    }
    detail(f, () => {
      const rail = wc(P.steelDark);
      propRailing(f, -hu + 0.035, -0.09, hv - 0.026, plazaY, rail);
      propRailing(f, 0.09, hu - 0.035, hv - 0.026, plazaY, rail);
      if (entryU - gymU1 > 0.09) {
        propBikeRack(f, Math.max(gymU1 + 0.055, entryU - 0.14), mainV1 + 0.032, plazaY);
      }
      bench(f, Math.min(u1 - 0.06, entryU + 0.06), mainV1 + 0.036, true, plazaY);
      // Crest beside the door, the team banner, a scoreboard by the pitch and urns at the steps
      wallEmblem(f, entryU, mainV1, 0, 1, 0, plazaY + 0.182, 0.03, 'school', 0.033);
      wallBanner(f, entryU, mainV1, 0, 1, 0.1, plazaY + 0.2, 0.095, wc(civCol), 0.033);
      for (const side of [-1, 1]) urn(f, entryU + side * 0.085, mainV1 + 0.022, plazaY, trim);
      if (!compound) {
        const su = gymU1 - 0.11, sv = v1 - 0.012;
        for (const d of [-0.04, 0.04]) f.box(f.b.m, su + d, plazaY, sv, 0.006, 0.05, 0.006, wc(P.steelDark));
        f.box(s, su, plazaY + 0.05, sv, 0.11, 0.044, 0.008, wc(rgb('#2f4a38')));
        signBoard(f, su, sv + 0.004, 0, 1, -0.048, 0.048, plazaY + 0.058, plazaY + 0.086, wc(rgb('#2f4a38')), CHALK, 5, 0.002);
      }
    });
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
  // Ceremonial campus entrance pillars with stone caps, overhead collegiate archway lintel & gate lanterns
  const gateLit = lit > 0 && !boarded;
  f.box(s, -0.15, 0.008, hv - 0.04, 0.044, 0.12, 0.044, o.trim);
  f.box(s, 0.15, 0.008, hv - 0.04, 0.044, 0.12, 0.044, o.trim);
  f.box(s, -0.15, 0.128, hv - 0.04, 0.056, 0.014, 0.056, shade(o.trim, 1.05));
  f.box(s, 0.15, 0.128, hv - 0.04, 0.056, 0.014, 0.056, shade(o.trim, 1.05));
  // Wrought-iron ceremonial college gateway arch & gilded university crest
  f.box(f.b.m, 0, 0.142, hv - 0.04, 0.34, 0.014, 0.014, P.steelDark);
  f.box(f.b.m, 0, 0.156, hv - 0.04, 0.044, 0.03, 0.016, P.gold);
  if (gateLit) {
    f.box(f.b.e, -0.15, 0.142, hv - 0.04, 0.022, 0.024, 0.022, WARM_LAMP, { e: 0.9 });
    f.box(f.b.e, 0.15, 0.142, hv - 0.04, 0.022, 0.024, 0.022, WARM_LAMP, { e: 0.9 });
  } else {
    f.box(s, -0.15, 0.142, hv - 0.04, 0.022, 0.024, 0.022, shade(o.trim, 0.85));
    f.box(s, 0.15, 0.142, hv - 0.04, 0.022, 0.024, 0.022, shade(o.trim, 0.85));
  }
}

function buildUniversity(lot: Lot): void {
  const { f, hu, hv, era, r, lit, abandoned, damaged } = lot;
  const s = f.b.s;
  const boarded = abandoned || damaged;
  const wc = (c: RGB): RGB => weatherCol(lot, c);
  const seed = lot.tx * 97 + lot.ty;

  lawn(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(P.lawn));
  if (!boarded) {
    detail(f, () => {
      // Campus name stone, student bicycles and a litter bin along the street front
      const y = 0.019;
      for (const side of [-1, 1]) propBikeRack(f, side * 0.25, hv - 0.036, y);
      f.box(s, 0.105, 0.008, hv - 0.034, 0.062, 0.046, 0.016, wc(P.limestone[1]));
      f.face(s, 0.105, hv - 0.026, 0, 1, -0.022, 0.022, 0.026, 0.042, P.gold, 0, 0.0015);
      propBin(f, -0.1, hv - 0.036, y);
    });
  }
  if (era >= 3 && civicVariant(lot, 3, 6) === 2) {
    universityModern(lot);
    return;
  }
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
    roof: wc(SLATE_ROOF),
    bayW: 0.14,
    piers: true,
    lit,
    boarded,
    parapet: false,
  }, seed);

  const wTopL = windowedBlock(f, u0 + 0.004, backV1 + 0.002, u0 + wingW, v1, 0.008, 2, {
    wall: shade(wall, 0.97),
    trim,
    roof: wc(SLATE_ROOF),
    bayW: 0.14,
    lit,
    boarded,
    parapet: false,
    blind: [2],
  }, seed + 13);

  const wTopR = windowedBlock(f, u1 - wingW, backV1 + 0.002, u1 - 0.004, v1, 0.008, 2, {
    wall: shade(wall, 0.97),
    trim,
    roof: wc(SLATE_ROOF),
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
  pitchedRoof(f, u0 + 0.004, backV1 + 0.002, u0 + wingW, v1, wTopL, 0.082, roofCol, {
    kind: 'gable',
    ridgeU: false,
    overhang: 0.012,
    dormers: v1 - backV1 >= 0.44 ? 2 : 0,
    lit: boarded ? 0 : lit,
    seed: seed + 13,
    trim,
    gableWall: shade(wall, 0.97),
  });
  pitchedRoof(f, u1 - wingW, backV1 + 0.002, u1 - 0.004, v1, wTopR, 0.082, roofCol, {
    kind: 'gable',
    ridgeU: false,
    overhang: 0.012,
    dormers: v1 - backV1 >= 0.44 ? 2 : 0,
    lit: boarded ? 0 : lit,
    seed: seed + 29,
    trim,
    gableWall: shade(wall, 0.97),
  });
  // Ornamental copper finials capping the street-facing gables & rear ridge cresting
  f.cyl(f.b.m, u0 + 0.004 + (wingW - 0.004) * 0.5, wTopL + 0.082, v1 - 0.02, 0.005, 0.042, P.gold, 5, 0.001);
  f.cyl(f.b.m, u1 - wingW + (wingW - 0.004) * 0.5, wTopR + 0.082, v1 - 0.02, 0.005, 0.042, P.gold, 5, 0.001);
  detail(f, () => {
    // Limestone corner balustrade urns on both front wing corners
    for (const xu of [u0 + 0.018, u0 + wingW - 0.018, u1 - wingW + 0.018, u1 - 0.018]) {
      f.box(s, xu, wTopL - 0.002, v1 - 0.012, 0.022, 0.02, 0.022, trim);
      f.cyl(s, xu, wTopL + 0.018, v1 - 0.012, 0.011, 0.022, shade(trim, 1.04), 6, 0.006);
    }
    // Decorative brass ridge cresting on rear hall spine
    f.cyl(f.b.m, u0 + 0.03, topY + 0.12, (v0 + backV1) * 0.5, 0.004, 0.036, P.gold, 5, 0.001);
    f.cyl(f.b.m, u1 - 0.03, topY + 0.12, (v0 + backV1) * 0.5, 0.004, 0.036, P.gold, 5, 0.001);
  });

  // Grounded crossing dome rotunda & monumental 4-faced collegiate clock/carillon tower seated solidly at topY on rear hall
  const ridgeV = (v0 + backV1) / 2;
  const domeU = -du * 0.16;
  const domeR = Math.min(0.125, du * 0.15);
  f.rbox(s, domeU - domeR * 1.18, ridgeV - domeR * 1.18, domeU + domeR * 1.18, ridgeV + domeR * 1.18, topY, 0.115, trim);
  f.cyl(s, domeU, topY + 0.115, ridgeV, domeR * 1.06, 0.022, shade(trim, 1.04), 10);
  domeOnDrum(f, domeU, ridgeV, topY + 0.137, domeR, 0.062, trim, wc(P.copper), true, boarded ? 0 : lit);

  const btU = du * 0.22;
  const btHalf = 0.072;
  const btH = 0.34;
  f.box(s, btU, topY, ridgeV, btHalf * 2, btH, btHalf * 2, trim);
  band(f, btU - btHalf, ridgeV - btHalf, btU + btHalf, ridgeV + btHalf, topY + btH * 0.52, 0.016, 0.008, shade(trim, 0.92));
  // Open carillon belfry lantern stage above the clock faces
  const belfryY = topY + btH;
  const belfryH = 0.095;
  const bfHalf = btHalf * 0.78;
  f.box(s, btU, belfryY, ridgeV, btHalf * 2 + 0.016, 0.016, btHalf * 2 + 0.016, shade(trim, 1.04));
  for (const su of [-1, 1]) {
    for (const sv of [-1, 1]) {
      f.box(s, btU + su * bfHalf * 0.8, belfryY + 0.016, ridgeV + sv * bfHalf * 0.8, 0.016, belfryH, 0.016, trim);
    }
  }
  if (lit > 0 && !boarded) {
    f.box(f.b.e, btU, belfryY + 0.022, ridgeV, bfHalf * 1.1, belfryH - 0.014, bfHalf * 1.1, WARM_GLOW, { e: 0.72 });
  } else {
    f.box(s, btU, belfryY + 0.022, ridgeV, bfHalf * 1.1, belfryH - 0.014, bfHalf * 1.1, DARK_RECESS);
  }
  const btRoof = pitchedRoof(f, btU - bfHalf - 0.006, ridgeV - bfHalf - 0.006, btU + bfHalf + 0.006, ridgeV + bfHalf + 0.006, belfryY + 0.016 + belfryH, 0.14, wc(P.copper), {
    kind: 'hip',
    overhang: 0.01,
    trim,
  });
  f.cyl(f.b.m, btU, btRoof, ridgeV, 0.005, 0.075, P.gold, 5, 0.001);
  // Four-faced illuminated collegiate clock/bell tower
  const cfY = topY + btH * 0.74;
  clockFace(f, btU, ridgeV + btHalf + 0.003, 0, 1, cfY, 0.035, lit > 0 && !boarded);
  clockFace(f, btU, ridgeV - btHalf - 0.003, 0, -1, cfY, 0.035, lit > 0 && !boarded);
  clockFace(f, btU + btHalf + 0.003, ridgeV, 1, 0, cfY, 0.035, lit > 0 && !boarded);
  clockFace(f, btU - btHalf - 0.003, ridgeV, -1, 0, cfY, 0.035, lit > 0 && !boarded);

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
    // Warm cloister arcade lantern sconces along inner wings at night
    if (lit > 0 && !boarded && qV1 - qV0 > 0.24) {
      for (const lv2 of [backV1 + (v1 - backV1) * 0.32, backV1 + (v1 - backV1) * 0.7]) {
        f.box(f.b.e, u0 + wingW + 0.018, 0.092, lv2, 0.012, 0.018, 0.012, WARM_LAMP, { e: 0.85 });
        f.box(f.b.e, u1 - wingW - 0.018, 0.092, lv2, 0.012, 0.018, 0.012, WARM_LAMP, { e: 0.85 });
      }
    }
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
      // Formal boxwood hedge borders, seasonal flower strips & brick axial approach walkway from the street gate
      if (qU1 - qU0 >= 0.42) {
        const hedge = wc(rgb('#2c5e31'));
        const bloom = wc(rgb('#b8606c'));
        f.rbox(s, qU0 + 0.02, qV0 + 0.03, qU0 + 0.055, qV1 - 0.07, quadY + 0.002, 0.026, hedge);
        f.rbox(s, qU1 - 0.055, qV0 + 0.03, qU1 - 0.02, qV1 - 0.07, quadY + 0.002, 0.026, hedge);
        detail(f, () => {
          f.rbox(s, qU0 + 0.058, qV0 + 0.05, qU0 + 0.082, qV1 - 0.09, quadY + 0.002, 0.012, bloom);
          f.rbox(s, qU1 - 0.082, qV0 + 0.05, qU1 - 0.058, qV1 - 0.09, quadY + 0.002, 0.012, bloom);
        });
      }
      if (hv - qV1 >= 0.08) {
        pad(f, -0.065, qV1 + 0.003, 0.065, hv - 0.025, wc(rgb('#a45a44')), 0.008, 0.005);
      }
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
  if (!boarded) {
    detail(f, () => {
      propBikeRack(f, -hu + 0.17, hv - 0.04, plazaY);
      propNotice(f, hu - 0.17, hv - 0.04, plazaY, wc(P.copperDark), wc(P.white));
      propBin(f, hu - 0.11, hv - 0.04, plazaY);
    });
  }
  if (era >= 2 && civicVariant(lot, 2, 7) === 1) {
    libraryAlt(lot, plazaY, u0, v0, u1, v1);
    return;
  }

  if (era >= 4) {
    // Modern Science Academy & Planetarium: faceted aluminum observatory dome, open telescope slit, celestial ring & armillary plaza
    const wall = wc(P.modern[0]);
    const trim = wc(P.limestone[2]);
    const on = lit > 0 && !boarded;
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
    // Stepped octagonal planetarium plinth + pure-hue celestial equatorial accent band (`3.28`)
    f.cyl(s, 0, topY, cv, dr * 1.18, 0.026, trim, 10);
    f.cyl(s, 0, topY + 0.026, cv, dr * 1.04, 0.068, wall, 12);
    if (on) {
      f.cyl(f.b.e, 0, topY + 0.076, cv, dr * 1.07, 0.013, rgb('#5cb4e8'), 12, dr * 1.07, undefined, 3.28);
    }
    const domeY = topY + 0.094;
    // Unlit moonlit brushed-aluminum observatory dome sliced by a true spherical meridian shutter & warm interior lab glow (`2.42`)
    f.dome(s, 0, domeY, cv, dr, boarded ? rgb('#485058') : wc(rgb('#d5dfe4')), 14, 5, 0.96);
    const slitPt = (u: number, p: number, rr: number): V3 => [u, domeY + Math.sin(p) * rr * 0.96, cv + Math.cos(p) * rr];
    const slitSegs = 8;
    const pMin = 0.08, pMax = Math.PI * 0.64;
    for (let k = 0; k < slitSegs; k++) {
      const p0 = pMin + (k / slitSegs) * (pMax - pMin);
      const p1 = pMin + ((k + 1) / slitSegs) * (pMax - pMin);
      const isOpen = (p0 + p1) * 0.5 < 0.98;
      const slitBat = isOpen && on ? f.b.e : s;
      const slitCol = isOpen ? (on ? rgb('#ffdca0') : rgb('#1a222b')) : P.steelDark;
      const slitE = isOpen && on ? 2.42 : 0;
      const rSlit = dr + 0.005;
      f.quad(slitBat, slitPt(-0.022, p0, rSlit), slitPt(0.022, p0, rSlit), slitPt(0.022, p1, rSlit), slitPt(-0.022, p1, rSlit), slitCol, slitE);
      // Twin raised shutter arch rails hugging the hemisphere
      const rRail = dr + 0.009;
      for (const sgn of [-1, 1]) {
        const ra = sgn < 0 ? -0.031 : 0.022;
        const rb = sgn < 0 ? -0.022 : 0.031;
        f.quad(m, slitPt(ra, p0, rRail), slitPt(rb, p0, rRail), slitPt(rb, p1, rRail), slitPt(ra, p1, rRail), P.steelDark);
      }
    }
    // Cantilevered glass planetarium entrance marquee cleanly above `emitFrontEntry` (`plazaY + 0.130`) + warm fascia edge (`2.58`)
    f.rbox(s, -0.1, v1 + 0.002, 0.1, v1 + 0.052, plazaY + 0.13, 0.012, P.steelDark, { top: trim });
    if (on) {
      f.face(f.b.e, 0, v1 + 0.052, 0, 1, -0.092, 0.092, plazaY + 0.132, plazaY + 0.14, rgb('#fff4dc'), 2.58, 0.002);
    }
    emitFrontEntry(f, 0, v1, plazaY, 0.048, 0.086, trim, wc(P.door));
    detail(f, () => {
      // Upward-angled (~38°) brass astronomical refractor telescope emerging cleanly out of the open meridian slit
      const tP0: V3 = [0, domeY + dr * 0.42, cv + dr * 0.48];
      const tP1: V3 = [0, domeY + dr * 0.88, cv + dr * 1.04];
      const tCol = wc(P.gold);
      const tR0 = 0.015, tR1 = 0.012;
      const dx = tP1[1] - tP0[1], dz = tP1[2] - tP0[2];
      const tLen = Math.hypot(dx, dz) || 1;
      const ny = -dz / tLen, nz = dx / tLen;
      for (let i = 0; i < 6; i++) {
        const a0 = (i / 6) * Math.PI * 2, a1 = ((i + 1) / 6) * Math.PI * 2;
        const q = (p: V3, rRad: number, a: number): V3 => [
          p[0] + Math.cos(a) * rRad,
          p[1] + Math.sin(a) * ny * rRad,
          p[2] + Math.sin(a) * nz * rRad,
        ];
        f.quad(m, q(tP0, tR0, a0), q(tP0, tR0, a1), q(tP1, tR1, a1), q(tP1, tR1, a0), tCol);
        f.tri(m, tP1, q(tP1, tR1, a0), q(tP1, tR1, a1), shade(tCol, 0.85));
      }
      if (!boarded && hu >= 0.48) {
        const au = -hu + 0.1, av = hv - 0.09;
        f.box(s, au, plazaY, av, 0.036, 0.036, 0.036, trim);
        f.cyl(m, au, plazaY + 0.036, av, 0.022, 0.006, wc(P.gold), 8);
        f.cyl(m, au, plazaY + 0.042, av, 0.005, 0.032, wc(P.gold), 6);
      }
    });
    return;
  }

  // Classical Observatory / Lyceum: stepped stone pedestal, ribbed teal observatory dome with telescope shutter & 4-column portico
  const wall = wc(P.limestone[2]);
  const trim = wc(P.limestone[3]);
  const on = lit > 0 && !boarded;
  const topY = windowedBlock(f, u0, v0, u1, v1 - 0.04, plazaY, 2, {
    wall,
    trim,
    roof: wc(SLATE_ROOF),
    piers: true,
    lit,
    boarded,
  }, seed);
  const cv = (v0 + v1 - 0.04) / 2;
  const dr = Math.min(0.2, (u1 - u0) * 0.28, (v1 - 0.04 - v0) * 0.3);
  f.rbox(s, -dr * 1.15, cv - dr * 1.15, dr * 1.15, cv + dr * 1.15, topY, 0.044, trim);
  const dTop = domeOnDrum(f, 0, cv, topY + 0.044, dr, 0.08, wall, wc(TEAL), true, boarded ? 0 : lit);
  if (on) {
    f.cyl(f.b.e, 0, dTop - 0.126, cv, dr * 0.24, 0.034, WARM_LAMP, 8, dr * 0.24, undefined, 2.72);
  }
  const portHalf = Math.min(0.16, (u1 - u0) * 0.26);
  portico(f, -portHalf, portHalf, v1 + 0.02, 0.06, plazaY, FLOOR_H * 1.35, 4, trim, true, wc(P.copper));
  if (!boarded) {
    f.tree(-hu + 0.08, hv - 0.08, 0.44, r(4));
    detail(f, () => {
      // Gilded pediment medallion + brass observatory shutter track + scholarly banners & garden hedge
      f.cyl(m, 0, plazaY + FLOOR_H * 1.35 + 0.042, v1 + 0.026, 0.015, 0.008, wc(P.gold), 8);
      propBanners(f, portHalf + 0.07, v1 - 0.04, plazaY + 0.07, wc(rgb('#2f4f7a')));
      f.box(s, hu - 0.12, plazaY, hv - 0.06, 0.07, 0.02, 0.036, wc(P.hedge));
    });
  }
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

  const u0 = -hu + MARGIN, u1 = hu - MARGIN, v0 = -hv + MARGIN, v1 = fireHallFront(lot);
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
    parapet: false,
    blind: [1],
  }, seed);

  // One red engine-house gable per bay, each facing the street
  const compound = isCompound(lot);
  const bayN = compound ? 3 : 2;
  const midU = (u0 + mainU1) / 2;
  const bayW = (mainU1 - u0) / bayN;
  const bayHW = Math.min(0.12, bayW * 0.34);
  const bays: number[] = [];
  for (let i = 0; i < bayN; i++) {
    const a = u0 + bayW * i;
    bays.push(a + bayW / 2);
    pitchedRoof(f, a + 0.012, v0 + 0.006, a + bayW - 0.012, v1, topY, 0.13, wc(rgb('#a5503a')), {
      kind: 'gable', ridgeU: false, overhang: 0.012, trim: white, gableWall: brick,
    });
  }

  // Protruding garage bay portals + gold firehouse crest & flashing red emergency sconces
  for (const gu of bays) {
    f.rbox(s, gu - bayHW - 0.014, v1 - 0.002, gu + bayHW + 0.014, v1 + 0.016, 0.008, 0.155, white);
    archFace(f, s, gu, v1 + 0.016, 0, 1, 0, bayHW, 0.008, 0.15, wc(P.red), 0, 0.003);
    f.face(s, gu, v1 + 0.016, 0, 1, -bayHW * 0.78, bayHW * 0.78, 0.042, 0.048, shade(P.red, 0.72), 0, 0.005);
    f.face(s, gu, v1 + 0.016, 0, 1, -bayHW * 0.78, bayHW * 0.78, 0.075, 0.081, shade(P.red, 0.72), 0, 0.005);
  }
  detail(f, () => {
    // Gilded firehouse shield medallion & twin red bay emergency lamps
    f.box(m, midU, 0.172, v1 + 0.014, 0.032, 0.032, 0.01, P.gold);
    for (const lu of [bays[0] - bayHW - 0.008, bays[bayN - 1] + bayHW + 0.008]) {
      f.box(lit > 0 && !boarded ? f.b.e : s, lu, 0.135, v1 + 0.018, 0.014, 0.018, 0.014, lit > 0 && !boarded ? BEACON : P.steelDark, lit > 0 && !boarded ? { e: 1 } : {});
    }
  });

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

  fireApron(lot, bays, bayHW, v1);
  drillYard(lot, (mainU1 + u1) / 2 + 0.008, tV1 + 0.012);
  detail(f, () => {
    // Flame shields in the engine-house gables, lanterns between the doors and the turnout bell on the apron
    for (const gu of bays) wallEmblem(f, gu, v1, 0, 1, 0, topY + 0.042, 0.026, 'fire', 0.015);
    if (!boarded) {
      wallLantern(f, midU, v1, 0, 1, 0, 0.11, lit > 0);
      fireBell(f, midU, v1 + 0.038, 0.011);
    }
    // Climbing ladder and drying hoses on the tower face
    propLadder(f, tCU, tV1, 0, 1, 0.012, tTop - 0.01, P.steelDark, 0.009);
    for (const du of [-0.04, 0.036]) f.face(s, tCU + du, tV1, 0, 1, -0.006, 0.006, tTop - 0.19, tTop - 0.03, wc(P.stucco[2]), 0, 0.011);
    if (boarded) return;
    propHydrant(f, u0 + 0.022, hv - 0.045, 0.008);
    flagPole(f, u0 + 0.075, hv - 0.04, 0.008, 0.17, lot.civCol);
  });
  if (!boarded) lampPost(f, u1 - 0.04, hv - 0.05, 0.008, 0.085, lit > 0);
}

/**
 * The side yard of a fire station, in front of the hose tower: hose reel and coiled hoses, training cones and a
 * timber ladder on trestles, so the building reads as a working brigade from any zoom the props show at.
 */
function drillYard(lot: Lot, uc: number, vBack: number): void {
  const { f, hv, abandoned, damaged } = lot;
  if (abandoned || damaged) return;
  const wc = (c: RGB): RGB => weatherCol(lot, c);
  const depth = hv - 0.09 - vBack;
  if (depth < 0.2) return;
  detail(f, () => {
    hoseReel(f, uc, vBack + 0.045, 0.008);
    hoseCoil(f, uc - 0.028, vBack + 0.11, 0.008);
    // practice ladder on two trestles
    const lv = vBack + depth * 0.62;
    for (const d of [-0.05, 0.05]) f.box(f.b.s, uc, 0.01, lv + d, 0.062, 0.022, 0.008, wc(P.wood));
    for (const d of [-0.022, 0.022]) f.box(f.b.m, uc + d, 0.032, lv, 0.006, 0.007, 0.15, wc(CIV.fireRed));
    for (let k = -2; k <= 2; k++) f.box(f.b.m, uc, 0.034, lv + k * 0.03, 0.038, 0.004, 0.004, P.steel);
    emblemSign(f, uc, hv - 0.075, 0.008, 'fire', 0.024);
    for (const d of [-0.04, 0.04]) f.cyl(f.b.s, uc + d, 0.01, hv - 0.125, 0.009, 0.026, wc(rgb('#e8702a')), 5, 0.001);
  });
}

/** Front wall of a fire station: on a compound lot the engine hall steps back to leave a drill yard. */
function fireHallFront(lot: Lot): number {
  return isCompound(lot) ? -lot.hv + MARGIN + (lot.hv - MARGIN) * 2 * 0.56 : lot.hv - MARGIN - 0.1;
}

/** Engines waiting on their bays with yellow lane lines; compound lots add a hatched keep-clear drill yard. */
function fireApron(lot: Lot, bays: number[], bayHW: number, v1: number): void {
  const { f, hu, hv, abandoned, damaged } = lot;
  // a single-tile station has no drill yard, so a concrete apron with a keep-clear edge marks the engine bays
  const compound = isCompound(lot);
  const ground = compound ? 0.008 : 0.0105;
  if (!compound) {
    const a = bays[0] - bayHW - 0.016, b = bays[bays.length - 1] + bayHW + 0.016;
    f.flat(f.b.s, a, v1 + 0.018, b, hv - 0.025, ground, weatherCol(lot, P.concrete[1]));
    const n = Math.max(4, Math.round((b - a) / 0.07));
    const step = (b - a) / n;
    for (let i = 0; i < n; i += 2) f.flat(f.b.s, a + i * step, hv - 0.047, a + (i + 1) * step, hv - 0.028, ground + 0.0015, ROAD_YELLOW);
  }
  if (abandoned || damaged) return;
  fireEngine(f, bays[0], v1 + 0.082, 0.008);
  if (bays.length > 1) fireEngine(f, bays[bays.length - 1], v1 + 0.082, 0.008);
  detail(f, () => {
    const end = compound ? v1 + 0.15 : hv - 0.052;
    for (const gu of bays) {
      for (const edge of [-1, 1]) propLine(f, gu + edge * bayHW - 0.003, v1 + 0.022, gu + edge * bayHW + 0.003, end, ground, ROAD_YELLOW);
    }
  });
  if (!compound) return;
  const y0 = v1 + 0.26, y1 = hv - 0.12;
  paintedRect(f, -hu + 0.16, y0, hu - 0.16, y1, 0.0095, 0.022, ROAD_YELLOW);
  const span = hu * 2 - 0.4, step = span / 6;
  for (let i = 0; i < 6; i++) {
    const a = -hu + 0.2 + step * i;
    f.quad(f.b.s, [a, 0.0095, y1 - 0.04], [a + 0.05, 0.0095, y1 - 0.04], [a + 0.15, 0.0095, y0 + 0.04], [a + 0.1, 0.0095, y0 + 0.04], ROAD_YELLOW);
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

  const u0 = -hu + MARGIN, u1 = hu - MARGIN, v0 = -hv + MARGIN;
  // a compound station leaves the street half of the lot to the patrol-car park
  const v1 = isCompound(lot) && era >= 3 ? v0 + (hv - MARGIN) * 2 * 0.56 : hv - MARGIN - 0.09;
  const stone = wc(LIME_LO);
  const ltrim = wc(LIME_HI);

  if (era <= 2) {
    // Fortified magistrate watchhouse with slate pitched roof
    const topY = windowedBlock(f, u0, v0, u1, v1, plazaY, 2, {
      wall: stone,
      trim: wc(P.timber),
      roof: wc(SLATE_DEEP),
      bayW: 0.15,
      lit,
      boarded,
      parapet: false,
    }, seed);
    pitchedRoof(f, u0, v0, u1, v1, topY, 0.1, wc(SLATE_DEEP), {
      kind: 'hip',
      overhang: 0.016,
      trim: ltrim,
      chimney: ridgeChimney(u0, v0, u1, v1, wc(P.limestone[3]), { kind: 'hip' }),
    });
    policeGable(f, v1 + 0.019, topY, stone, wc(POLICE_BLUE));
    emitFrontEntry(f, 0, v1, plazaY, 0.046, 0.095, ltrim, wc(P.door));
    // blue watch banners either side of the door
    propBanners(f, 0.095, v1, plazaY + 0.085, wc(POLICE_BLUE));
    if (!boarded) {
      flagPole(f, u0 + 0.025, v1 + 0.045, plazaY, 0.19, lot.civCol);
      brazier(f, -0.13, v1 + 0.05, plazaY, 0.85, lit > 0);
      brazier(f, 0.13, v1 + 0.05, plazaY, 0.85, lit > 0);
      detail(f, () => {
        // Crest over the door, watch lanterns, a roof bell-turret and two chimneys on the big slate hip
        wallEmblem(f, 0, v1, 0, 1, 0, plazaY + 0.168, 0.028, 'police', 0.022);
        for (const du of [-0.066, 0.066]) wallLantern(f, du, v1, 0, 1, 0, plazaY + 0.07, lit > 0, rgb('#8fb8ff'));
        roofLantern(f, 0, (v0 + v1) / 2, topY + 0.065, 0.034, stone, wc(TEAL), 0.035);
        chimneyPot(f, u0 + 0.14, v0 + 0.16, topY + 0.02, 0.085, wc(BRICK), ltrim);
        emblemSign(f, u1 - 0.075, hv - 0.062, plazaY, 'police', 0.022);
        barrels(f, u0 + 0.06, v1 + 0.04, plazaY, 2, wc(P.wood));
        // Wanted board, pillory and a hitching rail in front of the watchhouse
        propNotice(f, -0.27, v1 + 0.05, plazaY, wc(P.wood), wc(P.stucco[0]));
        const pu = 0.27, pv = v1 + 0.055;
        for (const du of [-0.026, 0.026]) f.box(s, pu + du, plazaY, pv, 0.01, 0.05, 0.01, wc(P.timber));
        f.box(s, pu, plazaY + 0.032, pv, 0.07, 0.022, 0.006, wc(P.wood));
        for (const du of [-0.016, 0, 0.016]) f.face(s, pu + du, pv + 0.003, 0, 1, -0.004, 0.004, plazaY + 0.039, plazaY + 0.047, TYRE_DARK, 0, 0.0015);
        for (const side of [-1, 1]) propRailing(f, side < 0 ? -0.36 : 0.2, side < 0 ? -0.2 : 0.36, hv - 0.028, plazaY, wc(P.timber));
      });
    }
    return;
  }

  if (era >= 3 && civicVariant(lot, 2, 3) === 1) {
    policeTurret(lot, plazaY, u0, v0, u1, v1);
    return;
  }

  const slateNavy = wc(SLATE_DEEP);
  const topY = windowedBlock(f, u0, v0, u1, v1, plazaY, 2, {
    wall: stone,
    trim: ltrim,
    roof: wc(rgb('#6f8296')),
    bayW: 0.16,
    piers: true,
    lit,
    boarded,
    clutter: false,
  }, seed);
  chequerBand(f, u0, v0, u1, v1, topY - 0.036, 0.03);

  const top2 = windowedBlock(f, u0 + 0.1, v0 + 0.08, u1 - 0.1, v1 - 0.08, topY, 1, {
    wall: shade(stone, 0.96),
    trim: ltrim,
    roof: wc(rgb('#7b8ea1')),
    lit,
    boarded,
    clutter: false,
  }, lot.tx * 113 + lot.ty);
  // Blue roof deck carrying the badge star
  const deck = wc(POLICE_BLUE);
  f.rbox(s, u0 + 0.135, v0 + 0.115, u1 - 0.135, v1 - 0.115, top2, 0.01, shade(deck, 0.8), { top: deck });
  roofStar(f, 0, (v0 + v1) / 2, top2 + 0.0115, Math.min(u1 - u0 - 0.34, v1 - v0 - 0.3) * 0.44);

  // Grounded slate-navy entrance portico canopy + arched entry + pillars
  emitFrontEntry(f, 0, v1, plazaY, 0.046, 0.095, ltrim, wc(P.door));
  const canHalf = Math.min(0.14, (u1 - u0) * 0.24);
  const canY = plazaY + FLOOR_H * 1.1;
  f.rbox(s, -canHalf, v1 - 0.002, canHalf, v1 + 0.058, canY, 0.018, slateNavy);
  for (const cu of [-canHalf + 0.018, canHalf - 0.018]) {
    f.cyl(m, cu, plazaY, v1 + 0.044, 0.008, canY - plazaY, P.steel, 6);
  }

  // Grounded radio mast (back corner, clear of the badge) + precinct beacon, entrance globes & communications dish
  const mastH = 0.18;
  const mu = u0 + 0.16, mv = v0 + 0.14;
  f.cyl(m, mu, top2, mv, 0.01, mastH, P.steel, 6);
  const beaconCol = lit > 0 && !boarded ? rgb('#7c9fbd') : P.steelDark;
  f.box(lit > 0 && !boarded ? f.b.e : s, mu, top2 + mastH, mv, 0.026, 0.022, 0.026, beaconCol, lit > 0 && !boarded ? { e: 1 } : {});
  detail(f, () => {
    // Classic twin precinct entrance globe pedestals flanking the canopy steps
    for (const side of [-1, 1]) {
      const gu = side * (canHalf + 0.018);
      f.box(s, gu, plazaY, v1 + 0.052, 0.022, 0.052, 0.022, ltrim);
      f.box(lit > 0 && !boarded ? f.b.e : s, gu, plazaY + 0.052, v1 + 0.052, 0.018, 0.018, 0.018, beaconCol, lit > 0 && !boarded ? { e: 0.92 } : {});
    }
    // Roof communications microwave dish on the upper radio mast
    f.cyl(m, mu + 0.018, top2 + mastH * 0.56, mv, 0.022, 0.008, P.white, 8);
    // Police crest on a blue board standing on the entrance canopy, and the station shield by the kerb
    f.box(s, 0, canY + 0.018, v1 + 0.04, canHalf * 1.5, 0.038, 0.008, wc(POLICE_BLUE));
    signBoard(f, 0, v1 + 0.044, 0, 1, -canHalf * 0.72, canHalf * 0.28, canY + 0.024, canY + 0.05, wc(POLICE_BLUE), P.white, 6, 0.002);
    wallEmblem(f, 0, v1 + 0.044, 0, 1, canHalf * 0.5, canY + 0.038, 0.023, 'police', 0.004);
    // Roof plant on the upper storey's lower leads
    for (const du of [-1, 1]) f.box(s, du * (u1 - 0.05), topY + 0.002, v0 + 0.07, 0.05, 0.028, 0.05, wc(P.steel), { top: wc(P.steelDark) });
  });

  if (!boarded) {
    policeCar(f, u1 - 0.09, v1 + 0.06, plazaY, true, lit > 0);
    policeBays(lot, plazaY, v1, [u0 + 0.13, u1 - 0.09]);
    lampPost(f, -canHalf - 0.04, v1 + 0.05, plazaY, 0.085, lit > 0);
    detail(f, () => {
      policeYard(lot, plazaY, u0, u1, v1);
      // Striped lift barrier in front of the patrol bay
      const bv = hv - 0.026, b0 = canHalf + 0.07;
      f.box(s, b0, plazaY, bv, 0.014, 0.034, 0.014, wc(P.steelDark));
      const len = u1 - b0 - 0.012;
      f.box(s, b0 + 0.007 + len / 2, plazaY + 0.03, bv, len, 0.008, 0.006, P.white);
      for (let i = 0; i < 3; i++) f.face(s, b0 + 0.03 + (len * i) / 3, bv + 0.003, 0, 1, -0.012, 0.012, plazaY + 0.03, plazaY + 0.038, P.red, 0, 0.0015);
    });
  }
}

/** Second patrol car, marked bays, bicycle rack and flag shared by both modern police stations. */
function policeYard(lot: Lot, plazaY: number, u0: number, u1: number, v1: number): void {
  const { f, hv, lit } = lot;
  const carV = v1 + 0.06;
  policeCar(f, u0 + 0.13, carV, plazaY, true, lit > 0);
  for (const cu of [u0 + 0.13, u1 - 0.09]) propLine(f, cu - 0.062, carV - 0.03, cu - 0.056, carV + 0.034, plazaY, CHALK);
  propBikeRack(f, -0.225, v1 + 0.032, plazaY);
  flagPole(f, -0.2, hv - 0.032, plazaY, 0.17, lot.civCol);
}

/**
 * Marked patrol bays. A single-tile station paints a blue bay under each of its two cars (`cars` = their u);
 * a compound station gets a tarmac car park with a row of patrol cars in white bays.
 */
function policeBays(lot: Lot, plazaY: number, v1: number, cars: number[]): void {
  const { f, hu, hv, lit } = lot;
  if (!isCompound(lot)) {
    for (const cu of cars) f.flat(f.b.s, cu - 0.054, v1 + 0.026, cu + 0.054, v1 + 0.096, plazaY + 0.0015, weatherCol(lot, POLICE_BLUE));
    return;
  }
  const pv0 = v1 + 0.2, pv1 = hv - 0.08;
  f.rbox(f.b.s, -hu + 0.1, pv0, hu - 0.1, pv1, plazaY, 0.004, weatherCol(lot, P.asphalt));
  const y = plazaY + 0.004;
  const step = (hu * 2 - 0.3) / 6;
  for (let i = 0; i <= 6; i++) {
    const lu = -hu + 0.15 + step * i;
    f.flat(f.b.s, lu - 0.006, pv0 + 0.08, lu + 0.006, pv1 - 0.08, y + 0.0015, CHALK);
  }
  for (const i of [0, 1, 3, 5]) policeCar(f, -hu + 0.15 + step * (i + 0.5), (pv0 + pv1) / 2, y, false, lit > 0);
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
    detail(f, () => {
      propSignal(f, 0.34, 0.34, 0.01);
      propStripes(f, 0.34, 0.28, 0, 1, -0.045, 0.045, 0.06, 0.085);
    });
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
  detail(f, () => {
    // Ground-level portal only (the viaduct version returns above): signal, warning stripes and cabinet door
    propSignal(f, -0.16, hv - 0.1, 0.01);
    for (const side of [-1, 1]) propStripes(f, side * 0.25, hv - 0.07, 0, 1, -0.03, 0.03, 0.112, 0.138);
    f.face(s, 0.3, -0.07, 0, 1, -0.03, 0.03, 0.2, 0.25, ROAD_YELLOW, 0, 0.002);
  });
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

  // Twin backlit sky-crystal barrel skylight vaults (soft translucent `2.11` interior glow + non-emissive dark steel end lunettes!)
  const midU = (u0 + u1) / 2;
  const on = lit > 0 && !boarded;
  const vaultCol = boarded ? rgb('#363e46') : rgb('#a8c8d4');
  for (const [vu0, vu1] of [[u0, midU - 0.01], [midU + 0.01, u1]]) {
    f.barrelV(on ? f.b.e : s, vu0, vu1, v0 + 0.012, v1 - 0.012, 0.008 + h, 0.09, vaultCol, 10, on ? 2.11 : 0);
    // Non-emissive solid iron end lunettes at v0 & v1 + intermediate structural ribs
    f.barrelV(m, vu0 - 0.002, vu1 + 0.002, v0, v0 + 0.012, 0.008 + h + 0.002, 0.092, P.steelDark, 10, 0, wc(P.steelDark));
    f.barrelV(m, vu0 - 0.002, vu1 + 0.002, v1 - 0.012, v1, 0.008 + h + 0.002, 0.092, P.steelDark, 10, 0, wc(P.steelDark));
    for (const frac of [0.33, 0.67]) {
      const rv = v0 + frac * (v1 - v0);
      f.barrelV(m, vu0 - 0.002, vu1 + 0.002, rv - 0.007, rv + 0.007, 0.008 + h + 0.002, 0.092, P.steelDark, 10);
    }
    // Arched limestone bay portals + recessed roll-up doors + steel canopy awning + warm bay soffit lights
    const cu = (vu0 + vu1) / 2;
    const hw = Math.min(0.11, (vu1 - vu0) * 0.34);
    archFace(f, s, cu, v1, 0, 1, 0, hw + 0.015, 0.008, 0.155, stone, 0, 0.004);
    archFace(f, s, cu, v1, 0, 1, 0, hw, 0.008, 0.14, P.steelDark, 0, 0.007);
    awning(f, 0, vu0 + 0.02, vu1 - 0.02, v1, 0.165, 0.055, wc(SLATE_DEEP), 0.02);
    if (on) f.box(f.b.e, cu, 0.155, v1 + 0.024, hw * 1.2, 0.007, 0.012, WARM_LAMP, { e: 2.62 });
  }

  // Forecourt passenger island + glazed shelter (non-emissive top + warm under-canopy light) + departure totem + transit coach
  const islV0 = hv - 0.11, islV1 = hv - 0.03;
  pad(f, u0, islV0, 0.02, islV1, wc(P.paving), 0.008, 0.008);
  f.box(m, u0 + 0.06, 0.016, (islV0 + islV1) / 2, 0.008, 0.065, 0.008, P.steelDark);
  f.box(m, u0 + 0.18, 0.016, (islV0 + islV1) / 2, 0.008, 0.065, 0.008, P.steelDark);
  f.rbox(s, u0 + 0.04, islV0 + 0.01, u0 + 0.2, islV1 - 0.01, 0.081, 0.008, wc(P.steelDark), { top: wc(rgb('#9ab4c0')) });
  if (on) f.rbox(f.b.e, u0 + 0.055, islV0 + 0.02, u0 + 0.185, islV1 - 0.02, 0.076, 0.004, rgb('#ffe6a8'), { e: 2.48 });
  if (!boarded) {
    bench(f, u0 + 0.12, (islV0 + islV1) / 2, true, 0.016);
    lampPost(f, -0.02, (islV0 + islV1) / 2, 0.016, 0.085, lit > 0);
    // Steady illuminated bus departure schedule totem (`2.68`) & painted bay lane markings
    detail(f, () => {
      f.box(m, u0 + 0.21, 0.016, (islV0 + islV1) / 2, 0.014, 0.072, 0.024, P.steelDark);
      if (on) f.box(f.b.e, u0 + 0.218, 0.046, (islV0 + islV1) / 2, 0.005, 0.032, 0.018, WARM_LAMP, { e: 2.68 });
      f.flat(s, 0.08, v1 + 0.02, 0.1, hv - 0.03, 0.01, rgb('#e2b23a'));
    });
    // Detailed parked transit coach (roof HVAC pod, illuminated amber destination sign, windshield & wheels)
    f.box(m, u1 - 0.11, 0.014, hv - 0.075, 0.14, 0.036, 0.044, civCol, { top: P.white });
    f.box(f.b.g, u1 - 0.11, 0.034, hv - 0.075, 0.118, 0.012, 0.046, WIN_DAY);
    detail(f, () => {
      f.box(s, u1 - 0.11, 0.05, hv - 0.075, 0.055, 0.008, 0.03, wc(P.hvac));
      if (on) f.box(f.b.e, u1 - 0.181, 0.04, hv - 0.075, 0.004, 0.008, 0.028, rgb('#ffd87a'), { e: 2.66 });
    });
  }
  emitElevatedSkybridgeStubs(lot, { includeElRail: true, baseY: 0.008, towerAlign: 'pos' });
  detail(f, () => {
    // Route sign between the bay doors, diesel pump with guard posts, and wheels on the waiting coach
    f.face(s, midU, v1, 0, 1, -0.022, 0.022, 0.07, 0.125, civCol, 0, 0.012);
    f.face(s, midU, v1, 0, 1, -0.015, 0.015, 0.09, 0.104, P.white, 0, 0.015);
    if (boarded) return;
    propWheels(f, u1 - 0.11, hv - 0.075, 0.008, 0.042, 0.021);
    f.box(s, 0.17, 0.008, hv - 0.058, 0.024, 0.052, 0.018, P.red, { top: P.white });
    f.face(s, 0.17, hv - 0.049, 0, 1, -0.007, 0.007, 0.036, 0.052, WIN_DAY, 0, 0.0015);
    propBollards(f, [[0.14, hv - 0.05], [0.2, hv - 0.05]], 0.008, wc(P.steelDark));
    propBin(f, u0 + 0.025, hv - 0.07, 0.016);
  });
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

  // Open recessed portal pit with warm backlit underground mezzanine glow (`2.42`) + 4 descending granite stair treads
  const on = lit > 0 && !boarded;
  const stepStartV = pitV0 + (pitV1 - pitV0) * 0.38;
  f.rbox(s, -swU, pitV0, swU, stepStartV, 0.006, 0.006, DARK_RECESS);
  f.rbox(s, -swU, pitV0, swU, pitV0 + 0.05, 0.012, deckY + 0.04, DARK_RECESS);
  if (on) {
    // Warm underground concourse light spilling up through the open crystal arch
    f.face(f.b.e, 0, pitV0 + 0.05, 0, 1, -swU * 0.72, swU * 0.72, 0.014, deckY + 0.038, rgb('#ffdca0'), 2.48, 0.003);
  }
  const stepSpan = (pitV1 - stepStartV) / 4;
  for (let i = 0; i < 4; i++) {
    const vA = stepStartV + i * stepSpan;
    const vB = Math.min(pitV1, vA + stepSpan);
    const stepTop = 0.008 + (i + 1) * ((deckY - 0.01) / 4);
    f.rbox(s, -swU, vA, swU, vB, 0.006, stepTop - 0.006, shade(lime, 0.85 + i * 0.04));
  }

  // 6 grounded Art Nouveau verdigris-iron colonnettes supporting open-front crystal barrel canopy (soft `2.11` glow!)
  const canY = deckY + 0.095;
  const canRise = hu >= 0.9 ? 0.145 : 0.112;
  const ribVs = [balBackV + 0.02, (balBackV + pitV1) * 0.5, pitV1 - 0.005];
  ribVs.forEach((pv, idx) => {
    for (const pu of [-swU - 0.015, swU + 0.015]) {
      f.cyl(m, pu, deckY, pv, 0.009, canY - deckY, iron, 6);
    }
    // Non-emissive solid iron lunette only on the back arch (idx === 0); front portal stays genuinely OPEN!
    f.barrelV(m, -swU - 0.025, swU + 0.025, pv - 0.008, pv + 0.008, canY, canRise + 0.003, iron, 10, 0, idx === 0 ? iron : undefined);
  });
  f.barrelV(
    on ? f.b.e : s,
    -swU - 0.02,
    swU + 0.02,
    balBackV + 0.029,
    pitV1 - 0.002,
    canY,
    canRise,
    boarded ? rgb('#363e46') : rgb('#9ec9c3'),
    10,
    on ? 2.11 : 0
  );
  // Ornate Art-Nouveau wrought-iron entrance arch finial cresting crowning the front portal
  f.cyl(m, 0, canY + canRise + 0.002, pitV1 - 0.005, 0.008, 0.036, wc(P.gold), 6, 0.002);

  // Grounded 'M' transit totem pylon (steady warm illuminated cream-brass sign `2.68`, zero 7Hz neon flicker!)
  const pU = hu - 0.12, pV = hv - 0.11;
  f.cyl(m, pU, deckY, pV, 0.018, 0.25, P.steelDark, 8);
  f.box(m, pU, deckY + 0.25, pV, 0.088, 0.088, 0.028, iron);
  f.box(
    on ? f.b.e : s,
    pU,
    deckY + 0.26,
    pV,
    0.068,
    0.066,
    0.032,
    on ? CREAM_SIGN : rgb('#5c646c'),
    on ? { e: 2.68 } : {}
  );

  // Art Nouveau steady warm portal globe lamps (`2.75`) + compact glass ticket kiosk & corner hedge planters
  detail(f, () => {
    const globeCol = on ? WARM_LAMP : wc(rgb('#5c646c'));
    for (const side of [-1, 1]) {
      const gu = side * (swU + 0.016);
      f.cyl(m, gu, deckY + 0.065, pitV1 + 0.006, 0.006, 0.042, iron, 5);
      f.box(on ? f.b.e : s, gu, deckY + 0.107, pitV1 + 0.006, 0.022, 0.022, 0.022, globeCol, on ? { e: 2.75 } : {});
    }
    if (!boarded) {
      // Compact Art-Nouveau fare-card ticket kiosk tucked on left plaza flank
      const ku = -hu + 0.11, kv = -0.02;
      if (ku + 0.04 < -swU - 0.04) {
        f.box(s, ku, deckY, kv, 0.055, 0.072, 0.075, iron, { top: wc(P.copper) });
        if (on) f.box(f.b.e, ku + 0.029, deckY + 0.034, kv, 0.004, 0.024, 0.036, rgb('#ffe6a8'), { e: 2.58 });
      }
      // Clipped limestone boxwood planters framing rear plaza corners
      for (const sgn of [-1, 1]) {
        f.box(s, sgn * (hu - 0.1), deckY, -hv + 0.1, 0.085, 0.018, 0.065, lime);
        f.box(s, sgn * (hu - 0.1), deckY + 0.018, -hv + 0.1, 0.065, 0.02, 0.045, wc(P.hedge));
      }
    }
  });

  const hasBridge = emitElevatedSkybridgeStubs(lot, { includeElRail: true, baseY: deckY, towerAlign: 'neg' });
  if (!boarded && !hasBridge) {
    bench(f, -hu + 0.13, hv - 0.1, true, deckY);
    lampPost(f, -hu + 0.12, hv - 0.18, deckY, 0.09, lit > 0);
    detail(f, () => {
      // Bicycle rack, network map, litter bin and bollards around the stair head
      propBikeRack(f, -hu + 0.18, -hv + 0.09, deckY);
      propNotice(f, hu - 0.18, -hv + 0.08, deckY, wc(P.copperDark), wc(P.stucco[0]));
      propBin(f, hu - 0.1, -hv + 0.08, deckY);
      propBollards(f, [[-0.12, hv - 0.045], [-0.04, hv - 0.045], [0.04, hv - 0.045], [0.12, hv - 0.045]], deckY, wc(P.steelDark));
    });
  }
  // brick paving bands across the two side decks
  for (const side of [-1, 1]) {
    const inner = side * (swU + 0.07), outer = side * (hu - 0.06);
    for (let k = 0; k < 4; k++) {
      const bv = pitV0 + 0.02 + k * ((pitV1 - pitV0) / 4);
      paint(f, Math.min(inner, outer), bv, Math.max(inner, outer), bv + 0.035, deckY + 0.0025, wc(rgb('#b47b62')));
    }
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
        roof: wc(SLATE_ROOF),
        shop: true,
        awning: wc(P.copperDark),
        lit,
        boarded,
        parapet: false,
      },
      seed
    );
    pitchedRoof(f, -hu + 0.055, hallV0, splitU, hallV1, hallTop, 0.095, wc(SLATE_DEEP), {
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
    f.hip(s, twMidU, twTop + 0.016, (hallV0 + pV0) * 0.5, twU1 - twU0 + 0.016, pV0 - hallV0 + 0.016, 0.075, wc(SLATE_DEEP));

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
    bench(f, -0.14, platMidV, true, 0.064);
    lampPost(f, -hu + 0.09, platMidV, 0.064, 0.082, on);
    lampPost(f, hu - 0.09, platMidV, 0.064, 0.082, on);
    // Illuminated train departure board totem & Victorian wrought-iron finial cresting
    detail(f, () => {
      f.box(m, 0.0, 0.064, platMidV, 0.014, 0.095, 0.014, P.steelDark);
      f.box(m, 0.0, 0.125, platMidV, 0.072, 0.034, 0.016, P.steelDark);
      if (on) f.box(f.b.e, 0.0, 0.13, platMidV + 0.009, 0.058, 0.022, 0.004, WARM_LAMP, { e: 0.92 });
      // Railing along the back of the platform, a signal at its end, travellers' trunks and mail sacks
      propRailing(f, -hu + 0.05, -0.07, platV1 - 0.007, 0.064, wc(P.steelDark));
      propRailing(f, 0.07, hu - 0.05, platV1 - 0.007, 0.064, wc(P.steelDark));
      propSignal(f, hu - 0.05, platV0 + 0.04, 0.064);
      f.box(s, 0.2, 0.064, platMidV, 0.036, 0.022, 0.024, wc(P.wood), { top: wc(P.woodLight) });
      f.box(s, 0.202, 0.086, platMidV, 0.026, 0.016, 0.02, wc(P.red));
      for (const du of [0, 0.022]) f.box(s, -0.24 + du, 0.064, platMidV + du * 0.4, 0.019, 0.024, 0.019, wc(P.stucco[2]));
      propBin(f, 0.14, platV1 - 0.03, 0.064);
    });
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
      roof: wc(SLATE_ROOF),
      shop: true,
      awning: wc(P.copperDark),
      lit,
      boarded,
      parapet: false,
    },
    seed
  );

  pitchedRoof(f, -hu + 0.06, hV0, hu - 0.06, hV1, topY, 0.105, wc(SLATE_DEEP), {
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
  pitchedRoof(f, clkU - 0.058, hV0 - 0.014, clkU + 0.058, hV1 + 0.014, topY + 0.082, 0.036, wc(SLATE_DEEP), {
    kind: 'gable',
    ridgeU: false,
    overhang: 0.006,
    trim: stone,
  });
  clockFace(f, clkU, hV1 + 0.014, 0, 1, topY + 0.036, 0.028, on);
  clockFace(f, clkU, hV0 - 0.014, 0, -1, topY + 0.036, 0.028, on);
  // Gilded Victorian railway finial crowning the clock-pediment pavilion
  f.cyl(m, clkU, topY + 0.118, (hV0 + hV1) * 0.5, 0.005, 0.048, P.gold, 5, 0.001);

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

  // Landward customs pavilion (ferry, 3 architectural styles) or timber boathouse (dock)
  const usedFerryVariant = isFerry && buildFerryPavilionVariant(lot, f, hu, hv, ferryStyleIndex(lot.tx, lot.ty), seed);
  if (!usedFerryVariant) {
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
    }
  }

  if (isFerry) {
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
  detail(f, () => {
    // Lifebuoy and mooring-line coils on the quay; timetable and luggage for ferries, net frames and fish boxes for docks
    const y = 0.014;
    propLifebuoy(f, hu - 0.09, hv - 0.1, y);
    f.cyl(s, -hu + 0.2, y, hv - 0.1, 0.024, 0.01, wc(rgb('#b9a273')), 8, 0.022, shade(wc(rgb('#b9a273')), 0.8));
    if (boarded) return;
    if (isFerry) {
      propNotice(f, -hu + 0.12, hv - 0.15, y, wc(TEAL), wc(P.white));
      propBin(f, hu - 0.19, hv - 0.1, y);
      f.box(s, hu - 0.13, y, 0.29, 0.024, 0.02, 0.016, wc(P.red));
      f.box(s, hu - 0.1, y, 0.285, 0.018, 0.026, 0.016, wc(rgb('#2f5c8a')));
    } else {
      for (let i = 0; i < 3; i++) f.box(s, -hu + 0.1 + i * 0.038, y, 0.1, 0.032, 0.016, 0.026, wc(P.woodLight), { top: wc(rgb('#9fb4bd')) });
      for (const du of [-0.04, 0.04]) f.box(s, hu - 0.12 + du, y, 0.11, 0.008, 0.062, 0.008, wc(P.timber));
      f.box(s, hu - 0.12, y + 0.062, 0.11, 0.094, 0.006, 0.008, wc(P.timber));
      for (const n of [-1, 1]) f.face(s, hu - 0.12, 0.11, 0, n, -0.034, 0.034, y + 0.018, y + 0.062, wc(rgb('#57756b')), 0, 0.001);
    }
  });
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

  // Boat club (4 architectural waterfront styles via stratifiedIndex):
  if (!buildMarinaClubhouseVariant(lot, f, hu, hv, marinaStyleIndex(lot.tx, lot.ty), seed)) {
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
  detail(f, () => {
    // Lifebuoys by the gangway and a rack of kayaks beside the clubhouse
    for (const side of [-1, 1]) propLifebuoy(f, side * 0.14, hv - 0.095, 0.014);
    if (boarded) return;
    const ku = hu - 0.14, kv = hv - 0.2;
    for (const du of [-0.05, 0.05]) f.box(s, ku + du, 0.014, kv, 0.008, 0.036, 0.05, wc(P.timber));
    for (const [i, col] of [P.red, ROAD_YELLOW, rgb('#2f7d7d')].entries()) {
      f.box(s, ku, 0.05, kv - 0.017 + i * 0.017, 0.15, 0.01, 0.012, wc(col));
    }
    propBin(f, -hu + 0.1, hv - 0.1, 0.014);
  });
}

function buildShrine(lot: Lot): void {
  const { f, hu, hv, era, lit, abandoned, damaged } = lot;
  const s = f.b.s;
  const boarded = abandoned || damaged;
  const wc = (c: RGB): RGB => weatherCol(lot, c);

  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(era <= 1 ? rgb('#93a75c') : P.marble[1]), 0, 0.014);

  if (era <= 1) {
    // trodden earth around the altar, so the stone circle stands on turf rather than a white slab
    detail(f, () => {
      const rr = Math.min(hu, hv) * 0.34;
      for (let k = 0; k < 8; k++) {
        const a = (k / 8) * Math.PI * 2, b = ((k + 1) / 8) * Math.PI * 2;
        f.tri(s, [0, 0.0165, 0], [Math.cos(b) * rr, 0.0165, Math.sin(b) * rr], [Math.cos(a) * rr, 0.0165, Math.sin(a) * rr], wc(rgb('#b49a6c')));
      }
    });
    // Megalithic stone circle: 3 solid Stonehenge-style trilithon arches (local polar quads, 100% seated & f.rot-invariant!) + tall baldachin + visible altar hearth
    const on = lit > 0 && !boarded;
    const ringR = Math.min(hu, hv) * 0.56;
    const menhir = wc(LIME_LO);
    const lintelTop = shade(menhir, 0.94);
    const lintelSide = shade(menhir, 0.85);
    for (let p = 0; p < 3; p++) {
      const pairA = (p / 3) * Math.PI * 2 + 0.35;
      const a0 = pairA - 0.24, a1 = pairA + 0.24;
      const mh = 0.132 + p * 0.008;
      const u0 = Math.cos(a0) * ringR, v0 = Math.sin(a0) * ringR;
      const u1 = Math.cos(a1) * ringR, v1 = Math.sin(a1) * ringR;
      f.cyl(s, u0, 0.014, v0, 0.028, mh, menhir, 6, 0.024);
      f.cyl(s, u1, 0.014, v1, 0.028, mh, menhir, 6, 0.024);
      // Rectangular stone lintel slab bridging directly across both upright menhirs (zero floating gap!)
      const dist = Math.hypot(u1 - u0, v1 - v0) || 1;
      const tu = (u1 - u0) / dist, tv = (v1 - v0) / dist;
      const nu = tv, nv = -tu; // outward radial
      const ov = 0.032, hw = 0.026;
      const pu0 = u0 - tu * ov, pv0 = v0 - tv * ov;
      const pu1 = u1 + tu * ov, pv1 = v1 + tv * ov;
      const y0 = 0.014 + mh - 0.004, y1 = y0 + 0.026;
      const A: V3 = [pu0 - nu * hw, y0, pv0 - nv * hw];
      const B: V3 = [pu1 - nu * hw, y0, pv1 - nv * hw];
      const C: V3 = [pu1 + nu * hw, y0, pv1 + nv * hw];
      const D: V3 = [pu0 + nu * hw, y0, pv0 + nv * hw];
      const A1: V3 = [A[0], y1, A[2]];
      const B1: V3 = [B[0], y1, B[2]];
      const C1: V3 = [C[0], y1, C[2]];
      const D1: V3 = [D[0], y1, D[2]];
      f.quad(s, A1, D1, C1, B1, lintelTop);
      f.quad(s, A, B, C, D, shade(lintelSide, 0.9));
      f.quad(s, C, D, D1, C1, lintelSide);
      f.quad(s, A, B, B1, A1, lintelSide);
      f.quad(s, D, A, A1, D1, lintelSide);
      f.quad(s, B, C, C1, B1, lintelSide);
    }
    f.box(s, 0, 0.014, 0, 0.13, 0.048, 0.105, wc(P.limestone[2]));
    // Sacred altar hearth flame clearly visible beneath raised timber baldachin at night
    f.cyl(s, 0, 0.062, 0, 0.034, 0.012, wc(SLATE_DEEP), 8);
    if (on) {
      f.cyl(f.b.e, 0, 0.074, 0, 0.024, 0.018, rgb('#ffd970'), 6, 0.018, undefined, 2.76);
      f.cyl(f.b.e, 0, 0.092, 0, 0.018, 0.038, rgb('#ff7420'), 6, 0.002, undefined, 3.65);
    }
    for (const [pu, pv] of [[-0.08, -0.07], [0.08, -0.07], [-0.08, 0.07], [0.08, 0.07]]) {
      f.cyl(s, pu, 0.014, pv, 0.012, 0.168, wc(P.timber), 6);
    }
    pitchedRoof(f, -0.1, -0.09, 0.1, 0.09, 0.182, 0.075, wc(P.thatch), { kind: 'hip', overhang: 0.018, trim: wc(P.wood) });
    if (!boarded) {
      brazier(f, -hu + 0.12, hv - 0.09, 0.014, 0.85, lit > 0);
      brazier(f, hu - 0.12, hv - 0.09, 0.014, 0.85, lit > 0);
    }
    detail(f, () => {
      for (const du of [-0.042, 0.042]) f.box(s, du, 0.062, 0.022, 0.016, 0.018, 0.016, wc(P.terracotta));
      for (let i = 0; i < 3; i++) f.flat(s, -0.028, hv - 0.2 + i * 0.055, 0.028, hv - 0.165 + i * 0.055, 0.0155, wc(P.limestone[3]));
      // Waymarker stones and lanterns by the path, flower offerings at the altar and ribbons tied on a sacred pole
      for (const side of [-1, 1]) {
        stoneLantern(f, side * 0.085, hv - 0.09, 0.014, lit > 0 && !boarded, wc(LIME_LO));
        gardenBed(f, side * (hu - 0.13), hv - 0.2, 0.014, 0.1, 0.05, wc(rgb('#e8a0b4')), menhir);
        f.cyl(s, side * (hu - 0.09), 0.014, -hv + 0.14, 0.022, 0.06, menhir, 5, 0.012);
        f.cyl(s, side * (hu - 0.15), 0.014, -hv + 0.09, 0.018, 0.038, shade(menhir, 0.9), 5, 0.01);
      }
    });
    return;
  }

  if (civicVariant(lot, 2, 8) === 1) {
    shrinePagoda(lot);
    return;
  }

  const on = lit > 0 && !boarded;
  const marble = wc(P.marble[0]);
  const gold = wc(P.gold);
  // Two-tier stepped stylobate + grand marble entrance step cascade
  const sty1 = plinth(f, -hu + 0.08, -hv + 0.08, hu - 0.08, hv - 0.08, 0.014, 0.02, marble, 0);
  const sty2 = plinth(f, -hu + 0.11, -hv + 0.11, hu - 0.11, hv - 0.11, sty1, 0.018, shade(marble, 0.96), 0);
  for (let j = 0; j < 3; j++) {
    const sw = Math.min(hu - 0.18, 0.13 + j * 0.022);
    f.rbox(s, -sw, hv - 0.11 + j * 0.02, sw, hv - 0.085 + j * 0.02, 0.014, 0.012 * (3 - j), shade(marble, j % 2 === 0 ? 1 : 0.95));
  }

  // Separate U/V cella scaling so 2x1 and 2x2 never crash portico or detach
  const cwU = Math.min(hu - 0.14, hu * 0.48);
  const cwV = Math.min(hv - 0.22, hv * 0.42);
  const cellaH = 0.2;
  f.rbox(s, -cwU, -cwV, cwU, cwV, sty2, cellaH, shade(marble, 0.94));
  // Steady warm sanctuary portal door (`2.58` — stays glowing all night!)
  archFace(
    f,
    on ? f.b.e : s,
    0,
    cwV,
    0,
    1,
    0,
    Math.min(0.052, cwU * 0.35),
    sty2,
    sty2 + 0.145,
    on ? WARM_GLOW : wc(P.door),
    on ? 2.58 : 0,
    0.005
  );

  // Flush classical portico + properly seated pediment medallion, corner & apex acroteria, warm frieze wash (`2.44`)
  const pDepth = Math.min(0.14, Math.max(0.08, hv - 0.09 - cwV));
  const pFront = cwV + pDepth;
  const pHalfU = Math.min(cwU + 0.03, hu - 0.12);
  const pedTop = portico(f, -pHalfU, pHalfU, pFront, pDepth, sty2, 0.165, 4, marble, true, wc(era >= 4 ? TEAL : P.terracotta));
  const pedBase = sty2 + 0.035 + 0.165 + 0.04;
  f.box(f.b.m, 0, pedBase + 0.018, pFront + 0.016, 0.032, 0.032, 0.006, gold);
  f.cyl(f.b.m, 0, pedTop, pFront - 0.006, 0.011, 0.026, gold, 6, 0.002);
  for (const au of [-pHalfU + 0.01, pHalfU - 0.01]) {
    f.cyl(f.b.m, au, pedBase, pFront - 0.006, 0.01, 0.024, gold, 6, 0.002);
  }
  if (on) {
    f.face(f.b.e, 0, pFront + 0.005, 0, 1, -pHalfU, pHalfU, sty2 + 0.21, sty2 + 0.222, WARM_GLOW, 2.44, 0.003);
    for (const side of [-1, 1]) {
      f.face(f.b.e, side * cwU, 0, side, 0, -cwV * 0.35, cwV * 0.35, sty2 + 0.06, sty2 + 0.145, WARM_GLOW, 2.38, 0.004);
    }
  }

  // Grounded dome on drum seated on cella top + gilded dome lantern crown
  const dTop = domeOnDrum(f, 0, 0, sty2 + cellaH, Math.min(cwU, cwV) * 0.72, 0.055, marble, gold, era >= 3, boarded ? 0 : lit);
  if (on) {
    f.cyl(f.b.e, 0, dTop - 0.004, 0, 0.016, 0.022, WARM_LAMP, 8, 0.012, undefined, 2.68);
  }

  if (!boarded) {
    brazier(f, -hu + 0.12, hv - 0.08, 0.014, 0.85, lit > 0);
    brazier(f, hu - 0.12, hv - 0.08, 0.014, 0.85, lit > 0);
  }
  detail(f, () => {
    // Classical pilasters along the marble cella flanks, proud glowing stone-lantern collars (`2.62`) & offering jars
    for (const side of [-1, 1]) {
      for (const pv of [-cwV * 0.55, 0, cwV * 0.55]) {
        f.box(s, side * (cwU + 0.005), sty2, pv, 0.01, cellaH - 0.01, 0.02, marble);
      }
      propStoneLantern(f, side * 0.18, hv - 0.045, 0.014, wc(P.limestone[1]));
      if (on) f.box(f.b.e, side * 0.18, 0.051, hv - 0.045, 0.028, 0.011, 0.028, WARM_LAMP, { e: 2.62 });
      f.cyl(s, side * (pHalfU - 0.01), sty2, pFront + 0.012, 0.012, 0.028, wc(P.terracotta), 6, 0.008);
      // Stone lions flanking the steps, priestly figures on the back corners, side banners and flower beds
      guardian(f, side * Math.min(hu - 0.15, pHalfU + 0.065), hv - 0.14, sty2, wc(P.limestone[1]));
      statue(f, side * (hu - 0.14), -hv + 0.14, sty2, 0.9, gold, marble);
      wallBanner(f, side * cwU, 0, side, 0, side * cwV * 0.3, sty2 + 0.175, 0.11, wc(P.red), 0.016);
      wallBanner(f, side * cwU, 0, side, 0, -side * cwV * 0.3, sty2 + 0.175, 0.11, wc(P.red), 0.016);
      gardenBed(f, side * (hu - 0.045), 0.06, 0.014, 0.034, 0.16, wc(rgb('#e8a0b4')), wc(P.limestone[2]));
    }
  });
}

/** Rail holding four upright spears. */
function propSpearRack(f: Lot['f'], u: number, v: number, y: number, wood: RGB): void {
  f.box(f.b.s, u, y + 0.03, v, 0.07, 0.007, 0.008, wood);
  for (let i = 0; i < 4; i++) {
    const su = u - 0.027 + i * 0.018;
    for (const n of [-1, 1]) f.face(f.b.s, su, v, 0, n, -0.0025, 0.0025, y, y + 0.074, wood, 0, 0.005);
    f.box(f.b.m, su, y + 0.074, v + 0.007, 0.007, 0.014, 0.005, P.steel);
  }
}

/** Straw training dummy on a post. */
function propDummy(f: Lot['f'], u: number, v: number, y: number, wood: RGB, straw: RGB): void {
  f.box(f.b.s, u, y, v, 0.008, 0.03, 0.008, wood);
  f.box(f.b.s, u, y + 0.03, v, 0.026, 0.034, 0.018, straw);
  f.box(f.b.s, u, y + 0.048, v, 0.058, 0.007, 0.007, wood);
  f.box(f.b.s, u, y + 0.064, v, 0.018, 0.018, 0.018, straw);
}

function buildBarracks(lot: Lot): void {
  const { f, hu, hv, era, lit, abandoned, damaged, civCol } = lot;
  const s = f.b.s;
  const boarded = abandoned || damaged;
  const wc = (c: RGB): RGB => weatherCol(lot, c);
  const seed = lot.tx * 137 + lot.ty;

  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(P.gravel));
  fence(f, -hu + 0.03, -hv + 0.03, hu - 0.03, hv - 0.03, 0.058, wc(era <= 1 ? HALL_TIMBER : P.limestone[3]), Math.min(0.24, hu * 0.4));

  const u0 = -hu + 0.08, u1 = hu - 0.24;
  const v0 = -hv + 0.08, v1 = 0.06;
  const tU0 = hu - 0.21, tU1 = hu - 0.06;
  const tV0 = -hv + 0.07, tV1 = -hv + 0.22;

  if (era <= 1) {
    const topY = windowedBlock(f, u0, v0, u1, v1, 0.008, 1, {
      wall: wc(HALL_TIMBER),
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
    f.rbox(s, tU0, tV0, tU1, tV1, 0.008, 0.24, wc(HALL_TIMBER));
    const tRoof = pitchedRoof(f, tU0, tV0, tU1, tV1, 0.248, 0.07, wc(P.thatch), { kind: 'hip', overhang: 0.014, trim: wc(P.wood) });
    if (!boarded) {
      flagPole(f, (tU0 + tU1) / 2, (tV0 + tV1) / 2, tRoof, 0.12, civCol);
      brazier(f, 0.1, hv - 0.12, 0.008, 0.85, lit > 0);
      detail(f, () => {
        propSpearRack(f, -hu + 0.2, hv - 0.17, 0.008, wc(P.timber));
        propDummy(f, -0.1, hv - 0.13, 0.008, wc(P.timber), wc(rgb('#c2a560')));
      });
    }
    return;
  }

  const isModern = era >= 4;
  const stone = wc(isModern ? P.concrete[2] : P.limestone[1]);
  const trim = wc(isModern ? P.steelDark : P.timber);
  const roofCol = wc(isModern ? ARMY_OLIVE : P.terracottaDark);
  // long pitched barrack blocks: one on a single tile, ranked side by side on a bigger post
  const huts = Math.max(1, Math.round((u1 - u0) / 0.56));
  const gap = 0.09;
  const hutW = (u1 - u0 - gap * (huts - 1)) / huts;
  for (let i = 0; i < huts; i++) {
    const a = u0 + (hutW + gap) * i, b = a + hutW;
    const topY = windowedBlock(f, a, v0, b, v1, 0.008, huts > 1 ? 1 : 2, {
      wall: stone,
      trim,
      roof: roofCol,
      lit,
      boarded,
      parapet: false,
      floorH: huts > 1 ? 0.15 : undefined,
    }, seed + i);
    pitchedRoof(f, a, v0, b, v1, topY, huts > 1 ? 0.12 : 0.1, roofCol, {
      kind: 'gable',
      ridgeU: huts > 1 ? false : undefined,
      overhang: 0.015,
      trim,
      gableWall: stone,
      chimney: isModern ? undefined : ridgeChimney(a, v0, b, v1, wc(P.bricks[0]), { kind: 'gable' }),
    });
    if (!isModern && i === huts >> 1) emitFrontEntry(f, (a + b) / 2, v1, 0.008, 0.036, 0.085, wc(P.limestone[2]), wc(P.door));
  }

  // Drilled parade ground with painted edge lines
  const pv0 = v1 + 0.07, pv1 = hv - 0.075, pu = hu - 0.09;
  f.rbox(s, -pu, pv0, pu, pv1, 0.008, 0.004, wc(isModern ? rgb('#8d8a80') : rgb('#a98f6c')));
  paintedRect(f, -pu + 0.03, pv0 + 0.03, pu - 0.03, pv1 - 0.03, 0.0135, 0.012, CHALK);
  if (isCompound(lot)) {
    // Canvas tents on the far side of the square
    for (let i = 0; i < 4; i++) {
      const tv = pv0 + 0.07 + i * 0.16;
      f.prismU(s, -hu + 0.17, -hu + 0.37, tv, tv + 0.11, 0.012, 0.07, wc(isModern ? rgb('#6d7448') : rgb('#d8cba8')));
    }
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
  f.rbox(s, tU0 + 0.025, tV0 + 0.025, tU1 - 0.025, tV1 - 0.025, kTop, 0.012, wc(SLATE_DEEP));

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
  if (!boarded) {
    // striped sentry box beside the gate
    const su = 0.228, sv = hv - 0.072;
    f.box(s, su, 0.008, sv, 0.046, 0.074, 0.042, wc(P.white));
    f.cyl(s, su, 0.082, sv, 0.038, 0.03, wc(isModern ? ARMY_OLIVE : P.terracottaDark), 4, 0);
    f.face(s, su, sv + 0.021, 0, 1, -0.013, 0.013, 0.008, 0.06, DARK_RECESS, 0, 0.002);
    detail(f, () => {
      for (const du of [-0.018, 0.018]) f.face(s, su + du, sv + 0.021, 0, 1, -0.004, 0.004, 0.008, 0.082, P.red, 0, 0.002);
      // a squad drilling in two ranks on the parade ground
      const coat = wc(isModern ? rgb('#4c5434') : rgb('#9a3b30'));
      for (let i = 0; i < 6; i++) {
        const mu = 0.0 + (i % 3) * 0.042, mv = pv0 + 0.055 + Math.floor(i / 3) * 0.045;
        f.box(s, mu, 0.012, mv, 0.016, 0.03, 0.012, coat);
        f.box(s, mu, 0.042, mv, 0.011, 0.012, 0.011, wc(isModern ? ARMY_OLIVE : P.steelDark));
      }
    });
    detail(f, () => {
      if (isModern) {
        // Sandbagged gate, olive supply truck and fuel drums
        for (const side of [-1, 1]) {
          const gu = side * (Math.min(0.24, hu * 0.4) / 2 + 0.045);
          f.box(s, gu, 0.008, hv - 0.065, 0.062, 0.016, 0.028, wc(rgb('#a3906a')));
          f.box(s, gu + 0.004, 0.024, hv - 0.065, 0.042, 0.014, 0.024, wc(rgb('#b19e77')));
        }
        const olive = wc(rgb('#5b6340'));
        f.box(s, 0.12, 0.018, hv - 0.17, 0.07, 0.034, 0.042, olive);
        f.box(s, 0.178, 0.018, hv - 0.17, 0.036, 0.028, 0.04, shade(olive, 1.15));
        propWheels(f, 0.14, hv - 0.17, 0.008, 0.042, 0.021);
        propBarrel(f, -hu + 0.08, hv - 0.09, 0.008, olive);
        propBarrel(f, -hu + 0.115, hv - 0.085, 0.008, olive);
      } else {
        propSpearRack(f, -hu + 0.13, hv - 0.22, 0.008, wc(P.timber));
        propDummy(f, 0.1, hv - 0.17, 0.008, wc(P.timber), wc(rgb('#c2a560')));
      }
    });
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

  const on = lit > 0 && !boarded;
  if (era <= 1) {
    // Timber palisade watchtower with mid-deck bracing, notched fighting parapet, thatch roof & lookout signal fire
    const timber = wc(P.timber), wood = wc(P.wood), woodLt = wc(P.woodLight);
    for (const [pu, pv] of [[-0.1, -0.1], [0.1, -0.1], [-0.1, 0.1], [0.1, 0.1]]) {
      f.cyl(s, pu, plazaY, pv, 0.018, 0.28, timber, 6);
    }
    // Horizontal cross-ties & timber mid-deck
    f.box(s, 0, plazaY + 0.13, 0, 0.2, 0.016, 0.2, wood);
    f.box(s, 0, plazaY + 0.275, 0, 0.275, 0.016, 0.275, timber);
    f.box(s, 0, plazaY + 0.291, 0, 0.26, 0.055, 0.26, woodLt);
    // Corner timber shield posts framing a taller, visibly lit sentry gallery
    for (const [pu, pv] of [[-0.12, -0.12], [0.12, -0.12], [-0.12, 0.12], [0.12, 0.12]]) {
      f.box(s, pu, plazaY + 0.346, pv, 0.024, 0.068, 0.024, timber);
    }
    const rTop = pitchedRoof(f, -0.138, -0.138, 0.138, 0.138, plazaY + 0.414, 0.115, wc(P.thatch), {
      kind: 'hip',
      overhang: 0.02,
      trim: wood,
    });
    // Forward-mounted lookout signal fire-basket + corner sconce torches clearly visible below roof eave at night
    if (on) {
      f.cyl(f.b.e, 0, plazaY + 0.354, 0.125, 0.026, 0.016, rgb('#ffd970'), 6, 0.02, undefined, 2.78);
      f.cyl(f.b.e, 0, plazaY + 0.37, 0.125, 0.018, 0.032, rgb('#ff7220'), 6, 0.003, undefined, 3.68);
      for (const sgn of [-1, 1]) {
        f.box(f.b.e, sgn * 0.122, plazaY + 0.358, 0.128, 0.016, 0.018, 0.016, WARM_LAMP, { e: 2.72 });
      }
    }
    if (!boarded) {
      brazier(f, 0.2, 0.2, plazaY, 0.85, lit > 0);
      flagPole(f, 0, 0, rTop, 0.11, civCol);
    }
    detail(f, () => {
      propLadder(f, 0, 0.1, 0, 1, plazaY, plazaY + 0.29, wood, 0.012);
      for (let i = 0; i < 2; i++) f.box(s, -0.22, plazaY + i * 0.018, 0.02, 0.05, 0.017, 0.11 - i * 0.03, wc(i ? P.woodLight : P.wood));
      // Garrison stores in the yard: water barrels, supply crates and a torch post by the ladder
      barrels(f, -hu + 0.11, hv - 0.13, plazaY, 3, wc(P.wood));
      crateStack(f, hu - 0.13, -0.05, plazaY, wc(P.woodLight));
      stoneLantern(f, -0.17, hv - 0.12, plazaY, lit > 0 && !boarded, wc(P.limestone[2]));
      // Sharpened palisade stakes along rear and side perimeter
      for (let k = -2; k <= 2; k++) {
        f.cyl(s, k * 0.12, plazaY, -hv + 0.06, 0.012, 0.068, timber, 5, 0.002);
      }
    });
    return;
  }

  if (era >= 4) {
    // Modern Armored Concrete & Steel Observation Watchtower with grounded entrance vestibule & cool radar-cyan cabin
    const conc = wc(P.concrete[2]);
    f.cyl(s, 0, plazaY, 0, 0.22, 0.07, shade(conc, 0.88), 8, 0.17);
    f.cyl(s, 0, plazaY + 0.07, 0, 0.15, 0.34, conc, 8, 0.13);
    f.rbox(s, -0.046, 0.135, 0.046, 0.202, plazaY, 0.074, shade(conc, 0.92));
    archFace(f, s, 0, 0.202, 0, 1, 0, 0.032, plazaY, plazaY + 0.064, wc(P.steelDark), 0, 0.004);
    const cabY = plazaY + 0.41;
    // Cantilevered armored observation catwalk slab + steel safety rail posts
    f.rbox(s, -0.195, -0.195, 0.195, 0.195, cabY, 0.025, shade(conc, 0.92));
    // Pure-hue cool radar-cyan panoramic cabin glass (`3.26` — stays vivid all night!) + dark steel corner mullions
    f.rbox(on ? f.b.e : f.b.g, -0.155, -0.155, 0.155, 0.155, cabY + 0.025, 0.068, on ? rgb('#6eb8d4') : GLASS_DAY, on ? { e: 3.26 } : {});
    for (const [mu, mv] of [[-0.157, -0.157], [0.157, -0.157], [-0.157, 0.157], [0.157, 0.157]]) {
      f.box(m, mu, cabY + 0.025, mv, 0.014, 0.068, 0.014, P.steelDark);
    }
    f.rbox(s, -0.185, -0.185, 0.185, 0.185, cabY + 0.093, 0.02, P.steelDark);
    // Twin downward security floodlights under roof overhang (`2.72`)
    if (on) {
      for (const sgn of [-1, 1]) {
        f.box(f.b.e, sgn * 0.11, cabY + 0.084, 0.178, 0.036, 0.008, 0.012, WARM_LAMP, { e: 2.72 });
      }
    }
    // Rooftop surveillance radar pedestal + tilted dish + comms mast with steady ruby aviation beacon (`3.85`)
    f.cyl(m, -0.06, cabY + 0.113, -0.04, 0.012, 0.042, P.steel, 6);
    f.box(m, -0.06, cabY + 0.155, -0.04, 0.072, 0.024, 0.012, wc(P.white));
    f.cyl(m, 0.06, cabY + 0.113, 0.04, 0.007, 0.11, P.steelDark, 6, 0.003);
    if (on) {
      f.box(f.b.e, 0.06, cabY + 0.223, 0.04, 0.02, 0.02, 0.02, BEACON, { e: 3.85 });
    }
    detail(f, () => {
      // Catwalk safety handrail + sandbagged bunker entrance
      for (const sgn of [-1, 1]) {
        f.box(m, 0, cabY + 0.046, sgn * 0.19, 0.38, 0.005, 0.005, P.steel);
        f.box(m, sgn * 0.19, cabY + 0.046, 0, 0.005, 0.005, 0.38, P.steel);
      }
      for (const [du, y] of [[-0.036, 0], [0.036, 0], [0, 0.017]]) f.box(s, du, plazaY + y, 0.26, 0.066, 0.016, 0.03, wc(rgb('#a3906a')));
      // Guard post in the yard: striped barrier, a supply locker, fuel drums and the unit's sign
      barrels(f, -hu + 0.11, -0.04, plazaY, 3, wc(rgb('#5b6340')));
      crateStack(f, hu - 0.13, -0.1, plazaY, wc(rgb('#6d7448')));
      f.box(s, 0.19, plazaY, hv - 0.09, 0.012, 0.054, 0.012, wc(P.steelDark));
      for (let i = 0; i < 4; i++) f.box(s, 0.21 + i * 0.045, plazaY + 0.042, hv - 0.09, 0.045, 0.008, 0.008, wc(i % 2 ? P.white : P.red));
      signBoard(f, -0.21, hv - 0.1, 0, 1, -0.055, 0.055, plazaY + 0.03, plazaY + 0.066, wc(rgb('#3d4a36')), P.white, 4, 0.002);
      for (const d of [-0.044, 0.044]) f.box(s, -0.21 + d, plazaY, hv - 0.106, 0.008, 0.066, 0.008, wc(P.steelDark));
    });
    return;
  }

  // Medieval octagonal battered stone tower + grounded masonry vestibule + machicolations + hoarding + glowing torches
  const stone = wc(P.limestone[2]);
  const timber = wc(P.timber);
  f.cyl(s, 0, plazaY, 0, 0.22, 0.08, shade(stone, 0.9), 8, 0.17);
  f.cyl(s, 0, plazaY + 0.08, 0, 0.16, 0.34, stone, 8, 0.14);
  f.rbox(s, -0.046, 0.135, 0.046, 0.202, plazaY, 0.084, shade(stone, 0.92));
  archFace(f, s, 0, 0.202, 0, 1, 0, 0.032, plazaY, plazaY + 0.074, wc(P.door), 0, 0.004);
  // Machicolation stone collar & corbel brackets supporting the overhanging timber fighting gallery
  f.cyl(s, 0, plazaY + 0.378, 0, 0.155, 0.02, shade(stone, 0.94), 8, 0.175);
  for (const [cu, cv, su, sv] of [[0, 0.145, 0.04, 0.055], [0, -0.145, 0.04, 0.055], [0.145, 0, 0.055, 0.04], [-0.145, 0, 0.055, 0.04]]) {
    f.box(s, cu, plazaY + 0.385, cv, su, 0.035, sv, timber);
  }
  f.box(s, 0, plazaY + 0.42, 0, 0.31, 0.085, 0.31, timber);
  // Timber hoarding embrasure shutters & warm inner embrasure light slits on +v and +u faces
  for (const sgn of [-1, 1]) {
    f.box(s, sgn * 0.156, plazaY + 0.445, 0, 0.008, 0.036, 0.12, shade(timber, 0.8));
    f.box(s, 0, plazaY + 0.445, sgn * 0.156, 0.12, 0.036, 0.008, shade(timber, 0.8));
  }
  if (on) {
    f.box(f.b.e, 0, plazaY + 0.455, 0.161, 0.056, 0.016, 0.006, WARM_GLOW, { e: 2.42 });
    f.box(f.b.e, 0.161, plazaY + 0.455, 0, 0.006, 0.016, 0.056, WARM_GLOW, { e: 2.42 });
  }
  const rTop = pitchedRoof(f, -0.158, -0.158, 0.158, 0.158, plazaY + 0.505, 0.18, wc(SLATE_DEEP), {
    kind: 'hip',
    overhang: 0.02,
    trim: timber,
  });
  // Steady candlelit arrow slits (`2.48`) + visible lower gallery torches on +v and +u (`2.74`, clearing roof eave!)
  const slitCol = on ? WARM_GLOW : P.winDay;
  const slitBat = on ? f.b.e : s;
  f.box(slitBat, 0, plazaY + 0.24, 0.132, 0.024, 0.075, 0.036, slitCol, on ? { e: 2.48 } : {});
  f.box(slitBat, 0.132, plazaY + 0.24, 0, 0.036, 0.075, 0.024, slitCol, on ? { e: 2.48 } : {});
  if (on) {
    for (const sgn of [-1, 1]) {
      f.box(f.b.e, sgn * 0.12, plazaY + 0.452, 0.168, 0.016, 0.018, 0.016, WARM_LAMP, { e: 2.74 });
    }
    f.box(f.b.e, 0.168, plazaY + 0.452, 0, 0.016, 0.018, 0.016, WARM_LAMP, { e: 2.74 });
  }
  if (!boarded) {
    brazier(f, Math.min(0.22, hu - 0.12), Math.min(0.22, hv - 0.12), plazaY, 0.85, lit > 0);
    flagPole(f, 0, 0, rTop, 0.12, civCol);
  }
  detail(f, () => {
    propBarrel(f, -0.2, 0.17, plazaY, wc(P.wood));
    barrels(f, -hu + 0.1, -0.08, plazaY, 2, wc(P.wood));
    crateStack(f, hu - 0.11, -0.12, plazaY, wc(P.woodLight));
    for (const side of [-1, 1]) wallLantern(f, side * 0.075, 0.202, 0, 1, 0, plazaY + 0.052, lit > 0 && !boarded);
    signBoard(f, -0.2, hv - 0.1, 0, 1, -0.05, 0.05, plazaY + 0.035, plazaY + 0.07, wc(P.wood), P.white, 4, 0.002);
    for (const d of [-0.04, 0.04]) f.box(s, -0.2 + d, plazaY, hv - 0.106, 0.008, 0.07, 0.008, timber);
    for (const du of [-0.046, 0.046]) f.face(s, du, 0, 0, 1, -0.02, 0.02, plazaY + 0.43, plazaY + 0.49, civCol, 0, 0.162);
  });
}

function buildCitadel(lot: Lot): void {
  const { f, hu, hv, era, lit, abandoned, damaged, civCol } = lot;
  const s = f.b.s, m = f.b.m;
  const boarded = abandoned || damaged;
  const wc = (c: RGB): RGB => weatherCol(lot, c);
  const seed = lot.tx * 139 + lot.ty;

  pad(f, -hu + 0.015, -hv + 0.015, hu - 0.015, hv - 0.015, wc(SLATE_DEEP), 0, 0.015);

  const isModern = era >= 4;
  const stone = wc(isModern ? P.concrete[2] : P.limestone[1]);
  const bR = Math.min(0.085, hu * 0.17, hv * 0.17);
  // Keep all bastions & turrets strictly inside [-hu + 0.03 .. hu - 0.03, -hv + 0.03 .. hv - 0.03]
  const bu0 = -hu + 0.035 + bR, bu1 = hu - 0.035 - bR;
  const bv0 = -hv + 0.035 + bR, bv1 = hv - 0.035 - bR;
  const wallH = 0.21;

  // Thick battered curtain walls with crenellated stone merlons, gatehouse bartizan turrets & warm lantern
  const on = lit > 0 && !boarded;
  const gateHW = Math.min(0.09, hu * 0.18);
  const wallTop = 0.015 + wallH;
  const merlonCol = shade(stone, 0.96);
  f.rbox(s, bu0, bv0 - 0.022, bu1, bv0 + 0.022, 0.015, wallH, stone);
  f.rbox(s, bu0 - 0.022, bv0, bu0 + 0.022, bv1, 0.015, wallH, stone);
  f.rbox(s, bu1 - 0.022, bv0, bu1 + 0.022, bv1, 0.015, wallH, stone);
  f.rbox(s, bu0, bv1 - 0.022, -gateHW, bv1 + 0.022, 0.015, wallH, stone);
  f.rbox(s, gateHW, bv1 - 0.022, bu1, bv1 + 0.022, 0.015, wallH, stone);
  // Battlement merlons marching along curtain walls
  const nMerl = Math.max(3, Math.round((bu1 - bu0) / 0.12));
  for (let i = 1; i < nMerl; i++) {
    const u = bu0 + (i / nMerl) * (bu1 - bu0);
    f.box(s, u, wallTop, bv0 - 0.014, 0.036, 0.026, 0.016, merlonCol);
    if (Math.abs(u) > gateHW + 0.04) f.box(s, u, wallTop, bv1 + 0.014, 0.036, 0.026, 0.016, merlonCol);
  }
  const nMerlV = Math.max(3, Math.round((bv1 - bv0) / 0.12));
  for (let i = 1; i < nMerlV; i++) {
    const v = bv0 + (i / nMerlV) * (bv1 - bv0);
    f.box(s, bu0 - 0.014, wallTop, v, 0.016, 0.026, 0.036, merlonCol);
    f.box(s, bu1 + 0.014, wallTop, v, 0.016, 0.026, 0.036, merlonCol);
  }
  // Gatehouse bridge lintel + twin flanking bartizan turrets + warm portcullis arch glow (medieval) or tactical cyan (modern)
  f.rbox(s, -gateHW, bv1 - 0.024, gateHW, bv1 + 0.024, 0.14, wallH - 0.125 + 0.038, shade(stone, 0.92));
  const medLitArch = on && !isModern;
  archFace(
    f,
    medLitArch ? f.b.e : s,
    0,
    bv1 + 0.024,
    0,
    1,
    0,
    gateHW * 0.72,
    0.015,
    0.14,
    medLitArch ? rgb('#e6a85c') : DARK_RECESS,
    medLitArch ? 2.4 : 0,
    0.004
  );
  if (on) {
    f.box(f.b.e, 0, 0.148, bv1 + 0.03, 0.024, 0.016, 0.014, isModern ? rgb('#78c8e8') : WARM_LAMP, { e: isModern ? 3.26 : 2.56 });
  }
  for (const sgn of [-1, 1]) {
    const tu = sgn * (gateHW + 0.022);
    f.cyl(s, tu, 0.015, bv1 + 0.012, 0.028, wallH + 0.055, shade(stone, 0.94), 8);
    if (!isModern) {
      f.cyl(s, tu, wallTop + 0.055, bv1 + 0.012, 0.034, 0.05, wc(SLATE_ROOF), 8, 0.002);
    } else {
      f.cyl(s, tu, wallTop + 0.055, bv1 + 0.012, 0.032, 0.014, wc(SLATE_DEEP), 8);
    }
    if (on) {
      f.box(f.b.e, tu, 0.16, bv1 + 0.042, 0.013, 0.036, 0.012, isModern ? rgb('#78c8e8') : WARM_GLOW, { e: isModern ? 3.26 : 2.48 });
    }
  }

  // 4 corner octagonal bastions with crenellated parapet collars + proud diagonal bastion torches / cool modern floodlights
  for (const [cu, cv] of [[bu0, bv0], [bu1, bv0], [bu0, bv1], [bu1, bv1]]) {
    f.cyl(s, cu, 0.015, cv, bR, 0.26, shade(stone, 0.94), 8);
    f.cyl(s, cu, 0.258, cv, bR * 1.09, 0.018, shade(stone, 0.88), 8);
    if (isModern) {
      f.cyl(s, cu, 0.276, cv, bR * 1.05, 0.024, wc(SLATE_DEEP), 8);
      if (on) f.box(f.b.e, cu, 0.301, cv, 0.022, 0.012, 0.022, rgb('#b8dcff'), { e: 3.3 });
    } else {
      f.cyl(s, cu, 0.276, cv, bR * 1.08, 0.095, wc(SLATE_ROOF), 8, 0.002);
      if (on) {
        const su = Math.sign(cu) || 1, sv = Math.sign(cv) || 1;
        f.box(f.b.e, cu + su * bR * 0.68, 0.242, cv + sv * bR * 0.68, 0.018, 0.02, 0.018, WARM_LAMP, { e: 2.7 });
      }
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
    roof: wc(SLATE_DEEP),
    piers: true,
    parapet: isModern,
    lit,
    boarded,
  }, seed);

  if (isModern) {
    // Modern Command Citadel: armored rooftop communications radome + cool-cyan command slits + steady ruby beacon (`3.85`)
    const cmdW = Math.min(0.14, (kU1 - kU0) * 0.44);
    const cmdD = Math.min(0.14, (kV1 - kV0) * 0.44);
    f.box(s, 0, kTop, 0, cmdW, 0.036, cmdD, wc(P.concrete[2]));
    if (on) {
      f.face(f.b.e, 0, cmdD * 0.5, 0, 1, -cmdW * 0.36, cmdW * 0.36, kTop + 0.012, kTop + 0.026, rgb('#78c8e8'), 3.24, 0.003);
      f.face(f.b.e, cmdW * 0.5, 0, 1, 0, -cmdD * 0.36, cmdD * 0.36, kTop + 0.012, kTop + 0.026, rgb('#78c8e8'), 3.24, 0.003);
    }
    f.dome(s, -0.025, kTop + 0.036, -0.015, 0.052, wc(P.white), 10, 4, 0.9);
    f.cyl(m, 0.045, kTop + 0.036, 0.03, 0.01, 0.13, P.steelDark, 6);
    if (on) f.box(f.b.e, 0.045, kTop + 0.166, 0.03, 0.02, 0.02, 0.02, BEACON, { e: 3.85 });
    if (!boarded) flagPole(f, -0.045, 0.035, kTop + 0.036, 0.15, civCol);
  } else {
    // Historic Stone Keep: steep pitched slate roof + 4 corner bartizan keep pinnacles + golden finial & standard
    const kW = kU1 - kU0 - 0.02, kD = kV1 - kV0 - 0.02;
    f.hip(s, 0, kTop, 0, kW, kD, 0.11, wc(SLATE_ROOF));
    for (const [su, sv] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
      const pu = su * (kW * 0.44), pv = sv * (kD * 0.44);
      f.cyl(s, pu, kTop, pv, 0.024, 0.055, shade(stone, 0.96), 6);
      f.cyl(s, pu, kTop + 0.055, pv, 0.03, 0.055, wc(SLATE_ROOF), 6, 0.002);
    }
    if (on) f.box(f.b.e, 0, kTop + 0.11, 0, 0.022, 0.022, 0.022, WARM_LAMP, { e: 2.68 });
    if (!boarded) flagPole(f, 0, -0.01, kTop + 0.11, 0.15, civCol);
  }
  detail(f, () => {
    // Portcullis in the gate arch, regimental banners on the curtain wall and a pair of guns outside
    const gv = bv1 + 0.024;
    const bar = gateHW * 0.4;
    for (const du of [-bar, -bar / 3, bar / 3, bar]) f.face(m, du, gv, 0, 1, -0.003, 0.003, 0.015, 0.108, P.steel, 0, 0.007);
    for (const y of [0.05, 0.085]) f.face(m, 0, gv, 0, 1, -bar - 0.004, bar + 0.004, y, y + 0.005, P.steel, 0, 0.009);
    if (boarded) return;
    propBanners(f, gateHW + 0.055, bv1 + 0.022, 0.085, civCol, 0.004, 0.105);
    for (const side of [-1, 1]) {
      const gu = side * (gateHW + 0.13);
      f.box(s, gu, 0.015, hv - 0.065, 0.034, 0.018, 0.036, wc(P.timber));
      f.hcylV(m, hv - 0.082, hv - 0.034, gu, 0.042, 0.01, P.steelDark, 6);
    }
  });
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
  detail(f, () => {
    // Gallery railing around the lantern, shot piles and powder kegs on the gun deck
    const ry = galY + 0.02;
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      f.box(m, Math.cos(a) * 0.09, ry, Math.sin(a) * 0.09, 0.005, 0.026, 0.005, P.steelDark);
    }
    propHoop(f, 0, 0, ry + 0.026, 0.092, 0.005, P.steelDark, 8);
    if (boarded) return;
    const dr = (rCase + bwTopR) / 2;
    for (const [i, a] of [0.8, 2.36, 3.9].entries()) {
      const cu = Math.cos(a) * dr, cv = Math.sin(a) * dr;
      if (i === 1) {
        propBarrel(f, cu, cv, caseY, wc(P.wood));
      } else {
        for (const [du, y] of [[-0.009, 0], [0.009, 0], [0, 0.015]]) f.box(m, cu + du, caseY + y, cv, 0.016, 0.015, 0.016, P.steelDark);
      }
    }
  });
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

  // Sunken terracotta orchestra floor + inlaid marble center rosette medallion
  f.cyl(s, 0, plazaY, centerV, arenaR * 0.42, 0.008, wc(P.terracotta), 16);
  f.cyl(s, 0, plazaY + 0.008, centerV, arenaR * 0.21, 0.003, wc(P.marble[0]), 12);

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
      f.quad(s, pt(rIn, a0, yPrev), pt(rIn, a1, yPrev), pt(rIn, a1, yTop), pt(rIn, a0, yTop), riserCol);
      f.quad(s, pt(rOut, a0, yTop), pt(rIn, a0, yTop), pt(rIn, a1, yTop), pt(rOut, a1, yTop), col);
      if (tier === tiers - 1) {
        f.quad(s, pt(rOut, a1, plazaY), pt(rOut, a0, plazaY), pt(rOut, a0, yTop), pt(rOut, a1, yTop), riserCol);
      }
      if (i === 0) {
        f.quad(s, pt(rOut, a0, plazaY), pt(rIn, a0, plazaY), pt(rIn, a0, yTop), pt(rOut, a0, yTop), sideCol);
      }
      if (i === segs - 1) {
        f.quad(s, pt(rIn, a1, plazaY), pt(rOut, a1, plazaY), pt(rOut, a1, yTop), pt(rIn, a1, yTop), sideCol);
      }
    }
  }

  // Outer buttress pilasters + upper semicircular marble peristyle colonnade crowning the top cavea rim
  const outerR = rBase + tiers * rStep;
  const rimR = outerR - rStep * 0.35;
  const rimY = plazaY + tierHeights[2];
  const marble = wc(P.marble[0]);
  const on = lit > 0 && !boarded;
  for (let i = 1; i < 8; i++) {
    const a = Math.PI + (i / 8) * Math.PI;
    f.cyl(s, Math.cos(a) * outerR, plazaY, centerV + Math.sin(a) * outerR, 0.014, tierHeights[2], wc(P.limestone[2]), 6);
    // Upper peristyle marble column standing cleanly on the top seating gallery
    f.cyl(s, Math.cos(a) * rimR, rimY, centerV + Math.sin(a) * rimR, 0.011, 0.068, marble, 8);
    // Subtle warm finial lanterns crowning both ends of the semicircular marble peristyle at night
    if (on && (i === 1 || i === 7)) {
      const lu = Math.cos(a) * rimR, lv = centerV + Math.sin(a) * rimR;
      f.cyl(f.b.m, lu, rimY + 0.083, lv, 0.008, 0.012, wc(P.copperDark), 6);
      f.box(f.b.e, lu, rimY + 0.095, lv, 0.016, 0.016, 0.016, WARM_LAMP, { e: 2.66 });
    }
  }
  // Smooth continuous curved marble architrave ring via local polar quads (100% tangent & f.rot-invariant!)
  const archSegs = 12;
  const aStart = Math.PI + (1 / 8) * Math.PI;
  const aEnd = Math.PI + (7 / 8) * Math.PI;
  const arIn = rimR - 0.014, arOut = rimR + 0.014;
  const ay0 = rimY + 0.068, ay1 = rimY + 0.083;
  const archTop = shade(marble, 0.98), archSide = shade(marble, 0.9), archBot = shade(marble, 0.84);
  for (let i = 0; i < archSegs; i++) {
    const a0 = aStart + (i / archSegs) * (aEnd - aStart);
    const a1 = aStart + ((i + 1) / archSegs) * (aEnd - aStart);
    f.quad(s, pt(arOut, a0, ay1), pt(arIn, a0, ay1), pt(arIn, a1, ay1), pt(arOut, a1, ay1), archTop);
    f.quad(s, pt(arIn, a0, ay0), pt(arOut, a0, ay0), pt(arOut, a1, ay0), pt(arIn, a1, ay0), archBot);
    f.quad(s, pt(arIn, a0, ay0), pt(arIn, a1, ay0), pt(arIn, a1, ay1), pt(arIn, a0, ay1), archSide);
    f.quad(s, pt(arOut, a1, ay0), pt(arOut, a0, ay0), pt(arOut, a0, ay1), pt(arOut, a1, ay1), archSide);
    if (i === 0) f.quad(s, pt(arOut, a0, ay0), pt(arIn, a0, ay0), pt(arIn, a0, ay1), pt(arOut, a0, ay1), archSide);
    if (i === archSegs - 1) f.quad(s, pt(arIn, a1, ay0), pt(arOut, a1, ay0), pt(arOut, a1, ay1), pt(arIn, a1, ay1), archSide);
  }

  // Unburied skene backdrop wall + forward marble proscenium colonnade + warm stage footlights
  const skV0 = hv - 0.11, skV1 = hv - 0.05;
  const skHW = arenaR * 0.78;
  f.rbox(s, -skHW, skV0, skHW, skV1, plazaY, 0.16, stone);
  pitchedRoof(f, -skHW, skV0, skHW, skV1, plazaY + 0.16, 0.055, wc(era >= 4 ? P.copperDark : P.terracotta), {
    kind: 'gable',
    overhang: 0.012,
    trim: marble,
  });
  // Street-side arched entrance on skene +v face with warm recessed doorway lantern + orchestra stage arch
  archFace(f, s, 0, skV1, 0, 1, 0, 0.045, plazaY, plazaY + 0.1, wc(P.door), 0, 0.004);
  if (on) {
    archFace(f, f.b.e, 0, skV1, 0, 1, 0, 0.026, plazaY + 0.042, plazaY + 0.088, rgb('#ffdc98'), 2.38, 0.006);
    archFace(f, f.b.e, 0, skV0, 0, -1, 0, 0.034, plazaY + 0.01, plazaY + 0.095, rgb('#ffdc98'), 2.55, 0.004);
  }
  // Four marble proscenium columns cleanly in front of skene (orchestra side, zero overlap)
  for (let i = 0; i < 4; i++) {
    const cu = -skHW * 0.72 + (i / 3) * (skHW * 1.44);
    f.cyl(s, cu, plazaY, skV0 - 0.032, 0.013, 0.13, marble, 8);
  }
  f.rbox(s, -skHW * 0.82, skV0 - 0.048, skHW * 0.82, skV0 - 0.014, plazaY + 0.13, 0.024, marble);
  // Warm stage footlights illuminating the marble proscenium colonnade at night
  if (on) {
    for (const fu of [-skHW * 0.5, 0, skHW * 0.5]) {
      f.box(f.b.e, fu, plazaY + 0.008, skV0 - 0.054, 0.022, 0.01, 0.012, WARM_LAMP, { e: 2.66 });
    }
    brazier(f, 0, centerV, plazaY + 0.011, 0.85, true);
  }
  detail(f, () => {
    // Statues over the stage colonnade, gilded frieze medallion, radial stair risers, festival banners & Mediterranean hedges
    const mStat = wc(P.marble[1]);
    for (const du of [-skHW * 0.55, 0, skHW * 0.55]) {
      f.cyl(s, du, plazaY + 0.154, skV0 - 0.031, 0.011, 0.034, mStat, 5, 0.007);
      f.box(s, du, plazaY + 0.188, skV0 - 0.031, 0.012, 0.012, 0.012, mStat);
    }
    f.box(f.b.m, 0, plazaY + 0.138, skV0 - 0.049, skHW * 0.85, 0.008, 0.005, wc(P.gold));
    // Radial stone stair aisles ascending cleanly along each radius (local polar quads, 100% f.rot-invariant!)
    const stairCol = shade(marble, 0.94), stairSide = shade(marble, 0.86);
    for (const ang of [Math.PI * 1.25, Math.PI * 1.5, Math.PI * 1.75]) {
      for (let tier = 0; tier < tiers; tier++) {
        const sr0 = rBase + tier * rStep + 0.004;
        const sr1 = sr0 + rStep - 0.008;
        const da = 0.012 / ((sr0 + sr1) * 0.5);
        const a0 = ang - da, a1 = ang + da;
        const sy0 = plazaY + tierHeights[tier] + 0.001, sy1 = sy0 + 0.008;
        f.quad(s, pt(sr1, a0, sy1), pt(sr0, a0, sy1), pt(sr0, a1, sy1), pt(sr1, a1, sy1), stairCol);
        f.quad(s, pt(sr0, a0, sy0), pt(sr0, a1, sy0), pt(sr0, a1, sy1), pt(sr0, a0, sy1), stairSide);
        f.quad(s, pt(sr1, a1, sy0), pt(sr1, a0, sy0), pt(sr1, a0, sy1), pt(sr1, a1, sy1), stairSide);
        f.quad(s, pt(sr1, a0, sy0), pt(sr0, a0, sy0), pt(sr0, a0, sy1), pt(sr1, a0, sy1), stairSide);
        f.quad(s, pt(sr0, a1, sy0), pt(sr1, a1, sy0), pt(sr1, a1, sy1), pt(sr0, a1, sy1), stairSide);
      }
    }
    if (boarded) return;
    propBanners(f, skHW * 0.6, skV1, plazaY + 0.055, wc(P.red), 0.005, 0.09);
    for (const side of [-1, 1]) {
      f.cyl(s, side * 0.085, plazaY, hv - 0.032, 0.012, 0.032, wc(P.terracotta), 6, 0.009);
      f.box(s, side * (hu - 0.08), plazaY, -hv + 0.08, 0.06, 0.024, 0.06, wc(P.hedge));
    }
  });
}

function buildMageTower(lot: Lot): void {
  const { f, hu, hv, lit, abandoned, damaged } = lot;
  const s = f.b.s, m = f.b.m;
  const boarded = abandoned || damaged;
  const wc = (c: RGB): RGB => weatherCol(lot, c);

  // Weathered slate & dark limestone arcane observatory (zero banned/indigo hexes!)
  const plazaY = groundPlaza(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, 0, {
    col: wc(P.limestone[3]),
    curb: wc(SLATE_DEEP),
    h: 0.01,
  });

  const slateDark = wc(SLATE_DEEP);
  const slate = wc(SLATE_ROOF);
  const stone = wc(P.limestone[2]);

  const isLit = !boarded && lit > 0;
  const gold = wc(P.gold);
  const copper = wc(P.copper);
  const tealOrb = rgb('#4ce4d4');

  // Stepped octagonal basalt plinth + lower sanctum with 3 flying buttresses & solid front Gothic portal bay
  f.cyl(s, 0, plazaY, 0, 0.255, 0.032, slateDark, 8, 0.235);
  const sancY = plazaY + 0.032;
  f.cyl(s, 0, sancY, 0, 0.21, 0.16, slate, 8, 0.18);
  for (const [bu, bv, su, sv] of [[0, -0.2, 0.034, 0.072], [0.2, 0, 0.072, 0.034], [-0.2, 0, 0.072, 0.034]]) {
    f.box(s, bu, sancY, bv, su, 0.145, sv, stone);
    f.cyl(m, bu * 1.06, sancY + 0.145, bv * 1.06, 0.016, 0.044, copper, 6, 0.002);
  }
  // Solid Gothic entrance portal bay wider than archFace (0.098 > 0.076) flanked by twin copper pinnacles
  f.box(s, 0, sancY, 0.2, 0.098, 0.14, 0.076, stone);
  for (const sgn of [-1, 1]) {
    f.cyl(m, sgn * 0.04, sancY + 0.14, 0.226, 0.012, 0.038, copper, 6, 0.002);
  }
  archFace(f, s, 0, 0.238, 0, 1, 0, 0.038, sancY, sancY + 0.11, wc(P.door), 0, 0.003);
  if (isLit) {
    archFace(f, f.b.e, 0, 0.238, 0, 1, 0, 0.022, sancY + 0.052, sancY + 0.1, WARM_GLOW, 2.52, 0.006);
  }

  // Corbelled observation gallery collar with burnished gold molding & 4 corner arcane spirelets
  const galY = sancY + 0.16;
  f.cyl(s, 0, galY, 0, 0.215, 0.024, stone, 8);
  f.cyl(m, 0, galY + 0.024, 0, 0.22, 0.008, gold, 8);
  for (const [su, sv] of [[-0.145, -0.145], [0.145, -0.145], [-0.145, 0.145], [0.145, 0.145]]) {
    f.cyl(s, su, galY + 0.032, sv, 0.016, 0.055, stone, 6);
    f.cyl(m, su, galY + 0.087, sv, 0.02, 0.048, copper, 6, 0.002);
  }

  // Upper tapered octagonal spire + proud full-height steady arcane lantern-lit lancet windows (`2.50`, clear of octagon vertices!)
  const spY = galY + 0.032;
  const spH = 0.35;
  f.cyl(s, 0, spY, 0, 0.165, spH, slateDark, 8, 0.12);
  const lancetCol = isLit ? WARM_GLOW : P.winDay;
  const lancetBat = isLit ? f.b.e : s;
  for (const [nu, nv] of [[0, 1], [1, 0], [0, -1], [-1, 0]]) {
    f.box(
      lancetBat,
      nu * 0.138,
      spY + 0.05,
      nv * 0.138,
      nu === 0 ? 0.03 : 0.052,
      0.19,
      nv === 0 ? 0.03 : 0.052,
      lancetCol,
      isLit ? { e: 2.5 } : {}
    );
  }

  // Grounded gilded celestial armillary crown cradling blazing pure-hue astral turquoise-gold orb (`3.42` + `2.76` core!)
  const crownY = spY + spH;
  f.cyl(s, 0, crownY, 0, 0.138, 0.024, stone, 8);
  f.cyl(m, 0, crownY + 0.024, 0, 0.142, 0.006, gold, 8);
  const prongY = crownY + 0.03;
  for (const [pu, pv] of [[-0.088, 0], [0.088, 0], [0, -0.088], [0, 0.088]]) {
    f.box(m, pu, prongY, pv, 0.022, 0.125, 0.022, gold);
  }
  // Cross-cradle arms + gilded equatorial armillary hoop encircling the orb
  f.box(m, 0, prongY + 0.068, 0, 0.185, 0.014, 0.016, copper);
  f.box(m, 0, prongY + 0.068, 0, 0.016, 0.014, 0.185, copper);
  f.cyl(m, 0, prongY, 0, 0.015, 0.068, copper, 6);
  f.cyl(m, 0, prongY + 0.082, 0, 0.102, 0.01, gold, 12, 0.102);
  // Blazing pure-hue astral turquoise crystal orb + golden finial star atop the crown
  f.ellipsoid(
    isLit ? f.b.e : f.b.g,
    0,
    prongY + 0.092,
    0,
    0.054,
    0.068,
    0.054,
    isLit ? tealOrb : GLASS_DAY,
    10,
    6,
    isLit ? 3.42 : 0
  );
  if (isLit) {
    f.box(f.b.e, 0, prongY + 0.162, 0, 0.022, 0.022, 0.022, rgb('#ffe89a'), { e: 2.76 });
  }

  if (!boarded) {
    brazier(f, -0.24, 0.24, plazaY, 0.85, lit > 0);
    brazier(f, 0.24, 0.24, plazaY, 0.85, lit > 0);
  }
  detail(f, () => {
    // Glowing inlaid bronze-and-teal astrolabe rune ring + luminous grown teal crystal clusters
    for (let i = 0; i < 8; i++) {
      const a = ((i + 0.5) / 8) * Math.PI * 2;
      const cu = Math.cos(a) * 0.32, cv = Math.sin(a) * 0.32;
      f.flat(isLit ? f.b.e : s, cu - 0.02, cv - 0.02, cu + 0.02, cv + 0.02, plazaY + 0.002, isLit ? rgb('#52d8c8') : wc(P.copperDark), isLit ? 3.22 : 0);
    }
    if (boarded) return;
    const crystal = isLit ? rgb('#5ae0d0') : wc(rgb('#5fb7ad'));
    const cBat = isLit ? f.b.e : m;
    for (const [du, dv, h] of [[0, 0, 0.088], [0.026, 0.012, 0.054], [-0.022, 0.018, 0.042]]) {
      f.cyl(cBat, -hu + 0.11 + du, plazaY, hv - 0.12 + dv, 0.016, h, crystal, 4, 0, undefined, isLit ? 3.18 : 0);
    }
  });
}

function buildRuins(lot: Lot): void {
  const { f, hu, hv, r, lit } = lot;
  const s = f.b.s;
  const wc = (c: RGB): RGB => weatherCol(lot, c);

  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(P.concrete[3]), 0, 0.008);
  const stone = wc(P.limestone[3]);

  if (lot.t.ruinKind === 'archaeological_park') {
    const sandPath = wc(rgb('#c8b693'));
    const timber = wc(P.timber);
    const canopy = wc(rgb('#dfd2b5'));
    const postRope = wc(rgb('#a16207'));
    pad(f, -hu + 0.04, -hv + 0.04, hu - 0.04, hv - 0.04, wc(P.lawnDark), 0.008, 0.005);
    // Preserved L-wall & column remains with non-overlapping interpretive gravel paths
    pad(f, -0.07, -hv + 0.06, 0.07, hv - 0.06, sandPath, 0.013, 0.005);
    pad(f, -hu + 0.06, -0.07, -0.07, 0.07, sandPath, 0.013, 0.005);
    pad(f, 0.07, -0.07, hu - 0.06, 0.07, sandPath, 0.013, 0.005);
    f.rbox(s, -hu + 0.1, -hv + 0.1, -0.04, -hv + 0.19, 0.013, 0.125, stone);
    f.rbox(s, -hu + 0.1, -hv + 0.19, -hu + 0.19, -0.04, 0.013, 0.105, shade(stone, 0.94));
    f.cyl(s, 0.17, 0.013, -0.17, 0.034, 0.16, wc(P.limestone[1]), 8);
    // Shade awning & excavation viewing deck on +u/-v quadrant
    for (const [ax, az] of [[0.11, 0.11], [0.33, 0.11], [0.11, 0.31], [0.33, 0.31]] as const) {
      f.box(s, ax, 0.013, az, 0.016, 0.145, 0.016, timber);
    }
    f.box(s, 0.22, 0.158, 0.21, 0.26, 0.014, 0.24, canopy);
    // Interpretive placard lectern
    f.box(s, -0.14, 0.013, 0.16, 0.016, 0.055, 0.016, timber);
    f.box(s, -0.14, 0.068, 0.16, 0.072, 0.012, 0.046, wc(P.limestone[2]));
    // Post-and-rope stanchions framing the relic perimeter (non-overlapping rail ends)
    detail(f, () => {
      for (const [px, pz] of [[-0.28, 0.28], [-0.08, 0.28], [-0.28, 0.08]] as const) {
        f.box(s, px, 0.013, pz, 0.014, 0.042, 0.014, postRope);
      }
      f.box(s, -0.18, 0.046, 0.28, 0.186, 0.006, 0.006, canopy);
      f.box(s, -0.28, 0.046, 0.18, 0.006, 0.006, 0.186, canopy);
    });
    if (lit > 0) {
      f.box(f.b.e, -hu + 0.15, 0.018, -hv + 0.22, 0.022, 0.014, 0.022, WARM_LAMP, { e: 2.75 });
      f.box(f.b.e, 0.17, 0.018, -0.12, 0.022, 0.014, 0.022, WARM_LAMP, { e: 2.75 });
    }
    return;
  }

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

  if (lot.t.terrain === 'scorched' || lot.t.ruinKind === 'collapsed') {
    // Freshly burned-down building skeleton: 4-value contrast with PBR-safe (>=22% lum) albedos.
    const ashDark = rgb('#3f3a36');
    const ashLight = rgb('#8c857c');
    const sootWall = rgb('#4d443f');
    const rawBrick = rgb('#8c5342');
    const charTimber = rgb('#3a332f');
    pad(f, -hu + 0.025, -hv + 0.025, hu - 0.025, hv - 0.025, ashDark, 0.008, 0.006);
    // Offset pale wood-ash drift pad so the floor reads clearly in daylight & moonlight
    pad(f, -hu + 0.11, -hv + 0.11, hu - 0.13, hv - 0.12, ashLight, 0.014, 0.004);
    // Taller stepped corner shell + broken chimney/gable pier on back-left corner with notched window gap
    f.rbox(s, -hu + 0.06, -hv + 0.06, -hu + 0.16, -hv + 0.15, 0.014, 0.256, sootWall);
    f.rbox(s, -hu + 0.16, -hv + 0.06, -0.02, -hv + 0.14, 0.014, 0.166, sootWall);
    // Snapped lower course with exposed raw interior brick cap
    f.rbox(s, -0.02, -hv + 0.06, 0.14, -hv + 0.14, 0.014, 0.078, sootWall);
    f.rbox(s, -0.02, -hv + 0.06, 0.14, -hv + 0.14, 0.092, 0.014, rawBrick);
    // Left return wall with notched window sill gap
    f.rbox(s, -hu + 0.06, -hv + 0.15, -hu + 0.14, -0.02, 0.014, 0.076, sootWall);
    f.rbox(s, -hu + 0.06, -0.02, -hu + 0.14, 0.13, 0.014, 0.146, sootWall);
    f.rbox(s, -hu + 0.06, -0.02, -hu + 0.14, 0.13, 0.16, 0.014, rawBrick);
    // Opposite low shattered front-right corner stub
    f.rbox(s, 0.09, hv - 0.15, hu - 0.07, hv - 0.07, 0.014, 0.078, shade(rawBrick, 0.85));
    // Tiered central collapse rubble heap (soot base -> exposed brick slab -> pale ash chunks)
    f.box(s, 0.02, 0.018, 0.02, 0.25, 0.034, 0.23, sootWall, { rotY: 0.22 });
    f.box(s, -0.03, 0.052, -0.01, 0.16, 0.026, 0.15, rawBrick, { rotY: -0.38 });
    // Fallen charred roof beams at staggered non-coplanar heights
    f.hcylU(s, -0.19, 0.15, -0.04, 0.082, 0.015, charTimber, 6);
    f.hcylV(s, -0.14, 0.17, 0.08, 0.096, 0.014, shade(charTimber, 1.25), 6);
    detail(f, () => {
      for (let i = 0; i < 6; i++) {
        const cu = -0.25 + r(660 + i) * 0.5;
        const cv = -0.22 + r(665 + i) * 0.44;
        const col = i % 3 === 0 ? ashLight : i % 3 === 1 ? rawBrick : shade(sootWall, 1.1);
        f.box(s, cu, 0.018, cv, 0.044, 0.024, 0.034, col, { rotY: r(670 + i) * 1.8 });
      }
    });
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
  // Grass and moss reclaiming the floor
  for (const [mu0, mv0, mu1, mv1] of [[-0.06, -0.14, 0.2, -0.03], [-0.3, 0.2, -0.04, 0.34], [0.2, 0.02, 0.34, 0.2]]) paint(f, mu0, mv0, mu1, mv1, 0.0105, wc(rgb('#8d9b5a')));
  // Mossy rubble & wild tree
  f.dome(s, -0.18, 0.008, 0.25, 0.042, P.hedge, 6, 2, 0.9);
  f.box(s, 0.24, 0.008, 0.26, 0.055, 0.026, 0.045, shade(stone, 0.86), { rotY: 0.4 });
  f.tree(0.18, -0.02, 0.52, r(3));
  detail(f, () => {
    // Excavation grid stakes & plank walkway once funded
    if (lot.t.excavated) {
      const stakeCol = wc(P.timber);
      for (const [sx, sz] of [[-0.24, -0.2], [0.24, -0.2], [-0.24, 0.22], [0.24, 0.22]] as const) {
        f.box(s, sx, 0.008, sz, 0.016, 0.068, 0.016, stakeCol);
      }
      f.box(s, 0, 0.012, 0.18, 0.42, 0.008, 0.048, shade(stakeCol, 1.15));
    }
    // Scattered fallen ashlar and weed tufts
    for (let i = 0; i < 3; i++) {
      const cu = -0.26 + r(640 + i) * 0.3, cv = -0.1 + i * 0.09;
      f.box(s, cu, 0.008, cv, 0.03, 0.018, 0.024, shade(stone, 0.9), { rotY: r(643 + i) * 1.5 });
    }
    for (let i = 0; i < 3; i++) f.cyl(s, 0.06 + r(646 + i) * 0.22, 0.008, 0.22 + i * 0.05, 0.016, 0.026, wc(P.hedge), 4, 0);
  });
}

/* ------------------------------------------------------------------------------------------ */
/* AD6 civic alternative designs (docs/art-direction/ad6_civic_waterfront.md)                   */
/* Each keeps its type's identity cue (flag/clock, red bays, blue lamp, red cross, bell, dome,   */
/* sanctuary glow) and changes massing + palette, so repeats read as siblings, not clones.      */
/* ------------------------------------------------------------------------------------------ */

/** Town hall B: brick civic hall with a front belfry tower and copper spire. */
function townHallBelfry(lot: Lot, plazaY: number): void {
  const { f, hu, hv, era, lit, abandoned, damaged, scorched, civCol } = lot;
  const s = f.b.s;
  const boarded = abandoned || damaged || scorched;
  const on = lit > 0 && !boarded;
  const wc = (c: RGB): RGB => weatherCol(lot, c);
  const seed = lot.tx * 71 + lot.ty + 5;
  const wall = wc(era >= 5 ? LIME_HI : BRICK);
  const trim = wc(era >= 5 ? P.marble[2] : LIME_HI);
  const roof = wc(SLATE_DEEP);
  const copper = wc(TEAL);

  const u0 = -hu + 0.08, u1 = hu - 0.08, v0 = -hv + 0.12, v1 = hv - 0.26;
  const floors = hu >= 0.85 && hv >= 0.85 ? 4 : 3;
  let topY = 0;
  floodWash(lot, FLOOD_WASH_E, () => {
    topY = windowedBlock(f, u0, v0, u1, v1, plazaY, floors, {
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
  });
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
  floodWash(lot, FLOOD_CROWN_E, (bat) => f.rbox(bat, -tw, tv0, tw, tv1, plazaY, towerTop - plazaY, wall, { top: trim }));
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
  floodWash(lot, FLOOD_CROWN_E, (bat) => f.hip(bat, 0, towerTop, tcv, tw * 2 + 0.03, tv1 - tv0 + 0.03, 0.26, copper));
  f.cyl(f.b.m, 0, towerTop + 0.26, tcv, 0.005, 0.06, P.gold, 4);

  // Arched entrance at the tower foot with a two-step stoop
  floodWash(lot, FLOOD_WASH_E, (bat) => f.rbox(bat, -0.07, tv1 - 0.002, 0.07, tv1 + 0.045, plazaY, 0.012, shade(trim, 0.9)));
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
  detail(f, () => {
    // Entrance handrails, banners either side of the belfry, notice board, flower tubs and bollards
    for (const side of [-1, 1]) propRail(f, side * 0.08, tv1 + 0.006, side * 0.08, tv1 + 0.044, plazaY, P.steelDark);
    if (boarded) return;
    for (const side of [-1, 1]) {
      const bu = side * (tw + 0.05);
      f.face(s, bu, v1, 0, 1, -0.017, 0.017, topY - 0.15, topY - 0.04, civCol, 0, 0.017);
      f.face(s, bu, v1, 0, 1, -0.008, 0.008, topY - 0.09, topY - 0.068, P.gold, 0, 0.02);
      f.box(s, side * (hu - 0.1), plazaY, v1 + 0.05, 0.05, 0.018, 0.034, trim, { top: wc(P.hedge) });
    }
    propNotice(f, -(tw + 0.15), v1 + 0.07, plazaY, wc(P.wood), wc(P.white));
    propBollards(f, [[-0.17, hv - 0.025], [-0.095, hv - 0.025], [0.095, hv - 0.025], [0.17, hv - 0.025]], plazaY, wc(P.steelDark));
    // Statue, lion pair at the tower door, window-box beds along the hall front and roof ventilators
    statue(f, hu - 0.06, v1 + 0.085, plazaY, 1.1, wc(P.copper), trim);
    statue(f, -hu + 0.06, v1 + 0.085, plazaY, 1.1, wc(P.copper), trim);
    for (const side of [-1, 1]) {
      guardian(f, side * 0.115, tv1 + 0.028, plazaY, trim, 0.85);
      gardenBed(f, side * (tw + 0.15), v1 + 0.022, plazaY, 0.14, 0.03, wc(rgb('#c9566a')), trim);
      roofLantern(f, side * (hu - 0.2), (v0 + v1) / 2, topY + 0.075, 0.024, wall, copper);
    }
    bunting(f, -0.3, -0.12, hv - 0.11, plazaY, 0.13, [wc(civCol), wc(P.white), wc(P.gold)]);
  });
}

/** Fire station B: cream brick, hose tower on the left, three square bays, flat parapet roof. */
function fireStationCream(lot: Lot): void {
  const { f, hu, hv, lit, abandoned, damaged } = lot;
  const s = f.b.s, m = f.b.m;
  const boarded = abandoned || damaged;
  const wc = (c: RGB): RGB => weatherCol(lot, c);
  const seed = lot.tx * 103 + lot.ty + 3;
  const u0 = -hu + MARGIN, u1 = hu - MARGIN, v0 = -hv + MARGIN, v1 = fireHallFront(lot);
  const brick = wc(CIV.creamBrick);
  const trim = wc(CIV.creamBrickTrim);
  const red = wc(CIV.fireRed);
  const towerW = Math.min(0.2, (u1 - u0) * 0.25);
  const tU1 = u0 + towerW;
  const mainU0 = tU1 + 0.004;
  const fh = 0.13;

  const hallTop = windowedBlock(f, mainU0, v0, u1, v1, 0.008, 2, {
    wall: brick,
    trim,
    roof: wc(P.flatRoof[0]),
    bayW: 0.16,
    lit,
    boarded,
    blind: [3],
    entrance: false,
    floorH: fh,
    parapet: false,
  }, seed);
  ringBand(f, mainU0, v0, u1, v1, 0.008 + fh, 0.012, 0.006, red);

  // Three square apparatus bays with white surrounds and panelled red doors, each under its own red vault
  const span = u1 - mainU0;
  const bayHW = Math.min(isCompound(lot) ? 0.14 : 0.07, (span / 3) * 0.36);
  const bays: number[] = [];
  for (let i = 0; i < 3; i++) bays.push(mainU0 + span * ((i + 0.5) / 3));
  for (const gu of bays) {
    f.barrelV(s, gu - span / 6 + 0.008, gu + span / 6 - 0.008, v0 + 0.006, v1 + 0.006, hallTop, Math.min(0.11, span * 0.13), red, 6, 0, trim);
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

  fireApron(lot, bays, bayHW, v1);
  if (!boarded) lampPost(f, u0 + 0.04, hv - 0.05, 0.008, 0.085, lit > 0);
  drillYard(lot, (u0 + tU1) / 2 - 0.006, tV1 + 0.012);
  detail(f, () => {
    // Flame shield over the middle door, "name board" over the bays and lanterns on the piers
    wallEmblem(f, bays[1], v1, 0, 1, 0, 0.008 + fh + 0.072, 0.03, 'fire', 0.02);
    signBoard(f, (bays[1] + bays[2]) / 2, v1, 0, 1, -0.085, 0.085, 0.008 + fh + 0.016, 0.008 + fh + 0.044, red, trim, 7, 0.018);
    if (!boarded) for (const d of [-1, 1]) wallLantern(f, bays[1] + d * span / 6, v1, 0, 1, 0, 0.085, lit > 0);
    propLadder(f, tCU, tV1, 0, 1, 0.012, tTop - 0.01, P.steelDark, 0.009);
    for (const du of [-0.036, 0.032]) f.face(s, tCU + du, tV1, 0, 1, -0.006, 0.006, tTop - 0.19, tTop - 0.05, wc(P.stucco[2]), 0, 0.011);
    if (boarded) return;
    propHydrant(f, u1 - 0.022, hv - 0.045, 0.008);
    flagPole(f, u1 - 0.1, hv - 0.04, 0.008, 0.17, lot.civCol);
  });
}

/** Fire station C (era >= 4): concrete hall, red fascia, glazed bays and a red lattice drill tower. */
function fireStationModern(lot: Lot): void {
  const { f, hu, hv, lit, abandoned, damaged } = lot;
  const s = f.b.s, m = f.b.m;
  const boarded = abandoned || damaged;
  const on = lit > 0 && !boarded;
  const wc = (c: RGB): RGB => weatherCol(lot, c);
  const seed = lot.tx * 103 + lot.ty + 7;
  const u0 = -hu + MARGIN, u1 = hu - MARGIN, v0 = -hv + MARGIN, v1 = fireHallFront(lot);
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
  // Red roof deck with a white-curbed skylight running back from each bay
  f.rbox(s, u0 + 0.045, v0 + 0.045, mainU1 - 0.045, v1 - 0.045, topY, 0.012, shade(red, 0.8), { top: red });
  for (const k of [0.27, 0.73]) {
    const cu = u0 + (mainU1 - u0) * k, hw = (mainU1 - u0) * 0.1;
    f.rbox(s, cu - hw, v0 + 0.09, cu + hw, v1 - 0.09, topY + 0.012, 0.014, wc(P.white));
    f.rbox(f.b.g, cu - hw + 0.016, v0 + 0.106, cu + hw - 0.016, v1 - 0.106, topY + 0.026, 0.012, GLASS_VAULT);
  }

  // Two wide glazed apparatus bays in red frames (warm glow inside when lit)
  const span = mainU1 - u0;
  const bayHW = Math.min(isCompound(lot) ? 0.18 : 0.1, span * 0.2);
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

  fireApron(lot, [u0 + span * 0.27, u0 + span * 0.73], bayHW, v1);
  if (!boarded) lampPost(f, u1 - 0.04, hv - 0.05, 0.008, 0.085, lit > 0);
  drillYard(lot, (mainU1 + u1) / 2 + 0.008, dV1 + 0.016);
  detail(f, () => {
    // Flame shield between the bays, hose-drying lines down the drill tower and roof vents
    wallEmblem(f, u0 + span * 0.5, v1, 0, 1, 0, 0.008 + fh + 0.07, 0.032, 'fire', 0.02);
    for (const du of [-0.032, 0.022, 0.034]) f.box(s, (dU0 + u1) / 2 + du, 0.09 + (du > 0 ? 0.08 : 0), dV1 + 0.002, 0.009, H - 0.16 - (du > 0 ? 0.08 : 0), 0.004, wc(P.stucco[2]));
    skylight(f, u0 + span * 0.5, v0 + 0.085, topY + 0.012, 0.09, 0.05, wc(P.white));
    propLadder(f, (dU0 + u1) / 2, dV1, 0, 1, 0.02, 0.02 + H, P.steelDark, 0.004);
    if (boarded) return;
    propHydrant(f, u0 + 0.022, hv - 0.045, 0.008);
    flagPole(f, u1 - 0.12, hv - 0.04, 0.008, 0.17, lot.civCol);
  });
}

/** A street-facing wall gable carrying a large police shield: it breaks up a plain hip roof and names the building. */
function policeGable(f: Frame, vFront: number, eaveY: number, wall: RGB, cap: RGB): void {
  detail(f, () => {
    f.rbox(f.b.s, -0.07, vFront - 0.078, 0.07, vFront, eaveY, 0.076, wall);
    f.gable(f.b.s, 0, eaveY + 0.076, vFront - 0.039, 0.156, 0.078, 0.044, cap, false, 0.002);
    wallEmblem(f, 0, vFront, 0, 1, 0, eaveY + 0.04, 0.029, 'police', 0.003);
  });
}

/** Police B (era >= 3): three-storey brick precinct, blue hip roof, conical corner turret, blue lamps. */
function policeTurret(lot: Lot, plazaY: number, u0: number, v0: number, u1: number, v1: number): void {
  const { f, hv, lit, abandoned, damaged } = lot;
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
  chequerBand(f, u0, v0, u1, v1, topY - 0.036, 0.03);
  policeGable(f, v1 + 0.019, topY + 0.002, trim, wc(POLICE_BLUE));

  // Corner turret (8-sided, so none of its faces lines up with the block's walls) with a blue cone
  const tr = Math.min(0.075, (u1 - u0) * 0.11);
  const tcu = u0 + tr * 0.4, tcv = v1 - tr * 0.4;
  f.cyl(s, tcu, plazaY, tcv, tr, topY + 0.06 - plazaY, brick, 8, tr, trim);
  f.cyl(s, tcu, topY + 0.02, tcv, tr + 0.008, 0.016, trim, 8);
  f.cyl(s, tcu, topY + 0.06, tcv, tr + 0.012, 0.14, roof, 8, 0);
  f.cyl(m, tcu, topY + 0.2, tcv, 0.004, 0.04, P.gold, 4);

  emitFrontEntry(f, 0, v1, plazaY, 0.046, 0.095, trim, wc(P.door));
  blueLamps(f, 0.078, v1 + 0.032, plazaY, on);
  detail(f, () => {
    // Crest and name board over the door, a second turret-side lantern, chimneys and a roof vent on the hip
    wallEmblem(f, 0, v1, 0, 1, 0, plazaY + FLOOR_H + 0.052, 0.033, 'police', 0.02);
    signBoard(f, 0, v1, 0, 1, -0.09, 0.09, plazaY + 0.128, plazaY + 0.156, wc(POLICE_BLUE), P.white, 6, 0.018);
    chimneyPot(f, u1 - 0.12, v0 + 0.14, topY + 0.022, 0.085, brick, trim);
    chimneyPot(f, u0 + 0.14, v0 + 0.14, topY + 0.022, 0.085, brick, trim);
    roofLantern(f, 0, (v0 + v1) / 2, topY + 0.074, 0.03, trim, roof, 0.035);
    emblemSign(f, 0.12, hv - 0.045, plazaY, 'police', 0.02);
  });

  if (!boarded) {
    policeCar(f, u1 - 0.09, v1 + 0.06, plazaY, true, lit > 0);
    policeBays(lot, plazaY, v1, [u0 + 0.145, u1 - 0.09]);
    lampPost(f, u1 - 0.04, v1 + 0.05, plazaY, 0.085, lit > 0);
    detail(f, () => policeYard(lot, plazaY, u0 + 0.015, u1, v1));
  }
}

/** Hospital A on a 2x2 or larger lot: a cross-shaped ward block on a garden podium, helipad over the crossing. */
function hospitalCrossWards(lot: Lot, plazaY: number): void {
  const { f, hu, hv, level, lit, abandoned, damaged } = lot;
  const s = f.b.s;
  const boarded = abandoned || damaged;
  const on = lit > 0 && !boarded;
  const wc = (c: RGB): RGB => weatherCol(lot, c);
  const seed = lot.tx * 79 + lot.ty + 41;
  const white = wc(P.white);
  const trim = wc(P.limestone[2]);
  const u0 = -hu + MARGIN, u1 = hu - MARGIN, v0 = -hv + MARGIN;
  const pv1 = hv - MARGIN - 0.1;

  const pTop = windowedBlock(f, u0, v0, u1, pv1, plazaY, 1, {
    wall: white, trim: wc(P.concrete[1]), roof: wc(rgb('#b8c9c6')), bayW: 0.16, lit, boarded, clutter: false, floorH: FLOOR_H * 1.2,
  }, seed);

  const cv = (v0 + pv1) / 2;
  const armHalf = Math.min(0.27, hu * 0.27);
  const endU = hu - 0.2, wv0 = v0 + 0.06, wv1 = pv1 - 0.08;
  const ward = { wall: wc(P.modern[0]), trim, roof: wc(rgb('#c4d2cf')), win: GLASS_DAY, lit, boarded, piers: true, entrance: false, clutter: false };
  const midTop = windowedBlock(f, -armHalf, wv0, armHalf, wv1, pTop, 3 + level, ward, seed + 1);
  const armL = windowedBlock(f, -endU, cv - armHalf, -armHalf - 0.004, cv + armHalf, pTop, 2 + level, { ...ward, blind: [1] }, seed + 2);
  const armR = windowedBlock(f, armHalf + 0.004, cv - armHalf, endU, cv + armHalf, pTop, 2 + level, { ...ward, blind: [3] }, seed + 3);
  const armMid = (endU + armHalf) / 2;
  const cr = Math.min((endU - armHalf) * 0.3, armHalf * 0.55);
  roofCross(f, -armMid, cv, armL, cr, white, on);
  roofCross(f, armMid, cv, armR, cr, white, on);

  // Red cross over the main doors (subtle steady night readability when powered)
  const markBat = on ? f.b.e : s;
  const markE = on ? { e: 3.24 } : {};
  const crossV = wv1 + 0.008;
  f.box(s, 0, midTop - 0.17, crossV, 0.17, 0.17, 0.012, white);
  f.box(markBat, 0, midTop - 0.155, crossV + 0.009, 0.044, 0.14, 0.006, P.red, markE);
  for (const side of [-1, 1]) f.box(markBat, side * 0.046, midTop - 0.107, crossV + 0.009, 0.048, 0.044, 0.006, P.red, markE);

  // Big helipad over the crossing
  const hR = armHalf * 0.86;
  f.cyl(s, 0, midTop, cv, hR, 0.048, wc(P.concrete[0]), 14);
  const hY = midTop + 0.048;
  const barLen = hR * 1.05, barOff = hR * 0.34;
  for (const side of [-1, 1]) f.box(markBat, side * barOff, hY, cv, 0.036, 0.005, barLen, P.red, markE);
  f.box(markBat, 0, hY, cv, barOff * 2 - 0.036, 0.005, 0.034, P.red, markE);
  for (const side of [-1, 1]) {
    const bu = side * hR * 0.66, bv = cv + side * hR * 0.66;
    f.box(on ? f.b.e : s, bu, hY, bv, 0.018, 0.014, 0.018, on ? BEACON : P.steelDark, on ? { e: 1 } : {});
  }
  detail(f, () => propHoop(f, 0, cv, hY - 0.012, hR + 0.003, 0.007, ROAD_YELLOW));

  // Healing gardens in the four corners of the podium roof
  const sedum = wc(rgb('#4c8544'));
  for (const [ga, gb] of [[u0 + 0.05, -armHalf - 0.06], [armHalf + 0.06, u1 - 0.05]] as Array<[number, number]>) {
    for (const [va, vb] of [[v0 + 0.05, cv - armHalf - 0.06], [cv + armHalf + 0.06, pv1 - 0.05]] as Array<[number, number]>) {
      if (gb - ga > 0.12 && vb - va > 0.12) f.rbox(s, ga, va, gb, vb, pTop + 0.002, 0.014, white, { top: sedum });
    }
  }

  // Ambulance canopy, waiting ambulances and the marked emergency bay
  const canHalf = 0.2;
  const canY = plazaY + FLOOR_H * 1.15;
  f.rbox(s, -canHalf, pv1 - 0.002, canHalf, pv1 + 0.07, canY, 0.018, wc(P.red));
  for (const cu of [-canHalf + 0.02, canHalf - 0.02]) f.cyl(f.b.m, cu, plazaY, pv1 + 0.055, 0.009, canY - plazaY, P.steel, 6);
  if (on) f.box(f.b.e, 0, canY + 0.004, pv1 + 0.072, canHalf * 1.1, 0.01, 0.004, WARM_LAMP, { e: 1 });
  if (boarded) return;
  lampPost(f, -hu + 0.07, hv - 0.05, plazaY, 0.085, lit > 0);
  lampPost(f, hu - 0.07, hv - 0.05, plazaY, 0.085, lit > 0);
  detail(f, () => {
    propAmbulance(f, -canHalf - 0.16, hv - 0.075, plazaY, white);
    propAmbulance(f, canHalf + 0.16, hv - 0.075, plazaY, white);
    for (const side of [-1, 1]) propLine(f, side * (canHalf + 0.02) - 0.004, pv1 + 0.006, side * (canHalf + 0.02) + 0.004, hv - 0.025, plazaY, ROAD_YELLOW);
  });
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
  const topR = slab(R, 2 + level, seed + 2, false);

  // Glass skybridge between the slabs (ends buried 0.01 inside each slab)
  const bcv = (tv0 + tv1) / 2;
  const bY = pTop + FLOOR_H * 1.1;
  f.rbox(f.b.m, L[1] - 0.01, bcv - 0.05, R[0] + 0.01, bcv + 0.05, bY - 0.008, 0.008, P.steel);
  f.rbox(f.b.g, L[1] - 0.01, bcv - 0.046, R[0] + 0.01, bcv + 0.046, bY, FLOOR_H * 0.85, GLASS_VAULT);

  // Green roof between and in front of the slabs
  pad(f, L[1] + 0.004, tv0 + 0.01, R[0] - 0.004, bcv - 0.06, P.lawn, pTop, 0.006);
  pad(f, u0 + 0.03, tv1 + 0.012, u1 - 0.03, pv1 - 0.03, shade(P.lawn, 0.92), pTop, 0.006);

  // Red cross plaque on the lower slab (subtle steady night readability when powered)
  const markBat = on ? f.b.e : s;
  const markE = on ? { e: 3.24 } : {};
  const rcu = (R[0] + R[1]) / 2;
  f.box(s, rcu, topR - 0.11, tv1 + 0.008, 0.125, 0.125, 0.012, white);
  const crossV = tv1 + 0.016;
  f.box(markBat, rcu, topR - 0.152, crossV, 0.028, 0.088, 0.006, P.red, markE);
  f.box(markBat, rcu - 0.029, topR - 0.122, crossV, 0.03, 0.028, 0.006, P.red, markE);
  f.box(markBat, rcu + 0.029, topR - 0.122, crossV, 0.03, 0.028, 0.006, P.red, markE);

  // Helipad on the taller slab
  const lcu = (L[0] + L[1]) / 2;
  const hR = Math.min(isCompound(lot) ? 0.3 : 0.13, (L[1] - L[0]) * 0.4, (tv1 - tv0) * 0.36);
  // Red cross painted on the lower ward's roof (subtle steady night readability when powered)
  roofCross(f, (R[0] + R[1]) / 2, (tv0 + tv1) / 2, topR, Math.min((R[1] - R[0]) * 0.26, (tv1 - tv0) * 0.2), white, on);
  f.cyl(s, lcu, topL, bcv, hR, 0.048, wc(P.concrete[0]), 12);
  const hY = topL + 0.048;
  const barLen = hR * 0.65, barOff = hR * 0.28;
  f.box(markBat, lcu - barOff, hY, bcv, 0.018, 0.005, barLen, P.red, markE);
  f.box(markBat, lcu + barOff, hY, bcv, 0.018, 0.005, barLen, P.red, markE);
  f.box(markBat, lcu, hY, bcv, barOff * 2 - 0.018, 0.005, 0.018, P.red, markE);
  const bOff = hR * 0.68;
  for (const [bu, bv] of [[lcu - bOff, bcv - bOff], [lcu + bOff, bcv + bOff]]) {
    f.box(f.b.m, bu, hY, bv, 0.018, 0.006, 0.018, P.steelDark);
    f.box(on ? f.b.e : s, bu, hY + 0.006, bv, 0.014, 0.012, 0.014, on ? BEACON : P.steelDark, on ? { e: 1 } : {});
  }

  if (!boarded) {
    lampPost(f, -hu + 0.07, hv - 0.05, plazaY, 0.085, lit > 0);
    lampPost(f, hu - 0.07, hv - 0.05, plazaY, 0.085, lit > 0);
  }
  detail(f, () => {
    propHoop(f, lcu, bcv, hY - 0.012, hR + 0.003, 0.007, ROAD_YELLOW);
    if (boarded) return;
    // Ambulance waiting under the canopy, marked bay, bollards and bicycles
    propAmbulance(f, 0, pv1 + 0.034, plazaY, white);
    for (const side of [-1, 1]) propLine(f, side * (canHalf + 0.012) - 0.003, pv1 + 0.004, side * (canHalf + 0.012) + 0.003, hv - 0.025, plazaY, ROAD_YELLOW);
    propBollards(f, [[-canHalf - 0.032, hv - 0.032], [canHalf + 0.032, hv - 0.032]], plazaY, wc(P.steelDark));
    propBikeRack(f, -canHalf - 0.13, hv - 0.044, plazaY);
    propCrossSign(f, canHalf + 0.12, hv - 0.044, plazaY);
    signBoard(f, 0, pv1 + 0.055, 0, 1, -canHalf * 0.8, canHalf * 0.8, canY + 0.02, canY + 0.046, wc(P.red), white, 6, 0.002);
    for (const side of [-1, 1]) urn(f, side * (canHalf + 0.028), pv1 + 0.02, plazaY, trim, 1.2);
    stretcher(f, canHalf + 0.085, pv1 + 0.018, plazaY);
    wallEmblem(f, -canHalf - 0.11, pv1, 0, 1, 0, plazaY + 0.078, 0.032, 'medical', 0.022);
  });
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
  // Barrel roof so the gym reads as a gym beside the pitched classroom range
  f.barrelV(s, wu0 - 0.004, wu1 + 0.004, vSplit + 0.004, v1 + 0.012, gymTop, Math.min(0.14, wW * 0.28), wc(rgb('#7f9aab')), 8, 0, shade(brick, 0.97));

  // Schoolyard in the open corner
  const yu0 = flip ? u0 : wu1 + 0.006;
  const yu1 = flip ? wu0 - 0.006 : u1;
  const ycu = (yu0 + yu1) / 2;
  pad(f, yu0, vSplit + 0.006, yu1, v1 + 0.02, wc(rgb('#b9b2a4')), plazaY, 0.004);
  emitFrontEntry(f, ycu, vSplit, plazaY, 0.04, 0.09, trim, wc(P.door));
  const courtTop = sportsCourt(f, yu0 + 0.025, vSplit + 0.065, yu1 - 0.025, v1 + 0.01, plazaY + 0.004, wc(COURT_BLUE));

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
    hoop(f, ycu, vSplit + 0.09, courtTop, 1);
    f.tree(flip ? hu - 0.09 : -hu + 0.09, hv - 0.06, 0.42, r(1));
    lampPost(f, ycu, hv - 0.05, plazaY, 0.08, lit > 0);
    flagPole(f, flip ? -hu + 0.08 : hu - 0.08, hv - 0.06, plazaY, 0.16, civCol);
    detail(f, () => {
      // Bicycle rack by the doors and a street railing
      propBikeRack(f, ycu + (flip ? -0.14 : 0.14), vSplit + 0.032, plazaY + 0.004);
      // Swings and a sandpit by the classroom wall, the crest on the gym and a flower bed under its windows
      swingSet(f, ycu + (flip ? 0.165 : -0.165), vSplit + 0.033, plazaY + 0.004);
      sandpit(f, ycu + (flip ? -0.2 : 0.2), v1 - 0.02, plazaY + 0.004, 0.07, 0.055);
      wallEmblem(f, (wu0 + wu1) / 2, v1, 0, 1, 0, plazaY + 0.178, 0.032, 'school', 0.02);
      gardenBed(f, (wu0 + wu1) / 2, v1 + 0.024, plazaY, wW * 0.72, 0.03, wc(rgb('#e3b23c')), trim);
      bunting(f, yu0 + 0.035, yu1 - 0.035, v1 + 0.004, plazaY, 0.11, [wc(P.red), wc(P.gold), wc(COURT_BLUE)]);
      const rail = wc(P.steelDark);
      propRailing(f, -hu + 0.035, ycu - 0.06, hv - 0.026, plazaY, rail);
      propRailing(f, ycu + 0.06, hu - 0.035, hv - 0.026, plazaY, rail);
    });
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
  const roofCol = wc(SLATE_DEEP);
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
    dormers: hu >= 0.8 ? 4 : 2,
    lit: boarded ? 0 : lit,
    seed,
    trim,
    gableWall: wall,
    chimney: ridgeChimney(u0, v0, u1, backV1, wall, { kind: 'gable', avoidU: [-tw - 0.06, tw + 0.06] }),
  });
  for (const [wa, wb, wt] of [[u0 + 0.004, u0 + wingW, wTopL], [u1 - wingW, u1 - 0.004, wTopR]] as Array<[number, number, number]>) {
    pitchedRoof(f, wa, backV1 + 0.002, wb, v1, wt, 0.11, roofCol, {
      kind: 'gable', ridgeU: false, overhang: 0.012, dormers: v1 - backV1 >= 0.42 ? 2 : 0, lit: boarded ? 0 : lit, seed: seed + 17, trim, gableWall: shade(wall, 0.97),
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

  // Gothic ivy trellises, ridge finials, cloister sconces & sandstone buttresses on flanking collegiate wings
  const gothicIvy = wc(rgb('#2a5a2d'));
  detail(f, () => {
    f.box(s, u0 - 0.004, 0.014, (backV1 + v1) * 0.5, 0.006, FLOOR_H * 1.4, (v1 - backV1) * 0.36, gothicIvy);
    f.box(s, u1 + 0.004, 0.014, (backV1 + v1) * 0.48, 0.006, FLOOR_H * 1.3, (v1 - backV1) * 0.34, gothicIvy);
    wingQuoins(f, trim, u0, u1, v1);
    // Copper ridge cross-finials atop rear hall & street gables
    f.cyl(f.b.m, u0 + 0.035, topY + 0.15, (v0 + backV1) * 0.5, 0.004, 0.044, P.gold, 5, 0.001);
    f.cyl(f.b.m, u1 - 0.035, topY + 0.15, (v0 + backV1) * 0.5, 0.004, 0.044, P.gold, 5, 0.001);
    f.cyl(f.b.m, u0 + 0.004 + (wingW - 0.004) * 0.5, wTopL + 0.11, v1 - 0.016, 0.004, 0.04, P.gold, 5, 0.001);
    f.cyl(f.b.m, u1 - wingW + (wingW - 0.004) * 0.5, wTopR + 0.11, v1 - 0.016, 0.004, 0.04, P.gold, 5, 0.001);
    if (on && v1 - backV1 > 0.24) {
      for (const lv2 of [backV1 + (v1 - backV1) * 0.35, backV1 + (v1 - backV1) * 0.72]) {
        f.box(f.b.e, u0 + wingW + 0.018, 0.092, lv2, 0.012, 0.018, 0.012, WARM_LAMP, { e: 0.84 });
        f.box(f.b.e, u1 - wingW - 0.018, 0.092, lv2, 0.012, 0.018, 0.012, WARM_LAMP, { e: 0.84 });
      }
    }
  });

  // Grass quad with Oxford-style stone cross-paths, flower beds and a central bronze founder's monument
  const qU0 = u0 + wingW + 0.004, qU1 = u1 - wingW - 0.004;
  const qV0 = tv1 + 0.004, qV1 = v1 + 0.03;
  if (qU1 - qU0 > 0.12 && qV1 - qV0 > 0.08) {
    const quadY = groundPlaza(f, qU0, qV0, qU1, qV1, 0.008, { col: wc(P.lawn), curb: trim, h: 0.006 });
    const midV = (qV0 + qV1) * 0.5;
    pad(f, -0.03, qV0 + 0.002, 0.03, qV1 - 0.002, wc(P.paving), quadY, 0.006);
    if (qU1 - qU0 >= 0.24) {
      // Transverse stone cross-walk arms split cleanly outside the N-S walk
      pad(f, qU0 + 0.015, midV - 0.025, -0.032, midV + 0.025, wc(P.paving), quadY, 0.006);
      pad(f, 0.032, midV - 0.025, qU1 - 0.015, midV + 0.025, wc(P.paving), quadY, 0.006);
      f.cyl(s, 0, quadY + 0.006, midV, 0.056, 0.008, trim, 8);
      f.box(s, 0, quadY + 0.014, midV, 0.044, 0.044, 0.044, trim);
      f.cyl(f.b.m, 0, quadY + 0.058, midV, 0.014, 0.06, wc(P.copperDark), 6, 0.008);
      if (!boarded) {
        detail(f, () => {
          const flCol = wc(rgb('#a45d72'));
          for (const su of [-1, 1]) {
            for (const sv of [-1, 1]) {
              f.box(s, su * 0.07, quadY + 0.004, midV + sv * 0.065, 0.036, 0.014, 0.032, flCol);
            }
          }
        });
      }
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

/** University C (era >= 4): Modern limestone & glass research complex linked by an elevated skybridge over a reflecting plaza. */
function universityModern(lot: Lot): void {
  const { f, hu, hv, r, lit, abandoned, damaged } = lot;
  const s = f.b.s, m = f.b.m;
  const boarded = abandoned || damaged;
  const on = lit > 0 && !boarded;
  const wc = (c: RGB): RGB => weatherCol(lot, c);
  const seed = lot.tx * 97 + lot.ty + 67;
  const u0 = -hu + MARGIN, u1 = hu - MARGIN, v0 = -hv + MARGIN, v1 = hv - MARGIN - 0.06;
  const du = u1 - u0, dv = v1 - v0;
  const wall = wc(LIME_HI);
  const trim = wc(P.limestone[2]);
  const slate = wc(SLATE_DEEP);

  const plazaY = groundPlaza(f, -hu + 0.025, -hv + 0.025, hu - 0.025, hv - 0.025, 0.008, {
    col: wc(P.paving), curb: trim, h: 0.006,
  });

  // Left & right modern stepped academic pavilions framing a central sunlit court
  const pavW = du * 0.34;
  const pavV1 = v1 - 0.04;
  const coolRoof = wc(rgb('#6b727a'));
  const pTopL = windowedBlock(f, u0, v0, u0 + pavW, pavV1, plazaY, 3, {
    wall, trim, roof: coolRoof, win: GLASS_DAY, bayW: 0.12, piers: true, lit, boarded, entrance: false, clutter: false,
  }, seed);
  const pTopR = windowedBlock(f, u1 - pavW, v0, u1, pavV1, plazaY, 4, {
    wall: shade(wall, 0.97), trim, roof: coolRoof, win: GLASS_DAY, bayW: 0.12, piers: true, lit, boarded, entrance: false, clutter: false,
  }, seed + 17);

  // Rear glass research hub connecting behind the courtyard
  const hubU0 = u0 + pavW + 0.006, hubU1 = u1 - pavW - 0.006;
  const hubV1 = v0 + dv * 0.4;
  if (hubU1 - hubU0 > 0.14) {
    const hTop = windowedBlock(f, hubU0, v0, hubU1, hubV1, plazaY, 2, {
      wall: wc(P.modern[0]), trim, roof: coolRoof, win: GLASS_DAY, bayW: 0.12, piers: true, lit, boarded, entrance: false, clutter: false,
    }, seed + 29);
    // Clerestory skylight monitor crowning the rear hub
    const skU = Math.min((hubU1 - hubU0) * 0.34, 0.24);
    const skV = Math.min((hubV1 - v0) * 0.28, 0.14);
    const midV = (v0 + hubV1) * 0.5;
    f.rbox(s, -skU, midV - skV, skU, midV + skV, hTop + 0.004, 0.022, trim);
    f.rbox(f.b.g, -skU + 0.01, midV - skV + 0.01, skU - 0.01, midV + skV - 0.01, hTop + 0.026, 0.03, GLASS_VAULT, on ? { e: 0.42 } : {});
    f.rbox(s, -skU - 0.006, midV - skV - 0.006, skU + 0.006, midV + skV + 0.006, hTop + 0.056, 0.01, slate);

    // Elevated glass & steel skybridge linking the two academic wings across the court
    const brV0 = hubV1 + (v1 - hubV1) * 0.32;
    const brV1 = brV0 + Math.min(0.14, (v1 - hubV1) * 0.26);
    const brY = plazaY + FLOOR_H * 1.65;
    const brH = FLOOR_H * 0.95;
    f.rbox(s, hubU0 + 0.002, brV0, hubU1 - 0.002, brV1, brY, 0.018, trim);
    f.rbox(f.b.g, hubU0 + 0.004, brV0 + 0.006, hubU1 - 0.004, brV1 - 0.006, brY + 0.018, brH, GLASS_VAULT, on ? { e: 0.44 } : {});
    f.rbox(s, hubU0 + 0.002, brV0 - 0.004, hubU1 - 0.002, brV1 + 0.004, brY + 0.018 + brH, 0.016, trim);
    // Warm architectural soffit strip under skybridge when powered
    if (on) {
      f.box(f.b.e, 0, brY - 0.005, (brV0 + brV1) * 0.5, (hubU1 - hubU0) * 0.84, 0.005, 0.018, WARM_LAMP, { e: 0.72 });
    }

    // Reflecting pool & modern bronze campus sculpture in the central court
    const poolV0 = brV1 + 0.04;
    const poolV1 = v1 - 0.04;
    const poolU0 = hubU0 + 0.05;
    const poolU1 = hubU1 - 0.05;
    if (poolU1 - poolU0 > 0.14 && poolV1 - poolV0 > 0.1) {
      f.rbox(s, poolU0, poolV0, poolU1, poolV1, plazaY + 0.002, 0.012, trim);
      f.flat(f.b.g, poolU0 + 0.018, poolV0 + 0.018, poolU1 - 0.018, poolV1 - 0.018, plazaY + 0.0155, wc(P.water));
      const pMidV = (poolV0 + poolV1) * 0.5;
      f.cyl(m, 0, plazaY + 0.016, pMidV, 0.012, 0.11, wc(P.copper), 6, 0.004);
      f.box(m, 0, plazaY + 0.075, pMidV, 0.075, 0.014, 0.014, P.gold);
      if (on) {
        f.box(f.b.e, 0, plazaY + 0.016, poolV1 - 0.008, (poolU1 - poolU0) * 0.76, 0.005, 0.008, WARM_LAMP, { e: 0.7 });
      }
    }

    // Cantilevered steel-and-glass street arrival canopy framing the main courtyard entrance
    const canV0 = Math.min(hv - 0.095, pavV1 - 0.005);
    const canV1 = Math.min(hv - 0.045, pavV1 + 0.055);
    const canY = plazaY + FLOOR_H * 0.92;
    if (canV1 - canV0 >= 0.032) {
      f.rbox(s, hubU0 + 0.012, canV0, hubU1 - 0.012, canV1, canY, 0.014, slate, { top: trim });
      f.cyl(m, hubU0 + 0.035, plazaY, (canV0 + canV1) * 0.5, 0.009, FLOOR_H * 0.92, P.steelDark, 6);
      f.cyl(m, hubU1 - 0.035, plazaY, (canV0 + canV1) * 0.5, 0.009, FLOOR_H * 0.92, P.steelDark, 6);
      if (on) {
        f.box(f.b.e, 0, canY - 0.005, (canV0 + canV1) * 0.5, (hubU1 - hubU0) * 0.76, 0.005, 0.016, WARM_LAMP, { e: 0.78 });
      }
    }
  }

  // Dressed 5th Facades on both wings: framed green sedum sky-gardens (front half), skylights, solar rows & mechanical penthouses (rear half)
  const sedum = wc(rgb('#4d8544'));
  const pan = wc(rgb('#244162'));
  const pavMidV = (v0 + pavV1) * 0.5;
  const wingSpecs: Array<[number, number, number, boolean]> = [
    [u0, u0 + pavW, pTopL, true],
    [u1 - pavW, u1, pTopR, false],
  ];
  for (const [wu0, wu1, wt, isLeft] of wingSpecs) {
    const ww = wu1 - wu0;
    const wcu = (wu0 + wu1) * 0.5;
    if (ww > 0.16 && pavV1 - v0 > 0.34) {
      // Front half: crisp limestone-framed green sedum sky-terrace
      const gu0 = wu0 + 0.036, gu1 = wu1 - 0.036;
      const gv0 = pavMidV + 0.025, gv1 = pavV1 - 0.042;
      if (gu1 - gu0 > 0.08 && gv1 - gv0 > 0.08) {
        // Raised pale limestone perimeter planter frame
        f.rbox(s, gu0, gv0, gu1, gv1, wt + 0.003, 0.018, trim);
        // Lush green sedum roof turf cleanly inside curb
        f.rbox(s, gu0 + 0.016, gv0 + 0.016, gu1 - 0.016, gv1 - 0.016, wt + 0.012, 0.013, sedum);
        detail(f, () => {
          // Rooftop timber study bench & trimmed evergreen planters
          if (!boarded) {
            bench(f, wcu, (gv0 + gv1) * 0.5, true, wt + 0.025);
            f.box(s, gu0 + 0.034, wt + 0.025, gv1 - 0.034, 0.028, 0.022, 0.028, wc(rgb('#2e6334')));
            f.box(s, gu1 - 0.034, wt + 0.025, gv0 + 0.034, 0.028, 0.022, 0.028, wc(rgb('#2e6334')));
          }
        });
      }
      // Rear half: architectural mechanical penthouse screen + clerestory skylight + twin solar arrays
      const rv0 = v0 + 0.045, rv1 = pavMidV - 0.025;
      if (rv1 - rv0 > 0.12) {
        const phU0 = isLeft ? wu0 + 0.04 : wcu - 0.01;
        const phU1 = isLeft ? wcu + 0.01 : wu1 - 0.04;
        const phV0 = rv0, phV1 = rv0 + (rv1 - rv0) * 0.52;
        if (phU1 - phU0 > 0.06 && phV1 - phV0 > 0.06) {
          f.rbox(s, phU0, phV0, phU1, phV1, wt + 0.003, 0.056, shade(trim, 0.94), { top: slate });
          detail(f, () => {
            f.box(m, (phU0 + phU1) * 0.5, wt + 0.059, (phV0 + phV1) * 0.5, (phU1 - phU0) * 0.58, 0.014, (phV1 - phV0) * 0.52, P.steelDark);
          });
        }
        // Glazed lab skylight monitor on the opposite side of the rear roof
        const slU0 = isLeft ? wcu + 0.025 : wu0 + 0.04;
        const slU1 = isLeft ? wu1 - 0.04 : wcu - 0.025;
        if (slU1 - slU0 > 0.06) {
          f.rbox(s, slU0, phV0 + 0.008, slU1, phV1 - 0.008, wt + 0.003, 0.016, trim);
          f.rbox(f.b.g, slU0 + 0.008, phV0 + 0.016, slU1 - 0.008, phV1 - 0.016, wt + 0.019, 0.022, GLASS_VAULT, on ? { e: 0.42 } : {});
        }
        // Twin rows of tilted solar research panels
        detail(f, () => {
          const srV = phV1 + (rv1 - phV1) * 0.5;
          if (rv1 - phV1 > 0.045) {
            f.rbox(s, wu0 + 0.042, srV - 0.026, wu1 - 0.042, srV + 0.026, wt + 0.004, 0.018, pan);
          }
        });
      }
    }
  }

  // Vertical limestone brise-soleil facade fins along both street-facing pavilion fronts
  detail(f, () => {
    for (const [wu0, wu1, wt] of [[u0, u0 + pavW, pTopL], [u1 - pavW, u1, pTopR]] as Array<[number, number, number]>) {
      const fins = Math.max(3, Math.round((wu1 - wu0) * 9));
      const finH = wt - plazaY - 0.04;
      for (let i = 1; i < fins; i++) {
        const fu = wu0 + ((wu1 - wu0) * i) / fins;
        f.box(s, fu, plazaY + 0.02, pavV1 + 0.006, 0.009, finH, 0.012, trim);
      }
    }
  });

  if (!boarded) {
    lampPost(f, -Math.min(hu - 0.06, pavW * 0.5), hv - 0.045, plazaY, 0.095, lit > 0);
    lampPost(f, Math.min(hu - 0.06, pavW * 0.5), hv - 0.045, plazaY, 0.095, lit > 0);
    f.tree(-hu + 0.1, hv - 0.08, 0.44, r(2));
    f.tree(hu - 0.1, hv - 0.08, 0.44, r(3));
  }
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
    f.rbox(f.b.g, -aw, av - 0.002, aw, av + 0.06, plazaY, aH, GLASS_VAULT, on ? { e: 2.22 } : {});
    f.rbox(s, -aw - 0.008, av - 0.002, aw + 0.008, av + 0.068, plazaY + aH, 0.012, trim);
    detail(f, () => {
      for (let i = 0; i <= 4; i++) {
        f.box(m, -aw + (i / 4) * aw * 2, plazaY, av + 0.062, 0.006, aH, 0.004, P.steelDark);
      }
      for (let k = 1; k <= 2; k++) {
        f.box(m, 0, plazaY + (aH * k) / 3, av + 0.066, aw * 2, 0.005, 0.004, P.steelDark);
      }
      if (boarded) return;
      wallEmblem(f, 0, av + 0.068, 0, 1, 0, plazaY + aH + 0.042, 0.024, 'book', 0.002);
      for (const side of [-1, 1]) {
        wallBanner(f, side * (aw + 0.07), av, 0, 1, 0, topY - 0.06, 0.15, wc(rgb('#8a3b30')), 0.033);
        gardenBed(f, side * (aw + 0.11), av + 0.03, plazaY, 0.1, 0.032, wc(rgb('#e3b23c')), trim);
      }
      emblemSign(f, -hu + 0.09, hv - 0.07, plazaY, 'book', 0.022);
      bench(f, hu - 0.15, hv - 0.04, true, plazaY);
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
    wall, trim, roof: wc(SLATE_ROOF), piers: true, lit, boarded, entrance: false, clutter: false, floorH: FLOOR_H * 1.5,
  }, seed);
  const cv = (v0 + vb1) / 2;
  const dr = Math.min(0.2, (u1 - u0) * 0.3, (vb1 - v0) * 0.32);
  // Stepped octagonal drum (two set-backs) clears the 0.016 parapet
  f.cyl(s, 0, topY, cv, dr * 1.18, 0.03, trim, 8);
  f.cyl(s, 0, topY + 0.03, cv, dr * 1.08, 0.03, shade(trim, 0.95), 8);
  domeOnDrum(f, 0, cv, topY + 0.06, dr * 0.92, 0.05, wall, wc(P.copperDark), false, boarded ? 0 : lit);
  const portHalf = Math.min(0.18, (u1 - u0) * 0.3);
  portico(f, -portHalf, portHalf, v1 + 0.02, 0.06, plazaY, FLOOR_H * 1.5, 6, trim, false, wc(SLATE_ROOF));
  detail(f, () => {
    if (boarded) return;
    for (const side of [-1, 1]) {
      wallBanner(f, side * (portHalf + 0.07), vb1, 0, 1, 0, plazaY + 0.19, 0.11, wc(rgb('#2f5247')), 0.022);
      gardenBed(f, side * (portHalf + 0.1), v1 - 0.008, plazaY, 0.1, 0.032, wc(rgb('#d9c9e8')), trim);
      urn(f, side * (portHalf + 0.03), v1 + 0.055, plazaY, trim);
    }
    signBoard(f, 0, v1 + 0.026, 0, 1, -portHalf * 0.6, portHalf * 0.6, plazaY + FLOOR_H * 1.5 + 0.038, plazaY + FLOOR_H * 1.5 + 0.07, wc(rgb('#2f5247')), P.white, 7, 0.002);
    emblemSign(f, -hu + 0.085, hv - 0.075, plazaY, 'book', 0.022);
  });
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
  detail(f, () => {
    for (const side of [-1, 1]) {
      propStoneLantern(f, side * 0.17, hv - 0.05, 0.014, wc(P.limestone[3]));
      // guardian beasts at the steps and banners on the ground-floor front
      guardian(f, side * 0.1, hv - 0.14, 0.038, wc(P.limestone[2]), 0.9);
      wallBanner(f, 0, Math.min(hu, hv) * 0.42, 0, 1, side * 0.1, 0.155, 0.075, lacquer, 0.016);
      gardenBed(f, side * (hu - 0.15), -0.04, 0.038, 0.04, 0.16, wc(rgb('#e8a0b4')), wc(P.limestone[3]));
    }
    // incense burner before the door
    f.cyl(f.b.m, 0, sty, Math.min(hu, hv) * 0.42 + 0.075, 0.022, 0.028, wc(P.copperDark), 8, 0.03);
    f.cyl(s, 0, sty + 0.028, Math.min(hu, hv) * 0.42 + 0.075, 0.022, 0.004, wc(rgb('#cbb89a')), 8);
    // Temple bell on its frame in the side court
    const bu = -hu + 0.055, bv = 0.06;
    for (const dv of [-0.03, 0.03]) f.box(s, bu, 0.014, bv + dv, 0.01, 0.074, 0.01, lacquer);
    f.box(s, bu, 0.088, bv, 0.014, 0.008, 0.08, lacquer);
    f.cyl(f.b.m, bu, 0.052, bv, 0.019, 0.036, wc(P.copperDark), 6, 0.011);
  });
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

  if (!boarded) {
    detail(f, () => {
      // Bicycle rack, book-return box and a reading bench on the forecourt
      propBikeRack(f, -hu + 0.15, hv - 0.042, plazaY);
      f.box(s, hu - 0.19, plazaY, hv - 0.042, 0.026, 0.042, 0.022, wc(rgb('#2f5c8a')), { top: wc(P.limestone[2]) });
      f.face(s, hu - 0.19, hv - 0.031, 0, 1, -0.008, 0.008, plazaY + 0.028, plazaY + 0.034, TYRE_DARK, 0, 0.0015);
      bench(f, hu - 0.12, hv - 0.042, true, plazaY);
    });
  }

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
    f.rbox(s, -skU - 0.006, midV - skV - 0.006, skU + 0.006, midV + skV + 0.006, topY + 0.054, 0.01, wc(SLATE_DEEP));
    // Vertical limestone brise-soleil fins & glass mullions
    detail(f, () => {
      const fins = Math.max(4, Math.min(10, Math.round(aw * 16)));
      for (let i = 0; i <= fins; i++) {
        const fu = -aw + (i / fins) * aw * 2;
        f.box(m, fu, plazaY, av1 + 0.003, 0.007, aH, 0.006, P.steelDark);
      }
      f.box(m, 0, plazaY + aH * 0.5, av1 + 0.005, aw * 2, 0.006, 0.005, P.steelDark);
      // Book-and-banner front: tall banners beside the atrium, the open-book sign, reading beds and roof lights
      for (const side of [-1, 1]) {
        wallBanner(f, side * (aw + 0.075), backV1, 0, 1, 0, Math.min(topY - 0.05, plazaY + 0.24), 0.14, wc(side < 0 ? rgb('#2f5247') : rgb('#8a3b30')), 0.022);
        gardenBed(f, side * (aw + 0.13), backV1 + 0.028, plazaY, 0.11, 0.032, wc(rgb('#d9c9e8')), trim);
        skylight(f, side * (u1 - 0.102), v0 + 0.106, topY + 0.004, 0.07, 0.09, trim);
      }
      signBoard(f, 0, av1 + 0.012, 0, 1, -aw * 0.55, aw * 0.55, plazaY + aH + 0.001, plazaY + aH + 0.031, wc(rgb('#2f5247')), P.white, 7, 0.001);
      wallEmblem(f, 0, av1 + 0.012, 0, 1, 0, plazaY + aH + 0.061, 0.022, 'book', 0.001);
      if (!boarded) emblemSign(f, -hu + 0.09, hv - 0.085, plazaY, 'book', 0.022);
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
      roof: wc(SLATE_ROOF),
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
      { wall: shade(wall, 0.96), trim, roof: wc(SLATE_ROOF), piers: true, bayW: 0.14, lit, boarded, entrance: false, clutter: false, floorH: flH * 1.15 },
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
      { wall: shade(wall, 0.96), trim, roof: wc(SLATE_ROOF), piers: true, bayW: 0.14, lit, boarded, entrance: false, clutter: false, floorH: flH * 1.15 },
      seed + 23
    );
    pitchedRoof(f, u0, wingV0, -coreU - 0.004, wingV1, wTopL, 0.055, wc(SLATE_DEEP), { kind: 'hip', overhang: 0.012, trim });
    pitchedRoof(f, coreU + 0.004, wingV0, u1, wingV1, wTopR, 0.055, wc(SLATE_DEEP), { kind: 'hip', overhang: 0.012, trim });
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
  portico(f, -portHalf, portHalf, mainV1 + 0.062, 0.06, plazaY, flH * (big ? 1.15 : 0.98), cols, trim, true, wc(SLATE_DEEP));
  // Grand steps down to the forecourt + bronze lion plinths
  detail(f, () => {
    f.box(s, 0, plazaY + 0.004, mainV1 + 0.088, portHalf * 1.7, 0.012, 0.038, shade(trim, 0.92));
    f.box(s, -portHalf - 0.032, plazaY + 0.004, mainV1 + 0.085, 0.034, 0.028, 0.034, trim);
    f.box(s, portHalf + 0.032, plazaY + 0.004, mainV1 + 0.085, 0.034, 0.028, 0.034, trim);
    f.box(m, -portHalf - 0.032, plazaY + 0.032, mainV1 + 0.085, 0.02, 0.022, 0.024, wc(P.copperDark));
    f.box(m, portHalf + 0.032, plazaY + 0.032, mainV1 + 0.085, 0.02, 0.022, 0.024, wc(P.copperDark));
    // Open-book medallion in the pediment, banners and reading beds along the front, a sign by the walk
    wallEmblem(f, 0, mainV1 + 0.076, 0, 1, 0, plazaY + flH * (big ? 1.15 : 0.98) + 0.075 + portHalf * 0.14, portHalf * 0.11, 'book', 0.005);
    for (const side of [-1, 1]) {
      const bt = side * Math.min(coreU - 0.035, portHalf + 0.085);
      wallBanner(f, 0, mainV1, 0, 1, bt, plazaY + flH * 1.05, 0.12, wc(rgb('#2f5247')), 0.033);
      gardenBed(f, side * Math.min(coreU - 0.06, portHalf + 0.1), mainV1 + 0.03, plazaY, 0.1, 0.034, wc(rgb('#d9c9e8')), trim);
    }
    if (!boarded) emblemSign(f, -hu + 0.085, hv - 0.085, plazaY, 'book', 0.022);
  });

  if (!boarded) {
    lampPost(f, -Math.min(hu - 0.06, portHalf + 0.06), hv - 0.045, plazaY, 0.09, lit > 0);
    lampPost(f, Math.min(hu - 0.06, portHalf + 0.06), hv - 0.045, plazaY, 0.09, lit > 0);
  }
}

/** Student Dormitory & Commons (`campus_dorm`): Ivy brick Georgian or sandstone collegiate halls with gabled dormers, entry bay & ivy courtyard. */
function buildCampusDorm(lot: Lot): void {
  const { f, hu, hv, level, r, lit, abandoned, damaged } = lot;
  const s = f.b.s;
  const boarded = abandoned || damaged;
  const on = lit > 0 && !boarded;
  const wc = (c: RGB): RGB => weatherCol(lot, c);
  const seed = lot.tx * 73 + lot.ty * 29 + 5;
  const lv = Math.max(1, Math.min(4, Math.round(level || 1)));
  const big = Math.min(hu, hv) >= 0.72;
  const sandstoneStyle = civicVariant(lot, 2, 11) === 1;

  const plazaY = 0.012;
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(P.paving), 0.006, 0.006);
  const u0 = -hu + MARGIN + 0.015;
  const u1 = hu - MARGIN - 0.015;
  const v0 = -hv + MARGIN + 0.015;
  const v1 = hv - MARGIN - 0.055;
  const du = u1 - u0;
  const dv = v1 - v0;
  const wall = wc(sandstoneStyle ? CIV.sandstone : P.bricks[0]);
  const trim = wc(sandstoneStyle ? CIV.creamBrickTrim : P.limestone[2]);
  const roofCol = wc(SLATE_DEEP);
  const ivyCol = wc(rgb('#2f6232'));
  const floors = Math.min(4, 2 + Math.floor(lv / 2));

  if (big) {
    const backV1 = v0 + dv * 0.46;
    const wingW = du * 0.29;
    const topY = windowedBlock(f, u0, v0, u1, backV1, plazaY, floors, {
      wall, trim, roof: roofCol, bayW: 0.13, piers: true, lit, boarded, parapet: false, entrance: false,
    }, seed);
    const wTopL = windowedBlock(f, u0 + 0.004, backV1 + 0.004, u0 + wingW, v1, plazaY, Math.max(2, floors - 1), {
      wall: shade(wall, 0.96), trim, roof: roofCol, bayW: 0.13, lit, boarded, parapet: false, blind: [2], entrance: false,
    }, seed + 7);
    const wTopR = windowedBlock(f, u1 - wingW, backV1 + 0.004, u1 - 0.004, v1, plazaY, Math.max(2, floors - 1), {
      wall: shade(wall, 0.96), trim, roof: roofCol, bayW: 0.13, lit, boarded, parapet: false, blind: [2], entrance: false,
    }, seed + 19);
    pitchedRoof(f, u0, v0, u1, backV1, topY, 0.115, roofCol, { kind: 'gable', overhang: 0.014, dormers: 3, lit: boarded ? 0 : lit, seed, trim, gableWall: wall });
    pitchedRoof(f, u0 + 0.004, backV1 + 0.004, u0 + wingW, v1, wTopL, 0.08, roofCol, {
      kind: 'gable', ridgeU: false, overhang: 0.01, dormers: v1 - backV1 >= 0.42 ? 2 : 0, lit: boarded ? 0 : lit, seed: seed + 7, trim, gableWall: shade(wall, 0.96),
    });
    pitchedRoof(f, u1 - wingW, backV1 + 0.004, u1 - 0.004, v1, wTopR, 0.08, roofCol, {
      kind: 'gable', ridgeU: false, overhang: 0.01, dormers: v1 - backV1 >= 0.42 ? 2 : 0, lit: boarded ? 0 : lit, seed: seed + 19, trim, gableWall: shade(wall, 0.96),
    });
    if (sandstoneStyle) {
      pinnacle(f, u0 + 0.016, wTopL, v1 - 0.006, 0.011, 0.075, trim);
      pinnacle(f, u0 + wingW - 0.014, wTopL, v1 - 0.006, 0.011, 0.075, trim);
      pinnacle(f, u1 - wingW + 0.014, wTopR, v1 - 0.006, 0.011, 0.075, trim);
      pinnacle(f, u1 - 0.016, wTopR, v1 - 0.006, 0.011, 0.075, trim);
    }
    // Projecting stone central commons entrance portico facing the student quad
    const portHW = Math.min(0.12, (du - wingW * 2) * 0.28);
    if (portHW >= 0.055) {
      portico(f, -portHW, portHW, backV1 + 0.044, 0.044, plazaY, FLOOR_H * 1.25, 2, trim, true, roofCol);
    }
    // Climbing ivy panels, gable finials & limestone quoins on flanking wings
    detail(f, () => {
      f.box(s, u0 - 0.004, plazaY + 0.014, (backV1 + v1) * 0.5, 0.006, FLOOR_H * 1.35, (v1 - backV1) * 0.36, ivyCol);
      f.box(s, u1 + 0.004, plazaY + 0.014, (backV1 + v1) * 0.5, 0.006, FLOOR_H * 1.35, (v1 - backV1) * 0.36, ivyCol);
      wingQuoins(f, trim, u0 + 0.004, u1 - 0.004, v1);
      // Copper ridge finials capping the front wing gables
      f.cyl(f.b.m, u0 + 0.004 + (wingW - 0.004) * 0.5, wTopL + 0.08, v1 - 0.016, 0.004, 0.036, P.gold, 5, 0.001);
      f.cyl(f.b.m, u1 - wingW + (wingW - 0.004) * 0.5, wTopR + 0.08, v1 - 0.016, 0.004, 0.036, P.gold, 5, 0.001);
      // Brick window-box hedges framing the street-facing wing fronts
      if (!boarded && hv - v1 >= 0.065) {
        const hedgeCol = wc(rgb('#2c5e31'));
        for (const [wu0, wu1] of [[u0 + 0.025, u0 + wingW - 0.025], [u1 - wingW + 0.025, u1 - 0.025]] as Array<[number, number]>) {
          if (wu1 - wu0 > 0.08) {
            f.rbox(s, wu0, v1 + 0.014, wu1, v1 + 0.038, plazaY + 0.002, 0.016, shade(wall, 0.92), { top: trim });
            f.rbox(s, wu0 + 0.008, v1 + 0.019, wu1 - 0.008, v1 + 0.033, plazaY + 0.018, 0.014, hedgeCol);
          }
        }
      }
    });
    // Landscaped student courtyard green with brick path, benches, timber bike shelter & shade trees
    const qU0 = u0 + wingW + 0.03, qU1 = u1 - wingW - 0.03;
    const qV0 = backV1 + 0.055, qV1 = v1 - 0.01;
    if (qU1 - qU0 > 0.14 && qV1 - qV0 > 0.12) {
      lawn(f, qU0, qV0, qU1, qV1, wc(P.lawn), plazaY + 0.004);
      pad(f, -0.04, qV0 + 0.002, 0.04, hv - 0.028, wc(rgb('#a45a44')), plazaY + 0.008, 0.004);
      if (!boarded) {
        bench(f, qU0 + 0.06, (qV0 + qV1) * 0.5, false, plazaY + 0.008);
        bench(f, qU1 - 0.06, (qV0 + qV1) * 0.5, false, plazaY + 0.008);
        f.tree(qU0 + 0.07, qV1 - 0.07, 0.38, r(4), false, plazaY + 0.006);
        f.tree(qU1 - 0.07, qV0 + 0.07, 0.34, r(9), false, plazaY + 0.006);
        // Student courtyard timber bicycle shelter on larger dorm quads
        if (qU1 - qU0 >= 0.36 && qV1 - qV0 >= 0.24) {
          detail(f, () => {
            const bsU = qU0 + 0.075, bsV = qV0 + 0.055;
            for (const du2 of [-0.04, 0.04]) {
              f.cyl(f.b.m, bsU + du2, plazaY + 0.006, bsV - 0.02, 0.004, 0.055, P.steelDark, 4);
              f.cyl(f.b.m, bsU + du2, plazaY + 0.006, bsV + 0.02, 0.004, 0.055, P.steelDark, 4);
            }
            f.box(s, bsU, plazaY + 0.061, bsV, 0.1, 0.008, 0.058, wc(P.wood));
            f.box(f.b.m, bsU, plazaY + 0.014, bsV, 0.072, 0.012, 0.008, P.steelDark);
          });
        }
      }
    }
  } else {
    const topY = windowedBlock(f, u0, v0, u1, v1, plazaY, floors, {
      wall, trim, roof: roofCol, bayW: 0.13, piers: true, lit, boarded, parapet: false, entrance: false,
    }, seed);
    pitchedRoof(f, u0, v0, u1, v1, topY, 0.1, roofCol, { kind: 'gable', overhang: 0.014, dormers: 2, lit: boarded ? 0 : lit, seed, trim, gableWall: wall });
    // Projecting limestone entry surround & pedimented door hood sitting cleanly atop the arch surround
    emitFrontEntry(f, 0, v1, plazaY, 0.055, 0.085, trim, wc(P.door), on);
    f.gable(s, 0, plazaY + 0.127, v1 + 0.007, 0.132, 0.022, 0.028, roofCol, false, 0);
    detail(f, () => {
      f.box(s, u0 - 0.004, plazaY + 0.014, (v0 + v1) * 0.5, 0.006, FLOOR_H * 1.25, dv * 0.34, ivyCol);
      f.box(s, u1 + 0.004, plazaY + 0.014, (v0 + v1) * 0.5, 0.006, FLOOR_H * 1.25, dv * 0.34, ivyCol);
      if (!boarded && du > 0.36 && hv - v1 >= 0.055) {
        const hedgeCol = wc(rgb('#2c5e31'));
        for (const side of [-1, 1]) {
          f.box(s, side * (0.095 + (du * 0.5 - 0.12) * 0.45), plazaY + 0.002, v1 + 0.022, 0.07, 0.014, 0.022, shade(wall, 0.92), { top: hedgeCol });
        }
      }
    });
  }
  // Level grows the hall: Lv 2+ brick/stone chimney stacks on the ridge, Lv 3 a second stack, Lv 4 a copper-capped lantern cupola and flag
  if (lv >= 2) {
    const cu = (u0 + u1) * 0.5;
    const cv = big ? (v0 + (v0 + dv * 0.46)) * 0.5 : (v0 + v1) * 0.5;
    const roofTop = plazaY + floors * FLOOR_H + 0.025;
    const brickHi = shade(wall, 0.9);
    chimneyStack(f, u0 + du * 0.2, cv, roofTop + 0.02, 0.1, brickHi, 0.04);
    if (lv >= 3) chimneyStack(f, u1 - du * 0.2, cv, roofTop + 0.02, 0.1, brickHi, 0.04);
    if (lv >= 4) {
      detail(f, () => {
        f.box(s, cu, roofTop + 0.05, cv, 0.068, 0.088, 0.068, trim);
        if (on) f.box(f.b.e, cu, roofTop + 0.072, cv, 0.072, 0.036, 0.042, WARM_GLOW, { e: 0.72 });
        f.cyl(f.b.m, cu, roofTop + 0.138, cv, 0.046, 0.054, wc(P.copper), 6, 0.004);
      });
      if (!boarded) flagPole(f, cu, cv, roofTop + 0.192, 0.085, wc(rgb('#a8322d')));
    }
  }
  if (!boarded) {
    lampPost(f, -Math.min(hu - 0.05, 0.18), hv - 0.04, plazaY, 0.088, lit > 0);
    lampPost(f, Math.min(hu - 0.05, 0.18), hv - 0.04, plazaY, 0.088, lit > 0);
  }
  if (!boarded) {
    detail(f, () => {
      // Student bicycles one side of the path, a picnic table the other
      propBikeRack(f, -hu + 0.15, hv - 0.044, plazaY);
      const tu = hu - 0.15, tv = hv - 0.048;
      f.box(s, tu, plazaY + 0.018, tv, 0.054, 0.005, 0.026, wc(P.woodLight));
      for (const du2 of [-0.018, 0.018]) for (const n of [-1, 1]) f.face(s, tu + du2, tv, 0, n, -0.003, 0.003, plazaY, plazaY + 0.018, wc(P.timber), 0, 0.004);
      for (const dv2 of [-0.023, 0.023]) f.box(s, tu, plazaY + 0.008, tv + dv2, 0.054, 0.005, 0.009, wc(P.wood));
    });
  }
}

/** Science & Engineering Research Hall (`science_hall`): terraced limestone & glass STEM pavilion, brise-soleil atrium, solar monitor, orbital sculpture & observatory dome. */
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
  const v1 = hv - MARGIN - 0.07;
  const du = u1 - u0;
  const dv = v1 - v0;
  const wall = wc(LIME_HI);
  const trim = wc(P.limestone[2]);
  const floors = Math.min(4, (big ? 3 : 2) + Math.floor(lv / 3));

  const mainV1 = v1 - 0.025;
  const topY = windowedBlock(f, u0, v0, u1, mainV1, plazaY, floors, {
    wall, trim, roof: wc(rgb('#6b727a')), win: GLASS_DAY, bayW: 0.12, piers: true, lit, boarded, entrance: false, clutter: false,
  }, seed);

  // Cantilevered full-height glass STEM atrium with vertical limestone brise-soleil louver fins & entry canopy
  const aw = Math.min(du * 0.38, 0.4);
  const aH = Math.max(FLOOR_H * 1.15, topY - plazaY - 0.015);
  const av0 = mainV1 + 0.003;
  const av1 = Math.min(hv - 0.048, mainV1 + 0.068);
  f.rbox(f.b.g, -aw, av0, aw, av1, plazaY, aH, GLASS_VAULT, on ? { e: 0.45 } : {});
  f.rbox(s, -aw - 0.014, av0 - 0.002, aw + 0.014, av1 + 0.012, plazaY + aH, 0.016, trim);
  // Cantilevered steel-and-glass STEM arrival canopy projecting over front entry
  const canV1 = Math.min(hv - 0.026, av1 + 0.036);
  if (canV1 - av1 >= 0.018) {
    const canY = plazaY + FLOOR_H * 0.84;
    const canW = Math.min(aw * 0.72, 0.24);
    f.rbox(s, -canW, av1 + 0.006, canW, canV1, canY, 0.012, wc(SLATE_DEEP), { top: trim });
    if (on) {
      f.box(f.b.e, 0, canY - 0.004, (av1 + 0.006 + canV1) * 0.5, canW * 1.6, 0.004, 0.012, WARM_LAMP, { e: 0.78 });
    }
  }
  detail(f, () => {
    const fins = Math.max(4, Math.min(10, Math.round(aw * 16)));
    for (let i = 0; i <= fins; i++) {
      const fu = -aw + (i / fins) * aw * 2;
      f.box(s, fu, plazaY + 0.004, av1 + 0.004, 0.009, aH - 0.006, 0.009, trim);
    }
    f.box(m, 0, plazaY + aH * 0.5, av1 + 0.005, aw * 2, 0.006, 0.005, P.steelDark);
  });

  // Signature rooftop Astronomical Observatory Dome on a stepped drum + optical shutter hood
  const obsU = big ? du * 0.2 : 0;
  const obsV = (v0 + mainV1) * 0.5;
  const obsR = Math.min(0.2, du * 0.26, dv * 0.27);
  f.cyl(s, obsU, topY + 0.004, obsV, obsR * 1.12, 0.024, trim, 12);
  f.cyl(s, obsU, topY + 0.028, obsV, obsR * 1.02, 0.032, shade(trim, 0.94), 12);
  domeOnDrum(f, obsU, obsV, topY + 0.06, obsR * 0.96, 0.038, wc(P.modern[0]), wc(rgb('#d6dce2')), false, 0);
  // Dressed 5th Facade on wide lots: framed rooftop Botanical Research Greenhouse, Sedum Terrace, Solar Lab & Exhaust Penthouse
  if (big) {
    const ghU0 = u0 + 0.055;
    const ghU1 = Math.min(-0.04, obsU - obsR * 1.24);
    const ghV0 = obsV - Math.min(0.14, dv * 0.18);
    const ghV1 = mainV1 - 0.055;
    if (ghU1 - ghU0 > 0.14 && ghV1 - ghV0 > 0.16) {
      // Raised pale limestone perimeter frame with lush green sedum deck
      f.rbox(s, ghU0, ghV0, ghU1, ghV1, topY + 0.003, 0.018, trim);
      f.rbox(s, ghU0 + 0.014, ghV0 + 0.014, ghU1 - 0.014, ghV1 - 0.014, topY + 0.012, 0.013, wc(rgb('#4c8544')));
      // Glazed Botanical Research Greenhouse Pavilion sitting inside the terrace
      const gInnerV1 = ghV0 + (ghV1 - ghV0) * 0.62;
      f.rbox(f.b.g, ghU0 + 0.028, ghV0 + 0.024, ghU1 - 0.028, gInnerV1, topY + 0.025, 0.044, GLASS_VAULT, on ? { e: 0.48 } : {});
      f.gable(f.b.g, (ghU0 + ghU1) * 0.5, topY + 0.069, (ghV0 + 0.024 + gInnerV1) * 0.5, ghU1 - ghU0 - 0.052, gInnerV1 - (ghV0 + 0.024), 0.028, GLASS_VAULT, true, 0);
      f.rbox(s, ghU0 + 0.024, ghV0 + 0.02, ghU1 - 0.024, gInnerV1 + 0.004, topY + 0.066, 0.006, trim);
    }
    // Mechanical lab penthouse + fume exhaust stacks on the rear-left roof corner
    const mpU0 = u0 + 0.055, mpU1 = Math.min(-0.06, u0 + du * 0.34);
    const mpV0 = v0 + 0.045, mpV1 = Math.min(ghV0 - 0.025, v0 + dv * 0.28);
    if (mpU1 - mpU0 > 0.1 && mpV1 - mpV0 > 0.07) {
      f.rbox(s, mpU0, mpV0, mpU1, mpV1, topY + 0.003, 0.052, shade(trim, 0.94), { top: wc(SLATE_DEEP) });
      detail(f, () => {
        // Twin stainless lab fume-hood exhaust stacks
        f.cyl(m, mpU0 + 0.036, topY + 0.055, (mpV0 + mpV1) * 0.5, 0.011, 0.055, P.steel, 6);
        f.cyl(m, mpU0 + 0.072, topY + 0.055, (mpV0 + mpV1) * 0.5, 0.011, 0.048, P.steel, 6);
      });
    }
  }
  detail(f, () => {
    // Dark telescope shutter slit & optical aperture rib
    f.box(m, obsU, topY + 0.098, obsV + obsR * 0.22, obsR * 0.22, obsR * 0.74, obsR * 0.58, wc(P.steelDark));
    // Tilted solar research arrays along the rear parapet
    if (big) {
      const solarCol = wc(rgb('#244263'));
      for (let i = 0; i < 3; i++) {
        const su = -0.02 + i * (du * 0.14);
        if (su + 0.045 < u1 - 0.03 && v0 + 0.12 < obsV - obsR * 1.15) {
          f.box(s, su, topY + 0.006, v0 + 0.075, 0.09, 0.018, 0.055, solarCol);
        }
      }
    }
  });

  // Forecourt orbital armillary / atom sculpture & circular landscaped seating planters on wider lots
  if (big && !boarded) {
    const scU = -Math.min(hu - 0.12, aw + 0.16);
    const scV = hv - 0.09;
    f.cyl(s, scU, plazaY + 0.002, scV, 0.055, 0.024, trim, 8);
    f.cyl(m, scU, plazaY + 0.026, scV, 0.01, 0.065, P.steelDark, 6);
    f.box(m, scU, plazaY + 0.072, scV, 0.068, 0.008, 0.008, wc(P.copper));
    f.box(m, scU, plazaY + 0.072, scV, 0.008, 0.008, 0.068, wc(P.copper));
    f.box(m, scU, plazaY + 0.066, scV, 0.022, 0.022, 0.022, P.gold);
    // Matching circular limestone planter with evergreen shrub on opposite forecourt side
    detail(f, () => {
      const plU = Math.min(hu - 0.12, aw + 0.16);
      f.cyl(s, plU, plazaY + 0.002, scV, 0.052, 0.022, trim, 8);
      f.cyl(s, plU, plazaY + 0.024, scV, 0.038, 0.022, wc(rgb('#2f6435')), 7, 0.026);
    });
  }

  if (!boarded) {
    lampPost(f, -Math.min(hu - 0.06, aw + 0.06), hv - 0.045, plazaY, 0.095, lit > 0);
    lampPost(f, Math.min(hu - 0.06, aw + 0.06), hv - 0.045, plazaY, 0.095, lit > 0);
    if (big) {
      f.tree(-hu + 0.09, hv - 0.09, 0.46, r(3));
      f.tree(hu - 0.09, hv - 0.09, 0.46, r(8));
    }
  }
  detail(f, () => {
    // Weather mast on the roof, bicycles and a caged set of lab gas cylinders by the side wall
    const mu = u1 - 0.05, mv = v0 + 0.05;
    f.box(m, mu, topY, mv, 0.006, 0.11, 0.006, P.steel);
    f.box(m, mu, topY + 0.09, mv, 0.05, 0.004, 0.004, P.steel);
    for (const side of [-1, 1]) f.box(f.b.s, mu + side * 0.025, topY + 0.092, mv, 0.01, 0.012, 0.01, P.white);
    if (boarded) return;
    propBikeRack(f, -hu + 0.15, hv - 0.038, plazaY);
    for (let i = 0; i < 3; i++) f.cyl(f.b.s, hu - 0.2 + i * 0.022, plazaY, hv - 0.038, 0.009, 0.044, wc(i === 1 ? P.red : rgb('#3f7d57')), 5);
    propRail(f, hu - 0.215, hv - 0.024, hu - 0.141, hv - 0.024, plazaY, wc(P.steelDark), 0.03);
  });
}

/** Collegiate Quad & Commons (`campus_quad`): manicured academic green, brick cross-walks, tiered fountain, study pergolas, boxwood hedges & founders' arch. */
function buildCampusQuad(lot: Lot): void {
  const { f, hu, hv, r, lit, abandoned, damaged } = lot;
  const s = f.b.s, m = f.b.m;
  const boarded = abandoned || damaged;
  const on = lit > 0 && !boarded;
  const wc = (c: RGB): RGB => weatherCol(lot, c);
  const trim = wc(P.limestone[2]);
  const brickWalk = wc(rgb('#a45a44'));
  const hedge = wc(rgb('#2c5e31'));
  const big = Math.min(hu, hv) >= 0.72;

  // Low limestone curb framing the college green
  groundPlaza(f, -hu + 0.018, -hv + 0.018, hu - 0.018, hv - 0.018, 0.002, {
    col: wc(P.lawn),
    curb: trim,
    h: 0.004,
  });
  // Wide brick campus walkways crossing the green (y = 0.004..0.010)
  const pw = Math.min(0.11, Math.min(hu, hv) * 0.23);
  pad(f, -pw, -hv + 0.028, pw, hv - 0.028, brickWalk, 0.004, 0.006);
  pad(f, -hu + 0.028, -pw, hu - 0.028, pw, brickWalk, 0.004, 0.006);

  // Central brick promenade ring + octagonal limestone plaza + tiered fountain & bronze founder monument
  const cr = Math.min(0.26, Math.min(hu, hv) * 0.42);
  f.cyl(s, 0, 0.004, 0, cr + 0.042, 0.008, shade(brickWalk, 0.92), 12);
  f.cyl(s, 0, 0.004, 0, cr, 0.013, trim, 8);
  fountain(f, 0, 0, cr * 0.68, 0.017, on);
  f.box(s, 0, 0.064, 0, 0.054, 0.052, 0.054, trim);
  f.cyl(m, 0, 0.116, 0, 0.018, 0.076, wc(P.copperDark), 6, 0.009);
  if (on) {
    f.cyl(f.b.e, 0, 0.018, 0, cr * 0.72, 0.005, WARM_LAMP, 8, cr * 0.72, WARM_LAMP, 0.95);
  }

  // Study pergolas with timber trellises flanking the quad on 2x2+ lots
  if (big) {
    const pergDist = Math.min(hu - 0.14, cr + 0.2);
    detail(f, () => {
      for (const su of [-1, 1]) {
        const pu = su * pergDist;
        const pv = -Math.min(hv - 0.14, cr + 0.18);
        for (const du2 of [-0.07, 0.07]) {
          for (const dv2 of [-0.045, 0.045]) {
            f.cyl(s, pu + du2, 0.006, pv + dv2, 0.008, 0.092, trim, 6);
          }
        }
        f.box(s, pu, 0.098, pv, 0.17, 0.012, 0.12, wc(P.wood), { top: wc(rgb('#3a6e38')) });
        if (on) {
          f.box(f.b.e, pu, 0.092, pv, 0.11, 0.005, 0.01, WARM_LAMP, { e: 0.76 });
        }
        if (!boarded) bench(f, pu, pv, true, 0.008);
      }
    });
  }

  // Ceremonial limestone gateway piers at the street entrance (+hv)
  f.box(s, -(pw + 0.025), 0.006, hv - 0.042, 0.032, 0.068, 0.032, trim);
  f.box(s, pw + 0.025, 0.006, hv - 0.042, 0.032, 0.068, 0.032, trim);
  if (on) {
    f.box(f.b.e, -(pw + 0.025), 0.074, hv - 0.042, 0.016, 0.018, 0.016, WARM_LAMP, { e: 0.88 });
    f.box(f.b.e, pw + 0.025, 0.074, hv - 0.042, 0.016, 0.018, 0.016, WARM_LAMP, { e: 0.88 });
  }

  // Level enriches the green: Lv 2+ framed 3D seasonal flower parterres & boxwood hedges, Lv 3 more globe lamps,
  // Lv 4 a grand limestone founders' arch over the north walk.
  const qLv = Math.max(1, Math.min(4, Math.round(lot.level || 1)));
  if (qLv >= 2 && !boarded) {
    const bedIn = Math.max(pw, cr * 0.72) + 0.055;
    const bedOut = Math.min(hu, hv) - 0.075;
    if (bedOut - bedIn > 0.05) {
      const bedCols = [wc(rgb('#b8606e')), wc(rgb('#c8a156')), wc(rgb('#886fa0')), wc(rgb('#c27a52'))];
      const accentCols = [wc(rgb('#d88592')), wc(rgb('#e2c074')), wc(rgb('#a68ec2')), wc(rgb('#df966c'))];
      let bi = 0;
      for (const su of [-1, 1]) {
        for (const sv of [-1, 1]) {
          const mid = (bedIn + bedOut) * 0.5;
          const eu0 = su < 0 ? -mid : bedIn;
          const eu1 = su < 0 ? -bedIn : mid;
          const ev0 = sv < 0 ? -mid : bedIn;
          const ev1 = sv < 0 ? -bedIn : mid;
          const bc = bedCols[bi % bedCols.length];
          const ac = accentCols[bi % accentCols.length];
          bi++;
          // Pale limestone flowerbed curb + sculpted soil/bloom layer
          f.rbox(s, eu0 - 0.008, ev0 - 0.008, eu1 + 0.008, ev1 + 0.008, 0.006, 0.009, trim);
          f.rbox(s, eu0, ev0, eu1, ev1, 0.009, 0.01, bc);
          // 3D sculpted bloom mounds & evergreen centerpiece
          detail(f, () => {
            const cu2 = (eu0 + eu1) * 0.5, cv2 = (ev0 + ev1) * 0.5;
            const bw = eu1 - eu0, bd = ev1 - ev0;
            f.cyl(s, cu2, 0.019, cv2, Math.min(bw, bd) * 0.24, 0.018, hedge, 6, Math.min(bw, bd) * 0.12);
            f.box(s, cu2 - bw * 0.24, 0.019, cv2 - bd * 0.2, bw * 0.28, 0.012, bd * 0.28, ac);
            f.box(s, cu2 + bw * 0.24, 0.019, cv2 + bd * 0.2, bw * 0.28, 0.012, bd * 0.28, ac);
          });
          // Crisp low boxwood hedge bordering the outer edge of each flower parterre
          const hu2 = su < 0 ? eu0 - 0.02 : eu1 + 0.02;
          f.box(s, hu2, 0.006, (ev0 + ev1) * 0.5, 0.018, 0.024, ev1 - ev0, hedge);
        }
      }
    }
  }
  if (qLv >= 4) {
    const archV = -hv + 0.055;
    const archH = 0.11;
    for (const side of [-1, 1]) {
      f.box(s, side * (pw + 0.032), 0.01, archV, 0.028, archH, 0.028, trim);
      f.box(s, side * (pw + 0.032), 0.01 + archH, archV, 0.036, 0.012, 0.036, shade(trim, 1.04));
    }
    f.box(s, 0, 0.01 + archH + 0.012, archV, (pw + 0.032) * 2 + 0.02, 0.024, 0.032, shade(trim, 0.97));
    if (!boarded) f.box(m, 0, 0.01 + archH + 0.036, archV, 0.026, 0.016, 0.014, P.gold);
  }

  // Corner academic shade trees, study benches, and globe lampposts
  const tu = hu - Math.min(0.16, hu * 0.32);
  const tv = hv - Math.min(0.16, hv * 0.32);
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
  if (!boarded) {
    detail(f, () => {
      // Bins beside the benches, a campus map at the gate and bicycles by the walk
      const bv = Math.min(hv - 0.09, cr + 0.08);
      for (const side of [-1, 1]) propBin(f, 0.045, side * bv, 0.011);
      propNotice(f, pw + 0.085, hv - 0.04, 0.011, wc(P.copperDark), wc(P.stucco[0]));
      propBikeRack(f, -pw - 0.095, hv - 0.046, 0.011);
    });
  }
}

/** Varsity Athletic Field (`campus_field`): red-clay running track, striped turf pitch, covered collegiate grandstand, press box, visitor stands & stadium floodlights. */
function buildCampusField(lot: Lot): void {
  const { f, hu, hv, lit, abandoned, damaged } = lot;
  const s = f.b.s, m = f.b.m;
  const boarded = abandoned || damaged;
  const on = lit > 0 && !boarded;
  const wc = (c: RGB): RGB => weatherCol(lot, c);
  const turfA = wc(rgb('#3c8a42'));
  const turfB = wc(rgb('#317638'));
  const trackCol = wc(rgb('#b4533c'));
  const lineCol = wc(rgb('#f4f2ea'));
  const endzoneCol = wc(rgb('#245084'));
  const crimson = wc(rgb('#9c2a2e'));
  const goldPost = wc(rgb('#e6b938'));
  const fLv = Math.max(1, Math.min(4, Math.round(lot.level || 1)));
  const big = Math.min(hu, hv) >= 0.72;

  // Grandstand strip along the back (-hv) sideline, and visitor stands along +hv on 2x2+ lots
  const blDepth = Math.min(0.2, hv * 0.28);
  const visDepth = big ? Math.min(0.11, hv * 0.12) : 0;
  const trackU0 = -hu + 0.04;
  const trackU1 = hu - 0.04;
  const trackV0 = -hv + blDepth + 0.04;
  const trackV1 = hv - visDepth - 0.04;
  const trackPad = Math.min(0.055, (trackU1 - trackU0) * 0.075, (trackV1 - trackV0) * 0.1);

  // Red clay collegiate running track outer pad (pad enforces min h=0.006 -> top at y = 0.009)
  pad(f, trackU0, trackV0, trackU1, trackV1, trackCol, 0.003, 0.006);
  // Crisp white outer lane marking lines cleanly on track border (y = 0.0102)
  if (trackPad >= 0.026) {
    f.flat(s, trackU0 + 0.01, trackV0 + 0.01, trackU1 - 0.01, trackV0 + 0.016, 0.0102, lineCol);
    f.flat(s, trackU0 + 0.01, trackV1 - 0.016, trackU1 - 0.01, trackV1 - 0.01, 0.0102, lineCol);
    f.flat(s, trackU0 + 0.01, trackV0 + 0.018, trackU0 + 0.016, trackV1 - 0.018, 0.0102, lineCol);
    f.flat(s, trackU1 - 0.016, trackV0 + 0.018, trackU1 - 0.01, trackV1 - 0.018, 0.0102, lineCol);
  }

  const fieldU0 = trackU0 + trackPad;
  const fieldU1 = trackU1 - trackPad;
  const fieldV0 = trackV0 + trackPad;
  const fieldV1 = trackV1 - trackPad;
  const fW = fieldU1 - fieldU0;
  const fD = fieldV1 - fieldV0;
  const fMidV = (fieldV0 + fieldV1) * 0.5;

  // Main turf base pad cleanly above track (y = 0.0095..0.0155)
  pad(f, fieldU0, fieldV0, fieldU1, fieldV1, turfA, 0.0095, 0.006);
  // Alternating mowed stripes & colored endzones clearly above turf pad (y = 0.0168)
  const stripes = 6;
  const sw = fW / stripes;
  for (let i = 0; i < stripes; i++) {
    const su0 = fieldU0 + i * sw;
    const su1 = su0 + sw;
    if (i === 0 || i === stripes - 1) {
      f.flat(s, su0 + 0.003, fieldV0 + 0.003, su1 - 0.003, fieldV1 - 0.003, 0.0168, endzoneCol);
    } else if (i % 2 === 1) {
      f.flat(s, su0 + 0.002, fieldV0 + 0.003, su1 - 0.002, fieldV1 - 0.003, 0.0168, turfB);
    }
  }
  // Crisp white sidelines & yard lines cleanly above stripes (y = 0.0182)
  f.flat(s, fieldU0, fieldV0, fieldU1, fieldV0 + 0.009, 0.0182, lineCol);
  f.flat(s, fieldU0, fieldV1 - 0.009, fieldU1, fieldV1, 0.0182, lineCol);
  for (let i = 1; i < stripes; i++) {
    const lu = fieldU0 + i * sw;
    f.flat(s, lu - 0.0045, fieldV0 + 0.01, lu + 0.0045, fieldV1 - 0.01, 0.0182, lineCol);
  }
  // 50-yard midfield white circle & varsity crimson/gold crest cleanly stacked above yard lines
  const crestR = Math.min(0.082, fD * 0.21, fW * 0.12);
  if (crestR >= 0.032) {
    f.cyl(s, 0, 0.017, fMidV, crestR, 0.0022, lineCol, 12);
    f.cyl(s, 0, 0.0193, fMidV, crestR * 0.76, 0.0014, crimson, 12);
    detail(f, () => {
      f.box(s, 0, 0.0208, fMidV, crestR * 0.56, 0.0012, crestR * 0.56, goldPost);
    });
  }

  // Gold varsity goalposts at both endzones
  for (const side of [-1, 1]) {
    const gu = side < 0 ? fieldU0 + 0.022 : fieldU1 - 0.022;
    f.cyl(m, gu, 0.0168, fMidV, 0.005, 0.055, goldPost, 5);
    f.box(m, gu, 0.068, fMidV, 0.006, 0.006, Math.min(0.12, fD * 0.34), goldPost);
    const arm = Math.min(0.056, fD * 0.16);
    f.cyl(m, gu, 0.072, fMidV - arm, 0.004, 0.06, goldPost, 5);
    f.cyl(m, gu, 0.072, fMidV + arm, 0.004, 0.06, goldPost, 5);
  }

  // Stepped concrete & crimson-roofed collegiate grandstand along the back sideline
  const blSpan = (trackU1 - trackU0) * 0.78;
  const blV0 = -hv + 0.03;
  const steps = 4;
  for (let k = 0; k < steps; k++) {
    const sh = 0.024 * (steps - k);
    const sv = blV0 + (blDepth * (k + 0.5)) / steps;
    f.box(s, 0, 0.004, sv, blSpan, sh, blDepth / steps - 0.006, k === 0 ? wc(P.concrete[1]) : wc(P.concrete[0]));
  }
  // Covered grandstand steel canopy roof with varsity team fascia
  const canopyY = 0.004 + 0.024 * steps + 0.048;
  f.rbox(s, -blSpan * 0.48, blV0, blSpan * 0.48, blV0 + blDepth * 0.72, canopyY, 0.012, wc(SLATE_DEEP), { top: crimson });
  detail(f, () => {
    const posts = big ? 5 : 3;
    for (let i = 0; i < posts; i++) {
      const pu = -blSpan * 0.44 + (blSpan * 0.88 * i) / Math.max(1, posts - 1);
      f.cyl(m, pu, 0.004 + 0.024 * steps, blV0 + 0.014, 0.006, 0.044, P.steelDark, 5);
    }
    if (!boarded) {
      for (const fu of [-blSpan * 0.36, blSpan * 0.36]) {
        flagPole(f, fu, blV0 + blDepth * 0.25, canopyY + 0.012, 0.075, endzoneCol);
      }
    }
  });

  // Opposite visitor bleachers on 2x2+ lots
  if (big && visDepth >= 0.07) {
    const vbV = hv - visDepth * 0.5 - 0.02;
    f.box(s, -blSpan * 0.28, 0.004, vbV, blSpan * 0.34, 0.032, visDepth * 0.75, wc(P.concrete[0]));
    f.box(s, blSpan * 0.28, 0.004, vbV, blSpan * 0.34, 0.032, visDepth * 0.75, wc(P.concrete[0]));
    // Brick Varsity Gatehouse Arch between visitor stands
    f.box(s, -0.06, 0.004, vbV, 0.024, 0.068, 0.024, wc(P.bricks[0]));
    f.box(s, 0.06, 0.004, vbV, 0.024, 0.068, 0.024, wc(P.bricks[0]));
    f.box(s, 0, 0.072, vbV, 0.15, 0.018, 0.028, wc(P.limestone[2]));
  }

  // Scoreboard at one end + corner floodlight masts (lit ONLY when lit > 0 && !boarded)
  const sbU = trackU1 - 0.055;
  const sbV = -hv + blDepth * 0.5 + 0.02;
  f.box(m, sbU, 0.004, sbV, 0.018, 0.125, 0.018, wc(P.steelDark));
  f.box(s, sbU, 0.129, sbV, 0.12, 0.062, 0.02, wc(P.steelDark));
  if (on) {
    f.box(f.b.e, sbU, 0.14, sbV + 0.013, 0.098, 0.038, 0.005, WARM_GLOW, { e: 1.0 });
  }
  // Level grows the stadium: Lv 2+ press box above canopy, Lv 3 team dugouts & mid-sideline floodlights, Lv 4 second scoreboard
  if (fLv >= 2) {
    const pbV = blV0 + blDepth * 0.28;
    f.box(s, 0, canopyY + 0.012, pbV, blSpan * 0.2, 0.038, blDepth * 0.34, wc(P.limestone[2]));
    f.box(f.b.g, 0, canopyY + 0.02, pbV + blDepth * 0.17 + 0.003, blSpan * 0.17, 0.022, 0.004, GLASS_DAY);
    f.box(s, 0, canopyY + 0.05, pbV, blSpan * 0.22, 0.007, blDepth * 0.38, wc(SLATE_DEEP));
  }
  if (fLv >= 3) {
    for (const side of [-1, 1]) {
      const du2 = side * fW * 0.24;
      f.box(s, du2, 0.0185, fieldV1 - 0.03, 0.095, 0.02, 0.022, wc(P.concrete[0]));
      f.box(s, du2, 0.0385, fieldV1 - 0.03, 0.105, 0.006, 0.028, endzoneCol);
    }
  }
  if (fLv >= 4) {
    const sb2U = trackU0 + 0.055;
    f.box(m, sb2U, 0.004, sbV, 0.018, 0.125, 0.018, wc(P.steelDark));
    f.box(s, sb2U, 0.129, sbV, 0.12, 0.062, 0.02, wc(P.steelDark));
    if (on) f.box(f.b.e, sb2U, 0.14, sbV + 0.013, 0.098, 0.038, 0.005, WARM_GLOW, { e: 1.0 });
  }
  const mastH = 0.26;
  const masts: Array<[number, number]> = [
    [trackU0, trackV0],
    [trackU1, trackV0],
    [trackU0, trackV1],
    [trackU1, trackV1],
  ];
  if (fLv >= 3) masts.push([0, trackV0 - 0.004], [0, trackV1]);
  for (const [mu, mv] of masts) {
    f.cyl(m, mu, 0.004, mv, 0.007, mastH, wc(P.steelDark), 5);
    f.box(s, mu, mastH, mv, 0.052, 0.01, 0.012, wc(P.steelDark));
    f.box(s, mu, mastH + 0.012, mv, 0.044, 0.022, 0.014, wc(P.steelDark));
    if (on) {
      f.box(f.b.e, mu, mastH + 0.014, mv + (mv < fMidV ? 0.01 : -0.01), 0.04, 0.016, 0.005, WARM_LAMP, { e: 1.15 });
    }
  }
  // Corner collegiate brick stadium entrance piers flanking the street front
  if (big && !boarded) {
    detail(f, () => {
      for (const side of [-1, 1]) {
        const pu = side * (hu - 0.065);
        f.box(s, pu, 0.004, hv - 0.045, 0.032, 0.065, 0.032, wc(P.bricks[0]));
        f.box(s, pu, 0.069, hv - 0.045, 0.04, 0.012, 0.04, wc(P.limestone[2]));
        f.cyl(m, pu, 0.081, hv - 0.045, 0.008, 0.014, goldPost, 6);
      }
    });
  }
  detail(f, () => {
    // Corner flags, hurdles on the near straight, team benches and water drums
    for (const [cu, cv] of [[fieldU0 + 0.006, fieldV0 + 0.006], [fieldU1 - 0.02, fieldV0 + 0.006], [fieldU0 + 0.006, fieldV1 - 0.006], [fieldU1 - 0.02, fieldV1 - 0.006]]) {
      for (const n of [-1, 1]) {
        f.face(m, cu, cv, 0, n, -0.002, 0.002, 0.018, 0.06, lineCol, 0, 0.001);
        f.face(s, cu, cv, 0, n, n > 0 ? 0.002 : -0.018, n > 0 ? 0.018 : -0.002, 0.046, 0.06, crimson, 0, 0.001);
      }
    }
    if (boarded) return;
    const hv2 = trackV1 - Math.max(0.018, trackPad * 0.5);
    for (const du2 of [-0.16, 0, 0.16]) {
      f.box(s, du2, 0.03, hv2, 0.006, 0.006, 0.034, lineCol);
      for (const dv2 of [-0.014, 0.014]) f.box(m, du2, 0.009, hv2 + dv2, 0.004, 0.021, 0.004, P.steelDark);
    }
    if (fLv < 3) for (const side of [-1, 1]) bench(f, side * fW * 0.24, fieldV1 - 0.026, true, 0.0185);
    for (const side of [-1, 1]) propBarrel(f, side * fW * 0.36, fieldV1 - 0.026, 0.0185, wc(P.modern[0]), 0.7);
  });
}

/**
 * Student Union & Commons (`student_union`): collegiate brick & limestone social hub with double-height glazed
 * dining conservatory, outdoor cafe terrace with parasols & benches, gabled dormers, and a clock cupola.
 */
function buildStudentUnion(lot: Lot): void {
  const { f, hu, hv, level, r, lit, abandoned, damaged } = lot;
  const s = f.b.s, m = f.b.m;
  const boarded = abandoned || damaged;
  const on = lit > 0 && !boarded;
  const wc = (c: RGB): RGB => weatherCol(lot, c);
  const seed = lot.tx * 137 + lot.ty * 41 + 9;
  const lv = Math.max(1, Math.min(4, Math.round(level || 1)));
  const big = Math.min(hu, hv) >= 0.72;

  const plazaY = 0.014;
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(P.paving), 0.006, 0.008);
  const u0 = -hu + MARGIN + 0.015;
  const u1 = hu - MARGIN - 0.015;
  const v0 = -hv + MARGIN + 0.015;
  const v1 = hv - MARGIN - (big ? 0.14 : 0.11);
  const du = u1 - u0;
  const dv = v1 - v0;
  const wall = wc(P.bricks[2]);
  const trim = wc(P.limestone[2]);
  const roofCol = wc(SLATE_DEEP);
  const floors = Math.min(3, 2 + Math.floor(lv / 3));

  const mainV1 = big ? v0 + dv * 0.56 : v1;
  const topY = windowedBlock(f, u0, v0, u1, mainV1, plazaY, floors, {
    wall, trim, roof: roofCol, bayW: 0.14, piers: true, lit, boarded, parapet: false, entrance: false, clutter: false,
  }, seed);
  pitchedRoof(f, u0, v0, u1, mainV1, topY, 0.105, roofCol, {
    kind: 'gable', overhang: 0.014, dormers: big ? 3 : 2, lit: boarded ? 0 : lit, seed, trim, gableWall: wall,
  });

  // Flanking cafe & lounge wings framing the sunlit stone patio on 2x2+ lots
  if (big) {
    const wingW = du * 0.25;
    const wTopL = windowedBlock(f, u0 + 0.004, mainV1 + 0.004, u0 + wingW, v1, plazaY, 2, {
      wall: shade(wall, 0.96), trim, roof: roofCol, bayW: 0.14, lit, boarded, parapet: false, blind: [2], entrance: false,
    }, seed + 13);
    const wTopR = windowedBlock(f, u1 - wingW, mainV1 + 0.004, u1 - 0.004, v1, plazaY, 2, {
      wall: shade(wall, 0.96), trim, roof: roofCol, bayW: 0.14, lit, boarded, parapet: false, blind: [2], entrance: false,
    }, seed + 23);
    pitchedRoof(f, u0 + 0.004, mainV1 + 0.004, u0 + wingW, v1, wTopL, 0.07, roofCol, { kind: 'hip', overhang: 0.012, trim });
    pitchedRoof(f, u1 - wingW, mainV1 + 0.004, u1 - 0.004, v1, wTopR, 0.07, roofCol, { kind: 'hip', overhang: 0.012, trim });
  }

  // Double-height glazed Dining & Commons Conservatory projecting onto the patio
  const aw = big ? Math.min(du * 0.24, 0.34) : Math.min(du * 0.36, 0.24);
  const av0 = mainV1 + 0.003;
  const av1 = Math.min(hv - 0.1, mainV1 + (big ? 0.14 : 0.068));
  const aH = Math.max(FLOOR_H * 1.15, topY - plazaY - 0.02);
  f.rbox(f.b.g, -aw, av0, aw, av1, plazaY, aH, GLASS_VAULT, on ? { e: 0.52 } : {});
  f.rbox(s, -aw - 0.012, av0 - 0.002, aw + 0.012, av1 + 0.01, plazaY + aH, 0.015, trim);
  f.hip(s, 0, plazaY + aH + 0.015, (av0 + av1) * 0.5, aw * 2 + 0.02, av1 - av0 + 0.018, 0.055, wc(P.copper));
  detail(f, () => {
    const cols = Math.max(3, Math.round(aw * 14));
    for (let i = 0; i <= cols; i++) {
      f.box(m, -aw + (i / cols) * aw * 2, plazaY + 0.004, av1 + 0.004, 0.006, aH - 0.006, 0.006, P.steelDark);
    }
  });

  // Central octagonal clock cupola, brick chimney stacks & copper dome on the main ridge
  const ridgeV = (v0 + mainV1) * 0.5;
  const cupR = Math.min(0.085, du * 0.12);
  const cupBase = topY + 0.04;
  f.cyl(s, 0, cupBase, ridgeV, cupR * 1.12, 0.06, trim, 8);
  domeOnDrum(f, 0, ridgeV, cupBase + 0.06, cupR, 0.055 + (lv - 1) * 0.01, trim, wc(P.copper), true, boarded ? 0 : lit);
  if (du >= 0.65) {
    chimneyStack(f, u0 + du * 0.18, ridgeV, topY + 0.04, 0.095, shade(wall, 0.9), 0.036);
    chimneyStack(f, u1 - du * 0.18, ridgeV, topY + 0.04, 0.095, shade(wall, 0.9), 0.036);
  }
  if (lv >= 3 && !boarded) {
    flagPole(f, 0, ridgeV, cupBase + 0.06 + 0.055 + (lv - 1) * 0.01 + cupR + 0.06, 0.085, wc(rgb('#1f569c')));
  }

  // Sunlit outdoor cedar timber cafe deck with colorful parasols, bistro tables, festoon string lights & boxwood planters
  const patV = Math.min(hv - 0.062, av1 + (big ? 0.14 : 0.052));
  if (!boarded) {
    const paraCols: RGB[] = [wc(rgb('#c4403a')), wc(rgb('#2c6ba0')), wc(rgb('#d99e32'))];
    const count = big ? Math.min(4, 2 + Math.floor(lv / 2)) : 2;
    const span = big ? Math.min(du * 0.4, 0.4) : Math.min(du * 0.3, 0.2);
    const deckV0 = Math.min(patV - 0.03, av1 + 0.01);
    const deckV1 = Math.min(hv - 0.036, patV + 0.048);
    let deckY = plazaY;
    if (deckV1 - deckV0 >= 0.035 && span + 0.045 < hu - 0.035) {
      f.rbox(s, -(span + 0.045), deckV0, span + 0.045, deckV1, plazaY + 0.001, 0.007, wc(rgb('#9b6c46')));
      deckY = plazaY + 0.008;
    }
    detail(f, () => {
      for (let i = 0; i < count; i++) {
        const pu = count === 1 ? 0 : -span + (span * 2 * i) / (count - 1);
        parasol(f, pu, patV, deckY, paraCols[i % paraCols.length]);
        // Bistro cafe table base & chairs under each parasol
        f.cyl(s, pu, deckY, patV, 0.016, 0.024, trim, 6);
        f.box(s, pu - 0.022, deckY, patV, 0.011, 0.016, 0.011, wc(P.wood));
        f.box(s, pu + 0.022, deckY, patV, 0.011, 0.016, 0.011, wc(P.wood));
      }
      // Warm cafe festoon string lights strung above the student terrace (lit ONLY when powered)
      if (on && count >= 2) {
        const festY = deckY + 0.088;
        f.box(m, 0, festY + 0.006, patV, span * 2, 0.003, 0.003, P.steelDark);
        for (let i = 0; i < 5; i++) {
          const fu = -span + (span * 2 * i) / 4;
          f.box(f.b.e, fu, festY, patV, 0.01, 0.01, 0.01, WARM_LAMP, { e: 0.9 });
        }
      }
      // Brick boxwood planters flanking the conservatory
      const hedgeCol = wc(rgb('#2f6435'));
      if (aw + 0.07 < hu - 0.05) {
        for (const side of [-1, 1]) {
          const bu = side * (aw + 0.048);
          f.box(s, bu, plazaY + 0.002, (av0 + av1) * 0.5, 0.038, 0.018, Math.max(0.036, av1 - av0 - 0.01), shade(wall, 0.92), { top: hedgeCol });
        }
      }
    });
    if (big) {
      bench(f, -span * 0.5, hv - 0.052, true, plazaY);
      bench(f, span * 0.5, hv - 0.052, true, plazaY);
      f.tree(-hu + 0.09, hv - 0.08, 0.42, r(3));
      f.tree(hu - 0.09, hv - 0.08, 0.42, r(7));
    }
    lampPost(f, -Math.min(hu - 0.055, aw + 0.05), hv - 0.042, plazaY, 0.09, lit > 0);
    lampPost(f, Math.min(hu - 0.055, aw + 0.05), hv - 0.042, plazaY, 0.09, lit > 0);
  }
  if (!boarded) {
    detail(f, () => {
      // Bicycles, a menu board and a recycling pair at the street
      propBikeRack(f, -hu + 0.13, hv - 0.042, plazaY);
      propNotice(f, hu - 0.13, hv - 0.042, plazaY, wc(rgb('#2f3a33')), wc(P.stucco[0]));
      propBin(f, hu - 0.07, hv - 0.042, plazaY);
    });
  }
}

/**
 * Lecture Hall & Auditorium (`lecture_hall`): monumental neoclassical University Rotunda (UVA / Ivy League style)
 * with columned pedimented temple portico, brick-and-limestone rotunda drum, verdigris copper saucer dome & skylight oculus.
 */
function buildLectureHall(lot: Lot): void {
  const { f, hu, hv, level, r, lit, abandoned, damaged } = lot;
  const s = f.b.s, m = f.b.m;
  const boarded = abandoned || damaged;
  const on = lit > 0 && !boarded;
  const wc = (c: RGB): RGB => weatherCol(lot, c);
  const seed = lot.tx * 149 + lot.ty * 53 + 17;
  const lv = Math.max(1, Math.min(4, Math.round(level || 1)));
  const big = Math.min(hu, hv) >= 0.72;

  const plazaY = 0.016;
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(P.limestone[1]), 0.008, 0.008);
  const u0 = -hu + MARGIN + 0.015;
  const u1 = hu - MARGIN - 0.015;
  const v0 = -hv + MARGIN + 0.015;
  const v1 = hv - MARGIN - 0.075;
  const du = u1 - u0;
  const dv = v1 - v0;
  const brick = wc(P.bricks[0]);
  const trim = wc(P.limestone[2]);
  const copper = wc(P.copper);

  // Central cylindrical/12-sided Brick & Limestone Academic Rotunda
  const rotR = Math.min(big ? du * 0.31 : du * 0.46, dv * 0.44);
  const rotV = v0 + rotR + 0.02;
  const rotH = FLOOR_H * (big ? 2.5 : 2.1) + (lv - 1) * 0.028;

  // Flanking brick seminar wings on 2x2+ lots
  if (big && du * 0.5 - rotR >= 0.14) {
    const wV0 = rotV - rotR * 0.65;
    const wV1 = rotV + rotR * 0.55;
    for (const side of [-1, 1]) {
      const wu0 = side < 0 ? u0 : rotR + 0.006;
      const wu1 = side < 0 ? -rotR - 0.006 : u1;
      const wt = windowedBlock(f, wu0, wV0, wu1, wV1, plazaY, 2, {
        wall: shade(brick, 0.96), trim, roof: wc(SLATE_DEEP), bayW: 0.13, piers: true, lit, boarded, parapet: false, entrance: false,
      }, seed + (side < 0 ? 7 : 19));
      pitchedRoof(f, wu0, wV0, wu1, wV1, wt, 0.07, wc(SLATE_DEEP), { kind: 'hip', overhang: 0.012, trim });
    }
  }

  // Raised circular stone plinth + main brick rotunda drum + cornice ring
  f.cyl(s, 0, plazaY, rotV, rotR * 1.06, 0.036, trim, 12);
  f.cyl(s, 0, plazaY + 0.036, rotV, rotR, rotH, brick, 12, rotR, shade(trim, 0.92));
  const drumTop = plazaY + 0.036 + rotH;
  f.cyl(s, 0, drumTop, rotV, rotR * 1.07, 0.026, trim, 12);

  // Rhythmic tall arched auditorium windows & limestone pilasters around the rotunda drum
  const segs = 12;
  for (let i = 0; i < segs; i++) {
    const a = (i / segs) * Math.PI * 2;
    const px = Math.cos(a) * (rotR + 0.006);
    const pz = rotV + Math.sin(a) * (rotR + 0.006);
    f.cyl(s, px, plazaY + 0.036, pz, 0.01, rotH, trim, 5);
    // Warm glowing window panel midway between pilasters
    const am = ((i + 0.5) / segs) * Math.PI * 2;
    const wx = Math.cos(am) * (rotR + 0.005);
    const wz = rotV + Math.sin(am) * (rotR + 0.005);
    if (on) {
      f.box(f.b.e, wx, plazaY + 0.065, wz, 0.024, rotH * 0.62, 0.024, WARM_GLOW, { e: 0.62 });
    } else {
      f.box(f.b.g, wx, plazaY + 0.065, wz, 0.024, rotH * 0.62, 0.024, GLASS_DAY);
    }
  }

  // Stepped classical dome, roof balustrade ring, copper standing-seam ribs & glowing skylight oculus lantern
  const domeBase = drumTop + 0.026;
  f.cyl(s, 0, domeBase, rotV, rotR * 0.96, 0.024, shade(trim, 0.96), 12);
  domeOnDrum(f, 0, rotV, domeBase + 0.024, rotR * 0.88, 0.032, trim, copper, true, boarded ? 0 : lit);
  detail(f, () => {
    // Classical stone balustrade posts crowning the rotunda drum cornice
    const balR = rotR * 1.03;
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      f.cyl(s, Math.cos(a) * balR, domeBase, rotV + Math.sin(a) * balR, 0.008, 0.026, trim, 5);
    }
    // Copper standing-seam dome accent ribs rising over the verdigris cupola
    const ribBaseY = domeBase + 0.056;
    const ribR = rotR * 0.84;
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      f.cyl(m, Math.cos(a) * ribR * 0.85, ribBaseY, rotV + Math.sin(a) * ribR * 0.85, 0.006, rotR * 0.48, shade(copper, 0.78), 4, 0.003);
    }
  });

  // Classical columned entrance portico, pediment medallion, grand 2-tier steps & axial brick promenade facing +v
  const portHW = Math.min(rotR * 0.72, 0.22);
  const portFront = Math.min(hv - 0.08, rotV + rotR + 0.075);
  const portDepth = Math.max(0.048, portFront - (rotV + rotR * 0.86));
  portico(f, -portHW, portHW, portFront, portDepth, plazaY, rotH * 0.92, big ? 6 : 4, trim, true, wc(SLATE_DEEP));
  detail(f, () => {
    // Gilded sunburst pediment medallion on the temple gable face
    f.cyl(m, 0, plazaY + rotH * 0.92 + 0.048, portFront + 0.006, 0.018, 0.008, P.gold, 8);
    // 2-tier grand ceremonial stone steps descending onto the forecourt
    const step1V = Math.min(hv - 0.048, portFront + 0.02);
    const step2V = Math.min(hv - 0.032, portFront + 0.038);
    f.box(s, 0, plazaY + 0.003, step1V, portHW * 1.85, 0.018, 0.028, shade(trim, 0.95));
    if (step2V > step1V + 0.012) {
      f.box(s, 0, plazaY + 0.003, step2V, portHW * 2.02, 0.009, 0.022, shade(trim, 0.9));
    }
    // Brick axial promenade walk leading from the steps to the street edge
    if (hv - 0.024 - (step2V + 0.014) >= 0.025) {
      pad(f, -portHW * 0.55, step2V + 0.014, portHW * 0.55, hv - 0.024, wc(rgb('#a45a44')), plazaY + 0.002, 0.006);
    }
  });

  if (!boarded) {
    lampPost(f, -Math.min(hu - 0.055, portHW + 0.055), hv - 0.042, plazaY, 0.092, lit > 0);
    lampPost(f, Math.min(hu - 0.055, portHW + 0.055), hv - 0.042, plazaY, 0.092, lit > 0);
    if (big) {
      // Framed limestone tree beds flanking the rotunda forecourt
      f.box(s, -hu + 0.09, plazaY + 0.002, hv - 0.09, 0.085, 0.014, 0.085, trim, { top: wc(P.lawn) });
      f.box(s, hu - 0.09, plazaY + 0.002, hv - 0.09, 0.085, 0.014, 0.085, trim, { top: wc(P.lawn) });
      f.tree(-hu + 0.09, hv - 0.09, 0.44, r(2), false, plazaY + 0.014);
      f.tree(hu - 0.09, hv - 0.09, 0.44, r(6), false, plazaY + 0.014);
      if (lv >= 3) {
        flagPole(f, -portHW - 0.09, hv - 0.07, plazaY, 0.16, wc(rgb('#245084')));
        flagPole(f, portHW + 0.09, hv - 0.07, plazaY, 0.16, wc(rgb('#9c2a2e')));
      }
    }
  }
  if (!boarded) {
    detail(f, () => {
      propBikeRack(f, -hu + 0.13, hv - 0.036, plazaY);
      propNotice(f, hu - 0.13, hv - 0.036, plazaY, wc(P.copperDark), wc(P.white));
      for (const side of [-1, 1]) propRail(f, side * (portHW * 1.03), Math.min(hv - 0.07, portFront + 0.008), side * (portHW * 1.03), hv - 0.034, plazaY, P.steelDark);
    });
  }
}

/**
 * Collegiate Chapel & Carillon Bell Tower (`campus_chapel`): Collegiate Gothic limestone nave with steep slate
 * pitched roof, stepped buttresses, glowing stained-glass rose & lancet windows, and a soaring pinnacled carillon tower.
 */
function buildCampusChapel(lot: Lot): void {
  const { f, hu, hv, level, r, lit, abandoned, damaged } = lot;
  const s = f.b.s, m = f.b.m;
  const boarded = abandoned || damaged;
  const on = lit > 0 && !boarded;
  const wc = (c: RGB): RGB => weatherCol(lot, c);
  const lv = Math.max(1, Math.min(4, Math.round(level || 1)));
  const big = Math.min(hu, hv) >= 0.72;

  const plazaY = 0.012;
  groundPlaza(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, 0.006, {
    col: wc(P.lawn), curb: wc(P.limestone[2]), h: 0.006,
  });
  const stone = wc(CIV.sandstone);
  const trim = wc(CIV.creamBrickTrim);
  const roofCol = wc(SLATE_DEEP);
  const copper = wc(P.copper);
  const stainedLit = rgb('#ffb84d');
  const stainedDark = wc(rgb('#2e425c'));

  const u0 = -hu + MARGIN + 0.02;
  const u1 = hu - MARGIN - 0.02;
  const v0 = -hv + MARGIN + 0.02;
  const v1 = hv - MARGIN - 0.07;
  const du = u1 - u0;
  const dv = v1 - v0;

  // Brick axial approach walk from street edge to the Gothic West Portal
  pad(f, -0.055, v1 - 0.01, 0.055, hv - 0.024, wc(rgb('#a45a44')), plazaY, 0.004);

  // Vaulted Gothic Nave oriented along V (entrance on +v)
  const naveHW = Math.min(du * 0.28, big ? 0.3 : 0.22);
  const naveV0 = v0 + (big ? dv * 0.16 : 0.02);
  const naveV1 = v1;
  const naveH = FLOOR_H * (big ? 2.4 : 2.0);
  f.rbox(s, -naveHW, naveV0, naveHW, naveV1, plazaY, naveH, stone, { top: trim });
  plinth(f, -naveHW, naveV0, naveHW, naveV1, plazaY, 0.028, trim, 0.006);
  const naveRidgeH = naveHW * 0.85;
  pitchedRoof(f, -naveHW, naveV0, naveHW, naveV1, plazaY + naveH, naveRidgeH, roofCol, {
    kind: 'gable', ridgeU: false, overhang: 0.014, trim, gableWall: stone,
  });

  // Transept cross-wings on 2x2+ lots (cruciform Gothic chapel plan)
  if (big) {
    const trU = Math.min(du * 0.44, naveHW + 0.26);
    const trV0 = naveV0 + (naveV1 - naveV0) * 0.22;
    const trV1 = trV0 + Math.min(0.32, (naveV1 - naveV0) * 0.34);
    const trH = naveH * 0.88;
    for (const side of [-1, 1]) {
      const tu0 = side < 0 ? -trU : naveHW + 0.004;
      const tu1 = side < 0 ? -naveHW - 0.004 : trU;
      f.rbox(s, tu0, trV0, tu1, trV1, plazaY, trH, shade(stone, 0.97), { top: trim });
      pitchedRoof(f, tu0, trV0, tu1, trV1, plazaY + trH, naveRidgeH * 0.78, roofCol, {
        kind: 'gable', ridgeU: true, overhang: 0.012, trim, gableWall: shade(stone, 0.97),
      });
      // Stained-glass lancet window on each transept gable end
      const endU = side < 0 ? tu0 : tu1;
      archFace(f, on ? f.b.e : f.b.g, endU, (trV0 + trV1) * 0.5, side, 0, 0, 0.045, plazaY + 0.05, plazaY + trH * 0.82, on ? stainedLit : stainedDark, on ? 0.72 : 0, 0.005);
    }
  }

  // Grand Gothic West Portal + Luminous Stained-Glass Rose Window on the entrance gable (+v)
  const portalW = Math.min(0.068, naveHW * 0.38);
  archFace(f, s, 0, naveV1, 0, 1, 0, portalW + 0.012, plazaY + 0.006, plazaY + 0.145, trim, 0, 0.004);
  archFace(f, s, 0, naveV1, 0, 1, 0, portalW, plazaY + 0.006, plazaY + 0.132, DARK_RECESS, 0, 0.007);
  // Stained-glass Rose Window above the portal (glowing gold/amber when powered) with carved Gothic tracery crossbars
  const roseR = Math.min(0.058, naveHW * 0.32);
  const roseY = plazaY + naveH * 0.74;
  f.cyl(s, 0, roseY - roseR, naveV1 + 0.003, roseR * 1.15, 0.014, trim, 12);
  if (on) {
    f.box(f.b.e, 0, roseY - roseR * 0.72, naveV1 + 0.01, roseR * 1.45, roseR * 1.45, 0.008, stainedLit, { e: 0.82 });
  } else {
    f.box(f.b.g, 0, roseY - roseR * 0.72, naveV1 + 0.01, roseR * 1.45, roseR * 1.45, 0.008, stainedDark);
  }
  detail(f, () => {
    // Gothic stone rose-window mullions + pointed gable cross-finial + gilded crossing flèche on nave ridge
    f.box(s, 0, roseY - roseR * 0.72, naveV1 + 0.015, 0.007, roseR * 1.46, 0.005, trim);
    f.box(s, 0, roseY - 0.004, naveV1 + 0.015, roseR * 1.46, 0.007, 0.005, trim);
    f.cyl(m, 0, plazaY + naveH + naveRidgeH, naveV1 - 0.012, 0.005, 0.048, P.gold, 5, 0.001);
    f.box(m, 0, plazaY + naveH + naveRidgeH + 0.028, naveV1 - 0.012, 0.024, 0.005, 0.005, P.gold);
    // Slender copper & gold crossing flèche midway along the nave roof spine
    const flV = (naveV0 + naveV1) * 0.56;
    f.cyl(s, 0, plazaY + naveH + naveRidgeH - 0.01, flV, 0.018, 0.095, copper, 6, 0.003);
    f.cyl(m, 0, plazaY + naveH + naveRidgeH + 0.085, flV, 0.003, 0.036, P.gold, 4, 0.001);
  });

  // Rhythmic stepped Gothic buttresses & glowing lancet stained-glass windows along both nave walls
  const bays = big ? 4 : 3;
  for (let i = 0; i < bays; i++) {
    const bv = naveV0 + ((naveV1 - naveV0) * (i + 0.5)) / bays;
    for (const side of [-1, 1]) {
      const wu = side * naveHW;
      archFace(f, on ? f.b.e : f.b.g, wu, bv, side, 0, 0, 0.026, plazaY + 0.055, plazaY + naveH * 0.8, on ? stainedLit : stainedDark, on ? 0.68 : 0, 0.005);
    }
  }
  detail(f, () => {
    for (let i = 0; i <= bays; i++) {
      const bv = naveV0 + 0.02 + ((naveV1 - naveV0 - 0.04) * i) / bays;
      for (const side of [-1, 1]) {
        const bu = side * (naveHW + 0.014);
        f.box(s, bu, plazaY, bv, 0.026, naveH * 0.84, 0.022, trim);
        if (lv >= 2) pinnacle(f, bu, plazaY + naveH * 0.84, bv, 0.011, 0.068, trim);
      }
    }
  });

  // Soaring Gothic Carillon Bell Tower rising behind/at the crossing of the nave (Harkness / Duke Chapel silhouette)
  const twHalf = Math.min(0.11, big ? du * 0.12 : naveHW * 0.62);
  const twV = big ? naveV0 - twHalf * 0.35 : naveV0 + twHalf + 0.01;
  const twH = naveH + 0.3 + (lv - 1) * 0.065;
  const twU0 = -twHalf, twU1 = twHalf;
  const twV0 = Math.max(-hv + MARGIN + 0.015, twV - twHalf);
  const twV1 = twV0 + twHalf * 2;
  const twMidV = (twV0 + twV1) * 0.5;

  f.rbox(s, twU0, twV0, twU1, twV1, plazaY + 0.002, twH, stone, { top: trim });
  band(f, twU0, twV0, twU1, twV1, plazaY + twH * 0.56, 0.018, 0.009, trim);
  band(f, twU0, twV0, twU1, twV1, plazaY + twH - 0.022, 0.022, 0.011, trim);

  // Four illuminated Gothic clock/carillon belfry faces + dark arched louver vents on the upper tower stage
  const cfY = plazaY + twH * 0.78;
  const cfR = Math.min(0.036, twHalf * 0.42);
  clockFace(f, 0, twV1 + 0.003, 0, 1, cfY, cfR, on);
  clockFace(f, 0, twV0 - 0.003, 0, -1, cfY, cfR, on);
  clockFace(f, twU1 + 0.003, twMidV, 1, 0, cfY, cfR, on);
  clockFace(f, twU0 - 0.003, twMidV, -1, 0, cfY, cfR, on);
  detail(f, () => {
    const lvY0 = plazaY + twH * 0.59;
    const lvY1 = plazaY + twH * 0.71;
    const lvW = Math.min(0.024, twHalf * 0.34);
    archFace(f, s, 0, twV1, 0, 1, 0, lvW, lvY0, lvY1, DARK_RECESS, 0, 0.004);
    archFace(f, s, 0, twV0, 0, -1, 0, lvW, lvY0, lvY1, DARK_RECESS, 0, 0.004);
    archFace(f, s, twU1, twMidV, 1, 0, 0, lvW, lvY0, lvY1, DARK_RECESS, 0, 0.004);
    archFace(f, s, twU0, twMidV, -1, 0, 0, lvW, lvY0, lvY1, DARK_RECESS, 0, 0.004);
  });

  // Four tall carved Gothic corner pinnacles + slender verdigris copper carillon spire & gilded finial
  const twTop = plazaY + twH + 0.002;
  for (const pu of [twU0 + 0.01, twU1 - 0.01]) {
    for (const pv of [twV0 + 0.01, twV1 - 0.01]) {
      pinnacle(f, pu, twTop, pv, 0.016, 0.11, trim);
    }
  }
  const spireH = 0.22 + (lv - 1) * 0.035;
  f.cyl(s, 0, twTop, twMidV, twHalf * 0.68, spireH, copper, 8, 0.006);
  f.cyl(m, 0, twTop + spireH, twMidV, 0.005, 0.075, P.gold, 5, 0.002);
  f.box(m, 0, twTop + spireH + 0.048, twMidV, 0.036, 0.007, 0.007, P.gold);

  // Low carved limestone churchyard boundary wall, wrought-iron gate piers, shade trees & lanterns
  if (u1 > 0.14) {
    const wallV = hv - 0.036;
    f.rbox(s, u0, wallV - 0.009, -0.078, wallV + 0.009, plazaY, 0.032, stone, { top: trim });
    f.rbox(s, 0.078, wallV - 0.009, u1, wallV + 0.009, plazaY, 0.032, stone, { top: trim });
    for (const side of [-1, 1]) {
      f.box(s, side * 0.076, plazaY, wallV, 0.026, 0.064, 0.026, trim);
      if (on) {
        f.box(f.b.e, side * 0.076, plazaY + 0.064, wallV, 0.014, 0.016, 0.014, WARM_LAMP, { e: 0.86 });
      }
    }
  }
  if (!boarded) {
    lampPost(f, -Math.min(hu - 0.055, naveHW + 0.04), hv - 0.045, plazaY, 0.09, lit > 0);
    lampPost(f, Math.min(hu - 0.055, naveHW + 0.04), hv - 0.045, plazaY, 0.09, lit > 0);
    f.tree(-hu + 0.1, hv - 0.09, 0.44, r(2));
    f.tree(hu - 0.1, hv - 0.09, 0.44, r(5));
  }
  detail(f, () => {
    // Churchyard headstones along both sides and two clipped yews by the door
    for (const side of [-1, 1]) {
      for (let i = 0; i < 3; i++) {
        const gv = -0.16 + i * 0.09;
        f.box(s, side * (hu - 0.075), plazaY, gv, 0.026, 0.026 + (i % 2) * 0.008, 0.009, wc(i % 2 ? P.limestone[3] : P.concrete[1]));
      }
      f.cyl(s, side * (portalW + 0.07), plazaY, Math.min(hv - 0.075, naveV1 + 0.03), 0.019, 0.066, wc(P.hedge), 5, 0.002);
    }
  });
}

export const CIVIC_BUILDERS: Record<CivicStructureType, (lot: Lot) => void> = {
  town_hall: buildTownHall,
  mayors_manor: buildMayorsManor,
  hospital: buildHospital,
  school: buildSchool,
  high_school: buildHighSchool,
  university: buildUniversity,
  academy: buildAcademy,
  library: buildLibrary,
  campus_dorm: buildCampusDorm,
  science_hall: buildScienceHall,
  campus_quad: buildCampusQuad,
  campus_field: buildCampusField,
  student_union: buildStudentUnion,
  lecture_hall: buildLectureHall,
  campus_chapel: buildCampusChapel,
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
  water_taxi_stop: buildWaterTaxiStop,
  seawall: buildSeawall,
  flood_dam: buildFloodDam,
  cemetery: buildCemetery,
  crematorium: buildCrematorium,
  homeless_shelter: buildHomelessShelter,
  mayors_statue: keepColours(buildMayorsStatue),
};

function buildCemetery(lot: Lot): void {
  const { f, hu, hv, lit, abandoned, damaged, scorched } = lot;
  const s = f.b.s;
  const boarded = abandoned || damaged || scorched;
  const on = lit > 0 && !boarded;
  const wc = (c: RGB): RGB => weatherCol(lot, c);
  const seed = lot.tx * 97 + lot.ty;

  // Landscaped lawn pad inside lot bounds
  const plazaY = groundPlaza(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, 0, {
    col: wc(P.lawnDark),
    curb: wc(P.limestone[2]),
    h: 0.012,
  });

  const wallCol = wc(P.limestone[1]);
  const capCol = wc(P.limestone[3]);
  const iron = wc(P.steelDark);
  const wU = hu - 0.04;
  const wV = hv - 0.04;

  // Perimeter stone wall segments (non-overlapping corner layout, open front gate)
  f.box(s, 0, plazaY, -wV, wU * 2 - 0.04, 0.046, 0.024, wallCol, { top: capCol });
  f.box(s, -wU, plazaY, 0, 0.024, 0.046, wV * 2 - 0.04, wallCol, { top: capCol });
  f.box(s, wU, plazaY, 0, 0.024, 0.046, wV * 2 - 0.04, wallCol, { top: capCol });
  f.box(s, -wU * 0.56, plazaY, wV, wU * 0.78, 0.046, 0.024, wallCol, { top: capCol });
  f.box(s, wU * 0.56, plazaY, wV, wU * 0.78, 0.046, 0.024, wallCol, { top: capCol });

  // Front gate piers and iron arch (gilded finials when consecrated; warm lamps stacked cleanly atop)
  for (const side of [-1, 1]) {
    f.box(s, side * 0.13, plazaY, wV, 0.036, 0.088, 0.036, capCol);
    const finialTop = lot.t.cemeteryConsecrated ? plazaY + 0.106 : plazaY + 0.088;
    if (lot.t.cemeteryConsecrated) {
      f.box(s, side * 0.13, plazaY + 0.088, wV, 0.026, 0.018, 0.026, rgb('#d97706'));
    }
    if (on) {
      f.box(f.b.e, side * 0.13, finialTop, wV, 0.02, 0.022, 0.02, WARM_LAMP, { e: 2.65 });
    }
  }
  f.box(f.b.m, 0, plazaY + 0.072, wV, 0.224, 0.012, 0.014, iron);

  // Non-overlapping gravel paths (3 distinct segments so zero coplanar faces)
  const pathY = plazaY + 0.002;
  pad(f, -0.055, -0.04, 0.055, wV - 0.02, wc(P.gravel), pathY, 0.006);
  pad(f, -wU + 0.08, -0.14, -0.06, -0.04, wc(P.gravel), pathY, 0.006);
  pad(f, 0.06, -0.14, wU - 0.08, -0.04, wc(P.gravel), pathY, 0.006);

  // Stone Memorial Chapel at north center (-v)
  const cU0 = -0.22, cU1 = 0.22, cV0 = -wV + 0.14, cV1 = -0.22;
  const chapelTop = windowedBlock(f, cU0, cV0, cU1, cV1, plazaY, 1, {
    wall: wc(P.limestone[2]),
    trim: capCol,
    roof: wc(SLATE_ROOF),
    bayW: 0.14,
    lit: on ? lit : 0,
    boarded,
    parapet: false,
  }, seed);
  pitchedRoof(f, cU0, cV0, cU1, cV1, chapelTop, 0.11, wc(SLATE_DEEP), {
    kind: 'gable',
    overhang: 0.015,
    lit: on ? lit : 0,
    seed,
    trim: capCol,
  });
  // Small bell spire atop chapel ridge
  f.box(s, 0, chapelTop + 0.11, (cV0 + cV1) * 0.5, 0.055, 0.075, 0.055, capCol);
  f.cyl(s, 0, chapelTop + 0.185, (cV0 + cV1) * 0.5, 0.04, 0.075, wc(P.copper), 4, 0.004);

  if (!boarded) {
    f.tree(-wU + 0.14, -wV + 0.14, 0.48, lot.r(3), true);
    f.tree(wU - 0.14, -wV + 0.14, 0.48, lot.r(7), true);
    f.tree(-wU + 0.14, wV - 0.14, 0.44, lot.r(11), true);
    f.tree(wU - 0.14, wV - 0.14, 0.44, lot.r(13), true);
  }

  // Consecrated Historic Memorial Park: central granite obelisk, floral planter beds, warm gold uplights
  if (lot.t.cemeteryConsecrated) {
    f.box(s, 0, pathY + 0.006, 0.02, 0.12, 0.022, 0.12, wc(P.limestone[1]));
    f.cyl(s, 0, pathY + 0.028, 0.02, 0.042, 0.18, wc(P.limestone[3]), 4, 0.014);
    f.box(s, 0, pathY + 0.208, 0.02, 0.022, 0.018, 0.022, rgb('#eab308'));
    for (const qSide of [-1, 1] as const) {
      f.box(s, qSide * 0.12, plazaY + 0.002, 0.12, 0.07, 0.018, 0.055, wc(rgb('#78350f')));
      f.box(s, qSide * 0.12, plazaY + 0.02, 0.12, 0.058, 0.016, 0.044, rgb(qSide < 0 ? '#e11d48' : '#f59e0b'));
    }
    if (on) {
      f.box(f.b.e, 0, pathY + 0.029, 0.09, 0.02, 0.012, 0.02, WARM_LAMP, { e: 2.75 });
    }
  }

  // Crematorium transfer staging canopy & crate carts when actively transferring remains
  if (lot.t.cemeteryTransferring) {
    for (const [px, pz] of [[-0.24, 0.2], [-0.08, 0.2], [-0.24, 0.34], [-0.08, 0.34]] as const) {
      f.box(s, px, plazaY, pz, 0.014, 0.082, 0.014, wc(P.timber));
    }
    f.box(s, -0.16, plazaY + 0.082, 0.27, 0.2, 0.012, 0.18, rgb('#d97706'));
    f.box(s, -0.16, plazaY, 0.27, 0.08, 0.036, 0.055, wc(P.concrete[2]));
  }

  const maxCap = cemeteryLotCapacity(lot.t);
  const used = lot.t.cemeteryUsed ?? 0;
  const fillTier = used <= 0 ? 0 : Math.min(3, Math.ceil((used / maxCap) * 3));

  detail(f, () => {
    // Corner limestone family mausoleum in the quiet northeast terrace (+u, -v)
    f.box(s, wU - 0.26, plazaY, -wV + 0.26, 0.14, 0.085, 0.12, wallCol, { top: capCol });
    f.gable(s, wU - 0.26, plazaY + 0.085, -wV + 0.26, 0.156, 0.136, 0.036, wc(SLATE_DEEP), true, 0.008);
    f.box(s, wU - 0.26, plazaY, -wV + 0.323, 0.036, 0.056, 0.006, iron);
    // Rows of deterministic headstones scaled across 4 fill tiers (0 = starter stones, 3 = full quadrants)
    for (const qSide of [-1, 1]) {
      for (let row = 0; row < 3; row++) {
        if (fillTier === 0 && row > 0) continue;
        if (fillTier === 1 && row > 1) continue;
        const gv = 0.06 + row * 0.22;
        for (let col = 0; col < 3; col++) {
          if (fillTier === 0 && col > 1) continue;
          if (fillTier === 1 && qSide > 0) continue;
          if (lot.t.cemeteryTransferring && qSide === -1 && col === 0 && row === 1) continue;
          const gu = qSide * (0.18 + col * 0.2);
          if (row === 1 && col === 1) {
            f.box(s, gu, plazaY, gv, 0.044, 0.016, 0.044, wallCol);
            f.cyl(s, gu, plazaY + 0.016, gv, 0.016, 0.075, capCol, 4, 0.004);
          } else {
            const h = 0.032 + ((row + col) % 2) * 0.012;
            f.box(s, gu, plazaY, gv, 0.032, h, 0.012, wc((row + col) % 2 === 0 ? P.limestone[3] : P.concrete[1]));
          }
        }
      }
      if (fillTier >= 2) {
        for (let row = 0; row < 2; row++) {
          if (fillTier === 2 && row > 0) continue;
          const gv = -0.34 - row * 0.22;
          for (let col = 0; col < 2; col++) {
            if (qSide === 1 && col === 1) continue;
            const gu = qSide * (0.36 + col * 0.2);
            f.box(s, gu, plazaY, gv, 0.03, 0.034, 0.012, wc(P.limestone[2]));
          }
        }
      }
    }
    if (!boarded) {
      lampPost(f, -0.1, 0.3, plazaY, 0.09, on);
      lampPost(f, 0.1, -0.12, plazaY, 0.09, on);
    }
  });

  farOnly(f, () => {
    // Clean distant marker plaque on the green pad
    f.box(s, 0, plazaY, 0.24, 0.32, 0.018, 0.22, wc(P.limestone[2]));
  });
}

function buildCrematorium(lot: Lot): void {
  const { f, hu, hv, lit, abandoned, damaged, scorched } = lot;
  const s = f.b.s;
  const boarded = abandoned || damaged || scorched;
  const on = lit > 0 && !boarded;
  const wc = (c: RGB): RGB => weatherCol(lot, c);
  const seed = lot.tx * 113 + lot.ty;

  const plazaY = groundPlaza(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, 0, {
    col: wc(P.concrete[2]),
    curb: wc(P.limestone[1]),
    h: 0.01,
  });

  const u0 = -hu + MARGIN;
  const u1 = hu - MARGIN;
  const v0 = -hv + MARGIN;
  const v1 = hv - MARGIN * 1.15;

  // Main limestone & warm brick memorial hall
  const hallTop = windowedBlock(f, u0, v0, u1, v1, plazaY, 2, {
    wall: wc(P.limestone[1]),
    trim: wc(P.limestone[3]),
    roof: wc(SLATE_ROOF),
    bayW: 0.14,
    lit: on ? lit : 0,
    boarded,
    parapet: false,
    clutter: false,
  }, seed);

  // Recessed dark roof membrane + central penthouse skylight (distinct Y layers, no z-fighting)
  f.box(s, 0, hallTop, 0, (u1 - u0) * 0.62, 0.028, (v1 - v0) * 0.62, wc(SLATE_DEEP));
  if (on) {
    f.box(f.b.e, 0, hallTop + 0.028, 0.04, 0.15, 0.014, 0.11, WARM_GLOW, { e: 2.65 });
  }

  // Tall slender stone flue chimney at rear corner (-u, -v), clear of central penthouse
  const chimU = u0 + 0.07;
  const chimV = v0 + 0.07;
  f.box(s, chimU, hallTop, chimV, 0.072, 0.24, 0.072, wc(P.bricks[0]), { top: wc(P.limestone[3]) });
  f.box(s, chimU, hallTop + 0.24, chimV, 0.09, 0.02, 0.09, wc(P.limestone[3]));
  if (on) {
    smokePuffs(f, chimU, hallTop + 0.265, chimV, 0.022, 3);
  }

  // Welcoming front entrance portico on +v
  emitFrontEntry(f, 0, v1, plazaY, 0.048, 0.086, wc(P.limestone[2]), wc(P.door), on);

  detail(f, () => {
    for (const side of [-1, 1]) {
      f.box(s, side * (hu - 0.085), plazaY, v1 + 0.02, 0.06, 0.032, 0.04, wc(P.hedge));
    }
    // A quiet memorial front: porch columns under a stone lintel, urns, memorial wreath beds and roof lanterns
    for (const side of [-1, 1]) {
      f.cyl(s, side * 0.068, plazaY, v1 + 0.038, 0.01, 0.112, wc(P.limestone[3]), 6);
      urn(f, side * 0.1, v1 + 0.035, plazaY, wc(P.limestone[2]), 1.1);
      gardenBed(f, side * (hu - 0.21), v1 + 0.028, plazaY, 0.12, 0.032, wc(rgb('#d9c9e8')), wc(P.limestone[3]));
      roofLantern(f, side * (u1 - 0.09), v1 - 0.09, hallTop + 0.002, 0.028, wc(P.limestone[2]), wc(P.copper), 0.034);
    }
    f.box(s, 0, plazaY + 0.112, v1 + 0.023, 0.17, 0.018, 0.044, wc(P.limestone[3]));
    f.gable(s, 0, plazaY + 0.13, v1 + 0.022, 0.182, 0.052, 0.032, wc(SLATE_DEEP), false, 0.002);
    if (!boarded) {
      lampPost(f, -0.15, hv - 0.04, plazaY, 0.09, on);
      lampPost(f, 0.15, hv - 0.04, plazaY, 0.09, on);
    }
  });
}

function buildHomelessShelter(lot: Lot): void {
  const { f, hu, hv, lit, abandoned, damaged, scorched } = lot;
  const s = f.b.s;
  const boarded = abandoned || damaged || scorched;
  const on = lit > 0 && !boarded;
  const wc = (c: RGB): RGB => weatherCol(lot, c);
  const seed = lot.tx * 137 + lot.ty;

  const plazaY = groundPlaza(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, 0, {
    col: wc(P.concrete[1]),
    curb: wc(P.limestone[2]),
    h: 0.01,
  });

  const u0 = -hu + MARGIN;
  const u1 = hu - MARGIN;
  const v0 = -hv + MARGIN;
  const v1 = hv - MARGIN * 1.25;

  // Warm 2-story brick community sanctuary
  const topY = windowedBlock(f, u0, v0, u1, v1, plazaY, 2, {
    wall: wc(P.bricks[1]),
    trim: wc(P.limestone[2]),
    roof: wc(P.terracotta),
    bayW: 0.13,
    lit: on ? lit : 0,
    boarded,
    parapet: false,
  }, seed);

  pitchedRoof(f, u0, v0, u1, v1, topY, 0.095, wc(P.terracotta), {
    kind: 'hip',
    overhang: 0.015,
    dormers: 1,
    lit: on ? lit : 0,
    seed,
    trim: wc(P.limestone[2]),
  });

  // Front canopy awning & warm doorway (solid doorframe + recessed glow clear of windowedBlock 0.004 trim)
  awning(f, 0, -0.18, 0.18, v1, plazaY + 0.075, 0.055, wc(TEAL));
  f.box(s, 0, plazaY, v1 + 0.002, 0.074, 0.064, 0.002, wc(P.door));
  if (on) {
    f.box(f.b.e, 0, plazaY + 0.01, v1 + 0.0045, 0.056, 0.048, 0.002, WARM_GLOW, { e: 2.65 });
  }

  detail(f, () => {
    bench(f, -0.17, hv - 0.06, false, plazaY);
    bench(f, 0.17, hv - 0.06, false, plazaY);
    f.box(s, -hu + 0.08, plazaY, hv - 0.06, 0.055, 0.024, 0.04, wc(P.hedge));
    f.box(s, hu - 0.08, plazaY, hv - 0.06, 0.055, 0.024, 0.04, wc(P.hedge));
    // Welcome board over the awning, chimneys, roof lights, donated crates and the soup table
    signBoard(f, 0, v1, 0, 1, -0.14, 0.14, plazaY + 0.104, plazaY + 0.132, wc(TEAL), P.white, 7, 0.016);
    for (const side of [-1, 1]) chimneyPot(f, side * (u1 - 0.14), v0 + 0.12, topY + 0.02, 0.09, wc(P.bricks[0]), wc(P.limestone[2]));
    skylight(f, 0, v0 + 0.09, topY + 0.04, 0.09, 0.05, wc(P.limestone[2]));
    crateStack(f, hu - 0.1, v1 + 0.033, plazaY);
    barrels(f, -hu + 0.085, v1 + 0.03, plazaY, 2);
    const tu = -hu + 0.27;
    f.box(s, tu, plazaY + 0.022, v1 + 0.032, 0.09, 0.006, 0.032, wc(P.woodLight));
    for (const d of [-0.036, 0.036]) f.box(s, tu + d, plazaY, v1 + 0.032, 0.006, 0.022, 0.026, wc(P.wood));
    f.cyl(f.b.m, tu - 0.018, plazaY + 0.028, v1 + 0.032, 0.014, 0.02, wc(P.steelDark), 7, 0.015);
    if (!boarded) {
      lampPost(f, 0, hv - 0.04, plazaY, 0.09, on);
    }
  });
}

function buildMayorsStatue(lot: Lot): void {
  const { f, hu, hv, lit, abandoned, damaged, scorched } = lot;
  const s = f.b.s;
  const boarded = abandoned || damaged || scorched;
  const on = lit > 0 && !boarded;
  const wc = (c: RGB): RGB => weatherCol(lot, c);

  // Paved civic stone plaza pad
  const plazaY = groundPlaza(f, -hu + 0.03, -hv + 0.03, hu - 0.03, hv - 0.03, 0, {
    col: wc(P.limestone[1]),
    curb: wc(P.limestone[3]),
    h: 0.014,
  });

  const stoneBase = wc(P.limestone[2]);
  const stoneTrim = wc(P.limestone[3]);
  const bronze = wc(rgb('#a16207'));
  const bronzeDark = wc(rgb('#78350f'));
  const goldTrim = wc(rgb('#facc15'));

  // Stepped pedestal tier stays in core across all LODs
  const step1Top = plazaY + 0.036;
  f.box(s, 0, plazaY, 0, 0.25, 0.036, 0.25, stoneBase);

  // Detailed monument column, sculpted bronze Mayor hero figure, floodlights, hedges & corner lamps (near LOD only)
  detail(f, () => {
    const step2Top = step1Top + 0.042;
    f.box(s, 0, step1Top, 0, 0.17, 0.042, 0.17, stoneTrim);

    const shaftTop = step2Top + 0.165;
    f.cyl(s, 0, step2Top, 0, 0.058, 0.165, stoneTrim, 8, 0.046);
    f.box(s, 0, shaftTop, 0, 0.10, 0.018, 0.10, stoneBase);

    const figBase = shaftTop + 0.018;
    // Bronze plinth, draped robe/cloak, torso, sash, laureate head, raised arm & gilded torch
    floodWash(
      lot,
      FLOOD_CROWN_E,
      (bat) => {
        f.box(bat, 0, figBase, 0, 0.068, 0.010, 0.068, bronzeDark);
        f.cyl(bat, 0, figBase + 0.010, -0.004, 0.025, 0.052, bronzeDark, 8, 0.019);
        f.box(bat, 0, figBase + 0.062, 0, 0.036, 0.034, 0.024, bronze);
        f.box(bat, 0, figBase + 0.066, 0.014, 0.034, 0.008, 0.004, goldTrim);
        f.cyl(bat, 0, figBase + 0.096, 0.001, 0.012, 0.020, bronze, 8, 0.011);
        f.cyl(bat, 0, figBase + 0.116, 0.001, 0.013, 0.005, goldTrim, 8);
        // Raised right arm (+u) holding the torch clear of torso
        f.box(bat, 0.024, figBase + 0.088, 0.006, 0.011, 0.032, 0.011, bronze);
        f.cyl(bat, 0.024, figBase + 0.120, 0.006, 0.006, 0.026, goldTrim, 6, 0.009);
      },
      f.b.m
    );
    const torchTopY = figBase + 0.146;
    if (on) {
      f.box(f.b.e, 0.024, torchTopY, 0.006, 0.018, 0.024, 0.018, WARM_GLOW, { e: 2.8 });
    } else {
      f.box(s, 0.024, torchTopY, 0.006, 0.018, 0.022, 0.018, goldTrim);
    }

    f.box(s, -hu + 0.08, plazaY, -hv + 0.08, 0.06, 0.024, 0.06, wc(P.hedge));
    f.box(s, hu - 0.08, plazaY, -hv + 0.08, 0.06, 0.024, 0.06, wc(P.hedge));
    // Name plaque, chain-linked posts round the pedestal, flower beds, urns and benches facing the figure
    f.box(f.b.m, 0, plazaY + 0.008, 0.128, 0.08, 0.024, 0.005, goldTrim);
    for (const side of [-1, 1]) {
      for (const sv of [-0.17, 0, 0.17]) f.cyl(f.b.m, side * 0.17, plazaY, sv, 0.006, 0.032, wc(P.steelDark), 5);
      f.box(f.b.m, side * 0.17, plazaY + 0.024, 0, 0.003, 0.003, 0.34, wc(P.steelDark));
      gardenBed(f, side * (hu - 0.11), 0, plazaY, 0.07, 0.3, wc(rgb('#c9566a')), stoneTrim);
      gardenBed(f, side * 0.17, hv - 0.11, plazaY, 0.14, 0.055, wc(rgb('#e3b23c')), stoneTrim);
      urn(f, side * 0.2, -hv + 0.11, plazaY, stoneTrim, 1.3);
      bench(f, side * 0.17, -hv + 0.2, true, plazaY);
    }
    if (!boarded) {
      lampPost(f, -hu + 0.08, hv - 0.08, plazaY, 0.085, on);
      lampPost(f, hu - 0.08, hv - 0.08, plazaY, 0.085, on);
    }
  });

  floodlights(lot, f, hu, hv, plazaY, 2);

  // Simplified far silhouette substituting cleanly above step1
  farOnly(f, () => {
    f.box(s, 0, step1Top, 0, 0.14, 0.25, 0.14, stoneTrim);
  });
}
