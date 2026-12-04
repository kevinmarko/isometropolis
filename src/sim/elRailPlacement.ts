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
import { STRUCTURE_DEFS, TOOL_DEFS } from './constants.ts';
import { isPlayerElRail } from './elRailRamps.ts';
import type { Coord, StructureType, Tile } from '../types.ts';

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
const RAIL_STOPS: ReadonlySet<StructureType> = new Set<StructureType>([
  'train_station',
  'grand_central',
  'freight_depot',
  'transit_portal',
]);

/** Player-facing refusal for anything that would not fit under a viaduct, in the cost preview and on apply. */
export const VIADUCT_BLOCK_REASON = 'Blocked: an Elevated Rail viaduct is in the way (demolish it or build beside it)';

/**
 * True when a viaduct runs over `t`: an el-rail deck or ramp of the player's line. A ramp the fix-up laid over ground
 * track is not one (it is the track). Pass `tiles` so that ramps from old saves are told apart correctly.
 */
export function isViaductOverhead(t: Tile | undefined, tiles?: Tile[][]): boolean {
  if (t?.elevatedDeck?.kind !== 'el_rail') return false;
  // A road or rail bore dug beneath a viaduct leaves the deck where it is
  return Boolean(t.isTunnel || t.tunnelTube) || isPlayerElRail(t, tiles);
}

/**
 * True when `st` cannot be placed on `t` because of the viaduct over it: only the low ground works in PASSES_OVER fit.
 * A subway station on a street or plaza is a stairway in the sidewalk (the street stays), so it fits too.
 */
export function viaductBlocks(t: Tile | undefined, st: StructureType, tiles?: Tile[][]): boolean {
  if (!t || PASSES_OVER.has(st) || !isViaductOverhead(t, tiles)) return false;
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
  if (!PASSES_OVER.has(t.structure)) return `${STRUCTURE_DEFS[t.structure].label} in the way (demolish it or go around)`;
  return null;
}

export interface ElRailDragPlan {
  /** Indices into the drag coords of the tiles that get a new viaduct. */
  build: number[];
  /** Rail stops along the drag, left standing. */
  stops: number;
  /** The first tile that refuses the line; nothing is built when set. */
  blocked: { x: number; y: number; reason: string } | null;
  cost: { wood: number; stone: number; gold: number };
}

export function planElRailDrag(tiles: Tile[][], coords: readonly Coord[], civId: number): ElRailDragPlan {
  const build: number[] = [];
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
    if (isPlayerElRail(t, tiles)) continue;
    if (t && RAIL_STOPS.has(t.structure)) {
      stops++;
      continue;
    }
    const reason = elRailBlockReason(t, civId);
    if (reason) blocked ??= { x: c.x, y: c.y, reason };
    else build.push(i);
  }
  const def = TOOL_DEFS.civ_el_rail;
  const n = blocked ? 0 : build.length;
  return {
    build: blocked ? [] : build,
    stops,
    blocked,
    cost: { wood: n * def.woodCost, stone: n * def.stoneCost, gold: n * def.goldCost },
  };
}
