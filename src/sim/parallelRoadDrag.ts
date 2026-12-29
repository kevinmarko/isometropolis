import {
  MAP_SIZE,
  type BridgeKind,
  type CardinalDir8,
  type Coord,
  type CorridorDragPlan,
  type ParallelRoadMode,
  type RoadStyle,
  type ToolId,
} from '../types.ts';
import type { ToolApplyOutcome, WorldState } from './engine.ts';
import { getEffectiveRoadStyle } from './constants.ts';
import {
  corridorTileCost,
  isBridgeStructure,
  isOpenWaterTile,
  planCorridorDrag,
  stepToCardinalDir8,
} from './roadPlanner.ts';

function clampGrid(v: number): number {
  return v < 0 ? 0 : v >= MAP_SIZE ? MAP_SIZE - 1 : v;
}

function coordKey(x: number, y: number): string {
  return `${x},${y}`;
}

function pushDedup(out: Coord[], x: number, y: number): void {
  const cx = clampGrid(Math.round(x));
  const cy = clampGrid(Math.round(y));
  const last = out[out.length - 1];
  if (last && last.x === cx && last.y === cy) return;
  out.push({ x: cx, y: cy });
}

/**
 * Walks tile-by-tile from `(ax, ay)` to `(bx, by)` with no gaps:
 * uses straight H/V steps for aligned points, 45° diagonal steps when `|dx| === |dy|`,
 * or an orthogonal corner step when joining mismatched axes.
 */
function rasterizeSegment(out: Coord[], ax: number, ay: number, bx: number, by: number): void {
  let x = ax;
  let y = ay;
  pushDedup(out, x, y);
  const dx = bx - ax;
  const dy = by - ay;
  if (dx === 0 && dy === 0) return;

  if (Math.abs(dx) === Math.abs(dy)) {
    const sx = Math.sign(dx);
    const sy = Math.sign(dy);
    const steps = Math.abs(dx);
    for (let i = 0; i < steps; i++) {
      x += sx;
      y += sy;
      pushDedup(out, x, y);
    }
    return;
  }

  const sx = Math.sign(dx);
  const sy = Math.sign(dy);
  while (x !== bx) {
    x += sx;
    pushDedup(out, x, y);
  }
  while (y !== by) {
    y += sy;
    pushDedup(out, x, y);
  }
}

interface GridSeg {
  p0: Coord;
  p1: Coord;
  sx: number;
  sy: number;
  nx: number;
  ny: number;
  isDiag: boolean;
}

function dedupeConsecutive(primary: readonly Coord[]): Coord[] {
  const pts: Coord[] = [];
  for (let i = 0; i < primary.length; i++) {
    const c = primary[i];
    const rx = Math.round(c.x);
    const ry = Math.round(c.y);
    const last = pts[pts.length - 1];
    if (last && last.x === rx && last.y === ry) continue;
    pts.push({ x: rx, y: ry });
  }
  return pts;
}

/**
 * Computes a clean, gap-free, corner-connected offset tile path clamped to `[0, MAP_SIZE - 1]`.
 * Handles straight H/V runs, 90° L-bends (exact inner/outer miter intersections without detached corners),
 * and 45° diagonal runs cleanly.
 */
export function computeOffsetPath(
  primary: readonly Coord[],
  offsetTiles: number,
  side: 1 | -1
): Coord[] {
  const pts = dedupeConsecutive(primary);
  if (pts.length === 0) return [];
  const off = Math.max(0, Math.round(offsetTiles));
  if (off === 0) {
    return pts.map((p) => ({ x: clampGrid(p.x), y: clampGrid(p.y) }));
  }
  if (pts.length === 1) {
    return [{ x: clampGrid(pts[0].x), y: clampGrid(pts[0].y + side * off) }];
  }

  // Collapse collinear intermediate tiles into maximal straight/diagonal segments
  const segs: GridSeg[] = [];
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i];
    const b = pts[i + 1];
    const sx = Math.sign(b.x - a.x);
    const sy = Math.sign(b.y - a.y);
    if (sx === 0 && sy === 0) continue;
    const prev = segs[segs.length - 1];
    if (prev && prev.sx === sx && prev.sy === sy) {
      prev.p1 = b;
    } else {
      segs.push({
        p0: a,
        p1: b,
        sx,
        sy,
        nx: -sy * side,
        ny: sx * side,
        isDiag: sx !== 0 && sy !== 0,
      });
    }
  }

  if (segs.length === 0) {
    return [{ x: clampGrid(pts[0].x), y: clampGrid(pts[0].y + side * off) }];
  }

  // Build offset vertices using exact miter intersections at orthogonal 90° corners
  const vertices: Coord[] = [
    { x: segs[0].p0.x + segs[0].nx * off, y: segs[0].p0.y + segs[0].ny * off },
  ];

  for (let i = 0; i < segs.length - 1; i++) {
    const a = segs[i];
    const b = segs[i + 1];
    if (!a.isDiag && !b.isDiag && a.sx * b.sx + a.sy * b.sy === 0) {
      // Exact miter intersection of the two perpendicular offset lines
      let cx = a.p1.x + (a.nx + b.nx) * off;
      let cy = a.p1.y + (a.ny + b.ny) * off;
      const startV = vertices[vertices.length - 1];
      // Prevent short inner legs from shooting backward behind the previous vertex
      if ((cx - startV.x) * a.sx + (cy - startV.y) * a.sy < 0) {
        cx = startV.x;
        cy = startV.y;
      }
      vertices.push({ x: cx, y: cy });
    } else {
      // Diagonal or non-90° bend: emit both segment endpoints and let rasterizeSegment join them cleanly
      vertices.push({ x: a.p1.x + a.nx * off, y: a.p1.y + a.ny * off });
      vertices.push({ x: b.p0.x + b.nx * off, y: b.p0.y + b.ny * off });
    }
  }

  const lastSeg = segs[segs.length - 1];
  const endV: Coord = { x: lastSeg.p1.x + lastSeg.nx * off, y: lastSeg.p1.y + lastSeg.ny * off };
  const prevV = vertices[vertices.length - 1];
  // Guard short final inner leg from reversing direction relative to `lastSeg`
  if (
    segs.length > 1 &&
    !lastSeg.isDiag &&
    !segs[segs.length - 2].isDiag &&
    (endV.x - prevV.x) * lastSeg.sx + (endV.y - prevV.y) * lastSeg.sy < 0
  ) {
    vertices.push({ x: prevV.x, y: prevV.y });
  } else {
    vertices.push(endV);
  }

  const out: Coord[] = [];
  for (let i = 0; i < vertices.length - 1; i++) {
    const a = vertices[i];
    const b = vertices[i + 1];
    rasterizeSegment(out, a.x, a.y, b.x, b.y);
  }
  if (out.length === 0) {
    pushDedup(out, vertices[0].x, vertices[0].y);
  }
  return out;
}

function addDiagEdgeBit(map: Map<string, number>, x: number, y: number, bit: number): void {
  const k = coordKey(x, y);
  map.set(k, (map.get(k) ?? 0) | bit);
}

function recordDiagEdge(map: Map<string, number>, ax: number, ay: number, bx: number, by: number): void {
  const dx = bx - ax;
  const dy = by - ay;
  if (dx === 1 && dy === -1) {
    addDiagEdgeBit(map, ax, ay, 1);
    addDiagEdgeBit(map, bx, by, 4);
  } else if (dx === 1 && dy === 1) {
    addDiagEdgeBit(map, ax, ay, 2);
    addDiagEdgeBit(map, bx, by, 8);
  } else if (dx === -1 && dy === 1) {
    addDiagEdgeBit(map, ax, ay, 4);
    addDiagEdgeBit(map, bx, by, 1);
  } else if (dx === -1 && dy === -1) {
    addDiagEdgeBit(map, ax, ay, 8);
    addDiagEdgeBit(map, bx, by, 2);
  }
}

function computeBlockRingOffsetPath(
  primary: readonly Coord[],
  offsetTiles: number,
  side: 1 | -1
): Coord[] {
  if (primary.length < 4) return computeOffsetPath(primary, offsetTiles, side);
  const off = Math.max(0, Math.round(offsetTiles));
  if (off === 0) return primary.map((p) => ({ x: clampGrid(p.x), y: clampGrid(p.y) }));
  let minX = primary[0].x;
  let maxX = primary[0].x;
  let minY = primary[0].y;
  let maxY = primary[0].y;
  for (let i = 1; i < primary.length; i++) {
    const p = primary[i];
    if (p.x < minX) minX = p.x;
    if (p.x > maxX) maxX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.y > maxY) maxY = p.y;
  }
  const x0 = side === 1 ? minX + off : clampGrid(minX - off);
  const x1 = side === 1 ? maxX - off : clampGrid(maxX + off);
  const y0 = side === 1 ? minY + off : clampGrid(minY - off);
  const y1 = side === 1 ? maxY - off : clampGrid(maxY + off);
  if (x0 > x1 || y0 > y1) return [];
  const ring: Coord[] = [];
  const seen = new Set<string>();
  const pushRing = (x: number, y: number): void => {
    const k = coordKey(x, y);
    if (!seen.has(k)) {
      seen.add(k);
      ring.push({ x, y });
    }
  };
  for (let x = x0; x <= x1; x++) pushRing(x, y0);
  for (let y = y0; y <= y1; y++) pushRing(x1, y);
  for (let x = x1; x >= x0; x--) pushRing(x, y1);
  for (let y = y1; y >= y0; y--) pushRing(x0, y);
  return ring;
}

function buildPlanFromCoords(
  world: WorldState,
  rawCoords: readonly Coord[],
  tool: ToolId,
  roadStyle: RoadStyle,
  bridgeKind: BridgeKind,
  baseMode: CorridorDragPlan['mode'],
  reverseDir: boolean
): CorridorDragPlan {
  const coords = dedupeConsecutive(rawCoords).filter(
    (c) => c.x >= 0 && c.y >= 0 && c.x < MAP_SIZE && c.y < MAP_SIZE
  );
  const diagEdgesByKey = new Map<string, number>();
  const dirByKey = new Map<string, CardinalDir8>();
  const bridgeSpans: CorridorDragPlan['bridgeSpans'] = [];
  const droppedWater = new Set<string>();
  const tunnelBores: CorridorDragPlan['tunnelBores'] = [];
  const slopeTiles: Coord[] = [];
  const notices: string[] = [];

  for (let i = 0; i < coords.length; i++) {
    const cur = coords[i];
    const next = coords[i + 1];
    const prev = coords[i - 1];
    if (next && next.x !== cur.x && next.y !== cur.y) {
      recordDiagEdge(diagEdgesByKey, cur.x, cur.y, next.x, next.y);
    }
    const rawDir = next
      ? stepToCardinalDir8(next.x - cur.x, next.y - cur.y)
      : prev
        ? stepToCardinalDir8(cur.x - prev.x, cur.y - prev.y)
        : 2;
    const dir = (reverseDir ? (rawDir + 4) % 8 : rawDir) as CardinalDir8;
    dirByKey.set(coordKey(cur.x, cur.y), dir);
  }

  // Analyze bridge spans with shore-landing validation matching planCorridorDrag
  const spanCoordKeys = new Set<string>();
  if (tool === 'civ_road' || tool === 'civ_rail' || tool === 'civ_highway') {
    let curRun: Coord[] = [];
    let runStart = -1;
    let isDeep = false;
    let hasOpenWater = false;
    const hasLandingBeyond = (edge: Coord, inner: Coord | undefined): boolean => {
      if (!inner) return false;
      const bt = world.tiles[edge.y + (edge.y - inner.y)]?.[edge.x + (edge.x - inner.x)];
      return Boolean(bt && ((bt.elevation > 0 && bt.structure !== 'canal') || isBridgeStructure(bt.structure)));
    };
    const flushSpan = (endIdx: number): void => {
      if (curRun.length > 0) {
        const first = curRun[0];
        const last = curRun[curRun.length - 1];
        const openStart = runStart === 0 && !hasLandingBeyond(first, curRun[1] ?? coords[runStart + 1]);
        const openEnd = endIdx === coords.length && !hasLandingBeyond(last, curRun[curRun.length - 2] ?? coords[endIdx - 2]);
        if (tool !== 'civ_highway' && (openStart || openEnd)) {
          for (const c of curRun) droppedWater.add(coordKey(c.x, c.y));
          notices.push('No bridge built where the drag ends in open water: end the drag on the far shore.');
        } else {
          bridgeSpans.push({
            coords: curRun,
            waterDepth: isDeep || (hasOpenWater && curRun.length >= 5) ? 'deep' : 'shallow',
            spanLen: curRun.length,
          });
          for (const c of curRun) spanCoordKeys.add(coordKey(c.x, c.y));
        }
        curRun = [];
        isDeep = false;
        hasOpenWater = false;
      }
    };
    for (let i = 0; i < coords.length; i++) {
      const c = coords[i];
      const t = world.tiles[c.y]?.[c.x];
      const isRailCanal =
        tool === 'civ_rail' && t && t.structure === 'canal' && t.elevation >= 1 && t.elevation <= 2 && t.terrain !== 'lava';
      if (t && !isBridgeStructure(t.structure) && (isOpenWaterTile(t) || isRailCanal)) {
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

  // Analyze portal-to-portal mountain tunnel bores matching planCorridorDrag
  if ((tool === 'civ_road' || tool === 'civ_rail') && coords.length >= 4) {
    let startIdx = -1;
    for (let i = 1; i < coords.length - 1; i++) {
      const c = coords[i];
      const t = world.tiles[c.y]?.[c.x];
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

  let wood = 0;
  let stone = 0;
  let gold = 0;
  for (let i = 0; i < coords.length; i++) {
    const c = coords[i];
    const k = coordKey(c.x, c.y);
    if (droppedWater.has(k)) continue;
    const t = world.tiles[c.y]?.[c.x];
    if (!t) continue;
    if (tool === 'civ_highway') {
      wood += 4;
      stone += 10;
      gold += 10;
      continue;
    }
    const tc = corridorTileCost(t, tool, roadStyle, bridgeKind, spanCoordKeys.has(k));
    wood += tc.wood;
    stone += tc.stone;
    gold += tc.gold;
  }

  return {
    mode: baseMode,
    coords,
    diagEdgesByKey,
    dirByKey,
    bridgeSpans,
    tunnelBores,
    slopeTiles,
    cost: { wood, stone, gold, faith: 0 },
    valid: coords.length > 0,
    ...(coords.length === 0 ? { invalidReason: 'No valid offset corridor tiles.' } : {}),
    ...(notices.length > 0 ? { notice: [...new Set(notices)].join(' ') } : {}),
  };
}

function estimateCorridorMarginalCost(
  world: WorldState,
  plan: CorridorDragPlan,
  tool: ToolId,
  roadStyle: RoadStyle,
  bridgeKind: BridgeKind,
  seenKeys: Set<string>
): { wood: number; stone: number; gold: number; faith: number } {
  if (tool !== 'civ_road' && tool !== 'civ_rail' && tool !== 'civ_highway') {
    return {
      wood: plan.cost.wood,
      stone: plan.cost.stone,
      gold: plan.cost.gold,
      faith: plan.cost.faith,
    };
  }
  const spanKeys = new Set<string>();
  for (const sp of plan.bridgeSpans) {
    for (const c of sp.coords) spanKeys.add(coordKey(c.x, c.y));
  }
  let wood = 0;
  let stone = 0;
  let gold = 0;
  for (let i = 0; i < plan.coords.length; i++) {
    const c = plan.coords[i];
    const k = coordKey(c.x, c.y);
    if (seenKeys.has(k)) continue;
    seenKeys.add(k);
    const t = world.tiles[c.y]?.[c.x];
    if (!t) continue;
    if (tool === 'civ_highway') {
      if (t.elevatedDeck?.kind === 'highway' || t.structure === 'highway_interchange') continue;
      wood += 4;
      stone += 10;
      gold += 10;
      continue;
    }
    const isSpan = spanKeys.has(k);
    if (tool === 'civ_rail') {
      if (
        t.structure === 'rail_track' ||
        t.structure === 'rail_bridge' ||
        ((t.structure === 'road' || t.structure === 'bridge') && t.hasRailCrossing)
      ) {
        continue;
      }
      if (t.elevation === 0 && isOpenWaterTile(t) && !isSpan) continue;
    } else if (tool === 'civ_road') {
      if (t.elevation > 0 && t.structure === 'road' && getEffectiveRoadStyle(t) === roadStyle) {
        continue;
      }
      if (
        t.elevation === 0 &&
        (t.structure === 'drawbridge' ||
          (t.structure === 'bridge' && getEffectiveRoadStyle(t) === roadStyle))
      ) {
        continue;
      }
      if (t.elevation === 0 && isOpenWaterTile(t) && !isSpan) continue;
    }
    const tc = corridorTileCost(t, tool, roadStyle, bridgeKind, isSpan);
    wood += tc.wood;
    stone += tc.stone;
    gold += tc.gold;
  }
  return { wood, stone, gold, faith: 0 };
}

export interface ParallelCorridorDragOptions {
  tool: ToolId;
  roadStyle?: RoadStyle;
  bridgeKind?: BridgeKind;
  mode: ParallelRoadMode;
  offsetTiles?: 1 | 2;
  side?: 1 | -1;
  flipBend?: boolean;
  straightLock?: boolean;
  allowDiagonal?: boolean;
  snap?: boolean;
  blockRing?: boolean;
  primaryPlan?: CorridorDragPlan;
  primaryCoords?: Coord[];
  approveTunnel?: boolean;
}

export type ApplyParallelCorridorOptions = ParallelCorridorDragOptions;

export interface ParallelCorridorPlanResult {
  primaryPlan: CorridorDragPlan;
  secondaryPlan: CorridorDragPlan | null;
  primaryCoords: Coord[];
  secondaryCoords: Coord[];
  primaryTool: ToolId;
  primaryStyle: RoadStyle;
  secondaryTool: ToolId;
  secondaryStyle: RoadStyle;
}

export interface ParallelCorridorPreviewResult {
  planned: ParallelCorridorPlanResult;
  hasBridgeSpan: boolean;
  hasTunnelBore: boolean;
  totalCost: { wood: number; stone: number; gold: number; faith: number };
}

function resolveDefaultOffset(
  tool: ToolId,
  roadStyle: RoadStyle,
  mode: ParallelRoadMode,
  explicit?: 1 | 2
): 1 | 2 {
  if (explicit === 1 || explicit === 2) return explicit;
  if (mode === 'rail_avenue') return 1;
  if (tool === 'civ_highway' || roadStyle === 'highway' || roadStyle === 'highway_elevated' || roadStyle === 'avenue_4lane') {
    return 2;
  }
  return 1;
}

function resolvePrimaryPlan(
  world: WorldState,
  start: Coord,
  end: Coord,
  primaryTool: ToolId,
  primaryStyle: RoadStyle,
  bridgeKind: BridgeKind,
  opts: ParallelCorridorDragOptions
): CorridorDragPlan {
  if (opts.primaryPlan) return opts.primaryPlan;
  if (opts.primaryCoords && opts.primaryCoords.length > 0) {
    const inferredMode: CorridorDragPlan['mode'] =
      primaryTool === 'civ_highway'
        ? 'highway_2wide'
        : opts.blockRing
          ? 'block_ring'
          : opts.allowDiagonal
            ? 'diagonal_45'
            : 'ortho_l';
    return buildPlanFromCoords(world, opts.primaryCoords, primaryTool, primaryStyle, bridgeKind, inferredMode, false);
  }
  return planCorridorDrag(world, {
    tool: primaryTool,
    start,
    end,
    roadStyle: primaryStyle,
    bridgeKind,
    autoApproveTunnels: opts.approveTunnel ?? world.autoApproveTunnels,
    flipBend: opts.flipBend,
    straightLock: opts.straightLock,
    allowDiagonal: opts.allowDiagonal,
    snap: opts.snap,
    blockRing: opts.blockRing,
  });
}

/**
 * Plans either a normal single corridor (`mode === 'off'`) or a paired parallel drag:
 * - `'twin_oneway'`: two parallel one-way roads/highways with opposite `roadDir`.
 * - `'parallel'`: a matching second corridor offset by `offsetTiles` (default 2 for highway/avenue, else 1).
 * - `'rail_avenue'`: `avenue_4lane` on the primary path and `rail_track` on the offset path.
 */
export function planParallelCorridorDrag(
  world: WorldState,
  start: Coord,
  end: Coord,
  opts: ParallelCorridorDragOptions
): ParallelCorridorPlanResult {
  const baseStyle = opts.roadStyle ?? world.activeRoadStyle;
  const bridgeKind = opts.bridgeKind ?? world.activeBridgeKind;
  const mode = opts.mode;

  if (mode === 'off') {
    const primaryPlan = resolvePrimaryPlan(world, start, end, opts.tool, baseStyle, bridgeKind, opts);
    return {
      primaryPlan,
      secondaryPlan: null,
      primaryCoords: primaryPlan.coords,
      secondaryCoords: [],
      primaryTool: opts.tool,
      primaryStyle: baseStyle,
      secondaryTool: opts.tool,
      secondaryStyle: baseStyle,
    };
  }

  let primaryTool: ToolId = opts.tool;
  let primaryStyle: RoadStyle = baseStyle;
  let secondaryTool: ToolId = opts.tool;
  let secondaryStyle: RoadStyle = baseStyle;
  let reverseSecondaryDir = false;

  if (mode === 'twin_oneway') {
    primaryTool = 'civ_road';
    secondaryTool = 'civ_road';
    if (opts.tool === 'civ_highway' || baseStyle === 'highway' || baseStyle === 'highway_elevated') {
      primaryStyle = 'highway';
      secondaryStyle = 'highway';
    } else {
      primaryStyle = 'one_way';
      secondaryStyle = 'one_way';
    }
    reverseSecondaryDir = true;
  } else if (mode === 'rail_avenue') {
    primaryTool = 'civ_road';
    primaryStyle = 'avenue_4lane';
    secondaryTool = 'civ_rail';
    secondaryStyle = 'street';
  }

  const primaryPlan = resolvePrimaryPlan(world, start, end, primaryTool, primaryStyle, bridgeKind, opts);

  const offsetTiles = resolveDefaultOffset(opts.tool, baseStyle, mode, opts.offsetTiles);
  const side: 1 | -1 = opts.side ?? world.parallelRoadSide ?? 1;
  const secondaryCoords =
    primaryPlan.mode === 'block_ring'
      ? computeBlockRingOffsetPath(primaryPlan.coords, offsetTiles, side)
      : computeOffsetPath(primaryPlan.coords, offsetTiles, side);
  const secMode: CorridorDragPlan['mode'] =
    secondaryTool === 'civ_highway'
      ? 'highway_2wide'
      : primaryPlan.mode === 'curve'
        ? 'curve'
        : primaryPlan.mode === 'block_ring'
          ? 'block_ring'
          : primaryPlan.mode === 'diagonal_45'
            ? 'diagonal_45'
            : 'ortho_l';
  const secondaryPlan =
    secondaryCoords.length > 0
      ? buildPlanFromCoords(world, secondaryCoords, secondaryTool, secondaryStyle, bridgeKind, secMode, reverseSecondaryDir)
      : null;

  return {
    primaryPlan,
    secondaryPlan,
    primaryCoords: primaryPlan.coords,
    secondaryCoords,
    primaryTool,
    primaryStyle,
    secondaryTool,
    secondaryStyle,
  };
}

/**
 * Lightweight preview helper reporting combined bridge-span / tunnel-bore presence and marginal cost
 * (skipping already-built matching road/bridge/rail tiles).
 */
export function previewParallelCorridorPlans(
  world: WorldState,
  start: Coord,
  end: Coord,
  opts: ParallelCorridorDragOptions
): ParallelCorridorPreviewResult {
  const bridgeKind = opts.bridgeKind ?? world.activeBridgeKind;
  const planned = planParallelCorridorDrag(world, start, end, opts);
  const seenKeys = new Set<string>();
  const c1 = estimateCorridorMarginalCost(
    world,
    planned.primaryPlan,
    planned.primaryTool,
    planned.primaryStyle,
    bridgeKind,
    seenKeys
  );
  const c2 =
    planned.secondaryPlan && planned.secondaryPlan.valid
      ? estimateCorridorMarginalCost(
          world,
          planned.secondaryPlan,
          planned.secondaryTool,
          planned.secondaryStyle,
          bridgeKind,
          seenKeys
        )
      : { wood: 0, stone: 0, gold: 0, faith: 0 };
  return {
    planned,
    hasBridgeSpan:
      planned.primaryPlan.bridgeSpans.length > 0 ||
      Boolean(planned.secondaryPlan && planned.secondaryPlan.bridgeSpans.length > 0),
    hasTunnelBore:
      planned.primaryPlan.tunnelBores.length > 0 ||
      Boolean(planned.secondaryPlan && planned.secondaryPlan.tunnelBores.length > 0),
    totalCost: {
      wood: c1.wood + c2.wood,
      stone: c1.stone + c2.stone,
      gold: c1.gold + c2.gold,
      faith: c1.faith + c2.faith,
    },
  };
}

/**
 * Applies a parallel corridor drag atomically in one `runAsOneEdit` stroke so Undo reverts both corridors together.
 */
export function applyParallelCorridorDrag(
  world: WorldState,
  start: Coord,
  end: Coord,
  opts: ParallelCorridorDragOptions
): ToolApplyOutcome {
  const bridgeKind = opts.bridgeKind ?? world.activeBridgeKind;
  const planned = planParallelCorridorDrag(world, start, end, opts);

  if (!planned.primaryPlan.valid) {
    return {
      appliedCount: 0,
      faithSpent: 0,
      sound: 'click',
      reason: planned.primaryPlan.invalidReason ?? 'Invalid corridor plan.',
    };
  }

  if (!planned.secondaryPlan || !planned.secondaryPlan.valid) {
    return world.applyCorridorPlan(planned.primaryPlan, {
      tool: planned.primaryTool,
      roadStyle: planned.primaryStyle,
      bridgeKind,
      approveTunnel: opts.approveTunnel,
    });
  }

  const chosen = world.getChosenCiv();
  if (!world.infiniteMana) {
    const seenKeys = new Set<string>();
    const c1 = estimateCorridorMarginalCost(
      world,
      planned.primaryPlan,
      planned.primaryTool,
      planned.primaryStyle,
      bridgeKind,
      seenKeys
    );
    const c2 = estimateCorridorMarginalCost(
      world,
      planned.secondaryPlan,
      planned.secondaryTool,
      planned.secondaryStyle,
      bridgeKind,
      seenKeys
    );
    const needWood = c1.wood + c2.wood;
    const needStone = c1.stone + c2.stone;
    const needGold = c1.gold + c2.gold;
    if (chosen.wood < needWood || chosen.stone < needStone || chosen.gold < needGold) {
      return {
        appliedCount: 0,
        faithSpent: 0,
        sound: 'click',
        reason: `${chosen.name} needs ${needWood} wood, ${needStone} stone, ${needGold} gold for parallel corridor.`,
      };
    }
  }

  const label =
    opts.mode === 'twin_oneway'
      ? 'Twin One-Way Corridor'
      : opts.mode === 'rail_avenue'
        ? 'Avenue + Rail Corridor'
        : 'Parallel Corridor';

  const { result } = world.runAsOneEdit(
    label,
    (): ToolApplyOutcome => {
      const r1 = world.applyCorridorPlan(planned.primaryPlan, {
        tool: planned.primaryTool,
        roadStyle: planned.primaryStyle,
        bridgeKind,
        approveTunnel: opts.approveTunnel,
      });
      const r2 = world.applyCorridorPlan(planned.secondaryPlan!, {
        tool: planned.secondaryTool,
        roadStyle: planned.secondaryStyle,
        bridgeKind,
        approveTunnel: opts.approveTunnel,
      });
      const total = r1.appliedCount + r2.appliedCount;
      const reason = [r1.reason, r2.reason].filter(Boolean).join(' ') || undefined;
      return {
        appliedCount: total,
        faithSpent: r1.faithSpent + r2.faithSpent,
        sound: total > 0 ? 'place' : 'click',
        ...(reason ? { reason } : {}),
      };
    },
    (res) => res.appliedCount > 0
  );

  return result;
}
