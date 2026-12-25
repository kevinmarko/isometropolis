import type { DirtyTileKind, ToolApplyOutcome, WorldState } from '../engine.ts';
import { cloneCurveTileGeom } from './packedTiles.ts';
import {
  BRIDGE_KIND_DEFS,
  ERA_DEFS,
  ROAD_STYLE_DEFS,
  STRUCTURE_DEFS,
  TOOL_DEFS,
  getEffectiveRoadStyle,
  isGroundExpressway,
} from '../constants.ts';
import {
  bridgeKindProblem,
  corridorTileCost,
  inferBridgeAxisDir,
  isBridgeStructure,
  isOpenWaterTile,
  planSubwayDrag,
  stampSubwayTunnelTile,
  stepToCardinalDir8,
  tunnelPortalOutDir,
} from '../roadPlanner.ts';
import {
  canStampElevatedDeckTile,
  elRailInHighwayPath,
  partnerOffsetFor,
  reaimRampsBeside,
  stampElevatedHighwayPair,
  stampInterchange,
} from '../highwayBuild.ts';
import { findExpresswayJunctions, junctionOrigins, stemLocalSide } from '../highwayJunctions.ts';
import {
  PASSES_OVER as EL_RAIL_PASSES_OVER,
  planElRailDrag,
  stampElRailDeckTile,
} from '../elRailPlacement.ts';
import {
  isElRailRaisedEnd,
  syncElRailRamps,
  type ElRailRampSyncSource,
} from '../elRailRamps.ts';
import { isBranchUnderElRail } from '../railRouting.ts';
import { planHsrDrag, stampHsrDeckTile } from '../hsrPlacement.ts';
import {
  AERIAL_COLORS,
  stampAerialStationTile,
  validateAerialLineDrag,
} from '../aerialTransit.ts';
import {
  canApplyParkCap,
  planExplicitTunnelBore,
  planSunkenHighwayDrag,
} from '../sunkenAndTunnels.ts';
import { canPaintBikeLane } from '../microMobility.ts';
import { getToolMinEra } from '../smartTools.ts';
import { destroyUnexploredRuin, isUnexploredRuin, maybeDiscoverTunnelArtifact } from '../tourism.ts';
import { evaluateCitySystems, propagateRoadConnectedIncremental } from '../citySystems.ts';
import { recalculateTerritories } from '../civAi.ts';
import { captureForEdit, type EditCapture } from '../editHistory.ts';
import type {
  AerialLineKind,
  BridgeKind,
  CardinalDir8,
  Civilization,
  Coord,
  CorridorDragPlan,
  CurveTileGeom,
  EraId,
  RoadStyle,
  StructureType,
  Tile,
  ToolId,
} from '../../types.ts';
import { MAP_SIZE, getRailCurveGeom } from '../../types.ts';

export interface CorridorApplyHost {
  clearCellForOverwrite: (
    x: number,
    y: number,
    actorCiv?: Civilization
  ) => {
    preservedPipe: boolean;
    preservedSubway: boolean;
    preservedSubwayStation: boolean;
    preservedElevatedDeck: Tile['elevatedDeck'];
  };
  canPlaceMultiTileAt: (ox: number, oy: number, mw: number, mh: number, st: StructureType) => boolean;
  canPlaceDecreeAt: (t: Tile, st: StructureType) => boolean;
  resolveDecreeStructure: (tool: ToolId, t: Tile) => StructureType;
  resolveDefaultBridgeKind: (
    roadStyle: RoadStyle,
    era: EraId,
    deepWater: boolean,
    preferred?: BridgeKind
  ) => BridgeKind;
  passesUnderExpressway: (
    t: Tile,
    roadStyle: RoadStyle,
    prev: Coord | undefined,
    next: Coord | undefined
  ) => boolean;
  canSkipTerritoryRecalc: (
    coords: ReadonlyArray<Coord>,
    chosenId: number,
    rTerr: number,
    lostLargerTerrRadius: boolean
  ) => boolean;
  collectEditScopeCoords: (
    tool: ToolId,
    coords: Coord[],
    plan?: CorridorDragPlan
  ) => number[] | undefined;
  pushEditHistory: (label: string, cap: EditCapture) => void;
}

/**
 * True when laying a ground expressway (`highway`) on tile `t` should carry it over an existing rail line or
 * perpendicular street on a grade-separated overpass, rather than repainting the street at grade in place.
 */
export function corridorMakesOverpass(
  tiles: Tile[][],
  t: Tile,
  roadStyle: RoadStyle,
  prev?: Coord,
  next?: Coord
): boolean {
  if (roadStyle !== 'highway' || t.elevation >= 3 || t.tunnelTube) return false;
  if (t.structure === 'rail_track' || t.structure === 'rail_bridge' || Boolean(t.hasRailCrossing)) return true;
  if (t.structure !== 'road' || getEffectiveRoadStyle(t) === 'highway') return false;

  const isSurfaceStreet = (x: number, y: number): boolean => {
    const n = tiles[y]?.[x];
    return Boolean(
      n &&
        (n.structure === 'road' || n.structure === 'bridge' || n.structure === 'drawbridge') &&
        getEffectiveRoadStyle(n) !== 'highway'
    );
  };
  const isHwy = (x: number, y: number): boolean => {
    const n = tiles[y]?.[x];
    return Boolean(
      n &&
        (n.structure === 'road' || n.structure === 'bridge') &&
        getEffectiveRoadStyle(n) === 'highway'
    );
  };

  if (!prev && !next) {
    // Single-tile click: overpass only when a highway already meets one axis and a street crosses the other.
    const hwyNS = isHwy(t.x, t.y - 1) || isHwy(t.x, t.y + 1);
    const hwyEW = isHwy(t.x - 1, t.y) || isHwy(t.x + 1, t.y);
    const stNS = isSurfaceStreet(t.x, t.y - 1) && isSurfaceStreet(t.x, t.y + 1);
    const stEW = isSurfaceStreet(t.x - 1, t.y) && isSurfaceStreet(t.x + 1, t.y);
    return (hwyNS && !hwyEW && stEW) || (hwyEW && !hwyNS && stNS);
  }

  if (prev && next) {
    const dx1 = Math.sign(t.x - prev.x);
    const dy1 = Math.sign(t.y - prev.y);
    const dx2 = Math.sign(next.x - t.x);
    const dy2 = Math.sign(next.y - t.y);
    if (dx1 * dx2 + dy1 * dy2 === 0) return false;
  }

  const dx = next ? Math.sign(next.x - t.x) : Math.sign(t.x - prev!.x);
  const dy = next ? Math.sign(next.y - t.y) : Math.sign(t.y - prev!.y);
  if (dx === 0 && dy === 0) return false;
  if (dx !== 0 && dy !== 0) {
    return (
      isSurfaceStreet(t.x, t.y - 1) ||
      isSurfaceStreet(t.x, t.y + 1) ||
      isSurfaceStreet(t.x - 1, t.y) ||
      isSurfaceStreet(t.x + 1, t.y)
    );
  }
  const px = dy;
  const py = dx;
  return isSurfaceStreet(t.x + px, t.y + py) && isSurfaceStreet(t.x - px, t.y - py);
}

export function applyTunnelBoreInWorld(
  world: WorldState,
  bore: { entry: Coord; exit: Coord; interior: Coord[]; axis: 'NS' | 'EW' },
  kind: 'road' | 'rail',
  roadStyle: RoadStyle,
  civId: number,
  plan?: {
    coords?: Coord[];
    dirByKey: Map<string, CardinalDir8>;
    diagEdgesByKey: Map<string, number>;
    curveGeomByKey?: Map<string, CurveTileGeom>;
  }
): number {
  world.finishWorldTick(); // never record or edit a world whose macro tick is half done
  const groupId = world.nextId();
  const allPts = [bore.entry, ...bore.interior, bore.exit];
  // Each mouth faces away from the tube, toward its own approach (entry and exit are opposite ends, whichever way
  // the drag ran). The renderer and traffic hiding read this, so it must be right here, not guessed later.
  const n = allPts.length;
  let entryPrev: Coord | undefined;
  let exitNext: Coord | undefined;
  if (plan?.coords && plan.coords.length >= 2) {
    const coords = plan.coords;
    const eIdx = coords.findIndex(
      (pt, idx) =>
        pt.x === bore.entry.x &&
        pt.y === bore.entry.y &&
        ((idx + 1 < coords.length && coords[idx + 1].x === allPts[1].x && coords[idx + 1].y === allPts[1].y) ||
          (idx > 0 && coords[idx - 1].x === allPts[1].x && coords[idx - 1].y === allPts[1].y))
    );
    if (eIdx !== -1) {
      const towardInnerNext =
        eIdx + 1 < coords.length && coords[eIdx + 1].x === allPts[1].x && coords[eIdx + 1].y === allPts[1].y;
      entryPrev = towardInnerNext
        ? eIdx > 0
          ? coords[eIdx - 1]
          : undefined
        : eIdx + 1 < coords.length
          ? coords[eIdx + 1]
          : undefined;
    }
    const xIdx = coords.findIndex(
      (pt, idx) =>
        pt.x === bore.exit.x &&
        pt.y === bore.exit.y &&
        ((idx > 0 && coords[idx - 1].x === allPts[n - 2].x && coords[idx - 1].y === allPts[n - 2].y) ||
          (idx + 1 < coords.length && coords[idx + 1].x === allPts[n - 2].x && coords[idx + 1].y === allPts[n - 2].y))
    );
    if (xIdx !== -1) {
      const fromInnerPrev = xIdx > 0 && coords[xIdx - 1].x === allPts[n - 2].x && coords[xIdx - 1].y === allPts[n - 2].y;
      exitNext = fromInnerPrev
        ? xIdx + 1 < coords.length
          ? coords[xIdx + 1]
          : undefined
        : xIdx > 0
          ? coords[xIdx - 1]
          : undefined;
    }
  }
  const portalOutTan = (portal: Coord, neighbor: Coord | undefined): [number, number] | undefined => {
    if (!neighbor) return undefined;
    const cg = plan?.curveGeomByKey?.get(`${portal.x},${portal.y}`);
    if (!cg) return undefined;
    const sx = 0.5 + (neighbor.x - portal.x);
    const sy = 0.5 + (neighbor.y - portal.y);
    const dIn = Math.hypot(cg.inPt[0] - sx, cg.inPt[1] - sy);
    const dOut = Math.hypot(cg.outPt[0] - sx, cg.outPt[1] - sy);
    return dIn <= dOut ? [-cg.tIn[0], -cg.tIn[1]] : [cg.tOut[0], cg.tOut[1]];
  };
  const entryOut = tunnelPortalOutDir(
    world.tiles,
    bore.entry,
    allPts[1],
    bore.axis,
    entryPrev,
    portalOutTan(bore.entry, entryPrev)
  );
  const exitOut = tunnelPortalOutDir(
    world.tiles,
    bore.exit,
    allPts[n - 2],
    bore.axis,
    exitNext,
    portalOutTan(bore.exit, exitNext)
  );
  const boreCiv = world.getCiv(civId);
  let laid = 0;
  for (let i = 0; i < n; i++) {
    const c = allPts[i];
    const t = world.tiles[c.y]?.[c.x];
    if (!t || t.terrain === 'lava') continue;
    const isPortal = i === 0 || i === n - 1;
    if (boreCiv) {
      if (isUnexploredRuin(t)) {
        destroyUnexploredRuin(world, boreCiv, t); // the road or track replaces the ruin
      } else {
        maybeDiscoverTunnelArtifact(world, boreCiv, t, 'mountain_tunnel');
      }
    }
    // Per-tile heading and axis from the neighbours on the path: a bore that bends (an L-shaped drag) turns inside
    // the rock, so one axis for the whole bore would point half of it the wrong way.
    const before = allPts[Math.max(0, i - 1)];
    const after = allPts[Math.min(n - 1, i + 1)];
    const travelDir = plan?.dirByKey.get(`${c.x},${c.y}`) ?? stepToCardinalDir8(after.x - before.x, after.y - before.y);
    const portalDir = isPortal ? (i === 0 ? entryOut : exitOut) : undefined;
    const axis: 'NS' | 'EW' =
      portalDir !== undefined
        ? portalDir === 0 || portalDir === 4
          ? 'NS'
          : 'EW'
        : Math.abs(after.y - before.y) >= Math.abs(after.x - before.x)
          ? 'NS'
          : 'EW';
    t.ownerCivId = civId;
    t.tunnelTube = {
      groupId,
      kind,
      axis,
      roadStyle: kind === 'road' ? roadStyle : undefined,
      roadDir: travelDir,
      ownerCivId: civId,
      isPortal,
      portalDir,
    };
    t.isTunnel = true;
    // A 45-degree drag links tiles only through diagEdges; the per-tile pass skips bore tiles, so lay them here
    const diagBits = plan?.diagEdgesByKey.get(`${c.x},${c.y}`) ?? 0;
    if (diagBits) t.diagEdges = (t.diagEdges ?? 0) | diagBits;
    const boreCurveGeom = plan?.curveGeomByKey?.get(`${c.x},${c.y}`);
    if (kind === 'rail' && (t.structure === 'road' || t.structure === 'bridge')) {
      t.hasRailCrossing = true;
      t.railCurveGeom = boreCurveGeom ? cloneCurveTileGeom(boreCurveGeom) : undefined;
    } else if (kind === 'road' && t.structure === 'rail_track') {
      const prevRailCurveGeom = getRailCurveGeom(t);
      const styleDef = ROAD_STYLE_DEFS[roadStyle];
      t.structure = 'road';
      t.roadStyle = roadStyle;
      t.level = styleDef.defaultLevel;
      t.maxHp = STRUCTURE_DEFS.road.maxHp * styleDef.defaultLevel;
      t.hp = t.maxHp;
      t.roadDir = travelDir;
      t.roadCondition = t.roadCondition ?? 100;
      t.buildProgress = 100;
      t.hasRailCrossing = true;
      t.railCurveGeom = prevRailCurveGeom ? cloneCurveTileGeom(prevRailCurveGeom) : undefined;
      t.curveGeom = boreCurveGeom ? cloneCurveTileGeom(boreCurveGeom) : undefined;
    } else {
      if (boreCurveGeom) t.curveGeom = cloneCurveTileGeom(boreCurveGeom);
      // The corridor's per-tile pass skips bore tiles, so a fresh bore tile gets a complete road or track here: the
      // same level, hp and heading as the surface road it continues (a bare structure had level 0 and 0 hp).
      if (t.structure === 'none' || t.structure === 'ruins') {
        if (t.terrain === 'forest') t.terrain = 'grass';
        t.zone = 'none';
        t.zoneDensity = 1;
        t.hasEncampment = undefined;
        t.resourceNode = 'none';
        t.resourceAmount = 0;
        if (kind === 'rail') {
          t.structure = 'rail_track';
          t.roadStyle = undefined;
          t.level = 1;
          t.maxHp = STRUCTURE_DEFS.rail_track.maxHp;
        } else {
          const styleDef = ROAD_STYLE_DEFS[roadStyle];
          t.structure = 'road';
          t.roadStyle = roadStyle;
          t.level = styleDef.defaultLevel;
          t.maxHp = STRUCTURE_DEFS.road.maxHp * styleDef.defaultLevel;
        }
        t.hp = t.maxHp;
        t.roadDir = travelDir;
        t.roadCondition = t.roadCondition ?? 100;
        t.buildProgress = 100;
      } else if (kind === 'road' && t.structure === 'road') {
        t.roadStyle = roadStyle;
      }
    }
    world.markTileDirty(t.x, t.y);
    laid++;
  }
  return laid;
}

export function applyBridgeChoiceInWorld(
  world: WorldState,
  span: { coords: Coord[]; waterDepth: 'shallow' | 'deep'; spanLen: number },
  bridgeKind: BridgeKind,
  civId: number,
  isRail = false,
  plan?: { diagEdgesByKey?: Map<string, number>; curveGeomByKey?: Map<string, CurveTileGeom> },
  canalKeys?: Set<string>
): number {
  world.finishWorldTick(); // never record or edit a world whose macro tick is half done
  const bDef = BRIDGE_KIND_DEFS[bridgeKind];
  const groupId = world.nextId();
  let built = 0;
  for (let i = 0; i < span.coords.length; i++) {
    const c = span.coords[i];
    const t = world.tiles[c.y]?.[c.x];
    if (!t || (!isRail && t.elevation !== 0) || t.elevation > 2) continue;
    const next = span.coords[i + 1];
    const prev = span.coords[i - 1];
    const dir = next
      ? stepToCardinalDir8(next.x - c.x, next.y - c.y)
      : prev
        ? stepToCardinalDir8(c.x - prev.x, c.y - prev.y)
        : inferBridgeAxisDir(world.tiles, c.x, c.y);
    const isCanalRestore = isRail && Boolean(canalKeys?.has(`${c.x},${c.y}`));
    t.ownerCivId = civId;
    t.structure = isRail ? 'rail_bridge' : bridgeKind === 'drawbridge' ? 'drawbridge' : 'bridge';
    t.drawbridgeOpen = t.structure === 'drawbridge' ? false : undefined;
    t.underCanal = isCanalRestore ? true : undefined;
    t.zone = 'none';
    t.zoneDensity = 1;
    t.bridgeKind = bridgeKind;
    t.bridgeGroupId = groupId;
    t.roadStyle = isRail ? undefined : world.activeRoadStyle;
    t.roadDir = dir;
    const diagBits = plan?.diagEdgesByKey?.get(`${c.x},${c.y}`) ?? 0;
    if (diagBits) t.diagEdges = (t.diagEdges ?? 0) | diagBits;
    const spanCurveGeom = plan?.curveGeomByKey?.get(`${c.x},${c.y}`);
    if (spanCurveGeom) t.curveGeom = cloneCurveTileGeom(spanCurveGeom);
    t.roadCondition = 100;
    t.maxHp = Math.round((isRail ? STRUCTURE_DEFS.rail_bridge.maxHp : STRUCTURE_DEFS.bridge.maxHp) * bDef.capMult);
    t.hp = t.maxHp;
    t.buildProgress = 100;
    const dirtyKind: DirtyTileKind =
      isCanalRestore || bridgeKind === 'drawbridge' ? 'full' : isRail ? 'rail' : 'road';
    world.markTileDirty(t.x, t.y, true, dirtyKind);
    built++;
  }
  return built;
}

export function noteJunctionsOutcome(outcome: ToolApplyOutcome, notice: string | undefined): void {
  if (notice) outcome.reason = outcome.reason ? `${outcome.reason} ${notice}` : notice;
}

export function canAutoInterchangeAtInWorld(
  world: WorldState,
  host: CorridorApplyHost,
  ox: number,
  oy: number,
  sz: number
): boolean {
  if (!host.canPlaceMultiTileAt(ox, oy, sz, sz, 'highway_interchange')) return false;
  for (let dy = 0; dy < sz; dy++) {
    for (let dx = 0; dx < sz; dx++) {
      const c = world.tiles[oy + dy][ox + dx];
      if (c.elevatedDeck || c.tunnelTube || c.isTunnel || c.multiTileOrigin) return false;
      if (c.structure !== 'none' && c.structure !== 'road') return false;
    }
  }
  return true;
}

export function gradeSeparateExpresswaysInWorld(
  world: WorldState,
  host: CorridorApplyHost,
  drag: Coord[]
): string | undefined {
  const junctions = findExpresswayJunctions(world.tiles, drag);
  if (junctions.length === 0) return undefined;
  const chosen = world.getChosenCiv();
  const stDef = STRUCTURE_DEFS.highway_interchange;
  const notices: string[] = [];
  for (const j of junctions) {
    // An earlier junction of this drag may already have taken this one into its footprint
    if (!isGroundExpressway(world.tiles[j.y][j.x])) continue;
    const sz = j.kind === 'X' ? 4 : 3;
    const mult = sz === 4 ? 1.5 : 1.0;
    const cost = {
      wood: Math.round(stDef.woodCost * mult),
      stone: Math.round(stDef.stoneCost * mult),
      gold: Math.round(stDef.goldCost * mult),
    };
    const afford =
      world.infiniteMana || (chosen.wood >= cost.wood && chosen.stone >= cost.stone && chosen.gold >= cost.gold);
    const origin = junctionOrigins(j).find((o) => canAutoInterchangeAtInWorld(world, host, o.x, o.y, sz));
    if (!origin || !afford) {
      const t = world.tiles[j.y][j.x];
      t.hasOverpass = true;
      t.roadDir = j.upper === 'NS' ? 4 : 2;
      world.markTileDirty(j.x, j.y);
      const why = !origin
        ? `no clear ${sz}×${sz} site`
        : `${chosen.name} cannot afford it (${cost.wood}🪵 ${cost.stone}🪨 ${cost.gold}🪙)`;
      notices.push(
        `Expressway junction at (${j.x}, ${j.y}): ${why} for an interchange, so it passes over as an overpass with no connection.`
      );
      continue;
    }
    if (!world.infiniteMana) {
      chosen.wood -= cost.wood;
      chosen.stone -= cost.stone;
      chosen.gold -= cost.gold;
    }
    for (let dy = 0; dy < sz; dy++) {
      for (let dx = 0; dx < sz; dx++) host.clearCellForOverwrite(origin.x + dx, origin.y + dy);
    }
    stampInterchange(
      world.tiles,
      {
        ox: origin.x,
        oy: origin.y,
        axis: j.upper,
        score: 0,
        size: sz,
        atGrade: j.kind === 'T' ? { x: j.x, y: j.y, stem: stemLocalSide(j) } : { x: j.x, y: j.y },
      },
      chosen.id,
      chosen.era,
      (x, y) => world.markTileDirty(x, y)
    );
    world.addChronicle(
      `${chosen.name} opened a ${j.kind === 'X' ? 'cloverleaf' : 'T'} interchange where two expressways meet.`,
      'good',
      { x: j.x, y: j.y }
    );
  }
  recalculateTerritories(world);
  evaluateCitySystems(world);
  world.recalculatePopAndCap();
  return notices.length > 0 ? notices.join(' ') : undefined;
}

export function applyCorridorPlanInWorld(
  world: WorldState,
  host: CorridorApplyHost,
  plan: CorridorDragPlan,
  opts?: { bridgeKind?: BridgeKind; approveTunnel?: boolean; tool?: ToolId; roadStyle?: RoadStyle }
): ToolApplyOutcome {
  world.finishWorldTick(); // never record or edit a world whose macro tick is half done
  if (!plan.valid || plan.coords.length === 0) {
    return { appliedCount: 0, faithSpent: 0, sound: 'click', reason: plan.invalidReason ?? 'Invalid corridor plan.' };
  }
  const effectiveTool = opts?.tool ?? 'civ_road';
  const prevStyle = world.activeRoadStyle;
  const prevBridge = world.activeBridgeKind;
  if (opts?.roadStyle !== undefined) world.activeRoadStyle = opts.roadStyle;
  if (opts?.bridgeKind !== undefined) world.activeBridgeKind = opts.bridgeKind;
  let scopeCoords: number[] | undefined;
  try {
    scopeCoords = host.collectEditScopeCoords(effectiveTool, plan.coords, plan);
  } finally {
    world.activeRoadStyle = prevStyle;
    world.activeBridgeKind = prevBridge;
  }
  const beforeCap = captureForEdit(world, scopeCoords);
  const chosen = world.getChosenCiv();
  const outcome = applyCorridorInnerInWorld(
    world,
    host,
    plan,
    chosen,
    Boolean(opts?.approveTunnel),
    opts?.bridgeKind ?? world.activeBridgeKind,
    opts?.tool,
    opts?.roadStyle
  );
  const groundHwy =
    plan.mode !== 'highway_2wide' &&
    (opts?.tool === undefined || opts.tool === 'civ_road') &&
    (opts?.roadStyle ?? world.activeRoadStyle) === 'highway';
  if (outcome.appliedCount > 0 && groundHwy) {
    noteJunctionsOutcome(outcome, gradeSeparateExpresswaysInWorld(world, host, plan.coords));
  }
  if (outcome.appliedCount > 0) {
    host.pushEditHistory(plan.mode === 'highway_2wide' ? 'El-Highway' : 'Corridor', beforeCap);
  }
  if (plan.notice) {
    outcome.reason = outcome.reason ? `${outcome.reason} ${plan.notice}` : plan.notice;
  }
  return outcome;
}

export function applyCorridorInnerInWorld(
  world: WorldState,
  host: CorridorApplyHost,
  plan: CorridorDragPlan,
  chosen: Civilization,
  approveTunnel: boolean,
  bridgeKind: BridgeKind = world.activeBridgeKind,
  toolOverride?: ToolId,
  roadStyleOverride?: RoadStyle
): ToolApplyOutcome {
  const roadStyle = roadStyleOverride ?? world.activeRoadStyle;
  const isHwy2 = plan.mode === 'highway_2wide' || toolOverride === 'civ_highway';
  const isRail = toolOverride === 'civ_rail';

  if (toolOverride === 'civ_hsr') {
    return applyHsrInWorld(world, host, plan.coords, chosen, plan);
  }

  if (toolOverride === 'civ_el_rail') {
    const fail = (reason: string): ToolApplyOutcome => ({ appliedCount: 0, faithSpent: 0, sound: 'click', reason });
    const minEra = getToolMinEra('civ_el_rail');
    if (!world.infiniteMana && chosen.era < minEra) {
      return fail(`Elevated Rail requires ${ERA_DEFS[minEra].name} or later.`);
    }
    const elPlan = planElRailDrag(world.tiles, plan.coords, chosen.id);
    if (elPlan.blocked) {
      const { x, y, reason } = elPlan.blocked;
      return fail(`No Elevated Rail built: ${reason} at (${x}, ${y}).`);
    }
    if (elPlan.build.length === 0 && elPlan.existing.length === 0) {
      return fail(
        elPlan.stops > 0
          ? 'Nothing to build: drag Elevated Rail beyond the station.'
          : 'Elevated Rail is already built here.'
      );
    }
    if (elPlan.build.length > 0 && !world.infiniteMana) {
      const { wood, stone, gold } = elPlan.cost;
      if (chosen.wood < wood || chosen.stone < stone || chosen.gold < gold) {
        const n = elPlan.build.length;
        return fail(
          `${chosen.name} needs ${wood}🪵 ${stone}🪨 ${gold}🪙 for ${n} tile${n === 1 ? '' : 's'} of Elevated Rail.`
        );
      }
      chosen.wood -= wood;
      chosen.stone -= stone;
      chosen.gold -= gold;
    }
    let elRailCleared = false;
    for (const i of elPlan.build) {
      const c = plan.coords[i];
      const t = world.tiles[c.y][c.x];
      if (t.structure !== 'none' && !EL_RAIL_PASSES_OVER.has(t.structure)) {
        const { preservedPipe, preservedSubway } = host.clearCellForOverwrite(t.x, t.y, chosen);
        t.waterPipe = preservedPipe || undefined;
        t.subwayTunnel = preservedSubway || undefined;
        elRailCleared = true;
      }
      const k = `${c.x},${c.y}`;
      const next = plan.coords[i + 1];
      const prev = plan.coords[i - 1];
      const fallbackDir = next
        ? stepToCardinalDir8(next.x - c.x, next.y - c.y)
        : prev
          ? stepToCardinalDir8(c.x - prev.x, c.y - prev.y)
          : 2;
      stampElRailDeckTile(t, chosen.id, {
        roadDir: plan.dirByKey.get(k) ?? fallbackDir,
        curveGeom: plan.curveGeomByKey?.get(k),
        diagEdges: plan.diagEdgesByKey.get(k),
      });
      world.markTileDirty(t.x, t.y);
    }
    let updatedExisting = 0;
    for (const i of elPlan.existing) {
      const c = plan.coords[i];
      const t = world.tiles[c.y][c.x];
      const k = `${c.x},${c.y}`;
      const cg = plan.curveGeomByKey?.get(k);
      const de = plan.diagEdgesByKey.get(k);
      if (cg || de) {
        stampElRailDeckTile(t, chosen.id, {
          roadDir: plan.dirByKey.get(k),
          curveGeom: cg,
          diagEdges: de,
          preserveExistingCurveGeom: true,
        });
        world.markTileDirty(t.x, t.y);
        updatedExisting++;
      }
    }
    const totalChanged = elPlan.build.length + updatedExisting;
    if (totalChanged === 0) {
      return fail('Elevated Rail is already built here.');
    }
    recalculateTerritories(world);
    evaluateCitySystems(world);
    if (elRailCleared) world.recalculatePopAndCap();
    const outcome: ToolApplyOutcome = { appliedCount: totalChanged, faithSpent: 0, sound: 'place' };
    const notes: string[] = [];
    const raised = [plan.coords[0], plan.coords[plan.coords.length - 1]].find((c) =>
      isElRailRaisedEnd(world.tiles, c.x, c.y)
    );
    if (raised) {
      notes.push(
        `The end at (${raised.x}, ${raised.y}) stays raised: to bring it down, run it on to open ground (3+ tiles) or straight onto Rail Track.`
      );
    }
    const cut = elPlan.build.map((i) => plan.coords[i]).find((c) => isBranchUnderElRail(world.tiles, c.x, c.y));
    if (cut) {
      notes.push(
        `The branch line at (${cut.x}, ${cut.y}) now meets only the track under the viaduct: to let its trains up, build a station on the branch right beside the viaduct.`
      );
    }
    if (notes.length > 0) outcome.reason = ['Elevated Rail built.', ...notes].join(' ');
    return outcome;
  }

  if (toolOverride === 'civ_subway') {
    const fail = (reason: string): ToolApplyOutcome => ({ appliedCount: 0, faithSpent: 0, sound: 'click', reason });
    const minEra = getToolMinEra('civ_subway');
    if (!world.infiniteMana && chosen.era < minEra) {
      return fail(`Subway Line requires ${ERA_DEFS[minEra].name} or later.`);
    }
    const subPlan = planSubwayDrag(world.tiles, plan.coords, chosen.id);
    if (subPlan.blocked) {
      const { x, y, reason } = subPlan.blocked;
      return fail(`No Subway Tunnel built: ${reason} at (${x}, ${y}).`);
    }
    if (subPlan.build.length > 0 && !world.infiniteMana) {
      const { wood, stone, gold } = subPlan.cost;
      if (chosen.wood < wood || chosen.stone < stone || chosen.gold < gold) {
        const n = subPlan.build.length;
        return fail(
          `${chosen.name} needs ${wood}🪵 ${stone}🪨 ${gold}🪙 for ${n} tile${n === 1 ? '' : 's'} of Subway Tunnel.`
        );
      }
      chosen.wood -= wood;
      chosen.stone -= stone;
      chosen.gold -= gold;
    }
    let changed = 0;
    for (const i of subPlan.build) {
      const c = plan.coords[i];
      const t = world.tiles[c.y][c.x];
      const k = `${c.x},${c.y}`;
      stampSubwayTunnelTile(t, chosen.id, {
        curveGeom: plan.curveGeomByKey?.get(k),
        diagEdges: plan.diagEdgesByKey.get(k),
        preserveExistingCurveGeom: false,
      });
      maybeDiscoverTunnelArtifact(world, chosen, t, 'subway');
      world.markTileDirty(t.x, t.y);
      changed++;
    }
    for (const i of subPlan.existing) {
      const c = plan.coords[i];
      const t = world.tiles[c.y][c.x];
      const k = `${c.x},${c.y}`;
      const cg = plan.curveGeomByKey?.get(k);
      const de = plan.diagEdgesByKey.get(k);
      if (cg || de) {
        stampSubwayTunnelTile(t, chosen.id, {
          curveGeom: cg,
          diagEdges: de,
          preserveExistingCurveGeom: true,
        });
        world.markTileDirty(t.x, t.y);
        changed++;
      }
    }
    if (changed === 0) {
      return fail('Subway Tunnel is already built here.');
    }
    evaluateCitySystems(world);
    return { appliedCount: changed, faithSpent: 0, sound: 'place' };
  }

  if (isHwy2) {
    const hwyMinEra = getToolMinEra('civ_highway');
    if (!world.infiniteMana && chosen.era < hwyMinEra) {
      return {
        appliedCount: 0,
        faithSpent: 0,
        sound: 'click',
        reason: `Elevated Highway requires ${ERA_DEFS[hwyMinEra].name} (or enable Inf. Mana).`,
      };
    }

    const rail = elRailInHighwayPath(world.tiles, plan.coords, (c) => plan.dirByKey.get(`${c.x},${c.y}`) ?? 2);
    if (rail) {
      return {
        appliedCount: 0,
        faithSpent: 0,
        sound: 'click',
        reason: `No Elevated Highway built: Elevated Rail in the way at (${rail.x}, ${rail.y}). Demolish it or go around.`,
      };
    }

    const approvedBores: CorridorDragPlan['tunnelBores'] = [];
    const boreKeySet = new Set<string>();
    if (plan.tunnelBores.length > 0 && (approveTunnel || world.autoApproveTunnels)) {
      for (const bore of plan.tunnelBores) {
        const interiorBlocked = bore.interior.some((c) => {
          const t = world.tiles[c.y]?.[c.x];
          return Boolean(
            t && (t.structure === 'rail_track' || t.structure === 'rail_bridge' || t.hasRailCrossing)
          );
        });
        if (interiorBlocked) continue;
        const pts = [bore.entry, ...bore.interior, bore.exit];
        const ok = pts.every((c) => {
          const t = world.tiles[c.y]?.[c.x];
          return Boolean(t && t.elevation > 0 && (t.structure === 'road' || host.canPlaceDecreeAt(t, 'road')));
        });
        if (!ok) continue;
        approvedBores.push(bore);
        for (const pt of pts) boreKeySet.add(`${pt.x},${pt.y}`);
      }
    }

    let buildableSections = 0;
    for (const c of plan.coords) {
      const k = `${c.x},${c.y}`;
      if (boreKeySet.has(k)) {
        buildableSections++;
        continue;
      }
      const dir = plan.dirByKey.get(k) ?? 2;
      const pOff = partnerOffsetFor(dir);
      const tA = world.tiles[c.y]?.[c.x];
      const tB = world.tiles[c.y + pOff.y]?.[c.x + pOff.x];
      if (canStampElevatedDeckTile(tA, chosen.id) || canStampElevatedDeckTile(tB, chosen.id)) {
        buildableSections++;
      }
    }

    if (buildableSections === 0) {
      return {
        appliedCount: 0,
        faithSpent: 0,
        sound: 'click',
        reason: 'Elevated Highway blocked (rival territory, protected landmark, deep water, or mountain).',
      };
    }

    if (!world.infiniteMana) {
      const needW = buildableSections * 4;
      const needS = buildableSections * 10;
      const needG = buildableSections * 10;
      if (chosen.wood < needW || chosen.stone < needS || chosen.gold < needG) {
        return {
          appliedCount: 0,
          faithSpent: 0,
          sound: 'click',
          reason: `${chosen.name} needs ${needW}🪵 ${needS}🪨 ${needG}🪙 for corridor.`,
        };
      }
    }

    let laid = 0;
    let builtSections = 0;
    for (const bore of approvedBores) {
      const boreLaid = applyTunnelBoreInWorld(world, bore, 'road', 'highway', chosen.id, plan);
      if (boreLaid > 0) {
        laid += boreLaid;
        builtSections += bore.interior.length + 2;
      }
      const pOff: Coord = bore.axis === 'NS' ? { x: 1, y: 0 } : { x: 0, y: 1 };
      const partnerBore = {
        entry: { x: bore.entry.x + pOff.x, y: bore.entry.y + pOff.y },
        exit: { x: bore.exit.x + pOff.x, y: bore.exit.y + pOff.y },
        interior: bore.interior.map((pt) => ({ x: pt.x + pOff.x, y: pt.y + pOff.y })),
        axis: bore.axis,
      };
      const partnerInteriorBlocked = partnerBore.interior.some((c) => {
        const t = world.tiles[c.y]?.[c.x];
        return Boolean(
          t && (t.structure === 'rail_track' || t.structure === 'rail_bridge' || t.hasRailCrossing)
        );
      });
      const partnerPts = [partnerBore.entry, ...partnerBore.interior, partnerBore.exit];
      const partnerOk =
        !partnerInteriorBlocked &&
        partnerPts.every((c) => {
          const t = world.tiles[c.y]?.[c.x];
          return Boolean(t && t.elevation > 0 && (t.structure === 'road' || host.canPlaceDecreeAt(t, 'road')));
        });
      if (partnerOk) {
        laid += applyTunnelBoreInWorld(world, partnerBore, 'road', 'highway', chosen.id);
      }
    }

    // Shared with the AI bypass planner (highwayBuild.ts) so both build identical decks
    for (const c of plan.coords) {
      const k = `${c.x},${c.y}`;
      if (boreKeySet.has(k)) continue;
      const dir = plan.dirByKey.get(k) ?? 2;
      const secLaid = stampElevatedHighwayPair(world.tiles, c.x, c.y, dir, chosen.id, (x, y) => world.markTileDirty(x, y));
      if (secLaid > 0) {
        laid += secLaid;
        builtSections++;
      }
    }

    if (laid === 0) {
      return {
        appliedCount: 0,
        faithSpent: 0,
        sound: 'click',
        reason: 'Elevated Highway blocked (rival territory, protected landmark, deep water, or mountain).',
      };
    }

    if (!world.infiniteMana && builtSections > 0) {
      chosen.wood = Math.max(0, chosen.wood - builtSections * 4);
      chosen.stone = Math.max(0, chosen.stone - builtSections * 10);
      chosen.gold = Math.max(0, chosen.gold - builtSections * 10);
    }

    // A ramp built before the deck reached it now climbs onto it
    const laneTiles: Coord[] = [];
    for (const c of plan.coords) {
      const p = partnerOffsetFor(plan.dirByKey.get(`${c.x},${c.y}`) ?? 2);
      laneTiles.push(c, { x: c.x + p.x, y: c.y + p.y });
    }
    reaimRampsBeside(world.tiles, laneTiles, (x, y) => world.markTileDirty(x, y));
    recalculateTerritories(world);
    evaluateCitySystems(world);
    return { appliedCount: laid, faithSpent: 0, sound: 'place' };
  }

  // The placement checks (canPlaceDecreeAt, bridge era gate) read the active road style, so run them with the
  // style this corridor is laying.
  const prevStyle = world.activeRoadStyle;
  world.activeRoadStyle = roadStyle;
  try {
    return applyCorridorTilesInWorld(world, host, plan, chosen, approveTunnel, bridgeKind, isRail, roadStyle);
  } finally {
    world.activeRoadStyle = prevStyle;
  }
}

function applyCorridorTilesInWorld(
  world: WorldState,
  host: CorridorApplyHost,
  plan: CorridorDragPlan,
  chosen: Civilization,
  approveTunnel: boolean,
  bridgeKind: BridgeKind,
  isRail: boolean,
  roadStyle: RoadStyle
): ToolApplyOutcome {
  const tool: ToolId = isRail ? 'civ_rail' : 'civ_road';
  const styleDef = ROAD_STYLE_DEFS[roadStyle];
  const fail = (reason: string): ToolApplyOutcome => ({ appliedCount: 0, faithSpent: 0, sound: 'click', reason });

  if (!world.infiniteMana) {
    if (isRail && STRUCTURE_DEFS.rail_track.minEra > chosen.era) {
      return fail(`Rail Track requires ${ERA_DEFS[STRUCTURE_DEFS.rail_track.minEra].name}.`);
    }
    if (!isRail && styleDef.minEra > chosen.era) {
      return fail(`${styleDef.label} requires ${ERA_DEFS[styleDef.minEra].name}.`);
    }
  }
  for (const span of plan.bridgeSpans) {
    const problem = bridgeKindProblem(bridgeKind, span, { era: chosen.era, infiniteMana: world.infiniteMana, isRail });
    if (problem) return fail(`No ${isRail ? 'rail' : 'road'} built: ${problem}`);
  }

  type Action = 'road' | 'rail' | 'crossing' | 'road_over_rail_bridge' | 'restyle_bridge' | 'keep';
  const actions = new Map<string, Action>();
  const makeOverpassKeys = new Set<string>();
  let wood = 0;
  let stone = 0;
  let gold = 0;
  const addCost = (c: { wood: number; stone: number; gold: number }) => {
    wood += c.wood;
    stone += c.stone;
    gold += c.gold;
  };
  const addDefCost = (d: { woodCost: number; stoneCost: number; goldCost: number }) =>
    addCost({ wood: d.woodCost, stone: d.stoneCost, gold: d.goldCost });
  let blocked = 0;
  const underpasses: Tile[] = [];

  // Bridge spans: every deck tile must pass the same check as a plain bridge drag, or the span is left out.
  const deckSt: StructureType = isRail ? 'rail_bridge' : bridgeKind === 'drawbridge' ? 'drawbridge' : 'bridge';
  const spansToBuild: CorridorDragPlan['bridgeSpans'] = [];
  const spanKeys = new Set<string>();
  for (const span of plan.bridgeSpans) {
    for (const c of span.coords) spanKeys.add(`${c.x},${c.y}`);
    const ok = span.coords.every((c) => {
      const t = world.tiles[c.y]?.[c.x];
      if (!t) return false;
      const spanEligible =
        isOpenWaterTile(t) ||
        (isRail &&
          t.elevation >= 1 &&
          t.elevation <= 2 &&
          t.terrain !== 'lava' &&
          (t.structure === 'canal' || t.structure === 'none' || t.structure === 'ruins'));
      return spanEligible && host.canPlaceDecreeAt(t, deckSt);
    });
    if (!ok) {
      blocked += span.coords.length;
      continue;
    }
    spansToBuild.push(span);
    for (const c of span.coords) addCost(corridorTileCost(world.tiles[c.y][c.x], tool, roadStyle, bridgeKind, true));
  }

  // Tunnel bores: only when approved and every tile is buildable; otherwise the tiles fall through to the
  // per-tile pass below (mountain tiles become plain tunnel roads, as on the plain path).
  const boresToBuild: CorridorDragPlan['tunnelBores'] = [];
  const boreKeys = new Set<string>();
  if (plan.tunnelBores.length > 0 && (approveTunnel || world.autoApproveTunnels)) {
    const boreSt: StructureType = isRail ? 'rail_track' : 'road';
    for (const bore of plan.tunnelBores) {
      const interiorBlocked = bore.interior.some((c) => {
        const t = world.tiles[c.y]?.[c.x];
        if (!t) return false;
        return isRail
          ? t.structure === 'road' || t.structure === 'bridge' || Boolean(t.hasRailCrossing)
          : t.structure === 'rail_track' || t.structure === 'rail_bridge' || Boolean(t.hasRailCrossing);
      });
      if (interiorBlocked) continue;
      const pts = [bore.entry, ...bore.interior, bore.exit];
      const ok = pts.every((c) => {
        const t = world.tiles[c.y]?.[c.x];
        return Boolean(t && t.elevation > 0 && (t.structure === boreSt || host.canPlaceDecreeAt(t, boreSt)));
      });
      if (!ok) continue;
      boresToBuild.push(bore);
      for (const c of pts) {
        boreKeys.add(`${c.x},${c.y}`);
        const t = world.tiles[c.y][c.x];
        if (t.structure === 'none' || t.structure === 'ruins') addCost(corridorTileCost(t, tool, roadStyle, bridgeKind));
      }
    }
  }

  for (let i = 0; i < plan.coords.length; i++) {
    const c = plan.coords[i];
    const k = `${c.x},${c.y}`;
    if (spanKeys.has(k) || boreKeys.has(k)) continue;
    const t = world.tiles[c.y]?.[c.x];
    if (!t) continue;
    if (t.elevation === 0) {
      // Water that is not a planned span: keep same-style decks or restyle existing bridges in place
      if (isRail) {
        if (t.structure === 'rail_bridge' || (t.structure === 'bridge' && t.hasRailCrossing)) actions.set(k, 'keep');
        else if (t.structure === 'bridge' && host.canPlaceDecreeAt(t, 'rail_bridge')) {
          actions.set(k, 'crossing');
          addDefCost(STRUCTURE_DEFS.rail_bridge);
        } else if (!isOpenWaterTile(t) || isBridgeStructure(t.structure)) blocked++;
      } else if (t.structure === 'bridge' || t.structure === 'drawbridge') {
        if (t.structure === 'bridge' && getEffectiveRoadStyle(t) !== roadStyle && host.canPlaceDecreeAt(t, 'bridge')) {
          actions.set(k, 'restyle_bridge');
          addCost(corridorTileCost(t, tool, roadStyle, t.bridgeKind ?? bridgeKind));
        } else {
          actions.set(k, 'keep');
        }
      } else if (t.structure === 'rail_bridge' && host.canPlaceDecreeAt(t, 'bridge')) {
        actions.set(k, 'road_over_rail_bridge');
        addCost(corridorTileCost(t, tool, roadStyle, t.bridgeKind ?? bridgeKind));
      } else if (!isOpenWaterTile(t) || isBridgeStructure(t.structure)) {
        blocked++;
      }
      continue;
    }
    if (isRail) {
      if (t.structure === 'rail_track' || (t.structure === 'road' && t.hasRailCrossing)) {
        actions.set(k, 'keep');
      } else if (t.structure === 'road' && host.canPlaceDecreeAt(t, 'rail_track')) {
        actions.set(k, 'crossing');
        addDefCost(STRUCTURE_DEFS.rail_track);
      } else if (host.canPlaceDecreeAt(t, 'rail_track')) {
        actions.set(k, 'rail');
        addCost(corridorTileCost(t, tool, roadStyle, bridgeKind));
      } else blocked++;
      continue;
    }
    if (host.passesUnderExpressway(t, roadStyle, plan.coords[i - 1], plan.coords[i + 1])) {
      if (!t.hasOverpass) {
        underpasses.push(t);
        addCost(corridorTileCost(t, tool, roadStyle, bridgeKind));
      }
      actions.set(k, 'keep');
    } else if (t.structure === 'road' && getEffectiveRoadStyle(t) === roadStyle) {
      actions.set(k, 'keep');
    } else if (host.resolveDecreeStructure('civ_road', t) === 'road' && host.canPlaceDecreeAt(t, 'road')) {
      actions.set(k, 'road');
      addCost(corridorTileCost(t, tool, roadStyle, bridgeKind));
      // An expressway crossing a perpendicular street or rail line is an overpass, priced as on a plain drag
      if (corridorMakesOverpass(world.tiles, t, roadStyle, plan.coords[i - 1], plan.coords[i + 1])) {
        makeOverpassKeys.add(k);
        addCost({ wood: 0, stone: 3, gold: 2 });
      }
    } else blocked++;
  }

  let buildCount = boreKeys.size;
  for (const sp of spansToBuild) buildCount += sp.coords.length;
  for (const a of actions.values()) if (a !== 'keep') buildCount++;
  if (buildCount === 0 && underpasses.length === 0) {
    return fail(
      blocked > 0
        ? `Nothing built: ${blocked} tile${blocked === 1 ? ' is' : 's are'} blocked (other civs' land, protected buildings or impassable ground).`
        : 'Nothing new to build along this drag.'
    );
  }
  if (!world.infiniteMana) {
    if (chosen.wood < wood || chosen.stone < stone || chosen.gold < gold) {
      return fail(`${chosen.name} needs ${wood}🪵 ${stone}🪨 ${gold}🪙 for corridor.`);
    }
    chosen.wood -= wood;
    chosen.stone -= stone;
    chosen.gold -= gold;
  }

  let applied = 0;
  let overwroteBuildingOrPad = false;
  let lostLargerTerrRadius = false;
  const touchedCoords: Coord[] = [];
  for (const t of underpasses) {
    t.hasOverpass = true;
    world.markTileDirty(t.x, t.y, true, 'road');
    touchedCoords.push({ x: t.x, y: t.y });
    applied++;
  }
  const newlyPlacedAnchorKeys = new Set<number>();
  const notePreTile = (pre: Tile | undefined, newRad = 1): void => {
    if (!pre) return;
    const st = pre.structure;
    if (
      st !== 'none' &&
      st !== 'ruins' &&
      st !== 'road' &&
      st !== 'rail_track' &&
      st !== 'bridge' &&
      st !== 'rail_bridge'
    ) {
      overwroteBuildingOrPad = true;
    }
    const oldRad =
      st !== 'none' && st !== 'ruins'
        ? STRUCTURE_DEFS[st].territoryRadius
        : pre.zone !== 'none'
          ? 2
          : 0;
    if (oldRad > newRad) lostLargerTerrRadius = true;
  };

  for (const span of spansToBuild) {
    const canalKeys = new Set<string>();
    const spanRad = bridgeKind === 'drawbridge' ? 2 : 1;
    for (const c of span.coords) {
      const pre = world.tiles[c.y]?.[c.x];
      notePreTile(pre, spanRad);
      if (pre && (pre.structure === 'canal' || Boolean(pre.underCanal)) && pre.elevation >= 1) {
        canalKeys.add(`${c.x},${c.y}`);
      }
      if (pre && (pre.structure === 'none' || pre.structure === 'ruins')) {
        newlyPlacedAnchorKeys.add(c.y * MAP_SIZE + c.x);
      }
      touchedCoords.push({ x: c.x, y: c.y });
      const { preservedElevatedDeck } = host.clearCellForOverwrite(c.x, c.y);
      if (preservedElevatedDeck) {
        const stTile = world.tiles[c.y]?.[c.x];
        if (stTile && !stTile.elevatedDeck) stTile.elevatedDeck = preservedElevatedDeck;
      }
    }
    applied += applyBridgeChoiceInWorld(world, span, bridgeKind, chosen.id, isRail, plan, canalKeys);
  }
  for (const bore of boresToBuild) {
    for (const pt of [bore.entry, ...bore.interior, bore.exit]) {
      const pre = world.tiles[pt.y]?.[pt.x];
      notePreTile(pre, 1);
      if (pre && (pre.structure === 'none' || pre.structure === 'ruins')) {
        newlyPlacedAnchorKeys.add(pt.y * MAP_SIZE + pt.x);
      }
      touchedCoords.push({ x: pt.x, y: pt.y });
    }
    applied += applyTunnelBoreInWorld(world, bore, isRail ? 'rail' : 'road', roadStyle, chosen.id, plan);
  }

  for (const c of plan.coords) {
    const k = `${c.x},${c.y}`;
    const action = actions.get(k);
    if (!action) continue;
    const t = world.tiles[c.y][c.x];
    const diagBits = plan.diagEdgesByKey.get(k) ?? 0;
    const dir = plan.dirByKey.get(k) ?? 2;
    const curveGeom = plan.curveGeomByKey?.get(k);
    if (action === 'keep') {
      if (
        diagBits &&
        ((t.elevation > 0 && (t.structure === 'road' || t.structure === 'rail_track')) || t.structure === 'rail_bridge')
      ) {
        t.diagEdges = (t.diagEdges ?? 0) | diagBits;
        world.markTileDirty(t.x, t.y, true, isRail ? 'rail' : 'road');
        touchedCoords.push({ x: t.x, y: t.y });
      }
      continue;
    }
    const prevSt = t.structure;
    const prevTerrain = t.terrain;
    const prevElev = t.elevation;
    const prevWater = prevTerrain === 'water' || prevTerrain === 'deep_water';
    notePreTile(t, 1);
    if (prevSt === 'none' || prevSt === 'ruins') {
      newlyPlacedAnchorKeys.add(t.y * MAP_SIZE + t.x);
    }
    touchedCoords.push({ x: t.x, y: t.y });

    t.ownerCivId = chosen.id;
    if (action === 'crossing') {
      t.hasRailCrossing = true;
      if (t.structure === 'road') {
        t.hasOverpass = true;
        if (getEffectiveRoadStyle(t) !== 'highway') {
          t.bridgeKind = BRIDGE_KIND_DEFS[bridgeKind]?.allowRail ? bridgeKind : 'steel_truss';
        }
      }
      if (diagBits) t.diagEdges = (t.diagEdges ?? 0) | diagBits;
      if (curveGeom) t.railCurveGeom = cloneCurveTileGeom(curveGeom);
    } else if (action === 'road_over_rail_bridge') {
      const prevRailCg = getRailCurveGeom(t);
      t.structure = 'bridge';
      t.hasRailCrossing = true;
      t.roadStyle = roadStyle;
      t.bridgeKind =
        (t.bridgeKind && BRIDGE_KIND_DEFS[t.bridgeKind]?.allowRoad ? t.bridgeKind : undefined) ??
        host.resolveDefaultBridgeKind(roadStyle, chosen.era, t.terrain === 'deep_water', bridgeKind);
      t.bridgeGroupId = t.bridgeGroupId ?? world.nextId();
      t.roadDir = dir;
      if (diagBits) t.diagEdges = (t.diagEdges ?? 0) | diagBits;
      t.railCurveGeom = prevRailCg ? cloneCurveTileGeom(prevRailCg) : undefined;
      t.curveGeom = curveGeom ? cloneCurveTileGeom(curveGeom) : undefined;
      t.roadCondition = 100;
    } else if (action === 'restyle_bridge') {
      t.roadStyle = roadStyle;
      t.roadCondition = 100;
      t.level = Math.max(styleDef.defaultLevel, t.level) as 1 | 2 | 3 | 4;
      t.maxHp = STRUCTURE_DEFS.bridge.maxHp * t.level;
      t.hp = t.maxHp;
      if (diagBits) t.diagEdges = (t.diagEdges ?? 0) | diagBits;
    } else {
      const prevLevel = t.structure === 'road' ? t.level : 0;
      const keptTube =
        (action === 'road' && t.tunnelTube?.kind === 'road') ||
        (action === 'rail' && t.tunnelTube?.kind === 'rail')
          ? t.tunnelTube
          : undefined;
      const wasRail = t.structure === 'rail_track' || t.structure === 'rail_bridge' || Boolean(t.hasRailCrossing);
      const prevRailCurveGeom = wasRail ? getRailCurveGeom(t) : undefined;
      const prevCurveGeom = t.structure === 'road' && t.curveGeom ? cloneCurveTileGeom(t.curveGeom) : undefined;
      const prevDiagEdges = t.structure === 'road' || wasRail ? t.diagEdges : undefined;
      const makeOverpass = action === 'road' && !keptTube && makeOverpassKeys.has(k);
      const { preservedPipe, preservedSubwayStation, preservedElevatedDeck } = host.clearCellForOverwrite(t.x, t.y);
      if (t.terrain === 'forest') t.terrain = 'grass';
      // Mountain tiles outside an approved bore are surface mountain roads. Only a bore (two portals, tunnelTube)
      // is a tunnel: a lone isTunnel tile has no mouth and the renderer draws nothing for it.
      const isMountain = t.elevation >= 3;
      const isRailDeckAbove =
        preservedElevatedDeck?.kind === 'el_rail' || preservedElevatedDeck?.kind === 'hsr';
      // A viaduct climbs over hills of any height, so it also survives a mountain road relaid beneath it
      if (
        preservedElevatedDeck &&
        !t.elevatedDeck &&
        (!isMountain || isRailDeckAbove) &&
        (isRailDeckAbove || !keptTube)
      ) {
        t.elevatedDeck = preservedElevatedDeck;
      }
      t.waterPipe = preservedPipe || undefined;
      t.zone = 'none';
      t.zoneDensity = 1;
      t.structureEra = chosen.era;
      t.roadDir = dir;
      t.diagEdges = ((prevDiagEdges ?? 0) | diagBits) || undefined;
      t.curveGeom = curveGeom ? cloneCurveTileGeom(curveGeom) : prevCurveGeom;
      t.resourceNode = 'none';
      t.resourceAmount = 0;
      t.buildProgress = 100;
      t.tunnelTube = keptTube
        ? { ...keptTube, ...(action === 'road' ? { roadStyle } : {}) }
        : undefined;
      t.isTunnel = keptTube ? true : undefined;
      if (action === 'rail') {
        t.structure = 'rail_track';
        t.level = 1;
        t.maxHp = STRUCTURE_DEFS.rail_track.maxHp;
      } else {
        t.structure = 'road';
        t.roadStyle = roadStyle;
        t.roadCondition = 100;
        t.hasRailCrossing = wasRail || undefined;
        t.railCurveGeom = prevRailCurveGeom ? cloneCurveTileGeom(prevRailCurveGeom) : undefined;
        t.hasOverpass = makeOverpass || undefined;
        if (!keptTube) {
          t.hasSubwayStation = preservedSubwayStation;
          if (preservedSubwayStation) t.subwayTunnel = true;
        }
        t.level = Math.max(styleDef.defaultLevel, prevLevel) as 1 | 2 | 3 | 4;
        t.maxHp = STRUCTURE_DEFS.road.maxHp * t.level;
      }
      t.hp = t.maxHp;
      if (isMountain) {
        maybeDiscoverTunnelArtifact(world, chosen, t, 'mountain_tunnel');
      }
    }
    const isWaterNow = t.terrain === 'water' || t.terrain === 'deep_water';
    const roadOrRailPrev =
      prevTerrain !== 'forest' &&
      (prevSt === 'none' ||
        prevSt === 'road' ||
        prevSt === 'rail_track' ||
        prevSt === 'bridge' ||
        prevSt === 'rail_bridge') &&
      t.elevation === prevElev &&
      isWaterNow === prevWater;
    const dirtyKind: DirtyTileKind =
      roadOrRailPrev && boresToBuild.length === 0 ? (isRail ? 'rail' : 'road') : 'full';
    world.markTileDirty(t.x, t.y, true, dirtyKind);
    applied++;
  }

  if (applied > 0) {
    const rTerr = bridgeKind === 'drawbridge' && spansToBuild.length > 0 ? 2 : 1;
    if (roadStyle !== 'highway' && !overwroteBuildingOrPad) {
      if (!host.canSkipTerritoryRecalc(touchedCoords, chosen.id, rTerr, lostLargerTerrRadius)) {
        recalculateTerritories(world);
      }
      syncElRailRamps(world as ElRailRampSyncSource);
      propagateRoadConnectedIncremental(world, touchedCoords, newlyPlacedAnchorKeys);
      world.pendingCitySystemsSync = true;
    } else {
      recalculateTerritories(world);
      evaluateCitySystems(world);
      world.recalculatePopAndCap();
      world.pendingCitySystemsSync = false;
    }
  }
  const outcome: ToolApplyOutcome = { appliedCount: applied, faithSpent: 0, sound: applied > 0 ? 'place' : 'click' };
  if (blocked > 0) {
    outcome.reason = `Skipped ${blocked} tile${blocked === 1 ? '' : 's'} (other civs' land, protected buildings or impassable ground).`;
  }
  return outcome;
}

export function applyElRailInWorld(
  world: WorldState,
  host: CorridorApplyHost,
  coords: Coord[],
  chosen: Civilization
): ToolApplyOutcome {
  const fail = (reason: string): ToolApplyOutcome => ({ appliedCount: 0, faithSpent: 0, sound: 'click', reason });
  const minEra = getToolMinEra('civ_el_rail');
  if (!world.infiniteMana && chosen.era < minEra) {
    return fail(`Elevated Rail requires ${ERA_DEFS[minEra].name} or later.`);
  }
  const plan = planElRailDrag(world.tiles, coords, chosen.id);
  if (plan.blocked) {
    const { x, y, reason } = plan.blocked;
    return fail(`No Elevated Rail built: ${reason} at (${x}, ${y}).`);
  }
  if (plan.build.length === 0) {
    return fail(
      plan.stops > 0 ? 'Nothing to build: drag Elevated Rail beyond the station.' : 'Elevated Rail is already built here.'
    );
  }
  if (!world.infiniteMana) {
    const { wood, stone, gold } = plan.cost;
    if (chosen.wood < wood || chosen.stone < stone || chosen.gold < gold) {
      const n = plan.build.length;
      return fail(
        `${chosen.name} needs ${wood}🪵 ${stone}🪨 ${gold}🪙 for ${n} tile${n === 1 ? '' : 's'} of Elevated Rail.`
      );
    }
    chosen.wood -= wood;
    chosen.stone -= stone;
    chosen.gold -= gold;
  }
  let clearedBuilding = false;
  for (const i of plan.build) {
    const c = coords[i];
    const t = world.tiles[c.y][c.x];
    if (t.structure !== 'none' && !EL_RAIL_PASSES_OVER.has(t.structure)) {
      const { preservedPipe, preservedSubway } = host.clearCellForOverwrite(t.x, t.y, chosen);
      t.waterPipe = preservedPipe || undefined;
      t.subwayTunnel = preservedSubway || undefined;
      clearedBuilding = true;
    }
    const next = coords[i + 1];
    const prev = coords[i - 1];
    const dir = next
      ? stepToCardinalDir8(next.x - c.x, next.y - c.y)
      : prev
        ? stepToCardinalDir8(c.x - prev.x, c.y - prev.y)
        : 2;
    t.elevatedDeck = { kind: 'el_rail', roadDir: dir };
    if (t.structure === 'none') {
      // Nothing may grow up through the viaduct: the lot underneath loses its zoning and any trees.
      t.zone = 'none';
      t.zoneDensity = 1;
      if (t.terrain === 'forest') {
        t.terrain = 'grass';
        t.resourceNode = 'none';
        t.resourceAmount = 0;
      }
    }
    if (t.ownerCivId === null && t.elevation > 0) t.ownerCivId = chosen.id;
    world.markTileDirty(t.x, t.y);
  }
  recalculateTerritories(world);
  evaluateCitySystems(world);
  if (clearedBuilding) world.recalculatePopAndCap();
  const outcome: ToolApplyOutcome = { appliedCount: plan.build.length, faithSpent: 0, sound: 'place' };
  const notes: string[] = [];
  const raised = [coords[0], coords[coords.length - 1]].find((c) => isElRailRaisedEnd(world.tiles, c.x, c.y));
  if (raised) {
    notes.push(
      `The end at (${raised.x}, ${raised.y}) stays raised: to bring it down, run it on to open ground (3+ tiles) or straight onto Rail Track.`
    );
  }
  const cut = plan.build.map((i) => coords[i]).find((c) => isBranchUnderElRail(world.tiles, c.x, c.y));
  if (cut) {
    notes.push(
      `The branch line at (${cut.x}, ${cut.y}) now meets only the track under the viaduct: to let its trains up, build a station on the branch right beside the viaduct.`
    );
  }
  if (notes.length > 0) outcome.reason = ['Elevated Rail built.', ...notes].join(' ');
  return outcome;
}

export function applyHsrInWorld(
  world: WorldState,
  host: CorridorApplyHost,
  coords: Coord[],
  chosen: Civilization,
  corridorPlan?: CorridorDragPlan
): ToolApplyOutcome {
  const fail = (reason: string): ToolApplyOutcome => ({ appliedCount: 0, faithSpent: 0, sound: 'click', reason });
  const minEra = getToolMinEra('civ_hsr');
  if (!world.infiniteMana && chosen.era < minEra) {
    return fail(`Bullet Rail requires ${ERA_DEFS[minEra].name} or later.`);
  }
  const plan = planHsrDrag(world.tiles, coords, chosen.id);
  if (plan.blocked) {
    return fail(`No Bullet Rail built: ${plan.blocked.reason} at (${plan.blocked.x}, ${plan.blocked.y}).`);
  }
  if (plan.build.length === 0 && plan.existing.length === 0) {
    return fail(plan.stops > 0 ? 'Drag Bullet Rail beyond the station.' : 'Bullet Rail viaduct is already built here.');
  }
  if (plan.build.length > 0 && !world.infiniteMana) {
    const { wood, stone, gold } = plan.cost;
    if (chosen.wood < wood || chosen.stone < stone || chosen.gold < gold) {
      return fail(`${chosen.name} needs ${wood}🪵 ${stone}🪨 ${gold}🪙 for ${plan.build.length} Bullet Rail spans.`);
    }
    chosen.wood -= wood;
    chosen.stone -= stone;
    chosen.gold -= gold;
  }
  let hsrCleared = false;
  for (const i of plan.build) {
    const c = coords[i];
    const t = world.tiles[c.y][c.x];
    if (t.structure !== 'none' && !EL_RAIL_PASSES_OVER.has(t.structure)) {
      const { preservedPipe, preservedSubway } = host.clearCellForOverwrite(t.x, t.y, chosen);
      t.waterPipe = preservedPipe || undefined;
      t.subwayTunnel = preservedSubway || undefined;
      hsrCleared = true;
    }
    const k = `${c.x},${c.y}`;
    const next = coords[i + 1];
    const prev = coords[i - 1];
    const fallbackDir = next
      ? stepToCardinalDir8(next.x - c.x, next.y - c.y)
      : prev
        ? stepToCardinalDir8(c.x - prev.x, c.y - prev.y)
        : 2;
    stampHsrDeckTile(t, chosen.id, {
      roadDir: corridorPlan?.dirByKey.get(k) ?? fallbackDir,
      curveGeom: corridorPlan?.curveGeomByKey?.get(k),
      diagEdges: corridorPlan?.diagEdgesByKey.get(k),
    });
    world.markTileDirty(t.x, t.y);
  }
  let updatedExisting = 0;
  for (const i of plan.existing) {
    const c = coords[i];
    const t = world.tiles[c.y][c.x];
    const k = `${c.x},${c.y}`;
    const cg = corridorPlan?.curveGeomByKey?.get(k);
    const de = corridorPlan?.diagEdgesByKey.get(k);
    if (cg || de) {
      stampHsrDeckTile(t, chosen.id, {
        roadDir: corridorPlan?.dirByKey.get(k),
        curveGeom: cg,
        diagEdges: de,
        preserveExistingCurveGeom: true,
      });
      world.markTileDirty(t.x, t.y);
      updatedExisting++;
    }
  }
  const changed = plan.build.length + updatedExisting;
  if (changed === 0) return fail('Bullet Rail viaduct is already built here.');
  recalculateTerritories(world);
  evaluateCitySystems(world);
  if (hsrCleared) world.recalculatePopAndCap();
  return { appliedCount: changed, faithSpent: 0, sound: 'place' };
}

export function applyAerialLineInWorld(
  world: WorldState,
  host: CorridorApplyHost,
  tool: 'civ_gondola_line' | 'civ_cable_car_line' | 'civ_funicular_line',
  coords: Coord[],
  chosen: Civilization
): ToolApplyOutcome {
  const fail = (reason: string): ToolApplyOutcome => ({ appliedCount: 0, faithSpent: 0, sound: 'click', reason });
  const minEra = getToolMinEra(tool);
  if (!world.infiniteMana && chosen.era < minEra) {
    return fail(`Requires ${ERA_DEFS[minEra].name} or later.`);
  }
  if (coords.length < 2) return fail('Drag from valley to summit to string an aerial line.');
  const kind: AerialLineKind =
    tool === 'civ_cable_car_line' ? 'cable_car' : tool === 'civ_funicular_line' ? 'funicular' : 'gondola';
  const start = coords[0];
  const end = coords[coords.length - 1];
  const plan = validateAerialLineDrag(world.tiles, chosen.id, kind, start, end, world.aerialLines);
  if (!plan.valid) return fail(plan.reason ?? 'Invalid aerial line.');

  if (!world.infiniteMana) {
    const { wood, stone, gold } = plan.cost;
    if (chosen.wood < wood || chosen.stone < stone || chosen.gold < gold) {
      return fail(`${chosen.name} needs ${wood}🪵 ${stone}🪨 ${gold}🪙 for this aerial line.`);
    }
    chosen.wood -= wood;
    chosen.stone -= stone;
    chosen.gold -= gold;
  }

  const stationSt = kind === 'funicular' ? 'funicular_station' : 'gondola_station';
  const axisRot: 0 | 1 = Math.abs(plan.to.x - plan.from.x) >= Math.abs(plan.to.y - plan.from.y) ? 1 : 0;
  const builtYear = Number.isFinite(world.paceYear) ? world.paceYear : 1;
  const tA = world.tiles[plan.from.y][plan.from.x];
  const tB = world.tiles[plan.to.y][plan.to.x];
  let clearedEndpoint = false;
  if (plan.placeStartStation) {
    if (tA.structure !== 'none') {
      const { preservedPipe, preservedSubway } = host.clearCellForOverwrite(plan.from.x, plan.from.y, chosen);
      tA.waterPipe = preservedPipe || undefined;
      tA.subwayTunnel = preservedSubway || undefined;
      clearedEndpoint = true;
    }
    stampAerialStationTile(tA, chosen.id, chosen.era, stationSt, 100, builtYear);
    tA.buildingRot = axisRot;
  }
  if (plan.placeEndStation) {
    if (tB.structure !== 'none') {
      const { preservedPipe, preservedSubway } = host.clearCellForOverwrite(plan.to.x, plan.to.y, chosen);
      tB.waterPipe = preservedPipe || undefined;
      tB.subwayTunnel = preservedSubway || undefined;
      clearedEndpoint = true;
    }
    stampAerialStationTile(tB, chosen.id, chosen.era, stationSt, 100, builtYear);
    tB.buildingRot = axisRot;
  }
  world.markTileDirty(plan.from.x, plan.from.y);
  world.markTileDirty(plan.to.x, plan.to.y);

  const pal = AERIAL_COLORS[kind];
  const idx = world.aerialLines.filter((l) => l.ownerCivId === chosen.id && l.kind === kind).length;
  const prefix = kind === 'funicular' ? 'Funicular' : kind === 'cable_car' ? 'Alpine Cable Car' : 'Gondola';
  world.aerialLines.push({
    id: `aerial-${kind}-${chosen.id}-${world.nextId()}`,
    ownerCivId: chosen.id,
    kind,
    name: `${prefix} ${idx + 1}`,
    color: pal[idx % pal.length],
    from: { ...plan.from },
    to: { ...plan.to },
    pylons: plan.pylons.map((p) => ({ ...p })),
    cabins: kind === 'gondola' ? Math.min(10, Math.max(4, Math.round(plan.spanTiles * 0.45))) : 2,
    fareTier: 'standard',
    capacityLevel: 1,
  });
  world.aerialLinesVersion++;
  recalculateTerritories(world);
  evaluateCitySystems(world);
  if (clearedEndpoint) world.recalculatePopAndCap();
  world.addChronicle(
    `${chosen.name} opened ${prefix} ${idx + 1} (${plan.spanTiles} tiles).`,
    'good',
    plan.from
  );
  return { appliedCount: plan.spanTiles, faithSpent: 0, sound: 'place' };
}

export function applyExplicitTunnelInWorld(
  world: WorldState,
  host: CorridorApplyHost,
  tool: 'civ_road_tunnel' | 'civ_rail_tunnel',
  coords: Coord[],
  chosen: Civilization
): ToolApplyOutcome {
  const fail = (reason: string): ToolApplyOutcome => ({ appliedCount: 0, faithSpent: 0, sound: 'click', reason });
  const minEra = getToolMinEra(tool);
  if (!world.infiniteMana && chosen.era < minEra) {
    return fail(`Requires ${ERA_DEFS[minEra].name} or later.`);
  }
  if (coords.length < 3) return fail('Drag at least 3 tiles to bore a tunnel.');
  const kind = tool === 'civ_rail_tunnel' ? 'rail' : 'road';
  const plan = planExplicitTunnelBore(world.tiles, chosen.id, kind, coords[0], coords[coords.length - 1]);
  if (!plan.valid) return fail(plan.reason ?? 'Cannot bore tunnel here.');

  if (!world.infiniteMana) {
    const { wood, stone, gold } = plan.cost;
    if (chosen.wood < wood || chosen.stone < stone || chosen.gold < gold) {
      return fail(`${chosen.name} needs ${wood}🪵 ${stone}🪨 ${gold}🪙 to bore this tunnel.`);
    }
    chosen.wood -= wood;
    chosen.stone -= stone;
    chosen.gold -= gold;
  }

  const groupId = world.nextId();
  const allPts = [plan.entry, ...plan.interior, plan.exit];
  const dir = stepToCardinalDir8(plan.exit.x - plan.entry.x, plan.exit.y - plan.entry.y);
  const entryPortalDir = (((dir + 4) % 8) as 0 | 2 | 4 | 6);
  const exitPortalDir = (dir as 0 | 2 | 4 | 6);

  let clearedPortal = false;
  for (let i = 0; i < allPts.length; i++) {
    const c = allPts[i];
    const t = world.tiles[c.y][c.x];
    const isPortal = i === 0 || i === allPts.length - 1;
    const portalDir = i === 0 ? entryPortalDir : i === allPts.length - 1 ? exitPortalDir : undefined;
    const matchesPortalKind = kind === 'rail' ? t.structure === 'rail_track' : t.structure === 'road';
    if (isPortal && !matchesPortalKind && t.structure !== 'none' && t.structure !== 'ruins') {
      const { preservedPipe, preservedSubway } = host.clearCellForOverwrite(t.x, t.y, chosen);
      t.waterPipe = preservedPipe || undefined;
      t.subwayTunnel = preservedSubway || undefined;
      clearedPortal = true;
    }
    t.tunnelTube = {
      groupId,
      kind,
      axis: plan.axis,
      boreKind: plan.boreKind,
      roadStyle: kind === 'road' ? 'street' : undefined,
      roadDir: dir,
      ownerCivId: chosen.id,
      isPortal,
      portalDir,
    };
    t.isTunnel = true;
    if (t.terrain === 'forest') t.terrain = 'grass';
    t.zone = 'none';
    t.zoneDensity = 1;
    t.hasEncampment = undefined;
    t.resourceNode = 'none';
    t.resourceAmount = 0;
    if (t.ownerCivId === null && t.elevation > 0) t.ownerCivId = chosen.id;
    if (isPortal && (t.structure === 'none' || t.structure === 'ruins')) {
      destroyUnexploredRuin(world, chosen, t);
      if (kind === 'rail') {
        t.structure = 'rail_track';
        t.roadStyle = undefined;
        t.level = 1;
        t.maxHp = STRUCTURE_DEFS.rail_track.maxHp;
      } else {
        t.structure = 'road';
        t.roadStyle = 'street';
        t.level = 2;
        t.maxHp = STRUCTURE_DEFS.road.maxHp * 2;
        t.roadDir = dir;
      }
      t.hp = t.maxHp;
      t.buildProgress = 100;
    }
    world.markTileDirty(t.x, t.y);
  }

  recalculateTerritories(world);
  evaluateCitySystems(world);
  if (clearedPortal) world.recalculatePopAndCap();
  return { appliedCount: allPts.length, faithSpent: 0, sound: 'place' };
}

export function applySunkenHighwayInWorld(
  world: WorldState,
  host: CorridorApplyHost,
  coords: Coord[],
  chosen: Civilization
): ToolApplyOutcome {
  const fail = (reason: string): ToolApplyOutcome => ({ appliedCount: 0, faithSpent: 0, sound: 'click', reason });
  const minEra = getToolMinEra('civ_sunken_highway');
  if (!world.infiniteMana && chosen.era < minEra) {
    return fail(`Sunken Expressway requires ${ERA_DEFS[minEra].name} or later.`);
  }
  const plan = planSunkenHighwayDrag(world.tiles, chosen.id, coords);
  if (!plan.valid) return fail(plan.reason ?? 'Cannot build sunken expressway here.');
  if (!world.infiniteMana) {
    const { wood, stone, gold } = plan.cost;
    if (chosen.wood < wood || chosen.stone < stone || chosen.gold < gold) {
      return fail(`${chosen.name} needs ${wood}🪵 ${stone}🪨 ${gold}🪙 for Sunken Expressway.`);
    }
    chosen.wood -= wood;
    chosen.stone -= stone;
    chosen.gold -= gold;
  }
  const builtYear = Number.isFinite(world.paceYear) ? world.paceYear : 1;
  let built = 0;
  let clearedSunken = false;
  for (const item of plan.tiles) {
    const t = world.tiles[item.coord.y][item.coord.x];
    if (t.structure !== 'none') {
      const { preservedPipe, preservedSubway } = host.clearCellForOverwrite(t.x, t.y, chosen);
      t.waterPipe = preservedPipe || undefined;
      t.subwayTunnel = preservedSubway || undefined;
      clearedSunken = true;
    }
    if (t.terrain === 'forest') t.terrain = 'grass';
    t.ownerCivId = chosen.id;
    t.structure = 'road';
    t.roadStyle = 'highway';
    t.sunkenHighway = true;
    t.roadDir = item.roadDir;
    t.level = 3;
    t.maxHp = STRUCTURE_DEFS.road.maxHp * 3;
    t.hp = t.maxHp;
    t.buildProgress = 100;
    t.builtYear = builtYear;
    t.roadCondition = 100;
    t.zone = 'none';
    t.zoneDensity = 1;
    world.markTileDirty(t.x, t.y);
    built++;
  }
  recalculateTerritories(world);
  evaluateCitySystems(world);
  if (clearedSunken) world.recalculatePopAndCap();
  return { appliedCount: built, faithSpent: 0, sound: 'place' };
}

export function applyParkCapInWorld(
  world: WorldState,
  coords: Coord[],
  chosen: Civilization
): ToolApplyOutcome {
  const fail = (reason: string): ToolApplyOutcome => ({ appliedCount: 0, faithSpent: 0, sound: 'click', reason });
  const minEra = getToolMinEra('civ_park_cap');
  if (!world.infiniteMana && chosen.era < minEra) {
    return fail(`Big Dig Park Cap requires ${ERA_DEFS[minEra].name} or later.`);
  }
  const targets: Array<{ t: Tile; needsExcavate: boolean }> = [];
  for (const c of coords) {
    const t = world.tiles[c.y]?.[c.x];
    if (!t) continue;
    const check = canApplyParkCap(t, chosen.id, world.activeParkCapStyle);
    if (check.ok) targets.push({ t, needsExcavate: check.needsExcavate });
  }
  if (targets.length === 0) {
    return fail('Snap Park Caps onto sunken or surface expressway highway tiles.');
  }
  const capDef = TOOL_DEFS.civ_park_cap;
  const sunkenDef = TOOL_DEFS.civ_sunken_highway;
  const excCount = targets.filter((x) => x.needsExcavate).length;
  const wNeed = targets.length * capDef.woodCost + excCount * sunkenDef.woodCost;
  const sNeed = targets.length * capDef.stoneCost + excCount * sunkenDef.stoneCost;
  const gNeed = targets.length * capDef.goldCost + excCount * sunkenDef.goldCost;
  if (!world.infiniteMana && (chosen.wood < wNeed || chosen.stone < sNeed || chosen.gold < gNeed)) {
    return fail(`${chosen.name} needs ${wNeed}🪵 ${sNeed}🪨 ${gNeed}🪙 for Big Dig Park Cap.`);
  }
  if (!world.infiniteMana) {
    chosen.wood -= wNeed;
    chosen.stone -= sNeed;
    chosen.gold -= gNeed;
  }
  for (const { t, needsExcavate } of targets) {
    if (needsExcavate) t.sunkenHighway = true;
    t.parkCapStyle = world.activeParkCapStyle;
    world.markTileDirty(t.x, t.y);
  }
  evaluateCitySystems(world);
  return { appliedCount: targets.length, faithSpent: 0, sound: 'place' };
}

export function applyBikeLaneInWorld(
  world: WorldState,
  coords: Coord[],
  chosen: Civilization
): ToolApplyOutcome {
  const fail = (reason: string): ToolApplyOutcome => ({ appliedCount: 0, faithSpent: 0, sound: 'click', reason });
  const minEra = getToolMinEra('civ_bike_lane');
  if (!world.infiniteMana && chosen.era < minEra) {
    return fail(`Protected Bike Lanes require ${ERA_DEFS[minEra].name} or later.`);
  }
  const targets: Array<{ t: Tile; action: 'paint' | 'new_greenway' }> = [];
  for (const c of coords) {
    const t = world.tiles[c.y]?.[c.x];
    if (!t) continue;
    const res = canPaintBikeLane(t, chosen.id);
    if (res.action === 'paint' || res.action === 'new_greenway') {
      targets.push({ t, action: res.action });
    }
  }
  if (targets.length === 0) {
    return fail('Drag over existing streets, bridges, canals, quays, or open ground to paint Bike Lanes.');
  }
  const def = TOOL_DEFS.civ_bike_lane;
  const wNeed = targets.length * def.woodCost;
  const gNeed = targets.length * def.goldCost;
  if (!world.infiniteMana && (chosen.wood < wNeed || chosen.gold < gNeed)) {
    return fail(`${chosen.name} needs ${wNeed}🪵 ${gNeed}🪙 for ${targets.length} Bike Lane tiles.`);
  }
  if (!world.infiniteMana) {
    chosen.wood -= wNeed;
    chosen.gold -= gNeed;
  }
  for (const { t, action } of targets) {
    if (action === 'new_greenway') {
      destroyUnexploredRuin(world, chosen, t);
      if (t.terrain === 'forest') t.terrain = 'grass';
      t.ownerCivId = chosen.id;
      t.structure = 'road';
      t.roadStyle = 'bike_green';
      t.level = 1;
      t.maxHp = STRUCTURE_DEFS.road.maxHp;
      t.hp = t.maxHp;
      t.buildProgress = 100;
      t.roadCondition = 100;
      t.zone = 'none';
      t.zoneDensity = 1;
    }
    t.hasBikeLane = true;
    world.markTileDirty(t.x, t.y);
  }
  recalculateTerritories(world);
  evaluateCitySystems(world);
  return { appliedCount: targets.length, faithSpent: 0, sound: 'place' };
}
