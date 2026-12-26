/**
 * Live 3D City Coaster Ride camera: places the Coaster Designer's front-seat (and chase) camera onto any finished
 * `roller_coaster` structure inside the live 3D city so players can ride their coaster through their real skyline.
 *
 * Pure, zero-DOM module (no Three.js required): transforms the lot-local smoothed `RideRail` from `coasterRideCam.ts`
 * into world coordinates via `resolveRideLotFrame` / `lotLocalToWorld` / `lotDirToWorld`.
 */
import type { V3 } from './geoKit.ts';
import {
  compileCustomCoasterSpec,
  lotDirToWorld,
  lotLocalToWorld,
  normalizeCustomCoasterDesign,
  resolveRideLotFrame,
  type RideLotFrame,
} from './buildings/ridePaths.ts';
import { advanceRide, buildRideRail, sampleRideRail, type RideRail } from '../ui/coasterRideCam.ts';
import type { CustomCoasterDesign, WorldContext } from '../types.ts';

export type CoasterSeatMode = 'front' | 'chase';
export type CoasterRideSpeed = 0.5 | 1 | 1.5;

export interface PerspectiveCameraPose {
  pos: V3;
  lookAt: V3;
  up: V3;
  fovDeg: number;
  near: number;
  far: number;
}

export interface CoasterRideTelemetry {
  coasterName: string;
  mph: number;
  gForce: number;
  heightFt: number;
  isLoop: boolean;
  paused: boolean;
  seatMode: CoasterSeatMode;
  speedMult: CoasterRideSpeed;
  progressPct: number;
  tx: number;
  ty: number;
}

export type CoasterRideCheck =
  | { ok: true; primaryX: number; primaryY: number }
  | { ok: false; reason: string };

const BASE_FOV_DEG = 66;
const MAX_FOV_BOOST_DEG = 10;
const NEAR_CLIP = 0.04;
const FAR_CLIP = 260;
const FEET_PER_WORLD_UNIT = 95;
const FRONT_LOOK_AHEAD = 2.0;
const CHASE_BACK = 0.36;
const CHASE_UP = 0.14;
const CHASE_LOOK_AHEAD = 1.4;

export function canRideCoasterTile(state: WorldContext, tx: number, ty: number): CoasterRideCheck {
  const raw = state.tiles[ty]?.[tx];
  if (!raw) return { ok: false, reason: 'That tile is off the map.' };
  const ox = raw.multiTileOrigin ? raw.multiTileOrigin.x : raw.x;
  const oy = raw.multiTileOrigin ? raw.multiTileOrigin.y : raw.y;
  const primary = state.tiles[oy]?.[ox] ?? raw;
  if (primary.structure !== 'roller_coaster') {
    return { ok: false, reason: 'Select a roller coaster to ride it.' };
  }
  if (primary.buildProgress < 100) {
    return { ok: false, reason: 'Finish building this coaster to ride it.' };
  }
  return { ok: true, primaryX: ox, primaryY: oy };
}

export function findRideableCoaster(state: WorldContext, civId?: number): { x: number; y: number } | null {
  const preferCiv = civId ?? state.chosenCivId;
  let fallback: { x: number; y: number } | null = null;
  for (let y = 0; y < state.tiles.length; y++) {
    const row = state.tiles[y];
    if (!row) continue;
    for (let x = 0; x < row.length; x++) {
      const t = row[x];
      if (!t || t.structure !== 'roller_coaster' || t.buildProgress < 100) continue;
      if (t.multiTileOrigin && (t.multiTileOrigin.x !== x || t.multiTileOrigin.y !== y)) continue;
      if (t.ownerCivId === preferCiv) return { x, y };
      if (!fallback) fallback = { x, y };
    }
  }
  return fallback;
}

const dot = (a: V3, b: V3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const norm = (a: V3): V3 => {
  const l = Math.hypot(a[0], a[1], a[2]);
  return l > 1e-8 ? [a[0] / l, a[1] / l, a[2] / l] : [0, 1, 0];
};
const addScaled = (a: V3, b: V3, k: number): V3 => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];

/** Ensures `up` stays orthogonal to `fwd` so perspective lookAt never flips on steep climbs/loops. */
function orthogonalUp(up: V3, fwd: V3): V3 {
  const f = norm(fwd);
  const d = dot(up, f);
  const o: V3 = [up[0] - f[0] * d, up[1] - f[1] * d, up[2] - f[2] * d];
  const l = Math.hypot(o[0], o[1], o[2]);
  return l > 1e-6 ? [o[0] / l, o[1] / l, o[2] / l] : [0, 1, 0];
}

export class CoasterCityRide {
  public readonly tx: number;
  public readonly ty: number;
  public paused = false;
  public speedMult: CoasterRideSpeed = 1;
  public seatMode: CoasterSeatMode = 'front';
  public worldCenter: V3 = [0, 0, 0];

  private designRef: Partial<CustomCoasterDesign> | undefined = undefined;
  private hasBuilt = false;
  private rail: RideRail | null = null;
  private coasterName = 'Cyclone Coaster';
  private fr: RideLotFrame | null = null;
  private sc = 1;
  private s = 0;
  private pose: PerspectiveCameraPose | null = null;
  private telemetry: CoasterRideTelemetry | null = null;

  constructor(tx: number, ty: number) {
    this.tx = tx;
    this.ty = ty;
  }

  public restart(): void {
    if (!this.rail) {
      this.s = 0;
      return;
    }
    // Start just past the station exit so the lift hill begins immediately.
    const startOffset = Math.min(this.rail.spec.totalLength * 0.08, 0.35);
    this.s = (this.rail.spec.stationS + startOffset) % this.rail.spec.totalLength;
  }

  public toggleSeatMode(): CoasterSeatMode {
    this.seatMode = this.seatMode === 'front' ? 'chase' : 'front';
    this.updatePoseFromCurrentS();
    return this.seatMode;
  }

  public cycleSpeed(): CoasterRideSpeed {
    this.speedMult = this.speedMult === 0.5 ? 1 : this.speedMult === 1 ? 1.5 : 0.5;
    if (this.telemetry) this.telemetry.speedMult = this.speedMult;
    return this.speedMult;
  }

  /**
   * Advances the ride along its world-space track. Returns `false` if the coaster was removed or is no longer finished.
   */
  public step(state: WorldContext, rideDt: number): boolean {
    const check = canRideCoasterTile(state, this.tx, this.ty);
    if (!check.ok) return false;
    const primary = state.tiles[check.primaryY]?.[check.primaryX];
    if (!primary) return false;

    const fr = resolveRideLotFrame(state.tiles, primary, check.primaryX, check.primaryY);
    this.fr = fr;
    this.sc = Math.max(0.25, Math.min(fr.hu, fr.hv) / 2.0);
    this.worldCenter = [fr.cx, fr.y0 + 0.5 * this.sc, fr.cz];

    const civ = primary.ownerCivId !== null ? state.civs.find((c) => c.id === primary.ownerCivId) : undefined;
    const rawDesign = primary.customCoaster ?? civ?.themeParkMiniGame?.customCoaster;
    if (!this.hasBuilt || !this.rail || rawDesign !== this.designRef) {
      const normalized = normalizeCustomCoasterDesign(rawDesign);
      const spec = compileCustomCoasterSpec(normalized, 1);
      const prevFrac = this.rail && this.rail.spec.totalLength > 0 ? this.s / this.rail.spec.totalLength : null;
      this.rail = buildRideRail(spec);
      this.designRef = rawDesign;
      this.coasterName = normalized.name?.trim() || 'Cyclone Coaster';
      this.hasBuilt = true;
      if (prevFrac === null) this.restart();
      else this.s = prevFrac * spec.totalLength;
    }

    if (!this.paused && rideDt > 0) {
      this.s = advanceRide(this.rail, this.s, rideDt * this.speedMult);
    }

    this.updatePoseFromCurrentS();
    return true;
  }

  private updatePoseFromCurrentS(): void {
    const rail = this.rail;
    const fr = this.fr;
    if (!rail || !fr) return;
    const sc = this.sc;
    const sam = sampleRideRail(rail, this.s);

    let localPos: V3;
    let localLook: V3;
    if (this.seatMode === 'chase') {
      const back = addScaled(sam.pos, sam.fwd, -CHASE_BACK);
      localPos = addScaled(back, sam.up, CHASE_UP);
      // Never dip below ground pad even at lowest dips
      if (localPos[1] < 0.08) localPos = [localPos[0], 0.08, localPos[2]];
      localLook = addScaled(sam.pos, sam.fwd, CHASE_LOOK_AHEAD);
    } else {
      localPos = sam.pos;
      localLook = addScaled(sam.pos, sam.fwd, FRONT_LOOK_AHEAD);
    }

    const pos = lotLocalToWorld(fr, localPos[0] * sc, localPos[1] * sc, localPos[2] * sc);
    const lookAt = lotLocalToWorld(fr, localLook[0] * sc, localLook[1] * sc, localLook[2] * sc);
    const wUp = lotDirToWorld(fr, sam.up[0], sam.up[1], sam.up[2]);
    const wFwd: V3 = [lookAt[0] - pos[0], lookAt[1] - pos[1], lookAt[2] - pos[2]];
    const up = orthogonalUp(wUp, wFwd);
    const fovDeg = BASE_FOV_DEG + Math.min(MAX_FOV_BOOST_DEG, Math.max(0, (sam.mph - 35) * 0.16));

    this.pose = {
      pos,
      lookAt,
      up,
      fovDeg,
      near: NEAR_CLIP,
      far: FAR_CLIP,
    };

    const n = rail.isLoop.length;
    const atIdx = Math.floor((((this.s % rail.spec.totalLength) + rail.spec.totalLength) % rail.spec.totalLength) / rail.step) % n;
    const progressPct = Math.round(((this.s % rail.spec.totalLength) / Math.max(1e-6, rail.spec.totalLength)) * 100);
    this.telemetry = {
      coasterName: this.coasterName,
      mph: Math.round(sam.mph),
      gForce: Number(sam.gForce.toFixed(1)),
      heightFt: Math.max(0, Math.round(sam.pos[1] * sc * FEET_PER_WORLD_UNIT)),
      isLoop: Boolean(rail.isLoop[atIdx]),
      paused: this.paused,
      seatMode: this.seatMode,
      speedMult: this.speedMult,
      progressPct,
      tx: this.tx,
      ty: this.ty,
    };
  }

  public getCameraPose(): PerspectiveCameraPose | null {
    return this.pose;
  }

  public getTelemetry(): CoasterRideTelemetry | null {
    return this.telemetry;
  }
}
