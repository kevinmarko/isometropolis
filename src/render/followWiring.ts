/**
 * How main.ts wires the follow camera and City Hall's Ride to the game: what a ride samples, how high a followed
 * vehicle is, and the clock it moves by. Kept out of main.ts so tests can run it.
 */
import { ELEV_UNIT } from '../render3d/coords3d.ts';
import type { LinePose } from '../render3d/dynamic/types.ts';
import type { WorldState } from '../sim/engine.ts';
import { MAP_SIZE, type CameraState, type Tile, type UnitAgent, type ViewLayerMode } from '../types.ts';
import { FollowCamController } from './followCam.ts';
import { centerCameraOnTile } from './isoMath.ts';
import type { LineSampler } from './lineRide.ts';
import { undergroundTrainPose } from './undergroundRenderer.ts';

/** What the follow camera asks the 3D renderer. */
export interface FollowRenderer {
  lineVehiclePose(lineId: string, vehicleIdx: number): LinePose | null;
  /** The height unit `u` is drawn at, by the layer that draws it (drawn this frame or not). */
  unitDrawnHeight(tiles: Tile[][], u: UnitAgent): number;
}

export interface FollowHost {
  state(): WorldState;
  viewLayer(): ViewLayerMode;
  /** null in the 2D view. */
  renderer(): FollowRenderer | null;
  /** The clock the drawn vehicles run on: it holds still while the game is paused and in Photo Mode. */
  vehicleClock(): number;
}

/** Ride: where the current view draws a line's vehicle. An underground line is ridden from above until X-Ray is on. */
export function lineSampler(host: FollowHost): LineSampler {
  return (lineId, idx) => {
    const state = host.state();
    if (host.viewLayer() === 'underground') return undergroundTrainPose(state, lineId, idx, host.vehicleClock(), true);
    const drawn = host.renderer()?.lineVehiclePose(lineId, idx);
    if (drawn) return drawn;
    const line = state.transitLines.find((l) => l.id === lineId);
    return line?.mode === 'metro' ? undergroundTrainPose(state, lineId, idx, host.vehicleClock(), false) : null;
  };
}

/** How far above what a unit stands on the camera and a click aim: the middle of its body. */
const AIM_LIFT = 0.09;

/**
 * World height to aim at for unit `u`, for the follow camera and click picking: where the unit is DRAWN, which under a
 * viaduct is the ground, not the deck.
 */
export function followHeight(host: FollowHost, u: UnitAgent): number {
  const tiles = host.state().tiles;
  const renderer = host.renderer();
  if (renderer && host.viewLayer() === 'surface') return renderer.unitDrawnHeight(tiles, u) + AIM_LIFT;
  const tx = Math.max(0, Math.min(MAP_SIZE - 1, Math.floor(u.x)));
  const ty = Math.max(0, Math.min(MAP_SIZE - 1, Math.floor(u.y)));
  return (tiles[ty]?.[tx]?.elevation ?? 0) * ELEV_UNIT;
}

/** The drawn vehicles' clock after a frame of `dt` seconds: it holds while the game is paused and in Photo Mode. */
export function advanceVehicleClock(timeSec: number, dt: number, simSpeed: 0 | 1 | 2 | 4, photoMode: boolean): number {
  if (simSpeed === 0 || photoMode) return timeSec;
  return timeSec + dt * (simSpeed === 1 ? 1.0 : simSpeed === 2 ? 1.15 : 1.3);
}

/** Game time a ride moves on between two readings of the vehicle clock: never backwards, never a long jump. */
export function rideClockDelta(now: number, last: number): number {
  return Math.max(0, Math.min(0.2, now - last));
}

/** Let go of the follow camera because the view is being sent elsewhere. `released` puts its buttons and card right. */
export function releaseFollow(followCam: FollowCamController, released: () => void): void {
  if (!followCam.isActive) return;
  followCam.stop();
  released();
}

/** A cut to tile (x, y), as the Jump buttons make. A follow left on would slide the view straight back. */
export function cutToTile(followCam: FollowCamController, cam: CameraState, x: number, y: number, released: () => void): void {
  releaseFollow(followCam, released);
  centerCameraOnTile(cam, x, y);
}

/** The follow camera, wired to the game. */
export function createFollowCam(host: FollowHost): {
  followCam: FollowCamController;
  unitHeight(u: UnitAgent): number;
  /** Game time that passed for the drawn vehicles since the last call. Call it once a frame, following or not. */
  rideDelta(): number;
} {
  const followCam = new FollowCamController();
  const unitHeight = (u: UnitAgent): number => followHeight(host, u);
  followCam.setUnitHeight(unitHeight);
  followCam.setLineSampler(lineSampler(host));
  let seen = 0;
  return {
    followCam,
    unitHeight,
    rideDelta() {
      const now = host.vehicleClock();
      const delta = rideClockDelta(now, seen);
      seen = now;
      return delta;
    },
  };
}
