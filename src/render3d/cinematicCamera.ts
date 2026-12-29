/**
 * Cinematic Orbit / Scripted Flyover & Tilt-Shift configuration.
 *
 * Pure, zero-DOM module: discovers scenic waypoints across the player's city deterministically
 * and interpolates camera position, log-zoom, and continuous yaw sweep cleanly.
 */
import { MAP_SIZE, type CameraState, type StructureType, type WorldContext } from '../types.ts';
import { getCameraRotation } from '../render/isoMath.ts';
import { viewGridToWorld, worldToViewGrid } from './isoCamera.ts';

export interface FlyoverWaypoint {
  id: string;
  label: string;
  x: number;
  y: number;
  zoom: number;
  yawOffset: number;
  dwellSec: number;
  travelSec: number;
}

export interface TiltShiftOptions {
  enabled: boolean;
  focusPct: number;
  bandPct: number;
  blurPx: number;
}

export type TiltShiftPresetId = 'miniature' | 'subtle' | 'macro';

export const TILT_SHIFT_PRESETS: Record<TiltShiftPresetId, Omit<TiltShiftOptions, 'enabled'>> = {
  miniature: { focusPct: 50, bandPct: 36, blurPx: 4.5 },
  subtle: { focusPct: 50, bandPct: 52, blurPx: 2.5 },
  macro: { focusPct: 50, bandPct: 24, blurPx: 7 },
};

export const DEFAULT_TILT_SHIFT_OPTS: Omit<TiltShiftOptions, 'enabled'> = {
  focusPct: 50,
  bandPct: 40,
  blurPx: 4,
};

/**
 * Converts a focus center (`focusPct`, 0..100) and sharp band width (`bandPct`, 0..100)
 * into normalized gradient stop positions `[topClear, botClear]` in `[0.04, 0.96]`.
 * Default `focusPct=50, bandPct=40` returns exact `{ topClear: 0.3, botClear: 0.7 }`.
 */
export function tiltShiftGradientStops(focusPct = 50, bandPct = 40): { topClear: number; botClear: number } {
  const focus = Math.max(10, Math.min(90, Number.isFinite(focusPct) ? focusPct : 50));
  const half = Math.max(6, Math.min(44, (Number.isFinite(bandPct) ? bandPct : 40) * 0.5));
  const top = Math.max(0.04, Math.min(0.92, (focus - half) / 100));
  const bot = Math.max(top + 0.04, Math.min(0.96, (focus + half) / 100));
  return { topClear: Number(top.toFixed(4)), botClear: Number(bot.toFixed(4)) };
}

const WATERFRONT_STRUCTURES: ReadonlySet<StructureType> = new Set([
  'marina_berth',
  'arcade_pier',
  'shore_boardwalk',
  'yacht_club',
  'cargo_seaport',
  'ferry_terminal',
  'bridge',
]);

const LANDMARK_PRIORITY: ReadonlyArray<StructureType> = [
  'wonder',
  'roller_coaster',
  'stadium',
  'opera_house',
  'neon_casino',
  'botanical_conservatory',
  'convention_center',
  'reserve_lodge',
  'coastal_aquarium',
  'observation_tower',
  'ferris_wheel',
  'ski_resort',
  'hilltop_observatory',
  'fusion_reactor',
  'broadcast_tower',
];

const TRANSIT_HUB_STRUCTURES: ReadonlySet<StructureType> = new Set([
  'grand_central',
  'transit_depot',
  'regional_airport',
  'international_airport',
  'train_station',
  'metro_station',
]);

function tileToIsoCam(x: number, y: number, rot = 0): { cx: number; cy: number } {
  const [rx, ry] = worldToViewGrid(x, y, rot);
  return { cx: (rx - ry) * 24, cy: (rx + ry) * 12 };
}

function isoCamToTile(cx: number, cy: number, rot = 0): { x: number; y: number } {
  const a = cx / 24;
  const b = cy / 12;
  const rx = (a + b) * 0.5;
  const ry = (b - a) * 0.5;
  const [x, y] = viewGridToWorld(rx, ry, rot);
  return { x, y };
}

function easeInOutCos(t: number): number {
  return 0.5 - 0.5 * Math.cos(Math.PI * Math.max(0, Math.min(1, t)));
}

function distTiles(ax: number, ay: number, bx: number, by: number): number {
  return Math.hypot(ax - bx, ay - by);
}

/**
 * Deterministically builds 3..6 scenic flyover stops across the player's city.
 * Skips waypoints closer than 8 tiles so every stop highlights a distinct district or vista.
 */
export function buildFlyoverWaypoints(state: WorldContext): FlyoverWaypoint[] {
  const civId = state.chosenCivId;
  const chosen = state.civs.find((c) => c.id === civId) ?? state.civs[0];
  const cap = chosen?.capital ?? { x: Math.floor(MAP_SIZE / 2), y: Math.floor(MAP_SIZE / 2) };

  let sumX = 0;
  let sumY = 0;
  let builtCount = 0;
  let bestSkylineScore = -1;
  let skylineCoord = { x: cap.x, y: cap.y };
  let waterfrontCoord: { x: number; y: number } | null = null;
  let waterfrontScore = -1;
  let landmarkCoord: { x: number; y: number } | null = null;
  let landmarkRank = 999;
  let landmarkLabel = 'Signature Landmark';
  let hubCoord: { x: number; y: number } | null = null;

  const h = state.tiles.length;
  for (let y = 0; y < h; y++) {
    const row = state.tiles[y];
    if (!row) continue;
    for (let x = 0; x < row.length; x++) {
      const t = row[x];
      if (!t || t.structure === 'none' || t.buildProgress < 80) continue;
      if (t.multiTileOrigin && (t.multiTileOrigin.x !== x || t.multiTileOrigin.y !== y)) continue;
      if (t.ownerCivId !== civId && t.ownerCivId !== null) continue;
      if (t.ownerCivId === civId) {
        sumX += x;
        sumY += y;
        builtCount++;
      }

      const skScore = (t.level ?? 1) * 10 + (t.zoneDensity ?? 0) * 8 + (t.zone === 'commercial' || t.zone === 'mixed' ? 6 : 0);
      if (skScore > bestSkylineScore && (t.zone === 'commercial' || t.zone === 'mixed' || t.zone === 'residential' || t.structure === 'town_hall')) {
        bestSkylineScore = skScore;
        skylineCoord = { x, y };
      }

      if (WATERFRONT_STRUCTURES.has(t.structure)) {
        const ws = t.structure === 'marina_berth' || t.structure === 'arcade_pier' || t.structure === 'yacht_club' ? 3 : t.structure === 'cargo_seaport' ? 2 : 1;
        if (ws > waterfrontScore) {
          waterfrontScore = ws;
          waterfrontCoord = { x, y };
        }
      }

      const lIdx = LANDMARK_PRIORITY.indexOf(t.structure);
      if (lIdx >= 0 && lIdx < landmarkRank) {
        landmarkRank = lIdx;
        landmarkCoord = { x, y };
        landmarkLabel =
          t.structure === 'roller_coaster'
            ? 'Coaster Boardwalk'
            : t.structure === 'reserve_lodge' || t.structure === 'coastal_aquarium'
              ? 'Nature Reserve'
              : t.structure === 'wonder'
                ? 'Grand Wonder'
                : t.structure === 'botanical_conservatory'
                  ? 'Botanical Hall'
                  : 'Landmark Vista';
      }

      if (!hubCoord && TRANSIT_HUB_STRUCTURES.has(t.structure) && distTiles(x, y, skylineCoord.x, skylineCoord.y) >= 10) {
        hubCoord = { x, y };
      }
    }
  }

  const centroid =
    builtCount > 0 ? { x: sumX / builtCount, y: sumY / builtCount } : { x: cap.x, y: cap.y };

  const stops: FlyoverWaypoint[] = [];
  const pushDistinct = (wp: FlyoverWaypoint, minDist = 8): void => {
    if (stops.length >= 6) return;
    if (wp.id !== 'panorama' && stops.some((s) => distTiles(s.x, s.y, wp.x, wp.y) < minDist)) return;
    stops.push(wp);
  };

  pushDistinct({
    id: 'downtown',
    label: 'Downtown Skyline',
    x: skylineCoord.x,
    y: skylineCoord.y,
    zoom: 1.55,
    yawOffset: 0.18,
    dwellSec: 4.5,
    travelSec: 4.5,
  });

  if (landmarkCoord) {
    pushDistinct({
      id: 'landmark',
      label: landmarkLabel,
      x: landmarkCoord.x,
      y: landmarkCoord.y,
      zoom: 1.7,
      yawOffset: -0.22,
      dwellSec: 4.5,
      travelSec: 4.5,
    });
  }

  if (waterfrontCoord) {
    pushDistinct({
      id: 'waterfront',
      label: 'Waterfront & Marina',
      x: waterfrontCoord.x,
      y: waterfrontCoord.y,
      zoom: 1.45,
      yawOffset: 0.35,
      dwellSec: 4.5,
      travelSec: 4.5,
    });
  }

  if (hubCoord) {
    pushDistinct({
      id: 'transit_hub',
      label: 'Transit Corridor',
      x: hubCoord.x,
      y: hubCoord.y,
      zoom: 1.4,
      yawOffset: -0.3,
      dwellSec: 4.0,
      travelSec: 4.5,
    });
  }

  // Ensure a rich tour even on a fresh town by adding scenic flanking vistas around the capital
  if (stops.length < 3) {
    pushDistinct(
      {
        id: 'capital_east',
        label: 'Harbor Approach',
        x: Math.min(MAP_SIZE - 4, cap.x + 12),
        y: Math.min(MAP_SIZE - 4, cap.y + 8),
        zoom: 1.25,
        yawOffset: 0.4,
        dwellSec: 4.0,
        travelSec: 4.0,
      },
      6
    );
  }

  pushDistinct(
    {
      id: 'panorama',
      label: 'Citywide Panorama',
      x: centroid.x,
      y: centroid.y,
      zoom: 0.72,
      yawOffset: 0.65,
      dwellSec: 6.0,
      travelSec: 5.0,
    },
    0
  );

  return stops;
}

export interface FlyoverStepResult {
  active: boolean;
  yaw: number;
  label: string;
  index: number;
  total: number;
}

export class CinematicFlyover {
  public waypoints: FlyoverWaypoint[] = [];
  public isActive = false;
  public paused = false;
  public currentStopIndex = 0;

  private phase: 'travel' | 'dwell' = 'travel';
  private phaseSec = 0;
  private fromX = 0;
  private fromY = 0;
  private fromZoom = 1.38;
  private fromYaw = 0;
  private yaw = 0;

  public get stopCount(): number {
    return this.waypoints.length;
  }

  public get currentLabel(): string {
    return this.waypoints[this.currentStopIndex]?.label ?? '';
  }

  public start(state: WorldContext, startCam?: { x: number; y: number; zoom: number; rotation?: number }): boolean {
    const stops = buildFlyoverWaypoints(state);
    if (stops.length === 0) return false;
    this.waypoints = stops;
    this.currentStopIndex = 0;
    this.isActive = true;
    this.paused = false;
    this.phase = 'travel';
    this.phaseSec = 0;
    if (startCam) {
      const rot = (((startCam.rotation ?? 0) % 4) + 4) % 4;
      const t = isoCamToTile(startCam.x, startCam.y, rot);
      this.fromX = t.x;
      this.fromY = t.y;
      this.fromZoom = Math.max(0.35, startCam.zoom);
    } else {
      this.fromX = stops[0].x;
      this.fromY = stops[0].y;
      this.fromZoom = stops[0].zoom;
      this.phase = 'dwell';
    }
    this.fromYaw = 0;
    this.yaw = 0;
    return true;
  }

  public stop(): void {
    this.isActive = false;
    this.paused = false;
    this.yaw = 0;
  }

  private beginLegTo(nextIdx: number, curX: number, curY: number, curZoom: number): void {
    this.currentStopIndex = ((nextIdx % this.waypoints.length) + this.waypoints.length) % this.waypoints.length;
    this.fromX = curX;
    this.fromY = curY;
    this.fromZoom = Math.max(0.35, curZoom);
    this.fromYaw = this.yaw;
    this.phase = 'travel';
    this.phaseSec = 0;
  }

  public nextStop(cam?: CameraState): void {
    if (!this.isActive || this.waypoints.length === 0) return;
    const rot = cam ? getCameraRotation(cam) : 0;
    const t = cam ? isoCamToTile(cam.x, cam.y, rot) : { x: this.waypoints[this.currentStopIndex].x, y: this.waypoints[this.currentStopIndex].y };
    this.beginLegTo(this.currentStopIndex + 1, t.x, t.y, cam?.zoom ?? this.fromZoom);
  }

  public prevStop(cam?: CameraState): void {
    if (!this.isActive || this.waypoints.length === 0) return;
    const rot = cam ? getCameraRotation(cam) : 0;
    const t = cam ? isoCamToTile(cam.x, cam.y, rot) : { x: this.waypoints[this.currentStopIndex].x, y: this.waypoints[this.currentStopIndex].y };
    this.beginLegTo(this.currentStopIndex - 1, t.x, t.y, cam?.zoom ?? this.fromZoom);
  }

  public step(dt: number, cam: CameraState, reducedMotion = false): FlyoverStepResult {
    if (!this.isActive || this.waypoints.length === 0) {
      return { active: false, yaw: 0, label: '', index: 0, total: 0 };
    }
    const rot = getCameraRotation(cam);
    const wp = this.waypoints[this.currentStopIndex];
    if (!this.paused && dt > 0) {
      this.phaseSec += Math.min(0.25, dt);
    }

    if (reducedMotion) {
      const iso = tileToIsoCam(wp.x, wp.y, rot);
      cam.x = iso.cx;
      cam.y = iso.cy;
      cam.zoom = wp.zoom;
      this.yaw = 0;
      if (this.phaseSec >= Math.max(4, wp.dwellSec)) {
        this.phaseSec = 0;
        this.currentStopIndex = (this.currentStopIndex + 1) % this.waypoints.length;
      }
      return {
        active: true,
        yaw: 0,
        label: this.waypoints[this.currentStopIndex].label,
        index: this.currentStopIndex,
        total: this.waypoints.length,
      };
    }

    if (this.phase === 'travel') {
      const u = Math.min(1, this.phaseSec / Math.max(0.5, wp.travelSec));
      const e = easeInOutCos(u);
      const tx = this.fromX + (wp.x - this.fromX) * e;
      const ty = this.fromY + (wp.y - this.fromY) * e;
      const logZoom = Math.log(Math.max(0.35, this.fromZoom)) * (1 - e) + Math.log(Math.max(0.35, wp.zoom)) * e;
      const iso = tileToIsoCam(tx, ty, rot);
      cam.x = iso.cx;
      cam.y = iso.cy;
      cam.zoom = Math.exp(logZoom);
      this.yaw = this.fromYaw + (wp.yawOffset - this.fromYaw) * e;
      if (u >= 1) {
        this.phase = 'dwell';
        this.phaseSec = 0;
      }
    } else {
      const iso = tileToIsoCam(wp.x, wp.y, rot);
      cam.x = iso.cx;
      cam.y = iso.cy;
      cam.zoom = wp.zoom;
      const u = Math.min(1, this.phaseSec / Math.max(1, wp.dwellSec));
      // Gentle slow orbit during each dwell so the vista breathes
      this.yaw = wp.yawOffset + u * 0.24;
      if (u >= 1) {
        this.beginLegTo(this.currentStopIndex + 1, wp.x, wp.y, wp.zoom);
      }
    }

    return {
      active: true,
      yaw: this.yaw,
      label: wp.label,
      index: this.currentStopIndex,
      total: this.waypoints.length,
    };
  }
}
