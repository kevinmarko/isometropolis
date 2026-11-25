import {
  CardinalDir8,
  CommuteMode,
  CommuteStats,
  Coord,
  MAP_SIZE,
  SimulatedOdFlow,
  Tile,
  WorldContext,
} from '../types.ts';
import { getEffectiveRoadStyle, getStructureZoneCategory, hasSubwayStation } from './constants.ts';
import { computeActiveDealsEffects } from './deals.ts';

const TOTAL_TILES = MAP_SIZE * MAP_SIZE;
const TAZ_CELL = 16;
const TAZ_GRID = MAP_SIZE / TAZ_CELL; // 18 x 18 = 324

// Reusable typed buffers (zero GC pressure in 60 FPS ticks)
const DIST_BUF = new Float32Array(TOTAL_TILES);
const PREV_BUF = new Int32Array(TOTAL_TILES);
const SOLVER_STAMP_BUF = new Uint32Array(TOTAL_TILES);
let solverStampCounter = 1;
const HEAP_NODE = new Int32Array(TOTAL_TILES);
const HEAP_COST = new Float32Array(TOTAL_TILES);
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

function tileBprImpedance(t: Tile, flow: number, dx: number, dy: number): number {
  const dist = dx !== 0 && dy !== 0 ? 1.414 : 1.0;
  const rStyle = getEffectiveRoadStyle(t);
  let speed = 1.0;
  let cap = 28;
  if (t.elevatedDeck?.kind === 'highway') {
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
  const bpr = flow > 0 ? 1 + 0.18 * Math.pow(flow / Math.max(1, cap), 3.2) : 1;
  let cost = (dist / speed) * bpr;
  if (t.structure === 'toll_booth') {
    cost += (t.tollFee ?? 2) * 2.2;
  }
  return cost;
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

function runShortestSurfaceOrHwyPath(
  tiles: Tile[][],
  start: Coord,
  goal: Coord,
  allowOneWayReverse = false,
  maxExpand = 560
): { path: Coord[]; usedHighway: boolean; totalCost: number } | null {
  const sIdx = start.y * MAP_SIZE + start.x;
  const gIdx = goal.y * MAP_SIZE + goal.x;
  const stamp = nextSolverStamp();
  SOLVER_STAMP_BUF[sIdx] = stamp;
  DIST_BUF[sIdx] = 0;
  PREV_BUF[sIdx] = -1;
  SOLVER_HEAP.reset();
  SOLVER_HEAP.push(sIdx, 0);

  let expanded = 0;
  let reached = false;
  while (SOLVER_HEAP.size > 0 && expanded < maxExpand) {
    const cur = SOLVER_HEAP.pop();
    if (cur === gIdx) {
      reached = true;
      break;
    }
    expanded++;
    const curDist = DIST_BUF[cur];
    const cx = cur % MAP_SIZE;
    const cy = (cur / MAP_SIZE) | 0;
    const ct = tiles[cy][cx];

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
      const nx = cx + dx;
      const ny = cy + dy;
      if (nx < 0 || ny < 0 || nx >= MAP_SIZE || ny >= MAP_SIZE) continue;
      const nt = tiles[ny][nx];
      if (!isDriveable(nt)) continue;
      if (!allowOneWayReverse && !isStepAllowedByOneWay(ct, dx, dy)) continue;

      const nIdx = ny * MAP_SIZE + nx;
      const vol = CAR_VOL_BUF[nIdx] + HWY_VOL_BUF[nIdx] * 0.6;
      const slopePenalty = Math.abs(nt.elevation - ct.elevation) * 0.35;
      // Entering an elevated highway requires a ramp/interchange/highway continuity
      let deckPenalty = 0;
      if (Boolean(nt.elevatedDeck?.kind === 'highway') !== Boolean(ct.elevatedDeck?.kind === 'highway')) {
        if (
          ct.structure !== 'highway_ramp' &&
          ct.structure !== 'highway_interchange' &&
          nt.structure !== 'highway_ramp' &&
          nt.structure !== 'highway_interchange'
        ) {
          deckPenalty = 6.0;
        }
      }
      const nextCost = curDist + tileBprImpedance(nt, vol, dx, dy) + slopePenalty + deckPenalty;
      const prevDist = SOLVER_STAMP_BUF[nIdx] === stamp ? DIST_BUF[nIdx] : 1e9;
      if (nextCost < prevDist) {
        SOLVER_STAMP_BUF[nIdx] = stamp;
        DIST_BUF[nIdx] = nextCost;
        PREV_BUF[nIdx] = cur;
        SOLVER_HEAP.push(nIdx, nextCost);
      }
    }
  }

  if (!reached && (SOLVER_STAMP_BUF[gIdx] !== stamp || DIST_BUF[gIdx] >= 1e8)) return null;

  const path: Coord[] = [];
  let usedHighway = false;
  let cur = gIdx;
  let guard = 0;
  while (cur !== -1 && guard < 360) {
    const px = cur % MAP_SIZE;
    const py = (cur / MAP_SIZE) | 0;
    path.push({ x: px, y: py });
    if (tiles[py][px].elevatedDeck?.kind === 'highway') usedHighway = true;
    cur = PREV_BUF[cur];
    guard++;
  }
  path.reverse();
  return { path, usedHighway, totalCost: DIST_BUF[gIdx] };
}

export function runMultiModalTrafficSolver(state: WorldContext, scanTilesOpt?: Tile[]): void {
  DIR_FLOW_BUF.fill(0);
  CAR_VOL_BUF.fill(0);
  HWY_VOL_BUF.fill(0);
  NOISE_BUF.fill(0);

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
      t.manualStopKind !== undefined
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

    const civLines = state.transitLines.filter((l) => l.civId === civ.id);
    const dealsEff = computeActiveDealsEffects(civ);
    const dealTransitU = dealsEff.transitBoost * 0.025;
    const hasBus = civLines.some((l) => l.mode === 'bus');
    const hasTram = civLines.some((l) => l.mode === 'tram');
    const hasSubway = civLines.some((l) => l.mode === 'metro');
    const hasRail = civLines.some(
      (l) => l.mode === 'rail' || l.mode === 'el_rail' || l.mode === 'freight_rail'
    );
    const hasFerry = civLines.some((l) => l.mode === 'ferry');
    const civGarages = garageCoords.filter((g) => g.ownerCivId === civ.id && (g.parkingOccupancyPct ?? 0) >= 35).length;
    const civFreightDepots = freightDepots.filter((d) => d.ownerCivId === civ.id);
    const hasRailSinks = freightSinks.some((s) => s.ownerCivId === civ.id);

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

          // Multinomial Logit utility weights
          const uWalk = distTiles <= 8 ? 1.8 - distTiles * 0.16 : -6;
          const uCar = 1.4 - (odRes ? odRes.totalCost * 0.04 : 0.8) - (odRes?.usedHighway ? 0.2 : 0);
          const uHwy = odRes?.usedHighway ? 1.85 - odRes.totalCost * 0.03 : -6;
          const uPnR = civGarages > 0 && (hasRail || hasSubway || hasBus) ? 1.25 + transitQuality + dealTransitU : -6;
          const uBus = hasBus ? 1.0 + transitQuality * 1.1 + dealTransitU : -6;
          const uTram = hasTram ? 1.15 + transitQuality * 1.15 + dealTransitU : -6;
          const uSubway = hasSubway ? 1.55 + transitQuality * 1.2 + dealTransitU : -6;
          const uRail = hasRail ? 1.45 + transitQuality * 1.1 + dealTransitU : -6;
          const uFerry = hasFerry ? 0.95 + dealTransitU : -6;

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
          if (iter === 1) {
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
            modeSums.walk += pairTrips * sw;
            modeSums.car += pairTrips * sc;
            modeSums.highway += pairTrips * sh;
            modeSums.park_and_ride += pairTrips * sp;
            modeSums.bus += pairTrips * sb;
            modeSums.tram += pairTrips * st;
            modeSums.subway += pairTrips * ss;
            modeSums.rail += pairTrips * sr;
            modeSums.ferry += pairTrips * sf;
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
              const travelMin = Math.max(2, Math.round(odRes.totalCost * 0.85));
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
            totalTrips += pairTrips;
            totalWeightedMin += pairTrips * Math.max(4, Math.round(distTiles * 0.7));
          }
        }
      }
    }

    // Freight Depot rail offload fraction (shifts up to 65% of nearby truck freight onto freight_rail)
    let freightOffloadPct = 0;
    if (civFreightDepots.length > 0 && (hasRailSinks || hasRail)) {
      freightOffloadPct = Math.min(65, 32 + civFreightDepots.length * 14);
      if (freightDepots[0] && freightSinks[0]) {
        const fKey = `${freightDepots[0].x},${freightDepots[0].y}`;
        odIndex.set(fKey, [
          {
            origin: { x: freightDepots[0].x, y: freightDepots[0].y },
            dest: { x: freightSinks[0].x, y: freightSinks[0].y },
            category: 'freight',
            primaryMode: 'freight_rail',
            trips: Math.round(freightOffloadPct * 0.8),
            travelMin: 6,
            path: [
              { x: freightDepots[0].x, y: freightDepots[0].y },
              { x: freightSinks[0].x, y: freightSinks[0].y },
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
    let roadCondSum = 0;
    let roadCnt = 0;
    let potholedRoadCount = 0;
    let noiseSum = 0;
    let noiseCnt = 0;
    const bottlenecks: Array<{ x: number; y: number; delaySec: number; vcRatio: number }> = [];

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

        // Toll Booth revenue collection
        if (t.structure === 'toll_booth') {
          const fee = t.tollFee ?? 2;
          const tollIncome = Math.max(1, Math.round(((cVol + (t.trafficLoad ?? 10) * 0.25) / 14) * fee));
          t.tollRevenue = tollIncome;
          totalTollGold += tollIncome;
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
        const totalLoad = (t.trafficLoad ?? 0) * 0.45 + cVol * 0.65 + hVol * 0.3;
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

    // Line metrics & farebox computation
    let transitRidership = 0;
    let transitFareGold = 0;
    let transitUpkeepGold = 0;
    for (const line of civLines) {
      const fleet = line.fleetSize ?? 1;
      const fareMult =
        line.fareTier === 'free' ? 0 : line.fareTier === 'premium' ? 1.5 : 1.0;
      const effRiders = Math.round(line.riders * (0.75 + fleet * 0.28) * (line.fareTier === 'free' ? 1.3 : 1.0));
      const costPerVehicle =
        line.mode === 'rail' ||
        line.mode === 'metro' ||
        line.mode === 'el_rail' ||
        line.mode === 'freight_rail'
          ? 4
          : 2;
      line.fareRevenue = Math.round(effRiders * 0.22 * fareMult);
      line.operatingCost = fleet * costPerVehicle;
      line.peakLoadPct = Math.min(100, Math.round((effRiders / Math.max(1, fleet * 28)) * 100));
      transitRidership += effRiders;
      transitFareGold += line.fareRevenue;
      transitUpkeepGold += line.operatingCost;
    }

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
