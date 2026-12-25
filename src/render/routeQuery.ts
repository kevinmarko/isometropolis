import { findShortestGridPath, isRailTile } from '../sim/citySystems.ts';
import { findRailRoute } from '../sim/railRouting.ts';
import { STRUCTURE_DEFS, getMultiTileSize, hasSubwayStation, isViaductStation } from '../sim/constants.ts';
import { roadSpec } from '../sim/roadSpec.ts';
import { NIGHTLIFE_VENUES } from '../sim/nightlife.ts';
import {
  findCargoShipTargets,
  isNavigableWater,
  isRoadPassable,
} from '../sim/maritime.ts';
import { isNonHostileRelation } from '../sim/regional.ts';
import {
  CameraState,
  Coord,
  MAP_SIZE,
  StructureType,
  TILE_H,
  Tile,
  TransitMode,
  WorldContext,
} from '../types.ts';
import { topFlowsByTrips } from '../sim/trafficThresholds.ts';
import { tileToScreenElevated } from './isoMath.ts';

export type RouteQueryCategory = 'commute' | 'retail' | 'freight' | 'transit' | 'civic';

export interface RouteQueryLink {
  from: Coord;
  to: Coord;
  category: RouteQueryCategory;
  label: string;
  color: string;
  path?: Coord[];
}

const RES_STRUCTS = new Set<StructureType>(['house', 'townhouse', 'villa', 'apartment']);
const WORK_STRUCTS = new Set<StructureType>([
  'workshop',
  'warehouse',
  'factory',
  'office_tower',
  'bank',
  'emporium',
  'market',
  'tavern',
  'bistro',
  'grocer',
  'taproom',
  'cocktail_bar',
  'boutique_arcade',
  'department_store',
  'business_park',
  'showroom',
  'data_center',
  'food_plant',
  'brewery',
  'furniture_mill',
  'textile_plant',
  'electronics_plant',
  'logistics_hub',
  'pharma_lab',
  'auto_plant',
  'campsite',
  'naturist_camp',
  'beach_resort',
  'zoo',
  'theme_park_gate',
  'roller_coaster',
  'ferris_wheel',
  'water_park',
  'theme_plaza',
  'jazz_club',
  'izakaya_alley',
  'rooftop_bar',
  'karaoke_tower',
  'nightclub',
  'cabaret_theater',
  'night_market',
  'neon_casino',
  'gay_bar',
  'farm',
  'vineyard',
  'orchard',
  'fishery_cannery',
  'vertical_farm',
  'lumber_camp',
  'mine',
  'coal_mine',
  'oil_derrick',
  'refinery',
  'hunting_lodge', // [feat-resource-deposits-fish-game]
  'academy',
  'library',
  'campus_dorm',
  'science_hall',
  'lecture_hall',
  'student_union',
  'campus_chapel',
  'university',
  'hospital',
  'neighborhood_clinic',
  'medical_research_center',
  'emergency_ops_center',
  'fire_aviation_base',
  'police_hq',
  'cemetery',
  'crematorium',
  'homeless_shelter',
  'mayors_statue',
  'ski_resort',
  'thermal_spa',
  'hilltop_observatory',
  'broadcast_tower',
  'embassy',
  'convention_center',
  'cinema',
  'aquatics_center',
  'public_bathhouse',
  'botanical_conservatory',
  'ferry_terminal',
  'cargo_seaport',
]);
const SHOP_STRUCTS = new Set<StructureType>([
  'market',
  'tavern',
  'emporium',
  'bank',
  'bistro',
  'grocer',
  'taproom',
  'cocktail_bar',
  'boutique_arcade',
  'showroom',
  'business_park',
  'data_center',
  'department_store',
  ...NIGHTLIFE_VENUES,
]);
const FREIGHT_SRC_STRUCTS = new Set<StructureType>([
  'farm',
  'vineyard',
  'orchard',
  'fishery_cannery',
  'vertical_farm',
  'granary',
  'lumber_camp',
  'mine',
  'workshop',
  'warehouse',
  'factory',
  'food_plant',
  'brewery',
  'furniture_mill',
  'textile_plant',
  'electronics_plant',
  'logistics_hub',
  'pharma_lab',
  'auto_plant',
  'dock',
  'cargo_seaport',
]);
const FREIGHT_DST_STRUCTS = new Set<StructureType>([
  'warehouse',
  'logistics_hub',
  'market',
  'emporium',
  'department_store',
  'boutique_arcade',
  'showroom',
  'business_park',
  'data_center',
  'grocer',
  'bistro',
  'taproom',
  'cocktail_bar',
  'food_plant',
  'brewery',
  'furniture_mill',
  'textile_plant',
  'electronics_plant',
  'pharma_lab',
  'auto_plant',
  'dock',
  'cargo_seaport',
  'train_station',
  'factory',
]);
const TRANSIT_STRUCTS = new Set<StructureType>([
  'transit_depot',
  'metro_station',
  'train_station',
  'grand_central',
  'spaceport',
  'dock',
  'ferry_terminal',
  'cargo_seaport',
  'airdock',
]);
const CIVIC_STRUCTS = new Set<StructureType>([
  'school',
  'high_school',
  'university',
  'academy',
  'library',
  'science_hall',
  'campus_dorm',
  'campus_quad',
  'campus_field',
  'lecture_hall',
  'student_union',
  'campus_chapel',
  'hospital',
  'neighborhood_clinic',
  'medical_research_center',
  'emergency_ops_center',
  'fire_aviation_base',
  'police_hq',
  'broadcast_tower',
  'embassy',
  'convention_center',
  'ski_resort',
  'thermal_spa',
  'hilltop_observatory',
  'cinema',
  'aquatics_center',
  'public_bathhouse',
  'botanical_conservatory',
  'cemetery',
  'crematorium',
  'homeless_shelter',
  'mayors_statue',
  'park',
  'amphitheater',
  'stadium',
  'arena',
  'art_museum',
  'natural_history_museum',
  'opera_house',
  'botanical_dome',
  'town_hall',
  'wonder',
  'solar_colossus',
  'poseidon_harbor',
  'titan_foundry',
  'world_tree_sanctum',
]);

function isRoadPassableForQuery(t: Tile | undefined): boolean {
  return Boolean(t && (isRoadPassable(t) || t.structure === 'pedestrian_street'));
}

export function canInspectRoutesOnTile(t: Tile | null | undefined): boolean {
  if (!t) return false;
  return t.structure !== 'none' && t.structure !== 'ruins' && t.structure !== 'wall';
}

export function computeRouteQueryLinks(
  state: Pick<WorldContext, 'tiles' | 'transitLines'> &
    Partial<Pick<WorldContext, 'civs' | 'borderConnections' | 'odFlowIndex'>>,
  originTile: Tile
): RouteQueryLink[] {
  const ox = originTile.multiTileOrigin ? originTile.multiTileOrigin.x : originTile.x;
  const oy = originTile.multiTileOrigin ? originTile.multiTileOrigin.y : originTile.y;
  const root = state.tiles[oy]?.[ox] ?? originTile;
  if (!canInspectRoutesOnTile(root)) return [];

  const { w: rootW, h: rootH } = getMultiTileSize(root);
  const from: Coord = { x: ox, y: oy };
  const links: RouteQueryLink[] = [];
  const seen = new Set<string>();

  const areCivsNonHostile = (civA: number | null, civB: number | null): boolean => {
    if (civA === null || civB === null) return false;
    if (civA === civB) return true;
    const civList = state.civs;
    if (!civList) return false;
    const a = civList.find((c) => c.id === civA);
    const b = civList.find((c) => c.id === civB);
    if (!a || !b || !a.isAlive || !b.isAlive) return false;
    return isNonHostileRelation(a.relations[civB]) && isNonHostileRelation(b.relations[civA]);
  };

  const findPathForMode = (
    target: Coord,
    pathMode: 'road' | 'rail' | 'water' = 'road'
  ): Coord[] | undefined => {
    const manhattan = Math.abs(target.x - ox) + Math.abs(target.y - oy);
    if (pathMode === 'water') {
      return (
        findShortestGridPath(
          from,
          target,
          (px, py) =>
            (px >= ox && px < ox + rootW && py >= oy && py < oy + rootH) ||
            (px === target.x && py === target.y) ||
            isNavigableWater(state.tiles[py]?.[px]),
          160
        ) ?? undefined
      );
    }
    if (pathMode === 'rail') {
      return findRailRoute(state.tiles, from, target, {
        maxSteps: 160,
        passable: (px, py) =>
          (px === ox && py === oy) ||
          (px === target.x && py === target.y) ||
          isRailTile(state.tiles[py]?.[px]),
      })?.path;
    }
    if (manhattan > 56) return undefined;
    return (
      findShortestGridPath(
        from,
        target,
        (px, py) => {
          if ((px >= ox && px < ox + rootW && py >= oy && py < oy + rootH) || (px === target.x && py === target.y)) {
            return true;
          }
          const pt = state.tiles[py]?.[px];
          if (!pt) return false;
          if (isRoadPassableForQuery(pt)) return true;
          return (
            Math.abs(px - ox) + Math.abs(py - oy) <= 2 ||
            Math.abs(px - target.x) + Math.abs(py - target.y) <= 2
          );
        },
        64
      ) ?? undefined
    );
  };

  const pushLink = (
    to: Coord,
    category: RouteQueryCategory,
    label: string,
    color: string,
    explicitPath?: Coord[],
    pathMode: 'road' | 'rail' | 'water' = 'road'
  ) => {
    if (to.x === ox && to.y === oy) return;
    const key = `${to.x},${to.y}`;
    if (seen.has(key)) return;
    seen.add(key);

    const path = explicitPath ?? findPathForMode(to, pathMode);
    links.push({ from, to, category, label, color, path });
  };

  // 0. Simulated BPR/MSA Multi-Modal OD Flows anchored at or near this tile (r <= 2)
  if (state.odFlowIndex && state.odFlowIndex.size > 0) {
    const modeColorMap: Record<string, string> = {
      car: '#fbbf24',
      highway: '#38bdf8',
      park_and_ride: '#a855f7',
      bus: '#fb7185',
      tram: '#34d399',
      subway: '#22d3ee',
      rail: '#f59e0b',
      freight_rail: '#ea580c',
      ferry: '#0ea5e9',
      walk: '#4ade80',
    };
    const modeIconMap: Record<string, string> = {
      car: '🚗',
      highway: '🛣️',
      park_and_ride: '🅿️',
      bus: '🚌',
      tram: '🚋',
      subway: '🚇',
      rail: '🚆',
      freight_rail: '📦',
      ferry: '⛴️',
      walk: '🚶',
    };
    const seenFlows = new Set<object>();
    const modeLabelMap: Record<string, string> = {
      car: 'drive',
      highway: 'highway',
      park_and_ride: 'park & ride',
      bus: 'bus',
      tram: 'tram',
      subway: 'subway',
      rail: 'rail',
      freight_rail: 'freight rail',
      ferry: 'ferry',
      walk: 'walk',
    };
    const flowBuckets: Array<NonNullable<ReturnType<NonNullable<typeof state.odFlowIndex>['get']>>[number]> = [];
    for (let dy = -2; dy <= rootH + 1; dy++) {
      for (let dx = -2; dx <= rootW + 1; dx++) {
        const key = `${ox + dx},${oy + dy}`;
        const bucket = state.odFlowIndex.get(key);
        if (bucket) {
          for (const fl of bucket) if (!seenFlows.has(fl)) { seenFlows.add(fl); flowBuckets.push(fl); }
        }
      }
    }
    for (const fl of topFlowsByTrips(flowBuckets, 4)) {
      const cat: RouteQueryCategory =
        fl.category === 'freight'
          ? 'freight'
          : fl.primaryMode === 'bus' ||
              fl.primaryMode === 'tram' ||
              fl.primaryMode === 'subway' ||
              fl.primaryMode === 'rail' ||
              fl.primaryMode === 'ferry'
            ? 'transit'
            : 'commute';
      const icon = modeIconMap[fl.primaryMode] ?? '🚗';
      const color = modeColorMap[fl.primaryMode] ?? '#fbbf24';
      pushLink(
        fl.dest,
        cat,
        `${icon} ${modeLabelMap[fl.primaryMode] ?? fl.primaryMode} · ${fl.trips} trips · ${fl.travelMin}m`,
        color,
        fl.path
      );
    }
  }

  // 1. Direct Transit Lines touching this station or corridor
  for (const tl of state.transitLines) {
    const fromMatch =
      tl.from.x >= ox - 1 && tl.from.x <= ox + rootW && tl.from.y >= oy - 1 && tl.from.y <= oy + rootH;
    const toMatch =
      tl.to.x >= ox - 1 && tl.to.x <= ox + rootW && tl.to.y >= oy - 1 && tl.to.y <= oy + rootH;
    const onPath = tl.path?.some((p) => p.x === ox && p.y === oy) ?? false;
    if (fromMatch || toMatch || onPath) {
      const target = fromMatch ? tl.to : tl.from;
      const fromOwner = state.tiles[tl.from.y]?.[tl.from.x]?.ownerCivId ?? tl.civId;
      const toOwner = state.tiles[tl.to.y]?.[tl.to.x]?.ownerCivId ?? tl.civId;
      const isCrossCiv = fromOwner !== null && toOwner !== null && fromOwner !== toOwner;
      if (isCrossCiv && state.civs && !areCivsNonHostile(fromOwner, toOwner)) {
        continue;
      }
      const hubBadge = tl.isTransferHub ? ' ★Hub' : '';
      const modeLabel =
        tl.mode === 'hsr'
          ? `🚅 Bullet Rail (${tl.riders})${hubBadge}`
          : tl.mode === 'gondola'
            ? `🚡 Aerial Line (${tl.riders})${hubBadge}`
            : tl.mode === 'rail'
              ? `🚆 Rail Line (${tl.riders})${hubBadge}`
              : tl.mode === 'el_rail'
                ? `🚝 El-Rail Line (${tl.riders})${hubBadge}`
                : tl.mode === 'freight_rail'
                  ? `📦 Freight Rail (${tl.riders})${hubBadge}`
                  : tl.mode === 'tram'
                    ? `🚋 Tram Line (${tl.riders})${hubBadge}`
                    : tl.mode === 'ferry'
                      ? `${isCrossCiv ? '⛴️ Cross-Civ Ferry' : '⛴️ Ferry Line'} (${tl.riders})${hubBadge}`
                      : tl.mode === 'bus'
                        ? `🚌 Bus Route (${tl.riders})${hubBadge}`
                        : `🚇 Subway Line (${tl.riders})${hubBadge}`;
      const modeColor =
        tl.mode === 'hsr'
          ? '#0284c7'
          : tl.mode === 'gondola'
            ? '#f43f5e'
            : tl.mode === 'rail'
              ? '#f59e0b'
              : tl.mode === 'el_rail'
                ? '#a78bfa'
                : tl.mode === 'freight_rail'
                  ? '#ea580c'
                  : tl.mode === 'tram'
                    ? '#34d399'
                    : tl.mode === 'ferry'
                      ? '#38bdf8'
                      : tl.mode === 'bus'
                        ? '#fb7185'
                        : '#22d3ee';
      pushLink(target, tl.mode === 'freight_rail' ? 'freight' : 'transit', modeLabel, modeColor, tl.path);
    }
  }

  const st = root.structure;

  // 1B. Deepwater Cargo Seaport shipping targets
  if (st === 'cargo_seaport' && state.civs && root.ownerCivId !== null && root.buildProgress >= 100) {
    const shipTargets = findCargoShipTargets(state as WorldContext, root.ownerCivId, from);
    let seaCount = 0;
    for (const stTarget of shipTargets) {
      if (seaCount >= 3 || links.length >= 8) break;
      const isEdge =
        stTarget.x === 0 || stTarget.x === MAP_SIZE - 1 || stTarget.y === 0 || stTarget.y === MAP_SIZE - 1;
      let targetName = 'Port';
      for (const [dx, dy] of [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
      ] as const) {
        const nt = state.tiles[stTarget.y + dy]?.[stTarget.x + dx];
        if (nt && nt.ownerCivId !== null && nt.ownerCivId !== root.ownerCivId) {
          targetName = state.civs.find((c) => c.id === nt.ownerCivId)?.name ?? 'Neighbor';
          break;
        }
      }
      const label = isEdge ? '🚢 Export · Sea Lane' : `🚢 Sea Trade → ${targetName}`;
      pushLink(stTarget, 'freight', label, '#38bdf8', undefined, 'water');
      seaCount++;
    }
  }

  // 1C. Map-Edge Regional Border Connections
  if (state.borderConnections && root.ownerCivId !== null) {
    const isBorderRelevant =
      st === 'road' ||
      st === 'bridge' ||
      st === 'drawbridge' ||
      st === 'canal' ||
      st === 'ferry_terminal' ||
      st === 'cargo_seaport' ||
      st === 'dock' ||
      isRailTile(root);
    if (isBorderRelevant) {
      for (const conn of state.borderConnections) {
        if (links.length >= 8) break;
        if (conn.civId !== root.ownerCivId) continue;
        if (
          conn.kind === 'sea' &&
          !(
            st === 'canal' ||
            st === 'drawbridge' ||
            (st === 'rail_bridge' && Boolean(root.underCanal)) ||
            st === 'ferry_terminal' ||
            st === 'cargo_seaport' ||
            st === 'dock'
          )
        ) {
          continue;
        }
        if (conn.kind === 'rail' && !isRailTile(root)) continue;
        if (conn.kind === 'highway' && !isRoadPassable(root)) continue;
        const pMode: 'road' | 'rail' | 'water' =
          conn.kind === 'sea' ? 'water' : conn.kind === 'rail' ? 'rail' : 'road';
        const borderLabel = `🌐 ${conn.side} Border · ${conn.kind.toUpperCase()}`;
        const borderColor = conn.kind === 'sea' ? '#38bdf8' : '#fbbf24';
        const borderCat: RouteQueryCategory = conn.kind === 'rail' ? 'transit' : 'freight';
        if (conn.x === ox && conn.y === oy) {
          const bKey = `border:${conn.x},${conn.y},${conn.kind}`;
          if (!seen.has(bKey)) {
            seen.add(bKey);
            links.push({
              from,
              to: { x: conn.x, y: conn.y },
              category: borderCat,
              label: borderLabel,
              color: borderColor,
              path: [{ x: conn.x, y: conn.y }],
            });
          }
        } else {
          pushLink({ x: conn.x, y: conn.y }, borderCat, borderLabel, borderColor, undefined, pMode);
        }
      }
    }
  }

  // 2. Scan nearby connected buildings within radius 26 for Commute / Retail / Freight / Transit / Civic flows
  const radius = 26;
  const candidates: Array<{ tile: Tile; dist: number; isCrossCiv: boolean }> = [];
  for (let dy = -radius; dy <= radius; dy++) {
    const ny = oy + dy;
    if (ny < 0 || ny >= MAP_SIZE) continue;
    for (let dx = -radius; dx <= radius; dx++) {
      const nx = ox + dx;
      if (nx < 0 || nx >= MAP_SIZE || (dx === 0 && dy === 0)) continue;
      const ct = state.tiles[ny][nx];
      if (ct.structure === 'none' || ct.buildProgress < 100) continue;
      if (ct.multiTileOrigin && (ct.multiTileOrigin.x !== nx || ct.multiTileOrigin.y !== ny)) {
        continue;
      }
      const isCrossCiv =
        root.ownerCivId !== null && ct.ownerCivId !== null && ct.ownerCivId !== root.ownerCivId;
      if (isCrossCiv && !areCivsNonHostile(root.ownerCivId, ct.ownerCivId)) {
        continue;
      }
      candidates.push({ tile: ct, dist: Math.hypot(dx, dy), isCrossCiv });
    }
  }
  candidates.sort((a, b) => Number(a.isCrossCiv) - Number(b.isCrossCiv) || a.dist - b.dist);

  const isRes = RES_STRUCTS.has(st);
  const isShop = SHOP_STRUCTS.has(st);
  const isFreightSrc = FREIGHT_SRC_STRUCTS.has(st);
  const isTransit = TRANSIT_STRUCTS.has(st) || hasSubwayStation(root) || isViaductStation(root);
  const isWaterCorridor = isNavigableWater(root);
  const isRoadCorridor =
    isRoadPassableForQuery(root) || st === 'rail_track' || st === 'rail_bridge';

  let commuteCount = 0;
  let retailCount = 0;
  let freightCount = 0;
  let transitCount = 0;
  let civicCount = 0;

  for (const { tile: ct, isCrossCiv } of candidates) {
    if (links.length >= 8) break;
    const cst = ct.structure;
    const coord = { x: ct.x, y: ct.y };
    const cLabel = STRUCTURE_DEFS[cst].label;
    const xTag = isCrossCiv ? '🌐 ' : '';

    if (isCrossCiv) {
      const waterReach =
        (isWaterCorridor || st === 'ferry_terminal' || st === 'dock' || st === 'cargo_seaport') &&
        (isNavigableWater(ct) || cst === 'ferry_terminal' || cst === 'dock' || cst === 'cargo_seaport')
          ? findPathForMode(coord, 'water')
          : undefined;
      const railReach = isRailTile(root) && isRailTile(ct) ? findPathForMode(coord, 'rail') : undefined;
      const roadReach = findPathForMode(coord, 'road');
      if (!waterReach && !railReach && !roadReach) continue;
    }

    if (isWaterCorridor && (cst === 'ferry_terminal' || cst === 'dock' || cst === 'cargo_seaport')) {
      const wp = findPathForMode(coord, 'water');
      if (wp && transitCount < 3) {
        transitCount++;
        pushLink(
          coord,
          cst === 'cargo_seaport' ? 'freight' : 'transit',
          `${xTag}⛴️ ${cLabel}`,
          '#38bdf8',
          wp,
          'water'
        );
        continue;
      }
    }

    if ((TRANSIT_STRUCTS.has(cst) || hasSubwayStation(ct) || isViaductStation(ct)) && transitCount < 2 && !isTransit && !isCrossCiv) {
      transitCount++;
      pushLink(
        coord,
        'transit',
        `🚌 ${hasSubwayStation(ct) && cst !== 'metro_station' ? 'Subway Entrance' : cLabel}`,
        '#22d3ee'
      );
      continue;
    }

    if (isRes) {
      if (WORK_STRUCTS.has(cst) && commuteCount < 3) {
        commuteCount++;
        pushLink(coord, 'commute', `${xTag}💼 Work · ${cLabel}`, '#fbbf24');
      } else if (SHOP_STRUCTS.has(cst) && retailCount < 2) {
        retailCount++;
        pushLink(coord, 'retail', `${xTag}🛍️ Shop · ${cLabel}`, '#38bdf8');
      } else if (CIVIC_STRUCTS.has(cst) && civicCount < 2 && !isCrossCiv) {
        civicCount++;
        pushLink(coord, 'civic', `🎓 Civic · ${cLabel}`, '#a855f7');
      }
    } else if (isShop || st === 'office_tower') {
      if (FREIGHT_SRC_STRUCTS.has(cst) && freightCount < 2 && isShop) {
        freightCount++;
        pushLink(coord, 'freight', `${xTag}📦 Supply · ${cLabel}`, '#f97316');
      } else if (RES_STRUCTS.has(cst) && commuteCount < 3) {
        commuteCount++;
        pushLink(coord, 'commute', `${xTag}👥 Commuters · ${cLabel}`, '#4ade80');
      } else if (CIVIC_STRUCTS.has(cst) && civicCount < 1 && !isCrossCiv) {
        civicCount++;
        pushLink(coord, 'civic', `🏛️ ${cLabel}`, '#a855f7');
      }
    } else if (isFreightSrc) {
      if (FREIGHT_DST_STRUCTS.has(cst) && freightCount < 3) {
        freightCount++;
        pushLink(coord, 'freight', `${xTag}🚚 Freight → ${cLabel}`, '#f97316');
      } else if (RES_STRUCTS.has(cst) && commuteCount < 2) {
        commuteCount++;
        pushLink(coord, 'commute', `${xTag}👷 Workers · ${cLabel}`, '#fbbf24');
      }
    } else if (isTransit || isRoadCorridor) {
      if (RES_STRUCTS.has(cst) && commuteCount < 3) {
        commuteCount++;
        pushLink(coord, 'commute', `${xTag}🚶 Riders · ${cLabel}`, '#4ade80');
      } else if (WORK_STRUCTS.has(cst) && retailCount < 3) {
        retailCount++;
        pushLink(coord, 'retail', `${xTag}🏢 Dest · ${cLabel}`, '#38bdf8');
      }
    } else {
      // Civic / Military / Landmark building: show served neighborhoods
      if (RES_STRUCTS.has(cst) && civicCount < 4 && !isCrossCiv) {
        civicCount++;
        pushLink(coord, 'civic', `🏘️ Serves · ${cLabel}`, '#a855f7');
      } else if (WORK_STRUCTS.has(cst) && commuteCount < 2) {
        commuteCount++;
        pushLink(coord, 'commute', `${xTag}💼 ${cLabel}`, '#fbbf24');
      }
    }
  }

  return links;
}

let cachedRouteOriginKey = '';
let cachedRouteLinks: RouteQueryLink[] = [];

export function clearRouteQueryCache(): void {
  cachedRouteOriginKey = '';
  cachedRouteLinks = [];
}

export const ROUTE_CATEGORIES: readonly RouteQueryCategory[] = ['commute', 'retail', 'freight', 'transit', 'civic'];

/**
 * Names a route across refreshes. The numbers in a label (trips, minutes, riders) move from tick to tick, so only the
 * words before the first of them count.
 */
export function routeLinkKey(l: RouteQueryLink): string {
  return `${l.category}:${l.to.x},${l.to.y}:${l.label.split(/\d/)[0]}`;
}

/** The routes whose kind is switched on. */
export function filterRouteLinks(
  links: readonly RouteQueryLink[],
  cats: ReadonlySet<RouteQueryCategory>
): RouteQueryLink[] {
  return links.filter((l) => cats.has(l.category));
}

/** What the Route Query panel asks the overlay to show. */
export interface RouteQueryView {
  /** Draw this route alone (a row is hovered or focused). */
  focusKey?: string | null;
  /** Kinds switched on with the chips; all of them when absent. */
  categories?: ReadonlySet<RouteQueryCategory>;
}

export function drawRouteQueryOverlay(
  ctx: CanvasRenderingContext2D,
  state: WorldContext & { renderDirtyVersion?: number; transitLinesVersion?: number },
  cam: CameraState,
  vw: number,
  vh: number,
  originCoord: Coord,
  timeSec: number,
  view?: RouteQueryView
): void {
  const originTile = state.tiles[originCoord.y]?.[originCoord.x];
  if (!originTile || !canInspectRoutesOnTile(originTile)) return;

  const ox = originTile.multiTileOrigin ? originTile.multiTileOrigin.x : originTile.x;
  const oy = originTile.multiTileOrigin ? originTile.multiTileOrigin.y : originTile.y;
  const dirtyVer = state.renderDirtyVersion ?? 0;
  const linesVer = state.transitLinesVersion ?? 0;
  const cacheKey = `${ox},${oy}|${state.totalTicks}|${dirtyVer}|${linesVer}|${state.transitLines.length}|${state.odFlowIndex?.size ?? 0}|${originTile.structure}|${originTile.roadStyle ?? ''}`;
  let links = cachedRouteLinks;
  if (cacheKey !== cachedRouteOriginKey) {
    links = computeRouteQueryLinks(state, originTile);
    cachedRouteOriginKey = cacheKey;
    cachedRouteLinks = links;
  }
  const z = cam.zoom;
  const root = state.tiles[oy]?.[ox] ?? originTile;
  const pOrigin = tileToScreenElevated(ox, oy, root.elevation, cam, vw, vh);
  const oScreenX = pOrigin.x;
  const oScreenY = pOrigin.y + (TILE_H * z) / 2;

  ctx.save();

  // Pulsing origin beacon ring + bottleneck delay pill if delayed
  const pulse = 1 + 0.16 * Math.sin(timeSec * 4.2);
  ctx.strokeStyle = '#fde047';
  ctx.lineWidth = Math.max(1.6, 2.2 * z);
  ctx.beginPath();
  ctx.ellipse(oScreenX, oScreenY, 17 * z * pulse, 8.5 * z * pulse, 0, 0, Math.PI * 2);
  ctx.stroke();

  if ((root.bottleneckDelaySec ?? 0) >= 10 && z >= 0.45) {
    const warnTxt = `⚠️ +${root.bottleneckDelaySec}s delay`;
    ctx.font = '700 11px Inter, sans-serif';
    const pw = ctx.measureText(warnTxt).width + 12;
    const px = Math.max(6, Math.min(vw - pw - 6, oScreenX - pw / 2));
    const py = Math.max(6, oScreenY - 26 * z);
    ctx.fillStyle = 'rgba(127, 29, 29, 0.92)';
    ctx.strokeStyle = '#ef4444';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.roundRect(px, py, pw, 18, 5);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#fef2f2';
    ctx.textAlign = 'left';
    ctx.fillText(warnTxt, px + 6, py + 12.5);
  }

  const switchedOn = view?.categories ? filterRouteLinks(links, view.categories) : links;
  // A key that matches nothing (the list moved on since the row was hovered) leaves every arc up.
  const focused = view?.focusKey ? switchedOn.filter((l) => routeLinkKey(l) === view.focusKey) : [];
  for (const link of focused.length > 0 ? focused : switchedOn) {
    const i = links.indexOf(link); // each arc keeps its own bead timing whatever is hidden
    const dstTile = state.tiles[link.to.y]?.[link.to.x];
    if (!dstTile) continue;
    const pDst = tileToScreenElevated(link.to.x, link.to.y, dstTile.elevation, cam, vw, vh);
    const dScreenX = pDst.x;
    const dScreenY = pDst.y + (TILE_H * z) / 2;

    // 1. Draw street/corridor ground ribbon if a path was found
    if (link.path && link.path.length >= 2) {
      ctx.save();
      ctx.strokeStyle = link.color;
      ctx.globalAlpha = 0.58;
      ctx.lineWidth = Math.max(2.0, 3.0 * z);
      ctx.setLineDash([7 * z, 5 * z]);
      ctx.lineDashOffset = -timeSec * 28 * z;
      ctx.beginPath();
      link.path.forEach((pt, idx) => {
        const ptElev = state.tiles[pt.y]?.[pt.x]?.elevation ?? 1;
        const sc = tileToScreenElevated(pt.x, pt.y, ptElev, cam, vw, vh);
        const sx = sc.x;
        const sy = sc.y + (TILE_H * z) / 2;
        if (idx === 0) ctx.moveTo(sx, sy);
        else ctx.lineTo(sx, sy);
      });
      ctx.stroke();
      ctx.restore();
    }

    // 2. Draw elevated isometric quadratic Bézier arc + animated flow bead
    const span = Math.hypot(dScreenX - oScreenX, dScreenY - oScreenY);
    const arcLift = Math.min(92 * z, Math.max(24 * z, span * 0.26));
    const ctrlX = (oScreenX + dScreenX) * 0.5;
    const ctrlY = (oScreenY + dScreenY) * 0.5 - arcLift;

    ctx.save();
    ctx.strokeStyle = link.color;
    ctx.lineWidth = Math.max(1.6, 2.2 * z);
    ctx.setLineDash([6, 4]);
    ctx.lineDashOffset = -timeSec * 24;
    ctx.beginPath();
    ctx.moveTo(oScreenX, oScreenY - 4 * z);
    ctx.quadraticCurveTo(ctrlX, ctrlY, dScreenX, dScreenY - 4 * z);
    ctx.stroke();
    ctx.restore();

    // Animated commuter/freight pulse bead traveling along the Bézier curve
    const tFlow = (timeSec * 0.55 + i * 0.17) % 1;
    const inv = 1 - tFlow;
    const bx = inv * inv * oScreenX + 2 * inv * tFlow * ctrlX + tFlow * tFlow * dScreenX;
    const by =
      inv * inv * (oScreenY - 4 * z) +
      2 * inv * tFlow * ctrlY +
      tFlow * tFlow * (dScreenY - 4 * z);
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(bx, by, Math.max(2.3, 3.0 * z), 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = link.color;
    ctx.lineWidth = 1.4;
    ctx.stroke();

    // Destination ring + compact label pill
    ctx.strokeStyle = link.color;
    ctx.lineWidth = Math.max(1.4, 1.8 * z);
    ctx.beginPath();
    ctx.ellipse(dScreenX, dScreenY, 12 * z, 6 * z, 0, 0, Math.PI * 2);
    ctx.stroke();

    if (
      link.to.x === 0 ||
      link.to.x === MAP_SIZE - 1 ||
      link.to.y === 0 ||
      link.to.y === MAP_SIZE - 1
    ) {
      ctx.strokeStyle = '#fde047';
      ctx.lineWidth = Math.max(1.4, 1.8 * z);
      ctx.beginPath();
      ctx.ellipse(dScreenX, dScreenY, 18 * z * pulse, 9 * z * pulse, 0, 0, Math.PI * 2);
      ctx.stroke();
    }

    if (z >= 0.45 && dScreenX >= -60 && dScreenX <= vw + 60 && dScreenY >= -40 && dScreenY <= vh + 40) {
      ctx.font = '600 11px Inter, sans-serif';
      const padX = 6;
      const tw = ctx.measureText(link.label).width + padX * 2;
      const lx = Math.max(6, Math.min(vw - tw - 6, dScreenX - tw / 2));
      const ly = Math.max(6, Math.min(vh - 24, dScreenY - 24 * z));
      ctx.fillStyle = 'rgba(15, 23, 42, 0.88)';
      ctx.strokeStyle = link.color;
      ctx.lineWidth = 1.1;
      ctx.beginPath();
      ctx.roundRect(lx, ly, tw, 18, 5);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#f8fafc';
      ctx.textAlign = 'left';
      ctx.fillText(link.label, lx + padX, ly + 12.5);
    }
  }

  ctx.restore();
}

// ---------------------------------------------------------------------------
// Phase 2 player tools: selection route view + transit stop editor (pure data helpers)
// ---------------------------------------------------------------------------

type OdFlowLike = {
  origin: Coord;
  dest: Coord;
  category: string;
  primaryMode: string;
  trips: number;
  travelMin: number;
  path: Coord[];
};

type OdStateLike = Pick<WorldContext, 'tiles'> & { odFlowIndex?: Map<string, OdFlowLike[]> };

export interface SelectionFlowRow {
  mode: string;
  category: string;
  trips: number;
  minutes: number;
  origin: Coord;
  dest: Coord;
  /** 'out' = commuters leave the selection, 'in' = they arrive, 'through' = flow passes over a selected road tile. */
  direction: 'out' | 'in' | 'through';
}

export interface RoadSelectionInfo {
  trafficLoad: number;
  capacity: number;
  bottleneckDelaySec: number;
}

const ROAD_LIKE_STRUCTS = new Set<StructureType>(['road', 'bridge', 'highway_ramp', 'highway_interchange', 'roundabout']);

export function isRoadSelection(t: Tile | null | undefined): boolean {
  return Boolean(t && ROAD_LIKE_STRUCTS.has(t.structure));
}

/**
 * Flows for the selected tile. Building: origin or dest within the footprint +2. Road tile: flows whose path crosses
 * it. Top flows first, capped at `limit`.
 */
export function selectionFlows(state: OdStateLike, tile: Tile, limit = 6): SelectionFlowRow[] {
  const index = state.odFlowIndex;
  if (!index || index.size === 0) return [];
  const ox = tile.multiTileOrigin ? tile.multiTileOrigin.x : tile.x;
  const oy = tile.multiTileOrigin ? tile.multiTileOrigin.y : tile.y;
  const root = state.tiles[oy]?.[ox] ?? tile;
  const road = isRoadSelection(root);
  const { w, h } = road ? { w: 1, h: 1 } : getMultiTileSize(root);
  const seen = new Set<object>();
  const picked: SelectionFlowRow[] = [];
  const inFoot = (c: Coord) => c.x >= ox - 2 && c.x <= ox + w + 1 && c.y >= oy - 2 && c.y <= oy + h + 1;
  const consider = (fl: OdFlowLike) => {
    if (seen.has(fl)) return;
    seen.add(fl);
    let direction: SelectionFlowRow['direction'] | null = null;
    if (road) {
      if (fl.path?.some((p) => p.x === tile.x && p.y === tile.y)) direction = 'through';
    } else if (inFoot(fl.origin)) direction = 'out';
    else if (inFoot(fl.dest)) direction = 'in';
    if (!direction) return;
    picked.push({
      mode: fl.primaryMode,
      category: fl.category,
      trips: fl.trips,
      minutes: fl.travelMin,
      origin: fl.origin,
      dest: fl.dest,
      direction,
    });
  };
  if (road) {
    // Flows are indexed by endpoint buckets, so a through-flow may sit anywhere: scan every bucket once.
    index.forEach((bucket) => bucket.forEach(consider));
  } else {
    for (let dy = -2; dy <= h + 1; dy++) {
      for (let dx = -2; dx <= w + 1; dx++) {
        const bucket = index.get(`${ox + dx},${oy + dy}`);
        if (bucket) for (const fl of bucket) consider(fl);
      }
    }
  }
  return topFlowsByTrips(picked, limit);
}

export function roadSelectionInfo(tile: Tile): RoadSelectionInfo | null {
  if (!isRoadSelection(tile)) return null;
  return {
    trafficLoad: tile.trafficLoad ?? 0,
    capacity: Math.round(roadSpec(tile).capacity),
    bottleneckDelaySec: tile.bottleneckDelaySec ?? 0,
  };
}

const FLOW_MODE_LABEL: Record<string, string> = {
  car: 'drive',
  highway: 'highway',
  park_and_ride: 'park & ride',
  bus: 'bus',
  tram: 'tram',
  subway: 'subway',
  rail: 'rail',
  freight_rail: 'freight rail',
  ferry: 'ferry',
  walk: 'walk',
  bike: 'bike',
};

function escHtml(s: unknown): string {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/** HTML block for the inspector: road stats (road tiles) plus the top flows list. */
export function renderRouteViewHtml(state: OdStateLike, tile: Tile): string {
  const rows = selectionFlows(state, tile);
  const road = roadSelectionInfo(tile);
  const roadHtml = road
    ? `<div class="insp-k" data-route-view="road">🛣️ Load <strong>${road.trafficLoad}%</strong> · Capacity <strong>${road.capacity}</strong> veh/tile · Bottleneck delay <strong>${road.bottleneckDelaySec}s</strong></div>`
    : '';
  const arrow = (d: SelectionFlowRow['direction']) => (d === 'out' ? '→ to' : d === 'in' ? '← from' : '↔');
  const rowsHtml =
    rows.length > 0
      ? rows
          .map((r) => {
            const other = r.direction === 'in' ? r.origin : r.dest;
            const where =
              r.direction === 'through'
                ? `(${r.origin.x},${r.origin.y}) → (${r.dest.x},${r.dest.y})`
                : `${arrow(r.direction)} (${other.x},${other.y})`;
            return `<li data-flow-dir="${r.direction}">${escHtml(FLOW_MODE_LABEL[r.mode] ?? r.mode)} ${escHtml(where)} · <strong>${r.trips}</strong> trips · ${r.minutes}m</li>`;
          })
          .join('')
      : '<li class="insp-k">No simulated commuter flows here yet</li>';
  return `<div class="insp-upgrade" data-route-view="flows">
    <div class="insp-k"><strong>🧭 ${road ? 'Traffic through this road' : 'Where commuters go and come from'}</strong></div>
    ${roadHtml}
    <ul class="insp-flow-list" aria-label="Top commuter flows">${rowsHtml}</ul>
  </div>`;
}

const STATION_STRUCTS = new Set<StructureType>([
  'train_station',
  'grand_central',
  'grand_central_hall',
  'gondola_station',
  'funicular_station',
  'metro_station',
  'transit_portal',
  'ferry_terminal',
  'transit_depot',
]);

function isStopCandidateTile(t: Tile | undefined): boolean {
  return Boolean(t && (t.hasBusStop || t.manualStopKind || STATION_STRUCTS.has(t.structure) || isViaductStation(t)));
}

type LineGeom = { path?: Coord[]; from: Coord; to: Coord; stops?: Coord[]; mode?: TransitMode; loop?: boolean };

function isModeStationTile(t: Tile | undefined, mode?: TransitMode): boolean {
  if (!t) return false;
  if (!mode) return isStopCandidateTile(t);
  if (mode === 'metro') {
    return Boolean(
      t.hasSubwayStation ||
        t.structure === 'metro_station' ||
        t.structure === 'grand_central' ||
        t.structure === 'grand_central_hall' ||
        t.structure === 'transit_portal'
    );
  }
  if (mode === 'rail' || mode === 'el_rail' || mode === 'hsr') {
    return (
      t.structure === 'train_station' ||
      t.structure === 'grand_central' ||
      t.structure === 'grand_central_hall' ||
      t.structure === 'transit_portal'
    );
  }
  if (mode === 'freight_rail') {
    return t.structure === 'freight_depot' || t.structure === 'cargo_seaport' || t.structure === 'train_station';
  }
  if (mode === 'ferry') {
    return t.structure === 'ferry_terminal' || t.structure === 'dock';
  }
  if (mode === 'tram') {
    return t.manualStopKind === 'tram' || t.structure === 'transit_depot' || t.structure === 'train_station' || t.structure === 'grand_central';
  }
  return Boolean(t.hasBusStop || t.manualStopKind === 'bus' || STATION_STRUCTS.has(t.structure));
}

function stationStopLabel(t: Tile | undefined, c: Coord): string {
  const coord = `(${c.x},${c.y})`;
  if (!t) return coord;
  if (t.structure === 'grand_central') return `Grand Central ${coord}`;
  if (t.structure === 'grand_central_hall') return `Grand Central Hall ${coord}`;
  if (t.structure === 'gondola_station') return `Gondola Stn ${coord}`;
  if (t.structure === 'funicular_station') return `Funicular Stn ${coord}`;
  if (t.structure === 'bike_share_dock') return `Bike Share ${coord}`;
  if (t.structure === 'metro_station' || t.hasSubwayStation) return `Subway Stn ${coord}`;
  if (t.structure === 'train_station') return `Train Stn ${coord}`;
  if (t.structure === 'transit_portal') return `Rail Portal ${coord}`;
  if (t.structure === 'freight_depot') return `Freight Depot ${coord}`;
  if (t.structure === 'ferry_terminal') return `Ferry Pier ${coord}`;
  if (t.structure === 'transit_depot') return `Transit Depot ${coord}`;
  if (t.manualStopKind === 'tram') return `Tram Stop ${coord}`;
  if (t.manualStopKind === 'bus' || t.hasBusStop) return `Bus Stop ${coord}`;
  return coord;
}

/**
 * Candidate stops that can be added to a line.
 * For Metro, Rail, El-Rail, Freight & Ferry: scans all matching stations across the map (sorted by distance to the line)
 * so players can extend a line to any station on the network. For Bus/Tram (or untyped lines): scans within 2 tiles of the path.
 */
export function candidateStopsForLine(line: LineGeom, tiles: Tile[][]): Coord[] {
  const taken = new Set<string>([line.from, line.to, ...(line.stops ?? [])].map((c) => `${c.x},${c.y}`));
  const out: Coord[] = [];
  const seen = new Set<string>();
  if (
    line.mode === 'metro' ||
    line.mode === 'rail' ||
    line.mode === 'el_rail' ||
    line.mode === 'hsr' ||
    line.mode === 'freight_rail' ||
    line.mode === 'ferry'
  ) {
    const anchors = [line.from, ...(line.stops ?? []), line.to];
    const scored: Array<{ c: Coord; d: number }> = [];
    for (let y = 0; y < tiles.length; y++) {
      const row = tiles[y];
      for (let x = 0; x < row.length; x++) {
        const t = row[x];
        if (!t || (t.multiTileOrigin && (t.multiTileOrigin.x !== x || t.multiTileOrigin.y !== y))) continue;
        const k = `${x},${y}`;
        if (taken.has(k) || !isModeStationTile(t, line.mode)) continue;
        let bestD = Infinity;
        for (const a of anchors) {
          const d = Math.hypot(x - a.x, y - a.y);
          if (d < bestD) bestD = d;
        }
        scored.push({ c: { x, y }, d: bestD });
      }
    }
    scored.sort((a, b) => a.d - b.d || a.c.y - b.c.y || a.c.x - b.c.x);
    return scored.slice(0, 24).map((s) => s.c);
  }
  for (const p of line.path ?? []) {
    for (let dy = -2; dy <= 2; dy++) {
      for (let dx = -2; dx <= 2; dx++) {
        const x = p.x + dx;
        const y = p.y + dy;
        const k = `${x},${y}`;
        if (seen.has(k)) continue;
        seen.add(k);
        if (taken.has(k)) continue;
        if (isModeStationTile(tiles[y]?.[x], line.mode)) out.push({ x, y });
      }
    }
  }
  return out;
}

export type StopEdit =
  | { kind: 'add'; stop: Coord }
  | { kind: 'remove'; index: number }
  | { kind: 'move'; index: number; delta: -1 | 1 };

/** New stops array for an edit, or null when the edit is a no-op / invalid. Adds insert in path order. */
export function applyStopEdit(line: Pick<LineGeom, 'path' | 'stops'>, edit: StopEdit): Coord[] | null {
  const stops = (line.stops ?? []).map((s) => ({ x: s.x, y: s.y }));
  if (edit.kind === 'remove') {
    if (edit.index < 0 || edit.index >= stops.length) return null;
    stops.splice(edit.index, 1);
    return stops;
  }
  if (edit.kind === 'move') {
    const j = edit.index + edit.delta;
    if (edit.index < 0 || edit.index >= stops.length || j < 0 || j >= stops.length) return null;
    [stops[edit.index], stops[j]] = [stops[j], stops[edit.index]];
    return stops;
  }
  if (stops.some((s) => s.x === edit.stop.x && s.y === edit.stop.y)) return null;
  const pathIdx = (c: Coord): number => {
    const path = line.path ?? [];
    let best = 0;
    let bestD = Infinity;
    for (let i = 0; i < path.length; i++) {
      const d = Math.abs(path[i].x - c.x) + Math.abs(path[i].y - c.y);
      if (d < bestD) {
        bestD = d;
        best = i;
      }
    }
    return best;
  };
  const at = pathIdx(edit.stop);
  let ins = stops.length;
  for (let i = 0; i < stops.length; i++) {
    if (pathIdx(stops[i]) > at) {
      ins = i;
      break;
    }
  }
  stops.splice(ins, 0, { x: edit.stop.x, y: edit.stop.y });
  return stops;
}

/** Stop editor HTML for one line card. Boardings / tripRiders render only when the sim supplied them. */
export function renderStopEditorHtml(
  line: LineGeom & {
    id: string;
    stopBoardings?: Array<{ x: number; y: number; boardings: number }>;
    tripRiders?: number;
  },
  tiles: Tile[][]
): string {
  const stops = line.stops ?? [];
  const id = escHtml(line.id);
  const fmt = (c: Coord) => stationStopLabel(tiles[c.y]?.[c.x], c);
  const bd = (c: Coord) => {
    const v = line.stopBoardings?.find((b) => b.x === c.x && b.y === c.y)?.boardings;
    return v === undefined ? '' : ` · <span data-stop-boardings>${v} boardings/day</span>`;
  };
  const stopRows = stops
    .map(
      (s, i) => `<li data-stop-index="${i}">
        <span>Stop ${i + 2} · ${escHtml(fmt(s))}${bd(s)}</span>
        <button type="button" class="mini-btn" data-transit-op="stop-up" data-line-id="${id}" data-stop-index="${i}" aria-label="Move stop ${i + 1} earlier"${i === 0 ? ' disabled' : ''}>↑</button>
        <button type="button" class="mini-btn" data-transit-op="stop-down" data-line-id="${id}" data-stop-index="${i}" aria-label="Move stop ${i + 1} later"${i === stops.length - 1 ? ' disabled' : ''}>↓</button>
        <button type="button" class="mini-btn" data-transit-op="stop-remove" data-line-id="${id}" data-stop-index="${i}" aria-label="Remove stop ${i + 1} at ${s.x},${s.y}">✕</button>
      </li>`
    )
    .join('');
  const candidates = candidateStopsForLine(line, tiles);
  const options = candidates.map((c) => `<option value="${c.x},${c.y}">${escHtml(fmt(c))}</option>`).join('');
  const dis = candidates.length === 0 ? ' disabled' : '';
  const riders =
    line.tripRiders !== undefined ? `<span class="insp-k" data-trip-riders>${line.tripRiders} trip riders/day</span>` : '';
  const loopNote = line.loop ? `<li><span>🔄 Returns to Stop 1 · ${escHtml(fmt(line.from))}</span></li>` : '';
  return `<details class="stop-editor" data-line-id="${id}">
    <summary>Stops (${stops.length + 2}${line.loop ? ' · 🔄 Loop' : ''})</summary>
    ${riders}
    <ul aria-label="Line stops">
      <li><span>Stop 1 · ${escHtml(fmt(line.from))}${bd(line.from)}</span></li>
      ${stopRows}
      <li><span>Stop ${stops.length + 2} · ${escHtml(fmt(line.to))}${bd(line.to)}</span></li>
      ${loopNote}
    </ul>
    <div class="stop-add">
      <select data-stop-pick data-line-id="${id}" aria-label="Stop to add"${dis}>
        ${options || '<option value="">No additional stations available</option>'}
      </select>
      <button type="button" class="mini-btn" data-transit-op="stop-add" data-line-id="${id}" aria-label="Add selected stop to line"${dis}>+ Add stop</button>
    </div>
  </details>`;
}
