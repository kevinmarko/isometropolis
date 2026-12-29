/**
 * Placement validation helpers extracted from WorldState (engine.ts).
 * Follows the CorridorApplyHost pattern with thin delegating methods on WorldState.
 */
import {
  canPlaceHydroDamAt,
} from '../hydro.ts';
import {
  isUniqueMegaFactory,
  isValidOreExtractorSite,
} from '../industryChains.ts';
import { isStructureUnlockedForCiv } from '../techTree.ts';


import {
  isCanalOrWaterEdge,
  isWaterTaxiNavigable,
} from '../canalsAndFlood.ts';
import {
  cemeteryKeepReason,
  clearCemeteryRecords,
} from '../deathcare.ts';
import {
  destroyUnexploredRuin,
} from '../tourism.ts';
// [feat-war-economy]
// [/feat-war-economy]
import {
  LANDFILL_MAX_LOT_DIM,
  MAX_UPGRADE_LEVEL,
  MEGA_WONDER_DEFS,
  ROAD_STYLE_DEFS,
  canMergeMultiTileBuilding,
  getEffectiveRoadStyle,
  getFixedMultiTileDims,
  getLandmarkUnlockStatus,
  isMegaWonder,
  isMultiModalHub,
  isMultiTile2x1Base,
  isMultiTile2x2,
  isMultiTilePrimary,
  isHighwayTile,
} from '../constants.ts';
import {
  bridgeKindProblem,
} from '../roadPlanner.ts';
import { isNavigableWater } from '../maritime.ts';
import { needsWaterIntake, touchesIntakeWater } from '../utilities/common.ts';
import { canPlaceCleanTech } from '../cleanTech/rules.ts';
import {
  getMegaWonderUnlockStatus,
} from '../pantheon.ts';
import { getToolMinEra } from '../smartTools.ts';
// [feat-district-identity]
// [/feat-district-identity]
// [feat-worldgen-terraform]
// [/feat-worldgen-terraform]

/** One undo / redo step: an edit diff, or (older entries) a whole-world snapshot. */
import { airportPieceOverlap } from '../aviation.ts'; // [review-fix]
import { seaportPieceOverlap } from '../seaport.ts';
import { serviceExtensionOverlap, serviceExtensionPlacementVeto } from '../serviceExtensions.ts';
// [feat-living-waterfronts]
import { reefClimateOf, reservePlacementVeto, reserveRelaxesTerrain } from '../natureReserve.ts';
import { waterfrontPlacementVeto } from '../waterfront.ts';
// [/feat-living-waterfronts]
// [feat-budget-emergency]
// [/feat-budget-emergency]
import {
  isPlayerElRail,
} from '../elRailRamps.ts';
import {
  EL_RAIL_INLINE_STOPS,
  isElevatedDeckOverhead,
  viaductBlocks,
} from '../elRailPlacement.ts';

/** Infrastructure and key transport/extractor structures that drag-zoning leaves standing rather than paving over. */
/** Infrastructure and key transport/extractor structures that drag-zoning leaves standing rather than paving over. */
import { canBuildOver } from '../placementRules.ts';
import {
  isCoalSeam,
  isOilField,
} from '../mineSites.ts';
import {
  BridgeKind,
  Civilization,
  Coord,
  EraId,
  MAP_SIZE,
  RoadStyle,
  StructureType,
  Tile,
  WorldContext,
} from '../../types.ts';

/** Live visual effects kept at once; the oldest is dropped first. Big battles spawn arrow volleys, so this is 160. */



function inBounds(x: number, y: number): boolean {
  return x >= 0 && y >= 0 && x < MAP_SIZE && y < MAP_SIZE;
}


/** Options for a new world (see the WorldState constructor). */

/** Gold a lot's Reroll / Pick Architecture costs (free with Infinite Mana). */


/** Build tools that never remove what stands on a tile: paint on the ground, orders, or work below and above it. */

/** Drag tools that only build where the drag starts and ends. */
import type { WorldState } from '../engine.ts';

export type PlacementValidationHost = WorldContext & Pick<
  WorldState,
  'tiles' | 'chosenCivId' | 'infiniteMana' | 'activeRoadStyle' | 'activeCanalStyle' | 'activePlazaStyle' | 'activeDecreeRotation' | 'climate' | 'mapPreset' | 'deityAspect' | 'getChosenCiv' | 'destroyStructureAt'
> & {
  canOverwriteCellWithDecree: (cell: Tile, chosenId: number, st?: StructureType) => boolean;
  canRelaxFootprint: (st: StructureType, ox: number, oy: number) => boolean;
  clearCellForOverwrite: (x: number, y: number, actorCiv?: Civilization) => { preservedPipe: boolean; preservedSubway: boolean; preservedSubwayStation: boolean; preservedElevatedDeck: Tile["elevatedDeck"] };
  eraAllows: (st: StructureType) => boolean;
  footprintCellsFit: (ox: number, oy: number, mw: number, mh: number, st: StructureType, base: Tile, overWater: boolean, civId: number, relaxed: boolean) => boolean;
  footprintUnderViaduct: (ox: number, oy: number, mw: number, mh: number, st?: StructureType) => boolean;
  isUniqueLandmarkAlreadyBuilt: (civId: number, st: StructureType) => boolean;
  placementVeto: (st: StructureType, x: number, y: number, w?: number, h?: number) => string | null;
  roadMaxLevel: () => number;
  viaductInTheWay: (t: Tile, st: StructureType) => boolean;
};

export interface RelocateIgnoreContext {
  origin: Coord;
  w: number;
  h: number;
  structure: StructureType;
}

function inIgnoreBox(x: number, y: number, ignore?: RelocateIgnoreContext): boolean {
  if (!ignore) return false;
  return (
    x >= ignore.origin.x &&
    x < ignore.origin.x + ignore.w &&
    y >= ignore.origin.y &&
    y < ignore.origin.y + ignore.h
  );
}

/**
 * Shallow copy of a tile inside `ignore` with the moving building treated as absent.
 * Terrain, elevation, deposits, pipes, subway tunnel, district, and overhead decks stay intact.
 */
function maskTileForIgnore(cell: Tile, ignore: RelocateIgnoreContext): Tile {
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

/** Creates a read-only tile grid view masking only rows touched by `ignore`. */
function createMaskedTiles(tiles: Tile[][], ignore: RelocateIgnoreContext): Tile[][] {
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
      row[x] = maskTileForIgnore(srcRow[x], ignore);
    }
    copy[y] = row;
  }
  return copy;
}

export function isUniqueLandmarkAlreadyBuiltInWorld(
  host: PlacementValidationHost,
  civId: number,
  st: StructureType,
  ignore?: RelocateIgnoreContext
): boolean {
    if (
      st !== 'mayors_manor' &&
      st !== 'mayors_statue' &&
      st !== 'grand_central' &&
      st !== 'stock_exchange' &&
      st !== 'spaceport' &&
      st !== 'wonder' &&
      !isUniqueMegaFactory(st)
    ) {
      return false;
    }
    if (ignore && st === ignore.structure) return false;
    for (let y = 0; y < MAP_SIZE; y++) {
      for (let x = 0; x < MAP_SIZE; x++) {
        if (inIgnoreBox(x, y, ignore)) continue;
        const cell = host.tiles[y][x];
        if (cell.ownerCivId === civId && cell.structure === st && isMultiTilePrimary(cell)) {
          return true;
        }
      }
    }
    return false;
  }

export function canOverwriteCellWithDecreeInWorld(host: PlacementValidationHost, cell: Tile, chosenId: number, st?: StructureType): boolean {
    return canBuildOver(host.tiles, cell, chosenId, st); // shared with the advice the supply panel gives
  }

export function clearCellForOverwriteInWorld(
  host: PlacementValidationHost,
    x: number,
    y: number,
    actorCiv?: Civilization
  ): {
    preservedPipe: boolean;
    preservedSubway: boolean;
    preservedSubwayStation: boolean;
    preservedElevatedDeck: Tile['elevatedDeck'];
  } {
    const t = host.tiles[y]?.[x];
    if (!t) {
      return {
        preservedPipe: false,
        preservedSubway: false,
        preservedSubwayStation: false,
        preservedElevatedDeck: undefined,
      };
    }
    destroyUnexploredRuin(host, actorCiv ?? host.getChosenCiv(), t); // building over it loses the relic
    const preservedPipe = Boolean(t.waterPipe || t.structure === 'aqueduct');
    const preservedSubwayStation = Boolean(t.hasSubwayStation);
    const preservedSubway = Boolean(t.subwayTunnel || preservedSubwayStation);
    const preservedElevatedDeck: Tile['elevatedDeck'] =
      t.elevatedDeck &&
      t.structure !== 'highway_ramp' &&
      t.structure !== 'highway_interchange' &&
      !(t.elevatedDeck.kind === 'el_rail' && t.elevatedDeck.isRamp && t.elevatedDeck.rampOrigin === 'ground')
        ? {
            ...t.elevatedDeck,
            partnerOffset: t.elevatedDeck.partnerOffset ? { ...t.elevatedDeck.partnerOffset } : undefined,
          }
        : undefined;
    if (t.structure !== 'none') {
      host.destroyStructureAt(x, y, false, false);
    }
    t.hasEncampment = undefined;
    clearCemeteryRecords(t);
    t.waterPipe = preservedPipe || undefined;
    t.subwayTunnel = preservedSubway || undefined;
    return { preservedPipe, preservedSubway, preservedSubwayStation, preservedElevatedDeck };
  }

export function clearCellForStampInWorld(host: PlacementValidationHost, x: number, y: number): void {
    host.clearCellForOverwrite(x, y);
  }

export function resolveDefaultBridgeKindInWorld(
  host: PlacementValidationHost,
    roadStyle: RoadStyle,
    era: EraId,
    deepWater: boolean,
    preferred?: BridgeKind
  ): BridgeKind {
    const canUse = (k: BridgeKind): boolean =>
      k !== 'drawbridge' &&
      bridgeKindProblem(
        k,
        { spanLen: 1, waterDepth: deepWater ? 'deep' : 'shallow' },
        { era, infiniteMana: host.infiniteMana, isRail: false }
      ) === null;
    if (roadStyle === 'highway' || roadStyle === 'highway_elevated') {
      if (canUse('suspension')) return 'suspension';
      if (canUse('steel_truss')) return 'steel_truss';
    } else if (roadStyle === 'bus_tram' || roadStyle === 'avenue_4lane') {
      if (canUse('steel_truss')) return 'steel_truss';
    } else if (roadStyle === 'dirt' && !deepWater) {
      if (preferred && preferred !== 'stone_arch' && canUse(preferred)) return preferred;
      return 'wooden_trestle';
    }
    if (preferred && canUse(preferred)) return preferred;
    if (deepWater) {
      return host.infiniteMana || era >= 3 ? 'suspension' : 'steel_truss';
    }
    if (canUse('stone_arch')) return 'stone_arch';
    return 'wooden_trestle';
  }

  /**
   * [feat-living-waterfronts] Plain-language refusal from the nature-reserve and waterfront rules (sim/natureReserve.ts,
   * sim/waterfront.ts), or null when the site is fine. `(x, y)` is the footprint origin and `w` x `h` its size.
   */
export function placementVetoInWorld(host: PlacementValidationHost, st: StructureType, x: number, y: number, w = 1, h = 1): string | null {
    return (
      // The climate is passed in, so reefs count from the first click (before any city pass has recorded it).
      reservePlacementVeto(st, x, y, host.tiles, w, h, reefClimateOf(host.climate, host.mapPreset)) ??
      waterfrontPlacementVeto(st, x, y, host.tiles, w, h) ??
      serviceExtensionPlacementVeto(host.tiles, x, y, w, h, st, host.getChosenCiv().id)
    );
  }

  /** A dome / tower that may use the relaxed (sloping, tree-keeping) footprint rule: a setpiece is near the site. */
export function canRelaxFootprintInWorld(host: PlacementValidationHost, st: StructureType, ox: number, oy: number): boolean {
    return (st === 'botanical_dome' || st === 'observation_tower') && reserveRelaxesTerrain(st, ox, oy, host.tiles, reefClimateOf(host.climate, host.mapPreset));
  }

  /**
   * True when a dome / tower at this footprint is placed by the relaxed rule: it fails the normal flat-site test but
   * passes the relaxed one. Used to keep the trees and resource nodes under it.
   */
export function placedByRelaxedFootprintInWorld(host: PlacementValidationHost, ox: number, oy: number, mw: number, mh: number, st: StructureType): boolean {
    if (!host.canRelaxFootprint(st, ox, oy)) return false;
    const base = host.tiles[oy]?.[ox];
    if (!base) return false;
    const civId = host.getChosenCiv().id;
    return (
      !host.footprintCellsFit(ox, oy, mw, mh, st, base, false, civId, false) &&
      host.footprintCellsFit(ox, oy, mw, mh, st, base, false, civId, true)
    );
  }

  /** Per-cell footprint test shared by the normal and the relaxed placement rule. */
export function footprintCellsFitInWorld(
  host: PlacementValidationHost,
    ox: number,
    oy: number,
    mw: number,
    mh: number,
    st: StructureType,
    base: Tile,
    overWater: boolean,
    civId: number,
    relaxed: boolean,
    ignore?: RelocateIgnoreContext
  ): boolean {
    const maskedTiles = ignore ? createMaskedTiles(host.tiles, ignore) : null;
    for (let dy = 0; dy < mh; dy++) {
      for (let dx = 0; dx < mw; dx++) {
        const nx = ox + dx;
        const ny = oy + dy;
        if (!inBounds(nx, ny)) return false;
        const cell = host.tiles[ny][nx];
        const selfCell = inIgnoreBox(nx, ny, ignore);
        if (!selfCell) {
          if (airportPieceOverlap(st, cell.structure)) return false; // [review-fix]
          if (seaportPieceOverlap(st, cell.structure)) return false;
          if (serviceExtensionOverlap(maskedTiles ?? host.tiles, nx, ny, 1, 1, st)) return false;
        }
        if (overWater) {
          // shallow open water (own replaceable structures allowed by canOverwriteCellWithDecree) or flat shore land
          const shallow = cell.elevation === 0 && cell.terrain === 'water';
          if (!shallow && cell.elevation !== 1) return false;
        } else if (st === 'hydro_dam') {
          // [feat-hydro-dam] upland valley/slope dam: elevation 1..3, dry land, max 1 elevation step across footprint
          if (
            cell.elevation <= 0 ||
            cell.elevation >= 4 ||
            Math.abs(cell.elevation - base.elevation) > 1 ||
            cell.terrain === 'water' ||
            cell.terrain === 'deep_water'
          ) {
            return false;
          }
        } else if (relaxed) {
          // up to one step of slope, dry land only, nothing built (trees and resource nodes are fine)
          if (cell.elevation <= 0 || Math.abs(cell.elevation - base.elevation) > 1) return false;
          if ((!selfCell && cell.structure !== 'none') || cell.terrain === 'water' || cell.terrain === 'deep_water') return false;
        } else if (cell.elevation !== base.elevation) {
          return false;
        }
        const effectiveCell = selfCell ? maskedTiles![ny][nx] : cell;
        const overwritable = selfCell
          ? canBuildOver(maskedTiles!, effectiveCell, civId, st)
          : host.canOverwriteCellWithDecree(cell, civId);
        if (
          cell.terrain === 'lava' ||
          !overwritable ||
          (!EL_RAIL_INLINE_STOPS.has(st)
            ? isElevatedDeckOverhead(effectiveCell, host.tiles)
            : effectiveCell.elevatedDeck?.kind === 'highway' ||
              (isElevatedDeckOverhead(effectiveCell, host.tiles) && effectiveCell.structure !== 'none' && effectiveCell.structure !== 'rail_track'))
        ) {
          return false;
        }
      }
    }
    return true;
  }

export function canPlaceMultiTileAtInWorld(
  host: PlacementValidationHost,
    ox: number,
    oy: number,
    mw: number,
    mh: number,
    st: StructureType,
    rot: 0 | 1 | 2 | 3 = host.activeDecreeRotation,
    ignore?: RelocateIgnoreContext
  ): boolean {
    const fixedDims = getFixedMultiTileDims(st, rot);
    const isInterchange = st === 'highway_interchange' && ((mw === 3 && mh === 3) || (mw === 4 && mh === 4));
    const isGrandCentralHall = st === 'grand_central_hall' && ((mw === 3 && mh === 3) || (mw === 4 && mh === 4));
    if (st === 'none' || (!fixedDims && !isInterchange && !isGrandCentralHall && !canMergeMultiTileBuilding(st))) return false;
    if (fixedDims && !isGrandCentralHall && !isMultiTile2x1Base(st) && (mw !== fixedDims.w || mh !== fixedDims.h)) return false;
    if (isMultiTile2x1Base(st) && (mw < 1 || mh < 1 || mw > 4 || mh > 4 || mw * mh < 2)) return false;
    if (isMultiTile2x2(st) && (mw < 2 || mh < 2 || mw > 4 || mh > 4)) return false;
    if (st === 'landfill' && (mw < 1 || mh < 1 || mw > LANDFILL_MAX_LOT_DIM || mh > LANDFILL_MAX_LOT_DIM)) return false;
    const chosen = host.getChosenCiv();
    const maskedTiles = ignore ? createMaskedTiles(host.tiles, ignore) : null;
    if (!isStructureUnlockedForCiv(host, chosen, st)) return false;
    if (!getLandmarkUnlockStatus(host, chosen, st).unlocked) return false;
    const cleanTechCtx = maskedTiles
      ? ({ tiles: maskedTiles, chosenCivId: host.chosenCivId, civs: host.civs } as WorldContext)
      : host;
    if (!canPlaceCleanTech(cleanTechCtx, st, ox, oy).ok) return false;
    if (isMegaWonder(st)) {
      const mwGate = getMegaWonderUnlockStatus(
        host,
        chosen,
        st,
        chosen.deityAspect ?? host.deityAspect ?? null
      );
      if (!mwGate.unlocked) return false;
    }
    const alreadyBuilt = ignore
      ? isUniqueLandmarkAlreadyBuiltInWorld(host, chosen.id, st, ignore)
      : host.isUniqueLandmarkAlreadyBuilt(chosen.id, st);
    if (alreadyBuilt) return false;
    if (st === 'wonder' && chosen.wonderBuilt && !(ignore && ignore.structure === 'wonder')) return false;
    const base = host.tiles[oy]?.[ox];
    // [feat-living-waterfronts] arcade piers and marina berths may stand partly over shallow water
    const overWater = st === 'arcade_pier' || st === 'marina_berth';
    // [clean-tech] an offshore wind farm stands on open water (elevation 0); canPlaceCleanTech checks the whole footprint
    // [feat-hydro-dam] an upland hydroelectric dam stands on dry upland valleys/slopes (elevation 1..3)
    const highlandOk =
      st === 'ski_resort' ||
      st === 'thermal_spa' ||
      st === 'hilltop_observatory' ||
      st === 'hydro_dam' ||
      st === 'cell_tower' ||
      st === 'early_warning_radar';
    if (
      !base ||
      (st === 'offshore_wind'
        ? base.elevation !== 0
        : base.elevation >= (highlandOk ? 4 : 3) || (base.elevation <= 0 && !overWater))
    ) {
      return false;
    }
    if (st === 'hydro_dam' && !canPlaceHydroDamAt(maskedTiles ?? host.tiles, ox, oy, mw, mh, rot).ok) return false;
    if (st === 'ore_extractor' && !isValidOreExtractorSite(maskedTiles ?? host.tiles, ox, oy, mw, mh)) return false;
    if (
      (st === 'cargo_seaport' ||
        st === 'cruise_terminal' ||
        st === 'ferry_transit_hub' ||
        st === 'cargo_quay' ||
        st === 'cruise_pier') &&
      base.elevation !== 1
    ) {
      return false;
    }

    // Normal footprint rule first (flat ground, own buildings may be replaced). Only when that fails does a dome or
    // tower beside a natural setpiece get the relaxed rule (gentle slope, keeps trees and resources, never clears a
    // building), so a flat site behaves exactly as it did before the setpiece rule existed.
    const normalFits = ignore
      ? footprintCellsFitInWorld(host, ox, oy, mw, mh, st, base, overWater, chosen.id, false, ignore)
      : host.footprintCellsFit(ox, oy, mw, mh, st, base, overWater, chosen.id, false);
    if (!normalFits) {
      const canRelax = ignore
        ? (st === 'botanical_dome' || st === 'observation_tower') &&
          reserveRelaxesTerrain(st, ox, oy, maskedTiles!, reefClimateOf(host.climate, host.mapPreset))
        : host.canRelaxFootprint(st, ox, oy);
      if (!canRelax) return false;
      const relaxedFits = ignore
        ? footprintCellsFitInWorld(host, ox, oy, mw, mh, st, base, overWater, chosen.id, true, ignore)
        : host.footprintCellsFit(ox, oy, mw, mh, st, base, overWater, chosen.id, true);
      if (!relaxedFits) return false;
    }

    const veto = ignore
      ? (reservePlacementVeto(st, ox, oy, maskedTiles!, mw, mh, reefClimateOf(host.climate, host.mapPreset)) ??
          waterfrontPlacementVeto(st, ox, oy, maskedTiles!, mw, mh) ??
          serviceExtensionPlacementVeto(maskedTiles!, ox, oy, mw, mh, st, chosen.id))
      : host.placementVeto(st, ox, oy, mw, mh);
    if (veto !== null) return false; // [feat-living-waterfronts]
    if (needsWaterIntake(st) && !touchesIntakeWater(maskedTiles ?? host.tiles, ox, oy, mw, mh)) return false;
    const needsCoast =
      st === 'cargo_seaport' ||
      st === 'cruise_terminal' ||
      st === 'ferry_transit_hub' ||
      st === 'cargo_quay' ||
      st === 'cruise_pier' ||
      (isMegaWonder(st) && Boolean(MEGA_WONDER_DEFS[st].coastal));
    if (needsCoast) {
      let touchesNavWater = false;
      for (let dy = 0; dy < mh && !touchesNavWater; dy++) {
        for (let dx = 0; dx < mw && !touchesNavWater; dx++) {
          for (const [odx, ody] of [
            [1, 0],
            [-1, 0],
            [0, 1],
            [0, -1],
          ] as const) {
            const nx = ox + dx + odx;
            const ny = oy + dy + ody;
            if (nx >= ox && nx < ox + mw && ny >= oy && ny < oy + mh) continue;
            if (inBounds(nx, ny) && isNavigableWater(host.tiles[ny][nx])) {
              touchesNavWater = true;
              break;
            }
          }
        }
      }
      if (!touchesNavWater) return false;
    }
    return true;
  }

  /** Highest level a road drag in the active style can widen to: 4 for streets/avenues/transit lanes, 3 for expressways (Lv 4 via Inspector). */
export function roadMaxLevelInWorld(host: PlacementValidationHost): number {
    return host.activeRoadStyle === 'highway'
      ? Math.min(3, ROAD_STYLE_DEFS.highway.defaultLevel)
      : MAX_UPGRADE_LEVEL;
  }

  /** A street drawn straight across an expressway passes under it, so the expressway stays whole. */
export function passesUnderExpresswayInWorld(host: PlacementValidationHost, t: Tile, roadStyle: RoadStyle, prev: Coord | undefined, next: Coord | undefined): boolean {
    if (roadStyle === 'highway' || !prev || !next) return false;
    if (t.structure !== 'road' || getEffectiveRoadStyle(t) !== 'highway') return false;
    if (t.hasRailCrossing || t.tunnelTube || t.elevatedDeck || t.elevation >= 3) return false;
    const dx = t.x - prev.x;
    const dy = t.y - prev.y;
    if (next.x - t.x !== dx || next.y - t.y !== dy || Math.abs(dx) + Math.abs(dy) !== 1) return false;
    const expressway = (x: number, y: number): boolean => {
      const n = host.tiles[y]?.[x];
      return n?.structure === 'road' && getEffectiveRoadStyle(n) === 'highway';
    };
    return expressway(t.x + dy, t.y + dx) && expressway(t.x - dy, t.y - dx);
  }

  /** True when the chosen civ's age (or Inf. Mana) allows `st`. */
export function eraAllowsInWorld(host: PlacementValidationHost, st: StructureType): boolean {
    return isStructureUnlockedForCiv(host, host.getChosenCiv(), st);
  }

  /** True when any tile of the footprint has a raised deck over it. */
export function footprintUnderViaductInWorld(host: PlacementValidationHost, ox: number, oy: number, mw: number, mh: number, st?: StructureType): boolean {
    const inlineStop = st !== undefined && EL_RAIL_INLINE_STOPS.has(st);
    for (let dy = 0; dy < mh; dy++) {
      for (let dx = 0; dx < mw; dx++) {
        const cell = host.tiles[oy + dy]?.[ox + dx];
        if (!isElevatedDeckOverhead(cell, host.tiles)) continue;
        if (
          inlineStop &&
          cell.elevatedDeck?.kind !== 'highway' &&
          (cell.structure === 'none' || cell.structure === 'rail_track')
        ) {
          continue;
        }
        return true;
      }
    }
    return false;
  }

  /**
   * The Viaduct Station (`civ_viaduct_station`) goes on a straight, level el-rail deck tile of the player's line. What
   * is beneath stays: open ground, a street, a plaza or track all pass under it, as under the New York els.
   */
export function canPlaceViaductStationInWorld(host: PlacementValidationHost, t: Tile): boolean {
    const chosen = host.getChosenCiv();
    if (!host.eraAllows('train_station') || t.viaductHalt) return false;
    if (t.ownerCivId !== null && t.ownerCivId !== chosen.id) return false;
    const deck = t.elevatedDeck;
    if (!deck || deck.kind !== 'el_rail' || !isPlayerElRail(t, host.tiles)) return false;
    if (deck.isRamp || deck.curveGeom || deck.diagEdges) return false;
    return (
      t.structure === 'none' ||
      t.structure === 'road' ||
      t.structure === 'pedestrian_street' ||
      t.structure === 'rail_track'
    );
  }

  /** True when a raised deck stands in the way of putting `st` on `t` (anywhere on the footprint of a 2x2 building). */
export function viaductInTheWayInWorld(host: PlacementValidationHost, t: Tile, st: StructureType): boolean {
    if (st === 'none') return false;
    if (EL_RAIL_INLINE_STOPS.has(st)) {
      if (
        isElevatedDeckOverhead(t, host.tiles) &&
        (t.elevatedDeck?.kind === 'highway' || (t.structure !== 'none' && t.structure !== 'rail_track'))
      ) {
        return true;
      }
      return isMultiTile2x2(st) && host.footprintUnderViaduct(t.x, t.y, 2, 2, st);
    }
    return viaductBlocks(t, st, host.tiles) || (isMultiTile2x2(st) && host.footprintUnderViaduct(t.x, t.y, 2, 2));
  }

  /** Why a cemetery of the player's under these tiles stays where it is (deathcare.ts), or null. */
export function keptCemeteryReasonInWorld(host: PlacementValidationHost, coords: Coord[]): string | null {
    for (const c of coords) {
      const t = host.tiles[c.y]?.[c.x];
      const reason = t?.ownerCivId === host.chosenCivId ? cemeteryKeepReason(host.tiles, t) : null;
      if (reason) return reason;
    }
    return null;
  }

  /** True when every tile is bare ground under a raised deck, where nothing can be zoned (see canZoneTile). */
export function allUnderViaductInWorld(host: PlacementValidationHost, coords: Coord[]): boolean {
    return (
      coords.length > 0 &&
      coords.every((c) => {
        const t = host.tiles[c.y]?.[c.x];
        return Boolean(t && t.structure === 'none' && isElevatedDeckOverhead(t, host.tiles));
      })
    );
  }

export function canPlaceDecreeAtInWorld(
  host: PlacementValidationHost,
  t: Tile,
  st: StructureType,
  ignore?: RelocateIgnoreContext
): boolean {
    if (st === 'none' || t.terrain === 'lava') return false;
    if (st === 'coal_mine' && !isCoalSeam(t)) return false; // a Coal Mine stands on a seam and on nothing else
    if (st === 'oil_derrick' && !isOilField(t)) return false; // an Oil Derrick stands on an oil field and on nothing else
    const maskedTiles = ignore ? createMaskedTiles(host.tiles, ignore) : null;
    const selfCell = inIgnoreBox(t.x, t.y, ignore);
    const effectiveT = selfCell ? maskedTiles![t.y][t.x] : t;
    if (ignore) {
      const blockedByViaduct = EL_RAIL_INLINE_STOPS.has(st)
        ? isElevatedDeckOverhead(effectiveT, maskedTiles!) &&
          (effectiveT.elevatedDeck?.kind === 'highway' ||
            (effectiveT.structure !== 'none' && effectiveT.structure !== 'rail_track'))
        : viaductBlocks(effectiveT, st, maskedTiles!);
      if (blockedByViaduct) return false;
      if (isMultiTile2x2(st)) {
        const inlineStop = EL_RAIL_INLINE_STOPS.has(st);
        for (let dy = 0; dy < 2; dy++) {
          for (let dx = 0; dx < 2; dx++) {
            const c = maskedTiles![t.y + dy]?.[t.x + dx];
            if (!isElevatedDeckOverhead(c, maskedTiles!)) continue;
            if (
              inlineStop &&
              c.elevatedDeck?.kind !== 'highway' &&
              (c.structure === 'none' || c.structure === 'rail_track')
            ) {
              continue;
            }
            return false;
          }
        }
      }
    } else if (host.viaductInTheWay(t, st)) {
      return false;
    }
    const chosen = host.getChosenCiv();
    // Allow boring Mountain Tunnels for roads & rail tracks through elevation >= 3 ridges, plus mountain broadcast towers
    if (t.elevation >= 3 && st !== 'road' && st !== 'rail_track' && st !== 'broadcast_tower' && st !== 'cell_tower' && st !== 'early_warning_radar') return false;
    if (!isStructureUnlockedForCiv(host, chosen, st)) return false;
    if (!getLandmarkUnlockStatus(host, chosen, st).unlocked) return false;
    const alreadyBuilt = ignore
      ? isUniqueLandmarkAlreadyBuiltInWorld(host, chosen.id, st, ignore)
      : host.isUniqueLandmarkAlreadyBuilt(chosen.id, st);
    if (alreadyBuilt) return false;
    if (st === 'wonder' && chosen.wonderBuilt && !(ignore && ignore.structure === 'wonder')) return false;
    if ((st === 'road' || st === 'bridge') && !host.infiniteMana && ROAD_STYLE_DEFS[host.activeRoadStyle].minEra > chosen.era) {
      return false;
    }
    if (st === 'aqueduct') {
      if (effectiveT.ownerCivId !== null && effectiveT.ownerCivId !== chosen.id) return false;
      if (effectiveT.waterPipe || effectiveT.structure === 'aqueduct') return false;
      if (effectiveT.elevation === 0) {
        return effectiveT.structure === 'bridge' || effectiveT.structure === 'rail_bridge';
      }
      return true;
    }
    if (isMultiTile2x2(st)) {
      const baseElev = t.elevation;
      if (baseElev <= 0 || baseElev >= 3) return false;
      for (let dy = 0; dy <= 1; dy++) {
        for (let dx = 0; dx <= 1; dx++) {
          const nx = t.x + dx;
          const ny = t.y + dy;
          if (!inBounds(nx, ny)) return false;
          const cell = host.tiles[ny][nx];
          const isSelf = inIgnoreBox(nx, ny, ignore);
          if (!isSelf) {
            if (airportPieceOverlap(st, cell.structure)) return false; // [review-fix]
            if (seaportPieceOverlap(st, cell.structure)) return false;
            if (serviceExtensionOverlap(maskedTiles ?? host.tiles, nx, ny, 1, 1, st)) return false;
          }
          const cellOk = isSelf
            ? canBuildOver(maskedTiles!, maskedTiles![ny][nx], chosen.id, st)
            : host.canOverwriteCellWithDecree(cell, chosen.id);
          if (
            cell.terrain === 'lava' ||
            cell.elevation !== baseElev ||
            !cellOk
          ) {
            return false;
          }
        }
      }
      return true;
    }
    const cellOk = selfCell
      ? canBuildOver(maskedTiles!, effectiveT, chosen.id, st)
      : host.canOverwriteCellWithDecree(t, chosen.id, st);
    if (!cellOk) return false;
    if (!selfCell) {
      if (airportPieceOverlap(st, t.structure)) return false; // [review-fix] never delete a runway for a hangar
      if (seaportPieceOverlap(st, t.structure)) return false;
      if (serviceExtensionOverlap(maskedTiles ?? host.tiles, t.x, t.y, 1, 1, st)) return false;
    }
    const veto = ignore
      ? (reservePlacementVeto(st, t.x, t.y, maskedTiles!, 1, 1, reefClimateOf(host.climate, host.mapPreset)) ??
          waterfrontPlacementVeto(st, t.x, t.y, maskedTiles!, 1, 1) ??
          serviceExtensionPlacementVeto(maskedTiles!, t.x, t.y, 1, 1, st, chosen.id))
      : host.placementVeto(st, t.x, t.y, 1, 1);
    if (veto !== null) return false; // [feat-living-waterfronts]
    // A road, rail or bridge drag never tears down an expressway interchange it (or an earlier drag) built at a
    // junction. Demolish and clear tools do not go through here.
    if (
      effectiveT.elevatedDeck?.atGrade &&
      (st === 'road' || st === 'rail_track' || st === 'bridge' || st === 'rail_bridge' || st === 'drawbridge')
    ) {
      return false;
    }
    if (st === 'sea_fort') {
      if (effectiveT.structure === 'sea_fort') return false;
      if (t.elevation === 0 && t.terrain === 'water') {
        for (let dy = -2; dy <= 2; dy++) {
          for (let dx = -2; dx <= 2; dx++) {
            if (inBounds(t.x + dx, t.y + dy) && host.tiles[t.y + dy][t.x + dx].elevation >= 1) {
              return true;
            }
          }
        }
        return false;
      }
      if (t.elevation === 1) {
        return [
          [1, 0],
          [-1, 0],
          [0, 1],
          [0, -1],
        ].some(([dx, dy]) => inBounds(t.x + dx, t.y + dy) && host.tiles[t.y + dy][t.x + dx].elevation === 0);
      }
      return false;
    }
    if (st === 'bridge') {
      if (t.elevation !== 0) return false;
      if (t.structure === 'bridge') {
        return getEffectiveRoadStyle(t) !== host.activeRoadStyle;
      }
      return true;
    }
    if (st === 'rail_bridge') {
      if (t.elevation === 0) {
        return t.structure !== 'rail_bridge' && !(t.structure === 'bridge' && t.hasRailCrossing);
      }
      if (t.elevation >= 1 && t.elevation <= 2) {
        return t.structure !== 'rail_bridge';
      }
      return false;
    }
    if (st === 'drawbridge') {
      if (t.structure === 'drawbridge') return false;
      if (t.structure === 'canal') return true;
      return t.elevation === 0 && (t.terrain === 'water' || t.terrain === 'deep_water');
    }
    if (st === 'canal_footbridge') {
      if (t.structure === 'canal_footbridge') return (t.canalStyle ?? 'venetian') !== host.activeCanalStyle;
      if (t.structure === 'canal') return true;
      return t.elevation === 0 && t.terrain === 'water';
    }
    if (st === 'tsunami_buoy') {
      return t.elevation === 0 && (t.terrain === 'water' || t.terrain === 'deep_water') && effectiveT.structure === 'none';
    }
    if (st === 'flood_dam') {
      if (t.structure === 'flood_dam') return false;
      if (t.structure === 'canal') return true;
      if (t.elevation === 0 && (t.terrain === 'water' || t.terrain === 'deep_water')) {
        return true;
      }
      return (
        t.elevation === 1 &&
        [
          [1, 0],
          [-1, 0],
          [0, 1],
          [0, -1],
        ].some(([dx, dy]) => {
          const nt = inBounds(t.x + dx, t.y + dy) ? host.tiles[t.y + dy][t.x + dx] : undefined;
          return isCanalOrWaterEdge(nt) || nt?.structure === 'flood_dam';
        })
      );
    }
    if (st === 'seawall') {
      if (t.structure === 'seawall') return false;
      const nearWaterOrWall = [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
      ].some(([dx, dy]) => {
        const nt = inBounds(t.x + dx, t.y + dy) ? host.tiles[t.y + dy][t.x + dx] : undefined;
        return isCanalOrWaterEdge(nt) || nt?.structure === 'seawall';
      });
      if (t.elevation === 0 && t.terrain === 'water') {
        return nearWaterOrWall;
      }
      return t.elevation >= 1 && t.elevation <= 2 && nearWaterOrWall;
    }
    if (st === 'tidal_surge_barrier') {
      if (t.structure === 'tidal_surge_barrier') return false;
      const nearWaterOrBarrier = [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
      ].some(([dx, dy]) => {
        const nt = inBounds(t.x + dx, t.y + dy) ? host.tiles[t.y + dy][t.x + dx] : undefined;
        return isCanalOrWaterEdge(nt) || nt?.structure === 'seawall' || nt?.structure === 'tidal_surge_barrier';
      });
      if (t.elevation === 0 && t.terrain === 'water') {
        return nearWaterOrBarrier;
      }
      return t.elevation >= 1 && t.elevation <= 2 && nearWaterOrBarrier;
    }
    if (t.elevation === 0) return false;
    if (st === 'fishery_cannery') {
      return t.elevation >= 1 && t.elevation <= 2 && touchesIntakeWater(maskedTiles ?? host.tiles, t.x, t.y, 1, 1);
    }
    if (st === 'water_taxi_stop') {
      if (t.elevation < 1 || t.elevation > 2 || effectiveT.structure === 'water_taxi_stop') return false;
      return [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
      ].some(([dx, dy]) => inBounds(t.x + dx, t.y + dy) && isWaterTaxiNavigable(host.tiles[t.y + dy][t.x + dx]));
    }
    if (needsWaterIntake(st) && !getFixedMultiTileDims(st)) return touchesIntakeWater(maskedTiles ?? host.tiles, t.x, t.y, 1, 1);
    if (st === 'canal') {
      if (t.structure === 'canal') return (t.canalStyle ?? 'venetian') !== host.activeCanalStyle;
      return t.elevation >= 1 && t.elevation <= 2;
    }
    if (st === 'dock') {
      return [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
      ].some(([dx, dy]) => inBounds(t.x + dx, t.y + dy) && isNavigableWater(host.tiles[t.y + dy][t.x + dx]));
    }
    if (st === 'ferry_terminal') {
      if (t.elevation !== 1 || effectiveT.structure === 'ferry_terminal') return false;
      return [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
      ].some(([dx, dy]) => inBounds(t.x + dx, t.y + dy) && isNavigableWater(host.tiles[t.y + dy][t.x + dx]));
    }
    if (st === 'quay') {
      if (t.elevation !== 1 || effectiveT.structure === 'quay') return false;
      return [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
      ].some(([dx, dy]) => inBounds(t.x + dx, t.y + dy) && host.tiles[t.y + dy][t.x + dx].elevation === 0);
    }
    if (st === 'pedestrian_street') {
      if (t.structure === 'pedestrian_street') {
        return (t.plazaStyle ?? 'cobble_plaza') !== host.activePlazaStyle;
      }
      return true;
    }
    if (st === 'metro_station') {
      if (effectiveT.hasSubwayStation || effectiveT.structure === 'metro_station') return false;
      return true;
    }
    if (st === 'gate') {
      return effectiveT.structure !== 'gate';
    }
    if (st === 'town_hall') {
      for (let y = 0; y < MAP_SIZE; y++) {
        for (let x = 0; x < MAP_SIZE; x++) {
          if (inIgnoreBox(x, y, ignore)) continue;
          if (host.tiles[y][x].structure === 'town_hall' && Math.hypot(x - t.x, y - t.y) < 8) {
            return false;
          }
        }
      }
      return true;
    }
    if (st === 'airdock' && chosen.era < getToolMinEra('civ_airdock') && !host.infiniteMana) return false;
    if (st === 'rail_track') {
      if (t.tunnelTube && t.tunnelTube.kind !== 'rail') return false;
      if (t.structure === 'rail_track') return false;
      if (t.structure === 'canal' || t.structure === 'drawbridge') return false;
      if (t.structure === 'road' && t.hasRailCrossing) return false;
      return true;
    }
    if (st === 'road') {
      if (t.tunnelTube && t.tunnelTube.kind !== 'road') return false;
      if (t.structure === 'rail_bridge' && Boolean(t.underCanal)) return false;
      if (t.structure === 'road') {
        if (getEffectiveRoadStyle(t) !== host.activeRoadStyle) return true;
        if (t.level >= host.roadMaxLevel()) return false;
        if (t.level === 2 && chosen.era < 2 && !host.infiniteMana) return false;
        return true;
      }
      return true;
    }
    if (st === 'roundabout') {
      return t.structure !== 'roundabout' && t.elevation > 0 && t.elevation < 3;
    }
    if (st === 'toll_booth') {
      return t.structure !== 'toll_booth' && (t.elevation > 0 || t.structure === 'bridge');
    }
    if (st === 'highway_ramp') {
      // Never under a deck or on a waterfall: the ramp's own deck record would replace the lane above it or erase the setpiece
      return t.structure !== 'highway_ramp' && !t.hasWaterfall && t.elevation > 0 && t.elevation < 3 && !t.elevatedDeck;
    }
    if (st === 'lighthouse') {
      // Shore tiles only: the beacon has to see open water
      return [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
      ].some(([dx, dy]) => inBounds(t.x + dx, t.y + dy) && isNavigableWater(host.tiles[t.y + dy][t.x + dx]));
    }
    if (st === 'service_plaza') {
      // Highway services must touch an expressway, elevated highway deck, ramp or interchange
      let touchesHighway = false;
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          if ((dx || dy) && inBounds(t.x + dx, t.y + dy) && isHighwayTile(host.tiles[t.y + dy][t.x + dx])) touchesHighway = true;
        }
      }
      if (!touchesHighway) return false;
      // Spacing: income is shared between neighbouring plazas, so crowding them gains nothing
      for (let dy = -2; dy <= 2; dy++) {
        for (let dx = -2; dx <= 2; dx++) {
          const nx = t.x + dx;
          const ny = t.y + dy;
          if (inIgnoreBox(nx, ny, ignore)) continue;
          if ((dx || dy) && inBounds(nx, ny) && host.tiles[ny][nx].structure === 'service_plaza') return false;
        }
      }
      return true;
    }
    if (st === 'transit_portal') {
      return effectiveT.structure !== 'transit_portal' && t.elevation > 0 && t.elevation < 3;
    }
    return true;
  }

  /**
   * Each El-Hwy lane is one-way, so a ramp that meets one lane end-on needs a twin at the partner lane's end. Add
   * that site after each ramp the player clicks (it is checked and charged like any other ramp tile).
   */
