/**
 * Shared animated drawbridge state: the single source road users (traffic, pedestrians, street-life service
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

/** Called by `KineticInfra3D` each frame for every tile of a tracked drawbridge span. */
export function setDrawbridgeLiftPhase(tx: number, ty: number, phase: number): void {
  liftPhase.set(ty * MAP_SIZE + tx, phase);
}

/** Called by `KineticInfra3D` on rescan / dispose to drop spans that no longer exist. */
export function clearDrawbridgeLiftPhases(): void {
  liftPhase.clear();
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
