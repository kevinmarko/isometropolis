/**
 * Where the Elevated Rail tool may build, shared by the cost preview and the apply path (engine.ts), and the reverse
 * rule: what may be built under a viaduct that already stands (`viaductBlocks`, used by every path that places a
 * structure or grows a zone).
 *
 * Hills of every height are fine: the viaduct climbs over them on a smoothed grade (render3d/roads/elRailProfile.ts).
 * A drag is all or nothing: a viaduct with holes in it is useless, so one blocked tile refuses the whole line with
 * the reason. Tiles that already carry the viaduct are free, and rail stations along the drag are left standing (the
 * line joins them from the side; sim/elRailRamps.ts brings it down to them).
 */
import { TOOL_DEFS, isMegaWonder } from './constants.ts';
import { cemeteryKeepReason } from './deathcare.ts';
import { isPlayerElRail } from './elRailRamps.ts';
import type { CardinalDir8, Coord, CurveTileGeom, ElevatedDeckState, StructureType, Tile } from '../types.ts';

/** Ground structures a viaduct passes over: streets, track, water crossings and other low works. Never buildings. */
export const PASSES_OVER: ReadonlySet<StructureType> = new Set<StructureType>([
  'none',
  'road',
  'roundabout',
  'pedestrian_street',
  'rail_track',
  'rail_bridge',
  'bridge',
  'drawbridge',
  'canal',
  'quay',
  'aqueduct',
]);

/** Rail stops a drag may run through or end on: they stay as they are and the line connects to them. */
export const EL_RAIL_INLINE_STOPS: ReadonlySet<StructureType> = new Set<StructureType>([
  'train_station',
  'grand_central',
  'grand_central_hall',
  'transit_hub',
  'freight_depot',
  'transit_portal',
]);
const RAIL_STOPS = EL_RAIL_INLINE_STOPS;

/** Player-facing refusal for anything that would not fit under a viaduct, in the cost preview and on apply. */
export const VIADUCT_BLOCK_REASON = 'Blocked: an Elevated Rail viaduct is in the way (demolish it or build beside it)';

/**
 * True when an Elevated Rail viaduct runs over `t`: an el-rail deck or ramp of the player's line. A ramp the fix-up
 * laid over ground track is not one (it is the track). Pass `tiles` so that ramps from old saves are told apart correctly.
 */
export function isViaductOverhead(t: Tile | undefined, tiles?: Tile[][]): boolean {
  if (t?.elevatedDeck?.kind !== 'el_rail') return false;
  // A road or rail bore dug beneath a viaduct leaves the deck where it is
  return Boolean(t.isTunnel || t.tunnelTube) || isPlayerElRail(t, tiles);
}

/**
 * True when ANY raised deck runs over `t`: an Elevated Rail viaduct (`isViaductOverhead`), a Bullet Rail HSR viaduct,
 * or an Elevated Highway deck. Use this (never `isViaductOverhead` alone) when gating zoning or ground buildings so
 * they cannot clip through HSR piers or Elevated Highway spans.
 */
export function isElevatedDeckOverhead(t: Tile | undefined, tiles?: Tile[][]): boolean {
  const kind = t?.elevatedDeck?.kind;
  if (!kind) return false;
  if (kind === 'el_rail') return isViaductOverhead(t, tiles);
  return kind === 'hsr' || kind === 'highway';
}

/**
 * True when `st` cannot be placed on `t` because of a raised deck over it: only the low ground works in PASSES_OVER
 * fit. A subway station on a street or plaza is a stairway in the sidewalk (the street stays), so it fits too.
 */
export function viaductBlocks(t: Tile | undefined, st: StructureType, tiles?: Tile[][]): boolean {
  if (!t || PASSES_OVER.has(st) || !isElevatedDeckOverhead(t, tiles)) return false;
  return !(st === 'metro_station' && (t.structure === 'road' || t.structure === 'pedestrian_street'));
}

/** Why a viaduct cannot be built on `t` (player-facing, reads after "No Elevated Rail built: "), or null. */
export function elRailBlockReason(t: Tile | undefined, civId: number): string | null {
  if (!t) return 'off the map';
  if (t.terrain === 'lava') return 'lava';
  if (t.terrain === 'deep_water') return 'deep water (Rail Track can bridge it with a Steel Truss)';
  if (t.tunnelTube || t.isTunnel) return 'a tunnel mouth';
  if (t.ownerCivId !== null && t.ownerCivId !== civId) return "another realm's land";
  if (t.historic) return 'a historic landmark';
  if (t.structure === 'highway_ramp' || t.structure === 'highway_interchange' || t.elevatedDeck?.interchangeId !== undefined) {
    return 'a highway ramp or interchange';
  }
  if (t.elevatedDeck?.kind === 'highway') return 'an elevated highway (Rail Track can pass under its deck)';
  if (t.hasOverpass && t.roadStyle === 'highway') return 'an expressway overpass';
  if (t.structure === 'town_hall' || t.structure === 'wonder' || isMegaWonder(t.structure)) {
    return 'a protected landmark';
  }
  return null;
}

export interface ElRailDragPlan {
  /** Indices into the drag coords of the tiles that get a new viaduct. */
  build: number[];
  /** Indices into the drag coords of existing player viaduct tiles along the drag (free; merge diagEdges/curveGeom). */
  existing: number[];
  /** Rail stops along the drag, left standing. */
  stops: number;
  /** The first tile that refuses the line; nothing is built when set. */
  blocked: { x: number; y: number; reason: string } | null;
  cost: { wood: number; stone: number; gold: number };
}

export function planElRailDrag(tiles: Tile[][], coords: readonly Coord[], civId: number): ElRailDragPlan {
  const build: number[] = [];
  const existing: number[] = [];
  let stops = 0;
  let blocked: ElRailDragPlan['blocked'] = null;
  const seen = new Set<string>();
  for (let i = 0; i < coords.length; i++) {
    const c = coords[i];
    const key = `${c.x},${c.y}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const t = tiles[c.y]?.[c.x];
    // A viaduct tile is already built (a ramp on it levels out once the deck runs past it); a ramp the fix-up laid
    // over ground track is track underneath, so the viaduct is built over it.
    if (isPlayerElRail(t, tiles)) {
      existing.push(i);
      continue;
    }
    if (t && RAIL_STOPS.has(t.structure)) {
      stops++;
      continue;
    }
    const reason = elRailBlockReason(t, civId) ?? (cemeteryKeepReason(tiles, t) ? 'a cemetery with burials' : null);
    if (reason) blocked ??= { x: c.x, y: c.y, reason };
    else build.push(i);
  }
  const def = TOOL_DEFS.civ_el_rail;
  const n = blocked ? 0 : build.length;
  return {
    build: blocked ? [] : build,
    existing: blocked ? [] : existing,
    stops,
    blocked,
    cost: { wood: n * def.woodCost, stone: n * def.stoneCost, gold: n * def.goldCost },
  };
}

export function cloneElRailCurveGeom(cg: CurveTileGeom): CurveTileGeom {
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

export interface StampElRailDeckOpts {
  roadDir?: CardinalDir8;
  curveGeom?: CurveTileGeom;
  diagEdges?: number;
  level?: 1 | 2 | 3 | 4;
  /** When updating an already-built viaduct tile at a junction, keep its prior curveGeom if present. */
  preserveExistingCurveGeom?: boolean;
}

/**
 * Stamps or updates an Elevated Rail viaduct deck on `t`, preserving any existing `elevatedDeck.level`,
 * merging `diagEdges` bits, cloning isolated `curveGeom`, clearing surface zoning/trees on empty lots,
 * and claiming neutral dry land for `civId`.
 */
export function stampElRailDeckTile(
  t: Tile,
  civId: number,
  opts: StampElRailDeckOpts = {}
): ElevatedDeckState {
  const prevDeck = t.elevatedDeck?.kind === 'el_rail' ? t.elevatedDeck : undefined;
  const preservedLevel = opts.level ?? prevDeck?.level;
  const mergedDiag = ((prevDeck?.diagEdges ?? 0) | (opts.diagEdges ?? 0)) || undefined;
  const resolvedCurveGeom =
    opts.preserveExistingCurveGeom && prevDeck?.curveGeom
      ? cloneElRailCurveGeom(prevDeck.curveGeom)
      : opts.curveGeom
        ? cloneElRailCurveGeom(opts.curveGeom)
        : undefined;
  const roadDir = opts.roadDir ?? prevDeck?.roadDir ?? 2;

  const nextDeck: ElevatedDeckState = {
    kind: 'el_rail',
    roadDir,
    ...(resolvedCurveGeom ? { curveGeom: resolvedCurveGeom } : {}),
    ...(mergedDiag ? { diagEdges: mergedDiag } : {}),
    ...(preservedLevel !== undefined ? { level: preservedLevel } : {}),
  };
  t.elevatedDeck = nextDeck;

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
  if (t.ownerCivId === null && t.elevation > 0) {
    t.ownerCivId = civId;
  }
  return nextDeck;
}
