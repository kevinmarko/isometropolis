/**
 * Road, elevated highway, bridge, ramp, cloverleaf, switchback, and OD-flow traffic
 * simulation & emission for DynamicLayer3D. Zero per-frame heap allocations in update().
 */
import { CardinalDir8, MAP_SIZE, Tile } from '../../types.ts';
import type { WorldState } from '../../sim/engine.ts';
import type { TerrainMeshCache } from '../../render/terrainMesh.ts';
import { HIGHWAY_DECK_H, hash01 } from '../coords3d.ts';
import { getCloverleafPaths } from '../roads/splines.ts';
import { isOverpassTile, overpassCrossMask } from '../roads/overpassGeometry.ts';
import { isDrawbridgeBlocked, mustStopForDrawbridge, noteDrawbridgeVehicle } from './drawbridgeState.ts';
import { P } from '../buildings/kit.ts';
import { getLiveWeatherState } from '../materials3d.ts';
import { CONGESTED_TRAFFIC_LOAD } from '../../sim/trafficThresholds.ts';
import { ArchetypeId, DIR8_VEC, DynamicEmitter, LayerHint } from './types.ts';
import {
  TURN_LOOKAHEAD,
  VEHICLE_LIGHTS,
  blinkOn,
  isBraking,
  nextBrakeHold,
  nightLightLevel,
  turnSignalSide,
  type VehicleLightSpec,
} from './vehicleLights.ts';
import {
  HeightSample,
  SplinePath,
  buildFilletedSpline,
  buildSignalMask,
  clamp,
  expandCurveTilePoints,
  getRightHandLaneOffset,
  isTrafficAxisGreen,
  sampleWorldHeight,
} from './paths.ts';
import { CarOccupancy } from './carOccupancy.ts';

export interface TrafficCadence {
  speedMult: number;
  densityMult: number;
}

/** Weather-, time-of-day-, & disaster-aware road traffic speed & volume cadence. */
export function trafficWeatherCadence(
  nightFactor: number,
  rain: number,
  snow: number,
  activeDisaster?: WorldState['activeDisaster'],
  dayTime?: number
): TrafficCadence {
  const nf = clamp(Number.isFinite(nightFactor) ? nightFactor : 0, 0, 1);
  const rn = clamp(Number.isFinite(rain) ? rain : 0, 0, 1);
  const sn = clamp(Number.isFinite(snow) ? snow : 0, 0, 1);
  const kind = activeDisaster?.kind;
  const stage = activeDisaster?.stage;
  const severeStorm = (kind === 'blizzard' || kind === 'hurricane') && stage === 'impact';

  let speedMult = (1 - rn * 0.22) * (1 - sn * 0.35);
  let densityMult = 1 - nf * 0.4;
  if (dayTime !== undefined && Number.isFinite(dayTime)) {
    const m = ((dayTime % 1) + 1) % 1;
    const rushAM = Math.exp(-Math.pow((m - 0.31) / 0.09, 2));
    const rushPM = Math.exp(-Math.pow((m - 0.67) / 0.10, 2));
    densityMult *= 0.88 + 0.22 * Math.max(rushAM, rushPM);
  }
  if (severeStorm) {
    speedMult = Math.min(speedMult, 0.55);
    densityMult = Math.min(densityMult, 0.35);
  } else if (kind === 'earthquake') {
    if (stage === 'impact') {
      speedMult = Math.min(speedMult, 0.25);
      densityMult = Math.min(densityMult, 0.35);
    } else if (stage === 'warning') {
      speedMult = Math.min(speedMult, 0.85);
      densityMult = Math.min(densityMult, 0.85);
    }
  }
  return {
    speedMult: Math.max(0.25, Math.min(1, speedMult)),
    densityMult: Math.max(0.25, Math.min(1, densityMult)),
  };
}

interface RoadStream {
  spline: SplinePath;
  layerHint: LayerHint;
  laneSlot: number; // 0 or 1
  baseSpeed: number; // tiles/sec
  isHighway: boolean;
  isDirt: boolean;
  isBusTram: boolean;
  isCloverleaf: boolean;
  isOneWay: boolean;
  isRamp: boolean;
  laneOffsetOverride?: number;
  /** OD-flow stream: origin -> destination only (never driven backwards). */
  isOd?: boolean;
  /** Fraction (0..1) of this street run's tiles that an OD stream already covers (used to avoid double density). */
  odCoverFrac?: number;
  /** Geometry/flag fingerprint used to carry agents across a rebuild when the stream is unchanged. */
  key?: string;
  /** Tiles the stream crosses (one entry per distinct tile) and the arc length where each is entered. */
  tileIdx?: Int32Array;
  tileS?: Float32Array;
  /** True once at least one of the stream's tiles reports a trafficLoad (otherwise the legacy density applies). */
  hasLoad?: boolean;
  /** Mean trafficLoad (0..100) over the stream's tiles, as last measured. */
  loadAvg?: number;
  /** The load the current car count was sized for; only re-sized when loadAvg moves notably from it. */
  appliedLoad?: number;
  /** Some tile is at/over CONGESTED_TRAFFIC_LOAD: cars crawl, pack tighter and queue before the bottleneck. */
  congested?: boolean;
  /** Multiplier on every car's top speed (1 = free flow, < 1 on congested streams). */
  speedMul?: number;
  /** Arc length of the worst bottleneck tile on the stream, or -1. */
  bnS?: number;
}

interface RoadAgent {
  streamIdx: number;
  s: number; // current arc length along spline
  dir: 1 | -1; // +1 forward, -1 backward (for 2-way surface roads)
  speed: number;
  maxSpeed: number;
  archetype: ArchetypeId;
  tintHex: number;
  laneSlot: number;
  isFastTrail: boolean;
  /** > 0 while an OD car is off the street (removed at its destination, waiting to respawn at the origin). */
  respawnIn: number;
  /** Seconds of brake light left (refilled while braking, so the lamps do not flicker). */
  brakeHold: number;
  /** 0..1 offset of this car's turn-signal blink. */
  signalPhase: number;
  /** Seconds stopped behind a bus, and seconds left ignoring buses after a long wait (see BUS_PATIENCE_SEC). */
  busWait: number;
  busIgnore: number;
  /** Last intersection tile where a non-OD surface car evaluated a turn (prevents double-turning). */
  lastTurnTile: number;
  turnCount: number;
}

/** How far ahead (tiles) a car looks for a bus in its lane. */
const BUS_LOOKAHEAD = 1.4;
/** Half a car's length: a bus's rear end counts as a car centre this far behind it. */
const CAR_HALF_LEN = 0.08;
/** A car stopped behind a bus this long (e.g. at a terminus layover) stops queueing on buses for BUS_IGNORE_SEC. */
const BUS_PATIENCE_SEC = 10;
const BUS_IGNORE_SEC = 3;

/** Total car budget across the whole city. */
const MAX_AGENTS = 600;
/** Center-to-center spacing (tiles) cars slow to when queueing behind another car. */
const FOLLOW_STOP_GAP = 0.4;
/** Center-to-center spacing a car is never allowed to close below. */
const FOLLOW_HARD_GAP = 0.3;
/** Stop gap inside a congested stream: cars pack tighter (the hard gap is unchanged). */
const FOLLOW_STOP_GAP_JAM = 0.33;
/** Spacing (tiles) at which a stream's tiles are sampled for load / bottlenecks. */
const LOAD_SAMPLE_STEP = 0.5;
/** Seconds between load re-measurements (cars are only added/removed when a stream's load moved notably). */
const LOAD_REFRESH_SEC = 1;
/** Retry interval while cars are still waiting for a free gap at their stream start. */
const LOAD_RETRY_SEC = 0.3;
/** Load change (0..100) that triggers a car-count re-balance on a stream. */
const LOAD_REBALANCE_DELTA = 8;
/** Car-density multiplier at load 0 and the extra added by load 100 (1.0 at about load 23). */
const DENSITY_QUIET = 0.4;
const DENSITY_SLOPE = 2.6;
/** Length (tiles) before a bottleneck tile over which cars slow down, and their relative speed right at it. */
const BN_QUEUE_LEN = 2.2;
const BN_MIN_SPEED = 0.18;
/** Comfortable braking used to size the safe following speed (tiles/s^2). */
const FOLLOW_BRAKE = 1.2;

const SEDAN_COLORS = [
  0xb5453a, // brick red
  0xe9e4d8, // ivory
  0x35527f, // denim
  0x59616b, // graphite
  0x3f7a5c, // sage green
  0xd9a13a, // mustard
  0x7d3b3b, // wine
  0x5d93b8, // sky
  0xf0efe9, // white
  0x8b6b4a, // tan
];

const BRIGHT_COLORS = [0xd8322a, 0xf2c230, 0x1fa89a, 0x2f6fd6, 0xe0552a];

const VAN_COLORS = [0xf3f1ea, 0xd5dbe2, 0x4a7fb5, 0x4f9a7a, 0xd9a13a];
const TRUCK_COLORS = [0xb5453a, 0x3f68a5, 0xeeece5, 0x3f8a6a, 0xc98a3a];

function isSurfaceDriveable(t: Tile | undefined): boolean {
  if (!t) return false;
  return (
    t.structure === 'road' ||
    t.structure === 'bridge' ||
    t.structure === 'drawbridge' ||
    t.structure === 'roundabout' ||
    t.structure === 'toll_booth' ||
    t.structure === 'gate'
  );
}

/**
 * Street traffic passes UNDER an expressway overpass at grade: the overpass tile is a highway-style tile, but the street
 * runs through it on the cross axis. True when overpass tile (tx, ty) has street on both sides along the horizontal
 * (east-west) or vertical run.
 */
export function streetPassesUnder(tiles: Tile[][], tx: number, ty: number, horizontal: boolean): boolean {
  const m = overpassCrossMask(tiles, tx, ty);
  return horizontal ? (m & 10) === 10 : (m & 5) === 5;
}

function streamKey(st: RoadStream): string {
  const sp = st.spline;
  const n = sp.count;
  const m = n >> 1;
  return (
    `${st.layerHint}|${st.laneSlot}|${st.baseSpeed}|${st.isHighway ? 1 : 0}${st.isDirt ? 1 : 0}${st.isBusTram ? 1 : 0}` +
    `${st.isCloverleaf ? 1 : 0}${st.isOneWay ? 1 : 0}${st.isRamp ? 1 : 0}${st.isOd ? 1 : 0}|${n}|${sp.totalLen.toFixed(3)}|` +
    `${sp.xs[0].toFixed(3)},${sp.ys[0].toFixed(3)},${sp.zs[0].toFixed(3)}|` +
    `${sp.xs[m].toFixed(3)},${sp.ys[m].toFixed(3)},${sp.zs[m].toFixed(3)}|` +
    `${sp.xs[n - 1].toFixed(3)},${sp.ys[n - 1].toFixed(3)},${sp.zs[n - 1].toFixed(3)}`
  );
}

const sigIds = new Map<string, number>();
function sigId(v: string | undefined): number {
  if (v === undefined) return 0;
  let id = sigIds.get(v);
  if (id === undefined) {
    id = sigIds.size + 1;
    sigIds.set(v, id);
  }
  return id;
}

/**
 * Cheap two-word hash of every road-relevant tile field (structure, style, direction, decks, tunnels, bridges,
 * elevation). Utility flags (power, shortage, bus stops, ...) are deliberately excluded so they never rebuild traffic.
 */
function roadTopologySignature(tiles: Tile[][], out: Int32Array): void {
  let h1 = 0x811c9dc5 | 0;
  let h2 = 0x1b873593 | 0;
  for (let y = 0; y < MAP_SIZE; y++) {
    const row = tiles[y];
    for (let x = 0; x < MAP_SIZE; x++) {
      const t = row[x];
      const st = t.structure;
      const deck = t.elevatedDeck;
      const tube = t.tunnelTube;
      let v = t.elevation | 0;
      if (st !== 'none') v = (v * 31 + sigId(st)) | 0;
      if (t.roadStyle !== undefined) v = (v * 31 + sigId(t.roadStyle)) | 0;
      if (t.roadDir !== undefined) v = (v * 31 + t.roadDir + 1) | 0;
      if (t.diagEdges) v = (v * 31 + t.diagEdges) | 0;
      if (t.curveGeom) {
        const cg = t.curveGeom;
        v = (v * 31 + Math.round(cg.inPt[0] * 1000) + Math.round(cg.outPt[1] * 1000) + (cg.seq ?? 0) + 13) | 0;
      }
      if (t.isTunnel) v = (v * 31 + 7) | 0;
      if (t.hasOverpass) v = (v * 31 + 11) | 0;
      if (t.bridgeKind !== undefined) v = (v * 31 + sigId(t.bridgeKind)) | 0;
      if (t.multiTileOrigin) v = (v * 31 + t.multiTileOrigin.x * 257 + t.multiTileOrigin.y) | 0;
      if (deck) {
        v = (v * 31 + sigId(deck.kind) + (deck.isRamp ? 97 : 0)) | 0;
        if (deck.roadDir !== undefined) v = (v * 31 + deck.roadDir + 1) | 0;
        if (deck.rampConnectDir !== undefined) v = (v * 31 + deck.rampConnectDir + 1) | 0;
      }
      if (tube) {
        v = (v * 31 + sigId(tube.kind) + sigId(tube.roadStyle)) | 0;
        if (tube.roadDir !== undefined) v = (v * 31 + tube.roadDir + 1) | 0;
      }
      if (v === 0) continue;
      h1 = Math.imul(h1 ^ v, 0x01000193) ^ (y * MAP_SIZE + x);
      h2 = Math.imul(h2 + v, 0x2c1b3c6d) ^ (h1 >>> 7);
    }
  }
  out[0] = h1;
  out[1] = h2;
}

/** Minimum time between full-map topology hashes triggered only by non-road dirty marks. */
const TOPO_CHECK_INTERVAL_MS = 250;

/** Cheap hash of every OD flow's route (endpoints, length, midpoint): the part the OD car streams are built from. */
function odFlowSignature(index: ReadonlyMap<string, ReadonlyArray<{ path: ReadonlyArray<{ x: number; y: number }> }>>): number {
  let h = 0x811c9dc5 | 0;
  index.forEach((flows) => {
    for (const f of flows) {
      const p = f.path;
      const n = p.length;
      if (n === 0) continue;
      const a = p[0];
      const m = p[n >> 1];
      const b = p[n - 1];
      h = Math.imul(h ^ (a.y * MAP_SIZE + a.x), 0x01000193);
      h = Math.imul(h ^ (m.y * MAP_SIZE + m.x), 0x01000193);
      h = Math.imul(h ^ (b.y * MAP_SIZE + b.x), 0x01000193);
      h = Math.imul(h ^ n, 0x01000193);
    }
  });
  return h;
}

export class TrafficManager {
  private streams: RoadStream[] = [];
  private agents: RoadAgent[] = [];
  private junctionMap = new Map<number, Array<{ streamIdx: number; s: number }>>();
  private signalMask = new Uint8Array(MAP_SIZE * MAP_SIZE);
  /** This frame's drawn cars by tile, for buses to find the car in front (see TransitManager). */
  public readonly occupancy = new CarOccupancy(MAX_AGENTS);
  private lastStateRef: WorldState | null = null;
  private lastTilesRef: unknown = null;
  private lastDirtyVersion = -1;
  private lastOdCount = -1;
  private lastOdRef: unknown = null;
  private lastOdSig = 0;
  /** performance.now() of the last topology hash taken because only the dirty counter moved. */
  private lastTopoCheckMs = -Infinity;
  private readonly topoSig = new Int32Array(2);
  private readonly lastTopoSig = new Int32Array(2);
  private hasTopoSig = false;
  private loadTimer = 0;
  private pendingAdds = false;
  private densityMult = 1;
  private appliedDensityMult = 1;
  private era = 1;
  private respawnCtr = 0;
  private countBuf = new Int32Array(0);
  private targetBuf = new Int32Array(0);
  private haveBuf = new Int32Array(0);
  private readonly spawnScratch = new Float64Array(6);
  /** Number of full stream rebuilds (exposed for tests / perf diagnostics). */
  public rebuildCount = 0;

  // Car-following scratch (sized for MAX_AGENTS; zero per-frame allocation)
  private readonly order = new Int32Array(MAX_AGENTS);
  private readonly leadIdx = new Int32Array(MAX_AGENTS);
  private readonly grpOf = new Int32Array(MAX_AGENTS);
  private readonly sortKey = new Float64Array(MAX_AGENTS);

  // Reusable scratch buffers (zero per-frame allocations)
  private readonly sampleOut = new Float64Array(6);
  private readonly trailSampleOut = new Float64Array(6);
  private readonly trailPts = new Float32Array(9 * 3);
  private readonly heightScratch: HeightSample = { y: 0, hidden: false };

  public invalidate(): void {
    this.lastStateRef = null;
    this.lastTilesRef = null;
    this.lastDirtyVersion = -1;
    this.hasTopoSig = false;
  }

  public dispose(): void {
    this.streams.length = 0;
    this.agents.length = 0;
    this.junctionMap.clear();
    this.lastStateRef = null;
    this.lastTilesRef = null;
    this.lastDirtyVersion = -1;
    this.hasTopoSig = false;
  }

  private rebuildIfNeeded(state: WorldState, mesh: TerrainMeshCache, deferRebuild = false): void {
    const sameWorld = this.lastStateRef === state && this.lastTilesRef === state.tiles;
    if (deferRebuild && sameWorld && this.hasTopoSig) {
      return;
    }
    const odCount = state.odFlowIndex ? state.odFlowIndex.size : 0;
    // The solver swaps in a new flow index every run: rebuild only when the flows' routes actually differ.
    let odChanged = this.lastOdCount !== odCount;
    if (!odChanged && state.odFlowIndex && state.odFlowIndex !== this.lastOdRef) {
      odChanged = odFlowSignature(state.odFlowIndex) !== this.lastOdSig;
      if (!odChanged) this.lastOdRef = state.odFlowIndex;
    }
    if (sameWorld && this.lastDirtyVersion === state.renderDirtyVersion && !odChanged) {
      return;
    }
    if (sameWorld && this.hasTopoSig && !odChanged) {
      // Only the dirty counter moved (power/shortage/bus-stop flags ...): rebuild only if road topology changed.
      // The full-map hash runs at most a few times a second; a pending change is picked up on a later frame.
      const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
      if (now - this.lastTopoCheckMs < TOPO_CHECK_INTERVAL_MS) return;
      this.lastTopoCheckMs = now;
      roadTopologySignature(state.tiles, this.topoSig);
      this.lastDirtyVersion = state.renderDirtyVersion;
      if (this.topoSig[0] === this.lastTopoSig[0] && this.topoSig[1] === this.lastTopoSig[1]) return;
    } else {
      roadTopologySignature(state.tiles, this.topoSig);
    }
    this.lastTopoSig[0] = this.topoSig[0];
    this.lastTopoSig[1] = this.topoSig[1];
    this.hasTopoSig = true;
    this.lastStateRef = state;
    this.lastTilesRef = state.tiles;
    this.lastDirtyVersion = state.renderDirtyVersion;
    this.lastOdCount = odCount;
    this.lastOdRef = state.odFlowIndex ?? null;
    this.lastOdSig = state.odFlowIndex ? odFlowSignature(state.odFlowIndex) : 0;
    this.rebuildCount++;

    const tiles = state.tiles;
    buildSignalMask(tiles, this.signalMask);
    const oldStreams = this.streams;
    const oldAgents = this.agents;
    this.streams = [];
    this.agents = [];
    this.junctionMap.clear();

    // Per elevated 4x4 interchange (keyed by origin): flyover axis taken from getCloverleafPaths (the origin tile's
    // direction) and whether a core highway adjoins its flyover columns/rows. Filled in step 1; only interchanges whose
    // corridor continues take part in the step-2 corridor walk (isolated ones get the standalone fallback streams).
    const interchangeInfo = new Map<number, { ns: boolean; continues: boolean }>();

    // Helper for 4x4 elevated interchanges: maps the two central flyover carriageway columns/rows to their directional
    // CardinalDir8 (e.g. col ox+1 = SB 4, col ox+2 = NB 0) so highway corridors walk straight through without popping.
    const interchangeFlyoverDir = (t: Tile | undefined, tx: number, ty: number): CardinalDir8 | undefined => {
      if (!t || t.structure !== 'highway_interchange') return undefined;
      const ox = t.multiTileOrigin?.x ?? tx;
      const oy = t.multiTileOrigin?.y ?? ty;
      const info = interchangeInfo.get(oy * MAP_SIZE + ox);
      if (!info || !info.continues) return undefined;
      if (info.ns) {
        if (tx === ox + 1) return 4;
        if (tx === ox + 2) return 0;
        return undefined;
      }
      if (ty === oy + 2) return 2;
      if (ty === oy + 1) return 6;
      return undefined;
    };

    const isCoreHwyTile = (tx: number, ty: number): boolean => {
      const t = tiles[ty]?.[tx];
      if (!t || t.structure === 'highway_interchange') return false;
      return (
        (t.elevatedDeck?.kind === 'highway' && !t.elevatedDeck.isRamp) ||
        (t.tunnelTube?.kind === 'road' && t.tunnelTube.roadStyle === 'highway') ||
        (t.structure === 'bridge' && t.roadStyle === 'highway') ||
        (t.structure === 'road' && t.roadStyle === 'highway')
      );
    };

    // Track perimeter slip connectors by their entry point so adjacent highway_ramp tiles merge into one smooth spline
    const pendingSlipByEntry: Array<{ entryX: number; entryZ: number; pts: Array<[number, number, number]>; claimed: boolean }> = [];

    // 1. Extract 4x4 / 3x3 Cloverleaf interchanges using M1's exact getCloverleafPaths()
    const seenClover = new Set<string>();
    for (let y = 0; y < MAP_SIZE; y++) {
      for (let x = 0; x < MAP_SIZE; x++) {
        const t = tiles[y][x];
        if (t.structure !== 'highway_interchange') continue;
        const ox = t.multiTileOrigin?.x ?? x;
        const oy = t.multiTileOrigin?.y ?? y;
        const key = `${ox},${oy}`;
        if (seenClover.has(key)) continue;
        seenClover.add(key);

        const cp = getCloverleafPaths(t, mesh, tiles);
        const yUpper = cp.baseY + HIGHWAY_DECK_H;
        const fcx = ox + cp.w * 0.5;
        const fcz = oy + cp.h * 0.5;

        if (cp.atGrade) {
          // Ground-expressway interchange: one carriageway each way along the sloped flyover and along the lower road.
          // A T's lower road is only the fork where its ramps split, so the ramp streams alone carry that traffic.
          for (const deck of cp.w < 4 ? [cp.upperDeck] : [cp.upperDeck, cp.lowerDeck]) {
            const upper = deck === cp.upperDeck;
            for (const pts of [deck, [...deck].reverse()]) {
              this.streams.push({
                spline: new SplinePath(
                  pts.map((p) => p[0]),
                  pts.map((p) => p[1]),
                  pts.map((p) => p[2]),
                  false
                ),
                layerHint: upper ? 'elevated' : 'surface',
                laneSlot: 1,
                baseSpeed: upper ? 1.32 : 1.12,
                isHighway: true,
                isDirt: false,
                isBusTram: false,
                isCloverleaf: true,
                isOneWay: false,
                isRamp: false,
                laneOffsetOverride: 0.16,
              });
            }
          }
        } else {
          // Only emit standalone upperDeck fallback streams when an elevated interchange is isolated from highway corridors
          const corridorContinues =
            cp.w >= 4 &&
            cp.h >= 4 &&
            (cp.upperAxis === 'NS'
              ? isCoreHwyTile(ox + 1, oy - 1) ||
                isCoreHwyTile(ox + 2, oy - 1) ||
                isCoreHwyTile(ox + 1, oy + cp.h) ||
                isCoreHwyTile(ox + 2, oy + cp.h)
              : isCoreHwyTile(ox - 1, oy + 1) ||
                isCoreHwyTile(ox - 1, oy + 2) ||
                isCoreHwyTile(ox + cp.w, oy + 1) ||
                isCoreHwyTile(ox + cp.w, oy + 2));

          interchangeInfo.set(oy * MAP_SIZE + ox, { ns: cp.upperAxis === 'NS', continues: corridorContinues });

          if (!corridorContinues) {
            if (cp.upperAxis === 'NS') {
              const halfSep = cp.w >= 4 ? 0.5 : 0;
              this.streams.push({
                spline: new SplinePath([fcx - halfSep, fcx - halfSep], [yUpper, yUpper], [oy - 0.1, oy + cp.h + 0.1], false),
                layerHint: 'elevated',
                laneSlot: 0,
                baseSpeed: 0.58,
                isHighway: true,
                isDirt: false,
                isBusTram: false,
                isCloverleaf: true,
                isOneWay: false,
                isRamp: false,
              });
              this.streams.push({
                spline: new SplinePath([fcx + halfSep, fcx + halfSep], [yUpper, yUpper], [oy + cp.h + 0.1, oy - 0.1], false),
                layerHint: 'elevated',
                laneSlot: 1,
                baseSpeed: 0.58,
                isHighway: true,
                isDirt: false,
                isBusTram: false,
                isCloverleaf: true,
                isOneWay: false,
                isRamp: false,
              });
            } else {
              const halfSep = cp.h >= 4 ? 0.5 : 0;
              this.streams.push({
                spline: new SplinePath([ox - 0.1, ox + cp.w + 0.1], [yUpper, yUpper], [fcz + halfSep, fcz + halfSep], false),
                layerHint: 'elevated',
                laneSlot: 1,
                baseSpeed: 0.58,
                isHighway: true,
                isDirt: false,
                isBusTram: false,
                isCloverleaf: true,
                isOneWay: false,
                isRamp: false,
              });
              this.streams.push({
                spline: new SplinePath([ox + cp.w + 0.1, ox - 0.1], [yUpper, yUpper], [fcz - halfSep, fcz - halfSep], false),
                layerHint: 'elevated',
                laneSlot: 0,
                baseSpeed: 0.58,
                isHighway: true,
                isDirt: false,
                isBusTram: false,
                isCloverleaf: true,
                isOneWay: false,
                isRamp: false,
              });
            }
          }

          // Lower cross deck: for Diverging Diamond (DDI) interchanges, follow the braided X-crossover
          // splines (single-lane surface streams); otherwise follow cp.lowerDeck two-way.
          if (cp.isDdi && cp.ddiCrossovers && cp.ddiCrossovers.length > 0) {
            for (const braidPts of cp.ddiCrossovers) {
              if (braidPts.length < 3) continue;
              this.streams.push({
                spline: new SplinePath(
                  braidPts.map((p) => p[0]),
                  braidPts.map((p) => p[1]),
                  braidPts.map((p) => p[2]),
                  false
                ),
                layerHint: 'surface',
                laneSlot: 1,
                baseSpeed: 0.50,
                isHighway: true,
                isDirt: false,
                isBusTram: false,
                isCloverleaf: true,
                isOneWay: false,
                isRamp: false,
                laneOffsetOverride: 0,
              });
            }
          } else if (cp.lowerDeck.length >= 2) {
            const p0 = cp.lowerDeck[0];
            const pN = cp.lowerDeck[cp.lowerDeck.length - 1];
            const dlx = pN[0] - p0[0];
            const dlz = pN[2] - p0[2];
            const dl = Math.hypot(dlx, dlz) || 1;
            const ux = dlx / dl;
            const uz = dlz / dl;
            const extStart = cp.lowerCapStart ? 0 : 0.1;
            const extEnd = cp.lowerCapEnd ? 0 : 0.1;
            const a: [number, number, number] = [p0[0] - ux * extStart, p0[1], p0[2] - uz * extStart];
            const b: [number, number, number] = [pN[0] + ux * extEnd, pN[1], pN[2] + uz * extEnd];
            for (const [sPt, ePt] of [
              [a, b],
              [b, a],
            ] as const) {
              this.streams.push({
                spline: new SplinePath([sPt[0], ePt[0]], [sPt[1], ePt[1]], [sPt[2], ePt[2]], false),
                layerHint: 'surface',
                laneSlot: 1,
                baseSpeed: 0.48,
                isHighway: true,
                isDirt: false,
                isBusTram: false,
                isCloverleaf: true,
                isOneWay: false,
                isRamp: false,
                laneOffsetOverride: 0.16,
              });
            }
          }
        }

        // Banked cloverleaf loop ramps from M1 getCloverleafPaths() (single-lane deck: center on spline)
        for (const loopPts of cp.loops) {
          if (loopPts.length < 3) continue;
          const xs = loopPts.map((p) => p[0]);
          const ys = loopPts.map((p) => p[1]);
          const zs = loopPts.map((p) => p[2]);
          this.streams.push({
            spline: new SplinePath(xs, ys, zs, false),
            layerHint: 'elevated',
            laneSlot: 1,
            baseSpeed: 0.40,
            isHighway: true,
            isDirt: false,
            isBusTram: false,
            isCloverleaf: true,
            isOneWay: false,
            isRamp: false,
            laneOffsetOverride: 0,
          });
        }

        // Register slip connectors so adjacent highway_ramp tiles concatenate seamlessly onto them
        for (const slipPts of cp.slipConnectors) {
          if (slipPts.length < 2) continue;
          pendingSlipByEntry.push({
            entryX: slipPts[0][0],
            entryZ: slipPts[0][2],
            pts: slipPts.map((p) => [p[0], p[1], p[2]]),
            claimed: false,
          });
        }
      }
    }

    // 2. Extract 2-wide elevated highway corridors + 4x4 interchange flyovers + 2x2 corner elbows + tunnels + bridges
    const visitedHwy = new Uint8Array(MAP_SIZE * MAP_SIZE);
    const isHwyNode = (tx: number, ty: number): boolean => {
      const t = tiles[ty]?.[tx];
      if (!t) return false;
      if (interchangeFlyoverDir(t, tx, ty) !== undefined) return true;
      return isCoreHwyTile(tx, ty);
    };
    const isElevHwyOnly = (t: Tile | undefined): boolean =>
      Boolean(
        t &&
          t.elevatedDeck?.kind === 'highway' &&
          !t.elevatedDeck.isRamp &&
          t.structure !== 'highway_interchange'
      );
    const isElevOrBridgeHwy = (t: Tile | undefined): boolean =>
      Boolean(
        isElevHwyOnly(t) ||
          (t?.structure === 'bridge' &&
            (t.bridgeKind === 'suspension' || t.bridgeKind === 'cable_stayed' || t.roadStyle === 'highway' || t.roadStyle === 'highway_elevated'))
      );

    interface CornerElbow {
      bx: number;
      bz: number;
      hasN: boolean;
      hasE: boolean;
      hasS: boolean;
      hasW: boolean;
    }
    const cornerTileMap = new Map<number, CornerElbow>();
    for (let cy = 0; cy < MAP_SIZE - 1; cy++) {
      for (let cx = 0; cx < MAP_SIZE - 1; cx++) {
        if (
          !isElevHwyOnly(tiles[cy]?.[cx]) ||
          !isElevHwyOnly(tiles[cy]?.[cx + 1]) ||
          !isElevHwyOnly(tiles[cy + 1]?.[cx]) ||
          !isElevHwyOnly(tiles[cy + 1]?.[cx + 1])
        ) {
          continue;
        }
        const hasN = isElevOrBridgeHwy(tiles[cy - 1]?.[cx]) && isElevOrBridgeHwy(tiles[cy - 1]?.[cx + 1]);
        const hasS = isElevOrBridgeHwy(tiles[cy + 2]?.[cx]) && isElevOrBridgeHwy(tiles[cy + 2]?.[cx + 1]);
        const hasW = isElevOrBridgeHwy(tiles[cy]?.[cx - 1]) && isElevOrBridgeHwy(tiles[cy + 1]?.[cx - 1]);
        const hasE = isElevOrBridgeHwy(tiles[cy]?.[cx + 2]) && isElevOrBridgeHwy(tiles[cy + 1]?.[cx + 2]);
        if (hasN !== hasS && hasE !== hasW) {
          const elbow: CornerElbow = { bx: cx, bz: cy, hasN, hasE, hasS, hasW };
          cornerTileMap.set(cy * MAP_SIZE + cx, elbow);
          cornerTileMap.set(cy * MAP_SIZE + cx + 1, elbow);
          cornerTileMap.set((cy + 1) * MAP_SIZE + cx, elbow);
          cornerTileMap.set((cy + 1) * MAP_SIZE + cx + 1, elbow);
        }
      }
    }

    const hwyDirOf = (tx: number, ty: number): CardinalDir8 | undefined => {
      const t = tiles[ty]?.[tx];
      if (!t) return undefined;
      const icD = interchangeFlyoverDir(t, tx, ty);
      if (icD !== undefined) return icD;
      return t.elevatedDeck?.roadDir ?? t.tunnelTube?.roadDir ?? t.roadDir;
    };

    const stepElbowForward = (
      ex: number,
      ey: number,
      curDir: CardinalDir8,
      sx: number,
      sz: number,
      elbow: CornerElbow
    ): { outX: number; outY: number; outDir: CardinalDir8; arcPts: Array<readonly [number, number]> } | null => {
      const pivX = elbow.hasE ? elbow.bx + 2 : elbow.bx;
      const pivZ = elbow.hasS ? elbow.bz + 2 : elbow.bz;
      const signX = elbow.hasE ? -1 : 1;
      const signZ = elbow.hasS ? -1 : 1;
      let r: number;
      let outX: number;
      let outY: number;
      let outDir: CardinalDir8;
      let a0: number;
      let a1: number;

      if (sx === 0) {
        // Entering from N/S leg across z = pivZ
        if (sz !== (elbow.hasN ? 1 : -1)) return null;
        r = Math.abs(ex + 0.5 - pivX);
        outX = elbow.hasE ? elbow.bx + 2 : elbow.bx - 1;
        outY = Math.floor(pivZ + signZ * r);
        outDir = elbow.hasE ? 2 : 6;
        a0 = Math.atan2(0, ex + 0.5 - pivX);
        a1 = Math.atan2(signZ * r, 0);
      } else {
        // Entering from E/W leg across x = pivX
        if (sx !== (elbow.hasE ? -1 : 1)) return null;
        r = Math.abs(ey + 0.5 - pivZ);
        outX = Math.floor(pivX + signX * r);
        outY = elbow.hasS ? elbow.bz + 2 : elbow.bz - 1;
        outDir = elbow.hasS ? 4 : 0;
        a0 = Math.atan2(ey + 0.5 - pivZ, 0);
        a1 = Math.atan2(0, signX * r);
      }
      if (!isHwyNode(outX, outY) || cornerTileMap.has(outY * MAP_SIZE + outX)) return null;
      const actualOutDir = hwyDirOf(outX, outY);
      if (actualOutDir !== undefined && actualOutDir !== outDir) return null;

      let dA = a1 - a0;
      while (dA > Math.PI) dA -= Math.PI * 2;
      while (dA < -Math.PI) dA += Math.PI * 2;
      const segs = 8;
      const arcPts: Array<readonly [number, number]> = [];
      for (let i = 0; i <= segs; i++) {
        const a = a0 + dA * (i / segs);
        arcPts.push([pivX + Math.cos(a) * r, pivZ + Math.sin(a) * r]);
      }
      void curDir;
      return { outX, outY, outDir, arcPts };
    };

    const stepElbowBackward = (
      cx: number,
      cy: number,
      sx: number,
      sz: number,
      elbow: CornerElbow
    ): { inX: number; inY: number; inDir: CardinalDir8 } | null => {
      const pivX = elbow.hasE ? elbow.bx + 2 : elbow.bx;
      const pivZ = elbow.hasS ? elbow.bz + 2 : elbow.bz;
      const signX = elbow.hasE ? -1 : 1;
      const signZ = elbow.hasS ? -1 : 1;
      let inX: number;
      let inY: number;
      let inDir: CardinalDir8;

      if (sx === 0) {
        // On N/S leg heading away from elbow (backwards enters elbow at z = pivZ)
        if (sz !== (elbow.hasN ? -1 : 1)) return null;
        const r = Math.abs(cx + 0.5 - pivX);
        inX = elbow.hasE ? elbow.bx + 2 : elbow.bx - 1;
        inY = Math.floor(pivZ + signZ * r);
        inDir = elbow.hasE ? 6 : 2;
      } else {
        // On E/W leg heading away from elbow (backwards enters elbow at x = pivX)
        if (sx !== (elbow.hasE ? 1 : -1)) return null;
        const r = Math.abs(cy + 0.5 - pivZ);
        inX = Math.floor(pivX + signX * r);
        inY = elbow.hasS ? elbow.bz + 2 : elbow.bz - 1;
        inDir = elbow.hasS ? 0 : 4;
      }
      if (!isHwyNode(inX, inY) || cornerTileMap.has(inY * MAP_SIZE + inX)) return null;
      const actualInDir = hwyDirOf(inX, inY);
      if (actualInDir !== undefined && actualInDir !== inDir) return null;
      return { inX, inY, inDir };
    };

    for (let y = 0; y < MAP_SIZE; y++) {
      for (let x = 0; x < MAP_SIZE; x++) {
        const idx = y * MAP_SIZE + x;
        if (visitedHwy[idx] || cornerTileMap.has(idx) || !isHwyNode(x, y)) continue;
        let curDir = hwyDirOf(x, y);
        if (curDir === undefined) continue;
        let sx = Math.round(DIR8_VEC[curDir][0]);
        let sz = Math.round(DIR8_VEC[curDir][1]);
        if (sx === 0 && sz === 0) continue;

        // Walk backward to start of run (including across any 2x2 corner elbow)
        let cx = x;
        let cy = y;
        let backGuard = 0;
        while (backGuard++ < MAP_SIZE * 2) {
          const px = cx - sx;
          const py = cy - sz;
          if (px < 0 || px >= MAP_SIZE || py < 0 || py >= MAP_SIZE) break;
          const pIdx = py * MAP_SIZE + px;
          const elbow = cornerTileMap.get(pIdx);
          if (elbow) {
            const back = stepElbowBackward(cx, cy, sx, sz, elbow);
            if (!back || visitedHwy[back.inY * MAP_SIZE + back.inX]) break;
            cx = back.inX;
            cy = back.inY;
            curDir = back.inDir;
            sx = Math.round(DIR8_VEC[curDir][0]);
            sz = Math.round(DIR8_VEC[curDir][1]);
            continue;
          }
          const pDir = hwyDirOf(px, py);
          if (!isHwyNode(px, py) || visitedHwy[pIdx] || pDir !== curDir) break;
          cx = px;
          cy = py;
        }

        const pts: Array<readonly [number, number]> = [];
        let ex = cx;
        let ey = cy;
        let guard = 0;
        while (ex >= 0 && ex < MAP_SIZE && ey >= 0 && ey < MAP_SIZE && guard++ < MAP_SIZE * 2) {
          const eIdx = ey * MAP_SIZE + ex;
          if (visitedHwy[eIdx] || cornerTileMap.has(eIdx) || !isHwyNode(ex, ey)) break;
          const cDir = hwyDirOf(ex, ey);
          if (cDir !== undefined && cDir !== curDir) break;
          visitedHwy[eIdx] = 1;
          pts.push([ex + 0.5, ey + 0.5]);

          const nx = ex + sx;
          const ny = ey + sz;
          if (nx < 0 || nx >= MAP_SIZE || ny < 0 || ny >= MAP_SIZE) break;
          const nElbow = cornerTileMap.get(ny * MAP_SIZE + nx);
          if (nElbow) {
            const fwd = stepElbowForward(ex, ey, curDir, sx, sz, nElbow);
            if (!fwd || visitedHwy[fwd.outY * MAP_SIZE + fwd.outX]) break;
            for (const ap of fwd.arcPts) pts.push(ap);
            ex = fwd.outX;
            ey = fwd.outY;
            curDir = fwd.outDir;
            sx = Math.round(DIR8_VEC[curDir][0]);
            sz = Math.round(DIR8_VEC[curDir][1]);
            continue;
          }
          ex = nx;
          ey = ny;
        }

        if (pts.length >= 2) {
          const hasElev = pts.some(([px, pz]) => {
            const tx = clamp(Math.floor(px), 0, MAP_SIZE - 1);
            const ty = clamp(Math.floor(pz), 0, MAP_SIZE - 1);
            return !!tiles[ty]?.[tx]?.elevatedDeck;
          });
          const hint: LayerHint = hasElev ? 'elevated' : 'surface';
          const spl = buildFilletedSpline(pts, mesh, tiles, hint, false, 0.25);
          // Populate both fast and slow lanes inside directional 2-wide carriageway
          for (let lane = 0; lane < 2; lane++) {
            this.streams.push({
              spline: spl,
              layerHint: hint,
              laneSlot: lane,
              baseSpeed: lane === 0 ? 0.62 : 0.52,
              isHighway: true,
              isDirt: false,
              isBusTram: false,
              isCloverleaf: false,
              isOneWay: false,
              isRamp: false,
            });
          }
        }
      }
    }

    // 3. Extract highway ramps (connect surface road <-> ramp <-> interchange slip connector / elevated carriageway)
    for (let y = 1; y < MAP_SIZE - 1; y++) {
      for (let x = 1; x < MAP_SIZE - 1; x++) {
        const t = tiles[y][x];
        if (t.structure !== 'highway_ramp' && !t.elevatedDeck?.isRamp) continue;
        if (t.elevatedDeck?.kind === 'el_rail') continue; // AD9 el-rail ramps carry trains, not cars
        const dir = (t.elevatedDeck?.rampConnectDir ?? t.roadDir ?? 2) as CardinalDir8;
        const [dx, dz] = DIR8_VEC[dir];
        const sx = Math.round(dx);
        const sz = Math.round(dz);
        const highEdgeX = x + 0.5 + sx * 0.5;
        const highEdgeZ = y + 0.5 + sz * 0.5;

        // Check if this perimeter ramp feeds directly into a 4x4 interchange slip connector
        const matchedSlip = pendingSlipByEntry.find(
          (sl) => !sl.claimed && Math.hypot(sl.entryX - highEdgeX, sl.entryZ - highEdgeZ) < 0.2
        );
        if (matchedSlip) {
          matchedSlip.claimed = true;
          const rampOffs = [-0.62, -0.48, -0.25, 0, 0.25, 0.45];
          const xs: number[] = [];
          const ys: number[] = [];
          const zs: number[] = [];
          const hs: HeightSample = { y: 0, hidden: false };
          for (const off of rampOffs) {
            const px = x + 0.5 + sx * off;
            const pz = y + 0.5 + sz * off;
            sampleWorldHeight(mesh, tiles, px, pz, 'elevated', hs);
            xs.push(px);
            ys.push(hs.y);
            zs.push(pz);
          }
          for (let k = 1; k < matchedSlip.pts.length; k++) {
            xs.push(matchedSlip.pts[k][0]);
            ys.push(matchedSlip.pts[k][1]);
            zs.push(matchedSlip.pts[k][2]);
          }
          this.streams.push({
            spline: new SplinePath(xs, ys, zs, false),
            layerHint: 'elevated',
            laneSlot: 1,
            baseSpeed: 0.38,
            isHighway: true,
            isDirt: false,
            isBusTram: false,
            isCloverleaf: true,
            isOneWay: false,
            isRamp: true,
            laneOffsetOverride: 0,
          });
          continue;
        }

        const highT = tiles[y + sz]?.[x + sx];
        const oppDir = ((dir + 4) % 8) as CardinalDir8;
        const highDir = highT ? hwyDirOf(x + sx, y + sz) : undefined;
        const isOffRamp = highDir !== undefined && highDir === oppDir;
        const baseOffsets = [-0.65, -0.49, -0.25, 0, 0.25, 0.49, 0.65];
        const offsets = isOffRamp ? [...baseOffsets].reverse() : baseOffsets;
        const pts: Array<readonly [number, number]> = offsets.map((off) => [
          x + sx * off + 0.5,
          y + sz * off + 0.5,
        ]);
        this.streams.push({
          spline: buildFilletedSpline(pts, mesh, tiles, 'elevated', false, 0.2),
          layerHint: 'elevated',
          laneSlot: 1,
          baseSpeed: 0.38,
          isHighway: true,
          isDirt: false,
          isBusTram: false,
          isCloverleaf: false,
          isOneWay: false,
          isRamp: true,
          laneOffsetOverride: 0,
        });
      }
    }

    for (const sl of pendingSlipByEntry) {
      if (sl.claimed) continue;
      this.streams.push({
        spline: new SplinePath(
          sl.pts.map((p) => p[0]),
          sl.pts.map((p) => p[1]),
          sl.pts.map((p) => p[2]),
          false
        ),
        layerHint: 'elevated',
        laneSlot: 1,
        baseSpeed: 0.38,
        isHighway: true,
        isDirt: false,
        isBusTram: false,
        isCloverleaf: true,
        isOneWay: false,
        isRamp: false,
        laneOffsetOverride: 0,
      });
    }

    // 4. Extract OD flows from state.odFlowIndex (road vehicle modes on 2-way surface roads only)
    const isOdSurfaceRoadTile = (t: Tile | undefined): boolean => {
      if (!t || !isSurfaceDriveable(t)) return false;
      if (t.elevatedDeck) return false;
      if (
        t.roadStyle === 'highway' ||
        t.roadStyle === 'highway_elevated' ||
        t.roadStyle === 'one_way' ||
        t.bridgeKind === 'suspension' ||
        t.bridgeKind === 'cable_stayed'
      ) {
        return false;
      }
      if (t.isTunnel || t.tunnelTube) return false;
      return true;
    };

    const seenOd = new Set<string>();
    const odCover = new Uint8Array(MAP_SIZE * MAP_SIZE);
    if (state.odFlowIndex) {
      state.odFlowIndex.forEach((flows) => {
        for (const flow of flows) {
          if (
            flow.primaryMode !== 'car' &&
            flow.primaryMode !== 'highway' &&
            flow.primaryMode !== 'park_and_ride'
          ) {
            continue;
          }
          if (flow.path.length < 3) continue;

          // Split OD polyline into contiguous surface 2-way road sub-chains (len >= 3),
          // skipping highway_interchange, highway_ramp, elevatedDeck, highway, and one_way segments
          // since steps 1, 2, 3, and 5 already generate accurate directional traffic there.
          let segStart = -1;
          for (let i = 0; i <= flow.path.length; i++) {
            const c = i < flow.path.length ? flow.path[i] : undefined;
            const tile = c ? tiles[c.y]?.[c.x] : undefined;
            // A car on a street that goes under an expressway overpass carries straight through the overpass tile
            let underOverpass = false;
            if (c && i > 0 && i < flow.path.length - 1 && isOverpassTile(tile)) {
              const pv = flow.path[i - 1];
              const nx = flow.path[i + 1];
              const horiz = pv.y === c.y && nx.y === c.y && pv.x !== nx.x;
              const vert = pv.x === c.x && nx.x === c.x && pv.y !== nx.y;
              const pvTile = tiles[pv.y]?.[pv.x];
              const nxTile = tiles[nx.y]?.[nx.x];
              const pvOk = isOdSurfaceRoadTile(pvTile) || (isOverpassTile(pvTile) && streetPassesUnder(tiles, pv.x, pv.y, horiz));
              const nxOk = isOdSurfaceRoadTile(nxTile) || (isOverpassTile(nxTile) && streetPassesUnder(tiles, nx.x, nx.y, horiz));
              underOverpass = (horiz || vert) && streetPassesUnder(tiles, c.x, c.y, horiz) && pvOk && nxOk;
            }
            if (isOdSurfaceRoadTile(tile) || underOverpass) {
              if (segStart < 0) segStart = i;
            } else if (segStart >= 0) {
              const segLen = i - segStart;
              if (segLen >= 3) {
                const first = flow.path[segStart];
                const last = flow.path[i - 1];
                const key = `${first.x},${first.y}->${last.x},${last.y}`;
                if (!seenOd.has(key)) {
                  seenOd.add(key);
                  const pts: Array<[number, number]> = [];
                  expandCurveTilePoints(tiles, flow.path.slice(segStart, i), pts);
                  const spl = buildFilletedSpline(pts, mesh, tiles, 'surface', false, 0.28, undefined, true);
                  if (spl.totalLen > 1.5) {
                    for (let k = segStart; k < i; k++) odCover[flow.path[k].y * MAP_SIZE + flow.path[k].x] = 1;
                    // Origin -> destination only, in the right-hand lane, at street speed so it follows/queues like
                    // every other street car (isOd streams are seeded forward-only).
                    this.streams.push({
                      spline: spl,
                      layerHint: 'surface',
                      laneSlot: 1,
                      baseSpeed: 0.30,
                      isHighway: false,
                      isDirt: false,
                      isBusTram: false,
                      isCloverleaf: false,
                      isOneWay: false,
                      isRamp: false,
                      isOd: true,
                    });
                  }
                }
              }
              segStart = -1;
            }
          }
        }
      });
    }

    // 5. Extract horizontal & vertical surface road runs (bridges, avenues, streets, one-ways, bus_tram)
    const usedHoriz = new Uint8Array(MAP_SIZE * MAP_SIZE);
    const usedVert = new Uint8Array(MAP_SIZE * MAP_SIZE);

    for (let y = 0; y < MAP_SIZE; y++) {
      let x = 0;
      while (x < MAP_SIZE) {
        const t = tiles[y][x];
        if (
          isSurfaceDriveable(t) &&
          !t.curveGeom &&
          t.roadStyle !== 'dirt' &&
          t.roadStyle !== 'highway' &&
          !t.isTunnel &&
          !t.tunnelTube &&
          !usedHoriz[y * MAP_SIZE + x]
        ) {
          const startOneWay = t.roadStyle === 'one_way' && (t.roadDir === 2 || t.roadDir === 6);
          const pts: Array<readonly [number, number]> = [];
          let busTramCount = 0;
          let ex = x;
          while (ex < MAP_SIZE) {
            const ct = tiles[y][ex];
            if (
              !isSurfaceDriveable(ct) ||
              ct.curveGeom ||
              ct.roadStyle === 'dirt' ||
              (ct.roadStyle === 'highway' && !streetPassesUnder(tiles, ex, y, true)) ||
              ct.isTunnel ||
              ct.tunnelTube
            ) {
              break;
            }
            const ctOneWay = ct.roadStyle === 'one_way' && (ct.roadDir === 2 || ct.roadDir === 6);
            if (ctOneWay !== startOneWay) break;
            if (startOneWay && ct.roadDir !== t.roadDir) break;
            usedHoriz[y * MAP_SIZE + ex] = 1;
            if (ct.roadStyle === 'bus_tram' || (ct.roadStyle as string) === 'bus_lane') busTramCount++;
            pts.push([ex + 0.5, y + 0.5]);
            ex++;
          }
          // A run never ends inside an overpass: the street has to come out the other side
          while (pts.length > 0 && isOverpassTile(tiles[y]?.[Math.floor(pts[pts.length - 1][0])])) pts.pop();
          if (pts.length >= 2) {
            if (startOneWay && t.roadDir === 6) pts.reverse();
            let cov = 0;
            for (let k = 0; k < pts.length; k++) cov += odCover[y * MAP_SIZE + Math.floor(pts[k][0])];
            this.streams.push({
              odCoverFrac: cov / pts.length,
              spline: buildFilletedSpline(pts, mesh, tiles, 'surface', false, 0.25, undefined, true),
              layerHint: 'surface',
              laneSlot: 1,
              baseSpeed: 0.30,
              isHighway: false,
              isDirt: false,
              isBusTram: busTramCount > pts.length * 0.4,
              isCloverleaf: false,
              isOneWay: startOneWay,
              isRamp: false,
            });
          }
          x = ex;
        } else {
          x++;
        }
      }
    }

    for (let x = 0; x < MAP_SIZE; x++) {
      let y = 0;
      while (y < MAP_SIZE) {
        const t = tiles[y][x];
        if (
          isSurfaceDriveable(t) &&
          !t.curveGeom &&
          t.roadStyle !== 'dirt' &&
          t.roadStyle !== 'highway' &&
          !t.isTunnel &&
          !t.tunnelTube &&
          !usedVert[y * MAP_SIZE + x]
        ) {
          const startOneWay = t.roadStyle === 'one_way' && (t.roadDir === 0 || t.roadDir === 4);
          const pts: Array<readonly [number, number]> = [];
          let busTramCount = 0;
          let ex = y;
          while (ex < MAP_SIZE) {
            const ct = tiles[ex][x];
            if (
              !isSurfaceDriveable(ct) ||
              ct.curveGeom ||
              ct.roadStyle === 'dirt' ||
              (ct.roadStyle === 'highway' && !streetPassesUnder(tiles, x, ex, false)) ||
              ct.isTunnel ||
              ct.tunnelTube
            ) {
              break;
            }
            const ctOneWay = ct.roadStyle === 'one_way' && (ct.roadDir === 0 || ct.roadDir === 4);
            if (ctOneWay !== startOneWay) break;
            if (startOneWay && ct.roadDir !== t.roadDir) break;
            usedVert[ex * MAP_SIZE + x] = 1;
            if (ct.roadStyle === 'bus_tram' || (ct.roadStyle as string) === 'bus_lane') busTramCount++;
            pts.push([x + 0.5, ex + 0.5]);
            ex++;
          }
          while (pts.length > 0 && isOverpassTile(tiles[Math.floor(pts[pts.length - 1][1])]?.[x])) pts.pop();
          if (pts.length >= 2) {
            if (startOneWay && t.roadDir === 0) pts.reverse();
            let cov = 0;
            for (let k = 0; k < pts.length; k++) cov += odCover[Math.floor(pts[k][1]) * MAP_SIZE + x];
            this.streams.push({
              odCoverFrac: cov / pts.length,
              spline: buildFilletedSpline(pts, mesh, tiles, 'surface', false, 0.25, undefined, true),
              layerHint: 'surface',
              laneSlot: 1,
              baseSpeed: 0.30,
              isHighway: false,
              isDirt: false,
              isBusTram: busTramCount > pts.length * 0.4,
              isCloverleaf: false,
              isOneWay: startOneWay,
              isRamp: false,
            });
          }
          y = ex;
        } else {
          y++;
        }
      }
    }

    // 5b. Extract curved & diagonal 8-connected surface corridors so standalone curves and 45° roads spawn traffic
    const usedCurveDiag = new Uint8Array(MAP_SIZE * MAP_SIZE);
    const diagSteps: ReadonlyArray<{ dx: number; dy: number; bit: number; opp: number }> = [
      { dx: 1, dy: -1, bit: 1, opp: 4 },
      { dx: 1, dy: 1, bit: 2, opp: 8 },
      { dx: -1, dy: 1, bit: 4, opp: 1 },
      { dx: -1, dy: -1, bit: 8, opp: 2 },
    ];
    const orthoSteps: ReadonlyArray<[number, number]> = [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ];
    const isCurveDiagCandidate = (ct: Tile | undefined): boolean =>
      Boolean(
        ct &&
          isSurfaceDriveable(ct) &&
          !ct.elevatedDeck &&
          ct.roadStyle !== 'dirt' &&
          ct.roadStyle !== 'highway' &&
          !ct.isTunnel &&
          !ct.tunnelTube
      );
    const stepNextCurveDiag = (
      cx: number,
      cy: number,
      startOneWay: boolean,
      startDir: CardinalDir8 | undefined,
      visited: Uint8Array
    ): { x: number; y: number } | null => {
      const ct = tiles[cy][cx];
      let best: { x: number; y: number; prio: number } | null = null;
      for (const [ox, oy] of orthoSteps) {
        const nx = cx + ox;
        const ny = cy + oy;
        if (nx < 0 || nx >= MAP_SIZE || ny < 0 || ny >= MAP_SIZE) continue;
        if (visited[ny * MAP_SIZE + nx]) continue;
        const nt = tiles[ny][nx];
        if (!isCurveDiagCandidate(nt)) continue;
        const ntOneWay = nt.roadStyle === 'one_way';
        if (ntOneWay !== startOneWay) continue;
        if (startOneWay && nt.roadDir !== startDir) continue;
        const prio = nt.curveGeom ? 3 : (nt.diagEdges ?? 0) !== 0 ? 2 : 1;
        if (!best || prio > best.prio) best = { x: nx, y: ny, prio };
      }
      for (const ds of diagSteps) {
        const nx = cx + ds.dx;
        const ny = cy + ds.dy;
        if (nx < 0 || nx >= MAP_SIZE || ny < 0 || ny >= MAP_SIZE) continue;
        if (visited[ny * MAP_SIZE + nx]) continue;
        const nt = tiles[ny][nx];
        if (!isCurveDiagCandidate(nt)) continue;
        if (((ct.diagEdges ?? 0) & ds.bit) === 0 && ((nt.diagEdges ?? 0) & ds.opp) === 0) continue;
        const ntOneWay = nt.roadStyle === 'one_way';
        if (ntOneWay !== startOneWay) continue;
        if (startOneWay && nt.roadDir !== startDir) continue;
        const prio = nt.curveGeom ? 4 : 3;
        if (!best || prio > best.prio) best = { x: nx, y: ny, prio };
      }
      return best ? { x: best.x, y: best.y } : null;
    };

    for (let y = 0; y < MAP_SIZE; y++) {
      for (let x = 0; x < MAP_SIZE; x++) {
        const t = tiles[y][x];
        if (usedCurveDiag[y * MAP_SIZE + x]) continue;
        if (!isCurveDiagCandidate(t)) continue;
        if (!t.curveGeom && (t.diagEdges ?? 0) === 0) continue;
        const startOneWay = t.roadStyle === 'one_way';
        const startDir = t.roadDir;

        // Trace both directions from (x, y) so we capture the entire curved/diagonal corridor
        const back: Array<{ x: number; y: number }> = [];
        const fwd: Array<{ x: number; y: number }> = [{ x, y }];
        usedCurveDiag[y * MAP_SIZE + x] = 1;

        let bx = x;
        let by = y;
        for (let guard = 0; guard < 256; guard++) {
          const prev = stepNextCurveDiag(bx, by, startOneWay, startDir, usedCurveDiag);
          if (!prev) break;
          usedCurveDiag[prev.y * MAP_SIZE + prev.x] = 1;
          back.push(prev);
          bx = prev.x;
          by = prev.y;
        }
        let fx = x;
        let fy = y;
        for (let guard = 0; guard < 256; guard++) {
          const next = stepNextCurveDiag(fx, fy, startOneWay, startDir, usedCurveDiag);
          if (!next) break;
          usedCurveDiag[next.y * MAP_SIZE + next.x] = 1;
          fwd.push(next);
          fx = next.x;
          fy = next.y;
        }
        back.reverse();
        const chain = [...back, ...fwd];
        if (chain.length < 3) continue;

        if (startOneWay && startDir !== undefined) {
          const dv = DIR8_VEC[startDir];
          const c0 = chain[0];
          const c1 = chain[1];
          if ((c1.x - c0.x) * dv[0] + (c1.y - c0.y) * dv[1] < 0) chain.reverse();
        }
        const pts: Array<[number, number]> = [];
        expandCurveTilePoints(tiles, chain, pts);
        if (pts.length < 3) continue;
        const spl = buildFilletedSpline(pts, mesh, tiles, 'surface', false, 0.25, undefined, true);
        if (spl.totalLen < 1.0) continue;
        let cov = 0;
        let busTramCount = 0;
        for (const c of chain) {
          cov += odCover[c.y * MAP_SIZE + c.x];
          const ct = tiles[c.y][c.x];
          if (ct.roadStyle === 'bus_tram' || (ct.roadStyle as string) === 'bus_lane') busTramCount++;
        }
        this.streams.push({
          odCoverFrac: cov / chain.length,
          spline: spl,
          layerHint: 'surface',
          laneSlot: 1,
          baseSpeed: 0.30,
          isHighway: false,
          isDirt: false,
          isBusTram: busTramCount > chain.length * 0.4,
          isCloverleaf: false,
          isOneWay: startOneWay,
          isRamp: false,
        });
      }
    }

    // 6. Extract connected dirt switchbacks & ridge roads
    const usedDirt = new Uint8Array(MAP_SIZE * MAP_SIZE);
    for (let y = 0; y < MAP_SIZE; y++) {
      for (let x = 0; x < MAP_SIZE; x++) {
        const t = tiles[y][x];
        if (usedDirt[y * MAP_SIZE + x] || t.structure !== 'road' || t.roadStyle !== 'dirt') continue;
        // Trace chain from an endpoint if possible
        const chain: Array<readonly [number, number]> = [];
        let cx = x;
        let cy = y;
        let guard = 0;
        while (guard++ < 200) {
          usedDirt[cy * MAP_SIZE + cx] = 1;
          chain.push([cx + 0.5, cy + 0.5]);
          let nx = -1;
          let ny = -1;
          const dirs = [
            [1, 0],
            [-1, 0],
            [0, 1],
            [0, -1],
          ];
          for (const [ox, oy] of dirs) {
            const tx = cx + ox;
            const ty = cy + oy;
            if (tx < 0 || tx >= MAP_SIZE || ty < 0 || ty >= MAP_SIZE) continue;
            if (usedDirt[ty * MAP_SIZE + tx]) continue;
            const nt = tiles[ty][tx];
            if (nt.structure === 'road' && nt.roadStyle === 'dirt') {
              nx = tx;
              ny = ty;
              break;
            }
          }
          if (nx < 0) break;
          cx = nx;
          cy = ny;
        }
        if (chain.length >= 3) {
          this.streams.push({
            spline: buildFilletedSpline(chain, mesh, tiles, 'surface', false, 0.3),
            layerHint: 'surface',
            laneSlot: 1,
            baseSpeed: 0.18,
            isHighway: false,
            isDirt: true,
            isBusTram: false,
            isCloverleaf: false,
            isOneWay: false,
            isRamp: false,
          });
        }
      }
    }

    // 7. Seed deterministic RoadAgents. Streams whose geometry/flags are unchanged keep their cars (no teleporting on
    // unrelated rebuilds); the remaining budget is dealt round-robin across all other streams so the city is covered.
    const nStreams = this.streams.length;
    // Build intersection graph so surface street cars smoothly turn corners across perpendicular streets instead of
    // warping straight back and forth forever.
    const rawJunc = new Map<number, Map<number, { streamIdx: number; s: number; d2: number }>>();
    for (let si = 0; si < nStreams; si++) {
      const st = this.streams[si];
      if (st.layerHint !== 'surface' || st.isHighway || st.isCloverleaf || st.isOd || st.spline.closed) continue;
      const len = st.spline.totalLen;
      if (len < 1.0) continue;
      const steps = Math.max(2, Math.ceil(len / 0.25));
      for (let k = 0; k <= steps; k++) {
        const dist = (len * k) / steps;
        st.spline.sampleAt(dist, this.sampleOut);
        const jtx = clamp(Math.floor(this.sampleOut[0]), 0, MAP_SIZE - 1);
        const jty = clamp(Math.floor(this.sampleOut[2]), 0, MAP_SIZE - 1);
        const key = jty * MAP_SIZE + jtx;
        const dxC = this.sampleOut[0] - (jtx + 0.5);
        const dzC = this.sampleOut[2] - (jty + 0.5);
        const d2 = dxC * dxC + dzC * dzC;
        let byStream = rawJunc.get(key);
        if (!byStream) {
          byStream = new Map();
          rawJunc.set(key, byStream);
        }
        const prev = byStream.get(si);
        if (!prev || d2 < prev.d2) byStream.set(si, { streamIdx: si, s: dist, d2 });
      }
    }
    for (const [key, byStream] of rawJunc.entries()) {
      if (byStream.size < 2) continue;
      const list: Array<{ streamIdx: number; s: number }> = [];
      for (const entry of byStream.values()) list.push({ streamIdx: entry.streamIdx, s: entry.s });
      this.junctionMap.set(key, list);
    }

    const oldByKey = new Map<string, number[]>();
    for (let si = 0; si < oldStreams.length; si++) {
      const k = oldStreams[si].key;
      if (k === undefined) continue;
      const list = oldByKey.get(k);
      if (list) list.push(si);
      else oldByKey.set(k, [si]);
    }
    const oldAgentsByStream: RoadAgent[][] = oldStreams.map(() => []);
    for (const ag of oldAgents) oldAgentsByStream[ag.streamIdx]?.push(ag);

    const era = Math.max(1, ...state.civs.map((c) => c.era));
    this.era = era;
    this.loadTimer = 0;
    this.pendingAdds = false;
    const counts = new Int32Array(nStreams);
    const have = new Int32Array(nStreams);
    let maxCount = 0;
    for (let si = 0; si < nStreams; si++) {
      const st = this.streams[si];
      const key = streamKey(st);
      st.key = key;
      const len = st.spline.totalLen;
      if (len < 1.2) continue;

      this.sampleStreamTiles(st);
      this.measureStream(st, tiles);
      st.appliedLoad = st.loadAvg ?? 0;
      const count = this.desiredCount(st);
      counts[si] = count;
      if (count > maxCount) maxCount = count;

      const olds = oldByKey.get(key);
      const oi = olds && olds.length > 0 ? olds.shift() : undefined;
      if (oi !== undefined) {
        for (const ag of oldAgentsByStream[oi]) {
          if (this.agents.length >= MAX_AGENTS) break;
          if (have[si] >= count) break;
          ag.streamIdx = si;
          this.agents.push(ag);
          have[si]++;
        }
      }
    }

    for (let k = 0; k < maxCount; k++) {
      for (let si = 0; si < nStreams; si++) {
        if (this.agents.length >= MAX_AGENTS) break;
        if (k < have[si] || k >= counts[si]) continue;
        this.spawnAgent(si, k, counts[si], era, tiles, false);
      }
    }

    const n = this.agents.length;
    for (let i = 0; i < n; i++) this.order[i] = i;
    this.countBuf = new Int32Array(nStreams);
    this.targetBuf = new Int32Array(nStreams);
    this.haveBuf = new Int32Array(nStreams);
  }

  /** Records the tiles a stream crosses and where it enters each (rebuild only). */
  private sampleStreamTiles(st: RoadStream): void {
    const len = st.spline.totalLen;
    const n = Math.max(2, Math.ceil(len / LOAD_SAMPLE_STEP) + 1);
    const idx = new Int32Array(n);
    const ss = new Float32Array(n);
    const out = this.spawnScratch;
    let m = 0;
    let prev = -1;
    for (let i = 0; i < n; i++) {
      const dist = (len * i) / (n - 1);
      st.spline.sampleAt(dist, out);
      const id = clamp(Math.floor(out[2]), 0, MAP_SIZE - 1) * MAP_SIZE + clamp(Math.floor(out[0]), 0, MAP_SIZE - 1);
      if (id === prev) continue;
      prev = id;
      idx[m] = id;
      ss[m] = dist;
      m++;
    }
    st.tileIdx = idx.subarray(0, m);
    st.tileS = ss.subarray(0, m);
  }

  /** Reads the live trafficLoad / bottleneck marks of a stream's tiles into its load, speed factor and bottleneck. */
  private measureStream(st: RoadStream, tiles: Tile[][]): void {
    const idx = st.tileIdx;
    const ss = st.tileS;
    let sum = 0;
    let known = 0;
    let cong = 0;
    let peak = 0;
    let bnDelay = 0;
    let bnS = -1;
    if (idx && ss) {
      for (let i = 0; i < idx.length; i++) {
        const id = idx[i];
        const t = tiles[(id / MAP_SIZE) | 0]?.[id % MAP_SIZE];
        if (!t) continue;
        const tl = t.trafficLoad;
        if (tl !== undefined) {
          sum += tl;
          known++;
          if (tl >= CONGESTED_TRAFFIC_LOAD) cong++;
          if (tl > peak) peak = tl;
        }
        const bd = t.bottleneckDelaySec;
        if (bd !== undefined && bd > bnDelay) {
          bnDelay = bd;
          bnS = ss[i];
        }
      }
    }
    st.hasLoad = known > 0 && !st.isCloverleaf && !st.isDirt;
    st.loadAvg = known > 0 ? sum / known : 0;
    st.congested = st.hasLoad === true && cong > 0;
    st.bnS = st.congested ? bnS : -1;
    if (st.congested) {
      const sev = clamp((peak - CONGESTED_TRAFFIC_LOAD) / Math.max(1, 100 - CONGESTED_TRAFFIC_LOAD), 0, 1);
      const share = 0.5 + 0.5 * Math.min(1, (cong / known) * 3);
      st.speedMul = 1 - (0.3 + 0.3 * sev) * share;
    } else {
      st.speedMul = 1;
    }
  }

  /** Car count for a stream: the legacy length-based count, scaled by the load it was last sized for. */
  private desiredCount(st: RoadStream): number {
    const len = st.spline.totalLen;
    if (len < 1.2) return 0;
    let count: number;
    if (st.isCloverleaf) count = 2;
    else if (st.isDirt) count = clamp(Math.floor(len / 7.5), 1, 3);
    else {
      const per = st.isHighway ? len / 2.6 : st.isOd ? len / 5.5 : len / 4.2;
      if (st.hasLoad) {
        const f = DENSITY_QUIET + (DENSITY_SLOPE * clamp(st.appliedLoad ?? 0, 0, 100)) / 100;
        const cap = st.isHighway ? 10 : Math.max(1, Math.min(20, Math.floor(len / 0.8)));
        count = clamp(Math.round(per * f), st.isHighway ? 2 : 1, cap);
      } else {
        count = st.isHighway ? clamp(Math.floor(per), 2, 8) : clamp(Math.floor(per), 1, 6);
      }
    }
    // A street run already carried by an OD stream is not double-populated.
    const cov = st.odCoverFrac ?? 0;
    if (cov > 0) count = cov >= 0.6 ? 0 : Math.ceil(count * (1 - cov));
    return count;
  }

  /** Re-measures stream loads about once a second and re-balances car counts only where a load moved notably. */
  private refreshLoads(tiles: Tile[][]): void {
    let changed = false;
    for (let si = 0; si < this.streams.length; si++) {
      const st = this.streams[si];
      if (!st.tileIdx) continue;
      const wasHas = st.hasLoad;
      const wasCong = st.congested;
      this.measureStream(st, tiles);
      const load = st.loadAvg ?? 0;
      if (st.hasLoad !== wasHas || st.congested !== wasCong || Math.abs(load - (st.appliedLoad ?? 0)) >= LOAD_REBALANCE_DELTA) {
        st.appliedLoad = load;
        changed = true;
      }
    }
    if (changed || this.pendingAdds) this.rebalance(tiles);
  }

  /**
   * Moves every stream toward its load-based car count without a rebuild: surplus cars are removed from the end of
   * the street they are about to leave (or while parked off-street), missing cars enter at the stream start.
   * Existing cars are never moved.
   */
  private rebalance(tiles: Tile[][]): void {
    const streams = this.streams;
    const nS = streams.length;
    const counts = this.countBuf;
    const target = this.targetBuf;
    const have = this.haveBuf;
    if (counts.length !== nS) return;
    let maxCount = 0;
    for (let si = 0; si < nS; si++) {
      const baseC = this.desiredCount(streams[si]);
      const c = baseC > 0 ? Math.max(1, Math.round(baseC * this.densityMult)) : 0;
      counts[si] = c;
      if (c > maxCount) maxCount = c;
    }
    this.appliedDensityMult = this.densityMult;
    // Same fair round-robin deal as the initial seeding, so the 600 budget stays spread over every stream.
    target.fill(0);
    let total = 0;
    for (let k = 0; k < maxCount && total < MAX_AGENTS; k++) {
      for (let si = 0; si < nS && total < MAX_AGENTS; si++) {
        if (k < counts[si]) {
          target[si] = k + 1;
          total++;
        }
      }
    }
    have.fill(0);
    const agents = this.agents;
    for (let i = 0; i < agents.length; i++) have[agents[i].streamIdx]++;

    // Removals (before additions, so the budget is never exceeded)
    for (let si = 0; si < nS; si++) {
      while (have[si] > target[si]) {
        const len = streams[si].spline.totalLen;
        let best = -1;
        let bestScore = -Infinity;
        for (let i = 0; i < agents.length; i++) {
          const a = agents[i];
          if (a.streamIdx !== si) continue;
          const score = a.respawnIn > 0 ? 1e6 : a.dir > 0 ? a.s : len - a.s;
          if (score > bestScore) {
            bestScore = score;
            best = i;
          }
        }
        if (best < 0) break;
        agents[best] = agents[agents.length - 1];
        agents.pop();
        have[si]--;
      }
    }

    // Additions at the stream start
    this.pendingAdds = false;
    for (let si = 0; si < nS; si++) {
      while (have[si] < target[si]) {
        if (agents.length >= MAX_AGENTS) break;
        const before = agents.length;
        this.spawnAgent(si, have[si] + 100, target[si], this.era, tiles, true);
        if (agents.length === before) {
          this.pendingAdds = true;
          break;
        }
        have[si]++;
      }
    }
    const n = agents.length;
    for (let i = 0; i < n; i++) this.order[i] = i;
  }

  private spawnAgent(si: number, k: number, count: number, era: number, tiles: Tile[][], entry: boolean): void {
    const st = this.streams[si];
    const len = st.spline.totalLen;
    const h = hash01(si * 37 + k, k * 19, 1337);
    const h2 = hash01(k * 53 + si, si * 11, 4242);
    let archetype: ArchetypeId = 'sedan';
    let tintHex = SEDAN_COLORS[Math.floor(h2 * SEDAN_COLORS.length) % SEDAN_COLORS.length];

    if (st.isDirt || era <= 2) {
      archetype = era <= 2 ? 'cart' : h < 0.4 ? 'cart' : h < 0.75 ? 'van' : 'sedan';
      if (archetype === 'cart') tintHex = 0xfef3c7;
      else if (archetype === 'van') tintHex = VAN_COLORS[Math.floor(h2 * VAN_COLORS.length)];
    } else if (st.isBusTram && k === 0 && !st.isHighway) {
      archetype = 'bus';
      tintHex = 0x0284c7;
    } else if (h < 0.56) {
      archetype = 'sedan';
      if (hash01(si * 7 + k * 3, k + 5, 9091) < 0.38) {
        tintHex = BRIGHT_COLORS[Math.floor(h2 * BRIGHT_COLORS.length) % BRIGHT_COLORS.length];
      }
    } else if (h < 0.74) {
      archetype = 'taxi';
      tintHex = 0xe2b23a;
    } else if (h < 0.88) {
      archetype = 'van';
      tintHex = VAN_COLORS[Math.floor(h2 * VAN_COLORS.length)];
    } else {
      archetype = 'truck';
      tintHex = TRUCK_COLORS[Math.floor(h2 * TRUCK_COLORS.length)];
    }

    // OD streams run origin -> destination only; two-way streets alternate direction per car
    const twoWay = !st.isHighway && !st.isCloverleaf && !st.isOneWay && !st.isOd;
    const dir: 1 | -1 = twoWay && k % 2 === 1 ? -1 : 1;
    const maxSpeed = st.baseSpeed * (0.88 + h * 0.28);
    let seedS = ((k + 0.3 + h * 0.4) / count) * len;
    let respawnIn = 0;
    if (st.isOd) {
      // OD cars start at the origin end of their real path, staggered, and drive origin -> destination.
      seedS = 0;
      respawnIn = entry ? 0.2 : k * 0.9 + h * 0.5;
    } else if (entry) {
      seedS = dir > 0 ? 0.05 : len - 0.05;
      const lane = st.isOneWay ? k % 2 : st.laneSlot;
      for (let i = 0; i < this.agents.length; i++) {
        const o = this.agents[i];
        if (o.streamIdx === si && o.dir === dir && o.laneSlot === lane && Math.abs(o.s - seedS) < 0.9) return;
      }
    }
    if (st.layerHint === 'surface' && !st.isHighway && !st.isDirt) {
      st.spline.sampleAt(seedS, this.sampleOut);
      const stx = clamp(Math.floor(this.sampleOut[0]), 0, MAP_SIZE - 1);
      const sty = clamp(Math.floor(this.sampleOut[2]), 0, MAP_SIZE - 1);
      const spawnTile = tiles[sty]?.[stx];
      if (isDrawbridgeBlocked(spawnTile, stx, sty)) return;
    }

    const ag = {} as RoadAgent;
    ag.streamIdx = si;
    ag.s = seedS;
    ag.dir = dir;
    ag.speed = respawnIn > 0 ? 0 : maxSpeed;
    ag.maxSpeed = maxSpeed;
    ag.archetype = archetype;
    ag.tintHex = tintHex;
    ag.laneSlot = st.isOneWay ? k % 2 : st.laneSlot;
    ag.isFastTrail = archetype === 'sedan' || archetype === 'taxi' || st.isHighway;
    ag.respawnIn = respawnIn;
    ag.brakeHold = 0;
    ag.signalPhase = hash01(si, k, 4242);
    ag.busWait = 0;
    ag.busIgnore = 0;
    ag.lastTurnTile = -1;
    ag.turnCount = 0;
    this.agents.push(ag);
  }

  public update(
    state: WorldState,
    mesh: TerrainMeshCache,
    dt: number,
    timeSec: number,
    nightFactor: number,
    targetX: number,
    targetZ: number,
    cullR: number,
    emitter: DynamicEmitter,
    buses?: CarOccupancy,
    deferRebuild = false
  ): void {
    this.rebuildIfNeeded(state, mesh, deferRebuild);
    this.occupancy.reset();
    const tiles = state.tiles;
    const cullR2 = cullR <= 0 ? -1 : cullR * cullR;
    const drawTrails = nightFactor > 0.15;
    const liveWx = getLiveWeatherState();
    const season = state.season ?? 'Summer';
    const rainLvl = season === 'Winter' ? 0 : liveWx.rain;
    const snowLvl = season === 'Winter' ? liveWx.snow : 0;
    const trafficCadence = trafficWeatherCadence(nightFactor, rainLvl, snowLvl, state.activeDisaster, state.dayTime);
    this.densityMult = trafficCadence.densityMult;
    const stepDt = clamp(dt, 0, 0.1);
    this.loadTimer += stepDt;
    if (this.loadTimer >= (this.pendingAdds ? LOAD_RETRY_SEC : LOAD_REFRESH_SEC)) {
      this.loadTimer = 0;
      this.refreshLoads(tiles);
    } else if (Math.abs(this.densityMult - this.appliedDensityMult) >= 0.08) {
      this.rebalance(tiles);
    }

    const agents = this.agents;
    const n = agents.length;
    const order = this.order;
    const leadIdx = this.leadIdx;
    const grpOf = this.grpOf;
    const sortKey = this.sortKey;

    // Sort cars front-to-back per (stream, direction, lane); order is nearly sorted between frames so this is ~O(n).
    for (let i = 0; i < n; i++) {
      const a = agents[i];
      const grp = (a.streamIdx * 2 + (a.dir > 0 ? 1 : 0)) * 2 + (a.laneSlot & 1);
      grpOf[i] = grp;
      sortKey[i] = grp * 2048 + (1024 - a.dir * a.s);
    }
    for (let j = 1; j < n; j++) {
      const v = order[j];
      const kv = sortKey[v];
      let m = j - 1;
      while (m >= 0 && sortKey[order[m]] > kv) {
        order[m + 1] = order[m];
        m--;
      }
      order[m + 1] = v;
    }
    // Leader of each car: the car in front of it in the same group; the group's front car follows the group's rear
    // car around the (wrapping) stream.
    for (let j = 0; j < n; ) {
      const g = grpOf[order[j]];
      let e = j + 1;
      while (e < n && grpOf[order[e]] === g) e++;
      // OD streams and U-turning 2-way surface streets never wrap head-to-tail: their front car has no leader.
      const gStream = this.streams[g >> 2];
      const noWrap =
        gStream.isOd ||
        (!gStream.spline.closed &&
          gStream.layerHint === 'surface' &&
          !gStream.isHighway &&
          !gStream.isCloverleaf &&
          !gStream.isOneWay);
      leadIdx[order[j]] = e - j >= 2 && !noWrap ? order[e - 1] : -1;
      for (let q = j + 1; q < e; q++) leadIdx[order[q]] = order[q - 1];
      j = e;
    }

    for (let oi = 0; oi < n; oi++) {
      const ai = order[oi];
      const a = agents[ai];
      const st = this.streams[a.streamIdx];
      const spl = st.spline;
      if (spl.totalLen <= 0.1) continue;

      // OD car parked off-street (removed at its destination): wait, then re-enter at the origin once it is clear.
      if (a.respawnIn > 0) {
        a.respawnIn -= stepDt;
        a.speed = 0;
        if (a.respawnIn <= 0) {
          for (let j = 0; j < n; j++) {
            const o = agents[j];
            if (o !== a && o.streamIdx === a.streamIdx && o.respawnIn <= 0 && o.s < 0.9) {
              a.respawnIn = 0.25;
              break;
            }
          }
        }
        continue;
      }

      // Advance position along spline
      spl.sampleAt(a.s, this.sampleOut);
      let wx = this.sampleOut[0];
      let wy = this.sampleOut[1];
      let wz = this.sampleOut[2];
      let dx = this.sampleOut[3] * a.dir;
      let dy = this.sampleOut[4] * a.dir;
      let dz = this.sampleOut[5] * a.dir;

      const tx = clamp(Math.floor(wx), 0, MAP_SIZE - 1);
      const ty = clamp(Math.floor(wz), 0, MAP_SIZE - 1);
      const curTile = tiles[ty]?.[tx];

      // A leaf does not lift with a car on it
      if (st.layerHint === 'surface' && curTile?.structure === 'drawbridge') noteDrawbridgeVehicle(tx, ty);

      // Check traffic signal & open drawbridge stop conditions on surface roads
      let shouldStop = false;
      if (st.layerHint === 'surface') {
        // Look slightly ahead along path for red traffic light or open drawbridge (only traffic lights skip highways)
        const lookS = a.s + a.dir * 0.42;
        if (lookS >= 0 && lookS <= spl.totalLen) {
          spl.sampleAt(lookS, this.trailSampleOut);
          const ax = clamp(Math.floor(this.trailSampleOut[0]), 0, MAP_SIZE - 1);
          const az = clamp(Math.floor(this.trailSampleOut[2]), 0, MAP_SIZE - 1);
          const aheadTile = tiles[az]?.[ax];
          if (mustStopForDrawbridge(curTile, tx, ty, aheadTile, ax, az)) {
            shouldStop = true;
          } else if (
            !st.isHighway &&
            !st.isDirt &&
            this.signalMask[az * MAP_SIZE + ax] > 0 &&
            (ax !== tx || az !== ty) &&
            // Stop line is before the FIRST junction: a car already inside a junction box (or a run of back-to-back
            // junctions) clears it instead of freezing mid-intersection.
            this.signalMask[ty * MAP_SIZE + tx] === 0
          ) {
            const isEW = Math.abs(dx) > Math.abs(dz);
            if (!isTrafficAxisGreen(timeSec, isEW, this.signalMask[az * MAP_SIZE + ax])) shouldStop = true;
          }
        }
      }

      // Car-following: cap speed by the gap to the car ahead (it has already moved this frame)
      const isEmergency =
        a.archetype === 'fire_engine' ||
        a.archetype === 'police_car' ||
        a.archetype === 'police_car_code3' ||
        a.archetype === 'medic_cart';
      let target = a.maxSpeed * (st.speedMul ?? 1) * (isEmergency ? 1 : trafficCadence.speedMult);
      let brake = 1.6;
      // Jam: cars crawl toward the worst bottleneck tile so a queue builds up behind it.
      const bnS = st.bnS ?? -1;
      if (bnS >= 0) {
        const dBn = a.dir * (bnS - a.s);
        if (dBn > 0 && dBn < BN_QUEUE_LEN) target *= BN_MIN_SPEED + (1 - BN_MIN_SPEED) * (dBn / BN_QUEUE_LEN);
      }
      const stopGap = st.congested ? FOLLOW_STOP_GAP_JAM : FOLLOW_STOP_GAP;
      if (shouldStop) target = 0;
      const li = leadIdx[ai];
      let gapAhead = Infinity;
      if (li >= 0) {
        const lead = agents[li];
        let raw = a.dir * (lead.s - a.s);
        if (raw < 0) raw += spl.totalLen;
        gapAhead = raw;
        let cap: number;
        if (raw <= FOLLOW_HARD_GAP) cap = 0;
        else if (raw < stopGap) cap = (lead.speed * (raw - FOLLOW_HARD_GAP)) / (stopGap - FOLLOW_HARD_GAP);
        else cap = Math.sqrt(lead.speed * lead.speed + 2 * FOLLOW_BRAKE * (raw - stopGap));
        if (cap < target) {
          target = cap;
          brake = 2.2;
        }
      }
      // Queue behind a bus in this lane (buses are not on the car streams, so they are found by position)
      let byBus = false;
      if (a.busIgnore > 0) {
        a.busIgnore -= stepDt;
      } else if (
        buses &&
        buses.size > 0 &&
        st.layerHint === 'surface' &&
        !st.isHighway &&
        curTile?.structure !== 'roundabout'
      ) {
        const laneOff0 =
          st.laneOffsetOverride !== undefined
            ? st.laneOffsetOverride
            : getRightHandLaneOffset(curTile, st.layerHint, a.laneSlot);
        const hl0 = Math.hypot(dx, dz) || 1;
        const lx = wx - (dz / hl0) * laneOff0;
        const lz = wz + (dx / hl0) * laneOff0;
        const dBus = buses.aheadDistance(lx, lz, dx, dz, BUS_LOOKAHEAD, 0.09);
        if (dBus < Infinity) {
          const raw = dBus + CAR_HALF_LEN;
          const v = buses.lastSpeed;
          let cap: number;
          if (raw <= FOLLOW_HARD_GAP) cap = 0;
          else if (raw < stopGap) cap = (v * (raw - FOLLOW_HARD_GAP)) / (stopGap - FOLLOW_HARD_GAP);
          else cap = Math.sqrt(v * v + 2 * FOLLOW_BRAKE * (raw - stopGap));
          if (raw < gapAhead) gapAhead = raw;
          if (cap < target) {
            target = cap;
            brake = 2.2;
            byBus = true;
          }
        }
      }
      if (byBus && a.speed < 0.05) {
        a.busWait += stepDt;
        if (a.busWait >= BUS_PATIENCE_SEC) {
          a.busWait = 0;
          a.busIgnore = BUS_IGNORE_SEC;
        }
      } else if (!byBus) {
        a.busWait = 0;
      }

      const speedBefore = a.speed;
      if (a.speed > target) a.speed = Math.max(target, a.speed - stepDt * brake);
      else a.speed = Math.min(target, a.speed + stepDt * 0.6);

      a.brakeHold = nextBrakeHold(
        a.brakeHold,
        stepDt,
        isBraking(speedBefore, a.speed, target, shouldStop || gapAhead < stopGap, stepDt)
      );

      let adv = a.speed * stepDt;
      if (gapAhead !== Infinity) {
        const room = gapAhead - FOLLOW_HARD_GAP;
        if (adv > room) adv = room > 0 ? room : 0;
      }
      // The half-ring is longer than the straight chord the car progresses along, so cars ease off inside roundabouts
      if (curTile?.structure === 'roundabout' && st.layerHint === 'surface') adv *= 0.72;
      // A car too fast to brake in time still never rolls onto a raised deck
      if (adv > 0 && st.layerHint === 'surface') {
        spl.sampleAt(clamp(a.s + a.dir * adv, 0, spl.totalLen), this.trailSampleOut);
        const ax = clamp(Math.floor(this.trailSampleOut[0]), 0, MAP_SIZE - 1);
        const az = clamp(Math.floor(this.trailSampleOut[2]), 0, MAP_SIZE - 1);
        if (mustStopForDrawbridge(curTile, tx, ty, tiles[az]?.[ax], ax, az)) {
          adv = 0;
          a.speed = 0;
        }
      }
      a.s += a.dir * adv;
      if (st.isOd && a.s >= spl.totalLen) {
        // Arrived: removed at the destination, respawns at the origin after a short pause (never wraps through the street).
        a.s = 0;
        a.speed = 0;
        a.respawnIn = 0.4 + hash01(a.streamIdx * 7 + (this.respawnCtr++ & 1023), 3, 777) * 1.2;
        continue;
      }
      if (spl.closed) {
        a.s = ((a.s % spl.totalLen) + spl.totalLen) % spl.totalLen;
      } else if (
        st.layerHint === 'surface' &&
        !st.isHighway &&
        !st.isCloverleaf &&
        !st.isOd &&
        curTile?.structure !== 'roundabout'
      ) {
        // Attempt an intersection turn onto a connected perpendicular/continuing road stream
        const tileKey = ty * MAP_SIZE + tx;
        const atEnd = (a.dir > 0 && a.s >= spl.totalLen - 0.35) || (a.dir < 0 && a.s <= 0.35);
        const nearCenter = Math.hypot(wx - (tx + 0.5), wz - (ty + 0.5)) < 0.28;
        let turned = false;
        if (tileKey !== a.lastTurnTile && (atEnd || nearCenter)) {
          const jList = this.junctionMap.get(tileKey);
          if (jList && jList.length >= 2) {
            const wantTurn = atEnd || hash01(ai * 31 + a.turnCount, tileKey, 5150) < 0.45;
            if (wantTurn) {
              const startIdx = Math.floor(hash01(ai, tileKey, 737) * jList.length);
              for (let ji = 0; ji < jList.length; ji++) {
                const cand = jList[(startIdx + ji) % jList.length];
                if (cand.streamIdx === a.streamIdx) continue;
                const tgt = this.streams[cand.streamIdx];
                if (!tgt || tgt.spline.totalLen < 1.0) continue;
                let newDir: 1 | -1;
                if (tgt.isOneWay) {
                  if (cand.s >= tgt.spline.totalLen - 0.4) continue;
                  newDir = 1;
                } else if (cand.s < 0.45) {
                  newDir = 1;
                } else if (cand.s > tgt.spline.totalLen - 0.45) {
                  newDir = -1;
                } else {
                  newDir = hash01(ai, tileKey, 919) < 0.5 ? 1 : -1;
                }
                const newLane = tgt.isOneWay ? (a.laneSlot & 1) : tgt.laneSlot;
                let blocked = false;
                for (let oi2 = 0; oi2 < agents.length; oi2++) {
                  const o = agents[oi2];
                  if (
                    o !== a &&
                    o.respawnIn <= 0 &&
                    o.streamIdx === cand.streamIdx &&
                    o.dir === newDir &&
                    (o.laneSlot & 1) === (newLane & 1) &&
                    Math.abs(o.s - cand.s) < 0.52
                  ) {
                    blocked = true;
                    break;
                  }
                }
                if (blocked) continue;
                a.streamIdx = cand.streamIdx;
                a.s = cand.s;
                a.dir = newDir;
                a.laneSlot = newLane;
                a.lastTurnTile = tileKey;
                a.turnCount++;
                a.maxSpeed = tgt.baseSpeed * (0.88 + hash01(ai, tileKey, 1337) * 0.28);
                a.speed = Math.min(a.speed, a.maxSpeed * 0.65);
                turned = true;
                break;
              }
            }
          }
        }
        if (turned) continue;

        // If hitting the dead end of a 2-way surface street without turning, smoothly U-turn into opposite lane
        if ((a.dir > 0 && a.s >= spl.totalLen) || (a.dir < 0 && a.s <= 0)) {
          if (st.isOneWay) {
            a.s = 0;
            a.lastTurnTile = -1;
          } else {
            const revDir: 1 | -1 = a.dir > 0 ? -1 : 1;
            const clampS = clamp(a.s, 0.08, Math.max(0.08, spl.totalLen - 0.08));
            let oppBlocked = false;
            for (let oi2 = 0; oi2 < agents.length; oi2++) {
              const o = agents[oi2];
              if (
                o !== a &&
                o.respawnIn <= 0 &&
                o.streamIdx === a.streamIdx &&
                o.dir === revDir &&
                (o.laneSlot & 1) === (a.laneSlot & 1) &&
                Math.abs(o.s - clampS) < 0.52
              ) {
                oppBlocked = true;
                break;
              }
            }
            if (oppBlocked) {
              a.s = clampS;
              a.speed = 0;
            } else {
              a.dir = revDir;
              a.s = clampS;
              a.speed = Math.min(a.speed, 0.12);
              a.lastTurnTile = -1;
            }
          }
        }
      } else if (a.dir > 0 && a.s >= spl.totalLen) {
        a.s = a.s - spl.totalLen;
      } else if (a.dir < 0 && a.s <= 0) {
        a.s = spl.totalLen + a.s;
      }

      // Cull outside view radius
      const ddx = wx - targetX;
      const ddz = wz - targetZ;
      if (ddx * ddx + ddz * ddz > cullR2) continue;

      // Apply right-hand drive lane offset + roundabout orbit
      let laneOff =
        st.laneOffsetOverride !== undefined
          ? st.laneOffsetOverride
          : getRightHandLaneOffset(curTile, st.layerHint, a.laneSlot);
      if (curTile?.structure === 'roundabout' && st.layerHint === 'surface') {
        // Right-hand traffic always circulates counter-clockwise (on screen), whatever the stream direction. The car
        // sweeps a half ring from the entry edge to the exit edge of the tile, easing between the approach lane and
        // the ring (radius 0.5 -> 0.3) so there is no pop on entry/exit.
        const hl = Math.hypot(dx, dz) || 1;
        const ux = dx / hl;
        const uz = dz / hl;
        const u = clamp((wx - (tx + 0.5)) * ux + (wz - (ty + 0.5)) * uz + 0.5, 0, 1);
        const e = Math.min(u, 1 - u) / 0.22;
        const w = e >= 1 ? 1 : e * e * (3 - 2 * e);
        const ang = Math.atan2(-uz, -ux) - Math.PI * (u * u * (3 - 2 * u));
        const ca = Math.cos(ang);
        const sa = Math.sin(ang);
        const r = 0.3 + 0.2 * (1 - w);
        wx = tx + 0.5 + ca * r;
        wz = ty + 0.5 + sa * r;
        // Tangent of decreasing angle = (sin, -cos); blend with the approach heading at the tile edges
        dx = ux * (1 - w) + sa * w;
        dz = uz * (1 - w) + -ca * w;
        laneOff *= 1 - w;
      }

      const hLen = Math.hypot(dx, dz) || 1;
      const rx = -dz / hLen;
      const rz = dx / hLen;
      const px = wx + rx * laneOff;
      const pz = wz + rz * laneOff;
      if (st.layerHint === 'surface' && !st.isHighway) this.occupancy.add(px, pz, dx, dz);

      // Re-sample exact height & tunnel visibility at lane-offset position
      if (!st.isCloverleaf) {
        sampleWorldHeight(mesh, tiles, px, pz, st.layerHint, this.heightScratch, !st.isHighway);
        if (this.heightScratch.hidden) continue;
        wy = this.heightScratch.y;
      }

      emitter.emitVehicle(a.archetype, px, wy, pz, dx, dy, dz, a.tintHex, 1);

      const lightSpec = VEHICLE_LIGHTS[a.archetype];
      if (lightSpec) {
        // Turn signal: compare the current heading with the heading a short way ahead along the spline.
        spl.sampleAt(a.s + a.dir * TURN_LOOKAHEAD, this.trailSampleOut);
        const turn = turnSignalSide(dx, dz, this.trailSampleOut[3] * a.dir, this.trailSampleOut[5] * a.dir);
        emitVehicleLights(emitter, a, lightSpec, px, wy, pz, dx, dy, dz, turn, timeSec, nightFactor);
      }

      // Curved golden-white/amber night light trails behind moving vehicles (nightFactor > 0.15)
      if (drawTrails && a.isFastTrail && a.speed > 0.18) {
        const trailLen = clamp(0.85 + a.speed * 0.45, 0.95, 1.85);
        const segStep = trailLen / 8;
        let validPts = 0;
        for (let k = 0; k < 9; k++) {
          let ts = a.s - a.dir * k * segStep;
          let clampedEnd = false;
          if (spl.closed) {
            ts = ((ts % spl.totalLen) + spl.totalLen) % spl.totalLen;
          } else if (ts <= 0) {
            ts = 0;
            clampedEnd = true;
          } else if (ts >= spl.totalLen) {
            ts = spl.totalLen;
            clampedEnd = true;
          }
          spl.sampleAt(ts, this.trailSampleOut);
          const tdx = this.trailSampleOut[3] * a.dir;
          const tdz = this.trailSampleOut[5] * a.dir;
          const tHLen = Math.hypot(tdx, tdz) || 1;
          const trx = -tdz / tHLen;
          const trz = tdx / tHLen;
          const tpx = this.trailSampleOut[0] + trx * laneOff;
          const tpz = this.trailSampleOut[2] + trz * laneOff;
          let tpy = this.trailSampleOut[1];
          if (!st.isCloverleaf) {
            sampleWorldHeight(mesh, tiles, tpx, tpz, st.layerHint, this.heightScratch, !st.isHighway);
            if (this.heightScratch.hidden) break;
            tpy = this.heightScratch.y;
          }
          this.trailPts[validPts * 3] = tpx;
          this.trailPts[validPts * 3 + 1] = tpy + 0.022;
          this.trailPts[validPts * 3 + 2] = tpz;
          validPts++;
          if (clampedEnd) break;
        }
        if (validPts >= 2) {
          // Warm golden-white headlight / amber light trail matching ref4_night_station.jpg
          const r = a.archetype === 'taxi' ? 2.65 : 2.35;
          const g = a.archetype === 'taxi' ? 1.92 : 1.65;
          const b = a.archetype === 'taxi' ? 0.62 : 0.72;
          emitter.emitTrailFromPoints(this.trailPts, validPts, r, g, b, st.isHighway ? 0.056 : 0.048);
        }
      }
    }
  }
}

const BRAKE_R = 3.6;
const BRAKE_G = 0.14;
const BRAKE_B = 0.1;
const BRAKE_SIZE = 0.02;
const TAIL_SIZE = 0.015;
const HEAD_SIZE = 0.018;
const SIGNAL_SIZE = 0.018;
// Night sizes: the day-sized dots are under a pixel at city zoom, so the lamps grow as they switch on.
const BRAKE_NIGHT_SIZE = 0.038;
const TAIL_NIGHT_SIZE = 0.034;
const HEAD_NIGHT_SIZE = 0.038; // [ad11] was 0.042: stays in the car-lamp size band (see LIGHT_LAMP_MAX_SIZE)
/** Headlight offset of the sedan, the length the ground pool is shaped around. */
const SEDAN_NOSE = VEHICLE_LIGHTS.sedan!.front;

/** Emit brake lights, turn-signal blinkers and night head/tail lamps for one road car (allocation-free). */
export function emitVehicleLights(
  emitter: DynamicEmitter,
  a: { brakeHold: number; signalPhase: number },
  ls: VehicleLightSpec,
  px: number,
  py: number,
  pz: number,
  dx: number,
  dy: number,
  dz: number,
  turn: -1 | 0 | 1,
  timeSec: number,
  nightFactor: number
): void {
  const hl = Math.hypot(dx, dz) || 1;
  const fx = dx / hl;
  const fz = dz / hl;
  const rx = -fz;
  const rz = fx;
  const slope = dy / hl;
  // Lamps come on at a usable brightness: at a near-zero level the unlit dots draw as dark specks on the body.
  const nl = nightLightLevel(nightFactor);
  const night = nl > 0 ? 0.4 + 0.6 * nl : 0;
  const braking = a.brakeHold > 0;
  const signalOn = turn !== 0 && blinkOn(timeSec, a.signalPhase);

  // Rear pair: bright brake lamps, or dim red tail lamps at night.
  if (braking || night > 0) {
    const k = braking ? 1 : night * 0.33;
    const size = braking
      ? BRAKE_SIZE + (BRAKE_NIGHT_SIZE - BRAKE_SIZE) * nl
      : TAIL_SIZE + (TAIL_NIGHT_SIZE - TAIL_SIZE) * nl;
    const bx = px + fx * ls.rear;
    const bz = pz + fz * ls.rear;
    const by = py + ls.y + slope * ls.rear;
    emitter.emitLight(bx + rx * ls.lx, by, bz + rz * ls.lx, BRAKE_R * k, BRAKE_G * k, BRAKE_B * k, size);
    emitter.emitLight(bx - rx * ls.lx, by, bz - rz * ls.lx, BRAKE_R * k, BRAKE_G * k, BRAKE_B * k, size);
  }
  // Headlights: two warm white dots fading in with night.
  if (night > 0) {
    const hx = px + fx * ls.front;
    const hz = pz + fz * ls.front;
    const hy = py + ls.y + slope * ls.front;
    const k = night;
    const size = HEAD_SIZE + (HEAD_NIGHT_SIZE - HEAD_SIZE) * nl;
    emitter.emitLight(hx + rx * ls.lx, hy, hz + rz * ls.lx, 3.0 * k, 2.6 * k, 1.7 * k, size);
    emitter.emitLight(hx - rx * ls.lx, hy, hz - rz * ls.lx, 3.0 * k, 2.6 * k, 1.7 * k, size);
    emitter.emitHeadlightPool?.(px, py, pz, dx, dy, dz, ls.front - SEDAN_NOSE);
  }
  // Blinking amber dots at the front and rear corner on the turning side (right normal = (-fz, fx)).
  if (signalOn) {
    const side = turn * ls.corner;
    emitter.emitLight(
      px + fx * ls.front + rx * side,
      py + ls.y + slope * ls.front,
      pz + fz * ls.front + rz * side,
      3.4,
      1.8,
      0.08,
      SIGNAL_SIZE
    );
    emitter.emitLight(
      px + fx * ls.rear + rx * side,
      py + ls.y + slope * ls.rear,
      pz + fz * ls.rear + rz * side,
      3.4,
      1.8,
      0.08,
      SIGNAL_SIZE
    );
  }
}

export { P };
