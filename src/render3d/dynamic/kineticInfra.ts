/**
 * Real-time 60 FPS 3D kinetic urban & maritime infrastructure animations (`KineticInfra3D`):
 *  - Spinning Wind Turbines (`wind_turbine`): sleek 3-blade fiberglass rotors with red safety tips
 *    spinning in the `v-y` plane facing `+u`, speed-scaled by nearby `state.weatherCells` wind/storms;
 *    derelict/damaged/burning turbines freeze with a broken 2-blade rotor.
 *  - Offshore Wind Farms (`offshore_wind`): the same rotor pool and wind speed as the land turbine, scaled up per
 *    turbine (`OffshoreSite.k`) and mounted on the hubs the chunk geometry builds (`offshoreTurbineSites`), so a
 *    farm adds no pool, no draw call and no per-frame allocation. Boarded farms freeze with the broken rotor.
 *  - Era-3 Farm Windmills (`farm`): 4-arm wooden lattice & cream canvas sail wheels spinning around
 *    `+v` (`u-y` plane), scaled by wind speed and frozen when boarded/burning.
 *  - Working Port Gantry Cranes (`cargo_seaport`, `quay`) & `titan_foundry` Overhead Bridge Crane:
 *    4-phase hoist / traverse / lower / release cargo container cycles on twin seaport cranes and
 *    port harbour cranes, plus heavy molten-iron ladle traversal & center-trough pouring on the
 *    Titan Foundry (strictly dark-lot compliant when unpowered/boarded/blockaded).
 *  - Smooth-Lifting Bascule Drawbridges (`drawbridge` & `bridgeKind === 'drawbridge'`):
 *    Two-stage maritime interlock sequence: red/white warning barrier gates swing 88° → 0° with
 *    alternating powered red flashers, then twin solid 3D steel bascule leaves lift 0° → 52°
 *    with smooth ease-in-out cubic; reverses cleanly (leaves down first, then gates up).
 *  - Animated Park, Plaza & Civic Fountains:
 *    Parabolic arcing water jets, dancing central water crown, and expanding translucent basin
 *    ripple rings with soft aqua night uplight shimmer (`aInstLit`-gated), shut off in freezing
 *    snowy winters or on unpowered/boarded lots.
 *
 * Performance discipline:
 *  - Pre-allocated `InstancedMesh` pools (`DynamicDrawUsage` + `markUsedRange` prefix uploads).
 *  - Zero per-frame heap allocations in the hot update loop.
 *  - Zero draw calls & zero visible meshes when idle, empty, or `cullR <= 0`.
 */
import * as THREE from 'three';
import type { WorldState } from '../../sim/engine.ts';
import { getMultiTileSize, getStructureDensityTier, isMultiTilePrimary } from '../../sim/constants.ts';
import { isAbandonedLook } from '../../sim/vacancy.ts';
import { MAP_SIZE, type DistrictArchTheme, type StructureType, type Tile, type WeatherCell } from '../../types.ts';
import { getTerrainMeshCache } from '../../render/sprites.ts';
import { tileStyleEra } from '../../render/styleEra.ts';
import { rgb, shade, type RGB, type V3 } from '../geoKit.ts';
import { WATER_Y, hash01, isWaterTile, tileBaseY } from '../coords3d.ts';
import { getNightUniform, getTimeUniform, getWindUniform, patchSideShade } from '../materials3d.ts';
import { hasWinterIceRink } from '../buildings/seasonProps.ts';
import { pocketParkStyleIndex } from '../buildings/waterfrontParkStyles.ts';
import { markUsedRange } from '../instanceUpload.ts';
import { getBridgeDeckHeightWithInfo, getBridgeSpanInfo, type BridgeSpanInfo } from '../roads/splines.ts';
import {
  DRAWBRIDGE_HINGE_U,
  type DrawbridgeLeafSeat,
  clearDrawbridgeLiftPhases,
  drawbridgeLeafRun,
  drawbridgeLeafSeat,
  clearDrawbridgeVehicles,
  isDrawbridgeLeafOccupied,
  setDrawbridgeLeafTile,
  setDrawbridgeLiftPhase,
} from './drawbridgeState.ts';

export function shouldFloodDamClose(stormNear: boolean, seaLevelCm: number): boolean {
  return stormNear || (Number.isFinite(seaLevelCm) && seaLevelCm >= 60);
}
import { lotLocalToWorld, resolveRideLotFrame, type RideLotFrame } from '../buildings/ridePaths.ts';
import { P, SIDE_N, localSides, resolveStyle, waterWorldSides, type Frame, type Lot } from '../buildings/kit.ts';
import { lotDistrict } from '../buildings/districtStyle.ts';
import { describeCatalogLook, pickVariant } from '../buildings/registry.ts';
import { casinoVariantAt } from '../buildings/nightlife.ts';
import { offshoreTurbineSites, type OffshoreSite } from '../buildings/cleanTech/plants.ts';
import { effectiveDesignSeed, seededR } from '../buildings/designSeed.ts';
import type { DynamicEmitter } from './types.ts';

export const KINETIC_INFRA_CFG = {
  // Land turbines plus offshore farms (up to two big rotors per 2x2 farm) share these pools
  turbine3Cap: 384,
  turbine2Cap: 96,
  windmillCap: 256,
  gantryTrolleyCap: 192,
  craneSpreaderCap: 192,
  cableCap: 512,
  containerCap: 192,
  foundryTrolleyCap: 32,
  foundryLadleCap: 32,
  foundryPourCap: 32,
  drawbridgeLeafCap: 128,
  drawbridgeLeafLongCap: 128,
  drawbridgeGateCap: 256,
  drawbridgePostCap: 256,
  fountainJetCap: 3072,
  fountainRippleCap: 512,
  floodDamGateCap: 64,
  pumpjackCap: 128,
  refineryFlareCap: 64,
  coalSheaveCap: 192,
  iceSkaterCap: 256,
  beachSwimmerCap: 96,
  cafePatronCap: 192,
  /** Minimum seconds between full-map rescans of the same world (see `LIVING_WORLD_RESCAN`). */
  rescanSec: 2.5,
  drawbridgeSlewRate: 0.42,
} as const;

/* ========================================================================================== */
/* Shared living-world rescan scheduling                                                      */
/* ========================================================================================== */
//
// Kinetic infra, landmarks, street life and tourism vehicles each cache a whole-map scan (3-21 ms each on a
// 288² metropolis). They used to rescan on every `renderDirtyVersion` bump (which includes construction-progress
// marks, ~75 bumps per 10 s) with a 0.4 s throttle, often all in the same frame: 30-45 ms spikes while scrolling.
// The shared gate below:
//  - keys rescans on `structureDirtyVersion` (skips pure construction-progress marks); a system that skipped
//    unfinished sites lists them on the gate's watch list, and a progress-only change rescans only once one of
//    those sites has reached its threshold (so a finished wind turbine / zoo still starts animating);
//  - throttles to one rescan per `minIntervalSec` (2.5 s, like pedestrians) on a monotonic clock, so a frozen
//    animation clock (`freezeTime`) no longer rescans on every dirty frame;
//  - honours `deferRebuild` (chunk rebuilt / camera panning this frame) unless the last scan is very old;
//  - takes a per-frame token from `RescanFrameBudget` so at most one of the systems rescans per frame;
//  - always rescans at once for a never-scanned system, after `invalidate()` or for a new world/tile grid.

export const LIVING_WORLD_RESCAN = {
  /** Minimum seconds between two rescans of the same world (pedestrians use the same 2.5 s). */
  minIntervalSec: 2.5,
  /** A pending rescan that `deferRebuild` has held back this long runs anyway (budget token permitting). */
  maxDeferSec: 10,
  /** Small animated detail (people, small vehicles, tiny moving parts) never runs beyond this radius. */
  smallDetailMaxR: 112,
  /** At far building LOD (`farLod`), small detail that is kept at all is capped to this radius. */
  farSmallDetailR: 64,
} as const;

/** One per frame, shared by the living-world systems (built by `DynamicLayer3D.update`). */
export interface RescanFrameBudget {
  /** Monotonic wall-clock seconds (`performance.now()`); keeps running when the animation clock is frozen. */
  nowSec: number;
  /** Set by the first system that runs a full-map rescan this frame; later systems wait for the next frame. */
  used: boolean;
}

export interface RescanDecisionInput {
  /** The system holds a scan of the current world (false: first frame, after invalidate(), new tile grid). */
  scanned: boolean;
  /** `structureDirtyVersion` moved since the last scan. */
  structureDirty: boolean;
  /** A watched unfinished site reached its threshold since the last scan (construction-progress marks). */
  progressDirty: boolean;
  /** Monotonic seconds since the last scan. */
  sinceLastScanSec: number;
  minIntervalSec: number;
  maxDeferSec: number;
  /** Chunk rebuilt / deferred chunk sync / camera interaction / urgent chunks this frame. */
  deferRebuild: boolean;
  /** No other living-world system has rescanned this frame. */
  budgetFree: boolean;
}

/** Pure rescan decision shared by the living-world systems (see the section comment above). */
export function shouldRescan(i: RescanDecisionInput): boolean {
  if (!i.scanned) return true;
  if (!i.structureDirty && !i.progressDirty) return false;
  if (!i.budgetFree) return false;
  if (i.sinceLastScanSec < i.minIntervalSec) return false;
  if (i.deferRebuild && i.sinceLastScanSec < i.maxDeferSec) return false;
  return true;
}

/** Radius inside which small animated detail runs: `cullR` capped, tighter at far LOD. */
export function smallDetailRadius(cullR: number, farLod: boolean): number {
  const cap = farLod ? LIVING_WORLD_RESCAN.farSmallDetailR : LIVING_WORLD_RESCAN.smallDetailMaxR;
  return Math.min(Math.max(0, cullR), cap);
}

interface RescanWorldRef {
  tiles: Tile[][];
  renderDirtyVersion?: number;
  structureDirtyVersion?: number;
}

/**
 * Per-system rescan bookkeeping. `check()` returns true when the caller must rescan now and records that scan
 * (versions, clock, budget token, cleared watch list); the caller then rescans and calls `watch()` for every
 * unfinished site it skipped.
 */
export class RescanGate {
  private scannedTiles: unknown = null;
  private scannedState: unknown = null;
  private scannedStructVer = -1;
  private checkedRenderVer = -1;
  private progressReady = false;
  private lastScanClock = -Infinity;
  private lastClock = -Infinity;
  private readonly watched: number[] = [];
  /** Number of full scans run (tests / perf probes). */
  public scanCount = 0;

  constructor(
    /** `buildProgress` at which a watched site counts as ready (100 = finished). */
    private readonly readyProgress = 100,
    private readonly minIntervalSec: number = LIVING_WORLD_RESCAN.minIntervalSec,
    /** Also treat a different `WorldState` object (same tiles) as a new world. */
    private readonly trackStateRef = false
  ) {}

  public invalidate(): void {
    this.scannedTiles = null;
    this.scannedState = null;
    this.scannedStructVer = -1;
    this.checkedRenderVer = -1;
    this.progressReady = false;
    this.lastScanClock = -Infinity;
    this.watched.length = 0;
  }

  /** True when the last scan was of this world (same state / tiles refs). */
  public isSameWorld(state: RescanWorldRef): boolean {
    return this.scannedTiles === state.tiles && (!this.trackStateRef || this.scannedState === state);
  }

  /** Record an unfinished site (packed `ty * MAP_SIZE + tx`) skipped by the scan that `check()` just started. */
  public watch(tx: number, ty: number): void {
    this.watched.push(ty * MAP_SIZE + tx);
  }

  public get watchedCount(): number {
    return this.watched.length;
  }

  /**
   * @param timeSec animation clock; used as the clock only when no `budget` is given (standalone / tests).
   */
  public check(
    state: RescanWorldRef,
    timeSec: number,
    deferRebuild = false,
    budget?: RescanFrameBudget | null
  ): boolean {
    const raw = budget ? budget.nowSec : timeSec;
    const clock = Number.isFinite(raw) ? raw : 0;
    // Monotonic guard: a clock that went backwards (reload, time slider in tests) restarts the throttle window.
    if (clock < this.lastClock) this.lastScanClock = -Infinity;
    this.lastClock = clock;

    const renderVer = state.renderDirtyVersion ?? 0;
    const structVer = state.structureDirtyVersion ?? renderVer;
    const scanned = this.isSameWorld(state);
    const structureDirty = structVer !== this.scannedStructVer;
    if (scanned && !this.progressReady && renderVer !== this.checkedRenderVer) {
      this.checkedRenderVer = renderVer;
      this.progressReady = this.anyWatchedReady(state.tiles);
    }
    const go = shouldRescan({
      scanned,
      structureDirty,
      progressDirty: this.progressReady,
      sinceLastScanSec: clock - this.lastScanClock,
      minIntervalSec: this.minIntervalSec,
      maxDeferSec: LIVING_WORLD_RESCAN.maxDeferSec,
      deferRebuild,
      budgetFree: !budget || !budget.used,
    });
    if (!go) return false;
    this.scannedTiles = state.tiles;
    this.scannedState = state;
    this.scannedStructVer = structVer;
    this.checkedRenderVer = renderVer;
    this.progressReady = false;
    this.lastScanClock = clock;
    this.watched.length = 0;
    this.scanCount++;
    if (budget) budget.used = true;
    return true;
  }

  private anyWatchedReady(tiles: Tile[][]): boolean {
    const w = this.watched;
    for (let i = 0; i < w.length; i++) {
      const k = w[i];
      const t = tiles[(k / MAP_SIZE) | 0]?.[k % MAP_SIZE];
      if (!t || t.buildProgress >= this.readyProgress) return true;
    }
    return false;
  }
}

export interface KineticActiveCounts {
  windTurbines: number;
  windmills: number;
  gantryCranes: number;
  drawbridgeLeaves: number;
  fountains: number;
}

export interface DrawbridgeKinematics {
  /** Barrier gate angle above horizontal in radians (`88°` open/upright → `0°` closed/blocking). */
  gateAngleRad: number;
  /** Bascule leaf elevation angle in radians (`0°` closed/flat → `52°` fully open). */
  leafAngleRad: number;
  /** True while gates are lowering/lowered or leaves are lifted (`openProgress > 0.01`). */
  lightsActive: boolean;
  /** Alternating left/right warning flasher phase (`0` or `1`). */
  lampPhase: 0 | 1;
}

const GATE_OPEN_RAD = (88 * Math.PI) / 180;
const LEAF_OPEN_RAD = (52 * Math.PI) / 180;

const CONTAINER_HEX: readonly string[] = [
  '#b8442f',
  '#2f5f9c',
  '#d0822f',
  '#3d8a52',
  '#e0ddd5',
  '#2f8a8a',
  '#8c3a5a',
  '#c9b23a',
];

const QUAY_CRANE_ACCENTS: readonly string[] = ['#e0a030', '#2f3a44', '#e8e2d6'];

const FOUNTAIN_STRUCTURES: ReadonlySet<StructureType> = new Set([
  'park',
  'town_hall',
  'mayors_manor',
  'campus_quad',
  'museum',
  'opera_house',
  'botanical_dome',
  'art_museum',
  'theme_park_gate',
  'market',
  'neon_casino',
]);

/** Structures the rescan turns into animations once finished (watched while under construction). */
const KINETIC_STRUCTURES: ReadonlySet<StructureType> = new Set<StructureType>([
  'wind_turbine',
  'offshore_wind',
  'farm',
  'cargo_seaport',
  'quay',
  'gantry_crane',
  'rail_transfer_yard',
  'titan_foundry',
  'flood_dam',
  'oil_derrick',
  'refinery',
  'coal_mine',
  ...FOUNTAIN_STRUCTURES,
]);

/* ========================================================================================== */
/* Pure Exported Kinematics & Wind Helpers                                                    */
/* ========================================================================================== */

function clamp01(v: number): number {
  return v <= 0 ? 0 : v >= 1 ? 1 : v;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp01((x - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
}

/**
 * Wind speed multiplier at world `(wx, wz)` driven by nearby `state.weather` cells:
 * baseline `1.0`, boosted up to `~1.4×` near `rain`, `~2.2×` near `storm`, `~2.35×` near `tornado`.
 */
export function windSpeedFactor(
  state: { weather?: readonly WeatherCell[]; weatherCells?: readonly WeatherCell[] },
  wx: number,
  wz: number
): number {
  let mult = 1.0;
  const cells = state.weather ?? state.weatherCells;
  if (cells && cells.length > 0) {
    for (let i = 0; i < cells.length; i++) {
      const cell = cells[i];
      const radius = Math.max(1, cell.radius || 8);
      const dist = Math.hypot(wx - cell.x, wz - cell.y);
      const influence = Math.max(0, 1 - dist / (radius * 1.5));
      if (influence <= 0) continue;
      if (cell.type === 'tornado') mult += 1.35 * influence;
      else if (cell.type === 'storm') mult += 1.2 * influence;
      else if (cell.type === 'rain') mult += 0.4 * influence;
      else if (cell.type === 'solar_blessing') mult += 0.1 * influence;
    }
  }
  return Math.max(0.5, Math.min(2.4, mult));
}

/**
 * Pure two-stage bascule drawbridge interlock kinematics from `openProgress ∈ [0, 1]`:
 *  - `0.00 → 0.25`: Warning barrier gates swing down `88° → 0°`, leaves stay flat at `0°`.
 *  - `0.25 → 1.00`: Gates stay horizontal (`0°`), twin steel bascule leaves lift `0° → 52°` (ease-in-out).
 * Reversing `1 → 0` naturally lowers the leaves to `0°` first, then raises the gates back to `88°`.
 */
export function drawbridgeKinematics(openProgress: number, timeSec = 0): DrawbridgeKinematics {
  const p = clamp01(openProgress);
  const gateFrac = smoothstep(0.0, 0.25, p);
  const leafFrac = smoothstep(0.25, 1.0, p);
  return {
    gateAngleRad: (1 - gateFrac) * GATE_OPEN_RAD,
    leafAngleRad: leafFrac * LEAF_OPEN_RAD,
    lightsActive: p > 0.01,
    lampPhase: (Math.floor(Math.max(0, timeSec) * 3.2) & 1) as 0 | 1,
  };
}

/* ========================================================================================== */
/* Procedural Geometry Builder                                                                */
/* ========================================================================================== */

interface KinGeoBuilder {
  pos: number[];
  nor: number[];
  col: number[];
  emis: number[];
  tint: number[];
}

function makeBuilder(): KinGeoBuilder {
  return { pos: [], nor: [], col: [], emis: [], tint: [] };
}

function pushTri(b: KinGeoBuilder, p0: V3, p1: V3, p2: V3, c: RGB, e = 0, t = 0): void {
  const ux = p1[0] - p0[0], uy = p1[1] - p0[1], uz = p1[2] - p0[2];
  const vx = p2[0] - p0[0], vy = p2[1] - p0[1], vz = p2[2] - p0[2];
  let nx = uy * vz - uz * vy;
  let ny = uz * vx - ux * vz;
  let nz = ux * vy - uy * vx;
  const len = Math.hypot(nx, ny, nz) || 1;
  nx /= len;
  ny /= len;
  nz /= len;
  b.pos.push(p0[0], p0[1], p0[2], p1[0], p1[1], p1[2], p2[0], p2[1], p2[2]);
  for (let i = 0; i < 3; i++) {
    b.nor.push(nx, ny, nz);
    b.col.push(c[0], c[1], c[2]);
    b.emis.push(e);
    b.tint.push(t);
  }
}

function pushQuad(b: KinGeoBuilder, p0: V3, p1: V3, p2: V3, p3: V3, c: RGB, e = 0, t = 0): void {
  pushTri(b, p0, p1, p2, c, e, t);
  pushTri(b, p0, p2, p3, c, e, t);
}

function pushBox(
  b: KinGeoBuilder,
  cx: number,
  y0: number,
  cz: number,
  sx: number,
  sy: number,
  sz: number,
  c: RGB,
  opts: { e?: number; t?: number; top?: RGB; side?: RGB; bot?: RGB } = {}
): void {
  const hx = sx * 0.5, hz = sz * 0.5, y1 = y0 + sy;
  const p000: V3 = [cx - hx, y0, cz - hz], p100: V3 = [cx + hx, y0, cz - hz];
  const p110: V3 = [cx + hx, y0, cz + hz], p010: V3 = [cx - hx, y0, cz + hz];
  const p001: V3 = [cx - hx, y1, cz - hz], p101: V3 = [cx + hx, y1, cz - hz];
  const p111: V3 = [cx + hx, y1, cz + hz], p011: V3 = [cx - hx, y1, cz + hz];
  const e = opts.e ?? 0;
  const t = opts.t ?? 0;
  const top = opts.top ?? c;
  const side = opts.side ?? shade(c, 0.9);
  const bot = opts.bot ?? shade(side, 0.78);
  pushQuad(b, p001, p011, p111, p101, top, e, t);
  pushQuad(b, p010, p110, p111, p011, side, e, t);
  pushQuad(b, p100, p000, p001, p101, side, e, t);
  pushQuad(b, p110, p100, p101, p111, side, e, t);
  pushQuad(b, p000, p010, p011, p001, side, e, t);
  pushQuad(b, p000, p100, p110, p010, bot, e, t);
}

function pushCylinderY(
  b: KinGeoBuilder,
  cx: number,
  y0: number,
  cz: number,
  rBot: number,
  rTop: number,
  h: number,
  c: RGB,
  seg = 8,
  e = 0,
  t = 0,
  topCol?: RGB
): void {
  const y1 = y0 + h;
  for (let i = 0; i < seg; i++) {
    const a0 = (i / seg) * Math.PI * 2;
    const a1 = ((i + 1) / seg) * Math.PI * 2;
    const p0: V3 = [cx + Math.cos(a0) * rBot, y0, cz + Math.sin(a0) * rBot];
    const p1: V3 = [cx + Math.cos(a1) * rBot, y0, cz + Math.sin(a1) * rBot];
    const q0: V3 = [cx + Math.cos(a0) * rTop, y1, cz + Math.sin(a0) * rTop];
    const q1: V3 = [cx + Math.cos(a1) * rTop, y1, cz + Math.sin(a1) * rTop];
    pushQuad(b, p0, q0, q1, p1, i % 2 === 0 ? c : shade(c, 0.92), e, t);
    if (rTop > 0.0005) pushTri(b, [cx, y1, cz], q1, q0, topCol ?? shade(c, 1.04), e, t);
    if (rBot > 0.0005) pushTri(b, [cx, y0, cz], p0, p1, shade(c, 0.78), e, t);
  }
}

function pushCylinderX(
  b: KinGeoBuilder,
  x0: number,
  cy: number,
  cz: number,
  r0: number,
  r1: number,
  len: number,
  c: RGB,
  seg = 8,
  e = 0,
  t = 0
): void {
  const x1 = x0 + len;
  for (let i = 0; i < seg; i++) {
    const a0 = (i / seg) * Math.PI * 2;
    const a1 = ((i + 1) / seg) * Math.PI * 2;
    const p0: V3 = [x0, cy + Math.cos(a0) * r0, cz + Math.sin(a0) * r0];
    const p1: V3 = [x0, cy + Math.cos(a1) * r0, cz + Math.sin(a1) * r0];
    const q0: V3 = [x1, cy + Math.cos(a0) * r1, cz + Math.sin(a0) * r1];
    const q1: V3 = [x1, cy + Math.cos(a1) * r1, cz + Math.sin(a1) * r1];
    pushQuad(b, p0, p1, q1, q0, i % 2 === 0 ? c : shade(c, 0.92), e, t);
    if (r1 > 0.0005) pushTri(b, [x1, cy, cz], q0, q1, shade(c, 1.04), e, t);
    if (r0 > 0.0005) pushTri(b, [x0, cy, cz], p1, p0, shade(c, 0.8), e, t);
  }
}

function pushStrutXZ(
  b: KinGeoBuilder,
  x0: number,
  z0: number,
  x1: number,
  z1: number,
  y0: number,
  sy: number,
  width: number,
  c: RGB
): void {
  const dx = x1 - x0;
  const dz = z1 - z0;
  const len = Math.hypot(dx, dz);
  if (len < 1e-4) return;
  const hw = width * 0.5;
  // Perpendicular horizontal normal in X-Z plane
  const px = (-dz / len) * hw;
  const pz = (dx / len) * hw;
  const y1 = y0 + sy;
  const a0: V3 = [x0 + px, y0, z0 + pz];
  const a1: V3 = [x0 - px, y0, z0 - pz];
  const b0: V3 = [x1 + px, y0, z1 + pz];
  const b1: V3 = [x1 - px, y0, z1 - pz];
  const a0t: V3 = [x0 + px, y1, z0 + pz];
  const a1t: V3 = [x0 - px, y1, z0 - pz];
  const b0t: V3 = [x1 + px, y1, z1 + pz];
  const b1t: V3 = [x1 - px, y1, z1 - pz];
  const side = shade(c, 0.9);
  const bot = shade(c, 0.78);
  // Top, bottom, and side faces with consistent outward winding
  pushQuad(b, a0t, b0t, b1t, a1t, c);
  pushQuad(b, a0, a1, b1, b0, bot);
  pushQuad(b, a0, b0, b0t, a0t, side);
  pushQuad(b, b1, a1, a1t, b1t, side);
  pushQuad(b, a1, a0, a0t, a1t, side);
  pushQuad(b, b0, b1, b1t, b0t, side);
}

function finalizeGeo(b: KinGeoBuilder): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(b.pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(b.nor, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(b.col, 3));
  g.setAttribute('aEmis', new THREE.Float32BufferAttribute(b.emis, 1));
  g.setAttribute('aTint', new THREE.Float32BufferAttribute(b.tint, 1));
  g.computeBoundingSphere();
  return g;
}

/* ========================================================================================== */
/* Procedural Asset Geometries                                                                */
/* ========================================================================================== */

/**
 * Wind turbine rotor: local `+X` is nose/axis direction, blades lie in the local `Y-Z` plane
 * (length `Lb = 0.34`, wide fiberglass airfoil cross-section with red-white-red aviation tips).
 */
function buildWindTurbineRotorGeo(broken: boolean): THREE.BufferGeometry {
  const b = makeBuilder();
  const white = broken ? rgb('#9ea39d') : rgb('#f6f8fa');
  const tipRed = broken ? rgb('#8c4944') : rgb('#e02c24');
  const hubCol = shade(white, 0.94);
  const carbonFracture = rgb('#363c42');

  // Aerodynamic conical spinner nose pointing along +X (flush with cylindrical nacelle collar)
  pushCylinderX(b, -0.006, 0, 0, 0.017, 0.014, 0.014, hubCol, 10);
  pushCylinderX(b, 0.008, 0, 0, 0.014, 0.002, 0.018, white, 10);

  const bladeCount = broken ? 2 : 3;
  const emitBladeSegment = (
    angle: number,
    r0: number,
    r1: number,
    c0: number,
    c1: number,
    th0: number,
    th1: number,
    col: RGB,
    capCol?: RGB
  ): void => {
    const dy = Math.cos(angle);
    const dz = Math.sin(angle);
    // Chord vector in Y-Z plane perpendicular to radial dir, pitched slightly around radial axis
    const py = -dz;
    const pz = dy;
    const pitch = 0.22; // ~12.6° blade pitch
    const cp = Math.cos(pitch);
    const sp = Math.sin(pitch);

    const ring = (r: number, chord: number, halfThick: number): V3[] => {
      const cy = dy * r;
      const cz = dz * r;
      // 4-point diamond airfoil section: leading edge, suction face, trailing edge, pressure face
      const pts: Array<[number, number]> = [
        [chord * 0.42, 0],
        [0, halfThick],
        [-chord * 0.58, 0],
        [0, -halfThick],
      ];
      return pts.map(([lc, lt]): V3 => {
        const x = lt * cp - lc * sp;
        const tChord = lc * cp + lt * sp;
        return [x, cy + py * tChord, cz + pz * tChord];
      });
    };

    const a = ring(r0, c0, th0);
    const c = ring(r1, c1, th1);
    const dark = shade(col, 0.92);
    for (let i = 0; i < 4; i++) {
      const j = (i + 1) % 4;
      pushQuad(b, a[i], a[j], c[j], c[i], i % 2 === 0 ? col : dark);
    }
    // Cap tip cleanly
    pushQuad(b, c[0], c[1], c[2], c[3], capCol ?? shade(col, 1.03));
  };

  for (let k = 0; k < bladeCount; k++) {
    const a = (k * Math.PI * 2) / 3;
    // Root neck -> wide bright fiberglass airfoil -> bold red/white/red aviation safety tip (0.25..0.34)
    emitBladeSegment(a, 0.012, 0.058, 0.017, 0.038, 0.0085, 0.008, hubCol);
    emitBladeSegment(a, 0.058, 0.25, 0.038, 0.02, 0.008, 0.0045, white);
    emitBladeSegment(a, 0.25, 0.278, 0.02, 0.017, 0.0045, 0.0038, tipRed);
    emitBladeSegment(a, 0.278, 0.296, 0.017, 0.015, 0.0038, 0.0034, white);
    emitBladeSegment(a, 0.296, 0.34, 0.015, 0.011, 0.0034, 0.0026, tipRed);
  }

  if (broken) {
    // Jagged broken stub where the 3rd blade snapped off, capped with dark exposed carbon fracture face
    const stubAng = (2 * Math.PI * 2) / 3;
    emitBladeSegment(stubAng, 0.012, 0.072, 0.017, 0.028, 0.0085, 0.006, shade(hubCol, 0.85), carbonFracture);
    emitBladeSegment(stubAng + 0.03, 0.072, 0.082, 0.018, 0.008, 0.004, 0.0018, carbonFracture, carbonFracture);
  }

  return finalizeGeo(b);
}

/**
 * Era-3 farm windmill 4-arm walnut lattice + warm linen canvas sail wheel (`radius = 0.14`).
 * Local `X-Y` plane spinning around local `+Z`.
 */
function buildWindmillSailGeo(): THREE.BufferGeometry {
  const b = makeBuilder();
  const walnut = rgb('#4b311e');
  const wood = rgb('#7d5636');
  const sail = rgb('#f7eed8');
  const iron = rgb('#2a3038');

  // Central walnut hub collar + bold dark iron-bolt hub center (`0.022`)
  pushBox(b, 0, -0.017, 0, 0.034, 0.034, 0.02, walnut, { side: shade(walnut, 0.9) });
  pushBox(b, 0, -0.011, 0.012, 0.022, 0.022, 0.008, iron, { top: shade(iron, 1.15) });
  pushBox(b, 0, -0.005, 0.017, 0.01, 0.01, 0.004, shade(iron, 1.3));

  const R = 0.14;
  const rotZ = (x: number, y: number, z: number, ca: number, sa: number): V3 => [
    x * ca - y * sa,
    x * sa + y * ca,
    z,
  ];

  const emitRotBox = (
    cx: number,
    cy: number,
    cz: number,
    sx: number,
    sy: number,
    sz: number,
    ang: number,
    c: RGB,
    tiltZ = 0
  ): void => {
    const ca = Math.cos(ang), sa = Math.sin(ang);
    const hx = sx * 0.5, hy = sy * 0.5, hz = sz * 0.5;
    const ct = Math.cos(tiltZ), st = Math.sin(tiltZ);
    const pt = (dx: number, dy: number, dz: number): V3 => {
      // Optional slight wind-catching sail pitch around radial Y axis
      const px = dx * ct - dz * st;
      const pz = dx * st + dz * ct;
      return rotZ(cx + px, cy + dy, cz + pz, ca, sa);
    };
    const p000 = pt(-hx, -hy, -hz), p100 = pt(hx, -hy, -hz);
    const p110 = pt(hx, hy, -hz), p010 = pt(-hx, hy, -hz);
    const p001 = pt(-hx, -hy, hz), p101 = pt(hx, -hy, hz);
    const p111 = pt(hx, hy, hz), p011 = pt(-hx, hy, hz);
    const sCol = shade(c, 0.92);
    pushQuad(b, p001, p101, p111, p011, c);
    pushQuad(b, p100, p000, p010, p110, shade(c, 0.86));
    pushQuad(b, p010, p011, p111, p110, sCol);
    pushQuad(b, p000, p100, p101, p001, shade(c, 0.8));
    pushQuad(b, p100, p110, p111, p101, sCol);
    pushQuad(b, p000, p001, p011, p010, sCol);
  };

  for (let i = 0; i < 4; i++) {
    const ang = (i * Math.PI) / 2;
    // Main timber stock arm (thickened to 0.013 for crisp isometric readability)
    emitRotBox(0, R * 0.52, 0, 0.013, R * 0.96, 0.009, ang, wood);
    // Outer walnut lattice spar (0.0065) + 4 stout wooden rungs
    emitRotBox(0.04, R * 0.62, -0.002, 0.0065, R * 0.72, 0.0055, ang, walnut);
    for (let rung = 0; rung < 4; rung++) {
      const ry = 0.038 + rung * 0.031;
      emitRotBox(0.023, ry, -0.001, 0.038, 0.0055, 0.005, ang, walnut);
    }
    // Wide warm linen canvas sail cloth (0.036 wide) stretched along trailing edge of lattice
    emitRotBox(0.024, R * 0.63, -0.0025, 0.036, R * 0.68, 0.003, ang, sail, 0.14);
  }

  return finalizeGeo(b);
}

/** Ship-to-shore / harbour gantry crane trolley carriage (origin at top rail contact `y = 0`, body hangs below). */
function buildGantryTrolleyGeo(): THREE.BufferGeometry {
  const b = makeBuilder();
  const dark = rgb('#3a424c');
  const steel = rgb('#64707d');
  const white = rgb('#ffffff');
  const winGlow = rgb('#ffd890');
  // Main structural carriage frame
  pushBox(b, 0, -0.028, 0, 0.082, 0.028, 0.092, dark, { top: steel });
  // Accent side bumpers (tinted by crane palette)
  pushBox(b, 0, -0.024, 0.048, 0.072, 0.016, 0.01, white, { t: 1 });
  pushBox(b, 0, -0.024, -0.048, 0.072, 0.016, 0.01, white, { t: 1 });
  // Underslung cab / winch housing + glazed side cab windows (`e = 0.78`) + night worklight pad
  pushBox(b, 0, -0.044, 0, 0.046, 0.016, 0.052, shade(dark, 0.88));
  for (const sx of [-0.0245, 0.0245]) {
    pushBox(b, sx, -0.04, 0, 0.003, 0.009, 0.036, winGlow, { e: 0.78 });
  }
  for (const sz of [-0.0275, 0.0275]) {
    pushBox(b, 0, -0.04, sz, 0.032, 0.009, 0.003, winGlow, { e: 0.78 });
  }
  pushBox(b, 0, -0.047, 0, 0.018, 0.004, 0.018, rgb('#ffe6a8'), { e: 0.9 });
  return finalizeGeo(b);
}

/** Telescopic cargo container spreader frame (`y = 0` at bottom lock face, extends up to `+0.022`). */
function buildCraneSpreaderGeo(): THREE.BufferGeometry {
  const b = makeBuilder();
  const white = rgb('#ffffff');
  const dark = rgb('#323942');
  // Main telescopic beam (tintable to yellow/accent)
  pushBox(b, 0, 0.004, 0, 0.105, 0.012, 0.195, white, { t: 1 });
  // Central hydraulic headblock & twin sheave guards
  pushBox(b, 0, 0.016, 0, 0.056, 0.01, 0.072, dark);
  // Four corner twistlock flipper guides
  for (const sx of [-0.048, 0.048]) {
    for (const sz of [-0.092, 0.092]) {
      pushBox(b, sx, -0.004, sz, 0.014, 0.012, 0.014, dark);
    }
  }
  return finalizeGeo(b);
}

/** Unit-height vertical steel wire rope cylinder (`y ∈ [0, 1]`, `r = 0.0058` so cables never drop sub-pixel). */
function buildCableGeo(): THREE.BufferGeometry {
  const b = makeBuilder();
  pushCylinderY(b, 0, 0, 0, 0.0058, 0.0058, 1.0, rgb('#2e353e'), 6);
  return finalizeGeo(b);
}

/** Unit `1×1×1` corrugated ISO shipping container hanging from `y = 0` down to `y = -1` (fully tintable). */
function buildContainerGeo(): THREE.BufferGeometry {
  const b = makeBuilder();
  const white = rgb('#ffffff');
  const dark = rgb('#464e58');
  // Main corrugated shell
  pushBox(b, 0, -1.0, 0, 0.98, 0.98, 0.98, white, { t: 1, top: shade(white, 1.04), side: shade(white, 0.92) });
  // Vertical side corrugation ribs along Z faces
  for (let i = -3; i <= 3; i++) {
    const z = i * 0.125;
    pushBox(b, -0.495, -0.96, z, 0.015, 0.9, 0.045, shade(white, 0.82), { t: 1 });
    pushBox(b, 0.495, -0.96, z, 0.015, 0.9, 0.045, shade(white, 0.82), { t: 1 });
  }
  // Steel corner castings
  for (const cx of [-0.46, 0.46]) {
    for (const cz of [-0.46, 0.46]) {
      pushBox(b, cx, -0.06, cz, 0.09, 0.06, 0.09, dark);
      pushBox(b, cx, -1.0, cz, 0.09, 0.06, 0.09, dark);
    }
  }
  return finalizeGeo(b);
}

/** Heavy `titan_foundry` overhead bridge crane trolley carriage + underslung glazed operator cab. */
function buildFoundryTrolleyGeo(): THREE.BufferGeometry {
  const b = makeBuilder();
  const dark = rgb('#3a4048');
  const steel = rgb('#6c7682');
  const hazard = rgb('#d9a426');
  const glass = rgb('#88a6b8');

  // Heavy top trolley carriage riding twin bridge girders at y = 0 (world 0.568), wide enough for ±0.074 hoist drums
  pushBox(b, 0, 0, 0, 0.172, 0.038, 0.145, dark, { top: steel });
  pushBox(b, 0, 0.038, 0, 0.11, 0.022, 0.09, hazard);
  // Underslung operator cab bracket & panoramic glazed cab at v = -0.09
  pushBox(b, 0, -0.05, -0.075, 0.06, 0.05, 0.05, dark);
  pushBox(b, 0, -0.11, -0.09, 0.084, 0.064, 0.066, glass, { e: 0.72, top: dark, bot: dark });
  // Steel cab roof & safety bar
  pushBox(b, 0, -0.046, -0.09, 0.092, 0.008, 0.074, dark);
  return finalizeGeo(b);
}

/** Heavy riveted steel foundry pouring ladle (`y = 0..0.096`, `r = 0.064..0.074`) + incandescent molten iron surface. */
function buildFoundryLadleGeo(): THREE.BufferGeometry {
  const b = makeBuilder();
  const iron = rgb('#5c6672');
  const steel = rgb('#9aa4b0');
  const hazard = rgb('#d9a426');
  const ember = rgb('#ff8c24');

  // Tapered weathered-iron bucket (1.22× scaled up for strong foundry readability)
  pushCylinderY(b, 0, 0, 0, 0.064, 0.074, 0.096, iron, 10);
  // Bright steel reinforcing belly band & hazard-yellow yoke collar
  pushCylinderY(b, 0, 0.028, 0, 0.07, 0.071, 0.012, steel, 10);
  pushCylinderY(b, 0, 0.072, 0, 0.076, 0.076, 0.014, hazard, 10);
  // Twin trunnion lift lugs outside molten rim (exact cable attachment points at x = ±0.074)
  for (const sx of [-1, 1]) {
    pushBox(b, sx * 0.076, 0.06, 0, 0.016, 0.036, 0.02, steel);
    pushBox(b, sx * 0.074, 0.088, 0, 0.012, 0.01, 0.014, shade(iron, 0.75));
  }
  // Pouring spout lip on -Z side (facing inward over the casting trough)
  pushBox(b, 0, 0.074, -0.078, 0.028, 0.02, 0.026, steel);
  pushBox(b, 0, 0.088, -0.074, 0.018, 0.006, 0.02, ember, { e: 2.75, top: rgb('#ffe070') });
  // Glowing molten iron surface inside rim (`e = 2.75` -> incandescent day+night, strictly gated by aInstLit!)
  pushCylinderY(b, 0, 0.092, 0, 0.06, 0.06, 0.006, ember, 10, 2.75, 0, rgb('#ffd466'));
  return finalizeGeo(b);
}

/** Unit-height (`y ∈ [0, 1]`) tapered incandescent molten-iron pour stream from ladle spout into casting trough. */
function buildFoundryPourGeo(): THREE.BufferGeometry {
  const b = makeBuilder();
  const hotOrange = rgb('#ff9c2a');
  const hotMid = rgb('#ffbe48');
  const hotGold = rgb('#ffe070');
  // Tapered 2-tier vertical molten column (`e = 2.8` -> incandescent day+night, strictly gated by aInstLit!)
  pushCylinderY(b, 0, 0.0, 0, 0.015, 0.013, 0.48, hotOrange, 8, 2.8, 0, hotMid);
  pushCylinderY(b, 0, 0.48, 0, 0.013, 0.017, 0.52, hotMid, 8, 2.8, 0, hotGold);
  return finalizeGeo(b);
}

/**
 * Solid 3D bascule drawbridge leaf pivoted at hinge `(0, 0, 0)`, extending `+X` (`leafLen` = `0.38` for
 * 2-leaf center tiles or `0.86` for 1-leaf even-span tiles so dashes & posts are never X-stretched).
 * Width `0.70` (`±0.35`), matte `#495059` asphalt (`0.64`), underside steel truss cross-beams + diagonal
 * X-bracing + dark counterweight trunnion box (`#4b5563`) under the hinge.
 */
function buildDrawbridgeLeafGeo(leafLen: number): THREE.BufferGeometry {
  const b = makeBuilder();
  const asphalt = rgb('#495059');
  const white = rgb('#f1f5f9');
  const steelDark = rgb('#667280');
  const steelMid = rgb('#8e9aa8');
  const steelLight = rgb('#a8b3bf');
  const braceCol = rgb('#525d6b');
  const trunnionCol = rgb('#4b5563');
  const hazard = rgb('#d9a426');

  const x0 = 0.002;
  const x1 = leafLen < 0.5 ? leafLen - 0.002 : leafLen;
  const len = x1 - x0;
  const cx = (x0 + x1) * 0.5;

  // Solid steel box soffit underneath deck (`thickness = 0.04`, `width = 0.70`, clearing piers at `±0.38`)
  pushBox(b, cx, -0.042, 0, len, 0.04, 0.7, steelDark, {
    top: steelMid,
    side: steelDark,
    bot: shade(steelDark, 0.8),
  });
  // Dark counterweight trunnion box + outer bearing drums tucked under hinge (swings down into pit on lift!)
  pushBox(b, -0.012, -0.09, 0, 0.085, 0.045, 0.56, trunnionCol, { side: shade(trunnionCol, 0.85) });
  for (const sg of [-1, 1]) {
    pushBox(b, -0.008, -0.074, sg * 0.3, 0.052, 0.032, 0.04, shade(trunnionCol, 0.82));
  }
  // Underside longitudinal main steel girders (`0.018` deep)
  for (const gz of [-0.21, 0.21]) {
    pushBox(b, cx, -0.06, gz, len * 0.94, 0.018, 0.038, shade(steelDark, 0.82));
  }
  // Transverse floor cross-beams (`0.018` deep) & diagonal X-bracing struts between main girders
  const beamXs: number[] =
    leafLen > 0.6
      ? [x0 + 0.06, x0 + 0.27, x0 + 0.48, x0 + 0.69, x1 - 0.06]
      : [x0 + 0.05, x0 + len * 0.5, x1 - 0.05];
  for (let i = 0; i < beamXs.length; i++) {
    pushBox(b, beamXs[i], -0.06, 0, 0.024, 0.018, 0.66, shade(steelDark, 0.78));
    if (i + 1 < beamXs.length) {
      const bxA = beamXs[i] + 0.012;
      const bxB = beamXs[i + 1] - 0.012;
      if (bxB - bxA > 0.03) {
        pushStrutXZ(b, bxA, -0.19, bxB, 0.19, -0.056, 0.012, 0.014, braceCol);
        pushStrutXZ(b, bxA, 0.19, bxB, -0.19, -0.055, 0.01, 0.014, shade(braceCol, 0.94));
      }
    }
  }

  // Matte asphalt top deck (`width = 0.64`, matching surfaceRoads.ts #495059)
  pushBox(b, cx, -0.002, 0, len, 0.006, 0.64, asphalt, { top: asphalt, side: steelMid });
  // Crisp proportional dashed white roadway centerline (`0.11` every `0.22`)
  for (let dx = 0.035; dx + 0.06 <= x1 - 0.016; dx += 0.22) {
    const dashLen = Math.min(0.11, x1 - 0.016 - dx);
    pushBox(b, dx + dashLen * 0.5, 0.004, 0, dashLen, 0.002, 0.022, white);
  }
  // Tip expansion finger plate
  pushBox(b, x1 - 0.006, 0.004, 0, 0.012, 0.0025, 0.64, hazard);

  // Twin steel curbs & handrails along z = ±0.335 / ±0.34 (well clear of operator towers at ±0.395)
  const nPosts = Math.max(3, Math.round(len / 0.125) + 1);
  for (const sg of [-1, 1]) {
    const cz = sg * 0.335;
    pushBox(b, cx, -0.002, cz, len, 0.022, 0.03, steelMid, { top: steelLight });
    for (let pi = 0; pi < nPosts; pi++) {
      const px = x0 + 0.018 + (pi / (nPosts - 1)) * (len - 0.036);
      pushBox(b, px, 0.02, sg * 0.34, 0.012, 0.044, 0.012, steelDark);
    }
    pushBox(b, cx, 0.058, sg * 0.34, len - 0.01, 0.01, 0.014, steelLight);
    pushBox(b, cx, 0.038, sg * 0.34, len - 0.01, 0.006, 0.01, steelMid);
  }

  return finalizeGeo(b);
}

/** Grounded traffic barrier gate pedestal + flashing red signal mast at curb (`y = 0` at curb top). */
function buildDrawbridgePostGeo(): THREE.BufferGeometry {
  const b = makeBuilder();
  const yellow = rgb('#e5a928');
  const dark = rgb('#2b313a');
  const steel = rgb('#8a96a3');
  const redLamp = rgb('#ff2e24');

  // Heavy yellow/black hazard base housing
  pushBox(b, 0, 0, 0, 0.038, 0.048, 0.038, yellow, { top: dark });
  pushBox(b, 0, 0.018, 0, 0.041, 0.012, 0.041, dark);
  // Vertical signal mast
  pushBox(b, 0, 0.048, 0, 0.014, 0.095, 0.014, steel);
  // Signal head housing + bright dual-face glowing red lens (`e = 2.85`, day+night active when powered & flashOn!)
  pushBox(b, 0, 0.118, 0, 0.028, 0.034, 0.024, dark);
  pushBox(b, 0, 0.123, 0, 0.034, 0.02, 0.02, redLamp, { e: 2.85 });
  return finalizeGeo(b);
}

/**
 * Red/white striped warning barrier gate arm pivoted at `(0, 0, 0)`, extending along `+X` (`len = 0.33`).
 * Rotates from `88°` (vertical/open) to `0°` (horizontal across lane).
 */
function buildDrawbridgeGateArmGeo(): THREE.BufferGeometry {
  const b = makeBuilder();
  const red = rgb('#dc2626');
  const white = rgb('#f8fafc');
  const dark = rgb('#2c323b');
  const redLamp = rgb('#ff352a');

  // Rear counterweight & hinge bracket
  pushBox(b, -0.036, -0.012, 0, 0.046, 0.024, 0.024, dark);
  // 5 alternating red / white striped barrier segments spanning x = 0..0.33
  const segLen = 0.066;
  for (let i = 0; i < 5; i++) {
    const col = i % 2 === 0 ? red : white;
    pushBox(b, (i + 0.5) * segLen, -0.008, 0, segLen, 0.016, 0.012, col, { top: shade(col, 1.04) });
  }
  // Mid-arm flashing red warning lamp pod (strictly gated by aInstLit!)
  pushBox(b, 0.165, 0.008, 0, 0.018, 0.014, 0.018, redLamp, { e: 2.85 });
  return finalizeGeo(b);
}

/**
 * Elongated translucent sparkling water plume / droplet oriented along local `+Y` (`y ∈ [-0.5, +0.5]`).
 * Used for both dancing central fountain crowns and velocity-aligned parabolic arcing jet droplets.
 */
function buildFountainJetGeo(): THREE.BufferGeometry {
  const b = makeBuilder();
  const aqua = rgb('#bce8f5');
  const foam = rgb('#f2fbff');
  // Tapered diamond-bipyramid water teardrop / ribbon (`rMid = 0.38` for crisp daytime arc readability)
  const seg = 6;
  const rMid = 0.38;
  const top: V3 = [0, 0.5, 0];
  const bot: V3 = [0, -0.5, 0];
  for (let i = 0; i < seg; i++) {
    const a0 = (i / seg) * Math.PI * 2;
    const a1 = ((i + 1) / seg) * Math.PI * 2;
    const p0: V3 = [Math.cos(a0) * rMid, 0.08, Math.sin(a0) * rMid];
    const p1: V3 = [Math.cos(a1) * rMid, 0.08, Math.sin(a1) * rMid];
    pushTri(b, p0, p1, top, i % 2 === 0 ? foam : aqua, 0.95);
    pushTri(b, bot, p1, p0, aqua, 0.85);
  }
  return finalizeGeo(b);
}

/** Unit-radius (`r = 1.0`) flat translucent fountain basin ripple annulus ring in the X-Z plane. */
function buildFountainRippleGeo(): THREE.BufferGeometry {
  const b = makeBuilder();
  const ringCol = rgb('#edf9fd');
  const seg = 18;
  const rIn = 0.84;
  const rOut = 1.0;
  for (let i = 0; i < seg; i++) {
    const a0 = (i / seg) * Math.PI * 2;
    const a1 = ((i + 1) / seg) * Math.PI * 2;
    const i0: V3 = [Math.cos(a0) * rIn, 0, Math.sin(a0) * rIn];
    const i1: V3 = [Math.cos(a1) * rIn, 0, Math.sin(a1) * rIn];
    const o0: V3 = [Math.cos(a0) * rOut, 0, Math.sin(a0) * rOut];
    const o1: V3 = [Math.cos(a1) * rOut, 0, Math.sin(a1) * rOut];
    pushQuad(b, i0, o0, o1, i1, ringCol, 0.85);
  }
  return finalizeGeo(b);
}

/** Unit-radius box rotated around the local Z axis centered at `(cx, cy, cz)`. */
function pushBoxRotZ(
  b: KinGeoBuilder,
  cx: number,
  cy: number,
  cz: number,
  sx: number,
  sy: number,
  sz: number,
  angZ: number,
  c: RGB,
  opts: { e?: number; t?: number } = {}
): void {
  const ca = Math.cos(angZ);
  const sa = Math.sin(angZ);
  const hx = sx * 0.5;
  const hy = sy * 0.5;
  const hz = sz * 0.5;
  const pt = (dx: number, dy: number, dz: number): V3 => [
    cx + dx * ca - dy * sa,
    cy + dx * sa + dy * ca,
    cz + dz,
  ];
  const e = opts.e ?? 0;
  const t = opts.t ?? 0;
  const side = shade(c, 0.9);
  const bot = shade(c, 0.8);
  const p000 = pt(-hx, -hy, -hz), p100 = pt(hx, -hy, -hz);
  const p110 = pt(hx, hy, -hz), p010 = pt(-hx, hy, -hz);
  const p001 = pt(-hx, -hy, hz), p101 = pt(hx, -hy, hz);
  const p111 = pt(hx, hy, hz), p011 = pt(-hx, hy, hz);
  pushQuad(b, p001, p101, p111, p011, c, e, t);
  pushQuad(b, p100, p000, p010, p110, bot, e, t);
  pushQuad(b, p010, p011, p111, p110, side, e, t);
  pushQuad(b, p000, p100, p101, p001, bot, e, t);
  pushQuad(b, p100, p110, p111, p101, side, e, t);
  pushQuad(b, p000, p001, p011, p010, side, e, t);
}

/** Walking beam + curved horsehead arc + counterweight pivoted around the Sampson post bearing `(0, 0, 0)`. */
function buildPumpjackBeamGeo(): THREE.BufferGeometry {
  const b = makeBuilder();
  const steel = rgb('#8a96a3');
  const steelDk = rgb('#3a424d');
  const pumpRed = rgb('#b8382e');
  const pivot = rgb('#4a5460');
  pushBox(b, 0, -0.0085, 0, 0.242, 0.017, 0.017, steel);
  // Central saddle bearing
  pushBox(b, 0, -0.014, 0, 0.032, 0.026, 0.026, pivot);
  // Curved horsehead arc profile
  pushBoxRotZ(b, -0.118, 0.004, 0, 0.028, 0.022, 0.028, -0.25, pumpRed);
  pushBoxRotZ(b, -0.128, -0.018, 0, 0.026, 0.032, 0.028, -0.08, pumpRed);
  pushBoxRotZ(b, -0.126, -0.046, 0, 0.024, 0.032, 0.028, 0.14, shade(pumpRed, 0.94));
  // Rear walking beam clevis
  pushBox(b, 0.117, -0.056, 0, 0.04, 0.062, 0.04, steelDk);
  return finalizeGeo(b);
}

/** Unit-length (`Y = 0..1`) steel pitman connecting rod linking crank wrist pin to walking-beam clevis. */
function buildPumpjackPitmanGeo(): THREE.BufferGeometry {
  const b = makeBuilder();
  const steel = rgb('#94a0ad');
  const dark = rgb('#3a424d');
  pushBox(b, 0, 0, 0, 0.008, 1.0, 0.008, steel);
  pushBox(b, 0, 0, 0, 0.015, 0.07, 0.014, dark);
  pushBox(b, 0, 0.93, 0, 0.015, 0.07, 0.014, dark);
  return finalizeGeo(b);
}

/** Rotating pumpjack gearbox crank wheel + counterweight pivoted around gearbox axle `(0, 0, 0)`. */
function buildPumpjackCrankGeo(): THREE.BufferGeometry {
  const b = makeBuilder();
  const steel = rgb('#8a96a3');
  const dark = rgb('#2b333d');
  const pumpRed = rgb('#b8382e');
  // Axle collar + crank arm + heavy teardrop counterweight
  pushBox(b, 0, -0.012, 0, 0.024, 0.024, 0.022, dark);
  pushBox(b, 0.024, -0.007, 0, 0.052, 0.014, 0.014, steel);
  pushBox(b, 0.044, -0.022, 0, 0.032, 0.042, 0.018, pumpRed);
  return finalizeGeo(b);
}

/** Reciprocating vertical steel polished rod (`y = 0..0.075`). */
function buildPumpjackRodGeo(): THREE.BufferGeometry {
  const b = makeBuilder();
  pushBox(b, 0, 0, 0, 0.007, 0.075, 0.007, rgb('#cbd5e1'));
  return finalizeGeo(b);
}

/** Flickering glowing 3-zone terraced refinery flare plume (`y = 0..0.092`, non-overlapping tiers gated by `aInstLit`). */
function buildRefineryFlareGeo(): THREE.BufferGeometry {
  const b = makeBuilder();
  const outer = rgb('#ff5c1a');
  const mid = rgb('#ffb238');
  const inner = rgb('#fff4b8');
  // Non-overlapping terraced burner collar -> amber body -> tapered orange-red tongue tip
  pushCylinderY(b, 0, 0, 0, 0.015, 0.013, 0.028, inner, 8, 3.2, 0, inner);
  pushCylinderY(b, 0, 0.028, 0, 0.0145, 0.0095, 0.032, mid, 8, 2.95, 0, mid);
  pushCylinderY(b, 0, 0.060, 0, 0.010, 0.001, 0.032, outer, 7, 2.8, 0, outer);
  return finalizeGeo(b);
}

/** Unit-radius (`r = 1.0`, outer <= 0.93) spoked coal headframe sheave wheel rotating in `X-Y` around `Z`. */
function buildCoalSheaveGeo(): THREE.BufferGeometry {
  const b = makeBuilder();
  const white = rgb('#ffffff');
  const dark = rgb('#3a424d');
  // 12-segment rotated tangential circular rim cleared comfortably above pithead deck
  const seg = 12;
  const r = 0.86;
  for (let i = 0; i < seg; i++) {
    const a = (i / seg) * Math.PI * 2;
    pushBoxRotZ(b, Math.cos(a) * r, Math.sin(a) * r, 0, 0.14, 0.48, 0.24, a, white, { t: 1 });
  }
  // 6 crossed radial spokes (3 full-diameter bars)
  for (let i = 0; i < 3; i++) {
    const a = (i * Math.PI) / 3;
    pushBoxRotZ(b, 0, 0, 0, 1.68, 0.10, 0.14, a, white, { t: 1 });
  }
  // Flanged center hub
  pushBoxRotZ(b, 0, 0, 0, 0.40, 0.40, 0.34, 0, dark);
  pushBoxRotZ(b, 0, 0, 0, 0.40, 0.40, 0.34, Math.PI / 4, dark);
  return finalizeGeo(b);
}

/** Low-poly gliding Winter ice-rink skater (`~0.078` tall, blades at `y = 0`, beanie, scarf & tintable coat `t = 1`). */
function buildIceSkaterGeo(): THREE.BufferGeometry {
  const b = makeBuilder();
  const white = rgb('#ffffff');
  const skin = rgb('#f0c8a0');
  const pants = rgb('#24303f');
  const blades = rgb('#cbd5e1');
  const scarf = rgb('#f5efe6');
  const beanie = rgb('#3b4a5e');
  // Skates at y = 0 + darker boots/trousers
  pushBox(b, -0.005, 0, 0, 0.006, 0.004, 0.018, blades);
  pushBox(b, 0.005, 0, 0, 0.006, 0.004, 0.018, blades);
  pushBox(b, 0, 0.004, 0, 0.017, 0.020, 0.015, pants);
  // Flared winter coat (`t = 1` tintable) & skating arms
  pushBox(b, 0, 0.024, 0, 0.023, 0.028, 0.018, white, { t: 1 });
  pushBoxRotZ(b, -0.015, 0.038, 0.003, 0.014, 0.007, 0.008, 0.42, white, { t: 1 });
  pushBoxRotZ(b, 0.015, 0.038, -0.003, 0.014, 0.007, 0.008, -0.42, white, { t: 1 });
  // Cream scarf collar + fluttering tail
  pushBox(b, 0, 0.052, -0.002, 0.018, 0.006, 0.018, scarf);
  pushBox(b, 0, 0.047, -0.017, 0.009, 0.006, 0.018, scarf);
  // Head & knit winter beanie
  pushBox(b, 0, 0.057, 0, 0.015, 0.013, 0.015, skin);
  pushBox(b, 0, 0.070, 0, 0.016, 0.008, 0.016, beanie);
  return finalizeGeo(b);
}

/** Low-poly Summer beach swimmer (bobbing shoulders, arms, tintable swim cap `t = 1`, white foam ring at `y = 0`). */
function buildBeachSwimmerGeo(): THREE.BufferGeometry {
  const b = makeBuilder();
  const white = rgb('#ffffff');
  const skin = rgb('#e8b896');
  const foam = rgb('#e6f7fc');
  // Brighter, wider white splash ring at waterline so swimmers read cleanly from isometric height
  pushCylinderY(b, 0, 0.006, 0, 0.060, 0.064, 0.003, foam, 8);
  // Shoulders & breaststroke arms
  pushBox(b, 0, 0.008, 0, 0.044, 0.013, 0.024, skin);
  pushBox(b, -0.029, 0.007, 0.012, 0.015, 0.009, 0.030, skin);
  pushBox(b, 0.029, 0.007, 0.012, 0.015, 0.009, 0.030, skin);
  // Head & tintable bright swim cap
  pushBox(b, 0, 0.021, 0.005, 0.021, 0.016, 0.021, skin);
  pushBox(b, 0, 0.033, 0.005, 0.022, 0.010, 0.022, white, { t: 1 });
  return finalizeGeo(b);
}

/** Low-poly Spring/Summer seated outdoor café patron pair facing a bistro table with tintable jacket (`t = 1`). */
function buildCafePatronGeo(): THREE.BufferGeometry {
  const b = makeBuilder();
  const white = rgb('#ffffff');
  const skin = rgb('#e5b490');
  const tableCol = rgb('#f1ece2');
  const darkCol = rgb('#3a3e47');
  // Small bistro pedestal table in the middle
  pushCylinderY(b, 0, 0.002, 0, 0.008, 0.011, 0.044, darkCol, 6);
  pushCylinderY(b, 0, 0.046, 0, 0.032, 0.032, 0.006, tableCol, 8);
  // Two coffee cups on top
  pushCylinderY(b, -0.011, 0.052, 0.004, 0.005, 0.006, 0.009, white, 5);
  pushCylinderY(b, 0.011, 0.052, -0.004, 0.005, 0.006, 0.009, white, 5);
  // Seated patron (tintable jacket, legs & head)
  pushBox(b, -0.048, 0.004, 0, 0.020, 0.026, 0.024, darkCol); // chair/legs
  pushBox(b, -0.048, 0.030, 0, 0.024, 0.030, 0.024, white, { t: 1 }); // jacket
  pushBox(b, -0.045, 0.062, 0, 0.018, 0.018, 0.018, skin); // head
  // Facing companion across table
  pushBox(b, 0.048, 0.004, 0, 0.020, 0.026, 0.024, darkCol);
  pushBox(b, 0.048, 0.030, 0, 0.024, 0.030, 0.024, rgb('#4f7cac'));
  pushBox(b, 0.045, 0.062, 0, 0.018, 0.018, 0.018, skin);
  return finalizeGeo(b);
}

/* ========================================================================================== */
/* Materials & InstancedMesh Pools                                                            */
/* ========================================================================================== */

function createKineticMaterial(
  roughness: number,
  metalness: number,
  cacheKey: string
): THREE.MeshStandardMaterial {
  const mat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    flatShading: true,
    roughness,
    metalness,
  });
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uNight = getNightUniform();
    shader.uniforms.uTime = getTimeUniform();
    shader.uniforms.uWindowGlow = { value: new THREE.Color('#ffd480') };

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        '#include <common>\nattribute float aEmis;\nattribute float aTint;\nattribute float aInstLit;\nvarying float vEmis;\nvarying float vInstLit;'
      )
      .replace(
        '#include <begin_vertex>',
        '#include <begin_vertex>\nvEmis = aEmis;\nvInstLit = aInstLit;'
      )
      .replace(
        '#include <color_vertex>',
        `#if defined( USE_COLOR_ALPHA )
\tvColor = vec4( 1.0 );
#elif defined( USE_COLOR ) || defined( USE_INSTANCING_COLOR ) || defined( USE_BATCHING_COLOR )
\tvColor = vec3( 1.0 );
#endif
#ifdef USE_COLOR
\tvColor *= color;
#endif
#ifdef USE_INSTANCING_COLOR
\tvColor.xyz *= mix( vec3( 1.0 ), instanceColor.xyz, aTint );
#endif`
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        '#include <common>\nuniform float uNight;\nuniform float uTime;\nuniform vec3 uWindowGlow;\nvarying float vEmis;\nvarying float vInstLit;'
      )
      .replace(
        'vec3 totalEmissiveRadiance = emissive;',
        `float kLitOn = step(0.5, vInstLit);
float kNightOn = smoothstep(0.0, 0.30, uNight) * kLitOn;
vec3 kEmisOut = vec3(0.0);
if (vEmis > 0.01 && vEmis <= 1.05) {
  kEmisOut = uWindowGlow * (vEmis * kNightOn * 2.0);
} else if (vEmis > 1.05 && vEmis <= 2.2) {
  kEmisOut = vColor.rgb * ((vEmis - 1.0) * kNightOn * 2.1);
} else if (vEmis > 2.2) {
  kEmisOut = vColor.rgb * ((vEmis - 2.0) * kLitOn * (1.05 + 0.9 * smoothstep(0.0, 0.35, uNight)));
}
vec3 totalEmissiveRadiance = emissive + kEmisOut;`
      );
    patchSideShade(shader);
  };
  mat.customProgramCacheKey = () => `${cacheKey}-side`;
  return mat;
}

function createFountainWaterMaterial(): THREE.MeshStandardMaterial {
  const mat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    flatShading: true,
    roughness: 0.16,
    metalness: 0.08,
    transparent: true,
    opacity: 0.84,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uNight = getNightUniform();
    shader.uniforms.uTime = getTimeUniform();

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        '#include <common>\nattribute float aEmis;\nattribute float aInstLit;\nattribute float aAlpha;\nvarying float vEmis;\nvarying float vInstLit;\nvarying float vAlpha;\nvarying vec2 vWorldXZ;'
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
vEmis = aEmis;
vInstLit = aInstLit;
vAlpha = aAlpha;
#ifdef USE_INSTANCING
  vec4 wPosK = modelMatrix * instanceMatrix * vec4(transformed, 1.0);
#else
  vec4 wPosK = modelMatrix * vec4(transformed, 1.0);
#endif
vWorldXZ = wPosK.xz;`
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        '#include <common>\nuniform float uNight;\nuniform float uTime;\nvarying float vEmis;\nvarying float vInstLit;\nvarying float vAlpha;\nvarying vec2 vWorldXZ;'
      )
      .replace(
        'vec3 totalEmissiveRadiance = emissive;',
        `float fNightOn = smoothstep(0.0, 0.30, uNight) * step(0.5, vInstLit);
float fShimmer = 0.84 + 0.16 * sin(uTime * 4.5 + vWorldXZ.x * 7.0 + vWorldXZ.y * 9.0);
vec3 totalEmissiveRadiance = emissive + vColor.rgb * (vEmis * fNightOn * 0.58 * fShimmer);`
      )
      .replace(
        'vec4 diffuseColor = vec4( diffuse, opacity );',
        'vec4 diffuseColor = vec4( diffuse, opacity * clamp(vAlpha, 0.0, 1.0) );'
      );
  };
  mat.customProgramCacheKey = () => 'iso-kinetic-water-v2';
  return mat;
}

interface KinInstPool {
  mesh: THREE.InstancedMesh;
  geo: THREE.BufferGeometry;
  litArr: Float32Array;
  litAttr: THREE.InstancedBufferAttribute;
  alphaArr: Float32Array | null;
  alphaAttr: THREE.InstancedBufferAttribute | null;
  tinted: boolean;
  count: number;
  cap: number;
}

function createKinInstPool(
  parent: THREE.Object3D,
  name: string,
  geo: THREE.BufferGeometry,
  mat: THREE.MeshStandardMaterial,
  cap: number,
  opts: { tinted?: boolean; alpha?: boolean; shadows?: boolean } = {}
): KinInstPool {
  const litArr = new Float32Array(cap);
  const litAttr = new THREE.InstancedBufferAttribute(litArr, 1);
  litAttr.setUsage(THREE.DynamicDrawUsage);
  geo.setAttribute('aInstLit', litAttr);

  let alphaArr: Float32Array | null = null;
  let alphaAttr: THREE.InstancedBufferAttribute | null = null;
  if (opts.alpha) {
    alphaArr = new Float32Array(cap);
    alphaAttr = new THREE.InstancedBufferAttribute(alphaArr, 1);
    alphaAttr.setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('aAlpha', alphaAttr);
  }

  const mesh = new THREE.InstancedMesh(geo, mat, cap);
  mesh.name = name;
  mesh.frustumCulled = false;
  const shadows = opts.shadows ?? true;
  mesh.castShadow = shadows;
  mesh.receiveShadow = shadows;
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);

  const tinted = Boolean(opts.tinted);
  if (tinted) {
    mesh.setColorAt(0, new THREE.Color(0xffffff));
    if (mesh.instanceColor) mesh.instanceColor.setUsage(THREE.DynamicDrawUsage);
  }
  mesh.count = 0;
  mesh.visible = false;
  parent.add(mesh);

  return { mesh, geo, litArr, litAttr, alphaArr, alphaAttr, tinted, count: 0, cap };
}

/* ========================================================================================== */
/* Cached Discovered Kinetic Infrastructure Records                                           */
/* ========================================================================================== */

interface CachedTurbine {
  key: number;
  tx: number;
  ty: number;
  frame: RideLotFrame;
  hubY: number;
  baseOmega: number;
  phase0: number;
}

/** An offshore farm: one angle for the whole farm, each turbine offset by its own start phase. */
interface CachedOffshoreFarm {
  key: number;
  tx: number;
  ty: number;
  frame: RideLotFrame;
  sites: readonly OffshoreSite[];
  baseOmega: number;
}

interface CachedWindmill {
  key: number;
  tx: number;
  ty: number;
  frame: RideLotFrame;
  baseOmega: number;
  phase0: number;
}

interface CachedSeaportCrane {
  tx: number;
  ty: number;
  frame: RideLotFrame;
  cu: number;
  craneIdx: number;
  phase0: number;
}

interface CachedQuayCrane {
  tx: number;
  ty: number;
  frame: RideLotFrame;
  d0: number;
  half: number;
  accentHex: string;
  phase0: number;
}

interface CachedFoundryCrane {
  tx: number;
  ty: number;
  frame: RideLotFrame;
  phase0: number;
}

/** Lift phase at which the gates are fully down and the leaves have not started (see `drawbridgeKinematics`). */
const GATE_PHASE = 0.25;
/** Longest the leaves wait for a vehicle to get off before lifting anyway (seconds). */
const LEAF_CLEAR_MAX_SEC = 2.5;

interface CachedDrawbridgeLeafTile {
  key: number;
  tx: number;
  ty: number;
  cx: number;
  cz: number;
  axis: 'EW' | 'NS';
  leafSides: ReadonlyArray<-1 | 1>;
  /** One per entry of `leafSides`. */
  seats: DrawbridgeLeafSeat[];
  /** Map keys (`ty * MAP_SIZE + tx`) of every drawbridge tile in this leaf's span, lateral lanes included. */
  spanKeys: number[];
  /** Keys of this leaf tile and the lanes beside it. */
  leafKeys: number[];
}

interface CachedFloodDam {
  tx: number;
  ty: number;
  frame: RideLotFrame;
}

interface CachedPumpjack {
  tx: number;
  ty: number;
  frame: RideLotFrame;
  seed: number;
}

interface CachedRefineryFlare {
  tx: number;
  ty: number;
  frame: RideLotFrame;
  seed: number;
}

interface CachedCoalHeadframe {
  tx: number;
  ty: number;
  frame: RideLotFrame;
  era: number;
  wy: number;
  hx: number;
  hz: number;
  radius: number;
  twin: boolean;
  tintHex: string;
  seed: number;
}

interface CachedIceRink {
  tx: number;
  ty: number;
  frame: RideLotFrame;
  rx: number;
  rz: number;
  seed: number;
  /** Optional local Z offset keeping pond skaters clear of arched footbridges (e.g. Zen Koi Pond). */
  vOffset?: number;
  maxSkaters?: number;
}

interface CachedBeachSwimmer {
  tx: number;
  ty: number;
  wx: number;
  wz: number;
  seed: number;
}

interface CachedCafeTerrace {
  tx: number;
  ty: number;
  wx: number;
  wy: number;
  wz: number;
  rotY: number;
  seed: number;
}

interface CachedFountain {
  tx: number;
  ty: number;
  wx: number;
  wy: number;
  wz: number;
  r: number;
  seed: number;
  /** Optional scale multiplier for choreographed mega-fountains (e.g. Bellagio lake). */
  heightScale: number;
  /** Skip central water crown when a center statue plinth occupies the middle (e.g. large `town_square`). */
  skipCrown: boolean;
  /** Inner radial jet launch offset as a fraction of basin radius `r`. */
  rad0Frac: number;
  /** Skip spraying when this park hosts a frozen Winter ice-skating rink. */
  skipInWinterRink?: boolean;
}

/* ========================================================================================== */
/* Discovery Helpers Matching Static Building & Road Generators Exactly                       */
/* ========================================================================================== */

function frameWithRot(ox: number, oy: number, w: number, h: number, y0: number, rotRaw: number): RideLotFrame {
  const rot = ((rotRaw % 4) + 4) % 4;
  const V = [
    [0, 1],
    [1, 0],
    [0, -1],
    [-1, 0],
  ][rot];
  const U = [
    [1, 0],
    [0, -1],
    [-1, 0],
    [0, 1],
  ][rot];
  const odd = (rot & 1) === 1;
  return {
    cx: ox + w * 0.5,
    cz: oy + h * 0.5,
    y0,
    rot,
    Ux: U[0],
    Uz: U[1],
    Vx: V[0],
    Vz: V[1],
    hu: odd ? h * 0.5 : w * 0.5,
    hv: odd ? w * 0.5 : h * 0.5,
  };
}

function isTileBoarded(t: Tile): boolean {
  return isAbandonedLook(t) || (t.maxHp > 0 && t.hp < t.maxHp * 0.45) || t.onFire > 0;
}

function isTileUnpowered(t: Tile): boolean {
  return t.missingUtility === 'power' || t.missingUtility === 'road' || t.powered === false;
}

/** Matches `isOpenWaterSide` in `src/render3d/buildings/industrial.ts` exactly. */
function isOpenWaterLocalSide(
  tiles: Tile[][],
  fr: RideLotFrame,
  tx: number,
  ty: number,
  w: number,
  h: number,
  localSide: number
): boolean {
  const dirOf = (x: number, z: number): number => (z > 0 ? 0 : x > 0 ? 1 : z < 0 ? 2 : 3);
  const worldSide =
    localSide === 0
      ? dirOf(fr.Vx, fr.Vz)
      : localSide === 1
        ? dirOf(fr.Ux, fr.Uz)
        : localSide === 2
          ? dirOf(-fr.Vx, -fr.Vz)
          : dirOf(-fr.Ux, -fr.Uz);
  const at = (x: number, y: number): Tile | undefined => tiles[y]?.[x];
  if (worldSide === 0) {
    for (let i = 0; i < w; i++) {
      const nt = at(tx + i, ty + h);
      if (nt && isWaterTile(nt) && nt.structure === 'none') return true;
    }
  } else if (worldSide === 2) {
    for (let i = 0; i < w; i++) {
      const nt = at(tx + i, ty - 1);
      if (nt && isWaterTile(nt) && nt.structure === 'none') return true;
    }
  } else if (worldSide === 1) {
    for (let j = 0; j < h; j++) {
      const nt = at(tx + w, ty + j);
      if (nt && isWaterTile(nt) && nt.structure === 'none') return true;
    }
  } else {
    for (let j = 0; j < h; j++) {
      const nt = at(tx - 1, ty + j);
      if (nt && isWaterTile(nt) && nt.structure === 'none') return true;
    }
  }
  return false;
}

/** Matches `bridges.ts:774-783` leafSides selection exactly. */
function computeDrawbridgeLeafSides(info: BridgeSpanInfo): Array<-1 | 1> {
  const leafSides: Array<-1 | 1> = [];
  if (info.spanLen === 1 || (info.spanLen % 2 === 1 && info.indexInSpan === Math.floor(info.spanLen / 2))) {
    leafSides.push(-1, 1);
  } else if (info.spanLen % 2 === 0 && info.indexInSpan === info.spanLen / 2 - 1) {
    leafSides.push(1);
  } else if (info.spanLen % 2 === 0 && info.indexInSpan === info.spanLen / 2) {
    leafSides.push(-1);
  }
  return leafSides;
}

/** Keys of every drawbridge tile belonging to the span `info` describes (lateral lanes included). */
function collectDrawbridgeSpanKeys(tiles: Tile[][], info: BridgeSpanInfo, tx: number, ty: number): number[] {
  const keys: number[] = [];
  const add = (x: number, y: number): void => {
    const nt = tiles[y]?.[x];
    if (!nt) return;
    if (nt.structure === 'drawbridge' || (nt.structure === 'bridge' && nt.bridgeKind === 'drawbridge')) {
      const k = y * MAP_SIZE + x;
      if (!keys.includes(k)) keys.push(k);
    }
  };
  if (info.spanCoords && info.spanCoords.length > 0) {
    for (let i = 0; i < info.spanCoords.length; i++) add(info.spanCoords[i].x, info.spanCoords[i].y);
  } else {
    const s = info.startCoord;
    const e = info.endCoord;
    if (s.x !== e.x && s.y !== e.y) {
      // Diagonal span: walk start -> end one diagonal step at a time.
      const sx = Math.sign(e.x - s.x);
      const sy = Math.sign(e.y - s.y);
      const n = Math.min(Math.abs(e.x - s.x), Math.abs(e.y - s.y));
      for (let i = 0; i <= n; i++) add(s.x + sx * i, s.y + sy * i);
    } else if (info.axis === 'EW') {
      for (let x = Math.min(s.x, e.x); x <= Math.max(s.x, e.x); x++) {
        for (let y = info.latMin; y <= info.latMax; y++) add(x, y);
      }
    } else {
      for (let y = Math.min(s.y, e.y); y <= Math.max(s.y, e.y); y++) {
        for (let x = info.latMin; x <= info.latMax; x++) add(x, y);
      }
    }
  }
  add(tx, ty);
  return keys;
}

function makeProbeLot(
  state: WorldState,
  tiles: Tile[][],
  t: Tile,
  tx: number,
  ty: number,
  w: number,
  h: number,
  fr: RideLotFrame,
  era: number,
  theme: DistrictArchTheme
): Lot {
  const style = resolveStyle(theme, era);
  const none = [false, false, false, false];
  return {
    t,
    st: t.structure,
    tx,
    ty,
    w,
    h,
    y0: fr.y0,
    f: { rot: fr.rot, Ux: fr.Ux, Uz: fr.Uz, Vx: fr.Vx, Vz: fr.Vz, cx: fr.cx, cz: fr.cz, y0: fr.y0 } as unknown as Frame,
    hu: fr.hu,
    hv: fr.hv,
    style,
    theme,
    level: t.level,
    density: t.zoneDensity || getStructureDensityTier(t.structure),
    era,
    r: (salt: number) => hash01(tx, ty, salt),
    tiles,
    state,
    waterSides: none,
    waterWorld: none,
    railSides: none,
    railWorld: none,
    lit: 0.7,
    abandoned: false,
    damaged: false,
    scorched: false,
    civCol: P.white,
    season: 'Summer',
  };
}

/** Smooth 4-phase ship-to-shore / harbour crane cycle evaluation. */
interface GantryEval {
  v: number;
  spreaderY: number;
  hasContainer: boolean;
  sway: number;
}

function setGantry(o: GantryEval, v: number, spreaderY: number, hasContainer: boolean, sway: number): GantryEval {
  o.v = v;
  o.spreaderY = spreaderY;
  o.hasContainer = hasContainer;
  o.sway = sway;
  return o;
}

function evaluateGantryCycle(
  out: GantryEval,
  cycleFrac: number,
  vStart: number,
  vEnd: number,
  yHigh: number,
  yPick: number,
  yDrop: number
): GantryEval {
  const p = ((cycleFrac % 1) + 1) % 1;
  if (p < 0.16) {
    // Descend empty spreader onto berth container + brief twistlock latch dwell
    const f = smoothstep(0.0, 0.13, p);
    return setGantry(out, vStart, yHigh + (yPick - yHigh) * f, p >= 0.145, 0);
  }
  if (p < 0.30) {
    // Hoist loaded container clear of portal beam
    const f = smoothstep(0.16, 0.30, p);
    return setGantry(out, vStart, yPick + (yHigh - yPick) * f, true, 0);
  }
  if (p < 0.52) {
    // Traverse loaded container inward from berth to quayside lane
    const u = (p - 0.30) / 0.22;
    const f = u * u * (3 - 2 * u);
    const sway = Math.sin(u * Math.PI * 2) * 0.025;
    return setGantry(out, vStart + (vEnd - vStart) * f, yHigh, true, sway);
  }
  if (p < 0.68) {
    // Lower container onto quayside apron/rail lane + unlock dwell
    const f = smoothstep(0.52, 0.64, p);
    return setGantry(out, vEnd, yHigh + (yDrop - yHigh) * f, p < 0.655, 0);
  }
  if (p < 0.80) {
    // Hoist empty spreader back up
    const f = smoothstep(0.68, 0.80, p);
    return setGantry(out, vEnd, yDrop + (yHigh - yDrop) * f, false, 0);
  }
  // Return empty trolley smoothly over ship berth
  const u = (p - 0.80) / 0.20;
  const f = u * u * (3 - 2 * u);
  const sway = -Math.sin(u * Math.PI * 2) * 0.02;
  return setGantry(out, vEnd + (vStart - vEnd) * f, yHigh, false, sway);
}

/* ========================================================================================== */
/* KineticInfra3D                                                                             */
/* ========================================================================================== */

export class KineticInfra3D {
  private readonly group = new THREE.Group();
  private readonly matteMat = createKineticMaterial(0.84, 0.02, 'iso-kinetic-matte-v1');
  private readonly metalMat = createKineticMaterial(0.4, 0.45, 'iso-kinetic-metal-v1');
  private readonly waterMat = createFountainWaterMaterial();

  private readonly turbine3Pool: KinInstPool;
  private readonly turbine2Pool: KinInstPool;
  private readonly windmillPool: KinInstPool;
  private readonly gantryTrolleyPool: KinInstPool;
  private readonly craneSpreaderPool: KinInstPool;
  private readonly cablePool: KinInstPool;
  private readonly containerPool: KinInstPool;
  private readonly foundryTrolleyPool: KinInstPool;
  private readonly foundryLadlePool: KinInstPool;
  private readonly foundryPourPool: KinInstPool;
  private readonly drawbridgeLeafPool: KinInstPool;
  private readonly drawbridgeLeafLongPool: KinInstPool;
  private readonly drawbridgeGatePool: KinInstPool;
  private readonly drawbridgePostPool: KinInstPool;
  private readonly fountainJetPool: KinInstPool;
  private readonly fountainRipplePool: KinInstPool;
  private readonly floodDamGatePool: KinInstPool;
  private readonly pumpjackBeamPool: KinInstPool;
  private readonly pumpjackRodPool: KinInstPool;
  private readonly pumpjackCrankPool: KinInstPool;
  private readonly pumpjackPitmanPool: KinInstPool;
  private readonly refineryFlarePool: KinInstPool;
  private readonly coalSheavePool: KinInstPool;
  private readonly iceSkaterPool: KinInstPool;
  private readonly beachSwimmerPool: KinInstPool;
  private readonly cafePatronPool: KinInstPool;
  private readonly allPools: KinInstPool[];

  private turbines: CachedTurbine[] = [];
  private offshoreFarms: CachedOffshoreFarm[] = [];
  private windmills: CachedWindmill[] = [];
  private seaportCranes: CachedSeaportCrane[] = [];
  private modularGantryCranes: CachedSeaportCrane[] = [];
  private railYardCranes: CachedSeaportCrane[] = [];
  private quayCranes: CachedQuayCrane[] = [];
  private foundryCranes: CachedFoundryCrane[] = [];
  private drawbridges: CachedDrawbridgeLeafTile[] = [];
  private fountains: CachedFountain[] = [];
  private floodDams: CachedFloodDam[] = [];
  private pumpjacks: CachedPumpjack[] = [];
  private refineryFlares: CachedRefineryFlare[] = [];
  private coalHeadframes: CachedCoalHeadframe[] = [];
  private iceRinks: CachedIceRink[] = [];
  private beachSwimmers: CachedBeachSwimmer[] = [];
  private cafeTerraces: CachedCafeTerrace[] = [];
  private readonly floodGateClosedByKey = new Map<number, number>();
  private readonly _berthedX = new Float32Array(32);
  private readonly _berthedY = new Float32Array(32);

  /** Smooth persistent rotor angles keyed by `ty * MAP_SIZE + tx` (prevents jumps on wind gusts). */
  private readonly turbineAngle = new Map<number, number>();
  /** Same for offshore farms (one angle per farm). */
  private readonly offshoreAngle = new Map<number, number>();
  private readonly windmillAngle = new Map<number, number>();
  /** Smooth persistent drawbridge open progress `∈ [0, 1]` keyed by `ty * MAP_SIZE + tx`. */
  private readonly drawbridgePhase = new Map<number, number>();
  /** Seconds each rising leaf has waited for vehicles to drive off it. */
  private readonly leafClearWait = new Map<number, number>();
  /** Scratch: max published phase per span tile this frame. */
  private _wx = 0;
  private _wy = 0;
  private _wz = 0;
  private readonly _gantry: GantryEval = { v: 0, spreaderY: 0, hasContainer: false, sway: 0 };
  private readonly _pubPhase = new Map<number, number>();

  /** Rescan scheduling: structure edits, finished watched sites, 2.5 s throttle, defer + per-frame token. */
  public readonly rescanGate = new RescanGate(100, KINETIC_INFRA_CFG.rescanSec);
  private lastTimeSec = -1;
  private disposed = false;

  // Frame telemetry
  private activeCounts: KineticActiveCounts = {
    windTurbines: 0,
    windmills: 0,
    gantryCranes: 0,
    drawbridgeLeaves: 0,
    fountains: 0,
  };

  // Pre-allocated math scratch objects (zero per-frame heap allocations)
  private readonly _mat = new THREE.Matrix4();
  private readonly _basis = new THREE.Matrix4();
  private readonly _quat = new THREE.Quaternion();
  private readonly _pos = new THREE.Vector3();
  private readonly _scale = new THREE.Vector3();
  private readonly _col = new THREE.Color();
  private readonly _vx = new THREE.Vector3();
  private readonly _vy = new THREE.Vector3();
  private readonly _vz = new THREE.Vector3();

  constructor(root: THREE.Group) {
    this.group.name = 'kinetic-infra-3d';
    root.add(this.group);

    this.turbine3Pool = createKinInstPool(
      this.group,
      'kin-wind-turbine-rotors',
      buildWindTurbineRotorGeo(false),
      this.matteMat,
      KINETIC_INFRA_CFG.turbine3Cap
    );
    this.turbine2Pool = createKinInstPool(
      this.group,
      'kin-wind-turbine-broken',
      buildWindTurbineRotorGeo(true),
      this.matteMat,
      KINETIC_INFRA_CFG.turbine2Cap
    );
    this.windmillPool = createKinInstPool(
      this.group,
      'kin-farm-windmills',
      buildWindmillSailGeo(),
      this.matteMat,
      KINETIC_INFRA_CFG.windmillCap
    );
    this.gantryTrolleyPool = createKinInstPool(
      this.group,
      'kin-gantry-trolleys',
      buildGantryTrolleyGeo(),
      this.metalMat,
      KINETIC_INFRA_CFG.gantryTrolleyCap,
      { tinted: true }
    );
    this.craneSpreaderPool = createKinInstPool(
      this.group,
      'kin-crane-spreaders',
      buildCraneSpreaderGeo(),
      this.metalMat,
      KINETIC_INFRA_CFG.craneSpreaderCap,
      { tinted: true }
    );
    this.cablePool = createKinInstPool(
      this.group,
      'kin-crane-cables',
      buildCableGeo(),
      this.metalMat,
      KINETIC_INFRA_CFG.cableCap
    );
    this.containerPool = createKinInstPool(
      this.group,
      'kin-crane-containers',
      buildContainerGeo(),
      this.metalMat,
      KINETIC_INFRA_CFG.containerCap,
      { tinted: true }
    );
    this.foundryTrolleyPool = createKinInstPool(
      this.group,
      'kin-foundry-trolleys',
      buildFoundryTrolleyGeo(),
      this.metalMat,
      KINETIC_INFRA_CFG.foundryTrolleyCap
    );
    this.foundryLadlePool = createKinInstPool(
      this.group,
      'kin-foundry-ladles',
      buildFoundryLadleGeo(),
      this.metalMat,
      KINETIC_INFRA_CFG.foundryLadleCap
    );
    this.foundryPourPool = createKinInstPool(
      this.group,
      'kin-foundry-pour',
      buildFoundryPourGeo(),
      this.metalMat,
      KINETIC_INFRA_CFG.foundryPourCap,
      { shadows: false }
    );
    this.drawbridgeLeafPool = createKinInstPool(
      this.group,
      'kin-drawbridge-leaves',
      buildDrawbridgeLeafGeo(0.38),
      this.matteMat,
      KINETIC_INFRA_CFG.drawbridgeLeafCap
    );
    this.drawbridgeLeafLongPool = createKinInstPool(
      this.group,
      'kin-drawbridge-leaves-long',
      buildDrawbridgeLeafGeo(0.86),
      this.matteMat,
      KINETIC_INFRA_CFG.drawbridgeLeafLongCap
    );
    this.drawbridgeGatePool = createKinInstPool(
      this.group,
      'kin-drawbridge-gates',
      buildDrawbridgeGateArmGeo(),
      this.matteMat,
      KINETIC_INFRA_CFG.drawbridgeGateCap
    );
    this.drawbridgePostPool = createKinInstPool(
      this.group,
      'kin-drawbridge-posts',
      buildDrawbridgePostGeo(),
      this.metalMat,
      KINETIC_INFRA_CFG.drawbridgePostCap
    );
    this.fountainJetPool = createKinInstPool(
      this.group,
      'kin-fountain-jets',
      buildFountainJetGeo(),
      this.waterMat,
      KINETIC_INFRA_CFG.fountainJetCap,
      { alpha: true, shadows: false }
    );
    this.fountainRipplePool = createKinInstPool(
      this.group,
      'kin-fountain-ripples',
      buildFountainRippleGeo(),
      this.waterMat,
      KINETIC_INFRA_CFG.fountainRippleCap,
      { alpha: true, shadows: false }
    );
    const damGateGeo = new THREE.BoxGeometry(0.6, 0.14, 0.045);
    damGateGeo.translate(0, 0.07, 0);
    this.floodDamGatePool = createKinInstPool(
      this.group,
      'kin-flood-dam-gates',
      damGateGeo,
      this.metalMat,
      KINETIC_INFRA_CFG.floodDamGateCap
    );
    this.pumpjackBeamPool = createKinInstPool(
      this.group,
      'kin-oil-pumpjacks',
      buildPumpjackBeamGeo(),
      this.metalMat,
      KINETIC_INFRA_CFG.pumpjackCap
    );
    this.pumpjackRodPool = createKinInstPool(
      this.group,
      'kin-oil-pumpjack-rods',
      buildPumpjackRodGeo(),
      this.metalMat,
      KINETIC_INFRA_CFG.pumpjackCap
    );
    this.pumpjackCrankPool = createKinInstPool(
      this.group,
      'kin-oil-pumpjack-cranks',
      buildPumpjackCrankGeo(),
      this.metalMat,
      KINETIC_INFRA_CFG.pumpjackCap
    );
    this.pumpjackPitmanPool = createKinInstPool(
      this.group,
      'kin-oil-pumpjack-pitmans',
      buildPumpjackPitmanGeo(),
      this.metalMat,
      KINETIC_INFRA_CFG.pumpjackCap
    );
    this.refineryFlarePool = createKinInstPool(
      this.group,
      'kin-refinery-flares',
      buildRefineryFlareGeo(),
      this.matteMat,
      KINETIC_INFRA_CFG.refineryFlareCap,
      { shadows: false }
    );
    this.coalSheavePool = createKinInstPool(
      this.group,
      'kin-coal-sheaves',
      buildCoalSheaveGeo(),
      this.metalMat,
      KINETIC_INFRA_CFG.coalSheaveCap,
      { tinted: true }
    );
    this.iceSkaterPool = createKinInstPool(
      this.group,
      'kin-ice-skaters',
      buildIceSkaterGeo(),
      this.matteMat,
      KINETIC_INFRA_CFG.iceSkaterCap,
      { tinted: true }
    );
    this.beachSwimmerPool = createKinInstPool(
      this.group,
      'kin-beach-swimmers',
      buildBeachSwimmerGeo(),
      this.matteMat,
      KINETIC_INFRA_CFG.beachSwimmerCap,
      { tinted: true, shadows: false }
    );
    this.cafePatronPool = createKinInstPool(
      this.group,
      'kin-cafe-patrons',
      buildCafePatronGeo(),
      this.matteMat,
      KINETIC_INFRA_CFG.cafePatronCap,
      { tinted: true, shadows: false }
    );

    this.allPools = [
      this.turbine3Pool,
      this.turbine2Pool,
      this.windmillPool,
      this.gantryTrolleyPool,
      this.craneSpreaderPool,
      this.cablePool,
      this.containerPool,
      this.foundryTrolleyPool,
      this.foundryLadlePool,
      this.foundryPourPool,
      this.drawbridgeLeafPool,
      this.drawbridgeLeafLongPool,
      this.drawbridgeGatePool,
      this.drawbridgePostPool,
      this.fountainJetPool,
      this.fountainRipplePool,
      this.floodDamGatePool,
      this.pumpjackBeamPool,
      this.pumpjackRodPool,
      this.pumpjackCrankPool,
      this.pumpjackPitmanPool,
      this.refineryFlarePool,
      this.coalSheavePool,
      this.iceSkaterPool,
      this.beachSwimmerPool,
      this.cafePatronPool,
    ];
  }

  public invalidate(): void {
    this.rescanGate.invalidate();
    this.floodGateClosedByKey.clear();
  }

  public getActiveCounts(): KineticActiveCounts {
    return {
      windTurbines: this.activeCounts.windTurbines,
      windmills: this.activeCounts.windmills,
      gantryCranes: this.activeCounts.gantryCranes,
      drawbridgeLeaves: this.activeCounts.drawbridgeLeaves,
      fountains: this.activeCounts.fountains,
    };
  }

  /** Compose world transform from right/up/fwd unit axes, position, and scale (zero allocations). */
  private composeBasis(
    rx: number,
    ry: number,
    rz: number,
    ux: number,
    uy: number,
    uz: number,
    fx: number,
    fy: number,
    fz: number,
    px: number,
    py: number,
    pz: number,
    sx = 1,
    sy = 1,
    sz = 1
  ): THREE.Matrix4 {
    this._vx.set(rx, ry, rz);
    this._vy.set(ux, uy, uz);
    this._vz.set(fx, fy, fz);
    this._basis.makeBasis(this._vx, this._vy, this._vz);
    this._pos.set(px, py, pz);
    this._scale.set(sx, sy, sz);
    this._quat.setFromRotationMatrix(this._basis);
    this._mat.compose(this._pos, this._quat, this._scale);
    return this._mat;
  }

  private emitInstance(
    pool: KinInstPool,
    mat: THREE.Matrix4,
    lit: boolean,
    colorHex?: string,
    alpha = 1
  ): void {
    const idx = pool.count;
    if (idx >= pool.cap) return;
    pool.count = idx + 1;
    pool.mesh.setMatrixAt(idx, mat);
    pool.litArr[idx] = lit ? 1 : 0;
    if (pool.tinted) {
      pool.mesh.setColorAt(idx, this._col.set(colorHex ?? '#ffffff'));
    }
    if (pool.alphaArr) {
      pool.alphaArr[idx] = alpha;
    }
  }

  private emitCable(wx: number, yBot: number, yTop: number, wz: number): void {
    const len = yTop - yBot;
    if (len <= 0.002) return;
    this.composeBasis(1, 0, 0, 0, 1, 0, 0, 0, 1, wx, yBot, wz, 1, len, 1);
    this.emitInstance(this.cablePool, this._mat, false);
  }

  private commitPool(pool: KinInstPool): void {
    const count = pool.count;
    pool.mesh.count = count;
    pool.mesh.visible = count > 0;
    if (count > 0) {
      markUsedRange(pool.mesh.instanceMatrix, count);
      markUsedRange(pool.litAttr, count);
      if (pool.tinted && pool.mesh.instanceColor) {
        markUsedRange(pool.mesh.instanceColor, count);
      }
      if (pool.alphaAttr) {
        markUsedRange(pool.alphaAttr, count);
      }
    }
  }

  /* ---------------------------------------------------------------------------------------- */
  /* Map Rescan                                                                               */
  /* ---------------------------------------------------------------------------------------- */

  private rescan(state: WorldState): void {
    const tiles = state.tiles;
    const hMap = tiles.length;
    const wMap = hMap > 0 ? tiles[0].length : 0;

    // Spans may have changed: drop stale published phases; `update` republishes every tracked span this frame.
    clearDrawbridgeLiftPhases();

    const turbines: CachedTurbine[] = [];
    const offshoreFarms: CachedOffshoreFarm[] = [];
    const windmills: CachedWindmill[] = [];
    const seaportCranes: CachedSeaportCrane[] = [];
    const modularGantryCranes: CachedSeaportCrane[] = [];
    const railYardCranes: CachedSeaportCrane[] = [];
    const quayCranes: CachedQuayCrane[] = [];
    const foundryCranes: CachedFoundryCrane[] = [];
    const drawbridges: CachedDrawbridgeLeafTile[] = [];
    const fountains: CachedFountain[] = [];
    const floodDams: CachedFloodDam[] = [];
    const pumpjacks: CachedPumpjack[] = [];
    const refineryFlares: CachedRefineryFlare[] = [];
    const coalHeadframes: CachedCoalHeadframe[] = [];
    const iceRinks: CachedIceRink[] = [];
    const beachSwimmers: CachedBeachSwimmer[] = [];
    const cafeTerraces: CachedCafeTerrace[] = [];
    const sandSwimmersReserve: CachedBeachSwimmer[] = [];

    const activeTurbineKeys = new Set<number>();
    const activeOffshoreKeys = new Set<number>();
    const activeWindmillKeys = new Set<number>();
    const activeDrawbridgeKeys = new Set<number>();

    const districtThemes = new Map<number, DistrictArchTheme>();
    if (state.districts) {
      for (let i = 0; i < state.districts.length; i++) {
        const d = state.districts[i];
        if (d.archTheme) districtThemes.set(d.id, d.archTheme);
      }
    }

    const mesh = getTerrainMeshCache();
    mesh.rebuildIfNeeded(
      tiles,
      state.renderDirtyVersion,
      state.dirtyTileCoords,
      state.dirtyTileOverflow,
      state.renderFullDirtyVersion,
      state.dirtyTileSeqBase
    );

    const addFountain = (
      fr: RideLotFrame,
      tx: number,
      ty: number,
      u: number,
      v: number,
      r: number,
      yLocal: number,
      salt: number,
      heightScale = 1,
      skipCrown = false,
      rad0Frac = 0.14,
      skipInWinterRink = false
    ): void => {
      const [wx, wy, wz] = lotLocalToWorld(fr, u, yLocal, v);
      fountains.push({
        tx,
        ty,
        wx,
        wy,
        wz,
        r,
        seed: hash01(tx, ty, salt) * 17.3 + salt * 0.37,
        heightScale,
        skipCrown,
        rad0Frac,
        skipInWinterRink,
      });
    };

    for (let ty = 0; ty < hMap; ty++) {
      const row = tiles[ty];
      for (let tx = 0; tx < wMap; tx++) {
        const t = row[tx];
        const st = t.structure;
        if (st === 'none') {
          if (
            t.elevation === 0 &&
            t.terrain !== 'lava' &&
            hash01(tx, ty, 7811) < 0.42
          ) {
            const n0 = tiles[ty - 1]?.[tx];
            const n1 = tiles[ty + 1]?.[tx];
            const n2 = tiles[ty]?.[tx - 1];
            const n3 = tiles[ty]?.[tx + 1];
            const nearResort =
              (n0 && (n0.parkStyle === 'beach_boardwalk' || n0.structure === 'beach_resort')) ||
              (n1 && (n1.parkStyle === 'beach_boardwalk' || n1.structure === 'beach_resort')) ||
              (n2 && (n2.parkStyle === 'beach_boardwalk' || n2.structure === 'beach_resort')) ||
              (n3 && (n3.parkStyle === 'beach_boardwalk' || n3.structure === 'beach_resort'));
            const nearSand =
              (n0 && n0.terrain === 'sand' && n0.elevation > 0 && n0.ownerCivId !== null) ||
              (n1 && n1.terrain === 'sand' && n1.elevation > 0 && n1.ownerCivId !== null) ||
              (n2 && n2.terrain === 'sand' && n2.elevation > 0 && n2.ownerCivId !== null) ||
              (n3 && n3.terrain === 'sand' && n3.elevation > 0 && n3.ownerCivId !== null);
            if (nearResort && beachSwimmers.length < KINETIC_INFRA_CFG.beachSwimmerCap) {
              beachSwimmers.push({
                tx,
                ty,
                wx: tx + 0.5 + (hash01(tx, ty, 7812) - 0.5) * 0.25,
                wz: ty + 0.5 + (hash01(tx, ty, 7813) - 0.5) * 0.25,
                seed: hash01(tx, ty, 7814) * 6.283,
              });
            } else if (nearSand && beachSwimmers.length + sandSwimmersReserve.length < KINETIC_INFRA_CFG.beachSwimmerCap) {
              sandSwimmersReserve.push({
                tx,
                ty,
                wx: tx + 0.5 + (hash01(tx, ty, 7812) - 0.5) * 0.25,
                wz: ty + 0.5 + (hash01(tx, ty, 7813) - 0.5) * 0.25,
                seed: hash01(tx, ty, 7814) * 6.283,
              });
            }
          }
          continue;
        }

        // 3. Drawbridges (both standalone `drawbridge` and `bridge` with `bridgeKind === 'drawbridge'`)
        if (st === 'drawbridge' || (st === 'bridge' && t.bridgeKind === 'drawbridge')) {
          const info = getBridgeSpanInfo(tiles, tx, ty);
          const latCount = info.latMax - info.latMin + 1;
          if (latCount >= 2 && !info.isLatPrimary) continue;
          const leafSides = computeDrawbridgeLeafSides(info);
          if (leafSides.length === 0) continue;
          const key = ty * MAP_SIZE + tx;
          activeDrawbridgeKeys.add(key);
          if (!this.drawbridgePhase.has(key)) {
            this.drawbridgePhase.set(key, t.drawbridgeOpen ? 1 : 0);
          }
          const isEW = info.axis === 'EW';
          const deckYAt = (u: number): number =>
            getBridgeDeckHeightWithInfo(mesh, tiles, tx, ty, isEW ? 0.5 + u : 0.5, isEW ? 0.5 : 0.5 + u, info);
          const spanKeys = collectDrawbridgeSpanKeys(tiles, info, tx, ty);
          // A straight wide bridge lifts every lane here; on a diagonal or curve only this tile is known to
          const straight = !info.diagAxis && !info.spanCoords;
          const leafKeys = !straight ? [key] : spanKeys.filter((k) => (isEW ? k % MAP_SIZE === tx : Math.floor(k / MAP_SIZE) === ty));
          drawbridges.push({
            leafKeys,
            key,
            tx,
            ty,
            cx: tx + 0.5,
            cz: ty + 0.5,
            axis: info.axis,
            leafSides,
            seats: leafSides.map((s) => drawbridgeLeafSeat(deckYAt, s, drawbridgeLeafRun(leafSides.length))),
            spanKeys,
          });
          continue;
        }

        if (!isMultiTilePrimary(t)) continue;
        if (t.buildProgress < 100) {
          // Unfinished: no animation yet. Watch it so a progress-only dirty mark rescans once it completes.
          if (KINETIC_STRUCTURES.has(st)) this.rescanGate.watch(tx, ty);
          continue;
        }

        if (st === 'flood_dam') {
          const fr = resolveRideLotFrame(tiles, t, tx, ty);
          floodDams.push({ tx, ty, frame: fr });
          continue;
        }

        // 1A. Wind Turbines
        if (st === 'wind_turbine') {
          const fr = resolveRideLotFrame(tiles, t, tx, ty);
          const Ht = 0.78 + hash01(tx, ty, 712) * 0.06;
          const key = ty * MAP_SIZE + tx;
          const phase0 = hash01(tx, ty, 713) * Math.PI * 2;
          activeTurbineKeys.add(key);
          if (!this.turbineAngle.has(key)) this.turbineAngle.set(key, phase0);
          turbines.push({
            key,
            tx,
            ty,
            frame: fr,
            hubY: 0.034 + Ht,
            baseOmega: 1.6 * (0.86 + hash01(tx, ty, 714) * 0.28),
            phase0,
          });
          continue;
        }

        // 1A'. Offshore wind farms: the static towers come from the same sites (buildings/cleanTech/plants.ts)
        if (st === 'offshore_wind') {
          const fr = resolveRideLotFrame(tiles, t, tx, ty);
          const r = seededR(tx, ty, effectiveDesignSeed(t));
          const sites = offshoreTurbineSites(r);
          const key = ty * MAP_SIZE + tx;
          activeOffshoreKeys.add(key);
          if (!this.offshoreAngle.has(key)) this.offshoreAngle.set(key, sites[0].phase);
          offshoreFarms.push({ key, tx, ty, frame: fr, sites, baseOmega: 0.8 * (0.86 + r(809) * 0.28) });
          continue;
        }

        // 1B. Era-3 Farm Windmills
        if (st === 'farm') {
          const civ = state.getCiv(t.ownerCivId);
          const era = tileStyleEra(t.structureEra || civ?.era || 1, tx, ty);
          if (era !== 3) continue;
          if (hash01(tx, ty, 402) < 0.6) continue;
          const variant = t.variant > 0 ? t.variant % 3 : Math.floor(hash01(tx, ty, 1) * 3);
          if (variant !== 1) continue;
          const fr = resolveRideLotFrame(tiles, t, tx, ty);
          const key = ty * MAP_SIZE + tx;
          const phase0 = hash01(tx, ty, 721) * Math.PI * 2;
          activeWindmillKeys.add(key);
          if (!this.windmillAngle.has(key)) this.windmillAngle.set(key, phase0);
          windmills.push({
            key,
            tx,
            ty,
            frame: fr,
            baseOmega: 0.95 * (0.85 + hash01(tx, ty, 722) * 0.3),
            phase0,
          });
          continue;
        }

        // 2A. Cargo Seaport Twin Ship-to-Shore Gantry Cranes
        if (st === 'cargo_seaport') {
          const sz = getMultiTileSize(t);
          const baseFr = resolveRideLotFrame(tiles, t, tx, ty);
          const waterWorld = waterWorldSides(tiles, tx, ty, sz.w, sz.h);
          const waterIdx = waterWorld.findIndex(Boolean);
          const rot =
            t.buildingRot !== undefined
              ? ((t.buildingRot % 4) + 4) % 4
              : waterIdx >= 0
                ? waterIdx
                : baseFr.rot;
          const fr = frameWithRot(tx, ty, sz.w, sz.h, tileBaseY(t), rot);
          const basePhase = hash01(tx, ty, 731);
          seaportCranes.push(
            { tx, ty, frame: fr, cu: -fr.hu * 0.42, craneIdx: 0, phase0: basePhase },
            { tx, ty, frame: fr, cu: fr.hu * 0.42, craneIdx: 1, phase0: (basePhase + 0.42) % 1 }
          );
          continue;
        }

        // 2A-mod. Modular Ship-to-Shore Gantry Crane (1x1)
        if (st === 'gantry_crane') {
          const baseFr = resolveRideLotFrame(tiles, t, tx, ty);
          const waterWorld = waterWorldSides(tiles, tx, ty, 1, 1);
          const waterIdx = waterWorld.findIndex(Boolean);
          const rot =
            t.buildingRot !== undefined
              ? ((t.buildingRot % 4) + 4) % 4
              : waterIdx >= 0
                ? waterIdx
                : baseFr.rot;
          const fr = frameWithRot(tx, ty, 1, 1, tileBaseY(t), rot);
          modularGantryCranes.push({
            tx,
            ty,
            frame: fr,
            cu: 0,
            craneIdx: 0,
            phase0: hash01(tx, ty, 737),
          });
          continue;
        }

        // 2A-rmg. Intermodal Rail-Transfer Yard Overhead RMG Crane (2x2)
        if (st === 'rail_transfer_yard') {
          const sz = getMultiTileSize(t);
          const baseFr = resolveRideLotFrame(tiles, t, tx, ty);
          const rot = baseFr.hu < baseFr.hv ? (baseFr.rot + 1) % 4 : baseFr.rot;
          const fr = frameWithRot(tx, ty, sz.w, sz.h, tileBaseY(t), rot);
          railYardCranes.push({
            tx,
            ty,
            frame: fr,
            cu: 0,
            craneIdx: 0,
            phase0: hash01(tx, ty, 739),
          });
          continue;
        }

        // 2B. Quay Harbour Gantry Cranes
        if (st === 'quay') {
          const sz = getMultiTileSize(t);
          const theme: DistrictArchTheme = (t.districtId != null ? districtThemes.get(t.districtId) : undefined) ?? 'auto_era';
          const district = lotDistrict({ tiles, tx, ty, w: sz.w, h: sz.h, theme });
          if (district !== 'port') continue;
          const fr = resolveRideLotFrame(tiles, t, tx, ty);
          const waterWorld = waterWorldSides(tiles, tx, ty, sz.w, sz.h);
          const waterSides = localSides(waterWorld, fr.rot);
          const open: number[] = [];
          for (let d = 0; d < 4; d++) {
            if (waterSides[d] && isOpenWaterLocalSide(tiles, fr, tx, ty, sz.w, sz.h, d)) open.push(d);
          }
          if (open.length === 0) continue;
          const civ = state.getCiv(t.ownerCivId);
          const era = tileStyleEra(t.structureEra || civ?.era || 1, tx, ty);
          const isWorkingQuay = era >= 3 && hash01(tx, ty, 402) < 0.6;
          if (!isWorkingQuay && hash01(tx, ty, 461) >= 0.8) continue;
          const d0 = open[0];
          const half = d0 === 0 || d0 === 2 ? fr.hv : fr.hu;
          const accentHex = QUAY_CRANE_ACCENTS[Math.floor(hash01(tx, ty, 460) * QUAY_CRANE_ACCENTS.length) % QUAY_CRANE_ACCENTS.length];
          quayCranes.push({
            tx,
            ty,
            frame: fr,
            d0,
            half,
            accentHex,
            phase0: hash01(tx, ty, 741),
          });
          continue;
        }

        // 2C. Titan Foundry Overhead Bridge Crane
        if (st === 'titan_foundry') {
          const fr = resolveRideLotFrame(tiles, t, tx, ty);
          foundryCranes.push({
            tx,
            ty,
            frame: fr,
            phase0: hash01(tx, ty, 751),
          });
          continue;
        }

        // 2D. Oil Pumpjacks, Refinery Flares & Coal Headframe Sheaves
        if (st === 'oil_derrick') {
          pumpjacks.push({
            tx,
            ty,
            frame: resolveRideLotFrame(tiles, t, tx, ty),
            seed: hash01(tx, ty, 761) * 6.283,
          });
          continue;
        }
        if (st === 'refinery') {
          refineryFlares.push({
            tx,
            ty,
            frame: resolveRideLotFrame(tiles, t, tx, ty),
            seed: hash01(tx, ty, 763) * 6.283,
          });
          continue;
        }
        if (st === 'coal_mine') {
          const fr = resolveRideLotFrame(tiles, t, tx, ty);
          const civ = state.getCiv(t.ownerCivId);
          const era = tileStyleEra(t.structureEra || civ?.era || 1, tx, ty);
          if (era <= 4) {
            const hx = fr.hu * 0.34;
            const hz = -fr.hv * 0.14;
            const wy = era <= 2 ? 0.008 + 0.34 + 0.014 + 0.044 : 0.008 + 0.43 + 0.012 + 0.05;
            coalHeadframes.push({
              tx,
              ty,
              frame: fr,
              era,
              wy,
              hx,
              hz,
              radius: era <= 2 ? 0.044 : 0.05,
              twin: era >= 3,
              tintHex: era <= 2 ? '#c8a57a' : '#98a4b0',
              seed: hash01(tx, ty, 767) * 6.283,
            });
          }
          continue;
        }

        // 4. Park, Plaza & Civic Fountains (also cache Winter ice-skating rink candidates)
        if (!FOUNTAIN_STRUCTURES.has(st)) continue;
        const fr = resolveRideLotFrame(tiles, t, tx, ty);
        const sz = getMultiTileSize(t);
        const civ = state.getCiv(t.ownerCivId);
        const era = tileStyleEra(t.structureEra || civ?.era || 1, tx, ty);
        const theme: DistrictArchTheme = (t.districtId != null ? districtThemes.get(t.districtId) : undefined) ?? 'auto_era';

        if (st === 'park') {
          const hasIceRink = hasWinterIceRink({ season: 'Winter', tx, ty, hu: fr.hu, hv: fr.hv, t });
          const classicVariant = !t.parkStyle || t.parkStyle === 'classic'
            ? pocketParkStyleIndex(tx, ty, t.variant)
            : -1;
          if (hasIceRink) {
            const ck = Math.min(1.55, Math.max(1, Math.min(fr.hu, fr.hv) / 0.5));
            iceRinks.push({
              tx,
              ty,
              frame: fr,
              rx: Math.min(fr.hu - 0.2, 0.19 * ck),
              rz: Math.min(fr.hv - 0.2, 0.19 * ck),
              seed: hash01(tx, ty, 769) * 6.283,
            });
          } else if (classicVariant === 2) {
            // Frozen Zen Koi Pond skaters stay inside one bridge-clear half-basin (|v| in [0.055*ck, 0.105*ck])
            const ck = Math.min(1.55, Math.max(1, Math.min(fr.hu, fr.hv) / 0.5));
            const side = ((tx + ty) & 1) === 0 ? 1 : -1;
            iceRinks.push({
              tx,
              ty,
              frame: fr,
              rx: Math.min(fr.hu - 0.2, 0.115 * ck),
              rz: Math.min(fr.hv - 0.2, 0.024 * ck),
              vOffset: side * 0.080 * ck,
              maxSkaters: 2,
              seed: hash01(tx, ty, 769) * 6.283,
            });
          }
          if (t.parkStyle === 'town_square') {
            const k = Math.min(fr.hu, fr.hv) / 0.5;
            const hasStatue = k >= 2;
            addFountain(fr, tx, ty, 0, 0, 0.15 * k, 0.015, 801, 1, hasStatue, hasStatue ? 0.34 : 0.14, hasIceRink);
          } else if (classicVariant === 0) {
            const ck = Math.min(1.55, Math.max(1, Math.min(fr.hu, fr.hv) / 0.5));
            addFountain(fr, tx, ty, 0, 0, 0.145 * ck, 0.016, 802, 1, false, 0.14, hasIceRink);
          }
        } else if (st === 'town_hall') {
          if (era <= 1) continue;
          if (describeCatalogLook('town_hall', tiles, tx, ty, sz.w, sz.h, era, t.level, theme, effectiveDesignSeed(t))) continue;
          addFountain(fr, tx, ty, 0, fr.hv - 0.068, Math.min(0.05, fr.hv * 0.08), 0.013, 803);
        } else if (st === 'mayors_manor') {
          if (era <= 1) continue;
          if (describeCatalogLook('mayors_manor', tiles, tx, ty, sz.w, sz.h, era, t.level, theme, effectiveDesignSeed(t))) continue;
          if (hash01(tx, ty, 402) < 0.5) continue; // buildTudorManor has no fountain
          if (era >= 5) {
            if (fr.hv >= 0.85) addFountain(fr, tx, ty, 0, fr.hv - 0.11, 0.052, 0.018, 804);
          } else {
            if (fr.hu >= 0.85 && fr.hv >= 0.85) {
              const v0 = -fr.hv + 0.09;
              const v1 = fr.hv - 0.28;
              const backV1 = v0 + (v1 - v0) * 0.48;
              addFountain(fr, tx, ty, 0, (backV1 + 0.004 + v1) * 0.5, 0.07, 0.015, 805);
            }
            if (fr.hv >= 0.85) {
              addFountain(fr, tx, ty, 0, fr.hv - 0.11, 0.045, 0.018, 806);
            }
          }
        } else if (st === 'campus_quad') {
          const cr = Math.min(0.26, Math.min(fr.hu, fr.hv) * 0.42);
          addFountain(fr, tx, ty, 0, 0, cr * 0.68, 0.017, 807);
        } else if (st === 'museum') {
          if (describeCatalogLook('museum', tiles, tx, ty, sz.w, sz.h, era, t.level, theme, effectiveDesignSeed(t))) continue;
          addFountain(fr, tx, ty, 0, fr.hv - 0.15, 0.08, 0.013, 808);
        } else if (st === 'opera_house') {
          if (describeCatalogLook('opera_house', tiles, tx, ty, sz.w, sz.h, era, t.level, theme, effectiveDesignSeed(t))) continue;
          if (hash01(tx, ty, 402) < 0.5) continue; // buildBeauxArtsOpera has no fountain
          const vm = fr.hv - 0.195;
          addFountain(fr, tx, ty, (-fr.hu + 0.07 - 0.252) * 0.5, vm, 0.09, 0.023, 809);
          addFountain(fr, tx, ty, (0.252 + fr.hu - 0.07) * 0.5, vm, 0.09, 0.023, 810);
        } else if (st === 'botanical_dome') {
          if (describeCatalogLook('botanical_dome', tiles, tx, ty, sz.w, sz.h, era, t.level, theme, effectiveDesignSeed(t))) continue;
          if (era >= 4 && hash01(tx, ty, 402) < 0.5) continue; // buildBiomeDomes has no fountain
          addFountain(fr, tx, ty, 0, fr.hv - 0.225, 0.062, 0.016, 811);
        } else if (st === 'art_museum') {
          if (describeCatalogLook('art_museum', tiles, tx, ty, sz.w, sz.h, era, t.level, theme, effectiveDesignSeed(t))) continue;
          addFountain(fr, tx, ty, -0.7, 0.74, 0.1, 0.013, 812);
          addFountain(fr, tx, ty, 0.7, 0.74, 0.1, 0.013, 813);
        } else if (st === 'theme_park_gate') {
          const sc = Math.min(fr.hu, fr.hv) / 1.5;
          addFountain(fr, tx, ty, 0, fr.hv * 0.44, 0.21 * sc, 0.021, 814);
        } else if (st === 'market') {
          if (sz.w < 2) continue;
          const style = resolveStyle(theme, era);
          if (style === 'glass' || Math.floor(hash01(tx, ty, 1) * 3) !== 0) continue;
          const district = lotDistrict({ tiles, tx, ty, w: sz.w, h: sz.h, theme });
          const probe = makeProbeLot(state, tiles, t, tx, ty, sz.w, sz.h, fr, era, theme);
          if (pickVariant('market', probe, district) !== null) continue;
          addFountain(fr, tx, ty, 0, 0, 0.17, 0.011, 815);
        } else if (st === 'neon_casino') {
          const cTheme = t.casinoTheme ?? casinoVariantAt(tx, ty);
          switch (cTheme) {
            case 'pyramid':
              addFountain(fr, tx, ty, 1.1, 0.5, 0.12, 0.008, 820);
              break;
            case 'fountain_tower':
              // Bellagio grand choreographed lake plumes
              addFountain(fr, tx, ty, -0.92, 0.6, 0.19, 0.008, 821, 1.45);
              addFountain(fr, tx, ty, -0.38, 0.6, 0.22, 0.008, 822, 1.65);
              addFountain(fr, tx, ty, 0.16, 0.6, 0.19, 0.008, 823, 1.45);
              break;
            case 'paris':
              addFountain(fr, tx, ty, -0.72, 0.98, 0.12, 0.008, 824);
              addFountain(fr, tx, ty, 0.72, 0.98, 0.12, 0.008, 825);
              break;
            case 'caesars':
              addFountain(fr, tx, ty, -0.8, 0.9, 0.13, 0.008, 826);
              addFountain(fr, tx, ty, 0.8, 0.9, 0.13, 0.008, 827);
              break;
            case 'resorts_world':
              addFountain(fr, tx, ty, 0.2, 0.78, 0.15, 0.026, 828);
              addFountain(fr, tx, ty, -1.0, 0.85, 0.12, 0.008, 829);
              break;
            case 'sphere':
              addFountain(fr, tx, ty, -1.1, 1.1, 0.12, 0.008, 830);
              addFountain(fr, tx, ty, 1.1, 1.1, 0.12, 0.008, 831);
              break;
            case 'guitar':
              addFountain(fr, tx, ty, -0.4, 0.85, 0.12, 0.008, 832);
              break;
            case 'venetian':
              addFountain(fr, tx, ty, -0.7, 0.98, 0.11, 0.008, 833);
              break;
            case 'mgm_grand':
              addFountain(fr, tx, ty, 0.92, 0.64, 0.12, 0.008, 834);
              break;
            case 'strat':
              addFountain(fr, tx, ty, 0.72, 0.72, 0.12, 0.008, 835);
              break;
          }
        }
      }
    }

    // Prune stale persistent phase entries for demolished tiles
    for (const k of this.turbineAngle.keys()) {
      if (!activeTurbineKeys.has(k)) this.turbineAngle.delete(k);
    }
    for (const k of this.offshoreAngle.keys()) {
      if (!activeOffshoreKeys.has(k)) this.offshoreAngle.delete(k);
    }
    for (const k of this.windmillAngle.keys()) {
      if (!activeWindmillKeys.has(k)) this.windmillAngle.delete(k);
    }
    for (const k of this.drawbridgePhase.keys()) {
      if (!activeDrawbridgeKeys.has(k)) this.drawbridgePhase.delete(k);
    }

    this.turbines = turbines;
    this.offshoreFarms = offshoreFarms;
    this.windmills = windmills;
    this.seaportCranes = seaportCranes;
    this.modularGantryCranes = modularGantryCranes;
    this.railYardCranes = railYardCranes;
    this.quayCranes = quayCranes;
    this.foundryCranes = foundryCranes;
    this.drawbridges = drawbridges;
    this.fountains = fountains;
    this.floodDams = floodDams;
    this.pumpjacks = pumpjacks;
    this.refineryFlares = refineryFlares;
    this.coalHeadframes = coalHeadframes;
    for (let i = 0; i < sandSwimmersReserve.length && beachSwimmers.length < KINETIC_INFRA_CFG.beachSwimmerCap; i++) {
      beachSwimmers.push(sandSwimmersReserve[i]);
    }
    this.iceRinks = iceRinks;
    this.beachSwimmers = beachSwimmers;
    // Collect outdoor Spring/Summer café terrace seating spots on finished bistro/market/cafe_promenade lots
    const totalRows = tiles.length;
    for (let ty = 1; ty < totalRows - 1 && cafeTerraces.length < KINETIC_INFRA_CFG.cafePatronCap; ty++) {
      const row = tiles[ty];
      const totalCols = row.length;
      for (let tx = 1; tx < totalCols - 1 && cafeTerraces.length < KINETIC_INFRA_CFG.cafePatronCap; tx++) {
        const t = row[tx];
        if (!t || t.buildProgress < 100) continue;
        const isCafe =
          t.structure === 'bistro' ||
          t.structure === 'market' ||
          t.plazaStyle === 'cafe_promenade' ||
          (t.structure === 'department_store' && hash01(tx, ty, 7601) <= 0.5);
        if (!isCafe) continue;
        const nearRoad =
          tiles[ty - 1]?.[tx]?.structure === 'road' ||
          tiles[ty + 1]?.[tx]?.structure === 'road' ||
          row[tx - 1]?.structure === 'road' ||
          row[tx + 1]?.structure === 'road';
        if (!nearRoad) continue;
        const wy = tileBaseY(t) + 0.008;
        cafeTerraces.push({
          tx,
          ty,
          wx: tx + 0.25 + hash01(tx, ty, 7602) * 0.5,
          wy,
          wz: ty + 0.25 + hash01(tx, ty, 7603) * 0.5,
          rotY: (hash01(tx, ty, 7604) * Math.PI * 2),
          seed: hash01(tx, ty, 7605) * 6.283,
        });
      }
    }
    this.cafeTerraces = cafeTerraces;
  }

  /* ---------------------------------------------------------------------------------------- */
  /* Per-Frame Update                                                                         */
  /* ---------------------------------------------------------------------------------------- */

  public update(
    state: WorldState,
    dt: number,
    timeSec: number,
    nightFactor: number,
    targetX: number,
    targetZ: number,
    cullR: number,
    emitter?: DynamicEmitter,
    farLod = false,
    deferRebuild = false,
    budget?: RescanFrameBudget | null
  ): void {
    if (this.disposed) return;

    const safeTime = Number.isFinite(timeSec) ? timeSec : 0;
    const rawDt =
      Number.isFinite(dt) && dt > 0
        ? dt
        : this.lastTimeSec >= 0 && safeTime > this.lastTimeSec
          ? safeTime - this.lastTimeSec
          : 0;
    const effDt = Math.min(5.0, Math.max(0, rawDt));
    this.lastTimeSec = safeTime;

    if (this.rescanGate.check(state, safeTime, deferRebuild, budget)) {
      this.rescan(state);
    }

    // Reset all write cursors
    for (let i = 0; i < this.allPools.length; i++) {
      this.allPools[i].count = 0;
    }

    let activeFountains = 0;

    // Drawbridge lift phases slew and publish for EVERY tracked span (not just those near the camera) so road users
    // see the true raised/closed state of off-screen bridges. Only instance emission below is culled.
    this.updateDrawbridgePhases(state.tiles, effDt);

    if (cullR > 0) {
      const cull2 = (cullR + 4) * (cullR + 4);
      const tiles = state.tiles;

      // 1A. Wind Turbines (v-y plane facing +u)
      for (let i = 0; i < this.turbines.length; i++) {
        const wt = this.turbines[i];
        const fr = wt.frame;
        const dx = fr.cx - targetX;
        const dz = fr.cz - targetZ;
        if (dx * dx + dz * dz > cull2) continue;

        const t = tiles[wt.ty]?.[wt.tx];
        if (!t || t.structure !== 'wind_turbine') continue;
        const broken = isTileBoarded(t);
        let ang = this.turbineAngle.get(wt.key) ?? wt.phase0;
        if (!broken && effDt > 0) {
          const wf = windSpeedFactor(state, fr.cx, fr.cz);
          ang += wt.baseOmega * wf * effDt;
          this.turbineAngle.set(wt.key, ang);
        }

        const ca = Math.cos(ang);
        const sa = Math.sin(ang);
        this.toWorld(fr, 0.075, wt.hubY, 0);
        const hx = this._wx, hy = this._wy, hz = this._wz;
        // Right-handed rotor basis: X' = +U (axis), Y' = cos(a)*Y + sin(a)*V, Z' = -sin(a)*Y + cos(a)*V
        this.composeBasis(
          fr.Ux,
          0,
          fr.Uz,
          sa * fr.Vx,
          ca,
          sa * fr.Vz,
          ca * fr.Vx,
          -sa,
          ca * fr.Vz,
          hx,
          hy,
          hz
        );
        this.emitInstance(broken ? this.turbine2Pool : this.turbine3Pool, this._mat, !broken);
      }

      // 1A'. Offshore wind farms: big rotors on the hubs of the static towers, same pool and wind as the land turbine
      for (let i = 0; i < this.offshoreFarms.length; i++) {
        const ow = this.offshoreFarms[i];
        const fr = ow.frame;
        const dx = fr.cx - targetX;
        const dz = fr.cz - targetZ;
        if (dx * dx + dz * dz > cull2) continue;

        const t = tiles[ow.ty]?.[ow.tx];
        if (!t || t.structure !== 'offshore_wind') continue;
        const broken = isTileBoarded(t);
        const sites = ow.sites;
        let ang = this.offshoreAngle.get(ow.key) ?? sites[0].phase;
        if (!broken && effDt > 0) {
          const wf = windSpeedFactor(state, fr.cx, fr.cz);
          ang += ow.baseOmega * wf * effDt;
          this.offshoreAngle.set(ow.key, ang);
        }
        for (let j = 0; j < sites.length; j++) {
          const site = sites[j];
          const a = ang + (site.phase - sites[0].phase);
          const ca = Math.cos(a);
          const sa = Math.sin(a);
          this.toWorld(fr, site.hubU, site.hubY, site.v);
          const hx = this._wx, hy = this._wy, hz = this._wz;
          this.composeBasis(
            fr.Ux,
            0,
            fr.Uz,
            sa * fr.Vx,
            ca,
            sa * fr.Vz,
            ca * fr.Vx,
            -sa,
            ca * fr.Vz,
            hx,
            hy,
            hz,
            site.k,
            site.k,
            site.k
          );
          this.emitInstance(broken ? this.turbine2Pool : this.turbine3Pool, this._mat, !broken);
        }
      }

      // 1B. Era-3 Farm Windmills (u-y plane spinning around +v)
      for (let i = 0; i < this.windmills.length; i++) {
        const wm = this.windmills[i];
        const fr = wm.frame;
        const dx = fr.cx - targetX;
        const dz = fr.cz - targetZ;
        if (dx * dx + dz * dz > cull2) continue;

        const t = tiles[wm.ty]?.[wm.tx];
        if (!t || t.structure !== 'farm') continue;
        const frozen = isTileBoarded(t);
        let ang = this.windmillAngle.get(wm.key) ?? wm.phase0;
        if (!frozen && effDt > 0) {
          const wf = windSpeedFactor(state, fr.cx, fr.cz);
          ang += wm.baseOmega * wf * effDt;
          this.windmillAngle.set(wm.key, ang);
        }

        const ca = Math.cos(ang);
        const sa = Math.sin(ang);
        this.toWorld(fr, -fr.hu + 0.21, 0.215, -fr.hv + 0.308);
        const hx = this._wx, hy = this._wy, hz = this._wz;
        // Right-handed sail basis: X' = cos(a)*U + sin(a)*Y, Y' = -sin(a)*U + cos(a)*Y, Z' = +V
        this.composeBasis(
          ca * fr.Ux,
          sa,
          ca * fr.Uz,
          -sa * fr.Ux,
          ca,
          -sa * fr.Uz,
          fr.Vx,
          0,
          fr.Vz,
          hx,
          hy,
          hz
        );
        this.emitInstance(this.windmillPool, this._mat, !frozen);
      }

      // 2A. Cargo Seaport Twin Ship-to-Shore Gantry Cranes
      for (let i = 0; i < this.seaportCranes.length; i++) {
        const cr = this.seaportCranes[i];
        const fr = cr.frame;
        const dx = fr.cx - targetX;
        const dz = fr.cz - targetZ;
        if (dx * dx + dz * dz > cull2) continue;

        const t = tiles[cr.ty]?.[cr.tx];
        if (!t || t.structure !== 'cargo_seaport') continue;
        const inactive = isTileBoarded(t) || Boolean(t.blockaded) || isTileUnpowered(t);

        const trolleyTopY = 0.928;
        const trolleyBotY = 0.886;
        const vBerth = fr.hv + 0.18;
        const vQuay = fr.hv - 0.58;
        const cycleTime = safeTime / 14.0 + cr.phase0;
        const cycleIdx = Math.floor(cycleTime);

        let vPos: number;
        let spreaderY: number;
        let hasContainer: boolean;
        let sway: number;
        if (inactive) {
          vPos = fr.hv - 0.1;
          spreaderY = 0.62;
          hasContainer = false;
          sway = 0;
        } else {
          const ev = evaluateGantryCycle(this._gantry, cycleTime, vBerth, vQuay, 0.62, 0.08, 0.124);
          vPos = ev.v;
          spreaderY = ev.spreaderY;
          hasContainer = ev.hasContainer;
          sway = ev.sway;
        }

        // Trolley carriage riding flush under orange boom
        this.toWorld(fr, cr.cu, trolleyTopY, vPos);
        const txW = this._wx, tyW = this._wy, tzW = this._wz;
        this.composeBasis(fr.Ux, 0, fr.Uz, 0, 1, 0, fr.Vx, 0, fr.Vz, txW, tyW, tzW, 1.04, 1.0, 1.02);
        this.emitInstance(this.gantryTrolleyPool, this._mat, !inactive, '#e0802f');

        // Subtle warm night worklight below active lit seaport trolley
        if (!inactive && nightFactor > 0.2 && emitter) {
          emitter.emitLight(txW, tyW - 0.052, tzW, 1.0, 0.84, 0.56, 0.16);
        }

        // Twin hoist wire ropes from trolley underside down to spreader headblock
        const swayV = vPos + sway;
        const cableTopY = fr.y0 + trolleyBotY;
        const cableBotY = fr.y0 + spreaderY + 0.022;
        this.toWorld(fr, cr.cu - 0.024, 0, swayV);
        const cLx = this._wx, cLz = this._wz;
        this.toWorld(fr, cr.cu + 0.024, 0, swayV);
        const cRx = this._wx, cRz = this._wz;
        this.emitCable(cLx, cableBotY, cableTopY, cLz);
        this.emitCable(cRx, cableBotY, cableTopY, cRz);

        // Container spreader beam (matched to static yard container width)
        this.toWorld(fr, cr.cu, spreaderY, swayV);
        const sxW = this._wx, syW = this._wy, szW = this._wz;
        this.composeBasis(fr.Ux, 0, fr.Uz, 0, 1, 0, fr.Vx, 0, fr.Vz, sxW, syW, szW, 0.76, 1.0, 1.02);
        this.emitInstance(this.craneSpreaderPool, this._mat, !inactive, '#e6b830');

        // Colorful corrugated ISO shipping container locked under spreader (matching static yard containers)
        if (hasContainer) {
          const colIdx = Math.abs(cycleIdx * 3 + cr.tx * 7 + cr.ty * 13 + cr.craneIdx * 5) % CONTAINER_HEX.length;
          this.composeBasis(
            fr.Ux,
            0,
            fr.Uz,
            0,
            1,
            0,
            fr.Vx,
            0,
            fr.Vz,
            sxW,
            syW + 0.002,
            szW,
            0.074,
            0.068,
            0.196
          );
          this.emitInstance(this.containerPool, this._mat, !inactive, CONTAINER_HEX[colIdx]);
        }
      }

      // 2A-mod. Modular Seaport Ship-to-Shore Gantry Cranes (accelerated loading when cargo_ship berths)
      if (this.modularGantryCranes.length > 0) {
        let berthedCount = 0;
        for (let ui = 0; ui < state.units.length && berthedCount < this._berthedX.length; ui++) {
          const u = state.units[ui];
          if (u.role === 'cargo_ship' && u.hp > 0 && (u.berthTimer ?? 0) > 0) {
            this._berthedX[berthedCount] = u.x;
            this._berthedY[berthedCount] = u.y;
            berthedCount++;
          }
        }
        for (let i = 0; i < this.modularGantryCranes.length; i++) {
          const cr = this.modularGantryCranes[i];
          const fr = cr.frame;
          const dx = fr.cx - targetX;
          const dz = fr.cz - targetZ;
          if (dx * dx + dz * dz > cull2) continue;

          const t = tiles[cr.ty]?.[cr.tx];
          if (!t || t.structure !== 'gantry_crane') continue;
          const inactive = isTileBoarded(t) || Boolean(t.blockaded) || isTileUnpowered(t);
          let shipBerthedNear = false;
          for (let bi = 0; bi < berthedCount; bi++) {
            if (Math.hypot(this._berthedX[bi] - (cr.tx + 0.5), this._berthedY[bi] - (cr.ty + 0.5)) <= 3.5) {
              shipBerthedNear = true;
              break;
            }
          }
          const trolleyTopY = 0.62;
          const trolleyBotY = 0.585;
          const vBerth = 0.78;
          const vQuay = -0.32;
          const periodSec = shipBerthedNear ? 8.5 : 15.0;
          const cycleTime = safeTime / periodSec + cr.phase0;
          const cycleIdx = Math.floor(cycleTime);

          let vPos: number;
          let spreaderY: number;
          let hasContainer: boolean;
          let sway: number;
          if (inactive) {
            vPos = 0.12;
            spreaderY = 0.42;
            hasContainer = false;
            sway = 0;
          } else {
            const ev = evaluateGantryCycle(this._gantry, cycleTime, vBerth, vQuay, 0.44, 0.06, 0.085);
            vPos = ev.v;
            spreaderY = ev.spreaderY;
            hasContainer = ev.hasContainer;
            sway = ev.sway;
          }

          this.toWorld(fr, cr.cu, trolleyTopY, vPos);
          const txW = this._wx, tyW = this._wy, tzW = this._wz;
          this.composeBasis(fr.Ux, 0, fr.Uz, 0, 1, 0, fr.Vx, 0, fr.Vz, txW, tyW, tzW, 0.74, 0.85, 0.74);
          this.emitInstance(this.gantryTrolleyPool, this._mat, !inactive, '#e05b28');

          if (!inactive && nightFactor > 0.2 && emitter) {
            emitter.emitLight(txW, tyW - 0.045, tzW, 1.0, 0.84, 0.56, shipBerthedNear ? 0.2 : 0.12);
          }

          const swayV = vPos + sway;
          const cableTopY = fr.y0 + trolleyBotY;
          const cableBotY = fr.y0 + spreaderY + 0.018;
          this.toWorld(fr, cr.cu - 0.02, 0, swayV);
          const cLx = this._wx, cLz = this._wz;
          this.toWorld(fr, cr.cu + 0.02, 0, swayV);
          const cRx = this._wx, cRz = this._wz;
          this.emitCable(cLx, cableBotY, cableTopY, cLz);
          this.emitCable(cRx, cableBotY, cableTopY, cRz);

          this.toWorld(fr, cr.cu, spreaderY, swayV);
          const sxW = this._wx, syW = this._wy, szW = this._wz;
          this.composeBasis(fr.Ux, 0, fr.Uz, 0, 1, 0, fr.Vx, 0, fr.Vz, sxW, syW, szW, 0.58, 0.82, 0.78);
          this.emitInstance(this.craneSpreaderPool, this._mat, !inactive, '#e8b228');

          if (hasContainer) {
            const colIdx = Math.abs(cycleIdx * 5 + cr.tx * 7 + cr.ty * 11) % CONTAINER_HEX.length;
            this.composeBasis(fr.Ux, 0, fr.Uz, 0, 1, 0, fr.Vx, 0, fr.Vz, sxW, syW + 0.002, szW, 0.06, 0.056, 0.16);
            this.emitInstance(this.containerPool, this._mat, !inactive, CONTAINER_HEX[colIdx]);
          }
        }
      }

      // 2A-rmg. Intermodal Rail-Transfer Yard RMG Shuttle
      for (let i = 0; i < this.railYardCranes.length; i++) {
        const rc = this.railYardCranes[i];
        const fr = rc.frame;
        const dx = fr.cx - targetX;
        const dz = fr.cz - targetZ;
        if (dx * dx + dz * dz > cull2) continue;

        const t = tiles[rc.ty]?.[rc.tx];
        if (!t || t.structure !== 'rail_transfer_yard') continue;
        const inactive = isTileBoarded(t) || Boolean(t.blockaded) || isTileUnpowered(t);
        const bridgeU = inactive ? 0 : Math.sin(safeTime * 0.45 + rc.phase0 * 6.283) * 0.34;
        const vRail = -0.34;
        const vStack = 0.28;
        const cycleTime = safeTime / 11.0 + rc.phase0;
        const cycleIdx = Math.floor(cycleTime);
        const ev = evaluateGantryCycle(this._gantry, cycleTime, vRail, vStack, 0.34, 0.09, 0.055);
        const vPos = inactive ? -0.05 : ev.v;
        const spreaderY = inactive ? 0.32 : ev.spreaderY;
        const hasContainer = !inactive && ev.hasContainer;

        this.toWorld(fr, bridgeU, 0.43, vPos);
        this.composeBasis(fr.Ux, 0, fr.Uz, 0, 1, 0, fr.Vx, 0, fr.Vz, this._wx, this._wy, this._wz, 0.68, 0.8, 0.68);
        this.emitInstance(this.gantryTrolleyPool, this._mat, !inactive, '#1d5ca8');

        const cableTopY = fr.y0 + 0.405;
        const cableBotY = fr.y0 + spreaderY + 0.018;
        this.toWorld(fr, bridgeU - 0.02, 0, vPos);
        const cLx = this._wx, cLz = this._wz;
        this.toWorld(fr, bridgeU + 0.02, 0, vPos);
        const cRx = this._wx, cRz = this._wz;
        this.emitCable(cLx, cableBotY, cableTopY, cLz);
        this.emitCable(cRx, cableBotY, cableTopY, cRz);

        this.toWorld(fr, bridgeU, spreaderY, vPos);
        const sxW = this._wx, syW = this._wy, szW = this._wz;
        this.composeBasis(fr.Ux, 0, fr.Uz, 0, 1, 0, fr.Vx, 0, fr.Vz, sxW, syW, szW, 0.56, 0.78, 0.74);
        this.emitInstance(this.craneSpreaderPool, this._mat, !inactive, '#e8b228');

        if (hasContainer) {
          const colIdx = Math.abs(cycleIdx * 7 + rc.tx * 3 + rc.ty * 9) % CONTAINER_HEX.length;
          this.composeBasis(fr.Ux, 0, fr.Uz, 0, 1, 0, fr.Vx, 0, fr.Vz, sxW, syW + 0.002, szW, 0.16, 0.056, 0.068);
          this.emitInstance(this.containerPool, this._mat, !inactive, CONTAINER_HEX[colIdx]);
        }
      }

      // 2B. Port Quay Harbour Gantry Cranes
      for (let i = 0; i < this.quayCranes.length; i++) {
        const qc = this.quayCranes[i];
        const fr = qc.frame;
        const dx = fr.cx - targetX;
        const dz = fr.cz - targetZ;
        if (dx * dx + dz * dz > cull2) continue;

        const t = tiles[qc.ty]?.[qc.tx];
        if (!t || t.structure !== 'quay') continue;
        if (isTileBoarded(t) || t.blockaded) continue; // Static quay omitted harbourCrane when boarded/blockaded
        const unpowered = isTileUnpowered(t);

        const [nu, nv] = SIDE_N[qc.d0];
        const tu = nv;
        const tv = -nu;
        // World unit axes: B = boom toward water (n), T = along quay (t)
        // Right-handed basis: T × Y = B, and rotated 90° basis (-B) × Y = +T!
        const bx = nu * fr.Ux + nv * fr.Vx;
        const bz = nu * fr.Uz + nv * fr.Vz;
        const txA = tu * fr.Ux + tv * fr.Vx;
        const tzA = tu * fr.Uz + tv * fr.Vz;

        const trolleyTopY = 0.645; // boom underside
        const trolleyBotY = 0.615;
        const nWater = qc.half + 0.62;
        const nApron = qc.half - 0.24; // clear of buildWorkingQuay rail wagons at railN = 0.07
        const cycleTime = safeTime / 12.5 + qc.phase0;
        const cycleIdx = Math.floor(cycleTime);

        let nPos: number;
        let spreaderY: number;
        let hasContainer: boolean;
        let sway: number;
        if (unpowered) {
          nPos = qc.half + 0.36;
          spreaderY = 0.44;
          hasContainer = false;
          sway = 0;
        } else {
          const ev = evaluateGantryCycle(this._gantry, cycleTime, nWater, nApron, 0.46, -0.03, 0.076);
          nPos = ev.v;
          spreaderY = ev.spreaderY;
          hasContainer = ev.hasContainer;
          sway = ev.sway;
        }

        this.toWorld(fr, nPos * nu, trolleyTopY, nPos * nv);

        const wxT = this._wx, wyT = this._wy, wzT = this._wz;
        this.composeBasis(txA, 0, tzA, 0, 1, 0, bx, 0, bz, wxT, wyT, wzT, 0.65, 0.85, 0.62);
        this.emitInstance(this.gantryTrolleyPool, this._mat, !unpowered, qc.accentHex);

        // Subtle warm night worklight below active lit harbour crane trolley
        if (!unpowered && nightFactor > 0.2 && emitter) {
          emitter.emitLight(wxT, wyT - 0.045, wzT, 1.0, 0.84, 0.56, 0.13);
        }

        const nSway = nPos + sway;
        const cableTopY = fr.y0 + trolleyBotY;
        const cableBotY = fr.y0 + spreaderY + 0.016;
        this.toWorld(fr, nSway * nu - 0.028 * tu, 0, nSway * nv - 0.028 * tv);
        const cLx = this._wx, cLz = this._wz;
        this.toWorld(fr, nSway * nu + 0.028 * tu, 0, nSway * nv + 0.028 * tv);
        const cRx = this._wx, cRz = this._wz;
        this.emitCable(cLx, cableBotY, cableTopY, cLz);
        this.emitCable(cRx, cableBotY, cableTopY, cRz);

        // Spreader & container rotated 90° (`X' = -B`, `Z' = +T`) so long axis & vertical corrugation ribs sit cleanly along quay!
        this.toWorld(fr, nSway * nu, spreaderY, nSway * nv);
        const sxW = this._wx, syW = this._wy, szW = this._wz;
        this.composeBasis(-bx, 0, -bz, 0, 1, 0, txA, 0, tzA, sxW, syW, szW, 0.52, 0.8, 0.78);
        this.emitInstance(this.craneSpreaderPool, this._mat, !unpowered, qc.accentHex);

        if (hasContainer) {
          const colIdx = Math.abs(cycleIdx * 5 + qc.tx * 11 + qc.ty * 3) % CONTAINER_HEX.length;
          this.composeBasis(-bx, 0, -bz, 0, 1, 0, txA, 0, tzA, sxW, syW + 0.001, szW, 0.056, 0.054, 0.158);
          this.emitInstance(this.containerPool, this._mat, !unpowered, CONTAINER_HEX[colIdx]);
        }
      }

      // 2C. Titan Foundry Overhead Bridge Crane, Pouring Ladle & Glowing Molten Pour Stream
      for (let i = 0; i < this.foundryCranes.length; i++) {
        const fc = this.foundryCranes[i];
        const fr = fc.frame;
        const dx = fr.cx - targetX;
        const dz = fr.cz - targetZ;
        if (dx * dx + dz * dz > cull2) continue;

        const t = tiles[fc.ty]?.[fc.tx];
        if (!t || t.structure !== 'titan_foundry') continue;
        const active = !isTileBoarded(t) && !isTileUnpowered(t);

        const gv = 0.96; // aligned directly over the molten casting trough mouth (v ∈ [0.392, 0.97])
        const trolleyY = 0.568;
        let tu = 0.24;
        let ladleY = 0.2;
        let tiltRad = 0;
        let pourStrength = 0;
        let pouring = false;

        if (active) {
          const p = ((safeTime / 18.0 + fc.phase0) % 1 + 1) % 1;
          if (p < 0.22) {
            // Traverse from left ingot bay to central casting trough
            const f = smoothstep(0.0, 0.22, p);
            tu = -0.98 + 0.98 * f;
            ladleY = 0.28;
          } else if (p < 0.34) {
            // Lower molten ladle over casting trough
            const f = smoothstep(0.22, 0.34, p);
            tu = 0;
            ladleY = 0.28 + (0.145 - 0.28) * f;
          } else if (p < 0.50) {
            // Tilt & pour molten iron into casting trough!
            const u = (p - 0.34) / 0.16;
            tu = 0;
            ladleY = 0.145;
            pourStrength = Math.sin(u * Math.PI);
            tiltRad = pourStrength * 0.28;
            pouring = true;
          } else if (p < 0.60) {
            // Hoist ladle back up
            const f = smoothstep(0.50, 0.60, p);
            tu = 0;
            ladleY = 0.145 + (0.28 - 0.145) * f;
          } else if (p < 0.78) {
            // Traverse right to ingot yard (`u = +0.98`)
            const f = smoothstep(0.60, 0.78, p);
            tu = 0.98 * f;
            ladleY = 0.28;
          } else if (p < 0.86) {
            // Brief dip & lift over right casting moulds
            const u = (p - 0.78) / 0.08;
            tu = 0.98;
            ladleY = 0.28 - Math.sin(u * Math.PI) * 0.1;
          } else {
            // Return smoothly across yard to left bay (`u = -0.98`)
            const f = smoothstep(0.86, 1.0, p);
            tu = 0.98 - 1.96 * f;
            ladleY = 0.28;
          }
        }

        this.toWorld(fr, tu, trolleyY, gv);

        const txW = this._wx, tyW = this._wy, tzW = this._wz;
        this.composeBasis(fr.Ux, 0, fr.Uz, 0, 1, 0, fr.Vx, 0, fr.Vz, txW, tyW, tzW);
        this.emitInstance(this.foundryTrolleyPool, this._mat, active);

        // Twin vertical steel hoist cables attached cleanly to outer trunnion lift lugs (`tu ± 0.074`)
        const cableTopY = fr.y0 + trolleyY;
        const cableBotY = fr.y0 + ladleY + 0.092;
        this.toWorld(fr, tu - 0.074, 0, gv);
        const cLx = this._wx, cLz = this._wz;
        this.toWorld(fr, tu + 0.074, 0, gv);
        const cRx = this._wx, cRz = this._wz;
        this.emitCable(cLx, cableBotY, cableTopY, cLz);
        this.emitCable(cRx, cableBotY, cableTopY, cRz);

        // Heavy pouring ladle (tilts around local +U toward -V casting trough when pouring!)
        const ct = Math.cos(tiltRad);
        const st = Math.sin(tiltRad);
        this.toWorld(fr, tu, ladleY, gv);
        const lxW = this._wx, lyW = this._wy, lzW = this._wz;
        this.composeBasis(
          fr.Ux,
          0,
          fr.Uz,
          -st * fr.Vx,
          ct,
          -st * fr.Vz,
          ct * fr.Vx,
          st,
          ct * fr.Vz,
          lxW,
          lyW,
          lzW
        );
        this.emitInstance(this.foundryLadlePool, this._mat, active);

        // Glowing molten-iron pour stream + splash glow dot over casting trough (strictly active-gated!)
        if (active && pouring) {
          // Exact tilted spout mouth position in lot-local coordinates
          const spoutLocalY = ladleY + 0.088 * ct - 0.086 * st;
          const spoutLocalV = gv - 0.088 * st - 0.086 * ct;
          const pourLen = spoutLocalY - 0.054;
          if (pourStrength > 0.12 && pourLen > 0.02) {
            const streamPulse = (0.86 + 0.14 * Math.sin(safeTime * 15.0)) * Math.min(1, pourStrength * 1.15);
            this.toWorld(fr, tu, 0.054, spoutLocalV);
            const pSx = this._wx, pSy = this._wy, pSz = this._wz;
            this.composeBasis(
              fr.Ux,
              0,
              fr.Uz,
              0,
              1,
              0,
              fr.Vx,
              0,
              fr.Vz,
              pSx,
              pSy,
              pSz,
              streamPulse,
              pourLen,
              streamPulse
            );
            this.emitInstance(this.foundryPourPool, this._mat, true);
          }
          if (emitter) {
            const pulse = 0.85 + 0.15 * Math.sin(safeTime * 11.0);
            this.toWorld(fr, tu, 0.088, spoutLocalV);
            const pxW = this._wx, pyW = this._wy, pzW = this._wz;
            emitter.emitLight(pxW, pyW, pzW, 1.0 * pulse, 0.46 * pulse, 0.12, 0.28);
          }
        }
      }

      // 3. Smooth-Lifting Bascule Drawbridges & Warning Barrier Gates
      for (let i = 0; i < this.drawbridges.length; i++) {
        const db = this.drawbridges[i];
        const dx = db.cx - targetX;
        const dz = db.cz - targetZ;
        if (dx * dx + dz * dz > cull2) continue;

        const t = tiles[db.ty]?.[db.tx];
        if (!t || (t.structure !== 'drawbridge' && !(t.structure === 'bridge' && t.bridgeKind === 'drawbridge'))) {
          continue;
        }
        const phase = this.drawbridgePhase.get(db.key) ?? (t.drawbridgeOpen ? 1 : 0);

        const kin = drawbridgeKinematics(phase, safeTime);
        const powered = t.powered !== false && t.missingUtility !== 'power';
        const lift = kin.leafAngleRad / LEAF_OPEN_RAD;
        const cosG = Math.cos(kin.gateAngleRad);
        const sinG = Math.sin(kin.gateAngleRad);
        const targetLeafPool = db.leafSides.length === 1 ? this.drawbridgeLeafLongPool : this.drawbridgeLeafPool;

        for (let li = 0; li < db.leafSides.length; li++) {
          const s = db.leafSides[li];
          const seat = db.seats[li];
          const hingeU = -DRAWBRIDGE_HINGE_U * s;
          const pitch = seat.closedPitch + (seat.openPitch - seat.closedPitch) * lift;
          const cosL = Math.cos(pitch);
          const sinL = Math.sin(pitch);
          // Forward unit along leaf (`F`) and lateral right-hand axis (`L = F × Y`)
          const fwdX = db.axis === 'EW' ? s : 0;
          const fwdZ = db.axis === 'NS' ? s : 0;
          const latX = db.axis === 'NS' ? -s : 0;
          const latZ = db.axis === 'EW' ? s : 0;

          const hx = db.axis === 'EW' ? db.cx + hingeU : db.cx;
          const hz = db.axis === 'NS' ? db.cz + hingeU : db.cz;

          // Pitch bascule leaf up around the exact hinge [hx, hingeY, hz]; X is stretched only to span a sloped seat
          this.composeBasis(
            cosL * fwdX,
            sinL,
            cosL * fwdZ,
            -sinL * fwdX,
            cosL,
            -sinL * fwdZ,
            latX,
            0,
            latZ,
            hx,
            seat.hingeY,
            hz,
            seat.stretch
          );
          this.emitInstance(targetLeafPool, this._mat, false);

          // Twin curb warning barrier gates + grounded pedestals on the abutment apron (`gateU = -0.455 * s`, `±0.345`)
          const gateU = -0.455 * s;
          const gxBase = db.axis === 'EW' ? db.cx + gateU : db.cx;
          const gzBase = db.axis === 'NS' ? db.cz + gateU : db.cz;
          // Height of the sloped apron under the pedestals
          const gateY = seat.edgeY + (seat.hingeY - seat.edgeY) * ((0.5 - 0.455) / (0.5 - DRAWBRIDGE_HINGE_U));
          // Approach-edge halo coordinate just outside tile seam (`u = -0.515 * s`, strictly T5-04 compliant!)
          const lightU = -0.515 * s;
          const lxBase = db.axis === 'EW' ? db.cx + lightU : db.cx;
          const lzBase = db.axis === 'NS' ? db.cz + lightU : db.cz;

          for (let sideIdx = 0; sideIdx < 2; sideIdx++) {
            const sideSign = sideIdx === 0 ? -1 : 1;
            const px = gxBase + latX * (sideSign * 0.345);
            const pz = gzBase + latZ * (sideSign * 0.345);
            const flashOn = powered && kin.lightsActive && sideIdx === kin.lampPhase;

            // Grounded yellow/black gate pedestal + built-in bright red emissive signal mast on curb top
            this.composeBasis(fwdX, 0, fwdZ, 0, 1, 0, latX, 0, latZ, px, gateY + 0.02, pz);
            this.emitInstance(this.drawbridgePostPool, this._mat, flashOn);

            // Red/white striped barrier arm (length 0.33) swinging inward across roadway (`inward = -sideSign * L`)
            const inX = -sideSign * latX;
            const inZ = -sideSign * latZ;
            // Right-handed Z' = inward × Y = (-inZ, 0, inX)
            this.composeBasis(
              cosG * inX,
              sinG,
              cosG * inZ,
              -sinG * inX,
              cosG,
              -sinG * inZ,
              -inZ,
              0,
              inX,
              px,
              gateY + 0.064,
              pz
            );
            this.emitInstance(this.drawbridgeGatePool, this._mat, powered && kin.lightsActive);

            // Alternating red warning light halo just outside tile seam on approach edge (powered-gated & T5-04 safe!)
            if (flashOn && emitter) {
              const lx = lxBase + latX * (sideSign * 0.345);
              const lz = lzBase + latZ * (sideSign * 0.345);
              emitter.emitLight(lx, gateY + 0.155, lz, 1.0, 0.15, 0.12, 0.12);
            }
          }
        }
      }

      // 4. Animated Park, Plaza & Civic Fountains (off during freezing snowy winters!)
      const wxDbg = (globalThis as { __wx?: { season?: string; winter?: number; snow?: number } }).__wx;
      const season = wxDbg?.season ?? state.season ?? 'Summer';
      const snowyFlag = wxDbg?.season ? true : (typeof state.getSnowyWinter !== 'function' || state.getSnowyWinter());
      const snowyWinter =
        (wxDbg?.winter !== undefined && wxDbg.winter > 0.35) ||
        (wxDbg?.snow !== undefined && wxDbg.snow > 0.25) ||
        (season === 'Winter' && snowyFlag);

      if (!snowyWinter && this.fountains.length > 0) {
        // Fountains are small detail (1-2 px when zoomed out): capped radius, tighter at far LOD
        const fountainR = smallDetailRadius(cullR, farLod) + 4;
        const fountainCull2 = Math.min(cull2, fountainR * fountainR);
        for (let i = 0; i < this.fountains.length; i++) {
          const fn = this.fountains[i];
          if (season === 'Winter' && fn.skipInWinterRink) continue;
          const dx = fn.wx - targetX;
          const dz = fn.wz - targetZ;
          if (dx * dx + dz * dz > fountainCull2) continue;

          const t = tiles[fn.ty]?.[fn.tx];
          if (!t || !FOUNTAIN_STRUCTURES.has(t.structure)) continue;
          if (isTileBoarded(t) || isTileUnpowered(t)) continue;

          activeFountains++;
          const r = fn.r;
          const hs = fn.heightScale;
          const seed = fn.seed;
          const lit = true; // Already gated by !boarded && !unpowered

          // A. Dancing central water crown plume above upper bowl (`y + 0.072`), skipped when a central statue plinth sits there
          if (!fn.skipCrown) {
            const crownPulse =
              0.84 + 0.22 * Math.sin(safeTime * 3.8 + seed) + 0.09 * Math.sin(safeTime * 7.1 + seed * 1.7);
            const crownH = (0.042 + r * 0.34) * hs * crownPulse;
            const crownR = Math.max(0.028, r * 0.24);
            this.composeBasis(
              1,
              0,
              0,
              0,
              1,
              0,
              0,
              0,
              1,
              fn.wx,
              fn.wy + 0.072 + crownH * 0.45,
              fn.wz,
              crownR,
              crownH,
              crownR
            );
            this.emitInstance(this.fountainJetPool, this._mat, lit, undefined, 0.88);
          }

          // B. Parabolic arcing radial water jet droplets (skipped at wide-zoom `farLod` to avoid 1-px stipple)
          if (!farLod) {
            const nStreams = r >= 0.08 ? 6 : 4;
            const rad0 = r * fn.rad0Frac;
            const rad1 = r * 0.72;
            const yStart = fn.wy + 0.074;
            const yEnd = fn.wy + 0.033;
            const arcH = (0.034 + r * 0.28) * hs;
            const dropW = Math.max(0.011, Math.min(0.026, r * 0.115));
            const dropL = Math.max(0.024, Math.min(0.062, r * 0.26)) * hs;

            for (let s = 0; s < nStreams; s++) {
              const az = (s / nStreams) * Math.PI * 2 + seed * 0.4;
              const cAz = Math.cos(az);
              const sAz = Math.sin(az);
              // Tangent right vector perpendicular to radial plane: (-sAz, 0, cAz)
              const perpX = -sAz;
              const perpZ = cAz;

              for (let d = 0; d < 3; d++) {
                const u = (((safeTime * 1.15 + seed * 0.19 + s * 0.17 + d / 3) % 1) + 1) % 1;
                const rad = rad0 + (rad1 - rad0) * u;
                const py = yStart * (1 - u) + yEnd * u + 4 * arcH * u * (1 - u);
                const px = fn.wx + cAz * rad;
                const pz = fn.wz + sAz * rad;

                // Velocity tangent vector along parabolic arc
                const dRad = rad1 - rad0;
                const dY = yEnd - yStart + 4 * arcH * (1 - 2 * u);
                const vx = cAz * dRad;
                const vz = sAz * dRad;
                const tLen = Math.hypot(vx, dY, vz) || 1;
                const uy = dY / tLen;
                const ux = vx / tLen;
                const uz = vz / tLen;
                // Forward = perp × U (right-handed basis: X' = perp, Y' = tangent U, Z' = perp × U)
                const fpx = -perpZ * uy;
                const fpy = perpZ * ux - perpX * uz;
                const fpz = perpX * uy;

                const alpha = smoothstep(0.0, 0.14, u) * (1 - smoothstep(0.8, 1.0, u)) * 0.86;
                if (alpha > 0.02) {
                  this.composeBasis(perpX, 0, perpZ, ux, uy, uz, fpx, fpy, fpz, px, py, pz, dropW, dropL, dropW);
                  this.emitInstance(this.fountainJetPool, this._mat, lit, undefined, alpha);
                }
              }
            }
          }

          // C. Subtle expanding translucent mist-foam surface ripple rings inside the basin (`y + 0.033`, above town_square's 0.031 disk!)
          for (let k = 0; k < 2; k++) {
            const rp = (((safeTime * 0.72 + seed * 0.31 + k * 0.5) % 1) + 1) % 1;
            const ringR = r * (0.24 + 0.56 * rp);
            const alpha = 0.58 * Math.sin(rp * Math.PI) * (1 - rp * 0.45);
            if (alpha > 0.02) {
              this.composeBasis(1, 0, 0, 0, 1, 0, 0, 0, 1, fn.wx, fn.wy + 0.033, fn.wz, ringR, 1, ringR);
              this.emitInstance(this.fountainRipplePool, this._mat, lit, undefined, alpha);
            }
          }
        }
      }
    }

    // Storm-closing radial floodgates on Delta Flood Dams (per-dam local storm proximity)
    if (cullR > 0 && this.floodDams.length > 0) {
      const cull2 = (cullR + 4) * (cullR + 4);
      const tiles = state.tiles;
      const weatherList = state.weather;
      for (let i = 0; i < this.floodDams.length; i++) {
        const fd = this.floodDams[i];
        const fr = fd.frame;
        const dx = fr.cx - targetX;
        const dz = fr.cz - targetZ;
        if (dx * dx + dz * dz > cull2) continue;
        const t = tiles[fd.ty]?.[fd.tx];
        if (!t || t.structure !== 'flood_dam') continue;
        let stormNear = false;
        if (weatherList) {
          for (let wi = 0; wi < weatherList.length; wi++) {
            const w = weatherList[wi];
            if ((w.type !== 'storm' && w.type !== 'tornado') || w.duration <= 0) continue;
            if (!Number.isFinite(w.x) || !Number.isFinite(w.y)) {
              stormNear = true;
              break;
            }
            const r = (w.radius ?? 8) + 14;
            if (Math.hypot(w.x - fd.tx, w.y - fd.ty) <= r) {
              stormNear = true;
              break;
            }
          }
        }
        const fdKey = fd.ty * MAP_SIZE + fd.tx;
        const seaLevelCm = state.seaLevelCm ?? 0;
        const surgeClose = shouldFloodDamClose(stormNear, seaLevelCm);
        const goal = surgeClose ? 1 : 0;
        let closed = this.floodGateClosedByKey.get(fdKey) ?? goal;
        if (effDt > 0) {
          closed += (goal - closed) * Math.min(1, effDt * 2.2);
        } else {
          closed = goal;
        }
        this.floodGateClosedByKey.set(fdKey, closed);
        const baseY = fr.y0 + Math.min(0, WATER_Y - fr.y0 - 0.06);
        const gateY = baseY + 0.14 - closed * 0.11;
        this.composeBasis(fr.Ux, 0, fr.Uz, 0, 1, 0, fr.Vx, 0, fr.Vz, fr.cx, gateY, fr.cz, 1, 1, 1);
        const damLit = !isTileBoarded(t);
        this.emitInstance(this.floodDamGatePool, this._mat, damLit, undefined);
        if (surgeClose && damLit && emitter) {
          const amberPhase = Math.sin(timeSec * 5.0 + fd.tx * 0.7) > 0;
          this.toWorld(fr, -0.39, (baseY - fr.y0) + 0.375, -0.05);
          if (amberPhase) emitter.emitLight(this._wx, this._wy, this._wz, 3.0, 1.85, 0.25, 0.052);
          else emitter.emitLight(this._wx, this._wy, this._wz, 3.0, 0.32, 0.22, 0.052);
        }
      }
    }

    // 5. Animated Pumpjacks, Refinery Flares, Coal Headframe Sheaves & Winter Ice Skaters
    if (cullR > 0) {
      const smallR = smallDetailRadius(cullR, farLod) + 4;
      const smallCull2 = smallR * smallR;
      const tiles = state.tiles;
      const windVal = getWindUniform().value;

      // 5A. Nodding Oil Pumpjacks (true 4-bar crank-pitman linkage & anchored polished rod)
      if (!farLod) {
        for (let i = 0; i < this.pumpjacks.length; i++) {
          const pj = this.pumpjacks[i];
          const fr = pj.frame;
          const dx = fr.cx - targetX;
          const dz = fr.cz - targetZ;
          if (dx * dx + dz * dz > smallCull2) continue;
          const t = tiles[pj.ty]?.[pj.tx];
          if (!t || t.structure !== 'oil_derrick') continue;
          const operating = !isTileBoarded(t) && !isTileUnpowered(t);
          const ang = operating ? Math.sin(safeTime * 1.45 + pj.seed) * 0.22 : 0.12;
          const ca = Math.cos(ang);
          const sa = Math.sin(ang);
          this.toWorld(fr, 0.14, 0.02 + 0.167, 0.16);
          this.composeBasis(
            ca * fr.Ux,
            sa,
            ca * fr.Uz,
            -sa * fr.Ux,
            ca,
            -sa * fr.Uz,
            fr.Vx,
            0,
            fr.Vz,
            this._wx,
            this._wy,
            this._wz
          );
          this.emitInstance(this.pumpjackBeamPool, this._mat, operating);

          // Polished rod anchored to stuffing box at yBot and spanning dynamically to horsehead arc yTop
          const yBot = 0.02 + 0.024;
          const yTop = 0.02 + 0.167 - sa * 0.118 - 0.025;
          const rodLen = Math.max(0.02, yTop - yBot);
          this.toWorld(fr, 0.14 - 0.118, yBot, 0.16);
          this.composeBasis(fr.Ux, 0, fr.Uz, 0, 1, 0, fr.Vx, 0, fr.Vz, this._wx, this._wy, this._wz, 1, rodLen / 0.075, 1);
          this.emitInstance(this.pumpjackRodPool, this._mat, operating);

          const crankAng = operating ? safeTime * 1.45 + pj.seed : 0.4;
          const cc = Math.cos(crankAng);
          const sc = Math.sin(crankAng);
          this.toWorld(fr, 0.14 + 0.07, 0.02 + 0.045, 0.16 + 0.034);
          this.composeBasis(
            cc * fr.Ux,
            sc,
            cc * fr.Uz,
            -sc * fr.Ux,
            cc,
            -sc * fr.Uz,
            fr.Vx,
            0,
            fr.Vz,
            this._wx,
            this._wy,
            this._wz
          );
          this.emitInstance(this.pumpjackCrankPool, this._mat, operating);

          // True 2-point articulated pitman connecting crank wrist pin P0 to rear beam clevis P1
          this.toWorld(fr, 0.14 + 0.07 + cc * 0.038, 0.02 + 0.045 + sc * 0.038, 0.16 + 0.031);
          const p0x = this._wx, p0y = this._wy, p0z = this._wz;
          this.toWorld(fr, 0.14 + ca * 0.117 + sa * 0.046, 0.02 + 0.167 + sa * 0.117 - ca * 0.046, 0.16 + 0.031);
          const p1x = this._wx, p1y = this._wy, p1z = this._wz;
          const pdx = p1x - p0x;
          const pdy = p1y - p0y;
          const pdz = p1z - p0z;
          const plen = Math.hypot(pdx, pdy, pdz) || 1;
          const pux = pdx / plen;
          const puy = pdy / plen;
          const puz = pdz / plen;
          const pzx = fr.Vx;
          const pzz = fr.Vz;
          // Right-handed X' = Y' x Z' (Z' = (pzx, 0, pzz))
          const prx = puy * pzz;
          const pry = puz * pzx - pux * pzz;
          const prz = -puy * pzx;
          this.composeBasis(prx, pry, prz, pux, puy, puz, pzx, 0, pzz, p0x, p0y, p0z, 1, plen, 1);
          this.emitInstance(this.pumpjackPitmanPool, this._mat, operating);
        }
      }

      // 5B. Flickering Wind-Leaning Refinery Flare Plumes (exact SMOKE_DRIFT vector, dark when unpowered)
      const flareCull2 = (cullR + 4) * (cullR + 4);
      for (let i = 0; i < this.refineryFlares.length; i++) {
        const rf = this.refineryFlares[i];
        const fr = rf.frame;
        const dx = fr.cx - targetX;
        const dz = fr.cz - targetZ;
        if (dx * dx + dz * dz > flareCull2) continue;
        const t = tiles[rf.ty]?.[rf.tx];
        if (!t || t.structure !== 'refinery') continue;
        if (isTileBoarded(t) || isTileUnpowered(t)) continue;
        const fl = 0.8 + 0.35 * Math.sin(safeTime * 15.0 + rf.seed) + 0.16 * Math.cos(safeTime * 27.0 + rf.seed * 1.7);
        const lean = Math.min(0.45, windVal * 0.42);
        const cl = Math.cos(lean);
        const sl = Math.sin(lean);
        const wxDir = 0.878;
        const wzDir = 0.479;
        this.toWorld(fr, 0.34, 0.636, -0.31);
        const fx = this._wx, fy = this._wy, fz = this._wz;
        this.composeBasis(
          wxDir * cl, -sl, wzDir * cl,
          wxDir * sl, cl, wzDir * sl,
          -wzDir, 0, wxDir,
          fx, fy, fz,
          0.9 + 0.15 * fl,
          0.95 + 0.4 * fl,
          0.9 + 0.15 * fl
        );
        this.emitInstance(this.refineryFlarePool, this._mat, true);
        if (emitter && nightFactor > 0.15) {
          emitter.emitLight(fx, fy + 0.04, fz, 2.4 * fl * nightFactor, 1.1 * fl * nightFactor, 0.25 * fl * nightFactor, 0.08);
        }
      }

      // 5C. Spinning Coal Headframe Sheaves (16 s trapezoidal colliery winding cycle + decking dwell)
      if (!farLod) {
        for (let i = 0; i < this.coalHeadframes.length; i++) {
          const ch = this.coalHeadframes[i];
          const fr = ch.frame;
          const dx = fr.cx - targetX;
          const dz = fr.cz - targetZ;
          if (dx * dx + dz * dz > smallCull2) continue;
          const t = tiles[ch.ty]?.[ch.tx];
          if (!t || t.structure !== 'coal_mine') continue;
          const operating = !isTileBoarded(t) && !isTileUnpowered(t);
          let ang = ch.seed;
          if (operating) {
            const cyc = (((safeTime / 16.0 + ch.seed * 0.15915) % 1) + 1) % 1;
            const hoist =
              cyc < 0.34
                ? smoothstep(0.0, 0.34, cyc)
                : cyc < 0.48
                  ? 1
                  : cyc < 0.82
                    ? 1 - smoothstep(0.48, 0.82, cyc)
                    : 0;
            ang = hoist * 18.0 + ch.seed;
          }
          const wheelTint = operating ? ch.tintHex : '#52565c';
          const vOffsets: readonly number[] = ch.twin ? [-0.024, 0.024] : [0];
          for (let wi = 0; wi < vOffsets.length; wi++) {
            const wheelAng = ang + (wi === 1 ? 0.4 : 0);
            const ca = Math.cos(wheelAng);
            const sa = Math.sin(wheelAng);
            this.toWorld(fr, ch.hx, ch.wy, ch.hz + vOffsets[wi]);
            this.composeBasis(
              ca * fr.Ux,
              sa,
              ca * fr.Uz,
              -sa * fr.Ux,
              ca,
              -sa * fr.Uz,
              fr.Vx,
              0,
              fr.Vz,
              this._wx,
              this._wy,
              this._wz,
              ch.radius,
              ch.radius,
              ch.radius
            );
            this.emitInstance(this.coalSheavePool, this._mat, operating, wheelTint);
          }
        }
      }

      // 5D. Gliding Winter Ice-Rink Skaters (Winter only, non-colliding outer oval & inner figure-8 lanes)
      const wxDbgSk = (globalThis as { __wx?: { season?: string } }).__wx;
      const skaterSeason = wxDbgSk?.season ?? state.season ?? 'Summer';
      const inBlizzard = state.activeDisaster?.kind === 'blizzard' && state.activeDisaster.stage === 'impact';
      if (!farLod && skaterSeason === 'Winter' && !inBlizzard && this.iceRinks.length > 0) {
        const skaterCoats = ['#d94b5a', '#3b82c4', '#eab308', '#22a06b', '#9353d3'] as const;
        for (let i = 0; i < this.iceRinks.length; i++) {
          const rk = this.iceRinks[i];
          const fr = rk.frame;
          const dx = fr.cx - targetX;
          const dz = fr.cz - targetZ;
          if (dx * dx + dz * dz > smallCull2) continue;
          const t = tiles[rk.ty]?.[rk.tx];
          if (!t || t.structure !== 'park') continue;
          const lit = !isTileBoarded(t);
          const skaterCount = rk.maxSkaters ?? 3;
          for (let si = 0; si < skaterCount; si++) {
            const isCenter = rk.maxSkaters == null && si === 1;
            const omega = isCenter ? 0.98 : 0.85;
            const ph = safeTime * omega + rk.seed + (si === skaterCount - 1 && si > 0 ? Math.PI : 0);
            const m = isCenter ? 2 : 1;
            const laneRx = rk.rx * (isCenter ? 0.34 : 0.72);
            const laneRz = rk.rz * (isCenter ? 0.34 : 0.72);
            const lu = Math.sin(ph) * laneRx;
            const lv = (rk.vOffset ?? 0) + Math.sin(ph * m + Math.PI * 0.5) * laneRz;
            const dlu = Math.cos(ph) * laneRx;
            const dlv = m * Math.cos(ph * m + Math.PI * 0.5) * laneRz;
            const d2lu = -lu;
            const d2lv = -m * m * (lv - (rk.vOffset ?? 0));
            const flen = Math.hypot(dlu, dlv) || 1;
            const fu = dlu / flen;
            const fv = dlv / flen;
            const ru = fv;
            const rv = -fu;
            const turn = (dlu * d2lv - dlv * d2lu) / (flen * flen + 0.01);
            const bank = Math.max(-0.22, Math.min(0.22, turn * 0.35));
            const cb = Math.cos(bank);
            const sb = Math.sin(bank);
            const rwx = ru * fr.Ux + rv * fr.Vx;
            const rwz = ru * fr.Uz + rv * fr.Vz;
            this.toWorld(fr, lu, 0.027, lv);
            this.composeBasis(
              rwx * cb, sb, rwz * cb,
              -rwx * sb, cb, -rwz * sb,
              fu * fr.Ux + fv * fr.Vx, 0, fu * fr.Uz + fv * fr.Vz,
              this._wx, this._wy, this._wz
            );
            this.emitInstance(this.iceSkaterPool, this._mat, lit, skaterCoats[(rk.tx + rk.ty + si) % skaterCoats.length]);
          }
        }
      }

      // 5E. Animated Summer Beach Swimmers (Summer daytime, calm weather, shallow water near beaches)
      const inStormSw =
        state.activeDisaster?.stage === 'impact' &&
        (state.activeDisaster.kind === 'hurricane' || state.activeDisaster.kind === 'blizzard');
      if (!farLod && skaterSeason === 'Summer' && nightFactor < 0.35 && !inStormSw && this.beachSwimmers.length > 0) {
        const capColors = ['#ef4444', '#facc15', '#14b8a6', '#f97316', '#3b82f6'] as const;
        for (let i = 0; i < this.beachSwimmers.length; i++) {
          const sw = this.beachSwimmers[i];
          const dx = sw.wx - targetX;
          const dz = sw.wz - targetZ;
          if (dx * dx + dz * dz > smallCull2) continue;
          const ph = safeTime * 0.65 + sw.seed;
          const px = sw.wx + Math.sin(ph) * 0.16;
          const pz = sw.wz + Math.cos(ph * 0.8) * 0.12;
          const py = WATER_Y + 0.008 + Math.sin(safeTime * 2.2 + sw.seed) * 0.004;
          const vx = Math.cos(ph) * 0.16;
          const vz = -Math.sin(ph * 0.8) * 0.12 * 0.8;
          const vlen = Math.hypot(vx, vz) || 1;
          const fx = vx / vlen;
          const fz = vz / vlen;
          const rx = fz;
          const rz = -fx;
          this.composeBasis(
            rx, 0, rz,
            0, 1, 0,
            fx, 0, fz,
            px, py, pz
          );
          this.emitInstance(this.beachSwimmerPool, this._mat, true, capColors[(sw.tx + sw.ty + i) % capColors.length]);
        }
      }
      // Outdoor Spring/Summer café patrons at street zoom in dry daytime/early-evening weather
      if (
        !farLod &&
        (skaterSeason === 'Spring' || skaterSeason === 'Summer') &&
        nightFactor < 0.72 &&
        !inStormSw &&
        this.cafeTerraces.length > 0
      ) {
        const jacketColors = ['#c2410c', '#0f766e', '#1d4ed8', '#be185d', '#b45309', '#4d7c0f'] as const;
        for (let i = 0; i < this.cafeTerraces.length; i++) {
          const ct = this.cafeTerraces[i];
          const dx = ct.wx - targetX;
          const dz = ct.wz - targetZ;
          if (dx * dx + dz * dz > smallCull2) continue;
          const sway = Math.sin(safeTime * 1.4 + ct.seed) * 0.04;
          const cR = Math.cos(ct.rotY + sway);
          const sR = Math.sin(ct.rotY + sway);
          this.composeBasis(cR, 0, sR, 0, 1, 0, -sR, 0, cR, ct.wx, ct.wy, ct.wz);
          this.emitInstance(this.cafePatronPool, this._mat, true, jacketColors[(ct.tx + ct.ty + i) % jacketColors.length]);
        }
      }
    }

    this.activeCounts.windTurbines = this.turbine3Pool.count + this.turbine2Pool.count;
    this.activeCounts.windmills = this.windmillPool.count;
    this.activeCounts.gantryCranes = this.gantryTrolleyPool.count + this.foundryTrolleyPool.count;
    this.activeCounts.drawbridgeLeaves = this.drawbridgeLeafPool.count + this.drawbridgeLeafLongPool.count;
    this.activeCounts.fountains = activeFountains;

    for (let i = 0; i < this.allPools.length; i++) {
      this.commitPool(this.allPools[i]);
    }
  }

  /** Allocation-free `lotLocalToWorld`: writes the world position into `_wx/_wy/_wz` (same math as ridePaths). */
  private toWorld(fr: RideLotFrame, u: number, y: number, v: number): void {
    this._wx = fr.cx + u * fr.Ux + v * fr.Vx;
    this._wy = fr.y0 + y;
    this._wz = fr.cz + u * fr.Uz + v * fr.Vz;
  }

  /** Slews every tracked drawbridge toward its sim target and publishes the phase for every tile of its span. */
  private updateDrawbridgePhases(tiles: Tile[][], effDt: number): void {
    const pub = this._pubPhase;
    pub.clear();
    for (const db of this.drawbridges) {
      for (const k of db.leafKeys) setDrawbridgeLeafTile(k % MAP_SIZE, Math.floor(k / MAP_SIZE));
    }
    for (let i = 0; i < this.drawbridges.length; i++) {
      const db = this.drawbridges[i];
      const t = tiles[db.ty]?.[db.tx];
      if (!t || (t.structure !== 'drawbridge' && !(t.structure === 'bridge' && t.bridgeKind === 'drawbridge'))) {
        continue;
      }
      const target = t.drawbridgeOpen ? 1 : 0;
      let phase = this.drawbridgePhase.get(db.key);
      if (phase === undefined) {
        phase = target;
      } else if (effDt > 0) {
        const maxStep = KINETIC_INFRA_CFG.drawbridgeSlewRate * effDt;
        // Gates down, then the leaves wait (not for long) for anything still on them
        let goal = target;
        const waited = this.leafClearWait.get(db.key) ?? 0;
        if (
          target > phase &&
          phase <= GATE_PHASE &&
          waited < LEAF_CLEAR_MAX_SEC &&
          db.spanKeys.some(isDrawbridgeLeafOccupied)
        ) {
          this.leafClearWait.set(db.key, waited + effDt);
          goal = GATE_PHASE;
        }
        if (phase < goal) phase = Math.min(goal, phase + maxStep);
        else if (phase > target) phase = Math.max(target, phase - maxStep);
      }
      this.drawbridgePhase.set(db.key, phase);
      if (target === 0) this.leafClearWait.delete(db.key);
      const keys = db.spanKeys;
      for (let k = 0; k < keys.length; k++) {
        const prev = pub.get(keys[k]);
        if (prev === undefined || phase > prev) pub.set(keys[k], phase);
      }
    }
    for (const [key, phase] of pub) {
      setDrawbridgeLiftPhase(key % MAP_SIZE, Math.floor(key / MAP_SIZE), phase);
    }
    clearDrawbridgeVehicles();
  }

  public dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    clearDrawbridgeLiftPhases();
    clearDrawbridgeVehicles();
    for (let i = 0; i < this.allPools.length; i++) {
      const pool = this.allPools[i];
      pool.mesh.dispose();
      pool.mesh.removeFromParent();
      pool.geo.dispose();
    }
    this.matteMat.dispose();
    this.metalMat.dispose();
    this.waterMat.dispose();
    this.turbines.length = 0;
    this.offshoreFarms.length = 0;
    this.windmills.length = 0;
    this.seaportCranes.length = 0;
    this.modularGantryCranes.length = 0;
    this.railYardCranes.length = 0;
    this.quayCranes.length = 0;
    this.foundryCranes.length = 0;
    this.drawbridges.length = 0;
    this.fountains.length = 0;
    this.floodDams.length = 0;
    this.pumpjacks.length = 0;
    this.refineryFlares.length = 0;
    this.coalHeadframes.length = 0;
    this.iceRinks.length = 0;
    this.beachSwimmers.length = 0;
    this.cafeTerraces.length = 0;
    this.turbineAngle.clear();
    this.offshoreAngle.clear();
    this.windmillAngle.clear();
    this.drawbridgePhase.clear();
    this.floodGateClosedByKey.clear();
    this.rescanGate.invalidate();
    this.activeCounts = {
      windTurbines: 0,
      windmills: 0,
      gantryCranes: 0,
      drawbridgeLeaves: 0,
      fountains: 0,
    };
    this.group.removeFromParent();
    this.group.clear();
  }
}
