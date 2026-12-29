/**
 * Relocate Building Tool simulation logic.
 * Validates source eligibility, destination placement (supporting partial self-overlap and rotation),
 * and performs atomic building moves with external reference remapping and a single undo step.
 */
import {
  STRUCTURE_DEFS,
  getFixedMultiTileDims,
  getMultiTileSize,
  isHighwayTile,
  isMultiModalHub,
  isMultiTile2x1Base,
  isMultiTile2x2,
} from '../constants.ts';
import { recalculateTerritories } from '../civAi.ts';
import { evaluateCitySystems } from '../citySystems.ts';
import { canPlaceCleanTech } from '../cleanTech/rules.ts';
import { removeSkybridgesAt, skybridgeLinks } from '../cleanTech/skybridge.ts';
import { captureForEdit, type EditCapture } from '../editHistory.ts';
import { EL_RAIL_INLINE_STOPS, isElevatedDeckOverhead, viaductBlocks } from '../elRailPlacement.ts';
import { canPlaceHydroDamAt, drainHydroReservoir, recomputeAllHydroReservoirs } from '../hydro.ts';
import { isBuildingOnFire } from '../incidents.ts';
import { isValidOreExtractorSite } from '../industryChains.ts';
import { isNavigableWater } from '../maritime.ts';
import {
  COAL_MINE_NEEDS_SEAM_MESSAGE,
  MINE_NEEDS_DEPOSIT_MESSAGE,
  OIL_DERRICK_NEEDS_FIELD_MESSAGE,
  hasStoneDeposit,
  isCoalSeam,
  isOilField,
} from '../mineSites.ts';
import { reefClimateOf, reservePlacementVeto, reserveRelaxesTerrain } from '../natureReserve.ts';
import { canBuildOver } from '../placementRules.ts';
import { airportPieceOverlap } from '../aviation.ts';
import { seaportPieceOverlap } from '../seaport.ts';
import { serviceExtensionOverlap, serviceExtensionPlacementVeto } from '../serviceExtensions.ts';
import { needsWaterIntake, touchesIntakeWater } from '../utilities/common.ts';
import { waterfrontPlacementVeto } from '../waterfront.ts';
import {
  MAP_SIZE,
  type Coord,
  type CustomCoasterDesign,
  type RelocateCost,
  type RelocateOutcome,
  type RelocateSourceInfo,
  type RelocateTargetPreview,
  type StructureType,
  type Tile,
  type WorldContext,
} from '../../types.ts';
import type { WorldState } from '../engine.ts';
import {
  canOverwriteCellWithDecreeInWorld,
  canPlaceDecreeAtInWorld,
  canPlaceMultiTileAtInWorld,
  clearCellForOverwriteInWorld,
  type PlacementValidationHost,
  type RelocateIgnoreContext,
} from './placementValidation.ts';
import { routeTransitPathDetailedInWorld } from './transitLines.ts';

export const RELOCATE_COST_FRACTION = 0.25;

/** Linear infrastructure, corridors, ruins, and non-building tiles that cannot be picked up and moved. */
export const NON_RELOCATABLE_STRUCTURES: ReadonlySet<StructureType> = new Set<StructureType>([
  'none',
  'road',
  'bridge',
  'drawbridge',
  'rail_track',
  'rail_bridge',
  'canal',
  'canal_footbridge',
  'wall',
  'gate',
  'aqueduct',
  'roundabout',
  'toll_booth',
  'highway_ramp',
  'highway_interchange',
  'pedestrian_street',
  'ruins',
  'seawall',
  'flood_dam',
  'tidal_surge_barrier',
]);

function inBounds(x: number, y: number): boolean {
  return x >= 0 && y >= 0 && x < MAP_SIZE && y < MAP_SIZE;
}

function inBox(x: number, y: number, ox: number, oy: number, w: number, h: number): boolean {
  return x >= ox && x < ox + w && y >= oy && y < oy + h;
}

function boxesOverlap(
  ax: number,
  ay: number,
  aw: number,
  ah: number,
  bx: number,
  by: number,
  bw: number,
  bh: number
): boolean {
  return ax < bx + bw && ax + aw > bx && ay < by + bh && ay + ah > by;
}

function targetDimensionsForRotation(
  st: StructureType,
  srcW: number,
  srcH: number,
  srcRot: 0 | 1 | 2 | 3,
  effRot: 0 | 1 | 2 | 3
): { w: number; h: number } {
  const fixed = getFixedMultiTileDims(st, effRot);
  if (fixed && st !== 'grand_central_hall' && !isMultiTile2x1Base(st)) {
    return fixed;
  }
  if ((effRot & 1) !== (srcRot & 1)) {
    return { w: srcH, h: srcW };
  }
  return { w: srcW, h: srcH };
}

function computeRelocateCost(
  st: StructureType,
  w: number,
  h: number,
  infiniteMana: boolean
): RelocateCost {
  if (infiniteMana) return { wood: 0, stone: 0, gold: 0 };
  const stDef = STRUCTURE_DEFS[st];
  if (!stDef) return { wood: 0, stone: 0, gold: 0 };
  const fixedToolDims = getFixedMultiTileDims(st);
  const costMult =
    st === 'highway_interchange' || st === 'grand_central_hall'
      ? w >= 4
        ? 1.5
        : 1.0
      : st === 'landfill'
        ? Math.max(0.35, (w * h) / 9)
        : (fixedToolDims !== null && !isMultiTile2x1Base(st)) ||
            (isMultiTile2x1Base(st) && w * h === 2) ||
            (isMultiTile2x2(st) && w === 2 && h === 2)
          ? 1.0
          : isMultiTile2x2(st)
            ? 1 + (w * h - 4) * 0.35
            : 1 + (w * h - 1) * 0.6;
  return {
    wood: Math.ceil(stDef.woodCost * costMult * RELOCATE_COST_FRACTION),
    stone: Math.ceil(stDef.stoneCost * costMult * RELOCATE_COST_FRACTION),
    gold: Math.ceil(stDef.goldCost * costMult * RELOCATE_COST_FRACTION),
  };
}

function maskTileForPreview(cell: Tile, ignore: RelocateIgnoreContext): Tile {
  const movingSubway = ignore.structure === 'metro_station' || isMultiModalHub(ignore.structure);
  return {
    ...cell,
    structure: 'none',
    multiTileOrigin: null,
    multiTileSize: null,
    historic: false,
    cemeteryUsed: 0,
    cemeteryConsecrated: false,
    landfillFill: undefined,
    hasSubwayStation: movingSubway ? false : cell.hasSubwayStation,
    subwayStationRot: movingSubway ? undefined : cell.subwayStationRot,
    elevatedDeck: ignore.structure === 'highway_interchange' ? undefined : cell.elevatedDeck,
  };
}

function createMaskedTilesForPreview(tiles: Tile[][], ignore: RelocateIgnoreContext): Tile[][] {
  const copy = tiles.slice();
  const y0 = Math.max(0, ignore.origin.y);
  const y1 = Math.min(tiles.length, ignore.origin.y + ignore.h);
  const x0 = Math.max(0, ignore.origin.x);
  const x1 = Math.min(MAP_SIZE, ignore.origin.x + ignore.w);
  for (let y = y0; y < y1; y++) {
    const srcRow = tiles[y];
    if (!srcRow) continue;
    const row = srcRow.slice();
    const rowEnd = Math.min(x1, row.length);
    for (let x = x0; x < rowEnd; x++) {
      row[x] = maskTileForPreview(srcRow[x], ignore);
    }
    copy[y] = row;
  }
  return copy;
}

/** Check whether the building at `(x, y)` can be picked up and moved, resolving its multi-tile origin. */
export function canRelocateSourceInWorld(world: WorldState, x: number, y: number): RelocateSourceInfo {
  const zeroCost: RelocateCost = { wood: 0, stone: 0, gold: 0 };
  const raw = inBounds(x, y) ? world.tiles[y]?.[x] : undefined;
  if (!raw) {
    return {
      ok: false,
      origin: { x, y },
      w: 1,
      h: 1,
      structure: 'none',
      rot: 0,
      cost: zeroCost,
      label: 'Empty tile',
      reason: 'That tile is out of map bounds.',
    };
  }

  const origin = raw.multiTileOrigin
    ? (world.tiles[raw.multiTileOrigin.y]?.[raw.multiTileOrigin.x] ?? raw)
    : raw;
  const ox = origin.x;
  const oy = origin.y;
  const { w, h } = getMultiTileSize(origin);
  const st = origin.structure;
  const rot = (origin.buildingRot ?? 0) as 0 | 1 | 2 | 3;
  const label = STRUCTURE_DEFS[st]?.label ?? st;
  const cost = st !== 'none' ? computeRelocateCost(st, w, h, world.infiniteMana) : zeroCost;

  const fail = (reason: string): RelocateSourceInfo => ({
    ok: false,
    origin: { x: ox, y: oy },
    w,
    h,
    structure: st,
    rot,
    cost,
    label,
    reason,
  });

  if (st === 'none') {
    if (origin.elevatedDeck || origin.tunnelTube || origin.viaductHalt) {
      return fail('Elevated tracks, tunnels, and viaduct halts cannot be relocated.');
    }
    return fail('There is no building here to relocate.');
  }

  if (origin.ownerCivId !== world.chosenCivId) {
    return fail('You can only relocate your own buildings.');
  }

  if (NON_RELOCATABLE_STRUCTURES.has(st)) {
    return fail(`${label} cannot be relocated.`);
  }

  if (isBuildingOnFire(world, origin)) {
    return fail('Buildings on fire cannot be relocated.');
  }

  for (const inc of world.incidents ?? []) {
    if (inc.phase !== 'resolved' && boxesOverlap(inc.x, inc.y, inc.w || 1, inc.h || 1, ox, oy, w, h)) {
      return fail(
        inc.kind === 'fire'
          ? 'Buildings on fire cannot be relocated.'
          : 'Buildings with an active emergency incident cannot be relocated.'
      );
    }
  }

  for (const ev of world.events ?? []) {
    if (
      ev.phase !== 'done' &&
      (ev.phase as string) !== 'idle' &&
      boxesOverlap(ev.x, ev.y, ev.w || 1, ev.h || 1, ox, oy, w, h)
    ) {
      return fail('Cannot relocate a venue while an event is active.');
    }
  }

  const chosen = world.getChosenCiv();
  for (const venue of chosen.tourism?.activeEventSurges ?? []) {
    if (venue.phase !== 'idle' && venue.x === ox && venue.y === oy) {
      return fail('Cannot relocate a venue while an event surge is active.');
    }
  }

  if (origin.cemeteryConsecrated || (origin.cemeteryUsed ?? 0) > 0) {
    return fail('Consecrated or occupied cemeteries cannot be relocated.');
  }

  if ((origin.landfillFill ?? 0) > 0) {
    return fail('A landfill holding waste cannot be relocated.');
  }

  if (st === 'gondola_station' || st === 'funicular_station') {
    const hasAttachedLine = world.aerialLines.some(
      (al) => inBox(al.from.x, al.from.y, ox, oy, w, h) || inBox(al.to.x, al.to.y, ox, oy, w, h)
    );
    if (hasAttachedLine) {
      return fail('Remove attached cable/funicular lines before relocating.');
    }
  }

  return {
    ok: true,
    origin: { x: ox, y: oy },
    w,
    h,
    structure: st,
    rot,
    cost,
    label,
  };
}

function hasAdjacentNavigableWater(tiles: Tile[][], ox: number, oy: number, w: number, h: number): boolean {
  for (let dy = 0; dy < h; dy++) {
    for (let dx = 0; dx < w; dx++) {
      for (const [odx, ody] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
        const nx = ox + dx + odx;
        const ny = oy + dy + ody;
        if (inBox(nx, ny, ox, oy, w, h)) continue;
        if (inBounds(nx, ny) && isNavigableWater(tiles[ny][nx])) return true;
      }
    }
  }
  return false;
}

function diagnosePlacementFailure(
  world: WorldState,
  src: RelocateSourceInfo,
  dstX: number,
  dstY: number,
  w: number,
  h: number,
  effRot: 0 | 1 | 2 | 3,
  ignore: RelocateIgnoreContext,
  maskedTiles: Tile[][]
): string {
  const st = src.structure;
  if (!inBounds(dstX, dstY) || !inBounds(dstX + w - 1, dstY + h - 1)) {
    return 'That site runs off the edge of the map.';
  }
  const base = world.tiles[dstY][dstX];
  if (st === 'mine' && !hasStoneDeposit(base)) return MINE_NEEDS_DEPOSIT_MESSAGE;
  if (st === 'coal_mine' && !isCoalSeam(base)) return COAL_MINE_NEEDS_SEAM_MESSAGE;
  if (st === 'oil_derrick' && !isOilField(base)) return OIL_DERRICK_NEEDS_FIELD_MESSAGE;
  if (st === 'ore_extractor' && !isValidOreExtractorSite(maskedTiles, dstX, dstY, w, h)) {
    return 'Heavy Ore Extractor requires a stone or gold ore deposit, or hillside elevation ≥ 2.';
  }

  if (w > 1 || h > 1) {
    const cleanTechCheck = canPlaceCleanTech(
      { tiles: maskedTiles, chosenCivId: world.chosenCivId, civs: world.civs } as WorldContext,
      st,
      dstX,
      dstY
    );
    if (!cleanTechCheck.ok) return cleanTechCheck.reason;

    if (st === 'hydro_dam') {
      const hydroCheck = canPlaceHydroDamAt(maskedTiles, dstX, dstY, w, h, effRot);
      if (!hydroCheck.ok) return hydroCheck.reason ?? 'Hydroelectric Dam cannot be placed here.';
    }

    const climate = reefClimateOf(world.climate, world.mapPreset);
    const veto =
      reservePlacementVeto(st, dstX, dstY, maskedTiles, w, h, climate) ??
      waterfrontPlacementVeto(st, dstX, dstY, maskedTiles, w, h) ??
      serviceExtensionPlacementVeto(maskedTiles, dstX, dstY, w, h, st, world.chosenCivId);
    if (veto) return veto;

    if (needsWaterIntake(st) && !touchesIntakeWater(maskedTiles, dstX, dstY, w, h)) {
      return `${src.label} must sit beside water.`;
    }
    if (st === 'ferry_transit_hub') {
      let touchesNavWater = false;
      for (let dy = 0; dy < h && !touchesNavWater; dy++) {
        for (let dx = 0; dx < w && !touchesNavWater; dx++) {
          for (const [odx, ody] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
            const nx = dstX + dx + odx;
            const ny = dstY + dy + ody;
            if (nx >= dstX && nx < dstX + w && ny >= dstY && ny < dstY + h) continue;
            if (inBounds(nx, ny) && isNavigableWater(world.tiles[ny][nx])) {
              touchesNavWater = true;
              break;
            }
          }
        }
      }
      if (base.elevation !== 1 || !touchesNavWater) {
        return `${src.label} requires a coastal ${w}×${h} site bordering navigable water.`;
      }
    }
  } else {
    const climate = reefClimateOf(world.climate, world.mapPreset);
    const veto =
      reservePlacementVeto(st, dstX, dstY, maskedTiles, 1, 1, climate) ??
      waterfrontPlacementVeto(st, dstX, dstY, maskedTiles, 1, 1) ??
      serviceExtensionPlacementVeto(maskedTiles, dstX, dstY, 1, 1, st, world.chosenCivId);
    if (veto) return veto;

    if (st === 'town_hall') {
      for (let y = 0; y < MAP_SIZE; y++) {
        for (let x = 0; x < MAP_SIZE; x++) {
          if (inBox(x, y, ignore.origin.x, ignore.origin.y, ignore.w, ignore.h)) continue;
          if (world.tiles[y][x].structure === 'town_hall' && Math.hypot(x - dstX, y - dstY) < 8) {
            return 'Town Halls must be at least 8 tiles apart.';
          }
        }
      }
    }

    if (st === 'service_plaza') {
      let touchesHighway = false;
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          if ((dx || dy) && inBounds(dstX + dx, dstY + dy) && isHighwayTile(world.tiles[dstY + dy][dstX + dx])) {
            touchesHighway = true;
          }
        }
      }
      if (!touchesHighway) return 'Service Plazas must touch a highway, ramp, or interchange.';
      for (let dy = -2; dy <= 2; dy++) {
        for (let dx = -2; dx <= 2; dx++) {
          const nx = dstX + dx;
          const ny = dstY + dy;
          if (inBox(nx, ny, ignore.origin.x, ignore.origin.y, ignore.w, ignore.h)) continue;
          if ((dx || dy) && inBounds(nx, ny) && world.tiles[ny][nx].structure === 'service_plaza') {
            return 'Service Plazas must stay separated from each other.';
          }
        }
      }
    }

    if (st === 'ferry_terminal' || st === 'lighthouse' || st === 'quay' || st === 'dock') {
      const hasWater = [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => {
        const nt = inBounds(dstX + dx, dstY + dy) ? world.tiles[dstY + dy][dstX + dx] : undefined;
        return nt && (st === 'quay' ? nt.elevation === 0 : isNavigableWater(nt));
      });
      if (!hasWater || (st !== 'lighthouse' && st !== 'dock' && base.elevation !== 1)) {
        return `${src.label} must sit on the shoreline beside open water.`;
      }
    }

    if (needsWaterIntake(st) && !getFixedMultiTileDims(st) && !touchesIntakeWater(maskedTiles, dstX, dstY, 1, 1)) {
      return `${src.label} must sit beside water.`;
    }

    const effBase = inBox(dstX, dstY, ignore.origin.x, ignore.origin.y, ignore.w, ignore.h)
      ? maskedTiles[dstY][dstX]
      : base;
    if (viaductBlocks(effBase, st, maskedTiles)) {
      return 'An elevated deck blocks this spot.';
    }
  }

  return `${src.label} cannot be placed at that spot.`;
}

function evaluatePreviewCells(
  world: WorldState,
  host: PlacementValidationHost,
  src: RelocateSourceInfo,
  dstX: number,
  dstY: number,
  w: number,
  h: number,
  ignore: RelocateIgnoreContext,
  maskedTiles: Tile[][],
  overallValid: boolean
): Array<{ x: number; y: number; ok: boolean }> {
  const st = src.structure;
  const chosenId = world.chosenCivId;
  const overWater = st === 'arcade_pier' || st === 'marina_berth';
  const highlandOk =
    st === 'ski_resort' ||
    st === 'thermal_spa' ||
    st === 'hilltop_observatory' ||
    st === 'hydro_dam';
  const relaxed =
    !overallValid &&
    (st === 'botanical_dome' || st === 'observation_tower') &&
    reserveRelaxesTerrain(st, dstX, dstY, maskedTiles, reefClimateOf(world.climate, world.mapPreset));
  const base = inBounds(dstX, dstY) ? world.tiles[dstY][dstX] : undefined;
  const oreSiteOk = st !== 'ore_extractor' || isValidOreExtractorSite(maskedTiles, dstX, dstY, w, h);
  const cells: Array<{ x: number; y: number; ok: boolean }> = [];

  for (let dy = 0; dy < h; dy++) {
    for (let dx = 0; dx < w; dx++) {
      const nx = dstX + dx;
      const ny = dstY + dy;
      if (!inBounds(nx, ny)) {
        cells.push({ x: nx, y: ny, ok: false });
        continue;
      }
      const cell = world.tiles[ny][nx];
      const selfCell = inBox(nx, ny, ignore.origin.x, ignore.origin.y, ignore.w, ignore.h);
      const effectiveCell = selfCell ? maskedTiles[ny][nx] : cell;

      let ok = cell.terrain !== 'lava';
      if (ok && st === 'mine' && !hasStoneDeposit(cell)) ok = false;
      if (ok && st === 'coal_mine' && !isCoalSeam(cell)) ok = false;
      if (ok && st === 'oil_derrick' && !isOilField(cell)) ok = false;
      if (ok && !oreSiteOk) ok = false;

      if (ok && !selfCell) {
        if (
          airportPieceOverlap(st, cell.structure) ||
          seaportPieceOverlap(st, cell.structure) ||
          serviceExtensionOverlap(maskedTiles, nx, ny, 1, 1, st)
        ) {
          ok = false;
        }
        if (ok && !canOverwriteCellWithDecreeInWorld(host, cell, chosenId, st)) ok = false;
      } else if (ok && !canBuildOver(maskedTiles, effectiveCell, chosenId, st)) {
        ok = false;
      }

      if (ok) {
        const deckBlocked = !EL_RAIL_INLINE_STOPS.has(st)
          ? isElevatedDeckOverhead(effectiveCell, host.tiles)
          : effectiveCell.elevatedDeck?.kind === 'highway' ||
            (isElevatedDeckOverhead(effectiveCell, host.tiles) &&
              effectiveCell.structure !== 'none' &&
              effectiveCell.structure !== 'rail_track');
        if (deckBlocked) ok = false;
      }

      if (ok && w === 1 && h === 1) {
        ok = overallValid;
      } else if (ok && base) {
        if (st === 'offshore_wind') {
          ok = cell.elevation === 0 && (cell.terrain === 'water' || cell.terrain === 'deep_water');
        } else if (overWater) {
          const shallow = cell.elevation === 0 && cell.terrain === 'water';
          ok = shallow || cell.elevation === 1;
        } else if (st === 'hydro_dam') {
          ok =
            cell.elevation > 0 &&
            cell.elevation < 4 &&
            Math.abs(cell.elevation - base.elevation) <= 1 &&
            cell.terrain !== 'water' &&
            cell.terrain !== 'deep_water';
        } else if (relaxed) {
          ok =
            cell.elevation > 0 &&
            Math.abs(cell.elevation - base.elevation) <= 1 &&
            (selfCell || cell.structure === 'none') &&
            cell.terrain !== 'water' &&
            cell.terrain !== 'deep_water';
        } else {
          ok =
            cell.elevation > 0 &&
            cell.elevation < (highlandOk ? 4 : 3) &&
            cell.elevation === base.elevation;
        }
      }

      cells.push({ x: nx, y: ny, ok });
    }
  }
  return cells;
}

/** Preview moving the building at `(srcX, srcY)` to origin `(dstX, dstY)` with optional rotation `rot`. */
export function canRelocateToInWorld(
  world: WorldState,
  srcX: number,
  srcY: number,
  dstX: number,
  dstY: number,
  rot?: 0 | 1 | 2 | 3
): RelocateTargetPreview {
  const src = canRelocateSourceInWorld(world, srcX, srcY);
  const effRot = (rot ?? src.rot) as 0 | 1 | 2 | 3;
  if (!src.ok) {
    return {
      ok: false,
      origin: { x: dstX, y: dstY },
      w: src.w,
      h: src.h,
      rot: effRot,
      cells: [],
      cost: src.cost,
      reason: src.reason,
    };
  }

  const { w, h } = targetDimensionsForRotation(src.structure, src.w, src.h, src.rot, effRot);
  if (dstX === src.origin.x && dstY === src.origin.y && effRot === src.rot) {
    const cells: Array<{ x: number; y: number; ok: boolean }> = [];
    for (let dy = 0; dy < h; dy++) {
      for (let dx = 0; dx < w; dx++) {
        cells.push({ x: dstX + dx, y: dstY + dy, ok: false });
      }
    }
    return {
      ok: false,
      origin: { x: dstX, y: dstY },
      w,
      h,
      rot: effRot,
      cells,
      cost: src.cost,
      reason: 'Choose a new spot to relocate this building.',
    };
  }

  const host = world as unknown as PlacementValidationHost;
  const ignore: RelocateIgnoreContext = {
    origin: src.origin,
    w: src.w,
    h: src.h,
    structure: src.structure,
  };
  const maskedTiles = createMaskedTilesForPreview(world.tiles, ignore);
  const dstTile = inBounds(dstX, dstY) ? world.tiles[dstY][dstX] : undefined;

  let placementOk = false;
  if (dstTile) {
    if (w > 1 || h > 1) {
      placementOk = canPlaceMultiTileAtInWorld(host, dstX, dstY, w, h, src.structure, effRot, ignore);
    } else if (src.structure === 'mine' && !hasStoneDeposit(dstTile)) {
      placementOk = false;
    } else if (src.structure === 'dock' && !hasAdjacentNavigableWater(world.tiles, dstX, dstY, w, h)) {
      placementOk = false;
    } else {
      placementOk = canPlaceDecreeAtInWorld(host, dstTile, src.structure, ignore);
    }
  }

  const cells = evaluatePreviewCells(world, host, src, dstX, dstY, w, h, ignore, maskedTiles, placementOk);
  if (!placementOk) {
    return {
      ok: false,
      origin: { x: dstX, y: dstY },
      w,
      h,
      rot: effRot,
      cells,
      cost: src.cost,
      reason: diagnosePlacementFailure(world, src, dstX, dstY, w, h, effRot, ignore, maskedTiles),
    };
  }

  if (!world.infiniteMana) {
    const civ = world.getChosenCiv();
    const missing: string[] = [];
    if (civ.wood < src.cost.wood) missing.push(`${src.cost.wood - civ.wood} wood`);
    if (civ.stone < src.cost.stone) missing.push(`${src.cost.stone - civ.stone} stone`);
    if (civ.gold < src.cost.gold) missing.push(`${src.cost.gold - civ.gold} gold`);
    if (missing.length > 0) {
      return {
        ok: false,
        origin: { x: dstX, y: dstY },
        w,
        h,
        rot: effRot,
        cells,
        cost: src.cost,
        reason: `Need ${missing.join(', ')} more to relocate ${src.label}.`,
      };
    }
  }

  return {
    ok: true,
    origin: { x: dstX, y: dstY },
    w,
    h,
    rot: effRot,
    cells,
    cost: src.cost,
  };
}

function addBoxToScope(scope: Set<number>, ox: number, oy: number, w: number, h: number, radius: number): void {
  const x0 = Math.max(0, ox - radius);
  const y0 = Math.max(0, oy - radius);
  const x1 = Math.min(MAP_SIZE - 1, ox + w - 1 + radius);
  const y1 = Math.min(MAP_SIZE - 1, oy + h - 1 + radius);
  for (let y = y0; y <= y1; y++) {
    const rowBase = y * MAP_SIZE;
    for (let x = x0; x <= x1; x++) {
      scope.add(rowBase + x);
    }
  }
}

/**
 * Atomically move the building at `(srcX, srcY)` to `(dstX, dstY)` with optional rotation `rot`.
 * Preserves building state and destination deposits/utilities, remaps external links, and records one undo step.
 */
export function relocateBuildingInWorld(
  world: WorldState,
  srcX: number,
  srcY: number,
  dstX: number,
  dstY: number,
  rot: 0 | 1 | 2 | 3 | undefined,
  pushEditHistory: (label: string, cap: EditCapture) => void
): RelocateOutcome {
  world.finishWorldTick();

  const src = canRelocateSourceInWorld(world, srcX, srcY);
  if (!src.ok) return { ok: false, reason: src.reason };
  const preview = canRelocateToInWorld(world, srcX, srcY, dstX, dstY, rot);
  if (!preview.ok) return { ok: false, reason: preview.reason };

  const ox = src.origin.x;
  const oy = src.origin.y;
  const sw = src.w;
  const sh = src.h;
  const dw = preview.w;
  const dh = preview.h;
  const effRot = preview.rot;
  const st = src.structure;
  const isSubwayBuilding = st === 'metro_station' || isMultiModalHub(st);
  const terrRadius = Math.max(1, STRUCTURE_DEFS[st]?.territoryRadius ?? 1);
  const host = world as unknown as PlacementValidationHost;
  const civ = world.getChosenCiv();

  // Collect scope for atomic undo/redo covering old + new footprints, territory margins,
  // any overwritten destination multi-tile structures, and any skybridge partner tiles.
  const scopeCoords = new Set<number>();
  const extraDirtyCoords: Coord[] = [];
  addBoxToScope(scopeCoords, ox, oy, sw, sh, terrRadius);
  addBoxToScope(scopeCoords, dstX, dstY, dw, dh, terrRadius);

  const overwrittenOrigins = new Set<number>();
  for (let dy = 0; dy < dh; dy++) {
    for (let dx = 0; dx < dw; dx++) {
      const nx = dstX + dx;
      const ny = dstY + dy;
      if (inBox(nx, ny, ox, oy, sw, sh)) continue;
      const cell = world.tiles[ny]?.[nx];
      if (!cell || cell.structure === 'none') continue;
      const otherOrigin = cell.multiTileOrigin
        ? (world.tiles[cell.multiTileOrigin.y]?.[cell.multiTileOrigin.x] ?? cell)
        : cell;
      const oKey = otherOrigin.y * MAP_SIZE + otherOrigin.x;
      if (overwrittenOrigins.has(oKey)) continue;
      overwrittenOrigins.add(oKey);
      const otherSize = getMultiTileSize(otherOrigin);
      const otherRad = Math.max(1, STRUCTURE_DEFS[otherOrigin.structure]?.territoryRadius ?? 1);
      addBoxToScope(scopeCoords, otherOrigin.x, otherOrigin.y, otherSize.w, otherSize.h, otherRad);
      for (let ody = 0; ody < otherSize.h; ody++) {
        for (let odx = 0; odx < otherSize.w; odx++) {
          extraDirtyCoords.push({ x: otherOrigin.x + odx, y: otherOrigin.y + ody });
        }
      }
    }
  }

  for (const link of skybridgeLinks(world)) {
    const aHit =
      inBox(link.ax, link.ay, ox, oy, sw, sh) ||
      overwrittenOrigins.has(link.ay * MAP_SIZE + link.ax);
    const bHit =
      inBox(link.bx, link.by, ox, oy, sw, sh) ||
      overwrittenOrigins.has(link.by * MAP_SIZE + link.bx);
    if (aHit || bHit) {
      addBoxToScope(scopeCoords, link.ax, link.ay, 1, 1, 1);
      addBoxToScope(scopeCoords, link.bx, link.by, 1, 1, 1);
    }
  }

  const cap = captureForEdit(world, scopeCoords);

  // Snapshot building state from the source origin before any clearing happens.
  const originTile = world.tiles[oy][ox];
  const snapshot = {
    structure: originTile.structure,
    level: originTile.level,
    hp: originTile.hp,
    maxHp: originTile.maxHp,
    buildProgress: originTile.buildProgress,
    builtYear: originTile.builtYear,
    structureEra: originTile.structureEra,
    historic: originTile.historic,
    variant: originTile.variant,
    designSeed: originTile.designSeed,
    designSeedSt: originTile.designSeedSt,
    parkStyle: originTile.parkStyle,
    plazaStyle: originTile.plazaStyle,
    canalStyle: originTile.canalStyle,
    casinoTheme: originTile.casinoTheme,
    customCoaster: originTile.customCoaster
      ? (JSON.parse(JSON.stringify(originTile.customCoaster)) as CustomCoasterDesign)
      : undefined,
    adaptedFrom: originTile.adaptedFrom,
    vacantSince: originTile.vacantSince,
    blightLevel: originTile.blightLevel,
    falloutUntil: originTile.falloutUntil,
    breached: originTile.breached,
    blockaded: originTile.blockaded,
    hasSubwayStation: originTile.hasSubwayStation,
    subwayStationRot: originTile.subwayStationRot,
    parkingFee: originTile.parkingFee,
    zone: originTile.zone,
    zoneDensity: originTile.zoneDensity,
  };

  // Sever any skybridges attached to the source building (with salvage refund).
  removeSkybridgesAt(world, ox, oy, { salvageRefund: true });

  // Drain upstream hydro reservoir before clearing the source dam footprint.
  if (st === 'hydro_dam') {
    drainHydroReservoir(world, ox, oy);
  }

  // Clear non-self destination tiles that currently hold overwritable structures or ruins.
  let overwroteReservoir = false;
  for (let dy = 0; dy < dh; dy++) {
    for (let dx = 0; dx < dw; dx++) {
      const nx = dstX + dx;
      const ny = dstY + dy;
      if (inBox(nx, ny, ox, oy, sw, sh)) continue;
      const cell = world.tiles[ny][nx];
      if (cell.reservoirDamKey !== undefined) overwroteReservoir = true;
      if (cell.structure !== 'none') {
        clearCellForOverwriteInWorld(host, nx, ny, civ);
      }
    }
  }

  // Clear source footprint without wiping waterPipe, subwayTunnel, resourceNode,
  // resourceAmount, districtId, terrain, elevation, zone, zoneDensity, or roadStyle.
  for (let dy = 0; dy < sh; dy++) {
    for (let dx = 0; dx < sw; dx++) {
      const cell = world.tiles[oy + dy][ox + dx];
      cell.structure = 'none';
      cell.multiTileOrigin = null;
      cell.multiTileSize = null;
      cell.buildingRot = undefined;
      cell.level = 1;
      cell.hp = 0;
      cell.maxHp = 0;
      cell.buildProgress = 100;
      cell.builtYear = undefined;
      cell.historic = false;
      cell.variant = 0;
      cell.designSeed = undefined;
      cell.designSeedSt = undefined;
      cell.previewSeed = undefined;
      cell.parkStyle = undefined;
      cell.plazaStyle = undefined;
      cell.canalStyle = undefined;
      cell.casinoTheme = undefined;
      cell.customCoaster = undefined;
      cell.skybridgeTo = undefined;
      cell.adaptedFrom = undefined;
      cell.vacantSince = undefined;
      cell.blightLevel = undefined;
      cell.falloutUntil = undefined;
      cell.breached = false;
      cell.blockaded = false;
      cell.landfillFill = undefined;
      cell.cemeteryUsed = undefined;
      cell.cemeteryConsecrated = undefined;
      cell.cemeteryTransferring = undefined;
      cell.onFire = 0;
      cell.wasteLoad = 0;
      cell.crimeRisk = 0;
      cell.retailStock = 0;
      cell.hasBusStop = false;
      cell.hasTourBusStop = false;
      cell.transferHub = false;
      cell.manualStopKind = undefined;
      cell.parkingFee = undefined;
      cell.reservoirDepth = undefined;
      cell.reservoirWaterY = undefined;
      cell.reservoirDamKey = undefined;
      if (isSubwayBuilding) {
        cell.hasSubwayStation = false;
        cell.subwayStationRot = undefined;
      }
    }
  }

  // Write destination footprint preserving destination waterPipe, subwayTunnel,
  // resourceNode, resourceAmount, districtId, terrain, and elevation.
  const isMulti = dw > 1 || dh > 1;
  for (let dy = 0; dy < dh; dy++) {
    for (let dx = 0; dx < dw; dx++) {
      const cell = world.tiles[dstY + dy][dstX + dx];
      if (EL_RAIL_INLINE_STOPS.has(st) && cell.elevatedDeck?.kind === 'el_rail') {
        cell.elevatedDeck = undefined;
        cell.viaductHalt = undefined;
      }
      cell.ownerCivId = civ.id;
      cell.structure = snapshot.structure;
      cell.level = snapshot.level;
      cell.hp = snapshot.hp;
      cell.maxHp = snapshot.maxHp;
      cell.buildProgress = snapshot.buildProgress;
      cell.builtYear = snapshot.builtYear;
      cell.structureEra = snapshot.structureEra;
      cell.historic = snapshot.historic;
      cell.variant = snapshot.variant;
      cell.designSeed = snapshot.designSeed;
      cell.designSeedSt = snapshot.designSeedSt;
      cell.previewSeed = undefined;
      cell.parkStyle = snapshot.parkStyle;
      cell.plazaStyle = snapshot.plazaStyle;
      cell.canalStyle = snapshot.canalStyle;
      cell.casinoTheme = snapshot.casinoTheme;
      cell.customCoaster = snapshot.customCoaster
        ? (JSON.parse(JSON.stringify(snapshot.customCoaster)) as CustomCoasterDesign)
        : undefined;
      cell.adaptedFrom = snapshot.adaptedFrom;
      cell.vacantSince = snapshot.vacantSince;
      cell.blightLevel = snapshot.blightLevel;
      cell.falloutUntil = snapshot.falloutUntil;
      cell.breached = snapshot.breached;
      cell.blockaded = snapshot.blockaded;
      cell.zone = snapshot.zone;
      cell.zoneDensity = snapshot.zoneDensity;
      cell.parkingFee = snapshot.parkingFee;
      cell.buildingRot = effRot;
      cell.multiTileOrigin = isMulti ? { x: dstX, y: dstY } : null;
      cell.multiTileSize = isMulti ? { w: dw, h: dh } : null;
      cell.reservoirDepth = undefined;
      cell.reservoirWaterY = undefined;
      cell.reservoirDamKey = undefined;
      if (st === 'landfill') {
        cell.landfillFill = 0;
      }
      if (st === 'cemetery') {
        cell.cemeteryUsed = 0;
      }
      if (isSubwayBuilding) {
        cell.subwayTunnel = true;
        if (dx === 0 && dy === 0) {
          cell.hasSubwayStation = true;
          const rotDelta = (effRot - src.rot + 4) & 3;
          cell.subwayStationRot =
            snapshot.subwayStationRot !== undefined
              ? (((snapshot.subwayStationRot + rotDelta) & 3) as 0 | 1 | 2 | 3)
              : rotDelta !== 0
                ? effRot
                : undefined;
        }
      }
    }
  }

  // Remap archaeology artifacts and slot summaries from old anchor to new anchor.
  if (civ.archaeology) {
    for (const art of civ.archaeology.artifacts) {
      if (art.slottedAt && inBox(art.slottedAt.x, art.slottedAt.y, ox, oy, sw, sh)) {
        art.slottedAt = { ...art.slottedAt, x: dstX, y: dstY };
      }
    }
    for (const slot of civ.archaeology.slots) {
      if (inBox(slot.x, slot.y, ox, oy, sw, sh)) {
        slot.x = dstX;
        slot.y = dstY;
      }
    }
  }

  // Remap capital and city anchors when moving a Town Hall.
  if (st === 'town_hall') {
    if (civ.capital && inBox(civ.capital.x, civ.capital.y, ox, oy, sw, sh)) {
      civ.capital = { x: dstX, y: dstY };
    }
    if (Array.isArray(civ.cities)) {
      civ.cities = civ.cities.map((c) =>
        inBox(c.x, c.y, ox, oy, sw, sh) ? { x: dstX, y: dstY } : c
      );
    }
  }

  // Preserve wonderBuilt flag when relocating the Wonder.
  if (st === 'wonder') {
    civ.wonderBuilt = true;
  }

  // Remap transit lines touching any cell of the old footprint and re-route affected lines.
  let transitChanged = false;
  for (const line of world.transitLines) {
    let touched = false;
    if (inBox(line.from.x, line.from.y, ox, oy, sw, sh)) {
      line.from = { x: dstX, y: dstY };
      touched = true;
    }
    if (inBox(line.to.x, line.to.y, ox, oy, sw, sh)) {
      line.to = { x: dstX, y: dstY };
      touched = true;
    }
    if (line.stops && line.stops.length > 0) {
      let stopsChanged = false;
      const nextStops = line.stops.map((stop) => {
        if (inBox(stop.x, stop.y, ox, oy, sw, sh)) {
          stopsChanged = true;
          return { x: dstX, y: dstY };
        }
        return stop;
      });
      if (stopsChanged) {
        line.stops = nextStops;
        touched = true;
      }
    }
    if (touched) {
      transitChanged = true;
      const anchors: Coord[] = [{ ...line.from }, ...(line.stops ?? []), { ...line.to }];
      const rerouted = routeTransitPathDetailedInWorld(world, line.mode, anchors, Boolean(line.loop));
      if (rerouted.failedLeg < 0 && rerouted.path.length >= 2) {
        line.path = rerouted.path;
      } else {
        line.path = undefined;
      }
    }
  }
  if (transitChanged) {
    world.transitLinesVersion++;
  }

  // Remap unit home anchors from the old footprint to the new anchor.
  for (const u of world.units) {
    if (u.civId === civ.id && inBox(u.homeX, u.homeY, ox, oy, sw, sh)) {
      u.homeX = dstX;
      u.homeY = dstY;
    }
  }

  if (st === 'hydro_dam' || overwroteReservoir) {
    recomputeAllHydroReservoirs(world);
  }

  if (!world.infiniteMana) {
    civ.gold -= preview.cost.gold;
    civ.wood -= preview.cost.wood;
    civ.stone -= preview.cost.stone;
  }

  for (let dy = 0; dy < sh; dy++) {
    for (let dx = 0; dx < sw; dx++) {
      world.markTileDirty(ox + dx, oy + dy);
    }
  }
  for (let dy = 0; dy < dh; dy++) {
    for (let dx = 0; dx < dw; dx++) {
      world.markTileDirty(dstX + dx, dstY + dy);
    }
  }
  for (const c of extraDirtyCoords) {
    world.markTileDirty(c.x, c.y);
  }

  recalculateTerritories(world);
  evaluateCitySystems(world);
  world.recalculatePopAndCap();
  world.rebuildTradeRoutes();

  pushEditHistory(`Relocate ${STRUCTURE_DEFS[st].label}`, cap);

  return {
    ok: true,
    newOrigin: { x: dstX, y: dstY },
    cost: preview.cost,
  };
}
