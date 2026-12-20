import {
  BridgeKind,
  CardinalDir8,
  Coord,
  CorridorDragPlan,
  CurveTileGeom,
  MAP_SIZE,
  RoadStyle,
  ToolId,
} from '../types.ts';
import type { Tile } from '../types.ts';
import type { WorldState } from './engine.ts';
import { BRIDGE_KIND_DEFS, ERA_DEFS, ROAD_STYLE_DEFS, STRUCTURE_DEFS, TOOL_DEFS } from './constants.ts';
import { planElRailDrag } from './elRailPlacement.ts';
import { planHsrDrag } from './hsrPlacement.ts';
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

export function isRailBridgeableGapTile(t: Tile | undefined): boolean {
  if (isOpenWaterTile(t)) return true;
  return Boolean(
    t &&
      !isBridgeStructure(t.structure) &&
      t.elevation >= 1 &&
      t.elevation <= 2 &&
      t.terrain !== 'lava' &&
      (t.structure === 'canal' || t.structure === 'none' || t.structure === 'ruins')
  );
}

/** Price of building one fresh corridor tile (road/rail on land, or a bridge deck of `bridgeKind` on water/span). */
export function corridorTileCost(
  t: Tile,
  tool: ToolId,
  roadStyle: RoadStyle,
  bridgeKind: BridgeKind,
  forceBridgeCost = false
): { wood: number; stone: number; gold: number } {
  if (tool === 'civ_el_rail') {
    const elDef = TOOL_DEFS.civ_el_rail;
    return { wood: elDef.woodCost, stone: elDef.stoneCost, gold: elDef.goldCost };
  }
  if (tool === 'civ_subway') {
    const subDef = TOOL_DEFS.civ_subway;
    return { wood: subDef.woodCost, stone: subDef.stoneCost, gold: subDef.goldCost };
  }
  if (forceBridgeCost || isOpenWaterTile(t)) {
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

/** Why an underground Subway Tunnel bore cannot pass beneath `t`, or null when passable. */
export function subwayTileBlockReason(t: Tile | undefined, civId: number): string | null {
  if (!t) return 'off the map';
  if (t.terrain === 'lava') return 'lava';
  if (t.ownerCivId !== null && t.ownerCivId !== civId) return "another realm's land";
  return null;
}

export interface SubwayDragPlan {
  /** Indices into `coords` that bore a new `subwayTunnel`. */
  build: number[];
  /** Indices into `coords` that already carry `subwayTunnel` (preserved for free; merge diagEdges/curveGeom). */
  existing: number[];
  /** First tile that refuses the underground bore, or null. */
  blocked: { x: number; y: number; reason: string } | null;
  cost: { wood: number; stone: number; gold: number };
}

export function planSubwayDrag(tiles: Tile[][], coords: readonly Coord[], civId: number): SubwayDragPlan {
  const build: number[] = [];
  const existing: number[] = [];
  let blocked: SubwayDragPlan['blocked'] = null;
  const seen = new Set<string>();
  for (let i = 0; i < coords.length; i++) {
    const c = coords[i];
    const key = `${c.x},${c.y}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const t = tiles[c.y]?.[c.x];
    const reason = subwayTileBlockReason(t, civId);
    if (reason) {
      blocked ??= { x: c.x, y: c.y, reason };
      continue;
    }
    if (t!.subwayTunnel) existing.push(i);
    else build.push(i);
  }
  const def = TOOL_DEFS.civ_subway;
  const n = blocked ? 0 : build.length;
  return {
    build: blocked ? [] : build,
    existing: blocked ? [] : existing,
    blocked,
    cost: { wood: n * def.woodCost, stone: n * def.stoneCost, gold: n * def.goldCost },
  };
}

export interface StampSubwayTunnelOpts {
  curveGeom?: CurveTileGeom;
  diagEdges?: number;
  level?: 1 | 2 | 3 | 4;
  /** When crossing an existing curved subway bore, preserve its prior `subwayCurveGeom` if set. */
  preserveExistingCurveGeom?: boolean;
}

function cloneSubwayCurveGeom(cg: CurveTileGeom): CurveTileGeom {
  return {
    inPt: [cg.inPt[0], cg.inPt[1]],
    ctrlPt: [cg.ctrlPt[0], cg.ctrlPt[1]],
    outPt: [cg.outPt[0], cg.outPt[1]],
    tIn: [cg.tIn[0], cg.tIn[1]],
    tOut: [cg.tOut[0], cg.tOut[1]],
    tangent: [cg.tangent[0], cg.tangent[1]],
    curvature: cg.curvature,
    t0: cg.t0,
    t1: cg.t1,
    ...(cg.s0 !== undefined ? { s0: cg.s0 } : {}),
    ...(cg.seq !== undefined ? { seq: cg.seq } : {}),
  };
}

/**
 * Stamps or updates an underground `subwayTunnel` bore on `t`, preserving surface structures,
 * merging `subwayDiagEdges`, cloning `subwayCurveGeom`, preserving `subwayLevel`, and claiming neutral dry land.
 * Returns `true` when a brand-new bore was dug, `false` when updating an existing `subwayTunnel`.
 */
export function stampSubwayTunnelTile(t: Tile, civId: number, opts: StampSubwayTunnelOpts = {}): boolean {
  const wasTunnel = Boolean(t.subwayTunnel);
  t.subwayTunnel = true;
  const mergedDiag = ((t.subwayDiagEdges ?? 0) | (opts.diagEdges ?? 0)) || undefined;
  t.subwayDiagEdges = mergedDiag;
  if (wasTunnel && opts.preserveExistingCurveGeom && t.subwayCurveGeom) {
    t.subwayCurveGeom = cloneSubwayCurveGeom(t.subwayCurveGeom);
  } else if (opts.curveGeom) {
    t.subwayCurveGeom = cloneSubwayCurveGeom(opts.curveGeom);
  }
  const preservedLevel = opts.level ?? t.subwayLevel;
  if (preservedLevel !== undefined) t.subwayLevel = preservedLevel;
  if (t.ownerCivId === null && t.elevation > 0) {
    t.ownerCivId = civId;
  }
  return !wasTunnel;
}

export interface CorridorDragRequest {
  tool: ToolId;
  start: Coord;
  end: Coord;
  mode?: CorridorDragPlan['mode'];
  control?: Coord;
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

const clampMap = (v: number): number => Math.max(0, Math.min(MAP_SIZE - 1, Math.round(v)));

const round4 = (v: number): number => {
  if (!Number.isFinite(v)) return 0;
  const r = Math.round(v * 10000) / 10000;
  return Object.is(r, -0) ? 0 : r;
};

const finiteOr = (v: number, fallback: number): number => (Number.isFinite(v) ? v : fallback);

function resolveCurveControl(start: Coord, end: Coord, req: CorridorDragRequest): Coord {
  if (req.control) {
    return {
      x: clampMap(Number.isFinite(req.control.x) ? req.control.x : start.x),
      y: clampMap(Number.isFinite(req.control.y) ? req.control.y : start.y),
    };
  }
  if (start.x !== end.x && start.y !== end.y) {
    return req.flipBend ? { x: start.x, y: end.y } : { x: end.x, y: start.y };
  }
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  const dist = Math.hypot(dx, dy);
  if (req.flipBend && dist >= 1) {
    const bow = Math.max(2, Math.round(dist * 0.35));
    const nx = -dy / dist;
    const ny = dx / dist;
    return {
      x: clampMap((start.x + end.x) * 0.5 + nx * bow),
      y: clampMap((start.y + end.y) * 0.5 + ny * bow),
    };
  }
  return {
    x: clampMap((start.x + end.x) * 0.5),
    y: clampMap((start.y + end.y) * 0.5),
  };
}

function buildCurveCorridor(
  state: WorldState,
  req: CorridorDragRequest,
  start: Coord,
  end: Coord,
  coords: Coord[],
  seen: Set<string>,
  diagEdgesByKey: Map<string, number>
): { control: Coord; curveGeomByKey: Map<string, CurveTileGeom> } {
  const control = resolveCurveControl(start, end, req);
  const p0x = start.x + 0.5;
  const p0y = start.y + 0.5;
  const p1x = control.x + 0.5;
  const p1y = control.y + 0.5;
  const p2x = end.x + 0.5;
  const p2y = end.y + 0.5;

  const evalPt = (t: number): [number, number] => {
    const mt = 1 - t;
    return [
      mt * mt * p0x + 2 * mt * t * p1x + t * t * p2x,
      mt * mt * p0y + 2 * mt * t * p1y + t * t * p2y,
    ];
  };

  const evalDeriv = (t: number): [number, number] => [
    2 * (1 - t) * (p1x - p0x) + 2 * t * (p2x - p1x),
    2 * (1 - t) * (p1y - p0y) + 2 * t * (p2y - p1y),
  ];

  const fallbackDx = p2x - p0x;
  const fallbackDy = p2y - p0y;
  const fallbackLen = Math.hypot(fallbackDx, fallbackDy);
  const fallbackTan: [number, number] =
    fallbackLen > 1e-6 ? [round4(fallbackDx / fallbackLen), round4(fallbackDy / fallbackLen)] : [1, 0];

  const unitTangentAt = (t: number): [number, number] => {
    const [dx, dy] = evalDeriv(t);
    const l = Math.hypot(dx, dy);
    if (l > 1e-6 && Number.isFinite(l)) {
      return [round4(dx / l), round4(dy / l)];
    }
    return fallbackTan;
  };

  const curvatureAt = (t: number): number => {
    const [dx, dy] = evalDeriv(t);
    const ddx = 2 * (p2x - 2 * p1x + p0x);
    const ddy = 2 * (p2y - 2 * p1y + p0y);
    const v2 = dx * dx + dy * dy;
    const denom = Math.pow(v2, 1.5);
    if (!Number.isFinite(denom) || denom < 1e-6) return 0;
    const k = (dx * ddy - dy * ddx) / denom;
    return Number.isFinite(k) ? round4(k) : 0;
  };

  const pushUnique = (x: number, y: number): boolean => {
    if (!inMap(x, y)) return false;
    const k = coordKey(x, y);
    if (seen.has(k)) return false;
    seen.add(k);
    coords.push({ x, y });
    return true;
  };

  const bridgeStepTo = (tx: number, ty: number): void => {
    if (coords.length === 0) {
      pushUnique(tx, ty);
      return;
    }
    const prev = coords[coords.length - 1];
    if (prev.x === tx && prev.y === ty) return;
    if (Math.max(Math.abs(tx - prev.x), Math.abs(ty - prev.y)) <= 1) {
      pushUnique(tx, ty);
      return;
    }
    // Bounded A* avoiding already-visited tiles to keep consecutive tiles 8-connected
    const startKey = coordKey(prev.x, prev.y);
    const goalKey = coordKey(tx, ty);
    const maxR = Math.max(32, Math.abs(tx - prev.x) + Math.abs(ty - prev.y) + 24);
    const maxExpansions = 8192;
    const parent = new Map<string, Coord | null>();
    const bestG = new Map<string, number>();
    parent.set(startKey, null);
    bestG.set(startKey, 0);

    type HeapNode = { x: number; y: number; g: number; f: number };
    const heap: HeapNode[] = [{ x: prev.x, y: prev.y, g: 0, f: Math.hypot(tx - prev.x, ty - prev.y) }];
    const pushHeap = (node: HeapNode): void => {
      heap.push(node);
      let idx = heap.length - 1;
      while (idx > 0) {
        const pIdx = (idx - 1) >> 1;
        if (heap[pIdx].f <= heap[idx].f) break;
        const tmp = heap[pIdx];
        heap[pIdx] = heap[idx];
        heap[idx] = tmp;
        idx = pIdx;
      }
    };
    const popHeap = (): HeapNode => {
      const top = heap[0];
      const last = heap.pop()!;
      if (heap.length > 0) {
        heap[0] = last;
        let idx = 0;
        const n = heap.length;
        while (true) {
          const l = idx * 2 + 1;
          const r = l + 1;
          let smallest = idx;
          if (l < n && heap[l].f < heap[smallest].f) smallest = l;
          if (r < n && heap[r].f < heap[smallest].f) smallest = r;
          if (smallest === idx) break;
          const tmp = heap[idx];
          heap[idx] = heap[smallest];
          heap[smallest] = tmp;
          idx = smallest;
        }
      }
      return top;
    };

    let found = false;
    let expansions = 0;
    while (heap.length > 0 && expansions < maxExpansions) {
      const cur = popHeap();
      const ck = coordKey(cur.x, cur.y);
      if (cur.g > (bestG.get(ck) ?? Infinity) + 1e-9) continue;
      if (cur.x === tx && cur.y === ty) {
        found = true;
        break;
      }
      expansions++;
      for (let oy = -1; oy <= 1; oy++) {
        for (let ox = -1; ox <= 1; ox++) {
          if (ox === 0 && oy === 0) continue;
          const nx = cur.x + ox;
          const ny = cur.y + oy;
          if (!inMap(nx, ny)) continue;
          if (Math.abs(nx - prev.x) > maxR || Math.abs(ny - prev.y) > maxR) continue;
          const nk = coordKey(nx, ny);
          if (nk !== goalKey && seen.has(nk)) continue;
          const stepCost = ox !== 0 && oy !== 0 ? Math.SQRT2 : 1;
          const ng = cur.g + stepCost;
          if (ng + 1e-9 < (bestG.get(nk) ?? Infinity)) {
            bestG.set(nk, ng);
            parent.set(nk, { x: cur.x, y: cur.y });
            pushHeap({ x: nx, y: ny, g: ng, f: ng + Math.hypot(tx - nx, ty - ny) });
          }
        }
      }
    }
    if (found) {
      const path: Coord[] = [];
      let cur: Coord | null = { x: tx, y: ty };
      while (cur) {
        path.push(cur);
        cur = parent.get(coordKey(cur.x, cur.y)) ?? null;
      }
      path.reverse();
      for (let i = 1; i < path.length; i++) {
        pushUnique(path[i].x, path[i].y);
      }
      return;
    }
    // Never emit a multi-tile jump if A* cannot reach an enclosed target
  };

  const polyLen = Math.hypot(p1x - p0x, p1y - p0y) + Math.hypot(p2x - p1x, p2y - p1y);
  const samples = polyLen < 1e-4 ? 1 : Math.min(2048, Math.max(48, Math.ceil(polyLen * 12)));
  const samplePts: Array<[number, number]> = [];

  for (let i = 0; i <= samples; i++) {
    const t = i / samples;
    const [bx, by] = evalPt(t);
    samplePts.push([bx, by]);
    const tx = clampMap(Math.floor(bx));
    const ty = clampMap(Math.floor(by));
    if (!seen.has(coordKey(tx, ty))) {
      bridgeStepTo(tx, ty);
    }
  }
  if (!seen.has(coordKey(end.x, end.y))) {
    bridgeStepTo(end.x, end.y);
  }

  // For civ_road over open water, insert orthogonal corner tiles on diagonal water steps so road bridge decks
  // share full tile edges (rail allows curved/diagonal rail_bridge spans directly).
  if (req.tool === 'civ_road' && coords.length >= 2) {
    const expanded: Coord[] = [coords[0]];
    for (let i = 1; i < coords.length; i++) {
      const a = expanded[expanded.length - 1];
      const b = coords[i];
      if (Math.abs(b.x - a.x) === 1 && Math.abs(b.y - a.y) === 1) {
        const ta = state.tiles[a.y]?.[a.x];
        const tb = state.tiles[b.y]?.[b.x];
        if (isOpenWaterTile(ta) || isOpenWaterTile(tb)) {
          const opt1 = { x: b.x, y: a.y };
          const opt2 = { x: a.x, y: b.y };
          const t1 = state.tiles[opt1.y]?.[opt1.x];
          const t2 = state.tiles[opt2.y]?.[opt2.x];
          const choose1 =
            !seen.has(coordKey(opt1.x, opt1.y)) &&
            (seen.has(coordKey(opt2.x, opt2.y)) || !isOpenWaterTile(t1) || isOpenWaterTile(t2));
          const corner = choose1 && !seen.has(coordKey(opt1.x, opt1.y)) ? opt1 : !seen.has(coordKey(opt2.x, opt2.y)) ? opt2 : null;
          if (corner && inMap(corner.x, corner.y)) {
            seen.add(coordKey(corner.x, corner.y));
            expanded.push(corner);
          }
        }
      }
      expanded.push(b);
    }
    coords.length = 0;
    coords.push(...expanded);
  }

  // Record reciprocal diagEdges for every diagonal consecutive step
  for (let i = 1; i < coords.length; i++) {
    const a = coords[i - 1];
    const b = coords[i];
    if (Math.abs(b.x - a.x) === 1 && Math.abs(b.y - a.y) === 1) {
      recordDiagStep(diagEdgesByKey, a.x, a.y, b.x, b.y);
    }
  }

  // Compute monotonic Bezier parameter intervals [t0, t1] and exact C1 seam CurveTileGeom per tile
  const curveGeomByKey = new Map<string, CurveTileGeom>();
  const M = coords.length;
  if (M === 0) {
    return { control, curveGeomByKey };
  }
  if (M === 1 || polyLen < 1e-4) {
    const c = coords[0];
    curveGeomByKey.set(coordKey(c.x, c.y), {
      inPt: [0, 0.5],
      ctrlPt: [0.5, 0.5],
      outPt: [1, 0.5],
      tIn: [1, 0],
      tOut: [1, 0],
      tangent: [1, 0],
      curvature: 0,
      t0: 0,
      t1: 1,
      s0: 0,
      seq: 0,
    });
    return { control, curveGeomByKey };
  }

  const endIsLast = coords[M - 1].x === end.x && coords[M - 1].y === end.y;
  const tMid: number[] = new Array(M);
  let searchFrom = 0;
  for (let i = 0; i < M; i++) {
    if (i === 0) {
      tMid[i] = 0;
      continue;
    }
    if (i === M - 1 && endIsLast) {
      tMid[i] = 1;
      continue;
    }
    const cx = coords[i].x + 0.5;
    const cy = coords[i].y + 0.5;
    let bestIdx = searchFrom;
    let bestD2 = Infinity;
    let sawInside = false;
    for (let s = searchFrom; s <= samples; s++) {
      const dx = samplePts[s][0] - cx;
      const dy = samplePts[s][1] - cy;
      if (Math.abs(dx) <= 0.5 && Math.abs(dy) <= 0.5) sawInside = true;
      const d2 = dx * dx + dy * dy;
      if (d2 < bestD2) {
        bestD2 = d2;
        bestIdx = s;
      }
      // Early stop once we moved clearly away after entering or closely grazing this tile
      if ((sawInside || bestD2 < 1.25) && d2 > bestD2 + 0.5) break;
    }
    searchFrom = bestIdx;
    tMid[i] = bestIdx / samples;
  }
  // Enforce strictly monotonic tMid inside [0, 1]
  tMid[0] = 0;
  if (endIsLast) tMid[M - 1] = 1;
  const lastClampIdx = endIsLast ? M - 2 : M - 1;
  for (let i = 1; i <= lastClampIdx; i++) {
    const minT = tMid[i - 1] + 1e-4;
    const maxT = 1 - (M - 1 - i) * 1e-4;
    if (!Number.isFinite(tMid[i]) || tMid[i] < minT) tMid[i] = minT;
    if (tMid[i] > maxT) tMid[i] = maxT;
  }

  const bounds: number[] = new Array(M + 1);
  bounds[0] = 0;
  for (let k = 1; k < M; k++) {
    bounds[k] = 0.5 * (tMid[k - 1] + tMid[k]);
    if (bounds[k] <= bounds[k - 1]) bounds[k] = Math.min(1, bounds[k - 1] + 1e-4);
  }
  bounds[M] = endIsLast ? 1 : Math.min(1, Math.max(bounds[M - 1] + 1e-4, tMid[M - 1]));

  const inLocalRange = (wx: number, wy: number, c: Coord): boolean =>
    wx - c.x >= -0.5 && wx - c.x <= 1.5 && wy - c.y >= -0.5 && wy - c.y <= 1.5;

  const seamWorld: Array<[number, number]> = new Array(M + 1);
  const seamTan: Array<[number, number]> = new Array(M + 1);
  const seamSnapped = new Array<boolean>(M + 1).fill(false);
  for (let k = 0; k <= M; k++) {
    const tk = bounds[k];
    const [wx, wy] = evalPt(tk);
    let sx = round4(finiteOr(wx, p0x));
    let sy = round4(finiteOr(wy, p0y));
    const validForAdj =
      (k === 0 ? true : inLocalRange(sx, sy, coords[k - 1])) &&
      (k === M ? true : inLocalRange(sx, sy, coords[k]));
    if (!validForAdj) {
      seamSnapped[k] = true;
      if (k === 0) {
        sx = coords[0].x + 0.5;
        sy = coords[0].y + 0.5;
      } else if (k === M) {
        sx = coords[M - 1].x + 0.5;
        sy = coords[M - 1].y + 0.5;
      } else {
        sx = round4(0.5 * (coords[k - 1].x + coords[k].x) + 0.5);
        sy = round4(0.5 * (coords[k - 1].y + coords[k].y) + 0.5);
      }
    }
    seamWorld[k] = [sx, sy];
    seamTan[k] = unitTangentAt(tk);
  }
  for (let k = 0; k <= M; k++) {
    if (!seamSnapped[k]) continue;
    const pA = k > 0 ? seamWorld[k - 1] : seamWorld[k];
    const pB = k < M ? seamWorld[k + 1] : seamWorld[k];
    let dx = pB[0] - pA[0];
    let dy = pB[1] - pA[1];
    let l = Math.hypot(dx, dy);
    if (l < 1e-4 && k > 0 && k < M) {
      const rx = seamWorld[k][0] - pA[0];
      const ry = seamWorld[k][1] - pA[1];
      dx = -ry;
      dy = rx;
      l = Math.hypot(dx, dy);
    }
    if (l < 1e-4 && k > 0) {
      dx = seamWorld[k][0] - pA[0];
      dy = seamWorld[k][1] - pA[1];
      l = Math.hypot(dx, dy);
    }
    if (l < 1e-4 && k < M) {
      dx = pB[0] - seamWorld[k][0];
      dy = pB[1] - seamWorld[k][1];
      l = Math.hypot(dx, dy);
    }
    seamTan[k] = l >= 1e-4 ? [round4(dx / l), round4(dy / l)] : [1, 0];
  }

  let cumArc = 0;
  for (let i = 0; i < M; i++) {
    const c = coords[i];
    const t0 = round4(bounds[i]);
    const t1 = round4(bounds[i + 1]);
    const q0 = seamWorld[i];
    const q2 = seamWorld[i + 1];
    // de Casteljau blossom control point for sub-interval [bounds[i], bounds[i + 1]]
    const b0 = bounds[i];
    const b1 = bounds[i + 1];
    const q1xRaw = round4(
      finiteOr((1 - b0) * (1 - b1) * p0x + ((1 - b0) * b1 + b0 * (1 - b1)) * p1x + b0 * b1 * p2x, (q0[0] + q2[0]) * 0.5)
    );
    const q1yRaw = round4(
      finiteOr((1 - b0) * (1 - b1) * p0y + ((1 - b0) * b1 + b0 * (1 - b1)) * p1y + b0 * b1 * p2y, (q0[1] + q2[1]) * 0.5)
    );
    const snappedTile = seamSnapped[i] || seamSnapped[i + 1] || !inLocalRange(q1xRaw, q1yRaw, c);
    const q1x = snappedTile ? round4((q0[0] + q2[0]) * 0.5) : q1xRaw;
    const q1y = snappedTile ? round4((q0[1] + q2[1]) * 0.5) : q1yRaw;
    const tCenter = 0.5 * (b0 + b1);
    let tangent = unitTangentAt(tCenter);
    let curvature = curvatureAt(tCenter);
    if (snappedTile) {
      const tdx = q2[0] - q0[0];
      const tdy = q2[1] - q0[1];
      const tl = Math.hypot(tdx, tdy);
      tangent = tl >= 1e-4 ? [round4(tdx / tl), round4(tdy / tl)] : seamTan[i];
      curvature = 0;
    }

    // 4-chord arc length of sub-Bezier [q0, q1, q2]
    let subArc = 0;
    let px = q0[0];
    let py = q0[1];
    for (let s = 1; s <= 4; s++) {
      const u = s / 4;
      const mu = 1 - u;
      const nx = mu * mu * q0[0] + 2 * mu * u * q1x + u * u * q2[0];
      const ny = mu * mu * q0[1] + 2 * mu * u * q1y + u * u * q2[1];
      subArc += Math.hypot(nx - px, ny - py);
      px = nx;
      py = ny;
    }

    curveGeomByKey.set(coordKey(c.x, c.y), {
      inPt: [round4(q0[0] - c.x), round4(q0[1] - c.y)],
      ctrlPt: [round4(q1x - c.x), round4(q1y - c.y)],
      outPt: [round4(q2[0] - c.x), round4(q2[1] - c.y)],
      tIn: seamTan[i],
      tOut: seamTan[i + 1],
      tangent,
      curvature,
      t0,
      t1,
      s0: round4(cumArc),
      seq: i,
    });
    cumArc += Number.isFinite(subArc) ? subArc : 0;
  }

  return { control, curveGeomByKey };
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
  const isCurveReq =
    req.mode === 'curve' &&
    (req.tool === 'civ_road' ||
      req.tool === 'civ_rail' ||
      req.tool === 'civ_el_rail' ||
      req.tool === 'civ_hsr' ||
      req.tool === 'civ_subway');
  if (!req.straightLock && !isBlockRing && !isCurveReq) {
    end = clampStraightAxisDrift(start, end);
  }

  let snapTarget: Coord | undefined;
  if (req.snap && !req.straightLock && !req.blockRing && !isCurveReq) {
    const preSnapIsDiag45 =
      Boolean(req.allowDiagonal) &&
      (req.tool === 'civ_road' ||
        req.tool === 'civ_rail' ||
        req.tool === 'civ_el_rail' ||
        req.tool === 'civ_hsr' ||
        req.tool === 'civ_subway') &&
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

  let curvePlanData: { start: Coord; control: Coord; end: Coord } | undefined;
  let curveGeomByKey: Map<string, CurveTileGeom> | undefined;

  if (isCurveReq && !req.straightLock && !isBlockRing) {
    mode = 'curve';
    const built = buildCurveCorridor(state, req, start, end, coords, seen, diagEdgesByKey);
    curvePlanData = { start, control: built.control, end };
    curveGeomByKey = built.curveGeomByKey;
  } else if (req.tool === 'civ_road' && req.blockRing && (start.x !== end.x || start.y !== end.y)) {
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
    (req.tool === 'civ_road' ||
      req.tool === 'civ_rail' ||
      req.tool === 'civ_el_rail' ||
      req.tool === 'civ_hsr' ||
      req.tool === 'civ_subway') &&
    (req.tool !== 'civ_road' || !diagonalCrossesWater(state, start, end))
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

  // Analyze bridge spans along the corridor (water for road/rail/highway, plus canals & dry valleys for rail).
  // Water that already carries a deck is not a span to build (dragging over a finished bridge keeps it),
  // and a span with no landing at the end of the drag is dropped.
  const bridgeSpans: CorridorDragPlan['bridgeSpans'] = [];
  const droppedWater = new Set<string>();
  const isRailCanalSpanTile = (t: Tile | undefined): boolean =>
    Boolean(req.tool === 'civ_rail' && t && t.structure === 'canal' && t.elevation >= 1 && t.elevation <= 2 && t.terrain !== 'lava');
  if (req.tool === 'civ_road' || req.tool === 'civ_rail' || req.tool === 'civ_highway') {
    let curRun: Coord[] = [];
    let runStart = -1;
    let isDeep = false;
    let hasOpenWater = false;
    const hasLandingBeyond = (edge: Coord, inner: Coord | undefined): boolean => {
      if (!inner) return false;
      const bt = state.tiles[edge.y + (edge.y - inner.y)]?.[edge.x + (edge.x - inner.x)];
      return Boolean(bt && ((bt.elevation > 0 && bt.structure !== 'canal') || isBridgeStructure(bt.structure)));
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
            waterDepth: isDeep || (hasOpenWater && curRun.length >= 5) ? 'deep' : 'shallow',
            spanLen: curRun.length,
          });
        }
        curRun = [];
        isDeep = false;
        hasOpenWater = false;
      }
    };
    for (let i = 0; i < coords.length; i++) {
      const c = coords[i];
      const t = state.tiles[c.y]?.[c.x];
      if (t && !isBridgeStructure(t.structure) && (isOpenWaterTile(t) || isRailCanalSpanTile(t))) {
        if (isOpenWaterTile(t)) hasOpenWater = true;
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

  // Second pass for rail: dry terrain gaps / valleys / gorges flanked on both sides by higher elevated rims (elevation >= 2).
  if (req.tool === 'civ_rail' && coords.length >= 3) {
    const occupiedSpanKeys = new Set<string>(droppedWater);
    for (const sp of bridgeSpans) {
      for (const c of sp.coords) occupiedSpanKeys.add(coordKey(c.x, c.y));
    }
    const boreKeys = new Set<string>();
    for (const bore of tunnelBores) {
      for (const pt of [bore.entry, ...bore.interior, bore.exit]) {
        boreKeys.add(coordKey(pt.x, pt.y));
      }
    }
    const isGapEligible = (c: Coord): Tile | null => {
      const k = coordKey(c.x, c.y);
      const t = state.tiles[c.y]?.[c.x];
      if (
        !t ||
        occupiedSpanKeys.has(k) ||
        boreKeys.has(k) ||
        t.elevation < 1 ||
        t.elevation > 2 ||
        t.terrain === 'lava' ||
        isBridgeStructure(t.structure) ||
        (t.structure !== 'none' && t.structure !== 'ruins')
      ) {
        return null;
      }
      return t;
    };
    let gapRun: Coord[] = [];
    let leftElev = 0;
    const closeGapWithRim = (right: Tile | undefined) => {
      if (gapRun.length > 0 && right && right.elevation >= 2) {
        const allLower = gapRun.every((rc) => {
          const rt = state.tiles[rc.y]?.[rc.x];
          return Boolean(rt && rt.elevation < right.elevation);
        });
        if (allLower) {
          bridgeSpans.push({
            coords: gapRun,
            waterDepth: 'shallow',
            spanLen: gapRun.length,
          });
        }
      }
      gapRun = [];
      leftElev = 0;
    };
    for (let i = 1; i < coords.length - 1; i++) {
      const c = coords[i];
      const t = isGapEligible(c);
      if (gapRun.length === 0) {
        const left = state.tiles[coords[i - 1].y]?.[coords[i - 1].x];
        if (t && left && left.elevation >= 2 && t.elevation < left.elevation) {
          leftElev = left.elevation;
          gapRun = [c];
        }
      } else if (t && t.elevation < leftElev) {
        gapRun.push(c);
      } else {
        closeGapWithRim(state.tiles[c.y]?.[c.x]);
      }
    }
    if (gapRun.length > 0) {
      const last = coords[coords.length - 1];
      closeGapWithRim(state.tiles[last.y]?.[last.x]);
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
  let valid = coords.length > 0;
  let invalidReason: string | undefined;
  if (req.tool === 'civ_el_rail') {
    const elPlan = planElRailDrag(state.tiles, coords, state.chosenCivId);
    wood = elPlan.cost.wood;
    stone = elPlan.cost.stone;
    gold = elPlan.cost.gold;
    if (elPlan.blocked) {
      valid = false;
      invalidReason = `No Elevated Rail built: ${elPlan.blocked.reason} at (${elPlan.blocked.x}, ${elPlan.blocked.y}).`;
    }
  } else if (req.tool === 'civ_hsr') {
    const hsrPlan = planHsrDrag(state.tiles, coords, state.chosenCivId);
    wood = hsrPlan.cost.wood;
    stone = hsrPlan.cost.stone;
    gold = hsrPlan.cost.gold;
    if (hsrPlan.blocked) {
      valid = false;
      invalidReason = `No Bullet Rail built: ${hsrPlan.blocked.reason} at (${hsrPlan.blocked.x}, ${hsrPlan.blocked.y}).`;
    }
  } else if (req.tool === 'civ_subway') {
    const subPlan = planSubwayDrag(state.tiles, coords, state.chosenCivId);
    wood = subPlan.cost.wood;
    stone = subPlan.cost.stone;
    gold = subPlan.cost.gold;
    if (subPlan.blocked) {
      valid = false;
      invalidReason = `No Subway Tunnel built: ${subPlan.blocked.reason} at (${subPlan.blocked.x}, ${subPlan.blocked.y}).`;
    }
  } else if (req.tool === 'civ_highway') {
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
    const spanCoordKeys = new Set<string>();
    for (const sp of bridgeSpans) {
      for (const c of sp.coords) spanCoordKeys.add(coordKey(c.x, c.y));
    }
    for (const c of coords) {
      const t = state.tiles[c.y]?.[c.x];
      const k = coordKey(c.x, c.y);
      if (!t || droppedWater.has(k)) continue;
      const tc = corridorTileCost(t, req.tool, roadStyle, bridgeKind, spanCoordKeys.has(k));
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
    ...(curvePlanData ? { curve: curvePlanData } : {}),
    ...(curveGeomByKey ? { curveGeomByKey } : {}),
    bridgeSpans,
    tunnelBores,
    slopeTiles,
    snapTarget,
    cost: { wood, stone, gold, faith: 0 },
    valid,
    ...(invalidReason ? { invalidReason } : {}),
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
  axis: 'NS' | 'EW',
  surfaceNeighbor?: Coord,
  outTan?: [number, number]
): 0 | 2 | 4 | 6 {
  const dx = Math.sign(portal.x - inner.x);
  const dy = Math.sign(portal.y - inner.y);
  const ew: 2 | 6 = dx >= 0 ? 2 : 6;
  const ns: 0 | 4 = dy < 0 ? 0 : 4;

  if (surfaceNeighbor) {
    const sdx = Math.sign(surfaceNeighbor.x - portal.x);
    const sdy = Math.sign(surfaceNeighbor.y - portal.y);
    const idx = Math.sign(inner.x - portal.x);
    const idy = Math.sign(inner.y - portal.y);
    if (Math.abs(sdx) + Math.abs(sdy) === 1 && !(sdx === idx && sdy === idy)) {
      return sdx === 1 ? 2 : sdx === -1 ? 6 : sdy === 1 ? 4 : 0;
    }
    if (Math.abs(sdx) === 1 && Math.abs(sdy) === 1) {
      const sEw: 2 | 6 = sdx > 0 ? 2 : 6;
      const sNs: 0 | 4 = sdy > 0 ? 4 : 0;
      const scoreDir = (ddx: number, ddy: number): number => {
        if (ddx === idx && ddy === idy) return -9999;
        const nt = tiles[portal.y + ddy]?.[portal.x + ddx];
        if (!nt || nt.tunnelTube || nt.isTunnel) return -999;
        let sc = -nt.elevation;
        if (nt.elevation >= 3) sc -= 50;
        if (outTan) {
          sc += (ddx * outTan[0] + ddy * outTan[1]) * 0.5;
        } else if ((ddx !== 0 && dx === ddx) || (ddy !== 0 && dy === ddy)) {
          sc += 0.25;
        }
        return sc;
      };
      const eScore = scoreDir(sdx, 0);
      const nScore = scoreDir(0, sdy);
      if (eScore !== nScore) return eScore > nScore ? sEw : sNs;
      return axis === 'NS' ? sNs : sEw;
    }
  }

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
