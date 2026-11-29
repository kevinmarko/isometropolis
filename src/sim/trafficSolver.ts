import {
  CardinalDir8,
  CityDistrict,
  CommuteMode,
  CommuteStats,
  CongestionPricingTier,
  Coord,
  MAP_SIZE,
  RushHourPhase,
  SimulatedOdFlow,
  Tile,
  WorldContext,
} from '../types.ts';
import { getEffectiveRoadStyle, getStructureZoneCategory, hasSubwayStation, isDiagonalOverpass, overpassAxis } from './constants.ts';
import { roadSpec } from './roadSpec.ts';
import { getNightModifiers } from './seasons.ts';
import { isFerryLineOperational } from './tourism.ts';
import {
  TransitLineEconomicsResult,
  evaluateTransitLineEconomics,
  getDistrictCarUtilityDrag,
  getDistrictCordonCharge,
  getDistrictRoadImpedancePenalty,
  getDistrictTransitUtilityBoost,
  getHigherCongestionTier,
  getRushHourWindow,
  getTollSurgeMultiplier,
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
    t.structure === 'pedestrian_street' ||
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

function tilePricingImpedance(t: Tile, fromDistrictId: number | null): number {
  let feePenalty = 0;
  if (t.structure === 'toll_booth') {
    const surgeOn = t.ownerCivId !== null ? (activeSurgeByCiv.get(t.ownerCivId) ?? false) : false;
    const surgeMult = getTollSurgeMultiplier(surgeOn, activeSolverRushPhase);
    feePenalty += (t.tollFee ?? 2) * surgeMult * 2.2;
  }
  if (t.districtId != null) {
    const distObj = activeDistrictById.get(t.districtId);
    const tier = distObj?.congestionTier;
    if (tier && tier !== 'off') {
      feePenalty += getDistrictRoadImpedancePenalty(
        tier,
        activeSolverRushPhase,
        fromDistrictId !== t.districtId
      );
    }
  }
  return feePenalty;
}

function emptyModeSplit(): Record<CommuteMode, number> {
  return {
    walk: 0,
    car: 0,
    highway: 0,
    park_and_ride: 0,
    bus: 0,
    tram: 0,
    subway: 0,
    rail: 0,
    ferry: 0,
  };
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
/** Walking speed: one tile per game minute, and nobody walks for more than half an hour. */
const WALK_MIN_PER_TILE = 1.0;
const MAX_WALK_MIN = 30;
/** Fastest relative speed any road can have (highway 2.2 x roundabout 1.15); keeps the A* heuristic admissible. */
const MAX_ROAD_SPEED = 2.2 * 1.15;
/** Fastest relative speed off the motorway network (avenue 1.45 x roundabout 1.15). */
const MAX_SURFACE_SPEED = 1.45 * 1.15;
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
    t.structure === 'pedestrian_street' ||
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
  if (t.structure === 'toll_booth' || t.districtId != null) flags |= RC_PRICED;
  const ovp = deckHwy ? null : overpassAxis(t);
  if (ovp) flags |= ovp === 'NS' ? RC_OVERPASS_NS : RC_OVERPASS_EW;
  if (!ovp && !deckHwy && isDiagonalOverpass(t)) flags |= RC_OVERPASS_DIAG;
  const spec = roadSpec(t);
  if (spec.motorway) flags |= RC_MOTORWAY;
  RC_FLAGS_BUF[idx] = flags;
  RC_ELEV_BUF[idx] = t.elevation;
  RC_SPEED_BUF[idx] = spec.speed;
  RC_CAP_BUF[idx] = spec.capacity;
  const ground1Way = getEffectiveRoadStyle(t) === 'one_way' ? validDir(t.roadDir) : -1;
  // Deck lanes are one-way along the deck's roadDir; ramps and interchange cells carry traffic both ways (an
  // interchange's roadDir is only its flyover axis).
  RC_ONEWAY_BUF[idx] = deckLane ? validDir(t.elevatedDeck!.roadDir) : connector ? -1 : ground1Way;
  RC_RAMPDIR_BUF[idx] =
    connector && t.structure !== 'highway_interchange' ? validDir(t.elevatedDeck?.rampConnectDir) : -1;
  const uIdx = idx + UNDER_LAYER;
  if ((flags & RC_DECK_OVER_ROAD) !== 0) {
    const g = roadSpec({ structure: t.structure, roadStyle: t.roadStyle, level: t.level, roadCondition: t.roadCondition });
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
      const stepPhysical = (stepDist / RC_SPEED_BUF[nNode]) * bpr + slopePenalty;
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

/** Most zones a civ sends commuters from per solver pass (the largest by workers), and destinations per origin. */
const MAX_ORIGIN_ZONES = 32;
const MAX_DESTS_PER_ORIGIN = 6;
/** Destination weight jobs x exp(-d / DEST_DECAY_TILES): nearby jobs win, a big centre further off still draws. */
const DEST_DECAY_TILES = 18;
/** Destinations per origin cover at least this share of the origin's total destination weight (until the cap). */
const DEST_WEIGHT_COVER = 0.9;

export function runMultiModalTrafficSolver(state: WorldContext, scanTilesOpt?: Tile[]): void {
  beginRoadCache();
  DIR_FLOW_BUF.fill(0);
  CAR_VOL_BUF.fill(0);
  HWY_VOL_BUF.fill(0);
  NOISE_BUF.fill(0);

  const rushWindow = getRushHourWindow(state.dayTime);
  const nightMods = getNightModifiers(state.dayTime);
  activeSolverRushPhase = rushWindow.id;

  activeDistrictById.clear();
  for (let di = 0; di < state.districts.length; di++) {
    const d = state.districts[di];
    activeDistrictById.set(d.id, d);
  }
  activeSurgeByCiv.clear();
  for (let ci = 0; ci < state.civs.length; ci++) {
    const c = state.civs[ci];
    activeSurgeByCiv.set(c.id, Boolean(c.rushHourSurgeTolls));
  }

  const tiles = state.tiles;
  const odIndex = new Map<string, SimulatedOdFlow[]>();
  const commuteByCiv = new Map<number, CommuteStats>();
  const garageCoords: Tile[] = [];
  const freightDepots: Tile[] = [];
  const freightSinks: Tile[] = [];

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
    /** Demand-weighted coordinate sums: housing (h*) and jobs (j*). */
    hx: number;
    hy: number;
    jx: number;
    jy: number;
    /** Ground road tiles of this civ inside the zone (fallback anchors). */
    roads: number[];
    /** Demand buildings, flat [tileIdx, weight, isJob (0/1)] triples. */
    demand: number[];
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
            hx: 0,
            hy: 0,
            jx: 0,
            jy: 0,
            roads: [],
            demand: [],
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

  const processSolverTile = (t: Tile): void => {
    if (
      t.structure === 'metro_station' ||
      hasSubwayStation(t) ||
      t.structure === 'train_station' ||
      t.structure === 'grand_central' ||
      t.structure === 'ferry_terminal' ||
      t.structure === 'transit_depot' ||
      t.manualStopKind !== undefined ||
      Boolean(t.hasBusStop)
    ) {
      transitStationCoords.push(t);
    }
    if (t.ownerCivId !== null) {
      const ownedArr = ownedByCiv.get(t.ownerCivId);
      if (ownedArr) ownedArr.push(t);
    }
    if (isDriveable(t)) {
      scanDriveable.push(t);
      DRV_STAMP_BUF[t.y * MAP_SIZE + t.x] = drvStamp;
      if (!sawMotorway && (t.roadStyle === 'highway' || t.roadStyle === 'highway_elevated' || t.elevatedDeck?.kind === 'highway' || isConnectorTile(t))) {
        sawMotorway = true;
      }
    }
    if (t.structure === 'none') return;
    if (t.structure === 'parking_garage') garageCoords.push(t);
    if (t.structure === 'freight_depot') freightDepots.push(t);
    if (t.structure === 'cargo_seaport' || t.structure === 'emporium' || t.structure === 'grand_central') {
      freightSinks.push(t);
    }

    if (t.ownerCivId === null) return;
    const list = ensureTazList(t.ownerCivId);
    const taz = list[((t.y / TAZ_CELL) | 0) * TAZ_GRID + ((t.x / TAZ_CELL) | 0)];
    if (t.districtId != null) {
      const dTier = activeDistrictById.get(t.districtId)?.congestionTier;
      if (dTier && dTier !== 'off') {
        taz.cordonTier = getHigherCongestionTier(taz.cordonTier, dTier);
      }
    }
    const tIdx = t.y * MAP_SIZE + t.x;
    if (isDriveable(t)) {
      if (isAnchorRoad(t)) taz.roads.push(tIdx);
      if ((t.transitCoverage ?? 0) > taz.transitScore) {
        taz.transitScore = t.transitCoverage ?? 0;
      }
    }
    const zCat = getStructureZoneCategory(t.structure);
    if (zCat === 'residential') {
      const w = t.level * (t.zoneDensity ?? 1) * 4;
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
    } else if (zCat === 'industrial' || t.structure === 'farm' || t.structure === 'mine' || t.structure === 'lumber_camp') {
      const w = t.level * 4;
      taz.jobs += w;
      taz.jx += t.x * w;
      taz.jy += t.y * w;
      taz.demand.push(tIdx, w, 1);
      taz.freightOut += t.level * 6;
    }

    // Stationary industrial / power / transit acoustic emissions
    const idx = t.y * MAP_SIZE + t.x;
    if (t.structure === 'factory' || t.structure === 'power_plant' || t.structure === 'spaceport') {
      NOISE_BUF[idx] = Math.max(NOISE_BUF[idx], t.structure === 'spaceport' ? 88 : 68);
    } else if (t.structure === 'rail_track' || t.elevatedDeck?.kind === 'el_rail') {
      NOISE_BUF[idx] = Math.max(NOISE_BUF[idx], t.tunnelTube ? 14 : 46);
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

  // Road networks (undirected connectivity): a pair on two different networks is unreachable without a search
  const compStamp = labelRoadComponents(tiles, scanDriveable, drvStamp);
  const compOf = (idx: number): number => (COMP_STAMP_BUF[idx] === compStamp ? COMP_BUF[idx] : -1);
  /**
   * The road a zone's homes (isJob 0) or jobs (1) use: among the roads next to its demand buildings, the network that
   * serves most of that demand, and on it the tile closest to the demand-weighted centroid. Falls back to the zone's
   * own road nearest the centroid when no building touches a road.
   */
  const pickAnchor = (taz: TazNode, isJob: number, cx: number, cy: number): Coord | null => {
    const tally = new Map<number, number>();
    const cand: number[] = [];
    const dm = taz.demand;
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
    }
  });

  for (const g of garageCoords) {
    let nearbyStations = 0;
    for (const s of transitStationCoords) {
      if (s.ownerCivId === g.ownerCivId && Math.hypot(s.x - g.x, s.y - g.y) <= 4.5) {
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
          Math.hypot(tl.from.x - g.x, tl.from.y - g.y) <= 4.5 ||
          Math.hypot(tl.to.x - g.x, tl.to.y - g.y) <= 4.5 ||
          (tl.stops && tl.stops.some((st) => Math.hypot(st.x - g.x, st.y - g.y) <= 4.5))
        ) {
          nearbyStations++;
        }
      }
    }
    const baseOcc = nearbyStations > 0 ? Math.min(96, 38 + nearbyStations * 22 + (g.trafficLoad ?? 20) * 0.4) : 14;
    g.parkingOccupancyPct = Math.round(baseOcc);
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
    let overcrowdedLineCount = 0;
    let expressLineCount = 0;
    let bestHeadwayMin = 12;
    let bestTransferBonus = 0;
    let passengerLineCount = 0;

    let busBaseU = -99;
    let busExpressU = 0;
    let busCnt = 0;
    let tramBaseU = -99;
    let tramExpressU = 0;
    let tramCnt = 0;
    let metroBaseU = -99;
    let metroExpressU = 0;
    let metroCnt = 0;
    let railBaseU = -99;
    let railExpressU = 0;
    let railCnt = 0;
    let ferryBaseU = -99;
    let ferryExpressU = 0;
    let ferryCnt = 0;
    let bestAnyBaseU = 0;
    let bestAnyExpressU = 0;
    let hasAnyPassengerEcon = false;

    for (let li = 0; li < civLines.length; li++) {
      const line = civLines[li];
      const econ = evaluateTransitLineEconomics(line, {
        tiles,
        dayTime: state.dayTime,
        rushPhase: rushWindow.id,
        isNight: nightMods.isNight,
        activeGarages: civActiveGarages,
      });
      lineEconMap.set(line.id, econ);
      line.schedule = econ.schedule;
      line.headwayMin = econ.headwayMin;
      line.stationTransferBonus = econ.stationTransferBonus;
      line.overcrowded = econ.overcrowded;
      line.peakLoadPct = econ.peakLoadPct;
      line.fareRevenue = econ.fareRevenue;
      line.operatingCost = econ.operatingCost;

      const isFreightLine = line.mode === 'freight_rail' || line.serviceKind === 'freight';
      if (!isFreightLine) {
        if (econ.overcrowded) overcrowdedLineCount++;
        if (econ.schedule === 'rush_express') expressLineCount++;
        passengerLineCount++;
        if (econ.headwayMin < bestHeadwayMin) bestHeadwayMin = econ.headwayMin;
        if (econ.stationTransferBonus > bestTransferBonus) bestTransferBonus = econ.stationTransferBonus;
        if (!hasAnyPassengerEcon || econ.baseUtilityBonus > bestAnyBaseU) {
          bestAnyBaseU = econ.baseUtilityBonus;
          hasAnyPassengerEcon = true;
        }
        if (econ.longCommuteExpressBonus > bestAnyExpressU) {
          bestAnyExpressU = econ.longCommuteExpressBonus;
        }
      }
      if (line.mode === 'bus') {
        busCnt++;
        if (econ.baseUtilityBonus > busBaseU) busBaseU = econ.baseUtilityBonus;
        if (econ.longCommuteExpressBonus > busExpressU) busExpressU = econ.longCommuteExpressBonus;
      } else if (line.mode === 'tram') {
        tramCnt++;
        if (econ.baseUtilityBonus > tramBaseU) tramBaseU = econ.baseUtilityBonus;
        if (econ.longCommuteExpressBonus > tramExpressU) tramExpressU = econ.longCommuteExpressBonus;
      } else if (line.mode === 'metro') {
        metroCnt++;
        if (econ.baseUtilityBonus > metroBaseU) metroBaseU = econ.baseUtilityBonus;
        if (econ.longCommuteExpressBonus > metroExpressU) metroExpressU = econ.longCommuteExpressBonus;
      } else if (line.mode === 'rail' || line.mode === 'el_rail') {
        railCnt++;
        if (econ.baseUtilityBonus > railBaseU) railBaseU = econ.baseUtilityBonus;
        if (econ.longCommuteExpressBonus > railExpressU) railExpressU = econ.longCommuteExpressBonus;
      } else if (line.mode === 'ferry') {
        ferryCnt++;
        if (econ.baseUtilityBonus > ferryBaseU) ferryBaseU = econ.baseUtilityBonus;
        if (econ.longCommuteExpressBonus > ferryExpressU) ferryExpressU = econ.longCommuteExpressBonus;
      }
    }

    // Business-deal transit boost is NOT added here again: it already lifts tile transitCoverage in
    // evaluateCitySystems, which feeds the TAZ transit score/quality used by this model.
    const hasBus = busCnt > 0;
    const hasTram = tramCnt > 0;
    const hasSubway = metroCnt > 0;
    const hasRail = railCnt > 0;
    const hasFreightRail = civLines.some((l) => l.mode === 'freight_rail' || l.serviceKind === 'freight');
    const hasFerry = ferryCnt > 0;
    const busNetU = hasBus ? busBaseU + Math.min(0.18, (busCnt - 1) * 0.06) : 0;
    const tramNetU = hasTram ? tramBaseU + Math.min(0.18, (tramCnt - 1) * 0.06) : 0;
    const metroNetU = hasSubway ? metroBaseU + Math.min(0.18, (metroCnt - 1) * 0.06) : 0;
    const railNetU = railCnt > 0 ? railBaseU + Math.min(0.18, (railCnt - 1) * 0.06) : 0;
    const ferryNetU = hasFerry ? ferryBaseU + Math.min(0.18, (ferryCnt - 1) * 0.06) : 0;
    const allPassengerLinesCrowded =
      passengerLineCount > 0 && overcrowdedLineCount >= passengerLineCount;

    const modeSums = emptyModeSplit();
    let totalTrips = 0;
    let totalWeightedMin = 0;
    let unreachableTrips = 0;
    let parkAndRideTransfers = civGarages * 18;
    const hasPassengerTransit = hasBus || hasTram || hasSubway || hasRail || hasFerry;
    const civFlows = new Map<string, SimulatedOdFlow[]>();

    // Transit door-to-door minutes for a trip of `distTiles` (wait + in-vehicle), shared by every transit mode
    const transitMinutesFor = (distTiles: number): number => {
      const fastModeFactor = hasSubway || railCnt > 0 ? 0.34 : hasTram ? 0.44 : 0.52;
      const expressSpeedMult = distTiles >= 10 && expressLineCount > 0 ? 0.78 : 1.0;
      const transitWaitMin = Math.max(
        0.6,
        bestHeadwayMin * 0.16 - bestTransferBonus * 1.6 + (allPassengerLinesCrowded ? 1.8 : 0)
      );
      return Math.max(2, distTiles * fastModeFactor * expressSpeedMult + transitWaitMin);
    };

    /*
     * Pair each origin zone's homes with the job zones they actually commute to, nearest first: every zone with jobs
     * (the origin's own included) is weighted jobs x exp(-d / 18), and the origin's workers are split over the
     * heaviest destinations until they cover 90% of that weight (at most 6). Trips are conserved: one per worker.
     */
    interface OdPair {
      orig: TazNode;
      dst: TazNode;
      trips: number;
      distTiles: number;
      /** Under 2 tiles apart: they just walk. */
      walkOnly: boolean;
      /** Origin and destination roads lie on the same road network. */
      roadLinked: boolean;
    }
    const pairsByOrigin: OdPair[][] = [];
    for (let oi = 0; oi < activeOrigins.length; oi++) {
      const orig = activeOrigins[oi];
      const oa = orig.homeAnchor!;
      const ranked: Array<{ dst: TazNode; w: number; d: number }> = [];
      let totalW = 0;
      for (let di = 0; di < activeDests.length; di++) {
        const dst = activeDests[di];
        const da = dst.jobAnchor!;
        const d = Math.hypot(da.x - oa.x, da.y - oa.y);
        const w = dst.jobs * Math.exp(-d / DEST_DECAY_TILES);
        if (w <= 0) continue;
        ranked.push({ dst, w, d });
        totalW += w;
      }
      ranked.sort((a, b) => b.w - a.w);
      const chosen: typeof ranked = [];
      let cumW = 0;
      for (let k = 0; k < ranked.length && chosen.length < MAX_DESTS_PER_ORIGIN; k++) {
        chosen.push(ranked[k]);
        cumW += ranked[k].w;
        if (cumW >= totalW * DEST_WEIGHT_COVER) break;
      }
      const oComp = compOf(oa.y * MAP_SIZE + oa.x);
      const pairs: OdPair[] = [];
      for (const c of chosen) {
        const trips = Math.round((orig.workers * c.w) / Math.max(1e-9, cumW));
        if (trips <= 0) continue;
        const da = c.dst.jobAnchor!;
        const dComp = compOf(da.y * MAP_SIZE + da.x);
        pairs.push({
          orig,
          dst: c.dst,
          trips,
          distTiles: c.d,
          walkOnly: c.d < 2,
          roadLinked: oComp >= 0 && oComp === dComp,
        });
      }
      pairsByOrigin.push(pairs);
    }

    // 2 MSA iterations: iter 0 (55% of demand) loads CAR_VOL/HWY_VOL; iter 1 re-routes the rest around that congestion
    for (let iter = 0; iter < 2; iter++) {
      const msaStep = iter === 0 ? 0.55 : 0.45;
      for (let oi = 0; oi < pairsByOrigin.length; oi++) {
        const pairs = pairsByOrigin[oi];
        if (pairs.length === 0) continue;
        const orig = pairs[0].orig;
        const oa = orig.homeAnchor!;
        const oIdx = oa.y * MAP_SIZE + oa.x;

        // One A* from this origin to every road-linked destination at once
        const goalTiles: number[] = [];
        const goalOf: number[] = new Array(pairs.length).fill(-1);
        let maxGoalDist = 0;
        for (let pi = 0; pi < pairs.length; pi++) {
          const pr = pairs[pi];
          if (pr.walkOnly || !pr.roadLinked) continue;
          const da = pr.dst.jobAnchor!;
          goalOf[pi] = goalTiles.length;
          goalTiles.push(da.y * MAP_SIZE + da.x);
          if (pr.distTiles > maxGoalDist) maxGoalDist = pr.distTiles;
        }
        const routes: Array<RouteResult | null> = new Array(goalTiles.length).fill(null);
        if (goalTiles.length > 0) {
          if (RC_STAMP_BUF[oIdx] !== roadCacheStamp) fillRoadCache(oIdx, tiles[oa.y][oa.x]);
          const ends = searchRoutes(tiles, [groundNodeOf(oIdx)], goalTiles, searchBudget(maxGoalDist));
          for (let g = 0; g < ends.length; g++) routes[g] = ends[g] >= 0 ? buildRoute(tiles, ends[g]) : null;
        }

        for (let pi = 0; pi < pairs.length; pi++) {
          const pr = pairs[pi];
          const dst = pr.dst;
          const da = dst.jobAnchor!;
          const pairTrips = pr.trips;
          const distTiles = pr.distTiles;
          const weightedTrips = pairTrips * msaStep;

          if (pr.walkOnly) {
            // Across the street (or the same block): a two-minute walk, nothing on the roads
            modeSums.walk += weightedTrips;
            if (iter === 1) {
              totalTrips += pairTrips;
              totalWeightedMin += pairTrips * 2;
              pushFlow(civFlows, {
                origin: oa,
                dest: da,
                category: 'commute',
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
          const transitQuality = (orig.transitScore + dst.transitScore) * 0.005;

          const origAnchorDistId = tiles[oa.y][oa.x].districtId;
          const dstAnchorDistId = tiles[da.y][da.x].districtId;
          let pairCordonTier = getHigherCongestionTier(orig.cordonTier, dst.cordonTier);
          if (origAnchorDistId != null) {
            pairCordonTier = getHigherCongestionTier(
              pairCordonTier,
              activeDistrictById.get(origAnchorDistId)?.congestionTier
            );
          }
          if (dstAnchorDistId != null) {
            pairCordonTier = getHigherCongestionTier(
              pairCordonTier,
              activeDistrictById.get(dstAnchorDistId)?.congestionTier
            );
          }
          if (odRes) {
            pairCordonTier = getHigherCongestionTier(pairCordonTier, odRes.highestCordonTier);
          }
          const cordonTransitPush = getDistrictTransitUtilityBoost(pairCordonTier, rushWindow.id);
          const cordonCarDrag = getDistrictCarUtilityDrag(pairCordonTier, rushWindow.id);
          const isLongCommute = distTiles >= 10;

          // Minutes per mode (each mode's own door-to-door time)
          const walkMin = distTiles * WALK_MIN_PER_TILE;
          const carMin = odRes
            ? odRes.travelTimeCost * DRIVE_MIN_PER_TILE
            : distTiles * 1.3 * DRIVE_MIN_PER_TILE;
          const carCost = odRes ? odRes.totalCost : distTiles * 1.3;
          const transitMin = transitMinutesFor(distTiles);
          // Without a road link transit only helps where both ends have stops nearby
          const transitReachable =
            hasPassengerTransit && (roadReachable || (orig.transitScore > 0 && dst.transitScore > 0));

          // Multinomial logit; a mode the trip cannot use (no line of that mode, no road) gets -Infinity (share 0)
          const NO = -Infinity;
          const uWalk = roadReachable && walkMin <= MAX_WALK_MIN ? 1.8 - walkMin * 0.16 : NO;
          const uCar = roadReachable
            ? 1.4 - carCost * 0.04 - (odRes?.usedHighway ? 0.2 : 0) - cordonCarDrag
            : NO;
          const uHwy = odRes?.usedHighway ? 1.85 - odRes.totalCost * 0.03 - cordonCarDrag * 0.85 : NO;
          const uPnR =
            roadReachable && civGarages > 0 && (hasRail || hasSubway || hasBus || hasTram)
              ? 1.25 + transitQuality + cordonTransitPush + bestAnyBaseU + (isLongCommute ? bestAnyExpressU : 0)
              : NO;
          const uBus =
            transitReachable && hasBus
              ? 1.0 + transitQuality * 1.1 + cordonTransitPush + busNetU + (isLongCommute ? busExpressU : 0)
              : NO;
          const uTram =
            transitReachable && hasTram
              ? 1.15 + transitQuality * 1.15 + cordonTransitPush + tramNetU + (isLongCommute ? tramExpressU : 0)
              : NO;
          const uSubway =
            transitReachable && hasSubway
              ? 1.55 + transitQuality * 1.2 + cordonTransitPush + metroNetU + (isLongCommute ? metroExpressU : 0)
              : NO;
          const uRail =
            transitReachable && hasRail
              ? 1.45 + transitQuality * 1.1 + cordonTransitPush + railNetU + (isLongCommute ? railExpressU : 0)
              : NO;
          const uFerry =
            transitReachable && hasFerry
              ? 0.95 + cordonTransitPush * 0.75 + ferryNetU + (isLongCommute ? ferryExpressU : 0)
              : NO;

          const ew = Math.exp(uWalk);
          const ec = Math.exp(uCar);
          const eh = Math.exp(uHwy);
          const ep = Math.exp(uPnR);
          const eb = Math.exp(uBus);
          const et = Math.exp(uTram);
          const es = Math.exp(uSubway);
          const er = Math.exp(uRail);
          const ef = Math.exp(uFerry);
          const sumExp = ew + ec + eh + ep + eb + et + es + er + ef;

          if (!(sumExp > 0)) {
            // No mode connects this pair: reported separately, never averaged in as a made-up commute
            if (iter === 1) unreachableTrips += pairTrips;
            continue;
          }

          const invSum = 1 / sumExp;
          const sw = ew * invSum;
          const sc = ec * invSum;
          const sh = eh * invSum;
          const sp = ep * invSum;
          const sb = eb * invSum;
          const st = et * invSum;
          const ss = es * invSum;
          const sr = er * invSum;
          const sf = ef * invSum;
          modeSums.walk += weightedTrips * sw;
          modeSums.car += weightedTrips * sc;
          modeSums.highway += weightedTrips * sh;
          modeSums.park_and_ride += weightedTrips * sp;
          modeSums.bus += weightedTrips * sb;
          modeSums.tram += weightedTrips * st;
          modeSums.subway += weightedTrips * ss;
          modeSums.rail += weightedTrips * sr;
          modeSums.ferry += weightedTrips * sf;

          // Road loading: peak-hour vehicles (trips x car share x peak factor) for the BPR curve, trips for dirFlow
          const roadFlowFrac = sc + sh * 0.95;
          const tripFlow = pairTrips * roadFlowFrac * msaStep;
          const vehFlow = tripFlow * PEAK_VEHICLES_PER_TRIP;
          if (odRes && odRes.path.length >= 2 && tripFlow > 0) {
            for (let p = 0; p < odRes.path.length; p++) {
              const curP = odRes.path[p];
              const idx = curP.y * MAP_SIZE + curP.x;
              if (nodeLevel(odRes.nodes[p]) >= 1) {
                HWY_VOL_BUF[idx] += vehFlow;
              } else {
                CAR_VOL_BUF[idx] += vehFlow;
              }
              if (p < odRes.path.length - 1) {
                const nxt = odRes.path[p + 1];
                const ddx = nxt.x - curP.x;
                const ddy = nxt.y - curP.y;
                const dirIdx = ddy < 0 ? 0 : ddx > 0 ? 1 : ddy > 0 ? 2 : 3;
                DIR_FLOW_BUF[idx * 4 + dirIdx] += tripFlow;
              }
            }
          }

          if (iter === 1) {
            const transitShare = sp + sb + st + ss + sr + sf;
            const carShare = sc + sh;
            const pairMin = sw * walkMin + carShare * carMin + transitShare * transitMin;
            totalTrips += pairTrips;
            totalWeightedMin += pairTrips * pairMin;

            let bestMode: CommuteMode = 'car';
            let bestShare = -1;
            if (sc > bestShare) { bestShare = sc; bestMode = 'car'; }
            if (sh > bestShare) { bestShare = sh; bestMode = 'highway'; }
            if (sw > bestShare) { bestShare = sw; bestMode = 'walk'; }
            if (sp > bestShare) { bestShare = sp; bestMode = 'park_and_ride'; }
            if (sb > bestShare) { bestShare = sb; bestMode = 'bus'; }
            if (st > bestShare) { bestShare = st; bestMode = 'tram'; }
            if (ss > bestShare) { bestShare = ss; bestMode = 'subway'; }
            if (sr > bestShare) { bestShare = sr; bestMode = 'rail'; }
            if (sf > bestShare) { bestMode = 'ferry'; }
            const modeMin =
              bestMode === 'walk' ? walkMin : bestMode === 'car' || bestMode === 'highway' ? carMin : transitMin;
            pushFlow(civFlows, {
              origin: oa,
              dest: da,
              category: 'commute',
              primaryMode: bestMode,
              trips: pairTrips,
              travelMin: Math.max(1, Math.round(modeMin)),
              path: odRes && odRes.path.length >= 2 ? odRes.path : [oa, da],
            });
          }
        }
      }
    }

    // Route Query reads the busiest flows from each origin road
    civFlows.forEach((flows, key) => {
      flows.sort((a, b) => b.trips - a.trips);
      const bucket = odIndex.get(key) ?? [];
      for (let i = 0; i < flows.length && i < 4; i++) bucket.push(flows[i]);
      odIndex.set(key, bucket);
    });

    parkAndRideTransfers += Math.round(modeSums.park_and_ride);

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
    for (let oi = 0; oi < civOwned.length; oi++) {
      const t = civOwned[oi];
      const x = t.x;
      const y = t.y;
      const idx = y * MAP_SIZE + x;
      // Peak-hour vehicles on the tile (ground roads / motorway decks), and the same flow in daily trips
      const cVeh = CAR_VOL_BUF[idx];
      const hVeh = HWY_VOL_BUF[idx];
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

        // District Congestion Pricing Cordon revenue collection
        if (t.districtId != null) {
          const distObj = activeDistrictById.get(t.districtId);
          const cordonCharge = getDistrictCordonCharge(distObj?.congestionTier, rushWindow.id);
          if (cordonCharge > 0) {
            const pricedAutoFlow = cVol * 0.75 + hVol * 0.25 + (t.trafficLoad ?? 8) * 0.22;
            if (pricedAutoFlow > 0.25) {
              rawCongestionZoneGold += (pricedAutoFlow / 18) * cordonCharge;
              pricedRoadTilesCount++;
            }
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
        const vcRatio = Number(Math.min(3, totalLoad / cap).toFixed(2));
        const roundMult = t.structure === 'roundabout' ? 0.25 : getEffectiveRoadStyle(t) === 'one_way' ? 0.65 : 1.0;
        const delaySec = vcRatio > 0.72 ? Math.round(Math.min(90, Math.pow(vcRatio - 0.55, 2) * 34 * roundMult)) : 0;
        t.bottleneckDelaySec = delaySec > 0 ? delaySec : undefined;
        if (delaySec >= 12) {
          bottlenecks.push({ x, y, delaySec, vcRatio });
        }

        const roadNoise =
          (t.trafficLoad ?? 0) * 0.62 +
          (t.elevatedDeck?.kind === 'highway' ? 22 : 0) +
          (t.tunnelTube ? -22 : 0);
        NOISE_BUF[idx] = Math.max(NOISE_BUF[idx], roadNoise);
      }

      // Acoustic attenuation from neighboring parks/forests/sound-walls
      let noise = NOISE_BUF[idx];
      if (noise > 0) {
        if (x + 1 < MAP_SIZE) {
          const nt = tiles[y][x + 1];
          if (nt.structure === 'park' || nt.terrain === 'forest' || nt.structure === 'wall') noise -= 12;
        }
        if (x > 0) {
          const nt = tiles[y][x - 1];
          if (nt.structure === 'park' || nt.terrain === 'forest' || nt.structure === 'wall') noise -= 12;
        }
        if (y + 1 < MAP_SIZE) {
          const nt = tiles[y + 1][x];
          if (nt.structure === 'park' || nt.terrain === 'forest' || nt.structure === 'wall') noise -= 12;
        }
        if (y > 0) {
          const nt = tiles[y - 1][x];
          if (nt.structure === 'park' || nt.terrain === 'forest' || nt.structure === 'wall') noise -= 12;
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
      rawTransitUpkeepGold += econ.operatingCost;
      if (line.mode === 'freight_rail' || line.serviceKind === 'freight') continue;
      transitRidership += econ.effectiveRiders;
      rawTransitFareGold += econ.fareRevenue;
    }
    const transitFareGold = Number(rawTransitFareGold.toFixed(1));
    const transitUpkeepGold = Number(rawTransitUpkeepGold.toFixed(1));
    const congestionZoneGold =
      pricedRoadTilesCount > 0 ? Math.max(1, Math.round(rawCongestionZoneGold)) : 0;
    const rushSurgeActive =
      rushWindow.isPeakRush && (Boolean(civ.rushHourSurgeTolls) || civHasPeakSurgeDistrict);

    bottlenecks.sort((a, b) => b.delaySec - a.delaySec);
    const stats: CommuteStats = {
      civId: civ.id,
      totalDailyTrips: totalTrips,
      avgCommuteMin: totalTrips > 0 ? Math.round(totalWeightedMin / totalTrips) : 6,
      unreachableTrips,
      modeSplitPct,
      freightRailSharePct: freightOffloadPct,
      parkAndRideTransfers,
      transitRidership,
      transitFareGold,
      transitUpkeepGold,
      fareboxRecoveryPct: transitUpkeepGold > 0 ? Math.round((transitFareGold / transitUpkeepGold) * 100) : 100,
      totalTollGold,
      congestionZoneGold,
      rushSurgeActive,
      overcrowdedLineCount,
      expressLineCount,
      avgRoadCondition: roadCnt > 0 ? Math.round(roadCondSum / roadCnt) : 100,
      potholedRoadCount,
      avgNoise: noiseCnt > 0 ? Math.round(noiseSum / noiseCnt) : 0,
      topBottlenecks: bottlenecks.slice(0, 5),
    };
    civ.commuteStats = stats;
    commuteByCiv.set(civ.id, stats);
  }

  state.odFlowIndex = odIndex;
  state.commuteStatsByCiv = commuteByCiv;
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
}
