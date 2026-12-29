import type { WorldState } from '../engine.ts';
import {
  CORRIDOR_SEGMENT_MAX_TILES,
  SERVICE_MAX_LEVEL,
  corridorUpgradeCost,
  isCapacityService,
  isUpgradeableCampusBuilding,
  isUpgradeableSocialFacility,
  isUpgradeableTransitBuilding,
  isUpgradeableWasteFacility,
  roadUpgradeCost,
  serviceLevel,
  serviceUpgradeCost,
  transitBuildingUpgradeCost,
  type TransitCorridorKind,
} from '../serviceCapacity.ts';
import {
  MAX_UPGRADE_LEVEL,
  STRUCTURE_DEFS,
  getMultiTileSize,
  isMultiModalHub,
  isUrbanTransitHub,
} from '../constants.ts';
import { evaluateCitySystems, findShortestGridPath, stampPlayerCleared } from '../citySystems.ts';
import { recalculateTerritories } from '../civAi.ts';
import { captureForEdit, type EditCapture } from '../editHistory.ts';
import {
  MAX_TRANSIT_CAPACITY_LEVEL,
  MAX_TRANSIT_FLEET,
  TRANSIT_SCHEDULE_ORDER,
  transitLineUpgradeCost,
} from '../transitEconomics.ts';
import { findRailRoute, type RailLevel } from '../railRouting.ts';
import { AERIAL_MODE_SPECS } from '../aerialTransit.ts';
import type {
  AerialTransitLine,
  Coord,
  StructureType,
  Tile,
  TransitLine,
  TransitMode,
  TransitScheduleMode,
} from '../../types.ts';
import { MAP_SIZE } from '../../types.ts';

/** Gold for one aerial cabin above the most ever paid for on its line. */
export const AERIAL_CABIN_GOLD = 12;

export function aerialCabinCostInWorld(
  world: WorldState,
  line: Pick<AerialTransitLine, 'cabins' | 'paidCabins'>,
  cabins: number
): number {
  const paid = Math.max(line.paidCabins ?? line.cabins, line.cabins);
  return world.infiniteMana ? 0 : Math.max(0, cabins - paid) * AERIAL_CABIN_GOLD;
}

export function upgradeServiceBuildingInWorld(
  world: WorldState,
  x: number,
  y: number,
  pushEditHistory?: (label: string, cap: EditCapture) => void
): { ok: true; level: number; cost: number } | { ok: false; reason: string } {
  world.finishWorldTick(); // never record or edit a world whose macro tick is half done
  const raw = world.tiles[y]?.[x];
  if (
    !raw ||
    !(
      isCapacityService(raw.structure) ||
      isUpgradeableWasteFacility(raw.structure) ||
      isUpgradeableCampusBuilding(raw.structure) ||
      isUpgradeableSocialFacility(raw.structure)
    )
  ) {
    return { ok: false, reason: 'Not a service building.' };
  }
  const ox = raw.multiTileOrigin?.x ?? raw.x;
  const oy = raw.multiTileOrigin?.y ?? raw.y;
  const t = world.tiles[oy]?.[ox] ?? raw;
  if (t.ownerCivId !== world.chosenCivId) return { ok: false, reason: 'Not your building.' };
  if (t.buildProgress < 100) return { ok: false, reason: 'Still under construction.' };
  if (t.structure === 'cemetery' && t.cemeteryConsecrated) {
    return { ok: false, reason: 'A Memorial Park takes no more burials.' };
  }
  const level = serviceLevel(t);
  if (level >= SERVICE_MAX_LEVEL) return { ok: false, reason: 'Already at the top level.' };
  const sz = getMultiTileSize(t);
  const cost = serviceUpgradeCost(t.structure, level, sz.w, sz.h);
  const chosen = world.getChosenCiv();
  if (!world.infiniteMana && chosen.gold < cost) return { ok: false, reason: `Needs ${cost} gold.` };
  const scope: number[] = [];
  for (let dy = 0; dy < sz.h; dy++) {
    for (let dx = 0; dx < sz.w; dx++) {
      const cx = ox + dx;
      const cy = oy + dy;
      if (cx >= 0 && cy >= 0 && cx < MAP_SIZE && cy < MAP_SIZE) scope.push(cy * MAP_SIZE + cx);
    }
  }
  const cap = captureForEdit(world, scope);
  if (!world.infiniteMana) chosen.gold -= cost;
  const nextLv = (level + 1) as Tile['level'];
  for (let dy = 0; dy < sz.h; dy++) {
    for (let dx = 0; dx < sz.w; dx++) {
      const cell = world.tiles[oy + dy]?.[ox + dx];
      if (cell && cell.structure === t.structure) {
        cell.level = nextLv;
        world.markTileDirty(ox + dx, oy + dy);
      }
    }
  }
  pushEditHistory?.(`Upgrade ${STRUCTURE_DEFS[t.structure].label}`, cap);
  evaluateCitySystems(world, { reuseBorders: true });
  return { ok: true, level: nextLv, cost };
}

export function upgradeTransitBuildingInWorld(
  world: WorldState,
  x: number,
  y: number
): { ok: true; level: number; cost: number } | { ok: false; reason: string } {
  world.finishWorldTick(); // never record or edit a world whose macro tick is half done
  const raw = world.tiles[y]?.[x];
  if (!raw) return { ok: false, reason: 'Not a transit building.' };
  const isSidewalkMetro =
    raw.hasSubwayStation && (raw.structure === 'road' || raw.structure === 'pedestrian_street');
  if (!isSidewalkMetro && !isUpgradeableTransitBuilding(raw.structure)) {
    return { ok: false, reason: 'Not an upgradeable transit building.' };
  }
  const ox = raw.multiTileOrigin?.x ?? raw.x;
  const oy = raw.multiTileOrigin?.y ?? raw.y;
  const t = world.tiles[oy]?.[ox] ?? raw;
  if (t.ownerCivId !== world.chosenCivId) return { ok: false, reason: 'Not your building.' };
  if (!isSidewalkMetro && t.buildProgress < 100) return { ok: false, reason: 'Still under construction.' };
  const stForCost: StructureType = isSidewalkMetro ? 'metro_station' : t.structure;
  const curLv = isSidewalkMetro
    ? Math.max(1, Math.min(SERVICE_MAX_LEVEL, Math.round(t.subwayLevel || 1)))
    : serviceLevel(t);
  if (curLv >= SERVICE_MAX_LEVEL) return { ok: false, reason: 'Already at Level 4.' };
  const sz = isSidewalkMetro ? { w: 1, h: 1 } : getMultiTileSize(t);
  const cost = transitBuildingUpgradeCost(stForCost, curLv, sz.w, sz.h);
  const chosen = world.getChosenCiv();
  if (!world.infiniteMana && chosen.gold < cost) return { ok: false, reason: `Needs ${cost} gold.` };
  if (!world.infiniteMana) chosen.gold -= cost;
  const nextLv = (curLv + 1) as 1 | 2 | 3 | 4;
  if (isSidewalkMetro) {
    t.subwayLevel = nextLv;
    world.markTileDirty(t.x, t.y);
  } else {
    for (let dy = 0; dy < sz.h; dy++) {
      for (let dx = 0; dx < sz.w; dx++) {
        const cell = world.tiles[oy + dy]?.[ox + dx];
        if (cell && cell.structure === t.structure) {
          cell.level = nextLv;
          world.markTileDirty(ox + dx, oy + dy);
        }
      }
    }
  }
  evaluateCitySystems(world, { reuseBorders: true });
  return { ok: true, level: nextLv, cost };
}

export function upgradeCorridorCapacityInWorld(
  world: WorldState,
  x: number,
  y: number,
  preferredKind?: 'road' | TransitCorridorKind
): { ok: true; level: number; cost: number; kind: 'road' | TransitCorridorKind } | { ok: false; reason: string } {
  world.finishWorldTick(); // never record or edit a world whose macro tick is half done
  const t = world.tiles[y]?.[x];
  if (!t) return { ok: false, reason: 'Invalid tile.' };
  if (t.ownerCivId !== null && t.ownerCivId !== world.chosenCivId) {
    return { ok: false, reason: 'Not your infrastructure.' };
  }
  const chosen = world.getChosenCiv();
  const canEl = t.elevatedDeck?.kind === 'el_rail';
  const canRail = t.structure === 'rail_track' || t.structure === 'rail_bridge';
  const canRoad = t.structure === 'road' || t.structure === 'bridge';
  const canSubway = Boolean(t.subwayTunnel);

  const kind: 'road' | TransitCorridorKind | null =
    preferredKind === 'el_rail' && canEl
      ? 'el_rail'
      : preferredKind === 'rail_track' && canRail
        ? 'rail_track'
        : preferredKind === 'subway' && canSubway
          ? 'subway'
          : preferredKind === 'road' && canRoad
            ? 'road'
            : canEl
              ? 'el_rail'
              : canRail
                ? 'rail_track'
                : canRoad
                  ? 'road'
                  : canSubway
                    ? 'subway'
                    : null;
  if (!kind) return { ok: false, reason: 'Not an upgradeable road or transit corridor.' };

  if (kind === 'road') {
    const curLv = Math.max(1, Math.min(MAX_UPGRADE_LEVEL, Math.round(t.level || 1)));
    if (curLv >= MAX_UPGRADE_LEVEL) return { ok: false, reason: 'Already at Level 4.' };
    const nextLv = (curLv + 1) as 2 | 3 | 4;
    const { gold: goldCost, stone: stoneCost } = roadUpgradeCost(curLv);
    if (!world.infiniteMana && (chosen.stone < stoneCost || chosen.gold < goldCost)) {
      return { ok: false, reason: `Needs ${stoneCost}🪨 ${goldCost}🪙.` };
    }
    if (!world.infiniteMana) {
      chosen.stone -= stoneCost;
      chosen.gold -= goldCost;
    }
    t.ownerCivId = chosen.id;
    t.level = nextLv;
    t.maxHp = STRUCTURE_DEFS[t.structure].maxHp * nextLv;
    t.hp = t.maxHp;
    world.markTileDirty(x, y);
    evaluateCitySystems(world, { reuseBorders: true });
    return { ok: true, level: nextLv, cost: goldCost, kind };
  }

  const curLv =
    kind === 'el_rail'
      ? Math.max(1, Math.min(MAX_UPGRADE_LEVEL, Math.round(t.elevatedDeck?.level || 1)))
      : kind === 'subway'
        ? Math.max(1, Math.min(MAX_UPGRADE_LEVEL, Math.round(t.subwayLevel || 1)))
        : Math.max(1, Math.min(MAX_UPGRADE_LEVEL, Math.round(t.level || 1)));
  if (curLv >= MAX_UPGRADE_LEVEL) return { ok: false, reason: 'Already at Level 4.' };
  const cost = corridorUpgradeCost(kind, curLv);
  if (!world.infiniteMana && chosen.gold < cost) return { ok: false, reason: `Needs ${cost} gold.` };
  if (!world.infiniteMana) chosen.gold -= cost;
  const nextLv = (curLv + 1) as 1 | 2 | 3 | 4;
  if (kind === 'el_rail' && t.elevatedDeck) {
    t.elevatedDeck = { ...t.elevatedDeck, level: nextLv };
  } else if (kind === 'subway') {
    t.subwayLevel = nextLv;
  } else {
    t.level = nextLv;
    t.maxHp = STRUCTURE_DEFS[t.structure].maxHp * nextLv;
    t.hp = t.maxHp;
  }
  world.markTileDirty(x, y);
  evaluateCitySystems(world, { reuseBorders: true });
  return { ok: true, level: nextLv, cost, kind };
}

export function upgradeCorridorSegmentInWorld(
  world: WorldState,
  x: number,
  y: number,
  kind: TransitCorridorKind
): { ok: true; tiles: number; cost: number; kind: TransitCorridorKind } | { ok: false; reason: string } {
  world.finishWorldTick(); // never record or edit a world whose macro tick is half done
  const start = world.tiles[y]?.[x];
  if (!start) return { ok: false, reason: 'Invalid tile.' };
  const levelOf = (t: Tile): number | null => {
    if (t.ownerCivId !== null && t.ownerCivId !== world.chosenCivId) return null;
    if (kind === 'el_rail') {
      return t.elevatedDeck?.kind === 'el_rail'
        ? Math.max(1, Math.min(MAX_UPGRADE_LEVEL, Math.round(t.elevatedDeck.level || 1)))
        : null;
    }
    if (kind === 'subway') {
      return t.subwayTunnel ? Math.max(1, Math.min(MAX_UPGRADE_LEVEL, Math.round(t.subwayLevel || 1))) : null;
    }
    return t.structure === 'rail_track' || t.structure === 'rail_bridge'
      ? Math.max(1, Math.min(MAX_UPGRADE_LEVEL, Math.round(t.level || 1)))
      : null;
  };
  if (levelOf(start) === null) return { ok: false, reason: 'Not a matching transit corridor.' };
  const seen = new Set<number>();
  const queue: Tile[] = [start];
  const segment: Tile[] = [];
  seen.add(start.y * MAP_SIZE + start.x);
  while (queue.length > 0 && segment.length < CORRIDOR_SEGMENT_MAX_TILES) {
    const cur = queue.pop()!;
    segment.push(cur);
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
      const nx = cur.x + dx;
      const ny = cur.y + dy;
      const nt = world.tiles[ny]?.[nx];
      if (!nt) continue;
      const key = ny * MAP_SIZE + nx;
      if (seen.has(key) || levelOf(nt) === null) continue;
      seen.add(key);
      queue.push(nt);
    }
  }
  let cost = 0;
  const upgradable: Tile[] = [];
  for (const t of segment) {
    const lv = levelOf(t)!;
    if (lv >= MAX_UPGRADE_LEVEL) continue;
    cost += corridorUpgradeCost(kind, lv);
    upgradable.push(t);
  }
  if (upgradable.length === 0) return { ok: false, reason: 'Whole segment is already at Level 4.' };
  const chosen = world.getChosenCiv();
  if (!world.infiniteMana && chosen.gold < cost) return { ok: false, reason: `Needs ${cost} gold.` };
  if (!world.infiniteMana) chosen.gold -= cost;
  for (const t of upgradable) {
    const nextLv = (levelOf(t)! + 1) as 1 | 2 | 3 | 4;
    if (kind === 'el_rail' && t.elevatedDeck) t.elevatedDeck = { ...t.elevatedDeck, level: nextLv };
    else if (kind === 'subway') t.subwayLevel = nextLv;
    else {
      t.level = nextLv;
      t.maxHp = STRUCTURE_DEFS[t.structure].maxHp * nextLv;
      t.hp = t.maxHp;
    }
    world.markTileDirty(t.x, t.y);
  }
  evaluateCitySystems(world, { reuseBorders: true });
  return { ok: true, tiles: upgradable.length, cost, kind };
}

export function upgradeTransitLineCapacityInWorld(
  world: WorldState,
  lineId: string
): { ok: true; level: number; cost: number } | { ok: false; reason: string } {
  world.finishWorldTick(); // never record or edit a world whose macro tick is half done
  const line = world.transitLines.find((l) => l.id === lineId);
  if (!line) return { ok: false, reason: 'Transit line not found.' };
  if (line.civId !== world.chosenCivId) return { ok: false, reason: 'Not your transit line.' };
  const curLv = Math.max(1, Math.min(MAX_TRANSIT_CAPACITY_LEVEL, Math.round(line.capacityLevel || 1)));
  if (curLv >= MAX_TRANSIT_CAPACITY_LEVEL) return { ok: false, reason: 'Already at Level 4.' };
  const cost = transitLineUpgradeCost(line.mode, curLv);
  const chosen = world.getChosenCiv();
  if (!world.infiniteMana && chosen.gold < cost) return { ok: false, reason: `Needs ${cost} gold.` };
  if (!world.infiniteMana) chosen.gold -= cost;
  line.capacityLevel = (curLv + 1) as 1 | 2 | 3 | 4;
  line.customEdited = true;
  world.transitLinesVersion++;
  evaluateCitySystems(world, { reuseBorders: true });
  return { ok: true, level: line.capacityLevel, cost };
}

export function setTollFeeInWorld(world: WorldState, x: number, y: number, fee: 1 | 2 | 4): boolean {
  const t = world.tiles[y]?.[x];
  if (!t || t.structure !== 'toll_booth') return false;
  t.tollFee = fee;
  world.markTileDirty(x, y);
  evaluateCitySystems(world, { reuseBorders: true });
  return true;
}

export function routeTransitPathDetailedInWorld(
  world: WorldState,
  mode: TransitMode,
  anchors: readonly Coord[],
  loop = false
): { path: Coord[]; legPaths: Coord[][]; failedLeg: number } {
  const fullPath: Coord[] = [];
  const legPaths: Coord[][] = [];
  let failedLeg = -1;
  if (anchors.length < 2) return { path: fullPath, legPaths, failedLeg };
  const seq: Coord[] = loop ? [...anchors, anchors[0]] : [...anchors];
  // The level the train arrives on at an intermediate stop; the next leg leaves on the same one.
  let railLevel: RailLevel | undefined;
  for (let i = 0; i < seq.length - 1; i++) {
    const a = seq[i];
    const b = seq[i + 1];
    const passable = (px: number, py: number): boolean => {
      if ((px === a.x && py === a.y) || (px === b.x && py === b.y)) return true;
      const pt = world.tiles[py]?.[px];
      if (!pt) return false;
      if (mode === 'ferry' || mode === 'water_taxi') {
        return (
          pt.terrain !== 'lava' &&
          (pt.elevation === 0 ||
            pt.structure === 'canal' ||
            pt.structure === 'drawbridge' ||
            pt.structure === 'ferry_transit_hub' ||
            (pt.structure === 'rail_bridge' && Boolean(pt.underCanal)))
        );
      }
      if (mode === 'rail' || mode === 'el_rail' || mode === 'hsr' || mode === 'freight_rail') {
        return Boolean(
          pt.structure === 'rail_track' ||
            pt.structure === 'rail_bridge' ||
            pt.structure === 'train_station' ||
            pt.structure === 'grand_central' ||
            isUrbanTransitHub(pt.structure) ||
            pt.structure === 'freight_depot' ||
            pt.structure === 'cargo_seaport' ||
            pt.structure === 'transit_portal' ||
            pt.elevatedDeck?.kind === 'el_rail' ||
            (mode === 'hsr' && pt.elevatedDeck?.kind === 'hsr') ||
            pt.tunnelTube?.kind === 'rail' ||
            Boolean(pt.hasRailCrossing)
        );
      }
      if (mode === 'metro') {
        return Boolean(
          pt.subwayTunnel ||
            pt.hasSubwayStation ||
            pt.structure === 'metro_station' ||
            pt.structure === 'transit_portal' ||
            pt.structure === 'grand_central' ||
            isMultiModalHub(pt.structure) ||
            pt.tunnelTube?.kind === 'rail'
        );
      }
      return Boolean(
        pt.structure === 'road' ||
          pt.structure === 'bridge' ||
          pt.structure === 'drawbridge' ||
          pt.structure === 'roundabout' ||
          pt.structure === 'toll_booth' ||
          pt.structure === 'transit_depot' ||
          pt.structure === 'tour_bus_depot' ||
          pt.structure === 'pedestrian_street' ||
          pt.structure === 'town_hall' ||
          pt.structure === 'highway_ramp' ||
          pt.structure === 'highway_interchange' ||
          isMultiModalHub(pt.structure) ||
          pt.elevatedDeck?.kind === 'highway' ||
          pt.tunnelTube?.kind === 'road'
      );
    };
    let seg: Coord[] | null;
    const isPortalHybridPassable = (px: number, py: number): boolean => {
      if ((px === a.x && py === a.y) || (px === b.x && py === b.y)) return true;
      const pt = world.tiles[py]?.[px];
      if (!pt) return false;
      return Boolean(
        pt.subwayTunnel ||
          pt.hasSubwayStation ||
          pt.structure === 'metro_station' ||
          pt.structure === 'transit_portal' ||
          pt.structure === 'rail_track' ||
          pt.structure === 'rail_bridge' ||
          pt.structure === 'train_station' ||
          pt.structure === 'grand_central' ||
          isMultiModalHub(pt.structure) ||
          pt.elevatedDeck?.kind === 'el_rail' ||
          pt.elevatedDeck?.kind === 'hsr' ||
          pt.tunnelTube?.kind === 'rail' ||
          Boolean(pt.hasRailCrossing)
      );
    };
    if (mode === 'rail' || mode === 'el_rail' || mode === 'hsr' || mode === 'freight_rail') {
      const route = findRailRoute(world.tiles, a, b, { maxSteps: 420, passable, startLevel: railLevel });
      seg = route?.path ?? null;
      railLevel = route?.levels[route.levels.length - 1];
      // NYC-style rail-to-subway through-running: allow passenger rail / el-rail / hsr lines to dive into subway tunnels via a transit_portal
      if (!seg && (mode === 'rail' || mode === 'el_rail' || mode === 'hsr')) {
        const portalPath = findShortestGridPath(a, b, isPortalHybridPassable, 420, world.tiles, { mode: 'subway' });
        if (portalPath && portalPath.some((p) => world.tiles[p.y]?.[p.x]?.structure === 'transit_portal')) {
          seg = portalPath;
        }
      }
    } else if (mode === 'metro') {
      seg = findShortestGridPath(a, b, passable, 420, world.tiles, { mode: 'subway' });
      // NYC-style subway-to-rail/viaduct through-running: emerge via a transit_portal onto surface or elevated rail!
      if (!seg) {
        const portalPath = findShortestGridPath(a, b, isPortalHybridPassable, 420, world.tiles, { mode: 'subway' });
        if (portalPath && portalPath.some((p) => world.tiles[p.y]?.[p.x]?.structure === 'transit_portal')) {
          seg = portalPath;
        }
      }
    } else {
      seg = findShortestGridPath(a, b, passable, 420, world.tiles);
    }
    if (seg && seg.length >= 2) {
      legPaths.push(seg);
      for (let k = fullPath.length > 0 ? 1 : 0; k < seg.length; k++) {
        fullPath.push(seg[k]);
      }
    } else {
      legPaths.push([]);
      if (failedLeg === -1) failedLeg = i;
    }
  }
  return { path: fullPath, legPaths, failedLeg };
}

export function previewTransitLineRouteInWorld(
  world: WorldState,
  mode: TransitMode,
  orderedStops: readonly Coord[],
  loop = false
): {
  valid: boolean;
  path: Coord[];
  legPaths: Coord[][];
  failedLeg: number;
  totalTiles: number;
  reason?: string;
} {
  if (orderedStops.length < 2) {
    return {
      valid: false,
      path: [],
      legPaths: [],
      failedLeg: -1,
      totalTiles: 0,
      reason: 'Click at least 2 stations on the map to build a line.',
    };
  }
  const effectiveLoop = loop && orderedStops.length >= 2;
  const { path, legPaths, failedLeg } = routeTransitPathDetailedInWorld(world, mode, orderedStops, effectiveLoop);
  if (failedLeg >= 0) {
    const isClosingLeg = effectiveLoop && failedLeg === orderedStops.length - 1;
    const fromLbl = `Stop ${failedLeg + 1}`;
    const toLbl = isClosingLeg ? 'Stop 1 (Loop)' : `Stop ${failedLeg + 2}`;
    const infra =
      mode === 'metro'
        ? 'subway tunnel'
        : mode === 'hsr'
          ? 'high-speed rail viaduct / track'
          : mode === 'rail' || mode === 'el_rail' || mode === 'freight_rail'
            ? 'rail track / viaduct'
            : mode === 'ferry' || mode === 'water_taxi'
              ? 'navigable waterway'
              : 'road';
    return {
      valid: false,
      path,
      legPaths,
      failedLeg,
      totalTiles: path.length,
      reason: `No connected ${infra} between ${fromLbl} and ${toLbl}.`,
    };
  }
  return {
    valid: path.length >= 2,
    path,
    legPaths,
    failedLeg: -1,
    totalTiles: path.length,
  };
}

export function createTransitLineInWorld(
  world: WorldState,
  opts: {
    civId?: number;
    mode: TransitMode;
    from: Coord;
    to: Coord;
    stops?: Coord[];
    loop?: boolean;
    name?: string;
    color?: string;
    fleetSize?: number;
    fareTier?: 'free' | 'standard' | 'premium';
    schedule?: TransitScheduleMode;
  }
): TransitLine | null {
  const civId = opts.civId ?? world.chosenCivId;
  const fromTile = world.tiles[opts.from.y]?.[opts.from.x];
  const toTile = world.tiles[opts.to.y]?.[opts.to.x];
  if (!fromTile || !toTile) return null;

  const modePalettes: Record<TransitMode, readonly string[]> = {
    metro: ['#e11d48', '#2563eb', '#16a34a', '#f59e0b', '#9333ea', '#0891b2', '#ea580c', '#ec4899'],
    rail: ['#f59e0b', '#2563eb', '#16a34a', '#a83a2f', '#7c5cc4', '#0891b2'],
    el_rail: ['#a78bfa', '#0891b2', '#ea580c', '#16a34a', '#e11d48'],
    hsr: ['#0284c7', '#e11d48', '#059669', '#d97706'],
    gondola: ['#ea580c', '#0284c7', '#16a34a', '#dc2626'],
    tram: ['#34d399', '#e6b333', '#b8382f'],
    bus: ['#fb7185', '#1d6fb8', '#d9480f', '#15803d'],
    tour_bus: ['#c42636', '#d97706', '#be185d', '#b45309'],
    freight_rail: ['#ea580c', '#3b5b7a', '#4d7c0f'],
    ferry: ['#38bdf8', '#0ea5e9'],
    water_taxi: ['#06b6d4', '#0284c7'],
  };
  const existingOfMode = world.transitLines.filter((l) => l.civId === civId && l.mode === opts.mode);
  const usedColors = new Set(existingOfMode.map((l) => (l.color ?? '').toLowerCase()));
  const modePal = modePalettes[opts.mode] ?? modePalettes.metro;
  const autoColor = modePal.find((c) => !usedColors.has(c.toLowerCase())) ?? modePal[existingOfMode.length % modePal.length];
  const prefix =
    opts.mode === 'metro'
      ? 'M'
      : opts.mode === 'rail'
        ? 'R'
        : opts.mode === 'el_rail'
          ? 'E'
          : opts.mode === 'hsr'
            ? 'HSR'
            : opts.mode === 'gondola'
              ? 'G'
              : opts.mode === 'tram'
                ? 'T'
                : opts.mode === 'ferry'
                  ? 'F'
                  : opts.mode === 'water_taxi'
                    ? 'WT'
                    : opts.mode === 'freight_rail'
                      ? 'FR'
                      : opts.mode === 'tour_bus'
                        ? 'TB'
                        : 'B';

  const stops = (opts.stops ?? []).map((s) => ({ x: s.x, y: s.y }));
  const anchors: Coord[] = [{ x: opts.from.x, y: opts.from.y }, ...stops, { x: opts.to.x, y: opts.to.y }];
  const isLoop = opts.loop !== undefined ? Boolean(opts.loop) : opts.mode === 'tour_bus' && anchors.length >= 3;
  const fullPath = routeTransitPathDetailedInWorld(world, opts.mode, anchors, isLoop).path;

  const lineId = `custom-${opts.mode}-${civId}-${world.nextId()}`;
  const dist = Math.hypot(opts.to.x - opts.from.x, opts.to.y - opts.from.y);
  const fleetSize = Math.max(1, Math.min(MAX_TRANSIT_FLEET, Math.round(opts.fleetSize ?? 1)));
  const createdLine: TransitLine = {
    id: lineId,
    civId,
    name:
      opts.name?.trim() ||
      `${prefix}${existingOfMode.length + 1} ${opts.mode === 'tour_bus' ? (isLoop ? 'Tour Loop' : 'Tour Line') : isLoop ? 'Circle' : 'Line'}`,
    color: opts.color || autoColor,
    from: { x: opts.from.x, y: opts.from.y },
    to: { x: opts.to.x, y: opts.to.y },
    mode: opts.mode,
    serviceKind: opts.mode === 'freight_rail' ? 'freight' : 'passenger',
    schedule: opts.schedule ?? 'all_day',
    fleetSize,
    fleetUserSet: opts.fleetSize !== undefined,
    fareTier: opts.fareTier ?? (opts.mode === 'tour_bus' ? 'premium' : 'standard'),
    customEdited: true,
    loop: isLoop || undefined,
    riders: Math.max(12, Math.round((fullPath.length || dist) * 1.8 + stops.length * 6)),
    path: fullPath.length >= 2 ? fullPath : anchors,
    stops,
  };
  const { result: newLine } = world.runAsOneEdit(`Create ${createdLine.name ?? 'transit line'}`, () => {
    world.transitLines.push(createdLine);
    world.transitLinesVersion++;
    return createdLine;
  });
  evaluateCitySystems(world, { reuseBorders: true });
  return world.transitLines.find((l) => l.id === lineId) ?? newLine;
}

export function updateTransitLineInWorld(
  world: WorldState,
  lineId: string,
  patch: Partial<
    Pick<
      TransitLine,
      'name' | 'color' | 'fleetSize' | 'fareTier' | 'from' | 'to' | 'stops' | 'loop' | 'schedule' | 'capacityLevel'
    >
  >
): boolean {
  world.finishWorldTick(); // never edit a world whose macro tick is half done
  const line = world.transitLines.find((l) => l.id === lineId);
  if (!line) return false;
  world.runAsOneEdit(`Edit ${line.name ?? 'transit line'}`, () => {
    if (patch.name !== undefined) {
      line.name = patch.name.trim() || line.name;
    }
    if (patch.color !== undefined) {
      line.color = patch.color;
    }
    if (patch.fleetSize !== undefined) {
      line.fleetSize = Math.max(1, Math.min(MAX_TRANSIT_FLEET, Math.round(patch.fleetSize)));
      line.fleetUserSet = true;
    }
    if (patch.capacityLevel !== undefined) {
      line.capacityLevel = Math.max(1, Math.min(MAX_TRANSIT_CAPACITY_LEVEL, Math.round(patch.capacityLevel))) as 1 | 2 | 3 | 4;
    }
    if (patch.fareTier !== undefined) {
      line.fareTier = patch.fareTier;
    }
    if (patch.schedule !== undefined) {
      line.schedule = patch.schedule;
    }
    let routeChanged = false;
    if (patch.from !== undefined) {
      line.from = { x: patch.from.x, y: patch.from.y };
      routeChanged = true;
    }
    if (patch.to !== undefined) {
      line.to = { x: patch.to.x, y: patch.to.y };
      routeChanged = true;
    }
    if (patch.stops !== undefined) {
      line.stops = patch.stops.map((s) => ({ x: s.x, y: s.y }));
      routeChanged = true;
    }
    if (patch.loop !== undefined) {
      line.loop = patch.loop ? true : undefined;
      routeChanged = true;
    }
    if (routeChanged) {
      // Re-route through the new stops, then mark the line edited: a customEdited line is authoritative over the
      // auto-generated line with the same id, so these stops/path survive every network rebuild.
      const anchors: Coord[] = [{ ...line.from }, ...(line.stops ?? []), { ...line.to }];
      const rerouted = routeTransitPathDetailedInWorld(world, line.mode, anchors, Boolean(line.loop)).path;
      if (rerouted.length >= 2) line.path = rerouted;
      line.customEdited = true;
    }
    world.transitLinesVersion++;
  });
  evaluateCitySystems(world, { reuseBorders: true });
  return true;
}

export function cycleTransitLineScheduleInWorld(
  world: WorldState,
  lineId: string
): TransitScheduleMode | null {
  world.finishWorldTick();
  const line = world.transitLines.find((l) => l.id === lineId);
  if (!line) return null;
  const cur = line.schedule ?? 'all_day';
  const curIdx = TRANSIT_SCHEDULE_ORDER.indexOf(cur);
  const next = TRANSIT_SCHEDULE_ORDER[(curIdx + 1) % TRANSIT_SCHEDULE_ORDER.length];
  line.schedule = next;
  world.transitLinesVersion++;
  evaluateCitySystems(world, { reuseBorders: true });
  return next;
}

export function deleteTransitLineInWorld(world: WorldState, lineId: string): boolean {
  world.finishWorldTick();
  const line = world.transitLines.find((l) => l.id === lineId);
  if (!line) return false;
  world.runAsOneEdit(`Delete ${line.name ?? 'transit line'}`, () => {
    world.transitLines = world.transitLines.filter((l) => l.id !== lineId);
    world.transitLinesVersion++;
    for (const u of world.units) {
      if (u.lineId === lineId) {
        u.lineId = undefined;
        u.routeWaypointIdx = undefined;
      }
    }
  });
  evaluateCitySystems(world, { reuseBorders: true });
  return true;
}

export function updateAerialLineInWorld(
  world: WorldState,
  lineId: string,
  patch: Partial<Pick<AerialTransitLine, 'name' | 'color' | 'cabins' | 'fareTier' | 'capacityLevel'>>
): boolean {
  world.finishWorldTick();
  const line = world.aerialLines.find((l) => l.id === lineId);
  if (!line) return false;
  const spec = AERIAL_MODE_SPECS[line.kind] ?? AERIAL_MODE_SPECS.gondola;
  if (patch.name !== undefined && patch.name.trim()) {
    line.name = patch.name.trim().slice(0, 32);
  }
  if (patch.color !== undefined && /^#[0-9a-fA-F]{6}$/.test(patch.color)) {
    line.color = patch.color;
  }
  if (patch.cabins !== undefined && Number.isFinite(patch.cabins)) {
    const nextCabins = Math.max(spec.minCabins, Math.min(spec.maxCabins, Math.round(patch.cabins)));
    const addCost = aerialCabinCostInWorld(world, line, nextCabins);
    if (addCost > 0) {
      const added = addCost / AERIAL_CABIN_GOLD;
      const chosen = world.getChosenCiv();
      if (chosen.gold < addCost) {
        world.addChronicle(`Need ${addCost}🪙 to add ${added} aerial cabin${added > 1 ? 's' : ''}.`, 'warn', line.from);
        return false;
      }
      chosen.gold -= addCost;
    }
    line.paidCabins = Math.max(line.paidCabins ?? line.cabins, line.cabins, nextCabins);
    line.cabins = nextCabins;
  }
  if (patch.capacityLevel !== undefined && Number.isFinite(patch.capacityLevel)) {
    line.capacityLevel = Math.max(1, Math.min(MAX_TRANSIT_CAPACITY_LEVEL, Math.round(patch.capacityLevel))) as
      | 1
      | 2
      | 3
      | 4;
  }
  if (patch.fareTier === 'free' || patch.fareTier === 'standard' || patch.fareTier === 'premium') {
    line.fareTier = patch.fareTier;
  }
  world.aerialLinesVersion++;
  evaluateCitySystems(world, { reuseBorders: true });
  return true;
}

export function upgradeAerialLineCapacityInWorld(
  world: WorldState,
  lineId: string
): { ok: true; level: 1 | 2 | 3 | 4; cost: number } | { ok: false; reason: string } {
  world.finishWorldTick();
  const line = world.aerialLines.find((l) => l.id === lineId);
  if (!line) return { ok: false, reason: 'Aerial line not found.' };
  if (line.ownerCivId !== world.chosenCivId) return { ok: false, reason: 'Can only upgrade your own aerial line.' };
  const curLv = Math.max(1, Math.min(MAX_TRANSIT_CAPACITY_LEVEL, Math.round(line.capacityLevel || 1)));
  if (curLv >= MAX_TRANSIT_CAPACITY_LEVEL) {
    return {
      ok: false,
      reason: `${line.name ?? line.id} is already at maximum capacity (Lv.${MAX_TRANSIT_CAPACITY_LEVEL}).`,
    };
  }
  const chosen = world.getChosenCiv();
  const cost = world.infiniteMana ? 0 : transitLineUpgradeCost('gondola', curLv);
  if (cost > 0 && chosen.gold < cost) {
    return { ok: false, reason: `${chosen.name} needs ${cost}🪙 to upgrade ${line.name ?? line.id} capacity.` };
  }
  if (cost > 0) chosen.gold -= cost;
  const nextLv = (curLv + 1) as 1 | 2 | 3 | 4;
  line.capacityLevel = nextLv;
  world.aerialLinesVersion++;
  evaluateCitySystems(world, { reuseBorders: true });
  world.addChronicle(
    `🚡 Upgraded ${line.name ?? line.id} cabin haul capacity to Lv.${nextLv}${cost > 0 ? ` (-${cost}🪙)` : ''}.`,
    'good',
    line.from
  );
  return { ok: true, level: nextLv, cost };
}

/** Demolishes the end stations of a removed line that no remaining line stops at; returns how many went. */
function demolishUnusedAerialStations(world: WorldState, line: AerialTransitLine): number {
  const lotKey = (c: Coord): string => {
    const lot = world.tiles[c.y]?.[c.x]?.multiTileOrigin ?? c;
    return `${lot.x},${lot.y}`;
  };
  const inUse = new Set(world.aerialLines.flatMap((l) => [lotKey(l.from), lotKey(l.to)]));
  let demolished = 0;
  for (const end of [line.from, line.to]) {
    const t = world.tiles[end.y]?.[end.x];
    if (!t || t.ownerCivId !== line.ownerCivId || inUse.has(lotKey(end))) continue;
    if (t.structure !== 'gondola_station' && t.structure !== 'funicular_station') continue;
    world.destroyStructureAt(end.x, end.y);
    world.markTileDirty(end.x, end.y);
    stampPlayerCleared(world, end.x, end.y);
    demolished++;
  }
  return demolished;
}

export function deleteAerialLineInWorld(
  world: WorldState,
  lineId: string,
  opts: { removeStations?: boolean } = {}
): boolean {
  world.finishWorldTick(); // never record or edit a world whose macro tick is half done
  const line = world.aerialLines.find((l) => l.id === lineId);
  if (!line) return false;
  const { result: demolished } = world.runAsOneEdit(`Remove ${line.name ?? 'aerial line'}`, () => {
    world.aerialLines = world.aerialLines.filter((l) => l.id !== lineId);
    return opts.removeStations ? demolishUnusedAerialStations(world, line) : 0;
  });
  world.aerialLinesVersion++;
  if (demolished > 0) recalculateTerritories(world);
  evaluateCitySystems(world, { reuseBorders: true });
  if (demolished > 0) world.recalculatePopAndCap();
  return true;
}
