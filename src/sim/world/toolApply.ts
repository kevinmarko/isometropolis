/** Extracted WorldState.applyToolInner dispatch following the CorridorApplyHost pattern. */
import type { ToolApplyOutcome, WorldState } from '../engine.ts';
import { cloneCurveTileGeom } from './packedTiles.ts';
import {
  applyHydroImpoundment,
  canPlaceHydroDamAt,
  recomputeAllHydroReservoirs,
  resolveHydroDamRot,
} from '../hydro.ts';
import { corridorMakesOverpass } from './corridorApply.ts';
import { inferFootbridgeCrossingRot } from '../canalsAndFlood.ts';
import {
  finishLandfillClear,
  landfillFootprint,
  type LandfillFootprint,
} from '../utilities/waste.ts';
import {
  destroyUnexploredRuin,
  maybeDiscoverTunnelArtifact,
} from '../tourism.ts';
import {
  computeCityAttractiveness,
  computeEconomyBreakdown,
  recalculateTerritories,
} from '../civAi.ts';
import { initialConstructionProgress } from '../construction.ts';
import { getStructureTechNode, isStructureUnlockedForCiv } from '../techTree.ts';
import {
  connectSiteToRoadNetwork,
  evaluateCitySystems,
  propagateRoadConnectedIncremental,
  stampPlayerCleared,
  isTramStopTile,
  requiresRoadConnection,
} from '../citySystems.ts';
import {
  BRIDGE_KIND_DEFS,
  ERA_DEFS,
  LANDFILL_MAX_LOT_DIM,
  MEGA_WONDER_DEFS,
  MUSTER_ROLE_DEFS,
  ROAD_STYLE_DEFS,
  STRUCTURE_DEFS,
  THEME_PARK_STRUCTURES,
  TOOL_DEFS,
  getEffectiveRoadStyle,
  getFixedMultiTileDims,
  getLandmarkUnlockStatus,
  getStructureDensityTier,
  getStructureZoneCategory,
  ZONE_REDEVELOPABLE_STRUCTURES,
  isMegaWonder,
  isMultiModalHub,
  isMultiTile2x1Base,
  isMultiTile2x2,
  isRotatableBuildingTool,
  isSizableDecreeTool,
  isWaterPipeEra,
  isHsrDeck,
  eraWeight,
} from '../constants.ts';
import {
  bridgeKindProblem,
  stepToCardinalDir8,
  inferBridgeAxisDir,
} from '../roadPlanner.ts';
import { canPlaceCleanTech } from '../cleanTech/rules.ts';
import { hasSkybridgeAt, removeSkybridgesAt } from '../cleanTech/skybridge.ts';
import { isFishShoal } from '../fishing.ts';
import {
  convertToReuse,
  playerReuseCheck,
} from '../cleanTech/adaptiveReuse.ts';
import {
  getMegaWonderUnlockStatus,
  miracleFaithCost,
  miracleCooldownMessage,
  miracleCooldownTicks,
  miracleRechargeRemaining,
} from '../pantheon.ts';
import { getToolMinEra } from '../smartTools.ts';
import {
  isHighwayOverpass,
  chooseRampConnectDir,
} from '../highwayBuild.ts';
import { getActiveRelicModifiers } from '../warfare.ts';
import { ensureActiveDistrict } from '../districts.ts';
import {
  applyTerraformTool,
  castDivinePower,
} from '../elements.ts';
import {
  SCULPT_TOOL_KIND,
  applySculptBrush,
  isSculptTool,
  sculptFootprintKey,
} from '../terraformBrushes.ts';

import { paintBeach } from '../waterfront.ts';
import {
  isElRailRamp,
  syncElRailRamps,
  type ElRailRampSyncSource,
} from '../elRailRamps.ts';
import {
  EL_RAIL_INLINE_STOPS,
  VIADUCT_BLOCK_REASON,
  isElevatedDeckOverhead,
  isViaductOverhead,
} from '../elRailPlacement.ts';
import {
  resolveBuildingPlacementRot,
  usesAutoAlignmentRot,
} from '../stationAlignment.ts';
import {
  BridgeKind,
  CardinalDir8,
  Civilization,
  Coord,
  CorridorDragPlan,
  EraId,
  MAP_SIZE,
  RoadStyle,
  StructureType,
  Tile,
  ToolId,
  UnitRole,
  ToolApplyOptions,
  UndergroundClearMask,
  ZoneCategory,
  ZoneDensity,
  getRailCurveGeom,
} from '../../types.ts';

export interface ToolApplyHost {
  getSculptStroke: () => { key: string; centres: Coord[] } | null;
  allUnderViaduct: (coords: Coord[]) => boolean;
  applyAerialLine: (tool: 'civ_gondola_line' | 'civ_cable_car_line' | 'civ_funicular_line', coords: Coord[], chosen: Civilization) => ToolApplyOutcome;
  applyBikeLane: (coords: Coord[], chosen: Civilization) => ToolApplyOutcome;
  applyCorridorInner: (plan: CorridorDragPlan, chosen: Civilization, approveTunnel: boolean, bridgeKind?: BridgeKind, toolOverride?: ToolId, roadStyleOverride?: RoadStyle) => ToolApplyOutcome;
  applyElRail: (coords: Coord[], chosen: Civilization) => ToolApplyOutcome;
  applyExplicitTunnel: (tool: 'civ_road_tunnel' | 'civ_rail_tunnel', coords: Coord[], chosen: Civilization) => ToolApplyOutcome;
  applyHsr: (coords: Coord[], chosen: Civilization, corridorPlan?: CorridorDragPlan) => ToolApplyOutcome;
  applyParkCap: (coords: Coord[], chosen: Civilization) => ToolApplyOutcome;
  applySunkenHighway: (coords: Coord[], chosen: Civilization) => ToolApplyOutcome;
  canPlaceDecreeAt: (t: Tile, st: StructureType) => boolean;
  canPlaceMultiTileAt: (ox: number, oy: number, mw: number, mh: number, st: StructureType, rot?: 0 | 1 | 2 | 3) => boolean;
  canPlaceViaductStation: (t: Tile) => boolean;
  canRelaxFootprint: (st: StructureType, ox: number, oy: number) => boolean;
  canSkipTerritoryRecalc: (coords: ReadonlyArray<Coord>, chosenId: number, rTerr: number, lostLargerTerrRadius: boolean) => boolean;
  canZoneTile: (t: Tile, allowSingleReplace?: boolean) => boolean;
  clearCellForOverwrite: (x: number, y: number, actorCiv?: Civilization) => { preservedPipe: boolean; preservedSubway: boolean; preservedSubwayStation: boolean; preservedElevatedDeck: Tile['elevatedDeck'] };
  depositRefusal: (tool: ToolId, coords: Coord[]) => string | null;
  footprintUnderViaduct: (ox: number, oy: number, mw: number, mh: number, st?: StructureType) => boolean;
  getBoundingRect: (coords: Coord[]) => { ox: number; oy: number; mw: number; mh: number };
  getToolZoneCategory: (tool: ToolId) => ZoneCategory;
  isUniqueLandmarkAlreadyBuilt: (civId: number, st: StructureType) => boolean;
  keptCemeteryReason: (coords: Coord[]) => string | null;
  makeSmiteClearPredicate: (chosenId: number, undergroundOnly?: UndergroundClearMask) => (t: Tile | undefined) => boolean;
  passesUnderExpressway: (t: Tile, roadStyle: RoadStyle, prev: Coord | undefined, next: Coord | undefined) => boolean;
  placedByRelaxedFootprint: (ox: number, oy: number, mw: number, mh: number, st: StructureType) => boolean;
  placementVeto: (st: StructureType, x: number, y: number, w?: number, h?: number) => string | null;
  removePartnerLane: (c: Coord, lane: NonNullable<Tile['elevatedDeck']>, deckTaken: Map<Tile, boolean>, isClearable: (t: Tile) => boolean) => void;
  resolveDecreeStructure: (tool: ToolId, t: Tile) => StructureType;
  resolveDefaultBridgeKind: (roadStyle: RoadStyle, era: EraId, deepWater: boolean, preferred?: BridgeKind) => BridgeKind;
  resolveNextZoneDensity: (t: Tile, targetZone: Exclude<ZoneCategory, 'none'>, single: boolean) => ZoneDensity;
  roadMaxLevel: () => number;
  tidyTunnelsAfterClear: (hits: Array<{ x: number; y: number; groupId: number }>) => void;
  viaductInTheWay: (t: Tile, st: StructureType) => boolean;
  withTwinRamps: (coords: Coord[]) => Coord[];
}

function inBounds(x: number, y: number): boolean {
  return x >= 0 && y >= 0 && x < MAP_SIZE && y < MAP_SIZE;
}

function isBeachPaintTool(tool: ToolId): boolean {
  return tool === 'paint_beach';
}

export function applyToolInWorld(
  world: WorldState,
  host: ToolApplyHost,
  tool: ToolId,
  coords: Coord[],
  opts?: ToolApplyOptions
): ToolApplyOutcome {
  const def = TOOL_DEFS[tool];
  const center = coords[coords.length - 1];
  const chosen = world.getChosenCiv();

  if (tool === 'rally_banner') {
    const t = world.tiles[center.y]?.[center.x];
    if (!t || t.elevation === 0) {
      return { appliedCount: 0, faithSpent: 0, sound: 'click', reason: 'Plant the Rally Banner on dry land.' };
    }
    if (!world.spendFaith(def.faithCost)) {
      return { appliedCount: 0, faithSpent: 0, sound: 'click', reason: `Need ${def.faithCost} Faith for Rally Banner.` };
    }
    chosen.rallyPoint = { x: center.x, y: center.y };
    if (!chosen.militaryStance || chosen.militaryStance === 'guard') {
      chosen.militaryStance = 'rally';
    }
    world.spawnEffect({
      type: 'banner_pulse',
      x: center.x + 0.5,
      y: center.y + 0.5,
      timer: 1.0,
      maxTimer: 1.0,
      color: chosen.color,
      label: 'RALLY!',
    });
    world.addChronicle(`${chosen.name} forces rallying at (${center.x}, ${center.y})!`, 'info', center);
    return { appliedCount: 1, faithSpent: world.infiniteMana ? 0 : def.faithCost, sound: 'blessing' };
  }

  // [clean-tech] Adapt Old Building: the rules, the fee and the player-facing messages live in cleanTech/adaptiveReuse.ts
  if (tool === 'civ_adapt_reuse') {
    const check = playerReuseCheck(world, chosen, world.tiles[coords[0].y]?.[coords[0].x], world.activeReuseTarget);
    if (!check.ok) return { appliedCount: 0, faithSpent: 0, sound: 'click', reason: check.reason };
    if (!convertToReuse(world, check.origin, check.target)) {
      return { appliedCount: 0, faithSpent: 0, sound: 'click', reason: 'That building cannot be adapted right now.' };
    }
    if (!world.infiniteMana) chosen.gold -= check.fee;
    evaluateCitySystems(world);
    world.recalculatePopAndCap();
    return {
      appliedCount: 1,
      faithSpent: 0,
      sound: 'place',
      reason: `Adapted into ${STRUCTURE_DEFS[check.target].label}${world.infiniteMana ? '' : ` for ${check.fee} gold`}.`,
    };
  }

  if (tool === 'smite_clear') {
    const ugMask = opts?.undergroundOnly;
    let cleared = 0;
    const isClearable = host.makeSmiteClearPredicate(chosen.id, ugMask);
    const tunnelHits: Array<{ x: number; y: number; groupId: number }> = [];
    if (ugMask) {
      let subwayCleared = 0;
      let stationCleared = 0;
      let boreCleared = 0;
      let pipeCleared = 0;
      for (const c of coords) {
        const t = world.tiles[c.y]?.[c.x];
        if (!t || !isClearable(t)) continue;
        if (ugMask.subway && t.subwayTunnel) {
          t.subwayTunnel = false;
          t.subwayCurveGeom = undefined;
          t.subwayDiagEdges = undefined;
          t.subwayLevel = undefined;
          t.subwayStationRot = undefined;
          world.markTileDirty(c.x, c.y);
          subwayCleared++;
          cleared++;
          continue;
        }
        if (ugMask.subway && t.hasSubwayStation) {
          t.hasSubwayStation = false;
          t.subwayLevel = undefined;
          t.subwayStationRot = undefined;
          world.markTileDirty(c.x, c.y);
          stationCleared++;
          cleared++;
          continue;
        }
        if (ugMask.subway && t.structure === 'metro_station') {
          world.destroyStructureAt(c.x, c.y, false, { preserveCanal: true, refundSkybridges: true });
          stationCleared++;
          cleared++;
          continue;
        }
        if (ugMask.tunnels && (t.tunnelTube || t.isTunnel)) {
          if (t.tunnelTube) tunnelHits.push({ x: c.x, y: c.y, groupId: t.tunnelTube.groupId });
          t.tunnelTube = undefined;
          t.isTunnel = false;
          world.markTileDirty(c.x, c.y);
          boreCleared++;
          cleared++;
          continue;
        }
        if (ugMask.water && t.waterPipe) {
          t.waterPipe = false;
          world.markTileDirty(c.x, c.y);
          pipeCleared++;
          cleared++;
          continue;
        }
      }
      if (cleared > 0) {
        if (tunnelHits.length > 0) host.tidyTunnelsAfterClear(tunnelHits);
        evaluateCitySystems(world);
        world.recalculatePopAndCap();
        world.rebuildTradeRoutes();
        const parts: string[] = [];
        if (subwayCleared > 0) parts.push(`${subwayCleared} subway tunnel${subwayCleared === 1 ? '' : 's'}`);
        if (stationCleared > 0) parts.push(`${stationCleared} subway station${stationCleared === 1 ? '' : 's'}`);
        if (boreCleared > 0) parts.push(`${boreCleared} road/rail bore${boreCleared === 1 ? '' : 's'}`);
        if (pipeCleared > 0) parts.push(`${pipeCleared} water pipe${pipeCleared === 1 ? '' : 's'}`);
        return {
          appliedCount: cleared,
          faithSpent: 0,
          sound: 'bulldoze',
          reason: `Erased ${parts.join(', ')} (surface protected).`,
        };
      }
      const onlySubway = Boolean(ugMask.subway && !ugMask.water && !ugMask.tunnels);
      return {
        appliedCount: 0,
        faithSpent: 0,
        sound: 'click',
        reason: onlySubway
          ? 'No Subway Tunnel here (surface buildings protected).'
          : 'No visible underground infrastructure here (surface protected).',
      };
    }
    const landfillClears: LandfillFootprint[] = [];
    const viaductsRemoved: Tile[] = [];
    // Tiles whose raised deck world drag has already taken down, and whether each is in the cleared count yet. The
    // drag is done with them: a visit as the other highway lane must not go on to remove the ground underneath.
    const deckTaken = new Map<Tile, boolean>();
    for (const c of coords) {
      const t = world.tiles[c.y]?.[c.x];
      if (!t) continue;
      const counted = deckTaken.get(t);
      if (counted !== undefined) {
        if (!counted) cleared++;
        deckTaken.set(t, true);
        continue;
      }
      if (!isClearable(t)) continue;
      // Layered skybridge demolish: 1st click removes only the skybridge, refunds 50% gold, and frees both towers' slots
      if (hasSkybridgeAt(world, c.x, c.y)) {
        removeSkybridgesAt(world, c.x, c.y, { salvageRefund: true });
        cleared++;
        continue;
      }
      // Layered Big Dig demolish: 1st click removes only the park cap lid; 2nd click removes the sunken highway
      if (t.sunkenHighway && t.parkCapStyle) {
        t.parkCapStyle = undefined;
        world.markTileDirty(c.x, c.y);
        cleared++;
        continue;
      }
      // A viaduct (El-Rail or HSR) over a street, track, canal or other ground work is its own click: it comes down and everything
      // under it (pipe and tunnel included) stays. A ramp the game laid over ground track is not the viaduct: it
      // goes with the track below.
      if (t.structure !== 'none' && (isViaductOverhead(t, world.tiles) || isHsrDeck(t))) {
        t.elevatedDeck = undefined;
        t.viaductHalt = undefined;
        world.markTileDirty(c.x, c.y);
        viaductsRemoved.push(t);
        deckTaken.set(t, true);
        cleared++;
        continue;
      }
      // Likewise a highway deck over ground work: both lanes come down, whatever is under them stays
      if (isHighwayOverpass(t)) {
        const lane = t.elevatedDeck!;
        t.elevatedDeck = undefined;
        t.viaductHalt = undefined;
        t.hasSoundBarriers = undefined;
        world.markTileDirty(c.x, c.y);
        deckTaken.set(t, true);
        cleared++;
        host.removePartnerLane(c, lane, deckTaken, isClearable);
        continue;
      }
      if (t.tunnelTube) tunnelHits.push({ x: c.x, y: c.y, groupId: t.tunnelTube.groupId });
      const deck = t.elevatedDeck;
      const carriesPipe = t.structure === 'bridge' || t.structure === 'drawbridge';
      if (t.structure !== 'none' && t.structure !== 'aqueduct' && !carriesPipe && t.waterPipe) {
        // A buried pipe under a building or street is its own click (the structure stays); a bridge carries its
        // pipe, so it goes with the deck below.
        t.waterPipe = false;
        cleared++;
        continue;
      }
      if (t.structure !== 'none') {
        // One click removes the whole structure, including a subway station it carried.
        if (carriesPipe) t.waterPipe = false;
        destroyUnexploredRuin(world, chosen, t); // bulldozing it loses the relic
        const landfillFp = landfillFootprint(world.tiles, t);
        world.destroyStructureAt(c.x, c.y, false, { preserveCanal: true, refundSkybridges: true });
        if (landfillFp) landfillClears.push(landfillFp); // a full landfill becomes a park once the drag is done
        t.zone = 'none';
        t.zoneDensity = 1;
      } else if (t.elevatedDeck || t.tunnelTube || t.isTunnel) {
        t.elevatedDeck = undefined;
        t.viaductHalt = undefined;
        t.hasSoundBarriers = undefined;
        t.tunnelTube = undefined;
        t.isTunnel = false;
        world.markTileDirty(c.x, c.y);
      } else if (t.zone !== 'none') {
        t.zone = 'none';
        t.zoneDensity = 1;
        world.markTileDirty(c.x, c.y);
      } else if (t.terrain === 'forest') {
        t.terrain = 'grass';
        t.resourceNode = 'none';
        t.resourceAmount = 0;
        world.markTileDirty(c.x, c.y);
      } else if (t.waterPipe) {
        t.waterPipe = false;
      } else if (t.subwayTunnel) {
        t.subwayTunnel = false;
        t.subwayCurveGeom = undefined;
        t.subwayDiagEdges = undefined;
        t.subwayLevel = undefined;
        t.subwayStationRot = undefined;
      }
      cleared++;
      stampPlayerCleared(world, c.x, c.y);
      if (deck) host.removePartnerLane(c, deck, deckTaken, isClearable);
    }
    for (const fp of landfillClears) finishLandfillClear(world, fp);
    if (cleared > 0) {
      if (tunnelHits.length > 0) host.tidyTunnelsAfterClear(tunnelHits);
      recalculateTerritories(world);
      evaluateCitySystems(world);
      world.recalculatePopAndCap();
      world.rebuildTradeRoutes();
      const outcome: ToolApplyOutcome = { appliedCount: cleared, faithSpent: 0, sound: 'bulldoze' };
      // The ramp fix-up may have just sloped the shortened line down onto the track that was under it: say so,
      // or the deck still standing on that tile reads as a click that did nothing.
      const ramped = viaductsRemoved.find((t) => isElRailRamp(t));
      if (ramped) {
        outcome.reason = `Elevated Rail viaduct removed at (${ramped.x}, ${ramped.y}). The line now ramps down onto the track there; demolish again to remove the track.`;
      }
      return outcome;
    }
    return { appliedCount: 0, faithSpent: 0, sound: 'click', reason: host.keptCemeteryReason(coords) ?? 'Nothing clearable selected.' };
  }

  if (tool === 'zone_dezone') {
    let cleared = 0;
    for (const c of coords) {
      const t = world.tiles[c.y]?.[c.x];
      if (!t || t.zone === 'none') continue;
      if (t.ownerCivId !== null && t.ownerCivId !== chosen.id && t.structure !== 'none') continue;
      t.zone = 'none';
      t.zoneDensity = 1;
      cleared++;
    }
    if (cleared > 0) {
      recalculateTerritories(world);
      return { appliedCount: cleared, faithSpent: 0, sound: 'bulldoze' };
    }
    return { appliedCount: 0, faithSpent: 0, sound: 'click', reason: 'No zoned lots selected to clear.' };
  }

  if (tool === 'paint_district') {
    const dist = ensureActiveDistrict(world, chosen);
    let painted = 0;
    for (const c of coords) {
      const t = world.tiles[c.y]?.[c.x];
      if (!t || t.elevation <= 0 || t.elevation >= 3) continue;
      if (t.ownerCivId !== null && t.ownerCivId !== chosen.id) continue;
      if (t.districtId !== dist.id) {
        t.districtId = dist.id;
        painted++;
      }
    }
    if (painted > 0) {
      evaluateCitySystems(world);
      return { appliedCount: painted, faithSpent: 0, sound: 'place' };
    }
    return { appliedCount: 0, faithSpent: 0, sound: 'click', reason: 'Brush over dry friendly tiles to paint a district.' };
  }

  if (tool === 'erase_district') {
    let cleared = 0;
    for (const c of coords) {
      const t = world.tiles[c.y]?.[c.x];
      if (!t || !t.districtId) continue;
      t.districtId = null;
      cleared++;
    }
    if (cleared > 0) {
      evaluateCitySystems(world);
      return { appliedCount: cleared, faithSpent: 0, sound: 'bulldoze' };
    }
    return { appliedCount: 0, faithSpent: 0, sound: 'click', reason: 'No district tiles brushed.' };
  }

  if (tool === 'zone_res' || tool === 'zone_com' || tool === 'zone_ind' || tool === 'zone_mixed') {
    const targetZone = host.getToolZoneCategory(tool);
    if (targetZone === 'none') {
      return { appliedCount: 0, faithSpent: 0, sound: 'click' };
    }
    const single = coords.length === 1;
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    for (const c of coords) {
      if (c.x < minX) minX = c.x;
      if (c.x > maxX) maxX = c.x;
      if (c.y < minY) minY = c.y;
      if (c.y > maxY) maxY = c.y;
    }
    const spanX = maxX - minX + 1;
    const spanY = maxY - minY + 1;
    // Only subdivide automatic grid streets if the player explicitly turns on Auto-Grid Roads!
    const subdivideStreets = world.autoZoneGridRoads && spanX >= 5 && spanY >= 5;

    let zoned = 0;
    let carvedRoads = 0;
    let firstCarvedRoad: Tile | null = null;
    let overwroteBuildingOrPad = false;
    const touchedCoords: Coord[] = [];
    const newlyCarvedKeys = new Set<number>();
    for (const c of coords) {
      const t = world.tiles[c.y]?.[c.x];
      if (!t) continue;
      if (subdivideStreets && t.structure === 'none' && t.elevation >= 1 && t.elevation <= 2 && t.terrain !== 'lava') {
        const laneX = c.x > minX && c.x < maxX && (c.x - minX) % 5 === 4;
        const laneY = c.y > minY && c.y < maxY && (c.y - minY) % 5 === 4;
        const parallelRoadX =
          laneX &&
          !laneY &&
          (world.tiles[c.y]?.[c.x - 1]?.structure === 'road' || world.tiles[c.y]?.[c.x + 1]?.structure === 'road');
        const parallelRoadY =
          laneY &&
          !laneX &&
          (world.tiles[c.y - 1]?.[c.x]?.structure === 'road' || world.tiles[c.y + 1]?.[c.x]?.structure === 'road');
        if ((laneX || laneY) && !parallelRoadX && !parallelRoadY) {
          t.ownerCivId = chosen.id;
          t.structure = 'road';
          t.roadStyle = 'cobble';
          t.structureEra = chosen.era;
          t.level = 1;
          t.maxHp = STRUCTURE_DEFS.road.maxHp;
          t.hp = STRUCTURE_DEFS.road.maxHp;
          t.buildProgress = 100;
          t.zone = 'none';
          t.zoneDensity = 1;
          if (!firstCarvedRoad) firstCarvedRoad = t;
          carvedRoads++;
          touchedCoords.push({ x: t.x, y: t.y });
          newlyCarvedKeys.add(t.y * MAP_SIZE + t.x);
          continue;
        }
      }
      if (!host.canZoneTile(t, single)) continue;
      const nextDensity = host.resolveNextZoneDensity(t, targetZone, single);
      if (t.zone === targetZone && t.zoneDensity === nextDensity) continue;
      if (t.structure !== 'none' && t.structure !== 'ruins') {
        overwroteBuildingOrPad = true;
      }
      if (t.structure === 'aqueduct' && isWaterPipeEra(chosen.era)) {
        t.waterPipe = true;
        t.structure = 'none';
        t.hp = 0;
        t.maxHp = 0;
      } else if (
        // Zoning paints a ruin lot and leaves the ruin standing: Fund Dig or Preserve stays the player's choice.
        t.structure !== 'none' &&
        t.structure !== 'ruins' &&
        (!ZONE_REDEVELOPABLE_STRUCTURES.has(t.structure) ||
          (single && t.zone === 'none' && getStructureZoneCategory(t.structure) === 'none'))
      ) {
        host.clearCellForOverwrite(t.x, t.y, chosen);
        if (t.terrain === 'forest') t.terrain = 'grass';
      }
      t.zone = targetZone;
      t.zoneDensity = nextDensity;
      if (t.ownerCivId === null || t.structure === 'none') {
        t.ownerCivId = chosen.id;
      }
      world.markTileDirty(t.x, t.y);
      touchedCoords.push({ x: t.x, y: t.y });
      zoned++;
    }
    if (zoned > 0 || carvedRoads > 0) {
      if (firstCarvedRoad) {
        const connected = connectSiteToRoadNetwork(world, chosen, firstCarvedRoad);
        for (const cc of connected) {
          touchedCoords.push(cc);
          newlyCarvedKeys.add(cc.y * MAP_SIZE + cc.x);
        }
      }
      if (!overwroteBuildingOrPad) {
        if (!host.canSkipTerritoryRecalc(touchedCoords, chosen.id, 2, false)) {
          recalculateTerritories(world);
        }
        syncElRailRamps(world as ElRailRampSyncSource);
        propagateRoadConnectedIncremental(world, touchedCoords, newlyCarvedKeys);
        world.pendingCitySystemsSync = true;
      } else {
        recalculateTerritories(world);
        evaluateCitySystems(world);
        world.recalculatePopAndCap();
        world.pendingCitySystemsSync = false;
      }
      return { appliedCount: zoned + carvedRoads, faithSpent: 0, sound: 'place' };
    }
    return {
      appliedCount: 0,
      faithSpent: 0,
      sound: 'click',
      reason: host.allUnderViaduct(coords)
        ? `${VIADUCT_BLOCK_REASON}.`
        : 'Select buildable dry land (avoiding mountains, water & roads/civic monuments).',
    };
  }

  // [feat-living-waterfronts] Paint Beach: sandy shore for gold per painted tile (sim/waterfront.ts `paintBeach`)
  if (isBeachPaintTool(tool)) {
    const perTile = world.infiniteMana ? 0 : def.goldCost;
    if (perTile > 0 && chosen.gold < perTile) {
      return { appliedCount: 0, faithSpent: 0, sound: 'click', reason: `Need ${perTile} gold per tile to paint a beach.` };
    }
    const packed = coords.map((c) => c.y * MAP_SIZE + c.x).sort((a, b) => a - b);
    const stroke = host.getSculptStroke();
    const centres = stroke && stroke.key === sculptFootprintKey(packed) ? stroke.centres : [center];
    let budget = perTile > 0 ? Math.floor(chosen.gold / perTile) : Number.POSITIVE_INFINITY;
    let painted = 0;
    let skipped = 0;
    let foreign = 0;
    let channel = 0;
    for (const c of centres) {
      if (budget <= 0) break;
      const res = paintBeach(world.tiles, c, world.sculptRadius, world.sculptStrength, budget, chosen.id);
      for (const p of res.touched) world.markTileDirty(p.x, p.y);
      painted += res.touched.length;
      skipped += res.skipped;
      foreign += res.foreign ?? 0;
      channel += res.channel ?? 0;
      budget -= res.touched.length;
    }
    if (painted > 0) {
      chosen.gold -= painted * perTile;
      recalculateTerritories(world);
      world.recalculatePopAndCap();
      return { appliedCount: painted, faithSpent: 0, sound: 'place' };
    }
    return {
      appliedCount: 0,
      faithSpent: 0,
      sound: 'click',
      reason:
        channel > 0
          ? 'Filling world water would cut a dock, port or marina berth off from the sea, so the beach brush leaves it open.'
          : foreign > 0
            ? 'This shore belongs to another civilization, so the beach brush leaves it alone.'
            : skipped > 0
              ? 'Buildings, roads and deep water are in the way here, and the beach brush leaves them alone.'
              : 'There is no shore to paint here: aim the brush where land meets shallow water.',
    };
  }
  // [/feat-living-waterfronts]

  // [feat-worldgen-terraform] Sculpt brushes: only the tiles they change are marked dirty (no whole-map redraw).
  if (isSculptTool(tool)) {
    if (!world.infiniteMana && world.faith < def.faithCost) {
      return { appliedCount: 0, faithSpent: 0, sound: 'click', reason: `Need ${def.faithCost} Faith for ${def.label}.` };
    }
    const packed = coords.map((c) => c.y * MAP_SIZE + c.x).sort((a, b) => a - b);
    const stroke = host.getSculptStroke();
    let centres = stroke && stroke.key === sculptFootprintKey(packed) ? stroke.centres : null;
    if (!centres) {
      // No matching preview (a script or test applied raw tiles): treat the tiles as one brush centred on their middle.
      let minX = MAP_SIZE;
      let maxX = 0;
      let minY = MAP_SIZE;
      let maxY = 0;
      for (const c of coords) {
        minX = Math.min(minX, c.x);
        maxX = Math.max(maxX, c.x);
        minY = Math.min(minY, c.y);
        maxY = Math.max(maxY, c.y);
      }
      centres = [{ x: Math.round((minX + maxX) / 2), y: Math.round((minY + maxY) / 2) }];
    }
    const res = applySculptBrush({ tiles: world.tiles }, SCULPT_TOOL_KIND[tool], centres, {
      radius: world.sculptRadius,
      strength: world.sculptStrength,
    });
    if (res.changed > 0) {
      for (const p of res.dirty) world.markTileDirty(p % MAP_SIZE, Math.floor(p / MAP_SIZE));
      world.spendFaith(def.faithCost);
      recalculateTerritories(world);
      world.recalculatePopAndCap();
      return { appliedCount: res.changed, faithSpent: world.infiniteMana ? 0 : def.faithCost, sound: 'place' };
    }
    return {
      appliedCount: 0,
      faithSpent: 0,
      sound: 'click',
      reason:
        res.skipped > 0
          ? 'Buildings and roads are in the way here, and the brush leaves them alone.'
          : 'The land here is already shaped that way.',
    };
  }
  // [/feat-worldgen-terraform]

  if (def.category === 'terraform') {
    if (!world.infiniteMana && world.faith < def.faithCost) {
      return { appliedCount: 0, faithSpent: 0, sound: 'click', reason: `Need ${def.faithCost} Faith for ${def.label}.` };
    }
    const { changed, kept } = applyTerraformTool(world, tool, coords);
    if (changed > 0) {
      world.spendFaith(def.faithCost);
      recomputeAllHydroReservoirs(world);
      world.markAllRenderDirty();
      recalculateTerritories(world);
      world.recalculatePopAndCap();
      if (kept) world.addChronicle(kept, 'warn');
      return { appliedCount: changed, faithSpent: world.infiniteMana ? 0 : def.faithCost, sound: 'place', reason: kept };
    }
    return { appliedCount: 0, faithSpent: 0, sound: 'click', reason: kept ?? 'Terrain is already at limit here.' };
  }

  if (def.category === 'blessing' || def.category === 'wrath') {
    const recharging = world.infiniteMana ? 0 : miracleRechargeRemaining(world.civs, tool, world.totalTicks);
    if (recharging > 0) {
      return { appliedCount: 0, faithSpent: 0, sound: 'click', reason: miracleCooldownMessage(tool, recharging) };
    }
    let cost = miracleFaithCost(chosen, tool);
    if (tool === 'summon_avatar') {
      const existingAvatar = world.units.find((u) => u.civId === chosen.id && u.role === 'avatar' && u.hp > 0);
      if (existingAvatar) cost = 0;
    }
    if (!world.infiniteMana && world.faith < cost) {
      return { appliedCount: 0, faithSpent: 0, sound: 'click', reason: `Need ${cost} Faith to cast ${def.label}.` };
    }
    const res = castDivinePower(world, tool, center);
    if (res.triggered) {
      world.spendFaith(cost);
      const wait = world.infiniteMana ? 0 : miracleCooldownTicks(tool);
      if (wait > 0) chosen.miracleReadyTick = { ...chosen.miracleReadyTick, [tool]: world.totalTicks + wait };
      recalculateTerritories(world);
      world.recalculatePopAndCap();
      return {
        appliedCount: 1,
        faithSpent: world.infiniteMana ? 0 : cost,
        sound: res.sound,
        reason: res.message,
      };
    }
    return { appliedCount: 0, faithSpent: 0, sound: 'click', reason: res.message };
  }

  // Chosen Civ City Decrees
  if (def.category === 'decree') {
    if (!chosen.isAlive) {
      return {
        appliedCount: 0,
        faithSpent: 0,
        sound: 'click',
        reason: `${chosen.name} has fallen! Use Spark Citizens to found a new camp.`,
      };
    }
    if (tool === 'civ_muster') {
      const t = world.tiles[center.y]?.[center.x];
      if (!t || t.terrain === 'lava' || t.elevation >= 3 || (t.ownerCivId !== null && t.ownerCivId !== chosen.id)) {
        return {
          appliedCount: 0,
          faithSpent: 0,
          sound: 'click',
          reason: 'Muster on open dry land, harbor dock, or water.',
        };
      }
      const mRole = world.activeMusterRole;
      const mDef = MUSTER_ROLE_DEFS[mRole];
      const gate = world.isMusterRoleUnlocked(chosen.id, mRole);
      if (!gate.unlocked) {
        return {
          appliedCount: 0,
          faithSpent: 0,
          sound: 'click',
          reason: gate.reason,
        };
      }

      const adjWater = [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
      ]
        .map(([dx, dy]) => (inBounds(center.x + dx, center.y + dy) ? world.tiles[center.y + dy][center.x + dx] : null))
        .find((wt) => wt && wt.elevation === 0 && wt.structure !== 'bridge');

      if (mRole === 'warship' && t.elevation > 0 && !adjWater) {
        return {
          appliedCount: 0,
          faithSpent: 0,
          sound: 'click',
          reason: 'Muster Warships on open water or a coastal Harbor Dock.',
        };
      }
      if (mRole !== 'auto' && mRole !== 'warship' && t.elevation === 0) {
        return {
          appliedCount: 0,
          faithSpent: 0,
          sound: 'click',
          reason: `Muster ${mDef.label} on dry land (or choose Warship / Auto for water).`,
        };
      }

      if (!world.infiniteMana) {
        if (chosen.population >= chosen.housingCap) {
          return {
            appliedCount: 0,
            faithSpent: 0,
            sound: 'click',
            reason: 'Build Houses, Barracks, Citadels, or Amphitheaters to expand Housing Cap first!',
          };
        }
        if (chosen.food < mDef.foodCost || chosen.gold < mDef.goldCost) {
          return {
            appliedCount: 0,
            faithSpent: 0,
            sound: 'click',
            reason: `${chosen.name} needs ${mDef.foodCost}🌾 and ${mDef.goldCost}🪙 to muster ${mDef.shortLabel}.`,
          };
        }
        chosen.food -= mDef.foodCost;
        chosen.gold -= mDef.goldCost;
      }

      const musterUnit = (role: UnitRole, sx: number, sy: number, hx: number, hy: number): void => {
        const eraBonus = eraWeight(chosen.era) - 1;
        const relicMods = getActiveRelicModifiers(world, chosen.id);
        const map: Partial<Record<UnitRole, { hp: number; atk: number }>> = {
          airship: { hp: 210 + eraBonus * 35, atk: 28 + eraBonus * 8 },
          warship: { hp: 190 + eraBonus * 35, atk: 26 + eraBonus * 8 },
          siege: { hp: 150 + eraBonus * 25, atk: 34 + eraBonus * 9 },
          mage: { hp: 90 + eraBonus * 15, atk: 22 + eraBonus * 7 },
          scholar: { hp: 75, atk: 5 },
          soldier: { hp: 115 + eraBonus * 20, atk: 16 + eraBonus * 5 },
          archer: { hp: 85 + eraBonus * 16, atk: 14 + eraBonus * 5 },
          ranger: { hp: 92 + eraBonus * 17, atk: 16 + eraBonus * 5 },
          sapper: { hp: 100 + eraBonus * 18, atk: 18 + eraBonus * 6 },
          cavalry: { hp: 135 + eraBonus * 24, atk: 20 + eraBonus * 6 },
          paladin: { hp: 175 + eraBonus * 30, atk: 24 + eraBonus * 7 },
        };
        const s = map[role] ?? { hp: 85, atk: 12 };
        world.spawnUnit({
          role,
          civId: chosen.id,
          x: sx,
          y: sy,
          tx: sx,
          ty: sy,
          state: 'idle',
          homeX: hx,
          homeY: hy,
          carryType: 'none',
          carryAmount: 0,
          hp: s.hp,
          maxHp: s.hp,
          attack: s.atk,
          cooldown: 0,
          era: chosen.era,
          animPhase: world.rng() * Math.PI * 2,
          stateTimer: 0.2,
          xp: relicMods.veteranMuster ? 45 : 0,
          inSupply: true,
          outOfSupplyTimer: 0,
        });
      };

      const nearHas = (st: StructureType): boolean => {
        for (let dy = -4; dy <= 4; dy++) {
          for (let dx = -4; dx <= 4; dx++) {
            const tx = center.x + dx;
            const ty = center.y + dy;
            if (!inBounds(tx, ty)) continue;
            const nt = world.tiles[ty][tx];
            if (nt.ownerCivId === chosen.id && nt.structure === st && nt.buildProgress >= 100) {
              return true;
            }
          }
        }
        return false;
      };

      let spawnedCount = 0;
      let label = 'MUSTERED!';
      if (mRole !== 'auto') {
        if (mRole === 'warship') {
          const wt = t.elevation === 0 ? t : adjWater!;
          musterUnit('warship', wt.x + 0.5, wt.y + 0.5, center.x, center.y);
          spawnedCount = 1;
          label = 'WARSHIP!';
        } else if (mRole === 'soldier') {
          musterUnit('soldier', center.x + 0.38, center.y + 0.48, center.x, center.y);
          spawnedCount = 1;
          if (world.infiniteMana || chosen.population + 1 < chosen.housingCap) {
            musterUnit('soldier', center.x + 0.68, center.y + 0.62, center.x, center.y);
            spawnedCount++;
          }
          label = spawnedCount > 1 ? 'INFANTRY SQUAD!' : 'INFANTRY!';
        } else if (mRole === 'archer') {
          musterUnit('archer', center.x + 0.38, center.y + 0.48, center.x, center.y);
          spawnedCount = 1;
          if (world.infiniteMana || chosen.population + 1 < chosen.housingCap) {
            musterUnit('archer', center.x + 0.68, center.y + 0.62, center.x, center.y);
            spawnedCount++;
          }
          label = spawnedCount > 1 ? 'ARCHER VOLLEY!' : 'ARCHER!';
        } else if (mRole === 'ranger') {
          musterUnit('ranger', center.x + 0.38, center.y + 0.48, center.x, center.y);
          spawnedCount = 1;
          if (world.infiniteMana || chosen.population + 1 < chosen.housingCap) {
            musterUnit('ranger', center.x + 0.68, center.y + 0.62, center.x, center.y);
            spawnedCount++;
          }
          label = spawnedCount > 1 ? 'RANGER SQUAD!' : 'RANGER!';
        } else if (mRole === 'sapper') {
          musterUnit('sapper', center.x + 0.38, center.y + 0.48, center.x, center.y);
          spawnedCount = 1;
          if (world.infiniteMana || chosen.population + 1 < chosen.housingCap) {
            musterUnit('sapper', center.x + 0.68, center.y + 0.62, center.x, center.y);
            spawnedCount++;
          }
          label = spawnedCount > 1 ? 'SAPPER CORPS!' : 'SAPPER!';
        } else if (mRole === 'cavalry') {
          musterUnit('cavalry', center.x + 0.5, center.y + 0.5, center.x, center.y);
          spawnedCount = 1;
          label = 'CAVALRY!';
        } else if (mRole === 'paladin') {
          musterUnit('paladin', center.x + 0.5, center.y + 0.5, center.x, center.y);
          spawnedCount = 1;
          label = 'PALADIN CHAMPION!';
        } else if (mRole === 'siege') {
          musterUnit('siege', center.x + 0.5, center.y + 0.5, center.x, center.y);
          spawnedCount = 1;
          label = 'SIEGE ENGINE!';
        } else if (mRole === 'mage') {
          musterUnit('mage', center.x + 0.5, center.y + 0.5, center.x, center.y);
          spawnedCount = 1;
          label = 'BATTLE MAGE!';
        }
      } else if (t.elevation === 0 || ((t.structure === 'dock' || t.structure === 'sea_fort') && adjWater)) {
        const wt = t.elevation === 0 ? t : adjWater!;
        musterUnit('warship', wt.x + 0.5, wt.y + 0.5, center.x, center.y);
        spawnedCount = 1;
        label = 'WARSHIP!';
      } else if (t.structure === 'airdock' || nearHas('airdock')) {
        musterUnit('airship', center.x + 0.5, center.y + 0.5, center.x, center.y);
        spawnedCount = 1;
        label = 'SKYSHIP!';
      } else if (nearHas('forge')) {
        musterUnit('siege', center.x + 0.5, center.y + 0.5, center.x, center.y);
        spawnedCount = 1;
        label = 'SIEGE ENGINE!';
      } else if (nearHas('mage_tower')) {
        musterUnit('mage', center.x + 0.5, center.y + 0.5, center.x, center.y);
        spawnedCount = 1;
        label = 'ARCANIST!';
      } else if (nearHas('academy')) {
        musterUnit('scholar', center.x + 0.4, center.y + 0.5, center.x, center.y);
        spawnedCount = 1;
        if (world.infiniteMana || chosen.population + 1 < chosen.housingCap) {
          musterUnit('archer', center.x + 0.7, center.y + 0.6, center.x, center.y);
          spawnedCount++;
        }
        label = spawnedCount > 1 ? 'SCHOLAR & ARCHER!' : 'SCHOLAR!';
      } else if (nearHas('barracks') || nearHas('citadel')) {
        musterUnit('soldier', center.x + 0.4, center.y + 0.5, center.x, center.y);
        spawnedCount = 1;
        if (world.infiniteMana || chosen.population + 1 < chosen.housingCap) {
          musterUnit('cavalry', center.x + 0.7, center.y + 0.6, center.x, center.y);
          spawnedCount++;
        }
        label = spawnedCount > 1 ? 'SOLDIER & CAVALRY!' : 'SOLDIER!';
      } else {
        musterUnit('archer', center.x + 0.4, center.y + 0.5, center.x, center.y);
        spawnedCount = 1;
        if (world.infiniteMana || chosen.population + 1 < chosen.housingCap) {
          musterUnit('cavalry', center.x + 0.7, center.y + 0.6, center.x, center.y);
          spawnedCount++;
        }
        label = spawnedCount > 1 ? 'ARCHER & CAVALRY!' : 'ARCHER!';
      }

      world.spawnEffect({
        type: 'banner_pulse',
        x: center.x + 0.5,
        y: center.y + 0.5,
        timer: 0.9,
        maxTimer: 0.9,
        color: chosen.color,
        label,
      });
      world.recalculatePopAndCap();
      world.addChronicle(`${chosen.name} mustered reinforcements (${label.toLowerCase()}) at (${center.x}, ${center.y})!`, 'good', center);
      return { appliedCount: spawnedCount, faithSpent: 0, sound: 'blessing' };
    }
    if (tool === 'civ_airdock' && chosen.era < getToolMinEra('civ_airdock') && !world.infiniteMana) {
      return {
        appliedCount: 0,
        faithSpent: 0,
        sound: 'click',
        reason: `Reach ${ERA_DEFS[3].name} (or enable Inf. Mana) to decree a Sky Harbor.`,
      };
    }
    if (tool === 'civ_wonder') {
      if (chosen.wonderBuilt || host.isUniqueLandmarkAlreadyBuilt(chosen.id, 'wonder')) {
        return {
          appliedCount: 0,
          faithSpent: 0,
          sound: 'click',
          reason: `${chosen.name} already built a Grand Wonder!`,
        };
      }
      if (chosen.era <= 1 && !world.infiniteMana) {
        return {
          appliedCount: 0,
          faithSpent: 0,
          sound: 'click',
          reason: `Reach ${ERA_DEFS[2].name} (or turn on Inf. Mana) to build a Grand Wonder.`,
        };
      }
      if (!world.infiniteMana && world.faith < def.faithCost) {
        return {
          appliedCount: 0,
          faithSpent: 0,
          sound: 'click',
          reason: `Need ${def.faithCost} Faith to decree a Grand Wonder.`,
        };
      }
    }

    if (
      tool === 'civ_manor' ||
      tool === 'civ_mayors_statue' ||
      tool === 'civ_grand_central' ||
      tool === 'civ_exchange' ||
      tool === 'civ_spaceport'
    ) {
      const lSt = host.resolveDecreeStructure(tool, world.tiles[center.y]?.[center.x] ?? world.tiles[0][0]);
      if (host.isUniqueLandmarkAlreadyBuilt(chosen.id, lSt)) {
        return {
          appliedCount: 0,
          faithSpent: 0,
          sound: 'click',
          reason: `${chosen.name} already built ${STRUCTURE_DEFS[lSt].label}!`,
        };
      }
      const gate = getLandmarkUnlockStatus(world, chosen, lSt);
      if (!gate.unlocked) {
        return {
          appliedCount: 0,
          faithSpent: 0,
          sound: 'click',
          reason: gate.reason,
        };
      }
    }

    if (tool === 'civ_subway') {
      if (!world.infiniteMana && chosen.era < getToolMinEra('civ_subway')) {
        return {
          appliedCount: 0,
          faithSpent: 0,
          sound: 'click',
          reason: `Reach ${ERA_DEFS[getToolMinEra('civ_subway')].name} (or enable Inf. Mana) to bore Subway Tunnels.`,
        };
      }
      let dug = 0;
      for (const c of coords) {
        const t = world.tiles[c.y]?.[c.x];
        if (!t || t.terrain === 'lava' || t.subwayTunnel) continue;
        if (t.ownerCivId !== null && t.ownerCivId !== chosen.id) continue;
        if (!world.infiniteMana) {
          if (chosen.wood < def.woodCost || chosen.stone < def.stoneCost || chosen.gold < def.goldCost) {
            if (dug === 0) {
              return {
                appliedCount: 0,
                faithSpent: 0,
                sound: 'click',
                reason: `${chosen.name} needs ${def.woodCost}🪵 ${def.stoneCost}🪨 ${def.goldCost}🪙 per Subway Tunnel segment.`,
              };
            }
            break;
          }
          chosen.wood -= def.woodCost;
          chosen.stone -= def.stoneCost;
          chosen.gold -= def.goldCost;
        }
        t.subwayTunnel = true;
        if (t.ownerCivId === null && t.elevation > 0) {
          t.ownerCivId = chosen.id;
        }
        maybeDiscoverTunnelArtifact(world, chosen, t, 'subway');
        dug++;
      }
      if (dug > 0) {
        evaluateCitySystems(world);
        return { appliedCount: dug, faithSpent: 0, sound: 'place' };
      }
      return {
        appliedCount: 0,
        faithSpent: 0,
        sound: 'click',
        reason: 'Subway Tunnel already bored here (or lava/rival blocked).',
      };
    }

    if (tool === 'civ_bus_stop' || tool === 'civ_tram_stop' || tool === 'civ_tour_bus_stop') {
      const stopKind: 'bus' | 'tram' | 'tour_bus' =
        tool === 'civ_tram_stop' ? 'tram' : tool === 'civ_tour_bus_stop' ? 'tour_bus' : 'bus';
      if (stopKind === 'tram' && !world.infiniteMana && chosen.era < getToolMinEra('civ_tram_stop')) {
        return { appliedCount: 0, faithSpent: 0, sound: 'click', reason: 'Streetcar / Tram Stops require Brass Age (Age II+).' };
      }
      if (stopKind === 'tour_bus' && !world.infiniteMana && chosen.era < Math.max(2, getToolMinEra('civ_tour_bus_stop'))) {
        return { appliedCount: 0, faithSpent: 0, sound: 'click', reason: 'Sightseeing Tour Bus Stops require Brass Age (Age II+).' };
      }
      let placedStops = 0;
      for (const c of coords) {
        const t = world.tiles[c.y]?.[c.x];
        if (!t) continue;
        if (stopKind === 'tram') {
          if (!isTramStopTile(t)) continue;
        } else if (t.structure !== 'road' && t.structure !== 'bridge' && t.structure !== 'roundabout') continue;
        if (t.manualStopKind === stopKind) continue;
        if (!world.infiniteMana) {
          if (chosen.wood < def.woodCost || chosen.stone < def.stoneCost || chosen.gold < def.goldCost) break;
          chosen.wood -= def.woodCost;
          chosen.stone -= def.stoneCost;
          chosen.gold -= def.goldCost;
        }
        t.manualStopKind = stopKind;
        if (stopKind === 'tour_bus') {
          t.hasTourBusStop = true;
        } else {
          t.hasBusStop = true;
        }
        world.markTileDirty(t.x, t.y);
        placedStops++;
      }
      if (placedStops > 0) {
        evaluateCitySystems(world);
        return { appliedCount: placedStops, faithSpent: 0, sound: 'place' };
      }
      return {
        appliedCount: 0,
        faithSpent: 0,
        sound: 'click',
        reason:
          stopKind === 'tram'
            ? 'Tram stops go on ground-level roads (not bridges, roundabouts or elevated decks).'
            : stopKind === 'tour_bus'
              ? 'Place Tour Bus stops directly onto a road, bridge, or roundabout.'
              : 'Place Bus/Tram stops directly onto a road or bridge.',
      };
    }

    if (tool === 'civ_el_rail') {
      return host.applyElRail(coords, chosen);
    }

    if (tool === 'civ_hsr') {
      return host.applyHsr(coords, chosen);
    }

    if (tool === 'civ_gondola_line' || tool === 'civ_cable_car_line' || tool === 'civ_funicular_line') {
      return host.applyAerialLine(tool, coords, chosen);
    }

    if (tool === 'civ_road_tunnel' || tool === 'civ_rail_tunnel') {
      return host.applyExplicitTunnel(tool, coords, chosen);
    }

    if (tool === 'civ_sunken_highway') {
      return host.applySunkenHighway(coords, chosen);
    }

    if (tool === 'civ_park_cap') {
      return host.applyParkCap(coords, chosen);
    }

    if (tool === 'civ_bike_lane') {
      return host.applyBikeLane(coords, chosen);
    }

    if (tool === 'civ_highway') {
      const hwyMinEra = getToolMinEra('civ_highway');
      if (!world.infiniteMana && chosen.era < hwyMinEra) {
        return {
          appliedCount: 0,
          faithSpent: 0,
          sound: 'click',
          reason: `Elevated Highway requires ${ERA_DEFS[hwyMinEra].name} (or enable Inf. Mana).`,
        };
      }
      const plan = world.planCorridor({
        tool: 'civ_highway',
        start: coords[0],
        end: coords[coords.length - 1],
      });
      return host.applyCorridorInner(plan, chosen, false);
    }

    if (tool === 'civ_aqueduct') {
      const stDef = STRUCTURE_DEFS.aqueduct;
      let placed = 0;
      for (const c of coords) {
        const t = world.tiles[c.y]?.[c.x];
        if (!t || !host.canPlaceDecreeAt(t, 'aqueduct')) continue;
        if (!world.infiniteMana) {
          if (chosen.wood < stDef.woodCost || chosen.stone < stDef.stoneCost || chosen.gold < stDef.goldCost) {
            if (placed === 0) {
              return {
                appliedCount: 0,
                faithSpent: 0,
                sound: 'click',
                reason: `${chosen.name} needs ${stDef.woodCost}🪵 ${stDef.stoneCost}🪨 ${stDef.goldCost}🪙 per Aqueduct / Water Pipe.`,
              };
            }
            break;
          }
          chosen.wood -= stDef.woodCost;
          chosen.stone -= stDef.stoneCost;
          chosen.gold -= stDef.goldCost;
        }
        t.waterPipe = true;
        if (t.ownerCivId === null && t.elevation > 0) {
          t.ownerCivId = chosen.id;
        }
        if (t.elevation > 0 && (t.structure === 'none' || t.structure === 'ruins')) {
          destroyUnexploredRuin(world, chosen, t);
          if (t.terrain === 'forest') {
            t.terrain = 'grass';
          }
          t.ownerCivId = chosen.id;
          t.structure = 'aqueduct';
          t.zone = 'none';
          t.zoneDensity = 1;
          t.structureEra = chosen.era;
          t.level = 1;
          t.maxHp = Math.round(stDef.maxHp * (1 + (eraWeight(chosen.era) - 1) * 0.35));
          t.hp = t.maxHp;
          t.buildProgress = 100;
          t.resourceNode = 'none';
          t.resourceAmount = 0;
          t.multiTileOrigin = null;
          t.multiTileSize = null;
          t.buildingRot = undefined;
        }
        placed++;
      }
      if (placed > 0) {
        recalculateTerritories(world);
        evaluateCitySystems(world);
        world.recalculatePopAndCap();
        return { appliedCount: placed, faithSpent: 0, sound: 'place' };
      }
      return {
        appliedCount: 0,
        faithSpent: 0,
        sound: 'click',
        reason: 'Aqueduct / Water Pipe already laid here (or lava/mountain/rival blocked).',
      };
    }

    const firstCoordTile = world.tiles[coords[0].y]?.[coords[0].x];
    const firstResolvedSt = firstCoordTile ? host.resolveDecreeStructure(tool, firstCoordTile) : 'none';
    const firstEffRot =
      firstCoordTile && firstResolvedSt !== 'none'
        ? world.getEffectiveDecreeRotation(firstResolvedSt, firstCoordTile.x, firstCoordTile.y, 1, 1)
        : world.activeDecreeRotation;
    const fixedToolDims = getFixedMultiTileDims(firstResolvedSt, firstEffRot);
    let effectiveCoords = coords;
    if (fixedToolDims && coords.length === 1) {
      effectiveCoords = [];
      for (let dy = 0; dy < fixedToolDims.h; dy++) {
        for (let dx = 0; dx < fixedToolDims.w; dx++) {
          if (inBounds(coords[0].x + dx, coords[0].y + dy)) {
            effectiveCoords.push({ x: coords[0].x + dx, y: coords[0].y + dy });
          }
        }
      }
    } else if (isMultiTile2x2(firstResolvedSt) && coords.length === 1) {
      effectiveCoords = [];
      for (let dy = 0; dy < 2; dy++) {
        for (let dx = 0; dx < 2; dx++) {
          if (inBounds(coords[0].x + dx, coords[0].y + dy)) {
            effectiveCoords.push({ x: coords[0].x + dx, y: coords[0].y + dy });
          }
        }
      }
    }

    if (
      tool === 'civ_interchange_t' ||
      tool === 'civ_interchange_clover' ||
      tool === 'civ_grand_central_3x3' ||
      tool === 'civ_grand_central_4x4' ||
      fixedToolDims !== null ||
      isMultiTile2x2(firstResolvedSt) ||
      (isSizableDecreeTool(tool) && effectiveCoords.length >= 2)
    ) {
      const interchangeSize = tool === 'civ_interchange_clover' ? 4 : tool === 'civ_interchange_t' ? 3 : null;
      const grandCentralSize =
        tool === 'civ_grand_central_4x4' ? 4 : tool === 'civ_grand_central_3x3' ? 3 : null;
      const fixedSquareOverride = interchangeSize ?? grandCentralSize;
      if (fixedSquareOverride && coords.length === 1) {
        effectiveCoords = [];
        for (let dy = 0; dy < fixedSquareOverride; dy++) {
          for (let dx = 0; dx < fixedSquareOverride; dx++) {
            if (inBounds(coords[0].x + dx, coords[0].y + dy)) {
              effectiveCoords.push({ x: coords[0].x + dx, y: coords[0].y + dy });
            }
          }
        }
      }
      const { ox, oy, mw, mh } = host.getBoundingRect(effectiveCoords);
      const origin = world.tiles[oy]?.[ox];
      let st = origin ? host.resolveDecreeStructure(tool, origin) : firstResolvedSt;
      if (tool === 'civ_market' && effectiveCoords.length >= 2) st = 'market';
      const stDef = STRUCTURE_DEFS[st];
      // A lot of the Mill / Mine decree never covers a coal seam, wherever in the lot it lies
      const lotDepositRefusal = host.depositRefusal(tool, effectiveCoords);
      if (lotDepositRefusal) return { appliedCount: 0, faithSpent: 0, sound: 'click', reason: lotDepositRefusal };
      if (!isStructureUnlockedForCiv(world, chosen, st)) {
        const rush = getStructureTechNode(st);
        const rushHint = rush && chosen.techTreeEnabled ? ` or rush "${rush.name}" in Civic Tech Tree` : '';
        return {
          appliedCount: 0,
          faithSpent: 0,
          sound: 'click',
          reason: `Reach ${ERA_DEFS[stDef.minEra].name}${rushHint} (or enable Inf. Mana) for ${stDef.label}.`,
        };
      }
      let affinityDiscount = 0;
      if (isMegaWonder(st)) {
        const mwGate = getMegaWonderUnlockStatus(
          world,
          chosen,
          st,
          chosen.deityAspect ?? world.deityAspect ?? null
        );
        if (!mwGate.unlocked) {
          return {
            appliedCount: 0,
            faithSpent: 0,
            sound: 'click',
            reason: mwGate.reason,
          };
        }
        affinityDiscount = mwGate.affinityDiscount;
      }
      const maxDim = st === 'landfill' ? LANDFILL_MAX_LOT_DIM : 4;
      const dimsValid =
        fixedSquareOverride !== null
          ? mw === fixedSquareOverride && mh === fixedSquareOverride
          : fixedToolDims !== null && !isMultiTile2x1Base(st)
            ? mw === fixedToolDims.w && mh === fixedToolDims.h
            : isMultiTile2x1Base(st)
              ? mw >= 1 && mh >= 1 && mw <= 4 && mh <= 4 && mw * mh >= 2
              : isMultiTile2x2(st)
                ? mw >= 2 && mh >= 2 && mw <= 4 && mh <= 4
                : mw >= 1 && mh >= 1 && mw <= maxDim && mh <= maxDim;
      if (host.isUniqueLandmarkAlreadyBuilt(chosen.id, st)) {
        return {
          appliedCount: 0,
          faithSpent: 0,
          sound: 'click',
          reason: `Your city already has a ${stDef.label}. Only one of each Unique Mega-Factory or Landmark can be built.`,
        };
      }
      if (
        !origin ||
        effectiveCoords.length !== mw * mh ||
        !dimsValid ||
        !host.canPlaceMultiTileAt(ox, oy, mw, mh, st, firstEffRot)
      ) {
        if (st === 'ore_extractor') {
          const oreOk = [0, 1].some((dy) =>
            [0, 1].some((dx) => {
              const t = world.tiles[oy + dy]?.[ox + dx];
              return t && (t.resourceNode === 'gold_ore' || t.resourceNode === 'stone' || t.elevation >= 2);
            })
          );
          if (!oreOk) {
            return {
              appliedCount: 0,
              faithSpent: 0,
              sound: 'click',
              reason: `Ore Extractor needs a stone or gold-ore deposit, or hillside elevation 2+ (${ox}, ${oy}).`,
            };
          }
        }
        const dispW = isMultiTile2x2(st) ? Math.max(2, mw) : mw;
        const dispH = isMultiTile2x2(st) ? Math.max(2, mh) : mh;
        const needsCoast =
          st === 'cargo_seaport' ||
          st === 'cruise_terminal' ||
          st === 'ferry_transit_hub' ||
          st === 'cargo_quay' ||
          st === 'cruise_pier' ||
          (isMegaWonder(st) && Boolean(MEGA_WONDER_DEFS[st].coastal));
        const siteVeto = host.placementVeto(st, ox, oy, mw, mh); // [feat-living-waterfronts] computed once
        const cleanTechCheck = canPlaceCleanTech(world, st, ox, oy); // [clean-tech] plain reason (open water, grid link, dry ground)
        const hydroCheck = st === 'hydro_dam' ? canPlaceHydroDamAt(world.tiles, ox, oy, dispW, dispH, firstEffRot) : null;
        return {
          appliedCount: 0,
          faithSpent: 0,
          sound: 'click',
          reason: host.footprintUnderViaduct(ox, oy, dispW, dispH, st)
            ? `${VIADUCT_BLOCK_REASON} at (${ox}, ${oy}).`
            : siteVeto // [feat-living-waterfronts]
              ? `${siteVeto} (${ox}, ${oy}).`
              : hydroCheck && !hydroCheck.ok && hydroCheck.reason
                ? `${hydroCheck.reason} (${ox}, ${oy}).`
                : !cleanTechCheck.ok
                  ? cleanTechCheck.reason
                : needsCoast
              ? `${stDef.label} requires a coastal ${dispW}×${dispH} site bordering navigable water (${ox}, ${oy}).`
              : host.canRelaxFootprint(st, ox, oy)
                ? `${stDef.label} needs a ${dispW}×${dispH} site that is flat, or gently sloping ground clear of buildings (${ox}, ${oy}).`
                : `${stDef.label} requires a flat ${dispW}×${dispH} buildable site (${ox}, ${oy}).`,
        };
      }
      const faithNeed = world.infiniteMana ? 0 : Math.round(def.faithCost * (1 - affinityDiscount));
      if (!world.infiniteMana) {
        if (world.faith < faithNeed) {
          return {
            appliedCount: 0,
            faithSpent: 0,
            sound: 'click',
            reason: `Need ${faithNeed}⚡ Faith for ${mw}×${mh} ${stDef.label}.`,
          };
        }
        const costMult =
          st === 'highway_interchange' || st === 'grand_central_hall'
            ? mw >= 4 ? 1.5 : 1.0
            : st === 'landfill'
              ? Math.max(0.35, (mw * mh) / 9)
              : (fixedToolDims !== null && !isMultiTile2x1Base(st)) ||
                  (isMultiTile2x1Base(st) && mw * mh === 2) ||
                  (isMultiTile2x2(st) && mw === 2 && mh === 2)
                ? 1.0
                : isMultiTile2x2(st)
                  ? 1 + (mw * mh - 4) * 0.35
                  : 1 + (mw * mh - 1) * 0.6;
        const woodNeed = Math.round(stDef.woodCost * costMult * (1 - affinityDiscount));
        const stoneNeed = Math.round(stDef.stoneCost * costMult * (1 - affinityDiscount));
        const goldNeed = Math.round(stDef.goldCost * costMult * (1 - affinityDiscount));
        if (chosen.wood < woodNeed || chosen.stone < stoneNeed || chosen.gold < goldNeed) {
          return {
            appliedCount: 0,
            faithSpent: 0,
            sound: 'click',
            reason: `${chosen.name} needs ${woodNeed}🪵 ${stoneNeed}🪨 ${goldNeed}🪙 for ${mw}×${mh} ${stDef.label}.`,
          };
        }
        chosen.wood -= woodNeed;
        chosen.stone -= stoneNeed;
        chosen.gold -= goldNeed;
      }
      const originCoord = { x: origin.x, y: origin.y };
      const sizeObj = { w: mw, h: mh };
      const monument =
        isMultiTile2x2(st) ||
        isMegaWonder(st) ||
        st === 'zoo' ||
        st === 'beach_resort' ||
        THEME_PARK_STRUCTURES.has(st);
      const fortMult = st === 'citadel' ? getActiveRelicModifiers(world, chosen.id).fortHpMult : 1.0;
      // Clear any overwritten structures across the footprint cleanly first.
      // Persist buildingRot for non-square fixed footprints (airports, cruise_terminal, tour_bus_depot) so w/h never flip on reload.
      const isNonSquareFixed =
        fixedToolDims !== null &&
        fixedToolDims.w !== fixedToolDims.h &&
        !isMultiTile2x1Base(st);
      const multiPlacedRot =
        st === 'highway_interchange'
          ? undefined
          : world.activeDecreeRotationManual
            ? world.activeDecreeRotation
            : st === 'hydro_dam'
              ? resolveHydroDamRot(world.tiles, ox, oy, mw, mh)
              : isNonSquareFixed
                ? firstEffRot
                : usesAutoAlignmentRot(st)
                  ? undefined
                  : resolveBuildingPlacementRot(world.tiles, st, ox, oy, mw, mh, null);
      // [feat-living-waterfronts] a relaxed dome / tower keeps the trees and resources it stands among
      const keepTerrain = host.placedByRelaxedFootprint(ox, oy, mw, mh, st);
      for (let dy = 0; dy < mh; dy++) {
        for (let dx = 0; dx < mw; dx++) {
          host.clearCellForOverwrite(ox + dx, oy + dy);
          if (EL_RAIL_INLINE_STOPS.has(st)) {
            const oc = world.tiles[oy + dy][ox + dx];
            if (oc.elevatedDeck?.kind === 'el_rail') {
              oc.elevatedDeck = undefined;
              oc.viaductHalt = undefined;
            }
          }
        }
      }
      let overwroteReservoir = false;
      for (let dy = 0; dy < mh; dy++) {
        for (let dx = 0; dx < mw; dx++) {
          const cell = world.tiles[oy + dy][ox + dx];
          if (cell.reservoirDamKey !== undefined) overwroteReservoir = true;
          if (cell.terrain === 'forest' && st !== 'lumber_camp' && !keepTerrain) cell.terrain = 'grass';
          cell.ownerCivId = chosen.id;
          cell.structure = st;
          cell.landfillFill = st === 'landfill' ? 0 : undefined;
          cell.breached = false;
          cell.blockaded = false;
          cell.zone = monument || st === 'cargo_seaport' ? 'none' : getStructureZoneCategory(st);
          cell.zoneDensity = monument ? 1 : getStructureDensityTier(st);
          cell.structureEra = chosen.era;
          cell.level = 1;
          cell.maxHp = Math.round(stDef.maxHp * (1 + (eraWeight(chosen.era) - 1) * 0.35) * (1 + (mw * mh - 1) * 0.35) * fortMult);
          cell.hp = cell.maxHp;
          cell.buildProgress = initialConstructionProgress('player_multi', st, world.infiniteMana);
          cell.builtYear = Number.isFinite(world.paceYear) ? world.paceYear : 1;
          cell.blightLevel = 0;
          // Park style (classic stays undefined, as parks were before styles existed)
          cell.parkStyle = st === 'park' && world.activeParkStyle !== 'classic' ? world.activeParkStyle : undefined;
          cell.casinoTheme = st === 'neon_casino' && world.activeCasinoTheme !== 'random' ? world.activeCasinoTheme : undefined;
          if (st === 'metro_station') {
            cell.subwayTunnel = true;
            maybeDiscoverTunnelArtifact(world, chosen, cell, 'subway');
          }
          if (isMultiModalHub(st)) {
            cell.subwayTunnel = true;
            if (dx === 0 && dy === 0) cell.hasSubwayStation = true;
          }
          if (st === 'highway_interchange') {
            cell.elevatedDeck = {
              kind: 'highway',
              interchangeId: originCoord.y * MAP_SIZE + originCoord.x,
              roadDir: ((world.activeDecreeRotation * 2) % 8) as CardinalDir8,
            };
          }
          if (!keepTerrain && !isFishShoal(cell)) {
            cell.resourceNode = 'none';
            cell.resourceAmount = 0;
          }
          cell.buildingRot = multiPlacedRot;
          cell.multiTileOrigin = { ...originCoord };
          cell.multiTileSize = { ...sizeObj };
          cell.reservoirDepth = undefined;
          cell.reservoirWaterY = undefined;
          cell.reservoirDamKey = undefined;
          world.markTileDirty(ox + dx, oy + dy);
        }
      }
      if (st === 'hydro_dam') {
        applyHydroImpoundment(world, ox, oy);
      } else if (overwroteReservoir) {
        recomputeAllHydroReservoirs(world);
      }
      if (st === 'wonder') chosen.wonderBuilt = true;
      if (faithNeed > 0) world.spendFaith(faithNeed);
      if (isMegaWonder(st)) {
        world.spawnEffect({
          type: 'fireworks',
          x: originCoord.x + mw * 0.5,
          y: originCoord.y + mh * 0.5,
          timer: 2.5,
          maxTimer: 2.5,
          color: '#fde047',
          label: stDef.label,
        });
      }
      if (world.autoZoneGridRoads && st !== 'offshore_wind') {
        connectSiteToRoadNetwork(world, chosen, origin); // an offshore farm is reached by cable, never by road
      }
      const prevCap = chosen.housingCap;
      recalculateTerritories(world);
      const sys = evaluateCitySystems(world).get(chosen.id);
      world.recalculatePopAndCap();
      const addedCap = chosen.housingCap - prevCap;
      if (addedCap > 0 && chosen.food >= 12 && chosen.health >= 35) {
        const attract = computeCityAttractiveness(world, chosen, computeEconomyBreakdown(world, chosen, sys));
        const pioneerFrac = attract.score >= 70 ? 0.38 : attract.score >= 52 ? 0.25 : 0.12;
        const moveIn = Math.min(
          Math.max(0, chosen.housingCap - chosen.residents),
          Math.round(addedCap * pioneerFrac)
        );
        if (moveIn > 0) {
          chosen.residents += moveIn;
          chosen.lastPopGrowth = moveIn;
          world.recalculatePopAndCap();
        }
      }
      world.rebuildTradeRoutes();
      world.evaluateVictories(true);
      world.addChronicle(
        `${chosen.name} unveiled ${mw}×${mh} ${stDef.label}!`,
        'good',
        originCoord
      );
      return { appliedCount: 1, faithSpent: faithNeed, sound: 'place' };
    }

    if (tool === 'civ_refinery') {
      // The Refinery never covers a coal seam or oil field: a drag that crosses one builds nothing at all, rather
      // than quietly building on the bare tiles. (Below its age world block is skipped; a refinery aimed at a deposit then gets the deposit message, and nothing is built or spent either way.)
      const refineryRefusal = host.depositRefusal(tool, coords);
      if (refineryRefusal && (world.infiniteMana || chosen.era >= STRUCTURE_DEFS.refinery.minEra)) {
        return { appliedCount: 0, faithSpent: 0, sound: 'click', reason: refineryRefusal };
      }
    }
    if (tool === 'civ_hunting_lodge') {
      // [feat-resource-deposits-fish-game] The Hunting Lodge never covers a coal seam or oil field either: a drag
      // that crosses one builds nothing at all (it is Age I, so there is no era gate to skip world block).
      const lodgeRefusal = host.depositRefusal(tool, coords);
      if (lodgeRefusal) return { appliedCount: 0, faithSpent: 0, sound: 'click', reason: lodgeRefusal };
    }
    if (tool === 'civ_highway_ramp') coords = host.withTwinRamps(coords);
    let placed = 0;
    let activeBridgeGroupId: number | null = null;
    const newlyPlacedRoads: Coord[] = [];
    let overwroteBuildingOrPad = false;
    let overwroteReservoirTile = false;
    let lostLargerTerrRadius = false;
    const touchedCoords: Coord[] = [];
    const newlyPlacedAnchorKeys = new Set<number>();
    const notePreDecree = (pre: Tile, newRad = 1): void => {
      const pst = pre.structure;
      if (
        pst !== 'none' &&
        pst !== 'ruins' &&
        pst !== 'road' &&
        pst !== 'rail_track' &&
        pst !== 'bridge' &&
        pst !== 'rail_bridge'
      ) {
        overwroteBuildingOrPad = true;
      }
      const oldRad =
        pst !== 'none' && pst !== 'ruins'
          ? STRUCTURE_DEFS[pst].territoryRadius
          : pre.zone !== 'none'
            ? 2
            : 0;
      if (oldRad > newRad) lostLargerTerrRadius = true;
      if (pst === 'none' || pst === 'ruins') newlyPlacedAnchorKeys.add(pre.y * MAP_SIZE + pre.x);
      touchedCoords.push({ x: pre.x, y: pre.y });
    };
    for (let cIdx = 0; cIdx < coords.length; cIdx++) {
      const c = coords[cIdx];
      const t = world.tiles[c.y]?.[c.x];
      if (!t) {
        activeBridgeGroupId = null;
        continue;
      }
      const st = host.resolveDecreeStructure(tool, t);
      if (st !== 'bridge') activeBridgeGroupId = null;
      if (tool === 'civ_viaduct_station' ? !host.canPlaceViaductStation(t) : !host.canPlaceDecreeAt(t, st)) {
        if (st === 'bridge') activeBridgeGroupId = null;
        continue;
      }

      if (tool === 'civ_viaduct_station') {
        // A halt is a marker on the viaduct tile: the street (or track) beneath and the deck above stay exactly as they are
        const stDef = STRUCTURE_DEFS.train_station;
        if (!world.infiniteMana) {
          if (chosen.wood < stDef.woodCost || chosen.stone < stDef.stoneCost || chosen.gold < stDef.goldCost) {
            if (placed === 0) {
              return {
                appliedCount: 0,
                faithSpent: 0,
                sound: 'click',
                reason: `${chosen.name} needs ${stDef.woodCost}🪵 ${stDef.stoneCost}🪨 ${stDef.goldCost}🪙 for a Viaduct Station.`,
              };
            }
            break;
          }
          chosen.wood -= stDef.woodCost;
          chosen.stone -= stDef.stoneCost;
          chosen.gold -= stDef.goldCost;
        }
        t.ownerCivId = chosen.id;
        t.viaductHalt = true;
        world.markTileDirty(t.x, t.y);
        placed++;
        continue;
      }

      if (st === 'metro_station' && (t.structure === 'road' || t.structure === 'pedestrian_street')) {
        const stDef = STRUCTURE_DEFS.metro_station;
        if (!world.infiniteMana) {
          if (chosen.wood < stDef.woodCost || chosen.stone < stDef.stoneCost || chosen.gold < stDef.goldCost) {
            if (placed === 0) {
              return {
                appliedCount: 0,
                faithSpent: 0,
                sound: 'click',
                reason: `${chosen.name} needs ${stDef.woodCost}🪵 ${stDef.stoneCost}🪨 ${stDef.goldCost}🪙 for ${stDef.label}.`,
              };
            }
            break;
          }
          chosen.wood -= stDef.woodCost;
          chosen.stone -= stDef.stoneCost;
          chosen.gold -= stDef.goldCost;
        }
        t.ownerCivId = chosen.id;
        t.hasSubwayStation = true;
        t.subwayTunnel = true;
        t.subwayStationRot = world.activeDecreeRotationManual
          ? world.activeDecreeRotation
          : resolveBuildingPlacementRot(world.tiles, 'metro_station', t.x, t.y, 1, 1, null);
        maybeDiscoverTunnelArtifact(world, chosen, t, 'subway');
        world.markTileDirty(t.x, t.y);
        placed++;
        continue;
      }

      if (st === 'pedestrian_street' && t.structure === 'pedestrian_street') {
        if ((t.plazaStyle ?? 'cobble_plaza') !== world.activePlazaStyle) {
          t.plazaStyle = world.activePlazaStyle;
          touchedCoords.push({ x: t.x, y: t.y });
          world.markTileDirty(t.x, t.y);
          placed++;
        }
        continue;
      }

      if ((st === 'canal' || st === 'canal_footbridge') && t.structure === st) {
        if ((t.canalStyle ?? 'venetian') !== world.activeCanalStyle) {
          t.canalStyle = world.activeCanalStyle;
          touchedCoords.push({ x: t.x, y: t.y });
          world.markTileDirty(t.x, t.y);
          placed++;
        }
        continue;
      }

      if (st === 'road' && t.structure === 'road' && getEffectiveRoadStyle(t) === world.activeRoadStyle) {
        if (t.level >= host.roadMaxLevel()) continue;
        const nextLevel = (t.level + 1) as 2 | 3 | 4;
        const stoneCost = nextLevel === 2 ? 3 : nextLevel === 3 ? 5 : 8;
        const goldCost = nextLevel === 2 ? 3 : nextLevel === 3 ? 6 : 10;
        if (!world.infiniteMana) {
          if (chosen.stone < stoneCost || chosen.gold < goldCost) {
            if (placed === 0) {
              return {
                appliedCount: 0,
                faithSpent: 0,
                sound: 'click',
                reason: `${chosen.name} needs ${stoneCost}🪨 ${goldCost}🪙 to widen world road to Lv.${nextLevel}.`,
              };
            }
            break;
          }
          chosen.stone -= stoneCost;
          chosen.gold -= goldCost;
        }
        t.ownerCivId = chosen.id;
        t.roadStyle = world.activeRoadStyle;
        t.level = nextLevel;
        t.maxHp = STRUCTURE_DEFS.road.maxHp * nextLevel;
        t.hp = t.maxHp;
        t.buildProgress = 100;
        touchedCoords.push({ x: t.x, y: t.y });
        placed++;
        continue;
      }

      if ((st === 'road' || st === 'bridge') && host.passesUnderExpressway(t, world.activeRoadStyle, coords[cIdx - 1], coords[cIdx + 1])) {
        if (t.hasOverpass) continue;
        const d = ROAD_STYLE_DEFS[world.activeRoadStyle];
        if (!world.infiniteMana) {
          if (chosen.wood < d.woodCost || chosen.stone < d.stoneCost || chosen.gold < d.goldCost) {
            if (placed > 0) break;
            return { appliedCount: 0, faithSpent: 0, sound: 'click', reason: `${chosen.name} needs ${d.woodCost}🪵 ${d.stoneCost}🪨 ${d.goldCost}🪙 for ${d.label}.` };
          }
          chosen.wood -= d.woodCost;
          chosen.stone -= d.stoneCost;
          chosen.gold -= d.goldCost;
        }
        t.hasOverpass = true;
        touchedCoords.push({ x: t.x, y: t.y });
        world.markTileDirty(t.x, t.y);
        placed++;
        continue;
      }

      if (st === 'road' || st === 'bridge') {
        const styleDef = ROAD_STYLE_DEFS[world.activeRoadStyle];
        const isBridge = st === 'bridge';
        // Mountain (elevation >= 3) roads cost extra rock work. They are only tunnels when they belong to a bore
        // (tunnelTube, laid by applyCorridorPlan with two portals); otherwise they are surface mountain roads.
        const isMountain = !isBridge && t.elevation >= 3;
        // Re-laying road over an existing bore (restyle, crossing drag) must not strip its tunnel metadata.
        const keptTube = !isBridge && t.tunnelTube?.kind === 'road' ? t.tunnelTube : undefined;
        const wasRail =
          t.structure === 'rail_track' ||
          t.structure === 'rail_bridge' ||
          Boolean(t.hasRailCrossing);
        const prevRailCurveGeom = wasRail ? getRailCurveGeom(t) : undefined;
        const prevCurveGeom =
          (t.structure === 'road' || (isBridge && t.structure === 'bridge')) && t.curveGeom
            ? cloneCurveTileGeom(t.curveGeom)
            : undefined;
        const prevDiagEdges =
          t.structure === 'road' || t.structure === 'bridge' || wasRail ? t.diagEdges : undefined;
        const makeOverpass =
          !isBridge &&
          !isMountain &&
          !keptTube &&
          corridorMakesOverpass(world.tiles, t, world.activeRoadStyle, coords[cIdx - 1], coords[cIdx + 1]);
        const woodCost = isBridge ? styleDef.bridgeWoodCost : styleDef.woodCost;
        const stoneCost = (isBridge ? styleDef.bridgeStoneCost : styleDef.stoneCost) + (isMountain ? 4 : makeOverpass ? 3 : 0);
        const goldCost = (isBridge ? styleDef.bridgeGoldCost : styleDef.goldCost) + (isMountain ? 3 : makeOverpass ? 2 : 0);
        const buildLabel = keptTube
          ? `${styleDef.shortLabel} Tunnel`
          : isMountain
            ? `${styleDef.shortLabel} Mountain Road`
            : isBridge
              ? styleDef.bridgeLabel
              : styleDef.label;
        if (!world.infiniteMana) {
          if (chosen.wood < woodCost || chosen.stone < stoneCost || chosen.gold < goldCost) {
            if (placed === 0) {
              return {
                appliedCount: 0,
                faithSpent: 0,
                sound: 'click',
                reason: `${chosen.name} needs ${woodCost}🪵 ${stoneCost}🪨 ${goldCost}🪙 for ${buildLabel}.`,
              };
            }
            break;
          }
          chosen.wood -= woodCost;
          chosen.stone -= stoneCost;
          chosen.gold -= goldCost;
        }
        const prevBridgeKind = t.bridgeKind;
        const prevBridgeGroupId = t.bridgeGroupId;
        notePreDecree(t, 1);
        const { preservedPipe, preservedSubwayStation, preservedElevatedDeck } = host.clearCellForOverwrite(t.x, t.y);
        if (t.reservoirDamKey !== undefined) {
          overwroteReservoirTile = true;
          t.reservoirDepth = undefined;
          t.reservoirWaterY = undefined;
          t.reservoirDamKey = undefined;
        }
        if (t.terrain === 'forest') {
          t.terrain = 'grass';
        }
        t.ownerCivId = chosen.id;
        t.structure = st;
        t.waterPipe = preservedPipe || undefined;
        if (!isBridge && !keptTube) {
          t.hasSubwayStation = preservedSubwayStation;
          if (preservedSubwayStation) t.subwayTunnel = true;
        }
        // A viaduct stays over whatever is relaid beneath it; a highway deck only over a plain surface road
        if (
          preservedElevatedDeck &&
          !t.elevatedDeck &&
          (preservedElevatedDeck.kind === 'el_rail' ||
            preservedElevatedDeck.kind === 'hsr' ||
            (!isBridge && !keptTube))
        ) {
          t.elevatedDeck = preservedElevatedDeck;
        }
        if (isBridge) {
          if (activeBridgeGroupId === null) {
            activeBridgeGroupId = prevBridgeGroupId ?? world.nextId();
          }
          t.bridgeKind = host.resolveDefaultBridgeKind(
            world.activeRoadStyle,
            chosen.era,
            t.terrain === 'deep_water',
            prevBridgeKind ?? world.activeBridgeKind
          );
          t.bridgeGroupId = prevBridgeGroupId ?? activeBridgeGroupId;
        }
        t.hasRailCrossing = wasRail || undefined;
        t.railCurveGeom = prevRailCurveGeom ? cloneCurveTileGeom(prevRailCurveGeom) : undefined;
        if (prevCurveGeom) t.curveGeom = prevCurveGeom;
        if (prevDiagEdges) t.diagEdges = (t.diagEdges ?? 0) | prevDiagEdges;
        t.hasOverpass = makeOverpass || undefined;
        t.tunnelTube = keptTube ? { ...keptTube, roadStyle: world.activeRoadStyle } : undefined;
        t.isTunnel = keptTube ? true : undefined;
        if (isMountain) {
          maybeDiscoverTunnelArtifact(world, chosen, t, 'mountain_tunnel');
        }
        t.roadStyle = world.activeRoadStyle;
        t.roadCondition = 100;
        if (coords.length >= 2) {
          const cNext = coords[cIdx + 1];
          const cPrev = coords[cIdx - 1];
          t.roadDir = cNext
            ? stepToCardinalDir8(cNext.x - t.x, cNext.y - t.y)
            : cPrev
              ? stepToCardinalDir8(t.x - cPrev.x, t.y - cPrev.y)
              : 2;
        } else {
          // A lone bridge deck runs between its shores, not a fixed east-west.
          t.roadDir = t.roadDir ?? (isBridge ? inferBridgeAxisDir(world.tiles, t.x, t.y) : 2);
        }
        t.zone = 'none';
        t.zoneDensity = 1;
        t.structureEra = chosen.era;
        t.level = styleDef.defaultLevel;
        t.maxHp = STRUCTURE_DEFS[st].maxHp * styleDef.defaultLevel;
        t.hp = t.maxHp;
        t.buildProgress = 100;
        t.resourceNode = 'none';
        t.resourceAmount = 0;
        if (!isBridge && !isMountain && !keptTube && world.activeRoadStyle !== 'highway') {
          newlyPlacedRoads.push({ x: t.x, y: t.y });
        }
        placed++;
        continue;
      }

      // Dragging Rail Track / Rail Bridge across an existing Road / Bridge creates a shared Crossing!
      if (
        ((st === 'rail_track' && t.structure === 'road') ||
          (st === 'rail_bridge' && t.structure === 'bridge')) &&
        !t.hasRailCrossing
      ) {
        const stDef = STRUCTURE_DEFS[st];
        if (!world.infiniteMana) {
          if (chosen.wood < stDef.woodCost || chosen.stone < stDef.stoneCost || chosen.gold < stDef.goldCost) {
            if (placed === 0) {
              return {
                appliedCount: 0,
                faithSpent: 0,
                sound: 'click',
                reason: `${chosen.name} needs ${stDef.woodCost}🪵 ${stDef.stoneCost}🪨 ${stDef.goldCost}🪙 for Rail Crossing.`,
              };
            }
            break;
          }
          chosen.wood -= stDef.woodCost;
          chosen.stone -= stDef.stoneCost;
          chosen.gold -= stDef.goldCost;
        }
        t.ownerCivId = chosen.id;
        t.hasRailCrossing = true;
        touchedCoords.push({ x: t.x, y: t.y });
        if (t.structure === 'road') {
          t.hasOverpass = true;
          if (getEffectiveRoadStyle(t) !== 'highway') {
            t.bridgeKind = BRIDGE_KIND_DEFS[world.activeBridgeKind]?.allowRail ? world.activeBridgeKind : 'steel_truss';
          }
        }
        placed++;
        continue;
      }

      const stDef = STRUCTURE_DEFS[st];
      const isRailTunnel = st === 'rail_track' && t.elevation >= 3;
      const extraTunnelStone = isRailTunnel ? 4 : 0;
      // As for roads: a rail bore keeps its tunnel metadata when track is re-laid over it; nothing else is a tunnel.
      const keptRailTube = st === 'rail_track' && t.tunnelTube?.kind === 'rail' ? t.tunnelTube : undefined;
      if (!world.infiniteMana) {
        if (
          chosen.wood < stDef.woodCost ||
          chosen.stone < stDef.stoneCost + extraTunnelStone ||
          chosen.gold < stDef.goldCost
        ) {
          if (placed === 0) {
            return {
              appliedCount: 0,
              faithSpent: 0,
              sound: 'click',
              reason: `${chosen.name} needs ${stDef.woodCost}🪵 ${stDef.stoneCost + extraTunnelStone}🪨 ${stDef.goldCost}🪙 for ${stDef.label}.`,
            };
          }
          break;
        }
        chosen.wood -= stDef.woodCost;
        chosen.stone -= stDef.stoneCost + extraTunnelStone;
        chosen.gold -= stDef.goldCost;
      }

      const wasCanal = (t.structure === 'canal' || Boolean(t.underCanal)) && t.elevation >= 1;
      notePreDecree(t, st === 'drawbridge' ? 2 : 1);
      const { preservedPipe, preservedSubwayStation, preservedElevatedDeck } = host.clearCellForOverwrite(t.x, t.y);
      if (t.reservoirDamKey !== undefined) {
        overwroteReservoirTile = true;
        t.reservoirDepth = undefined;
        t.reservoirWaterY = undefined;
        t.reservoirDamKey = undefined;
      }
      if (t.terrain === 'forest' && st !== 'lumber_camp') {
        t.terrain = 'grass';
      }
      t.ownerCivId = chosen.id;
      t.structure = st;
      t.breached = false;
      t.blockaded = false;
      if (st === 'canal_footbridge') {
        if (wasCanal) t.underCanal = true;
        t.buildingRot = inferFootbridgeCrossingRot(world.tiles, t.x, t.y);
      } else if (st === 'drawbridge') {
        t.drawbridgeOpen = false;
        t.roadStyle = world.activeRoadStyle || 'cobble';
        t.bridgeKind = 'drawbridge';
        t.bridgeGroupId = world.nextId();
        t.roadDir = inferBridgeAxisDir(world.tiles, t.x, t.y);
        if (wasCanal) t.underCanal = true;
      } else if (st === 'rail_bridge') {
        const depth: 'shallow' | 'deep' = t.terrain === 'deep_water' ? 'deep' : 'shallow';
        t.bridgeKind =
          world.activeBridgeKind &&
          bridgeKindProblem(
            world.activeBridgeKind,
            { spanLen: 1, waterDepth: depth },
            { era: chosen.era, infiniteMana: world.infiniteMana, isRail: true }
          ) === null
            ? world.activeBridgeKind
            : depth === 'deep'
              ? 'steel_truss'
              : 'stone_arch';
        t.bridgeGroupId = world.nextId();
        t.roadDir = inferBridgeAxisDir(world.tiles, t.x, t.y);
        if (wasCanal) t.underCanal = true;
      }
      if (
        preservedElevatedDeck &&
        !t.elevatedDeck &&
        // Only low works get world far under a viaduct (canPlaceDecreeAt), so a viaduct always stays
        (preservedElevatedDeck.kind === 'el_rail' ||
          preservedElevatedDeck.kind === 'hsr' ||
          st === 'rail_track' ||
          st === 'pedestrian_street' ||
          st === 'canal' ||
          st === 'roundabout' ||
          st === 'toll_booth' ||
          st === 'aqueduct')
      ) {
        t.elevatedDeck = preservedElevatedDeck;
      }
      t.tunnelTube = keptRailTube;
      t.isTunnel = keptRailTube ? true : undefined;
      if (isRailTunnel) {
        maybeDiscoverTunnelArtifact(world, chosen, t, 'mountain_tunnel');
      }
      if (st === 'pedestrian_street' && preservedSubwayStation) {
        t.hasSubwayStation = true;
        t.subwayTunnel = true;
      }
      if (preservedPipe || st === 'aqueduct') {
        t.waterPipe = true;
      }
      t.zone = getStructureZoneCategory(st);
      t.zoneDensity = getStructureDensityTier(st);
      t.structureEra = chosen.era;
      t.level = 1;
      // Park & Plaza style (classic parks stay undefined; plazas store activePlazaStyle)
      t.parkStyle = st === 'park' && world.activeParkStyle !== 'classic' ? world.activeParkStyle : undefined;
      t.plazaStyle = st === 'pedestrian_street' ? world.activePlazaStyle : undefined;
      t.canalStyle = st === 'canal' || st === 'canal_footbridge' ? world.activeCanalStyle : undefined;
      t.casinoTheme = st === 'neon_casino' && world.activeCasinoTheme !== 'random' ? world.activeCasinoTheme : undefined;
      const fortMult =
        st === 'wall' || st === 'gate' || st === 'watchtower' || st === 'sea_fort'
          ? getActiveRelicModifiers(world, chosen.id).fortHpMult
          : 1.0;
      t.maxHp = Math.round(stDef.maxHp * (1 + (eraWeight(chosen.era) - 1) * 0.35) * fortMult);
      t.hp = t.maxHp;
      t.builtYear = Number.isFinite(world.paceYear) ? world.paceYear : 1;
      t.blightLevel = 0;
      const sandboxInstantSpecial =
        world.infiniteMana &&
        (st === 'ferry_terminal' ||
          st === 'mayors_manor' ||
          st === 'mayors_statue' ||
          st === 'grand_central' ||
          st === 'stock_exchange' ||
          st === 'spaceport');
      t.buildProgress =
        tool === 'civ_outpost' || sandboxInstantSpecial
          ? 100
          : initialConstructionProgress('player_single', st, world.infiniteMana);
      if (st === 'metro_station' || st === 'transit_portal') {
        t.subwayTunnel = true;
        maybeDiscoverTunnelArtifact(world, chosen, t, 'subway');
      }
      if (st === 'toll_booth') {
        t.tollFee = t.tollFee ?? 2;
      }
      if (st === 'highway_ramp') {
        t.elevatedDeck = {
          kind: 'highway',
          isRamp: true,
          // Climb onto the deck beside it; the rotation key only picks between equal choices or aims a lone ramp
          rampConnectDir:
            chooseRampConnectDir(world.tiles, t.x, t.y, ((world.activeDecreeRotation * 2) % 8) as CardinalDir8) ??
            (((world.activeDecreeRotation * 2) % 8) as CardinalDir8),
        };
      }
      if (EL_RAIL_INLINE_STOPS.has(st) && t.elevatedDeck?.kind === 'el_rail') {
        t.elevatedDeck = undefined;
        t.viaductHalt = undefined;
      }
      // A Coal Mine keeps the seam it stands on and an Oil Derrick its field: the economy step digs them down, and
      // demolishing the building leaves what is left. Every other building covers its deposit.
      if (st !== 'coal_mine' && st !== 'oil_derrick') {
        t.resourceNode = 'none';
        t.resourceAmount = 0;
      }
      t.buildingRot = isRotatableBuildingTool(tool)
        ? world.activeDecreeRotationManual
          ? world.activeDecreeRotation
          : usesAutoAlignmentRot(st)
            ? undefined
            : resolveBuildingPlacementRot(world.tiles, st, t.x, t.y, 1, 1, null)
        : undefined;
      t.multiTileOrigin = null;
      t.multiTileSize = null;
      if (st === 'town_hall') {
        chosen.cities.push({ x: t.x, y: t.y });
        if (!chosen.capital) chosen.capital = { x: t.x, y: t.y };
      }
      if (world.autoZoneGridRoads && requiresRoadConnection(st)) {
        connectSiteToRoadNetwork(world, chosen, t);
      }
      placed++;
    }

    // Optional Roadside Auto-Zone Strip (2 tiles deep on empty buildable land alongside new roads)
    if (placed > 0 && newlyPlacedRoads.length > 0 && world.roadAutoZone !== 'none') {
      const roadSet = new Set(newlyPlacedRoads.map((rc) => `${rc.x},${rc.y}`));
      for (const rc of newlyPlacedRoads) {
        for (let dy = -2; dy <= 2; dy++) {
          for (let dx = -2; dx <= 2; dx++) {
            if (dx === 0 && dy === 0) continue;
            const nx = rc.x + dx;
            const ny = rc.y + dy;
            if (!inBounds(nx, ny) || roadSet.has(`${nx},${ny}`)) continue;
            const zt = world.tiles[ny][nx];
            if (
              zt.structure === 'none' &&
              zt.zone === 'none' &&
              !isElevatedDeckOverhead(zt, world.tiles) &&
              zt.elevation >= 1 &&
              zt.elevation <= 2 &&
              zt.terrain !== 'lava' &&
              (zt.ownerCivId === null || zt.ownerCivId === chosen.id)
            ) {
              zt.ownerCivId = chosen.id;
              zt.zone = world.roadAutoZone;
              zt.zoneDensity = world.activeZoneDensity;
              touchedCoords.push({ x: nx, y: ny });
              world.markTileDirty(nx, ny);
            }
          }
        }
      }
    }

    if (placed > 0) {
      if (def.faithCost > 0) world.spendFaith(def.faithCost);
      if (
        tool === 'civ_wonder' ||
        tool === 'civ_manor' ||
        tool === 'civ_mayors_statue' ||
        tool === 'civ_sovereign_monument' ||
        tool === 'civ_commemorative_plaza' ||
        tool === 'civ_grand_central' ||
        tool === 'civ_exchange' ||
        tool === 'civ_spaceport'
      ) {
        world.spawnEffect({
          type: 'fireworks',
          x: center.x + 0.5,
          y: center.y + 0.5,
          timer: 2.5,
          maxTimer: 2.5,
          color: '#fde047',
          label: def.shortLabel,
        });
      }
      if (overwroteReservoirTile) {
        recomputeAllHydroReservoirs(world);
      }
      const isFastTool =
        (tool === 'civ_road' && world.activeRoadStyle !== 'highway') || tool === 'civ_rail';
      if (isFastTool && !overwroteBuildingOrPad) {
        const rTerr = world.roadAutoZone !== 'none' ? 2 : 1;
        if (!host.canSkipTerritoryRecalc(touchedCoords, chosen.id, rTerr, lostLargerTerrRadius)) {
          recalculateTerritories(world);
        }
        syncElRailRamps(world as ElRailRampSyncSource);
        propagateRoadConnectedIncremental(world, touchedCoords, newlyPlacedAnchorKeys);
        world.pendingCitySystemsSync = true;
        return { appliedCount: placed, faithSpent: world.infiniteMana ? 0 : def.faithCost, sound: 'place' };
      }
      const prevCap = chosen.housingCap;
      recalculateTerritories(world);
      const sys = evaluateCitySystems(world).get(chosen.id);
      world.recalculatePopAndCap();
      const addedCap = chosen.housingCap - prevCap;
      if (addedCap > 0 && chosen.food >= 12 && chosen.health >= 35) {
        const attract = computeCityAttractiveness(world, chosen, computeEconomyBreakdown(world, chosen, sys));
        const pioneerFrac = attract.score >= 70 ? 0.38 : attract.score >= 52 ? 0.25 : 0.12;
        const moveIn = Math.min(
          Math.max(0, chosen.housingCap - chosen.residents),
          Math.round(addedCap * pioneerFrac)
        );
        if (moveIn > 0) {
          chosen.residents += moveIn;
          chosen.lastPopGrowth = moveIn;
          world.recalculatePopAndCap();
        }
      }
      world.rebuildTradeRoutes();
      world.evaluateVictories(true);
      world.pendingCitySystemsSync = false;
      return { appliedCount: placed, faithSpent: world.infiniteMana ? 0 : def.faithCost, sound: 'place' };
    }
    const sampleTile = world.tiles[center.y]?.[center.x];
    const sampleSt = sampleTile ? host.resolveDecreeStructure(tool, sampleTile) : 'none';
    const roadStyleDef = ROAD_STYLE_DEFS[world.activeRoadStyle];
    const minEra = (
      tool === 'civ_road'
        ? Math.max(STRUCTURE_DEFS[sampleSt]?.minEra ?? 1, roadStyleDef.minEra)
        : (STRUCTURE_DEFS[sampleSt]?.minEra ?? 1)
    ) as keyof typeof ERA_DEFS;
    const unlockLabel = tool === 'civ_road' ? roadStyleDef.label : STRUCTURE_DEFS[sampleSt].label;
    const viaductAt = coords.find((c) => {
      const t = world.tiles[c.y]?.[c.x];
      return Boolean(t && host.viaductInTheWay(t, host.resolveDecreeStructure(tool, t)));
    });
    const depositRefusal = host.depositRefusal(tool, coords); // the Mill / Mine decree on a coal seam or oil field
    // [feat-living-waterfronts] the first reserve / waterfront rule that refused a tile of world drag
    let vetoedReason: string | null = null;
    for (const c of coords) {
      const vt = world.tiles[c.y]?.[c.x];
      if (!vt) continue;
      vetoedReason = host.placementVeto(host.resolveDecreeStructure(tool, vt), vt.x, vt.y, 1, 1);
      if (vetoedReason) break;
    }
    return {
      appliedCount: 0,
      faithSpent: 0,
      sound: 'click',
      reason:
        !world.infiniteMana && chosen.era < minEra
          ? `Reach ${ERA_DEFS[minEra].name} (or enable Inf. Mana) for ${unlockLabel}.`
          : depositRefusal
            ? depositRefusal
            : viaductAt
            ? `${VIADUCT_BLOCK_REASON} at (${viaductAt.x}, ${viaductAt.y}).`
            : vetoedReason // [feat-living-waterfronts]
              ? vetoedReason
            : tool === 'civ_quay'
              ? 'Waterfront Quay must be placed on flat coastal land (elevation 1) bordering water.'
              : tool === 'civ_ferry_terminal'
                ? 'Ferry Terminal requires flat coastal land (elevation 1) bordering navigable water or a canal.'
                : tool === 'civ_canal'
                  ? 'Navigable Canals must be excavated through flat dry land (elevation 1–2).'
                  : tool === 'civ_drawbridge'
                    ? 'Lifting Drawbridge must span a Canal, open water, or an existing Bridge.'
                    : tool === 'civ_sea_fort'
                      ? 'Sea Fort requires coastal water (within 2 tiles of shore) or flat shoreline land.'
                      : tool === 'civ_outpost'
                        ? 'Outpost requires unclaimed dry land at least 8 tiles from existing Town Halls.'
                        : 'Must build on dry, unclaimed or Chosen Civ land.',
    };
  }

  return { appliedCount: 0, faithSpent: 0, sound: 'click' };
}
