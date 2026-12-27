/**
 * Live 3D First-Person / Chase Transit Cab Ride (`TransitCityRide`):
 * Places the perspective ride camera onto any running surface, elevated, ferry, water-taxi, HSR bullet-train,
 * gondola, cable-car, or funicular line inside the live 3D city so players can ride their network.
 *
 * Pure, zero-DOM module (no Three.js required): shares `PerspectiveCameraPose` with `coasterCityRide.ts` and
 * reads live vehicle poses from `LineSampler` (`renderer3d.lineVehiclePose`), falling back to `LineRide` sim units
 * or path cruise speed when a line has no drawn pose yet.
 */
import type { V3 } from './geoKit.ts';
import type { PerspectiveCameraPose } from './coasterCityRide.ts';
import type { LinePose } from './dynamic/types.ts';
import { WATER_Y, ELEV_UNIT } from './coords3d.ts';
import {
  LineRide,
  type LineSampler,
  type UnitHeight,
  aerialService,
  findAerialLine,
  findTransitLine,
  isUndergroundOnlyLine,
} from '../render/lineRide.ts';
import { TRANSIT_MODE_ICON } from './dynamic/transitService.ts';
import type { AerialLineKind, TransitMode, WorldContext } from '../types.ts';

export type TransitSeatMode = 'front' | 'chase';

export interface TransitRideTelemetry {
  lineId: string;
  lineName: string;
  modeLabel: string;
  modeIcon: string;
  mph: number;
  altitudeLabel: string;
  seatMode: TransitSeatMode;
  paused: boolean;
  vehicleIdx: number;
  totalLines: number;
  isAerial: boolean;
}

export type TransitRideCheck =
  | { ok: true; isAerial: boolean }
  | { ok: false; reason: string };

export interface RideableTransitLineEntry {
  id: string;
  name: string;
  mode: string;
  isAerial: boolean;
}

const NEAR_CLIP = 0.04;
const FAR_CLIP = 260;
const FRONT_LOOK_AHEAD = 2.8;
const FRONT_FWD_OFFSET = 0.46;
const CHASE_BACK = 0.85;
const CHASE_UP = 0.34;
const CHASE_LOOK_AHEAD = 1.8;
const POS_SMOOTH_RATE = 10.0;
const HEADING_SMOOTH_RATE = 6.5;

const TRANSIT_LABELS: Record<TransitMode, string> = {
  bus: 'Bus',
  tour_bus: 'Tour Bus',
  tram: 'Tram',
  metro: 'Metro',
  el_rail: 'El-Rail',
  rail: 'Rail',
  freight_rail: 'Freight Rail',
  ferry: 'Ferry',
  water_taxi: 'Water Taxi',
  hsr: 'Bullet Train',
  gondola: 'Gondola',
};

const AERIAL_LABELS: Record<AerialLineKind, string> = {
  gondola: 'Gondola',
  cable_car: 'Cable Car',
  funicular: 'Funicular',
};

const AERIAL_ICONS: Record<AerialLineKind, string> = {
  gondola: '🚡',
  cable_car: '🚠',
  funicular: '🚞',
};

/** Eye height above vehicle base position (world units) tuned so cabs look cleanly over parapets & tracks. */
function cabEyeHeight(mode: string, isAerial: boolean): number {
  if (isAerial || mode === 'gondola' || mode === 'cable_car' || mode === 'funicular') return 0.11;
  if (mode === 'rail' || mode === 'el_rail' || mode === 'hsr' || mode === 'freight_rail' || mode === 'metro') return 0.22;
  if (mode === 'ferry' || mode === 'water_taxi') return 0.16;
  return 0.15;
}

function cabPitchDrop(mode: string, isAerial: boolean): number {
  if (isAerial || mode === 'gondola' || mode === 'cable_car' || mode === 'funicular') return 0.24;
  if (mode === 'el_rail' || mode === 'hsr') return 0.11;
  return 0.06;
}

function cabFovDeg(mode: string): number {
  return mode === 'hsr' ? 72 : 66;
}

function nominalCruiseMph(mode: string, isAerial: boolean): number {
  if (isAerial) return mode === 'cable_car' ? 22 : mode === 'funicular' ? 14 : 16;
  switch (mode) {
    case 'hsr': return 185;
    case 'rail': return 68;
    case 'el_rail': return 48;
    case 'freight_rail': return 42;
    case 'metro': return 38;
    case 'tram': return 24;
    case 'bus':
    case 'tour_bus': return 28;
    case 'ferry': return 20;
    case 'water_taxi': return 26;
    default: return 24;
  }
}

export function canRideTransitLine(state: WorldContext, lineId: string): TransitRideCheck {
  const line = findTransitLine(state, lineId);
  if (line) {
    if (isUndergroundOnlyLine(line, state.tiles)) {
      return {
        ok: false,
        reason: 'This metro line stays underground. Try a surface, elevated, ferry, or aerial line for Cab View.',
      };
    }
    return { ok: true, isAerial: false };
  }
  const aerial = findAerialLine(state, lineId);
  if (aerial) {
    const svc = aerialService(aerial, state.tiles);
    if (svc === 'building') {
      return { ok: false, reason: 'Finish building both stations before riding this aerial line.' };
    }
    if (svc === 'no-power') {
      return { ok: false, reason: 'Connect both stations to electricity before riding this aerial line.' };
    }
    return { ok: true, isAerial: true };
  }
  return { ok: false, reason: 'That transit line no longer exists.' };
}

/** Lists all active rideable transit & aerial lines, prioritizing `civId ?? state.chosenCivId`. */
export function listRideableTransitLines(state: WorldContext, civId?: number): RideableTransitLineEntry[] {
  const prefer = civId ?? state.chosenCivId;
  const mine: RideableTransitLineEntry[] = [];
  const others: RideableTransitLineEntry[] = [];
  for (const l of state.transitLines ?? []) {
    if (!canRideTransitLine(state, l.id).ok) continue;
    const entry: RideableTransitLineEntry = {
      id: l.id,
      name: l.name?.trim() || `${TRANSIT_LABELS[l.mode] ?? l.mode} Line`,
      mode: l.mode,
      isAerial: false,
    };
    if (l.civId === prefer) mine.push(entry);
    else others.push(entry);
  }
  for (const al of state.aerialLines ?? []) {
    if (!canRideTransitLine(state, al.id).ok) continue;
    const entry: RideableTransitLineEntry = {
      id: al.id,
      name: al.name?.trim() || `${AERIAL_LABELS[al.kind] ?? al.kind} Line`,
      mode: al.kind,
      isAerial: true,
    };
    if (al.ownerCivId === prefer) mine.push(entry);
    else others.push(entry);
  }
  return mine.length > 0 ? mine : others;
}

const dot = (a: V3, b: V3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const norm = (a: V3): V3 => {
  const l = Math.hypot(a[0], a[1], a[2]);
  return l > 1e-8 ? [a[0] / l, a[1] / l, a[2] / l] : [0, 1, 0];
};

function orthogonalUp(up: V3, fwd: V3): V3 {
  const f = norm(fwd);
  const d = dot(up, f);
  const o: V3 = [up[0] - f[0] * d, up[1] - f[1] * d, up[2] - f[2] * d];
  const l = Math.hypot(o[0], o[1], o[2]);
  return l > 1e-6 ? [o[0] / l, o[1] / l, o[2] / l] : [0, 1, 0];
}

function groundYAt(state: WorldContext, x: number, z: number): number {
  const tx = Math.max(0, Math.min((state.tiles[0]?.length ?? 1) - 1, Math.floor(x)));
  const ty = Math.max(0, Math.min(state.tiles.length - 1, Math.floor(z)));
  const t = state.tiles[ty]?.[tx];
  if (!t) return WATER_Y;
  return Math.max(WATER_Y, (t.elevation ?? 0) * ELEV_UNIT);
}

export class TransitCityRide {
  public readonly lineId: string;
  public readonly vehicleIdx: number;
  public seatMode: TransitSeatMode = 'front';
  public paused = false;
  public worldCenter: V3 = [0, 0, 0];

  private readonly lineRide: LineRide;
  private initialized = false;
  private sx = 0;
  private sy = 0;
  private sz = 0;
  private shx = 1;
  private shz = 0;
  private prevX = 0;
  private prevZ = 0;
  private hasPrev = false;
  private estMph = 0;
  private pose: PerspectiveCameraPose | null = null;
  private telemetry: TransitRideTelemetry | null = null;

  constructor(lineId: string, vehicleIdx = 0) {
    this.lineId = lineId;
    this.vehicleIdx = Math.max(0, vehicleIdx);
    this.lineRide = new LineRide(lineId, this.vehicleIdx);
  }

  public toggleSeatMode(): TransitSeatMode {
    this.seatMode = this.seatMode === 'front' ? 'chase' : 'front';
    return this.seatMode;
  }

  /**
   * Advances cab camera smoothing & reads current live pose. Returns `false` if the line was removed or stopped running.
   */
  public step(
    state: WorldContext,
    sampler: LineSampler | null,
    height: UnitHeight | null,
    dt: number,
    rideDt: number
  ): boolean {
    const check = canRideTransitLine(state, this.lineId);
    if (!check.ok) return false;
    const isAerial = check.isAerial;
    const line = findTransitLine(state, this.lineId);
    const aerial = isAerial ? findAerialLine(state, this.lineId) : undefined;
    if (!line && !aerial) return false;

    const mode = line ? line.mode : aerial!.kind;
    const lineName = line?.name?.trim() || aerial?.name?.trim() || `${isAerial ? AERIAL_LABELS[aerial!.kind] : TRANSIT_LABELS[line!.mode]} Line`;
    const modeLabel = isAerial ? AERIAL_LABELS[aerial!.kind] : TRANSIT_LABELS[line!.mode];
    const modeIcon = isAerial ? AERIAL_ICONS[aerial!.kind] : (line!.mode === 'tour_bus' ? '🚍' : (TRANSIT_MODE_ICON[line!.mode] ?? '🚆'));

    const stepRideDt = this.paused ? 0 : Math.max(0, rideDt);
    let rawX = 0;
    let rawY = 0;
    let rawZ = 0;
    let rawHx = this.shx;
    let rawHz = this.shz;
    let haveRaw = false;

    const sampled: LinePose | null = sampler ? sampler(this.lineId, this.vehicleIdx) : null;
    if (sampled && Number.isFinite(sampled.x) && Number.isFinite(sampled.y) && Number.isFinite(sampled.z)) {
      rawX = sampled.x;
      rawY = sampled.y;
      rawZ = sampled.z;
      const hl = Math.hypot(sampled.hx, sampled.hz);
      if (hl > 1e-4) {
        rawHx = sampled.hx / hl;
        rawHz = sampled.hz / hl;
      }
      haveRaw = true;
    }

    // Keep LineRide running so fallback units/routes stay synchronized smoothly
    const ok = this.lineRide.step(state, sampler, height, Math.max(0, dt), stepRideDt, false);
    if (!ok) return false;

    if (!haveRaw) {
      rawX = this.lineRide.x;
      rawY = this.lineRide.y;
      rawZ = this.lineRide.z;
      if (this.hasPrev) {
        const vx = rawX - this.prevX;
        const vz = rawZ - this.prevZ;
        const vl = Math.hypot(vx, vz);
        if (vl > 1e-4) {
          rawHx = vx / vl;
          rawHz = vz / vl;
        }
      }
    }

    const nomMph = nominalCruiseMph(mode, isAerial);
    if (this.hasPrev && stepRideDt > 1e-4) {
      const dist = Math.hypot(rawX - this.prevX, rawZ - this.prevZ);
      const tilesPerSec = dist / stepRideDt;
      const rawMph = Math.max(nomMph * 0.4, Math.min(nomMph * 1.4, Math.round(tilesPerSec * 28)));
      this.estMph = this.estMph === 0 ? nomMph : this.estMph * 0.85 + rawMph * 0.15;
    }
    this.prevX = rawX;
    this.prevZ = rawZ;
    this.hasPrev = true;

    const safeDt = Math.max(0, Math.min(0.25, dt));
    if (!this.initialized) {
      this.sx = rawX;
      this.sy = rawY;
      this.sz = rawZ;
      this.shx = rawHx;
      this.shz = rawHz;
      this.initialized = true;
    } else if (!this.paused && safeDt > 0) {
      const posK = 1 - Math.exp(-POS_SMOOTH_RATE * safeDt);
      const hdgK = 1 - Math.exp(-HEADING_SMOOTH_RATE * safeDt);
      this.sx += (rawX - this.sx) * posK;
      this.sy += (rawY - this.sy) * posK;
      this.sz += (rawZ - this.sz) * posK;
      const nhx = this.shx + (rawHx - this.shx) * hdgK;
      const nhz = this.shz + (rawHz - this.shz) * hdgK;
      const hl = Math.hypot(nhx, nhz);
      if (hl > 1e-5) {
        this.shx = nhx / hl;
        this.shz = nhz / hl;
      }
    }

    const eyeH = cabEyeHeight(mode, isAerial);
    const pitchDrop = cabPitchDrop(mode, isAerial);
    this.worldCenter = [this.sx, this.sy + eyeH, this.sz];

    let pos: V3;
    let lookAt: V3;
    if (this.seatMode === 'chase') {
      const cx = this.sx - this.shx * CHASE_BACK;
      const cz = this.sz - this.shz * CHASE_BACK;
      const floorY = Math.max(WATER_Y + 0.08, groundYAt(state, cx, cz) + 0.12);
      const cy = Math.max(floorY, this.sy + CHASE_UP);
      pos = [cx, cy, cz];
      lookAt = [
        this.sx + this.shx * CHASE_LOOK_AHEAD,
        this.sy + eyeH * 0.7 - pitchDrop * 0.4,
        this.sz + this.shz * CHASE_LOOK_AHEAD,
      ];
    } else {
      const fx = this.sx + this.shx * FRONT_FWD_OFFSET;
      const fz = this.sz + this.shz * FRONT_FWD_OFFSET;
      const fy = Math.max(groundYAt(state, fx, fz) + 0.08, this.sy + eyeH);
      pos = [fx, fy, fz];
      lookAt = [
        fx + this.shx * FRONT_LOOK_AHEAD,
        fy - pitchDrop,
        fz + this.shz * FRONT_LOOK_AHEAD,
      ];
    }

    const fwd: V3 = [lookAt[0] - pos[0], lookAt[1] - pos[1], lookAt[2] - pos[2]];
    const up = orthogonalUp([0, 1, 0], fwd);

    this.pose = {
      pos,
      lookAt,
      up,
      fovDeg: cabFovDeg(mode),
      near: NEAR_CLIP,
      far: FAR_CLIP,
    };

    const gY = groundYAt(state, this.sx, this.sz);
    const aglFt = Math.max(0, Math.round((this.sy - gY) * 95));
    const altitudeLabel = mode === 'ferry' || mode === 'water_taxi' ? 'Sea level' : aglFt > 10 ? `${aglFt} ft AGL` : 'Grade';
    const mph = this.paused
      ? 0
      : this.estMph >= 2
        ? Math.round(this.estMph)
        : nominalCruiseMph(mode, isAerial);
    const totalLines = listRideableTransitLines(state, state.chosenCivId).length;

    this.telemetry = {
      lineId: this.lineId,
      lineName,
      modeLabel,
      modeIcon,
      mph,
      altitudeLabel,
      seatMode: this.seatMode,
      paused: this.paused,
      vehicleIdx: this.vehicleIdx,
      totalLines,
      isAerial,
    };
    return true;
  }

  public getCameraPose(): PerspectiveCameraPose | null {
    return this.pose;
  }

  public getTelemetry(): TransitRideTelemetry | null {
    return this.telemetry;
  }
}
