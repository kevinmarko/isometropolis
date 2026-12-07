/**
 * Buildings, landmarks & park furniture chunk builder (M8.4).
 * Covers all 61 building/structure types + park furniture (trees in vegetation3d.ts),
 * leaving none + 11 M1 transport types to roads3d.ts.
 */
import { getMultiTileSize, getStructureDensityTier, isMultiTilePrimary } from '../sim/constants.ts';
import { isAbandonedLook } from '../sim/vacancy.ts';
import { resolveBuildingPlacementRot, usesAutoAlignmentRot } from '../sim/stationAlignment.ts';
import type { DistrictArchTheme, StructureType } from '../types.ts';
import type { ChunkBuildContext } from './chunkTypes.ts';
import { tileBaseY, hash01, isWaterTile } from './coords3d.ts';
import { collectLotRailSockets } from './roads/railGeom.ts';
import { buildEmptyLot } from './buildings/archetypes.ts';
import {
  buildBeachBoardwalk,
  buildFormalGarden,
  buildMarketSquare,
  buildPlayground,
  buildSportsCourts,
  buildTownSquare,
} from './buildings/parkStyles.ts';
import {
  FLOOR_H,
  Frame,
  Lot,
  P,
  RGB,
  abandonedAccents,
  bench,
  constructionSite,
  damagedAccents,
  detail,
  fireAccents,
  fountain,
  frontRot,
  lampPost,
  localSides,
  pad,
  parapet,
  railWorldSides,
  towerCrane,
  resolveStyle,
  rgb,
  waterWorldSides,
  weatherCol,
} from './buildings/kit.ts';
import {
  BUILDING_BUILDERS,
  M2BuildingStructureType,
  STRUCTURE_COVERAGE,
  StructureRenderLayer,
  assertStructureCoverage,
} from './buildings/registry.ts';
import { tileStyleEra } from '../render/styleEra.ts';
import { stratifiedIndex } from './buildings/spatialVariety.ts';

export { BUILDING_BUILDERS, STRUCTURE_COVERAGE, assertStructureCoverage };
export type { StructureRenderLayer };

/** Waterfront / marine structures where land-apron rubble or curb weeds would float over water. */
const WATERFRONT_NO_DECAY_ACCENTS: ReadonlySet<StructureType> = new Set([
  'dock',
  'ferry_terminal',
  'cargo_seaport',
  'quay',
  'poseidon_harbor',
  'sea_fort',
  'lighthouse',
  'beach_resort',
  'water_park',
]);

function targetConstructionHeight(st: StructureType, level: number, area: number): number {
  switch (st) {
    case 'office_tower':
    case 'stock_exchange':
    case 'department_store':
      return FLOOR_H * (8 + level * 3 + (area >= 4 ? 4 : 0));
    case 'apartment':
      return FLOOR_H * (4 + level * 2 + (area >= 4 ? 3 : 0));
    case 'theme_park_gate':
    case 'roller_coaster':
    case 'ferris_wheel':
      return 0.9;
    case 'water_park':
    case 'beach_resort':
    case 'zoo':
      return 0.65;
    case 'cocktail_bar':
    case 'electronics_plant':
    case 'business_park':
    case 'showroom':
    case 'data_center':
    case 'logistics_hub':
    case 'pharma_lab':
    case 'auto_plant':
      return FLOOR_H * (3 + level);
    case 'grand_central':
    case 'spaceport':
    case 'solar_colossus':
    case 'poseidon_harbor':
    case 'titan_foundry':
    case 'world_tree_sanctum':
      return 0.85;
    case 'karaoke_tower':
      return FLOOR_H * (5 + level);
    case 'rooftop_bar':
      return FLOOR_H * (3 + level);
    case 'card_room':
      return FLOOR_H * (2 + level);
    case 'neon_casino':
    case 'stadium':
    case 'arena':
    case 'art_museum':
    case 'natural_history_museum':
    case 'opera_house':
    case 'botanical_dome':
    case 'cargo_seaport':
    case 'power_plant':
    case 'town_hall':
    case 'hospital':
    case 'citadel':
    case 'mage_tower':
      return 0.62;
    default:
      return FLOOR_H * (1.5 + level);
  }
}

function buildParkFurniture(lot: Lot): void {
  const { f, hu, hv, r, lit, abandoned, damaged, scorched } = lot;
  const s = f.b.s;
  const boarded = abandoned || damaged || scorched;
  const activeLit = boarded ? 0 : lit;
  const wc = (c: RGB): RGB => weatherCol(lot, c);
  const ck = Math.min(1.55, Math.max(1, Math.min(hu, hv) / 0.5));

  // Raised stone curb border & non-overlapping cross walkways + perimeter loop (zero coplanar intersections!)
  parapet(f, -hu + 0.015, -hv + 0.015, hu - 0.015, hv - 0.015, 0, 0.011, 0.022, wc(P.paving));
  const diskR = 0.19 * ck;
  const pathHW = 0.052;
  const pu = hu - 0.15, pv = hv - 0.15, pw = 0.02;
  // N/S & E/W cross-walk spokes stopping cleanly outside central disk and inside outer curb
  if (hv - 0.03 > diskR + 0.02) {
    pad(f, -pathHW, -hv + 0.03, pathHW, -diskR + 0.01, wc(P.gravel), 0.004, 0.006);
    pad(f, -pathHW, diskR - 0.01, pathHW, hv - 0.03, wc(P.gravel), 0.004, 0.006);
  }
  if (hu - 0.03 > diskR + 0.02) {
    pad(f, -hu + 0.03, -pathHW, -diskR + 0.01, pathHW, wc(P.gravel), 0.004, 0.006);
    pad(f, diskR - 0.01, -pathHW, hu - 0.03, pathHW, wc(P.gravel), 0.004, 0.006);
  }
  // Central stone plaza disk cleanly elevated above gravel spokes (`y = 0.010..0.016`)
  f.cyl(s, 0, 0.010, 0, diskR, 0.006, wc(P.limestone[2]), 14);
  // Perimeter loop path in 8 disjoint segments clearing both cross-walks & corner overlaps
  if (pu - pw > pathHW + 0.02 && pv - pw > pathHW + 0.02) {
    for (const sv of [-1, 1]) {
      const yv0 = sv < 0 ? -pv - pw : pv - pw;
      const yv1 = sv < 0 ? -pv + pw : pv + pw;
      pad(f, -pu - pw, yv0, -pathHW - 0.005, yv1, wc(P.gravel), 0.004, 0.006);
      pad(f, pathHW + 0.005, yv0, pu + pw, yv1, wc(P.gravel), 0.004, 0.006);
    }
    for (const su of [-1, 1]) {
      const xu0 = su < 0 ? -pu - pw : pu - pw;
      const xu1 = su < 0 ? -pu + pw : pu + pw;
      pad(f, xu0, -pv + pw + 0.004, xu1, -pathHW - 0.005, wc(P.gravel), 0.004, 0.006);
      pad(f, xu0, pathHW + 0.005, xu1, pv - pw - 0.004, wc(P.gravel), 0.004, 0.006);
    }
  }

  const variant = ((lot.t.variant | 0) + stratifiedIndex(lot.tx, lot.ty, 4, 601)) % 4;
  if (variant === 0) {
    // Central stone fountain with glossy glowing turquoise basin (`e = 3.45`)
    fountain(f, 0, 0, 0.145 * ck, 0.016, activeLit > 0);
    f.cyl(f.b.g, 0, 0.044, 0, 0.118 * ck, 0.004, rgb('#36bedc'), 12, 0.118 * ck, undefined, activeLit > 0 ? 3.45 : 0);
  } else if (variant === 1) {
    // Octagonal Victorian bandstand gazebo with warm interior lantern (`e = 2.78`)
    f.cyl(s, 0, 0.016, 0, 0.16 * ck, 0.032, wc(P.limestone[1]), 8);
    detail(f, () => {
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2;
        f.box(s, Math.cos(a) * 0.13 * ck, 0.048, Math.sin(a) * 0.13 * ck, 0.014, 0.115 * ck, 0.014, wc(P.white));
      }
    });
    if (activeLit > 0) {
      f.box(f.b.e, 0, 0.048 + 0.095 * ck, 0, 0.032 * ck, 0.028 * ck, 0.032 * ck, rgb('#ffe094'), { e: 2.78 });
    }
    f.cyl(s, 0, 0.048 + 0.115 * ck, 0, 0.185 * ck, 0.115 * ck, wc(P.copper), 8, 0.006);
    f.box(f.b.m, 0, 0.048 + 0.23 * ck, 0, 0.018, 0.036, 0.018, wc(P.gold));
  } else if (variant === 2) {
    // Ornamental pond (`e = 3.45` aqua glow) + arched timber footbridge
    f.rbox(s, -0.17 * ck, -0.14 * ck, 0.17 * ck, 0.14 * ck, 0.016, 0.01, wc(P.limestone[3]));
    f.flat(f.b.g, -0.15 * ck, -0.12 * ck, 0.15 * ck, 0.12 * ck, 0.027, rgb('#34bad6'), activeLit > 0 ? 3.45 : 0);
    f.rbox(s, -0.185 * ck, -0.042 * ck, 0.185 * ck, 0.042 * ck, 0.028, 0.018, wc(P.woodLight));
  } else {
    // Civic obelisk monument with warm uplight (`e = 2.65`)
    f.box(s, 0, 0.016, 0, 0.14 * ck, 0.038, 0.14 * ck, wc(P.limestone[1]));
    f.cyl(s, 0, 0.054, 0, 0.052 * ck, 0.23 * ck, wc(P.limestone[2]), 4, 0.028 * ck);
    f.cyl(f.b.m, 0, 0.054 + 0.23 * ck, 0, 0.028 * ck, 0.048 * ck, wc(P.gold), 4, 0.003);
    if (activeLit > 0) {
      f.box(f.b.e, 0, 0.054, 0.075 * ck, 0.028, 0.016, 0.018, rgb('#ffcf78'), { e: 2.65 });
    }
  }

  // Playground (sandpit, swing set, slide) in one quadrant, flower bed + picnic table in another
  {
    const k = Math.min(hu, hv) / 0.5;
    const cu = 0.25 * k, cv = -0.23 * k;
    const sand = rgb('#e3d3a1'), red = rgb('#d9483b'), blue = rgb('#3b82c4'), sun = rgb('#f2c230');
    pad(f, cu - 0.1, cv - 0.1, cu + 0.1, cv + 0.1, wc(sand), 0.005, 0.004);
    detail(f, () => {
      const m = f.b.m;
      const bz = cv - 0.07;
      f.box(m, cu - 0.02, 0.07, bz, 0.13, 0.006, 0.006, wc(P.steel));
      for (const du of [-0.085, 0.045]) {
        f.box(m, cu + du, 0.009, bz - 0.014, 0.005, 0.064, 0.005, wc(P.steel));
        f.box(m, cu + du, 0.009, bz + 0.014, 0.005, 0.064, 0.005, wc(P.steel));
      }
      for (const du of [-0.05, -0.01]) {
        f.box(m, cu + du - 0.009, 0.03, bz, 0.002, 0.04, 0.002, wc(P.steelDark));
        f.box(m, cu + du + 0.009, 0.03, bz, 0.002, 0.04, 0.002, wc(P.steelDark));
        f.box(s, cu + du, 0.026, bz, 0.022, 0.004, 0.01, wc(red));
      }
      const tu = cu + 0.055, tv = cv + 0.03;
      f.box(s, tu, 0.005, tv, 0.03, 0.05, 0.03, wc(blue));
      f.box(s, tu, 0.055, tv, 0.036, 0.006, 0.036, wc(red));
      for (let i = 0; i < 4; i++) f.box(m, tu - 0.03 - i * 0.014, 0.05 - i * 0.012, tv, 0.016, 0.006, 0.02, wc(sun));
      f.cyl(s, cu - 0.05, 0.009, cv + 0.05, 0.008, 0.01, wc(red), 6, 0.006);
    });
    const fu = -0.25 * k, fv = 0.23 * k;
    f.rbox(s, fu - 0.09, fv - 0.05, fu + 0.09, fv + 0.05, 0.008, 0.016, wc(P.hedge));
    detail(f, () => {
      const cols = [rgb('#f472b6'), rgb('#facc15'), rgb('#f87171'), rgb('#c084fc')];
      for (let i = 0; i < 6; i++) {
        f.box(s, fu - 0.07 + i * 0.028, 0.024, fv + (i % 2 ? 0.015 : -0.015), 0.014, 0.008, 0.014, cols[(i + Math.floor(r(11) * 4)) % 4]);
      }
      const tu = fu + 0.02, tv = fv - 0.15;
      f.box(s, tu, 0.016, tv, 0.07, 0.006, 0.03, wc(P.wood));
      f.box(s, tu, 0.008, tv - 0.026, 0.07, 0.005, 0.012, wc(P.woodLight));
      f.box(s, tu, 0.008, tv + 0.026, 0.07, 0.005, 0.012, wc(P.woodLight));
      for (const du of [-0.026, 0.026]) f.box(s, tu + du, 0.008, tv, 0.006, 0.01, 0.034, wc(P.wood));
    });
  }

  // Park benches, corner flower hedges, welcoming lantern gate piers & multi-tile lamps
  bench(f, -0.15 * ck, 0.075 * ck, true, 0.016);
  bench(f, 0.15 * ck, -0.075 * ck, true, 0.016);
  detail(f, () => {
    f.box(s, -0.085, 0.008, hv - 0.035, 0.028, 0.09, 0.028, wc(P.limestone[1]));
    f.box(s, 0.085, 0.008, hv - 0.035, 0.028, 0.09, 0.028, wc(P.limestone[1]));
    f.box(f.b.m, 0, 0.098, hv - 0.035, 0.19, 0.016, 0.016, wc(P.steelDark));
    if (activeLit > 0) {
      f.box(f.b.e, -0.085, 0.10, hv - 0.035, 0.018, 0.02, 0.018, rgb('#ffe08c'), { e: 2.85 });
      f.box(f.b.e, 0.085, 0.10, hv - 0.035, 0.018, 0.02, 0.018, rgb('#ffe08c'), { e: 2.85 });
    }
    if (hu >= 0.72 || hv >= 0.72) {
      f.box(s, -hu * 0.55, 0.012, -hv * 0.05, 0.14, 0.085, 0.016, wc(P.woodLight));
      f.box(s, -hu * 0.55, 0.097, -hv * 0.05, 0.17, 0.016, 0.06, wc(P.hedge), { top: rgb('#f472b6') });
      f.box(s, hu * 0.55, 0.012, hv * 0.05, 0.14, 0.085, 0.016, wc(P.woodLight));
      f.box(s, hu * 0.55, 0.097, hv * 0.05, 0.17, 0.016, 0.06, wc(P.hedge), { top: rgb('#facc15') });
    }
  });
  if (!boarded) {
    lampPost(f, -0.14 * ck, 0.15 * ck, 0.016, 0.09, activeLit > 0);
    lampPost(f, 0.14 * ck, -0.15 * ck, 0.016, 0.09, activeLit > 0);
    if (Math.min(hu, hv) >= 0.9) {
      lampPost(f, -hu * 0.72, hv * 0.72, 0.01, 0.11, activeLit > 0);
      lampPost(f, hu * 0.72, -hv * 0.72, 0.01, 0.11, activeLit > 0);
    }
    for (const [huC, hvC] of [[-hu + 0.08, -hv + 0.08], [hu - 0.08, hv - 0.08], [-hu + 0.08, hv - 0.08], [hu - 0.08, -hv + 0.08]]) {
      f.box(s, huC, 0.008, hvC, 0.075, 0.026, 0.075, wc(P.hedge));
      detail(f, () => f.box(s, huC, 0.034, hvC, 0.024, 0.012, 0.024, r(9) > 0.5 ? rgb('#f472b6') : rgb('#facc15')));
    }
  }
}

export function buildBuildingsChunk(ctx: ChunkBuildContext): void {
  const { state, tiles, mesh, x0, y0, x1, y1, season, batches } = ctx;
  const b = { s: batches.solid, e: batches.emissive, g: batches.glass, m: batches.metal, beam: batches.beam };
  const districtThemes = new Map<number, DistrictArchTheme>();
  for (const d of state.districts) {
    if (d.archTheme) districtThemes.set(d.id, d.archTheme);
  }

  for (let ty = y0; ty < y1; ty++) {
    for (let tx = x0; tx < x1; tx++) {
      const t = tiles[ty][tx];
      const layer = STRUCTURE_COVERAGE[t.structure];
      // AD5: zoned-but-empty tiles get a tidy 3D lot (gravel / grass, fence, sale board) instead of the 2D pad
      const emptyZoned = layer === 'empty' && t.zone !== 'none' && !t.elevatedDeck && !t.isTunnel && !t.tunnelTube && !isWaterTile(t);
      if ((layer === 'empty' && !emptyZoned) || layer === 'transport') continue;
      if (!isMultiTilePrimary(t)) continue;

      const sz = getMultiTileSize(t);
      const userRotated = t.buildingRot !== undefined;
      const rot = userRotated
        ? t.buildingRot!
        : usesAutoAlignmentRot(t.structure)
          ? resolveBuildingPlacementRot(tiles, t.structure, tx, ty, sz.w, sz.h, null)
          : frontRot(tiles, tx, ty, sz.w, sz.h);
      const tileY0 = tileBaseY(t);
      const f = new Frame(b, tx + sz.w / 2, ty + sz.h / 2, tileY0, rot);
      const hu = f.odd ? sz.h / 2 : sz.w / 2;
      const hv = f.odd ? sz.w / 2 : sz.h / 2;

      const theme: DistrictArchTheme = (t.districtId != null ? districtThemes.get(t.districtId) : undefined) ?? 'auto_era';
      const civ = state.getCiv(t.ownerCivId);
      const era = tileStyleEra(t.structureEra || civ?.era || 1, tx, ty);
      const style = resolveStyle(theme, era);
      const waterWorld = waterWorldSides(tiles, tx, ty, sz.w, sz.h);
      const railWorld = railWorldSides(tiles, tx, ty, sz.w, sz.h);
      for (const sock of collectLotRailSockets(tiles, tx, ty, sz.w, sz.h)) {
        railWorld[sock.worldSide] = true;
      }
      const unpowered = t.missingUtility === 'power' || t.missingUtility === 'road' || t.powered === false;
      const abandoned = isAbandonedLook(t);
      const damaged = t.maxHp > 0 && t.hp < t.maxHp * 0.45;
      const scorched = t.onFire > 0;
      const lit = unpowered || abandoned ? 0 : damaged ? 0.2 : 0.65 + hash01(tx, ty, 41) * 0.13;

      const lot: Lot = {
        t,
        st: t.structure,
        tx,
        ty,
        w: sz.w,
        h: sz.h,
        y0: tileY0,
        f,
        hu,
        hv,
        style,
        theme,
        level: t.level,
        density: t.zoneDensity || getStructureDensityTier(t.structure),
        era,
        r: (salt: number) => hash01(tx, ty, salt),
        tiles,
        state,
        mesh,
        waterSides: localSides(waterWorld, rot),
        waterWorld,
        railSides: localSides(railWorld, rot),
        railWorld,
        lit,
        abandoned,
        damaged,
        scorched,
        civCol: rgb(civ?.color ?? '#3b82f6'),
        season,
        userRotated,
      };

      if (emptyZoned) {
        buildEmptyLot(lot);
        continue;
      }

      if (t.buildProgress < 100) {
        const targetH = targetConstructionHeight(t.structure, t.level, sz.w * sz.h);
        constructionSite(f, hu, hv, targetH, t.buildProgress, tx * 131 + ty, lit > 0);
        // Low-rise sites get a small tower crane too (constructionSite adds one only for tall targets)
        if (targetH <= 0.5) {
          const ch = 0.2 + targetH * 0.8;
          towerCrane(f, -hu + 0.1, hv - 0.1, ch, Math.min(0.5, hu * 2 - 0.2), true, lit > 0);
        }
        continue;
      }

      if (layer === 'park') {
        // Park styles (PARK_STYLE_DEFS); unset = classic, the original park furniture
        switch (t.parkStyle) {
          case 'town_square': buildTownSquare(lot); break;
          case 'market_square': buildMarketSquare(lot); break;
          case 'garden': buildFormalGarden(lot); break;
          case 'playground': buildPlayground(lot); break;
          case 'sports': buildSportsCourts(lot); break;
          case 'beach_boardwalk': buildBeachBoardwalk(lot); break;
          default: buildParkFurniture(lot);
        }
      } else {
        const builder = BUILDING_BUILDERS[t.structure as M2BuildingStructureType];
        builder(lot);
      }

      if (scorched) {
        fireAccents(f, hu, hv, 0.14, tx * 173 + ty);
      } else if (layer !== 'park' && t.structure !== 'ruins' && !isWaterTile(t) && !WATERFRONT_NO_DECAY_ACCENTS.has(t.structure)) {
        if (damaged) damagedAccents(f, hu, hv, tx * 179 + ty);
        else if (abandoned) abandonedAccents(f, hu, hv, tx * 191 + ty);
      }
    }
  }
}
