/**
 * Clean-tech placement rules (docs/plans/2026-12-19-clean-tech-megaprojects.md Task A1). Owned by agent A1.
 *
 * `canPlaceCleanTech` is called by the engine's multi-tile placement check (`canPlaceMultiTileAt`) after its own
 * footprint rules (equal elevation, nothing foreign underneath, a free viaduct), so it only adds what is special about
 * these structures. The reason strings are shown to the player as they are: plain words, saying what to fix.
 */
import { MAP_SIZE } from '../../types.ts';
import type { StructureType, Tile, WorldContext } from '../../types.ts';
import { getFixedMultiTileDims } from '../constants.ts';
import { isPowerSourceType } from '../utilities/common.ts';
import { canPlaceEcoArcology } from './ecoArcology.ts';

export type PlaceCheck = { ok: true } | { ok: false; reason: string };

/** How far (tiles) from an offshore turbine's footprint the grid link (substation or power plant) may be. */
export const OFFSHORE_GRID_LINK_RANGE = 8;

export const OFFSHORE_OPEN_WATER_REASON = 'Offshore turbines must sit fully in open water.';
export const OFFSHORE_GRID_REASON = 'Connect this to the grid: build a substation within 8 tiles of the shore.';
export const HELIOSTAT_GROUND_REASON = 'Heliostat towers need dry, level ground: no water, hills or mountains under the field.';
export const BATTERY_GROUND_REASON = 'Battery parks need dry land.';
const OFF_MAP_REASON = 'That site runs off the edge of the map.';

const ok: PlaceCheck = { ok: true };

function tileAt(ctx: WorldContext, x: number, y: number): Tile | undefined {
  if (x < 0 || y < 0 || x >= MAP_SIZE || y >= MAP_SIZE) return undefined;
  return ctx.tiles[y]?.[x];
}

function isWaterTile(t: Tile): boolean {
  return t.elevation <= 0 || t.terrain === 'water' || t.terrain === 'deep_water';
}

/** True for the water of a canal, a drawbridge slot or a canal bridge: navigable, but a built channel, not the sea. */
function isCanalTile(t: Tile): boolean {
  return t.structure === 'canal' || t.structure === 'drawbridge' || t.structure === 'canal_footbridge' || Boolean(t.underCanal);
}

/** Open water: sea, lake or river at sea level with nothing built on it and no canal. */
function isOpenWater(t: Tile): boolean {
  if (isCanalTile(t)) return false;
  return t.elevation === 0 && (t.terrain === 'water' || t.terrain === 'deep_water') && t.structure === 'none';
}

/** Straight-line distance in tiles from tile (px, py) to the w x h rectangle at (ox, oy); 0 inside it. */
function distToRect(px: number, py: number, ox: number, oy: number, w: number, h: number): number {
  const dx = Math.max(ox - px, 0, px - (ox + w - 1));
  const dy = Math.max(oy - py, 0, py - (oy + h - 1));
  return Math.hypot(dx, dy);
}

/** True when a substation or power source of the chosen civ stands within `range` tiles of the footprint. */
function hasGridLink(ctx: WorldContext, ox: number, oy: number, w: number, h: number, range: number): boolean {
  const civId = ctx.chosenCivId;
  const r = Math.ceil(range);
  const minX = Math.max(0, ox - r);
  const maxX = Math.min(MAP_SIZE - 1, ox + w - 1 + r);
  const minY = Math.max(0, oy - r);
  const maxY = Math.min(MAP_SIZE - 1, oy + h - 1 + r);
  for (let y = minY; y <= maxY; y++) {
    const row = ctx.tiles[y];
    if (!row) continue;
    for (let x = minX; x <= maxX; x++) {
      const t = row[x];
      if (!t || t.ownerCivId !== civId) continue;
      if (t.structure !== 'substation' && !isPowerSourceType(t.structure)) continue;
      if (distToRect(x, y, ox, oy, w, h) <= range) return true;
    }
  }
  return false;
}

function checkOffshoreWind(ctx: WorldContext, x: number, y: number): PlaceCheck {
  const dims = getFixedMultiTileDims('offshore_wind') ?? { w: 2, h: 2 };
  for (let dy = 0; dy < dims.h; dy++) {
    for (let dx = 0; dx < dims.w; dx++) {
      const t = tileAt(ctx, x + dx, y + dy);
      if (!t) return { ok: false, reason: OFF_MAP_REASON };
      if (!isOpenWater(t)) return { ok: false, reason: OFFSHORE_OPEN_WATER_REASON };
    }
  }
  if (!hasGridLink(ctx, x, y, dims.w, dims.h, OFFSHORE_GRID_LINK_RANGE)) {
    return { ok: false, reason: OFFSHORE_GRID_REASON };
  }
  return ok;
}

function checkHeliostatTower(ctx: WorldContext, x: number, y: number): PlaceCheck {
  const dims = getFixedMultiTileDims('heliostat_tower') ?? { w: 4, h: 4 };
  for (let dy = 0; dy < dims.h; dy++) {
    for (let dx = 0; dx < dims.w; dx++) {
      const t = tileAt(ctx, x + dx, y + dy);
      if (!t) return { ok: false, reason: OFF_MAP_REASON };
      // Dry (not sea level, not water) and flat enough for mirrors: no hills (elevation 2) or mountains (3+).
      if (isWaterTile(t) || t.elevation >= 2 || t.terrain === 'hill' || t.terrain === 'mountain') {
        return { ok: false, reason: HELIOSTAT_GROUND_REASON };
      }
    }
  }
  return ok;
}

/**
 * A battery yard is 3x2 in either direction and this check does not know which way it will face, so it judges the
 * tile it is dropped on; the engine's own footprint check covers the rest of the lot (same height, nothing in the way).
 */
function checkBatteryPark(ctx: WorldContext, x: number, y: number): PlaceCheck {
  const t = tileAt(ctx, x, y);
  if (!t) return { ok: false, reason: OFF_MAP_REASON };
  if (isWaterTile(t)) return { ok: false, reason: BATTERY_GROUND_REASON };
  return ok;
}

/** Extra placement rules for the clean-tech structures (offshore wind, heliostat tower, battery park, eco-arcology). */
export function canPlaceCleanTech(ctx: WorldContext, type: StructureType, x: number, y: number): PlaceCheck {
  switch (type) {
    case 'offshore_wind':
      return checkOffshoreWind(ctx, x, y);
    case 'heliostat_tower':
      return checkHeliostatTower(ctx, x, y);
    case 'battery_park':
      return checkBatteryPark(ctx, x, y);
    case 'eco_arcology':
      return canPlaceEcoArcology(ctx, x, y);
    default:
      return ok;
  }
}
