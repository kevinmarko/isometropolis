/**
 * Tool drag/preview/deposit-refusal helpers extracted from WorldState (engine.ts).
 * Follows the CorridorApplyHost pattern with thin delegating methods on WorldState.
 */
import { planHsrDrag } from '../hsrPlacement.ts';
import { getStructureTechNode } from '../techTree.ts';
import {
  canPlaceHydroDamAt,
} from '../hydro.ts';

import {
  corridorMakesOverpass,
} from './corridorApply.ts';

import {
  disposalCapacityPerTick,
  wasteCollectionRadius,
} from '../utilities/waste.ts';
import {
  isCapacityService,
  serviceCapacityOf,
  tileHousingCapacity,
} from '../serviceCapacity.ts';
import {
  RUIN_LOSS_WARNING,
  isUnexploredRuin,
} from '../tourism.ts';
// [feat-war-economy]
// [/feat-war-economy]
import {
  jobsProvidedBy,
  isTramStopTile,
  wouldCreateRoad2x2,
} from '../citySystems.ts';
import {
  ERA_DEFS,
  LANDFILL_MAX_LOT_DIM,
  MEGA_WONDER_DEFS,
  MUSTER_ROLE_DEFS,
  ROAD_STYLE_DEFS,
  PARK_CAP_STYLE_DEFS,
  STRUCTURE_DEFS,
  TOOL_DEFS,
  getEffectiveRoadStyle,
  getFixedMultiTileDims,
  getMultiTileSize,
  getDepartmentBudgetMult,
  getStructureServiceRadius,
  lotCapacityMult,
  getStructureZoneCategory,
  ZONE_REDEVELOPABLE_STRUCTURES,
  isMegaWonder,
  isMultiTile2x1Base,
  isMultiTile2x2,
  isSizableDecreeTool,
  isSizableLandfillTool,
  isWaterPipeEra,
  isHsrDeck,
  eraWeight,
  lotAreaRatio,
} from '../constants.ts';
import {
  planCorridorDrag,
  stepToCardinalDir8,
} from '../roadPlanner.ts';
import { isNavigableWater } from '../maritime.ts';
import { canPlaceCleanTech } from '../cleanTech/rules.ts';
import { playerReuseCheck } from '../cleanTech/adaptiveReuse.ts';
import {
  getMegaWonderUnlockStatus,
  miracleFaithCost,
  miracleCooldownMessage,
  miracleRechargeRemaining,
} from '../pantheon.ts';
import { getToolMinEra } from '../smartTools.ts';
import {
  canStampElevatedDeckTile,
  elRailInHighwayPath,
  isHighwayOverpass,
  partnerOffsetFor,
} from '../highwayBuild.ts';
import { forecastExpresswayJunctions, junctionLabelSuffix } from '../highwayJunctionPreview.ts';
// [feat-district-identity]
// [/feat-district-identity]
import {
  terraformKeepReason,
  computeAreaDisc,
} from '../elements.ts';
// [feat-worldgen-terraform]
import {
  brushFootprint,
  isSculptTool,
  sculptFootprintKey,
  strokeCentres,
} from '../terraformBrushes.ts';
// [/feat-worldgen-terraform]

/** One undo / redo step: an edit diff, or (older entries) a whole-world snapshot. */
import { AIRPORT_OVERLAP_REASON, airportPieceOverlap } from '../aviation.ts'; // [review-fix]
import { SEAPORT_OVERLAP_REASON, seaportPieceOverlap } from '../seaport.ts';
import {
  SERVICE_EXTENSION_OVERLAP_REASON,
  isServiceExtension,
  serviceExtensionOverlap,
} from '../serviceExtensions.ts';
// [feat-living-waterfronts]
// [/feat-living-waterfronts]
import {
  computeRoadStampCoords,
  isRoadStampTool,
  previewRoadStamp,
} from '../roadStamps.ts';
// [feat-budget-emergency]
// [/feat-budget-emergency]
import {
  VIADUCT_BLOCK_REASON,
  isElevatedDeckOverhead,
  isViaductOverhead,
  planElRailDrag,
} from '../elRailPlacement.ts';

/** Infrastructure and key transport/extractor structures that drag-zoning leaves standing rather than paving over. */
/** Infrastructure and key transport/extractor structures that drag-zoning leaves standing rather than paving over. */
const ZONE_PROTECTED_INFRASTRUCTURE: ReadonlySet<StructureType> = new Set<StructureType>([
  'road',
  'bridge',
  'rail_track',
  'rail_bridge',
  'drawbridge',
  'canal',
  'canal_footbridge',
  'roundabout',
  'toll_booth',
  'highway_ramp',
  'highway_interchange',
  'pedestrian_street',
  'aqueduct',
  'quay',
  'seawall',
  'flood_dam',
  'metro_station',
  'train_station',
  'grand_central',
  'grand_central_hall',
  'transit_hub',
  'freight_depot',
  'transit_portal',
  'gondola_station',
  'funicular_station',
  'airfield',
  'control_tower',
  'air_terminal',
  'hangar',
  'jet_bridge',
  'regional_airport',
  'international_airport',
  'ferry_terminal',
  'ferry_transit_hub',
  'water_taxi_stop',
  'dock',
  'cargo_seaport',
  'cruise_terminal',
  'cargo_quay',
  'cruise_pier',
  'transit_depot',
  'tour_bus_depot',
  'bike_share_dock',
  'airdock',
  'gantry_crane',
  'rail_transfer_yard',
  'container_yard',
  'mayors_statue',
  'coal_mine',
  'oil_derrick',
]);
import {
  traceAerialChord,
  validateAerialLineDrag,
} from '../aerialTransit.ts';
import {
  canApplyParkCap,
  planExplicitTunnelBore,
  planSunkenHighwayDrag,
} from '../sunkenAndTunnels.ts';
import { canPaintBikeLane } from '../microMobility.ts';
import {
  COAL_MINE_NEEDS_SEAM_MESSAGE,
  COAL_SEAM_PROTECTED_MESSAGE,
  OIL_DERRICK_NEEDS_FIELD_MESSAGE,
  OIL_FIELD_PROTECTED_MESSAGE,
  REFINERY_ON_COAL_SEAM_MESSAGE,
  REFINERY_ON_OIL_FIELD_MESSAGE,
  HUNTING_LODGE_ON_COAL_SEAM_MESSAGE, // [feat-resource-deposits-fish-game]
  HUNTING_LODGE_ON_OIL_FIELD_MESSAGE,
  hasStoneDeposit,
  isCoalSeam,
  isOilField,
  isReservedDeposit,
} from '../mineSites.ts';
import {
  AerialLineKind,
  Coord,
  EraId,
  MAP_SIZE,
  RoadStyle,
  StructureType,
  Tile,
  ToolId,
  ToolPreviewDetails,
  ToolApplyOptions,
  UndergroundClearMask,
  WorldContext,
  ZoneCategory,
  ZoneDensity,
} from '../../types.ts';

/** Live visual effects kept at once; the oldest is dropped first. Big battles spawn arrow volleys, so this is 160. */


function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

function inBounds(x: number, y: number): boolean {
  return x >= 0 && y >= 0 && x < MAP_SIZE && y < MAP_SIZE;
}


/** Options for a new world (see the WorldState constructor). */

/** Gold a lot's Reroll / Pick Architecture costs (free with Infinite Mana). */


/** Build tools that never remove what stands on a tile: paint on the ground, orders, or work below and above it. */
const RUIN_KEEPING_TOOLS: ReadonlySet<ToolId> = new Set<ToolId>([
  'inspect', 'pan', 'command_units', 'rally_banner', 'civ_muster', 'zone_res', 'zone_com', 'zone_ind', 'zone_mixed', 'zone_dezone',
  'paint_district', 'erase_district', 'paint_beach', 'civ_subway', 'civ_highway',
]);

/** Drag tools that only build where the drag starts and ends. */
const RUIN_ENDPOINT_TOOLS: ReadonlySet<ToolId> = new Set<ToolId>([
  'civ_gondola_line', 'civ_cable_car_line', 'civ_funicular_line', 'civ_road_tunnel', 'civ_rail_tunnel',
]);
import type { RoadStampHost } from '../roadStamps.ts';
import type { WorldState } from '../engine.ts';

function isBeachPaintTool(tool: ToolId): boolean {
  return tool === 'paint_beach';
}

export type ToolPreviewHost = WorldContext & RoadStampHost & Pick<
  WorldState,
  'tiles' | 'civs' | 'units' | 'totalTicks' | 'chosenCivId' | 'infiniteMana' | 'activeBridgeKind' | 'activeDecreeRotation' | 'activeMusterRole' | 'activeParkCapStyle' | 'activePlazaBrushSize' | 'activeReuseTarget' | 'activeRoadStyle' | 'activeZoneDensity' | 'aerialLines' | 'autoApproveTunnels' | 'terraformBrushRadius' | 'sculptRadius' | 'deityAspect' | 'getChosenCiv' | 'getEffectiveDecreeRotation' | 'canAutoInterchangeAt' | 'isMusterRoleUnlocked'
> & {
  sculptStroke: { key: string; centres: Coord[] } | null;
  allUnderViaduct: (coords: Coord[]) => boolean;
  canOverwriteCellWithDecree: (cell: Tile, chosenId: number, st?: StructureType) => boolean;
  canPlaceDecreeAt: (t: Tile, st: StructureType) => boolean;
  canPlaceMultiTileAt: (ox: number, oy: number, mw: number, mh: number, st: StructureType, rot?: 0 | 1 | 2 | 3) => boolean;
  canPlaceViaductStation: (t: Tile) => boolean;
  canZoneTile: (t: Tile, allowSingleReplace?: boolean) => boolean;
  cellsBuiltOn: (tool: ToolId, coords: Coord[], opts?: ToolApplyOptions) => Coord[];
  depositRefusal: (tool: ToolId, coords: Coord[]) => string | null;
  eraAllows: (st: StructureType) => boolean;
  footprintUnderViaduct: (ox: number, oy: number, mw: number, mh: number, st?: StructureType) => boolean;
  getBoundingRect: (coords: Coord[]) => { ox: number; oy: number; mw: number; mh: number };
  getToolZoneCategory: (tool: ToolId) => ZoneCategory;
  keptCemeteryReason: (coords: Coord[]) => string | null;
  lotScaleSuffix: (st: StructureType, mw: number, mh: number) => string;
  makeSmiteClearPredicate: (chosenId: number, ugMask?: UndergroundClearMask) => (t: Tile) => boolean;
  passesUnderExpressway: (t: Tile, roadStyle: RoadStyle, prev: Coord | undefined, next: Coord | undefined) => boolean;
  placementVeto: (st: StructureType, x: number, y: number, w?: number, h?: number) => string | null;
  previewToolBase: (tool: ToolId, coords: Coord[], opts?: ToolApplyOptions) => ToolPreviewDetails;
  previewToolDetails: (tool: ToolId, coords: Coord[], opts?: ToolApplyOptions) => ToolPreviewDetails;
  resolveDecreeStructure: (tool: ToolId, t: Tile) => StructureType;
  resolveNextZoneDensity: (t: Tile, targetZone: Exclude<ZoneCategory, "none">, single: boolean) => ZoneDensity;
  roadMaxLevel: () => number;
  viaductInTheWay: (t: Tile, st: StructureType) => boolean;
  withTwinRamps: (coords: Coord[]) => Coord[];
  wouldClearUnexploredRuin: (tool: ToolId, coords: Coord[], opts?: ToolApplyOptions) => boolean;
};

export function computeDragTilesInWorld(
  host: ToolPreviewHost,
    tool: ToolId,
    start: Coord,
    end: Coord,
    opts?: { flipBend?: boolean; blockGrid?: boolean; straightLock?: boolean; allowDiagonal?: boolean }
  ): Coord[] {
    const def = TOOL_DEFS[tool];
    if (!inBounds(end.x, end.y)) return [];

    // [feat-worldgen-terraform] Sculpt brushes preview the whole brush footprint and remember the stroke for apply.
    if (isSculptTool(tool) || isBeachPaintTool(tool)) {
      const centres = strokeCentres(inBounds(start.x, start.y) ? start : end, end);
      const fp = brushFootprint(centres, host.sculptRadius);
      host.sculptStroke = { key: sculptFootprintKey(fp), centres };
      return fp.map((p) => ({ x: p % MAP_SIZE, y: Math.floor(p / MAP_SIZE) }));
    }
    // [/feat-worldgen-terraform]

    if (isRoadStampTool(tool)) {
      if (tool === 'civ_avenue_tram_corridor' && (start.x !== end.x || start.y !== end.y)) {
        // Fall through to L-trace drag corridor below
      } else {
        return computeRoadStampCoords(tool, end, host.activeDecreeRotation);
      }
    }

    if (
      tool === 'civ_interchange_t' ||
      tool === 'civ_interchange_clover' ||
      tool === 'civ_grand_central_3x3' ||
      tool === 'civ_grand_central_4x4'
    ) {
      const sz = tool === 'civ_interchange_clover' || tool === 'civ_grand_central_4x4' ? 4 : 3;
      const footprint: Coord[] = [];
      for (let dy = 0; dy < sz; dy++) {
        for (let dx = 0; dx < sz; dx++) {
          if (inBounds(end.x + dx, end.y + dy)) footprint.push({ x: end.x + dx, y: end.y + dy });
        }
      }
      return footprint;
    }

    if (tool === 'civ_gondola_line' || tool === 'civ_cable_car_line') {
      return traceAerialChord(start, end);
    }

    if (tool === 'civ_funicular_line' || tool === 'civ_road_tunnel' || tool === 'civ_rail_tunnel') {
      const adx = Math.abs(end.x - start.x);
      const ady = Math.abs(end.y - start.y);
      const axisEnd = adx >= ady ? { x: end.x, y: start.y } : { x: start.x, y: end.y };
      const sx = Math.sign(axisEnd.x - start.x);
      const sy = Math.sign(axisEnd.y - start.y);
      const linePts: Coord[] = [];
      let cx = start.x;
      let cy = start.y;
      while (true) {
        if (inBounds(cx, cy)) linePts.push({ x: cx, y: cy });
        if (cx === axisEnd.x && cy === axisEnd.y) break;
        cx += sx;
        cy += sy;
      }
      return linePts;
    }

    const endTile = host.tiles[end.y]?.[end.x];
    const resolvedEndSt = endTile ? host.resolveDecreeStructure(tool, endTile) : 'none';
    const effRot =
      endTile && resolvedEndSt !== 'none'
        ? host.getEffectiveDecreeRotation(resolvedEndSt, end.x, end.y, 1, 1)
        : host.activeDecreeRotation;
    const fixedDims = getFixedMultiTileDims(resolvedEndSt, effRot);
    if (fixedDims && (!isMultiTile2x1Base(resolvedEndSt) || (start.x === end.x && start.y === end.y))) {
      const footprint: Coord[] = [];
      for (let dy = 0; dy < fixedDims.h; dy++) {
        for (let dx = 0; dx < fixedDims.w; dx++) {
          if (inBounds(end.x + dx, end.y + dy)) {
            footprint.push({ x: end.x + dx, y: end.y + dy });
          }
        }
      }
      return footprint;
    }

    if (isMultiTile2x2(resolvedEndSt)) {
      const footprint: Coord[] = [];
      if (start.x === end.x && start.y === end.y) {
        for (let dy = 0; dy <= 1; dy++) {
          for (let dx = 0; dx <= 1; dx++) {
            if (inBounds(end.x + dx, end.y + dy)) {
              footprint.push({ x: end.x + dx, y: end.y + dy });
            }
          }
        }
        return footprint;
      }
      const mw = clamp(Math.abs(end.x - start.x) + 1, 2, 4);
      const mh = clamp(Math.abs(end.y - start.y) + 1, 2, 4);
      const ox = end.x >= start.x ? start.x : start.x - mw + 1;
      const oy = end.y >= start.y ? start.y : start.y - mh + 1;
      for (let dy = 0; dy < mh; dy++) {
        for (let dx = 0; dx < mw; dx++) {
          if (inBounds(ox + dx, oy + dy)) {
            footprint.push({ x: ox + dx, y: oy + dy });
          }
        }
      }
      return footprint;
    }

    if (isSizableDecreeTool(tool)) {
      if (tool === 'civ_metro') {
        const startTile = host.tiles[start.y]?.[start.x];
        if (startTile && (startTile.structure === 'road' || startTile.structure === 'pedestrian_street')) {
          return [{ x: end.x, y: end.y }];
        }
      }
      if (start.x === end.x && start.y === end.y) {
        return [{ x: end.x, y: end.y }];
      }
      const maxDim = isSizableLandfillTool(tool) ? LANDFILL_MAX_LOT_DIM : 4;
      const mw = clamp(Math.abs(end.x - start.x) + 1, 1, maxDim);
      const mh = clamp(Math.abs(end.y - start.y) + 1, 1, maxDim);
      const ox = end.x >= start.x ? start.x : start.x - mw + 1;
      const oy = end.y >= start.y ? start.y : start.y - mh + 1;
      const footprint: Coord[] = [];
      for (let dy = 0; dy < mh; dy++) {
        for (let dx = 0; dx < mw; dx++) {
          if (inBounds(ox + dx, oy + dy)) {
            footprint.push({ x: ox + dx, y: oy + dy });
          }
        }
      }
      return footprint;
    }

    if (
      tool === 'civ_highway' ||
      tool === 'civ_el_rail' ||
      tool === 'civ_hsr' ||
      ((tool === 'civ_road' || tool === 'civ_rail' || tool === 'civ_subway') && (opts?.straightLock || opts?.allowDiagonal))
    ) {
      return planCorridorDrag(host as unknown as WorldState, {
        tool,
        start,
        end,
        flipBend: opts?.flipBend,
        straightLock: opts?.straightLock,
        blockRing: opts?.blockGrid,
        allowDiagonal: opts?.allowDiagonal,
        roadStyle: host.activeRoadStyle,
        bridgeKind: host.activeBridgeKind,
        autoApproveTunnels: host.autoApproveTunnels,
      }).coords;
    }

    if (
      tool === 'civ_road' ||
      tool === 'civ_rail' ||
      tool === 'civ_subway' ||
      tool === 'civ_wall' ||
      tool === 'civ_aqueduct' ||
      tool === 'civ_plaza' ||
      tool === 'civ_canal' ||
      tool === 'civ_seawall' ||
      tool === 'civ_flood_dam' ||
      tool === 'civ_avenue_tram_corridor' ||
      tool === 'civ_sunken_highway' ||
      tool === 'civ_park_cap' ||
      tool === 'civ_bike_lane'
    ) {
      // Shift+Drag with Road stamps a clean perimeter city-block rectangle
      if (tool === 'civ_road' && opts?.blockGrid && (start.x !== end.x || start.y !== end.y)) {
        const minX = clamp(Math.min(start.x, end.x), 0, MAP_SIZE - 1);
        const maxX = clamp(Math.max(start.x, end.x), 0, MAP_SIZE - 1);
        const minY = clamp(Math.min(start.y, end.y), 0, MAP_SIZE - 1);
        const maxY = clamp(Math.max(start.y, end.y), 0, MAP_SIZE - 1);
        const ring: Coord[] = [];
        const seen = new Set<string>();
        const pushRing = (px: number, py: number) => {
          const k = `${px},${py}`;
          if (!seen.has(k)) {
            seen.add(k);
            ring.push({ x: px, y: py });
          }
        };
        for (let x = minX; x <= maxX; x++) pushRing(x, minY);
        for (let y = minY; y <= maxY; y++) pushRing(maxX, y);
        for (let x = maxX; x >= minX; x--) pushRing(x, maxY);
        for (let y = maxY; y >= minY; y--) pushRing(minX, y);
        return ring.slice(0, 128);
      }

      let effEnd = end;
      const adx = Math.abs(end.x - start.x);
      const ady = Math.abs(end.y - start.y);
      if (opts?.straightLock) {
        effEnd = adx >= ady ? { x: end.x, y: start.y } : { x: start.x, y: end.y };
      } else if (Math.max(adx, ady) >= 3 && Math.min(adx, ady) === 1) {
        effEnd = adx > ady ? { x: end.x, y: start.y } : { x: start.x, y: end.y };
      }

      const traceL = (horizontalFirst: boolean): Coord[] => {
        const pts: Coord[] = [];
        const seen = new Set<string>();
        const pushPt = (px: number, py: number): void => {
          const key = `${px},${py}`;
          if (inBounds(px, py) && !seen.has(key)) {
            seen.add(key);
            pts.push({ x: px, y: py });
          }
        };
        const walkX = (yFixed: number): void => {
          const sx = Math.sign(effEnd.x - start.x);
          let x = start.x;
          while (true) {
            pushPt(x, yFixed);
            if (x === effEnd.x) break;
            x += sx;
          }
        };
        const walkY = (xFixed: number): void => {
          const sy = Math.sign(effEnd.y - start.y);
          let y = start.y;
          while (true) {
            pushPt(xFixed, y);
            if (y === effEnd.y) break;
            y += sy;
          }
        };
        if (horizontalFirst) {
          walkX(start.y);
          walkY(effEnd.x);
        } else {
          walkY(start.x);
          walkX(effEnd.y);
        }
        return pts.slice(0, 120);
      };

      const expandPlazaBrush = (pts: Coord[]): Coord[] => {
        if (tool !== 'civ_plaza' || host.activePlazaBrushSize <= 1) return pts;
        const b = host.activePlazaBrushSize;
        const brushed: Coord[] = [];
        const bSeen = new Set<string>();
        for (let i = 0; i < pts.length; i++) {
          const p = pts[i];
          for (let dy = 0; dy < b; dy++) {
            for (let dx = 0; dx < b; dx++) {
              const bx = p.x + dx;
              const by = p.y + dy;
              if (!inBounds(bx, by)) continue;
              const k = `${bx},${by}`;
              if (!bSeen.has(k)) {
                bSeen.add(k);
                brushed.push({ x: bx, y: by });
              }
            }
          }
        }
        return brushed.slice(0, 144);
      };

      const pH = traceL(true);
      if (start.x === effEnd.x || start.y === effEnd.y) return expandPlazaBrush(pH);
      const pV = traceL(false);
      if (tool !== 'civ_road') {
        return expandPlazaBrush(opts?.flipBend ? pV : pH);
      }
      const scorePath = (pts: Coord[]): number => {
        let s = 0;
        for (const c of pts) {
          const t = host.tiles[c.y]?.[c.x];
          if (!t) continue;
          if (t.structure === 'road' || t.structure === 'bridge' || t.structure === 'gate') s += 4;
          else if (t.structure === 'none' && t.elevation > 0 && t.elevation < 3) {
            s += wouldCreateRoad2x2(host.tiles, c.x, c.y) ? -5 : 1;
          } else if (t.structure === 'none' && t.elevation === 0) {
            s -= 1;
          } else if (t.elevation >= 3) {
            s -= 2;
          } else {
            s -= 3;
          }
        }
        return s;
      };
      const preferVertical = scorePath(pV) > scorePath(pH);
      const useVertical = opts?.flipBend ? !preferVertical : preferVertical;
      return useVertical ? pV : pH;
    }

    if (def.category === 'terraform') {
      const r = host.terraformBrushRadius;
      if (start.x === end.x && start.y === end.y) {
        if (r === 0) return [{ x: end.x, y: end.y }];
        const pts: Coord[] = [];
        for (let dy = -r; dy <= r; dy++) {
          for (let dx = -r; dx <= r; dx++) {
            const px = end.x + dx;
            const py = end.y + dy;
            if (inBounds(px, py)) pts.push({ x: px, y: py });
          }
        }
        return pts;
      }
      if (tool === 'carve_river') {
        const pts: Coord[] = [];
        const seen = new Set<string>();
        const steps = Math.max(Math.abs(end.x - start.x), Math.abs(end.y - start.y), 1);
        for (let s = 0; s <= steps && pts.length < 160; s++) {
          const cx = Math.round(start.x + ((end.x - start.x) * s) / steps);
          const cy = Math.round(start.y + ((end.y - start.y) * s) / steps);
          for (let dy = -r; dy <= r; dy++) {
            for (let dx = -r; dx <= r; dx++) {
              const px = cx + dx;
              const py = cy + dy;
              const key = `${px},${py}`;
              if (inBounds(px, py) && !seen.has(key)) {
                seen.add(key);
                pts.push({ x: px, y: py });
              }
            }
          }
        }
        return pts;
      }
      const minX = clamp(Math.min(start.x, end.x) - r, 0, MAP_SIZE - 1);
      const maxX = clamp(Math.max(start.x, end.x) + r, 0, MAP_SIZE - 1);
      const minY = clamp(Math.min(start.y, end.y) - r, 0, MAP_SIZE - 1);
      const maxY = clamp(Math.max(start.y, end.y) + r, 0, MAP_SIZE - 1);
      const pts: Coord[] = [];
      for (let y = minY; y <= maxY && pts.length < 180; y++) {
        for (let x = minX; x <= maxX && pts.length < 180; x++) {
          pts.push({ x, y });
        }
      }
      return pts;
    }

    if (def.dragLine && !(start.x === end.x && start.y === end.y && def.brushRadius > 0)) {
      const minX = clamp(Math.min(start.x, end.x), 0, MAP_SIZE - 1);
      const maxX = clamp(Math.max(start.x, end.x), 0, MAP_SIZE - 1);
      const minY = clamp(Math.min(start.y, end.y), 0, MAP_SIZE - 1);
      const maxY = clamp(Math.max(start.y, end.y), 0, MAP_SIZE - 1);
      const limit = tool.startsWith('zone_') ? 256 : 100;
      const pts: Coord[] = [];
      for (let y = minY; y <= maxY && pts.length < limit; y++) {
        for (let x = minX; x <= maxX && pts.length < limit; x++) {
          pts.push({ x, y });
        }
      }
      return pts;
    }

    if (def.brushRadius > 0) {
      return computeAreaDisc(end, def.brushRadius);
    }

    return [{ x: end.x, y: end.y }];
  }

export function getToolZoneCategoryInWorld(_host: ToolPreviewHost, tool: ToolId): ZoneCategory {
    if (tool === 'zone_res') return 'residential';
    if (tool === 'zone_com') return 'commercial';
    if (tool === 'zone_ind') return 'industrial';
    if (tool === 'zone_mixed') return 'mixed';
    return 'none';
  }

export function canZoneTileInWorld(host: ToolPreviewHost, t: Tile, allowSingleReplace = false): boolean {
    if (t.terrain === 'lava' || t.elevation <= 0 || t.elevation > 3) return false;
    const chosen = host.getChosenCiv();
    if (!host.canOverwriteCellWithDecree(t, chosen.id)) return false;
    if (isElevatedDeckOverhead(t, host.tiles)) return false;
    if (t.structure === 'none' || t.structure === 'ruins') return true;
    if (t.structure === 'aqueduct' && isWaterPipeEra(chosen.era)) return true;
    if (ZONE_PROTECTED_INFRASTRUCTURE.has(t.structure)) return false;
    if (ZONE_REDEVELOPABLE_STRUCTURES.has(t.structure)) {
      // Farms and granaries have no intrinsic RCI category, so hand-placed ones (player decree, AI civic build,
      // map gen) sit on unzoned land. Drag-zoning leaves unzoned farms/granaries alone unless clicked directly.
      if (!allowSingleReplace && t.zone === 'none' && getStructureZoneCategory(t.structure) === 'none') return false;
      return true;
    }
    return true;
  }

export function resolveNextZoneDensityInWorld(
  host: ToolPreviewHost,
    t: Tile,
    targetZone: Exclude<ZoneCategory, 'none'>,
    single: boolean
  ): ZoneDensity {
    if (single && t.zone === targetZone) {
      if (host.activeZoneDensity > t.zoneDensity) return host.activeZoneDensity;
      if (t.zoneDensity < 3) return (t.zoneDensity + 1) as ZoneDensity;
    }
    return host.activeZoneDensity;
  }

  /**
   * Why a deposit decree refuses `coords`. The Mill / Mine decree never builds over a coal seam or an oil field (that
   * would erase it), alone or inside a dragged lot, and names the deposit it met first. The Coal Mine decree builds on
   * nothing but a seam, so it is refused when no tile of the drag holds one (with the oil message if the drag holds a
   * field); the Oil Derrick decree likewise needs a field. The Refinery and Hunting Lodge decrees never build over a
   * seam or a field either (they name them and say to build beside). Null for any other tool, or when the drag has
   * what the tool needs. Every placement path of a structure that must not erase a deposit asks this one question:
   * the single-tile decree loop, the dragged lot branches of `applyToolToTiles` and of `previewToolDetails`, and the
   * preview of one tile.
   */
export function depositRefusalInWorld(host: ToolPreviewHost, tool: ToolId, coords: Coord[]): string | null {
    if (
      tool !== 'civ_industry' &&
      tool !== 'civ_coal_mine' &&
      tool !== 'civ_oil_derrick' &&
      tool !== 'civ_refinery' &&
      tool !== 'civ_hunting_lodge' // [feat-resource-deposits-fish-game]
    ) {
      return null;
    }
    let anySeam = false;
    let anyField = false;
    let firstReserved: Tile | null = null;
    for (const c of coords) {
      const t = host.tiles[c.y]?.[c.x];
      if (!t) continue;
      if (isCoalSeam(t)) anySeam = true;
      else if (isOilField(t)) anyField = true;
      if (!firstReserved && isReservedDeposit(t)) firstReserved = t;
    }
    if (tool === 'civ_coal_mine') {
      if (anySeam) return null;
      return anyField ? OIL_FIELD_PROTECTED_MESSAGE : COAL_MINE_NEEDS_SEAM_MESSAGE;
    }
    if (tool === 'civ_oil_derrick') return anyField ? null : OIL_DERRICK_NEEDS_FIELD_MESSAGE;
    if (!firstReserved) return null;
    if (tool === 'civ_refinery') {
      return isOilField(firstReserved) ? REFINERY_ON_OIL_FIELD_MESSAGE : REFINERY_ON_COAL_SEAM_MESSAGE;
    }
    if (tool === 'civ_hunting_lodge') {
      return isOilField(firstReserved) ? HUNTING_LODGE_ON_OIL_FIELD_MESSAGE : HUNTING_LODGE_ON_COAL_SEAM_MESSAGE;
    }
    return isOilField(firstReserved) ? OIL_FIELD_PROTECTED_MESSAGE : COAL_SEAM_PROTECTED_MESSAGE;
  }

export function resolveDecreeStructureInWorld(host: ToolPreviewHost, tool: ToolId, t: Tile): StructureType {
    const chosen = host.getChosenCiv();
    if (tool === 'civ_road') {
      if (t.elevation > 0 && t.structure === 'wall' && t.ownerCivId === chosen.id) return 'gate';
      if (t.structure === 'drawbridge') return 'drawbridge';
      if (t.structure === 'canal' && (chosen.era >= 2 || host.infiniteMana)) return 'drawbridge';
      return t.elevation === 0 ? 'bridge' : 'road';
    }
    if (tool === 'civ_rail') {
      return t.elevation === 0 ? 'rail_bridge' : 'rail_track';
    }
    if (tool === 'civ_train_station' || tool === 'civ_viaduct_station') return 'train_station';
    if (tool === 'civ_house') return 'house';
    if (tool === 'civ_townhouse') return 'townhouse';
    if (tool === 'civ_villa') return 'villa';
    if (tool === 'civ_apartment') return 'apartment';
    if (tool === 'civ_farm') return 'farm';
    if (tool === 'civ_workshop') return 'workshop';
    if (tool === 'civ_warehouse') return 'warehouse';
    if (tool === 'civ_factory') return 'factory';
    if (tool === 'civ_shrine') return 'shrine';
    if (tool === 'civ_wonder') return 'wonder';
    if (tool === 'civ_tavern') return 'tavern';
    if (tool === 'civ_bank') return 'bank';
    if (tool === 'civ_emporium') return 'emporium';
    if (tool === 'civ_office') return 'office_tower';
    if (tool === 'civ_wall') {
      if (t.elevation > 0 && t.structure === 'road' && (t.ownerCivId === null || t.ownerCivId === chosen.id)) {
        return 'gate';
      }
      return 'wall';
    }
    if (tool === 'civ_academy') return 'academy';
    if (tool === 'civ_library') return 'library';
    if (tool === 'civ_campus_dorm') return 'campus_dorm';
    if (tool === 'civ_science_hall') return 'science_hall';
    if (tool === 'civ_campus_quad') return 'campus_quad';
    if (tool === 'civ_campus_field') return 'campus_field';
    if (tool === 'civ_student_union') return 'student_union';
    if (tool === 'civ_lecture_hall') return 'lecture_hall';
    if (tool === 'civ_campus_chapel') return 'campus_chapel';
    if (tool === 'civ_forge') return 'forge';
    if (tool === 'civ_culture') return 'amphitheater';
    if (tool === 'civ_arcane') return 'mage_tower';
    if (tool === 'civ_aqueduct') return 'aqueduct';
    if (tool === 'civ_granary') return 'granary';
    if (tool === 'civ_hospital') return 'hospital';
    if (tool === 'civ_cemetery') return 'cemetery';
    if (tool === 'civ_crematorium') return 'crematorium';
    if (tool === 'civ_homeless_shelter') return 'homeless_shelter';
    if (tool === 'civ_cell_tower') return 'cell_tower';
    if (tool === 'civ_fiber_hub') return 'fiber_hub';
    if (tool === 'civ_prison') return 'prison';
    if (tool === 'civ_rehab_center') return 'rehab_center';
    if (tool === 'civ_early_warning_radar') return 'early_warning_radar';
    if (tool === 'civ_tsunami_buoy') return 'tsunami_buoy';
    if (tool === 'civ_emergency_shelter') return 'emergency_shelter';
    if (tool === 'civ_gate') return 'gate';
    if (tool === 'civ_outpost') return 'town_hall';
    if (tool === 'civ_airdock') return 'airdock';
    if (tool === 'civ_park') return 'park';
    if (tool === 'civ_power') return 'power_plant';
    if (tool === 'civ_transit') return 'transit_depot';
    if (tool === 'civ_metro') return 'metro_station';
    if (tool === 'civ_fire') return 'fire_station';
    if (tool === 'civ_police') return 'police_station';
    if (tool === 'civ_sanitation') return 'recycling_center';
    if (tool === 'civ_school') return 'school';
    if (tool === 'civ_high_school') return 'high_school';
    if (tool === 'civ_university') return 'university';
    if (tool === 'civ_quay') return 'quay';
    if (tool === 'civ_plaza') return 'pedestrian_street';
    if (tool === 'civ_stadium') return 'stadium';
    if (tool === 'civ_opera') return 'opera_house';
    if (tool === 'civ_biodome') return 'botanical_dome';
    if (tool === 'civ_manor') return 'mayors_manor';
    if (tool === 'civ_mayors_statue') return 'mayors_statue';
    if (tool === 'civ_sovereign_monument') return 'sovereign_monument';
    if (tool === 'civ_fishing_wharf') return 'fishing_wharf';
    if (tool === 'civ_cannery') return 'cannery';
    if (tool === 'civ_sawmill') return 'sawmill';
    if (tool === 'civ_paper_mill') return 'paper_mill';
    if (tool === 'civ_ore_extractor') return 'ore_extractor';
    if (tool === 'civ_grand_bakery') return 'grand_bakery';
    if (tool === 'civ_printing_press_works') return 'printing_press_works';
    if (tool === 'civ_mega_gigafactory') return 'mega_gigafactory';
    if (tool === 'civ_commemorative_plaza') return 'commemorative_plaza';
    if (tool === 'civ_grand_central') return 'grand_central';
    if (tool === 'civ_exchange') return 'stock_exchange';
    if (tool === 'civ_spaceport') return 'spaceport';
    // The seam itself is checked in canPlaceDecreeAt, so the era gate and refusal text still name the Coal Mine.
    if (tool === 'civ_coal_mine') return 'coal_mine';
    if (tool === 'civ_oil_derrick') return 'oil_derrick';
    // A coal seam or oil field is never built over: 'none' builds nothing, and the caller says why (depositRefusal).
    if (tool === 'civ_refinery') return isReservedDeposit(t) ? 'none' : 'refinery';
    // Same for the Hunting Lodge: it stands on open ground, never on a deposit. [feat-resource-deposits-fish-game]
    if (tool === 'civ_hunting_lodge') return isReservedDeposit(t) ? 'none' : 'hunting_lodge';
    if (tool === 'civ_industry') {
      // A mine needs a real stone or gold-ore deposit (a bare hill gets a lumber mill), and a coal seam or oil field is
      // kept for its own decree: 'none' builds nothing, and the caller says why (depositRefusal).
      if (isReservedDeposit(t)) return 'none';
      return hasStoneDeposit(t) ? 'mine' : 'lumber_camp';
    }
    if (tool === 'civ_market') {
      const hasWaterNeighbor = [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
      ].some(([dx, dy]) => inBounds(t.x + dx, t.y + dy) && host.tiles[t.y + dy][t.x + dx].elevation === 0);
      return hasWaterNeighbor ? 'dock' : 'market';
    }
    if (tool === 'civ_barracks') return 'barracks';
    if (tool === 'civ_defense') return 'watchtower';
    if (tool === 'civ_citadel') return 'citadel';
    if (tool === 'civ_sea_fort') return 'sea_fort';
    if (tool === 'civ_ferry_terminal') return 'ferry_terminal';
    if (tool === 'civ_cargo_seaport') return 'cargo_seaport';
    if (tool === 'civ_canal') return 'canal';
    if (tool === 'civ_drawbridge') return 'drawbridge';
    if (tool === 'civ_solar_colossus') return 'solar_colossus';
    if (tool === 'civ_poseidon_harbor') return 'poseidon_harbor';
    if (tool === 'civ_titan_foundry') return 'titan_foundry';
    if (tool === 'civ_world_tree_sanctum') return 'world_tree_sanctum';
    if (tool === 'civ_highway_ramp') return 'highway_ramp';
    if (tool === 'civ_interchange_t' || tool === 'civ_interchange_clover') return 'highway_interchange';
    if (tool === 'civ_roundabout') return 'roundabout';
    if (tool === 'civ_toll_booth') return 'toll_booth';
    if (tool === 'civ_parking') return 'parking_garage';
    if (tool === 'civ_transit_portal') return 'transit_portal';
    if (tool === 'civ_freight_depot') return 'freight_depot';
    if (tool === 'civ_substation') return 'substation';
    if (tool === 'civ_courthouse') return 'courthouse';
    if (tool === 'civ_post_office') return 'post_office';
    if (tool === 'civ_war_memorial') return 'war_memorial';
    if (tool === 'civ_museum') return 'museum';
    if (tool === 'civ_arena') return 'arena';
    if (tool === 'civ_art_museum') return 'art_museum';
    if (tool === 'civ_natural_history_museum') return 'natural_history_museum';
    if (tool === 'civ_jazz_club') return 'jazz_club';
    if (tool === 'civ_izakaya_alley') return 'izakaya_alley';
    if (tool === 'civ_rooftop_bar') return 'rooftop_bar';
    if (tool === 'civ_karaoke_tower') return 'karaoke_tower';
    if (tool === 'civ_nightclub') return 'nightclub';
    if (tool === 'civ_cabaret_theater') return 'cabaret_theater';
    if (tool === 'civ_night_market') return 'night_market';
    if (tool === 'civ_neon_casino') return 'neon_casino';
    if (tool === 'civ_pool_hall') return 'pool_hall';
    if (tool === 'civ_card_room') return 'card_room';
    if (tool === 'civ_gay_bar') return 'gay_bar';
    if (tool === 'civ_bistro') return 'bistro';
    if (tool === 'civ_grocer') return 'grocer';
    if (tool === 'civ_taproom') return 'taproom';
    if (tool === 'civ_cocktail_bar') return 'cocktail_bar';
    if (tool === 'civ_boutique_arcade') return 'boutique_arcade';
    if (tool === 'civ_department_store') return 'department_store';
    if (tool === 'civ_food_plant') return 'food_plant';
    if (tool === 'civ_brewery') return 'brewery';
    if (tool === 'civ_furniture_mill') return 'furniture_mill';
    if (tool === 'civ_textile_plant') return 'textile_plant';
    if (tool === 'civ_electronics_plant') return 'electronics_plant';
    if (tool === 'civ_business_park') return 'business_park';
    if (tool === 'civ_showroom') return 'showroom';
    if (tool === 'civ_data_center') return 'data_center';
    if (tool === 'civ_logistics_hub') return 'logistics_hub';
    if (tool === 'civ_pharma_lab') return 'pharma_lab';
    if (tool === 'civ_auto_plant') return 'auto_plant';
    if (tool === 'civ_campsite') return 'campsite';
    if (tool === 'civ_naturist_camp') return 'naturist_camp';
    if (tool === 'civ_beach_resort') return 'beach_resort';
    if (tool === 'civ_zoo') return 'zoo';
    if (tool === 'civ_theme_park_gate') return 'theme_park_gate';
    if (tool === 'civ_roller_coaster') return 'roller_coaster';
    if (tool === 'civ_ferris_wheel') return 'ferris_wheel';
    if (tool === 'civ_water_park') return 'water_park';
    if (tool === 'civ_theme_plaza') return 'theme_plaza';
    if (tool === 'civ_regional_airport') return 'regional_airport';
    if (tool === 'civ_international_airport') return 'international_airport';
    if (tool === 'civ_cruise_terminal') return 'cruise_terminal';
    if (tool === 'civ_tour_bus_depot') return 'tour_bus_depot';
    if (tool === 'civ_grand_hotel') return 'grand_hotel';
    // [feat-aviation]
    if (tool === 'civ_airfield') return 'airfield';
    if (tool === 'civ_control_tower') return 'control_tower';
    if (tool === 'civ_air_terminal') return 'air_terminal';
    if (tool === 'civ_hangar') return 'hangar';
    if (tool === 'civ_jet_bridge') return 'jet_bridge';
    // [/feat-aviation]
    // [feat-city-gameplay-infra]
    if (tool === 'civ_canal_footbridge') return 'canal_footbridge';
    if (tool === 'civ_water_taxi_stop') return 'water_taxi_stop';
    if (tool === 'civ_seawall') return 'seawall';
    if (tool === 'civ_flood_dam') return 'flood_dam';
    if (tool === 'civ_cargo_quay') return 'cargo_quay';
    if (tool === 'civ_gantry_crane') return 'gantry_crane';
    if (tool === 'civ_rail_transfer_yard') return 'rail_transfer_yard';
    if (tool === 'civ_container_yard') return 'container_yard';
    if (tool === 'civ_cruise_pier') return 'cruise_pier';
    // [feat-living-waterfronts]
    if (tool === 'civ_reserve_lodge') return 'reserve_lodge';
    if (tool === 'civ_nature_boardwalk') return 'nature_boardwalk';
    if (tool === 'civ_wildlife_enclosure') return 'wildlife_enclosure';
    if (tool === 'civ_coastal_aquarium') return 'coastal_aquarium';
    if (tool === 'civ_shore_boardwalk') return 'shore_boardwalk';
    if (tool === 'civ_arcade_pier') return 'arcade_pier';
    if (tool === 'civ_marina_berth') return 'marina_berth';
    if (tool === 'civ_yacht_club') return 'yacht_club';
    // [/feat-living-waterfronts]
    if (
      tool === 'civ_interchange_diamond' ||
      tool === 'civ_interchange_trumpet' ||
      tool === 'civ_interchange_stack' ||
      tool === 'civ_interchange_ddi'
    ) {
      return 'highway_interchange';
    }
    if (tool === 'civ_roundabout_grand') return 'roundabout';
    if (tool === 'civ_avenue_tram_corridor') return 'road';
    if (tool === 'civ_steel_mill') return 'steel_mill';
    if (tool === 'civ_semiconductor_fab') return 'semiconductor_fab';
    // [/feat-city-gameplay-infra]
    // [feat-transit-engineering]
    if (tool === 'civ_gondola_station') return 'gondola_station';
    if (tool === 'civ_funicular_station') return 'funicular_station';
    if (tool === 'civ_grand_central_3x3' || tool === 'civ_grand_central_4x4') return 'grand_central_hall';
    if (tool === 'civ_transit_hub') return 'transit_hub';
    if (tool === 'civ_ferry_transit_hub') return 'ferry_transit_hub';
    if (tool === 'civ_bike_share') return 'bike_share_dock';
    // [/feat-transit-engineering]
    if (tool === 'civ_lighthouse') return 'lighthouse';
    if (tool === 'civ_cathedral') return 'cathedral';
    if (tool === 'civ_observation_tower') return 'observation_tower';
    if (tool === 'civ_service_plaza') return 'service_plaza';
    if (tool === 'civ_gas_plant') return 'gas_plant';
    if (tool === 'civ_wind_turbine') return 'wind_turbine';
    if (tool === 'civ_solar_farm') return 'solar_farm';
    if (tool === 'civ_nuclear_plant') return 'nuclear_plant';
    if (tool === 'civ_offshore_wind') return 'offshore_wind';
    if (tool === 'civ_heliostat_tower') return 'heliostat_tower';
    if (tool === 'civ_hydro_dam') return 'hydro_dam';
    if (tool === 'civ_battery_park') return 'battery_park';
    if (tool === 'civ_eco_arcology') return 'eco_arcology';
    if (tool === 'civ_water_well') return 'water_well';
    if (tool === 'civ_water_pump') return 'water_pump';
    if (tool === 'civ_water_tower') return 'water_tower';
    if (tool === 'civ_water_treatment') return 'water_treatment';
    if (tool === 'civ_sewage_outfall') return 'sewage_outfall';
    if (tool === 'civ_sewage_plant') return 'sewage_plant';
    if (tool === 'civ_landfill') return 'landfill';
    if (tool === 'civ_incinerator') return 'incinerator';
    if (tool === 'civ_compost') return 'compost_yard';
    if (tool === 'civ_plasma_waste') return 'plasma_gasifier';
    if (tool === 'civ_neighborhood_clinic') return 'neighborhood_clinic';
    if (tool === 'civ_medical_research_center') return 'medical_research_center';
    if (tool === 'civ_emergency_ops_center') return 'emergency_ops_center';
    if (tool === 'civ_fire_aviation_base') return 'fire_aviation_base';
    if (tool === 'civ_police_hq') return 'police_hq';
    if (tool === 'civ_ski_resort') return 'ski_resort';
    if (tool === 'civ_thermal_spa') return 'thermal_spa';
    if (tool === 'civ_hilltop_observatory') return 'hilltop_observatory';
    if (tool === 'civ_broadcast_tower') return 'broadcast_tower';
    if (tool === 'civ_embassy') return 'embassy';
    if (tool === 'civ_convention_center') return 'convention_center';
    if (tool === 'civ_vineyard') return 'vineyard';
    if (tool === 'civ_orchard') return 'orchard';
    if (tool === 'civ_fishery_cannery') return 'fishery_cannery';
    if (tool === 'civ_vertical_farm') return 'vertical_farm';
    if (tool === 'civ_desalination_plant') return 'desalination_plant';
    if (tool === 'civ_tidal_surge_barrier') return 'tidal_surge_barrier';
    if (tool === 'civ_fusion_reactor') return 'fusion_reactor';
    if (tool === 'civ_cinema') return 'cinema';
    if (tool === 'civ_aquatics_center') return 'aquatics_center';
    if (tool === 'civ_public_bathhouse') return 'public_bathhouse';
    if (tool === 'civ_botanical_conservatory') return 'botanical_conservatory';
    if (tool === 'civ_hospital_ambulance_bay') return 'hospital_ambulance_bay';
    if (tool === 'civ_hospital_research_wing') return 'hospital_research_wing';
    if (tool === 'civ_hospital_helipad') return 'hospital_helipad';
    if (tool === 'civ_school_sports_field') return 'school_sports_field';
    if (tool === 'civ_school_library_annex') return 'school_library_annex';
    if (tool === 'civ_fire_extra_bay') return 'fire_extra_bay';
    if (tool === 'civ_fire_hazmat_unit') return 'fire_hazmat_unit';
    if (tool === 'civ_landfill_sorting_plant') return 'landfill_sorting_plant';
    if (tool === 'civ_highway') return t.structure === 'none' ? 'road' : t.structure;
    if (tool === 'civ_el_rail') return t.structure === 'none' ? 'rail_track' : t.structure;
    if (tool === 'civ_bus_stop' || tool === 'civ_tram_stop' || tool === 'civ_tour_bus_stop') return t.structure;
    return 'none';
  }

export function previewToolCostInWorld(
  host: ToolPreviewHost,
    tool: ToolId,
    coords: Coord[]
  ): { totalFaith: number; validTiles: number; label: string } {
    const d = host.previewToolDetails(tool, coords);
    return { totalFaith: d.totalFaith, validTiles: d.validTiles, label: d.label };
  }

export function previewToolDetailsInWorld(host: ToolPreviewHost, tool: ToolId, coords: Coord[], opts?: ToolApplyOptions): ToolPreviewDetails {
    const details = host.previewToolBase(tool, coords, opts);
    if (details.validTiles > 0 && host.wouldClearUnexploredRuin(tool, coords, opts)) details.warning = RUIN_LOSS_WARNING;
    return details;
  }

  /** Would this click or drag bulldoze, build over or reshape an unexplored ruin? Asked for the warning before it. */
export function wouldClearUnexploredRuinInWorld(host: ToolPreviewHost, tool: ToolId, coords: Coord[], opts?: ToolApplyOptions): boolean {
    const def = TOOL_DEFS[tool];
    if (coords.length === 0 || def.category === 'blessing' || def.category === 'wrath') return false;
    if (RUIN_KEEPING_TOOLS.has(tool)) return false;
    const chosenId = host.chosenCivId;
    const ruinAt = (c: Coord): Tile | null => {
      const t = host.tiles[c.y]?.[c.x];
      return t && isUnexploredRuin(t) && (t.ownerCivId === null || t.ownerCivId === chosenId) ? t : null;
    };
    if (def.category === 'terraform') {
      // Only ground that sinks to water or rises into a mountain takes the building with it (elements.ts).
      const anchor = host.tiles[coords[0].y]?.[coords[0].x]?.elevation ?? 1;
      return coords.some((c) => {
        const t = ruinAt(c);
        if (!t) return false;
        if (tool === 'carve_river') return t.elevation > 0 || t.terrain !== 'water';
        if (tool === 'lower_land') return t.elevation === 1;
        if (tool === 'raise_land') return t.elevation >= 2 && t.elevation < 4;
        return tool === 'level_terrain' && anchor === 0 && t.elevation !== 0 && t.terrain !== 'lava';
      });
    }
    if (tool === 'smite_clear') {
      if (opts?.undergroundOnly) return false;
      const isClearable = host.makeSmiteClearPredicate(chosenId);
      // A pipe or a raised deck comes off first and leaves the ruin standing.
      return coords.some((c) => {
        const t = ruinAt(c);
        return t !== null && isClearable(t) && !t.waterPipe && !t.elevatedDeck;
      });
    }
    return host.cellsBuiltOn(tool, coords, opts).some((c) => ruinAt(c) !== null);
  }

  /**
   * The cells a build tool writes over, which can be more than the ones under the pointer: a large building covers
   * its whole lot, a sunken expressway takes the lane beside it, and a ramp on a two-lane highway brings its twin.
   */
export function cellsBuiltOnInWorld(host: ToolPreviewHost, tool: ToolId, coords: Coord[], opts?: ToolApplyOptions): Coord[] {
    if (isRoadStampTool(tool)) {
      return previewRoadStamp(host, tool, coords, host.activeDecreeRotation, opts?.isDrag).validCoords;
    }
    // Both ask what applying asks, so the warning and the build cannot drift apart.
    if (tool === 'civ_sunken_highway') {
      return planSunkenHighwayDrag(host.tiles, host.chosenCivId, coords).tiles.map((p) => p.coord);
    }
    if (tool === 'civ_highway_ramp') return host.withTwinRamps(coords);
    if (coords.length !== 1) {
      // Aerial lines and tunnels only build at the two ends of the drag: they pass over or under everything between.
      return RUIN_ENDPOINT_TOOLS.has(tool) ? [coords[0], coords[coords.length - 1]] : coords;
    }
    const { x, y } = coords[0];
    let w = 1;
    let h = 1;
    if (tool === 'civ_grand_central_3x3' || tool === 'civ_interchange_t') w = h = 3;
    else if (tool === 'civ_grand_central_4x4' || tool === 'civ_interchange_clover') w = h = 4;
    else {
      const t = host.tiles[y]?.[x];
      const st = t ? host.resolveDecreeStructure(tool, t) : 'none';
      if (st !== 'none') {
        const dims = getFixedMultiTileDims(st, host.getEffectiveDecreeRotation(st, x, y, 1, 1));
        if (dims) ({ w, h } = dims);
        else if (isMultiTile2x2(st)) w = h = 2;
      }
    }
    const cells: Coord[] = [];
    for (let dy = 0; dy < h; dy++) for (let dx = 0; dx < w; dx++) cells.push({ x: x + dx, y: y + dy });
    return cells;
  }

export function previewToolBaseInWorld(host: ToolPreviewHost, tool: ToolId, coords: Coord[], opts?: ToolApplyOptions): ToolPreviewDetails {
    const def = TOOL_DEFS[tool];
    const emptyDetails =(label = '', totalFaith = 0, validTiles = 0): ToolPreviewDetails => ({
      totalFaith,
      woodCost: 0,
      stoneCost: 0,
      goldCost: 0,
      housingDelta: 0,
      jobsDelta: 0,
      validTiles,
      label,
    });

    if (tool === 'inspect' || tool === 'pan' || tool === 'command_units') {
      return emptyDetails('');
    }
    // [feat-living-waterfronts] Paint Beach costs gold per tile painted; the preview shows the brush's upper bound
    if (isBeachPaintTool(tool)) {
      const gold = host.infiniteMana ? 0 : coords.length * def.goldCost;
      return { ...emptyDetails(gold > 0 ? `Paint Beach (${gold} 🪙 at most)` : 'Paint Beach', 0, coords.length), goldCost: gold };
    }
    // [/feat-living-waterfronts]
    if (isRoadStampTool(tool)) {
      return previewRoadStamp(host, tool, coords, host.activeDecreeRotation, opts?.isDrag).details;
    }
    if (
      def.category === 'terraform' ||
      def.category === 'blessing' ||
      def.category === 'wrath' ||
      tool === 'rally_banner'
    ) {
      // Miracles cost what the Patron discount makes them cost; terraforming is never discounted
      let faith =
        def.category === 'blessing' || def.category === 'wrath'
          ? miracleFaithCost(host.getChosenCiv(), tool)
          : def.faithCost;
      if (tool === 'summon_avatar') {
        const chosen = host.getChosenCiv();
        const activeAvatar = host.units.find(
          (u) => u.civId === chosen.id && u.role === 'avatar' && u.hp > 0
        );
        if (activeAvatar) faith = 0;
      }
      const recharging = host.infiniteMana ? 0 : miracleRechargeRemaining(host.civs, tool, host.totalTicks);
      if (recharging > 0) return emptyDetails(`⏳ ${miracleCooldownMessage(tool, recharging)}`, faith, 0);
      const price = faith > 0 && !host.infiniteMana ? `${faith} ⚡` : 'Free';
      // Terraforming leaves kept cemeteries alone (elements.ts): count those tiles out and say so before the click.
      const kept = coords
        .map((c) => terraformKeepReason(host.tiles, tool, host.tiles[c.y]?.[c.x]))
        .filter((r): r is string => r !== null);
      const valid = coords.length - kept.length;
      const nothingToDo = kept.length > 0 && valid === 0;
      return emptyDetails(
        kept.length === 0 ? price : nothingToDo ? kept[0] : `${price} · ${kept[0]}`,
        host.infiniteMana || nothingToDo ? 0 : faith,
        valid
      );
    }

    if (tool === 'smite_clear') {
      const ugMask = opts?.undergroundOnly;
      // Preview and apply share one predicate, so the count is exactly what a click will clear. Apply costs no Faith.
      const isClearable = host.makeSmiteClearPredicate(host.getChosenCiv().id, ugMask);
      const hits = coords.map((c) => host.tiles[c.y]?.[c.x]).filter((t) => isClearable(t));
      const clearable = hits.length;
      if (ugMask) {
        const onlySubway = Boolean(ugMask.subway && !ugMask.water && !ugMask.tunnels);
        if (clearable === 0) {
          return emptyDetails(
            onlySubway ? 'No Subway Tunnel here · Surface Safe' : 'No underground layer here · Surface Safe',
            0,
            0
          );
        }
        let subwayHits = 0;
        let boreHits = 0;
        let pipeHits = 0;
        for (const t of hits) {
          if (ugMask.subway && (t!.subwayTunnel || t!.hasSubwayStation || t!.structure === 'metro_station')) {
            subwayHits++;
          } else if (ugMask.tunnels && (t!.tunnelTube || t!.isTunnel)) {
            boreHits++;
          } else if (ugMask.water && t!.waterPipe) {
            pipeHits++;
          }
        }
        const unit =
          subwayHits === clearable
            ? clearable === 1
              ? 'Subway Tunnel'
              : 'Subway Tunnels'
            : pipeHits === clearable
              ? clearable === 1
                ? 'Water Pipe'
                : 'Water Pipes'
              : boreHits === clearable
                ? clearable === 1
                  ? 'Road/Rail Bore'
                  : 'Road/Rail Bores'
                : clearable === 1
                  ? 'Underground Tile'
                  : 'Underground Tiles';
        return emptyDetails(`Erase ${clearable} ${unit} · Surface Safe`, 0, clearable);
      }
      const viaducts = hits.filter((t) => t!.structure !== 'none' && (isViaductOverhead(t, host.tiles) || isHsrDeck(t))).length;
      const decks = hits.filter((t) => isHighwayOverpass(t)).length;
      const parkCaps = hits.filter((t) => Boolean(t!.sunkenHighway && t!.parkCapStyle)).length;
      // When every hit only loses its raised deck or Big Dig park cap, say so, so the player sees the ground is safe
      const raised =
        parkCaps === clearable
          ? ['Park Cap only', 'park caps only']
          : viaducts === clearable
            ? ['Viaduct only', 'viaduct tiles only']
            : decks === clearable
              ? ['Highway deck only', 'highway deck tiles only']
              : viaducts + decks === clearable
                ? ['Raised deck only', 'raised deck tiles only']
                : null;
      const label =
        clearable === 0
          ? (host.keptCemeteryReason(coords) ?? 'Nothing to clear')
          : !raised
            ? `${clearable} tiles · Free`
            : clearable === 1
              ? `${raised[0]} · Free`
              : `${clearable} ${raised[1]} · Free`;
      return emptyDetails(label, 0, clearable);
    }

    if (tool === 'civ_muster') {
      const chosen = host.getChosenCiv();
      const target = coords[coords.length - 1];
      const t = target ? host.tiles[target.y]?.[target.x] : undefined;
      const mDef = MUSTER_ROLE_DEFS[host.activeMusterRole];
      const gate = host.isMusterRoleUnlocked(chosen.id, host.activeMusterRole);
      const needsWater = host.activeMusterRole === 'warship';
      const hasAdjWater =
        t !== undefined &&
        (isNavigableWater(t) ||
          [
            [1, 0],
            [-1, 0],
            [0, 1],
            [0, -1],
          ].some(
            ([dx, dy]) =>
              inBounds(t.x + dx, t.y + dy) &&
              isNavigableWater(host.tiles[t.y + dy]?.[t.x + dx])
          ));
      const valid =
        gate.unlocked &&
        t !== undefined &&
        t.terrain !== 'lava' &&
        t.elevation < 3 &&
        (t.ownerCivId === null || t.ownerCivId === chosen.id) &&
        (!needsWater || hasAdjWater) &&
        (host.activeMusterRole === 'auto' || needsWater || t.elevation > 0);
      return {
        totalFaith: 0,
        woodCost: 0,
        stoneCost: 0,
        goldCost: valid && !host.infiniteMana ? mDef.goldCost : 0,
        housingDelta: 0,
        jobsDelta: 0,
        validTiles: valid ? 1 : 0,
        label: !gate.unlocked
          ? gate.reason
          : valid
            ? host.infiniteMana
              ? `Free ${mDef.shortLabel}`
              : `${mDef.shortLabel} · ${mDef.foodCost}🌾 ${mDef.goldCost}🪙`
            : needsWater
              ? 'Click water or coastal Dock'
              : 'Blocked',
      };
    }

    if (tool === 'zone_dezone') {
      const chosen = host.getChosenCiv();
      const removable = coords.filter((c) => {
        const t = host.tiles[c.y]?.[c.x];
        return (
          t &&
          t.zone !== 'none' &&
          (t.ownerCivId === null || t.ownerCivId === chosen.id || t.structure === 'none')
        );
      }).length;
      return emptyDetails(
        removable > 0 ? `Clear ${removable} zone(s)` : 'No zone here',
        0,
        removable
      );
    }

    if (tool === 'zone_res' || tool === 'zone_com' || tool === 'zone_ind' || tool === 'zone_mixed') {
      const targetZone = host.getToolZoneCategory(tool);
      if (targetZone === 'none') return emptyDetails('');
      const chosenCiv = host.getChosenCiv();
      const single = coords.length === 1;
      let zoneable = 0;
      let expectedHousing = 0;
      let expectedJobs = 0;
      for (const c of coords) {
        const t = host.tiles[c.y]?.[c.x];
        if (!t || !host.canZoneTile(t, single)) continue;
        const nextDensity = host.resolveNextZoneDensity(t, targetZone, single);
        if (t.zone === targetZone && t.zoneDensity === nextDensity) continue;
        zoneable++;
        if (targetZone === 'residential') {
          const resSt = nextDensity === 3 ? 'apartment' : nextDensity === 2 ? 'townhouse' : 'house';
          expectedHousing += STRUCTURE_DEFS[resSt].housing + (eraWeight(chosenCiv.era) - 1) * (resSt === 'apartment' ? 4 : 2);
        } else if (targetZone === 'commercial') {
          const comSt = nextDensity === 3 ? 'emporium' : nextDensity === 2 ? 'bank' : 'market';
          expectedJobs += jobsProvidedBy(comSt, 1);
        } else if (targetZone === 'mixed') {
          const mixedSt =
            nextDensity === 3 && chosenCiv.era >= 3
              ? 'mixed_tower'
              : nextDensity >= 2 && chosenCiv.era >= 2
                ? 'mixed_block'
                : 'shophouse';
          expectedHousing +=
            STRUCTURE_DEFS[mixedSt].housing +
            (eraWeight(chosenCiv.era) - 1) * (mixedSt === 'mixed_tower' ? 4 : mixedSt === 'mixed_block' ? 3 : 2);
          expectedJobs += jobsProvidedBy(mixedSt, 1);
        } else {
          const indSt = nextDensity === 3 ? 'factory' : nextDensity === 2 ? 'warehouse' : 'workshop';
          expectedJobs += jobsProvidedBy(indSt, 1);
        }
      }
      const roman =
        host.activeZoneDensity === 1 ? 'I' : host.activeZoneDensity === 2 ? 'II' : 'III';
      return {
        totalFaith: 0,
        woodCost: 0,
        stoneCost: 0,
        goldCost: 0,
        housingDelta: expectedHousing,
        jobsDelta: expectedJobs,
        validTiles: zoneable,
        label:
          zoneable > 0
            ? `${zoneable} lot(s) · Tier ${roman} (Free)`
            : host.allUnderViaduct(coords)
              ? VIADUCT_BLOCK_REASON
              : (host.keptCemeteryReason(coords) ?? 'Blocked / Unchanged'),
      };
    }

    if (tool === 'paint_district') {
      const chosen = host.getChosenCiv();
      const paintable = coords.filter((c) => {
        const t = host.tiles[c.y]?.[c.x];
        return (
          t &&
          t.elevation > 0 &&
          t.elevation < 3 &&
          (t.ownerCivId === null || t.ownerCivId === chosen.id)
        );
      }).length;
      return emptyDetails(
        paintable > 0 ? `Paint District (${paintable})` : 'Select dry friendly land',
        0,
        paintable
      );
    }

    if (tool === 'erase_district') {
      const clearable = coords.filter((c) => Boolean(host.tiles[c.y]?.[c.x]?.districtId)).length;
      return emptyDetails(
        clearable > 0 ? `Clear District (${clearable})` : 'No district here',
        0,
        clearable
      );
    }

    if (tool === 'civ_subway') {
      const chosen = host.getChosenCiv();
      if (!host.infiniteMana && chosen.era < getToolMinEra('civ_subway')) {
        return emptyDetails(`Requires ${ERA_DEFS[getToolMinEra('civ_subway')].name}`);
      }
      let valid = 0;
      for (const c of coords) {
        const t = host.tiles[c.y]?.[c.x];
        if (!t || t.terrain === 'lava' || t.subwayTunnel) continue;
        if (t.ownerCivId !== null && t.ownerCivId !== chosen.id) continue;
        valid++;
      }
      return {
        totalFaith: 0,
        woodCost: host.infiniteMana ? 0 : valid * def.woodCost,
        stoneCost: host.infiniteMana ? 0 : valid * def.stoneCost,
        goldCost: host.infiniteMana ? 0 : valid * def.goldCost,
        housingDelta: 0,
        jobsDelta: 0,
        validTiles: valid,
        label: valid > 0 ? `${valid} Subway Tunnel(s)` : 'Already Tunneled',
      };
    }

    if (coords.length === 0) {
      return emptyDetails('Blocked', host.infiniteMana ? 0 : def.faithCost, 0);
    }

    const chosen = host.getChosenCiv();
    const calcSingleTileHousing = (st: StructureType): number => {
      let cap = STRUCTURE_DEFS[st]?.housing ?? 0;
      if (cap <= 0) return 0;
      if (st === 'house' || st === 'townhouse' || st === 'villa') {
        cap += (eraWeight(chosen.era) - 1) * 2;
      } else if (st === 'apartment') {
        cap += (eraWeight(chosen.era) - 1) * 4;
      }
      return cap;
    };

    if (tool === 'civ_el_rail') {
      const minEra = getToolMinEra('civ_el_rail');
      if (!host.infiniteMana && chosen.era < minEra) return emptyDetails(`Requires ${ERA_DEFS[minEra].name}`);
      const plan = planElRailDrag(host.tiles, coords, chosen.id);
      if (plan.blocked) return emptyDetails(`Blocked: ${plan.blocked.reason}`);
      const n = plan.build.length;
      const cost = host.infiniteMana ? { wood: 0, stone: 0, gold: 0 } : plan.cost;
      const afford = chosen.wood >= cost.wood && chosen.stone >= cost.stone && chosen.gold >= cost.gold;
      const okValid = Boolean(opts?.ignoreAffordability) || afford;
      return {
        totalFaith: 0,
        woodCost: cost.wood,
        stoneCost: cost.stone,
        goldCost: cost.gold,
        housingDelta: 0,
        jobsDelta: 0,
        validTiles: okValid ? n : 0,
        label: n === 0 ? 'Nothing to build' : afford ? `${n} Elevated Rail` : `Can't afford ${n} Elevated Rail`,
      };
    }

    if (tool === 'civ_highway') {
      const needEra = 2;
      const minOk = host.infiniteMana || chosen.era >= needEra;
      if (!minOk) return emptyDetails(`Requires Age ${needEra}`, 0, 0);
      const dirs = new Map(
        coords.map((c, i) => {
          const next = coords[i + 1];
          const prev = coords[i - 1];
          const dir = next
            ? stepToCardinalDir8(next.x - c.x, next.y - c.y)
            : prev
              ? stepToCardinalDir8(c.x - prev.x, c.y - prev.y)
              : 2;
          return [c, dir] as const;
        })
      );
      if (elRailInHighwayPath(host.tiles, coords, (c) => dirs.get(c)!)) {
        return emptyDetails('Blocked: Elevated Rail in the way', 0, 0);
      }
      let validCount = 0;
      for (let i = 0; i < coords.length; i++) {
        const c = coords[i];
        const next = coords[i + 1];
        const prev = coords[i - 1];
        const dir = next
          ? stepToCardinalDir8(next.x - c.x, next.y - c.y)
          : prev
            ? stepToCardinalDir8(c.x - prev.x, c.y - prev.y)
            : 2;
        const pOff = partnerOffsetFor(dir);
        const tA = host.tiles[c.y]?.[c.x];
        const tB = host.tiles[c.y + pOff.y]?.[c.x + pOff.x];
        if (canStampElevatedDeckTile(tA, chosen.id) || canStampElevatedDeckTile(tB, chosen.id)) {
          validCount++;
        }
      }
      return {
        totalFaith: 0,
        woodCost: host.infiniteMana ? 0 : validCount * 4,
        stoneCost: host.infiniteMana ? 0 : validCount * 10,
        goldCost: host.infiniteMana ? 0 : validCount * 10,
        housingDelta: 0,
        jobsDelta: 0,
        validTiles: validCount,
        label: validCount > 0 ? `${validCount} El-Highway` : 'Blocked',
      };
    }

    if (tool === 'civ_bus_stop' || tool === 'civ_tram_stop' || tool === 'civ_tour_bus_stop') {
      const stopKind: 'bus' | 'tram' | 'tour_bus' =
        tool === 'civ_tram_stop' ? 'tram' : tool === 'civ_tour_bus_stop' ? 'tour_bus' : 'bus';
      if (stopKind === 'tram' && !host.infiniteMana && chosen.era < getToolMinEra('civ_tram_stop')) {
        return emptyDetails('Requires Brass/Age II+', 0, 0);
      }
      if (stopKind === 'tour_bus' && !host.infiniteMana && chosen.era < Math.max(2, getToolMinEra('civ_tour_bus_stop'))) {
        return emptyDetails('Requires Brass/Age II+', 0, 0);
      }
      const validStops = coords.filter((c) => {
        const t = host.tiles[c.y]?.[c.x];
        if (!t) return false;
        if (stopKind === 'tram') return isTramStopTile(t);
        return t.structure === 'road' || t.structure === 'bridge' || t.structure === 'roundabout';
      }).length;
      const stopLabel = stopKind === 'tram' ? 'Tram' : stopKind === 'tour_bus' ? 'Tour Bus' : 'Bus';
      return {
        totalFaith: 0,
        woodCost: host.infiniteMana ? 0 : validStops * def.woodCost,
        stoneCost: host.infiniteMana ? 0 : validStops * def.stoneCost,
        goldCost: host.infiniteMana ? 0 : validStops * def.goldCost,
        housingDelta: 0,
        jobsDelta: validStops,
        validTiles: validStops,
        label: validStops > 0 ? `${validStops} ${stopLabel} Stop` : stopKind === 'tram' ? 'Place on a ground road' : 'Place on Road/Bridge',
      };
    }

    if (tool === 'civ_hsr') {
      const minEra = getToolMinEra('civ_hsr');
      if (!host.infiniteMana && chosen.era < minEra) return emptyDetails(`Requires ${ERA_DEFS[minEra].name}`);
      const plan = planHsrDrag(host.tiles, coords, chosen.id);
      if (plan.blocked) return emptyDetails(`Blocked: ${plan.blocked.reason}`);
      const n = plan.build.length;
      const cost = host.infiniteMana ? { wood: 0, stone: 0, gold: 0 } : plan.cost;
      const afford = chosen.wood >= cost.wood && chosen.stone >= cost.stone && chosen.gold >= cost.gold;
      const okValid = Boolean(opts?.ignoreAffordability) || afford;
      return {
        totalFaith: 0,
        woodCost: cost.wood,
        stoneCost: cost.stone,
        goldCost: cost.gold,
        housingDelta: 0,
        jobsDelta: 0,
        validTiles: okValid ? n : 0,
        label: n === 0 ? 'Nothing to build' : afford ? `${n} Bullet Rail` : `Can't afford ${n} Bullet Rail`,
      };
    }

    if (tool === 'civ_gondola_line' || tool === 'civ_cable_car_line' || tool === 'civ_funicular_line') {
      const minEra = getToolMinEra(tool);
      if (!host.infiniteMana && chosen.era < minEra) return emptyDetails(`Requires ${ERA_DEFS[minEra].name}`);
      const kind: AerialLineKind =
        tool === 'civ_cable_car_line' ? 'cable_car' : tool === 'civ_funicular_line' ? 'funicular' : 'gondola';
      const start = coords[0];
      const end = coords[coords.length - 1];
      const plan = validateAerialLineDrag(host.tiles, chosen.id, kind, start, end, host.aerialLines);
      if (!plan.valid) return emptyDetails(plan.reason ?? 'Invalid aerial line');
      const cost = host.infiniteMana ? { wood: 0, stone: 0, gold: 0 } : plan.cost;
      const afford = chosen.wood >= cost.wood && chosen.stone >= cost.stone && chosen.gold >= cost.gold;
      const okValid = Boolean(opts?.ignoreAffordability) || afford;
      return {
        totalFaith: 0,
        woodCost: cost.wood,
        stoneCost: cost.stone,
        goldCost: cost.gold,
        housingDelta: 0,
        jobsDelta: (plan.placeStartStation ? 2 : 0) + (plan.placeEndStation ? 2 : 0),
        validTiles: okValid ? plan.spanTiles : 0,
        label: afford
          ? `${kind === 'funicular' ? 'Funicular' : kind === 'cable_car' ? 'Cable Car' : 'Gondola'} (${plan.spanTiles} tiles)`
          : `Can't afford (${cost.wood}🪵 ${cost.stone}🪨 ${cost.gold}🪙)`,
      };
    }

    if (tool === 'civ_road_tunnel' || tool === 'civ_rail_tunnel') {
      const minEra = getToolMinEra(tool);
      if (!host.infiniteMana && chosen.era < minEra) return emptyDetails(`Requires ${ERA_DEFS[minEra].name}`);
      const kind = tool === 'civ_rail_tunnel' ? 'rail' : 'road';
      const plan = planExplicitTunnelBore(host.tiles, chosen.id, kind, coords[0], coords[coords.length - 1]);
      if (!plan.valid) return emptyDetails(plan.reason ?? 'Invalid tunnel bore');
      const cost = host.infiniteMana ? { wood: 0, stone: 0, gold: 0 } : plan.cost;
      const afford = chosen.wood >= cost.wood && chosen.stone >= cost.stone && chosen.gold >= cost.gold;
      const okValid = Boolean(opts?.ignoreAffordability) || afford;
      const len = plan.interior.length + 2;
      const kindLabel = plan.boreKind === 'underwater' ? 'Underwater' : 'Mountain';
      return {
        totalFaith: 0,
        woodCost: cost.wood,
        stoneCost: cost.stone,
        goldCost: cost.gold,
        housingDelta: 0,
        jobsDelta: 0,
        validTiles: okValid ? len : 0,
        label: afford
          ? `${kindLabel} ${kind === 'rail' ? 'Rail' : 'Road'} Tunnel (${len})`
          : `Can't afford tunnel`,
      };
    }

    if (tool === 'civ_sunken_highway') {
      const minEra = getToolMinEra('civ_sunken_highway');
      if (!host.infiniteMana && chosen.era < minEra) return emptyDetails(`Requires ${ERA_DEFS[minEra].name}`);
      const plan = planSunkenHighwayDrag(host.tiles, chosen.id, coords);
      if (!plan.valid) return emptyDetails(plan.reason ?? 'Blocked');
      const cost = host.infiniteMana ? { wood: 0, stone: 0, gold: 0 } : plan.cost;
      const afford = chosen.wood >= cost.wood && chosen.stone >= cost.stone && chosen.gold >= cost.gold;
      const okValid = Boolean(opts?.ignoreAffordability) || afford;
      return {
        totalFaith: 0,
        woodCost: cost.wood,
        stoneCost: cost.stone,
        goldCost: cost.gold,
        housingDelta: 0,
        jobsDelta: 0,
        validTiles: okValid ? plan.tiles.length : 0,
        label: afford ? `${plan.tiles.length} Sunken Hwy` : `Can't afford Sunken Hwy`,
      };
    }

    if (tool === 'civ_park_cap') {
      const minEra = getToolMinEra('civ_park_cap');
      if (!host.infiniteMana && chosen.era < minEra) return emptyDetails(`Requires ${ERA_DEFS[minEra].name}`);
      let capCount = 0;
      let excCount = 0;
      for (const c of coords) {
        const res = canApplyParkCap(host.tiles[c.y]?.[c.x], chosen.id, host.activeParkCapStyle);
        if (res.ok) {
          capCount++;
          if (res.needsExcavate) excCount++;
        }
      }
      const capDef = TOOL_DEFS.civ_park_cap;
      const sunkenDef = TOOL_DEFS.civ_sunken_highway;
      const wCost = host.infiniteMana ? 0 : capCount * capDef.woodCost + excCount * sunkenDef.woodCost;
      const sCost = host.infiniteMana ? 0 : capCount * capDef.stoneCost + excCount * sunkenDef.stoneCost;
      const gCost = host.infiniteMana ? 0 : capCount * capDef.goldCost + excCount * sunkenDef.goldCost;
      const afford = chosen.wood >= wCost && chosen.stone >= sCost && chosen.gold >= gCost;
      const okValid = Boolean(opts?.ignoreAffordability) || afford;
      return {
        totalFaith: 0,
        woodCost: wCost,
        stoneCost: sCost,
        goldCost: gCost,
        housingDelta: 0,
        jobsDelta: 0,
        validTiles: okValid ? capCount : 0,
        label:
          capCount === 0
            ? 'Snap onto Sunken or Surface Highway'
            : afford
              ? `${capCount} ${PARK_CAP_STYLE_DEFS[host.activeParkCapStyle].label}`
              : `Can't afford Park Cap`,
      };
    }

    if (tool === 'civ_adapt_reuse') {
      const first = coords[0];
      const targetTile = first ? host.tiles[first.y]?.[first.x] : undefined;
      const check = playerReuseCheck(host, chosen, targetTile, host.activeReuseTarget);
      if (!check.ok) {
        const concise = check.reason.startsWith('Only old warehouses')
          ? 'Click an old warehouse, workshop, or mill'
          : check.reason;
        return {
          totalFaith: 0,
          woodCost: 0,
          stoneCost: 0,
          goldCost: 0,
          housingDelta: 0,
          jobsDelta: 0,
          validTiles: 0,
          label: concise,
        };
      }
      const defTarget = STRUCTURE_DEFS[check.target];
      const fee = host.infiniteMana ? 0 : check.fee;
      const { w, h } = getMultiTileSize(check.origin);
      const area = w * h;
      const previewEra = Math.min(3, Math.max(defTarget.minEra, chosen.era)) as EraId;
      let housingDelta = 0;
      for (let dy = 0; dy < h; dy++) {
        for (let dx = 0; dx < w; dx++) {
          const cell = host.tiles[check.origin.y + dy]?.[check.origin.x + dx];
          if (!cell) continue;
          housingDelta += tileHousingCapacity({
            ...cell,
            structure: check.target,
            structureEra: previewEra,
            level: 1,
            buildProgress: 100,
            vacantSince: undefined,
          });
        }
      }
      return {
        totalFaith: 0,
        woodCost: 0,
        stoneCost: 0,
        goldCost: fee,
        housingDelta,
        jobsDelta: jobsProvidedBy(check.target, 1) * area,
        validTiles: 1,
        label: `Adapt → ${defTarget.label}`,
      };
    }

    if (tool === 'civ_bike_lane') {
      const minEra = getToolMinEra('civ_bike_lane');
      if (!host.infiniteMana && chosen.era < minEra) return emptyDetails(`Requires ${ERA_DEFS[minEra].name}`);
      let validCount = 0;
      for (const c of coords) {
        const res = canPaintBikeLane(host.tiles[c.y]?.[c.x], chosen.id);
        if (res.action === 'paint' || res.action === 'new_greenway') validCount++;
      }
      const wCost = host.infiniteMana ? 0 : validCount * def.woodCost;
      const gCost = host.infiniteMana ? 0 : validCount * def.goldCost;
      const afford = chosen.wood >= wCost && chosen.gold >= gCost;
      const okValid = Boolean(opts?.ignoreAffordability) || afford;
      return {
        totalFaith: 0,
        woodCost: wCost,
        stoneCost: 0,
        goldCost: gCost,
        housingDelta: 0,
        jobsDelta: 0,
        validTiles: okValid ? validCount : 0,
        label: validCount === 0 ? 'Paint over Streets, Bridges or Canals' : `${validCount} Bike Lane`,
      };
    }

    if (tool === 'civ_grand_central_3x3' || tool === 'civ_grand_central_4x4') {
      const sz = tool === 'civ_grand_central_4x4' ? 4 : 3;
      const minEra = getToolMinEra(tool);
      if (!host.infiniteMana && chosen.era < minEra) return emptyDetails(`Requires ${ERA_DEFS[minEra].name}`);
      const rect = coords.length === 1 ? { ox: coords[0].x, oy: coords[0].y, mw: sz, mh: sz } : host.getBoundingRect(coords);
      const ok = host.canPlaceMultiTileAt(rect.ox, rect.oy, sz, sz, 'grand_central_hall');
      const stDef = STRUCTURE_DEFS.grand_central_hall;
      const mult = sz === 4 ? 1.5 : 1.0;
      return {
        totalFaith: 0,
        woodCost: ok && !host.infiniteMana ? Math.round(stDef.woodCost * mult) : 0,
        stoneCost: ok && !host.infiniteMana ? Math.round(stDef.stoneCost * mult) : 0,
        goldCost: ok && !host.infiniteMana ? Math.round(stDef.goldCost * mult) : 0,
        housingDelta: ok ? stDef.housing : 0,
        jobsDelta: ok ? sz * sz * 3 : 0,
        validTiles: ok ? sz * sz : 0,
        label: ok
          ? `${sz}×${sz} Grand Central Hall`
          : host.footprintUnderViaduct(rect.ox, rect.oy, sz, sz, 'grand_central_hall')
            ? VIADUCT_BLOCK_REASON
            : `Need flat ${sz}×${sz} site`,
      };
    }

    if (tool === 'civ_interchange_t' || tool === 'civ_interchange_clover') {
      const sz = tool === 'civ_interchange_clover' ? 4 : 3;
      const rect = coords.length === 1 ? { ox: coords[0].x, oy: coords[0].y, mw: sz, mh: sz } : host.getBoundingRect(coords);
      const ok = host.canPlaceMultiTileAt(rect.ox, rect.oy, sz, sz, 'highway_interchange');
      const stDef = STRUCTURE_DEFS.highway_interchange;
      const mult = sz === 4 ? 1.5 : 1.0;
      return {
        totalFaith: 0,
        woodCost: ok && !host.infiniteMana ? Math.round(stDef.woodCost * mult) : 0,
        stoneCost: ok && !host.infiniteMana ? Math.round(stDef.stoneCost * mult) : 0,
        goldCost: ok && !host.infiniteMana ? Math.round(stDef.goldCost * mult) : 0,
        housingDelta: 0,
        jobsDelta: 0,
        validTiles: ok ? sz * sz : 0,
        label: ok
          ? `${sz}×${sz} Interchange (R rotates)`
          : host.eraAllows('highway_interchange') && host.footprintUnderViaduct(rect.ox, rect.oy, sz, sz)
            ? VIADUCT_BLOCK_REASON
            : `Need flat ${sz}×${sz} site`,
      };
    }

    const sampleTile = host.tiles[coords[0].y]?.[coords[0].x];
    const sampleSt = sampleTile ? host.resolveDecreeStructure(tool, sampleTile) : 'none';
    const sampleEffRot =
      sampleTile && sampleSt !== 'none'
        ? host.getEffectiveDecreeRotation(sampleSt, sampleTile.x, sampleTile.y, 1, 1)
        : host.activeDecreeRotation;
    const fixedDims = getFixedMultiTileDims(sampleSt, sampleEffRot);

    if (
      fixedDims !== null ||
      isMultiTile2x2(sampleSt) ||
      (isSizableDecreeTool(tool) && coords.length >= 2)
    ) {
      let ox: number;
      let oy: number;
      let mw: number;
      let mh: number;
      let effectiveCoordsLen: number;
      if (fixedDims !== null && coords.length === 1) {
        ox = coords[0].x;
        oy = coords[0].y;
        mw = fixedDims.w;
        mh = fixedDims.h;
        effectiveCoordsLen = mw * mh;
      } else if (isMultiTile2x2(sampleSt) && coords.length === 1) {
        ox = coords[0].x;
        oy = coords[0].y;
        mw = 2;
        mh = 2;
        effectiveCoordsLen = 4;
      } else {
        const rect = host.getBoundingRect(coords);
        ox = rect.ox;
        oy = rect.oy;
        mw = rect.mw;
        mh = rect.mh;
        effectiveCoordsLen = coords.length;
      }
      const origin = host.tiles[oy]?.[ox];
      let st: StructureType = origin ? host.resolveDecreeStructure(tool, origin) : sampleSt;
      if (tool === 'civ_market' && effectiveCoordsLen >= 2) st = 'market';

      const maxDim = st === 'landfill' ? LANDFILL_MAX_LOT_DIM : 4;
      const dimsOk =
        fixedDims !== null && !isMultiTile2x1Base(st)
          ? mw === fixedDims.w && mh === fixedDims.h
          : isMultiTile2x1Base(st)
            ? mw >= 1 && mh >= 1 && mw <= 4 && mh <= 4 && mw * mh >= 2
            : isMultiTile2x2(st)
              ? mw >= 2 && mh >= 2 && mw <= 4 && mh <= 4
              : mw >= 1 && mh >= 1 && mw <= maxDim && mh <= maxDim;
      // a Mill / Mine lot never covers a coal seam or oil field
      const lotDepositRefusal = host.depositRefusal(tool, coords);
      const valid = Boolean(
        !lotDepositRefusal &&
          origin &&
          effectiveCoordsLen === mw * mh &&
          dimsOk &&
          host.canPlaceMultiTileAt(ox, oy, mw, mh, st, sampleEffRot)
      );

      if (!valid) {
        const dispW = isMultiTile2x2(st) ? Math.max(2, mw) : mw;
        const dispH = isMultiTile2x2(st) ? Math.max(2, mh) : mh;
        // Same order of reasons as apply: age and wonder gates first, then a viaduct, then the site itself
        const viaduct = host.eraAllows(st) && host.footprintUnderViaduct(ox, oy, dispW, dispH, st);
        let reasonLabel = viaduct ? VIADUCT_BLOCK_REASON : `Need flat ${dispW}×${dispH} dry site`;
        // [clean-tech] offshore wind / heliostat / battery / eco-arcology: era gate first, then say which rule failed
        if (!viaduct) {
          if ((st === 'eco_arcology' || isServiceExtension(st)) && !host.eraAllows(st)) {
            const rush = getStructureTechNode(st);
            reasonLabel = `Requires ${ERA_DEFS[STRUCTURE_DEFS[st].minEra].name}${rush && chosen.techTreeEnabled ? ` (or Tech: ${rush.name})` : ''}`;
          } else {
            const cleanTechCheck = canPlaceCleanTech(host, st, ox, oy);
            if (!cleanTechCheck.ok) reasonLabel = cleanTechCheck.reason;
          }
          if (st === 'hydro_dam') {
            const hydroCheck = canPlaceHydroDamAt(host.tiles, ox, oy, dispW, dispH, sampleEffRot);
            if (!hydroCheck.ok && hydroCheck.reason) reasonLabel = hydroCheck.reason;
          }
        }
        // [review-fix] say why a piece cannot go on an existing airfield / terminal
        if (!viaduct && (!isServiceExtension(st) || host.eraAllows(st))) {
          for (let dy = 0; dy < dispH; dy++) {
            for (let dx = 0; dx < dispW; dx++) {
              const ct = host.tiles[oy + dy]?.[ox + dx];
              if (ct && airportPieceOverlap(st, ct.structure)) reasonLabel = AIRPORT_OVERLAP_REASON;
              if (ct && seaportPieceOverlap(st, ct.structure)) reasonLabel = SEAPORT_OVERLAP_REASON;
              if (ct && serviceExtensionOverlap(host.tiles, ox + dx, oy + dy, 1, 1, st)) {
                reasonLabel = SERVICE_EXTENSION_OVERLAP_REASON;
              }
            }
          }
          // [feat-living-waterfronts] a reserve or waterfront rule says why this site is refused
          reasonLabel = host.placementVeto(st, ox, oy, mw, mh) ?? reasonLabel;
        }
        if (lotDepositRefusal) reasonLabel = lotDepositRefusal;
        if (isMegaWonder(st)) {
          const mwGate = getMegaWonderUnlockStatus(
            host,
            chosen,
            st,
            chosen.deityAspect ?? host.deityAspect ?? null
          );
          if (!mwGate.unlocked) {
            reasonLabel = mwGate.reason;
          } else if (MEGA_WONDER_DEFS[st].coastal && !viaduct) {
            reasonLabel = `Need coastal ${mw}×${mh} site`;
          }
        } else if (
          (st === 'cargo_seaport' ||
            st === 'cruise_terminal' ||
            st === 'cargo_quay' ||
            st === 'cruise_pier' ||
            st === 'ferry_transit_hub') &&
          !viaduct
        ) {
          const rush = getStructureTechNode(st);
          reasonLabel = !host.eraAllows(st)
            ? `Requires ${ERA_DEFS[STRUCTURE_DEFS[st].minEra].name}${rush && chosen.techTreeEnabled ? ` (or Tech: ${rush.name})` : ''}`
            : `Need coastal ${mw}×${mh} site`;
        }
        return emptyDetails(
          reasonLabel,
          host.infiniteMana ? 0 : isSizableDecreeTool(tool) || isMegaWonder(st) ? def.faithCost : 0,
          0
        );
      }

      const stDef = STRUCTURE_DEFS[st];
      const area = mw * mh;
      const costMult =
        st === 'landfill'
          ? Math.max(0.35, area / 9)
          : (fixedDims !== null && !isMultiTile2x1Base(st)) ||
              (isMultiTile2x1Base(st) && area === 2) ||
              (isMultiTile2x2(st) && mw === 2 && mh === 2)
            ? 1.0
            : isMultiTile2x2(st)
              ? 1 + (area - 4) * 0.35
              : 1 + (area - 1) * 0.6;
      const discount = isMegaWonder(st)
        ? getMegaWonderUnlockStatus(
            host,
            chosen,
            st,
            chosen.deityAspect ?? host.deityAspect ?? null
          ).affinityDiscount
        : 0;
      const woodCost = host.infiniteMana ? 0 : Math.round(stDef.woodCost * costMult * (1 - discount));
      const stoneCost = host.infiniteMana
        ? 0
        : Math.round(stDef.stoneCost * costMult * (1 - discount));
      const goldCost = host.infiniteMana ? 0 : Math.round(stDef.goldCost * costMult * (1 - discount));
      const totalFaith = host.infiniteMana ? 0 : Math.round(def.faithCost * (1 - discount));

      let housingDelta = calcSingleTileHousing(st);
      if (housingDelta > 0 && fixedDims === null && !isMultiTile2x2(st)) {
        const areaBonus = area >= 16 ? 1.32 : area >= 9 ? 1.22 : area >= 4 ? 1.15 : 1.0;
        housingDelta = Math.round(housingDelta * areaBonus) * area;
      }
      const jobRatio = lotAreaRatio(st, mw, mh);
      const fMult =
        jobRatio <= 1 ? 1 : jobRatio * (jobRatio >= 16 ? 1.25 : jobRatio >= 9 ? 1.18 : 1.1);
      const jobsDelta = Math.round(jobsProvidedBy(st, 1) * fMult);

      return {
        totalFaith,
        woodCost,
        stoneCost,
        goldCost,
        housingDelta,
        jobsDelta,
        validTiles: area,
        label: `${mw}×${mh} ${stDef.label}${host.lotScaleSuffix(st, mw, mh)}`,
      };
    }

    // [feat-resource-deposits-fish-game] A Hunting Lodge drag that crosses a coal seam or oil field builds nothing at
    // all (applyToolToTiles refuses the whole drag), so the preview says so instead of counting the bare tiles.
    if (tool === 'civ_hunting_lodge') {
      const lodgeRefusal = host.depositRefusal(tool, coords);
      if (lodgeRefusal) return emptyDetails(lodgeRefusal);
    }

    let valid = 0;
    let woodCost = 0;
    let stoneCost = 0;
    let goldCost = 0;
    let housingDelta = 0;
    let jobsDelta = 0;
    let widenCount = 0;
    let convertCount = 0;
    let sidewalkSubwayCount = 0;
    let underViaduct = false;
    let airportBlocked = false; // [review-fix]
    let seaportBlocked = false;
    let serviceExtBlocked = false;
    let waterfrontVeto: string | null = null; // [feat-living-waterfronts]

    const styleDef = ROAD_STYLE_DEFS[host.activeRoadStyle];

    for (let i = 0; i < coords.length; i++) {
      const c = coords[i];
      const t = host.tiles[c.y]?.[c.x];
      if (!t) continue;
      const st = host.resolveDecreeStructure(tool, t);
      if (tool === 'civ_viaduct_station' ? !host.canPlaceViaductStation(t) : !host.canPlaceDecreeAt(t, st)) {
        underViaduct ||= tool !== 'civ_viaduct_station' && host.viaductInTheWay(t, st);
        airportBlocked ||= airportPieceOverlap(st, t.structure); // [review-fix]
        seaportBlocked ||= seaportPieceOverlap(st, t.structure);
        serviceExtBlocked ||= serviceExtensionOverlap(host.tiles, t.x, t.y, 1, 1, st);
        waterfrontVeto ??= host.placementVeto(st, t.x, t.y, 1, 1); // [feat-living-waterfronts]
        continue;
      }
      const underExpressway =
        tool === 'civ_road' &&
        (st === 'road' || st === 'bridge') &&
        host.passesUnderExpressway(t, host.activeRoadStyle, coords[i - 1], coords[i + 1]);
      if (underExpressway && t.hasOverpass) continue;
      valid++;

      if (st === 'metro_station' && (t.structure === 'road' || t.structure === 'pedestrian_street')) {
        sidewalkSubwayCount++;
        const stDef = STRUCTURE_DEFS.metro_station;
        if (!host.infiniteMana) {
          woodCost += stDef.woodCost;
          stoneCost += stDef.stoneCost;
          goldCost += stDef.goldCost;
        }
        if (!t.hasSubwayStation) jobsDelta += 4;
        continue;
      }

      if (st === 'road' && t.structure === 'road' && getEffectiveRoadStyle(t) === host.activeRoadStyle) {
        widenCount++;
        const nextLevel = Math.min(t.level + 1, host.roadMaxLevel()) as 2 | 3 | 4;
        if (!host.infiniteMana) {
          stoneCost += nextLevel === 2 ? 3 : nextLevel === 3 ? 5 : 8;
          goldCost += nextLevel === 2 ? 3 : nextLevel === 3 ? 6 : 10;
        }
        continue;
      }

      if (st === 'road' || st === 'bridge') {
        if (
          !underExpressway &&
          (t.structure === 'road' || t.structure === 'bridge' || t.structure === 'pedestrian_street')
        ) {
          convertCount++;
        }
        if (!host.infiniteMana) {
          const isBridge = st === 'bridge';
          const isTunnel = !isBridge && t.elevation >= 3;
          const makeOverpass =
            !isBridge &&
            !isTunnel &&
            !underExpressway &&
            corridorMakesOverpass(host.tiles, t, host.activeRoadStyle, coords[i - 1], coords[i + 1]);
          woodCost += isBridge ? styleDef.bridgeWoodCost : styleDef.woodCost;
          stoneCost +=
            (isBridge ? styleDef.bridgeStoneCost : styleDef.stoneCost) +
            (isTunnel ? 4 : makeOverpass ? 3 : 0);
          goldCost +=
            (isBridge ? styleDef.bridgeGoldCost : styleDef.goldCost) +
            (isTunnel ? 3 : makeOverpass ? 2 : 0);
        }
        continue;
      }

      if (st === 'pedestrian_street' && t.structure === 'pedestrian_street') {
        continue;
      }

      if ((st === 'canal' || st === 'canal_footbridge') && t.structure === st) {
        continue;
      }

      const stDef = STRUCTURE_DEFS[st];
      const isRailTunnel = st === 'rail_track' && t.elevation >= 3;
      const extraTunnelStone = isRailTunnel ? 4 : 0;
      if (!host.infiniteMana) {
        woodCost += stDef.woodCost;
        stoneCost += stDef.stoneCost + extraTunnelStone;
        goldCost += stDef.goldCost;
      }
      housingDelta += calcSingleTileHousing(st);
      jobsDelta += jobsProvidedBy(st, 1);
    }

    const blockedEra =
      valid === 0 &&
      tool === 'civ_road' &&
      !host.infiniteMana &&
      styleDef.minEra > chosen.era;
    const blockedExtEra =
      valid === 0 &&
      !host.infiniteMana &&
      (isServiceExtension(sampleSt) || sampleSt === 'ferry_transit_hub') &&
      !host.eraAllows(sampleSt);
    const blockedExtEraLabel = (() => {
      if (!blockedExtEra) return '';
      const rush = getStructureTechNode(sampleSt);
      return `Requires ${ERA_DEFS[STRUCTURE_DEFS[sampleSt].minEra].name}${rush && chosen.techTreeEnabled ? ` (or Tech: ${rush.name})` : ''}`;
    })();
    // An expressway drag that makes a junction also builds (and pays for) its interchange, or says it cannot
    let junctionSuffix = '';
    if (tool === 'civ_road' && host.activeRoadStyle === 'highway' && valid > 0) {
      const forecast = forecastExpresswayJunctions(
        {
          tiles: host.tiles,
          canBuildRoadAt: (t) => {
            const rs = host.resolveDecreeStructure('civ_road', t);
            return (rs === 'road' || rs === 'bridge') && host.canPlaceDecreeAt(t, rs);
          },
          canAutoInterchangeAt: (ox, oy, sz) => host.canAutoInterchangeAt(ox, oy, sz),
          budget: host.infiniteMana
            ? null
            : {
                wood: chosen.wood - woodCost,
                stone: chosen.stone - stoneCost,
                gold: chosen.gold - goldCost,
              },
        },
        coords
      );
      if (!host.infiniteMana) {
        for (const f of forecast) {
          woodCost += f.cost.wood;
          stoneCost += f.cost.stone;
          goldCost += f.cost.gold;
        }
      }
      junctionSuffix = junctionLabelSuffix(forecast);
    }
    const label =
      valid > 0
        ? sidewalkSubwayCount > 0
          ? valid === 1
            ? 'Sidewalk Subway Stn'
            : `${valid} Subway Stn(s)`
          : widenCount > 0 && widenCount === valid
            ? `Widen ${widenCount} road(s)`
            : convertCount > 0 && convertCount === valid
              ? `Convert ${convertCount} → ${styleDef.shortLabel}`
              : widenCount > 0 || convertCount > 0
                ? `${valid} ${styleDef.shortLabel} ops`
                : tool === 'civ_aqueduct'
                  ? isWaterPipeEra(chosen.era)
                    ? `${valid} Water Pipe(s)`
                    : `${valid} Aqueduct(s)`
                  : tool === 'civ_road'
                    ? `${valid} ${styleDef.shortLabel}`
                    : valid === 1
                      ? STRUCTURE_DEFS[sampleSt]?.label || `${valid} blueprint(s)`
                      : `${valid} blueprint(s)`
        : blockedEra
          ? `Requires ${ERA_DEFS[styleDef.minEra].name}`
          : blockedExtEra
            ? blockedExtEraLabel
            : underViaduct && host.eraAllows(sampleSt)
              ? VIADUCT_BLOCK_REASON
              : airportBlocked
                ? AIRPORT_OVERLAP_REASON // [review-fix]
                : seaportBlocked
                  ? SEAPORT_OVERLAP_REASON
                  : serviceExtBlocked
                    ? SERVICE_EXTENSION_OVERLAP_REASON
                    : host.depositRefusal(tool, coords) ?? waterfrontVeto ?? host.keptCemeteryReason(coords) ?? 'Blocked';

    return {
      totalFaith: host.infiniteMana ? 0 : def.faithCost,
      woodCost,
      stoneCost,
      goldCost,
      housingDelta,
      jobsDelta,
      validTiles: valid,
      label: label + junctionSuffix,
    };
  }

  /**
   * Lot-scaled coverage + capacity text for civic / transit / waste drags (" · r12 · 3,200 residents"). Empty when the
   * structure has no service radius (and is not a waste site), so ordinary buildings keep their plain label.
   */
export function lotScaleSuffixInWorld(host: ToolPreviewHost, st: StructureType, mw: number, mh: number): string {
    // Deathcare serves the whole city by its plots and hearses, not an area, so there is no radius to promise
    if (st === 'cemetery' || st === 'crematorium') return '';
    const chosen = host.getChosenCiv();
    const probe = {
      structure: st,
      level: 1,
      multiTileOrigin: { x: 0, y: 0 },
      multiTileSize: { w: mw, h: mh },
      buildingRot: 0,
      landfillFill: 0,
    } as unknown as Tile;
    const isWaste =
      st === 'landfill' ||
      st === 'compost_yard' ||
      st === 'recycling_center' ||
      st === 'incinerator' ||
      st === 'plasma_gasifier';
    const util = getDepartmentBudgetMult(chosen, 'utilities');
    const radius = isWaste
      ? wasteCollectionRadius(probe, util)
      : getStructureServiceRadius(st, chosen, 1, mw, mh);
    if (radius === null) return '';
    let cap = '';
    if (isWaste) {
      cap = ` · ${Math.round(disposalCapacityPerTick(probe) * util).toLocaleString()} t/tick`;
    } else if (isCapacityService(st)) {
      cap = ` · ${Math.round(serviceCapacityOf(probe, 1)).toLocaleString()} residents`;
    } else {
      const m = lotCapacityMult(st, mw, mh);
      if (m > 1) cap = ` · ×${m.toFixed(1)} capacity`;
    }
    return ` · r${radius}${cap}`;
  }

export function getBoundingRectInWorld(_host: ToolPreviewHost, coords: Coord[]): { ox: number; oy: number; mw: number; mh: number } {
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
    return {
      ox: minX,
      oy: minY,
      mw: maxX - minX + 1,
      mh: maxY - minY + 1,
    };
  }

