import {
  BridgeKind,
  CardinalDir8,
  Coord,
  CorridorDragPlan,
  MAP_SIZE,
  RoadStyle,
  ToolId,
} from '../types.ts';
import type { WorldState } from './engine.ts';
import { BRIDGE_KIND_DEFS, ROAD_STYLE_DEFS, STRUCTURE_DEFS } from './constants.ts';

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
    if (coords.length > 128) coords.length = 128;
  } else if (
    (forceDiag ||
      (req.allowDiagonal &&
        Math.abs(end.x - start.x) >= 2 &&
        Math.abs(end.y - start.y) >= 2 &&
        Math.abs(Math.abs(end.x - start.x) - Math.abs(end.y - start.y)) <= 1)) &&
    (req.tool === 'civ_road' || req.tool === 'civ_rail')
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
      if (coords.length >= 96) break;
    }
  } else {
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

  // Analyze bridge water spans along the corridor
  const bridgeSpans: CorridorDragPlan['bridgeSpans'] = [];
  if (req.tool === 'civ_road' || req.tool === 'civ_rail' || req.tool === 'civ_highway') {
    let curRun: Coord[] = [];
    let isDeep = false;
    const flushSpan = () => {
      if (curRun.length > 0) {
        bridgeSpans.push({
          coords: curRun,
          waterDepth: isDeep || curRun.length >= 5 ? 'deep' : 'shallow',
          spanLen: curRun.length,
        });
        curRun = [];
        isDeep = false;
      }
    };
    for (const c of coords) {
      const t = state.tiles[c.y]?.[c.x];
      if (t && t.elevation === 0 && (t.terrain === 'water' || t.terrain === 'deep_water')) {
        if (t.terrain === 'deep_water') isDeep = true;
        curRun.push(c);
      } else {
        flushSpan();
      }
    }
    flushSpan();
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

  // Cost estimate
  const roadStyle = req.roadStyle ?? state.activeRoadStyle;
  const bridgeKind = req.bridgeKind ?? state.activeBridgeKind;
  const rDef = ROAD_STYLE_DEFS[roadStyle];
  const bDef = BRIDGE_KIND_DEFS[bridgeKind];
  let wood = 0;
  let stone = 0;
  let gold = 0;
  if (req.tool === 'civ_highway') {
    const tDef = STRUCTURE_DEFS.highway_interchange;
    wood = coords.length * 4 * 2;
    stone = coords.length * 10 * 2 + (tDef ? 0 : 0);
    gold = coords.length * 10 * 2;
  } else if (req.tool === 'civ_rail') {
    const railDef = STRUCTURE_DEFS.rail_track;
    for (const c of coords) {
      const t = state.tiles[c.y]?.[c.x];
      if (t && t.elevation === 0 && (t.terrain === 'water' || t.terrain === 'deep_water')) {
        wood += bDef.woodCost;
        stone += bDef.stoneCost;
        gold += bDef.goldCost;
      } else {
        wood += railDef.woodCost;
        stone += railDef.stoneCost + (t && t.elevation >= 3 ? 4 : 0);
        gold += railDef.goldCost;
      }
    }
  } else {
    for (const c of coords) {
      const t = state.tiles[c.y]?.[c.x];
      if (t && t.elevation === 0 && (t.terrain === 'water' || t.terrain === 'deep_water')) {
        wood += bDef.woodCost;
        stone += bDef.stoneCost;
        gold += bDef.goldCost;
      } else {
        wood += rDef.woodCost;
        stone += rDef.stoneCost + (t && t.elevation >= 3 ? 4 : 0);
        gold += rDef.goldCost + (t && t.elevation >= 3 ? 3 : 0);
      }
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
  };
}
