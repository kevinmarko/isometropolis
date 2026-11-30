import {
  BridgeKind,
  CardinalDir8,
  Coord,
  CorridorDragPlan,
  MAP_SIZE,
  RoadStyle,
  ToolId,
} from '../types.ts';
import type { Tile } from '../types.ts';
import type { WorldState } from './engine.ts';
import { BRIDGE_KIND_DEFS, ERA_DEFS, ROAD_STYLE_DEFS, STRUCTURE_DEFS } from './constants.ts';
import { canStampElevatedDeckTile, elRailInHighwayPath, partnerOffsetFor } from './highwayBuild.ts';

/** Longest 45-degree drag and largest block ring a single corridor drag lays. Longer drags are trimmed with a notice. */
export const MAX_DIAGONAL_CORRIDOR_TILES = MAP_SIZE;
export const MAX_BLOCK_RING_TILES = 512;

export type CorridorBridgeSpan = CorridorDragPlan['bridgeSpans'][number];

/** Any finished deck over water: road bridge, drawbridge or rail bridge. */
export function isBridgeStructure(structure: Tile['structure']): boolean {
  return structure === 'bridge' || structure === 'drawbridge' || structure === 'rail_bridge';
}

/**
 * Why a bridge kind can't carry this span (era, deep water, max span, rail), or null when it can.
 * The engine, the bridge picker and the Bridge selector all use this one check.
 */
export function bridgeKindProblem(
  kind: BridgeKind,
  span: Pick<CorridorBridgeSpan, 'spanLen' | 'waterDepth'>,
  ctx: { era: number; infiniteMana: boolean; isRail?: boolean }
): string | null {
  const def = BRIDGE_KIND_DEFS[kind];
  if (!def) return 'Unknown bridge type.';
  if (!ctx.infiniteMana && ctx.era < def.minEra) return `${def.label} requires ${ERA_DEFS[def.minEra].name}.`;
  if (ctx.isRail ? !def.allowRail : !def.allowRoad) return `${def.label} can't carry ${ctx.isRail ? 'rail' : 'roads'}.`;
  if (span.waterDepth === 'deep' && !def.allowDeepWater) return `${def.label} is shallow-water only (this crossing is deep).`;
  if (span.spanLen > def.maxSpan) return `${def.label} spans at most ${def.maxSpan} tiles (this crossing is ${span.spanLen}).`;
  return null;
}

export function isOpenWaterTile(t: Tile | undefined): boolean {
  return Boolean(t && t.elevation === 0 && (t.terrain === 'water' || t.terrain === 'deep_water'));
}

/** Price of building one fresh corridor tile (road/rail on land, or a bridge deck of `bridgeKind` on water). */
export function corridorTileCost(
  t: Tile,
  tool: ToolId,
  roadStyle: RoadStyle,
  bridgeKind: BridgeKind
): { wood: number; stone: number; gold: number } {
  if (isOpenWaterTile(t)) {
    const bDef = BRIDGE_KIND_DEFS[bridgeKind];
    return { wood: bDef.woodCost, stone: bDef.stoneCost, gold: bDef.goldCost };
  }
  const tunnel = t.elevation >= 3;
  if (tool === 'civ_rail') {
    const railDef = STRUCTURE_DEFS.rail_track;
    return { wood: railDef.woodCost, stone: railDef.stoneCost + (tunnel ? 4 : 0), gold: railDef.goldCost };
  }
  const rDef = ROAD_STYLE_DEFS[roadStyle];
  return { wood: rDef.woodCost, stone: rDef.stoneCost + (tunnel ? 4 : 0), gold: rDef.goldCost + (tunnel ? 3 : 0) };
}

export interface CorridorDragRequest {
  tool: ToolId;
  start: Coord;
  end: Coord;
  flipBend?: boolean;
  straightLock?: boolean;
  blockRing?: boolean;
  allowDiagonal?: boolean;
  snap?: boolean;
  roadStyle?: RoadStyle;
  bridgeKind?: BridgeKind;
  autoApproveTunnels?: boolean;
}

const inMap = (x: number, y: number): boolean => x >= 0 && y >= 0 && x < MAP_SIZE && y < MAP_SIZE;

function coordKey(x: number, y: number): string {
  return `${x},${y}`;
}

export function stepToCardinalDir8(dx: number, dy: number): CardinalDir8 {
  const sx = Math.sign(dx);
  const sy = Math.sign(dy);
  if (sx === 0 && sy < 0) return 0; // N
  if (sx > 0 && sy < 0) return 1; // NE
  if (sx > 0 && sy === 0) return 2; // E
  if (sx > 0 && sy > 0) return 3; // SE
  if (sx === 0 && sy > 0) return 4; // S
  if (sx < 0 && sy > 0) return 5; // SW
  if (sx < 0 && sy === 0) return 6; // W
  return 7; // NW
}

/**
 * Axis (as a cardinal dir: 4 = N-S, 2 = E-W) for a lone bridge deck tile with no drag direction to go by:
 * the way the crossing runs is where land or a road/rail on both shores meets it, not a fixed east-west default.
 */
export function inferBridgeAxisDir(tiles: Tile[][], x: number, y: number): CardinalDir8 {
  const score = (a: Tile | undefined, b: Tile | undefined): number => {
    const one = (nt: Tile | undefined): number => {
      if (!nt) return 0;
      if (isBridgeStructure(nt.structure)) return 3;
      if (nt.structure === 'road' || nt.structure === 'rail_track' || nt.structure === 'roundabout' || nt.structure === 'toll_booth') return 3;
      return isOpenWaterTile(nt) ? 0 : 1;
    };
    const sa = one(a);
    const sb = one(b);
    return sa + sb + (sa > 0 && sb > 0 ? 2 : 0);
  };
  const ns = score(tiles[y - 1]?.[x], tiles[y + 1]?.[x]);
  const ew = score(tiles[y]?.[x - 1], tiles[y]?.[x + 1]);
  return ns > ew ? 4 : 2;
}

/**
 * A 45-degree line over open water would make a bridge of deck tiles that only touch at corners (each one a
 * separate, axis-less 1x1 deck), so a diagonal drag that wets its feet is laid as the orthogonal L instead.
 */
function diagonalCrossesWater(state: WorldState, start: Coord, end: Coord): boolean {
  let cx = start.x;
  let cy = start.y;
  for (let n = 0; n <= MAP_SIZE * 2 && (cx !== end.x || cy !== end.y); n++) {
    cx += Math.sign(end.x - cx);
    cy += Math.sign(end.y - cy);
    const t = state.tiles[cy]?.[cx];
    if (t && isOpenWaterTile(t) && !isBridgeStructure(t.structure)) return true;
  }
  return false;
}

function addDiagEdgeBit(map: Map<string, number>, x: number, y: number, bit: number): void {
  const k = coordKey(x, y);
  map.set(k, (map.get(k) ?? 0) | bit);
}

function recordDiagStep(map: Map<string, number>, ax: number, ay: number, bx: number, by: number): void {
  const dx = bx - ax;
  const dy = by - ay;
  if (dx === 1 && dy === -1) {
    addDiagEdgeBit(map, ax, ay, 1); // NE
    addDiagEdgeBit(map, bx, by, 4); // SW
  } else if (dx === 1 && dy === 1) {
    addDiagEdgeBit(map, ax, ay, 2); // SE
    addDiagEdgeBit(map, bx, by, 8); // NW
  } else if (dx === -1 && dy === 1) {
    addDiagEdgeBit(map, ax, ay, 4); // SW
    addDiagEdgeBit(map, bx, by, 1); // NE
  } else if (dx === -1 && dy === -1) {
    addDiagEdgeBit(map, ax, ay, 8); // NW
    addDiagEdgeBit(map, bx, by, 2); // SE
  }
}

function countRoadDegree(state: WorldState, x: number, y: number): number {
  let deg = 0;
  for (const [dx, dy] of [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
  ]) {
    const nt = state.tiles[y + dy]?.[x + dx];
    if (nt && (nt.structure === 'road' || nt.structure === 'bridge' || nt.structure === 'roundabout')) {
      deg++;
    }
  }
  return deg;
}

function clampStraightAxisDrift(start: Coord, end: Coord): Coord {
  const adx = Math.abs(end.x - start.x);
  const ady = Math.abs(end.y - start.y);
  if (Math.max(adx, ady) >= 3 && Math.min(adx, ady) === 1) {
    return adx > ady ? { x: end.x, y: start.y } : { x: start.x, y: end.y };
  }
  return end;
}

function findSnapEndpoint(state: WorldState, start: Coord, end: Coord, tool: ToolId): Coord | undefined {
  if (tool !== 'civ_road' && tool !== 'civ_highway' && tool !== 'civ_rail') return undefined;
  const cur = state.tiles[end.y]?.[end.x];
  if (!cur) return undefined;
  if (
    cur.structure === 'road' ||
    cur.structure === 'bridge' ||
    cur.structure === 'roundabout' ||
    cur.structure === 'highway_ramp' ||
    cur.structure === 'rail_track' ||
    cur.structure === 'rail_bridge' ||
    cur.elevatedDeck?.kind === 'highway'
  ) {
    return undefined;
  }
  const dragDx = end.x - start.x;
  const dragDy = end.y - start.y;
  if (Math.abs(dragDx) + Math.abs(dragDy) < 1) return undefined;
  const horizStraight = dragDy === 0 && dragDx !== 0;
  const vertStraight = dragDx === 0 && dragDy !== 0;

  let best: Coord | undefined;
  let bestScore = 0;
  for (const [dx, dy] of [
    [0, -1],
    [1, 0],
    [0, 1],
    [-1, 0],
  ]) {
    if (horizStraight && (dy !== 0 || dx !== Math.sign(dragDx))) continue;
    if (vertStraight && (dx !== 0 || dy !== Math.sign(dragDy))) continue;
    const nx = end.x + dx;
    const ny = end.y + dy;
    const nt = state.tiles[ny]?.[nx];
    if (!nt) continue;
    let score = 0;
    if (tool === 'civ_highway' && nt.elevatedDeck?.kind === 'highway') score = 4;
    else if (tool === 'civ_road' && (nt.structure === 'road' || nt.structure === 'bridge' || nt.structure === 'roundabout')) {
      const deg = countRoadDegree(state, nx, ny);
      if (deg >= 3 || nt.structure === 'bridge' || nt.tunnelTube?.isPortal || deg === 1) score = deg >= 3 ? 3 : 2;
    } else if (tool === 'civ_rail' && (nt.structure === 'rail_track' || nt.structure === 'rail_bridge')) {
      score = 2;
    }
    if (score > bestScore) {
      bestScore = score;
      best = { x: nx, y: ny };
    }
  }
  return best;
}

export function planCorridorDrag(state: WorldState, req: CorridorDragRequest): CorridorDragPlan {
  const start: Coord = {
    x: Math.max(0, Math.min(MAP_SIZE - 1, Math.round(req.start.x))),
    y: Math.max(0, Math.min(MAP_SIZE - 1, Math.round(req.start.y))),
  };
  let end: Coord = {
    x: Math.max(0, Math.min(MAP_SIZE - 1, Math.round(req.end.x))),
    y: Math.max(0, Math.min(MAP_SIZE - 1, Math.round(req.end.y))),
  };

  const isBlockRing = req.tool === 'civ_road' && Boolean(req.blockRing);
  if (!req.straightLock && !isBlockRing) {
    end = clampStraightAxisDrift(start, end);
  }

  let snapTarget: Coord | undefined;
  if (req.snap && !req.straightLock && !req.blockRing) {
    const preSnapIsDiag45 =
      Boolean(req.allowDiagonal) &&
      (req.tool === 'civ_road' || req.tool === 'civ_rail') &&
      Math.abs(end.x - start.x) >= 2 &&
      Math.abs(end.y - start.y) >= 2 &&
      Math.abs(Math.abs(end.x - start.x) - Math.abs(end.y - start.y)) <= 1;
    const snapped = findSnapEndpoint(state, start, end, req.tool);
    if (
      snapped &&
      (!preSnapIsDiag45 ||
        (Math.abs(snapped.x - start.x) >= 2 &&
          Math.abs(snapped.y - start.y) >= 2 &&
          Math.abs(Math.abs(snapped.x - start.x) - Math.abs(snapped.y - start.y)) <= 1))
    ) {
      end = snapped;
      snapTarget = snapped;
    }
  }

  let mode: CorridorDragPlan['mode'] = 'ortho_l';
  let forceDiag = false;
  if (req.straightLock && (end.x !== start.x || end.y !== start.y)) {
    const dx = end.x - start.x;
    const dy = end.y - start.y;
    const ang = Math.atan2(dy, dx);
    const oct = Math.round(ang / (Math.PI / 4));
    const snappedAng = oct * (Math.PI / 4);
    const ux = Math.round(Math.cos(snappedAng));
    const uy = Math.round(Math.sin(snappedAng));
    const dist = Math.max(Math.abs(dx), Math.abs(dy));
    end = {
      x: Math.max(0, Math.min(MAP_SIZE - 1, start.x + ux * dist)),
      y: Math.max(0, Math.min(MAP_SIZE - 1, start.y + uy * dist)),
    };
    if (ux !== 0 && uy !== 0) {
      mode = 'diagonal_45';
      forceDiag = true;
    } else {
      mode = 'straight_lock';
    }
  }

  const coords: Coord[] = [];
  const notices: string[] = [];
  const seen = new Set<string>();
  const diagEdgesByKey = new Map<string, number>();
  const dirByKey = new Map<string, CardinalDir8>();

  const pushPt = (px: number, py: number) => {
    if (!inMap(px, py)) return;
    const k = coordKey(px, py);
    if (!seen.has(k)) {
      seen.add(k);
      coords.push({ x: px, y: py });
    }
  };

  if (req.tool === 'civ_road' && req.blockRing && (start.x !== end.x || start.y !== end.y)) {
    mode = 'block_ring';
    const minX = Math.min(start.x, end.x);
    const maxX = Math.max(start.x, end.x);
    const minY = Math.min(start.y, end.y);
    const maxY = Math.max(start.y, end.y);
    for (let x = minX; x <= maxX; x++) pushPt(x, minY);
    for (let y = minY; y <= maxY; y++) pushPt(maxX, y);
    for (let x = maxX; x >= minX; x--) pushPt(x, maxY);
    for (let y = maxY; y >= minY; y--) pushPt(minX, y);
    if (coords.length > MAX_BLOCK_RING_TILES) {
      notices.push(`Block ring trimmed to ${MAX_BLOCK_RING_TILES} of ${coords.length} tiles; draw smaller rings.`);
      coords.length = MAX_BLOCK_RING_TILES;
    }
  } else if (
    (forceDiag ||
      (req.allowDiagonal &&
        Math.abs(end.x - start.x) >= 2 &&
        Math.abs(end.y - start.y) >= 2 &&
        Math.abs(Math.abs(end.x - start.x) - Math.abs(end.y - start.y)) <= 1)) &&
    (req.tool === 'civ_road' || req.tool === 'civ_rail') &&
    !diagonalCrossesWater(state, start, end)
  ) {
    mode = 'diagonal_45';
    let cx = start.x;
    let cy = start.y;
    pushPt(cx, cy);
    while (cx !== end.x || cy !== end.y) {
      const nx = cx + Math.sign(end.x - cx);
      const ny = cy + Math.sign(end.y - cy);
      if (nx !== cx && ny !== cy) {
        recordDiagStep(diagEdgesByKey, cx, cy, nx, ny);
      }
      cx = nx;
      cy = ny;
      pushPt(cx, cy);
      if (coords.length >= MAX_DIAGONAL_CORRIDOR_TILES && (cx !== end.x || cy !== end.y)) {
        notices.push(`Diagonal drag trimmed to ${MAX_DIAGONAL_CORRIDOR_TILES} tiles.`);
        break;
      }
    }
  } else {
    if (mode === 'diagonal_45') mode = 'ortho_l'; // diagonal over water falls back to the L
    const horizontalFirst = !req.flipBend;
    const walkX = (yFixed: number) => {
      const sx = Math.sign(end.x - start.x);
      let x = start.x;
      while (true) {
        pushPt(x, yFixed);
        if (x === end.x) break;
        x += sx;
      }
    };
    const walkY = (xFixed: number) => {
      const sy = Math.sign(end.y - start.y);
      let y = start.y;
      while (true) {
        pushPt(xFixed, y);
        if (y === end.y) break;
        y += sy;
      }
    };
    if (horizontalFirst) {
      walkX(start.y);
      walkY(end.x);
    } else {
      walkY(start.x);
      walkX(end.y);
    }
    if (req.tool === 'civ_highway') {
      mode = 'highway_2wide';
    }
  }

  for (let i = 0; i < coords.length; i++) {
    const cur = coords[i];
    const next = coords[i + 1];
    const prev = coords[i - 1];
    const dir = next
      ? stepToCardinalDir8(next.x - cur.x, next.y - cur.y)
      : prev
        ? stepToCardinalDir8(cur.x - prev.x, cur.y - prev.y)
        : 2;
    dirByKey.set(coordKey(cur.x, cur.y), dir);
  }

  // Analyze bridge water spans along the corridor. Water that already carries a deck is not a span to build
  // (dragging over a finished bridge keeps it), and a span with no landing at the end of the drag is dropped.
  const bridgeSpans: CorridorDragPlan['bridgeSpans'] = [];
  const droppedWater = new Set<string>();
  if (req.tool === 'civ_road' || req.tool === 'civ_rail' || req.tool === 'civ_highway') {
    let curRun: Coord[] = [];
    let runStart = -1;
    let isDeep = false;
    const hasLandingBeyond = (edge: Coord, inner: Coord | undefined): boolean => {
      if (!inner) return false;
      const bt = state.tiles[edge.y + (edge.y - inner.y)]?.[edge.x + (edge.x - inner.x)];
      return Boolean(bt && (bt.elevation > 0 || isBridgeStructure(bt.structure)));
    };
    const flushSpan = (endIdx: number) => {
      if (curRun.length > 0) {
        const first = curRun[0];
        const last = curRun[curRun.length - 1];
        const openStart = runStart === 0 && !hasLandingBeyond(first, curRun[1] ?? coords[runStart + 1]);
        const openEnd = endIdx === coords.length && !hasLandingBeyond(last, curRun[curRun.length - 2] ?? coords[endIdx - 2]);
        if (req.tool !== 'civ_highway' && (openStart || openEnd)) {
          for (const c of curRun) droppedWater.add(coordKey(c.x, c.y));
          notices.push('No bridge built where the drag ends in open water: end the drag on the far shore.');
        } else {
          bridgeSpans.push({
            coords: curRun,
            waterDepth: isDeep || curRun.length >= 5 ? 'deep' : 'shallow',
            spanLen: curRun.length,
          });
        }
        curRun = [];
        isDeep = false;
      }
    };
    for (let i = 0; i < coords.length; i++) {
      const c = coords[i];
      const t = state.tiles[c.y]?.[c.x];
      if (t && isOpenWaterTile(t) && !isBridgeStructure(t.structure)) {
        if (t.terrain === 'deep_water') isDeep = true;
        if (curRun.length === 0) runStart = i;
        curRun.push(c);
      } else {
        flushSpan(i);
      }
    }
    flushSpan(coords.length);
  }

  // Analyze portal-to-portal mountain tunnel bores (only when >=2 interior mountain/ridge tiles flanked by lower entry/exit).
  // Roads and rail only: the Highway tool always builds an elevated twin deck (applyCorridorInner's highway branch
  // returns before bores are read), so offering it a bore would ask the player to approve a tunnel that is never dug.
  const tunnelBores: CorridorDragPlan['tunnelBores'] = [];
  if ((req.tool === 'civ_road' || req.tool === 'civ_rail') && coords.length >= 4) {
    let startIdx = -1;
    for (let i = 1; i < coords.length - 1; i++) {
      const c = coords[i];
      const t = state.tiles[c.y]?.[c.x];
      const isMountain = Boolean(t && t.elevation >= 3);
      if (isMountain && startIdx === -1) {
        startIdx = i;
      } else if (!isMountain && startIdx !== -1) {
        if (i - startIdx >= 2) {
          const entry = coords[startIdx - 1];
          const exit = coords[i];
          const interior = coords.slice(startIdx, i);
          const axis: 'NS' | 'EW' =
            Math.abs(exit.y - entry.y) >= Math.abs(exit.x - entry.x) ? 'NS' : 'EW';
          tunnelBores.push({ entry, exit, interior, axis });
        }
        startIdx = -1;
      }
    }
  }

  // Analyze gentle 1-step terraced slopes
  const slopeTiles: Coord[] = [];
  for (let i = 1; i < coords.length; i++) {
    const a = state.tiles[coords[i - 1].y]?.[coords[i - 1].x];
    const b = state.tiles[coords[i].y]?.[coords[i].x];
    if (a && b && a.elevation > 0 && b.elevation > 0 && Math.abs(a.elevation - b.elevation) === 1) {
      slopeTiles.push(coords[i]);
    }
  }

  // Cost estimate: every tile at its fresh-build price. The engine charges the same per-tile prices, but only for
  // the tiles it actually builds (existing roads and bridges it keeps are free).
  const roadStyle = req.roadStyle ?? state.activeRoadStyle;
  const bridgeKind = req.bridgeKind ?? state.activeBridgeKind;
  let wood = 0;
  let stone = 0;
  let gold = 0;
  if (req.tool === 'civ_highway') {
    const boreKeySet = new Set<string>();
    if (req.autoApproveTunnels) {
      for (const bore of tunnelBores) {
        for (const pt of [bore.entry, ...bore.interior, bore.exit]) {
          boreKeySet.add(coordKey(pt.x, pt.y));
        }
      }
    }
    let buildableSections = 0;
    // Elevated Rail anywhere across the route refuses the whole highway (engine.ts), so it costs nothing
    const refused = elRailInHighwayPath(state.tiles, coords, (c) => dirByKey.get(coordKey(c.x, c.y)) ?? 2);
    for (const c of refused ? [] : coords) {
      const k = coordKey(c.x, c.y);
      if (boreKeySet.has(k)) {
        buildableSections++;
        continue;
      }
      const dir = dirByKey.get(k) ?? 2;
      const pOff = partnerOffsetFor(dir);
      const tA = state.tiles[c.y]?.[c.x];
      const tB = state.tiles[c.y + pOff.y]?.[c.x + pOff.x];
      if (canStampElevatedDeckTile(tA, state.chosenCivId) || canStampElevatedDeckTile(tB, state.chosenCivId)) {
        buildableSections++;
      }
    }
    wood = buildableSections * 4;
    stone = buildableSections * 10;
    gold = buildableSections * 10;
  } else {
    for (const c of coords) {
      const t = state.tiles[c.y]?.[c.x];
      if (!t || droppedWater.has(coordKey(c.x, c.y))) continue;
      const tc = corridorTileCost(t, req.tool, roadStyle, bridgeKind);
      wood += tc.wood;
      stone += tc.stone;
      gold += tc.gold;
    }
  }

  return {
    mode,
    coords,
    diagEdgesByKey,
    dirByKey,
    bridgeSpans,
    tunnelBores,
    slopeTiles,
    snapTarget,
    cost: { wood, stone, gold, faith: 0 },
    valid: coords.length > 0,
    notice: notices.length > 0 ? [...new Set(notices)].join(' ') : undefined,
  };
}

/**
 * Which way a tunnel mouth faces: the cardinal direction from the tube out toward the open approach (0=N, 2=E,
 * 4=S, 6=W). `portal` is the mouth tile and `inner` the next tile inside the bore. A straight bore is just the
 * step from `inner` to `portal`. A diagonal step has two cardinal candidates, so pick the side that opens onto
 * lower, non-tunnel ground (the hillside is the high side), falling back to the bore's own axis.
 */
export function tunnelPortalOutDir(
  tiles: Tile[][],
  portal: Coord,
  inner: Coord,
  axis: 'NS' | 'EW'
): 0 | 2 | 4 | 6 {
  const dx = Math.sign(portal.x - inner.x);
  const dy = Math.sign(portal.y - inner.y);
  const ew: 2 | 6 = dx >= 0 ? 2 : 6;
  const ns: 0 | 4 = dy < 0 ? 0 : 4;
  if (dx === 0 && dy === 0) return axis === 'NS' ? 4 : 2;
  if (dy === 0) return ew;
  if (dx === 0) return ns;
  const openness = (d: 0 | 2 | 4 | 6): number => {
    const nx = portal.x + (d === 2 ? 1 : d === 6 ? -1 : 0);
    const ny = portal.y + (d === 4 ? 1 : d === 0 ? -1 : 0);
    const nt = tiles[ny]?.[nx];
    if (!nt || nt.tunnelTube || nt.isTunnel) return -99;
    return -nt.elevation;
  };
  const eo = openness(ew);
  const no = openness(ns);
  if (eo === no) return axis === 'NS' ? ns : ew;
  return eo > no ? ew : ns;
}
