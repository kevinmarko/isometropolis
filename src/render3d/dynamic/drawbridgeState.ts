/**
 * Shared animated drawbridge state: the single source road users (traffic, walkers, street-life service
 * vehicles) read to decide whether a drawbridge tile is passable.
 *
 * `t.drawbridgeOpen` flips instantly in the sim, but `KineticInfra3D` slews the bascule leaves over ~2 s. Gating on
 * the flag alone lets cars drive through leaves that are still raised while the bridge closes. `KineticInfra3D`
 * publishes each span's current lift phase (0 = closed & flat, 1 = fully open) for EVERY tile of the span via
 * `setDrawbridgeLiftPhase`; road users call `isDrawbridgeBlocked`.
 *
 * Headless / test runs without `KineticInfra3D` publish nothing, so the helper falls back to the sim flag.
 */
import { MAP_SIZE, type Tile } from '../../types.ts';

const liftPhase = new Map<number, number>();
/** Tiles that carry a moving leaf (the other tiles of a span are fixed approach deck). */
const leafTiles = new Set<number>();
/** Drawbridge tiles with a road vehicle or a walker on them since the leaves last moved. */
const vehicleTiles = new Set<number>();

/** Sim people standing at the end of a raised span until it comes down (set by `sim/units.ts`, never saved). */
export const unitsWaitingAtBridge = new WeakSet<object>();

/** Called by `KineticInfra3D` each frame for every tile of a tracked drawbridge span. */
export function setDrawbridgeLiftPhase(tx: number, ty: number, phase: number): void {
  liftPhase.set(ty * MAP_SIZE + tx, phase);
}

/** Called by `KineticInfra3D` on rescan / dispose to drop spans that no longer exist. */
export function clearDrawbridgeLiftPhases(): void {
  liftPhase.clear();
  leafTiles.clear();
}

/** Called by `KineticInfra3D` for every tile a leaf sits on, lateral lanes included. */
export function setDrawbridgeLeafTile(tx: number, ty: number): void {
  leafTiles.add(ty * MAP_SIZE + tx);
}

/** Called by road traffic for each vehicle on a drawbridge tile, and by the walkers for each person on one. */
export function noteDrawbridgeVehicle(tx: number, ty: number): void {
  vehicleTiles.add(ty * MAP_SIZE + tx);
}

/** True when someone is on a moving leaf at this map key, so the leaf should not lift yet. */
export function isDrawbridgeLeafOccupied(key: number): boolean {
  return leafTiles.has(key) && vehicleTiles.has(key);
}

/** Lift phase up to which only the gates move and the leaves are still flat (see `drawbridgeKinematics`). */
const LEAVES_FLAT_PHASE = 0.25;

/** True when this tile carries a moving leaf (as published by `KineticInfra3D`). */
export function isDrawbridgeLeafTile(tx: number, ty: number): boolean {
  return leafTiles.has(ty * MAP_SIZE + tx);
}

/** True when the leaf on this tile is visibly off the flat, so nothing should be drawn standing on it. */
export function isDrawbridgeLeafLifted(tx: number, ty: number): boolean {
  const key = ty * MAP_SIZE + tx;
  return leafTiles.has(key) && (liftPhase.get(key) ?? 0) > LEAVES_FLAT_PHASE;
}

/** Called by `KineticInfra3D` once it has read the vehicles of this frame. */
export function clearDrawbridgeVehicles(): void {
  vehicleTiles.clear();
}

/** The published lift phase for a drawbridge tile, or `undefined` when no animation tracks it. */
export function getDrawbridgeLiftPhase(tx: number, ty: number): number | undefined {
  return liftPhase.get(ty * MAP_SIZE + tx);
}

/**
 * True when road traffic must not enter this tile: the sim says the bridge is open, or the animated leaves have not
 * fully settled closed yet. Non-drawbridge tiles always return false. (Only `structure === 'drawbridge'` tiles ever
 * open in the sim: `units.ts` `updateDrawbridgesRealtime` closes the flag on anything else.)
 */
export function isDrawbridgeBlocked(t: Tile | undefined, tx: number, ty: number): boolean {
  if (!t || t.structure !== 'drawbridge') return false;
  if (t.drawbridgeOpen) return true;
  const p = liftPhase.get(ty * MAP_SIZE + tx);
  return p !== undefined && p > 0.001;
}

/**
 * True when a road user on tile `cur` must not carry on to tile `ahead`. It stops at the end of a raised span; one
 * already on the fixed approach deck stops short of the leaves; one already on a leaf drives off it.
 */
export function mustStopForDrawbridge(
  cur: Tile | undefined,
  cx: number,
  cy: number,
  ahead: Tile | undefined,
  ax: number,
  ay: number
): boolean {
  if ((ax === cx && ay === cy) || !isDrawbridgeBlocked(ahead, ax, ay)) return false;
  if (!isDrawbridgeBlocked(cur, cx, cy)) return true;
  return leafTiles.has(ay * MAP_SIZE + ax) && !leafTiles.has(cy * MAP_SIZE + cx);
}

/* ------------------------------------------------------------------------------------------------------------ */
/* Where the leaves sit. Shared by the chunk mesh (roads/bridges.ts, fixed aprons) and KineticInfra3D (leaves). */
/* ------------------------------------------------------------------------------------------------------------ */

/** Distance of each leaf hinge from its tile centre, along the road. */
export const DRAWBRIDGE_HINGE_U = 0.38;

/** Horizontal length of a leaf: two short ones meet in one tile, a single long one reaches for the next tile's. */
export function drawbridgeLeafRun(leavesInTile: number): number {
  return leavesInTile === 1 ? 0.86 : 0.38;
}

export interface DrawbridgeLeafSeat {
  /** Deck height at the tile edge behind the hinge, where the approach road arrives. */
  edgeY: number;
  hingeY: number;
  /** Height of the free end when the leaf is down. */
  tipY: number;
  /** Elevation of the lowered leaf above horizontal (radians). */
  closedPitch: number;
  /** Elevation of the fully raised leaf (radians). */
  openPitch: number;
  /** Lowered leaf length over its horizontal run. */
  stretch: number;
}

const FLAT_OPEN_PITCH = (52 * Math.PI) / 180;
const MAX_OPEN_PITCH = (80 * Math.PI) / 180;
/** Distance in from the hinge at which a raised leaf must be as high as a level one, so hulls still fit under it. */
const CLEARANCE_AT = 0.1;

/**
 * Seats one leaf on the deck line road users drive on. `deckYAt(u)` is that height at offset `u` from the tile centre
 * along the road; `s` is the direction the leaf points from its hinge. On a short bridge the deck climbs from the
 * shore inside the leaf's own length, so a level leaf at mid-span height would float above the road.
 */
export function drawbridgeLeafSeat(deckYAt: (u: number) => number, s: -1 | 1, run: number): DrawbridgeLeafSeat {
  const hingeU = -DRAWBRIDGE_HINGE_U * s;
  const base = deckYAt(hingeU);
  const tipY = deckYAt(hingeU + s * run);
  // A rigid leaf cannot follow the curve of the ramp: raise the hinge by half the worst shortfall so vehicles
  // neither sink into the leaf nor float over it by much.
  let sag = 0;
  for (let i = 1; i < 8; i++) {
    const k = i / 8;
    sag = Math.max(sag, deckYAt(hingeU + s * run * k) - (base + (tipY - base) * k));
  }
  const hingeY = base + sag * 0.5;
  const rise = tipY - hingeY;
  const openPitch = Math.min(MAX_OPEN_PITCH, Math.atan(Math.tan(FLAT_OPEN_PITCH) + Math.max(0, rise) / CLEARANCE_AT));
  return {
    edgeY: deckYAt(-0.4999 * s),
    hingeY,
    tipY,
    closedPitch: Math.atan2(rise, run),
    openPitch,
    stretch: Math.hypot(run, rise) / run,
  };
}
