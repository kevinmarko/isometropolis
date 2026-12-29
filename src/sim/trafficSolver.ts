import {
  CardinalDir8,
  CityDistrict,
  CommuteMode,
  CommuteStats,
  CongestionPricingTier,
  Coord,
  MAP_SIZE,
  PurposeStats,
  RushHourPhase,
  SimulatedOdFlow,
  StructureType,
  Tile,
  TransitLine,
  TripPurpose,
  WorldContext,
} from '../types.ts';
import {
  distSqToFootprint,
  getEffectiveRoadStyle,
  getMultiTileSize,
  getStructureZoneCategory,
  hasSubwayStation,
  isDiagonalOverpass,
  isMultiModalHub,
  isMultiTilePrimary,
  isViaductStation,
  lotRadiusMult,
  overpassAxis,
} from './constants.ts';
import {
  beginPedestrianNet,
  computeWalkField,
  pedestrianWalkClass,
  walkFieldDistFromBuilding,
  walkFieldDistNear,
  walkFieldGreenDist,
  walkFieldWideDist,
} from './pedestrianNet.ts';
import {
  buildingBaseParkingStalls,
  computeParkingPressure01,
  computeParkingSearchMinutes,
  curbStallsForRoadTile,
  effectiveParkingFeeGold,
  garageCapacityStalls,
  recordCivParkingPressureGrid,
} from './parkingEconomy.ts';
import { isTransitPriority, roadSpec } from './roadSpec.ts';
import { computeBikeShareCoverage, isTileInBikeShareCov } from './microMobility.ts';
import { getNightModifiers, getSeasonalTourismWave } from './seasons.ts';
import { isNightlifeVenue, nightlifeTripWeight } from './nightlife.ts';
import {
  LONG_TRIP_TILES,
  PURPOSE_COUNT,
  SHORT_TRIP_TILES,
  TRIP_PURPOSES,
  TRIP_PURPOSE_DEFS,
  purposeIntensity,
} from './tripPurposes.ts';
import { AERIAL_MODE_SPECS } from './aerialTransit.ts';
import { isFerryLineOperational } from './tourism.ts';
import {
  TransitLineEconomicsResult,
  evaluateTransitLineEconomics,
  getDistrictCarUtilityDrag,
  getDistrictCordonCharge,
  getDistrictRoadImpedancePenalty,
  getDistrictTransitUtilityBoost,
  getEffectiveLineMinPerTile,
  getGarageCaptureRadius,
  getGarageParkAndRideTransfers,
  getHigherCongestionTier,
  getRushHourWindow,
  getTollSurgeMultiplier,
  getTransitCapacityLevelMult,
} from './transitEconomics.ts';

const TOTAL_TILES = MAP_SIZE * MAP_SIZE;
const TAZ_CELL = 16;
const TAZ_GRID = MAP_SIZE / TAZ_CELL; // 18 x 18 = 324

/**
 * Search nodes past TOTAL_TILES are the street (or rail-side road) passing under an expressway overpass or under an
 * elevated-highway deck: such a tile is two nodes, the highway on top and the road underneath, so the two pass
 * through without a turn.
 */
const UNDER_LAYER = TOTAL_TILES;

// Reusable typed buffers (zero GC pressure in 60 FPS ticks); search buffers cover both node layers
const DIST_BUF = new Float32Array(TOTAL_TILES * 2);
const TIME_BUF = new Float32Array(TOTAL_TILES * 2);
const PREV_BUF = new Int32Array(TOTAL_TILES * 2);
const SOLVER_STAMP_BUF = new Uint32Array(TOTAL_TILES * 2);
let solverStampCounter = 1;
const HEAP_NODE = new Int32Array(TOTAL_TILES * 2);
const HEAP_COST = new Float32Array(TOTAL_TILES * 2);
const DIR_FLOW_BUF = new Float32Array(TOTAL_TILES * 4);
const CAR_VOL_BUF = new Float32Array(TOTAL_TILES);
const HWY_VOL_BUF = new Float32Array(TOTAL_TILES);
const NOISE_BUF = new Float32Array(TOTAL_TILES);
/** Peak-hour vehicles per tile by trip purpose (TRIP_PURPOSES order); the sum is CAR_VOL_BUF + HWY_VOL_BUF. */
const PURPOSE_VOL_BUF: Float32Array[] = TRIP_PURPOSES.map(() => new Float32Array(TOTAL_TILES));
/** Volume / capacity per tile (the bottleneck test's v/c, unrounded), -1 where no road was judged; shared with the diagnosis. */
const VC_RATIO_BUF = new Float32Array(TOTAL_TILES);

class BinaryMinHeap {
  private len = 0;

  public reset(): void {
    this.len = 0;
  }

  public get size(): number {
    return this.len;
  }

  public push(node: number, cost: number): void {
    let i = this.len++;
    HEAP_NODE[i] = node;
    HEAP_COST[i] = cost;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (HEAP_COST[p] <= HEAP_COST[i]) break;
      const tn = HEAP_NODE[p];
      const tc = HEAP_COST[p];
      HEAP_NODE[p] = HEAP_NODE[i];
      HEAP_COST[p] = HEAP_COST[i];
      HEAP_NODE[i] = tn;
      HEAP_COST[i] = tc;
      i = p;
    }
  }

  public pop(): number {
    const top = HEAP_NODE[0];
    const n = --this.len;
    if (n > 0) {
      HEAP_NODE[0] = HEAP_NODE[n];
      HEAP_COST[0] = HEAP_COST[n];
      let i = 0;
      while (true) {
        const l = (i << 1) + 1;
        const r = l + 1;
        let smallest = i;
        if (l < n && HEAP_COST[l] < HEAP_COST[smallest]) smallest = l;
        if (r < n && HEAP_COST[r] < HEAP_COST[smallest]) smallest = r;
        if (smallest === i) break;
        const tn = HEAP_NODE[i];
        const tc = HEAP_COST[i];
        HEAP_NODE[i] = HEAP_NODE[smallest];
        HEAP_COST[i] = HEAP_COST[smallest];
        HEAP_NODE[smallest] = tn;
        HEAP_COST[smallest] = tc;
        i = smallest;
      }
    }
    return top;
  }
}

const SOLVER_HEAP = new BinaryMinHeap();
let activeSolverRushPhase: RushHourPhase = 'morning_rush';
const activeDistrictById = new Map<number, CityDistrict>();
const activeSurgeByCiv = new Map<number, boolean>();
const activeCongestionOrdByCiv = new Map<number, boolean>();
let activeOrdStandardPenalty = 0;

function isDriveable(t: Tile | undefined): boolean {
  if (!t) return false;
  return (
    t.structure === 'road' ||
    t.structure === 'bridge' ||
    t.structure === 'drawbridge' ||
    t.structure === 'roundabout' ||
    t.structure === 'toll_booth' ||
    t.structure === 'highway_ramp' ||
    t.structure === 'highway_interchange' ||
    t.structure === 'gate' ||
    Boolean(t.elevatedDeck?.kind === 'highway') ||
    Boolean(t.tunnelTube?.kind === 'road')
  );
}

const ONEWAY_DIR_VECS: Record<CardinalDir8, readonly [number, number]> = {
  0: [0, -1],
  1: [1, -1],
  2: [1, 0],
  3: [1, 1],
  4: [0, 1],
  5: [-1, 1],
  6: [-1, 0],
  7: [-1, -1],
};

function isPavedJunctionNeighbor(t: Tile | undefined): boolean {
  if (!t || t.isTunnel || t.tunnelTube) return false;
  return (
    (t.structure === 'road' && getEffectiveRoadStyle(t) !== 'dirt') ||
    t.structure === 'roundabout' ||
    t.structure === 'toll_booth' ||
    t.structure === 'bridge' ||
    t.structure === 'drawbridge'
  );
}

/** True when (x, y) is a paved surface road 3/4-way intersection eligible for signal timing control. */
export function isManagedIntersection(tiles: Tile[][], x: number, y: number): boolean {
  const t = tiles[y]?.[x];
  if (!t || (t.structure !== 'road' && t.structure !== 'toll_booth')) return false;
  const rs = getEffectiveRoadStyle(t);
  if (rs === 'dirt' || rs === 'highway' || rs === 'highway_elevated') return false;
  if (t.isTunnel || t.tunnelTube || t.elevatedDeck) return false;
  let deg = 0;
  if (isPavedJunctionNeighbor(tiles[y - 1]?.[x])) deg++;
  if (isPavedJunctionNeighbor(tiles[y + 1]?.[x])) deg++;
  if (isPavedJunctionNeighbor(tiles[y]?.[x - 1])) deg++;
  if (isPavedJunctionNeighbor(tiles[y]?.[x + 1])) deg++;
  return deg >= 3;
}

function effectiveDistrictCordonTier(
  dist: CityDistrict | undefined
): CongestionPricingTier {
  if (!dist) return 'off';
  let tier: CongestionPricingTier = dist.congestionTier ?? 'off';
  if (dist.policies.pedestrianCore && dist.policies.cleanAirZone) {
    tier = getHigherCongestionTier(tier, 'peak_surge');
  } else if (dist.policies.cleanAirZone) {
    tier = getHigherCongestionTier(tier, 'standard');
  }
  return tier;
}

function tilePricingImpedance(t: Tile, fromDistrictId: number | null): number {
  let feePenalty = 0;
  if (t.structure === 'toll_booth') {
    const surgeOn = t.ownerCivId !== null ? (activeSurgeByCiv.get(t.ownerCivId) ?? false) : false;
    const surgeMult = getTollSurgeMultiplier(surgeOn, activeSolverRushPhase);
    feePenalty += (t.tollFee ?? 2) * surgeMult * 2.2;
  }
  if (t.districtId != null) {
    const dist = activeDistrictById.get(t.districtId);
    let tier = effectiveDistrictCordonTier(dist);
    if (dist?.policies.pedestrianCore && fromDistrictId !== t.districtId) {
      tier = getHigherCongestionTier(tier, 'standard');
    }
    if (t.ownerCivId !== null && activeCongestionOrdByCiv.get(t.ownerCivId)) {
      tier = getHigherCongestionTier(tier, 'standard');
    }
    if (tier !== 'off') {
      feePenalty += getDistrictRoadImpedancePenalty(tier, activeSolverRushPhase, fromDistrictId !== t.districtId);
    }
    if (
      dist?.policies.pedestrianCore &&
      t.structure === 'road' &&
      getEffectiveRoadStyle(t) !== 'highway' &&
      getEffectiveRoadStyle(t) !== 'highway_elevated' &&
      (t.level ?? 1) < 3
    ) {
      // High car impedance pushes through-traffic around pedestrian cores without breaking local roadConnected anchors.
      feePenalty += 220;
    }
  } else if (t.ownerCivId !== null && activeCongestionOrdByCiv.get(t.ownerCivId)) {
    feePenalty += activeOrdStandardPenalty;
  }
  return feePenalty;
}

function emptyModeSplit(): Record<CommuteMode, number> {
  return {
    walk: 0,
    bike: 0,
    car: 0,
    highway: 0,
    park_and_ride: 0,
    bus: 0,
    tram: 0,
    subway: 0,
    rail: 0,
    hsr: 0,
    gondola: 0,
    ferry: 0,
    water_taxi: 0,
  };
}

/** Combined percentage share of mass-transit modes (bus, tram, subway, rail, bullet rail HSR, gondola, ferry, park & ride). */
export function massTransitModeSharePct(
  ms: Partial<Record<CommuteMode, number>> | undefined | null
): number {
  if (!ms) return 0;
  return (
    (ms.bus ?? 0) +
    (ms.tram ?? 0) +
    (ms.subway ?? 0) +
    (ms.rail ?? 0) +
    (ms.hsr ?? 0) +
    (ms.gondola ?? 0) +
    (ms.ferry ?? 0) +
    (ms.park_and_ride ?? 0)
  );
}

const SHORTEST_DIRS: ReadonlyArray<readonly [number, number]> = [
  [0, -1],
  [1, 0],
  [0, 1],
  [-1, 0],
  [1, -1],
  [1, 1],
  [-1, 1],
  [-1, -1],
];

function nextSolverStamp(): number {
  solverStampCounter++;
  if (solverStampCounter >= 0xfffffffe) {
    SOLVER_STAMP_BUF.fill(0);
    solverStampCounter = 1;
  }
  return solverStampCounter;
}

/*
 * Road attributes the route search reads for every edge it relaxes, read from the tile once per
 * `runMultiModalTrafficSolver` call (or `findCarRoute`) instead. The solver never changes them while it runs (it only
 * writes traffic outputs).
 *
 * Search nodes: every driveable tile is one node; a tile that carries two independent roads is two nodes (the second
 * at `idx + UNDER_LAYER`): an expressway overpass (highway on top, cross street underneath) and an elevated-highway
 * deck laid over a ground road (deck on top, street underneath). Each node has a level: ground (0), deck lane (1) or
 * connector (2: on-ramp or interchange cell). Ground and deck only meet through a connector.
 */
const RC_STAMP_BUF = new Uint32Array(TOTAL_TILES);
let roadCacheStamp = 0;
const RC_FLAGS_BUF = new Uint16Array(TOTAL_TILES);
/** Per search node (top layer at idx, under layer at idx + UNDER_LAYER). */
const RC_SPEED_BUF = new Float64Array(TOTAL_TILES * 2);
const RC_CAP_BUF = new Float64Array(TOTAL_TILES * 2);
/** One-way direction 0..7 per search node, -1 = two-way. */
const RC_ONEWAY_BUF = new Int8Array(TOTAL_TILES * 2);
/** On-ramp climb direction 0..7 (towards the deck), -1 = none / unknown (any side). */
const RC_RAMPDIR_BUF = new Int8Array(TOTAL_TILES);
const RC_ELEV_BUF = new Float64Array(TOTAL_TILES);
/**
 * Memo of the BPR congestion factor per search node, for the volume it was computed at. Volumes only change on the
 * nodes of an assigned path, between searches, so most relaxations reuse it instead of another Math.pow.
 */
const RC_BPR_VOL_BUF = new Float64Array(TOTAL_TILES * 2);
const RC_BPR_BUF = new Float64Array(TOTAL_TILES * 2);
const RC_DRIVEABLE = 1;
/** Elevated-highway deck lane (not a ramp or interchange). */
const RC_DECK_LANE = 2;
/** highway_ramp or highway_interchange (or an `isRamp` deck): where ground and deck traffic may swap. */
const RC_CONNECTOR = 4;
const RC_PRICED = 8; // toll booth or in a district: tilePricingImpedance may be non-zero
const RC_OVERPASS_NS = 16; // expressway overpass carrying the highway north-south (cross road east-west)
const RC_OVERPASS_EW = 32;
const RC_OVERPASS_DIAG = 64; // diagonal expressway overpass: highway on its diagonal arms, cross road orthogonal underneath
const RC_OVERPASS = RC_OVERPASS_NS | RC_OVERPASS_EW | RC_OVERPASS_DIAG;
/** Deck lane laid over a driveable ground road: the deck is the top node, the street the under node. */
const RC_DECK_OVER_ROAD = 128;
/** Top node is part of the motorway network (surface expressway, deck, ramp, interchange). */
const RC_MOTORWAY = 256;

/** BPR congestion factor `1 + 0.18 (v/c)^3.2`, clamped: even a jammed road moves at a quarter of free flow. */
const BPR_MAX_FACTOR = 4;
/** v/c an event surge of 100 adds on a road tile (crowds leaving a stadium or opera house jam the streets). */
const EVENT_SURGE_VC = 1.6;
/**
 * Daily commute trips -> peak-hour vehicles on a link (trips x car share x this). The BPR curve and the bottleneck
 * report work in vehicles per tile, the unit roadSpec capacities are in.
 */
const PEAK_VEHICLES_PER_TRIP = 0.12;
/** Game minutes per tile of free-flow driving at relative speed 1 (a street). */
const DRIVE_MIN_PER_TILE = 0.85;
/**
 * Walking pace: a car on a plain street (0.85 min/tile) is ~2.4x quicker, on an avenue ~3.4x, so "the fastest way"
 * walks only short trips. The walk to a transit stop uses the same pace; nobody walks for more than half an hour.
 */
const WALK_MIN_PER_TILE = 2.0;
const MAX_WALK_MIN = 30;
/** Fastest relative speed any road can have (Lv.4 highway 2.2 x 1.12 x roundabout 1.15); keeps the A* heuristic admissible. */
const MAX_ROAD_SPEED = 2.2 * 1.15 * 1.12;
/** Fastest relative speed off the motorway network (Lv.4 avenue 1.45 x 1.12 x roundabout 1.15). */
const MAX_SURFACE_SPEED = 1.45 * 1.15 * 1.12;
let activeMaxSpeed = MAX_ROAD_SPEED;

function beginRoadCache(): void {
  roadCacheStamp++;
  if (roadCacheStamp >= 0xfffffffe) {
    RC_STAMP_BUF.fill(0);
    roadCacheStamp = 1;
  }
}

/** Ground structures that carry a road at street level (the part of a deck tile cars can drive underneath). */
function isGroundRoad(t: Tile): boolean {
  return (
    t.structure === 'road' ||
    t.structure === 'bridge' ||
    t.structure === 'drawbridge' ||
    t.structure === 'roundabout' ||
    t.structure === 'toll_booth' ||
    t.structure === 'gate' ||
    Boolean(t.tunnelTube?.kind === 'road')
  );
}

function isConnectorTile(t: Tile): boolean {
  return (
    t.structure === 'highway_ramp' ||
    t.structure === 'highway_interchange' ||
    Boolean(t.elevatedDeck?.kind === 'highway' && t.elevatedDeck.isRamp)
  );
}

function validDir(d: unknown): number {
  return typeof d === 'number' && Number.isInteger(d) && d >= 0 && d <= 7 ? d : -1;
}

function fillRoadCache(idx: number, t: Tile): void {
  RC_STAMP_BUF[idx] = roadCacheStamp;
  const deckHwy = t.elevatedDeck?.kind === 'highway';
  const connector = isConnectorTile(t);
  const deckLane = deckHwy && !connector;
  let flags = 0;
  if (isDriveable(t)) flags |= RC_DRIVEABLE;
  if (deckLane) flags |= RC_DECK_LANE;
  if (connector) flags |= RC_CONNECTOR;
  if (deckLane && isGroundRoad(t)) flags |= RC_DECK_OVER_ROAD;
  if (
    t.structure === 'toll_booth' ||
    t.districtId != null ||
    (t.ownerCivId !== null && activeCongestionOrdByCiv.get(t.ownerCivId))
  ) {
    flags |= RC_PRICED;
  }
  const ovp = deckHwy ? null : overpassAxis(t);
  if (ovp) flags |= ovp === 'NS' ? RC_OVERPASS_NS : RC_OVERPASS_EW;
  if (!ovp && !deckHwy && isDiagonalOverpass(t)) flags |= RC_OVERPASS_DIAG;
  const spec = roadSpec(t);
  if (spec.motorway) flags |= RC_MOTORWAY;
  RC_FLAGS_BUF[idx] = flags;
  RC_ELEV_BUF[idx] = t.elevation;
  let carSpeed = spec.speed;
  let carCap = spec.capacity;
  const rs = getEffectiveRoadStyle(t);
  if (t.hasBusLane && !spec.motorway && rs !== 'bus_lane' && rs !== 'bus_tram') {
    carCap *= spec.lanesPerDir >= 2 ? 0.9 : 0.82;
  }
  if (t.intersectionControl === 'transit_priority') {
    carCap *= 0.92;
  } else if (t.intersectionControl === 'all_way_stop') {
    carSpeed *= 0.78;
  }
  RC_SPEED_BUF[idx] = carSpeed;
  RC_CAP_BUF[idx] = carCap;
  const ground1Way = getEffectiveRoadStyle(t) === 'one_way' ? validDir(t.roadDir) : -1;
  // Deck lanes are one-way along the deck's roadDir; ramps and interchange cells carry traffic both ways (an
  // interchange's roadDir is only its flyover axis).
  RC_ONEWAY_BUF[idx] = deckLane ? validDir(t.elevatedDeck!.roadDir) : connector ? -1 : ground1Way;
  RC_RAMPDIR_BUF[idx] =
    connector && t.structure !== 'highway_interchange' ? validDir(t.elevatedDeck?.rampConnectDir) : -1;
  const uIdx = idx + UNDER_LAYER;
  if ((flags & RC_DECK_OVER_ROAD) !== 0) {
    const g = roadSpec({
      structure: t.structure,
      roadStyle: t.roadStyle,
      level: t.level,
      roadCondition: t.roadCondition,
      noStreetParking: t.noStreetParking,
    });
    RC_SPEED_BUF[uIdx] = g.speed;
    RC_CAP_BUF[uIdx] = g.capacity;
    RC_ONEWAY_BUF[uIdx] = ground1Way;
  } else if ((flags & RC_OVERPASS) !== 0) {
    // The cross road under an expressway overpass: a plain street
    const g = roadSpec({ structure: 'road', roadStyle: 'street', level: 1, roadCondition: t.roadCondition });
    RC_SPEED_BUF[uIdx] = g.speed;
    RC_CAP_BUF[uIdx] = g.capacity;
    RC_ONEWAY_BUF[uIdx] = -1;
  }
  RC_BPR_VOL_BUF[idx] = NaN; // no memoized BPR factor for this solver run yet
  RC_BPR_VOL_BUF[uIdx] = NaN;
}

/** 0 ground, 1 deck lane, 2 connector. */
function nodeLevel(node: number): number {
  if (node >= UNDER_LAYER) return 0;
  const f = RC_FLAGS_BUF[node];
  return (f & RC_DECK_LANE) !== 0 ? 1 : (f & RC_CONNECTOR) !== 0 ? 2 : 0;
}

/** The node a trip starting or ending on this tile uses: the street under a deck, else the tile itself. */
function groundNodeOf(idx: number): number {
  return (RC_FLAGS_BUF[idx] & RC_DECK_OVER_ROAD) !== 0 ? idx + UNDER_LAYER : idx;
}

const CLOSED_BUF = new Uint32Array(TOTAL_TILES * 2);
const GOAL_STAMP_BUF = new Uint32Array(TOTAL_TILES);
const GOAL_SLOT_BUF = new Int32Array(TOTAL_TILES);

interface RouteResult {
  path: Coord[];
  /** Search node per path entry (>= UNDER_LAYER for the lower road of a two-road tile). */
  nodes: number[];
  usedHighway: boolean;
  totalCost: number;
  travelTimeCost: number;
  highestCordonTier: CongestionPricingTier;
  /** travelTimeCost when the route was searched (reused routes carry it on, so the reuse slack never compounds). */
  searchedTime?: number;
}

/** Search-expansion budget for goals up to `maxDist` tiles away (Euclidean). */
function searchBudget(maxDist: number): number {
  return Math.min(TOTAL_TILES * 2, Math.max(4000, Math.ceil(40 * maxDist)));
}

/**
 * A* from `startNodes` to every goal tile at once (heuristic: octile distance to the nearest goal over the fastest
 * road speed, so it stays admissible and consistent). Stale heap entries are skipped without counting toward
 * `maxExpand`. Returns, per goal, the settled (or at least reached) node, or -1 when the search never reached it.
 * Only called after `beginRoadCache`.
 */
function searchRoutes(
  tiles: Tile[][],
  startNodes: readonly number[],
  goalTiles: readonly number[],
  maxExpand: number,
  allowOneWayReverse = false
): number[] {
  const stamp = nextSolverStamp();
  const nGoals = goalTiles.length;
  const found: number[] = new Array(nGoals).fill(-1);
  if (nGoals === 0) return found;
  const gx: number[] = new Array(nGoals);
  const gy: number[] = new Array(nGoals);
  // Unique goal tiles (two destinations may share an anchor)
  let uniqueGoals = 0;
  for (let k = 0; k < nGoals; k++) {
    const g = goalTiles[k];
    gx[k] = g % MAP_SIZE;
    gy[k] = (g / MAP_SIZE) | 0;
    if (GOAL_STAMP_BUF[g] !== stamp) {
      GOAL_STAMP_BUF[g] = stamp;
      GOAL_SLOT_BUF[g] = -1;
      uniqueGoals++;
    }
  }
  const invSpeed = 1 / activeMaxSpeed;
  const heur = (tileIdx: number): number => {
    const x = tileIdx % MAP_SIZE;
    const y = (tileIdx / MAP_SIZE) | 0;
    let best = Infinity;
    for (let k = 0; k < nGoals; k++) {
      const ax = Math.abs(x - gx[k]);
      const ay = Math.abs(y - gy[k]);
      const oct = ax > ay ? ax + 0.414 * ay : ay + 0.414 * ax;
      if (oct < best) best = oct;
    }
    return best * invSpeed;
  };

  SOLVER_HEAP.reset();
  for (const sNode of startNodes) {
    SOLVER_STAMP_BUF[sNode] = stamp;
    DIST_BUF[sNode] = 0;
    TIME_BUF[sNode] = 0;
    PREV_BUF[sNode] = -1;
    const sTile = sNode >= UNDER_LAYER ? sNode - UNDER_LAYER : sNode;
    SOLVER_HEAP.push(sNode, heur(sTile));
  }

  let expanded = 0;
  let settledGoals = 0;
  const rcStamp = roadCacheStamp;
  while (SOLVER_HEAP.size > 0) {
    const cur = SOLVER_HEAP.pop();
    if (CLOSED_BUF[cur] === stamp) continue; // stale duplicate entry
    CLOSED_BUF[cur] = stamp;
    const under = cur >= UNDER_LAYER;
    const cTile = under ? cur - UNDER_LAYER : cur;
    // A goal under an elevated deck is reached on the street, never on the deck lane above it (no exit without a ramp)
    if (
      GOAL_STAMP_BUF[cTile] === stamp &&
      GOAL_SLOT_BUF[cTile] === -1 &&
      (under || (RC_FLAGS_BUF[cTile] & RC_DECK_OVER_ROAD) === 0)
    ) {
      GOAL_SLOT_BUF[cTile] = cur;
      settledGoals++;
      if (settledGoals >= uniqueGoals) break;
    }
    if (expanded >= maxExpand) break;
    expanded++;
    const curDist = DIST_BUF[cur];
    const curTime = TIME_BUF[cur];
    const cx = cTile % MAP_SIZE;
    const cy = (cTile / MAP_SIZE) | 0;
    const ct = tiles[cy][cx];
    const ctDistId = ct.districtId ?? null;
    if (RC_STAMP_BUF[cTile] !== rcStamp) fillRoadCache(cTile, ct);
    const ctFlags = RC_FLAGS_BUF[cTile];
    const ctElev = RC_ELEV_BUF[cTile];
    const curLevel = nodeLevel(cur);
    const curOneWay = RC_ONEWAY_BUF[cur];
    const curRampDir = curLevel === 2 ? RC_RAMPDIR_BUF[cTile] : -1;
    const isStart = PREV_BUF[cur] === -1;

    const ctDiag = ct.diagEdges ?? 0;
    const dirLim = ctDiag === 0 ? 4 : 8;
    for (let i = 0; i < dirLim; i++) {
      const dx = SHORTEST_DIRS[i][0];
      const dy = SHORTEST_DIRS[i][1];
      if (i >= 4) {
        // Diagonal step only if diagEdges matches
        const diagBit = dx === 1 && dy === -1 ? 1 : dx === 1 && dy === 1 ? 2 : dx === -1 && dy === 1 ? 4 : 8;
        if ((ctDiag & diagBit) === 0) continue;
      }
      // On an overpass the top node leaves only along the highway, the node underneath only along the cross road
      if ((ctFlags & RC_OVERPASS) !== 0 && !isStart) {
        if ((ctFlags & RC_OVERPASS_DIAG) !== 0) {
          if ((dx !== 0 && dy !== 0) === under) continue;
        } else {
          if (dx !== 0 && dy !== 0) continue;
          if ((dx === 0) === ((ctFlags & RC_OVERPASS_NS) !== 0) === under) continue;
        }
      }
      const nx = cx + dx;
      const ny = cy + dy;
      if (nx < 0 || ny < 0 || nx >= MAP_SIZE || ny >= MAP_SIZE) continue;
      const nIdx = ny * MAP_SIZE + nx;
      if (RC_STAMP_BUF[nIdx] !== rcStamp) fillRoadCache(nIdx, tiles[ny][nx]);
      const ntFlags = RC_FLAGS_BUF[nIdx];
      if ((ntFlags & RC_DRIVEABLE) === 0) continue;

      // Which node of the neighbour this step reaches, and whether ground / deck may meet here
      let nNode = nIdx;
      let nLevel = 0;
      if ((ntFlags & RC_OVERPASS) !== 0) {
        if (curLevel === 1) continue;
        if ((ntFlags & RC_OVERPASS_DIAG) !== 0) {
          if (dx === 0 || dy === 0) nNode = nIdx + UNDER_LAYER;
        } else {
          if (dx !== 0 && dy !== 0) continue;
          if ((dx === 0) !== ((ntFlags & RC_OVERPASS_NS) !== 0)) nNode = nIdx + UNDER_LAYER;
        }
      } else if ((ntFlags & RC_DECK_LANE) !== 0) {
        // A deck lane is entered only from another deck lane or from a connector (a ramp only along its climb)
        const rampMiss =
          curLevel === 2 &&
          curRampDir >= 0 &&
          !(dx === ONEWAY_DIR_VECS[curRampDir as CardinalDir8][0] && dy === ONEWAY_DIR_VECS[curRampDir as CardinalDir8][1]);
        if (curLevel === 0 || rampMiss) {
          if ((ntFlags & RC_DECK_OVER_ROAD) === 0) continue;
          nNode = nIdx + UNDER_LAYER; // the street under the deck
        } else {
          nLevel = 1;
        }
      } else if ((ntFlags & RC_CONNECTOR) !== 0) {
        nLevel = 2;
        if (curLevel === 1) {
          // Off a deck onto a ramp only at the ramp's high end
          const nr = RC_RAMPDIR_BUF[nIdx];
          if (nr >= 0) {
            const v = ONEWAY_DIR_VECS[nr as CardinalDir8];
            if (!(dx === -v[0] && dy === -v[1])) continue;
          }
        }
      } else if (curLevel === 1) {
        continue; // no stepping off a deck onto the ground except through a ramp or interchange
      }

      const nOneWay = RC_ONEWAY_BUF[nNode];
      if (!allowOneWayReverse) {
        // Neither leave a one-way against its direction nor enter one against it
        if (curOneWay >= 0) {
          const v = ONEWAY_DIR_VECS[curOneWay as CardinalDir8];
          if (dx === -v[0] && dy === -v[1]) continue;
        }
        if (nOneWay >= 0) {
          const v = ONEWAY_DIR_VECS[nOneWay as CardinalDir8];
          if (dx === -v[0] && dy === -v[1]) continue;
        }
      }
      if (curLevel === 1 && nLevel === 1 && curOneWay >= 0 && nOneWay >= 0) {
        // Parallel deck lanes: no hop across the median (a free mid-span U-turn) and no sideways lane jump
        if (((curOneWay + 4) & 7) === nOneWay) continue;
        if (curOneWay === nOneWay) {
          const v = ONEWAY_DIR_VECS[curOneWay as CardinalDir8];
          if (dx * v[0] + dy * v[1] === 0) continue;
        }
      }

      const vol = nLevel >= 1 ? HWY_VOL_BUF[nIdx] : CAR_VOL_BUF[nIdx];
      const slopePenalty = Math.abs(RC_ELEV_BUF[nIdx] - ctElev) * 0.35;
      // BPR link cost from the cached speed / capacity
      const stepDist = dx !== 0 && dy !== 0 ? 1.414 : 1.0;
      let bpr = 1;
      if (vol > 0) {
        if (RC_BPR_VOL_BUF[nNode] === vol) {
          bpr = RC_BPR_BUF[nNode];
        } else {
          bpr = Math.min(BPR_MAX_FACTOR, 1 + 0.18 * Math.pow(vol / Math.max(1, RC_CAP_BUF[nNode]), 3.2));
          RC_BPR_VOL_BUF[nNode] = vol;
          RC_BPR_BUF[nNode] = bpr;
        }
      }
      let stepPhysical = (stepDist / RC_SPEED_BUF[nNode]) * bpr + slopePenalty;
      const ic = tiles[ny][nx].intersectionControl;
      if (ic === 'ns_priority') {
        stepPhysical *= dy !== 0 ? 0.82 : 1.22;
      } else if (ic === 'ew_priority') {
        stepPhysical *= dx !== 0 ? 0.82 : 1.22;
      } else if (ic === 'all_way_stop') {
        stepPhysical += 0.35;
      }
      const stepPricing = (ntFlags & RC_PRICED) !== 0 ? tilePricingImpedance(tiles[ny][nx], ctDistId) : 0;
      const nextCost = curDist + stepPhysical + stepPricing;
      if (CLOSED_BUF[nNode] === stamp) continue;
      const prevDist = SOLVER_STAMP_BUF[nNode] === stamp ? DIST_BUF[nNode] : 1e9;
      if (nextCost < prevDist) {
        SOLVER_STAMP_BUF[nNode] = stamp;
        DIST_BUF[nNode] = nextCost;
        TIME_BUF[nNode] = curTime + stepPhysical;
        PREV_BUF[nNode] = cur;
        SOLVER_HEAP.push(nNode, nextCost + heur(nIdx));
      }
    }
  }

  for (let k = 0; k < nGoals; k++) {
    const g = goalTiles[k];
    const slot = GOAL_SLOT_BUF[g];
    if (slot >= 0) {
      found[k] = slot;
      continue;
    }
    // Budget ran out before the goal settled: take the best path found so far, if any
    const gUnder = g + UNDER_LAYER;
    const dTop = SOLVER_STAMP_BUF[g] === stamp && (RC_FLAGS_BUF[g] & RC_DECK_OVER_ROAD) === 0 ? DIST_BUF[g] : 1e9;
    const dUnder = SOLVER_STAMP_BUF[gUnder] === stamp ? DIST_BUF[gUnder] : 1e9;
    if (Math.min(dTop, dUnder) < 1e8) found[k] = dUnder < dTop ? gUnder : g;
  }
  return found;
}

/** Walk PREV_BUF back from a node `searchRoutes` returned (before the next search overwrites the buffers). */
function buildRoute(tiles: Tile[][], endNode: number): RouteResult {
  const path: Coord[] = [];
  const nodes: number[] = [];
  let usedHighway = false;
  let highestCordonTier: CongestionPricingTier = 'off';
  let cur = endNode;
  let guard = 0;
  while (cur !== -1 && guard < TOTAL_TILES * 2) {
    const pTile = cur >= UNDER_LAYER ? cur - UNDER_LAYER : cur;
    const px = pTile % MAP_SIZE;
    const py = (pTile / MAP_SIZE) | 0;
    const pt = tiles[py][px];
    path.push({ x: px, y: py });
    nodes.push(cur);
    if (cur < UNDER_LAYER && (RC_FLAGS_BUF[pTile] & RC_MOTORWAY) !== 0) usedHighway = true;
    if (pt.districtId != null) {
      const dt = activeDistrictById.get(pt.districtId)?.congestionTier;
      if (dt && dt !== 'off') {
        highestCordonTier = getHigherCongestionTier(highestCordonTier, dt);
      }
    }
    cur = PREV_BUF[cur];
    guard++;
  }
  path.reverse();
  nodes.reverse();
  return {
    path,
    nodes,
    usedHighway,
    totalCost: DIST_BUF[endNode],
    travelTimeCost: TIME_BUF[endNode],
    highestCordonTier,
  };
}

/**
 * A route's travel time at the current road volumes (the same link cost searchRoutes uses, without pricing). Valid only
 * within the solver run that built the route (the road cache along it is still filled).
 */
function routeTimeNow(route: RouteResult): number {
  const nodes = route.nodes;
  let t = 0;
  for (let p = 1; p < nodes.length; p++) {
    const node = nodes[p];
    const idx = node >= UNDER_LAYER ? node - UNDER_LAYER : node;
    const prev = nodes[p - 1];
    const pIdx = prev >= UNDER_LAYER ? prev - UNDER_LAYER : prev;
    const dx = (idx % MAP_SIZE) - (pIdx % MAP_SIZE);
    const dy = ((idx / MAP_SIZE) | 0) - ((pIdx / MAP_SIZE) | 0);
    const stepDist = dx !== 0 && dy !== 0 ? 1.414 : 1.0;
    const vol = nodeLevel(node) >= 1 ? HWY_VOL_BUF[idx] : CAR_VOL_BUF[idx];
    const bpr = vol > 0 ? Math.min(BPR_MAX_FACTOR, 1 + 0.18 * Math.pow(vol / Math.max(1, RC_CAP_BUF[node]), 3.2)) : 1;
    t += (stepDist / RC_SPEED_BUF[node]) * bpr + Math.abs(RC_ELEV_BUF[idx] - RC_ELEV_BUF[pIdx]) * 0.35;
  }
  return t;
}

/**
 * Congestion only ever makes links slower, so routes whose own time rose by at most this factor since they were
 * searched are still within it of the fastest: the next demand slice reuses them instead of searching again.
 */
const ROUTE_REUSE_SLACK = 1.02;

/** Start node for a trip from this tile: the street under a deck lane, else the tile itself. */
function startNodesOf(idx: number): number[] {
  const f = RC_FLAGS_BUF[idx];
  // A trip under a deck starts on the street; it reaches the deck only through a ramp like everyone else
  return (f & RC_DECK_OVER_ROAD) !== 0 ? [idx + UNDER_LAYER] : [idx];
}

/**
 * One uncongested car route search outside a solver run (tests, tools): it starts its own road-attribute cache, so
 * no solver volumes apply. `travelMin` is free-flow driving minutes; `usedHighway` is true when it uses the motorway.
 */
export function findCarRouteInfo(
  tiles: Tile[][],
  start: Coord,
  goal: Coord
): { path: Coord[]; travelMin: number; usedHighway: boolean } | null {
  beginRoadCache();
  CAR_VOL_BUF.fill(0);
  HWY_VOL_BUF.fill(0);
  activeMaxSpeed = MAX_ROAD_SPEED;
  const sIdx = start.y * MAP_SIZE + start.x;
  const gIdx = goal.y * MAP_SIZE + goal.x;
  fillRoadCache(sIdx, tiles[start.y][start.x]);
  const budget = Math.max(8000, searchBudget(Math.hypot(goal.x - start.x, goal.y - start.y)));
  const end = searchRoutes(tiles, startNodesOf(sIdx), [gIdx], budget)[0];
  if (end < 0) return null;
  const r = buildRoute(tiles, end);
  return { path: r.path, travelMin: r.travelTimeCost * DRIVE_MIN_PER_TILE, usedHighway: r.usedHighway };
}

/** One car route search outside a solver run (tests, tools). */
export function findCarRoute(tiles: Tile[][], start: Coord, goal: Coord): Coord[] | null {
  return findCarRouteInfo(tiles, start, goal)?.path ?? null;
}

function pushFlow(map: Map<string, SimulatedOdFlow[]>, flow: SimulatedOdFlow): void {
  const key = `${flow.origin.x},${flow.origin.y}`;
  const arr = map.get(key);
  if (arr) arr.push(flow);
  else map.set(key, [flow]);
}

/** Road tiles a zone's trips may start or end on: street-level roads, not expressways (no driveways there). */
function isAnchorRoad(t: Tile): boolean {
  return isGroundRoad(t) && t.roadStyle !== 'highway' && t.roadStyle !== 'highway_elevated';
}

const DRV_STAMP_BUF = new Uint32Array(TOTAL_TILES);
let drvStampCounter = 0;
function nextDrvStamp(): number {
  drvStampCounter++;
  if (drvStampCounter >= 0xfffffffe) {
    DRV_STAMP_BUF.fill(0);
    COMP_STAMP_BUF.fill(0);
    drvStampCounter = 1;
  }
  return drvStampCounter;
}
const COMP_BUF = new Int32Array(TOTAL_TILES);
const COMP_STAMP_BUF = new Uint32Array(TOTAL_TILES);
const COMP_QUEUE = new Int32Array(TOTAL_TILES);

/**
 * Label connected road networks (4-neighbour, plus diagonal edges a tile declares), ignoring direction and level.
 * Two tiles on different labels can never be joined by a drive, so the solver skips the search for them. Returns the
 * stamp the labels in COMP_BUF are valid for (the driveable-set stamp).
 */
function labelRoadComponents(tiles: Tile[][], driveable: readonly Tile[], drvStamp: number): number {
  let comp = 0;
  for (let i = 0; i < driveable.length; i++) {
    const seed = driveable[i].y * MAP_SIZE + driveable[i].x;
    if (COMP_STAMP_BUF[seed] === drvStamp) continue;
    COMP_STAMP_BUF[seed] = drvStamp;
    COMP_BUF[seed] = comp;
    let head = 0;
    let tail = 0;
    COMP_QUEUE[tail++] = seed;
    while (head < tail) {
      const cur = COMP_QUEUE[head++];
      const cx = cur % MAP_SIZE;
      const cy = (cur / MAP_SIZE) | 0;
      const diag = tiles[cy][cx].diagEdges ?? 0;
      const lim = diag === 0 ? 4 : 8;
      for (let k = 0; k < lim; k++) {
        const dx = SHORTEST_DIRS[k][0];
        const dy = SHORTEST_DIRS[k][1];
        if (k >= 4) {
          const bit = dx === 1 && dy === -1 ? 1 : dx === 1 && dy === 1 ? 2 : dx === -1 && dy === 1 ? 4 : 8;
          if ((diag & bit) === 0) continue;
        }
        const nx = cx + dx;
        const ny = cy + dy;
        if (nx < 0 || ny < 0 || nx >= MAP_SIZE || ny >= MAP_SIZE) continue;
        const ni = ny * MAP_SIZE + nx;
        if (DRV_STAMP_BUF[ni] !== drvStamp || COMP_STAMP_BUF[ni] === drvStamp) continue;
        COMP_STAMP_BUF[ni] = drvStamp;
        COMP_BUF[ni] = comp;
        COMP_QUEUE[tail++] = ni;
      }
    }
    comp++;
  }
  return drvStamp;
}

/*
 * Phase 2 mode choice: generalized cost in minutes per mode, then a logit with LOGIT_THETA per minute.
 * People take the fastest way: every cost below is real minutes (policy levers aside), and the logit is sharp.
 *   walk    = walk minutes along the pedestrian graph (2 minutes per tile, up to 30 minutes)
 *   bike    = 2 + 1.4 x distance (x0.8 on bike_green lanes), up to 25 tiles
 *   car     = drive + 2 parking + 1.5 searching + up to 10 more parking in a dense job zone (+ tolls / cordon as
 *             minutes); 'highway' when the route uses the motorway
 *   transit = walk to and from the stop + half the headway (capped) + in-vehicle + 2 per transfer, plus the extra
 *             headways spent waiting for a vehicle with room once a line is full (fed back between demand slices);
 *             metro and rail are perceived 6 minutes quicker (reliable, no traffic, no parking)
 * Trips of up to 10 walking tiles are walked, biked or taken by metro / rail (the fastest of those) by ~95% of
 * commuters regardless of the car's or bus's speed, and
 * the 20% of commuters with no car pick the fastest of walking, biking and transit.
 * Demand is assigned in three slices, each routed around the congestion and crowding of the slices before it.
 * Policy levers (cordon, tolls, fares, schedules, transfer hubs, crowding) enter as minute penalties or credits.
 */
const MODE_KEYS: readonly CommuteMode[] = [
  'walk',
  'bike',
  'car',
  'highway',
  'park_and_ride',
  'bus',
  'tram',
  'subway',
  'rail',
  'ferry',
  'hsr',
  'gondola',
];
const N_MODES = MODE_KEYS.length;
const M_WALK = 0;
const M_BIKE = 1;
const M_CAR = 2;
const M_HIGHWAY = 3;
const M_PNR = 4;
const M_BUS = 5;
const M_TRAM = 6;
const M_SUBWAY = 7;
const M_RAIL = 8;
const M_FERRY = 9;
const M_HSR = 10;
const M_GONDOLA = 11;
const M_LAST_TRANSIT = M_GONDOLA;
/** Sharp choice: an option 4 minutes slower than the fastest gets ~17% of its weight, 8 minutes ~3%; near-ties split. */
const LOGIT_THETA = 0.45;
/** Old utility-scale policy levers (cordon push / drag, fare tier, night owl, express, crowding) -> minutes. */
const POLICY_MIN_PER_UTIL = 6;
/** Route pricing impedance (tolls, cordon tiles; in driving-cost units) -> perceived minutes in the mode choice. */
const PRICING_MIN_PER_COST = 0.12;
/** Cordon-tier car drag and transit push (old utility units) -> minutes; gentler than other levers since the cordon also prices the route. */
const CORDON_MIN_PER_UTIL = 3;
const CAR_PARK_MIN = 2;
const CAR_SEARCH_MIN = 1.5;
/** Downtown parking: each this many job weight in the destination zone adds a minute of circling and walking from the garage. */
const DENSE_PARK_JOBS_PER_MIN = 220;
/** Cap on the downtown parking time (the densest core). */
const DENSE_PARK_MAX_MIN = 10;
const MAX_WALK_TILES = MAX_WALK_MIN / WALK_MIN_PER_TILE;
/** Pedestrian-graph search radius per origin (tiles): the longer of the walking and the biking reach. */
const PED_SEARCH_TILES = 25;
/**
 * A bit under 1.5x walking pace and well behind a car: a car is ~1.65x faster on a plain street and 2-3x on an
 * avenue or highway, so a bike wins the short hops but metro, rail and car win the cross-town trips.
 */
const BIKE_MIN_PER_TILE = 1.4;
/** Unlocking, parking and locking the bike at each end. */
const BIKE_FIXED_MIN = 2;
const BIKE_SHARE_FIXED_MIN = 0.8;
const BIKE_GREEN_FACTOR = 0.72;
const BIKE_MAX_TILES = 25;
/** Trips this short (walking tiles) are walked or biked by nearly everyone, whatever a car or bus would save. */
const ACTIVE_TRIP_TILES = 10;
/** Commuters whose household has no car: they choose among walking, biking and transit only. */
const NO_CAR_SHARE = 0.2;
/** Share of a short trip on foot or bike when a walking route exists; the rest picks among the other modes. */
const ACTIVE_TRIP_SHARE = 0.95;
/** Incremental assignment: each slice of demand sees the road congestion and line crowding of the slices before it. */
const ASSIGN_SLICES: readonly number[] = [0.45, 0.3, 0.25];
/** Riders who cannot board wait for a later vehicle: each extra full load costs one more headway (2 x the mean wait). */
const CROWD_MAX_EXTRA_MIN = 30;
/**
 * Rail bonus (minutes): commuters prefer a metro or train to an equally quick bus, bike or car ride. It never sits in
 * traffic, it runs on time and there is no parking to find (transport models use a similar rail-factor constant).
 */
const RAIL_BONUS_MIN = 6;
/** Modes that take short trips (within ACTIVE_TRIP_TILES): on foot, by bike, or on grade-separated metro / rail / hsr / gondola. */
const ACTIVE_MODES: readonly number[] = [M_WALK, M_BIKE, M_SUBWAY, M_RAIL, M_HSR, M_GONDOLA];
const ACTIVE_MODE_SET: readonly boolean[] = Array.from({ length: MODE_KEYS.length }, (_, m) => ACTIVE_MODES.includes(m));
const activeE = new Float64Array(MODE_KEYS.length);
/** Bicycles appear from the second era on. */
const BIKE_MIN_ERA = 2;
/**
 * Walk distance / bike-lane tiles per (origin anchor, destination anchor), valid while the pedestrian network
 * fingerprint (walkCacheHash) and tile grid are unchanged: repeated city evaluations skip the origin searches.
 */
const WALK_CACHE = new Map<number, [number, number, number]>();
const WALK_CACHE_MAX = 20000;
/**
 * Routes of trip purposes that are off the road in the current phase (leisure in the morning, errands at night),
 * kept across solver runs. Those trips load nothing, so their route only gives a travel time and a path to draw:
 * while the road network is unchanged (ROAD_HASH) the first slice reuses the cached route instead of searching.
 */
const IDLE_ROUTE_CACHE = new Map<number, RouteResult>();
const IDLE_ROUTE_CACHE_MAX = 4000;
let idleRouteHash = 0;
let idleRouteTiles: Tile[][] | null = null;
const ROAD_STR_IDS = new Map<string, number>();
function roadStrId(s: string | undefined): number {
  if (s === undefined) return 0;
  let v = ROAD_STR_IDS.get(s);
  if (v === undefined) {
    v = ROAD_STR_IDS.size + 1;
    ROAD_STR_IDS.set(s, v);
  }
  return v;
}
/** Structures pedestrianWalkClass can find walkable (everything else is skipped by the fingerprint without a call). */
const PED_CANDIDATE: ReadonlySet<Tile['structure']> = new Set<Tile['structure']>([
  'road',
  'bridge',
  'drawbridge',
  'pedestrian_street',
  'roundabout',
  'park',
  'quay',
  'gate',
  'metro_station',
  'train_station',
  'grand_central',
  'grand_central_hall',
  'transit_hub',
  'ferry_transit_hub',
  'gondola_station',
  'funicular_station',
  'bike_share_dock',
  'canal',
  'ferry_terminal',
  'transit_depot',
]);
let walkCacheHash = 0;
let walkCacheTiles: Tile[][] | null = null;

/**
 * People take the fastest way: walking to the stop and waiting count as the minutes they are (weight 1). Kept as named
 * weights so a perceived-cost model can come back without touching the call sites.
 */
const TRANSIT_ACCESS_WEIGHT = 1;
const SHARED_ACCESS_TILES = 1;
const TRANSIT_WAIT_WEIGHT = 1;
/**
 * The headway formula is a service-frequency index rather than timetable minutes: riders time their walk to the stop,
 * so the perceived wait is capped (doubled for a thin night service).
 */
const MAX_PERCEIVED_WAIT_MIN = 6;
const MAX_PERCEIVED_NIGHT_WAIT_MIN = 12;
/** Changing lines: walking between platforms (the second line's wait is counted separately). */
const TRANSFER_PENALTY_MIN = 2;
/** At night, lines other than a night owl run this much sparser (the night owl schedule is the 24h service). */
const NIGHT_THIN_HEADWAY_MULT = 2;
/** Two stops of different lines this close (tiles) are a transfer point. */
const TRANSFER_RADIUS = 2.5;
/** Park-and-ride: the drive to the garage covers this share of the car trip, the ride most of the rest. */
const PNR_DRIVE_SHARE = 0.4;
const PNR_RIDE_SHARE = 0.6;

/** A passenger line as the mode choice sees it. */
interface LineInfo {
  line: TransitLine;
  econ: TransitLineEconomicsResult;
  mode: number;
  /** Stop tile indices in running order: from, stops, to. */
  stops: number[];
  /** Position of each stop along the line (tiles). */
  pos: number[];
  /** Total circuit length (tiles) when `line.loop` is true, else 0. */
  loopLength: number;
  /** Path index of each stop when every stop lies on line.path, else null. */
  pathIdx: number[] | null;
  catchment: number;
  /** Per-stop scaled walk catchment (tiles), accounting for station footprint (`lotRadiusMult`) and level (`1..4`). */
  stopCatchments: Float64Array;
  /** Per-stop resolved primary footprint `[ox..ox+w-1, oy..oy+h-1]` and station level for multi-tile walk seeding & cache. */
  stopFootprints: Array<{ ox: number; oy: number; w: number; h: number; level: number }>;
  minPerTile: number;
  /** Perceived wait (half the headway, capped) x the wait weight (minutes). */
  waitCost: number;
  /** Perceived wait in minutes (door-to-door time). */
  waitMin: number;
  /** Service credit in minutes (positive = feels quicker): hubs, fare tier, night owl, express, crowding. */
  serviceMin: number;
  /** Rush express in the peak: commutes of 10+ tiles ride 22% faster and get the express credit. */
  expressMin: number;
  express: boolean;
  /** Bus / tram: cumulative congestion delay (minutes) from the first stop to each stop, refreshed per MSA pass. */
  delayAtStop: Float64Array;
  /** Street-running (bus, tram): shares the road with cars, so it is delayed by their congestion. */
  streetRunning: boolean;
  boardings: Float64Array;
}

/**
 * How a zone's homes (or jobs) reach each line: the share of the zone's demand within walking catchment of one of the
 * line's stops, the mean walk of that covered demand, and the stop most of it uses (plus the runner-up).
 */
interface StopAccess {
  frac: Float64Array;
  dist: Float64Array;
  stop: Int32Array;
  stop2: Int32Array;
}

interface TransitOptions {
  /** Per mode index: generalized cost and door-to-door minutes of the best option (Infinity = none). */
  gc: Float64Array;
  time: Float64Array;
  /** Per mode index: share of the pair's trips both of whose ends the option's lines cover. */
  cov: Float64Array;
  /** Per mode index: first line, its boarding and alighting stops; second line (-1 = none) and its stops. */
  l1: Int32Array;
  k1: Int32Array;
  a1: Int32Array;
  l2: Int32Array;
  k2: Int32Array;
  a2: Int32Array;
  /** Park-and-ride: the line ridden from a stop near a garage, its boarding stop, and the costs past the drive. */
  pnrLine: number;
  pnrStop: number;
  pnrGc: number;
  pnrTime: number;
  pnrCov: number;
}

interface TransitRec {
  mode: number;
  trips: number;
  time: number;
  l1: number;
  k1: number;
  l2: number;
  k2: number;
  /** Mode the trip falls back to when its line is full (-1: no road link, it stays aboard). */
  carMode: number;
  carMin: number;
  route: RouteResult | null;
  /** Trip purpose index, and its on-road intensity in this phase (for the road load of riders sent back to the car). */
  purpose: number;
  inten: number;
}

function lineCommuteMode(mode: TransitLine['mode']): number {
  switch (mode) {
    case 'tram':
      return M_TRAM;
    case 'metro':
      return M_SUBWAY;
    case 'hsr':
      return M_HSR;
    case 'gondola':
      return M_GONDOLA;
    case 'rail':
    case 'el_rail':
      return M_RAIL;
    case 'ferry':
      return M_FERRY;
    default:
      return M_BUS;
  }
}

/** Stop catchment (walking tiles from a building): bus and tram about 5, tour bus and ferry 6, metro and rail about 8, HSR 10. */
function lineCatchment(mode: TransitLine['mode']): number {
  switch (mode) {
    case 'hsr':
      return 10;
    case 'metro':
    case 'rail':
    case 'el_rail':
      return 8;
    case 'gondola':
    case 'ferry':
    case 'tour_bus':
      return 6;
    default:
      return 5;
  }
}

function resolveStopFootprintAndCatchment(
  tiles: Tile[][],
  mode: TransitLine['mode'],
  stopIdx: number
): { ox: number; oy: number; w: number; h: number; level: number; catchment: number } {
  const sx = stopIdx % MAP_SIZE;
  const sy = (stopIdx / MAP_SIZE) | 0;
  const base = lineCatchment(mode);
  const raw = tiles[sy]?.[sx];
  if (!raw) return { ox: sx, oy: sy, w: 1, h: 1, level: 1, catchment: base };
  const ox = raw.multiTileOrigin?.x ?? sx;
  const oy = raw.multiTileOrigin?.y ?? sy;
  const stopTile = tiles[oy]?.[ox] ?? raw;
  const sz = getMultiTileSize(stopTile);
  const st = stopTile.structure;
  let lv = 1;
  let mult = 1;
  if (
    st === 'metro_station' ||
    st === 'train_station' ||
    st === 'grand_central' ||
    st === 'grand_central_hall' ||
    st === 'transit_hub' ||
    st === 'ferry_transit_hub' ||
    st === 'gondola_station' ||
    st === 'funicular_station' ||
    st === 'ferry_terminal' ||
    st === 'dock' ||
    st === 'transit_depot' ||
    st === 'tour_bus_depot' ||
    st === 'regional_airport' ||
    st === 'international_airport' ||
    st === 'cruise_terminal' ||
    st === 'cargo_seaport' ||
    st === 'freight_depot'
  ) {
    lv = Math.max(1, Math.min(4, Math.round(stopTile.level || 1)));
    mult = lotRadiusMult(st, sz.w, sz.h) * (1 + 0.18 * (lv - 1));
  } else if (raw.hasSubwayStation && mode === 'metro') {
    lv = Math.max(1, Math.min(4, Math.round(raw.subwayLevel || 1)));
    mult = 1 + 0.18 * (lv - 1);
  }
  return { ox, oy, w: sz.w, h: sz.h, level: lv, catchment: base * mult };
}

/*
 * Multi-seed pedestrian walk field for multi-tile (`2x2..4x4`) stations: seeds every tile of `[ox..ox+w-1, oy..oy+h-1]`
 * at distance 0 in a single bounded Dijkstra search so riders walk outward from all 4 edges of the terminal without
 * consuming walk catchment inside the station footprint itself. `1x1` stops continue using `computeWalkField` directly.
 */
const FP_PED_DIST = new Float32Array(TOTAL_TILES);
const FP_PED_STAMP = new Uint32Array(TOTAL_TILES);
const FP_PED_CLOSED = new Uint32Array(TOTAL_TILES);
const FP_PED_SEED = new Uint32Array(TOTAL_TILES);
const FP_PED_HEAP_NODE = new Int32Array(TOTAL_TILES * 4);
const FP_PED_HEAP_COST = new Float32Array(TOTAL_TILES * 4);
let fpPedStamp = 0;
let fpPedHeapLen = 0;

const FP_PED_DIRS: ReadonlyArray<readonly [number, number, number]> = [
  [0, -1, 0],
  [1, 0, 0],
  [0, 1, 0],
  [-1, 0, 0],
  [1, -1, 1],
  [1, 1, 2],
  [-1, 1, 4],
  [-1, -1, 8],
];

function fpStepAllowed(cls: number, dx: number, dy: number): boolean {
  if (cls === 1) return true;
  if (cls === 2) return dy === 0;
  if (cls === 3) return dx === 0;
  if (cls === 4) return dx === 0 || dy === 0;
  return false;
}

function fpPedPush(node: number, cost: number): void {
  let i = fpPedHeapLen++;
  while (i > 0) {
    const p = (i - 1) >> 1;
    if (FP_PED_HEAP_COST[p] <= cost) break;
    FP_PED_HEAP_NODE[i] = FP_PED_HEAP_NODE[p];
    FP_PED_HEAP_COST[i] = FP_PED_HEAP_COST[p];
    i = p;
  }
  FP_PED_HEAP_NODE[i] = node;
  FP_PED_HEAP_COST[i] = cost;
}

function fpPedPop(): number {
  const top = FP_PED_HEAP_NODE[0];
  const n = --fpPedHeapLen;
  if (n > 0) {
    const lastNode = FP_PED_HEAP_NODE[n];
    const lastCost = FP_PED_HEAP_COST[n];
    let i = 0;
    while (true) {
      const l = (i << 1) + 1;
      if (l >= n) break;
      const r = l + 1;
      const c = r < n && FP_PED_HEAP_COST[r] < FP_PED_HEAP_COST[l] ? r : l;
      if (FP_PED_HEAP_COST[c] >= lastCost) break;
      FP_PED_HEAP_NODE[i] = FP_PED_HEAP_NODE[c];
      FP_PED_HEAP_COST[i] = FP_PED_HEAP_COST[c];
      i = c;
    }
    FP_PED_HEAP_NODE[i] = lastNode;
    FP_PED_HEAP_COST[i] = lastCost;
  }
  return top;
}

function computeFootprintWalkField(
  tiles: Tile[][],
  ox: number,
  oy: number,
  mw: number,
  mh: number,
  maxTiles: number
): void {
  fpPedStamp++;
  if (fpPedStamp >= 0xfffffffe) {
    FP_PED_STAMP.fill(0);
    FP_PED_CLOSED.fill(0);
    FP_PED_SEED.fill(0);
    fpPedStamp = 1;
  }
  const stamp = fpPedStamp;
  fpPedHeapLen = 0;
  for (let dy = 0; dy < mh; dy++) {
    const sy = oy + dy;
    if (sy < 0 || sy >= MAP_SIZE) continue;
    for (let dx = 0; dx < mw; dx++) {
      const sx = ox + dx;
      if (sx < 0 || sx >= MAP_SIZE) continue;
      const sIdx = sy * MAP_SIZE + sx;
      FP_PED_STAMP[sIdx] = stamp;
      FP_PED_SEED[sIdx] = stamp;
      FP_PED_DIST[sIdx] = 0;
      fpPedPush(sIdx, 0);
    }
  }
  const heapCap = FP_PED_HEAP_NODE.length - 8;
  while (fpPedHeapLen > 0) {
    const cur = fpPedPop();
    if (FP_PED_CLOSED[cur] === stamp) continue;
    FP_PED_CLOSED[cur] = stamp;
    const cd = FP_PED_DIST[cur];
    const cx = cur % MAP_SIZE;
    const cy = (cur / MAP_SIZE) | 0;
    let cCls = pedestrianWalkClass(tiles[cy][cx]);
    if (cCls === 0 && FP_PED_SEED[cur] === stamp) cCls = 1;
    const diag = cCls === 1 ? (tiles[cy][cx].diagEdges ?? 0) : 0;
    const lim = diag === 0 ? 4 : 8;
    for (let k = 0; k < lim; k++) {
      const d = FP_PED_DIRS[k];
      const dx = d[0];
      const dy = d[1];
      if (k >= 4 && (diag & d[2]) === 0) continue;
      if (!fpStepAllowed(cCls, dx, dy)) continue;
      const nx = cx + dx;
      const ny = cy + dy;
      if (nx < 0 || ny < 0 || nx >= MAP_SIZE || ny >= MAP_SIZE) continue;
      const ni = ny * MAP_SIZE + nx;
      if (FP_PED_CLOSED[ni] === stamp) continue;
      const nCls = pedestrianWalkClass(tiles[ny][nx]);
      if (nCls === 0 || !fpStepAllowed(nCls, dx, dy)) continue;
      if (k >= 4 && nCls !== 1) continue;
      const step = k >= 4 ? 1.414 : 1;
      const nd = cd + step;
      if (nd > maxTiles) continue;
      if (FP_PED_STAMP[ni] === stamp && FP_PED_DIST[ni] <= nd) continue;
      FP_PED_STAMP[ni] = stamp;
      FP_PED_DIST[ni] = nd;
      if (fpPedHeapLen < heapCap) fpPedPush(ni, nd);
    }
  }
}

function fpWalkDistFromBuilding(idx: number, reach = 2): number {
  let best = idx >= 0 && idx < TOTAL_TILES && FP_PED_STAMP[idx] === fpPedStamp ? FP_PED_DIST[idx] : Infinity;
  if (best < Infinity) return best;
  const x = idx % MAP_SIZE;
  const y = (idx / MAP_SIZE) | 0;
  for (let dy = -reach; dy <= reach; dy++) {
    const ny = y + dy;
    if (ny < 0 || ny >= MAP_SIZE) continue;
    for (let dx = -reach; dx <= reach; dx++) {
      if (dx === 0 && dy === 0) continue;
      const nx = x + dx;
      if (nx < 0 || nx >= MAP_SIZE) continue;
      const ni = ny * MAP_SIZE + nx;
      if (FP_PED_STAMP[ni] !== fpPedStamp) continue;
      const d = FP_PED_DIST[ni] + Math.hypot(dx, dy);
      if (d < best) best = d;
    }
  }
  return best;
}

function buildLineInfo(line: TransitLine, econ: TransitLineEconomicsResult, isNight: boolean, tiles: Tile[][]): LineInfo {
  // Only a night owl keeps its full timetable through the night; other lines run a thin night service
  const thin = isNight && econ.schedule !== 'night_owl';
  const headwayMin = econ.headwayMin * (thin ? NIGHT_THIN_HEADWAY_MULT : 1);
  const waitMin = Math.min(headwayMin / 2, thin ? MAX_PERCEIVED_NIGHT_WAIT_MIN : MAX_PERCEIVED_WAIT_MIN);
  const stops: number[] = [];
  const pushStop = (c: Coord): void => {
    if (c.x < 0 || c.y < 0 || c.x >= MAP_SIZE || c.y >= MAP_SIZE) return;
    const idx = c.y * MAP_SIZE + c.x;
    if (stops.length === 0 || stops[stops.length - 1] !== idx) stops.push(idx);
  };
  pushStop(line.from);
  if (line.stops) for (const s of line.stops) pushStop(s);
  pushStop(line.to);
  // Stop positions along the line: path indices when every stop lies on the path, else the stop-to-stop chain
  const pos: number[] = new Array(stops.length).fill(0);
  let pathIdx: number[] | null = null;
  if (line.path && line.path.length >= 2) {
    const at = new Map<number, number>();
    for (let i = 0; i < line.path.length; i++) {
      const p = line.path[i];
      const k = p.y * MAP_SIZE + p.x;
      if (!at.has(k)) at.set(k, i);
    }
    if (stops.every((s) => at.has(s))) {
      pathIdx = stops.map((s) => at.get(s)!);
      for (let k = 0; k < stops.length; k++) pos[k] = pathIdx[k];
    }
  }
  if (!pathIdx) {
    for (let k = 1; k < stops.length; k++) {
      const a = stops[k - 1];
      const b = stops[k];
      const d = Math.hypot((a % MAP_SIZE) - (b % MAP_SIZE), ((a / MAP_SIZE) | 0) - ((b / MAP_SIZE) | 0));
      pos[k] = pos[k - 1] + d * 1.2;
    }
  }
  let loopLength = 0;
  if (line.loop && stops.length >= 3) {
    if (pathIdx && line.path && line.path.length >= 2) {
      loopLength = Math.max(pos[pos.length - 1], line.path.length - 1);
    } else {
      const a = stops[stops.length - 1];
      const b = stops[0];
      const closeDist = Math.hypot((a % MAP_SIZE) - (b % MAP_SIZE), ((a / MAP_SIZE) | 0) - ((b / MAP_SIZE) | 0));
      loopLength = pos[pos.length - 1] + closeDist * 1.2;
    }
  }
  const baseCatchment = lineCatchment(line.mode);
  const stopCatchments = new Float64Array(stops.length);
  const stopFootprints: Array<{ ox: number; oy: number; w: number; h: number; level: number }> = new Array(stops.length);
  let maxCatchment = baseCatchment;
  for (let k = 0; k < stops.length; k++) {
    const info = resolveStopFootprintAndCatchment(tiles, line.mode, stops[k]);
    stopCatchments[k] = info.catchment;
    stopFootprints[k] = { ox: info.ox, oy: info.oy, w: info.w, h: info.h, level: info.level };
    if (info.catchment > maxCatchment) maxCatchment = info.catchment;
  }
  const express = econ.longCommuteExpressBonus > 0;
  return {
    line,
    econ,
    mode: lineCommuteMode(line.mode),
    stops,
    pos,
    loopLength,
    pathIdx,
    catchment: maxCatchment,
    stopCatchments,
    stopFootprints,
    minPerTile: getEffectiveLineMinPerTile(line, tiles),
    waitCost: waitMin * TRANSIT_WAIT_WEIGHT,
    waitMin,
    serviceMin: econ.serviceUtilityBonus * POLICY_MIN_PER_UTIL,
    expressMin: econ.longCommuteExpressBonus * POLICY_MIN_PER_UTIL,
    express,
    delayAtStop: new Float64Array(stops.length),
    streetRunning: line.mode === 'bus' || line.mode === 'tram' || line.mode === 'tour_bus',
    boardings: new Float64Array(stops.length),
  };
}

/**
 * Street-running lines (bus, tram) sit in the same traffic as cars: per path tile the car's BPR congestion delay is
 * added to in-vehicle time, except on transit-priority tiles (bus lanes). Reads the current solver volumes.
 */
function updateLineDelays(tiles: Tile[][], lines: readonly LineInfo[]): void {
  for (const L of lines) {
    L.delayAtStop.fill(0);
    if (!L.streetRunning || !L.pathIdx) continue;
    const path = L.line.path!;
    // Cumulative delay along the path, sampled at each stop's path index
    const order = L.pathIdx.map((p, k) => [p, k] as const).sort((a, b) => a[0] - b[0]);
    let cum = 0;
    let pi = 0;
    for (const [pIdx, k] of order) {
      for (; pi < pIdx && pi < path.length; pi++) {
        const c = path[pi];
        const t = tiles[c.y]?.[c.x];
        if (!t || isTransitPriority(t) || t.roadStyle === 'bus_tram') continue;
        const vol = CAR_VOL_BUF[c.y * MAP_SIZE + c.x];
        if (vol <= 0) continue;
        const spec = roadSpec(t);
        const bpr = Math.min(BPR_MAX_FACTOR, 1 + 0.18 * Math.pow(vol / Math.max(1, spec.capacity), 3.2));
        const priMult = t.intersectionControl === 'transit_priority' ? 0.35 : 1;
        cum += (bpr - 1) * (DRIVE_MIN_PER_TILE / Math.max(0.1, spec.speed)) * priMult;
      }
      L.delayAtStop[k] = cum;
    }
  }
}

function isFootprintMultiModalHub(
  tiles: Tile[][],
  fp: { ox: number; oy: number; w: number; h: number }
): boolean {
  for (let y = fp.oy; y < fp.oy + fp.h; y++) {
    const row = tiles[y];
    if (!row) continue;
    for (let x = fp.ox; x < fp.ox + fp.w; x++) {
      const t = row[x];
      if (!t) continue;
      if (isMultiModalHub(t.structure)) return true;
      if (t.multiTileOrigin) {
        const orig = tiles[t.multiTileOrigin.y]?.[t.multiTileOrigin.x];
        if (isMultiModalHub(orig?.structure)) return true;
      }
    }
  }
  return false;
}

/** Transfer points between every two lines: flat [stopOnA, stopOnB, walkTiles, transferPenaltyMin] tuples, indexed a * n + b. */
function buildTransferTable(lines: readonly LineInfo[], tiles: Tile[][]): Array<number[] | undefined> {
  const n = lines.length;
  const table: Array<number[] | undefined> = new Array(n * n);
  for (let a = 0; a < n; a++) {
    const A = lines[a];
    for (let b = a + 1; b < n; b++) {
      const B = lines[b];
      for (let ka = 0; ka < A.stops.length; ka++) {
        const fpA = A.stopFootprints[ka];
        const ax0 = fpA.ox;
        const ay0 = fpA.oy;
        const ax1 = fpA.ox + fpA.w - 1;
        const ay1 = fpA.oy + fpA.h - 1;
        const isGrandHubA = isFootprintMultiModalHub(tiles, fpA);
        for (let kb = 0; kb < B.stops.length; kb++) {
          const fpB = B.stopFootprints[kb];
          const bx0 = fpB.ox;
          const by0 = fpB.oy;
          const bx1 = fpB.ox + fpB.w - 1;
          const by1 = fpB.oy + fpB.h - 1;
          const dx = bx0 > ax1 ? bx0 - ax1 : ax0 > bx1 ? ax0 - bx1 : 0;
          if (dx > TRANSFER_RADIUS) continue;
          const dy = by0 > ay1 ? by0 - ay1 : ay0 > by1 ? ay0 - by1 : 0;
          if (dy > TRANSFER_RADIUS) continue;
          const d = Math.hypot(dx, dy);
          if (d > TRANSFER_RADIUS) continue;
          const zeroPenalty = isGrandHubA || isFootprintMultiModalHub(tiles, fpB);
          const walkDist = zeroPenalty && d <= 1.0 ? 0 : d;
          const pen = zeroPenalty ? 0 : TRANSFER_PENALTY_MIN;
          (table[a * n + b] ??= []).push(ka, kb, walkDist, pen);
          (table[b * n + a] ??= []).push(kb, ka, walkDist, pen);
        }
      }
    }
  }
  return table;
}

function emptyStopAccess(n: number): StopAccess {
  return {
    frac: new Float64Array(n),
    dist: new Float64Array(n).fill(Infinity),
    stop: new Int32Array(n).fill(-1),
    stop2: new Int32Array(n).fill(-1),
  };
}

type ZoneAccess = { home: Array<StopAccess | null>; job: Array<StopAccess | null> };
/** Last zone access per civ and the fingerprint (pedestrian network, line stops, zone demand) it was built for. */
const ZONE_ACCESS_CACHE = new Map<number, { key: number; tiles: Tile[][]; nLines: number; access: ZoneAccess }>();

const ACC_BEST_D = new Float32Array(TOTAL_TILES);
const ACC_BEST_K = new Int32Array(TOTAL_TILES);
const ACC_STAMP = new Uint32Array(TOTAL_TILES);
let accStamp = 0;

/**
 * Catchment coverage per demand building: one short pedestrian search out of every stop, then for each zone (homes
 * and jobs apart) and line, the share of the zone's demand weight within the line's catchment, its mean walk and the
 * stops it uses. `zoneDemand(zoneIdx)` returns that zone's flat [tileIdx, weight, isJob] list (or null).
 */
function buildZoneAccess(
  tiles: Tile[][],
  lines: readonly LineInfo[],
  zoneDemand: (zoneIdx: number) => number[] | null,
  zoneCount: number,
  zoneGrid: number,
  zoneCell: number
): ZoneAccess {
  const n = lines.length;
  const home: Array<StopAccess | null> = new Array(zoneCount).fill(null);
  const job: Array<StopAccess | null> = new Array(zoneCount).fill(null);
  const zoneTotals = new Map<number, number>(); // zoneIdx * 2 + isJob -> total weight
  const totalOf = (z: number, isJob: number): number => {
    const key = z * 2 + isJob;
    let t = zoneTotals.get(key);
    if (t === undefined) {
      t = 0;
      const dm = zoneDemand(z);
      if (dm) for (let i = 0; i < dm.length; i += 3) if (dm[i + 2] === isJob) t += dm[i + 1];
      zoneTotals.set(key, t);
    }
    return t;
  };
  for (let li = 0; li < n; li++) {
    const L = lines[li];
    accStamp++;
    if (accStamp >= 0xfffffffe) {
      ACC_STAMP.fill(0);
      accStamp = 1;
    }
    const zonesSeen = new Set<number>();
    for (let k = 0; k < L.stops.length; k++) {
      const s = L.stops[k];
      const stopCatch = L.stopCatchments[k];
      const fp = L.stopFootprints[k];
      const multi = fp.w > 1 || fp.h > 1;
      if (multi) {
        computeFootprintWalkField(tiles, fp.ox, fp.oy, fp.w, fp.h, stopCatch);
      } else {
        computeWalkField(tiles, s, stopCatch);
      }
      const xMin = fp.ox - stopCatch - 2;
      const xMax = fp.ox + fp.w - 1 + stopCatch + 2;
      const yMin = fp.oy - stopCatch - 2;
      const yMax = fp.oy + fp.h - 1 + stopCatch + 2;
      const zx0 = Math.max(0, (xMin / zoneCell) | 0);
      const zx1 = Math.min(zoneGrid - 1, (xMax / zoneCell) | 0);
      const zy0 = Math.max(0, (yMin / zoneCell) | 0);
      const zy1 = Math.min(zoneGrid - 1, (yMax / zoneCell) | 0);
      for (let zy = zy0; zy <= zy1; zy++) {
        for (let zx = zx0; zx <= zx1; zx++) {
          const z = zy * zoneGrid + zx;
          const dm = zoneDemand(z);
          if (!dm) continue;
          for (let i = 0; i < dm.length; i += 3) {
            const bi = dm[i];
            const bx = bi % MAP_SIZE;
            const by = (bi / MAP_SIZE) | 0;
            if (bx < xMin || bx > xMax || by < yMin || by > yMax) continue;
            const d = multi ? fpWalkDistFromBuilding(bi, 2) : walkFieldDistFromBuilding(bi, 2);
            if (!(d <= stopCatch)) continue;
            if (ACC_STAMP[bi] !== accStamp) {
              ACC_STAMP[bi] = accStamp;
              ACC_BEST_D[bi] = d;
              ACC_BEST_K[bi] = k;
              zonesSeen.add(z);
            } else if (d < ACC_BEST_D[bi]) {
              ACC_BEST_D[bi] = d;
              ACC_BEST_K[bi] = k;
            }
          }
        }
      }
    }
    // Aggregate per zone and side
    for (const z of zonesSeen) {
      const dm = zoneDemand(z)!;
      for (let isJob = 0; isJob <= 1; isJob++) {
        const total = totalOf(z, isJob);
        if (!(total > 0)) continue;
        let covW = 0;
        let distW = 0;
        const votes = new Float64Array(L.stops.length);
        for (let i = 0; i < dm.length; i += 3) {
          if (dm[i + 2] !== isJob) continue;
          const bi = dm[i];
          if (ACC_STAMP[bi] !== accStamp) continue;
          const w = dm[i + 1];
          covW += w;
          distW += w * ACC_BEST_D[bi];
          votes[ACC_BEST_K[bi]] += w;
        }
        if (!(covW > 0)) continue;
        let k1 = -1;
        let k2 = -1;
        for (let k = 0; k < votes.length; k++) {
          if (votes[k] <= 0) continue;
          if (k1 < 0 || votes[k] > votes[k1]) {
            k2 = k1;
            k1 = k;
          } else if (k2 < 0 || votes[k] > votes[k2]) {
            k2 = k;
          }
        }
        const side = isJob ? job : home;
        const acc = (side[z] ??= emptyStopAccess(n));
        acc.frac[li] = Math.min(1, covW / total);
        acc.dist[li] = distW / covW;
        acc.stop[li] = k1;
        acc.stop2[li] = k2;
      }
    }
  }
  return { home, job };
}

/** Generalized cost of walking `d` tiles to or from a stop: the first tile counts once, the rest twice. */
function accessCost(d: number): number {
  const shared = Math.min(d, SHARED_ACCESS_TILES);
  return (shared + TRANSIT_ACCESS_WEIGHT * (d - shared)) * WALK_MIN_PER_TILE;
}

/**
 * Best transit option per mode for one OD pair: a direct ride on a line whose catchments cover both ends, or two
 * lines with one transfer. Returns null when no line serves the pair. Park-and-ride uses a line covering the
 * destination, boarded at its stop nearest to where the drive comes from (the far end of the line).
 */
function bestTransitOptions(
  lines: readonly LineInfo[],
  transfers: ReadonlyArray<number[] | undefined>,
  oAcc: StopAccess | null,
  dAcc: StopAccess | null,
  distTiles: number,
  hasGarage: boolean,
  isTourism = false
): TransitOptions | null {
  if (!dAcc) return null;
  const n = lines.length;
  const longCommute = distTiles >= 10;
  let any = false;
  const out: TransitOptions = {
    gc: new Float64Array(N_MODES).fill(Infinity),
    time: new Float64Array(N_MODES),
    cov: new Float64Array(N_MODES),
    l1: new Int32Array(N_MODES).fill(-1),
    k1: new Int32Array(N_MODES).fill(-1),
    a1: new Int32Array(N_MODES).fill(-1),
    l2: new Int32Array(N_MODES).fill(-1),
    k2: new Int32Array(N_MODES).fill(-1),
    a2: new Int32Array(N_MODES).fill(-1),
    pnrLine: -1,
    pnrStop: -1,
    pnrGc: Infinity,
    pnrTime: 0,
    pnrCov: 0,
  };
  const ride = (L: LineInfo, ka: number, kb: number): number => {
    const direct = Math.abs(L.pos[kb] - L.pos[ka]);
    const tiles = L.loopLength > direct ? Math.min(direct, L.loopLength - direct) : direct;
    return tiles * L.minPerTile * (L.express && longCommute ? 0.78 : 1);
  };
  const credit = (L: LineInfo): number =>
    L.serviceMin +
    (longCommute ? L.expressMin : 0) +
    (L.line.mode === 'tour_bus' ? (isTourism ? 4.0 : -3.5) : 0);
  // Expected generalized cost weighs each option by coverage too, so a well-covered line beats a marginal one
  const better = (m: number, g: number, cov: number): boolean =>
    out.gc[m] === Infinity || g - Math.log(Math.max(1e-6, cov)) / LOGIT_THETA < out.gc[m] - Math.log(Math.max(1e-6, out.cov[m])) / LOGIT_THETA;
  for (let a = 0; a < n; a++) {
    const A = lines[a];
    const da = dAcc.dist[a];
    const oWalk = oAcc ? oAcc.dist[a] : Infinity;
    if (oWalk < Infinity && da < Infinity) {
      let ko = oAcc!.stop[a];
      let kd = dAcc.stop[a];
      // Both ends use the same stop for most of their demand: ride from (or to) the runner-up stop instead
      if (ko === kd) {
        if (dAcc.stop2[a] >= 0) kd = dAcc.stop2[a];
        else if (oAcc!.stop2[a] >= 0) ko = oAcc!.stop2[a];
      }
      const ivt = ko !== kd ? ride(A, ko, kd) : 0;
      const cov = oAcc!.frac[a] * dAcc.frac[a];
      if (ivt > 0 && cov > 0) {
        const g = accessCost(oWalk) + accessCost(da) + A.waitCost + ivt - credit(A);
        if (better(A.mode, g, cov)) {
          out.gc[A.mode] = g;
          out.time[A.mode] = (oWalk + da) * WALK_MIN_PER_TILE + A.waitMin + ivt;
          out.cov[A.mode] = cov;
          out.l1[A.mode] = a;
          out.k1[A.mode] = ko;
          out.a1[A.mode] = kd;
          out.l2[A.mode] = -1;
          out.k2[A.mode] = -1;
          out.a2[A.mode] = -1;
          any = true;
        }
      }
    }
    // One transfer: A from the origin, B to the destination
    if (oWalk < Infinity) {
      const ko = oAcc!.stop[a];
      for (let b = 0; b < n; b++) {
        if (b === a) continue;
        const dB = dAcc.dist[b];
        if (!(dB < Infinity)) continue;
        const pts = transfers[a * n + b];
        if (!pts) continue;
        const B = lines[b];
        const kd = dAcc.stop[b];
        const cov = oAcc!.frac[a] * dAcc.frac[b];
        for (let p = 0; p < pts.length; p += 4) {
          const kxA = pts[p];
          const kxB = pts[p + 1];
          const w = pts[p + 2];
          const pen = pts[p + 3] ?? TRANSFER_PENALTY_MIN;
          if (kxA === ko || kxB === kd) continue; // a direct ride on one of them is the better option
          const ivtA = ride(A, ko, kxA);
          const ivtB = ride(B, kxB, kd);
          const g =
            accessCost(oWalk) +
            TRANSIT_ACCESS_WEIGHT * w * WALK_MIN_PER_TILE +
            accessCost(dB) +
            A.waitCost +
            B.waitCost +
            ivtA +
            ivtB +
            pen -
            (credit(A) + credit(B)) / 2;
          const m = ivtA >= ivtB ? A.mode : B.mode;
          if (better(m, g, cov)) {
            out.gc[m] = g;
            out.time[m] = (oWalk + w + dB) * WALK_MIN_PER_TILE + A.waitMin + B.waitMin + ivtA + ivtB;
            out.cov[m] = cov;
            out.l1[m] = a;
            out.k1[m] = ko;
            out.a1[m] = kxA;
            out.l2[m] = b;
            out.k2[m] = kxB;
            out.a2[m] = kd;
            any = true;
          }
        }
      }
    }
    // Park-and-ride onto a (non-ferry) line that reaches the destination
    if (hasGarage && da < Infinity && A.line.mode !== 'ferry') {
      const kd = dAcc.stop[a];
      // Board at the stop furthest along the line from the destination stop (where the drive comes in)
      let kb = 0;
      let far = -1;
      for (let k = 0; k < A.stops.length; k++) {
        const d = Math.abs(A.pos[k] - A.pos[kd]);
        if (d > far) {
          far = d;
          kb = k;
        }
      }
      const ivt = distTiles * PNR_RIDE_SHARE * A.minPerTile;
      if (kb !== kd && ivt > 0) {
        const g = A.waitCost + ivt + accessCost(da) + TRANSFER_PENALTY_MIN - credit(A);
        if (g < out.pnrGc) {
          out.pnrGc = g;
          out.pnrTime = A.waitMin + ivt + da * WALK_MIN_PER_TILE;
          out.pnrLine = a;
          out.pnrStop = kb;
          out.pnrCov = dAcc.frac[a];
          any = true;
        }
      }
    }
  }
  return any ? out : null;
}

/** Add `tripFlow` daily trips (as peak-hour vehicles, and as trips on the direction counters) along a route. */
function loadRoute(route: RouteResult, tripFlow: number, purpose = 0): void {
  const vehFlow = tripFlow * PEAK_VEHICLES_PER_TRIP;
  const path = route.path;
  const purposeVol = PURPOSE_VOL_BUF[purpose];
  for (let p = 0; p < path.length; p++) {
    const curP = path[p];
    const idx = curP.y * MAP_SIZE + curP.x;
    purposeVol[idx] += vehFlow;
    if (nodeLevel(route.nodes[p]) >= 1) {
      HWY_VOL_BUF[idx] += vehFlow;
    } else {
      CAR_VOL_BUF[idx] += vehFlow;
    }
    if (p < path.length - 1) {
      const nxt = path[p + 1];
      const ddx = nxt.x - curP.x;
      const ddy = nxt.y - curP.y;
      const dirIdx = ddy < 0 ? 0 : ddx > 0 ? 1 : ddy > 0 ? 2 : 3;
      DIR_FLOW_BUF[idx * 4 + dirIdx] += tripFlow;
    }
  }
}


/** Most zones a civ sends travellers from per solver pass (the largest by workers). */
const MAX_ORIGIN_ZONES = 32;
/**
 * Destination weight is attraction x exp(-d / decay) with the decay and the cap on destinations per origin set per
 * trip purpose in tripPurposes.ts (the commute: jobs, decay 18 tiles, 6 destinations): nearby places win, a big
 * centre further off still draws.
 */
/** Destinations per origin cover at least this share of the origin's total destination weight (until the cap). */
const DEST_WEIGHT_COVER = 0.9;
/** A long trip never goes to a destination closer than this (tiles): that is an errand or a commute, not a day out. */
const LONG_HAUL_MIN_TILES = 20;
/** ...but in a compact city (the farthest job zone is near) it can be as short as this. */
const LONG_HAUL_FLOOR_TILES = 10;
/**
 * Pair-count tradeoff: each origin zone carries up to maxDests pairs per purpose (6 work + 3 errand + 4 leisure + 2 long
 * haul), and every pair costs a route slot, a walk lookup and a transit evaluation. The work pairs are the headline
 * figures and are never trimmed; the minor purposes are kept small by their own maxDests, by dropping pairs that round
 * to 0 trips, and by the cheap paths below (separate long-haul search, no transit for tiny pairs, frozen routes for
 * purposes that are off the road this phase).
 */
/** Transit is only evaluated for pairs at least this far apart (tiles); nearer pairs are walked or biked. */
const TRANSIT_MIN_TILES = 3;
/** ...and, for the minor purposes, with at least this many daily trips (a handful of trips can't load a line). */
const TRANSIT_MIN_MINOR_TRIPS = 2;
/** A purpose below this intensity in the current phase adds no road load: its routes are searched once, then reused. */
const IDLE_PURPOSE_INTENSITY = 0.05;
const LONGHAUL_PURPOSE = TRIP_PURPOSES.indexOf('longhaul');
const LEISURE_PURPOSE = Math.max(0, TRIP_PURPOSES.indexOf('leisure'));
const TOURISM_PURPOSE_IDX = TRIP_PURPOSES.indexOf('tourism');
const TOURISM_ROAD_PURPOSE = TOURISM_PURPOSE_IDX >= 0 ? TOURISM_PURPOSE_IDX : LEISURE_PURPOSE;
/** Flow category per trip purpose (TRIP_PURPOSES order): the commute keeps 'commute' for everything that reads flows. */
const PURPOSE_FLOW_CATEGORY: ReadonlyArray<SimulatedOdFlow['category']> = [
  'commute',
  'retail',
  'leisure',
  'longhaul',
  'leisure',
];

function tourismPhaseIntensity(phase: RushHourPhase): number {
  switch (phase) {
    case 'midday_freight':
      return 1.0;
    case 'evening_rush':
      return 0.85;
    case 'morning_rush':
      return 0.55;
    case 'quiet_night':
    default:
      return 0.5;
  }
}

function touristOriginWeight(st: StructureType, level: number): number {
  switch (st) {
    case 'international_airport':
      return 65;
    case 'cruise_terminal':
      return 44;
    case 'regional_airport':
      return 34;
    case 'spaceport':
      return 32;
    case 'grand_central':
    case 'grand_central_hall':
      return 30;
    case 'transit_hub':
    case 'ferry_transit_hub':
      return 26;
    case 'grand_hotel':
      return 26 + level * 4;
    case 'beach_resort':
      return 20 + level * 3;
    case 'ski_resort':
      return 22 + level * 3;
    case 'ferry_terminal':
      return 20;
    case 'airdock':
      return 18;
    case 'tour_bus_depot':
      return 14;
    default:
      return 0;
  }
}

function touristAttractionWeight(st: StructureType, level: number, seasonWave?: ReturnType<typeof getSeasonalTourismWave>): number {
  const beachMult = seasonWave?.beachBoardwalkMult ?? 1;
  const alpineMult = seasonWave?.skiAlpineMult ?? 1;
  const natureMult = seasonWave?.natureReserveMult ?? 1;
  switch (st) {
    case 'theme_park_gate':
    case 'roller_coaster':
    case 'water_park':
    case 'stadium':
    case 'arena':
    case 'opera_house':
      return 24 + level * 4;
    case 'ski_resort':
      return Math.round((24 + level * 4) * alpineMult);
    case 'thermal_spa':
      return Math.round((16 + level * 3) * alpineMult);
    case 'arcade_pier':
    case 'yacht_club':
      return Math.round((18 + level * 2) * beachMult);
    case 'shore_boardwalk':
      return Math.round(12 * beachMult);
    case 'reserve_lodge':
      return Math.round((18 + level * 2) * natureMult);
    case 'beach_resort':
      return Math.round((18 + level * 3) * beachMult);
    case 'ferris_wheel':
    case 'zoo':
    case 'museum':
    case 'art_museum':
    case 'natural_history_museum':
    case 'botanical_dome':
      return 18 + level * 3;
    case 'observation_tower':
    case 'cathedral':
    case 'grand_hotel':
      return 16 + level * 3;
    case 'theme_plaza':
    case 'wonder':
    case 'amphitheater':
      return 12 + level * 2;
    default:
      return 0;
  }
}

export function runMultiModalTrafficSolver(state: WorldContext, scanTilesOpt?: Tile[]): void {
  beginRoadCache();
  DIR_FLOW_BUF.fill(0);
  CAR_VOL_BUF.fill(0);
  HWY_VOL_BUF.fill(0);
  NOISE_BUF.fill(0);
  for (let pi = 0; pi < PURPOSE_COUNT; pi++) PURPOSE_VOL_BUF[pi].fill(0);
  VC_RATIO_BUF.fill(-1);

  const rushWindow = getRushHourWindow(state.dayTime);
  const nightMods = getNightModifiers(state.dayTime);
  const seasonWave = getSeasonalTourismWave(state.season);
  activeSolverRushPhase = rushWindow.id;

  activeDistrictById.clear();
  for (let di = 0; di < state.districts.length; di++) {
    const d = state.districts[di];
    activeDistrictById.set(d.id, d);
  }
  activeSurgeByCiv.clear();
  activeCongestionOrdByCiv.clear();
  activeOrdStandardPenalty = getDistrictRoadImpedancePenalty('standard', activeSolverRushPhase, false);
  for (let ci = 0; ci < state.civs.length; ci++) {
    const c = state.civs[ci];
    activeSurgeByCiv.set(c.id, Boolean(c.rushHourSurgeTolls));
    activeCongestionOrdByCiv.set(c.id, Boolean(c.ordinances?.congestion_pricing));
  }

  const tiles = state.tiles;
  beginPedestrianNet(tiles);
  const odIndex = new Map<string, SimulatedOdFlow[]>();
  const commuteByCiv = new Map<number, CommuteStats>();
  const garageCoords: Tile[] = [];
  const freightDepots: Tile[] = [];
  const freightSinks: Tile[] = [];
  // Bike share docks of every civ, noted by processSolverTile so each civ's coverage need not walk the map for them
  const bikeDocks: Tile[] = [];

  // Aggregate TAZ worker departures & job attractors
  interface TazNode {
    tazX: number;
    tazY: number;
    workers: number;
    jobs: number;
    freightOut: number;
    /** Road tile trips from this zone's homes start at (the driveway nearest the housing centroid). */
    homeAnchor: Coord | null;
    /** Road tile trips to this zone's jobs end at (the driveway nearest the job centroid). */
    jobAnchor: Coord | null;
    transitScore: number;
    cordonTier: CongestionPricingTier;
    curbParkingSupply: number;
    offStreetParkingSupply: number;
    parkingDemand: number;
    parkingFeeSum: number;
    parkingFeeCount: number;
    /** Demand-weighted coordinate sums: housing (h*) and jobs (j*). */
    hx: number;
    hy: number;
    jx: number;
    jy: number;
    /** Ground road tiles of this civ inside the zone (fallback anchors). */
    roads: number[];
    /** Demand buildings, flat [tileIdx, weight, isJob (0/1)] triples. */
    demand: number[];
    /** Shops (errand destinations) and places to go out (leisure destinations): attraction, centroid, anchor, buildings. */
    shops: number;
    fun: number;
    sx: number;
    sy: number;
    fx: number;
    fy: number;
    shopAnchor: Coord | null;
    funAnchor: Coord | null;
    shopDemand: number[];
    funDemand: number[];
    /** Tourism gateway / hotel origin departures and sightseeing / nightlife / retail tourist destinations. */
    tourOrigins: number;
    tourDests: number;
    tox: number;
    toy: number;
    tdx: number;
    tdy: number;
    tourOriginAnchor: Coord | null;
    tourDestAnchor: Coord | null;
    tourOriginDemand: number[];
    tourDestDemand: number[];
    /** Combined [tileIdx, weight, isDest (0 = tourist origin, 1 = tourist dest)] for transit catchment. */
    tourDemand: number[];
  }
  const tazByCiv = new Map<number, TazNode[]>();
  const ensureTazList = (civId: number): TazNode[] => {
    let arr = tazByCiv.get(civId);
    if (!arr) {
      arr = [];
      for (let ty = 0; ty < TAZ_GRID; ty++) {
        for (let tx = 0; tx < TAZ_GRID; tx++) {
          arr.push({
            tazX: tx,
            tazY: ty,
            workers: 0,
            jobs: 0,
            freightOut: 0,
            homeAnchor: null,
            jobAnchor: null,
            transitScore: 0,
            cordonTier: 'off',
            curbParkingSupply: 0,
            offStreetParkingSupply: 0,
            parkingDemand: 0,
            parkingFeeSum: 0,
            parkingFeeCount: 0,
            hx: 0,
            hy: 0,
            jx: 0,
            jy: 0,
            roads: [],
            demand: [],
            shops: 0,
            fun: 0,
            sx: 0,
            sy: 0,
            fx: 0,
            fy: 0,
            shopAnchor: null,
            funAnchor: null,
            shopDemand: [],
            funDemand: [],
            tourOrigins: 0,
            tourDests: 0,
            tox: 0,
            toy: 0,
            tdx: 0,
            tdy: 0,
            tourOriginAnchor: null,
            tourDestAnchor: null,
            tourOriginDemand: [],
            tourDestDemand: [],
            tourDemand: [],
          });
        }
      }
      tazByCiv.set(civId, arr);
    }
    return arr;
  };

  const scanDriveable: Tile[] = [];
  const drvStamp = nextDrvStamp();
  let sawMotorway = false;
  const transitStationCoords: Tile[] = [];
  const ownedByCiv = new Map<number, Tile[]>();
  for (const civ of state.civs) {
    if (civ.isAlive) ownedByCiv.set(civ.id, []);
  }

  let pedHash = 0x2545f491;
  // Fingerprint of the drivable network (what a cached idle route depends on to stay legal)
  let roadHash = 0x1b873593;
  const processSolverTile = (t: Tile): void => {
    if (t.structure === 'bike_share_dock') bikeDocks.push(t);
    if (
      t.structure === 'metro_station' ||
      hasSubwayStation(t) ||
      isViaductStation(t) ||
      t.structure === 'train_station' ||
      t.structure === 'grand_central' ||
      t.structure === 'grand_central_hall' ||
      t.structure === 'transit_hub' ||
      t.structure === 'ferry_transit_hub' ||
      t.structure === 'gondola_station' ||
      t.structure === 'funicular_station' ||
      t.structure === 'ferry_terminal' ||
      t.structure === 'transit_depot' ||
      t.structure === 'tour_bus_depot' ||
      t.manualStopKind !== undefined ||
      Boolean(t.hasBusStop) ||
      Boolean(t.hasTourBusStop)
    ) {
      transitStationCoords.push(t);
    }
    if (t.ownerCivId !== null) {
      const ownedArr = ownedByCiv.get(t.ownerCivId);
      if (ownedArr) ownedArr.push(t);
    }
    if (isDriveable(t)) {
      const dk = t.elevatedDeck;
      let rs = ((t.y * MAP_SIZE + t.x) << 3) ^ (roadStrId(t.structure) << 20) ^ (roadStrId(t.roadStyle) << 12);
      rs ^= ((t.roadDir ?? -1) + 2) << 1;
      rs ^= (t.level << 5) ^ ((t.diagEdges ?? 0) << 24) ^ (t.tunnelTube ? 0x40000000 : 0);
      if (t.noStreetParking || t.hasBusLane || t.intersectionControl) {
        rs = Math.imul(
          rs ^ ((t.noStreetParking ? 1 : 0) | (t.hasBusLane ? 2 : 0) | (roadStrId(t.intersectionControl) << 2)),
          0xc2b2ae35
        );
      }
      if (dk) rs ^= (roadStrId(dk.kind) << 16) ^ (((dk.roadDir ?? -1) + 2) << 9) ^ (((dk.rampConnectDir ?? -1) + 2) << 6) ^ 0x20000000;
      roadHash = (Math.imul(roadHash ^ rs, 0x85ebca6b) + 0x27d4eb2f) | 0;
      scanDriveable.push(t);
      DRV_STAMP_BUF[t.y * MAP_SIZE + t.x] = drvStamp;
      if (!sawMotorway && (t.roadStyle === 'highway' || t.roadStyle === 'highway_elevated' || t.elevatedDeck?.kind === 'highway' || isConnectorTile(t))) {
        sawMotorway = true;
      }
    }
    if (t.structure === 'none') return;
    // Fingerprint of the pedestrian network (walk class, bike lanes, diagonal links) for the walk cache
    const pc = PED_CANDIDATE.has(t.structure) || (t.sunkenHighway && t.parkCapStyle) ? pedestrianWalkClass(t) : 0;
    if (pc !== 0) {
      const sig =
        ((t.y * MAP_SIZE + t.x) << 7) ^
        (pc |
          (t.roadStyle === 'bike_green' ? 8 : 0) |
          (t.hasBikeLane ? 16 : 0) |
          (t.sunkenHighway ? 32 : 0) |
          (t.parkCapStyle ? 64 : 0) |
          (t.hasWideSidewalks ? 128 : 0)) ^
        ((t.diagEdges ?? 0) << 28);
      pedHash = (Math.imul(pedHash ^ sig, 0x9e3779b1) + 0x7f4a7c15) | 0;
    }
    if (t.structure === 'parking_garage' && isMultiTilePrimary(t)) garageCoords.push(t);
    if (t.structure === 'freight_depot' && isMultiTilePrimary(t)) freightDepots.push(t);
    if (t.structure === 'cargo_seaport' || t.structure === 'emporium' || t.structure === 'grand_central' || t.structure === 'grand_central_hall') {
      freightSinks.push(t);
    }

    if (t.ownerCivId === null) return;
    const list = ensureTazList(t.ownerCivId);
    const taz = list[((t.y / TAZ_CELL) | 0) * TAZ_GRID + ((t.x / TAZ_CELL) | 0)];
    if (t.districtId != null) {
      const distObj = activeDistrictById.get(t.districtId);
      const dTier = distObj?.congestionTier;
      if (dTier && dTier !== 'off') {
        taz.cordonTier = getHigherCongestionTier(taz.cordonTier, dTier);
      }
      if (distObj && t.structure !== 'road' && t.structure !== 'bridge') {
        const feeG = effectiveParkingFeeGold(distObj, t.structure === 'parking_garage' ? t : null);
        taz.parkingFeeSum += feeG;
        taz.parkingFeeCount++;
      }
      taz.offStreetParkingSupply += buildingBaseParkingStalls(t, Boolean(distObj?.policies?.noParkingMinimums));
    } else {
      if (t.structure === 'parking_garage' && t.parkingFee !== undefined) {
        taz.parkingFeeSum += t.parkingFee;
        taz.parkingFeeCount++;
      }
      taz.offStreetParkingSupply += buildingBaseParkingStalls(t, false);
    }
    if (t.structure === 'parking_garage' && isMultiTilePrimary(t)) {
      taz.offStreetParkingSupply += garageCapacityStalls(t);
    }
    if (isDriveable(t)) {
      taz.curbParkingSupply += curbStallsForRoadTile(t);
    }
    if (activeCongestionOrdByCiv.get(t.ownerCivId)) {
      taz.cordonTier = getHigherCongestionTier(taz.cordonTier, 'standard');
    }
    const tIdx = t.y * MAP_SIZE + t.x;
    if (isDriveable(t)) {
      if (isAnchorRoad(t)) taz.roads.push(tIdx);
      if ((t.transitCoverage ?? 0) > taz.transitScore) {
        taz.transitScore = t.transitCoverage ?? 0;
      }
    }
    const zCat = getStructureZoneCategory(t.structure);
    if (zCat === 'mixed') {
      const lv = Math.max(1, t.level);
      const rawWorkers = lv * (t.zoneDensity ?? 1) * 4;
      const onSiteJobs =
        t.structure === 'mixed_tower' ? lv * 6 : t.structure === 'mixed_block' ? lv * 4 : lv * 2;
      const externalWorkers = Math.max(0, rawWorkers - onSiteJobs * 0.85) * 0.72;
      if (externalWorkers > 0) {
        taz.workers += externalWorkers;
        taz.hx += t.x * externalWorkers;
        taz.hy += t.y * externalWorkers;
        taz.demand.push(tIdx, externalWorkers, 0);
      }
      taz.jobs += onSiteJobs;
      taz.jx += t.x * onSiteJobs;
      taz.jy += t.y * onSiteJobs;
      taz.demand.push(tIdx, onSiteJobs, 1);
      taz.shops += onSiteJobs;
      taz.sx += t.x * onSiteJobs;
      taz.sy += t.y * onSiteJobs;
      taz.shopDemand.push(tIdx, onSiteJobs, 1);
      const fw = onSiteJobs * 0.4;
      taz.fun += fw;
      taz.fx += t.x * fw;
      taz.fy += t.y * fw;
      taz.funDemand.push(tIdx, fw, 1);
      const rtw = onSiteJobs * 0.55;
      taz.tourDests += rtw;
      taz.tdx += t.x * rtw;
      taz.tdy += t.y * rtw;
      taz.tourDestDemand.push(tIdx, rtw, 1);
      taz.tourDemand.push(tIdx, rtw, 1);
    } else if (zCat === 'residential' || t.structure === 'loft_apartments' || t.structure === 'eco_arcology') {
      const w =
        t.structure === 'eco_arcology'
          ? 40
          : t.structure === 'loft_apartments'
            ? 12
            : t.level * (t.zoneDensity ?? 1) * 4;
      taz.workers += w;
      taz.hx += t.x * w;
      taz.hy += t.y * w;
      taz.demand.push(tIdx, w, 0);
    } else if (zCat === 'commercial') {
      const w = t.level * 5;
      taz.jobs += w;
      taz.jx += t.x * w;
      taz.jy += t.y * w;
      taz.demand.push(tIdx, w, 1);
      if (t.structure !== 'office_tower' && t.structure !== 'bank') {
        // Shops draw errands; the restaurants and cafes among them draw a little of the evening crowd too
        taz.shops += w;
        taz.sx += t.x * w;
        taz.sy += t.y * w;
        taz.shopDemand.push(tIdx, w, 1);
        const fw = t.structure === 'tavern' ? w * 0.8 : w * 0.25;
        taz.fun += fw;
        taz.fx += t.x * fw;
        taz.fy += t.y * fw;
        taz.funDemand.push(tIdx, fw, 1);
        const rtw =
          t.structure === 'department_store' ||
          t.structure === 'emporium' ||
          t.structure === 'boutique_arcade'
            ? w * 1.15
            : w * 0.55;
        taz.tourDests += rtw;
        taz.tdx += t.x * rtw;
        taz.tdy += t.y * rtw;
        taz.tourDestDemand.push(tIdx, rtw, 1);
        taz.tourDemand.push(tIdx, rtw, 1);
      }
    } else if (isNightlifeVenue(t.structure)) {
      // Clubs, bars and casinos are not RCI jobs, but after dark the whole city makes trips to them: their pull
      // swells with the night factor, so the roads and transit lines toward a neon district carry the evening crowd.
      if (isMultiTilePrimary(t) && t.buildProgress >= 100 && t.powered !== false) {
        const w = nightlifeTripWeight(t.structure, nightMods.nightFactor);
        taz.jobs += w;
        taz.jx += t.x * w;
        taz.jy += t.y * w;
        taz.demand.push(tIdx, w, 1);
        taz.fun += w;
        taz.fx += t.x * w;
        taz.fy += t.y * w;
        taz.funDemand.push(tIdx, w, 1);
        const ntw = w * 1.1;
        taz.tourDests += ntw;
        taz.tdx += t.x * ntw;
        taz.tdy += t.y * ntw;
        taz.tourDestDemand.push(tIdx, ntw, 1);
        taz.tourDemand.push(tIdx, ntw, 1);
      }
    } else if (t.structure === 'park') {
      // Parks pull a daytime and evening crowd (the park styles all share the one structure)
      const w = 2 * Math.max(1, t.level);
      taz.fun += w;
      taz.fx += t.x * w;
      taz.fy += t.y * w;
      taz.funDemand.push(tIdx, w, 1);
    } else if (zCat === 'industrial' || t.structure === 'farm' || t.structure === 'mine' || t.structure === 'lumber_camp') {
      const w = t.level * 4;
      taz.jobs += w;
      taz.jx += t.x * w;
      taz.jy += t.y * w;
      taz.demand.push(tIdx, w, 1);
      taz.freightOut += t.level * 6;
    }

    // Sightseeing, theme park, cultural landmarks & tourism gateway/lodging origins
    if (isMultiTilePrimary(t) && t.buildProgress >= 100) {
      const attrW = touristAttractionWeight(t.structure, Math.max(1, t.level), seasonWave);
      if (attrW > 0) {
        const sz = getMultiTileSize(t);
        const area = Math.max(1, sz.w * sz.h);
        const cx = t.x + (sz.w - 1) * 0.5;
        const cy = t.y + (sz.h - 1) * 0.5;
        taz.fun += attrW;
        taz.fx += cx * attrW;
        taz.fy += cy * attrW;
        taz.tourDests += attrW;
        taz.tdx += cx * attrW;
        taz.tdy += cy * attrW;
        const perCell = attrW / area;
        for (let dy = 0; dy < sz.h; dy++) {
          for (let dx = 0; dx < sz.w; dx++) {
            const cIdx = (t.y + dy) * MAP_SIZE + (t.x + dx);
            taz.funDemand.push(cIdx, perCell, 1);
            taz.tourDestDemand.push(cIdx, perCell, 1);
            taz.tourDemand.push(cIdx, perCell, 1);
          }
        }
      }
      const origW = touristOriginWeight(t.structure, Math.max(1, t.level));
      if (origW > 0) {
        const sz = getMultiTileSize(t);
        const area = Math.max(1, sz.w * sz.h);
        const cx = t.x + (sz.w - 1) * 0.5;
        const cy = t.y + (sz.h - 1) * 0.5;
        taz.tourOrigins += origW;
        taz.tox += cx * origW;
        taz.toy += cy * origW;
        const perCell = origW / area;
        for (let dy = 0; dy < sz.h; dy++) {
          for (let dx = 0; dx < sz.w; dx++) {
            const cIdx = (t.y + dy) * MAP_SIZE + (t.x + dx);
            taz.tourOriginDemand.push(cIdx, perCell, 0);
            taz.tourDemand.push(cIdx, perCell, 0);
          }
        }
      }
    }

    // Stationary industrial / power / aviation / transit / nightlife acoustic emissions
    const idx = t.y * MAP_SIZE + t.x;
    if (t.structure === 'factory' || t.structure === 'power_plant' || t.structure === 'spaceport') {
      NOISE_BUF[idx] = Math.max(NOISE_BUF[idx], t.structure === 'spaceport' ? 88 : 68);
    } else if (t.structure === 'international_airport') {
      NOISE_BUF[idx] = Math.max(NOISE_BUF[idx], 78);
    } else if (t.structure === 'regional_airport') {
      NOISE_BUF[idx] = Math.max(NOISE_BUF[idx], 64);
    } else if (t.structure === 'rail_track' || t.elevatedDeck?.kind === 'el_rail') {
      NOISE_BUF[idx] = Math.max(NOISE_BUF[idx], t.tunnelTube ? 14 : 46);
    }
    const isBarOrTavern =
      t.structure === 'tavern' || t.structure === 'cocktail_bar' || t.structure === 'taproom';
    if (t.powered && t.buildProgress >= 80 && (isNightlifeVenue(t.structure) || isBarOrTavern)) {
      const dist = t.districtId != null ? activeDistrictById.get(t.districtId) : undefined;
      const inNightlifeZone = Boolean(dist?.policies.nightlifeZone);
      if (inNightlifeZone || isNightlifeVenue(t.structure)) {
        const radius = inNightlifeZone ? 5 : 3;
        const basePeak = (inNightlifeZone ? 38 : 24) * (0.7 + 0.5 * nightMods.nightFactor);
        const minY = Math.max(0, t.y - radius);
        const maxY = Math.min(MAP_SIZE - 1, t.y + radius);
        const minX = Math.max(0, t.x - radius);
        const maxX = Math.min(MAP_SIZE - 1, t.x + radius);
        for (let ny = minY; ny <= maxY; ny++) {
          for (let nx = minX; nx <= maxX; nx++) {
            const d = Math.hypot(nx - t.x, ny - t.y);
            if (d > radius) continue;
            const nVal = basePeak * (1 - d / (radius + 1));
            const nIdx = ny * MAP_SIZE + nx;
            if (nVal > NOISE_BUF[nIdx]) NOISE_BUF[nIdx] = nVal;
          }
        }
      }
    }
  };

  if (scanTilesOpt) {
    for (let i = 0; i < scanTilesOpt.length; i++) {
      processSolverTile(scanTilesOpt[i]);
    }
  } else {
    for (let y = 0; y < MAP_SIZE; y++) {
      const row = tiles[y];
      for (let x = 0; x < MAP_SIZE; x++) {
        processSolverTile(row[x]);
      }
    }
  }
  activeMaxSpeed = sawMotorway ? MAX_ROAD_SPEED : MAX_SURFACE_SPEED;
  if (pedHash !== walkCacheHash || tiles !== walkCacheTiles) {
    WALK_CACHE.clear();
    walkCacheHash = pedHash;
    walkCacheTiles = tiles;
  }
  if (roadHash !== idleRouteHash || tiles !== idleRouteTiles) {
    IDLE_ROUTE_CACHE.clear();
    idleRouteHash = roadHash;
    idleRouteTiles = tiles;
  }

  // Road networks (undirected connectivity): a pair on two different networks is unreachable without a search
  const compStamp = labelRoadComponents(tiles, scanDriveable, drvStamp);
  const compOf = (idx: number): number => (COMP_STAMP_BUF[idx] === compStamp ? COMP_BUF[idx] : -1);
  /**
   * The road a zone's homes (isJob 0) or jobs (1) use: among the roads next to its demand buildings, the network that
   * serves most of that demand, and on it the tile closest to the demand-weighted centroid. Falls back to the zone's
   * own road nearest the centroid when no building touches a road.
   */
  const pickAnchor = (taz: TazNode, isJob: number, cx: number, cy: number, src?: number[]): Coord | null => {
    const tally = new Map<number, number>();
    const cand: number[] = [];
    const dm = src ?? taz.demand;
    for (let i = 0; i < dm.length; i += 3) {
      if (dm[i + 2] !== isJob) continue;
      const bi = dm[i];
      const bx = bi % MAP_SIZE;
      const by = (bi / MAP_SIZE) | 0;
      for (let k = 0; k < 4; k++) {
        const nx = bx + SHORTEST_DIRS[k][0];
        const ny = by + SHORTEST_DIRS[k][1];
        if (nx < 0 || ny < 0 || nx >= MAP_SIZE || ny >= MAP_SIZE) continue;
        const ni = ny * MAP_SIZE + nx;
        if (DRV_STAMP_BUF[ni] !== drvStamp || !isAnchorRoad(tiles[ny][nx])) continue;
        const c = compOf(ni);
        tally.set(c, (tally.get(c) ?? 0) + dm[i + 1]);
        cand.push(ni);
      }
    }
    let bestComp = -1;
    let bestW = -1;
    tally.forEach((w, c) => {
      if (w > bestW) {
        bestW = w;
        bestComp = c;
      }
    });
    const pool = cand.length > 0 ? cand : taz.roads;
    let best = -1;
    let bestD = Infinity;
    for (let i = 0; i < pool.length; i++) {
      const ri = pool[i];
      if (cand.length > 0 && compOf(ri) !== bestComp) continue;
      const dx = (ri % MAP_SIZE) - cx;
      const dy = ((ri / MAP_SIZE) | 0) - cy;
      const d = dx * dx + dy * dy;
      if (d < bestD) {
        bestD = d;
        best = ri;
      }
    }
    return best >= 0 ? { x: best % MAP_SIZE, y: (best / MAP_SIZE) | 0 } : null;
  };
  tazByCiv.forEach((list) => {
    for (const taz of list) {
      if (taz.workers > 0) taz.homeAnchor = pickAnchor(taz, 0, taz.hx / taz.workers, taz.hy / taz.workers);
      if (taz.jobs > 0) taz.jobAnchor = pickAnchor(taz, 1, taz.jx / taz.jobs, taz.jy / taz.jobs);
      if (taz.shops > 0) taz.shopAnchor = pickAnchor(taz, 1, taz.sx / taz.shops, taz.sy / taz.shops, taz.shopDemand);
      if (taz.fun > 0) taz.funAnchor = pickAnchor(taz, 1, taz.fx / taz.fun, taz.fy / taz.fun, taz.funDemand);
      if (taz.tourOrigins > 0) {
        taz.tourOriginAnchor = pickAnchor(
          taz,
          0,
          taz.tox / taz.tourOrigins,
          taz.toy / taz.tourOrigins,
          taz.tourOriginDemand
        );
      }
      if (taz.tourDests > 0) {
        taz.tourDestAnchor = pickAnchor(
          taz,
          1,
          taz.tdx / taz.tourDests,
          taz.tdy / taz.tourDests,
          taz.tourDestDemand
        );
      }
    }
  });

  for (const g of garageCoords) {
    const gSz = getMultiTileSize(g);
    const capRad = getGarageCaptureRadius(g);
    const capRadSq = capRad * capRad;
    let nearbyStations = 0;
    for (const s of transitStationCoords) {
      if (s.ownerCivId !== g.ownerCivId || !isMultiTilePrimary(s)) continue;
      if (distSqToFootprint(s.x, s.y, g.x, g.y, gSz.w, gSz.h) <= capRadSq) {
        nearbyStations++;
      }
    }
    if (nearbyStations === 0) {
      for (let li = 0; li < state.transitLines.length; li++) {
        const tl = state.transitLines[li];
        if (tl.civId !== g.ownerCivId || (tl.mode === 'ferry' && !isFerryLineOperational(tiles, tl, state.civs))) {
          continue;
        }
        if (
          distSqToFootprint(tl.from.x, tl.from.y, g.x, g.y, gSz.w, gSz.h) <= capRadSq ||
          distSqToFootprint(tl.to.x, tl.to.y, g.x, g.y, gSz.w, gSz.h) <= capRadSq ||
          (tl.stops && tl.stops.some((st) => distSqToFootprint(st.x, st.y, g.x, g.y, gSz.w, gSz.h) <= capRadSq))
        ) {
          nearbyStations++;
        }
      }
    }
    const baseOcc = nearbyStations > 0 ? Math.min(96, 38 + nearbyStations * 22 + (g.trafficLoad ?? 20) * 0.4) : 14;
    const occPct = Math.round(baseOcc);
    g.parkingOccupancyPct = occPct;
    if (gSz.w > 1 || gSz.h > 1) {
      for (let dy = 0; dy < gSz.h; dy++) {
        for (let dx = 0; dx < gSz.w; dx++) {
          const cell = tiles[g.y + dy]?.[g.x + dx];
          if (cell && cell.structure === 'parking_garage') cell.parkingOccupancyPct = occPct;
        }
      }
    }
  }

  // Per-civ 2-Iteration BPR/MSA Multi-Modal OD Assignment
  for (const civ of state.civs) {
    if (!civ.isAlive) continue;
    const tazList = ensureTazList(civ.id);
    const activeOrigins = tazList
      .filter((z) => z.workers > 0 && z.homeAnchor)
      .sort((a, b) => b.workers - a.workers)
      .slice(0, MAX_ORIGIN_ZONES);
    const activeDests = tazList.filter((z) => z.jobs > 0 && z.jobAnchor);
    const shopDests = tazList.filter((z) => z.shops > 0 && z.shopAnchor);
    const funDests = tazList.filter((z) => z.fun > 0 && z.funAnchor);

    const civLines = state.transitLines.filter(
      (l) => l.civId === civ.id && (l.mode !== 'ferry' || isFerryLineOperational(tiles, l, state.civs))
    );
    const civActiveGarages = garageCoords.filter(
      (g) => g.ownerCivId === civ.id && (g.parkingOccupancyPct ?? 0) >= 35
    );
    const civGarages = civActiveGarages.length;
    const civFreightDepots = freightDepots.filter((d) => d.ownerCivId === civ.id);
    const hasRailSinks = freightSinks.some((s) => s.ownerCivId === civ.id);

    // Evaluate per-line transit economics (headway, hub/garage transfer bonus, schedule, crowding)
    const lineEconMap = new Map<string, TransitLineEconomicsResult>();
    const econCtx = {
      tiles,
      dayTime: state.dayTime,
      rushPhase: rushWindow.id,
      isNight: nightMods.isNight,
      tourismVisitors: civ.tourism?.visitorsTotal ?? 0,
      civ,
      season: state.season,
      activeGarages: civActiveGarages,
    };
    const applyEcon = (line: TransitLine, econ: TransitLineEconomicsResult): void => {
      lineEconMap.set(line.id, econ);
      line.schedule = econ.schedule;
      line.headwayMin = econ.headwayMin;
      line.stationTransferBonus = econ.stationTransferBonus;
      line.overcrowded = econ.overcrowded;
      line.peakLoadPct = econ.peakLoadPct;
      line.fareRevenue = econ.fareRevenue;
      line.operatingCost = econ.operatingCost;
    };
    const pLines: LineInfo[] = [];
    const aerialVirtualMap = new Map<string, (typeof state.aerialLines extends Array<infer U> | undefined ? U : never)>();
    let hasRail = false;
    let hasFreightRail = false;
    for (let li = 0; li < civLines.length; li++) {
      const line = civLines[li];
      const econ = evaluateTransitLineEconomics(line, econCtx);
      applyEcon(line, econ);
      if (line.mode === 'rail' || line.mode === 'el_rail' || line.mode === 'hsr') hasRail = true;
      if (line.mode === 'freight_rail' || line.serviceKind === 'freight') {
        hasFreightRail = true;
        line.tripRiders = undefined;
        line.stopBoardings = undefined;
        continue;
      }
      pLines.push(buildLineInfo(line, econ, nightMods.isNight, tiles));
    }
    if (Array.isArray(state.aerialLines)) {
      for (const al of state.aerialLines) {
        if (al.ownerCivId !== civ.id) continue;
        const tA = tiles[al.from.y]?.[al.from.x];
        const tB = tiles[al.to.y]?.[al.to.x];
        if (!tA || !tB || tA.buildProgress < 80 || tB.buildProgress < 80 || tA.powered === false || tB.powered === false || al.windHold) {
          al.riders = 0;
          al.fareRevenue = 0;
          al.operatingCost = 0;
          al.peakLoadPct = 0;
          al.overcrowded = false;
          al.headwayMin = 0;
          continue;
        }
        const modeSpec = AERIAL_MODE_SPECS[al.kind] ?? AERIAL_MODE_SPECS.gondola;
        const vLine: TransitLine = {
          id: al.id,
          civId: civ.id,
          name: al.name,
          color: al.color,
          from: al.from,
          to: al.to,
          mode: 'gondola',
          fleetSize: al.cabins,
          capacityLevel: al.capacityLevel ?? 1,
          fareTier: al.fareTier ?? 'standard',
          riders: al.riders ?? 0,
          stops: [],
        };
        aerialVirtualMap.set(vLine.id, al);
        const econ = evaluateTransitLineEconomics(vLine, { ...econCtx, capacityOverride: modeSpec.capPerCabin } as Parameters<typeof evaluateTransitLineEconomics>[1]);
        const li = buildLineInfo(vLine, econ, nightMods.isNight, tiles);
        li.minPerTile = modeSpec.minutesPerTile;
        pLines.push(li);
      }
    }
    const nL = pLines.length;
    const transfers = buildTransferTable(pLines, tiles);
    const bikeShareCov = computeBikeShareCoverage(tiles, civ.id, bikeDocks);
    const bikesAvailable = civ.era >= BIKE_MIN_ERA;

    // Per trip purpose (TRIP_PURPOSES order; 0 = work, the commute every headline figure still describes)
    const modeSumsP: Array<Record<CommuteMode, number>> = TRIP_PURPOSES.map(() => emptyModeSplit());
    const modeSums = modeSumsP[0];
    const tripsP = new Float64Array(PURPOSE_COUNT);
    const minP = new Float64Array(PURPOSE_COUNT);
    const unreachP = new Float64Array(PURPOSE_COUNT);
    const distP = new Float64Array(PURPOSE_COUNT);
    let longTripSum = 0;
    let shortTripSum = 0;
    let anyTripSum = 0;
    let parkAndRideTransfers = 0;
    for (let gi = 0; gi < civActiveGarages.length; gi++) {
      parkAndRideTransfers += Math.round(getGarageParkAndRideTransfers(civActiveGarages[gi]));
    }
    const civFlows = new Map<string, SimulatedOdFlow[]>();

    /*
     * Pair each origin zone's homes with the job zones they actually commute to, nearest first: every zone with jobs
     * (the origin's own included) is weighted jobs x exp(-d / 18), and the origin's workers are split over the
     * heaviest destinations until they cover 90% of that weight (at most 6). Trips are conserved: one per worker.
     */
    interface OdPair {
      orig: TazNode;
      dst: TazNode;
      /** Index into TRIP_PURPOSES: why these trips are made. */
      purpose: number;
      /** The road tile the trips end on (the destination zone's job, shop or entertainment anchor). */
      anchor: Coord;
      trips: number;
      distTiles: number;
      /** Under 2 tiles apart: they just walk. */
      walkOnly: boolean;
      /** Origin and destination roads lie on the same road network. */
      roadLinked: boolean;
      /** Walk along the pedestrian graph (tiles; Infinity past PED_SEARCH_TILES) and the part of it on bike lanes / wide sidewalks. */
      walkTiles: number;
      greenTiles: number;
      wideTiles: number;
      /** Best transit option per mode (null: no line covers both ends). */
      transit: TransitOptions | null;
    }
    // Stop catchments measured per demand building: for every zone (homes and jobs apart) and line, the covered
    // share of the zone's demand, its mean walk and the stops it uses
    // Reused while the pedestrian network, the lines' stops and the zones' demand are all unchanged
    let zoneAccess: ZoneAccess | null = null;
    if (nL > 0) {
      let key = pedHash;
      const mix = (v: number): void => {
        key = (Math.imul(key ^ v, 0x85ebca6b) + 0x27d4eb2f) | 0;
      };
      for (const L of pLines) {
        mix(Math.round(L.catchment * 100));
        for (let k = 0; k < L.stops.length; k++) {
          mix(L.stops[k]);
          mix(Math.round(L.stopCatchments[k] * 100));
          const fp = L.stopFootprints[k];
          mix((fp.ox << 16) ^ (fp.oy << 8) ^ (fp.w << 4) ^ fp.h ^ (fp.level << 24));
        }
      }
      for (const z of tazList) {
        const dm = z.demand;
        for (let i = 0; i < dm.length; i++) mix(Math.round(dm[i] * 16));
      }
      const cached = ZONE_ACCESS_CACHE.get(civ.id);
      if (cached && cached.key === key && cached.tiles === tiles && cached.nLines === nL) {
        zoneAccess = cached.access;
      } else {
        zoneAccess = buildZoneAccess(
          tiles,
          pLines,
          (z) => (tazList[z].demand.length > 0 ? tazList[z].demand : null),
          tazList.length,
          TAZ_GRID,
          TAZ_CELL
        );
        ZONE_ACCESS_CACHE.set(civ.id, { key, tiles, nLines: nL, access: zoneAccess });
      }
    }
    const zoneIdxOf = (z: TazNode): number => z.tazY * TAZ_GRID + z.tazX;
    const pairsByOrigin: OdPair[][] = [];
    // Destination zones per attractor, and the anchor a purpose's trips end on
    const destPool = (a: 'jobs' | 'shops' | 'fun'): TazNode[] => (a === 'jobs' ? activeDests : a === 'shops' ? shopDests : funDests);
    const attractionOf = (z: TazNode, a: 'jobs' | 'shops' | 'fun'): number => (a === 'jobs' ? z.jobs : a === 'shops' ? z.shops : z.fun);
    const anchorOfZone = (z: TazNode, a: 'jobs' | 'shops' | 'fun'): Coord =>
      (a === 'jobs' ? z.jobAnchor : a === 'shops' ? z.shopAnchor : z.funAnchor)!;
    for (let oi = 0; oi < activeOrigins.length; oi++) {
      const orig = activeOrigins[oi];
      const oa = orig.homeAnchor!;
      const oIdx = oa.y * MAP_SIZE + oa.x;
      const oComp = compOf(oIdx);
      const pairs: OdPair[] = [];
      for (let pi = 0; pi < PURPOSE_COUNT; pi++) {
        const def = TRIP_PURPOSE_DEFS[TRIP_PURPOSES[pi]];
        const pool = destPool(def.attractor);
        const ranked: Array<{ dst: TazNode; w: number; d: number }> = [];
        let totalW = 0;
        // A long trip goes to the far half of the city from here: at least LONG_HAUL_FLOOR_TILES, at most
        // LONG_HAUL_MIN_TILES, so a compact city still has long trips (just shorter ones)
        let longMin = LONG_HAUL_MIN_TILES;
        if (def.id === 'longhaul') {
          let far = 0;
          for (let di = 0; di < pool.length; di++) {
            const fa = anchorOfZone(pool[di], def.attractor);
            far = Math.max(far, Math.hypot(fa.x - oa.x, fa.y - oa.y));
          }
          longMin = Math.min(LONG_HAUL_MIN_TILES, Math.max(LONG_HAUL_FLOOR_TILES, far * 0.5));
        }
        for (let di = 0; di < pool.length; di++) {
          const dst = pool[di];
          const da = anchorOfZone(dst, def.attractor);
          const d = Math.hypot(da.x - oa.x, da.y - oa.y);
          // A far trip is never to the next block
          if (def.id === 'longhaul' && d < longMin) continue;
          const w = attractionOf(dst, def.attractor) * Math.exp(-d / def.decayTiles);
          if (w <= 0) continue;
          ranked.push({ dst, w, d });
          totalW += w;
        }
        ranked.sort((a, b) => b.w - a.w);
        const chosen: typeof ranked = [];
        let cumW = 0;
        for (let k = 0; k < ranked.length && chosen.length < def.maxDests; k++) {
          chosen.push(ranked[k]);
          cumW += ranked[k].w;
          if (cumW >= totalW * DEST_WEIGHT_COVER) break;
        }
        for (const c of chosen) {
          const trips = Math.round((orig.workers * def.rate * c.w) / Math.max(1e-9, cumW));
          if (trips <= 0) continue;
          const da = anchorOfZone(c.dst, def.attractor);
          const dComp = compOf(da.y * MAP_SIZE + da.x);
          pairs.push({
            orig,
            dst: c.dst,
            purpose: pi,
            anchor: da,
            trips,
            distTiles: c.d,
            walkOnly: c.d < 2,
            roadLinked: oComp >= 0 && oComp === dComp,
            walkTiles: Infinity,
            greenTiles: 0,
            wideTiles: 0,
            transit: null,
          });
        }
      }
      pairsByOrigin.push(pairs);

      // One pedestrian search per origin (the walk to every destination), reused while the pedestrian network is
      // unchanged: repeated evaluations (AI, advisors) mostly see the same anchors
      if (pairs.length === 0) continue;
      let searched = false;
      for (const pr of pairs) {
        // Walking is 4-connected, so the walk is never shorter than the straight line (+1 for the nearest-neighbour
        // fallback): past the pedestrian search radius it is Infinity without a lookup or a cache entry
        if (pr.distTiles > PED_SEARCH_TILES + 1) continue;
        const da = pr.anchor;
        const dIdx = da.y * MAP_SIZE + da.x;
        const key = oIdx * TOTAL_TILES + dIdx;
        const hit = WALK_CACHE.get(key);
        if (hit) {
          pr.walkTiles = hit[0];
          pr.greenTiles = hit[1];
          pr.wideTiles = hit[2];
          continue;
        }
        if (!searched) {
          computeWalkField(tiles, oIdx, PED_SEARCH_TILES);
          searched = true;
        }
        pr.walkTiles = walkFieldDistNear(dIdx);
        pr.greenTiles = walkFieldGreenDist(dIdx);
        pr.wideTiles = walkFieldWideDist(dIdx);
        if (WALK_CACHE.size < WALK_CACHE_MAX) WALK_CACHE.set(key, [pr.walkTiles, pr.greenTiles, pr.wideTiles]);
      }
      if (zoneAccess) {
        const oAcc = zoneAccess.home[zoneIdxOf(orig)];
        for (const pr of pairs) {
          if (pr.walkOnly || pr.distTiles < TRANSIT_MIN_TILES) continue;
          if (pr.purpose !== 0 && pr.trips < TRANSIT_MIN_MINOR_TRIPS) continue;
          const dAcc = zoneAccess.job[zoneIdxOf(pr.dst)];
          pr.transit = bestTransitOptions(pLines, transfers, oAcc, dAcc, pr.distTiles, civGarages > 0);
        }
      }
    }

    // Transit (and park-and-ride) trips per line option, for line ridership and overcrowding
    const recs: TransitRec[] = [];
    const gc = new Float64Array(N_MODES);
    const tm = new Float64Array(N_MODES);
    const sh = new Float64Array(N_MODES);
    const cv = new Float64Array(N_MODES);
    const shNc = new Float64Array(N_MODES);
    const hasStreetTransit = pLines.some((L) => L.streetRunning);

    // Incremental assignment over ASSIGN_SLICES: each slice of demand is routed around the road congestion (CAR_VOL /
    // HWY_VOL) and line crowding the earlier slices built up; the last slice also records the per-pair flows
    const lastIter = ASSIGN_SLICES.length - 1;
    const routesByOrigin: Array<Array<RouteResult | null>> = [];
    const lineLoad = new Float64Array(nL);
    const crowdMin = new Float64Array(nL);
    let assignedFrac = 0;
    for (let iter = 0; iter <= lastIter; iter++) {
      const msaStep = ASSIGN_SLICES[iter];
      if (hasStreetTransit) updateLineDelays(tiles, pLines);
      // A line already loaded past what its fleet carries for the demand assigned so far makes riders wait for a
      // later vehicle: one more headway per extra full load
      if (assignedFrac > 0) {
        for (let li = 0; li < nL; li++) {
          const cap = pLines[li].econ.tripCapacity * assignedFrac;
          const ratio = cap > 0 ? lineLoad[li] / cap : lineLoad[li] > 0 ? Infinity : 0;
          crowdMin[li] = ratio > 1 ? Math.min(CROWD_MAX_EXTRA_MIN, 2 * pLines[li].waitMin * (ratio - 1)) : 0;
        }
      }
      for (let oi = 0; oi < pairsByOrigin.length; oi++) {
        const pairs = pairsByOrigin[oi];
        if (pairs.length === 0) continue;
        const orig = pairs[0].orig;
        const oa = orig.homeAnchor!;
        const oIdx = oa.y * MAP_SIZE + oa.x;

        // One A* from this origin to every road-linked near destination at once; the long-haul destinations (far
        // across the city) get their own search so their distance never sets the budget or the search area of the
        // near goals
        const goalTiles: number[] = [];
        const goalOf: number[] = new Array(pairs.length).fill(-1);
        const goalFar: boolean[] = [];
        // Purposes off the road this phase load nothing: their routes are searched once and only re-timed after that
        const goalIdle: boolean[] = [];
        for (let pi = 0; pi < pairs.length; pi++) {
          const pr = pairs[pi];
          if (pr.walkOnly || !pr.roadLinked) continue;
          const da = pr.anchor;
          goalOf[pi] = goalTiles.length;
          goalTiles.push(da.y * MAP_SIZE + da.x);
          goalFar.push(pr.purpose === LONGHAUL_PURPOSE);
          goalIdle.push(purposeIntensity(TRIP_PURPOSES[pr.purpose], rushWindow.id) < IDLE_PURPOSE_INTENSITY);
        }
        let routes: Array<RouteResult | null> = new Array(goalTiles.length).fill(null);
        // Later slices reuse each route while congestion has barely slowed it (see ROUTE_REUSE_SLACK) and search
        // again only for the destinations whose routes did slow
        const prevRoutes = iter > 0 ? routesByOrigin[oi] : undefined;
        const searchSlots: number[] = [];
        if (prevRoutes !== undefined && prevRoutes.length === goalTiles.length) {
          for (let g = 0; g < prevRoutes.length; g++) {
            const r = prevRoutes[g];
            if (!r) continue; // unreachable stays unreachable: congestion never connects roads
            const now = routeTimeNow(r);
            const searched = r.searchedTime ?? r.travelTimeCost;
            if (!goalIdle[g] && now > searched * ROUTE_REUSE_SLACK + 1e-6) {
              searchSlots.push(g);
              continue;
            }
            routes[g] = { ...r, travelTimeCost: now, totalCost: r.totalCost + (now - r.travelTimeCost), searchedTime: searched };
          }
        } else {
          for (let g = 0; g < goalTiles.length; g++) {
            // A purpose off the road this phase: reuse its route from an earlier run while the network is unchanged
            const hit = goalIdle[g] ? IDLE_ROUTE_CACHE.get(oIdx * TOTAL_TILES + goalTiles[g]) : undefined;
            if (hit) {
              for (let n = 0; n < hit.nodes.length; n++) {
                const nodeTile = hit.nodes[n] >= UNDER_LAYER ? hit.nodes[n] - UNDER_LAYER : hit.nodes[n];
                if (RC_STAMP_BUF[nodeTile] !== roadCacheStamp) fillRoadCache(nodeTile, tiles[(nodeTile / MAP_SIZE) | 0][nodeTile % MAP_SIZE]);
              }
              const now = routeTimeNow(hit);
              routes[g] = { ...hit, travelTimeCost: now, totalCost: hit.totalCost + (now - hit.travelTimeCost), searchedTime: hit.searchedTime ?? hit.travelTimeCost };
              continue;
            }
            searchSlots.push(g);
          }
        }
        if (searchSlots.length > 0) {
          if (RC_STAMP_BUF[oIdx] !== roadCacheStamp) fillRoadCache(oIdx, tiles[oa.y][oa.x]);
          for (let far = 0; far < 2; far++) {
            const searchGoals: number[] = [];
            const slots: number[] = [];
            let maxGoalDist = 0;
            for (const g of searchSlots) {
              if (goalFar[g] !== (far === 1)) continue;
              const gi = goalTiles[g];
              searchGoals.push(gi);
              slots.push(g);
              const d = Math.hypot((gi % MAP_SIZE) - oa.x, ((gi / MAP_SIZE) | 0) - oa.y);
              if (d > maxGoalDist) maxGoalDist = d;
            }
            if (searchGoals.length === 0) continue;
            const ends = searchRoutes(tiles, [groundNodeOf(oIdx)], searchGoals, searchBudget(maxGoalDist));
            for (let g = 0; g < ends.length; g++) {
              const built = ends[g] >= 0 ? buildRoute(tiles, ends[g]) : null;
              routes[slots[g]] = built;
              if (built && goalIdle[slots[g]] && IDLE_ROUTE_CACHE.size < IDLE_ROUTE_CACHE_MAX) {
                IDLE_ROUTE_CACHE.set(oIdx * TOTAL_TILES + goalTiles[slots[g]], built);
              }
            }
          }
        }
        routesByOrigin[oi] = routes;

        for (let pi = 0; pi < pairs.length; pi++) {
          const pr = pairs[pi];
          const dst = pr.dst;
          const da = pr.anchor;
          const pairTrips = pr.trips;
          const distTiles = pr.distTiles;
          const weightedTrips = pairTrips * msaStep;
          const pIdx = pr.purpose;
          const purpose = TRIP_PURPOSES[pIdx];
          const ms = modeSumsP[pIdx];
          // How much of this purpose is on the road in the current phase (loads the roads; stats stay daily)
          const inten = purposeIntensity(purpose, rushWindow.id);

          if (pr.walkOnly) {
            // Across the street (or the same block): a two-minute walk, nothing on the roads
            ms.walk += weightedTrips;
            if (iter === lastIter) {
              tripsP[pIdx] += pairTrips;
              minP[pIdx] += pairTrips * 2;
              distP[pIdx] += pairTrips * distTiles;
              anyTripSum += pairTrips;
              shortTripSum += pairTrips;
              pushFlow(civFlows, {
                origin: oa,
                dest: da,
                category: PURPOSE_FLOW_CATEGORY[pIdx],
                purpose,
                primaryMode: 'walk',
                trips: pairTrips,
                travelMin: 2,
                path: [oa, da],
              });
            }
            continue;
          }

          const odRes = goalOf[pi] >= 0 ? routes[goalOf[pi]] : null;
          // Same network but the search budget ran out (a very winding route): drive it at an estimated detour
          const estimatedDrive = !odRes && pr.roadLinked;
          const roadReachable = Boolean(odRes) || estimatedDrive;

          const origAnchorDistId = tiles[oa.y][oa.x].districtId;
          const dstAnchorDistId = tiles[da.y][da.x].districtId;
          const origAnchorDist = origAnchorDistId != null ? activeDistrictById.get(origAnchorDistId) : undefined;
          const dstAnchorDist = dstAnchorDistId != null ? activeDistrictById.get(dstAnchorDistId) : undefined;
          let pairCordonTier = getHigherCongestionTier(orig.cordonTier, dst.cordonTier);
          if (origAnchorDist) {
            pairCordonTier = getHigherCongestionTier(pairCordonTier, effectiveDistrictCordonTier(origAnchorDist));
          }
          if (dstAnchorDist) {
            pairCordonTier = getHigherCongestionTier(pairCordonTier, effectiveDistrictCordonTier(dstAnchorDist));
          }
          const touchesPedCore = Boolean(
            origAnchorDist?.policies.pedestrianCore || dstAnchorDist?.policies.pedestrianCore
          );
          if (touchesPedCore) {
            pairCordonTier = getHigherCongestionTier(pairCordonTier, 'standard');
          }
          if (odRes) {
            pairCordonTier = getHigherCongestionTier(pairCordonTier, odRes.highestCordonTier);
          }
          if (activeCongestionOrdByCiv.get(civ.id)) {
            pairCordonTier = getHigherCongestionTier(pairCordonTier, 'standard');
          }
          const cordonTransitPush = getDistrictTransitUtilityBoost(pairCordonTier, rushWindow.id);
          const cordonCarDrag = getDistrictCarUtilityDrag(pairCordonTier, rushWindow.id);
          // Policy levers as minutes: cordon pricing pushes riders onto transit and adds a car penalty; well-served
          // zones (transit coverage, which the transit subsidy raises) make transit feel quicker
          const transitCreditMin =
            cordonTransitPush * CORDON_MIN_PER_UTIL + (orig.transitScore + dst.transitScore) * 0.005 * 0.5 * POLICY_MIN_PER_UTIL;

          // Generalized cost (minutes) and door-to-door time per mode; Infinity = mode not available for this trip
          gc.fill(Infinity);
          tm.fill(0);
          const carMin = odRes ? odRes.travelTimeCost * DRIVE_MIN_PER_TILE : distTiles * 1.3 * DRIVE_MIN_PER_TILE;
          if (pr.walkTiles <= MAX_WALK_TILES) {
            tm[M_WALK] = pr.walkTiles * WALK_MIN_PER_TILE;
            const wideBonusMin = Math.min(pr.walkTiles, pr.wideTiles) * WALK_MIN_PER_TILE * 0.2;
            gc[M_WALK] = Math.max(0.5, tm[M_WALK] - wideBonusMin - (touchesPedCore ? 1.6 * CORDON_MIN_PER_UTIL : 0));
          }
          const hasBikeShare =
            isTileInBikeShareCov(bikeShareCov, oa.x, oa.y) || isTileInBikeShareCov(bikeShareCov, da.x, da.y);
          if (bikesAvailable && pr.walkTiles <= BIKE_MAX_TILES) {
            const rideMin = BIKE_MIN_PER_TILE * (pr.walkTiles - (1 - BIKE_GREEN_FACTOR) * pr.greenTiles);
            tm[M_BIKE] = rideMin + (hasBikeShare ? BIKE_SHARE_FIXED_MIN : BIKE_FIXED_MIN);
            gc[M_BIKE] = Math.max(0.5, tm[M_BIKE] - (touchesPedCore ? 1.6 * CORDON_MIN_PER_UTIL : 0));
          }
          const bikeShareLastMileBonus = hasBikeShare ? 1.5 : 0;
          const carMode = odRes?.usedHighway ? M_HIGHWAY : M_CAR;
          if (roadReachable) {
            // Tolls and cordon charges along the route (route impedance beyond travel time), as minutes
            const pricingMin = odRes ? Math.max(0, odRes.totalCost - odRes.travelTimeCost) * DRIVE_MIN_PER_TILE * PRICING_MIN_PER_COST : 0;
            tm[carMode] = carMin;
            const dstSupply = dst.curbParkingSupply + dst.offStreetParkingSupply;
            const dstAvgFee = dst.parkingFeeCount > 0 ? dst.parkingFeeSum / dst.parkingFeeCount : 0;
            const projectedDem =
              iter === 0
                ? dst.parkingDemand
                : dst.parkingDemand / (iter === 1 ? 0.45 : 0.75);
            const effectiveSearchDem = Math.max(projectedDem, dst.jobs * 0.16);
            const dynamicSearchMin = computeParkingSearchMinutes(effectiveSearchDem, dstSupply);
            const parkingFeeMin = dstAvgFee * 1.65;
            const denseParkMin = Math.min(DENSE_PARK_MAX_MIN, dst.jobs / DENSE_PARK_JOBS_PER_MIN);
            gc[carMode] =
              carMin +
              CAR_PARK_MIN +
              Math.max(CAR_SEARCH_MIN, dynamicSearchMin) +
              parkingFeeMin +
              denseParkMin +
              pricingMin +
              (cordonCarDrag + (touchesPedCore ? 1.4 : 0)) * CORDON_MIN_PER_UTIL;
          }
          const tOpt = pr.transit;
          cv.fill(1);
          if (tOpt) {
            for (let m = M_BUS; m <= M_LAST_TRANSIT; m++) {
              if (tOpt.gc[m] < Infinity) {
                // Bus / tram sit in the cars' congestion (except on bus lanes)
                const L1 = pLines[tOpt.l1[m]];
                let delay = Math.abs(L1.delayAtStop[tOpt.a1[m]] - L1.delayAtStop[tOpt.k1[m]]);
                if (tOpt.l2[m] >= 0) {
                  const L2 = pLines[tOpt.l2[m]];
                  delay += Math.abs(L2.delayAtStop[tOpt.a2[m]] - L2.delayAtStop[tOpt.k2[m]]);
                }
                const crowd = crowdMin[tOpt.l1[m]] + (tOpt.l2[m] >= 0 ? crowdMin[tOpt.l2[m]] : 0);
                const modeReliabilityCredit =
                  m === M_HSR
                    ? RAIL_BONUS_MIN + 4
                    : m === M_SUBWAY || m === M_RAIL
                      ? RAIL_BONUS_MIN
                      : m === M_GONDOLA
                        ? RAIL_BONUS_MIN - 2
                        : 0;
                gc[m] = tOpt.gc[m] + delay + crowd - transitCreditMin - bikeShareLastMileBonus - modeReliabilityCredit;
                tm[m] = tOpt.time[m] + delay + crowd;
                cv[m] = tOpt.cov[m];
              }
            }
            if (roadReachable && tOpt.pnrLine >= 0) {
              const driveLeg = PNR_DRIVE_SHARE * carMin;
              const crowd = crowdMin[tOpt.pnrLine];
              gc[M_PNR] = driveLeg + CAR_PARK_MIN + tOpt.pnrGc + crowd - transitCreditMin;
              tm[M_PNR] = driveLeg + tOpt.pnrTime + crowd;
              cv[M_PNR] = tOpt.pnrCov;
            }
          }

          // Multinomial logit over generalized cost (theta per minute). A transit option only serves the share of the
          // pair's trips its stop catchments cover (cv), so it enters with that availability weight.
          let minG = Infinity;
          let hasUncoveredMode = false;
          let covMax = 0;
          for (let m = 0; m < N_MODES; m++) {
            if (!(gc[m] < Infinity)) continue;
            if (gc[m] < minG) minG = gc[m];
            if (m < M_PNR) hasUncoveredMode = true;
            else if (cv[m] > covMax) covMax = cv[m];
          }
          if (!(minG < Infinity)) {
            // No mode connects this pair: reported separately, never averaged in as a made-up commute
            if (iter === lastIter) unreachP[pIdx] += pairTrips;
            continue;
          }
          // Without walk, bike or car, the trips no stop covers have no way to go at all
          const servedFrac = hasUncoveredMode ? 1 : covMax;
          let sumExp = 0;
          for (let m = 0; m < N_MODES; m++) {
            const e = gc[m] < Infinity ? cv[m] * Math.exp(-LOGIT_THETA * (gc[m] - minG)) : 0;
            sh[m] = e;
            sumExp += e;
          }
          for (let m = 0; m < N_MODES; m++) sh[m] = (sh[m] / sumExp) * servedFrac;
          // Households without a car take the fastest of walking, biking and transit; where none of those reaches
          // (or no stop covers them) they get a lift and ride like everyone else
          let ncMin = Infinity;
          for (let m = 0; m < N_MODES; m++) {
            if (m === M_CAR || m === M_HIGHWAY || m === M_PNR) continue;
            if (gc[m] < ncMin && (m < M_PNR || cv[m] > 0)) ncMin = gc[m];
          }
          if (ncMin < Infinity) {
            let ncCov = 0;
            let ncActive = false;
            let ncSum = 0;
            for (let m = 0; m < N_MODES; m++) {
              const ok = gc[m] < Infinity && m !== M_CAR && m !== M_HIGHWAY && m !== M_PNR;
              const e = ok ? cv[m] * Math.exp(-LOGIT_THETA * (gc[m] - ncMin)) : 0;
              shNc[m] = e;
              ncSum += e;
              if (ok && m < M_PNR) ncActive = true;
              else if (ok && cv[m] > ncCov) ncCov = cv[m];
            }
            const ncServed = ncActive ? 1 : ncCov;
            for (let m = 0; m < N_MODES; m++) {
              const nc = (shNc[m] / ncSum) * ncServed + (1 - ncServed) * sh[m];
              sh[m] = (1 - NO_CAR_SHARE) * sh[m] + NO_CAR_SHARE * nc;
            }
          }
          // Short trips: nearly everyone walks, bikes or takes the metro / train (whichever is fastest, sharply), whatever
          // a car or bus would save. Metro and rail stay in the running because station to station they beat a walk.
          const activeOk = gc[M_WALK] < Infinity || gc[M_BIKE] < Infinity;
          if (activeOk && pr.walkTiles <= ACTIVE_TRIP_TILES) {
            let gMin = Infinity;
            for (const m of ACTIVE_MODES) if (gc[m] < gMin) gMin = gc[m];
            let eSum = 0;
            let fastSum = 0;
            for (const m of ACTIVE_MODES) {
              // A metro / rail option only serves the share of trips its stations cover
              const e = gc[m] < Infinity ? (m === M_WALK || m === M_BIKE ? 1 : cv[m]) * Math.exp(-LOGIT_THETA * (gc[m] - gMin)) : 0;
              activeE[m] = e;
              eSum += e;
              fastSum += sh[m];
            }
            const otherSum = 1 - fastSum;
            const activeShare = otherSum > 1e-9 ? ACTIVE_TRIP_SHARE : 1;
            const otherScale = otherSum > 1e-9 ? (1 - ACTIVE_TRIP_SHARE) / otherSum : 0;
            for (let m = 0; m < N_MODES; m++) if (!ACTIVE_MODE_SET[m]) sh[m] *= otherScale;
            for (const m of ACTIVE_MODES) sh[m] = (activeShare * activeE[m]) / eSum;
          }
          for (let m = 0; m < N_MODES; m++) ms[MODE_KEYS[m]] += weightedTrips * sh[m];
          if (iter === lastIter && servedFrac < 1) unreachP[pIdx] += pairTrips * (1 - servedFrac);

          // Road loading: peak-hour vehicles (trips x car share x phase intensity x peak factor) for the BPR curve,
          // trips for dirFlow
          const tripFlow = pairTrips * sh[carMode] * msaStep * inten;
          if (odRes && odRes.path.length >= 2 && tripFlow > 0) loadRoute(odRes, tripFlow, pIdx);
          if (roadReachable && weightedTrips * sh[carMode] > 0) {
            dst.parkingDemand += weightedTrips * sh[carMode] * 0.50;
          }

          // Transit trips onto their lines (both iterations, MSA-weighted like the mode split)
          if (tOpt) {
            for (let m = M_PNR; m <= M_LAST_TRANSIT; m++) {
              if (sh[m] <= 0) continue;
              const isPnr = m === M_PNR;
              const lineTrips = weightedTrips * sh[m];
              const recL1 = isPnr ? tOpt.pnrLine : tOpt.l1[m];
              const recL2 = isPnr ? -1 : tOpt.l2[m];
              lineLoad[recL1] += lineTrips;
              if (recL2 >= 0) lineLoad[recL2] += lineTrips;
              recs.push({
                mode: m,
                trips: lineTrips,
                time: tm[m],
                l1: isPnr ? tOpt.pnrLine : tOpt.l1[m],
                k1: isPnr ? tOpt.pnrStop : tOpt.k1[m],
                l2: isPnr ? -1 : tOpt.l2[m],
                k2: isPnr ? -1 : tOpt.k2[m],
                carMode: roadReachable ? carMode : -1,
                carMin,
                route: odRes,
                purpose: pIdx,
                inten,
              });
            }
          }

          if (iter === lastIter) {
            let pairMin = 0;
            let bestMode = carMode;
            for (let m = 0; m < N_MODES; m++) {
              pairMin += sh[m] * tm[m];
              if (sh[m] > sh[bestMode]) bestMode = m;
            }
            // pairMin already carries the served share (shares sum to servedFrac)
            tripsP[pIdx] += pairTrips * servedFrac;
            minP[pIdx] += pairTrips * pairMin;
            distP[pIdx] += pairTrips * servedFrac * distTiles;
            anyTripSum += pairTrips * servedFrac;
            if (distTiles >= LONG_TRIP_TILES || purpose === 'longhaul') longTripSum += pairTrips * servedFrac;
            else if (distTiles < SHORT_TRIP_TILES) shortTripSum += pairTrips * servedFrac;
            pushFlow(civFlows, {
              origin: oa,
              dest: da,
              category: PURPOSE_FLOW_CATEGORY[pIdx],
              purpose,
              primaryMode: MODE_KEYS[bestMode],
              trips: Math.round(pairTrips * servedFrac),
              travelMin: Math.max(1, Math.round(tm[bestMode])),
              path: odRes && odRes.path.length >= 2 ? odRes.path : [oa, da],
            });
          }
        }
      }
      assignedFrac += msaStep;
    }

    // Tourism OD flows: Airports, Cruise Terminals, Grand Central, Ferry Terminals & Grand Hotels -> Sightseeing, Theme Parks, Nightlife & Retail
    const tourModeSums = emptyModeSplit();
    let tourTripsTotal = 0;
    let tourMinTotal = 0;
    let tourUnreachTotal = 0;
    let tourDistTotal = 0;
    let tourVehLoadTotal = 0;
    const tourInten =
      TOURISM_PURPOSE_IDX >= 0
        ? purposeIntensity('tourism', rushWindow.id)
        : tourismPhaseIntensity(rushWindow.id);
    const tourOriginTazs = tazList
      .filter((z) => z.tourOrigins > 0 && z.tourOriginAnchor)
      .sort((a, b) => b.tourOrigins - a.tourOrigins)
      .slice(0, 16);
    const tourDestTazs = tazList.filter((z) => z.tourDests > 0 && z.tourDestAnchor);
    if (tourOriginTazs.length > 0 && tourDestTazs.length > 0) {
      const tourAccess =
        nL > 0
          ? buildZoneAccess(
              tiles,
              pLines,
              (z) => (tazList[z].tourDemand.length > 0 ? tazList[z].tourDemand : null),
              tazList.length,
              TAZ_GRID,
              TAZ_CELL
            )
          : null;
      const visitorScale = 1 + Math.min(2.0, (civ.tourism?.visitorsTotal ?? 0) / 220);
      for (let oi = 0; oi < tourOriginTazs.length; oi++) {
        const orig = tourOriginTazs[oi];
        const oa = orig.tourOriginAnchor!;
        const oIdx = oa.y * MAP_SIZE + oa.x;
        const oComp = compOf(oIdx);
        const ranked: Array<{ dst: TazNode; w: number; d: number }> = [];
        let totalW = 0;
        for (let di = 0; di < tourDestTazs.length; di++) {
          const dst = tourDestTazs[di];
          const da = dst.tourDestAnchor!;
          const d = Math.hypot(da.x - oa.x, da.y - oa.y);
          if (orig === dst && d < 2 && tourDestTazs.length > 1) continue;
          const w = dst.tourDests * Math.exp(-d / 28);
          if (w <= 0) continue;
          ranked.push({ dst, w, d });
          totalW += w;
        }
        if (ranked.length === 0) continue;
        ranked.sort((a, b) => b.w - a.w);
        const chosen: typeof ranked = [];
        let cumW = 0;
        for (let k = 0; k < ranked.length && chosen.length < 4; k++) {
          chosen.push(ranked[k]);
          cumW += ranked[k].w;
          if (cumW >= totalW * DEST_WEIGHT_COVER) break;
        }
        const goalTiles: number[] = [];
        const goalOf: number[] = new Array(chosen.length).fill(-1);
        for (let ci = 0; ci < chosen.length; ci++) {
          const c = chosen[ci];
          const da = c.dst.tourDestAnchor!;
          const dIdx = da.y * MAP_SIZE + da.x;
          if (c.d >= 2 && oComp >= 0 && oComp === compOf(dIdx)) {
            goalOf[ci] = goalTiles.length;
            goalTiles.push(dIdx);
          }
        }
        let routes: Array<RouteResult | null> = new Array(goalTiles.length).fill(null);
        if (goalTiles.length > 0) {
          if (RC_STAMP_BUF[oIdx] !== roadCacheStamp) fillRoadCache(oIdx, tiles[oa.y][oa.x]);
          let maxGoalDist = 0;
          for (let gi = 0; gi < goalTiles.length; gi++) {
            const gt = goalTiles[gi];
            const gd = Math.hypot((gt % MAP_SIZE) - oa.x, ((gt / MAP_SIZE) | 0) - oa.y);
            if (gd > maxGoalDist) maxGoalDist = gd;
          }
          const ends = searchRoutes(tiles, [groundNodeOf(oIdx)], goalTiles, searchBudget(maxGoalDist));
          for (let g = 0; g < ends.length; g++) {
            routes[g] = ends[g] >= 0 ? buildRoute(tiles, ends[g]) : null;
          }
        }
        let walkSearched = false;
        const oAcc = tourAccess ? tourAccess.home[zoneIdxOf(orig)] : null;
        for (let ci = 0; ci < chosen.length; ci++) {
          const c = chosen[ci];
          const dst = c.dst;
          const da = dst.tourDestAnchor!;
          const pairTrips = Math.max(1, Math.round((orig.tourOrigins * 0.65 * visitorScale * c.w) / Math.max(1e-9, cumW)));
          const distTiles = c.d;
          if (distTiles < 2) {
            tourModeSums.walk += pairTrips;
            tourTripsTotal += pairTrips;
            tourMinTotal += pairTrips * 2;
            tourDistTotal += pairTrips * distTiles;
            pushFlow(civFlows, {
              origin: oa,
              dest: da,
              category: 'leisure',
              purpose: 'tourism',
              primaryMode: 'walk',
              trips: pairTrips,
              travelMin: 2,
              path: [oa, da],
            });
            continue;
          }
          const odRes = goalOf[ci] >= 0 ? routes[goalOf[ci]] : null;
          const roadLinked = oComp >= 0 && oComp === compOf(da.y * MAP_SIZE + da.x);
          const roadReachable = Boolean(odRes) || roadLinked;
          let walkTiles = Infinity;
          let greenTiles = 0;
          let wideTiles = 0;
          if (distTiles <= PED_SEARCH_TILES + 1) {
            const dIdx = da.y * MAP_SIZE + da.x;
            const wKey = oIdx * TOTAL_TILES + dIdx;
            const hit = WALK_CACHE.get(wKey);
            if (hit) {
              walkTiles = hit[0];
              greenTiles = hit[1];
              wideTiles = hit[2];
            } else {
              if (!walkSearched) {
                computeWalkField(tiles, oIdx, PED_SEARCH_TILES);
                walkSearched = true;
              }
              walkTiles = walkFieldDistNear(dIdx);
              greenTiles = walkFieldGreenDist(dIdx);
              wideTiles = walkFieldWideDist(dIdx);
              if (WALK_CACHE.size < WALK_CACHE_MAX) WALK_CACHE.set(wKey, [walkTiles, greenTiles, wideTiles]);
            }
          }
          const dAcc = tourAccess ? tourAccess.job[zoneIdxOf(dst)] : null;
          const tOpt =
            tourAccess && distTiles >= TRANSIT_MIN_TILES
              ? bestTransitOptions(pLines, transfers, oAcc, dAcc, distTiles, civGarages > 0, true)
              : null;

          gc.fill(Infinity);
          tm.fill(0);
          cv.fill(1);
          const carMin = odRes ? odRes.travelTimeCost * DRIVE_MIN_PER_TILE : distTiles * 1.3 * DRIVE_MIN_PER_TILE;
          if (walkTiles <= MAX_WALK_TILES) {
            tm[M_WALK] = walkTiles * WALK_MIN_PER_TILE;
            const wideBonusMin = Math.min(walkTiles, wideTiles) * WALK_MIN_PER_TILE * 0.2;
            gc[M_WALK] = Math.max(0.5, tm[M_WALK] - wideBonusMin);
          }
          if (bikesAvailable && walkTiles <= BIKE_MAX_TILES) {
            const rideMin = BIKE_MIN_PER_TILE * (walkTiles - (1 - BIKE_GREEN_FACTOR) * greenTiles);
            tm[M_BIKE] = rideMin + BIKE_FIXED_MIN;
            gc[M_BIKE] = tm[M_BIKE];
          }
          const carMode = odRes?.usedHighway ? M_HIGHWAY : M_CAR;
          if (roadReachable) {
            tm[carMode] = carMin;
            const dstSupplyT = dst.curbParkingSupply + dst.offStreetParkingSupply;
            const dstAvgFeeT = dst.parkingFeeCount > 0 ? dst.parkingFeeSum / dst.parkingFeeCount : 0;
            const searchMinT = Math.max(CAR_SEARCH_MIN, computeParkingSearchMinutes(dst.parkingDemand, dstSupplyT));
            // Tourists without rental cars pay a higher taxi/parking friction than locals, steering them onto tour buses & transit
            gc[carMode] = carMin + CAR_PARK_MIN + searchMinT + dstAvgFeeT * 1.65 + 4.5;
          }
          const transitCreditMin = (orig.transitScore + dst.transitScore) * 0.005 * 0.5 * POLICY_MIN_PER_UTIL;
          if (tOpt) {
            for (let m = M_BUS; m <= M_LAST_TRANSIT; m++) {
              if (tOpt.gc[m] < Infinity) {
                const L1 = pLines[tOpt.l1[m]];
                let delay = Math.abs(L1.delayAtStop[tOpt.a1[m]] - L1.delayAtStop[tOpt.k1[m]]);
                if (tOpt.l2[m] >= 0) {
                  const L2 = pLines[tOpt.l2[m]];
                  delay += Math.abs(L2.delayAtStop[tOpt.a2[m]] - L2.delayAtStop[tOpt.k2[m]]);
                }
                const crowd = crowdMin[tOpt.l1[m]] + (tOpt.l2[m] >= 0 ? crowdMin[tOpt.l2[m]] : 0);
                const modeReliabilityCredit =
                  m === M_HSR
                    ? RAIL_BONUS_MIN + 4
                    : m === M_SUBWAY || m === M_RAIL
                      ? RAIL_BONUS_MIN
                      : m === M_GONDOLA
                        ? RAIL_BONUS_MIN - 2
                        : 0;
                gc[m] = tOpt.gc[m] + delay + crowd - transitCreditMin - modeReliabilityCredit;
                tm[m] = tOpt.time[m] + delay + crowd;
                cv[m] = tOpt.cov[m];
              }
            }
          }

          let minG = Infinity;
          let hasUncoveredMode = false;
          let covMax = 0;
          for (let m = 0; m < N_MODES; m++) {
            if (!(gc[m] < Infinity)) continue;
            if (gc[m] < minG) minG = gc[m];
            if (m < M_PNR) hasUncoveredMode = true;
            else if (cv[m] > covMax) covMax = cv[m];
          }
          if (!(minG < Infinity)) {
            tourUnreachTotal += pairTrips;
            continue;
          }
          const servedFrac = hasUncoveredMode ? 1 : covMax;
          let sumExp = 0;
          for (let m = 0; m < N_MODES; m++) {
            const e = gc[m] < Infinity ? cv[m] * Math.exp(-LOGIT_THETA * (gc[m] - minG)) : 0;
            sh[m] = e;
            sumExp += e;
          }
          for (let m = 0; m < N_MODES; m++) sh[m] = (sh[m] / sumExp) * servedFrac;
          for (let m = 0; m < N_MODES; m++) tourModeSums[MODE_KEYS[m]] += pairTrips * sh[m];
          if (servedFrac < 1) tourUnreachTotal += pairTrips * (1 - servedFrac);

          const tripFlow = pairTrips * sh[carMode] * tourInten;
          if (odRes && odRes.path.length >= 2 && tripFlow > 0) {
            loadRoute(odRes, tripFlow, TOURISM_ROAD_PURPOSE);
            tourVehLoadTotal += tripFlow * PEAK_VEHICLES_PER_TRIP * odRes.nodes.length;
          }
          if (roadReachable && pairTrips * sh[carMode] > 0) {
            dst.parkingDemand += pairTrips * sh[carMode] * 0.50;
          }
          if (tOpt) {
            for (let m = M_BUS; m <= M_LAST_TRANSIT; m++) {
              if (sh[m] <= 0) continue;
              const lineTrips = pairTrips * sh[m];
              const recL1 = tOpt.l1[m];
              const recL2 = tOpt.l2[m];
              lineLoad[recL1] += lineTrips;
              if (recL2 >= 0) lineLoad[recL2] += lineTrips;
              recs.push({
                mode: m,
                trips: lineTrips,
                time: tm[m],
                l1: recL1,
                k1: tOpt.k1[m],
                l2: recL2,
                k2: tOpt.k2[m],
                carMode: roadReachable ? carMode : -1,
                carMin,
                route: odRes,
                purpose: TOURISM_ROAD_PURPOSE,
                inten: tourInten,
              });
            }
          }
          let pairMin = 0;
          let bestMode = carMode;
          for (let m = 0; m < N_MODES; m++) {
            pairMin += sh[m] * tm[m];
            if (sh[m] > sh[bestMode]) bestMode = m;
          }
          tourTripsTotal += pairTrips * servedFrac;
          tourMinTotal += pairTrips * pairMin;
          tourDistTotal += pairTrips * servedFrac * distTiles;
          pushFlow(civFlows, {
            origin: oa,
            dest: da,
            category: 'leisure',
            purpose: 'tourism',
            primaryMode: MODE_KEYS[bestMode],
            trips: Math.round(pairTrips * servedFrac),
            travelMin: Math.max(1, Math.round(tm[bestMode])),
            path: odRes && odRes.path.length >= 2 ? odRes.path : [oa, da],
          });
        }
      }
      if (TOURISM_PURPOSE_IDX >= 0 && tourTripsTotal > 0) {
        const tms = modeSumsP[TOURISM_PURPOSE_IDX];
        (Object.keys(tourModeSums) as CommuteMode[]).forEach((m) => {
          tms[m] += tourModeSums[m];
        });
        tripsP[TOURISM_PURPOSE_IDX] += tourTripsTotal;
        minP[TOURISM_PURPOSE_IDX] += tourMinTotal;
        unreachP[TOURISM_PURPOSE_IDX] += tourUnreachTotal;
        distP[TOURISM_PURPOSE_IDX] += tourDistTotal;
      }
    }

    // Ridership from real trips: each line's riders and per-stop boardings; a line loaded past its capacity sends
    // the overflow back to the car (onto that trip's road route)
    let overcrowdedLineCount = 0;
    let expressLineCount = 0;
    if (nL > 0) {
      const raw = new Float64Array(nL);
      for (const r of recs) {
        raw[r.l1] += r.trips;
        if (r.l2 >= 0) raw[r.l2] += r.trips;
      }
      const spill = new Float64Array(nL);
      for (let li = 0; li < nL; li++) {
        const cap = pLines[li].econ.tripCapacity;
        spill[li] = raw[li] > cap ? (raw[li] - cap) / raw[li] : 0;
      }
      const riders = new Float64Array(nL);
      for (const r of recs) {
        const f = r.carMode >= 0 ? Math.max(spill[r.l1], r.l2 >= 0 ? spill[r.l2] : 0) : 0;
        if (f > 0) {
          const moved = r.trips * f;
          r.trips -= moved;
          const key = MODE_KEYS[r.mode];
          const rms = modeSumsP[r.purpose];
          rms[key] = Math.max(0, rms[key] - moved);
          rms[MODE_KEYS[r.carMode]] += moved;
          minP[r.purpose] += moved * (r.carMin - r.time);
          if (r.route && r.route.path.length >= 2) loadRoute(r.route, moved * r.inten, r.purpose);
        }
        riders[r.l1] += r.trips;
        pLines[r.l1].boardings[r.k1] += r.trips;
        if (r.l2 >= 0) {
          riders[r.l2] += r.trips;
          pLines[r.l2].boardings[r.k2] += r.trips;
        }
      }
      for (let li = 0; li < nL; li++) {
        const L = pLines[li];
        const roundRiders = Math.round(riders[li]);
        L.line.tripRiders = roundRiders;
        const aerialSrc = aerialVirtualMap.get(L.line.id);
        if (aerialSrc) {
          const spec = AERIAL_MODE_SPECS[aerialSrc.kind] ?? AERIAL_MODE_SPECS.gondola;
          const capLevel = Math.max(1, Math.min(4, Math.round(aerialSrc.capacityLevel ?? 1))) as 1 | 2 | 3 | 4;
          const fareTier = aerialSrc.fareTier ?? 'standard';
          const capMult = getTransitCapacityLevelMult(capLevel);
          const span = Math.max(1, Math.hypot(aerialSrc.to.x - aerialSrc.from.x, aerialSrc.to.y - aerialSrc.from.y));
          const ridersTotal = Math.max(roundRiders, Math.round((aerialSrc.dailyTourists ?? 0) * 1.35));
          const capacity = Math.max(1, Math.round(aerialSrc.cabins * spec.capPerCabin * capMult));
          const pairs = Math.max(1, Math.floor(aerialSrc.cabins / 2));
          aerialSrc.riders = ridersTotal;
          aerialSrc.headwayMin = Number(Math.max(2, (span * spec.minutesPerTile * 2) / pairs).toFixed(1));
          aerialSrc.peakLoadPct = Math.min(160, Math.round((ridersTotal / capacity) * 100));
          aerialSrc.overcrowded = aerialSrc.peakLoadPct >= 100;
          aerialSrc.fareRevenue = Number((ridersTotal * spec.fareRate[fareTier]).toFixed(2));
          aerialSrc.operatingCost = Number((aerialSrc.cabins * spec.baseOpCostPerCabin * (0.85 + 0.15 * capLevel)).toFixed(2));
          continue;
        }
        // Demand before the overflow went back to the car: what the fleet auto-sizer should serve
        L.line.tripDemand = Math.round(raw[li]);
        L.line.stopBoardings = L.stops.map((s, k) => ({
          x: s % MAP_SIZE,
          y: (s / MAP_SIZE) | 0,
          boardings: Math.round(L.boardings[k]),
        }));
        // Fare revenue, load and the overcrowded flag from the trips the line actually carries
        applyEcon(L.line, evaluateTransitLineEconomics(L.line, econCtx));
      }
    }
    for (let li = 0; li < civLines.length; li++) {
      const line = civLines[li];
      if (line.mode === 'freight_rail' || line.serviceKind === 'freight') continue;
      const econ = lineEconMap.get(line.id);
      if (!econ) continue;
      if (econ.overcrowded) overcrowdedLineCount++;
      if (econ.schedule === 'rush_express') expressLineCount++;
    }

    // Route Query reads the busiest flows from each origin road
    civFlows.forEach((flows, key) => {
      flows.sort((a, b) => b.trips - a.trips);
      const bucket = odIndex.get(key) ?? [];
      for (let i = 0; i < flows.length && i < 4; i++) bucket.push(flows[i]);
      // The busiest four are mostly commutes: keep the origin's biggest errand, outing and long trip too, so the
      // route query and the vehicles show the whole mix of why people travel
      for (let pi = 1; pi < PURPOSE_COUNT; pi++) {
        const want = TRIP_PURPOSES[pi];
        if (bucket.some((f) => f.purpose === want)) continue;
        const extra = flows.find((f) => f.purpose === want);
        if (extra) bucket.push(extra);
      }
      if (!bucket.some((f) => f.purpose === 'tourism')) {
        const extraTour = flows.find((f) => f.purpose === 'tourism');
        if (extraTour) bucket.push(extraTour);
      }
      odIndex.set(key, bucket);
    });

    parkAndRideTransfers += Math.round(modeSums.park_and_ride);
    // Headline figures describe the commute (purpose 0); the other purposes report under byPurpose
    const totalTrips = tripsP[0];
    const totalWeightedMin = minP[0];
    const unreachableTrips = unreachP[0];

    // Freight Depot rail offload fraction (shifts up to 65% of nearby truck freight onto freight_rail)
    const civFreightSinks = freightSinks.filter((s) => s.ownerCivId === civ.id);
    let freightOffloadPct = 0;
    if (civFreightDepots.length > 0 && (hasRailSinks || hasRail || hasFreightRail)) {
      freightOffloadPct = Math.min(65, 32 + civFreightDepots.length * 14);
      if (civFreightDepots[0] && civFreightSinks[0]) {
        const fKey = `${civFreightDepots[0].x},${civFreightDepots[0].y}`;
        const fBucket = odIndex.get(fKey) ?? [];
        fBucket.push(
          {
            origin: { x: civFreightDepots[0].x, y: civFreightDepots[0].y },
            dest: { x: civFreightSinks[0].x, y: civFreightSinks[0].y },
            category: 'freight',
            primaryMode: 'freight_rail',
            trips: Math.round(freightOffloadPct * 0.8),
            travelMin: 6,
            path: [
              { x: civFreightDepots[0].x, y: civFreightDepots[0].y },
              { x: civFreightSinks[0].x, y: civFreightSinks[0].y },
            ],
          }
        );
        odIndex.set(fKey, fBucket);
      }
    }

    // Aggregate mode percentages
    const modeSplitPct = emptyModeSplit();
    let modeTotal = 0;
    (Object.keys(modeSums) as CommuteMode[]).forEach((m) => (modeTotal += modeSums[m]));
    if (modeTotal > 0) {
      (Object.keys(modeSums) as CommuteMode[]).forEach((m) => {
        modeSplitPct[m] = Math.round((modeSums[m] / modeTotal) * 100);
      });
    } else {
      modeSplitPct.walk = 45;
      modeSplitPct.car = 55;
    }

    let totalTollGold = 0;
    let rawCongestionZoneGold = 0;
    let pricedRoadTilesCount = 0;
    let roadCondSum = 0;
    let roadCnt = 0;
    let potholedRoadCount = 0;
    let noiseSum = 0;
    let noiseCnt = 0;
    const bottlenecks: Array<{ x: number; y: number; delaySec: number; vcRatio: number }> = [];
    const civTollSurgeMult = getTollSurgeMultiplier(civ.rushHourSurgeTolls, rushWindow.id);
    const civHasPeakSurgeDistrict = state.districts.some(
      (d) => d.civId === civ.id && d.congestionTier === 'peak_surge'
    );

    const civOwned = ownedByCiv.get(civ.id) ?? [];
    const vehLoadP = new Float64Array(PURPOSE_COUNT);
    for (let oi = 0; oi < civOwned.length; oi++) {
      const t = civOwned[oi];
      const x = t.x;
      const y = t.y;
      const idx = y * MAP_SIZE + x;
      // Peak-hour vehicles on the tile (ground roads / motorway decks), and the same flow in daily trips
      const cVeh = CAR_VOL_BUF[idx];
      const hVeh = HWY_VOL_BUF[idx];
      if (cVeh > 0 || hVeh > 0) {
        for (let pi = 0; pi < PURPOSE_COUNT; pi++) vehLoadP[pi] += PURPOSE_VOL_BUF[pi][idx];
      }
      const cVol = cVeh / PEAK_VEHICLES_PER_TRIP;
      const hVol = hVeh / PEAK_VEHICLES_PER_TRIP;
      if (cVol > 0 || hVol > 0) {
        t.dirFlow = [
          Math.round(DIR_FLOW_BUF[idx * 4]),
          Math.round(DIR_FLOW_BUF[idx * 4 + 1]),
          Math.round(DIR_FLOW_BUF[idx * 4 + 2]),
          Math.round(DIR_FLOW_BUF[idx * 4 + 3]),
        ];
      } else {
        t.dirFlow = undefined;
      }

      if (isDriveable(t)) {
        roadCnt++;
        const cond = t.roadCondition ?? 100;
        roadCondSum += cond;
        if (cond < 60) potholedRoadCount++;

        // Toll Booth revenue collection (with Rush-Hour Surge Tolls scaling)
        if (t.structure === 'toll_booth') {
          const effFee = (t.tollFee ?? 2) * civTollSurgeMult;
          const tollIncome = Math.max(
            1,
            Math.round(((cVol + (t.trafficLoad ?? 10) * 0.25) / 14) * effFee)
          );
          t.tollRevenue = tollIncome;
          totalTollGold += tollIncome;
        }

        // District or citywide Congestion Pricing Cordon revenue collection
        const distObj = t.districtId != null ? activeDistrictById.get(t.districtId) : undefined;
        let effCordonTier = effectiveDistrictCordonTier(distObj);
        if (distObj?.policies.pedestrianCore) {
          effCordonTier = getHigherCongestionTier(effCordonTier, 'standard');
        }
        if (activeCongestionOrdByCiv.get(civ.id)) {
          effCordonTier = getHigherCongestionTier(effCordonTier, 'standard');
        }
        const cordonCharge = getDistrictCordonCharge(effCordonTier, rushWindow.id);
        if (cordonCharge > 0) {
          const pricedAutoFlow = cVol * 0.75 + hVol * 0.25 + (t.trafficLoad ?? 8) * 0.22;
          if (pricedAutoFlow > 0.25) {
            rawCongestionZoneGold += (pricedAutoFlow / 18) * cordonCharge;
            pricedRoadTilesCount++;
          }
        }

        // Freight offload relief on nearby streets
        if (freightOffloadPct > 0 && cVol > 4) {
          const nearDepot = civFreightDepots.some((d) => Math.hypot(d.x - x, d.y - y) <= 7);
          if (nearDepot) {
            t.trafficLoad = Math.max(4, Math.round((t.trafficLoad ?? 20) * (1 - freightOffloadPct * 0.004)));
          }
        }

        // Park-and-Ride downtown auto relief
        if (civGarages > 0 && (t.transitCoverage ?? 0) >= 30 && (t.trafficLoad ?? 0) > 15) {
          t.trafficLoad = Math.max(6, Math.round((t.trafficLoad ?? 20) * 0.88));
        }

        // Bottleneck: assigned peak vehicles over the tile's capacity, v/c capped at 3. trafficLoad is a 0..100 index,
        // not vehicles, so it stays out of v/c; an event surge (0..100) adds up to 1.6x capacity of crowd traffic.
        const cap = Math.max(1, roadSpec(t).capacity);
        const totalLoad = cVeh + hVeh + ((t.eventSurgeLoad ?? 0) / 100) * cap * EVENT_SURGE_VC;
        const vcRaw = Math.min(3, totalLoad / cap);
        VC_RATIO_BUF[idx] = vcRaw;
        const vcRatio = Number(vcRaw.toFixed(2));
        const roundMult =
          t.structure === 'highway_interchange'
            ? t.elevatedDeck?.interchangeKind === 'stack'
              ? 0.12
              : t.elevatedDeck?.interchangeKind === 'ddi'
                ? 0.16
                : t.elevatedDeck?.interchangeKind === 'trumpet'
                  ? 0.18
                  : t.elevatedDeck?.interchangeKind === 'diamond'
                    ? 0.28
                    : 0.2
            : t.structure === 'roundabout'
              ? 0.25
              : getEffectiveRoadStyle(t) === 'one_way'
                ? 0.65
                : 1.0;
        const delaySec = vcRatio > 0.72 ? Math.round(Math.min(90, Math.pow(vcRatio - 0.55, 2) * 34 * roundMult)) : 0;
        t.bottleneckDelaySec = delaySec > 0 ? delaySec : undefined;
        if (delaySec >= 12) {
          bottlenecks.push({ x, y, delaySec, vcRatio });
        }

        const sunkenScale = t.sunkenHighway ? (t.parkCapStyle ? 0.1 : 0.65) : 1;
        const pedNoiseScale =
          distObj?.policies.pedestrianCore &&
          t.structure === 'road' &&
          getEffectiveRoadStyle(t) !== 'highway' &&
          getEffectiveRoadStyle(t) !== 'highway_elevated' &&
          (t.level ?? 1) < 3
            ? 0.2
            : 1;
        const treeNoiseScale = t.hasStreetTrees ? 0.85 : 1;
        const barrierNoiseScale = t.hasSoundBarriers ? 0.4 : 1;
        const roadNoise =
          ((t.trafficLoad ?? 0) * 0.62 +
            (t.elevatedDeck?.kind === 'highway' ? 22 : 0) +
            (t.tunnelTube ? -22 : 0)) *
          sunkenScale *
          pedNoiseScale *
          treeNoiseScale *
          barrierNoiseScale;
        NOISE_BUF[idx] = Math.max(NOISE_BUF[idx], roadNoise);
      }

      // Acoustic attenuation from neighboring parks/forests/sound-walls/Big Dig park caps
      let noise = NOISE_BUF[idx];
      if (noise > 0) {
        if (x + 1 < MAP_SIZE) {
          const nt = tiles[y][x + 1];
          if (nt.structure === 'park' || nt.terrain === 'forest' || nt.structure === 'wall' || (nt.sunkenHighway && nt.parkCapStyle)) noise -= 12;
        }
        if (x > 0) {
          const nt = tiles[y][x - 1];
          if (nt.structure === 'park' || nt.terrain === 'forest' || nt.structure === 'wall' || (nt.sunkenHighway && nt.parkCapStyle)) noise -= 12;
        }
        if (y + 1 < MAP_SIZE) {
          const nt = tiles[y + 1][x];
          if (nt.structure === 'park' || nt.terrain === 'forest' || nt.structure === 'wall' || (nt.sunkenHighway && nt.parkCapStyle)) noise -= 12;
        }
        if (y > 0) {
          const nt = tiles[y - 1][x];
          if (nt.structure === 'park' || nt.terrain === 'forest' || nt.structure === 'wall' || (nt.sunkenHighway && nt.parkCapStyle)) noise -= 12;
        }
        t.noiseLevel = Math.max(0, Math.min(100, Math.round(noise)));
        noiseSum += t.noiseLevel;
        noiseCnt++;
      } else {
        t.noiseLevel = 0;
      }
    }

    // Aggregate pre-evaluated line farebox & ridership metrics
    let transitRidership = 0;
    let rawTransitFareGold = 0;
    let rawTransitUpkeepGold = 0;
    for (let li = 0; li < civLines.length; li++) {
      const line = civLines[li];
      const econ = lineEconMap.get(line.id);
      if (!econ) continue;
      if (line.mode === 'tour_bus') continue; // Tour bus fares & operating costs settle cleanly inside tourism.ts
      rawTransitUpkeepGold += econ.operatingCost;
      if (line.mode === 'freight_rail' || line.serviceKind === 'freight') continue;
      transitRidership += econ.effectiveRiders;
      rawTransitFareGold += econ.fareRevenue;
    }
    for (const al of state.aerialLines ?? []) {
      if (al.ownerCivId !== civ.id) continue;
      rawTransitUpkeepGold += al.operatingCost ?? 0;
      if (!al.windHold) {
        transitRidership += al.riders ?? 0;
        rawTransitFareGold += al.fareRevenue ?? 0;
      }
    }
    const transitFareGold = Number(rawTransitFareGold.toFixed(1));
    const transitUpkeepGold = Number(rawTransitUpkeepGold.toFixed(1));
    const congestionZoneGold =
      pricedRoadTilesCount > 0 ? Math.max(1, Math.round(rawCongestionZoneGold)) : 0;
    const rushSurgeActive =
      rushWindow.isPeakRush && (Boolean(civ.rushHourSurgeTolls) || civHasPeakSurgeDistrict);

    // Aggregate active parking demand/supply, revenue, and update local garage occupancy (preserving transit floor!)
    let totalParkingDemand = 0;
    let totalParkingSupply = 0;
    let rawParkingRevGold = 0;
    let searchMinSum = 0;
    let searchMinCnt = 0;
    let shortedTazCount = 0;
    let activeTazCount = 0;
    const civPressureGrid = civ.id === state.chosenCivId ? new Float32Array(TAZ_GRID * TAZ_GRID) : null;
    for (let zi = 0; zi < tazList.length; zi++) {
      const z = tazList[zi];
      const sup = z.curbParkingSupply + z.offStreetParkingSupply;
      const dem = Math.max(z.parkingDemand, z.jobs * 0.16);
      totalParkingSupply += sup;
      totalParkingDemand += dem;
      if (dem > 0) {
        activeTazCount++;
        searchMinSum += computeParkingSearchMinutes(dem, sup);
        searchMinCnt++;
        if (dem > sup) shortedTazCount++;
      }
      const avgFee = z.parkingFeeCount > 0 ? z.parkingFeeSum / z.parkingFeeCount : 0;
      if (avgFee > 0 && dem > 0) {
        rawParkingRevGold += Math.min(dem, Math.max(sup, dem * 0.6)) * avgFee * 0.12;
      }
      if (civPressureGrid) civPressureGrid[zi] = computeParkingPressure01(dem, sup);
    }
    if (civPressureGrid) recordCivParkingPressureGrid(state, civPressureGrid);

    // Blend local TAZ parking demand pressure into each parking_garage's occupancy (never below transit-transfer floor!)
    for (let gi = 0; gi < garageCoords.length; gi++) {
      const g = garageCoords[gi];
      if (g.ownerCivId !== civ.id) continue;
      const z = tazList[((g.y / TAZ_CELL) | 0) * TAZ_GRID + ((g.x / TAZ_CELL) | 0)];
      const sup = Math.max(1, z.curbParkingSupply + z.offStreetParkingSupply);
      const localDemOcc = Math.min(98, Math.round((Math.max(z.parkingDemand, z.jobs * 0.16) / sup) * 85));
      const mergedOcc = Math.max(g.parkingOccupancyPct ?? 14, localDemOcc);
      g.parkingOccupancyPct = mergedOcc;
      const gSz = getMultiTileSize(g);
      if (gSz.w > 1 || gSz.h > 1) {
        for (let dy = 0; dy < gSz.h; dy++) {
          for (let dx = 0; dx < gSz.w; dx++) {
            const cell = tiles[g.y + dy]?.[g.x + dx];
            if (cell && cell.structure === 'parking_garage') cell.parkingOccupancyPct = mergedOcc;
          }
        }
      }
      const gDist = g.districtId != null ? activeDistrictById.get(g.districtId) : null;
      const gFee = effectiveParkingFeeGold(gDist, g);
      if (gFee > 0 && mergedOcc > 14) {
        rawParkingRevGold += (garageCapacityStalls(g) * (mergedOcc / 100)) * gFee * 0.04;
      }
    }
    const parkingRevenueGold = Number(rawParkingRevGold.toFixed(1));
    const parkingShortagePct = activeTazCount > 0 ? Math.round((shortedTazCount / activeTazCount) * 100) : 0;
    const avgParkingSearchMin = searchMinCnt > 0 ? Number((searchMinSum / searchMinCnt).toFixed(1)) : 1.0;

    bottlenecks.sort((a, b) => b.delaySec - a.delaySec);
    const stats: CommuteStats = {
      civId: civ.id,
      totalDailyTrips: Math.round(totalTrips),
      avgCommuteMin: totalTrips > 0 ? Math.round(totalWeightedMin / totalTrips) : 6,
      unreachableTrips: Math.round(unreachableTrips),
      modeSplitPct,
      freightRailSharePct: freightOffloadPct,
      parkAndRideTransfers,
      transitRidership,
      transitFareGold,
      transitUpkeepGold,
      fareboxRecoveryPct: transitUpkeepGold > 0 ? Math.round((transitFareGold / transitUpkeepGold) * 100) : 100,
      totalTollGold,
      congestionZoneGold,
      parkingDemand: Math.round(totalParkingDemand),
      parkingSupply: Math.round(totalParkingSupply),
      parkingShortagePct,
      parkingRevenueGold,
      avgParkingSearchMin,
      rushSurgeActive,
      overcrowdedLineCount,
      expressLineCount,
      avgRoadCondition: roadCnt > 0 ? Math.round(roadCondSum / roadCnt) : 100,
      potholedRoadCount,
      avgNoise: noiseCnt > 0 ? Math.round(noiseSum / noiseCnt) : 0,
      topBottlenecks: bottlenecks.slice(0, 5),
      byPurpose: buildPurposeStats(
        modeSumsP,
        tripsP,
        minP,
        unreachP,
        distP,
        vehLoadP,
        rushWindow.id,
        {
          modeSums: tourModeSums,
          trips: tourTripsTotal,
          min: tourMinTotal,
          unreach: tourUnreachTotal,
          dist: tourDistTotal,
          vehLoad: tourVehLoadTotal,
          intensity: tourInten,
        }
      ),
      phase: rushWindow.id,
      longTripSharePct: anyTripSum > 0 ? Math.round((longTripSum / anyTripSum) * 100) : 0,
      shortTripSharePct: anyTripSum > 0 ? Math.round((shortTripSum / anyTripSum) * 100) : 0,
    };
    civ.commuteStats = stats;
    commuteByCiv.set(civ.id, stats);
  }

  state.odFlowIndex = odIndex;
  state.commuteStatsByCiv = commuteByCiv;

  // Contract for the traffic-load pass: peak vehicles per tile on the ground road (the load pass divides by the ground
  // road's capacity), and separately on motorway decks / ramps; one buffer each, reused across runs
  let vol = state.roadVolumeVeh;
  if (!vol || vol.length !== TOTAL_TILES) {
    vol = new Float32Array(TOTAL_TILES);
    state.roadVolumeVeh = vol;
  }
  vol.set(CAR_VOL_BUF);
  let deck = state.roadVolumeVehDeck;
  if (!deck || deck.length !== TOTAL_TILES) {
    deck = new Float32Array(TOTAL_TILES);
    state.roadVolumeVehDeck = deck;
  }
  deck.set(HWY_VOL_BUF);
  // The same volume split by trip purpose, for the traffic overlay's purpose lens and the diagnosis
  let byPurpose = state.roadVolumeByPurpose;
  if (!byPurpose || byPurpose.length !== PURPOSE_COUNT || byPurpose[0].length !== TOTAL_TILES) {
    byPurpose = TRIP_PURPOSES.map(() => new Float32Array(TOTAL_TILES));
    state.roadVolumeByPurpose = byPurpose;
  }
  for (let pi = 0; pi < PURPOSE_COUNT; pi++) byPurpose[pi].set(PURPOSE_VOL_BUF[pi]);
  let vcOut = state.roadVcRatio;
  if (!vcOut || vcOut.length !== TOTAL_TILES) {
    vcOut = new Float32Array(TOTAL_TILES);
    state.roadVcRatio = vcOut;
  }
  vcOut.set(VC_RATIO_BUF);
}

/** Per-purpose day summary from the solver's accumulators (all arrays in TRIP_PURPOSES order). */
function buildPurposeStats(
  modeSumsP: ReadonlyArray<Record<CommuteMode, number>>,
  tripsP: Float64Array,
  minP: Float64Array,
  unreachP: Float64Array,
  distP: Float64Array,
  vehLoadP: Float64Array,
  phase: RushHourPhase,
  tourismAcc?: {
    modeSums: Record<CommuteMode, number>;
    trips: number;
    min: number;
    unreach: number;
    dist: number;
    vehLoad: number;
    intensity: number;
  }
): Record<TripPurpose, PurposeStats> {
  const out = {} as Record<TripPurpose, PurposeStats>;
  const makeStats = (
    sums: Record<CommuteMode, number>,
    trips: number,
    min: number,
    unreach: number,
    dist: number,
    vehLoad: number,
    intensity: number
  ): PurposeStats => {
    const split = emptyModeSplit();
    let total = 0;
    (Object.keys(sums) as CommuteMode[]).forEach((m) => (total += sums[m]));
    if (total > 0) (Object.keys(sums) as CommuteMode[]).forEach((m) => (split[m] = Math.round((sums[m] / total) * 100)));
    const pct = (mm: readonly CommuteMode[]): number =>
      total > 0 ? Math.round((mm.reduce((a, m) => a + sums[m], 0) / total) * 100) : 0;
    return {
      dailyTrips: Math.round(trips),
      unreachableTrips: Math.round(unreach),
      avgMin: trips > 0 ? Math.round(min / trips) : 0,
      avgDistTiles: trips > 0 ? Math.round((dist / trips) * 10) / 10 : 0,
      modeSplitPct: split,
      carSharePct: pct(['car', 'highway', 'park_and_ride']),
      activeSharePct: pct(['walk', 'bike']),
      transitSharePct: pct(['bus', 'tram', 'subway', 'rail', 'ferry']),
      intensity,
      vehicleLoad: Math.round(vehLoad * 10) / 10,
    };
  };
  for (let pi = 0; pi < PURPOSE_COUNT; pi++) {
    const purpose = TRIP_PURPOSES[pi];
    out[purpose] = makeStats(
      modeSumsP[pi],
      tripsP[pi],
      minP[pi],
      unreachP[pi],
      distP[pi],
      vehLoadP[pi],
      purposeIntensity(purpose, phase)
    );
  }
  if (!out.tourism && tourismAcc) {
    out.tourism = makeStats(
      tourismAcc.modeSums,
      tourismAcc.trips,
      tourismAcc.min,
      tourismAcc.unreach,
      tourismAcc.dist,
      tourismAcc.vehLoad,
      tourismAcc.intensity
    );
  }
  return out;
}

export function stampRoadWithin4(tiles: Tile[][], driveableTilesOpt?: Tile[]): void {
  const stamp = nextSolverStamp();
  const dist = DIST_BUF;
  const qx = HEAP_NODE;
  const qy = PREV_BUF;
  let head = 0;
  let tail = 0;

  if (driveableTilesOpt) {
    for (let i = 0; i < driveableTilesOpt.length; i++) {
      const t = driveableTilesOpt[i];
      const idx = t.y * MAP_SIZE + t.x;
      SOLVER_STAMP_BUF[idx] = stamp;
      dist[idx] = 0;
      t.roadWithin4 = true;
      qx[tail] = t.x;
      qy[tail] = t.y;
      tail++;
    }
  } else {
    for (let y = 0; y < MAP_SIZE; y++) {
      const row = tiles[y];
      const rowBase = y * MAP_SIZE;
      for (let x = 0; x < MAP_SIZE; x++) {
        const t = row[x];
        if (isDriveable(t)) {
          const idx = rowBase + x;
          SOLVER_STAMP_BUF[idx] = stamp;
          dist[idx] = 0;
          t.roadWithin4 = true;
          qx[tail] = x;
          qy[tail] = y;
          tail++;
        } else if (t.roadWithin4) {
          t.roadWithin4 = false;
        }
      }
    }
  }

  while (head < tail) {
    const cx = qx[head];
    const cy = qy[head];
    head++;
    const curD = dist[cy * MAP_SIZE + cx];
    if (curD >= 4) continue;
    const nextD = curD + 1;
    if (cx + 1 < MAP_SIZE) {
      const nx = cx + 1;
      const nIdx = cy * MAP_SIZE + nx;
      if (SOLVER_STAMP_BUF[nIdx] !== stamp || nextD < dist[nIdx]) {
        SOLVER_STAMP_BUF[nIdx] = stamp;
        dist[nIdx] = nextD;
        tiles[cy][nx].roadWithin4 = true;
        qx[tail] = nx;
        qy[tail] = cy;
        tail++;
      }
    }
    if (cx > 0) {
      const nx = cx - 1;
      const nIdx = cy * MAP_SIZE + nx;
      if (SOLVER_STAMP_BUF[nIdx] !== stamp || nextD < dist[nIdx]) {
        SOLVER_STAMP_BUF[nIdx] = stamp;
        dist[nIdx] = nextD;
        tiles[cy][nx].roadWithin4 = true;
        qx[tail] = nx;
        qy[tail] = cy;
        tail++;
      }
    }
    if (cy + 1 < MAP_SIZE) {
      const ny = cy + 1;
      const nIdx = ny * MAP_SIZE + cx;
      if (SOLVER_STAMP_BUF[nIdx] !== stamp || nextD < dist[nIdx]) {
        SOLVER_STAMP_BUF[nIdx] = stamp;
        dist[nIdx] = nextD;
        tiles[ny][cx].roadWithin4 = true;
        qx[tail] = cx;
        qy[tail] = ny;
        tail++;
      }
    }
    if (cy > 0) {
      const ny = cy - 1;
      const nIdx = ny * MAP_SIZE + cx;
      if (SOLVER_STAMP_BUF[nIdx] !== stamp || nextD < dist[nIdx]) {
        SOLVER_STAMP_BUF[nIdx] = stamp;
        dist[nIdx] = nextD;
        tiles[ny][cx].roadWithin4 = true;
        qx[tail] = cx;
        qy[tail] = ny;
        tail++;
      }
    }
  }

  // The caller's list says where the roads are: every tile the search did not reach has none within 4.
  if (driveableTilesOpt) {
    for (let y = 0; y < MAP_SIZE; y++) {
      const row = tiles[y];
      const rowBase = y * MAP_SIZE;
      for (let x = 0; x < MAP_SIZE; x++) {
        if (SOLVER_STAMP_BUF[rowBase + x] !== stamp && row[x].roadWithin4 !== false) row[x].roadWithin4 = false;
      }
    }
  }
}
