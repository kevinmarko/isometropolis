/**
 * Shared 3D construction site geometry & anchor layout.
 *
 * Used by BOTH:
 *  - Static chunk builder (`render3d/buildings/constructionSite3d.ts`): stationary crane mast(s),
 *    hoist rail mast, foundation/excavation, rising frame/slabs/cladding, scaffolding.
 *  - Dynamic 60 FPS animation layer (`render3d/dynamic/constructionAnim.ts`): slewing crane jibs,
 *    trolleys, cables, lifted payloads, climbing hoist cages, spinning cement mixers, digging
 *    excavators, hard-hat site workers, welding sparks, dust puffs, and beacons.
 *
 * Sharing one deterministic coordinate layout guarantees the animated crane jib sits flush on
 * top of the static mast and the animated hoist cage tracks its static rail at every rotation,
 * elevation, and footprint size.
 */
import type { StructureType, Tile } from '../../types.ts';
import {
  classifyConstructionTier,
  getConstructionStage,
  isMegaConstructionSite,
  type ConstructionStage,
  type ConstructionTier,
} from '../../sim/construction.ts';
import { resolveBuildingPlacementRot, usesAutoAlignmentRot } from '../../sim/stationAlignment.ts';
import { FLOOR_H, hash01 } from '../coords3d.ts';

export interface LocalWorldPoint {
  localU: number;
  localV: number;
  localY: number;
  wx: number;
  wy: number;
  wz: number;
}

export interface CraneAnchorLayout {
  localU: number;
  localV: number;
  baseY: number;
  mastH: number;
  mastTopY: number;
  wx: number;
  wy: number;
  wz: number;
  jibLen: number;
  counterJibLen: number;
  craneKind: 'compact' | 'tower' | 'heavy' | 'luffing';
  isLuffing?: boolean;
  luffMinPitch?: number;
  luffMaxPitch?: number;
  baseYaw: number;
  phaseOffset: number;
  /** World-space bounds of the site for keeping crane sweeps visually over the lot. */
  sweepArc: number;
}

const LUFFING_CRANE_STRUCTURES = new Set<StructureType>([
  'office_tower',
  'apartment',
  'stock_exchange',
  'observation_tower',
  'grand_hotel',
  'karaoke_tower',
  'department_store',
  'neon_casino',
  'mayors_manor',
]);

export interface HoistLayout {
  enabled: boolean;
  localU: number;
  localV: number;
  minY: number;
  maxY: number;
  wx: number;
  baseWy: number;
  wz: number;
  facingYaw: number;
}

export interface PropAnchorLayout {
  enabled: boolean;
  localU: number;
  localV: number;
  localY: number;
  wx: number;
  wy: number;
  wz: number;
  yaw: number;
}

export interface BeaconAnchor {
  wx: number;
  wy: number;
  wz: number;
  kind: 'red' | 'amber';
  phase: number;
}

export interface ConstructionSiteLayout {
  tier: ConstructionTier;
  isMega: boolean;
  stage: ConstructionStage;
  cx: number;
  cz: number;
  y0: number;
  rot: number;
  hu: number;
  hv: number;
  /** Building inner footprint bounds in lot-local (u, v). */
  bu0: number;
  bu1: number;
  bv0: number;
  bv1: number;
  targetH: number;
  currentH: number;
  floors: number;
  topFrame: number;
  coreTopY: number;
  cranes: CraneAnchorLayout[];
  hoist: HoistLayout;
  mixer: PropAnchorLayout;
  excavator: PropAnchorLayout;
  workerWaypoints: LocalWorldPoint[];
  weldZones: LocalWorldPoint[];
  dustOrigin: { wx: number; wy: number; wz: number; radius: number };
  beacons: BeaconAnchor[];
}

const SITE_MARGIN = 0.06;

/**
 * Accurate target height (in world units) for ANY of the 141 StructureTypes while under construction.
 */
export function targetConstructionHeight(
  st: StructureType,
  level: number,
  area: number,
  density = 1
): number {
  const lv = Math.max(1, level || 1);
  switch (st) {
    case 'office_tower':
    case 'stock_exchange':
      return FLOOR_H * (8 + lv * 2.5 + (area >= 4 ? 4 : 0) + (area >= 9 ? 3 : 0));
    case 'observation_tower':
      return FLOOR_H * (11 + lv * 2);
    case 'department_store':
      return FLOOR_H * (5 + lv * 2 + (area >= 4 ? 2.5 : 0));
    case 'apartment':
      return FLOOR_H * (density >= 3 ? 7 + lv * 2 + (area >= 4 ? 3 : 0) : 3.5 + lv * 1.6 + (area >= 4 ? 2 : 0));
    case 'karaoke_tower':
      return FLOOR_H * (5 + lv * 1.4);
    case 'cathedral':
    case 'mage_tower':
    case 'lighthouse':
      return FLOOR_H * (6.5 + lv * 1.2);
    case 'wonder':
    case 'solar_colossus':
    case 'poseidon_harbor':
    case 'titan_foundry':
    case 'world_tree_sanctum':
    case 'sovereign_monument':
    case 'spaceport':
    case 'grand_central':
      return FLOOR_H * (8 + (area >= 9 ? 2 : 0));
    case 'theme_park_gate':
    case 'roller_coaster':
    case 'ferris_wheel':
      return 0.92;
    case 'neon_casino':
      return FLOOR_H * (8.5 + lv * 1.6);
    case 'nuclear_plant':
    case 'plasma_gasifier':
    case 'stadium':
    case 'arena':
    case 'opera_house':
    case 'botanical_dome':
    case 'museum':
    case 'art_museum':
    case 'natural_history_museum':
    case 'cargo_seaport':
    case 'power_plant':
    case 'gas_plant':
    case 'hydro_dam':
    case 'town_hall':
    case 'mayors_manor':
    case 'hospital':
    case 'university':
    case 'citadel':
    case 'airdock':
      return FLOOR_H * (6.2 + lv * 0.9);
    case 'water_park':
    case 'beach_resort':
    case 'zoo':
      return 0.65;
    case 'townhouse':
    case 'emporium':
    case 'bank':
    case 'rooftop_bar':
    case 'cocktail_bar':
    case 'boutique_arcade':
    case 'nightclub':
    case 'cabaret_theater':
    case 'business_park':
    case 'showroom':
    case 'data_center':
    case 'logistics_hub':
    case 'pharma_lab':
    case 'auto_plant':
    case 'electronics_plant':
    case 'food_plant':
    case 'cannery':
    case 'sawmill':
    case 'paper_mill':
    case 'ore_extractor':
    case 'grand_bakery':
    case 'printing_press_works':
    case 'mega_gigafactory':
    case 'fiber_hub':
    case 'prison':
    case 'rehab_center':
    case 'emergency_shelter':
    case 'commemorative_plaza':
    case 'brewery':
    case 'furniture_mill':
    case 'textile_plant':
    case 'factory':
    case 'warehouse':
    case 'school':
    case 'high_school':
    case 'library':
    case 'academy':
    case 'fire_station':
    case 'police_station':
    case 'courthouse':
    case 'train_station':
    case 'metro_station':
    case 'transit_depot':
    case 'freight_depot':
    case 'parking_garage':
    case 'barracks':
    case 'campus_dorm':
    case 'science_hall':
    case 'student_union':
    case 'lecture_hall':
    case 'campus_chapel':
    case 'incinerator':
    case 'water_treatment':
    case 'sewage_plant':
    case 'recycling_center':
      return FLOOR_H * (2.8 + lv * 0.85 + (area >= 4 ? 1.2 : 0));
    case 'wind_turbine':
      return FLOOR_H * 6;
    case 'farm':
    case 'solar_farm':
    case 'landfill':
    case 'compost_yard':
    case 'campus_quad':
    case 'campus_field':
    case 'campsite':
    case 'naturist_camp':
      return FLOOR_H * 1.3;
    case 'card_room':
    case 'gay_bar':
    case 'jazz_club':
    case 'pool_hall':
    case 'izakaya_alley':
    case 'night_market':
      return FLOOR_H * (2.2 + lv * 0.6);
    default:
      return FLOOR_H * (1.55 + lv * 0.55 + (area >= 4 ? 0.8 : 0));
  }
}

/** Matches `kit.ts` `frontRot` cleanly without importing `kit.ts` (avoiding circular deps). */
function constructionFrontRot(tiles: Tile[][], tx: number, ty: number, w: number, h: number): number {
  const N = tiles.length;
  const isRoadLike = (x: number, y: number): boolean => {
    const t = y >= 0 && y < N && x >= 0 && x < N ? tiles[y][x] : undefined;
    return !!t && (t.structure === 'road' || t.structure === 'pedestrian_street' || t.structure === 'bridge');
  };
  let s = 0, e = 0, n = 0, ww = 0;
  for (let x = tx; x < tx + w; x++) {
    if (isRoadLike(x, ty + h)) s++;
    if (isRoadLike(x, ty - 1)) n++;
  }
  for (let y = ty; y < ty + h; y++) {
    if (isRoadLike(tx + w, y)) e++;
    if (isRoadLike(tx - 1, y)) ww++;
  }
  const max = Math.max(s, e, n, ww);
  if (max === 0) return (tx * 7 + ty * 13) & 3;
  if (s === max) return 0;
  if (e === max) return 1;
  if (n === max) return 2;
  return 3;
}

/** Resolves the exact lot rotation used by `buildings3d.ts` for any primary tile. */
export function resolveConstructionLotRot(
  tiles: Tile[][],
  t: Tile,
  tx: number,
  ty: number,
  w: number,
  h: number
): number {
  if (t.buildingRot !== undefined) return t.buildingRot;
  if (usesAutoAlignmentRot(t.structure)) {
    return resolveBuildingPlacementRot(tiles, t.structure, tx, ty, w, h, null);
  }
  return constructionFrontRot(tiles, tx, ty, w, h);
}

/** Local-to-world transform matching `Frame` (`kit.ts:156-180`) to the exact bit. */
export function constructionLocalToWorld(
  cx: number,
  cz: number,
  y0: number,
  rot: number,
  u: number,
  y: number,
  v: number
): [number, number, number] {
  const r = ((rot % 4) + 4) % 4;
  let ux = 1, uz = 0, vx = 0, vz = 1;
  if (r === 1) { ux = 0; uz = -1; vx = 1; vz = 0; }
  else if (r === 2) { ux = -1; uz = 0; vx = 0; vz = -1; }
  else if (r === 3) { ux = 0; uz = 1; vx = -1; vz = 0; }
  return [cx + u * ux + v * vx, y0 + y, cz + u * uz + v * vz];
}

/** Yaw angle (radians around +Y, where 0 faces +Z) for local +V street front. */
export function constructionFrontYaw(rot: number): number {
  const r = ((rot % 4) + 4) % 4;
  if (r === 0) return 0;
  if (r === 1) return Math.PI * 0.5;
  if (r === 2) return Math.PI;
  return -Math.PI * 0.5;
}

/**
 * Computes the complete static + dynamic coordinate layout for an under-construction lot.
 * Pure, deterministic, zero-RNG-side-effect.
 */
export function computeConstructionLayout(
  st: StructureType,
  w: number,
  h: number,
  level: number,
  density: number,
  progress: number,
  tx: number,
  ty: number,
  rot: number,
  y0: number
): ConstructionSiteLayout {
  const r = ((rot % 4) + 4) % 4;
  const odd = (r & 1) === 1;
  const cx = tx + w * 0.5;
  const cz = ty + h * 0.5;
  const hu = odd ? h * 0.5 : w * 0.5;
  const hv = odd ? w * 0.5 : h * 0.5;
  const area = Math.max(1, w * h);

  const tier = classifyConstructionTier(st, w, h, level, density);
  const isMega = isMegaConstructionSite(st, w, h);
  const { stage } = getConstructionStage(progress, tier);
  const targetH = targetConstructionHeight(st, level, area, density);

  const pNorm = Math.max(0.02, Math.min(1, progress / 100));
  // Excavation stays low; structure rises smoothly from progress 15%..100%
  const riseFrac = stage === 'excavation' ? 0.06 : Math.min(1, 0.14 + ((pNorm - 0.15) / 0.85) * 0.86);
  const currentH = Math.max(0.04, targetH * riseFrac);
  const maxFloors = Math.max(1, Math.round(targetH / FLOOR_H));
  const floors =
    stage === 'excavation'
      ? 0
      : Math.max(1, Math.min(maxFloors, Math.round(currentH / FLOOR_H)));
  const topFrame = floors > 0 ? Math.max(FLOOR_H * 0.8, floors * FLOOR_H) : 0.032;
  // On large towers, the slip-formed concrete core leads 1.5-2.5 floors above the steel frame
  const coreLead =
    tier === 'large' && floors > 0 && progress < 92
      ? Math.min(targetH * 1.02, topFrame + FLOOR_H * (isMega ? 2.2 : 1.7))
      : topFrame + 0.035;
  const coreTopY = floors > 0 ? coreLead : 0.036;

  // Inner building footprint inside the lot pad (leaves perimeter room for crane, hoist, staging)
  const insetU = Math.min(0.14, hu * 0.24);
  const insetV = Math.min(0.14, hv * 0.24);
  const bu0 = -hu + SITE_MARGIN + insetU * 0.55;
  const bu1 = hu - SITE_MARGIN - insetU * 0.55;
  const bv0 = -hv + SITE_MARGIN + insetV * 0.55;
  const bv1 = hv - SITE_MARGIN - insetV * 0.55;

  const toPt = (u: number, ly: number, v: number): LocalWorldPoint => {
    const [wx, wy, wz] = constructionLocalToWorld(cx, cz, y0, r, u, ly, v);
    return { localU: u, localV: v, localY: ly, wx, wy, wz };
  };

  const frontYaw = constructionFrontYaw(r);
  const seed = hash01(tx, ty, 811);
  const cranes: CraneAnchorLayout[] = [];

  // Cranes: Small non-residential builds get 1 mini compact derrick crane during framing/cladding (progress 25..92).
  // Medium builds get 1 compact tower crane once past excavation (progress >= 15).
  // Large builds get 1 heavy climbing tower crane once past excavation (progress >= 18); Mega/3x3+ get 2 staggered opposing tower cranes!
  const isSmallNonRes = tier === 'small' && progress >= 25 && progress < 92 && !['house', 'townhouse', 'villa', 'apartment'].includes(st);
  if ((tier === 'medium' && progress >= 15) || isSmallNonRes) {
    const cu = bu0 - 0.03;
    const cv = bv0 - 0.02;
    const baseY = 0.022;
    const mastH = Math.max(targetH * (isSmallNonRes ? 0.65 : 0.78), topFrame + (isSmallNonRes ? 0.16 : 0.22));
    const mastTopY = baseY + mastH;
    const [wx, wy, wz] = constructionLocalToWorld(cx, cz, y0, r, cu, mastTopY, cv);
    cranes.push({
      localU: cu,
      localV: cv,
      baseY,
      mastH,
      mastTopY,
      wx,
      wy,
      wz,
      jibLen: isSmallNonRes ? Math.min(0.46, Math.max(0.32, Math.max(hu, hv) * 0.9)) : Math.min(0.72, Math.max(0.42, Math.max(hu, hv) * 1.18)),
      counterJibLen: isSmallNonRes ? 0.12 : 0.16,
      craneKind: 'compact',
      baseYaw: frontYaw + 0.6 + seed * 1.4,
      phaseOffset: seed * Math.PI * 2,
      sweepArc: 1.05,
    });
  } else if (tier === 'large' && progress >= 18) {
    const mast1BaseY = 0.026;
    const mast1H = Math.max(targetH * 0.85, coreTopY + 0.26);
    const c1u = bu0 - 0.03;
    const c1v = bv0 - 0.03;
    const [w1x, w1y, w1z] = constructionLocalToWorld(cx, cz, y0, r, c1u, mast1BaseY + mast1H, c1v);
    const useLuffing = LUFFING_CRANE_STRUCTURES.has(st);
    cranes.push({
      localU: c1u,
      localV: c1v,
      baseY: mast1BaseY,
      mastH: mast1H,
      mastTopY: mast1BaseY + mast1H,
      wx: w1x,
      wy: w1y,
      wz: w1z,
      jibLen: Math.min(1.25, Math.max(0.58, Math.max(hu, hv) * 1.25)),
      counterJibLen: 0.24,
      craneKind: useLuffing ? 'luffing' : isMega ? 'heavy' : 'tower',
      isLuffing: useLuffing,
      luffMinPitch: useLuffing ? 0.45 : undefined,
      luffMaxPitch: useLuffing ? 1.10 : undefined,
      baseYaw: frontYaw + 0.5 + seed * 1.8,
      phaseOffset: seed * Math.PI * 2,
      sweepArc: 1.25,
    });

    // Twin staggered tower crane on 3x3+ mega sites (higher by 0.18 so jibs never collide!)
    if (isMega && Math.min(hu, hv) >= 0.95) {
      const mast2H = mast1H + 0.18;
      const c2u = bu1 + 0.03;
      const c2v = bv1 - 0.08;
      const [w2x, w2y, w2z] = constructionLocalToWorld(cx, cz, y0, r, c2u, mast1BaseY + mast2H, c2v);
      cranes.push({
        localU: c2u,
        localV: c2v,
        baseY: mast1BaseY,
        mastH: mast2H,
        mastTopY: mast1BaseY + mast2H,
        wx: w2x,
        wy: w2y,
        wz: w2z,
        jibLen: Math.min(1.15, Math.max(0.65, Math.max(hu, hv) * 1.05)),
        counterJibLen: 0.22,
        craneKind: useLuffing ? 'luffing' : 'heavy',
        isLuffing: useLuffing,
        luffMinPitch: useLuffing ? 0.45 : undefined,
        luffMaxPitch: useLuffing ? 1.10 : undefined,
        baseYaw: frontYaw + Math.PI + 0.4 + seed * 1.2,
        phaseOffset: (seed + 0.47) * Math.PI * 2,
        sweepArc: 1.15,
      });
    }
  }

  // Exterior rack-and-pinion material hoist on Large towers (and taller Medium buildings)
  const hoistEnabled =
    progress >= 22 && (tier === 'large' || (tier === 'medium' && targetH >= FLOOR_H * 4)) && floors >= 2;
  const hoistU = bu1 + 0.038;
  const hoistV = (bv0 + bv1) * 0.5;
  const [hx, hBaseY, hz] = constructionLocalToWorld(cx, cz, y0, r, hoistU, 0.025, hoistV);
  const hoist: HoistLayout = {
    enabled: hoistEnabled,
    localU: hoistU,
    localV: hoistV,
    minY: 0.035,
    maxY: Math.max(0.14, topFrame - 0.04),
    wx: hx,
    baseWy: hBaseY,
    wz: hz,
    facingYaw: frontYaw + Math.PI * 0.5,
  };

  // Spinning concrete mixer on Small (until finishing), Medium (framing/early cladding), Large (excavation)
  const mixerEnabled =
    (tier === 'small' && progress < 82) ||
    (tier === 'medium' && progress < 65) ||
    (tier === 'large' && progress < 28);
  const mixU = bu1 - 0.04;
  const mixV = hv - 0.085;
  const [mx, my, mz] = constructionLocalToWorld(cx, cz, y0, r, mixU, 0.012, mixV);
  const mixer: PropAnchorLayout = {
    enabled: mixerEnabled,
    localU: mixU,
    localV: mixV,
    localY: 0.012,
    wx: mx,
    wy: my,
    wz: mz,
    yaw: frontYaw + 0.55 + seed * 0.8,
  };

  // Digging tracked excavator during Excavation phase
  const excEnabled =
    (tier === 'large' && progress < 24) ||
    (tier === 'medium' && progress < 22) ||
    (tier === 'small' && progress < 18 && area >= 2);
  const excU = (bu0 + bu1) * 0.5 - 0.05;
  const excV = (bv0 + bv1) * 0.5 + 0.04;
  const [ex, ey, ez] = constructionLocalToWorld(cx, cz, y0, r, excU, 0.012, excV);
  const excavator: PropAnchorLayout = {
    enabled: excEnabled,
    localU: excU,
    localV: excV,
    localY: 0.012,
    wx: ex,
    wy: ey,
    wz: ez,
    yaw: frontYaw + (seed - 0.5) * 1.6,
  };

  // Worker patrol & hammering waypoints (ground staging + upper deck for Medium/Large)
  const workerWaypoints: LocalWorldPoint[] = [
    toPt(bu0 + 0.06, 0.014, hv - 0.075),
    toPt((bu0 + bu1) * 0.5, 0.014, hv - 0.075),
    toPt(bu1 - 0.08, 0.014, hv - 0.08),
  ];
  if (floors >= 1 && tier !== 'small') {
    workerWaypoints.push(
      toPt(bu0 + 0.08, topFrame + 0.005, bv1 - 0.08),
      toPt(bu1 - 0.08, topFrame + 0.005, bv0 + 0.08)
    );
  }

  // Arc-welding spark zones on active steel erection floors (Medium & Large)
  const weldZones: LocalWorldPoint[] = [];
  if (tier === 'medium' && progress >= 20 && progress < 80 && floors >= 1) {
    weldZones.push(toPt(bu0 + 0.06, topFrame - 0.02, bv1 - 0.03));
  } else if (tier === 'large' && progress >= 16 && progress < 90 && floors >= 1) {
    weldZones.push(toPt(bu0 + 0.07, topFrame - 0.02, bv1 - 0.03));
    weldZones.push(toPt(bu1 - 0.07, Math.max(FLOOR_H, topFrame - FLOOR_H), bv0 + 0.04));
    if (isMega) {
      weldZones.push(toPt((bu0 + bu1) * 0.5, coreTopY - 0.03, (bv0 + bv1) * 0.5));
    }
  }

  // Dust cloud center
  const [dx, dy, dz] = constructionLocalToWorld(cx, cz, y0, r, 0, stage === 'excavation' ? 0.04 : topFrame * 0.5, 0);
  const dustOrigin = { wx: dx, wy: dy, wz: dz, radius: Math.max(0.18, Math.min(hu, hv) * 0.7) };

  // Safety & aviation obstruction beacons
  const beacons: BeaconAnchor[] = [];
  for (let i = 0; i < cranes.length; i++) {
    const cr = cranes[i];
    beacons.push({ wx: cr.wx, wy: cr.wy + 0.105, wz: cr.wz, kind: 'red', phase: cr.phaseOffset });
  }
  if (tier === 'large' || isMega) {
    const [b1x, b1y, b1z] = constructionLocalToWorld(cx, cz, y0, r, -hu + 0.06, 0.055, hv - 0.06);
    const [b2x, b2y, b2z] = constructionLocalToWorld(cx, cz, y0, r, hu - 0.06, 0.055, hv - 0.06);
    beacons.push({ wx: b1x, wy: b1y, wz: b1z, kind: 'amber', phase: seed * 6.28 });
    beacons.push({ wx: b2x, wy: b2y, wz: b2z, kind: 'amber', phase: seed * 6.28 + 3.14 });
  }

  return {
    tier,
    isMega,
    stage,
    cx,
    cz,
    y0,
    rot: r,
    hu,
    hv,
    bu0,
    bu1,
    bv0,
    bv1,
    targetH,
    currentH,
    floors,
    topFrame,
    coreTopY,
    cranes,
    hoist,
    mixer,
    excavator,
    workerWaypoints,
    weldZones,
    dustOrigin,
    beacons,
  };
}
