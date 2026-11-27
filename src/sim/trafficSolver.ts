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
 * Search nodes past TOTAL_TILES are the street (or rail-side road) passing under an expressway overpass: an overpass
 * tile is two nodes, the highway on top and the cross road underneath, so the two pass through without a turn.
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

function isStepAllowedByOneWay(fromT: Tile, dx: number, dy: number): boolean {
  const dir = fromT.elevatedDeck?.kind === 'highway'
    ? fromT.elevatedDeck.roadDir
    : getEffectiveRoadStyle(fromT) === 'one_way'
      ? fromT.roadDir
      : undefined;
  if (dir === undefined) return true;
  const vec = ONEWAY_DIR_VECS[dir];
  // Block strictly opposing direction; allow forward and perpendicular/turning maneuvers
  return !(dx === -vec[0] && dy === -vec[1]);
}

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
 * Road attributes `runShortestSurfaceOrHwyPath` reads for every edge it relaxes (about 150-250 searches of up to 560
 * expansions per city evaluation on a big map), read from the tile once per `runMultiModalTrafficSolver` call instead.
 * The solver never changes them while it runs (it only writes traffic outputs), and the values below are computed
 * exactly as `isDriveable`, `isStepAllowedByOneWay` and the former per-edge `tilePhysicalBprCost` did, so every cost
 * is bit-identical.
 */
const RC_STAMP_BUF = new Uint32Array(TOTAL_TILES);
let roadCacheStamp = 0;
const RC_FLAGS_BUF = new Uint8Array(TOTAL_TILES);
const RC_SPEED_BUF = new Float64Array(TOTAL_TILES);
const RC_CAP_BUF = new Float64Array(TOTAL_TILES);
const RC_ELEV_BUF = new Float64Array(TOTAL_TILES);
/** One-way direction 0..7, -1 = none (every step allowed), -2 = unusual value (ask isStepAllowedByOneWay). */
const RC_ONEWAY_BUF = new Int8Array(TOTAL_TILES);
/**
 * Memo of the BPR congestion factor `1 + 0.18 (vol / cap)^3.2` per tile, for the volume it was computed at. Volumes
 * only change on the tiles of an assigned path, between searches, so most relaxations reuse it instead of another
 * Math.pow (the dominant cost of the search). Keyed on the exact volume, so the factor is bit-identical.
 */
const RC_BPR_VOL_BUF = new Float64Array(TOTAL_TILES);
const RC_BPR_BUF = new Float64Array(TOTAL_TILES);
const RC_DRIVEABLE = 1;
const RC_DECK_HWY = 2;
const RC_RAMP = 4; // highway_ramp or highway_interchange
const RC_PRICED = 8; // toll booth or in a district: tilePricingImpedance may be non-zero
const RC_OVERPASS_NS = 16; // expressway overpass carrying the highway north-south (cross road east-west)
const RC_OVERPASS_EW = 32;
const RC_OVERPASS_DIAG = 64; // diagonal expressway overpass: highway on its diagonal arms, cross road orthogonal underneath
const RC_OVERPASS = RC_OVERPASS_NS | RC_OVERPASS_EW | RC_OVERPASS_DIAG;

function beginRoadCache(): void {
  roadCacheStamp++;
  if (roadCacheStamp >= 0xfffffffe) {
    RC_STAMP_BUF.fill(0);
    roadCacheStamp = 1;
  }
}

function fillRoadCache(idx: number, t: Tile): void {
  RC_STAMP_BUF[idx] = roadCacheStamp;
  const deckHwy = t.elevatedDeck?.kind === 'highway';
  let flags = 0;
  if (isDriveable(t)) flags |= RC_DRIVEABLE;
  if (deckHwy) flags |= RC_DECK_HWY;
  if (t.structure === 'highway_ramp' || t.structure === 'highway_interchange') flags |= RC_RAMP;
  if (t.structure === 'toll_booth' || t.districtId != null) flags |= RC_PRICED;
  const ovp = overpassAxis(t);
  if (ovp) flags |= ovp === 'NS' ? RC_OVERPASS_NS : RC_OVERPASS_EW;
  if (!ovp && isDiagonalOverpass(t)) flags |= RC_OVERPASS_DIAG;
  RC_FLAGS_BUF[idx] = flags;
  RC_ELEV_BUF[idx] = t.elevation;
  const rStyle = getEffectiveRoadStyle(t);
  // isStepAllowedByOneWay. An interchange joining ground expressways carries both directions of both roads, so its
  // roadDir (the flyover axis) is no one-way.
  const dir = deckHwy
    ? t.elevatedDeck!.atGrade
      ? undefined
      : t.elevatedDeck!.roadDir
    : rStyle === 'one_way'
      ? t.roadDir
      : undefined;
  RC_ONEWAY_BUF[idx] =
    dir === undefined ? -1 : typeof dir === 'number' && Number.isInteger(dir) && dir >= 0 && dir <= 7 ? dir : -2;
  // Free-flow speed and capacity (the BPR link cost is (stepLength / speed) * (1 + 0.18 (flow / cap)^3.2))
  let speed = 1.0;
  let cap = 28;
  if (deckHwy) {
    speed = 2.2;
    cap = 75;
  } else if (rStyle === 'avenue_4lane') {
    speed = 1.45;
    cap = 55;
  } else if (rStyle === 'one_way') {
    speed = 1.32;
    cap = 44;
  } else if (rStyle === 'bus_tram' || rStyle === 'tree_avenue' || rStyle === 'bike_green') {
    speed = 1.2;
    cap = 38;
  } else if (rStyle === 'dirt') {
    speed = 0.72;
    cap = 16;
  }
  if (t.structure === 'roundabout') {
    speed *= 1.15;
    cap *= 1.25;
  }
  if ((t.roadCondition ?? 100) < 60) {
    speed *= 0.65; // Pothole penalty
  }
  RC_SPEED_BUF[idx] = speed;
  RC_CAP_BUF[idx] = cap;
  RC_BPR_VOL_BUF[idx] = NaN; // no memoized BPR factor for this solver run yet
}

/** Only called from runMultiModalTrafficSolver, which starts the road-attribute cache (`beginRoadCache`) it reads. */
function runShortestSurfaceOrHwyPath(
  tiles: Tile[][],
  start: Coord,
  goal: Coord,
  allowOneWayReverse = false,
  maxExpand = 560
): {
  path: Coord[];
  usedHighway: boolean;
  totalCost: number;
  travelTimeCost: number;
  highestCordonTier: CongestionPricingTier;
} | null {
  const sIdx = start.y * MAP_SIZE + start.x;
  const gIdx = goal.y * MAP_SIZE + goal.x;
  const stamp = nextSolverStamp();
  SOLVER_STAMP_BUF[sIdx] = stamp;
  DIST_BUF[sIdx] = 0;
  TIME_BUF[sIdx] = 0;
  PREV_BUF[sIdx] = -1;
  SOLVER_HEAP.reset();
  SOLVER_HEAP.push(sIdx, 0);

  let expanded = 0;
  let reached = false;
  let gNode = gIdx;
  const rcStamp = roadCacheStamp;
  while (SOLVER_HEAP.size > 0 && expanded < maxExpand) {
    const cur = SOLVER_HEAP.pop();
    if (cur === gIdx || cur === gIdx + UNDER_LAYER) {
      reached = true;
      gNode = cur;
      break;
    }
    expanded++;
    const curDist = DIST_BUF[cur];
    const curTime = TIME_BUF[cur];
    const under = cur >= UNDER_LAYER;
    const cTile = under ? cur - UNDER_LAYER : cur;
    const cx = cTile % MAP_SIZE;
    const cy = (cTile / MAP_SIZE) | 0;
    const ct = tiles[cy][cx];
    const ctDistId = ct.districtId ?? null;
    if (RC_STAMP_BUF[cTile] !== rcStamp) fillRoadCache(cTile, ct);
    const ctFlags = RC_FLAGS_BUF[cTile];
    const ctElev = RC_ELEV_BUF[cTile];
    const ctOneWay = RC_ONEWAY_BUF[cTile];

    const ctDiag = ct.diagEdges ?? 0;
    const dirLim = ctDiag === 0 ? 4 : 8;
    for (let i = 0; i < dirLim; i++) {
      const dx = SHORTEST_DIRS[i][0];
      const dy = SHORTEST_DIRS[i][1];
      if (i >= 4) {
        // Diagonal step only if diagEdges matches or endpoint is highway interchange
        const diagBit = dx === 1 && dy === -1 ? 1 : dx === 1 && dy === 1 ? 2 : dx === -1 && dy === 1 ? 4 : 8;
        if ((ctDiag & diagBit) === 0) continue;
      }
      // On an overpass the top node leaves only along the highway, the node underneath only along the cross road
      if ((ctFlags & RC_OVERPASS) !== 0 && cur !== sIdx) {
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
      let nNode = nIdx;
      if ((ntFlags & RC_OVERPASS) !== 0) {
        if ((ntFlags & RC_OVERPASS_DIAG) !== 0) {
          if (dx === 0 || dy === 0) nNode = nIdx + UNDER_LAYER;
        } else {
          if (dx !== 0 && dy !== 0) continue;
          if ((dx === 0) !== ((ntFlags & RC_OVERPASS_NS) !== 0)) nNode = nIdx + UNDER_LAYER;
        }
      }
      if (!allowOneWayReverse && ctOneWay !== -1) {
        if (ctOneWay === -2) {
          if (!isStepAllowedByOneWay(ct, dx, dy)) continue;
        } else {
          const vec = ONEWAY_DIR_VECS[ctOneWay as CardinalDir8];
          if (dx === -vec[0] && dy === -vec[1]) continue;
        }
      }

      const vol = CAR_VOL_BUF[nIdx] + HWY_VOL_BUF[nIdx] * 0.6;
      const slopePenalty = Math.abs(RC_ELEV_BUF[nIdx] - ctElev) * 0.35;
      // Entering an elevated highway requires a ramp/interchange/highway continuity
      let deckPenalty = 0;
      if ((ntFlags & RC_DECK_HWY) !== (ctFlags & RC_DECK_HWY)) {
        if ((ctFlags & RC_RAMP) === 0 && (ntFlags & RC_RAMP) === 0) {
          deckPenalty = 6.0;
        }
      }
      // BPR link cost from the cached speed / capacity
      const stepDist = dx !== 0 && dy !== 0 ? 1.414 : 1.0;
      let bpr = 1;
      if (vol > 0) {
        if (RC_BPR_VOL_BUF[nIdx] === vol) {
          bpr = RC_BPR_BUF[nIdx];
        } else {
          bpr = 1 + 0.18 * Math.pow(vol / Math.max(1, RC_CAP_BUF[nIdx]), 3.2);
          RC_BPR_VOL_BUF[nIdx] = vol;
          RC_BPR_BUF[nIdx] = bpr;
        }
      }
      const stepPhysical = (stepDist / RC_SPEED_BUF[nIdx]) * bpr + slopePenalty + deckPenalty;
      const stepPricing = (ntFlags & RC_PRICED) !== 0 ? tilePricingImpedance(tiles[ny][nx], ctDistId) : 0;
      const nextCost = curDist + stepPhysical + stepPricing;
      const prevDist = SOLVER_STAMP_BUF[nNode] === stamp ? DIST_BUF[nNode] : 1e9;
      if (nextCost < prevDist) {
        SOLVER_STAMP_BUF[nNode] = stamp;
        DIST_BUF[nNode] = nextCost;
        TIME_BUF[nNode] = curTime + stepPhysical;
        PREV_BUF[nNode] = cur;
        SOLVER_HEAP.push(nNode, nextCost);
      }
    }
  }

  if (!reached) {
    const gUnder = gIdx + UNDER_LAYER;
    const dTop = SOLVER_STAMP_BUF[gIdx] === stamp ? DIST_BUF[gIdx] : 1e9;
    const dUnder = SOLVER_STAMP_BUF[gUnder] === stamp ? DIST_BUF[gUnder] : 1e9;
    gNode = dUnder < dTop ? gUnder : gIdx;
    if (Math.min(dTop, dUnder) >= 1e8) return null;
  }

  const path: Coord[] = [];
  let usedHighway = false;
  let highestCordonTier: CongestionPricingTier = 'off';
  let cur = gNode;
  let guard = 0;
  while (cur !== -1 && guard < 360) {
    const pTile = cur >= UNDER_LAYER ? cur - UNDER_LAYER : cur;
    const px = pTile % MAP_SIZE;
    const py = (pTile / MAP_SIZE) | 0;
    const pt = tiles[py][px];
    path.push({ x: px, y: py });
    if (pt.elevatedDeck?.kind === 'highway') usedHighway = true;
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
  return {
    path,
    usedHighway,
    totalCost: DIST_BUF[gNode],
    travelTimeCost: TIME_BUF[gNode],
    highestCordonTier,
  };
}

/** One car route search outside a solver run (tests, tools): it starts its own road-attribute cache. */
export function findCarRoute(tiles: Tile[][], start: Coord, goal: Coord): Coord[] | null {
  beginRoadCache();
  return runShortestSurfaceOrHwyPath(tiles, start, goal, false, 4000)?.path ?? null;
}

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
    roadAnchor: Coord | null;
    transitScore: number;
    cordonTier: CongestionPricingTier;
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
            roadAnchor: null,
            transitScore: 0,
            cordonTier: 'off',
          });
        }
      }
      tazByCiv.set(civId, arr);
    }
    return arr;
  };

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
    if (isDriveable(t)) {
      if (!taz.roadAnchor) taz.roadAnchor = { x: t.x, y: t.y };
      if ((t.transitCoverage ?? 0) > taz.transitScore) {
        taz.transitScore = t.transitCoverage ?? 0;
      }
    }
    const zCat = getStructureZoneCategory(t.structure);
    if (zCat === 'residential') {
      taz.workers += t.level * (t.zoneDensity ?? 1) * 4;
    } else if (zCat === 'commercial') {
      taz.jobs += t.level * 5;
    } else if (zCat === 'industrial' || t.structure === 'farm' || t.structure === 'mine' || t.structure === 'lumber_camp') {
      taz.jobs += t.level * 4;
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
      .filter((z) => z.workers > 0 && z.roadAnchor)
      .sort((a, b) => b.workers - a.workers)
      .slice(0, 8);
    const activeDests = tazList
      .filter((z) => z.jobs > 0 && z.roadAnchor)
      .sort((a, b) => b.jobs - a.jobs)
      .slice(0, 8);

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
    let parkAndRideTransfers = civGarages * 18;

    // 2 MSA iterations: iter 0 (50% weights) updates CAR_VOL/HWY_VOL; iter 1 routes residual onto alternate highways/one-ways
    for (let iter = 0; iter < 2; iter++) {
      const msaStep = iter === 0 ? 0.55 : 0.45;
      for (let oi = 0; oi < activeOrigins.length; oi++) {
        const orig = activeOrigins[oi];
        if (!orig.roadAnchor) continue;
        // Gravity top 2 destinations per origin TAZ
        const rankedDests = activeDests
          .filter((d) => d.roadAnchor && (d.tazX !== orig.tazX || d.tazY !== orig.tazY))
          .slice(0, 3);
        if (rankedDests.length === 0 && orig.roadAnchor) {
          rankedDests.push(orig);
        }

        for (const dst of rankedDests) {
          if (!dst.roadAnchor) continue;
          const distTiles = Math.hypot(dst.roadAnchor.x - orig.roadAnchor.x, dst.roadAnchor.y - orig.roadAnchor.y);
          const pairTrips = Math.max(6, Math.round((orig.workers * 0.45 * (dst.jobs + 4)) / Math.max(12, distTiles + 12)));
          const odRes = runShortestSurfaceOrHwyPath(tiles, orig.roadAnchor, dst.roadAnchor);
          const transitQuality = (orig.transitScore + dst.transitScore) * 0.005;

          const origAnchorDistId = tiles[orig.roadAnchor.y][orig.roadAnchor.x].districtId;
          const dstAnchorDistId = tiles[dst.roadAnchor.y][dst.roadAnchor.x].districtId;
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

          // Multinomial Logit utility weights
          const uWalk = distTiles <= 8 ? 1.8 - distTiles * 0.16 - (odRes ? 0 : 0.5) : -6;
          const unbridgedRoadDrag = odRes ? 0 : Math.max(1.8, distTiles * 0.055);
          const uCar = odRes
            ? 1.4 - odRes.totalCost * 0.04 - (odRes.usedHighway ? 0.2 : 0) - cordonCarDrag
            : 1.4 - unbridgedRoadDrag - cordonCarDrag;
          const uHwy = odRes?.usedHighway
            ? 1.85 - odRes.totalCost * 0.03 - cordonCarDrag * 0.85
            : -6;
          const uPnR =
            civGarages > 0 && (hasRail || hasSubway || hasBus || hasTram)
              ? 1.25 +
                transitQuality +
                cordonTransitPush +
                bestAnyBaseU +
                (isLongCommute ? bestAnyExpressU : 0)
              : -6;
          const uBus = hasBus
            ? 1.0 +
              transitQuality * 1.1 +
              cordonTransitPush +
              busNetU +
              (isLongCommute ? busExpressU : 0)
            : -6;
          const uTram = hasTram
            ? 1.15 +
              transitQuality * 1.15 +
              cordonTransitPush +
              tramNetU +
              (isLongCommute ? tramExpressU : 0)
            : -6;
          const uSubway = hasSubway
            ? 1.55 +
              transitQuality * 1.2 +
              cordonTransitPush +
              metroNetU +
              (isLongCommute ? metroExpressU : 0)
            : -6;
          const uRail = hasRail
            ? 1.45 +
              transitQuality * 1.1 +
              cordonTransitPush +
              railNetU +
              (isLongCommute ? railExpressU : 0)
            : -6;
          const uFerry = hasFerry
            ? 0.95 +
              cordonTransitPush * 0.75 +
              ferryNetU +
              (isLongCommute ? ferryExpressU : 0)
            : -6;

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

          let bestMode: CommuteMode = odRes?.usedHighway ? 'highway' : 'car';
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
          const weightedTrips = pairTrips * msaStep;
          modeSums.walk += weightedTrips * sw;
          modeSums.car += weightedTrips * sc;
          modeSums.highway += weightedTrips * sh;
          modeSums.park_and_ride += weightedTrips * sp;
          modeSums.bus += weightedTrips * sb;
          modeSums.tram += weightedTrips * st;
          modeSums.subway += weightedTrips * ss;
          modeSums.rail += weightedTrips * sr;
          modeSums.ferry += weightedTrips * sf;

          let iter1CarShare = sc + sh;
          let iter1WalkShare = sw;
          let iter1TransitShare = sp + sb + st + ss + sr + sf;
          if (iter === 1) {
            let bestShare = 0;
            if (sw > bestShare) { bestShare = sw; bestMode = 'walk'; }
            if (sc > bestShare) { bestShare = sc; bestMode = 'car'; }
            if (sh > bestShare) { bestShare = sh; bestMode = 'highway'; }
            if (sp > bestShare) { bestShare = sp; bestMode = 'park_and_ride'; }
            if (sb > bestShare) { bestShare = sb; bestMode = 'bus'; }
            if (st > bestShare) { bestShare = st; bestMode = 'tram'; }
            if (ss > bestShare) { bestShare = ss; bestMode = 'subway'; }
            if (sr > bestShare) { bestShare = sr; bestMode = 'rail'; }
            if (sf > bestShare) { bestMode = 'ferry'; }
          }

          const roadFlowFrac = (ec + eh * 0.95) / sumExp;
          const flowPush = pairTrips * roadFlowFrac * msaStep;

          if (odRes && odRes.path.length >= 2) {
            for (let p = 0; p < odRes.path.length; p++) {
              const curP = odRes.path[p];
              const idx = curP.y * MAP_SIZE + curP.x;
              const tile = tiles[curP.y][curP.x];
              if (tile.elevatedDeck?.kind === 'highway') {
                HWY_VOL_BUF[idx] += flowPush;
              } else {
                CAR_VOL_BUF[idx] += flowPush;
              }
              if (p < odRes.path.length - 1) {
                const nxt = odRes.path[p + 1];
                const ddx = nxt.x - curP.x;
                const ddy = nxt.y - curP.y;
                const dirIdx = ddy < 0 ? 0 : ddx > 0 ? 1 : ddy > 0 ? 2 : 3;
                DIR_FLOW_BUF[idx * 4 + dirIdx] += flowPush;
              }
            }

            if (iter === 1) {
              const carMin = odRes.travelTimeCost * 0.85;
              const walkMin = distTiles * 0.85;
              const fastModeFactor = hasSubway || railCnt > 0 ? 0.34 : hasTram ? 0.44 : 0.52;
              const expressSpeedMult = isLongCommute && expressLineCount > 0 ? 0.78 : 1.0;
              const transitWaitMin = Math.max(
                0.6,
                bestHeadwayMin * 0.16 -
                  bestTransferBonus * 1.6 +
                  (allPassengerLinesCrowded ? 1.8 : 0)
              );
              const transitMin = Math.max(
                2,
                distTiles * fastModeFactor * expressSpeedMult + transitWaitMin
              );
              const travelMin = Math.max(
                2,
                Math.round(
                  iter1CarShare * carMin + iter1WalkShare * walkMin + iter1TransitShare * transitMin
                )
              );
              totalTrips += pairTrips;
              totalWeightedMin += pairTrips * travelMin;
              const key = `${orig.roadAnchor.x},${orig.roadAnchor.y}`;
              const bucket = odIndex.get(key) ?? [];
              if (bucket.length < 4) {
                bucket.push({
                  origin: orig.roadAnchor,
                  dest: dst.roadAnchor,
                  category: 'commute',
                  primaryMode: bestMode,
                  trips: pairTrips,
                  travelMin,
                  path: odRes.path,
                });
                odIndex.set(key, bucket);
              }
            }
          } else if (iter === 1) {
            const disconnectedMin = Math.max(18, distTiles * 2.2);
            const walkMin = distTiles <= 8 ? distTiles * 0.85 : disconnectedMin;
            const fastModeFactor = hasSubway || railCnt > 0 ? 0.34 : hasTram ? 0.44 : 0.52;
            const expressSpeedMult = isLongCommute && expressLineCount > 0 ? 0.78 : 1.0;
            const transitWaitMin = Math.max(
              0.6,
              bestHeadwayMin * 0.16 -
                bestTransferBonus * 1.6 +
                (allPassengerLinesCrowded ? 1.8 : 0)
            );
            const transitMin = Math.max(
              2,
              distTiles * fastModeFactor * expressSpeedMult + transitWaitMin
            );
            const unbridgedMin = Math.max(
              4,
              Math.round(
                iter1CarShare * disconnectedMin +
                  iter1WalkShare * walkMin +
                  iter1TransitShare * (passengerLineCount > 0 ? transitMin : disconnectedMin)
              )
            );
            totalTrips += pairTrips;
            totalWeightedMin += pairTrips * unbridgedMin;
          }
        }
      }
    }

    parkAndRideTransfers += Math.round(modeSums.park_and_ride);

    // Freight Depot rail offload fraction (shifts up to 65% of nearby truck freight onto freight_rail)
    const civFreightSinks = freightSinks.filter((s) => s.ownerCivId === civ.id);
    let freightOffloadPct = 0;
    if (civFreightDepots.length > 0 && (hasRailSinks || hasRail || hasFreightRail)) {
      freightOffloadPct = Math.min(65, 32 + civFreightDepots.length * 14);
      if (civFreightDepots[0] && civFreightSinks[0]) {
        const fKey = `${civFreightDepots[0].x},${civFreightDepots[0].y}`;
        odIndex.set(fKey, [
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
          },
        ]);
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
      const cVol = CAR_VOL_BUF[idx];
      const hVol = HWY_VOL_BUF[idx];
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

        const cap = t.elevatedDeck?.kind === 'highway' ? 75 : getEffectiveRoadStyle(t) === 'avenue_4lane' ? 55 : 32;
        const totalLoad = (t.trafficLoad ?? 0) * 0.45 + cVol * 0.65 + hVol * 0.3 + (t.eventSurgeLoad ?? 0) * 0.65;
        const vcRatio = Number((totalLoad / cap).toFixed(2));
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
