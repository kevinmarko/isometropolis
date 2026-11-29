import { findShortestGridPath, isRailTile } from '../sim/citySystems.ts';
import { STRUCTURE_DEFS, getMultiTileSize, hasSubwayStation } from '../sim/constants.ts';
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
  'farm',
  'lumber_camp',
  'mine',
  'academy',
  'university',
  'hospital',
  'ferry_terminal',
  'cargo_seaport',
]);
const SHOP_STRUCTS = new Set<StructureType>(['market', 'tavern', 'emporium', 'bank']);
const FREIGHT_SRC_STRUCTS = new Set<StructureType>([
  'farm',
  'granary',
  'lumber_camp',
  'mine',
  'workshop',
  'warehouse',
  'factory',
  'dock',
  'cargo_seaport',
]);
const FREIGHT_DST_STRUCTS = new Set<StructureType>([
  'warehouse',
  'market',
  'emporium',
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
  'university',
  'academy',
  'hospital',
  'park',
  'amphitheater',
  'stadium',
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
      return (
        findShortestGridPath(
          from,
          target,
          (px, py) =>
            (px === ox && py === oy) ||
            (px === target.x && py === target.y) ||
            isRailTile(state.tiles[py]?.[px]),
          160
        ) ?? undefined
      );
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
        tl.mode === 'rail'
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
        tl.mode === 'rail'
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
        if (conn.kind === 'sea' && !(st === 'canal' || st === 'drawbridge' || st === 'ferry_terminal' || st === 'cargo_seaport' || st === 'dock')) {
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
  const isTransit = TRANSIT_STRUCTS.has(st) || hasSubwayStation(root);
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

    if ((TRANSIT_STRUCTS.has(cst) || hasSubwayStation(ct)) && transitCount < 2 && !isTransit && !isCrossCiv) {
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

export function drawRouteQueryOverlay(
  ctx: CanvasRenderingContext2D,
  state: WorldContext & { renderDirtyVersion?: number; transitLinesVersion?: number },
  cam: CameraState,
  vw: number,
  vh: number,
  originCoord: Coord,
  timeSec: number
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

  for (let i = 0; i < links.length; i++) {
    const link = links[i];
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
