/**
 * Buildings, landmarks & park furniture chunk builder (M8.4).
 * Covers all 61 building/structure types + park furniture (trees in vegetation3d.ts),
 * leaving none + 11 M1 transport types to roads3d.ts.
 */
import { getMultiTileSize, getStructureDensityTier, isMultiTilePrimary } from '../sim/constants.ts';
import type { DistrictArchTheme, StructureType } from '../types.ts';
import type { ChunkBuildContext } from './chunkTypes.ts';
import { tileBaseY, hash01 } from './coords3d.ts';
import {
  FLOOR_H,
  Frame,
  Lot,
  P,
  RGB,
  bench,
  constructionSite,
  detail,
  fireAccents,
  fountain,
  frontRot,
  lampPost,
  localSides,
  pad,
  parapet,
  railWorldSides,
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

export { BUILDING_BUILDERS, STRUCTURE_COVERAGE, assertStructureCoverage };
export type { StructureRenderLayer };

function targetConstructionHeight(st: StructureType, level: number, area: number): number {
  switch (st) {
    case 'office_tower':
    case 'stock_exchange':
      return FLOOR_H * (8 + level * 3 + (area >= 4 ? 4 : 0));
    case 'apartment':
      return FLOOR_H * (4 + level * 2 + (area >= 4 ? 3 : 0));
    case 'grand_central':
    case 'spaceport':
    case 'solar_colossus':
    case 'poseidon_harbor':
    case 'titan_foundry':
    case 'world_tree_sanctum':
      return 0.85;
    case 'stadium':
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
  const { f, hu, hv, r, lit, abandoned, damaged } = lot;
  const s = f.b.s;
  const boarded = abandoned || damaged;
  const wc = (c: RGB): RGB => weatherCol(lot, c);

  // Raised stone curb border & cross walkways (y >= 0.009 to avoid z-fighting with terrain3d grass)
  parapet(f, -hu + 0.015, -hv + 0.015, hu - 0.015, hv - 0.015, 0, 0.011, 0.022, wc(P.paving));
  pad(f, -0.055, -hv + 0.03, 0.055, hv - 0.03, wc(P.gravel), 0.004, 0.006);
  pad(f, -hu + 0.03, -0.055, hu - 0.03, 0.055, wc(P.gravel), 0.004, 0.006);
  // Central stone plaza disk
  f.cyl(s, 0, 0.006, 0, 0.19, 0.006, wc(P.limestone[2]), 12);

  const variant = ((lot.t.variant | 0) + Math.floor(r(1) * 4)) % 4;
  if (variant === 0) {
    // Central stone fountain + flower corners
    fountain(f, 0, 0, 0.145, 0.012, lit > 0 && !boarded);
  } else if (variant === 1) {
    // Octagonal Victorian bandstand gazebo
    f.cyl(s, 0, 0.012, 0, 0.16, 0.03, wc(P.limestone[1]), 8);
    detail(f, () => {
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2;
        f.box(s, Math.cos(a) * 0.13, 0.042, Math.sin(a) * 0.13, 0.014, 0.11, 0.014, wc(P.white));
      }
    });
    f.cyl(s, 0, 0.152, 0, 0.18, 0.11, wc(P.copper), 8, 0.005);
    f.box(f.b.m, 0, 0.262, 0, 0.018, 0.035, 0.018, wc(P.gold));
  } else if (variant === 2) {
    // Ornamental pond + arched timber footbridge
    f.rbox(s, -0.18, -0.15, 0.18, 0.15, 0.008, 0.008, wc(P.limestone[3]));
    f.rbox(f.b.g, -0.16, -0.13, 0.16, 0.13, 0.012, 0.006, P.water);
    f.rbox(s, -0.19, -0.045, 0.19, 0.045, 0.018, 0.018, wc(P.woodLight));
  } else {
    // Civic obelisk monument
    f.box(s, 0, 0.012, 0, 0.14, 0.035, 0.14, wc(P.limestone[1]));
    f.cyl(s, 0, 0.047, 0, 0.052, 0.22, wc(P.limestone[2]), 4, 0.028);
    f.cyl(f.b.m, 0, 0.267, 0, 0.028, 0.045, wc(P.gold), 4, 0.002);
  }

  // Park benches, corner flower hedges & lamps
  bench(f, -0.15, 0.075, true, 0.008);
  bench(f, 0.15, -0.075, true, 0.008);
  if (!boarded) {
    lampPost(f, -0.13, 0.14, 0.008, 0.085, lit > 0);
    lampPost(f, 0.13, -0.14, 0.008, 0.085, lit > 0);
    for (const [huC, hvC] of [[-hu + 0.08, -hv + 0.08], [hu - 0.08, hv - 0.08]]) {
      f.box(s, huC, 0.008, hvC, 0.075, 0.025, 0.075, wc(P.hedge));
      detail(f, () => f.box(s, huC, 0.033, hvC, 0.022, 0.012, 0.022, r(9) > 0.5 ? rgb('#f472b6') : rgb('#facc15')));
    }
  }
}

export function buildBuildingsChunk(ctx: ChunkBuildContext): void {
  const { state, tiles, mesh, x0, y0, x1, y1, season, batches } = ctx;
  const b = { s: batches.solid, e: batches.emissive, g: batches.glass, m: batches.metal };
  const districtThemes = new Map<number, DistrictArchTheme>();
  for (const d of state.districts) {
    if (d.archTheme) districtThemes.set(d.id, d.archTheme);
  }

  for (let ty = y0; ty < y1; ty++) {
    for (let tx = x0; tx < x1; tx++) {
      const t = tiles[ty][tx];
      const layer = STRUCTURE_COVERAGE[t.structure];
      if (layer === 'empty' || layer === 'transport') continue;
      if (!isMultiTilePrimary(t)) continue;

      const sz = getMultiTileSize(t);
      const rot = frontRot(tiles, tx, ty, sz.w, sz.h);
      const tileY0 = tileBaseY(t);
      const f = new Frame(b, tx + sz.w / 2, ty + sz.h / 2, tileY0, rot);
      const hu = f.odd ? sz.h / 2 : sz.w / 2;
      const hv = f.odd ? sz.w / 2 : sz.h / 2;

      const theme: DistrictArchTheme = (t.districtId != null ? districtThemes.get(t.districtId) : undefined) ?? 'auto_era';
      const civ = state.getCiv(t.ownerCivId);
      const era = t.structureEra || civ?.era || 1;
      const style = resolveStyle(theme, era);
      const waterWorld = waterWorldSides(tiles, tx, ty, sz.w, sz.h);
      const railWorld = railWorldSides(tiles, tx, ty, sz.w, sz.h);
      const unpowered = t.missingUtility === 'power' || t.missingUtility === 'road' || t.powered === false;
      const abandoned = t.missingUtility === 'road' || t.missingUtility === 'job' || t.plagueTimer > 0;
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
      };

      if (t.buildProgress < 100) {
        const targetH = targetConstructionHeight(t.structure, t.level, sz.w * sz.h);
        constructionSite(f, hu, hv, targetH, t.buildProgress, tx * 131 + ty, lit > 0);
        continue;
      }

      if (layer === 'park') {
        buildParkFurniture(lot);
      } else {
        const builder = BUILDING_BUILDERS[t.structure as M2BuildingStructureType];
        builder(lot);
      }

      if (scorched) {
        fireAccents(f, hu, hv, 0.14, tx * 173 + ty);
      }
    }
  }
}
